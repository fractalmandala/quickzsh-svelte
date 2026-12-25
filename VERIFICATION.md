# VERIFICATION — quickzsh-svelte final parity verification (Task V + Task Z + Task AB independent verify)

Date: 2026-12-25 (Asia/Calcutta). Upstream read-only reference:
`/Users/amrit/projectguppy/quickzsh-main`. Ours:
`/Users/amrit/fractaldesign/packages/quickzsh-svelte`. Headless only (no computer /
browser_show used). Originally rewritten in Task V so every claim matched
the outputs pasted below; Task Z (this update) reran every check after
Fixes 1–3 landed (Tasks W/X/Y), moved those three gaps to
fixed-with-evidence (§7), made the docs match the code (README +
`docs/*.md`), and updated the still-open list (§6). No code fix was
needed for a regressed check in this run; docs-only edits are named in §7.
Task AB independently re-ran all gates after Task AA's 36-warning fix
(§1.1–§1.4) and removed the now-closed warnings item from §6; no
numbers in AA's recount were wrong, and no code fix was needed.
Task AG (final verification after the clean-break branding rename,
Tasks AC–AF) re-ran every gate (§1.1–§1.4 + §8), the built-binary
smokes in `/tmp/qz-ag/smoke`, the `/tmp` app bundle, and the full
`quickzsh` grep audit (§8.3): branding is fixed-with-evidence (§8),
one minimal fix was needed (the `quickzshHTML` type namespace →
`quickzshSvelteHTML`, §8.4), and §6's still-open list now holds only
the no-live-Swift-host-run residual.

## 1. Checks run (verbatim tails)

### 1.1 `bun test runtime/`

```
(pass) taskbar-apps mergeApps/openPath > empty pins: all running, unpinned; running input not mutated [0.01ms]
(pass) taskbar-apps mergeApps/openPath > openPath spawns `open` with all paths [0.02ms]
(pass) windows.ts actions > standalone transport-first functions send the upstream wire shape [0.04ms]
(pass) windows.ts actions > createWindowActions binds one transport [0.01ms]
(pass) createReservedBottom > subscribe applies setSpace(0, height), setHeight re-applies, cleanup clears [0.17ms]
(pass) createReservedBottom > no connector: keepWindowsClear true, setSpace is a safe no-op [0.04ms]
(pass) createTaskbarApps > pins file + running apps merge; togglePin persists and re-reads [5.55ms]
(pass) createTaskbarApps > absent pins file falls back to (injected) Dock apps [0.42ms]
(pass) ControlCenter standalone > mounts as the control-center surface with upstream panel contents [1.66ms]

runtime/parts/welcome.test.ts:
(pass) readProgress / isOwnTheme (temp dirs) > empty setup: nothing done [0.93ms]
(pass) readProgress / isOwnTheme (temp dirs) > active-theme file → choseTheme; positions.json key → movedCard [1.83ms]
(pass) readProgress / isOwnTheme (temp dirs) > isOwnTheme: shipped stems, dot/underscore, ext rules, unedited copy [1.51ms]
(pass) readProgress / isOwnTheme (temp dirs) > STARTING_COLOR is upstream's #34d399
(pass) Welcome card > mounts the guide: title, first incomplete step open, 0 of 5 done [2.54ms]
(pass) Welcome card > clicking a step opens its instructions (incl. the .svelte copy line) [3.99ms]
(pass) Welcome card > a changed colour marks step 2 done (1 of 5) [3.77ms]
(pass) Welcome card > Skip → Good to know rows + hide note; Hide renames the widget file [14.62ms]
(pass) Welcome card > the poll picks up a moved card (positions.json appears → 1 of 5 done) [60.60ms]

 161 pass
 0 fail
 1213 expect() calls
Ran 161 tests across 16 files. [8.26s]
```

161 pass / 0 fail / 1213 expect() calls across 16 files (Task Z rerun;
+4 tests over Task V's 157 — the Fix 2 host cases and the Fix 3
dock no-connector case).

### 1.2 `bunx tsc --noEmit`

```
(no output)
EXIT:0
```

### 1.3 `bunx svelte-check`

```
svelte-check found 0 errors and 0 warnings
EXIT:0
```

0 warnings (Task AA recount: was 36 `state_referenced_locally`,
15 files — NotchIsland 11, Welcome 5, Surface/Overlay 3+3,
Taskbar/HomeBar 2+2, Themes 2, Shell/WorkspaceDock/TaskbarPopups/
FloatBar/ControlCenter/examples/themes/home/examples/hello/
examples/custom-shell 1 each). All 36 fixed semantically (no
`svelte-ignore` anywhere): transport getters resolved at
`subscribe()`/call time in the hook factories, anchor validation
moved into the `attrs` `$derived`, and initial-only seeds
(`useState`/`useInterval`-initial semantics verified against
upstream `quickzsh-main`) wrapped in `untrack(...)` with a
one-line semantics comment per site.

### 1.4 `swift build`

```
Building for debugging...
[1 / 3]
Build complete! (0.70 sec)
EXIT:0
```

`diff -rq quickzsh-main/Sources quickzsh-svelte/Sources` (Task Z) →
exactly the three Fix 1 files differ (the Swift host is otherwise
byte-identical to upstream; `scripts/*.sh` and the binary name also
differ, see parity table):

```
Files …/quickzsh-main/Sources/QuickZsh/Core/FirstOpen.swift and Sources/QuickZsh/Core/FirstOpen.swift differ
Files …/quickzsh-main/Sources/QuickZsh/Engine/RuntimeBridge.swift and Sources/QuickZsh/Engine/RuntimeBridge.swift differ
Files …/quickzsh-main/Sources/QuickZsh/main.swift and Sources/QuickZsh/main.swift differ
```

## 2. Parity greps

### 2.1 No TSX/JSX in ours

```
$ find runtime examples -name '*.tsx' -o -name '*.jsx'
(no output)
```

### 2.2 No import of `quickzsh-main` in runtime/examples

```
$ grep -rnE "from\s+['\"][^'\"]*quickzsh-main|import.*quickzsh-main" runtime examples
(no matches)
```

The string `quickzsh-main` does appear 99 times in `runtime/`+`examples/`,
every one inside a comment/header citing the upstream source file a port
came from (e.g. `runtime/parts/FloatBar.svelte:2: faithful port of
quickzsh-main/runtime/parts/FloatBar.tsx`). Zero of them are imports.

### 2.3 `runtime/parts/index.ts` export lists

Upstream (`quickzsh-main/runtime/parts/index.ts`, complete):

```ts
export type { AccentColors, BarColors, DockColors, FloatColors } from "./colors";
export { FloatBar } from "./FloatBar";
export { HomeBar } from "./HomeBar";
export * from "./NotchIsland";
export { Taskbar } from "./Taskbar";
export { FloatPreview, HomePreview, TaskbarPreview, WorkspaceDockPreview } from "./ThemePreviews";
export { Welcome } from "./Welcome";
export { WorkspaceDock } from "./WorkspaceDock";
```

Ours (`runtime/parts/index.ts`, export statements, complete list):

```ts
export type { AccentColors, BarColors, DockColors, FloatColors, BuiltinMode, IslandExpansion, WeatherConfig, NotchTheme, NotchTabProps, NotchIslandProps, WindowListProps, AppMenuProps, StartMenuProps, TaskbarApp }
export { DOCK_COLORS, FLOAT_COLORS, HOME_COLORS, TASKBAR_COLORS } from "./colors.ts";
export { default as FloatBar } from "./FloatBar.svelte";
export { default as HomeBar } from "./HomeBar.svelte";
export { default as Taskbar } from "./Taskbar.svelte";
export { default as WorkspaceDock } from "./WorkspaceDock.svelte";
export { default as ControlCenter } from "./ControlCenter.svelte";
export { default as Welcome } from "./Welcome.svelte";
export { default as NotchIsland } from "./NotchIsland.svelte";
export { MusicTab, NotchTab, OffTab, TimerTab, WeatherTab, NOTCH_CONTEXT }  // from NotchIsland.svelte module script
export { AppMenu, StartMenu, WindowList, TASKBAR_CONTEXT }  // from TaskbarPopups.svelte module script
export { FloatPreview, HomePreview, TaskbarPreview, WorkspaceDockPreview }  // from ThemePreviews.svelte module script
export { batteryIcon, openSettings, setVolume, shortDate, shortTime, speakerIcon, toggleMute } from "./system.ts";
export { FINDER, PINS_FILE, mergeApps, openPath, readDockApps, savePins } from "./taskbar-apps.ts";
```

