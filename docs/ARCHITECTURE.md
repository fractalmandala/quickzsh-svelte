# Architecture

`quickzsh-svelte` splits declarative UI authoring from native macOS rendering across two processes communicating over newline-delimited JSON (NDJSON) on stdin/stdout:

1. **Svelte Runtime (`runtime/`):** Svelte 5 components compiled against a
   custom renderer host, runes hook factories (`.svelte.ts`), the curated
   CSS compiler, the fluent builder, and the `fs.watch` hot-reload runner
   executed by Bun.
2. **Native Host (`Sources/QuickZshSvelte/`):** Single-process AppKit accessory application (`NSApplication.ActivationPolicy.accessory`) built solely on Apple system frameworks (`AppKit`, `ApplicationServices`, `Carbon`, `QuartzCore`, `CoreGraphics`, `CoreText`, `CoreAudio`, `AudioToolbox`, `IOKit`, `Network`), plus optional runtime `dlopen` lookups into `SkyLight.framework`.

```text
~/.config/quickzsh-svelte/{shell.svelte, global.css, widgets/*.svelte}
        │  (Bun + Svelte custom renderer, runes hooks, curated CSS)
        ▼
  runtime/runner.ts  ◀── NDJSON stdin/stdout ──▶  RuntimeBridge (Swift)
        │  commit / patch / subscribe / hotkeys / menuBar / window / ctlReply / log / reloadRequest
        │  event / system / hotkey / ctl / reload / shutdown
        ▼                                               │
                                                   ShellHost (Swift)
                                              ┌─────────┴──────────┐
                                              ▼                    ▼
                                    GenericSurfaceController  SystemMonitor
                                    (NodeLayerTree + Flex)    (Lazy OS hooks)
```

