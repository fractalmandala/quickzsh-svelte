import AppKit
import QuartzCore

final class CrispTextLayer: CATextLayer {
    private var currentText = ""
    private var currentFont: NSFont = IslandFont.make(size: 12, weight: .semibold)
    private var currentColor: NSColor = IslandPalette.primary
    private var currentAlignment: NSTextAlignment = .left
    private var currentMaxLines: Int = 1
    private var currentLetterSpacing: CGFloat = 0
    private var attributes: [NSAttributedString.Key: Any] = [:]
    private var shownText = ""

    override var bounds: CGRect {
        didSet {
            if bounds.width != oldValue.width, fittedText() != shownText { showText() }
        }
    }

    override init() {
        super.init()
        isWrapped = false
        truncationMode = .none
        allowsFontSubpixelQuantization = true
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    private static func makeParagraphStyle(alignment: NSTextAlignment, wrapped: Bool) -> NSParagraphStyle {
        let para = NSMutableParagraphStyle()
        para.alignment = alignment
        para.lineBreakMode = wrapped ? .byWordWrapping : .byTruncatingTail
        para.lineHeightMultiple = 1.05
        return para
    }

    private static let paraLeftSingle = makeParagraphStyle(alignment: .left, wrapped: false)
    private static let paraLeftWrap = makeParagraphStyle(alignment: .left, wrapped: true)
    private static let paraCenterSingle = makeParagraphStyle(alignment: .center, wrapped: false)
    private static let paraCenterWrap = makeParagraphStyle(alignment: .center, wrapped: true)
    private static let paraRightSingle = makeParagraphStyle(alignment: .right, wrapped: false)
    private static let paraRightWrap = makeParagraphStyle(alignment: .right, wrapped: true)

    private static func cachedParagraphStyle(alignment: NSTextAlignment, wrapped: Bool) -> NSParagraphStyle {
        switch alignment {
        case .center: return wrapped ? paraCenterWrap : paraCenterSingle
        case .right: return wrapped ? paraRightWrap : paraRightSingle
        default: return wrapped ? paraLeftWrap : paraLeftSingle
        }
    }

    static func wrappedHeight(text: String, font: NSFont, letterSpacing: CGFloat, width: CGFloat, maxLines: Int) -> CGFloat {
        let string = NSAttributedString(
            string: text,
            attributes: [.font: font, .paragraphStyle: paraLeftWrap, .kern: letterSpacing]
        )
        let full = string.boundingRect(
            with: CGSize(width: width, height: .greatestFiniteMagnitude),
            options: .usesLineFragmentOrigin
        )
        let lineHeight = (font.ascender - font.descender + font.leading) * paraLeftWrap.lineHeightMultiple
        return ceil(min(full.height, lineHeight * CGFloat(maxLines)))
    }

    func configure(
        text: String,
        font: NSFont,
        color: NSColor,
        alignment: NSTextAlignment = .left,
        maxLines: Int = 1,
        letterSpacing: CGFloat = 0,
        scale: CGFloat
    ) {
        if contentsScale != scale { contentsScale = scale }
        let changed = text != currentText
            || font !== currentFont
            || color != currentColor
            || alignment != currentAlignment
            || maxLines != currentMaxLines
            || letterSpacing != currentLetterSpacing
        guard changed else { return }

        currentText = text
        currentFont = font
        currentColor = color
        currentAlignment = alignment
        currentMaxLines = maxLines
        currentLetterSpacing = letterSpacing
        let wrapped = maxLines > 1
        isWrapped = wrapped
        switch alignment {
        case .center: alignmentMode = .center
        case .right: alignmentMode = .right
        default: alignmentMode = .left
        }

        let para = Self.cachedParagraphStyle(alignment: alignment, wrapped: wrapped)
        attributes = [
            .font: font,
            .foregroundColor: color,
            .paragraphStyle: para
        ]
        if letterSpacing != 0 {
            attributes[.kern] = letterSpacing
        }
        showText()
    }

    private func showText() {
        shownText = fittedText()
        string = NSAttributedString(string: shownText, attributes: attributes)
    }

    private func fittedText() -> String {
        let width = bounds.width
        guard currentMaxLines == 1, width > 0,
              IslandFont.measure(currentText, font: currentFont, letterSpacing: currentLetterSpacing).width > width + 0.5
        else { return currentText }
        let ellipsis = IslandFont.measure("…", font: currentFont, letterSpacing: currentLetterSpacing).width
        let typesetter = CTTypesetterCreateWithAttributedString(NSAttributedString(string: currentText, attributes: attributes))
        let count = CTTypesetterSuggestClusterBreak(typesetter, 0, Double(max(0, width - ellipsis)))
        return (currentText as NSString).substring(to: count).trimmingCharacters(in: .whitespaces) + "…"
    }
}

final class MarqueeTextLayer: CALayer {
    private let first = CrispTextLayer()
    private let second = CrispTextLayer()
    private let maskGrad = CAGradientLayer()

    private var text = ""
    private var font: NSFont = IslandFont.make(size: 12, weight: .semibold)
    private var color: NSColor = IslandPalette.primary
    private var letterSpacing: CGFloat = 0
    private var textWidth: CGFloat = 0
    private var textHeight: CGFloat = 16
    private var scrollPhase: CGFloat = 0
    private var needsScroll = false
    private var lastScrollOffset: CGFloat = -1
    private var lastLeftStrength: CGFloat = -1
    private var lastMaskWidth: CGFloat = -1
    private let gap: CGFloat = 40
    private let pauseDuration: CGFloat = 1.4
    private let scrollSpeed: CGFloat = 26
    private let rampDuration: CGFloat = 0.45

    private static let whiteCG = CGColor(gray: 1, alpha: 1)
    private static let clearCG = CGColor(gray: 1, alpha: 0)

