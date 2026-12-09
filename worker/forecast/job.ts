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

async function readStored(bucket: ForecastBucket): Promise<ForecastFile | null> {
  try {
    const o = await bucket.get(FORECAST_KEY);
    return o ? ((await o.json()) as ForecastFile) : null;
  } catch {
    return null;
  }
}

/** Parse one product's full XML into its part of the file. */
function parsePart(id: ForecastSourceId, xml: string, file: ForecastFile): void {
  if (id === "IDQ11295") file.precis = parsePrecis(xml);
  else if (id === "IDQ11296") file.townText = parseText(xml, "location");
  else file.districtText = parseText(xml, "public-district");
}

/**
 * One forecast check. Reads each product's small `.amoc.xml` header and downloads the full XML only when
 * its sent-time differs from the stored one (a new issue or an amendment). A product that fails keeps its
 * previous data. Writes `forecast/qld.json` only when something changed. Returns the log line.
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
        parsePart(id, dec.decode(await ftp.retrieve(`${dir}/${id}.xml`)), file);
        if (id === "IDQ11295") file.precis = carryForward(prev?.precis ?? null, file.precis);
        file.sources[id] = { ...head, lastError: null };
        changed = true;
        entries.push(`${id} new ${head.issueUtc.slice(11, 16)}Z`);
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
