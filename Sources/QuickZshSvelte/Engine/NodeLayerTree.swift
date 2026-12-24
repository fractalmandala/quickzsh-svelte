import AppKit
import QuartzCore

final class NodeLayerTree {
    let rootLayer = CALayer()
    var scale: CGFloat
    var onEvent: ((_ handlerId: String, _ value: Double?) -> Void)?
    var onNeedAnimation: (() -> Void)?

    private struct ExitKey: Hashable {
        let parentId: ObjectIdentifier
        let key: String
    }

    private final class Entry {
        let key: String
        let layer: CALayer
        var node: UINode
        weak var parent: Entry?
        var configuredScale: CGFloat = 0
        var frame = CGRect.zero
        var localFrame = CGRect.zero
        var children: [Entry] = []
        var childMap: [String: Entry] = [:]

        var appliedLocalFrame = CGRect.null
        var appliedOpacity: Float = -1
        var appliedHidden = false
        var appliedBg: SRGBColor?
        var appliedBorderColor: SRGBColor?
        var appliedBorderWidth: CGFloat = -1
        var appliedRadius: CGFloat = -1
        var appliedEarRadius: CGFloat = -1
        var appliedClip: Bool?
        var appliedShadowOpacity: Float = 0
        var appliedTransform = CATransform3DIdentity
        var isPainted = false
        var isHoverable = false

        var opacitySpring: SpringValue?
        var scaleSpring: SpringValue?
        var rotationSpring: SpringValue?
        var offsetXSpring: SpringValue?
        var offsetYSpring: SpringValue?
        var backgroundSpring: SpringColor?
        var borderColorSpring: SpringColor?
        var strokeEndSpring: SpringValue?
        var delayRemaining: CGFloat = 0
        var animPhase: CGFloat = 0
        var desiredImageSource: String?
        var isActive = false

        init(key: String, layer: CALayer, node: UINode) {
            self.key = key
            self.layer = layer
            self.node = node
            refreshFlags()
        }

        func refreshFlags() {
            isPainted = Self.computePainted(node)
            isHoverable = node.onHoverStart != nil
                || node.onHoverEnd != nil
                || node.onClick != nil
                || node.hover != nil
                || node.press != nil
                || node.type == .button
                || node.type == .segmented
                || node.type == .slider
        }

        private static func computePainted(_ node: UINode) -> Bool {
            if let bg = node.background, !bg.isEmpty,
               bg.caseInsensitiveCompare("clear") != .orderedSame,
               bg.caseInsensitiveCompare("transparent") != .orderedSame {
                return true
            }
            if node.gradient != nil { return true }
            if (node.borderWidth ?? 0) > 0 && node.borderColor != nil { return true }
            if node.onClick != nil || node.onRightClick != nil || node.onScroll != nil
                || node.onHoverStart != nil || node.onHoverEnd != nil
                || node.onChange != nil || node.onCommit != nil {
                return true
            }
            switch node.type {
            case .box, .row, .column, .stack, .spacer:
                return false
            default:
                return true
            }
        }
    }

    private var rootEntry: Entry?
    private var activeEntries: [Entry] = []
    private var exitingEntries: [ExitKey: Entry] = [:]
    private var hoveredChain: [Entry] = []
    private weak var pressedEntry: Entry?
    private weak var draggedSlider: Entry?
    private var showingPointerCursor = false
    private var imageCache: [String: CGImage] = [:]
    private var imageCacheOrder: [String] = []
    private var inFlightImages: Set<String> = []
    private var bounds = CGRect.zero
    private let maxImageCacheEntries = 64
    private static let imageSession: URLSession = {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 10
        cfg.timeoutIntervalForResource = 15
        return URLSession(configuration: cfg)
    }()

    var isDragging: Bool { draggedSlider != nil }
    var hasHover: Bool { !hoveredChain.isEmpty }

    init(scale: CGFloat = 2) {
        self.scale = scale
    }

