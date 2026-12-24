<!--
  Themes picker — faithful port of quickzsh-main
  runtime/components/Themes.tsx (260 lines).

  State: useState -> $state (activeId seeded from the state file,
  open, selected); derivations -> $derived (current theme/index);
  useEffect -> $effect for the three reconciler side effects that DID
  have host equivalents: setBaseCss/setThemeCss (the picker sheet now
  lives in Themes.css, registered on import; setThemeCss stays an
  $effect on the current theme), setMenuBar + hotkey sync (sent on the
  optional `transport` prop when the runner wires one).
  useControl/useHotkeys -> the registries in ../registries.ts (re-exported
  from ./index.ts; registerControl/registerHotkeys, cleanup unregisters,
  latest handler wins) — the runner routes inbound ctl/hotkey messages to
  dispatchControl/dispatchHotkey (Task K).

  The `transport` prop is forwarded to the mounted theme component
  (`<Current {transport} />`), so themes whose hooks need it (FloatBar's
  battery/screen/… via createX(transport)) receive the runner's transport.
  Themes that declare no props ignore the extra prop harmlessly (Svelte
  passes it to their $props() destructure/rest, or nowhere).

  widget-scope: upstream renders the active theme inside a
  widget-scope whose reconciler (a) sets the widget id context,
  (b) wraps surface-less content in a Pill frame, and (c) catches
  throws into a WidgetProblem card. (a) is setContext here; (c) is
  <svelte:boundary> below. (b) cannot be conditional without rendered-
  output introspection, so the Pill frame (id = theme id) ALWAYS wraps
  the theme component: for surface-less themes this is exactly
  upstream's tree; for themes that render their own <Surface>, the
  host converter (runtime/host/tree.ts, Fix 2) lifts that surface to
  its own descriptor (own id/spec) and prunes the Pill descriptor
  when stripping the nested surface left it empty (no children/text,
  recursively) — exactly one surface, no empty Pill duplicate. A
  nested surface with no id of its own inherits the pruned Pill's id.
  Pill frames wrapping real content, and surfaces empty for other
  reasons, are preserved unchanged.
