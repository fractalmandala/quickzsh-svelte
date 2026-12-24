import AppKit
import AudioToolbox
import CoreAudio
import Darwin
import Foundation
import IOKit.ps
import Network

final class SystemMonitor {
    var onUpdate: ((_ topic: String, _ payload: SystemDataPayload) -> Void)?
    let windowMonitor = WindowMonitor()

    private var activeTopics: Set<String> = []
    private var appObserver: NSObjectProtocol?
    private var lowPowerObserver: NSObjectProtocol?
    private var powerSourceRunLoopSource: CFRunLoopSource?
    private var statsTimer: Timer?
    private var previousCPUTicks: (user: UInt64, system: UInt64, idle: UInt64, nice: UInt64)?

    private var screenObserver: NSObjectProtocol?
    private var diskTimer: Timer?
    private var pathMonitor: NWPathMonitor?
    private let networkQueue = DispatchQueue(label: "com.quickzsh-svelte.system.network", qos: .utility)

    private var audioDeviceListener: AudioObjectPropertyListenerBlock?
    private var audioPropListener: AudioObjectPropertyListenerBlock?
    private static let virtualMainVolumeSelector: AudioObjectPropertySelector = 0x766D7663

    private var monitoredAudioDevice: AudioDeviceID = kAudioObjectUnknown

    private var appearanceThemeObserver: NSObjectProtocol?
    private var appearanceColorObserver: NSObjectProtocol?

    private var lastFrontApp: FrontAppSnapshot?
    private var lastBattery: BatterySnapshot?
    private var lastStats: SystemStatsSnapshot?
    private var lastScreen: ScreenSnapshot?
    private var lastDisk: DiskSnapshot?
    private var lastNetwork: NetworkSnapshot?
    private var lastAudio: AudioSnapshot?
    private var lastAppearance: AppearanceSnapshot?

    init() {
        windowMonitor.onUpdate = { [weak self] snapshot in
            self?.onUpdate?("windows", SystemDataPayload(windows: snapshot))
        }
    }

    deinit {
        stop()
    }

    func updateSubscriptions(_ next: Set<String>) {
        let added = next.subtracting(activeTopics)
        let removed = activeTopics.subtracting(next)
        activeTopics = next

        if removed.contains("frontApp") { stopFrontApp() }
        if removed.contains("battery") { stopBattery() }
        if removed.contains("system") { stopStats() }
        if removed.contains("screen") { stopScreen() }
        if removed.contains("disk") { stopDisk() }
        if removed.contains("network") { stopNetwork() }
        if removed.contains("audio") { stopAudio() }
        if removed.contains("appearance") { stopAppearance() }
        if removed.contains("windows") { windowMonitor.publishesUpdates = false }

        if added.contains("frontApp") { startFrontApp() }
        if added.contains("battery") { startBattery() }
        if added.contains("system") { startStats() }
        if added.contains("screen") { startScreen() }
        if added.contains("disk") { startDisk() }
        if added.contains("network") { startNetwork() }
        if added.contains("audio") { startAudio() }
        if added.contains("appearance") { startAppearance() }
        if added.contains("windows") { windowMonitor.publishesUpdates = true }
    }

    func stop() {
        activeTopics.removeAll()
        stopFrontApp()
        stopBattery()
        stopStats()
        stopScreen()
        stopDisk()
        stopNetwork()
        stopAudio()
        stopAppearance()
        windowMonitor.publishesUpdates = false
        windowMonitor.reservedBottom = ReservedBottom()
    }

