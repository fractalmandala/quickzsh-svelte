/**
 * Foundations (Task N): shared helpers + ControlCenter extraction +
 * reservedBottom + windows/taskbar-apps.
 *
 * Covers: colors.ts defaults, system.ts helpers (with `Bun.spawn` stubbed
 * so nothing shells out), mergeApps/openPath, the windows.ts transport
 * actions, createReservedBottom subscribe/height against a mock wm
 * connector, createTaskbarApps against a temp pins file, and a standalone
 * ControlCenter mount through the real host pipeline.
 *
 * Run: `bun test runtime/parts/foundations.test.ts`
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts precedent)
import "../plugin"; // register the Bun plugin before any .svelte import
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOCK_COLORS, FLOAT_COLORS, HOME_COLORS, TASKBAR_COLORS } from "./colors.ts";
import { batteryIcon, openSettings, setVolume, shortDate, shortTime, speakerIcon, toggleMute } from "./system.ts";
import { mergeApps, openPath, type TaskbarApp } from "./taskbar-apps.ts";
import { controlApp, controlWindow, createWindowActions, placeWindow, requestWindowAccess } from "../windows.ts";
// Runes factories are imported dynamically in beforeAll (float.test.ts
// precedent): static imports of `.svelte.ts` here raced the preload loader
// and hit `rune_outside_svelte`.
let createReservedBottom: typeof import("../hooks/reservedBottom.svelte.ts").createReservedBottom;
let createTaskbarApps: typeof import("../hooks/taskbarApps.svelte.ts").createTaskbarApps;
beforeAll(async () => {
  createReservedBottom = (await import("../hooks/reservedBottom.svelte.ts")).createReservedBottom;
  createTaskbarApps = (await import("../hooks/taskbarApps.svelte.ts")).createTaskbarApps;
});
import {
  listWindowManagers,
  registerWindowManager,
  ringConnector,
  setWindowManager,
  unregisterWindowManager,
  type WindowManagerConnector,
  type WindowManagerState,
} from "../wm/index.ts";
import { createHost } from "../host/index.ts";
import type { RuntimeMessage, UINode } from "../protocol.ts";
import type { SystemMessage, SystemTransport } from "../hooks/transport.ts";

class FakeTransport implements SystemTransport {
  sent: RuntimeMessage[] = [];
  private listeners = new Set<(m: SystemMessage) => void>();
  send(message: RuntimeMessage) {
    this.sent.push(message);
  }
  onSystem(listener: (m: SystemMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(message: SystemMessage) {
    for (const l of [...this.listeners]) l(message);
  }
}

const hosts: { unmount(): void }[] = [];
const tmpDirs: string[] = [];
afterAll(() => {
  for (const h of hosts) h.unmount();
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

afterEach(() => {
  setWindowManager(null);
  for (const connector of [...listWindowManagers()]) {
    if (connector.id !== ringConnector.id) unregisterWindowManager(connector.id);
  }
});

/** Run `fn` with a capturing fake `Bun.spawn` (the method is writable;
 * the `Bun` global binding itself is readonly); restore afterwards. */
function withSpawnCapture(fn: (calls: string[][]) => void) {
  const original = Bun.spawn;
  const calls: string[][] = [];
  (Bun as any).spawn = (args: string[]) => calls.push([...args]);
  try {
    fn(calls);
  } finally {
    (Bun as any).spawn = original;
  }
}

describe("colors defaults", () => {
  test("FLOAT_COLORS is the full FloatColors palette upstream ships", () => {
    expect(FLOAT_COLORS).toEqual({
      bar: "#111318eb",
      menus: "#111318f4",
      text: "#f0f4f8",
      mutedText: "#9aa3b2",
      hover: "#ffffff18",
      selected: "#222736f5",
      lines: "#ffffff18",
      warning: "#f38ba8",
      accent: "#89b4fa",
      badge: "#89b4fa",
      badgeText: "#0f1218",
      memory: "#a6e3a1",
    });
  });

  test("DOCK/TASKBAR/HOME palettes carry their upstream values", () => {
    expect(DOCK_COLORS).toMatchObject({ bar: "#1c1f24f2", accent: "#2f6ea3", warning: "#ff8f7d" });
    expect(TASKBAR_COLORS).toMatchObject({ bar: "#17181cf5", menus: "#1d1f24fa", text: "#f3f4f6" });
    expect(HOME_COLORS).toMatchObject({ bar: "#22383a", accent: "#7fb8a0", badge: "#d5e8df", badgeText: "#1d3133" });
    // DockColors is BarColors + accent only (no badge/memory keys).
    expect(Object.keys(DOCK_COLORS).sort()).toEqual(
      ["accent", "bar", "hover", "lines", "menus", "mutedText", "selected", "text", "warning"].sort(),
    );
  });
});

