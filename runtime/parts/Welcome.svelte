<!--
  Welcome — faithful port of quickzsh-main/runtime/parts/Welcome.tsx (286
  lines): the first-run guide card with five doing-it steps, the skip →
  "Good to know" rows, copy buttons, and the 1s progress poll.

  Port notes / deviations (all mechanical, none change behaviour):
  - `useState` → `$state`; `useInterval(fn, 1000)` → the createClock ticking
    pattern: `createClock({intervalMs: 1000})` subscribed via $effect, and a
    second $effect that re-reads progress on every `clock.now` tick (the
    upstream interval body verbatim: re-read, flip `editing` when the card
    first appears placed, store). A `pollMs` prop (default 1000) feeds the
    clock interval so tests need not wait a real second per poll.
  - `<Card>` → `<Kit kind="card">`; primitives are the .svelte ones.
  - STATE PATHS KEPT DELIBERATE­LY (parity with upstream, do not "fix"):
    `stateDir` defaults to `~/Library/Application Support/quickzsh-svelte`
    (active-theme + positions.json), and the copy text says files live in
    `~/.config/quickzsh-svelte`. `configDir` itself is derived from `file`
    (dirname(dirname(file))) exactly as upstream, so a relocated config
    tree still works; the default `stateDir` prop is the seam tests use
    with temp dirs — no extra props were needed.
  - SHIPPED_THEMES adapted to this tree's shipped `.svelte` theme filenames
    (home/float/taskbar/workspace-dock.svelte): `isOwnTheme` strips the
    extension via `parse().name`, so the stems match; the ext logic is
    adjusted — only extensionless or `.svelte` entries can be an own theme
    (upstream let any other extension through the copy-compare, so e.g. a
    README.md in themes/ counted as madeTheme upstream; here it does not),
    and the unedited-copy comparison is against `taskbar.svelte` (upstream:
    `taskbar.tsx`) instead of `taskbar.tsx`. Instruction copy names the
    `.svelte` files (`taskbar.svelte`, `mybar.svelte`); the two "replace
    this line" strings are upstream's verbatim (they describe the contents
    of the user's copied file / this widget's example, whose `const color`
    line is kept byte-identical in examples/widgets/welcome.svelte).
  - `isEditingLayout()` (Bun.spawnSync `quickzsh-svelte status`) is wrapped in
    try/catch: upstream assumed the binary exists; Bun.spawnSync THROWS
    when it does not (ENOENT), which would crash the poll. Missing binary
    now reads as "not editing", same as empty stdout upstream.
  - CopyButton's pbcopy spawn goes through the same guarded
    `globalThis.Bun?.spawn` as `openPath` in ./taskbar-apps.ts (no-op
    outside Bun, identical under the runner).
  - `readProgress`/`isOwnTheme`/`SHIPPED_THEMES`/`STARTING_COLOR` are
    exported from the module script (the FloatPreview precedent) so
    welcome.test.ts can drive the progress logic with temp dirs directly.
-->
<script module lang="ts">
  import { existsSync, readFileSync, readdirSync } from "node:fs";
  import { homedir } from "node:os";
  // Aliased: Svelte merges module + instance scopes, and the instance script
  // imports `join`/`parse` too (duplicate declaration otherwise).
  import { join as moduleJoin, parse as moduleParse } from "node:path";

  export const STARTING_COLOR = "#34d399";
  /** Shipped theme stems — the `.svelte` filenames in examples/themes/. */
  export const SHIPPED_THEMES = ["home", "float", "taskbar", "workspace-dock"];
  export const STATE_DIR = moduleJoin(homedir(), "Library", "Application Support", "quickzsh-svelte");

  export interface Progress {
    choseTheme: boolean;
    madeTheme: boolean;
    movedCard: boolean;
  }

  export function isOwnTheme(themesDir: string, entry: string): boolean {
    const { name, ext } = moduleParse(entry);
    if (SHIPPED_THEMES.includes(name) || /^[._]/.test(entry)) return false;
    if (ext !== "" && ext !== ".svelte") return false;
    const taskbar = moduleJoin(themesDir, "taskbar.svelte");
    const isUneditedCopy =
      existsSync(taskbar) && readFileSync(moduleJoin(themesDir, entry), "utf8") === readFileSync(taskbar, "utf8");
    return !isUneditedCopy;
  }

  export function readProgress(configDir: string, stateDir: string, widgetId: string): Progress {
    const themesDir = moduleJoin(configDir, "themes");
    const positionsFile = moduleJoin(stateDir, "positions.json");
    return {
      choseTheme: existsSync(moduleJoin(stateDir, "active-theme")),
      madeTheme: existsSync(themesDir) && readdirSync(themesDir).some((entry) => isOwnTheme(themesDir, entry)),
      movedCard: existsSync(positionsFile) && widgetId in JSON.parse(readFileSync(positionsFile, "utf8")),
    };
  }
