import AppKit

enum FirstOpen {
    struct Problem: Error {
        let title: String
        let detail: String
        var command: String?
    }

    static func run() -> Int32 {
        do {
            try checkRequirements(bundlePath: Bundle.main.bundlePath, bunPath: RuntimeBridge.resolveBunPath())
            try setUp()
            return 0
        } catch let problem as Problem {
            show(problem)
        } catch {
            show(Problem(title: "QuickZshSvelte couldn't finish setting up", detail: error.localizedDescription))
        }
        return 1
    }

    static func checkRequirements(bundlePath: String, bunPath: String) throws {
        if bundlePath.hasPrefix("/Volumes/") || bundlePath.contains("/AppTranslocation/") {
            throw Problem(
                title: "Move QuickZshSvelte to Applications first",
                detail: "Drag QuickZshSvelte into the Applications folder, then open it from there."
            )
        }
        if !FileManager.default.isExecutableFile(atPath: bunPath) {
            throw Problem(
                title: "QuickZshSvelte needs Bun",
                detail: "Bun runs your theme and widget files. Copy the command, run it in Terminal, then open QuickZshSvelte again.",
                command: "curl -fsSL https://bun.sh/install | bash"
            )
        }
    }

    private static func setUp() throws {
        let fileManager = FileManager.default
        let configDir = resolveConfigDir()
        let shellSvelte = "\(configDir)/shell.svelte"
        let legacyShell = "\(configDir)/shell.tsx"
        if !fileManager.fileExists(atPath: shellSvelte),
           fileManager.fileExists(atPath: legacyShell) {
            // Only a legacy entry: do not silently init over it (that
            // would scaffold a second shell next to it). Surface the
            // migration instead — doctor reports the same warning.
            throw Problem(
                title: "QuickZshSvelte found a legacy shell.tsx",
                detail: "legacy shell.tsx found at \(legacyShell) — quickzsh-svelte runs .svelte entries only; rename to shell.svelte after converting imports"
            )
        }
        if !fileManager.fileExists(atPath: shellSvelte), runInit(configDir) != 0 {
            throw Problem(title: "QuickZshSvelte couldn't create its config folder", detail: configDir)
        }

        let commandDir = "\(ServiceManager.homeDir)/.local/bin"
        let commandPath = "\(commandDir)/quickzsh-svelte"
        if !fileManager.fileExists(atPath: commandPath) {
            try fileManager.createDirectory(atPath: commandDir, withIntermediateDirectories: true)
            try? fileManager.removeItem(atPath: commandPath)
            try fileManager.createSymbolicLink(
                atPath: commandPath,
                withDestinationPath: ServiceManager.resolvedBinaryPath()
            )
        }

        if ServiceManager.installService(explicitEntry: nil) != 0 {
            throw Problem(title: "QuickZshSvelte didn't start", detail: "The log is at \(ServiceManager.logPath).")
        }
    }

    private static func show(_ problem: Problem) {
        NSApplication.shared.setActivationPolicy(.accessory)
        NSApplication.shared.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = problem.title
        alert.informativeText = problem.detail
        guard let command = problem.command else {
            alert.runModal()
            return
        }
        alert.addButton(withTitle: "Copy Command")
        alert.addButton(withTitle: "Close")
        if alert.runModal() == .alertFirstButtonReturn {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(command, forType: .string)
        }
    }
}
