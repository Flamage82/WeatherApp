import { FORECAST_SOURCES, type ForecastFile, type SourceState } from "../../shared/forecast";

export function emptyForecast(): ForecastFile {
  const blank = (): SourceState => ({ sentUtc: "", issueUtc: "", lastError: null });
  return {
    sources: Object.fromEntries(FORECAST_SOURCES.map((id) => [id, blank()])) as ForecastFile["sources"],
    precis: {},
    townText: {},
    districtText: {},
  };
}

/**
 * BOM's afternoon précis drops today's min/max. Where a day in `next` has no min (or max) but the stored
 * file had one for the same town and the same date, keep it and mark the day `carried`. Because the stored
 * file already holds carried values, this chains across issues. Never mutates its inputs.
 */
export function carryForward(prev: ForecastFile["precis"] | null, next: ForecastFile["precis"]): ForecastFile["precis"] {
  const out: ForecastFile["precis"] = {};
  for (const [aac, area] of Object.entries(next)) {
    const before = prev?.[aac]?.days;
    out[aac] = {
      ...area,
      days: area.days.map((d) => {
        if (d.min !== null && d.max !== null) return d;
        const old = before?.find((o) => o.date === d.date);
        const min = d.min ?? old?.min ?? null;
        const max = d.max ?? old?.max ?? null;
        return min === d.min && max === d.max ? d : { ...d, min, max, carried: true };
      }),
    };
  }
  return out;
}
