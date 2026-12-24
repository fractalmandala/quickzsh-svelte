<!--
  Taskbar.svelte — faithful port of quickzsh-main/runtime/parts/Taskbar.tsx
  (349 lines): the bottom taskbar (Start button, app buttons with running
  markers, untrusted affordance, system tray, Mission Control strip) and
  its four popups — WindowList, AppMenu, StartMenu (from
  ./TaskbarPopups.svelte, by their upstream names) and ControlCenter
  (./ControlCenter.svelte, THE ControlCenter port).

  Hook/prop mapping from the original (reconciler hooks -> Task C/N runes
  factories; each factory's `subscribe()` is the `$effect` cleanup):
    useTaskbarApps()        -> createTaskbarApps(transport) (Task N), via a
                               seam: an optional `taskbarApps` prop overrides
                               it and the created instance is only subscribed
                               when no override is given (the FloatBar
                               windowManager-seam pattern; a supplied object
                               is the plain {trusted, apps, togglePin} shape)
    useAppearance()         -> createAppearance(transport) (`accentColor`)
    useScreen()             -> createScreen(transport) (`displays`, `width`)
    useReservedBottom(h)    -> createReservedBottom(transport, height)
                               (Task N; `keepWindowsClear` gates the surface's
                               `reserveSpace` exactly as upstream, and
                               `setHeight(height)` re-applies when the `height`
                               prop changes, as upstream's dep on it did).
                               The FloatBar seam: an optional `windowManager`
                               prop ({connected, setSpace} suffices) replaces
                               the created reserved-bottom instance's manager —
                               it receives the same setSpace(0, height) on
                               mount / setSpace(0, 0) on cleanup, and gates
                               `keepWindowsClear` on its own `connected`
                               (HomeBar pattern)
    useAudio/useBattery/useNetwork/useClock (Tray)
                            -> createAudio/createBattery/createNetwork/
                               createClock (clock is a local interval)
    controlWindow/requestWindowAccess (globals upstream)
                            -> createWindowActions(transport) (Task N)
    useState(popup)         -> $state(popup)
    useRef(hoverTimer)      -> plain `let` (mutated without rendering, as
                               upstream's ref)
  `transport` is a prop (the runner hands it to the entry component; themes
  forward it) and is forwarded to the popups and ControlCenter. Without
  one, a no-op transport is used so every hook sits on its defaults.

  `colors` prop is `Partial<BarColors>` merged over TASKBAR_COLORS from
  ./colors.ts, exactly as upstream (`{...TASKBAR_COLORS, ...customColors}`);
  the merged value is provided to the popups through the TaskbarColors
  context (setContext under TASKBAR_CONTEXT, a getter over the $derived —
  TaskbarPopups.svelte header), whose default is TASKBAR_COLORS itself.

  Inner components (AppButton, Tray) are {#snippet}s over the merged
  colours (ControlCenter pattern); AppButton's `running`/`active`/
  `windowCount`/`tucked`/`markerWidth`/`iconSize` derivations and Tray's
  `lowBattery` are {@const}s / $deriveds over the same expressions.

  Deviations: none behavioural. Upstream passed `requestWindowAccess`
  bare as the untrusted row's onClick; this port wraps it in an arrow over
  the bound actions (identical send). `key`s are not emitted (not part of
  the primitives' prop types here; `{#each}` keys cover reconciliation).
-->
<script module lang="ts">
  // Module-scope alias: svelte-check merges module+instance scopes, and
  // the instance script imports TaskbarApp for its own use.
  import type { TaskbarApp as ModTaskbarApp } from "./taskbar-apps.ts";

  /** The slice of Task N's createTaskbarApps Taskbar reads. Seam default:
   *  `createTaskbarApps(transport)`; a supplied prop replaces it (and the
   *  created instance is not subscribed), the FloatBar pattern. */
  export interface TaskbarAppsLike {
    trusted: boolean;
    apps: ModTaskbarApp[];
    togglePin(app: ModTaskbarApp): void;
  }

  /** The slice of the window manager the reserved-bottom seam drives:
   *  `connected` gates `reserveSpace`; `setSpace(0, h)` / `setSpace(0, 0)`
   *  are the set/clear. Task N's full `WindowManager` satisfies this. */
  export interface WindowManagerLike {
    connected: boolean;
    setSpace(top: number, bottom: number): void;
  }
</script>

<script lang="ts">
  import { setContext, untrack } from "svelte";
  import Box from "../primitives/Box.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Image from "../primitives/Image.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createAppearance } from "../hooks/appearance.svelte.ts";
  import { createAudio } from "../hooks/audio.svelte.ts";
  import { createBattery } from "../hooks/battery.svelte.ts";
  import { createClock } from "../hooks/clock.svelte.ts";
  import { createNetwork } from "../hooks/network.svelte.ts";
  import { createReservedBottom } from "../hooks/reservedBottom.svelte.ts";
  import { createScreen } from "../hooks/screen.svelte.ts";
  import { createTaskbarApps } from "../hooks/taskbarApps.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import { createWindowActions } from "../windows.ts";
  import type { WindowSnapshot } from "../protocol.ts";
  import ControlCenter from "./ControlCenter.svelte";
  import { TASKBAR_COLORS, type BarColors } from "./colors.ts";
  import { batteryIcon, shortDate, shortTime, speakerIcon } from "./system.ts";
  import { openPath, type TaskbarApp } from "./taskbar-apps.ts";
  import { AppMenu, StartMenu, WindowList, TASKBAR_CONTEXT } from "./TaskbarPopups.svelte";
  import "./Taskbar.css";

  const EDGE = 6;
  const START_WIDTH = 44;
  const MAX_BUTTON_WIDTH = 46;
  const TRAY_WIDTH = 330;
  const HOVER_OPEN_MS = 350;
  const HOVER_CLOSE_MS = 250;

  type Popup =
    | { kind: "start" }
    | { kind: "tray" }
    | { kind: "windows"; path: string }
    | { kind: "menu"; path: string; windowId?: number };

  function currentWindow(windows: WindowSnapshot[]): WindowSnapshot | undefined {
    const open = windows.filter((window) => !window.minimized);
    return open.find((window) => window.focused) ?? open[0] ?? windows[0];
  }

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };

  let {
    height = 44,
    hideDock = false,
    colors: customColors = undefined,
    transport: transportProp = undefined,
    taskbarApps: taskbarAppsProp = undefined,
    windowManager: windowManagerProp = undefined,
  }: {
    height?: number;
    hideDock?: boolean;
    colors?: Partial<BarColors>;
    transport?: SystemTransport;
    taskbarApps?: TaskbarAppsLike;
    windowManager?: WindowManagerLike;
  } = $props();

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect. `transport` ($derived) is only for template forwarding.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;
  const transport = $derived<SystemTransport>(getTransport());
  const colors = $derived<BarColors>({ ...TASKBAR_COLORS, ...customColors });
  // TaskbarColors context for the popups (getter over the merged colours;
  // TaskbarPopups falls back to TASKBAR_COLORS without a provider).
  setContext(TASKBAR_CONTEXT, () => colors);

  const actions = createWindowActions(getTransport);

  const createdApps = createTaskbarApps(getTransport);
  $effect(() => {
    if (taskbarAppsProp) return;
    return createdApps.subscribe();
  });
  const taskbarApps = $derived<TaskbarAppsLike>(taskbarAppsProp ?? createdApps);

  const appearance = createAppearance(getTransport);
  $effect(() => appearance.subscribe());
  const accentColor = $derived(appearance.accentColor);

  const screen = createScreen(getTransport);
  $effect(() => screen.subscribe());

  // Initial height only (creation-time seed, upstream useReservedBottom's first effect run); the setHeight $effect below tracks later height changes reactively.
  const reserved = createReservedBottom(getTransport, untrack(() => height));
  $effect(() => {
    if (windowManagerProp) return;
    return reserved.subscribe();
  });
  // Upstream useReservedBottom(height) re-ran when height changed.
  $effect(() => {
    if (!windowManagerProp) reserved.setHeight(height);
  });
  // FloatBar seam: a supplied window manager receives the same
  // setSpace(0, height) on mount and setSpace(0, 0) on cleanup.
  $effect(() => {
    if (!windowManagerProp) return;
    windowManagerProp.setSpace(0, height);
    return () => windowManagerProp.setSpace(0, 0);
  });
  const keepWindowsClear = $derived(
    windowManagerProp ? !windowManagerProp.connected : reserved.keepWindowsClear,
  );

  const audio = createAudio(getTransport);
  $effect(() => audio.subscribe());
  const battery = createBattery(getTransport);
  $effect(() => battery.subscribe());
  const network = createNetwork(getTransport);
  $effect(() => network.subscribe());
  const clock = createClock();
  $effect(() => clock.subscribe());

  let popup = $state<Popup | null>(null);
  let hoverTimer: ReturnType<typeof setTimeout> | undefined = undefined;
  $effect(() => {
    return () => clearTimeout(hoverTimer);
  });

  const apps = $derived(taskbarApps.apps);
  const trusted = $derived(taskbarApps.trusted);
  const screenWidth = $derived(
    screen.displays.find(({ x, y }) => x === 0 && y === 0)?.width ?? screen.width,
  );
  const appsLeft = EDGE + START_WIDTH;
  const buttonWidth = $derived(
    Math.min(MAX_BUTTON_WIDTH, Math.floor((screenWidth - appsLeft - TRAY_WIDTH) / apps.length)),
  );

  const popupState = $derived.by(() => {
    const path = popup?.kind === "windows" || popup?.kind === "menu" ? popup.path : undefined;
    const index = apps.findIndex((app) => app.path === path);
    return {
      app: apps[index],
      center: appsLeft + (index + 0.5) * buttonWidth,
    };
  });
  const popupApp = $derived(popupState.app);
  const popupCenter = $derived(popupState.center);
  const menuWindow = $derived.by(() => {
    const p = popup;
    if (p?.kind !== "menu" || !popupApp) return undefined;
    return (
      popupApp.running?.windows.find(({ id }) => id === p.windowId) ??
      currentWindow(popupApp.running?.windows ?? [])
    );
  });

  const show = (next: Popup | null) => {
    clearTimeout(hoverTimer);
    popup = next;
  };
  const closeSoon = () => {
    clearTimeout(hoverTimer);
    if (popup === null || popup.kind === "windows") {
      hoverTimer = setTimeout(() => (popup = null), HOVER_CLOSE_MS);
    }
  };
  const hoverApp = (app: TaskbarApp) => {
    clearTimeout(hoverTimer);
    const next: Popup = { kind: "windows", path: app.path };
    if (popup === null) {
      hoverTimer = setTimeout(() => (popup = next), HOVER_OPEN_MS);
    } else if (popup.kind === "windows") {
      popup = next;
    }
  };
  const clickApp = (app: TaskbarApp) => {
    const windows = app.running?.windows ?? [];
    const target = currentWindow(windows);
    if (!target) {
      openPath(app.path);
      show(null);
    } else if (!app.running!.active || target.minimized) {
      actions.controlWindow(target.id, "focus");
      show(null);
    } else if (windows.length === 1) {
      actions.controlWindow(target.id, "minimize");
      show(null);
    } else {
      show({ kind: "windows", path: app.path });
    }
  };
</script>

{#snippet appButton(app: TaskbarApp, width: number, highlighted: boolean)}
  {@const running = app.running}
  {@const active = running?.active ?? false}
  {@const windowCount = running?.windows.length ?? 0}
  {@const tucked = running && (running.hidden || (windowCount > 0 && running.windows.every((w) => w.minimized)))}
  {@const markerWidth = active ? 18 : windowCount > 1 ? 10 : 5}
  {@const iconSize = Math.min(28, width - 6)}
  <Stack
    {width}
    {height}
    onClick={() => clickApp(app)}
    onRightClick={() => show({ kind: "menu", path: app.path })}
    onHoverStart={() => hoverApp(app)}
    onHoverEnd={closeSoon}
  >
    <Stack
      width={width - 4}
      height={height - 8}
      radius={8}
      background={active || highlighted ? colors.selected : "clear"}
      hover={{ background: active || highlighted ? colors.selected : colors.hover }}
      press={{ scale: 0.94 }}
    >
      <Image src={app.path} width={iconSize} height={iconSize} opacity={tucked ? 0.5 : 1} />
    </Stack>
    {#if running}
      <Box
        position="absolute"
        x={(width - markerWidth) / 2}
        y={height - 4}
        width={markerWidth}
        height={3}
        radius={1.5}
        background={active ? accentColor : "#ffffff80"}
        spring="snappy"
      />
    {/if}
  </Stack>
{/snippet}

{#snippet tray(open: boolean)}
  {@const lowBattery = battery.percent <= 15 && !battery.charging}
  <Row
    height={height - 8}
    align="center"
    gap={11}
    paddingX={10}
    radius={8}
    background={open ? colors.selected : "clear"}
    hover={{ background: open ? colors.selected : colors.hover }}
    onClick={() => show(popup?.kind === "tray" ? null : { kind: "tray" })}
  >
    <Icon name={network.connected ? "wifi" : "wifi.slash"} size={13} color={network.connected ? colors.text : colors.warning} />
    <Icon name={speakerIcon(audio.volume, audio.muted)} size={13} color={colors.text} />
    {#if battery.hasBattery}
      <Row align="center" gap={5}>
        <Icon
          name={batteryIcon(battery.percent, battery.charging)}
          width={22}
          size={13}
          color={lowBattery ? colors.warning : battery.charging ? accentColor : colors.text}
        />
        <Text size={12} color={lowBattery ? colors.warning : colors.text} tabular>
          {`${battery.percent}%`}
        </Text>
      </Row>
    {/if}
    <Column align="end" gap={1}>
      <Text size={12} weight="semibold" color={colors.text} tabular>
        {shortTime(clock.now)}
      </Text>
      <Text size={11} color={colors.mutedText} tabular>
        {shortDate(clock.now)}
      </Text>
    </Column>
  </Row>
{/snippet}

<Surface
  id="taskbar"
  anchor="bottom-left"
  screen="primary"
  marginX={0}
  marginY={0}
  width="100%"
  {height}
  radius={0}
  level={hideDock ? "status" : "floating"}
  background={colors.bar}
  rememberPosition={false}
  replacesDock={hideDock}
  reserveSpace={keepWindowsClear}
>
  <Stack {height} align="stretch" justify="start">
    <Box height={1} background={colors.lines} />
    <Row {height} align="center" paddingLeft={EDGE}>
      <Stack
        width={START_WIDTH - 4}
        height={height - 8}
        radius={8}
        background={popup?.kind === "start" ? colors.selected : "clear"}
        hover={{ background: colors.selected }}
        onClick={() => show(popup?.kind === "start" ? null : { kind: "start" })}
      >
        <Icon name="square.grid.2x2.fill" size={17} color={colors.text} />
      </Stack>
      <Spacer width={4} flex={0} />
      {#each apps as app (app.path)}
        {@render appButton(app, buttonWidth, popupApp === app)}
      {/each}
      <Spacer />
      {#if !trusted}
        <Row
          height={28}
          align="center"
          gap={6}
          paddingX={10}
          radius={8}
          background={colors.selected}
          onClick={() => actions.requestWindowAccess()}
        >
          <Icon name="macwindow.badge.plus" size={12} color={accentColor} />
          <Text size={12} weight="medium" color={colors.text}>
            Allow window control
          </Text>
        </Row>
      {/if}
      {@render tray(popup?.kind === "tray")}
      <Stack
        width={14}
        {height}
        hover={{ background: colors.hover }}
        onClick={() => openPath("-a", "Mission Control", "--args", "1")}
      >
        <Box width={1} height={18} background="#ffffff40" />
      </Stack>
    </Row>
  </Stack>
</Surface>

{#if popup?.kind === "windows" && popupApp}
  <WindowList
    app={popupApp}
    center={popupCenter}
    screenWidth={screenWidth}
    marginY={height + 6}
    accent={accentColor}
    onHoverStart={() => clearTimeout(hoverTimer)}
    onHoverEnd={closeSoon}
    onMenu={(windowId: number) => show({ kind: "menu", path: popupApp!.path, windowId })}
    onClose={() => show(null)}
    {transport}
  />
{/if}
{#if popup?.kind === "menu" && popupApp}
  <AppMenu
    app={popupApp}
    window={menuWindow}
    center={popupCenter}
    screenWidth={screenWidth}
    marginY={height + 6}
    hasSecondDisplay={screen.displays.length > 1}
    onTogglePin={() => taskbarApps.togglePin(popupApp!)}
    onClose={() => show(null)}
    {transport}
  />
{/if}
{#if popup?.kind === "start"}
  <StartMenu marginY={height + 6} onClose={() => show(null)} {transport} />
{/if}
{#if popup?.kind === "tray"}
  <ControlCenter
    at="bottom-right"
    screen="primary"
    marginY={height + 6}
    colors={{ ...colors, accent: accentColor, badge: accentColor, badgeText: "#ffffff" }}
    {transport}
    onClose={() => show(null)}
  />
{/if}
