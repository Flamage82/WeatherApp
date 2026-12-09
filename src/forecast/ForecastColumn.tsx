import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TownChoice } from "./chooseTowns";
import { dayLabel, longDate, paragraphLabel, rainLabel, tempsLabel, type TileDay } from "./days";
import { fitTiles, TILE_GAP, TILE_H } from "./fit";
import { ForecastCard } from "./ForecastCard";
import { ForecastIcon } from "./ForecastIcon";

const TILE_W = 60;
const TEXT = "#e6edf3";
const SELECTED = "#7cc4ff";
/** Space between the column's right edge and the detail card. */
const CARD_GAP = 8;
/**
 * Darker than the round map buttons (0.65), with a blur: tiles carry small text, and on the light map
 * place names otherwise show through them.
 */
const TILE_BG = { background: "rgba(5,8,12,0.74)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" } as const;

type Props = {
  days: TileDay[];
  choice: TownChoice;
  issueUtc: string;
  /** Height of the bottom strip (tape, controls, status); the column stops just above it. */
  bottomPx: number;
};

/** A short fade-and-slide in from the left when the overflow column opens. */
const slideIn = (el: HTMLElement | null) => {
  el?.animate?.([{ opacity: 0, transform: "translateX(-8px)" }, { opacity: 1, transform: "none" }], { duration: 160, easing: "ease-out" });
};

type TileProps = { day: TileDay; selected: boolean; onSelect(): void; tileRef(el: HTMLButtonElement | null): void };

function Tile({ day, selected, onSelect, tileRef }: TileProps) {
  const t = tempsLabel(day);
  const rain = rainLabel(day);
  return (
    <button
      ref={tileRef}
      type="button"
      data-testid="forecast-tile"
      aria-label={`${day.isToday ? "Today" : longDate(day.date)}: ${day.text ?? "forecast"}`}
      aria-pressed={selected}
      onClick={onSelect}
      // Don't take focus on click, so Space keeps meaning play/pause (useKeyboard).
      onMouseDown={(e) => e.preventDefault()}
      style={{
        width: TILE_W, height: TILE_H, flexShrink: 0, boxSizing: "border-box", padding: "4px 0 5px", borderRadius: 10,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between",
        ...TILE_BG, color: TEXT, cursor: "pointer", pointerEvents: "auto",
        border: `1px solid ${selected ? SELECTED : day.isToday ? "rgba(255,255,255,0.5)" : "var(--control-border)"}`,
        boxShadow: selected ? "0 0 0 2px rgba(124,196,255,0.35)" : "var(--control-shadow)",
        font: "10px/1.15 system-ui, sans-serif",
      }}
    >
      <span style={{ fontWeight: 600, letterSpacing: "0.04em", opacity: 0.85 }}>{dayLabel(day)}</span>
      <ForecastIcon code={day.icon} />
      <span style={{ fontSize: 12, fontWeight: 700 }}>
        {t.max}
        {t.min && <span style={{ fontWeight: 400, opacity: 0.6 }}> {t.min}</span>}
      </span>
      <span style={{ fontSize: 9.5, color: "#7cc4ff", minHeight: 11 }}>{rain}</span>
    </button>
  );
}

/**
 * The forecast down the left edge (spec §6.1–6.2, 6.5): as many day tiles as fit between the search button
 * and the bottom strip; the rest behind a "+N days" button that opens them as a second column. Tapping a
 * tile opens its detail card beside the column.
 */
