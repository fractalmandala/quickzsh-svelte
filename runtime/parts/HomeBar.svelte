<!--
  HomeBar.svelte — faithful port of quickzsh-main/runtime/parts/HomeBar.tsx
  (181 lines): the bottom home bar (workspace switcher with the sliding
  selected pill, front-app pill, mode badge, system tray) opening
  ControlCenter at bottom-right.

  Hook/prop mapping from the original (reconciler hooks -> Task C/N runes
  factories; each factory's `subscribe()` is the `$effect` cleanup):
    useReservedBottom(height) -> createReservedBottom(transport, height)
                                  (Task N; `keepWindowsClear` gates the
                                  surface's `reserveSpace` exactly as
                                  upstream, and `setHeight(height)` re-applies
                                  when the `height` prop changes, as
                                  upstream's dep on it did)
    useWindowManager()        -> createWindowManager(transport) (Task N),
                                  via the FloatBar seam: an optional
                                  `windowManager` prop overrides it, and the
                                  created instance is only subscribed when
                                  no override is given
    useFrontApp().name        -> createFrontApp(transport)
    useSystemStats()          -> createSystemStats(transport)
    useBattery()              -> createBattery(transport)
    useAudio()                -> createAudio(transport)
    useNetwork()              -> createNetwork(transport)
    useClock().now            -> createClock() (local interval)
    useState(open)            -> $state(open)
  `transport` is a prop (the runner hands it to the entry component; themes
  forward it) and is forwarded to ControlCenter (FloatBar pattern). Without
  one, a no-op transport is used so every hook sits on its defaults.

  `colors` prop is `Partial<AccentColors>` merged over HOME_COLORS from
  ./colors.ts, exactly as upstream (`{...HOME_COLORS, ...customColors}`).

  Deviations: none behavioural. The `key` on the workspace rows is not
  emitted (node `key` props are not part of the primitives' prop types in
  this runtime — see float.test.ts); Svelte's `{#each ... (ws.name)}` key
  covers the reconciliation role anyway. Upstream's inner `selected`
  absolute pill is a static Box positioned by `focusedIndex`, ported as-is.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import Box from "../primitives/Box.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createAudio } from "../hooks/audio.svelte.ts";
  import { createBattery } from "../hooks/battery.svelte.ts";
  import { createClock } from "../hooks/clock.svelte.ts";
  import { createFrontApp } from "../hooks/frontApp.svelte.ts";
  import { createNetwork } from "../hooks/network.svelte.ts";
  import { createReservedBottom } from "../hooks/reservedBottom.svelte.ts";
  import { createSystemStats } from "../hooks/systemStats.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import { createWindowManager, type WindowManager } from "../wm/windowManager.svelte.ts";
  import ControlCenter from "./ControlCenter.svelte";
  import { HOME_COLORS, type AccentColors } from "./colors.ts";
  import { batteryIcon, shortDate, shortTime, speakerIcon } from "./system.ts";
  import "./HomeBar.css";

  const WORKSPACE_WIDTH = 26;

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };

  let {
    height = 30,
    colors: customColors = undefined,
    transport: transportProp = undefined,
    windowManager: windowManagerProp = undefined,
  }: {
    height?: number;
    colors?: Partial<AccentColors>;
    transport?: SystemTransport;
    windowManager?: WindowManager;
  } = $props();

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect. `transport` ($derived) is only for template forwarding.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;
  const transport = $derived<SystemTransport>(getTransport());
  const colors = $derived<AccentColors>({ ...HOME_COLORS, ...customColors });

  const createdWm = createWindowManager(getTransport);
  // FloatBar seam: a supplied `windowManager` replaces the created one (and
  // the created one is not subscribed); otherwise the created instance is
  // the live connector-backed manager.
  $effect(() => {
    if (windowManagerProp) return;
    return createdWm.subscribe();
  });
  const wm = $derived<WindowManager>(windowManagerProp ?? createdWm);

  // Initial height only (creation-time seed, upstream useReservedBottom's first effect run); the setHeight $effect below tracks later height changes reactively.
  const reserved = createReservedBottom(getTransport, untrack(() => height));
  $effect(() => reserved.subscribe());
  // Upstream useReservedBottom(height) re-ran when height changed.
  $effect(() => {
    reserved.setHeight(height);
  });
  // Upstream's `useReservedBottom(height)` returned `!wm.connected` for the
  // one shared manager. With the seam override the effective manager is
  // the prop, so the gate reads it; without one it is the reserved-bottom
  // factory's own manager (same active connector either way).
  const keepWindowsClear = $derived(windowManagerProp ? !windowManagerProp.connected : reserved.keepWindowsClear);

  const frontApp = createFrontApp(getTransport);
  $effect(() => frontApp.subscribe());
  const stats = createSystemStats(getTransport);
  $effect(() => stats.subscribe());
  const battery = createBattery(getTransport);
  $effect(() => battery.subscribe());
  const audio = createAudio(getTransport);
  $effect(() => audio.subscribe());
  const network = createNetwork(getTransport);
  $effect(() => network.subscribe());
  const clock = createClock();
  $effect(() => clock.subscribe());

  let open = $state(false);

  const focusedIndex = $derived(wm.workspaces.findIndex((workspace) => workspace.focused));
  const lowBattery = $derived(battery.hasBattery && battery.percent <= 15 && !battery.charging);
</script>

<Surface
  id="home-bar"
  anchor="bottom-left"
  screen="all"
  marginX={0}
  marginY={0}
  width="100%"
  height={height}
  radius={0}
  level="floating"
  background={colors.bar}
  rememberPosition={false}
  reserveSpace={keepWindowsClear}
>
  <Stack height={height} align="stretch" justify="start">
    <Box height={1} background={colors.lines} />
    <Row height={height} align="center" gap={8} paddingLeft={8} paddingRight={6}>
      {#if wm.workspaces.length > 0}
        <Row height={height} onScroll={(deltaY: number) => wm.cycleWorkspace(deltaY)}>
          {#if focusedIndex >= 0}
            <Box
              position="absolute"
              x={focusedIndex * WORKSPACE_WIDTH + 1}
              y={4}
              width={24}
              height={22}
              radius={7}
              background={colors.selected}
              spring="snappy"
            />
          {/if}
          {#each wm.workspaces as workspace (workspace.name)}
            <Row
              width={WORKSPACE_WIDTH}
              height={height}
              align="center"
              justify="center"
              opacity={workspace.focused || workspace.urgent ? 1 : 0.65}
              hover={{ opacity: 1 }}
              onClick={() => wm.focusWorkspace(workspace.name)}
            >
              <Text
                size={12.5}
                weight={workspace.focused ? "semibold" : "medium"}
                color={workspace.urgent ? colors.warning : colors.text}
                tabular
              >
                {workspace.label}
              </Text>
              {#if workspace.urgent}
                <Box position="absolute" x={18} y={6} width={5} height={5} radius={2.5} background={colors.warning} />
              {/if}
            </Row>
          {/each}
        </Row>
      {/if}
      <Row height={22} align="center" gap={6} paddingX={9} radius={6} background={colors.hover}>
        <Icon name="macwindow" size={11.5} weight="semibold" color={colors.accent} />
        <Text size={12.5} weight="semibold" color={colors.text} maxWidth={220}>
          {frontApp.name || "Desktop"}
        </Text>
      </Row>
      <Spacer />
      {#if wm.mode}
        <Row align="center" gap={5} height={20} paddingX={8} radius={6} background={colors.badge}>
          <Icon name="keyboard" size={11} weight="bold" color={colors.badgeText} />
          <Text size={11.5} weight="semibold" color={colors.badgeText}>
            {wm.mode}
          </Text>
        </Row>
      {/if}
      <Row
        height={24}
        radius={7}
        align="center"
        gap={11}
        paddingX={10}
        background={open ? colors.selected : "clear"}
        hover={{ background: open ? colors.selected : colors.hover }}
        spring="snappy"
        onClick={() => (open = !open)}
      >
        {#if stats.cpu >= 85}
          <Row align="center" gap={4}>
            <Icon name="cpu" size={12} weight="semibold" color={colors.warning} />
            <Text size={12} weight="semibold" color={colors.warning} tabular>
              {`${Math.round(stats.cpu)}%`}
            </Text>
          </Row>
        {/if}
        <Icon
          name={network.connected ? "wifi" : "wifi.slash"}
          size={12.5}
          weight="semibold"
          color={network.connected ? colors.text : colors.warning}
        />
        <Icon name={speakerIcon(audio.volume, audio.muted)} size={12.5} weight="semibold" color={colors.text} />
        {#if battery.hasBattery}
          <Row align="center" gap={5}>
            <Icon
              name={batteryIcon(battery.percent, battery.charging)}
              width={22}
              size={12.5}
              weight="semibold"
              color={lowBattery ? colors.warning : colors.text}
            />
            <Text size={12.5} weight="semibold" color={lowBattery ? colors.warning : colors.text} tabular>
              {`${battery.percent}%`}
            </Text>
          </Row>
        {/if}
        <Text size={12.5} weight="medium" color={colors.mutedText}>
          {shortDate(clock.now)}
        </Text>
        <Text size={12.5} weight="semibold" color={colors.text} tabular>
          {shortTime(clock.now)}
        </Text>
        <Icon name="switch.2" size={12.5} weight="semibold" color={colors.text} />
      </Row>
    </Row>
  </Stack>
</Surface>
{#if open}
  <ControlCenter at="bottom-right" marginY={height + 8} {colors} {transport} onClose={() => (open = false)} />
{/if}