    override init() {
        super.init()
        masksToBounds = true
        addSublayer(first)
        addSublayer(second)
        second.isHidden = true

        maskGrad.startPoint = CGPoint(x: 0, y: 0.5)
        maskGrad.endPoint = CGPoint(x: 1, y: 0.5)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    func configure(text: String, font: NSFont, color: NSColor, letterSpacing: CGFloat = 0, scale: CGFloat) {
        let textOrFontChanged = text != self.text || font !== self.font || letterSpacing != self.letterSpacing
        let colorChanged = color != self.color
        guard textOrFontChanged || colorChanged || first.contentsScale != scale else { return }

        self.text = text
        self.font = font
        self.color = color
        self.letterSpacing = letterSpacing

        if textOrFontChanged {
            let sz = IslandFont.measure(text, font: font, letterSpacing: letterSpacing)
            textWidth = sz.width + 4
            textHeight = sz.height
            scrollPhase = 0
            lastScrollOffset = -1
        }
        first.configure(text: text, font: font, color: color, letterSpacing: letterSpacing, scale: scale)
        second.configure(text: text, font: font, color: color, letterSpacing: letterSpacing, scale: scale)
        if textOrFontChanged {
            updateLayout(scrollOffset: currentOffset())
        }
    }

    func resetScroll() {
        guard scrollPhase != 0 || lastScrollOffset != 0 else { return }
        scrollPhase = 0
        updateLayout(scrollOffset: 0)
    }

    func setLayout(position: CGPoint, unscaledSize: CGSize, scale: CGFloat, spring: SpringConfig? = nil) {
        if anchorPoint != .zero { anchorPoint = .zero }
        let newBounds = CGRect(origin: .zero, size: unscaledSize)
        let sizeChanged = bounds.size != newBounds.size
        let posChanged = self.position != position
        let animate = spring != nil && bounds.width > 0
        let presPos = animate && posChanged ? (presentation()?.position ?? self.position) : self.position
        let presBounds = animate && sizeChanged ? (presentation()?.bounds ?? bounds) : bounds
        if sizeChanged { bounds = newBounds }
        if posChanged { self.position = position }
        transform = CATransform3DMakeScale(scale, scale, 1)
        if let spring, animate {
            if posChanged {
                add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: position)), forKey: "position")
            }
            if sizeChanged {
                add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
            }
        } else if spring == nil {
            removeAnimation(forKey: "position")
            removeAnimation(forKey: "bounds")
        }
        if sizeChanged {
            lastScrollOffset = -1
            lastMaskWidth = -1
            updateLayout(scrollOffset: currentOffset())
        }
    }

    func tick(dt: CGFloat, active: Bool) -> Bool {
        guard active else {
            if scrollPhase != 0 {
                scrollPhase = 0
                updateLayout(scrollOffset: 0)
            }
            return false
        }
        needsScroll = textWidth > bounds.width + 1 && bounds.width > 20
        guard needsScroll else {
            if mask != nil {
                mask = nil
                second.isHidden = true
                updateLayout(scrollOffset: 0)
            }
            return false
        }

        let totalCycle = pauseDuration + moveDuration()
        scrollPhase += dt
        if scrollPhase >= totalCycle {
            scrollPhase -= totalCycle
        }
        let offset = currentOffset()
        if offset != lastScrollOffset {
            updateLayout(scrollOffset: offset)
        }
        return true
    }

    private func moveDuration() -> CGFloat {
        let dist = textWidth + gap
        let cruise = max(0, dist - scrollSpeed * rampDuration)
        return rampDuration * 2 + cruise / scrollSpeed
    }

    private func currentOffset() -> CGFloat {
        guard needsScroll, scrollPhase > pauseDuration else { return 0 }
        let dist = textWidth + gap
        let t = scrollPhase - pauseDuration
        let totalMove = moveDuration()
        if t >= totalMove { return 0 }

        let ramp = min(rampDuration, totalMove / 2)
        let cruiseTime = max(0, totalMove - 2 * ramp)
        let peakSpeed = dist / (ramp + cruiseTime)

        if t < ramp {
            let u = t / ramp
            return peakSpeed * ramp * (u * u * 0.5)
        } else if t < ramp + cruiseTime {
            return peakSpeed * ramp * 0.5 + peakSpeed * (t - ramp)
        } else {
            let u = (totalMove - t) / ramp
            return dist - peakSpeed * ramp * (u * u * 0.5)
        }
    }

    private func updateLayout(scrollOffset: CGFloat) {
        lastScrollOffset = scrollOffset
        needsScroll = textWidth > bounds.width + 1 && bounds.width > 20
        let y = (bounds.height - textHeight) / 2
        if !needsScroll {
            first.frame = CGRect(x: 0, y: y, width: max(bounds.width, textWidth + 12), height: textHeight + 2)
            second.isHidden = true
            mask = nil
            lastMaskWidth = -1
            lastLeftStrength = -1
            return
        }

        let w = textWidth + 24
        first.frame = CGRect(x: -scrollOffset, y: y, width: w, height: textHeight + 2)
        if second.isHidden { second.isHidden = false }
        second.frame = CGRect(x: -scrollOffset + textWidth + gap, y: y, width: w, height: textHeight + 2)

        let bw = max(bounds.width, 1)
        if bw != lastMaskWidth {
            lastMaskWidth = bw
            let fadeW = min(14, bw * 0.18) / bw
            let rightStart = NSNumber(value: Double(max(0.5, 1.0 - fadeW)))
            maskGrad.frame = bounds
            maskGrad.locations = [0, NSNumber(value: Double(fadeW)), rightStart, 1]
        }

        let cycleDist = textWidth + gap
        let distFromRest = min(scrollOffset, max(0, cycleDist - scrollOffset))
        let leftStrength = min(1, distFromRest / 18.0)
        if abs(leftStrength - lastLeftStrength) > 0.005 {
            lastLeftStrength = leftStrength
            let leftEdge = CGColor(gray: 1, alpha: 1 - leftStrength)
            maskGrad.colors = [leftEdge, Self.whiteCG, Self.whiteCG, Self.clearCG]
        }
        if mask !== maskGrad {
            mask = maskGrad
        }
    }
}

