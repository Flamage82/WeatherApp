import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORECAST_KEY, FORECAST_SOURCES, type ForecastFile, type ForecastSourceId } from "../../shared/forecast";
import districtXml from "../__fixtures__/forecast/IDQ10606.xml?raw";
import amoc from "../__fixtures__/forecast/IDQ11295.amoc.xml?raw";
import precisXml from "../__fixtures__/forecast/IDQ11295.xml?raw";
import townXml from "../__fixtures__/forecast/IDQ11296.xml?raw";
import type { FtpSource } from "../ftpProtocol";
import { runForecast, type ForecastBucket } from "./job";
import { parseAmoc } from "./parse";

const enc = new TextEncoder();
const full: Record<ForecastSourceId, string> = { IDQ11295: precisXml, IDQ11296: townXml, IDQ10606: districtXml };

/** IDQ11295's real header, rewritten with another product's id and times. */
function headerFor(id: ForecastSourceId): string {
  const { sentUtc, issueUtc } = parseAmoc(full[id]);
  return amoc
    .replace("IDQ11295", id)
    .replace("<issue-time-utc>2026-12-09T05:10:00Z", `<issue-time-utc>${issueUtc}`)
    .replace("<sent-time>2026-12-09T05:10:08Z", `<sent-time>${sentUtc}`);
}

let amocOverride: Partial<Record<ForecastSourceId, string>>;
/** BOM amends IDQ11295: the header and the full file both get a new sent time (same issue time). */
function amendPrecis(sent: string) {
  amocOverride.IDQ11295 = amoc.replace("05:10:08Z", sent);
  full.IDQ11295 = precisXml.replace("<sent-time>2026-12-09T05:10:08Z", `<sent-time>2026-12-09T${sent}`);
}
let failPath: string | null;
let store: Map<string, string>;
const retrieve = vi.fn(async (path: string) => {
  if (path === failPath) throw new Error("boom");
  const m = /\/anon\/gen\/fwo\/(IDQ\d+)(\.amoc)?\.xml$/.exec(path);
  const id = m?.[1] as ForecastSourceId | undefined;
  if (!id || !(id in full)) throw new Error(`no such file ${path}`);
  return enc.encode(m![2] ? (amocOverride[id] ?? headerFor(id)) : full[id]);
});
const ftp: FtpSource = { list: vi.fn(), retrieve, close: vi.fn(async () => {}) };
const put = vi.fn(async (key: string, value: string, _opts?: unknown) => {
  store.set(key, value);
  return null;
});
const get = vi.fn(async (key: string) => {
  const v = store.get(key);
  return v === undefined ? null : { json: async () => JSON.parse(v) };
});
const bucket = { get, put } as unknown as ForecastBucket;
const stored = () => JSON.parse(store.get(FORECAST_KEY)!) as ForecastFile;

beforeEach(() => {
  amocOverride = {};
  Object.assign(full, { IDQ11295: precisXml, IDQ11296: townXml, IDQ10606: districtXml });
  failPath = null;
  store = new Map();
  retrieve.mockClear();
  put.mockClear();
});

