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
import { READINESS_COPY } from "@/lib/r3-readiness";
import type { QuoteForState } from "@/lib/r3-stop-state";
import { ToBookCta } from "@/components/r3/ToBookCta";
import { Lock, Plus } from "lucide-react";
import { BOARD_COLUMN, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { R3_SINGLE_ADD, R3_SINGLE_CAPTION, type R3HourLine } from "@/lib/r3-occasion-columns";
import { itemTypeIcon } from "@/lib/item-type-icon";

/**
 * The hour list is the canonical boards' LEFT column (V17 / V18). PR B's side panels fill the right;
 * until then the list keeps that column's width, left-aligned, instead of stretching across the page.
 */
export const R3_HOUR_BOARD_MAX = "max-w-[760px]";

export function HourBoard({
  lines,
  mode,
  onFixedTime,
  onAdd,
  hasStops = true,
  ideas = [],
  onAddIdea,
  onMoveIdea,
  quotes,
  isOwner = false,
  hasDates = true,
  onBookStop,
}: {
  /** Opens the move sheet for an idea. Absent when the viewer cannot edit. */
  onMoveIdea?: (idea: any) => void;
  lines: readonly R3HourLine[];
  mode: "hours" | "single";
  onFixedTime?: (line: R3HourLine) => void;
  onAdd?: () => void;
  hasStops?: boolean;
  ideas?: readonly any[];
  onAddIdea?: () => void;
  /** The plan's live quotes, the owner read and the dated fact: the booking CTA's three gates. */
  quotes?: readonly QuoteForState[];
  isOwner?: boolean;
  hasDates?: boolean;
  onBookStop?: (stop: any) => void;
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
          const isFixed = line.kind === "fixed";
          if (isFixed) {
            const fixedRow = (
              <>
                <span className="flex items-start justify-center pt-0.5" role="img" aria-label="Fixed time">
                  <Lock className="h-3.5 w-3.5" style={{ color: BOARD_INK }} aria-hidden="true" />
                </span>
                <span className="pt-0.5 text-[13px] font-bold tabular-nums" style={{ fontFamily: "'Geist Mono', ui-monospace, monospace", color: BOARD_INK }} data-testid="r3-hour-time">
                  {line.time}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-hour-label">
                    {line.label}
                  </span>
                  {line.where ? (
                    <span className="mt-0.5 block truncate text-[12px] text-muted-foreground" data-testid="r3-hour-where">
                      {line.where}
                    </span>
                  ) : null}
                </span>
              </>
            );
            const rowClass =
              "grid min-h-14 w-full grid-cols-[20px_52px_1fr] items-start gap-2 rounded-lg border-l-[3px] px-2.5 py-2 text-left sm:grid-cols-[24px_64px_1fr]";
            const rowStyle = { backgroundColor: BOARD_FILL, borderLeftColor: BOARD_INK } as const;
            return onFixedTime ? (
              <button
                key={line.id}
                type="button"
                className={rowClass}
                style={rowStyle}
                onClick={() => onFixedTime(line)}
                data-testid="r3-hour-fixed"
                data-fixed-kind={line.fixedKind}
                data-fixed-anchor={line.anchorId}
              >
                {fixedRow}
              </button>
            ) : (
              <div
                key={line.id}
                className={rowClass}
                style={rowStyle}
                data-testid="r3-hour-fixed"
                data-fixed-kind={line.fixedKind}
                data-fixed-anchor={line.anchorId}
              >
                {fixedRow}
              </div>
            );
          }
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
            data-stop-id={line.stop?.id != null ? String(line.stop.id) : undefined}
          >
            <div className="flex items-baseline gap-2">
              {line.itemType ? (
                (() => { const Icon = itemTypeIcon({ type: line.itemType, name: line.label }); return <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: BOARD_INK }} aria-hidden="true" />; })()
              ) : null}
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
            {line.fixedNote ? (
              <p className="mt-1 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-stop-fixed-note">
                {line.fixedNote}
              </p>
            ) : null}
            {line.note ? (
              <p className="mt-1 text-[11px] text-muted-foreground" data-testid="r3-moment-note">
                {line.note}
              </p>
            ) : null}
            {/* A stop line can book here too; a fixed row has no stop and therefore no pill. */}
            <ToBookCta
              stop={line.stop}
              quotes={quotes}
              isOwner={isOwner}
              hasDates={hasDates}
              onBookStop={onBookStop}
              testId="r3-hour"
            />
          </div>
          );
        })}
      </div>

      {!single && !hasStops ? (
        <p className="mt-2 text-[12px] text-muted-foreground" data-testid="r3-hour-empty">Nothing here yet</p>
      ) : null}
      {!single && onAdd ? (
        <button
          type="button"
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-[12px] text-muted-foreground"
          style={{ borderColor: BOARD_LINE }}
          onClick={onAdd}
          data-testid="r3-hour-add"
        >
          <Plus className="h-3 w-3" /> Add
        </button>
      ) : null}

      {/* The add action is the editor's: no `onAdd` means no control, so a guest sees no owner action here. */}
      {single && onAdd ? (
        <button
          type="button"
          className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-1.5 text-[12px] text-muted-foreground"
          style={{ borderColor: BOARD_LINE }}
          onClick={onAdd}
          data-testid="r3-single-add"
        >
          {R3_SINGLE_ADD}
        </button>
      ) : null}

      {!single && ideas ? (
        <section className="mt-4" data-testid="r3-hour-ideas">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }}>Ideas</p>
            <span className="text-[11px] text-muted-foreground" data-testid="r3-hour-ideas-count">
              {ideas.length} {"\u00B7"} no time yet
            </span>
          </div>
          {ideas.length > 0 ? (
            <div className="mt-2 space-y-2">
              {ideas.map((idea, i) => {
                const Icon = itemTypeIcon(idea);
                return (
                  <div key={String(idea?.id ?? `idea-${i}`)} className="flex min-h-10 items-center gap-2 rounded-lg border bg-card px-2.5 py-2" style={{ borderColor: BOARD_LINE }}>
                    <Icon className="h-4 w-4 shrink-0" style={{ color: BOARD_INK }} aria-hidden="true" />
                    <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{String(idea?.name ?? idea?.title ?? "")}</p>
                    {onMoveIdea ? (
                      <button type="button" className="min-h-11 shrink-0 text-[12px] font-semibold underline underline-offset-2 sm:min-h-9" style={{ color: BOARD_INK }} onClick={() => onMoveIdea(idea)} data-testid="r3-hour-idea-move">
                        {READINESS_COPY.moveToDay}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {onAddIdea ? (
            <button
              type="button"
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-[12px] text-muted-foreground"
              style={{ borderColor: BOARD_LINE }}
              onClick={onAddIdea}
              data-testid="r3-hour-ideas-add"
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
