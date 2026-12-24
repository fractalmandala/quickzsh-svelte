<!--
  welcome.svelte — the shipped welcome widget: faithful port of
  quickzsh-main/examples/widgets/welcome.tsx (7 lines).

  Upstream passed `file={import.meta.path}` (Bun's path to this file) so
  Welcome can derive its config dir (dirname of dirname) and rename itself
  `_welcome.tsx` on Hide. Same here: import.meta.path under the Bun runner,
  falling back to the module URL path. The `const color` line in the module
  script is byte-identical to Welcome.svelte's "replace this line"
  instruction (`const color = "#34d399";`) — do not reformat it.
-->
<script module lang="ts">
  const color = "#34d399";
</script>

<script lang="ts">
  import Welcome from "quickzsh-svelte/parts/Welcome.svelte";

  const file: string =
    (import.meta as any).path ?? decodeURIComponent(new URL(import.meta.url).pathname);
</script>

<Welcome {color} {file} />
