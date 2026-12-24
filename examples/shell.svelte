<!--
  shell.svelte — minimal shell: mounts the hello widget plus a themes slot.

  Mirrors quickzsh-main's examples/shell.tsx shape (`<Shell><Themes/><Widgets/></Shell>`)
  at v1-minimal size: the themes picker arrives as the `themes` snippet prop
  (Task F's Themes component will be passed/rendered in this slot), and
  `<Widgets/>` renders the registry the runner loaded from `./widgets/*.svelte`
  (e.g. `./widgets/welcome.svelte`, Pill-framed by runtime/widgets.svelte).
  Runner props (`transport`, `clockIntervalMs`, …) are forwarded to Hello
  and Widgets untouched.
-->
<script>
  import { Column, Shell } from "quickzsh-svelte";
  import Widgets from "quickzsh-svelte/widgets.svelte";
  import Hello from "./hello.svelte";

  let { themes = undefined, ...rest } = $props();
</script>

<Shell>
  <Column gap={8}>
    <Hello {...rest} />
    <Widgets {...rest} />
    {@render themes?.()}
  </Column>
</Shell>
