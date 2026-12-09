/**
 * The ONE writer of `plan_share_links` (migration 475, ledger `2026-12-08-plan-share-rsvp`).
 *
 * A link is 32 random bytes (base64url, 43 chars) stored PLAIN so the owner can copy it again
 * (Decision D4). At most ONE live row per plan, enforced by the `uq_plan_share_links_live_trip`
 * partial unique index; a reset revokes the live row and inserts a new one in ONE transaction
 * (the migration-388 pattern), so the old URL is dead the moment the reset commits.
 *
 * Effective expiry is READ-TIME (design section 3.3, `shared/plan-share.ts`): confirmed dates die at
 * 00:00 of the day after `end_date` in the plan's own zone; unconfirmed dates die 90 days after
 * `created_at`. No job and no stored expiry, so extending the trip extends the link.
 *
 * The token is a live read grant. It is never logged, never written to `funnel_events`, and only
 * reaches the owner in the state response. Refusals are the same 404 as a missing plan: a foreign
 * plan, a hidden occasion, a ready-made authoring trip and an unclaimed guest plan are indistinguishable.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { experienceTypes, planShareLinks, trips } from "@shared/schema";
import { isSharablePlan, mintPlanShareToken, planShareExpiresAt } from "@shared/plan-share";
import { trackFunnelEvent } from "../utils/funnelTracker";

export class PlanShareRefusal extends Error {
  constructor(
    public status: number,
    public code: string,
    message = "Not found",
  ) {
    super(message);
  }
}

type TripRow = typeof trips.$inferSelect;
type LinkRow = typeof planShareLinks.$inferSelect;
/** A drizzle db handle or a transaction handle; both expose the query builders used here. */
type Executor = any;

export interface PlanShareLinkState {
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  rsvpClosed: boolean;
  /** The owner's public link. The token lives inside it; no separate token field is ever returned. */
  url: string | null;
}

function notFound(): PlanShareRefusal {
  return new PlanShareRefusal(404, "not_found", "Not found");
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The plan plus its occasion's visibility, in one read. Missing rows and refused plans are the same 404. */
async function loadShareableTrip(tx: Executor, tripId: string): Promise<{ trip: TripRow; hiddenOccasion: boolean }> {
  const [row] = await tx
    .select({ trip: trips, defaultVisibility: experienceTypes.defaultVisibility })
    .from(trips)
    .leftJoin(experienceTypes, eq(trips.occasionSlug, experienceTypes.slug))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!row) throw notFound();
  const hiddenOccasion = row.defaultVisibility === "hidden";
  if (!isSharablePlan({ userId: row.trip.userId, hiddenOccasion })) throw notFound();
  return { trip: row.trip, hiddenOccasion };
}

function expiryFor(trip: TripRow, link: LinkRow | null): Date | null {
  if (!link) return null;
  return planShareExpiresAt({
    createdAt: link.createdAt as any,
    endDate: trip.endDate as any,
    datesConfirmedAt: trip.datesConfirmedAt as any,
    timezone: trip.timezone,
  });
}

function isLiveAt(trip: TripRow, link: LinkRow | null, now: Date): link is LinkRow {
  if (!link || link.revokedAt) return false;
  const expiresAt = expiryFor(trip, link);
  // An unnameable expiry (junk dates) is not a live grant: fail closed rather than mint a dead URL.
  return !!expiresAt && expiresAt.getTime() > now.getTime();
}

function stateFor(trip: TripRow, link: LinkRow | null, now: Date): PlanShareLinkState {
  const active = isLiveAt(trip, link, now);
  const expiresAt = expiryFor(trip, link);
  return {
    active,
    createdAt: iso(link?.createdAt),
    expiresAt: iso(expiresAt),
    rsvpClosed: !!link?.rsvpClosedAt,
    url: active && link ? `/plan-share/${link.token}` : null,
  };
}

