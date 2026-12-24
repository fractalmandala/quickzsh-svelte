<!--
  home.svelte — faithful port of quickzsh-main/examples/themes/home.tsx.

  Same `colors` object, same `summary`/`preview` export shape as upstream
  and as ../themes/float.svelte (the established example-theme pattern):
  - `summary`: the picker subtitle string, unchanged.
  - `preview`: upstream is the inert element `<HomePreview colors={colors}/>`;
    the Svelte equivalent is a snippet-shaped function `(anchor) => void`
    that renders HomePreview with this theme's colours bound. A themes
    picker renders it with `{@render preview()}` (or mounts HomePreview
    directly).
  - default export: the theme component — NotchIsland (gated on
    `hasNotch`, upstream `useScreen().hasNotch` ->
    `createScreen(transport).hasNotch`) plus `<HomeBar height={30}/>`:
    `defaultMode="music"`, the San Francisco weather config, timer
    presets [5, 15, 25], and the four builtin tabs as children, verbatim.

  `transport` (and any other props, e.g. a `windowManager` seam) are
  forwarded to HomeBar untouched (float.svelte precedent); `transport`
  also drives the screen hook here and is forwarded to NotchIsland,
  whose own screen hook needs it. Without a transport the screen hook
  would throw, so — as in the parts — a no-op transport is substituted
  when none is supplied (the runner always supplies the real one).
-->
<script module lang="ts">
  import { HomePreview } from "quickzsh-svelte/parts/ThemePreviews.svelte";

  const colors = {
    bar: "#22383a",
    menus: "#1b2d2ff2",
    text: "#f0f4f0",
    mutedText: "#aebfbb",
    hover: "#ffffff17",
    selected: "#ffffff26",
    lines: "#ffffff2b",
    warning: "#ff9f8a",
    accent: "#7fb8a0",
    badge: "#d5e8df",
    badgeText: "#1d3133",
  };

  export const summary = "Notch island & bottom bar";
  export const preview = (anchor: any) => HomePreview(anchor, { colors });
</script>

<script lang="ts">
  import HomeBar from "quickzsh-svelte/parts/HomeBar.svelte";
  import NotchIsland, { MusicTab, OffTab, TimerTab, WeatherTab } from "quickzsh-svelte/parts/NotchIsland.svelte";
  import { createScreen } from "quickzsh-svelte/hooks/screen.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined, ...rest }: { transport?: SystemTransport; [key: string]: any } = $props();

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };
  // $derived (not a capture) for template forwarding; factories below take a getter resolved at subscribe() time, so a transport swap re-subscribes via their $effects.
  const effectiveTransport = $derived<SystemTransport>(transport ?? NOOP_TRANSPORT);

  const screen = createScreen(() => transport ?? NOOP_TRANSPORT);
  $effect(() => screen.subscribe());
</script>

{#if screen.hasNotch}
  <NotchIsland
    defaultMode="music"
    weather={{ location: "San Francisco", latitude: 37.7749, longitude: -122.4194 }}
    timerPresets={[5, 15, 25]}
    transport={effectiveTransport}
  >
    <MusicTab />
    <WeatherTab />
    <TimerTab />
    <OffTab />
  </NotchIsland>
{/if}
<HomeBar height={30} {colors} transport={effectiveTransport} {...rest} />
