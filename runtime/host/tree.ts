/**
 * Shadow tree -> protocol tree. One conversion pass over the host's root
 * fragment produces the `SurfaceDescriptor[]` the Swift host understands and
 * the `handlerId -> handler` map `dispatch` routes Swift events through.
 *
 * Field order mirrors the old reconciler (`runtime/reconciler.ts` in
 * quickzsh-main): inherited text props, then compiled CSS, then the inline
 * `style`, then explicit attributes — later wins. Containers divert the
 * inherited text props (`color/font/size/weight/letterSpacing/textAlign`)
 * to their descendants instead of carrying them; non-container, non-text
 * elements pass those props down to implicit text children.
 */

import {
  compileInlineStyle,
  hasCssRules,
  isSurfaceCssKey,
  resolveCssForNode,
  splitClassList,
  type CssElementInfo,
} from "../css";
import {
  NODE_TYPES,
  type GenericSurfaceSpec,
  type SurfaceDescriptor,
  type UINode,
} from "../protocol";
import { EVENT_PROPS, type ShadowNode } from "./renderer";

export type EventHandlerFn = (event: HostEvent) => void;

/** What a dispatched Swift event calls. `value` is the payload (slider pos…). */
export interface HostEvent {
  /** Protocol field name, e.g. `"onClick"`. */
  type: string;
  value?: number;
  detail?: number;
  /** Present so Svelte handlers that call these do not throw. */
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

const NODE_TAGS = new Set<string>(NODE_TYPES);
const CONTAINER_TAGS = new Set(["row", "column", "box", "stack"]);
const INHERITED_TEXT_PROPS = ["color", "font", "size", "weight", "letterSpacing", "textAlign"] as const;
const INHERITED_TEXT_SET = new Set<string>(INHERITED_TEXT_PROPS);
const SURFACE_CONTAINER_PROPS = new Set([
  "padding",
  "paddingX",
  "paddingY",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "gap",
  "align",
  "justify",
  "gradient",
  "gradientDirection",
  "opacity",
]);

/** Svelte event type / camelCase prop -> protocol field. */
const EVENT_FIELD_BY_TYPE: Record<string, string> = {
  click: "onClick",
  contextmenu: "onRightClick",
  rightclick: "onRightClick",
  scroll: "onScroll",
  wheel: "onScroll",
  mouseenter: "onHoverStart",
  pointerenter: "onHoverStart",
  hoverstart: "onHoverStart",
  mouseleave: "onHoverEnd",
  pointerleave: "onHoverEnd",
  hoverend: "onHoverEnd",
  change: "onChange",
  input: "onChange",
  commit: "onCommit",
  clickoutside: "onClickOutside",
};

/** Shorthands the old primitives normalised (`p`, `px`, `w`, `bg`, `r` …). */
const ATTR_ALIASES: Record<string, string> = {
  p: "padding",
  px: "paddingX",
  py: "paddingY",
  w: "width",
  h: "height",
  bg: "background",
  r: "radius",
  className: "class",
};

const NUMERIC_FIELDS = new Set([
  "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "flex",
  "padding", "paddingX", "paddingY", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "gap", "x", "y", "top", "left", "right", "bottom", "borderWidth", "radius", "earRadius",
  "opacity", "scale", "rotation", "offsetX", "offsetY", "delay", "animateDuration",
  "letterSpacing", "size", "diameter", "value", "baseHeight", "hoverHeight", "knobSize",
  "strokeWidth", "progress", "strokeStart", "strokeEnd", "shadowRadius", "shadowOpacity", "shadowOffsetY",
]);

const warnedTags = new Set<string>();

function warnTag(tag: string): void {
  if (warnedTags.has(tag)) return;
  warnedTags.add(tag);
  console.warn(
    `[quickzsh-svelte] <${tag}> is not a protocol node type (${NODE_TYPES.join(", ")}) — rendering it as <box>.`,
  );
}

interface ConvNode {
  tag: string;
  fields: Record<string, any>;
  children: ConvNode[];
}

type Inherited = Record<string, any> | null;

function extractInherited(source: Record<string, any>, base: Inherited): Inherited {
  let next: Inherited = null;
  for (const key of INHERITED_TEXT_PROPS) {
    if (source[key] !== undefined) {
      if (!next) next = base ? { ...base } : {};
      next[key] = source[key];
    }
  }
  return next ?? base;
}

function descendantText(node: ShadowNode): string {
  if (node.kind === "text") return node.data;
  if (node.kind !== "element" && node.kind !== "fragment") return "";
  let out = "";
  for (let c = node.first; c; c = c.next) out += descendantText(c);
  return out;
}

function implicitTextNode(
  text: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  cssActive: boolean,
): UINode {
  const node: Record<string, any> = { type: "text", size: 13, weight: "medium", tabular: true };
  if (inherited) {
    for (const k in inherited) if (inherited[k] !== undefined) node[k] = inherited[k];
  }
  if (cssActive) {
    const css = resolveCssForNode("text", undefined, undefined, ancestors);
    for (const k in css) if (css[k] !== undefined) node[k] = css[k];
  }
  node.text = text;
  return node as UINode;
}

export interface ConvertOptions {
  /** Spec for the default surface wrapping stray top-level nodes. */
  surface?: GenericSurfaceSpec;
  /** Id of the default surface (`surfaceId` alias accepted). */
  id?: string;
}

export interface ConvertedTree {
  surfaces: SurfaceDescriptor[];
  handlers: Map<string, EventHandlerFn>;
}

export class TreeConverter {
  handlers = new Map<string, EventHandlerFn>();

