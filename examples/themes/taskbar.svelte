<!--
  taskbar.svelte — faithful port of quickzsh-main/examples/themes/taskbar.tsx.

  Same `colors` object, same `summary`/`preview` export shape as upstream
  and as ./float.svelte (the established example-theme pattern):
  - `summary`: the picker subtitle string, unchanged.
  - `preview`: upstream is the inert element `<TaskbarPreview colors={colors}/>`;
    the Svelte equivalent is a snippet-shaped function `(anchor) => void`
    that renders TaskbarPreview with this theme's colours bound.
  - default export: `<Taskbar height={44} hideDock={false} colors={colors}/>`,
    verbatim.

  `transport` (and any other props, e.g. a `taskbarApps`/`windowManager`
  seam) are forwarded to Taskbar untouched — the runner hands `transport`
  to the entry component, and the runes hooks Taskbar creates need it.
-->
<script module lang="ts">
  import { TaskbarPreview } from "quickzsh-svelte/parts/ThemePreviews.svelte";

  const colors = {
    bar: "#17181cf5",
    menus: "#1d1f24fa",
    text: "#f3f4f6",
    mutedText: "#a3a8b3",
    hover: "#ffffff14",
    selected: "#ffffff24",
    lines: "#ffffff1f",
    warning: "#ff8f7d",
  };

  export const summary = "App buttons with window control";
  export const preview = (anchor: any) => TaskbarPreview(anchor, { colors });
</script>

<script lang="ts">
  import Taskbar from "quickzsh-svelte/parts/Taskbar.svelte";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined, ...rest }: { transport?: SystemTransport; [key: string]: any } = $props();
</script>

<Taskbar height={44} hideDock={false} {colors} {transport} {...rest} />
