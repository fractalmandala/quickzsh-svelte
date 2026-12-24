/**
 * Faithful port of quickzsh-main/runtime/parts/taskbar-apps.ts (54 lines):
 * the pure parts (`mergeApps`, `openPath`, pin persistence, Dock reading)
 * as plain .ts. The original `useTaskbarApps` hook — which read the pins
 * file via the reconciler's `useFile` and running apps via `useWindows` —
 * is a runes factory in `../hooks/taskbarApps.svelte.ts`
 * (`createTaskbarApps(transport)`), following the established
 * `createX(transport)` pattern; a plain .ts module cannot hold runes.
 *
 * Deviations from upstream, all mechanical:
 *  - `RunningAppSnapshot` is imported from `../protocol.ts` (this tree's
 *    home for it) instead of the `quickzsh` barrel.
 *  - `openPath` goes through the same guarded `spawn` as `./system.ts`
 *    (no-op outside Bun; identical under the Bun runner).
 *  - `PINS_FILE`/`FINDER`/`readDockApps`/`savePins` are exported (additive)
 *    so the runes factory and tests can reuse the one implementation
 *    instead of copying it.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { RunningAppSnapshot } from "../protocol.ts";

export const PINS_FILE = join(homedir(), "Library", "Application Support", "quickzsh-svelte", "taskbar-pins.json");
export const FINDER = "/System/Library/CoreServices/Finder.app";

export interface TaskbarApp {
  path: string;
  name: string;
  pinned: boolean;
  running?: RunningAppSnapshot;
}

export function readDockApps(): string[] {
  const dock = Bun.spawnSync(["defaults", "read", "com.apple.dock", "persistent-apps"]).stdout.toString();
  const urls = [...dock.matchAll(/"_CFURLString" = "file:\/\/([^"]+?)\/?";/g)];
  return [FINDER, ...urls.map(([, path]) => decodeURIComponent(path!))].filter((path) => existsSync(path));
}

export function savePins(paths: string[], pinsFile: string = PINS_FILE) {
  mkdirSync(dirname(pinsFile), { recursive: true });
  writeFileSync(pinsFile, JSON.stringify(paths, null, 2));
}

export function mergeApps(pins: string[], running: RunningAppSnapshot[]): TaskbarApp[] {
  const unpinned = [...running];
  const apps: TaskbarApp[] = pins.map((path) => {
    const index = unpinned.findIndex((app) => basename(app.path) === basename(path));
    const [match] = index >= 0 ? unpinned.splice(index, 1) : [];
    return { path, name: match?.name ?? basename(path, ".app"), pinned: true, running: match };
  });
  for (const app of unpinned) {
    apps.push({ path: app.path, name: app.name, pinned: false, running: app });
  }
  return apps;
}

export function openPath(...paths: string[]) {
  (globalThis as any).Bun?.spawn(["open", ...paths]);
}
