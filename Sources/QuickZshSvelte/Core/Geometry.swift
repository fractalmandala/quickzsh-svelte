import AppKit
import CoreGraphics
import CoreText

struct SRGBColor: Equatable {
    var r: CGFloat
    var g: CGFloat
    var b: CGFloat
    var a: CGFloat

    init(r: CGFloat, g: CGFloat, b: CGFloat, a: CGFloat) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }

    init(_ color: NSColor) {
        if let s = color.usingColorSpace(.sRGB) {
            r = s.redComponent
            g = s.greenComponent
            b = s.blueComponent
            a = s.alphaComponent
        } else {
            r = 1
            g = 1
            b = 1
            a = 1
        }
    }

    var cgColor: CGColor {
        CGColor(srgbRed: r, green: g, blue: b, alpha: a)
    }

    var nsColor: NSColor {
        NSColor(srgbRed: r, green: g, blue: b, alpha: a)
    }

    var rByte: UInt8 { UInt8((max(0, min(1, r)) * 255).rounded()) }
    var gByte: UInt8 { UInt8((max(0, min(1, g)) * 255).rounded()) }
    var bByte: UInt8 { UInt8((max(0, min(1, b)) * 255).rounded()) }
    var aByte: UInt8 { UInt8((max(0, min(1, a)) * 255).rounded()) }
}

struct NotchMetrics {
    var screenFrame: CGRect
    var displayID: CGDirectDisplayID
    var scale: CGFloat
    var hasNotch: Bool
    var notchWidth: CGFloat
    var notchHeight: CGFloat
    var notchCenterX: CGFloat

    static func metrics(for screen: NSScreen) -> NotchMetrics {
        let did = displayID(for: screen)
        let frame = screen.frame
        let safeTop = screen.safeAreaInsets.top
        let hasAux = screen.auxiliaryTopLeftArea != nil && screen.auxiliaryTopRightArea != nil
        let hasNotch = safeTop > 0 || hasAux
        let notchH = safeTop > 0 ? safeTop : 32

        let notchW: CGFloat
        let notchCX: CGFloat
        if let left = screen.auxiliaryTopLeftArea, let right = screen.auxiliaryTopRightArea, right.minX > left.maxX {
            notchW = right.minX - left.maxX
            notchCX = (left.maxX + right.minX) / 2
        } else {
            notchW = 179
            notchCX = frame.midX
        }

        return NotchMetrics(
            screenFrame: frame,
            displayID: did,
            scale: max(screen.backingScaleFactor, 1),
            hasNotch: hasNotch,
            notchWidth: notchW,
            notchHeight: notchH,
            notchCenterX: notchCX
        )
    }

    static func current() -> NotchMetrics {
        let screens = NSScreen.screens
        let target = screens.first(where: { screen in
            guard let num = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return false }
            return CGDisplayIsBuiltin(CGDirectDisplayID(num.uint32Value)) != 0
        }) ?? NSScreen.main ?? screens.first

        guard let screen = target else {
            return NotchMetrics(
                screenFrame: CGRect(x: 0, y: 0, width: 1470, height: 956),
                displayID: CGMainDisplayID(),
                scale: 2,
                hasNotch: false,
                notchWidth: 179,
                notchHeight: 32,
                notchCenterX: 735
            )
        }
        return metrics(for: screen)
    }

    static func displayID(for screen: NSScreen) -> CGDirectDisplayID {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber).map {
            CGDirectDisplayID($0.uint32Value)
        } ?? CGMainDisplayID()
    }
}

enum IslandPalette {
    struct CachedColor {
        let ns: NSColor
        let cg: CGColor
        let srgb: SRGBColor

        init(r: CGFloat, g: CGFloat, b: CGFloat, a: CGFloat) {
            self.srgb = SRGBColor(r: r, g: g, b: b, a: a)
            self.ns = NSColor(srgbRed: r, green: g, blue: b, alpha: a)
            self.cg = CGColor(srgbRed: r, green: g, blue: b, alpha: a)
        }
    }

    private static let notchBlackEntry = CachedColor(r: 0, g: 0, b: 0, a: 1)
    private static let primaryEntry = CachedColor(r: 0.949, g: 0.937, b: 0.918, a: 1.0)
    private static let dimEntry = CachedColor(r: 0.949, g: 0.937, b: 0.918, a: 0.56)
    private static let faintEntry = CachedColor(r: 0.949, g: 0.937, b: 0.918, a: 0.30)
    private static let inkEntry = CachedColor(r: 0.047, g: 0.047, b: 0.055, a: 1.0)
    private static let surfaceEntry = CachedColor(r: 1, g: 1, b: 1, a: 0.10)
    private static let trackEntry = CachedColor(r: 1, g: 1, b: 1, a: 0.18)
    private static let rimEntry = CachedColor(r: 1, g: 1, b: 1, a: 0.11)
    private static let spotifyGreenEntry = CachedColor(r: 0.118, g: 0.843, b: 0.376, a: 1.0)
    private static let whiteEntry = CachedColor(r: 1, g: 1, b: 1, a: 1.0)
    private static let clearEntry = CachedColor(r: 0, g: 0, b: 0, a: 0.0)

