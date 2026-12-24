/**
 * Deck (Task AJ): the server/activity tracker part mounted through the
 * real host pipeline with a hand-stubbed watch. The stub matches the
 * createServerWatch contract structurally (getters + subscribe() cleanup),
 * matching the ServerWatch type Deck's `watch` prop takes.
 *
 * Fixture mirrors the owner's real machine shape: llama-server, a vite
 * node server with a project cwd, python3 silent on loopback, a gone
 * row, a wildcard-bound yours row (health must read neutral), and the
 * rapportd / ControlCenter system daemons.
 *
 * Run: `bun test runtime/parts/deck.test.ts`
 * (`--preload ./runtime/hooks/hooks-preload.ts` also works.)
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts precedent)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index.ts";
import type { RuntimeMessage, UINode } from "../protocol.ts";

let Deck: any;
beforeEach(async () => {
  if (!Deck) {
    const mod: any = await import("./Deck.svelte");
    Deck = mod.default;
    expect(typeof Deck).toBe("function");
  }
});

const hosts: { unmount(): void }[] = [];
afterAll(() => {
  for (const h of hosts) h.unmount();
});

/** Hand stub for the createServerWatch return value. */
function fakeWatch(overrides: Record<string, any> = {}) {
  const data: any = {
    servers: [
      { pid: 111, command: "llama-server", comm: "llama-server", ports: [8080], binds: ["127.0.0.1:8080"], cwd: "/Users/amrit/llama.cpp", project: "llama.cpp", uptime: "2:14:03", cpu: 42.5, mem: 12.3, health: "http", httpStatus: 200, externalConns: 0, yours: true },
      { pid: 222, command: "node vite", comm: "node", ports: [5173], binds: ["127.0.0.1:5173"], cwd: "/Users/amrit/fractaldesign/packages/fractalsvelte-ui", project: "fractalsvelte-ui", uptime: "1:02:44", cpu: 3.2, mem: 1.1, health: "http", httpStatus: 404, externalConns: 0, yours: true },
      { pid: 333, command: "python3 -m http.server", comm: "python3", ports: [8888], binds: ["127.0.0.1:8888"], project: "notebooks", uptime: "9:41:00", cpu: 0.0, mem: 0.4, health: "silent", externalConns: 2, yours: true },
      { pid: 444, command: "node old-dev", comm: "node", ports: [9999], binds: ["127.0.0.1:9999"], project: "gone-proj", uptime: "3:00:00", cpu: 0.5, mem: 0.2, health: "gone", externalConns: 0, yours: true },
      { pid: 777, command: "Qoder Helper", comm: "Qoder", ports: [7001], binds: ["*:7001"], cpu: 0.8, mem: 0.9, health: "silent", externalConns: 0, yours: true },
      { pid: 555, command: "rapportd", comm: "rapportd", ports: [49152], binds: ["*:49152"], cpu: 0.1, mem: 0.1, health: "silent", externalConns: 0, yours: false },
      { pid: 666, command: "ControlCenter", comm: "ControlCenter", ports: [5000, 7000], binds: ["*:5000", "*:7000"], cpu: 0.2, mem: 0.3, health: "silent", externalConns: 0, yours: false },
    ],
    hogs: [
      { pid: 1, comm: "WindowServer", cpu: 88.0, mem: 2.0 },
      { pid: 111, comm: "llama-server", cpu: 42.5, mem: 12.3 },
      { pid: 2, comm: "kernel_task", cpu: 10.0, mem: 1.0 },
      { pid: 3, comm: "fourth-hog", cpu: 9.0, mem: 1.0 },
    ],
    system: { load1: 1.23, load5: 2.34, load15: 3.45, uptime: "up 3 days, 4:12", thermalWarning: true },
    updatedAt: new Date(2026, 11, 25, 5, 6, 7).getTime(),
    ...overrides,
  };
  let subscribeCalls = 0;
  let active = 0;
  return {
    get servers() { return data.servers; },
    get hogs() { return data.hogs; },
    get system() { return data.system; },
    get updatedAt() { return data.updatedAt; },
    get error() { return data.error; },
    get subscribeCalls() { return subscribeCalls; },
    get activeSubscribers() { return active; },
    subscribe() {
      subscribeCalls++;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}

function mountDeck(props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "deck-test" });
  hosts.push(host);
  host.mount(Deck, props);
  host.flush();
  return { host, tree: () => host.tree()! };
}

