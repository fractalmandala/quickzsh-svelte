<script lang="ts">
  import type { Snippet } from "svelte";
  import type { SystemTransport } from "../hooks/transport.ts";
  import { setMenuBar } from "../registries.ts";
  import { createFullscreenSync } from "../wm/windowManager.svelte.ts";

  // Faithful to Shell in quickzsh-main primitives.ts: upstream Shell renders
  // a Fragment and, as side effects, calls setMenuBar({ menuBarIcon }) and
  // useFullscreenSync() from the retired reconciler/wm modules. Both now
  // really run here:
  //  - `menuBarIcon` (default true) is written into the menu-bar registry
  //    (`../registries.ts` `setMenuBar`, merged — Themes.svelte reads it back
  //    via `getMenuBar()` when it syncs `{type:"menuBar"}` to Swift) whenever
  //    the prop changes. Like upstream, unmount does not reset it.
  //  - the fullscreen sync from Task I's wm adapter
  //    (`createFullscreenSync(transport)` in `../wm/windowManager.svelte.ts`)
  //    forwards the active window-manager connector's fullscreen flag to
  //    Swift as deduped `{type:"fullscreen"}` messages; its `subscribe()`
  //    is the `$effect` cleanup, so unmount detaches from the connector and
  //    (if it last sent `true`) sends `false`, mirroring upstream unmount.
  // Children pass through as a fragment, exactly as upstream — Shell is the
  // one export that does not render a single host element, because upstream
  // does not either.
  //
  // `transport` is the runner's SystemTransport (the runner hands it to the
  // entry component; forward it: `<Shell {transport}>`). It is passed to the
  // sync as a getter resolved at subscribe() time, so a swap re-subscribes
  // via the $effect below. When absent, a no-op transport is used: the sync
  // still subscribes/unsubscribes correctly, its messages just go nowhere —
  // the pre-Task-K standalone case.
  const NOOP_TRANSPORT: SystemTransport = {
    send(_message) {},
    onSystem(_listener) {
      return () => {};
    },
  };

  let {
    children,
    menuBarIcon = true,
    transport = undefined,
  }: { children?: Snippet; menuBarIcon?: boolean; transport?: SystemTransport } = $props();

  // Getter, not a capture: createFullscreenSync resolves it at subscribe() time, so a transport swap re-subscribes via the $effect below.
  const fullscreenSync = createFullscreenSync(() => transport ?? NOOP_TRANSPORT);

  $effect(() => {
    setMenuBar({ menuBarIcon });
  });
  $effect(() => fullscreenSync.subscribe());
</script>

{@render children?.()}
