import AppKit
import Darwin
import Foundation

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let explicitEntry: String?
    private let lockFD: Int32
    private var host: ShellHost?
    private var termSource: DispatchSourceSignal?
    private var intSource: DispatchSourceSignal?

    init(explicitEntry: String?, lockFD: Int32) {
        self.explicitEntry = explicitEntry
        self.lockFD = lockFD
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        let shellHost = ShellHost(explicitEntry: explicitEntry)
        self.host = shellHost
        shellHost.start()

        signal(SIGTERM, SIG_IGN)
        signal(SIGINT, SIG_IGN)
        signal(SIGPIPE, SIG_IGN)
        signal(SIGHUP, SIG_IGN)

        let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        term.setEventHandler { NSApp.terminate(nil) }
        term.resume()
        self.termSource = term

        let intr = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
        intr.setEventHandler { NSApp.terminate(nil) }
        intr.resume()
        self.intSource = intr
    }

    func applicationWillTerminate(_ notification: Notification) {
        host?.shutdown()
        if lockFD >= 0 {
            close(lockFD)
        }
    }
}

func printUsage() {
    let text = """
    quickzsh-svelte — React-like native macOS desktop shell runtime

    Usage:
      quickzsh-svelte start [path/to/shell.svelte]     Start the shell daemon in the background
      quickzsh-svelte stop                             Stop the running shell daemon
      quickzsh-svelte restart [path/to/shell.svelte]   Restart the shell daemon
      quickzsh-svelte run [path/to/shell.svelte]       Run the shell daemon in the foreground
      quickzsh-svelte reload                           Hot-reload the active shell config
      quickzsh-svelte init [dir]                       Scaffold a starter shell.svelte + tsconfig.json
      quickzsh-svelte config                           Print the config directory path
      quickzsh-svelte new <name> [--overlay|--ts]      Create a drop-in widget in widgets/<name>.svelte
      quickzsh-svelte widgets                          List drop-in widgets in the config directory
      quickzsh-svelte edit [on|off|reset [id]]         Toggle on-screen edit mode or reset positions
      quickzsh-svelte theme [id|list|toggle|...]       Switch theme or open the theme picker
      quickzsh-svelte status                           Show daemon and mounted surface status
      quickzsh-svelte doctor                           Check environment, config, daemon, and integrations
      quickzsh-svelte list                             List active surfaces
      quickzsh-svelte ctl <surface> <cmd...>           Send a command to a mounted surface/component
      quickzsh-svelte logs [-f]                        Show daemon logs
      quickzsh-svelte service install [shell.svelte]   Install and start the macOS LaunchAgent
      quickzsh-svelte service uninstall                Stop and remove the macOS LaunchAgent
      quickzsh-svelte service status                   Show LaunchAgent and daemon status
    """
    print(text)
}

func resolveConfigDir() -> String {
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    if let envPath = ProcessInfo.processInfo.environment["QUICKZSH_SVELTE_CONFIG"], !envPath.isEmpty {
        let expanded = envPath.hasPrefix("~/") ? home + String(envPath.dropFirst()) : envPath
        return URL(fileURLWithPath: expanded).deletingLastPathComponent().path
    }
    return "\(home)/.config/quickzsh-svelte"
}

