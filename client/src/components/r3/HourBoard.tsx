/**
 * V17 moment (one vertical hour list) and V18 celebration (one column, `The day, in hours`).
 *
 * The two boards share ONE grammar — `r3HourLines` (`client/src/lib/r3-occasion-columns.ts`) — so
 * `gap`, `fixed`, the booked reservation line and `Ends` cannot drift apart between them. The
 * celebration adds its caption and `+ Add to the day`; the moment adds neither.
 *
 * Ledger `2026-12-02-r3-occasion-layouts-shell`. PR A draws no backup card, rain plan, surprise
 * switch or interest chips — the model has no line kind for them.
 */
import { BOARD_COLUMN, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { R3_SINGLE_ADD, R3_SINGLE_CAPTION, type R3HourLine } from "@/lib/r3-occasion-columns";

/**
 * The hour list is the canonical boards' LEFT column (V17 / V18). PR B's side panels fill the right;
 * until then the list keeps that column's width, left-aligned, instead of stretching across the page.
 */
export const R3_HOUR_BOARD_MAX = "max-w-[760px]";

export function HourBoard({
  lines,
  mode,
}: {
  lines: readonly R3HourLine[];
  mode: "hours" | "single";
}) {
  const single = mode === "single";
  return (
    <section
      className={single ? `mt-4 w-full ${R3_HOUR_BOARD_MAX} rounded-xl border p-3` : `mt-4 w-full ${R3_HOUR_BOARD_MAX}`}
      style={single ? { borderColor: BOARD_LINE, backgroundColor: BOARD_COLUMN } : undefined}
      data-testid={single ? "r3-single-board" : "r3-hour-board"}
      data-column-model={mode}
    >
      {single ? (
        <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-single-caption">
          {R3_SINGLE_CAPTION}
        </p>
      ) : null}

      <div className={single ? "mt-2 space-y-2" : "space-y-2"}>
        {lines.map((line) => {
          const isMoment = line.kind === "moment";
          return (
          <div
            key={line.id}
            className={isMoment ? "rounded-lg border-2 px-2.5 py-2" : "rounded-lg border bg-card px-2.5 py-2"}
            style={
              isMoment
                ? { borderColor: BOARD_CTA, backgroundColor: BOARD_FILL }
                : { borderColor: BOARD_LINE }
            }
            data-testid={isMoment ? "r3-moment-row" : line.kind === "transfer" ? "r3-hour-transfer" : "r3-hour-line"}
            data-kind={line.kind}
            data-moment-highlight={isMoment ? "true" : undefined}
          >
            <div className="flex items-baseline gap-2">
              {line.time ? (
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground" data-testid="r3-hour-time">
                  {line.time}
                </span>
              ) : null}
              <p className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground" data-testid="r3-hour-label">
                {line.label}
              </p>
              {line.status ? (
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-tight"
                  style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}
                  data-testid="r3-hour-status"
                  data-status={line.status}
                >
                  {line.status}
                </span>
              ) : null}
            </div>
            {line.note ? (
              <p className="mt-1 text-[11px] text-muted-foreground" data-testid="r3-moment-note">
                {line.note}
              </p>
            ) : null}
          </div>
          );
        })}
      </div>

      {single ? (
        <button
          type="button"
          className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-1.5 text-[12px] text-muted-foreground"
          style={{ borderColor: BOARD_LINE }}
          data-testid="r3-single-add"
        >
          {R3_SINGLE_ADD}
        </button>
      ) : null}
    </section>
  );
}
