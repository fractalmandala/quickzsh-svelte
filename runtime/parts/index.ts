/**
 * quickzsh-svelte parts barrel — full upstream-parity exports.
 *
 * Mirrors quickzsh-main/runtime/parts/index.ts:
 *   export type { AccentColors, BarColors, DockColors, FloatColors } from "./colors";
 *   export { FloatBar } from "./FloatBar";
 *   export { HomeBar } from "./HomeBar";
 *   export * from "./NotchIsland";
 *   export { Taskbar } from "./Taskbar";
 *   export { FloatPreview, HomePreview, TaskbarPreview, WorkspaceDockPreview } from "./ThemePreviews";
 *   export { Welcome } from "./Welcome";
 *   export { WorkspaceDock } from "./WorkspaceDock";
 *
 * Additions beyond the upstream list (task specification, following the
 * FloatBar precedent of re-exporting its module's helpers):
 *  - ControlCenter (THE standalone port; FloatBar imports it by path, and
 *    the barrel now names it too).
 *  - TaskbarPopups exports (WindowList/AppMenu/StartMenu wrappers,
 *    TASKBAR_CONTEXT, and their Props types) — upstream reaches these only
 *    through Taskbar's internals; here they are first-class barrel names.
 *  - The colour consts from ./colors.ts (DOCK_COLORS/TASKBAR_COLORS/
 *    HOME_COLORS/FLOAT_COLORS) alongside the types.
 *  - ./system.ts helpers and ./taskbar-apps.ts pure parts (mergeApps,
 *    openPath, pin/Dock file helpers) — upstream keeps these module-local
 *    to the parts; re-exported here so consumers need one import path.
 *  - FloatPreview is exported from ./ThemePreviews.svelte (which
 *    re-exports FloatBar.svelte's hand-written implementation — one
 *    function object, not a copy), matching upstream's import path.
 *
 * Svelte-shaped adaptations: each `.svelte` file's default component is
 * exported under its upstream name (`export { default as FloatBar }`);
 * NotchIsland's `export *` becomes the explicit default + tab wrappers +
 * types its module script exports (types `BuiltinMode`, `IslandExpansion`,
 * `WeatherConfig`, `NotchTheme`, `NotchTabProps`, `NotchIslandProps`).
 * File-local seam types that collide across parts (each part's own
 * `WindowManagerLike`) are deliberately NOT barrelled — import those from
 * their part file.
 *
 * Plain tsc cannot load .svelte files and only sees svelte's '*.svelte'
 * wildcard (default export), while svelte-check resolves the real files
 * and rejects ambient re-declarations of their module exports (the
 * host-elements.d.ts FloatBar declaration is a function, which merges;
 * these wrappers are consts, which do not). So the .svelte module-script
 * exports below are taken through namespace imports cast to `any` (their
 * real types in the .svelte files are `any` too), and the two type groups
 * are mirrored locally — structurally identical to the NotchIsland.svelte
 * / TaskbarPopups.svelte module-script definitions, with
 * app/window/transport kept `any` (their TaskbarApp/WindowSnapshot/
 * SystemTransport types live behind those .svelte imports).
 */
import type { Snippet } from "svelte";
import * as NotchModule from "./NotchIsland.svelte";
import * as TaskbarPopupsModule from "./TaskbarPopups.svelte";
import * as ThemePreviewsModule from "./ThemePreviews.svelte";

const notchModule = NotchModule as any;
const taskbarPopupsModule = TaskbarPopupsModule as any;
const themePreviewsModule = ThemePreviewsModule as any;

export type BuiltinMode = "music" | "weather" | "timer" | "off";
export type IslandExpansion = "idle" | "peek" | "panel";
export interface WeatherConfig {
  location?: string;
  latitude?: number;
  longitude?: number;
}
export interface NotchTheme {
  background?: string;
  rimColor?: string;
  accentColor?: string;
}
export interface NotchTabProps {
  id: string;
  icon: string;
  isOff?: boolean;
  idleWingWidth?: number;
  peekWingWidth?: number;
  peekHeight?: number;
  panelHeight?: number;
  idleLeft?: Snippet;
  idleRight?: Snippet;
  idle?: Snippet;
  peek?: Snippet;
  panel?: Snippet;
}
export interface NotchIslandProps {
  id?: string;
  defaultMode?: string;
  modes?: BuiltinMode[];
  weather?: WeatherConfig;
  timerPresets?: number[];
  spotifyEnvPath?: string;
  theme?: NotchTheme;
  children?: Snippet;
  transport?: any;
  fetcher?: typeof fetch;
}

export interface WindowListProps {
  app: any;
  center: number;
  screenWidth: number;
  marginY: number;
  accent: string;
  onHoverStart: () => void;
  onHoverEnd: () => void;
  onMenu: (windowId: number) => void;
  onClose: () => void;
  transport?: any;
}
export interface AppMenuProps {
  app: any;
  window?: any;
  center: number;
  screenWidth: number;
  marginY: number;
  hasSecondDisplay: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  transport?: any;
}
export interface StartMenuProps {
  marginY: number;
  onClose: () => void;
  transport?: any;
}

export type { AccentColors, BarColors, DockColors, FloatColors } from "./colors.ts";
export { DOCK_COLORS, FLOAT_COLORS, HOME_COLORS, TASKBAR_COLORS } from "./colors.ts";

export { default as FloatBar } from "./FloatBar.svelte";
export { default as HomeBar } from "./HomeBar.svelte";
export { default as Taskbar } from "./Taskbar.svelte";
export { default as WorkspaceDock } from "./WorkspaceDock.svelte";
export { default as ControlCenter } from "./ControlCenter.svelte";
export { default as Welcome } from "./Welcome.svelte";
export { default as Deck } from "./Deck.svelte";

export { default as NotchIsland } from "./NotchIsland.svelte";
export const MusicTab: any = notchModule.MusicTab;
export const NotchTab: any = notchModule.NotchTab;
export const OffTab: any = notchModule.OffTab;
export const TimerTab: any = notchModule.TimerTab;
export const WeatherTab: any = notchModule.WeatherTab;
export const NOTCH_CONTEXT: string = notchModule.NOTCH_CONTEXT;

export const AppMenu: any = taskbarPopupsModule.AppMenu;
export const StartMenu: any = taskbarPopupsModule.StartMenu;
export const WindowList: any = taskbarPopupsModule.WindowList;
export const TASKBAR_CONTEXT: string = taskbarPopupsModule.TASKBAR_CONTEXT;

export const FloatPreview: any = themePreviewsModule.FloatPreview;
export const HomePreview: any = themePreviewsModule.HomePreview;
export const TaskbarPreview: any = themePreviewsModule.TaskbarPreview;
export const WorkspaceDockPreview: any = themePreviewsModule.WorkspaceDockPreview;

export {
  batteryIcon,
  openSettings,
  setVolume,
  shortDate,
  shortTime,
  speakerIcon,
  toggleMute,
} from "./system.ts";

export { FINDER, PINS_FILE, mergeApps, openPath, readDockApps, savePins } from "./taskbar-apps.ts";
export type { TaskbarApp } from "./taskbar-apps.ts";
