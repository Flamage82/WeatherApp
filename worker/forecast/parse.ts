import type { ForecastArea, PrecisDay, TextDay } from "../../shared/forecast";

// BOM's AMOC product XML is machine-written and regular, so a few regexes stand in for a parser
// (Workers have no DOMParser). Line endings may be CRLF; text is normalised to "\n".

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const clean = (s: string) => decodeXml(s.replace(/\r\n?/g, "\n")).trim();

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`));
  return m ? clean(m[1]!) : null;
}

function attr(attrs: string, name: string): string | null {
  const m = attrs.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeXml(m[1]!) : null;
}

/** Issue and sent time, from an `.amoc.xml` header or a full product. */
export function parseAmoc(xml: string): { sentUtc: string; issueUtc: string } {
  const sentUtc = tag(xml, "sent-time");
  const issueUtc = tag(xml, "issue-time-utc");
  if (!sentUtc || !issueUtc) throw new Error("amoc header: missing sent-time or issue-time-utc");
  return { sentUtc, issueUtc };
}

type RawArea = { aac: string; name: string; periods: { date: string; values: Map<string, string> }[] };

/**
 * Areas of one type, with each period's `<element type>` and `<text type>` values.
 * Self-closing `<area .../>` headers (regions, districts in a town file) are skipped: the opening-tag
 * pattern requires a `>` that is not preceded by `/`.
 */
function areas(xml: string, areaType: string): RawArea[] {
  const out: RawArea[] = [];
  const areaRe = /<area(\s[^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = areaRe.exec(xml))) {
    if (m[2] === "/") continue;
    const attrs = m[1]!;
    const end = xml.indexOf("</area>", areaRe.lastIndex);
    if (end < 0) break;
    const body = xml.slice(areaRe.lastIndex, end);
    areaRe.lastIndex = end;
    if (attr(attrs, "type") !== areaType) continue;
    const periods: RawArea["periods"] = [];
    for (const p of body.matchAll(/<forecast-period(\s[^>]*?)>([\s\S]*?)<\/forecast-period>/g)) {
      const start = attr(p[1]!, "start-time-local");
      if (!start) continue;
      const values = new Map<string, string>();
      for (const v of p[2]!.matchAll(/<(element|text)\s[^>]*?type="([^"]*)"[^>]*>([^<]*)<\/\1>/g)) {
        values.set(v[2]!, clean(v[3]!));
      }
      periods.push({ date: start.slice(0, 10), values });
    }
    out.push({ aac: attr(attrs, "aac") ?? "", name: attr(attrs, "description") ?? "", periods });
  }
  return out;
}

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

function range(s: string | undefined): [number, number] | null {
  const m = s?.match(/(-?[\d.]+)\s*to\s*(-?[\d.]+)/);
  return m ? [+m[1]!, +m[2]!] : null;
}

/** The précis: per town (`type="location"`), per day: icon, min/max, rain range, chance of rain, short text. */
export function parsePrecis(xml: string): Record<string, ForecastArea<PrecisDay>> {
  const out: Record<string, ForecastArea<PrecisDay>> = {};
  for (const a of areas(xml, "location")) {
    out[a.aac] = {
      name: a.name,
      days: a.periods.map(({ date, values: v }) => ({
        date,
        icon: num(v.get("forecast_icon_code")),
        min: num(v.get("air_temperature_minimum")),
        max: num(v.get("air_temperature_maximum")),
        rainMm: range(v.get("precipitation_range")),
        pop: num(v.get("probability_of_precipitation")),
        text: v.get("precis") || null,
      })),
    };
  }
  return out;
}

/** Town text (`location`) or district text (`public-district`): a paragraph per day, plus fire danger and UV when given. */
export function parseText(xml: string, areaType: "location" | "public-district"): Record<string, ForecastArea<TextDay>> {
  const out: Record<string, ForecastArea<TextDay>> = {};
  for (const a of areas(xml, areaType)) {
    out[a.aac] = {
      name: a.name,
      days: a.periods.map(({ date, values: v }) => {
        const d: TextDay = { date, text: v.get("forecast") || null };
        const fire = v.get("fire_danger");
        const uv = v.get("uv_alert");
        if (fire) d.fireDanger = fire;
        if (uv) d.uv = uv;
        return d;
      }),
    };
  }
  return out;
}