    func applyPatchDirect(ops: [NodePatch], newRoot: UINode, in bounds: CGRect, animated: Bool) -> Bool {
        guard let rootEntry, self.bounds == bounds else { return false }
        for op in ops {
            if op.replace != nil { return false }
            var curEntry = rootEntry
            var curNode = newRoot
            for idx in op.path {
                guard idx >= 0, idx < curEntry.children.count,
                      let kids = curNode.children, idx < kids.count else {
                    return false
                }
                curEntry = curEntry.children[idx]
                curNode = kids[idx]
            }
            let prevNode = curEntry.node
            guard prevNode.layoutPropsEqual(curNode) else { return false }
            let prevSize = FlexLayout.measureSize(node: prevNode, scale: scale)
            let nextSize = FlexLayout.measureSize(node: curNode, scale: scale)
            guard prevSize == nextSize else { return false }
            guard layerMatches(curEntry.layer, node: curNode) else { return false }
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for op in ops {
            var curEntry = rootEntry
            var curNode = newRoot
            var prevLeaf = curEntry.node
            curEntry.node = curNode
            for idx in op.path {
                curEntry = curEntry.children[idx]
                curNode = curNode.children![idx]
                prevLeaf = curEntry.node
                curEntry.node = curNode
            }
            applyDirectLeafUpdate(entry: curEntry, previousNode: prevLeaf, node: curNode, animated: animated)
        }
        CATransaction.commit()
        return true
    }

    private func usesCPUSpring(_ entry: Entry) -> Bool {
        entry.delayRemaining > 0
            || entry.node.animate != nil
            || entry.opacitySpring != nil
            || entry.scaleSpring != nil
            || entry.rotationSpring != nil
            || entry.offsetXSpring != nil
            || entry.offsetYSpring != nil
    }

    private func applyDirectLeafUpdate(entry: Entry, previousNode: UINode, node: UINode, animated: Bool) {
        entry.refreshFlags()
        let targetOpacity = CGFloat(effectiveOpacity(for: entry))
        let targetScale = CGFloat(effectiveScale(for: entry))
        let targetRotation = CGFloat(effectiveRotation(for: entry))
        let targetOX = CGFloat(effectiveOffsetX(for: entry))
        let targetOY = CGFloat(effectiveOffsetY(for: entry))
        let targetRadius = CGFloat(effectiveRadius(for: entry))
        let explicitSpring = SpringConfig.resolve(node.spring)
        var needsAnim = false

        if animated, let config = explicitSpring {
            let opacityConfig = (config == .open || config == .close) ? SpringConfig.snappy : config
            if usesCPUSpring(entry) {
                let pxConfig = config.pixel
                let targetOpFloat = Float(targetOpacity)
                if entry.opacitySpring != nil {
                    entry.opacitySpring?.set(targetOpacity, config: opacityConfig)
                    if entry.opacitySpring?.isSettled == false { needsAnim = true }
                } else if entry.appliedOpacity >= 0 && abs(entry.appliedOpacity - targetOpFloat) > 0.001 {
                    entry.opacitySpring = SpringValue(CGFloat(entry.appliedOpacity), config: opacityConfig)
                    entry.opacitySpring?.set(targetOpacity, config: opacityConfig)
                    needsAnim = true
                }
                if entry.scaleSpring != nil || node.scale != previousNode.scale {
                    if entry.scaleSpring == nil { entry.scaleSpring = SpringValue(CGFloat(previousNode.scale ?? 1), config: config) }
                    entry.scaleSpring?.set(targetScale, config: config)
                    if entry.scaleSpring?.isSettled == false { needsAnim = true }
                }
                if entry.rotationSpring != nil || node.rotation != previousNode.rotation {
                    if entry.rotationSpring == nil { entry.rotationSpring = SpringValue(CGFloat(previousNode.rotation ?? 0), config: pxConfig) }
                    entry.rotationSpring?.set(targetRotation, config: pxConfig)
                    if entry.rotationSpring?.isSettled == false { needsAnim = true }
                }
            } else {
                applyOpacity(Float(targetOpacity), to: entry, spring: opacityConfig)
                applyTransform(scale: targetScale, rotationDeg: targetRotation, offsetX: targetOX, offsetY: targetOY, to: entry, spring: config)
            }
        } else {
            entry.opacitySpring = nil
            entry.scaleSpring = nil
            entry.rotationSpring = nil
            entry.offsetXSpring = nil
            entry.offsetYSpring = nil
            applyOpacity(Float(targetOpacity), to: entry)
            applyTransform(scale: targetScale, rotationDeg: targetRotation, offsetX: targetOX, offsetY: targetOY, to: entry)
        }

        if applyContainerVisuals(entry: entry, node: node, targetRadius: targetRadius, explicitSpring: explicitSpring, animated: animated, isNew: false) {
            needsAnim = true
        }
        applyShadow(to: entry, node: node, explicitSpring: explicitSpring, animated: animated, isNew: false)
        configure(entry, node: node)
        entry.configuredScale = scale
        if needsAnim || (isEffectivelyVisible(entry) && (node.animate != nil || node.type == .marquee)) {
            markActive(entry)
        }
    }

    private func applyContainerVisuals(
        entry: Entry,
        node: UINode,
        targetRadius: CGFloat,
        explicitSpring: SpringConfig?,
        animated: Bool,
        isNew: Bool
    ) -> Bool {
        guard isVisualContainer(node) else { return false }
        var needsAnim = false
        let animSpring = (animated && !isNew) ? explicitSpring : nil

        if let config = animSpring {
            if node.gradient == nil {
                let targetBg = effectiveBackground(for: entry).map { IslandPalette.parseSRGB($0) }
                if entry.backgroundSpring != nil {
                    entry.backgroundSpring?.set(targetBg ?? IslandPalette.clearSRGB, config: config)
                    if entry.backgroundSpring?.isSettled == false { needsAnim = true }
                } else if entry.appliedBg != targetBg {
                    entry.backgroundSpring = SpringColor(entry.appliedBg ?? IslandPalette.clearSRGB, config: config)
                    entry.backgroundSpring?.set(targetBg ?? IslandPalette.clearSRGB, config: config)
                    if entry.backgroundSpring?.isSettled == false { needsAnim = true }
                }
            } else {
                entry.backgroundSpring = nil
                if entry.appliedBg != nil {
                    entry.layer.backgroundColor = nil
                    entry.appliedBg = nil
                }
            }

            let targetBc = effectiveBorderColor(for: entry).map { IslandPalette.parseSRGB($0) }
            if let notch = entry.layer as? ConcavePillLayer {
                entry.borderColorSpring = nil
                if entry.appliedBorderColor != targetBc {
                    notch.setRimColor(targetBc, spring: .snappy)
                    entry.appliedBorderColor = targetBc
                }
            } else {
                if entry.borderColorSpring != nil {
                    entry.borderColorSpring?.set(targetBc ?? IslandPalette.clearSRGB, config: config)
                    if entry.borderColorSpring?.isSettled == false { needsAnim = true }
                } else if entry.appliedBorderColor != targetBc {
                    entry.borderColorSpring = SpringColor(entry.appliedBorderColor ?? IslandPalette.clearSRGB, config: config)
                    entry.borderColorSpring?.set(targetBc ?? IslandPalette.clearSRGB, config: config)
                    if entry.borderColorSpring?.isSettled == false { needsAnim = true }
                }
            }
        } else {
            entry.backgroundSpring = nil
            entry.borderColorSpring = nil
            let targetBg = node.gradient == nil ? effectiveBackground(for: entry).map { IslandPalette.parseSRGB($0) } : nil
            if entry.appliedBg != targetBg {
                if let notch = entry.layer as? ConcavePillLayer {
                    notch.setFillColor(targetBg?.cgColor)
                } else {
                    entry.layer.backgroundColor = targetBg?.cgColor
                }
                entry.appliedBg = targetBg
            }
            let targetBc = effectiveBorderColor(for: entry).map { IslandPalette.parseSRGB($0) }
            if entry.appliedBorderColor != targetBc {
                if let notch = entry.layer as? ConcavePillLayer {
                    notch.setRimColor(targetBc, spring: nil)
                } else {
                    entry.layer.borderColor = targetBc?.cgColor
                }
                entry.appliedBorderColor = targetBc
            }
        }

        if let notch = entry.layer as? ConcavePillLayer {
            let targetEar = CGFloat(node.earRadius ?? 0)
            if entry.appliedRadius != targetRadius || entry.appliedEarRadius != targetEar {
                entry.appliedRadius = targetRadius
                entry.appliedEarRadius = targetEar
                if !entry.appliedLocalFrame.isNull {
                    notch.setGeometry(rect: entry.appliedLocalFrame, bottomRadius: targetRadius, earRadius: targetEar, spring: animSpring)
                }
            }
        } else if entry.appliedRadius != targetRadius {
            let presRad = animSpring != nil ? (entry.layer.presentation()?.cornerRadius ?? entry.layer.cornerRadius) : targetRadius
            entry.layer.cornerRadius = targetRadius
            entry.appliedRadius = targetRadius
            if let spring = animSpring {
                if abs(presRad - targetRadius) > 0.01 {
                    entry.layer.add(spring.makeAnimation(keyPath: "cornerRadius", from: presRad, to: targetRadius), forKey: "cornerRadius")
                }
            } else {
                entry.layer.removeAnimation(forKey: "cornerRadius")
            }
            if entry.appliedShadowOpacity > 0.005 {
                updateGenericShadowPath(for: entry, spring: animSpring)
            }
        }

        let targetBW = CGFloat(node.borderWidth ?? 0)
        if entry.appliedBorderWidth != targetBW {
            if let notch = entry.layer as? ConcavePillLayer {
                notch.setRimWidth(targetBW)
            } else {
                entry.layer.borderWidth = targetBW
            }
            entry.appliedBorderWidth = targetBW
        }
        if isNew && !(entry.layer is ConcavePillLayer) {
            entry.layer.cornerCurve = .continuous
        }
        let targetClip = node.clip ?? (node.type == .image && targetRadius > 0)
        if entry.appliedClip != targetClip {
            if let notch = entry.layer as? ConcavePillLayer {
                notch.setClip(targetClip)
            } else {
                entry.layer.masksToBounds = targetClip
            }
            entry.appliedClip = targetClip
        }
        return needsAnim
    }

    func update(node: UINode?, in bounds: CGRect, animated: Bool) {
        let boundsChanged = self.bounds != bounds
        self.bounds = bounds
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if boundsChanged || rootLayer.frame.size != bounds.size {
            rootLayer.frame = CGRect(origin: .zero, size: bounds.size)
        }
        guard let node else {
            if let oldRoot = rootEntry {
                unmountSubtree(oldRoot, parent: rootLayer, animated: false)
                rootEntry = nil
            }
            for (_, entry) in exitingEntries {
                entry.layer.removeFromSuperlayer()
            }
            exitingEntries.removeAll()
            activeEntries.removeAll()
            hoveredChain.removeAll()
            pressedEntry = nil
            draggedSlider = nil
            updateCursor(for: nil)
            CATransaction.commit()
            return
        }
        let layout = FlexLayout.layout(node: node, in: CGRect(origin: .zero, size: bounds.size), scale: scale)
        let rootKey = childKey(for: node, index: 0)
        let existingRoot = (rootEntry?.key == rootKey) ? rootEntry : nil
        if let oldRoot = rootEntry, existingRoot == nil {
            unmountSubtree(oldRoot, parent: rootLayer, animated: animated)
        }
        rootEntry = reconcile(
            node,
            key: rootKey,
            box: layout,
            parent: rootLayer,
            parentEntry: nil,
            parentOrigin: .zero,
            existing: existingRoot,
            animated: animated
        )
        CATransaction.commit()
    }

    func step(dt: CGFloat) -> Bool {
        guard !activeEntries.isEmpty || !exitingEntries.isEmpty else {
            return false
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }

        var writeIdx = 0
        for readIdx in 0..<activeEntries.count {
            let entry = activeEntries[readIdx]
            if stepEntry(entry, dt: dt, isExiting: false) {
                activeEntries[writeIdx] = entry
                writeIdx += 1
            } else {
                entry.isActive = false
            }
        }
        if writeIdx < activeEntries.count {
            activeEntries.removeSubrange(writeIdx..<activeEntries.count)
        }

        if !exitingEntries.isEmpty {
            var finishedKeys: [ExitKey] = []
            for (key, entry) in exitingEntries {
                if !stepEntry(entry, dt: dt, isExiting: true) {
                    finishedKeys.append(key)
                }
            }
            for key in finishedKeys {
                exitingEntries.removeValue(forKey: key)?.layer.removeFromSuperlayer()
            }
        }
        return !activeEntries.isEmpty || !exitingEntries.isEmpty
    }

    private func markActive(_ entry: Entry) {
        if !entry.isActive {
            entry.isActive = true
            activeEntries.append(entry)
        }
        onNeedAnimation?()
    }

    private func stepEntry(_ entry: Entry, dt: CGFloat, isExiting: Bool) -> Bool {
        if entry.delayRemaining > 0 {
            entry.delayRemaining = max(0, entry.delayRemaining - dt)
            return true
        }

        var active = false
        var transformChanged = false
        var opacityChanged = false

        if var spring = entry.opacitySpring {
            if spring.step(dt: dt) {
                active = true
                opacityChanged = true
            }
            entry.opacitySpring = (!isExiting && entry.node.animate == nil && spring.isSettled) ? nil : spring
        }
        if var s = entry.scaleSpring {
            if s.step(dt: dt) {
                active = true
                transformChanged = true
            }
            entry.scaleSpring = (!isExiting && entry.node.animate == nil && s.isSettled) ? nil : s
        }
        if var r = entry.rotationSpring {
            if r.step(dt: dt) {
                active = true
                transformChanged = true
            }
            entry.rotationSpring = (!isExiting && entry.node.animate == nil && r.isSettled) ? nil : r
        }
        if var ox = entry.offsetXSpring {
            if ox.step(dt: dt) {
                active = true
                transformChanged = true
            }
            entry.offsetXSpring = (!isExiting && entry.node.animate == nil && ox.isSettled) ? nil : ox
        }
        if var oy = entry.offsetYSpring {
            if oy.step(dt: dt) {
                active = true
                transformChanged = true
            }
            entry.offsetYSpring = (!isExiting && entry.node.animate == nil && oy.isSettled) ? nil : oy
        }
        if var bg = entry.backgroundSpring {
            if bg.step(dt: dt) {
                active = true
                let srgb = bg.srgb
                let cleared = srgb.a <= 0.001 && bg.isSettled
                let cg = cleared ? nil : srgb.cgColor
                if let notch = entry.layer as? ConcavePillLayer {
                    notch.setFillColor(cg)
                } else {
                    entry.layer.backgroundColor = cg
                }
                entry.appliedBg = cleared ? nil : srgb
            }
            entry.backgroundSpring = bg.isSettled ? nil : bg
        }
        if var bc = entry.borderColorSpring {
            if bc.step(dt: dt) {
                active = true
                let srgb = bc.srgb
                let cleared = srgb.a <= 0.001 && bc.isSettled
                let cg = cleared ? nil : srgb.cgColor
                if let notch = entry.layer as? ConcavePillLayer {
                    notch.setRimColor(cleared ? nil : srgb, spring: nil)
                } else {
                    entry.layer.borderColor = cg
                }
                entry.appliedBorderColor = cleared ? nil : srgb
            }
            entry.borderColorSpring = bc.isSettled ? nil : bc
        }
        if var strokeSpring = entry.strokeEndSpring, let shape = entry.layer as? CAShapeLayer {
            if strokeSpring.step(dt: dt) {
                active = true
                shape.strokeEnd = max(0, min(1, strokeSpring.value))
            }
            entry.strokeEndSpring = strokeSpring
        }

        let visibleNow = !isExiting && isEffectivelyVisible(entry)
        var loopOpacity: CGFloat = 1
        var loopScale: CGFloat = 1
        var loopRot: CGFloat = 0
        var loopOffsetY: CGFloat = 0
        if visibleNow, let mode = entry.node.animate?.lowercased(), entry.frame.intersects(bounds) {
            let duration = CGFloat(max(0.2, entry.node.animateDuration ?? defaultLoopDuration(mode)))
            entry.animPhase += dt
            let t = (entry.animPhase / duration).truncatingRemainder(dividingBy: 1.0)
            let wave = sin(t * 2.0 * .pi)
            switch mode {
            case "pulse":
                let p = 0.5 + 0.5 * wave
                loopOpacity = 0.45 + 0.55 * p
                loopScale = 0.94 + 0.06 * p
                active = true
                opacityChanged = true
                transformChanged = true
            case "breathe":
                let p = 0.5 + 0.5 * wave
                loopOpacity = 0.82 + 0.18 * p
                loopScale = 0.97 + 0.06 * p
                active = true
                opacityChanged = true
                transformChanged = true
            case "spin":
                loopRot = t * 360.0
                active = true
                transformChanged = true
            case "float":
                loopOffsetY = wave * 3.0
                active = true
                transformChanged = true
            case "wiggle":
                loopRot = wave * 6.0
                active = true
                transformChanged = true
            default:
                break
            }
        }

        if opacityChanged {
            let baseOpacity = entry.opacitySpring?.value ?? CGFloat(effectiveOpacity(for: entry))
            let op = Float(max(0, min(1, baseOpacity * loopOpacity)))
            applyOpacity(op, to: entry)
        }

        if transformChanged {
            let s = (entry.scaleSpring?.value ?? CGFloat(effectiveScale(for: entry))) * loopScale
            let r = (entry.rotationSpring?.value ?? CGFloat(effectiveRotation(for: entry))) + loopRot
            let ox = entry.offsetXSpring?.value ?? CGFloat(effectiveOffsetX(for: entry))
            let oy = (entry.offsetYSpring?.value ?? CGFloat(effectiveOffsetY(for: entry))) + loopOffsetY
            applyTransform(scale: s, rotationDeg: r, offsetX: ox, offsetY: oy, to: entry)
        }

        if !isExiting {
            let leafVisible = isEffectivelyVisible(entry) && entry.frame.intersects(bounds)
            switch entry.node.type {
            case .marquee:
                if let marquee = entry.layer as? MarqueeTextLayer, marquee.tick(dt: dt, active: leafVisible) {
                    active = true
                }
            case .slider:
                if let slider = entry.layer as? SliderLayer, slider.step(dt: dt) { active = true }
            case .button:
                if let button = entry.layer as? SymbolButtonLayer, button.step(dt: dt) { active = true }
                else if let button = entry.layer as? PresetPillLayer, button.step(dt: dt) { active = true }
            case .segmented:
                if let seg = entry.layer as? SegmentedLayer, seg.step(dt: dt) { active = true }
            case .equalizer:
                if let equalizer = entry.layer as? EqualizerLayer, equalizer.tick(dt: dt, visible: leafVisible) {
                    active = true
                }
            case .circle:
                if let circle = entry.layer as? ShapeCircleLayer, circle.step(dt: dt) { active = true }
            default:
                break
            }
        }
        return active
    }

    private func defaultLoopDuration(_ mode: String) -> Double {
        switch mode {
        case "pulse": return 1.8
        case "breathe": return 3.2
        case "spin": return 1.2
        case "float": return 2.8
        case "wiggle": return 0.9
        default: return 2.0
        }
    }

    func handleHover(at point: CGPoint?) {
        applyHoverChain(point.map(hoverChain) ?? [])
        if let point {
            updateSegmentedHover(at: point)
        }
    }

    private func updateSegmentedHover(at point: CGPoint) {
        for entry in hoveredChain {
            if let seg = entry.layer as? SegmentedLayer,
               seg.updateHover(at: localPoint(of: point, in: entry)) {
                markActive(entry)
            }
        }
    }

    private func applyHoverChain(_ nextChain: [Entry]) {
        let oldChain = hoveredChain
        let changed = oldChain.count != nextChain.count
            || zip(oldChain, nextChain).contains(where: { $0 !== $1 })
        guard changed else { return }

        var exited: [Entry] = []
        for entry in oldChain where !nextChain.contains(where: { $0 === entry }) {
            exited.append(entry)
        }
        var entered: [Entry] = []
        for entry in nextChain where !oldChain.contains(where: { $0 === entry }) {
            entered.append(entry)
        }

        hoveredChain = nextChain

        for entry in exited.reversed() {
            fire(entry.node.onHoverEnd)
            setHoverState(entry, hovered: false)
            updateInteractiveSprings(for: entry)
        }
        for entry in entered {
            fire(entry.node.onHoverStart)
            setHoverState(entry, hovered: true)
            updateInteractiveSprings(for: entry)
        }
        updateCursor(for: nextChain.last)
    }

    func evaluatePointer(at point: CGPoint, margin: CGFloat = 0, computeBounds: Bool = false) -> (hit: Bool, contentBounds: CGRect) {
        guard let rootEntry else {
            if !isDragging && !hoveredChain.isEmpty { applyHoverChain([]) }
            return (false, .null)
        }
        var hitFound = false
        var hoverFound = false
        var nextChain: [Entry] = []
        nextChain.reserveCapacity(8)
        var boundsAcc = CGRect.null
        walkPointer(
            rootEntry,
            parentOrigin: .zero,
            point: point,
            margin: margin,
            wantHit: true,
            wantHover: true,
            wantBounds: computeBounds,
            hitFound: &hitFound,
            hoverFound: &hoverFound,
            hoverOut: &nextChain,
            boundsAcc: &boundsAcc
        )
        if !isDragging {
            if hitFound {
                applyHoverChain(nextChain)
                updateSegmentedHover(at: point)
            } else if !hoveredChain.isEmpty {
                applyHoverChain([])
            }
        }
        return (hitFound, boundsAcc)
    }

    func visibleContentBounds() -> CGRect {
        guard let rootEntry else { return .null }
        return collectVisibleBounds(rootEntry, parentOrigin: .zero)
    }

    private func resolvedCursor(for entry: Entry) -> String? {
        var cur: Entry? = entry
        while let e = cur {
            if let cursor = e.node.cursor { return cursor }
            cur = e.parent
        }
        return nil
    }

    private func updateCursor(for entry: Entry?) {
        let interactive: Bool
        if let entry {
            switch resolvedCursor(for: entry) {
            case "default":
                interactive = false
            case "pointer":
                interactive = true
            default:
                interactive = entry.node.onClick != nil
                    || entry.node.onChange != nil
                    || entry.node.onCommit != nil
                    || entry.node.type == .button
                    || entry.node.type == .segmented
                    || entry.node.type == .slider
            }
        } else {
            interactive = false
        }
        if interactive && !showingPointerCursor {
            NSCursor.pointingHand.push()
            showingPointerCursor = true
        } else if !interactive && showingPointerCursor {
            NSCursor.pop()
            showingPointerCursor = false
        }
    }

    func handleMouseDown(at point: CGPoint) -> Bool {
        guard let entry = clickHit(point) else { return false }
        pressedEntry = entry
        if let slider = entry.layer as? SliderLayer {
            draggedSlider = entry
            slider.isDragging = true
            updateSlider(slider, entry: entry, point: point, commit: false)
            markActive(entry)
        }
        if let btn = entry.layer as? SymbolButtonLayer {
            btn.isPressed = true
            markActive(entry)
        }
        if let pill = entry.layer as? PresetPillLayer {
            pill.isPressed = true
            markActive(entry)
        }
        if let seg = entry.layer as? SegmentedLayer {
            if seg.handleMouseDown(at: localPoint(of: point, in: entry)) {
                markActive(entry)
            }
        }
        updateInteractiveSprings(for: entry)
        return true
    }

    func handleRightMouseDown(at point: CGPoint) -> Bool {
        guard let rootEntry,
              let entry = hitTest(rootEntry, at: point, where: { $0.node.onRightClick != nil }) else {
            return false
        }
        fire(entry.node.onRightClick)
        return true
    }

    func handleScroll(at point: CGPoint, deltaY: CGFloat) -> Bool {
        guard let rootEntry,
              let entry = hitTest(rootEntry, at: point, where: { $0.node.onScroll != nil }),
              let handler = entry.node.onScroll else {
            return false
        }
        onEvent?(handler, Double(deltaY))
        return true
    }

    func handleMouseDragged(at point: CGPoint) {
        guard let entry = draggedSlider, let slider = entry.layer as? SliderLayer else { return }
        updateSlider(slider, entry: entry, point: point, commit: false)
    }

    func handleMouseUp(at point: CGPoint) -> Bool {
        guard let entry = pressedEntry else { return false }
        pressedEntry = nil
        if let slider = entry.layer as? SliderLayer {
            updateSlider(slider, entry: entry, point: point, commit: true)
            slider.isDragging = false
            draggedSlider = nil
            markActive(entry)
        } else if let seg = entry.layer as? SegmentedLayer {
            let res = seg.handleMouseUp(at: localPoint(of: point, in: entry))
            if res.animated { markActive(entry) }
            if let idx = res.selected, let handler = entry.node.onChange {
                onEvent?(handler, Double(idx))
            }
        } else if clickHit(point) === entry {
            fire(clickHandler(for: entry))
        }
        if let btn = entry.layer as? SymbolButtonLayer {
            btn.isPressed = false
            markActive(entry)
        }
        if let pill = entry.layer as? PresetPillLayer {
            pill.isPressed = false
            markActive(entry)
        }
        updateInteractiveSprings(for: entry)
        return true
    }

    private func clickHandler(for entry: Entry) -> String? {
        entry.node.onClick ?? entry.parent.flatMap(clickHandler)
    }

    private func activePatch(for entry: Entry) -> VisualPatch? {
        let isHovered = hoveredChain.contains(where: { $0 === entry })
        let h = isHovered ? entry.node.hover : nil
        let p = entry === pressedEntry ? entry.node.press : nil
        if h == nil && p == nil { return nil }
        return VisualPatch(
            opacity: p?.opacity ?? h?.opacity,
            scale: p?.scale ?? h?.scale,
            rotation: p?.rotation ?? h?.rotation,
            offsetX: p?.offsetX ?? h?.offsetX,
            offsetY: p?.offsetY ?? h?.offsetY,
            background: p?.background ?? h?.background,
            borderColor: p?.borderColor ?? h?.borderColor,
            radius: p?.radius ?? h?.radius
        )
    }

    private func effectiveOpacity(for entry: Entry) -> Double {
        activePatch(for: entry)?.opacity ?? entry.node.opacity ?? 1
    }

    private func effectiveScale(for entry: Entry) -> Double {
        activePatch(for: entry)?.scale ?? entry.node.scale ?? 1
    }

    private func effectiveRotation(for entry: Entry) -> Double {
        activePatch(for: entry)?.rotation ?? entry.node.rotation ?? 0
    }

    private func effectiveOffsetX(for entry: Entry) -> Double {
        activePatch(for: entry)?.offsetX ?? 0
    }

    private func effectiveOffsetY(for entry: Entry) -> Double {
        activePatch(for: entry)?.offsetY ?? 0
    }

    private func effectiveBackground(for entry: Entry) -> String? {
        activePatch(for: entry)?.background ?? entry.node.background
    }

    private func effectiveBorderColor(for entry: Entry) -> String? {
        activePatch(for: entry)?.borderColor ?? entry.node.borderColor
    }

    private func effectiveRadius(for entry: Entry) -> Double {
        activePatch(for: entry)?.radius ?? entry.node.radius ?? 0
    }

    private func updateInteractiveSprings(for entry: Entry) {
        let hover = entry.node.hover
        let press = entry.node.press
        let hasActiveSpring = entry.opacitySpring != nil
            || entry.scaleSpring != nil
            || entry.rotationSpring != nil
            || entry.offsetXSpring != nil
            || entry.offsetYSpring != nil
            || entry.backgroundSpring != nil
            || entry.borderColorSpring != nil
        guard hover != nil || press != nil || hasActiveSpring else { return }
        let config = SpringConfig.resolve(entry.node.spring) ?? .snappy
        var needsAnim = false

        let useCPU = usesCPUSpring(entry)
        if useCPU {
            let pxConfig = config.pixel
            if hover?.opacity != nil || press?.opacity != nil || entry.opacitySpring != nil {
                let target = CGFloat(effectiveOpacity(for: entry))
                if entry.opacitySpring == nil { entry.opacitySpring = SpringValue(CGFloat(entry.layer.opacity), config: config) }
                entry.opacitySpring?.set(target, config: config)
                if entry.opacitySpring?.isSettled == false { needsAnim = true }
            }
            if hover?.scale != nil || press?.scale != nil || entry.scaleSpring != nil {
                let target = CGFloat(effectiveScale(for: entry))
                if entry.scaleSpring == nil { entry.scaleSpring = SpringValue(CGFloat(entry.node.scale ?? 1), config: config) }
                entry.scaleSpring?.set(target, config: config)
                if entry.scaleSpring?.isSettled == false { needsAnim = true }
            }
            if hover?.rotation != nil || press?.rotation != nil || entry.rotationSpring != nil {
                let target = CGFloat(effectiveRotation(for: entry))
                if entry.rotationSpring == nil { entry.rotationSpring = SpringValue(CGFloat(entry.node.rotation ?? 0), config: pxConfig) }
                entry.rotationSpring?.set(target, config: pxConfig)
                if entry.rotationSpring?.isSettled == false { needsAnim = true }
            }
            if hover?.offsetX != nil || press?.offsetX != nil || entry.offsetXSpring != nil {
                let target = CGFloat(effectiveOffsetX(for: entry))
                if entry.offsetXSpring == nil { entry.offsetXSpring = SpringValue(0, config: pxConfig) }
                entry.offsetXSpring?.set(target, config: pxConfig)
                if entry.offsetXSpring?.isSettled == false { needsAnim = true }
            }
            if hover?.offsetY != nil || press?.offsetY != nil || entry.offsetYSpring != nil {
                let target = CGFloat(effectiveOffsetY(for: entry))
                if entry.offsetYSpring == nil { entry.offsetYSpring = SpringValue(0, config: pxConfig) }
                entry.offsetYSpring?.set(target, config: pxConfig)
                if entry.offsetYSpring?.isSettled == false { needsAnim = true }
            }
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if !useCPU {
            if hover?.opacity != nil || press?.opacity != nil {
                applyOpacity(Float(effectiveOpacity(for: entry)), to: entry, spring: config)
            }
            if hover?.scale != nil || press?.scale != nil
                || hover?.rotation != nil || press?.rotation != nil
                || hover?.offsetX != nil || press?.offsetX != nil
                || hover?.offsetY != nil || press?.offsetY != nil {
                applyTransform(
                    scale: CGFloat(effectiveScale(for: entry)),
                    rotationDeg: CGFloat(effectiveRotation(for: entry)),
                    offsetX: CGFloat(effectiveOffsetX(for: entry)),
                    offsetY: CGFloat(effectiveOffsetY(for: entry)),
                    to: entry,
                    spring: config
                )
            }
        }
        if hover?.radius != nil || press?.radius != nil {
            let targetRadius = CGFloat(effectiveRadius(for: entry))
            if entry.appliedRadius != targetRadius {
                let presRad = entry.layer.presentation()?.cornerRadius ?? entry.layer.cornerRadius
                entry.appliedRadius = targetRadius
                if let notch = entry.layer as? ConcavePillLayer, !entry.appliedLocalFrame.isNull {
                    notch.setGeometry(rect: entry.appliedLocalFrame, bottomRadius: targetRadius, earRadius: max(0, entry.appliedEarRadius), spring: config)
                } else {
                    entry.layer.cornerRadius = targetRadius
                    if abs(presRad - targetRadius) > 0.01 {
                        entry.layer.add(config.makeAnimation(keyPath: "cornerRadius", from: presRad, to: targetRadius), forKey: "cornerRadius")
                    }
                    if entry.appliedShadowOpacity > 0.005 {
                        updateGenericShadowPath(for: entry, spring: config)
                    }
                }
            }
        }
        if isVisualContainer(entry.node), entry.node.gradient == nil {
            if hover?.background != nil || press?.background != nil || entry.backgroundSpring != nil {
                let targetColor = effectiveBackground(for: entry).map { IslandPalette.parseSRGB($0) } ?? IslandPalette.clearSRGB
                if entry.backgroundSpring == nil {
                    entry.backgroundSpring = SpringColor(entry.appliedBg ?? IslandPalette.clearSRGB, config: config)
                }
                entry.backgroundSpring?.set(targetColor, config: config)
                if entry.backgroundSpring?.isSettled == false { needsAnim = true }
            }
            if hover?.borderColor != nil || press?.borderColor != nil || entry.borderColorSpring != nil {
                let targetColor = effectiveBorderColor(for: entry).map { IslandPalette.parseSRGB($0) } ?? IslandPalette.clearSRGB
                if let notch = entry.layer as? ConcavePillLayer {
                    notch.setRimColor(targetColor.a > 0.001 ? targetColor : nil, spring: config)
                    entry.appliedBorderColor = targetColor.a > 0.001 ? targetColor : nil
                } else {
                    if entry.borderColorSpring == nil {
                        entry.borderColorSpring = SpringColor(entry.appliedBorderColor ?? IslandPalette.clearSRGB, config: config)
                    }
                    entry.borderColorSpring?.set(targetColor, config: config)
                    if entry.borderColorSpring?.isSettled == false { needsAnim = true }
                }
            }
        }
        CATransaction.commit()
        if needsAnim {
            markActive(entry)
        }
    }

    private func beginExit(_ entry: Entry, patch: VisualPatch) {
        let config = SpringConfig.resolve(entry.node.spring) ?? .close
        let pxConfig = config.pixel
        entry.delayRemaining = 0

        if let op = patch.opacity {
            if entry.opacitySpring == nil { entry.opacitySpring = SpringValue(CGFloat(entry.layer.opacity), config: config) }
            entry.opacitySpring?.set(CGFloat(op), config: config)
        }
        if let sc = patch.scale {
            if entry.scaleSpring == nil { entry.scaleSpring = SpringValue(CGFloat(entry.node.scale ?? 1), config: config) }
            entry.scaleSpring?.set(CGFloat(sc), config: config)
        }
        if let rot = patch.rotation {
            if entry.rotationSpring == nil { entry.rotationSpring = SpringValue(CGFloat(entry.node.rotation ?? 0), config: pxConfig) }
            entry.rotationSpring?.set(CGFloat(rot), config: pxConfig)
        }
        if let ox = patch.offsetX {
            if entry.offsetXSpring == nil { entry.offsetXSpring = SpringValue(0, config: pxConfig) }
            entry.offsetXSpring?.set(CGFloat(ox), config: pxConfig)
        }
        if let oy = patch.offsetY {
            if entry.offsetYSpring == nil { entry.offsetYSpring = SpringValue(0, config: pxConfig) }
            entry.offsetYSpring?.set(CGFloat(oy), config: pxConfig)
        }
    }

    private func isVisualContainer(_ node: UINode) -> Bool {
        node.type != .button && node.type != .segmented && node.type != .circle && node.type != .path && node.type != .line
    }

    @inline(__always)
    private func childKey(for node: UINode, index: Int) -> String {
        if let k = node.key { return "k:\(k)" }
        if let id = node.id { return "i:\(id)" }
        return "n:\(index):\(node.type.rawValue)"
    }

    private func clearReferences(in entry: Entry) {
        if let idx = hoveredChain.firstIndex(where: { $0 === entry }) {
            hoveredChain.remove(at: idx)
            updateCursor(for: hoveredChain.last)
        }
        if pressedEntry === entry { pressedEntry = nil }
        if draggedSlider === entry { draggedSlider = nil }
        if entry.isActive {
            entry.isActive = false
            activeEntries.removeAll(where: { $0 === entry })
        }
        for child in entry.children {
            clearReferences(in: child)
        }
    }

    private func unmountSubtree(_ entry: Entry, parent: CALayer, animated: Bool) {
        clearReferences(in: entry)
        if animated, let exitPatch = entry.node.exit?.resolved {
            beginExit(entry, patch: exitPatch)
            let exitKey = ExitKey(parentId: ObjectIdentifier(parent), key: entry.key)
            exitingEntries[exitKey] = entry
            onNeedAnimation?()
        } else {
            entry.layer.removeFromSuperlayer()
        }
    }

    private func isEffectivelyVisible(_ entry: Entry) -> Bool {
        var cur: Entry? = entry
        while let e = cur {
            if e.appliedHidden || (e.appliedOpacity >= 0 && e.appliedOpacity < 0.005) {
                return false
            }
            cur = e.parent
        }
        return true
    }

    private func applyOpacity(_ op: Float, to entry: Entry, spring: SpringConfig? = nil) {
        let clamped = max(0, min(1, op))
        let wasVisible = entry.appliedOpacity >= 0.005 && !entry.appliedHidden
        let nowVisible = clamped >= 0.005

        if let spring {
            guard entry.appliedOpacity < 0 || abs(entry.appliedOpacity - clamped) > 0.001 else { return }
            let fromOp = entry.layer.presentation()?.opacity ?? (entry.appliedOpacity >= 0 ? entry.appliedOpacity : entry.layer.opacity)
            if entry.appliedHidden {
                entry.layer.isHidden = false
                entry.appliedHidden = false
            }
            entry.layer.opacity = clamped
            entry.appliedOpacity = clamped
            if abs(fromOp - clamped) > 0.001 {
                entry.layer.add(spring.makeAnimation(keyPath: "opacity", from: fromOp, to: clamped), forKey: "opacity")
            }
            if wasVisible != nowVisible {
                syncDynamicDescendants(entry, visible: nowVisible && isEffectivelyVisible(entry))
            }
            return
        }

        entry.layer.removeAnimation(forKey: "opacity")
        if clamped != entry.appliedOpacity {
            entry.layer.opacity = clamped
            entry.appliedOpacity = clamped
        }
        let hidden = !nowVisible
        if hidden != entry.appliedHidden {
            entry.layer.isHidden = hidden
            entry.appliedHidden = hidden
        }
        if wasVisible != nowVisible {
            syncDynamicDescendants(entry, visible: nowVisible && isEffectivelyVisible(entry))
        }
    }

    private func syncDynamicDescendants(_ entry: Entry, visible: Bool) {
        switch entry.node.type {
        case .equalizer:
            if let eq = entry.layer as? EqualizerLayer {
                _ = eq.tick(dt: 0, visible: visible)
            }
        case .marquee:
            if let marquee = entry.layer as? MarqueeTextLayer {
                if visible {
                    markActive(entry)
                } else {
                    _ = marquee.tick(dt: 0, active: false)
                }
            }
        default:
            if visible && entry.node.animate != nil {
                markActive(entry)
            }
        }
        for child in entry.children {
            if child.appliedHidden || (child.appliedOpacity >= 0 && child.appliedOpacity < 0.005) { continue }
            syncDynamicDescendants(child, visible: visible)
        }
    }

    @discardableResult
    private func reconcile(
        _ node: UINode,
        key: String,
        box: LayoutBox,
        parent: CALayer,
        parentEntry: Entry?,
        parentOrigin: CGPoint,
        existing: Entry?,
        animated: Bool
    ) -> Entry {
        let local = box.frame.offsetBy(dx: -parentOrigin.x, dy: -parentOrigin.y)

        if let current = existing,
           current.node === node,
           current.configuredScale == scale,
           current.frame == box.frame,
           current.localFrame == local {
            current.parent = parentEntry
            return current
        }

        let entry: Entry
        let isNew: Bool
        let previousNode: UINode?
        let exitKey = ExitKey(parentId: ObjectIdentifier(parent), key: key)
        if let current = existing, layerMatches(current.layer, node: node) {
            entry = current
            isNew = false
            previousNode = current.node
            entry.node = node
            entry.refreshFlags()
        } else if let reclaimed = exitingEntries.removeValue(forKey: exitKey), layerMatches(reclaimed.layer, node: node) {
            entry = reclaimed
            isNew = false
            previousNode = reclaimed.node
            entry.node = node
            entry.refreshFlags()
        } else {
            if let existing {
                unmountSubtree(existing, parent: parent, animated: false)
            }
            entry = Entry(key: key, layer: makeLayer(node), node: node)
            isNew = true
            previousNode = nil
        }

        entry.parent = parentEntry
        if entry.layer.superlayer !== parent {
            parent.addSublayer(entry.layer)
        }
        entry.frame = box.frame
        entry.localFrame = local
        if let notch = entry.layer as? ConcavePillLayer {
            notch.setScale(scale)
            let canvasSize = parent.bounds.width > 0 && parent.bounds.height > 0 ? parent.bounds.size : bounds.size
            notch.setCanvasSize(canvasSize)
        }

        let targetOpacity = CGFloat(effectiveOpacity(for: entry))
        let targetScale = CGFloat(effectiveScale(for: entry))
        let targetRotation = CGFloat(effectiveRotation(for: entry))
        let targetOX = CGFloat(effectiveOffsetX(for: entry))
        let targetOY = CGFloat(effectiveOffsetY(for: entry))
        let targetRadius = CGFloat(effectiveRadius(for: entry))

        let enterPatch = isNew ? node.enter?.resolved : nil
        let explicitSpring = SpringConfig.resolve(node.spring)
        let effectiveSpring = explicitSpring ?? (enterPatch != nil ? .open : nil)
        var needsAnim = false

        if animated, let config = effectiveSpring {
            let pxConfig = config.pixel
            if isNew, let enterPatch {
                let startOpacity = CGFloat(enterPatch.opacity ?? Double(targetOpacity))
                let startScale = CGFloat(enterPatch.scale ?? Double(targetScale))
                let startRot = CGFloat(enterPatch.rotation ?? Double(targetRotation))
                let startOX = CGFloat(enterPatch.offsetX ?? 0)
                let startOY = CGFloat(enterPatch.offsetY ?? 0)

                entry.opacitySpring = SpringValue(startOpacity, config: config)
                entry.scaleSpring = SpringValue(startScale, config: config)
                entry.rotationSpring = SpringValue(startRot, config: pxConfig)
                entry.offsetXSpring = SpringValue(startOX, config: pxConfig)
                entry.offsetYSpring = SpringValue(startOY, config: pxConfig)
                applyOpacity(Float(max(0, min(1, startOpacity))), to: entry)
                applyGeometry(local, to: entry, targetRadius: targetRadius, spring: nil)
                applyTransform(scale: startScale, rotationDeg: startRot, offsetX: startOX, offsetY: startOY, to: entry)
                if let delay = node.delay, delay > 0 {
                    entry.delayRemaining = CGFloat(delay)
                }
                needsAnim = true
            }

            let geoSpring = (!isNew && explicitSpring != nil) ? explicitSpring : nil
            if entry.appliedLocalFrame != local
                || (entry.layer is ConcavePillLayer && (entry.appliedRadius != targetRadius || entry.appliedEarRadius != CGFloat(node.earRadius ?? 0))) {
                applyGeometry(local, to: entry, targetRadius: targetRadius, spring: geoSpring)
            }

            let opacityConfig = (config == .open || config == .close) ? SpringConfig.snappy : config
            if usesCPUSpring(entry) {
                let targetOpFloat = Float(targetOpacity)
                if entry.opacitySpring != nil {
                    entry.opacitySpring?.set(targetOpacity, config: opacityConfig)
                    if entry.opacitySpring?.isSettled == false { needsAnim = true }
                } else if !isNew && entry.appliedOpacity >= 0 && abs(entry.appliedOpacity - targetOpFloat) > 0.001 {
                    entry.opacitySpring = SpringValue(CGFloat(entry.appliedOpacity), config: opacityConfig)
                    entry.opacitySpring?.set(targetOpacity, config: opacityConfig)
                    needsAnim = true
                } else if entry.appliedOpacity != targetOpFloat {
                    applyOpacity(targetOpFloat, to: entry)
                }

                if entry.scaleSpring != nil || enterPatch?.scale != nil || (!isNew && node.scale != previousNode?.scale) {
                    if entry.scaleSpring == nil { entry.scaleSpring = SpringValue(CGFloat(previousNode?.scale ?? 1), config: config) }
                    entry.scaleSpring?.set(targetScale, config: config)
                    if entry.scaleSpring?.isSettled == false { needsAnim = true }
                }
                if entry.rotationSpring != nil || enterPatch?.rotation != nil || (!isNew && node.rotation != previousNode?.rotation) {
                    if entry.rotationSpring == nil { entry.rotationSpring = SpringValue(CGFloat(previousNode?.rotation ?? 0), config: pxConfig) }
                    entry.rotationSpring?.set(targetRotation, config: pxConfig)
                    if entry.rotationSpring?.isSettled == false { needsAnim = true }
                }
                if entry.offsetXSpring != nil || targetOX != 0 {
                    if entry.offsetXSpring == nil { entry.offsetXSpring = SpringValue(targetOX, config: pxConfig) }
                    entry.offsetXSpring?.set(targetOX, config: pxConfig)
                    if entry.offsetXSpring?.isSettled == false { needsAnim = true }
                }
                if entry.offsetYSpring != nil || targetOY != 0 {
                    if entry.offsetYSpring == nil { entry.offsetYSpring = SpringValue(targetOY, config: pxConfig) }
                    entry.offsetYSpring?.set(targetOY, config: pxConfig)
                    if entry.offsetYSpring?.isSettled == false { needsAnim = true }
                }
                if isNew && enterPatch == nil && (targetScale != 1 || targetRotation != 0 || targetOX != 0 || targetOY != 0) {
                    applyTransform(scale: targetScale, rotationDeg: targetRotation, offsetX: targetOX, offsetY: targetOY, to: entry)
                }
            } else {
                applyOpacity(Float(targetOpacity), to: entry, spring: isNew ? nil : opacityConfig)
                applyTransform(scale: targetScale, rotationDeg: targetRotation, offsetX: targetOX, offsetY: targetOY, to: entry, spring: isNew ? nil : config)
            }
        } else {
            entry.opacitySpring = nil
            entry.scaleSpring = nil
            entry.rotationSpring = nil
            entry.offsetXSpring = nil
            entry.offsetYSpring = nil
            if entry.appliedLocalFrame != local
                || (entry.layer is ConcavePillLayer && (entry.appliedRadius != targetRadius || entry.appliedEarRadius != CGFloat(node.earRadius ?? 0))) {
                applyGeometry(local, to: entry, targetRadius: targetRadius, spring: nil)
            }
            applyOpacity(Float(targetOpacity), to: entry)
            applyTransform(scale: targetScale, rotationDeg: targetRotation, offsetX: targetOX, offsetY: targetOY, to: entry)
        }

        if applyContainerVisuals(entry: entry, node: node, targetRadius: targetRadius, explicitSpring: explicitSpring, animated: animated, isNew: isNew) {
            needsAnim = true
        }

        let ownChanged = isNew || entry.configuredScale != scale || previousNode.map { !$0.ownPropsEqual(node) } ?? true
        if ownChanged {
            applyShadow(to: entry, node: node, explicitSpring: explicitSpring, animated: animated, isNew: isNew)
        }
        if ownChanged || node.type == .slider {
            configure(entry, node: node, geometrySpring: (animated && !isNew) ? explicitSpring : nil, snapValue: isNew || !animated)
            entry.configuredScale = scale
        }

        if needsAnim || (isEffectivelyVisible(entry) && (node.animate != nil || node.type == .marquee)) {
            markActive(entry)
        }

        let isNotchContainer = entry.layer is ConcavePillLayer
        let childParent = (entry.layer as? ConcavePillLayer)?.contentLayer ?? entry.layer
        let childParentOrigin = isNotchContainer ? parentOrigin : box.frame.origin
        let childNodes = node.children
        let childCount = childNodes?.count ?? 0
        if childCount == 0 {
            if !entry.children.isEmpty {
                for oldChild in entry.children {
                    unmountSubtree(oldChild, parent: childParent, animated: animated)
                }
                entry.children.removeAll(keepingCapacity: true)
                entry.childMap.removeAll(keepingCapacity: true)
            }
        } else {
            let nodes = childNodes!
            var fastPath = entry.children.count == childCount
            if fastPath {
                for index in 0..<childCount {
                    let child = nodes[index]
                    let oldChild = entry.children[index]
                    if oldChild.node === child { continue }
                    let expectedKey = childKey(for: child, index: index)
                    if oldChild.key != expectedKey {
                        fastPath = false
                        break
                    }
                }
            }

            if fastPath {
                for index in 0..<childCount {
                    let child = nodes[index]
                    let oldChild = entry.children[index]
                    let childBox = box.children[index]
                    if oldChild.node === child
                        && oldChild.configuredScale == scale
                        && oldChild.frame == childBox.frame
                        && oldChild.localFrame == childBox.frame.offsetBy(dx: -childParentOrigin.x, dy: -childParentOrigin.y) {
                        oldChild.parent = entry
                        continue
                    }
                    let updated = reconcile(
                        child,
                        key: oldChild.key,
                        box: childBox,
                        parent: childParent,
                        parentEntry: entry,
                        parentOrigin: childParentOrigin,
                        existing: oldChild,
                        animated: animated
                    )
                    if updated !== oldChild {
                        entry.children[index] = updated
                        entry.childMap[oldChild.key] = updated
                    }
                }
            } else {
                var nextChildren: [Entry] = []
                nextChildren.reserveCapacity(childCount)
                var nextMap: [String: Entry] = [:]
                nextMap.reserveCapacity(childCount)
                for index in 0..<childCount {
                    let child = nodes[index]
                    let cKey = childKey(for: child, index: index)
                    let existingChild = entry.childMap[cKey]
                    let childEntry = reconcile(
                        child,
                        key: cKey,
                        box: box.children[index],
                        parent: childParent,
                        parentEntry: entry,
                        parentOrigin: childParentOrigin,
                        existing: existingChild,
                        animated: animated
                    )
                    nextChildren.append(childEntry)
                    nextMap[cKey] = childEntry
                }
                if entry.childMap.count > 0 {
                    for (oldKey, oldChild) in entry.childMap where nextMap[oldKey] == nil {
                        unmountSubtree(oldChild, parent: childParent, animated: animated)
                    }
                }
                entry.children = nextChildren
                entry.childMap = nextMap
            }
        }

        return entry
    }

    private func applyGeometry(_ rect: CGRect, to entry: Entry, targetRadius: CGFloat? = nil, spring: SpringConfig? = nil) {
        let hadFrame = !entry.appliedLocalFrame.isNull
        let animSpring = hadFrame ? spring : nil
        entry.appliedLocalFrame = rect
        switch entry.node.type {
        case .button:
            if let button = entry.layer as? SymbolButtonLayer {
                let d = min(rect.width, rect.height)
                button.setCenter(CGPoint(x: rect.midX, y: rect.midY), diameter: max(1, d), spring: animSpring)
            } else if let pill = entry.layer as? PresetPillLayer {
                pill.setRect(rect, cornerRadius: entry.node.radius.map { CGFloat($0) }, spring: animSpring)
            }
        case .marquee:
            if let marquee = entry.layer as? MarqueeTextLayer {
                marquee.setLayout(position: rect.origin, unscaledSize: rect.size, scale: 1, spring: animSpring)
            }
        case .segmented:
            if let seg = entry.layer as? SegmentedLayer {
                seg.setRect(rect, spring: animSpring)
            }
        case .slider:
            if let slider = entry.layer as? SliderLayer {
                slider.setRect(rect, spring: animSpring)
            }
        case .circle:
            if let circle = entry.layer as? ShapeCircleLayer {
                circle.frame = rect
                circle.layoutPaths()
            }
        case .path, .line:
            if let shape = entry.layer as? CAShapeLayer {
                shape.bounds = CGRect(origin: .zero, size: rect.size)
                shape.position = CGPoint(x: rect.midX, y: rect.midY)
                updateShapePath(shape, node: entry.node)
            }
        default:
            if let notch = entry.layer as? ConcavePillLayer {
                let rad = max(0, targetRadius ?? (entry.appliedRadius >= 0 ? entry.appliedRadius : CGFloat(entry.node.radius ?? 0)))
                let ear = max(0, CGFloat(entry.node.earRadius ?? 0))
                entry.appliedRadius = rad
                entry.appliedEarRadius = ear
                notch.setGeometry(rect: rect, bottomRadius: rad, earRadius: ear, spring: animSpring)
            } else {
                let newBounds = CGRect(origin: .zero, size: rect.size)
                let newPos = CGPoint(x: rect.midX, y: rect.midY)
                let boundsChanged = entry.layer.bounds != newBounds
                let posChanged = entry.layer.position != newPos
                let presBounds = animSpring != nil && boundsChanged ? (entry.layer.presentation()?.bounds ?? entry.layer.bounds) : entry.layer.bounds
                let presPos = animSpring != nil && posChanged ? (entry.layer.presentation()?.position ?? entry.layer.position) : entry.layer.position
                entry.layer.bounds = newBounds
                entry.layer.position = newPos
                if let spring = animSpring {
                    if boundsChanged {
                        entry.layer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: presBounds), to: NSValue(rect: newBounds)), forKey: "bounds")
                    }
                    if posChanged {
                        entry.layer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: presPos), to: NSValue(point: newPos)), forKey: "position")
                    }
                } else {
                    entry.layer.removeAnimation(forKey: "bounds")
                    entry.layer.removeAnimation(forKey: "position")
                }
                if entry.appliedShadowOpacity > 0.005 {
                    updateGenericShadowPath(for: entry, spring: animSpring)
                }
            }
        }
    }

    private func applyTransform(scale s: CGFloat, rotationDeg: CGFloat, offsetX: CGFloat, offsetY: CGFloat, to entry: Entry, spring: SpringConfig? = nil) {
        if entry.layer is PresetPillLayer || entry.layer is MarqueeTextLayer { return }
        var target = CATransform3DIdentity
        if offsetX != 0 || offsetY != 0 {
            target = CATransform3DTranslate(target, offsetX, offsetY, 0)
        }
        if s != 1 {
            target = CATransform3DScale(target, s, s, 1)
        }
        if rotationDeg != 0 {
            target = CATransform3DRotate(target, rotationDeg * .pi / 180, 0, 0, 1)
        }
        if CATransform3DEqualToTransform(target, entry.appliedTransform) {
            if spring == nil {
                entry.layer.removeAnimation(forKey: "transform")
            }
            return
        }
        let from = spring != nil ? (entry.layer.presentation()?.transform ?? entry.appliedTransform) : entry.appliedTransform
        entry.layer.transform = target
        entry.appliedTransform = target
        if let spring {
            entry.layer.add(
                spring.makeAnimation(keyPath: "transform", from: NSValue(caTransform3D: from), to: NSValue(caTransform3D: target)),
                forKey: "transform"
            )
        } else {
            entry.layer.removeAnimation(forKey: "transform")
        }
    }

    private func makeLayer(_ node: UINode) -> CALayer {
        switch node.type {
        case .text: return CrispTextLayer()
        case .marquee: return MarqueeTextLayer()
        case .icon:
            let l = CALayer()
            l.contentsGravity = .center
            return l
        case .button:
            return (node.label?.isEmpty == false) ? PresetPillLayer() : SymbolButtonLayer()
        case .segmented: return SegmentedLayer()
        case .slider: return SliderLayer()
        case .equalizer: return EqualizerLayer()
        case .circle: return ShapeCircleLayer()
        case .path, .line: return CAShapeLayer()
        default:
            if node.earRadius != nil {
                return ConcavePillLayer()
            }
            if node.gradient != nil {
                return CAGradientLayer()
            }
            return CALayer()
        }
    }

    private func layerMatches(_ layer: CALayer, node: UINode) -> Bool {
        switch node.type {
        case .text: return layer is CrispTextLayer
        case .marquee: return layer is MarqueeTextLayer
        case .button:
            return (node.label?.isEmpty == false) ? layer is PresetPillLayer : layer is SymbolButtonLayer
        case .segmented: return layer is SegmentedLayer
        case .slider: return layer is SliderLayer
        case .equalizer: return layer is EqualizerLayer
        case .circle: return layer is ShapeCircleLayer
        case .path, .line: return layer is CAShapeLayer
        default:
            if node.earRadius != nil { return layer is ConcavePillLayer }
            if node.gradient != nil { return layer is CAGradientLayer }
            return type(of: layer) == CALayer.self
        }
    }

    private func configure(_ entry: Entry, node: UINode, geometrySpring: SpringConfig? = nil, snapValue: Bool = false) {
        switch node.type {
        case .text, .marquee:
            let color = IslandPalette.parseColor(node.color ?? node.tint)
            let letterSpacing = CGFloat(node.letterSpacing ?? 0)
            let font = IslandFont.make(
                size: CGFloat(node.size ?? 12),
                weight: IslandFont.weight(node.weight),
                tabular: node.tabular ?? false,
                monospace: node.monospace ?? false,
                family: node.font
            )
            if node.type == .text {
                (entry.layer as? CrispTextLayer)?.configure(
                    text: node.text ?? "",
                    font: font,
                    color: color,
                    alignment: alignment(node.textAlign),
                    maxLines: node.maxLines ?? 1,
                    letterSpacing: letterSpacing,
                    scale: scale
                )
            } else {
                (entry.layer as? MarqueeTextLayer)?.configure(
                    text: node.text ?? "",
                    font: font,
                    color: color,
                    letterSpacing: letterSpacing,
                    scale: scale
                )
            }
        case .icon:
            let srgb = IslandPalette.parseSRGB(node.color ?? node.tint)
            if entry.layer.contentsScale != scale { entry.layer.contentsScale = scale }
            entry.layer.contents = IslandFont.symbolImage(
                node.name ?? node.icon ?? "questionmark",
                pointSize: CGFloat(node.size ?? 14),
                weight: IslandFont.weight(node.weight ?? "medium"),
                srgb: srgb,
                scale: scale
            )
        case .button:
            if let pill = entry.layer as? PresetPillLayer {
                let prevActive = pill.isActive
                pill.configure(
                    title: node.label ?? "",
                    active: node.active ?? false,
                    scale: scale,
                    fontSize: CGFloat(node.size ?? 11.5),
                    icon: node.icon,
                    tint: (node.tint ?? node.color).map { IslandPalette.parseColor($0) },
                    background: node.background.map { IslandPalette.parseColor($0) }
                )
                if pill.isActive != prevActive {
                    markActive(entry)
                }
            } else if let button = entry.layer as? SymbolButtonLayer {
                let color = IslandPalette.parseColor(node.color ?? node.tint)
                button.configure(
                    symbol: node.icon ?? node.name ?? "circle",
                    pointSize: CGFloat(node.size ?? 14),
                    weight: IslandFont.weight(node.weight ?? "semibold"),
                    tint: color,
                    scale: scale
                )
            }
        case .segmented:
            if let seg = entry.layer as? SegmentedLayer {
                seg.configure(
                    icons: node.icons ?? [],
                    selectedIndex: Int((node.value ?? 0).rounded()),
                    scale: scale,
                    pointSize: CGFloat(node.size ?? 11.5),
                    weight: IslandFont.weight(node.weight ?? "semibold"),
                    background: node.background.map { IslandPalette.parseSRGB($0) },
                    indicator: node.fillColor.map { IslandPalette.parseSRGB($0) },
                    hover: node.hover?.background.map { IslandPalette.parseSRGB($0) },
                    activeTint: node.tint.map { IslandPalette.parseSRGB($0) },
                    inactiveTint: node.color.map { IslandPalette.parseSRGB($0) }
                )
                if seg.needsAnimation { markActive(entry) }
            }
        case .slider:
            if let slider = entry.layer as? SliderLayer {
                slider.baseHeight = CGFloat(node.baseHeight ?? 4)
                slider.hoverHeight = CGFloat(node.hoverHeight ?? 6)
                slider.knobSize = CGFloat(node.knobSize ?? 10)
                slider.showKnobOnHover = node.showKnobOnHover ?? true
                slider.trackColor = IslandPalette.parseColor(node.trackColor, fallback: IslandPalette.track)
                slider.fillColor = IslandPalette.parseColor(node.fillColor, fallback: IslandPalette.primary)
                if let value = node.value, draggedSlider !== entry {
                    if snapValue {
                        slider.snapFraction(CGFloat(value))
                    } else {
                        let prev = slider.fraction
                        slider.fraction = CGFloat(value)
                        if abs(prev - slider.fraction) > 0.0005 {
                            markActive(entry)
                        }
                    }
                }
                slider.layoutParts(spring: geometrySpring)
            }
        case .equalizer:
            if let eq = entry.layer as? EqualizerLayer {
                eq.isPlaying = node.playing ?? false
                eq.accentColor = IslandPalette.parseColor(node.color ?? node.tint)
                _ = eq.tick(dt: 0, visible: isEffectivelyVisible(entry))
            }
        case .image:
            configureImage(entry, source: node.src)
        case .circle:
            if let circle = entry.layer as? ShapeCircleLayer {
                circle.configure(node: node)
                if circle.needsAnimation { markActive(entry) }
            }
        case .path, .line:
            if let shape = entry.layer as? CAShapeLayer {
                configureShape(shape, entry: entry, node: node)
            }
        default:
            if let grad = entry.layer as? CAGradientLayer, let stops = node.gradient {
                grad.colors = stops.map { IslandPalette.parseCGColor($0) }
                switch node.gradientDirection?.lowercased() {
                case "horizontal":
                    grad.startPoint = CGPoint(x: 0, y: 0.5)
                    grad.endPoint = CGPoint(x: 1, y: 0.5)
                case "diagonal":
                    grad.startPoint = CGPoint(x: 0, y: 0)
                    grad.endPoint = CGPoint(x: 1, y: 1)
                default:
                    grad.startPoint = CGPoint(x: 0.5, y: 0)
                    grad.endPoint = CGPoint(x: 0.5, y: 1)
                }
            }
        }
    }

    private func applyShadow(to entry: Entry, node: UINode, explicitSpring: SpringConfig?, animated: Bool, isNew: Bool) {
        let enabled = node.shadow == true || node.shadowColor != nil || node.shadowRadius != nil || node.shadowOpacity != nil
        let isNotch = entry.layer is ConcavePillLayer
        let targetOpacity: Float = enabled ? Float(node.shadowOpacity ?? (isNotch ? 0.45 : 0.35)) : 0

        if enabled {
            let color = IslandPalette.parseCGColor(node.shadowColor, fallback: IslandPalette.blackCG)
            let radius = CGFloat(node.shadowRadius ?? (isNotch ? 16 : 12))
            let offsetY = CGFloat(node.shadowOffsetY ?? (isNotch ? 6 : 4))
            if let notch = entry.layer as? ConcavePillLayer {
                notch.setShadowStyle(color: color, radius: radius, offsetY: offsetY)
            } else {
                entry.layer.shadowColor = color
                entry.layer.shadowRadius = radius
                entry.layer.shadowOffset = CGSize(width: 0, height: offsetY)
            }
        }

        let spring: SpringConfig? = (animated && explicitSpring != nil && !isNew) ? .snappy : nil
        guard isNew || abs(entry.appliedShadowOpacity - targetOpacity) > 0.001 else { return }
        entry.appliedShadowOpacity = targetOpacity
        if let notch = entry.layer as? ConcavePillLayer {
            notch.setShadowOpacity(targetOpacity, spring: spring)
        } else {
            let resolved = targetOpacity > 0.005 ? targetOpacity : 0
            let fromOp = spring != nil ? (entry.layer.presentation()?.shadowOpacity ?? entry.layer.shadowOpacity) : resolved
            entry.layer.shadowOpacity = resolved
            if let spring, abs(fromOp - resolved) > 0.001 {
                entry.layer.add(spring.makeAnimation(keyPath: "shadowOpacity", from: fromOp, to: resolved), forKey: "shadowOpacity")
            } else {
                entry.layer.removeAnimation(forKey: "shadowOpacity")
            }
            updateGenericShadowPath(for: entry, spring: spring)
        }
    }

    private func updateGenericShadowPath(for entry: Entry, spring: SpringConfig? = nil) {
        guard !(entry.layer is ConcavePillLayer) else { return }
        if entry.appliedShadowOpacity <= 0.005 {
            if entry.layer.shadowPath != nil {
                entry.layer.removeAnimation(forKey: "shadowPath")
                entry.layer.shadowPath = nil
            }
            return
        }
        let b = entry.layer.bounds
        guard b.width > 0 && b.height > 0 else {
            entry.layer.removeAnimation(forKey: "shadowPath")
            entry.layer.shadowPath = nil
            return
        }
        let rawR = entry.appliedRadius >= 0 ? entry.appliedRadius : CGFloat(entry.node.radius ?? 0)
        let r = max(0, min(rawR, min(b.width, b.height) * 0.5))
        let nextPath = CGPath(roundedRect: b, cornerWidth: r, cornerHeight: r, transform: nil)
        let prevPath = spring != nil ? (entry.layer.presentation()?.shadowPath ?? entry.layer.shadowPath) : nil
        entry.layer.shadowPath = nextPath
        if let spring, let prevPath {
            entry.layer.add(spring.makeAnimation(keyPath: "shadowPath", from: prevPath, to: nextPath), forKey: "shadowPath")
        } else {
            entry.layer.removeAnimation(forKey: "shadowPath")
        }
    }

    private func configureShape(_ shape: CAShapeLayer, entry: Entry, node: UINode) {
        if shape.contentsScale != scale { shape.contentsScale = scale }
        shape.fillColor = node.fill.map { IslandPalette.parseCGColor($0) }
        shape.strokeColor = (node.stroke ?? node.color ?? node.borderColor).map { IslandPalette.parseCGColor($0) }
        shape.lineWidth = CGFloat(node.strokeWidth ?? node.borderWidth ?? (node.type == .line ? 2 : 0))
        shape.lineCap = Self.lineCap(node.lineCap)
        shape.lineJoin = Self.lineJoin(node.lineJoin)
        shape.lineDashPattern = node.dash?.map { NSNumber(value: $0) }
        shape.strokeStart = CGFloat(node.strokeStart ?? 0)
        let targetEnd = CGFloat(max(0, min(1, node.strokeEnd ?? 1)))
        if let springConfig = SpringConfig.resolve(node.spring), node.strokeEnd != nil {
            if entry.strokeEndSpring == nil {
                entry.strokeEndSpring = SpringValue(targetEnd, config: springConfig)
                shape.strokeEnd = targetEnd
            } else {
                entry.strokeEndSpring?.set(targetEnd, config: springConfig)
                if entry.strokeEndSpring?.isSettled == false {
                    markActive(entry)
                }
            }
        } else {
            entry.strokeEndSpring = nil
            shape.strokeEnd = targetEnd
        }
        updateShapePath(shape, node: node)
    }

    private func updateShapePath(_ shape: CAShapeLayer, node: UINode) {
        if node.type == .line {
            let p = CGMutablePath()
            let x1 = CGFloat(node.x1 ?? 0)
            let y1 = CGFloat(node.y1 ?? 0)
            let x2 = CGFloat(node.x2 ?? Double(shape.bounds.width))
            let y2 = CGFloat(node.y2 ?? Double(shape.bounds.height))
            p.move(to: CGPoint(x: x1, y: y1))
            p.addLine(to: CGPoint(x: x2, y: y2))
            shape.path = p
        } else if let d = node.d {
            shape.path = SVGPathParser.fitted(SVGPathParser.parse(d), viewBox: node.viewBox, in: shape.bounds)
        } else {
            shape.path = nil
        }
    }

    static func lineCap(_ value: String?) -> CAShapeLayerLineCap {
        switch value?.lowercased() {
        case "round": return .round
        case "square": return .square
        default: return .butt
        }
    }

    static func lineJoin(_ value: String?) -> CAShapeLayerLineJoin {
        switch value?.lowercased() {
        case "round": return .round
        case "bevel": return .bevel
        default: return .miter
        }
    }

    private func configureImage(_ entry: Entry, source: String?) {
        let previous = entry.desiredImageSource
        entry.desiredImageSource = source
        guard let source, !source.isEmpty else {
            entry.layer.contents = nil
            return
        }
        if let cached = imageCache[source] {
            entry.layer.contentsScale = scale
            entry.layer.contentsGravity = .resizeAspectFill
            entry.layer.contents = cached
            return
        }
        if previous != source {
            entry.layer.contents = nil
        }
        guard !inFlightImages.contains(source) else { return }
        inFlightImages.insert(source)

        if let parsed = URL(string: source), parsed.scheme == "http" || parsed.scheme == "https" {
            Self.imageSession.dataTask(with: parsed) { [weak self] data, _, _ in
                let cgImage = data.flatMap { NSImage(data: $0)?.cgImage(forProposedRect: nil, context: nil, hints: nil) }
                DispatchQueue.main.async {
                    self?.finishImageLoad(cgImage, for: source)
                }
            }.resume()
        } else {
            let expanded = source.hasPrefix("~/")
                ? FileManager.default.homeDirectoryForCurrentUser.path + String(source.dropFirst())
                : source
            let fileURL = URL(fileURLWithPath: expanded)
            if fileURL.pathExtension == "app" {
                DispatchQueue.main.async { [weak self] in
                    self?.finishImageLoad(Self.rasterizeAppIcon(at: fileURL.path), for: source)
                }
            } else {
                DispatchQueue.global(qos: .utility).async { [weak self] in
                    let cgImage = (try? Data(contentsOf: fileURL))
                        .flatMap { NSImage(data: $0)?.cgImage(forProposedRect: nil, context: nil, hints: nil) }
                    DispatchQueue.main.async {
                        self?.finishImageLoad(cgImage, for: source)
                    }
                }
            }
        }
    }

    private static func rasterizeAppIcon(at path: String) -> CGImage? {
        let pixels = 128
        let icon = NSWorkspace.shared.icon(forFile: path)
        guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                  data: nil,
                  width: pixels,
                  height: pixels,
                  bitsPerComponent: 8,
                  bytesPerRow: 0,
                  space: colorSpace,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            return nil
        }
        NSApp.effectiveAppearance.performAsCurrentDrawingAppearance {
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
            icon.draw(
                in: CGRect(x: 0, y: 0, width: pixels, height: pixels),
                from: .zero,
                operation: .sourceOver,
                fraction: 1
            )
            NSGraphicsContext.restoreGraphicsState()
        }
        return ctx.makeImage()
    }

    private func finishImageLoad(_ cgImage: CGImage?, for source: String) {
        inFlightImages.remove(source)
        guard let cgImage else { return }
        cacheImage(cgImage, for: source)
        if let rootEntry {
            applyLoadedImage(cgImage, for: source, in: rootEntry)
        }
    }

    private func applyLoadedImage(_ cgImage: CGImage, for source: String, in entry: Entry) {
        if entry.desiredImageSource == source {
            entry.layer.contentsScale = scale
            entry.layer.contentsGravity = .resizeAspectFill
            entry.layer.contents = cgImage
        }
        for child in entry.children {
            applyLoadedImage(cgImage, for: source, in: child)
        }
    }

    private func cacheImage(_ image: CGImage, for key: String) {
        if imageCache[key] == nil {
            imageCacheOrder.append(key)
            while imageCacheOrder.count > maxImageCacheEntries {
                let evicted = imageCacheOrder.removeFirst()
                imageCache.removeValue(forKey: evicted)
            }
        }
        imageCache[key] = image
    }

    private func setHoverState(_ entry: Entry, hovered: Bool) {
        if let btn = entry.layer as? SymbolButtonLayer {
            btn.isHovered = hovered
            markActive(entry)
        } else if let pill = entry.layer as? PresetPillLayer {
            pill.isHovered = hovered
            markActive(entry)
        } else if let slider = entry.layer as? SliderLayer {
            slider.isHovered = hovered
            markActive(entry)
        } else if let seg = entry.layer as? SegmentedLayer, !hovered {
            if seg.updateHover(at: nil) {
                markActive(entry)
            }
        }
    }

    private func interactionRect(for entry: Entry, base: CGRect, forHover: Bool) -> CGRect {
        if entry.layer is ConcavePillLayer {
            let pad: CGFloat = forHover && hoveredChain.contains(where: { $0 === entry }) ? 8 : 2
            return base.insetBy(dx: -pad, dy: -pad)
        }
        if entry.layer is SliderLayer {
            return base.insetBy(dx: -4, dy: -2)
        }
        return base
    }

    private func hitTest(_ entry: Entry, parentOrigin: CGPoint = .zero, at point: CGPoint, where predicate: (Entry) -> Bool) -> Entry? {
        if entry.appliedHidden || entry.appliedOpacity <= 0.01 || (entry.node.opacity ?? 1) <= 0.01 { return nil }
        let isNotch = entry.layer is ConcavePillLayer
        let live = liveFrame(of: entry, parentOrigin: parentOrigin)
        let hitRect = interactionRect(for: entry, base: live.union(entry.frame), forHover: false)
        if entry.node.clip == true && !hitRect.contains(point) { return nil }
        let childOrigin = isNotch ? parentOrigin : live.origin
        for child in entry.children.reversed() {
            if let hit = hitTest(child, parentOrigin: childOrigin, at: point, where: predicate) {
                return hit
            }
        }
        return hitRect.contains(point) && predicate(entry) ? entry : nil
    }

    private func clickHit(_ point: CGPoint) -> Entry? {
        guard let rootEntry else { return nil }
        return hitTest(rootEntry, at: point) { entry in
            entry.node.onClick != nil
                || entry.node.onChange != nil
                || entry.node.onCommit != nil
                || entry.node.press != nil
                || entry.node.type == .segmented
        }
    }

    private func liveFrame(of entry: Entry, parentOrigin: CGPoint) -> CGRect {
        if let notch = entry.layer as? ConcavePillLayer {
            return notch.liveRect.offsetBy(dx: parentOrigin.x, dy: parentOrigin.y)
        }
        let local = entry.appliedLocalFrame.isNull ? entry.localFrame : entry.appliedLocalFrame
        return local.offsetBy(dx: parentOrigin.x, dy: parentOrigin.y)
    }

    private func liveFrameInRoot(of entry: Entry) -> CGRect {
        var origin = CGPoint.zero
        var cur = entry.parent
        while let p = cur {
            if !(p.layer is ConcavePillLayer) {
                let pLocal = p.appliedLocalFrame.isNull ? p.localFrame : p.appliedLocalFrame
                origin.x += pLocal.minX
                origin.y += pLocal.minY
            }
            cur = p.parent
        }
        return liveFrame(of: entry, parentOrigin: origin)
    }

    private func localPoint(of point: CGPoint, in entry: Entry) -> CGPoint {
        let rect = liveFrameInRoot(of: entry)
        return CGPoint(x: point.x - rect.minX, y: point.y - rect.minY)
    }

    private func walkPointer(
        _ entry: Entry,
        parentOrigin: CGPoint,
        point: CGPoint,
        margin: CGFloat,
        wantHit: Bool,
        wantHover: Bool,
        wantBounds: Bool,
        hitFound: inout Bool,
        hoverFound: inout Bool,
        hoverOut: inout [Entry],
        boundsAcc: inout CGRect
    ) {
        if entry.appliedHidden || entry.appliedOpacity <= 0.01 || (entry.node.opacity ?? 1) <= 0.01 { return }
        let isNotch = entry.layer is ConcavePillLayer
        let live = liveFrame(of: entry, parentOrigin: parentOrigin)
        let rect = live.union(entry.frame)
        let clipped = entry.node.clip == true

        if wantBounds && entry.isPainted {
            boundsAcc = boundsAcc.isNull ? rect : boundsAcc.union(rect)
        }

        let inPadded = margin > 0 ? rect.insetBy(dx: -margin, dy: -margin).contains(point) : rect.contains(point)
        if wantHit && !hitFound && entry.isPainted && inPadded {
            hitFound = true
        }

        let hoverRect = interactionRect(for: entry, base: rect, forHover: true)
        let inHover = hoverRect.contains(point)
        let selfHovered = wantHover && !hoverFound && inHover && entry.isHoverable
        if selfHovered {
            hoverOut.append(entry)
        }

        let childrenWantBounds = wantBounds && !(clipped && entry.isPainted)
        let childrenWantHit = wantHit && !hitFound && (!clipped || inPadded)
        let childrenWantHover = wantHover && !hoverFound && (inHover || !clipped)

        if childrenWantBounds || childrenWantHit || childrenWantHover {
            let childOrigin = isNotch ? parentOrigin : live.origin
            var subBounds = CGRect.null
            for child in entry.children.reversed() {
                walkPointer(
                    child,
                    parentOrigin: childOrigin,
                    point: point,
                    margin: margin,
                    wantHit: childrenWantHit && !hitFound,
                    wantHover: childrenWantHover && !hoverFound,
                    wantBounds: childrenWantBounds,
                    hitFound: &hitFound,
                    hoverFound: &hoverFound,
                    hoverOut: &hoverOut,
                    boundsAcc: &subBounds
                )
                if !childrenWantBounds && hitFound && (!childrenWantHover || hoverFound) {
                    break
                }
            }
            if childrenWantBounds && !subBounds.isNull {
                let resolved = clipped ? subBounds.intersection(rect) : subBounds
                if !resolved.isNull && !resolved.isEmpty {
                    boundsAcc = boundsAcc.isNull ? resolved : boundsAcc.union(resolved)
                }
            }
        }

        if selfHovered {
            hoverFound = true
        }
    }

    private func collectVisibleBounds(_ entry: Entry, parentOrigin: CGPoint) -> CGRect {
        if entry.appliedHidden || entry.appliedOpacity == 0 || (entry.node.opacity ?? 1) <= 0.01 { return .null }
        let live = liveFrame(of: entry, parentOrigin: parentOrigin)
        let rect = live.union(entry.frame)
        if entry.node.clip == true && entry.isPainted {
            return rect
        }
        var acc = entry.isPainted ? rect : .null
        let childOrigin = (entry.layer is ConcavePillLayer) ? parentOrigin : live.origin
        for child in entry.children {
            let cb = collectVisibleBounds(child, parentOrigin: childOrigin)
            if !cb.isNull {
                let clippedChild = entry.node.clip == true ? cb.intersection(rect) : cb
                if !clippedChild.isNull && !clippedChild.isEmpty {
                    acc = acc.isNull ? clippedChild : acc.union(clippedChild)
                }
            }
        }
        return acc
    }

    private func collectHoverChain(_ entry: Entry, parentOrigin: CGPoint, at point: CGPoint, out: inout [Entry]) -> Bool {
        if entry.appliedHidden || entry.appliedOpacity <= 0.01 || (entry.node.opacity ?? 1) <= 0.01 { return false }
        let isNotch = entry.layer is ConcavePillLayer
        let live = liveFrame(of: entry, parentOrigin: parentOrigin)
        let rect = live.union(entry.frame)
        let hitRect = interactionRect(for: entry, base: rect, forHover: true)
        let childOrigin = isNotch ? parentOrigin : live.origin
        if !hitRect.contains(point) {
            if entry.node.clip == true { return false }
            for child in entry.children.reversed() {
                if collectHoverChain(child, parentOrigin: childOrigin, at: point, out: &out) {
                    return true
                }
            }
            return false
        }
        if entry.isHoverable {
            out.append(entry)
        }
        for child in entry.children.reversed() {
            if collectHoverChain(child, parentOrigin: childOrigin, at: point, out: &out) {
                return true
            }
        }
        return entry.isHoverable
    }

    private func hoverChain(at point: CGPoint) -> [Entry] {
        guard let rootEntry else { return [] }
        var chain: [Entry] = []
        _ = collectHoverChain(rootEntry, parentOrigin: .zero, at: point, out: &chain)
        return chain
    }

    private func fire(_ handler: String?) {
        if let handler { onEvent?(handler, nil) }
    }

    private func updateSlider(_ slider: SliderLayer, entry: Entry, point: CGPoint, commit: Bool) {
        let rect = liveFrameInRoot(of: entry)
        let width = max(1, rect.width)
        let frac = max(0, min(1, (point.x - rect.minX) / width))
        slider.snapFraction(frac)
        if let handler = commit ? entry.node.onCommit : entry.node.onChange {
            onEvent?(handler, Double(frac))
        }
    }

    private func alignment(_ value: String?) -> NSTextAlignment {
        value == "center" ? .center : value == "right" ? .right : .left
    }
}