Diff explained: every upstream name is present. Upstream's
`export * from "./NotchIsland"` is spelled out (default + the 5 tab
wrappers + `NOTCH_CONTEXT` + the 6 types) because a `.svelte` module
script's exports must be taken through a namespace cast for plain `tsc`
and svelte-check to agree (documented at length in the barrel's header).
Additions beyond upstream, all intentional and documented in the barrel
header: `ControlCenter` (upstream file exists but was never barrelled;
FloatBar imports it), the `TaskbarPopups` names + `TASKBAR_CONTEXT`
(upstream reaches them only through Taskbar internals), the colour
consts from `colors.ts`, and the `system.ts` / `taskbar-apps.ts` helpers
(upstream keeps them module-local to the parts). Each part's own
file-local `WindowManagerLike` seam type is deliberately not barrelled
(they collide by name across parts); import those from their part file.
Plain `tsc` sees only svelte's `*.svelte` wildcard (default export);
svelte-check resolves the real files — entries needed only for one of
the two checkers are cast through `any` namespace imports in-file.

## 3. Parity table — upstream item → ours → status

Status key: **ported** = faithful port, no behaviour change beyond the
mechanical Svelte translation; **deviation** = works, but shape differs
from upstream by necessity (reason given); **not ported** = deliberately
absent (reason given).

| Upstream item | Ours | Status |
|---|---|---|
| `runtime/protocol.ts` (node types, anchors, snapshots, messages) | `runtime/protocol.ts` | ported |
| `runtime/primitives.ts` — Box, Row, Column, Stack, Spacer, Text, Marquee, Icon, Segmented, Slider, Equalizer, Image, Circle, Path, Line, Button, Surface, Overlay, Shell + all `*Props` types + `normalizeVisualPatch` | `runtime/primitives/<Name>.svelte` (one host element each; Shell is a fragment, as upstream) + sibling `<Name>.css` stubs | ported |
| `runtime/jsx-runtime.ts` (`jsx`/`jsxs`/`jsxDEV`, `Fragment`, `VNode`, `Child`, `JSX` namespace) | — (Svelte compilation + `runtime/host/` custom renderer; `fragment()` in `builder.ts` covers the builder case) | not ported — no JSX exists to feed it; Svelte is the authoring surface |
| `runtime/reconciler.ts` — `useState/useEffect/useMemo/useRef/useCallback` | `$state/$derived/$effect` runes | not ported as functions — runes are the language; documented in `runtime/index.ts` header |
| reconciler — `createContext/useContext` | Svelte `setContext/getContext` (`NOTCH_CONTEXT`, `TASKBAR_CONTEXT`, widget-id context) | deviation — same scoping role, Svelte API |
| reconciler — `useInterval` | intervals owned by factories, e.g. `createClock({intervalMs})` | deviation — no standalone interval hook |
| reconciler — `useClock/useBattery/useScreen/useFrontApp/useAudio/useNetwork/useDisk/useSystemStats/useAppearance/useWindows` | `createClock/createBattery/...(transport)` in `runtime/hooks/*.svelte.ts`, getters not destructured, `subscribe()` is the `$effect` cleanup, ref-counted per transport | deviation — same topics/defaults/wire shapes, runes-factory shape |
| reconciler — `useFile` | no public factory; internal equivalent only (taskbarApps pins-file watcher, Welcome progress reads) | not ported (publicly) — by design; documented in README/docs |
| reconciler — `useCommand` | no public factory | not ported — same decision as `useFile` |
| reconciler — `useControl/useHotkeys` | `registerControl/registerHotkeys` in `runtime/registries.ts`, cleanup unregisters, latest handler wins; runner routes inbound `ctl`/`hotkey` | deviation — registry instead of hook |
| reconciler — `render/renderTree/unmount/forceCommit/handleMessage/sendToHost/sendMessage` | `createHost` (`runtime/host/`) + `runtime/runner.ts` (`startRunner`, stdio main) | deviation — host/runner split; wire protocol unchanged |
| reconciler — `getCurrentWidgetId/getCurrentAncestors` | widget-id `setContext` scope; CSS ancestor resolution in `runtime/css.ts`/`host/tree.ts` | deviation — no reconciler stack to query |
| reconciler — `setMenuBar/setWindowManagerFullscreen` | `setMenuBar` (`registries.ts`); `createFullscreenSync` (`wm/windowManager.svelte.ts`) | deviation — same host messages, factory/registry shape |
| `runtime/css.ts` (`parseStylesheet`, `setBaseCss/setThemeCss/setStylesheet`, `getThemeVar/getThemeNumber`, `resolveCssForNode`, …) | `runtime/css.ts` (same exports) + `runtime/css-bridge.ts` (sibling-`.css` registration) | ported (+ bridge addition) |
| `runtime/builder.ts` (NodeBuilder + pill/card/surface/overlay/row/col/stack/box/spacer/text/marquee/icon/btn/iconBtn/ring/bar/badge/circle/path/line/img/equalizer/slider/fragment) | `runtime/builder.ts` (same factories, Task P) + `build()/buildTree()/toSurfaceDescriptor()` | ported (+ additions: `segmented`, the three Task P entry points) |
| `runtime/components/Kit.tsx` (Pill, Card, Ring, Bar, Badge) | `runtime/components/Kit.svelte` (+ `Kit.css`) | ported |
| `runtime/components/Themes.tsx` (`Themes`, `setThemes`, `Theme/ThemeProblem`) | `runtime/components/Themes.svelte` + registry half in `runtime/registries.ts` | deviation — themes are a prop (`<Themes themes={…}>`), no themes-folder auto-discovery; Pill-wrap duplication fixed (Fix 2, §7 — a self-surfacing theme now yields exactly its own surface) |
| `runtime/parts/colors.ts` (4 colour types + 4 consts) | `runtime/parts/colors.ts` | ported |
| `runtime/parts/system.ts` (shortTime/shortDate/batteryIcon/speakerIcon/setVolume/toggleMute/openSettings) | `runtime/parts/system.ts` | ported (one inherited deviation: shell-outs spawn directly rather than through a transport — noted in-file) |
| `runtime/parts/taskbar-apps.ts` (`mergeApps/openPath/useTaskbarApps/TaskbarApp`) | pure helpers in `runtime/parts/taskbar-apps.ts`; hook as `createTaskbarApps(transport,{pinsFile?,readDockApps?})` in `runtime/hooks/taskbarApps.svelte.ts` | deviation — transport-first factory; malformed pins file falls back instead of throwing (noted in-file) |
| `runtime/parts/FloatBar.tsx` | `runtime/parts/FloatBar.svelte` (imports the standalone ControlCenter) | ported |
| `runtime/parts/HomeBar.tsx` | `runtime/parts/HomeBar.svelte` | ported |
| `runtime/parts/Taskbar.tsx` | `runtime/parts/Taskbar.svelte` | ported (no behavioural deviation; `requestWindowAccess` now goes through the bound actions — noted in-file) |
| `runtime/parts/TaskbarPopups.tsx` (WindowList/AppMenu/StartMenu, `TaskbarColors` context) | `runtime/parts/TaskbarPopups.svelte` (`TASKBAR_CONTEXT`, popup Props types) | deviation — mechanical only (context key + transport prop), noted in-file |
| `runtime/parts/ThemePreviews.tsx` (Float/Home/Taskbar/WorkspaceDock previews) | `runtime/parts/ThemePreviews.svelte`; `FloatPreview` re-exports FloatBar.svelte's single implementation | ported (additive: previews accept `Partial<…Colors>` — noted in-file) |
| `runtime/parts/Welcome.tsx` | `runtime/parts/Welcome.svelte` | ported (mechanical deviations only, listed in-file) |
| `runtime/parts/WorkspaceDock.tsx` | `runtime/parts/WorkspaceDock.svelte` | ported + owner-ordered deviation (Fix 3, §7): with no connector available at all it renders the disconnected notice (display name from the registry) after the grace timer instead of upstream's blank; bare callbacks wrapped in arrows reading the live `wm` (noted in-file) |
| `runtime/parts/ControlCenter.tsx` (module-local to FloatBar upstream) | `runtime/parts/ControlCenter.svelte` — THE ControlCenter, also barrelled | deviation — promoted to a first-class part (additive) |
| `runtime/parts/NotchIsland.tsx` (NotchIsland + NotchTab/MusicTab/WeatherTab/TimerTab/OffTab + 6 types) | `runtime/parts/NotchIsland.svelte` (same exports; optional `transport`/`fetcher` props) | ported |
| `runtime/parts/index.ts` | `runtime/parts/index.ts` | ported + documented additions (see §2.3) |
| `runtime/widgets.tsx` (`setWidgets`, `Widgets`, `WidgetProblem`, `LoadedWidget`) | `runtime/widgets.ts` (registry) + `runtime/widgets.svelte` (component + problem card snippet) | deviation — Pill frame always-on but pruned by the host converter when a widget's own surface is lifted out (Fix 2, §7); widget-id context is one shared scope object (documented in-file) |
| `runtime/windows.ts` (`controlWindow/placeWindow/controlApp/requestWindowAccess` on the reconciler's `sendToHost`) | `runtime/windows.ts` transport-first signatures + `createWindowActions(transport)` | deviation — explicit transport instead of ambient send; wire shapes identical |
| `runtime/wm/index.ts` (registry + `useWindowManager/useFullscreenSync/useReservedBottom`) | registry functions kept (`registerWindowManager/.../getWindowManager`); `createWindowManager(transport,id?)`, `createFullscreenSync`, `createReservedBottom(transport?,initialHeight?)` in `runtime/wm/windowManager.svelte.ts`, re-exported from `runtime/hooks/reservedBottom.svelte.ts` | deviation — runes factories; `createReservedBottom` returns `{subscribe,setHeight,height,keepWindowsClear,connected}` |
| `runtime/wm/ring.ts`, `runtime/wm/types.ts` | `runtime/wm/ring.ts`, `runtime/wm/types.ts` | ported |
| `runtime/runner.ts` | `runtime/runner.ts` (stdio NDJSON main + hot-reload: global sheet live-restyles in place; sibling `.css`/entry/widget edits remount with last-good + error card; shared `.svelte.ts`/theme edits or `quickzsh reload` restart the worker) | ported + deviation (Svelte compile/remount semantics, noted in-file) |
| `runtime/host/*` (no upstream equivalent — upstream's reconciler rendered straight to patches) | `runtime/host/` (custom renderer, tree conversion, diff→patch) | addition — replaces the reconciler |
| `runtime/index.ts` barrel | `runtime/index.ts` | deviation — runes factories, `.svelte` primitives, host/runner; `components`/`widgets`/`windows`/`wm` deliberately not star-re-exported (a `VisualPatchInput` name collision — import by path; explained in-file) |
| `examples/shell.tsx`, `examples/custom-shell.tsx`, `examples/themes/{float,home,taskbar,workspace-dock}.tsx`, `examples/widgets/welcome.tsx` | `examples/*.svelte`, `examples/themes/*.svelte`, `examples/widgets/welcome.svelte` (+ `examples/hello.svelte`, no upstream counterpart) | ported (custom-shell's two upstream components are inlined into one file's state, noted in-file; theme `preview` exports are snippet functions instead of inert elements) |
| `examples/tsconfig.json` | — (root `tsconfig.json` covers examples) | not ported — no observable difference |
| `Sources/QuickZsh/**` (22 Swift files) | identical except Fix 1 (`main.swift`, `Engine/RuntimeBridge.swift`, `Core/FirstOpen.swift`); verified by `diff -rq` (§1.4) | deviation — scaffold/default-entry surface only; wire protocol + identity strings unchanged |
| `scripts/build-app.sh`, `dmg.sh`, `install.sh` | same scripts; binary renamed `quickzsh` → `quickzsh-svelte` (21 references); `install.sh` AUTO_INIT check updated by Fix 1 (either `shell.svelte` or legacy `shell.tsx` counts as configured) | deviation — binary name + AUTO_INIT check; bundle/config branding still says QuickZsh/`com.quickzsh.app`/`~/.config/quickzsh` (see §6) |
| `docs/*.md` + `docs/images/*` | rewritten for the Svelte API in Task U (`README.md`, `docs/{GETTING_STARTED,WIDGETS,NOTCH_ISLAND,ARCHITECTURE,REFERENCE}.md`); images carried over | ported (rewritten, not transliterated) |
| upstream tests (`reconciler.test.ts`, `themes.test.ts`, `welcome.test.ts`, `wm.test.ts`) | `runtime/**/*.test.ts` — 161 tests across 16 files | ported + extended (runner-over-stdio, host, builder, hooks, parts; + Fix 2/3 cases) |

## 4. Headless smokes — runner over fake stdio, text trees

Harness: spawn `bun run runtime/runner.ts <entry>` with piped stdio and
`QUICKZSH_SVELTE_WATCH=0`, `QUICKZSH_SVELTE_CLOCK_INTERVAL_MS=100`; wait
for the first `commit`, render each surface root as an indented text
tree (node type + props; the redundant `type=` token the raw formatter
also prints is dropped, and long SVG `d=` path data is elided with `…`),
then send `{"type":"shutdown"}` and require exit 0. No system messages
are injected, so hook defaults show (battery 100%, stats 0%/0.0G).
`last subscribe` is the final subscribe message seen before shutdown
(the transports had already unsubscribed as the runner tore down, hence
the empty topic list). Every entry exited 0.

```
===== SMOKE float (examples/themes/float.svelte) exit=0 timeout=false =====
messages: subscribe subscribe subscribe subscribe subscribe subscribe subscribe commit(float-bar) subscribe subscribe subscribe subscribe subscribe subscribe subscribe patch
last subscribe: {"type":"subscribe","topics":[]}
-- surface id=float-bar keys=x,y,screen,width,height,level,showInFullscreen,radius,background,clickThrough,rememberPosition
stack height=32 align=stretch
  row height=32 align=center gap=6 paddingX=8
    row height=24 align=center gap=9 paddingX=10 radius=7 background=#111318eb borderColor=#ffffff18 borderWidth=1
      icon name=apple.logo size=12 color=#f0f4f8
      text size=12 weight=semibold color=#f0f4f8 maxWidth=160 text=Desktop
    spacer
    row height=24 align=center gap=9 paddingX=10 radius=7 background=#111318eb borderColor=#ffffff18 borderWidth=1
      stack width=44 height=13
        path position=absolute d=M0.0 12.0L1.9… 12.0L3.8 12.0L5.… width=44 height=13 fill=#89b4fa2b
        path position=absolute d=M0.0 12.0L1.9… 12.0L3.8 12.0L5.… width=44 height=13 stroke=#89b4fa strokeWidth=1.25 lineJoin=round
      text size=11.5 weight=semibold color=#89b4fa tabular=true text=0%
      text size=11.5 weight=semibold color=#a6e3a1 tabular=true text=0.0G
    row height=24 align=center gap=9 paddingX=10 radius=7 background=#111318eb borderColor=#ffffff18 borderWidth=1 hover={"background":"#222736f5"} onClick=root/0/0/0/3:row:onClick
      icon name=wifi.slash size=12 weight=semibold color=#f38ba8
      icon name=speaker.slash.fill size=12 weight=semibold color=#f0f4f8
      row align=center gap=4
        icon name=battery.100 width=19 size=12 weight=semibold color=#a6e3a1
        text size=11.5 weight=semibold color=#f0f4f8 tabular=true text=100%
      text size=11.5 weight=medium color=#9aa3b2 text=Fri Dec 25
      text size=11.5 weight=semibold color=#f0f4f8 tabular=true text=3:18 AM
      icon name=switch.2 size=11.5 weight=semibold color=#89b4fa

===== SMOKE home (examples/themes/home.svelte) exit=0 timeout=false =====
messages: subscribe subscribe subscribe subscribe subscribe subscribe commit(home-bar) subscribe subscribe subscribe subscribe subscribe subscribe patch
last subscribe: {"type":"subscribe","topics":[]}
-- surface id=home-bar keys=anchor,screen,marginX,marginY,width,height,radius,level,background,rememberPosition,reserveSpace
stack height=30 align=stretch justify=start
  box height=1 background=#ffffff2b
  row height=30 align=center gap=8 paddingLeft=8 paddingRight=6
    row height=22 align=center gap=6 paddingX=9 radius=6 background=#ffffff17
      icon name=macwindow size=11.5 weight=semibold color=#7fb8a0
      text size=12.5 weight=semibold color=#f0f4f0 maxWidth=220 text=Desktop
    spacer
    row height=24 radius=7 align=center gap=11 paddingX=10 background=clear spring=snappy hover={"background":"#ffffff17"} onClick=root/0/0/1/2:row:onClick
      icon name=wifi.slash size=12.5 weight=semibold color=#ff9f8a
      icon name=speaker.slash.fill size=12.5 weight=semibold color=#f0f4f0
      row align=center gap=5
        icon name=battery.100 width=22 size=12.5 weight=semibold color=#f0f4f0
        text size=12.5 weight=semibold color=#f0f4f0 tabular=true text=100%
      text size=12.5 weight=medium color=#aebfbb text=Fri Dec 25
      text size=12.5 weight=semibold color=#f0f4f0 tabular=true text=3:18 AM
      icon name=switch.2 size=12.5 weight=semibold color=#f0f4f0

===== SMOKE taskbar (examples/themes/taskbar.svelte) exit=0 timeout=false =====
messages: subscribe subscribe subscribe subscribe subscribe subscribe commit(taskbar) subscribe subscribe subscribe subscribe subscribe subscribe patch
last subscribe: {"type":"subscribe","topics":[]}
-- surface id=taskbar keys=anchor,screen,marginX,marginY,width,height,radius,level,background,rememberPosition,replacesDock,reserveSpace
stack height=44 align=stretch justify=start
  box height=1 background=#ffffff1f
  row height=44 align=center paddingLeft=6
    stack width=40 height=36 radius=8 background=clear hover={"background":"#ffffff24"} onClick=root/0/0/1/0:stack:onClick
      icon name=square.grid.2x2.fill size=17 color=#f3f4f6
    spacer width=4 flex=0
    stack width=46 height=44 onClick=root/0/0/1/2:stack:onClick onRightClick=root/0/0/1/2:stack:onRightClick onHoverStart=root/0/0/1/2:stack:onHoverStart onHoverEnd=root/0/0/1/2:stack:onHoverEnd
      stack width=42 height=36 radius=8 background=clear hover={"background":"#ffffff14"} press={"scale":0.94}
        image src=/System/Library/CoreServices/Finder.app width=28 height=28 opacity=1
    stack width=46 height=44 onClick=root/0/0/1/3:stack:onClick onRightClick=root/0/0/1/3:stack:onRightClick onHoverStart=root/0/0/1/3:stack:onHoverStart onHoverEnd=root/0/0/1/3:stack:onHoverEnd
      stack width=42 height=36 radius=8 background=clear hover={"background":"#ffffff14"} press={"scale":0.94}
        image src=/Applications/Eagle.app width=28 height=28 opacity=1
    stack width=46 height=44 onClick=root/0/0/1/4:stack:onClick onRightClick=root/0/0/1/4:stack:onRightClick onHoverStart=root/0/0/1/4:stack:onHoverStart onHoverEnd=root/0/0/1/4:stack:onHoverEnd
      stack width=42 height=36 radius=8 background=clear hover={"background":"#ffffff14"} press={"scale":0.94}
        image src=/System/Applications/Apps.app width=28 height=28 opacity=1
    stack width=46 height=44 onClick=root/0/0/1/5:stack:onClick onRightClick=root/0/0/1/5:stack:onRightClick onHoverStart=root/0/0/1/5:stack:onHoverStart onHoverEnd=root/0/0/1/5:stack:onHoverEnd
      stack width=42 height=36 radius=8 background=clear hover={"background":"#ffffff14"} press={"scale":0.94}
        image src=/System/Applications/Utilities/Activity Monitor.app width=28 height=28 opacity=1
    spacer
    row height=36 align=center gap=11 paddingX=10 radius=8 background=clear hover={"background":"#ffffff14"} onClick=root/0/0/1/7:row:onClick
      icon name=wifi.slash size=13 color=#ff8f7d
      icon name=speaker.slash.fill size=13 color=#f3f4f6
      row align=center gap=5
        icon name=battery.100 width=22 size=13 color=#f3f4f6
        text size=12 color=#f3f4f6 tabular=true text=100%
      column align=end gap=1
        text size=12 weight=semibold color=#f3f4f6 tabular=true text=3:18 AM
        text size=11 color=#a3a8b3 tabular=true text=Fri Dec 25
    stack width=14 height=44 hover={"background":"#ffffff14"} onClick=root/0/0/1/8:stack:onClick
      box width=1 height=18 background=#ffffff40

===== SMOKE workspace-dock (examples/themes/workspace-dock.svelte) exit=0 timeout=false =====
messages: subscribe subscribe commit(workspace-dock) subscribe subscribe patch
last subscribe: {"type":"subscribe","topics":[]}
-- surface id=workspace-dock keys=


===== SMOKE custom-shell (examples/custom-shell.svelte) exit=0 timeout=false =====
messages: subscribe subscribe subscribe subscribe subscribe commit(notch,counter) subscribe subscribe subscribe subscribe subscribe patch
last subscribe: {"type":"subscribe","topics":[]}
-- surface id=notch keys=anchor,screen,width,height,level,background,radius,clickThrough,suppressMenuBar
column width=460 height=140 align=center
  box width=319 height=32 background=notch borderColor=clear borderWidth=0 radius=10 earRadius=6 clip=true spring=close onClick=root/0/0/0:box:onClick
    row width=319 height=32 align=center paddingX=10
      row width=60 height=32 align=center justify=center gap=4
        icon name=clock.fill size=11 color=accent
        text size=11.5 weight=semibold tabular=true text=03:19 AM
      spacer width=179
      row width=60 height=32 align=center justify=center gap=4
        icon name=battery.75 size=11 color=accent
        text size=11.5 weight=semibold tabular=true text=100%
-- surface id=counter keys=anchor,width,height,marginX,marginY,background,radius
button icon=plus.circle.fill onClick=root/1/0:button:onClick
  text size=13 weight=medium tabular=true text=Count 0
```

Notes per entry:

- **float** — `float-bar` surface, full bar tree. (The workspace switcher
  row from the earlier in-process test is absent here because the fake
  window-manager seam that test injects is not available through the
  runner entry; the bar itself is complete.)
- **home** — `home-bar` surface only: `createScreen`'s default has
  `hasNotch=false`, so the NotchIsland branch does not render, exactly
  as upstream behaves with no notch data. HomeBar tree is complete.
- **taskbar** — `taskbar` surface with the pinned-app stacks resolved
  from the real Dock reader defaults (Finder, Eagle, Apps, Activity
  Monitor) rather than a fake. Start button, tray icons, clock column
  and show-desktop strip all present.
- **workspace-dock** — Task V's first `commit(workspace-dock)` was an
  empty surface, but that is no longer the end state (Fix 3). Task Z
  rerun with a 2.6 s settle: the initial commit is still empty, then
  after the 1500 ms `CONNECT_MS` grace a `patch` replaces it with the
  non-empty disconnected-notice surface (display name `Ring` from the
  seeded registry connector — no hardcoded string in the component):

  ```
  {"type":"commit","surfaces":[{"kind":"surface","id":"workspace-dock","surface":{}}]}
  {"type":"patch","order":["workspace-dock"],"replace":[{"kind":"surface","id":"workspace-dock","surface":{"anchor":"bottom","screen":"primary","marginY":8,"height":68,"radius":16,"level":"floating","background":"#1c1f24f2","borderColor":"#ffffff24","borderWidth":1,"shadow":true,"rememberPosition":false,"replacesDock":false},"root":{"type":"row","height":68,"align":"center","gap":14,"paddingLeft":18,"paddingRight":14,"children":[{"type":"text","size":13,"weight":"medium","color":"#eef0f3","text":"Ring isn't running"},{"type":"stack","height":30,"paddingX":14,"radius":8,"background":"#2f6ea3","press":{"scale":0.96},"onClick":"root/0/0/1:stack:onClick","children":[{"type":"text","size":12.5,"weight":"semibold","color":"#eef0f3","text":"Open Ring"}]}]}}]}
  EXIT:0
  ```
- **custom-shell** — two surfaces (`notch`, `counter`), collapsed notch
  pill (clock `03:19 AM`, battery `battery.75`/`100%` defaults) and the
  `Count 0` button. Both `ctl` surfaces (`notch`, `counter`) are
  registered by the entry, as upstream's `useControl` calls did.

### 4.1 Fix 1–3 smokes (Task Z, headless)

Fix 1 — built binary (`swift build` §1.4) into `/tmp/qz-taskz/config`:

```
$ .build/debug/quickzsh-svelte init /tmp/qz-taskz/config
Created /tmp/qz-taskz/config/tsconfig.json
Created /tmp/qz-taskz/config/themes
Created /tmp/qz-taskz/config/widgets/welcome.svelte
Created /tmp/qz-taskz/config/shell.svelte
Created /tmp/qz-taskz/config/style.css
INIT_EXIT:0
$ find /tmp/qz-taskz/config | sort
/tmp/qz-taskz/config/shell.svelte            (+ style.css, tsconfig.json)
/tmp/qz-taskz/config/themes/{float,home,taskbar,workspace-dock}.svelte
/tmp/qz-taskz/config/widgets/welcome.svelte
$ QUICKZSH_CONFIG=/tmp/qz-taskz/config/shell.svelte … new hello
Created /tmp/qz-taskz/config/widgets/hello.svelte    NEW_EXIT:0
$ … new overlaything --overlay
Created /tmp/qz-taskz/config/widgets/overlaything.svelte    NEW_OV_EXIT:0
$ … widgets
active	/tmp/qz-taskz/config/widgets/hello.svelte
active	/tmp/qz-taskz/config/widgets/overlaything.svelte
active	/tmp/qz-taskz/config/widgets/welcome.svelte    WIDGETS_EXIT:0
$ HOME=/tmp/qz-taskz/home QUICKZSH_CONFIG=/tmp/qz-taskz/config/shell.svelte … doctor
[ok]   config: /tmp/qz-taskz/config/shell.svelte    DOCTOR_EXIT:0
```

Fix 2 — runner + `<Themes>` with a self-surfacing theme (`<Surface
id="own-surface" radius={7}>`, temp entry in `/tmp/qz-taskz/smoke`):

```
messages: menuBar commit(0)
-- surface id=own-surface spec={"radius":7}
text text="own content"
SURFACE_COUNT=1 IDS=own-surface
EXIT:0
```

Exactly one surface — the theme's own, no Pill duplicate. (The in-process
host cases for plain-content Pill kept, deep nesting, and intentionally
empty standalone surface are in `runtime/host/host.test.ts`, green in §1.1.)

Fix 3 — runner + `examples/themes/workspace-dock.svelte` with no connector:
see the **workspace-dock** note above (empty first commit → non-empty
notice `patch` after the grace; `EXIT:0`).

## 5. Styling audit (scripted)

Script: strip comments from `runtime/styles/global.css`, list every
selector, and for each count the component files using all of its
classes; also inventory sibling `.css` files. Verbatim output:

```
global.css selectors (comments stripped): (none — vacuous)

sibling .css files: 29
runtime/components/Kit.css 0 rule(s)
runtime/components/Themes.css 6 rule(s)
runtime/parts/ControlCenter.css 0 rule(s)
runtime/parts/FloatBar.css 0 rule(s)
runtime/parts/HomeBar.css 0 rule(s)
runtime/parts/NotchIsland.css 0 rule(s)
runtime/parts/Taskbar.css 0 rule(s)
runtime/parts/TaskbarPopups.css 0 rule(s)
runtime/parts/ThemePreviews.css 0 rule(s)
runtime/parts/Welcome.css 0 rule(s)
runtime/parts/WorkspaceDock.css 0 rule(s)
runtime/primitives/Box.css 0 rule(s)
runtime/primitives/Button.css 0 rule(s)
runtime/primitives/Circle.css 0 rule(s)
runtime/primitives/Column.css 0 rule(s)
runtime/primitives/Equalizer.css 0 rule(s)
runtime/primitives/Icon.css 0 rule(s)
runtime/primitives/Image.css 0 rule(s)
runtime/primitives/Line.css 0 rule(s)
runtime/primitives/Marquee.css 0 rule(s)
runtime/primitives/Overlay.css 0 rule(s)
runtime/primitives/Path.css 0 rule(s)
runtime/primitives/Row.css 0 rule(s)
runtime/primitives/Segmented.css 0 rule(s)
runtime/primitives/Slider.css 0 rule(s)
runtime/primitives/Spacer.css 0 rule(s)
runtime/primitives/Stack.css 0 rule(s)
runtime/primitives/Surface.css 0 rule(s)
runtime/primitives/Text.css 0 rule(s)
```

Verdict: `global.css` contains **zero selectors** — it is a comment-only
sheet stating the rule (a class earns a place there only when a second
component uses it). The "every selector used by ≥2 components"
requirement is therefore vacuously true. All component styling lives in
sibling `.css` files next to each `.svelte` (only `Themes.css` currently
carries rules, 6; the rest are comment-only stubs documenting that
upstream styled those parts inline — the one sheet next to the entry,
`global.css` with legacy `style.css` accepted, is the only shared sheet,
for shared classes/`:root` vars when they earn it).

## 6. Passed / failed / skipped + still open

- **Passed:** `bun test runtime/` (161/0), `bunx tsc --noEmit` (exit 0),
  `bunx svelte-check` (0 errors, 0 warnings), `swift build` (exit 0;
  Sources differ from upstream only in the 3 Fix 1 files), parity greps
  (§2: no `.tsx`/`.jsx`, no `quickzsh-main` imports, barrel diff
  explained), runner smokes for float/home/taskbar/workspace-dock/
  custom-shell (all exit 0, trees in §4), Fix 1–3 smokes (§4.1), styling
  audit (§5, vacuous pass).
- **Failed:** nothing in this run.
- **Skipped:** nothing claimed-but-not-run. No live Swift-host run was
  done — smokes are the runner over fake stdio plus headless CLI
  (`init`/`new`/`widgets`/`doctor`) against the built binary, per task.

Still open (honest residuals, not spun):

1. **No live Swift-host run:** `swift build` compiles, the built
   binary's CLI smokes pass headless (§4.1), and the runner wire contract
   is proven over fake stdio, but the built binary was never run against
   the real host / real OS system data in this task.

## 7. Fixes made by this task

Fixed-with-evidence (implemented by Tasks W/X/Y; evidence rerun here —
§1, §4.1):

- **Fix 1 (Swift scaffold/defaults → Svelte, Task W):** `init` scaffolds
  `shell.svelte` + `widgets/welcome.svelte` (+ theme examples) from
  `examples/`; `new` defaults to `.svelte` (`--ts` → `.ts`, `--overlay`
  → `.svelte` Overlay); `widgets` lists `.svelte`/`.svelte.ts` + legacy;
  default entry `shell.svelte` → legacy `shell.tsx` →
  `examples/shell.svelte`; `doctor`/`FirstOpen`/`install.sh` accept
  either name. Evidence: §4.1 CLI transcript + `swift build` green +
  `diff -rq` showing only the 3 owned Swift files differ.
- **Fix 2 (Pill-wrap duplication, Task X):** host converter
  (`runtime/host/tree.ts`) lifts a nested surface to its own descriptor
  and prunes the wrapping Pill descriptor only when stripping left it
  empty (no children/text, recursively); empty-for-other-reasons
  surfaces and Pill frames with real content are preserved. Evidence:
  §4.1 runner+Themes smoke (exactly one `own-surface`, radius 7) +
  4 host cases in `runtime/host/host.test.ts` (green in §1.1).
- **Fix 3 (WorkspaceDock no-connector notice, Task Y):** when no
  connector is available at all, `WorkspaceDock` renders its existing
  "<name> isn't running" + Open notice after the `CONNECT_MS` grace,
  name resolved via `listWindowManagers()`/`getWindowManager(id)`
  (no hardcoded string); connector-present behaviour unchanged.
  Evidence: §4 workspace-dock `patch` (non-empty notice surface) +
  `runtime/parts/dock.test.ts` no-connector case (green in §1.1).

Task Z's own edits (docs only, no code): `README.md` (layout map, Swift
host contract, parity row, Known deviations renumbered with the two
fixed items removed), `docs/GETTING_STARTED.md`, `docs/WIDGETS.md`,
`docs/REFERENCE.md`, `docs/ARCHITECTURE.md` (Swift-scaffold, Pill-wrap
and WorkspaceDock-empty passages rewritten to match the code; remaining
`shell.tsx` mentions are the legacy-fallback sentences), and this
`VERIFICATION.md`. No minimal code fix was needed — no check regressed.

## 8. Task AG — final verification after the branding rename (2026-12-25)

Clean-break rename (Tasks AC–AF) is fixed-with-evidence here. Gates
rerun verbatim (tails; full outputs in the task transcript):

### 8.1 Gates

```
$ swift build
Building for debugging...
[1 / 2]
Build complete! (0.36 sec)
EXIT:0

$ bun test runtime/
 161 pass
 0 fail
 1213 expect() calls
Ran 161 tests across 16 files. [8.03s]
EXIT:0

$ bunx tsc --noEmit
(no output)
EXIT:0

$ bunx svelte-check
svelte-check found 0 errors and 0 warnings
EXIT:0
```

(same numbers as §1; no regression from the rename or from §8.4's fix —
tsc, svelte-check and `bun test runtime/` were rerun after that fix:
all exit 0, 161 pass / 0 fail.)

### 8.2 Built-binary smokes (all paths in /tmp/qz-ag/smoke)

```
$ $BIN init /tmp/qz-ag/smoke/config
Created /tmp/qz-ag/smoke/config/tsconfig.json
Created /tmp/qz-ag/smoke/config/themes
Created /tmp/qz-ag/smoke/config/widgets/welcome.svelte
Created /tmp/qz-ag/smoke/config/shell.svelte
Created /tmp/qz-ag/smoke/config/style.css

Config ready in /tmp/qz-ag/smoke/config
Next: quickzsh-svelte reload | quickzsh-svelte theme | quickzsh-svelte new hello | quickzsh-svelte edit
INIT_EXIT:0
$ QUICKZSH_SVELTE_CONFIG=/tmp/qz-ag/smoke/config/shell.svelte $BIN new widget
Created /tmp/qz-ag/smoke/config/widgets/widget.svelte
It appears at the top right. Run 'quickzsh-svelte edit' to drag it somewhere else.
NEW_EXIT:0
$ QUICKZSH_SVELTE_CONFIG=/tmp/qz-ag/smoke/config/shell.svelte $BIN widgets
active	/tmp/qz-ag/smoke/config/widgets/welcome.svelte
active	/tmp/qz-ag/smoke/config/widgets/widget.svelte
WIDGETS_EXIT:0
$ HOME=/tmp/qz-ag/smoke/home QUICKZSH_SVELTE_CONFIG=/tmp/qz-ag/smoke/config/shell.svelte $BIN doctor
[ok]   macOS 27.0.1
[ok]   bun: /Users/amrit/.bun/bin/bun
[ok]   runtime: /Users/amrit/fractaldesign/packages/quickzsh-svelte/runtime
[warn] cli symlink not found at /Users/amrit/.local/bin/quickzsh-svelte — run ./scripts/install.sh
[ok]   config: /tmp/qz-ag/smoke/config/shell.svelte
[warn] daemon is not running — run: quickzsh-svelte start (or inspect: quickzsh-svelte logs)
[info] app: running from source (/Applications/QuickZshSvelte.app not installed)
[info] window manager: standalone mode (ring-wm not installed)
[info] spotify: optional (not configured; see docs/NOTCH_ISLAND.md)
DOCTOR_EXIT:0
```

Every path shown is a `quickzsh-svelte` form (`/tmp/qz-ag/smoke/config`,
`~/.local/bin/quickzsh-svelte`, `/Applications/QuickZshSvelte.app`).
Note: `init` takes its target as an explicit `[dir]` argument and
ignores `QUICKZSH_SVELTE_CONFIG`/`HOME` (`FileManager.homeDirectoryForCurrentUser`
is not `$HOME`-based), so the /tmp argument is what keeps the smoke out
of the real config dir; `new`/`widgets`/`doctor` resolve via
`QUICKZSH_SVELTE_CONFIG=<config>/shell.svelte`.

### 8.3 App bundle (built into /tmp) + full grep audit

```
$ ./scripts/build-app.sh /tmp/qz-ag/QuickZshSvelte.app
Building for production...
[1 / 3]
Build complete! (0.30 sec)
/tmp/qz-ag/QuickZshSvelte.app: replacing existing signature
Built /tmp/qz-ag/QuickZshSvelte.app (signed: -)
BUILDAPP_EXIT:0

$ plutil -p /tmp/qz-ag/QuickZshSvelte.app/Contents/Info.plist
{
  "CFBundleDisplayName" => "QuickZshSvelte"
  "CFBundleExecutable" => "quickzsh-svelte"
  "CFBundleIconFile" => "QuickZshSvelte"
  "CFBundleIdentifier" => "com.quickzsh-svelte.app"
  "CFBundleName" => "QuickZshSvelte"
  ... (15 entries total; LSUIElement true, version 0.4.3)
}
PLUTIL_EXIT:0
$ codesign --verify --deep --strict --verbose=2 /tmp/qz-ag/QuickZshSvelte.app
/tmp/qz-ag/QuickZshSvelte.app: valid on disk
/tmp/qz-ag/QuickZshSvelte.app: satisfies its Designated Requirement
CODESIGN_EXIT:0
$ codesign -dv /tmp/qz-ag/QuickZshSvelte.app
Executable=/private/tmp/qz-ag/QuickZshSvelte.app/Contents/MacOS/quickzsh-svelte
Identifier=com.quickzsh-svelte.app
Format=app bundle with Mach-O thin (arm64)
Signature=adhoc
```
Executable `Contents/MacOS/quickzsh-svelte` (Mach-O arm64, 755) and
`Contents/Resources/QuickZshSvelte.icns` (77,622 bytes) present; signed
`"-"` because no `QuickZshSvelte Local Signing` identity exists on this
machine (the script's documented fallback) — verification still passes.

Full audit — `grep -rniE 'quickzsh' Sources scripts runtime examples
docs README.md Package.swift assets` (507 hit lines, 680 occurrences),
classified by occurrence (a line can hold both a and b):

- **(a) correct forms `quickzsh-svelte`/`QuickZshSvelte`/`QUICKZSH_SVELTE*`:
  562 occurrences on 394 lines** — product branding, paths, ids, env
  vars, imports. (Includes the 2 namespace occurrences renamed in §8.4,
  counted post-fix.)
- **(b) `quickzsh-main` provenance/upstream-historical: 102 occurrences
  on 102 lines in 93 files** — ported-from comments (header lines of
  nearly every `runtime/primitives/*.{svelte,css}`, `runtime/parts/*`,
  `runtime/hooks/*`, `runtime/wm/*`, examples) plus `README.md` (3).
  Full file list is the `grep -rniE 'quickzsh-main'` output; biggest
  contributors: `runtime/runner.ts` (3), `README.md` (3),
  `runtime/builder.ts`/`runtime/components/index.ts`/`runtime/registries.ts`/
  `runtime/wm/wm.test.ts`/`runtime/primitives/{Overlay,Surface}.svelte` (2
  each), everything else listed in the grep with 1 each. 2 lines carry
  both (a) and (b): `runtime/index.ts:2`, `README.md:56`.
- **(b-like, remaining bare strings — intentional, not brand usage):
  16 occurrences on 15 lines.** (i) Upstream attribution — 9:
  `README.md:3-4` ("Upstream `quickzsh`"), `docs/GETTING_STARTED.md:31,32,57`
  (`github.com/1knth/quickzsh` clone/cd/release URLs),
  `runtime/parts/Welcome.svelte:100` (upstream docs URL),
  `runtime/index.ts:20,97` (upstream `quickzsh/parts`),
  `runtime/parts/taskbar-apps.ts:12` (upstream `quickzsh` barrel).
  (ii) Clean-break sentences naming the retired names to say they are
  gone — 7: `README.md:101-102`, `docs/GETTING_STARTED.md:11`,
  `docs/REFERENCE.md:10-11,365`.
- **(c) bare old-brand product usage: 0.** (Before §8.4's fix there
  were 2: the `quickzshHTML` type namespace — now renamed and counted
  in (a).)

### 8.4 Minimal fix made by this task (only one)

`quickzshHTML` → `quickzshSvelteHTML` in `runtime/host-elements.d.ts`
(comment + `declare global namespace`), `tsconfig.json`
(`svelteOptions.namespace`), `svelte.config.js` (comment) — 4
occurrences, one logical rename, so the checker namespace matches the
new brand. No other code, script, or doc was touched by Task AG;
§8.1's gates were rerun after it and stayed green (161/0, tsc 0,
svelte-check 0/0).


## 9. Task AK — Deck widget verification + real-machine smoke (2026-12-25)

Deck (Tasks AI/AJ, verified/committed by Task AK) is the server/activity
tracker: `runtime/hooks/serverWatch.svelte.ts` (`createServerWatch`) +
`runtime/parts/Deck.svelte` + thin `examples/widgets/deck.svelte` wrapper.
No upstream counterpart — new part, auto-loaded by the runner from
`widgets/*.svelte` like Welcome.

### 9.1 Hook data sources (`createServerWatch`, default 3000 ms poll, refcounted `subscribe()`)

All local, via the injected/default `ServerRunner` (guarded `Bun.spawn` argv,
collects stdout; outside Bun with no injected runner → error state, last good
snapshot kept):

1. Listeners: `lsof -nP -iTCP -sTCP:LISTEN -F pcn` — grouped by pid, IPv4+IPv6
   same port merged, distinct ports+binds collected.
2. Process info/hogs: `ps -Aceo pid=,pcpu=,pmem=,etime=,comm=` — pid→cpu/mem/
   etime/comm; hogs = top 5 by cpu (pid 0 excluded).
3. cwd/project (your pids only, capped): `lsof -a -d cwd -F n -p <pids>` →
   `project = basename(cwd)`; failures tolerated.
4. External conns: `lsof -nP -iTCP -sTCP:ESTABLISHED -F pn` — per-pid count
   where the remote is not loopback.
5. Health probe: loopback rows only, `fetch http://127.0.0.1:<port>/` with
   `AbortSignal.timeout(300ms)`, redirect manual — any response = `http`
   (+status), throw = `silent`, ECONNREFUSED-class = `gone`. Wildcard binds
   (`*:port`) are never probed (health `silent`, UI renders neutral `#8b8f99`).
6. System: `uptime` (load 1/5/15 + uptime span), `pmset -g therm` —
   `thermalWarning` iff a line contains “warning” other than the
   “No thermal/performance warning” / “No CPU power” lines.

`yours` = comm (lowercased) not in the documented `SYSTEM_COMMS` set
(rapportd, ControlCenter, sharingd, identityservicesd, mDNSResponder, apsd,
nsurlsessiond, bird, cloudd, …); sort = yours first (cpu desc), then system.

### 9.2 Widget (`runtime/parts/Deck.svelte`, Kit card)

Header (worst-health summary dot + `Deck — N listening · load X` + chevron
toggle); collapsed strip (count, worst hog + %, load); YOUR SERVERS rows
(health dot http `#34d399` / silent `#f5c542` / gone `#f87171`, wildcard binds
neutral `#8b8f99`; comm semibold, mono `:ports`, dim truncated project,
uptime, cpu when >0.1, `ext:` badge in warning colour) with Open (http rows
only, `spawn open http://127.0.0.1:<port>/`), Copy (`pbcopy`, port on stdin
Blob) and two-tap Kill (arms “Sure?” red, second click `spawn ["kill", pid]`)
— all via guarded `globalThis.Bun?.spawn` (system.ts pattern); SYSTEM muted
single row; HOGS top-3 with Kit `kind="bar"` scaled to max hog; footer
load1/5/15 + uptime + thermal warning only when true + `updated HH:MM:SS`.
Props `{intervalMs=3000, watch?, expanded=true}`; default watch is its own
`createServerWatch({intervalMs})` (getter form), `$effect(() => watch.subscribe())`.

### 9.3 Gates (Task AK rerun, verbatim tails)

```
$ bun test runtime/
 174 pass
 0 fail
 1360 expect() calls
Ran 174 tests across 18 files. [8.61s]

$ bunx tsc --noEmit
(no output) EXIT:0

$ bunx svelte-check
svelte-check found 0 errors and 0 warnings

$ swift build
Building for debugging...
[1 / 2] quickzsh-svelte-product
Build complete! (0.37 sec)
```

174 tests = prior 161 + 13 Deck/serverWatch cases (serverWatch grouping /
health / yours-system split / hogs / system parse / subscribe-cleanup /
error-keeps-snapshot; Deck expanded/collapsed, two-tap kill, Open-only-on-
http, pbcopy stdin) — all green, plain `bun test runtime/` (no preload flag
needed at the suite level; the test files import the documented preload).

### 9.4 Real-machine smoke (Task AK, headless, real default runner)

Mounted `examples/widgets/deck.svelte`'s component (`runtime/parts/Deck.svelte`,
no injected watch — its own `createServerWatch` with the real default runner
i.e. this Mac's `lsof`/`ps`/`uptime`) through the real in-process host
pipeline (`createHost` + flush, `bun /tmp/deck-smoke.ts`), waited one poll
(6 s at a 1.5 s test interval), printed the emitted tree as text. Commits/
patches: `commit patch patch patch patch`. Tree texts (verbatim, footer last):

```
Deck — 19 listening · load 3.73
YOUR SERVERS
python :8888 02:39:08 6.3% ext:2
Pine :52109 04:23:11 2.2%
Qoder :49206, :50258 04:35:42 0.4% ext:8
node :7463 04:23:05 0.4% ext:3
node :53712 doop 14:08 0.2%
llama-server :54887 01:59:58
llama-server :65071 02:31:24
Raycast Backend :7265 04:53:02
node :8799 amrit 03:20:18
GitHub Desktop Helper (Renderer) :51895 23:39
node :52449, :52450, :52452 workspace 20:33
node :53728 engine 14:07
node :53729 rta-ui 14:07
node :53843, :53844, :53846 meru 13:20
opencode :53954 amrit 12:46 ext:2
node :56127 workspace 00:35
node :56128 workspace 00:35
SYSTEM
ControlCenter :5000, :7000 · rapportd :49152, :59558, :59559
HOGS
Pine Helper (Renderer) 14.6% · coreaudiod 13.2% · Pine Helper 11.5%
load 3.73 / 3.24 / 3.98
4:54
updated 05:10:44
```

Assertions met at runtime: ≥5 server rows (17 yours rows), llama-server +
node + python rows present (plus Pine :52109, Qoder), system daemons muted
in the SYSTEM row, load footer present (`load 3.73 / 3.24 / 3.98`). No fakes:
`lsof`/`ps` ran against this Mac; pids/ports are today's live values and will
vary. (Row text above is the flattened text-node order; ports/projects/uptimes
are the real per-pid values, e.g. dual-stack ControlCenter :5000/:7000 merged.)

Deck landed in commit `29bade6` (Add Deck serverWatch widget); this §9 verification record is committed/pushed by Task AK on top.


## 10. Tasks AL/AM/AN — bare `quickzsh-svelte` imports everywhere + live config boot (2026-12-25)

The `init`-copied config could not load: starter files imported the runtime
via repo-relative paths (`../runtime/…`, `../../runtime/…`) that do not
resolve from `~/.config/quickzsh-svelte/`. Fixed end to end:

- **Task AL** (`runtime/plugin.ts`): `onResolve` for `/^quickzsh-svelte(\/|$)/`
  mapping the bare specifier and subpaths into this repo's `runtime/` dir
  (exact, `+.ts`, `+.svelte`, `+.svelte.ts`, `+/index.ts`, `+/index.svelte`);
  `examples/**/*.svelte` rewritten to bare imports; repo `tsconfig.json`
  `paths` for `quickzsh-svelte` + `quickzsh-svelte/*`; runner test boots
  verbatim `examples/` copies from a temp dir outside the repo.
- **Task AM** (`Sources/QuickZshSvelte/main.swift`): scaffolded-string audit —
  `--ts` template `useClock` → `createClock`; init fallback shell absolute
  runtime path → `quickzsh-svelte/widgets.svelte`; generated `tsconfig.json`
  gains the `quickzsh-svelte/*` wildcard, drops the nonexistent
  `jsx-runtime` paths, adds `allowImportingTsExtensions`.
- **Task AN** (this section): live config + docs + commit.
  - Safety backup first: `cp -r ~/.config/quickzsh-svelte
    /tmp/qzs-live-backup-20261225-052429` (all 9 files).
  - Import rewrites ONLY in `shell.svelte`, `themes/{float,home,taskbar,
    workspace-dock}.svelte`, `widgets/{welcome,deck}.svelte`:
    `../runtime/index.ts` → `quickzsh-svelte`, `../runtime/widgets.svelte` →
    `quickzsh-svelte/widgets.svelte`, `../../runtime/X` →
    `quickzsh-svelte/X`, and deck's absolute
    `/Users/amrit/fractaldesign/packages/quickzsh-svelte/runtime/parts/Deck.svelte`
    → `quickzsh-svelte/parts/Deck.svelte`. `./hello.svelte` stayed relative;
    the file was missing from the live config, so `examples/hello.svelte`
    was copied in. Live `tsconfig.json` paths repointed from the deleted
    `projectguppy/quickzsh-svelte` tree to this repo's `runtime/` (wildcard
    added, nonexistent `jsx-runtime` entries dropped — same shape as the
    Task AM generated template). No other live content touched: post-rewrite
    `diff -r` against `examples/` shows only the pre-existing comment wording
    in `themes/workspace-dock.svelte`, live `style.css`/`tsconfig.json`, and
    examples-only `custom-shell.svelte`.
  - Docs: every `../../runtime/…` import specifier in `docs/*.md` snippets
    rewritten to its bare form (GETTING_STARTED 12, WIDGETS 13, NOTCH_ISLAND
    6, REFERENCE 2 specifiers), plus the two sentences that described those
    old relative paths (GETTING_STARTED theme note, REFERENCE intro).
    `grep -rn '\.\./\.\./runtime' README.md docs/` → clean. Repo-layout
    prose (`runtime/parts/…` describing this repo) left as is.

