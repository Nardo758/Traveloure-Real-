/**
 * The frozen copy of an approved ready-made build (migration 483 part A, `ready_made_trips.live_trip_id`).
 *
 * Buyers read and buy the frozen copy, never the author's working build, so the author can keep editing a live
 * listing without changing what is on sale. The copy is an ordinary trip with NO owner and NO author: no traveler
 * rail and no authoring rail can open or change it. It is made with the purchase copy's own builders, so it carries
 * exactly what a buyer's plan carries: the stops, the confirmed legs, the anchors and the expert-confirmed facts.
 *
 * `live_trip_id` NULL = approved before this existed, or never approved: buyers read the author's build, as before.
 * Nothing is backfilled. The first edit to such a listing freezes the build as it stands, before the edit lands.
 */
import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { itineraryItems, readyMadeTrips, temporalAnchors, transportLegs, trips } from "@shared/schema";
import { stampItemSourceClass } from "@shared/content-tiers";
import { resolveTripTimezone } from "./trip-timezone";
import { resolveMarketSlug } from "./trend-engine/operating-markets";
import { buildClonedItineraryItem, previousItemIds, travelFromOpenCoordinates } from "./itinerary-item-clone";
import { buildClonedAnchor, buildClonedLeg, isCarriedLeg, legFromOpenCoordinates } from "./ready-made-clone-legs";
import { openPointsForItems } from "./routing/plan-legs-engine.service";
import { logger } from "../infrastructure/logger";
import { isBuildContentWrite } from "@shared/ready-made-live-edit";

type FrozenSource = { sourceTripId: string; title: string | null; market: string; durationDays: number };

/** The build a buyer reads and buys: the frozen copy when there is one, else the author's build. */
export function buyerBuildTripId(listing: { liveTripId?: string | null; sourceTripId: string }): string {
  return listing.liveTripId || listing.sourceTripId;
}

/** Make a frozen copy of the build as it stands now. Returns the new trip's id. */
export async function makeFrozenCopy(listing: FrozenSource): Promise<string> {
  const [source] = await db
    .select({ expertTravelerNote: trips.expertTravelerNote, startDate: trips.startDate, endDate: trips.endDate })
    .from(trips)
    .where(eq(trips.id, listing.sourceTripId))
    .limit(1);
  if (!source) throw new Error(`build ${listing.sourceTripId} not found`);
  const trackingNumber = await storage.generateTrackingNumber("TRV");
  // trip-mint-owner-ok: frozen ready-made copy, userId and authorId NULL by design, no owner principal
  const [frozen] = await db
    .insert(trips)
    .values({
      // No owner and no author: nobody's plan and nobody's build. Only the listing points at it.
      userId: null,
      authorId: null,
      title: listing.title ?? "Ready-made",
      destination: listing.market,
      trackingNumber,
      expertTravelerNote: source.expertTravelerNote ?? null,
      timezone: resolveTripTimezone(listing.market),
      marketSlug: resolveMarketSlug(listing.market),
      startDate: source.startDate,
      endDate: source.endDate,
      datesConfirmedAt: null,
      status: "draft",
    } as any)
    .returning();

  try {
    const itemIdMap = new Map<string, string>();
    const sourceItems = await db.select().from(itineraryItems).where(eq(itineraryItems.tripId, listing.sourceTripId));
    const openPoints = sourceItems.length ? await openPointsForItems(listing.sourceTripId, sourceItems) : new Map();
    if (sourceItems.length > 0) {
      const openItemIds = new Set(openPoints.keys());
      const previous = previousItemIds(sourceItems);
      await db.insert(itineraryItems).values(
        sourceItems.map((item) => {
          const id = crypto.randomUUID();
          itemIdMap.set(item.id, id);
          const travelOpen = travelFromOpenCoordinates(item, previous.get(item.id) ?? null, openItemIds);
          return { ...stampItemSourceClass(buildClonedItineraryItem(item, frozen.id, { travelOpen }) as Record<string, unknown>, { fromLocalInput: true }), id } as any;
        }),
      );
    }
    const sourceLegs = (
      await db.select().from(transportLegs).where(and(eq(transportLegs.tripId, listing.sourceTripId), isNull(transportLegs.variantId)))
    ).filter(isCarriedLeg);
    const legs = sourceLegs
      .map((leg) => buildClonedLeg(leg, frozen.id, itemIdMap, legFromOpenCoordinates(leg, openPoints)))
      .filter((leg): leg is NonNullable<typeof leg> => leg !== null);
    if (legs.length > 0) await db.insert(transportLegs).values(legs);

    const anchors = await db.select().from(temporalAnchors).where(eq(temporalAnchors.tripId, listing.sourceTripId));
    if (anchors.length > 0 && source.startDate) {
      const day = String(source.startDate);
      await db.insert(temporalAnchors).values(anchors.map((a) => buildClonedAnchor(a, frozen.id, day, day, itemIdMap, frozen.createdAt)));
    }
    try {
      const { copyConfirmedFactsForClone } = await import("./content-facts/place-facts.service");
      await copyConfirmedFactsForClone({ fromTripId: listing.sourceTripId, toTripId: frozen.id, itemIdMap });
    } catch (err) {
      logger.error({ err, frozenTripId: frozen.id }, "[ready-made] frozen copy: confirmed facts were not copied");
    }
  } catch (err) {
    await discardFrozenCopy(frozen.id);
    throw err;
  }
  return frozen.id;
}