    private func startFrontApp() {
        emitFrontApp(force: true)
        appObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.emitFrontApp(force: false)
        }
    }

    private func stopFrontApp() {
        if let appObserver {
            NSWorkspace.shared.notificationCenter.removeObserver(appObserver)
            self.appObserver = nil
        }
        lastFrontApp = nil
    }

    private func emitFrontApp(force: Bool) {
        let app = NSWorkspace.shared.frontmostApplication
        let snapshot = FrontAppSnapshot(
            name: app?.localizedName ?? "",
            bundleId: app?.bundleIdentifier ?? ""
        )
        if !force && snapshot == lastFrontApp { return }
        lastFrontApp = snapshot
        onUpdate?("frontApp", SystemDataPayload(frontApp: snapshot))
    }

    private func startBattery() {
        emitBattery(force: true)
        let context = Unmanaged.passUnretained(self).toOpaque()
        if let source = IOPSNotificationCreateRunLoopSource({ ctx in
            guard let ctx else { return }
            let monitor = Unmanaged<SystemMonitor>.fromOpaque(ctx).takeUnretainedValue()
            DispatchQueue.main.async {
                monitor.emitBattery(force: false)
            }
        }, context)?.takeRetainedValue() {
            CFRunLoopAddSource(CFRunLoopGetMain(), source, .defaultMode)
            powerSourceRunLoopSource = source
        }

        lowPowerObserver = NotificationCenter.default.addObserver(
            forName: NSNotification.Name.NSProcessInfoPowerStateDidChange,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.emitBattery(force: false)
        }
    }

    private func stopBattery() {
        if let source = powerSourceRunLoopSource {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .defaultMode)
            powerSourceRunLoopSource = nil
        }
        if let lowPowerObserver {
            NotificationCenter.default.removeObserver(lowPowerObserver)
            self.lowPowerObserver = nil
        }
        lastBattery = nil
    }

    private func emitBattery(force: Bool) {
        let snapshot = readBattery()
        if !force && snapshot == lastBattery { return }
        lastBattery = snapshot
        onUpdate?("battery", SystemDataPayload(battery: snapshot))
    }

    private func readBattery() -> BatterySnapshot {
        let lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let list = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else {
            return BatterySnapshot(percent: 100, charging: false, pluggedIn: true, lowPowerMode: lowPower, hasBattery: false)
        }
        for ps in list {
            guard let desc = IOPSGetPowerSourceDescription(info, ps)?.takeUnretainedValue() as? [String: Any],
                  (desc[kIOPSTypeKey as String] as? String) == (kIOPSInternalBatteryType as String) else {
                continue
            }
            let current = (desc[kIOPSCurrentCapacityKey as String] as? Int) ?? 0
            let maxCap = max(1, (desc[kIOPSMaxCapacityKey as String] as? Int) ?? 100)
            let pct = max(0, min(100, Int((Double(current) / Double(maxCap) * 100.0).rounded())))
            let charging = (desc[kIOPSIsChargingKey as String] as? Bool) ?? false
            let sourceState = (desc[kIOPSPowerSourceStateKey as String] as? String) ?? ""
            let pluggedIn = sourceState == (kIOPSACPowerValue as String) || charging
            return BatterySnapshot(percent: pct, charging: charging, pluggedIn: pluggedIn, lowPowerMode: lowPower, hasBattery: true)
        }
        return BatterySnapshot(percent: 100, charging: false, pluggedIn: true, lowPowerMode: lowPower, hasBattery: false)
    }

    private func startStats() {
        previousCPUTicks = readCPUTicks()
        emitStats()
        statsTimer?.invalidate()
        statsTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            self?.emitStats()
        }
    }

    private func stopStats() {
        statsTimer?.invalidate()
        statsTimer = nil
        previousCPUTicks = nil
        lastStats = nil
    }

    private func emitStats() {
        let cpu = readCPUPercent()
        let (usedGB, totalGB, memPct) = readMemory()
        let snapshot = SystemStatsSnapshot(
            cpu: cpu,
            memoryUsedGB: (usedGB * 10).rounded() / 10,
            memoryTotalGB: (totalGB * 10).rounded() / 10,
            memoryPercent: memPct
        )
        if snapshot == lastStats { return }
        lastStats = snapshot
        onUpdate?("system", SystemDataPayload(system: snapshot))
    }

    private func readCPUTicks() -> (user: UInt64, system: UInt64, idle: UInt64, nice: UInt64)? {
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info_data_t>.stride / MemoryLayout<integer_t>.stride)
        var info = host_cpu_load_info_data_t()
        let result = withUnsafeMutablePointer(to: &info) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &count)
            }
        }
        guard result == KERN_SUCCESS else { return nil }
        return (
            user: UInt64(info.cpu_ticks.0),
            system: UInt64(info.cpu_ticks.1),
            idle: UInt64(info.cpu_ticks.2),
            nice: UInt64(info.cpu_ticks.3)
        )
    }

    private func readCPUPercent() -> Int {
        guard let current = readCPUTicks() else { return 0 }
        defer { previousCPUTicks = current }
        guard let prev = previousCPUTicks else { return 0 }
        let dUser = current.user &- prev.user
        let dSys = current.system &- prev.system
        let dIdle = current.idle &- prev.idle
        let dNice = current.nice &- prev.nice
        let total = dUser + dSys + dIdle + dNice
        guard total > 0 else { return 0 }
        let busy = dUser + dSys + dNice
        return max(0, min(100, Int((Double(busy) / Double(total) * 100.0).rounded())))
    }

    private func readMemory() -> (usedGB: Double, totalGB: Double, percent: Int) {
        let totalBytes = Double(ProcessInfo.processInfo.physicalMemory)
        let totalGB = totalBytes / 1_073_741_824.0
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.stride / MemoryLayout<integer_t>.stride)
        var vm = vm_statistics64_data_t()
        let res = withUnsafeMutablePointer(to: &vm) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count)
            }
        }
        guard res == KERN_SUCCESS else {
            return (0, totalGB, 0)
        }
        let pageSize = Double(vm_kernel_page_size)
        let active = Double(vm.active_count)
        let wired = Double(vm.wire_count)
        let compressed = Double(vm.compressor_page_count)
        let usedBytes = (active + wired + compressed) * pageSize
        let usedGB = usedBytes / 1_073_741_824.0
        let pct = totalBytes > 0 ? max(0, min(100, Int((usedBytes / totalBytes * 100.0).rounded()))) : 0
        return (usedGB, totalGB, pct)
    }

    private func startScreen() {
        emitScreen(force: true)
        screenObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.emitScreen(force: false)
        }
    }

    private func stopScreen() {
        if let screenObserver {
            NotificationCenter.default.removeObserver(screenObserver)
            self.screenObserver = nil
        }
        lastScreen = nil
    }

    private func emitScreen(force: Bool) {
        let screens = NSScreen.screens
        let mainID = NSScreen.main.map { NotchMetrics.displayID(for: $0) }
        var displays: [DisplaySnapshot] = []
        displays.reserveCapacity(screens.count)

        for screen in screens {
            let m = NotchMetrics.metrics(for: screen)
            let isBuiltin = CGDisplayIsBuiltin(m.displayID) != 0
            let menuBarH = max(0, Double(screen.frame.maxY - screen.visibleFrame.maxY))
            displays.append(DisplaySnapshot(
                id: m.displayID,
                width: Double(screen.frame.width),
                height: Double(screen.frame.height),
                x: Double(screen.frame.minX),
                y: Double(screen.frame.minY),
                scale: Double(m.scale),
                isMain: mainID == m.displayID,
                isBuiltin: isBuiltin,
                hasNotch: m.hasNotch,
                notchWidth: Double(m.notchWidth),
                notchHeight: Double(m.notchHeight),
                notchCenterX: Double(m.notchCenterX - screen.frame.minX),
                menuBarHeight: menuBarH
            ))
        }

        let primaryScreen = screens.first(where: { CGDisplayIsBuiltin(NotchMetrics.displayID(for: $0)) != 0 })
            ?? NSScreen.main
            ?? screens.first
        let snapshot: ScreenSnapshot
        if let screen = primaryScreen {
            let m = NotchMetrics.metrics(for: screen)
            let menuBarH = max(0, Double(screen.frame.maxY - screen.visibleFrame.maxY))
            snapshot = ScreenSnapshot(
                width: Double(screen.frame.width),
                height: Double(screen.frame.height),
                visibleWidth: Double(screen.visibleFrame.width),
                visibleHeight: Double(screen.visibleFrame.height),
                scale: Double(m.scale),
                hasNotch: m.hasNotch,
                notchWidth: Double(m.notchWidth),
                notchHeight: Double(m.notchHeight),
                notchCenterX: Double(m.notchCenterX - screen.frame.minX),
                menuBarHeight: menuBarH,
                displays: displays
            )
        } else {
            snapshot = ScreenSnapshot(
                width: 1470,
                height: 956,
                visibleWidth: 1470,
                visibleHeight: 924,
                scale: 2,
                hasNotch: false,
                notchWidth: 179,
                notchHeight: 32,
                notchCenterX: 735,
                menuBarHeight: 32,
                displays: displays
            )
        }

        if !force && snapshot == lastScreen { return }
        lastScreen = snapshot
        onUpdate?("screen", SystemDataPayload(screen: snapshot))
    }

    private func startDisk() {
        emitDisk(force: true)
        diskTimer?.invalidate()
        diskTimer = Timer.scheduledTimer(withTimeInterval: 15.0, repeats: true) { [weak self] _ in
            self?.emitDisk(force: false)
        }
    }

    private func stopDisk() {
        diskTimer?.invalidate()
        diskTimer = nil
        lastDisk = nil
    }

    private func emitDisk(force: Bool) {
        let url = URL(fileURLWithPath: "/")
        let keys: Set<URLResourceKey> = [
            .volumeTotalCapacityKey,
            .volumeAvailableCapacityForImportantUsageKey,
            .volumeAvailableCapacityKey
        ]
        let values = try? url.resourceValues(forKeys: keys)
        let totalBytes = Double(values?.volumeTotalCapacity ?? 0)
        let freeBytes = Double(values?.volumeAvailableCapacityForImportantUsage ?? Int64(values?.volumeAvailableCapacity ?? 0))
        let usedBytes = max(0, totalBytes - freeBytes)
        let gb = 1_000_000_000.0
        let totalGB = (totalBytes / gb * 10).rounded() / 10
        let freeGB = (freeBytes / gb * 10).rounded() / 10
        let usedGB = (usedBytes / gb * 10).rounded() / 10
        let usedPercent = totalBytes > 0 ? max(0, min(100, Int((usedBytes / totalBytes * 100.0).rounded()))) : 0
        let snapshot = DiskSnapshot(
            path: "/",
            totalGB: totalGB,
            usedGB: usedGB,
            freeGB: freeGB,
            usedPercent: usedPercent
        )
        if !force && snapshot == lastDisk { return }
        lastDisk = snapshot
        onUpdate?("disk", SystemDataPayload(disk: snapshot))
    }

    private func startNetwork() {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            let snapshot = Self.readNetwork(path: path)
            DispatchQueue.main.async {
                guard let self, self.activeTopics.contains("network") else { return }
                if snapshot == self.lastNetwork { return }
                self.lastNetwork = snapshot
                self.onUpdate?("network", SystemDataPayload(network: snapshot))
            }
        }
        pathMonitor = monitor
        monitor.start(queue: networkQueue)
    }

    private func stopNetwork() {
        pathMonitor?.cancel()
        pathMonitor = nil
        lastNetwork = nil
    }

    private static func readNetwork(path: NWPath) -> NetworkSnapshot {
        let connected = path.status == .satisfied
        let interfaceType: String
        if !connected {
            interfaceType = "none"
        } else if path.usesInterfaceType(.wifi) {
            interfaceType = "wifi"
        } else if path.usesInterfaceType(.wiredEthernet) {
            interfaceType = "ethernet"
        } else if path.usesInterfaceType(.cellular) {
            interfaceType = "cellular"
        } else {
            interfaceType = "other"
        }
        let primaryInterface = path.availableInterfaces.first(where: { path.usesInterfaceType($0.type) })
            ?? path.availableInterfaces.first
        let ifName = primaryInterface?.name ?? ""
        let ip = connected ? Self.ipv4Address(for: ifName) : ""
        return NetworkSnapshot(
            connected: connected,
            interfaceType: interfaceType,
            interfaceName: ifName,
            ip: ip,
            isExpensive: path.isExpensive,
            isConstrained: path.isConstrained
        )
    }

    private static func ipv4Address(for interfaceName: String) -> String {
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return "" }
        defer { freeifaddrs(ifaddr) }

        var fallback = ""
        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let current = ptr {
            let addr = current.pointee
            if let sa = addr.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET) {
                let name = String(cString: addr.ifa_name)
                if (Int32(addr.ifa_flags) & IFF_LOOPBACK) == 0 {
                    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    if getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                        let ip = String(cString: host)
                        if !interfaceName.isEmpty && name == interfaceName {
                            return ip
                        }
                        if fallback.isEmpty {
                            fallback = ip
                        }
                    }
                }
            }
            ptr = addr.ifa_next
        }
        return fallback
    }

    private func startAudio() {
        attachAudioDeviceListeners()
        emitAudio(force: true)

        var addr = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
            DispatchQueue.main.async {
                guard let self, self.activeTopics.contains("audio") else { return }
                self.attachAudioDeviceListeners()
                self.emitAudio(force: false)
            }
        }
        audioDeviceListener = block
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, DispatchQueue.main, block)
    }

    private func stopAudio() {
        detachAudioDeviceListeners()
        if let block = audioDeviceListener {
            var addr = AudioObjectPropertyAddress(
                mSelector: kAudioHardwarePropertyDefaultOutputDevice,
                mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain
            )
            AudioObjectRemovePropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, DispatchQueue.main, block)
            audioDeviceListener = nil
        }
        lastAudio = nil
    }

    private func attachAudioDeviceListeners() {
        detachAudioDeviceListeners()
        let deviceID = Self.defaultOutputDeviceID()
        guard deviceID != kAudioObjectUnknown else { return }
        monitoredAudioDevice = deviceID

        let propBlock: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
            DispatchQueue.main.async {
                self?.emitAudio(force: false)
            }
        }
        audioPropListener = propBlock

        var volAddr = AudioObjectPropertyAddress(
            mSelector: Self.virtualMainVolumeSelector,
            mScope: kAudioDevicePropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        AudioObjectAddPropertyListenerBlock(deviceID, &volAddr, DispatchQueue.main, propBlock)

        var muteAddr = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyMute,
            mScope: kAudioDevicePropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        AudioObjectAddPropertyListenerBlock(deviceID, &muteAddr, DispatchQueue.main, propBlock)
    }

    private func detachAudioDeviceListeners() {
        guard monitoredAudioDevice != kAudioObjectUnknown else { return }
        if let propBlock = audioPropListener {
            var volAddr = AudioObjectPropertyAddress(
                mSelector: Self.virtualMainVolumeSelector,
                mScope: kAudioDevicePropertyScopeOutput,
                mElement: kAudioObjectPropertyElementMain
            )
            AudioObjectRemovePropertyListenerBlock(monitoredAudioDevice, &volAddr, DispatchQueue.main, propBlock)

            var muteAddr = AudioObjectPropertyAddress(
                mSelector: kAudioDevicePropertyMute,
                mScope: kAudioDevicePropertyScopeOutput,
                mElement: kAudioObjectPropertyElementMain
            )
            AudioObjectRemovePropertyListenerBlock(monitoredAudioDevice, &muteAddr, DispatchQueue.main, propBlock)
            audioPropListener = nil
        }
        monitoredAudioDevice = kAudioObjectUnknown
    }

    private func emitAudio(force: Bool) {
        let deviceID = Self.defaultOutputDeviceID()
        let snapshot: AudioSnapshot
        if deviceID == kAudioObjectUnknown {
            snapshot = AudioSnapshot(volume: 0, muted: true, deviceName: "")
        } else {
            let vol = Self.readAudioVolume(deviceID: deviceID)
            let muted = Self.readAudioMuted(deviceID: deviceID)
            let name = Self.readAudioDeviceName(deviceID: deviceID)
            snapshot = AudioSnapshot(volume: vol, muted: muted, deviceName: name)
        }
        if !force && snapshot == lastAudio { return }
        lastAudio = snapshot
        onUpdate?("audio", SystemDataPayload(audio: snapshot))
    }

    private static func defaultOutputDeviceID() -> AudioDeviceID {
        var deviceID = AudioDeviceID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        var addr = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &deviceID)
        return status == noErr ? deviceID : kAudioObjectUnknown
    }

    private static func readAudioVolume(deviceID: AudioDeviceID) -> Int {
        var vol: Float32 = 0
        var size = UInt32(MemoryLayout<Float32>.size)
        var addr = AudioObjectPropertyAddress(
            mSelector: Self.virtualMainVolumeSelector,
            mScope: kAudioDevicePropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        if AudioObjectHasProperty(deviceID, &addr),
           AudioObjectGetPropertyData(deviceID, &addr, 0, nil, &size, &vol) == noErr {
            return max(0, min(100, Int((Double(vol) * 100.0).rounded())))
        }
        var chAddr = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyVolumeScalar,
            mScope: kAudioDevicePropertyScopeOutput,
            mElement: 1
        )
        if AudioObjectHasProperty(deviceID, &chAddr),
           AudioObjectGetPropertyData(deviceID, &chAddr, 0, nil, &size, &vol) == noErr {
            return max(0, min(100, Int((Double(vol) * 100.0).rounded())))
        }
        return 0
    }

    private static func readAudioMuted(deviceID: AudioDeviceID) -> Bool {
        var muted: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        var addr = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyMute,
            mScope: kAudioDevicePropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        guard AudioObjectHasProperty(deviceID, &addr),
              AudioObjectGetPropertyData(deviceID, &addr, 0, nil, &size, &muted) == noErr else {
            return false
        }
        return muted != 0
    }

    private static func readAudioDeviceName(deviceID: AudioDeviceID) -> String {
        var name: Unmanaged<CFString>?
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        var addr = AudioObjectPropertyAddress(
            mSelector: kAudioObjectPropertyName,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        guard AudioObjectHasProperty(deviceID, &addr),
              AudioObjectGetPropertyData(deviceID, &addr, 0, nil, &size, &name) == noErr,
              let cfName = name?.takeRetainedValue() else {
            return ""
        }
        return cfName as String
    }

    private func startAppearance() {
        emitAppearance(force: true)
        appearanceThemeObserver = DistributedNotificationCenter.default().addObserver(
            forName: NSNotification.Name("AppleInterfaceThemeChangedNotification"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.emitAppearance(force: false)
        }
        appearanceColorObserver = DistributedNotificationCenter.default().addObserver(
            forName: NSNotification.Name("AppleColorPreferencesChangedNotification"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.emitAppearance(force: false)
        }
    }

    private func stopAppearance() {
        if let obs = appearanceThemeObserver {
            DistributedNotificationCenter.default().removeObserver(obs)
            appearanceThemeObserver = nil
        }
        if let obs = appearanceColorObserver {
            DistributedNotificationCenter.default().removeObserver(obs)
            appearanceColorObserver = nil
        }
        lastAppearance = nil
    }

    private func emitAppearance(force: Bool) {
        let dark = UserDefaults.standard.string(forKey: "AppleInterfaceStyle")?.lowercased() == "dark"
        let srgb = SRGBColor(NSColor.controlAccentColor)
        let accent = String(format: "#%02x%02x%02x", srgb.rByte, srgb.gByte, srgb.bByte)
        let snapshot = AppearanceSnapshot(dark: dark, accentColor: accent)
        if !force && snapshot == lastAppearance { return }
        lastAppearance = snapshot
        onUpdate?("appearance", SystemDataPayload(appearance: snapshot))
    }
}
