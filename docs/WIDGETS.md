# Widgets

A widget is a top-level `.svelte` file in `widgets/` next to your shell entry
with a default-exported component. Save the file and it appears on screen
automatically. (The runner loads `widgets/*.svelte` and plain builder
`widgets/*.ts` — see [Plain TypeScript](#plain-typescript-without-markup-builder);
subfolder files are not auto-loaded. Put shared logic in a `.svelte.ts`
helper and import it.)

```svelte
<!-- widgets/hello.svelte -->
<script lang="ts">
  import { Icon, Pill, Text } from "quickzsh-svelte";
  import { createClock } from "quickzsh-svelte/hooks/clock.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
  const clock = createClock();
  $effect(() => clock.subscribe());
</script>

<Pill at="top-right">
  <Icon name="heart.fill" size={12} color="#f472b6" />
  <Text weight="semibold">hello</Text>
  {clock.time}
</Pill>
```

(See `examples/hello.svelte` and `examples/widgets/welcome.svelte` in the
repo for complete files. Adjust the relative import paths to your layout.)

`transport` is handed to every widget by `<Widgets>` (forwarded from your
shell entry). It is the `SystemTransport` the `createX(transport)` hook
factories take. Widgets that declare no props ignore it harmlessly.

The filename without its extension becomes the widget's default `id` (`#hello` in the global CSS and `quickzsh-svelte edit reset hello` in the terminal).

## Config directory layout

`quickzsh-svelte init` creates `~/.config/quickzsh-svelte/` with the host's starter files:
`shell.svelte`, `widgets/welcome.svelte`, and `themes/*.svelte` copied from
this repo's `examples/` (`.svelte` entries only: a stray legacy `shell.tsx`
is warned on by `doctor`, not run). The layout the **runner** loads — the one that matters for
authoring — is:

| Path | Behavior |
| --- | --- |
| `widgets/<name>.svelte` | Auto-loaded as an active widget (files starting with `_` or `.`, and `*.test.*` files, are ignored). A new setup includes the welcome guide, `welcome.svelte` |
| `widgets/<name>.ts` | Auto-loaded as a builder widget: its default export is called with no args and must return a builder from `quickzsh-svelte/builder.ts` (`toSurfaceDescriptor()`/`buildTree()`); static snapshot at load/reload, no reactive re-render. `_`/`.`-prefixed, `*.test.*`, `*.d.ts` and `*.svelte.ts` files are ignored |
| `widgets/_helper.svelte.ts`, `widgets/subdir/*` | Ignored by the auto-loader; import them from your widgets. Editing a shared helper restarts the worker (see below) |
| `themes/` | Your theme `.svelte` files live here; your shell wires them into `<Themes>` explicitly — this runtime does not auto-discover the folder |
| `global.css` (legacy: `style.css`) | The one global stylesheet next to the entry: shared classes + `:root` variables, applied to every window. Component-only rules go in a sibling `<Name>.css` next to `<Name>.svelte` |
| `shell.svelte` (the host default entry; also passable explicitly or via `QUICKZSH_SVELTE_CONFIG` as entry file or config dir — `.svelte` entries only, a stray legacy `shell.tsx` is warned on by `doctor`, not run) | Root entry point; `<Widgets />` mounts everything from `widgets/` |
| `tsconfig.json` | Points your editor's TypeScript language server at the installed runtime types |

### How hot reload behaves

The runner (`runtime/runner.ts`) watches the entry's folder recursively
(15 ms debounce):

- Editing the **global stylesheet** (`global.css`/`style.css`) re-registers it
  and restyles mounted windows in place — no remount, no state loss.
- Editing a **component's sibling `<Name>.css`** reloads that component:
  the entry/widgets remount and the sheet re-registers on import.
- Editing a **top-level file in `widgets/`** restarts only that widget, so
  its `$state` resets. Other widgets keep theirs. If the new version fails
  to load, the widget's last working version stays on screen beside a
  "Reload failed" card.
- Editing the **entry** (`shell.svelte`) recompiles and remounts the tree;
  a compile error keeps the last working mount and adds an error card.
- Editing a **shared `.svelte.ts`/`.ts` helper**, a theme file, or running
  **`quickzsh-svelte reload`** restarts the Bun worker (via a `reloadRequest` to
  the Swift host). Every widget's state resets.
- Dragged window positions, the chosen theme and taskbar pins stay saved on disk.

## Windows vs. content

Every widget renders one or more **windows** containing **content** nodes:

| Window | Purpose |
| --- | --- |
| `<Pill>` | Single-row glass container with default padding, border, radius, and shadow |
| `<Card>` | Vertical glass container with optional `title`, `subtitle`, `icon`, and `accent` header |
| `<Surface>` | Unstyled window (no padding, glass, or shadow until you add them, but corners are rounded unless you set `radius={0}`)—ideal for full-width bars and custom popovers |
| `<Overlay>` | Full-screen transparent window that lets clicks pass through by default |

