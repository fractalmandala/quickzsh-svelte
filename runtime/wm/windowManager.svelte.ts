/**
 * Window-manager runes adapter — the hook half of quickzsh-main/runtime/wm/index.ts,
 * ported to Svelte runes factories (same pattern as `../hooks/battery.svelte.ts`).
 * The plain registry/ring/types live in `./index.ts`, `./ring.ts`, `./types.ts`.
 *
 * Exports (this is the surface the Shell/FloatBar wiring task should read):
 *
 *   createWindowManager(transport, id?)
 *     Runes equivalent of upstream `useWindowManager(id?)`. Returns the
 *     FloatBar seam shape — `workspaces` (getter), `focusWorkspace(name)`,
 *     `cycleWorkspace(deltaY)` — PLUS the full `WindowManagerSnapshot`
 *     surface upstream returns: getters `connected`, `workspaces`, `tabs`,
 *     `mode`, `fullscreen`, `layout`, `shortcuts`, `id`, `name`, and actions
 *     `focusWorkspace`, `cycleWorkspace`, `setSpace`, `leaveMode`,
 *     `focusTab`, `cycleTab`, `focusWindow`, `setLayout`, `toggleFullscreen`
 *     (each delegating to the active connector, no-op when there is none,
 *     exactly as upstream). `transport` is accepted for symmetry with the
 *     other factories and for host-mediated connectors; the ring connector
 *     speaks i3-ipc directly over its Unix socket (as upstream), so today
 *     it is unused. `subscribe()` is the `$effect` cleanup and ref-counted;
 *     the first subscriber attaches to the active connector and follows
 *     registry hot-swaps (register/unregister/`setWindowManager`), the last
 *     cleanup detaches.
 *
 *   createFullscreenSync(transport)   <-- chosen name for the Shell seam
 *     Runes equivalent of upstream `useFullscreenSync()`: forwards the
 *     active connector's fullscreen flag to Swift as deduped
 *     `{type:"fullscreen", fullscreen}` runtime messages. `subscribe()`
 *     returns the `$effect` cleanup (ref-counted); on last cleanup it
 *     unsubscribes from the connector and, if it last sent `true`, sends
 *     `false` (mirroring upstream `unmount`). Intended use in Shell:
 *     `const fs = createFullscreenSync(transport); $effect(() => fs.subscribe())`.
 *
 *   createReservedBottom(transport?, initialHeight?)
 *     Runes equivalent of upstream `useReservedBottom(height)`
 *     (wm/index.ts: `setSpace(0, height)` while mounted, `setSpace(0, 0)`
 *     on unmount, returns `!wm.connected`). The height is reactive state
 *     owned by the factory: `setHeight(h)` updates it (and re-applies
 *     while subscribed); `keepWindowsClear` is the upstream return value
 *     (`!connected` — callers pass it as `reserveSpace`); `subscribe()` is
 *     the `$effect` cleanup and applies/clears the space. Re-exported from
 *     `../hooks/reservedBottom.svelte.ts` so later parts import it with the
 *     other hook factories. One deviation: upstream's effect depended on
 *     `wm.id`, re-applying the space when the connector hot-swapped; here
 *     the space is re-applied on the next `setHeight`/resubscribe (the old
 *     connector keeps its last space until then).
 */
import { resolveTransport, type SystemTransport, type TransportSource } from "../hooks/transport.ts";
import {
  getWindowManager,
  onFullscreenChange,
  onWindowManagerRegistryChange,
  subscribeConnector,
} from "./index.ts";
import {
  EMPTY_WINDOW_MANAGER_STATE,
  type WindowManagerConnector,
  type WindowManagerSnapshot,
  type WindowManagerState,
} from "./types.ts";

export type { WindowManagerSnapshot };

