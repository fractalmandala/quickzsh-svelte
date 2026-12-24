/**
 * Window manager: registry + runes adapter + ring connector.
 * Ported from quickzsh-main/runtime/wm.test.ts (the reconciler-rendered
 * Shell/useWindowManager cases become createWindowManager /
 * createFullscreenSync cases against a fake transport; the ring i3-ipc
 * case is unchanged).
 *
 * Run: `bun test --preload ./runtime/hooks/hooks-preload.ts runtime/wm/wm.test.ts`
 * (the preload compiles `.svelte.ts` runes via the pinned vendored svelte.)
 */
import { afterEach, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts precedent)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeMessage } from "../protocol.ts";
import type { SystemMessage, SystemTransport } from "../hooks/transport.ts";
import {
  createRingConnector,
  EMPTY_WINDOW_MANAGER_STATE,
  getWindowManager,
  listWindowManagers,
  registerWindowManager,
  ringConnector,
  setWindowManager,
  unregisterWindowManager,
  type WindowManagerConnector,
  type WindowManagerState,
} from "./index.ts";
import { createFullscreenSync, createWindowManager } from "./windowManager.svelte.ts";

const MAGIC = Buffer.from("i3-ipc");
const RUN_COMMAND = 0;
const GET_WORKSPACES = 1;
const SUBSCRIBE = 2;
const GET_TREE = 4;
const GET_CONFIG = 9;
const GET_BINDING_STATE = 12;

function encodeFrame(type: number, payload: unknown): Buffer {
  const body = Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload), "utf8");
  const frame = Buffer.allocUnsafe(14 + body.length);
  MAGIC.copy(frame, 0);
  frame.writeUInt32LE(body.length, 6);
  frame.writeUInt32LE(type >>> 0, 10);
  body.copy(frame, 14);
  return frame;
}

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
}

function makeMockConnector(
  id: string,
  name: string,
  initial: WindowManagerState,
  available = true,
) {
  let state = initial;
  const listeners = new Set<(next: WindowManagerState) => void>();
  const focused: string[] = [];

  const connector: WindowManagerConnector = {
    id,
    name,
    isAvailable: () => available,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    focusWorkspace: (workspace) => {
      focused.push(workspace);
    },
  };

  return {
    connector,
    focused,
    listenerCount: () => listeners.size,
    push: (next: WindowManagerState) => {
      state = next;
      for (const listener of listeners) listener(state);
    },
  };
}

afterEach(() => {
  setWindowManager(null);
  for (const connector of [...listWindowManagers()]) {
    if (connector.id !== ringConnector.id) {
      unregisterWindowManager(connector.id);
    }
  }
});

describe("window manager connectors", () => {
  test("ships ring as a built-in connector and supports disabling via setWindowManager('none')", () => {
    expect(listWindowManagers().map((connector) => connector.id)).toContain("ring");
    expect(getWindowManager("ring")).toBe(ringConnector);

    setWindowManager("none");
    expect(getWindowManager()).toBeNull();
  });

  test("createWindowManager hot-swaps connectors with safe optional actions", () => {
    const transport = new FakeTransport();
    const wm = createWindowManager(transport);
    const off = wm.subscribe();
    expect(wm.id).toBeNull();
    expect(wm.connected).toBe(false);
    expect(wm.workspaces).toEqual([]);
    // No connector: every action is a safe no-op (upstream behaviour).
    expect(() => wm.focusWorkspace("1")).not.toThrow();
    expect(() => wm.cycleWorkspace(1)).not.toThrow();
    expect(() => wm.setSpace(0, 30)).not.toThrow();
    expect(() => wm.leaveMode()).not.toThrow();
    expect(() => wm.focusTab(1)).not.toThrow();
    expect(() => wm.cycleTab(1)).not.toThrow();
    expect(() => wm.focusWindow(1)).not.toThrow();
    expect(() => wm.setLayout("columns")).not.toThrow();
    expect(() => wm.toggleFullscreen()).not.toThrow();

    const custom = makeMockConnector("aerospace", "AeroSpace", {
      connected: true,
      workspaces: [
        { name: "1", label: "1", focused: true, visible: true, urgent: false },
        { name: "code", label: "code", focused: false, visible: false, urgent: false },
      ],
      tabs: [],
      mode: null,
      fullscreen: false,
    });
    registerWindowManager(custom.connector);
    setWindowManager("aerospace");
    expect(custom.listenerCount()).toBe(1);
    expect(wm.id).toBe("aerospace");
    expect(wm.name).toBe("AeroSpace");
    expect(wm.connected).toBe(true);
    expect(wm.workspaces.map((w) => w.label)).toEqual(["1", "code"]);
    expect(wm.snapshot.workspaces.map((w) => w.name)).toEqual(["1", "code"]);

    wm.focusWorkspace("code");
    expect(custom.focused).toEqual(["code"]);
    expect(() => wm.cycleWorkspace(1)).not.toThrow();
    expect(() => wm.setSpace(10, 20)).not.toThrow();
    expect(() => wm.leaveMode()).not.toThrow();

    custom.push({
      connected: true,
      workspaces: [{ name: "code", label: "code", focused: true, visible: true, urgent: false }],
      tabs: [],
      mode: "resize",
      fullscreen: false,
    });
    expect(wm.workspaces.map((w) => w.label)).toEqual(["code"]);
    expect(wm.mode).toBe("resize");

    // FloatBar seam shape, exercised exactly as FloatBar uses it.
    const seam = { workspaces: wm.workspaces, focusWorkspace: wm.focusWorkspace, cycleWorkspace: wm.cycleWorkspace };
    expect(seam.workspaces).toHaveLength(1);
    seam.cycleWorkspace(-1);
    seam.focusWorkspace("code");
    expect(custom.focused).toEqual(["code", "code"]);

    off();
    off(); // idempotent
    expect(wm.subscribers).toBe(0);
    expect(custom.listenerCount()).toBe(0);
  });

  test("explicit id pins a connector regardless of the preferred one", () => {
    const transport = new FakeTransport();
    const a = makeMockConnector("wm-a", "A", { ...EMPTY_WINDOW_MANAGER_STATE, connected: true });
    const b = makeMockConnector("wm-b", "B", { ...EMPTY_WINDOW_MANAGER_STATE, connected: false });
    registerWindowManager(a.connector);
    registerWindowManager(b.connector);
    setWindowManager("wm-a");

    const wmB = createWindowManager(transport, "wm-b");
    const off = wmB.subscribe();
    expect(wmB.id).toBe("wm-b");
    expect(wmB.connected).toBe(false);
    expect(b.listenerCount()).toBe(1);
    expect(a.listenerCount()).toBe(0);
    off();
    expect(b.listenerCount()).toBe(0);
  });
});

