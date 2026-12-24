/**
 * builder.test.ts — every factory at least once, fluent chaining/immutability,
 * shorthand + visual-patch normalization, host-style handler ids + dispatch
 * through buildTree(), Kit surface/container resolution (pill/card/ring/bar/
 * badge, incl. upstream defaults), Surface/Overlay descriptor splits.
 *
 * Run: `bun test runtime/builder.test.ts` (from the package root:
 * `bun test runtime/` runs the whole suite).
 */

import { beforeAll, describe, expect, test } from "bun:test";
import {
  badge,
  bar,
  box,
  btn,
  card,
  circle,
  col,
  equalizer,
  fragment,
  icon,
  iconBtn,
  img,
  line,
  marquee,
  NodeBuilder,
  normalizeStyleProps,
  normalizeVisualPatch,
  overlay,
  path,
  pill,
  ring,
  row,
  segmented,
  slider,
  spacer,
  stack,
  surface,
  text,
} from "./builder.ts";
import type { UINode } from "./protocol.ts";
import { setStylesheet, setThemeCss } from "./css.ts";

beforeAll(() => {
  // Kit defaults read theme vars; make the sheet empty regardless of test order.
  setThemeCss("");
  setStylesheet("");
});

function kids(node: UINode): UINode[] {
  return (node.children ?? []) as UINode[];
}

describe("factories: every upstream factory emits its protocol node", () => {
  test("containers: row/col/stack/box/spacer", () => {
    expect(row(text("a")).build()).toMatchObject({ type: "row", children: [{ type: "text", text: "a" }] });
    expect(col(text("a")).build()).toMatchObject({ type: "column" });
    expect(stack(text("a")).build()).toMatchObject({ type: "stack" });
    expect(box(text("a")).build()).toMatchObject({ type: "box" });
    expect(spacer().flex(1).build()).toEqual({ type: "spacer", flex: 1 });
  });

  test("leaves: text/marquee/icon/circle/path/line/img/equalizer", () => {
    expect(text("count ", 42).build()).toMatchObject({ type: "text", text: "count 42" });
    expect(marquee("scrolling").build()).toMatchObject({ type: "marquee", text: "scrolling" });
    expect(icon("star.fill").size(14).build()).toMatchObject({ type: "icon", name: "star.fill", size: 14 });
    expect(circle().build()).toMatchObject({ type: "circle", size: 32 });
    expect(circle(48).build()).toMatchObject({ type: "circle", size: 48 });
    expect(path("M0 0L1 1", [0, 0, 10, 10]).stroke("accent", 2).build())
      .toMatchObject({ type: "path", d: "M0 0L1 1", viewBox: [0, 0, 10, 10], stroke: "accent", strokeWidth: 2 });
    expect(line(0, 1, 2, 3).dash([4, 2]).build())
      .toMatchObject({ type: "line", x1: 0, y1: 1, x2: 2, y2: 3, dash: [4, 2] });
    expect(img("file:///tmp/x.png").build()).toMatchObject({ type: "image", src: "file:///tmp/x.png" });
    expect(equalizer().build()).toMatchObject({ type: "equalizer", playing: true });
    expect(equalizer(false).build()).toMatchObject({ type: "equalizer", playing: false });
  });

  test("controls: btn/iconBtn/slider/segmented (addition)", () => {
    expect(btn("Go").build()).toMatchObject({ type: "button", label: "Go" });
    expect(iconBtn("play.fill").build()).toMatchObject({ type: "button", icon: "play.fill" });
    expect(slider(0.4).build()).toMatchObject({ type: "slider", value: 0.4 });
    expect(slider(0.4).fillColor("accent").track("rim").build())
      .toMatchObject({ type: "slider", value: 0.4, fillColor: "accent", trackColor: "rim" });
    expect(segmented(["a", "b"], 1).build()).toMatchObject({ type: "segmented", icons: ["a", "b"], value: 1 });
  });

  test("fragment splices children (single -> itself, many -> column wrap)", () => {
    expect(fragment(text("only")).build()).toMatchObject({ type: "text", text: "only" });
    const f = fragment(text("a"), text("b")).build();
    expect(f.type).toBe("column");
    expect(kids(f).map((c) => c.text)).toEqual(["a", "b"]);
    // nested fragment inside a row splices instead of nesting a column
    const r = row(fragment(text("a"), text("b"))).build();
    expect(kids(r).map((c) => c.text)).toEqual(["a", "b"]);
  });
});

