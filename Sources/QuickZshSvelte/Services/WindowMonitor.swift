import AppKit
import ApplicationServices

struct ReservedBottom: Equatable {
    var primary: CGFloat = 0
    var otherDisplays: CGFloat = 0
}

final class WindowMonitor {
    var onUpdate: ((WindowsSnapshot) -> Void)?
    var publishesUpdates = false {
        didSet {
            lastSnapshot = nil
            startOrStop()
        }
    }
    var reservedBottom = ReservedBottom() {
        didSet {
            if reservedBottom != oldValue { startOrStop() }
        }
    }

    private struct Overlap {
        let frame: CGRect
        let since: Date
        var corrected = false
    }

    private struct TrackedWindow {
        let element: AXUIElement
        let snapshot: WindowSnapshot
        let overlap: Overlap?
    }

    private struct TrackedApp {
        let element: AXUIElement
        var observer: AXObserver?
        var attachAttempts = 0
        var windows: [TrackedWindow] = []
    }

    private struct DesktopLayout {
        let usableAreas: [CGRect]
        let displayBottoms: [CGFloat]
        let reservedBottoms: [CGFloat]

        func areaIndex(containing frame: CGRect) -> Int {
            let center = CGPoint(x: frame.midX, y: frame.midY)
            return usableAreas.firstIndex { $0.contains(center) } ?? 0
        }
    }

    private static let maxAttachAttempts = 8
    private static let fullscreenTransitionTime: TimeInterval = 1.5
    private static let appNotifications = [
        kAXWindowCreatedNotification,
        kAXFocusedWindowChangedNotification,
        kAXTitleChangedNotification,
        kAXWindowMiniaturizedNotification,
        kAXWindowDeminiaturizedNotification,
        kAXWindowResizedNotification,
    ]

    private var active = false
    private var workspaceObservers: [NSObjectProtocol] = []
    private var accessObserver: NSObjectProtocol?
    private var refreshScheduled = false
    private var everythingDirty = false
    private var dirtyPids: Set<pid_t> = []
    private var lastSnapshot: WindowsSnapshot?

    private let accessibilityQueue = DispatchQueue(label: "com.quickzsh-svelte.windows", qos: .userInitiated)
    private var trackedApps: [pid_t: TrackedApp] = [:]
    private var nextWindowID = 1

    private func startOrStop() {
        let needed = publishesUpdates || reservedBottom != ReservedBottom()
        if needed && !active {
            start()
        } else if !needed && active {
            stop()
        } else {
            refreshAll()
        }
    }