describe("createFullscreenSync (Shell seam)", () => {
  test("forwards fullscreen to the host deduped, with a single connector subscription", () => {
    const transport = new FakeTransport();
    const custom = makeMockConnector("aerospace", "AeroSpace", {
      ...EMPTY_WINDOW_MANAGER_STATE,
      connected: true,
    });
    registerWindowManager(custom.connector);
    setWindowManager("aerospace");

    // Shell renders both useWindowManager and useFullscreenSync upstream;
    // subscribeConnector shares one underlying connector subscription.
    const wm = createWindowManager(transport);
    const offWm = wm.subscribe();
    const fs = createFullscreenSync(transport);
    const offFs = fs.subscribe();
    expect(custom.listenerCount()).toBe(1);

    custom.push({ ...EMPTY_WINDOW_MANAGER_STATE, connected: true, fullscreen: true });
    expect(transport.sent.filter((m) => m.type === "fullscreen")).toEqual([
      { type: "fullscreen", fullscreen: true },
    ]);
    expect(fs.fullscreen).toBe(true);
    expect(wm.fullscreen).toBe(true);

    custom.push({ ...EMPTY_WINDOW_MANAGER_STATE, connected: true, fullscreen: true });
    expect(transport.sent.filter((m) => m.type === "fullscreen")).toHaveLength(1); // deduped

    offFs();
    expect(transport.sent.filter((m) => m.type === "fullscreen")).toEqual([
      { type: "fullscreen", fullscreen: true },
      { type: "fullscreen", fullscreen: false },
    ]);
    expect(custom.listenerCount()).toBe(1); // wm still subscribed

    offWm();
    expect(custom.listenerCount()).toBe(0);
  });

  test("no connector: sends nothing, cleanup sends nothing", () => {
    const transport = new FakeTransport();
    setWindowManager("none");
    const fs = createFullscreenSync(transport);
    const off = fs.subscribe();
    expect(fs.fullscreen).toBe(false);
    off();
    off();
    expect(fs.subscribers).toBe(0);
    expect(transport.sent).toEqual([]);
  });
});