    static let notchBlack = notchBlackEntry.ns
    static let primary = primaryEntry.ns
    static let dim = dimEntry.ns
    static let faint = faintEntry.ns
    static let ink = inkEntry.ns
    static let surface = surfaceEntry.ns
    static let track = trackEntry.ns
    static let rim = rimEntry.ns
    static let spotifyGreen = spotifyGreenEntry.ns

    static let primaryCG = primaryEntry.cg
    static let faintCG = faintEntry.cg
    static let spotifyGreenCG = spotifyGreenEntry.cg
    static let clearCG = clearEntry.cg
    static let blackCG = notchBlackEntry.cg
    static let primarySRGB = primaryEntry.srgb
    static let clearSRGB = clearEntry.srgb

    private static let builtinColors: [String: CachedColor] = [
        "primary": primaryEntry,
        "dim": dimEntry,
        "faint": faintEntry,
        "ink": inkEntry,
        "surface": surfaceEntry,
        "track": trackEntry,
        "rim": rimEntry,
        "notch": notchBlackEntry,
        "black": notchBlackEntry,
        "accent": spotifyGreenEntry,
        "green": spotifyGreenEntry,
        "white": whiteEntry,
        "clear": clearEntry,
        "transparent": clearEntry
    ]
    private static var colorCache: [String: CachedColor] = builtinColors
    private static let maxColorCacheEntries = 512

    static func parseColor(_ raw: String?, fallback: NSColor = primary) -> NSColor {
        guard let raw else { return fallback }
        return resolve(raw)?.ns ?? fallback
    }

    static func parseCGColor(_ raw: String?, fallback: CGColor = primaryCG) -> CGColor {
        guard let raw else { return fallback }
        return resolve(raw)?.cg ?? fallback
    }

    static func parseSRGB(_ raw: String?, fallback: SRGBColor = primarySRGB) -> SRGBColor {
        guard let raw else { return fallback }
        return resolve(raw)?.srgb ?? fallback
    }

    private static func resolve(_ raw: String) -> CachedColor? {
        if let hit = colorCache[raw] {
            return hit
        }
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if let hit = colorCache[s] {
            storeCache(raw, hit)
            return hit
        }
        let lower = s.lowercased()
        if let hit = colorCache[lower] {
            storeCache(raw, hit)
            return hit
        }
        let parsed: CachedColor?
        if s.hasPrefix("#") {
            parsed = parseHex(s)
        } else if lower.hasPrefix("rgba("), s.hasSuffix(")") {
            let inner = s.dropFirst(5).dropLast()
            let parts = inner.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            if parts.count == 4 {
                parsed = CachedColor(
                    r: CGFloat(parts[0] / 255),
                    g: CGFloat(parts[1] / 255),
                    b: CGFloat(parts[2] / 255),
                    a: CGFloat(parts[3])
                )
            } else {
                parsed = nil
            }
        } else if lower.hasPrefix("rgb("), s.hasSuffix(")") {
            let inner = s.dropFirst(4).dropLast()
            let parts = inner.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            if parts.count == 3 {
                parsed = CachedColor(
                    r: CGFloat(parts[0] / 255),
                    g: CGFloat(parts[1] / 255),
                    b: CGFloat(parts[2] / 255),
                    a: 1
                )
            } else {
                parsed = nil
            }
        } else {
            parsed = nil
        }
        if let parsed {
            storeCache(raw, parsed)
        }
        return parsed
    }

    private static func storeCache(_ key: String, _ value: CachedColor) {
        if colorCache.count >= maxColorCacheEntries {
            colorCache = builtinColors
        }
        colorCache[key] = value
    }

    @inline(__always)
    private static func hexNibble(_ b: UInt8) -> UInt32? {
        if b >= 0x30 && b <= 0x39 { return UInt32(b - 0x30) }
        if b >= 0x61 && b <= 0x66 { return UInt32(b - 0x57) }
        if b >= 0x41 && b <= 0x46 { return UInt32(b - 0x37) }
        return nil
    }

