# Forecast Tiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show BOM's free 7-day précis forecast for the town nearest the pin as a column of tiles on the radar screen, with a tap-for-detail card.

**Architecture:** The Worker checks BOM's `.amoc.xml` headers every 10 minutes. When a forecast is newly issued it downloads it, parses the three forecast XMLs into one `forecast/qld.json` in R2 (carrying today's min/max forward), and serves it at `/api/forecast`. The browser fetches that once, then picks the nearest précis town and paragraph source itself from a static town table. A responsive tile column and a detail card render it.

**Tech Stack:** TypeScript, Cloudflare Workers + R2 (FTP via the existing `FtpSource`), React 19, Vitest (node environment).

**Spec:** `docs/superpowers/specs/2026-12-09-forecast-tiles-design.md`

## Global Constraints

- BOM is fetched over **FTP only** (`ftp.bom.gov.au/anon/...`). Never `www.bom.gov.au` or `api.weather.bom.gov.au`.
- Queensland only: `IDQ11295` (précis), `IDQ11296` (town text), `IDQ10606` (district text). No NSW.
- The Worker does no per-location work. Nearest-town choice happens in the browser.
- The forecast job runs when `minute % 10 === 5` (UTC minute of `scheduledTime`), **after** both radar ingests finish, on its own FTP connection, and never throws.
- R2 key `forecast/qld.json`. `GET /api/forecast` uses `cache-control: public, max-age=300`, and returns 404 when the key is missing.
- Paragraph source: the nearest town-text town to the **location** if it's **≤ 60 km** away, otherwise the précis town's district.
- All dates and times are Brisbane local (UTC+10, no daylight saving).
- Fixture XML may be checked out with CRLF line endings. Parsers must accept `\r\n` and `\n`.
- Lean tests: pure logic gets unit tests, and UI is checked live (project preference).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The app stays open across Brisbane midnight.** Yesterday's tile disappears, and "TODAY" moves to the next date on the next 10 s clock tick, with no reload. *(Task 6 test: `forecastDays` with `today = "2026-12-10"` drops the 9th and labels the 10th TODAY.)*
2. **The forecast file is partial**, e.g. the first run had `IDQ11296` fail, so `townText` is `{}`. Tiles still render, and the card leaves out the paragraph block. *(Task 5 test: empty `townText` and `districtText` give `paragraph: null`. Task 6 test: `paragraph` is null on every day.)*
3. **The précis is empty** (first run failed). There's no column and no crash. *(Task 5 test: `chooseTowns` returns null.)*
4. **BOM amends a forecast** outside routine times: same `issue-time`, new `sent-time`. It must be picked up. *(Task 3 test: a changed `sentUtc` with the same `issueUtc` triggers a download.)*
5. **Paragraph text contains entities or CRLF** (`&apos;`, `&amp;`, `\r\n`). The text shows literally, with no stray `\r`. *(Task 1 test: a made-up input with `&apos;` and CRLF.)*

---

## File Structure

| File | Responsibility |
|---|---|
| `shared/forecast.ts` (new) | `ForecastFile` and related types, `FORECAST_SOURCES`, `FORECAST_KEY` |
| `worker/forecast/parse.ts` (new) | XML → typed data (amoc header, précis, text forecasts) |
| `worker/forecast/merge.ts` (new) | Combine new and previous files, carry-forward |
| `worker/forecast/job.ts` (new) | `runForecast`: amoc check → download → parse → merge → put |
| `worker/index.ts` (modify) | Schedule the job after the radars at minute % 10 === 5 |
| `worker/api.ts` (modify) | `GET /api/forecast` |
| `scripts/build-forecast-towns.mjs` (new) + `shared/forecastTowns.json` (generated, committed) | Town coordinate table |
| `src/location/location.ts` (modify) | Export `distanceKm` |
| `src/forecast/chooseTowns.ts` (new) | Nearest précis town and paragraph source |
| `src/forecast/days.ts` (new) | Tile day model and all text formatting |
| `src/forecast/fit.ts` (new) | How many tiles fit |
| `src/data/api.ts` (modify) | `fetchForecast` |
| `src/forecast/useForecast.ts` (new) | Fetch and refresh hook |
| `src/forecast/ForecastIcon.tsx`, `ForecastColumn.tsx`, `ForecastCard.tsx` (new) | UI |
| `src/radar/RadarScreen.tsx`, `src/controls/StatusBar.tsx` (modify) | Wiring, status line |

---

### Task 1: Shared types and XML parsers

**Files:**
- Create: `shared/forecast.ts`, `worker/forecast/parse.ts`
- Test: `worker/forecast/parse.test.ts`

