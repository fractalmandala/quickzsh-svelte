/**
 * Kit + Themes picker: mounts each through Task B's host with fake
 * themes/transport and asserts the emitted protocol tree — Pill/Card
 * surface defaults + header, Ring/Bar/Badge math, the picker's theme
 * cards/selection/check, control commands (list/choose/next/… returns +
 * state file), hotkey open/move/choose, the not-yet-installed problem
 * cards, and a throwing theme falling back to its WidgetProblem card.
 *
 * Run: `bun test runtime/components/components.test.ts`
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setThemeCss } from "../css.ts";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (Task K: Shell/FloatBar import .svelte.ts)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index.ts";
import type { RuntimeMessage, UINode } from "../protocol.ts";
import { getMenuBar, setMenuBar } from "../registries.ts";
import {
  EMPTY_WINDOW_MANAGER_STATE,
  registerWindowManager,
  setWindowManager,
  unregisterWindowManager,
  type WindowManagerConnector,
  type WindowManagerState,
} from "../wm/index.ts";
import type { Theme } from "./index.ts";

// Dynamic imports, like primitives.test.ts: under `bun test` a static
// `.svelte` import (including via the static barrel import) resolves to
// the file path string, not the component — the barrel is loaded here,
// after the plugin, from beforeAll.
let Kit: any;
let Themes: any;
let dispatchControl: any;
let dispatchHotkey: any;
let setThemes: any;
const probes: Record<string, any> = {};

const scratch = mkdtempSync(join(tmpdir(), "quickzsh-svelte-components-test-"));

async function loadProbe(name: string, source: string): Promise<any> {
  const file = join(scratch, `${name}.svelte`);
  writeFileSync(file, source);
  probes[name] = (await import(file)).default;
  return probes[name];
}

beforeAll(async () => {
  const barrel: any = await import(join(import.meta.dir, "index.ts"));
  dispatchControl = barrel.dispatchControl;
  dispatchHotkey = barrel.dispatchHotkey;
  setThemes = barrel.setThemes;
  Kit = barrel.Kit;
  Themes = barrel.Themes;
  expect(typeof Kit).toBe("function");
  expect(typeof Themes).toBe("function");

  const P = (n: string) => join(import.meta.dir, "../primitives", `${n}.svelte`);
  const K = join(import.meta.dir, "Kit.svelte");

  await loadProbe(
    "KitProbe",
    `<script>
       import Kit from ${JSON.stringify(K)};
       import Text from ${JSON.stringify(P("Text"))};
       let { kind, ...rest } = $props();
     </script>
     <Kit {kind} {...rest}><Text>inside</Text></Kit>`,
  );
  await loadProbe(
    "AlphaTheme",
    `<script>import Text from ${JSON.stringify(P("Text"))};</script><Text>Alpha theme</Text>`,
  );
  await loadProbe(
    "BetaTheme",
    `<script>import Text from ${JSON.stringify(P("Text"))};</script><Text>Beta theme</Text>`,
  );
  await loadProbe("ThrowsTheme", `<script>throw new Error("oops");</script><text>never</text>`);
  await loadProbe(
    "SelfSurfTheme",
    `<script>import Surface from ${JSON.stringify(P("Surface"))};import Text from ${JSON.stringify(P("Text"))};</script><Surface id="alpha-own" radius={7}><Text>Alpha own surface</Text></Surface>`,
  );

  // Task K: Shell (menuBarIcon + fullscreen sync) and the float example
  // theme (FloatBar, mounted through Themes below).
  probes.Shell = (await import(join(import.meta.dir, "../primitives/Shell.svelte"))).default;
  probes.FloatTheme = (await import(join(import.meta.dir, "../../examples/themes/float.svelte"))).default;
  expect(typeof probes.Shell).toBe("function");
  expect(typeof probes.FloatTheme).toBe("function");
});

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "comp" });
  host.mount(component, props);
  return { host, messages, tree: host.tree()!, surfaces: host.surfaces() };
}

function fakeTransport(messages: RuntimeMessage[]) {
  const listeners = new Set<(m: any) => void>();
  return {
    sent: messages,
    send: (m: RuntimeMessage) => messages.push(m),
    onSystem: (l: (m: any) => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    emit: (m: any) => {
      for (const l of [...listeners]) l(m);
    },
  };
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

const stateFile = join(scratch, "nested", "active-theme");

/** Let $state/$effect updates render (dispatch bypasses host.dispatch's flushSync). */
const tick = async () => { await Bun.sleep(0); await Bun.sleep(0); };

