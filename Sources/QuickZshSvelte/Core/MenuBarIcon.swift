import AppKit

struct MenuBarTheme {
    var id: String
    var name: String
    var active: Bool
}

final class MenuBarIcon: NSObject, NSMenuDelegate {
    private static let logo = "M770 640V366L658 254H366L254 366V658L366 770H640M416 396L532 512L416 628M700 758H816"

    var themes: [MenuBarTheme] = []
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let configFolder: () -> URL
    private let isEditing: () -> Bool
    private let runCommand: ([String]) -> Void

    init(
        configFolder: @escaping () -> URL,
        isEditing: @escaping () -> Bool,
        runCommand: @escaping ([String]) -> Void
    ) {
        self.configFolder = configFolder
        self.isEditing = isEditing
        self.runCommand = runCommand
        super.init()
        statusItem.button?.image = Self.image()
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
    }

    func setVisible(_ visible: Bool) {
        statusItem.isVisible = visible
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        if !themes.isEmpty {
            let themesMenu = NSMenu()
            for theme in themes {
                addCommand(["ctl", "themes", theme.id], title: theme.name, checked: theme.active, to: themesMenu)
            }
            menu.addItem(withTitle: "Themes", action: nil, keyEquivalent: "").submenu = themesMenu
        }
        addItem("Open Config Folder", #selector(openConfigFolder), to: menu)
        addCommand(["edit"], title: "Edit Layout", checked: isEditing(), to: menu)
        menu.addItem(.separator())
        addCommand(["reload"], title: "Reload", to: menu)
        addItem("Show Log", #selector(showLog), to: menu)
        menu.addItem(.separator())
        addItem("Quit QuickZshSvelte", #selector(quit), to: menu)
    }

    @discardableResult
    private func addItem(_ title: String, _ action: Selector, to menu: NSMenu) -> NSMenuItem {
        let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
        item.target = self
        return item
    }

    private func addCommand(_ command: [String], title: String, checked: Bool = false, to menu: NSMenu) {
        let item = addItem(title, #selector(runItemCommand), to: menu)
        item.representedObject = command
        item.state = checked ? .on : .off
    }

    @objc private func runItemCommand(_ item: NSMenuItem) {
        runCommand(item.representedObject as! [String])
    }

    @objc private func openConfigFolder() {
        NSWorkspace.shared.open(configFolder())
    }

    @objc private func showLog() {
        NSWorkspace.shared.open(URL(fileURLWithPath: ServiceManager.logPath))
    }

    @objc private func quit() {
        ServiceManager.quitFromDaemon()
    }

    private static func image() -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { bounds in
            let path = SVGPathParser.fitted(SVGPathParser.parse(logo), viewBox: [160, 160, 704, 704], in: bounds)
            let context = NSGraphicsContext.current!.cgContext
            context.addPath(path)
            context.setLineWidth(1.8)
            context.strokePath()
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "QuickZshSvelte"
        return image
    }
}