  convert(root: ShadowNode, options: ConvertOptions = {}): ConvertedTree {
    this.handlers = new Map();
    const cssActive = hasCssRules();
    const top = this.convertChildren(root, null, [], "root", cssActive, true);

    const surfaces: SurfaceDescriptor[] = [];
    const usedIds = new Set<string>();
    const stray: UINode[] = [];

    const allocateId = (explicit?: string): string => {
      const base = explicit || options.id || "surface";
      if (!usedIds.has(base)) {
        usedIds.add(base);
        return base;
      }
      let idx = 2;
      while (usedIds.has(`${base}-${idx}`)) idx++;
      const next = `${base}-${idx}`;
      usedIds.add(next);
      return next;
    };

    const collect = (nodes: ConvNode[]): void => {
      for (const n of nodes) {
        if (n.tag === "surface") {
          surfaces.push(...this.surfaceDescriptors(n, allocateId));
          continue;
        }
        collect(n.children);
      }
    };

    // Top-level `surface` elements become descriptors; their subtrees are
    // consumed there. Anything else at the top level is stray until collected
    // into the default surface — but a stray `surface` nested inside a plain
    // root element is still extracted (old `collectSurfaces` recursed).
    const strayConv: ConvNode[] = [];
    for (const n of top) {
      if (n.tag === "surface") surfaces.push(...this.surfaceDescriptors(n, allocateId));
      else strayConv.push(n);
    }
    collect(strayConv);
    for (const n of strayConv) {
      if (n.tag !== "surface") stray.push(this.stripSurfaces(n));
    }

    if (stray.length > 0) {
      surfaces.push({
        kind: "surface",
        id: allocateId(options.id),
        surface: { ...(options.surface ?? {}) },
        root: toRoot(stray),
      });
    }
    // No stray nodes and no surfaces: still own one (empty) surface so a
    // commit/mount is observable; `root` stays undefined when empty.
    if (surfaces.length === 0) {
      surfaces.push({
        kind: "surface",
        id: allocateId(options.id),
        surface: { ...(options.surface ?? {}) },
      });
    }
    return { surfaces, handlers: this.handlers };
  }

  /**
   * A node as a plain UINode. Nested `surface` children are spliced out
   * (they became their own descriptors in `collect`); their children stay.
   */
  private stripSurfaces(node: ConvNode): UINode {
    const out: Record<string, any> = { ...node.fields };
    const children = this.stripChildren(node.children);
    if (children.length > 0) out.children = children;
    return out as UINode;
  }

  private stripChildren(nodes: ConvNode[]): UINode[] {
    const out: UINode[] = [];
    for (const n of nodes) {
      if (n.tag === "surface") out.push(...this.stripChildren(n.children));
      else out.push(this.stripSurfaces(n));
    }
    return out;
  }

  /** `surface` descendants of `nodes`, in document order; does not descend into a found surface (its own nested surfaces are handled when its descriptor is built). */
  private collectNestedSurfaces(nodes: ConvNode[], out: ConvNode[] = []): ConvNode[] {
    for (const n of nodes) {
      if (n.tag === "surface") out.push(n);
      else this.collectNestedSurfaces(n.children, out);
    }
    return out;
  }

  /** Strip `surface` subtrees out entirely (unlike `stripChildren`, which splices their children in): they become their own descriptors. Returns how many were stripped. */
  private stripChildrenDroppingSurfaces(nodes: ConvNode[]): { out: UINode[]; stripped: number } {
    const out: UINode[] = [];
    let stripped = 0;
    for (const n of nodes) {
      if (n.tag === "surface") {
        stripped++;
        continue;
      }
      const fields: Record<string, any> = { ...n.fields };
      const inner = this.stripChildrenDroppingSurfaces(n.children);
      stripped += inner.stripped;
      if (inner.out.length > 0) fields.children = inner.out;
      out.push(fields as UINode);
    }
    return { out, stripped };
  }

