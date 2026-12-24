import CoreGraphics
import Foundation

enum NodeType: String, Codable {
    case box
    case row
    case column
    case stack
    case spacer
    case text
    case marquee
    case icon
    case button
    case segmented
    case slider
    case equalizer
    case image
    case circle
    case path
    case line
}

enum SpringSpec: Codable, Equatable {
    case preset(String)
    case custom(stiffness: Double?, damping: Double?, duration: Double?, bounce: Double?)

    private enum CodingKeys: String, CodingKey {
        case stiffness, damping, duration, bounce
    }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let name = try? single.decode(String.self) {
            self = .preset(name)
            return
        }
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self = .custom(
            stiffness: try container.decodeIfPresent(Double.self, forKey: .stiffness),
            damping: try container.decodeIfPresent(Double.self, forKey: .damping),
            duration: try container.decodeIfPresent(Double.self, forKey: .duration),
            bounce: try container.decodeIfPresent(Double.self, forKey: .bounce)
        )
    }

    func encode(to encoder: Encoder) throws {
        switch self {
        case .preset(let name):
            var container = encoder.singleValueContainer()
            try container.encode(name)
        case .custom(let stiffness, let damping, let duration, let bounce):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encodeIfPresent(stiffness, forKey: .stiffness)
            try container.encodeIfPresent(damping, forKey: .damping)
            try container.encodeIfPresent(duration, forKey: .duration)
            try container.encodeIfPresent(bounce, forKey: .bounce)
        }
    }
}

struct VisualPatch: Codable, Equatable {
    var opacity: Double?
    var scale: Double?
    var rotation: Double?
    var offsetX: Double?
    var offsetY: Double?
    var background: String?
    var borderColor: String?
    var radius: Double?

    static func preset(_ name: String) -> VisualPatch? {
        switch name.lowercased() {
        case "fade": return VisualPatch(opacity: 0)
        case "pop": return VisualPatch(opacity: 0, scale: 0.86, offsetY: 6)
        case "zoom": return VisualPatch(opacity: 0, scale: 0.72)
        case "slide-up": return VisualPatch(opacity: 0, offsetY: 14)
        case "slide-down": return VisualPatch(opacity: 0, offsetY: -14)
        case "slide-left": return VisualPatch(opacity: 0, offsetX: 18)
        case "slide-right": return VisualPatch(opacity: 0, offsetX: -18)
        default: return nil
        }
    }
}

enum TransitionSpec: Codable, Equatable {
    case preset(String)
    case custom(VisualPatch)

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let name = try? single.decode(String.self) {
            self = .preset(name)
            return
        }
        self = .custom(try VisualPatch(from: decoder))
    }

    func encode(to encoder: Encoder) throws {
        switch self {
        case .preset(let name):
            var container = encoder.singleValueContainer()
            try container.encode(name)
        case .custom(let patch):
            try patch.encode(to: encoder)
        }
    }

    var resolved: VisualPatch? {
        switch self {
        case .preset(let name): return VisualPatch.preset(name)
        case .custom(let patch): return patch
        }
    }
}

final class UINode: Equatable {
    var type: NodeType
    var key: String?
    var id: String?
    var width: Double?
    var height: Double?
    var minWidth: Double?
    var minHeight: Double?
    var maxWidth: Double?
    var maxHeight: Double?
    var flex: Double?
    var padding: Double?
    var paddingX: Double?
    var paddingY: Double?
    var paddingTop: Double?
    var paddingRight: Double?
    var paddingBottom: Double?
    var paddingLeft: Double?
    var gap: Double?
    var align: String?
    var justify: String?
    var position: String?
    var x: Double?
    var y: Double?
    var top: Double?
    var left: Double?
    var right: Double?
    var bottom: Double?
    var background: String?
    var gradient: [String]?
    var gradientDirection: String?
    var borderColor: String?
    var borderWidth: Double?
    var radius: Double?
    var earRadius: Double?
    var opacity: Double?
    var scale: Double?
    var rotation: Double?
    var clip: Bool?
    var cursor: String?
    var shadow: Bool?
    var shadowColor: String?
    var shadowRadius: Double?
    var shadowOpacity: Double?
    var shadowOffsetY: Double?
    var spring: SpringSpec?
    var delay: Double?
    var enter: TransitionSpec?
    var exit: TransitionSpec?
    var hover: VisualPatch?
    var press: VisualPatch?
    var animate: String?
    var animateDuration: Double?

    var text: String?
    var font: String?
    var letterSpacing: Double?
    var size: Double?
    var weight: String?
    var color: String?
    var textAlign: String?
    var tabular: Bool?
    var monospace: Bool?
    var maxLines: Int?

    var name: String?
    var icon: String?
    var icons: [String]?
    var label: String?
    var diameter: Double?
    var active: Bool?
    var tint: String?

    var value: Double?
    var baseHeight: Double?
    var hoverHeight: Double?
    var knobSize: Double?
    var showKnobOnHover: Bool?
    var fillColor: String?
    var trackColor: String?

    var playing: Bool?
    var src: String?

    var fill: String?
    var stroke: String?
    var strokeWidth: Double?
    var lineCap: String?
    var lineJoin: String?
    var dash: [Double]?
    var progress: Double?
    var strokeStart: Double?
    var strokeEnd: Double?
    var d: String?
    var viewBox: [Double]?
    var x1: Double?
    var y1: Double?
    var x2: Double?
    var y2: Double?

    var onClick: String?
    var onRightClick: String?
    var onScroll: String?
    var onHoverStart: String?
    var onHoverEnd: String?
    var onChange: String?
    var onCommit: String?

    var children: [UINode]?

    private static var nextOwnVersion: UInt64 = 1

    var ownVersion: UInt64
    var cachedMeasureScale: CGFloat = 0
    var cachedMeasureSize: CGSize = .zero
    var cachedLayoutScale: CGFloat = 0
    var cachedLayoutBounds: CGRect = .zero
    var cachedLayoutBox: LayoutBox?

    init(type: NodeType, ownVersion: UInt64? = nil) {
        self.type = type
        if let ownVersion {
            self.ownVersion = ownVersion
        } else {
            self.ownVersion = Self.nextOwnVersion
            Self.nextOwnVersion &+= 1
        }
    }

