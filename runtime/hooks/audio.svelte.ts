/**
 * Audio hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const audio = createAudio(transport);
 *   $effect(() => audio.subscribe());   // subscribe() returns the cleanup
 *
 * Faithful port of the original `useAudio` in quickzsh-main/runtime/reconciler.ts:
 * same Swift system topic ("audio", payload `data.audio` as a
 * `AudioSnapshot`), same initial default. Ref-counted (per instance and per
 * transport via `./transport.ts` — Swift gets `{type:"subscribe", topics}`
 * only when the topic set changes, and identical payloads are deduped);
 * the snapshot starts from the hub cache and updates on each
 * `{type:"system", topic:"audio"}` message. Access fields via the
 * getters (`audio.volume`), not by destructuring — that would freeze them.
 */
import type { AudioSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { AudioSnapshot };

export function createAudio(transport: TransportSource) {
  let snapshot = $state<AudioSnapshot>(cachedTopic<AudioSnapshot>(transport, "audio") ?? { volume: 0, muted: false, deviceName: "" });
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "audio", (payload: AudioSnapshot) => {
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
    get volume() {
      return snapshot.volume;
    },
    get muted() {
      return snapshot.muted;
    },
    get deviceName() {
      return snapshot.deviceName;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Audio = ReturnType<typeof createAudio>;