**Interfaces:**
- Produces (in `shared/forecast.ts`):
```ts
export const FORECAST_SOURCES = ["IDQ11295", "IDQ11296", "IDQ10606"] as const;
export type ForecastSourceId = (typeof FORECAST_SOURCES)[number];
export const FORECAST_KEY = "forecast/qld.json";
export type PrecisDay = {
  date: string; icon: number | null; min: number | null; max: number | null;
  rainMm: [number, number] | null; pop: number | null; text: string | null; carried?: true;
};
export type TextDay = { date: string; text: string | null; fireDanger?: string; uv?: string };
export type ForecastArea<D> = { name: string; days: D[] };
export type SourceState = { sentUtc: string; issueUtc: string; lastError: string | null };
export type ForecastFile = {
  sources: Record<ForecastSourceId, SourceState>;
  precis: Record<string, ForecastArea<PrecisDay>>;
  townText: Record<string, ForecastArea<TextDay>>;
  districtText: Record<string, ForecastArea<TextDay>>;
};
```
- Produces (in `worker/forecast/parse.ts`):
  - `parseAmoc(xml: string): { sentUtc: string; issueUtc: string }`. It reads `<sent-time>` and `<issue-time-utc>`, works on both the `.amoc.xml` header and the full product, and throws if either is missing.
  - `parsePrecis(xml: string): Record<string, ForecastArea<PrecisDay>>`: areas with `type="location"`.
  - `parseText(xml: string, areaType: "location" | "public-district"): Record<string, ForecastArea<TextDay>>`
  - `decodeXml(s: string): string`

- [ ] **Step 1: Write the failing tests** (load fixtures with `readFileSync(new URL("../__fixtures__/forecast/IDQ11295.xml", import.meta.url), "utf8")`)

```ts
it("parses the amoc header", () => {
  expect(parseAmoc(amoc)).toEqual({ sentUtc: "2026-12-09T05:10:08Z", issueUtc: "2026-12-09T05:10:00Z" });
});
it("parses Laidley's précis", () => {
  const p = parsePrecis(precisXml);
  expect(Object.keys(p)).toHaveLength(113);
  const l = p["QLD_PT113"]!;
  expect(l.name).toBe("Laidley");
  expect(l.days.map((d) => d.date)).toEqual(["2026-12-09","2026-12-10","2026-12-11","2026-12-12","2026-12-13","2026-12-14","2026-12-15","2026-12-16"]);
  expect(l.days[0]).toEqual({ date: "2026-12-09", icon: 16, min: null, max: null, rainMm: null, pop: 50, text: "Shower or two. Storm." });
  expect(l.days[1]).toMatchObject({ icon: 16, min: 19, max: 36, rainMm: null, pop: 20 });
  expect(l.days[2]!.rainMm).toEqual([0, 1]);
  expect(l.days[7]).toMatchObject({ icon: 11, min: 22, max: 34, rainMm: [0, 10], pop: 60, text: "Shower or two." });
});
it("parses town and district text", () => {
  const t = parseText(townXml, "location");
  expect(Object.keys(t)).toHaveLength(23);
  expect(t["QLD_PT014"]!.name).toBe("Ipswich");
  expect(t["QLD_PT001"]!.days[0]).toMatchObject({ date: "2026-12-09", fireDanger: "No Rating" });
  expect(t["QLD_PT001"]!.days[0]!.uv).toMatch(/^Sun protection 7:20am to 3:50pm/);
  const d = parseText(districtXml, "public-district");
  expect(Object.keys(d)).toHaveLength(15);
  expect(d["QLD_PW015"]!.name).toBe("Southeast Coast");
  expect(d["QLD_PW015"]!.days).toHaveLength(4);
  expect(d["QLD_PW015"]!.days[1]!.fireDanger).toBeUndefined();
});
it("decodes entities and tolerates CRLF", () => {   // Review Focus 5
  const xml = '<product>\r\n<issue-time-utc>x</issue-time-utc>\r\n<area aac="QLD_PW099" description="Darling Downs &amp; Granite Belt" type="public-district" parent-aac="QLD_FA001">\r\n<forecast-period index="0" start-time-local="2026-12-09T00:00:00+10:00">\r\n<text type="forecast">It&apos;s hot &lt;35&gt;.</text>\r\n</forecast-period>\r\n</area>\r\n</product>';
  const d = parseText(xml, "public-district")["QLD_PW099"]!;
  expect(d.name).toBe("Darling Downs & Granite Belt");
  expect(d.days[0]!.text).toBe("It's hot <35>.");
});
```

