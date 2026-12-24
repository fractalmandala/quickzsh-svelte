<!--
  FloatBar.svelte — faithful port of quickzsh-main/runtime/parts/FloatBar.tsx
  (231 lines), plus its FloatPreview equivalent (upstream:
  parts/ThemePreviews.tsx `FloatPreview`), plus the ControlCenter panel it
  opens — now imported from ./ControlCenter.svelte (THE ControlCenter port)
  instead of the v1 inlined snippet. Colours come from ./colors.ts and the
  date/battery/speaker helpers from ./system.ts (re-exported below for
  backward compatibility with v1 importers of this module).

  Hook/prop mapping from the original (reconciler hooks -> Task C runes
  factories; each factory's `subscribe()` is the `$effect` cleanup):
    useScreen().menuBarHeight          -> createScreen(transport)      (topic wired)
    useFrontApp().name                 -> createFrontApp(transport)    (STUB upstream of us: typed no-op snapshot, name "")
    useSystemStats()                   -> createSystemStats(transport) (STUB: cpu/memory 0)
    useAudio()                         -> createAudio(transport)       (STUB: volume 0, muted false)
    useNetwork()                       -> createNetwork(transport)     (STUB: connected false)
    useBattery()                       -> createBattery(transport)     (topic wired)
    useClock().now                     -> createClock()                (local interval, no transport)
    useDisk() (ControlCenter only)     -> createDisk(transport)        (STUB: freeGB 0)
    useWindowManager()                 -> NO Task C hook exists (wm/ unported in v1):
                                          optional `windowManager` prop seam with the same
                                          shape FloatBar uses ({workspaces, focusWorkspace,
                                          cycleWorkspace}); absent => empty state, so the
                                          workspace row is omitted exactly as upstream when
                                          no connector is available (`workspaces.length > 0`).
    useState(open)                     -> $state(open)
    useState(cpuHistory) + useEffect   -> $state + $effect tracking stats.cpu (untrack for the read),
                                          same fill/roll logic as upstream.
    useEffect subscriptions            -> $effect(() => hook.subscribe()) per hook above.
  `transport` is a prop (the runner hands it to the entry component; themes
  forward it). Without one, a no-op transport is used so the wired hooks
  (battery/screen) sit on their defaults instead of throwing.

  `colors` prop is `Partial<FloatColors>` merged over FLOAT_COLORS, exactly
  as upstream (`{...FLOAT_COLORS, ...customColors}`).

  The disk hook is still created + subscribed up-front here (as in v1), so
  the transport topic set is unchanged before the tray is clicked;
  ControlCenter creates its own disk instance on mount and both share the
  transport hub cache.
-->
<script module lang="ts">
  import hostRenderer from "../host/index.ts";
  // The compiler forbids the literal `svelte/internal/client` specifier in
  // authored code, but its own generated imports use exactly that module.
  // This relative path resolves to the same pinned file (node_modules/
  // svelte@5.63.0), so there is one runtime instance.
  // @ts-expect-error -- internal client build ships no .d.ts for this deep path; the relative import above is deliberate (see comment).
  import * as client from "../../node_modules/svelte/src/internal/client/index.js";

  // Shared palettes/helpers now live in ./colors.ts and ./system.ts;
  // re-exported here so v1 importers of this module keep working.
  import { FLOAT_COLORS, type AccentColors, type BarColors, type FloatColors } from "./colors.ts";
  import { batteryIcon, shortDate, shortTime, speakerIcon } from "./system.ts";
  export { FLOAT_COLORS };
  export type { AccentColors, BarColors, FloatColors };

  // The slice of upstream's WindowManagerSnapshot FloatBar reads/calls
  // (runtime/wm/types.ts Workspace + actions). Seam for the unported wm/.
  export interface WorkspaceLike {
    name: string;
    label: string;
    focused: boolean;
    urgent: boolean;
  }

  export interface WindowManagerLike {
    workspaces: WorkspaceLike[];
    focusWorkspace(name: string): void;
    cycleWorkspace(deltaY: number): void;
  }

  const NOOP_TRANSPORT = {
    send(_message: any): void {},
    onSystem(_listener: any): () => void {
      return () => {};
    },
  };

  const EMPTY_WINDOW_MANAGER: WindowManagerLike = {
    workspaces: [],
    focusWorkspace(_name: string): void {},
    cycleWorkspace(_deltaY: number): void {},
  };

  /**
   * FloatPreview — the upstream ThemePreviews.tsx component, exported from
   * this file as the task requires. Svelte cannot module-export a snippet
   * or a second component, so this is a component function written against
   * the pinned build's internal client APIs, mirroring exactly what the
   * compiler emits for the equivalent raw-tag markup (from_tree template +
   * set_attribute + template_effect for the two theme colours + append).
   * The emitted tree is identical to rendering Stack/Box/Row/Spacer
   * primitives: those components each forward to the same single host
   * element. Colours default to FLOAT_COLORS when `colors` is absent.
   */
  const previewRoot = client.from_tree([
    [
      "stack",
      { gradientDirection: "diagonal" },
      ["box", { position: "absolute", background: "#000000" }],
      " ",
      [
        "row",
        { position: "absolute", align: "center" },
        ["box", { borderColor: "#ffffff24" }],
        " ",
        ["spacer"],
        " ",
        ["box"],
      ],
    ],
  ]);

  export function FloatPreview(anchor: any, props: any) {
    const previousRenderer = client.push_renderer(hostRenderer);
    client.push(props, true);
    const readColors = (): FloatColors => {
      const c = props?.colors;
      const value = typeof c === "function" ? c() : c;
      return value ?? FLOAT_COLORS;
    };

    const stack = previewRoot();
    client.set_attribute(stack, "width", 216);
    client.set_attribute(stack, "height", 122);
    client.set_attribute(stack, "gradient", ["#101319", "#1a1f2c"]);

    const box = client.child(stack);
    client.set_attribute(box, "top", 0);
    client.set_attribute(box, "left", 76);
    client.set_attribute(box, "width", 64);
    client.set_attribute(box, "height", 12);
    client.set_attribute(box, "radius", 5);

    const row = client.sibling(box, 2);
    client.set_attribute(row, "top", 4);
    client.set_attribute(row, "left", 6);
    client.set_attribute(row, "width", 204);
    client.set_attribute(row, "height", 12);

    const box1 = client.child(row);
    client.set_attribute(box1, "width", 54);
    client.set_attribute(box1, "height", 12);
    client.set_attribute(box1, "radius", 4);
    client.set_attribute(box1, "borderWidth", 1);

    const box2 = client.sibling(box1, 4);
    client.set_attribute(box2, "width", 68);
    client.set_attribute(box2, "height", 12);
    client.set_attribute(box2, "radius", 4);
    client.set_attribute(box2, "borderWidth", 1);
    client.reset(row);
    client.reset(stack);

    client.template_effect(() => {
      const colors = readColors();
      client.set_attribute(box1, "background", colors.bar);
      client.set_attribute(box2, "background", colors.bar);
      client.set_attribute(box2, "borderColor", colors.accent);
    });

    client.append(anchor, stack);
    client.pop_renderer(previousRenderer);
    client.pop();
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Path from "../primitives/Path.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createAudio } from "../hooks/audio.svelte.ts";
  import { createBattery } from "../hooks/battery.svelte.ts";
  import { createClock } from "../hooks/clock.svelte.ts";
  import { createDisk } from "../hooks/disk.svelte.ts";
  import { createFrontApp } from "../hooks/frontApp.svelte.ts";
  import { createNetwork } from "../hooks/network.svelte.ts";
  import { createScreen } from "../hooks/screen.svelte.ts";
  import { createSystemStats } from "../hooks/systemStats.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import ControlCenter from "./ControlCenter.svelte";
  import "./FloatBar.css";

  const SAMPLES = 24;
  const GRAPH_WIDTH = 44;
  const GRAPH_HEIGHT = 13;

  let {
    colors: customColors = undefined,
    transport: transportProp = undefined,
    windowManager = undefined,
  }: {
    colors?: Partial<FloatColors>;
    transport?: SystemTransport;
    windowManager?: WindowManagerLike;
  } = $props();

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect. `transport` ($derived) is only for template forwarding.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;
  const transport = $derived<SystemTransport>(getTransport());
  const colors = $derived<FloatColors>({ ...FLOAT_COLORS, ...customColors });
  const wm = $derived<WindowManagerLike>(windowManager ?? EMPTY_WINDOW_MANAGER);

  const screen = createScreen(getTransport);
  $effect(() => screen.subscribe());
  const height = $derived(Math.max(28, screen.menuBarHeight || 32));

  const frontApp = createFrontApp(getTransport);
  $effect(() => frontApp.subscribe());
  const stats = createSystemStats(getTransport);
  $effect(() => stats.subscribe());
  const audio = createAudio(getTransport);
  $effect(() => audio.subscribe());
  const network = createNetwork(getTransport);
  $effect(() => network.subscribe());
  const battery = createBattery(getTransport);
  $effect(() => battery.subscribe());
  const clock = createClock();
  $effect(() => clock.subscribe());
  // ControlCenter only; subscribed up-front (its snippet renders on demand).
  const disk = createDisk(getTransport);
  $effect(() => disk.subscribe());

  let open = $state(false);
  let cpuHistory = $state<number[]>(Array(SAMPLES).fill(stats.cpu));

  // Upstream: useEffect(..., [stats]) appends the latest cpu sample.
  $effect(() => {
    const cpu = stats.cpu;
    untrack(() => {
      cpuHistory =
        cpu > 0 && cpuHistory.every((value) => value === 0)
          ? Array(SAMPLES).fill(cpu)
          : [...cpuHistory.slice(1 - SAMPLES), cpu];
    });
  });

  const lowBattery = $derived(battery.hasBattery && battery.percent <= 15 && !battery.charging);

  // CpuSparkline (upstream inner component), as deriveds over cpuHistory.
  const sparkStep = $derived(GRAPH_WIDTH / Math.max(1, cpuHistory.length - 1));
  const sparkPoints = $derived(
    cpuHistory.map(
      (cpu, index) =>
        `${(index * sparkStep).toFixed(1)} ${(GRAPH_HEIGHT - 1 - (Math.min(100, Math.max(0, cpu)) / 100) * (GRAPH_HEIGHT - 2)).toFixed(1)}`,
    ),
  );
  const sparkLine = $derived(`M${sparkPoints.join("L")}`);
  const sparkColor = $derived(cpuHistory[cpuHistory.length - 1] >= 85 ? colors.warning : colors.accent);

</script>
<Surface
  id="float-bar"
  x={0}
  y={0}
  screen="all"
  width="100%"
  height={height}
  level="above-menu"
  showInFullscreen={false}
  radius={0}
  background="clear"
  clickThrough="auto"
  rememberPosition={false}
>
  <Stack height={height} align="stretch">
    <Row height={height} align="center" gap={6} paddingX={8}>
      <Row
        height={24}
        align="center"
        gap={9}
        paddingX={10}
        radius={7}
        background={colors.bar}
        borderColor={colors.lines}
        borderWidth={1}
      >
        <Icon name="apple.logo" size={12} color={colors.text} />
        <Text size={12} weight="semibold" color={colors.text} maxWidth={160}>
          {frontApp.name || "Desktop"}
        </Text>
      </Row>
      {#if wm.workspaces.length > 0}
        <Row
          height={24}
          align="center"
          gap={2}
          paddingX={3}
          radius={7}
          background={colors.bar}
          borderColor={colors.lines}
          borderWidth={1}
          onScroll={(deltaY: number) => wm.cycleWorkspace(deltaY)}
        >
          {#each wm.workspaces as ws (ws.name)}
            <Stack
              width={ws.focused ? 28 : 22}
              height={18}
              radius={5}
              background={ws.focused ? colors.accent : "clear"}
              hover={{ background: ws.focused ? colors.accent : colors.hover }}
              spring="snappy"
              onClick={() => wm.focusWorkspace(ws.name)}
            >
              <Text
                size={11.5}
                weight="semibold"
                color={ws.focused ? colors.badgeText : ws.urgent ? colors.warning : colors.text}
                tabular
              >
                {ws.label}
              </Text>
            </Stack>
          {/each}
        </Row>
      {/if}
      <Spacer />
      <Row
        height={24}
        align="center"
        gap={9}
        paddingX={10}
        radius={7}
        background={colors.bar}
        borderColor={colors.lines}
        borderWidth={1}
      >
        <Stack width={GRAPH_WIDTH} height={GRAPH_HEIGHT}>
          <Path
            position="absolute"
            d={`${sparkLine}V${GRAPH_HEIGHT}H0Z`}
            width={GRAPH_WIDTH}
            height={GRAPH_HEIGHT}
            fill={`${sparkColor}2b`}
          />
          <Path
            position="absolute"
            d={sparkLine}
            width={GRAPH_WIDTH}
            height={GRAPH_HEIGHT}
            stroke={sparkColor}
            strokeWidth={1.25}
            lineJoin="round"
          />
        </Stack>
        <Text size={11.5} weight="semibold" color={stats.cpu >= 85 ? colors.warning : colors.accent} tabular>
          {`${Math.round(stats.cpu)}%`}
        </Text>
        <Text size={11.5} weight="semibold" color={colors.memory} tabular>
          {`${stats.memoryUsedGB.toFixed(1)}G`}
        </Text>
      </Row>
      <Row
        height={24}
        align="center"
        gap={9}
        paddingX={10}
        radius={7}
        background={open ? colors.selected : colors.bar}
        borderColor={open ? colors.accent : colors.lines}
        borderWidth={1}
        hover={{ background: colors.selected }}
        onClick={() => (open = !open)}
      >
        <Icon
          name={network.connected ? "wifi" : "wifi.slash"}
          size={12}
          weight="semibold"
          color={network.connected ? colors.text : colors.warning}
        />
        <Icon
          name={speakerIcon(audio.volume, audio.muted)}
          size={12}
          weight="semibold"
          color={colors.text}
        />
        {#if battery.hasBattery}
          <Row align="center" gap={4}>
            <Icon
              name={batteryIcon(battery.percent, battery.charging)}
              width={19}
              size={12}
              weight="semibold"
              color={lowBattery ? colors.warning : colors.memory}
            />
            <Text size={11.5} weight="semibold" color={lowBattery ? colors.warning : colors.text} tabular>
              {`${battery.percent}%`}
            </Text>
          </Row>
        {/if}
        <Text size={11.5} weight="medium" color={colors.mutedText}>
          {shortDate(clock.now)}
        </Text>
        <Text size={11.5} weight="semibold" color={colors.text} tabular>
          {shortTime(clock.now)}
        </Text>
        <Icon name="switch.2" size={11.5} weight="semibold" color={colors.accent} />
      </Row>
    </Row>
  </Stack>
</Surface>
{#if open}
  <ControlCenter
    at="top-right"
    marginY={6}
    colors={colors}
    {transport}
    onClose={() => (open = false)}
  />
{/if}
