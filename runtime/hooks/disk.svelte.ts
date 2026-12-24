/**
 * Disk hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const disk = createDisk(transport);
 *   $effect(() => disk.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useDisk` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("disk", payload `data.disk` as a
 * `DiskSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"disk"}` message. Access fields via the
 * getters (`disk.path`), not by destructuring — that would freeze them.
 */
import type { DiskSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { DiskSnapshot };

export function createDisk(transport: TransportSource) {
  let snapshot = $state<DiskSnapshot>(cachedTopic<DiskSnapshot>(transport, "disk") ?? { path: "/", totalGB: 0, usedGB: 0, freeGB: 0, usedPercent: 0 });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "disk", (payload: DiskSnapshot) => {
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
    get path() {
      return snapshot.path;
    },
    get totalGB() {
      return snapshot.totalGB;
    },
    get usedGB() {
      return snapshot.usedGB;
    },
    get freeGB() {
      return snapshot.freeGB;
    },
    get usedPercent() {
      return snapshot.usedPercent;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Disk = ReturnType<typeof createDisk>;
