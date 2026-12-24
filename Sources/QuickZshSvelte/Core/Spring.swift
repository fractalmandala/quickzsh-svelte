import AppKit
import CoreGraphics
import Foundation
import QuartzCore

struct SpringConfig: Equatable {
    var stiffness: CGFloat
    var damping: CGFloat
    var epsilon: CGFloat = 0.001

    static let open = SpringConfig(stiffness: 420, damping: 29)
    static let close = SpringConfig(stiffness: 480, damping: 44)
    static let snappy = SpringConfig(stiffness: 560, damping: 35)
    static let crisp = SpringConfig(stiffness: 650, damping: 42)
    static let soft = SpringConfig(stiffness: 300, damping: 30)
    static let bouncy = SpringConfig(stiffness: 380, damping: 19)
    static let gentle = SpringConfig(stiffness: 200, damping: 26)
    static let wobbly = SpringConfig(stiffness: 260, damping: 13)

    var pixel: SpringConfig {
        SpringConfig(stiffness: stiffness, damping: damping, epsilon: 0.05)
    }

    func makeAnimation(keyPath: String, from: Any, to: Any) -> CASpringAnimation {
        let anim = CASpringAnimation(keyPath: keyPath)
        anim.mass = 1
        anim.stiffness = stiffness
        anim.damping = damping
        anim.fromValue = from
        anim.toValue = to
        anim.duration = anim.settlingDuration
        anim.fillMode = .backwards
        return anim
    }

    static func named(_ name: String?) -> SpringConfig? {
        switch name?.lowercased() {
        case "open": return .open
        case "close": return .close
        case "snappy": return .snappy
        case "crisp": return .crisp
        case "soft": return .soft
        case "bouncy": return .bouncy
        case "gentle": return .gentle
        case "wobbly": return .wobbly
        case "none", nil: return nil
        default: return .snappy
        }
    }

    static func fromDuration(_ duration: CGFloat, bounce: CGFloat = 0) -> SpringConfig {
        let d = max(0.08, min(4.0, duration))
        let b = max(-0.8, min(0.85, bounce))
        let omega = (2.0 * .pi) / d
        let stiffness = omega * omega
        let zeta = max(0.12, 1.0 - b)
        let damping = 2.0 * zeta * omega
        return SpringConfig(stiffness: stiffness, damping: damping)
    }

    static func resolve(_ spec: SpringSpec?) -> SpringConfig? {
        guard let spec else { return nil }
        switch spec {
        case .preset(let name):
            return named(name)
        case .custom(let stiffness, let damping, let duration, let bounce):
            if let k = stiffness {
                let clampedK = max(20, min(3000, CGFloat(k)))
                let c = CGFloat(damping ?? Double(2.0 * sqrt(clampedK) * 0.75))
                return SpringConfig(stiffness: clampedK, damping: max(2, min(400, c)))
            }
            if let dur = duration {
                return fromDuration(CGFloat(dur), bounce: CGFloat(bounce ?? 0))
            }
            if let b = bounce {
                return fromDuration(0.45, bounce: CGFloat(b))
            }
            return .snappy
        }
    }
}

struct SpringValue {
    var value: CGFloat
    var velocity: CGFloat = 0
    var target: CGFloat
    var config: SpringConfig

    init(_ initial: CGFloat, config: SpringConfig = .open) {
        self.value = initial
        self.target = initial
        self.config = config
    }

    mutating func snap(_ v: CGFloat) {
        value = v
        target = v
        velocity = 0
    }

    mutating func set(_ newTarget: CGFloat, config: SpringConfig? = nil) {
        target = newTarget
        if let config { self.config = config }
    }

    var isSettled: Bool {
        abs(value - target) < config.epsilon && abs(velocity) < config.epsilon * 10
    }

