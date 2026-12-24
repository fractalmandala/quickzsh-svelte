# Notch island

The notch island wraps the MacBook display notch with expandable tabs for music, weather, and a countdown timer.

## Availability and ownership

- `NotchIsland` and its tabs come from `runtime/parts/index.ts` (also
  re-exported from `runtime/index.ts`; import `runtime/parts/NotchIsland.svelte`
  by path if you prefer, as `examples/themes/home.svelte` does). The default
  Home theme shows it when the display has a notch
  (`createScreen(transport).hasNotch`, subscribed in an `$effect`).
- To change its code, copy [`runtime/parts/NotchIsland.svelte`](../runtime/parts/NotchIsland.svelte)
  (and its sibling `NotchIsland.css`) into your theme's folder and import it
  from there. Upgrades never touch your copy.

## Interactions and CLI control

- **Hover** over the notch to peek at the active tab.
- **Click** to expand the full panel; click again or move away to collapse.
- **Switch tabs** using the segmented icon bar inside the panel.
- **Off** collapses the island back into the notch footprint.

You can also drive it from the terminal or any hotkey tool:

```bash
quickzsh-svelte ctl island mode timer    # music, weather, timer, off, or a custom tab id
quickzsh-svelte ctl island panel         # hold the panel open
quickzsh-svelte ctl island peek          # hold the peek open
quickzsh-svelte ctl island idle          # return to idle
quickzsh-svelte ctl island status        # print current mode and expansion state
```

## Configuration

Configure `<NotchIsland>` in your Home theme (e.g. `themes/home.svelte`, as
in `examples/themes/home.svelte`, or your shell entry if you mount it
directly). Tabs are child components; snippets are how content passes
between a tab and the island:

```svelte
<script lang="ts">
  import NotchIsland, {
    MusicTab,
    OffTab,
    TimerTab,
    WeatherTab,
  } from "quickzsh-svelte/parts/NotchIsland.svelte";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
</script>

<NotchIsland
  id="island"
  defaultMode="weather"
  weather={{ location: "Toronto", latitude: 43.65, longitude: -79.38 }}
  timerPresets={[5, 15, 25]}
  theme={{ accentColor: "#f472b6" }}
  {transport}
>
  <MusicTab />
  <WeatherTab />
  <TimerTab />
  <OffTab />
</NotchIsland>
```

| Prop | Default | What it sets |
| --- | --- | --- |
| `id` | `"island"` | Control target name for `quickzsh-svelte ctl <id>` |
| `defaultMode` | First tab | Initial tab id at startup |
| `modes` | All built-in tabs | Alternative shorthand to choose built-in modes when not passing tab children |
| `weather` | San Francisco | `{ location, latitude, longitude }` for Open-Meteo forecasts |
| `timerPresets` | `[5, 15, 25]` | Preset durations in minutes |
| `theme` | Default dark palette | `{ background, rimColor, accentColor }` |
| `spotifyEnvPath` | `~/.config/quickzsh-svelte/.env` | Path to Spotify credentials `.env` file |
| `transport` | no-op transport | System transport for the island's screen hook; the runner's is forwarded by your theme/shell |
| `fetcher` | global `fetch` | Fetch implementation (seam for tests; normally leave unset) |

Delete a tab child to remove it, or remove the entire `<NotchIsland>` block if you don't want the island.

## Connecting Spotify (`MusicTab`)

`MusicTab` uses the **Spotify Web API** rather than macOS MediaRemote, so it needs a Spotify Developer app and a one-time OAuth refresh token stored in `~/.config/quickzsh-svelte/.env` (see `.env.example` in the repo).

### 1. Create a Spotify app

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Add this exact **Redirect URI**: `http://127.0.0.1:8888/callback` (Spotify requires `127.0.0.1`, not `localhost`).
3. Check **Web API**, save the app, then open **Settings** and copy your **Client ID** and **Client Secret**.

### 2. Authorize your account once

Run this in Terminal with your Client ID to open Spotify's consent page in your browser:

```bash
CLIENT_ID="paste_your_client_id"
open "https://accounts.spotify.com/authorize?client_id=${CLIENT_ID}&response_type=code&redirect_uri=http%3A%2F%2F127.0.0.1%3A8888%2Fcallback&scope=user-read-playback-state%20user-modify-playback-state"
```

