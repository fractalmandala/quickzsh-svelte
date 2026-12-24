export const NODE_TYPES = [
  "box",
  "row",
  "column",
  "stack",
  "spacer",
  "text",
  "marquee",
  "icon",
  "button",
  "segmented",
  "slider",
  "equalizer",
  "image",
  "circle",
  "path",
  "line",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const ANCHORS = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
  "notch",
] as const;

export type Anchor = (typeof ANCHORS)[number];

export type ScreenTarget = "main" | "primary" | "builtin" | "all";

export type SurfaceLevel =
  | "desktop"
  | "normal"
  | "floating"
  | "popover"
  | "status"
  | "above-menu"
  | "menu"
  | "overlay";

export type AlignMode = "start" | "center" | "end" | "stretch";

export type JustifyMode = "start" | "center" | "end" | "between" | "around";

export type TextAlign = "left" | "center" | "right";

export type Color =
  | "primary"
  | "dim"
  | "faint"
  | "accent"
  | "white"
  | "black"
  | "clear"
  | "ink"
  | "surface"
  | "track"
  | "rim"
  | "notch"
  | (string & {});

export type FontWeight =
  | "ultralight"
  | "thin"
  | "light"
  | "regular"
  | "medium"
  | "semibold"
  | "bold"
  | "heavy";

export type BlurMaterial =
  | "hud"
  | "popover"
  | "sidebar"
  | "menu"
  | "under-window"
  | "sheet"
  | "header";

export type CoordValue = number | `${number}%`;

export type SpringPreset = "open" | "close" | "snappy" | "crisp" | "soft" | "bouncy" | "gentle" | "wobbly" | "none";

export type SpringSpec =
  | SpringPreset
  | { stiffness?: number; damping?: number; duration?: number; bounce?: number };

export interface VisualPatch {
  opacity?: number;
  scale?: number;
  rotation?: number;
  offsetX?: number;
  offsetY?: number;
  background?: Color;
  borderColor?: Color;
  radius?: number;
}

export type TransitionPreset = "fade" | "pop" | "zoom" | "slide-up" | "slide-down" | "slide-left" | "slide-right";

export type TransitionSpec = TransitionPreset | VisualPatch;

export type AnimateMode = "pulse" | "breathe" | "spin" | "float" | "wiggle";

export type CursorStyle = "auto" | "default" | "pointer";

export interface NodeStyle {
  id?: string;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  flex?: number;
  padding?: number;
  paddingX?: number;
  paddingY?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  gap?: number;
  align?: AlignMode;
  justify?: JustifyMode;
  position?: "relative" | "absolute";
  x?: number;
  y?: number;
  top?: number;
  left?: number;
  right?: number;
  bottom?: number;
  background?: Color;
  gradient?: string[];
  gradientDirection?: "vertical" | "horizontal" | "diagonal";
  borderColor?: Color;
  borderWidth?: number;
  radius?: number;
  earRadius?: number;
  opacity?: number;
  scale?: number;
  rotation?: number;
  clip?: boolean;
  cursor?: CursorStyle;
  shadow?: boolean;
  shadowColor?: Color;
  shadowRadius?: number;
  shadowOpacity?: number;
  shadowOffsetY?: number;
  spring?: SpringSpec;
  delay?: number;
  enter?: TransitionSpec;
  exit?: TransitionSpec;
  hover?: VisualPatch;
  press?: VisualPatch;
  animate?: AnimateMode;
  animateDuration?: number;
}

export interface UINode extends NodeStyle {
  type: NodeType;
  key?: string;
  text?: string;
  font?: string;
  letterSpacing?: number;
  size?: number;
  weight?: FontWeight;
  color?: Color;
  textAlign?: TextAlign;
  tabular?: boolean;
  monospace?: boolean;
  maxLines?: number;
  name?: string;
  icon?: string;
  icons?: string[];
  label?: string;
  diameter?: number;
  active?: boolean;
  tint?: Color;
  value?: number;
  baseHeight?: number;
  hoverHeight?: number;
  knobSize?: number;
  showKnobOnHover?: boolean;
  fillColor?: Color;
  trackColor?: Color;
  playing?: boolean;
  src?: string;
  fill?: Color;
  stroke?: Color;
  strokeWidth?: number;
  lineCap?: "butt" | "round" | "square";
  lineJoin?: "miter" | "round" | "bevel";
  dash?: number[];
  progress?: number;
  strokeStart?: number;
  strokeEnd?: number;
  d?: string;
  viewBox?: [number, number, number, number];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  onClick?: string;
  onRightClick?: string;
  onScroll?: string;
  onHoverStart?: string;
  onHoverEnd?: string;
  onChange?: string;
  onCommit?: string;
  children?: UINode[];
}

export type ClickThroughMode = boolean | "auto";