private final class ShapeCircleLayer: CALayer {
    private let trackLayer = CAShapeLayer()
    private let mainLayer = CAShapeLayer()
    private var progressSpring = SpringValue(1, config: .snappy)
    private var hasProgress = false
    private var strokeInset: CGFloat = 0

    var needsAnimation: Bool { !progressSpring.isSettled }

    override init() {
        super.init()
        trackLayer.fillColor = nil
        addSublayer(trackLayer)
        addSublayer(mainLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) { fatalError() }

    func configure(node: UINode) {
        let lineWidth = CGFloat(node.strokeWidth ?? node.borderWidth ?? (node.progress != nil ? 3 : 0))
        strokeInset = lineWidth / 2

        let fillColor = (node.fill ?? node.background).map { IslandPalette.parseCGColor($0) }
        let strokeColor = (node.stroke ?? node.color ?? node.borderColor).map { IslandPalette.parseCGColor($0) }

        mainLayer.fillColor = fillColor
        mainLayer.strokeColor = strokeColor
        mainLayer.lineWidth = lineWidth
        mainLayer.lineCap = NodeLayerTree.lineCap(node.lineCap ?? (node.progress != nil ? "round" : "butt"))
        mainLayer.lineDashPattern = node.dash?.map { NSNumber(value: $0) }

        if let track = node.trackColor {
            trackLayer.isHidden = false
            trackLayer.strokeColor = IslandPalette.parseCGColor(track)
            trackLayer.lineWidth = lineWidth
        } else {
            trackLayer.isHidden = true
        }

        let target = CGFloat(max(0, min(1, node.progress ?? 1)))
        if let springConfig = SpringConfig.resolve(node.spring), hasProgress {
            progressSpring.set(target, config: springConfig)
        } else {
            progressSpring.snap(target)
        }
        hasProgress = true
        mainLayer.strokeEnd = progressSpring.value
        layoutPaths()
    }

    func step(dt: CGFloat) -> Bool {
        let moved = progressSpring.step(dt: dt)
        if moved {
            mainLayer.strokeEnd = max(0, min(1, progressSpring.value))
        }
        return moved
    }

    func layoutPaths() {
        trackLayer.frame = bounds
        mainLayer.frame = bounds
        let rect = bounds.insetBy(dx: strokeInset, dy: strokeInset)
        guard rect.width > 0, rect.height > 0 else {
            trackLayer.path = nil
            mainLayer.path = nil
            return
        }
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let radius = min(rect.width, rect.height) / 2
        let path = CGMutablePath()
        path.addArc(center: center, radius: radius, startAngle: -.pi / 2, endAngle: 1.5 * .pi, clockwise: false)
        trackLayer.path = path
        mainLayer.path = path
    }
}

private final class ConcavePillLayer: CALayer {
    private let shadowLayer = CAShapeLayer()
    private let fillLayer = CAShapeLayer()
    let contentLayer = CALayer()
    private let rimLayer = CAShapeLayer()
    var pillRect: CGRect = .zero
    private var canvasSize: CGSize = .zero
    private var rimRGB: (CGFloat, CGFloat, CGFloat)?
    private var appliedRimOpacity: Float = 0
    private var appliedShadowOpacity: Float = 0
    private var hasGeometry = false
    private var lastPathKey: (CGFloat, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat) = (-1, -1, -1, -1, -1, -1)

