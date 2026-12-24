/**
 * Welcome guide (Task S): the progress logic (`readProgress`/`isOwnTheme`,
 * exported from Welcome.svelte's module script) driven with temp config +
 * state dirs — upstream's own seams (`file` location derives configDir;
 * the `stateDir` prop) — and the mounted card: step rows, the open-step
 * click, Skip → "Good to know", done-count by colour, and the 1s-style
 * poll (pollMs seam) picking up a moved card.
 *
 * State paths are upstream's on purpose: these tests inject temp dirs via
 * `stateDir`/`file` props and never touch the real
 * `~/Library/Application Support/quickzsh-svelte`.
 *
 * Run: `bun test runtime/parts/welcome.test.ts`
 * (`--preload ./runtime/hooks/hooks-preload.ts` also works.)
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (see float.test.ts)
import "../plugin"; // register the Bun plugin before any .svelte import
import { createHost } from "../host/index.ts";
import type { RuntimeMessage, UINode } from "../protocol.ts";

let Welcome: any;
let readProgress: any;
let isOwnTheme: any;
let SHIPPED_THEMES: any;
let STARTING_COLOR: any;

beforeEach(async () => {
  if (!Welcome) {
    const mod: any = await import("./Welcome.svelte");
    Welcome = mod.default;
    readProgress = mod.readProgress;
    isOwnTheme = mod.isOwnTheme;
    SHIPPED_THEMES = mod.SHIPPED_THEMES;
    STARTING_COLOR = mod.STARTING_COLOR;
    expect(typeof Welcome).toBe("function");
    expect(typeof readProgress).toBe("function");
  }
});

const hosts: { unmount(): void }[] = [];
afterAll(() => {
  for (const h of hosts) h.unmount();
});

/** A temp config tree: <root>/config/{widgets/welcome.svelte,themes/} + <root>/state/. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "qz-welcome-test-"));
  const configDir = join(root, "config");
  const stateDir = join(root, "state");
  const widgetsDir = join(configDir, "widgets");
  const themesDir = join(configDir, "themes");
  mkdirSync(widgetsDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  const file = join(widgetsDir, "welcome.svelte");
  writeFileSync(file, "<!-- welcome widget -->\n");
  return { root, configDir, stateDir, widgetsDir, themesDir, file };
}

function mountWelcome(props: Record<string, any>) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "welcome-test" });
  hosts.push(host);
  host.mount(Welcome, props);
  return { host, messages, surfaces: () => host.surfaces(), tree: () => host.tree()! };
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

/** Node carrying an onClick whose subtree contains `text` (a step row / button). */
function clickableWith(node: UINode | undefined, text: string): UINode | undefined {
  if (!node) return undefined;
  if (node.onClick && hasText(node, text)) return node;
  for (const child of node.children ?? []) {
    const hit = clickableWith(child, text);
    if (hit) return hit;
  }
  return undefined;
}

async function tick() {
  await Bun.sleep(0);
  await Bun.sleep(0);
}

describe("readProgress / isOwnTheme (temp dirs)", () => {
  test("empty setup: nothing done", () => {
    const f = fixture();
    expect(readProgress(f.configDir, f.stateDir, "welcome")).toEqual({
      choseTheme: false,
      madeTheme: false,
      movedCard: false,
    });
    rmSync(f.root, { recursive: true, force: true });
  });

  test("active-theme file → choseTheme; positions.json key → movedCard", () => {
    const f = fixture();
    writeFileSync(join(f.stateDir, "active-theme"), "float");
    writeFileSync(join(f.stateDir, "positions.json"), JSON.stringify({ other: {} }));
    expect(readProgress(f.configDir, f.stateDir, "welcome").movedCard).toBe(false);
    writeFileSync(join(f.stateDir, "positions.json"), JSON.stringify({ welcome: { x: 10, y: 20 } }));
    const progress = readProgress(f.configDir, f.stateDir, "welcome");
    expect(progress.choseTheme).toBe(true);
    expect(progress.movedCard).toBe(true);
    rmSync(f.root, { recursive: true, force: true });
  });

  test("isOwnTheme: shipped stems, dot/underscore, ext rules, unedited copy", () => {
    const f = fixture();
    mkdirSync(f.themesDir, { recursive: true });
    const taskbar = "<!-- taskbar theme -->\n";
    writeFileSync(join(f.themesDir, "taskbar.svelte"), taskbar);

    expect(SHIPPED_THEMES).toEqual(["home", "float", "taskbar", "workspace-dock"]);
    expect(isOwnTheme(f.themesDir, "home.svelte")).toBe(false);
    expect(isOwnTheme(f.themesDir, "float.svelte")).toBe(false);
    expect(isOwnTheme(f.themesDir, "_mine.svelte")).toBe(false);
    expect(isOwnTheme(f.themesDir, ".hidden.svelte")).toBe(false);
    expect(isOwnTheme(f.themesDir, "README.md")).toBe(false); // .svelte-adjusted ext logic
    // Unedited copy of taskbar.svelte does not count; an edited one does.
    writeFileSync(join(f.themesDir, "mybar.svelte"), taskbar);
    expect(isOwnTheme(f.themesDir, "mybar.svelte")).toBe(false);
    expect(readProgress(f.configDir, f.stateDir, "welcome").madeTheme).toBe(false);
    writeFileSync(join(f.themesDir, "mybar.svelte"), `${taskbar}<!-- tweaked -->\n`);
    expect(isOwnTheme(f.themesDir, "mybar.svelte")).toBe(true);
    expect(readProgress(f.configDir, f.stateDir, "welcome").madeTheme).toBe(true);
    // Extensionless entries still count (upstream rule kept).
    writeFileSync(join(f.themesDir, "baretheme"), "anything");
    expect(isOwnTheme(f.themesDir, "baretheme")).toBe(true);
    rmSync(f.root, { recursive: true, force: true });
  });

  test("STARTING_COLOR is upstream's #34d399", () => {
    expect(STARTING_COLOR).toBe("#34d399");
  });
});

