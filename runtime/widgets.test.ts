/**
 * Widgets registry + component (Task S): setWidgets/getWidgets round-trip,
 * the Pill frame (surface id = widget name, the Themes precedent for
 * upstream's widget-scope), WidgetProblem cards for load problems (same
 * shape as Themes.svelte's snippet), a throwing widget falling back to its
 * problem card via <svelte:boundary> while siblings still render, and
 * transport forwarding to widget components.
 *
 * Run: `bun test runtime/widgets.test.ts`
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (see components.test.ts)
import "./plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "./host/index.ts";
import type { RuntimeMessage, UINode } from "./protocol.ts";
import { getWidgets, setWidgets, type LoadedWidget } from "./widgets.ts";

let Widgets: any;
const probes: Record<string, any> = {};
const scratch = mkdtempSync(join(tmpdir(), "quickzsh-svelte-widgets-test-"));

async function loadProbe(name: string, source: string): Promise<any> {
  const file = join(scratch, `${name}.svelte`);
  writeFileSync(file, source);
  probes[name] = (await import(file)).default;
  return probes[name];
}

beforeAll(async () => {
  Widgets = (await import(join(import.meta.dir, "widgets.svelte"))).default;
  expect(typeof Widgets).toBe("function");
  const Text = join(import.meta.dir, "primitives/Text.svelte");
  await loadProbe("GoodWidget", `<script>import Text from ${JSON.stringify(Text)};</script><Text>good widget</Text>`);
  await loadProbe("ThrowsWidget", `<script>throw new Error("widget exploded");</script><text>never</text>`);
  const Surface = join(import.meta.dir, "primitives/Surface.svelte");
  await loadProbe(
    "SelfSurfWidget",
    `<script>import Surface from ${JSON.stringify(Surface)};import Text from ${JSON.stringify(Text)};</script><Surface id="own-widget" radius={5}><Text>self widget</Text></Surface>`,
  );
  await loadProbe(
    "TransportWidget",
    `<script>import Text from ${JSON.stringify(Text)}; let { transport = undefined } = $props(); globalThis.__qzWidgetTransport = transport ? "yes" : "no";</script><Text>transport widget</Text>`,
  );
});

const hosts: { unmount(): void }[] = [];

function mountWidgets(props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "widgets-test" });
  hosts.push(host);
  host.mount(Widgets, props);
  return { host, messages, surfaces: () => host.surfaces() };
}

function findNode(node: UINode | undefined, predicate: (n: UINode) => boolean): UINode | undefined {
  if (!node) return undefined;
  if (predicate(node)) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, predicate);
    if (hit) return hit;
  }
  return undefined;
}

const hasText = (node: UINode | undefined, text: string) =>
  findNode(node, (n) => n.text === text) !== undefined;

afterEach(() => {
  // Unmount every host: live Widgets instances share the registry store and
  // would re-render on the next setWidgets (e.g. re-running the transport
  // probe with no transport of their own).
  for (const host of hosts.splice(0)) {
    try {
      host.unmount();
    } catch {
      /* already gone */
    }
  }
  setWidgets([]);
  (globalThis as any).__qzWidgetTransport = undefined;
});

describe("widgets registry", () => {
  test("setWidgets/getWidgets round-trip replaces the whole list", () => {
    const loaded: LoadedWidget[] = [
      { name: "alpha", Component: probes.GoodWidget },
      { name: "broken", problem: "Line 3: nope" },
    ];
    setWidgets(loaded);
    expect(getWidgets()).toEqual(loaded);
    setWidgets([]);
    expect(getWidgets()).toEqual([]);
  });
});

describe("Widgets component", () => {
  test("renders each loaded widget inside a Pill frame (surface id = widget name)", () => {
    setWidgets([{ name: "good", Component: probes.GoodWidget }]);
    const { surfaces } = mountWidgets();
    expect(surfaces().map((s) => s.id)).toEqual(["good"]);
    expect(hasText(surfaces()[0]!.root, "good widget")).toBe(true);
    // Pill defaults (Kit): hud blur surface + row container padding.
    expect(surfaces()[0]!.surface).toMatchObject({ blur: "hud", radius: 16 });
    expect(surfaces()[0]!.root).toMatchObject({ type: "row", paddingX: 12 });
  });

  test("Fix 2: a self-surfacing widget yields exactly its own surface, no Pill duplicate", () => {
    setWidgets([{ name: "selfy", Component: probes.SelfSurfWidget }]);
    const { surfaces } = mountWidgets();
    expect(surfaces().map((s) => s.id)).toEqual(["own-widget"]);
    expect(surfaces()[0]!.surface).toMatchObject({ radius: 5 });
    expect(surfaces()[0]!.surface?.blur).toBeUndefined();
    expect(hasText(surfaces()[0]!.root, "self widget")).toBe(true);
  });

  test("a load problem renders its WidgetProblem card (Themes-identical shape)", () => {
    setWidgets([
      { name: "good", Component: probes.GoodWidget },
      { name: "broken", problem: "Line 3: nope" },
    ]);
    const { surfaces } = mountWidgets();
    const ids = surfaces().map((s) => s.id);
    expect(ids).toContain("good");
    expect(ids).toContain("broken-problem");
    const problem = surfaces().find((s) => s.id === "broken-problem")!;
    expect(problem.surface).toMatchObject({ anchor: "bottom-right", level: "overlay" });
    expect(findNode(problem.root, (n) => n.name === "exclamationmark.triangle.fill")).toBeDefined();
    expect(hasText(problem.root, "broken")).toBe(true);
    expect(hasText(problem.root, "Line 3: nope")).toBe(true);
  });

  test("a throwing widget falls back to its problem card; siblings still render", () => {
    setWidgets([
      { name: "good", Component: probes.GoodWidget },
      { name: "throws", Component: probes.ThrowsWidget },
    ]);
    const { surfaces } = mountWidgets();
    expect(hasText(surfaces().find((s) => s.id === "good")!.root, "good widget")).toBe(true);
    const problem = surfaces().find((s) => s.id === "throws-problem");
    expect(problem).toBeDefined();
    expect(hasText(problem!.root, "widget exploded")).toBe(true);
  });

  test("transport is forwarded to widget components", () => {
    setWidgets([{ name: "transporty", Component: probes.TransportWidget }]);
    const listeners = new Set<(m: any) => void>();
    const transport = {
      send: (_m: RuntimeMessage) => {},
      onSystem: (l: (m: any) => void) => {
        listeners.add(l);
        return () => {
          listeners.delete(l);
        };
      },
    };
    mountWidgets({ transport });
    expect((globalThis as any).__qzWidgetTransport).toBe("yes");
  });

  test("no widgets: renders nothing, does not throw", () => {
    setWidgets([]);
    const { surfaces } = mountWidgets();
    // Only the host's own root surface (id widgets-test, no root node).
    expect(surfaces().some((s) => s.root)).toBe(false);
  });
});
