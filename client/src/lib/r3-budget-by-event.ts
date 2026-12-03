/**
 * "Budget, by event" — the V16 rail's read-only model (ledger
 * `2026-12-03-r3-occasion-layouts-pr-b`).
 *
 * LD 29: an event's stated budget lives on the event row and the plan's total is DERIVED, never
 * stored. This helper reads those existing values through the existing readers
 * (`statedEventBudget`, `planBudgetTotal`) and the board's own listed-price reader
 * (`r3ListedPrices`), so it cannot grow a second parser for any of them.
 *
 * Rows are in the plancard's order. A budgeted event with no priced row prints `of {budget}` alone
 * (decision D4), never `$0 of {budget}`. The plan total covers ONLY events that state a budget;
 * rows linked to no event (the Unassigned column) and unbudgeted events are left out of both sides.
 */
import { planBudgetTotal, statedEventBudget } from "@/lib/plan-budget";
import { r3FormatMoney, r3ListedPrices, type R3ChromeItem } from "@/lib/r3-occasion-chrome";
import { R3_EVENT_UNASSIGNED } from "@/lib/r3-occasion-columns";

export interface R3BudgetEvent {
  id: string;
  title?: string | null;
  budget?: string | number | null;
}

export interface R3BudgetRow {
  id: string;
  title: string;
  /** The event's stated budget, or null when it never stated one. */
  budget: number | null;
  /** The sum of the LISTED prices on this event's linked rows, or null when none states one. */
  estimate: number | null;
  state: "set" | "not_set";
  text: string;
}

export interface R3BudgetTotal {
  /** Σ of the budgeted events' estimates, or null when none of them has a priced row. */
  estimate: number | null;
  budget: number;
  text: string;
}

export interface R3BudgetByEventModel {
  rows: R3BudgetRow[];
  total: R3BudgetTotal | null;
}

const money = (n: number, currency?: string | null): string => r3FormatMoney(n, currency);

/** The linked rows' listed-price sum, or null. Only rows carrying this event's id are counted. */
function estimateFor(eventId: string, items: readonly R3ChromeItem[]): number | null {
  return r3ListedPrices(items.filter((i) => i?.userExperienceId === eventId))?.total ?? null;
}

/**
 * The rail's rows and total. A plan with no events returns an empty model (the caller draws no
 * panel); the total is null when no event states a budget.
 */
export function r3BudgetByEvent(
  events: readonly R3BudgetEvent[] | null | undefined,
  items: readonly R3ChromeItem[] | null | undefined,
  currency?: string | null,
): R3BudgetByEventModel {
  const planEvents = (events ?? []).filter((e) => !!e && !!e.id);
  const planItems = items ?? [];
  let estimateSum: number | null = null;

  const rows: R3BudgetRow[] = planEvents.map((event) => {
    const budget = statedEventBudget(event.budget);
    const estimate = estimateFor(event.id, planItems);
    const text =
      budget !== null && estimate !== null
        ? `${money(estimate, currency)} of ${money(budget, currency)}`
        : budget !== null
          ? `of ${money(budget, currency)}`
          : estimate !== null
            ? `${money(estimate, currency)} \u00b7 not set`
            : "not set";
    // RULING 2 on #2175: every priced stop counts on the estimate side (budgeted or not); the
    // budget side still counts only events that state a budget.
    if (estimate !== null) {
      estimateSum = (estimateSum ?? 0) + estimate;
    }
    return {
      id: event.id,
      title: String(event.title ?? "").trim(),
      budget,
      estimate,
      state: budget !== null ? "set" : "not_set",
      text,
    };
  });

  // RULING 1 on #2175: priced rows linked to no event are the trailing `Unassigned` row, and their
  // sum is part of `Plan total` so it agrees with the estimate strip. A plan with no events still
  // draws no panel, so no Unassigned row is invented there.
  if (planEvents.length > 0) {
    const eventIds = new Set(planEvents.map((e) => e.id));
    const unassigned = r3ListedPrices(
      planItems.filter((i) => !i?.userExperienceId || !eventIds.has(String(i.userExperienceId))),
    );
    if (unassigned) {
      rows.push({
        id: "r3-unassigned",
        title: R3_EVENT_UNASSIGNED,
        budget: null,
        estimate: unassigned.total,
        state: "not_set",
        text: `${money(unassigned.total, currency)} \u00b7 not set`,
      });
      estimateSum = (estimateSum ?? 0) + unassigned.total;
    }
  }

  const total = planBudgetTotal(planEvents.map((e) => ({ budget: e.budget })));
  return {
    rows,
    total: total
      ? {
          estimate: estimateSum,
          budget: total.total,
          text:
            estimateSum !== null
              ? `${money(estimateSum, currency)} of ${money(total.total, currency)}`
              : `of ${money(total.total, currency)}`,
        }
      : null,
  };
}
