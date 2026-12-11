/**
 * U12 / board V34 panel 3 - the "Add dates" step over a plan with no dates yet.
 *
 * A dialog at 1280 and a sheet from the bottom at 390, drawn over the days board. It reuses the ONE date writer
 * (`InlineDatesPanel` -> `PATCH /api/trips/:id`, which stamps `dates_confirmed_at` server-side) and the ONE range
 * calendar; with `fixedDays` one tap on the first day fills the end day from the plan's own length, exactly as the
 * board draws it ("Pick the first day. This trip is 3 days.").
 *
 * "Skip for now" stores nothing - it only closes this sheet, so the plan asks again on every visit (approved V34).
 * Every string here is board text and stays DRAFT until Leon stamps it.
 */
import { useState } from "react";
import { BOARD_INK, BOARD_TEXT } from "@/components/r3/tokens";
import { SheetFrame } from "@/components/r3/FactSheets";
import { InlineDatesPanel } from "@/components/plan/SlipAnchorPanels";
import { r3AddDatesIntro } from "@/lib/r3-no-dates";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  blockedChangeSentence,
  datesKeepDays,
  datesShrinkConsequence,
  removedDaySentence,
  type ShrinkStop,
} from "@shared/dates-shrink";
import { R3_CHANGE_COPY } from "@/lib/r3-facts";
import { DATE_POLL_COPY } from "@/lib/date-poll";

export const R3_ADD_DATES_TITLE = "When are you going?";

export function AddDatesSheet({
  tripId,
  startDate,
  endDate,
  dayCount,
  stops = [],
  onClose,
  onMoved,
  onStartDatePoll,
}: {
  tripId: string;
  startDate?: string | null;
  endDate?: string | null;
  dayCount: number;
  /** The plan's day stops, for the shrink consequence. Ideas (no day) are never listed. */
  stops?: readonly ShrinkStop[];
  onClose: () => void;
  /** What the save moved to Ideas, so the board can raise its change line and its 10 second undo. */
  onMoved?: (moved: Array<{ id: string; title: string; dayNumber: number | null }>) => void;
  /** Opens the date poll sheet instead: the group votes before the owner sets the dates. */
  onStartDatePoll?: () => void;
}) {
  const [pending, setPending] = useState<{ startDate: string; endDate: string } | null>(null);

  // The consequence the sheet promises, from the ONE implementation the writer also uses.
  const consequence =
    pending && startDate && endDate
      ? datesShrinkConsequence({ oldStart: startDate, oldEnd: endDate, newStart: pending.startDate, newEnd: pending.endDate, stops })
      : null;
  const keepsDays =
    pending && startDate && endDate
      ? datesKeepDays({ oldStart: startDate, oldEnd: endDate, newStart: pending.startDate, newEnd: pending.endDate })
      : true;
  const blocked = consequence?.blocked[0] ?? null;

  return (
    <SheetFrame title={R3_ADD_DATES_TITLE} onClose={onClose} testId="r3-add-dates" width={440}>
        <InlineDatesPanel
          tripId={tripId}
          startDate={startDate}
          endDate={endDate}
          datesConfirmed={false}
          // A plan with no dates gets the fixed-length tap ("Pick the first day. This trip is 3 days."). Over a DATED
          // plan the range must be free, or a shorter window could never be picked and no shrink, consequence step
          // or change line would be reachable.
          fixedDays={startDate && endDate ? null : dayCount}
          skipFirst
          saveStyle={{ backgroundColor: BOARD_INK, color: "white" }}
          title={null}
          intro={r3AddDatesIntro(dayCount)}
          testId="r3-add-dates-panel"
          onRangeChange={setPending}
          onSaved={onClose}
          onSkip={onClose}
          submit={async (dates) => {
            // ONE request: the dates and the move travel together, and the server decides (a booked stop answers 409).
            const res = await apiRequest("PATCH", `/api/trips/${tripId}`, {
              startDate: dates.startDate,
              endDate: dates.endDate,
              moveStopsToIdeas: true,
            });
            const json = await res.json().catch(() => ({}));
            const moved: Array<{ id: string; title: string; dayNumber: number | null }> = Array.isArray(json?.movedStops) ? json.movedStops : [];
            queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
            if (moved.length > 0) onMoved?.(moved);
          }}
        />
        {onStartDatePoll ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-3" style={{ borderColor: "var(--r3-board-line)" }} data-testid="r3-dates-poll-entry">
            <p className="text-[12px] text-muted-foreground">{DATE_POLL_COPY.entryNote}</p>
            <button
              type="button"
              className="min-h-11 text-[13px] font-semibold underline underline-offset-2"
              style={{ color: BOARD_INK }}
              onClick={onStartDatePoll}
              data-testid="r3-dates-start-poll"
            >
              {DATE_POLL_COPY.start}
            </button>
          </div>
        ) : null}
        {consequence ? (
          <div className="mt-3 space-y-1" data-testid="r3-dates-consequence">
            {consequence.removedDays.map((day) => (
              <p key={day.dateKey} className="text-[12px]" style={{ color: BOARD_TEXT }} data-testid="r3-dates-removed-day" data-day={day.dateKey}>
                {removedDaySentence(day)}
              </p>
            ))}
            {consequence.removedDays.length > 0 ? (
              <p className="text-[12px] text-muted-foreground" data-testid="r3-dates-nothing-removed">
                {R3_CHANGE_COPY.nothingRemoved}
              </p>
            ) : null}
            {blocked ? (
              <p className="text-[12px] font-medium text-[color:var(--coral-text)]" data-testid="r3-dates-blocked">
                {blockedChangeSentence(blocked)}
              </p>
            ) : null}
            {keepsDays ? (
              <p className="text-[12px] text-muted-foreground" data-testid="r3-dates-keep-days">
                {R3_CHANGE_COPY.stopsKeepDays}
              </p>
            ) : null}
          </div>
        ) : null}
    </SheetFrame>
  );
}