func runInit(_ dirArg: String?) -> Int32 {
    let fm = FileManager.default
    let home = fm.homeDirectoryForCurrentUser.path
    let dir: String
    if let dirArg, !dirArg.isEmpty {
        dir = dirArg.hasPrefix("~/") ? home + String(dirArg.dropFirst()) : dirArg
    } else {
        dir = "\(home)/.config/quickzsh-svelte"
    }

    do {
        try fm.createDirectory(atPath: dir, withIntermediateDirectories: true)
        try fm.createDirectory(atPath: "\(dir)/widgets", withIntermediateDirectories: true)
    } catch {
        fputs("Failed to create \(dir): \(error.localizedDescription)\n", stderr)
        return 1
    }

    let runtimeDir = RuntimeBridge.resolveRuntimeDir()
    if !fm.fileExists(atPath: "\(runtimeDir)/runner.ts") {
        fputs("Warning: runtime not found at \(runtimeDir). Set QUICKZSH_SVELTE_RUNTIME or run from an installed QuickZshSvelte.app.\n", stderr)
    }
    // node_modules holding svelte/bun-types: next to the runtime sources
    // in an installed app, or beside runtime/ in a repo checkout (where
    // runtimeDir is <repo>/runtime and deps live in <repo>/node_modules).
    let runtimeNodeModules = "\(runtimeDir)/node_modules"
    let parentNodeModules = URL(fileURLWithPath: runtimeDir)
        .deletingLastPathComponent()
        .appendingPathComponent("node_modules")
        .path
    let nodeModulesDir = fm.fileExists(atPath: "\(runtimeNodeModules)/svelte/package.json")
        ? runtimeNodeModules
        : (fm.fileExists(atPath: "\(parentNodeModules)/svelte/package.json")
            ? parentNodeModules
            : runtimeNodeModules)
    // Verified against the installed layout: bun-types' entry is
    // index.d.ts (no bun-types.d.ts); svelte's root types are
    // types/index.d.ts and subpaths (compiler, store, elements, …)
    // have root-level <name>.d.ts files, with types/index.d.ts as the
    // fallback for subpaths that only re-export through it. The "types"/
    // "typeRoots" pair is what actually loads bun-types (+ @types/node,
    // which bun-types/index.d.ts references) as global types — a bare
    // "paths" entry is not consulted for type-library lookup, and from
    // a config dir outside the repo there is no ancestor node_modules
    // for the default @types walk to find. Verified empirically: with
    // paths alone, a fresh init still failed svelte-check with 99
    // errors, all missing Bun/process/Buffer/node:* globals.
    let tsconfig = """
    {
      "compilerOptions": {
        "target": "ESNext",
        "module": "ESNext",
        "moduleResolution": "bundler",
        "jsx": "react-jsx",
        "jsxImportSource": "quickzsh-svelte",
        "strict": true,
        "noEmit": true,
        "skipLibCheck": true,
        "allowImportingTsExtensions": true,
        "types": ["bun-types", "node"],
        "typeRoots": ["\(nodeModulesDir)", "\(nodeModulesDir)/@types"],
        "paths": {
          "quickzsh-svelte": ["\(runtimeDir)/index.ts"],
          "quickzsh-svelte/components": ["\(runtimeDir)/components/index.ts"],
          "quickzsh-svelte/parts": ["\(runtimeDir)/parts/index.ts"],
          "quickzsh-svelte/wm": ["\(runtimeDir)/wm/index.ts"],
          "quickzsh-svelte/*": ["\(runtimeDir)/*"],
          "bun-types": ["\(nodeModulesDir)/bun-types/index.d.ts"],
          "svelte": ["\(nodeModulesDir)/svelte/types/index.d.ts"],
          "svelte/*": ["\(nodeModulesDir)/svelte/*.d.ts", "\(nodeModulesDir)/svelte/types/*.d.ts", "\(nodeModulesDir)/svelte/types/index.d.ts"]
        }
      }
    }
    """

    let examplesDir = URL(fileURLWithPath: runtimeDir)
        .deletingLastPathComponent()
        .appendingPathComponent("examples")
        .path
    let themesTemplate = "\(examplesDir)/themes"
    let shellTemplate = "\(examplesDir)/shell.svelte"
    let welcomeTemplate = "\(examplesDir)/widgets/welcome.svelte"
    let hasTemplates = [themesTemplate, shellTemplate, welcomeTemplate].allSatisfy(fm.fileExists(atPath:))
    // Fallback only when the bundled examples/ templates are missing;
    // the normal path copies examples/shell.svelte verbatim.
    let fallbackStarter = """
    <script>
      import { Shell } from "quickzsh-svelte";
      import Widgets from "quickzsh-svelte/widgets.svelte";
    </script>

    <Shell>
      <Widgets />
    </Shell>
    """

    let starterCSS = """
    :root {
      --accent: #34d399;
      --glass: hud;
      --radius: 16px;
      --border: #ffffff1c;
      --gap: 8px;
      --pill-px: 12px;
      --pill-py: 7px;
      --card-pad: 14px;
    }
    """

    let tsconfigPath = "\(dir)/tsconfig.json"
    let shellPath = "\(dir)/shell.svelte"
    let cssPath = "\(dir)/style.css"
    let welcomePath = "\(dir)/widgets/welcome.svelte"
    do {
        if !fm.fileExists(atPath: tsconfigPath) {
            try tsconfig.write(toFile: tsconfigPath, atomically: true, encoding: .utf8)
            print("Created \(tsconfigPath)")
        } else {
            print("Kept existing \(tsconfigPath)")
        }
        let themesPath = "\(dir)/themes"
        if hasTemplates {
            if fm.fileExists(atPath: themesPath) {
                print("Kept existing \(themesPath)")
            } else {
                try fm.copyItem(atPath: themesTemplate, toPath: themesPath)
                print("Created \(themesPath)")
            }
        }
        if !fm.fileExists(atPath: shellPath) {
            if hasTemplates {
                try fm.copyItem(atPath: shellTemplate, toPath: shellPath)
                if !fm.fileExists(atPath: welcomePath) {
                    try fm.copyItem(atPath: welcomeTemplate, toPath: welcomePath)
                    print("Created \(welcomePath)")
                }
            } else {
                try (fallbackStarter + "\n").write(toFile: shellPath, atomically: true, encoding: .utf8)
            }
            print("Created \(shellPath)")
        } else {
            print("Kept existing \(shellPath)")
        }
        if !fm.fileExists(atPath: cssPath) {
            try (starterCSS + "\n").write(toFile: cssPath, atomically: true, encoding: .utf8)
            print("Created \(cssPath)")
        } else {
            print("Kept existing \(cssPath)")
        }
        print("")
        print("Config ready in \(dir)")
        print("Next: quickzsh-svelte reload | quickzsh-svelte theme | quickzsh-svelte new hello | quickzsh-svelte edit")
        return 0
    } catch {
        fputs("Failed to write config: \(error.localizedDescription)\n", stderr)
        return 1
    }
}

