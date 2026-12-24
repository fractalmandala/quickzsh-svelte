<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Color, FontWeight, NodeStyle, TextAlign } from "../protocol";
  import "./Slider.css";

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

  type Props = Omit<BoxProps, "children"> & { value: number; onChange?: (value: number) => void; onCommit?: (value: number) => void; baseHeight?: number; hoverHeight?: number; knobSize?: number; showKnobOnHover?: boolean; fillColor?: Color; trackColor?: Color; children?: Snippet };

  // One host element only: tag = protocol node type ("slider"). Every other
  // prop is forwarded verbatim as an attribute for the host tree converter;
  // on* callbacks ride the spread (the host registers them as listeners),
  // except value-carrying ones, wrapped below to unwrap the host event.
  let { children, onScroll, hover, press, enter, exit, p, px, py, w, h, bg, r, onChange, onCommit, ...rest }: Props = $props();

  const attrs = $derived.by(() => {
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
    if (onChange) out.onChange = (e: any) => onChange(e?.value ?? e?.detail ?? 0);
    if (onCommit) out.onCommit = (e: any) => onCommit(e?.value ?? e?.detail ?? 0);
    return out;
  });
</script>

<slider {...attrs}>{@render children?.()}</slider>
