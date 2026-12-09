export const TILE_H = 66;
export const TILE_GAP = 4;

/**
 * How many of `total` tiles fit in `availablePx`. When they don't all fit, the last slot goes to the
 * "+N days" button, so one fewer tile is shown; with room for one tile or less, only the button shows.
 */
export function fitTiles(availablePx: number, total: number): { shown: number; hidden: number } {
  const fit = Math.floor((availablePx + TILE_GAP) / (TILE_H + TILE_GAP));
  if (fit >= total) return { shown: total, hidden: 0 };
  const shown = Math.max(fit - 1, 0);
  return { shown, hidden: total - shown };
}
