/**
 * FloatBar + float theme through the real pipeline: the compiled
 * `examples/themes/float.svelte` mounted on Task B's host with a fake
 * SystemTransport (the screen topic is driven by an injected `system`
 * message; battery is wired, the other Task C hooks are typed stubs whose
 * defaults upstream code renders) and a fake window-manager seam prop
 * (wm/ is unported in v1). Asserts the bar structure: surface spec, row
 * layout, module/icon/text contents, colours applied, workspace
 * click/scroll wiring, tray click opening the inlined ControlCenter, the
 * standalone FloatPreview tree, and a Partial<FloatColors> override.
 *
 * Run: `bun test runtime/parts/float.test.ts`
 *      (`--preload ./runtime/hooks/hooks-preload.ts` also works and is the
 *      form hooks.test.ts uses.) The hooks preload MUST register its
 *      `.svelte.ts` loader before Task B's plugin: plugin.ts's load_module
 *      reads `.code` off Bun.Transpiler.transformSync, which returns a
 *      string on this Bun, so compileModule receives raw TS and throws —
 *      the runner (runtime/runner.ts) registers the same correct loader
 *      for the same reason (Task E flagged this for Task H).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (see header)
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

let FloatTheme: any;
let FloatBar: any;
let FloatPreview: any;
let themeModule: any;
beforeAll(async () => {
  const theme = await import("../../examples/themes/float.svelte");
  FloatTheme = theme.default;
  themeModule = theme;
  const parts = await import("./index.ts");
  FloatBar = parts.FloatBar;
  FloatPreview = parts.FloatPreview;
  expect(typeof FloatTheme).toBe("function");
  expect(typeof FloatBar).toBe("function");
  expect(typeof FloatPreview).toBe("function");
});

function fakeWm() {
  const calls: { focus: string[]; cycle: number[] } = { focus: [], cycle: [] };
  return {
    calls,
    workspaces: [
      { name: "1", label: "1", focused: true, urgent: false },
      { name: "2", label: "2", focused: false, urgent: true },
    ],
    focusWorkspace(name: string) {
      calls.focus.push(name);
    },
    cycleWorkspace(deltaY: number) {
      calls.cycle.push(deltaY);
    },
  };
}

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "float-test" });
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

describe("float theme through the real pipeline", () => {
  test("theme module shape: summary + preview + default, float colours", () => {
    expect(themeModule.summary).toBe("Flush notch-side top bar");
    expect(typeof themeModule.preview).toBe("function");
    expect(typeof themeModule.default).toBe("function");
  });

  test("bar structure: surface spec, row, modules, icons/texts, colours", async () => {
    const transport = new FakeTransport();
    const wm = fakeWm();
    const { host, messages } = mount(FloatTheme, { transport, windowManager: wm });

    const commit = messages.find((m) => m.type === "commit");
    expect(commit?.type).toBe("commit");

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["float-bar"]);
    expect(surfaces[0]!.surface).toMatchObject({ y: 0, level: "above-menu", showInFullscreen: false });

    const root = host.tree()!;
    expect(root.type).toBe("stack");
    expect(root.height).toBe(32); // screen hook default menuBarHeight

    const row = root.children![0]!;
    expect(row).toMatchObject({ type: "row", height: 32, align: "center", gap: 6, paddingX: 8 });
    // app module, workspace row, spacer, stats module, tray module
    expect(row.children!.map((c) => c.type)).toEqual(["row", "row", "spacer", "row", "row"]);
    const [appModule, wsRow, , statsModule, tray] = row.children!;

    // App module: apple icon + front-app name (stub default "" -> "Desktop")
    expect(appModule).toMatchObject({
      height: 24,
      gap: 9,
      paddingX: 10,
      radius: 7,
      background: "#111318eb",
      borderColor: "#ffffff18",
      borderWidth: 1,
    });
    expect(appModule!.children![0]).toMatchObject({ type: "icon", name: "apple.logo", size: 12, color: "#f0f4f8" });
    expect(appModule!.children![1]).toMatchObject({
      type: "text",
      text: "Desktop",
      size: 12,
      weight: "semibold",
      color: "#f0f4f8",
      maxWidth: 160,
    });

    // Workspace row (fake wm): focused cell accent/badgeText, urgent unfocused warning
    expect(wsRow).toMatchObject({ background: "#111318eb", borderColor: "#ffffff18", borderWidth: 1, radius: 7 });
    expect(wsRow!.onScroll).toBeTypeOf("string");
    const [cell1, cell2] = wsRow!.children!;
    expect(cell1).toMatchObject({ type: "stack", width: 28, height: 18, radius: 5, background: "#89b4fa", spring: "snappy" });
    expect(cell1!.children![0]).toMatchObject({ type: "text", text: "1", color: "#0f1218", tabular: true });
    expect(cell2).toMatchObject({ type: "stack", width: 22, background: "clear" });
    expect(cell2!.children![0]).toMatchObject({ type: "text", text: "2", color: "#f38ba8" });

    // wm wiring: click focuses, scroll cycles
    expect(host.dispatch(cell2!.onClick!)).toBe(true);
    expect(host.dispatch(wsRow!.onScroll!, -120)).toBe(true);
    host.flush();
    expect(wm.calls.focus).toEqual(["2"]);
    expect(wm.calls.cycle).toEqual([-120]);

    // Stats module: sparkline paths + cpu/memory texts (stub defaults 0)
    const paths = findAll(statsModule, (n) => n.type === "path");
    expect(paths).toHaveLength(2);
    expect(paths[0]).toMatchObject({ fill: "#89b4fa2b", width: 44, height: 13 });
    expect(paths[1]).toMatchObject({ stroke: "#89b4fa", strokeWidth: 1.25, lineJoin: "round" });
    expect(paths[0]!.d).toMatch(/^M0\.0 .*V13H0Z$/);
    const statTexts = findAll(statsModule, (n) => n.type === "text");
    expect(statTexts[0]).toMatchObject({ text: "0%", color: "#89b4fa", tabular: true });
    expect(statTexts[1]).toMatchObject({ text: "0.0G", color: "#a6e3a1", tabular: true });

    // Tray module: wifi.slash (stub disconnected, warning), speaker.slash.fill,
    // battery row (wired default 100%), date, time, switch icon (accent)
    const icons = findAll(tray, (n) => n.type === "icon");
    expect(icons.map((i) => i.name)).toEqual(["wifi.slash", "speaker.slash.fill", "battery.100", "switch.2"]);
    expect(icons[0]).toMatchObject({ color: "#f38ba8" });
    expect(icons[2]).toMatchObject({ color: "#a6e3a1", width: 19 });
    expect(icons[3]).toMatchObject({ color: "#89b4fa" });
    const trayTexts = findAll(tray, (n) => n.type === "text").map((t) => t.text);
    expect(trayTexts[0]).toBe("100%");
    expect(trayTexts[1]).toMatch(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+$/); // shortDate, comma stripped
    expect(trayTexts[2]).toMatch(/^\d{1,2}:\d{2}\s[AP]M$/); // shortTime
    expect(tray).toMatchObject({ background: "#111318eb", borderColor: "#ffffff18" });
    expect(tray!.onClick).toBeTypeOf("string");

    // Task I wired hooks: final subscribe set reaches Swift (hub sends on topic-set change).
    expect(transport.sent).toContainEqual({ type: "subscribe", topics: ["audio", "battery", "disk", "frontApp", "network", "screen", "system"] });

    // Screen hook is live: an injected system message drives bar height.
    transport.emit({ type: "system", topic: "screen", data: { screen: screenPayload } });
    await Bun.sleep(0); // let the $effect re-render land, then flush
    host.flush();
    expect(host.tree()!.height).toBe(38);
    expect(host.tree()!.children![0]).toMatchObject({ height: 38 });

    // Tray click opens the inlined ControlCenter surface; second click closes.
    expect(host.dispatch(tray!.onClick!)).toBe(true);
    host.flush();
    expect(host.surfaces().map((s) => s.id)).toEqual(["float-bar", "control-center"]);
    const cc = host.surfaces()[1]!;
    expect(cc.surface).toMatchObject({ anchor: "top-right", blur: "hud", background: "#111318f4" });
    expect(find(cc.root, (n) => n.type === "text" && n.text === "Wi-Fi")).toBeDefined();
    expect(find(cc.root, (n) => n.type === "text" && n.text === "Output")).toBeDefined();
    expect(find(cc.root, (n) => n.type === "text" && n.text === "Storage")).toBeDefined();

    const trayNow = find(host.tree(), (n) => n.type === "row" && typeof n.onClick === "string" && n.children!.length >= 5);
    expect(host.dispatch(trayNow!.onClick!)).toBe(true);
    host.flush();
    expect(host.surfaces().map((s) => s.id)).toEqual(["float-bar"]);
  });

  test("no windowManager seam: workspace row omitted (upstream no-connector shape)", () => {
    const { host } = mount(FloatTheme, { transport: new FakeTransport() });
    const row = host.tree()!.children![0]!;
    expect(row.children!.map((c) => c.type)).toEqual(["row", "spacer", "row", "row"]);
  });

  test("system message for battery recolors a low battery", async () => {
    const transport = new FakeTransport();
    const { host } = mount(FloatTheme, { transport });
    transport.emit({
      type: "system",
      topic: "battery",
      data: { battery: { percent: 10, charging: false, pluggedIn: false, lowPowerMode: false, hasBattery: true } },
    });
    await Bun.sleep(0);
    host.flush();
    const tree = host.tree()!;
    const pct = find(tree, (n) => n.type === "text" && n.text === "10%")!;
    expect(pct.color).toBe("#f38ba8"); // warning
    const battIcon = find(tree, (n) => n.type === "icon" && n.name === "battery.0")!;
    expect(battIcon.color).toBe("#f38ba8");
  });

  test("FloatBar Partial<FloatColors> override merges over FLOAT_COLORS", () => {
    const { host } = mount(FloatBar, {
      transport: new FakeTransport(),
      colors: { accent: "#ff0000", bar: "#01020304" },
    });
    const tree = host.tree()!;
    const row = tree.children![0]!;
    expect(row.children![0]).toMatchObject({ background: "#01020304" }); // bar overridden
    const paths = findAll(tree, (n) => n.type === "path");
    expect(paths[1]!.stroke).toBe("#ff0000"); // accent overridden, sparkline follows
    const cpuText = find(tree, (n) => n.type === "text" && n.text === "0%")!;
    expect(cpuText.color).toBe("#ff0000");
  });

  test("FloatPreview standalone tree (component mount)", () => {
    const colors = {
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
    };
    const { host } = mount(FloatPreview, { colors });
    const tree = host.tree()!;
    expect(tree).toMatchObject({
      type: "stack",
      width: 216,
      height: 122,
      gradient: ["#101319", "#1a1f2c"],
      gradientDirection: "diagonal",
    });
    const [notch, previewRow] = tree.children!;
    expect(notch).toMatchObject({ type: "box", top: 0, left: 76, width: 64, height: 12, radius: 5, background: "#000000" });
    expect(previewRow).toMatchObject({ type: "row", top: 4, left: 6, width: 204, height: 12, align: "center" });
    const [b1, spacer, b2] = previewRow!.children!;
    expect(b1).toMatchObject({ type: "box", width: 54, height: 12, radius: 4, background: "#111318eb", borderColor: "#ffffff24", borderWidth: 1 });
    expect(spacer).toMatchObject({ type: "spacer" });
    expect(b2).toMatchObject({ type: "box", width: 68, height: 12, radius: 4, background: "#111318eb", borderColor: "#89b4fa", borderWidth: 1 });
  });

  test("theme preview snippet mounts to the same tree", () => {
    const { host } = mount(themeModule.preview, {});
    const tree = host.tree()!;
    expect(tree).toMatchObject({ type: "stack", width: 216, height: 122 });
    const previewRow = tree.children![1]!;
    expect(previewRow.children![2]).toMatchObject({ background: "#111318eb", borderColor: "#89b4fa" });
  });
});
