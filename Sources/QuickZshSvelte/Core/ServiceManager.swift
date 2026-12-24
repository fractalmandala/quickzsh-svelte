import AppKit
import Darwin

enum ServiceManager {
    static let label = "com.quickzsh-svelte.agent"

    static var domainTarget: String { "gui/\(getuid())" }
    static var serviceTarget: String { "\(domainTarget)/\(label)" }

    static var homeDir: String {
        FileManager.default.homeDirectoryForCurrentUser.path
    }

    static var plistPath: String {
        "\(homeDir)/Library/LaunchAgents/\(label).plist"
    }

    static var logPath: String {
        "\(homeDir)/Library/Logs/quickzsh-svelte.log"
    }

    static func resolvedBinaryPath() -> String {
        if let url = Bundle.main.executableURL {
            return url.resolvingSymlinksInPath().path
        }
        return URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().path
    }

    static func isServiceInstalled() -> Bool {
        FileManager.default.fileExists(atPath: plistPath)
    }

    static func isServiceLoaded() -> Bool {
        runLaunchctl(["print", serviceTarget], quiet: true) == 0
    }

    static func installService(explicitEntry: String?) -> Int32 {
        let fm = FileManager.default
        let agentsDir = "\(homeDir)/Library/LaunchAgents"
        let logsDir = "\(homeDir)/Library/Logs"
        do {
            try fm.createDirectory(atPath: agentsDir, withIntermediateDirectories: true)
            try fm.createDirectory(atPath: logsDir, withIntermediateDirectories: true)
        } catch {
            fputs("Failed to create service directories: \(error.localizedDescription)\n", stderr)
            return 1
        }

        var programArgs = [resolvedBinaryPath(), "run"]
        if let explicitEntry, !explicitEntry.isEmpty {
            programArgs.append(RuntimeBridge.resolveEntryPath(explicitEntry))
        }

        let pathEnv = [
            "/opt/homebrew/bin",
            "\(homeDir)/.local/bin",
            "\(homeDir)/.bun/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin"
        ].joined(separator: ":")

        let plist: [String: Any] = [
            "Label": label,
            "ProgramArguments": programArgs,
            "EnvironmentVariables": [
                "LANG": "en_US.UTF-8",
                "PATH": pathEnv
            ],
            "RunAtLoad": true,
            "KeepAlive": true,
            "ProcessType": "Interactive",
            "StandardOutPath": logPath,
            "StandardErrorPath": logPath
        ]

        do {
            let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
            try data.write(to: URL(fileURLWithPath: plistPath), options: .atomic)
        } catch {
            fputs("Failed to write \(plistPath): \(error.localizedDescription)\n", stderr)
            return 1
        }

        if isServiceLoaded() {
            _ = runLaunchctl(["bootout", serviceTarget], quiet: true)
            _ = waitUntilStopped(timeout: 2.5)
        }
        if ControlServer.isDaemonRunning() {
            _ = ControlServer.request(["stop"])
            _ = waitUntilStopped(timeout: 2.5)
        }

        let rc = runLaunchctl(["bootstrap", domainTarget, plistPath], quiet: false)
        guard rc == 0 else {
            fputs("launchctl bootstrap failed (exit \(rc))\n", stderr)
            return 1
        }

        print("Installed LaunchAgent: \(plistPath)")
        if let status = waitUntilReady(timeout: 6.0) {
            print(status, terminator: "")
            return 0
        }
        fputs("LaunchAgent loaded, waiting for daemon failed — check 'quickzsh-svelte logs'\n", stderr)
        return 1
    }

    static func uninstallService() -> Int32 {
        if isServiceLoaded() {
            _ = runLaunchctl(["bootout", serviceTarget], quiet: true)
            _ = waitUntilStopped(timeout: 2.5)
        }
        if FileManager.default.fileExists(atPath: plistPath) {
            do {
                try FileManager.default.removeItem(atPath: plistPath)
                print("Removed LaunchAgent: \(plistPath)")
            } catch {
                fputs("Failed to remove \(plistPath): \(error.localizedDescription)\n", stderr)
                return 1
            }
        } else {
            print("LaunchAgent not installed")
        }
        return 0
    }

    static func startDaemon(explicitEntry: String?) -> Int32 {
        if ControlServer.isDaemonRunning() {
            print("quickzsh-svelte is already running")
            if let status = ControlServer.request(["status"]) {
                print(status, terminator: "")
            }
            return 0
        }

        if explicitEntry == nil && isServiceInstalled() {
            let rc: Int32
            if isServiceLoaded() {
                rc = runLaunchctl(["kickstart", serviceTarget], quiet: false)
            } else {
                rc = runLaunchctl(["bootstrap", domainTarget, plistPath], quiet: false)
            }
            guard rc == 0 else {
                fputs("Failed to start LaunchAgent (exit \(rc))\n", stderr)
                return 1
            }
        } else {
            guard spawnDetached(explicitEntry: explicitEntry) else {
                return 1
            }
        }

        if let status = waitUntilReady(timeout: 6.0) {
            print(status, terminator: "")
            return 0
        }
        fputs("quickzsh-svelte started but did not respond in time — check 'quickzsh-svelte logs'\n", stderr)
        return 1
    }

