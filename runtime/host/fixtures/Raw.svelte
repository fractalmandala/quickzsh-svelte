<script lang="ts">
  import { state } from "./state.svelte.ts";
</script>

<row class="bar" gap={8} padding={4}>
  <text size={13} weight="semibold">{state.label}</text>
  <text>World</text>
  <button onclick={() => state.count++}>Count {state.count}</button>
</row>
