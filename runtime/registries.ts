/**
 * Neutral registries — themes, menu bar, control, hotkeys.
 *
 * Extracted from `runtime/components/index.ts` (where they were ported from
 * the retired reconciler in quickzsh-main) so the runner, Shell and Themes
 * can all reach them without importing any component: this module imports
 * only `svelte/store` and protocol types — no `.svelte` files, no host.
 * `runtime/components/index.ts` re-exports everything here, so the public
 * API (`setThemes`, `setMenuBar`, `registerControl`, …) is unchanged.
 *
 * Semantics are the reconciler's, unchanged: latest-handler-wins, cleanup
 * unregisters, menu-bar state merges, dispatch returns the handler's reply
 * (the caller — the runner — sends `{type:"ctlReply"}`).
 */
import { writable } from "svelte/store";
import type { Snippet } from "svelte";
import type { MenuBarTheme } from "./protocol.ts";

// ---------------------------------------------------------------------------
// Themes registry (mirror quickzsh-main components/Themes.tsx module state)
// ---------------------------------------------------------------------------

export interface Theme {
  id: string;
  /** Svelte component, rendered with the Themes `transport` prop forwarded. */
  Component: any;
  summary?: string;
  preview?: string | Snippet;
  css?: string;
}

export interface ThemeProblem {
  id: string;
  problem: string;
}

const themesStore = writable<Theme[]>([]);
const problemsStore = writable<ThemeProblem[]>([]);

export function setThemes(themes: Theme[], problems: ThemeProblem[] = []): void {
  themesStore.set(themes);
  problemsStore.set(problems);
}

/** Raw store handles for Themes.svelte ($installedThemes / $problems). */
export const installedThemes = { subscribe: themesStore.subscribe };
export const installedProblems = { subscribe: problemsStore.subscribe };

// ---------------------------------------------------------------------------
// Menu bar (reconciler `menuBar` + `setMenuBar`, ported)
// ---------------------------------------------------------------------------

export interface MenuBarState {
  menuBarIcon: boolean;
  themes: MenuBarTheme[];
}

const menuBarStore = writable<MenuBarState>({ menuBarIcon: true, themes: [] });

export function setMenuBar(changes: Partial<MenuBarState>): void {
  menuBarStore.update((m) => ({ ...m, ...changes }));
}

export function getMenuBar(): MenuBarState {
  let current: MenuBarState = { menuBarIcon: true, themes: [] };
  menuBarStore.subscribe((v) => (current = v))();
  return current;
}

export const menuBar = { subscribe: menuBarStore.subscribe };

// ---------------------------------------------------------------------------
// Control + hotkey registries (reconciler `useControl`/`useHotkeys`, ported)
// ---------------------------------------------------------------------------

export type ControlHandler = (args: string[]) => string | void | Promise<string | void>;

const controls = new Map<string, { current: ControlHandler }>();
const hotkeyHandlers = new Map<string, () => void>();

/**
 * Register `handler` for `surfaceId` (latest wins); returns the cleanup
 * `useControl`'s effect ran. The handler is read through a ref object so a
 * re-rendered closure never needs re-registration.
 */
export function registerControl(surfaceId: string, handler: ControlHandler): () => void {
  const ref = { current: handler };
  controls.set(surfaceId, ref);
  return () => {
    if (controls.get(surfaceId) === ref) controls.delete(surfaceId);
  };
}

/** Latest-handler indirection: callers refresh `ref.current` every render. */
export function controlRef(handler: ControlHandler): { current: ControlHandler } {
  return { current: handler };
}

/** Dispatch a `ctl` to a registered surface; the caller sends the ctlReply. */
export function dispatchControl(
  surfaceId: string,
  args: string[],
): string | void | Promise<string | void> | undefined {
  return controls.get(surfaceId)?.current(args);
}

export function hasControl(surfaceId: string): boolean {
  return controls.has(surfaceId);
}

/** Register hotkey bindings (latest wins per key); returns unregister-all. */
export function registerHotkeys(bindings: Record<string, () => void>): () => void {
  const keys = Object.keys(bindings);
  for (const key of keys) hotkeyHandlers.set(key, bindings[key]!);
  return () => {
    for (const key of keys) {
      if (hotkeyHandlers.get(key) === bindings[key]) hotkeyHandlers.delete(key);
    }
  };
}

/** Fire a registered hotkey. Returns false when nothing holds it. */
export function dispatchHotkey(key: string): boolean {
  const handler = hotkeyHandlers.get(key);
  if (!handler) return false;
  handler();
  return true;
}

export function registeredHotkeys(): string[] {
  return [...hotkeyHandlers.keys()].sort();
}