func isEmptyFile(_ path: String) -> Bool {
    let contents = try? String(contentsOfFile: path, encoding: .utf8)
    return contents?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == true
}

func runNewWidget(_ subArgs: [String]) -> Int32 {
    let overlay = subArgs.contains("--overlay")
    // Only the --ts flag opts into a plain .ts widget; name suffixes are
    // stripped (below) and otherwise ignored — the default is .svelte.
    let fluentTS = subArgs.contains("--ts")
    guard let rawName = subArgs.first(where: { !$0.hasPrefix("-") }), !rawName.isEmpty else {
        fputs("Usage: quickzsh-svelte new <name> [--overlay|--ts]\n", stderr)
        return 1
    }
    var cleanName = rawName
    // Longest suffix first so ".svelte.ts" strips as one unit, not ".ts".
    for suffix in [".svelte.ts", ".svelte", ".tsx", ".ts"] where cleanName.hasSuffix(suffix) {
        cleanName = String(cleanName.dropLast(suffix.count))
        break
    }
    let valid = !cleanName.isEmpty && cleanName.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_" }
    guard valid else {
        fputs("Invalid widget name '\(rawName)' (use letters, numbers, '-' or '_')\n", stderr)
        return 1
    }

    let fm = FileManager.default
    let widgetsDir = "\(resolveConfigDir())/widgets"
    let ext = (fluentTS && !overlay) ? "ts" : "svelte"
    let filePath = "\(widgetsDir)/\(cleanName).\(ext)"
    if fm.fileExists(atPath: filePath) && !isEmptyFile(filePath) {
        fputs("Widget already exists: \(filePath)\n", stderr)
        return 1
    }

    do {
        try fm.createDirectory(atPath: widgetsDir, withIntermediateDirectories: true)
    } catch {
        fputs("Failed to create \(widgetsDir): \(error.localizedDescription)\n", stderr)
        return 1
    }

    let source: String
    if overlay {
        source = """
        <script>
          import { Icon, Overlay, Text } from "quickzsh-svelte";
        </script>

        <Overlay>
          <Icon name="sparkles" size={48} color="#34d399" />
          <Text>75%</Text>
        </Overlay>
        """
    } else if fluentTS {
        source = """
        import { pill, icon, createClock } from "quickzsh-svelte";

        const clock = createClock();

        export default () =>
          pill(icon("sparkles").color("#34d399"), clock.time).at("top-right");
        """
    } else {
        source = """
        <script>
          import { createClock, Icon, Row, Text } from "quickzsh-svelte";

          const clock = createClock();
          $effect(() => clock.subscribe());
        </script>

        <Row gap={8} align="center">
          <Icon name="sparkles" size={12} color="#34d399" />
          <Text>{clock.time}</Text>
        </Row>
        """
    }

    do {
        try (source + "\n").write(toFile: filePath, atomically: true, encoding: .utf8)
        print("Created \(filePath)")
        if !overlay {
            print("It appears at the top right. Run 'quickzsh-svelte edit' to drag it somewhere else.")
        }
        return 0
    } catch {
        fputs("Failed to write \(filePath): \(error.localizedDescription)\n", stderr)
        return 1
    }
}

