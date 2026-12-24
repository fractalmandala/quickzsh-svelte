/**
 * Network hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const network = createNetwork(transport);
 *   $effect(() => network.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useNetwork` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("network", payload `data.network` as a
 * `NetworkSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"network"}` message. Access fields via the
 * getters (`network.connected`), not by destructuring — that would freeze them.
 */
import type { NetworkSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { NetworkSnapshot };

export function createNetwork(transport: TransportSource) {
  let snapshot = $state<NetworkSnapshot>(cachedTopic<NetworkSnapshot>(transport, "network") ?? { connected: false, interfaceType: "none", interfaceName: "", ip: "", isExpensive: false, isConstrained: false });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "network", (payload: NetworkSnapshot) => {
        snapshot = payload;
      });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0 && off) {
        off();
        off = null;
      }
    };
  }

  return {
    subscribe,
    get snapshot() {
      return snapshot;
    },
    get connected() {
      return snapshot.connected;
    },
    get interfaceType() {
      return snapshot.interfaceType;
    },
    get interfaceName() {
      return snapshot.interfaceName;
    },
    get ip() {
      return snapshot.ip;
    },
    get isExpensive() {
      return snapshot.isExpensive;
    },
    get isConstrained() {
      return snapshot.isConstrained;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Network = ReturnType<typeof createNetwork>;
