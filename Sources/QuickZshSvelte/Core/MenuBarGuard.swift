import CoreGraphics
import Darwin
import Foundation

final class MenuBarGuard {
    private typealias ConnFn = @convention(c) () -> Int32
    private typealias AlphaFn = @convention(c) (Int32, Double, Double, Float) -> CGError

    private var setAlpha: AlphaFn?
    private var cid: Int32 = 0
    private var armed = false
    private var desiredArmed = false
    private var checkInFlight = false
    private var generation: UInt64 = 0
    private var cooldown = 0
    private let probeQueue = DispatchQueue(label: "com.quickzsh-svelte.menubar-guard", qos: .userInteractive)

    var isArmed: Bool { armed }

    init() {
        guard let sky = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY),
              let connSym = dlsym(sky, "SLSMainConnectionID"),
              let alphaSym = dlsym(sky, "SLSSetMenuBarInsetAndAlpha") else {
            return
        }
        let conn = unsafeBitCast(connSym, to: ConnFn.self)
        self.setAlpha = unsafeBitCast(alphaSym, to: AlphaFn.self)
        self.cid = conn()
    }

    deinit {
        restore()
    }

    func restore() {
        generation &+= 1
        desiredArmed = false
        cooldown = 0
        if armed, let setAlpha {
            _ = setAlpha(cid, 0, 1, 1)
        }
        armed = false
    }

    func update(pointerTopLeft: CGPoint, displayBounds: CGRect, zoneLeft: CGFloat, zoneRight: CGFloat) {
        guard let setAlpha else { return }
        let y = pointerTopLeft.y - displayBounds.origin.y
        let inZone = zoneRight > zoneLeft
            && pointerTopLeft.x >= zoneLeft - 6
            && pointerTopLeft.x <= zoneRight + 6
            && y >= 0 && y < 120

        if cooldown > 0 { cooldown -= 1 }

        if inZone {
            desiredArmed = true
            if !armed && cooldown == 0 && !checkInFlight {
                scheduleProbe(targetArmed: true, displayBounds: displayBounds)
            }
        } else if armed {
            desiredArmed = false
            if y <= 3 {
                generation &+= 1
                _ = setAlpha(cid, 0, 1, 1)
                armed = false
            } else if cooldown == 0 && !checkInFlight {
                scheduleProbe(targetArmed: false, displayBounds: displayBounds)
            }
        } else {
            desiredArmed = false
            cooldown = 0
        }
    }

    private func scheduleProbe(targetArmed: Bool, displayBounds: CGRect) {
        checkInFlight = true
        let gen = generation
        probeQueue.async { [weak self] in
            let menuVisible = Self.controlCenterMenuVisible(on: displayBounds)
            DispatchQueue.main.async {
                guard let self else { return }
                self.checkInFlight = false
                guard self.generation == gen, let setAlpha = self.setAlpha else { return }
                guard self.desiredArmed == targetArmed, self.armed != targetArmed else { return }
                if !menuVisible {
                    _ = setAlpha(self.cid, 0, 1, targetArmed ? 0 : 1)
                    self.armed = targetArmed
                } else {
                    self.cooldown = 6
                }
            }
        }
    }

    private static func controlCenterMenuVisible(on displayBounds: CGRect) -> Bool {
        guard let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] else {
            return false
        }
        for w in list {
            guard let owner = w[kCGWindowOwnerName as String] as? String, owner == "Control Center",
                  let layer = w[kCGWindowLayer as String] as? Int, layer == 25,
                  let bDict = w[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bDict) else {
                continue
            }
            if rect.maxX <= displayBounds.minX || rect.minX >= displayBounds.maxX { continue }
            if rect.origin.y > displayBounds.origin.y - rect.size.height + 4 {
                return true
            }
        }
        return false
    }
}
