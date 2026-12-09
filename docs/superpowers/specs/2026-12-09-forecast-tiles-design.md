# Forecast tiles: design

Date: 2026-12-09. Adds a 7-day forecast to the radar screen, using BOM's free forecast XML from anonymous FTP. It builds on the movable-location design (`2026-11-03-movable-location-design.md`) and the main rain-radar design (`2026-10-27-rain-radar-design.md`).

Markers: **(user)** = the user decided it; **(call)** = the designer's call, open to change.

## 1. Intent

The user wants to see the coming week's weather where the pin is, at a glance, without leaving the radar: **small, attractive tiles down the left-hand side (user)**, each with **an icon (sunny, windy, rainy and so on), expected rainfall, and min and max temperatures (user)**. **Tapping a tile opens more detail (user)**, even though BOM doesn't offer much extra.

## 2. Goals, non-goals, anti-goals

**Goals**
1. One tile per forecast day, today first, for the BOM daily-forecast town nearest the location.
2. The column shows as many tiles as fit the screen. Any that don't fit go behind a "+N days" button **(user)**, and the column re-fits when the window resizes or the phone rotates.
3. Today keeps its max/min after BOM's afternoon issue drops them, taken **from the previous issue (user)**.
4. Tapping a tile shows a detail card with a written paragraph from the **nearest "larger town" (user)**, or the district's paragraph past 60 km **(user)**.
5. The Worker stays under **30 s per run (user)**. It does no per-location work, which keeps the movable-location rule.

**Non-goals**
- **NSW forecasts (user, "don't worry about NSW for now").** Only Queensland files are fetched. A pin in northern NSW gets the nearest Queensland town (§5.1).
- **Hourly forecasts, gridded data, Open-Meteo, or any paid BOM product (user).** These were weighed on 2026-12-09 and rejected on cost or fit.
- Weather warnings, observations, marine or fire forecasts beyond the fire-danger line BOM includes in the town text **(call)**. None were asked for.
- Forecast "history" (what was forecast last week) **(call)**.

**Anti-goals**
- Tiles that hide the radar. The tiles sit on the map like the other controls do, small, dark and see-through, and fold away rather than adding more columns.
- A forecast that doesn't say where it's for. Whenever the forecast town or paragraph source isn't the location itself, the UI names it.
- Leaning on BOM's web servers. **FTP only**, as with radar (main spec). The Worker never fetches `www.bom.gov.au` or `api.weather.bom.gov.au`.
- Any dependence on Calvert or on a fixed town, as in the movable-location anti-goals.

## 3. Data (verified against ftp.bom.gov.au on 2026-12-09)

All files are in `ftp://ftp.bom.gov.au/anon/gen/fwo/` and use BOM's AMOC product XML (schema v1.7). Areas are keyed by an AAC code, e.g. `QLD_PT113` (Laidley).

