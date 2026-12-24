/**
 * ServerWatch hook — "Deck" data source.
 *
 * Periodically snapshots listening TCP servers on this machine and reports
 * them grouped by pid, with process/cwd/system context and a loopback
 * health probe. Purely local: no Swift host topics are involved.
 *
 *   const watch = createServerWatch();            // or { intervalMs, run, fetchFn }
 *   $effect(() => watch.subscribe());             // subscribe() returns cleanup
 *
 * `subscribe()` is ref-counted like `./clock.svelte.ts`: the first
 * subscriber starts an immediate poll plus a `setInterval` (default 3000ms,
 * resolved at subscribe time so a getter re-subscribes); the last cleanup
 * stops it. Overlapping polls are skipped while one is in flight.
 *
 * Poll steps (all through the injectable `ServerRunner`, argv arrays):
 *   1. listeners   `lsof -nP -iTCP -sTCP:LISTEN -F pcn` — grouped by pid,
 *      IPv4/IPv6 rows for the same port merge (distinct ports + binds kept).
 *   2. processes   `ps -Aceo pid=,pcpu=,pmem=,etime=,comm=` — cpu/mem/etime
 *      per pid; hogs = top 5 by cpu, pid 0 excluded.
 *   3. cwd         `lsof -a -d cwd -F n -p <listener pids>` (capped list) —
 *      `project` is the basename of the cwd; failures tolerated.
 *   4. external    `lsof -nP -iTCP -sTCP:ESTABLISHED -F pn` — per-pid count
 *      of established connections whose remote address is not loopback.
 *   5. probe       loopback-bound rows only: `fetchFn(http://127.0.0.1:<port>/,
 *      { redirect: "manual", signal: AbortSignal.timeout(probeTimeoutMs) })`.
 *      Any response (any status) = health "http" + httpStatus. A throw is
 *      "silent", except a detectable ECONNREFUSED (error/cause `code`, or the
 *      message naming it) = "gone". Wildcard binds (`*:port`) are never
 *      probed: health stays "silent" and the UI treats `*` health as neutral.
 *   6. system      `uptime` (load averages + uptime span) and `pmset -g therm`
 *      (`thermalWarning` iff any line says "warning" other than the
 *      "No thermal warning" / "No performance warning" / "No CPU power" lines).
 *
 * Failure policy: if a critical source (listeners/ps — or the runner itself,
 * incl. no Bun spawn outside Bun) throws, `error` is set and the last good
 * snapshot is kept untouched. Auxiliary sources (cwd, established, uptime,
 * pmset) fail soft to empty/default values for that poll.
 *
 * `yours` split: `comm` (lowercased) not in {@link SYSTEM_COMMS} — the macOS
 * system daemons that hold listeners on a real machine (rapportd,
 * ControlCenter AirPlay, sharingd, …). Servers sort yours-first by cpu desc,
 * then system by cpu desc.
 */

/** Health of a loopback HTTP probe. Wildcard binds are never probed ("silent" = neutral). */
export type Health = "http" | "silent" | "gone";

export interface ServerRow {
  pid: number;
  command: string;
  comm: string;
  ports: number[];
  binds: string[];
  cwd?: string;
  project?: string;
  uptime?: string;
  cpu: number;
  mem: number;
  health: Health;
  httpStatus?: number;
  externalConns: number;
  yours: boolean;
}

export interface HogRow {
  pid: number;
  comm: string;
  cpu: number;
  mem: number;
}

export interface SystemInfo {
  load1: number;
  load5: number;
  load15: number;
  uptime: string;
  thermalWarning: boolean;
}

export interface ServerWatchState {
  servers: ServerRow[];
  hogs: HogRow[];
  system: SystemInfo;
  updatedAt: number;
  error?: string;
}

/** Runs a command by argv and resolves with its stdout. */
export type ServerRunner = (argv: string[]) => Promise<string>;

export interface ServerWatchOptions {
  /** Poll interval in ms, or a getter resolved at `subscribe()` time. Default 3000. */
  intervalMs?: number | (() => number);
  /** Command runner; defaults to the guarded `Bun.spawn` runner below. */
  run?: ServerRunner;
  /** Fetch used for loopback probes; defaults to `globalThis.fetch`. */
  fetchFn?: typeof fetch;
  /** Probe timeout in ms. Default 300. */
  probeTimeoutMs?: number;
}