export function createWindowManager(transport: TransportSource, id?: string) {
  void transport; // see header: ring speaks i3-ipc directly, transport unused today
  let state = $state<WindowManagerState>(getWindowManager(id)?.getState() ?? EMPTY_WINDOW_MANAGER_STATE);
  let count = 0;
  let offConnector: (() => void) | null = null;
  let offRegistry: (() => void) | null = null;
  let attached: WindowManagerConnector | null = null;

  function resync() {
    offConnector?.();
    offConnector = null;
    attached = getWindowManager(id);
    if (!attached) {
      state = EMPTY_WINDOW_MANAGER_STATE;
      return;
    }
    // subscribeConnector immediately calls the listener with current state.
    offConnector = subscribeConnector(attached, (next) => {
      state = next;
    });
  }

  function subscribe(): () => void {
    count++;
    if (count === 1) {
      resync();
      offRegistry = onWindowManagerRegistryChange(resync);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0) {
        offRegistry?.();
        offRegistry = null;
        offConnector?.();
        offConnector = null;
        attached = null;
      }
    };
  }

  const active = () => getWindowManager(id);

  return {
    subscribe,
    get snapshot(): WindowManagerSnapshot {
      return {
        ...state,
        id: getWindowManager(id)?.id ?? null,
        name: getWindowManager(id)?.name ?? null,
        focusWorkspace,
        cycleWorkspace,
        setSpace,
        leaveMode,
        focusTab,
        cycleTab,
        focusWindow,
        setLayout,
        toggleFullscreen,
      };
    },
    get connected() {
      return state.connected;
    },
    get workspaces() {
      return state.workspaces;
    },
    get tabs() {
      return state.tabs;
    },
    get mode() {
      return state.mode;
    },
    get fullscreen() {
      return state.fullscreen;
    },
    get layout() {
      return state.layout;
    },
    get shortcuts() {
      return state.shortcuts;
    },
    get id() {
      return getWindowManager(id)?.id ?? null;
    },
    get name() {
      return getWindowManager(id)?.name ?? null;
    },
    focusWorkspace,
    cycleWorkspace,
    setSpace,
    leaveMode,
    focusTab,
    cycleTab,
    focusWindow,
    setLayout,
    toggleFullscreen,
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };

  function focusWorkspace(name: string) {
    active()?.focusWorkspace(name);
  }
  function cycleWorkspace(deltaY: number) {
    active()?.cycleWorkspace?.(deltaY);
  }
  function setSpace(top: number, bottom: number) {
    active()?.setSpace?.(top, bottom);
  }
  function leaveMode() {
    active()?.leaveMode?.();
  }
  function focusTab(tabId: number) {
    active()?.focusTab?.(tabId);
  }
  function cycleTab(deltaY: number) {
    active()?.cycleTab?.(deltaY);
  }
  function focusWindow(windowId: number) {
    active()?.focusWindow?.(windowId);
  }
  function setLayout(layout: WindowManagerState["layout"]) {
    if (layout) active()?.setLayout?.(layout);
  }
  function toggleFullscreen() {
    active()?.toggleFullscreen?.();
  }
}

export type WindowManager = ReturnType<typeof createWindowManager>;

export function createFullscreenSync(transport: TransportSource) {
  let count = 0;
  let lastSent = false;
  let offConnector: (() => void) | null = null;
  let offSink: (() => void) | null = null;
  let offRegistry: (() => void) | null = null;

  // Transport resolved at subscribe() time and held for this subscription, so the cleanup's final `false` goes to the transport subscribed on (not a swapped-in one).
  let subscribedTransport: SystemTransport | null = null;
  function sendFullscreen(fullscreen: boolean) {
    if (fullscreen === lastSent) return;
    lastSent = fullscreen;
    (subscribedTransport ?? resolveTransport(transport)).send({ type: "fullscreen", fullscreen });
  }

  function resync() {
    offConnector?.();
    offConnector = null;
    const connector = getWindowManager();
    offConnector = connector ? subscribeConnector(connector, () => {}) : null;
    if (!connector) sendFullscreen(false);
  }

  function subscribe(): () => void {
    // Resolve at subscribe time (tracks a getter in the caller's $effect, so a swap re-subscribes on the new transport).
    subscribedTransport = resolveTransport(transport);
    count++;
    if (count === 1) {
      offSink = onFullscreenChange(sendFullscreen);
      resync();
      offRegistry = onWindowManagerRegistryChange(resync);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0) {
        offRegistry?.();
        offRegistry = null;
        offConnector?.();
        offConnector = null;
        offSink?.();
        offSink = null;
        sendFullscreen(false);
        subscribedTransport = null;
      }
    };
  }

  return {
    subscribe,
    /** Last fullscreen value sent to the host (tests/debug). */
    get fullscreen() {
      return lastSent;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type FullscreenSync = ReturnType<typeof createFullscreenSync>;

const NOOP_TRANSPORT: SystemTransport = {
  send(_message): void {},
  onSystem(_listener): () => void {
    return () => {};
  },
};

/**
 * `useReservedBottom(height)` upstream — see the file header for the full
 * API. `transport` is optional here (unlike the other factories) because
 * the ring connector speaks i3-ipc directly; it is forwarded to
 * `createWindowManager` for symmetry/future host-mediated connectors.
 */
export function createReservedBottom(transport?: TransportSource, initialHeight = 0) {
  // Forwarded as a source (object or getter); createWindowManager resolves/unused-today.
  const wm = createWindowManager(transport ?? NOOP_TRANSPORT);
  let height = $state(initialHeight);
  let count = 0;
  let offWm: (() => void) | null = null;

  function apply() {
    wm.setSpace(0, height);
  }

  function subscribe(): () => void {
    count++;
    if (count === 1) {
      offWm = wm.subscribe();
      apply();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0) {
        wm.setSpace(0, 0);
        offWm?.();
        offWm = null;
      }
    };
  }

  function setHeight(next: number) {
    height = next;
    if (count > 0) apply();
  }

  return {
    subscribe,
    setHeight,
    /** Currently reserved bottom height in px (upstream's `height` arg). */
    get height() {
      return height;
    },
    /** Upstream's return value: `!wm.connected` (pass as `reserveSpace`). */
    get keepWindowsClear() {
      return !wm.connected;
    },
    get connected() {
      return wm.connected;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type ReservedBottom = ReturnType<typeof createReservedBottom>;