Click **Agree**. Your browser will redirect to `http://127.0.0.1:8888/callback?code=...` (an error page saying it can't connect is expected—nothing needs to listen on port 8888). Copy everything after `code=` from the browser's address bar.

### 3. Exchange the code and save `~/.config/quickzsh-svelte/.env`

In the same terminal window, paste your Client Secret and the code you copied:

```bash
CLIENT_SECRET="paste_your_client_secret"
CODE="paste_code_from_browser_url"

RESPONSE=$(curl -sS -X POST https://accounts.spotify.com/api/token \
  -u "${CLIENT_ID}:${CLIENT_SECRET}" \
  -d grant_type=authorization_code \
  -d "code=${CODE}" \
  -d redirect_uri=http://127.0.0.1:8888/callback)

if REFRESH_TOKEN=$(plutil -extract refresh_token raw - <<< "$RESPONSE"); then
  cat > ~/.config/quickzsh-svelte/.env <<EOF
CLIENT_ID=${CLIENT_ID}
CLIENT_SECRET=${CLIENT_SECRET}
REFRESH_TOKEN=${REFRESH_TOKEN}
EOF
  chmod 600 ~/.config/quickzsh-svelte/.env
  echo "Saved"
else
  echo "Spotify rejected the request: $RESPONSE"
fi
```

`Saved` means it worked. If Spotify rejected the request, check your Client Secret, then repeat step 2 to get a new code. Each code works only once and expires quickly.

### 4. Reload

```bash
quickzsh-svelte reload
```

Start playing a track in Spotify and hover or click the notch island. `NotchIsland` checks `~/.config/quickzsh-svelte/.env` first, then `~/.config/.env`, or a custom path passed via `spotifyEnvPath`.

### Spotify and NotchIsland limitations

- **No built-in OAuth login flow:** quickzsh-svelte does not open a browser or mint refresh tokens for you.
- **Spotify Web API only:** Out of the box, `MusicTab` talks to Spotify's API (not Apple Music or browser media). Playback controls (play/pause, skip, seek) require Spotify Premium per Spotify's API. Access tokens are cached in `$TMPDIR` per user.
- **Menu bar suppression:** `NotchIsland` uses `suppressMenuBar` (`SkyLight.framework`) while hovering near the notch so macOS menu items don't bleed through the expanded pill; if a future macOS version changes that private symbol, the island still renders normally without hiding the menu bar behind it.
- **Hardware notch sizing:** Geometry is computed from `createScreen(transport)`'s `notchWidth`, `notchHeight`, and `notchCenterX` on the built-in display.

## Adding your own tab

Pass `<NotchTab>` inside `<NotchIsland>`. Tab content is passed as snippets
(`idle`/`peek`/`panel`, plus `idleLeft`/`idleRight`):

```svelte
<script lang="ts">
  import { Text } from "quickzsh-svelte";
  import { createSystemStats } from "quickzsh-svelte/hooks/systemStats.svelte.ts";
  import { NotchTab } from "quickzsh-svelte/parts/NotchIsland.svelte";
  import type { SystemTransport } from "quickzsh-svelte/hooks/transport.ts";

  let { transport = undefined }: { transport?: SystemTransport } = $props();
  const stats = createSystemStats(transport);
  $effect(() => stats.subscribe());
</script>

<NotchTab id="cpu" icon="cpu">
  {#snippet idle()}<Text size={11}>{stats.cpu}%</Text>{/snippet}
  {#snippet peek()}<Text>CPU {stats.cpu}%</Text>{/snippet}
  {#snippet panel()}<Text>CPU {stats.cpu}%, memory {stats.memoryPercent}%</Text>{/snippet}
</NotchTab>
```

`<NotchTab>` also accepts `idleLeft` and `idleRight` snippets (to place separate content on either side of the notch while idle), `isOff`, and optional geometry overrides (`idleWingWidth`, `peekWingWidth`, `peekHeight`, `panelHeight`). Once added inside `<NotchIsland>`, `quickzsh-svelte ctl island mode cpu` switches to it.
