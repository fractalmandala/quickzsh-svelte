<script lang="ts">
  import type { Snippet } from "svelte";
  import type { AlignMode, Anchor, BlurMaterial, Color, CoordValue, FontWeight, GenericSurfaceSpec, JustifyMode, NodeStyle, TextAlign } from "../protocol";
  import { ANCHORS } from "../protocol";
  import "./Overlay.css";

type ShorthandStyle = {
  className?: string;
  class?: string;
  p?: number;
  px?: number;
  py?: number;
  w?: number;
  h?: number;
  bg?: Color;
  r?: number;
};

type BoxProps = NodeStyle &
  ShorthandStyle & {
    color?: Color;
    font?: string;
    size?: number;
    weight?: FontWeight;
    letterSpacing?: number;
    textAlign?: TextAlign;
    onClick?: () => void;
    onRightClick?: () => void;
    onScroll?: (deltaY: number) => void;
    onHoverStart?: () => void;
    onHoverEnd?: () => void;
    children?: Snippet;
  };

type VisualPatchInput = {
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

// Faithful port of normalizeVisualPatch / normalizeStyleProps (quickzsh-main
// runtime/primitives.ts): shorthand aliases only fill a longhand that was not
// given explicitly, and hover/press/enter/exit patches take their alias keys
// (bg, r, x, rotate …) onto the protocol field names.
function normalizeVisualPatch(patch: VisualPatchInput | undefined): Record<string, any> | undefined {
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

function normalizeTransition(spec: any) {
  return typeof spec === "object" && spec !== null ? normalizeVisualPatch(spec) : spec;
}


type AtPosition = Anchor | [CoordValue, CoordValue];

type SurfaceLayoutProps = {
  padding?: number;
  paddingX?: number;
  paddingY?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  gap?: number;
  align?: AlignMode;
  justify?: JustifyMode;
  borderColor?: Color;
  borderWidth?: number;
  gradient?: string[];
  gradientDirection?: "vertical" | "horizontal" | "diagonal";
  opacity?: number;
};

// Faithful port of SurfaceProps (quickzsh-main primitives.ts): the generic
// surface spec, minus onClickOutside which is re-declared as a callback,
// plus the layout shorthand props. hover/press are accepted for the same
// normalizeStyleProps pass the other primitives get.
type SurfaceProps = Omit<GenericSurfaceSpec, "onClickOutside"> &
  SurfaceLayoutProps &
  ShorthandStyle & {
    id?: string;
    onClickOutside?: () => void;
    onScroll?: (deltaY: number) => void;
    at?: AtPosition;
    glass?: boolean | BlurMaterial;
    hover?: VisualPatchInput;
    press?: VisualPatchInput;
    children?: Snippet;
  };

  type Props = Omit<SurfaceProps, "fullscreen">;

  // One host element only: <surface>. Faithful port of normalizeSurfaceProps:
  // `at` becomes anchor/[x,y] (invalid anchors throw, as upstream), `glass`
  // becomes blur (+ shadow unless given). Everything else rides the spread.
  let { children, onScroll, hover, press, enter, exit, p, px, py, w, h, bg, r, at, glass, clickThrough = true, level = "overlay", background = "clear", radius = 0, ...rest }: Props = $props();
  const attrs = $derived.by(() => {
    // Anchor validation lives in this derived (not an init capture): invalid `at` throws on render, and a later invalid value throws when it arrives — upstream normalizeSurfaceProps throws per render.
    if (typeof at === "string" && !(ANCHORS as readonly string[]).includes(at)) {
      throw new Error(`"${at}" isn't a position. Use ${ANCHORS.join(", ")}, or [x, y].`);
    }
    const out: Record<string, any> = { ...rest };
    if (p !== undefined && out.padding === undefined) out.padding = p;
    if (px !== undefined && out.paddingX === undefined) out.paddingX = px;
    if (py !== undefined && out.paddingY === undefined) out.paddingY = py;
    if (w !== undefined && out.width === undefined) out.width = w;
    if (h !== undefined && out.height === undefined) out.height = h;
    if (bg !== undefined && out.background === undefined) out.background = bg;
    if (r !== undefined && out.radius === undefined) out.radius = r;
    if (hover !== undefined) out.hover = normalizeVisualPatch(hover);
    if (press !== undefined) out.press = normalizeVisualPatch(press);
    if (enter !== undefined) out.enter = normalizeTransition(enter);
    if (exit !== undefined) out.exit = normalizeTransition(exit);
    if (onScroll) out.onScroll = (e: any) => onScroll(e?.value ?? e?.detail ?? 0);
    out.fullscreen = true;
    out.clickThrough = clickThrough;
    out.level = level;
    if (out.background === undefined) out.background = background;
    if (out.radius === undefined) out.radius = radius;
    if (typeof at === "string" && out.anchor === undefined) {
      out.anchor = at;
    } else if (Array.isArray(at)) {
      if (out.x === undefined) out.x = at[0];
      if (out.y === undefined) out.y = at[1];
    }
    if (glass !== undefined && out.blur === undefined) {
      if (glass === false) {
        // upstream sets blur:"" (no blur); omit instead — the host tree
        // converts "" to boolean true before the surface split sees it.
      } else if (glass === true) {
        out.blur = "hud";
        if (out.shadow === undefined) out.shadow = true;
      } else if (typeof glass === "string") {
        out.blur = glass;
        if (out.shadow === undefined) out.shadow = true;
      }
    }
    return out;
  });
</script>

<surface {...attrs}>{@render children?.()}</surface>