func runListWidgets() -> Int32 {
    let widgetsDir = "\(resolveConfigDir())/widgets"
    guard let entries = try? FileManager.default.contentsOfDirectory(atPath: widgetsDir) else {
        print("(no widgets in \(widgetsDir))")
        return 0
    }
    // .svelte/.svelte.ts are the current widget forms; legacy
    // .tsx/.ts/.jsx/.js widgets stay listed for back-compat.
    let files = entries.filter {
        [".svelte", ".svelte.ts", ".tsx", ".ts", ".jsx", ".js"].contains(where: $0.hasSuffix)
            && !$0.hasPrefix(".")
            && !$0.contains(".test.")
    }.sorted()
    if files.isEmpty {
        print("(no widgets in \(widgetsDir))")
        return 0
    }
    for file in files {
        var status = "active"
        if file.hasPrefix("_") {
            status = "disabled"
        } else if isEmptyFile("\(widgetsDir)/\(file)") {
            status = "empty"
        }
        print("\(status)\t\(widgetsDir)/\(file)")
    }
    return 0
}

func readCodesignAuthority(at appPath: String) -> String? {
    let proc = Process()
    let errPipe = Pipe()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
    proc.arguments = ["-dv", "--verbose=2", appPath]
    proc.standardOutput = FileHandle.nullDevice
    proc.standardError = errPipe
    do {
        try proc.run()
    } catch {
        return nil
    }
    let data = errPipe.fileHandleForReading.readDataToEndOfFile()
    proc.waitUntilExit()
    guard let text = String(data: data, encoding: .utf8) else { return nil }
    for line in text.split(separator: "\n") {
        if line.hasPrefix("Authority=") {
            return String(line.dropFirst("Authority=".count))
        }
    }
    return text.contains("Signature=adhoc") ? "ad-hoc" : nil
}

