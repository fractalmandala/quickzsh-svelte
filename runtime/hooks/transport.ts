/**
 * Injectable transport + ref-counted system-topic hub for the runes hooks.
 *
 * Hooks never touch stdio (or any real channel) directly: the host runner
 * supplies a `SystemTransport` that writes `RuntimeMessage`s to Swift and
 * forwards inbound `HostMessage`s back. Tests supply a fake that records
 * outbound messages and injects inbound `system` messages.
 *
 * The hub is shared per transport instance (WeakMap-keyed), mirroring the
 * original reconciler's `systemListeners`/`systemCache`:
 *  - the Swift host is told the current topic set via
 *    `{ type: "subscribe", topics: [...sorted] }` whenever the set changes
 *    (deduplicated by joined key, exactly as `syncSubscriptions` did);
 *  - the last payload per topic is cached, so a late subscriber starts from
 *    the freshest known snapshot, and a new subscriber on an already-active
 *    topic does not re-send `subscribe`;
 *  - payloads deep-equal to the cache are not re-notified.
 */
import type { HostMessage, RuntimeMessage, SystemTopic } from "../protocol.ts";

// HostMessage is a flat interface (type?: union, not a discriminated
// union), so Extract<…, {type:"system"}> would be `never`. This
// intersection is the same narrowing, spelled so tsc can see it.
export type SystemMessage = HostMessage & { type: "system" };

export interface SystemTransport {
  /** Send one runtime message to the Swift host (e.g. a `subscribe`). */
  send(message: RuntimeMessage): void;
  /** Register a listener for inbound `{type:"system"}` messages; returns an unsubscribe. */
  onSystem(listener: (message: SystemMessage) => void): () => void;
}

type Listener = (payload: any) => void;

/**
 * A transport, or a getter for one. Factories accept either (object
 * transports unchanged for existing callers/tests) and resolve a getter
 * lazily at `subscribe()`/call time — never at factory creation — so a
 * caller passing `() => transportProp ?? NOOP` (a closure over a `$props`
 * binding) re-subscribes on the new transport when its `$effect` re-runs
 * after a swap: `subscribe()` reads the getter inside the effect, tracking
 * it, and the previous cleanup unsubscribes from the transport it captured.
 */
export type TransportSource = SystemTransport | (() => SystemTransport);

/** Resolve a `TransportSource` (object transports pass through). */
export function resolveTransport(source: TransportSource): SystemTransport {
  return typeof source === "function" ? source() : source;
}

interface Hub {
  listeners: Map<SystemTopic, Set<Listener>>;
  cache: Map<SystemTopic, any>;
  lastSentKey: string;
  offHost: (() => void) | null;
}

const hubs = new WeakMap<SystemTransport, Hub>();

function hubFor(transport: SystemTransport): Hub {
  let hub = hubs.get(transport);
  if (!hub) {
    hub = { listeners: new Map(), cache: new Map(), lastSentKey: "", offHost: null };
    hubs.set(transport, hub);
  }
  return hub;
}

function syncSubscribe(transport: SystemTransport, hub: Hub) {
  const topics: string[] = [];
  for (const [topic, set] of hub.listeners) {
    if (set.size > 0) topics.push(topic);
  }
  topics.sort();
  const key = topics.join(",");
  if (key === hub.lastSentKey) return;
  hub.lastSentKey = key;
  transport.send({ type: "subscribe", topics });
}

function ensureHostListener(transport: SystemTransport, hub: Hub) {
  if (hub.offHost) return;
  hub.offHost = transport.onSystem((message) => {
    if (!message.topic || !message.data) return;
    const payload = (message.data as Record<string, any>)[message.topic];
    if (payload === undefined) return;
    if (hub.cache.has(message.topic) && JSON.stringify(hub.cache.get(message.topic)) === JSON.stringify(payload)) {
      return;
    }
    hub.cache.set(message.topic, payload);
    const set = hub.listeners.get(message.topic);
    if (set) for (const notify of [...set]) notify(payload);
  });
}

/**
 * Subscribe `listener` to `topic` on `transport`. Sends the updated topic set
 * to Swift when (and only when) the set changes. Returns an unsubscribe that
 * removes the listener and, when the last listener for the set leaves, sends
 * the shrunk set.
 */
export function subscribeTopic(
  source: TransportSource,
  topic: SystemTopic,
  listener: Listener,
): () => void {
  const transport = resolveTransport(source);
  const hub = hubFor(transport);
  ensureHostListener(transport, hub);
  let set = hub.listeners.get(topic);
  if (!set) {
    set = new Set();
    hub.listeners.set(topic, set);
  }
  set.add(listener);
  syncSubscribe(transport, hub);
  // A late subscriber immediately sees the cached snapshot, if any.
  if (hub.cache.has(topic)) listener(hub.cache.get(topic));

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    set.delete(listener);
    if (set.size === 0) hub.listeners.delete(topic);
    syncSubscribe(transport, hub);
    if (hub.listeners.size === 0 && hub.offHost) {
      hub.offHost();
      hub.offHost = null;
    }
  };
}

/** The last payload seen for `topic` on `transport`, if any. */
export function cachedTopic<T>(source: TransportSource, topic: SystemTopic): T | undefined {
  return hubFor(resolveTransport(source)).cache.get(topic) as T | undefined;
}