afterEach(() => {
  setThemes([]);
  setThemeCss("");
  setMenuBar({ menuBarIcon: true, themes: [] });
  setWindowManager(null);
  rmSync(stateFile, { recursive: true, force: true });
});

describe("Kit", () => {
  test("Pill: surface defaults (blur hud, radius 16, border) + row padding/gap/align", () => {
    const { surfaces, tree } = mount(probes.KitProbe, { kind: "pill" });
    expect(surfaces[0]!.surface).toMatchObject({ blur: "hud", shadow: true, radius: 16, borderColor: "#ffffff1c", borderWidth: 0.75 });
    expect(tree).toMatchObject({ type: "row", paddingX: 12, paddingY: 7, gap: 8, align: "center" });
    expect(hasText(tree, "inside")).toBe(true);
  });

  test("Pill: explicit props win; glass=false drops blur; p shorthand fills container", () => {
    const { surfaces, tree } = mount(probes.KitProbe, { kind: "pill", glass: false, radius: 24, padding: 4 });
    expect(surfaces[0]!.surface?.blur).toBeUndefined();
    expect(surfaces[0]!.surface).toMatchObject({ radius: 24, shadow: false });
    expect(tree).toMatchObject({ padding: 4 });
  });

  test("Card: header row (icon/title/subtitle), card padding 14 defaults", () => {
    const { surfaces, tree } = mount(probes.KitProbe, {
      kind: "card",
      title: "Battery",
      subtitle: "87%",
      icon: "battery.100",
      id: "my-card",
    });
    expect(surfaces[0]!.id).toBe("my-card");
    expect(tree.type).toBe("column");
    expect(tree).toMatchObject({ padding: 14 });
    expect(findNode(tree, (n) => n.name === "battery.100")).toMatchObject({ size: 13, color: "#34d399" });
    expect(findNode(tree, (n) => n.text === "Battery")).toMatchObject({ size: 13, weight: "semibold" });
    expect(findNode(tree, (n) => n.text === "87%")).toMatchObject({ size: 11 });
    expect(hasText(tree, "inside")).toBe(true);
  });

  test("Ring: clamped progress, no label -> bare circle; label -> stack with bold text", () => {
    const bare = mount(probes.KitProbe, { kind: "ring", value: 1.7 });
    expect(bare.tree).toMatchObject({ type: "circle", size: 36, progress: 1, strokeWidth: 3.5, trackColor: "#ffffff22", spring: "snappy" });

    const labelled = mount(probes.KitProbe, { kind: "ring", value: 0.5, size: 40, label: "50%" });
    expect(labelled.tree).toMatchObject({ type: "stack", width: 40, height: 40 });
    expect(findNode(labelled.tree, (n) => n.text === "50%")).toMatchObject({ type: "text", weight: "bold", size: 11 });
  });

  test("Bar: fill width = max(h, round(w*value)), clamped; track + radius defaults", () => {
    const { tree } = mount(probes.KitProbe, { kind: "bar", value: 0.5 });
    expect(tree).toMatchObject({ type: "box", width: 140, height: 6, background: "#ffffff22", radius: 3, clip: true });
    expect(tree.children![0]).toMatchObject({ type: "box", width: 70, height: 6, background: "#34d399", spring: "snappy" });

    const empty = mount(probes.KitProbe, { kind: "bar", value: 0 });
    expect(empty.tree.children![0]!.width).toBe(0);
  });

  test("Badge: defaults (bg #ffffff14, radius 999, gap 4, pad 8/3) + icon", () => {
    const { tree } = mount(probes.KitProbe, { kind: "badge", icon: "star.fill" });
    expect(tree).toMatchObject({ type: "row", background: "#ffffff14", radius: 999, gap: 4, paddingX: 8, paddingY: 3, align: "center" });
    expect(findNode(tree, (n) => n.name === "star.fill")).toMatchObject({ size: 11 });
    expect(hasText(tree, "inside")).toBe(true);
  });
});

