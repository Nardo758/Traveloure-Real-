/**
 * Optimize is refused outright on a bought ready-made plan (Leon, Dec 11 2026: a ready-made comes complete).
 * ONE predicate and ONE answer for every Optimize rail: the free preview (GET and POST), the pay rail, and the run
 * rails (create and generate). A plan is a bought ready-made when a `ready_made_purchases` row names it as its copy.
 */
import { eq } from "drizzle-orm";
import { db } from "../db";
import { readyMadePurchases } from "@shared/schema";
import { readyMadeOptimizeRefusalBody } from "@shared/ready-made-extras";

export async function isBoughtReadyMadePlan(tripId: string | null | undefined): Promise<boolean> {
  if (!tripId) return false;
  const [row] = await db
    .select({ id: readyMadePurchases.id })
    .from(readyMadePurchases)
    .where(eq(readyMadePurchases.cloneTripId, tripId))
    .limit(1);
  return !!row;
}

/** The refusal body, or null when the plan is not a bought ready-made. Status is always 409. */
export async function readyMadeOptimizeRefusal(
  tripId: string | null | undefined,
): Promise<{ code: string; error: string; message: string } | null> {
  return readyMadeOptimizeRefusalBody(await isBoughtReadyMadePlan(tripId));
}
