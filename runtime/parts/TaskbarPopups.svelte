<!--
  TaskbarPopups.svelte — faithful port of quickzsh-main/runtime/parts/
  TaskbarPopups.tsx (376 lines): the TaskbarColors context, Panel,
  WindowList, AppMenu (incl. the two-row LAYOUTS picker) and StartMenu.

  One `.svelte` file = one component, so this file is one dispatching
  component (`kind` prop: "windows" | "menu" | "start" — the NotchIsland
  pattern). WindowList / AppMenu / StartMenu are exported from the module
  script as wrappers that delegate to this component with `kind` preset
  (the FloatPreview/NotchTab module-export pattern; props forwarded
  through getters so reactivity is preserved). Taskbar.svelte imports the
  wrappers by their upstream names, exactly as upstream Taskbar.tsx did.

  Context mapping: upstream `createContext<BarColors>(TASKBAR_COLORS)` +
  `useContext(TaskbarColors)` -> Svelte `setContext`/`getContext` under
  TASKBAR_CONTEXT. Taskbar provides a getter for its merged `$derived`
  colours; absent a provider (standalone use) the getter is missing and
  every read falls back to TASKBAR_COLORS — upstream's default value.

  Action mapping (upstream's global sends -> Task N's transport API):
    controlWindow(id, a)  -> createWindowActions(transport).controlWindow
    placeWindow(id, f)    -> createWindowActions(transport).placeWindow
    controlApp(pid, a)    -> createWindowActions(transport).controlApp
  `transport` is a prop (the FloatBar pattern — the runner hands it to the
  entry component and themes forward it); without one a no-op transport is
  used. `openPath`/`openSettings` come from ./taskbar-apps.ts / ./system.ts
  (Task N ports).

  Deviations (mechanical only, documented here and in the task report):
  - StartMenu's sleep/logout/restart/shutdown shell-outs go through a
    guarded `globalThis.Bun?.spawn` (the ./system.ts pattern) instead of
    upstream's bare `Bun.spawn`, so importing outside Bun cannot throw.
  - The StartMenu launcher falls back to Apps.app when neither Apps.app
    nor Launchpad.app exists; upstream's non-null assertion crashed there.
  - `process.env.HOME` falls back to "" instead of upstream's `!`.
  - Inner components (Panel/MenuRow/Divider/WindowButton/LayoutPicker)
    are {#snippet}s over the same context colours (ControlCenter pattern).
-->
<script module lang="ts">
  import hostRenderer from "../host/index.ts";
  // The compiler forbids the literal `svelte/internal/client` specifier in
  // authored code, but its own generated imports use exactly that module.
  // This relative path resolves to the same pinned file (node_modules/
  // svelte@5.63.0), so there is one runtime instance.
  // @ts-expect-error -- internal client build ships no .d.ts for this deep path; the relative import above is deliberate (FloatBar pattern).
  import * as client from "../../node_modules/svelte/src/internal/client/index.js";
  import SelfComp from "./TaskbarPopups.svelte";
  // Module-scope aliases: svelte-check merges module+instance scopes, and
  // the instance script imports the same names for its own use.
  import type { WindowSnapshot as ModWindowSnapshot } from "../protocol.ts";
  import type { SystemTransport as ModSystemTransport } from "../hooks/transport.ts";
  import type { TaskbarApp as ModTaskbarApp } from "./taskbar-apps.ts";

  /** Svelte context key for TaskbarColors (getter-valued; see header). */
  export const TASKBAR_CONTEXT = "quickzsh-svelte.taskbarColors";

  export interface WindowListProps {
    app: ModTaskbarApp;
    center: number;
    screenWidth: number;
    marginY: number;
    accent: string;
    onHoverStart: () => void;
    onHoverEnd: () => void;
    onMenu: (windowId: number) => void;
    onClose: () => void;
    transport?: ModSystemTransport;
  }

  export interface AppMenuProps {
    app: ModTaskbarApp;
    window?: ModWindowSnapshot;
    center: number;
    screenWidth: number;
    marginY: number;
    hasSecondDisplay: boolean;
    onTogglePin: () => void;
    onClose: () => void;
    transport?: ModSystemTransport;
  }

  export interface StartMenuProps {
    marginY: number;
    onClose: () => void;
    transport?: ModSystemTransport;
  }

  /**
   * Component wrappers (FloatPreview pattern): each renders this file's
   * default component with `kind` preset. Props are forwarded through
   * getters so the wrapped component sees the same reactive prop object
   * the compiler built.
   */
  function wrapKind(kind: string) {
    return (anchor: any, props: any) => {
      const p: Record<string, any> = {};
      for (const k of Object.keys(props ?? {})) {
        Object.defineProperty(p, k, { enumerable: true, configurable: true, get: () => props[k] });
      }
      p.kind = kind;
      const previousRenderer = client.push_renderer(hostRenderer);
      client.push(props ?? {}, true);
      SelfComp(anchor, p);
      client.pop();
      client.pop_renderer(previousRenderer);
    };
  }

  export const WindowList: any = wrapKind("windows");
  export const AppMenu: any = wrapKind("menu");
  export const StartMenu: any = wrapKind("start");
</script>

<script lang="ts">
  import { existsSync } from "node:fs";
  import { getContext } from "svelte";
  import Box from "../primitives/Box.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Image from "../primitives/Image.svelte";
  import Row from "../primitives/Row.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createWindowActions } from "../windows.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import type { WindowFrame as ProtoWindowFrame, WindowSnapshot } from "../protocol.ts";
  import { TASKBAR_COLORS, type BarColors } from "./colors.ts";
  import { openSettings } from "./system.ts";
  import { openPath, type TaskbarApp } from "./taskbar-apps.ts";
  import "./TaskbarPopups.css";

  type Kind = "windows" | "menu" | "start";
  type WindowFrame = ProtoWindowFrame;

  const LIST_WIDTH = 300;
  const MENU_WIDTH = 232;
  const MAX_LISTED_WINDOWS = 14;
  const FILL: WindowFrame = [0, 0, 1, 1];

  const LAYOUTS: { icon: string; frame: WindowFrame }[] = [
    { icon: "rectangle.fill", frame: FILL },
    { icon: "rectangle.lefthalf.filled", frame: [0, 0, 0.5, 1] },
    { icon: "rectangle.righthalf.filled", frame: [0.5, 0, 0.5, 1] },
    { icon: "rectangle.center.inset.filled", frame: [0.15, 0.08, 0.7, 0.84] },
    { icon: "rectangle.inset.topleft.filled", frame: [0, 0, 0.5, 0.5] },
    { icon: "rectangle.inset.topright.filled", frame: [0.5, 0, 0.5, 0.5] },
    { icon: "rectangle.inset.bottomleft.filled", frame: [0, 0.5, 0.5, 0.5] },
    { icon: "rectangle.inset.bottomright.filled", frame: [0.5, 0.5, 0.5, 0.5] },
  ];

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };

  // Guarded spawn, ./system.ts pattern (upstream: bare Bun.spawn).
  function spawn(args: string[]): void {
    (globalThis as any).Bun?.spawn(args);
  }
  function sendLoginWindowEvent(code: string) {
    spawn(["osascript", "-e", `tell application "loginwindow" to «event ${code}»`]);
  }

  function centeredLeft(center: number, width: number, screenWidth: number): number {
    return Math.round(Math.max(8, Math.min(screenWidth - width - 8, center - width / 2)));
  }

  let {
    kind = "windows",
    app = undefined,
    window: menuWindow = undefined,
    center = 0,
    screenWidth = 0,
    marginY = 0,
    accent = "",
    hasSecondDisplay = false,
    onTogglePin = () => {},
    onHoverStart = () => {},
    onHoverEnd = () => {},
    onMenu = (_windowId: number) => {},
    onClose = undefined,
    transport: transportProp = undefined,
  }: {
    kind?: Kind;
    app?: TaskbarApp;
    window?: WindowSnapshot;
    center?: number;
    screenWidth?: number;
    marginY?: number;
    accent?: string;
    hasSecondDisplay?: boolean;
    onTogglePin?: () => void;
    onHoverStart?: () => void;
    onHoverEnd?: () => void;
    onMenu?: (windowId: number) => void;
    onClose?: () => void;
    transport?: SystemTransport;
  } = $props();

  // TaskbarColors context: a getter if Taskbar provided one, else the
  // upstream default (TASKBAR_COLORS) — `createContext(TASKBAR_COLORS)`.
  const getColors = getContext<(() => BarColors) | undefined>(TASKBAR_CONTEXT);
  const colors = $derived<BarColors>(getColors ? getColors() : TASKBAR_COLORS);

  // Getter, not a captured transport: factories resolve it at subscribe()/call time, so a transport swap re-subscribes via each caller's $effect.
  const getTransport = () => transportProp ?? NOOP_TRANSPORT;
  const actions = createWindowActions(getTransport);

  // StartMenu (upstream render body).
  const launcher = $derived(
    ["/System/Applications/Apps.app", "/System/Applications/Launchpad.app"].find(existsSync) ??
      "/System/Applications/Apps.app",
  );
  const home = $derived(process.env.HOME ?? "");
  const choose = (action: () => void) => () => {
    action();
    onClose?.();
  };

  // AppMenu helpers (upstream render body).
  const windows = $derived(app?.running?.windows ?? []);
  const forEachWindow = (action: "minimize" | "close") =>
    choose(() => {
      for (const { id } of windows) actions.controlWindow(id, action);
    });
