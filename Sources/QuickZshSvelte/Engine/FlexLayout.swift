import AppKit
import Foundation

struct LayoutBox {
    var frame: CGRect
    var children: [LayoutBox]
}

enum FlexLayout {
    static func layout(node: UINode, in bounds: CGRect, scale: CGFloat) -> LayoutBox {
        _ = measureSize(node: node, scale: scale)
        return place(node: node, in: bounds, scale: scale)
    }

    @discardableResult
    static func measureSize(node: UINode, scale: CGFloat) -> CGSize {
        if node.cachedMeasureScale == scale {
            return node.cachedMeasureSize
        }

        let base: CGSize
        switch node.type {
        case .text, .marquee:
            let font = IslandFont.make(
                size: CGFloat(node.size ?? 12),
                weight: IslandFont.weight(node.weight),
                tabular: node.tabular ?? false,
                monospace: node.monospace ?? false,
                family: node.font
            )
            let text = node.text ?? ""
            let letterSpacing = CGFloat(node.letterSpacing ?? 0)
            let singleLine = IslandFont.measure(text, font: font, letterSpacing: letterSpacing)
            let maxLines = node.maxLines ?? 1
            if maxLines > 1, let width = (node.width ?? node.maxWidth).map({ CGFloat($0) }), singleLine.width > width {
                let height = CrispTextLayer.wrappedHeight(
                    text: text, font: font, letterSpacing: letterSpacing, width: width, maxLines: maxLines
                )
                base = CGSize(width: width, height: height)
            } else {
                base = singleLine
            }
        case .button:
            if let label = node.label, !label.isEmpty {
                let fontSize = CGFloat(node.size ?? 11.5)
                let font = IslandFont.make(size: fontSize, weight: .semibold)
                let measured = IslandFont.measure(label, font: font)
                let iconExtra: CGFloat = (node.icon?.isEmpty == false) ? (fontSize + 6) : 0
                base = CGSize(width: measured.width + iconExtra + 20, height: max(24, measured.height + 10))
            } else {
                let d = CGFloat(node.diameter ?? 28)
                base = CGSize(width: d, height: d)
            }
        case .icon:
            let d = CGFloat(node.diameter ?? node.size ?? 16)
            base = CGSize(width: d, height: d)
        case .equalizer:
            base = CGSize(width: 18, height: 14)
        case .segmented:
            let count = node.icons?.count ?? 0
            base = CGSize(width: max(34, 4 + CGFloat(count) * 30), height: 24)
        case .slider:
            base = CGSize(width: 100, height: CGFloat(node.baseHeight ?? 4) + 12)
        case .image:
            base = CGSize(width: CGFloat(node.width ?? 48), height: CGFloat(node.height ?? 48))
        case .circle:
            let d = CGFloat(node.size ?? node.diameter ?? 32)
            base = CGSize(width: d, height: d)
        case .line:
            let sw = node.strokeWidth ?? 2
            let w = max(node.x1 ?? 0, node.x2 ?? 0, sw) + sw
            let h = max(node.y1 ?? 0, node.y2 ?? 0, sw) + sw
            base = CGSize(width: CGFloat(max(w, 1)), height: CGFloat(max(h, 1)))
        case .path:
            if let vb = node.viewBox, vb.count >= 4 {
                base = CGSize(width: CGFloat(max(vb[2], 1)), height: CGFloat(max(vb[3], 1)))
            } else if let d = node.d {
                let bounds = SVGPathParser.parseWithBounds(d).bounds
                let pad = CGFloat(node.strokeWidth ?? 0)
                let w = bounds.isNull || bounds.isEmpty ? CGFloat(node.size ?? 32) : max(bounds.maxX + pad, 1)
                let h = bounds.isNull || bounds.isEmpty ? CGFloat(node.size ?? 32) : max(bounds.maxY + pad, 1)
                base = CGSize(width: w, height: h)
            } else {
                base = CGSize(width: CGFloat(node.size ?? 32), height: CGFloat(node.size ?? 32))
            }
        case .spacer:
            base = .zero
        case .row, .column, .box, .stack:
            let insets = paddingInsets(for: node)
            let gap = CGFloat(node.gap ?? 0)
            var contentW: CGFloat = 0
            var contentH: CGFloat = 0
            var flowingCount = 0
            if let children = node.children, !children.isEmpty {
                let isRow = node.type == .row
                let isCol = node.type == .column
                for child in children {
                    let sz = measureSize(node: child, scale: scale)
                    if isAbsolute(child) { continue }
                    flowingCount += 1
                    if isRow {
                        contentW += sz.width
                        if sz.height > contentH { contentH = sz.height }
                    } else if isCol {
                        if sz.width > contentW { contentW = sz.width }
                        contentH += sz.height
                    } else {
                        if sz.width > contentW { contentW = sz.width }
                        if sz.height > contentH { contentH = sz.height }
                    }
                }
                if flowingCount > 1 {
                    if isRow { contentW += CGFloat(flowingCount - 1) * gap }
                    else if isCol { contentH += CGFloat(flowingCount - 1) * gap }
                }
            }
            base = CGSize(width: contentW + insets.left + insets.right, height: contentH + insets.top + insets.bottom)
        }

        let size = CGSize(
            width: bounded(CGFloat(node.width ?? Double(base.width)), min: node.minWidth, max: node.maxWidth),
            height: bounded(CGFloat(node.height ?? Double(base.height)), min: node.minHeight, max: node.maxHeight)
        )
        node.cachedMeasureScale = scale
        node.cachedMeasureSize = size
        return size
    }