describe("fluent API: chaining, immutability, text/children", () => {
  test("methods patch props immutably (upstream `with` semantics)", () => {
    const base = box(text("x"));
    const styled = base.pad(8).bg("ink").radius(6).w(100).h(40).flex(2).opacity(0.5).shadow().gap(4);
    expect(base.build()).toEqual({ type: "box", children: [{ type: "text", text: "x" }] });
    expect(styled.build()).toMatchObject({
      type: "box", padding: 8, background: "ink", radius: 6, width: 100, height: 40,
      flex: 2, opacity: 0.5, shadow: true, gap: 4,
    });
    expect(base.props.padding).toBeUndefined();
  });

  test("layout/typography helpers map to protocol fields", () => {
    const n = text("hi").bold().size(15).color("accent").tracking(0.5).lines(2).mono().tabular(false);
    expect(n.build()).toMatchObject({ type: "text", text: "hi", weight: "bold", size: 15, color: "accent", letterSpacing: 0.5, maxLines: 2, monospace: true, tabular: false });
    expect(text("x").semibold().build().weight).toBe("semibold");
    expect(text("x").medium().build().weight).toBe("medium");
    expect(text("x").dim().build().color).toBe("dim");
    expect(box().minW(1).maxW(2).minH(3).maxH(4).px(5).py(6).build())
      .toMatchObject({ minWidth: 1, maxWidth: 2, minHeight: 3, maxHeight: 4, paddingX: 5, paddingY: 6 });
    expect(row().center().build()).toMatchObject({ align: "center", justify: "center" });
    expect(box().id("root1").keyed(7).build()).toMatchObject({ id: "root1", key: "7" });
    expect(box().margin(3).build()).toMatchObject({ marginX: 3, marginY: 3 });
    expect(text("x").font("Inter").build().font).toBe("Inter");
  });

  test("raw string children become implicit text nodes; inherited text props divert", () => {
    const n = row("hello", text("world")).color("accent").size(20).build();
    // container divert: color/size do not sit on the row (host converter rule)
    expect(n.color).toBeUndefined();
    expect(n.size).toBeUndefined();
    const [a, b] = kids(n);
    expect(a).toMatchObject({ type: "text", text: "hello", color: "accent", size: 20, weight: "medium", tabular: true });
    expect(b).toMatchObject({ type: "text", text: "world", color: "accent", size: 20 });
    // button children flatten to label (upstream Button primitive)
    const b2 = new NodeBuilder("button", { children: ["go", 1] }).build();
    expect(b2).toMatchObject({ type: "button", label: "go1" });
    expect(b2.children).toBeUndefined();
  });

  test("cls() accumulates className (consumed by CSS, absent from the node)", () => {
    const n = box().cls("a").cls("b").build();
    expect((n as any).className).toBeUndefined();
    expect(box().cls("a").cls("b").props.className).toBe("a b");
  });
});

