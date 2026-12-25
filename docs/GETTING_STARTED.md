# Getting Started

This guide takes you from zero to a running desktop shell, custom widgets, and your own theme in a few minutes.

> **quickzsh-svelte:** you author widgets, themes and the shell as **Svelte**
> components (`.svelte` files, runes in `.svelte.ts` modules). The Swift host,
> the CLI commands (`quickzsh-svelte …`), the config directory
> (`~/.config/quickzsh-svelte/`), and the environment variables
> (`QUICKZSH_SVELTE_*`) are renamed from upstream where they name this
> product; the NDJSON protocol is unchanged. **Clean break:** old
> `QUICKZSH_*` env vars and the old `quickzsh` config dir are no longer read,
> and an old upstream install coexists separately — including the host
> scaffolding: `init`/`new` write `.svelte`
> files and the default entry resolves `shell.svelte` only (`.svelte` entries;
> a stray legacy `shell.tsx` makes `doctor` warn — it no longer runs). See
> [Known deviations](../README.md#known-deviations)
> in the README. Everything in this guide is written for the `.svelte`
> authoring surface.

## 1. Prerequisites

The [DMG](#install-from-a-dmg) needs only **macOS 14 or newer**. Building from source also needs:

- **Xcode Command Line Tools:** `xcode-select --install`
- **[Bun](https://bun.sh):** `curl -fsSL https://bun.sh/install | bash`

## 2. Install

Install from the [DMG](#install-from-a-dmg), or clone the repository and run the installer:

```bash
git clone https://github.com/1knth/quickzsh.git
cd quickzsh
./scripts/install.sh
```

`install.sh` checks your prerequisites, compiles `/Applications/QuickZshSvelte.app`, links `~/.local/bin/quickzsh-svelte`, creates your starter config in `~/.config/quickzsh-svelte/` (without overwriting existing files), and starts QuickZshSvelte at login.

> **Svelte port note:** a starter config created by `install.sh`/`quickzsh-svelte init`
> lands as `shell.svelte` with `widgets/welcome.svelte` and `themes/*.svelte`
> copied from this repo's `examples/`. The host's default entry resolves
> `~/.config/quickzsh-svelte/shell.svelte` first, then `examples/shell.svelte`
> (`.svelte` entries only). Pass an entry explicitly or via
> `QUICKZSH_SVELTE_CONFIG` (entry file or config dir) for anything else.

If your terminal prints `command not found: quickzsh-svelte`, add `~/.local/bin` to your shell `PATH`:

```bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
```

Run `quickzsh-svelte doctor` anytime to confirm everything is healthy. (Its config
check reports `shell.svelte`; a stray legacy `shell.tsx` is a `[warn]`, not ok —
rename to `shell.svelte` after converting imports.)

### Install from a DMG

1. Download the DMG from the [latest release](https://github.com/1knth/quickzsh/releases/latest). It includes [Bun](https://bun.sh), which runs your theme and widget files. If you already have Bun, the one ending in `-without-bun` is a much smaller download.
2. Open the DMG and drag QuickZshSvelte to Applications.
3. Open QuickZshSvelte from Applications.

macOS blocks the first open because the app isn't notarized by Apple. Go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to QuickZshSvelte.

Opening the app creates your config, links the `quickzsh-svelte` command and starts QuickZshSvelte at login. It has no Dock icon, so look for the QuickZshSvelte icon in the menu bar. To update, choose **Quit QuickZshSvelte** from that icon, replace the app in Applications and open it again.

## 3. What's on screen right now

QuickZshSvelte starts with three themes:

- **Home** (default): notch island, a bottom bar and a Control Center.
- **Float**: a top bar split around the notch, with a live CPU graph.
- **Taskbar**: app buttons, window menus and a tray along the bottom.

With [ring-wm](https://github.com/1knth/ring-wm) installed you also get **Workspace dock**: a card for each workspace with its windows as icons, and an **Arrange** button that names each layout and shows its shortcut from your Ring config. Click a card to switch workspace, or an icon to go to that window. If you set up QuickZshSvelte before this theme existed, [add it to your themes](#add-the-workspace-dock-theme).

All four themes are ported as Svelte components in `examples/themes/`
(`home.svelte`, `float.svelte`, `taskbar.svelte`, `workspace-dock.svelte`).

The first install also puts a **Welcome** card at the right of the screen. It teaches the basics by having you do them: switch themes, edit a file, make a theme, move a window, then delete the card's own file. **Skip** shows the essentials on one page, and **Hide** there puts the guide away. See [Bring back the welcome guide](#bring-back-the-welcome-guide).

Press `Alt+P` to open the picker, choose with the arrow keys and `Return`. You can also switch from the menu bar icon, or from a terminal:

```bash
quickzsh-svelte theme              # open or close the picker
quickzsh-svelte theme float        # switch straight to Float
quickzsh-svelte theme list         # see available themes
```

### The menu bar icon

Click the QuickZshSvelte icon in the menu bar to:

- switch **Themes**
- **Open Config Folder**, where your themes and widgets live
- **Edit Layout** to drag windows around, and again to stop
- **Reload** after changing `.env`, `.json` or a picture
- **Show Log** when something looks wrong
- **Quit QuickZshSvelte**. It starts again when you open the app or next log in.

Can't see it? If the menu bar hides itself, move the pointer to the top of the screen. A bar across the top, such as Float, can cover the icon, and macOS hides icons that don't fit beside the notch. Everything in the menu also has a command below.

To hide the icon, set `menuBarIcon` on `<Shell>` in your shell entry (`shell.svelte`):

```svelte
<Shell menuBarIcon={false} {transport}>
  <!-- … -->
</Shell>
```

## 4. Day-one commands

CLI commands are the upstream set, renamed to `quickzsh-svelte` (clean break — old names no longer read):

| Command | What it does |
| --- | --- |
| `quickzsh-svelte theme` | Toggle the theme picker (`previous`, `next`, `choose`, `list`, or `<id>`) |
| `quickzsh-svelte new hello` | Create `~/.config/quickzsh-svelte/widgets/hello.svelte` (`.svelte` by default; `--ts` makes a plain `.ts` widget, `--overlay` a `.svelte` Overlay widget — see [Widgets](WIDGETS.md)) |
| `quickzsh-svelte edit` | Enter visual drag mode with 7 pt snap guides (`quickzsh-svelte edit off` to lock) |
| `quickzsh-svelte reload` | Reload everything, for example after changing `.env` |
| `quickzsh-svelte doctor` | Check macOS version, Bun, PATH, daemon status, signing, WM, and Spotify `.env` |
| `quickzsh-svelte logs -f` | Follow live runtime logs and stack traces |
| `quickzsh-svelte stop` / `start` | Stop or start the background daemon |

## 5. Inside `~/.config/quickzsh-svelte/`

Everything you edit lives in one folder. The folder, the filenames the
**host** resolves, and the env vars use the `QUICKZSH_SVELTE_` prefix; the files this runtime
loads are `.svelte` (plus the one global stylesheet):

```text
~/.config/quickzsh-svelte/
├── shell.svelte              # Root entry point — the host's default entry
│                             # (.svelte entries only; explicit path / QUICKZSH_SVELTE_CONFIG also work)
├── global.css                # Global stylesheet: classes/variables shared across components
│                             # (the legacy name style.css is also accepted as the global sheet)
├── tsconfig.json             # Lets your editor check your files (init's generated form maps `quickzsh-svelte`, `bun-types` and `svelte` into the installed runtime's node_modules)
├── themes/                   # Theme components live here as .svelte files; your shell
│   ├── home.svelte           # wires them into <Themes> (no folder auto-discovery — see §6)
│   ├── float.svelte
│   ├── taskbar.svelte
│   └── workspace-dock.svelte # Only listed when ring-wm is installed
├── widgets/                  # Drop top-level .svelte files here; saving shows them immediately
│   └── welcome.svelte        # The welcome guide; delete it when you are done
└── .env                      # Optional Spotify credentials (never committed)
```

Component-specific styles do **not** go in the global sheet: they live in a
sibling `<Name>.css` next to `<Name>.svelte` (that's how the runtime's own
primitives/parts are styled). A class earns a place in `global.css` only
when a second component uses it.

Hot reload, in short (full rules in [Widgets](WIDGETS.md#how-hot-reload-behaves)):

- Saving `global.css`/`style.css` restyles live, without resetting anything.
- Saving a top-level `widgets/*.svelte` restarts only that widget.
- Saving the shell entry remounts the tree; saving a shared `.svelte.ts`/`.ts`
  helper or running `quickzsh-svelte reload` restarts the Bun worker, resetting every
  widget's state. Dragged window positions, the chosen theme and taskbar pins
  stay saved on disk.

## 6. First customizations

### Make your own theme

A theme is a `.svelte` component. The runner hands your entry a `transport`
prop; forward it to the hooks and parts that need it. Create
`~/.config/quickzsh-svelte/themes/mybar.svelte`:

```svelte
<script lang="ts">
  import { Icon, Row, Spacer, Surface, Text } from "quickzsh-svelte";
  import { createBattery } from "quickzsh-svelte/hooks/battery.svelte.ts";
  import { createClock } from "quickzsh-svelte/hooks/clock.svelte.ts";
  import { createFrontApp } from "quickzsh-svelte/hooks/frontApp.svelte.ts";
  import { createReservedBottom } from "quickzsh-svelte/hooks/reservedBottom.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();

  const clock = createClock();
  const battery = createBattery(transport);
  const app = createFrontApp(transport);
  const reserved = createReservedBottom(transport, 32);
  $effect(() => clock.subscribe());
  $effect(() => battery.subscribe());
  $effect(() => app.subscribe());
  $effect(() => reserved.subscribe());
</script>

<Surface
  anchor="bottom-left"
  marginX={0}
  marginY={0}
  width="100%"
  height={32}
  radius={0}
  background="#17181c"
  reserveSpace={reserved.keepWindowsClear}
>
  <Row height={32} align="center" paddingX={14} gap={12}>
    <Text weight="semibold">{app.name}</Text>
    <Spacer />
    <Text>{battery.percent}%</Text>
    <Text>{clock.time}</Text>
  </Row>
</Surface>
```

(imports use bare `quickzsh-svelte` specifiers, which the runtime plugin
resolves into its own `runtime/` folder — they work from any config folder.)

Then wire it into `<Themes>` in your shell entry. Unlike upstream, this
runtime does **not** auto-discover a `themes/` folder — you pass the list:

```svelte
<script module lang="ts">
  import MyBar from "./themes/mybar.svelte";
  import FloatBar from "./themes/float.svelte";

  export const themes = [
    { id: "mybar", Component: MyBar },
    { id: "float", Component: FloatBar, summary: "Flush notch-side top bar" },
  ];
</script>
```

```svelte
<Themes {themes} initial="float" hotkey="alt+p" {transport} />
```

A theme module may also export `summary` (picker subtitle), `preview` (a
snippet-shaped function rendering its preview component) and `available`
(`false` hides it when a needed app is missing) — see
`examples/themes/float.svelte`, which is the pattern to copy. To split a
theme into several files, put them in a folder and import them from the
theme component; there is no folder-index convention. Delete the file to
remove the theme (and its entry from your `themes` list).

To start from a finished bar and change its size or colors:

```svelte
<script lang="ts">
  import { Taskbar } from "quickzsh-svelte/parts/index.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
</script>

<Taskbar height={52} hideDock={false} colors={{ bar: "#2b1d3a" }} {transport} />
```

`runtime/parts/index.ts` has `Taskbar`, `HomeBar`, `FloatBar`,
`WorkspaceDock`, `ControlCenter`, `Welcome`, `NotchIsland` (and its tabs),
the taskbar popups and the four previews. The starter themes list every
color you can change.

### Choose where a window goes

**Start with an anchor.** It keeps the window on an edge or corner whatever the screen size:

| | Left | Middle | Right |
| --- | --- | --- | --- |
| **Top** | `top-left` | `top` | `top-right` |
| **Middle** | `left` | `center` | `right` |
| **Bottom** | `bottom-left` | `bottom` | `bottom-right` |

There is also `notch`, centered on the MacBook notch.

`marginX` and `marginY` set the gap from the edge. Both default to `16`, so set them to `0` for a bar that touches the edge.

**For an exact spot, use `x` and `y` instead.** They count from the top-left of the whole screen, and `y` goes down:

```text
(0,0) ────────────► x
  │
  │     the window's top-left corner goes at x, y
  ▼
  y
```

```svelte
<Surface x={200} y={100} width={600} height={32} background="#17181c">
<Surface x="25%" y="80%" width="50%" height={32} background="#17181c">
```

- Percentages are of the whole screen. Numbers are points, the unit macOS uses for screen size, not pixels. `createScreen(transport)` gives the `width` and `height`.
- Margins are ignored when you set `x` and `y`.
- `y={0}` is behind the menu bar. Use a larger `y`, or add `level="above-menu"` to cover the menu bar.
- `anchor="center"` with `x` and `y` puts the window's middle there instead of its corner.

**To place it by eye,** choose **Edit Layout** from the menu bar icon or run `quickzsh-svelte edit`, drag the window, then click the blue bar at the bottom to finish.

### Change widget colors and the picker

Edit the global stylesheet (`global.css`, or the legacy `style.css`) next to
your entry and save — the change applies immediately. Shared classes and
variables go here; component-only rules go in that component's sibling
`<Name>.css`:

```css
:root {
  --accent: #38bdf8;
  --radius: 14px;
}

#themes {
  border-radius: 20px;
}

#themes .ring {
  border-color: var(--accent);
}
```

### Set your weather city

Open your Home theme (`themes/home.svelte`, or the copy in `examples/themes/home.svelte`) and update the `weather` prop on `<NotchIsland>`:

```svelte
weather={{ location: "Toronto", latitude: 43.6532, longitude: -79.3832 }}
```

### Connect Spotify to the notch island

The music tab works with Spotify only, not Apple Music. To connect it, add `CLIENT_ID`, `CLIENT_SECRET`, and `REFRESH_TOKEN` to `~/.config/quickzsh-svelte/.env`. Follow the step-by-step walkthrough in [Notch island — Connecting Spotify](NOTCH_ISLAND.md#connecting-spotify-musictab).

### Make and place your first widget

Create `~/.config/quickzsh-svelte/widgets/hello.svelte` (`quickzsh-svelte new hello`
scaffolds a starter `.svelte` widget there; or start from `examples/hello.svelte`):

```svelte
<script lang="ts">
  import { Icon, Pill } from "quickzsh-svelte/components/index.ts";
  import { createBattery } from "quickzsh-svelte/hooks/battery.svelte.ts";
  import { createClock } from "quickzsh-svelte/hooks/clock.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
  const clock = createClock();
  const battery = createBattery(transport);
  $effect(() => clock.subscribe());
  $effect(() => battery.subscribe());
</script>

<Pill at="top-right">
  <Icon name="heart.fill" size={12} color="#f472b6" />
  {clock.time}
  {battery.percent}%
</Pill>
```

The runner hands `transport` to `<Widgets>`, which forwards it to each
widget, so the create-factories above work as shown. Choose **Edit Layout**
from the menu bar icon to drag it anywhere on screen. Delete
`widgets/hello.svelte` to remove it.

## 7. Hotkeys & optional window managers

`Alt+P` works everywhere with no other tool. Change it with the `hotkey` prop
on `<Themes>` in your shell entry, or register your own shortcuts with
`registerHotkeys` from `runtime/registries.ts` (inside an `$effect` whose
return value is the unregister cleanup) — see [Reference](REFERENCE.md#state-and-control).
The picker also takes commands:

- Open/close picker: `quickzsh-svelte theme toggle`
- Step left / right: `quickzsh-svelte theme previous` / `quickzsh-svelte theme next`
- Confirm selection: `quickzsh-svelte theme choose`

**Window manager connectors:** QuickZshSvelte works standalone on any Mac and natively connects to [ring-wm](https://github.com/1knth/ring-wm) (optional, not bundled) via `createWindowManager(transport)` (in `runtime/wm/windowManager.svelte.ts`) for workspaces, binding-mode badges, fullscreen hiding, and keeping windows clear of bottom bars. Using another macOS window manager (such as AeroSpace or yabai)? Register a custom connector with `registerWindowManager()` or open a PR to add it as a built-in connector.

## 8. Good to know

**Files**

- Files that start with `_` or `.` are off. Rename `clock.svelte` to `_clock.svelte` to turn it off without deleting it.
- A shared file placed directly in `themes/` does nothing until your shell wires it into `<Themes>`; there is no folder auto-discovery in this runtime.
- Widgets stay on screen in every theme. Put something in a theme file if only that theme should show it.
- Markup belongs in `.svelte` files. A `.svelte.ts` module is runes/logic only (factories, helpers) — it holds no markup.
- Saving code or the global stylesheet updates the screen. After changing `.env`, `.json` or a picture, run `quickzsh-svelte reload`.
- Saving a theme or a shared helper restarts the worker, so counters and open menus reset. Window positions are kept.

**Writing code**

- This is not a web page: `<div>` and `<span>` don't exist. Use `Row`, `Column`, `Box` and `Text`.
- A misspelled prop, such as `heigth`, is ignored without an error. Open `~/.config/quickzsh-svelte` as a folder in an editor with Svelte/TypeScript support, such as VS Code, and mistakes are underlined.
- Windows have rounded corners. Set `radius={0}` for a bar that fills the width.
- `Row` puts items at the top. Give it the bar's `height` and `align="center"` to center them.
- `Icon` names come from Apple's free [SF Symbols](https://developer.apple.com/sf-symbols/) app. A wrong name draws nothing.
- Colors are written `#rrggbb`, or `#rrggbbaa` for transparency. Names such as `red` don't work, apart from the [built-in ones](REFERENCE.md#colors).
- `Image` and a theme's `preview` need a full path. For a picture beside your file, use `` `${import.meta.dir}/photo.png` ``.
- Hook factories return live getters: read `battery.percent` in markup, don't destructure `const { percent } = createBattery(transport)` — that freezes the first value forever.

**Bars, the Dock and other windows**

- A bottom bar sits above the Dock while the Dock is showing. Auto-hide the Dock in System Settings to put the bar on the screen edge.
- With the Taskbar and Workspace dock themes, `hideDock` hides the Dock completely. Turning it on or off restarts the Dock.
- `createReservedBottom(transport, height)` keeps other windows from sitting behind a bottom bar. Match it to the bar's height and leave it out for bars elsewhere. It needs QuickZshSvelte turned on in **System Settings → Privacy & Security → Accessibility**, unless a window manager is connected.
- With Ring 0.1, a bottom bar replaces the top and bottom gaps from your Ring config. [Update to Ring 0.2 or later](https://github.com/1knth/ring-wm/releases/latest) to keep your gaps.
- Windows hide and pass clicks through during both native macOS full-screen Spaces and window-manager full screen (such as Ring's). Add `showInFullscreen` to keep a window visible.
- With more than one display, a window opens on whichever is active. Use `screen="primary"` to keep it on the display that has the menu bar in System Settings, or `screen="all"` to show it on every display.
- Widgets can't be typed into. Use `registerHotkeys` for shortcuts.

## 9. Troubleshooting

- **Run `quickzsh-svelte doctor` first.** It flags missing prerequisites, PATH issues, a stopped daemon, and optional setup items in one view.
- **Nothing appears on screen:** Run `quickzsh-svelte logs -f` to see runtime errors, or `quickzsh-svelte reload` after editing config files. If you started from a fresh `init` config, the host's default entry is `shell.svelte` (`.svelte` entries only — a stray legacy `shell.tsx` is warned on, not run) — check `quickzsh-svelte doctor`'s config line.
- **Your theme isn't the one showing:** If a theme fails to load, QuickZshSvelte shows the `initial` theme passed to `<Themes>` and a card naming the problem. Your theme returns once it is fixed. Also confirm the theme is actually in the `themes` list your shell passes — this runtime does not scan the `themes/` folder.
- **`Cannot find module` for the runtime parts after updating:** Your `tsconfig.json` is from an older version. Move it out of the config folder and run `quickzsh-svelte init` to make a new one, then bring your `.svelte` files over.
- **Widget threw an error:** QuickZshSvelte keeps healthy widgets running and shows an error card in the bottom-right corner naming the widget and the problem. Syntax errors include the line.
- **macOS re-prompts for Bluetooth/Automation after rebuilds:** Create a self-signed code-signing certificate named `QuickZshSvelte Local Signing` in Keychain Access (or set `QUICKZSH_SVELTE_SIGN_IDENTITY`) so `install.sh` preserves macOS permissions across rebuilds.

### Bring back the welcome guide

If you hid it, rename `widgets/_welcome.svelte` back to `welcome.svelte`. If you deleted it, copy it in again:

```bash
mkdir -p ~/.config/quickzsh-svelte/widgets
cp /Applications/QuickZshSvelte.app/Contents/Resources/examples/widgets/welcome.svelte ~/.config/quickzsh-svelte/widgets/
```

### Add the Workspace dock theme

Updating the app never changes your `themes/` folder. To add the theme to an existing setup, copy it in, then add it to the `themes` list your shell passes to `<Themes>`:

```bash
cp /Applications/QuickZshSvelte.app/Contents/Resources/examples/themes/workspace-dock.svelte ~/.config/quickzsh-svelte/themes/
```

## Where to go next

- [Widgets](WIDGETS.md) — Deep dive into layout primitives, runes hook factories, styling, animations, and overlays.
- [Notch island](NOTCH_ISLAND.md) — Spotify API setup and custom island tabs.
- [Reference](REFERENCE.md) — CLI commands, component props, hook factories, CSS properties, and WM connector exports.
- [Architecture](ARCHITECTURE.md) — How the Bun runtime and Swift AppKit host work under the hood.
