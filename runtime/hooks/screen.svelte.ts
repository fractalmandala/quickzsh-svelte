/**
 * Screen hook — same factory pattern as `./battery.svelte.ts`:
 *
 *   const screen = createScreen(transport);
 *   $effect(() => screen.subscribe());   // subscribe() returns the cleanup
 *
 * Ref-counted (per instance and per transport via `./transport.ts`); the
 * snapshot starts from the hub cache (or the original `useScreen` default)
 * and updates on each `{type:"system", topic:"screen"}` message.
 * Access fields via getters (`screen.notchWidth`), not destructuring.
 */
import type { ScreenSnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { ScreenSnapshot };

const INITIAL: ScreenSnapshot = {
  width: 1470,
  height: 956,
  visibleWidth: 1470,
  visibleHeight: 924,
  scale: 2,
  hasNotch: false,
  notchWidth: 179,
  notchHeight: 32,
  notchCenterX: 735,
  menuBarHeight: 32,
  displays: [],
};

export function createScreen(transport: TransportSource) {
  let snapshot = $state<ScreenSnapshot>(cachedTopic<ScreenSnapshot>(transport, "screen") ?? INITIAL);
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "screen", (payload: ScreenSnapshot) => {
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
    get width() {
      return snapshot.width;
    },
    get height() {
      return snapshot.height;
    },
    get visibleWidth() {
      return snapshot.visibleWidth;
    },
    get visibleHeight() {
      return snapshot.visibleHeight;
    },
    get scale() {
      return snapshot.scale;
    },
    get hasNotch() {
      return snapshot.hasNotch;
    },
    get notchWidth() {
      return snapshot.notchWidth;
    },
    get notchHeight() {
      return snapshot.notchHeight;
    },
    get notchCenterX() {
      return snapshot.notchCenterX;
    },
    get menuBarHeight() {
      return snapshot.menuBarHeight;
    },
    get displays() {
      return snapshot.displays;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Screen = ReturnType<typeof createScreen>;
