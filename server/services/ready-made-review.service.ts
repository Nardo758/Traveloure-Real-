/**
 * Review levels, putting an edit on sale, the monthly check and the pause (board-ready-made-builder round 2,
 * sections 5 to 7; migration 483 parts A to C). The rules are pure and live in `shared/ready-made-review-level.ts`;
 * this file reads the rows and writes the outcomes, each through one conditional statement.
 */
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { itineraryItems, readyMadePurchases, readyMadeTrips } from "@shared/schema";
import { publicRecordNeverSayHits } from "@shared/banned-copy";
import { authorDraftView, readPendingChanges } from "@shared/ready-made-live-edit";
import {
  evaluateReviewLevel, lightEditRefusal, recheckStep,
  type LightEditRefusal, type RecheckAction, type ReviewLevelResult,
} from "@shared/ready-made-review-level";
import { countItemKindsForTrip } from "./item-kind-counts.service";
import { buyerBuildTripId, liveCopy } from "./ready-made-live-copy.service";
import { logger } from "../infrastructure/logger";

type Row = typeof readyMadeTrips.$inferSelect;
type Line = { requirement: string; message: string };
/** The publish gate, passed in by the caller: it lives beside the routes, which import this file. */
export type GateFn = (listing: any) => Promise<{ missing: Line[]; standard: { blocks: Line[] } }>;

/** The store card's "what's inside" counts for a build. Read at an approval, never at page read. */
export async function readyMadeInsideCounts(sourceTripId: string) {
  const typeRows = await db
    .select({ itemType: itineraryItems.itemType, count: sql<number>`count(*)::int` })
    .from(itineraryItems)
    .where(eq(itineraryItems.tripId, sourceTripId))
    .groupBy(itineraryItems.itemType);
  const dayRows = await db
    .select({ dayNumber: itineraryItems.dayNumber })
    .from(itineraryItems)
    .where(eq(itineraryItems.tripId, sourceTripId))
    .groupBy(itineraryItems.dayNumber);
  // Each item is counted by kind with its booking's status, so a closed booking is never counted as included.
  const byKind = await countItemKindsForTrip(sourceTripId);
  return {
    days: dayRows.length,
    items: typeRows.reduce((sum, r) => sum + r.count, 0),
    byType: Object.fromEntries(typeRows.map((r) => [r.itemType ?? "activity", r.count])),
    byKind,
    snapshotAt: new Date().toISOString(),
  };
}

/** One expert's review level, derived from their approvals, sales, concerns, refunds and unfixed monthly checks. */
export async function loadReviewLevel(authorId: string, now = new Date()): Promise<ReviewLevelResult> {
  const listings = await db
    .select({ id: readyMadeTrips.id, status: readyMadeTrips.status, reviewedAt: readyMadeTrips.reviewedAt, recheckFailedAt: readyMadeTrips.recheckFailedAt })
    .from(readyMadeTrips)
    .where(eq(readyMadeTrips.authorId, authorId));
  const ids = listings.map((l) => l.id);
  const purchases = ids.length
    ? await db
        .select({ status: readyMadePurchases.status, disputeStatus: readyMadePurchases.disputeStatus, disputeOutcome: readyMadePurchases.disputeOutcome, disputeResolvedAt: readyMadePurchases.disputeResolvedAt })
        .from(readyMadePurchases)
        .where(inArray(readyMadePurchases.readyMadeTripId, ids))
    : [];
  return evaluateReviewLevel({
    approvals: listings.filter((l) => l.status === "approved").map((l) => ({ reviewedAt: l.reviewedAt })),
    salesCount: purchases.filter((p) => p.status === "paid" || p.status === "cloned").length,
    upheldAt: purchases.filter((p) => p.disputeOutcome === "upheld" && p.disputeResolvedAt).map((p) => p.disputeResolvedAt as Date),
    // A refund our team gave on a concern. Rows resolved before `dispute_outcome` existed are read by their status.
    qualityRefundAt: purchases.filter((p) => p.disputeStatus === "resolved_refunded" && p.disputeResolvedAt).map((p) => p.disputeResolvedAt as Date),
    recheckFailedAt: listings.filter((l) => l.recheckFailedAt).map((l) => l.recheckFailedAt as Date),
    now,
  });
}