- [ ] **Step 2: Run** `npx vitest run worker/forecast/parse.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `shared/forecast.ts` and `worker/forecast/parse.ts`. Use regex scanning, with no dependency. Self-closing `<area .../>` tags (region and district headers) must be skipped, not matched up to a later `</area>`. Match the opening tag's own `>` and not `/>`. `date` = `start-time-local.slice(0, 10)`. `precipitation_range` "A to B mm" → `[A, B]`. `probability_of_precipitation` "N%" → N. `forecast_icon_code` → number. `air_temperature_minimum`/`maximum` → number. Missing values are `null`. In text files, `forecast` → `text`, `fire_danger` → `fireDanger`, `uv_alert` → `uv` (left out when absent). Decode `&amp; &lt; &gt; &quot; &apos;` and numeric `&#N;`/`&#xH;`. Trim text.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit** `git add shared/forecast.ts worker/forecast && git commit -m "Forecast: types and BOM XML parsers"`

---

### Task 2: Merge with carry-forward

**Files:**
- Create: `worker/forecast/merge.ts`
- Test: `worker/forecast/merge.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  - `emptyForecast(): ForecastFile`: every source is `{ sentUtc: "", issueUtc: "", lastError: null }`, and every part is `{}`.
  - `carryForward(prev: ForecastFile["precis"] | null, next: ForecastFile["precis"]): ForecastFile["precis"]`. Returns a new object. For each town and day in `next` where `max` (or `min`) is null and `prev` has the same town and **same date** with a non-null value, it copies that value and sets `carried: true`. It never mutates its inputs.

- [ ] **Step 1: Write the failing tests**

```ts
const day = (date: string, min: number | null, max: number | null): PrecisDay =>
  ({ date, icon: 3, min, max, rainMm: null, pop: 10, text: "x" });
it("carries today's max and min from the previous issue", () => {
  const prev = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", 20, 34)] } };
  const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null), day("2026-12-10", 19, 36)] } };
  const r = carryForward(prev, next);
  expect(r.QLD_PT113!.days[0]).toMatchObject({ min: 20, max: 34, carried: true });
  expect(r.QLD_PT113!.days[1]!.carried).toBeUndefined();
  expect(next.QLD_PT113.days[0]!.max).toBeNull(); // not mutated
});
it("only carries from the same date", () => {
  const prev = { QLD_PT113: { name: "Laidley", days: [day("2026-12-08", 18, 33)] } };
  const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null)] } };
  expect(carryForward(prev, next).QLD_PT113!.days[0]).toMatchObject({ min: null, max: null });
});
it("with no previous file, carries nothing", () => {
  const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null)] } };
  expect(carryForward(null, next).QLD_PT113!.days[0]!.max).toBeNull();
});
it("carried values chain into the next issue", () => {
  const prev = { QLD_PT113: { name: "Laidley", days: [{ ...day("2026-12-09", 20, 34), carried: true as const }] } };
  const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null)] } };
  expect(carryForward(prev, next).QLD_PT113!.days[0]!.max).toBe(34);
});
```

- [ ] **Step 2: Run** `npx vitest run worker/forecast/merge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions in `worker/forecast/merge.ts`.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Forecast: carry today's min/max forward"`

---

### Task 3: Forecast job and schedule

**Files:**
- Create: `worker/forecast/job.ts`
- Modify: `worker/index.ts`
- Test: `worker/forecast/job.test.ts`, `worker/index.test.ts`

**Interfaces:**
- Consumes: `FtpSource` (`worker/ftpProtocol.ts`), Tasks 1–2.
- Produces:
  - `type ForecastBucket = Pick<R2Bucket, "get" | "put">`
  - `runForecast(deps: { ftp: FtpSource; bucket: ForecastBucket }): Promise<string>` (the log line).
  - `shouldRunForecast(scheduledTimeMs: number): boolean` in `worker/index.ts`: `Math.floor(ms / 60_000) % 10 === 5`.

**Behaviour of `runForecast`:**
1. `prev` is the parsed JSON at `FORECAST_KEY`, or null if it's missing or unparseable.
2. For each id in `FORECAST_SOURCES`, in order: `retrieve("/anon/gen/fwo/{id}.amoc.xml")` → `parseAmoc`. If `prev?.sources[id].sentUtc === sentUtc`, skip it. Otherwise `retrieve("/anon/gen/fwo/{id}.xml")` and parse it (`IDQ11295` → `parsePrecis`, `IDQ11296` → `parseText(..., "location")`, `IDQ10606` → `parseText(..., "public-district")`), then set that part and `sources[id] = { sentUtc, issueUtc, lastError: null }`. On any error for that id, keep the previous part and source times, and set `lastError` to the message.
3. Apply `carryForward(prev?.precis ?? null, next.precis)` only when the précis was re-parsed.
4. If no source changed and no `lastError` value differs from `prev`'s, return `"forecast idle"` without a `put`. Otherwise `put(FORECAST_KEY, JSON.stringify(file), { httpMetadata: { contentType: "application/json; charset=utf-8" } })`.
5. Log line: `"forecast idle"`, or `"forecast "` followed by one entry per changed or failed id, joined with `", "`: `"IDQ11295 new 05:10Z"` (the `HH:MMZ` of `issueUtc`) or `"IDQ11296 error: <message>"`.

