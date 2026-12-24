<!--
  Deck — server/activity tracker widget (Task AJ): your listening servers
  first (llama-server, vite, node MCP…), system daemons muted/collapsed,
  top CPU hogs, and a load/uptime/thermal footer. Data comes from the
  `createServerWatch` hook (Task AI, runtime/hooks/serverWatch.svelte.ts);
  Deck is transport-less — all of that is local polling inside the hook.

  The default watch is Deck's own `createServerWatch({ intervalMs })`
  (getter form, so a prop change re-subscribes at the new interval); the
  `watch` prop is the injection seam tests (and Task B) use instead.

  Patterns followed: clock.svelte.ts subscribe/cleanup via $effect;
  Welcome.svelte's Kit card + guarded globalThis.Bun?.spawn shell-outs
  (pbcopy carries stdin, as upstream CopyButton); FloatBar.svelte's
  Column/Row composition and sibling .css.
-->
<script module lang="ts">
  import type { ServerRow } from "../hooks/serverWatch.svelte.ts";

  export const HEALTH_HTTP = "#34d399";
  export const HEALTH_SILENT = "#f5c542";
  export const HEALTH_GONE = "#f87171";
  export const HEALTH_NEUTRAL = "#8b8f99";
  export const WARN = "#f5c542";

  /** Wildcard binds (* / 0.0.0.0 / ::) are never probed — health stays neutral there. */
  export function isWildcardBind(binds: string[]): boolean {
    return binds.some(
      (b) =>
        b.startsWith("*") ||
        b.startsWith("0.0.0.0") ||
        b === "::" ||
        b.startsWith("[::]") ||
        b.endsWith("::*") ||
        b.includes("*:"),
    );
  }

  export function healthColor(row: ServerRow): string {
    if (isWildcardBind(row.binds)) return HEALTH_NEUTRAL;
    if (row.health === "http") return HEALTH_HTTP;
    if (row.health === "gone") return HEALTH_GONE;
    return HEALTH_SILENT;
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import Box from "../primitives/Box.svelte";
  import Button from "../primitives/Button.svelte";
  import Circle from "../primitives/Circle.svelte";
  import Column from "../primitives/Column.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Text from "../primitives/Text.svelte";
  import Kit from "../components/Kit.svelte";
  // ServerRow is already imported (type-only) in the module script above;
  // Svelte merges the scopes, so importing it again here is a duplicate.
  import { createServerWatch, type ServerWatch } from "../hooks/serverWatch.svelte.ts";
  import "./Deck.css";

  // Guarded spawn, exactly as system.ts / Welcome's pbcopy: no-op outside Bun.
  function spawn(args: string[], opts?: Record<string, unknown>): void {
    (globalThis as any).Bun?.spawn(args, opts);
  }

  let {
    intervalMs = 3000,
    watch: watchProp = undefined,
    expanded = true,
  }: {
    /** Poll interval for Deck's own watch (getter form: a change re-subscribes). */
    intervalMs?: number;
    /** Injected watch (tests / Task B); defaults to a Deck-owned createServerWatch(). */
    watch?: ServerWatch;
    expanded?: boolean;
  } = $props();

  const ownWatch = createServerWatch({ intervalMs: () => intervalMs });
  const watch = $derived<ServerWatch>(watchProp ?? ownWatch);
  $effect(() => watch.subscribe());

  // Initial-only seed (Welcome pattern): the prop sets the starting state,
  // the chevron toggles local state afterwards.
  let open = $state(untrack(() => expanded));
  // Kill two-tap arm, keyed by pid (cf. Welcome's copiedTexts map).
  let armed = $state<Record<number, boolean>>({});

  const yours = $derived(watch.servers.filter((s) => s.yours));
  const system = $derived(watch.servers.filter((s) => !s.yours));
  const topHogs = $derived(watch.hogs.slice(0, 3));
  const maxHogCpu = $derived(topHogs.reduce((m, h) => Math.max(m, h.cpu), 0));
  const worstHog = $derived(watch.hogs[0]);

  // Header summary dot: worst health among YOUR servers wins.
  const summaryColor = $derived.by(() => {
    if (yours.some((s) => s.health === "gone" && !isWildcardBind(s.binds))) return HEALTH_GONE;
    if (yours.some((s) => s.health === "silent" && !isWildcardBind(s.binds))) return HEALTH_SILENT;
    if (yours.some((s) => s.health === "http")) return HEALTH_HTTP;
    return HEALTH_NEUTRAL;
  });

  const updatedText = $derived(
    watch.updatedAt > 0
      ? `updated ${new Date(watch.updatedAt).toLocaleTimeString("en-US", { hour12: false })}`
      : "updated —",
  );

  function portsText(row: ServerRow): string {
    return row.ports.map((p) => `:${p}`).join(", ");
  }

  function onKill(row: ServerRow): void {
    if (!armed[row.pid]) {
      armed[row.pid] = true;
      return;
    }
    spawn(["kill", String(row.pid)]);
    armed[row.pid] = false;
  }

  function onOpen(row: ServerRow): void {
    if (row.ports.length === 0) return;
    spawn(["open", `http://127.0.0.1:${row.ports[0]}/`]);
  }

  function onCopyPort(row: ServerRow): void {
    if (row.ports.length === 0) return;
    spawn(["pbcopy"], { stdin: new Blob([String(row.ports[0])]) });
  }
</script>

{#snippet sectionLabel(text: string)}
  <Text size={11} weight="semibold" color="faint">{text}</Text>
{/snippet}

{#snippet serverRow(row: ServerRow)}
  <Row align="center" gap={6}>
    <Circle size={8} fill={healthColor(row)} />
    <Text size={12} weight="semibold" maxWidth={110}>{row.comm}</Text>
    <Text size={11} color="dim" monospace tabular>{portsText(row)}</Text>
    {#if row.project}
      <Text size={11} color="dim" maxWidth={110} maxLines={1}>{row.project}</Text>
    {/if}
    {#if row.uptime}
      <Text size={11} color="faint" tabular>{row.uptime}</Text>
    {/if}
    {#if row.cpu > 0.1}
      <Text size={11} color="dim" tabular>{`${row.cpu.toFixed(1)}%`}</Text>
    {/if}
    {#if row.externalConns > 0}
      <Text size={11} weight="semibold" color={WARN} tabular>{`ext:${row.externalConns}`}</Text>
    {/if}
    <Spacer />
    {#if row.health === "http" && row.ports.length > 0}
      <Button label="Open" onClick={() => onOpen(row)} />
    {/if}
    <Button label="Copy" onClick={() => onCopyPort(row)} />
    <Button
      label={armed[row.pid] ? "Sure?" : "Kill"}
      active={!!armed[row.pid]}
      tint={armed[row.pid] ? HEALTH_GONE : undefined}
      onClick={() => onKill(row)}
    />
  </Row>
{/snippet}

<Kit kind="card" padding={12} gap={8}>
  <Row align="center" gap={8}>
    <Circle size={8} fill={summaryColor} />
    <Text size={13} weight="semibold" color="primary">
      {`Deck — ${watch.servers.length} listening · load ${watch.system.load1.toFixed(2)}`}
    </Text>
    <Spacer />
    <Button onClick={() => (open = !open)}>
      <Icon name={open ? "chevron.up" : "chevron.down"} size={12} color="dim" />
    </Button>
  </Row>

  {#if !open}
    <Row align="center" gap={8}>
      <Text size={11} color="dim" tabular>{`${watch.servers.length} listening`}</Text>
      {#if worstHog}
        <Text size={11} color="dim" maxWidth={140} maxLines={1}>
          {`${worstHog.comm} ${worstHog.cpu.toFixed(1)}%`}
        </Text>
      {/if}
      <Text size={11} color="dim" tabular>{`load ${watch.system.load1.toFixed(2)}`}</Text>
    </Row>
  {:else}
    <Column gap={10}>
      <Column gap={4}>
        {@render sectionLabel("YOUR SERVERS")}
        {#each yours as row (row.pid)}
          {@render serverRow(row)}
        {/each}
        {#if yours.length === 0}
          <Text size={11} color="faint">No servers of yours listening.</Text>
        {/if}
      </Column>

      {#if system.length > 0}
        <Column gap={4}>
          {@render sectionLabel("SYSTEM")}
          <Text size={11} color="faint" maxWidth={340} maxLines={2}>
            {system.map((s) => `${s.comm} ${portsText(s)}`).join(" · ")}
          </Text>
        </Column>
      {/if}

      {#if topHogs.length > 0}
        <Column gap={4}>
          {@render sectionLabel("HOGS")}
          {#each topHogs as hog (hog.pid)}
            <Row align="center" gap={8}>
              <Text size={11} maxWidth={140} maxLines={1}>{hog.comm}</Text>
              <Kit kind="bar" width={90} height={6} value={maxHogCpu > 0 ? hog.cpu / maxHogCpu : 0} />
              <Text size={11} color="dim" tabular>{`${hog.cpu.toFixed(1)}%`}</Text>
            </Row>
          {/each}
        </Column>
      {/if}

      <Box height={1} background="#ffffff14" />
      <Row align="center" gap={8}>
        <Text size={11} color="dim" tabular>
          {`load ${watch.system.load1.toFixed(2)} / ${watch.system.load5.toFixed(2)} / ${watch.system.load15.toFixed(2)}`}
        </Text>
        {#if watch.system.uptime}
          <Text size={11} color="dim" tabular>{watch.system.uptime}</Text>
        {/if}
        {#if watch.system.thermalWarning}
          <Text size={11} weight="semibold" color={WARN}>Thermal warning</Text>
        {/if}
        <Spacer />
        {#if watch.error}
          <Text size={11} color={WARN} maxWidth={160} maxLines={1}>{watch.error}</Text>
        {/if}
        <Text size={11} color="faint" tabular>{updatedText}</Text>
      </Row>
    </Column>
  {/if}
</Kit>