    @discardableResult
    mutating func step(dt: CGFloat) -> Bool {
        if isSettled {
            if value != target {
                value = target
                velocity = 0
                return true
            }
            return false
        }
        let clampedDt = min(dt, 1.0 / 30.0)
        let h = clampedDt * 0.5
        let k = config.stiffness
        let c = config.damping

        for _ in 0..<2 {
            let x1 = value - target
            let v1 = velocity
            let a1 = -k * x1 - c * v1

            let x2 = x1 + 0.5 * h * v1
            let v2 = v1 + 0.5 * h * a1
            let a2 = -k * x2 - c * v2

            let x3 = x1 + 0.5 * h * v2
            let v3 = v1 + 0.5 * h * a2
            let a3 = -k * x3 - c * v3

            let x4 = x1 + h * v3
            let v4 = v1 + h * a3
            let a4 = -k * x4 - c * v4

            value += (h / 6.0) * (v1 + 2 * v2 + 2 * v3 + v4)
            velocity += (h / 6.0) * (a1 + 2 * a2 + 2 * a3 + a4)
        }

        if isSettled {
            value = target
            velocity = 0
        }
        return true
    }
}

struct SpringColor {
    var r: SpringValue
    var g: SpringValue
    var b: SpringValue
    var a: SpringValue

    init(_ s: SRGBColor, config: SpringConfig = .snappy) {
        r = SpringValue(s.r, config: config)
        g = SpringValue(s.g, config: config)
        b = SpringValue(s.b, config: config)
        a = SpringValue(s.a, config: config)
    }

    init(_ color: NSColor, config: SpringConfig = .snappy) {
        self.init(SRGBColor(color), config: config)
    }

    mutating func snap(_ s: SRGBColor) {
        r.snap(s.r)
        g.snap(s.g)
        b.snap(s.b)
        a.snap(s.a)
    }

    mutating func set(_ s: SRGBColor, config: SpringConfig) {
        if s.a <= 0.001 {
            r.set(r.value, config: config)
            g.set(g.value, config: config)
            b.set(b.value, config: config)
            a.set(0, config: config)
            return
        }
        if a.value <= 0.001 {
            r.snap(s.r)
            g.snap(s.g)
            b.snap(s.b)
        } else {
            r.set(s.r, config: config)
            g.set(s.g, config: config)
            b.set(s.b, config: config)
        }
        a.set(s.a, config: config)
    }

    var isSettled: Bool {
        r.isSettled && g.isSettled && b.isSettled && a.isSettled
    }

    var srgb: SRGBColor {
        SRGBColor(
            r: max(0, min(1, r.value)),
            g: max(0, min(1, g.value)),
            b: max(0, min(1, b.value)),
            a: max(0, min(1, a.value))
        )
    }

    var cgColor: CGColor {
        CGColor(
            srgbRed: max(0, min(1, r.value)),
            green: max(0, min(1, g.value)),
            blue: max(0, min(1, b.value)),
            alpha: max(0, min(1, a.value))
        )
    }

    @discardableResult
    mutating func step(dt: CGFloat) -> Bool {
        let c1 = r.step(dt: dt)
        let c2 = g.step(dt: dt)
        let c3 = b.step(dt: dt)
        let c4 = a.step(dt: dt)
        return c1 || c2 || c3 || c4
    }
}

private final class DisplayScheduler: NSObject {
    static let shared = DisplayScheduler()

    private final class Driver: NSObject {
        let displayID: CGDirectDisplayID
        private var link: CADisplayLink?
        private var lastTime: CFTimeInterval = 0
        private var clocks: [ObjectIdentifier: WeakClock] = [:]
        private var activity: NSObjectProtocol?

        init(displayID: CGDirectDisplayID) {
            self.displayID = displayID
            super.init()
            rebuildLink()
        }

        deinit {
            stopLink()
            link?.invalidate()
        }