The diagram shows the Svelte authoring layout. The host's own entry
resolution defaults to `shell.svelte` (scaffolded by `init`), then
`examples/shell.svelte` (`.svelte` entries only; `doctor` warns on a stray
legacy `shell.tsx`); `QUICKZSH_SVELTE_CONFIG`
is accepted as an entry file or a config dir — see
[README — Swift host contract](../README.md#swift-host-contract-unchanged-wire-protocol).

## Module Map

### Svelte Runtime (`runtime/`)

| File | Responsibility |
| --- | --- |
| [`runtime/index.ts`](../runtime/index.ts) | Public barrel: primitives, protocol types, CSS entry points, hook factories, the builder, and the parts barrel. (Kit/Themes, widgets and window-manager surfaces live behind their own barrels — see below.) |
| [`runtime/host/`](../runtime/host/index.ts) | Custom-renderer host (`experimental.customRenderer`): builds `UINode` trees from compiled Svelte components, mints path-based handler ids, diffs to `NodePatch`es, flushes `commit`/`patch` NDJSON. Replaces the upstream reconciler's render/diff/transport half. |
| [`runtime/plugin.ts`](../runtime/plugin.ts) + [`runtime/compile.ts`](../runtime/compile.ts) | Bun plugin: compiles `.svelte` with the custom renderer and `.svelte.ts` runes modules with `compileModule`, pinned to registry `svelte@5.63.0`; loads sibling `.css` modules. |
| [`runtime/protocol.ts`](../runtime/protocol.ts) | Shared TypeScript types for `UINode`, `GenericSurfaceSpec`, `SurfaceDescriptor`, `NodePatch`, OS snapshots, and `RuntimeMessage` / `HostMessage`. Unchanged from upstream. |
| [`runtime/hooks/`](../runtime/hooks/index.ts) | Runes system hooks as `.svelte.ts` factories: `createClock`, `createBattery`, `createScreen`, `createFrontApp`, `createAudio`, `createNetwork`, `createDisk`, `createSystemStats`, `createAppearance`, `createWindows`, plus `createTaskbarApps` and `createReservedBottom`. Each returns `$state` snapshot getters and a ref-counted `subscribe()` (the `$effect` cleanup); the hub in `transport.ts` dedupes topics/payloads into one Swift `subscribe`. Replaces the upstream reconciler hooks. |
| [`runtime/primitives/`](../runtime/primitives/Row.svelte) | One `.svelte` component per primitive (`Shell`, `Surface`, `Overlay`, `Box`, `Row`, `Column`, `Stack`, `Spacer`, `Text`, `Marquee`, `Icon`, `Button`, `Segmented`, `Slider`, `Equalizer`, `Image`, `Circle`, `Path`, `Line`), each rendering exactly one host element whose tag is the protocol node type (the fragment `<Shell>` excepted, as upstream), with shorthand prop normalization and sibling `<Name>.css` files. |
| [`runtime/components/Kit.svelte`](../runtime/components/Kit.svelte) | Theme-aware styling kit: one dispatching component (`kind="pill" \| "card" \| "ring" \| "bar" \| "badge"`), re-exported by [`runtime/components/index.ts`](../runtime/components/index.ts) as `Pill`, `Card`, `Ring`, `Bar`, `Badge`. |
| [`runtime/components/Themes.svelte`](../runtime/components/Themes.svelte) | `<Themes>`: shows the active theme, the picker, and remembers the choice. Takes its theme list as a `themes` prop or the `setThemes()` registry — there is no `themes/` folder auto-discovery in this runtime. |
| [`runtime/registries.ts`](../runtime/registries.ts) | Neutral registries the reconciler hooks used to own: themes/problems, menu-bar state (`setMenuBar`/`getMenuBar`), control handlers (`registerControl`, latest-wins, cleanup unregisters), hotkeys (`registerHotkeys`). The components barrel re-exports them; the runner dispatches inbound `ctl`/`hotkey` to them. |
| [`runtime/parts/`](../runtime/parts/index.ts) | Ready-made parts for themes: `FloatBar`, `HomeBar`, `Taskbar`, `WorkspaceDock`, `ControlCenter`, `Welcome`, `NotchIsland` + tabs, `TaskbarPopups`, `ThemePreviews` (Home/Taskbar/WorkspaceDock, plus `FloatPreview` re-exported from `FloatBar.svelte`), colour palettes (`colors.ts`), and `system.ts` / `taskbar-apps.ts` helpers. |
| [`runtime/wm/`](../runtime/wm/index.ts) | Window-manager connector interface (`types.ts`), plain-`.ts` registry (`index.ts`: `registerWindowManager`, `getWindowManager`, `setWindowManager`, ring connector seeded), and the runes adapter in `windowManager.svelte.ts` (`createWindowManager`, `createFullscreenSync`, `createReservedBottom`). Built-in `ring-wm` connector in `ring.ts`. |
| [`runtime/windows.ts`](../runtime/windows.ts) | Transport-first functions that focus, place and close other apps' windows, and hide or quit apps: `controlWindow(transport, …)`, `placeWindow`, `controlApp`, `requestWindowAccess`, plus the `createWindowActions(transport)` bundle. |
| [`runtime/css.ts`](../runtime/css.ts) + [`runtime/css-bridge.ts`](../runtime/css-bridge.ts) | Custom CSS parser, `:root` variable resolver, specificity sorter, selector matcher (`#id`, `.class`, tag, descendant, `:hover`, `:active`), and declaration compiler. `css-bridge.ts` registers the one global sheet and per-component sibling `.css` sources with live hosts. |
| [`runtime/builder.ts`](../runtime/builder.ts) | Immutable chainable builder API (`pill`, `card`, `surface`, `overlay`, `row`, `col`, …, plus `segmented`) for plain `.ts`: builds protocol `UINode` trees directly — `build()`, `buildTree()` (node + handler map), `toSurfaceDescriptor()`. It cannot instantiate Svelte components. |
| [`runtime/widgets.svelte`](../runtime/widgets.svelte) + [`runtime/widgets.ts`](../runtime/widgets.ts) | `<Widgets />`: mounts the runner-loaded `widgets/*.svelte` / `widgets/*.ts` registry (`.ts` entries are builder widgets the runner wraps into components; static snapshot at load/reload), frames bare content in a `<Pill>` (a widget's own `<Surface>` is lifted to its own descriptor and an emptied Pill frame is pruned by the host converter — Fix 2), isolates throwing widgets (`<svelte:boundary>`), and renders inline error cards. |
| [`runtime/runner.ts`](../runtime/runner.ts) | NDJSON stdio entry the Swift host spawns: loads the entry `.svelte` and `widgets/*.svelte` + builder `widgets/*.ts`, `fs.watch` debounced hot-reload (global sheet live-restyle, sibling `.css` / entry / widget remount, shared-helper `reloadRequest` worker restart), and stdin dispatch (`event`/`system`/`ctl`/`hotkey`/`reload`/`shutdown`). |

### Native macOS Host (`Sources/QuickZshSvelte/`)

Renamed to `QuickZshSvelte` (`Sources/QuickZshSvelte/`, bundle id
`com.quickzsh-svelte.app`, LaunchAgent `com.quickzsh-svelte.agent`, socket
`quickzsh-svelte-<uid>.sock`) and unchanged from upstream except the Fix 1
scaffold/default-entry surface (`main.swift` init/new/widgets/doctor,
`Engine/RuntimeBridge.swift` entry resolution, `Core/FirstOpen.swift`
configured-check) — this table otherwise stands as written there:

| File | Responsibility |
| --- | --- |
| [`Sources/QuickZshSvelte/main.swift`](../Sources/QuickZshSvelte/main.swift) | CLI entrypoint (`start`, `stop`, `restart`, `run`, `reload`, `init`, `config`, `new`, `widgets`, `edit`, `theme`, `status`, `doctor`, `list`, `ctl`, `logs`, `service`), single-instance lock, fd cleanup (`close(3..<64)`), signal handlers, and `AppDelegate`. Its `init` scaffolds `shell.svelte` + `widgets/welcome.svelte`, `new` defaults to `.svelte` widgets, and `widgets` lists `.svelte`/`.svelte.ts` plus legacy extensions (Fix 1). |
| [`Sources/QuickZshSvelte/Core/FirstOpen.swift`](../Sources/QuickZshSvelte/Core/FirstOpen.swift) | Setup when the app is opened from Finder: checks, starter config, the `quickzsh-svelte` command and the LaunchAgent. |
| [`Sources/QuickZshSvelte/Core/ServiceManager.swift`](../Sources/QuickZshSvelte/Core/ServiceManager.swift) | Background daemon startup/shutdown, log viewer, and LaunchAgent (`com.quickzsh-svelte.agent`) installation with deterministic `PATH`. |
| [`Sources/QuickZshSvelte/Core/ControlServer.swift`](../Sources/QuickZshSvelte/Core/ControlServer.swift) | Single-instance `flock` lock and non-blocking Unix domain socket (`$TMPDIR/quickzsh-svelte-$UID.sock`) for CLI IPC. |
| [`Sources/QuickZshSvelte/Core/MenuBarIcon.swift`](../Sources/QuickZshSvelte/Core/MenuBarIcon.swift) | The menu bar icon and its menu. |
| [`Sources/QuickZshSvelte/Core/HotkeyCenter.swift`](../Sources/QuickZshSvelte/Core/HotkeyCenter.swift) | System-wide shortcuts registered via `registerHotkeys`. |
| [`Sources/QuickZshSvelte/Core/DockGuard.swift`](../Sources/QuickZshSvelte/Core/DockGuard.swift) | Hides the Dock for `replacesDock` and puts its settings back. |
| [`Sources/QuickZshSvelte/Core/Spring.swift`](../Sources/QuickZshSvelte/Core/Spring.swift) | `SpringConfig` (`CASpringAnimation` factory + RK4 `SpringValue`), `SpringColor`, and `CADisplayLink`-backed `DisplayClock`. |
| [`Sources/QuickZshSvelte/Core/Geometry.swift`](../Sources/QuickZshSvelte/Core/Geometry.swift) | `NotchMetrics`, `IslandPalette` (tokens + hex/rgba parsing), `IslandFont`, and `PillShape` constant-topology cubic-Bezier path builder. |
| [`Sources/QuickZshSvelte/Core/Layers.swift`](../Sources/QuickZshSvelte/Core/Layers.swift) | Core Animation primitives (`CrispTextLayer` with CoreText cluster ellipsis truncation, `MarqueeTextLayer`, `SymbolButtonLayer`, `PresetPillLayer`, `SegmentedLayer`, `EqualizerLayer`, `SliderLayer`). |
| [`Sources/QuickZshSvelte/Core/FullscreenSpace.swift`](../Sources/QuickZshSvelte/Core/FullscreenSpace.swift) | Runtime-loaded SkyLight query (`SLSManagedDisplayGetCurrentSpace` / `SLSSpaceGetType`) to detect native macOS full-screen Spaces per display. |
| [`Sources/QuickZshSvelte/Core/MenuBarGuard.swift`](../Sources/QuickZshSvelte/Core/MenuBarGuard.swift) | Runtime-loaded SkyLight `SLSSetMenuBarInsetAndAlpha` wrapper with Control Center visibility probing for surfaces using `suppressMenuBar`. |
| [`Sources/QuickZshSvelte/Engine/NodeTree.swift`](../Sources/QuickZshSvelte/Engine/NodeTree.swift) | Wire schema (`UINode`, `SurfaceDescriptor`, `GenericSurfaceSpec`, `CoordValue`, OS snapshots, `RuntimeMessage`, `HostMessage`) and zero-copy `FastRuntimeDecoder`. |
| [`Sources/QuickZshSvelte/Engine/FlexLayout.swift`](../Sources/QuickZshSvelte/Engine/FlexLayout.swift) | Pure Swift 2-pass intrinsic-measure and flex/stack layout solver in flipped top-left coordinates. |
| [`Sources/QuickZshSvelte/Engine/SVGPath.swift`](../Sources/QuickZshSvelte/Engine/SVGPath.swift) | Cached SVG path data parser (`M/L/H/V/C/S/Q/T/Z`) and `viewBox` transform fitter for `<Path>`. |
| [`Sources/QuickZshSvelte/Engine/NodeLayerTree.swift`](../Sources/QuickZshSvelte/Engine/NodeLayerTree.swift) | Retained Core Animation node reconciler (keyed layer reuse, WindowServer `CASpringAnimation` transitions, nested hover/press chains, concave `earRadius` `ConcavePillLayer`, single-pass live-bounds hit-testing, async image cache). |
| [`Sources/QuickZshSvelte/Engine/SnapGuides.swift`](../Sources/QuickZshSvelte/Engine/SnapGuides.swift) | Edit-mode 7 pt snapping math and overlay guide/home-outline panel. |
| [`Sources/QuickZshSvelte/Engine/GenericSurface.swift`](../Sources/QuickZshSvelte/Engine/GenericSurface.swift) | Non-activating borderless `NSPanel` manager (`SurfacePanel`, multi-screen targeting, anchoring, percentage window widths, edit-mode dragging & position persistence, `"auto"` transparent click-through, `onClickOutside` global/local click monitors, fullscreen-space visibility sync). |
| [`Sources/QuickZshSvelte/Engine/RuntimeBridge.swift`](../Sources/QuickZshSvelte/Engine/RuntimeBridge.swift) | Spawns and supervises the Bun worker (`--tsconfig-override`, exponential backoff restart up to 5 s, resets subscriptions on reload) and streams NDJSON messages. |
| [`Sources/QuickZshSvelte/Engine/ShellHost.swift`](../Sources/QuickZshSvelte/Engine/ShellHost.swift) | Reconciles mounted surfaces across commits/patches, manages edit mode and error toasts, and routes `quickzsh-svelte ctl` commands with a 1.5 s reply timeout. |
| [`Sources/QuickZshSvelte/Services/SystemMonitor.swift`](../Sources/QuickZshSvelte/Services/SystemMonitor.swift) | Lazy native OS/hardware monitors (`frontApp`, `battery`, `system`, `screen`, `disk`, `network`, `audio`, `appearance`, `windows`). |
| [`Sources/QuickZshSvelte/Services/WindowMonitor.swift`](../Sources/QuickZshSvelte/Services/WindowMonitor.swift) | Other apps' windows through Accessibility: the list for `createWindows(transport)`, window and app actions, and keeping windows clear of `reserveSpace` bars. |

## Wire Protocol

Unchanged from upstream. Messages travel as single-line JSON frames over Bun's `stdout` / `stdin`:

- **Runtime → Host (`RuntimeMessage`):**
  - `commit`: Full snapshot of mounted `SurfaceDescriptor`s.
  - `patch`: Incremental `order`, `remove`, `replace`, and per-surface `NodePatch` operations applied directly against retained `NodeLayerTree` nodes when possible.
  - `subscribe`: Active `SystemMonitor` topics currently used by mounted hook factories (cleared on worker reload so re-subscriptions push fresh snapshots immediately).
  - `menuBar`: Whether to show the menu bar icon, and the themes to list in its menu.
  - `hotkeys`: The system-wide shortcuts to register.
  - `window`: An action on another app or its window, such as focus, place or quit.
  - `ctlReply`: Response string for a `quickzsh-svelte ctl` request.
  - `log`: Structured runtime diagnostics forwarded to `stderr`; `level: "error"` also surfaces a bottom-right error toast.
  - `reloadRequest`: Requests a clean worker restart when shared helpers or `quickzsh-svelte reload` trigger a full reload.
- **Host → Runtime (`HostMessage`):**
  - `event`: Native pointer/control callbacks (`onClick`, `onRightClick`, `onScroll`, `onHoverStart`, `onHoverEnd`, `onChange`, `onCommit`, `onClickOutside`) referenced by handler id.
  - `system`: Snapshot pushed by `SystemMonitor` for a subscribed topic.
  - `hotkey`: A registered shortcut was pressed.
  - `ctl`: Control arguments routed to a `registerControl` handler.
  - `reload` / `shutdown`: Lifecycle signals.

## Hot Reload & Process Supervision

`runtime/runner.ts` watches the entry directory recursively with a 15 ms debounce:

- **Global stylesheet only** (`global.css`, or legacy `style.css`, next to the entry): re-registers the sheet in-process and forces a flush — all runes state survives.
- **A component's sibling `.css`:** remounts like its component, so the sheet re-registers on import.
- **Top-level `widgets/*.svelte`:** re-imports only the changed widget files (cache-busted) into the widgets registry and remounts. That widget's `$state` resets and the others keep theirs. If a file can't load, its last working component stays on screen beside an error card.
- **The entry `.svelte`:** recompiles and remounts in-process (resetting state); a compile error keeps the last working mount plus an error card.
- **Shared files (other `.svelte.ts`/`.ts` helpers, theme components) or `quickzsh-svelte reload`:** Sends `reloadRequest`, causing `RuntimeBridge` to tear down the worker, reset `SystemMonitor` subscriptions, and spawn a fresh Bun process.

If the Bun worker exits unexpectedly, `RuntimeBridge` restarts it automatically with exponential backoff (`0.5 s` up to `5.0 s`).

## Spring Physics & Render Efficiency

Geometry (`bounds`, `position`, `cornerRadius`), `opacity`, `transform`, `shadowOpacity`, `shadowPath`, and concave `earRadius` `PillShape` paths animate directly inside WindowServer via `CASpringAnimation` seeded from `presentation()` values with zero CPU ticks.

Frame-driven effects (RGB-preserving color interpolation, delayed `enter`/`exit` patches, ambient `animate` loops, marquee scrolling, equalizer bars, and slider/segmented drag physics) use 2-substep 4th-order Runge-Kutta (RK4) `SpringValue` stepping driven by `CADisplayLink` batched into one `CATransaction` per frame. When all CPU-driven effects settle, `DisplayClock.stop()` halts the `CADisplayLink` so idle surfaces consume 0% CPU.

| Preset | Stiffness (`k`) | Damping (`c`) | Typical use |
| --- | --- | --- | --- |
| `open` | `420` | `29` | Expanding surfaces and gliding shared elements |
| `close` | `480` | `44` | Collapsing surfaces (critically damped) |
| `snappy` | `560` | `35` | Hover highlights, opacity fades, mode indicator |
| `crisp` | `650` | `42` | Button press bounce, slider knob drag scale |
| `soft` | `300` | `30` | Equalizer envelope and softer transitions |
| `bouncy` | `380` | `19` | Playful overshoot |
| `gentle` | `200` | `26` | Slow, calm transitions |
| `wobbly` | `260` | `13` | Pronounced spring oscillation |
| `none` | — | — | Instant update without animation |

Custom springs are also supported via `{ duration, bounce }` (converted to `(stiffness, damping)`) or explicit `{ stiffness, damping }`.

## Window Geometry, Spaces & Private API Boundaries

- **Non-activating panels:** Every surface runs in a `SurfacePanel` (`NSPanel` with `[.borderless, .nonactivatingPanel]`, `canBecomeKey = false`, `canBecomeMain = false`, and `[.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]`), so widgets stay available across Spaces without interrupting focus or keyboard input in active apps.
- **Screen targeting & sizing:** Surfaces support `"main"`, `"primary"`, `"builtin"`, and `"all"` screens, named anchors, point/percentage `[x, y]` coordinates, percentage `width` (e.g., `"100%"`), and automatic re-anchoring on `NSApplication.didChangeScreenParametersNotification`.
- **Opening:** Windows reach their final size and position without bouncing past them, whatever `spring` they use. macOS can't draw outside a window, so a bounce would cut off its edges.
- **Private APIs:** `FullscreenSpace` and `MenuBarGuard` resolve private `SkyLight.framework` functions dynamically via `dlopen`/`dlsym`. Because lookup is dynamic and nil-guarded, missing symbols on future macOS versions degrade cleanly without crashing the host.

## Testing & Verification Boundaries

- **Automated (`bun test`):** `runtime/` carries one suite per ported area — host/renderer (`host.test.ts`), primitives (`primitives.test.ts`), components + registries (`components.test.ts`), runner/ctl/hotkey wiring (`runner.test.ts`), widgets loader (`widgets.test.ts`), runes hooks (`hooks.test.ts`), window manager (`wm.test.ts`), builder (`builder.test.ts`), and the parts (float, homebar, taskbar, dock, notch, previews, welcome, foundations). `bunx tsc --noEmit` and `bunx svelte-check` gate the types. See [../VERIFICATION.md](../VERIFICATION.md) for the recorded gate runs.
- **Manual:** Native AppKit/Core Animation rendering, multi-display percentage widths, edit-mode snapping, macOS Space transitions, and TCC permission prompts (`Bluetooth`, `Apple Events`) have no automated test harness and are verified on macOS hardware.
