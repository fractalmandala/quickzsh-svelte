/**
 * Bridge between stylesheet files and the host CSS compiler (`css.ts`).
 *
 * There are exactly two kinds of stylesheet in v1 (owner decision 3):
 *  - the ONE global sheet, `runtime/styles/global.css`, for classes used
 *    across components — registered under source `"global"`;
 *  - one sibling `<Name>.css` next to each `<Name>.svelte`, registered under
 *    that file's path when the component module imports it.
 *
 * `registerStyles(source, cssText, scope?)` is the runtime entry point both
 * use: it feeds the curated compiler in `css.ts` and notifies live hosts so
 * they restyle (and re-flush) on the next microtask. `scope` is recorded by
 * the compiler but unused for matching in v1 — no `<style>`-block scoping.
 *
 * The Bun plugin compiles a `.css` import to a tiny module that calls
 * `registerStyles` at import time (see `compileCssModule`).
 */

import { registerStyles as registerCompiledStyles, unregisterStyles, getCssVersion } from "./css";
import type { RuntimeMessage } from "./protocol";

/** Source key of the one global stylesheet. */
export const GLOBAL_STYLES_SOURCE = "global";

/** Live hosts to prod after a (re)registration changed the active sheet. */
const restyleCallbacks = new Set<() => void>();

/** Hosts subscribe here (from `host/index.ts`); returns the unsubscribe. */
export function onStylesChanged(callback: () => void): () => void {
  restyleCallbacks.add(callback);
  return () => {
    restyleCallbacks.delete(callback);
  };
}

function notifyStylesChanged(): void {
  for (const callback of [...restyleCallbacks]) callback();
}

/**
 * Feed `cssText` to the curated compiler under `source` (a path or a logical
 * name like `"global"`), replacing any previous text for that source, then
 * prod every live host to restyle. Bumps the css version via `css.ts`.
 */
export function registerStyles(source: string, cssText: string, scope?: string): void {
  const before = getCssVersion();
  registerCompiledStyles(source, cssText, scope);
  if (getCssVersion() !== before) notifyStylesChanged();
}

/** Register the global sheet (`runtime/styles/global.css` contents). */
export function registerGlobalStyles(cssText: string): void {
  registerStyles(GLOBAL_STYLES_SOURCE, cssText);
}

/** Drop a registered stylesheet and prod live hosts to restyle. */
export function unregisterRegisteredStyles(source: string): void {
  const before = getCssVersion();
  unregisterStyles(source);
  if (getCssVersion() !== before) notifyStylesChanged();
}

/**
 * The JS module a `.css` file compiles to: registers itself at import time.
 * `bridgeModule` is the specifier the generated import uses (the plugin
 * passes an absolute path so it resolves from any widget file).
 */
export function compileCssModule(source: string, cssText: string, bridgeModule: string): string {
  return (
    `import { registerStyles as $registerStyles } from ${JSON.stringify(bridgeModule)};\n` +
    `$registerStyles(${JSON.stringify(source)}, ${JSON.stringify(cssText)});\n`
  );
}

/** Re-exported for hosts that only want the bridge. */
export type { RuntimeMessage };