export interface GenericSurfaceSpec {
  anchor?: Anchor;
  screen?: ScreenTarget;
  x?: CoordValue;
  y?: CoordValue;
  width?: CoordValue;
  height?: number;
  marginX?: number;
  marginY?: number;
  level?: SurfaceLevel;
  fullscreen?: boolean;
  showInFullscreen?: boolean;
  clickThrough?: ClickThroughMode;
  suppressMenuBar?: boolean;
  replacesDock?: boolean;
  reserveSpace?: boolean;
  draggable?: boolean;
  rememberPosition?: boolean;
  background?: Color;
  borderColor?: Color;
  borderWidth?: number;
  blur?: BlurMaterial;
  appearance?: "dark" | "light";
  shadow?: boolean;
  radius?: number;
  spring?: SpringSpec;
  enter?: TransitionSpec;
  exit?: TransitionSpec;
  onClickOutside?: string;
}

export interface SurfaceDescriptor {
  kind: "surface";
  id: string;
  surface?: GenericSurfaceSpec;
  root?: UINode;
}

export interface FrontAppSnapshot {
  name: string;
  bundleId: string;
}

export interface BatterySnapshot {
  percent: number;
  charging: boolean;
  pluggedIn: boolean;
  lowPowerMode: boolean;
  hasBattery: boolean;
}

export interface SystemStatsSnapshot {
  cpu: number;
  memoryUsedGB: number;
  memoryTotalGB: number;
  memoryPercent: number;
}

export interface DisplaySnapshot {
  id: number;
  width: number;
  height: number;
  x: number;
  y: number;
  scale: number;
  isMain: boolean;
  isBuiltin: boolean;
  hasNotch: boolean;
  notchWidth: number;
  notchHeight: number;
  notchCenterX: number;
  menuBarHeight: number;
}

export interface ScreenSnapshot {
  width: number;
  height: number;
  visibleWidth: number;
  visibleHeight: number;
  scale: number;
  hasNotch: boolean;
  notchWidth: number;
  notchHeight: number;
  notchCenterX: number;
  menuBarHeight: number;
  displays: DisplaySnapshot[];
}

export interface DiskSnapshot {
  path: string;
  totalGB: number;
  usedGB: number;
  freeGB: number;
  usedPercent: number;
}

export interface NetworkSnapshot {
  connected: boolean;
  interfaceType: "wifi" | "ethernet" | "cellular" | "other" | "none";
  interfaceName: string;
  ip: string;
  isExpensive: boolean;
  isConstrained: boolean;
}

export interface AudioSnapshot {
  volume: number;
  muted: boolean;
  deviceName: string;
}

export interface AppearanceSnapshot {
  dark: boolean;
  accentColor: string;
}

export interface WindowSnapshot {
  id: number;
  title: string;
  focused: boolean;
  minimized: boolean;
  fullscreen: boolean;
}

export interface RunningAppSnapshot {
  pid: number;
  name: string;
  path: string;
  active: boolean;
  hidden: boolean;
  windows: WindowSnapshot[];
}

export interface WindowsSnapshot {
  trusted: boolean;
  apps: RunningAppSnapshot[];
}

export type SystemTopic =
  | "frontApp"
  | "battery"
  | "system"
  | "screen"
  | "disk"
  | "network"
  | "audio"
  | "appearance"
  | "windows";

export interface SystemDataPayload {
  frontApp?: FrontAppSnapshot;
  battery?: BatterySnapshot;
  system?: SystemStatsSnapshot;
  screen?: ScreenSnapshot;
  disk?: DiskSnapshot;
  network?: NetworkSnapshot;
  audio?: AudioSnapshot;
  appearance?: AppearanceSnapshot;
  windows?: WindowsSnapshot;
}

export interface NodePatch {
  path: number[];
  set?: Record<string, any>;
  del?: string[];
  replace?: UINode;
}

export interface SurfacePatch {
  id: string;
  ops: NodePatch[];
}

export type WindowFrame = [x: number, y: number, width: number, height: number];

export interface MenuBarTheme {
  id: string;
  name: string;
  active: boolean;
}

export type RuntimeMessage =
  | { type: "commit"; surfaces: SurfaceDescriptor[] }
  | {
      type: "patch";
      order: string[];
      remove?: string[];
      replace?: SurfaceDescriptor[];
      patches?: SurfacePatch[];
    }
  | { type: "ctlReply"; requestId?: string; output: string }
  | { type: "log"; level: string; message: string }
  | { type: "reloadRequest" }
  | { type: "window"; action: string; pid?: number; windowId?: number; frame?: WindowFrame }
  | { type: "hotkeys"; hotkeys: string[] }
  | { type: "menuBar"; menuBarIcon: boolean; themes: MenuBarTheme[] }
  | { type: "fullscreen"; fullscreen: boolean }
  | { type: "subscribe"; topics: string[] };

export interface HostMessage {
  type: "event" | "ctl" | "hotkey" | "reload" | "shutdown" | "system";
  surfaceId?: string;
  handlerId?: string;
  value?: number;
  requestId?: string;
  args?: string[];
  topic?: SystemTopic;
  data?: SystemDataPayload;
  hotkey?: string;
}