| File | What | Coverage | Used for |
|---|---|---|---|
| `IDQ11295.xml` (564 KB) | **Précis**: per town and per day, `forecast_icon_code`, `air_temperature_minimum`/`maximum`, `precipitation_range` ("0 to 1 mm"), `probability_of_precipitation` ("30%"), and `precis` text ("Possible storm.") | 113 QLD towns (`type="location"`), 8 periods: the rest of today plus 7 days | Tiles, and the top of the detail card |
| `IDQ11296.xml` (80 KB) | **Town text**: per town and per day, a `forecast` paragraph, and `fire_danger` and `uv_alert` on some days (seen on period 0) | 23 larger QLD towns (Brisbane, Ipswich, Toowoomba, Caloundra, Surfers Paradise, Gympie, Rockhampton, Cairns, …), 7 days | The detail card paragraph |
| `IDQ10606.xml` (43 KB) | **District text**: per public district and per day, a `forecast` paragraph, with `fire_danger` and `uv_alert` on period 0 | 15 districts (`type="public-district"`, e.g. `QLD_PW015` Southeast Coast), **4 periods only** | The paragraph fallback past 60 km |
| `IDQ11295.amoc.xml` etc. (1.3 KB each) | Header only: `issue-time-utc`, `sent-time`, `expiry-time`, `next-routine-issue-time-utc` | — | Cheap check for a new issue |
| `/anon/home/adfd/spatial/IDM00013.dbf` | Point places: `AAC`, `PT_NAME`, `LAT`, `LON`, `AAC_PW` (the point's public district), `PRECIS_FLG`, … | 1,475 points, all states | Town coordinates (§4.3) |

Facts the design relies on:
- **Period times** are given in both local and UTC (`start-time-local`, `start-time-utc`). Queensland has no daylight saving. Period 0 starts at the issue time and runs to local midnight. Later periods run midnight to midnight.
- **The afternoon issue (about 15:10) drops today's max/min** and gives period 0 only an icon, precis text and chance of rain. The issues seen were 15:10 (précis), with the next routine issue early the next morning (05:06 on 10 Dec, with the town and district text at 05:09). Town and district text are also issued about 09:30 and 15:30.
- **`precipitation_range` is absent on many days** (low chance). This means "no amount given", not an error.
- **The morning issue gives today's max but no min (verified 10 Dec 2026).** On 10 Dec, all three products were issued at about 05:06–05:09 Brisbane time. Laidley's period 0 had `air_temperature_maximum` 36 and no minimum. The stored day showed max 36, min 19 (carried from the previous evening's issue, where today was "tomorrow") and `carried: true`. Ipswich's period 0 town text had `fire_danger` and `uv_alert`. Carry-forward (§4.2) works by date, so the missing min costs nothing. "—" only appears when no stored issue ever had a value for that date. Still to confirm: after the afternoon issue, today keeps its max, `carried`.
- Field values arrive as text, including units ("30%", "0 to 10 mm"). The Worker converts them to numbers (§4.4).

## 4. Worker

### 4.1 When it runs
- The existing cron runs every minute. The forecast job runs **at minutes 5, 15, 25, … (minute % 10 === 5) (call)**. That keeps it off minute 0, where the hourly radar-meta refresh runs.
- It opens **its own FTP connection (call)**, **after the two radar ingests have finished (call)**, not in parallel with them. Each FTP session holds a control and a data connection, and three sessions plus R2 calls would go past the Workers limit of 6 open connections. The job never throws, the same as `ingestRadar`. A forecast failure must not affect radar.
- Each run `RETR`s the three `.amoc.xml` headers and compares each `sent-time` with what's stored (§4.4 `sources`). Only a changed file is downloaded in full. That's about 4 KB per check and one full download per issue, about 2–4 times a day per file. (The FTP client only has `NLST` and `RETR`, so file times can't be read any other way. The header is the cheap check.)
- **Budget:** parsing the 564 KB précis in plain JS took about 1 ms on a desktop (measured 2026-12-09, regex-based). Even 20× slower is nothing against 30 s. The FTP downloads are wall time, not CPU.

### 4.2 Building the forecast JSON
- Parse whichever files changed. For files that didn't change, reuse their parsed part from the stored JSON, so the stored JSON always holds all three sources.
- **Carry-forward (user):** for each précis town, if a period for local date D has no `max` (or `min`) in the new issue, but the stored JSON has that town and date with a value, keep the stored value. Because the stored JSON already includes carried values, this chains across issues. Carry-forward applies only to the date's own values, never from a different date.
- If no stored JSON exists (first run, or after a reset), there's nothing to carry. Today shows "—" until the next morning issue.
- **XML parsing:** Workers have no `DOMParser`. BOM's XML is machine-written and regular, so a small purpose-built extractor (regex or a minimal tag scanner) is fine **(call)**. Adding a dependency (e.g. `fast-xml-parser`) is the builder's choice. Either way it needs fixture tests (§9). Text content needs XML entity decoding (`&amp;`, `&apos;`, …), since paragraphs can include apostrophes.
- **A file that fails to download or parse** leaves that source's previous data in place, and the error is recorded in `sources[file].lastError`. The job logs one line per run, e.g. `forecast idle`, `forecast IDQ11295 new 05:10Z`, or `forecast IDQ11296 error: …`.

### 4.3 Town table (static, in the repo)
- A one-off script (e.g. `scripts/build-forecast-towns.mjs`, kept in the repo and run by hand) reads `IDM00013.dbf` and writes `shared/forecastTowns.json`. It keeps the QLD points that appear in either the précis or the town-text file: `{ aac, name, lat, lon, district }`, where `district` is `AAC_PW`. That's about 115 entries and a few KB.
- **It's shipped in the client bundle (call).** The Worker doesn't need coordinates.
- The table is refreshed by hand if BOM adds towns. A forecast town missing from the table is ignored by the client (§5.1), never an error.

### 4.4 Stored object and API
- R2 key `forecast/qld.json` **(call)**, rewritten only when something changed. Shape (field names are the builder's call; keep them short, since it's downloaded on every open):

```ts
type ForecastFile = {
  sources: Record<"IDQ11295" | "IDQ11296" | "IDQ10606", { sentUtc: string; issueUtc: string; lastError: string | null }>;
  precis: Record<Aac, { name: string; days: PrecisDay[] }>;      // 113 towns
  townText: Record<Aac, { name: string; days: TextDay[] }>;      // 23 towns
  districtText: Record<Aac, { name: string; days: TextDay[] }>;  // 15 districts
};
type PrecisDay = {
  date: string;              // local YYYY-MM-DD (Brisbane)
  icon: number | null;       // forecast_icon_code
  min: number | null; max: number | null;
  rainMm: [number, number] | null;  // "0 to 10 mm" → [0, 10]; absent → null
  pop: number | null;        // "30%" → 30
  text: string | null;       // precis
  carried?: true;            // min/max came from an earlier issue (not shown in the UI; for debugging)
};
type TextDay = { date: string; text: string | null; fireDanger?: string; uv?: string };
```

- **`GET /api/forecast`** returns that object with `cache-control: public, max-age=300` **(call)**. It returns 404 if it doesn't exist yet. It gets its own branch in `handleApi` before the product check (today every route has a product segment).

## 5. Client

### 5.1 Choosing the towns
- **Précis town (user):** the nearest town to the location that is in both `forecastTowns.json` and the current `precis`. Straight-line distance is fine (the same equirectangular helper as `location.ts`). For Calvert it's Laidley (13 km). For Brisbane CBD it's Brisbane.
- **Paragraph source (user):** the nearest of the town-text towns to **the location** (not to the précis town). If that's within **60 km (user)**, use its paragraph. Otherwise use the **district of the précis town** (`district` from the table → `districtText`). For Calvert it's Ipswich (25 km).
- **Recomputed whenever the location changes** (◎ or search), without refetching. There's no distance cap on the précis town **(call)**: a pin anywhere in coverage, including northern NSW, gets the nearest QLD town, and the status line names it (§6.4).

### 5.2 Fetching
- Fetch `/api/forecast` on open, again when the page becomes visible after being hidden for 30 min or more, and every 30 min while visible **(call)**.
- **Dropping past days:** periods whose local date is before today's Brisbane date are dropped. If the stored file is old (the Worker stalled), the column just gets shorter. If nothing is left, the column is hidden.
- If the fetch fails, keep whatever was showing. On first load with no data, show no column. There's no error toast, since the forecast is secondary to the radar **(call)**.

## 6. Screen

Mockups: `.superpowers/brainstorm/5357-1796794541/content/forecast-tiles-v2.html` (gitignored), panels 1–4.

### 6.1 Tile column (user: layout A)
- A single column on the left edge, x aligned with the 🔍 button (left 12 px, inside the safe area), from just below 🔍 to just above the bottom strip (the tape, controls and status). The bottom strip's height varies, so it's **measured, not hard-coded (call)** (`ResizeObserver` on the strip, or a flex layout that achieves the same).
- **Tile (user: the contents; call: the sizes):** about 60 px wide and 66 px tall with a 4 px gap, in the existing control style (dark translucent fill, `--control-border`, `--control-shadow`, about 10 px corner radius). Top to bottom:
  1. Day: "TODAY", then "THU", "FRI", … in Brisbane time.
  2. Icon (§6.3), about 26 × 22 px.
  3. Temperatures: **max bold, min dimmer**, e.g. "36° 19°". "—" when there's no max (and no min).
  4. Rain: the range in blue, "0–1 mm" or "0–10 mm"; for `[0,0]`, "0 mm". **Blank when `rainMm` is null (call).** Exception: on **today's** tile, if `rainMm` is null but `pop` exists, show the chance ("50%") instead, so an afternoon Today tile still says something about rain.
- The Today tile has a slightly brighter border **(call)**.

### 6.2 Fitting and overflow (user)
- `fit = floor((available height + gap) / (tile height + gap))`. If every day fits, show all of them with no button. If not, show `fit − 1` tiles and a **"+N days ▸"** button in the last slot (shorter than a tile).
- Tapping "+N days" slides the hidden tiles out as **a second column to the right of the first**. Its button becomes **"◂ less"**. Tapping "less", tapping the map, or pressing Escape folds it back **(call)**.
- With very little height (landscape on a small phone), if `fit` is 1 or less, show just the button. Tapping it opens the overflow column(s) beside it. If even that column can't hold all the days, it can scroll **(call)**. Landscape gets no special layout.
- Re-fit on resize or rotation. An open overflow stays open if it still applies.

### 6.3 Icons
- **Custom inline SVGs in the app's style (call)**, one per BOM icon code, not BOM's own images. BOM's codes (to verify against BOM's documentation when building; the codes below are the commonly published set): 1 sunny, 2 clear (night), 3 partly cloudy / mostly sunny, 4 cloudy, 6 hazy, 8 light rain, 9 windy, 10 fog, 11 shower, 12 rain, 13 dusty, 14 frost, 15 snow, 16 storm, 17 light shower, 18 heavy shower, 19 tropical cyclone. Observed today: 3 ("Partly cloudy", "Mostly sunny"), 11 ("Shower or two"), 16 ("Possible storm").
- Several codes can share an artwork (e.g. 17 reuses 11 with fewer drops). An unknown code gets a neutral cloud.
- Colour is part of "pretty" **(user)**: a warm yellow sun, light grey clouds, blue rain, an amber bolt (as in the mockups). Each icon must stay readable on both the dark and light map styles.

### 6.4 Status line
- The status line gains " · Laidley forecast" (the précis town's name) **(call)**, so the tiles always say where they're for. Credit is already covered by "© Commonwealth of Australia, Bureau of Meteorology". Change "Radar data ©" to "Data ©" **(call)**.

### 6.5 Detail card (user: tap for more)
- Tapping a tile opens a card **beside the column (call)**, level with the tile where it fits and clamped inside the screen. The tapped tile is highlighted. Tapping another tile switches the card. ✕, tapping the map, or Escape closes it.
- Contents, top to bottom:
  1. "Friday 11 Dec · Laidley": the date and précis town.
  2. The précis text, bold: "Possible storm."
  3. "Max 33° · Min 21°" and "Rain 0–1 mm · 30% chance". Each part is left out when it's missing.
  4. The paragraph block, headed by its source: **"Ipswich forecast · 25 km away"** (a town; the distance from the location, rounded to the km, left out below 1 km) or **"Southeast Coast district"**. Then the paragraph for that date. If that source has no paragraph for that date (the district only covers 4 days), the block is left out.
  5. Fire danger and UV from the same source, when present for that date: "Fire danger: No Rating" and "UV: Sun protection 7:20am to 3:50pm, UV Index predicted to reach 12 [Extreme]". They sit under the block's heading, which shows even when there's no paragraph that date, so they always name their source.
  6. Small print: "BOM · issued 3:10 pm", the précis issue time in Brisbane time.
- The card can be as tall as it needs to be, up to the space above the bottom strip, and scrolls beyond that.

### 6.6 Interaction with existing controls
- The tiles take pointer events (the map doesn't pan from them). Keyboard shortcuts (`useKeyboard`) are unchanged.
- The open legend (bottom-left, above the tape) draws above the tiles if they overlap.
- The search field covers the top of the screen while open, and may cover the first tile.

## 7. Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| **A** | The Worker turns BOM's XML into one JSON for all towns. The client picks the nearest. | More Worker code (XML parsing). The phone downloads one small file, and moving the pin needs no network. | **Chosen (user).** The user asked about the 30 s limit. It's one file and one write about 2–4 times a day, with parsing measured at about 1 ms, so it's nowhere near the limit. |
| A′ | The Worker stores the raw XML and computes one location's forecast per request (`?lat&lon`). | A tiny response, but per-location work in the Worker and a request on every move. | Viable on time. Not chosen, because it breaks the movable-location rule. |
| B | The Worker mirrors the raw XML. The browser parses it with `DOMParser`. | The simplest Worker, but the phone downloads hundreds of KB per open, and the merge logic sits in the app. | Not chosen. |
| C | Per-location API with the nearest town picked in the Worker. | Same objection as A′, and adds nothing over it. | Ruled out. |

Data sources considered (2026-12-09): BOM Registered User hourly town forecasts (~$2.4k/yr after a $1.3k setup fee) and the gridded forecast database (~$5.5k/yr) were too costly. Open-Meteo has had no BOM model since 2025-06-26, and its global blend is coarse and has no forecaster input. The user chose the free BOM précis.

## 8. Docs

- Main spec: add the forecast job to the Worker section and `/api/forecast` to the API list. Note that the FTP-only rule covers forecasts too.
- Movable-location spec §2 (goal 4): the Worker now runs one non-radar job, still with no per-location work.

## 9. Testing (lean, as the project prefers)

- **Fixtures (already saved):** the real 2026-12-09 afternoon `IDQ11295.xml`, `IDQ11296.xml`, `IDQ10606.xml`, `IDQ11295.amoc.xml` and `IDM00013.dbf` are in `worker/__fixtures__/forecast/`. The values below come from them. BOM's FTP only keeps the latest files, so these can't be fetched again. The précis may be trimmed to a handful of towns for tests, but keep the original for the town-table script.
- **Unit tests:**
  - Parsing: Laidley has 8 periods. Period 0 has icon 16, no min/max, and pop 50. Fri 11 Dec has `rainMm` [0,1]. Wed 16 Dec has [0,10]. Ipswich and Brisbane town text are present. `QLD_PW015` has 4 periods. Entities are decoded (none of the fixtures contain one, so use a small made-up input).
  - Carry-forward: a stored file with today's max 34 plus a new issue with none for today gives 34 and `carried`. A different date isn't touched. No stored file gives null.
  - Only the changed sources are reparsed, and a source that fails keeps its old data.
  - Nearest towns: Calvert gives Laidley plus Ipswich. The distances in this doc (13 km and 25 km) are rough and depend on which Calvert point is used. With the repo's existing test point they come out at about 11 km and 27 km, so tests assert computed distances, not these figures. A point more than 60 km from every town-text town gives district text. Brisbane CBD gives Brisbane for both.
  - Fit count: tall, short and tiny heights give all tiles, `fit − 1` plus a button, and the button only.
  - `/api/forecast`: 404 before the first write, the object after, and the cache header.
- **Live check:** after deploy, wait for a cron at minute %10 == 5. `curl /api/forecast` returns 113 précis towns and recent `sentUtc`s. On a phone: the tiles show for the saved location; rotating re-fits them; "+N days" opens and folds; a tile tap shows the card with "Ipswich forecast · 25 km away" for a Calvert pin. Moving the pin to Brisbane switches to Brisbane's forecast with no reload. The next morning, confirm that period 0 of the morning issue had a max, and that the afternoon Today tile still shows it.

## 10. Left to the builder

- The XML parsing approach (hand-written or a library), within §4.2.
- The exact JSON field names, and whether to drop fields the UI never reads.
- Tile and card styling details, the slide animation, and exact sizes within the stated ballparks.
- The icon artwork, within §6.3.
- How the bottom strip is measured (§6.1).
