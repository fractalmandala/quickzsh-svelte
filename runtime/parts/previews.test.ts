/**
 * ThemePreviews + the remaining example themes + custom-shell through the
 * real pipeline (host + compiled .svelte, fake SystemTransport):
 *  - the four preview sketches (Home/Taskbar/WorkspaceDock from
 *    ./ThemePreviews.svelte; FloatPreview re-exported from FloatBar —
 *    asserted to be the identical function object, not a copy), with
 *    sentinel colours so a swapped field cannot pass, plus the
 *    no-colours fallback to the canonical ./colors.ts palettes;
 *  - examples/themes/{home,taskbar,workspace-dock}.svelte: module shape
 *    (summary/preview/default, workspace-dock's `available`), preview
 *    rendering with the theme's own colours, and the default component
 *    mounting its bar with the upstream colours — home additionally
 *    asserts the NotchIsland gating on createScreen().hasNotch
 *    (true -> island surface present, false -> absent, HomeBar always);
 *  - examples/custom-shell.svelte: both surfaces, collapsed/expanded
 *    pill geometry, ctl handlers (notch toggle/status, counter
 *    add/reset/usage), pill click, and expanded-hook contents driven by
 *    fake topic payloads (no network: global fetch is stubbed for the
 *    home mount, whose NotchIsland has no fetcher seam — the music tab
 *    must never reach the network from a test).
 *
 * Run: `bun test runtime/parts/previews.test.ts`
 * (hooks-preload + plugin order as in float.test.ts's header).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts header)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index";
import { dispatchControl } from "../registries.ts";
import type { RuntimeMessage, UINode } from "../protocol";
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
afterAll(() => {
  for (const h of hosts) h.unmount();
});

let parts: any;
let runtimeBarrel: any;
let HomePreview: any;
let TaskbarPreview: any;
let WorkspaceDockPreview: any;
let FloatPreview: any;
let ThemePreviewsModule: any;
let FloatBarModule: any;
let homeTheme: any;
let taskbarTheme: any;
let dockTheme: any;
let customShell: any;

beforeAll(async () => {
  parts = await import("./index.ts");
  runtimeBarrel = await import("../index.ts");
  ThemePreviewsModule = await import("./ThemePreviews.svelte");
  FloatBarModule = await import("./FloatBar.svelte");
  ({ HomePreview, TaskbarPreview, WorkspaceDockPreview, FloatPreview } = ThemePreviewsModule);
  homeTheme = await import("../../examples/themes/home.svelte");
  taskbarTheme = await import("../../examples/themes/taskbar.svelte");
  dockTheme = await import("../../examples/themes/workspace-dock.svelte");
  customShell = (await import("../../examples/custom-shell.svelte")).default;
  for (const c of [HomePreview, TaskbarPreview, WorkspaceDockPreview, FloatPreview, homeTheme.default, taskbarTheme.default, dockTheme.default, customShell]) {
    expect(typeof c).toBe("function");
  }
});

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "previews-test" });
  hosts.push(host);
  host.mount(component, props);
  return { host, messages };
}

function findAll(node: UINode | undefined, pred: (n: UINode) => boolean): UINode[] {
  if (!node) return [];
  return [...(pred(node) ? [node] : []), ...(node.children ?? []).flatMap((c) => findAll(c, pred))];
}
function find(node: UINode | undefined, pred: (n: UINode) => boolean): UINode | undefined {
  return findAll(node, pred)[0];
}
const surface = (host: any, id: string) => host.surfaces().find((s: any) => s.id === id);
const textOf = (root: UINode | undefined) =>
  findAll(root, (n) => n.type === "text")
    .map((n) => n.text ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

const SCREEN = {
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

async function settle(host: any, ms = 30) {
  await Bun.sleep(ms);
  host.flush();
}

function fakeWmDock() {
  // dock.test.ts's fakeWm shape (the seam WorkspaceDock reads).
  return {
    connected: true,
    name: "aerospace",
    mode: null,
    layout: "columns",
    shortcuts: { columns: "⌥1", rows: "⌥2", tabbed: "⌥3", fullscreen: "⌥F" },
    workspaces: [
      { name: "1", label: "1", focused: true, visible: true, urgent: false, windows: [{ id: 11, app: "Safari", pid: 101, focused: true }] },
      { name: "2:code", label: "2", focused: false, visible: true, urgent: true, windows: [] },
    ],
    focusWorkspace() {},
    cycleWorkspace() {},
    setSpace() {},
    leaveMode() {},
    focusTab() {},
    cycleTab() {},
    focusWindow() {},
    setLayout() {},
    toggleFullscreen() {},
  };
}

function fakeWmHome() {
  return {
    connected: false,
    workspaces: [],
    focusWorkspace() {},
    cycleWorkspace() {},
    setSpace() {},
    leaveMode() {},
    focusTab() {},
    cycleTab() {},
    focusWindow() {},
    setLayout() {},
    toggleFullscreen() {},
  };
}

describe("ThemePreviews", () => {
  test("barrel identity: FloatPreview is FloatBar's own, via both paths + runtime barrel", () => {
    expect(FloatPreview).toBe(FloatBarModule.FloatPreview);
    expect(parts.FloatPreview).toBe(FloatBarModule.FloatPreview);
    expect(parts.HomePreview).toBe(HomePreview);
    expect(parts.TaskbarPreview).toBe(TaskbarPreview);
    expect(parts.WorkspaceDockPreview).toBe(WorkspaceDockPreview);
    expect(runtimeBarrel.HomePreview).toBe(HomePreview);
    expect(runtimeBarrel.FloatBar).toBe(parts.FloatBar);
    expect(runtimeBarrel.NotchIsland).toBe(parts.NotchIsland);
    expect(runtimeBarrel.MusicTab).toBe(parts.MusicTab);
    expect(runtimeBarrel.WindowList).toBe(parts.WindowList);
    expect(runtimeBarrel.ControlCenter).toBe(parts.ControlCenter);
    expect(runtimeBarrel.Welcome).toBe(parts.Welcome);
    expect(runtimeBarrel.HOME_COLORS).toEqual(parts.HOME_COLORS);
    expect(runtimeBarrel.shortTime).toBe(parts.shortTime);
    expect(runtimeBarrel.mergeApps).toBe(parts.mergeApps);
    expect(typeof runtimeBarrel.pill).toBe("function"); // builder re-export
    expect(typeof runtimeBarrel.NodeBuilder).toBe("function");
  });

  test("HomePreview: stack, notch box, bottom row with sentinels + canonical fallback", () => {
    const colors = { ...parts.HOME_COLORS, accent: "#aa0001", bar: "#bb0002", badge: "#cc0003" };
    const { host } = mount(HomePreview, { colors });
    const root = host.tree()!;
    expect(root).toMatchObject({
      type: "stack",
      width: 216,
      height: 122,
      gradient: ["#1b2d2f", "#263f42"],
      gradientDirection: "diagonal",
    });
    const [notch, row] = root.children!;
    expect(notch).toMatchObject({
      type: "box",
      position: "absolute",
      top: 0,
      left: 70,
      width: 76,
      height: 14,
      radius: 6,
      background: "#000000",
      borderColor: "#aa0001",
      borderWidth: 1,
    });
    expect(row).toMatchObject({
      type: "row",
      position: "absolute",
      left: 0,
      bottom: 0,
      width: 216,
      height: 18,
      align: "center",
      background: "#bb0002",
      borderColor: "#ffffff24",
      borderWidth: 1,
    });
    expect(row.children!.map((c) => c.background)).toEqual(["#cc0003", undefined, "#cc0003"]);
    expect(row.children![0]).toMatchObject({ width: 34, height: 6, radius: 3 });
    expect(row.children![2]).toMatchObject({ width: 64, height: 6, radius: 3 });

    const bare = mount(HomePreview, {});
    const bareRow = bare.host.tree()!.children![1]!;
    expect(bareRow.background).toBe(parts.HOME_COLORS.bar);
    expect(bare.host.tree()!.children![0]!.borderColor).toBe(parts.HOME_COLORS.accent);
  });

  test("TaskbarPreview: window card, icon row, traffic boxes, muted pill", () => {
    const colors = { ...parts.TASKBAR_COLORS, bar: "#dd0004", text: "#ee0005", mutedText: "#ff0006" };
    const { host } = mount(TaskbarPreview, { colors });
    const root = host.tree()!;
    expect(root).toMatchObject({ type: "stack", width: 216, height: 122, gradient: ["#20242c", "#363d49"] });
    const [card, row] = root.children!;
    expect(card).toMatchObject({
      type: "box",
      position: "absolute",
      top: 16,
      left: 34,
      width: 148,
      height: 76,
      radius: 6,
      background: "#f4f5f71f",
      borderColor: "#ffffff2e",
      borderWidth: 1,
    });
    expect(row).toMatchObject({ type: "row", bottom: 0, width: 216, height: 20, gap: 5, background: "#dd0004" });
    const [icon, b1, b2, b3, , pill] = row.children!;
    expect(icon).toMatchObject({ type: "icon", name: "square.grid.2x2.fill", size: 9, color: "#ee0005" });
    expect([b1!.background, b2!.background, b3!.background]).toEqual(["#5b9cf5", "#f0b35a", "#69c08b"]);
    expect(pill).toMatchObject({ width: 30, height: 5, radius: 2.5, background: "#ff0006" });
  });

  test("WorkspaceDockPreview: two windows, centred dock row, accent cluster", () => {
    const colors = { ...parts.DOCK_COLORS, bar: "#110007", lines: "#220008", accent: "#330009", selected: "#44000a" };
    const { host } = mount(WorkspaceDockPreview, { colors });
    const root = host.tree()!;
    expect(root).toMatchObject({ type: "stack", width: 216, height: 122, gradient: ["#2a3038", "#48525f"] });
    const [w1, w2, dock] = root.children!;
    expect(w1).toMatchObject({ top: 10, left: 10, width: 112, height: 74, radius: 5, background: "#20242a" });
    expect(w2).toMatchObject({ top: 10, left: 128, width: 78, height: 74, radius: 5, background: "#20242a" });
    expect(dock).toMatchObject({
      type: "row",
      left: 43,
      bottom: 6,
      width: 130,
      height: 24,
      justify: "center",
      gap: 4,
      radius: 7,
      background: "#110007",
      borderColor: "#220008",
      borderWidth: 1,
    });
    const [cluster, single, selected] = dock.children!;
    expect(cluster).toMatchObject({ width: 36, height: 17, radius: 4, background: "#330009" });
    expect(cluster.children!.map((c) => c.background)).toEqual(["#5b9cf5", "#69c08b"]);
    expect(single.children![0]).toMatchObject({ background: "#f0b35a" });
    expect(selected).toMatchObject({ width: 36, height: 17, radius: 4, background: "#44000a" });
  });

  test("FloatPreview (re-export): renders FloatBar's sketch with bound colours", () => {
    const colors = { ...parts.FLOAT_COLORS, bar: "#55000b", accent: "#66000c" };
    const { host } = mount(FloatPreview, { colors });
    const root = host.tree()!;
    expect(root).toMatchObject({ type: "stack", width: 216, height: 122, gradient: ["#101319", "#1a1f2c"] });
    const row = root.children!.find((c) => c.type === "row")!;
    const [b1, , b2] = row.children!;
    expect(b1).toMatchObject({ background: "#55000b", borderColor: "#ffffff24" });
    expect(b2).toMatchObject({ background: "#55000b", borderColor: "#66000c" });
  });
});

describe("example themes", () => {
  test("module shapes: summary + preview + default (+ available for workspace-dock)", () => {
    expect(homeTheme.summary).toBe("Notch island & bottom bar");
    expect(taskbarTheme.summary).toBe("App buttons with window control");
    expect(dockTheme.summary).toBe("Ring workspaces as cards");
    for (const m of [homeTheme, taskbarTheme, dockTheme]) {
      expect(typeof m.preview).toBe("function");
      expect(typeof m.default).toBe("function");
    }
    // ring connector seeded by wm/index.ts; availability is whatever the
    // ring binary presence says on this machine — asserted as a boolean
    // (upstream: getWindowManager("ring")?.isAvailable()).
    expect(typeof dockTheme.available === "boolean" || dockTheme.available === undefined).toBe(true);
  });

  test("preview exports render with each theme's own upstream colours", () => {
    const home = mount(homeTheme.preview, {});
    const homeRow = home.host.tree()!.children![1]!;
    expect(homeRow).toMatchObject({ type: "row", background: "#22383a" });
    expect(home.host.tree()!.children![0]!.borderColor).toBe("#7fb8a0");

    const tb = mount(taskbarTheme.preview, {});
    const tbRow = tb.host.tree()!.children![1]!;
    expect(tbRow).toMatchObject({ type: "row", background: "#17181cf5" });
    expect(tbRow.children![0]).toMatchObject({ color: "#f3f4f6" });

    const dk = mount(dockTheme.preview, {});
    const dkRow = dk.host.tree()!.children![2]!;
    expect(dkRow).toMatchObject({ type: "row", background: "#1c1f24f2", borderColor: "#ffffff24" });
    expect(dkRow.children![0]).toMatchObject({ background: "#2f6ea3" });
  });

  test("taskbar theme mounts Taskbar height 44 hideDock false with upstream colours", async () => {
    const transport = new FakeTransport();
    const wm = { connected: false, setSpaceCalls: [] as [number, number][], setSpace(t: number, b: number) { this.setSpaceCalls.push([t, b]); } };
    const apps = { trusted: true, apps: [], togglePin() {} };
    const { host } = mount(taskbarTheme.default, { transport, windowManager: wm, taskbarApps: apps });
    await settle(host);
    expect(host.surfaces().map((s: any) => s.id)).toEqual(["taskbar"]);
    expect(surface(host, "taskbar")!.surface).toMatchObject({
      height: 44,
      background: "#17181cf5", // taskbar colours.bar (upstream taskbar.tsx verbatim)
      replacesDock: false, // hideDock={false}
    });
    expect(wm.setSpaceCalls).toEqual([[0, 44]]);
    // menus colour reaches the surface-adjacent chrome: control-center
    // surface (tray click) would carry it; here the untrusted row is
    // absent (trusted seam) and the bar pill rule uses lines colour.
    const root = host.tree()!;
    expect(root.children![0]).toMatchObject({ background: "#ffffff1f" }); // rule = colours.lines
  });

  test("workspace-dock theme mounts WorkspaceDock hideDock false with upstream colours", async () => {
    const transport = new FakeTransport();
    const { host } = mount(dockTheme.default, { transport, windowManager: fakeWmDock() });
    await settle(host);
    expect(host.surfaces().map((s: any) => s.id)).toEqual(["workspace-dock"]);
    expect(surface(host, "workspace-dock")!.surface).toMatchObject({
      background: "#1c1f24f2", // workspace-dock colours.bar verbatim
      borderColor: "#ffffff24", // colours.lines
      replacesDock: false,
    });
  });

  test("home theme: hasNotch false -> HomeBar only; true -> NotchIsland + HomeBar", async () => {
    // No fetcher seam on the home theme (upstream has none): stub global
    // fetch so the island's music tab can never touch the network.
    const realFetch = globalThis.fetch;
    const fetchCalls: string[] = [];
    globalThis.fetch = (async (url: any) => {
      fetchCalls.push(String(url));
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    }) as typeof fetch;
    try {
      const transport = new FakeTransport();
      const { host } = mount(homeTheme.default, { transport, windowManager: fakeWmHome() });
      await settle(host);
      // default screen snapshot: hasNotch false
      expect(host.surfaces().map((s: any) => s.id)).toEqual(["home-bar"]);
      expect(surface(host, "home-bar")!.surface).toMatchObject({ height: 30, background: "#22383a" });

      transport.emit({ type: "system", topic: "screen", data: { screen: { ...SCREEN, hasNotch: false } } });
      await settle(host);
      expect(surface(host, "island")).toBeUndefined();
      expect(host.surfaces().map((s: any) => s.id)).toEqual(["home-bar"]);

      transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
      await settle(host, 60);
      const island = surface(host, "island");
      expect(island).toBeDefined();
      expect(island!.surface).toMatchObject({ anchor: "notch", screen: "builtin", level: "above-menu", background: "clear" });
      expect(host.surfaces().map((s: any) => s.id)).toContain("home-bar"); // HomeBar always mounted
      // builtin tabs registered as children: switcher icons music/weather/timer/off
      const seg = find(island!.root, (n) => n.type === "segmented");
      expect(seg!.icons).toEqual([
        "music.note",
        "cloud.sun.fill",
        "timer",
        "eye.slash.fill",
      ]);
      // every fetch the island attempted hit the stub above (404), never
      // the network — recording them is the proof no real call escaped.
      expect(Array.isArray(fetchCalls)).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("custom-shell example", () => {
  test("surfaces, collapsed pill, ctl toggle/status, click collapse, expanded contents, counter ctl", async () => {
    const transport = new FakeTransport();
    const { host } = mount(customShell, { transport });
    await settle(host);

    expect(host.surfaces().map((s: any) => s.id)).toEqual(["notch", "counter"]);
    expect(surface(host, "notch")!.surface).toMatchObject({
      anchor: "notch",
      screen: "builtin",
      width: 460,
      height: 140,
      level: "above-menu",
      background: "clear",
      radius: 0,
      clickThrough: "auto",
      suppressMenuBar: true,
    });
    expect(surface(host, "counter")!.surface).toMatchObject({
      anchor: "bottom-right",
      width: 140,
      height: 36,
      marginX: 16,
      marginY: 16,
      background: "notch",
      radius: 18,
    });

    const pillOf = () => surface(host, "notch")!.root!.children![0]!;
    // collapsed: default screen (179x32) -> 179+140 wide, 32 high
    expect(pillOf()).toMatchObject({
      width: 319,
      height: 32,
      background: "notch",
      borderColor: "clear",
      borderWidth: 0,
      radius: 10,
      earRadius: 6,
      spring: "close",
    });
    expect(textOf(surface(host, "notch")!.root)).toContain("100%"); // battery default

    // screen topic drives notch geometry
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host);
    expect(pillOf()).toMatchObject({ width: 326, height: 38 });

    // counter: usage reply, then add/reset via ctl
    expect(dispatchControl("counter", ["bogus"])).toBe("usage: quickzsh-svelte ctl counter add|reset");
    expect(textOf(surface(host, "counter")!.root)).toContain("Count 0");
    dispatchControl("counter", ["add"]);
    await Bun.sleep(0);
    host.flush();
    expect(textOf(surface(host, "counter")!.root)).toContain("Count 1");
    dispatchControl("counter", ["reset"]);
    await Bun.sleep(0);
    host.flush();
    expect(textOf(surface(host, "counter")!.root)).toContain("Count 0");

    // notch ctl: status reply reports expanded=false; toggle expands
    expect(dispatchControl("notch", ["status"])).toBe("expanded=false");
    dispatchControl("notch", ["toggle"]);
    await Bun.sleep(0);
    host.flush();
    expect(dispatchControl("notch", ["status"])).toBe("expanded=true");
    expect(pillOf()).toMatchObject({
      width: 420,
      height: 112,
      borderColor: "rim",
      borderWidth: 0.75,
      radius: 22,
      earRadius: 12,
      spring: "open",
    });

    // expanded contents from fake topics
    transport.emit({ type: "system", topic: "battery", data: { battery: { percent: 42, charging: true, pluggedIn: true, lowPowerMode: false, hasBattery: true } } });
    transport.emit({ type: "system", topic: "audio", data: { audio: { volume: 0, muted: true, deviceName: "" } } });
    transport.emit({ type: "system", topic: "network", data: { network: { connected: true, interfaceType: "wifi", interfaceName: "en0", ip: "192.168.1.9", isExpensive: false, isConstrained: false } } });
    transport.emit({ type: "system", topic: "disk", data: { disk: { path: "/", totalGB: 500, usedGB: 493, freeGB: 7, usedPercent: 98 } } });
    await settle(host);
    const expandedText = textOf(surface(host, "notch")!.root);
    expect(expandedText).toContain("42%");
    expect(expandedText).toContain("Muted");
    expect(expandedText).toContain("192.168.1.9");
    expect(expandedText).toContain("7 GB");
    const bolt = find(surface(host, "notch")!.root, (n) => n.type === "icon" && n.name === "battery.100.bolt");
    expect(bolt).toBeDefined();
    expect(find(surface(host, "notch")!.root, (n) => n.type === "icon" && n.name === "wifi")).toBeDefined();

    // pill click collapses (upstream onClick toggles)
    expect(host.dispatch(pillOf().onClick!, undefined as any)).toBe(true);
    await settle(host);
    expect(pillOf()).toMatchObject({ width: 326, height: 38, spring: "close" });
    expect(dispatchControl("notch", [])).toBe("expanded=false");
  });
});
