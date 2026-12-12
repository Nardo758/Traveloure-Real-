/**
 * Days come from the day list and the listing's duration follows (Leon, Dec 11 2026).
 *
 * When the author puts a stop on a day past the listing's stored length, the length grows to that day. It only ever
 * grows here; "Add a day" and "Remove this day" are the listing PATCH (`durationDays`), which refuses to remove a day
 * that still holds a stop. Best-effort: this never fails the stop save that called it.
 */
import { and, eq, lt, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { readyMadeTrips } from "@shared/schema";
import { READY_MADE_MAX_DAYS } from "@shared/ready-made-stop-rules";

/** Is this a day number the listing's length may grow to? Pure. */
export function dayCountMayFollow(dayNumber: unknown): dayNumber is number {
  return typeof dayNumber === "number" && Number.isInteger(dayNumber) && dayNumber >= 1 && dayNumber <= READY_MADE_MAX_DAYS;
}

export async function followBuildDayCount(tripId: string, dayNumber: unknown): Promise<void> {
  if (!dayCountMayFollow(dayNumber)) return;
  try {
    // A live listing's length is held with the rest of the edit (migration 483 part A): buyers keep the approved
    // length until the edit is approved. `jsonb_set` on the stored held changes, in one statement.
    await db
      .update(readyMadeTrips)
      .set({
        pendingChanges: sql`jsonb_set(COALESCE(${readyMadeTrips.pendingChanges}, '{}'::jsonb), '{durationDays}', to_jsonb(${dayNumber}::int))`,
        editReviewStatus: "pending",
        editSubmittedAt: new Date(),
        updatedAt: new Date(),
      } as any)
      .where(and(
        eq(readyMadeTrips.sourceTripId, tripId),
        eq(readyMadeTrips.status, "approved"),
        sql`COALESCE((${readyMadeTrips.pendingChanges}->>'durationDays')::int, ${readyMadeTrips.durationDays}) < ${dayNumber}`,
      ));
    await db
      .update(readyMadeTrips)
      .set({ durationDays: dayNumber, updatedAt: new Date() } as any)
      .where(and(eq(readyMadeTrips.sourceTripId, tripId), ne(readyMadeTrips.status, "approved"), lt(readyMadeTrips.durationDays, dayNumber)));
  } catch (err) {
    console.error("[ready-made] day count follow error:", err);
  }
}