final class SymbolButtonLayer: CALayer {
    private let bgLayer = CALayer()
    private let iconLayer = CALayer()
    private var hoverSpring = SpringValue(0, config: .snappy)
    private var pressSpring = SpringValue(0, config: .crisp)
    private var symbolName = ""
    private var pointSize: CGFloat = 14
    private var weight: NSFont.Weight = .semibold
    private var tint: NSColor = IslandPalette.primary
    private var scale: CGFloat = 2
    private var lastCenter: CGPoint = .zero
    private var lastDiameter: CGFloat = -1

    var isHovered = false {
        didSet { hoverSpring.set(isHovered ? 1 : 0, config: .snappy) }
    }
    var isPressed = false {
        didSet { pressSpring.set(isPressed ? 1 : 0, config: .crisp) }
    }

    override init() {
        super.init()
        bgLayer.cornerCurve = .continuous
        addSublayer(bgLayer)
        iconLayer.contentsGravity = .center
        addSublayer(iconLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    func configure(symbol: String, pointSize: CGFloat, weight: NSFont.Weight = .semibold, tint: NSColor = IslandPalette.primary, scale: CGFloat) {
        let changed = symbol != symbolName || pointSize != self.pointSize || weight != self.weight || tint != self.tint || scale != self.scale
        guard changed else { return }
        symbolName = symbol
        self.pointSize = pointSize
        self.weight = weight
        self.tint = tint
        self.scale = scale
        iconLayer.contentsScale = scale
        iconLayer.contents = IslandFont.symbolImage(symbol, pointSize: pointSize, weight: weight, color: tint, scale: scale)
    }

    func setCenter(_ center: CGPoint, diameter: CGFloat, spring: SpringConfig? = nil) {
        let changed = center != lastCenter || diameter != lastDiameter
        guard changed || spring == nil else { return }
        let hadLayout = lastDiameter > 0
        let posChanged = center != lastCenter
        let sizeChanged = diameter != lastDiameter
        lastCenter = center
        lastDiameter = diameter
        let d = diameter
        let newBounds = CGRect(x: 0, y: 0, width: d, height: d)
        let mid = CGPoint(x: d / 2, y: d / 2)
        let r = d / 2
        let animate = spring != nil && hadLayout

        let presPos = animate && posChanged ? (presentation()?.position ?? position) : position
        let presBounds = animate && sizeChanged ? (presentation()?.bounds ?? bounds) : bounds
        let presBgBounds = animate && sizeChanged ? (bgLayer.presentation()?.bounds ?? bgLayer.bounds) : bgLayer.bounds
        let presBgPos = animate && sizeChanged ? (bgLayer.presentation()?.position ?? bgLayer.position) : bgLayer.position
        let presBgRad = animate && sizeChanged ? (bgLayer.presentation()?.cornerRadius ?? bgLayer.cornerRadius) : bgLayer.cornerRadius
        let presIconBounds = animate && sizeChanged ? (iconLayer.presentation()?.bounds ?? iconLayer.bounds) : iconLayer.bounds
        let presIconPos = animate && sizeChanged ? (iconLayer.presentation()?.position ?? iconLayer.position) : iconLayer.position

        bounds = newBounds
        position = center
        bgLayer.bounds = newBounds
        bgLayer.position = mid
        bgLayer.cornerRadius = r
        iconLayer.bounds = newBounds
        iconLayer.position = mid

        if let spring, animate {
            if posChanged {
                add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: center)), forKey: "position")
            }
            if sizeChanged {
                add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
                bgLayer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBgBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
                bgLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presBgPos), to: NSValue(point: mid)), forKey: "position")
                bgLayer.add(spring.makeAnimation(keyPath: "cornerRadius", from: presBgRad, to: r), forKey: "cornerRadius")
                iconLayer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presIconBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
                iconLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presIconPos), to: NSValue(point: mid)), forKey: "position")
            }
        } else if spring == nil {
            removeAnimation(forKey: "position")
            removeAnimation(forKey: "bounds")
            bgLayer.removeAnimation(forKey: "bounds")
            bgLayer.removeAnimation(forKey: "position")
            bgLayer.removeAnimation(forKey: "cornerRadius")
            iconLayer.removeAnimation(forKey: "bounds")
            iconLayer.removeAnimation(forKey: "position")
        }
    }

    func step(dt: CGFloat) -> Bool {
        let a = hoverSpring.step(dt: dt)
        let b = pressSpring.step(dt: dt)
        guard a || b else { return false }
        let h = max(0, min(1, hoverSpring.value))
        let p = max(0, min(1, pressSpring.value))

        let alpha = 0.16 * h + 0.16 * p
        bgLayer.backgroundColor = CGColor(gray: 1, alpha: alpha)
        let bgScale = 1.0 - 0.08 * p
        bgLayer.transform = CATransform3DMakeScale(bgScale, bgScale, 1)
        let iconScale = 1.0 + 0.04 * h - 0.11 * p
        iconLayer.transform = CATransform3DMakeScale(iconScale, iconScale, 1)
        return true
    }

    func contains(point: CGPoint) -> Bool {
        let cx = frame.midX
        let cy = frame.midY
        let r = frame.width / 2
        let dx = point.x - cx
        let dy = point.y - cy
        return dx * dx + dy * dy <= r * r
    }
}