describe("Themes", () => {
  const alpha = (): Theme => ({ id: "alpha", Component: probes.AlphaTheme, summary: "First theme" });
  const beta = (): Theme => ({ id: "beta", Component: probes.BetaTheme, summary: "Second", preview: "/tmp/beta.png" });

  function mountThemes(themes: Theme[], props: Record<string, any> = {}, problems: any[] = []) {
    setThemes(themes, problems);
    const messages: RuntimeMessage[] = [];
    const transport = fakeTransport(messages);
    const host = createHost({ send: (m) => messages.push(m) }, { id: "shell" });
    host.mount(Themes, { stateFile, transport, ...props });
    return { host, messages, transport, surfaces: () => host.surfaces() };
  }

  test("renders the initial theme inside a Pill frame (surface id = theme id)", () => {
    const { surfaces } = mountThemes([alpha(), beta()], { initial: "alpha" });
    expect(surfaces().map((s) => s.id)).toEqual(["alpha"]);
    expect(hasText(surfaces()[0]!.root, "Alpha theme")).toBe(true);
  });

  test("Fix 2: a self-surfacing theme yields exactly its own surface, no Pill duplicate", () => {
    const own: Theme = { id: "alpha", Component: probes.SelfSurfTheme };
    const { surfaces } = mountThemes([own], { initial: "alpha" });
    expect(surfaces().map((s) => s.id)).toEqual(["alpha-own"]);
    expect(surfaces()[0]!.surface).toMatchObject({ radius: 7 });
    expect(surfaces()[0]!.surface?.blur).toBeUndefined();
    expect(hasText(surfaces()[0]!.root, "Alpha own surface")).toBe(true);
  });

  test("prop-less theme still mounts when Themes forwards transport (Task K)", () => {
    // AlphaTheme declares no props at all; the forwarded `transport` prop
    // must be ignored harmlessly, not break the mount.
    const { surfaces, messages } = mountThemes([alpha()], { initial: "alpha" });
    expect(hasText(surfaces()[0]!.root, "Alpha theme")).toBe(true);
    expect(messages.some((m) => m.type === "log")).toBe(false);
  });

  test("FloatBar mounted through Themes receives transport, battery updates from a fake system message (Task K)", async () => {
    const floatTheme: Theme = { id: "float", Component: probes.FloatTheme };
    const { host, transport, surfaces } = mountThemes([floatTheme], { initial: "float" });
    try {
      await tick();
      host.flush();
      const anySurfaceHas = (text: string) => surfaces().some((s) => hasText(s.root, text));
      expect(anySurfaceHas("100%")).toBe(true); // battery hook default, via forwarded transport
      expect(transport.sent.some((m) => m.type === "subscribe" && (m as any).topics.includes("battery"))).toBe(true);

      transport.emit({
        type: "system",
        topic: "battery",
        data: { battery: { percent: 42, charging: false, pluggedIn: false, lowPowerMode: false, hasBattery: true } },
      });
      await tick();
      host.flush();
      expect(anySurfaceHas("42%")).toBe(true);
    } finally {
      host.unmount();
    }
  });

  test("control: list marks active; choose/switch persist to the state file", async () => {
    const { host, surfaces } = mountThemes([alpha(), beta()], { initial: "alpha" });
    expect(dispatchControl("themes", ["list"])).toContain("* alpha — Alpha (First theme)");
    expect(dispatchControl("themes", ["beta"])).toBe("beta");
    await tick();
    host.flush();
    expect(readFileSync(stateFile, "utf8")).toBe("beta");
    expect(hasText(surfaces().find((s) => s.id === "beta")!.root, "Beta theme")).toBe(true);
    expect(dispatchControl("themes", ["bogus"])).toBe("usage: quickzsh-svelte theme [toggle|open|close|previous|next|choose|list|alpha|beta]");
    expect(dispatchControl("themes", ["choose"])).toBe("picker is closed");
  });

  test("picker: hotkey opens, cards show name/summary/preview/check, click switches + closes", async () => {
    const { host, messages, surfaces } = mountThemes([alpha(), beta()], { initial: "alpha", hotkey: "alt+p" });
    expect(messages.filter((m) => m.type === "hotkeys")).toContainEqual({ type: "hotkeys", hotkeys: ["alt+p"] });
    expect(messages.filter((m) => m.type === "menuBar")).toContainEqual({
      type: "menuBar",
      menuBarIcon: true,
      themes: [
        { id: "alpha", name: "Alpha", active: true },
        { id: "beta", name: "Beta", active: false },
      ],
    });

    expect(dispatchHotkey("alt+p")).toBe(true);
    await tick();
    host.flush();
    const picker = surfaces().find((s) => s.id === "themes")!;
    expect(picker.surface).toMatchObject({ anchor: "center", level: "overlay", background: "#16181cf0", radius: 24, rememberPosition: false });
    expect(hasText(picker.root, "Alpha")).toBe(true);
    expect(hasText(picker.root, "First theme")).toBe(true);
    expect(hasText(picker.root, "Beta")).toBe(true);
    expect(findNode(picker.root, (n) => n.src === "/tmp/beta.png")).toBeDefined();
    expect(findNode(picker.root, (n) => n.name === "rectangle.stack")).toBeDefined();
    expect(findNode(picker.root, (n) => n.name === "checkmark")).toBeDefined();
    expect(messages.filter((m) => m.type === "hotkeys").at(-1)).toEqual({
      type: "hotkeys",
      hotkeys: ["alt+p", "escape", "h", "l", "left", "return", "right"],
    });

    // right + return chooses beta, writes the state file, closes the picker
    expect(dispatchHotkey("right")).toBe(true);
    await tick();
    host.flush();
    expect(dispatchHotkey("return")).toBe(true);
    await tick();
    host.flush();
    expect(readFileSync(stateFile, "utf8")).toBe("beta");
    expect(surfaces().some((s) => s.id === "themes")).toBe(false);
    expect(hasText(surfaces().find((s) => s.id === "beta")!.root, "Beta theme")).toBe(true);

    // Reopen (hotkey resets selection to current) and click the Alpha card.
    dispatchHotkey("alt+p");
    await tick();
    host.flush();
    const picker2 = surfaces().find((s) => s.id === "themes")!;
    const card = findNode(picker2.root, (n) => Boolean(n.onClick) && hasText(n, "Alpha"))!;
    expect(host.dispatch(card.onClick!)).toBe(true);
    await tick();
    host.flush();
    expect(readFileSync(stateFile, "utf8")).toBe("alpha");
    expect(surfaces().some((s) => s.id === "themes")).toBe(false);
  });

  test("empty themes: picker says so, choose is a no-op string", async () => {
    const { host, surfaces } = mountThemes([], { hotkey: "alt+p" });
    dispatchHotkey("alt+p");
    await tick();
    host.flush();
    const picker = surfaces().find((s) => s.id === "themes")!;
    expect(findNode(picker.root, (n) => n.text?.startsWith("No themes yet") ?? false)).toBeDefined();
    expect(dispatchControl("themes", ["choose"])).toBe("no themes");
  });

  test("load problems render WidgetProblem cards beside the working theme", () => {
    const { surfaces } = mountThemes([alpha()], { initial: "alpha" }, [{ id: "broken", problem: "Line 3" }]);
    const ids = surfaces().map((s) => s.id);
    expect(ids).toContain("broken-problem");
    const problem = surfaces().find((s) => s.id === "broken-problem")!;
    expect(findNode(problem.root, (n) => n.name === "exclamationmark.triangle.fill")).toBeDefined();
    expect(hasText(problem.root, "broken")).toBe(true);
    expect(hasText(problem.root, "Line 3")).toBe(true);
    expect(dispatchControl("themes", ["list"])).toContain("* alpha — Alpha");
  });

  test("a throwing theme falls back to its problem card (widget-scope isolation)", () => {
    const bad: Theme = { id: "throws", Component: probes.ThrowsTheme };
    const { surfaces, messages } = mountThemes([bad], { initial: "throws" });
    const problem = surfaces().find((s) => s.id === "throws-problem");
    expect(problem).toBeDefined();
    expect(hasText(problem!.root, "oops")).toBe(true);
    expect(messages.some((m) => m.type === "log" && (m as any).message.includes("Widget 'throws' failed"))).toBe(true);
  });

  test("theme css applies while active and clears on switch", async () => {
    const styled: Theme = { ...alpha(), css: ":root { --accent: #89b4fa; }" };
    mountThemes([styled, beta()], { initial: "alpha" });
    const { getThemeVar } = require("../css.ts") as typeof import("../css.ts");
    expect(getThemeVar("--accent", "")).toBe("#89b4fa");
    dispatchControl("themes", ["beta"]);
    await tick();
    expect(getThemeVar("--accent", "")).toBe("");
  });
});

