import AppKit
import QuartzCore

final class GenericSurfaceController {
    let id: String
    var onEvent: ((_ surfaceId: String, _ handlerId: String, _ value: Double?) -> Void)?
    var neighborFrames: (() -> [CGRect])?

    private struct WindowSlot {
        let panel: NSPanel
        let view: GenericSurfaceView
        var displayID: CGDirectDisplayID
    }

    private var spec: GenericSurfaceSpec
    private var root: UINode?
    private var slots: [WindowSlot] = []
    private var screenObserver: NSObjectProtocol?
    private var spaceObserver: NSObjectProtocol?
    private var moveObservers: [NSObjectProtocol] = []
    private var programmaticMove = false
    private var editMode = false
    private var wmFullscreen = false
    private var clickOutsideMonitors: [Any] = []
    private var snapGuides: SnapGuides?

    var visibleFrames: [CGRect] {
        slots.map(\.view.visibleFrameOnScreen)
    }

    init(id: String, spec: GenericSurfaceSpec, root: UINode?) {
        self.id = id
        self.spec = spec
        self.root = root
    }

    func start() {
        guard slots.isEmpty else { return }
        rebuildSlots()
        screenObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.syncScreens()
        }
        spaceObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.activeSpaceDidChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.syncVisibility()
        }
        syncClickOutsideMonitors()
    }

    func update(spec: GenericSurfaceSpec, root: UINode?) {
        let needsRebuild = self.spec.screen != spec.screen
            || self.spec.fullscreen != spec.fullscreen
        let specChanged = self.spec != spec
        self.spec = spec
        self.root = root
        guard !slots.isEmpty else { return }
        syncClickOutsideMonitors()
        if needsRebuild {
            rebuildSlots()
        } else if specChanged {
            syncScreens()
        } else {
            updateRoot(root)
        }
    }

    func updatePatched(ops: [NodePatch], nextRoot: UINode) {
        self.root = nextRoot
        guard !slots.isEmpty else { return }
        var allHandledDirect = true
        for slot in slots {
            if !slot.view.applyPatchDirect(ops: ops, newRoot: nextRoot) {
                allHandledDirect = false
                break
            }
        }
        if !allHandledDirect {
            updateRoot(nextRoot)
        }
    }

    func updateRoot(_ nextRoot: UINode?) {
        self.root = nextRoot
        guard !slots.isEmpty else { return }
        let autoSized = spec.fullscreen != true && (spec.width == nil || spec.height == nil)
        if autoSized {
            let screens = targetScreens()
            for (slot, screen) in zip(slots, screens) {
                let nextSize = surfaceSize(for: screen)
                if slot.panel.frame.size != nextSize {
                    let nextFrame: CGRect
                    if shouldRememberPosition(for: slot.displayID) {
                        let old = slot.panel.frame
                        nextFrame = clampedFrame(
                            topLeft: CGPoint(x: old.minX, y: old.maxY),
                            size: nextSize,
                            in: screen.frame
                        )
                    } else {
                        nextFrame = frame(for: screen, size: nextSize)
                    }
                    setPanelFrame(slot.panel, nextFrame)
                    slot.view.frame = CGRect(origin: .zero, size: nextSize)
                }
                slot.view.update(node: nextRoot, spec: spec)
            }
        } else {
            for slot in slots {
                slot.view.update(node: nextRoot, spec: spec)
            }
        }
    }

    func statusSummary() -> String {
        let visibleCount = slots.filter { $0.panel.alphaValue > 0 }.count
        let size = slots.first?.panel.frame.size ?? targetScreens().first.map { surfaceSize(for: $0) } ?? CGSize(width: 320, height: 120)
        let pos = spec.fullscreen == true ? "fullscreen" : (spec.x != nil || spec.y != nil) ? "custom" : (spec.anchor ?? "top-right")
        return "surface=\(id) anchor=\(pos) size=\(Int(size.width))x\(Int(size.height)) windows=\(visibleCount)/\(slots.count)"
    }

    func resetPosition() {
        SurfacePositionStore.removePrefix(id: id)
        syncScreens()
    }

    func setEditMode(_ enabled: Bool) {
        guard editMode != enabled else { return }
        editMode = enabled
        snapGuides = nil
        for slot in slots {
            applyInteractionState(to: slot)
        }
    }

    func setWindowManagerFullscreen(_ fullscreen: Bool) {
        guard wmFullscreen != fullscreen else { return }
        wmFullscreen = fullscreen
        syncVisibility()
    }

    func shutdown(animated: Bool = false) {
        if let screenObserver { NotificationCenter.default.removeObserver(screenObserver) }
        screenObserver = nil
        if let spaceObserver { NSWorkspace.shared.notificationCenter.removeObserver(spaceObserver) }
        spaceObserver = nil
        removeClickOutsideMonitors()
        if animated, let exitPatch = spec.exit?.resolved, !slots.isEmpty {
            let capturedSlots = slots
            slots.removeAll()
            for obs in moveObservers { NotificationCenter.default.removeObserver(obs) }
            moveObservers.removeAll()
            let config = SpringConfig.resolve(spec.spring) ?? .close
            for slot in capturedSlots {
                slot.panel.ignoresMouseEvents = true
                slot.view.playExit(patch: exitPatch, config: config) { [panel = slot.panel] in
                    panel.orderOut(nil)
                    panel.close()
                }
            }
            return
        }
        teardownSlots()
    }

    private func syncClickOutsideMonitors() {
        guard spec.onClickOutside != nil else {
            removeClickOutsideMonitors()
            return
        }
        guard clickOutsideMonitors.isEmpty else { return }
        let clicks: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        if let global = NSEvent.addGlobalMonitorForEvents(matching: clicks, handler: { [weak self] _ in
            self?.fireClickOutside()
        }) {
            clickOutsideMonitors.append(global)
        }
        if let local = NSEvent.addLocalMonitorForEvents(matching: clicks, handler: { [weak self] event in
            guard let self, !self.slots.contains(where: { $0.panel === event.window }) else { return event }
            self.fireClickOutside()
            return event.type == .leftMouseDown && !event.modifierFlags.contains(.control) ? nil : event
        }) {
            clickOutsideMonitors.append(local)
        }
    }

    private func removeClickOutsideMonitors() {
        for monitor in clickOutsideMonitors {
            NSEvent.removeMonitor(monitor)
        }
        clickOutsideMonitors.removeAll()
    }

    private func fireClickOutside() {
        if let handler = spec.onClickOutside {
            onEvent?(id, handler, nil)
        }
    }

    private func dragInEditMode(slotIndex: Int, to origin: CGPoint) {
        let slot = slots[slotIndex]
        let screen = targetScreens()[slotIndex]
        let visible = slot.view.visibleFrameOnScreen
        let insetX = visible.minX - slot.panel.frame.minX
        let insetY = visible.minY - slot.panel.frame.minY
        let home = frame(for: screen, size: slot.panel.frame.size)
        let visibleHome = CGRect(x: home.minX + insetX, y: home.minY + insetY, width: visible.width, height: visible.height)
        if snapGuides == nil {
            snapGuides = SnapGuides(screen: screen, home: visibleHome, radius: surfaceRadius)
        }
        let snap = Snap(
            dragged: CGRect(x: origin.x + insetX, y: origin.y + insetY, width: visible.width, height: visible.height),
            home: visibleHome,
            screen: screen.visibleFrame,
            margin: 16,
            neighbors: neighborFrames?() ?? []
        )
        slot.panel.setFrameOrigin(CGPoint(
            x: (snap.frame.minX - insetX).rounded(),
            y: (snap.frame.minY - insetY).rounded()
        ))
        snapGuides?.show(snap)
    }

    private func finishEditDrag(slotIndex: Int) {
        let slot = slots[slotIndex]
        snapGuides = nil
        if slot.panel.frame == frame(for: targetScreens()[slotIndex], size: slot.panel.frame.size) {
            SurfacePositionStore.removePrefix(id: positionKey(for: slot.displayID))
        }
    }

    private func teardownSlots() {
        snapGuides = nil
        for obs in moveObservers {
            NotificationCenter.default.removeObserver(obs)
        }
        moveObservers.removeAll()
        for slot in slots {
            slot.view.teardown()
            slot.panel.orderOut(nil)
            slot.panel.close()
        }
        slots.removeAll()
    }

    private var surfaceRadius: CGFloat {
        CGFloat(spec.radius ?? (spec.fullscreen == true ? 0 : 12))
    }

    private func applyInteractionState(to slot: WindowSlot) {
        let visible = isVisible(on: slot.displayID)
        slot.panel.alphaValue = visible ? 1 : 0
        slot.panel.isMovableByWindowBackground = false
        if !visible {
            slot.view.isDraggable = false
            slot.view.setEditing(false)
            slot.view.tree.handleHover(at: nil)
            slot.view.configurePointerBehavior(clickThrough: .all, suppressMenuBar: false, displayID: slot.displayID)
            return
        }
        let canDragInEdit = editMode && spec.fullscreen != true && spec.rememberPosition != false
        let mode: ClickThroughMode = canDragInEdit
            ? .empty
            : (spec.clickThrough ?? (spec.fullscreen == true ? .all : .disabled))
        slot.view.isDraggable = spec.draggable == true && spec.fullscreen != true
        slot.view.setEditing(canDragInEdit)
        slot.view.configurePointerBehavior(
            clickThrough: mode,
            suppressMenuBar: !canDragInEdit && spec.suppressMenuBar == true,
            displayID: slot.displayID
        )
    }

    private func setPanelFrame(_ panel: NSPanel, _ frame: CGRect) {
        programmaticMove = true
        panel.setFrame(frame, display: true)
        programmaticMove = false
    }

    private func positionKey(for displayID: CGDirectDisplayID) -> String {
        spec.screen == "all" ? "\(id)@\(displayID)" : id
    }

    private var anchorSignature: String {
        let xSig: String
        switch spec.x {
        case .points(let v): xSig = "p:\(v)"
        case .percent(let r): xSig = "pct:\(r)"
        case nil: xSig = ""
        }
        let ySig: String
        switch spec.y {
        case .points(let v): ySig = "p:\(v)"
        case .percent(let r): ySig = "pct:\(r)"
        case nil: ySig = ""
        }
        return "\(spec.anchor ?? "")|\(xSig)|\(ySig)|\(spec.marginX ?? 16)|\(spec.marginY ?? 16)"
    }

    private func shouldRememberPosition(for displayID: CGDirectDisplayID) -> Bool {
        guard spec.rememberPosition != false && spec.fullscreen != true else { return false }
        let key = positionKey(for: displayID)
        return spec.draggable == true || editMode || SurfacePositionStore.load(key: key, signature: anchorSignature) != nil
    }

    private func rebuildSlots() {
        teardownSlots()
        let screens = targetScreens()

        for (index, screen) in screens.enumerated() {
            let displayID = NotchMetrics.displayID(for: screen)
            let size = surfaceSize(for: screen)
            let panel = SurfacePanel(
                contentRect: CGRect(origin: .zero, size: size),
                styleMask: [.borderless, .nonactivatingPanel],
                backing: .buffered,
                defer: false
            )
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = spec.shadow ?? false
            panel.hidesOnDeactivate = false
            panel.level = windowLevel()
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            panel.acceptsMouseMovedEvents = true
            panel.isReleasedWhenClosed = false

            let view = GenericSurfaceView(frame: CGRect(origin: .zero, size: size), scale: max(screen.backingScaleFactor, 1))
            view.setDisplay(displayID)
            view.tree.onEvent = { [weak self] handler, value in
                guard let self else { return }
                self.onEvent?(self.id, handler, value)
            }
            view.onEditDrag = { [weak self] origin in self?.dragInEditMode(slotIndex: index, to: origin) }
            view.onEditDragEnd = { [weak self] in self?.finishEditDrag(slotIndex: index) }
            panel.contentView = view
            setPanelFrame(panel, resolvedInitialFrame(for: screen, displayID: displayID, size: size))
            view.update(node: root, spec: spec)
            if let enterPatch = spec.enter?.resolved {
                view.playEnter(patch: enterPatch, config: SpringConfig.resolve(spec.spring) ?? .open)
            }
            let visible = isVisible(on: displayID)
            panel.alphaValue = visible ? 1 : 0
            panel.ignoresMouseEvents = !visible
            panel.orderFrontRegardless()

            let slot = WindowSlot(panel: panel, view: view, displayID: displayID)
            applyInteractionState(to: slot)
            slots.append(slot)

            if spec.fullscreen != true {
                let observer = NotificationCenter.default.addObserver(
                    forName: NSWindow.didMoveNotification,
                    object: panel,
                    queue: .main
                ) { [weak self, weak panel] _ in
                    guard let self, let panel, !self.programmaticMove, index < self.slots.count else { return }
                    let activeDisplayID = self.slots[index].displayID
                    guard self.shouldRememberPosition(for: activeDisplayID) else { return }
                    let f = panel.frame
                    SurfacePositionStore.save(
                        key: self.positionKey(for: activeDisplayID),
                        topLeft: CGPoint(x: f.minX, y: f.maxY),
                        signature: self.anchorSignature
                    )
                }
                moveObservers.append(observer)
            }
        }
    }

    private func syncScreens() {
        let screens = targetScreens()
        if screens.count != slots.count {
            rebuildSlots()
            return
        }
        for i in slots.indices {
            let screen = screens[i]
            let displayID = NotchMetrics.displayID(for: screen)
            slots[i].displayID = displayID
            let slot = slots[i]
            let size = surfaceSize(for: screen)
            slot.panel.level = windowLevel()
            slot.panel.hasShadow = spec.shadow ?? false
            setPanelFrame(slot.panel, resolvedInitialFrame(for: screen, displayID: displayID, size: size))
            slot.view.frame = CGRect(origin: .zero, size: size)
            slot.view.tree.scale = max(screen.backingScaleFactor, 1)
            slot.view.setDisplay(displayID)
            slot.view.update(node: root, spec: spec)
            applyInteractionState(to: slot)
        }
    }

    private func syncVisibility() {
        for slot in slots {
            guard (slot.panel.alphaValue > 0) != isVisible(on: slot.displayID) else { continue }
            applyInteractionState(to: slot)
        }
    }

    private func isVisible(on displayID: CGDirectDisplayID) -> Bool {
        let showInFullscreen = spec.showInFullscreen ?? (spec.level == "above-menu" || spec.level == "overlay")
        return showInFullscreen || (!wmFullscreen && !FullscreenSpace.isShowing(on: displayID))
    }

    private func surfaceSize(for screen: NSScreen) -> CGSize {
        if spec.fullscreen == true {
            return screen.frame.size
        }
        let fixedWidth = spec.width?.resolve(span: screen.frame.width)
        if let w = fixedWidth, let h = spec.height {
            return CGSize(width: max(1, w), height: max(1, CGFloat(h)))
        }
        let measured: CGSize
        if let root {
            measured = FlexLayout.measureSize(node: root, scale: max(screen.backingScaleFactor, 1))
        } else {
            measured = CGSize(width: 320, height: 120)
        }
        let w = fixedWidth ?? (measured.width > 0 ? ceil(measured.width) : 320)
        let h = spec.height.map { CGFloat($0) } ?? (measured.height > 0 ? ceil(measured.height) : 120)
        return CGSize(width: max(1, w), height: max(1, h))
    }

    private func targetScreens() -> [NSScreen] {
        let screens = NSScreen.screens
        guard !screens.isEmpty else { return [] }
        switch spec.screen ?? "main" {
        case "all":
            return screens
        case "primary":
            return [screens[0]]
        case "builtin":
            let builtin = screens.first { CGDisplayIsBuiltin(NotchMetrics.displayID(for: $0)) != 0 }
            return [builtin ?? NSScreen.main ?? screens[0]]
        default:
            return [NSScreen.main ?? screens[0]]
        }
    }

    private func clampedFrame(topLeft: CGPoint, size: CGSize, in bounds: CGRect) -> CGRect {
        let clampedX = max(bounds.minX, min(bounds.maxX - size.width, topLeft.x))
        let clampedTop = max(bounds.minY + size.height, min(bounds.maxY, topLeft.y))
        return CGRect(x: round(clampedX), y: round(clampedTop - size.height), width: size.width, height: size.height)
    }

    private func resolvedInitialFrame(for screen: NSScreen, displayID: CGDirectDisplayID, size: CGSize) -> CGRect {
        let key = positionKey(for: displayID)
        if spec.rememberPosition != false && spec.fullscreen != true,
           let saved = SurfacePositionStore.load(key: key, signature: anchorSignature) {
            return clampedFrame(topLeft: saved, size: size, in: screen.frame)
        }
        return frame(for: screen, size: size)
    }

    private func frame(for screen: NSScreen, size: CGSize) -> CGRect {
        if spec.fullscreen == true {
            return screen.frame
        }

        let full = screen.frame
        var visible = screen.visibleFrame
        if spec.replacesDock == true {
            visible = CGRect(x: full.minX, y: full.minY, width: full.width, height: visible.maxY - full.minY)
        }
        let mx = CGFloat(spec.marginX ?? 16)
        let my = CGFloat(spec.marginY ?? 16)
        let anchor = spec.anchor ?? (spec.x != nil || spec.y != nil ? "top-left" : "top-right")

        var x: CGFloat
        var y: CGFloat
        switch anchor {
        case "top": x = visible.midX - size.width / 2; y = visible.maxY - my - size.height
        case "bottom": x = visible.midX - size.width / 2; y = visible.minY + my
        case "left": x = visible.minX + mx; y = visible.midY - size.height / 2
        case "right": x = visible.maxX - mx - size.width; y = visible.midY - size.height / 2
        case "top-left": x = visible.minX + mx; y = visible.maxY - my - size.height
        case "bottom-left": x = visible.minX + mx; y = visible.minY + my
        case "bottom-right": x = visible.maxX - mx - size.width; y = visible.minY + my
        case "center": x = visible.midX - size.width / 2; y = visible.midY - size.height / 2
        case "notch":
            let metrics = NotchMetrics.metrics(for: screen)
            x = metrics.notchCenterX - size.width / 2
            y = full.maxY - size.height
        default:
            x = visible.maxX - mx - size.width; y = visible.maxY - my - size.height
        }

        if let explicitX = spec.x {
            let resolved = full.minX + explicitX.resolve(span: full.width)
            x = anchor == "center" ? resolved - size.width / 2 : resolved
        }
        if let explicitY = spec.y {
            let topOffset = explicitY.resolve(span: full.height)
            let resolvedTop = full.maxY - topOffset
            y = anchor == "center" ? resolvedTop - size.height / 2 : resolvedTop - size.height
        }
        return CGRect(x: round(x), y: round(y), width: size.width, height: size.height)
    }

    private func windowLevel() -> NSWindow.Level {
        switch spec.level ?? "floating" {
        case "desktop": return NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.backstopMenu)))
        case "normal": return .normal
        case "popover": return .modalPanel
        case "status": return .statusBar
        case "above-menu": return NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.mainMenuWindow)) + 3)
        case "menu": return .popUpMenu
        case "overlay": return NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.overlayWindow)))
        default: return .floating
        }
    }
}