</script>

{#snippet panel(id: string, x: number, width: number, panelOnClose: (() => void) | undefined, children: any)}
  <Surface
    {id}
    anchor="bottom-left"
    screen="primary"
    {x}
    {marginY}
    {width}
    level="status"
    radius={12}
    background={colors.menus}
    borderColor={colors.lines}
    borderWidth={1}
    shadow
    rememberPosition={false}
    enter="fade"
    onClickOutside={panelOnClose}
  >
    {@render children()}
  </Surface>
{/snippet}

{#snippet menuRow(icon: string, label: string, color: string | undefined, onClick: () => void)}
  <Row height={30} align="center" gap={10} paddingX={9} radius={7} hover={{ background: colors.hover }} {onClick}>
    <Icon name={icon} width={18} size={13} color={color ?? colors.text} />
    <Text size={12.5} color={color ?? colors.text} maxWidth={170}>
      {label}
    </Text>
  </Row>
{/snippet}

{#snippet divider()}
  <Box height={1} background={colors.lines} />
{/snippet}

{#snippet windowButton(icon: string, onClick: () => void)}
  <Stack width={26} height={26} radius={6} hover={{ background: colors.selected }} {onClick}>
    <Icon name={icon} size={10.5} weight="semibold" color={colors.mutedText} />
  </Stack>
{/snippet}

{#snippet layoutPicker(onPick: (frame: WindowFrame) => void)}
  {@const rows = [LAYOUTS.slice(0, 4), LAYOUTS.slice(4)]}
  <Column gap={4} align="stretch">
    {#each rows as layouts, index (index)}
      <Row gap={4}>
        {#each layouts as layout (layout.icon)}
          <Stack
            width={52}
            height={36}
            radius={7}
            background={colors.hover}
            hover={{ background: colors.selected }}
            onClick={() => onPick(layout.frame)}
          >
            <Icon name={layout.icon} size={18} color={colors.text} />
          </Stack>
        {/each}
      </Row>
    {/each}
  </Column>
{/snippet}

{#if kind === "windows" && app}
  {@const winList = app.running?.windows ?? []}
  {@const listWidth = winList.length > 0 ? LIST_WIDTH : Math.min(LIST_WIDTH, app.name.length * 8 + 30)}
  {@render panel("taskbar-windows", centeredLeft(center, listWidth, screenWidth), listWidth, undefined, windowListBody)}
{/if}

{#snippet windowListBody()}
  {@const winList = app!.running?.windows ?? []}
  {@const running = app!.running}
  <Column padding={6} gap={2} align="stretch" onHoverStart={onHoverStart} onHoverEnd={onHoverEnd}>
    <Row height={22} align="center" justify={winList.length > 0 ? "start" : "center"} paddingX={8}>
      <Text size={12} weight="semibold" color={winList.length > 0 ? colors.mutedText : colors.text} maxWidth={250}>
        {app!.name}
      </Text>
    </Row>
    {#each winList.slice(0, MAX_LISTED_WINDOWS) as win (String(win.id))}
      {@const focused = running!.active && win.focused}
      <Row
        height={34}
        align="center"
        gap={2}
        paddingLeft={8}
        paddingRight={4}
        radius={8}
        background={focused ? colors.hover : "clear"}
        hover={{ background: colors.selected }}
        onClick={() => {
          actions.controlWindow(win.id, "focus");
          onClose?.();
        }}
        onRightClick={() => onMenu(win.id)}
      >
        <Box width={3} height={14} radius={1.5} background={focused ? accent : "clear"} />
        <Row flex={1} paddingLeft={6}>
          <Text size={12.5} color={win.minimized ? colors.mutedText : colors.text} maxWidth={176}>
            {win.title || app!.name}
          </Text>
        </Row>
        {@render windowButton(
          win.minimized ? "arrow.up" : "minus",
          () => actions.controlWindow(win.id, win.minimized ? "focus" : "minimize"),
        )}
        {@render windowButton("square", () => actions.placeWindow(win.id, FILL))}
        {@render windowButton("xmark", () => actions.controlWindow(win.id, "close"))}
      </Row>
    {/each}
    {#if winList.length > MAX_LISTED_WINDOWS}
      <Row height={22} align="center" paddingX={8}>
        <Text size={11.5} color={colors.mutedText}>
          {`${winList.length - MAX_LISTED_WINDOWS} more`}
        </Text>
      </Row>
    {/if}
  </Column>
{/snippet}

{#if kind === "menu" && app}
  {@render panel("taskbar-menu", centeredLeft(center, MENU_WIDTH, screenWidth), MENU_WIDTH, onClose, appMenuBody)}
{/if}

{#snippet appMenuBody()}
  {@const running = app!.running}
  {@const winList = running?.windows ?? []}
  <Column padding={6} gap={3} align="stretch">
    <Row height={28} align="center" gap={8} paddingX={8}>
      <Image src={app!.path} width={18} height={18} />
      <Text size={12.5} weight="semibold" color={colors.text} maxWidth={176}>
        {menuWindow?.title || app!.name}
      </Text>
    </Row>
    {#if menuWindow}
      <Column gap={3} align="stretch">
        {@render layoutPicker((frame) => {
          actions.placeWindow(menuWindow!.id, frame);
          onClose?.();
        })}
        {@render menuRow(
          "arrow.up.left.and.arrow.down.right",
          menuWindow.fullscreen ? "Exit full screen" : "Full screen",
          undefined,
          choose(() => actions.controlWindow(menuWindow!.id, "fullscreen")),
        )}
        {#if hasSecondDisplay}
          {@render menuRow(
            "display.2",
            "Move to next display",
            undefined,
            choose(() => actions.controlWindow(menuWindow!.id, "next-display")),
          )}
        {/if}
        {@render menuRow("xmark", "Close window", undefined, choose(() => actions.controlWindow(menuWindow!.id, "close")))}
        {#if winList.length > 1}
          {@render menuRow("minus", "Minimize all windows", undefined, forEachWindow("minimize"))}
          {@render menuRow("xmark.square", "Close all windows", undefined, forEachWindow("close"))}
        {/if}
      </Column>
    {/if}
    {@render divider()}
    {#if !running}
      {@render menuRow("arrow.up.forward.app", "Open", undefined, choose(() => openPath(app!.path)))}
    {/if}
    {@render menuRow(
      app!.pinned ? "pin.slash" : "pin",
      app!.pinned ? "Unpin from taskbar" : "Pin to taskbar",
      undefined,
      choose(onTogglePin),
    )}
    {@render menuRow("folder", "Show in Finder", undefined, choose(() => openPath("-R", app!.path)))}
    {#if running}
      <Column gap={3} align="stretch">
        {@render menuRow(
          running.hidden ? "eye" : "eye.slash",
          running.hidden ? "Show" : "Hide",
          undefined,
          choose(() => actions.controlApp(running!.pid, running!.hidden ? "unhide" : "hide")),
        )}
        {@render divider()}
        {@render menuRow("power", "Quit", undefined, choose(() => actions.controlApp(running!.pid, "quit")))}
        {@render menuRow(
          "exclamationmark.octagon",
          "Force quit",
          colors.warning,
          choose(() => actions.controlApp(running!.pid, "force-quit")),
        )}
      </Column>
    {/if}
  </Column>
{/snippet}

{#if kind === "start"}
  {@render panel("taskbar-start", 6, MENU_WIDTH, onClose, startMenuBody)}
{/if}

{#snippet startMenuBody()}
  <Column padding={6} gap={3} align="stretch">
    {@render menuRow("square.grid.3x3.fill", "All apps", undefined, choose(() => openPath(launcher)))}
    {@render menuRow(
      "rectangle.3.group",
      "Mission Control",
      undefined,
      choose(() => openPath("-a", "Mission Control")),
    )}
    {@render menuRow("folder", "Home folder", undefined, choose(() => openPath(home)))}
    {@render menuRow("arrow.down.circle", "Downloads", undefined, choose(() => openPath(`${home}/Downloads`)))}
    {@render menuRow("trash", "Trash", undefined, choose(() => openPath(`${home}/.Trash`)))}
    {@render divider()}
    {@render menuRow("gearshape", "System Settings", undefined, choose(() => openSettings()))}
    {@render menuRow(
      "waveform.path.ecg",
      "Activity Monitor",
      undefined,
      choose(() => openPath("-a", "Activity Monitor")),
    )}
    {@render divider()}
    {@render menuRow("moon", "Sleep", undefined, choose(() => spawn(["pmset", "sleepnow"])))}
    {@render menuRow(
      "rectangle.portrait.and.arrow.right",
      "Log out…",
      undefined,
      choose(() => sendLoginWindowEvent("aevtlogo")),
    )}
    {@render menuRow("arrow.clockwise", "Restart…", undefined, choose(() => sendLoginWindowEvent("aevtrrst")))}
    {@render menuRow("power", "Shut down…", undefined, choose(() => sendLoginWindowEvent("aevtrsdn")))}
  </Column>
{/snippet}