### 10.1 Gates (rerun by Task AN, verbatim tails)

```
175 pass / 0 fail / 1369 expect() calls — Ran 175 tests across 18 files. [bun test runtime/]
tsc exit=0                                             [bunx tsc --noEmit -p tsconfig.json]
svelte-check found 0 errors and 0 warnings
Build complete! (0.20 sec)                             [swift build]
```

(161 → 175 tests: the bare-import config-dir and plugin cases from Task AL.)

### 10.2 Live boot proof (Task AN)

Headless: the real runner subprocess (`bun run runtime/runner.ts <entry>`,
`QUICKZSH_SVELTE_WATCH=0`) with fake stdio pipes, harness `/tmp/qzs-live-boot.mjs`
— same shape as `runtime/runner.test.ts`'s subprocess harness. No Swift host,
no screen takeover. Per entry: first `commit` must arrive with no
`Cannot find module` anywhere.

```
=== live shell (hello + widgets): surfaces=deck,welcome,shell
  [shell] texts: 05:25:16 AM | Hello from Svelte | Deck — 0 listening · …
  [welcome] texts: Welcome to QuickZshSvelte | …
  RESULT: BOOT OK
=== live theme float:        surfaces=float-bar        texts: Desktop | 0% | 0.0G | 100% | Fri Dec 25 | 5:25 AM   BOOT OK
=== live theme home:         surfaces=home-bar         texts: Desktop | 100% | Fri Dec 25 | 5:25 AM               BOOT OK
=== live theme taskbar:      surfaces=taskbar          texts: 100% | 5:25 AM | Fri Dec 25                        BOOT OK
=== live theme workspace-dock: surfaces=workspace-dock texts: (empty root — dock only)                          BOOT OK
OVERALL: ALL BOOT OK
```

