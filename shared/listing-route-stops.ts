/**
 * WHAT A ROUTE-STOPS SAVE ACTUALLY DID (P0-2).
 *
 * `PUT /api/provider/services/:id/route-points` has two outcomes, and they are not the same fact:
 *
 *   APPLIED  - the replace-list wrote the live rows, and the response carries them.
 *   STAGED   - adding a route to an APPROVED listing is an identity edit (CLAUDE.md 23, ruling 112
 *              Q8), so the stops wait in `pending_changes` under the reserved `__routePoints` key.
 *              The live listing is UNCHANGED, and the response says so: `editReview.status` is
 *              "pending" and `routePoints` is the live row's list, which is still EMPTY.
 *
 * The map authoring surface read neither field. Every 200 was treated as applied, so a staged save
 * reported "Route - autosaved" (a claim the server had just contradicted) and then re-seeded the
 * editor from the live, empty list, erasing the stops the provider had typed.
 *
 * This is the ONE reader of that distinction, so a surface cannot restate it and drift from what
 * the route returns. The staged message itself stays the SERVER's own sentence; the copy below is
 * only what to say when the response carried none.
 */

/** The reserved `pending_changes` key the staged stops wait under, named once. */
export const ROUTE_STOPS_STAGED_KEY = "routePoints";

/** The response envelope a staged save carries. Composed by the route, read by the surface. */
export function routeStopsReviewEnvelope(): { status: "pending"; stagedKeys: string[] } {
  return { status: "pending", stagedKeys: [ROUTE_STOPS_STAGED_KEY] };
}

/**
 * True when the save was STAGED for review rather than applied to the live listing.
 *
 * Read off the response body, never inferred from the status code: both outcomes are a 200, which
 * is correct (nothing failed), and the difference is what the body says happened.
 */
export function routeStopsWentToReview(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const review = (body as { editReview?: unknown }).editReview;
  if (!review || typeof review !== "object") return false;
  return (review as { status?: unknown }).status === "pending";
}

/**
 * The live rows a save returned, or null when the body carried none.
 *
 * null means NOT STATED, which is why it is not an empty array: an empty array is the live list of
 * a listing with no stops, and a staged save returns exactly that while the typed stops survive in
 * review. A caller must not treat "the body said nothing" as "the listing has no stops".
 */
export function routeStopsFromSaveResult(body: unknown, field: "routePoints" | "pickupRoutePoints"): unknown[] | null {
  if (!body || typeof body !== "object") return null;
  const rows = (body as Record<string, unknown>)[field];
  return Array.isArray(rows) ? rows : null;
}

export const ROUTE_STOPS_COPY = {
  /** Toast title for a staged save. The provider must know their live listing did not change. */
  reviewTitle: "Route sent for review",
  /** Used only when the response carried no message of its own. */
  reviewFallback: "Your live listing is unchanged while this route waits for review.",
  /** The status line while staged stops sit in review, in place of the autosaved claim. */
  reviewStatus: "Route waiting for review",
} as const;
