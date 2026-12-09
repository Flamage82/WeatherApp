import {
  FORECAST_KEY,
  FORECAST_SOURCES,
  type ForecastFile,
  type ForecastSourceId,
} from "../../shared/forecast";
import type { FtpSource } from "../ftpProtocol";
import { carryForward, emptyForecast } from "./merge";
import { parseAmoc, parsePrecis, parseText } from "./parse";

export type ForecastBucket = Pick<R2Bucket, "get" | "put">;

const dir = "/anon/gen/fwo";
const dec = new TextDecoder();
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The stored file, or null when there is none or it isn't valid JSON. An R2 read error is thrown, not
 * treated as "no file": starting from nothing would re-download everything and lose carried values.
 */
async function readStored(bucket: ForecastBucket): Promise<ForecastFile | null> {
  const o = await bucket.get(FORECAST_KEY);
  if (!o) return null;
  try {
    return (await o.json()) as ForecastFile;
  } catch {
    return null;
  }
}

/**
 * One product's full XML, checked and parsed, with its own issue and sent time. A file cut off mid-download,
 * or one with no areas, throws, so the previous data stays.
 */
function parseProduct(id: ForecastSourceId, xml: string) {
  if (!/<\/product>\s*$/.test(xml)) throw new Error(`${id}.xml incomplete`);
  const times = parseAmoc(xml);
  const part = id === "IDQ11295" ? parsePrecis(xml) : parseText(xml, id === "IDQ11296" ? "location" : "public-district");
  if (Object.keys(part).length === 0) throw new Error(`${id}.xml has no areas`);
  return { times, part };
}

/**
 * One forecast check. Reads each product's small `.amoc.xml` header and downloads the full XML only when
 * its sent-time differs from the stored one (a new issue or an amendment). A product that fails keeps its
 * previous data. Writes `forecast/qld.json` only when something changed. Returns the log line; throws only
 * when the stored file can't be read (`ingestForecast` logs that).
 */
export async function runForecast(deps: { ftp: FtpSource; bucket: ForecastBucket }): Promise<string> {
  const { ftp, bucket } = deps;
  const prev = await readStored(bucket);
  const blank = emptyForecast();
  const file: ForecastFile = {
    sources: { ...blank.sources, ...prev?.sources },
    precis: prev?.precis ?? {},
    townText: prev?.townText ?? {},
    districtText: prev?.districtText ?? {},
  };
  const entries: string[] = [];
  let changed = false;

  for (const id of FORECAST_SOURCES) {
    const before = file.sources[id];
    try {
      const head = parseAmoc(dec.decode(await ftp.retrieve(`${dir}/${id}.amoc.xml`)));
      if (head.sentUtc !== before.sentUtc) {
        // The times stored are the downloaded file's own, not the header's: if BOM shows a new header before
        // the new file, the old file is stored under its own time and the next run fetches again.
        const { times, part } = parseProduct(id, dec.decode(await ftp.retrieve(`${dir}/${id}.xml`)));
        if (times.sentUtc !== before.sentUtc) {
          if (id === "IDQ11295") file.precis = carryForward(prev?.precis ?? null, part as ForecastFile["precis"]);
          else if (id === "IDQ11296") file.townText = part as ForecastFile["townText"];
          else file.districtText = part as ForecastFile["districtText"];
          file.sources[id] = { ...times, lastError: null };
          changed = true;
          entries.push(`${id} new ${times.issueUtc.slice(11, 16)}Z`);
        } else if (before.lastError !== null) {
          file.sources[id] = { ...before, lastError: null };
          changed = true;
        }
      } else if (before.lastError !== null) {
        file.sources[id] = { ...before, lastError: null };
        changed = true;
      }
    } catch (e) {
      const message = errMsg(e);
      if (before.lastError !== message) changed = true;
      file.sources[id] = { ...before, lastError: message };
      entries.push(`${id} error: ${message}`);
    }
  }

  if (changed) {
    await bucket.put(FORECAST_KEY, JSON.stringify(file), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  }
  return entries.length ? `forecast ${entries.join(", ")}` : "forecast idle";
}
