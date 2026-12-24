/**
 * builder — fluent NodeBuilder API, ported from quickzsh-main/runtime/builder.ts
 * (432 lines) to plain .ts for the Svelte runtime.
 *
 * Upstream problem: upstream builders wrap JSX components (`make(Pill, …)`,
 * `make(Row, …)`), and the custom renderer here cannot instantiate a component
 * from a plain .ts module. So this port keeps the *fluent API identical* (same
 * class, same method names/signatures, same factories) but NodeBuilder builds
 * protocol `UINode` trees directly (`runtime/protocol.ts` shapes):
 *
 *   row(text("hi").bold()).gap(8).build()        -> UINode
 *   row(...).buildTree()                          -> { node, handlers }
 *   pill(text("hi")).toSurfaceDescriptor("bar")   -> { descriptor, handlers }
 *
 * Boundaries (documented honestly, not silently dropped):
 * - Handler functions cannot live in a protocol tree (its fields are string
 *   ids), so `build()` replaces each callback prop with a *path-based handler
 *   id* — the same scheme host/tree.ts mints (`root/0:box:onClick`: root
 *   element path, tag, protocol field). `buildTree()`/`toSurfaceDescriptor()`
 *   also return the `Map<handlerId, fn>` to dispatch through; `build()` alone
 *   discards that map, so call `buildTree()` once and keep both halves if you
 *   need to dispatch. Value handlers (onScroll/onChange/onCommit) are wrapped
 *   to unwrap the host event (`e.value ?? e.detail ?? 0`, plus a bare number),
 *   exactly as the primitives' .svelte wrappers do; other handlers ignore the
 *   event. These ids are compatible with the host map shape but there is no
 *   host instance behind a builder tree — dispatching is the caller's map.
 * - `surface`/`overlay`/`pill`/`card` are surface-level builders. At the root,
 *   `toSurfaceDescriptor()` produces the commitment-ready `SurfaceDescriptor`
 *   (surface-spec keys split out, container props wrapping the root — the
 *   host/tree.ts `toSurfaceDescriptor` rules). `build()` on them returns just
 *   the inner root node (row/column/children) and surface-only fields (blur,
 *   anchor, level…) exist only on the descriptor. Nesting a surface-level
 *   builder *inside* a node builder expands it to its container node only —
 *   a single UINode tree cannot hold a second surface, so its surface spec is
 *   dropped there (use `toSurfaceDescriptor()` at the root).
 * - Kit factories reproduce `runtime/components/Kit.svelte`'s resolution
 *   (`resolveKitSurface`, ring/bar/badge defaults) in plain .ts, reading the
 *   same css.ts sheet. Two upstream inputs approximated as in Kit.svelte:
 *   ancestor-aware descendant CSS resolves against the builder ancestors (the
 *   .svelte port pre-resolves with none), and there is no widget-scope id, so
 *   the effective CSS id is the builder's own `id` (undefined outside a widget
 *   scope upstream, as in Kit.svelte without a provider).
 * - Plain-node `className` (`.cls()`) is consumed by css.ts resolution during
 *   build, like the host converter — protocol nodes carry no class field.
 *   Descendant-scoped rules see builder ancestors; inherited text props are
 *   diverted through containers to text descendants, mirroring host/tree.ts.
 * - Normalization (shorthand fill p/px/py/w/h/bg/r/class, visual-patch aliases
 *   bg/r/x/y/rotate, hover/press/enter/exit, Surface at/glass) is ported here
 *   from upstream primitives.ts. The primitives' .svelte files carry their own
 *   copies and are untouched — duplication noted; this module is the .ts home.
 * - Additions vs upstream (documented, superset only): `segmented()` factory
 *   and `onChange()`/`onCommit()` fluent methods (upstream builder.ts has
 *   neither; the Segmented/Slider primitives + protocol fields exist in both).
 */
import {
  getThemeNumber,
  getThemeVar,
  hasCssRules,
  isSurfaceCssKey,
  resolveCssForNode,
  type CssElementInfo,
} from "./css.ts";
import { ANCHORS } from "./protocol.ts";
import type {
  AlignMode,
  Anchor,
  AnimateMode,
  BlurMaterial,
  ClickThroughMode,
  Color,
  CoordValue,
  FontWeight,
  GenericSurfaceSpec,
  JustifyMode,
  NodeType,
  ScreenTarget,
  SpringSpec,
  SurfaceDescriptor,
  SurfaceLevel,
  TransitionPreset,
  UINode,
} from "./protocol.ts";

export type AtPosition = Anchor | [CoordValue, CoordValue];

export type VisualPatchInput = {
  opacity?: number;
  scale?: number;
  rotation?: number;
  rotate?: number;
  x?: number;
  y?: number;
  offsetX?: number;
  offsetY?: number;
  bg?: Color;
  background?: Color;
  borderColor?: Color;
  r?: number;
  radius?: number;
};

export interface ShorthandStyle {
  className?: string;
  class?: string;
  p?: number;
  px?: number;
  py?: number;
  w?: number;
  h?: number;
  bg?: Color;
  r?: number;
}

/** Anything a container factory may be given as a child. */
export type BuilderChild = NodeBuilder | string | number | boolean | null | undefined | BuilderChild[];

/** Dispatchable handler in a buildTree()/toSurfaceDescriptor() map. */
export type BuilderHandler = (event: any) => void;

export interface BuiltTree {
  node: UINode;
  handlers: Map<string, BuilderHandler>;
}

export interface BuiltSurface {
  descriptor: SurfaceDescriptor;
  handlers: Map<string, BuilderHandler>;
}

/** Builder-internal kinds: protocol node types plus the expansions. */
export type BuilderKind = NodeType | "surface" | "overlay" | "pill" | "card" | "ring" | "bar" | "badge" | "fragment";

// ---------------------------------------------------------------------------
// Normalization — ported from quickzsh-main/runtime/primitives.ts
// ---------------------------------------------------------------------------

export function normalizeVisualPatch(patch?: VisualPatchInput): Record<string, any> | undefined {
  if (!patch) return undefined;
  const out: Record<string, any> = {};
  if (patch.opacity !== undefined) out.opacity = patch.opacity;
  if (patch.scale !== undefined) out.scale = patch.scale;
  if (patch.rotation !== undefined || patch.rotate !== undefined) out.rotation = patch.rotation ?? patch.rotate;
  if (patch.offsetX !== undefined || patch.x !== undefined) out.offsetX = patch.offsetX ?? patch.x;
  if (patch.offsetY !== undefined || patch.y !== undefined) out.offsetY = patch.offsetY ?? patch.y;
  if (patch.background !== undefined || patch.bg !== undefined) out.background = patch.background ?? patch.bg;
  if (patch.borderColor !== undefined) out.borderColor = patch.borderColor;
  if (patch.radius !== undefined || patch.r !== undefined) out.radius = patch.radius ?? patch.r;
  return out;
}

