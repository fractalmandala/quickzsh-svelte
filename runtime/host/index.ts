/**
 * quickzsh-svelte host — public surface.
 *
 * This module is also the compiled components' renderer module: the Bun
 * plugin compiles `.svelte` files with `experimental.customRenderer` pointing
 * here, so the default export MUST stay the `createRenderer` object.
 *
 * ```ts
 * import { createHost } from "quickzsh-svelte/runtime/host"; // or a relative path
 *
 * const host = createHost(
 *   { send: (msg) => process.stdout.write(JSON.stringify(msg) + "\n") },
 *   { id: "my-bar" },              // optional default-surface id/spec
 * );
 * host.mount(MyBar, { /* props *\\/ });
 * // -> sink receives {type:"commit", surfaces:[…]} on first flush
 *
 * host.dispatch("…handlerId…", 0.5);          // a Swift `event` arrived
 * host.dispatchEvent({type:"event", handlerId, value}); // HostMessage form
 * const tree = host.tree();                    // current root UINode
 * const surfaces = host.surfaces();            // current SurfaceDescriptor[]
 * host.flush();                                // force the per-microtask flush now
 * host.unmount();                              // sends a `patch` removing the surfaces
 * ```
 *
 * Contract notes for component/primitive authors:
 * - The renderer is a singleton (that is how compiled components import it);
 *   `createHost` instances are distinguished by their root fragment, so
 *   several hosts may live at once, but each `mount` on a host replaces its
 *   previous component.
 * - Mutations never send synchronously: they queue and flush once per
 *   microtask. First flush of a host sends `commit`; later flushes send a
 *   `patch` (or nothing, when the tree is unchanged). `flush()` forces it.
 * - Swift events arrive by handler id. Ids are path-based
 *   (`root/0:row:onClick`) and appear verbatim in the tree's `on*` fields.
 *   `dispatch` calls the handler with `{type, value, detail: value,
 *   preventDefault(), stopPropagation(), stopImmediatePropagation()}` —
 *   handlers that only want the number read `.value`.
 * - A top-level `<surface>` element becomes its own `SurfaceDescriptor`
 *   (surface-spec keys split out, container props wrap the root in a
 *   `column`); stray top-level nodes go into the default surface
 *   (`options.id`/`options.surface`, id `"surface"` when unset).
 * - Styles: `registerStyles`/`registerGlobalStyles` (re-exported here and
 *   in `../css-bridge`) recompile via `css.ts`; live hosts restyle and
 *   re-flush on the next microtask. Compiled CSS is applied on element
 *   creation and again whenever `class` changes (conversion re-resolves).
 */

import { onStylesChanged } from "../css-bridge";
import type {
  GenericSurfaceSpec,
  HostMessage,
  RuntimeMessage,
  SurfaceDescriptor,
  UINode,
} from "../protocol";
import { deepEqual } from "./diff";
import { buildPatchMessage } from "./diff";
import { makeRootFragment, onMutation, renderer, resolveSvelteEntryUrl, type ShadowNode } from "./renderer";
import { TreeConverter, type EventHandlerFn } from "./tree";

// `mount`/`unmount`/`flushSync` come from svelte's client entry resolved
// explicitly (see `resolveSvelteEntryUrl` in renderer.ts): the bare `svelte`
// specifier lands on the server entry without `--conditions=svelte-custom-renderer`.
const { flushSync, mount: svelteMount, unmount: svelteUnmount } = (await import(
  resolveSvelteEntryUrl(".")
)) as any;

export { renderer };
export { registerStyles, registerGlobalStyles, GLOBAL_STYLES_SOURCE } from "../css-bridge";
export type { HostEvent } from "./tree";
export type { ShadowNode } from "./renderer";

/** Where commit/patch messages go. The runner wires this to stdout. */
export interface MessageSink {
  send(message: RuntimeMessage): void;
}

export interface HostOptions {
  /** Id of the default surface wrapping stray top-level nodes. */
  id?: string;
  /** `GenericSurfaceSpec` for that default surface. */
  surface?: GenericSurfaceSpec;
}