final class PresetPillLayer: CALayer {
    private let bgLayer = CALayer()
    private let iconLayer = CALayer()
    private let labelLayer = CrispTextLayer()
    private var hoverSpring = SpringValue(0, config: .snappy)
    private var pressSpring = SpringValue(0, config: .crisp)
    private var activeSpring = SpringValue(0, config: .snappy)
    private var needsInitialPaint = true

    var isActive = false {
        didSet { activeSpring.set(isActive ? 1 : 0, config: .snappy) }
    }
    var isHovered = false {
        didSet { hoverSpring.set(isHovered ? 1 : 0, config: .snappy) }
    }
    var isPressed = false {
        didSet { pressSpring.set(isPressed ? 1 : 0, config: .crisp) }
    }

    override init() {
        super.init()
        bgLayer.cornerCurve = .continuous
        addSublayer(bgLayer)
        iconLayer.contentsGravity = .center
        iconLayer.isHidden = true
        addSublayer(iconLayer)
        addSublayer(labelLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    private var labelSize: CGSize = CGSize(width: 0, height: 14)
    private var iconSize: CGFloat = 0
    private var hasIcon = false
    private var currentTitle = ""
    private var currentActive: Bool?
    private var currentScale: CGFloat = 0
    private var currentFontSize: CGFloat = 0
    private var currentIcon: String?
    private var currentTint: NSColor?
    private var currentBackground: SRGBColor?
    private var lastRect: CGRect = .zero
    private var lastCornerRadius: CGFloat?

    func configure(
        title: String,
        active: Bool,
        scale: CGFloat,
        fontSize: CGFloat = 11.5,
        icon: String? = nil,
        tint: NSColor? = nil,
        background: NSColor? = nil
    ) {
        let bgSRGB = background.map(SRGBColor.init)
        let changed = currentActive == nil
            || title != currentTitle
            || active != currentActive
            || scale != currentScale
            || fontSize != currentFontSize
            || icon != currentIcon
            || tint != currentTint
            || bgSRGB != currentBackground
        guard changed else { return }

        currentTitle = title
        currentActive = active
        currentScale = scale
        currentFontSize = fontSize
        currentIcon = icon
        currentTint = tint
        currentBackground = bgSRGB
        self.isActive = active
        needsInitialPaint = true
        let font = IslandFont.make(size: fontSize, weight: .semibold)
        labelSize = IslandFont.measure(title, font: font)
        let color = active ? IslandPalette.ink : (tint ?? IslandPalette.primary)
        labelLayer.configure(text: title, font: font, color: color, alignment: icon == nil ? .center : .left, scale: scale)

        if let icon, !icon.isEmpty {
            hasIcon = true
            iconSize = fontSize + 1
            iconLayer.isHidden = false
            iconLayer.contentsScale = scale
            iconLayer.contents = IslandFont.symbolImage(icon, pointSize: fontSize, weight: .semibold, color: color, scale: scale)
        } else {
            hasIcon = false
            iconSize = 0
            iconLayer.isHidden = true
            iconLayer.contents = nil
        }
        layoutContent()
        applyPaint()
    }

    private func layoutContent() {
        let rect = bounds
        guard rect.width > 0, rect.height > 0 else { return }
        let labelH = labelSize.height
        if hasIcon {
            let gap: CGFloat = 5
            let contentW = iconSize + gap + labelSize.width
            let startX = max(8, (rect.width - contentW) / 2)
            iconLayer.frame = CGRect(x: startX, y: (rect.height - iconSize) / 2, width: iconSize, height: iconSize)
            let labelX = startX + iconSize + gap
            labelLayer.frame = CGRect(
                x: labelX,
                y: (rect.height - labelH) / 2,
                width: max(0, rect.width - labelX - 6),
                height: labelH + 2
            )
        } else {
            labelLayer.frame = CGRect(x: 0, y: (rect.height - labelH) / 2, width: rect.width, height: labelH + 2)
        }
    }

    func setRect(_ rect: CGRect, cornerRadius: CGFloat? = nil, spring: SpringConfig? = nil) {
        let changed = rect != lastRect || cornerRadius != lastCornerRadius
        guard changed || spring == nil else { return }
        let hadLayout = lastRect != .zero
        let newBounds = CGRect(origin: .zero, size: rect.size)
        let newPos = CGPoint(x: rect.midX, y: rect.midY)
        let posChanged = position != newPos
        let sizeChanged = bounds.size != newBounds.size
        let animate = spring != nil && hadLayout
        let presPos = animate && posChanged ? (presentation()?.position ?? position) : position
        let presBounds = animate && sizeChanged ? (presentation()?.bounds ?? bounds) : bounds

        lastRect = rect
        lastCornerRadius = cornerRadius
        if anchorPoint != CGPoint(x: 0.5, y: 0.5) { anchorPoint = CGPoint(x: 0.5, y: 0.5) }
        bounds = newBounds
        position = newPos
        bgLayer.frame = bounds
        bgLayer.cornerRadius = cornerRadius ?? rect.height / 2

        if let spring, animate {
            if posChanged {
                add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: newPos)), forKey: "position")
            }
            if sizeChanged {
                add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
            }
        } else if spring == nil {
            removeAnimation(forKey: "position")
            removeAnimation(forKey: "bounds")
        }

        layoutContent()
    }

    private func applyPaint() {
        let act = max(0, min(1, activeSpring.value))
        let hov = max(0, min(1, hoverSpring.value))
        let prs = max(0, min(1, pressSpring.value))

        if let customBg = currentBackground, !isActive {
            let boost = min(1, customBg.a + 0.12 * hov + 0.14 * prs)
            bgLayer.backgroundColor = CGColor(srgbRed: customBg.r, green: customBg.g, blue: customBg.b, alpha: boost)
        } else {
            let bgAlpha = act * 0.94 + (1 - act) * (0.12 + 0.10 * hov + 0.10 * prs)
            bgLayer.backgroundColor = CGColor(srgbRed: 0.949, green: 0.937, blue: 0.918, alpha: bgAlpha)
        }
        let s = 1.0 - 0.06 * prs
        transform = CATransform3DMakeScale(s, s, 1)
    }

    func step(dt: CGFloat) -> Bool {
        let a = hoverSpring.step(dt: dt)
        let b = pressSpring.step(dt: dt)
        let c = activeSpring.step(dt: dt)
        if !a && !b && !c && !needsInitialPaint { return false }
        needsInitialPaint = false
        applyPaint()
        return a || b || c
    }
}

