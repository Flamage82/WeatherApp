import type { ForecastFile, PrecisDay, TextDay } from "../../shared/forecast";
import type { TownChoice } from "./chooseTowns";

// Everything is in Brisbane time (UTC+10, no daylight saving). Dates are shifted by +10 h and then read
// in UTC, so the output doesn't depend on the device's time zone.
const BRISBANE_MS = 10 * 3_600_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type TileDay = PrecisDay & { isToday: boolean; paragraph: TextDay | null };

/** The Brisbane local date of `ms`, as YYYY-MM-DD. */
export function brisbaneDate(ms: number): string {
  return new Date(ms + BRISBANE_MS).toISOString().slice(0, 10);
}

/** The chosen town's days from `today` on, each with the paragraph source's text for that date. */
export function forecastDays(file: ForecastFile, choice: TownChoice, today: string): TileDay[] {
  const p = choice.paragraph;
  const source = p ? (p.kind === "town" ? file.townText : file.districtText)[p.aac] : undefined;
  return (file.precis[choice.precis.aac]?.days ?? [])
    .filter((d) => d.date >= today)
    .map((d) => ({ ...d, isToday: d.date === today, paragraph: source?.days.find((t) => t.date === d.date) ?? null }));
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** "TODAY", or the weekday as "THU". */
export function dayLabel(d: TileDay): string {
  return d.isToday ? "TODAY" : WEEKDAYS[weekday(d.date)]!.slice(0, 3).toUpperCase();
}

/** "Friday 11 Dec". */
export function longDate(date: string): string {
  return `${WEEKDAYS[weekday(date)]} ${+date.slice(8, 10)} ${MONTHS[+date.slice(5, 7) - 1]}`;
}

/** "36°" and "19°"; max "—" and min "" when missing. */
export function tempsLabel(d: PrecisDay): { max: string; min: string } {
  return { max: d.max === null ? "—" : `${d.max}°`, min: d.min === null ? "" : `${d.min}°` };
}

const rainRange = ([a, b]: [number, number]) => (a === b ? `${a} mm` : `${a}–${b} mm`);

/** "0–1 mm", "0 mm" for none; on today's tile with no amount, the chance ("50%"); otherwise "". */
export function rainLabel(d: TileDay): string {
  if (d.rainMm) return rainRange(d.rainMm);
  return d.isToday && d.pop !== null ? `${d.pop}%` : "";
}

/** The detail card's "Max 33° · Min 21°" and "Rain 0–1 mm · 30% chance", each part left out when missing. */
export function detailLines(d: PrecisDay): { temps: string | null; rain: string | null } {
  const join = (parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || null;
  return {
    temps: join([d.max === null ? null : `Max ${d.max}°`, d.min === null ? null : `Min ${d.min}°`]),
    rain: join([d.rainMm ? `Rain ${rainRange(d.rainMm)}` : null, d.pop === null ? null : `${d.pop}% chance`]),
  };
}

/** The detail card's paragraph heading: "Ipswich forecast · 27 km away" or "Wide Bay and Burnett district". */
export function paragraphLabel(choice: TownChoice): string | null {
  const p = choice.paragraph;
  if (!p) return null;
  if (p.kind === "district") return `${p.name} district`;
  const km = Math.round(p.km);
  return km >= 1 ? `${p.name} forecast · ${km} km away` : `${p.name} forecast`;
}

export type ParagraphBlock = { heading: string; text: string | null; fireDanger: string | null; uv: string | null };

/**
 * The detail card's block from the paragraph source: its heading with the paragraph, fire danger and UV for
 * the day. The heading comes with any of them, so fire danger and UV always say which town they're for.
 * Null when there's no source or it has nothing for the day.
 */
export function paragraphBlock(d: TileDay, heading: string | null): ParagraphBlock | null {
  const p = d.paragraph;
  if (!heading || !p || !(p.text || p.fireDanger || p.uv)) return null;
  return { heading, text: p.text || null, fireDanger: p.fireDanger || null, uv: p.uv || null };
}

/** "issued 3:10 pm" in Brisbane time. */
export function issuedLabel(issueUtc: string): string {
  const t = new Date(Date.parse(issueUtc) + BRISBANE_MS);
  const h = t.getUTCHours();
  return `issued ${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
