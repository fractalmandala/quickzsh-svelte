<!--
  Widgets — faithful port of quickzsh-main's `runtime/widgets.tsx` `Widgets`
  (29 lines), plus the `WidgetProblem` card, rendered from the plain-.ts
  registry in `./widgets.ts` (`setWidgets`/`getWidgets`, which the runner
  fills from `widgets/*.svelte` next to the entry — see runner.ts).

  Upstream rendered each loaded widget inside a `widget-scope` element
  (`frame: Pill, problem: WidgetProblem`), whose reconciler (a) set the
  widget-id context, (b) wrapped surface-less content in a Pill frame, and
  (c) caught throws into a WidgetProblem card; then rendered one
  WidgetProblem card per load problem. Here there is no `widget-scope`
  host element, so — the Themes.svelte precedent, documented there —
  (a) is `setContext("quickzsh-svelte.widgetId", scope)`, (c) is
  `<svelte:boundary>`, and (b) is an always-on `<Kit kind="pill"
  id={name}>` frame. Shared with Themes (Fix 2): a widget that renders
  its own <Surface> is lifted out by the host converter
  (runtime/host/tree.ts) as its own descriptor (own id/spec), and the
  Pill descriptor is pruned when stripping that nested surface left it
  empty (no children/text, recursively) — exactly one surface, no
  empty Pill duplicate. A nested surface with no id inherits the
  pruned Pill's id; Pill frames wrapping real content, and surfaces
  empty for other reasons, are preserved unchanged.

  WidgetProblem shape: upstream's is a function component in widgets.tsx.
  Themes.svelte carries the same card as a LOCAL snippet (not exported —
  snippets are file-scoped), so it cannot be imported from here without
  editing a file this task does not own. The snippet below reproduces
  Themes' card prop-for-prop (Kit card, id `${name}-problem`, at
  bottom-right, marginY 48, overlay, gap 4, triangle icon, #f87171 accent,
  message Text 12/320/4) so the two copies never diverge visually; if
  Themes ever exports its snippet as a component, this file should import
  it instead.

  The widget-id context is one shared `{id}` scope object whose `id` is set
  to the widget name as its frame snippet renders (upstream set a fresh
  context per widget-scope). Sequential renders make this right for the
  common case; Kit descendants resolving CSS by widget id while several
  widgets mount in one flush can see a sibling's id — the Pill frame's own
  explicit `id` prop (which Kit prefers) is unaffected. Documented
  deviation, forced by the host having no widget-scope element.

  `transport` is forwarded to each widget component (upstream passed `{}`):
  loadable Svelte widgets use `createX(transport)` hooks (the FloatBar/
  Themes pattern), and widgets that declare no props ignore it harmlessly.
-->
<script lang="ts">
  import { setContext } from "svelte";
  import type { SystemTransport } from "./hooks/transport.ts";
  import Kit from "./components/Kit.svelte";
  import Text from "./primitives/Text.svelte";
  import { installedWidgets, type LoadedWidget } from "./widgets.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();

  const widgets = $derived($installedWidgets);

  // Shared widget-scope context (see header).
  const widgetScope = $state<{ id?: string }>({ id: undefined });
  setContext("quickzsh-svelte.widgetId", widgetScope);

  // widget-scope error isolation: log once per distinct message (the
  // Themes.svelte pattern), render the problem card instead of the widget.
  const reportedProblems = new Set<string>();
  function onWidgetError(widget: LoadedWidget) {
    return (error: unknown) => {
      const err = error instanceof Error ? error : new Error(String(error));
      if (!reportedProblems.has(`${widget.name}:${err.message}`)) {
        reportedProblems.add(`${widget.name}:${err.message}`);
        transport?.send({
          type: "log",
          level: "warn",
          message: `Widget '${widget.name}' failed: ${err.stack ?? err.message}`,
        });
      }
    };
  }
</script>

<!-- WidgetProblem (upstream widgets.tsx), identical to Themes.svelte's snippet. -->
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

{#snippet widgetFrame(widget: LoadedWidget)}
  {@const Component = widget.Component}
  <svelte:boundary onerror={onWidgetError(widget)}>
    {#snippet failed(error: unknown)}
      {@render widgetProblem(widget.name, error instanceof Error ? error.message : String(error))}
    {/snippet}
    <Kit kind="pill" id={widget.name}>
      <Component {transport} />
    </Kit>
  </svelte:boundary>
{/snippet}

{#each widgets as widget (widget.name)}
  {#if widget.Component}
    {void (widgetScope.id = widget.name)}
    {@render widgetFrame(widget)}
  {/if}
{/each}
{#each widgets as widget (widget.name)}
  {#if widget.problem}
    {@render widgetProblem(widget.name, widget.problem)}
  {/if}
{/each}
