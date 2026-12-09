# Rain Radar — Design

Date: 2026-10-27
Status: draft for approval

Markers used below: **(user)** = decided by the user. **(call)** = the designer's call, which the user hasn't objected to and can still overturn. **(builder)** = deliberately left to whoever plans and builds it.

---

## 1. Intent

A personal web app for one person, used on both phone and desktop, that answers one question better than the Bureau of Meteorology's own site does:

> **"When will that storm hit me, and how heavy will it be?"**

The user answers that question by scrubbing back and forth through radar frames over and over, watching cells move, grow and fade. BOM's data is good, but its loop viewer is clunky: frames jump every 5 minutes, the controls are awkward, and the colours are dated. This app takes BOM's radar frames and presents them with:

- smooth motion *between* frames (rain glides instead of jumping),
- a much better colour treatment,
- controls built for constant scrubbing and speed changes,
- a graph of "rain at my place over time" built into the scrubber itself.

The radar is the first project. A second screen with observations and a forecast is planned and will become the app's *main* screen, with the radar as a secondary screen **(user)**. That screen gets its own design later; this one only needs to leave room for it.

## 2. Goals, non-goals, anti-goals

### Goals
1. Scrubbing feels like holding the timeline in your hand: no lag, no loading stutter, no "frame pop". Target: 60 fps scrubbing and playback on a mid-range phone.
2. Rain moves smoothly between the 5-minute radar frames.
3. You can read "when does it reach me and how intense will it be" at a glance from the tape graph, with no need to scrub first.
4. Works equally well on phone (touch) and desktop (mouse, trackpad, keyboard) **(user)**.
5. Opening the app shows the latest radar fast. Target: first useful picture in under ~2 s on 4G.

### Non-goals (for this version)
- ~~Predicting storms forward (nowcasting).~~ **Now in scope (user, 2026-10-28)**, built in Task 18. See §7.7.
- The observations/forecast screen (a separate project, §9).
- Multiple saved locations, location search, or "use my location". The location is **hard-coded (user)**.
- Radars outside the user's area. No national coverage.
- Accounts, login, access control (§4.4).
- Weather warnings, lightning, satellite or other layers.

### Anti-goals (would count as failure even if it technically works)
- Scrubbing that lags behind the finger or drops frames while a frame loads.
- Controls that take over the map, or map gestures (pan/pinch) that fight with time gestures.
- In-between frames that **invent** weather: ghost doubles, smears, or intensities higher than either real frame on each side. Interpolation should look natural but stay honest.
- Looking or feeling like BOM's loop viewer.
- Colours where heavy cores are ambiguous or rain blends into the base map.

## 3. The user and their place

- One user. **Superseded (2026-11-03): the location is no longer fixed.** It is the device's position or a searched place, remembered on the phone, with Brisbane as the default; see `2026-11-03-movable-location-design.md`. The original home was `-27.67217111736596, 152.49661614726207` (west of Ipswich, near Lowood); it no longer ships in the bundle.
- Nearby radars, confirmed on BOM's FTP on 2026-10-27:
  - **IDR50x, Marburg.** Centre −27.608, 152.539. Used when it is the nearer radar to the location, or chosen by hand (`2026-11-03-movable-location-design.md` §5).
  - **IDR66x, Brisbane (Mt Stapylton).** Centre −27.718, 153.240. Used when it is the nearer radar, or chosen by hand, and as the backup when the preferred radar is missing or stale.
  - Each radar comes in four ranges: suffix `1` = 512 km, `2` = 256 km, `3` = 128 km, `4` = 64 km. All four exist for both radars.
  - **All four ranges are used (restored by the user, 2026-10-28):** `IDR501–504` and `IDR661–664`. Task 20 had briefly dropped the 512 km and 256 km ranges to fit the free plan's CPU budget; the move to Workers Paid undid that.

## 4. Constraints