    var liveRect: CGRect {
        contentLayer.presentation()?.bounds ?? pillRect
    }

    override init() {
        super.init()
        masksToBounds = false
        shadowLayer.fillColor = IslandPalette.blackCG
        shadowLayer.contentsScale = 1
        shadowLayer.shadowOpacity = 1
        shadowLayer.opacity = 0
        addSublayer(shadowLayer)
        fillLayer.fillColor = nil
        addSublayer(fillLayer)
        contentLayer.cornerCurve = .continuous
        contentLayer.maskedCorners = [.layerMinXMaxYCorner, .layerMaxXMaxYCorner]
        addSublayer(contentLayer)
        rimLayer.fillColor = nil
        rimLayer.strokeColor = nil
        rimLayer.lineWidth = 0
        rimLayer.opacity = 0
        rimLayer.isHidden = true
        addSublayer(rimLayer)
    }

    override init(layer: Any) {
        super.init(layer: layer)
    }

    required init?(coder: NSCoder) { fatalError() }

    func setScale(_ scale: CGFloat) {
        if contentsScale != scale {
            contentsScale = scale
            fillLayer.contentsScale = scale
            rimLayer.contentsScale = scale
        }
    }

    func setCanvasSize(_ size: CGSize) {
        guard size != canvasSize, size.width > 0, size.height > 0 else { return }
        canvasSize = size
        let rect = CGRect(origin: .zero, size: size)
        bounds = rect
        position = CGPoint(x: size.width * 0.5, y: size.height * 0.5)
        if !hasGeometry {
            contentLayer.bounds = rect
            contentLayer.position = CGPoint(x: size.width * 0.5, y: size.height * 0.5)
        }
    }