final class EqualizerLayer: CALayer {
    private var bars: [CALayer] = []
    private var animating = false
    private var lastAppliedPlaying: Bool?
    private var lastLayoutHeight: CGFloat = -1
    private var cachedAccentCG: CGColor = IslandPalette.spotifyGreenCG

    private static let periods: [CFTimeInterval] = [1.34, 1.00, 1.16, 1.53]
    private static let offsets: [Double] = [0.0, 1.3, 2.7, 4.2]
    private static let highs: [CGFloat] = [10.5, 13.5, 12.5, 9.5]
    private static let animKey = "eqWave"

    var isPlaying = false {
        didSet {
            if isPlaying != oldValue {
                syncAnimation(visible: lastVisible)
            }
        }
    }

    var accentColor: NSColor = IslandPalette.spotifyGreen {
        didSet {
            if accentColor != oldValue {
                cachedAccentCG = SRGBColor(accentColor).cgColor
                lastAppliedPlaying = nil
                syncColor()
            }
        }
    }

    private var lastVisible = false

    override init() {
        super.init()
        for i in 0..<4 {
            let bar = CALayer()
            bar.anchorPoint = CGPoint(x: 0.5, y: 1.0)
            bar.cornerRadius = 1.5
            bar.cornerCurve = .continuous
            bar.backgroundColor = IslandPalette.faintCG
            bar.bounds = CGRect(x: 0, y: 0, width: 3, height: 3)
            bar.position = CGPoint(x: CGFloat(i) * 5 + 1.5, y: 14)
            addSublayer(bar)
            bars.append(bar)
        }
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    override func layoutSublayers() {
        super.layoutSublayers()
        let totalH: CGFloat = bounds.height > 0 ? bounds.height : 14
        guard totalH != lastLayoutHeight else { return }
        lastLayoutHeight = totalH
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for i in 0..<4 {
            bars[i].position = CGPoint(x: CGFloat(i) * 5 + 1.5, y: totalH)
        }
        CATransaction.commit()
    }

    func tick(dt: CGFloat, visible: Bool) -> Bool {
        if visible != lastVisible || animating != (visible && isPlaying) || lastAppliedPlaying != isPlaying {
            syncAnimation(visible: visible)
        }
        return false
    }

    private func syncColor() {
        guard lastAppliedPlaying != isPlaying else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let color = isPlaying ? cachedAccentCG : IslandPalette.faintCG
        for i in 0..<4 {
            bars[i].backgroundColor = color
        }
        lastAppliedPlaying = isPlaying
        CATransaction.commit()
    }

    private func syncAnimation(visible: Bool) {
        lastVisible = visible
        let totalH: CGFloat = bounds.height > 0 ? bounds.height : 14
        let shouldAnimate = visible && isPlaying
        syncColor()

        if totalH != lastLayoutHeight {
            lastLayoutHeight = totalH
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            for i in 0..<4 {
                bars[i].position = CGPoint(x: CGFloat(i) * 5 + 1.5, y: totalH)
            }
            CATransaction.commit()
        }

        guard shouldAnimate != animating else { return }
        animating = shouldAnimate

        if shouldAnimate {
            let steps = 16
            for i in 0..<4 {
                var values: [CGFloat] = []
                values.reserveCapacity(steps + 1)
                let high = Self.highs[i]
                let offset = Self.offsets[i]
                for s in 0...steps {
                    let frac = Double(s) / Double(steps)
                    let angle = frac * 2.0 * .pi
                    let wave = 0.5 + 0.34 * sin(angle + offset) + 0.16 * sin(angle * 2.0 + offset * 0.6)
                    let h = 3.0 + (high - 3.0) * CGFloat(max(0, min(1, wave)))
                    values.append(h)
                }
                let anim = CAKeyframeAnimation(keyPath: "bounds.size.height")
                anim.values = values
                anim.duration = Self.periods[i]
                anim.repeatCount = .infinity
                anim.calculationMode = .cubicPaced
                anim.isRemovedOnCompletion = false
                bars[i].add(anim, forKey: Self.animKey)
            }
        } else {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            for i in 0..<4 {
                bars[i].removeAnimation(forKey: Self.animKey)
                bars[i].bounds = CGRect(x: 0, y: 0, width: 3, height: 3)
            }
            CATransaction.commit()
        }
    }
}

final class SliderLayer: CALayer {
    private let trackLayer = CALayer()
    private let fillLayer = CALayer()
    private let knobLayer = CALayer()

    private var hoverSpring = SpringValue(0, config: .snappy)
    private var dragSpring = SpringValue(0, config: .crisp)
    private var fillSpring = SpringValue(0, config: .snappy)

    var baseHeight: CGFloat = 4
    var hoverHeight: CGFloat = 6
    var knobSize: CGFloat = 10
    var knobDragSize: CGFloat = 13
    var showKnobOnHover = true

    var trackColor: NSColor = IslandPalette.track {
        didSet {
            if trackColor != oldValue {
                trackLayer.backgroundColor = trackColor.cgColor
            }
        }
    }
    var fillColor: NSColor = IslandPalette.primary {
        didSet {
            if fillColor != oldValue {
                let cg = fillColor.cgColor
                fillLayer.backgroundColor = cg
                knobLayer.backgroundColor = cg
            }
        }
    }

