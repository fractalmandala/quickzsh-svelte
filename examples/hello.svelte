<!--
  hello.svelte — the P0 widget: Row/Text/Icon primitives + the runes clock
  hook, committed by the runner to the unchanged Swift host.

  The clock is purely local (Task C's createClock): `subscribe()` returns the
  $effect cleanup, ref-counted per instance. `clockIntervalMs` is a prop so
  the runner test can pass a short interval via the
  QUICKZSH_SVELTE_CLOCK_INTERVAL_MS env seam and observe a real patch when
  the seconds text rolls over.
-->
<script>
  import { createClock, Icon, Row, Text } from "../runtime/index.ts";

  let { clockIntervalMs = 1000 } = $props();
  // Getter + subscribe-time resolution: upstream useInterval re-runs on [intervalMs], so a clockIntervalMs change re-subscribes at the new interval via the $effect below.
  const clock = createClock({ intervalMs: () => clockIntervalMs });
  $effect(() => clock.subscribe());
</script>

<Row gap={8} align="center">
  <Icon name="clock.fill" size={14} />
  <Text size={13} tabular>{clock.timeWithSeconds}</Text>
  <Text size={13} color="dim">Hello from Svelte</Text>
</Row>