  /**
   * Descriptors for a `surface` node and any `surface`s nested inside it.
   *
   * A nested surface is lifted to its own descriptor (its own id/spec) and
   * stripped out of this node's root. This node's descriptor is then PRUNED
   * only when stripping left its root empty (no children and no text
   * content, recursively) — the Pill-wrap case, where an always-on Pill
   * frame (id = theme/widget name) would otherwise survive as an empty
   * duplicate beside the theme/widget's own surface. A surface that was
   * empty for any other reason (`stripped === 0`), and a frame wrapping
   * real content, is preserved unchanged.
   */
  private surfaceDescriptors(node: ConvNode, allocateId: (explicit?: string) => string, inheritedId?: string): SurfaceDescriptor[] {
    const surface: Record<string, any> = {};
    const container: Record<string, any> = {};
    let hasContainer = false;
    for (const key in node.fields) {
      if (key === "id") continue;
      const value = node.fields[key];
      if (value === undefined) continue;
      if (SURFACE_CONTAINER_PROPS.has(key)) {
        container[key] = value;
        hasContainer = true;
      } else if (isSurfaceCssKey(key) || key === "onClickOutside") {
        if (key === "blur" && value === "") continue;
        surface[key] = value;
      }
    }
    const nested = this.collectNestedSurfaces(node.children);
    const { out: children, stripped } = this.stripChildrenDroppingSurfaces(node.children);
    const rootNode = hasContainer
      ? ({
          type: "column",
          ...container,
          ...(children.length > 0 ? { children } : {}),
        } as UINode)
      : toRoot(children);
    const out: SurfaceDescriptor[] = [];
    const pruned = stripped > 0 && effectivelyEmpty(rootNode);
    // Allocate this node's id only if it survives: a pruned Pill must not
    // consume the id its lifted nested surface inherits below.
    if (!pruned) {
      out.push({ kind: "surface", id: allocateId(node.fields.id ?? inheritedId), surface: surface as GenericSurfaceSpec, root: rootNode });
    }
    // A nested surface with no id of its own inherits a PRUNED parent's id
    // (e.g. Welcome's id-less Card surface inside the `welcome` Pill keeps
    // reading as `welcome`); a kept parent's nested surfaces keep the
    // usual fallback.
    const nestedFallback = pruned ? (node.fields.id ?? inheritedId) : undefined;
    for (const n of nested) out.push(...this.surfaceDescriptors(n, allocateId, nestedFallback));
    return out;
  }

  /**
   * Convert an element's shadow children. Returns ConvNodes for elements and
   * (for non-text parents) implicit text nodes as `__implicit` conv nodes.
   */
  private convertChildren(
    parent: ShadowNode,
    inherited: Inherited,
    ancestors: CssElementInfo[],
    path: string,
    cssActive: boolean,
    topLevel = false,
  ): ConvNode[] {
    const shadowChildren: ShadowNode[] = [];
    for (let c = parent.first; c; c = c.next) shadowChildren.push(c);
    const hasElements = shadowChildren.some((c) => c.kind === "element");

    const out: ConvNode[] = [];
    // Sibling index counts elements + non-blank text, like the old raw list.
    let index = 0;
    for (const child of shadowChildren) {
      if (child.kind === "comment") continue;
      if (child.kind === "fragment") {
        // Defensive: fragments below the root are splatted at insert time.
        out.push(...this.convertChildren(child, inherited, ancestors, path, cssActive, topLevel));
        continue;
      }
      if (child.kind === "text") {
        if (child.data.trim() === "") continue;
        const text = hasElements ? child.data.trim() : child.data;
        if (!text) continue;
        const node = implicitTextNode(text, inherited, ancestors, cssActive);
        out.push({ tag: "__implicit", fields: node as Record<string, any>, children: [] });
        index++;
        continue;
      }
      out.push(this.convertElement(child, inherited, ancestors, `${path}/${index}`, cssActive));
      index++;
    }
    return out;
  }

