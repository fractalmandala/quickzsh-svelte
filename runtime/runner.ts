/**
 * Runner — the NDJSON stdio process the Swift host spawns.
 *
 * Adapted from `quickzsh-main/runtime/runner.ts`, reload semantics preserved:
 *  - `widgets/*.svelte` next to the entry are loaded into the widgets
 *    registry (`./widgets.ts` `setWidgets`) on every (re)mount — the port
 *    of upstream runner.ts `loadWidgets` (mtime cache, per-file load
 *    failure → problem card beside the last good component) — so a shell
 *    rendering `<Widgets/>` shows them; changed files are cache-busted.
 *  - `widgets/*.ts` (not `.test.ts`/`.d.ts`/`*.svelte.ts`, not `_`/dot
 *    prefixed) are fluent-builder widgets: the default export is called
 *    with no arguments (builder widgets have NO transport seam — the
 *    factory runs in this process, so there is no channel to hand it;
 *    hooks they create must be transport-free, as `createClock` is) and
 *    must return a NodeBuilder (duck-typed: `toSurfaceDescriptor` and/or
 *    `buildTree`). The loader converts the surface descriptor into a
 *    generated wrapper `.svelte` (per-load temp dir, see
 *    `importBuilderWidget`) rendering `<surface …spec>` over recursive
 *    host markup, with builder handler ids rebound to closures that
 *    dispatch into the builder's handler Map — so event dispatch, value
 *    unwrapping (`onChange` receives the number), and the Widgets
 *    Pill-prune all behave exactly as for a hand-written `.svelte`
 *    widget that renders its own surface. STATIC SNAPSHOT semantics:
 *    the builder is evaluated once at load/reload; there is no reactive
 *    re-render (upstream TSX re-rendered through its reconciler). A
 *    scaffolded `clock.time` is therefore as-of-load, not live — the
 *    same limitation the `.ts` template has always had, now stated.
 *    Shapes that cannot convert become problem cards instead: a
 *    non-function default, a return value that is not a builder, a
 *    builder that throws while building (e.g. an invalid `at()`
 *    anchor), unknown node types, invalid attribute names, and
 *    non-serializable field values (functions outside event fields,
 *    circular/bigint values). One builder quirk is repaired in the
 *    loader, not the descriptor: `pill(...).at(...)` placement is
 *    dropped by builder's `splitSurfaceSpec` (`at` is not a surface
 *    spec key and pill/card never normalize it), so placement is
 *    re-applied from the builder's own props when the spec lacks it.
 *  - the entry `.svelte` (the shell) and `widgets/*.svelte` reload in place:
 *    the entry is re-imported with a `?v=N` cache-buster (the compiler
 *    propagates the buster to child `.svelte`/`.css` specifiers) and the host
 *    remounts it. A compile error keeps the last working mount and adds an
 *    error-card node next to it.
 *  - any other `.svelte.ts`/`.ts` (shared modules) or unrecognised source
 *    file → `{type:"reloadRequest"}`: Swift restarts this worker, exactly as
 *    the original's helper-change branch did.
 *  - the ONE global stylesheet (`global.css`, or legacy `style.css`, next to
 *    the entry) → re-register + force a flush, so live surfaces restyle
 *    without a remount. A component-sibling `.css` reloads like its component.
 *  - inbound `{type:"reload"}` from Swift → `reloadRequest`; `shutdown` →
 *    unmount + exit; `event` → host dispatch by handler id; `system` →
 *    the hooks transport (see `createRunnerTransport`); `ctl` → the control
 *    registry (`./registries.ts`), replying
 *    `{type:"ctlReply", requestId, output}` through `send` exactly as
 *    quickzsh-main's reconciler did; `hotkey` → the hotkey registry.
 *
 * Wire contract (unchanged): one JSON `RuntimeMessage` per line on stdout,
 * one JSON `HostMessage` per line on stdin. `console.*` is redirected to
 * stderr in main mode so stdout stays pure NDJSON.
 *
 * Usage:
 *   bun run runtime/runner.ts <shell.svelte>
 * Env seams (tests): QUICKZSH_SVELTE_CLOCK_INTERVAL_MS is passed to the entry
 * as the `clockIntervalMs` prop; QUICKZSH_SVELTE_WATCH=0 disables fs.watch.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";

// --- `.svelte.ts` loader ---------------------------------------------------
// Task B's plugin registers a `.svelte.ts` loader whose type stripping is
// broken on this Bun (`Transpiler.transformSync` returns a string, so its
// `.code` read is undefined and compileModule receives raw TS). Bun runs
// onLoad handlers in registration order, first match wins, and Swift spawns
// this runner with no --preload — so the runner registers a correct loader
// here, BEFORE importing Task B's plugin (which supplies the `.svelte`/`.css`
// loaders and the svelte pinning). Same approach as hooks/hooks-preload.ts.
import { plugin as bunPlugin } from "bun";
import { compile_module } from "./compile.ts";

const moduleTranspiler = new Bun.Transpiler({ loader: "ts" });
try {
  bunPlugin({
    name: "quickzsh-svelte-runner-modules",
    setup(build) {
      build.onLoad({ filter: /\.svelte\.[jt]s(\?.*)?$/ }, (args) => {
        const path = args.path.replace(/\?.*$/, "");
        const stripped = moduleTranspiler.transformSync(readFileSync(path, "utf8"));
        // bun-types: string-only return ⇒ else-branch is `never` to tsc;
        // cast restores the older-Bun {code} shape checked at runtime.
        const source = typeof stripped === "string" ? stripped : (stripped as unknown as { code: string }).code;
        return { contents: compile_module(path, source), loader: "js" };
      });
    },
  });
} catch {
  // Already registered (e.g. also preloaded via bunfig).
}

let pluginReady = false;
async function ensurePlugin(): Promise<void> {
  if (pluginReady) return;
  pluginReady = true;
  await import("./plugin.ts"); // Task B: .svelte/.css loaders + svelte pinning
}

import { registerGlobalStyles } from "./css-bridge.ts";
import { createHost, type Host } from "./host/index.ts";
import { NODE_TYPES, type HostMessage, type RuntimeMessage } from "./protocol.ts";
import type { SystemMessage, SystemTransport } from "./hooks/transport.ts";
import { dispatchControl, dispatchHotkey, hasControl } from "./registries.ts";
import { setWidgets, type LoadedWidget } from "./widgets.ts";

const RELOAD_DEBOUNCE_MS = 15;

/** Per-instance counter for wrapper dirs (see startRunner). */
let runnerInstanceSeq = 0;