    func shallowCopy(preserveOwnVersion: Bool = false) -> UINode {
        let c = UINode(type: type, ownVersion: preserveOwnVersion ? ownVersion : nil)
        c.key = key; c.id = id
        c.width = width; c.height = height
        c.minWidth = minWidth; c.minHeight = minHeight; c.maxWidth = maxWidth; c.maxHeight = maxHeight
        c.flex = flex
        c.padding = padding; c.paddingX = paddingX; c.paddingY = paddingY
        c.paddingTop = paddingTop; c.paddingRight = paddingRight; c.paddingBottom = paddingBottom; c.paddingLeft = paddingLeft
        c.gap = gap; c.align = align; c.justify = justify; c.position = position
        c.x = x; c.y = y; c.top = top; c.left = left; c.right = right; c.bottom = bottom
        c.background = background; c.gradient = gradient; c.gradientDirection = gradientDirection
        c.borderColor = borderColor; c.borderWidth = borderWidth; c.radius = radius; c.earRadius = earRadius
        c.opacity = opacity; c.scale = scale; c.rotation = rotation; c.clip = clip; c.cursor = cursor
        c.shadow = shadow; c.shadowColor = shadowColor; c.shadowRadius = shadowRadius
        c.shadowOpacity = shadowOpacity; c.shadowOffsetY = shadowOffsetY
        c.spring = spring; c.delay = delay; c.enter = enter; c.exit = exit
        c.hover = hover; c.press = press; c.animate = animate; c.animateDuration = animateDuration
        c.text = text; c.font = font; c.letterSpacing = letterSpacing; c.size = size
        c.weight = weight; c.color = color; c.textAlign = textAlign
        c.tabular = tabular; c.monospace = monospace; c.maxLines = maxLines
        c.name = name; c.icon = icon; c.icons = icons; c.label = label; c.diameter = diameter; c.active = active; c.tint = tint
        c.value = value; c.baseHeight = baseHeight; c.hoverHeight = hoverHeight; c.knobSize = knobSize
        c.showKnobOnHover = showKnobOnHover; c.fillColor = fillColor; c.trackColor = trackColor
        c.playing = playing; c.src = src
        c.fill = fill; c.stroke = stroke; c.strokeWidth = strokeWidth; c.lineCap = lineCap; c.lineJoin = lineJoin
        c.dash = dash; c.progress = progress; c.strokeStart = strokeStart; c.strokeEnd = strokeEnd
        c.d = d; c.viewBox = viewBox; c.x1 = x1; c.y1 = y1; c.x2 = x2; c.y2 = y2
        c.onClick = onClick; c.onRightClick = onRightClick; c.onScroll = onScroll
        c.onHoverStart = onHoverStart; c.onHoverEnd = onHoverEnd; c.onChange = onChange; c.onCommit = onCommit
        c.children = children
        return c
    }

    func ownPropsEqual(_ other: UINode) -> Bool {
        if self === other || ownVersion == other.ownVersion { return true }
        return type == other.type
            && key == other.key && id == other.id
            && width == other.width && height == other.height
            && minWidth == other.minWidth && minHeight == other.minHeight
            && maxWidth == other.maxWidth && maxHeight == other.maxHeight
            && flex == other.flex
            && padding == other.padding && paddingX == other.paddingX && paddingY == other.paddingY
            && paddingTop == other.paddingTop && paddingRight == other.paddingRight
            && paddingBottom == other.paddingBottom && paddingLeft == other.paddingLeft
            && gap == other.gap && align == other.align && justify == other.justify && position == other.position
            && x == other.x && y == other.y && top == other.top && left == other.left && right == other.right && bottom == other.bottom
            && background == other.background && gradient == other.gradient && gradientDirection == other.gradientDirection
            && borderColor == other.borderColor && borderWidth == other.borderWidth && radius == other.radius && earRadius == other.earRadius
            && opacity == other.opacity && scale == other.scale && rotation == other.rotation && clip == other.clip && cursor == other.cursor
            && shadow == other.shadow && shadowColor == other.shadowColor && shadowRadius == other.shadowRadius
            && shadowOpacity == other.shadowOpacity && shadowOffsetY == other.shadowOffsetY
            && spring == other.spring && delay == other.delay && enter == other.enter && exit == other.exit
            && hover == other.hover && press == other.press && animate == other.animate && animateDuration == other.animateDuration
            && text == other.text && font == other.font && letterSpacing == other.letterSpacing && size == other.size
            && weight == other.weight && color == other.color && textAlign == other.textAlign
            && tabular == other.tabular && monospace == other.monospace && maxLines == other.maxLines
            && name == other.name && icon == other.icon && icons == other.icons && label == other.label
            && diameter == other.diameter && active == other.active && tint == other.tint
            && value == other.value && baseHeight == other.baseHeight && hoverHeight == other.hoverHeight
            && knobSize == other.knobSize && showKnobOnHover == other.showKnobOnHover
            && fillColor == other.fillColor && trackColor == other.trackColor
            && playing == other.playing && src == other.src
            && fill == other.fill && stroke == other.stroke && strokeWidth == other.strokeWidth
            && lineCap == other.lineCap && lineJoin == other.lineJoin && dash == other.dash
            && progress == other.progress && strokeStart == other.strokeStart && strokeEnd == other.strokeEnd
            && d == other.d && viewBox == other.viewBox && x1 == other.x1 && y1 == other.y1 && x2 == other.x2 && y2 == other.y2
            && onClick == other.onClick && onRightClick == other.onRightClick && onScroll == other.onScroll
            && onHoverStart == other.onHoverStart && onHoverEnd == other.onHoverEnd
            && onChange == other.onChange && onCommit == other.onCommit
    }

    func layoutPropsEqual(_ other: UINode) -> Bool {
        if self === other || ownVersion == other.ownVersion { return true }
        return type == other.type
            && key == other.key && id == other.id
            && width == other.width && height == other.height
            && minWidth == other.minWidth && minHeight == other.minHeight
            && maxWidth == other.maxWidth && maxHeight == other.maxHeight
            && flex == other.flex
            && padding == other.padding && paddingX == other.paddingX && paddingY == other.paddingY
            && paddingTop == other.paddingTop && paddingRight == other.paddingRight
            && paddingBottom == other.paddingBottom && paddingLeft == other.paddingLeft
            && gap == other.gap && align == other.align && justify == other.justify && position == other.position
            && x == other.x && y == other.y && top == other.top && left == other.left && right == other.right && bottom == other.bottom
            && strokeWidth == other.strokeWidth && d == other.d && viewBox == other.viewBox
            && x1 == other.x1 && y1 == other.y1 && x2 == other.x2 && y2 == other.y2
            && diameter == other.diameter && baseHeight == other.baseHeight && icons == other.icons
    }

    static func == (lhs: UINode, rhs: UINode) -> Bool {
        if lhs === rhs { return true }
        guard lhs.ownPropsEqual(rhs) else { return false }
        return lhs.children == rhs.children
    }