export function ForecastColumn({ days, choice, issueUtc, bottomPx }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const tileEls = useRef(new Map<string, HTMLButtonElement>());
  const [heightPx, setHeightPx] = useState(0);
  const [open, setOpen] = useState(false);
  /** The date of the tile whose card is open. */
  const [selected, setSelected] = useState<string | null>(null);
  const [cardTop, setCardTop] = useState(0);
  /** Bumped when the overflow column scrolls, so the card follows its tile. */
  const [scrollTick, setScrollTick] = useState(0);

  useLayoutEffect(() => {
    const el = rootRef.current!;
    const measure = () => setHeightPx(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { shown, hidden } = fitTiles(heightPx, days.length);
  // An open overflow stays open across a re-fit while there is still something hidden.
  useEffect(() => {
    if (hidden === 0) setOpen(false);
  }, [hidden]);
  const overflowOpen = open && hidden > 0;

  // The card shows only while its tile does (a re-fit, folding the overflow or midnight can take it away).
  const selIndex = selected === null ? -1 : days.findIndex((d) => d.date === selected);
  const selDay = selIndex >= 0 && (selIndex < shown || overflowOpen) ? days[selIndex] : undefined;
  const cardLeft = (overflowOpen ? 2 * TILE_W + TILE_GAP : TILE_W) + CARD_GAP;

  // Level with its tile, moved up as far as needed to fit above the bottom strip.
  useLayoutEffect(() => {
    const root = rootRef.current, card = cardRef.current, tile = selDay && tileEls.current.get(selDay.date);
    if (!root || !card || !tile) return;
    const tileTop = tile.getBoundingClientRect().top - root.getBoundingClientRect().top;
    setCardTop(Math.max(0, Math.min(tileTop, heightPx - card.offsetHeight)));
  }, [selDay, heightPx, overflowOpen, shown, scrollTick]);

  const closeAll = () => {
    setOpen(false);
    setSelected(null);
  };
  // A tap anywhere else (the map, other controls) or Escape closes the card and folds the overflow.
  const anythingOpen = overflowOpen || selDay !== undefined;
  useEffect(() => {
    if (!anythingOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeAll();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [anythingOpen]);

  const tile = (d: TileDay) => (
    <Tile
      key={d.date}
      day={d}
      selected={d.date === selDay?.date}
      onSelect={() => setSelected((s) => (s === d.date ? null : d.date))}
      tileRef={(el) => {
        if (el) tileEls.current.set(d.date, el);
        else tileEls.current.delete(d.date);
      }}
    />
  );
  const column = { display: "flex", flexDirection: "column", gap: TILE_GAP } as const;
  return (
    <div
      ref={rootRef}
      data-testid="forecast-column"
      style={{
        position: "absolute", left: 12, top: "calc(58px + env(safe-area-inset-top))", bottom: bottomPx + 8, width: TILE_W,
        // Only the tiles, buttons and card take pointer events; the empty part of the column is still map.
        pointerEvents: "none",
      }}
    >
      <div style={column}>
        {days.slice(0, shown).map(tile)}
        {hidden > 0 && (
          <button
            type="button"
            data-testid="forecast-more"
            aria-expanded={overflowOpen}
            onClick={() => setOpen((o) => !o)}
            onMouseDown={(e) => e.preventDefault()}
            style={{
              width: TILE_W, height: 26, flexShrink: 0, boxSizing: "border-box", borderRadius: 8, padding: 0, cursor: "pointer",
              pointerEvents: "auto", ...TILE_BG, color: TEXT, font: "600 10px system-ui, sans-serif",
              border: `1px ${overflowOpen ? "solid" : "dashed"} var(--control-border)`, boxShadow: "var(--control-shadow)",
            }}
          >
            {overflowOpen ? "◂ less" : `+${hidden} ${hidden === 1 ? "day" : "days"} ▸`}
          </button>
        )}
      </div>
      {overflowOpen && (
        <div
          ref={slideIn}
          data-testid="forecast-overflow"
          onScroll={() => setScrollTick((n) => n + 1)}
          style={{
            ...column, position: "absolute", left: TILE_W + TILE_GAP, top: 0, maxHeight: "100%", overflowY: "auto",
            pointerEvents: "auto", scrollbarWidth: "none",
          }}
        >
          {days.slice(shown).map(tile)}
        </div>
      )}
      {selDay && (
        <ForecastCard
          ref={cardRef}
          day={selDay}
          town={choice.precis.name}
          paragraphLabel={paragraphLabel(choice)}
          issueUtc={issueUtc}
          left={cardLeft}
          top={cardTop}
          maxHeight={heightPx}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