    var isHovered = false {
        didSet { hoverSpring.set(isHovered ? 1 : 0, config: .snappy) }
    }
    var isDragging = false {
        didSet { dragSpring.set(isDragging ? 1 : 0, config: .crisp) }
    }

    var fraction: CGFloat {
        get { fillSpring.target }
        set {
            let clamped = max(0, min(1, newValue))
            if isDragging {
                fillSpring.snap(clamped)
            } else {
                fillSpring.set(clamped, config: .snappy)
            }
        }
    }

    func snapFraction(_ value: CGFloat) {
        let clamped = max(0, min(1, value))
        guard clamped != fillSpring.value || fillSpring.velocity != 0 else { return }
        fillSpring.snap(clamped)
        layoutParts()
    }

    override init() {
        super.init()
        trackLayer.anchorPoint = CGPoint(x: 0, y: 0.5)
        trackLayer.backgroundColor = trackColor.cgColor
        trackLayer.cornerCurve = .continuous
        fillLayer.anchorPoint = CGPoint(x: 0, y: 0.5)
        fillLayer.backgroundColor = fillColor.cgColor
        fillLayer.cornerCurve = .continuous
        knobLayer.backgroundColor = fillColor.cgColor
        knobLayer.shadowColor = IslandPalette.blackCG
        knobLayer.shadowOpacity = 0.35
        knobLayer.shadowRadius = 2.5
        knobLayer.shadowOffset = .zero

        addSublayer(trackLayer)
        addSublayer(fillLayer)
        addSublayer(knobLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    func setRect(_ rect: CGRect, spring: SpringConfig? = nil) {
        let newBounds = CGRect(origin: .zero, size: rect.size)
        let newPos = CGPoint(x: rect.midX, y: rect.midY)
        let hadLayout = bounds.width > 0
        let posChanged = position != newPos
        let sizeChanged = bounds.size != newBounds.size
        let animate = spring != nil && hadLayout
        let presPos = animate && posChanged ? (presentation()?.position ?? position) : position
        let presBounds = animate && sizeChanged ? (presentation()?.bounds ?? bounds) : bounds

        bounds = newBounds
        position = newPos
        if let spring, animate {
            if posChanged {
                add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: newPos)), forKey: "position")
            }
            if sizeChanged {
                add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
            }
        } else if spring == nil {
            removeAnimation(forKey: "position")
            removeAnimation(forKey: "bounds")
        }
        layoutParts(spring: animate ? spring : nil)
    }

    func step(dt: CGFloat) -> Bool {
        let a = hoverSpring.step(dt: dt)
        let b = dragSpring.step(dt: dt)
        let c = fillSpring.step(dt: dt)
        guard a || b || c else { return false }
        layoutParts(spring: nil)
        return true
    }

    func layoutParts(spring: SpringConfig? = nil) {
        let h = max(0, min(1, hoverSpring.value))
        let d = max(0, min(1, dragSpring.value))
        let active = max(h, d)
        let th = baseHeight + (hoverHeight - baseHeight) * active
        let midY = bounds.height / 2
        let w = bounds.width

        let newTrackBounds = CGRect(x: 0, y: 0, width: w, height: th)
        let newTrackPos = CGPoint(x: 0, y: midY)
        let frac = max(0, min(1, fillSpring.value))
        let fw = w * frac
        let newFillBounds = CGRect(x: 0, y: 0, width: max(fw, fw > 0.1 ? th : 0), height: th)
        let kAlpha = showKnobOnHover ? active : 0
        let kd = knobSize + (knobDragSize - knobSize) * d
        let kx = max(kd / 2, min(w - kd / 2, fw))
        let newKnobBounds = CGRect(x: 0, y: 0, width: kd, height: kd)
        let newKnobPos = CGPoint(x: kx, y: midY)

        let presTrackBounds = spring != nil ? (trackLayer.presentation()?.bounds ?? trackLayer.bounds) : newTrackBounds
        let presTrackPos = spring != nil ? (trackLayer.presentation()?.position ?? trackLayer.position) : newTrackPos
        let presFillBounds = spring != nil ? (fillLayer.presentation()?.bounds ?? fillLayer.bounds) : newFillBounds
        let presFillPos = spring != nil ? (fillLayer.presentation()?.position ?? fillLayer.position) : newTrackPos
        let presKnobPos = spring != nil ? (knobLayer.presentation()?.position ?? knobLayer.position) : newKnobPos

        trackLayer.bounds = newTrackBounds
        trackLayer.position = newTrackPos
        trackLayer.cornerRadius = th / 2
        fillLayer.bounds = newFillBounds
        fillLayer.position = newTrackPos
        fillLayer.cornerRadius = th / 2
        knobLayer.bounds = newKnobBounds
        knobLayer.position = newKnobPos
        knobLayer.cornerRadius = kd / 2
        knobLayer.opacity = Float(kAlpha)

        if let spring {
            if presTrackBounds != newTrackBounds {
                trackLayer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presTrackBounds), to: NSValue(rect: newTrackBounds)), forKey: "bounds")
            }
            if presTrackPos != newTrackPos {
                trackLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presTrackPos), to: NSValue(point: newTrackPos)), forKey: "position")
            }
            if presFillBounds != newFillBounds {
                fillLayer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presFillBounds), to: NSValue(rect: newFillBounds)), forKey: "bounds")
            }
            if presFillPos != newTrackPos {
                fillLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presFillPos), to: NSValue(point: newTrackPos)), forKey: "position")
            }
            if presKnobPos != newKnobPos {
                knobLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presKnobPos), to: NSValue(point: newKnobPos)), forKey: "position")
            }
        } else {
            trackLayer.removeAnimation(forKey: "bounds")
            trackLayer.removeAnimation(forKey: "position")
            fillLayer.removeAnimation(forKey: "bounds")
            fillLayer.removeAnimation(forKey: "position")
            knobLayer.removeAnimation(forKey: "position")
        }
    }

    func fractionFor(pointInParent p: CGPoint) -> CGFloat {
        guard frame.width > 0 else { return 0 }
        return max(0, min(1, (p.x - frame.minX) / frame.width))
    }

    func hitRect(verticalPad: CGFloat = 7) -> CGRect {
        CGRect(x: frame.minX - 4, y: frame.midY - verticalPad, width: frame.width + 8, height: verticalPad * 2)
    }
}

