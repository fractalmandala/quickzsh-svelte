/**
 * Components barrel — Kit (Pill/Card/Ring/Bar/Badge) + the Themes picker.
 *
 * Faithful port of the exports in quickzsh-main's `runtime/components/Kit.tsx`
 * and `Themes.tsx`, adapted to the Svelte runtime (Tasks B–E):
 *
 *  - Upstream Kit.tsx exported five function components from one file. A
 *    `.svelte` file has exactly one default component, so `Kit.svelte` is a
 *    single dispatching component (`kind="pill" | "card" | "ring" | "bar" |
 *    "badge"`) and this barrel re-exports that same component under each
 *    upstream name. `<Pill …/>`, `<Card …/>` etc. therefore keep working,
 *    with byte-identical node trees per kind.
 *  - `setThemes`/`setMenuBar`/`useControl`/`useHotkeys` lived in the retired
 *    reconciler. Their registries now live in the neutral
 *    `../registries.ts` (module stores + maps, no component imports) with
 *    the same semantics: latest-handler-wins, cleanup unregisters, menu-bar
 *    state merges. This barrel re-exports them (public API unchanged); the
 *    runner (`../runner.ts`) routes inbound `ctl`/`hotkey` HostMessages to
 *    `dispatchControl`/`dispatchHotkey` and sends the `{type:"ctlReply"}`.
 *  - `Theme.Component` was a TSX `ComponentFn`; here it is a Svelte
 *    component (rendered with the Themes `transport` prop forwarded;
 *    themes that declare no props ignore it harmlessly).
 *    `Theme.preview` was `string | Child`; here `string | Snippet`.
 */

import type { Snippet } from "svelte";
import type {
  AnimateMode,
  BlurMaterial,
  Color,
  FontWeight,
  GenericSurfaceSpec,
  TextAlign,
} from "../protocol.ts";

export { default as Kit } from "./Kit.svelte";
export { default as Pill } from "./Kit.svelte";
export { default as Card } from "./Kit.svelte";
export { default as Ring } from "./Kit.svelte";
export { default as Bar } from "./Kit.svelte";
export { default as Badge } from "./Kit.svelte";
export { default as Themes } from "./Themes.svelte";

/** Svelte context key carrying the current widget scope: `{ id?: string }`. */
export const WIDGET_ID_CONTEXT = "quickzsh-svelte.widgetId";

// ---------------------------------------------------------------------------
// Kit prop types (mirror quickzsh-main components/Kit.tsx)
// ---------------------------------------------------------------------------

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

/** Surface-level props Kit forwards to <Surface> (minus the ones it manages). */
export interface KitSurfaceProps extends Omit<GenericSurfaceSpec, "onClickOutside"> {
  id?: string;
  className?: string;
  class?: string;
  p?: number;
  px?: number;
  py?: number;
  w?: number;
  h?: number;
  bg?: Color;
  r?: number;
  glass?: boolean | BlurMaterial;
  draggable?: boolean;
  // container (Row/Column) props
  padding?: number;
  paddingX?: number;
  paddingY?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  gap?: number;
  align?: string;
  justify?: string;
  gradient?: string[];
  gradientDirection?: "vertical" | "horizontal" | "diagonal";
  opacity?: number;
  color?: Color;
  font?: string;
  size?: number;
  weight?: FontWeight;
  letterSpacing?: number;
  textAlign?: TextAlign;
  hover?: VisualPatchInput;
  press?: VisualPatchInput;
  animate?: AnimateMode;
  animateDuration?: number;
  delay?: number;
  borderColor?: Color;
  borderWidth?: number;
  shadow?: boolean;
  radius?: number;
  blur?: BlurMaterial;
  onClick?: () => void;
  onRightClick?: () => void;
  onScroll?: (deltaY: number) => void;
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
  onClickOutside?: () => void;
  children?: Snippet;
  [key: string]: any;
}

export interface PillProps extends KitSurfaceProps {}

export interface CardProps extends KitSurfaceProps {
  title?: string;
  subtitle?: string;
  icon?: string;
  accent?: Color;
}

export interface RingProps {
  value: number;
  size?: number;
  stroke?: Color;
  color?: Color;
  trackColor?: Color;
  strokeWidth?: number;
  label?: string;
  labelSize?: number;
  spring?: any;
  [key: string]: any;
}

export interface BarProps {
  value: number;
  width?: number;
  w?: number;
  height?: number;
  h?: number;
  color?: Color;
  trackColor?: Color;
  bg?: Color;
  background?: Color;
  radius?: number;
  r?: number;
  spring?: any;
  [key: string]: any;
}

export interface BadgeProps {
  icon?: string;
  color?: Color;
  bg?: Color;
  background?: Color;
  radius?: number;
  r?: number;
  gap?: number;
  align?: string;
  padding?: number;
  p?: number;
  paddingX?: number;
  px?: number;
  paddingY?: number;
  py?: number;
  className?: string;
  class?: string;
  children?: Snippet;
  [key: string]: any;
}

// ---------------------------------------------------------------------------
// Registries (moved to the neutral ../registries.ts; re-exported here so
// the public components-barrel API is unchanged)
// ---------------------------------------------------------------------------

export {
  controlRef,
  dispatchControl,
  dispatchHotkey,
  getMenuBar,
  hasControl,
  installedProblems,
  installedThemes,
  menuBar,
  registerControl,
  registerHotkeys,
  registeredHotkeys,
  setMenuBar,
  setThemes,
  type ControlHandler,
  type MenuBarState,
  type Theme,
  type ThemeProblem,
} from "../registries.ts";