- [ ] **Step 1: Write the failing tests** (`job.test.ts`). Build a fake `FtpSource` whose `retrieve` serves the fixture files by path, with `TextEncoder`. Use an in-memory fake bucket with `get` returning `{ json: async () => JSON.parse(v) }` or null, and `put` recording calls.

```ts
it("first run downloads all three and writes one file", async () => {
  const r = await runForecast({ ftp, bucket });
  expect(r).toBe("forecast IDQ11295 new 05:10Z, IDQ11296 new 23:36Z, IDQ10606 new 23:36Z"); // the fixtures' issue-time-utc
  const f = JSON.parse(store.get(FORECAST_KEY)!) as ForecastFile;
  expect(Object.keys(f.precis)).toHaveLength(113);
  expect(f.sources.IDQ11295.sentUtc).toBe("2026-12-09T05:10:08Z");
});
it("unchanged headers: only the amoc files are fetched, nothing is written", async () => {
  await runForecast({ ftp, bucket }); retrieve.mockClear(); put.mockClear();
  expect(await runForecast({ ftp, bucket })).toBe("forecast idle");
  expect(retrieve.mock.calls.map((c) => c[0])).toEqual(FORECAST_SOURCES.map((id) => `/anon/gen/fwo/${id}.amoc.xml`));
  expect(put).not.toHaveBeenCalled();
});
it("an amended forecast (same issue time, new sent time) is downloaded", async () => { // Review Focus 4
  await runForecast({ ftp, bucket });
  amocOverride.IDQ11295 = amoc.replace("05:10:08Z", "06:02:41Z"); retrieve.mockClear();
  await runForecast({ ftp, bucket });
  expect(retrieve).toHaveBeenCalledWith("/anon/gen/fwo/IDQ11295.xml");
});
it("a failing source keeps its old data and records the error", async () => {
  await runForecast({ ftp, bucket });
  amocOverride.IDQ11296 = amoc.replace("05:10:08Z", "07:00:00Z"); failPath = "/anon/gen/fwo/IDQ11296.xml";
  expect(await runForecast({ ftp, bucket })).toBe("forecast IDQ11296 error: boom");
  const f = JSON.parse(store.get(FORECAST_KEY)!) as ForecastFile;
  expect(Object.keys(f.townText)).toHaveLength(23);
  expect(f.sources.IDQ11296.lastError).toBe("boom");
});
```
(The `amoc` fixture is IDQ11295's header. For the other ids the fake serves a copy with `IDQ11295` replaced by the id and the issue and sent times taken from their full XML's header, using `parseAmoc` on the full file.)

In `index.test.ts`: change the existing `scheduledTime` to `Date.UTC(2026, 9, 27, 3, 4)` (minute 4), and add `vi.mock("./forecast/job", () => ({ runForecast: vi.fn(async () => "forecast idle") }))`. Add:
```ts
it("at minute %10 === 5 runs the forecast after both radars, on a third connection", async () => {
  // scheduledTime Date.UTC(2026, 9, 27, 3, 5); runIngest resolves report(2)
  expect(log.mock.calls[0]![0]).toBe("marburg +2 | stapylton +2 | forecast idle");
  expect(close).toHaveBeenCalledTimes(3);
  // ordering: runForecast's first call happens after both runIngest promises resolved (check with a resolution-order array)
});
it("shouldRunForecast", () => {
  expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 5))).toBe(true);
  expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 15))).toBe(true);
  expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 0))).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run worker`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `runForecast` and, in `index.ts`, `ingestForecast(bucket)`. It opens `openBomFtp()`, calls `runForecast`, closes in `finally`, and turns any throw into `"forecast failed: <message>"`. In `scheduled`, the radars' `Promise.all` is followed by `ingestForecast` only when `shouldRunForecast(event.scheduledTime)`, and the lines are joined with `" | "`.
- [ ] **Step 4: Run** `npx vitest run worker`. Expected: PASS, including the existing tests.
- [ ] **Step 5: Commit** `git commit -m "Forecast: Worker job on the 10-minute cron"`

---

### Task 4: `/api/forecast`, deploy, live check

**Files:**
- Modify: `worker/api.ts`, `src/data/api.ts`
- Test: `worker/api.test.ts`