final class SegmentedLayer: CALayer {
    private let bgLayer = CALayer()
    private let hoverLayer = CALayer()
    private let indicatorLayer = CALayer()
    private var iconLayers: [CALayer] = []

    private var indicatorX = SpringValue(2, config: .snappy)
    private var hoverAlpha = SpringValue(0, config: .snappy)
    private var hoverX = SpringValue(2, config: .crisp)
    private var pressScale = SpringValue(1, config: .crisp)

    private var icons: [String] = []
    private var selectedIndex: Int = 0
    private var hoveredIndex: Int?
    private var pressedIndex: Int?
    private var scale: CGFloat = 2
    private var pointSize: CGFloat = 11.5
    private var weight: NSFont.Weight = .semibold
    private var activeTint: SRGBColor = SRGBColor(IslandPalette.ink)
    private var inactiveTint: SRGBColor = SRGBColor(IslandPalette.dim)
    private var bgSRGB: SRGBColor = SRGBColor(r: 1, g: 1, b: 1, a: 0.09)
    private var indicatorSRGB: SRGBColor = SRGBColor(IslandPalette.primary)
    private var hoverSRGB: SRGBColor = SRGBColor(r: 1, g: 1, b: 1, a: 0.14)
    private var configured = false
    private var lastBounds: CGRect = .zero

    private var segWidth: CGFloat {
        guard !icons.isEmpty else { return 30 }
        let w = bounds.width > 4 ? (bounds.width - 4) / CGFloat(icons.count) : 30
        return max(12, w)
    }

    var needsAnimation: Bool {
        !indicatorX.isSettled || !hoverAlpha.isSettled || !hoverX.isSettled || !pressScale.isSettled
    }

    override init() {
        super.init()
        bgLayer.backgroundColor = bgSRGB.cgColor
        bgLayer.cornerCurve = .continuous
        addSublayer(bgLayer)

        hoverLayer.backgroundColor = hoverSRGB.cgColor
        hoverLayer.cornerCurve = .continuous
        hoverLayer.opacity = 0
        addSublayer(hoverLayer)

        indicatorLayer.backgroundColor = indicatorSRGB.cgColor
        indicatorLayer.cornerCurve = .continuous
        addSublayer(indicatorLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    func configure(
        icons: [String],
        selectedIndex: Int,
        scale: CGFloat,
        pointSize: CGFloat = 11.5,
        weight: NSFont.Weight = .semibold,
        background: SRGBColor? = nil,
        indicator: SRGBColor? = nil,
        hover: SRGBColor? = nil,
        activeTint: SRGBColor? = nil,
        inactiveTint: SRGBColor? = nil
    ) {
        let clampedSel = icons.isEmpty ? 0 : max(0, min(icons.count - 1, selectedIndex))
        let nextBg = background ?? SRGBColor(r: 1, g: 1, b: 1, a: 0.09)
        let nextInd = indicator ?? SRGBColor(IslandPalette.primary)
        let nextHov = hover ?? SRGBColor(r: 1, g: 1, b: 1, a: 0.14)
        let nextActiveTint = activeTint ?? SRGBColor(IslandPalette.ink)
        let nextInactiveTint = inactiveTint ?? SRGBColor(IslandPalette.dim)

        let countChanged = icons.count != self.icons.count
        let iconsChanged = icons != self.icons
        let selChanged = clampedSel != self.selectedIndex
        let styleChanged = !configured
            || scale != self.scale
            || pointSize != self.pointSize
            || weight != self.weight
            || nextActiveTint != self.activeTint
            || nextInactiveTint != self.inactiveTint
            || nextBg != self.bgSRGB
            || nextInd != self.indicatorSRGB
            || nextHov != self.hoverSRGB

        guard countChanged || iconsChanged || selChanged || styleChanged else { return }

        let wasConfigured = configured
        configured = true
        self.icons = icons
        self.selectedIndex = clampedSel
        self.scale = scale
        self.pointSize = pointSize
        self.weight = weight
        self.activeTint = nextActiveTint
        self.inactiveTint = nextInactiveTint
        if nextBg != bgSRGB || !wasConfigured {
            bgSRGB = nextBg
            bgLayer.backgroundColor = nextBg.cgColor
        }
        if nextInd != indicatorSRGB || !wasConfigured {
            indicatorSRGB = nextInd
            indicatorLayer.backgroundColor = nextInd.cgColor
        }
        if nextHov != hoverSRGB || !wasConfigured {
            hoverSRGB = nextHov
            hoverLayer.backgroundColor = nextHov.cgColor
        }

        if countChanged {
            for layer in iconLayers { layer.removeFromSuperlayer() }
            iconLayers = []
            for _ in icons {
                let l = CALayer()
                l.contentsGravity = .center
                addSublayer(l)
                iconLayers.append(l)
            }
            if let hoveredIndex, hoveredIndex >= icons.count { self.hoveredIndex = nil }
            if let pressedIndex, pressedIndex >= icons.count { self.pressedIndex = nil }
        }

        let tx = 2 + CGFloat(clampedSel) * segWidth
        if wasConfigured && !countChanged {
            indicatorX.set(tx, config: .snappy)
        } else {
            indicatorX.snap(tx)
        }
        if hoveredIndex == clampedSel {
            hoverAlpha.set(0, config: .snappy)
            pressScale.set(1, config: .crisp)
        }
        refreshIcons()
        layoutParts()
    }

    func setRect(_ rect: CGRect, spring: SpringConfig? = nil) {
        let newBounds = CGRect(origin: .zero, size: rect.size)
        let newPos = CGPoint(x: rect.midX, y: rect.midY)
        let hadLayout = lastBounds.size != .zero
        let posChanged = position != newPos
        let sizeChanged = rect.size != lastBounds.size
        let animate = spring != nil && hadLayout
        let presPos = animate && posChanged ? (presentation()?.position ?? position) : position
        let presBounds = animate && sizeChanged ? (presentation()?.bounds ?? bounds) : bounds

        bounds = newBounds
        position = newPos
        if let spring, animate {
            if posChanged {
                add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: newPos)), forKey: "position")
            }
            if sizeChanged {
                add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
            }
        } else if spring == nil {
            removeAnimation(forKey: "position")
            removeAnimation(forKey: "bounds")
        }

