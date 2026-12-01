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
import { useEffect } from "react";
import { X } from "lucide-react";
import { BOARD_CELL, BOARD_CTA, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";
import { InlineDatesPanel } from "@/components/plan/SlipAnchorPanels";
import { r3AddDatesIntro } from "@/lib/r3-no-dates";

export const R3_ADD_DATES_TITLE = "When are you going?";

export function AddDatesSheet({
  tripId,
  startDate,
  endDate,
  dayCount,
  onClose,
}: {
  tripId: string;
  startDate?: string | null;
  endDate?: string | null;
  dayCount: number;
  onClose: () => void;
}) {
  const wide = useMinWidth(1024);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" data-testid="r3-add-dates-overlay">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" data-testid="r3-add-dates-backdrop" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="r3-add-dates-title"
        className={
          wide
            ? "absolute left-1/2 top-1/2 max-h-[90vh] w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl"
            : "absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-2xl border-t p-4 shadow-2xl"
        }
        style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }}
        data-testid="r3-add-dates"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 id="r3-add-dates-title" className="text-[18px] font-semibold" style={{ color: BOARD_TEXT }} data-testid="r3-add-dates-title">
            {R3_ADD_DATES_TITLE}
          </h2>
          {wide ? (
            <button type="button" aria-label="Close" className="rounded p-1 text-muted-foreground" onClick={onClose} data-testid="r3-add-dates-close">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <InlineDatesPanel
          tripId={tripId}
          startDate={startDate}
          endDate={endDate}
          datesConfirmed={false}
          fixedDays={dayCount}
          skipFirst
          saveStyle={{ backgroundColor: BOARD_CTA, color: "white" }}
          title={null}
          intro={r3AddDatesIntro(dayCount)}
          testId="r3-add-dates-panel"
          onSaved={onClose}
          onSkip={onClose}
        />
      </div>
    </div>
  );
}
