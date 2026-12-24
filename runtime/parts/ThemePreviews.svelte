<!--
  ThemePreviews.svelte — faithful port of quickzsh-main/runtime/parts/
  ThemePreviews.tsx (HomePreview / TaskbarPreview / WorkspaceDockPreview,
  all inert 216×122 labelled sketches). `FloatPreview` is NOT duplicated
  here: it already lives hand-written in ./FloatBar.svelte (v1 precedent)
  and is re-exported from this module script below, exactly as the task
  prescribes — one implementation, two import paths.

  Svelte cannot module-export a second component, so (TaskbarPopups /
  NotchIsland precedent) the default component takes a `kind` prop and
  the module script exports one wrapper per upstream name that renders
  this component with `kind` preset, forwarding props through getters.

  Deviation (additive, FloatPreview precedent): upstream requires a full
  `colors` object and reads fields directly. Here `colors` is
  `Partial<…>` merged over the canonical palette from ./colors.ts
  (HOME_COLORS / TASKBAR_COLORS / DOCK_COLORS), so a bare `<HomePreview/>`
  renders the upstream default sketch instead of throwing on undefined.
  Passing the full object — as every shipped theme does — is identical
  to upstream.
-->
<script module lang="ts">
  import hostRenderer from "../host/index.ts";
  // The compiler forbids the literal `svelte/internal/client` specifier in
  // authored code, but its own generated imports use exactly that module.
  // This relative path resolves to the same pinned file (node_modules/
  // svelte@5.63.0), so there is one runtime instance.
  // @ts-expect-error -- internal client build ships no .d.ts for this deep path; the relative import above is deliberate (FloatBar pattern).
  import * as client from "../../node_modules/svelte/src/internal/client/index.js";
  import SelfComp from "./ThemePreviews.svelte";

  // FloatPreview: re-exported, not duplicated (see header). Imported here
  // only so this module can name it; the function object is FloatBar's.
  import { FloatPreview as FloatPreviewImpl } from "./FloatBar.svelte";
  export const FloatPreview: any = FloatPreviewImpl;

  /**
   * Preview wrappers (TaskbarPopups pattern): each renders this file's
   * default component with `kind` preset. Props are forwarded through
   * getters so the wrapped component sees the same reactive prop object
   * the compiler built.
   */
  function wrapKind(kind: string) {
    return (anchor: any, props: any) => {
      const p: Record<string, any> = {};
      for (const k of Object.keys(props ?? {})) {
        Object.defineProperty(p, k, { enumerable: true, configurable: true, get: () => props[k] });
      }
      p.kind = kind;
      const previousRenderer = client.push_renderer(hostRenderer);
      client.push(props ?? {}, true);
      SelfComp(anchor, p);
      client.pop();
      client.pop_renderer(previousRenderer);
    };
  }

  export const HomePreview: any = wrapKind("home");
  export const TaskbarPreview: any = wrapKind("taskbar");
  export const WorkspaceDockPreview: any = wrapKind("workspace-dock");
</script>

<script lang="ts">
  import Box from "../primitives/Box.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Row from "../primitives/Row.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Stack from "../primitives/Stack.svelte";
  import {
    DOCK_COLORS,
    HOME_COLORS,
    TASKBAR_COLORS,
    type AccentColors,
    type BarColors,
    type DockColors,
  } from "./colors.ts";
  import "./ThemePreviews.css";

  type Kind = "home" | "taskbar" | "workspace-dock";

  let {
    kind = "home",
    colors: customColors = undefined,
  }: {
    kind?: Kind;
    colors?: Partial<AccentColors> & Partial<BarColors> & Partial<DockColors>;
  } = $props();

  const accent = $derived<AccentColors>({ ...HOME_COLORS, ...customColors });
  const bar = $derived<BarColors>({ ...TASKBAR_COLORS, ...customColors });
  const dock = $derived<DockColors>({ ...DOCK_COLORS, ...customColors });
</script>

{#if kind === "home"}
  <Stack width={216} height={122} gradient={["#1b2d2f", "#263f42"]} gradientDirection="diagonal">
    <Box
      position="absolute"
      top={0}
      left={70}
      width={76}
      height={14}
      radius={6}
      background="#000000"
      borderColor={accent.accent}
      borderWidth={1}
    />
    <Row
      position="absolute"
      left={0}
      bottom={0}
      width={216}
      height={18}
      align="center"
      paddingX={8}
      background={accent.bar}
      borderColor="#ffffff24"
      borderWidth={1}
    >
      <Box width={34} height={6} radius={3} background={accent.badge} />
      <Spacer />
      <Box width={64} height={6} radius={3} background={accent.badge} />
    </Row>
  </Stack>
{:else if kind === "taskbar"}
  <Stack width={216} height={122} gradient={["#20242c", "#363d49"]} gradientDirection="diagonal">
    <Box
      position="absolute"
      top={16}
      left={34}
      width={148}
      height={76}
      radius={6}
      background="#f4f5f71f"
      borderColor="#ffffff2e"
      borderWidth={1}
    />
    <Row
      position="absolute"
      left={0}
      bottom={0}
      width={216}
      height={20}
      align="center"
      gap={5}
      paddingX={7}
      background={bar.bar}
    >
      <Icon name="square.grid.2x2.fill" size={9} color={bar.text} />
      <Box width={11} height={11} radius={3} background="#5b9cf5" />
      <Box width={11} height={11} radius={3} background="#f0b35a" />
      <Box width={11} height={11} radius={3} background="#69c08b" />
      <Spacer />
      <Box width={30} height={5} radius={2.5} background={bar.mutedText} />
    </Row>
  </Stack>
{:else}
  <Stack width={216} height={122} gradient={["#2a3038", "#48525f"]} gradientDirection="diagonal">
    <Box position="absolute" top={10} left={10} width={112} height={74} radius={5} background="#20242a" />
    <Box position="absolute" top={10} left={128} width={78} height={74} radius={5} background="#20242a" />
    <Row
      position="absolute"
      left={43}
      bottom={6}
      width={130}
      height={24}
      align="center"
      justify="center"
      gap={4}
      radius={7}
      background={dock.bar}
      borderColor={dock.lines}
      borderWidth={1}
    >
      <Row width={36} height={17} radius={4} align="center" justify="center" gap={3} background={dock.accent}>
        <Box width={9} height={9} radius={2.5} background="#5b9cf5" />
        <Box width={9} height={9} radius={2.5} background="#69c08b" />
      </Row>
      <Row width={36} height={17} align="center" justify="center">
        <Box width={9} height={9} radius={2.5} background="#f0b35a" />
      </Row>
      <Box width={36} height={17} radius={4} background={dock.selected} />
    </Row>
  </Stack>
{/if}