private final class SurfacePanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
}

private final class FlippedContentView: NSView {
    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }
}

private final class GenericSurfaceView: NSView {
    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }
    let tree: NodeLayerTree
    var isDraggable = false
    var onEditDrag: ((CGPoint) -> Void)?
    var onEditDragEnd: (() -> Void)?
    private var editGrabPoint: CGPoint?
    private let clock = DisplayClock()
    private let surfaceLayer = CALayer()
    private let chromeView = FlippedContentView()
    private let chromeLayer = CALayer()
    private let contentView = FlippedContentView()
    private let contentLayer = CALayer()
    private let editOutlineLayer = CAShapeLayer()
    private var blurView: NSVisualEffectView?
    private var tracking: NSTrackingArea?
    private var isEditing = false
    private var isEditTarget = false
    private var clickThroughMode: ClickThroughMode = .disabled
    private var suppressMenuBar = false
    private var menuBarGuard: MenuBarGuard?
    private var globalMonitor: Any?
    private var localMonitor: Any?
    private var hoverSafetyTimer: Timer?
    private var cgDisplayBounds: CGRect = .zero
    private var screenOriginX: CGFloat = 0
    private var primaryScreenHeight: CGFloat = 956
    private var surfaceOpacitySpring: SpringValue?
    private var surfaceScaleSpring: SpringValue?
    private var surfaceOffsetXSpring: SpringValue?
    private var surfaceOffsetYSpring: SpringValue?
    private var exitCompletion: (() -> Void)?
    private var lastAppliedBackground: String?
    private var lastAppliedBorderColor: String?
    private var lastAppliedBorderWidth: Double = -1
    private var lastAppliedRadius: CGFloat = -1
    private var lastAppliedBlur: String?
    private var lastAppliedAppearance: String?
    private var lastAppliedBounds: CGRect = .zero
    private var surfaceStyleApplied = false

    init(frame frameRect: NSRect, scale: CGFloat) {
        self.tree = NodeLayerTree(scale: scale)
        super.init(frame: frameRect)
        surfaceLayer.isGeometryFlipped = true
        layer = surfaceLayer
        wantsLayer = true

        chromeView.frame = CGRect(origin: .zero, size: frameRect.size)
        chromeView.autoresizingMask = [.width, .height]
        chromeLayer.isGeometryFlipped = true
        chromeLayer.cornerCurve = .continuous
        chromeView.layer = chromeLayer
        chromeView.wantsLayer = true
        addSubview(chromeView)

        contentView.frame = chromeView.bounds
        contentView.autoresizingMask = [.width, .height]
        contentLayer.isGeometryFlipped = true
        contentView.layer = contentLayer
        contentView.wantsLayer = true
        contentLayer.addSublayer(tree.rootLayer)

        editOutlineLayer.fillColor = nil
        editOutlineLayer.strokeColor = NSColor(srgbRed: 0.22, green: 0.74, blue: 0.97, alpha: 0.9).cgColor
        editOutlineLayer.lineWidth = 1.5
        editOutlineLayer.lineDashPattern = [4, 3]
        editOutlineLayer.isHidden = true
        contentLayer.addSublayer(editOutlineLayer)

        chromeView.addSubview(contentView)

        tree.onNeedAnimation = { [weak self] in self?.startClock() }
        clock.onTick = { [weak self] dt in
            guard let self else { return }
            let surfaceActive = self.stepSurfaceTransition(dt: dt)
            if self.exitCompletion != nil {
                if !surfaceActive {
                    self.clock.stop()
                    let done = self.exitCompletion
                    self.exitCompletion = nil
                    self.teardown()
                    done?()
                }
                return
            }
            let treeActive = self.tree.step(dt: dt)
            if !treeActive && !surfaceActive {
                self.clock.stop()
            }
        }
    }

    func playEnter(patch: VisualPatch, config: SpringConfig) {
        let startOp = CGFloat(patch.opacity ?? 1)
        let startSc = CGFloat(patch.scale ?? 1)
        let startOX = CGFloat(patch.offsetX ?? 0)
        let startOY = CGFloat(patch.offsetY ?? 0)
        var motionWithoutOvershoot = config
        motionWithoutOvershoot.damping = max(config.damping, 2 * sqrt(config.stiffness))
        surfaceOpacitySpring = SpringValue(startOp, config: config)
        surfaceScaleSpring = SpringValue(startSc, config: motionWithoutOvershoot)
        surfaceOffsetXSpring = SpringValue(startOX, config: motionWithoutOvershoot)
        surfaceOffsetYSpring = SpringValue(startOY, config: motionWithoutOvershoot)
        surfaceOpacitySpring?.set(1, config: config)
        surfaceScaleSpring?.set(1)
        surfaceOffsetXSpring?.set(0)
        surfaceOffsetYSpring?.set(0)
        applySurfaceTransform(opacity: startOp, scale: startSc, offsetX: startOX, offsetY: startOY)
        startClock()
    }

    func playExit(patch: VisualPatch, config: SpringConfig, completion: @escaping () -> Void) {
        tree.onEvent = nil
        tree.handleHover(at: nil)
        setEditTarget(false)
        exitCompletion = completion
        surfaceOpacitySpring = SpringValue(window?.alphaValue ?? 1, config: config)
        surfaceScaleSpring = SpringValue(surfaceScaleSpring?.value ?? 1, config: config)
        surfaceOffsetXSpring = SpringValue(surfaceOffsetXSpring?.value ?? 0, config: config)
        surfaceOffsetYSpring = SpringValue(surfaceOffsetYSpring?.value ?? 0, config: config)
        surfaceOpacitySpring?.set(CGFloat(patch.opacity ?? 0), config: config)
        surfaceScaleSpring?.set(CGFloat(patch.scale ?? 1), config: config)
        surfaceOffsetXSpring?.set(CGFloat(patch.offsetX ?? 0), config: config)
        surfaceOffsetYSpring?.set(CGFloat(patch.offsetY ?? 0), config: config)
        startClock()
    }

    private func stepSurfaceTransition(dt: CGFloat) -> Bool {
        guard surfaceOpacitySpring != nil || surfaceScaleSpring != nil || surfaceOffsetXSpring != nil || surfaceOffsetYSpring != nil else {
            return false
        }
        var active = false
        if var s = surfaceOpacitySpring {
            if s.step(dt: dt) { active = true }
            surfaceOpacitySpring = s
        }
        if var s = surfaceScaleSpring {
            if s.step(dt: dt) { active = true }
            surfaceScaleSpring = s
        }
        if var s = surfaceOffsetXSpring {
            if s.step(dt: dt) { active = true }
            surfaceOffsetXSpring = s
        }
        if var s = surfaceOffsetYSpring {
            if s.step(dt: dt) { active = true }
            surfaceOffsetYSpring = s
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        applySurfaceTransform(
            opacity: surfaceOpacitySpring?.value ?? 1,
            scale: surfaceScaleSpring?.value ?? 1,
            offsetX: surfaceOffsetXSpring?.value ?? 0,
            offsetY: surfaceOffsetYSpring?.value ?? 0
        )
        CATransaction.commit()
        window?.invalidateShadow()
        if !active && exitCompletion == nil {
            surfaceOpacitySpring = nil
            surfaceScaleSpring = nil
            surfaceOffsetXSpring = nil
            surfaceOffsetYSpring = nil
        }
        return active
    }

    private func applySurfaceTransform(opacity: CGFloat, scale: CGFloat, offsetX: CGFloat, offsetY: CGFloat) {
        let clampedOpacity = max(0, min(1, opacity))
        if exitCompletion == nil {
            surfaceLayer.opacity = Float(clampedOpacity)
        } else {
            window?.alphaValue = clampedOpacity
        }
        if scale == 1 && offsetX == 0 && offsetY == 0 {
            surfaceLayer.sublayerTransform = CATransform3DIdentity
            return
        }
        let cx = bounds.midX
        let cy = bounds.midY
        var t = CATransform3DIdentity
        t = CATransform3DTranslate(t, cx + offsetX, cy + offsetY, 0)
        t = CATransform3DScale(t, scale, scale, 1)
        t = CATransform3DTranslate(t, -cx, -cy, 0)
        surfaceLayer.sublayerTransform = t
    }

    required init?(coder: NSCoder) { fatalError() }

    func setDisplay(_ id: CGDirectDisplayID) {
        cgDisplayBounds = CGDisplayBounds(id)
        let matched = NSScreen.screens.first(where: { NotchMetrics.displayID(for: $0) == id }) ?? NSScreen.main ?? NSScreen.screens.first
        screenOriginX = matched?.frame.minX ?? cgDisplayBounds.minX
        primaryScreenHeight = NSScreen.screens.first?.frame.height ?? cgDisplayBounds.height
        clock.setDisplay(id)
    }

    func configurePointerBehavior(clickThrough: ClickThroughMode, suppressMenuBar: Bool, displayID: CGDirectDisplayID) {
        self.clickThroughMode = clickThrough
        self.suppressMenuBar = suppressMenuBar
        setDisplay(displayID)

        if suppressMenuBar {
            if menuBarGuard == nil { menuBarGuard = MenuBarGuard() }
        } else {
            menuBarGuard?.restore()
            menuBarGuard = nil
        }

        let needsMonitor = clickThrough == .empty || suppressMenuBar
        if needsMonitor {
            installPointerMonitors()
        } else {
            removePointerMonitors()
        }

        if let panel = window {
            switch clickThrough {
            case .all:
                panel.ignoresMouseEvents = true
            case .disabled:
                panel.ignoresMouseEvents = false
            case .empty:
                handleGlobalPointer()
            }
        }
    }

    private func installPointerMonitors() {
        if globalMonitor == nil {
            globalMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .leftMouseUp]) { [weak self] _ in
                self?.handleGlobalPointer()
            }
        }
        if localMonitor == nil {
            localMonitor = NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .leftMouseUp]) { [weak self] event in
                self?.handleGlobalPointer()
                return event
            }
        }
    }

    private func removePointerMonitors() {
        hoverSafetyTimer?.invalidate()
        hoverSafetyTimer = nil
        if let globalMonitor {
            NSEvent.removeMonitor(globalMonitor)
            self.globalMonitor = nil
        }
        if let localMonitor {
            NSEvent.removeMonitor(localMonitor)
            self.localMonitor = nil
        }
    }

    private func syncHoverSafetyTimer() {
        let shouldRun = clickThroughMode == .empty && (tree.hasHover || (menuBarGuard?.isArmed ?? false))
        if shouldRun {
            if hoverSafetyTimer == nil {
                hoverSafetyTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
                    self?.handleGlobalPointer()
                }
            }
        } else if hoverSafetyTimer != nil {
            hoverSafetyTimer?.invalidate()
            hoverSafetyTimer = nil
        }
    }

    private func handleGlobalPointer() {
        guard let panel = window else { return }
        if isEditing {
            updateEditTarget(in: panel)
            return
        }
        let mouse = NSEvent.mouseLocation
        let frame = panel.frame
        let localPoint = CGPoint(x: mouse.x - frame.minX, y: frame.maxY - mouse.y)
        let needsMenuGuard = suppressMenuBar && menuBarGuard != nil && (localPoint.y < 130 || (menuBarGuard?.isArmed ?? false))
        var contentBounds = CGRect.null
        var evaluatedBounds = false

        if clickThroughMode == .empty {
            let outsidePanel = localPoint.x < -12 || localPoint.x > frame.width + 12 || localPoint.y < -12 || localPoint.y > frame.height + 12
            if outsidePanel && !tree.isDragging {
                if !panel.ignoresMouseEvents {
                    panel.ignoresMouseEvents = true
                }
                if tree.hasHover {
                    tree.handleHover(at: nil)
                }
                if !needsMenuGuard {
                    syncHoverSafetyTimer()
                    return
                }
            } else {
                let margin: CGFloat = tree.hasHover ? 8 : 4
                let result = tree.evaluatePointer(at: localPoint, margin: margin, computeBounds: needsMenuGuard)
                contentBounds = result.contentBounds
                evaluatedBounds = needsMenuGuard
                let capture = result.hit || tree.isDragging
                if panel.ignoresMouseEvents == capture {
                    panel.ignoresMouseEvents = !capture
                }
            }
        }

        if needsMenuGuard, let guardObj = menuBarGuard {
            let cgPt = CGPoint(x: mouse.x, y: primaryScreenHeight - mouse.y)
            let content = evaluatedBounds ? contentBounds : tree.visibleContentBounds()
            if !content.isNull {
                let offsetX = frame.minX - screenOriginX
                let left = cgDisplayBounds.origin.x + offsetX + content.minX
                let right = cgDisplayBounds.origin.x + offsetX + content.maxX
                guardObj.update(pointerTopLeft: cgPt, displayBounds: cgDisplayBounds, zoneLeft: left, zoneRight: right)
            } else if guardObj.isArmed {
                guardObj.restore()
            }
        }

        syncHoverSafetyTimer()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        tracking = area
    }

    func applyPatchDirect(ops: [NodePatch], newRoot: UINode) -> Bool {
        tree.applyPatchDirect(ops: ops, newRoot: newRoot, in: CGRect(origin: .zero, size: bounds.size), animated: true)
    }

    func update(node: UINode?, spec: GenericSurfaceSpec) {
        let radius = CGFloat(spec.radius ?? (spec.fullscreen == true ? 0 : 12))
        let boundsChanged = lastAppliedBounds != bounds
        if boundsChanged {
            chromeView.frame = bounds
            contentView.frame = chromeView.bounds
        }

        let blurChanged = !surfaceStyleApplied
            || lastAppliedBlur != spec.blur
            || lastAppliedAppearance != spec.appearance
            || lastAppliedRadius != radius
            || boundsChanged
        if blurChanged {
            configureBlur(spec.blur, appearance: spec.appearance, radius: radius)
            lastAppliedBlur = spec.blur
            lastAppliedAppearance = spec.appearance
        }

        let styleChanged = !surfaceStyleApplied
            || lastAppliedBackground != spec.background
            || lastAppliedBorderColor != spec.borderColor
            || lastAppliedBorderWidth != (spec.borderWidth ?? 0)
            || lastAppliedRadius != radius
            || boundsChanged

        if styleChanged {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            if !surfaceStyleApplied || lastAppliedBackground != spec.background {
                chromeLayer.backgroundColor = spec.background.map { IslandPalette.parseCGColor($0) } ?? IslandPalette.clearCG
                lastAppliedBackground = spec.background
            }
            if !surfaceStyleApplied || lastAppliedBorderColor != spec.borderColor {
                chromeLayer.borderColor = spec.borderColor.map { IslandPalette.parseCGColor($0) }
                lastAppliedBorderColor = spec.borderColor
            }
            let bw = spec.borderWidth ?? 0
            if !surfaceStyleApplied || lastAppliedBorderWidth != bw {
                chromeLayer.borderWidth = CGFloat(bw)
                lastAppliedBorderWidth = bw
            }
            if !surfaceStyleApplied || lastAppliedRadius != radius {
                chromeLayer.cornerRadius = radius
                chromeLayer.masksToBounds = radius > 0
                lastAppliedRadius = radius
            }
            if boundsChanged {
                lastAppliedBounds = bounds
            }
            CATransaction.commit()
            surfaceStyleApplied = true
        }
        tree.update(node: node, in: CGRect(origin: .zero, size: bounds.size), animated: true)
        if isEditing {
            updateEditOutlinePath()
        }
    }

    private var visibleArea: CGRect {
        let hasOwnBackground = blurView != nil || (chromeLayer.backgroundColor?.alpha ?? 0) > 0
        let content = tree.visibleContentBounds().intersection(bounds)
        return hasOwnBackground || content.isEmpty ? bounds : content
    }

    var visibleFrameOnScreen: CGRect {
        window!.convertToScreen(convert(visibleArea, to: nil))
    }

    func setEditing(_ enabled: Bool) {
        isEditing = enabled
        if enabled {
            tree.handleHover(at: nil)
        } else {
            editGrabPoint = nil
            setEditTarget(false)
        }
        updateEditOutlinePath()
    }

    private func updateEditTarget(in panel: NSWindow) {
        guard NSEvent.pressedMouseButtons == 0 else { return }
        let pointer = NSEvent.mouseLocation
        let isInside = visibleFrameOnScreen.contains(pointer)
        panel.ignoresMouseEvents = !isInside
        setEditTarget(isInside && NSWindow.windowNumber(at: pointer, belowWindowWithWindowNumber: 0) == panel.windowNumber)
        updateEditOutlinePath()
    }

    private func setEditTarget(_ isTarget: Bool) {
        guard isTarget != isEditTarget else { return }
        isEditTarget = isTarget
        if isTarget {
            NSCursor.openHand.push()
        } else {
            NSCursor.pop()
        }
        editOutlineLayer.lineWidth = isTarget ? 3 : 1.5
        editOutlineLayer.lineDashPattern = isTarget ? nil : [4, 3]
    }

    private func updateEditOutlinePath() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        editOutlineLayer.isHidden = !isEditing
        if isEditing {
            editOutlineLayer.frame = bounds
            let inset = visibleArea.insetBy(dx: 1, dy: 1)
            let r = min(lastAppliedRadius, min(inset.width, inset.height) / 2)
            editOutlineLayer.path = CGPath(roundedRect: inset, cornerWidth: max(0, r), cornerHeight: max(0, r), transform: nil)
        } else {
            editOutlineLayer.path = nil
        }
        CATransaction.commit()
    }

    func teardown() {
        removePointerMonitors()
        menuBarGuard?.restore()
        menuBarGuard = nil
        tree.onEvent = nil
        tree.onNeedAnimation = nil
        tree.handleHover(at: nil)
        setEditTarget(false)
        stopClock()
    }

    private func configureBlur(_ mode: String?, appearance: String?, radius: CGFloat) {
        guard let material = Self.blurMaterial(mode) else {
            blurView?.removeFromSuperview()
            blurView = nil
            return
        }
        let view: NSVisualEffectView
        if let existing = blurView {
            view = existing
        } else {
            let v = NSVisualEffectView(frame: chromeView.bounds)
            v.autoresizingMask = [.width, .height]
            v.blendingMode = .behindWindow
            v.state = .active
            v.wantsLayer = true
            chromeView.addSubview(v, positioned: .below, relativeTo: contentView)
            blurView = v
            view = v
        }
        view.frame = chromeView.bounds
        view.material = material
        view.appearance = NSAppearance(named: appearance == "light" ? .aqua : .darkAqua)
        view.layer?.cornerCurve = .continuous
        view.layer?.cornerRadius = radius
        view.layer?.masksToBounds = radius > 0
    }

    private static func blurMaterial(_ mode: String?) -> NSVisualEffectView.Material? {
        switch mode?.lowercased() {
        case "hud": return .hudWindow
        case "popover": return .popover
        case "sidebar": return .sidebar
        case "menu": return .menu
        case "under-window": return .underWindowBackground
        case "sheet": return .sheet
        case "header": return .headerView
        default: return nil
        }
    }

    func startClock() { clock.start() }
    func stopClock() { clock.stop() }

    override func mouseMoved(with event: NSEvent) {
        if isEditing || clickThroughMode != .disabled { return }
        tree.handleHover(at: convert(event.locationInWindow, from: nil))
    }

    override func mouseEntered(with event: NSEvent) {
        if isEditing || clickThroughMode != .disabled { return }
        tree.handleHover(at: convert(event.locationInWindow, from: nil))
    }

    override func mouseExited(with event: NSEvent) {
        setEditTarget(false)
        if isEditing || clickThroughMode != .disabled { return }
        tree.handleHover(at: nil)
    }

    override func mouseDown(with event: NSEvent) {
        if isEditing {
            editGrabPoint = event.locationInWindow
            return
        }
        if event.modifierFlags.contains(.control) {
            rightMouseDown(with: event)
            return
        }
        if !tree.handleMouseDown(at: convert(event.locationInWindow, from: nil)) {
            if isDraggable {
                window?.performDrag(with: event)
            } else {
                super.mouseDown(with: event)
            }
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        if isEditing { return }
        if !tree.handleRightMouseDown(at: convert(event.locationInWindow, from: nil)) {
            super.rightMouseDown(with: event)
        }
    }

    override func scrollWheel(with event: NSEvent) {
        if isEditing { return }
        if !tree.handleScroll(at: convert(event.locationInWindow, from: nil), deltaY: event.scrollingDeltaY) {
            super.scrollWheel(with: event)
        }
    }

    override func mouseDragged(with event: NSEvent) {
        if isEditing {
            guard let editGrabPoint else { return }
            let pointer = NSEvent.mouseLocation
            let origin = CGPoint(x: pointer.x - editGrabPoint.x, y: pointer.y - editGrabPoint.y)
            onEditDrag?(origin)
            return
        }
        tree.handleMouseDragged(at: convert(event.locationInWindow, from: nil))
    }

    override func mouseUp(with event: NSEvent) {
        if isEditing {
            editGrabPoint = nil
            onEditDragEnd?()
            return
        }
        let p = convert(event.locationInWindow, from: nil)
        _ = tree.handleMouseUp(at: p)
        if clickThroughMode == .empty {
            handleGlobalPointer()
        } else {
            tree.handleHover(at: p)
        }
    }
}

