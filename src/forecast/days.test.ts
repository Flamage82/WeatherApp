import { describe, expect, it } from "vitest";
import type { ForecastFile } from "../../shared/forecast";
import townsJson from "../../shared/forecastTowns.json";
import districtXml from "../../worker/__fixtures__/forecast/IDQ10606.xml?raw";
import precisXml from "../../worker/__fixtures__/forecast/IDQ11295.xml?raw";
import townXml from "../../worker/__fixtures__/forecast/IDQ11296.xml?raw";
import { emptyForecast } from "../../worker/forecast/merge";
import { parsePrecis, parseText } from "../../worker/forecast/parse";
import { chooseTowns, type ForecastTown, type TownChoice } from "./chooseTowns";
import {
  brisbaneDate,
  dayLabel,
  detailLines,
  forecastDays,
  issuedLabel,
  longDate,
  paragraphBlock,
  paragraphLabel,
  rainLabel,
  tempsLabel,
  type TileDay,
} from "./days";

const towns = townsJson as ForecastTown[];
const file: ForecastFile = {
  ...emptyForecast(),
  precis: parsePrecis(precisXml),
  townText: parseText(townXml, "location"),
  districtText: parseText(districtXml, "public-district"),
};
const calvertChoice = chooseTowns({ lat: -27.67217111736596, lon: 152.49661614726207 }, towns, file)!;
const kingaroyChoice = chooseTowns({ lat: -26.5407, lon: 151.8394 }, towns, file)!;

describe("brisbaneDate", () => {
  it("rolls over at 14:00 UTC (Brisbane midnight)", () => {
    expect(brisbaneDate(Date.UTC(2026, 11, 9, 13, 59))).toBe("2026-12-09");
    expect(brisbaneDate(Date.UTC(2026, 11, 9, 14, 0))).toBe("2026-12-10");
  });
});

describe("forecastDays", () => {
  const days = forecastDays(file, calvertChoice, "2026-12-09");

  it("gives Laidley's 8 days with Ipswich's paragraphs", () => {
    expect(days).toHaveLength(8);
    expect(days[0]).toMatchObject({ isToday: true, icon: 16, pop: 50 });
    expect(days[1]!.isToday).toBe(false);
    expect(days[0]!.paragraph!.text).toMatch(/^Partly cloudy/); // Ipswich town text, 9 Dec
    expect(days[7]!.paragraph).toBeNull(); // town text covers 7 days
  });

  it("drops past days after Brisbane midnight", () => {
    // Review Focus 1
    const next = forecastDays(file, calvertChoice, "2026-12-10");
    expect(next[0]).toMatchObject({ date: "2026-12-10", isToday: true });
    expect(next).toHaveLength(7);
  });

  it("district text covers only 4 days", () => {
    // Review Focus 2
    const k = forecastDays(file, kingaroyChoice, "2026-12-09");
    expect(k[3]!.paragraph).not.toBeNull();
    expect(k[4]!.paragraph).toBeNull();
  });

  it("a partial file gives no paragraphs", () => {
    const none: TownChoice = { ...calvertChoice, paragraph: null };
    expect(forecastDays({ ...file, townText: {}, districtText: {} }, none, "2026-12-09").every((d) => d.paragraph === null)).toBe(true);
    // A choice that names a source the file no longer has.
    expect(forecastDays({ ...file, townText: {} }, calvertChoice, "2026-12-09").every((d) => d.paragraph === null)).toBe(true);
  });

  it("a précis town missing from the file gives no days", () => {
    expect(forecastDays({ ...file, precis: {} }, calvertChoice, "2026-12-09")).toEqual([]);
  });
});

describe("labels", () => {
  const days = forecastDays(file, calvertChoice, "2026-12-09");

  it("day labels", () => {
    expect(dayLabel(days[0]!)).toBe("TODAY");
    expect(dayLabel(days[1]!)).toBe("THU");
    expect(longDate("2026-12-11")).toBe("Friday 11 Dec");
  });

  it("rain", () => {
    expect(rainLabel(days[0]!)).toBe("50%");
    expect(rainLabel(days[1]!)).toBe("");
    expect(rainLabel(days[2]!)).toBe("0–1 mm");
    expect(rainLabel(days[7]!)).toBe("0–10 mm");
    expect(rainLabel({ ...days[2]!, rainMm: [0, 0] })).toBe("0 mm");
  });

  it("temperatures", () => {
    expect(tempsLabel(days[0]!)).toEqual({ max: "—", min: "" });
    expect(tempsLabel(days[1]!)).toEqual({ max: "36°", min: "19°" });
    expect(tempsLabel({ ...days[1]!, max: null })).toEqual({ max: "—", min: "19°" });
  });

  it("paragraph source", () => {
    expect(paragraphLabel(calvertChoice)).toBe("Ipswich forecast · 27 km away");
    expect(paragraphLabel(kingaroyChoice)).toBe("Wide Bay and Burnett district");
    expect(paragraphLabel({ ...calvertChoice, paragraph: { kind: "town", aac: "QLD_PT001", name: "Brisbane", km: 0.4 } })).toBe(
      "Brisbane forecast",
    );
    expect(paragraphLabel({ ...calvertChoice, paragraph: null })).toBeNull();
  });

  it("detail card lines leave out missing parts", () => {
    expect(detailLines(days[2]!)).toEqual({ temps: "Max 33° · Min 21°", rain: "Rain 0–1 mm · 30% chance" });
    expect(detailLines(days[0]!)).toEqual({ temps: null, rain: "50% chance" });
    expect(detailLines(days[1]!)).toEqual({ temps: "Max 36° · Min 19°", rain: "20% chance" });
    expect(detailLines({ ...days[2]!, min: null, pop: null })).toEqual({ temps: "Max 33°", rain: "Rain 0–1 mm" });
    expect(detailLines({ ...days[2]!, max: null, rainMm: null, pop: null })).toEqual({ temps: "Min 21°", rain: null });
  });

  it("paragraph block keeps its heading whenever it shows anything", () => {
    const label = "Ipswich forecast · 27 km away";
    const at = (paragraph: TileDay["paragraph"]) => ({ ...days[1]!, paragraph });
    const full = { date: "2026-12-10", text: "Sunny.", fireDanger: "Moderate", uv: "Extreme" };
    expect(paragraphBlock(at(full), label)).toEqual({ heading: label, text: "Sunny.", fireDanger: "Moderate", uv: "Extreme" });
    // No paragraph that day, but fire danger: the heading still says whose forecast it is.
    expect(paragraphBlock(at({ date: "2026-12-10", text: null, fireDanger: "High" }), label)).toEqual({
      heading: label, text: null, fireDanger: "High", uv: null,
    });
    expect(paragraphBlock(at({ date: "2026-12-10", text: null }), label)).toBeNull();
    expect(paragraphBlock(at(null), label)).toBeNull();
    expect(paragraphBlock(at(full), null)).toBeNull();
  });

  it("issue time in Brisbane time", () => {
    expect(issuedLabel("2026-12-09T05:10:00Z")).toBe("issued 3:10 pm");
    expect(issuedLabel("2026-12-08T17:10:00Z")).toBe("issued 3:10 am");
    expect(issuedLabel("2026-12-09T02:05:00Z")).toBe("issued 12:05 pm");
    expect(issuedLabel("2026-12-09T14:30:00Z")).toBe("issued 12:30 am");
  });
});
