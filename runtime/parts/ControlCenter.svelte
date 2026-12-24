<!--
  ControlCenter.svelte — faithful port of quickzsh-main/runtime/parts/ControlCenter.tsx
  (296 lines). This is THE ControlCenter: FloatBar.svelte imports it (the v1
  inlined snippet there is gone).

  Prop mapping: upstream props are {at, marginY, screen, colors, onClose};
  `transport` is the one addition (the FloatBar pattern — the runner hands
  it to the entry component and themes forward it; without one a no-op
  transport is used so the hooks sit on their defaults). Hook mapping:
    useAudio()       -> createAudio(transport)
    useBattery()     -> createBattery(transport)
    useNetwork()     -> createNetwork(transport)
    useSystemStats() -> createSystemStats(transport)
    useDisk()        -> createDisk(transport)
  each subscribed via `$effect(() => hook.subscribe())`. `colors` is a full
  AccentColors (callers merge partials over their palette first, as
  upstream: FloatBar passes its merged FloatColors). system.ts helpers
  (batteryIcon/speakerIcon/setVolume/toggleMute/openSettings) are imported
  from ./system.ts.
-->
<script lang="ts">
  import Box from "../primitives/Box.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Slider from "../primitives/Slider.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createAudio } from "../hooks/audio.svelte.ts";
  import { createBattery } from "../hooks/battery.svelte.ts";
  import { createDisk } from "../hooks/disk.svelte.ts";
  import { createNetwork } from "../hooks/network.svelte.ts";
  import { createSystemStats } from "../hooks/systemStats.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import type { ScreenTarget } from "../protocol.ts";
  import type { AccentColors } from "./colors.ts";
  import { batteryIcon, openSettings, setVolume, speakerIcon, toggleMute } from "./system.ts";
  import "./ControlCenter.css";

  const PANEL_WIDTH = 316;
  const CONTENT_WIDTH = PANEL_WIDTH - 24;
  const TILE_WIDTH = (CONTENT_WIDTH - 8) / 2;
  const CARD = "#ffffff12";

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };

  let {
    at,
    marginY,
    screen = undefined,
    colors,
    onClose,
    transport: transportProp = undefined,
  }: {
    at: "top-right" | "bottom-right";
    marginY: number;
    screen?: ScreenTarget;
    colors: AccentColors;
    onClose: () => void;
    transport?: SystemTransport;
  } = $props();

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;

  const audio = createAudio(getTransport);
  $effect(() => audio.subscribe());
  const battery = createBattery(getTransport);
  $effect(() => battery.subscribe());
  const network = createNetwork(getTransport);
  $effect(() => network.subscribe());
  const stats = createSystemStats(getTransport);
  $effect(() => stats.subscribe());
  const disk = createDisk(getTransport);
  $effect(() => disk.subscribe());

  const batteryColor = $derived(battery.percent <= 15 && !battery.charging ? colors.warning : colors.text);
  const batteryDetail = $derived(
    battery.charging
      ? "Charging"
      : battery.pluggedIn
        ? "Power adapter"
        : battery.lowPowerMode
          ? "Low power"
          : "On battery",
  );

  const openAndClose = (pane?: string) => {
    openSettings(pane);
    onClose();
  };
</script>

