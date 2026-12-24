/**
 * quickzsh-svelte public barrel — mirrors `quickzsh-main/runtime/index.ts`:
 * primitives, protocol types, CSS-compiler entry points, and the hooks.
 *
 * What replaces what from the original barrel:
 *  - primitives.* (TSX `jsx()` factories) → the `.svelte` components in
 *    `./primitives/` (one host element each, tag = protocol node type).
 *  - reconciler hooks (`useClock`, `useState`, …) → the runes factories in
 *    `./hooks/` (`createClock(transport)` returning `$state` snapshot
 *    getters; `subscribe()` is the `$effect` cleanup). React-style
 *    `useState/useEffect/useMemo/createContext` have no export: runes are
 *    the language now.
 *  - `render`/`unmount`/`forceCommit` → `createHost` (./host) + the runner
 *    (`./runner.ts`, new here — the original kept that wiring private).
 *  - `builder` (Task P) is re-exported below (`export *`), mirroring
 *    upstream's `export * from "./builder"`.
 *  - the parts barrel (./parts/index.ts: FloatBar/HomeBar/Taskbar/
 *    WorkspaceDock/ControlCenter/Welcome/NotchIsland+tabs/TaskbarPopups,
 *    the four previews, colours, system + taskbar-apps helpers) is
 *    re-exported below (`export *`), so the upstream `quickzsh/parts`
 *    names are reachable from the one public barrel too.
 *  - `components` (Kit/Themes), `widgets`, `windows`, `wm` exist under
 *    their own barrels (./components/index.ts, ./widgets.ts,
 *    ./windows.ts, ./wm/index.ts) and are deliberately NOT re-exported
 *    here yet: this port's builder and components barrels both define a
 *    `VisualPatchInput` type, and star-exporting both would make that
 *    name ambiguous. Import them by path meanwhile.
 *
 * Snapshot type names (`BatterySnapshot`, `ScreenSnapshot`, …) come from
 * `./protocol.ts` only — the hook modules export the same types, so the
 * barrel deliberately does not re-export them a second time.
 */

export * from "./protocol.ts";

export { parseStylesheet, setBaseCss, setThemeCss, setStylesheet, getThemeNumber, getThemeVar } from "./css.ts";
export { GLOBAL_STYLES_SOURCE, registerGlobalStyles, registerStyles } from "./css-bridge.ts";

export { createHost, renderer } from "./host/index.ts";
export type { Host, HostEvent, HostOptions, MessageSink, ShadowNode } from "./host/index.ts";

export {
  createClock,
  type Clock,
  type ClockOptions,
  createBattery,
  type Battery,
  createScreen,
  type Screen,
  createFrontApp,
  type FrontApp,
  createAudio,
  type Audio,
  createNetwork,
  type Network,
  createDisk,
  type Disk,
  createSystemStats,
  type SystemStats,
  createAppearance,
  type Appearance,
  createWindows,
  type Windows,
  cachedTopic,
  resolveTransport,
  subscribeTopic,
  type SystemMessage,
  type SystemTransport,
  type TransportSource,
} from "./hooks/index.ts";

// Component primitives (Task D): each renders exactly one host element whose
// tag is its protocol node type, except Shell (a fragment, as upstream).
export { default as Box } from "./primitives/Box.svelte";
export { default as Button } from "./primitives/Button.svelte";
export { default as Circle } from "./primitives/Circle.svelte";
export { default as Column } from "./primitives/Column.svelte";
export { default as Equalizer } from "./primitives/Equalizer.svelte";
export { default as Icon } from "./primitives/Icon.svelte";
export { default as Image } from "./primitives/Image.svelte";
export { default as Line } from "./primitives/Line.svelte";
export { default as Marquee } from "./primitives/Marquee.svelte";
export { default as Overlay } from "./primitives/Overlay.svelte";
export { default as Path } from "./primitives/Path.svelte";
export { default as Row } from "./primitives/Row.svelte";
export { default as Segmented } from "./primitives/Segmented.svelte";
export { default as Shell } from "./primitives/Shell.svelte";
export { default as Slider } from "./primitives/Slider.svelte";
export { default as Spacer } from "./primitives/Spacer.svelte";
export { default as Stack } from "./primitives/Stack.svelte";
export { default as Surface } from "./primitives/Surface.svelte";
export { default as Text } from "./primitives/Text.svelte";

// Fluent builder API (Task P; upstream `export * from "./builder"`).
export * from "./builder.ts";

// Parts (upstream `quickzsh/parts` entry): the shipped bars/island/
// previews/colours/helpers, via the parts barrel.
export * from "./parts/index.ts";

// Runner (new vs upstream's private wiring): boot a shell entry in-process,
// or run `bun run runtime/runner.ts <shell.svelte>` for the Swift host.
export { createRunnerTransport, startRunner } from "./runner.ts";
export type { Runner, RunnerOptions, RunnerTransport } from "./runner.ts";

declare global {
  interface ImportMeta {
    readonly dir: string;
    readonly path: string;
  }
}
