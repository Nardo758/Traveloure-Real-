/**
 * travelerHome() — where a traveler belongs after sign-in or an old console URL.
 *
 * Order: bound plan (`?tripId` then the tab's `trip-context`), the stored last-opened id when it
 * is in the account's list, then the most recently updated plan (`trips.updatedAt`), else null.
 * Finality is not a reason to hide the board the traveler was last on. No column or migration.
 */
import { boundTripId, byMostRecentlyUpdated, type ActivePlanRow } from "./active-plan";
import { getTripContext } from "./trip-context";

export const TRAVELER_START_HREF = "/?start=1";
export const LAST_OPENED_PLAN_KEY = "traveloure.lastOpenedPlanId";

/** The one answer. Pure, so the sign-in, credits and confirmation paths cannot drift. */
export function travelerHome(
  plans: readonly (ActivePlanRow & { id: string })[] | null | undefined,
  bound: string | null | undefined = null,
  lastOpenedId: string | null | undefined = null,
): string {
  const rows = plans ?? [];
  const boundPlan = bound ? rows.find((p) => p.id === bound) : null;
  const lastOpened = lastOpenedId ? rows.find((p) => p.id === lastOpenedId) : null;
  const plan = boundPlan ?? lastOpened ?? byMostRecentlyUpdated(rows)[0] ?? null;
  return plan ? `/plans/${encodeURIComponent(plan.id)}?surface=r3` : TRAVELER_START_HREF;
}

/** The plan id a travelerHome() path names, or null for `/?start=1`. */
export function travelerHomePlanId(path: string | null | undefined): string | null {
  if (!path) return null;
  const match = /^\/plans\/([^?]+)/.exec(path);
  return match ? decodeURIComponent(match[1]) : null;
}

/** True for `/`, `/login` and `/signup`: the doors where a traveler asks to be taken home. */
export function isTravelerEntryPath(path: string | null | undefined): boolean {
  if (!path) return true;
  const bare = path.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
  return bare === "/" || bare === "/login" || bare === "/signup";
}

/**
 * The post-sign-in read. It uses the same `/api/trips` query every sign-in surface already warms;
 * a failed or empty read is honestly the start-plan home, never the old console.
 */
export async function fetchTravelerHomePath(): Promise<string> {
  let plans: Array<ActivePlanRow & { id: string }> = [];
  try {
    const response = await fetch("/api/trips", { credentials: "same-origin" });
    if (response.ok) {
      const body = await response.json();
      if (Array.isArray(body)) plans = body;
    }
  } catch {
    /* no plan read: the honest fallback is the start-plan home */
  }
  let lastOpenedId: string | null = null;
  try {
    lastOpenedId = window.localStorage.getItem(LAST_OPENED_PLAN_KEY);
  } catch {
    /* blocked storage: the updated-time fallback still answers */
  }
  return travelerHome(plans, boundTripId(window.location.search, getTripContext().tripId), lastOpenedId);
}
