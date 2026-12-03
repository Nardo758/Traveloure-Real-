/**
 * V16's read-only "Budget, by event" rail (ledger `2026-12-03-r3-occasion-layouts-pr-b`).
 *
 * Read-only on purpose: the budget editor is the architect's separate Budget lane. This panel only
 * prints the model `r3BudgetByEvent` already derived from the plan's events and their linked rows.
 * A plan with no events draws no panel at all — there is no empty card.
 */
import { BOARD_BORDER, BOARD_INK, BOARD_LINE, BOARD_SLATE } from "@/components/r3/tokens";
import type { R3BudgetByEventModel } from "@/lib/r3-budget-by-event";

/** The stamped note, verbatim from the V16 board (PR A brief §4, t3242u). */
export const R3_BUDGET_NOTE =
  "The total is the sum of the events that have a budget. An event with none is left out, not counted as zero.";

export function BudgetByEventPanel({ model }: { model: R3BudgetByEventModel }) {
  if (model.rows.length === 0) return null;
  return (
    <section
      className="w-[280px] shrink-0 rounded-xl border p-3 max-lg:w-full"
      style={{ borderColor: BOARD_BORDER }}
      aria-labelledby="r3-budget-heading"
      data-testid="r3-panel-budget"
    >
      <h2
        id="r3-budget-heading"
        tabIndex={-1}
        className="text-[13px] font-semibold outline-none"
        style={{ color: BOARD_INK }}
      >
        Budget, by event
      </h2>
      <div className="mt-2 space-y-2">
        {model.rows.map((row) => (
          <div
            key={row.id}
            className="rounded-lg border px-2 py-1.5"
            style={{ borderColor: BOARD_LINE }}
            data-testid="r3-budget-row"
            data-event-id={row.id}
            data-budget-state={row.state}
          >
            <p className="text-[12px] font-medium leading-snug" style={{ color: BOARD_INK }}>
              {row.title}
            </p>
            <p className="mt-0.5 text-[12px] tabular-nums" style={{ color: row.state === "set" ? BOARD_INK : BOARD_SLATE }}>
              {row.text}
            </p>
          </div>
        ))}
      </div>
      {model.total ? (
        <div className="mt-3 border-t pt-2" style={{ borderColor: BOARD_LINE }} data-testid="r3-budget-total">
          <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }}>
            Plan total
          </p>
          <p className="mt-0.5 text-[12px] tabular-nums" style={{ color: BOARD_INK }}>
            {model.total.text}
          </p>
        </div>
      ) : null}
      <p className="mt-3 text-[10.5px] leading-snug" style={{ color: BOARD_SLATE }} data-testid="r3-budget-note">
        {R3_BUDGET_NOTE}
      </p>
    </section>
  );
}