  private convertElement(
    el: ShadowNode,
    inherited: Inherited,
    ancestors: CssElementInfo[],
    path: string,
    cssActive: boolean,
  ): ConvNode {
    const rawTag = el.name.toLowerCase();
    const isSurface = rawTag === "surface";
    let tag = rawTag;
    if (!isSurface && !NODE_TAGS.has(tag)) {
      warnTag(tag);
      tag = "box";
    }

    const attrs = el.attrs;
    const classRaw = [attrs.class, attrs.className].filter((v) => typeof v === "string" && v).join(" ");
    const classes = splitClassList(classRaw || undefined);
    const idAttr = typeof attrs.id === "string" ? attrs.id : undefined;
    const isContainer = CONTAINER_TAGS.has(tag) || isSurface;
    const isTextLike = tag === "text" || tag === "marquee";

    const fields: Record<string, any> = { type: tag };
    let nextInherited: Inherited = inherited;
    let inheritedCloned = false;
    const divert = (key: string, value: any) => {
      if (!inheritedCloned) {
        nextInherited = nextInherited ? { ...nextInherited } : {};
        inheritedCloned = true;
      }
      nextInherited![key] = value;
    };
    const applyProp = (key: string, value: any) => {
      if (value === undefined) return;
      if (isContainer && INHERITED_TEXT_SET.has(key)) divert(key, value);
      else fields[key] = value;
    };

    if (inherited && isTextLike) {
      for (const k in inherited) if (inherited[k] !== undefined) fields[k] = inherited[k];
    }

    if (cssActive) {
      const cssProps = resolveCssForNode(tag, idAttr, undefined, ancestors, classes);
      for (const k in cssProps) applyProp(k, cssProps[k]);
    }

    // Inline `style`: text goes through the curated compiler; an object is
    // taken as already-compiled protocol fields.
    const styleAttr = attrs.style;
    if (typeof styleAttr === "string" && styleAttr.trim()) {
      const inline = compileInlineStyle(styleAttr);
      for (const k in inline) applyProp(k, inline[k]);
    } else if (styleAttr && typeof styleAttr === "object") {
      for (const k in styleAttr) applyProp(k, styleAttr[k]);
    }

    const hostPath = `${path}:${tag}`;
    for (const key in attrs) {
      if (key === "class" || key === "className" || key === "style" || key === "children") continue;
      let value = attrs[key];
      if (value === undefined) continue;
      if (key === "key") {
        fields.key = String(value);
        continue;
      }
      const field = ATTR_ALIASES[key] ?? key;
      if (EVENT_PROPS.has(field) && typeof value === "string") {
        fields[field] = value; // an explicit handler id
        continue;
      }
      if (EVENT_PROPS.has(field) && typeof value === "function") continue; // in listeners
      if (value === "") value = true;
      if (typeof value === "string" && NUMERIC_FIELDS.has(field)) {
        const n = Number(value);
        if (value.trim() !== "" && Number.isFinite(n)) value = n;
      }
      if ((field === "hover" || field === "press") && fields[field] && typeof value === "object") {
        fields[field] = { ...fields[field], ...value };
      } else {
        applyProp(field, value);
      }
    }

    // Event listeners -> protocol handler ids.
    for (const [type, handlers] of el.listeners) {
      if (handlers.length === 0) continue;
      const field = EVENT_PROPS.has(type) ? type : EVENT_FIELD_BY_TYPE[type.toLowerCase()];
      if (!field) continue;
      if (fields[field] !== undefined) continue; // first registration wins
      const handlerId = `${hostPath}:${field}`;
      fields[field] = handlerId;
      const handler = handlers[0]!;
      this.handlers.set(handlerId, handler);
    }

    if (!isContainer && !isSurface && !isTextLike) {
      nextInherited = extractInherited(fields, nextInherited);
    }

    if (isTextLike) {
      fields.text = descendantText(el);
      return { tag, fields, children: [] };
    }

    const childAncestors = cssActive ? [...ancestors, { tag, id: idAttr, classes }] : ancestors;
    const children = this.convertChildren(el, nextInherited, childAncestors, path, cssActive);
    return { tag, fields, children };
  }
}

/** True when the subtree carries no children and no text content, recursively. */
function effectivelyEmpty(node: UINode | undefined): boolean {
  if (!node) return true;
  if (node.text) return false;
  return (node.children ?? []).every((c) => effectivelyEmpty(c));
}

function toRoot(nodes: UINode[]): UINode | undefined {
  if (nodes.length === 0) return undefined;
  if (nodes.length === 1) {
    const only = nodes[0]!;
    const positioned =
      only.position === "absolute" ||
      only.x !== undefined ||
      only.y !== undefined ||
      only.left !== undefined ||
      only.top !== undefined ||
      only.right !== undefined ||
      only.bottom !== undefined;
    if (!positioned) return only;
    return { type: "box", children: [only] };
  }
  return { type: "column", children: nodes };
}