### 4.1 BOM data (verified 2026-10-27)
- **Source:** anonymous FTP at `ftp://ftp.bom.gov.au/anon/gen/radar/`. Frame files are named `IDR{radar}{range}.T.{YYYYMMDDHHMM}.png`, timestamps in UTC. A new frame arrives about every 5 minutes, and the minute offset differs per radar. The server keeps only about **18–24 frames (roughly 1.5–2 h)** per product. The listing sometimes contains stray `*.png.tmp` files, which must be ignored.
- **Geometry:** `ftp://ftp.bom.gov.au/anon/gen/radar_transparencies/coordinates/IDR{nnn}.map` gives the projection (`Gnomonic`), the radar centre, and the lat/lon of all four image corners. Example, IDR503 (Marburg 128 km): corners from (151.233, −28.748) to (153.857, −26.448). These files let frames be placed exactly on a real map.
- **Image format:** 512×512 PNG, 4-bit **indexed** colour. **The palette varies per file and holds only the colours that file uses, in no fixed order.** Pixels must therefore be classified by **RGB value**, not by palette index. One sample palette was `#000000 #c0c0c0 #000000 #f5f5ff #b4b4ff #7878ff #780000 #00d8c3 #009690 #1414ff #ffffff`, with index 0 transparent.
- **Burned-in text:** each frame has a copyright banner across the top and a station/time label along the bottom. These are drawn in black/white/grey. Only BOM's legend colours count as rain; every other colour is treated as no rain.
- **BOM rain legend, colour → rain rate.** This is the designer's recollection of BOM's standard 15-level scale. **The builder must verify it against BOM's published legend** before relying on it:

  | RGB | mm/h | RGB | mm/h | RGB | mm/h |
  |---|---|---|---|---|---|
  | `#f5f5ff` | 0.2 | `#009690` | 6 | `#ff6400` | 50 |
  | `#b4b4ff` | 0.5 | `#006666` | 10 | `#ff0000` | 80 |
  | `#7878ff` | 1.5 | `#ffff00` | 15 | `#c80000` | 120 |
  | `#1414ff` | 2.5 | `#ffc800` | 20 | `#780000` | 200 |
  | `#00d8c3` | 4 | `#ff9600` | 35 | `#280000` | 360 |

- **HTTPS isn't an option.** `www.bom.gov.au` returns 403 to non-browser clients. Getting around that would mean disguising requests as a browser, which the design rules out. BOM's HTTPS responses also carry no CORS headers, so the browser can't read their pixels. **FTP through a server-side fetcher is the only route (call, agreed with the user).** The same rule covers the 7-day forecast (`2026-12-09-forecast-tiles-design.md`): `/anon/gen/fwo/` over FTP, never `www.bom.gov.au` or `api.weather.bom.gov.au`.
- **Licence:** BOM's default copyright terms allow personal, non-commercial use and forbid supplying the data to others. This app is for one person. Show the attribution "Radar data © Commonwealth of Australia, Bureau of Meteorology" on screen **(call)**. (Since the forecast tiles, it reads "Data © …", covering radar and forecast.)

### 4.2 Platform
- **Cloudflare (user).** The user has an account.
- **Front end:** a static React app **(user: "a static site running React or something")**.

### 4.3 Browser
- Must work in current mobile Safari (iOS) and Chrome (Android and desktop). WebGL2 can be assumed.

### 4.4 Access
- **No lock or login (user).** The URL won't be advertised, and the user judged a stranger finding it to be harmless. The fetcher only ever fetches the user's chosen radars, however many people visit, so public visits add no load on BOM.

## 5. Architecture **(call)**

```
BOM anonymous FTP ──(every min, cron)───► Cloudflare Worker ──► R2 bucket
                                                │                   (frames + manifests)
                                                ▼
                         same Worker serves:  /           React app (static assets)
                                              /api/...    manifests + frame PNGs from R2
                                                ▲
                                     browser (phone / desktop)
```