func readEnvKeys(at path: String) -> Set<String> {
    guard let raw = try? String(contentsOfFile: path, encoding: .utf8) else { return [] }
    var keys: Set<String> = []
    for line in raw.split(separator: "\n") {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty || trimmed.hasPrefix("#") { continue }
        guard let eq = trimmed.firstIndex(of: "=") else { continue }
        let key = trimmed[..<eq].trimmingCharacters(in: .whitespaces)
        let value = trimmed[trimmed.index(after: eq)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
        if !key.isEmpty && !value.isEmpty {
            keys.insert(key)
        }
    }
    return keys
}

func runDoctor() -> Int32 {
    let fm = FileManager.default
    let home = fm.homeDirectoryForCurrentUser.path
    var failures = 0

    let os = ProcessInfo.processInfo.operatingSystemVersion
    let osText = "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)"
    if os.majorVersion >= 14 {
        print("[ok]   macOS \(osText)")
    } else {
        print("[fail] macOS \(osText) (requires macOS 14+)")
        failures += 1
    }

    let bunPath = RuntimeBridge.resolveBunPath()
    if fm.isExecutableFile(atPath: bunPath) {
        print("[ok]   bun: \(bunPath)")
    } else {
        print("[fail] bun not found — install with: curl -fsSL https://bun.sh/install | bash")
        failures += 1
    }

    let runtimeDir = RuntimeBridge.resolveRuntimeDir()
    if fm.fileExists(atPath: "\(runtimeDir)/runner.ts") {
        print("[ok]   runtime: \(runtimeDir)")
    } else {
        print("[fail] runtime missing at \(runtimeDir) — reinstall with ./scripts/install.sh")
        failures += 1
    }

    let binDir = "\(home)/.local/bin"
    let binLink = "\(binDir)/quickzsh-svelte"
    let pathEntries = (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map(String.init)
    if fm.isExecutableFile(atPath: binLink) {
        if pathEntries.contains(binDir) {
            print("[ok]   cli: \(binLink) (on PATH)")
        } else {
            print("[warn] cli linked at \(binLink), but ~/.local/bin is not in PATH")
        }
    } else {
        print("[warn] cli symlink not found at \(binLink) — run ./scripts/install.sh")
    }

    let configDir = resolveConfigDir()
    let shellPath = "\(configDir)/shell.svelte"
    let legacyShellPath = "\(configDir)/shell.tsx"
    if fm.fileExists(atPath: shellPath) {
        print("[ok]   config: \(shellPath)")
    } else if fm.fileExists(atPath: legacyShellPath) {
        print("[warn] legacy shell.tsx found at \(legacyShellPath) — quickzsh-svelte runs .svelte entries only; rename to shell.svelte after converting imports")
    } else {
        print("[warn] no config at \(shellPath) — run: quickzsh-svelte init")
    }

    if let status = ControlServer.request(["status"]),
       let firstLine = status.split(separator: "\n").first {
        print("[ok]   daemon: \(firstLine)")
    } else {
        print("[warn] daemon is not running — run: quickzsh-svelte start (or inspect: quickzsh-svelte logs)")
    }

    let appPath = "/Applications/QuickZshSvelte.app"
    if fm.fileExists(atPath: appPath) {
        if let authority = readCodesignAuthority(at: appPath) {
            if authority == "ad-hoc" {
                print("[info] signing: ad-hoc (macOS may re-prompt permissions after rebuilds)")
            } else {
                print("[ok]   signing: \(authority)")
            }
        } else {
            print("[warn] signing: could not verify \(appPath)")
        }
    } else {
        print("[info] app: running from source (\(appPath) not installed)")
    }

    if fm.fileExists(atPath: "/Applications/ring.app/Contents/MacOS/ring") {
        print("[ok]   window manager: ring-wm detected")
    } else {
        print("[info] window manager: standalone mode (ring-wm not installed)")
    }

    let spotifyEnvCandidates = ["\(configDir)/.env", "\(home)/.config/.env"]
    let spotifyKeys: Set<String> = ["CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN"]
    if let matchedEnv = spotifyEnvCandidates.first(where: { spotifyKeys.isSubset(of: readEnvKeys(at: $0)) }) {
        print("[ok]   spotify: credentials configured in \(matchedEnv)")
    } else {
        print("[info] spotify: optional (not configured; see docs/NOTCH_ISLAND.md)")
    }

    return failures == 0 ? 0 : 1
}

func runServiceCommand(_ subArgs: [String]) -> Int32 {
    guard let action = subArgs.first else {
        return ServiceManager.serviceStatus()
    }
    switch action {
    case "install":
        return ServiceManager.installService(explicitEntry: subArgs.count > 1 ? subArgs[1] : nil)
    case "uninstall":
        return ServiceManager.uninstallService()
    case "status":
        return ServiceManager.serviceStatus()
    default:
        fputs("Unknown service command '\(action)' (expected: install, uninstall, status)\n", stderr)
        return 1
    }
}

func runDaemon(explicitEntry: String?) -> Never {
    signal(SIGPIPE, SIG_IGN)
    signal(SIGHUP, SIG_IGN)
    for fd: Int32 in 3..<64 {
        close(fd)
    }
    guard let lockFD = ControlServer.acquireInstanceLock() else {
        fputs("quickzsh-svelte is already running. Use 'quickzsh-svelte restart' or 'quickzsh-svelte stop'.\n", stderr)
        exit(1)
    }
    let app = NSApplication.shared
    let delegate = AppDelegate(explicitEntry: explicitEntry, lockFD: lockFD)
    app.delegate = delegate
    app.run()
    exit(0)
}

let args = Array(CommandLine.arguments.dropFirst().filter { !$0.hasPrefix("-psn_") })
let cmd = args.first

switch cmd {
case "-h", "--help", "help":
    printUsage()
    exit(0)
case "init":
    exit(runInit(args.count > 1 ? args[1] : nil))
case "config":
    print(resolveConfigDir())
    exit(0)
case "new":
    exit(runNewWidget(Array(args.dropFirst())))
case "widgets":
    exit(runListWidgets())
case "start":
    exit(ServiceManager.startDaemon(explicitEntry: args.count > 1 ? args[1] : nil))
case "stop", "quit":
    exit(ServiceManager.stopDaemon())
case "restart":
    exit(ServiceManager.restartDaemon(explicitEntry: args.count > 1 ? args[1] : nil))
case "logs":
    exit(ServiceManager.showLogs(follow: args.contains("-f") || args.contains("--follow")))
case "service":
    exit(runServiceCommand(Array(args.dropFirst())))
case "status", "list", "reload":
    exit(ControlServer.send([cmd!]))
case "doctor":
    exit(runDoctor())
case "edit":
    exit(ControlServer.send(args))
case "theme", "themes", "profile", "profiles":
    let sub = Array(args.dropFirst())
    exit(ControlServer.send(["ctl", "themes"] + (sub.isEmpty ? ["toggle"] : sub)))
case "ctl":
    let sub = Array(args.dropFirst())
    exit(ControlServer.send(["ctl"] + sub))
case nil where getppid() == 1:
    exit(FirstOpen.run())
case "run", nil:
    runDaemon(explicitEntry: (cmd == "run" && args.count > 1) ? args[1] : nil)
default:
    if let first = cmd, FileManager.default.fileExists(atPath: first) {
        runDaemon(explicitEntry: first)
    }
    fputs("Unknown command '\(cmd ?? "")'\n\n", stderr)
    printUsage()
    exit(1)
}
