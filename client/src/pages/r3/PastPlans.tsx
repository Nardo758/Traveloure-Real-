/**
 * U11 / board V33 panels 6 and 8 - "Past plans", the one list the plan switcher's single "Past plans" row opens.
 *
 * Reached at `/plans/past?surface=r3&from=<planId>`: the bar keeps the plan the traveler came from (V33 panels 6/8
 * draw "Your Jaipur plan" in the bar), and the back link returns to the plan list. The list itself is DERIVED, never
 * stored (V33): past by the plan city's day-after-end rule, newest first, with each row's open review count read from
 * the traveler's own bookings. A ready-made clone is named "Ready-made" from the buyer's own purchases, never guessed.
 *
 * Every string here is board text and stays DRAFT until Leon stamps it.
 */
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import { BOARD_CELL, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";
import { r3PastPlanRows, r3PastDatesLine, r3PlanCountLabel, r3ReviewCountLabel, type MyBookingLike, type PastPlanFacts } from "@/lib/r3-past";

interface PlanListRow extends PastPlanFacts {
  startDate?: string | null;
  endDate?: string | null;
  datesConfirmedAt?: string | null;
  itemCount?: number | null;
  timezone?: string | null;
  finalVersion?: number | null;
}

interface PurchaseRow {
  cloneTripId?: string | null;
}

export function PastPlansPage() {
  const wide = useMinWidth(1024);
  const { data: plans, isLoading } = useQuery<PlanListRow[]>({ queryKey: ["/api/trips"] });
  const { data: bookings } = useQuery<MyBookingLike[]>({ queryKey: ["/api/my-bookings"] });
  const { data: purchases } = useQuery<{ purchases?: PurchaseRow[] }>({ queryKey: ["/api/ready-made/purchases/mine"] });

  const readyMade = new Set(
    (purchases?.purchases ?? []).map((p) => p.cloneTripId).filter((id): id is string => typeof id === "string" && !!id),
  );
  const rows = r3PastPlanRows(plans ?? [], bookings ?? []);
  const state = isLoading ? "loading" : rows.length === 0 ? "empty" : "list";

  return (
    <div className="mx-auto max-w-[980px] px-4 py-6 pb-24" data-testid="r3-past-plans" data-state={state}>
      <Link href="/my-trips" className="inline-flex items-center gap-1 text-[13px] font-medium" style={{ color: BOARD_TEXT }} data-testid="r3-past-back">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Your plans
      </Link>
      <h1 className="mt-2 text-[28px] font-bold leading-tight text-foreground" data-testid="r3-past-plans-title">Past plans</h1>
      <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid="r3-past-plans-count">{r3PlanCountLabel(rows.length)}</p>

      {state === "empty" ? (
        <p className="mt-6 rounded-xl border p-4 text-[13px] text-muted-foreground" style={{ borderColor: BOARD_LINE }} data-testid="r3-past-plans-empty">
          No past plans yet.
        </p>
      ) : null}

      {state === "list" && wide ? (
        <div className="mt-4 overflow-hidden rounded-xl border" style={{ borderColor: BOARD_LINE }} data-testid="r3-past-plans-table">
          <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_80px_minmax(0,1fr)_72px] gap-3 border-b px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground" style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_FILL }}>
            <span>Plan</span>
            <span>Dates</span>
            <span>Stops</span>
            <span />
            <span />
          </div>
          {rows.map(({ plan, reviewsToWrite }) => (
            <div
              key={plan.id}
              className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_80px_minmax(0,1fr)_72px] items-center gap-3 border-b px-3 py-3 last:border-b-0"
              style={{ borderColor: BOARD_LINE }}
              data-testid="r3-past-plan-row"
              data-plan-id={plan.id}
              data-reviewed={reviewsToWrite > 0 ? "false" : "true"}
            >
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium" style={{ color: BOARD_INK }} data-testid="r3-past-plan-title">{plan.title ?? "Your plan"}</span>
                {readyMade.has(plan.id) ? (
                  <span className="mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-past-plan-ready-made">
                    Ready-Made
                  </span>
                ) : null}
              </span>
              <span className="text-[13px] text-muted-foreground" data-testid="r3-past-plan-dates">{r3PastDatesLine(plan.startDate, plan.endDate)}</span>
              <span className="text-[13px] text-muted-foreground" data-testid="r3-past-plan-stops">{`${Number(plan.itemCount ?? 0)} stops`}</span>
              <span className="min-w-0">
                {reviewsToWrite > 0 ? (
                  <span className="inline-block rounded-full px-2 py-1 text-[11px] font-medium" style={{ backgroundColor: BOARD_FILL, color: BOARD_TEXT }} data-testid="r3-past-plan-reviews">
                    {r3ReviewCountLabel(reviewsToWrite)}
                  </span>
                ) : null}
              </span>
              <Link
                href={`/plans/${plan.id}?surface=r3`}
                className="rounded-lg border px-3 py-2 text-center text-[12px] font-medium"
                style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
                data-testid="r3-past-plan-open"
                aria-label={`Open ${plan.title ?? "plan"}`}
              >
                Open
              </Link>
            </div>
          ))}
        </div>
      ) : null}

      {state === "list" && !wide ? (
        <ul className="mt-4 space-y-2" data-testid="r3-past-plans-list">
          {rows.map(({ plan, reviewsToWrite }) => (
            <li key={plan.id} className="rounded-xl border p-3" style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_CELL }} data-testid="r3-past-plan-row" data-plan-id={plan.id} data-reviewed={reviewsToWrite > 0 ? "false" : "true"}>
              <Link href={`/plans/${plan.id}?surface=r3`} className="block" data-testid="r3-past-plan-open">
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-past-plan-title">{plan.title ?? "Your plan"}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground" data-testid="r3-past-plan-dates">
                      {r3PastDatesLine(plan.startDate, plan.endDate)}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-past-plan-past">
                    Past
                  </span>
                </span>
                <span className="mt-1 block text-[12px] text-muted-foreground" data-testid="r3-past-plan-stops">
                  {`${Number(plan.itemCount ?? 0)} stops`}
                  {readyMade.has(plan.id) ? " \u00b7 Ready-Made" : ""}
                </span>
                {reviewsToWrite > 0 ? (
                  <span className="mt-2 inline-block rounded-full px-2 py-1 text-[11px] font-medium" style={{ backgroundColor: BOARD_FILL, color: BOARD_TEXT }} data-testid="r3-past-plan-reviews">
                    {r3ReviewCountLabel(reviewsToWrite)}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