describe("normalization: shorthand fill + visual patches (upstream primitives.ts)", () => {
  test("normalizeStyleProps: shorthand fills only unset longhands", () => {
    expect(normalizeStyleProps({ p: 6, w: 10, bg: "ink", r: 3, class: "x" }))
      .toMatchObject({ padding: 6, width: 10, background: "ink", radius: 3, className: "x" });
    expect(normalizeStyleProps({ p: 6, padding: 99 }).padding).toBe(99);
    expect(normalizeStyleProps({ bg: "ink", background: "surface" }).background).toBe("surface");
    expect(normalizeStyleProps({ class: "a", className: "b" }).className).toBe("a b");
    // via a directly-constructed builder (fluent methods already use longhands)
    const n = new NodeBuilder("row", { p: 6, px: 2, w: 100, bg: "ink", r: 12 }).build();
    expect(n).toMatchObject({ type: "row", padding: 6, paddingX: 2, width: 100, background: "ink", radius: 12 });
  });

  test("visual patches: bg/r/x/y/rotate aliases -> protocol fields", () => {
    expect(normalizeVisualPatch({ bg: "accent", r: 8, x: 2, rotate: 45, opacity: 0.5 }))
      .toEqual({ background: "accent", radius: 8, offsetX: 2, rotation: 45, opacity: 0.5 });
    // longhand wins over alias
    expect(normalizeVisualPatch({ bg: "a", background: "b", rotate: 1, rotation: 2 }))
      .toMatchObject({ background: "b", rotation: 2 });
    const n = box()
      .hover({ bg: "accent", r: 8, x: 2 })
      .press({ rotate: 45, opacity: 0.5 })
      .enter({ y: 10, opacity: 0 })
      .exit("fade")
      .build();
    expect(n.hover).toEqual({ background: "accent", radius: 8, offsetX: 2 });
    expect(n.press).toEqual({ rotation: 45, opacity: 0.5 });
    expect(n.enter).toEqual({ offsetY: 10, opacity: 0 });
    expect(n.exit).toBe("fade");
  });
});

describe("handlers: host-style ids + dispatch through buildTree()", () => {
  test("click/scroll/change/commit/hover mint root/<path>:<tag>:<field> ids", () => {
    let clicks = 0;
    let scrolled: number | undefined;
    let changed: number | undefined;
    let committed: number | undefined;
    let hoverIn = 0;
    let hoverOut = 0;
    const tree = row(
      btn("go", () => clicks++),
      box().onScroll((v) => (scrolled = v)),
      slider(0, (v) => (changed = v), (v) => (committed = v)),
      box().onHover(() => hoverIn++, () => hoverOut++),
    ).buildTree();
    const [b, s, sl, h] = kids(tree.node);
    expect(b!.onClick).toBe("root/0/0:button:onClick");
    expect(s!.onScroll).toBe("root/0/1:box:onScroll");
    expect(sl!.onChange).toBe("root/0/2:slider:onChange");
    expect(sl!.onCommit).toBe("root/0/2:slider:onCommit");
    expect(h!.onHoverStart).toBe("root/0/3:box:onHoverStart");
    expect(h!.onHoverEnd).toBe("root/0/3:box:onHoverEnd");

    tree.handlers.get(b!.onClick!)!({ type: "onClick" });
    tree.handlers.get(s!.onScroll!)!({ value: -120 });
    tree.handlers.get(sl!.onChange!)!({ value: 0.75 });
    tree.handlers.get(sl!.onCommit!)!(0.9); // bare number also unwraps
    tree.handlers.get(h!.onHoverStart!)!({});
    tree.handlers.get(h!.onHoverEnd!)!({});
    expect(clicks).toBe(1);
    expect(scrolled).toBe(-120);
    expect(changed).toBe(0.75);
    expect(committed).toBe(0.9);
    expect(hoverIn).toBe(1);
    expect(hoverOut).toBe(1);
  });

  test("segmented onChange + fluent onChange/onCommit; absent handlers stay absent", () => {
    let idx: number | undefined;
    const seg = segmented(["a", "b", "c"], 0, (i) => (idx = i)).buildTree();
    seg.handlers.get(seg.node.onChange!)!({ value: 2 });
    expect(idx).toBe(2);
    expect(btn("x").build().onClick).toBeUndefined();
    expect(box().build().onClick).toBeUndefined();
  });
});

