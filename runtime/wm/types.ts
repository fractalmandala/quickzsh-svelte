/**
 * Faithful port of quickzsh-main/runtime/wm/types.ts (77 lines, unchanged
 * except this header): the WindowManager connector/state types. Plain .ts —
 * no runes here; the reactive adapter is ./windowManager.svelte.ts.
 */
export interface WorkspaceWindow {
  id: number;
  app: string;
  pid: number;
  focused: boolean;
}

export interface Workspace {
  name: string;
  label: string;
  focused: boolean;
  visible: boolean;
  urgent: boolean;
  windows?: WorkspaceWindow[];
}

export type WindowLayout = "columns" | "rows" | "tabbed";

export interface WindowTab {
  id: number;
  title: string;
  app: string;
  active: boolean;
  urgent: boolean;
}

export interface WindowManagerState {
  connected: boolean;
  workspaces: Workspace[];
  tabs: WindowTab[];
  mode: string | null;
  fullscreen: boolean;
  layout?: WindowLayout;
  shortcuts?: Partial<Record<WindowLayout | "fullscreen", string>>;
}

export interface WindowManagerActions {
  focusWorkspace(name: string): void;
  cycleWorkspace(deltaY: number): void;
  setSpace(top: number, bottom: number): void;
  leaveMode(): void;
  focusTab(id: number): void;
  cycleTab(deltaY: number): void;
  focusWindow(id: number): void;
  setLayout(layout: WindowLayout): void;
  toggleFullscreen(): void;
}

export interface WindowManagerSnapshot extends WindowManagerState, WindowManagerActions {
  id: string | null;
  name: string | null;
}

export interface WindowManagerConnector {
  readonly id: string;
  readonly name: string;
  isAvailable(): boolean;
  getState(): WindowManagerState;
  subscribe(listener: (state: WindowManagerState) => void): () => void;
  focusWorkspace(name: string): void;
  cycleWorkspace?(deltaY: number): void;
  setSpace?(top: number, bottom: number): void;
  leaveMode?(): void;
  focusTab?(id: number): void;
  cycleTab?(deltaY: number): void;
  focusWindow?(id: number): void;
  setLayout?(layout: WindowLayout): void;
  toggleFullscreen?(): void;
}

export const EMPTY_WINDOW_MANAGER_STATE: WindowManagerState = {
  connected: false,
  workspaces: [],
  tabs: [],
  mode: null,
  fullscreen: false,
};
