/**
 * Reserved-bottom hook — the hooks-folder entry point for upstream
 * `useReservedBottom(height)` (quickzsh-main/runtime/wm/index.ts), which
 * the reconciler-era wm module owned. The implementation lives with its
 * sibling `createWindowManager` in `../wm/windowManager.svelte.ts` (it is
 * built directly on that factory's `setSpace`/`connected`); this module
 * re-exports it so parts import every `createX` factory from one barrel.
 *
 * API (later tasks — HomeBar/Taskbar/WorkspaceDock — read this):
 *
 *   const reserved = createReservedBottom(transport?, initialHeight?);
 *   $effect(() => reserved.subscribe());  // subscribe() returns the cleanup:
 *                                         // applies setSpace(0, height) on
 *                                         // first subscribe, setSpace(0, 0)
 *                                         // on last cleanup
 *   reserved.setHeight(px);               // update + re-apply while subscribed
 *   reserved.height;                      // $state current height
 *   reserved.keepWindowsClear;            // upstream return value (!connected)
 *   reserved.connected;
 *
 * `transport` is optional (forwarded to `createWindowManager`, unused by
 * the ring connector today).
 */
export { createReservedBottom, type ReservedBottom } from "../wm/windowManager.svelte.ts";
