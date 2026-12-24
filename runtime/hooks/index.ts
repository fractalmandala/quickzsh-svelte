/**
 * Runes system hooks barrel. Pattern (see `./battery.svelte.ts` header):
 * `createX(transport)` factory returning `$state` snapshot getters;
 * `subscribe()` returns the `$effect` cleanup and is ref-counted.
 */
export { createClock, type Clock, type ClockOptions } from "./clock.svelte.ts";
export { createBattery, type Battery, type BatterySnapshot } from "./battery.svelte.ts";
export { createScreen, type Screen, type ScreenSnapshot } from "./screen.svelte.ts";
export { createFrontApp, type FrontApp, type FrontAppSnapshot } from "./frontApp.svelte.ts";
export { createAudio, type Audio, type AudioSnapshot } from "./audio.svelte.ts";
export { createNetwork, type Network, type NetworkSnapshot } from "./network.svelte.ts";
export { createDisk, type Disk, type DiskSnapshot } from "./disk.svelte.ts";
export { createSystemStats, type SystemStats, type SystemStatsSnapshot } from "./systemStats.svelte.ts";
export { createAppearance, type Appearance, type AppearanceSnapshot } from "./appearance.svelte.ts";
export { createWindows, type Windows, type WindowsSnapshot } from "./windows.svelte.ts";
export { createTaskbarApps, type TaskbarApps, type TaskbarAppsOptions } from "./taskbarApps.svelte.ts";
export { createReservedBottom, type ReservedBottom } from "./reservedBottom.svelte.ts";
export {
  createServerWatch,
  SYSTEM_COMMS,
  type Health,
  type HogRow,
  type ServerRow,
  type ServerRunner,
  type ServerWatch,
  type ServerWatchOptions,
  type ServerWatchState,
  type SystemInfo,
} from "./serverWatch.svelte.ts";
export {
  cachedTopic,
  resolveTransport,
  subscribeTopic,
  type SystemMessage,
  type SystemTransport,
  type TransportSource,
} from "./transport.ts";
