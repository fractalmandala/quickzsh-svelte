/**
 * Run with:
 *   bun test --preload ./runtime/hooks/hooks-preload.ts runtime/hooks/hooks.test.ts
 * (the preload compiles `.svelte.ts` runes via the pinned registry svelte.)
 */
import { describe, expect, test } from "bun:test";
import "./hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts precedent)
import { createBattery } from "./battery.svelte.ts";
import { createClock } from "./clock.svelte.ts";
import { createScreen } from "./screen.svelte.ts";
import { createAppearance } from "./appearance.svelte.ts";
import { createAudio } from "./audio.svelte.ts";
import { createDisk } from "./disk.svelte.ts";
import { createFrontApp } from "./frontApp.svelte.ts";
import { createNetwork } from "./network.svelte.ts";
import { createSystemStats } from "./systemStats.svelte.ts";
import { createWindows } from "./windows.svelte.ts";
import type { RuntimeMessage } from "../protocol.ts";
import type { SystemMessage, SystemTransport } from "./transport.ts";

class FakeTransport implements SystemTransport {
  sent: RuntimeMessage[] = [];
  private listeners = new Set<(m: SystemMessage) => void>();

  send(message: RuntimeMessage) {
    this.sent.push(message);
  }
  onSystem(listener: (m: SystemMessage) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(message: SystemMessage) {
    for (const l of [...this.listeners]) l(message);
  }
  get hostListeners() {
    return this.listeners.size;
  }
}

const batteryPayload = (percent: number) => ({
  percent,
  charging: true,
  pluggedIn: true,
  lowPowerMode: false,
  hasBattery: true,
});

const screenPayload = {
  width: 1512,
  height: 982,
  visibleWidth: 1512,
  visibleHeight: 944,
  scale: 2,
  hasNotch: true,
  notchWidth: 186,
  notchHeight: 38,
  notchCenterX: 756,
  menuBarHeight: 38,
  displays: [],
};

describe("battery", () => {
  test("subscribe/unsubscribe refcounts drive the Swift subscribe topic set", () => {
    const t = new FakeTransport();
    const a = createBattery(t);
    const b = createBattery(t);

    expect(a.percent).toBe(100); // original useBattery default
    expect(t.sent).toEqual([]);

    const offA = a.subscribe();
    expect(a.subscribers).toBe(1);
    expect(t.sent).toEqual([{ type: "subscribe", topics: ["battery"] }]);

    const offB = b.subscribe();
    expect(b.subscribers).toBe(1);
    expect(t.sent).toHaveLength(1); // topic already active: no re-send

    offA();
    offA(); // idempotent cleanup
    expect(a.subscribers).toBe(0);
    expect(t.sent).toHaveLength(1); // b still subscribed

    offB();
    expect(t.sent).toEqual([
      { type: "subscribe", topics: ["battery"] },
      { type: "subscribe", topics: [] },
    ]);
    expect(t.hostListeners).toBe(0);
  });

  test("snapshot updates from fake system messages; identical payloads deduped", () => {
    const t = new FakeTransport();
    const batt = createBattery(t);
    const off = batt.subscribe();

    t.emit({ type: "system", topic: "battery", data: { battery: batteryPayload(84) } });
    expect(batt.percent).toBe(84);
    expect(batt.charging).toBe(true);

    const before = batt.snapshot;
    t.emit({ type: "system", topic: "battery", data: { battery: batteryPayload(84) } });
    expect(batt.snapshot).toBe(before); // deduped, no re-notify
    expect(t.sent).toEqual([{ type: "subscribe", topics: ["battery"] }]);

    t.emit({ type: "system", topic: "battery", data: { battery: batteryPayload(12) } });
    expect(batt.percent).toBe(12);
    off();
  });

  test("late subscriber starts from the cached snapshot", () => {
    const t = new FakeTransport();
    const first = createBattery(t);
    const off = first.subscribe();
    t.emit({ type: "system", topic: "battery", data: { battery: batteryPayload(55) } });
    off();

    const late = createBattery(t);
    expect(late.percent).toBe(55);
  });
});

describe("screen", () => {
  test("initial default, subscribe topic, and snapshot update", () => {
    const t = new FakeTransport();
    const screen = createScreen(t);
    expect(screen.width).toBe(1470);
    expect(screen.notchWidth).toBe(179);

    const off = screen.subscribe();
    expect(t.sent).toEqual([{ type: "subscribe", topics: ["screen"] }]);

    t.emit({ type: "system", topic: "screen", data: { screen: screenPayload } });
    expect(screen.notchWidth).toBe(186);
    expect(screen.width).toBe(1512);
    expect(screen.hasNotch).toBe(true);

    off();
    expect(t.sent).toEqual([
      { type: "subscribe", topics: ["screen"] },
      { type: "subscribe", topics: [] },
    ]);
  });
});

describe("clock", () => {
  test("ref-counted interval starts/stops and `now` advances", async () => {
    let tick = new Date(2026, 11, 25, 10, 0, 0).getTime();
    const clock = createClock({ intervalMs: 5, now: () => new Date((tick += 1000)) });

    expect(clock.running).toBe(false);
    const off1 = clock.subscribe();
    const off2 = clock.subscribe();
    expect(clock.subscribers).toBe(2);
    expect(clock.running).toBe(true);

    const t0 = clock.now.getTime();
    await new Promise((r) => setTimeout(r, 30));
    expect(clock.now.getTime()).toBeGreaterThan(t0);
    expect(clock.timeWithSeconds).toMatch(/\d/);
    expect(clock.weekday.length).toBeGreaterThan(0);

    off1();
    expect(clock.running).toBe(true); // second subscriber still active
    off2();
    off2(); // idempotent
    expect(clock.subscribers).toBe(0);
    expect(clock.running).toBe(false);
  });
});

// Every implemented system hook: subscribes to its exact Swift topic
// (systemStats was `useSystemTopic("system", ...)` upstream), starts from
// the original reconciler default, updates from a fake system message,
// dedupes identical payloads, and unsubscribes at zero refs.
const HOOK_CASES = [
  {
    name: "frontApp",
    topic: "frontApp",
    make: createFrontApp,
    initial: { name: "", bundleId: "" },
    payload: { name: "Safari", bundleId: "com.apple.Safari" },
    check: (h: ReturnType<typeof createFrontApp>) => {
      expect(h.name).toBe("Safari");
      expect(h.bundleId).toBe("com.apple.Safari");
    },
  },
  {
    name: "audio",
    topic: "audio",
    make: createAudio,
    initial: { volume: 0, muted: false, deviceName: "" },
    payload: { volume: 42, muted: true, deviceName: "Built-in Output" },
    check: (h: ReturnType<typeof createAudio>) => {
      expect(h.volume).toBe(42);
      expect(h.muted).toBe(true);
      expect(h.deviceName).toBe("Built-in Output");
    },
  },
  {
    name: "network",
    topic: "network",
    make: createNetwork,
    initial: { connected: false, interfaceType: "none", interfaceName: "", ip: "", isExpensive: false, isConstrained: false },
    payload: { connected: true, interfaceType: "wifi", interfaceName: "en0", ip: "192.168.1.2", isExpensive: false, isConstrained: false },
    check: (h: ReturnType<typeof createNetwork>) => {
      expect(h.connected).toBe(true);
      expect(h.interfaceType).toBe("wifi");
      expect(h.interfaceName).toBe("en0");
      expect(h.ip).toBe("192.168.1.2");
    },
  },
  {
    name: "disk",
    topic: "disk",
    make: createDisk,
    initial: { path: "/", totalGB: 0, usedGB: 0, freeGB: 0, usedPercent: 0 },
    payload: { path: "/System/Volumes/Data", totalGB: 500, usedGB: 200, freeGB: 300, usedPercent: 40 },
    check: (h: ReturnType<typeof createDisk>) => {
      expect(h.path).toBe("/System/Volumes/Data");
      expect(h.totalGB).toBe(500);
      expect(h.freeGB).toBe(300);
      expect(h.usedPercent).toBe(40);
    },
  },
  {
    name: "systemStats",
    topic: "system",
    make: createSystemStats,
    initial: { cpu: 0, memoryUsedGB: 0, memoryTotalGB: 0, memoryPercent: 0 },
    payload: { cpu: 23, memoryUsedGB: 8.5, memoryTotalGB: 16, memoryPercent: 53 },
    check: (h: ReturnType<typeof createSystemStats>) => {
      expect(h.cpu).toBe(23);
      expect(h.memoryUsedGB).toBe(8.5);
      expect(h.memoryTotalGB).toBe(16);
      expect(h.memoryPercent).toBe(53);
    },
  },
  {
    name: "appearance",
    topic: "appearance",
    make: createAppearance,
    initial: { dark: true, accentColor: "#007aff" },
    payload: { dark: false, accentColor: "#ff9500" },
    check: (h: ReturnType<typeof createAppearance>) => {
      expect(h.dark).toBe(false);
      expect(h.accentColor).toBe("#ff9500");
    },
  },
  {
    name: "windows",
    topic: "windows",
    make: createWindows,
    initial: { trusted: true, apps: [] },
    payload: {
      trusted: false,
      apps: [
        {
          pid: 1,
          name: "Finder",
          path: "/System/Library/CoreServices/Finder.app",
          active: true,
          hidden: false,
          windows: [{ id: 7, title: "Home", focused: true, minimized: false, fullscreen: false }],
        },
      ],
    },
    check: (h: ReturnType<typeof createWindows>) => {
      expect(h.trusted).toBe(false);
      expect(h.apps).toHaveLength(1);
      expect(h.apps[0]!.name).toBe("Finder");
      expect(h.apps[0]!.windows[0]!.title).toBe("Home");
      expect(h.apps[0]!.windows[0]!.focused).toBe(true);
    },
  },
] as const;

describe("system hooks (frontApp/audio/network/disk/systemStats/appearance/windows)", () => {
  for (const c of HOOK_CASES) {
    test(`${c.name}: topic "${c.topic}", default, update, dedupe, unsubscribe at zero refs`, () => {
      const t = new FakeTransport();
      // HOOK_CASES is a heterogeneous `as const` table: each case's hook
      // type differs, so tsc sees a union (expect/check then demand an
      // intersection). View both through their common shape; `check`
      // below is cast the same way. Runtime objects are untouched.
      const a = c.make(t) as unknown as { subscribe: () => () => void; snapshot: unknown; subscribers: number };
      const b = c.make(t) as unknown as { subscribe: () => () => void; snapshot: unknown; subscribers: number };
      expect(a.snapshot).toEqual(c.initial); // original reconciler default
      expect(t.sent).toEqual([]);

      const offA = a.subscribe();
      expect(a.subscribers).toBe(1);
      expect(t.sent).toEqual([{ type: "subscribe", topics: [c.topic] }]);

      const offB = b.subscribe();
      expect(t.sent).toHaveLength(1); // topic already active: no re-send

      t.emit({ type: "system", topic: c.topic, data: { [c.topic]: c.payload } } as SystemMessage);
      (c.check as (h: unknown) => void)(a);
      (c.check as (h: unknown) => void)(b);
      expect(a.snapshot).toEqual(c.payload);
      expect(b.snapshot).toEqual(c.payload);

      const before = a.snapshot;
      t.emit({ type: "system", topic: c.topic, data: { [c.topic]: c.payload } } as SystemMessage);
      expect(a.snapshot).toBe(before); // identical payload deduped, no re-notify
      expect(t.sent).toHaveLength(1);

      offA();
      offA(); // idempotent cleanup
      expect(a.subscribers).toBe(0);
      expect(t.sent).toHaveLength(1); // b still subscribed

      offB();
      expect(t.sent).toEqual([
        { type: "subscribe", topics: [c.topic] },
        { type: "subscribe", topics: [] },
      ]);
      expect(t.hostListeners).toBe(0);
    });
  }

  test("systemStats: late subscriber starts from the cached snapshot", () => {
    const t = new FakeTransport();
    const first = createSystemStats(t);
    const off = first.subscribe();
    t.emit({ type: "system", topic: "system", data: { system: { cpu: 61, memoryUsedGB: 4, memoryTotalGB: 16, memoryPercent: 25 } } });
    off();

    const late = createSystemStats(t);
    expect(late.cpu).toBe(61);
  });
});