/**
 * Put an edit to a live listing on sale: the held fields, a new frozen copy and the cleared edit state in ONE
 * conditional statement, so buyers see the old version or the new one and never a mix. An edit saved after the
 * caller read it (a later `edit_submitted_at`) matches nothing. The caller has already run the gate. Also clears a
 * monthly-check warning, and the pause when `clearPause` is set. The copy that was on sale is kept: a purchase paid a
 * moment ago may still be copying from it.
 */
export async function promoteLiveEdit(row: Row, opts: { reviewedBy: string | null; afterCheck: boolean; clearPause: boolean }): Promise<Row | null> {
  const draft = authorDraftView(row as Record<string, any>);
  const insideCounts = await readyMadeInsideCounts(row.sourceTripId);
  const liveTripId = await liveCopy.make({ sourceTripId: row.sourceTripId, title: draft.title, market: draft.market, durationDays: draft.durationDays });
  const [updated] = await db
    .update(readyMadeTrips)
    .set({
      ...(readPendingChanges(row.pendingChanges) ?? {}),
      liveTripId,
      insideCounts,
      pendingChanges: null,
      editReviewStatus: opts.afterCheck ? "after_check" : null,
      editSubmittedAt: opts.afterCheck ? new Date() : null,
      rejectionReason: null,
      recheckWarnedAt: null,
      ...(opts.clearPause ? { pausedAt: null, pausedReason: null, active: true } : {}),
      ...(opts.reviewedBy ? { reviewedAt: new Date(), reviewedBy: opts.reviewedBy } : {}),
      updatedAt: new Date(),
    } as any)
    .where(and(
      eq(readyMadeTrips.id, row.id),
      eq(readyMadeTrips.status, "approved"),
      eq(readyMadeTrips.editReviewStatus, "pending"),
      sql`${readyMadeTrips.editSubmittedAt} IS NOT DISTINCT FROM ${row.editSubmittedAt}`,
      opts.clearPause ? sql`true` : isNull(readyMadeTrips.pausedAt),
    ))
    .returning();
  if (!updated) {
    await liveCopy.discard(liveTripId);
    return null;
  }
  return updated;
}

async function buildTextHits(row: Row): Promise<number> {
  const draft = authorDraftView(row as Record<string, any>);
  const dayText = await db
    .select({ title: itineraryItems.title, description: itineraryItems.description, expertNote: itineraryItems.expertNote })
    .from(itineraryItems)
    .where(eq(itineraryItems.tripId, row.sourceTripId));
  return publicRecordNeverSayHits(draft.title, draft.planTypeCustom, draft.bestSeason, ...dayText.flatMap((d) => [d.title, d.description, d.expertNote])).length;
}

/** Why this pending edit cannot go on sale at once under light review, or null when it can. Reads, never writes. */
export async function lightRefusalFor(row: Row, gate: GateFn): Promise<LightEditRefusal | null> {
  const level = await loadReviewLevel(row.authorId);
  if (level.level !== "light") return "full_review";
  const { missing } = await gate(authorDraftView(row as Record<string, any>));
  return lightEditRefusal({
    level: level.level,
    blockCount: missing.length,
    pendingChanges: readPendingChanges(row.pendingChanges),
    textHits: missing.length ? 0 : await buildTextHits(row),
    paused: !!row.pausedAt,
  });
}

/**
 * LIGHT REVIEW (R90): a pending edit by an expert on light review that passes every block and the minimum score goes
 * on sale at once and is queued for our after-check. Anything else stays pending for our team. Never throws: a miss
 * leaves the edit waiting, which is the safe outcome.
 */
export async function tryLightPublish(listingId: string, gate: GateFn): Promise<{ published: boolean; reason: LightEditRefusal | "not_pending" | "raced" | "error" | null }> {
  try {
    const [row] = await db.select().from(readyMadeTrips).where(eq(readyMadeTrips.id, listingId)).limit(1);
    if (!row || row.status !== "approved" || row.editReviewStatus !== "pending") return { published: false, reason: "not_pending" };
    const refusal = await lightRefusalFor(row, gate);
    if (refusal) return { published: false, reason: refusal };
    const updated = await promoteLiveEdit(row, { reviewedBy: null, afterCheck: true, clearPause: false });
    return updated ? { published: true, reason: null } : { published: false, reason: "raced" };
  } catch (err) {
    logger.error({ err, listingId }, "[ready-made] light review publish failed; the edit stays pending");
    return { published: false, reason: "error" };
  }
}