async function liveLink(tx: Executor, tripId: string): Promise<LinkRow | null> {
  const [row] = await tx
    .select()
    .from(planShareLinks)
    .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)))
    .orderBy(desc(planShareLinks.createdAt))
    .limit(1);
  return row ?? null;
}

async function revokeLive(tx: Executor, tripId: string): Promise<number> {
  const revoked = await tx
    .update(planShareLinks)
    .set({ revokedAt: sql`NOW()` as any })
    .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)))
    .returning({ id: planShareLinks.id });
  return revoked.length;
}

async function insertLink(tx: Executor, tripId: string, userId: string, now: Date): Promise<LinkRow> {
  const [row] = await tx
    .insert(planShareLinks)
    .values({
      tripId,
      createdBy: userId,
      token: mintPlanShareToken(),
      createdAt: now,
    })
    .returning();
  return row;
}

/** The owner's current state. Never a separate token; the URL carries it, owner only. */
export async function getLinkState(tripId: string, _userId: string, now = new Date()): Promise<PlanShareLinkState> {
  const { trip } = await loadShareableTrip(db, tripId);
  return stateFor(trip, await liveLink(db, tripId), now);
}

/**
 * Turn the link on. Idempotent: a live, unexpired link is returned unchanged (201 only when a new row
 * is minted). An expired live row is revoked first, so the partial unique index never sees two live rows.
 */
export async function enableLink(
  tripId: string,
  userId: string,
  now = new Date(),
): Promise<{ state: PlanShareLinkState; created: boolean }> {
  const result = await db.transaction(async (tx) => {
    // Serialize two enablers on the same plan; the partial unique index is the second guard.
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip: shareable } = await loadShareableTrip(tx, tripId);
    const live = await liveLink(tx, tripId);
    if (isLiveAt(shareable, live, now)) return { state: stateFor(shareable, live, now), created: false };
    if (live) await revokeLive(tx, tripId);
    const created = await insertLink(tx, tripId, userId, now);
    return { state: stateFor(shareable, created, now), created: true };
  });
  if (result.created) {
    // The plan id only. The token is a live read grant and is NEVER written to funnel_events.
    await trackFunnelEvent({
      userId,
      tripId,
      eventType: "plan_share_link_enabled",
      funnelStage: "T7",
      eventData: { planId: tripId },
    });
  }
  return result;
}

/** Revoke the live link and mint a new one in ONE transaction. The old URL is 404 as soon as this commits. */
export async function resetLink(tripId: string, userId: string, now = new Date()): Promise<{ state: PlanShareLinkState }> {
  const state = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip } = await loadShareableTrip(tx, tripId);
    await revokeLive(tx, tripId);
    const created = await insertLink(tx, tripId, userId, now);
    return stateFor(trip, created, now);
  });
  return { state };
}

/** Turn the link off. Idempotent: nothing live means nothing changes and the old URL stays dead. */
export async function disableLink(tripId: string, _userId: string): Promise<{ revoked: boolean }> {
  const revoked = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    await loadShareableTrip(tx, tripId);
    return (await revokeLive(tx, tripId)) > 0;
  });
  return { revoked };
}

/** Close or reopen replies on the live link. Mutates `rsvp_closed_at` on the same row; no new link is minted. */
export async function setRsvpClosed(
  tripId: string,
  _userId: string,
  closed: boolean,
  now = new Date(),
): Promise<{ state: PlanShareLinkState }> {
  const state = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip } = await loadShareableTrip(tx, tripId);
    const live = await liveLink(tx, tripId);
    if (!live || !isLiveAt(trip, live, now)) throw notFound();
    const [updated] = await tx
      .update(planShareLinks)
      .set({ rsvpClosedAt: closed ? (sql`NOW()` as any) : null })
      .where(eq(planShareLinks.id, live.id))
      .returning();
    return stateFor(trip, updated, now);
  });
  return { state };
}
