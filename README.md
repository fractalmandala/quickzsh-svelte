# quickzsh-svelte

Upstream `quickzsh`, rewritten with Svelte 5 as the authoring language, on the **unchanged-wire-protocol
quickzsh-svelte Swift host**. The hard half of upstream `quickzsh` — non-activating panels, the
retained Core Animation node tree with WindowServer springs, the flex solver,
OS monitors, CLI/service — is UI-framework-agnostic. Only the authoring
runtime that produces the node tree changes: upstream components/hook
authoring is replaced by Svelte `.svelte` / `.svelte.ts` components compiled
against a custom renderer host (`experimental.customRenderer`, following the
`gpuix-fractalsvelte` precedent), pinned to one vendored Svelte build.

Docs: [Getting Started](docs/GETTING_STARTED.md) ·
[Widgets](docs/WIDGETS.md) · [Reference](docs/REFERENCE.md) ·
[Notch island](docs/NOTCH_ISLAND.md) · [Architecture](docs/ARCHITECTURE.md)

Scope/evaluation doc this fork was built from:
`~/.pine/agents/svelter/workspace/quickzsh-svelte-scope.md` (not part of this
repo). Upstream, read-only reference: `/Users/amrit/projectguppy/quickzsh-main`.

## Authoring surface

- **Component primitives** (`Row`, `Column`, `Text`, `Icon`, `Button`, `Box`,
  `Stack`, `Spacer`, `Pill`, `Slider`, `Segmented`, `Equalizer`, `Image`,
  `Circle`, `Path`, `Line`, …) live in `runtime/primitives/*.svelte` (plus
  `Kit.svelte` for `Pill`/`Card`/`Ring`/`Bar`/`Badge`). Each `.svelte`
  component renders exactly **one** host element whose tag is the protocol
  node type (`Row.svelte` renders `<row>`); `Shell` is the one fragment
  exception, as upstream. No raw `div` + CSS inference.
- **Runes hooks are `.svelte.ts` factories**: `createClock()`,
  `createBattery(transport)`, `createScreen(transport)`, … — `$state`
  snapshot getters plus a ref-counted `subscribe()` whose return value is
  the `$effect` cleanup. Access fields through the getters
  (`battery.percent`), never by destructuring (that freezes the value).
  There are no exported `useState`/`useEffect`/`useRef`/context hooks:
  runes (`$state`, `$derived`, `$effect`, snippets) are the language now.
- **Ready-made parts** in `runtime/parts/`: `FloatBar`, `HomeBar`, `Taskbar`,
  `WorkspaceDock`, `ControlCenter`, `Welcome`, `NotchIsland` (+ tabs),
  `TaskbarPopups`, the four theme previews, colour palettes, and the
  system/taskbar-apps helpers. Barrelled by `runtime/parts/index.ts` and
  re-exported from `runtime/index.ts`.
