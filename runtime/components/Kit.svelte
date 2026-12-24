<!--
  Kit — faithful port of quickzsh-main runtime/components/Kit.tsx
  (Pill, Card, Ring, Bar, Badge; 398 lines).

  A `.svelte` file has one default component, so the five upstream
  function components are one dispatching component here (`kind`), and
  runtime/components/index.ts re-exports it as Pill/Card/Ring/Bar/Badge.
  Each kind renders the identical upstream tree:
    pill/card → <Surface …><Row|Column …>{children}</Column…>
    ring      → <Circle/> or <Stack><Circle/><Text/></Stack>
    bar       → <Box clip><Box fill/></Box>
    badge     → <Row …>[<Icon/>]{children}</Row>

  `resolveKitSurface` below is a line-for-line port of upstream's
  (css.ts + theme-var defaults for blur/shadow/radius/border/padding,
  `__kitOwnedContainer: true` on the surface). Two upstream inputs have
  no host equivalent and are approximated, documented here:
  - `getCurrentAncestors()` (ancestor-aware descendant CSS): the custom
    renderer exposes no ancestor stack to component code, so the Kit
    pre-resolution matches with no ancestors. Plain class/tag/id rules
    (`.pill`, `.card`, `#themes`-independent) resolve identically;
    descendant-scoped rules still land on the rendered nodes because the
    host converter re-resolves CSS with real ancestors (host/tree.ts).
  - `getCurrentWidgetId()`: read from Svelte context key
    "quickzsh-svelte.widgetId" (`{id}`); Themes.svelte sets it around the active
    theme (upstream's widget-scope). Absent a provider, `id` is undefined
    exactly as outside a widget-scope upstream.
-->
<script lang="ts">
  import { getContext } from "svelte";
  import type { Snippet } from "svelte";
  import { getThemeNumber, getThemeVar, isSurfaceCssKey, resolveCssForNode } from "../css.ts";
  import type { Color } from "../protocol.ts";
  import Box from "../primitives/Box.svelte";
  import Circle from "../primitives/Circle.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import "./Kit.css";

  type KitKind = "pill" | "card" | "ring" | "bar" | "badge";

  type Props = {
    kind?: KitKind;
    // KitSurfaceProps (pill/card)
    id?: string;
    glass?: any;
    blur?: any;
    shadow?: boolean;
    radius?: number;
    r?: number;
    draggable?: boolean;
    padding?: number;
    p?: number;
    paddingX?: number;
    px?: number;
    paddingY?: number;
    py?: number;
    paddingTop?: number;
    paddingRight?: number;
    paddingBottom?: number;
    paddingLeft?: number;
    gap?: number;
    align?: any;
    justify?: any;
    borderColor?: any;
    borderWidth?: number;
    gradient?: any;
    gradientDirection?: any;
    opacity?: number;
    hover?: any;
    press?: any;
    animate?: any;
    animateDuration?: number;
    delay?: number;
    className?: string;
    class?: string;
    color?: Color;
    font?: string;
    size?: number;
    weight?: any;
    letterSpacing?: number;
    textAlign?: any;
    onClick?: () => void;
    onRightClick?: () => void;
    onScroll?: (deltaY: number) => void;
    onHoverStart?: () => void;
    onHoverEnd?: () => void;
    onClickOutside?: () => void;
    // Card extras
    title?: string;
    subtitle?: string;
    icon?: string;
    accent?: Color;
    // Ring
    value?: number;
    stroke?: Color;
    trackColor?: Color;
    strokeWidth?: number;
    label?: string;
    labelSize?: number;
    spring?: any;
    width?: number;
    w?: number;
    height?: number;
    h?: number;
    bg?: Color;
    background?: Color;
    children?: Snippet;
    [key: string]: any;
  };

  let {
    kind = "pill",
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
    onClickOutside,
    title,
    subtitle,
    icon,
    accent,
    value = 0,
    stroke,
    trackColor,
    strokeWidth,
    label,
    labelSize,
    spring,
    width,
    w,
    height,
    h,
    bg,
    background,
    children,
    ...rest
  }: Props = $props();

  const widgetScope = getContext<{ id?: string } | undefined>("quickzsh-svelte.widgetId");

  function pickDefined<T>(...values: (T | undefined)[]): T | undefined {
    for (const v of values) {
      if (v !== undefined) return v;
    }
    return undefined;
  }

  // Port of upstream resolveKitSurface("pill" | "card", props).
  const resolved = $derived.by(() => {
    const role = kind === "card" ? "card" : "pill";
    const mergedClass = [role, cls, className].filter(Boolean).join(" ");
    const effectiveId = id ?? widgetScope?.id;
    const css = resolveCssForNode(["surface", role], effectiveId, mergedClass, []);

    const explicitBlur =
      blur !== undefined
        ? blur
        : glass === false
          ? ""
          : glass === true
            ? "hud"
            : typeof glass === "string"
              ? glass
              : undefined;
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

    // Other surface-spec props (at/anchor/level/screen/margin…/enter/exit)
    // ride `rest`; onClickOutside is a callback prop on Surface, forwarded
    // explicitly below via surfaceRest assembly.
    const surfaceRest: Record<string, any> = { ...rest };
    if (bg !== undefined && surfaceRest.background === undefined) surfaceRest.background = bg;
    if (onClickOutside !== undefined) surfaceRest.onClickOutside = onClickOutside;

    const surfaceProps: Record<string, any> = {
      ...cssSurfaceExtras,
      ...surfaceRest,
      id,
      className: mergedClass,
      // blur:"" (glass === false upstream) is OMITTED, not forwarded: the
      // host tree converter reads "" as boolean true, which would turn
      // "no blur" into blur:true on the surface.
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
  });

  const resolvedAccent = $derived(accent ?? getThemeVar("--accent", "#34d399"));

  // Ring (upstream defaults: size 36, track #ffffff22, strokeWidth 3.5, spring "snappy").
  // Ring's `size` IS the diameter (RingProps.size upstream); the text-size
  // meaning only applies to pill/card container props.
  const ringSize = $derived(size ?? width ?? w ?? 36);

  // Layout props destructured above for pill/card/badge resolution, handed
  // back to Ring/Bar's rest spread (upstream passed them through untouched).
  const layoutPassthrough = $derived.by(() => {
    const out: Record<string, any> = {};
    const entries: [string, any][] = [
      ["padding", padding], ["p", p], ["paddingX", paddingX], ["px", px],
      ["paddingY", paddingY], ["py", py], ["paddingTop", paddingTop],
      ["paddingRight", paddingRight], ["paddingBottom", paddingBottom],
      ["paddingLeft", paddingLeft], ["gap", gap], ["align", align],
      ["justify", justify], ["opacity", opacity], ["hover", hover],
      ["press", press], ["animate", animate], ["animateDuration", animateDuration],
      ["delay", delay], ["gradient", gradient], ["gradientDirection", gradientDirection],
      ["onClick", onClick], ["onRightClick", onRightClick], ["onScroll", onScroll],
      ["onHoverStart", onHoverStart], ["onHoverEnd", onHoverEnd],
    ];
    for (const [k, v] of entries) if (v !== undefined) out[k] = v;
    return out;
  });
  const ringProgress = $derived(Math.max(0, Math.min(1, value)));
  const ringColor = $derived(stroke ?? color ?? getThemeVar("--accent", "#34d399"));
  const ringStrokeWidth = $derived(strokeWidth ?? 3.5);
  const ringTrack = $derived(trackColor ?? "#ffffff22");
  const ringSpring = $derived(spring ?? "snappy");
  const ringLabelSize = $derived(labelSize ?? Math.max(9, Math.round(ringSize * 0.28)));

  // Bar (upstream defaults: w 140, h 6, track #ffffff22, radius h/2)
  const barW = $derived(width ?? w ?? 140);
  const barH = $derived(height ?? h ?? 6);
  const barFillWidth = $derived.by(() => {
    const clamped = Math.max(0, Math.min(1, value));
    return clamped > 0 ? Math.max(barH, Math.round(barW * clamped)) : 0;
  });
  const barColor = $derived(color ?? getThemeVar("--accent", "#34d399"));
  const barTrack = $derived(trackColor ?? background ?? bg ?? "#ffffff22");
  const barRadius = $derived(radius ?? r ?? barH / 2);
  const barSpring = $derived(spring ?? "snappy");

  // Badge
  const badge = $derived.by(() => {
    const mergedClass = ["badge", cls, className].filter(Boolean).join(" ");
    const css = resolveCssForNode(["row", "badge"], id, mergedClass, []);
    const resolvedColor = pickDefined(color, css.color, getThemeVar("--accent", "#34d399"));
    const explicitAll = padding ?? p;
    const padProps =
      explicitAll !== undefined
        ? { padding: explicitAll, paddingX: paddingX ?? px, paddingY: paddingY ?? py }
        : {
            paddingX: pickDefined(paddingX, px, css.paddingX, css.padding, 8),
            paddingY: pickDefined(paddingY, py, css.paddingY, css.padding, 3),
          };
    return {
      mergedClass,
      resolvedColor,
      padProps,
      align: pickDefined(align, css.align, "center"),
      gap: pickDefined(gap, css.gap, 4),
      background: pickDefined(background, bg, css.background, "#ffffff14"),
      radius: pickDefined(radius, r, css.radius, 999),
    };
  });
</script>

{#if kind === "card"}
  <Surface {...resolved.surfaceProps}>
    <Column {...resolved.containerProps}>
      {#if title || icon || subtitle}
        <Row align="center" gap={6}>
          {#if icon}<Icon name={icon} size={13} color={resolvedAccent} />{/if}
          {#if title}
            <Text className="card-title" size={13} weight="semibold" color="primary">{title}</Text>
          {/if}
          {#if subtitle}
            <Text className="card-subtitle" size={11} color="dim">{subtitle}</Text>
          {/if}
        </Row>
      {/if}
      {@render children?.()}
    </Column>
  </Surface>
{:else if kind === "ring"}
  {#if !label}
    <Circle
      size={ringSize}
      stroke={ringColor}
      trackColor={ringTrack}
      strokeWidth={ringStrokeWidth}
      progress={ringProgress}
      spring={ringSpring}
      {...layoutPassthrough}
      {...rest}
    />
  {:else}
    <Stack width={ringSize} height={ringSize} {...layoutPassthrough} {...rest}>
      <Circle
        size={ringSize}
        stroke={ringColor}
        trackColor={ringTrack}
        strokeWidth={ringStrokeWidth}
        progress={ringProgress}
        spring={ringSpring}
      />
      <Text size={ringLabelSize} weight="bold" tabular>{label}</Text>
    </Stack>
  {/if}
{:else if kind === "bar"}
  <Box width={barW} height={barH} background={barTrack} radius={barRadius} clip {...layoutPassthrough} {...rest}>
    <Box width={barFillWidth} height={barH} background={barColor} radius={barRadius} spring={barSpring} />
  </Box>
{:else if kind === "badge"}
  <Row
    className={badge.mergedClass}
    align={badge.align}
    gap={badge.gap}
    {...badge.padProps}
    background={badge.background}
    radius={badge.radius}
    color={badge.resolvedColor}
    {...rest}
  >
    {#if icon}<Icon name={icon} size={11} color={badge.resolvedColor} />{/if}
    {@render children?.()}
  </Row>
{:else}
  <!-- pill (default) -->
  <Surface {...resolved.surfaceProps}>
    <Row {...resolved.containerProps}>{@render children?.()}</Row>
  </Surface>
{/if}