**Interfaces:**
- Produces: `fetchForecast(): Promise<ForecastFile | null>` in `src/data/api.ts` (via `getJsonOr404`).

- [ ] **Step 1: Write the failing tests** (in `api.test.ts`, using the existing `fakeBucket` helper and adding a `forecast/qld.json` key where needed)
```ts
it("forecast: 404 before the first write", async () => {
  expect((await handleApi(new Request("https://x/api/forecast"), fakeBucket([]).bucket, NOW)).status).toBe(404);
});
it("forecast: serves the stored file with a 5 min cache", async () => {
  // store "forecast/qld.json" = '{"precis":{}}'
  const res = await handleApi(new Request("https://x/api/forecast"), bucket, NOW);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  expect(await res.json()).toEqual({ precis: {} });
});
it("forecast: extra path segments are 404", async () => {
  expect((await handleApi(new Request("https://x/api/forecast/x"), bucket, NOW)).status).toBe(404);
});
```
- [ ] **Step 2: Run** `npx vitest run worker/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `handleApi`, before the product check: `kind === "forecast"` with no further segments → `object(bucket, FORECAST_KEY, JSON_CT, "public, max-age=300")`. Then add `fetchForecast`.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "Forecast: /api/forecast"`
- [ ] **Step 6: Deploy and check live.** Run `npm run deploy`. Wait for a cron at minute %10 == 5 (`npx wrangler tail rain-radar` should show `… | forecast IDQ11295 new …`). Then run `curl -s https://<worker>/api/forecast | node -e "const f=JSON.parse(require('fs').readFileSync(0));console.log(Object.keys(f.precis).length, f.sources)"`. Expected: `113` and three recent `sentUtc`s with `lastError: null`. The next run at minute %10 == 5 logs `forecast idle`. From here on, `npm run dev` reads this file from the remote R2 bucket, so the UI tasks have real data.

---

### Task 5: Town table and nearest-town choice

**Files:**
- Create: `scripts/build-forecast-towns.mjs`, `shared/forecastTowns.json` (generated), `src/forecast/chooseTowns.ts`
- Modify: `src/location/location.ts` (export `distanceKm`)
- Test: `src/forecast/chooseTowns.test.ts`, `src/location/location.test.ts`

**Interfaces:**
- Produces:
  - `distanceKm(a: LatLon, b: LatLon): number` in `location.ts`: `Math.hypot(...offsetKm(a, b))`. Refactor `nearestRadar` to use it.
  - `type ForecastTown = { aac: string; name: string; lat: number; lon: number; district: string }`. `shared/forecastTowns.json` is a `ForecastTown[]`.
  - `TEXT_TOWN_MAX_KM = 60`
  - `type TownChoice = { precis: { aac: string; name: string; km: number }; paragraph: { kind: "town"; aac: string; name: string; km: number } | { kind: "district"; aac: string; name: string } | null }`
  - `chooseTowns(p: LatLon, towns: ForecastTown[], file: ForecastFile): TownChoice | null`. The précis town is the nearest town present in `file.precis` (null if none). The paragraph is the nearest town present in `file.townText` if it's ≤ `TEXT_TOWN_MAX_KM` from `p`, otherwise `file.districtText[precisTown.district]`, or null if that's missing too.

