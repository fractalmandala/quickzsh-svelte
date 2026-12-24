/**
 * SystemStats hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const systemStats = createSystemStats(transport);
 *   $effect(() => systemStats.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useSystemStats` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("system", payload `data.system` as a
 * `SystemStatsSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"system"}` message. Access fields via the
 * getters (`systemStats.cpu`), not by destructuring — that would freeze them.
 */
import type { SystemStatsSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { SystemStatsSnapshot };

export function createSystemStats(transport: TransportSource) {
  let snapshot = $state<SystemStatsSnapshot>(cachedTopic<SystemStatsSnapshot>(transport, "system") ?? { cpu: 0, memoryUsedGB: 0, memoryTotalGB: 0, memoryPercent: 0 });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "system", (payload: SystemStatsSnapshot) => {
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
    get cpu() {
      return snapshot.cpu;
    },
    get memoryUsedGB() {
      return snapshot.memoryUsedGB;
    },
    get memoryTotalGB() {
      return snapshot.memoryTotalGB;
    },
    get memoryPercent() {
      return snapshot.memoryPercent;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type SystemStats = ReturnType<typeof createSystemStats>;
