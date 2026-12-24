import Carbon.HIToolbox

final class HotkeyCenter {
    var onPress: ((String) -> Void)?

    private static let signature: OSType = 0x515A_5348
    private static let modifiers = ["cmd": cmdKey, "alt": optionKey, "ctrl": controlKey, "shift": shiftKey]
    private static let namedKeys = [
        "left": kVK_LeftArrow, "right": kVK_RightArrow, "up": kVK_UpArrow, "down": kVK_DownArrow,
        "return": kVK_Return, "escape": kVK_Escape, "space": kVK_Space, "tab": kVK_Tab,
    ]

    private struct Registration {
        let id: UInt32
        let ref: EventHotKeyRef
    }

    private var registrations: [String: Registration] = [:]
    private var nextID: UInt32 = 1
    private var eventHandler: EventHandlerRef?

    func update(_ hotkeys: Set<String>) -> [String] {
        installEventHandler()
        for (hotkey, registration) in registrations where !hotkeys.contains(hotkey) {
            UnregisterEventHotKey(registration.ref)
            registrations[hotkey] = nil
        }
        return hotkeys.filter { registrations[$0] == nil && !register($0) }
    }

    private func register(_ hotkey: String) -> Bool {
        let parts = hotkey.lowercased().split(separator: "+").map(String.init)
        guard let key = parts.last, let keyCode = Self.keyCode(for: key) else { return false }
        var modifierFlags = 0
        for name in parts.dropLast() {
            guard let flag = Self.modifiers[name] else { return false }
            modifierFlags |= flag
        }
        var ref: EventHotKeyRef?
        let id = EventHotKeyID(signature: Self.signature, id: nextID)
        let status = RegisterEventHotKey(UInt32(keyCode), UInt32(modifierFlags), id, GetApplicationEventTarget(), 0, &ref)
        guard status == noErr, let ref else { return false }
        registrations[hotkey] = Registration(id: nextID, ref: ref)
        nextID += 1
        return true
    }

    private func installEventHandler() {
        guard eventHandler == nil else { return }
        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
            var id = EventHotKeyID()
            GetEventParameter(
                event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                nil, MemoryLayout<EventHotKeyID>.size, nil, &id
            )
            Unmanaged<HotkeyCenter>.fromOpaque(context!).takeUnretainedValue().press(id.id)
            return noErr
        }, 1, &pressed, Unmanaged.passUnretained(self).toOpaque(), &eventHandler)
    }

    private func press(_ id: UInt32) {
        if let hotkey = registrations.first(where: { $0.value.id == id })?.key {
            onPress?(hotkey)
        }
    }

    private static func keyCode(for key: String) -> Int? {
        if let named = namedKeys[key] { return named }
        let source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource().takeRetainedValue()
        let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
        let layoutData = Unmanaged<CFData>.fromOpaque(property!).takeUnretainedValue()
        let layout = UnsafeRawPointer(CFDataGetBytePtr(layoutData)!).assumingMemoryBound(to: UCKeyboardLayout.self)
        for keyCode in 0...kVK_ANSI_Period {
            var deadKeys: UInt32 = 0
            var length = 0
            var characters = [UniChar](repeating: 0, count: 4)
            UCKeyTranslate(
                layout, UInt16(keyCode), UInt16(kUCKeyActionDisplay), 0, UInt32(LMGetKbdType()),
                OptionBits(kUCKeyTranslateNoDeadKeysMask), &deadKeys, characters.count, &length, &characters
            )
            if String(utf16CodeUnits: characters, count: length) == key { return keyCode }
        }
        return nil
    }
}
