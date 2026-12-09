import { describe, expect, it } from "vitest";
import { FORECAST_SOURCES, type PrecisDay } from "../../shared/forecast";
import { carryForward, emptyForecast } from "./merge";

const day = (date: string, min: number | null, max: number | null): PrecisDay => ({
  date,
  icon: 3,
  min,
  max,
  rainMm: null,
  pop: 10,
  text: "x",
});

describe("carryForward", () => {
  it("carries today's max and min from the previous issue", () => {
    const prev = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", 20, 34)] } };
    const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null), day("2026-12-10", 19, 36)] } };
    const r = carryForward(prev, next);
    expect(r.QLD_PT113!.days[0]).toMatchObject({ min: 20, max: 34, carried: true });
    expect(r.QLD_PT113!.days[1]!.carried).toBeUndefined();
    expect(next.QLD_PT113.days[0]!.max).toBeNull(); // not mutated
  });

  it("carries only the missing value", () => {
    const prev = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", 20, 34)] } };
    const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", 18, null)] } };
    expect(carryForward(prev, next).QLD_PT113!.days[0]).toMatchObject({ min: 18, max: 34, carried: true });
  });

  it("only carries from the same date", () => {
    const prev = { QLD_PT113: { name: "Laidley", days: [day("2026-12-08", 18, 33)] } };
    const next = { QLD_PT113: { name: "Laidley", days: [day("2026-12-09", null, null)] } };
    const r = carryForward(prev, next).QLD_PT113!.days[0]!;
    expect(r).toMatchObject({ min: null, max: null });
    expect(r.carried).toBeUndefined();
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
});

describe("emptyForecast", () => {
  it("has every source blank and every part empty", () => {
    const f = emptyForecast();
    for (const id of FORECAST_SOURCES) expect(f.sources[id]).toEqual({ sentUtc: "", issueUtc: "", lastError: null });
    expect(f).toMatchObject({ precis: {}, townText: {}, districtText: {} });
  });
});