    func clearField(_ field: String) {
        switch field {
        case "key": key = nil
        case "id": id = nil
        case "width": width = nil
        case "height": height = nil
        case "minWidth": minWidth = nil
        case "minHeight": minHeight = nil
        case "maxWidth": maxWidth = nil
        case "maxHeight": maxHeight = nil
        case "flex": flex = nil
        case "padding": padding = nil
        case "paddingX": paddingX = nil
        case "paddingY": paddingY = nil
        case "paddingTop": paddingTop = nil
        case "paddingRight": paddingRight = nil
        case "paddingBottom": paddingBottom = nil
        case "paddingLeft": paddingLeft = nil
        case "gap": gap = nil
        case "align": align = nil
        case "justify": justify = nil
        case "position": position = nil
        case "x": x = nil
        case "y": y = nil
        case "top": top = nil
        case "left": left = nil
        case "right": right = nil
        case "bottom": bottom = nil
        case "background": background = nil
        case "gradient": gradient = nil
        case "gradientDirection": gradientDirection = nil
        case "borderColor": borderColor = nil
        case "borderWidth": borderWidth = nil
        case "radius": radius = nil
        case "earRadius": earRadius = nil
        case "opacity": opacity = nil
        case "scale": scale = nil
        case "rotation": rotation = nil
        case "clip": clip = nil
        case "cursor": cursor = nil
        case "shadow": shadow = nil
        case "shadowColor": shadowColor = nil
        case "shadowRadius": shadowRadius = nil
        case "shadowOpacity": shadowOpacity = nil
        case "shadowOffsetY": shadowOffsetY = nil
        case "spring": spring = nil
        case "delay": delay = nil
        case "enter": enter = nil
        case "exit": exit = nil
        case "hover": hover = nil
        case "press": press = nil
        case "animate": animate = nil
        case "animateDuration": animateDuration = nil
        case "text": text = nil
        case "font": font = nil
        case "letterSpacing": letterSpacing = nil
        case "size": size = nil
        case "weight": weight = nil
        case "color": color = nil
        case "textAlign": textAlign = nil
        case "tabular": tabular = nil
        case "monospace": monospace = nil
        case "maxLines": maxLines = nil
        case "name": name = nil
        case "icon": icon = nil
        case "icons": icons = nil
        case "label": label = nil
        case "diameter": diameter = nil
        case "active": active = nil
        case "tint": tint = nil
        case "value": value = nil
        case "baseHeight": baseHeight = nil
        case "hoverHeight": hoverHeight = nil
        case "knobSize": knobSize = nil
        case "showKnobOnHover": showKnobOnHover = nil
        case "fillColor": fillColor = nil
        case "trackColor": trackColor = nil
        case "playing": playing = nil
        case "src": src = nil
        case "fill": fill = nil
        case "stroke": stroke = nil
        case "strokeWidth": strokeWidth = nil
        case "lineCap": lineCap = nil
        case "lineJoin": lineJoin = nil
        case "dash": dash = nil
        case "progress": progress = nil
        case "strokeStart": strokeStart = nil
        case "strokeEnd": strokeEnd = nil
        case "d": d = nil
        case "viewBox": viewBox = nil
        case "x1": x1 = nil
        case "y1": y1 = nil
        case "x2": x2 = nil
        case "y2": y2 = nil
        case "onClick": onClick = nil
        case "onRightClick": onRightClick = nil
        case "onScroll": onScroll = nil
        case "onHoverStart": onHoverStart = nil
        case "onHoverEnd": onHoverEnd = nil
        case "onChange": onChange = nil
        case "onCommit": onCommit = nil
        default: break
        }
    }
}

struct NodePatch {
    var path: [Int]
    var setJSON: Data?
    var del: [String]?
    var replace: UINode?
}

struct SurfacePatch {
    var id: String
    var ops: [NodePatch]
}

struct PatchPayload {
    var order: [String]
    var remove: [String]
    var replace: [SurfaceDescriptor]
    var patches: [SurfacePatch]
}

enum ClickThroughMode: Codable, Equatable {
    case disabled
    case all
    case empty

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let flag = try? container.decode(Bool.self) {
            self = flag ? .all : .disabled
            return
        }
        let raw = try container.decode(String.self).lowercased()
        switch raw {
        case "auto", "empty": self = .empty
        case "true", "all": self = .all
        default: self = .disabled
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .disabled: try container.encode(false)
        case .all: try container.encode(true)
        case .empty: try container.encode("auto")
        }
    }
}

enum CoordValue: Codable, Equatable {
    case points(Double)
    case percent(Double)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let num = try? container.decode(Double.self) {
            self = .points(num)
            return
        }
        let raw = try container.decode(String.self).trimmingCharacters(in: .whitespaces)
        if raw.hasSuffix("%"), let pct = Double(raw.dropLast()) {
            self = .percent(pct / 100.0)
            return
        }
        if let num = Double(raw) {
            self = .points(num)
            return
        }
        throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid coordinate: \(raw)")
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .points(let value): try container.encode(value)
        case .percent(let ratio): try container.encode("\(ratio * 100)%")
        }
    }

    func resolve(span: CGFloat) -> CGFloat {
        switch self {
        case .points(let value): return CGFloat(value)
        case .percent(let ratio): return span * CGFloat(ratio)
        }
    }
}

struct GenericSurfaceSpec: Codable, Equatable {
    var anchor: String?
    var screen: String?
    var x: CoordValue?
    var y: CoordValue?
    var width: CoordValue?
    var height: Double?
    var marginX: Double?
    var marginY: Double?
    var level: String?
    var fullscreen: Bool?
    var showInFullscreen: Bool?
    var clickThrough: ClickThroughMode?
    var suppressMenuBar: Bool?
    var replacesDock: Bool?
    var reserveSpace: Bool?
    var draggable: Bool?
    var rememberPosition: Bool?
    var background: String?
    var borderColor: String?
    var borderWidth: Double?
    var blur: String?
    var appearance: String?
    var shadow: Bool?
    var radius: Double?
    var spring: SpringSpec?
    var enter: TransitionSpec?
    var exit: TransitionSpec?
    var onClickOutside: String?
}

struct SurfaceDescriptor: Equatable {
    var id: String
    var surface: GenericSurfaceSpec?
    var root: UINode?
}

struct RuntimeMessage {
    var type: String
    var surfaces: [SurfaceDescriptor]?
    var patch: PatchPayload?
    var requestId: String?
    var output: String?
    var level: String?
    var message: String?
    var topics: [String]?
    var windowCommand: WindowCommand?
    var hotkeys: [String]?
    var menuBarIcon: Bool?
    var themes: [MenuBarTheme]?
    var fullscreen: Bool?
}

struct WindowCommand {
    var action: String
    var pid: pid_t?
    var windowId: Int?
    var frame: [Double]?
}

struct FrontAppSnapshot: Codable, Equatable {
    var name: String
    var bundleId: String
}

struct BatterySnapshot: Codable, Equatable {
    var percent: Int
    var charging: Bool
    var pluggedIn: Bool
    var lowPowerMode: Bool
    var hasBattery: Bool
}

struct SystemStatsSnapshot: Codable, Equatable {
    var cpu: Int
    var memoryUsedGB: Double
    var memoryTotalGB: Double
    var memoryPercent: Int
}

struct DisplaySnapshot: Codable, Equatable {
    var id: UInt32
    var width: Double
    var height: Double
    var x: Double
    var y: Double
    var scale: Double
    var isMain: Bool
    var isBuiltin: Bool
    var hasNotch: Bool
    var notchWidth: Double
    var notchHeight: Double
    var notchCenterX: Double
    var menuBarHeight: Double
}

struct ScreenSnapshot: Codable, Equatable {
    var width: Double
    var height: Double
    var visibleWidth: Double
    var visibleHeight: Double
    var scale: Double
    var hasNotch: Bool
    var notchWidth: Double
    var notchHeight: Double
    var notchCenterX: Double
    var menuBarHeight: Double
    var displays: [DisplaySnapshot]
}

struct DiskSnapshot: Codable, Equatable {
    var path: String
    var totalGB: Double
    var usedGB: Double
    var freeGB: Double
    var usedPercent: Int
}

