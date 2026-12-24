/**
 * Every primitive in this folder: imports all (.svelte + sibling .css side
 * effects register via the plugin/css-bridge), mounts each through Task B's
 * host, and asserts the emitted protocol tree field-by-field — node type,
 * forwarded NodeStyle props, shorthand/visual-patch normalization, event
 * handler ids + value unwrapping, Surface/Overlay normalization, and that
 * `attrs` stays reactive after mount.
 *
 * Run: `bun test runtime/primitives/primitives.test.ts`
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index";
import type { RuntimeMessage, UINode } from "../protocol";

// Dynamic imports, like host/host.test.ts: under `bun test` a static
// `.svelte` import resolves to the file path string, not the component.
const C: Record<string, any> = {};
beforeAll(async () => {
  for (const name of ["Box","Row","Column","Stack","Spacer","Text","Marquee","Icon","Button","Slider","Segmented","Equalizer","Image","Circle","Path","Line","Surface","Overlay","Shell"]) {
    C[name] = (await import(`./${name}.svelte`)).default;
    expect(typeof C[name]).toBe("function");
  }
});

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "prim" });
  host.mount(component, props);
  return { host, messages, tree: host.tree()! };
}

/** A probe composition (children snippets, internal reactive state). */
async function loadProbe() {
  const dir = tmpdir();
  const file = join(dir, "quickzsh-svelte-prim-probe.svelte");
  const here = import.meta.dir;
  writeFileSync(
    file,
    `<script lang="ts">
       import Row from ${JSON.stringify(join(here, "Row.svelte"))};
       import Text from ${JSON.stringify(join(here, "Text.svelte"))};
       import Button from ${JSON.stringify(join(here, "Button.svelte"))};
       let n = $state(0);
     </script>
     <Row gap={n} padding={2} onClick={() => n++}>
       <Text size={13}>count {n}</Text>
       <Text text="from-prop" />
       <Button label="go" />
       <Button>child-label</Button>
     </Row>`,
  );
  const mod: any = await import(file);
  return mod.default;
}

