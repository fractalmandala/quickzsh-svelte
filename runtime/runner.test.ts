/**
 * Runner test: boots `runtime/runner.ts` as a subprocess against a copy of
 * `examples/hello.svelte` with fake stdio (pipes in place of the Swift host),
 * and asserts the NDJSON wire contract end to end:
 *   1. the initial `commit` carries the exact hello tree (row/icon/text),
 *   2. a `patch` arrives when the clock hook ticks (short interval injected
 *      via QUICKZSH_SVELTE_CLOCK_INTERVAL_MS; the seconds text rolls over),
 *   3. editing + saving the widget file hot-reloads it: a fresh `commit`
 *      (remount) with the edited text.
 *
 * The copy lives in a temp dir so the save-edit cannot dirty the repo's
 * example; it is byte-identical to examples/hello.svelte — its bare
 * `quickzsh-svelte` import resolves through the plugin's onResolve (see
 * the config-dir test at the bottom of this file).
 *
 * Task K additionally drives the in-process runner (`startRunner`) with a
 * probe entry that registers a control + a hotkey in the neutral
 * registries, proving the inbound `ctl` → `ctlReply` round-trip (handler
 * result, void → "ok", unknown surface → `err no control handler for …`)
 * and `hotkey` dispatch — the reconciler semantics, over runner `send`.
 *
 * Run: `bun test runtime/runner.test.ts`
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RuntimeMessage, UINode } from "./protocol.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const runnerPath = join(here, "runner.ts");

const TIME_RE = /^\d{1,2}:\d{2}:\d{2}\s[AP]M$/;

interface Harness {
  dir: string;
  entry: string;
  messages: RuntimeMessage[];
  stderr: string;
  proc: ReturnType<typeof Bun.spawn>;
  source: string;
}

let harness: Harness;

function treeTexts(node: UINode | undefined): string[] {
  if (!node) return [];
  return [node.text ?? "", ...(node.children ?? []).flatMap(treeTexts)].filter(Boolean);
}

async function waitFor(predicate: () => boolean, what: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await Bun.sleep(25);
  }
  throw new Error(
    `timed out waiting for ${what}\n--- stdout ---\n${JSON.stringify(harness.messages, null, 1)}\n--- stderr ---\n${harness.stderr}`,
  );
}

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "qz-runner-test-"));
  const source = readFileSync(join(root, "examples", "hello.svelte"), "utf8");
  const entry = join(dir, "hello.svelte");
  writeFileSync(entry, source);

  const proc = Bun.spawn(["bun", "run", runnerPath, entry], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, QUICKZSH_SVELTE_CLOCK_INTERVAL_MS: "100" },
  });

  const messages: RuntimeMessage[] = [];
  let stderr = "";
  (async () => {
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl = buf.indexOf("\n");
      while (nl !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line.trim()) messages.push(JSON.parse(line) as RuntimeMessage);
        nl = buf.indexOf("\n");
      }
    }
  })();
  (async () => {
    const reader = proc.stderr.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      stderr += decoder.decode(value, { stream: true });
    }
  })();

  harness = { dir, entry, messages, stderr: "", proc, source };
  Object.defineProperty(harness, "stderr", { get: () => stderr });
});

afterAll(async () => {
  if (!harness) return;
  try {
    // stdin is a FileSink for a piped spawn (bun-types unions in the
    // fd-number case this spawn never takes); cast for tsc only.
    (harness.proc.stdin as Bun.FileSink).write(JSON.stringify({ type: "shutdown" }) + "\n");
    (harness.proc.stdin as Bun.FileSink).end();
  } catch {
    /* already gone */
  }
  const exited = await Promise.race([
    harness.proc.exited.then(() => true),
    Bun.sleep(3000).then(() => false),
  ]);
  if (!exited) harness.proc.kill();
  rmSync(harness.dir, { recursive: true, force: true });
});