describe("runForecast", () => {
  it("first run downloads all three and writes one file", async () => {
    const r = await runForecast({ ftp, bucket });
    expect(r).toBe("forecast IDQ11295 new 05:10Z, IDQ11296 new 23:36Z, IDQ10606 new 23:36Z");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![2]).toEqual({ httpMetadata: { contentType: "application/json; charset=utf-8" } });
    const f = stored();
    expect(Object.keys(f.precis)).toHaveLength(113);
    expect(Object.keys(f.townText)).toHaveLength(23);
    expect(Object.keys(f.districtText)).toHaveLength(15);
    expect(f.sources.IDQ11295).toEqual({ sentUtc: "2026-12-09T05:10:08Z", issueUtc: "2026-12-09T05:10:00Z", lastError: null });
  });

  it("unchanged headers: only the amoc files are fetched, nothing is written", async () => {
    await runForecast({ ftp, bucket });
    retrieve.mockClear();
    put.mockClear();
    expect(await runForecast({ ftp, bucket })).toBe("forecast idle");
    expect(retrieve.mock.calls.map((c) => c[0])).toEqual(FORECAST_SOURCES.map((id) => `/anon/gen/fwo/${id}.amoc.xml`));
    expect(put).not.toHaveBeenCalled();
  });

  it("an amended forecast (same issue time, new sent time) is downloaded", async () => {
    // Review Focus 4
    await runForecast({ ftp, bucket });
    amendPrecis("06:02:41Z");
    retrieve.mockClear();
    expect(await runForecast({ ftp, bucket })).toBe("forecast IDQ11295 new 05:10Z");
    expect(retrieve).toHaveBeenCalledWith("/anon/gen/fwo/IDQ11295.xml");
    expect(retrieve).not.toHaveBeenCalledWith("/anon/gen/fwo/IDQ11296.xml");
    expect(stored().sources.IDQ11295.sentUtc).toBe("2026-12-09T06:02:41Z");
  });

  it("a failing source keeps its old data and records the error", async () => {
    await runForecast({ ftp, bucket });
    amocOverride.IDQ11296 = amoc.replace("05:10:08Z", "07:00:00Z");
    failPath = "/anon/gen/fwo/IDQ11296.xml";
    expect(await runForecast({ ftp, bucket })).toBe("forecast IDQ11296 error: boom");
    const f = stored();
    expect(Object.keys(f.townText)).toHaveLength(23);
    expect(f.sources.IDQ11296).toEqual({ sentUtc: "2026-12-08T23:36:38Z", issueUtc: "2026-12-08T23:36:38Z", lastError: "boom" });
  });

  it("a repeated failure is logged again but not rewritten", async () => {
    await runForecast({ ftp, bucket });
    failPath = "/anon/gen/fwo/IDQ10606.amoc.xml";
    await runForecast({ ftp, bucket });
    put.mockClear();
    expect(await runForecast({ ftp, bucket })).toBe("forecast IDQ10606 error: boom");
    expect(put).not.toHaveBeenCalled();
  });

  it("a recovered source clears its error", async () => {
    await runForecast({ ftp, bucket });
    failPath = "/anon/gen/fwo/IDQ10606.amoc.xml";
    await runForecast({ ftp, bucket });
    failPath = null;
    put.mockClear();
    expect(await runForecast({ ftp, bucket })).toBe("forecast idle");
    expect(put).toHaveBeenCalledTimes(1);
    expect(stored().sources.IDQ10606.lastError).toBeNull();
  });

  it("carries today's max forward from the stored file", async () => {
    await runForecast({ ftp, bucket });
    const f = stored();
    f.precis.QLD_PT113!.days[0]!.max = 34;
    store.set(FORECAST_KEY, JSON.stringify(f));
    amendPrecis("06:02:41Z");
    await runForecast({ ftp, bucket });
    expect(stored().precis.QLD_PT113!.days[0]).toMatchObject({ max: 34, carried: true });
  });

  it("a header that runs ahead of its file: the file's own times are stored, so the next run fetches again", async () => {
    // Review #1: BOM shows the new .amoc.xml before the new .xml has replaced the old one.
    await runForecast({ ftp, bucket });
    amocOverride.IDQ11295 = amoc.replace("05:10:08Z", "17:10:05Z");
    await runForecast({ ftp, bucket });
    expect(stored().sources.IDQ11295.sentUtc).toBe("2026-12-09T05:10:08Z");
    retrieve.mockClear();
    await runForecast({ ftp, bucket });
    expect(retrieve).toHaveBeenCalledWith("/anon/gen/fwo/IDQ11295.xml");
  });

  it("a cut-off download is an error and keeps the old data", async () => {
    await runForecast({ ftp, bucket });
    amocOverride.IDQ11295 = amoc.replace("05:10:08Z", "06:02:41Z");
    full.IDQ11295 = precisXml.slice(0, Math.floor(precisXml.length / 2));
    try {
      expect(await runForecast({ ftp, bucket })).toMatch(/^forecast IDQ11295 error: /);
    } finally {
      full.IDQ11295 = precisXml;
    }
    const f = stored();
    expect(Object.keys(f.precis)).toHaveLength(113);
    expect(f.sources.IDQ11295.sentUtc).toBe("2026-12-09T05:10:08Z");
    expect(f.sources.IDQ11295.lastError).not.toBeNull();
  });

  it("a complete file with no areas is an error and keeps the old data", async () => {
    await runForecast({ ftp, bucket });
    amocOverride.IDQ10606 = amoc.replace("05:10:08Z", "06:02:41Z");
    full.IDQ10606 = '<product><amoc><issue-time-utc>2026-12-09T06:00:00Z</issue-time-utc><sent-time>2026-12-09T06:02:41Z</sent-time></amoc><forecast></forecast></product>\n';
    try {
      expect(await runForecast({ ftp, bucket })).toMatch(/^forecast IDQ10606 error: /);
    } finally {
      full.IDQ10606 = districtXml;
    }
    expect(Object.keys(stored().districtText)).toHaveLength(15);
  });

  it("an R2 read failure stops the run instead of starting from nothing", async () => {
    // Review #2: treating it as "no file" would re-download everything and drop today's carried max/min.
    await runForecast({ ftp, bucket });
    get.mockRejectedValueOnce(new Error("r2 down"));
    put.mockClear();
    await expect(runForecast({ ftp, bucket })).rejects.toThrow("r2 down");
    expect(put).not.toHaveBeenCalled();
  });

  it("an unreadable stored file counts as none", async () => {
    store.set(FORECAST_KEY, "{not json");
    expect(await runForecast({ ftp, bucket })).toMatch(/^forecast IDQ11295 new/);
    expect(Object.keys(stored().precis)).toHaveLength(113);
  });
});
