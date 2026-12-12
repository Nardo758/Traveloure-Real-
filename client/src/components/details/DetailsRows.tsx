/**
 * The three logistics rows board 5 adds to every Details view (2026-12-09, N36-N48), as components that draw NOTHING
 * when there is nothing to say.
 *
 * WHY THESE EXIST SEPARATELY. No column holds any of this yet — the strings file names the gap ("a three-state
 * transport field per bookable item, pickup place, station and walk minutes per place"). So the rows cannot be derived
 * from a record today; they take their fields as props, render only when every part is present, and are driven by
 * fixtures in the tests. When the migration lands, a surface passes the stored fields through and nothing else changes.
 *
 * The wording is the approved N36-N48 set and lives in `@/lib/details-sections`, never here: one place to change.
 */
import React from "react";
import {
  dayOneStartsNearRow,
  fromLastStopRow,
  nearestStationRow,
  transportRow,
  type DetailsRow,
  type TransportInput,
} from "@/lib/details-sections";

/** The visual shape of one label/value row: the board's 110px label column, 14px text. */
export function DetailsRowLine({ row }: { row: DetailsRow }) {
  return (
    <p className="grid grid-cols-[136px_1fr] gap-2.5 text-[14px] leading-[1.45]" data-testid={row.testId}>
      <span className="text-[var(--earn-muted,#6A7480)]">{row.label}</span>
      <span>
        {row.href ? (
          <a href={row.href} className="underline underline-offset-2" data-testid={row.testId ? `${row.testId}-link` : undefined}>
            {row.value}
          </a>
        ) : (
          row.value
        )}
        {row.link ? (
          <a href={row.link.href} className="mt-0.5 block text-[12px] underline underline-offset-2" data-testid={row.link.testId}>
            {row.link.label}
          </a>
        ) : null}
        {row.note ? <span className="mt-0.5 block text-[12px] text-[var(--earn-muted,#6A7480)]">{row.note}</span> : null}
      </span>
    </p>
  );
}

/** Renders a row family's rows; nothing at all when every row came back null. */
export function DetailsRowLines({ rows }: { rows: readonly (DetailsRow | null)[] }) {
  const drawn = rows.filter((r): r is DetailsRow => r != null);
  if (drawn.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5" data-testid="details-row-list">
      {drawn.map((row) => (
        <DetailsRowLine key={`${row.label}:${row.value}`} row={row} />
      ))}
    </div>
  );
}

/** N36-N43: the Transport row. No state stored ⇒ no row (the state of every listing today). */
export function DetailsTransportRow({ transport }: { transport?: TransportInput | null }) {
  const row = transportRow(transport ?? null);
  if (!row) return null;
  return <DetailsRowLine row={row} />;
}

/** N44 + N45: nearest station and walk time. A station without a walk time is not read as "0 min". */
export function DetailsNearestStationRow({
  station,
  walkMinutes,
}: {
  station?: string | null;
  walkMinutes?: number | null;
}) {
  const row = nearestStationRow({ station, walkMinutes });
  if (!row) return null;
  return <DetailsRowLine row={row} />;
}

/** N46 + N47: only when the item is in the plan and a stop comes before it. */
export function DetailsFromLastStopRow({
  minutes,
  stop,
}: {
  minutes?: number | null;
  stop?: string | null;
}) {
  const row = fromLastStopRow({ minutes, stop });
  if (!row) return null;
  return <DetailsRowLine row={row} />;
}

/** N48 + N45: what a ready-made shows instead of one nearest station. */
export function DetailsDayOneStartsNearRow({
  station,
  walkMinutes,
}: {
  station?: string | null;
  walkMinutes?: number | null;
}) {
  const row = dayOneStartsNearRow({ station, walkMinutes });
  if (!row) return null;
  return <DetailsRowLine row={row} />;
}