describe("system helpers", () => {
  const date = new Date(2026, 11, 25, 14, 5);
  test("shortTime/shortDate formats", () => {
    expect(shortTime(date)).toMatch(/^\d{1,2}:\d{2}\sPM$/);
    expect(shortDate(date)).toBe("Fri Dec 25");
  });

  test("batteryIcon buckets by 25, bolt while charging", () => {
    expect(batteryIcon(100, true)).toBe("battery.100.bolt");
    expect(batteryIcon(87, false)).toBe("battery.75");
    expect(batteryIcon(88, false)).toBe("battery.100");
    expect(batteryIcon(3, false)).toBe("battery.0");
  });

  test("speakerIcon thresholds", () => {
    expect(speakerIcon(50, true)).toBe("speaker.slash.fill");
    expect(speakerIcon(0, false)).toBe("speaker.slash.fill");
    expect(speakerIcon(10, false)).toBe("speaker.wave.1.fill");
    expect(speakerIcon(50, false)).toBe("speaker.wave.2.fill");
    expect(speakerIcon(90, false)).toBe("speaker.wave.3.fill");
  });

  test("setVolume clamps + toggleMute/openSettings shell out as upstream", () => {
    withSpawnCapture((calls) => {
      setVolume(150);
      setVolume(-5);
      setVolume(42.6);
      toggleMute();
      openSettings();
      openSettings("com.apple.wifi-settings-extension");
      expect(calls).toEqual([
        ["osascript", "-e", "set volume output volume 100"],
        ["osascript", "-e", "set volume output volume 0"],
        ["osascript", "-e", "set volume output volume 43"],
        ["osascript", "-e", "set volume output muted not (output muted of (get volume settings))"],
        ["open", "/System/Applications/System Settings.app"],
        ["open", "x-apple.systempreferences:com.apple.wifi-settings-extension"],
      ]);
    });
  });
});

describe("taskbar-apps mergeApps/openPath", () => {
  const running = [
    { pid: 1, name: "Safari", path: "/Applications/Safari.app", active: true, hidden: false, windows: [] },
    { pid: 2, name: "Terminal", path: "/System/Applications/Utilities/Terminal.app", active: false, hidden: false, windows: [] },
  ];

  test("pins first (matched by basename), leftover running appended unpinned", () => {
    const apps = mergeApps(["/Applications/Safari.app", "/Applications/Notes.app"], running);
    expect(apps).toEqual([
      { path: "/Applications/Safari.app", name: "Safari", pinned: true, running: running[0] },
      { path: "/Applications/Notes.app", name: "Notes", pinned: true, running: undefined },
      { path: "/System/Applications/Utilities/Terminal.app", name: "Terminal", pinned: false, running: running[1] },
    ]);
  });

  test("empty pins: all running, unpinned; running input not mutated", () => {
    const before = [...running];
    const apps = mergeApps([], running);
    expect(apps.map((a) => a.pinned)).toEqual([false, false]);
    expect(running).toEqual(before);
  });

  test("openPath spawns `open` with all paths", () => {
    withSpawnCapture((calls) => {
      openPath("/Applications/Safari.app", "/tmp/x");
      expect(calls).toEqual([["open", "/Applications/Safari.app", "/tmp/x"]]);
    });
  });
});

describe("windows.ts actions", () => {
  test("standalone transport-first functions send the upstream wire shape", () => {
    const t = new FakeTransport();
    controlWindow(t, 7, "focus");
    placeWindow(t, 7, [10, 20, 300, 400]);
    controlApp(t, 99, "quit");
    requestWindowAccess(t);
    expect(t.sent).toEqual([
      { type: "window", action: "focus", windowId: 7 },
      { type: "window", action: "place", windowId: 7, frame: [10, 20, 300, 400] },
      { type: "window", action: "quit", pid: 99 },
      { type: "window", action: "request-access" },
    ]);
  });

  test("createWindowActions binds one transport", () => {
    const t = new FakeTransport();
    const windows = createWindowActions(t);
    windows.controlWindow(1, "fullscreen");
    windows.controlApp(2, "force-quit");
    windows.requestWindowAccess();
    expect(t.sent).toEqual([
      { type: "window", action: "fullscreen", windowId: 1 },
      { type: "window", action: "force-quit", pid: 2 },
      { type: "window", action: "request-access" },
    ]);
  });
});

function makeMockConnector(id: string, state: WindowManagerState) {
  const listeners = new Set<(next: WindowManagerState) => void>();
  const spaceCalls: [number, number][] = [];
  const connector: WindowManagerConnector = {
    id,
    name: id,
    isAvailable: () => true,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    focusWorkspace: () => {},
    setSpace: (top, bottom) => {
      spaceCalls.push([top, bottom]);
    },
  };
  return { connector, spaceCalls };
}

