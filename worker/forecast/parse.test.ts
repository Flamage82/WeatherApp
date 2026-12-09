import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAmoc, parsePrecis, parseText } from "./parse";

const fixture = (name: string) => readFileSync(new URL(`../__fixtures__/forecast/${name}`, import.meta.url), "utf8");
const amoc = fixture("IDQ11295.amoc.xml");
const precisXml = fixture("IDQ11295.xml");
const townXml = fixture("IDQ11296.xml");
const districtXml = fixture("IDQ10606.xml");

describe("forecast XML parsing", () => {
  it("parses the amoc header", () => {
    expect(parseAmoc(amoc)).toEqual({ sentUtc: "2026-12-09T05:10:08Z", issueUtc: "2026-12-09T05:10:00Z" });
  });

  it("parses the header inside a full product too", () => {
    expect(parseAmoc(townXml)).toEqual({ sentUtc: "2026-12-08T23:36:38Z", issueUtc: "2026-12-08T23:36:38Z" });
  });

  it("throws when the header is missing", () => {
    expect(() => parseAmoc("<amoc></amoc>")).toThrow();
  });

  it("parses Laidley's précis", () => {
    const p = parsePrecis(precisXml);
    expect(Object.keys(p)).toHaveLength(113);
    const l = p["QLD_PT113"]!;
    expect(l.name).toBe("Laidley");
    expect(l.days.map((d) => d.date)).toEqual([
      "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16",
    ]);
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
    expect(t["QLD_PT001"]!.days[1]).not.toHaveProperty("fireDanger");
    const d = parseText(districtXml, "public-district");
    expect(Object.keys(d)).toHaveLength(15);
    expect(d["QLD_PW015"]!.name).toBe("Southeast Coast");
    expect(d["QLD_PW015"]!.days).toHaveLength(4);
    expect(d["QLD_PW015"]!.days[1]!.fireDanger).toBeUndefined();
  });

  it("decodes entities and tolerates CRLF", () => {
    // Review Focus 5
    const xml =
      '<product>\r\n<issue-time-utc>x</issue-time-utc>\r\n<area aac="QLD_PW099" description="Darling Downs &amp; Granite Belt" type="public-district" parent-aac="QLD_FA001">\r\n<forecast-period index="0" start-time-local="2026-12-09T00:00:00+10:00">\r\n<text type="forecast">It&apos;s hot &lt;35&gt;.\r\nReally &#39;hot&#x27;.</text>\r\n</forecast-period>\r\n</area>\r\n</product>';
    const d = parseText(xml, "public-district")["QLD_PW099"]!;
    expect(d.name).toBe("Darling Downs & Granite Belt");
    expect(d.days[0]!.text).toBe("It's hot <35>.\nReally 'hot'.");
  });
});
