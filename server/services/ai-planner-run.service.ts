/**
 * The adaptive AI planner's paid run, its undo and the plan's area anchor (Leon, Dec 11 2026; Part 3A).
 *
 * What the run decides lives in shared/ai-planner-run.ts (pure). This file reads the plan and the candidates,
 * takes the payment claim, writes the stops and remembers enough to undo.
 *
 * Money: the price is the one flat `concierge:ai_task` band and nothing else. No amount, price or user id is read
 * from a request. A Trip Pass run and a free re-run make no PaymentIntent. A paid run is ONE row in
 * `plan_proposals` (status `run_pending`), claimed before the Stripe call and flipped to `run_applied` by one
 * atomic conditional, so a retry or a double click applies once.
 *
 * Source stamping: `itinerary_items.source_kind` and `source_label` are written HERE and by nothing else.
 */
import { and, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { cityNeighborhoods, dmoExtractedPlaces, dmoRawContent, dmoSources, itineraryItems, planProposals, providerServices, trips } from "@shared/schema";
import {
  AI_PLANNER_RUN_APPLIED,
  AI_PLANNER_RUN_PENDING,
  AI_PLANNER_RUN_UNDONE,
  AI_PLANNER_UNDO_SECONDS,
  plannerDiff,
  resolvePlannerRunBasis,
  undoWindowOpen,
  type PlannerCandidate,
  type PlannerDiff,
  type PlannerRunBasis,
  type PlannerRunRecord,
  additionRow,
  planCityOf,
  neighborhoodInPlanCity,
  planRunFromSources as planFromSources,
  type CandidateSources,
} from "@shared/ai-planner-run";
import { anchorCentre, type LogisticsPoint } from "@shared/stop-logistics";
import type { AiPlannerLevel } from "@shared/plan-state";
import { logger } from "../infrastructure/logger";
import { loadAiPlannerContext } from "./ai-planner-preview.service";

const MEAL_WORDS = /\b(restaurant|dinner|lunch|brunch|breakfast|dining|food|cafe|caf\u00e9|bar|izakaya|ramen|sushi|bistro|eatery|tasting)\b/i;

function pointOf(lat: unknown, lng: unknown): LogisticsPoint | null {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return null;
  return { lat: a, lng: b };
}

const cityOf = planCityOf;

/** Our catalog: live listings with a place to go to, then our own checked local picks. */
export async function loadCatalogCandidates(destination: string): Promise<PlannerCandidate[]> {
  const city = cityOf(destination);
  if (!city) return [];
  const { optimizerCatalogLivenessWhere } = await import("./optimizer-baseline.service");
  const { notRideListingSql } = await import("./ride-listings");
  const listings = await db
    .select({ id: providerServices.id, name: providerServices.serviceName, type: providerServices.serviceType, lat: providerServices.latitude, lng: providerServices.longitude, location: providerServices.location })
    .from(providerServices)
    .where(and(
      optimizerCatalogLivenessWhere(destination),
      inArray(providerServices.deliveryMethod, ["in_person", "hybrid"]),
      isNotNull(providerServices.latitude),
      isNotNull(providerServices.longitude),
      or(isNull(providerServices.bookingMode), sql`${providerServices.bookingMode} <> 'hidden'`),
      notRideListingSql(providerServices.id),
    ))
    .limit(100);
  const out: PlannerCandidate[] = listings.map((l) => ({
    key: `listing:${l.id}`,
    title: l.name,
    kind: MEAL_WORDS.test(`${l.name} ${l.type ?? ""}`) ? "meal" : "stop",
    point: pointOf(l.lat, l.lng),
    sourceKind: "catalog",
    locationName: l.location && l.location !== "Unknown" ? l.location : null,
    providerServiceId: l.id,
  }));
  try {
    const { travelPulseService } = await import("./travelpulse.service");
    const gems = await travelPulseService.getDraftEligibleGems(city, 60);
    for (const g of gems as any[]) {
      out.push({
        key: `gem:${g.id}`,
        title: String(g.placeName ?? ""),
        kind: MEAL_WORDS.test(`${g.placeType ?? ""}`) ? "meal" : "stop",
        point: pointOf(g.latitude, g.longitude),
        sourceKind: "catalog",
        locationName: g.neighborhood ?? null,
      });
    }
  } catch (err) {
    logger.warn({ err, city }, "[ai-planner-run] local picks not read; the run goes on without them");
  }
  return out;
}

/** Sites we index: places taken from a published guide, with the guide's source named. */
export async function loadIndexedCandidates(destination: string): Promise<PlannerCandidate[]> {
  const city = cityOf(destination);
  if (!city) return [];
  const rows = await db
    .select({ id: dmoExtractedPlaces.id, name: dmoExtractedPlaces.name, lat: dmoExtractedPlaces.latitude, lng: dmoExtractedPlaces.longitude, site: dmoSources.name, type: dmoRawContent.contentType })
    .from(dmoExtractedPlaces)
    .innerJoin(dmoRawContent, eq(dmoExtractedPlaces.dmoContentId, dmoRawContent.id))
    .innerJoin(dmoSources, eq(dmoRawContent.sourceId, dmoSources.id))
    .where(and(ilike(dmoRawContent.city, city), inArray(dmoRawContent.status, ["published", "expert_enriched"])))
    .orderBy(dmoExtractedPlaces.dmoContentId, dmoExtractedPlaces.position)
    .limit(150);
  return rows.map((r) => ({
    key: `indexed:${r.id}`,
    title: r.name,
    kind: MEAL_WORDS.test(`${r.name} ${r.type ?? ""}`) ? "meal" : "stop",
    point: pointOf(r.lat, r.lng),
    sourceKind: "indexed",
    site: r.site,
  }));
}

/**
 * Google, last and only when our own sources left a slot open. One gated search per kind of gap, through the
 * existing Places text search (billing cap applies; no photo is requested or kept). A result with no coordinates
 * comes back with `point: null` and the planner skips it.
 */
export async function loadGoogleCandidates(destination: string, need: { stops: number; meals: number }): Promise<PlannerCandidate[]> {
  const city = cityOf(destination);
  if (!city || (need.stops <= 0 && need.meals <= 0)) return [];
  const { searchWorkspacePlaces } = await import("./maps-billing/places-text-search");
  const out: PlannerCandidate[] = [];
  const push = (rows: any[], kind: "stop" | "meal") => {
    for (const r of rows) out.push({ key: `google:${r.placeId}`, title: String(r.name ?? ""), kind, point: pointOf(r.location?.lat, r.location?.lng), sourceKind: "google", locationName: r.address ?? null });
  };
  if (need.stops > 0) push(await searchWorkspacePlaces(`things to do in ${destination}`, null, 15), "stop");
  if (need.meals > 0) push(await searchWorkspacePlaces(`restaurants in ${destination}`, "restaurant", 15), "meal");
  return out;
}

export const LIVE_CANDIDATE_SOURCES: CandidateSources = { catalog: loadCatalogCandidates, indexed: loadIndexedCandidates, google: loadGoogleCandidates };
const logSourceFailure = (source: string, err: unknown) => logger.warn({ err, source }, "[ai-planner-run] a stop source could not be read; treated as empty");

// ---- The run ----

export type RunOutcome =
  | { ok: true; replay: boolean; runId: string; level: AiPlannerLevel; basis: PlannerRunBasis; chargedCents: number; diff: PlannerDiff; undo: { runId: string; expiresAt: string; seconds: number } }
  | { ok: false; reason: "not_found" | "ready_made" | "no_level" | "dates_needed" | "nothing_to_do" | "run_not_found" | "payment_not_complete" }
  | { ok: false; reason: "payment_required"; runId: string; amountCents: number; clientSecret: string | null; paymentIntentId: string };

function outcomeFromRow(row: typeof planProposals.$inferSelect, replay: boolean): RunOutcome {
  const rec = row.proposal as PlannerRunRecord;
  const appliedAt = row.appliedAt ?? new Date();
  return {
    ok: true,
    replay,
    runId: row.id,
    level: rec.level,
    basis: rec.basis,
    chargedCents: row.chargedAmountCents ?? 0,
    diff: rec.diff,
    undo: { runId: row.id, expiresAt: new Date(appliedAt.getTime() + AI_PLANNER_UNDO_SECONDS * 1000).toISOString(), seconds: AI_PLANNER_UNDO_SECONDS },
  };
}

/** When this plan last had a PAID run applied. An undone run still counts: undo returns no money. */
export async function lastPaidRunAt(tripId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: planProposals.appliedAt })
    .from(planProposals)
    .where(and(eq(planProposals.tripId, tripId), inArray(planProposals.status, [AI_PLANNER_RUN_APPLIED, AI_PLANNER_RUN_UNDONE]), eq(planProposals.chargeBasis, "paid"), isNotNull(planProposals.appliedAt)))
    .orderBy(desc(planProposals.appliedAt))
    .limit(1);
  return row?.at ?? null;
}