function findAll(node: UINode | undefined, pred: (n: UINode) => boolean): UINode[] {
  if (!node) return [];
  return [...(pred(node) ? [node] : []), ...(node.children ?? []).flatMap((c) => findAll(c, pred))];
}
const texts = (root: UINode) => findAll(root, (n) => n.type === "text").map((n) => n.text ?? "");
const textNodes = (root: UINode, s: string) =>
  findAll(root, (n) => n.type === "text" && (n.text ?? "").includes(s));
const buttons = (root: UINode, label?: string) =>
  findAll(root, (n) => n.type === "button" && (label === undefined || n.label === label));

/** Run `fn` with a capturing fake Bun.spawn (foundations.test.ts pattern). */
function withSpawnCapture(fn: (calls: { args: string[]; opts: any }[]) => void) {
  const original = Bun.spawn;
  const calls: { args: string[]; opts: any }[] = [];
  (Bun as any).spawn = (args: string[], opts?: any) => calls.push({ args: [...args], opts });
  try {
    fn(calls);
  } finally {
    (Bun as any).spawn = original;
  }
}

describe("Deck expanded", () => {
  test("header: summary dot, count, load; subscribe() wired via $effect", () => {
    const watch = fakeWatch();
    const { tree } = mountDeck({ watch });
    const all = texts(tree());
    expect(all.some((t) => t.includes("Deck — 7 listening"))).toBe(true);
    expect(all.some((t) => t.includes("load 1.23"))).toBe(true);
    expect(watch.subscribeCalls).toBeGreaterThan(0);
    expect(watch.activeSubscribers).toBe(1);
    // worst yours health is "gone" -> red summary dot first among circles
    const circles = findAll(tree(), (n) => n.type === "circle");
    expect(circles[0]!.fill).toBe("#f87171");
  });

  test("your servers: names, ports, project, uptime, cpu, ext badge, health colours", () => {
    const { tree } = mountDeck({ watch: fakeWatch() });
    const all = texts(tree());
    for (const s of ["llama-server", ":8080", "llama.cpp", "2:14:03", "42.5%",
                     "node", ":5173", "fractalsvelte-ui",
                     "python3", ":8888", "ext:2",
                     ":9999", "Qoder", ":7001"]) {
      expect(all.some((t) => t === s || t.includes(s)), s).toBe(true);
    }
    const fills = findAll(tree(), (n) => n.type === "circle").map((n) => n.fill);
    expect(fills).toContain("#34d399"); // http
    expect(fills).toContain("#f5c542"); // silent loopback (python3)
    expect(fills).toContain("#f87171"); // gone
    expect(fills).toContain("#8b8f99"); // wildcard bind -> neutral (Qoder)
    // ext badge in warning colour
    const ext = textNodes(tree(), "ext:2")[0]!;
    expect(ext.color).toBe("#f5c542");
    // cpu shown only when > 0.1 (python3 cpu 0.0 -> no row cpu text "0.0%")
    expect(all).not.toContain("0.0%");
  });

  test("system row muted + hogs top3 with bars + footer load/uptime/thermal/updated", () => {
    const { tree } = mountDeck({ watch: fakeWatch() });
    const all = texts(tree());
    const sys = all.find((t) => t.includes("rapportd"))!;
    expect(sys).toContain("ControlCenter");
    expect(sys).toContain(":49152");
    expect(sys).toContain(":5000");
    const sysNode = textNodes(tree(), "rapportd")[0]!;
    expect(sysNode.color).toBe("faint");

    expect(all).toContain("YOUR SERVERS");
    expect(all).toContain("SYSTEM");
    expect(all).toContain("HOGS");
    for (const h of ["WindowServer", "kernel_task"]) {
      expect(textNodes(tree(), h).length).toBeGreaterThan(0);
    }
    // only top 3 hogs render as hog rows (4th hog name still in your-servers? no: absent)
    expect(all.some((t) => t.includes("fourth-hog"))).toBe(false);
    // Kit bars: box track + fill... bar fill widths scale to max hog (88 -> full)
    const bars = findAll(tree(), (n) => n.type === "box" && n.width === 90 && n.height === 6 && n.clip === true);
    expect(bars.length).toBe(3);

    expect(all.some((t) => t.includes("load 1.23 / 2.34 / 3.45"))).toBe(true);
    expect(all.some((t) => t.includes("up 3 days, 4:12"))).toBe(true);
    const thermal = textNodes(tree(), "Thermal warning")[0]!;
    expect(thermal).toBeDefined();
    expect(thermal.color).toBe("#f5c542");
    expect(all.some((t) => /^updated 05:06:07$/.test(t))).toBe(true);
  });

  test("thermal line hidden when thermalWarning is false", () => {
    const watch = fakeWatch({ system: { load1: 0.5, load5: 0.4, load15: 0.3, uptime: "up 1 day", thermalWarning: false } });
    const { tree } = mountDeck({ watch });
    expect(texts(tree()).some((t) => t.includes("Thermal"))).toBe(false);
  });
});

