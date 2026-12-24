/**
 * Taskbar (+ TaskbarPopups) through the real pipeline (host + compiled
 * .svelte) with a fake SystemTransport, a fake `windowManager` seam prop
 * (FloatBar pattern: {connected, setSpace}) and a fake `taskbarApps` seam
 * ({trusted, apps, togglePin}). Asserts: bar/surface structure incl. the
 * reserved-bottom gate (reserveSpace = !connected) and its set/clear
 * (setSpace(0, height) on mount, setSpace(0, 0) on unmount), app buttons
 * (markers, tucked opacity, pins), the untrusted "Allow window control"
 * row, tray contents + ControlCenter popup, StartMenu popup, WindowList
 * popup (focus/minimize/place/close through the fake transport), AppMenu
 * popup (LAYOUTS picker two-row grid, quit, pin toggle, second-display
 * row gating), app-click semantics (inactive/minimized -> focus,
 * single active window -> minimize, multi-window -> WindowList), hover
 * open/close delays, narrow-screen button width, hideDock, and a
 * Partial<BarColors> override. Rows that upstream would `open` a path
 * (StartMenu entries, Mission Control strip, launching Mail) are never
 * dispatched: openPath is a real `open` spawn under Bun.
 *
 * Run: `bun test runtime/parts/taskbar.test.ts`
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

let Taskbar: any;
beforeAll(async () => {
  const parts = await import("./Taskbar.svelte");
  Taskbar = parts.default;
  expect(typeof Taskbar).toBe("function");
});

function win(id: number, title: string, over: Record<string, any> = {}) {
  return { id, title, focused: false, minimized: false, fullscreen: false, ...over };
}

function fakeApps(overrides: Record<string, any> = {}) {
  const calls: { toggle: string[] } = { toggle: [] };
  const apps = [
    {
      path: "/Applications/Safari.app", name: "Safari", pinned: true,
      running: {
        pid: 101, name: "Safari", path: "/Applications/Safari.app", active: true, hidden: false,
        windows: [win(11, "Apple", { focused: true }), win(12, "")],
      },
    },
    { path: "/Applications/Mail.app", name: "Mail", pinned: false, running: undefined },
    {
      path: "/Applications/Notes.app", name: "Notes", pinned: false,
      running: {
        pid: 103, name: "Notes", path: "/Applications/Notes.app", active: false, hidden: false,
        windows: [win(31, "Note", { minimized: true })],
      },
    },
    {
      path: "/Applications/Code.app", name: "Code", pinned: false,
      running: {
        pid: 104, name: "Code", path: "/Applications/Code.app", active: true, hidden: true,
        windows: [win(41, "main.ts", { focused: true })],
      },
    },
  ];
  return Object.assign(
    {
      calls,
      trusted: false,
      apps,
      togglePin(app: any) {
        calls.toggle.push(app.path);
      },
    },
    overrides,
  );
}

function fakeWm(overrides: Record<string, any> = {}) {
  const calls: [number, number][] = [];
  return Object.assign(
    {
      calls,
      connected: false,
      setSpace(top: number, bottom: number) {
        calls.push([top, bottom]);
      },
    },
    overrides,
  );
}

function mount(props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "taskbar-test" });
  hosts.push(host);
  host.mount(Taskbar, props);
  return { host, messages };
}

function setup(over: { apps?: Record<string, any>; wm?: Record<string, any>; props?: Record<string, any> } = {}) {
  const transport = new FakeTransport();
  const taskbarApps = fakeApps(over.apps ?? {});
  const wm = fakeWm(over.wm ?? {});
  const { host, messages } = mount({ transport, taskbarApps, windowManager: wm, ...(over.props ?? {}) });
  return { transport, taskbarApps, wm, host, messages };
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
function parentOf(root: UINode, pred: (n: UINode) => boolean): UINode | undefined {
  let found: UINode | undefined;
  const walk = (n: UINode, parent?: UINode) => {
    if (!found && pred(n)) found = parent;
    for (const c of n.children ?? []) walk(c, n);
  };
  walk(root);
  return found;
}
function surface(host: any, id: string) {
  return host.surfaces().find((s: any) => s.id === id);
}
function barRow(host: any): UINode {
  return host.tree()!.children![1]!;
}
function appButtons(host: any): UINode[] {
  return barRow(host).children!.filter((c) => c.type === "stack").slice(1);
}

describe("Taskbar through the real pipeline", () => {
  test("structure: surface + reserveSpace gate, start/spacer/apps, markers, untrusted row, tray, strip", async () => {
    const { transport, host, wm } = setup();

    // reserved-bottom set on mount (seam wm receives setSpace(0, height))
    expect(wm.calls).toEqual([[0, 44]]);

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["taskbar"]);
    expect(surfaces[0]!.surface).toMatchObject({
      anchor: "bottom-left",
      screen: "primary",
      marginX: 0,
      marginY: 0,
      width: "100%",
      height: 44,
      radius: 0,
      level: "floating",
      background: "#17181cf5", // TASKBAR_COLORS.bar
      rememberPosition: false,
      replacesDock: false,
      reserveSpace: true, // !connected (fake wm disconnected)
    });

    const root = host.tree()!;
    expect(root).toMatchObject({ type: "stack", height: 44, align: "stretch", justify: "start" });
    const [rule, row] = root.children!;
    expect(rule).toMatchObject({ type: "box", height: 1, background: "#ffffff1f" });
    expect(row).toMatchObject({ type: "row", height: 44, align: "center", paddingLeft: 6 });
    // start stack, spacer, 4 app stacks, spacer, allow row, tray row, MC strip
    expect(row.children!.map((c) => c.type)).toEqual(
      ["stack", "spacer", "stack", "stack", "stack", "stack", "spacer", "row", "row", "stack"],
    );
    const [startBtn, , safariBtn, mailBtn, notesBtn, codeBtn, , allowRow, trayRow, mcStrip] =
      row.children!;

    // Start button: 44-4 wide, grid icon in TASKBAR_COLORS.text
    expect(startBtn).toMatchObject({ width: 40, height: 36, radius: 8, background: "clear" });
    expect(startBtn!.children![0]).toMatchObject({ type: "icon", name: "square.grid.2x2.fill", size: 17, color: "#f3f4f6" });

    // Safari (active, 2 windows): marker 18px accent (appearance default), image full opacity
    expect(safariBtn).toMatchObject({ width: 46, height: 44 });
    const safariInner = safariBtn!.children![0]!;
    expect(safariInner).toMatchObject({ width: 42, height: 36, radius: 8, background: "#ffffff24" });
    expect(safariInner.children![0]).toMatchObject({ type: "image", src: "/Applications/Safari.app", width: 28, height: 28, opacity: 1 });
    expect(safariBtn!.children![1]).toMatchObject({
      type: "box", position: "absolute", x: 14, y: 40, width: 18, height: 3, radius: 1.5, background: "#007aff", spring: "snappy",
    });

    // Mail (not running): no marker, unselected inner
    expect(mailBtn!.children).toHaveLength(1);
    expect(mailBtn!.children![0]).toMatchObject({ background: "clear" });

    // Notes (inactive, 1 minimized window): tucked -> icon opacity .5, marker 5px #ffffff80
    expect(notesBtn!.children![0]!.children![0]).toMatchObject({ type: "image", opacity: 0.5 });
    expect(notesBtn!.children![1]).toMatchObject({ x: 20.5, width: 5, background: "#ffffff80" });

    // Code (hidden, active, 1 window): tucked -> .5, marker accent 18
    expect(codeBtn!.children![0]!.children![0]).toMatchObject({ type: "image", opacity: 0.5 });
    expect(codeBtn!.children![1]).toMatchObject({ x: 14, width: 18, background: "#007aff" });

    // Untrusted row (trusted=false): selected bg, accent icon, label; click -> request-access
    expect(allowRow).toMatchObject({ height: 28, gap: 6, paddingX: 10, radius: 8, background: "#ffffff24" });
    expect(allowRow!.children![0]).toMatchObject({ type: "icon", name: "macwindow.badge.plus", color: "#007aff" });
    expect(allowRow!.children![1]).toMatchObject({ type: "text", text: "Allow window control", size: 12 });
    expect(host.dispatch(allowRow!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "request-access" });

    // Tray: wifi.slash (warning, stub disconnected), speaker, battery 100%, time over date
    expect(trayRow).toMatchObject({ height: 36, gap: 11, paddingX: 10, radius: 8, background: "clear" });
    const trayIcons = findAll(trayRow, (n) => n.type === "icon");
    expect(trayIcons.map((i) => i.name)).toEqual(["wifi.slash", "speaker.slash.fill", "battery.100"]);
    expect(trayIcons[0]).toMatchObject({ color: "#ff8f7d", size: 13 });
    expect(trayIcons[2]).toMatchObject({ color: "#f3f4f6", width: 22 });
    const trayTexts = findAll(trayRow, (n) => n.type === "text");
    expect(trayTexts.map((t) => t.text)).toEqual([
      "100%",
      expect.stringMatching(/^\d{1,2}:\d{2}\s[AP]M$/),
      expect.stringMatching(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+$/),
    ]);
    const clockCol = trayRow!.children![3]!;
    expect(clockCol).toMatchObject({ type: "column", align: "end", gap: 1 });

    // Mission Control strip: 14 wide with 1px divider (never dispatched: openPath spawn)
    expect(mcStrip).toMatchObject({ width: 14, height: 44, type: "stack" });
    expect(mcStrip!.children![0]).toMatchObject({ type: "box", width: 1, height: 18, background: "#ffffff40" });

    // Tray click opens ControlCenter at bottom-right, marginY = height + 6
    expect(host.dispatch(trayRow!.onClick!)).toBe(true);
    host.flush();
    expect(host.surfaces().map((s: any) => s.id)).toEqual(["taskbar", "control-center"]);
    const cc = surface(host, "control-center")!;
    expect(cc.surface).toMatchObject({ anchor: "bottom-right", screen: "primary", marginY: 50, background: "#1d1f24fa" });
    expect(texts(cc.root)).toContain("Wi-Fi");

    // Appearance accent recolors marker + tray charging path is accent when charging
    transport.emit({ type: "system", topic: "appearance", data: { appearance: { dark: true, accentColor: "#ff0000" } } });
    await Bun.sleep(0);
    host.flush();
    expect(appButtons(host)[0]!.children![1]).toMatchObject({ background: "#ff0000" });
    // popup closes before low-battery check below reuses tray click semantics
    expect(host.dispatch(find(cc.root, (n) => n.type === "text" && n.text === "Wi-Fi") ? trayRow!.onClick! : trayRow!.onClick!)).toBe(true);
    host.flush();
    expect(surface(host, "control-center")).toBeUndefined();
  });

  test("reserved-bottom: connected gate flips reserveSpace; clear on unmount; trusted hides allow row", () => {
    const { host, wm } = setup({
      apps: { trusted: true },
      wm: { connected: true },
    });
    expect(host.surfaces()[0]!.surface).toMatchObject({ reserveSpace: false });
    expect(wm.calls).toEqual([[0, 44]]);
    // trusted -> no allow row: start, spacer, 4 apps, spacer, tray, strip
    expect(barRow(host).children!.map((c) => c.type)).toEqual(
      ["stack", "spacer", "stack", "stack", "stack", "stack", "spacer", "row", "stack"],
    );
    host.unmount();
    expect(wm.calls).toEqual([[0, 44], [0, 0]]);
  });

  test("app clicks: inactive/minimized -> focus, single active -> minimize, multi-window -> WindowList", () => {
    const { transport, host } = setup();
    const btns = appButtons(host); // safari, mail, notes, code, MC strip
    const notesBtn = btns[2];
    const codeBtn = btns[3];

    // Notes: running but not active, only window minimized -> focus 31, no popup
    expect(host.dispatch(notesBtn!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "focus", windowId: 31 });
    expect(host.surfaces().map((s: any) => s.id)).toEqual(["taskbar"]);

    // Code: active, single non-minimized window -> minimize 41
    expect(host.dispatch(codeBtn!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "minimize", windowId: 41 });

    // Safari: active, 2 windows -> WindowList popup (no window action)
    const before = transport.sent.length;
    expect(host.dispatch(appButtons(host)[0]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toHaveLength(before);
    const wl = surface(host, "taskbar-windows")!;
    expect(wl).toBeDefined();
    // centeredLeft(73, 300, 1470) clamps to min 8; marginY = height + 6
    expect(wl.surface).toMatchObject({ x: 8, marginY: 50, width: 300, background: "#1d1f24fa", radius: 12, level: "status" });
    expect(texts(wl.root)).toEqual(["Safari", "Apple", "Safari"]); // header + titles (empty title -> app name)
  });

  test("WindowList rows: click focuses+closes, buttons minimize/fill/close, right-click opens AppMenu", () => {
    const { transport, host } = setup();
    const openList = () => {
      expect(host.dispatch(appButtons(host)[0]!.onClick!)).toBe(true);
      host.flush();
    };
    const winRows = () =>
      findAll(surface(host, "taskbar-windows")!.root, (n) => n.type === "row" && n.height === 34);

    openList();
    let rows = winRows();
    expect(rows).toHaveLength(2);
    // focused row: hover bg, accent notch box; second row: clear notch
    expect(rows[0]).toMatchObject({ background: "#ffffff14", radius: 8 });
    expect(rows[0]!.children![0]).toMatchObject({ background: "#007aff", width: 3, height: 14 });
    expect(rows[1]!.children![0]).toMatchObject({ background: "clear" });
    // buttons on row 2: minus / square / xmark
    const btns = rows[1]!.children!.slice(2);
    expect(btns.map((b) => b.children![0]!.name)).toEqual(["minus", "square", "xmark"]);

    // row 2 minimize (not minimized) -> minimize 12, popup stays
    expect(host.dispatch(btns[0]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "minimize", windowId: 12 });
    expect(surface(host, "taskbar-windows")).toBeDefined();
    // square -> place FILL
    expect(host.dispatch(btns[1]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "place", windowId: 12, frame: [0, 0, 1, 1] });
    // xmark -> close 12
    expect(host.dispatch(btns[2]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "close", windowId: 12 });

    // row click: focus 11 + close popup
    rows = winRows();
    expect(host.dispatch(rows[0]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "focus", windowId: 11 });
    expect(surface(host, "taskbar-windows")).toBeUndefined();

    // right-click row 1 -> AppMenu replaces list
    openList();
    rows = winRows();
    expect(host.dispatch(rows[0]!.onRightClick!)).toBe(true);
    host.flush();
    expect(surface(host, "taskbar-windows")).toBeUndefined();
    const menu = surface(host, "taskbar-menu")!;
    expect(menu).toBeDefined();
    expect(menu.surface).toMatchObject({ x: 8, marginY: 50, width: 232 });
    expect(texts(menu.root)).toContain("Apple"); // menu window title
  });

  test("AppMenu: LAYOUTS two-row picker places frames, quit/pin dispatch, close; next-display row gated", () => {
    const { transport, taskbarApps, host } = setup();
    const openMenu = () => {
      expect(host.dispatch(appButtons(host)[0]!.onRightClick!)).toBe(true);
      host.flush();
    };
    const menuRowByLabel = (label: string) =>
      parentOf(surface(host, "taskbar-menu")!.root, (n) => n.type === "text" && n.text === label)!;

    openMenu();
    const menu = surface(host, "taskbar-menu")!;
    const labels = texts(menu.root);
    expect(labels).toContain("Full screen");
    expect(labels).not.toContain("Move to next display"); // single display (stub screen)
    expect(labels).toContain("Close window");
    expect(labels).toContain("Minimize all windows");
    expect(labels).toContain("Close all windows");
    expect(labels).toContain("Unpin from taskbar"); // Safari pinned
    expect(labels).toContain("Show in Finder");
    expect(labels).toContain("Hide");
    expect(labels).toContain("Quit");
    expect(labels).toContain("Force quit");

    // LAYOUTS: two rows of four 52x36 stacks; picking right-half places [0.5,0,0.5,1] on window 11 and closes
    const tiles = findAll(menu.root, (n) => n.type === "stack" && n.width === 52 && n.height === 36);
    expect(tiles.map((t) => t.children![0]!.name)).toEqual([
      "rectangle.fill", "rectangle.lefthalf.filled", "rectangle.righthalf.filled", "rectangle.center.inset.filled",
      "rectangle.inset.topleft.filled", "rectangle.inset.topright.filled", "rectangle.inset.bottomleft.filled", "rectangle.inset.bottomright.filled",
    ]);
    expect(host.dispatch(tiles[2]!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "place", windowId: 11, frame: [0.5, 0, 0.5, 1] });
    expect(surface(host, "taskbar-menu")).toBeUndefined();

    // Quit row -> controlApp quit pid 101, closes
    openMenu();
    expect(host.dispatch(menuRowByLabel("Quit")!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "quit", pid: 101 });
    expect(surface(host, "taskbar-menu")).toBeUndefined();

    // Pin row -> togglePin(app), closes
    openMenu();
    expect(host.dispatch(menuRowByLabel("Unpin from taskbar")!.onClick!)).toBe(true);
    host.flush();
    expect(taskbarApps.calls.toggle).toEqual(["/Applications/Safari.app"]);
    expect(surface(host, "taskbar-menu")).toBeUndefined();

    // Full screen row -> fullscreen on current window 11
    openMenu();
    expect(host.dispatch(menuRowByLabel("Full screen")!.onClick!)).toBe(true);
    host.flush();
    expect(transport.sent).toContainEqual({ type: "window", action: "fullscreen", windowId: 11 });
  });

  test("AppMenu for a non-running app: Open + Pin rows, no Quit; second display adds next-display row", async () => {
    const { transport, host } = setup();
    transport.emit({
      type: "system",
      topic: "screen",
      data: {
        screen: {
          width: 1470, height: 956, visibleWidth: 1470, visibleHeight: 924, scale: 2,
          hasNotch: false, notchWidth: 179, notchHeight: 32, notchCenterX: 735, menuBarHeight: 32,
          displays: [
            { id: 1, width: 1470, height: 956, x: 0, y: 0, scale: 2, isMain: true, isBuiltin: true, hasNotch: false, notchWidth: 179, notchHeight: 32, notchCenterX: 735, menuBarHeight: 32 },
            { id: 2, width: 1920, height: 1080, x: 1470, y: 0, scale: 1, isMain: false, isBuiltin: false, hasNotch: false, notchWidth: 0, notchHeight: 0, notchCenterX: 0, menuBarHeight: 32 },
          ],
        },
      },
    });
    await Bun.sleep(0);
    host.flush();

    // Safari menu now includes Move to next display
    expect(host.dispatch(appButtons(host)[0]!.onRightClick!)).toBe(true);
    host.flush();
    let menu = surface(host, "taskbar-menu")!;
    expect(texts(menu.root)).toContain("Move to next display");

    // Mail menu: not running -> header name, Open + Pin to taskbar, no LAYOUTS/Quit
    expect(host.dispatch(appButtons(host)[1]!.onRightClick!)).toBe(true);
    host.flush();
    menu = surface(host, "taskbar-menu")!;
    const labels = texts(menu.root);
    expect(labels).toContain("Mail");
    expect(labels).toContain("Open");
    expect(labels).toContain("Pin to taskbar");
    expect(labels).not.toContain("Quit");
    expect(findAll(menu.root, (n) => n.type === "stack" && n.width === 52)).toHaveLength(0);
    void transport;
  });

  test("StartMenu popup: rows, dividers, toggle close; hover opens WindowList after 350ms and closes after 250ms", async () => {
    const { host } = setup();
    const startBtn = barRow(host).children![0]!;

    expect(host.dispatch(startBtn.onClick!)).toBe(true);
    host.flush();
    const start = surface(host, "taskbar-start")!;
    expect(start).toBeDefined();
    expect(start.surface).toMatchObject({ x: 6, marginY: 50, width: 232, background: "#1d1f24fa" });
    expect(texts(start.root)).toEqual([
      "All apps", "Mission Control", "Home folder", "Downloads", "Trash",
      "System Settings", "Activity Monitor", "Sleep", "Log out…", "Restart…", "Shut down…",
    ]);
    // toggle closes
    expect(host.dispatch(startBtn.onClick!)).toBe(true);
    host.flush();
    expect(surface(host, "taskbar-start")).toBeUndefined();

    // hover: no popup yet -> scheduled 350ms open
    const safari = appButtons(host)[0]!;
    expect(host.dispatch(safari.onHoverStart!)).toBe(true);
    host.flush();
    expect(surface(host, "taskbar-windows")).toBeUndefined();
    await Bun.sleep(400);
    host.flush();
    expect(surface(host, "taskbar-windows")).toBeDefined();
    // hover end -> scheduled close after 250ms
    expect(host.dispatch(safari.onHoverEnd!)).toBe(true);
    await Bun.sleep(300);
    host.flush();
    expect(surface(host, "taskbar-windows")).toBeUndefined();
  });

  test("custom height + hideDock + Partial colours; narrow screen shrinks buttons", async () => {
    const { transport, host, wm } = setup({
      props: { height: 40, hideDock: true, colors: { bar: "#01020304", selected: "#aabbccdd" } },
    });
    expect(host.surfaces()[0]!.surface).toMatchObject({
      height: 40, level: "status", replacesDock: true, background: "#01020304",
    });
    expect(wm.calls).toEqual([[0, 40]]);
    // custom selected flows into the focused app inner stack + untrusted row
    expect(appButtons(host)[0]!.children![0]).toMatchObject({ background: "#aabbccdd" });
    // popup margin follows height: StartMenu marginY = 46
    expect(host.dispatch(barRow(host).children![0]!.onClick!)).toBe(true);
    host.flush();
    expect(surface(host, "taskbar-start")!.surface).toMatchObject({ marginY: 46 });

    // narrow primary (500px): floor((500-50-330)/4)=30 button width, icon min(28, 24)=24
    transport.emit({
      type: "system",
      topic: "screen",
      data: {
        screen: {
          width: 500, height: 900, visibleWidth: 500, visibleHeight: 868, scale: 2,
          hasNotch: false, notchWidth: 179, notchHeight: 32, notchCenterX: 250, menuBarHeight: 32,
          displays: [
            { id: 1, width: 500, height: 900, x: 0, y: 0, scale: 2, isMain: true, isBuiltin: true, hasNotch: false, notchWidth: 179, notchHeight: 32, notchCenterX: 250, menuBarHeight: 32 },
          ],
        },
      },
    });
    await Bun.sleep(0);
    host.flush();
    const btn = appButtons(host)[0]!;
    expect(btn).toMatchObject({ width: 30, height: 40 });
    expect(btn.children![0]!.children![0]).toMatchObject({ width: 24, height: 24 });
  });

  test("low battery recolours tray battery icon/percent to warning", async () => {
    const { transport, host } = setup();
    transport.emit({
      type: "system",
      topic: "battery",
      data: { battery: { percent: 10, charging: false, pluggedIn: false, lowPowerMode: false, hasBattery: true } },
    });
    await Bun.sleep(0);
    host.flush();
    const tray = barRow(host).children!.find((c) => c.type === "row" && c.height === 36)!;
    const battIcon = find(tray, (n) => n.type === "icon" && n.name === "battery.0")!;
    expect(battIcon).toBeDefined();
    expect(battIcon.color).toBe("#ff8f7d");
    expect(find(tray, (n) => n.type === "text" && n.text === "10%")!.color).toBe("#ff8f7d");
    void transport;
  });
});
