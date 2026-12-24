/**
 * NotchIsland through the real pipeline (host + compiled .svelte), with a
 * fake SystemTransport (screen topic injected) and a fake `fetcher` seam
 * (Spotify token/player + Open-Meteo canned responses — NO live network).
 * Asserts: surface spec, pill geometry per expansion, builtin modes
 * (music empty/track, weather, timer, off), tab switching (ctl + segmented
 * + hover/click), control replies, custom-tab registration via children,
 * and the standalone tab wrappers.
 *
 * Run: `bun test runtime/parts/notch.test.ts`
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import "../hooks/hooks-preload.ts"; // correct .svelte.ts loader FIRST (float.test.ts header)
import "../plugin"; // register the Bun plugin before any .svelte import
import hostRenderer, { createHost } from "../host/index";
// @ts-expect-error deep internal import (FloatBar pattern): snippet wrapping for hand-built children
import * as client from "../../node_modules/svelte/src/internal/client/index.js";
import { dispatchControl } from "../registries.ts";
import type { RuntimeMessage, UINode } from "../protocol";
import type { SystemMessage, SystemTransport } from "../hooks/transport.ts";

class FakeTransport implements SystemTransport {
  sent: RuntimeMessage[] = [];
  private listeners = new Set<(m: SystemMessage) => void>();
  send(message: RuntimeMessage) {
    this.sent.push(message);
  }
  onSystem(listener: (m: SystemMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(message: SystemMessage) {
    for (const l of [...this.listeners]) l(message);
  }
}

const hosts: { unmount(): void }[] = [];
afterAll(() => {
  for (const h of hosts) h.unmount();
});

let NotchIsland: any;
let MusicTab: any;
let WeatherTab: any;
let TimerTab: any;
let OffTab: any;
let NotchTab: any;
let notchModule: any;
beforeAll(async () => {
  notchModule = await import("./NotchIsland.svelte");
  NotchIsland = notchModule.default;
  MusicTab = notchModule.MusicTab;
  WeatherTab = notchModule.WeatherTab;
  TimerTab = notchModule.TimerTab;
  OffTab = notchModule.OffTab;
  NotchTab = notchModule.NotchTab;
  for (const c of [NotchIsland, MusicTab, WeatherTab, TimerTab, OffTab, NotchTab]) {
    expect(typeof c).toBe("function");
  }
});

const SCREEN = {
  width: 1512,
  height: 982,
  visibleWidth: 1512,
  visibleHeight: 944,
  scale: 2,
  hasNotch: true,
  notchWidth: 186,
  notchHeight: 38,
  notchCenterX: 756,
  menuBarHeight: 38,
  displays: [],
};

function mount(component: any, props: Record<string, any> = {}) {
  const messages: RuntimeMessage[] = [];
  const host = createHost({ send: (m) => messages.push(m) }, { id: "notch-test" });
  hosts.push(host);
  host.mount(component, props);
  return { host, messages };
}

function findAll(node: UINode | undefined, pred: (n: UINode) => boolean): UINode[] {
  if (!node) return [];
  return [...(pred(node) ? [node] : []), ...(node.children ?? []).flatMap((c) => findAll(c, pred))];
}
function find(node: UINode | undefined, pred: (n: UINode) => boolean): UINode | undefined {
  return findAll(node, pred)[0];
}
// Nodes are located structurally (upstream `key` props are not part of the
// primitives' prop types in this runtime, so the port does not emit them).
function parentOf(root: UINode | undefined, pred: (n: UINode) => boolean): UINode | undefined {
  if (!root) return undefined;
  for (const c of root.children ?? []) {
    if (pred(c)) return root;
    const hit = parentOf(c, pred);
    if (hit) return hit;
  }
  return undefined;
}
function stageWith(host: any, pred: (n: UINode) => boolean): UINode | undefined {
  const roots = pillOf(host).children![0]!.children!.filter((n) => n.type !== "segmented");
  return roots.find((r) => find(r, pred) || pred(r));
}
const segOf = (root: UINode | undefined) => find(root, (n) => n.type === "segmented")!;
const isMusicStage = (n: UINode) => n.type === "equalizer";
const isWeatherStage = (n: UINode) => n.type === "text" && n.size === 34 && (n.text ?? "").includes("°");
const isTimerStage = (n: UINode) => n.type === "button" && n.label === "5m";
const timerStart = (root: UINode | undefined) => find(root, (n) => n.type === "button" && n.diameter === 30 && n.size === 14)!;
function pillOf(host: any): UINode {
  // surface root -> Column -> pill Box
  return host.tree()!.children![0]!;
}

async function settle(host: any, transport: FakeTransport, ms = 30) {
  await Bun.sleep(ms);
  host.flush();
}

// dispatchControl bypasses host.dispatch (which flushes itself), so a
// microtask tick is needed before host.flush() renders the new state.
async function flushHost(host: any) {
  await Bun.sleep(0);
  host.flush();
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const TRACK_PAYLOAD = {
  is_playing: true,
  progress_ms: 65_000,
  device: { volume_percent: 42, supports_volume: true },
  item: {
    name: "Blue in Green",
    duration_ms: 327_000,
    artists: [{ name: "Miles Davis" }],
    album: { images: [{ url: "https://img.example/640.jpg" }, { url: "https://img.example/300.jpg" }] },
  },
};

const WEATHER_PAYLOAD = {
  current: { temperature_2m: 21.6, weather_code: 0, is_day: 1 },
  daily: { temperature_2m_max: [24.4], temperature_2m_min: [13.2] },
  hourly: {
    time: ["2026-12-25T02:00", "2026-12-25T03:00", "2026-12-25T04:00", "2026-12-25T05:00"],
    temperature_2m: [20.1, 19.8, 19.2, 18.7],
    weather_code: [0, 1, 2, 3],
    is_day: [0, 0, 1, 1],
  },
};

interface FetchCall {
  url: string;
  method?: string;
  body?: string;
  auth?: string;
}

function makeFetcher(opts: { player?: any; weather?: any } = {}) {
  const calls: FetchCall[] = [];
  const fetcher = async (url: any, init: any = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method, body: init.body ? String(init.body) : undefined, auth: init.headers?.Authorization });
    if (u.includes("accounts.spotify.com/api/token")) {
      return jsonResponse({ access_token: "tok-test", expires_in: 3600 });
    }
    if (u.includes("api.spotify.com/v1/me/player")) {
      if (init.method && init.method !== "GET") return jsonResponse({}, 200);
      if (opts.player === 204) return jsonResponse({}, 204);
      return jsonResponse(opts.player ?? TRACK_PAYLOAD);
    }
    if (u.includes("api.open-meteo.com")) {
      return jsonResponse(opts.weather ?? WEATHER_PAYLOAD);
    }
    throw new Error(`unexpected fetch in test: ${u}`);
  };
  return { fetcher: fetcher as typeof fetch, calls };
}

let envDir: string;
let envPath: string;
const tokenCachePath = join(tmpdir(), `quickzsh-svelte-spotify-${process.getuid?.() ?? 0}.token`);

beforeAll(() => {
  envDir = mkdtempSync(join(tmpdir(), "notch-env-"));
  envPath = join(envDir, ".env");
  writeFileSync(envPath, "CLIENT_ID=cid\nCLIENT_SECRET=csecret\nREFRESH_TOKEN=rtok\n");
  // Deterministic token path: stale cache from a previous run must not leak.
  try {
    unlinkSync(tokenCachePath);
  } catch {}
});
afterAll(() => {
  try {
    unlinkSync(tokenCachePath);
  } catch {}
  rmSync(envDir, { recursive: true, force: true });
});

function islandProps(transport: FakeTransport, fetcher: typeof fetch, extra: Record<string, any> = {}) {
  return {
    id: "island",
    transport,
    fetcher,
    spotifyEnvPath: envPath,
    weather: { location: "San Francisco", latitude: 37.7749, longitude: -122.4194 },
    timerPresets: [5, 15, 25],
    ...extra,
  };
}

describe("NotchIsland", () => {
  test("exports: default + all tab wrappers + types module shape", () => {
    expect(typeof NotchIsland).toBe("function");
    expect(typeof MusicTab).toBe("function");
    expect(typeof WeatherTab).toBe("function");
    expect(typeof TimerTab).toBe("function");
    expect(typeof OffTab).toBe("function");
    expect(typeof NotchTab).toBe("function");
    expect(notchModule.NOTCH_CONTEXT).toBe("quickzsh-svelte.notchIsland");
    expect(existsSync(join(homedir(), ".config", "quickzsh-svelte", ".env"))).toBeDefined(); // env seam envPath is explicit anyway
  });

  test("surface spec + idle pill geometry (music default, fake track loaded)", async () => {
    const transport = new FakeTransport();
    const { fetcher, calls } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);

    const surfaces = host.surfaces();
    expect(surfaces.map((s) => s.id)).toEqual(["island"]);
    expect(surfaces[0]!.surface).toMatchObject({
      anchor: "notch",
      screen: "builtin",
      level: "above-menu",
      clickThrough: "auto",
      suppressMenuBar: true,
      width: 780, // min(max(1512-16,400),780)
      radius: 0,
      background: "clear",
    });

    // Spotify fetch went through the fake (token then player), no network.
    expect(calls.some((c) => c.url.includes("accounts.spotify.com"))).toBe(true);
    expect(calls.some((c) => c.url.includes("/me/player"))).toBe(true);
    expect(calls.find((c) => c.url.includes("/me/player"))!.auth).toBe("Bearer tok-test");

    // Idle pill: notch 186 + music idleWing 36*2 = 258 wide, height max(38+1,33)=39, ear 6, radius 10.
    const pill = pillOf(host);
    expect(pill).toMatchObject({ width: 186 + 36 * 2, height: 39, earRadius: 6, radius: 10, background: "notch" });
    expect(pill.borderColor).toBe("clear");
    expect(pill.shadowOpacity).toBe(0);

    // Track content present in stage (opacity 0 at idle, texts from fake data).
    const tree = host.tree()!;
    expect(find(tree, (n) => n.type === "marquee" && n.text === "Blue in Green")).toBeDefined();
    expect(find(tree, (n) => n.type === "marquee" && n.text === "Miles Davis")).toBeDefined();
    const art = find(tree, (n) => n.type === "image")!;
    expect(art).toMatchObject({ type: "image", src: "https://img.example/300.jpg" }); // images[1] preferred, upstream
    const eq = find(tree, (n) => n.type === "equalizer")!;
    expect(eq).toMatchObject({ type: "equalizer", playing: true, width: 18, height: 14 });
    expect(transport.sent).toContainEqual({ type: "subscribe", topics: ["screen"] });
  });

  test("ctl: status/peek/panel/idle/mode replies + pill geometry per expansion", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);

    expect(dispatchControl("island", [])).toBe("island mode=music exp=idle tabs=music,weather,timer,off");
    expect(dispatchControl("island", ["status"])).toBe("island mode=music exp=idle tabs=music,weather,timer,off");

    expect(dispatchControl("island", ["peek"])).toBe("ok peek");
    await flushHost(host);
    // peek: min(780-28, 186+164*2)=514 (music peekWing 164), height 52, ear 8, radius 15
    expect(pillOf(host)).toMatchObject({ width: 514, height: 52, earRadius: 8, radius: 15 });
    expect(dispatchControl("island", ["status"])).toBe("island mode=music exp=peek tabs=music,weather,timer,off");
    // music stage fully visible at peek, controls visible
    expect(stageWith(host, isMusicStage)!.opacity).toBe(1);
    expect(parentOf(host.tree(), (n) => n.type === "marquee" && n.text === "Blue in Green")!.opacity).toBe(1);

    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);
    // panel: half=max(340, 93+164+24)=340 -> w=min(752,680)=680, height 114, ear 10, radius 22
    expect(pillOf(host)).toMatchObject({ width: 680, height: 114, earRadius: 10, radius: 22 });
    const tree = host.tree()!;
    // panel-only texts: elapsed starts at 1:05 (65s) and advances in real
    // time (upstream uses Date.now()), so assert the minute shape.
    expect(find(tree, (n) => n.type === "text" && /^1:0\d$/.test(n.text ?? ""))).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && /^-4:2\d$/.test(n.text ?? ""))).toBeDefined();
    // transport buttons + volume row visible in panel
    expect(find(tree, (n) => n.type === "button" && n.icon === "pause.fill")).toBeDefined();
    expect(find(tree, (n) => n.type === "button" && n.icon === "backward.fill")).toBeDefined();
    expect(find(tree, (n) => n.type === "button" && n.icon === "forward.fill")).toBeDefined();
    expect(parentOf(tree, (n) => n.type === "icon" && n.name === "speaker.fill")!.opacity).toBe(1);
    // segmented switcher: 4 tabs -> width 4+4*30=124, icons in registration order, value 0 (music)
    const seg = segOf(tree);
    expect(seg).toMatchObject({ type: "segmented", width: 124, height: 24, value: 0, opacity: 1 });
    expect(seg.icons).toEqual(["music.note", "cloud.sun.fill", "timer", "eye.slash.fill"]);

    expect(dispatchControl("island", ["bogus"])).toBe("err unknown command 'bogus'");
    expect(dispatchControl("island", ["mode", "nope"])).toBe("err bad mode (available: music, weather, timer, off)");

    expect(dispatchControl("island", ["idle"])).toBe("ok idle");
    await flushHost(host);
    expect(pillOf(host)).toMatchObject({ width: 186 + 36 * 2 });
  });

  test("tab switching via ctl mode + segmented onChange; weather data from fake", async () => {
    const transport = new FakeTransport();
    const { fetcher, calls } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);

    expect(dispatchControl("island", ["mode", "weather"])).toBe("ok mode=weather");
    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);

    const tree = host.tree()!;
    expect(stageWith(host, isWeatherStage)!.opacity).toBe(1);
    expect(stageWith(host, isMusicStage)!.opacity).toBe(0);
    // Open-Meteo was fetched with the island's weather config.
    expect(calls.some((c) => c.url.includes("open-meteo.com") && c.url.includes("latitude=37.7749"))).toBe(true);
    // current 21.6 -> "22°", code 0 day -> sun.max.fill / Clear, H 24° L 13°
    expect(find(tree, (n) => n.type === "icon" && n.name === "sun.max.fill")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "22°")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "Clear")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "San Francisco · H 24°  L 13°")).toBeDefined();
    // hourly from index 1: 3AM moon.stars.fill 20°, 4AM cloud.sun.fill 19°, 5AM cloud.fill 19°
    expect(find(tree, (n) => n.type === "text" && n.text === "3 AM")).toBeDefined();
    expect(find(tree, (n) => n.type === "icon" && n.name === "moon.stars.fill")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "20°")).toBeDefined();
    // segmented value follows active tab (weather idx 1)
    expect(segOf(tree).value).toBe(1);

    // Segmented onChange -> timer
    const seg = segOf(tree);
    expect(host.dispatch(seg.onChange!, 2)).toBe(true);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("mode=timer");
    expect(stageWith(host, isTimerStage)!.opacity).toBe(1);
  });

  test("timer: presets, ready/running/paused, start+reset buttons, idle wings while running", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher, { defaultMode: "timer" }));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 30);
    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);

    let tree = host.tree()!;
    expect(find(tree, (n) => n.type === "text" && n.text === "25:00")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "Ready")).toBeDefined();
    for (const label of ["5m", "15m", "25m"]) {
      expect(find(tree, (n) => n.type === "button" && n.label === label)).toBeDefined();
    }
    expect(find(tree, (n) => n.type === "button" && n.label === "25m")!.active).toBe(true);

    // preset 5m
    const five = find(tree, (n) => n.type === "button" && n.label === "5m")!;
    expect(host.dispatch(five.onClick!)).toBe(true);
    await flushHost(host);
    expect(find(host.tree(), (n) => n.type === "text" && n.text === "5:00")).toBeDefined();
    expect(find(host.tree(), (n) => n.type === "button" && n.label === "5m")!.active).toBe(true);

    // start -> Running, play icon flips to pause, status text updates
    let startBtn = timerStart(host.tree());
    expect(startBtn.icon).toBe("play.fill");
    expect(host.dispatch(startBtn.onClick!)).toBe(true);
    await flushHost(host);
    tree = host.tree()!;
    expect(find(tree, (n) => n.type === "text" && n.text === "Running")).toBeDefined();
    expect(timerStart(tree).icon).toBe("pause.fill");

    // pause -> Paused
    expect(host.dispatch(timerStart(tree).onClick!)).toBe(true);
    await flushHost(host);
    expect(find(host.tree(), (n) => n.type === "text" && n.text === "Paused")).toBeDefined();

    // running again then idle: upstream idleW = notch + 59*2 while running/paused time shows
    expect(host.dispatch(timerStart(host.tree()).onClick!)).toBe(true);
    await flushHost(host);
    expect(dispatchControl("island", ["idle"])).toBe("ok idle");
    await flushHost(host);
    expect(pillOf(host).width).toBe(186 + 59 * 2);

    // reset -> Ready, idle wings back to 36
    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);
    expect(host.dispatch(find(host.tree(), (n) => n.type === "button" && n.icon === "arrow.counterclockwise")!.onClick!)).toBe(true);
    await flushHost(host);
    expect(find(host.tree(), (n) => n.type === "text" && n.text === "Ready")).toBeDefined();
    expect(dispatchControl("island", ["idle"])).toBe("ok idle");
    await flushHost(host);
    expect(pillOf(host).width).toBe(186 + 36 * 2);
  });

  test("off mode: idle pill shrinks (ear 0, radius 8), effective tab stays last non-off", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher, { defaultMode: "off" }));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 30);

    // idle+off: width max(186-8,160)=178, height max(38-4,28)=34
    expect(pillOf(host)).toMatchObject({ width: 178, height: 34, earRadius: 0, radius: 8 });
    expect(dispatchControl("island", ["status"])).toBe("island mode=off exp=idle tabs=music,weather,timer,off");
    // stages mounted but all invisible while off-idle
    const tree = host.tree()!;
    expect(stageWith(host, isMusicStage)!.opacity).toBe(0);
    expect(stageWith(host, isWeatherStage)!.opacity).toBe(0);
    expect(stageWith(host, isTimerStage)!.opacity).toBe(0);

    // peek while off: height from effective (music) meta peekHeight 52
    expect(dispatchControl("island", ["peek"])).toBe("ok peek");
    await flushHost(host);
    expect(pillOf(host)).toMatchObject({ height: 52, earRadius: 8 });

    // back via ctl mode=music
    expect(dispatchControl("island", ["mode", "music"])).toBe("ok mode=music");
    expect(dispatchControl("island", ["idle"])).toBe("ok idle");
    await flushHost(host);
    expect(pillOf(host)).toMatchObject({ width: 186 + 36 * 2, earRadius: 6 });
  });

  test("hover peeks (8ms in) and click toggles panel; pinned peek survives hover-out", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 30);

    const pill = pillOf(host);
    expect(pill.onHoverStart).toBeTypeOf("string");
    expect(pill.onHoverEnd).toBeTypeOf("string");
    expect(pill.onClick).toBeTypeOf("string");

    expect(host.dispatch(pill.onHoverStart!)).toBe(true);
    await Bun.sleep(30);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("exp=peek");

    // hover out after peek delay (110ms) -> idle (not pinned)
    expect(host.dispatch(pillOf(host).onHoverEnd!)).toBe(true);
    await Bun.sleep(160);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("exp=idle");

    // click -> panel; click again -> idle
    expect(host.dispatch(pillOf(host).onClick!)).toBe(true);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("exp=panel");
    expect(host.dispatch(pillOf(host).onClick!)).toBe(true);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("exp=idle");

    // ctl peek pins: hover-out must not collapse
    expect(dispatchControl("island", ["peek"])).toBe("ok peek");
    await flushHost(host);
    expect(host.dispatch(pillOf(host).onHoverEnd!)).toBe(true);
    await Bun.sleep(160);
    await flushHost(host);
    expect(dispatchControl("island", ["status"])).toContain("exp=peek");
    expect(dispatchControl("island", ["idle"])).toBe("ok idle");
  });

  test("music empty state (204) renders Nothing playing / Spotify", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher({ player: 204 });
    const { host } = mount(NotchIsland, islandProps(transport, fetcher, { defaultMode: "music" }));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);
    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);
    const tree = host.tree()!;
    expect(stageWith(host, (n) => n.type === "text" && n.text === "Nothing playing")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "Nothing playing")).toBeDefined();
    expect(find(tree, (n) => n.type === "text" && n.text === "Spotify")).toBeDefined();
    expect(find(tree, (n) => n.type === "icon" && n.name === "music.note")).toBeDefined();
    // no-track panelHeight is 88 upstream
    expect(pillOf(host).height).toBe(88);
  });

  test("music transport buttons + timeline seek go through fake fetcher", async () => {
    const transport = new FakeTransport();
    const { fetcher, calls } = makeFetcher();
    const { host } = mount(NotchIsland, islandProps(transport, fetcher));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);
    expect(dispatchControl("island", ["panel"])).toBe("ok panel");
    await flushHost(host);

    const play = find(host.tree(), (n) => n.type === "button" && n.icon === "pause.fill")!;
    expect(host.dispatch(play.onClick!)).toBe(true);
    await flushHost(host);
    // optimistic flip to play.fill before the refetch lands
    expect(find(host.tree(), (n) => n.type === "button" && n.icon === "play.fill")).toBeDefined();
    await Bun.sleep(30);
    expect(calls.some((c) => c.method === "PUT" && c.url.includes("/me/player/pause"))).toBe(true);

    const timeline = find(host.tree(), (n) => n.type === "slider" && n.knobSize === 10)!;
    expect(timeline.onCommit).toBeTypeOf("string");
    expect(host.dispatch(timeline.onCommit!, 0.5)).toBe(true);
    await Bun.sleep(30);
    expect(calls.some((c) => c.method === "PUT" && c.url.includes("/me/player/seek?position_ms=163500"))).toBe(true);
  });

  test("custom tab via children registers (NotchTab wrapper) and appears in ctl/switcher", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const children = client.renderer_snippet(hostRenderer, (anchor: any, _props: any) => {
      NotchTab(anchor, { id: "custom", icon: "star.fill", panelHeight: 120 });
      OffTab(anchor, {});
    });
    const { host } = mount(NotchIsland, islandProps(transport, fetcher, { id: "custom-island", defaultMode: "custom", children, modes: undefined }));
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);
    expect(dispatchControl("custom-island", ["status"])).toBe("custom-island mode=custom exp=idle tabs=custom,off");
    expect(dispatchControl("custom-island", ["panel"])).toBe("ok panel");
    await flushHost(host);
    const tree = host.tree()!;
    // panelHeight 120 from the custom tab registration
    expect(pillOf(host).height).toBe(120);
    const seg = segOf(tree);
    expect(seg.icons).toEqual(["star.fill", "eye.slash.fill"]);
    expect(seg.value).toBe(0);
    // switching to off keeps lastNonOff=custom; idle pill = notch - 8
    expect(dispatchControl("custom-island", ["mode", "off"])).toBe("ok mode=off");
    expect(dispatchControl("custom-island", ["idle"])).toBe("ok idle");
    await flushHost(host);
    expect(pillOf(host)).toMatchObject({ width: 178, earRadius: 0 });
  });

  test("standalone wrappers outside an island render nothing (upstream null without ctx)", async () => {
    // OffTab: no ctx -> registers nothing, renders null.
    const a = mount(OffTab, {});
    a.host.flush();
    expect(a.host.tree()).toBeUndefined();
    // TimerTab standalone: renders null (guards on ctx) — its effects are ctx no-ops.
    const b = mount(TimerTab, {});
    b.host.flush();
    expect(b.host.tree()).toBeUndefined();
    // NotchTab standalone: null without ctx.
    const c = mount(NotchTab, { id: "lonely", icon: "star" });
    c.host.flush();
    expect(c.host.tree()).toBeUndefined();
    for (const h of hosts) h.unmount();
    hosts.length = 0;
  });

  test("explicit modes prop restricts builtin tabs; theme colours flow to pill", async () => {
    const transport = new FakeTransport();
    const { fetcher } = makeFetcher();
    const { host } = mount(
      NotchIsland,
      islandProps(transport, fetcher, {
        modes: ["weather", "off"],
        defaultMode: "weather",
        theme: { background: "#112233", rimColor: "#445566", accentColor: "#ff8800" },
      }),
    );
    transport.emit({ type: "system", topic: "screen", data: { screen: SCREEN } });
    await settle(host, transport, 60);
    expect(dispatchControl("island", ["status"])).toBe("island mode=weather exp=idle tabs=weather,off");
    const pill = pillOf(host);
    expect(pill.background).toBe("#112233");
    expect(pill.borderColor).toBe("clear"); // idle overrides rim upstream
    // idle: weather idleWing 42
    expect(pill.width).toBe(186 + 42 * 2);
    expect(dispatchControl("island", ["peek"])).toBe("ok peek");
    await flushHost(host);
    expect(pillOf(host).borderColor).toBe("#445566");
    const tree = host.tree()!;
    expect(stageWith(host, isWeatherStage)).toBeDefined();
    expect(stageWith(host, isMusicStage)).toBeUndefined();
  });
});
