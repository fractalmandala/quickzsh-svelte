/**
 * Markup types for quickzsh-svelte's host elements. Adapted from
 * gpuix-fractalsvelte/src/html.d.ts: tsconfig's
 * `"svelteOptions": { "namespace": "quickzshSvelteHTML" }` points the Svelte
 * language server / svelte-check here instead of the DOM types, so a
 * widget author (or a primitive) writing `<row gap={8}>`,
 * `<text weight="semibold">`, `<surface anchor="top-right">` checks
 * against the protocol fields in ./protocol.ts — and `<div>`/`<span>`
 * deliberately do not check: there is no DOM rendering path here.
 *
 * Placement: this file sits next to protocol.ts (the source of the
 * field types) rather than in a src/ that does not exist in this tree.
 *
 * Field shapes mirror the primitives' Props (NodeStyle + text fields +
 * per-node extras) and GenericSurfaceSpec for <surface>/<overlay>.
 * Requiredness (e.g. Icon's `name`, Path's `d`) is enforced by the
 * primitive components' own Props, so host attributes stay optional —
 * the primitives spread a normalized `Record<string, any>` onto these
 * tags and svelte-check must not demand fields the spread may carry
 * dynamically.
 *
 * svelte2tsx lowercases every attribute name except `on*` before
 * checking it (unless the tag is hyphenated), so camelCase protocol
 * fields are also declared in lowercase (`paddingX` / `paddingx`);
 * the `{paddingX}` shorthand keeps its case at runtime. Handler props
 * are declared in both spellings authors write: `onClick` (the
 * protocol/primitive prop name, carried by spreads) and `onclick`.
 */

import type { Snippet } from "svelte";
import type { ClassValue } from "svelte/elements";
import type {
	Color,
	FontWeight,
	GenericSurfaceSpec,
	NodeStyle,
	TextAlign,
} from "./protocol.ts";
import type { ShadowNode } from "./host/renderer.ts";

/**
 * Host event handlers. The host delivers an event object whose payload
 * fields (`value`, `detail`) are unwrapped by the primitives
 * (`onScroll` → deltaY, `onChange`/`onCommit` → value); the payload
 * shape is not part of protocol.ts, so it is genuinely untyped here —
 * authors should use the primitive components' typed callbacks and
 * treat host-element handlers as `() => void` unless they unwrap
 * `event.value`/`event.detail` themselves.
 */
type Handler = ((event: any) => void) | null | undefined;
type Flag = boolean | "true" | "false" | "" | null | undefined;
type Count = number | `${number}` | null | undefined;
type Text = string | null | undefined;

interface NodeEvents {
	onClick?: Handler;
	onclick?: Handler;
	onRightClick?: Handler;
	onrightclick?: Handler;
	onScroll?: Handler;
	onscroll?: Handler;
	onHoverStart?: Handler;
	onhoverstart?: Handler;
	onHoverEnd?: Handler;
	onhoverend?: Handler;
	onChange?: Handler;
	onchange?: Handler;
	onCommit?: Handler;
	oncommit?: Handler;
}

interface NodeAttributes extends NodeStyle, NodeEvents {
	children?: Snippet;
	/** CSS class text, bridged to the host stylesheet (css-bridge). */
	class?: ClassValue | null | undefined;
	className?: Text;
	/** protocol UINode.key — stable identity for the host diff. */
	key?: Text;
	// Text fields every Box-derived primitive accepts (protocol UINode).
	color?: Color;
	font?: Text;
	size?: Count;
	weight?: FontWeight;
	letterSpacing?: Count;
	letterspacing?: Count;
	textAlign?: TextAlign;
	textalign?: TextAlign;
	// Lowercase twins of the camelCase NodeStyle fields (see header).
	minwidth?: Count;
	minheight?: Count;
	maxwidth?: Count;
	maxheight?: Count;
	paddingx?: Count;
	paddingy?: Count;
	paddingtop?: Count;
	paddingright?: Count;
	paddingbottom?: Count;
	paddingleft?: Count;
	bordercolor?: Color;
	borderwidth?: Count;
	earradius?: Count;
	shadowcolor?: Color;
	shadowradius?: Count;
	shadowopacity?: Count;
	shadowoffsety?: Count;
	animateduration?: Count;
	gradientdirection?: NodeStyle["gradientDirection"];
	// Svelte drops a return that is not a function, so `(node) => (x = node)` is fine.
	[key: symbol]: ((node: ShadowNode) => unknown) | false | null | undefined;
}

interface TextAttributes extends NodeAttributes {
	text?: Text;
	tabular?: Flag;
	monospace?: Flag;
	maxLines?: Count;
	maxlines?: Count;
}

interface IconAttributes extends NodeAttributes {
	name?: Text;
}

interface ButtonAttributes extends NodeAttributes {
	label?: Text;
	icon?: Text;
	diameter?: Count;
	active?: Flag;
	tint?: Color;
}

interface SegmentedAttributes extends NodeAttributes {
	icons?: string[];
	value?: Count;
	fillColor?: Color;
	fillcolor?: Color;
	tint?: Color;
}

interface SliderAttributes extends NodeAttributes {
	value?: Count;
	baseHeight?: Count;
	baseheight?: Count;
	hoverHeight?: Count;
	hoverheight?: Count;
	knobSize?: Count;
	knobsize?: Count;
	showKnobOnHover?: Flag;
	showknobonhover?: Flag;
	fillColor?: Color;
	fillcolor?: Color;
	trackColor?: Color;
	trackcolor?: Color;
}