- **Fluent builder** (`runtime/builder.ts`) for plain `.ts`: the same
  factories/methods as upstream (`pill`, `row`, `col`, `text`, `icon`, …),
  building protocol `UINode` trees directly — `build()`, `buildTree()`,
  `toSurfaceDescriptor()` (see [Reference](docs/REFERENCE.md#chainable-builder-api)).
- No `bind:`, no `transition:`/`animate:` (animation comes from the
  protocol's own `spring`/`enter`/`exit` props).
- `transport` is the runner's `SystemTransport`, handed to the entry
  component as a prop and forwarded down (`<Shell {transport}>`,
  `<FloatBar {transport}>`). Components that only need defaults substitute
  a no-op transport; the runner always supplies the real one.

## Layout map

| Path | Owner / status |
|---|---|
| `Sources/QuickZshSvelte/` | Swift host from `quickzsh-main` (11k lines), renamed to `QuickZshSvelte`; the NDJSON schema is the contract. Swift edits are the rename plus the Fix 1 scaffold/default-entry surface (`main.swift`, `Engine/RuntimeBridge.swift`, `Core/FirstOpen.swift`) and the `install.sh` AUTO_INIT check — see Swift host contract below. |
| `Package.swift` | Package/product `quickzsh-svelte`; Swift target/module `QuickZshSvelte`, sources at `Sources/QuickZshSvelte/`. |
| `docs/`, `assets/` | Docs rewritten for the Svelte port; icon renamed to `assets/QuickZshSvelte.icns`. |
| `scripts/` | Verbatim upstream mostly; the copied executable is `quickzsh-svelte` (see below). |
| `vendor/svelte-5.57.2-def99c4.tgz` | The one pinned Svelte build, copied from `gpuix-fractalsvelte/vendor/`. SHA-256 `a986c7a350885e33b84d53b5441661cf9c86267e4de78f475b134b84fc112c27`. The registry build may lack `experimental.customRenderer`; never float this. |
| `runtime/` | The Svelte runtime: `host/` (custom renderer), `primitives/`, `hooks/` (`.svelte.ts` runes factories), `components/` (Kit + Themes picker, `registries.ts` for control/hotkey/menu-bar/themes), `parts/`, `builder.ts`, `widgets.svelte` + `widgets.ts`, `windows.ts`, `wm/`, `styles/global.css`, `runner.ts` (NDJSON stdio + hot reload). |
| `runtime/protocol.ts` | The contract: `UINode` node types and `NodeStyle` fields exactly as upstream. Copied in shape unchanged. |
| `examples/` | `shell.svelte`, `custom-shell.svelte`, `hello.svelte`, `widgets/welcome.svelte`, `themes/{float,home,taskbar,workspace-dock}.svelte`. |
| `package.json`, `tsconfig.json` | Root scaffolding (see below). |

## Styling

Per component, not one global monster file:

- Classes used **across** components live in the one global file next to the
  entry (`global.css`, or the legacy `style.css` name — both are accepted
  as the global sheet): `runtime/styles/global.css` is the runtime's own
  shared sheet, currently selector-free because no class is shared yet.
- Component-specific classes live in a sibling `<Name>.css` next to
  `<Name>.svelte` (`runtime/primitives/Row.css`, `runtime/parts/FloatBar.css`,
  …), registered with the host CSS compiler on import. A sibling `.css`
  reloads like its component.
- The curated-CSS compiler (`runtime/css.ts`, adapted imports only) is
  reused: the host applies compiled declarations on element creation and on
  class change. No `<style>`-block scoping machinery.

## Swift host contract (unchanged wire protocol)

Same commit/patch/subscribe/event/system NDJSON schema as upstream
(`runtime/protocol.ts` is the contract). Events by id; patches flushed per
microtask as `patch` messages. Bun plugin compiles `.svelte` with
`experimental.customRenderer` and `.svelte.ts` via `compileModule`, ONE
pinned Svelte build (the vendored tarball).

CLI/config paths and Swift-internal identity strings are **renamed**
(config dir `~/.config/quickzsh-svelte/`, state dir
`~/Library/Application Support/quickzsh-svelte/`, runtime dir
`~/.local/share/quickzsh-svelte/runtime`, log
`~/Library/Logs/quickzsh-svelte.log`, LaunchAgent `com.quickzsh-svelte.agent`,
bundle id `com.quickzsh-svelte.app`, app `QuickZshSvelte.app`, socket/lock
`quickzsh-svelte-<uid>.sock` / `.lock`): `QUICKZSH_SVELTE_CONFIG`,
`QUICKZSH_SVELTE_BUN`, `QUICKZSH_SVELTE_RUNTIME`, `QUICKZSH_SVELTE_SIGN_IDENTITY`,
and the `quickzsh-svelte …` command surface (`start`, `stop`, `theme`, `edit`,
`ctl`, `doctor`, `service`, …). The app/product binary is `quickzsh-svelte`.

**Clean break:** the old `QUICKZSH_*` environment variables and the old
`quickzsh` config dir, LaunchAgent label, bundle id and socket/log names are
**no longer read or used** — there is no legacy fallback for branding (the
legacy `shell.tsx` *entry-file* fallback below is a file-format matter and
stays). An old upstream install is not migrated or touched; it coexists
separately under its own name and paths.

The one Swift change (Fix 1) is the scaffold/default-entry surface:
`init` copies `examples/shell.svelte` + `examples/widgets/welcome.svelte`
(plus the four theme examples) and writes `shell.svelte`; `new <name>`
defaults to `widgets/<name>.svelte` (strip `.svelte.ts`/`.svelte`/`.tsx`/`.ts`
suffixes; `--ts` still makes a `.ts` widget, `--overlay` a `.svelte`
Overlay widget); `widgets` lists `.svelte`/`.svelte.ts` plus legacy
`.tsx`/`.ts`/`.jsx`/`.js` (excluding `*.test.*`); the default entry is
`~/.config/quickzsh-svelte/shell.svelte` → legacy `shell.tsx` (back-compat) →
`examples/shell.svelte`, and `QUICKZSH_SVELTE_CONFIG` is accepted as an entry file
or a config dir (svelte preferred, legacy accepted). `doctor` reports
`shell.svelte`, else a legacy `shell.tsx` with a rename hint.

## Running tests / build

```sh
# Swift host — build the executable (product name: quickzsh-svelte)
swift build                                  # or: swift build -c release
swift package describe                       # manifest sanity check

# JS runtime
bun install                                  # installs file:./vendor/svelte-5.57.2-def99c4.tgz
bun test                                     # root script: bun test runtime/
bun run check                                # tsc --noEmit
bunx svelte-check                            # Svelte component check
```

Runtime uses **Bun**. Install dependencies with `bun install` (pnpm is not
used here). At the final verification (Fixes 1–3) the suite was **161 pass / 0 fail**
across 16 test files; see [VERIFICATION.md](VERIFICATION.md) for the
gate-by-gate record (and its still-open items).

## Parity status

Ported (upstream → here), module for module:

| Upstream surface | Here |
| --- | --- |
| Primitives (one upstream module) | `runtime/primitives/*.svelte`, one component per host element; `Shell` fragment kept |
| Kit (`Pill`/`Card`/`Ring`/`Bar`/`Badge`) | `runtime/components/Kit.svelte` (one dispatching `kind` component, re-exported under each name) |
| Themes picker | `runtime/components/Themes.svelte` + `runtime/registries.ts` |
| Parts: FloatBar, HomeBar, Taskbar, WorkspaceDock, ControlCenter, Welcome | `runtime/parts/*.svelte` |
| NotchIsland + Music/Weather/Timer/Off tabs, `NotchTab` | `runtime/parts/NotchIsland.svelte`, optional `transport`/`fetcher` props |
| TaskbarPopups (WindowList/AppMenu/StartMenu) | `runtime/parts/TaskbarPopups.svelte` |
| ThemePreviews (Float/Home/Taskbar/WorkspaceDock) | `runtime/parts/ThemePreviews.svelte`; `FloatPreview` re-exported from `FloatBar.svelte`, not duplicated |
| Hook reconciler (`useClock`, `useBattery`, …) | `runtime/hooks/*.svelte.ts` runes factories: clock, battery, screen, frontApp, audio, network, disk, systemStats, appearance, windows, taskbarApps, reservedBottom |
| Window-manager registry + ring connector | `runtime/wm/` (plain `.ts` registry in `index.ts`, runes adapter `createWindowManager`/`createFullscreenSync`/`createReservedBottom` in `windowManager.svelte.ts`) |
| Window/app control functions | `runtime/windows.ts` — transport-first `controlWindow`/`placeWindow`/`controlApp`/`requestWindowAccess(transport, …)` + `createWindowActions(transport)` |
| Fluent builder | `runtime/builder.ts` — `build()` / `buildTree()` / `toSurfaceDescriptor()` |
| Widgets mount + error cards, runner hot reload | `runtime/widgets.svelte` + `widgets.ts`, `runtime/runner.ts` |
| CSS compiler, protocol types | `runtime/css.ts`, `runtime/css-bridge.ts`, `runtime/protocol.ts` (unchanged in shape) |
| Examples: shell, custom-shell, hello, welcome widget, float/home/taskbar/workspace-dock themes | `examples/*.svelte`, `examples/widgets/welcome.svelte`, `examples/themes/*.svelte` |
| Swift host, NDJSON protocol, spring physics, flex solver | unchanged wire protocol; host renamed to `QuickZshSvelte`; Swift edits confined to the rename plus the Fix 1 scaffold/default-entry surface (see above) |

Replaced wholesale (by design, not missing): the upstream JSX factory and
its reconciler (hook state, context, dirty-subtree bailout). Svelte's
compiler + the custom-renderer host do that job; runes factories and
`runtime/registries.ts` (`registerControl`/`registerHotkeys`/`setThemes`/
`setMenuBar`) carry the semantics the reconciler hooks used to.

### Known deviations

Details in the files named; the verification record is
[VERIFICATION.md](VERIFICATION.md).

1. **No themes-folder auto-discovery.** Upstream's runner loaded every file
   in `themes/`; this runner does not. `<Themes>` takes its list as a
   `themes` prop or the `setThemes()` registry — wire them up in your shell
   (see [Getting Started](docs/GETTING_STARTED.md#make-your-own-theme)).
2. **No public `useFile`/`useCommand`/interval/context hooks.** Those
   upstream hooks were not ported as factories. `createTaskbarApps` carries
   its own internal file watcher; anything else reads files/commands from
   your own `.svelte.ts` factory.
3. **Builder trees are protocol trees.** Plain-`.ts` builders cannot
   instantiate Svelte components. `build()` returns a `UINode` with
   path-based handler ids; keep the map from `buildTree()` /
   `toSurfaceDescriptor()` to dispatch them. Surface-only fields exist only
   on the descriptor, and a surface builder nested inside a node builder
   expands to its container node only.
4. **Preview colours default.** `ThemePreviews` merges a partial `colors`
   over the canonical palette (`runtime/parts/colors.ts`), so a bare
   preview renders the default sketch; upstream required full colours.
   Passing colours is identical.
5. **Kit is one component.** `Pill`/`Card`/`Ring`/`Bar`/`Badge` are the same
   dispatching `Kit.svelte` under five barrel names — same trees, one file.
6. **Scripts/config branding (clean break).** `scripts/` copy the
   `quickzsh-svelte` binary; bundle id `com.quickzsh-svelte.app`, app name
   `QuickZshSvelte.app`, config dir `~/.config/quickzsh-svelte`, signing
   identity `QuickZshSvelte Local Signing`, and the `QUICKZSH_SVELTE_*` env
   vars are the new names. Old upstream names are no longer read; an old
   upstream install coexists separately (see Swift host contract above).

## Upstream references

- Source fork (read-only): `/Users/amrit/projectguppy/quickzsh-main`
- Custom-renderer precedent: `/Users/amrit/projectguppy/gpuix-fractalsvelte/src/{renderer.ts,plugin.ts,compile.ts,html.d.ts,style.ts}`
- Scope doc: `~/.pine/agents/svelter/workspace/quickzsh-svelte-scope.md`
