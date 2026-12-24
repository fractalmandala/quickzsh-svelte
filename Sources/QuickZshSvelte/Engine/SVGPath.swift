import CoreGraphics
import Foundation

enum SVGPathParser {
    private static var pathCache: [String: (path: CGPath, bounds: CGRect)] = [:]
    private static let maxCacheEntries = 256

    static func parseWithBounds(_ d: String) -> (path: CGPath, bounds: CGRect) {
        if let cached = pathCache[d] {
            return cached
        }
        let parsed = parseUncached(d)
        let entry = (path: parsed, bounds: parsed.boundingBoxOfPath)
        if pathCache.count >= maxCacheEntries {
            pathCache.removeAll(keepingCapacity: true)
        }
        pathCache[d] = entry
        return entry
    }

    static func parse(_ d: String) -> CGPath {
        parseWithBounds(d).path
    }

    private static func parseUncached(_ d: String) -> CGPath {
        let path = CGMutablePath()
        let tokens = tokenize(d)
        var i = 0
        var cmd: Character = "M"
        var current = CGPoint.zero
        var subpathStart = CGPoint.zero
        var lastControl: CGPoint?

        func nextNum() -> CGFloat? {
            guard i < tokens.count, let v = Double(tokens[i]) else { return nil }
            i += 1
            return CGFloat(v)
        }

        func isCommand(_ token: String) -> Bool {
            token.count == 1 && token.first!.isLetter
        }

        while i < tokens.count {
            if isCommand(tokens[i]) {
                cmd = tokens[i].first!
                i += 1
                if cmd == "Z" || cmd == "z" {
                    path.closeSubpath()
                    current = subpathStart
                    lastControl = nil
                    continue
                }
            }

            switch cmd {
            case "M", "m":
                guard let x = nextNum(), let y = nextNum() else { return path }
                let pt = cmd == "m" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.move(to: pt)
                current = pt
                subpathStart = pt
                lastControl = nil
                cmd = cmd == "m" ? "l" : "L"

            case "L", "l":
                guard let x = nextNum(), let y = nextNum() else { return path }
                let pt = cmd == "l" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addLine(to: pt)
                current = pt
                lastControl = nil

            case "H", "h":
                guard let x = nextNum() else { return path }
                let pt = CGPoint(x: cmd == "h" ? current.x + x : x, y: current.y)
                path.addLine(to: pt)
                current = pt
                lastControl = nil

            case "V", "v":
                guard let y = nextNum() else { return path }
                let pt = CGPoint(x: current.x, y: cmd == "v" ? current.y + y : y)
                path.addLine(to: pt)
                current = pt
                lastControl = nil

            case "C", "c":
                guard let x1 = nextNum(), let y1 = nextNum(),
                      let x2 = nextNum(), let y2 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { return path }
                let rel = cmd == "c"
                let c1 = rel ? CGPoint(x: current.x + x1, y: current.y + y1) : CGPoint(x: x1, y: y1)
                let c2 = rel ? CGPoint(x: current.x + x2, y: current.y + y2) : CGPoint(x: x2, y: y2)
                let pt = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addCurve(to: pt, control1: c1, control2: c2)
                current = pt
                lastControl = c2

            case "S", "s":
                guard let x2 = nextNum(), let y2 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { return path }
                let rel = cmd == "s"
                let c1 = lastControl.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
                let c2 = rel ? CGPoint(x: current.x + x2, y: current.y + y2) : CGPoint(x: x2, y: y2)
                let pt = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addCurve(to: pt, control1: c1, control2: c2)
                current = pt
                lastControl = c2

            case "Q", "q":
                guard let x1 = nextNum(), let y1 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { return path }
                let rel = cmd == "q"
                let c1 = rel ? CGPoint(x: current.x + x1, y: current.y + y1) : CGPoint(x: x1, y: y1)
                let pt = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addQuadCurve(to: pt, control: c1)
                current = pt
                lastControl = c1

            case "T", "t":
                guard let x = nextNum(), let y = nextNum() else { return path }
                let rel = cmd == "t"
                let c1 = lastControl.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
                let pt = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addQuadCurve(to: pt, control: c1)
                current = pt
                lastControl = c1

            default:
                i += 1
            }
        }
        return path
    }

    static func fitted(_ path: CGPath, viewBox: [Double]?, in rect: CGRect) -> CGPath {
        guard rect.width > 0, rect.height > 0 else { return path }
        guard let vb = viewBox, vb.count >= 4, vb[2] > 0, vb[3] > 0 else { return path }
        var transform = CGAffineTransform.identity
            .scaledBy(x: rect.width / CGFloat(vb[2]), y: rect.height / CGFloat(vb[3]))
            .translatedBy(x: -CGFloat(vb[0]), y: -CGFloat(vb[1]))
        return path.copy(using: &transform) ?? path
    }

    private static func tokenize(_ input: String) -> [String] {
        var tokens: [String] = []
        var buf = ""
        var prevWasExp = false

        func flush() {
            if !buf.isEmpty {
                tokens.append(buf)
                buf = ""
            }
        }

        for ch in input {
            if ch.isLetter && ch != "e" && ch != "E" {
                flush()
                tokens.append(String(ch))
                prevWasExp = false
            } else if ch == "," || ch.isWhitespace {
                flush()
                prevWasExp = false
            } else if (ch == "-" || ch == "+") && !buf.isEmpty && !prevWasExp {
                flush()
                buf.append(ch)
                prevWasExp = false
            } else if ch == "." && buf.contains(".") {
                flush()
                buf.append(ch)
                prevWasExp = false
            } else {
                buf.append(ch)
                prevWasExp = (ch == "e" || ch == "E")
            }
        }
        flush()
        return tokens
    }
}
