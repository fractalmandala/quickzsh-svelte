/**
 * Appearance hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const appearance = createAppearance(transport);
 *   $effect(() => appearance.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useAppearance` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("appearance", payload `data.appearance` as a
 * `AppearanceSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"appearance"}` message. Access fields via the
 * getters (`appearance.dark`), not by destructuring — that would freeze them.
 */
import type { AppearanceSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { AppearanceSnapshot };

export function createAppearance(transport: TransportSource) {
  let snapshot = $state<AppearanceSnapshot>(cachedTopic<AppearanceSnapshot>(transport, "appearance") ?? { dark: true, accentColor: "#007aff" });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "appearance", (payload: AppearanceSnapshot) => {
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
    get dark() {
      return snapshot.dark;
    },
    get accentColor() {
      return snapshot.accentColor;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Appearance = ReturnType<typeof createAppearance>;