- [ ] **Step 1: Write the script** (`node scripts/build-forecast-towns.mjs <IDM00013.dbf> <IDQ11295.xml> <IDQ11296.xml> <out.json>`). It parses the dBase III file: the header record count is at byte 4 (uint32 LE), the header length at 8 (uint16), and the record length at 10 (uint16). Field descriptors are 32 bytes each, starting at 32 and ending at `0x0D` (name is 11 bytes, null-padded; length is at offset 16). Records start at the header length, each with a 1-byte deletion flag, decoded as latin1 and trimmed. Keep rows whose `AAC` appears as a `type="location"` area in either XML, as `{ aac: AAC, name: PT_NAME, lat: +LAT, lon: +LON, district: AAC_PW }`, sorted by `aac`, and write the JSON with no indentation.
- [ ] **Step 2: Run** it with the fixture paths, writing `shared/forecastTowns.json`. Expected: 113 entries. `QLD_PT113` is Laidley at about −27.631, 152.394 with district `QLD_PW015`.
- [ ] **Step 3: Write the failing tests** (`chooseTowns.test.ts` loads `shared/forecastTowns.json` and a `ForecastFile` built from the Task 1 parsers on the fixtures; `CALVERT = { lat: -27.67217111736596, lon: 152.49661614726207 }`)
```ts
it("Calvert: Laidley tiles, Ipswich paragraph", () => {
  const c = chooseTowns(CALVERT, towns, file)!;
  expect(c.precis).toMatchObject({ aac: "QLD_PT113", name: "Laidley" });
  expect(c.precis.km).toBeCloseTo(11.1, 0);
  expect(c.paragraph).toMatchObject({ kind: "town", aac: "QLD_PT014", name: "Ipswich" });
  expect((c.paragraph as { km: number }).km).toBeCloseTo(26.8, 0);
});
it("Brisbane CBD: Brisbane for both", () => {
  const c = chooseTowns({ lat: -27.4698, lon: 153.0251 }, towns, file)!;
  expect(c.precis.aac).toBe("QLD_PT001");
  expect(c.paragraph).toMatchObject({ kind: "town", aac: "QLD_PT001" });
});
it("Kingaroy: over 60 km from any town text → district", () => {
  const c = chooseTowns({ lat: -26.5407, lon: 151.8394 }, towns, file)!;
  expect(c.precis).toMatchObject({ aac: "QLD_PT110", name: "Kingaroy" });
  expect(c.paragraph).toEqual({ kind: "district", aac: "QLD_PW014", name: "Wide Bay and Burnett" });
});
it("partial file: no town or district text → paragraph null", () => {        // Review Focus 2
  expect(chooseTowns(CALVERT, towns, { ...file, townText: {}, districtText: {} })!.paragraph).toBeNull();
});
it("empty précis → null", () => {                                            // Review Focus 3
  expect(chooseTowns(CALVERT, towns, { ...file, precis: {} })).toBeNull();
});
```
In `location.test.ts`: `distanceKm(CALVERT, CALVERT)` is 0, and `nearestRadar` results are unchanged (the existing tests still pass).
- [ ] **Step 4: Run** `npx vitest run src/forecast src/location`. Expected: FAIL, then implement, then PASS.
- [ ] **Step 5: Commit** `git add scripts shared/forecastTowns.json src/forecast src/location && git commit -m "Forecast: town table and nearest-town choice"`

---

### Task 6: Day model, labels, fit count

**Files:**
- Create: `src/forecast/days.ts`, `src/forecast/fit.ts`
- Test: `src/forecast/days.test.ts`, `src/forecast/fit.test.ts`

**Interfaces:**
- Consumes: `TownChoice` (Task 5), `ForecastFile` (Task 1).
- Produces (`days.ts`):
  - `brisbaneDate(ms: number): string` → `YYYY-MM-DD` at UTC+10.
  - `type TileDay = PrecisDay & { isToday: boolean; paragraph: TextDay | null }`
  - `forecastDays(file: ForecastFile, choice: TownChoice, today: string): TileDay[]`. Drops `date < today`. `paragraph` is the matching-date day from the chosen source, or null.
  - `dayLabel(d: TileDay): string` → `"TODAY"` or the weekday as `"THU"`.
  - `longDate(date: string): string` → `"Friday 11 Dec"`.
  - `tempsLabel(d: PrecisDay): { max: string; min: string }` → `"36°"`/`"19°"`, `""` for a missing min, `max: "—"` when max is missing.
  - `rainLabel(d: TileDay): string` → `"0–1 mm"` (en dash), `"0 mm"` for `[0,0]`, `"50%"` when `isToday` and `rainMm` is null and `pop` isn't, otherwise `""`.
  - `paragraphLabel(choice: TownChoice): string | null` → `"Ipswich forecast · 27 km away"` (rounded; left out below 1 km: `"Brisbane forecast"`), `"Wide Bay and Burnett district"`, or null.
  - `issuedLabel(issueUtc: string): string` → `"issued 3:10 pm"`.
- Produces (`fit.ts`): `TILE_H = 66`, `TILE_GAP = 4`, `fitTiles(availablePx: number, total: number): { shown: number; hidden: number }`. `fit = floor((availablePx + TILE_GAP) / (TILE_H + TILE_GAP))`. If `fit >= total`, show all; otherwise `shown = max(fit − 1, 0)` and `hidden = total − shown`.

