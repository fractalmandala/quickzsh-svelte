import Foundation
import QuartzCore

final class RuntimeBridge {
    private let explicitEntry: String?
    private(set) var entryPath: String
    let runtimeDir: String
    let bunPath: String

    var onCommit: (([SurfaceDescriptor]) -> Void)?
    var onPatch: ((PatchPayload) -> Void)?
    var onCtlReply: ((String, String) -> Void)?
    var onLog: ((String, String) -> Void)?
    var onSubscribe: ((Set<String>) -> Void)?
    var onWindowCommand: ((WindowCommand) -> Void)?
    var onHotkeys: ((Set<String>) -> Void)?
    var onMenuBar: ((Bool, [MenuBarTheme]) -> Void)?
    var onFullscreen: ((Bool) -> Void)?

    private var process: Process?
    private var stdinPipe: Pipe?
    private var stdoutPipe: Pipe?
    private var workerGen: UInt64 = 0
    private var stopping = false
    private var launchTime: CFTimeInterval = 0
    private var restartAttempt = 0
    private var restartWork: DispatchWorkItem?

    private let decodeQueue = DispatchQueue(label: "com.quickzsh-svelte.bridge.decode", qos: .userInteractive)
    private let writeQueue = DispatchQueue(label: "com.quickzsh-svelte.bridge.write", qos: .userInteractive)
    private let encoder = JSONEncoder()

    init(explicitEntry: String?) {
        self.explicitEntry = explicitEntry
        self.entryPath = Self.resolveEntryPath(explicitEntry)
        self.runtimeDir = Self.resolveRuntimeDir()
        self.bunPath = Self.resolveBunPath()
    }

    deinit {
        stop()
    }

    func start() {
        stopping = false
        restartAttempt = 0
        launchWorker()
    }

    func reload() {
        restartWork?.cancel()
        restartWork = nil
        restartAttempt = 0
        entryPath = Self.resolveEntryPath(explicitEntry)
        launchWorker()
    }

    func stop() {
        stopping = true
        restartWork?.cancel()
        restartWork = nil
        workerGen &+= 1
        let proc = process
        let inPipe = stdinPipe
        stdoutPipe?.fileHandleForReading.readabilityHandler = nil
        process = nil
        stdinPipe = nil
        stdoutPipe = nil

        if let proc, proc.isRunning {
            if let data = try? encoder.encode(HostMessage(type: "shutdown")) {
                var line = data
                line.append(0x0A)
                try? inPipe?.fileHandleForWriting.write(contentsOf: line)
            }
            try? inPipe?.fileHandleForWriting.close()
            let deadline = Date().addingTimeInterval(0.25)
            while proc.isRunning && Date() < deadline {
                usleep(5_000)
            }
            if proc.isRunning {
                proc.terminate()
            }
        }
    }

    func send(_ message: HostMessage) {
        guard let proc = process, proc.isRunning, let pipe = stdinPipe else { return }
        writeQueue.async { [encoder] in
            guard proc.isRunning, var data = try? encoder.encode(message) else { return }
            data.append(0x0A)
            try? pipe.fileHandleForWriting.write(contentsOf: data)
        }
    }

    private func launchWorker() {
        let oldProc = process
        let oldInPipe = stdinPipe
        stdoutPipe?.fileHandleForReading.readabilityHandler = nil
        process = nil
        stdinPipe = nil
        stdoutPipe = nil
        workerGen &+= 1
        let gen = workerGen
        onSubscribe?([])
        onHotkeys?([])
        onFullscreen?(false)

        if let oldProc, oldProc.isRunning {
            writeQueue.async { [encoder] in
                if var data = try? encoder.encode(HostMessage(type: "shutdown")) {
                    data.append(0x0A)
                    try? oldInPipe?.fileHandleForWriting.write(contentsOf: data)
                }
                try? oldInPipe?.fileHandleForWriting.close()
                oldProc.terminate()
            }
        }

        let runner = URL(fileURLWithPath: runtimeDir).appendingPathComponent("runner.ts").path
        let runtimeTsconfig = URL(fileURLWithPath: runtimeDir).appendingPathComponent("tsconfig.json").path
        guard FileManager.default.fileExists(atPath: runner) else {
            onLog?("error", "Runtime runner not found at \(runner)")
            return
        }
        guard FileManager.default.isExecutableFile(atPath: bunPath) else {
            onLog?("error", "Bun runtime not found at \(bunPath)")
            return
        }

        let entryDir = URL(fileURLWithPath: entryPath).deletingLastPathComponent()
        let entryTsconfig = entryDir.appendingPathComponent("tsconfig.json").path
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: bunPath)
        var args = ["run"]
        if !FileManager.default.fileExists(atPath: entryTsconfig),
           FileManager.default.fileExists(atPath: runtimeTsconfig) {
            args.append(contentsOf: ["--tsconfig-override", runtimeTsconfig])
        }
        args.append(contentsOf: [runner, entryPath])
        proc.arguments = args
        var env = ProcessInfo.processInfo.environment
        env["QUICKZSH_SVELTE_PATCH"] = "1"
        proc.environment = env
        if FileManager.default.fileExists(atPath: entryDir.path) {
            proc.currentDirectoryURL = entryDir
        }