struct NetworkSnapshot: Codable, Equatable {
    var connected: Bool
    var interfaceType: String
    var interfaceName: String
    var ip: String
    var isExpensive: Bool
    var isConstrained: Bool
}

struct AudioSnapshot: Codable, Equatable {
    var volume: Int
    var muted: Bool
    var deviceName: String
}

struct AppearanceSnapshot: Codable, Equatable {
    var dark: Bool
    var accentColor: String
}

struct WindowSnapshot: Codable, Equatable {
    var id: Int
    var title: String
    var focused: Bool
    var minimized: Bool
    var fullscreen: Bool
}

struct RunningAppSnapshot: Codable, Equatable {
    var pid: pid_t
    var name: String
    var path: String
    var active: Bool
    var hidden: Bool
    var windows: [WindowSnapshot]
}

struct WindowsSnapshot: Codable, Equatable {
    var trusted: Bool
    var apps: [RunningAppSnapshot]
}

struct SystemDataPayload: Codable, Equatable {
    var frontApp: FrontAppSnapshot?
    var battery: BatterySnapshot?
    var system: SystemStatsSnapshot?
    var screen: ScreenSnapshot?
    var disk: DiskSnapshot?
    var network: NetworkSnapshot?
    var audio: AudioSnapshot?
    var appearance: AppearanceSnapshot?
    var windows: WindowsSnapshot?
}

struct HostMessage: Codable {
    var type: String
    var surfaceId: String?
    var handlerId: String?
    var value: Double?
    var requestId: String?
    var args: [String]?
    var topic: String?
    var data: SystemDataPayload?
    var hotkey: String?
}

enum FastJSONError: Error {
    case unexpectedEnd
    case unexpectedByte(UInt8, Int)
    case invalidNumber(Int)
    case invalidString(Int)
    case invalidType(String)
}

struct FastRuntimeDecoder {
    private let base: UnsafePointer<UInt8>
    private let count: Int
    private var idx: Int = 0

    static func decodeMessage(_ data: Data) throws -> RuntimeMessage {
        try data.withUnsafeBytes { raw in
            guard let ptr = raw.bindMemory(to: UInt8.self).baseAddress else {
                throw FastJSONError.unexpectedEnd
            }
            var parser = FastRuntimeDecoder(base: ptr, count: raw.count)
            return try parser.parseRuntimeMessage()
        }
    }

    static func applyNodeFields(from data: Data, into node: UINode) throws {
        try data.withUnsafeBytes { raw in
            guard let ptr = raw.bindMemory(to: UInt8.self).baseAddress else { return }
            var parser = FastRuntimeDecoder(base: ptr, count: raw.count)
            try parser.parseUINodeFields(into: node)
        }
    }

    static func applyPatches(_ ops: [NodePatch], to root: UINode) -> UINode {
        var currentRoot = root
        for op in ops {
            currentRoot = applySinglePatch(op, to: currentRoot, depth: 0)
        }
        return currentRoot
    }

    private static func applySinglePatch(_ op: NodePatch, to node: UINode, depth: Int) -> UINode {
        if depth == op.path.count {
            if let replacement = op.replace {
                return replacement
            }
            let copy = node.shallowCopy(preserveOwnVersion: false)
            if let del = op.del {
                for field in del {
                    copy.clearField(field)
                }
            }
            if let setJSON = op.setJSON {
                try? applyNodeFields(from: setJSON, into: copy)
            }
            return copy
        }
        let childIdx = op.path[depth]
        guard let kids = node.children, childIdx >= 0, childIdx < kids.count else {
            return node
        }
        let updatedChild = applySinglePatch(op, to: kids[childIdx], depth: depth + 1)
        let copy = node.shallowCopy(preserveOwnVersion: true)
        var nextKids = kids
        nextKids[childIdx] = updatedChild
        copy.children = nextKids
        return copy
    }

    private init(base: UnsafePointer<UInt8>, count: Int) {
        self.base = base
        self.count = count
    }

    @inline(__always)
    private mutating func skipWS() {
        while idx < count {
            let b = base[idx]
            if b == 0x20 || b == 0x09 || b == 0x0A || b == 0x0D {
                idx += 1
            } else {
                break
            }
        }
    }

    @inline(__always)
    private mutating func expect(_ byte: UInt8) throws {
        skipWS()
        guard idx < count else { throw FastJSONError.unexpectedEnd }
        let b = base[idx]
        guard b == byte else { throw FastJSONError.unexpectedByte(b, idx) }
        idx += 1
    }

    @inline(__always)
    private mutating func peek() throws -> UInt8 {
        skipWS()
        guard idx < count else { throw FastJSONError.unexpectedEnd }
        return base[idx]
    }

    @inline(__always)
    private mutating func consumeIfNull() -> Bool {
        skipWS()
        if idx + 3 < count && base[idx] == 0x6E && base[idx + 1] == 0x75 && base[idx + 2] == 0x6C && base[idx + 3] == 0x6C {
            idx += 4
            return true
        }
        return false
    }

    private mutating func parseStringSlice() throws -> (start: Int, end: Int, escaped: Bool) {
        try expect(0x22)
        let start = idx
        var escaped = false
        while idx < count {
            let b = base[idx]
            if b == 0x22 {
                let end = idx
                idx += 1
                return (start, end, escaped)
            }
            if b == 0x5C {
                escaped = true
                idx += 2
                continue
            }
            idx += 1
        }
        throw FastJSONError.unexpectedEnd
    }

    private mutating func parseString() throws -> String {
        let slice = try parseStringSlice()
        if !slice.escaped {
            return String(decoding: UnsafeBufferPointer(start: base + slice.start, count: slice.end - slice.start), as: UTF8.self)
        }
        return try decodeEscapedString(start: slice.start, end: slice.end)
    }