`Pill`/`Card`/`Ring`/`Bar`/`Badge` are re-exported from
`runtime/components/index.ts` (one dispatching `Kit.svelte` under five
names). `<Widgets>` frames bare widget content in a `<Pill>` automatically;
a widget that renders its own `<Surface>`/`<Pill>` is lifted by the host
converter to its own descriptor (own id/spec) and the Pill descriptor is
pruned when stripping it left the frame empty — exactly one surface, no
extra Pill duplicate (same for a self-surfacing theme through `<Themes>`).

Content primitives: `Row`, `Column`, `Stack`, `Box`, `Spacer`, `Text`, `Marquee`, `Icon`, `Image`, `Button`, `Slider`, `Segmented`, `Equalizer`, `Badge`, `Ring`, `Bar`, `Circle`, `Path`, `Line`, plus your own Svelte components and snippets. Each primitive is a `.svelte` component in `runtime/primitives/` rendering exactly one host element (except the fragment `<Shell>`).

### Sizing and text truncation

- Windows auto-size to their content by default.
- Set fixed `width` / `height` in points, or pass a percentage string to `width` on a window—for example `<Surface at="top" width="100%" height={32}>` for a full-width status bar. Percentage widths apply to windows only, not child nodes or CSS `width`.
- Single-line `Text` (`maxLines={1}`, the default) that exceeds its container width truncates with `…`. Use `maxLines={2}` (or higher) to wrap, or `<Marquee>` to scroll horizontally.
- `Box` is designed for **one child** (for backgrounds, borders, clipping, or fixed sizing). Use `Row`, `Column`, or `Stack` whenever a container holds multiple children.
- There are no scrollable containers—`overflow: hidden` / `clip` clips without scrolling.

## Placing and dragging widgets

Set `at` on any window to choose its home position:

