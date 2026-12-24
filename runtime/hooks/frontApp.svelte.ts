/**
 * FrontApp hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const frontApp = createFrontApp(transport);
 *   $effect(() => frontApp.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useFrontApp` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("frontApp", payload `data.frontApp` as a
 * `FrontAppSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"frontApp"}` message. Access fields via the
 * getters (`frontApp.name`), not by destructuring — that would freeze them.
 */
import type { FrontAppSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { FrontAppSnapshot };

export function createFrontApp(transport: TransportSource) {
  let snapshot = $state<FrontAppSnapshot>(cachedTopic<FrontAppSnapshot>(transport, "frontApp") ?? { name: "", bundleId: "" });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "frontApp", (payload: FrontAppSnapshot) => {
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
    get name() {
      return snapshot.name;
    },
    get bundleId() {
      return snapshot.bundleId;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type FrontApp = ReturnType<typeof createFrontApp>;