/**
 * Lowercased `comm` values of macOS system daemons that legitimately hold
 * listening sockets; everything else counts as "yours" (dev servers first).
 * `controlce` is the truncated comm lsof reports for ControlCenter.
 */
export const SYSTEM_COMMS: ReadonlySet<string> = new Set([
  "rapportd",
  "controlcenter",
  "controlce",
  "sharingd",
  "identityservicesd",
  "mdnsresponder",
  "apsd",
  "nsurlsessiond",
  "bird",
  "cloudd",
]);

const DEFAULT_SYSTEM: SystemInfo = { load1: 0, load5: 0, load15: 0, uptime: "", thermalWarning: false };

/** Cap on the pid list handed to the cwd lsof (a busy machine has many listeners). */
const MAX_CWD_PIDS = 128;

/**
 * Default runner: argv-array `Bun.spawn` (same guarded shape as
 * `../parts/system.ts`), collecting stdout. Outside Bun — and with no
 * injected `run` — this throws, which the poll turns into the error state
 * with an empty (or last-good) snapshot; it never ReferenceErrors.
 */
export const defaultServerRunner: ServerRunner = async (argv) => {
  const spawn = (globalThis as { Bun?: { spawn?: unknown } }).Bun?.spawn as
    | ((args: string[], opts: Record<string, unknown>) => { stdout: Blob | ReadableStream<Uint8Array>; exited: Promise<number> })
    | undefined;
  if (typeof spawn !== "function") {
    throw new Error("serverWatch: Bun.spawn unavailable (not running under Bun) and no run injected");
  }
  const proc = spawn(argv, { stdout: "pipe", stderr: "pipe" });
  const text = await new Response(proc.stdout as BodyInit).text();
  await proc.exited;
  return text;
};

function basenameOf(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** True when a fetch failure is recognisably a refused loopback connection. */
function isConnRefused(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  if (e?.code === "ECONNREFUSED" || e?.cause?.code === "ECONNREFUSED") return true;
  return /ECONNREFUSED/.test(errorMessage(err));
}

function probeSignal(timeoutMs: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

/** `127.0.0.1:5173` / `[::1]:7000` / `*:8080` → { bind, port }; null when unparseable. */
function parseListenName(name: string): { bind: string; port: number } | null {
  const idx = name.lastIndexOf(":");
  if (idx < 0) return null;
  const port = Number(name.slice(idx + 1));
  if (!Number.isInteger(port)) return null;
  let bind = name.slice(0, idx);
  if (bind.startsWith("[") && bind.endsWith("]")) bind = bind.slice(1, -1);
  return { bind, port };
}

function isLoopbackBind(bind: string): boolean {
  return bind === "::1" || bind === "localhost" || bind.startsWith("127.");
}

function isLoopbackAddr(addr: string): boolean {
  let a = addr.trim();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  return a === "::1" || a === "localhost" || a.startsWith("127.");
}

interface ListenerGroup {
  pid: number;
  command: string;
  ports: Set<number>;
  binds: Set<string>;
  /** bind↔port pairs, so probes only hit ports actually bound to loopback. */
  bindings: Array<{ bind: string; port: number }>;
}

/** Parses `lsof -F pcn` output (LISTEN), grouping by pid. */
function parseListeners(out: string): ListenerGroup[] {
  const byPid = new Map<number, ListenerGroup>();
  let current: ListenerGroup | null = null;
  for (const line of out.split("\n")) {
    if (!line) continue;
    const tag = line[0];
    const rest = line.slice(1);
    if (tag === "p") {
      const pid = Number(rest);
      if (!Number.isInteger(pid)) {
        current = null;
        continue;
      }
      current = byPid.get(pid) ?? { pid, command: "", ports: new Set(), binds: new Set(), bindings: [] };
      byPid.set(pid, current);
    } else if (tag === "c" && current) {
      current.command = rest;
    } else if (tag === "n" && current) {
      const parsed = parseListenName(rest);
      if (parsed) {
        current.ports.add(parsed.port);
        current.binds.add(parsed.bind);
        current.bindings.push(parsed);
      }
    }
  }
  return [...byPid.values()];
}

interface ProcInfo {
  cpu: number;
  mem: number;
  etime: string;
  comm: string;
}

/** Parses `ps -Aceo pid=,pcpu=,pmem=,etime=,comm=` (comm is the remainder of the line). */
function parsePs(out: string): Map<number, ProcInfo> {
  const map = new Map<number, ProcInfo>();
  for (const line of out.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\S+)\s+(.+)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    map.set(pid, {
      cpu: Number(m[2]) || 0,
      mem: Number(m[3]) || 0,
      etime: m[4] ?? "",
      comm: basenameOf((m[5] ?? "").trim()),
    });
  }
  return map;
}

/** Parses `lsof -a -d cwd -F n -p …` output (`p<pid>` / `n<path>` blocks). */
function parseCwds(out: string): Map<number, string> {
  const map = new Map<number, string>();
  let pid: number | null = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) {
      const n = Number(line.slice(1));
      pid = Number.isInteger(n) ? n : null;
    } else if (line.startsWith("n") && pid !== null) {
      map.set(pid, line.slice(1));
    }
  }
  return map;
}

