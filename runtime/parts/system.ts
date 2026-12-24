/**
 * Faithful port of quickzsh-main/runtime/parts/system.ts (41 lines):
 * date/time formatting, battery/speaker SF Symbol names, and the three
 * shell-out helpers ControlCenter uses.
 *
 * One deviation, inherited from FloatBar's v1 inlined copy: the shell-outs
 * go through a guarded `spawn` (`globalThis.Bun?.spawn`) instead of a bare
 * `Bun.spawn`, so importing/calling this module outside Bun (plain tsc
 * consumers, non-Bun test runners) is a no-op rather than a ReferenceError.
 * Under Bun — the runner's runtime — behaviour is identical to upstream.
 */
function spawn(args: string[]): void {
  (globalThis as any).Bun?.spawn(args);
}

export function shortTime(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function shortDate(date: Date): string {
  return date
    .toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
}

export function batteryIcon(percent: number, charging: boolean): string {
  if (charging) return "battery.100.bolt";
  return `battery.${Math.round(percent / 25) * 25}`;
}

export function speakerIcon(volume: number, muted: boolean): string {
  if (muted || volume <= 0) return "speaker.slash.fill";
  if (volume < 34) return "speaker.wave.1.fill";
  if (volume < 67) return "speaker.wave.2.fill";
  return "speaker.wave.3.fill";
}

export function setVolume(percent: number) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  spawn(["osascript", "-e", `set volume output volume ${clamped}`]);
}

export function toggleMute() {
  spawn([
    "osascript",
    "-e",
    "set volume output muted not (output muted of (get volume settings))",
  ]);
}

export function openSettings(pane?: string) {
  const target = pane
    ? `x-apple.systempreferences:${pane}`
    : "/System/Applications/System Settings.app";
  spawn(["open", target]);
}
