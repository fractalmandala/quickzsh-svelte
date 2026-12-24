<!--
  NotchIsland.svelte — faithful port of quickzsh-main/runtime/parts/NotchIsland.tsx
  (1594 lines): NotchIsland + NotchTab + MusicTab + WeatherTab + TimerTab +
  OffTab and the internal mode/expansion state machine (idle/peek/panel,
  hover delays 8ms/110ms/240ms, click-to-panel, ctl commands
  status/peek/panel/idle/mode|tab with upstream's exact reply strings).

  One `.svelte` file = one component, so this file is one dispatching
  component (`kind` prop: "island" | "tab" | "music" | "weather" | "timer"
  | "off" — the Kit.svelte pattern). The five tab components are exported
  from the module script as wrappers that delegate to this component with
  `kind` preset (the FloatBar/FloatPreview module-export pattern, extended
  to delegate to the default component via a self-import; props are
  forwarded through getters so reactivity is preserved). `NotchTab`'s
  upstream `id` prop arrives internally as `tabId` (the island's own `id`
  prop owns that name here); the wrapper maps it.

  Hook/prop mapping from the original (reconciler hooks -> runes):
    createContext/useContext (NotchContext) -> setContext/getContext under
      NOTCH_CONTEXT. The island provides a getter for its $derived context
      value, so tabs re-render on expansion/geometry/theme changes exactly
      as upstream re-renders on context-value change. Tab registration
      (upstream useRegisterTab's two effects) -> two $effects reading the
      registration fields / capturing ctx0's stable register/unregister
      (the island's registerTab is a stable closure, as upstream's
      useCallback), with the same field-for-field dedupe in the island.
    useScreen()                -> createScreen(transport) (transport prop,
                                  FloatBar pattern; no-op default)
    useControl(id, handler)    -> registerControl from ../registries.ts,
                                  same commands/strings, handler reads live
                                  $state at dispatch time
    useState/useRef            -> $state / plain `let` (refs upstream were
                                  mutated without rendering: pinned, motion
                                  dims, hover timers, timer endAt, token)
    useEffect subscriptions    -> $effect returning the cleanup
    useInterval                -> $effect + setInterval/clearInterval
    useCallback poll/refresh   -> plain closures over $state (called from
                                  $effects/intervals; no memo identity in
                                  the runes world, behaviour identical)
    Motion-spring selection during render (upstream mutates motionRef
      mid-render) -> $effect comparing pill dims from the previous commit,
      so `spring` flips one commit later than upstream. Visual-only;
      geometry/text are identical in the first commit.

  Data sources mirror upstream exactly by default: Spotify token refresh
  (env file + tmpdir token cache, accounts.spotify.com/api/token) and
  api.spotify.com/v1/me/player polling every 5s; Open-Meteo forecast every
  600s. Two additive seams, both optional and defaulting to upstream
  behaviour, exist so tests never touch the network: `transport` (the
  FloatBar pattern, for useScreen) and `fetcher` (defaults to global
  fetch; supplied by the island to its tabs through context). No other
  behaviour is dropped; see the task report for the full adapted/dropped
  list. `Bun`/`process`/node:fs are used exactly where upstream used them
  (this runtime is Bun-hosted, as upstream's was).
-->
<script module lang="ts">
  import type { Snippet } from "svelte";
  import hostRenderer from "../host/index.ts";
  // The compiler forbids the literal `svelte/internal/client` specifier in
  // authored code, but its own generated imports use exactly that module.
  // This relative path resolves to the same pinned file (node_modules/
  // svelte@5.63.0), so there is one runtime instance.
  // @ts-expect-error -- internal client build ships no .d.ts for this deep path; the relative import above is deliberate (FloatBar pattern).
  import * as client from "../../node_modules/svelte/src/internal/client/index.js";
  import SelfComp from "./NotchIsland.svelte";
  import type { SpringPreset } from "../protocol.ts";

  export type BuiltinMode = "music" | "weather" | "timer" | "off";
  export type IslandExpansion = "idle" | "peek" | "panel";

  export interface WeatherConfig {
    location?: string;
    latitude?: number;
    longitude?: number;
  }

  export interface NotchTheme {
    background?: string;
    rimColor?: string;
    accentColor?: string;
  }

  export interface NotchTabProps {
    id: string;
    icon: string;
    isOff?: boolean;
    idleWingWidth?: number;
    peekWingWidth?: number;
    peekHeight?: number;
    panelHeight?: number;
    idleLeft?: Snippet;
    idleRight?: Snippet;
    idle?: Snippet;
    peek?: Snippet;
    panel?: Snippet;
  }

  export interface NotchIslandProps {
    id?: string;
    defaultMode?: string;
    modes?: BuiltinMode[];
    weather?: WeatherConfig;
    timerPresets?: number[];
    spotifyEnvPath?: string;
    theme?: NotchTheme;
    children?: Snippet;
    /** Additive seam (FloatBar transport pattern): system transport for useScreen. */
    transport?: any;
    /** Additive seam: fetch implementation for Spotify/Open-Meteo (default: global fetch, upstream behaviour). */
    fetcher?: typeof fetch;
  }

  interface RegisteredTab {
    id: string;
    icon: string;
    isOff: boolean;
    idleWingWidth: number;
    peekWingWidth: number;
    peekHeight: number;
    panelHeight: number;
  }

  interface IslandGeometry {
    surfaceWidth: number;
    surfaceHeight: number;
    cx: number;
    notchWidth: number;
    notchHeight: number;
    idleW: number;
    idleH: number;
    peekW: number;
    peekH: number;
    panelW: number;
    panelH: number;
    li: number;
    ri: number;
    pl: number;
    pr: number;
    cl: number;
    cr: number;
    switcherWidth: number;
  }

  interface NotchContextValue {
    activeTabId: string;
    effectiveTabId: string;
    isOffIdle: boolean;
    expansion: IslandExpansion;
    motionSpring: SpringPreset;
    geo: IslandGeometry;
    theme: NotchTheme;
    weather?: WeatherConfig;
    timerPresets: number[];
    spotifyEnvPath?: string;
    fetcher?: typeof fetch;
    registerTab: (tab: RegisteredTab) => void;
    unregisterTab: (id: string) => void;
  }

  /** Svelte context key for the notch context (getter-valued; see header). */
  export const NOTCH_CONTEXT = "quickzsh-svelte.notchIsland";

  const DEFAULT_MODES: BuiltinMode[] = ["music", "weather", "timer", "off"];

  /**
   * Tab component wrappers (FloatPreview pattern): each is a component
   * function that renders this file's default component with `kind`
   * preset. Props are forwarded through getters so the wrapped
   * component sees the same reactive prop object the compiler built.
   */
  function wrapKind(kind: string, map?: (p: Record<string, any>, props: any) => void) {
    return (anchor: any, props: any) => {
      const p: Record<string, any> = {};
      for (const k of Object.keys(props ?? {})) {
        Object.defineProperty(p, k, { enumerable: true, configurable: true, get: () => props[k] });
      }
      map?.(p, props ?? {});
      p.kind = kind;
      const previousRenderer = client.push_renderer(hostRenderer);
      client.push(props ?? {}, true);
      SelfComp(anchor, p);
      client.pop();
      client.pop_renderer(previousRenderer);
    };
  }

  const mapTabProps = (p: Record<string, any>, props: any) => {
    // Upstream NotchTab's `id` is the tab id; here `id` is the island's
    // surface id, so the tab id arrives as `tabId` internally.
    p.tabId = props.id;
    delete p.id;
  };

  export const NotchTab: any = wrapKind("tab", mapTabProps);
  export const MusicTab: any = wrapKind("music");
  export const WeatherTab: any = wrapKind("weather");
  export const TimerTab: any = wrapKind("timer");
  export const OffTab: any = wrapKind("off");
</script>

<script lang="ts">
  import { existsSync, readFileSync, writeFileSync } from "node:fs";
  import { homedir, tmpdir } from "node:os";
  import { join } from "node:path";
  import { getContext, setContext, untrack } from "svelte";
  import Box from "../primitives/Box.svelte";
  import Button from "../primitives/Button.svelte";
  import Column from "../primitives/Column.svelte";
  import Equalizer from "../primitives/Equalizer.svelte";
  import Icon from "../primitives/Icon.svelte";
  import Image from "../primitives/Image.svelte";
  import Marquee from "../primitives/Marquee.svelte";
  import Row from "../primitives/Row.svelte";
  import Segmented from "../primitives/Segmented.svelte";
  import Slider from "../primitives/Slider.svelte";
  import Spacer from "../primitives/Spacer.svelte";
  import Surface from "../primitives/Surface.svelte";
  import Text from "../primitives/Text.svelte";
  import { createScreen } from "../hooks/screen.svelte.ts";
  import type { SystemTransport } from "../hooks/transport.ts";
  import { registerControl } from "../registries.ts";
  import "./NotchIsland.css";

  type Kind = "island" | "tab" | "music" | "weather" | "timer" | "off";

  interface TrackInfo {
    title: string;
    artist: string;
    isPlaying: boolean;
    progressMs: number;
    durationMs: number;
    artUrl: string;
    volume: number;
    supportsVolume: boolean;
    fetchedAt: number;
  }

  interface SpotifyPlayerResponse {
    is_playing?: boolean;
    progress_ms?: number;
    device?: { volume_percent?: number; supports_volume?: boolean };
    item?: {
      name?: string;
      duration_ms?: number;
      artists?: { name?: string }[];
      album?: { images?: { url?: string }[] };
    };
  }

  interface OpenMeteoResponse {
    current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    hourly?: { time?: string[]; temperature_2m?: number[]; weather_code?: number[]; is_day?: number[] };
  }

  interface HourlyForecast {
    hour: string;
    symbol: string;
    temp: string;
  }

  interface WeatherData {
    symbol: string;
    temp: string;
    condition: string;
    high: string;
    low: string;
    location: string;
    hourly: HourlyForecast[];
  }

  const NOOP_TRANSPORT = {
    send(_message: any): void {},
    onSystem(_listener: any): () => void {
      return () => {};
    },
  };

  // ---- upstream helpers (resolveSpotifyEnvPath/parseEnvFile/formatDuration/
  // scaledTopLeft/weatherSymbol/weatherCondition/formatHour), verbatim ----
  function resolveSpotifyEnvPath(explicit?: string): string {
    const home = homedir();
    if (explicit) {
      return explicit.startsWith("~/") ? join(home, explicit.slice(2)) : explicit;
    }
    const appEnv = join(home, ".config", "quickzsh-svelte", ".env");
    if (existsSync(appEnv)) return appEnv;
    return join(home, ".config", ".env");
  }

  function parseEnvFile(path: string): Record<string, string> | null {
    if (!existsSync(path)) return null;
    try {
      const text = readFileSync(path, "utf8");
      const out: Record<string, string> = {};
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const clean = line.startsWith("export ") ? line.slice(7) : line;
        const eq = clean.indexOf("=");
        if (eq === -1) continue;
        const key = clean.slice(0, eq).trim();
        let value = clean.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        out[key] = value;
      }
      return out;
    } catch {
      return null;
    }
  }

  function scaledTopLeft(left: number, top: number, width: number, height: number, scale: number): { x: number; y: number } {
    return {
      x: left - width * (1 - scale) * 0.5,
      y: top - height * (1 - scale) * 0.5,
    };
  }

  function formatDuration(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${sec < 10 ? "0" : ""}${sec}`;
  }

  function weatherSymbol(code: number, isDay: boolean): string {
    if (code === 0 || code === 1) return isDay ? "sun.max.fill" : "moon.stars.fill";
    if (code === 2) return isDay ? "cloud.sun.fill" : "cloud.moon.fill";
    if (code === 3) return "cloud.fill";
    if (code === 45 || code === 48) return "cloud.fog.fill";
    if (code >= 51 && code <= 57) return "cloud.drizzle.fill";
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "cloud.rain.fill";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "cloud.snow.fill";
    if (code >= 95) return "cloud.bolt.rain.fill";
    return "cloud.fill";
  }

  function weatherCondition(code: number): string {
    if (code === 0) return "Clear";
    if (code === 1) return "Mostly clear";
    if (code === 2) return "Partly cloudy";
    if (code === 3) return "Overcast";
    if (code === 45 || code === 48) return "Fog";
    if (code >= 51 && code <= 57) return "Drizzle";
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Snow";
    if (code >= 95) return "Thunderstorms";
    return "Weather";
  }

  function formatHour(iso: string): string {
    const t = iso.indexOf("T");
    if (t === -1) return "";
    const h = Number(iso.slice(t + 1, t + 3));
    if (!Number.isFinite(h)) return "";
    const suffix = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12} ${suffix}`;
  }

  let {
    kind = "island",
    id = "island",
    defaultMode = undefined,
    modes = undefined,
    weather = undefined,
    timerPresets = [5, 15, 25],
    spotifyEnvPath = undefined,
    theme = {},
    children = undefined,
    transport: transportProp = undefined,
    fetcher: fetcherProp = undefined,
    // NotchTab props (kind "tab"); `tabId` is NotchTabProps.id internally.
    tabId = "",
    icon = "",
    isOff = false,
    idleWingWidth = 44,
    peekWingWidth = 154,
    peekHeight = 48,
    panelHeight = 114,
    idleLeft = undefined,
    idleRight = undefined,
    idle = undefined,
    peek = undefined,
    panel = undefined,
  }: {
    kind?: Kind;
    id?: string;
    defaultMode?: string;
    modes?: BuiltinMode[];
    weather?: WeatherConfig;
    timerPresets?: number[];
    spotifyEnvPath?: string;
    theme?: NotchTheme;
    children?: Snippet;
    transport?: SystemTransport;
    fetcher?: typeof fetch;
    tabId?: string;
    icon?: string;
    isOff?: boolean;
    idleWingWidth?: number;
    peekWingWidth?: number;
    peekHeight?: number;
    panelHeight?: number;
    idleLeft?: Snippet;
    idleRight?: Snippet;
    idle?: Snippet;
    peek?: Snippet;
    panel?: Snippet;
  } = $props();

  // Getter, not a captured transport: createScreen resolves it at subscribe() time, so a transport swap re-subscribes via the $effect below.
  const screen = createScreen(() => transportProp ?? NOOP_TRANSPORT);
  $effect(() => {
    if (kind !== "island") return;
    return screen.subscribe();
  });

  // Context: read first, then (island only) provide. ctx0 is the value at
  // init — its register/unregister are the island's stable closures.
  const getCtx = getContext<(() => NotchContextValue | undefined) | undefined>(NOTCH_CONTEXT);
  const ctx0: NotchContextValue | undefined = getCtx?.();
  const ctx = $derived<NotchContextValue | undefined>(getCtx ? getCtx() : undefined);

  // Reactive: a fetcherProp swap is picked up by later calls (ctx0 is the mount-time context value, whose closures are stable).
  const fetcher = $derived<typeof fetch>(fetcherProp ?? ctx0?.fetcher ?? globalThis.fetch.bind(globalThis));

  let tabs = $state<RegisteredTab[]>([]);
  // Initial-only, as upstream useState(defaultMode ?? …) (NotchIsland.tsx:1312-1314 reads the initializers once at mount): untrack states that semantics explicitly, rather than freezing by accident.
  let activeTabId = $state<string>(untrack(() => defaultMode ?? modes?.[0] ?? (children ? "music" : DEFAULT_MODES[0]!)));
  let lastNonOffTabId = $state<string>(
    untrack(() => defaultMode && defaultMode !== "off" ? defaultMode : (modes?.find((m) => m !== "off") ?? (children ? "music" : "music"))),
  );
  let expansion = $state<IslandExpansion>("idle");
  let motionSpring = $state<SpringPreset>("open");
  let pinned = false;
  let motionDims = { w: 0, h: 0 };
  let hoverInTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverOutTimer: ReturnType<typeof setTimeout> | null = null;

  const builtinModes = $derived<BuiltinMode[]>(modes ?? (children ? [] : DEFAULT_MODES));

  // Island geometry (upstream render body, as one derived).
  const isl = $derived.by(() => {
    const activeMeta = tabs.find((t) => t.id === activeTabId);
    const isActiveOff = Boolean(activeMeta?.isOff);
    const isOffIdle = isActiveOff && expansion === "idle";
    const effectiveTabId = isActiveOff ? lastNonOffTabId : activeTabId;
    const effectiveMeta = tabs.find((t) => t.id === effectiveTabId) ?? activeMeta;

    const notchWidth = Math.round(screen.notchWidth || 179);
    const notchHeight = Math.round(screen.notchHeight || 32);
    const surfaceWidth = Math.floor(Math.min(Math.max(screen.width - 16, 400), 780));
    const cx = surfaceWidth / 2;

    const idleWing = effectiveMeta?.idleWingWidth ?? 36;
    const peekWing = effectiveMeta?.peekWingWidth ?? 154;
    const idleW = isOffIdle ? Math.max(notchWidth - 8, 160) : notchWidth + idleWing * 2;
    const idleH = isOffIdle ? Math.max(notchHeight - 4, 28) : Math.max(notchHeight + 1, 33);
    const peekW = Math.min(surfaceWidth - 28, notchWidth + peekWing * 2);
    const peekH = effectiveMeta?.peekHeight ?? 48;
    const panelHalf = Math.max(340, Math.round(notchWidth / 2) + peekWing + 24);
    const panelW = Math.min(surfaceWidth - 28, panelHalf * 2);
    const panelH = effectiveMeta?.panelHeight ?? 114;
    const surfaceHeight = Math.max(156, panelH + 24);

    const pillWidth = expansion === "idle" ? idleW : expansion === "peek" ? peekW : panelW;
    const pillHeight = expansion === "idle" ? idleH : expansion === "peek" ? peekH : panelH;
    const pillRadius = expansion === "idle" ? (isOffIdle ? 8 : 10) : expansion === "peek" ? 15 : 22;
    const pillEar = expansion === "idle" ? (isOffIdle ? 0 : 6) : expansion === "peek" ? 8 : 10;

    const switcherWidth = tabs.length > 1 ? 4 + tabs.length * 30 : 0;
    const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === activeTabId));

    const geo: IslandGeometry = {
      surfaceWidth,
      surfaceHeight,
      cx,
      notchWidth,
      notchHeight,
      idleW,
      idleH,
      peekW,
      peekH,
      panelW,
      panelH,
      li: Math.round(cx - idleW / 2),
      ri: Math.round(cx + idleW / 2),
      pl: Math.round(cx - peekW / 2) + 10,
      pr: Math.round(cx + peekW / 2) - 10,
      cl: Math.round(cx - panelW / 2) + 18,
      cr: Math.round(cx + panelW / 2) - 18,
      switcherWidth,
    };
    return { isOffIdle, effectiveTabId, surfaceWidth, surfaceHeight, pillWidth, pillHeight, pillRadius, pillEar, switcherWidth, activeIdx, geo };
  });

  // Motion spring (upstream motionRef, updated in an $effect; see header).
  $effect(() => {
    const { pillWidth, pillHeight } = isl;
    if (pillWidth !== motionDims.w || pillHeight !== motionDims.h) {
      const growing = pillWidth > motionDims.w + 1 || pillHeight > motionDims.h + 1;
      motionDims = { w: pillWidth, h: pillHeight };
      motionSpring = growing ? "open" : "close";
    }
  });

  // Tab registration (stable closures, upstream useCallback registerTab).
  function registerTab(tab: RegisteredTab) {
    tabs = (() => {
      const idx = tabs.findIndex((t) => t.id === tab.id);
      if (idx >= 0) {
        const cur = tabs[idx]!;
        if (
          cur.icon === tab.icon &&
          cur.isOff === tab.isOff &&
          cur.idleWingWidth === tab.idleWingWidth &&
          cur.peekWingWidth === tab.peekWingWidth &&
          cur.peekHeight === tab.peekHeight &&
          cur.panelHeight === tab.panelHeight
        ) {
          return tabs;
        }
        const next = tabs.slice();
        next[idx] = tab;
        return next;
      }
      return [...tabs, tab];
    })();
  }
  function unregisterTab(tabId: string) {
    tabs = tabs.some((t) => t.id === tabId) ? tabs.filter((t) => t.id !== tabId) : tabs;
  }
  function selectTab(nextId: string) {
    const target = tabs.find((t) => t.id === nextId);
    activeTabId = nextId;
    if (!target?.isOff) lastNonOffTabId = nextId;
  }

  const ctxValue = $derived<NotchContextValue>({
    activeTabId,
    effectiveTabId: isl.effectiveTabId,
    isOffIdle: isl.isOffIdle,
    expansion,
    motionSpring,
    geo: isl.geo,
    theme,
    weather,
    timerPresets,
    spotifyEnvPath,
    fetcher: fetcherProp,
    registerTab,
    unregisterTab,
  });
  // Mount-time only: Svelte context is provided at init (upstream re-calls setContext per render, but the provider identity is mount-scoped); untrack states the initial-kind semantics.
  if (untrack(() => kind) === "island") {
    setContext(NOTCH_CONTEXT, () => ctxValue);
  }

  // Fallback when the active tab disappears (upstream effect on [tabs, activeTabId, defaultMode]).
  $effect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.id === activeTabId)) {
      const fallback = defaultMode && tabs.some((t) => t.id === defaultMode) ? defaultMode : tabs[0]!.id;
      activeTabId = fallback;
    }
  });

  $effect(() => {
    if (kind !== "island") return;
    return registerControl(id, ([cmd, arg]): string => {
        if (!cmd || cmd === "status") {
          return `${id} mode=${activeTabId} exp=${expansion} tabs=${tabs.map((t) => t.id).join(",")}`;
        }
        if (cmd === "peek") {
          pinned = true;
          expansion = "peek";
          return "ok peek";
        }
        if (cmd === "panel") {
          pinned = true;
          expansion = "panel";
          return "ok panel";
        }
        if (cmd === "idle") {
          pinned = false;
          expansion = "idle";
          return "ok idle";
        }
        if ((cmd === "mode" || cmd === "tab") && arg) {
          if (tabs.some((t) => t.id === arg)) {
            selectTab(arg);
            return `ok mode=${arg}`;
          }
          return `err bad mode (available: ${tabs.map((t) => t.id).join(", ")})`;
        }
        return `err unknown command '${cmd}'`;
      });
  });

  // Hover timers cleanup (upstream unmount effect).
  $effect(() => {
    return () => {
      if (hoverInTimer) clearTimeout(hoverInTimer);
      if (hoverOutTimer) clearTimeout(hoverOutTimer);
    };
  });

  function handleHoverStart() {
    if (hoverOutTimer) {
      clearTimeout(hoverOutTimer);
      hoverOutTimer = null;
    }
    if (expansion === "idle" && !hoverInTimer) {
      hoverInTimer = setTimeout(() => {
        hoverInTimer = null;
        pinned = false;
        expansion = "peek";
      }, 8);
    }
  }
  function handleHoverEnd() {
    if (hoverInTimer) {
      clearTimeout(hoverInTimer);
      hoverInTimer = null;
    }
    if (expansion !== "idle" && !pinned && !hoverOutTimer) {
      const delay = expansion === "peek" ? 110 : 240;
      hoverOutTimer = setTimeout(() => {
        hoverOutTimer = null;
        expansion = "idle";
      }, delay);
    }
  }
  function handleClick() {
    if (hoverInTimer) {
      clearTimeout(hoverInTimer);
      hoverInTimer = null;
    }
    if (hoverOutTimer) {
      clearTimeout(hoverOutTimer);
      hoverOutTimer = null;
    }
    pinned = false;
    expansion = expansion === "panel" ? "idle" : "panel";
  }

  // ---- useRegisterTab (upstream's two effects) ----
  // Registration fields per kind; read inside the effect so changes
  // re-register, exactly upstream's dependency list.
  $effect(() => {
    if (kind === "tab") {
      ctx0?.registerTab({ id: tabId, icon, isOff, idleWingWidth, peekWingWidth, peekHeight, panelHeight });
    } else if (kind === "off") {
      ctx0?.registerTab({ id: "off", icon: "eye.slash.fill", isOff: true, idleWingWidth: 0, peekWingWidth: 154, peekHeight: 48, panelHeight: 88 });
    } else if (kind === "weather") {
      ctx0?.registerTab({ id: "weather", icon: "cloud.sun.fill", isOff: false, idleWingWidth: 42, peekWingWidth: 154, peekHeight: 48, panelHeight: 114 });
    }
  });
  $effect(() => {
    if (kind !== "tab" && kind !== "off" && kind !== "weather") return;
    const unregister = ctx0?.unregisterTab;
    if (!unregister) return;
    const regId = kind === "tab" ? tabId : kind;
    return () => unregister(regId);
  });

  // ================= MusicTab =================
  const envPath = resolveSpotifyEnvPath(ctx0?.spotifyEnvPath);
  const tokenCachePath = join(tmpdir(), `quickzsh-svelte-spotify-${process.getuid?.() ?? 0}.token`);
  let tokenCache = { token: "", expiry: 0 };
  let track = $state<TrackInfo | null>(null);
  let nowMs = $state(Date.now());
  let musicAlive = true;

  $effect(() => {
    if (kind !== "music") return;
    musicAlive = true;
    return () => {
      musicAlive = false;
    };
  });

  async function getToken(forceRefresh = false): Promise<string | null> {
    const now = Date.now() / 1000;
    if (!forceRefresh && tokenCache.token && now < tokenCache.expiry) {
      return tokenCache.token;
    }
    if (!forceRefresh && existsSync(tokenCachePath)) {
      try {
        const parts = readFileSync(tokenCachePath, "utf8").trim().split(/\s+/);
        const expiry = Number(parts[1] ?? 0);
        if (parts[0] && now < expiry) {
          tokenCache = { token: parts[0], expiry };
          return parts[0];
        }
      } catch {}
    }
    const env = parseEnvFile(envPath);
    if (!env?.CLIENT_ID || !env.CLIENT_SECRET || !env.REFRESH_TOKEN) return null;
    try {
      const basic = btoa(`${env.CLIENT_ID}:${env.CLIENT_SECRET}`);
      const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: env.REFRESH_TOKEN });
      const res = await fetcher("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!json.access_token) return null;
      const expiry = now + (json.expires_in ?? 3600) - 60;
      tokenCache = { token: json.access_token, expiry };
      try {
        writeFileSync(tokenCachePath, `${json.access_token} ${Math.floor(expiry)}\n`, { mode: 0o600 });
      } catch {}
      return json.access_token;
    } catch {
      return null;
    }
  }

  async function apiCall(method: string, path: string): Promise<Response | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await getToken(attempt > 0);
      if (!token) return null;
      try {
        const res = await fetcher(`https://api.spotify.com/v1${path}`, {
          method,
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 && attempt === 0) continue;
        return res;
      } catch {
        return null;
      }
    }
    return null;
  }

  async function poll() {
    const res = await apiCall("GET", "/me/player");
    if (!res || !musicAlive) return;
    if (res.status === 204) {
      track = null;
      return;
    }
    if (!res.ok) return;
    try {
      const json = (await res.json()) as SpotifyPlayerResponse;
      if (!musicAlive) return;
      const item = json.item;
      if (!item?.name) {
        track = null;
        return;
      }
      const images = item.album?.images ?? [];
      const artUrl = images[1]?.url ?? images[0]?.url ?? "";
      const artist = item.artists?.[0]?.name ?? "";
      const nextTrack: TrackInfo = {
        title: item.name,
        artist,
        isPlaying: Boolean(json.is_playing),
        progressMs: json.progress_ms ?? 0,
        durationMs: item.duration_ms ?? 0,
        artUrl,
        volume: typeof json.device?.volume_percent === "number" ? json.device.volume_percent : -1,
        supportsVolume: json.device?.supports_volume !== false,
        fetchedAt: Date.now(),
      };
      const prev = track;
      if (
        prev &&
        !nextTrack.isPlaying &&
        !prev.isPlaying &&
        prev.title === nextTrack.title &&
        prev.artist === nextTrack.artist &&
        prev.progressMs === nextTrack.progressMs &&
        prev.durationMs === nextTrack.durationMs &&
        prev.artUrl === nextTrack.artUrl &&
        prev.volume === nextTrack.volume &&
        prev.supportsVolume === nextTrack.supportsVolume
      ) {
        return;
      }
      track = nextTrack;
    } catch {}
  }

  $effect(() => {
    if (kind !== "music") return;
    void poll();
  });
  $effect(() => {
    if (kind !== "music") return;
    const t = setInterval(() => void poll(), 5000);
    return () => clearInterval(t);
  });
  $effect(() => {
    if (kind !== "music") return;
    const t = setInterval(() => {
      const c = getCtx?.();
      if (track?.isPlaying && c && c.expansion !== "idle" && c.effectiveTabId === "music" && !c.isOffIdle) {
        nowMs = Date.now();
      }
    }, 1000);
    return () => clearInterval(t);
  });
  $effect(() => {
    if (kind !== "music") return;
    ctx0?.registerTab({
      id: "music",
      icon: "music.note",
      isOff: false,
      idleWingWidth: 36,
      peekWingWidth: 164,
      peekHeight: 52,
      panelHeight: track ? 114 : 88,
    });
  });
  $effect(() => {
    if (kind !== "music") return;
    const unregister = ctx0?.unregisterTab;
    if (!unregister) return;
    return () => unregister("music");
  });

  function sendAction(method: string, path: string, optimistic?: (prev: TrackInfo) => TrackInfo) {
    if (optimistic && track) {
      track = optimistic(track);
    }
    void apiCall(method, path).then(() => {
      setTimeout(() => void poll(), 300);
    });
  }

  const mv = $derived.by(() => {
    const c = ctx;
    if (!c) return null;
    const { geo, expansion: exp } = c;
    const isTabActive = c.effectiveTabId === "music" && !c.isOffIdle;
    const t = track;
    if (!t) {
      const boxSize = exp === "panel" ? 56 : exp === "peek" ? 28 : 24;
      const boxX = exp === "panel" ? geo.cl : exp === "peek" ? geo.pl : geo.li + 6;
      const boxY = exp === "panel" ? 16 : exp === "peek" ? 10 : 4.5;
      const boxR = exp === "panel" ? 12 : exp === "peek" ? 7 : 6;
      const glyphScale = exp === "panel" ? 1 : exp === "peek" ? 0.62 : 0.58;
      const textScale = exp === "panel" ? 1 : exp === "peek" ? 0.8 : 0.72;
      const textPos = scaledTopLeft(
        exp === "panel" ? geo.cl + 70 : exp === "peek" ? geo.pl + 38 : geo.li + 32,
        exp === "panel" ? 26 : 10,
        180,
        38,
        textScale,
      );
      return { isTabActive, track: null, boxSize, boxX, boxY, boxR, glyphScale, textScale, textPos, accent: c.theme.accentColor ?? "accent" };
    }
    const currentNow = Math.max(nowMs, Date.now());
    const elapsedMs = Math.min(
      t.durationMs,
      t.isPlaying ? t.progressMs + Math.max(0, currentNow - t.fetchedAt) : t.progressMs,
    );
    const progress = t.durationMs > 0 ? elapsedMs / t.durationMs : 0;
    const artSize = exp === "panel" ? 56 : exp === "peek" ? 28 : 24;
    const artX = exp === "panel" ? geo.cl : exp === "peek" ? geo.pl : geo.li + 6;
    const artY = exp === "panel" ? 14 : exp === "peek" ? 8 : 4.5;
    const artR = exp === "panel" ? 12 : exp === "peek" ? 7 : 6;
    const eqX = exp === "panel" ? geo.cr - geo.switcherWidth - 30 : exp === "peek" ? geo.pr - 20 : geo.ri - 24;
    const eqY = exp === "panel" ? 17 : exp === "peek" ? 15 : 9;
    const notchLeft = geo.cx - geo.notchWidth / 2;
    const peekTextW = Math.max(80, Math.floor(notchLeft - (geo.pl + 38) - 8));
    const panelTitleW = Math.max(120, Math.floor(notchLeft - (geo.cl + 70) - 10));
    const panelArtistW = Math.max(100, Math.floor(geo.cx - 58 - (geo.cl + 70)));
    const titleScale = exp === "panel" ? 1 : exp === "peek" ? 0.8 : 0.72;
    const titleW = Math.round((exp === "panel" ? panelTitleW : peekTextW) / titleScale);
    const titlePos = scaledTopLeft(
      exp === "panel" ? geo.cl + 70 : exp === "peek" ? geo.pl + 38 : geo.li + 32,
      exp === "panel" ? 22 : exp === "peek" ? 7 : 6,
      titleW,
      20,
      titleScale,
    );
    const artistScale = exp === "panel" ? 1 : exp === "peek" ? 0.84 : 0.76;
    const artistW = Math.round((exp === "panel" ? panelArtistW : peekTextW) / artistScale);
    const artistPos = scaledTopLeft(
      exp === "panel" ? geo.cl + 70 : exp === "peek" ? geo.pl + 38 : geo.li + 32,
      exp === "panel" ? 43 : exp === "peek" ? 22 : 19,
      artistW,
      17,
      artistScale,
    );
    const ctlCenterX = exp === "panel" ? geo.cx : exp === "peek" ? geo.pr - 72 : geo.cx + geo.notchWidth / 2 + 44;
    const ctlY = exp === "panel" ? 58 : exp === "peek" ? 22 : 21;
    const ctlStep = exp === "panel" ? 40 : 32;
    const ctlDiameter = exp === "panel" ? 32 : 28;
    const ctlHalf = ctlDiameter * 0.5;
    const trackX = exp === "panel" ? geo.cl : exp === "peek" ? geo.pl : geo.li + 8;
    const trackY = exp === "panel" ? 88 : exp === "peek" ? 43 : 29;
    const trackW = exp === "panel" ? geo.cr - geo.cl : exp === "peek" ? geo.pr - geo.pl : Math.max(40, geo.idleW - 16);
    return {
      isTabActive, track: t, elapsedMs, progress,
      artSize, artX, artY, artR, eqX, eqY, titleScale, titleW, titlePos, artistScale, artistW, artistPos,
      ctlCenterX, ctlY, ctlStep, ctlDiameter, ctlHalf, trackX, trackY, trackW,
      accent: c.theme.accentColor ?? "accent",
    };
  });

  // ================= WeatherTab =================
  let weatherData = $state<WeatherData>({
    symbol: "cloud.sun.fill",
    temp: "--°",
    condition: "Weather",
    high: "--°",
    low: "--°",
    location: ctx0?.weather?.location ?? "San Francisco",
    hourly: [],
  });
  let weatherAlive = true;
  $effect(() => {
    if (kind !== "weather") return;
    weatherAlive = true;
    return () => {
      weatherAlive = false;
    };
  });

  async function refreshWeather() {
    const c = getCtx?.();
    const location = c?.weather?.location ?? "San Francisco";
    const latitude = c?.weather?.latitude ?? 37.7749;
    const longitude = c?.weather?.longitude ?? -122.4194;
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      "&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day" +
      "&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&forecast_hours=6&timezone=auto";
    try {
      const res = await fetcher(url);
      if (!res.ok || !weatherAlive) return;
      const json = (await res.json()) as OpenMeteoResponse;
      if (!weatherAlive) return;
      const cur = json.current;
      if (!cur || typeof cur.temperature_2m !== "number") return;
      const temp = Math.round(cur.temperature_2m);
      const code = Number(cur.weather_code ?? 0);
      const isDay = cur.is_day !== 0;
      const hi = typeof json.daily?.temperature_2m_max?.[0] === "number" ? Math.round(json.daily.temperature_2m_max[0]) : temp;
      const lo = typeof json.daily?.temperature_2m_min?.[0] === "number" ? Math.round(json.daily.temperature_2m_min[0]) : temp;
      const hourly: HourlyForecast[] = [];
      const times = json.hourly?.time ?? [];
      const temps = json.hourly?.temperature_2m ?? [];
      const codes = json.hourly?.weather_code ?? [];
      const days = json.hourly?.is_day ?? [];
      const limit = Math.min(6, times.length, temps.length, codes.length, days.length);
      for (let i = 1; i < limit; i++) {
        hourly.push({
          hour: formatHour(times[i]!),
          symbol: weatherSymbol(codes[i]!, days[i]! !== 0),
          temp: `${Math.round(temps[i]!)}°`,
        });
      }
      weatherData = {
        symbol: weatherSymbol(code, isDay),
        temp: `${temp}°`,
        condition: weatherCondition(code),
        high: `${hi}°`,
        low: `${lo}°`,
        location,
        hourly,
      };
    } catch {}
  }

  $effect(() => {
    if (kind !== "weather") return;
    void refreshWeather();
  });
  $effect(() => {
    if (kind !== "weather") return;
    const t = setInterval(() => void refreshWeather(), 600_000);
    return () => clearInterval(t);
  });

  const wv = $derived.by(() => {
    const c = ctx;
    if (!c) return null;
    const { geo, expansion: exp } = c;
    const isTabActive = c.effectiveTabId === "weather" && !c.isOffIdle;
    const iconCX = exp === "panel" ? geo.cl + 22 : exp === "peek" ? geo.pl + 14 : geo.li + 20;
    const iconCY = exp === "panel" ? 39 : exp === "peek" ? 23 : 16.5;
    const iconScale = exp === "panel" ? 1 : exp === "peek" ? 0.52 : 0.47;
    const tempBoxW = 72;
    const tempBoxH = 42;
    const tempCX = exp === "panel" ? geo.cl + 54 + tempBoxW / 2 : exp === "peek" ? geo.pr - 22 : geo.ri - 22;
    const tempCY = exp === "panel" ? 39 : exp === "peek" ? 23 : 16.5;
    const tempScale = exp === "panel" ? 1 : exp === "peek" ? 0.43 : 0.39;
    const detailScale = exp === "panel" ? 1 : 0.8;
    const detailPos = scaledTopLeft(
      exp === "panel" ? geo.cl + 132 : exp === "peek" ? geo.pl + 34 : geo.li + 34,
      exp === "panel" ? 21 : 9,
      220,
      38,
      detailScale,
    );
    return { isTabActive, iconCX, iconCY, iconScale, tempBoxW, tempBoxH, tempCX, tempCY, tempScale, detailScale, detailPos };
  });

  // ================= TimerTab =================
  const initialPresets = ctx0?.timerPresets?.length ? ctx0.timerPresets : [5, 15, 25];
  const initialMins = initialPresets[initialPresets.length - 1] ?? 25;
  let durationMs = $state(initialMins * 60_000);
  let remainingMs = $state(initialMins * 60_000);
  let running = $state(false);
  let done = $state(false);
  let timerEndAt = 0;

  $effect(() => {
    if (kind !== "timer") return;
    const t = setInterval(() => {
      if (!running) return;
      const left = Math.max(0, timerEndAt - Date.now());
      remainingMs = left;
      if (left <= 0) {
        running = false;
        done = true;
      }
    }, 250);
    return () => clearInterval(t);
  });

  const secs = $derived(Math.ceil(remainingMs / 1000));
  const formatted = $derived(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`);
  const isPaused = $derived(!running && !done && remainingMs < durationMs);
  const statusLabel = $derived(done ? "Time's up" : running ? "Running" : isPaused ? "Paused" : "Ready");
  const showIdleTime = $derived(running || isPaused);

  $effect(() => {
    if (kind !== "timer") return;
    ctx0?.registerTab({
      id: "timer",
      icon: "timer",
      isOff: false,
      idleWingWidth: showIdleTime ? 59 : 36,
      peekWingWidth: 154,
      peekHeight: 48,
      panelHeight: 88,
    });
  });
  $effect(() => {
    if (kind !== "timer") return;
    const unregister = ctx0?.unregisterTab;
    if (!unregister) return;
    return () => unregister("timer");
  });

  function toggleTimer() {
    if (running) {
      remainingMs = Math.max(0, timerEndAt - Date.now());
      running = false;
      return;
    }
    const base = done || remainingMs <= 0 ? durationMs : remainingMs;
    timerEndAt = Date.now() + base;
    remainingMs = base;
    done = false;
    running = true;
  }
  function resetTimer() {
    running = false;
    done = false;
    remainingMs = durationMs;
  }
  function selectPreset(mins: number) {
    const ms = mins * 60_000;
    running = false;
    done = false;
    durationMs = ms;
    remainingMs = ms;
  }

  const tv = $derived.by(() => {
    const c = ctx;
    if (!c) return null;
    const { geo, expansion: exp } = c;
    const presets = c.timerPresets.length ? c.timerPresets : [5, 15, 25];
    const isTabActive = c.effectiveTabId === "timer" && !c.isOffIdle;
    const iconX = exp === "panel" ? geo.cl : exp === "peek" ? geo.pl + 2 : geo.li + 8;
    const iconY = exp === "panel" ? 22 : exp === "peek" ? 13 : 5.5;
    const timeBoxW = 104;
    const timeBoxH = 42;
    const timeCX = exp === "panel" ? geo.cl + 4 + timeBoxW / 2 : exp === "peek" ? geo.pl + 56 : geo.ri - 30;
    const timeCY = exp === "panel" ? 35 : exp === "peek" ? 23 : 16.5;
    const timeScale = exp === "panel" ? 1 : exp === "peek" ? 0.44 : 0.39;
    const startX = exp === "panel" ? Math.round(geo.cx - 37) : geo.pr - 66;
    const resetX = startX + 44;
    const btnY = exp === "panel" ? 41 : 10;
    return { presets, isTabActive, iconX, iconY, timeBoxW, timeBoxH, timeCX, timeCY, timeScale, startX, resetX, btnY, accent: c.theme.accentColor ?? "accent" };
  });
</script>

{#if kind === "island"}
  <Surface
    id={id}
    anchor="notch"
    screen="builtin"
    width={isl.surfaceWidth}
    height={isl.surfaceHeight}
    level="above-menu"
    background="clear"
    radius={0}
    clickThrough="auto"
    suppressMenuBar
  >
    <Column width={isl.surfaceWidth} height={isl.surfaceHeight} align="center">
      <Box
        width={isl.pillWidth}
        height={isl.pillHeight}
        align="center"
        background={theme.background ?? "notch"}
        borderColor={expansion === "idle" ? "clear" : (theme.rimColor ?? "rim")}
        borderWidth={0.75}
        radius={isl.pillRadius}
        earRadius={isl.pillEar}
        shadow
        shadowOpacity={expansion === "idle" ? 0 : expansion === "peek" ? 0.28 : 0.45}
        shadowRadius={16}
        shadowOffsetY={6}
        clip
        cursor="default"
        spring={motionSpring}
        onHoverStart={handleHoverStart}
        onHoverEnd={handleHoverEnd}
        onClick={handleClick}
      >
        <Box
          position="absolute"
          x={(isl.pillWidth - isl.surfaceWidth) / 2}
          y={0}
          width={isl.surfaceWidth}
          height={isl.surfaceHeight}
        >
          {#each builtinModes as mode (mode)}
            <SelfComp kind={mode} />
          {/each}
          {@render children?.()}
          {#if tabs.length > 1}
            <Segmented
              position="absolute"
              x={isl.geo.cr - isl.switcherWidth}
              y={12}
              width={isl.switcherWidth}
              height={24}
              icons={tabs.map((tab) => tab.icon)}
              value={isl.activeIdx}
              size={11.5}
              weight="semibold"
              background="#ffffff17"
              fillColor="primary"
              tint="ink"
              color="dim"
              hover={{ background: "#ffffff24" }}
              opacity={expansion === "panel" ? 1 : 0}
              spring="snappy"
              onChange={(idx: number) => {
                const target = tabs[Math.round(idx)];
                if (target) selectTab(target.id);
              }}
            />
          {/if}
        </Box>
      </Box>
    </Column>
  </Surface>
{:else if kind === "tab"}
  {#if ctx && !(ctx.isOffIdle && ctx.activeTabId === tabId) && ctx.effectiveTabId === tabId}
    {#if ctx.expansion === "idle"}
      {@const wing = Math.max(16, idleWingWidth - 6)}
      {@const leftSlot = idleLeft ?? (idle ? "icon" : null)}
      {#if leftSlot || idleRight || idle}
        <Row position="absolute" x={ctx.geo.li} y={0} width={ctx.geo.idleW} height={ctx.geo.idleH} align="center" paddingX={6}>
          <Row width={wing} height={ctx.geo.idleH} align="center" justify="center">
            {#if idleLeft}{@render idleLeft()}{:else if idle}<Icon name={icon} size={13} color={ctx.theme.accentColor ?? "primary"} />{/if}
          </Row>
          <Spacer width={ctx.geo.notchWidth} />
          <Row width={wing} height={ctx.geo.idleH} align="center" justify="center">
            {#if idleRight}{@render idleRight()}{:else if idle}{@render idle()}{/if}
          </Row>
        </Row>
      {/if}
    {:else if ctx.expansion === "peek"}
      <Row
        position="absolute"
        x={ctx.geo.pl}
        y={0}
        width={ctx.geo.pr - ctx.geo.pl}
        height={ctx.geo.peekH}
        align="center"
        justify="center"
        gap={10}
        enter="fade"
      >
        {#if peek}{@render peek()}{:else if idle}{@render idle()}{/if}
      </Row>
    {:else}
      <Box
        position="absolute"
        x={ctx.geo.cl}
        y={14}
        width={ctx.geo.cr - ctx.geo.cl}
        height={Math.max(40, ctx.geo.panelH - 26)}
        enter="fade"
      >
        {#if panel}{@render panel()}{:else if peek}{@render peek()}{:else if idle}{@render idle()}{/if}
      </Box>
    {/if}
  {/if}
{:else if kind === "music"}
  {#if mv}
    {#if mv.track === null}
      <Box
        position="absolute"
        x={0}
        y={0}
        width={ctx!.geo.surfaceWidth}
        height={ctx!.geo.surfaceHeight}
        opacity={mv.isTabActive ? 1 : 0}
        spring="snappy"
      >
        <Box
          position="absolute"
          x={mv.boxX}
          y={mv.boxY}
          width={mv.boxSize}
          height={mv.boxSize}
          radius={mv.boxR}
          background="surface"
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        />
        <Box
          position="absolute"
          x={mv.boxX + mv.boxSize * 0.5 - 14}
          y={mv.boxY + mv.boxSize * 0.5 - 14}
          width={28}
          height={28}
          align="center"
          justify="center"
          scale={mv.glyphScale}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        >
          <Icon name="music.note" size={22} weight="semibold" color="dim" />
        </Box>
        <Column
          position="absolute"
          x={mv.textPos.x}
          y={mv.textPos.y}
          width={180}
          height={38}
          gap={2}
          scale={mv.textScale}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        >
          <Text size={15} weight="semibold" color="dim">Nothing playing</Text>
          <Text size={12.5} weight="medium" color="faint">Spotify</Text>
        </Column>
      </Box>
    {:else}
      {@const t = mv.track}
      <Box
        position="absolute"
        x={0}
        y={0}
        width={ctx!.geo.surfaceWidth}
        height={ctx!.geo.surfaceHeight}
        opacity={mv.isTabActive ? 1 : 0}
        spring="snappy"
      >
        {#if t.artUrl}
          <Image
            position="absolute"
            x={mv.artX}
            y={mv.artY}
            width={mv.artSize}
            height={mv.artSize}
            radius={mv.artR}
            src={t.artUrl}
            clip
            spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          />
        {:else}
          <Box
            position="absolute"
            x={mv.artX}
            y={mv.artY}
            width={mv.artSize}
            height={mv.artSize}
            radius={mv.artR}
            background="surface"
            align="center"
            justify="center"
            spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          >
            <Icon name="music.note" size={14} color="dim" />
          </Box>
        {/if}
        <Equalizer
          position="absolute"
          x={mv.eqX}
          y={mv.eqY}
          width={18}
          height={14}
          playing={t.isPlaying}
          color={mv.accent}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        />
        <Box
          position="absolute"
          x={mv.titlePos.x}
          y={mv.titlePos.y}
          width={mv.titleW}
          height={20}
          scale={mv.titleScale}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        >
          <Marquee
            size={15}
            weight="semibold"
            color={t.isPlaying ? "primary" : "dim"}
            width={mv.titleW}
            height={20}
            spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          >{t.title}</Marquee>
        </Box>
        <Box
          position="absolute"
          x={mv.artistPos.x}
          y={mv.artistPos.y}
          width={mv.artistW}
          height={17}
          scale={mv.artistScale}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
        >
          <Marquee
            size={12.5}
            weight="medium"
            color={t.isPlaying ? "dim" : "faint"}
            width={mv.artistW}
            height={17}
            spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          >{t.artist || "Spotify"}</Marquee>
        </Box>
        <Button
          position="absolute"
          x={mv.ctlCenterX - mv.ctlStep - mv.ctlHalf}
          y={mv.ctlY - mv.ctlHalf}
          width={mv.ctlDiameter}
          height={mv.ctlDiameter}
          icon="backward.fill"
          size={13.5}
          diameter={mv.ctlDiameter}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          onClick={() => sendAction("POST", "/me/player/previous")}
        />
        <Button
          position="absolute"
          x={mv.ctlCenterX - mv.ctlHalf}
          y={mv.ctlY - mv.ctlHalf}
          width={mv.ctlDiameter}
          height={mv.ctlDiameter}
          icon={t.isPlaying ? "pause.fill" : "play.fill"}
          size={15}
          diameter={mv.ctlDiameter}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          onClick={() =>
            sendAction("PUT", t.isPlaying ? "/me/player/pause" : "/me/player/play", (p) => ({
              ...p,
              isPlaying: !p.isPlaying,
              progressMs: mv.elapsedMs,
              fetchedAt: Date.now(),
            }))}
        />
        <Button
          position="absolute"
          x={mv.ctlCenterX + mv.ctlStep - mv.ctlHalf}
          y={mv.ctlY - mv.ctlHalf}
          width={mv.ctlDiameter}
          height={mv.ctlDiameter}
          icon="forward.fill"
          size={13.5}
          diameter={mv.ctlDiameter}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          onClick={() => sendAction("POST", "/me/player/next")}
        />
        <Row
          position="absolute"
          x={ctx!.geo.cr - 148}
          y={50}
          width={148}
          align="center"
          gap={6}
          opacity={ctx!.expansion === "panel" && t.supportsVolume && t.volume >= 0 ? 1 : 0}
          spring={mv.isTabActive ? "snappy" : undefined}
        >
          <Icon name="speaker.fill" size={11} color="dim" />
          <Slider
            flex={1}
            height={16}
            baseHeight={5}
            hoverHeight={7}
            knobSize={11}
            value={Math.max(0, t.volume) / 100}
            fillColor="primary"
            onCommit={(frac: number) => {
              const pct = Math.round(frac * 100);
              sendAction("PUT", `/me/player/volume?volume_percent=${pct}`, (p) => ({ ...p, volume: pct }));
            }}
          />
          <Icon name="speaker.wave.3.fill" size={11} color="dim" />
        </Row>
        <Slider
          position="absolute"
          x={mv.trackX}
          y={mv.trackY - 8}
          width={mv.trackW}
          height={16}
          baseHeight={ctx!.expansion === "panel" ? 4 : 3}
          hoverHeight={ctx!.expansion === "panel" ? 6 : 3}
          knobSize={10}
          showKnobOnHover={ctx!.expansion === "panel"}
          value={mv.progress}
          fillColor={mv.accent}
          opacity={ctx!.expansion !== "idle" ? 1 : 0}
          spring={mv.isTabActive ? ctx!.motionSpring : undefined}
          onCommit={(frac: number) => {
            const targetMs = Math.round(frac * t.durationMs);
            sendAction("PUT", `/me/player/seek?position_ms=${targetMs}`, (p) => ({
              ...p,
              progressMs: targetMs,
              fetchedAt: Date.now(),
            }));
          }}
        />
        <Text
          position="absolute"
          x={ctx!.geo.cl}
          y={95}
          width={48}
          height={14}
          size={10.5}
          color="dim"
          tabular
          opacity={ctx!.expansion === "panel" ? 1 : 0}
          spring={mv.isTabActive ? "snappy" : undefined}
        >{formatDuration(mv.elapsedMs)}</Text>
        <Text
          position="absolute"
          x={ctx!.geo.cr - 48}
          y={95}
          width={48}
          height={14}
          size={10.5}
          color="dim"
          textAlign="right"
          tabular
          opacity={ctx!.expansion === "panel" ? 1 : 0}
          spring={mv.isTabActive ? "snappy" : undefined}
        >-{formatDuration(Math.max(0, t.durationMs - mv.elapsedMs))}</Text>
      </Box>
    {/if}
  {/if}
{:else if kind === "weather"}
  {#if wv && ctx}
    <Box
      position="absolute"
      x={0}
      y={0}
      width={ctx.geo.surfaceWidth}
      height={ctx.geo.surfaceHeight}
      opacity={wv.isTabActive ? 1 : 0}
      spring="snappy"
    >
      <Box
        position="absolute"
        x={Math.round(wv.iconCX - 18)}
        y={Math.round(wv.iconCY - 18)}
        width={36}
        height={36}
        align="center"
        justify="center"
        scale={wv.iconScale}
        spring={wv.isTabActive ? ctx.motionSpring : undefined}
      >
        <Icon name={weatherData.symbol} size={30} weight="regular" color="primary" />
      </Box>
      <Box
        position="absolute"
        x={Math.round(wv.tempCX - wv.tempBoxW / 2)}
        y={Math.round(wv.tempCY - wv.tempBoxH / 2)}
        width={wv.tempBoxW}
        height={wv.tempBoxH}
        align="center"
        justify="center"
        scale={wv.tempScale}
        spring={wv.isTabActive ? ctx.motionSpring : undefined}
      >
        <Text size={34} weight="semibold" textAlign="center" tabular>{weatherData.temp}</Text>
      </Box>
      <Column
        position="absolute"
        x={wv.detailPos.x}
        y={wv.detailPos.y}
        width={220}
        height={38}
        gap={2}
        scale={wv.detailScale}
        opacity={ctx.expansion !== "idle" ? 1 : 0}
        spring={wv.isTabActive ? ctx.motionSpring : undefined}
      >
        <Text size={15} weight="semibold">{weatherData.condition}</Text>
        <Text size={12.5} weight="medium" color="dim">{weatherData.location} · H {weatherData.high}  L {weatherData.low}</Text>
      </Column>
      {#if weatherData.hourly.length > 0}
        <Row
          position="absolute"
          x={ctx.geo.cl}
          y={82}
          width={ctx.geo.cr - ctx.geo.cl}
          align="center"
          justify="between"
          opacity={ctx.expansion === "panel" ? 1 : 0}
          spring={wv.isTabActive ? "snappy" : undefined}
        >
          {#each weatherData.hourly as h (h.hour)}
            <Row align="center" gap={5}>
              <Text size={11} weight="medium" color="dim">{h.hour}</Text>
              <Icon name={h.symbol} size={11.5} weight="medium" color="primary" />
              <Text size={12} weight="medium" tabular>{h.temp}</Text>
            </Row>
          {/each}
        </Row>
      {/if}
    </Box>
  {/if}
{:else if kind === "timer"}
  {#if tv && ctx}
    <Box
      position="absolute"
      x={0}
      y={0}
      width={ctx.geo.surfaceWidth}
      height={ctx.geo.surfaceHeight}
      opacity={tv.isTabActive ? 1 : 0}
      spring="snappy"
    >
      <Box
        position="absolute"
        x={tv.iconX}
        y={tv.iconY}
        width={22}
        height={22}
        align="center"
        justify="center"
        opacity={ctx.expansion !== "panel" ? 1 : 0}
        spring={tv.isTabActive ? ctx.motionSpring : undefined}
      >
        <Icon name="timer" size={14} weight="semibold" color={running ? tv.accent : "primary"} />
      </Box>
      <Box
        position="absolute"
        x={Math.round(tv.timeCX - tv.timeBoxW / 2)}
        y={Math.round(tv.timeCY - tv.timeBoxH / 2)}
        width={tv.timeBoxW}
        height={tv.timeBoxH}
        align="center"
        justify="center"
        scale={tv.timeScale}
        opacity={ctx.expansion !== "idle" || showIdleTime ? 1 : 0}
        spring={tv.isTabActive ? ctx.motionSpring : undefined}
      >
        <Text size={34} weight="semibold" textAlign="center" tabular color={done ? tv.accent : "primary"}>{formatted}</Text>
      </Box>
      <Box
        position="absolute"
        x={ctx.geo.cl + 6}
        y={58}
        opacity={ctx.expansion === "panel" ? 1 : 0}
        spring={tv.isTabActive ? "snappy" : undefined}
      >
        <Text size={12} weight="medium" color="dim">{statusLabel}</Text>
      </Box>
      <Button
        position="absolute"
        x={tv.startX}
        y={tv.btnY}
        width={30}
        height={30}
        icon={running ? "pause.fill" : "play.fill"}
        size={14}
        diameter={30}
        opacity={ctx.expansion !== "idle" ? 1 : 0}
        spring={tv.isTabActive ? ctx.motionSpring : undefined}
        onClick={toggleTimer}
      />
      <Button
        position="absolute"
        x={tv.resetX}
        y={tv.btnY}
        width={30}
        height={30}
        icon="arrow.counterclockwise"
        size={13}
        diameter={30}
        opacity={ctx.expansion !== "idle" ? 1 : 0}
        spring={tv.isTabActive ? ctx.motionSpring : undefined}
        onClick={resetTimer}
      />
      <Row
        position="absolute"
        x={ctx.geo.cr - (tv.presets.length * 46 - 6)}
        y={44}
        align="center"
        gap={6}
        opacity={ctx.expansion === "panel" ? 1 : 0}
        spring={tv.isTabActive ? "snappy" : undefined}
      >
        {#each tv.presets as mins (mins)}
          <Button
            label={`${mins}m`}
            width={40}
            height={24}
            active={durationMs === mins * 60_000}
            onClick={() => selectPreset(mins)}
          />
        {/each}
      </Row>
    </Box>
  {/if}
{/if}
<!-- kind "off" (OffTab): registers itself (effect above), renders null, as upstream. -->
