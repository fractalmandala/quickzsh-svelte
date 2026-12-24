/**
 * Window-manager registry — faithful port of quickzsh-main/runtime/wm/index.ts
 * (173 lines) to plain .ts. The original was half reconciler hooks
 * (`useWindowManager`, `useFullscreenSync`, `useReservedBottom`) and half a
 * plain connector registry; the registry half ports 1:1 here, and the hook
 * half becomes the runes adapter in `./windowManager.svelte.ts`
 * (`createWindowManager`, `createFullscreenSync`, `createReservedBottom`).
 *
 * The one substitution: upstream `subscribeConnector` also called the
 * reconciler's `setWindowManagerFullscreen(bool)`, which sent
 * `{type:"fullscreen", fullscreen}` over the global root send. There is no
 * global root here, so fullscreen changes fan out to sinks registered with
 * `onFullscreenChange` instead — `createFullscreenSync(transport)` in the
 * adapter is the sink that writes to Swift. Everything else (connector
 * list seeded with the ring connector, preferred-id selection, per-connector
 * listener sharing + teardown, registry listeners) is unchanged.
 */
import { ringConnector } from "./ring.ts";
import {
  EMPTY_WINDOW_MANAGER_STATE,
  type WindowManagerConnector,
  type WindowManagerState,
} from "./types.ts";

const connectors: WindowManagerConnector[] = [ringConnector];
const registryListeners = new Set<() => void>();
const fullscreenListeners = new Set<(fullscreen: boolean) => void>();
const connectorSubs = new Map<
  WindowManagerConnector,
  { listeners: Set<(state: WindowManagerState) => void>; unsub: () => void }
>();
let preferredId: string | null = null;

function notifyFullscreen(fullscreen: boolean) {
  for (const listener of [...fullscreenListeners]) listener(fullscreen);
}

/**
 * Register a sink for the active connector's fullscreen flag — the plain-.ts
 * replacement for the reconciler's `setWindowManagerFullscreen` (which sent
 * `{type:"fullscreen"}` to Swift). Returns an unsubscribe. Sinks are called
 * on every subscribe/emit of the active connector and with `false` when the
 * registry has no active connector; deduping consecutive duplicates is the
 * sink's job (`createFullscreenSync` does it, mirroring the original
 * `lastSentFullscreen` check).
 */
export function onFullscreenChange(listener: (fullscreen: boolean) => void): () => void {
  fullscreenListeners.add(listener);
  return () => {
    fullscreenListeners.delete(listener);
  };
}

/**
 * Plain-.ts replacement for the registry-listener `useEffect`s in the
 * original hooks: called on every register/unregister/preferred change.
 * Returns an unsubscribe.
 */
export function onWindowManagerRegistryChange(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}

export function subscribeConnector(
  connector: WindowManagerConnector,
  listener: (state: WindowManagerState) => void,
): () => void {
  let entry = connectorSubs.get(connector);
  if (!entry) {
    const listeners = new Set<(state: WindowManagerState) => void>();
    const unsub = connector.subscribe((state) => {
      if (connector === getWindowManager()) {
        notifyFullscreen(state.fullscreen);
      }
      for (const notify of listeners) notify(state);
    });
    entry = { listeners, unsub };
    connectorSubs.set(connector, entry);
  }
  entry.listeners.add(listener);
  const current = connector.getState();
  if (connector === getWindowManager()) {
    notifyFullscreen(current.fullscreen);
  }
  listener(current);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0 && connectorSubs.get(connector) === entry) {
      connectorSubs.delete(connector);
      entry.unsub();
      if (!getWindowManager() || connector === getWindowManager()) {
        notifyFullscreen(false);
      }
    }
  };
}

function notifyRegistry() {
  const active = getWindowManager();
  notifyFullscreen(active ? active.getState().fullscreen : false);
  for (const listener of [...registryListeners]) {
    listener();
  }
}

export function registerWindowManager(connector: WindowManagerConnector) {
  const existing = connectors.findIndex((item) => item.id === connector.id);
  if (existing >= 0) {
    connectors[existing] = connector;
  } else {
    connectors.push(connector);
  }
  notifyRegistry();
}

export function unregisterWindowManager(id: string) {
  const index = connectors.findIndex((item) => item.id === id);
  if (index < 0) return;
  connectors.splice(index, 1);
  if (preferredId === id) preferredId = null;
  notifyRegistry();
}

export function setWindowManager(id: string | null) {
  if (preferredId === id) return;
  preferredId = id;
  notifyRegistry();
}

export function listWindowManagers(): readonly WindowManagerConnector[] {
  return connectors;
}

export function getWindowManager(id?: string): WindowManagerConnector | null {
  const targetId = id ?? preferredId;
  if (targetId === "none") return null;
  if (targetId) {
    return connectors.find((connector) => connector.id === targetId) ?? null;
  }
  return connectors.find((connector) => connector.isAvailable()) ?? null;
}

export { createRingConnector, ringConnector, type RingConnectorOptions } from "./ring.ts";
export {
  EMPTY_WINDOW_MANAGER_STATE,
  type WindowLayout,
  type WindowManagerActions,
  type WindowManagerConnector,
  type WindowManagerSnapshot,
  type WindowManagerState,
  type WindowTab,
  type Workspace,
  type WorkspaceWindow,
} from "./types.ts";