Contrast — the pre-rewrite backup booted the same way fails exactly as
reported originally (kept as the before-evidence):

```
{"type":"log","level":"warn","message":"Widget 'welcome.svelte' failed to load: error: Cannot find module '../../runtime/parts/Welcome.svelte' …"}
{"type":"log","message":"Reload of 'shell.svelte' failed: error: Cannot find module '../runtime/index.ts' …"}
```

Note: the live daemon was not restarted by this task (headless subprocess
proof only); the running app picks the rewritten config up on its next
reload/restart (`quickzsh-svelte reload`).

## 11. Loose ends fixed — builder `.ts` widgets, legacy `shell.tsx` removal, init tsconfig (Tasks AO/AP/AQ, 2026-12-25)

Three loose ends from the bare-import pass (§10), fixed in one sweep:

- **LE1 — `.ts` builder widgets load (AO).** `runtime/runner.ts` now accepts
  plain `widgets/*.ts` (not `*.test.*`, `*.d.ts`, `*.svelte.ts`, or `_`/dot
  prefixed) alongside `.svelte`, in load *and* hot-reload detection. The
  default export is called with no args (no transport seam — builder widgets
  have none); the result is duck-typed for `toSurfaceDescriptor(name)` (else
  `buildTree()`), and wrapped in a generated component rendering the
  descriptor's host markup with handler ids dispatching into the builder's
  handler map. Semantics are a **static snapshot** at load/reload — no
  reactive re-render between reloads (`clock.time` reads as-of-load).
  `runtime/runner.test.ts` covers a `.ts` builder widget (counter dispatch,
  edit-to-reload) coexisting with a `.svelte` widget. `Widgets.svelte` needed
  no change.
