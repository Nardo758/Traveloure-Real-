/**
 * V16 hosted event — one column per plan event, each a run of timed lines under its title, then one
 * trailing `Unassigned` column for plan rows linked to no event, so no counted row goes undrawn.
 *
 * The model is `r3EventColumns` (`client/src/lib/r3-occasion-columns.ts`), so the board and its
 * unit pins read the same grammar. Ledger `2026-12-02-r3-occasion-layouts-shell`; every string is
 * the brief's stamped copy.
 */
import { BOARD_COLUMN, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { R3_EVENT_ADD, type R3EventColumn, type R3EventLine } from "@/lib/r3-occasion-columns";
import type { QuoteForState } from "@/lib/r3-stop-state";
import { ToBookCta } from "@/components/r3/ToBookCta";

const COLUMN = { width: 240 } as const;

function statusLabel(line: R3EventLine): string {
  if (line.status === "open_all_day") return "Open all day";
  return line.status ?? "";
}

export function EventBoard({
  columns,
  quotes,
  isOwner = false,
  hasDates = true,
  onBookStop,
}: {
  columns: readonly R3EventColumn[];
  /** The plan's live quotes, the owner read and the dated fact: the booking CTA's three gates. */
  quotes?: readonly QuoteForState[];
  isOwner?: boolean;
  hasDates?: boolean;
  onBookStop?: (stop: any) => void;
}) {
  if (columns.length === 0) return null;
  return (
    <div className="mt-4 flex items-start gap-3 overflow-x-auto pb-1" data-testid="r3-event-board">
      {columns.map((col) => (
        <section
          key={col.id}
          className="shrink-0 rounded-xl border p-3"
          style={{ ...COLUMN, borderColor: BOARD_LINE, backgroundColor: BOARD_COLUMN }}
          data-testid="r3-event-column"
          data-event-id={col.id}
          data-unassigned={col.unassigned ? "true" : undefined}
        >
          <header className="min-h-[18px]">
            <p className="text-[13px] font-semibold leading-snug" style={{ color: BOARD_INK }} data-testid="r3-event-title">
              {col.title}
            </p>
            {col.meta ? (
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground" data-testid="r3-event-meta">
                {col.meta}
              </p>
            ) : null}
          </header>

          {col.noVenue ? (
            <p className="mt-1 text-[11px] text-muted-foreground" data-testid="r3-event-no-venue">
              No venue yet
            </p>
          ) : null}

          <div className="mt-2 space-y-2">
            {col.lines.map((line) => (
              <article
                key={line.id}
                className="rounded-lg border bg-card p-2"
                style={{ borderColor: BOARD_LINE }}
                data-testid="r3-event-line"
                data-line-id={line.id}
                data-stop-id={line.stop?.id != null ? String(line.stop.id) : undefined}
              >
                <div className="flex items-baseline gap-1.5">
                  {line.time ? (
                    <span className="text-[11px] text-muted-foreground" data-testid="r3-event-line-time">
                      {line.time}
                    </span>
                  ) : null}
                  <p className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground" data-testid="r3-event-line-name">
                    {line.name}
                  </p>
                  {line.status ? (
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-tight"
                      style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}
                      data-testid="r3-event-line-status"
                      data-status={line.status}
                    >
                      {statusLabel(line)}
                    </span>
                  ) : null}
                </div>
                {line.role ? (
                  <p className="mt-1 text-[11px] text-muted-foreground" data-testid="r3-event-line-role">
                    {line.role}
                  </p>
                ) : null}
                {/* An event row is a plan row, so it books here too. */}
                <ToBookCta
                  stop={line.stop}
                  quotes={quotes}
                  isOwner={isOwner}
                  hasDates={hasDates}
                  onBookStop={onBookStop}
                  testId="r3-event"
                />
              </article>
            ))}
            {/* `+ Add to this event` belongs to an event; the Unassigned column is not one. */}
            {col.unassigned ? null : (
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-1.5 text-[12px] text-muted-foreground"
                style={{ borderColor: BOARD_LINE }}
                data-testid="r3-event-add"
              >
                {R3_EVENT_ADD}
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
