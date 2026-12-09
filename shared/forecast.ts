/** BOM forecast products the Worker mirrors (all Queensland): précis, town text, district text. */
export const FORECAST_SOURCES = ["IDQ11295", "IDQ11296", "IDQ10606"] as const;
export type ForecastSourceId = (typeof FORECAST_SOURCES)[number];

/** R2 key of the combined forecast file, served at /api/forecast. */
export const FORECAST_KEY = "forecast/qld.json";

/** One précis period. `date` is the Brisbane local date (YYYY-MM-DD). */
export type PrecisDay = {
  date: string;
  icon: number | null;
  min: number | null;
  max: number | null;
  rainMm: [number, number] | null;
  pop: number | null;
  text: string | null;
  /** min/max came from an earlier issue (debugging only). */
  carried?: true;
};

/** One town- or district-text period. */
export type TextDay = { date: string; text: string | null; fireDanger?: string; uv?: string };

export type ForecastArea<D> = { name: string; days: D[] };

export type SourceState = { sentUtc: string; issueUtc: string; lastError: string | null };

export type ForecastFile = {
  sources: Record<ForecastSourceId, SourceState>;
  /** Keyed by AAC, e.g. QLD_PT113. */
  precis: Record<string, ForecastArea<PrecisDay>>;
  townText: Record<string, ForecastArea<TextDay>>;
  districtText: Record<string, ForecastArea<TextDay>>;
};
