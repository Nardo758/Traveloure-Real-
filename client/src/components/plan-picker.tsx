/**
 * THE ONE "WHICH PLAN?" PICKER (ledger `2026-09-24-rc2-add-to-plan`, audit RC-2).
 *
 * A signed-in member who adds something with no single target is asked where it goes: one of their
 * ACTIVE plans (`isActivePlan` — the My plans "not Past" rule, never a second date test), or a new
 * plan. The picker only ASKS. It neither binds the pen nor writes the item — the surface that
 * opened it does both, through its own existing add rail, so there is still exactly one add path
 * per surface (§18 rule 1). `PlanPickerList` is the list alone, for a surface that already owns a
 * dialog (the city-feed `AddToExperienceDialog`); `PlanPickerDialog` wraps it for the rest.
 *
 * Ledger `2026-10-20-add-plan-open-plans`: each plan row shows the plan's name, city and dates.
 * New plan is the last choice. The checked row is `preselectAddPlan` (city, and for an event the
 * date window) until the traveler chooses another. Confirming the checked row is the add.
 *
 * §13: a failed or unauthorised read says so and never renders as "you have no plans"; an empty
 * list says there are none; New plan is offered in every one of those states, and it is last.
 */
import { announceTripAdd } from "@/lib/plan-add-runner";
import { refreshSavedRefs } from "@/lib/saved-refs";
import { planSaveRefusalMessage } from "@/lib/plan-save-refusal";
import { MapPin, Plus, Plane } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTrips } from "@/hooks/use-trips";
import { toast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { usePlanning } from "@/contexts/PlanningContext";
import { ADDED_TO_PLAN_TITLE, ADD_TO_PLAN_FAILED_TITLE } from "@/lib/plan-vocabulary";
import { isActivePlan } from "@/lib/add-target";
import { byMostRecentlyUpdated } from "@/lib/active-plan";
import { formatShortTripRange } from "@/lib/calendar-date";
import { preselectAddPlan, statedCity, toOpenPlanRef, type AddItemFit } from "@/lib/trip-target";
import { LAST_OPENED_PLAN_KEY } from "@/lib/traveler-home";
import type { TripIdentitySource } from "@/lib/trip-selection";
import React, { useEffect, useState } from "react";

export type PickablePlan = TripIdentitySource & { finalVersion?: number | null };

function planRowFacts(plan: PickablePlan): { name: string; city: string | null; dates: string | null } {
  const name = plan.title?.trim() || "Untitled plan";
  const city = statedCity(plan.destination) || null;
  const dates = plan.startDate || plan.endDate ? formatShortTripRange(plan.startDate, plan.endDate) : null;
  return { name, city, dates: dates && dates.replace(/[–-]/g, "").trim() ? dates : null };
}

/**
 * CN-1d-UI: the hire mode. A surface that may only use SOME plans (a concierge hire needs a plan with chosen dates)
 * narrows the list with `planFilter`, and a surface that must not start a plan from here hides New plan
 * (`hideStartNew`) — then an empty list shows the surface's own `emptyNote`, and the confirm reads `confirmLabel`.
 * Absent ⇒ the picker is exactly what it was.
 */
export interface PlanPickerMode {
  planFilter?: (plan: PickablePlan) => boolean;
  hideStartNew?: boolean;
  emptyNote?: React.ReactNode;
  confirmLabel?: string;
}

export function PlanPickerList({
  onPick,
  onStartNew,
  disabled,
  item,
  mode,
}: {
  onPick: (plan: PickablePlan) => void;
  onStartNew: () => void;
  disabled?: boolean;
  /** City, and for an event the date, used only to check a row. */
  item?: AddItemFit | null;
  mode?: PlanPickerMode;
}) {
  const { data, isLoading, isError } = useTrips();
  const now = new Date();
  // `useTrips` answers null on a 401 — an unanswered read, not an empty account (§13).
  const unreadable = isError || (!isLoading && data === null);
  // The ONE active-plan order (client/src/lib/active-plan.ts), stated HERE rather than inherited from
  // the server's `ORDER BY updated_at DESC` (storage.getTrips): `preselectAddPlan` takes the first row
  // that fits, so without this line the choice is an implementation detail of the API's ordering.
  // Behaviour today is unchanged - the server already sorts this way - but a caller-side reorder, a memo
  // or a mocked list can no longer move the preselect silently. R4b-2 still stands: the picker always asks.
  const plans = byMostRecentlyUpdated(
    ((data ?? []) as PickablePlan[])
      .filter((t) => isActivePlan(t, now))
      .filter((t) => (mode?.planFilter ? mode.planFilter(t) : true)),
  );
  // The open plan is the plan the traveler last opened (the same key the top bar reads). Read it
  // without a router hook so this list still renders in SSR and in the picker's own tests.
  let homeId: string | null = null;
  try {
    homeId = typeof window === "undefined" ? null : window.localStorage.getItem(LAST_OPENED_PLAN_KEY);
  } catch {
    homeId = null;
  }
  const homePlan = homeId ? plans.find((plan) => plan.id === homeId) : null;
  const orderedPlans = homePlan ? [homePlan, ...plans.filter((plan) => plan.id !== homePlan.id)] : plans;
  const preselect = homePlan
    ? { kind: "plan" as const, tripId: homePlan.id }
    : preselectAddPlan(orderedPlans.map(toOpenPlanRef), item);
  const preselectValue =
    preselect.kind === "plan" ? preselect.tripId : mode?.hideStartNew ? (orderedPlans[0]?.id ?? "") : "new";
  const [selected, setSelected] = useState(preselectValue);
  useEffect(() => {
    setSelected(preselectValue);
  }, [preselectValue]);

  const commit = () => {
    if (selected === "new") {
      onStartNew();
      return;
    }
    const plan = plans.find((row) => row.id === selected);
    if (plan) onPick(plan);
  };

  const choiceClass = (on: boolean) =>
    `w-full text-left p-3 rounded-lg border transition-colors disabled:opacity-60 ${
      on ? "border-primary bg-primary/5" : "hover:border-primary hover:bg-primary/5"
    }`;

  return (
    <div className="space-y-3" data-testid="plan-picker">
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <div role="radiogroup" aria-label="Choose a plan" className="space-y-2 max-h-64 overflow-y-auto">
          {unreadable ? (
            <p className="text-sm text-muted-foreground" data-testid="text-plan-picker-unreadable">
              We couldn't load your plans just now. You can still start a new one.
            </p>
          ) : orderedPlans.length === 0 && mode?.emptyNote ? (
            <p className="text-sm text-muted-foreground" data-testid="text-plan-picker-empty">
              {mode.emptyNote}
            </p>
          ) : orderedPlans.length === 0 ? (
            <div className="text-center py-4" data-testid="text-plan-picker-empty">
              <Plane className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">You have no plans in progress yet.</p>
            </div>
          ) : (
            orderedPlans.map((plan) => {
              const facts = planRowFacts(plan);
              const on = selected === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={choiceClass(on)}
                  onClick={() => setSelected(plan.id)}
                  disabled={disabled}
                  data-testid={`button-pick-plan-${plan.id}`}
                  data-preselected={preselectValue === plan.id ? "true" : "false"}
                >
                  <p className="font-medium text-sm" data-testid={`text-plan-picker-name-${plan.id}`}>
                    {facts.name}
                  </p>
                  {facts.city && (
                    <p
                      className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"
                      data-testid={`text-plan-picker-city-${plan.id}`}
                    >
                      <MapPin className="w-3 h-3" />
                      {facts.city}
                    </p>
                  )}
                  {facts.dates && (
                    <p className="text-xs text-muted-foreground mt-0.5" data-testid={`text-plan-picker-dates-${plan.id}`}>
                      {facts.dates}
                    </p>
                  )}
                </button>
              );
            })
          )}
          {!mode?.hideStartNew && (
          <button
            type="button"
            role="radio"
            aria-checked={selected === "new"}
            className={choiceClass(selected === "new")}
            onClick={() => setSelected("new")}
            disabled={disabled}
            data-testid="button-plan-picker-start-new"
            data-preselected={preselectValue === "new" ? "true" : "false"}
          >
            <p className="font-medium text-sm flex items-center gap-2">
              <Plus className="w-4 h-4" />
              New plan
            </p>
          </button>
          )}
        </div>
      )}
      {!isLoading && !(mode?.hideStartNew && orderedPlans.length === 0) && (
        <Button
          type="button"
          className="w-full"
          onClick={commit}
          disabled={disabled || (selected !== "new" && !plans.some((row) => row.id === selected))}
          data-testid="button-plan-picker-confirm"
        >
          {selected === "new" ? "New plan" : (mode?.confirmLabel ?? "Save to this plan")}
        </Button>
      )}
    </div>
  );
}

