/**
 * "The plan is home" (Leon, Dec 2 2026).
 *
 * A signed-in traveler (`role === "user"`) who opens `/` lands on the live plan they are on, else the soonest
 * upcoming live plan, else an undated live plan. A plan U11 calls past is never that destination: an account
 * whose plans are all past, and an account with no plans, see the empty R3 board. Opening that board
 * writes no plan. `/my-trips` redirects to `/`
 * for that same traveler unless the URL says `?surface=legacy`. No runtime flag is consulted.
 *
 * This is not `pickActivePlan`. That rule is "the un-finalized plan you were just editing". Home is "the trip
 * you are on or going on", and a finalized upcoming plan is still home.
 *
 * Providers, experts, admins, guests, `/dashboard`, and the post-sign-in role home stay on their existing paths.
 */
import { planDatesAreConfirmed } from "@shared/plan-dates";
import { r3PlanIsPast, r3PlanZone, type PastPlanFacts } from "@/lib/r3-past";
import { machineDayIn } from "@/lib/r3-today";
import { r3SurfaceParam } from "@/lib/r3-surface";

export interface R3HomePlan extends Pick<PastPlanFacts, "id" | "startDate" | "endDate" | "destination" | "timezone" | "datesConfirmedAt" | "datesConfirmed"> {}

function isoDay(raw: string | null | undefined): string | null {
  const day = String(raw ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function datesChosen(plan: R3HomePlan): boolean {
  return planDatesAreConfirmed(plan.datesConfirmedAt ?? plan.datesConfirmed);
}

/** Soonest start, then soonest end. Input order breaks a remaining tie. */
function soonest<T extends R3HomePlan>(plans: readonly T[]): T {
  return [...plans].sort((a, b) => {
    const byStart = (isoDay(a.startDate) ?? "").localeCompare(isoDay(b.startDate) ?? "");
    if (byStart !== 0) return byStart;
    return (isoDay(a.endDate) ?? "").localeCompare(isoDay(b.endDate) ?? "");
  })[0];
}

/**
 * The plan `/` opens, or null when nothing live remains.
 * Active (today falls inside the confirmed window) wins over a later trip. Upcoming is the soonest confirmed
 * start after today. Anything else still live — undated, unconfirmed — keeps the list's own order.
 */
export function r3HomePlanId(plans: readonly R3HomePlan[] | null | undefined, now: Date = new Date(), lastOpenedId: string | null = null): string | null {
  const live = (plans ?? []).filter((p) => typeof p?.id === "string" && p.id.length > 0 && !r3PlanIsPast(p, now));
  if (live.length === 0) return null;
  // board-landing-v2: the logo opens the plan the traveler last had open, while that plan is still live.
  if (lastOpenedId && live.some((p) => p.id === lastOpenedId)) return lastOpenedId;
  const dated = live.filter((p) => datesChosen(p) && isoDay(p.startDate) && isoDay(p.endDate));
  const todayOf = (p: R3HomePlan) => machineDayIn(r3PlanZone(p), now);
  const active = dated.filter((p) => {
    const today = todayOf(p);
    const start = isoDay(p.startDate)!;
    const end = isoDay(p.endDate)!;
    return start <= today && today <= end;
  });
  if (active.length > 0) return soonest(active).id;
  const upcoming = dated.filter((p) => isoDay(p.startDate)! > todayOf(p));
  if (upcoming.length > 0) return soonest(upcoming).id;
  return live[0].id;
}

export interface R3HomeInput {
  onHome: boolean;
  /** `?surface=legacy`, or any `surface` value other than `r3`. The marketing home stays. */
  legacyOptOut: boolean;
  authLoading: boolean;
  signedIn: boolean;
  role: string | null | undefined;
  plans: readonly R3HomePlan[] | null | undefined;
  plansLoading: boolean;
  plansError: boolean;
  now?: Date;
  /** The plan this browser last had open, when it stored one. */
  lastOpenedId?: string | null;
}

export type R3HomeDecision =
  | { kind: "legacy"; reason: "off-home" | "legacy-opt-out" | "guest" | "other-role" | "plans-error" }
  | { kind: "pending"; reason: "auth" | "plans" }
  | { kind: "plan"; tripId: string }
  | { kind: "no-plan" };

/** What `/` does once the session and the plan list have been asked. */
export function r3HomeDecision(input: R3HomeInput): R3HomeDecision {
  if (!input.onHome) return { kind: "legacy", reason: "off-home" };
  if (input.legacyOptOut) return { kind: "legacy", reason: "legacy-opt-out" };
  if (input.authLoading) return { kind: "pending", reason: "auth" };
  if (!input.signedIn) return { kind: "legacy", reason: "guest" };
  if (input.role !== "user") return { kind: "legacy", reason: "other-role" };
  if (input.plansError) return { kind: "legacy", reason: "plans-error" };
  if (input.plansLoading || !Array.isArray(input.plans)) return { kind: "pending", reason: "plans" };
  const tripId = r3HomePlanId(input.plans, input.now ?? new Date(), input.lastOpenedId ?? null);
  if (tripId) return { kind: "plan", tripId };
  return { kind: "no-plan" };
}

/** An open city is the action that mints a plan. A closed city is a waitlist, and writes nothing. */
export function r3EmptyCityChoice(isOpen: boolean): "mint" | "waitlist" {
  return isOpen ? "mint" : "waitlist";
}

/**
 * `/my-trips` for a traveler. `?surface=legacy` is the one URL that keeps the list. A session still
 * loading stays pending so the list does not flash before the redirect.
 */
export function r3MyTripsGoesHome(input: {
  role: string | null | undefined;
  legacyOptOut: boolean;
  authLoading: boolean;
}): "home" | "list" | "pending" {
  if (input.legacyOptOut) return "list";
  if (input.authLoading) return "pending";
  if (input.role === "user") return "home";
  return "list";
}

/**
 * `/plans/past` is the R3 list. `?surface=legacy` and any other explicit `surface` value redirect to the
 * plan list. There is no flag to wait on.
 */
export function r3PastPlansRoute(search: string): "page" | "redirect" {
  const surface = r3SurfaceParam(search);
  if (surface === null || surface === "r3") return "page";
  return "redirect";
}