describe("Shell (Task K: menuBarIcon + fullscreen sync)", () => {
  function makeMockConnector(id: string, initial: WindowManagerState) {
    let state = initial;
    const listeners = new Set<(next: WindowManagerState) => void>();
    const connector: WindowManagerConnector = {
      id,
      name: id,
      isAvailable: () => true,
      getState: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        listener(state);
        return () => {
          listeners.delete(listener);
        };
      },
      focusWorkspace: () => {},
    };
    return {
      connector,
      listenerCount: () => listeners.size,
      push: (next: WindowManagerState) => {
        state = next;
        for (const l of [...listeners]) l(state);
      },
    };
  }

  test("menuBarIcon=false writes the registry; fullscreen sync starts on mount and stops (sends false) on unmount", async () => {
    const custom = makeMockConnector("qz-shell-test", { ...EMPTY_WINDOW_MANAGER_STATE, connected: true });
    registerWindowManager(custom.connector);
    setWindowManager(custom.connector.id);
    const sent: RuntimeMessage[] = [];
    const transport = fakeTransport(sent);
    const { host } = mount(probes.Shell, { menuBarIcon: false, transport });
    try {
      await tick();
      expect(getMenuBar().menuBarIcon).toBe(false);
      expect(custom.listenerCount()).toBeGreaterThanOrEqual(1); // fullscreen sync subscribed

      custom.push({ ...EMPTY_WINDOW_MANAGER_STATE, connected: true, fullscreen: true });
      expect(sent.filter((m) => m.type === "fullscreen")).toEqual([{ type: "fullscreen", fullscreen: true }]);
      custom.push({ ...EMPTY_WINDOW_MANAGER_STATE, connected: true, fullscreen: true });
      expect(sent.filter((m) => m.type === "fullscreen")).toHaveLength(1); // deduped

      host.unmount();
      expect(sent.filter((m) => m.type === "fullscreen")).toEqual([
        { type: "fullscreen", fullscreen: true },
        { type: "fullscreen", fullscreen: false },
      ]); // $effect cleanup mirrors upstream unmount
      // Detached: further connector pushes no longer reach our transport.
      // (Not an absolute listenerCount assertion: in the full-suite run a
      // Shell mounted by primitives.test.ts — never unmounted, no-op
      // transport — shares this connector subscription via subscribeConnector.)
      custom.push({ ...EMPTY_WINDOW_MANAGER_STATE, connected: true, fullscreen: true });
      expect(sent.filter((m) => m.type === "fullscreen")).toHaveLength(2);
    } finally {
      try {
        host.unmount();
      } catch {
        /* already unmounted */
      }
      unregisterWindowManager(custom.connector.id);
      setWindowManager(null);
      setMenuBar({ menuBarIcon: true });
    }
  });

  test("no transport: menuBarIcon still writes the registry, mount/unmount do not throw", async () => {
    const { host } = mount(probes.Shell, { menuBarIcon: false });
    await tick();
    expect(getMenuBar().menuBarIcon).toBe(false);
    host.unmount();
  });
});
