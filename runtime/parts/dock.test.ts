/**
 * WorkspaceDock through the real pipeline (host + compiled .svelte) with a
 * fake SystemTransport and a fake `windowManager` seam prop (the FloatBar
 * pattern). Asserts: dock surface spec, workspace cards (app-icon images
 * resolved through the windows topic, placeholder icon, `+N` overflow,
 * title derivation, urgent/focused colours, click/scroll wiring), the
 * Arrange menu (geometry from the primary display width, layout rows with
 * shortcuts + selection, Fill-the-screen row gated on its shortcut,
 * setLayout/toggleFullscreen closing the menu), the disconnected notice
 * after the 1500 ms CONNECT_MS grace, the no-connector-at-all notice (no
 * seam override, registry holds only an unavailable connector), the mode
 * notice, the no-name null render, `hideDock` (status level +
 * replacesDock), and a Partial<DockColors> override. The disconnected
 * notice's button is never
 * dispatched: upstream calls `openPath("-a", name)`, a real `open` spawn.
 *
 * Run: `bun test runtime/parts/dock.test.ts`
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts header)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index";
import type { RuntimeMessage, UINode } from "../protocol";
import type { SystemMessage, SystemTransport } from "../hooks/transport.ts";
import {
  EMPTY_WINDOW_MANAGER_STATE,
  listWindowManagers,
  registerWindowManager,
  setWindowManager,
  unregisterWindowManager,
  type WindowManagerConnector,
} from "../wm/index.ts";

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

let WorkspaceDock: any;
beforeAll(async () => {
  const parts = await import("./WorkspaceDock.svelte");
  WorkspaceDock = parts.default;
  expect(typeof WorkspaceDock).toBe("function");
});

function fakeWm(overrides: Record<string, any> = {}) {
  const calls: { focusWs: string[]; cycle: number[]; focusWin: number[]; layouts: string[]; fullscreen: number; leaveMode: number } = {
    focusWs: [],
    cycle: [],
    focusWin: [],
    layouts: [],
    fullscreen: 0,
    leaveMode: 0,
  };
  return Object.assign(
    {
      calls,
      connected: true,
      name: "aerospace",
      mode: null,
      layout: "columns",
      shortcuts: { columns: "⌥1", rows: "⌥2", tabbed: "⌥3", fullscreen: "⌥F" },
      workspaces: [
        {
          name: "1",
          label: "1",
          focused: true,
          visible: true,
          urgent: false,
          windows: [
            { id: 11, app: "Safari", pid: 101, focused: true },
            { id: 12, app: "Mail", pid: 102, focused: false },
            { id: 13, app: "Notes", pid: 103, focused: false },
            { id: 14, app: "Finder", pid: 104, focused: false },
          ],
        },
        { name: "2:code", label: "2", focused: false, visible: true, urgent: true, windows: [] },
      ],
      focusWorkspace(name: string) {
        calls.focusWs.push(name);
      },
      cycleWorkspace(deltaY: number) {
        calls.cycle.push(deltaY);
      },
      setSpace() {},
      leaveMode() {
        calls.leaveMode++;
      },
      focusTab() {},
      cycleTab() {},
      focusWindow(id: number) {
        calls.focusWin.push(id);
      },
      setLayout(layout: string) {
        calls.layouts.push(layout);
      },
      toggleFullscreen() {
        calls.fullscreen++;
      },
    },
    overrides,
  );
}

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "dock-test" });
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
function texts(node: UINode | undefined): string[] {
  return findAll(node, (n) => n.type === "text").map((t) => t.text ?? "");
}

describe("WorkspaceDock through the real pipeline", () => {
  test("dock structure: surface, cards, icons, titles, arrange + clock columns", async () => {
    const transport = new FakeTransport();
    const wm = fakeWm();
    const { host } = mount(WorkspaceDock, { transport, windowManager: wm });

    // windows topic: only Safari's pid resolves to an app path
    transport.emit({
      type: "system",
      topic: "windows",
      data: {
        windows: {
          trusted: true,
          apps: [
            { pid: 101, name: "Safari", path: "/Applications/Safari.app", active: true, hidden: false, windows: [] },
            { pid: 102, name: "Mail", path: "/Applications/Mail.app", active: false, hidden: false, windows: [] },
          ],
        },
      },
    });
    await Bun.sleep(0);
    host.flush();

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["workspace-dock"]);
    expect(surfaces[0]!.surface).toMatchObject({
      anchor: "bottom",
      screen: "primary",
      marginY: 8,
      height: 68,
      radius: 16,
      level: "floating",
      background: "#1c1f24f2",
      borderColor: "#ffffff24",
      borderWidth: 1,
      shadow: true,
      rememberPosition: false,
      replacesDock: false,
    });

    const root = host.tree()!;
    expect(root).toMatchObject({ type: "row", height: 68, align: "center", gap: 6, paddingX: 7 });
    const [card1, card2, arrangeBtn, clockCol] = root.children!;
    expect(root.children!.map((c) => c.type)).toEqual(["column", "column", "column", "column"]);

    // Card 1 (focused): accent bg; icons = 2 images + 1 placeholder (MAX_ICONS 3), "+1" overflow
    expect(card1).toMatchObject({ width: 92, height: 54, radius: 10, background: "#2f6ea3", spring: "snappy" });
    const iconRow1 = card1!.children![0]!;
    expect(iconRow1.children!.map((c) => c.type)).toEqual(["stack", "stack", "stack", "text"]);
    const [w1, w2] = iconRow1.children!;
    expect(w1).toMatchObject({ width: 24, height: 24, opacity: 1 });
    expect(w1!.children![0]).toMatchObject({ type: "image", src: "/Applications/Safari.app", width: 24, height: 24 });
    // unfocused window on the focused workspace is dimmed; card has no path for pid 102 -> image too (apps map has it)
    expect(w2).toMatchObject({ opacity: 0.6 });
    expect(w2!.children![0]).toMatchObject({ type: "image", src: "/Applications/Mail.app" });
    expect(iconRow1.children![2]!.children![0]).toMatchObject({ type: "icon", name: "macwindow", size: 16, color: "#eef0f3" });
    expect(iconRow1.children![3]).toMatchObject({ type: "text", text: "+1", size: 10.5, weight: "semibold" });
    // title: no ":name" -> first window's app
    expect(card1!.children![1]).toMatchObject({ type: "text", text: "1 Safari", size: 11.5, color: "#eef0f3", maxWidth: 82 });

    // Card 2 (urgent, empty): dashed placeholder, "2 code" title (name.split(":")[1]), warning text
    expect(card2).toMatchObject({ background: "clear" });
    expect(card2!.children![0]!.children![0]).toMatchObject({ type: "icon", name: "rectangle.dashed", size: 16, color: "#a4acb8" });
    expect(card2!.children![1]).toMatchObject({ type: "text", text: "2 code", color: "#ff8f7d" });

    // wiring: card click focuses workspace, window-stack click focuses window, row scroll cycles
    expect(host.dispatch(card2!.onClick!)).toBe(true);
    expect(host.dispatch(w2!.onClick!)).toBe(true);
    expect(host.dispatch(root.onScroll!, -90)).toBe(true);
    host.flush();
    expect(wm.calls.focusWs).toEqual(["2:code"]);
    expect(wm.calls.focusWin).toEqual([12]);
    expect(wm.calls.cycle).toEqual([-90]);

    // Arrange button + clock column
    expect(arrangeBtn).toMatchObject({ width: 76, height: 54, radius: 10, background: "#ffffff1f" });
    expect(find(arrangeBtn, (n) => n.type === "icon" && n.name === "rectangle.split.2x1")).toBeDefined();
    expect(texts(arrangeBtn)).toEqual(["Arrange"]);
    const clockTexts = texts(clockCol);
    expect(clockTexts[0]).toMatch(/^\d{1,2}:\d{2}\s[AP]M$/);
    expect(clockTexts[1]).toMatch(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+$/);
  });

  test("arrange menu: geometry, layout rows + selection, setLayout closes; fullscreen row", () => {
    const wm = fakeWm();
    const { host } = mount(WorkspaceDock, { transport: new FakeTransport(), windowManager: wm });

    const row = host.tree()!;
    const arrangeBtn = row.children![2]!;
    expect(host.dispatch(arrangeBtn!.onClick!)).toBe(true);
    host.flush();

    expect(host.surfaces().map((s) => s.id)).toEqual(["workspace-dock", "workspace-dock-arrange"]);
    const menu = host.surfaces()[1]!;
    // screen hook default width 1470, displays [] -> fallback; cards 2*(92+6)=196,
    // dockWidth = 14+196+152+6 = 368, arrangeCenter = (1470-368)/2 + 7 + 196 + 38 = 792, x = 792-118
    expect(menu.surface).toMatchObject({
      anchor: "bottom-left",
      screen: "primary",
      x: 674,
      marginY: 82,
      width: 236,
      level: "status",
      radius: 12,
      background: "#1c1f24fa",
      enter: "fade",
    });

    const menuRoot = menu.root!;
    expect(menuRoot).toMatchObject({ type: "column", width: 236, padding: 7, gap: 2 });
    expect(menuRoot.children!).toHaveLength(4); // 3 layouts + fullscreen
    const [r1, r2, r3, r4] = menuRoot.children!;
    // selected (columns): accent bg; shortcut text in text colour, others muted
    expect(r1).toMatchObject({ height: 32, radius: 7, background: "#2f6ea3", justify: "between" });
    expect(texts(r1)).toEqual(["Side by side", "⌥1"]);
    expect(find(r1, (n) => n.type === "text" && n.text === "⌥1")!.color).toBe("#eef0f3");
    expect(texts(r2)).toEqual(["Top and bottom", "⌥2"]);
    expect(find(r2, (n) => n.type === "text" && n.text === "⌥2")!.color).toBe("#a4acb8");
    expect(texts(r3)).toEqual(["Tabs", "⌥3"]);
    expect(texts(r4)).toEqual(["Fill the screen", "⌥F"]);

    expect(host.dispatch(r2!.onClick!)).toBe(true);
    host.flush();
    expect(wm.calls.layouts).toEqual(["rows"]);
    expect(host.surfaces().map((s) => s.id)).toEqual(["workspace-dock"]); // arrange() closed it

    // reopen and pick Fill the screen
    const btn2 = host.tree()!.children![2]!;
    expect(host.dispatch(btn2!.onClick!)).toBe(true);
    host.flush();
    const fillRow = host.surfaces()[1]!.root!.children![3]!;
    expect(host.dispatch(fillRow!.onClick!)).toBe(true);
    host.flush();
    expect(wm.calls.fullscreen).toBe(1);
    expect(host.surfaces().map((s) => s.id)).toEqual(["workspace-dock"]);
  });

  test("no fullscreen shortcut -> no Fill row; hideDock flips level + replacesDock", () => {
    const wm = fakeWm({ shortcuts: { columns: "⌥1" } });
    const { host } = mount(WorkspaceDock, { transport: new FakeTransport(), windowManager: wm, hideDock: true });
    expect(host.surfaces()[0]!.surface).toMatchObject({ level: "status", replacesDock: true });
    const btn = host.tree()!.children![2]!;
    expect(host.dispatch(btn!.onClick!)).toBe(true);
    host.flush();
    expect(host.surfaces()[1]!.root!.children!).toHaveLength(3);
  });

  test("disconnected: nothing until CONNECT_MS grace lapses, then the Open notice", async () => {
    const wm = fakeWm({ connected: false });
    const { host } = mount(WorkspaceDock, { transport: new FakeTransport(), windowManager: wm });
    // only the host's own root surface: the dock itself renders nothing yet
    expect(host.surfaces().map((s) => s.id)).toEqual(["dock-test"]);
    await Bun.sleep(1600);
    host.flush();
    expect(host.surfaces().map((s) => s.id)).toEqual(["workspace-dock"]);
    const root = host.tree()!;
    expect(root).toMatchObject({ height: 68, gap: 14, paddingLeft: 18, paddingRight: 14 });
    expect(texts(root)).toEqual(["aerospace isn't running", "Open aerospace"]);
    const btn = find(root, (n) => n.type === "stack" && n.children!.length === 1)!;
    expect(btn).toMatchObject({ height: 30, radius: 8, background: "#2f6ea3" });
    // NB: the button is not dispatched — upstream calls openPath("-a", name)
  });

  test("no connector at all (no wm seam): notice after grace, surface non-empty", async () => {
    // The real no-connector shape, made deterministic on any machine:
    // the registry holds a REGISTERED but UNAVAILABLE connector (as ring
    // is when its binary is absent), so createWindowManager's name stays
    // null. No `windowManager` seam override — the dock must resolve the
    // display name from the registry (listWindowManagers()[0] via the
    // explicit-id getWindowManager(id)) and show its disconnected notice
    // after CONNECT_MS, never an empty surface.
    const saved = [...listWindowManagers()];
    const unavailable: WindowManagerConnector = {
      id: "ring",
      name: "Ring",
      isAvailable: () => false,
      getState: () => EMPTY_WINDOW_MANAGER_STATE,
      subscribe: (listener) => {
        listener(EMPTY_WINDOW_MANAGER_STATE);
        return () => {};
      },
      focusWorkspace: () => {},
    };
    for (const connector of saved) unregisterWindowManager(connector.id);
    registerWindowManager(unavailable);
    try {
      const { host } = mount(WorkspaceDock, { transport: new FakeTransport() });
      // grace period: still nothing from the dock itself
      expect(host.surfaces().map((s) => s.id)).toEqual(["dock-test"]);
      await Bun.sleep(1600); // past CONNECT_MS (1500)
      host.flush();
      expect(host.surfaces().map((s) => s.id)).toEqual(["workspace-dock"]);
      const root = host.tree()!;
      expect(root).toBeDefined();
      expect(texts(root)).toEqual(["Ring isn't running", "Open Ring"]);
      const btn = find(root, (n) => n.type === "stack" && n.children!.length === 1)!;
      expect(btn).toMatchObject({ height: 30, radius: 8, background: "#2f6ea3" });
      // NB: the button is not dispatched — upstream calls openPath("-a", name)
    } finally {
      unregisterWindowManager(unavailable.id);
      for (const connector of saved) registerWindowManager(connector);
      setWindowManager(null);
    }
  });

  test("mode on: capitalised notice, Done leaves the mode", () => {
    const wm = fakeWm({ mode: "resize" });
    const { host } = mount(WorkspaceDock, { transport: new FakeTransport(), windowManager: wm });
    const root = host.tree()!;
    expect(texts(root)).toEqual(["Resize mode is on", "Done"]);
    const btn = find(root, (n) => n.type === "stack" && n.children!.length === 1)!;
    expect(host.dispatch(btn!.onClick!)).toBe(true);
    host.flush();
    expect(wm.calls.leaveMode).toBe(1);
  });

  test("no manager name -> renders nothing; Partial<DockColors> override merges", () => {
    const { host } = mount(WorkspaceDock, {
      transport: new FakeTransport(),
      windowManager: fakeWm({ name: null }),
    });
    expect(host.surfaces().map((s) => s.id)).toEqual(["dock-test"]);

    const { host: host2 } = mount(WorkspaceDock, {
      transport: new FakeTransport(),
      windowManager: fakeWm(),
      colors: { bar: "#01020304", accent: "#ff0000" },
    });
    expect(host2.surfaces()[0]!.surface).toMatchObject({ background: "#01020304" });
    const card1 = host2.tree()!.children![0]!;
    expect(card1).toMatchObject({ background: "#ff0000" }); // focused card follows accent
  });
});
