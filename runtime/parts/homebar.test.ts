/**
 * HomeBar through the real pipeline (host + compiled .svelte) with a fake
 * SystemTransport and a fake `windowManager` seam prop (the FloatBar
 * pattern; the created `createWindowManager(transport)` is only subscribed
 * when no override is given). Asserts: surface spec incl. the
 * reserved-bottom `reserveSpace` gate (upstream `keepWindowsClear` =
 * `!wm.connected`), workspace switcher (sliding pill position, urgent dot,
 * click/scroll wiring), front-app pill, mode badge, tray contents (cpu
 * warning row appears at >=85, low-battery recolour), tray click opening
 * ControlCenter at bottom-right, a custom height, and a
 * Partial<AccentColors> override. No live network/system calls: the
 * transport topics are the typed stubs' defaults unless a test injects a
 * payload.
 *
 * Run: `bun test runtime/parts/homebar.test.ts`
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts header)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index";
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

let HomeBar: any;
beforeAll(async () => {
  const parts = await import("./HomeBar.svelte");
  HomeBar = parts.default;
  expect(typeof HomeBar).toBe("function");
});

function fakeWm(overrides: Record<string, any> = {}) {
  const calls: { focus: string[]; cycle: number[] } = { focus: [], cycle: [] };
  return Object.assign(
    {
      calls,
      connected: false,
      name: "aerospace",
      mode: "resize",
      layout: undefined,
      shortcuts: undefined,
      workspaces: [
        { name: "1", label: "1", focused: false, visible: true, urgent: true },
        { name: "2", label: "2", focused: true, visible: true, urgent: false },
      ],
      focusWorkspace(name: string) {
        calls.focus.push(name);
      },
      cycleWorkspace(deltaY: number) {
        calls.cycle.push(deltaY);
      },
      setSpace() {},
      leaveMode() {},
      focusTab() {},
      cycleTab() {},
      focusWindow() {},
      setLayout() {},
      toggleFullscreen() {},
    },
    overrides,
  );
}

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "homebar-test" });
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

describe("HomeBar through the real pipeline", () => {
  test("structure: surface spec + reserveSpace gate, workspaces, pills, tray", () => {
    const wm = fakeWm();
    const { host } = mount(HomeBar, { transport: new FakeTransport(), windowManager: wm });

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["home-bar"]);
    // HOME_COLORS.bar; reserveSpace = keepWindowsClear = !connected (fake is disconnected)
    expect(surfaces[0]!.surface).toMatchObject({
      anchor: "bottom-left",
      screen: "all",
      marginX: 0,
      marginY: 0,
      width: "100%",
      height: 30,
      radius: 0,
      level: "floating",
      background: "#22383a",
      rememberPosition: false,
      reserveSpace: true,
    });

    const root = host.tree()!;
    expect(root.type).toBe("stack");
    expect(root).toMatchObject({ height: 30, align: "stretch", justify: "start" });
    const [rule, row] = root.children!;
    expect(rule).toMatchObject({ type: "box", height: 1, background: "#ffffff2b" });
    expect(row).toMatchObject({ type: "row", height: 30, align: "center", gap: 8, paddingLeft: 8, paddingRight: 6 });
    // workspace row, front-app pill, spacer, mode badge, tray
    expect(row.children!.map((c) => c.type)).toEqual(["row", "row", "spacer", "row", "row"]);
    const [wsRow, appPill, , modeBadge, tray] = row.children!;

    // Sliding selected pill under the focused workspace (index 1): x = 1*26+1
    const pill = wsRow!.children![0]!;
    expect(pill).toMatchObject({
      type: "box",
      position: "absolute",
      x: 27,
      y: 4,
      width: 24,
      height: 22,
      radius: 7,
      background: "#ffffff26",
      spring: "snappy",
    });
    const [ws1, ws2] = wsRow!.children!.slice(1);
    expect(ws1).toMatchObject({ width: 26, height: 30, opacity: 1 }); // urgent -> full opacity
    expect(ws1!.children![0]).toMatchObject({ type: "text", text: "1", color: "#ff9f8a", weight: "medium", tabular: true });
    // urgent dot
    expect(ws1!.children![1]).toMatchObject({ type: "box", position: "absolute", x: 18, y: 6, width: 5, height: 5, radius: 2.5, background: "#ff9f8a" });
    expect(ws2).toMatchObject({ width: 26, opacity: 1 });
    expect(ws2!.children![0]).toMatchObject({ type: "text", text: "2", color: "#f0f4f0", weight: "semibold" });
    expect(ws2!.children!).toHaveLength(1);

    expect(host.dispatch(ws2!.onClick!)).toBe(true);
    expect(host.dispatch(wsRow!.onScroll!, 120)).toBe(true);
    host.flush();
    expect(wm.calls.focus).toEqual(["2"]);
    expect(wm.calls.cycle).toEqual([120]);

    // Front-app pill: macwindow icon (accent) + stub default name "" -> "Desktop"
    expect(appPill).toMatchObject({ height: 22, gap: 6, paddingX: 9, radius: 6, background: "#ffffff17" });
    expect(appPill!.children![0]).toMatchObject({ type: "icon", name: "macwindow", size: 11.5, color: "#7fb8a0" });
    expect(appPill!.children![1]).toMatchObject({ type: "text", text: "Desktop", size: 12.5, weight: "semibold", maxWidth: 220 });

    // Mode badge
    expect(modeBadge).toMatchObject({ height: 20, gap: 5, paddingX: 8, radius: 6, background: "#d5e8df" });
    expect(modeBadge!.children![0]).toMatchObject({ type: "icon", name: "keyboard", color: "#1d3133" });
    expect(modeBadge!.children![1]).toMatchObject({ type: "text", text: "resize", color: "#1d3133" });

    // Tray: cpu row omitted (stub cpu 0 < 85); wifi.slash warning, speaker, battery, date, time
    const icons = findAll(tray, (n) => n.type === "icon");
    expect(icons.map((i) => i.name)).toEqual(["wifi.slash", "speaker.slash.fill", "battery.100", "switch.2"]);
    expect(icons[0]).toMatchObject({ color: "#ff9f8a" });
    expect(icons[2]).toMatchObject({ color: "#f0f4f0", width: 22 });
    const trayTexts = findAll(tray, (n) => n.type === "text").map((t) => t.text);
    expect(trayTexts[0]).toBe("100%");
    expect(trayTexts[1]).toMatch(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+$/);
    expect(trayTexts[2]).toMatch(/^\d{1,2}:\d{2}\s[AP]M$/);
    expect(tray).toMatchObject({ height: 24, radius: 7, gap: 11, background: "clear", spring: "snappy" });

    // Tray click opens ControlCenter at bottom-right, marginY = height + 8
    expect(host.dispatch(tray!.onClick!)).toBe(true);
    host.flush();
    expect(host.surfaces().map((s) => s.id)).toEqual(["home-bar", "control-center"]);
    const cc = host.surfaces()[1]!;
    expect(cc.surface).toMatchObject({ anchor: "bottom-right", marginY: 38, background: "#1b2d2ff2" });
    expect(find(cc.root, (n) => n.type === "text" && n.text === "Wi-Fi")).toBeDefined();
  });

  test("reserveSpace gate flips with a connected manager; no mode -> no badge", () => {
    const wm = fakeWm({ connected: true, mode: null });
    const { host } = mount(HomeBar, { transport: new FakeTransport(), windowManager: wm });
    expect(host.surfaces()[0]!.surface).toMatchObject({ reserveSpace: false });
    const row = host.tree()!.children![1]!;
    expect(row.children!.map((c) => c.type)).toEqual(["row", "row", "spacer", "row"]);
  });

  test("no windowManager seam + no connector: workspace row and badge omitted", () => {
    const { host } = mount(HomeBar, { transport: new FakeTransport() });
    const row = host.tree()!.children![1]!;
    expect(row.children!.map((c) => c.type)).toEqual(["row", "spacer", "row"]);
  });

  test("custom height drives surface + ControlCenter margin; Partial colours merge", () => {
    const { host } = mount(HomeBar, {
      transport: new FakeTransport(),
      windowManager: fakeWm(),
      height: 40,
      colors: { bar: "#01020304", accent: "#ff0000" },
    });
    expect(host.surfaces()[0]!.surface).toMatchObject({ height: 40, background: "#01020304" });
    const tree = host.tree()!;
    const appPill = tree.children![1]!.children![1]!;
    expect(appPill.children![0]).toMatchObject({ color: "#ff0000" }); // macwindow icon follows accent
  });

  test("injected system stats >=85 show the cpu warning row; low battery recolours", async () => {
    const transport = new FakeTransport();
    const { host } = mount(HomeBar, { transport, windowManager: fakeWm() });
    transport.emit({
      type: "system",
      topic: "system",
      data: { system: { cpu: 91.4, memoryUsedGB: 8, memoryTotalGB: 16, memoryPercent: 50 } },
    });
    transport.emit({
      type: "system",
      topic: "battery",
      data: { battery: { percent: 10, charging: false, pluggedIn: false, lowPowerMode: false, hasBattery: true } },
    });
    await Bun.sleep(0);
    host.flush();
    const tree = host.tree()!;
    const cpuPct = find(tree, (n) => n.type === "text" && n.text === "91%")!;
    expect(cpuPct).toBeDefined();
    expect(cpuPct.color).toBe("#ff9f8a");
    expect(find(tree, (n) => n.type === "icon" && n.name === "cpu")!.color).toBe("#ff9f8a");
    const battIcon = find(tree, (n) => n.type === "icon" && n.name === "battery.0")!;
    expect(battIcon.color).toBe("#ff9f8a");
    expect(find(tree, (n) => n.type === "text" && n.text === "10%")!.color).toBe("#ff9f8a");
  });
});