async function pendingRun(tripId: string, runId?: string | null) {
  const [row] = await db
    .select()
    .from(planProposals)
    .where(and(eq(planProposals.tripId, tripId), eq(planProposals.status, AI_PLANNER_RUN_PENDING), ...(runId ? [eq(planProposals.id, runId)] : [])))
    .orderBy(desc(planProposals.createdAt))
    .limit(1);
  return row;
}

/**
 * Run the planner on a plan. `userId` is the session user; `runId` names a run this plan already started paying
 * for. Nothing else comes from the caller.
 */
export async function runAiPlanner(params: { tripId: string; userId: string; runId?: string | null }, sources: CandidateSources = LIVE_CANDIDATE_SOURCES): Promise<RunOutcome> {
  const { tripId, userId } = params;
  if (params.runId) {
    const [named] = await db.select().from(planProposals).where(and(eq(planProposals.id, params.runId), eq(planProposals.tripId, tripId))).limit(1);
    if (!named || (named.status !== AI_PLANNER_RUN_PENDING && named.status !== AI_PLANNER_RUN_APPLIED && named.status !== AI_PLANNER_RUN_UNDONE)) return { ok: false, reason: "run_not_found" };
    // A retry of a run that already applied answers that run. It never applies or charges twice.
    if (named.status !== AI_PLANNER_RUN_PENDING) return outcomeFromRow(named, true);
  }

  // One run at a time per plan: a double click waits here, then finds the slots already filled.
  return await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ai-planner-run:" + tripId}))`);

    const ctx = await loadAiPlannerContext(tripId);
    if (!ctx.ok) return { ok: false as const, reason: ctx.reason };
    const level = ctx.state.level;
    if (!level) return { ok: false as const, reason: "no_level" as const };
    if (!ctx.preview.datesChosen && level !== "optimize") return { ok: false as const, reason: "dates_needed" as const };

    const centre = anchorCentre(ctx.anchors)?.point ?? null;
    const plan = await planFromSources({ level, destination: ctx.trip.destination, stops: ctx.stops, days: ctx.state.days, centre }, sources, logSourceFailure);
    if (plan.additions.length === 0 && plan.moves.length === 0) return { ok: false as const, reason: "nothing_to_do" as const };

    const { resolveAiTaskChargeCents, createProposalChargeIntent, stampProposalPaymentIntent, verifyProposalPayment, ledgerProposalCharge } = await import("./proposal-charge.service");
    const { coversAction } = await import("./trip-entitlement.service");
    const covered = await coversAction(tripId, "ai_task");
    const rerunFrom = covered ? null : await lastPaidRunAt(tripId);

    // A payment this plan already started is re-used, never doubled.
    let pending = covered ? undefined : await pendingRun(tripId, params.runId);
    let paid: { amountCents: number; paymentIntentId: string } | null = null;
    if (pending?.stripePaymentIntentId) {
      const v = await verifyProposalPayment({ paymentIntentId: pending.stripePaymentIntentId, proposalId: pending.id });
      if (v.ok) paid = { amountCents: v.amountCents, paymentIntentId: pending.stripePaymentIntentId };
    }
    const basis = resolvePlannerRunBasis({ coveredByTripPass: covered, lastPaidRunAt: rerunFrom, now: new Date(), paymentSucceeded: paid != null });

    if (!basis.run) {
      if (params.runId && pending?.stripePaymentIntentId) {
        // They came back with a run whose payment has not gone through. Hand the same payment back.
        const { retrieveProposalPaymentIntent } = await import("./proposal-charge.service");
        const pi = await retrieveProposalPaymentIntent(pending.stripePaymentIntentId);
        return { ok: false as const, reason: "payment_required" as const, runId: pending.id, amountCents: pi.amount, clientSecret: pi.client_secret, paymentIntentId: pi.id };
      }
      const amountCents = await resolveAiTaskChargeCents();
      if (!pending) {
        // The claim: the row exists, marked, before Stripe is called.
        [pending] = await db
          .insert(planProposals)
          .values({ tripId, status: AI_PLANNER_RUN_PENDING, question: null, proposal: { planner: true, level } as any, chargeClaimedAt: new Date() })
          .returning();
      }
      const { stripePaymentService } = await import("./stripe-payment.service");
      const customerId = (await stripePaymentService.getOrCreateCustomer(userId)) ?? undefined;
      // Keyed on the run id, so a retry is handed the same PaymentIntent.
      const pi = await createProposalChargeIntent({ proposalId: pending.id, tripId, userId, amountCents, customerId });
      await stampProposalPaymentIntent(pending.id, pi.id);
      return { ok: false as const, reason: "payment_required" as const, runId: pending.id, amountCents: pi.amount, clientSecret: pi.client_secret, paymentIntentId: pi.id };
    }

    // Write the stops.
    const [{ nextSort }] = await tx
      .select({ nextSort: sql<number>`COALESCE(MAX(${itineraryItems.sortOrder}), 0) + 1` })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId));
    const inserted = plan.additions.length
      ? await tx.insert(itineraryItems).values(plan.additions.map((a, i) => additionRow(tripId, a, Number(nextSort ?? 1) + i) as any)).returning({ id: itineraryItems.id })
      : [];
    const addedIds = inserted.map((r) => r.id);
    const movedBack: Array<{ itemId: string; startTime: string }> = [];
    for (const m of plan.moves) {
      const [moved] = await tx
        .update(itineraryItems)
        .set({ startTime: m.toStartTime, updatedAt: new Date() })
        .where(and(eq(itineraryItems.id, m.itemId), eq(itineraryItems.tripId, tripId), eq(itineraryItems.startTime, m.fromStartTime)))
        .returning({ id: itineraryItems.id });
      if (moved) movedBack.push({ itemId: m.itemId, startTime: m.fromStartTime });
    }

    const diff = plannerDiff({ plan, addedIds, stopsBefore: ctx.stops });
    const record: PlannerRunRecord = { planner: true, level, state: ctx.state.state, basis: basis.basis, diff, snapshot: { moved: movedBack } };
    const now = new Date();
    const set = { status: AI_PLANNER_RUN_APPLIED, appliedAt: now, appliedItemIds: addedIds, chargeBasis: basis.basis === "paid" ? "paid" : basis.basis, chargedAmountCents: basis.basis === "paid" ? paid!.amountCents : null, proposal: record as any };
    let row: typeof planProposals.$inferSelect | undefined;
    if (basis.basis === "paid") {
      // The transition is the guard: only a pending run becomes an applied one.
      [row] = await tx.update(planProposals).set(set).where(and(eq(planProposals.id, pending!.id), eq(planProposals.tripId, tripId), eq(planProposals.status, AI_PLANNER_RUN_PENDING))).returning();
      if (!row) throw new Error("ai-planner-run: the paid run was applied by another request");
    } else {
      [row] = await tx.insert(planProposals).values({ tripId, question: null, ...set }).returning();
    }

    // Records of the charge. Neither may break the run it records.
    const runId = row.id;
    queueMicrotask(async () => {
      try {
        const { recordAiTaskToll } = await import("./fee-ledger.service");
        if (basis.basis === "paid") {
          await ledgerProposalCharge({ paymentIntentId: paid!.paymentIntentId, amountCents: paid!.amountCents, proposalId: runId, tripId, userId });
          await recordAiTaskToll({ proposalId: runId, tripId, actor: userId, basis: "paid", amountCents: paid!.amountCents, paymentIntentId: paid!.paymentIntentId });
        } else if (basis.basis === "trip_pass") {
          await recordAiTaskToll({ proposalId: runId, tripId, actor: userId, basis: "trip_pass" });
        }
      } catch (err) {
        logger.error({ err, runId, tripId }, "[ai-planner-run] the run applied but its charge record did not write");
      }
    });
    logger.info({ tripId, runId, level, basis: basis.basis, added: addedIds.length, moved: movedBack.length }, "[ai-planner-run] applied");
    return outcomeFromRow(row, false);
  });
}

