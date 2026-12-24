/**
 * Run with:
 *   bun test --preload ./runtime/hooks/hooks-preload.ts runtime/hooks/serverWatch.test.ts
 * (the import below registers the same `.svelte.ts` runes loader, so plain
 * `bun test runtime/` runs this file too — same precedent as hooks.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import "./hooks-preload.ts";
import { createServerWatch, type ServerRunner } from "./serverWatch.svelte.ts";

// Fixture resembling the owner's machine: llama-server x2, a node vite dev
// server with a real project cwd, rapportd + ControlCenter (dual-stack,
// system), plus loopback rows exercising every health class.
const LISTENERS = [
  "p101", "cnode", "n127.0.0.1:5173", "n[::1]:5173",
  "p202", "cllama-server", "n*:8080",
  "p303", "cllama-server", "n*:8081",
  "p404", "crapportd", "n*:49152",
  "p505", "cControlCe", "n*:7000", "n[::]:7000",
  "p606", "cpython3", "n*:8888",
  "p707", "cnode", "n127.0.0.1:9999",
  "p808", "cnode", "n127.0.0.1:4040",
  "p909", "cnode", "n127.0.0.1:9090",
  "",
].join("\n");

const PS = [
  "    0   99.0  0.0   10:00:00 kernel_task",
  "  101   12.5  2.1   01:23:45 node",
  "  202   45.0  8.0   02:00:00 llama-server",
  "  303   30.0  8.0   02:00:00 llama-server",
  "  404    0.2  0.1   03:00:00 rapportd",
  "  505    1.0  0.3   03:00:00 ControlCe",
  "  606    0.0  0.5   04:00:00 python3",
  "  707    5.0  1.0   05:00:00 node",
  "  808    3.0  1.0   06:00:00 node",
  "  909    0.5  1.0   07:00:00 node",
  "  999   60.0  3.0   08:00:00 WindowServer",
  "",
].join("\n");

const CWDS = [
  "p101", "n/Users/amrit/fractaldesign/packages/fractalsvelte-ui",
  "p808", "n/Users/amrit/fractaldesign/packages/reelo",
  "p606", "n/Users/amrit",
  "",
].join("\n");

const ESTABLISHED = [
  "p101", "n127.0.0.1:5173->127.0.0.1:54321", "n192.168.1.9:5173->93.184.216.34:443",
  "p202", "n192.168.1.9:8080->10.0.0.2:443", "n192.168.1.9:8080->[::1]:443",
  "",
].join("\n");

const UPTIME = " 5:06  up 3 days,  2:14, 2 users, load averages: 1.23 4.56 7.89\n";

const THERM_CALM = [
  "Note: No thermal warning",
  "Note: No performance warning",
  "0 throttles, 0 cpu power balloons, performance coat 0",
  "",
].join("\n");

const THERM_WARN = [
  "Note: No thermal warning",
  "Thermal warning level: serious",
  "",
].join("\n");

function refusedError(): Error {
  const err = new Error("fetch failed");
  (err as { cause?: { code: string } }).cause = { code: "ECONNREFUSED" };
  return err;
}

function makeFetch(calls: string[]): typeof fetch {
  return (async (input: unknown, init?: { redirect?: string }) => {
    const url = String(input);
    calls.push(url);
    expect(init?.redirect).toBe("manual");
    const port = Number(url.match(/:(\d+)\//)?.[1]);
    if (port === 5173) return new Response("ok", { status: 200 });
    if (port === 4040) return new Response("nope", { status: 404 });
    if (port === 9090) throw refusedError();
    throw new Error("socket hang up");
  }) as typeof fetch;
}

interface FakeState {
  calls: string[][];
  fetchCalls: string[];
  failListeners: boolean;
  therm: string;
}

function makeFake(overrides: Partial<FakeState> = {}): { state: FakeState; run: ServerRunner } {
  const state: FakeState = {
    calls: [],
    fetchCalls: [],
    failListeners: false,
    therm: THERM_CALM,
    ...overrides,
  };
  const run: ServerRunner = async (argv) => {
    state.calls.push([...argv]);
    const sig = argv.join(" ");
    if (sig.includes("-sTCP:LISTEN")) {
      if (state.failListeners) throw new Error("lsof blew up");
      return LISTENERS;
    }
    if (argv[0] === "ps") return PS;
    if (sig.includes("-d") && sig.includes("cwd")) return CWDS;
    if (sig.includes("-sTCP:ESTABLISHED")) return ESTABLISHED;
    if (argv[0] === "uptime") return UPTIME;
    if (argv[0] === "pmset") return state.therm;
    throw new Error(`unexpected argv: ${sig}`);
  };
  return { state, run };
}

async function waitFor(cond: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 2));
  }
}

const byPid = (w: ReturnType<typeof createServerWatch>, pid: number) =>
  w.servers.find((s) => s.pid === pid)!;

describe("serverWatch", () => {
  test("grouping, cwd/project, yours split, health, hogs, system parse", async () => {
    const { state, run } = makeFake();
    const watch = createServerWatch({ intervalMs: 60000, run, fetchFn: makeFetch(state.fetchCalls) });
    const off = watch.subscribe();
    try {
      await waitFor(() => watch.updatedAt > 0);

      // argv shapes are the contract's exact command lines
      const sigs = state.calls.map((c) => c.join(" "));
      expect(sigs).toContain("lsof -nP -iTCP -sTCP:LISTEN -F pcn");
      expect(sigs).toContain("ps -Aceo pid=,pcpu=,pmem=,etime=,comm=");
      expect(sigs).toContain("lsof -nP -iTCP -sTCP:ESTABLISHED -F pn");
      expect(sigs).toContain("uptime");
      expect(sigs).toContain("pmset -g therm");
      const cwdCall = state.calls.find((c) => c.includes("cwd"))!;
      expect(cwdCall.slice(0, 6)).toEqual(["lsof", "-a", "-d", "cwd", "-F", "n"]);
      expect(cwdCall[7]).toBe("101,202,303,404,505,606,707,808,909");

      // IPv4+IPv6 same port merge into one row with distinct ports/binds
      const vite = byPid(watch, 101);
      expect(vite.ports).toEqual([5173]);
      expect(vite.binds).toEqual(["127.0.0.1", "::1"]);
      expect(vite.cwd).toBe("/Users/amrit/fractaldesign/packages/fractalsvelte-ui");
      expect(vite.project).toBe("fractalsvelte-ui");
      expect(vite.uptime).toBe("01:23:45");
      expect(vite.cpu).toBeCloseTo(12.5);
      expect(vite.mem).toBeCloseTo(2.1);
      expect(vite.health).toBe("http");
      expect(vite.httpStatus).toBe(200);
      expect(vite.externalConns).toBe(1); // loopback conn not counted
      expect(vite.yours).toBe(true);

      // dual-stack ControlCenter: same port merged, system (not yours)
      const cc = byPid(watch, 505);
      expect(cc.ports).toEqual([7000]);
      expect(cc.binds).toEqual(["*", "::"]);
      expect(cc.comm).toBe("ControlCe");
      expect(cc.yours).toBe(false);
      expect(byPid(watch, 404).yours).toBe(false); // rapportd

      // your two llama-servers are distinct rows, yours, wildcard = silent/neutral
      const llamas = watch.servers.filter((s) => s.comm === "llama-server");
      expect(llamas.map((s) => s.pid).sort((a, b) => a - b)).toEqual([202, 303]);
      expect(llamas.every((s) => s.yours && s.health === "silent" && s.httpStatus === undefined)).toBe(true);
      expect(byPid(watch, 202).externalConns).toBe(1);
      expect(byPid(watch, 606).project).toBe("amrit");

      // health classes: 404 still http; generic throw silent; ECONNREFUSED gone
      expect(byPid(watch, 808).health).toBe("http");
      expect(byPid(watch, 808).httpStatus).toBe(404);
      expect(byPid(watch, 707).health).toBe("silent");
      expect(byPid(watch, 909).health).toBe("gone");

      // wildcard ports are never probed
      expect(state.fetchCalls).not.toContain("http://127.0.0.1:8080/");
      expect(state.fetchCalls).not.toContain("http://127.0.0.1:7000/");

      // sort: yours first by cpu desc (llama 45, llama 30, node 12.5, …), then system
      expect(watch.servers.slice(0, 3).map((s) => s.pid)).toEqual([202, 303, 101]);
      expect(watch.servers.at(-1)!.pid).toBe(404); // rapportd cpu 0.2, last system row
      expect(watch.servers.slice(-2).every((s) => !s.yours)).toBe(true);

      // hogs: top 5 by cpu across all of ps, pid 0 excluded
      expect(watch.hogs.map((h) => h.pid)).toEqual([999, 202, 303, 101, 707]);
      expect(watch.hogs[0]).toEqual({ pid: 999, comm: "WindowServer", cpu: 60, mem: 3 });

      // system parse
      expect(watch.system).toEqual({
        load1: 1.23,
        load5: 4.56,
        load15: 7.89,
        uptime: "3 days, 2:14",
        thermalWarning: false,
      });
      expect(watch.error).toBeUndefined();
    } finally {
      off();
    }
  });

  test("thermalWarning flips only on a real warning line", async () => {
    const { state, run } = makeFake({ therm: THERM_WARN });
    const watch = createServerWatch({ intervalMs: 60000, run, fetchFn: makeFetch(state.fetchCalls) });
    const off = watch.subscribe();
    try {
      await waitFor(() => watch.updatedAt > 0);
      expect(watch.system.thermalWarning).toBe(true);
    } finally {
      off();
    }
  });

  test("subscribe starts polling (immediate + interval), cleanup stops it; refcounted", async () => {
    const { state, run } = makeFake();
    const watch = createServerWatch({ intervalMs: 5, run, fetchFn: makeFetch(state.fetchCalls) });
    const listenerCalls = () => state.calls.filter((c) => c.join(" ").includes("-sTCP:LISTEN")).length;
    expect(listenerCalls()).toBe(0);
    const off1 = watch.subscribe();
    const off2 = watch.subscribe();
    await waitFor(() => listenerCalls() >= 3); // immediate poll + interval ticks under both subs
    off1();
    const mid = listenerCalls();
    await waitFor(() => listenerCalls() > mid); // one sub left: interval still running
    off2();
    off2(); // idempotent
    await new Promise((r) => setTimeout(r, 15));
    const after = state.calls.length;
    await new Promise((r) => setTimeout(r, 25));
    expect(state.calls.length).toBe(after); // stopped at zero refs: no further polls
  });

  test("a failing poll sets error and keeps the last good snapshot", async () => {
    const { state, run } = makeFake();
    const watch = createServerWatch({ intervalMs: 5, run, fetchFn: makeFetch(state.fetchCalls) });
    const off = watch.subscribe();
    try {
      await waitFor(() => watch.updatedAt > 0);
      const good = watch.servers;
      const goodUpdatedAt = watch.updatedAt;
      state.failListeners = true;
      await waitFor(() => watch.error !== undefined);
      expect(watch.error).toContain("lsof blew up");
      expect(watch.servers).toBe(good); // last good snapshot untouched
      expect(watch.servers.map((s) => s.pid)).toContain(101);
      expect(watch.updatedAt).toBe(goodUpdatedAt);
      // and it recovers on the next good poll
      state.failListeners = false;
      await waitFor(() => watch.error === undefined && watch.updatedAt > goodUpdatedAt);
    } finally {
      off();
    }
  });

  // The no-Bun default-runner path (error state, empty snapshot, no
  // ReferenceError) cannot be exercised in-process: `globalThis.Bun` is
  // non-writable under bun, so it cannot be stubbed away. The guarded
  // `typeof spawn !== "function"` throw in serverWatch.svelte.ts is the
  // whole mechanism; the poll's error-keeps-last-snapshot path above is
  // what consumes it.
});