export interface Host {
  /** The singleton custom renderer (compiled components import this). */
  readonly renderer: typeof renderer;
  /** Shadow root fragment the mounted component renders into. */
  readonly root: ShadowNode;
  /** Mount (or remount) a component; flushes synchronously once at the end. */
  mount(component: any, props?: Record<string, any>): void;
  /** Unmount the component and patch its surfaces away. */
  unmount(): void;
  /** Force the queued flush now (later mutations still flush per microtask). */
  flush(): void;
  /** Current first/default surface root, converted fresh; sends nothing. */
  tree(): UINode | undefined;
  /** Current surfaces, converted fresh; sends nothing. */
  surfaces(): SurfaceDescriptor[];
  /** Route a Swift event by handler id. Returns false when unknown. */
  dispatch(handlerId: string, value?: number): boolean;
  /** Route a whole `HostMessage` (only `type:"event"` is handled here). */
  dispatchEvent(message: HostMessage): boolean;
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export function createHost(sink: MessageSink, options: HostOptions = {}): Host {
  const converter = new TreeConverter();
  let root: ShadowNode = makeRootFragment();
  let component: any = null;
  let handlers: Map<string, EventHandlerFn> = new Map();
  let lastSurfaces: SurfaceDescriptor[] | null = null;
  let hasCommitted = false;
  let dirty = false;
  let scheduled = false;
  let disposed = false;

  const convert = (): SurfaceDescriptor[] => {
    const converted = converter.convert(root, { id: options.id, surface: options.surface });
    handlers = converted.handlers;
    return converted.surfaces;
  };

  const schedule = (): void => {
    dirty = true;
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!disposed && dirty) flush();
    });
  };

  const offMutation = onMutation(schedule);
  const offStyles = onStylesChanged(schedule);

  function flush(): void {
    if (disposed) return;
    const wasDirty = dirty;
    dirty = false;
    const surfaces = convert();
    if (!hasCommitted) {
      hasCommitted = true;
      lastSurfaces = clone(surfaces);
      sink.send({ type: "commit", surfaces });
      return;
    }
    if (!wasDirty && lastSurfaces && deepEqual(lastSurfaces, surfaces)) return;
    const patch = buildPatchMessage(lastSurfaces ?? [], surfaces);
    lastSurfaces = clone(surfaces);
    if (patch) sink.send(clone(patch));
  }

  const host: Host = {
    renderer,
    get root() {
      return root;
    },

    mount(nextComponent: any, props: Record<string, any> = {}): void {
      if (component) {
        try {
          svelteUnmount(component);
        } catch {
          /* already gone */
        }
        component = null;
      }
      root = makeRootFragment();
      lastSurfaces = null;
      hasCommitted = false;
      dirty = true;
      // `renderer` in the options is what keeps mount on the custom-renderer
      // path (no `document` touches); compiled components push the same
      // singleton renderer themselves.
      component = svelteMount(nextComponent, { target: root as any, props, renderer } as any);
      flushSync();
      flush();
    },

    unmount(): void {
      if (component) {
        try {
          svelteUnmount(component);
        } catch {
          /* already gone */
        }
        component = null;
      }
      flushSync();
      if (hasCommitted && lastSurfaces) {
        const remove = lastSurfaces.map((s) => s.id);
        lastSurfaces = [];
        hasCommitted = false;
        dirty = false;
        if (remove.length > 0) sink.send({ type: "patch", order: [], remove });
      }
      root = makeRootFragment();
    },

    flush,

    tree(): UINode | undefined {
      return convert()[0]?.root;
    },

    surfaces(): SurfaceDescriptor[] {
      return convert();
    },

    dispatch(handlerId: string, value?: number): boolean {
      // Refresh the handler map if the tree changed since the last flush.
      if (dirty) convert();
      const handler = handlers.get(handlerId);
      if (!handler) return false;
      const field = handlerId.slice(handlerId.lastIndexOf(":") + 1);
      let stopped = false;
      handler({
        type: field,
        value,
        detail: value,
        preventDefault() {},
        stopPropagation() {
          stopped = true;
        },
        stopImmediatePropagation() {
          stopped = true;
        },
      });
      void stopped;
      flushSync();
      if (dirty) {
        // Handler mutated state; the microtask flush would also catch it,
        // but dispatch is a queueing point the runner can rely on.
        schedule();
      }
      return true;
    },

    dispatchEvent(message: HostMessage): boolean {
      if (message.type !== "event" || !message.handlerId) return false;
      return host.dispatch(message.handlerId, message.value);
    },
  };

  // Release the subscriptions when the host is dropped by the runner's
  // explicit `dispose` (not part of the minimal surface above, but cheap).
  (host as Host & { dispose(): void }).dispose = () => {
    disposed = true;
    offMutation();
    offStyles();
  };

  return host;
}

export default renderer;