// ---- Undo ----

export type UndoOutcome =
  | { ok: true; replay: boolean; runId: string; removed: number; movedBack: number; refunded: false }
  | { ok: false; reason: "not_found" | "ready_made" | "run_not_found" | "expired" };

/** Put the board back as it was before a run. Open for 10 seconds. Returns no money. */
export async function undoAiPlannerRun(params: { tripId: string; runId: string }): Promise<UndoOutcome> {
  const { tripId, runId } = params;
  const { readyMadeProvenanceForTrip } = await import("./ready-made-provenance.service");
  if (await readyMadeProvenanceForTrip(tripId)) return { ok: false, reason: "ready_made" };
  // The statement is the guard: an applied run, still inside its window, becomes an undone one, once.
  const [claimed] = await db
    .update(planProposals)
    .set({ status: AI_PLANNER_RUN_UNDONE, discardedAt: new Date() })
    .where(and(
      eq(planProposals.id, runId),
      eq(planProposals.tripId, tripId),
      eq(planProposals.status, AI_PLANNER_RUN_APPLIED),
      sql`${planProposals.appliedAt} > NOW() - make_interval(secs => ${AI_PLANNER_UNDO_SECONDS})`,
    ))
    .returning();
  if (!claimed) {
    const [row] = await db.select().from(planProposals).where(and(eq(planProposals.id, runId), eq(planProposals.tripId, tripId))).limit(1);
    if (!row || (row.status !== AI_PLANNER_RUN_APPLIED && row.status !== AI_PLANNER_RUN_UNDONE)) return { ok: false, reason: "run_not_found" };
    if (row.status === AI_PLANNER_RUN_UNDONE) return { ok: true, replay: true, runId, removed: 0, movedBack: 0, refunded: false };
    return { ok: false, reason: "expired" };
  }
  const rec = claimed.proposal as PlannerRunRecord;
  const { storage } = await import("../storage");
  let removed = 0;
  for (const id of claimed.appliedItemIds ?? []) {
    // Only a stop this run added, still on this plan. The item writer also clears the legs that touch it.
    const [own] = await db.select({ id: itineraryItems.id }).from(itineraryItems).where(and(eq(itineraryItems.id, id), eq(itineraryItems.tripId, tripId), isNotNull(itineraryItems.sourceKind))).limit(1);
    if (!own) continue;
    await storage.deleteItineraryItem(id, { actorType: "system" as any, actorId: null });
    removed += 1;
  }
  let movedBack = 0;
  for (const m of rec?.snapshot?.moved ?? []) {
    const [back] = await db.update(itineraryItems).set({ startTime: m.startTime, updatedAt: new Date() }).where(and(eq(itineraryItems.id, m.itemId), eq(itineraryItems.tripId, tripId))).returning({ id: itineraryItems.id });
    if (back) movedBack += 1;
  }
  logger.info({ tripId, runId, removed, movedBack }, "[ai-planner-run] undone; no refund, the free re-run window stays open");
  return { ok: true, replay: false, runId, removed, movedBack, refunded: false };
}