    private static func parseHex(_ s: String) -> CachedColor? {
        let bytes = s.utf8
        guard let first = bytes.first, first == 0x23 else { return nil }
        let hexStart = bytes.index(after: bytes.startIndex)
        let len = bytes.distance(from: hexStart, to: bytes.endIndex)
        var val: UInt32 = 0
        var i = hexStart
        while i < bytes.endIndex {
            guard let n = hexNibble(bytes[i]) else { return nil }
            val = (val << 4) | n
            i = bytes.index(after: i)
        }
        switch len {
        case 6:
            return CachedColor(
                r: CGFloat((val >> 16) & 0xFF) / 255,
                g: CGFloat((val >> 8) & 0xFF) / 255,
                b: CGFloat(val & 0xFF) / 255,
                a: 1
            )
        case 8:
            return CachedColor(
                r: CGFloat((val >> 24) & 0xFF) / 255,
                g: CGFloat((val >> 16) & 0xFF) / 255,
                b: CGFloat((val >> 8) & 0xFF) / 255,
                a: CGFloat(val & 0xFF) / 255
            )
        case 3:
            return CachedColor(
                r: CGFloat(((val >> 8) & 0xF) * 17) / 255,
                g: CGFloat(((val >> 4) & 0xF) * 17) / 255,
                b: CGFloat((val & 0xF) * 17) / 255,
                a: 1
            )
        default:
            return nil
        }
    }
}

enum IslandFont {
    private struct FontKey: Hashable {
        let sizeBits: Int
        let weightBits: Int
        let tabular: Bool
        let monospace: Bool
        let family: String?
    }

    private struct MeasureKey: Hashable {
        let text: String
        let fontId: ObjectIdentifier
        let spacingBits: Int
    }

    private static var fontCache: [FontKey: NSFont] = [:]
    private static let maxFontCacheEntries = 256
    private static var measureCache: [MeasureKey: CGSize] = [:]
    private static let maxMeasureCacheEntries = 1024
    private static let deviceRGB = CGColorSpaceCreateDeviceRGB()

    static func weight(_ name: String?) -> NSFont.Weight {
        switch name?.lowercased() {
        case "ultralight": return .ultraLight
        case "thin": return .thin
        case "light": return .light
        case "regular": return .regular
        case "medium": return .medium
        case "semibold": return .semibold
        case "bold": return .bold
        case "heavy": return .heavy
        default: return .regular
        }
    }

    static func make(size: CGFloat, weight: NSFont.Weight, tabular: Bool = false, monospace: Bool = false, family: String? = nil) -> NSFont {
        let key = FontKey(
            sizeBits: Int((size * 100).rounded()),
            weightBits: Int((weight.rawValue * 1000).rounded()),
            tabular: tabular,
            monospace: monospace,
            family: family
        )
        if let cached = fontCache[key] {
            return cached
        }

        let base: NSFont
        if let family, !family.isEmpty, let custom = NSFont(name: family, size: size) {
            base = custom
        } else if let family, !family.isEmpty {
            let desc = NSFontDescriptor(fontAttributes: [
                .family: family,
                .traits: [NSFontDescriptor.TraitKey.weight: weight]
            ])
            base = NSFont(descriptor: desc, size: size) ?? NSFont.systemFont(ofSize: size, weight: weight)
        } else {
            base = monospace
                ? NSFont.monospacedSystemFont(ofSize: size, weight: weight)
                : NSFont.systemFont(ofSize: size, weight: weight)
        }
        let result: NSFont
        if tabular && !monospace {
            let desc = base.fontDescriptor.addingAttributes([
                .featureSettings: [[
                    NSFontDescriptor.FeatureKey.typeIdentifier: kNumberSpacingType,
                    NSFontDescriptor.FeatureKey.selectorIdentifier: kMonospacedNumbersSelector
                ]]
            ])
            result = NSFont(descriptor: desc, size: size) ?? base
        } else {
            result = base
        }

        if fontCache.count >= maxFontCacheEntries {
            fontCache.removeAll(keepingCapacity: true)
            measureCache.removeAll(keepingCapacity: true)
        }
        fontCache[key] = result
        return result
    }

    static func measure(_ text: String, font: NSFont, letterSpacing: CGFloat = 0) -> CGSize {
        guard !text.isEmpty else { return .zero }
        let key = MeasureKey(
            text: text,
            fontId: ObjectIdentifier(font),
            spacingBits: Int((letterSpacing * 100).rounded())
        )
        if let cached = measureCache[key] {
            return cached
        }

        var attrs: [NSAttributedString.Key: Any] = [.font: font]
        if letterSpacing != 0 {
            attrs[.kern] = letterSpacing
        }
        let attr = NSAttributedString(string: text, attributes: attrs)
        let line = CTLineCreateWithAttributedString(attr)
        let bounds = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        let typographicWidth = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
        let result = CGSize(width: ceil(max(bounds.width, typographicWidth)) + 2, height: ceil(font.ascender - font.descender))

        if measureCache.count >= maxMeasureCacheEntries {
            measureCache.removeAll(keepingCapacity: true)
        }
        measureCache[key] = result
        return result
    }