- **One Cloudflare Worker** does three jobs: (a) serves the built React app as Workers static assets; (b) answers `/api/*` from R2; (c) runs on a **single cron trigger every minute** (`* * * * *`) to fetch new frames for **both radars in one run**, in parallel, each on its own FTP connection, so one radar failing doesn't stop the other. Because the app and the API share an origin, no CORS setup is needed. (Pages Functions can't run cron triggers, which is why this is a Worker rather than Pages.)
- **Fetching:** the Worker speaks FTP over raw TCP using `connect()` from `cloudflare:sockets`. It logs in anonymously, uses passive mode, lists `/anon/gen/radar/`, keeps only files for the configured products (`IDR501–504`, `IDR661–664`) whose timestamps it hasn't already stored, downloads them, and writes them to R2 unchanged. BOM's PNGs pass through unchanged; any decoding happens in the browser. It also fetches the eight `.map` coordinate files once and refreshes them occasionally.
- **R2 layout (builder may adjust):** `frames/{product}/{YYYYMMDDHHMM}.png`, `meta/{product}.map.json`, and `manifest/{product}.json`. A manifest lists the timestamps from the **last 24 hours** and the time of the last successful fetch.
- **Frames are kept forever and never deleted (user).** About 8 KB per frame, so ~18 MB/day or ~6.5 GB/year across the 8 products. That's inside R2's 10 GB free storage for roughly 1.5 years, then a few cents a month. Only stamps older than 24 h are dropped, and only from the manifest, so it stays small. Older frames are found with an R2 `list` on the prefix `frames/{product}/{YYYYMMDD}` (§6.4), so no separate archive index is written.
- **Volume:** 8 products × 288 frames/day ≈ 2,300 small writes/day, far inside free-tier limits.
- **Caching:** frame PNGs never change, so they're served with long, immutable cache headers. Manifests use a short max-age (about 30 s).
- **Forecast job (2026-12-09, `2026-12-09-forecast-tiles-design.md` §4):** at UTC minutes 5, 15, 25, …, after both radar ingests finish, one more FTP session reads the three Queensland forecast headers (`IDQ11295`, `IDQ11296`, `IDQ10606` `.amoc.xml`), downloads only a changed product, and rewrites `forecast/qld.json` (today's min/max carried forward from the previous issue). It never throws, so a forecast failure can't affect radar. `GET /api/forecast` serves that file (`max-age=300`; 404 before the first write).
- **Health:** manifests are not stored; `/api/manifest` is built on request from an R2 list plus `state/{radar}.json` (`newest`, `lastOk`, `lastError` per product). Staleness in the app is judged from the newest frame's age, and `lastFetchOk` is the last time that product actually received frames.
- **Plan (user, 2026-10-28): Workers Paid.** The free-plan CPU squeeze (Tasks 16, 17, 20) is over: each run lists once per radar, downloads every missing in-window frame (no caps), and stores each frame as it is (sampling rain at a place moved to the phone, `2026-11-03-movable-location-design.md` §10). A tiny `state/{radar}.json` still saves needless R2 work, and radar geometry is checked hourly.

## 6. The screen

Mockups were reviewed with the user in a browser companion. The chosen layout is option **"B + tape graph"**.

### 6.1 Layout (same on phone and desktop; desktop is simply wider)
- **Full-screen map** with the radar on top. A **pin** marks the location (the device's position or a searched place, `2026-11-03-movable-location-design.md` §4), with search and locate buttons at the top corners and a Marburg | Stapylton switch beside the play button.
- **Clock**, large at the top centre: the displayed time in local time (Australia/Brisbane, no daylight saving), with a relative label underneath ("−15 min", "now", "+25 min forecast"), counted from the device clock (§6.4).
- **The tape** across the bottom. See §6.2.
- **Speed lever:** vertical, on the right side. See §6.3.
- **Play/pause button** below the tape.
- Small, unobtrusive: a staleness indicator ("updated 3 min ago", or a warning if over about 15 min), the radar in use, and the attributions (BOM + base map).
- Room for navigation to the future main screen. For now the app opens straight on the radar **(call)**.

### 6.2 The tape (scrubber + "rain at my place" graph) **(user chose this)**
- A horizontal strip about 64 px tall. The **playhead is a fixed line in the centre**, and the tape scrolls underneath it as you drag, like tape through a reel.
- The tape draws a filled **graph of rain intensity at the location over time**, coloured with the same scale as the map, so a red peak on the tape means red on the map. Time labels sit along the bottom edge.
- **Drag moves time by however far you drag**, so slow drags give fine control. **A flick keeps the tape coasting and slowing to a stop (call)**.
- **No snapping to frames (call).** Interpolation makes any moment valid, so the playhead can rest at 4:37:30.
- **Visible span:** defaults to 40 minutes across the tape (±20 min around the playhead) **(call)**.
- **Tape zoom (user):** pinch the tape on touch, or Ctrl/⌘ + scroll over it on desktop, to change the span from **20 min up to 7 days**. Zoom is centred on the playhead. Double-tap or double-click resets to 40 min **(call)**. Drag and flick distance scale with the span, so at 7 days a short drag moves hours. Time labels adapt their step (10 min → 1 h → 6 h → 1 day).
- **The graph when zoomed out (call; changed 2026-11-03):** above 3 h of span the phone fetches the visible frames of the tape product (cached on the device for 7 days) and samples the rain level at the location in each, nearest the playhead first, with a drifting hatch while frames are still loading. There is no server-side sampling and no `/api/series` route any more (`2026-11-03-movable-location-design.md` §8, §9). At spans up to 3 h the tape uses the smooth interpolated values computed in the browser.
- The tape continues 3 h past the newest frame into the nowcast (§7.7; was 60 min until 2026-11-03). That section has a **slightly different, violet-tinted background (user)** so it's obvious that it's predicted. Beyond +3 h it's shaded as "no data". A thin line marks "now" (the device clock, §6.4), usually a few minutes into the tinted section.
- **Borders (user):** the tape and the speed lever have a thin light border in dark mode (subtle dark in light mode), so they stay visible over a mostly black map.
- **"Rain at my place" (call):** the highest interpolated intensity within about 1 km of the location. Taking the highest value smooths over small position errors and pixel noise.
- **Where the tape's data comes from (call; changed 2026-11-03):** the tape **always** uses the active radar's sharpest range whose frame holds the location's 1 km disc (the *tape product*, computed at run time; `2026-11-03-movable-location-design.md` §6.1). For example Calvert on Marburg gives **IDR504** (64 km, ~250 m per pixel), Brisbane on Stapylton gives IDR664, and Calvert on Stapylton gives IDR663. It does **not** follow map zoom, so the graph never changes shape when you zoom. It changes source only when the location or the radar changes. The tape only needs a small patch of pixels around the location, so it can be worked out on the CPU from a cropped area of each frame and its motion field. This product's frames and motion fields therefore load at start-up alongside the map's first range (§7.5).

### 6.3 Speed lever **(user chose this)**
- A vertical lever from **−4×** at the bottom, through **0** in the middle, to **+4×** at the top. Negative speeds play backwards.
- **1× = 10 minutes of radar time per second of real time (call)**, so 2 hours plays in 12 s. That's roughly BOM's loop speed, but smooth.
- **It stays where it's left (call).** Play/pause switches between paused and the lever's last non-zero setting.
- Values are continuous. The builder may add light detents at 0, ±1×, ±2× and ±4×.

### 6.4 Playback window and stopping
- **Scroll back as far as the archive goes (user).** Dragging the tape back has no 24 h wall. Older frames load on demand as you approach the edge of what's loaded. The Worker answers `GET /api/day/{product}/{YYYYMMDD}` (UTC day) with that day's stamps, using an R2 `list` on `frames/{product}/{YYYYMMDD}`. Past days are cached as immutable.
- **Memory cap (call):** the browser keeps at most ~6 h of decoded frames and motion fields per product, evicting whichever are furthest from the playhead.
- **No looping (user, 2026-10-28; replaces the earlier 2 h loop window).** Playback stops (speed → 0, the last speed is remembered for Play) when it reaches either end: the start of the archive going backwards, or the end of the nowcast (newest + 3 h) going forwards.
- **"Now" is the device clock (user, 2026-12-08; until then it was the newest frame).** BOM publishes each frame several minutes after its stamp, so the newest frame trails the real time; "now" is the device's clock instead, kept inside the playable range (the loaded start to the nowcast's end). The newest frame is still the boundary between observed and predicted (the tape's tint, the clock's violet label), so the map at "now" is usually a nowcast a few minutes ahead of it.
- **Auto-stop at "now" (user).** When playback reaches "now" in either direction, it stops exactly there, **unless the user is dragging the tape (including a coasting flick) or holding the speed lever**; then it keeps going per their input. It only fires on a crossing, so pressing Play at "now" plays the forecast through to +3 h (or back into the past), and pressing Play from the past stops at "now". Within 1 s of "now" counts as at it, because the clock moves on between pressing Play and the first step.
- **Live (paused at "now", within 30 s):** the view follows the clock. Only a resting playhead snaps to live: while the user drags, flings or wheels the tape it goes exactly where they put it, so a slow drag can leave "now", and it snaps on release if left within 30 s. While live, the map and the tape scroll slowly (redrawn once a second) and the clock reads "now". Coming back to the app after it was in the background, a live view jumps to the new "now" at once; the app always opens live.
- New frames arriving while the app is open are added to the end automatically. A live view stays at "now" (the nowcast under it is rebuilt from the new frame). A playhead inside the forecast keeps its clock time, clamped to the new forecast end. Otherwise it stays put.

### 6.5 Map interaction
- Drag pans and pinch or scroll zooms the map, as usual. **Only the tape and the lever control time**, so map and time gestures never clash.
- Desktop extras **(call)**: Space = play/pause; ← and → step backward or forward (5 min per press, finer with Shift, values left to the builder); `[` and `]` = slower/faster; horizontal trackpad scroll or the mouse wheel over the tape scrubs.

## 7. Rendering

### 7.1 Base map **(call)**
- **MapLibre GL JS** with a free, muted vector base map based on OpenStreetMap, such as OpenFreeMap or Protomaps (builder picks; no API key preferred). Credit OSM on screen.
- Dark style by default and light style in light mode, following the system setting **(call)**. Keep the base map muted so rain stands out.
- **Labels in dark mode (user, 2026-12-09):** the dark style's grey labels vanish over bright rain, so every text label is restyled near-white with a heavy black halo. The light style's labels (black on a white halo) are left as they are.

### 7.2 Colours **(user chose scheme A, "refined classic")**
- The familiar weather-radar rainbow with muddy colours removed: very light blue → blue → green → yellow → orange → red → magenta for the most severe.
- **Continuous blending** across BOM's 15 levels, driven by intensity, instead of 15 hard bands. Light rain fades towards transparent at its faint end so the map stays readable.
- Reference stops from the approved mockup, light to severe: `#81d4fa → #29b6f6 → #43a047 → #fdd835 → #fb8c00 → #e53935 → #d81b9a`. The builder maps these stops onto the mm/h scale on a log axis and tunes them on real data.
- The tape graph uses the same colours.
- A small legend is available, collapsed by default **(call)**.

### 7.3 From PNG to intensity field
- Decode each PNG in the browser, classify every pixel by RGB against the BOM legend (§4.1), and produce a 512×512 single-channel **intensity field** (log mm/h, or the level 0–15). Anything not in the legend counts as zero.
- Draw the field as a custom WebGL layer in MapLibre. The fragment shader reprojects from the frame's **gnomonic** projection, using the `.map` centre and corners, into the map's Web Mercator projection, then applies the colour ramp. Upsampling should be smooth (bilinear on the intensity, *then* colour), not blocky.
- **Display smoothing (user, 2026-10-28; like the BOM phone app):** on the map, the intensity is upsampled with a **cubic B-spline** between native 1 km cell centres instead of bilinear, giving rounded blobs with no grid artefacts. B-spline weights are non-negative and sum to 1, so it never exceeds the local maximum (no invented rain), but it softens a lone cell's peak a little. It's display-only: the tape graph, the rain hint and the CPU/GPU parity check keep the bilinear sampler. `?smooth=0` (bilinear) and `?smooth=cr` (clamped Catmull-Rom) remain as URL switches for comparison. **Banded (stepped) colours were offered and deliberately not done**; the user prefers the continuous ramp.

### 7.4 Smooth motion between frames **(call; the algorithm is the builder's)**
- For each pair of neighbouring frames, estimate a dense **motion field**, i.e. optical flow: which way and how far each patch of rain moved. Do this on the intensity fields, ideally in a Web Worker or on the GPU, as frames arrive.
- To draw time *t* between frames A and B (fraction α): warp A forward by α × flow and B backward by (1−α) × flow, then blend by α. The result must not exceed the higher of the two warped intensities at any point (anti-goal: inventing weather).
- Where the flow is unreliable, e.g. cells forming or dying, fall back gracefully to a crossfade there instead of smearing.
- The motion fields are **kept around**, because nowcasting (§9) extrapolates them past the newest frame.
- Candidate approaches the builder may evaluate: pyramidal Lucas–Kanade, a TV-L1 or Farnebäck-style dense flow, or block matching/phase correlation on a coarse grid followed by smoothing. Radar fields are small (512²) and the window holds about 24 pairs, so computing once per pair is affordable.

### 7.5 Nested ranges **(user, 2026-11-03)**
Superseded by `2026-11-03-nested-ranges-design.md`. In short: all of the active radar's ranges are drawn at once, finest first, with a narrow blend at each finer range's edge; zooming no longer switches ranges, it only changes which ranges are loaded in full (§4–5 there). Start-up loads the tape product (`IDR504`) plus the 128 km range's (`IDR503`) newest frames.

### 7.6 Backup radar **(call)**
- If Marburg's newest frame is over about 20 min old, or frames are missing, switch the whole loop to Mt Stapylton (IDR66x) and say so on screen. Never mix the two radars within one loop. A manual switch between radars is nice to have, if cheap.

### 7.7 Nowcast **(user, 2026-10-28; built in Task 18)**
- The playhead may go up to **3 h past the newest frame** (was 60 min until 2026-11-03; `2026-11-03-movable-location-design.md` §13). There, the map shows the newest frame advected along a **forecast motion field**: semi-Lagrangian backward advection in 5-minute steps through `V`, easing from the detailed field to a smooth large-scale one over the first hour (`2026-11-04-nowcast-distortion-design.md` §4.1–4.2). Each forecast pixel still reads the newest frame once.
- `V` is the mean of the last ≤ 3 pair flows in px/ms, filled across the **whole** frame by 1/d² weighting (the interpolation flow only reaches ~48 px past rain, which would stall advected rain). Inside the 128 km frame, **every** range's nowcast uses the 128 km range's `V` (`IDR503`), so the map's ranges and the tape agree; until that flow is ready a range uses its own. The 256 and 512 km ranges use their own `V` (nested-ranges design §4.4).
- The forecast is drawn at full opacity, like a real frame (user, 2026-11-04). The clock shows "+25 min forecast", or "+1 h 25 min forecast" past an hour.
- **Rain hint** under the clock, from the nested nowcast at the location, read from "now" (the device clock, §6.4), not the newest frame (the tape product's image moved with the 128 km motion, and the 128 km image where the source point leaves the tape product's frame; the same sampler as the map, so the hint, the tape and the map agree): "Rain in ~25 min · heavy" ("Rain in ~2 h 10 min · heavy" past an hour), "Raining now · moderate · until ~20 min", or nothing. Minutes round to 5; a level of at least 0.5 counts as rain.
- **Known limits:** no growth or decay (good for organised bands, poor for pop-up storms). Inside the 128 km square, rain now enters from outside the 64 km frame (the coarser range supplies it), so the old "upwind edge empties" and "a fast storm more than ~60 km away is missed" limits no longer apply there. Beyond the 128 km square the 256 and 512 km ranges move with their own motion, so a storm can look slightly doubled or smeared in a blend band late in the hour (accepted).

## 8. Risks and the first spike

1. **Can a Worker speak FTP to BOM? This is the biggest unknown.** Passive-mode FTP needs a second TCP connection to a port the server picks. Settle it first with a **throwaway spike**: a Worker that logs in, lists the directory, pulls one `IDR503` frame and writes it to R2. Also measure CPU time against the plan's limits; the free plan's per-run CPU limit may be tight even though most of the time is spent waiting on the network.
   - **Budget (user):** stay on the free plan where possible. The user "would consider" Workers Paid (US$5/month). If the spike exceeds free-plan CPU limits, first try cheap reductions: spread products across cron runs, list once per run, and so on. If those fail, **ask the user** before switching to Paid.
   - **Fallback if FTP from a Worker fails:** the user has an always-on **Raspberry Pi running Home Assistant** at home **(user)**. Run the fetcher there as a small scheduled job that downloads over FTP and uploads to R2 through R2's S3-compatible API, using a scoped R2 API token. The Pi is on Starlink behind CGNAT, which is **fine**, because the fetcher only makes outgoing connections and nothing ever connects in to the Pi. The Worker keeps serving the app and `/api/*` from R2; only the cron job moves. How to package it (a Home Assistant add-on, a Docker container, or a systemd timer) depends on how Home Assistant is installed on the Pi **(builder; check with the user)**.
2. **Quality of the in-between frames.** Radar flow is fiddly, because cells grow and decay as they move. Prototype it early on real frames, ideally a stormy afternoon saved from R2, before polishing the UI.
3. **Smoothness on phones.** Keep everything for the current window (intensity textures, flow fields) on the GPU, and keep per-frame work tiny.
4. **The legend table in §4.1 comes from memory.** Verify it.
5. **BOM changes formats or paths.** Fail visibly (staleness indicator), not silently.

## 9. Leaving room for later

- ~~Nowcasting~~: built (§7.7).
- **Observations and forecast screen (user: planned, will become the main screen).** Use client-side routing from the start, e.g. `/radar`, with `/` redirecting there until the main screen exists. Write the fetcher Worker so it's easy to add more jobs, such as fetching BOM observations or forecast products, later.

## 10. Left to the builder

- Exact project structure, state management, and testing approach (follow the planning process).
- The optical-flow algorithm and its tuning (§7.4), within the constraints given.
- Exact base-map provider and style (§7.1).
- R2 key layout details, manifest schema, and how frames older than the default window load on demand.
- How the tape flick coasts (the physics), the exact lever feel and detents, and keyboard step sizes.
- Exact thresholds: how stale before warning, and how stale before switching radars.
- Visual polish: typography, button styling, the staleness indicator, the legend.