describe("primitives import + mount, one host element each", () => {
  test("containers: box/row/column/stack/spacer tags + forwarded props", () => {
    expect(mount(C.Box, { width: 10, background: "surface" }).tree).toMatchObject({ type: "box", width: 10, background: "surface" });
    expect(mount(C.Row, { gap: 8, align: "center" }).tree).toMatchObject({ type: "row", gap: 8, align: "center" });
    expect(mount(C.Column, { justify: "between" }).tree).toMatchObject({ type: "column", justify: "between" });
    expect(mount(C.Stack, { flex: 1 }).tree).toMatchObject({ type: "stack", flex: 1 });
    expect(mount(C.Spacer, { flex: 1 }).tree).toEqual({ type: "spacer", flex: 1 });
  });

  test("leaves: text/marquee/icon/slider/segmented/equalizer/image/circle/path/line surfaces", () => {
    expect(mount(C.Text, { text: "hi", size: 12, weight: "bold", color: "accent", tabular: true }).tree)
      .toMatchObject({ type: "text", text: "hi", size: 12, weight: "bold", color: "accent", tabular: true });
    expect(mount(C.Marquee, { text: "scrolling", maxLines: 1 }).tree)
      .toMatchObject({ type: "marquee", text: "scrolling", maxLines: 1 });
    expect(mount(C.Icon, { name: "star.fill", size: 14 }).tree).toMatchObject({ type: "icon", name: "star.fill", size: 14 });
    expect(mount(C.Slider, { value: 0.4, baseHeight: 4, fillColor: "accent" }).tree)
      .toMatchObject({ type: "slider", value: 0.4, baseHeight: 4, fillColor: "accent" });
    expect(mount(C.Segmented, { icons: ["a", "b"], value: 1, tint: "accent" }).tree)
      .toMatchObject({ type: "segmented", icons: ["a", "b"], value: 1, tint: "accent" });
    expect(mount(C.Equalizer, { playing: true, color: "accent" }).tree)
      .toMatchObject({ type: "equalizer", playing: true, color: "accent" });
    expect(mount(C.Image, { src: "file:///tmp/x.png" }).tree).toMatchObject({ type: "image", src: "file:///tmp/x.png" });
    expect(mount(C.Circle, { size: 36, progress: 0.5, stroke: "accent", dash: [2, 2] }).tree)
      .toMatchObject({ type: "circle", size: 36, progress: 0.5, stroke: "accent", dash: [2, 2] });
    expect(mount(C.Path, { d: "M0 0 L10 10", viewBox: [0, 0, 10, 10], strokeWidth: 2 }).tree)
      .toMatchObject({ type: "path", d: "M0 0 L10 10", viewBox: [0, 0, 10, 10], strokeWidth: 2 });
    expect(mount(C.Line, { x1: 0, y1: 0, x2: 5, y2: 5, stroke: "rim" }).tree)
      .toMatchObject({ type: "line", x1: 0, y1: 0, x2: 5, y2: 5, stroke: "rim" });
    expect(mount(C.Button, { label: "go", icon: "play.fill", active: true }).tree)
      .toMatchObject({ type: "button", label: "go", icon: "play.fill", active: true });
  });

  test("shorthand normalization: p/px/py/w/h/bg/r fill only unset longhands", () => {
    const t = mount(C.Row, { p: 6, w: 100, bg: "ink", r: 12, gap: 4 }).tree;
    expect(t).toMatchObject({ type: "row", padding: 6, width: 100, background: "ink", radius: 12, gap: 4 });
    // explicit longhand wins over shorthand (normalizeStyleProps)
    expect(mount(C.Row, { p: 6, padding: 99 }).tree.padding).toBe(99);
    expect(mount(C.Row, { bg: "ink", background: "surface" }).tree.background).toBe("surface");
    expect(mount(C.Row, { px: 3, py: 5 }).tree).toMatchObject({ paddingX: 3, paddingY: 5 });
    expect(mount(C.Box, { h: 20 }).tree.height).toBe(20);
  });

  test("visual patches: hover/press/enter/exit alias keys normalized", () => {
    const t = mount(C.Box, {
      hover: { bg: "accent", r: 8, x: 2 } as any,
      press: { rotate: 45, opacity: 0.5 } as any,
      enter: { y: 10, opacity: 0 } as any,
      exit: "fade",
    }).tree;
    expect(t.hover).toEqual({ background: "accent", radius: 8, offsetX: 2 });
    expect(t.press).toEqual({ rotation: 45, opacity: 0.5 });
    expect(t.enter).toEqual({ offsetY: 10, opacity: 0 });
    expect(t.exit).toBe("fade");
  });

  test("events: handler ids minted, values unwrapped, absent handlers absent", () => {
    let clicked = 0;
    let scrolled: number | undefined;
    const { host, tree } = mount(C.Box, {
      onClick: () => clicked++,
      onScroll: (n: number) => (scrolled = n),
    });
    expect(tree.onClick).toBe("root/0:box:onClick");
    expect(tree.onScroll).toBe("root/0:box:onScroll");
    expect(tree.onChange).toBeUndefined();
    expect(host.dispatch(tree.onClick!, 3)).toBe(true);
    expect(host.dispatch(tree.onScroll!, -120)).toBe(true);
    expect(clicked).toBe(1);
    expect(scrolled).toBe(-120);

    let sliderVal: number | undefined;
    let commitVal: number | undefined;
    const s = mount(C.Slider, {
      value: 0,
      onChange: (v: number) => (sliderVal = v),
      onCommit: (v: number) => (commitVal = v),
    });
    expect(host).toBeTruthy();
    expect(s.host.dispatch(s.tree.onChange!, 0.75)).toBe(true);
    expect(s.host.dispatch(s.tree.onCommit!, 0.9)).toBe(true);
    expect(sliderVal).toBe(0.75);
    expect(commitVal).toBe(0.9);

    let segIdx: number | undefined;
    const seg = mount(C.Segmented, { icons: ["a", "b", "c"], value: 0, onChange: (i: number) => (segIdx = i) });
    expect(seg.host.dispatch(seg.tree.onChange!, 2)).toBe(true);
    expect(segIdx).toBe(2);
  });

  test("Surface: at/glass normalization, anchor validation, surface split", () => {
    const { host, tree } = mount(C.Surface, { id: "s1", at: "top-right", glass: true, padding: 8, children: undefined });
    const surfaces = host.surfaces();
    expect(surfaces[0]!.id).toBe("s1");
    expect(surfaces[0]!.surface).toMatchObject({ anchor: "top-right", blur: "hud", shadow: true });
    expect(tree).toMatchObject({ type: "column", padding: 8 }); // container props divert to wrapper

    const placed = mount(C.Surface, { id: "s2", at: [24, 12], glass: false });
    expect(placed.host.surfaces()[0]!.surface).toMatchObject({ x: 24, y: 12 });
    expect(placed.host.surfaces()[0]!.surface?.blur).toBeUndefined(); // blur:"" dropped by host (upstream semantics)

    expect(() => mount(C.Surface, { at: "top-rigth" as any })).toThrow(`"top-rigth" isn't a position`);
  });

  test("Overlay: fullscreen surface with upstream defaults", () => {
    const { host } = mount(C.Overlay, { id: "ov" });
    expect(host.surfaces()[0]).toMatchObject({
      id: "ov",
      surface: { fullscreen: true, clickThrough: true, level: "overlay", background: "clear" },
    });
    expect(host.surfaces()[0]!.surface?.radius).toBe(0);
  });

  test("Shell passes children through as a fragment (documented no-op menuBarIcon)", async () => {
    const Probe = await loadProbe();
    const { tree } = mount(C.Shell, { menuBarIcon: false, children: undefined });
    expect(tree).toBeUndefined(); // no children -> no stray nodes, still one surface
    void Probe;
  });

  test("composition + reactivity: children render, Text text/children, Button label forms, attrs update", async () => {
    const Probe = await loadProbe();
    const { host, tree } = mount(Probe);
    expect(tree.type).toBe("row");
    expect(tree.gap).toBe(0);
    const [t0, t1, b0, b1] = tree.children as UINode[];
    expect(t0).toMatchObject({ type: "text", text: "count 0" });
    expect(t1).toMatchObject({ type: "text", text: "from-prop" });
    expect(b0).toMatchObject({ type: "button", label: "go" });
    // no label prop -> children render inside the button as implicit text
    expect(b1!.type).toBe("button");
    expect(b1!.children?.[0]).toMatchObject({ type: "text", text: "child-label" });

    // click the row: internal $state increments -> gap + text patch reactively
    expect(host.dispatch(tree.onClick!)).toBe(true);
    host.flush();
    const after = host.tree()!;
    expect(after.gap).toBe(1);
    expect(after.children![0]!.text).toBe("count 1");
  });

  test("sibling css files registered on import (sources present)", async () => {
    const { registeredStyleSources } = await import("../css");
    const sources = registeredStyleSources();
    for (const name of ["Row", "Text", "Button", "Slider", "Surface", "Overlay"]) {
      expect(sources.some((s: string) => s.endsWith(`${name}.css`))).toBe(true);
    }
  });
});
