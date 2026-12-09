import type { ForecastFile } from "../../shared/forecast";
import type { LatLon } from "../../shared/types";
import { distanceKm } from "../location/location";

/** One row of shared/forecastTowns.json (built by scripts/build-forecast-towns.mjs). */
export type ForecastTown = { aac: string; name: string; lat: number; lon: number; district: string };

/** A town-text paragraph is used only within this distance of the location; past it, the district's. */
export const TEXT_TOWN_MAX_KM = 60;

export type TownChoice = {
  precis: { aac: string; name: string; km: number };
  paragraph: { kind: "town"; aac: string; name: string; km: number } | { kind: "district"; aac: string; name: string } | null;
};

function nearest(p: LatLon, towns: ForecastTown[], has: (aac: string) => boolean): { town: ForecastTown; km: number } | null {
  let best: { town: ForecastTown; km: number } | null = null;
  for (const town of towns) {
    if (!has(town.aac)) continue;
    const km = distanceKm(p, town);
    if (!best || km < best.km) best = { town, km };
  }
  return best;
}

/**
 * Which forecasts to show for location `p`: the nearest précis town for the tiles, and for the detail
 * paragraph the nearest town-text town within 60 km of `p`, else the précis town's district.
 * Null when the file has no précis town in the table at all.
 */
export function chooseTowns(p: LatLon, towns: ForecastTown[], file: ForecastFile): TownChoice | null {
  const precis = nearest(p, towns, (aac) => aac in file.precis);
  if (!precis) return null;
  const text = nearest(p, towns, (aac) => aac in file.townText);
  const district = file.districtText[precis.town.district];
  const paragraph: TownChoice["paragraph"] =
    text && text.km <= TEXT_TOWN_MAX_KM
      ? { kind: "town", aac: text.town.aac, name: text.town.name, km: text.km }
      : district
        ? { kind: "district", aac: precis.town.district, name: district.name }
        : null;
  return { precis: { aac: precis.town.aac, name: precis.town.name, km: precis.km }, paragraph };
}