interface EqualizerAttributes extends NodeAttributes {
	playing?: Flag;
}

interface ImageAttributes extends NodeAttributes {
	src?: Text;
}

interface CircleAttributes extends NodeAttributes {
	fill?: Color;
	stroke?: Color;
	strokeWidth?: Count;
	strokewidth?: Count;
	lineCap?: "butt" | "round" | "square";
	linecap?: "butt" | "round" | "square";
	dash?: number[];
	progress?: Count;
	trackColor?: Color;
	trackcolor?: Color;
}

interface PathAttributes extends NodeAttributes {
	d?: Text;
	viewBox?: [number, number, number, number];
	viewbox?: [number, number, number, number];
	fill?: Color;
	stroke?: Color;
	strokeWidth?: Count;
	strokewidth?: Count;
	lineCap?: "butt" | "round" | "square";
	linecap?: "butt" | "round" | "square";
	lineJoin?: "miter" | "round" | "bevel";
	linejoin?: "miter" | "round" | "bevel";
	dash?: number[];
	strokeStart?: Count;
	strokestart?: Count;
	strokeEnd?: Count;
	strokeend?: Count;
}

interface LineAttributes extends NodeAttributes {
	x1?: Count;
	y1?: Count;
	x2?: Count;
	y2?: Count;
	stroke?: Color;
	strokeWidth?: Count;
	strokewidth?: Count;
	lineCap?: "butt" | "round" | "square";
	linecap?: "butt" | "round" | "square";
	dash?: number[];
}

/** <surface>/<overlay>: GenericSurfaceSpec plus the layout shorthand fields the primitives forward. */
interface SurfaceAttributes extends GenericSurfaceSpec, NodeEvents {
	children?: Snippet;
	class?: ClassValue | null | undefined;
	className?: Text;
	key?: Text;
	font?: Text;
	size?: Count;
	weight?: FontWeight;
	letterSpacing?: Count;
	letterspacing?: Count;
	textAlign?: TextAlign;
	textalign?: TextAlign;
	// SurfaceLayoutProps (primitives Surface/Overlay): layout fields
	// beyond GenericSurfaceSpec, forwarded onto the wrapper node.
	padding?: Count;
	paddingX?: Count;
	paddingx?: Count;
	paddingY?: Count;
	paddingy?: Count;
	paddingTop?: Count;
	paddingtop?: Count;
	paddingRight?: Count;
	paddingright?: Count;
	paddingBottom?: Count;
	paddingbottom?: Count;
	paddingLeft?: Count;
	paddingleft?: Count;
	borderWidth?: Count;
	borderwidth?: Count;
	gradient?: string[];
	gradientDirection?: NodeStyle["gradientDirection"];
	gradientdirection?: NodeStyle["gradientDirection"];
	opacity?: Count;
	// `onClickOutside` arrives as a callback on the primitive; the host
	// attribute GenericSurfaceSpec carries is its handler id string.
	[key: symbol]: ((node: ShadowNode) => unknown) | false | null | undefined;
}

/** `<svelte:window>` and friends have nothing to bind to here; Svelte's own tags take their own attributes. */
interface SvelteTags {
	"svelte:element": NodeAttributes & { this?: string | null };
	"svelte:boundary": { onerror?: (error: unknown, reset: () => void) => void; failed?: Snippet<[unknown, () => void]>; pending?: Snippet; children?: Snippet };
	"svelte:options": Record<string, unknown>;
	"svelte:head": { children?: Snippet };
	"svelte:window": Record<string, unknown>;
	"svelte:document": Record<string, unknown>;
	"svelte:body": Record<string, unknown>;
}

// FloatBar.svelte's module script exports FloatPreview (a component
// function written against the internal client APIs). svelte-check
// reads that export from the file itself; plain tsc cannot load
// .svelte files and only sees svelte's '*.svelte' wildcard (default
// export), so `import { FloatPreview }` from a .ts file (parts/index)
// needs this declaration. Property types stay structural: the real
// FloatColors interface lives in FloatBar.svelte's module script.
// Exact specifier (as written in parts/index.ts): it outranks
// svelte's '*.svelte' wildcard for plain tsc, while svelte-check
// still resolves the real .svelte file for .svelte importers.
declare module "./FloatBar.svelte" {
	export function FloatPreview(anchor: unknown, props?: { colors?: Record<string, string> }): void;
}


declare global {
	namespace quickzshSvelteHTML {
		function mapElementTag(tag: string): ShadowNode;

		function createElement<Elements extends IntrinsicElements, Key extends keyof Elements>(
			element: Key | undefined | null,
			attrs: string extends Key ? NodeAttributes : Elements[Key]
		): ShadowNode;
		function createElement<Elements extends IntrinsicElements, Key extends keyof Elements, T>(
			element: Key | undefined | null,
			attrsEnhancers: T,
			attrs: (string extends Key ? NodeAttributes : Elements[Key]) & T
		): ShadowNode;

		interface IntrinsicElements extends SvelteTags {
			box: NodeAttributes;
			row: NodeAttributes;
			column: NodeAttributes;
			stack: NodeAttributes;
			spacer: NodeAttributes;
			text: TextAttributes;
			marquee: TextAttributes;
			icon: IconAttributes;
			button: ButtonAttributes;
			segmented: SegmentedAttributes;
			slider: SliderAttributes;
			equalizer: EqualizerAttributes;
			image: ImageAttributes;
			circle: CircleAttributes;
			path: PathAttributes;
			line: LineAttributes;
			surface: SurfaceAttributes;
			overlay: SurfaceAttributes;
		}
	}
}