/** Filenames treated as the one global stylesheet next to the entry. */
const GLOBAL_CSS_NAMES = new Set(["global.css", "style.css"]);

/** Protocol event fields a builder node may carry as a handler-id string. */
const BUILDER_HANDLER_FIELDS = new Set([
  "onClick", "onRightClick", "onScroll", "onHoverStart", "onHoverEnd", "onChange", "onCommit", "onClickOutside",
]);

const BUILDER_NODE_TYPES = new Set<string>(NODE_TYPES);
const BUILDER_TEXT_TAGS = new Set(["text", "marquee"]);

/** Escape text for generated markup; the host reads text children, not attrs. */
function escapeMarkupText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;");
}

function describeBuilderShape(value: any): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return "an array";
  return `a ${typeof value}`;
}

export interface RunnerTransport extends SystemTransport {
  /** Deliver an inbound `{type:"system"}` HostMessage to subscribed hooks. */
  inject(message: SystemMessage): void;
}

/**
 * The `SystemTransport` handed to the entry component as its `transport`
 * prop: `send` writes runtime messages to the Swift host; `inject` fans
 * inbound `system` messages out to hook subscribers (the hub in
 * `hooks/transport.ts` dedupes + caches on top of this).
 */
export function createRunnerTransport(send: (message: RuntimeMessage) => void): RunnerTransport {
  const listeners = new Set<(message: SystemMessage) => void>();
  return {
    send,
    onSystem(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    inject(message) {
      for (const listener of [...listeners]) listener(message);
    },
  };
}

export interface RunnerOptions {
  /** Absolute path of the entry `.svelte` (the shell, or a lone widget). */
  entry: string;
  /** Where runtime messages go. Defaults to NDJSON on stdout. */
  send?: (message: RuntimeMessage) => void;
  /** Watch the entry directory for reloads (default true). */
  watch?: boolean;
  /** Default surface id for stray top-level nodes (default: entry basename). */
  surfaceId?: string;
  /** Passed to the entry as the `clockIntervalMs` prop (test seam). */
  clockIntervalMs?: number;
  /** Extra props passed to the entry component on every mount. */
  props?: Record<string, any>;
}

export interface Runner {
  host: Host;
  transport: RunnerTransport;
  /** Re-import the entry with a fresh cache-buster and remount (or error-card). */
  remount(): Promise<void>;
  /** Route one inbound HostMessage (event/system/reload/shutdown-lite). */
  handleMessage(message: HostMessage): void;
  /** Unmount, close the watcher, drop the generated wrapper dir. */
  stop(): void;
}

function describeError(error: any): string {
  const first = error?.errors?.[0] ?? error;
  const message = first?.message ?? String(first);
  return first?.position ? `Line ${first.position.line}: ${message}` : message;
}

export async function startRunner(options: RunnerOptions): Promise<Runner> {
  const entry = realpathSync(options.entry);
  const entryDir = dirname(entry);
  const entryFilename = basename(entry);
  const send =
    options.send ??
    ((message: RuntimeMessage) => {
      process.stdout.write(JSON.stringify(message) + "\n");
    });
  const logError = (error: unknown) =>
    send({ type: "log", level: "error", message: `${describeError(error)}\n${Bun.inspect(error)}` });

  const transport = createRunnerTransport(send);
  loadGlobalCss();
  // The host is created lazily on first mount: importing the entry (and its
  // primitives' sibling `.css` modules) registers styles, which prods live
  // hosts to flush — a host created before that first import would commit a
  // rootless surface ahead of the real first commit.
  let host: Host | undefined;
  const getHost = (): Host =>
    (host ??= createHost({ send }, { id: options.surfaceId ?? basename(entry, extname(entry)) }));
  const entryProps: Record<string, any> = {
    transport,
    ...(options.clockIntervalMs !== undefined ? { clockIntervalMs: options.clockIntervalMs } : {}),
    ...(options.props ?? {}),
  };

  let reloadSeq = 0;
  let stopped = false;
  // The generated wrapper dir: one fresh Wrapper-N.svelte per mount imports
  // the current entry component (or none, before the first good load) and
  // renders it plus, when `problem` is set, the error-card node. This is how
  // "keep the last mount + error card" works on a single-host runner: the
  // card is a sibling node in the same surface, not a replacement mount.
  // Unique per startRunner instance, not just per pid: two runners in one
  // process (the in-process tests) would otherwise share this dir and hit
  // Bun's `?v=N` module cache for the first runner's Wrapper-N module,
  // silently mounting the first runner's entry. One runner per process
  // (production) never noticed; the per-instance suffix costs nothing.
  const wrapperDir = join(tmpdir(), `quickzsh-svelte-runner-${process.pid}-${++runnerInstanceSeq}`);
  mkdirSync(wrapperDir, { recursive: true });

  async function mountWrapper(problem?: string): Promise<void> {
    const seq = ++reloadSeq;
    const lines = ["<script>"];
    if (lastGoodSpecifier) {
      // Import the last good entry build; on a successful reload the caller
      // has already refreshed `lastGoodSpecifier` to the new `?v=` build.
      // (PascalCase alias: Svelte only treats capitalised tags as components.)
      lines.push(`import Current from ${JSON.stringify(lastGoodSpecifier)};`);
    } else {
      lines.push("const Current = undefined;");
    }
    lines.push("let { problem = undefined, ...rest } = $props();");
    lines.push("</script>");
    lines.push("{#if Current}<Current {...rest} />{/if}");
    lines.push(
      '{#if problem}<box class="qz-problem" background="#7f1d1d" padding={8} radius={8} gap={4}>',
      '<text size={12} weight="semibold" color="white">Reload failed — showing the last working version</text>',
      '<text size={12} color="white">{problem}</text>',
      "</box>{/if}",
    );
    const wrapperPath = join(wrapperDir, `Wrapper-${seq}.svelte`);
    writeFileSync(wrapperPath, lines.join("\n"));
    const { default: Wrapper } = await import(`${wrapperPath}?v=${seq}`);
    getHost().mount(Wrapper, { ...entryProps, problem });
  }

  /** Specifier of the last entry build that compiled + mounted cleanly. */
  let lastGoodSpecifier: string | undefined;

  // --- widgets/*.svelte loading (port of upstream runner.ts loadWidgets) ---
  // Active = a `.svelte` file not starting with `.`/`_` and not a test file.
  // mtime cache: unchanged files keep their loaded component; a failed
  // (re)load keeps the previous component AND carries the problem, so
  // <Widgets/> shows the last good widget plus its WidgetProblem card —
  // upstream's exact semantics. `changedFiles` cache-busts re-imports.
  const widgetsDir = join(entryDir, "widgets");
  const widgetCache = new Map<string, { mtimeMs: number; widget: LoadedWidget }>();

  function isActiveWidgetFile(file: string): boolean {
    if (file.startsWith(".") || file.startsWith("_") || file.includes(".test.") || file.endsWith(".d.ts")) return false;
    if (file.endsWith(".svelte")) return true;
    // Plain-.ts builder widgets; `*.svelte.ts` runes modules are shared
    // helpers (restart semantics), never widgets themselves.
    return file.endsWith(".ts") && !file.endsWith(".svelte.ts");
  }

  /**
   * Convert a `.ts` builder widget (see the header's static-snapshot
   * note) into a mountable component. Shape problems return a problem
   * LoadedWidget; evaluation/conversion throws are caught by
   * `importWidget`, which keeps the previous component like a compile
   * error does. Handler functions cannot be serialized into generated
   * source, so each load writes a tiny handlers module in a fresh temp
   * dir (unique per load/reload, inside the per-runner wrapper dir that
   * `stop()` removes), populates its Map, and the generated wrapper
   * imports `dispatch` from that exact path — a reload therefore gets a
   * fresh module instance, never a stale cached one.
   */
  async function importBuilderWidget(file: string, name: string, exported: any): Promise<LoadedWidget> {
    if (typeof exported !== "function") {
      return {
        name,
        problem: `${file} needs an "export default" function returning a quickzsh-svelte builder (pill(...), row(...), …) to show.`,
      };
    }
    const built = exported();
    if (
      !built ||
      typeof built !== "object" ||
      (typeof built.toSurfaceDescriptor !== "function" && typeof built.buildTree !== "function")
    ) {
      return {
        name,
        problem: `${file}'s default export must return a builder from "quickzsh-svelte" (pill(...), row(...), surface(...), …); got ${describeBuilderShape(built)}.`,
      };
    }
    let descriptor: any;
    let rawHandlers: any;
    if (typeof built.toSurfaceDescriptor === "function") {
      const out = built.toSurfaceDescriptor(name);
      descriptor = out?.descriptor;
      rawHandlers = out?.handlers;
    } else {
      const tree = built.buildTree();
      descriptor = { kind: "surface", id: name, surface: {}, root: tree?.node };
      rawHandlers = tree?.handlers;
    }
    const handlersMap: Map<string, any> =
      rawHandlers instanceof Map ? rawHandlers : new Map(Object.entries(rawHandlers ?? {}));
    if (!descriptor || typeof descriptor !== "object" || !descriptor.root || typeof descriptor.root.type !== "string") {
      throw new Error(`${file}: cannot convert builder widget — descriptor has no root node`);
    }
    // Placement repair (see header): pill/card/plain builders drop `at`
    // in toSurfaceDescriptor; re-apply it from the builder's props when
    // the spec has no placement of its own. normalizeSurfaceProps rules:
    // string → anchor, [x, y] → x/y.
    const surfaceSpec: Record<string, any> = { ...(descriptor.surface ?? {}) };
    const at = (built as any).props?.at ?? (built as any).props?.anchor;
    if (surfaceSpec.anchor === undefined && surfaceSpec.x === undefined && surfaceSpec.y === undefined && at !== undefined) {
      if (typeof at === "string") surfaceSpec.anchor = at;
      else if (Array.isArray(at)) {
        surfaceSpec.x = at[0];
        surfaceSpec.y = at[1];
      }
    }

    const cannot = (reason: string): Error => new Error(`${file}: cannot convert builder widget — ${reason}`);
    const serializeAttr = (key: string, value: any, where: string): string => {
      if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) throw cannot(`invalid attribute name "${key}" at ${where}`);
      if (BUILDER_HANDLER_FIELDS.has(key) && typeof value === "string" && handlersMap.has(value)) {
        // Rebind the builder's path-based handler id to a closure: the
        // host mints its own id for this listener and dispatch reaches
        // the builder handler with the host event, whose `.value`
        // unwrapping is already done by the builder's wrapHandler for
        // onChange/onCommit/onScroll (mirroring primitives/Slider.svelte).
        return `${key}={(e) => dispatch(${JSON.stringify(value)}, e)}`;
      }
      if (typeof value === "function") {
        throw cannot(`field "${key}" at ${where} is a function, not a handler id — only event fields dispatch`);
      }
      if (typeof value === "string" && /^[^"<>&`{}]*$/.test(value)) return `${key}="${value}"`;
      let json: string | undefined;
      try {
        json = JSON.stringify(value);
      } catch (error) {
        throw cannot(`field "${key}" at ${where} is not serializable (${describeError(error)})`);
      }
      if (json === undefined) throw cannot(`field "${key}" at ${where} is not serializable (${typeof value})`);
      return `${key}={${json}}`;
    };
    const nodeMarkup = (node: any, path: string): string => {
      if (!node || typeof node !== "object" || typeof node.type !== "string") {
        throw cannot(`node at ${path} has no string type`);
      }
      if (!BUILDER_NODE_TYPES.has(node.type)) throw cannot(`unknown node type "${node.type}" at ${path}`);
      const isTextLike = BUILDER_TEXT_TAGS.has(node.type);
      const attrs: string[] = [];
      for (const key of Object.keys(node)) {
        if (key === "type" || key === "children" || key === "key") continue;
        // host/tree.ts sets a text element's `text` from its descendant
        // text and discards any `text` attribute — so a text node's
        // text is emitted as escaped child content below, never as an
        // attr (a `text={...}` attr would be lost).
        if (isTextLike && key === "text") continue;
        const value = node[key];
        if (value === undefined) continue;
        attrs.push(serializeAttr(key, value, `${path}:${node.type}`));
      }
      const attrText = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
      const children = node.children ?? [];
      if (!Array.isArray(children)) throw cannot(`children at ${path} is not an array`);
      const childMarkup = children.map((child: any, i: number) => nodeMarkup(child, `${path}/${i}`)).join("\n");
      if (isTextLike) {
        const text = node.text === undefined ? "" : String(node.text);
        return `<${node.type}${attrText}>${escapeMarkupText(text)}${childMarkup}</${node.type}>`;
      }
      return `<${node.type}${attrText}>${childMarkup}</${node.type}>`;
    };
    const specAttrs: string[] = [];
    for (const key of Object.keys(surfaceSpec)) {
      if (key === "id") continue;
      const value = surfaceSpec[key];
      if (value === undefined) continue;
      specAttrs.push(serializeAttr(key, value, "surface"));
    }
    const surfaceId = String(descriptor.id ?? name);
    const markup = `<surface${specAttrs.length > 0 ? ` ${specAttrs.join(" ")}` : ""} id={${JSON.stringify(surfaceId)}}>\n${nodeMarkup(descriptor.root, "root")}\n</surface>`;

    const seq = ++reloadSeq;
    const genDir = join(wrapperDir, `builder-${name}-${seq}`);
    mkdirSync(genDir, { recursive: true });
    const handlersPath = join(genDir, "handlers.ts");
    writeFileSync(
      handlersPath,
      [
        "export const handlers = new Map();",
        "export function dispatch(id, event) { const fn = handlers.get(id); if (fn) fn(event); }",
        "export function setHandlers(map) { handlers.clear(); for (const [k, v] of map) handlers.set(k, v); }",
        "",
      ].join("\n"),
    );
    const handlersModule: any = await import(handlersPath);
    handlersModule.setHandlers(handlersMap);
    const wrapperPath = join(genDir, `Widget-${seq}.svelte`);
    writeFileSync(
      wrapperPath,
      [
        "<script>",
        `import { dispatch } from ${JSON.stringify(handlersPath)};`,
        "// No $props: Widgets forwards `transport`, which builder widgets",
        "// cannot use (no transport seam — see importBuilderWidget).",
        "</script>",
        markup,
        "",
      ].join("\n"),
    );
    const Component = (await import(wrapperPath)).default;
    if (typeof Component !== "function") throw cannot("generated wrapper has no component default export");
    return { name, Component };
  }

  async function importWidget(file: string, cacheBust: boolean, previous?: LoadedWidget): Promise<LoadedWidget> {
    const fullPath = join(widgetsDir, file);
    const spec = cacheBust ? `${fullPath}?v=${++reloadSeq}` : fullPath;
    const name = basename(file, extname(file));
    try {
      if (readFileSync(fullPath, "utf8").trim() === "") {
        return { name, problem: `${file} is empty. Run "quickzsh-svelte new ${file}" to fill it in.` };
      }
      const exported = (await import(spec)).default;
      if (exported === undefined) {
        return {
          name,
          problem: file.endsWith(".ts")
            ? `${file} needs an "export default" function returning a builder to show.`
            : `${file} needs an "export default" in front of the component to show.`,
        };
      }
      if (file.endsWith(".ts")) return importBuilderWidget(file, name, exported);
      // Svelte deviation: upstream wrapped non-function defaults as
      // `() => exported` (a TSX child); a .svelte default is a component
      // or nothing, so a non-function default is a load problem.
      if (typeof exported !== "function") {
        return { name, problem: `${file} needs an "export default" in front of the component to show.` };
      }
      return { name, Component: exported };
    } catch (error) {
      send({ type: "log", level: "warn", message: `Widget '${file}' failed to load: ${Bun.inspect(error)}` });
      return { name, Component: previous?.Component, problem: describeError(error) };
    }
  }

  async function loadWidgets(changedFiles?: Set<string>): Promise<LoadedWidget[]> {
    if (!existsSync(widgetsDir)) {
      widgetCache.clear();
      return [];
    }
    const files = readdirSync(widgetsDir).filter(isActiveWidgetFile).sort();
    const currentSet = new Set(files);
    for (const cachedFile of widgetCache.keys()) {
      if (!currentSet.has(cachedFile)) widgetCache.delete(cachedFile);
    }
    const results = await Promise.all(
      files.map(async (file) => {
        const fullPath = join(widgetsDir, file);
        let mtimeMs = 0;
        try {
          mtimeMs = statSync(fullPath).mtimeMs;
        } catch {
          widgetCache.delete(file);
          return null;
        }
        const cached = widgetCache.get(file);
        const mustReload = !cached || cached.mtimeMs !== mtimeMs || (changedFiles !== undefined && changedFiles.has(file));
        if (!mustReload) return cached!.widget;
        const widget = await importWidget(file, changedFiles !== undefined, cached?.widget);
        widgetCache.set(file, { mtimeMs, widget });
        return widget;
      }),
    );
    return results.filter((widget): widget is LoadedWidget => widget !== null);
  }

  async function remount(changedWidgets?: Set<string>): Promise<void> {
    const spec = `${entry}?v=${++reloadSeq}`;
    try {
      // Widgets first, so the entry's <Widgets/> sees the fresh registry on
      // this same mount (upstream setWidgets before importing the entry).
      setWidgets(await loadWidgets(changedWidgets));
      if (readFileSync(entry, "utf8").trim() === "") throw new Error(`${entryFilename} is empty.`);
      await import(spec); // compile check: the wrapper import below reuses this build
      lastGoodSpecifier = spec;
      await mountWrapper();
    } catch (error) {
      send({ type: "log", level: "warn", message: `Reload of '${entryFilename}' failed: ${Bun.inspect(error)}` });
      await mountWrapper(describeError(error));
    }
  }

  function loadGlobalCss(): void {
    for (const name of GLOBAL_CSS_NAMES) {
      const path = join(entryDir, name);
      if (existsSync(path)) {
        registerGlobalStyles(readFileSync(path, "utf8"));
        return;
      }
    }
    registerGlobalStyles("");
  }

  async function handleFileChanges(changes: Set<string>): Promise<void> {
    let cssOnly = true;
    let needsRemount = false;
    let needsRestart = false;
    const changedWidgets = new Set<string>();

    for (const raw of changes) {
      const normalized = raw.replace(/\\/g, "/");
      const base = basename(normalized);
      if (GLOBAL_CSS_NAMES.has(base) && !normalized.includes("/")) {
        continue; // the global sheet: handled below, still cssOnly
      }
      if (normalized.endsWith(".css")) {
        cssOnly = false;
        needsRemount = true; // component-sibling sheet: re-register via re-import
        continue;
      }
      if (!/\.(svelte|[jt]s)$/.test(normalized) && normalized !== "widgets") {
        continue;
      }
      cssOnly = false;
      const isEntry = normalized === entryFilename;
      const inWidgetsRoot =
        normalized.startsWith("widgets/") && !normalized.slice("widgets/".length).includes("/");
      // Excluded widget-adjacent files (tests, declarations) never load:
      // ignore their changes entirely rather than restarting the worker.
      if (inWidgetsRoot && (normalized.endsWith(".d.ts") || normalized.includes(".test."))) continue;
      const isWidget =
        inWidgetsRoot &&
        ((normalized.endsWith(".svelte") && !normalized.endsWith(".svelte.ts")) ||
          (normalized.endsWith(".ts") && !normalized.endsWith(".svelte.ts")));
      if (isWidget) changedWidgets.add(basename(normalized));
      if (isEntry || isWidget || normalized === "widgets") {
        needsRemount = true;
        continue;
      }
      // Shared `.svelte.ts`/`.ts` helpers and any other component file:
      // dependents can't be known cheaply, so restart the worker (original
      // semantics — Swift re-spawns us from a clean module graph).
      needsRestart = true;
    }

    try {
      loadGlobalCss();
      if (needsRestart) {
        send({ type: "reloadRequest" });
        return;
      }
      if (needsRemount) await remount(changedWidgets.size > 0 ? changedWidgets : undefined);
      else if (cssOnly) host?.flush(); // restyle + force commit, no remount
    } catch (error) {
      logError(error);
    }
  }

  let watcher: ReturnType<typeof watch> | undefined;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  const pendingChanges = new Set<string>();
  if (options.watch !== false) {
    watcher = watch(entryDir, { recursive: true }, (_event, filename) => {
      if (stopped || !filename || filename.includes("node_modules")) return;
      if (!/\.(svelte|[jt]sx?|css)$/.test(filename) && filename !== "widgets") return;
      pendingChanges.add(filename);
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        const batch = new Set(pendingChanges);
        pendingChanges.clear();
        void handleFileChanges(batch);
      }, RELOAD_DEBOUNCE_MS);
    });
  }

  const runner: Runner = {
    get host() {
      return getHost();
    },
    transport,
    remount,
    handleMessage(message) {
      switch (message.type) {
        case "event":
          host?.dispatchEvent(message);
          break;
        case "system":
          // case guarantees type==="system"; HostMessage is a flat
          // interface, so the narrowing needs this cast for tsc.
          transport.inject(message as SystemMessage);
          break;
        case "ctl": {
          // Exactly as quickzsh-main's reconciler handleMessage did: reply
          // through the root send; unknown surface → `err no control handler
          // for <id>`; handler result ?? "ok"; a throwing handler replies
          // `err <error>` and the error propagates (here: an unhandled
          // rejection of this async block, which main mode logs).
          const reply = (output: string) =>
            send({ type: "ctlReply", requestId: message.requestId, output });
          if (!hasControl(message.surfaceId ?? "")) {
            reply(`err no control handler for ${message.surfaceId}`);
            break;
          }
          void (async () => {
            try {
              reply((await dispatchControl(message.surfaceId!, message.args ?? [])) ?? "ok");
            } catch (error) {
              reply(`err ${error}`);
              throw error;
            }
          })();
          break;
        }
        case "hotkey":
          if (message.hotkey) dispatchHotkey(message.hotkey);
          break;
        case "reload":
          send({ type: "reloadRequest" });
          break;
        case "shutdown":
          runner.stop();
          break;
        default:
          break;
      }
    },
    stop() {
      stopped = true;
      clearTimeout(reloadTimer);
      watcher?.close();
      try {
        host?.unmount();
      } catch {
        /* already gone */
      }
      try {
        rmSync(wrapperDir, { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    },
  };

  await ensurePlugin();
  await remount();
  return runner;
}

// ---------------------------------------------------------------------------
// Main mode: `bun run runner.ts <entry.svelte>` — NDJSON stdio to Swift.
// ---------------------------------------------------------------------------

if (import.meta.main) {
  const argument = process.argv[2];
  if (!argument) {
    console.error("usage: bun run runner.ts <entry.svelte>");
    process.exit(1);
  }
  const resolvedArgument = resolve(argument);
  if (!existsSync(resolvedArgument)) {
    process.stdout.write(
      JSON.stringify({ type: "log", level: "error", message: `Config file not found: ${resolvedArgument}` }) + "\n",
    );
    process.exit(1);
  }

  // stdout is the wire: every console channel goes to stderr.
  console.log = console.info = console.debug = console.error;

  const clockIntervalMs = process.env.QUICKZSH_SVELTE_CLOCK_INTERVAL_MS
    ? Number(process.env.QUICKZSH_SVELTE_CLOCK_INTERVAL_MS)
    : undefined;

  const runner = await startRunner({
    entry: resolvedArgument,
    clockIntervalMs,
    watch: process.env.QUICKZSH_SVELTE_WATCH !== "0",
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });

  process.on("uncaughtException", (error) => {
    runner.transport.send({ type: "log", level: "error", message: `${describeError(error)}\n${Bun.inspect(error)}` });
  });
  process.on("unhandledRejection", (error) => {
    runner.transport.send({ type: "log", level: "error", message: `${describeError(error)}\n${Bun.inspect(error)}` });
  });

  let stdinBuf = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    stdinBuf += chunk;
    let nl = stdinBuf.indexOf("\n");
    while (nl !== -1) {
      const line = stdinBuf.slice(0, nl);
      stdinBuf = stdinBuf.slice(nl + 1);
      if (line.length > 0) {
        let message: HostMessage;
        try {
          message = JSON.parse(line);
        } catch (error) {
          runner.transport.send({
            type: "log",
            level: "error",
            message: `${describeError(error)}\n${Bun.inspect(error)}`,
          });
          nl = stdinBuf.indexOf("\n");
          continue;
        }
        if (message.type === "shutdown") {
          runner.stop();
          process.exit(0);
        }
        runner.handleMessage(message);
      }
      nl = stdinBuf.indexOf("\n");
    }
  }

  runner.stop();
  process.exit(0);
}
