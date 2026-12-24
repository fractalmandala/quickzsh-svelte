import Foundation

enum DockGuard {
    private static let dockDomain = "com.apple.dock" as CFString
    private static let autohideKey = "autohide"
    private static let delayKey = "autohide-delay"
    private static let unreachableDelay = 1000.0

    private static var savedSettingsURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/quickzsh-svelte/dock-settings.plist")
    }

    static func setHidden(_ hidden: Bool) {
        let isHidden = FileManager.default.fileExists(atPath: savedSettingsURL.path)
        guard hidden != isHidden else { return }
        do {
            if hidden {
                try saveSettings()
                apply(autohide: true, delay: unreachableDelay)
            } else {
                let saved = NSDictionary(contentsOf: savedSettingsURL)
                apply(autohide: saved?[autohideKey], delay: saved?[delayKey])
                try FileManager.default.removeItem(at: savedSettingsURL)
            }
        } catch {
            FileHandle.standardError.write(Data("[quickzsh-svelte:error] Dock settings: \(error)\n".utf8))
        }
    }

    private static func saveSettings() throws {
        let settings = NSMutableDictionary()
        for key in [autohideKey, delayKey] {
            settings[key] = CFPreferencesCopyAppValue(key as CFString, dockDomain)
        }
        try FileManager.default.createDirectory(
            at: savedSettingsURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try settings.write(to: savedSettingsURL)
    }

    private static func apply(autohide: Any?, delay: Any?) {
        CFPreferencesSetAppValue(autohideKey as CFString, autohide as CFPropertyList?, dockDomain)
        CFPreferencesSetAppValue(delayKey as CFString, delay as CFPropertyList?, dockDomain)
        CFPreferencesAppSynchronize(dockDomain)
        let restart = Process()
        restart.executableURL = URL(fileURLWithPath: "/usr/bin/killall")
        restart.arguments = ["Dock"]
        try? restart.run()
    }
}