describe("createReservedBottom", () => {
  test("subscribe applies setSpace(0, height), setHeight re-applies, cleanup clears", () => {
    const mock = makeMockConnector("mock-rb", {
      connected: true, workspaces: [], tabs: [], mode: null, fullscreen: false,
    });
    registerWindowManager(mock.connector);
    setWindowManager("mock-rb");

    const reserved = createReservedBottom(new FakeTransport(), 40);
    expect(reserved.height).toBe(40);
    expect(reserved.keepWindowsClear).toBe(false); // connected: wm reserves, surface does not
    expect(mock.spaceCalls).toEqual([]);

    const off = reserved.subscribe();
    expect(mock.spaceCalls).toEqual([[0, 40]]);
    const off2 = reserved.subscribe(); // refcounted: no second apply
    expect(mock.spaceCalls).toEqual([[0, 40]]);

    reserved.setHeight(56);
    expect(reserved.height).toBe(56);
    expect(mock.spaceCalls).toEqual([[0, 40], [0, 56]]);

    off();
    expect(mock.spaceCalls).toEqual([[0, 40], [0, 56]]); // second subscriber still holds
    off2();
    expect(mock.spaceCalls).toEqual([[0, 40], [0, 56], [0, 0]]);
    off2(); // idempotent
    expect(mock.spaceCalls).toHaveLength(3);
  });

  test("no connector: keepWindowsClear true, setSpace is a safe no-op", () => {
    setWindowManager("none");
    const reserved = createReservedBottom(undefined, 30);
    expect(reserved.keepWindowsClear).toBe(true);
    expect(reserved.connected).toBe(false);
    const off = reserved.subscribe();
    expect(() => reserved.setHeight(12)).not.toThrow();
    expect(reserved.height).toBe(12);
    off();
  });
});

describe("createTaskbarApps", () => {
  test("pins file + running apps merge; togglePin persists and re-reads", () => {
    const dir = mkdtempSync(join(tmpdir(), "qz-taskbar-"));
    tmpDirs.push(dir);
    const pinsFile = join(dir, "taskbar-pins.json");
    writeFileSync(pinsFile, JSON.stringify(["/Applications/Safari.app"]));

    const t = new FakeTransport();
    const taskbarApps = createTaskbarApps(t, { pinsFile, readDockApps: () => [] });
    const off = taskbarApps.subscribe();
    t.emit({
      type: "system", topic: "windows",
      data: { windows: { trusted: true, apps: [
        { pid: 1, name: "Safari", path: "/Applications/Safari.app", active: true, hidden: false, windows: [] },
        { pid: 2, name: "Mail", path: "/Applications/Mail.app", active: false, hidden: false, windows: [] },
      ] } },
    });

    expect(taskbarApps.trusted).toBe(true);
    expect(taskbarApps.apps.map((a: TaskbarApp) => [a.name, a.pinned])).toEqual([
      ["Safari", true],
      ["Mail", false],
    ]);

    taskbarApps.togglePin(taskbarApps.apps[1]!); // pin Mail
    expect(JSON.parse(readFileSync(pinsFile, "utf8"))).toEqual(["/Applications/Safari.app", "/Applications/Mail.app"]);
    expect(taskbarApps.apps.map((a: TaskbarApp) => a.pinned)).toEqual([true, true]);

    taskbarApps.togglePin(taskbarApps.apps[0]!); // unpin Safari
    expect(JSON.parse(readFileSync(pinsFile, "utf8"))).toEqual(["/Applications/Mail.app"]);
    off();
    expect(taskbarApps.subscribers).toBe(0);
  });

  test("absent pins file falls back to (injected) Dock apps", () => {
    const dir = mkdtempSync(join(tmpdir(), "qz-taskbar-"));
    tmpDirs.push(dir);
    const t = new FakeTransport();
    const taskbarApps = createTaskbarApps(t, {
      pinsFile: join(dir, "missing.json"),
      readDockApps: () => ["/System/Library/CoreServices/Finder.app"],
    });
    const off = taskbarApps.subscribe();
    expect(taskbarApps.pins).toEqual(["/System/Library/CoreServices/Finder.app"]);
    expect(taskbarApps.apps).toEqual([
      { path: "/System/Library/CoreServices/Finder.app", name: "Finder", pinned: true, running: undefined },
    ]);
    off();
  });
});

describe("ControlCenter standalone", () => {
  test("mounts as the control-center surface with upstream panel contents", async () => {
    const { default: ControlCenter } = await import("./ControlCenter.svelte");
    const messages: RuntimeMessage[] = [];
    const host = createHost({ send: (m) => messages.push(m) }, { id: "cc-test" });
    hosts.push(host);
    let closed = 0;
    host.mount(ControlCenter, {
      at: "bottom-right",
      marginY: 12,
      colors: FLOAT_COLORS,
      transport: new FakeTransport(),
      onClose: () => closed++,
    });

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["control-center"]);
    expect(surfaces[0]!.surface).toMatchObject({ anchor: "bottom-right", blur: "hud", background: FLOAT_COLORS.menus });
    const texts: string[] = [];
    const walk = (n: UINode | undefined): void => {
      if (!n) return;
      if (n.type === "text" && typeof n.text === "string") texts.push(n.text);
      for (const c of n.children ?? []) walk(c);
    };
    walk(surfaces[0]!.root);
    for (const expected of ["Wi-Fi", "Offline", "Sound", "Output", "CPU", "Memory", "Storage", "System Settings"]) {
      expect(texts).toContain(expected);
    }
    void closed;
  });
});
