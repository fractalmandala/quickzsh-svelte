<!--
  custom-shell.svelte — faithful port of quickzsh-main/examples/custom-shell.tsx
  (154 lines): a hand-rolled notch pill (expandable via click or
  `ctl notch toggle`) plus a counter pill (`ctl counter add|reset`),
  both mounted under <Shell>.

  Mapping (reconciler hooks -> runes factories, the established pattern):
    useScreen/useClock/useBattery/useAudio/useNetwork/useDisk
                        -> createScreen/createClock(+interval 1000)/
                           createBattery/createAudio/createNetwork/
                           createDisk (transport), each subscribed in an
                           $effect whose return is the cleanup. Field
                           access is via the factories' getters, exactly
                           the upstream snapshot fields.
    useState(expanded)  -> $state(false); useState(count) -> $state(0)
    useControl("notch", …) / useControl("counter", …)
                        -> registerControl from quickzsh-svelte/registries.ts
                           inside $effect (the NotchIsland/Themes pattern:
                           latest-handler registration with cleanup). The
                           handlers read the $state variables at dispatch
                           time, so `expanded=${expanded}` is current.
    render(<Shell>…</Shell>)
                        -> this file IS the entry component: the markup
                           below is the Shell tree (the examples/shell.svelte
                           precedent). Upstream's two function components
                           (CustomNotchBar, CounterPill) are one component
                           here — Svelte has one component per file — so
                           their bodies are inlined as two snippet-free
                           blocks sharing this file's state/hooks; each
                           block renders exactly its upstream JSX
                           (Surface/Box/Row/Column/Text/Icon/Button props
                           verbatim, including notchW/notchH fallbacks,
                           pill geometry, spring names and copy).

  `transport` is a prop (the runner hands it to the entry component).
  Without one, a no-op transport is substituted (parts precedent) so the
  transport-backed hooks sit on their defaults instead of throwing.
  Colour strings "rim"/"clear"/"notch"/"dim"/"accent"/"primary" are host
  colour tokens upstream, passed through unchanged.
-->
<script lang="ts">
  import Box from "quickzsh-svelte/primitives/Box.svelte";
  import Button from "quickzsh-svelte/primitives/Button.svelte";
  import Column from "quickzsh-svelte/primitives/Column.svelte";
  import Icon from "quickzsh-svelte/primitives/Icon.svelte";
  import Row from "quickzsh-svelte/primitives/Row.svelte";
  import Shell from "quickzsh-svelte/primitives/Shell.svelte";
  import Spacer from "quickzsh-svelte/primitives/Spacer.svelte";
  import Surface from "quickzsh-svelte/primitives/Surface.svelte";
  import Text from "quickzsh-svelte/primitives/Text.svelte";
  import { createAudio } from "quickzsh-svelte/hooks/audio.svelte.ts";
  import { createBattery } from "quickzsh-svelte/hooks/battery.svelte.ts";
  import { createClock } from "quickzsh-svelte/hooks/clock.svelte.ts";
  import { createDisk } from "quickzsh-svelte/hooks/disk.svelte.ts";
  import { createNetwork } from "quickzsh-svelte/hooks/network.svelte.ts";
  import { createScreen } from "quickzsh-svelte/hooks/screen.svelte.ts";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";
  import { registerControl } from "quickzsh-svelte/registries.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();

  const NOOP_TRANSPORT: SystemTransport = {
    send(_message): void {},
    onSystem(_listener): () => void {
      return () => {};
    },
  };
  // $derived (not a capture) for template forwarding; factories below take a getter resolved at subscribe() time, so a transport swap re-subscribes via their $effects.
  const effectiveTransport = $derived<SystemTransport>(transport ?? NOOP_TRANSPORT);

  // CustomNotchBar hooks.
  const screen = createScreen(() => transport ?? NOOP_TRANSPORT);
  $effect(() => screen.subscribe());
  const clock = createClock();
  $effect(() => clock.subscribe());
  const battery = createBattery(() => transport ?? NOOP_TRANSPORT);
  $effect(() => battery.subscribe());
  const audio = createAudio(() => transport ?? NOOP_TRANSPORT);
  $effect(() => audio.subscribe());
  const network = createNetwork(() => transport ?? NOOP_TRANSPORT);
  $effect(() => network.subscribe());
  const disk = createDisk(() => transport ?? NOOP_TRANSPORT);
  $effect(() => disk.subscribe());

  let expanded = $state(false);
  $effect(() =>
    registerControl("notch", ([cmd]) => {
      if (cmd === "open") expanded = true;
      else if (cmd === "close") expanded = false;
      else if (cmd === "toggle") expanded = !expanded;
      else return `expanded=${expanded}`;
    }),
  );

  const notchW = $derived(Math.round(screen.notchWidth || 179));
  const notchH = $derived(Math.round(screen.notchHeight || 32));
  const surfaceW = 460;
  const surfaceH = 140;
  const pillW = $derived(expanded ? 420 : notchW + 140);
  const pillH = $derived(expanded ? 112 : notchH);

  // CounterPill state/control.
  let count = $state(0);
  const increment = () => {
    count = count + 1;
  };
  $effect(() =>
    registerControl("counter", ([command]) => {
      if (command === "add") increment();
      else if (command === "reset") count = 0;
      else return "usage: quickzsh-svelte ctl counter add|reset";
    }),
  );