export function PlanPickerDialog({
  open,
  onOpenChange,
  itemName,
  onPick,
  onStartNew,
  item,
  mode,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemName?: string | null;
  onPick: (plan: PickablePlan) => void;
  onStartNew: () => void;
  /** Forwarded to the list for the checked row. */
  item?: AddItemFit | null;
  /** CN-1d-UI hire mode (see `PlanPickerMode`). */
  mode?: PlanPickerMode;
  /** Replaces the line under the title — a hire-mode picker offers no "start a new plan". */
  description?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-plan-picker">
        <DialogHeader>
          <DialogTitle>Which plan?</DialogTitle>
          <DialogDescription>
            {description ?? (itemName ? `Choose where "${itemName}" goes, or start a new plan for it.` : "Choose a plan, or start a new one.")}
          </DialogDescription>
        </DialogHeader>
        <PlanPickerList onPick={onPick} onStartNew={onStartNew} item={item} mode={mode} />
      </DialogContent>
    </Dialog>
  );
}

/** Land one item on a plan through the ordinary item rail, and refresh that plan's two reads. */
export async function addItemToPlan(tripId: string, body: Record<string, unknown>): Promise<number | null> {
  return (await addItemToPlanRow(tripId, body)).dayNumber;
}

/** The same add, answering the stored row's id and day — the toast's Undo and Change day act on that row. */
export async function addItemToPlanRow(tripId: string, body: Record<string, unknown>): Promise<{ id: string | null; dayNumber: number | null }> {
  const res = await apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, body);
  // QW-3: the item's own day, for the toast ("It's on Day 2."). Read, never assumed.
  const saved = await res.json().catch(() => null);
  queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
  queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
  // R4b-3: "Saved to plan" reads the plan's items on the server.
  void refreshSavedRefs(queryClient);
  const raw = (saved as { dayNumber?: unknown } | null)?.dayNumber;
  const id = (saved as { id?: unknown } | null)?.id;
  return {
    id: typeof id === "string" ? id : null,
    dayNumber: typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : null,
  };
}

