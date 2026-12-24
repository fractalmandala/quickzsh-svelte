/**
 * Widgets registry — plain-.ts half of the port of quickzsh-main's
 * `runtime/widgets.tsx` (module state + `setWidgets`/`getWidgets`).
 *
 * Split (deliberate, mirrors `./registries.ts` for themes):
 *  - THIS file is plain .ts: the `LoadedWidget` type and the module-state
 *    registry (`setWidgets`/`getWidgets`/`installedWidgets`), importable by
 *    the runner (`./runner.ts`) without importing any `.svelte` component.
 *  - `./widgets.svelte` is the `Widgets` component (+ `WidgetProblem`
 *    snippet) that renders the registry. Upstream kept both in one .tsx
 *    because the reconciler's renderer allowed it; a `.svelte.ts`/`.ts`
 *    module cannot hold runes auto-subscription patterns the same way, and
 *    the runner must not pull components in just to load widget files.
 *
 * Semantics are upstream's: `setWidgets` replaces the whole list (the runner
 * calls it on every (re)load), `getWidgets` reads the current list.
 */
import { writable } from "svelte/store";
import type { Component } from "svelte";

export interface LoadedWidget {
  name: string;
  /** Svelte component; rendered with the `transport` prop forwarded when the host provides one (see widgets.svelte). */
  Component?: Component<any>;
  problem?: string;
}

const widgetsStore = writable<LoadedWidget[]>([]);

export function setWidgets(widgets: LoadedWidget[]): void {
  widgetsStore.set(widgets);
}

export function getWidgets(): LoadedWidget[] {
  let current: LoadedWidget[] = [];
  widgetsStore.subscribe((v) => (current = v))();
  return current;
}

/** Raw store handle for widgets.svelte ($installedWidgets auto-subscription). */
export const installedWidgets = { subscribe: widgetsStore.subscribe };