/**
 * "Ask to go back on sale" (R103) on a paused listing: the gate runs on the author's draft. A block refuses it with
 * the lines. A pass goes back on sale at once under light review, and into our queue under full review.
 */
export async function askBackOnSale(row: Row, gate: GateFn): Promise<{ outcome: "refused"; missing: Line[] } | { outcome: "back_on_sale" | "queued" | "raced" }> {
  const { missing } = await gate(authorDraftView(row as Record<string, any>));
  if (missing.length > 0) return { outcome: "refused", missing };
  // The request is an edit waiting for review, whether or not a field changed: the paused version is what failed.
  const [pending] = await db
    .update(readyMadeTrips)
    .set({ editReviewStatus: "pending", editSubmittedAt: new Date(), updatedAt: new Date() } as any)
    .where(and(eq(readyMadeTrips.id, row.id), eq(readyMadeTrips.status, "approved"), isNotNull(readyMadeTrips.pausedAt)))
    .returning();
  if (!pending) return { outcome: "raced" };
  const level = await loadReviewLevel(row.authorId);
  const refusal = lightEditRefusal({
    level: level.level, blockCount: 0, pendingChanges: readPendingChanges(pending.pendingChanges), textHits: await buildTextHits(pending), paused: false,
  });
  if (refusal) return { outcome: "queued" };
  const updated = await promoteLiveEdit(pending, { reviewedBy: null, afterCheck: true, clearPause: true });
  return { outcome: updated ? "back_on_sale" : "queued" };
}

/** The lines the monthly check reads: a stop that now starts after closing on every weekday. */
export function recheckFailures<T extends Line>(blocks: ReadonlyArray<T>): T[] {
  return blocks.filter((b) => b.requirement === "after_closing");
}

/** The version ON SALE, as the gate reads it: the live row over the frozen copy. */
export function onSaleVersion(row: Row) {
  return { ...row, sourceTripId: buyerBuildTripId(row) };
}

/**
 * THE MONTHLY CHECK. For every listing on sale, the stored official and person-checked hours are read again against
 * the version on sale (no live Google hours). The step is the pure `recheckStep`; each outcome is one conditional
 * statement, so a second run the same day changes nothing. A pause hides the listing (`active = false`) and keeps
 * `recheck_failed_at`; plans already bought are never read or written here.
 */
export async function runReadyMadeRecheck(gate: GateFn, now = new Date()): Promise<Record<RecheckAction | "checked" | "errors", number>> {
  const tally = { checked: 0, none: 0, warn: 0, pause: 0, clear: 0, errors: 0 };
  const rows = await db
    .select()
    .from(readyMadeTrips)
    .where(and(eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.active, true), isNull(readyMadeTrips.pausedAt)));
  for (const row of rows) {
    try {
      const { standard } = await gate(onSaleVersion(row));
      const action = recheckStep({
        failing: recheckFailures(standard.blocks).length > 0,
        warnedAt: row.recheckWarnedAt,
        pausedAt: row.pausedAt,
        editWaitingOnUs: row.editReviewStatus === "pending",
        now,
      });
      tally.checked += 1;
      const mine = and(eq(readyMadeTrips.id, row.id), eq(readyMadeTrips.status, "approved"), isNull(readyMadeTrips.pausedAt));
      if (action === "warn") {
        await db.update(readyMadeTrips).set({ recheckWarnedAt: now } as any).where(and(mine, isNull(readyMadeTrips.recheckWarnedAt)));
      } else if (action === "pause") {
        await db
          .update(readyMadeTrips)
          .set({ pausedAt: now, pausedReason: "recheck_unfixed", recheckFailedAt: now, active: false, updatedAt: now } as any)
          .where(and(mine, isNotNull(readyMadeTrips.recheckWarnedAt)));
      } else if (action === "clear") {
        await db.update(readyMadeTrips).set({ recheckWarnedAt: null } as any).where(mine);
      }
      tally[action] += 1;
    } catch (err) {
      tally.errors += 1;
      logger.error({ err, listingId: row.id }, "[ready-made] monthly check failed for one listing");
    }
  }
  return tally;
}
