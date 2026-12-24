/**
 * Battery hook — runes factory pattern (shared by every hook in this folder).
 *
 *   const battery = createBattery(transport);
 *   $effect(() => battery.subscribe());   // subscribe() returns the cleanup
 *
 * `subscribe()` is ref-counted per instance and, through the shared hub in
 * `./transport.ts`, ref-counted per transport: Swift gets
 * `{type:"subscribe", topics:[...]}` only when the topic set changes.
 * The snapshot starts from the hub cache (or the same default the original
 * `useBattery` used) and updates on each `{type:"system", topic:"battery"}`
 * message. Access fields via the getters (`battery.percent`), not by
 * destructuring — destructuring would freeze the values.
 */
import type { BatterySnapshot } from "../protocol.ts";
import { cachedTopic, resolveTransport, subscribeTopic, type TransportSource } from "./transport.ts";

export type { BatterySnapshot };

const INITIAL: BatterySnapshot = {
  percent: 100,
  charging: false,
  pluggedIn: true,
  lowPowerMode: false,
  hasBattery: true,
};

export function createBattery(transport: TransportSource) {
  let snapshot = $state<BatterySnapshot>(cachedTopic<BatterySnapshot>(transport, "battery") ?? INITIAL);
  let count = 0;
  let off: (() => void) | null = null;

  function subscribe(): () => void {
    // Resolve the transport (or getter) at subscribe time: reading a getter here tracks it in the caller's $effect, so a swap cleans up this subscription and re-subscribes on the new transport.
    const resolved = resolveTransport(transport);
    count++;
    if (!off) {
      off = subscribeTopic(resolved, "battery", (payload: BatterySnapshot) => {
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
    get percent() {
      return snapshot.percent;
    },
    get charging() {
      return snapshot.charging;
    },
    get pluggedIn() {
      return snapshot.pluggedIn;
    },
    get lowPowerMode() {
      return snapshot.lowPowerMode;
    },
    get hasBattery() {
      return snapshot.hasBattery;
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
  };
}

export type Battery = ReturnType<typeof createBattery>;
