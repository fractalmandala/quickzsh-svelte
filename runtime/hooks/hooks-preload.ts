/**
 * Test-only Bun preload (`bun test --preload ./runtime/hooks/hooks-preload.ts …`):
 * compiles `.svelte.ts` runes modules with `compileModule` from the pinned
 * registry svelte@5.63.0 build, stripping types through Bun's transpiler first
 * (same approach as gpuix-fractalsvelte's plugin `load_module`).
 */
import { readFileSync } from "node:fs";
import { compileModule } from "svelte/compiler";

const transpiler = new Bun.Transpiler({ loader: "ts" });

Bun.plugin({
  name: "quickzsh-svelte-hooks-test",
  setup(build) {
    build.onLoad({ filter: /\.svelte\.ts$/ }, (args) => {
      const path = args.path.replace(/\?.*$/, "");
      const stripped = transpiler.transformSync(readFileSync(path, "utf8"));
      // bun-types: string-only return ⇒ else-branch is `never` to tsc;
      // cast restores the older-Bun {code} shape checked at runtime.
      const source = typeof stripped === "string" ? stripped : (stripped as unknown as { code: string }).code;
      const { js } = compileModule(source, { filename: path, generate: "client" });
      return { contents: js.code, loader: "js" };
    });
  },
});