    private func start() {
        active = true
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.3)
        let appChanges = [
            NSWorkspace.didActivateApplicationNotification,
            NSWorkspace.didDeactivateApplicationNotification,
            NSWorkspace.didLaunchApplicationNotification,
            NSWorkspace.didTerminateApplicationNotification,
            NSWorkspace.didHideApplicationNotification,
            NSWorkspace.didUnhideApplicationNotification,
        ]
        let center = NSWorkspace.shared.notificationCenter
        workspaceObservers = appChanges.map { name in
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
                let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
                if let app { self?.markDirty(app.processIdentifier) }
            }
        }
        workspaceObservers.append(
            center.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
                self?.refreshAll()
            }
        )
        accessObserver = DistributedNotificationCenter.default().addObserver(
            forName: NSNotification.Name("com.apple.accessibility.api"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self?.refreshAll() }
        }
        refreshAll()
    }

    private func stop() {
        active = false
        for observer in workspaceObservers {
            NSWorkspace.shared.notificationCenter.removeObserver(observer)
        }
        workspaceObservers.removeAll()
        if let accessObserver { DistributedNotificationCenter.default().removeObserver(accessObserver) }
        accessObserver = nil
        accessibilityQueue.async { [self] in
            for pid in Array(trackedApps.keys) { untrack(pid) }
        }
    }

    func perform(_ command: WindowCommand) {
        if command.action == "request-access" {
            let prompt = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
            AXIsProcessTrustedWithOptions([prompt: true] as CFDictionary)
            return
        }
        if let pid = command.pid {
            performAppAction(command.action, on: NSRunningApplication(processIdentifier: pid))
            return
        }
        let layout = currentLayout()
        accessibilityQueue.async { [self] in
            for (pid, app) in trackedApps {
                guard let window = app.windows.first(where: { $0.snapshot.id == command.windowId }) else { continue }
                performWindowAction(command, on: window, in: app, layout: layout)
                DispatchQueue.main.async { self.markDirty(pid) }
                return
            }
        }
    }

    private func performAppAction(_ action: String, on app: NSRunningApplication?) {
        switch action {
        case "hide": app?.hide()
        case "unhide": app?.unhide()
        case "quit": app?.terminate()
        case "force-quit": app?.forceTerminate()
        default: break
        }
    }

    private func performWindowAction(
        _ command: WindowCommand,
        on window: TrackedWindow,
        in app: TrackedApp,
        layout: DesktopLayout
    ) {
        let element = window.element
        switch command.action {
        case "focus":
            bringForward(element, in: app)
        case "minimize":
            set(element, kAXMinimizedAttribute, kCFBooleanTrue)
        case "close":
            if let closeButton = copyValue(element, kAXCloseButtonAttribute) {
                AXUIElementPerformAction(closeButton as! AXUIElement, kAXPressAction as CFString)
            }
        case "fullscreen":
            bringForward(element, in: app)
            set(element, "AXFullScreen", window.snapshot.fullscreen ? kCFBooleanFalse : kCFBooleanTrue)
        case "place":
            guard let fractions = command.frame, fractions.count == 4, let current = frame(of: element) else { return }
            bringForward(element, in: app)
            let area = layout.usableAreas[layout.areaIndex(containing: current)]
            move(element, to: CGRect(
                x: area.minX + area.width * fractions[0],
                y: area.minY + area.height * fractions[1],
                width: area.width * fractions[2],
                height: area.height * fractions[3]
            ))
        case "next-display":
            guard let current = frame(of: element) else { return }
            bringForward(element, in: app)
            let index = layout.areaIndex(containing: current)
            let from = layout.usableAreas[index]
            let to = layout.usableAreas[(index + 1) % layout.usableAreas.count]
            move(element, to: CGRect(
                x: to.minX + (current.minX - from.minX) / from.width * to.width,
                y: to.minY + (current.minY - from.minY) / from.height * to.height,
                width: current.width / from.width * to.width,
                height: current.height / from.height * to.height
            ))
        default:
            break
        }
    }

    private func bringForward(_ window: AXUIElement, in app: TrackedApp) {
        set(app.element, kAXHiddenAttribute, kCFBooleanFalse)
        if copyValue(window, kAXMinimizedAttribute) as? Bool == true {
            set(window, kAXMinimizedAttribute, kCFBooleanFalse)
        } else {
            AXUIElementPerformAction(window, kAXRaiseAction as CFString)
        }
        set(window, kAXMainAttribute, kCFBooleanTrue)
        set(app.element, kAXFrontmostAttribute, kCFBooleanTrue)
    }

    private func refreshAll() {
        everythingDirty = true
        scheduleRefresh()
    }

    private func markDirty(_ pid: pid_t) {
        dirtyPids.insert(pid)
        scheduleRefresh()
    }

    private func scheduleRefresh() {
        guard active, !refreshScheduled else { return }
        refreshScheduled = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            guard let self else { return }
            self.refreshScheduled = false
            if self.reservedBottom != ReservedBottom() && NSEvent.pressedMouseButtons != 0 {
                self.scheduleRefresh()
            } else {
                self.refresh()
            }
        }
    }

    private func refresh() {
        guard active else { return }
        let running = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !$0.isTerminated }
        let frontPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
        let apps = running.map { app in
            RunningAppSnapshot(
                pid: app.processIdentifier,
                name: app.localizedName ?? "",
                path: app.bundleURL?.path ?? "",
                active: app.processIdentifier == frontPid,
                hidden: app.isHidden,
                windows: []
            )
        }
        let changedPids = everythingDirty ? nil : dirtyPids
        everythingDirty = false
        dirtyPids.removeAll()
        let layout = currentLayout()
        let trusted = AXIsProcessTrusted()

        accessibilityQueue.async { [self] in
            let runningPids = Set(apps.map(\.pid))
            for pid in trackedApps.keys where !trusted || !runningPids.contains(pid) {
                untrack(pid)
            }
            var snapshot = WindowsSnapshot(trusted: trusted, apps: apps)
            if trusted {
                for index in apps.indices {
                    let pid = apps[index].pid
                    if changedPids?.contains(pid) != false || trackedApps[pid] == nil {
                        readWindows(of: pid, layout: layout)
                    }
                    snapshot.apps[index].windows = trackedApps[pid]!.windows.map(\.snapshot)
                }
            }
            DispatchQueue.main.async { self.publish(snapshot) }
        }
    }

    private func publish(_ snapshot: WindowsSnapshot) {
        guard publishesUpdates, snapshot != lastSnapshot else { return }
        lastSnapshot = snapshot
        onUpdate?(snapshot)
    }

    private func readWindows(of pid: pid_t, layout: DesktopLayout) {
        var app = trackedApps[pid] ?? TrackedApp(element: AXUIElementCreateApplication(pid))
        if app.observer == nil && app.attachAttempts < Self.maxAttachAttempts {
            app.observer = makeObserver(for: app.element, pid: pid)
            app.attachAttempts += 1
            if app.observer == nil {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.markDirty(pid) }
            }
        }

        let focusedWindow = copyValue(app.element, kAXFocusedWindowAttribute).map { $0 as! AXUIElement }
        app.windows = windowsOnAllSpaces(of: app, focusedWindow: focusedWindow).compactMap { element in
            let subrole = copyValue(element, kAXSubroleAttribute) as? String
            guard subrole == kAXStandardWindowSubrole || subrole == kAXDialogSubrole else { return nil }

            let known = app.windows.first(where: { CFEqual($0.element, element) })
            let id: Int
            if let known {
                id = known.snapshot.id
            } else {
                id = nextWindowID
                nextWindowID += 1
                if let observer = app.observer {
                    observe(kAXUIElementDestroyedNotification, on: element, with: observer)
                }
            }
            let window = WindowSnapshot(
                id: id,
                title: copyValue(element, kAXTitleAttribute) as? String ?? "",
                focused: focusedWindow.map { CFEqual($0, element) } ?? false,
                minimized: copyValue(element, kAXMinimizedAttribute) as? Bool ?? false,
                fullscreen: copyValue(element, "AXFullScreen") as? Bool ?? false
            )
            let canOverlap = !window.minimized && !window.fullscreen
            let overlap = canOverlap ? clearReservedSpace(element, pid: pid, previous: known?.overlap, layout: layout) : nil
            return TrackedWindow(element: element, snapshot: window, overlap: overlap)
        }
        trackedApps[pid] = app
    }

    private func windowsOnAllSpaces(of app: TrackedApp, focusedWindow: AXUIElement?) -> [AXUIElement] {
        let windowsOnActiveSpace = copyValue(app.element, kAXWindowsAttribute) as? [AXUIElement] ?? []
        var elements = app.windows.map(\.element)
        for element in windowsOnActiveSpace + [focusedWindow].compactMap({ $0 }) {
            if !elements.contains(where: { CFEqual($0, element) }) { elements.append(element) }
        }
        return elements
    }

    private func clearReservedSpace(
        _ element: AXUIElement,
        pid: pid_t,
        previous: Overlap?,
        layout: DesktopLayout
    ) -> Overlap? {
        guard let current = frame(of: element) else { return nil }
        let index = layout.areaIndex(containing: current)
        let limit = layout.usableAreas[index].maxY
        let endsInReservedSpace = current.maxY > limit + 1 && current.maxY <= layout.displayBottoms[index] + 1
        guard layout.reservedBottoms[index] > 0, endsInReservedSpace, current.minY < limit - 100 else { return nil }

        guard var overlap = previous, overlap.frame == current else {
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.fullscreenTransitionTime) { [weak self] in
                self?.markDirty(pid)
            }
            return Overlap(frame: current, since: Date())
        }
        if !overlap.corrected && Date().timeIntervalSince(overlap.since) >= Self.fullscreenTransitionTime {
            setSize(element, CGSize(width: current.width, height: limit - current.minY))
            overlap.corrected = true
        }
        return overlap
    }

    private func currentLayout() -> DesktopLayout {
        let screens = NSScreen.screens
        let primaryHeight = screens.first?.frame.height ?? 0
        let reservedBottoms = screens.enumerated().map { index, screen in
            if FullscreenSpace.isShowing(on: NotchMetrics.displayID(for: screen)) { return CGFloat(0) }
            return index == 0 ? reservedBottom.primary : reservedBottom.otherDisplays
        }
        let areas = zip(screens, reservedBottoms).map { screen, reserved in
            let visible = screen.visibleFrame
            let bottom = max(visible.minY, screen.frame.minY + reserved)
            return CGRect(
                x: visible.minX,
                y: primaryHeight - visible.maxY,
                width: visible.width,
                height: visible.maxY - bottom
            )
        }
        return DesktopLayout(
            usableAreas: areas,
            displayBottoms: screens.map { primaryHeight - $0.frame.minY },
            reservedBottoms: reservedBottoms
        )
    }

    private func makeObserver(for app: AXUIElement, pid: pid_t) -> AXObserver? {
        var created: AXObserver?
        let callback: AXObserverCallback = { _, element, _, context in
            var pid: pid_t = 0
            AXUIElementGetPid(element, &pid)
            Unmanaged<WindowMonitor>.fromOpaque(context!).takeUnretainedValue().markDirty(pid)
        }
        guard AXObserverCreate(pid, callback, &created) == .success, let observer = created,
              observe(kAXWindowCreatedNotification, on: app, with: observer) else { return nil }
        for notification in Self.appNotifications.dropFirst() {
            observe(notification, on: app, with: observer)
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes)
        return observer
    }

    @discardableResult
    private func observe(_ notification: String, on element: AXUIElement, with observer: AXObserver) -> Bool {
        let context = Unmanaged.passUnretained(self).toOpaque()
        return AXObserverAddNotification(observer, element, notification as CFString, context) == .success
    }

    private func untrack(_ pid: pid_t) {
        if let observer = trackedApps.removeValue(forKey: pid)?.observer {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes)
        }
    }

    private func copyValue(_ element: AXUIElement, _ attribute: String) -> CFTypeRef? {
        var value: CFTypeRef?
        AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        return value
    }

    private func set(_ element: AXUIElement, _ attribute: String, _ value: CFTypeRef) {
        AXUIElementSetAttributeValue(element, attribute as CFString, value)
    }

    private func frame(of element: AXUIElement) -> CGRect? {
        guard let positionValue = copyValue(element, kAXPositionAttribute),
              let sizeValue = copyValue(element, kAXSizeAttribute) else { return nil }
        var frame = CGRect.zero
        AXValueGetValue(positionValue as! AXValue, .cgPoint, &frame.origin)
        AXValueGetValue(sizeValue as! AXValue, .cgSize, &frame.size)
        return frame
    }

    private func setSize(_ element: AXUIElement, _ size: CGSize) {
        var size = size
        set(element, kAXSizeAttribute, AXValueCreate(.cgSize, &size)!)
    }

    private func move(_ element: AXUIElement, to frame: CGRect) {
        var origin = frame.origin
        setSize(element, frame.size)
        set(element, kAXPositionAttribute, AXValueCreate(.cgPoint, &origin)!)
        setSize(element, frame.size)
    }
}