</script>

<script lang="ts">
  import { renameSync } from "node:fs";
  import { untrack } from "svelte";
  import { dirname, join, parse } from "node:path";
  import Box from "../primitives/Box.svelte";
  import Button from "../primitives/Button.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import Text from "../primitives/Text.svelte";
  import Kit from "../components/Kit.svelte";
  import { createClock } from "../hooks/clock.svelte.ts";
  import { openPath } from "./taskbar-apps.ts";
  import "./Welcome.css";

  const DOCS_URL = "https://github.com/1knth/quickzsh/blob/main/docs/GETTING_STARTED.md";
  const TEXT_WIDTH = 330;
  const NUMBER_WIDTH = 17;

  interface Instruction {
    text: string;
    button?: { label: string; run: () => void };
    copy?: string;
    replaces?: string;
    highlighted?: boolean;
  }

  interface Step {
    title: string;
    instructions: Instruction[];
    done: boolean;
  }

  const GOOD_TO_KNOW = [
    ["folder", "Your files", "Everything is in ~/.config/quickzsh-svelte. Saving a file updates the screen. Deleting it removes what it drew."],
    ["paintpalette", "Themes", "Each file in themes/ is a theme, named after the file. Press Alt+P to switch. There is nothing to import."],
    ["square.on.square", "Widgets", "Each file in widgets/ is a widget. Widgets stay on screen in every theme."],
    ["arrow.up.left.square", "Position", "Use anchor to pick an edge or corner. For an exact spot, x and y count from the top-left of the screen."],
    ["dock.rectangle", "The Dock", "A bottom bar sits above the Dock. Auto-hide the Dock to put the bar on the edge."],
    ["macwindow", "Other windows", "To keep them off a bottom bar, allow QuickZshSvelte in System Settings, Privacy & Security, Accessibility."],
    ["menubar.rectangle", "Menu bar icon", "Click it to switch themes, open your files, move windows, see the log or quit QuickZshSvelte."],
    ["wrench.and.screwdriver", "Problems", "A card at the bottom right names the broken file. In Terminal, quickzsh-svelte doctor checks your setup."],
  ] as const;

  function isEditingLayout(): boolean {
    try {
      return Bun.spawnSync(["quickzsh-svelte", "status"]).stdout.toString().includes("edit=on");
    } catch {
      return false; // no `quickzsh-svelte` binary on PATH (tests): not editing
    }
  }

  let {
    color,
    file,
    stateDir = STATE_DIR,
    pollMs = 1000,
  }: {
    color: string;
    file: string;
    stateDir?: string;
    /** Progress-poll interval (upstream useInterval 1000ms; test seam). */
    pollMs?: number;
  } = $props();

  // Initial-only identity: `file`/`stateDir` name this widget instance for its mount life (upstream Welcome.tsx:154-159 derives configDir/widgetId from the mount `file` and seeds useState once); untrack states that, while later reads (poll effect, rename) use these mount values.
  const widgetsDir = untrack(() => dirname(file));
  const configDir = dirname(widgetsDir);
  const { base, name: widgetId } = untrack(() => parse(file));

  let progress = $state<Progress>(untrack(() => readProgress(configDir, stateDir, widgetId)));
  // Initial-only seed, upstream useState(() => progress.movedCard && …) (Welcome.tsx:159): untrack states that the later progress polls must not re-seed `editing`.
  let editing = $state(untrack(() => progress.movedCard && isEditingLayout()));
  let openTitle = $state("");
  let skipped = $state(false);
  const placedCard = $derived(progress.movedCard && !editing);

  // useInterval(…, pollMs) → createClock tick (see header). Upstream useInterval re-runs on [intervalMs] (reconciler.ts:305-311), so pass a getter: clock.subscribe() resolves it inside the $effect below, tracking pollMs, and a change re-subscribes at the new interval.
  const clock = createClock({ intervalMs: () => pollMs });
  $effect(() => clock.subscribe());
  $effect(() => {
    void clock.now;
    const next = readProgress(configDir, stateDir, widgetId);
    if (next.movedCard && !untrack(() => placedCard)) editing = isEditingLayout();
    progress = next;
  });

  const steps: Step[] = $derived([
    {
      title: "Switch themes",
      instructions: [
        { text: "Press Alt+P" },
        { text: "Choose a theme with the arrow keys" },
        { text: "Press Return" },
      ],
      done: progress.choseTheme,
    },
    {
      title: "Change this card",
      instructions: [
        { text: "Open this card's file", button: { label: "Open", run: () => openPath("-t", file) } },
        {
          text: "Replace the crossed-out line",
          replaces: `const color = "${STARTING_COLOR}";`,
          copy: 'const color = "#f472b6";',
        },
        { text: "Save, and this card turns pink" },
      ],
      done: color !== STARTING_COLOR,
    },
    {
      title: "Make your own theme",
      instructions: [
        {
          text: "Open the themes folder",
          button: { label: "Open", run: () => openPath(join(configDir, "themes")) },
        },
        { text: "Duplicate taskbar.svelte" },
        { text: "Name the copy mybar.svelte", copy: "mybar.svelte" },
        {
          text: "Open it and replace the crossed-out line",
          replaces: 'bar: "#17181cf5",',
          copy: 'bar: "#2b1d3a",',
        },
        { text: "Save, then press Alt+P and choose Mybar" },
      ],
      done: progress.madeTheme,
    },
    {
      title: "Edit the layout",
      instructions: [
        {
          text: "Turn on Edit Layout",
          button: { label: "Turn on", run: () => Bun.spawn(["quickzsh-svelte", "edit", "on"]) },
        },
        { text: "Drag this card somewhere else" },
        { text: "Click the blue bar at the bottom to turn it off", highlighted: editing },
        { text: "Next time, use the QuickZshSvelte icon in the menu bar" },
      ],
      done: placedCard,
    },
    {
      title: "Delete this guide",
      instructions: [
        { text: "Show this card's file", button: { label: "Show", run: () => openPath("-R", file) } },
        { text: "Move it to the Trash, and this card goes away" },
      ],
      done: false,
    },
  ]);
  const openStep = $derived(steps.find(({ title }) => title === openTitle) ?? steps.find(({ done }) => !done));
  const doneCount = $derived(steps.filter(({ done }) => done).length);
  // CopyButton's `copied` state, keyed by the copied text: a snippet has no
  // per-instance $state that survives the 1s progress-poll re-renders the
  // way upstream's component state did, so the map lives at Welcome level.
  let copiedTexts = $state<Record<string, boolean>>({});
