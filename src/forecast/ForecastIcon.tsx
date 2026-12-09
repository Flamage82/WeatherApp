import type { ReactNode } from "react";

// BOM précis icon codes (forecast_icon_code). The commonly published set, checked against the
// 2026-12-09 précis fixture, where the codes seen agree with it: 1 "Sunny.", 2 "Clear.",
// 3 "Partly cloudy." / "Mostly sunny." / "Mostly clear.", 11 "Shower or two." / "Showers.",
// 16 "Possible storm." and other storm wordings, 17 "Possible shower.". The rest (4 cloudy, 6 hazy,
// 8 light rain, 9 windy, 10 fog, 12 rain, 13 dusty, 14 frost, 15 snow, 18 heavy shower, 19 cyclone)
// were not in that issue and follow the published list. Codes 5 and 7 are unused; any unknown code
// gets a neutral cloud.

const SUN = "#fbbf24";
const CLOUD = "#e5e7eb";
const DARK_CLOUD = "#9ca3af";
const RAIN = "#60a5fa";

const sunRays = "M16 2v3M16 23v3M4 14h3M25 14h3M7.5 5.5l2 2M22.5 20.5l2 2M7.5 22.5l2-2M22.5 7.5l2-2";
/** A cloud across the upper part of the box, leaving room below for rain, bolt or flakes. */
const highCloud = "M7 16h18a5 5 0 0 0 0-10 7.5 7.5 0 0 0-14 1.5A4.5 4.5 0 0 0 7 16z";
/** A cloud sitting lower, for cloud-only icons. */
const lowCloud = "M7 21h18a5 5 0 0 0 0-10 7.5 7.5 0 0 0-14 1.5A4.5 4.5 0 0 0 7 21z";

const drops = (paths: string, width = 2) => (
  <g stroke={RAIN} strokeWidth={width} strokeLinecap="round">
    <path d={paths} />
  </g>
);

const flake = (cx: number, cy: number, r: number, colour: string) => (
  <g stroke={colour} strokeWidth="1.6" strokeLinecap="round">
    <path
      d={`M${cx} ${cy - r}v${2 * r}M${cx - r * 0.87} ${cy - r / 2}l${r * 1.74} ${r}M${cx - r * 0.87} ${cy + r / 2}l${r * 1.74} ${-r}`}
    />
  </g>
);

const ART: Record<string, ReactNode> = {
  sun: (
    <>
      <circle cx="16" cy="14" r="6" fill={SUN} />
      <g stroke={SUN} strokeWidth="2" strokeLinecap="round"><path d={sunRays} /></g>
    </>
  ),
  moon: <path d="M19 4a10 10 0 1 0 8 15 8 8 0 0 1-8-15z" fill="#fde68a" />,
  partly: (
    <>
      <circle cx="12" cy="10" r="5" fill={SUN} />
      <g stroke={SUN} strokeWidth="1.8" strokeLinecap="round"><path d="M12 1.5v2M3.5 10h2M5.8 3.8l1.4 1.4M18.2 3.8l-1.4 1.4" /></g>
      <path d="M10 24h15a5 5 0 0 0 0-10 7 7 0 0 0-13 2 4 4 0 0 0-2 8z" fill={CLOUD} />
    </>
  ),
  cloud: <path d={lowCloud} fill={CLOUD} />,
  haze: (
    <>
      <circle cx="16" cy="11" r="5.5" fill={SUN} opacity="0.85" />
      <g stroke={DARK_CLOUD} strokeWidth="2" strokeLinecap="round"><path d="M5 18h22M8 22h16M11 26h10" /></g>
    </>
  ),
  lightRain: (
    <>
      <path d={highCloud} fill="#cbd5e1" />
      {drops("M13 19l-1.5 4M20 19l-1.5 4")}
    </>
  ),
  wind: (
    <g fill="none" stroke={CLOUD} strokeWidth="2" strokeLinecap="round">
      <path d="M4 10h16a3.5 3.5 0 1 0-3.5-3.5" />
      <path d="M4 15h21a3.5 3.5 0 1 1-3.5 3.5" />
      <path d="M4 20h11" />
    </g>
  ),
  fog: (
    <>
      <path d="M7 14h18a5 5 0 0 0 0-10 7.5 7.5 0 0 0-14 1.5A4.5 4.5 0 0 0 7 14z" fill={DARK_CLOUD} />
      <g stroke={CLOUD} strokeWidth="2" strokeLinecap="round"><path d="M5 18h22M8 22h18M5 26h16" /></g>
    </>
  ),
  shower: (
    <>
      <path d={highCloud} fill="#cbd5e1" />
      {drops("M11 19l-1.5 4M17 19l-1.5 4M23 19l-1.5 4")}
    </>
  ),
  heavyRain: (
    <>
      <path d={highCloud} fill={DARK_CLOUD} />
      {drops("M10 18.5l-2 6M15 18.5l-2 6M20 18.5l-2 6M25 18.5l-2 6", 2.4)}
    </>
  ),
  dust: (
    <>
      <path d={highCloud} fill="#d6b98c" />
      <g fill="#d6b98c"><circle cx="10" cy="21" r="1.2" /><circle cx="15" cy="24" r="1.2" /><circle cx="20" cy="21" r="1.2" /><circle cx="25" cy="24" r="1.2" /></g>
    </>
  ),
  frost: (
    <>
      <path d={highCloud} fill="#cbd5e1" />
      {flake(16, 22.5, 4, "#bae6fd")}
    </>
  ),
  snow: flake(16, 14, 10, "#e0f2fe"),
  storm: (
    <>
      <path d="M7 17h18a5 5 0 0 0 0-10 7.5 7.5 0 0 0-14 1.5A4.5 4.5 0 0 0 7 17z" fill={DARK_CLOUD} />
      <path d="M17 15l-4 7h4l-2 5 6-8h-4l2-4z" fill={SUN} />
    </>
  ),
  cyclone: (
    <g fill="none" stroke="#f87171" strokeWidth="2.2" strokeLinecap="round">
      <path d="M16 14m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0" />
      <path d="M16 3a11 11 0 0 0-9 5" />
      <path d="M16 25a11 11 0 0 0 9-5" />
    </g>
  ),
};

const BY_CODE: Record<number, keyof typeof ART> = {
  1: "sun", 2: "moon", 3: "partly", 4: "cloud", 6: "haze", 8: "lightRain", 9: "wind", 10: "fog", 11: "shower",
  12: "heavyRain", 13: "dust", 14: "frost", 15: "snow", 16: "storm", 17: "lightRain", 18: "heavyRain", 19: "cyclone",
};

/** One BOM forecast icon, drawn in the app's style (about 26 × 22 px). */
export function ForecastIcon({ code, size = 26 }: { code: number | null; size?: number }) {
  const art = ART[(code !== null && BY_CODE[code]) || "cloud"];
  return (
    <svg width={size} height={(size * 22) / 26} viewBox="0 0 32 28" aria-hidden="true" style={{ display: "block" }}>
      {art}
    </svg>
  );
}