    private static func place(node: UINode, in bounds: CGRect, scale: CGFloat) -> LayoutBox {
        if node.cachedLayoutScale == scale && node.cachedLayoutBounds == bounds, let cached = node.cachedLayoutBox {
            return cached
        }

        let width = node.width.map { CGFloat($0) } ?? bounds.width
        let height = node.height.map { CGFloat($0) } ?? bounds.height
        let frame = CGRect(
            origin: bounds.origin,
            size: CGSize(
                width: bounded(width, min: node.minWidth, max: node.maxWidth),
                height: bounded(height, min: node.minHeight, max: node.maxHeight)
            )
        )
        guard let children = node.children, !children.isEmpty else {
            let box = LayoutBox(frame: frame, children: [])
            node.cachedLayoutScale = scale
            node.cachedLayoutBounds = bounds
            node.cachedLayoutBox = box
            return box
        }

        let insets = paddingInsets(for: node)
        let inner = CGRect(
            x: frame.minX + insets.left,
            y: frame.minY + insets.top,
            width: max(0, frame.width - insets.left - insets.right),
            height: max(0, frame.height - insets.top - insets.bottom)
        )

        var boxes = Array(repeating: LayoutBox(frame: .zero, children: []), count: children.count)
        var hasAbsolute = false

        if node.type == .stack {
            let align = node.align ?? "center"
            let justify = node.justify ?? "center"
            for i in 0..<children.count {
                let child = children[i]
                if isAbsolute(child) {
                    hasAbsolute = true
                    continue
                }
                let childSize = child.cachedMeasureSize
                let w = child.width.map { CGFloat($0) } ?? (align == "stretch" ? inner.width : min(inner.width, childSize.width > 0 ? childSize.width : inner.width))
                let h = child.height.map { CGFloat($0) } ?? (justify == "stretch" ? inner.height : min(inner.height, childSize.height > 0 ? childSize.height : inner.height))
                let x = align == "start" ? inner.minX : align == "end" ? inner.maxX - w : inner.midX - w / 2
                let y = justify == "start" ? inner.minY : justify == "end" ? inner.maxY - h : inner.midY - h / 2
                boxes[i] = place(node: child, in: CGRect(x: x, y: y, width: w, height: h), scale: scale)
            }
        } else {
            let row = node.type == .row
            let gap = CGFloat(node.gap ?? 0)
            let main = row ? inner.width : inner.height
            let cross = row ? inner.height : inner.width

            var flowingCount = 0
            var occupiedBase: CGFloat = 0
            var flexTotal: CGFloat = 0
            for i in 0..<children.count {
                let child = children[i]
                if isAbsolute(child) {
                    hasAbsolute = true
                    continue
                }
                flowingCount += 1
                let explicit = row ? child.width : child.height
                if let explicit {
                    occupiedBase += CGFloat(explicit)
                } else if child.flex == nil && !isAutoSpacer(child) {
                    occupiedBase += row ? child.cachedMeasureSize.width : child.cachedMeasureSize.height
                }
                if let flex = child.flex {
                    flexTotal += CGFloat(max(0, flex))
                } else if isAutoSpacer(child) {
                    flexTotal += 1
                }
            }

            let gapTotal = CGFloat(max(0, flowingCount - 1)) * gap
            let remaining = max(0, main - (occupiedBase + gapTotal))
            let justify = node.justify ?? "start"
            let align = node.align ?? "stretch"

            var used: CGFloat = gapTotal
            var mainSizes = Array(repeating: CGFloat.zero, count: children.count)
            for i in 0..<children.count {
                let child = children[i]
                if isAbsolute(child) { continue }
                let explicit = row ? child.width : child.height
                let baseSize: CGFloat
                if let explicit {
                    baseSize = CGFloat(explicit)
                } else if child.flex != nil || isAutoSpacer(child) {
                    baseSize = 0
                } else {
                    baseSize = row ? child.cachedMeasureSize.width : child.cachedMeasureSize.height
                }
                let weight: CGFloat
                if let flex = child.flex {
                    weight = CGFloat(max(0, flex))
                } else if isAutoSpacer(child) {
                    weight = 1
                } else {
                    weight = 0
                }
                let share = flexTotal > 0 ? remaining * weight / flexTotal : 0
                let sz = bounded(
                    baseSize + share,
                    min: row ? child.minWidth : child.minHeight,
                    max: row ? child.maxWidth : child.maxHeight
                )
                mainSizes[i] = sz
                used += sz
            }

            let extra = max(0, main - used)
            let start: CGFloat = justify == "center" ? extra / 2 : justify == "end" ? extra : 0
            let between = justify == "between" && flowingCount > 1 ? extra / CGFloat(flowingCount - 1) : 0
            let around = justify == "around" && flowingCount > 0 ? extra / CGFloat(flowingCount) : 0
            var cursor = start + around / 2

            for i in 0..<children.count {
                let child = children[i]
                if isAbsolute(child) { continue }
                let childMain = mainSizes[i]
                let explicitCross = row ? child.height : child.width
                let intrinsicCross = row ? child.cachedMeasureSize.height : child.cachedMeasureSize.width
                let rawCross: CGFloat
                if let explicitCross {
                    rawCross = CGFloat(explicitCross)
                } else if align == "stretch" {
                    rawCross = cross
                } else {
                    rawCross = min(cross, intrinsicCross > 0 ? intrinsicCross : cross)
                }
                let childCross = bounded(
                    rawCross,
                    min: row ? child.minHeight : child.minWidth,
                    max: row ? child.maxHeight : child.maxWidth
                )
                let crossOrigin = align == "center"
                    ? (cross - childCross) / 2
                    : align == "end" ? cross - childCross : CGFloat.zero
                let childFrame = row
                    ? CGRect(x: inner.minX + cursor, y: inner.minY + crossOrigin, width: childMain, height: childCross)
                    : CGRect(x: inner.minX + crossOrigin, y: inner.minY + cursor, width: childCross, height: childMain)
                boxes[i] = place(node: child, in: childFrame, scale: scale)
                cursor += childMain + gap + between + around
            }
        }

        if hasAbsolute {
            for i in 0..<children.count {
                let child = children[i]
                guard isAbsolute(child) else { continue }
                let size = child.cachedMeasureSize
                let w = CGFloat(child.width ?? Double(size.width))
                let h = CGFloat(child.height ?? Double(size.height))
                let x: CGFloat
                if let explicitX = child.left ?? child.x {
                    x = CGFloat(explicitX)
                } else if let right = child.right {
                    x = inner.width - w - CGFloat(right)
                } else {
                    x = 0
                }
                let y: CGFloat
                if let explicitY = child.top ?? child.y {
                    y = CGFloat(explicitY)
                } else if let bottom = child.bottom {
                    y = inner.height - h - CGFloat(bottom)
                } else {
                    y = 0
                }
                boxes[i] = place(node: child, in: CGRect(x: inner.minX + x, y: inner.minY + y, width: w, height: h), scale: scale)
            }
        }

        let result = LayoutBox(frame: frame, children: boxes)
        node.cachedLayoutScale = scale
        node.cachedLayoutBounds = bounds
        node.cachedLayoutBox = result
        return result
    }

    @inline(__always)
    private static func isAbsolute(_ node: UINode) -> Bool {
        node.position == "absolute" || node.x != nil || node.y != nil
    }

    @inline(__always)
    private static func isAutoSpacer(_ node: UINode) -> Bool {
        node.type == .spacer && node.width == nil && node.height == nil
    }

    @inline(__always)
    private static func paddingInsets(for node: UINode) -> (top: CGFloat, right: CGFloat, bottom: CGFloat, left: CGFloat) {
        let pad = CGFloat(node.padding ?? 0)
        let px = CGFloat(node.paddingX ?? Double(pad))
        let py = CGFloat(node.paddingY ?? Double(pad))
        return (
            top: CGFloat(node.paddingTop ?? Double(py)),
            right: CGFloat(node.paddingRight ?? Double(px)),
            bottom: CGFloat(node.paddingBottom ?? Double(py)),
            left: CGFloat(node.paddingLeft ?? Double(px))
        )
    }

    @inline(__always)
    private static func bounded(_ value: CGFloat, min minimum: Double?, max maximum: Double?) -> CGFloat {
        min(CGFloat(maximum ?? .greatestFiniteMagnitude), max(CGFloat(minimum ?? 0), value))
    }
}
