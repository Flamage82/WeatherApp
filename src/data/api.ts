import type { ProductId } from "../../shared/config";
import type { ForecastFile } from "../../shared/forecast";
import type { Manifest, RadarGeometry } from "../../shared/types";
import { cachedGet } from "./frameCache";

/** Every request is abandoned after this, so a hung fetch can't hold up a refresh or a day listing. */
export const FETCH_TIMEOUT_MS = 15_000;

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });

async function getOk(url: string): Promise<Response> {
  const res = await get(url);
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return res;
}

/** JSON body of `url`, or null on 404. */
async function getJsonOr404<T>(url: string): Promise<T | null> {
  const res = await get(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return res.json();
}

export async function fetchManifest(p: ProductId): Promise<Manifest> {
  return (await getOk(`/api/manifest/${p}`)).json();
}

export async function fetchFrame(p: ProductId, stamp: string): Promise<Uint8Array> {
  const url = `/api/frame/${p}/${stamp}`;
  const res = await cachedGet(url, get, Date.now());
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function fetchMeta(p: ProductId): Promise<RadarGeometry> {
  return (await getOk(`/api/meta/${p}`)).json();
}

/** The product's earliest archived stamp (YYYYMMDDHHMM), or null if it has no frames: the scroll-back floor. */
export async function fetchEarliest(p: ProductId): Promise<string | null> {
  return ((await (await getOk(`/api/earliest/${p}`)).json()) as { stamp: string | null }).stamp;
}

/** Ascending stamps (YYYYMMDDHHMM) for one UTC day (`day` = YYYYMMDD); `[]` on 404. */
export async function fetchDay(p: ProductId, day: string): Promise<string[]> {
  return (await getJsonOr404<{ frames: string[] }>(`/api/day/${p}/${day}`))?.frames ?? [];
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** An area map whose every area has a `days` array. */
const isAreaMap = (x: unknown) =>
  isObject(x) && Object.values(x).every((a) => isObject(a) && Array.isArray(a.days));

/**
 * The parts of the file the screen reads without checking. Missing day fields are fine: they show as "—".
 * Checking at this boundary keeps a bad file from crashing the radar screen.
 */
function isForecastFile(x: unknown): x is ForecastFile {
  if (!isObject(x) || !isObject(x.sources)) return false;
  const precisSource = x.sources.IDQ11295;
  return (
    isObject(precisSource) &&
    typeof precisSource.issueUtc === "string" &&
    isAreaMap(x.precis) &&
    isAreaMap(x.townText) &&
    isAreaMap(x.districtText)
  );
}

/**
 * The combined Queensland forecast, or null before the Worker has written it. Throws on a file of the wrong
 * shape (for example after a format change), so the caller keeps the last good one.
 */
export async function fetchForecast(): Promise<ForecastFile | null> {
  const file = await getJsonOr404<unknown>("/api/forecast");
  if (file !== null && !isForecastFile(file)) throw new Error("GET /api/forecast: not a forecast file");
  return file;
}
