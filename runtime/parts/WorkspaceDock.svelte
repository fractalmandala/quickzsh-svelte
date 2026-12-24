<!--
  WorkspaceDock.svelte — faithful port of quickzsh-main/runtime/parts/
  WorkspaceDock.tsx (321 lines): the bottom workspace dock (workspace cards
  with per-window app icons, Arrange button + layout menu with shortcuts,
  clock column) plus its disconnected/mode notices.

  Hook/prop mapping from the original (reconciler hooks -> Task C/N runes
  factories; each factory's `subscribe()` is the `$effect` cleanup):
    useWindowManager()  -> createWindowManager(transport) (Task N), via the
                           FloatBar seam — an optional `windowManager` prop
                           overrides it (and the created instance is only
                           subscribed when no override is given). `wm.name`,
                           `wm.mode`, `wm.connected`, `wm.layout`,
                           `wm.shortcuts`, the workspaces and every action
                           the original destructures are read off the same
                           live object, via its getters.
    useWindows().apps   -> createWindows(transport)
    useScreen()         -> createScreen(transport) (`displays`/`width`)
    useClock().now      -> createClock() (local interval)
    useReservedBottom(DOCK_HEIGHT + MARGIN)
                        -> createReservedBottom(transport, DOCK_HEIGHT + MARGIN);
                           upstream ignores its return value here, so this
                           port only subscribes it (same heights/semantics)
    useState(arranging) -> $state(arranging)
    useEffect CONNECT_MS gave-up timer
                        -> $effect returning the cleanup (clearTimeout +
                           setGaveUp(false), exactly as upstream's cleanup)
    useState(gaveUp)    -> $state(gaveUp)
  The early `return null` (`!name || (!wm.connected && !gaveUp)`) becomes an
  {#if} around both surfaces, after every hook — hooks before the gate, as
  upstream ran them before its return.

  Inner components (WorkspaceCard, ArrangeRow, Notice) are {#snippet}s over
  the same merged `colors`, the ControlCenter.svelte pattern.
  `openPath` is imported from ./taskbar-apps.ts (Task N port). `colors` is
  `Partial<DockColors>` merged over DOCK_COLORS from ./colors.ts, exactly
  as upstream. `transport` is the FloatBar-pattern addition.

  Deviations: one behavioural, owner-ordered — the no-connector notice
  below (`displayName`). Otherwise none. Upstream passed `wm.cycleWorkspace` and
  `wm.leaveMode`/`wm.toggleFullscreen` bare as callbacks; this port wraps
  them in arrows reading the live `wm` (the runes factory's actions are
  `this`-free closures, so behaviour is identical, and a plain-object seam
  override keeps working the same way FloatBar's does). `key`s are not
  emitted (not part of the primitives' prop types here; `{#each}` keys
  cover reconciliation).
-->
<script lang="ts">
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Image from "../primitives/Image.svelte";
  import Row from "../primitives/Row.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createClock } from "../hooks/clock.svelte.ts";
  import { createReservedBottom } from "../hooks/reservedBottom.svelte.ts";
  import { createScreen } from "../hooks/screen.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import { createWindows } from "../hooks/windows.svelte.ts";
  import { createWindowManager, type WindowManager } from "../wm/windowManager.svelte.ts";
  import { getWindowManager, listWindowManagers, onWindowManagerRegistryChange } from "../wm/index.ts";
  import type { WindowLayout, Workspace } from "../wm/types.ts";
  import { DOCK_COLORS, type DockColors } from "./colors.ts";
  import { shortDate, shortTime } from "./system.ts";
  import { openPath } from "./taskbar-apps.ts";
  import "./WorkspaceDock.css";

  const CARD_WIDTH = 92;
  const BUTTON_WIDTH = 76;
  const CARD_HEIGHT = 54;
  const GAP = 6;
  const PADDING = 7;
  const MARGIN = 8;
  const DOCK_HEIGHT = CARD_HEIGHT + PADDING * 2;
  const MENU_WIDTH = 236;
  const MAX_ICONS = 3;
  const CONNECT_MS = 1500;

  const LAYOUTS: { layout: WindowLayout; icon: string; label: string }[] = [
    { layout: "columns", icon: "rectangle.split.2x1", label: "Side by side" },
    { layout: "rows", icon: "rectangle.split.1x2", label: "Top and bottom" },
    { layout: "tabbed", icon: "rectangle.topthird.inset.filled", label: "Tabs" },
  ];

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };

  let {
    hideDock = false,
    colors: customColors = undefined,
    transport: transportProp = undefined,
    windowManager: windowManagerProp = undefined,
  }: {
    hideDock?: boolean;
    colors?: Partial<DockColors>;
    transport?: SystemTransport;
    windowManager?: WindowManager;
  } = $props();

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;
  const colors = $derived<DockColors>({ ...DOCK_COLORS, ...customColors });

  const createdWm = createWindowManager(getTransport);
  $effect(() => {
    if (windowManagerProp) return;
    return createdWm.subscribe();
  });
  const wm = $derived<WindowManager>(windowManagerProp ?? createdWm);

  const windows = createWindows(getTransport);
  $effect(() => windows.subscribe());
  const screen = createScreen(getTransport);
  $effect(() => screen.subscribe());
  const clock = createClock();
  $effect(() => clock.subscribe());

  let arranging = $state(false);
  let gaveUp = $state(false);

  const reserved = createReservedBottom(getTransport, DOCK_HEIGHT + MARGIN);
  $effect(() => reserved.subscribe());

  $effect(() => {
    if (wm.connected) return;
    const timer = setTimeout(() => (gaveUp = true), CONNECT_MS);
    return () => {
      clearTimeout(timer);
      gaveUp = false;
    };
  });

  const name = $derived(wm.name);
  const mode = $derived(wm.mode);

  // No-connector fallback (owner-ordered deviation from the upstream gate):
  // when NO registered connector is available and no `windowManager` seam
  // override is given, `wm.name` stays null forever — the registry's
  // `getWindowManager()` (no id, no preferred id set) only returns an
  // *available* connector — so upstream's `!!name && (connected || gaveUp)`
  // would render nothing through the runner forever. Resolve the display
  // name from the registry instead, with no hardcoded connector name/id:
  // `listWindowManagers()` gives the registered connectors (seeded with
  // ring), and `getWindowManager(first.id)` — the explicit-id form —
  // returns that connector regardless of availability, so its `name` is
  // the preferred/registered connector's name ("Ring" today). Gated on
  // gaveUp via showDock below, so the notice still appears only after the
  // CONNECT_MS grace; when a connector IS available (or a seam override
  // supplies the name), displayName === name and the gate is upstream's,
  // unchanged. `registryVersion` re-derives this on register/unregister/
  // preferred changes (onWindowManagerRegistryChange), since the registry
  // list itself is plain (non-runes) module state.
  let registryVersion = $state(0);
  $effect(() =>
    onWindowManagerRegistryChange(() => {
      registryVersion++;
    }),
  );
  const displayName = $derived.by<string | null>(() => {
    void registryVersion;
    if (name) return name;
    if (windowManagerProp) return null;
    if (listWindowManagers().some((connector) => connector.isAvailable())) return null;
    const first = listWindowManagers()[0];
    return first ? (getWindowManager(first.id)?.name ?? null) : null;
  });
  const showDock = $derived(!!displayName && (wm.connected || gaveUp));

  const appPaths = $derived(new Map(windows.apps.map(({ pid, path }) => [pid, path])));
  const screenWidth = $derived(screen.displays.find(({ x, y }) => x === 0 && y === 0)?.width ?? screen.width);
  const cardsWidth = $derived(wm.workspaces.length * (CARD_WIDTH + GAP));
  const dockWidth = $derived(PADDING * 2 + cardsWidth + BUTTON_WIDTH * 2 + GAP);
  const arrangeCenter = $derived((screenWidth - dockWidth) / 2 + PADDING + cardsWidth + BUTTON_WIDTH / 2);

  const arrange = (action: () => void) => {
    action();
    arranging = false;
  };
</script>

{#snippet workspaceCard(workspace: Workspace)}
  {@const focused = workspace.focused}
  {@const urgent = workspace.urgent}
  {@const wsWindows = workspace.windows ?? []}
  {@const title = workspace.name.split(":")[1] ?? wsWindows[0]?.app ?? "Empty"}
  <Column
    width={CARD_WIDTH}
    height={CARD_HEIGHT}
    align="center"
    justify="center"
    gap={5}
    radius={10}
    background={focused ? colors.accent : "clear"}
    hover={{ background: focused ? colors.accent : colors.hover }}
    spring="snappy"
    onClick={() => wm.focusWorkspace(workspace.name)}
  >
    <Row height={24} align="center" gap={2}>
      {#if wsWindows.length === 0}
        <Icon name="rectangle.dashed" size={16} color={colors.mutedText} />
      {/if}
      {#each wsWindows.slice(0, MAX_ICONS) as win (win.id)}
        <Stack
          width={24}
          height={24}
          opacity={focused && !win.focused ? 0.6 : 1}
          hover={{ opacity: 1 }}
          onClick={() => wm.focusWindow(win.id)}
        >
          {#if appPaths.get(win.pid)}
            <Image src={appPaths.get(win.pid)!} width={24} height={24} />
          {:else}
            <Icon name="macwindow" size={16} color={colors.text} />
          {/if}
        </Stack>
      {/each}
      {#if wsWindows.length > MAX_ICONS}
        <Text size={10.5} weight="semibold" color={colors.text}>
          {`+${wsWindows.length - MAX_ICONS}`}
        </Text>
      {/if}
    </Row>
    <Text
      size={11.5}
      weight="medium"
      color={urgent ? colors.warning : focused ? colors.text : colors.mutedText}
      maxWidth={CARD_WIDTH - 10}
    >
      {`${workspace.label} ${title}`}
    </Text>
  </Column>
{/snippet}

{#snippet arrangeRow(icon: string, label: string, shortcut: string | undefined, selected: boolean, onClick: () => void)}
  <Row
    height={32}
    align="center"
    justify="between"
    paddingX={10}
    radius={7}
    background={selected ? colors.accent : "clear"}
    hover={{ background: selected ? colors.accent : colors.hover }}
    {onClick}
  >
    <Row align="center" gap={10}>
      <Icon name={icon} width={20} size={13} color={colors.text} />
      <Text size={12.5} color={colors.text}>
        {label}
      </Text>
    </Row>
    <Text size={12.5} color={selected ? colors.text : colors.mutedText}>
      {shortcut}
    </Text>
  </Row>
{/snippet}

{#snippet notice(message: string, button: string, onClick: () => void)}
  <Row height={DOCK_HEIGHT} align="center" gap={14} paddingLeft={18} paddingRight={14}>
    <Text size={13} weight="medium" color={colors.text}>
      {message}
    </Text>
    <Stack height={30} paddingX={14} radius={8} background={colors.accent} press={{ scale: 0.96 }} {onClick}>
      <Text size={12.5} weight="semibold" color={colors.text}>
        {button}
      </Text>
    </Stack>
  </Row>
{/snippet}

{#if showDock}
  <Surface
    id="workspace-dock"
    anchor="bottom"
    screen="primary"
    marginY={MARGIN}
    height={DOCK_HEIGHT}
    radius={16}
    level={hideDock ? "status" : "floating"}
    background={colors.bar}
    borderColor={colors.lines}
    borderWidth={1}
    shadow
    rememberPosition={false}
    replacesDock={hideDock}
  >
    {#if !wm.connected}
      {@render notice(`${displayName} isn't running`, `Open ${displayName}`, () => openPath("-a", displayName!))}
    {:else if mode}
      {@render notice(
        `${mode.charAt(0).toUpperCase()}${mode.slice(1)} mode is on`,
        "Done",
        () => wm.leaveMode(),
      )}
    {:else}
      <Row
        height={DOCK_HEIGHT}
        align="center"
        gap={GAP}
        paddingX={PADDING}
        onScroll={(deltaY: number) => wm.cycleWorkspace(deltaY)}
      >
        {#each wm.workspaces as workspace (workspace.name)}
          {@render workspaceCard(workspace)}
        {/each}
        <Column
          width={BUTTON_WIDTH}
          height={CARD_HEIGHT}
          align="center"
          justify="center"
          gap={6}
          radius={10}
          background={arranging ? colors.accent : colors.selected}
          press={{ scale: 0.96 }}
          onClick={() => (arranging = !arranging)}
        >
          <Icon name="rectangle.split.2x1" size={16} color={colors.text} />
          <Text size={11.5} weight="medium" color={colors.text}>
            Arrange
          </Text>
        </Column>
        <Column width={BUTTON_WIDTH} height={CARD_HEIGHT} align="center" justify="center" gap={4}>
          <Text size={14} weight="semibold" color={colors.text} tabular>
            {shortTime(clock.now)}
          </Text>
          <Text size={11} color={colors.mutedText}>
            {shortDate(clock.now)}
          </Text>
        </Column>
      </Row>
    {/if}
  </Surface>
  {#if arranging && wm.connected && !mode}
    <Surface
      id="workspace-dock-arrange"
      anchor="bottom-left"
      screen="primary"
      x={Math.round(arrangeCenter - MENU_WIDTH / 2)}
      marginY={DOCK_HEIGHT + MARGIN + 6}
      width={MENU_WIDTH}
      level="status"
      radius={12}
      background={colors.menus}
      borderColor={colors.lines}
      borderWidth={1}
      shadow
      rememberPosition={false}
      enter="fade"
      onClickOutside={() => (arranging = false)}
    >
      <Column width={MENU_WIDTH} padding={7} gap={2}>
        {#each LAYOUTS as { layout, icon, label } (layout)}
          {@render arrangeRow(icon, label, wm.shortcuts?.[layout], wm.layout === layout, () =>
            arrange(() => wm.setLayout(layout)),
          )}
        {/each}
        {#if wm.shortcuts?.fullscreen}
          {@render arrangeRow(
            "arrow.up.left.and.arrow.down.right",
            "Fill the screen",
            wm.shortcuts.fullscreen,
            false,
            () => arrange(() => wm.toggleFullscreen()),
          )}
        {/if}
      </Column>
    </Surface>
  {/if}
{/if}