describe("runner over fake stdio", () => {
  test("initial commit carries the exact hello tree", async () => {
    await waitFor(() => harness.messages.some((m) => m.type === "commit"), "first commit");
    const commit = harness.messages.find((m) => m.type === "commit");
    expect(commit).toEqual({
      type: "commit",
      surfaces: [
        {
          kind: "surface",
          id: "hello",
          surface: {},
          root: {
            type: "row",
            gap: 8,
            align: "center",
            children: [
              { type: "icon", name: "clock.fill", size: 14 },
              { type: "text", size: 13, tabular: true, text: expect.stringMatching(TIME_RE) },
              { type: "text", size: 13, color: "dim", text: "Hello from Svelte" },
            ],
          },
        },
      ],
    });
  }, 20000);

  test("a patch arrives after the clock ticks", async () => {
    const commit = harness.messages.find((m) => m.type === "commit");
    const initialTime =
      commit?.type === "commit" ? commit.surfaces[0]!.root!.children![1]!.text : undefined;
    expect(initialTime).toMatch(TIME_RE);

    await waitFor(
      () =>
        harness.messages.some(
          (m) =>
            m.type === "patch" &&
            m.patches?.some((p) => p.ops.some((op) => op.set?.text !== undefined && op.set.text !== initialTime)),
        ),
      "clock patch",
    );

    const patch = harness.messages.find(
      (m) => m.type === "patch" && m.patches?.some((p) => p.ops.some((op) => op.set?.text !== undefined)),
    );
    expect(patch).toEqual({
      type: "patch",
      order: ["hello"],
      patches: [{ id: "hello", ops: [{ path: [1], set: { text: expect.stringMatching(TIME_RE) } }] }],
    });
  }, 20000);

  test("save-edit hot-reloads the widget (remount commit with new text)", async () => {
    const commitsBefore = harness.messages.filter((m) => m.type === "commit").length;
    writeFileSync(harness.entry, harness.source.replace("Hello from Svelte", "Hello again"));

    await waitFor(
      () =>
        harness.messages
          .filter((m) => m.type === "commit")
          .slice(commitsBefore)
          .some((m) => m.type === "commit" && treeTexts(m.surfaces[0]?.root).includes("Hello again")),
      "remount commit after save-edit",
    );

    const remounts = harness.messages.filter((m) => m.type === "commit").slice(commitsBefore);
    expect(remounts.length).toBeGreaterThanOrEqual(1);
    expect(treeTexts(remounts.at(-1)!.type === "commit" ? remounts.at(-1)!.surfaces[0]?.root : undefined)).toContain(
      "Hello again",
    );
  }, 20000);
});

