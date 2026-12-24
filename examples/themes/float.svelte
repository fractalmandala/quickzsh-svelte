<!--
  float.svelte — faithful port of quickzsh-main/examples/themes/float.tsx.

  Same `colors` object, same `summary`/`preview` export shape as upstream:
  - `summary`: the picker subtitle string, unchanged.
  - `preview`: upstream is the inert element `<FloatPreview colors={colors}/>`;
    the Svelte equivalent is a snippet-shaped function `(anchor) => void`
    that renders FloatPreview with this theme's colours bound. A themes
    picker renders it with `{@render preview()}` (or mounts FloatPreview
    directly). It is bound here, in the module script, because a theme's
    preview must render standalone without mounting the bar.
  - default export: the theme component, `<FloatBar colors={colors}/>`.

  `transport` (and any other props, e.g. a `windowManager` seam) are
  forwarded to FloatBar untouched — the runner hands `transport` to the
  entry component, and the runes hooks FloatBar creates need it.
-->
<script module lang="ts">
  import { FloatPreview } from "quickzsh-svelte/parts/FloatBar.svelte";

  const colors = {
    bar: "#111318eb",
    menus: "#111318f4",
    text: "#f0f4f8",
    mutedText: "#9aa3b2",
    hover: "#ffffff18",
    selected: "#222736f5",
    lines: "#ffffff18",
    warning: "#f38ba8",
    accent: "#89b4fa",
    badge: "#89b4fa",
    badgeText: "#0f1218",
    memory: "#a6e3a1",
  };

  export const summary = "Flush notch-side top bar";
  export const preview = (anchor: any) => FloatPreview(anchor, { colors });
</script>

<script lang="ts">
  import FloatBar from "quickzsh-svelte/parts/FloatBar.svelte";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined, ...rest }: { transport?: SystemTransport; [key: string]: any } = $props();
</script>

<FloatBar {colors} {transport} {...rest} />