- [ ] **Step 1: Write the failing tests**
```ts
expect(brisbaneDate(Date.UTC(2026, 11, 9, 13, 59))).toBe("2026-12-09");
expect(brisbaneDate(Date.UTC(2026, 11, 9, 14, 0))).toBe("2026-12-10");
const days = forecastDays(file, calvertChoice, "2026-12-09");
expect(days).toHaveLength(8);
expect(days[0]).toMatchObject({ isToday: true, icon: 16, pop: 50 });
expect(days[0]!.paragraph!.text).toMatch(/^Partly cloudy/);        // Ipswich town text, 9 Dec
expect(dayLabel(days[0]!)).toBe("TODAY"); expect(dayLabel(days[1]!)).toBe("THU");
expect(rainLabel(days[0]!)).toBe("50%"); expect(rainLabel(days[1]!)).toBe(""); expect(rainLabel(days[2]!)).toBe("0–1 mm");
expect(rainLabel(days[7]!)).toBe("0–10 mm");
expect(tempsLabel(days[0]!)).toEqual({ max: "—", min: "" });
expect(tempsLabel(days[1]!)).toEqual({ max: "36°", min: "19°" });
expect(longDate("2026-12-11")).toBe("Friday 11 Dec");
// Review Focus 1: midnight rollover
const next = forecastDays(file, calvertChoice, "2026-12-10");
expect(next[0]).toMatchObject({ date: "2026-12-10", isToday: true }); expect(next).toHaveLength(7);
// Review Focus 2: district only covers 4 days
const k = forecastDays(file, kingaroyChoice, "2026-12-09");
expect(k[3]!.paragraph).not.toBeNull(); expect(k[4]!.paragraph).toBeNull();
expect(forecastDays({ ...file, townText: {}, districtText: {} }, { ...calvertChoice, paragraph: null }, "2026-12-09").every((d) => d.paragraph === null)).toBe(true);
expect(paragraphLabel(calvertChoice)).toBe("Ipswich forecast · 27 km away");
expect(paragraphLabel(kingaroyChoice)).toBe("Wide Bay and Burnett district");
expect(issuedLabel("2026-12-09T05:10:00Z")).toBe("issued 3:10 pm");
// fit.ts
expect(fitTiles(556, 8)).toEqual({ shown: 8, hidden: 0 });   // 8×66 + 7×4
expect(fitTiles(555, 8)).toEqual({ shown: 6, hidden: 2 });
expect(fitTiles(66, 8)).toEqual({ shown: 0, hidden: 8 });
expect(fitTiles(0, 8)).toEqual({ shown: 0, hidden: 8 });
expect(fitTiles(300, 0)).toEqual({ shown: 0, hidden: 0 });
```
- [ ] **Step 2: Run** `npx vitest run src/forecast`. Expected: FAIL, then implement, then PASS. Format weekday and date in UTC after shifting by +10 h, so the result doesn't depend on the test machine's time zone.
- [ ] **Step 3: Commit** `git commit -m "Forecast: tile day model, labels, fit count"`

---

### Task 7: Tile column, overflow, status line

**Files:**
- Create: `src/forecast/ForecastIcon.tsx`, `src/forecast/ForecastColumn.tsx`, `src/forecast/useForecast.ts`
- Modify: `src/radar/RadarScreen.tsx`, `src/controls/StatusBar.tsx`

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces:
  - `useForecast(): ForecastFile | null`: fetches on mount, then every 30 min while `document.visibilityState === "visible"`, and on becoming visible if the last fetch was ≥ 30 min ago. A failure keeps the previous value.
  - `ForecastIcon({ code }: { code: number | null })`: inline SVG, about 26 × 22.
  - `ForecastColumn({ days, choice, issueUtc, bottomPx }: { days: TileDay[]; choice: TownChoice; issueUtc: string; bottomPx: number })`
  - `StatusBar` gains the prop `forecastTown: string | null`.