describe("Kit factories: pill/card surface resolution (Kit.svelte parity)", () => {
  test("pill defaults: blur hud, radius 16, border, shadow, container pad/gap/align", () => {
    const { descriptor } = pill(text("hi")).toSurfaceDescriptor("p1");
    expect(descriptor.id).toBe("p1");
    expect(descriptor.surface).toMatchObject({
      blur: "hud", shadow: true, radius: 16, borderColor: "#ffffff1c", borderWidth: 0.75,
    });
    expect(descriptor.surface?.blur).not.toBe("");
    const root = descriptor.root!;
    expect(root.type).toBe("row");
    expect(root).toMatchObject({ align: "center", paddingX: 12, paddingY: 7, gap: 8 });
    expect(kids(root)[0]).toMatchObject({ type: "text", text: "hi" });
  });

  test("pill explicit props win; glass:false omits blur; pad() overrides defaults", () => {
    const { descriptor } = pill(text("x")).glass(false).radius(24).pad(20).toSurfaceDescriptor("p2");
    expect(descriptor.surface?.blur).toBeUndefined();
    expect(descriptor.surface?.shadow).toBe(false); // resolvedBlur "" -> shadow default false
    expect(descriptor.surface?.radius).toBe(24);
    expect(descriptor.root).toMatchObject({ type: "row", padding: 20 });
    const g = pill(text("x")).glass("sidebar").toSurfaceDescriptor("p3");
    expect(g.descriptor.surface).toMatchObject({ blur: "sidebar", shadow: true });
  });

  test("pill build() returns the container node (surface spec lives on descriptor)", () => {
    const n = pill(text("hi")).build();
    expect(n.type).toBe("row");
    expect(n).toMatchObject({ paddingX: 12, paddingY: 7, gap: 8, align: "center" });
  });

  test("card defaults: padding 14 column, title/subtitle/icon header row", () => {
    const { descriptor } = card(text("body")).title("T", "S").icon("star.fill").toSurfaceDescriptor("c1");
    expect(descriptor.surface).toMatchObject({ blur: "hud", radius: 16 });
    const root = descriptor.root!;
    expect(root.type).toBe("column");
    expect(root.padding).toBe(14);
    const [header, bodyText] = kids(root);
    expect(header).toMatchObject({ type: "row", align: "center", gap: 6 });
    const [ic, t, s] = kids(header!);
    expect(ic).toMatchObject({ type: "icon", name: "star.fill", size: 13, color: "#34d399" });
    expect(t).toMatchObject({ type: "text", text: "T", size: 13, weight: "semibold", color: "primary" });
    expect((t as any).className).toBeUndefined();
    expect(s).toMatchObject({ type: "text", text: "S", size: 11, color: "dim" });
    expect(bodyText).toMatchObject({ type: "text", text: "body" });
    // no title/icon/subtitle -> no header row
    const plain = card(text("only")).build();
    expect(kids(plain)).toHaveLength(1);
  });

  test("ring: defaults (36, accent stroke, track, 3.5, snappy), clamp, label stack", () => {
    expect(ring(0.5).build()).toMatchObject({
      type: "circle", size: 36, stroke: "#34d399", trackColor: "#ffffff22", strokeWidth: 3.5, progress: 0.5, spring: "snappy",
    });
    expect(ring(2).build().progress).toBe(1);
    expect(ring(-1).build().progress).toBe(0);
    expect(ring(0.25).stroke("accent").track("rim").size(48).build())
      .toMatchObject({ type: "circle", stroke: "accent", trackColor: "rim", size: 48, progress: 0.25 });
    const labelled = ring(0.5, "50%").build();
    expect(labelled).toMatchObject({ type: "stack", width: 36, height: 36 });
    const [c, t] = kids(labelled);
    expect(c).toMatchObject({ type: "circle", progress: 0.5 });
    // labelSize default: max(9, round(36 * 0.28)) = 10
    expect(t).toMatchObject({ type: "text", text: "50%", size: 10, weight: "bold", tabular: true });
  });

  test("bar: defaults (140x6, track, radius h/2, fill min-width rule)", () => {
    const b = bar(0.5).build();
    expect(b).toMatchObject({ type: "box", width: 140, height: 6, background: "#ffffff22", radius: 3, clip: true });
    const [fill] = kids(b);
    expect(fill).toMatchObject({ type: "box", width: 70, height: 6, background: "#34d399", radius: 3, spring: "snappy" });
    expect(bar(0).build().children![0]!.width).toBe(0);
    expect(bar(0.01).build().children![0]!.width).toBe(6); // max(h, round(w*v))
    expect(bar(1).color("accent").h(10).w(100).radius(2).build())
      .toMatchObject({ width: 100, height: 10, radius: 2, children: [{ width: 100, background: "accent" }] });
  });

  test("badge: defaults (bg #ffffff14, radius 999, pad 8/3, gap 4) + icon child", () => {
    const b = badge("new").build();
    expect(b).toMatchObject({ type: "row", align: "center", gap: 4, paddingX: 8, paddingY: 3, background: "#ffffff14", radius: 999 });
    expect(b.color).toBeUndefined(); // diverted to children by the host rule
    expect(kids(b)[0]).toMatchObject({ type: "text", text: "new", color: "#34d399" });
    const withIcon = badge(text("x"), "bell.fill").build();
    expect(kids(withIcon)[0]).toMatchObject({ type: "icon", name: "bell.fill", size: 11, color: "#34d399" });
    expect(kids(withIcon)[1]).toMatchObject({ type: "text", text: "x" });
  });
});