enum SurfacePositionStore {
    private struct StoredEntry: Codable {
        var x: Double
        var y: Double
        var signature: String?
    }

    private static var path: String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        return "\(home)/Library/Application Support/quickzsh-svelte/positions.json"
    }

    private static var cache: [String: StoredEntry]?
    private static var pendingFlush: DispatchWorkItem?

    private static func readAll() -> [String: StoredEntry] {
        if let cache { return cache }
        guard let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
              let decoded = try? JSONDecoder().decode([String: StoredEntry].self, from: data) else {
            cache = [:]
            return [:]
        }
        cache = decoded
        return decoded
    }

    private static func scheduleFlush() {
        pendingFlush?.cancel()
        let work = DispatchWorkItem {
            flushNow()
        }
        pendingFlush = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: work)
    }

    static func flushNow() {
        pendingFlush?.cancel()
        pendingFlush = nil
        guard let cache else { return }
        let url = URL(fileURLWithPath: path)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(cache) {
            try? data.write(to: url, options: .atomic)
        }
    }

    static func load(key: String, signature: String) -> CGPoint? {
        guard let entry = readAll()[key] else { return nil }
        if let storedSig = entry.signature, storedSig != signature {
            return nil
        }
        return CGPoint(x: entry.x, y: entry.y)
    }

    static func save(key: String, topLeft: CGPoint, signature: String) {
        var map = readAll()
        map[key] = StoredEntry(x: Double(topLeft.x), y: Double(topLeft.y), signature: signature)
        cache = map
        scheduleFlush()
    }

    static func removePrefix(id: String) {
        var map = readAll()
        let keys = map.keys.filter { $0 == id || $0.hasPrefix("\(id)@") }
        guard !keys.isEmpty else { return }
        for k in keys { map.removeValue(forKey: k) }
        cache = map
        flushNow()
    }

    static func removeAll() {
        cache = [:]
        flushNow()
    }
}