{#snippet panelCard(width: number | undefined, children: any)}
  <Column width={width} align="stretch" padding={10} radius={12} background={CARD} gap={6}>
    {@render children()}
  </Column>
{/snippet}

{#snippet toggleRow(icon: string, title: string, detail: string, on: boolean, onClick: () => void)}
  <Row
    height={42}
    align="center"
    gap={9}
    paddingX={6}
    radius={9}
    hover={{ background: colors.hover }}
    {onClick}
  >
    <Stack
      width={28}
      height={28}
      radius={14}
      background={on ? colors.badge : "#ffffff17"}
      press={{ scale: 0.94 }}
    >
      <Icon name={icon} size={13} weight="semibold" color={on ? colors.badgeText : colors.text} />
    </Stack>
    <Column flex={1} gap={1}>
      <Text size={12.5} weight="semibold" color={colors.text}>
        {title}
      </Text>
      <Text size={11} color={colors.mutedText} maxWidth={86}>
        {detail}
      </Text>
    </Column>
  </Row>
{/snippet}

{#snippet statItem(icon: string, label: string, value: string, detail: string, alert: boolean)}
  <Column flex={1} align="center" gap={3}>
    <Row align="center" gap={4}>
      <Icon name={icon} size={11} weight="semibold" color={alert ? colors.warning : colors.mutedText} />
      <Text size={10.5} weight="medium" color={colors.mutedText}>
        {label}
      </Text>
    </Row>
    <Text size={14} weight="semibold" color={alert ? colors.warning : colors.text} tabular>
      {value}
    </Text>
    <Text size={10} color={colors.mutedText} tabular>
      {detail}
    </Text>
  </Column>
{/snippet}

<Surface
  id="control-center"
  {at}
  marginX={10}
  {marginY}
  {screen}
  width={PANEL_WIDTH}
  radius={18}
  background={colors.menus}
  blur="hud"
  shadow
  borderColor={colors.lines}
  borderWidth={1}
  rememberPosition={false}
  enter={at === "bottom-right" ? "slide-up" : "slide-down"}
  exit="fade"
  onClickOutside={onClose}
>
  <Column padding={12} gap={8} align="stretch">
    <Row gap={8} align="stretch">
      {@render panelCard(TILE_WIDTH, tileLeft)}
      {@render panelCard(TILE_WIDTH, tileRight)}
    </Row>

    <Column align="stretch" padding={10} radius={12} background={CARD} gap={6}>
      <Row align="center" justify="between" paddingX={2}>
        <Text size={12.5} weight="semibold" color={colors.text}>
          Output
        </Text>
        <Text size={12} color={colors.mutedText} tabular>
          {audio.muted ? "Muted" : `${audio.volume}%`}
        </Text>
      </Row>
      <Slider
        width={CONTENT_WIDTH - 20}
        value={audio.muted ? 0 : audio.volume / 100}
        fillColor={colors.accent}
        trackColor="#00000040"
        knobSize={16}
        showKnobOnHover={false}
        onCommit={(value: number) => setVolume(value * 100)}
      />
      <Box height={1} background={colors.lines} />
      <Row
        height={28}
        align="center"
        gap={8}
        paddingX={4}
        radius={8}
        hover={{ background: colors.hover }}
        onClick={() => openAndClose("com.apple.Sound-Settings.extension")}
      >
        <Icon name="speaker.wave.2" size={12.5} color={colors.mutedText} />
        <Text flex={1} size={12} weight="medium" color={colors.text} maxWidth={210}>
          {audio.deviceName || "System Output"}
        </Text>
        <Icon name="chevron.right" size={10} weight="semibold" color={colors.mutedText} />
      </Row>
    </Column>

    <Column align="stretch" padding={10} radius={12} background={CARD} gap={6}>
      <Row gap={6}>
        {@render statItem("cpu", "CPU", `${Math.round(stats.cpu)}%`, "load", stats.cpu >= 85)}
        {@render statItem(
          "memorychip",
          "Memory",
          `${stats.memoryUsedGB.toFixed(1)} GB`,
          `of ${Math.round(stats.memoryTotalGB)} GB`,
          false,
        )}
        {@render statItem("internaldrive", "Storage", `${Math.round(disk.freeGB)} GB`, "free", disk.freeGB < 10)}
      </Row>
    </Column>

    <Row
      height={30}
      align="center"
      justify="center"
      gap={7}
      radius={9}
      background={CARD}
      hover={{ background: colors.hover }}
      onClick={() => openAndClose()}
    >
      <Icon name="gearshape.fill" size={12} color={colors.mutedText} />
      <Text size={12} weight="medium" color={colors.text}>
        System Settings
      </Text>
    </Row>
  </Column>
</Surface>

{#snippet tileLeft()}
  {@render toggleRow(
    network.connected ? "wifi" : "wifi.slash",
    "Wi-Fi",
    network.connected ? network.interfaceName || "Connected" : "Offline",
    network.connected,
    () => openAndClose("com.apple.wifi-settings-extension"),
  )}
  {@render toggleRow(
    speakerIcon(audio.volume, audio.muted),
    "Sound",
    audio.muted ? "Muted" : `${audio.volume}%`,
    !audio.muted,
    toggleMute,
  )}
{/snippet}

{#snippet tileRight()}
  <Column
    flex={1}
    paddingX={4}
    paddingY={2}
    radius={8}
    hover={{ background: colors.hover }}
    onClick={() => openAndClose("com.apple.Battery-Settings.extension")}
  >
    <Icon
      name={batteryIcon(battery.percent, battery.charging)}
      width={28}
      size={20}
      weight="medium"
      color={batteryColor}
    />
    <Spacer />
    <Text size={22} weight="semibold" color={batteryColor} tabular>
      {battery.hasBattery ? `${battery.percent}%` : "AC"}
    </Text>
    <Text size={11} color={colors.mutedText}>
      {battery.hasBattery ? batteryDetail : "Desktop power"}
    </Text>
  </Column>
{/snippet}