    func setFillColor(_ color: CGColor?) {
        fillLayer.fillColor = color
    }

    func setRimColor(_ srgb: SRGBColor?, spring: SpringConfig?) {
        if let srgb, srgb.a > 0.001 {
            if rimRGB?.0 != srgb.r || rimRGB?.1 != srgb.g || rimRGB?.2 != srgb.b {
                rimRGB = (srgb.r, srgb.g, srgb.b)
                rimLayer.strokeColor = CGColor(srgbRed: srgb.r, green: srgb.g, blue: srgb.b, alpha: 1)
            }
        }
        let targetOp = Float(max(0, min(1, srgb?.a ?? 0)))
        let resolved = targetOp > 0.005 ? targetOp : 0
        if resolved == appliedRimOpacity {
            if spring == nil { rimLayer.removeAnimation(forKey: "opacity") }
            return
        }
        let fromOp = spring != nil ? (rimLayer.presentation()?.opacity ?? rimLayer.opacity) : resolved
        rimLayer.opacity = resolved
        appliedRimOpacity = resolved
        if let spring, abs(fromOp - resolved) > 0.001 {
            rimLayer.add(spring.makeAnimation(keyPath: "opacity", from: fromOp, to: resolved), forKey: "opacity")
        } else {
            rimLayer.removeAnimation(forKey: "opacity")
        }
    }

