/**
 * Windows hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const windows = createWindows(transport);
 *   $effect(() => windows.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useWindows` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("windows", payload `data.windows` as a
 * `WindowsSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"windows"}` message. Access fields via the
 * getters (`windows.trusted`), not by destructuring — that would freeze them.
 */
import type { WindowsSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { WindowsSnapshot };

export function createWindows(transport: TransportSource) {
  let snapshot = $state<WindowsSnapshot>(cachedTopic<WindowsSnapshot>(transport, "windows") ?? { trusted: true, apps: [] });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "windows", (payload: WindowsSnapshot) => {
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
    get trusted() {
      return snapshot.trusted;
    },
    get apps() {
      return snapshot.apps;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Windows = ReturnType<typeof createWindows>;