/** Remove a frozen copy that never became the live one (a lost claim or a failed copy). */
export async function discardFrozenCopy(tripId: string): Promise<void> {
  try {
    await db.delete(trips).where(and(eq(trips.id, tripId), isNull(trips.userId), isNull(trips.authorId)));
    const { removeCopiedFactsForPlan } = await import("./content-facts/place-facts.service");
    await removeCopiedFactsForPlan(tripId);
  } catch (err) {
    logger.error({ err, tripId }, "[ready-made] an unused frozen copy was not removed");
  }
}

/**
 * Give an approved listing its frozen copy if it has none. The claim is one conditional statement
 * (`live_trip_id IS NULL`), so two callers freeze once; the loser removes its own copy.
 */
export async function ensureLiveCopy(listing: FrozenSource & { id: string; status: string; liveTripId?: string | null }): Promise<string | null> {
  if (listing.status !== "approved") return null;
  if (listing.liveTripId) return listing.liveTripId;
  const frozenId = await makeFrozenCopy(listing);
  const [claimed] = await db
    .update(readyMadeTrips)
    .set({ liveTripId: frozenId } as any)
    .where(and(eq(readyMadeTrips.id, listing.id), eq(readyMadeTrips.status, "approved"), isNull(readyMadeTrips.liveTripId)))
    .returning({ liveTripId: readyMadeTrips.liveTripId });
  if (claimed) return frozenId;
  await discardFrozenCopy(frozenId);
  const [now] = await db.select({ liveTripId: readyMadeTrips.liveTripId }).from(readyMadeTrips).where(eq(readyMadeTrips.id, listing.id)).limit(1);
  return now?.liveTripId ?? null;
}

/** The two calls an approval makes, held on one object so a route test can stand in for them without a database. */
export const liveCopy = { make: makeFrozenCopy, discard: discardFrozenCopy };

/** The trip a mutating request is about, from its path. Null when the path names none. */
async function tripIdForWrite(path: string): Promise<string | null> {
  const trip = /^\/api\/trips\/([^/]+)\/.+/.exec(path);
  if (trip) return decodeURIComponent(trip[1]);
  const leg = /^\/api\/transport-legs\/([^/]+)\//.exec(path);
  if (leg) {
    const [row] = await db.select({ tripId: transportLegs.tripId }).from(transportLegs).where(eq(transportLegs.id, decodeURIComponent(leg[1]))).limit(1);
    return row?.tripId ?? null;
  }
  const item = /^\/api\/itinerary-items\/([^/]+)\//.exec(path);
  if (item) {
    const [row] = await db.select({ tripId: itineraryItems.tripId }).from(itineraryItems).where(eq(itineraryItems.id, decodeURIComponent(item[1]))).limit(1);
    return row?.tripId ?? null;
  }
  return null;
}

/**
 * Express hook for an AUTHOR's writes to their own build. It grants nothing and refuses nothing: every route keeps
 * its own gate. When the session user authors the trip and its listing is live, what is on sale is frozen BEFORE the
 * route runs, and the edit is marked for review only after the route answers with a success.
 */
export function liveBuildEditHook(getUserId: (req: any) => string | null | undefined, afterMarked?: (listingId: string) => Promise<unknown>) {
  return async (req: any, res: any, next: () => void) => {
    try {
      if (!isBuildContentWrite(req.method, req.path)) return next();
      const userId = getUserId(req);
      if (!userId) return next();
      const tripId = await tripIdForWrite(req.path);
      if (!tripId) return next();
      const [listing] = await db
        .select()
        .from(readyMadeTrips)
        .where(and(eq(readyMadeTrips.sourceTripId, tripId), eq(readyMadeTrips.authorId, userId), eq(readyMadeTrips.status, "approved")))
        .limit(1);
      if (!listing) return next();
      await ensureLiveCopy(listing as any);
      res.on("finish", () => {
        if (res.statusCode >= 400) return;
        void db
          .update(readyMadeTrips)
          .set({ editReviewStatus: "pending", editSubmittedAt: new Date(), updatedAt: new Date() } as any)
          .where(and(eq(readyMadeTrips.id, listing.id), eq(readyMadeTrips.status, "approved")))
          // Light review: the caller's hook decides whether this edit goes on sale at once. Never awaited by the request.
          .then(() => afterMarked?.(listing.id))
          .catch((err: unknown) => logger.error({ err, tripId }, "[ready-made] live edit was not marked for review"));
      });
    } catch (err) {
      logger.error({ err, path: req.path }, "[ready-made] live edit hook failed");
    }
    next();
  };
}
