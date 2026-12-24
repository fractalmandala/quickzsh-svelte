import AppKit
import QuartzCore

struct SnapTargets {
    static let distance: CGFloat = 7

    var leading: [CGFloat]
    var center: [CGFloat]
    var trailing: [CGFloat]

    func nearest(to origin: CGFloat, length: CGFloat) -> (origin: CGFloat, line: CGFloat)? {
        let candidates = center.map { (origin: $0 - length / 2, line: $0) }
            + leading.map { (origin: $0, line: $0) }
            + trailing.map { (origin: $0 - length, line: $0) }
        guard let nearest = candidates.min(by: { abs($0.origin - origin) < abs($1.origin - origin) }),
              abs(nearest.origin - origin) <= Self.distance else { return nil }
        return nearest
    }
}

struct Snap {
    var frame: CGRect
    var lineX: CGFloat?
    var lineY: CGFloat?

    init(dragged: CGRect, home: CGRect, screen: CGRect, margin: CGFloat, neighbors: [CGRect]) {
        frame = dragged
        let nearHome = abs(dragged.minX - home.minX) <= SnapTargets.distance
            && abs(dragged.minY - home.minY) <= SnapTargets.distance
        if nearHome {
            frame.origin = home.origin
            return
        }

        let horizontal = SnapTargets(
            leading: [screen.minX + margin] + neighbors.map(\.minX),
            center: [screen.midX] + neighbors.map(\.midX),
            trailing: [screen.maxX - margin] + neighbors.map(\.maxX)
        )
        if let snap = horizontal.nearest(to: dragged.minX, length: dragged.width) {
            frame.origin.x = snap.origin.rounded()
            lineX = snap.line
        }

        let vertical = SnapTargets(
            leading: [screen.minY + margin] + neighbors.map(\.minY),
            center: [screen.midY] + neighbors.map(\.midY),
            trailing: [screen.maxY - margin] + neighbors.map(\.maxY)
        )
        if let snap = vertical.nearest(to: dragged.minY, length: dragged.height) {
            frame.origin.y = snap.origin.rounded()
            lineY = snap.line
        }
    }
}

final class SnapGuides {
    private let panel: NSPanel
    private let lineLayer = CAShapeLayer()
    private let homeLayer = CAShapeLayer()

    init(screen: NSScreen, home: CGRect, radius: CGFloat) {
        panel = NSPanel(
            contentRect: screen.frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true
        panel.isReleasedWhenClosed = false
        panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.overlayWindow)))
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]

        let view = NSView(frame: CGRect(origin: .zero, size: screen.frame.size))
        view.wantsLayer = true
        panel.contentView = view

        let localHome = home.offsetBy(dx: -screen.frame.minX, dy: -screen.frame.minY).insetBy(dx: 1, dy: 1)
        let corner = min(radius, min(localHome.width, localHome.height) / 2)
        homeLayer.path = CGPath(roundedRect: localHome, cornerWidth: corner, cornerHeight: corner, transform: nil)
        homeLayer.fillColor = NSColor.systemPink.withAlphaComponent(0.12).cgColor
        homeLayer.strokeColor = NSColor.systemPink.withAlphaComponent(0.7).cgColor
        homeLayer.lineWidth = 1.5
        homeLayer.lineDashPattern = [4, 3]
        view.layer?.addSublayer(homeLayer)

        lineLayer.strokeColor = NSColor.systemPink.cgColor
        lineLayer.lineWidth = 1
        view.layer?.addSublayer(lineLayer)
        panel.setFrame(screen.frame, display: true)
        panel.orderFrontRegardless()
    }

    deinit {
        panel.close()
    }

    func show(_ snap: Snap) {
        let lines = CGMutablePath()
        if let lineX = snap.lineX {
            let x = lineX - panel.frame.minX
            lines.move(to: CGPoint(x: x, y: 0))
            lines.addLine(to: CGPoint(x: x, y: panel.frame.height))
        }
        if let lineY = snap.lineY {
            let y = lineY - panel.frame.minY
            lines.move(to: CGPoint(x: 0, y: y))
            lines.addLine(to: CGPoint(x: panel.frame.width, y: y))
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        lineLayer.path = lines
        CATransaction.commit()
    }
}