    func setRimWidth(_ width: CGFloat) {
        rimLayer.lineWidth = width
        rimLayer.isHidden = width <= 0
    }

    func setShadowStyle(color: CGColor, radius: CGFloat, offsetY: CGFloat) {
        shadowLayer.shadowColor = color
        shadowLayer.shadowRadius = radius
        shadowLayer.shadowOffset = CGSize(width: 0, height: offsetY)
    }

    func setShadowOpacity(_ opacity: Float, spring: SpringConfig?) {
        let clamped = max(0, min(1, opacity))
        let targetOp = clamped > 0.005 ? clamped : 0
        if targetOp == appliedShadowOpacity {
            if spring == nil { shadowLayer.removeAnimation(forKey: "opacity") }
            return
        }
        let fromOp = spring != nil ? (shadowLayer.presentation()?.opacity ?? shadowLayer.opacity) : targetOp
        shadowLayer.opacity = targetOp
        appliedShadowOpacity = targetOp
        if let spring, abs(fromOp - targetOp) > 0.001 {
            shadowLayer.add(spring.makeAnimation(keyPath: "opacity", from: fromOp, to: targetOp), forKey: "opacity")
        } else {
            shadowLayer.removeAnimation(forKey: "opacity")
        }
    }

    func setClip(_ clip: Bool) {
        contentLayer.masksToBounds = clip
    }