</script>

<Shell>
  <Surface
    id="notch"
    anchor="notch"
    screen="builtin"
    width={surfaceW}
    height={surfaceH}
    level="above-menu"
    background="clear"
    radius={0}
    clickThrough="auto"
    suppressMenuBar
  >
    <Column width={surfaceW} height={surfaceH} align="center">
      <Box
        width={pillW}
        height={pillH}
        background="notch"
        borderColor={expanded ? "rim" : "clear"}
        borderWidth={expanded ? 0.75 : 0}
        radius={expanded ? 22 : 10}
        earRadius={expanded ? 12 : 6}
        clip
        spring={expanded ? "open" : "close"}
        onClick={() => (expanded = !expanded)}
      >
        {#if expanded}
          <Column width={pillW} height={pillH} paddingX={18} paddingY={14} gap={10} justify="center">
            <Row align="center" justify="between">
              <Text size={16} weight="bold" tabular>
                {clock.timeWithSeconds}
              </Text>
              <Text size={12} color="dim">
                {clock.date}
              </Text>
            </Row>
            <Row align="center" justify="between" gap={12}>
              <Row align="center" gap={6}>
                <Icon name={battery.charging ? "battery.100.bolt" : "battery.75"} size={13} color="accent" />
                <Text size={12} tabular>
                  {battery.percent}%
                </Text>
              </Row>
              <Row align="center" gap={6}>
                <Icon name={audio.muted ? "speaker.slash.fill" : "speaker.wave.2.fill"} size={12} color="primary" />
                <Text size={12} tabular>
                  {audio.muted ? "Muted" : `${audio.volume}%`}
                </Text>
              </Row>
              <Row align="center" gap={6}>
                <Icon name={network.connected ? "wifi" : "wifi.slash"} size={12} color="primary" />
                <Text size={12}>{network.ip || network.interfaceType}</Text>
              </Row>
              <Row align="center" gap={6}>
                <Icon name="internaldrive.fill" size={12} color="dim" />
                <Text size={12} tabular>
                  {disk.freeGB} GB
                </Text>
              </Row>
            </Row>
          </Column>
        {:else}
          <Row width={pillW} height={notchH} align="center" paddingX={10}>
            <Row width={60} height={notchH} align="center" justify="center" gap={4}>
              <Icon name="clock.fill" size={11} color="accent" />
              <Text size={11.5} weight="semibold" tabular>
                {clock.time}
              </Text>
            </Row>
            <Spacer width={notchW} />
            <Row width={60} height={notchH} align="center" justify="center" gap={4}>
              <Icon name={battery.charging ? "bolt.fill" : "battery.75"} size={11} color="accent" />
              <Text size={11.5} weight="semibold" tabular>
                {battery.percent}%
              </Text>
            </Row>
          </Row>
        {/if}
      </Box>
    </Column>
  </Surface>

  <Surface id="counter" anchor="bottom-right" width={140} height={36} marginX={16} marginY={16} background="notch" radius={18}>
    <Button icon="plus.circle.fill" onClick={increment}>Count {count}</Button>
  </Surface>
</Shell>
