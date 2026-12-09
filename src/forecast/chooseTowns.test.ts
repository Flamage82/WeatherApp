import { describe, expect, it } from "vitest";
import type { ForecastFile } from "../../shared/forecast";
import townsJson from "../../shared/forecastTowns.json";
import districtXml from "../../worker/__fixtures__/forecast/IDQ10606.xml?raw";
import precisXml from "../../worker/__fixtures__/forecast/IDQ11295.xml?raw";
import townXml from "../../worker/__fixtures__/forecast/IDQ11296.xml?raw";
import { emptyForecast } from "../../worker/forecast/merge";
import { parsePrecis, parseText } from "../../worker/forecast/parse";
import { chooseTowns, type ForecastTown } from "./chooseTowns";

const towns = townsJson as ForecastTown[];
const file: ForecastFile = {
  ...emptyForecast(),
  precis: parsePrecis(precisXml),
  townText: parseText(townXml, "location"),
  districtText: parseText(districtXml, "public-district"),
};
const CALVERT = { lat: -27.67217111736596, lon: 152.49661614726207 };

describe("chooseTowns", () => {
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

  it("skips table towns that the file has no précis for", () => {
    const { QLD_PT113: _, ...rest } = file.precis;
    expect(chooseTowns(CALVERT, towns, { ...file, precis: rest })!.precis.aac).not.toBe("QLD_PT113");
  });

  it("partial file: no town or district text → paragraph null", () => {
    // Review Focus 2
    expect(chooseTowns(CALVERT, towns, { ...file, townText: {}, districtText: {} })!.paragraph).toBeNull();
  });

  it("empty précis → null", () => {
    // Review Focus 3
    expect(chooseTowns(CALVERT, towns, { ...file, precis: {} })).toBeNull();
  });
});