export function normalizeTransition(spec: any): any {
  return typeof spec === "object" && spec !== null ? normalizeVisualPatch(spec) : spec;
}

/**
 * Shorthand aliases only fill a longhand that was not given explicitly;
 * hover/press/enter/exit patches take their alias keys onto protocol names.
 * Faithful port of upstream `normalizeStyleProps`.
 */
export function normalizeStyleProps(props: Record<string, any>): Record<string, any> {
  if (
    props.class === undefined &&
    props.p === undefined &&
    props.px === undefined &&
    props.py === undefined &&
    props.w === undefined &&
    props.h === undefined &&
    props.bg === undefined &&
    props.r === undefined &&
    props.hover === undefined &&
    props.press === undefined &&
    props.enter === undefined &&
    props.exit === undefined
  ) {
    return props;
  }
  const out: Record<string, any> = {};
  for (const key in props) {
    if (key === "class" || key === "p" || key === "px" || key === "py" || key === "w" || key === "h" || key === "bg" || key === "r") {
      continue;
    }
    out[key] = props[key];
  }
  if (props.class !== undefined) {
    out.className = out.className ? `${props.class} ${out.className}` : props.class;
  }
  if (props.p !== undefined && out.padding === undefined) out.padding = props.p;
  if (props.px !== undefined && out.paddingX === undefined) out.paddingX = props.px;
  if (props.py !== undefined && out.paddingY === undefined) out.paddingY = props.py;
  if (props.w !== undefined && out.width === undefined) out.width = props.w;
  if (props.h !== undefined && out.height === undefined) out.height = props.h;
  if (props.bg !== undefined && out.background === undefined) out.background = props.bg;
  if (props.r !== undefined && out.radius === undefined) out.radius = props.r;
  if (out.hover) out.hover = normalizeVisualPatch(out.hover);
  if (out.press) out.press = normalizeVisualPatch(out.press);
  if (out.enter) out.enter = normalizeTransition(out.enter);
  if (out.exit) out.exit = normalizeTransition(out.exit);
  return out;
}

/**
 * Faithful port of upstream `normalizeSurfaceProps`, with the same deviation
 * as Surface.svelte/Kit.svelte: `glass: false` omits `blur` instead of the
 * upstream `blur: ""` (the host reads "" as `true`).
 */
