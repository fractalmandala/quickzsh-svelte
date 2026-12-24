/**
 * Taskbar-apps hook — runes equivalent of upstream `useTaskbarApps`
 * (quickzsh-main/runtime/parts/taskbar-apps.ts), same factory pattern as
 * `./battery.svelte.ts`:
 *
 *   const taskbarApps = createTaskbarApps(transport);
 *   $effect(() => taskbarApps.subscribe());   // subscribe() returns the cleanup
 *   taskbarApps.trusted; taskbarApps.apps;    // TaskbarApp[] (pins first)
 *   taskbarApps.togglePin(app);               // persists to the pins file
 *
 * Upstream composed `useWindows()` (running apps + trust) with `useFile`
 * (the pins file, watched) and `useMemo` (pins = parsed file content, or
 * the Dock's persistent apps when the file is absent). Here `createWindows`
 * supplies the first, a small local file watcher below supplies the second
 * (the reconciler's `useFile` semantics: initial read, `fs.watch` the
 * directory, refresh on matching filename, close on cleanup), and the
 * `pins` getter memoizes the Dock fallback the same way `useMemo` did
 * (recomputed only when the file content changes). `mergeApps`/`savePins`/
 * `readDockApps` are the plain ports in `../parts/taskbar-apps.ts`.
 *
 * Options (tests): `pinsFile` (default upstream's `PINS_FILE`) and
 * `readDockApps` (default the real Dock reader). One deviation: malformed
 * pins JSON falls back to the Dock apps instead of throwing (upstream's
 * `JSON.parse` inside `useMemo` propagated); the watcher still picks up a
 * later valid write.
 *
 * Access fields via the getters (`taskbarApps.apps`), not by destructuring.
 */
import { existsSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname } from "node:path";
import {
  mergeApps,
  PINS_FILE,
  readDockApps as readDockAppsUpstream,
  savePins,
  type TaskbarApp,
} from "../parts/taskbar-apps.ts";
import { createWindows } from "./windows.svelte.ts";
import type { TransportSource } from "./transport.ts";

export type { TaskbarApp };

export interface TaskbarAppsOptions {
  /** Pins file path (default: `~/Library/Application Support/quickzsh-svelte/taskbar-pins.json`). */
  pinsFile?: string;
  /** Fallback pin list when the pins file is absent (default: the Dock's persistent apps). */
  readDockApps?: () => string[];
}

export function createTaskbarApps(transport: TransportSource, options: TaskbarAppsOptions = {}) {
  const pinsFile = options.pinsFile ?? PINS_FILE;
  const readDockApps = options.readDockApps ?? readDockAppsUpstream;

  // Pass the source (object or getter) through unchanged: createWindows resolves it at its own subscribe() time.
  const windows = createWindows(transport);

  // useFile equivalent: $state content + directory watcher while subscribed.
  let content = $state<string | null>(null);
  let count = 0;
  let offWindows: (() => void) | null = null;
  let watcher: FSWatcher | null = null;
  let dockCache: string[] | null = null;

  function readContent(): string | null {
    try {
      return existsSync(pinsFile) ? readFileSync(pinsFile, "utf8") : null;
    } catch {
      return null;
    }
  }

  function refresh() {
    const next = readContent();
    if (next !== content) {
      content = next;
      dockCache = null;
    }
  }

  function subscribe(): () => void {
    count++;
    if (count === 1) {
      offWindows = windows.subscribe();
      refresh();
      const dir = dirname(pinsFile);
      const targetName = basename(pinsFile);
      if (existsSync(dir)) {
        try {
          watcher = watch(dir, (_event, filename) => {
            if (!filename || filename.toString() === targetName) refresh();
          });
        } catch {
          watcher = null;
        }
      }
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0) {
        watcher?.close();
        watcher = null;
        offWindows?.();
        offWindows = null;
      }
    };
  }

  function currentPins(): string[] {
    if (content) {
      try {
        return JSON.parse(content) as string[];
      } catch {
        return (dockCache ??= readDockApps());
      }
    }
    return (dockCache ??= readDockApps());
  }

  function togglePin(app: TaskbarApp) {
    savePins(app.pinned ? currentPins().filter((pin) => pin !== app.path) : [...currentPins(), app.path], pinsFile);
    refresh();
  }

  return {
    subscribe,
    get trusted() {
      return windows.trusted;
    },
    get pins() {
      return currentPins();
    },
    get apps(): TaskbarApp[] {
      return mergeApps(currentPins(), windows.apps);
    },
    togglePin,
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type TaskbarApps = ReturnType<typeof createTaskbarApps>;
