<!--
  deck.svelte — the Deck widget (server/activity tracker): a thin wrapper,
  mirroring welcome.svelte. No `file`/`color` const is needed: Deck takes
  no such props (its watch is created internally / injected by Task B).
  Widgets auto-load by the runner from widgets/*.svelte.
-->
<script lang="ts">
  import Deck from "quickzsh-svelte/parts/Deck.svelte";
</script>

<Deck />