export { undoWindowOpen };

// ---- The area anchor ----

export type AreaAnchorOutcome = { ok: true; anchorNeighborhoodId: string | null; label: string | null } | { ok: false; reason: "not_found" | "ready_made" | "unknown_neighborhood" | "other_city" };

/** Set or clear the neighborhood a plan is built around. The one writer of `trips.anchor_neighborhood_id`. */
export async function setTripAreaAnchor(params: { tripId: string; neighborhoodId: string | null }): Promise<AreaAnchorOutcome> {
  const [trip] = await db.select({ id: trips.id, destination: trips.destination }).from(trips).where(eq(trips.id, params.tripId)).limit(1);
  if (!trip) return { ok: false, reason: "not_found" };
  const { readyMadeProvenanceForTrip } = await import("./ready-made-provenance.service");
  if (await readyMadeProvenanceForTrip(params.tripId)) return { ok: false, reason: "ready_made" };
  let label: string | null = null;
  if (params.neighborhoodId != null) {
    const [n] = await db.select({ id: cityNeighborhoods.id, city: cityNeighborhoods.city, name: cityNeighborhoods.name }).from(cityNeighborhoods).where(eq(cityNeighborhoods.id, params.neighborhoodId)).limit(1);
    if (!n) return { ok: false, reason: "unknown_neighborhood" };
    if (!neighborhoodInPlanCity(n.city, trip.destination)) return { ok: false, reason: "other_city" };
    label = n.name;
  }
  await db.update(trips).set({ anchorNeighborhoodId: params.neighborhoodId, updatedAt: new Date() }).where(eq(trips.id, params.tripId));
  return { ok: true, anchorNeighborhoodId: params.neighborhoodId, label };
}
