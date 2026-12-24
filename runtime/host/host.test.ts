/**
 * Host test: a raw-element `.svelte` component (`<row><text>…`) is compiled
 * through the real Bun plugin pipeline (`.svelte` via the custom renderer,
 * `.svelte.ts` runes via compileModule + Bun.Transpiler), mounted with
 * `createHost`, and the emitted commit tree is asserted field-by-field.
 * A dispatched Swift event then proves the per-microtask patch flush.
 *
 * Run: `bun test runtime/host/host.test.ts`
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerStyles } from "../css-bridge";
import { createHost } from "./index";
import "../plugin"; // registers the Bun plugin before the fixture is imported
import type { RuntimeMessage } from "../protocol";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("createHost over the compiled pipeline", () => {
  test("mounts <row><text> and commits the exact protocol tree", async () => {
    registerStyles(
      "host-test-global",
      `.bar { background: surface; border-radius: 12px; }
       text { color: accent; }`,
    );

    const messages: RuntimeMessage[] = [];
    const sink = { send: (m: RuntimeMessage) => messages.push(m) };
    const host = createHost(sink, { id: "test-bar" });

    const { default: Raw } = await import("./fixtures/Raw.svelte");
    host.mount(Raw);

    expect(messages).toEqual([
      {
        type: "commit",
        surfaces: [
          {
            kind: "surface",
            id: "test-bar",
            surface: {},
            root: {
              type: "row",
              gap: 8,
              padding: 4,
              background: "surface",
              radius: 12,
              children: [
                { type: "text", size: 13, weight: "semibold", color: "accent", text: "Hello" },
                // Explicit <text>: like the old reconciler, no implicit-text defaults injected.
                { type: "text", color: "accent", text: "World" },
                {
                  type: "button",
                  onClick: "root/0/2:button:onClick",
                  children: [
                    { type: "text", size: 13, weight: "medium", tabular: true, color: "accent", text: "Count 0" },
                  ],
                },
              ],
            },
          },
        ],
      },
    ]);

    // Field-by-field spot checks on the same tree (belt and braces).
    const root = host.tree()!;
    expect(root.type).toBe("row");
    expect(root.gap).toBe(8);
    expect(root.children![0]!.text).toBe("Hello");
    expect(root.children![1]!.text).toBe("World");
    expect(host.surfaces()[0]!.id).toBe("test-bar");

    // A Swift `event` by handler id: state changes, and the patch arrives
    // on the microtask queue with no manual flush.
    const button = root.children![2]!;
    expect(host.dispatchEvent({ type: "event", handlerId: button.onClick, surfaceId: "test-bar" })).toBe(true);
    await tick();

    const patches = messages.filter((m) => m.type === "patch");
    expect(patches).toEqual([
      {
        type: "patch",
        order: ["test-bar"],
        patches: [{ id: "test-bar", ops: [{ path: [2, 0], set: { text: "Count 1" } }] }],
      },
    ]);
    expect(host.tree()!.children![2]!.children![0]!.text).toBe("Count 1");

    host.unmount();
    expect(messages.at(-1)).toEqual({ type: "patch", order: [], remove: ["test-bar"] });
  });

  // Fix 2 (Pill-wrap duplication): the converter lifts a nested surface to
  // its own descriptor and prunes the wrapping surface ONLY when stripping
  // left it empty (no children/text, recursively).
  test("Fix 2: Pill-wrapped self-surfacing content => exactly the theme's own surface", async () => {
    const prim = (n: string) => join(import.meta.dir, "../primitives", `${n}.svelte`);
    const kit = join(import.meta.dir, "../components/Kit.svelte");
    const scratch = mkdtempSync(join(tmpdir(), "quickzsh-svelte-host-fix2-"));
    const load = async (name: string) =>
      (await import(join(scratch, `${name}.svelte`))).default as any;
    const write = (name: string, src: string) => writeFileSync(join(scratch, `${name}.svelte`), src);
    write("PillSelf", `<script>import Kit from ${JSON.stringify(kit)}; import Surface from ${JSON.stringify(prim("Surface"))}; import Text from ${JSON.stringify(prim("Text"))};</script><Kit kind="pill" id="mytheme"><Surface id="own-surface" radius={7}><Text>own content</Text></Surface></Kit>`);
    write("PillPlain", `<script>import Kit from ${JSON.stringify(kit)}; import Text from ${JSON.stringify(prim("Text"))};</script><Kit kind="pill" id="plaintheme"><Text>plain content</Text></Kit>`);
    write("PillDeep", `<script>import Kit from ${JSON.stringify(kit)}; import Surface from ${JSON.stringify(prim("Surface"))}; import Text from ${JSON.stringify(prim("Text"))}; import Row from ${JSON.stringify(prim("Row"))};</script><Kit kind="pill" id="deep"><Row><Surface id="deep-own" radius={3}><Text>deep own</Text></Surface></Row></Kit>`);
    write("EmptyStandalone", `<script>import Surface from ${JSON.stringify(prim("Surface"))};</script><Surface id="empty-always" radius={9}></Surface>`);
    const mount = async (name: string) => {
      const host = createHost({ send: () => {} }, { id: "fallback" });
      host.mount(await load(name));
      const surfaces = host.surfaces();
      host.unmount();
      return surfaces;
    };

    const self = await mount("PillSelf");
    expect(self.map((s) => s.id)).toEqual(["own-surface"]); // no `mytheme` Pill duplicate
    expect(self[0]!.surface).toMatchObject({ radius: 7 });
    expect(self[0]!.surface?.blur).toBeUndefined(); // the theme's own spec, not the Pill's hud
    expect(self[0]!.root?.text).toBe("own content");

    const plain = await mount("PillPlain");
    expect(plain.map((s) => s.id)).toEqual(["plaintheme"]); // Pill wrapping real content: kept unchanged
    expect(plain[0]!.surface).toMatchObject({ blur: "hud", radius: 16 });
    expect(JSON.stringify(plain[0]!.root)).toContain("plain content");

    const deep = await mount("PillDeep");
    expect(deep.map((s) => s.id)).toEqual(["deep-own"]);
    expect(deep[0]!.surface).toMatchObject({ radius: 3 });
    expect(deep[0]!.root?.text).toBe("deep own");

    const empty = await mount("EmptyStandalone");
    expect(empty.map((s) => s.id)).toEqual(["empty-always"]); // empty for other reasons: preserved
    expect(empty[0]!.surface).toMatchObject({ radius: 9 });
    expect(empty[0]!.root).toBeUndefined();
  });

  test("unknown handler ids dispatch to false", async () => {
    const host = createHost({ send: () => {} });
    expect(host.dispatch("root/9:row:onClick")).toBe(false);
  });
});
