/**
 * The `svelte/renderer` host: a shadow tree of plain objects that Svelte
 * believes is the DOM. Following `gpuix-fractalsvelte/src/renderer.ts`, the
 * renderer itself owns no tree — `host/index.ts`'s `createHost` mounts into a
 * root fragment and converts the shadow tree to protocol `UINode`s on flush.
 *
 * Every mutation marks live hosts dirty (batched into one flush per
 * microtask by the host, see `host/index.ts`).
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Resolve a svelte entry (`"."`, `"./renderer"`, …) to its client file,
 * honouring the `svelte-custom-renderer` export condition explicitly. The
 * bare specifiers only resolve client-side when the process was started
 * with `--conditions=svelte-custom-renderer`; under a plain
 * `bun test` they land on the server entry, whose `createRenderer` throws.
 * Resolving through the pinned package's own `exports` map makes the host
 * work regardless of how the process was launched, and the absolute file
 * URL keeps module identity with the copies compiled components import.
 */
export function resolveSvelteEntryUrl(subpath: "." | "./renderer"): string {
  const manifestPath = createRequire(import.meta.url).resolve("svelte/package.json");
  const dir = dirname(manifestPath);
  const exportsMap = JSON.parse(readFileSync(manifestPath, "utf8")).exports as Record<string, any>;
  const accepted = new Set(["svelte-custom-renderer", "custom-renderer", "browser", "import", "default"]);
  const pick = (target: any): string | undefined => {
    if (typeof target === "string") return target;
    if (!target || typeof target !== "object") return undefined;
    for (const [condition, inner] of Object.entries(target)) {
      if (!accepted.has(condition)) continue;
      const found = pick(inner);
      if (found) return found;
    }
    return undefined;
  };
  const target = pick(exportsMap[subpath]);
  if (!target) {
    throw new Error(
      `[quickzsh-svelte] svelte's "${subpath}" export has no client/custom-renderer entry — use the registry svelte pinned here (5.63.0; see ../compile.ts WRONG_SVELTE).`,
    );
  }
  return pathToFileURL(join(dir, target.replace(/^\.\//, ""))).href;
}

// Typed via svelte's own renderer entry (type-only): the runtime object
// is the pinned custom-renderer build resolved above, but its
// createRenderer<Nodes> signature is what types the callbacks below.
const { createRenderer } = (await import(resolveSvelteEntryUrl("./renderer"))) as typeof import("svelte/renderer");

export type ShadowKind = "fragment" | "element" | "text" | "comment";

export interface ShadowNode {
  kind: ShadowKind;
  /** Tag name for elements (`row`, `text`, …), "" otherwise. */
  name: string;
  /** Character data for text/comment nodes, "" otherwise. */
  data: string;
  /** Raw attribute values as Svelte set them (numbers stay numbers). */
  attrs: Record<string, any>;
  /** Event type (as Svelte passed it) -> handlers, in registration order. */
  listeners: Map<string, Array<(event: any) => void>>;
  parent: ShadowNode | null;
  first: ShadowNode | null;
  last: ShadowNode | null;
  prev: ShadowNode | null;
  next: ShadowNode | null;
}

export type Nodes = {
  fragment: ShadowNode;
  element: ShadowNode;
  text: ShadowNode;
  comment: ShadowNode;
};

/** Protocol event props an author may also pass as a camelCase attribute. */
export const EVENT_PROPS = new Set([
  "onClick",
  "onRightClick",
  "onScroll",
  "onHoverStart",
  "onHoverEnd",
  "onChange",
  "onCommit",
  "onClickOutside",
]);

const mutationCallbacks = new Set<() => void>();

/** Hosts subscribe here; returns the unsubscribe. */
export function onMutation(callback: () => void): () => void {
  mutationCallbacks.add(callback);
  return () => {
    mutationCallbacks.delete(callback);
  };
}

function markDirty(): void {
  for (const callback of [...mutationCallbacks]) callback();
}

/** A fresh mount root for `createHost` (one per host instance). */
export function makeRootFragment(): ShadowNode {
  return makeNode("fragment", "", "");
}

function makeNode(kind: ShadowKind, name: string, data: string): ShadowNode {
  return {
    kind,
    name,
    data,
    attrs: {},
    listeners: new Map(),
    parent: null,
    first: null,
    last: null,
    prev: null,
    next: null,
  };
}

function link(parent: ShadowNode, child: ShadowNode, anchor: ShadowNode | null): void {
  child.parent = parent;
  if (anchor == null) {
    child.prev = parent.last;
    child.next = null;
    if (parent.last) parent.last.next = child;
    else parent.first = child;
    parent.last = child;
  } else {
    child.prev = anchor.prev;
    child.next = anchor;
    if (anchor.prev) anchor.prev.next = child;
    else parent.first = child;
    anchor.prev = child;
  }
}

function unlink(child: ShadowNode): void {
  const parent = child.parent;
  if (!parent) return;
  if (child.prev) child.prev.next = child.next;
  else parent.first = child.next;
  if (child.next) child.next.prev = child.prev;
  else parent.last = child.prev;
  child.parent = null;
  child.prev = null;
  child.next = null;
}

function setTextContent(node: ShadowNode, text: string): void {
  // Element textContent semantics: replace all children with one text node.
  for (let c = node.first; c; c = c.next) c.parent = null;
  node.first = node.last = null;
  if (text !== "") {
    const child = makeNode("text", "", text);
    link(node, child, null);
  }
  markDirty();
}

function getTextContent(node: ShadowNode): string {
  if (node.kind === "text" || node.kind === "comment") return node.data;
  let out = "";
  for (let c = node.first; c; c = c.next) out += getTextContent(c);
  return out;
}

/**
 * Set a *property* (not attribute) on an element: `value`, `checked`, and any
 * `setCustomElementData` call. Svelte's custom-renderer path routes
 * `set_value`/`set_checked` through `setAttribute`, but custom-element data
 * and direct prop writes land here; all three are the same write to us.
 */
export function setCustomElementData(el: ShadowNode, prop: string, value: any): void {
  if (value == null) {
    delete el.attrs[prop];
  } else {
    el.attrs[prop] = value;
  }
  markDirty();
}

const isEventPropValue = (key: string, value: any): boolean =>
  typeof value === "function" && (EVENT_PROPS.has(key) || /^on[A-Z]/.test(key));

export const renderer = createRenderer<Nodes>({
  createFragment: () => makeNode("fragment", "", ""),
  createElement: (name) => makeNode("element", name.toLowerCase(), ""),
  createText: (data) => makeNode("text", "", data ?? ""),
  createComment: (data) => makeNode("comment", "", data ?? ""),

  getNodeType: (n) => n.kind,

  getText: (n) => (n.kind === "text" || n.kind === "comment" ? n.data : null),

  getAttribute: (el, name) => {
    const value = el.attrs[name];
    if (value == null) return null;
    // Keep the raw string for `style`: Svelte does read-modify-write on it.
    return typeof value === "string" ? value : String(value);
  },

  setAttribute: (el, key, value) => {
    if (value == null) {
      renderer.removeAttribute(el, key);
      return;
    }
    if (isEventPropValue(key, value)) {
      // `onClick={fn}` written as an attribute: register as the protocol
      // event handler under its own (camelCase) name.
      const handlers = el.listeners.get(key) ?? [];
      if (!handlers.includes(value)) handlers.push(value);
      el.listeners.set(key, handlers);
    } else {
      el.attrs[key] = value;
    }
    markDirty();
  },

  removeAttribute: (el, name) => {
    if (EVENT_PROPS.has(name) && el.listeners.has(name)) {
      el.listeners.delete(name);
    }
    if (!(name in el.attrs)) return;
    delete el.attrs[name];
    markDirty();
  },

  hasAttribute: (el, name) => name in el.attrs || el.listeners.has(name),

  setText: (n, text) => {
    if (n.kind === "comment") {
      n.data = text;
      markDirty();
      return;
    }
    if (n.kind === "element") {
      setTextContent(n, text);
      return;
    }
    n.data = text;
    markDirty();
  },

  getFirstChild: (n) => n.first,
  getLastChild: (n) => n.last,
  getNextSibling: (n) => n.next,
  getParent: (n) => n.parent,

  insert: (parent, n, anchor) => {
    // Fragments are never nested: splat their children (moving them).
    if (n.kind === "fragment") {
      for (let c = n.first, next: ShadowNode | null; c; c = next) {
        next = c.next;
        renderer.insert(parent, c, anchor);
      }
      return;
    }
    if (n.parent) unlink(n); // insert doubles as move
    link(parent, n, anchor ?? null);
    markDirty();
  },

  remove: (n) => {
    unlink(n);
    markDirty();
  },

  addEventListener: (target, type, handler) => {
    const handlers = target.listeners.get(type) ?? [];
    handlers.push(handler);
    target.listeners.set(type, handlers);
    markDirty();
  },

  removeEventListener: (target, type, handler) => {
    const handlers = target.listeners.get(type);
    if (!handlers) return;
    const index = handlers.indexOf(handler);
    if (index !== -1) handlers.splice(index, 1);
    if (handlers.length === 0) target.listeners.delete(type);
    markDirty();
  },
});

// Extension hooks the task contract names explicitly. Svelte's custom-renderer
// path never emits `setCustomElementData` (its `set_value` routes through
// `setAttribute('value', …)`), but prop-style writes and textContent reads
// from component code land here.
Object.assign(renderer as any, {
  setCustomElementData,
  getTextContent,
  setTextContent,
});

export default renderer;