        let inPipe = Pipe()
        let outPipe = Pipe()
        proc.standardInput = inPipe
        proc.standardOutput = outPipe
        proc.standardError = FileHandle.standardError

        var lineBuffer = Data()
        var readOffset = 0

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let chunk = handle.availableData
            if chunk.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            guard let self else { return }
            self.decodeQueue.async { [weak self] in
                guard let self else { return }
                lineBuffer.append(chunk)
                var messages: [RuntimeMessage] = []
                while let newline = lineBuffer[readOffset...].firstIndex(of: 0x0A) {
                    if newline > readOffset {
                        let lineData = lineBuffer[readOffset..<newline]
                        do {
                            messages.append(try FastRuntimeDecoder.decodeMessage(Data(lineData)))
                        } catch {
                            messages.append(RuntimeMessage(type: "log", level: "error", message: "Failed to decode runtime message: \(error)"))
                        }
                    }
                    readOffset = newline + 1
                }
                if readOffset >= lineBuffer.count {
                    lineBuffer.removeAll(keepingCapacity: true)
                    readOffset = 0
                } else if readOffset > 8192 {
                    lineBuffer.removeSubrange(0..<readOffset)
                    readOffset = 0
                }
                guard !messages.isEmpty else { return }
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.workerGen == gen else { return }
                    for msg in messages {
                        self.dispatch(msg)
                    }
                }
            }
        }

        proc.terminationHandler = { [weak self] terminated in
            DispatchQueue.main.async {
                guard let self, self.process === terminated else { return }
                self.process = nil
                self.stdinPipe = nil
                self.stdoutPipe = nil
                guard !self.stopping else { return }
                let uptime = CACurrentMediaTime() - self.launchTime
                if uptime >= 10 {
                    self.restartAttempt = 0
                } else {
                    self.restartAttempt += 1
                }
                let delay = min(5.0, 0.5 * pow(2.0, Double(min(self.restartAttempt, 4))))
                self.onLog?("warn", "TSX runtime exited with status \(terminated.terminationStatus); restarting in \(String(format: "%.1f", delay))s")
                self.restartWork?.cancel()
                let work = DispatchWorkItem { [weak self] in
                    guard let self, !self.stopping else { return }
                    self.restartWork = nil
                    self.launchWorker()
                }
                self.restartWork = work
                DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
            }
        }

        do {
            try proc.run()
            self.launchTime = CACurrentMediaTime()
            self.process = proc
            self.stdinPipe = inPipe
            self.stdoutPipe = outPipe
        } catch {
            onLog?("error", "Failed to launch bun runtime: \(error.localizedDescription)")
        }
    }

    private func dispatch(_ msg: RuntimeMessage) {
        switch msg.type {
        case "commit":
            onCommit?(msg.surfaces ?? [])
        case "patch":
            if let patch = msg.patch {
                onPatch?(patch)
            }
        case "ctlReply":
            if let reqID = msg.requestId {
                onCtlReply?(reqID, msg.output ?? "ok")
            }
        case "log":
            onLog?(msg.level ?? "info", msg.message ?? "")
        case "reloadRequest":
            reload()
        case "subscribe":
            onSubscribe?(Set(msg.topics ?? []))
        case "hotkeys":
            onHotkeys?(Set(msg.hotkeys ?? []))
        case "menuBar":
            onMenuBar?(msg.menuBarIcon ?? true, msg.themes ?? [])
        case "fullscreen":
            onFullscreen?(msg.fullscreen ?? false)
        case "window":
            if let command = msg.windowCommand {
                onWindowCommand?(command)
            }
        default:
            break
        }
    }

    static func resolveBunPath() -> String {
        let fm = FileManager.default
        let env = ProcessInfo.processInfo.environment
        if let explicit = env["QUICKZSH_SVELTE_BUN"], fm.isExecutableFile(atPath: explicit) {
            return explicit
        }
        let bundledBun = URL(fileURLWithPath: ServiceManager.resolvedBinaryPath())
            .deletingLastPathComponent()
            .appendingPathComponent("bun")
            .path
        if fm.isExecutableFile(atPath: bundledBun) {
            return bundledBun
        }
        if let pathEnv = env["PATH"] {
            for dir in pathEnv.split(separator: ":") {
                let candidate = "\(dir)/bun"
                if fm.isExecutableFile(atPath: candidate) { return candidate }
            }
        }
        let home = fm.homeDirectoryForCurrentUser.path
        let candidates = [
            "/opt/homebrew/bin/bun",
            "\(home)/.bun/bin/bun",
            "/usr/local/bin/bun"
        ]
        for candidate in candidates where fm.isExecutableFile(atPath: candidate) {
            return candidate
        }
        return "\(home)/.bun/bin/bun"
    }

    static func resolveRuntimeDir() -> String {
        let fm = FileManager.default
        let env = ProcessInfo.processInfo.environment
        if let explicit = env["QUICKZSH_SVELTE_RUNTIME"],
           fm.fileExists(atPath: "\(explicit)/runner.ts") {
            return explicit
        }

        let exeURL = (Bundle.main.executableURL ?? URL(fileURLWithPath: CommandLine.arguments[0])).resolvingSymlinksInPath()
        let exeDir = exeURL.deletingLastPathComponent()
        let home = fm.homeDirectoryForCurrentUser.path

        var candidates: [URL] = []
        if let resourceURL = Bundle.main.resourceURL {
            candidates.append(resourceURL.appendingPathComponent("runtime"))
        }
        candidates.append(contentsOf: [
            exeDir.appendingPathComponent("../Resources/runtime").standardized,
            exeDir.appendingPathComponent("runtime"),
            exeDir.appendingPathComponent("../share/quickzsh-svelte/runtime").standardized,
            exeDir.appendingPathComponent("../../runtime").standardized,
            exeDir.appendingPathComponent("../../../runtime").standardized,
            URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent("runtime"),
            URL(fileURLWithPath: "\(home)/.local/share/quickzsh-svelte/runtime"),
            URL(fileURLWithPath: "\(home)/.config/quickzsh-svelte/.runtime")
        ])

        for dir in candidates {
            if fm.fileExists(atPath: dir.appendingPathComponent("runner.ts").path) {
                return dir.path
            }
        }
        return URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent("runtime").path
    }

    static func resolveEntryPath(_ explicit: String?) -> String {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        if let explicit, !explicit.isEmpty {
            if explicit.hasPrefix("~/") {
                return home + String(explicit.dropFirst())
            }
            if explicit.hasPrefix("/") {
                return explicit
            }
            return URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent(explicit).standardized.path
        }
        if let envPath = ProcessInfo.processInfo.environment["QUICKZSH_SVELTE_CONFIG"],
           fm.fileExists(atPath: envPath) {
            // QUICKZSH_SVELTE_CONFIG may name the entry file directly, or a
            // config directory holding shell.svelte (preferred) or a
            // legacy shell.tsx (back-compat, see below).
            var isDir: ObjCBool = false
            if fm.fileExists(atPath: envPath, isDirectory: &isDir), isDir.boolValue {
                let svelteEntry = "\(envPath)/shell.svelte"
                if fm.fileExists(atPath: svelteEntry) {
                    return svelteEntry
                }
                let legacyEntry = "\(envPath)/shell.tsx"
                if fm.fileExists(atPath: legacyEntry) {
                    return legacyEntry
                }
            }
            return envPath
        }
        let userConfig = "\(home)/.config/quickzsh-svelte/shell.svelte"
        if fm.fileExists(atPath: userConfig) {
            return userConfig
        }
        // Legacy back-compat: installs scaffolded before the Svelte port
        // have shell.tsx here. Accept it when no shell.svelte exists so
        // those configs keep running until renamed.
        let legacyUserConfig = "\(home)/.config/quickzsh-svelte/shell.tsx"
        if fm.fileExists(atPath: legacyUserConfig) {
            return legacyUserConfig
        }
        let runtimeParent = URL(fileURLWithPath: resolveRuntimeDir()).deletingLastPathComponent()
        let defaultExample = runtimeParent.appendingPathComponent("examples/shell.svelte").path
        if fm.fileExists(atPath: defaultExample) {
            return defaultExample
        }
        return userConfig
    }
}