        func rebuildLink() {
            link?.invalidate()
            link = nil
            let screen = NSScreen.screens.first(where: { NotchMetrics.displayID(for: $0) == displayID })
                ?? NSScreen.main
                ?? NSScreen.screens.first
            guard let screen else { return }
            let dl = screen.displayLink(target: self, selector: #selector(onVSync(_:)))
            let maxFps = Float(max(60, min(120, screen.maximumFramesPerSecond)))
            dl.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: maxFps, preferred: maxFps)
            dl.isPaused = clocks.isEmpty
            dl.add(to: .main, forMode: .common)
            link = dl
        }

        func add(_ clock: DisplayClock) {
            let id = ObjectIdentifier(clock)
            let wasEmpty = clocks.isEmpty
            clocks[id] = WeakClock(clock)
            if wasEmpty {
                startLink()
            }
        }

        func remove(_ id: ObjectIdentifier) {
            clocks.removeValue(forKey: id)
            if clocks.isEmpty {
                stopLink()
            }
        }

        private func startLink() {
            if activity == nil {
                activity = ProcessInfo.processInfo.beginActivity(
                    options: [.userInteractive, .latencyCritical],
                    reason: "quickzsh-svelte animation"
                )
            }
            if link == nil { rebuildLink() }
            lastTime = 0
            link?.isPaused = false
        }

        private func stopLink() {
            guard link?.isPaused == false || activity != nil else { return }
            link?.isPaused = true
            lastTime = 0
            if let activity {
                ProcessInfo.processInfo.endActivity(activity)
                self.activity = nil
            }
        }

        @objc private func onVSync(_ sender: CADisplayLink) {
            let stamp = sender.timestamp > 0 ? sender.timestamp : CACurrentMediaTime()
            let fallback = sender.duration > 0 ? CGFloat(sender.duration) : (1.0 / 60.0)
            let rawDt = lastTime > 0 ? CGFloat(stamp - lastTime) : fallback
            lastTime = stamp
            let dt = max(1.0 / 240.0, min(rawDt, 1.0 / 30.0))

            var dead: [ObjectIdentifier] = []
            let snapshot = Array(clocks)
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            for (id, box) in snapshot {
                if let clock = box.value {
                    clock.deliverTick(dt: dt)
                } else {
                    dead.append(id)
                }
            }
            CATransaction.commit()
            for id in dead {
                clocks.removeValue(forKey: id)
            }
            if clocks.isEmpty {
                stopLink()
            }
        }
    }

    private struct WeakClock {
        weak var value: DisplayClock?
        init(_ value: DisplayClock) { self.value = value }
    }

    private var drivers: [CGDirectDisplayID: Driver] = [:]
    private var screenObserver: NSObjectProtocol?

    private override init() {
        super.init()
        screenObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            for driver in self.drivers.values {
                driver.rebuildLink()
            }
        }
    }

    func register(_ clock: DisplayClock, on displayID: CGDirectDisplayID) {
        let driver = drivers[displayID] ?? {
            let d = Driver(displayID: displayID)
            drivers[displayID] = d
            return d
        }()
        driver.add(clock)
    }

    func unregister(_ id: ObjectIdentifier, on displayID: CGDirectDisplayID) {
        drivers[displayID]?.remove(id)
    }
}

final class DisplayClock {
    private var displayID: CGDirectDisplayID = CGMainDisplayID()
    private var running = false
    var onTick: ((CGFloat) -> Void)?

    deinit {
        stop()
    }

    func setDisplay(_ nextID: CGDirectDisplayID) {
        guard nextID != displayID else { return }
        if running {
            DisplayScheduler.shared.unregister(ObjectIdentifier(self), on: displayID)
            displayID = nextID
            DisplayScheduler.shared.register(self, on: displayID)
        } else {
            displayID = nextID
        }
    }

    func start() {
        guard !running else { return }
        running = true
        DisplayScheduler.shared.register(self, on: displayID)
    }

    func stop() {
        guard running else { return }
        running = false
        DisplayScheduler.shared.unregister(ObjectIdentifier(self), on: displayID)
    }

    var isRunning: Bool { running }

    fileprivate func deliverTick(dt: CGFloat) {
        guard running else { return }
        onTick?(dt)
    }
}
