<!--
  workspace-dock.svelte — faithful port of
  quickzsh-main/examples/themes/workspace-dock.tsx.

  Same `colors` object, same `summary`/`preview`/`available` export shape
  as upstream and as ./float.svelte (the established example-theme
  pattern):
  - `available`: upstream `getWindowManager("ring")?.isAvailable()` —
    here the same call against quickzsh-svelte/wm/index.ts's registry (seeded
    with the ring connector), evaluated at import time exactly as
    upstream's module-level const.
  - `summary`: the picker subtitle string, unchanged.
  - `preview`: upstream is the inert element
    `<WorkspaceDockPreview colors={colors}/>`; the Svelte equivalent is a
    snippet-shaped function `(anchor) => void` that renders
    WorkspaceDockPreview with this theme's colours bound.
  - default export: `<WorkspaceDock hideDock={false} colors={colors}/>`,
    verbatim.

  `transport` (and any other props, e.g. a `windowManager` seam) are
  forwarded to WorkspaceDock untouched.
-->
<script module lang="ts">
  import { WorkspaceDockPreview } from "quickzsh-svelte/parts/ThemePreviews.svelte";
  import { getWindowManager } from "quickzsh-svelte/wm/index.ts";

  const colors = {
    bar: "#1c1f24f2",
    menus: "#1c1f24fa",
    text: "#eef0f3",
    mutedText: "#a4acb8",
    hover: "#ffffff14",
    selected: "#ffffff1f",
    lines: "#ffffff24",
    warning: "#ff8f7d",
    accent: "#2f6ea3",
  };

  export const available = getWindowManager("ring")?.isAvailable();
  export const summary = "Ring workspaces as cards";
  export const preview = (anchor: any) => WorkspaceDockPreview(anchor, { colors });
</script>

<script lang="ts">
  import WorkspaceDock from "quickzsh-svelte/parts/WorkspaceDock.svelte";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined, ...rest }: { transport?: SystemTransport; [key: string]: any } = $props();
</script>

<WorkspaceDock hideDock={false} {colors} {transport} {...rest} />