describe("surface / overlay builders", () => {
  test("surface: at/glass normalization into descriptor, container props wrap root", () => {
    const { descriptor } = surface(text("hi")).id("s1").at("top-right").glass(true).pad(8).toSurfaceDescriptor();
    expect(descriptor.id).toBe("s1");
    expect(descriptor.surface).toMatchObject({ anchor: "top-right", blur: "hud", shadow: true });
    expect(descriptor.root).toMatchObject({ type: "column", padding: 8, children: [{ type: "text", text: "hi" }] });
    const placed = surface(text("x")).at([24, 12]).glass(false).toSurfaceDescriptor("s2");
    expect(placed.descriptor.surface).toMatchObject({ x: 24, y: 12 });
    expect(placed.descriptor.surface?.blur).toBeUndefined();
    expect(() => surface().at("top-rigth" as any).build()).toThrow(`"top-rigth" isn't a position`);
    expect(() => surface().at("top-rigth" as any).toSurfaceDescriptor()).toThrow(`"top-rigth" isn't a position`);
  });

  test("surface onClickOutside registers on the descriptor with a host-style id", () => {
    let outside = 0;
    const { descriptor, handlers } = surface(text("x")).onClickOutside(() => outside++).toSurfaceDescriptor("s3");
    expect(descriptor.surface?.onClickOutside).toBe("root/0:surface:onClickOutside");
    handlers.get(descriptor.surface!.onClickOutside!)!({});
    expect(outside).toBe(1);
  });

  test("overlay: fullscreen defaults (clickThrough, level overlay, clear, radius 0)", () => {
    const { descriptor } = overlay(text("x")).toSurfaceDescriptor("ov");
    expect(descriptor.surface).toMatchObject({
      fullscreen: true, clickThrough: true, level: "overlay", background: "clear", radius: 0,
    });
    const explicit = overlay(text("x")).clickThrough(false).level("floating").build();
    expect(explicit).toMatchObject({ type: "text", text: "x" }); // build() = inner root only
    const d2 = overlay(text("x")).clickThrough(false).toSurfaceDescriptor("ov2");
    expect(d2.descriptor.surface?.clickThrough).toBe(false);
  });

  test("plain builder toSurfaceDescriptor wraps an empty-spec surface", () => {
    const { descriptor } = row(text("hi")).toSurfaceDescriptor("plain");
    expect(descriptor).toMatchObject({ kind: "surface", id: "plain", surface: {}, root: { type: "row" } });
  });
});