    static func stopDaemon() -> Int32 {
        let wasLoaded = isServiceLoaded()
        let wasRunning = ControlServer.isDaemonRunning()
        if !wasLoaded && !wasRunning {
            print("quickzsh-svelte is not running")
            return 0
        }

        if wasLoaded {
            _ = runLaunchctl(["bootout", serviceTarget], quiet: true)
            if waitUntilStopped(timeout: 2.5) {
                print("ok stop")
                return 0
            }
        }

        if ControlServer.isDaemonRunning() {
            _ = ControlServer.request(["stop"])
            if waitUntilStopped(timeout: 2.5) {
                print("ok stop")
                return 0
            }
            fputs("Timed out waiting for quickzsh-svelte to stop\n", stderr)
            return 1
        }

        print("ok stop")
        return 0
    }

    static func quitFromDaemon() {
        let bootout = Process()
        bootout.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        bootout.arguments = ["bootout", serviceTarget]
        bootout.terminationHandler = { _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        try? bootout.run()
    }

    static func restartDaemon(explicitEntry: String?) -> Int32 {
        if isServiceLoaded() || ControlServer.isDaemonRunning() {
            let rc = stopDaemon()
            guard rc == 0 else { return rc }
        }
        return startDaemon(explicitEntry: explicitEntry)
    }

    static func serviceStatus() -> Int32 {
        let installed = isServiceInstalled()
        let loaded = isServiceLoaded()
        print("service=\(label) installed=\(installed) loaded=\(loaded)")
        print("plist=\(plistPath)")
        print("log=\(logPath)")
        if let status = ControlServer.request(["status"]) {
            print(status, terminator: "")
            return 0
        }
        print("daemon=stopped")
        return 0
    }

    static func showLogs(follow: Bool) -> Int32 {
        guard FileManager.default.fileExists(atPath: logPath) else {
            fputs("No log file at \(logPath)\n", stderr)
            return 1
        }
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/tail")
        proc.arguments = follow ? ["-n", "80", "-f", logPath] : ["-n", "80", logPath]
        proc.standardInput = FileHandle.standardInput
        proc.standardOutput = FileHandle.standardOutput
        proc.standardError = FileHandle.standardError
        do {
            try proc.run()
            proc.waitUntilExit()
            return proc.terminationStatus
        } catch {
            fputs("Failed to read logs: \(error.localizedDescription)\n", stderr)
            return 1
        }
    }

    private static func spawnDetached(explicitEntry: String?) -> Bool {
        let fm = FileManager.default
        let logsDir = "\(homeDir)/Library/Logs"
        try? fm.createDirectory(atPath: logsDir, withIntermediateDirectories: true)
        if !fm.fileExists(atPath: logPath) {
            fm.createFile(atPath: logPath, contents: nil)
        }

        guard let logHandle = FileHandle(forWritingAtPath: logPath) else {
            fputs("Failed to open log file \(logPath)\n", stderr)
            return false
        }
        logHandle.seekToEndOfFile()
        let nullIn = FileHandle(forReadingAtPath: "/dev/null")

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: resolvedBinaryPath())
        var args = ["run"]
        if let explicitEntry, !explicitEntry.isEmpty {
            args.append(RuntimeBridge.resolveEntryPath(explicitEntry))
        }
        proc.arguments = args
        proc.standardInput = nullIn
        proc.standardOutput = logHandle
        proc.standardError = logHandle

        do {
            try proc.run()
            return true
        } catch {
            fputs("Failed to spawn quickzsh-svelte: \(error.localizedDescription)\n", stderr)
            return false
        }
    }

    private static func waitUntilReady(timeout: TimeInterval) -> String? {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let status = ControlServer.request(["status"]), !status.isEmpty {
                return status
            }
            usleep(5_000)
        }
        return nil
    }

    private static func waitUntilStopped(timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if !ControlServer.isDaemonRunning() {
                return true
            }
            usleep(5_000)
        }
        return !ControlServer.isDaemonRunning()
    }

    private static func runLaunchctl(_ args: [String], quiet: Bool) -> Int32 {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        proc.arguments = args
        if quiet {
            let devNull = FileHandle(forWritingAtPath: "/dev/null")
            proc.standardOutput = devNull
            proc.standardError = devNull
        }
        do {
            try proc.run()
            proc.waitUntilExit()
            return proc.terminationStatus
        } catch {
            return 1
        }
    }
}