- Named anchors: `top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`, `notch`.
- Coordinates from the top-left of the screen in points or percent: `at={[40, "50%"]}`. `y` goes down, and margins are ignored. See [Choose where a window goes](GETTING_STARTED.md#choose-where-a-window-goes).
- `marginX` and `marginY` (default `16`) inset anchored windows from the visible screen edge (respecting the menu bar and Dock).

### Moving windows visually

1. Choose **Edit Layout** from the menu bar icon or run `quickzsh-svelte edit`. Movable windows get a dashed outline; hovering turns the window under your pointer solid.
2. Drag any window. It snaps within 7 pt to screen edges, screen centers, other quickzsh-svelte windows, and its dashed home outline.
3. Click the blue bar at the bottom or run `quickzsh-svelte edit off` to lock windows back in place.

Saved positions persist across reloads and restarts. Reset them with `quickzsh-svelte edit reset <id>` (or `quickzsh-svelte edit reset` for all windows). Changing `at`, `marginX`, or `marginY` in code also invalidates the saved position for that window.

- Set `draggable` on a window to allow dragging outside edit mode.
- Set `rememberPosition={false}` to lock a window to its code position even during edit mode.
- `<Overlay>` cannot be dragged; position its children with `x` and `y`.
- Two widgets with the same `at` overlap until you move one or give them different anchors.

## Live data hooks (runes factories)

Built-in OS monitors are lazy—native listeners only start while at least one
mounted component subscribes, and stop as soon as none do. Each factory
takes the `transport` prop; `subscribe()` returns the `$effect` cleanup
(ref-counted). Read fields through the getters — destructuring freezes them:

```svelte
<script lang="ts">
  import { Card, Ring, Row } from "quickzsh-svelte/components/index.ts";
  import { createBattery } from "quickzsh-svelte/hooks/battery.svelte.ts";
  import { createSystemStats } from "quickzsh-svelte/hooks/systemStats.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport }: { transport?: SystemTransport } = $props();
  const stats = createSystemStats(transport);
  const battery = createBattery(transport);
  $effect(() => stats.subscribe());
  $effect(() => battery.subscribe());
</script>

<Card at="bottom-left" title="Mac" icon="laptopcomputer">
  <Row gap={12}>
    <Ring value={stats.cpu / 100} label="CPU" />
    <Ring value={stats.memoryPercent / 100} label="RAM" />
    <Ring value={battery.percent / 100} label="BAT" />
  </Row>
</Card>
```

`createClock()` needs no transport (it's a local timer). Most system hooks
are event-driven (battery, audio, network, front app, screen, appearance);
`createSystemStats` polls every 2 seconds and `createDisk` polls every 15
seconds. All current readings are pushed immediately on load and after
`quickzsh-svelte reload`. Local state is plain runes: `let count = $state(0)`,
`const doubled = $derived(count * 2)`, side effects in `$effect`. There are
no exported `useState`/`useEffect`/`useRef` helpers in this runtime.

See [Reference — Hooks](REFERENCE.md#hooks) for every factory and field.

## Running commands and reading files

There is **no public `useCommand`/`useFile` factory** in this runtime (they
were not ported). The one internal file watcher is inside
`createTaskbarApps` (pins file). For your own widgets, read a file or run a
command from a small `.svelte.ts` factory of your own — `$state` snapshot,
`node:fs` `watch`/`readFileSync`, a `subscribe()` that returns the `$effect`
cleanup — following `runtime/hooks/taskbarApps.svelte.ts` as the pattern.

**Important when running at login:** The LaunchAgent does not load `.zshrc` or `.bash_profile`. Its `PATH` is fixed to `/opt/homebrew/bin`, `~/.local/bin`, `~/.bun/bin`, `/usr/local/bin`, `/usr/bin`, `/bin`, `/usr/sbin`, `/sbin`. Use absolute paths for binaries outside those directories, and avoid commands that require interactive prompts.

## Interactivity, popovers, and CLI control

Widgets never steal keyboard focus from the active app. They respond to pointer events (`onClick`, `onRightClick`, `onScroll`, `onHoverStart`, `onHoverEnd`), controls (`Button`, `Slider`, `Segmented`), outside clicks (`onClickOutside` on windows—ideal for closing popovers), and terminal commands via the control registry — register a handler in an `$effect` (its return value unregisters on cleanup, latest registration wins):

```svelte
<script lang="ts">
  import { Button, Pill } from "quickzsh-svelte";
  import { registerControl } from "quickzsh-svelte/registries.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
  let count = $state(0);

  $effect(() =>
    registerControl("counter", ([command]) => {
      if (command === "reset") {
        count = 0;
      } else {
        return "usage: quickzsh-svelte ctl counter reset";
      }
    }),
  );
</script>

<Pill at="bottom-right">
  <Button icon="plus" label={`Count ${count}`} onClick={() => count++} />
</Pill>
```

```bash
quickzsh-svelte ctl counter reset
```

Control handlers must respond within **1.5 seconds**. For keyboard shortcuts, use [`registerHotkeys`](REFERENCE.md#state-and-control), or have a hotkey manager such as Raycast or Karabiner run `quickzsh-svelte ctl`.

**Limitation:** Because windows are non-activating panels, there are no text inputs, and widgets don't receive key presses except the shortcuts they register with `registerHotkeys`.

## Styling

Use props for one-off styles, the global stylesheet
(`global.css`/`style.css` next to the entry) for classes/variables shared
across components, and a sibling `<Name>.css` next to `<Name>.svelte` for
that component's own rules — the split the runtime itself uses
(`runtime/styles/global.css` holds only cross-component classes;
`runtime/primitives/*.css`, `runtime/parts/*.css` sit beside their
components):

```css
/* global.css (shared) */
:root {
  --accent: #38bdf8;
  --glass: hud;
  --radius: 16px;
  --border: #ffffff1c;
}

#hello {
  padding: 8px 16px;
  color: var(--accent);
}

#hello text {
  font-size: 14px;
}
```

Props always override matching CSS rules. Note that the stylesheet implements a curated subset of CSS (no `@media`, `@keyframes`, Grid, or `calc()`), and the named color token `accent` in props is a fixed green separate from `--accent`—use `getThemeVar("--accent", "#34d399")` in a `.svelte.ts` module or `var(--accent)` in CSS. See [Reference — CSS](REFERENCE.md#css).

## Animation

Layout geometry (`width`, `height`, `x`, `y`, `radius`), `opacity`, `scale`, `rotation`, and `earRadius` animate natively in WindowServer via `CASpringAnimation`.

- **`enter` / `exit`:** `"fade"`, `"pop"`, `"zoom"`, `"slide-up"`, `"slide-down"`, `"slide-left"`, `"slide-right"`, or `{ opacity, scale, rotate, x, y }`.
- **`hover` / `press`:** `{ scale, background, borderColor, opacity, radius, rotate, x, y }`, or `:hover` and `:active` in CSS.
- **`spring`:** `"open"`, `"close"`, `"snappy"`, `"crisp"`, `"soft"`, `"bouncy"`, `"gentle"`, `"wobbly"`, `"none"`, `{ duration, bounce }`, or `{ stiffness, damping }`. Use `delay` (seconds) to stagger. Windows move and grow into place without bouncing, because anything past their edge would be cut off.
- **`animate`:** Continuous ambient loops: `"pulse"`, `"breathe"`, `"spin"`, `"float"`, `"wiggle"`, with optional `animateDuration` (seconds).

There are no Svelte `transition:`/`animate:` directives — animation comes
from these protocol props, exactly as upstream.

## Drawing on screen (`Overlay`)

```svelte
<script lang="ts">
  import { Line, Overlay, Path, Ring } from "quickzsh-svelte";
</script>

<Overlay>
  <Ring x={80} y={90} size={56} value={0.78} label="78%" />
  <Line x1={80} y1={160} x2={220} y2={160} stroke="#ffffff44" strokeWidth={1.5} dash={[4, 4]} />
  <Path x={80} y={175} d="M 0 24 Q 35 0 70 18 T 140 8" stroke="#60a5fa" strokeWidth={2.5} />
</Overlay>
```

`<Overlay>` defaults to `clickThrough={true}`. Set `clickThrough="auto"` if you put clickable controls inside an overlay so transparent areas still pass clicks through to apps behind it.

## Plain TypeScript without markup (builder)

For logic-only `.svelte.ts` modules there is a chainable builder
(`runtime/builder.ts`) that builds protocol `UINode` trees directly. It
cannot instantiate Svelte components — it returns trees, and handler
functions come back as path-based ids in a map beside the tree:

```ts
import { icon, pill } from "quickzsh-svelte/builder.ts";
import { createClock } from "quickzsh-svelte/hooks/clock.svelte.ts";

const clock = createClock();
const tree = pill(icon("sparkles").color("#34d399")).at("top-right").buildTree();
// tree.node is a UINode; tree.handlers (a Map) dispatches its event callbacks.
```

Call `build()` for just the node, `buildTree()` for `{ node, handlers }`,
or `toSurfaceDescriptor(id)` at the root of a surface builder. See
[Reference — Chainable builder API](REFERENCE.md#chainable-builder-api) for
the boundaries. A builder tree is not a Svelte component, but as a
`widgets/<name>.ts` file (default export = no-arg builder function, e.g.
`export default () => pill(icon("sparkles"), clock.time).at("top-right")`) the
runner loads it: it calls the export, takes `toSurfaceDescriptor(name)` if
present else `buildTree()`, and wraps the descriptor in a generated
component whose handler ids dispatch into the builder's handler map.
Semantics are a **static snapshot**: the builder is evaluated at
load/reload only, with no reactive re-render between reloads (so
`clock.time` shows as-of-load). Builder widgets have no transport seam —
the default export is called with no arguments.

## Errors and troubleshooting

When a widget has an error, quickzsh-svelte shows a card in the bottom-right corner with the widget's name and the error, and the other widgets keep running. If the file can't load, for example because of a syntax error, the widget's last working version stays on screen. If the widget crashes while running, only the card shows. Run `quickzsh-svelte logs -f` for full stack traces.

| Symptom | Cause & fix |
| --- | --- |
| A transport-backed factory was called with no transport and stays at its default | The runner hands `transport` to the entry and `<Widgets>` forwards it — declare it in `$props()` (`let { transport } = $props()`) and pass it to the factory. Bare previews/components substitute a no-op transport, so defaults are expected outside the runner. |
| `"needs a default export"` / widget doesn't appear | A `.svelte` file's component *is* its default export. Check `quickzsh-svelte widgets` output — it lists `.svelte`/`.svelte.ts` (plus legacy `.tsx`/`.ts`/`.jsx`/`.js`, excluding `*.test.*`); trust `quickzsh-svelte logs -f` and the screen |
| Widget doesn't appear | Files starting with `_` or `.`, `*.test.*` files, files in subfolders, and files that are neither `.svelte` nor plain builder `.ts` are ignored by the loader (a `.ts` widget whose default export is not a no-arg builder function shows a problem card) |
| Values never update | You destructured a factory snapshot (`const { percent } = createBattery(transport)`). Read the getter (`battery.percent`) in markup, and return `subscribe()` from `$effect` |
| Window won't drag in edit mode | It has `rememberPosition={false}`, as the built-in bars do, or is an `<Overlay>` |
| A prop does nothing | Check its spelling. Unknown props are ignored; an editor with Svelte support underlines them |
| Bar floats above the bottom edge | The Dock is showing, or `marginY` is still `16`. Auto-hide the Dock and set `marginY={0}` |
| Window vanishes in full-screen apps | Default behavior for normal/floating windows. Add `showInFullscreen` to keep it visible |
| Command works in terminal but fails in widget | LaunchAgent uses a minimal `PATH` and doesn't read `.zshrc`. Use the binary's full path |
| Repeated Bluetooth or Automation prompts | App is ad-hoc signed. Create a `QuickZshSvelte Local Signing` certificate (or set `QUICKZSH_SVELTE_SIGN_IDENTITY`) and re-run `./scripts/install.sh` |
| Changes don't appear | Run `quickzsh-svelte reload`, then `quickzsh-svelte restart`, and inspect `quickzsh-svelte logs` |