describe("ring connector", () => {
  test("stays inert when binary is absent and speaks i3-ipc cleanly when available", async () => {
    const dir = mkdtempSync(join(tmpdir(), "quickzsh-svelte-wm-test-"));
    const missingBin = join(dir, "missing-ring");
    const fakeBin = join(dir, "ring");
    const socketPath = join(dir, "ring.sock");
    writeFileSync(fakeBin, "");

    const inert = createRingConnector({ binPath: missingBin });
    expect(inert.isAvailable()).toBe(false);
    const inertStates: WindowManagerState[] = [];
    const unsubInert = inert.subscribe((state) => inertStates.push(state));
    expect(inertStates).toEqual([EMPTY_WINDOW_MANAGER_STATE]);
    unsubInert();

    const commands: string[] = [];
    let serverBuffer = Buffer.alloc(0);
    const server = Bun.listen({
      unix: socketPath,
      socket: {
        data(socket, chunk) {
          serverBuffer = Buffer.concat([serverBuffer, Buffer.from(chunk)]);
          while (serverBuffer.length >= 14) {
            const len = serverBuffer.readUInt32LE(6);
            const type = serverBuffer.readUInt32LE(10);
            if (serverBuffer.length < 14 + len) break;
            const payload = serverBuffer.subarray(14, 14 + len).toString("utf8");
            serverBuffer = serverBuffer.subarray(14 + len);
            if (type === SUBSCRIBE) {
              socket.write(encodeFrame(SUBSCRIBE, { success: true }));
            } else if (type === GET_WORKSPACES) {
              socket.write(
                encodeFrame(GET_WORKSPACES, [
                  { name: "agent", num: 99, focused: false, visible: false, urgent: false },
                  { name: "2:web", num: 2, focused: true, visible: true, urgent: false },
                  { name: "1:code", num: 1, focused: false, visible: true, urgent: true },
                ]),
              );
            } else if (type === GET_BINDING_STATE) {
              socket.write(encodeFrame(GET_BINDING_STATE, { name: "resize" }));
            } else if (type === GET_CONFIG) {
              const config = [
                "set $mod Mod1",
                "bindsym $mod+w layout tabbed",
                "bindsym $mod+Shift+e layout toggle split",
                'mode "resize" {',
                "        bindsym f fullscreen toggle",
                "}",
              ].join("\n");
              socket.write(encodeFrame(GET_CONFIG, { config }));
            } else if (type === GET_TREE) {
              socket.write(
                encodeFrame(GET_TREE, {
                  type: "root",
                  nodes: [
                    {
                      type: "workspace",
                      name: "2:web",
                      layout: "tabbed",
                      focus: [12, 11],
                      nodes: [
                        { id: 11, type: "con", name: "Inbox", window: 1, pid: 501, window_properties: { class: "Mail" }, urgent: true },
                        { id: 12, type: "con", name: "Draft", window: 2, pid: 502, window_properties: { class: "Notes" }, focused: true, fullscreen_mode: 1 },
                      ],
                    },
                  ],
                }),
              );
            } else if (type === RUN_COMMAND) {
              commands.push(payload);
              if (payload.startsWith("reserve")) {
                socket.write(encodeFrame(RUN_COMMAND, [{ success: false, parse_error: true }]));
              }
            }
          }
        },
      },
    });

    try {
      let lookups = 0;
      const connector = createRingConnector({
        binPath: fakeBin,
        resolveSocketPath: async () => {
          lookups += 1;
          return socketPath;
        },
      });
      expect(connector.isAvailable()).toBe(true);
      connector.setSpace?.(0, 30);

      let latest = connector.getState();
      const unsub = connector.subscribe((state) => {
        latest = state;
      });

      const deadline = Date.now() + 1000;
      while (Date.now() < deadline && (!latest.connected || latest.workspaces.length < 3 || !latest.fullscreen)) {
        await Bun.sleep(10);
      }

      expect(latest.connected).toBe(true);
      expect(latest.workspaces.map((w) => [w.name, w.label, w.focused, w.urgent])).toEqual([
        ["1:code", "1", false, true],
        ["2:web", "2", true, false],
        ["agent", "A", false, false],
      ]);
      expect(latest.mode).toBe("resize");
      expect(latest.fullscreen).toBe(true);
      expect(latest.tabs).toEqual([
        { id: 11, title: "Inbox", app: "Mail", active: false, urgent: true },
        { id: 12, title: "Draft", app: "Notes", active: true, urgent: false },
      ]);

      expect(latest.workspaces.map((w) => w.windows)).toEqual([
        undefined,
        [
          { id: 11, app: "Mail", pid: 501, focused: false },
          { id: 12, app: "Notes", pid: 502, focused: true },
        ],
        undefined,
      ]);
      expect(latest.layout).toBe("tabbed");
      expect(latest.shortcuts).toEqual({ columns: "⌥ ⇧ E", rows: "⌥ ⇧ E", tabbed: "⌥ W" });

      connector.focusWorkspace('dev "1"');
      connector.setLayout?.("columns");
      connector.toggleFullscreen?.();
      connector.cycleWorkspace?.(-1);
      connector.cycleWorkspace?.(-1); // throttled (240 ms scroll guard): no second command
      connector.focusTab?.(11);
      connector.leaveMode?.();
      await Bun.sleep(20);

      const spaceCommands = commands.filter((command) => /^(reserve|gaps)/.test(command));
      expect(spaceCommands).toEqual(["reserve top 0 bottom 30", "gaps top all set 0; gaps bottom all set 30"]);
      expect(commands).toContain('workspace "dev \\"1\\""');
      expect(commands.filter((command) => command === "workspace next_on_output")).toHaveLength(1);
      expect(commands).toContain('mode "default"');
      expect(commands).toContain("[con_id=11] focus");
      expect(commands).toContain("layout splith");
      expect(commands).toContain("fullscreen toggle");

      server.stop(true);
      await Bun.sleep(900);
      expect(latest.connected).toBe(false);
      expect(lookups).toBe(1);

      unsub();
      await Bun.sleep(0);
      expect(connector.getState()).toEqual(EMPTY_WINDOW_MANAGER_STATE);
    } finally {
      server.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