describe("Welcome card", () => {
  test("mounts the guide: title, first incomplete step open, 0 of 5 done", () => {
    const f = fixture();
    const { tree } = mountWelcome({ color: STARTING_COLOR, file: f.file, stateDir: f.stateDir, pollMs: 60000 });
    const root = tree();
    expect(hasText(root, "Welcome to QuickZshSvelte")).toBe(true);
    expect(hasText(root, "Learn how it works by doing it once.")).toBe(true);
    for (const title of ["Switch themes", "Change this card", "Make your own theme", "Edit the layout", "Delete this guide"]) {
      expect(hasText(root, title)).toBe(true);
    }
    // First incomplete step is open by default: its instructions show.
    expect(hasText(root, "Press Alt+P")).toBe(true);
    expect(hasText(root, "0 of 5 done")).toBe(true);
    expect(findNode(root, (n) => n.name === "hand.wave")).toBeDefined();
    rmSync(f.root, { recursive: true, force: true });
  });

  test("clicking a step opens its instructions (incl. the .svelte copy line)", async () => {
    const f = fixture();
    const { host, tree } = mountWelcome({ color: STARTING_COLOR, file: f.file, stateDir: f.stateDir, pollMs: 60000 });
    const row = clickableWith(tree(), "Make your own theme")!;
    expect(row).toBeDefined();
    expect(host.dispatch(row.onClick!)).toBe(true);
    await tick();
    host.flush();
    const root = tree();
    expect(hasText(root, "Duplicate taskbar.svelte")).toBe(true);
    expect(findNode(root, (n) => n.text?.includes("Name the copy mybar.svelte") ?? false)).toBeDefined();
    expect(findNode(root, (n) => n.text?.includes('bar: "#2b1d3a",') ?? false)).toBeDefined();
    rmSync(f.root, { recursive: true, force: true });
  });

  test("a changed colour marks step 2 done (1 of 5)", () => {
    const f = fixture();
    const { tree } = mountWelcome({ color: "#f472b6", file: f.file, stateDir: f.stateDir, pollMs: 60000 });
    const root = tree();
    expect(hasText(root, "1 of 5 done")).toBe(true);
    expect(findNode(root, (n) => n.name === "checkmark.circle.fill")).toBeDefined();
    rmSync(f.root, { recursive: true, force: true });
  });

  test("Skip → Good to know rows + hide note; Hide renames the widget file", async () => {
    const f = fixture();
    const { host, tree } = mountWelcome({ color: STARTING_COLOR, file: f.file, stateDir: f.stateDir, pollMs: 60000 });
    const skip = findNode(tree(), (n) => n.type === "button" && n.label === "Skip" && Boolean(n.onClick))!;
    expect(skip).toBeDefined();
    expect(host.dispatch(skip.onClick!)).toBe(true);
    await tick();
    host.flush();
    const root = tree();
    expect(hasText(root, "Good to know")).toBe(true);
    for (const title of ["Your files", "Themes", "Widgets", "Position", "The Dock", "Other windows", "Menu bar icon", "Problems"]) {
      expect(hasText(root, title)).toBe(true);
    }
    expect(findNode(root, (n) => n.text?.includes("renames welcome.svelte to _welcome.svelte") ?? false)).toBeDefined();

    const hide = findNode(tree(), (n) => n.type === "button" && n.label === "Hide" && Boolean(n.onClick))!;
    expect(host.dispatch(hide.onClick!)).toBe(true);
    expect(existsSync(join(f.widgetsDir, "_welcome.svelte"))).toBe(true);
    expect(existsSync(f.file)).toBe(false);
    rmSync(f.root, { recursive: true, force: true });
  });

  test("the poll picks up a moved card (positions.json appears → 1 of 5 done)", async () => {
    const f = fixture();
    const { host, tree } = mountWelcome({ color: STARTING_COLOR, file: f.file, stateDir: f.stateDir, pollMs: 40 });
    expect(hasText(tree(), "0 of 5 done")).toBe(true);
    writeFileSync(join(f.stateDir, "positions.json"), JSON.stringify({ welcome: { x: 5, y: 5 } }));
    const deadline = Date.now() + 4000;
    let seen = false;
    while (Date.now() < deadline) {
      await tick();
      host.flush();
      if (hasText(tree(), "1 of 5 done")) {
        seen = true;
        break;
      }
      await Bun.sleep(25);
    }
    expect(seen).toBe(true);
    rmSync(f.root, { recursive: true, force: true });
  }, 10000);
});