/**
 * "Start a new plan" for an item: opens the ONE planning modal (`usePlanning().open`) and, when the
 * finish has produced a plan row, adds the item to it. The door passes NO destination or date — a
 * listing's location is not the traveler's answer to "where" (LD 42 D13) — and it hands the finish
 * straight back (`false`), so every branch keeps its own rail: "Build it myself" still lands on
 * the new plan's slip, where the item then appears. A finish that made no plan (a branch that does
 * not mint, or a refused mint) adds nothing and claims nothing (§13).
 *
 * The write is a plain promise rather than a component mutation on purpose: the finish usually
 * navigates away from the page that opened the picker, and the add must survive that unmount.
 */
export function useStartPlanThenAdd(): (body: Record<string, unknown>) => void {
  const { open } = usePlanning();
  return (body) =>
    open({
      onFinish: (_branch, plan) => {
        if (plan.tripId) {
          const tripId = plan.tripId;
          addItemToPlanRow(tripId, body).then(
            (row) =>
              // Cut-list #1 slice C: the one add toast — "Added to Day {n}." with Undo and Change day; with no row id
              // in the answer, keep the existing sentence.
              row.id
                ? announceTripAdd(tripId, row)
                : toast({ title: ADDED_TO_PLAN_TITLE, description: "It's on your new plan." }),
            (err: unknown) => {
              const refusal = planSaveRefusalMessage(err);
              toast(
                refusal
                  ? { variant: "destructive", title: refusal }
                  : { variant: "destructive", title: ADD_TO_PLAN_FAILED_TITLE, description: err instanceof Error ? err.message : undefined },
              );
            },
          );
        }
        return false;
      },
    });
}
