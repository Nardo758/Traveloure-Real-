/**
 * travelerHome() — where a traveler belongs after sign-in or an old console URL.
 *
 * The source of "last opened" is the existing plan list: an explicit `?tripId` or the tab's
 * `trip-context` id, otherwise the most recently updated plan (`trips.updatedAt`). Finality is not
 * a reason to hide the board the traveler was last on. No new column or storage is introduced.
 */
import { boundTripId, byMostRecentlyUpdated, type ActivePlanRow } from "./active-plan";
import { getTripContext } from "./trip-context";

export const TRAVELER_START_HREF = "/?start=1";

/** The one answer. Pure, so the sign-in, credits and confirmation paths cannot drift. */
export function travelerHome(
  plans: readonly (ActivePlanRow & { id: string })[] | null | undefined,
  bound: string | null | undefined = null,
): string {
  const rows = plans ?? [];
  const plan = (bound ? rows.find((p) => p.id === bound) : null) ?? byMostRecentlyUpdated(rows)[0] ?? null;
  return plan ? `/plans/${encodeURIComponent(plan.id)}?surface=r3` : TRAVELER_START_HREF;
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
  return travelerHome(plans, boundTripId(window.location.search, getTripContext().tripId));
}
