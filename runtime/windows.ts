/**
 * Window/app control actions — port of quickzsh-main/runtime/windows.ts
 * (21 lines). Upstream sent through the reconciler's global `sendMessage`;
 * this tree has no global send (the host/runner owns the channel and hands
 * it to components as a `SystemTransport`), so the same four messages are
 * sent through an injected transport instead. API for later tasks:
 *
 *   const windows = createWindowActions(transport);
 *   windows.controlWindow(id, "focus"); windows.controlApp(pid, "quit");
 *   windows.placeWindow(id, [x, y, w, h]); windows.requestWindowAccess();
 *
 *   // or transport-first standalone functions (same signatures + transport):
 *   controlWindow(transport, id, "focus");
 *
 * This is the action half only. The read half (`useWindows` upstream) is
 * `createWindows(transport)` in `./hooks/windows.svelte.ts` — no
 * same-purpose module existed at `runtime/windows.ts` before this port, so
 * nothing was reconciled away; the two complement each other (snapshot in,
 * actions out) exactly as upstream's `useWindows` + `windows.ts` did.
 *
 * Wire shape is unchanged: `{type:"window", action, windowId}` /
 * `{type:"window", action:"place", windowId, frame}` /
 * `{type:"window", action, pid}` / `{type:"window", action:"request-access"}`
 * (see `RuntimeMessage` in `./protocol.ts`).
 */
import type { WindowFrame } from "./protocol.ts";
import { resolveTransport, type TransportSource } from "./hooks/transport.ts";

export type WindowAction = "focus" | "minimize" | "close" | "fullscreen" | "next-display";
export type AppAction = "hide" | "unhide" | "quit" | "force-quit";

export function controlWindow(transport: TransportSource, windowId: number, action: WindowAction) {
  // Resolved per call: object transports unchanged; a getter reads the current transport each time.
  resolveTransport(transport).send({ type: "window", action, windowId });
}

export function placeWindow(transport: TransportSource, windowId: number, frame: WindowFrame) {
  resolveTransport(transport).send({ type: "window", action: "place", windowId, frame });
}

export function controlApp(transport: TransportSource, pid: number, action: AppAction) {
  resolveTransport(transport).send({ type: "window", action, pid });
}

export function requestWindowAccess(transport: TransportSource) {
  resolveTransport(transport).send({ type: "window", action: "request-access" });
}

/** The four upstream actions bound to one transport (or a getter for one, resolved per call). */
export function createWindowActions(transport: TransportSource) {
  return {
    controlWindow: (windowId: number, action: WindowAction) => controlWindow(transport, windowId, action),
    placeWindow: (windowId: number, frame: WindowFrame) => placeWindow(transport, windowId, frame),
    controlApp: (pid: number, action: AppAction) => controlApp(transport, pid, action),
    requestWindowAccess: () => requestWindowAccess(transport),
  };
}

export type WindowActions = ReturnType<typeof createWindowActions>;