    private struct SymbolKey: Hashable {
        let name: String
        let pointSize: Int
        let weight: Int
        let r: UInt8
        let g: UInt8
        let b: UInt8
        let a: UInt8
        let scale: Int
    }

    private static var symbolCache: [SymbolKey: CGImage] = [:]
    private static var symbolCacheOrder: [SymbolKey] = []
    private static let maxSymbolCacheEntries = 256

    static func symbolImage(_ name: String, pointSize: CGFloat, weight: NSFont.Weight, color: NSColor, scale: CGFloat) -> CGImage? {
        symbolImage(name, pointSize: pointSize, weight: weight, srgb: SRGBColor(color), scale: scale)
    }

    static func symbolImage(_ name: String, pointSize: CGFloat, weight: NSFont.Weight, srgb: SRGBColor, scale: CGFloat) -> CGImage? {
        let cacheKey = SymbolKey(
            name: name,
            pointSize: Int((pointSize * 100).rounded()),
            weight: Int((weight.rawValue * 1000).rounded()),
            r: srgb.rByte,
            g: srgb.gByte,
            b: srgb.bByte,
            a: srgb.aByte,
            scale: Int((scale * 100).rounded())
        )
        if let cached = symbolCache[cacheKey] {
            return cached
        }

        let cfg = NSImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
        guard let sym = NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(cfg) else {
            return nil
        }
        let size = sym.size
        guard size.width > 0, size.height > 0 else { return nil }
        let pxW = Int(ceil(size.width * scale))
        let pxH = Int(ceil(size.height * scale))
        guard let ctx = CGContext(
            data: nil,
            width: pxW,
            height: pxH,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: deviceRGB,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }

        ctx.scaleBy(x: scale, y: scale)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        let rect = CGRect(origin: .zero, size: size)
        sym.draw(in: rect)
        NSGraphicsContext.restoreGraphicsState()

        ctx.setBlendMode(.sourceIn)
        ctx.setFillColor(srgb.cgColor)
        ctx.fill(rect)
        guard let image = ctx.makeImage() else { return nil }
        symbolCache[cacheKey] = image
        symbolCacheOrder.append(cacheKey)
        if symbolCacheOrder.count > maxSymbolCacheEntries {
            let evicted = symbolCacheOrder.removeFirst()
            symbolCache.removeValue(forKey: evicted)
        }
        return image
    }
}

enum PillShape {
    static func path(centerX: CGFloat, width: CGFloat, height: CGFloat, bottomRadius: CGFloat, earRadius: CGFloat) -> CGPath {
        let w = max(width, 20)
        let h = max(height, 10)
        let r = max(0, min(bottomRadius, w / 2, h / 2))
        let e = max(0, min(earRadius, h * 0.35, 14))
        let x0 = centerX - w / 2
        let x1 = centerX + w / 2

        let k: CGFloat = 0.58
        let p = CGMutablePath()
        p.move(to: CGPoint(x: x0 - e, y: 0))
        p.addCurve(
            to: CGPoint(x: x0, y: e),
            control1: CGPoint(x: x0 - e * (1 - k), y: 0),
            control2: CGPoint(x: x0, y: e * (1 - k))
        )
        p.addLine(to: CGPoint(x: x0, y: h - r))
        p.addCurve(
            to: CGPoint(x: x0 + r, y: h),
            control1: CGPoint(x: x0, y: h - r * (1 - k)),
            control2: CGPoint(x: x0 + r * (1 - k), y: h)
        )
        p.addLine(to: CGPoint(x: x1 - r, y: h))
        p.addCurve(
            to: CGPoint(x: x1, y: h - r),
            control1: CGPoint(x: x1 - r * (1 - k), y: h),
            control2: CGPoint(x: x1, y: h - r * (1 - k))
        )
        p.addLine(to: CGPoint(x: x1, y: e))
        p.addCurve(
            to: CGPoint(x: x1 + e, y: 0),
            control1: CGPoint(x: x1, y: e * (1 - k)),
            control2: CGPoint(x: x1 + e * (1 - k), y: 0)
        )
        p.closeSubpath()
        return p
    }
}
