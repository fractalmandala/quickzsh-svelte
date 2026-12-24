/**
 * Bun plugin, adapted from `gpuix-fractalsvelte/src/plugin.ts`.
 *
 * Preload it (`--preload ./runtime/plugin.ts`, or `bunfig.toml`'s `preload`)
 * so the hooks are in place before the entry module resolves, or call
 * `quickzshSveltePlugin()` from a test/runner before dynamically importing
 * any `.svelte` file. `Bun.build` ignores runtime registrations, so the
 * loaders are also exported for a build script to wire up itself.
 */

import { plugin, type OnLoadArgs, type OnLoadResult, type PluginBuilder } from "bun";
import { readFileSync } from "node:fs";
import { compile_css, compile_module, compile_svelte, WRONG_SVELTE } from "./compile";

export { RENDERER_MODULE, CSS_BRIDGE_MODULE } from "./compile";

// `compileModule` does not strip types, so a `.svelte.ts` goes through Bun's transpiler first.
const transpiler = new Bun.Transpiler({ loader: "ts" });

/** Strip a trailing `?v=N` cache-buster before touching the filesystem. */
export function load_svelte(args: OnLoadArgs): OnLoadResult {
  const path = args.path.replace(/\?.*$/, "");
  const query = args.path.slice(path.length);
  return { contents: compile_svelte(path, query), loader: "js" };
}

export function load_module(args: OnLoadArgs): OnLoadResult {
  const path = args.path.replace(/\?.*$/, "");
  // Bun's Transpiler.transformSync returns a string on this Bun (not {code});
  // reading `.code` off it yields undefined and compileModule then chokes on raw TS.
  const stripped = path.endsWith(".ts") ? transpiler.transformSync(readFileSync(path, "utf8")) : undefined;
  // bun-types declares the string return only, so the {code} branch
  // narrows to `never` for tsc; the cast restores the older-Bun shape
  // this runtime check exists for.
  const source = typeof stripped === "string" ? stripped : (stripped as unknown as { code: string }).code;
  return { contents: compile_module(path, source), loader: "js" };
}

/** A `.css` file's text becomes a `registerStyles(source, cssText)` call. */
export function load_css(args: OnLoadArgs): OnLoadResult {
  return { contents: compile_css(args.path.replace(/\?.*$/, "")), loader: "js" };
}

type ExportTarget = string | { [condition: string]: ExportTarget };

function pick(target: ExportTarget | undefined, accepted: Set<string>): string | undefined {
  if (typeof target !== "object") return target;
  for (const [condition, inner] of Object.entries(target)) {
    const found = accepted.has(condition) ? pick(inner, accepted) : undefined;
    if (found) return found;
  }
}

/**
 * `Bun.build` resolves `svelte` from the importer, and in a consumer's project
 * that can be a different registry build, so this pins it to the copy bundled
 * here (registry svelte@5.63.0), under the build's own conditions:
 * `build.onResolve({filter: /^svelte(\/|$)/ }, resolve_svelte(conditions))`.
 */
export function resolve_svelte(conditions: string[]) {
  const manifest_path = Bun.resolveSync("svelte/package.json", import.meta.dir);
  const dir = manifest_path.slice(0, -"package.json".length);
  const exports: Record<string, ExportTarget> = JSON.parse(readFileSync(manifest_path, "utf8")).exports;
  if (!exports["./renderer"]) throw new Error(WRONG_SVELTE);
  const accepted = new Set([...conditions, "import", "default"]);

  return (args: { path: string }) => {
    const target = pick(exports[args.path === "svelte" ? "." : `./${args.path.slice("svelte/".length)}`], accepted);
    return target ? { path: dir + target.slice(2) } : undefined;
  };
}

/** Conditions under which svelte's client entries are picked, in any order. */
const CLIENT_CONDITIONS = ["svelte-custom-renderer", "custom-renderer", "browser", "import", "default"] as const;

/**
 * Svelte is bundled inside this package, but a runtime `onResolve` never sees
 * a bare specifier, so each of svelte's entry points becomes a virtual module
 * re-exporting the copy that resolves from here — the same instance the
 * renderer itself imports. Paths come from the manifest's own `exports` map
 * under the client conditions: `Bun.resolveSync` without them would hand back
 * the server entries (`index-server.js`, the throwing flags module).
 */
function pin_svelte(build: PluginBuilder) {
  let manifest_path: string;
  let manifest: { exports: Record<string, string | Record<string, string>> };
  try {
    manifest_path = Bun.resolveSync("svelte/package.json", import.meta.dir);
    manifest = JSON.parse(readFileSync(manifest_path, "utf8"));
  } catch {
    throw new Error(WRONG_SVELTE);
  }
  const dir = manifest_path.slice(0, -"package.json".length);
  if (!manifest.exports["./renderer"]) throw new Error(WRONG_SVELTE);
  const accepted = new Set<string>(CLIENT_CONDITIONS);

  for (const [key, target] of Object.entries(manifest.exports)) {
    if (typeof target === "string" || Object.keys(target).every((condition) => condition === "types")) continue;
    const picked = pick(target, accepted);
    if (!picked) continue;
    const specifier = key === "." ? "svelte" : `svelte/${key.slice(2)}`;
    const file = dir + picked.slice(2);
    build.module(specifier, () => ({
      contents: `export * from ${JSON.stringify(file)};`,
      loader: "js",
    }));
  }

  // Runtime (non-build) imports DO reach onResolve: pin every svelte
  // specifier to the same client file, so compiled components'
  // `svelte/internal/flags/custom-renderer` and friends never land on the
  // server entries when the process lacks `--conditions=svelte-custom-renderer`.
  const resolve = resolve_svelte([...CLIENT_CONDITIONS]);
  build.onResolve({ filter: /^svelte(\/|$)/ }, (args) => resolve(args));
}

/** Register the plugin with Bun. Safe to call once per process. */
export function quickzshSveltePlugin() {
  return plugin({
    name: "quickzsh-svelte",
    setup(build) {
      pin_svelte(build);
      build.onLoad({ filter: /\.svelte\.[jt]s(\?.*)?$/ }, load_module);
      build.onLoad({ filter: /\.svelte(\?.*)?$/ }, load_svelte);
      build.onLoad({ filter: /\.css(\?.*)?$/ }, load_css);
    },
  });
}

// Registering at import time is the preload contract (see header). Importing
// this module from a test before dynamically importing a `.svelte` file is
// enough; the guard keeps a double registration from throwing in Bun.
try {
  quickzshSveltePlugin();
} catch {
  // Already registered (e.g. also preloaded via bunfig).
}