describe("runner ctl/hotkey inbound (in-process, Task K)", () => {
  test("ctl → ctlReply round-trip (result / void→ok / unknown), hotkey dispatch", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qz-runner-ctl-test-"));
    const entry = join(dir, "probe.svelte");
    const textPath = join(here, "primitives", "Text.svelte");
    const registriesPath = join(here, "registries.ts");
    writeFileSync(
      entry,
      [
        "<script>",
        `import Text from ${JSON.stringify(textPath)};`,
        `import { registerControl, registerHotkeys } from ${JSON.stringify(registriesPath)};`,
        'registerControl("probe", (args) => `echo:${args.join(",")}`);',
        'registerControl("probeVoid", () => {});',
        'registerHotkeys({ "ctrl+p": () => { globalThis.__qzHot = (globalThis.__qzHot ?? 0) + 1; } });',
        "let { transport } = $props(); void transport;",
        "</script>",
        "<Text>probe</Text>",
      ].join("\n"),
    );

    const { startRunner } = await import("./runner.ts");
    const sent: RuntimeMessage[] = [];
    const runner = await startRunner({ entry, watch: false, send: (m) => sent.push(m), surfaceId: "probe" });
    const until = async (pred: () => boolean, what: string) => {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        if (pred()) return;
        await Bun.sleep(10);
      }
      throw new Error(`timed out waiting for ${what}: ${JSON.stringify(sent)}`);
    };
    try {
      runner.handleMessage({ type: "ctl", surfaceId: "probe", args: ["a", "b"], requestId: "r1" });
      await until(() => sent.some((m) => m.type === "ctlReply" && m.requestId === "r1"), "ctlReply r1");
      expect(sent).toContainEqual({ type: "ctlReply", requestId: "r1", output: "echo:a,b" });

      runner.handleMessage({ type: "ctl", surfaceId: "probeVoid", args: [], requestId: "r3" });
      await until(() => sent.some((m) => m.type === "ctlReply" && m.requestId === "r3"), "ctlReply r3");
      expect(sent).toContainEqual({ type: "ctlReply", requestId: "r3", output: "ok" });

      runner.handleMessage({ type: "ctl", surfaceId: "missing", args: [], requestId: "r2" });
      expect(sent).toContainEqual({
        type: "ctlReply",
        requestId: "r2",
        output: "err no control handler for missing",
      });

      (globalThis as any).__qzHot = 0;
      runner.handleMessage({ type: "hotkey", hotkey: "ctrl+p" });
      expect((globalThis as any).__qzHot).toBe(1);
      runner.handleMessage({ type: "hotkey", hotkey: "ctrl+nope" });
      expect((globalThis as any).__qzHot).toBe(1); // unknown hotkey: no-op, no throw
    } finally {
      runner.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});

describe("runner widget loading (Task S)", () => {
  test("widgets/*.svelte next to the entry load through the shell's <Widgets/>; a broken one gets a problem card", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qz-runner-widgets-test-"));
    const widgetsDir = join(dir, "widgets");
    mkdirSync(widgetsDir, { recursive: true });
    const widgetsPath = join(here, "widgets.svelte");
    const textPath = join(here, "primitives", "Text.svelte");
    const entry = join(dir, "shell.svelte");
    writeFileSync(
      entry,
      [
        "<script>",
        `import Widgets from ${JSON.stringify(widgetsPath)};`,
        "let { transport = undefined } = $props();",
        "</script>",
        "<Widgets {transport} />",
      ].join("\n"),
    );
    writeFileSync(
      join(widgetsDir, "good.svelte"),
      `<script>import Text from ${JSON.stringify(textPath)};</script><Text>widget loaded</Text>`,
    );
    // The real shipped welcome widget (examples/widgets/welcome.svelte,
    // copied verbatim; its bare `quickzsh-svelte/parts/Welcome.svelte`
    // import resolves through the plugin): proves the actual welcome
    // widget loads through the shell. Its file prop is its own copied
    // path via import.meta.path, as in production.
    const welcomeSource = readFileSync(join(root, "examples", "widgets", "welcome.svelte"), "utf8");
    writeFileSync(join(widgetsDir, "welcome.svelte"), welcomeSource);
    // Compile error at load: must become a WidgetProblem, not crash the runner.
    writeFileSync(join(widgetsDir, "broken.svelte"), "<script>const x = ;</script><Text>never</Text>");
    // Inactive files are skipped: _-prefixed and .test. files never load.
    writeFileSync(join(widgetsDir, "_off.svelte"), "<script>throw new Error('must not load');</script>");

    const { startRunner } = await import("./runner.ts");
    const { getWidgets, setWidgets } = await import("./widgets.ts");
    const sent: RuntimeMessage[] = [];
    let runner: Awaited<ReturnType<typeof startRunner>> | undefined;
    try {
      runner = await startRunner({ entry, watch: false, send: (m) => sent.push(m), surfaceId: "shell" });

      const loaded = getWidgets();
      expect(loaded.map((w) => w.name)).toEqual(["broken", "good", "welcome"]);
      expect(typeof loaded.find((w) => w.name === "good")!.Component).toBe("function");
      expect(loaded.find((w) => w.name === "broken")!.problem).toBeTruthy();
      expect(sent.some((m) => m.type === "log" && (m as any).message.includes("Widget 'broken.svelte' failed to load"))).toBe(true);

      await Bun.sleep(50); // let any trailing flush land, then union surfaces by id
      const byId = new Map<string, any>();
      for (const m of sent) {
        if (m.type !== "commit") continue;
        for (const s of m.surfaces) byId.set(s.id, s);
      }
      const surfaces = [...byId.values()];
      const good = surfaces.find((s) => s.id === "good");
      expect(good).toBeDefined();
      expect(treeTexts(good!.root)).toContain("widget loaded");
      const problem = surfaces.find((s) => s.id === "broken-problem");
      expect(problem).toBeDefined();
      expect(treeTexts(problem!.root)).toContain("broken");
      const welcome = surfaces.find((s) => s.id === "welcome");
      expect(welcome).toBeDefined();
      expect(treeTexts(welcome!.root)).toContain("Welcome to QuickZshSvelte");
    } finally {
      runner?.stop();
      setWidgets([]);
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});

describe("runner from a config dir outside the repo (bare imports)", () => {
  test("verbatim copies of examples/ boot from a temp dir outside the repo", async () => {
    // Mirrors `quickzsh-svelte init`: examples/ copied verbatim into a
    // config dir that is NOT under this repo, so no relative import could
    // reach runtime/. Every runtime import is the bare `quickzsh-svelte`
    // specifier (barrel, widgets.svelte subpath, parts/Welcome.svelte);
    // the extra widget also proves explicit-extension subpaths. (Bun's
    // runtime onResolve never sees extensionless bare subpaths — verified
    // by probe — so shipped examples always carry the extension.)
    const dir = mkdtempSync(join(tmpdir(), "qz-config-dir-test-"));
    const examplesDir = join(root, "examples");
    writeFileSync(join(dir, "shell.svelte"), readFileSync(join(examplesDir, "shell.svelte"), "utf8"));
    writeFileSync(join(dir, "hello.svelte"), readFileSync(join(examplesDir, "hello.svelte"), "utf8"));
    const widgetsDir = join(dir, "widgets");
    mkdirSync(widgetsDir, { recursive: true });
    writeFileSync(
      join(widgetsDir, "welcome.svelte"),
      readFileSync(join(examplesDir, "widgets", "welcome.svelte"), "utf8"),
    );
    writeFileSync(
      join(widgetsDir, "extra.svelte"),
      [
        "<script>",
        'import Text from "quickzsh-svelte/primitives/Text.svelte";',
        'import { getWindowManager } from "quickzsh-svelte/wm/index.ts";',
        "void getWindowManager;",
        "</script>",
        "<Text>bare subpaths resolve</Text>",
      ].join("\n"),
    );

    const { startRunner } = await import("./runner.ts");
    const { getWidgets, setWidgets } = await import("./widgets.ts");
    const sent: RuntimeMessage[] = [];
    let runner: Awaited<ReturnType<typeof startRunner>> | undefined;
    try {
      runner = await startRunner({
        entry: join(dir, "shell.svelte"),
        watch: false,
        send: (m) => sent.push(m),
        surfaceId: "shell",
      });

      expect(getWidgets().map((w) => w.name)).toEqual(["extra", "welcome"]);
      expect(getWidgets().every((w) => !w.problem)).toBe(true);
      expect(
        sent.some((m) => m.type === "log" && (m as any).message.includes("failed to load")),
      ).toBe(false);

      await Bun.sleep(50); // let any trailing flush land, then union surfaces by id
      const byId = new Map<string, any>();
      for (const m of sent) {
        if (m.type !== "commit") continue;
        for (const s of m.surfaces) byId.set(s.id, s);
      }
      const surfaces = [...byId.values()];
      const shell = surfaces.find((s) => s.id === "shell");
      expect(shell).toBeDefined();
      expect(treeTexts(shell!.root)).toContain("Hello from Svelte");
      const welcome = surfaces.find((s) => s.id === "welcome");
      expect(welcome).toBeDefined();
      expect(treeTexts(welcome!.root)).toContain("Welcome to QuickZshSvelte");
      const extra = surfaces.find((s) => s.id === "extra");
      expect(extra).toBeDefined();
      expect(treeTexts(extra!.root)).toContain("bare subpaths resolve");
    } finally {
      runner?.stop();
      setWidgets([]);
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