-->
<script lang="ts">
  import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
  import { homedir } from "node:os";
  import { dirname, join } from "node:path";
  import { setContext, untrack } from "svelte";
  import type { Snippet } from "svelte";
  import { setThemeCss } from "../css.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import type { RuntimeMessage } from "../protocol.ts";
  import Box from "../primitives/Box.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Image from "../primitives/Image.svelte";
  import Row from "../primitives/Row.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import Kit from "./Kit.svelte";
  import {
    getMenuBar,
    installedProblems,
    installedThemes,
    registerControl,
    registerHotkeys,
    setMenuBar,
    type Theme,
  } from "./index.ts";
  import "./Themes.css";

  const PADDING = 20;
  const GAP = 16;
  const CARD_WIDTH = 216;
  const PREVIEW_HEIGHT = 122;
  const OUTLINE = 5;
  const STATE_DIR = join(homedir(), "Library", "Application Support", "quickzsh-svelte");
  const ACTIVE_FILE = join(STATE_DIR, "active-theme");

  /** The runner's transport, forwarded to the mounted theme (see header). */
  type Transport = SystemTransport;

  type Props = {
    initial?: string;
    hotkey?: string;
    stateFile?: string;
    /** Swift-bound sender for menuBar/hotkeys/log RuntimeMessages. */
    transport?: Transport;
    /** Direct overrides (tests / a future runner that pushes themes as props). */
    themes?: Theme[];
    problems?: { id: string; problem: string }[];
  };

  let { initial, hotkey, stateFile = ACTIVE_FILE, transport, themes: themesProp, problems: problemsProp }: Props = $props();

  const themes = $derived(themesProp ?? $installedThemes);
  const problems = $derived(problemsProp ?? $installedProblems);

  // Initial-only read, upstream useState(() => readFileSync(stateFile)…) (Themes.tsx:146): the active theme is seeded once at mount; later stateFile writes go through the sync effect, not re-seeding. untrack states that.
  let activeId = $state(untrack(() => existsSync(stateFile) ? readFileSync(stateFile, "utf8").trim() : ""));
  let open = $state(false);
  let selected = $state(0);

  const current = $derived(
    themes.find(({ id }) => id === activeId) ?? themes.find(({ id }) => id === initial) ?? themes[0],
  );
  const currentIndex = $derived(current ? themes.indexOf(current) : 0);

  // Widget-scope id context for Kit descendants (see header comment).
  const widgetScope = $state<{ id?: string }>({ id: undefined });
  setContext("quickzsh-svelte.widgetId", widgetScope);
  $effect(() => {
    widgetScope.id = current?.id;
  });

  // Upstream called setThemeCss(current?.css ?? "") on every render
  // (guarded inside css.ts); the base picker sheet is Themes.css now.
  $effect(() => {
    setThemeCss(current?.css ?? "");
  });

  // setMenuBar({ themes }) + sync to the host when a transport is wired.
  let lastSentMenuBar = "";
  $effect(() => {
    const list = themes.map((theme) => ({ id: theme.id, name: displayName(theme.id), active: theme === current }));
    setMenuBar({ themes: list });
    if (!transport) return;
    const payload: RuntimeMessage = { type: "menuBar", menuBarIcon: getMenuBar().menuBarIcon, themes: list };
    const key = JSON.stringify(payload);
    if (key !== lastSentMenuBar) {
      lastSentMenuBar = key;
      transport.send(payload);
    }
  });

  const show = () => {
    selected = currentIndex;
    open = true;
  };
  const close = () => {
    open = false;
  };

  const switchTo = ({ id }: Theme): string => {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, id);
    activeId = id;
    close();
    return id;
  };

  const choose = (): string => {
    const theme = themes[selected];
    return theme ? switchTo(theme) : "no themes";
  };

  const move = (step: number): void => {
    if (themes.length === 0) return; // upstream computed NaN here; same visible result (no themes to select)
    const from = open ? selected : currentIndex;
    selected = (from + step + themes.length) % themes.length;
    open = true;
  };

  function displayName(id: string): string {
    const words = id.replace(/[-_]+/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  // useHotkeys({ [hotkey]: toggle, ...(open && pickerHotkeys) }) — the
  // registry version; cleanup unregisters, re-runs when open/hotkey move.
  let lastSentHotkeys = "";
  $effect(() => {
    const pickerHotkeys: Record<string, () => void> = {
      left: () => move(-1),
      h: () => move(-1),
      right: () => move(1),
      l: () => move(1),
      return: () => void choose(),
      escape: () => close(),
    };
    const bindings: Record<string, () => void> = {
      ...(hotkey ? { [hotkey]: () => (open ? close() : show()) } : {}),
      ...(open ? pickerHotkeys : {}),
    };
    const unregister = registerHotkeys(bindings);
    if (transport) {
      const keys = Object.keys(bindings).sort();
      const key = keys.join(" ");
      if (key !== lastSentHotkeys) {
        lastSentHotkeys = key;
        transport.send({ type: "hotkeys", hotkeys: keys });
      }
    }
    return unregister;
  });

  // useControl("themes", …) — same commands, same return strings.
  // The closure reads live $state bindings, so one registration suffices;
  // the return value uses the pre-toggle `open`, exactly as upstream's
  // render-scoped state did.
  const controlHandler = (args: string[]) => {
    const command = args[0] ?? "toggle";
    const wasOpen = open;
    switch (command) {
      case "toggle":
        if (wasOpen) close();
        else show();
        return wasOpen ? "closed" : "open";
      case "open":
        show();
        return "open";
      case "close":
        close();
        return "closed";
      case "previous":
        return move(-1);
      case "next":
        return move(1);
      case "choose":
        return open ? choose() : "picker is closed";
      case "list":
        return themes
          .map((theme) => `${theme === current ? "*" : " "} ${theme.id} — ${displayName(theme.id)}${theme.summary ? ` (${theme.summary})` : ""}`)
          .join("\n");
    }
    const match = themes.find(({ id }) => id === command);
    if (match) return switchTo(match);
    const ids = themes.map(({ id }) => id).join("|");
    return `usage: quickzsh-svelte theme [toggle|open|close|previous|next|choose|list|${ids}]`;
  };
  $effect(() => registerControl("themes", controlHandler));

  // widget-scope error isolation: log once per distinct message (upstream
  // reportedWidgetProblems), render the problem card instead of the theme.
  const reportedProblems = new Set<string>();
  function onThemeError(error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    if (!reportedProblems.has(err.message)) {
      reportedProblems.add(err.message);
      transport?.send({ type: "log", level: "warn", message: `Widget '${current?.id}' failed: ${err.stack ?? err.message}` });
    }
  }
</script>

<!-- WidgetProblem (upstream widgets.tsx), as a snippet over the Kit Card. -->
{#snippet widgetProblem(name: string, message: string)}
  <Kit
    kind="card"
    id={`${name}-problem`}
    at="bottom-right"
    marginY={48}
    level="overlay"
    gap={4}
    icon="exclamationmark.triangle.fill"
    title={name}
    accent="#f87171"
  >
    <Text size={12} maxWidth={320} maxLines={4}>{message}</Text>
  </Kit>
{/snippet}

{#snippet themeBody()}
  {#if current}
    {@const Current = current.Component}
    <Current {transport} />
  {/if}
{/snippet}

{#if current}
  <svelte:boundary onerror={onThemeError}>
    {#snippet failed(error: unknown)}
      {@render widgetProblem(current!.id, error instanceof Error ? error.message : String(error))}
    {/snippet}
    <Kit kind="pill" id={current.id}>
      {@render themeBody()}
    </Kit>
  </svelte:boundary>
{/if}

{#each problems as problem (problem.id)}
  {@render widgetProblem(problem.id, problem.problem)}
{/each}

{#if open}
  <Surface
    id="themes"
    at="center"
    level="overlay"
    rememberPosition={false}
    enter="pop"
    exit="fade"
    onClickOutside={close}
  >
    <Row padding={PADDING} gap={GAP}>
      {#if themes.length === 0}
        <Text className="name">No themes yet. Add a .svelte file to your themes folder.</Text>
      {/if}
      {#each themes as theme, index (theme.id)}
        <Column
          width={CARD_WIDTH}
          gap={14}
          hover={{ scale: 1.015 }}
          press={{ scale: 0.97 }}
          onClick={() => switchTo(theme)}
        >
          <Stack
            width={CARD_WIDTH}
            height={PREVIEW_HEIGHT}
            scale={index === selected ? 1 : 0.965}
            opacity={index === selected ? 1 : 0.72}
            spring="open"
          >
            {#if typeof theme.preview === "string"}
              <Image src={theme.preview} width={CARD_WIDTH} height={PREVIEW_HEIGHT} radius={10} />
            {:else if theme.preview}
              <Stack className="card" width={CARD_WIDTH} height={PREVIEW_HEIGHT} clip>
                {@render (theme.preview as Snippet)()}
              </Stack>
            {:else}
              <Stack className="card" width={CARD_WIDTH} height={PREVIEW_HEIGHT}>
                <Stack width={52} height={52} radius={16} background="#ffffff0f">
                  <Icon name="rectangle.stack" size={24} color="#f2f4f8" />
                </Stack>
              </Stack>
            {/if}
            <Box
              className="ring"
              position="absolute"
              x={-OUTLINE}
              y={-OUTLINE}
              width={CARD_WIDTH + OUTLINE * 2}
              height={PREVIEW_HEIGHT + OUTLINE * 2}
              opacity={index === selected ? 1 : 0}
              scale={index === selected ? 1 : 0.95}
              spring="open"
            />
          </Stack>
          <Column gap={3} paddingX={2} opacity={index === selected ? 1 : 0.65} spring="open">
            <Row align="center" gap={6}>
              <Text className="name" size={14} weight="semibold">{displayName(theme.id)}</Text>
              {#if theme === current}
                <Icon className="check" name="checkmark" size={10} weight="bold" />
              {/if}
            </Row>
            <Text className="summary" size={12}>{theme.summary}</Text>
          </Column>
        </Column>
      {/each}
    </Row>
  </Surface>
{/if}
