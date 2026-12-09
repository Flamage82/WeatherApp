import { forwardRef } from "react";
import { detailLines, issuedLabel, longDate, paragraphBlock, type TileDay } from "./days";

type Props = {
  day: TileDay;
  /** The précis town's name. */
  town: string;
  /** Heading for the paragraph block ("Ipswich forecast · 27 km away"), or null when there's no source. */
  paragraphLabel: string | null;
  issueUtc: string;
  /** Position inside the column, already clamped to fit. */
  left: number;
  top: number;
  maxHeight: number;
  onClose(): void;
};

const LEVER_CLEARANCE = 60;

const small ={ fontSize: 10, opacity: 0.55, textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 8 } as const;

/** More about one forecast day (spec §6.5): BOM's summary, temperatures, rain, and the paragraph for that date. */
export const ForecastCard = forwardRef<HTMLDivElement, Props>(function ForecastCard(
  { day, town, paragraphLabel, issueUtc, left, top, maxHeight, onClose },
  ref,
) {
  const { temps, rain } = detailLines(day);
  const block = paragraphBlock(day, paragraphLabel);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${longDate(day.date)} forecast`}
      data-testid="forecast-card"
      style={{
        // Narrower when needed to stay clear of the speed lever on the right (12 px in, about 40 px wide)
        // and the column's own 12 px inset on the left.
        position: "absolute", left, top, width: 220, maxWidth: `calc(100vw - ${12 + left + LEVER_CLEARANCE}px)`, maxHeight, overflowY: "auto",
        boxSizing: "border-box", padding: "10px 12px", borderRadius: 12, pointerEvents: "auto",
        background: "rgba(5,8,12,0.92)", color: "#e6edf3", border: "1px solid var(--control-border)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.5)", font: "11.5px/1.4 system-ui, sans-serif",
      }}
    >
      <button
        type="button"
        aria-label="close"
        onClick={onClose}
        onMouseDown={(e) => e.preventDefault()}
        style={{
          position: "absolute", right: 4, top: 4, width: 28, height: 28, padding: 0, border: 0, background: "none",
          color: "inherit", opacity: 0.6, cursor: "pointer", font: "14px system-ui, sans-serif",
        }}
      >
        ✕
      </button>
      <div style={{ fontSize: 13, fontWeight: 700, marginRight: 24 }}>
        {longDate(day.date)} · {town}
      </div>
      {day.text && <div style={{ fontWeight: 700, marginTop: 4 }}>{day.text}</div>}
      {(temps || rain) && (
        <div style={{ marginTop: 4 }}>
          {temps && <div>{temps}</div>}
          {rain && <div>{rain}</div>}
        </div>
      )}
      {block && (
        <>
          <div style={small}>{block.heading}</div>
          {block.text && <div>{block.text}</div>}
          {(block.fireDanger || block.uv) && (
            <div style={{ marginTop: block.text ? 6 : 0 }}>
              {block.fireDanger && <div>Fire danger: {block.fireDanger}</div>}
              {block.uv && <div>UV: {block.uv}</div>}
            </div>
          )}
        </>
      )}
      <div style={small}>BOM · {issuedLabel(issueUtc)}</div>
    </div>
  );
});