    private func decodeEscapedString(start: Int, end: Int) throws -> String {
        var bytes: [UInt8] = []
        bytes.reserveCapacity(end - start)
        var i = start
        while i < end {
            let b = base[i]
            if b != 0x5C {
                bytes.append(b)
                i += 1
                continue
            }
            i += 1
            guard i < end else { throw FastJSONError.invalidString(i) }
            let esc = base[i]
            i += 1
            switch esc {
            case 0x22: bytes.append(0x22)
            case 0x5C: bytes.append(0x5C)
            case 0x2F: bytes.append(0x2F)
            case 0x62: bytes.append(0x08)
            case 0x66: bytes.append(0x0C)
            case 0x6E: bytes.append(0x0A)
            case 0x72: bytes.append(0x0D)
            case 0x74: bytes.append(0x09)
            case 0x75:
                guard i + 4 <= end, let first = parseHex4(at: i) else {
                    throw FastJSONError.invalidString(i)
                }
                i += 4
                let scalarVal: UInt32
                if (0xD800...0xDBFF).contains(first),
                   i + 6 <= end, base[i] == 0x5C, base[i + 1] == 0x75,
                   let second = parseHex4(at: i + 2), (0xDC00...0xDFFF).contains(second) {
                    i += 6
                    scalarVal = 0x10000 + ((UInt32(first) - 0xD800) << 10) + (UInt32(second) - 0xDC00)
                } else {
                    scalarVal = UInt32(first)
                }
                if let scalar = UnicodeScalar(scalarVal) {
                    for u in scalar.utf8 { bytes.append(u) }
                }
            default:
                throw FastJSONError.invalidString(i)
            }
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    private func parseHex4(at offset: Int) -> UInt16? {
        var val: UInt16 = 0
        for k in 0..<4 {
            let b = base[offset + k]
            let d: UInt16
            if b >= 0x30 && b <= 0x39 { d = UInt16(b - 0x30) }
            else if b >= 0x61 && b <= 0x66 { d = UInt16(b - 0x57) }
            else if b >= 0x41 && b <= 0x46 { d = UInt16(b - 0x37) }
            else { return nil }
            val = (val << 4) | d
        }
        return val
    }

    @inline(__always)
    private func sliceEquals(_ slice: (start: Int, end: Int, escaped: Bool), _ lit: StaticString) -> Bool {
        if slice.escaped { return false }
        let len = slice.end - slice.start
        guard len == lit.utf8CodeUnitCount else { return false }
        return memcmp(base + slice.start, lit.utf8Start, len) == 0
    }

    private mutating func parseBool() throws -> Bool {
        skipWS()
        if idx + 3 < count && base[idx] == 0x74 && base[idx + 1] == 0x72 && base[idx + 2] == 0x75 && base[idx + 3] == 0x65 {
            idx += 4
            return true
        }
        if idx + 4 < count && base[idx] == 0x66 && base[idx + 1] == 0x61 && base[idx + 2] == 0x6C && base[idx + 3] == 0x73 && base[idx + 4] == 0x65 {
            idx += 5
            return false
        }
        throw FastJSONError.unexpectedByte(idx < count ? base[idx] : 0, idx)
    }

    private mutating func parseDouble() throws -> Double {
        skipWS()
        let start = idx
        guard start < count else { throw FastJSONError.unexpectedEnd }
        var neg = false
        if base[idx] == 0x2D {
            neg = true
            idx += 1
        }
        var intVal: Int64 = 0
        var digits = 0
        while idx < count {
            let b = base[idx]
            if b >= 0x30 && b <= 0x39 {
                if digits < 15 {
                    intVal = intVal * 10 + Int64(b - 0x30)
                }
                digits += 1
                idx += 1
            } else {
                break
            }
        }
        var isSimple = digits > 0 && digits <= 15
        var fracVal: Double = 0
        var fracScale: Double = 1
        if idx < count && base[idx] == 0x2E {
            idx += 1
            var fracDigits = 0
            while idx < count {
                let b = base[idx]
                if b >= 0x30 && b <= 0x39 {
                    if fracDigits < 10 {
                        fracVal = fracVal * 10 + Double(b - 0x30)
                        fracScale *= 10
                    } else {
                        isSimple = false
                    }
                    fracDigits += 1
                    idx += 1
                } else {
                    break
                }
            }
            if fracDigits == 0 { isSimple = false }
        }
        if idx < count && (base[idx] == 0x65 || base[idx] == 0x45) {
            isSimple = false
            idx += 1
            if idx < count && (base[idx] == 0x2B || base[idx] == 0x2D) { idx += 1 }
            while idx < count && base[idx] >= 0x30 && base[idx] <= 0x39 { idx += 1 }
        }
        if isSimple {
            let v = Double(intVal) + fracVal / fracScale
            return neg ? -v : v
        }
        let s = String(decoding: UnsafeBufferPointer(start: base + start, count: idx - start), as: UTF8.self)
        guard let parsed = Double(s) else { throw FastJSONError.invalidNumber(start) }
        return parsed
    }

    private mutating func parseInt() throws -> Int {
        Int(try parseDouble())
    }

    private mutating func skipValue() throws {
        let b = try peek()
        switch b {
        case 0x22:
            _ = try parseStringSlice()
        case 0x7B:
            idx += 1
            if try peek() == 0x7D {
                idx += 1
                return
            }
            while true {
                _ = try parseStringSlice()
                try expect(0x3A)
                try skipValue()
                let sep = try peek()
                if sep == 0x2C {
                    idx += 1
                } else if sep == 0x7D {
                    idx += 1
                    return
                } else {
                    throw FastJSONError.unexpectedByte(sep, idx)
                }
            }
        case 0x5B:
            idx += 1
            if try peek() == 0x5D {
                idx += 1
                return
            }
            while true {
                try skipValue()
                let sep = try peek()
                if sep == 0x2C {
                    idx += 1
                } else if sep == 0x5D {
                    idx += 1
                    return
                } else {
                    throw FastJSONError.unexpectedByte(sep, idx)
                }
            }
        case 0x74, 0x66:
            _ = try parseBool()
        case 0x6E:
            guard consumeIfNull() else { throw FastJSONError.unexpectedByte(b, idx) }
        default:
            _ = try parseDouble()
        }
    }

    private mutating func captureRawObject() throws -> Data {
        skipWS()
        let start = idx
        try skipValue()
        return Data(bytes: base + start, count: idx - start)
    }

    private mutating func parseStringArray() throws -> [String] {
        try expect(0x5B)
        var arr: [String] = []
        if try peek() == 0x5D {
            idx += 1
            return arr
        }
        while true {
            arr.append(try parseString())
            let sep = try peek()
            if sep == 0x2C {
                idx += 1
            } else if sep == 0x5D {
                idx += 1
                return arr
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }

    private mutating func parseIntArray() throws -> [Int] {
        try expect(0x5B)
        var arr: [Int] = []
        if try peek() == 0x5D {
            idx += 1
            return arr
        }
        while true {
            arr.append(try parseInt())
            let sep = try peek()
            if sep == 0x2C {
                idx += 1
            } else if sep == 0x5D {
                idx += 1
                return arr
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }

    private mutating func parseDoubleArray() throws -> [Double] {
        try expect(0x5B)
        var arr: [Double] = []
        if try peek() == 0x5D {
            idx += 1
            return arr
        }
        while true {
            arr.append(try parseDouble())
            let sep = try peek()
            if sep == 0x2C {
                idx += 1
            } else if sep == 0x5D {
                idx += 1
                return arr
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }

    private mutating func parseCoordValue() throws -> CoordValue {
        if try peek() == 0x22 {
            let raw = try parseString().trimmingCharacters(in: .whitespaces)
            if raw.hasSuffix("%"), let pct = Double(raw.dropLast()) {
                return .percent(pct / 100.0)
            }
            if let num = Double(raw) {
                return .points(num)
            }
            throw FastJSONError.invalidType(raw)
        }
        return .points(try parseDouble())
    }

    private mutating func parseVisualPatch() throws -> VisualPatch {
        try expect(0x7B)
        var p = VisualPatch()
        if try peek() == 0x7D {
            idx += 1
            return p
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "opacity") { p.opacity = try parseDouble() }
            else if sliceEquals(key, "scale") { p.scale = try parseDouble() }
            else if sliceEquals(key, "rotation") { p.rotation = try parseDouble() }
            else if sliceEquals(key, "offsetX") { p.offsetX = try parseDouble() }
            else if sliceEquals(key, "offsetY") { p.offsetY = try parseDouble() }
            else if sliceEquals(key, "background") { p.background = try parseString() }
            else if sliceEquals(key, "borderColor") { p.borderColor = try parseString() }
            else if sliceEquals(key, "radius") { p.radius = try parseDouble() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return p }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseSpringSpec() throws -> SpringSpec {
        if try peek() == 0x22 {
            return .preset(try parseString())
        }
        try expect(0x7B)
        var stiffness: Double?
        var damping: Double?
        var duration: Double?
        var bounce: Double?
        if try peek() == 0x7D {
            idx += 1
            return .custom(stiffness: nil, damping: nil, duration: nil, bounce: nil)
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "stiffness") { stiffness = try parseDouble() }
            else if sliceEquals(key, "damping") { damping = try parseDouble() }
            else if sliceEquals(key, "duration") { duration = try parseDouble() }
            else if sliceEquals(key, "bounce") { bounce = try parseDouble() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return .custom(stiffness: stiffness, damping: damping, duration: duration, bounce: bounce) }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseTransitionSpec() throws -> TransitionSpec {
        if try peek() == 0x22 {
            return .preset(try parseString())
        }
        return .custom(try parseVisualPatch())
    }

    private mutating func parseUINode() throws -> UINode {
        let node = UINode(type: .box)
        try parseUINodeFields(into: node)
        return node
    }

    private mutating func parseUINodeFields(into node: UINode) throws {
        try expect(0x7B)
        if try peek() == 0x7D {
            idx += 1
            return
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else {
                let len = key.end - key.start
                let b0 = len > 0 ? base[key.start] : 0
                switch b0 {
                case 0x61:
                    if sliceEquals(key, "align") { node.align = try parseString() }
                    else if sliceEquals(key, "active") { node.active = try parseBool() }
                    else if sliceEquals(key, "animate") { node.animate = try parseString() }
                    else if sliceEquals(key, "animateDuration") { node.animateDuration = try parseDouble() }
                    else { try skipValue() }
                case 0x62:
                    if sliceEquals(key, "background") { node.background = try parseString() }
                    else if sliceEquals(key, "borderColor") { node.borderColor = try parseString() }
                    else if sliceEquals(key, "borderWidth") { node.borderWidth = try parseDouble() }
                    else if sliceEquals(key, "bottom") { node.bottom = try parseDouble() }
                    else if sliceEquals(key, "baseHeight") { node.baseHeight = try parseDouble() }
                    else { try skipValue() }
                case 0x63:
                    if sliceEquals(key, "color") { node.color = try parseString() }
                    else if sliceEquals(key, "children") {
                        try expect(0x5B)
                        var kids: [UINode] = []
                        if try peek() != 0x5D {
                            while true {
                                kids.append(try parseUINode())
                                let s = try peek()
                                if s == 0x2C { idx += 1 }
                                else if s == 0x5D { idx += 1; break }
                                else { throw FastJSONError.unexpectedByte(s, idx) }
                            }
                        } else {
                            idx += 1
                        }
                        node.children = kids
                    } else if sliceEquals(key, "clip") { node.clip = try parseBool() }
                    else if sliceEquals(key, "cursor") { node.cursor = try parseString() }
                    else { try skipValue() }
                case 0x64:
                    if sliceEquals(key, "d") { node.d = try parseString() }
                    else if sliceEquals(key, "diameter") { node.diameter = try parseDouble() }
                    else if sliceEquals(key, "delay") { node.delay = try parseDouble() }
                    else if sliceEquals(key, "dash") { node.dash = try parseDoubleArray() }
                    else { try skipValue() }
                case 0x65:
                    if sliceEquals(key, "enter") { node.enter = try parseTransitionSpec() }
                    else if sliceEquals(key, "exit") { node.exit = try parseTransitionSpec() }
                    else if sliceEquals(key, "earRadius") { node.earRadius = try parseDouble() }
                    else { try skipValue() }
                case 0x66:
                    if sliceEquals(key, "flex") { node.flex = try parseDouble() }
                    else if sliceEquals(key, "font") { node.font = try parseString() }
                    else if sliceEquals(key, "fill") { node.fill = try parseString() }
                    else if sliceEquals(key, "fillColor") { node.fillColor = try parseString() }
                    else { try skipValue() }
                case 0x67:
                    if sliceEquals(key, "gap") { node.gap = try parseDouble() }
                    else if sliceEquals(key, "gradient") { node.gradient = try parseStringArray() }
                    else if sliceEquals(key, "gradientDirection") { node.gradientDirection = try parseString() }
                    else { try skipValue() }
                case 0x68:
                    if sliceEquals(key, "height") { node.height = try parseDouble() }
                    else if sliceEquals(key, "hover") { node.hover = try parseVisualPatch() }
                    else if sliceEquals(key, "hoverHeight") { node.hoverHeight = try parseDouble() }
                    else { try skipValue() }
                case 0x69:
                    if sliceEquals(key, "id") { node.id = try parseString() }
                    else if sliceEquals(key, "icon") { node.icon = try parseString() }
                    else if sliceEquals(key, "icons") { node.icons = try parseStringArray() }
                    else { try skipValue() }
                case 0x6A:
                    if sliceEquals(key, "justify") { node.justify = try parseString() }
                    else { try skipValue() }
                case 0x6B:
                    if sliceEquals(key, "key") { node.key = try parseString() }
                    else if sliceEquals(key, "knobSize") { node.knobSize = try parseDouble() }
                    else { try skipValue() }
                case 0x6C:
                    if sliceEquals(key, "left") { node.left = try parseDouble() }
                    else if sliceEquals(key, "label") { node.label = try parseString() }
                    else if sliceEquals(key, "letterSpacing") { node.letterSpacing = try parseDouble() }
                    else if sliceEquals(key, "lineCap") { node.lineCap = try parseString() }
                    else if sliceEquals(key, "lineJoin") { node.lineJoin = try parseString() }
                    else { try skipValue() }
                case 0x6D:
                    if sliceEquals(key, "minWidth") { node.minWidth = try parseDouble() }
                    else if sliceEquals(key, "minHeight") { node.minHeight = try parseDouble() }
                    else if sliceEquals(key, "maxWidth") { node.maxWidth = try parseDouble() }
                    else if sliceEquals(key, "maxHeight") { node.maxHeight = try parseDouble() }
                    else if sliceEquals(key, "maxLines") { node.maxLines = try parseInt() }
                    else if sliceEquals(key, "monospace") { node.monospace = try parseBool() }
                    else { try skipValue() }
                case 0x6E:
                    if sliceEquals(key, "name") { node.name = try parseString() }
                    else { try skipValue() }
                case 0x6F:
                    if sliceEquals(key, "opacity") { node.opacity = try parseDouble() }
                    else if sliceEquals(key, "onClick") { node.onClick = try parseString() }
                    else if sliceEquals(key, "onRightClick") { node.onRightClick = try parseString() }
                    else if sliceEquals(key, "onScroll") { node.onScroll = try parseString() }
                    else if sliceEquals(key, "onHoverStart") { node.onHoverStart = try parseString() }
                    else if sliceEquals(key, "onHoverEnd") { node.onHoverEnd = try parseString() }
                    else if sliceEquals(key, "onChange") { node.onChange = try parseString() }
                    else if sliceEquals(key, "onCommit") { node.onCommit = try parseString() }
                    else { try skipValue() }
                case 0x70:
                    if sliceEquals(key, "paddingX") { node.paddingX = try parseDouble() }
                    else if sliceEquals(key, "paddingY") { node.paddingY = try parseDouble() }
                    else if sliceEquals(key, "padding") { node.padding = try parseDouble() }
                    else if sliceEquals(key, "press") { node.press = try parseVisualPatch() }
                    else if sliceEquals(key, "paddingTop") { node.paddingTop = try parseDouble() }
                    else if sliceEquals(key, "paddingRight") { node.paddingRight = try parseDouble() }
                    else if sliceEquals(key, "paddingBottom") { node.paddingBottom = try parseDouble() }
                    else if sliceEquals(key, "paddingLeft") { node.paddingLeft = try parseDouble() }
                    else if sliceEquals(key, "position") { node.position = try parseString() }
                    else if sliceEquals(key, "progress") { node.progress = try parseDouble() }
                    else if sliceEquals(key, "playing") { node.playing = try parseBool() }
                    else { try skipValue() }
                case 0x72:
                    if sliceEquals(key, "radius") { node.radius = try parseDouble() }
                    else if sliceEquals(key, "right") { node.right = try parseDouble() }
                    else if sliceEquals(key, "rotation") { node.rotation = try parseDouble() }
                    else { try skipValue() }
                case 0x73:
                    if sliceEquals(key, "size") { node.size = try parseDouble() }
                    else if sliceEquals(key, "spring") { node.spring = try parseSpringSpec() }
                    else if sliceEquals(key, "scale") { node.scale = try parseDouble() }
                    else if sliceEquals(key, "stroke") { node.stroke = try parseString() }
                    else if sliceEquals(key, "strokeWidth") { node.strokeWidth = try parseDouble() }
                    else if sliceEquals(key, "strokeStart") { node.strokeStart = try parseDouble() }
                    else if sliceEquals(key, "strokeEnd") { node.strokeEnd = try parseDouble() }
                    else if sliceEquals(key, "shadow") { node.shadow = try parseBool() }
                    else if sliceEquals(key, "shadowColor") { node.shadowColor = try parseString() }
                    else if sliceEquals(key, "shadowRadius") { node.shadowRadius = try parseDouble() }
                    else if sliceEquals(key, "shadowOpacity") { node.shadowOpacity = try parseDouble() }
                    else if sliceEquals(key, "shadowOffsetY") { node.shadowOffsetY = try parseDouble() }
                    else if sliceEquals(key, "showKnobOnHover") { node.showKnobOnHover = try parseBool() }
                    else if sliceEquals(key, "src") { node.src = try parseString() }
                    else { try skipValue() }
                case 0x74:
                    if sliceEquals(key, "type") {
                        let raw = try parseString()
                        guard let t = NodeType(rawValue: raw) else { throw FastJSONError.invalidType(raw) }
                        node.type = t
                    } else if sliceEquals(key, "text") { node.text = try parseString() }
                    else if sliceEquals(key, "tabular") { node.tabular = try parseBool() }
                    else if sliceEquals(key, "textAlign") { node.textAlign = try parseString() }
                    else if sliceEquals(key, "tint") { node.tint = try parseString() }
                    else if sliceEquals(key, "top") { node.top = try parseDouble() }
                    else if sliceEquals(key, "trackColor") { node.trackColor = try parseString() }
                    else { try skipValue() }
                case 0x76:
                    if sliceEquals(key, "value") { node.value = try parseDouble() }
                    else if sliceEquals(key, "viewBox") { node.viewBox = try parseDoubleArray() }
                    else { try skipValue() }
                case 0x77:
                    if sliceEquals(key, "width") { node.width = try parseDouble() }
                    else if sliceEquals(key, "weight") { node.weight = try parseString() }
                    else { try skipValue() }
                case 0x78:
                    if sliceEquals(key, "x") { node.x = try parseDouble() }
                    else if sliceEquals(key, "x1") { node.x1 = try parseDouble() }
                    else if sliceEquals(key, "x2") { node.x2 = try parseDouble() }
                    else { try skipValue() }
                case 0x79:
                    if sliceEquals(key, "y") { node.y = try parseDouble() }
                    else if sliceEquals(key, "y1") { node.y1 = try parseDouble() }
                    else if sliceEquals(key, "y2") { node.y2 = try parseDouble() }
                    else { try skipValue() }
                default:
                    try skipValue()
                }
            }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseGenericSurfaceSpec() throws -> GenericSurfaceSpec {
        try expect(0x7B)
        var s = GenericSurfaceSpec()
        if try peek() == 0x7D { idx += 1; return s }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "anchor") { s.anchor = try parseString() }
            else if sliceEquals(key, "screen") { s.screen = try parseString() }
            else if sliceEquals(key, "x") { s.x = try parseCoordValue() }
            else if sliceEquals(key, "y") { s.y = try parseCoordValue() }
            else if sliceEquals(key, "width") { s.width = try parseCoordValue() }
            else if sliceEquals(key, "height") { s.height = try parseDouble() }
            else if sliceEquals(key, "marginX") { s.marginX = try parseDouble() }
            else if sliceEquals(key, "marginY") { s.marginY = try parseDouble() }
            else if sliceEquals(key, "level") { s.level = try parseString() }
            else if sliceEquals(key, "fullscreen") { s.fullscreen = try parseBool() }
            else if sliceEquals(key, "showInFullscreen") { s.showInFullscreen = try parseBool() }
            else if sliceEquals(key, "clickThrough") { s.clickThrough = try parseClickThroughMode() }
            else if sliceEquals(key, "suppressMenuBar") { s.suppressMenuBar = try parseBool() }
            else if sliceEquals(key, "replacesDock") { s.replacesDock = try parseBool() }
            else if sliceEquals(key, "reserveSpace") { s.reserveSpace = try parseBool() }
            else if sliceEquals(key, "draggable") { s.draggable = try parseBool() }
            else if sliceEquals(key, "rememberPosition") { s.rememberPosition = try parseBool() }
            else if sliceEquals(key, "background") { s.background = try parseString() }
            else if sliceEquals(key, "borderColor") { s.borderColor = try parseString() }
            else if sliceEquals(key, "borderWidth") { s.borderWidth = try parseDouble() }
            else if sliceEquals(key, "blur") { s.blur = try parseString() }
            else if sliceEquals(key, "appearance") { s.appearance = try parseString() }
            else if sliceEquals(key, "shadow") { s.shadow = try parseBool() }
            else if sliceEquals(key, "radius") { s.radius = try parseDouble() }
            else if sliceEquals(key, "spring") { s.spring = try parseSpringSpec() }
            else if sliceEquals(key, "enter") { s.enter = try parseTransitionSpec() }
            else if sliceEquals(key, "exit") { s.exit = try parseTransitionSpec() }
            else if sliceEquals(key, "onClickOutside") { s.onClickOutside = try parseString() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return s }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseClickThroughMode() throws -> ClickThroughMode {
        let b = try peek()
        if b == 0x22 {
            let raw = try parseString().lowercased()
            switch raw {
            case "auto", "empty": return .empty
            case "true", "all": return .all
            default: return .disabled
            }
        }
        return (try parseBool()) ? .all : .disabled
    }

    private mutating func parseSurfaceDescriptor() throws -> SurfaceDescriptor {
        try expect(0x7B)
        var id = ""
        var surface: GenericSurfaceSpec?
        var root: UINode?
        if try peek() == 0x7D {
            idx += 1
            return SurfaceDescriptor(id: id)
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "id") { id = try parseString() }
            else if sliceEquals(key, "surface") { surface = try parseGenericSurfaceSpec() }
            else if sliceEquals(key, "root") { root = try parseUINode() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D {
                idx += 1
                return SurfaceDescriptor(id: id, surface: surface, root: root)
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }

    private mutating func parseSurfaceArray() throws -> [SurfaceDescriptor] {
        try expect(0x5B)
        var arr: [SurfaceDescriptor] = []
        if try peek() == 0x5D { idx += 1; return arr }
        while true {
            arr.append(try parseSurfaceDescriptor())
            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x5D { idx += 1; return arr }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseNodePatch() throws -> NodePatch {
        try expect(0x7B)
        var path: [Int] = []
        var setJSON: Data?
        var del: [String]?
        var replace: UINode?
        if try peek() == 0x7D {
            idx += 1
            return NodePatch(path: path)
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "path") { path = try parseIntArray() }
            else if sliceEquals(key, "set") { setJSON = try captureRawObject() }
            else if sliceEquals(key, "del") { del = try parseStringArray() }
            else if sliceEquals(key, "replace") { replace = try parseUINode() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D {
                idx += 1
                return NodePatch(path: path, setJSON: setJSON, del: del, replace: replace)
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }

    private mutating func parseSurfacePatch() throws -> SurfacePatch {
        try expect(0x7B)
        var id = ""
        var ops: [NodePatch] = []
        if try peek() == 0x7D {
            idx += 1
            return SurfacePatch(id: id, ops: ops)
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "id") { id = try parseString() }
            else if sliceEquals(key, "ops") {
                try expect(0x5B)
                if try peek() != 0x5D {
                    while true {
                        ops.append(try parseNodePatch())
                        let s = try peek()
                        if s == 0x2C { idx += 1 }
                        else if s == 0x5D { idx += 1; break }
                        else { throw FastJSONError.unexpectedByte(s, idx) }
                    }
                } else { idx += 1 }
            } else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return SurfacePatch(id: id, ops: ops) }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseMenuBarThemes() throws -> [MenuBarTheme] {
        try expect(0x5B)
        var arr: [MenuBarTheme] = []
        if try peek() == 0x5D { idx += 1; return arr }
        while true {
            arr.append(try parseMenuBarTheme())
            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x5D { idx += 1; return arr }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseMenuBarTheme() throws -> MenuBarTheme {
        try expect(0x7B)
        var theme = MenuBarTheme(id: "", name: "", active: false)
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if sliceEquals(key, "id") { theme.id = try parseString() }
            else if sliceEquals(key, "name") { theme.name = try parseString() }
            else if sliceEquals(key, "active") { theme.active = try parseBool() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D { idx += 1; return theme }
            else { throw FastJSONError.unexpectedByte(sep, idx) }
        }
    }

    private mutating func parseRuntimeMessage() throws -> RuntimeMessage {
        try expect(0x7B)
        var type = ""
        var surfaces: [SurfaceDescriptor]?
        var order: [String] = []
        var remove: [String] = []
        var replace: [SurfaceDescriptor] = []
        var patches: [SurfacePatch] = []
        var requestId: String?
        var output: String?
        var level: String?
        var message: String?
        var topics: [String]?
        var action = ""
        var pid: pid_t?
        var windowId: Int?
        var frame: [Double]?
        var hotkeys: [String]?
        var menuBarIcon: Bool?
        var themes: [MenuBarTheme]?
        var fullscreen: Bool?

        if try peek() == 0x7D {
            idx += 1
            return RuntimeMessage(type: type)
        }
        while true {
            let key = try parseStringSlice()
            try expect(0x3A)
            if consumeIfNull() {
            } else if sliceEquals(key, "type") { type = try parseString() }
            else if sliceEquals(key, "surfaces") { surfaces = try parseSurfaceArray() }
            else if sliceEquals(key, "order") { order = try parseStringArray() }
            else if sliceEquals(key, "remove") { remove = try parseStringArray() }
            else if sliceEquals(key, "replace") { replace = try parseSurfaceArray() }
            else if sliceEquals(key, "patches") {
                try expect(0x5B)
                if try peek() != 0x5D {
                    while true {
                        patches.append(try parseSurfacePatch())
                        let s = try peek()
                        if s == 0x2C { idx += 1 }
                        else if s == 0x5D { idx += 1; break }
                        else { throw FastJSONError.unexpectedByte(s, idx) }
                    }
                } else { idx += 1 }
            } else if sliceEquals(key, "requestId") { requestId = try parseString() }
            else if sliceEquals(key, "output") { output = try parseString() }
            else if sliceEquals(key, "level") { level = try parseString() }
            else if sliceEquals(key, "message") { message = try parseString() }
            else if sliceEquals(key, "topics") { topics = try parseStringArray() }
            else if sliceEquals(key, "hotkeys") { hotkeys = try parseStringArray() }
            else if sliceEquals(key, "menuBarIcon") { menuBarIcon = try parseBool() }
            else if sliceEquals(key, "themes") { themes = try parseMenuBarThemes() }
            else if sliceEquals(key, "fullscreen") { fullscreen = try parseBool() }
            else if sliceEquals(key, "action") { action = try parseString() }
            else if sliceEquals(key, "pid") { pid = pid_t(try parseInt()) }
            else if sliceEquals(key, "windowId") { windowId = try parseInt() }
            else if sliceEquals(key, "frame") { frame = try parseDoubleArray() }
            else { try skipValue() }

            let sep = try peek()
            if sep == 0x2C { idx += 1 }
            else if sep == 0x7D {
                idx += 1
                let patchPayload: PatchPayload? = type == "patch"
                    ? PatchPayload(order: order, remove: remove, replace: replace, patches: patches)
                    : nil
                return RuntimeMessage(
                    type: type,
                    surfaces: surfaces,
                    patch: patchPayload,
                    requestId: requestId,
                    output: output,
                    level: level,
                    message: message,
                    topics: topics,
                    windowCommand: type == "window"
                        ? WindowCommand(action: action, pid: pid, windowId: windowId, frame: frame)
                        : nil,
                    hotkeys: hotkeys,
                    menuBarIcon: menuBarIcon,
                    themes: themes,
                    fullscreen: fullscreen
                )
            } else {
                throw FastJSONError.unexpectedByte(sep, idx)
            }
        }
    }
}