- [ ] **Step 1: Icons.** Map codes to artwork: 1 sun; 2 moon; 3 sun and cloud; 4 cloud; 6 haze (sun with lines); 8 and 17 cloud with 2 drops; 9 wind lines; 10 fog lines; 11 cloud with 3 drops; 12 and 18 cloud with heavy drops; 13 dust (cloud with dots); 14 frost (snowflake on cloud); 15 snowflake; 16 cloud with amber bolt; 19 cyclone spiral; anything else a neutral cloud. Colours: sun `#fbbf24`, cloud `#e5e7eb`/`#9ca3af`, rain `#60a5fa`, bolt `#fbbf24` (as in `forecast-tiles-v2.html`). Before finalising, check the code list against BOM's icon documentation and note any differences in a comment.
- [ ] **Step 2: Column.** Position it absolutely at `left: 12`, `top: calc(58px + env(safe-area-inset-top))`, `bottom: bottomPx + 8`. Measure its own height with a `ResizeObserver` → `fitTiles`. Tiles are `TILE_H` × 60 px with a `TILE_GAP` gap, `background: rgba(5,8,12,0.65)`, `border: 1px solid var(--control-border)`, `boxShadow: var(--control-shadow)`, and radius 10. Today's tile has a brighter border (`rgba(255,255,255,0.5)`). Contents: `dayLabel` (10 px, 600), the icon, `tempsLabel` (max 12 px bold, min dimmed), and `rainLabel` (9.5 px, `#7cc4ff`). When `hidden > 0`, the last slot is a button labelled `+{hidden} days ▸` (or `+1 day ▸`). Tapping it shows the hidden tiles as a second column at `left: 12 + 60 + 4`, and the button reads `◂ less`. A `pointerdown` outside the component's root, or Escape, closes the overflow (and the card from Task 8). The tiles get `onMouseDown={e => e.preventDefault()}`, as `MapButton` has, so Space keeps meaning play. Put the column in the stacking order below the bottom strip, so the open legend draws over the tiles (spec §6.6).
- [ ] **Step 3: Wire up RadarScreen.** `const forecast = useForecast()`. Measure the bottom strip `div` with a `ResizeObserver`, giving `stripPx`. Then `choice = forecast && chooseTowns(location, forecastTowns, forecast)` and `days = choice ? forecastDays(forecast, choice, brisbaneDate(now)) : []`. Render the column when `days.length > 0`. Pass `forecastTown={choice?.precis.name ?? null}` to `StatusBar`, which appends ` · {town} forecast` to the first line and changes "Radar data ©" to "Data ©".
- [ ] **Step 4: Check live** (`npm run dev`, Playwright MCP, phone viewport 390×844, then 390×600, then 844×390). Expected:
  - 844 tall: today plus 7 tiles and no button.
  - 600 tall: some tiles plus "+N days"; tapping it opens the second column, and tapping the map folds it.
  - Landscape: just the button.
  - Status line shows "· Laidley forecast" with the location at Calvert, and searching "Brisbane" switches the tiles to Brisbane with no reload.
  - Both light and dark map styles keep the icons readable.
  - `npm test` passes and `npx tsc --noEmit` is clean.
- [ ] **Step 5: Commit** `git commit -m "Forecast: tile column on the radar screen"`

---

### Task 8: Detail card

**Files:**
- Create: `src/forecast/ForecastCard.tsx`
- Modify: `src/forecast/ForecastColumn.tsx`

**Interfaces:**
- Consumes: Task 6 labels.
- Produces: `ForecastCard({ day, town, paragraphLabel, issueUtc, top, onClose })`

- [ ] **Step 1: Implement.** Tapping a tile selects it (highlight border `#7cc4ff`) and opens the card at `left` = column right edge + 8, with `top` = the tile's top clamped so the card fits above `bottomPx`. Its `maxHeight` is the space available, with `overflowY: auto`. Contents in order:
  1. `{longDate} · {town}` (13 px, bold).
  2. The précis text (bold).
  3. `Max 33° · Min 21°`, with missing parts left out.
  4. `Rain 0–1 mm · 30% chance`, with missing parts left out.
  5. If `day.paragraph?.text`: a small uppercase `paragraphLabel`, then the paragraph.
  6. If present: `Fire danger: …` and `UV: …`.
  7. Small print: `BOM · {issuedLabel(issueUtc)}`.

  Tapping another tile switches the card. ✕, a map tap, or Escape closes it. Width is about 220 px, in the same dark style as the tiles (`rgba(5,8,12,0.92)`).
- [ ] **Step 2: Check live** (Playwright, 390×600, location Calvert). Tap Fri: the card reads "Friday 11 Dec · Laidley" and "Rain 0–1 mm · 30% chance" (or whatever the current issue says), then "IPSWICH FORECAST · 27 KM AWAY" and a paragraph. Today's card shows "Fire danger" and "UV". Search "Kingaroy": the card shows "WIDE BAY AND BURNETT DISTRICT" for the first 4 days and no paragraph block after that. Escape closes it. `npm test` and `npx tsc --noEmit` are clean.
- [ ] **Step 3: Commit** `git commit -m "Forecast: detail card"`

---

### Task 9: Docs, deploy, final live check

**Files:**
- Modify: `docs/superpowers/specs/2026-10-27-rain-radar-design.md` (Worker section: the forecast job; API list: `/api/forecast`; the FTP-only rule covers forecasts), `docs/superpowers/specs/2026-11-03-movable-location-design.md` (§2 goal 4: one non-radar job, still no per-location work)

- [ ] **Step 1: Edit both specs** as above, one or two lines each.
- [ ] **Step 2: Deploy** `npm run deploy`. On a phone: the tiles appear for the saved location, rotating re-fits them, and the card opens and closes.
- [ ] **Step 3: Next-morning check** (it can't be done the same day): after the ~03:10 Brisbane issue, `curl /api/forecast` and check whether Laidley's period 0 has `max`. Then after the ~15:10 issue, check that the Today tile still shows a max with `carried: true` in the JSON. Record the result in the main spec next to the §3 assumption.
- [ ] **Step 4: Commit** `git commit -m "Forecast: docs"`