</script>

{#snippet copyButton(text: string)}
  <Button
    label={copiedTexts[text] ? "Copied" : "Copy"}
    width={64}
    onClick={() => {
      (globalThis as any).Bun?.spawn(["pbcopy"], { stdin: new Blob([text]) });
      copiedTexts[text] = true;
      setTimeout(() => (copiedTexts[text] = false), 1200);
    }}
  />
{/snippet}

{#snippet lineChange(before: string, after: string)}
  <Column width={TEXT_WIDTH - NUMBER_WIDTH} radius={8} background="#1b1c21" clip>
    <Row paddingX={10} paddingY={7}>
      <Stack align="stretch">
        <Text size={12} color="#8b8f99" monospace>{before}</Text>
        <Box height={1} background="#8b8f99" />
      </Stack>
    </Row>
    <Row paddingX={10} paddingY={7} background="#34d3991f">
      <Text size={12} monospace>{after}</Text>
    </Row>
  </Column>
{/snippet}

{#snippet instructionRow(number: number, instruction: Instruction)}
  <Column align="end" gap={8}>
    <Row align="center" width={TEXT_WIDTH} height={24}>
      <Text size={12} weight="semibold" color="faint" width={NUMBER_WIDTH}>{number}</Text>
      <Text
        size={12}
        color={instruction.highlighted ? color : "dim"}
        weight={instruction.highlighted ? "semibold" : "regular"}
      >
        {instruction.text}
      </Text>
      <Spacer />
      {#if instruction.button}
        <Button label={instruction.button.label} width={64} onClick={instruction.button.run} />
      {/if}
      {#if instruction.copy}
        {@render copyButton(instruction.copy)}
      {/if}
    </Row>
    {#if instruction.copy && instruction.replaces}
      {@render lineChange(instruction.replaces, instruction.copy)}
    {/if}
  </Column>
{/snippet}

{#snippet stepRow(step: Step)}
  <Column
    align="start"
    gap={8}
    padding={10}
    radius={10}
    background={openStep === step ? "#ffffff12" : "clear"}
    hover={{ background: "#ffffff12" }}
    onClick={() => (openTitle = step.title)}
  >
    <Row align="center" gap={9} width={TEXT_WIDTH}>
      <Icon name={step.done ? "checkmark.circle.fill" : "circle"} size={14} color={step.done ? color : "faint"} />
      <Text size={13} weight="semibold" color={step.done && openStep !== step ? "dim" : "primary"}>{step.title}</Text>
    </Row>
    {#if openStep === step}
      {#each step.instructions as instruction, index}
        {@render instructionRow(index + 1, instruction)}
      {/each}
    {/if}
  </Column>
{/snippet}

{#if skipped}
  <Kit kind="card" at="right" title="Good to know" icon="lightbulb" accent={color} gap={12} padding={18}>
    {#each GOOD_TO_KNOW as [icon, title, text] (title)}
      <Row align="start" gap={10}>
        <Icon name={icon} width={20} size={13} color={color} />
        <Column gap={2}>
          <Text size={12} weight="semibold">{title}</Text>
          <Text size={12} color="dim" maxWidth={TEXT_WIDTH} maxLines={3}>{text}</Text>
        </Column>
      </Row>
    {/each}
    <Text size={11} color="dim" maxWidth={TEXT_WIDTH + 30} maxLines={2}>
      {`Hiding renames ${base} to _${base}. Files that start with _ are off. Rename it back to see this again.`}
    </Text>
    <Row align="center" gap={8}>
      <Button label="Back" onClick={() => (skipped = false)} />
      <Button label="Full guide" onClick={() => openPath(DOCS_URL)} />
      <Spacer />
      <Button label="Hide" active tint={color} onClick={() => renameSync(file, join(widgetsDir, `_${base}`))} />
    </Row>
  </Kit>
{:else}
  <Kit kind="card" at="right" title="Welcome to QuickZshSvelte" icon="hand.wave" accent={color} gap={6} padding={18}>
    <Text size={12} color="dim">Learn how it works by doing it once.</Text>
    {#each steps as step (step.title)}
      {@render stepRow(step)}
    {/each}
    <Row align="center">
      <Text size={11} color="faint">{`${doneCount} of ${steps.length} done`}</Text>
      <Spacer />
      <Button label="Skip" onClick={() => (skipped = true)} />
    </Row>
  </Kit>
{/if}
