# Reference

Unless noted otherwise, sizes are in points, angles are in degrees, and durations/delays are in seconds. New to quickzsh-svelte? Start with [Getting Started](GETTING_STARTED.md) or [Widgets](WIDGETS.md).

Authoring surface in this repo: `.svelte` components + `.svelte.ts` runes
factories. Imports below use bare `quickzsh-svelte` specifiers (subpaths
map into the in-repo `runtime/…` paths) — the forms `examples/` and a
copied config folder both use.
The Swift host, CLI commands (`quickzsh-svelte …`), config paths
(`~/.config/quickzsh-svelte/`), protocol and CSS engine follow upstream, with
branding renamed — clean break: old `QUICKZSH_*` env vars and the old
`quickzsh` config dir are no longer read, and an old upstream install
coexists separately.

- [CLI commands](#cli-commands)
- [Windows](#windows)
- [Content components](#content-components)
- [Style props](#style-props)
- [Colors](#colors)
- [Hooks (runes factories)](#hooks)
- [Ready-made parts](#ready-made-parts)
- [CSS](#css)
- [Chainable builder API](#chainable-builder-api)
- [Environment variables](#environment-variables)
- [Limitations](#limitations)

## CLI commands

The upstream command set, renamed to `quickzsh-svelte`, with one Swift-side update (Fix 1): the host
scaffolding writes Svelte filenames — `init` copies `examples/shell.svelte`
+ `examples/widgets/welcome.svelte` (plus the theme examples), `new` defaults
to `.svelte` widgets (`--ts` for a plain `.ts` builder widget), `widgets` lists
`.svelte`/`.svelte.ts` plus legacy extensions, and the default entry
resolves `~/.config/quickzsh-svelte/shell.svelte` →
`examples/shell.svelte` (`.svelte` entries only). `QUICKZSH_SVELTE_CONFIG` is accepted as an
entry file or a config dir containing `shell.svelte`. See [README — Swift host contract](../README.md#swift-host-contract-unchanged-wire-protocol).

| Command | What it does |
| --- | --- |
| `quickzsh-svelte start [path/to/shell.svelte]` | Start the daemon in the background (uses LaunchAgent if installed and no entry is passed) |
| `quickzsh-svelte stop` (alias `quit`) | Stop the daemon (boots out the LaunchAgent if loaded) |
| `quickzsh-svelte restart [path/to/shell.svelte]` | Stop, then start |
| `quickzsh-svelte run [path/to/shell.svelte]` | Run in the foreground until Control-C |
| `quickzsh-svelte reload` | Restart the Bun worker and reload config |
| `quickzsh-svelte init [dir]` | Create a starter config without overwriting existing files: `shell.svelte`, `widgets/welcome.svelte`, `themes/*.svelte` (from `examples/`), `style.css`, `tsconfig.json` |
| `quickzsh-svelte config` | Print the resolved config directory |
| `quickzsh-svelte new <name> [--overlay\|--ts]` | Create `widgets/<name>.svelte` by default (name suffixes `.svelte.ts`/`.svelte`/`.tsx`/`.ts` stripped; `--ts` makes a plain `.ts` widget, `--overlay` a `.svelte` Overlay widget) |
| `quickzsh-svelte widgets` | List widget files as `active`, `disabled` (leading `_`), or `empty` (`.svelte`/`.svelte.ts` plus legacy `.tsx`/`.ts`/`.jsx`/`.js`; `*.test.*` excluded) |
| `quickzsh-svelte edit [on\|off]` | Toggle visual drag-to-place mode |
| `quickzsh-svelte edit reset [id]` | Forget saved position for one window, or all windows |
| `quickzsh-svelte theme [id\|list\|toggle\|...]` | Open/close the theme picker (`toggle`, `open`, `close`, `previous`, `next`, `choose`), list themes, or switch directly by id. `quickzsh-svelte profile` still works |
| `quickzsh-svelte status` | Print daemon PID, config path, edit state, and mounted windows |
| `quickzsh-svelte doctor` | Check macOS version, Bun, runtime, PATH, config, daemon, signing, WM detection, and Spotify `.env` |
| `quickzsh-svelte list` | List mounted window ids |
| `quickzsh-svelte ctl <id> <command...>` | Send arguments to a [`registerControl`](#state-and-control) handler (or `<id> reset-position` for a surface) |
| `quickzsh-svelte logs [-f\|--follow]` | Show the last 80 lines of `~/Library/Logs/quickzsh-svelte.log` (`-f` follows) |
| `quickzsh-svelte service install [path/to/shell.svelte]` | Install and start `~/Library/LaunchAgents/com.quickzsh-svelte.agent.plist` |
| `quickzsh-svelte service uninstall` | Stop and remove the LaunchAgent |
| `quickzsh-svelte service status` | Report whether the LaunchAgent is installed and running |

Running `quickzsh-svelte` with no arguments behaves like `quickzsh-svelte run` (the host's
default entry resolution looks for `shell.svelte`, then
`examples/shell.svelte` — or pass your entry / set
`QUICKZSH_SVELTE_CONFIG`).

## Windows

`Pill`, `Card`, `Surface`, and `Overlay` accept these window props:

| Prop | Default | Meaning |
| --- | --- | --- |
| `id` | Widget filename | Identifier for CSS `#id`, `quickzsh-svelte ctl`, and `quickzsh-svelte edit reset` |
| `at` | `"top-right"` (or `"top-left"` if `x`/`y` set) | Anchor (`top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`, `notch`) or `[x, y]` in points or `"50%"` |
| `anchor`, `x`, `y` | | Lower-level equivalents of `at`. `x` and `y` count from the top-left of the whole screen, `y` goes down, and margins are ignored |
| `marginX`, `marginY` | `16` | Gap from the edge for named anchors. Use `0` to touch the edge. The menu bar and a visible Dock count as edges |
| `width`, `height` | Fits content | Fixed size in points; `width` also accepts a screen percentage such as `"100%"` |
| `screen` | `"main"` | `"main"` (the display that is active when the window is placed), `"primary"` (the one with the menu bar in System Settings), `"builtin"`, or `"all"` |
| `level` | `"floating"` (`"overlay"` for `Overlay`) | Stacking order, lowest to highest: `"desktop"`, `"normal"`, `"floating"`, `"popover"`, `"status"`, `"above-menu"`, `"menu"`, `"overlay"` |
| `showInFullscreen` | `true` only for `"above-menu"` and `"overlay"` | Stay visible during native macOS full-screen Spaces and window-manager full screen. When hidden, clicks pass through to the app behind |
| `clickThrough` | `false` (`true` for `Overlay`) | `true` passes all clicks through; `"auto"` passes clicks only on transparent areas |
| `onClickOutside` | | Called when the user clicks anywhere outside the window |
| `draggable` | `false` | Allow dragging outside edit mode |
| `radius` | `12` | Corner radius. `Pill` and `Card` use `--radius` instead, and `Overlay` uses `0` |
| `reserveSpace` | `false` | Shorten windows that would sit under this bottom bar (needs Accessibility) |
| `replacesDock` | `false` | Hide the Dock while this window is on screen; restarts the Dock |
| `rememberPosition` | `true` | `false` prevents dragging in edit mode and ignores saved positions |
| `glass` / `blur` | | `true` (`"hud"`), `false` (off), or a material: `"hud"`, `"popover"`, `"sidebar"`, `"menu"`, `"under-window"`, `"sheet"`, `"header"` |
| `appearance` | `"dark"` | `"dark"` or `"light"` tint for the window's `glass` or `blur`. It doesn't follow the system setting |
| `shadow` | `true` when glass is set | Window drop shadow |
| `suppressMenuBar` | `false` | Temporarily fade the macOS menu bar while hovering the window's top zone |

Windows also accept layout and visual props (`padding`, `gap`, `align`, `justify`, `background`, `gradient`, `gradientDirection`, `radius`, `borderColor`, `borderWidth`, `opacity`, `spring`, `enter`, `exit`, plus shorthands `p`, `px`, `py`, `w`, `h`, `bg`, `r`, `class`).

- **`Pill`** and **`Card`** apply theme defaults (`--glass`, `--border`, `--radius`, `--gap`, `--pill-px`/`--pill-py` or `--card-pad`), shadow, text inheritance, `hover`, `press`, `animate`, `delay`, and mouse handlers.
- **`Card`** adds header props: `title`, `subtitle`, `icon`, and `accent`.
- **`Surface`** is bare until you style it.
- **`Overlay`** spans the full screen (`fullscreen: true`), uses `level="overlay"`, and passes clicks through by default; set `clickThrough="auto"` if it has interactive children.

When a single widget file returns multiple windows without explicit `id`s, the first uses the filename and the rest get `-2`, `-3`, and so on.

## Content components

Each is a `.svelte` component under `runtime/primitives/` (Kit kinds under
`runtime/components/`), barrelled by `runtime/index.ts` /
`runtime/components/index.ts`. Children are snippets (`{@render children()}`).

| Component | Props | Notes |
| --- | --- | --- |
| `Shell` | `children`, `menuBarIcon`, `transport` | Root of your shell entry. `menuBarIcon={false}` hides the menu bar icon. Forward `transport` so fullscreen sync reaches the host |
| `Widgets` | `transport` | Mounts active `widgets/*.svelte` files next to the entry (`runtime/widgets.svelte`) |
| `Themes` | `themes?`, `initial?`, `hotkey?`, `transport?` | Shows the active theme and the picker, opened by `hotkey` such as `"alt+p"`. `themes` is your explicit list of `{ id, Component, summary?, preview?, css? }` (or the `setThemes()` registry); there is no `themes/` folder auto-discovery. `initial` is the theme used until one is chosen. Style with `#themes` |
| `Row`, `Column` | Style props + `children` | Horizontal or vertical flex layout |
| `Stack` | Style props + `children` | Overlapping children, centered |
| `Box` | Style props + `children` | Single-child container (background, border, clip, fixed size). Use `Row`, `Column`, or `Stack` for multiple children |
| `Spacer` | `width`, `height`, `flex` | Expands to fill free space, or reserves fixed space |
| `Text` | `text` or children, `size`, `weight`, `color`, `font`, `letterSpacing`, `textAlign`, `maxLines`, `tabular`, `monospace` | `maxLines` defaults to `1`; overflowing single-line text truncates with `…` |
| `Marquee` | Same as `Text` | Scrolls continuously when text exceeds its available width |
| `Icon` | `name`, `size`, `weight`, `color` | Renders an [SF Symbols](https://developer.apple.com/sf-symbols/) glyph; an unknown name draws nothing |
| `Image` | `src`, `width`, `height` | Loads a remote URL or a full local path (`~/` supported). For a file beside your code, use `import.meta.dir`. Default size 48 × 48 |
| `Button` | `label` or children, `icon`, `onClick`, `active`, `tint`, `size`, `diameter` | Pill button when labeled, circular icon button when icon-only |
| `Slider` | `value` (`0..1`), `onChange`, `onCommit`, `fillColor`, `trackColor`, `baseHeight`, `hoverHeight`, `knobSize`, `showKnobOnHover` | Smooth interactive scrub bar |
| `Segmented` | `icons`, `value` (index), `onChange(index)`, `fillColor`, `tint` | Sliding icon switcher |
| `Equalizer` | `playing`, `color` | Animated audio level bars |
| `Badge` | `icon`, `color`, `children` | Compact tinted pill tag |
| `Ring` | `value` (`0..1`), `size`, `stroke`/`color`, `trackColor`, `strokeWidth`, `label`, `labelSize` | Circular progress gauge |
| `Bar` | `value` (`0..1`), `width`, `height`, `color`, `trackColor` | Horizontal progress bar |
| `Circle` | `size`, `fill`, `stroke`, `strokeWidth`, `lineCap`, `progress` (`0..1`), `trackColor`, `dash` | Vector circle / arc |
| `Path` | `d`, `viewBox`, `size`, `fill`, `stroke`, `strokeWidth`, `lineCap`, `lineJoin`, `dash`, `strokeStart`, `strokeEnd` | SVG path (`M/L/H/V/C/S/Q/T/Z`) |
| `Line` | `x1`, `y1`, `x2`, `y2`, `stroke`, `strokeWidth`, `lineCap`, `dash` | Vector line segment |

Font weights: `"ultralight"`, `"thin"`, `"light"`, `"regular"`, `"medium"`, `"semibold"`, `"bold"`, `"heavy"`.

## Style props

All content components accept:

| Group | Props |
| --- | --- |
| Size | `width`, `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `flex` |
| Spacing | `padding`, `paddingX`, `paddingY`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `gap` |
| Alignment | `align`: `"start"`, `"center"`, `"end"`, `"stretch"`. `justify`: `"start"`, `"center"`, `"end"`, `"between"`, `"around"` |
| Positioning | `x`, `y`; or `position="absolute"` with `top`, `right`, `bottom`, `left` |
| Appearance | `background`, `gradient` (`string[]`), `gradientDirection` (`"vertical"`, `"horizontal"`, `"diagonal"`), `borderColor`, `borderWidth`, `radius`, `earRadius` (concave top flares), `opacity`, `scale`, `rotation`, `clip` |
| Shadow | `shadow`, `shadowColor`, `shadowRadius`, `shadowOpacity`, `shadowOffsetY` |
| Motion | `spring`, `delay`, `enter`, `exit`, `hover`, `press`, `animate`, `animateDuration` |
| Pointer | `onClick`, `onRightClick`, `onScroll(deltaY)`, `onHoverStart`, `onHoverEnd`, `cursor` (`"auto"`, `"default"`, `"pointer"`) |
| Identity | `id`, `className` |

Shorthands: `p`, `px`, `py`, `w`, `h`, `bg`, `r`, `class`.

## Colors

Colors accept `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(r, g, b)`, `rgba(r, g, b, a)`, or built-in palette tokens:

| Token | Meaning |
| --- | --- |
| `primary`, `dim`, `faint` | Off-white at 100%, 56%, and 30% opacity |
| `surface`, `track`, `rim` | White at 10%, 18%, and 11% opacity |
| `ink` | Near-black for text on light surfaces |
| `notch`, `black`, `white`, `clear` | Literal colors |
| `accent` | Fixed green token (independent of CSS `--accent`) |

To use your `--accent` variable from the global stylesheet inside a
`.svelte.ts`/`.svelte` module, call `getThemeVar("--accent", "#34d399")`
(from `runtime/css.ts`).

## Hooks

Runes factories in `runtime/hooks/*.svelte.ts`, barrelled by
`runtime/hooks/index.ts` and re-exported from `runtime/index.ts`. The
pattern: create the factory with the `transport` prop, pass its
`subscribe()` return to `$effect`, and read fields through the getters
(destructuring freezes the first snapshot):

```svelte
<script lang="ts">
  import { createBattery } from "quickzsh-svelte/hooks/battery.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport }: { transport?: SystemTransport } = $props();
  const battery = createBattery(transport);
  $effect(() => battery.subscribe());
</script>

{battery.percent}%
```

`subscribe()` is ref-counted: the Swift `subscribe` topic is sent when the
first subscriber arrives and dropped at zero. Local state is runes
(`$state`/`$derived`/`$effect`); there are no exported state/context/interval
hook helpers in this runtime.

### Live OS and hardware data

Native monitors activate lazily when subscribed and emit current values immediately on startup and reload.

| Factory | Update source | Returns (getters) |
| --- | --- | --- |
| `createClock({ intervalMs? }?)` | Timer in Bun (no transport needed) | `time`, `timeWithSeconds`, `weekday`, `date`, `now` (`Date`) |
| `createBattery(transport)` | IOKit power source & Low Power notifications | `percent`, `charging`, `pluggedIn`, `lowPowerMode`, `hasBattery` |
| `createSystemStats(transport)` | 2 s timer | `cpu` (`0..100`), `memoryPercent` (`0..100`), `memoryUsedGB`, `memoryTotalGB` |
| `createDisk(transport)` | 15 s timer | `freeGB`, `usedGB`, `totalGB`, `usedPercent`, `path` |
| `createNetwork(transport)` | `NWPathMonitor` events | `connected`, `interfaceType`, `interfaceName`, `ip`, `isExpensive`, `isConstrained` |
| `createAudio(transport)` | Core Audio property listeners | `volume` (`0..100`), `muted`, `deviceName` |
| `createFrontApp(transport)` | `NSWorkspace` activation notifications | `name`, `bundleId` |
| `createAppearance(transport)` | macOS theme & accent notifications | `dark`, `accentColor` |
| `createScreen(transport)` | Display parameter notifications | `width`, `height`, `visibleWidth`, `visibleHeight`, `scale`, `hasNotch`, `notchWidth`, `notchHeight`, `notchCenterX`, `menuBarHeight`, `displays` |
| `createWindows(transport)` | Accessibility and `NSWorkspace` notifications | `trusted`, `apps` (each with `pid`, `name`, `path`, `active`, `hidden`, `windows`) |
| `createTaskbarApps(transport, { pinsFile?, readDockApps? }?)` | `createWindows` + pins file watcher | `trusted`, `apps` (pins first), `togglePin(app)` |

`Ring` and `Bar` take values from `0` to `1`—divide percentages by `100` (e.g., `stats.cpu / 100`).

`createWindows()` lists running apps. Each app's `windows` list has `id`, `title`, `focused`, `minimized` and `fullscreen` for every window. Until you give QuickZshSvelte the Accessibility permission, `trusted` is `false` and every `windows` list is empty.

These functions control other apps and their windows (`runtime/windows.ts`,
transport-first — the transport is the runner's, forwarded as a prop).
`windowId` is a window's `id`, and `pid` is an app's `pid`:

| Function | What it does |
| --- | --- |
| `requestWindowAccess(transport)` | Ask macOS for the Accessibility permission |
| `controlWindow(transport, windowId, action)` | `"focus"` (also brings back a minimized window or hidden app), `"minimize"`, `"close"`, `"fullscreen"` (enters or leaves full screen) or `"next-display"` |
| `placeWindow(transport, windowId, [x, y, width, height])` | Move and resize a window. The numbers go from `0` to `1`, as a share of the display without the menu bar and Dock: `[0, 0, 0.5, 1]` is the left half |
| `controlApp(transport, pid, action)` | `"hide"`, `"unhide"`, `"quit"` or `"force-quit"` |
| `createWindowActions(transport)` | The same four bundled as `{ requestWindowAccess, controlWindow, placeWindow, controlApp }` |

### Files and shell commands

There is no public file/command hook factory in this runtime. For a file
watcher, follow `createTaskbarApps` (`runtime/hooks/taskbarApps.svelte.ts`):
a `.svelte.ts` module holding `$state` content, an `fs.watch` started in
`subscribe()` and torn down by its cleanup. Build the same shape for shell
commands before reaching for anything else.

### State and control

State is runes in the component: `let n = $state(0)`,
`const label = $derived(...)`, side effects in `$effect(...)`. The
control/hotkey registries live in `runtime/registries.ts` (re-exported by
`runtime/components/index.ts`), latest-handler-wins, cleanup unregisters:

`registerControl(id, handler)` handles `quickzsh-svelte ctl <id> <args...>` while
the `$effect` that registered it is alive. Returning a string prints it to
the caller's terminal. Handlers must reply within **1.5 seconds**.

`registerHotkeys({ "ctrl+alt+k": handler })` registers system-wide shortcuts
while mounted. Join `cmd`, `alt`, `ctrl` and `shift` with a character,
`left`, `right`, `up`, `down`, `return`, `escape`, `space` or `tab`. No
macOS permission is needed.

### Window manager connectors

`createWindowManager(transport, id?)` (`runtime/wm/windowManager.svelte.ts`)
connects bars and widgets to the active window manager without hardcoding
one. By default it auto-detects the first available built-in connector
(currently [ring-wm](https://github.com/1knth/ring-wm)) and stays completely
inert with zero background polling when none is installed. Subscribe it like
the other factories (`$effect(() => wm.subscribe())`).

| Export | Purpose |
| --- | --- |
| `createWindowManager(transport, id?)` | Returns `{ id, name, connected, workspaces, tabs, mode, fullscreen, focusWorkspace, cycleWorkspace, setSpace, leaveMode, focusTab, cycleTab, focusWindow, setLayout, toggleFullscreen }`, plus `layout`, `shortcuts` and each workspace's `windows` when the window manager reports them. Optional actions safely no-op if unsupported. |
| `createReservedBottom(transport?, initialHeight?)` | Keeps windows clear of a bottom bar: exposes `height`, `setHeight(h)`, `keepWindowsClear` (pass as the window's `reserveSpace`), `connected`, and `subscribe()`. Asks the connected window manager for a gap; with none connected `keepWindowsClear` is `true`. |
| `createFullscreenSync(transport)` | Forwards the active connector's fullscreen flag to Swift (`<Shell>` uses it internally; reach for it only in custom shells) |
| `setWindowManager(id \| null)` | Pin a specific connector id (e.g. `"ring"`), `"none"` to disable WM integration, or `null` to auto-detect. |
| `registerWindowManager(connector)` | Register a custom `WindowManagerConnector` at runtime (or replace one by `id`). |
| `unregisterWindowManager(id)` | Remove a registered connector by `id`. |
| `getWindowManager(id?)` / `listWindowManagers()` | Inspect the active or registered connectors. |

When a window manager reports full screen, QuickZshSvelte hides surfaces with `showInFullscreen` off automatically—no manual `wm.fullscreen` check is needed in custom bars or widgets.

To contribute a built-in connector for another macOS window manager, see the upstream contributing guide.

## Ready-made parts

Import these from `runtime/parts/index.ts` (re-exported by
`runtime/index.ts`), or by path from `runtime/parts/<Name>.svelte`. For the
names you can use in `colors`, see the starter theme with the same bar, such
as `examples/themes/taskbar.svelte`. Forward the runner's `transport` prop
to parts whose hooks need it.

| Part | Props |
| --- | --- |
| `Taskbar` | `height` (`44`), `hideDock` (`false`), `colors`, `transport` |
| `HomeBar` | `height` (`30`), `colors`, `transport` |
| `FloatBar` | `colors`, `transport` |
| `WorkspaceDock` | `hideDock` (`false`), `colors`, `transport`. With no window-manager connector available it shows a non-empty "<name> isn't running" + Open notice after the connect grace instead of rendering nothing |
| `NotchIsland` | See [Notch island](NOTCH_ISLAND.md#configuration) |
| `ControlCenter` | The panel `HomeBar`'s toggle opens; mountable standalone |
| `Welcome` | The welcome guide card (also shipped as `examples/widgets/welcome.svelte`) |
| `WindowList`, `AppMenu`, `StartMenu` | Taskbar popups (`runtime/parts/TaskbarPopups.svelte`) |
| `FloatPreview`, `HomePreview`, `TaskbarPreview`, `WorkspaceDockPreview` | Inert theme-picker previews; `FloatPreview` is the one `FloatBar.svelte` defines, re-exported by `ThemePreviews.svelte` |

## CSS

Styling is split in two, mirroring the runtime itself:

- **The one global sheet** next to your entry — `global.css` (the legacy
  name `style.css` is also accepted) — holds classes/variables shared
  **across** components and `:root` theme variables. It is parsed by
  quickzsh-svelte's own lightweight CSS engine (not a browser), and editing it
  restyles live without a remount. Runtime counterpart:
  `runtime/styles/global.css`.
- **Sibling `<Name>.css`** next to each `<Name>.svelte` holds that
  component's own rules (all runtime primitives/parts follow this:
  `runtime/primitives/Row.css`, `runtime/parts/FloatBar.css`, …). A sibling
  sheet reloads like its component.

Explicit props override CSS in both sheets.

### Theme variables

Read by `Pill`, `Card`, `Ring`, `Bar`, and `Badge` from `:root`:

| Variable | Default | Used for |
| --- | --- | --- |
| `--accent` | `#34d399` | Rings, bars, badges, and card icons |
| `--glass` | `hud` | Default glass material |
| `--border` | `#ffffff1c` | Default border color |
| `--radius` | `16px` | Default corner radius |
| `--gap` | `8px` | Default child gap |
| `--pill-px`, `--pill-py` | `12px`, `7px` | Pill horizontal and vertical padding |
| `--card-pad` | `14px` | Card padding |

Custom variables work with `var(--name, fallback)` and `getThemeVar` / `getThemeNumber`. A theme's `css` is layered on top of the global sheet (with `setBaseCss(css)` for component defaults below it).

### Supported selectors

`#id`, `.class`, tag names (`surface`, `pill`, `card`, `badge`, `row`, `column`, `stack`, `box`, `text`, `marquee`, `icon`, `button`, `slider`, `segmented`, `equalizer`, `image`, `circle`, `path`, `line`), descendant chains (e.g., `#hello text`), and `:hover` / `:active` (limited to visual patch keys: `opacity`, `scale`, `rotation`, `offsetX`/`offsetY`, `background`, `borderColor`, `radius`).

### Supported properties

| Group | Properties |
| --- | --- |
| Size | `width`, `height`, `min-width`, `max-width`, `min-height`, `max-height`, `flex` (points/px only; `%` is supported on `x` and `y`, not CSS `width`) |
| Spacing | `padding` (1, 2, or 4 values), `padding-top`/`right`/`bottom`/`left`, `padding-x`, `padding-y`, `gap` |
| Alignment | `align-items` / `align`, `justify-content` / `justify` |
| Position | `position`, `top`, `right`, `bottom`, `left`, `x`, `y` |
| Look | `background` / `background-color`, `linear-gradient(...)`, `border`, `border-color`, `border-width`, `border-radius` / `radius`, `opacity`, `overflow` (`hidden`/`clip` only), `box-shadow` / `shadow` (boolean toggle), `backdrop-filter` / `blur`, `transform` (`scale`, `rotate`, `translate`, `translateX`, `translateY`), `fill`, `stroke`, `stroke-width` |
| Text | `color`, `font-size`, `font-weight`, `font-family`, `letter-spacing`, `text-align` |
| Motion | `spring`, `enter`, `exit`, `delay`, `animate`, `animate-duration` |
| Windows | `anchor`, `screen`, `margin-x`, `margin-y`, `level`, `fullscreen`, `show-in-fullscreen`, `click-through`, `draggable`, `remember-position`, `appearance` |

In CSS, `click-through` can only be `true` or `false`. For `"auto"`, use the `clickThrough` prop.

Note: `backdrop-filter: blur(...)` always selects the `hud` material; pass a material name (e.g., `backdrop-filter: popover;` or `blur: sidebar;`) to choose another.

## Chainable builder API

For plain `.ts` modules without markup (`runtime/builder.ts`): `pill`, `card`, `surface`, `overlay`, `row`, `col`, `stack`, `box`, `spacer`, `text`, `marquee`, `icon`, `btn`, `iconBtn`, `ring`, `bar`, `badge`, `circle`, `path`, `line`, `img`, `equalizer`, `slider`, `segmented`, and `fragment`.

Most methods match prop names. Shorter aliases include `cls` (`className`), `bg` (`background`), `pad` (`padding`), `margin(x, y?)` (`marginX`/`marginY`), `w`/`h`/`minW`/`maxW`/`minH`/`maxH`, `rotate` (`rotation`), `onHover(start?, end?)`, and `keyed` (`key`).

Boundaries, honestly: builders produce protocol `UINode` trees, they do not
instantiate Svelte components. `build()` returns just the node (callbacks
become path-based handler ids, and the map behind them is discarded);
`buildTree()` returns `{ node, handlers }` and `toSurfaceDescriptor(id)`
returns `{ descriptor, handlers }` — keep the map to dispatch events.
Surface-only fields (`blur`, anchor, level, …) exist only on the
descriptor, and a surface builder nested inside a node builder expands to
its container node only. (`segmented()`, `onChange()` and `onCommit()` are
additions over upstream.) As a `widgets/*.ts` file whose default export is a
no-arg builder function, the runner loads it via `toSurfaceDescriptor()` /
`buildTree()`; the tree is a static snapshot evaluated at load/reload (no
reactive re-render between reloads — e.g. `clock.time` reads as-of-load).

## Environment variables

All use the `QUICKZSH_SVELTE_` prefix (clean break: old `QUICKZSH_*` names are no longer read):

| Variable | Purpose |
| --- | --- |
| `QUICKZSH_SVELTE_CONFIG` | Path to a custom shell entry file, or to a config dir containing `shell.svelte` (`.svelte` entries only) |
| `QUICKZSH_SVELTE_BUN` | Path to the `bun` executable. Without it, QuickZshSvelte uses the Bun inside the app, then the one on your `PATH` |
| `QUICKZSH_SVELTE_RUNTIME` | Path to a custom `runtime/` directory |
| `QUICKZSH_SVELTE_SIGN_IDENTITY` | Code-signing identity used by `scripts/install.sh` and `scripts/dmg.sh` |
| `QUICKZSH_SVELTE_PATCH` | Set to `1` by the Swift host for the Bun worker (internal) |

The LaunchAgent does not inherit terminal environment variables. Pass an explicit path to `quickzsh-svelte service install /path/to/shell.svelte` to pin a non-default config at login.

## Limitations

- **macOS 14+ only**; no Linux or Windows support.
- **No keyboard focus or text inputs:** Windows are non-activating panels (`canBecomeKey = false`), so key presses are not delivered to widgets, except shortcuts registered with `registerHotkeys`.
- **No scrollable containers:** `overflow: hidden` clips only; there is no scroll view.
- **Percentage `width` is window-only:** `"100%"` works on `Surface`/`Pill`/`Card` `width` props, not on child nodes or CSS `width`.
- **Private SkyLight APIs:** Fullscreen-space visibility detection and `suppressMenuBar` depend on dynamically loaded `SkyLight.framework` symbols and degrade gracefully if macOS changes them.
- **Ad-hoc signing resets TCC permissions:** Sign with a persistent local certificate (`QuickZshSvelte Local Signing` or `QUICKZSH_SVELTE_SIGN_IDENTITY`) to keep Bluetooth and Automation approvals across rebuilds.
- **State resets on reload:** Saving a widget resets that widget's `$state`. Saving the shell entry, a theme or a shared helper, or running `quickzsh-svelte reload`, resets them for every widget. Dragged window positions, the chosen theme and taskbar pins stay saved on disk.
- **`ctl` timeout:** `quickzsh-svelte ctl` commands time out after 1.5 seconds.
- **`.svelte` entries only:** a pre-Svelte `~/.config/quickzsh-svelte/shell.tsx` no longer resolves. `doctor` warns on a stray `shell.tsx` (`[warn] legacy shell.tsx found at … — quickzsh-svelte runs .svelte entries only; rename to shell.svelte after converting imports`) and the config status is not ok until you convert/rename it.
