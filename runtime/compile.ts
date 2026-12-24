/**
 * Compiler wiring, adapted from `gpuix-fractalsvelte/src/compile.ts`.
 *
 * `experimental.customRenderer` makes the compiler emit
 * `import $renderer from '<RENDERER_MODULE>'` and wrap the component in
 * `$.push_renderer($renderer)`. `RENDERER_MODULE` is baked into every compiled
 * component, so it must resolve from the `.svelte` file's own location: the
 * default is this package's `host/index.ts` by absolute path, overridable with
 * `QUICKZSH_SVELTE_RENDERER` for files outside this tree.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Parser, type Node as AcornNode } from "acorn";
import { compile, compileModule } from "svelte/compiler";

/** Directory of this file (`runtime/`), for the default renderer path. */
const RUNTIME_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * The specifier compiled components import their renderer from. Env override:
 * `QUICKZSH_SVELTE_RENDERER` (e.g. a package specifier in a consumer project).
 */
export const RENDERER_MODULE =
  process.env.QUICKZSH_SVELTE_RENDERER || join(RUNTIME_DIR, "host", "index.ts");

/** Specifier the generated `.css` modules import `registerStyles` from. */
export const CSS_BRIDGE_MODULE =
  process.env.QUICKZSH_SVELTE_CSS_BRIDGE || join(RUNTIME_DIR, "css-bridge.ts");

/**
 * Custom renderers ship in registry svelte from 5.59 onwards; this package
 * pins svelte@5.63.0 exactly. The loaders check for the API itself rather
 * than the version number.
 */
export const WRONG_SVELTE =
  "[quickzsh-svelte] svelte resolved to a build without the custom-renderer API. Use the registry svelte pinned in this package (svelte@5.63.0, custom renderers are in svelte>=5.59) — remove svelte from your own dependencies and reinstall.";

/** The only nodes that carry a module specifier; a string that merely looks like one does not. */
const SPECIFIER_NODES = new Set([
  "ImportDeclaration",
  "ImportExpression",
  "ExportAllDeclaration",
  "ExportNamedDeclaration",
]);

/** A specifier that can carry a `?v=N` cache-buster: a bare one can't, and a package is not being edited. */
const BUSTED = /\.(?:svelte|css)$/;

type SpecifierNode = AcornNode & { source?: (AcornNode & { type: string; value: unknown }) | null };

/** The same compiled component JS, with every child `.svelte` or `.css` specifier carrying the `?v=N` cache-buster. */
function bust_child_specifiers(code: string, query: string): string {
  const closing_quotes: number[] = [];

  function scan(node: AcornNode) {
    const source = SPECIFIER_NODES.has(node.type) ? (node as SpecifierNode).source : undefined;
    if (source?.type === "Literal") {
      const value = String(source.value);
      if (BUSTED.test(value) && /^(\.|\/|file:)/.test(value)) closing_quotes.push(source.end - 1);
    }

    for (const key in node) {
      const child = (node as unknown as Record<string, unknown>)[key];
      if (Array.isArray(child)) {
        for (const item of child) if ((item as AcornNode | null)?.type) scan(item as AcornNode);
      } else if ((child as AcornNode | null)?.type) {
        scan(child as AcornNode);
      }
    }
  }

  scan(Parser.parse(code, { ecmaVersion: "latest", sourceType: "module" }));

  // Back to front, so a splice never shifts an offset still to come.
  let out = code;
  for (const at of closing_quotes.sort((a, b) => b - a)) {
    out = out.slice(0, at) + query + out.slice(at);
  }
  return out;
}

/**
 * Compiles the `.svelte` file at `path` to client JS for the host renderer;
 * `query` is the `?v=N` cache-buster a hot reload appends, if any.
 *
 * `async: true` matches gpuix: a `pending`/`failed` snippet in a
 * `<svelte:boundary>` crashes the compiler without it.
 */
export function compile_svelte(path: string, query?: string): string {
  const source = readFileSync(path, "utf8");
  let code: string;
  try {
    const out = compile(source, {
      filename: path,
      generate: "client",
      runes: true,
      modernAst: true,
      experimental: { customRenderer: RENDERER_MODULE, async: true },
      // `{@const}` deprecation is new in svelte 5.63; migrating those tags is
      // a separate pass (svelte.config.js filters it for svelte-check too).
      warningFilter: (warning) => warning.code !== "const_tag_deprecated",
    });
    for (const warning of out.warnings) {
      console.warn(`[quickzsh-svelte] ${path}: ${warning.message}`);
    }
    code = out.js.code;
  } catch (error) {
    throw new Error(
      `[quickzsh-svelte] failed to compile ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // Propagate the cache-buster to child components, or a reload would
  // re-instantiate the root against stale children.
  return query ? bust_child_specifiers(code, query) : code;
}

/**
 * A `.svelte.ts` module has runes but no template, so it needs neither the
 * renderer import nor a cache-buster: it is loaded once and shared, which is
 * what lets its state outlive a hot remount. `source` is passed in when a
 * loader has already stripped the types, since `compileModule` does not.
 */
export function compile_module(path: string, source: string = readFileSync(path, "utf8")): string {
  const { js, warnings } = compileModule(source, { filename: path, generate: "client" });

  for (const warning of warnings) {
    console.warn(`[quickzsh-svelte] ${path}: ${warning.message}`);
  }

  return js.code;
}

/** Compiles a `.css` file at `path` to a module registering its rules with the host. */
export function compile_css(path: string): string {
  // Lazy import keeps the bridge out of the compiler's module graph at load
  // time in contexts that only compile components; the generated code is a
  // plain string either way.
  const cssText = readFileSync(path, "utf8");
  return (
    `import { registerStyles as $registerStyles } from ${JSON.stringify(CSS_BRIDGE_MODULE)};\n` +
    `$registerStyles(${JSON.stringify(path)}, ${JSON.stringify(cssText)});\n`
  );
}