/** Counts, per pid, ESTABLISHED connections whose remote address is not loopback. */
function parseExternalConns(out: string): Map<number, number> {
  const counts = new Map<number, number>();
  let pid: number | null = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) {
      const n = Number(line.slice(1));
      pid = Number.isInteger(n) ? n : null;
    } else if (line.startsWith("n") && pid !== null) {
      const arrow = line.indexOf("->", 1);
      if (arrow < 0) continue;
      const remote = line.slice(arrow + 2);
      const idx = remote.lastIndexOf(":");
      const addr = idx >= 0 ? remote.slice(0, idx) : remote;
      if (addr && !isLoopbackAddr(addr)) counts.set(pid, (counts.get(pid) ?? 0) + 1);
    }
  }
  return counts;
}

/** Parses `uptime`: load averages + the uptime span ("3 days, 2:14"). */
function parseUptime(out: string): { loads: [number, number, number]; uptime: string } {
  const loadMatch = out.match(/load averages?:\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  const loads: [number, number, number] = loadMatch
    ? [Number(loadMatch[1]) || 0, Number(loadMatch[2]) || 0, Number(loadMatch[3]) || 0]
    : [0, 0, 0];
  let uptime = "";
  const span = out.match(/\bup\s+(.+?),\s*\d+\s+users?\b/i) ?? out.match(/\bup\s+(.+?)(?:,|\s+load\b|$)/i);
  if (span?.[1]) uptime = span[1].trim().replace(/\s+/g, " ");
  return { loads, uptime };
}

/** True iff any pmset therm line warns, ignoring the "No … warning" all-clear lines. */
function parseThermal(out: string): boolean {
  return out.split("\n").some((line) => {
    const l = line.toLowerCase();
    return (
      l.includes("warning") &&
      !l.includes("no thermal warning") &&
      !l.includes("no performance warning") &&
      !l.includes("no cpu power")
    );
  });
}

export type ServerWatch = ReturnType<typeof createServerWatch>;

export function createServerWatch(
  opts: ServerWatchOptions = {},
): {
  readonly servers: ServerRow[];
  readonly hogs: HogRow[];
  readonly system: SystemInfo;
  readonly updatedAt: number;
  readonly error?: string;
  subscribe(): () => void;
} {
  const run: ServerRunner = opts.run ?? defaultServerRunner;
  const fetchFn: typeof fetch =
    opts.fetchFn ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args)) as typeof fetch;
  const probeTimeoutMs = opts.probeTimeoutMs ?? 300;
  const resolveIntervalMs = () => {
    const value = typeof opts.intervalMs === "function" ? opts.intervalMs() : opts.intervalMs;
    return value ?? 3000;
  };

  let state = $state<ServerWatchState>({
    servers: [],
    hogs: [],
    system: { ...DEFAULT_SYSTEM },
    updatedAt: 0,
  });
  let count = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;

  async function probeRow(group: ListenerGroup): Promise<{ health: Health; httpStatus?: number }> {
    const loopbackPorts = [
      ...new Set(group.bindings.filter((b) => isLoopbackBind(b.bind)).map((b) => b.port)),
    ];
    // Wildcard-only rows are never probed (see header): neutral "silent".
    if (loopbackPorts.length === 0) return { health: "silent" };
    let sawSilent = false;
    for (const port of loopbackPorts.sort((a, b) => a - b)) {
      try {
        const res = await fetchFn(`http://127.0.0.1:${port}/`, {
          redirect: "manual",
          signal: probeSignal(probeTimeoutMs),
        });
        return { health: "http", httpStatus: res.status };
      } catch (err) {
        if (!isConnRefused(err)) sawSilent = true;
      }
    }
    return { health: sawSilent ? "silent" : "gone" };
  }

  async function poll(): Promise<void> {
    if (inFlight) return;
    inFlight = true;
    try {
      // Critical sources: a throw here keeps the last good snapshot.
      const [listenersOut, psOut] = await Promise.all([
        run(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"]),
        run(["ps", "-Aceo", "pid=,pcpu=,pmem=,etime=,comm="]),
      ]);
      const groups = parseListeners(listenersOut);
      const procs = parsePs(psOut);

      const hogs: HogRow[] = [...procs.entries()]
        .filter(([pid]) => pid !== 0)
        .map(([pid, p]) => ({ pid, comm: p.comm, cpu: p.cpu, mem: p.mem }))
        .sort((a, b) => b.cpu - a.cpu)
        .slice(0, 5);

      // Auxiliary sources fail soft for this poll.
      const settled = <T,>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

      const listenerPids = groups.map((g) => g.pid).slice(0, MAX_CWD_PIDS);
      const [cwdOut, establishedOut, uptimeOut, thermOut] = await Promise.all([
        listenerPids.length > 0
          ? settled(run(["lsof", "-a", "-d", "cwd", "-F", "n", "-p", listenerPids.join(",")]), "")
          : Promise.resolve(""),
        settled(run(["lsof", "-nP", "-iTCP", "-sTCP:ESTABLISHED", "-F", "pn"]), ""),
        settled(run(["uptime"]), ""),
        settled(run(["pmset", "-g", "therm"]), ""),
      ]);
      const cwds = parseCwds(cwdOut);
      const external = parseExternalConns(establishedOut);
      const { loads, uptime } = parseUptime(uptimeOut);
      const system: SystemInfo = {
        load1: loads[0],
        load5: loads[1],
        load15: loads[2],
        uptime,
        thermalWarning: parseThermal(thermOut),
      };

      const rows: ServerRow[] = await Promise.all(
        groups.map(async (g) => {
          const proc = procs.get(g.pid);
          const comm = proc?.comm || g.command;
          const cwd = cwds.get(g.pid);
          const probe = await probeRow(g);
          return {
            pid: g.pid,
            command: g.command,
            comm,
            ports: [...g.ports].sort((a, b) => a - b),
            binds: [...g.binds],
            ...(cwd ? { cwd, project: basenameOf(cwd) } : {}),
            ...(proc?.etime ? { uptime: proc.etime } : {}),
            cpu: proc?.cpu ?? 0,
            mem: proc?.mem ?? 0,
            health: probe.health,
            ...(probe.httpStatus !== undefined ? { httpStatus: probe.httpStatus } : {}),
            externalConns: external.get(g.pid) ?? 0,
            yours: !SYSTEM_COMMS.has(comm.toLowerCase()),
          };
        }),
      );
      rows.sort((a, b) => {
        if (a.yours !== b.yours) return a.yours ? -1 : 1;
        return b.cpu - a.cpu;
      });

      state = { servers: rows, hogs, system, updatedAt: Date.now() };
    } catch (err) {
      state = { ...state, error: errorMessage(err) };
    } finally {
      inFlight = false;
    }
  }

  function subscribe(): () => void {
    count++;
    if (!timer) {
      void poll();
      timer = setInterval(() => void poll(), resolveIntervalMs());
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }

  return {
    subscribe,
    get servers() {
      return state.servers;
    },
    get hogs() {
      return state.hogs;
    },
    get system() {
      return state.system;
    },
    get updatedAt() {
      return state.updatedAt;
    },
    get error() {
      return state.error;
    },
  };
}
