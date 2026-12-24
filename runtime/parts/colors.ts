/**
 * Faithful port of quickzsh-main/runtime/parts/colors.ts (76 lines,
 * unchanged except this header): the shared bar palettes. Plain .ts —
 * no runes. `FloatBar.svelte` re-exports `FLOAT_COLORS`/`FloatColors`
 * from here for backward compatibility with its v1 module script.
 */
export interface BarColors {
  bar: string;
  menus: string;
  text: string;
  mutedText: string;
  hover: string;
  selected: string;
  lines: string;
  warning: string;
}

export interface AccentColors extends BarColors {
  accent: string;
  badge: string;
  badgeText: string;
}

export interface FloatColors extends AccentColors {
  memory: string;
}

export interface DockColors extends BarColors {
  accent: string;
}

export const DOCK_COLORS: DockColors = {
  bar: "#1c1f24f2",
  menus: "#1c1f24fa",
  text: "#eef0f3",
  mutedText: "#a4acb8",
  hover: "#ffffff14",
  selected: "#ffffff1f",
  lines: "#ffffff24",
  warning: "#ff8f7d",
  accent: "#2f6ea3",
};

export const TASKBAR_COLORS: BarColors = {
  bar: "#17181cf5",
  menus: "#1d1f24fa",
  text: "#f3f4f6",
  mutedText: "#a3a8b3",
  hover: "#ffffff14",
  selected: "#ffffff24",
  lines: "#ffffff1f",
  warning: "#ff8f7d",
};

export const HOME_COLORS: AccentColors = {
  bar: "#22383a",
  menus: "#1b2d2ff2",
  text: "#f0f4f0",
  mutedText: "#aebfbb",
  hover: "#ffffff17",
  selected: "#ffffff26",
  lines: "#ffffff2b",
  warning: "#ff9f8a",
  accent: "#7fb8a0",
  badge: "#d5e8df",
  badgeText: "#1d3133",
};

export const FLOAT_COLORS: FloatColors = {
  bar: "#111318eb",
  menus: "#111318f4",
  text: "#f0f4f8",
  mutedText: "#9aa3b2",
  hover: "#ffffff18",
  selected: "#222736f5",
  lines: "#ffffff18",
  warning: "#f38ba8",
  accent: "#89b4fa",
  badge: "#89b4fa",
  badgeText: "#0f1218",
  memory: "#a6e3a1",
};