describe("Deck collapsed", () => {
  test("strip only: count, worst hog + %, load — no sections", () => {
    const { tree } = mountDeck({ watch: fakeWatch(), expanded: false });
    const all = texts(tree());
    expect(all.some((t) => t === "7 listening" || t.includes("7 listening"))).toBe(true);
    expect(all.some((t) => t.includes("WindowServer 88.0%"))).toBe(true);
    expect(all.some((t) => t.includes("load 1.23"))).toBe(true);
    expect(all).not.toContain("YOUR SERVERS");
    expect(all.some((t) => t.includes("fractalsvelte-ui"))).toBe(false);
    expect(buttons(tree(), "Kill")).toHaveLength(0);
  });

  test("chevron toggles collapsed -> expanded", async () => {
    const { host, tree } = mountDeck({ watch: fakeWatch(), expanded: false });
    const icon = findAll(tree(), (n) => n.type === "icon" && n.name === "chevron.down")[0]!;
    expect(icon).toBeDefined();
    const toggle = buttons(tree()).find((b) => findAll(b, (c) => c.type === "icon").length > 0)!;
    expect(host.dispatch(toggle.onClick!)).toBe(true);
    host.flush();
    expect(texts(tree())).toContain("YOUR SERVERS");
    expect(findAll(tree(), (n) => n.type === "icon" && n.name === "chevron.up").length).toBe(1);
  });
});

describe("Deck row actions", () => {
  test("Open button only on http rows; clicking spawns open on first port", () => {
    const { host, tree } = mountDeck({ watch: fakeWatch() });
    const opens = buttons(tree(), "Open");
    expect(opens).toHaveLength(2); // llama-server + node vite only
    withSpawnCapture((calls) => {
      expect(host.dispatch(opens[0]!.onClick!)).toBe(true);
      host.flush();
      expect(calls.map((c) => c.args)).toEqual([["open", "http://127.0.0.1:8080/"]]);
    });
  });

  test("kill two-tap: first click arms (Sure?), no spawn; second spawns kill and disarms", () => {
    const { host, tree } = mountDeck({ watch: fakeWatch() });
    withSpawnCapture((calls) => {
      const kill = buttons(tree(), "Kill")[0]!;
      expect(host.dispatch(kill.onClick!)).toBe(true);
      host.flush();
      expect(calls).toEqual([]); // arm only — nothing spawned yet
      const armedBtn = buttons(tree(), "Sure?")[0]!;
      expect(armedBtn).toBeDefined();
      expect(armedBtn.tint).toBe("#f87171");

      expect(host.dispatch(armedBtn.onClick!)).toBe(true);
      host.flush();
      expect(calls.map((c) => c.args)).toEqual([["kill", "111"]]); // llama-server pid
      expect(buttons(tree(), "Sure?")).toHaveLength(0); // disarmed
      expect(buttons(tree(), "Kill").length).toBeGreaterThan(0);
    });
  });

  test("copy-port spawns pbcopy with the port on stdin", () => {
    const { host, tree } = mountDeck({ watch: fakeWatch() });
    withSpawnCapture((calls) => {
      const copy = buttons(tree(), "Copy")[0]!;
      expect(host.dispatch(copy.onClick!)).toBe(true);
      host.flush();
      expect(calls).toHaveLength(1);
      expect(calls[0]!.args).toEqual(["pbcopy"]);
      expect(calls[0]!.opts.stdin).toBeInstanceOf(Blob);
    });
  });
});