        guard sizeChanged else { return }
        lastBounds = bounds
        let tx = 2 + CGFloat(selectedIndex) * segWidth
        if indicatorX.isSettled {
            indicatorX.snap(tx)
        } else {
            indicatorX.set(tx, config: .snappy)
        }
        if let hIdx = hoveredIndex {
            hoverX.snap(2 + CGFloat(hIdx) * segWidth)
        }
        layoutParts()
    }

    func segmentIndex(at localPoint: CGPoint) -> Int? {
        guard !icons.isEmpty, bounds.contains(localPoint) else { return nil }
        let idx = Int(floor((localPoint.x - 2) / segWidth))
        guard idx >= 0, idx < icons.count else { return nil }
        return idx
    }

    @discardableResult
    func updateHover(at localPoint: CGPoint?) -> Bool {
        let idx = localPoint.flatMap(segmentIndex(at:))
        return applyPointerState(hoverIndex: idx, pressed: pressedIndex != nil && pressedIndex == idx)
    }

    @discardableResult
    func handleMouseDown(at localPoint: CGPoint) -> Bool {
        let idx = segmentIndex(at: localPoint)
        pressedIndex = idx
        return applyPointerState(hoverIndex: idx, pressed: idx != nil)
    }

    func handleMouseUp(at localPoint: CGPoint) -> (selected: Int?, animated: Bool) {
        let started = pressedIndex
        pressedIndex = nil
        let ended = segmentIndex(at: localPoint)
        var picked: Int?
        var anim = false
        if let started, started == ended {
            picked = started
            if started != selectedIndex {
                selectedIndex = started
                indicatorX.set(2 + CGFloat(started) * segWidth, config: .snappy)
                refreshIcons()
                anim = true
            }
        }
        if applyPointerState(hoverIndex: ended, pressed: false) {
            anim = true
        }
        layoutParts()
        return (picked, anim || needsAnimation)
    }

    private func applyPointerState(hoverIndex: Int?, pressed: Bool) -> Bool {
        let changed = hoverIndex != hoveredIndex
        hoveredIndex = hoverIndex
        if let idx = hoverIndex, idx != selectedIndex {
            let tx = 2 + CGFloat(idx) * segWidth
            if hoverAlpha.value < 0.05 {
                hoverX.snap(tx)
            } else {
                hoverX.set(tx, config: .crisp)
            }
            hoverAlpha.set(pressed ? 1.5 : 1.0, config: .snappy)
            pressScale.set(pressed ? 0.92 : 1.0, config: .crisp)
        } else {
            hoverAlpha.set(0, config: .snappy)
            pressScale.set(1.0, config: .crisp)
        }
        if changed {
            refreshIcons()
        }
        return needsAnimation
    }

    private func refreshIcons() {
        for (idx, symbol) in icons.enumerated() where idx < iconLayers.count {
            let isSel = idx == selectedIndex
            let isHov = hoveredIndex == idx && !isSel
            let tint = isSel ? activeTint : (isHov ? indicatorSRGB : inactiveTint)
            iconLayers[idx].contentsScale = scale
            iconLayers[idx].contents = IslandFont.symbolImage(symbol, pointSize: pointSize, weight: weight, srgb: tint, scale: scale)
        }
    }

    func step(dt: CGFloat) -> Bool {
        let a = indicatorX.step(dt: dt)
        let b = hoverAlpha.step(dt: dt)
        let c = hoverX.step(dt: dt)
        let d = pressScale.step(dt: dt)
        guard a || b || c || d else { return false }
        layoutParts()
        return true
    }

    func layoutParts() {
        let w = bounds.width
        let h = bounds.height
        guard w > 0 && h > 0 else { return }
        let sw = segWidth
        let innerH = max(1, h - 4)
        let innerR = innerH / 2

        bgLayer.frame = bounds
        bgLayer.cornerRadius = h / 2

        hoverLayer.bounds = CGRect(origin: .zero, size: CGSize(width: sw, height: innerH))
        hoverLayer.position = CGPoint(x: hoverX.value + sw / 2, y: 2 + innerH / 2)
        hoverLayer.cornerRadius = innerR
        hoverLayer.opacity = Float(max(0, min(1, hoverAlpha.value)))
        let s = pressScale.value
        hoverLayer.transform = s == 1 ? CATransform3DIdentity : CATransform3DMakeScale(s, s, 1)

        indicatorLayer.frame = CGRect(x: indicatorX.value, y: 2, width: sw, height: innerH)
        indicatorLayer.cornerRadius = innerR
        indicatorLayer.isHidden = icons.isEmpty

        for i in 0..<iconLayers.count {
            iconLayers[i].frame = CGRect(x: 2 + CGFloat(i) * sw, y: 0, width: sw, height: h)
        }
    }
}