    func setGeometry(rect: CGRect, bottomRadius: CGFloat, earRadius: CGFloat, spring: SpringConfig?) {
        pillRect = rect
        guard rect.width > 0 && rect.height > 0 else {
            if fillLayer.path != nil {
                lastPathKey = (-1, -1, -1, -1, -1, -1)
                hasGeometry = false
                fillLayer.removeAllAnimations()
                shadowLayer.removeAllAnimations()
                rimLayer.removeAllAnimations()
                contentLayer.removeAllAnimations()
                fillLayer.path = nil
                shadowLayer.path = nil
                shadowLayer.shadowPath = nil
                rimLayer.path = nil
            }
            return
        }
        let key = (rect.minX, rect.minY, rect.width, rect.height, bottomRadius, earRadius)
        if key == lastPathKey {
            if spring == nil {
                fillLayer.removeAnimation(forKey: "path")
                rimLayer.removeAnimation(forKey: "path")
                shadowLayer.removeAnimation(forKey: "path")
                shadowLayer.removeAnimation(forKey: "shadowPath")
                contentLayer.removeAnimation(forKey: "bounds")
                contentLayer.removeAnimation(forKey: "position")
                contentLayer.removeAnimation(forKey: "cornerRadius")
            }
            return
        }
        let animate = spring != nil && hasGeometry
        lastPathKey = key
        hasGeometry = true

        var path = PillShape.path(
            centerX: rect.midX,
            width: rect.width,
            height: rect.height,
            bottomRadius: bottomRadius,
            earRadius: earRadius
        )
        var shadowPath = PillShape.path(
            centerX: rect.midX,
            width: max(20, rect.width - 2),
            height: max(10, rect.height - 1),
            bottomRadius: max(0, bottomRadius - 1),
            earRadius: max(0, earRadius - 1)
        )
        if abs(rect.minY) > 0.01 {
            var transform = CGAffineTransform(translationX: 0, y: rect.minY)
            if let shifted = path.copy(using: &transform) { path = shifted }
            if let shiftedSh = shadowPath.copy(using: &transform) { shadowPath = shiftedSh }
        }

        let newPos = CGPoint(x: rect.midX, y: rect.midY)
        let fromPath = animate ? (fillLayer.presentation()?.path ?? fillLayer.path) : nil
        let fromRimPath = animate ? (rimLayer.presentation()?.path ?? rimLayer.path) : nil
        let fromShPath = animate ? (shadowLayer.presentation()?.path ?? shadowLayer.path) : nil
        let fromBounds = animate ? (contentLayer.presentation()?.bounds ?? contentLayer.bounds) : rect
        let fromPos = animate ? (contentLayer.presentation()?.position ?? contentLayer.position) : newPos
        let fromRad = animate ? (contentLayer.presentation()?.cornerRadius ?? contentLayer.cornerRadius) : bottomRadius

        fillLayer.path = path
        rimLayer.path = path
        shadowLayer.path = shadowPath
        shadowLayer.shadowPath = shadowPath
        contentLayer.bounds = rect
        contentLayer.position = newPos
        contentLayer.cornerRadius = bottomRadius

        if let spring, animate {
            if let fromPath {
                fillLayer.add(spring.makeAnimation(keyPath: "path", from: fromPath, to: path), forKey: "path")
            }
            if let fromRimPath {
                rimLayer.add(spring.makeAnimation(keyPath: "path", from: fromRimPath, to: path), forKey: "path")
            }
            if let fromShPath {
                shadowLayer.add(spring.makeAnimation(keyPath: "path", from: fromShPath, to: shadowPath), forKey: "path")
                shadowLayer.add(spring.makeAnimation(keyPath: "shadowPath", from: fromShPath, to: shadowPath), forKey: "shadowPath")
            }
            if fromBounds != rect {
                contentLayer.add(spring.makeAnimation(keyPath: "bounds", from: NSValue(rect: fromBounds), to: NSValue(rect: rect)), forKey: "bounds")
            }
            if fromPos != newPos {
                contentLayer.add(spring.makeAnimation(keyPath: "position", from: NSValue(point: fromPos), to: NSValue(point: newPos)), forKey: "position")
            }
            if abs(fromRad - bottomRadius) > 0.01 {
                contentLayer.add(spring.makeAnimation(keyPath: "cornerRadius", from: fromRad, to: bottomRadius), forKey: "cornerRadius")
            }
        } else {
            fillLayer.removeAnimation(forKey: "path")
            rimLayer.removeAnimation(forKey: "path")
            shadowLayer.removeAnimation(forKey: "path")
            shadowLayer.removeAnimation(forKey: "shadowPath")
            contentLayer.removeAnimation(forKey: "bounds")
            contentLayer.removeAnimation(forKey: "position")
            contentLayer.removeAnimation(forKey: "cornerRadius")
        }
    }
}