- **LE2 — legacy `shell.tsx` fallback deleted (AP).** Clean break, consistent
  everywhere: `RuntimeBridge.resolveEntryPath` resolves `.svelte` entries
  only; `FirstOpen` throws a migration alert if *only* `shell.tsx` exists
  (instead of silently init-scaffolding beside it); `install.sh` AUTO_INIT
  checks `shell.svelte` only; `doctor` warns (not ok) on a stray `shell.tsx`:
  `[warn] legacy shell.tsx found at … — quickzsh-svelte runs .svelte entries
  only; rename to shell.svelte after converting imports`. Doctor smokes
  (built binary, `/tmp/qz-aq`): (a) `shell.svelte` → `[ok] config: …`;
  (b) only `shell.tsx` → the warn line above; (c) empty → `[warn] no config …`
  as before.
- **LE3 — generated tsconfig resolves bun-types/svelte (AP).** `runInit`
  now emits `"types": ["bun-types", "node"]` + `typeRoots` into the runtime's
  `node_modules` (paths alone are not consulted for type-library lookup — that
  was the 99-error cause), plus `bun-types` → `bun-types/index.d.ts`
  (verified: no `bun-types.d.ts`), `svelte` → `svelte/types/index.d.ts`, and
  `svelte/*` → `[svelte/*.d.ts, svelte/types/*.d.ts, svelte/types/index.d.ts]`,
  keeping the `quickzsh-svelte` wildcards and `skipLibCheck`. The live
  `~/.config/quickzsh-svelte/tsconfig.json` was aligned to the same generated
  form (AQ; its `quickzsh-svelte` paths already pointed at this repo's runtime).

Docs aligned (AQ): every legacy-fallback passage in `README.md` +
`docs/{GETTING_STARTED,REFERENCE,ARCHITECTURE,WIDGETS}.md` rewritten to
"`.svelte` entries only; `doctor` warns on a stray `shell.tsx`"; WIDGETS.md /
REFERENCE.md / README now document `.ts` builder-widget loading + static
snapshot semantics; GETTING_STARTED notes init's generated tsconfig mappings.

Final gates (AQ, verbatim):

```
176 pass / 0 fail        [bun test runtime/]
tsc exit=0               [bunx tsc --noEmit -p tsconfig.json]
svelte-check: 0 errors, 0 warnings   [repo]
svelte-check: 0 errors, 0 warnings   [--tsconfig /tmp/qz-aq/fresh/tsconfig.json, fresh `init` output, run from that dir]
Build complete!          [swift build]
```

`shell.tsx` grep post-fix, classified: README/docs/Sources contain only the
doctor-warn / migration mentions above (plus `RuntimeBridge.swift`'s
"no legacy shell.tsx resolution" comment); §3/§7 rows in this document are
historical records of the pre-fix state, superseded by this section.
Leftover note: `doctor`'s config-dir resolution treats
`QUICKZSH_SVELTE_CONFIG` as a file path (parent dir is the config dir) — the
smokes above pass `<dir>/shell.svelte`; pre-existing AP-era behaviour,
unchanged here.

## References consulted

- Task AG read/run: this document (esp. §6 branding item, §4.1 smoke
  shapes); `Sources/QuickZshSvelte/main.swift` (`resolveConfigDir`/
  `runInit`); `scripts/build-app.sh`; `runtime/host-elements.d.ts`,
  `tsconfig.json`, `svelte.config.js` (namespace sites); reran
  `swift build`, `bun test runtime/`, `bunx tsc --noEmit`,
  `bunx svelte-check` (before and after the §8.4 fix), built-binary
  `init`/`new`/`widgets`/`doctor` into `/tmp/qz-ag/smoke`,
  `build-app.sh` into `/tmp/qz-ag/QuickZshSvelte.app` + `plutil`/
  `codesign` inspection, and the full `quickzsh` grep audit (§8.3).
- Task AB read/run: independent rerun of `bunx svelte-check` (0 errors,
  0 warnings), `bunx tsc --noEmit` (exit 0), `bun test runtime/`
  (161 pass / 0 fail), `swift build` (exit 0); `grep -rn svelte-ignore
  runtime examples` (0 matches); greps confirming the semantic fixes
  (`resolveTransport`/`TransportSource` in `runtime/hooks/transport.ts`,
  `getTransport` getter in `runtime/parts/FloatBar.svelte:206`, anchor
  validation inside the `attrs` `$derived.by` in
  `runtime/primitives/Surface.svelte:117-118` and `Overlay.svelte:117-118`).
  Consulted: VERIFICATION.md itself. Not consulted: code beyond the
  greps above (AA's per-site reasoning taken as given, gates re-proven).
- Task Z read/run: this document; `README.md`; `docs/{GETTING_STARTED,WIDGETS,REFERENCE,ARCHITECTURE}.md` (full); `runtime/components/Themes.svelte` + `runtime/widgets.svelte` headers; `runtime/parts/WorkspaceDock.svelte` header + name-resolution; `runtime/host/host.test.ts` Fix 2 cases; `runtime/parts/dock.test.ts` Fix 3 case; `Sources/QuickZsh/main.swift` init/new/widgets/doctor sites; `diff -rq` of both `Sources/` trees; reran `bun test runtime/`, `bunx tsc --noEmit`, `bunx svelte-check` (verbatim recount), `swift build`, built-binary `init`/`new`/`widgets`/`doctor` into `/tmp/qz-taskz`, runner+Themes and runner+workspace-dock smokes.
- Task V read/run: prior `VERIFICATION.md`; `package.json`;
  `runtime/parts/index.ts` (ours, full) vs upstream
  `quickzsh-main/runtime/parts/index.ts`; upstream export lists for
  `runtime/{builder,css,index,primitives,protocol,reconciler,windows,widgets}.ts(x)`,
  `runtime/wm/*`, `runtime/components/*`, `runtime/parts/*` (grep of
  `^export`); ours for `runtime/{wm/index,wm/ring,wm/types,windows,widgets,registries,css,protocol,builder}.ts`;
  `runtime/styles/global.css`; `runtime/components/Themes.svelte` and
  `runtime/widgets.svelte` headers; `runtime/parts/WorkspaceDock.svelte`
  (gate logic); `examples/themes/*.svelte`, `examples/custom-shell.svelte`,
  `examples/shell.svelte` imports; `scripts/*.sh` + `Package.swift`
  (branding grep); `diff -rq` of both `Sources/` trees.
- Task outcome summaries as given in the brief (Tasks N/O/P/U/W/X/Y, plus the
  stage-1 Task H/M verification history carried in the prior document).
- **Not consulted:** upstream `Sources/` file contents beyond the
  `diff -rq` identity check, upstream `docs/*` prose (Task U owned the
  rewrite), `quickzsh-main/CHANGELOG.md`/`CONTRIBUTING.md`, wiki pages.
- Task AQ read/run: AO/AP diffs + summaries as given; `README.md`, `docs/{GETTING_STARTED,REFERENCE,ARCHITECTURE,WIDGETS}.md` (shell.tsx / `.ts`-widget passages); `main.swift` generated tsconfig; live `~/.config/quickzsh-svelte/tsconfig.json`; reran `swift build`, `bun test runtime/`, `bunx tsc --noEmit`, repo + fresh-init `svelte-check`, built-binary `init`/`doctor` smokes (a/b/c above); `shell.tsx` grep classification. Not consulted: AO/AP internals beyond their diffs (runner/FirstOpen/RuntimeBridge/install.sh changes taken as given, gates re-proven).
- Task AN read/run: `git diff` of the AL/AM working tree; `diff -r` live
  config vs `examples/`; live import grep; `Sources/QuickZshSvelte/main.swift`
  `runInit` tsconfig + `RuntimeBridge.resolveRuntimeDir`;
  `runtime/runner.test.ts` subprocess + config-dir harnesses (boot harness
  modelled on them); reran `bun test runtime/`, `bunx tsc --noEmit`,
  `bunx svelte-check`, `swift build`; live-entry boots (§10.2) of the
  rewritten config and, for contrast, of the pre-rewrite backup.
  Not consulted: Task AL/AM internals beyond their diffs and the §10
  summary above; Swift host/UI code beyond `resolveRuntimeDir`.