export function normalizeSurfaceProps(props: Record<string, any>): Record<string, any> {
  const base = normalizeStyleProps(props);
  const anchor = base.anchor ?? base.at;
  if (typeof anchor === "string" && !(ANCHORS as readonly string[]).includes(anchor)) {
    throw new Error(`"${anchor}" isn't a position. Use ${ANCHORS.join(", ")}, or [x, y].`);
  }
  if (base.at === undefined && base.glass === undefined) return base;
  const out: Record<string, any> = {};
  for (const key in base) {
    if (key === "at" || key === "glass") continue;
    out[key] = base[key];
  }
  const at = base.at;
  if (typeof at === "string" && out.anchor === undefined) {
    out.anchor = at;
  } else if (Array.isArray(at)) {
    if (out.x === undefined) out.x = at[0];
    if (out.y === undefined) out.y = at[1];
  }
  const glass = base.glass;
  if (glass !== undefined && out.blur === undefined) {
    if (glass === false) {
      // omitted — see header
    } else if (glass === true) {
      out.blur = "hud";
      if (out.shadow === undefined) out.shadow = true;
    } else if (typeof glass === "string") {
      out.blur = glass;
      if (out.shadow === undefined) out.shadow = true;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Kit resolution — port of runtime/components/Kit.svelte resolveKitSurface
// ---------------------------------------------------------------------------

function pickDefined<T>(...values: (T | undefined)[]): T | undefined {
  for (const v of values) {
    if (v !== undefined) return v;
  }
  return undefined;
}

function resolveKitSurface(role: "pill" | "card", props: Record<string, any>, ancestors: CssElementInfo[]) {
  const {
    id,
    glass,
    blur,
    shadow,
    radius,
    r,
    draggable,
    padding,
    p,
    paddingX,
    px,
    paddingY,
    py,
    paddingTop,
    paddingRight,
    paddingBottom,
    paddingLeft,
    gap,
    align,
    justify,
    borderColor,
    borderWidth,
    gradient,
    gradientDirection,
    opacity,
    hover,
    press,
    animate,
    animateDuration,
    delay,
    className,
    class: cls,
    color,
    font,
    size,
    weight,
    letterSpacing,
    textAlign,
    onClick,
    onRightClick,
    onScroll,
    onHoverStart,
    onHoverEnd,
    children: _children,
    ...surfaceRest
  } = props;

  const mergedClass = [role, cls, className].filter(Boolean).join(" ");
  const effectiveId = id; // no widget scope in plain .ts (see header)
  const css = resolveCssForNode(["surface", role], effectiveId, mergedClass, ancestors);

  const explicitBlur =
    blur !== undefined ? blur : glass === false ? "" : glass === true ? "hud" : typeof glass === "string" ? glass : undefined;
  const resolvedBlur = pickDefined<string>(explicitBlur, css.blur, getThemeVar("--glass", "hud"));
  const resolvedShadow = pickDefined<boolean>(shadow, css.shadow, resolvedBlur !== "");
  const resolvedRadius = pickDefined<number>(radius, r, css.radius, getThemeNumber("--radius", 16));
  const resolvedBorderColor = pickDefined<string>(borderColor, css.borderColor, getThemeVar("--border", "#ffffff1c"));
  const resolvedBorderWidth = pickDefined<number>(borderWidth, css.borderWidth, 0.75);
  const resolvedDraggable = pickDefined<boolean>(draggable, css.draggable);

  const cssSurfaceExtras: Record<string, any> = {};
  for (const k in css) {
    const v = css[k];
    if (isSurfaceCssKey(k) && v !== undefined) cssSurfaceExtras[k] = v;
  }

  const defaultPadX = role === "pill" ? getThemeNumber("--pill-px", 12) : getThemeNumber("--card-pad", 14);
  const defaultPadY = role === "pill" ? getThemeNumber("--pill-py", 7) : getThemeNumber("--card-pad", 14);
  const explicitAll = padding ?? p;
  const explicitX = paddingX ?? px;
  const explicitY = paddingY ?? py;
  const hasAnyExplicitSide =
    paddingTop !== undefined || paddingRight !== undefined || paddingBottom !== undefined || paddingLeft !== undefined;
  const hasAnyCssPad =
    css.padding !== undefined ||
    css.paddingX !== undefined ||
    css.paddingY !== undefined ||
    css.paddingTop !== undefined ||
    css.paddingRight !== undefined ||
    css.paddingBottom !== undefined ||
    css.paddingLeft !== undefined;

  let padProps: Record<string, number | undefined>;
  if (explicitAll !== undefined) {
    padProps = { padding: explicitAll, paddingX: explicitX, paddingY: explicitY, paddingTop, paddingRight, paddingBottom, paddingLeft };
  } else if (explicitX !== undefined || explicitY !== undefined || hasAnyExplicitSide) {
    padProps = {
      paddingX: pickDefined(explicitX, css.paddingX, css.padding, defaultPadX),
      paddingY: pickDefined(explicitY, css.paddingY, css.padding, defaultPadY),
      paddingTop,
      paddingRight,
      paddingBottom,
      paddingLeft,
    };
  } else if (hasAnyCssPad) {
    padProps = {
      padding: css.padding,
      paddingX: css.paddingX,
      paddingY: css.paddingY,
      paddingTop: css.paddingTop,
      paddingRight: css.paddingRight,
      paddingBottom: css.paddingBottom,
      paddingLeft: css.paddingLeft,
    };
  } else if (role === "card") {
    padProps = { padding: defaultPadX };
  } else {
    padProps = { paddingX: defaultPadX, paddingY: defaultPadY };
  }

  const surfaceRestClean: Record<string, any> = { ...surfaceRest };
  // `bg` shorthand on the surface (Kit.svelte forwards it to background).
  if (surfaceRestClean.bg !== undefined && surfaceRestClean.background === undefined) {
    surfaceRestClean.background = surfaceRestClean.bg;
  }
  delete surfaceRestClean.bg;

  const surfaceProps: Record<string, any> = {
    ...cssSurfaceExtras,
    ...surfaceRestClean,
    id,
    className: mergedClass,
    // blur:"" (glass === false) is OMITTED, as in Kit.svelte.
    ...(resolvedBlur === "" ? {} : { blur: resolvedBlur }),
    shadow: resolvedShadow,
    radius: resolvedRadius,
    draggable: resolvedDraggable,
    borderColor: resolvedBorderColor,
    borderWidth: resolvedBorderWidth,
    __kitOwnedContainer: true,
  };

  const containerProps: Record<string, any> = {
    align: pickDefined(align, css.align, role === "pill" ? "center" : undefined),
    justify: pickDefined(justify, css.justify),
    gap: pickDefined(gap, css.gap, getThemeNumber("--gap", 8)),
    ...padProps,
    gradient: pickDefined(gradient, css.gradient),
    gradientDirection: pickDefined(gradientDirection, css.gradientDirection),
    opacity: pickDefined(opacity, css.opacity),
    hover: pickDefined(hover, css.hover),
    press: pickDefined(press, css.press),
    animate: pickDefined(animate, css.animate),
    animateDuration: pickDefined(animateDuration, css.animateDuration),
    delay: pickDefined(delay, css.delay),
    color: pickDefined(color, css.color),
    font: pickDefined(font, css.font),
    size: pickDefined(size, css.size),
    weight: pickDefined(weight, css.weight),
    letterSpacing: pickDefined(letterSpacing, css.letterSpacing),
    textAlign: pickDefined(textAlign, css.textAlign),
    onClick,
    onRightClick,
    onScroll,
    onHoverStart,
    onHoverEnd,
  };

  return { surfaceProps, containerProps };
}

// ---------------------------------------------------------------------------
// Tree building
// ---------------------------------------------------------------------------

const HANDLER_FIELDS = ["onClick", "onRightClick", "onScroll", "onHoverStart", "onHoverEnd", "onChange", "onCommit", "onClickOutside"] as const;
const VALUE_HANDLER_FIELDS = new Set<string>(["onScroll", "onChange", "onCommit"]);
const CONTAINER_TAGS = new Set(["row", "column", "box", "stack"]);
const INHERITED_TEXT_PROPS = ["color", "font", "size", "weight", "letterSpacing", "textAlign"] as const;
const SURFACE_SPEC_KEYS = new Set([
  "anchor", "screen", "x", "y", "width", "height", "marginX", "marginY", "level", "fullscreen",
  "showInFullscreen", "clickThrough", "suppressMenuBar", "replacesDock", "reserveSpace", "draggable",
  "rememberPosition", "background", "borderColor", "borderWidth", "blur", "appearance", "shadow",
  "radius", "spring", "enter", "exit",
]);
// host/tree.ts SURFACE_CONTAINER_PROPS: surface-node fields that wrap the root.
const SURFACE_CONTAINER_PROPS = new Set([
  "padding", "paddingX", "paddingY", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "gap", "align", "justify", "gradient", "gradientDirection", "opacity",
]);

type Inherited = Record<string, any> | null;

interface BuildCtx {
  handlers: Map<string, BuilderHandler>;
}

function wrapHandler(field: string, fn: (...args: any[]) => void): BuilderHandler {
  if (VALUE_HANDLER_FIELDS.has(field)) {
    return (e: any) => fn(typeof e === "number" ? e : (e?.value ?? e?.detail ?? 0));
  }
  return () => fn();
}

function flattenText(content: any): string {
  if (typeof content === "string") return content;
  if (typeof content === "number") return String(content);
  if (content === null || content === undefined || typeof content === "boolean") return "";
  if (content instanceof NodeBuilder) {
    if (typeof content.props.text === "string") return content.props.text;
    if (typeof content.props.label === "string") return content.props.label;
    return flattenText(content.props.children);
  }
  if (Array.isArray(content)) {
    let out = "";
    for (const c of content) out += flattenText(c);
    return out;
  }
  return "";
}

function flattenChildren(children: any): any[] {
  if (children === undefined || children === null) return [];
  if (Array.isArray(children)) {
    const out: any[] = [];
    for (const c of children) out.push(...flattenChildren(c));
    return out;
  }
  return [children];
}

function definedOnly(source: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k in source) if (source[k] !== undefined) out[k] = source[k];
  return out;
}

function extractInherited(source: Record<string, any>, base: Inherited): Inherited {
  let next: Inherited = base;
  for (const key of INHERITED_TEXT_PROPS) {
    if (source[key] !== undefined) {
      if (!next || next === base) next = base ? { ...base } : {};
      next[key] = source[key];
    }
  }
  return next;
}

/** host/tree.ts `toRoot`: single unpositioned node passes through. */
function toRootNodes(nodes: UINode[]): UINode {
  if (nodes.length === 0) return { type: "box" } as UINode;
  if (nodes.length === 1) {
    const only = nodes[0]!;
    const positioned =
      only.position === "absolute" || only.x !== undefined || only.y !== undefined ||
      only.left !== undefined || only.top !== undefined || only.right !== undefined || only.bottom !== undefined;
    if (!positioned) return only;
    return { type: "box", children: [only] } as UINode;
  }
  return { type: "column", children: nodes } as UINode;
}

function implicitTextNode(
  text: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  cssActive: boolean,
): UINode {
  const node: Record<string, any> = { type: "text", size: 13, weight: "medium", tabular: true };
  if (inherited) for (const k in inherited) if (inherited[k] !== undefined) node[k] = inherited[k];
  if (cssActive) {
    const css = resolveCssForNode("text", undefined, undefined, ancestors);
    for (const k in css) if (css[k] !== undefined) node[k] = css[k];
  }
  node.text = text;
  return node as UINode;
}

function buildChildren(
  rawChildren: any,
  parentPath: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
  startIndex = 0,
): UINode[] {
  const flat = flattenChildren(rawChildren);
  const hasElements = flat.some((c) => c instanceof NodeBuilder);
  const cssActive = hasCssRules();
  const out: UINode[] = [];
  let index = startIndex;
  for (const child of flat) {
    if (child === null || child === undefined || typeof child === "boolean") continue;
    if (typeof child === "string" || typeof child === "number") {
      const raw = String(child);
      if (raw.trim() === "") continue; // host converter skips blank text
      const text = hasElements ? raw.trim() : raw;
      out.push(implicitTextNode(text, inherited, ancestors, cssActive));
      index++;
      continue;
    }
    if (child instanceof NodeBuilder) {
      const nodes = buildAny(child, `${parentPath}/${index}`, inherited, ancestors, ctx);
      out.push(...nodes);
      index += nodes.length;
      continue;
    }
    // Unknown child values are dropped, as JSX would render nothing for them.
  }
  return out;
}

/** Apply handler fields from `source` onto `fields`, minting host-style ids. */
function applyHandlers(
  fields: Record<string, any>,
  source: Record<string, any>,
  path: string,
  tag: string,
  ctx: BuildCtx,
): void {
  for (const field of HANDLER_FIELDS) {
    const v = source[field];
    if (v === undefined) continue;
    if (typeof v === "function") {
      const id = `${path}:${tag}:${field}`;
      fields[field] = id;
      ctx.handlers.set(id, wrapHandler(field, v));
    } else if (typeof v === "string") {
      fields[field] = v; // explicit handler id, as the host converter allows
    }
  }
}

/**
 * Build one builder into 0..n protocol nodes (fragment splices its children;
 * everything else is exactly one node after kit/surface expansion).
 */
function buildAny(
  builder: NodeBuilder,
  path: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode[] {
  const kind = builder.type as string;
  const props = builder.props;

  if (kind === "fragment") {
    return buildChildren(props.children, parentPathOf(path), inherited, ancestors, ctx, indexOf(path));
  }
  if (kind === "pill" || kind === "card") {
    // Host path: the kit container is child 0 of the surface element.
    return [buildKitContainer(kind, props, `${path}/0`, inherited, ancestors, ctx)];
  }
  if (kind === "surface" || kind === "overlay") {
    const normalized = normalizeSurfaceProps(kind === "overlay" ? overlayProps(props) : { ...props });
    return [surfaceRootNode(normalized, path, inherited, ancestors, ctx).root];
  }
  if (kind === "ring") return [buildRing(props, path, inherited, ancestors, ctx)];
  if (kind === "bar") return [buildBar(props, path, inherited, ancestors, ctx)];
  if (kind === "badge") return [buildBadge(props, path, inherited, ancestors, ctx)];
  return [buildPrimitiveNode(kind as NodeType, props, path, builder.key, inherited, ancestors, ctx)];
}

// Fragment paths: a fragment at `root/0/2` contributes children at indices
// 2,3,… of its parent (host fragments are splatted at insert time). A root
// fragment lives directly under `root`, so its children start at root/0.
function parentPathOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx <= 0 ? "root" : path.slice(0, idx);
}
function indexOf(path: string): number {
  const idx = path.lastIndexOf("/");
  const n = Number(path.slice(idx + 1));
  return Number.isFinite(n) ? n : 0;
}

function buildPrimitiveNode(
  type: NodeType,
  rawProps: Record<string, any>,
  path: string,
  key: string | number | undefined,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode {
  const props = normalizeStyleProps({ ...rawProps });
  const { children, className, class: _class, ...rest } = props;
  const isContainer = CONTAINER_TAGS.has(type);
  const isTextLike = type === "text" || type === "marquee";
  const cssActive = hasCssRules();
  const classes = className ? String(className).trim().split(/\s+/).filter(Boolean) : [];

  const fields: Record<string, any> = { type };
  if (key !== undefined) fields.key = String(key);

  // Inherited text props land on text-like nodes first (host order:
  // inherited, then CSS, then explicit attributes — later wins).
  if (inherited && isTextLike) {
    for (const k in inherited) if (inherited[k] !== undefined) fields[k] = inherited[k];
  }
  const css: Record<string, any> = cssActive
    ? resolveCssForNode(type, typeof rest.id === "string" ? rest.id : undefined, undefined, ancestors, classes)
    : {};
  const merged: Record<string, any> = { ...definedOnly(css), ...definedOnly(rest) };

  let nextInherited: Inherited = inherited;
  if (isContainer) {
    // Containers divert text props to descendants instead of carrying them.
    nextInherited = extractInherited(merged, nextInherited);
    for (const k in merged) {
      if ((INHERITED_TEXT_PROPS as readonly string[]).includes(k)) continue;
      if ((HANDLER_FIELDS as readonly string[]).includes(k)) continue;
      fields[k] = merged[k];
    }
  } else {
    for (const k in merged) {
      if ((HANDLER_FIELDS as readonly string[]).includes(k)) continue;
      fields[k] = merged[k];
    }
    if (!isTextLike) nextInherited = extractInherited(fields, nextInherited);
  }
  applyHandlers(fields, merged, path, type, ctx);

  if (isTextLike) {
    delete fields.children;
    fields.text = rest.text !== undefined ? rest.text : flattenText(children);
    return fields as UINode;
  }

  if (type === "button") {
    // Upstream Button: label ?? flattenText(children); children dropped.
    const label = rest.label ?? (children !== undefined ? flattenText(children) || undefined : undefined);
    if (label !== undefined) fields.label = label;
    else delete fields.label;
    return fields as UINode;
  }

  const childAncestors = cssActive ? [...ancestors, { tag: type, id: typeof rest.id === "string" ? rest.id : undefined, classes }] : ancestors;
  const built = buildChildren(children, path, nextInherited, childAncestors, ctx);
  if (built.length > 0) fields.children = built;
  return fields as UINode;
}

/** Upstream Overlay defaults (clickThrough/level/background/radius), then fullscreen. */
function overlayProps(props: Record<string, any>): Record<string, any> {
  return {
    ...props,
    fullscreen: true,
    clickThrough: props.clickThrough ?? true,
    level: props.level ?? "overlay",
    background: props.background ?? props.bg ?? "clear",
    radius: props.radius ?? props.r ?? 0,
  };
}

function buildKitContainer(
  role: "pill" | "card",
  props: Record<string, any>,
  containerPath: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode {
  const { containerProps } = resolveKitSurface(role, props, ancestors);
  const containerType = role === "card" ? "column" : "row";
  const fields: Record<string, any> = { type: containerType };
  const clean = definedOnly(containerProps);
  let nextInherited = extractInherited(clean, inherited);
  for (const k in clean) {
    if ((INHERITED_TEXT_PROPS as readonly string[]).includes(k)) continue;
    if ((HANDLER_FIELDS as readonly string[]).includes(k)) continue;
    fields[k] = clean[k];
  }
  if (fields.hover) fields.hover = normalizeVisualPatch(fields.hover);
  if (fields.press) fields.press = normalizeVisualPatch(fields.press);
  applyHandlers(fields, clean, containerPath, containerType, ctx);

  const children: UINode[] = [];
  let index = 0;
  if (role === "card" && (props.title || props.icon || props.subtitle)) {
    const accent = props.accent ?? getThemeVar("--accent", "#34d399");
    const headerChildren: UINode[] = [];
    if (props.icon) headerChildren.push({ type: "icon", name: props.icon, size: 13, color: accent } as UINode);
    // Kit.svelte passes className card-title/card-subtitle; the host consumes
    // it via CSS resolution, so resolve those classes here and merge under
    // the explicit Text props (host order: CSS < explicit).
    if (props.title) headerChildren.push({ type: "text", ...definedOnly(resolveCssForNode("text", undefined, "card-title", ancestors)), size: 13, weight: "semibold", color: "primary", text: props.title } as UINode);
    if (props.subtitle) headerChildren.push({ type: "text", ...definedOnly(resolveCssForNode("text", undefined, "card-subtitle", ancestors)), size: 11, color: "dim", text: props.subtitle } as UINode);
    children.push({ type: "row", align: "center", gap: 6, children: headerChildren } as UINode);
    index = 1;
  }
  children.push(...buildChildren(props.children, containerPath, nextInherited, ancestors, ctx, index));
  if (children.length > 0) fields.children = children;
  return fields as UINode;
}

/**
 * Plain-surface root extraction (host/tree.ts `toSurfaceDescriptor`): surface
 * spec keys leave the node; container props wrap the children in a column.
 * `path` is the surface element's path; its children index from there.
 */
function surfaceRootNode(
  normalized: Record<string, any>,
  surfacePath: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
): { root: UINode; surface: Record<string, any> } {
  const surface: Record<string, any> = {};
  const container: Record<string, any> = {};
  let hasContainer = false;
  for (const key in normalized) {
    if (key === "id" || key === "children" || key === "className" || key === "class") continue;
    const value = normalized[key];
    if (value === undefined) continue;
    if (SURFACE_CONTAINER_PROPS.has(key)) {
      container[key] = value;
      hasContainer = true;
    } else if (SURFACE_SPEC_KEYS.has(key) || key === "onClickOutside") {
      if (key === "blur" && value === "") continue;
      if (key === "onClickOutside" && typeof value === "function") {
        const id = `${surfacePath}:surface:onClickOutside`;
        surface[key] = id;
        ctx.handlers.set(id, wrapHandler(key, value));
      } else {
        surface[key] = value;
      }
    }
    // other keys: host drops them at the surface split (documented)
  }
  const children = buildChildren(normalized.children, surfacePath, inherited, ancestors, ctx);
  let root: UINode;
  if (hasContainer) {
    root = { type: "column", ...container, ...(children.length > 0 ? { children } : {}) } as UINode;
  } else {
    root = toRootNodes(children);
  }
  return { root, surface };
}

function splitSurfaceSpec(
  source: Record<string, any>,
  surfacePath: string,
  ctx: BuildCtx,
): Record<string, any> {
  const spec: Record<string, any> = {};
  for (const key in source) {
    const value = source[key];
    if (value === undefined) continue;
    if (key === "onClickOutside") {
      if (typeof value === "function") {
        const id = `${surfacePath}:surface:onClickOutside`;
        spec[key] = id;
        ctx.handlers.set(id, wrapHandler(key, value));
      } else if (typeof value === "string") {
        spec[key] = value;
      }
      continue;
    }
    if (!SURFACE_SPEC_KEYS.has(key)) continue; // host surface split drops the rest
    if (key === "blur" && value === "") continue;
    spec[key] = value;
  }
  return spec;
}

/** Rest props (fluent layout/handler props) minus consumed kit keys, normalized. */
function kitRest(props: Record<string, any>, consumed: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k in props) {
    if (consumed.includes(k) || k === "children") continue;
    out[k] = props[k];
  }
  return normalizeStyleProps(out);
}

function applyRestHandlers(
  fields: Record<string, any>,
  rest: Record<string, any>,
  path: string,
  tag: string,
  ctx: BuildCtx,
): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const k in rest) {
    if (rest[k] === undefined) continue;
    if ((HANDLER_FIELDS as readonly string[]).includes(k)) continue;
    clean[k] = rest[k];
  }
  applyHandlers(fields, rest, path, tag, ctx);
  return clean;
}

function buildRing(
  props: Record<string, any>,
  path: string,
  _inherited: Inherited,
  _ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode {
  const consumed = ["value", "size", "width", "w", "stroke", "color", "trackColor", "strokeWidth", "label", "labelSize", "spring"];
  const rest = kitRest(props, consumed);
  const size = props.size ?? props.width ?? props.w ?? 36;
  const progress = Math.max(0, Math.min(1, props.value ?? 0));
  const ringColor = props.stroke ?? props.color ?? getThemeVar("--accent", "#34d399");
  const circleFields: Record<string, any> = {
    type: "circle",
    size,
    stroke: ringColor,
    trackColor: props.trackColor ?? "#ffffff22",
    strokeWidth: props.strokeWidth ?? 3.5,
    progress,
    spring: props.spring ?? "snappy",
  };
  if (props.label === undefined || props.label === "") {
    const clean = applyRestHandlers(circleFields, rest, path, "circle", ctx);
    Object.assign(circleFields, clean);
    return circleFields as UINode;
  }
  const stackFields: Record<string, any> = { type: "stack", width: size, height: size };
  const clean = applyRestHandlers(stackFields, rest, path, "stack", ctx);
  Object.assign(stackFields, clean);
  stackFields.children = [
    circleFields,
    {
      type: "text",
      size: props.labelSize ?? Math.max(9, Math.round(size * 0.28)),
      weight: "bold",
      tabular: true,
      text: props.label,
    },
  ];
  return stackFields as UINode;
}

function buildBar(
  props: Record<string, any>,
  path: string,
  _inherited: Inherited,
  _ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode {
  const consumed = ["value", "width", "w", "height", "h", "color", "trackColor", "bg", "background", "radius", "r", "spring"];
  const rest = kitRest(props, consumed);
  const barW = props.width ?? props.w ?? 140;
  const barH = props.height ?? props.h ?? 6;
  const clamped = Math.max(0, Math.min(1, props.value ?? 0));
  const fillWidth = clamped > 0 ? Math.max(barH, Math.round(barW * clamped)) : 0;
  const radius = props.radius ?? props.r ?? barH / 2;
  const outer: Record<string, any> = {
    type: "box",
    width: barW,
    height: barH,
    background: props.trackColor ?? props.background ?? props.bg ?? "#ffffff22",
    radius,
    clip: true,
  };
  const clean = applyRestHandlers(outer, rest, path, "box", ctx);
  Object.assign(outer, clean);
  outer.children = [
    {
      type: "box",
      width: fillWidth,
      height: barH,
      background: props.color ?? getThemeVar("--accent", "#34d399"),
      radius,
      spring: props.spring ?? "snappy",
    },
  ];
  return outer as UINode;
}

function buildBadge(
  props: Record<string, any>,
  path: string,
  inherited: Inherited,
  ancestors: CssElementInfo[],
  ctx: BuildCtx,
): UINode {
  const mergedClass = ["badge", props.class, props.className].filter(Boolean).join(" ");
  const css = resolveCssForNode(["row", "badge"], typeof props.id === "string" ? props.id : undefined, mergedClass, ancestors);
  const resolvedColor = pickDefined(props.color, css.color, getThemeVar("--accent", "#34d399"));
  const explicitAll = props.padding ?? props.p;
  const padProps =
    explicitAll !== undefined
      ? { padding: explicitAll, paddingX: props.paddingX ?? props.px, paddingY: props.paddingY ?? props.py }
      : {
          paddingX: pickDefined(props.paddingX, props.px, css.paddingX, css.padding, 8),
          paddingY: pickDefined(props.paddingY, props.py, css.paddingY, css.padding, 3),
        };
  const consumed = [
    "icon", "color", "bg", "background", "radius", "r", "gap", "align", "padding", "p",
    "paddingX", "px", "paddingY", "py", "className", "class", "id",
  ];
  const rest = kitRest(props, consumed);
  const fields: Record<string, any> = {
    type: "row",
    align: pickDefined(props.align, css.align, "center"),
    gap: pickDefined(props.gap, css.gap, 4),
    ...definedOnly(padProps),
    background: pickDefined(props.background, props.bg, css.background, "#ffffff14"),
    radius: pickDefined(props.radius, props.r, css.radius, 999),
    // color is NOT carried on the row: the host diverts inherited text props
    // on containers to descendants (it reaches the icon/children below).
  };
  const clean = applyRestHandlers(fields, rest, path, "row", ctx);
  Object.assign(fields, clean);
  if (props.id !== undefined) fields.id = props.id;

  const children: UINode[] = [];
  let index = 0;
  if (props.icon) {
    children.push({ type: "icon", name: props.icon, size: 11, color: resolvedColor } as UINode);
    index = 1;
  }
  const nextInherited = extractInherited({ color: resolvedColor }, inherited);
  children.push(...buildChildren(props.children, path, nextInherited, ancestors, ctx, index));
  if (children.length > 0) fields.children = children;
  return fields as UINode;
}

// ---------------------------------------------------------------------------
// NodeBuilder — fluent API identical to upstream (immutable `with` patches)
// ---------------------------------------------------------------------------

export class NodeBuilder {
  readonly type: BuilderKind;
  readonly props: Record<string, any>;
  readonly key?: string | number;

  constructor(type: BuilderKind, props: Record<string, any> = {}, key?: string | number) {
    this.type = type;
    this.props = props;
    this.key = key;
  }

  private with(patch: Record<string, any>, nextKey = this.key): NodeBuilder {
    return new NodeBuilder(this.type, { ...this.props, ...patch }, nextKey);
  }

  // -- identity / placement -------------------------------------------------
  id(value: string): NodeBuilder { return this.with({ id: value }); }
  cls(value: string): NodeBuilder {
    const prev = this.props.className;
    return this.with({ className: prev ? `${prev} ${value}` : value });
  }
  keyed(value: string | number): NodeBuilder { return this.with({}, value); }
  at(position: AtPosition): NodeBuilder { return this.with({ at: position }); }
  x(value: CoordValue): NodeBuilder { return this.with({ x: value }); }
  y(value: CoordValue): NodeBuilder { return this.with({ y: value }); }
  top(value: number): NodeBuilder { return this.with({ top: value }); }
  left(value: number): NodeBuilder { return this.with({ left: value }); }
  right(value: number): NodeBuilder { return this.with({ right: value }); }
  bottom(value: number): NodeBuilder { return this.with({ bottom: value }); }
  position(value: "relative" | "absolute"): NodeBuilder { return this.with({ position: value }); }
  margin(x: number, y = x): NodeBuilder { return this.with({ marginX: x, marginY: y }); }

  // -- size / layout ---------------------------------------------------------
  w(value: number): NodeBuilder { return this.with({ width: value }); }
  h(value: number): NodeBuilder { return this.with({ height: value }); }
  minW(value: number): NodeBuilder { return this.with({ minWidth: value }); }
  maxW(value: number): NodeBuilder { return this.with({ maxWidth: value }); }
  minH(value: number): NodeBuilder { return this.with({ minHeight: value }); }
  maxH(value: number): NodeBuilder { return this.with({ maxHeight: value }); }
  size(value: number): NodeBuilder { return this.with({ size: value }); }
  flex(value = 1): NodeBuilder { return this.with({ flex: value }); }
  pad(value: number): NodeBuilder { return this.with({ padding: value }); }
  px(value: number): NodeBuilder { return this.with({ paddingX: value }); }
  py(value: number): NodeBuilder { return this.with({ paddingY: value }); }
  gap(value: number): NodeBuilder { return this.with({ gap: value }); }
  align(value: AlignMode): NodeBuilder { return this.with({ align: value }); }
  justify(value: JustifyMode): NodeBuilder { return this.with({ justify: value }); }
  center(): NodeBuilder { return this.with({ align: "center", justify: "center", textAlign: "center" }); }

  // -- surface / appearance ----------------------------------------------------
  glass(material: boolean | BlurMaterial = true): NodeBuilder { return this.with({ glass: material }); }
  blur(material: BlurMaterial): NodeBuilder { return this.with({ blur: material }); }
  appearance(mode: "dark" | "light"): NodeBuilder { return this.with({ appearance: mode }); }
  bg(value: Color): NodeBuilder { return this.with({ background: value }); }
  gradient(colors: Color[], direction: "vertical" | "horizontal" | "diagonal" = "vertical"): NodeBuilder {
    return this.with({ gradient: colors, gradientDirection: direction });
  }
  color(value: Color): NodeBuilder { return this.with({ color: value }); }
  tint(value: Color): NodeBuilder { return this.with({ tint: value }); }
  accent(value: Color): NodeBuilder { return this.with({ accent: value }); }
  fillColor(value: Color): NodeBuilder { return this.with({ fillColor: value }); }
  dim(): NodeBuilder { return this.with({ color: "dim" }); }
  radius(value: number): NodeBuilder { return this.with({ radius: value }); }
  earRadius(value: number): NodeBuilder { return this.with({ earRadius: value }); }
  border(color: Color, width = 1): NodeBuilder { return this.with({ borderColor: color, borderWidth: width }); }
  shadow(enabled = true): NodeBuilder { return this.with({ shadow: enabled }); }
  opacity(value: number): NodeBuilder { return this.with({ opacity: value }); }
  scale(value: number): NodeBuilder { return this.with({ scale: value }); }
  rotate(degrees: number): NodeBuilder { return this.with({ rotation: degrees }); }
  spring(spec: SpringSpec = "snappy"): NodeBuilder { return this.with({ spring: spec }); }
  delay(seconds: number): NodeBuilder { return this.with({ delay: seconds }); }
  enter(spec: TransitionPreset | VisualPatchInput): NodeBuilder {
    return this.with({ enter: typeof spec === "string" ? spec : normalizeVisualPatch(spec) });
  }
  exit(spec: TransitionPreset | VisualPatchInput): NodeBuilder {
    return this.with({ exit: typeof spec === "string" ? spec : normalizeVisualPatch(spec) });
  }
  hover(patch: VisualPatchInput): NodeBuilder { return this.with({ hover: normalizeVisualPatch(patch) }); }
  press(patch: VisualPatchInput): NodeBuilder { return this.with({ press: normalizeVisualPatch(patch) }); }
  animate(mode: AnimateMode, durationSeconds?: number): NodeBuilder {
    return this.with(durationSeconds !== undefined ? { animate: mode, animateDuration: durationSeconds } : { animate: mode });
  }
  clip(enabled = true): NodeBuilder { return this.with({ clip: enabled }); }
  draggable(enabled = true): NodeBuilder { return this.with({ draggable: enabled }); }
  rememberPosition(enabled = true): NodeBuilder { return this.with({ rememberPosition: enabled }); }
  clickThrough(enabled: ClickThroughMode = true): NodeBuilder { return this.with({ clickThrough: enabled }); }
  suppressMenuBar(enabled = true): NodeBuilder { return this.with({ suppressMenuBar: enabled }); }
  showInFullscreen(enabled = true): NodeBuilder { return this.with({ showInFullscreen: enabled }); }
  onClickOutside(handler: () => void): NodeBuilder { return this.with({ onClickOutside: handler }); }
  screen(target: ScreenTarget): NodeBuilder { return this.with({ screen: target }); }
  level(value: SurfaceLevel): NodeBuilder { return this.with({ level: value }); }

  // -- text --------------------------------------------------------------------
  weight(value: FontWeight): NodeBuilder { return this.with({ weight: value }); }
  bold(): NodeBuilder { return this.with({ weight: "bold" }); }
  semibold(): NodeBuilder { return this.with({ weight: "semibold" }); }
  medium(): NodeBuilder { return this.with({ weight: "medium" }); }
  font(family: string): NodeBuilder { return this.with({ font: family }); }
  mono(): NodeBuilder { return this.with({ monospace: true }); }
  tabular(enabled = true): NodeBuilder { return this.with({ tabular: enabled }); }
  tracking(value: number): NodeBuilder { return this.with({ letterSpacing: value }); }
  lines(count: number): NodeBuilder { return this.with({ maxLines: count }); }
  title(value: string, subtitle?: string): NodeBuilder {
    return this.with(subtitle ? { title: value, subtitle } : { title: value });
  }
  icon(name: string): NodeBuilder { return this.with({ icon: name }); }
  active(enabled = true): NodeBuilder { return this.with({ active: enabled }); }
  diameter(value: number): NodeBuilder { return this.with({ diameter: value }); }

  // -- shapes / progress ---------------------------------------------------------
  fill(color: Color): NodeBuilder { return this.with({ fill: color }); }
  stroke(color: Color, width?: number): NodeBuilder {
    return width !== undefined ? this.with({ stroke: color, strokeWidth: width }) : this.with({ stroke: color });
  }
  track(color: Color): NodeBuilder { return this.with({ trackColor: color }); }
  progress(value: number): NodeBuilder { return this.with({ progress: value }); }
  strokeStart(value: number): NodeBuilder { return this.with({ strokeStart: value }); }
  strokeEnd(value: number): NodeBuilder { return this.with({ strokeEnd: value }); }
  lineCap(value: "butt" | "round" | "square"): NodeBuilder { return this.with({ lineCap: value }); }
  lineJoin(value: "miter" | "round" | "bevel"): NodeBuilder { return this.with({ lineJoin: value }); }
  dash(pattern: number[]): NodeBuilder { return this.with({ dash: pattern }); }

  // -- events -----------------------------------------------------------------------
  onClick(handler: () => void): NodeBuilder { return this.with({ onClick: handler }); }
  onRightClick(handler: () => void): NodeBuilder { return this.with({ onRightClick: handler }); }
  onScroll(handler: (deltaY: number) => void): NodeBuilder { return this.with({ onScroll: handler }); }
  onHover(onHoverStart?: () => void, onHoverEnd?: () => void): NodeBuilder {
    return this.with({ onHoverStart, onHoverEnd });
  }
  /** Addition vs upstream (see header): slider/segmented value handlers. */
  onChange(handler: (value: number) => void): NodeBuilder { return this.with({ onChange: handler }); }
  /** Addition vs upstream (see header): slider commit handler. */
  onCommit(handler: (value: number) => void): NodeBuilder { return this.with({ onCommit: handler }); }

  // -- building -----------------------------------------------------------------------
  /**
   * Emit the protocol node tree. Handler props become path-based ids
   * (`root/0:box:onClick`, the host/tree.ts scheme); the handler dispatch map
   * is discarded — use `buildTree()` when you need to dispatch.
   */
  build(): UINode {
    return this.buildTree().node;
  }

  buildTree(): BuiltTree {
    const ctx: BuildCtx = { handlers: new Map() };
    let node: UINode;
    if (this.type === "fragment") {
      const nodes = buildChildren(this.props.children, "root", null, [], ctx);
      node = toRootNodes(nodes);
    } else {
      const nodes = buildAny(this, "root/0", null, [], ctx);
      node = nodes.length === 1 ? nodes[0]! : toRootNodes(nodes);
    }
    return { node, handlers: ctx.handlers };
  }

  /**
   * Commitment-ready surface descriptor (see header boundaries). Surface-level
   * builders (surface/overlay/pill/card) split their spec out; any other
   * builder is wrapped as the root of an empty-spec surface, like stray
   * top-level nodes in the host converter.
   */
  toSurfaceDescriptor(id?: string): BuiltSurface {
    const ctx: BuildCtx = { handlers: new Map() };
    const surfacePath = "root/0";
    if (this.type === "pill" || this.type === "card") {
      const { surfaceProps } = resolveKitSurface(this.type, this.props, []);
      const spec = splitSurfaceSpec(surfaceProps, surfacePath, ctx);
      const root = buildKitContainer(this.type, this.props, `${surfacePath}/0`, null, [], ctx);
      return {
        descriptor: { kind: "surface", id: id ?? this.props.id ?? "surface", surface: spec as GenericSurfaceSpec, root },
        handlers: ctx.handlers,
      };
    }
    if (this.type === "surface" || this.type === "overlay") {
      const normalized = normalizeSurfaceProps(this.type === "overlay" ? overlayProps(this.props) : { ...this.props });
      const { root, surface } = surfaceRootNode(normalized, surfacePath, null, [], ctx);
      return {
        descriptor: { kind: "surface", id: id ?? normalized.id ?? "surface", surface: surface as GenericSurfaceSpec, root },
        handlers: ctx.handlers,
      };
    }
    const { node, handlers } = this.buildTree();
    return {
      descriptor: { kind: "surface", id: id ?? this.props.id ?? "surface", surface: {}, root: node },
      handlers,
    };
  }
}

// ---------------------------------------------------------------------------
// Factories — upstream list, plus segmented() (documented addition)
// ---------------------------------------------------------------------------

function make(type: BuilderKind, props: Record<string, any> = {}): NodeBuilder {
  return new NodeBuilder(type, props);
}

export const pill = (...children: BuilderChild[]) => make("pill", { children });
export const card = (...children: BuilderChild[]) => make("card", { children });
export const surface = (...children: BuilderChild[]) => make("surface", { children });
export const overlay = (...children: BuilderChild[]) => make("overlay", { children });
export const row = (...children: BuilderChild[]) => make("row", { children });
export const col = (...children: BuilderChild[]) => make("column", { children });
export const stack = (...children: BuilderChild[]) => make("stack", { children });
export const box = (...children: BuilderChild[]) => make("box", { children });
export const spacer = () => make("spacer", {});
export const text = (...content: (string | number)[]) => make("text", { children: content.join("") });
export const marquee = (...content: (string | number)[]) => make("marquee", { children: content.join("") });
export const icon = (name: string) => make("icon", { name });
export const btn = (label: string, onClick?: () => void) => make("button", { label, onClick });
export const iconBtn = (symbol: string, onClick?: () => void) => make("button", { icon: symbol, onClick });
export const ring = (value: number, label?: string) => make("ring", { value, label });
export const bar = (value: number) => make("bar", { value });
export const badge = (content: BuilderChild, iconName?: string) => make("badge", { icon: iconName, children: content });
export const circle = (size = 32) => make("circle", { size });
export const path = (d: string, viewBox?: [number, number, number, number]) => make("path", { d, viewBox });
export const line = (x1: number, y1: number, x2: number, y2: number) => make("line", { x1, y1, x2, y2 });
export const img = (src: string) => make("image", { src });
export const equalizer = (playing = true) => make("equalizer", { playing });
export const slider = (value: number, onChange?: (v: number) => void, onCommit?: (v: number) => void) =>
  make("slider", { value, onChange, onCommit });
/** Addition vs upstream builder.ts (see header): Segmented primitive parity. */
export const segmented = (icons: string[], value: number, onChange?: (index: number) => void) =>
  make("segmented", { icons, value, onChange });

export function fragment(...children: BuilderChild[]): NodeBuilder {
  return make("fragment", { children });
}
