/**
 * Optimization Routes
 *
 * G3 + G4: Free heuristic preview + payment-gated full LLM optimization.
 *
 * POST /api/optimization-preview
 *   Runs smart-sequencing scoring only (no AI calls). Returns an instant
 *   estimate of potential improvement plus the complexity-tiered fee.
 *   Visible to authenticated and guest users (no auth required).
 *
 * POST /api/optimization-payments
 *   Validates the trip/tier, checks the 24-hour free-rerun window, and
 *   creates a Stripe PaymentIntent for the optimization fee.
 *   Requires authentication.
 */

import { openSetSlotsForRun } from "../services/version-options.service";
import { versionPerOptionEnabled } from "../config/version-options.config";
import { Router } from "express";
import { z } from "zod";
import { cancelOwnOptimizationIntent, reuseOrCreateOptimizationIntent } from "../services/optimization-intent.service";
import { coversAction, tripPassRunsStatus } from "../services/trip-entitlement.service";
import { getUserId } from "../utils/auth";
import { db } from "../db";
import { itineraryComparisons, users, trips, userExperiences, experienceTypes, platformRevenue, coordinationFeeCredits, cartItems } from "@shared/schema";
import { OPTIMIZER_RUN_REFUND_REASON } from "@shared/optimizer-run-refund";
import { eq, and, sql } from "drizzle-orm";
import { isAuthenticated } from "../replit_integrations/auth";
import { requireVerifiedEmail } from "../services/verified-email-action-gate";
import { optimizerFreeRetimes } from "../config/optimizer-retimes.config";
import { complexityTier } from "../services/smart-sequencing.service";
import {
  computeOptimizationPreviewHeuristic,
  legacyPreviewExtrapolation,
  type OptimizationPreviewResult,
} from "../services/optimization-preview.service";
import { authorizeTripLogistics } from "../utils/trip-logistics-auth";
import { AI_PLANNER_AREA_NOT_IN_CITY_MESSAGE, AI_PLANNER_DATES_NEEDED_MESSAGE, AI_PLANNER_NOTHING_TO_DO_MESSAGE, AI_PLANNER_OWNER_ONLY_MESSAGE, AI_PLANNER_UNDO_EXPIRED_MESSAGE } from "@shared/ai-planner-run";
import { getOptimizeRunFee, isEventOptimizer } from "../services/optimization-fee.service";
import { revenueTrackingService } from "../services/revenue-tracking.service";
import { stripePaymentService } from "../services/stripe-payment.service";
import { loadTripOptimizerInputs } from "../services/optimizer-baseline.service";
import { baselineItemsToAnchorStops } from "../services/anchor-candidates";
import { placeCustomPinBeforeCharge } from "../services/custom-pin-place";
import type { NamedStop } from "../services/anchor-candidates-map";
import type { CustomPinPlacement, ResolvedCustomPin } from "@shared/custom-location-pin";
import { loadLegCoverage, loadOptimizerFindings } from "../services/optimizer-lead.service";
import { buildTripPreviewResponse } from "../services/optimization-preview-trip.service";
import { readyMadeOptimizeRefusal } from "../services/ready-made-optimize-refusal";
import { loadAiPlannerPreview } from "../services/ai-planner-preview.service";
import Stripe from "stripe";
import { getStripeSecretKey } from "../utils/stripe-key";
import { waitlistPurchaseDecisionFor } from "../services/waitlist-purchase-gate";
import { TRAVELER_WAITLIST, TRAVELER_WAITLIST_MESSAGE } from "@shared/launch-signup";

const router = Router();

const stripe = new Stripe(getStripeSecretKey() || "", {
  apiVersion: "2024-12-18.acacia" as any,
});

// §15: deterministic per-target-per-day idempotency key, shared by BOTH optimization-fee
// charge paths below (the saved-card one-click path and the Elements/sheet path) so they
// can't drift apart (MONEY_MAP F-3). A double-click on either path can't double-charge.
function buildOptimizationFeeIdempotencyKey(
  userId: string,
  target: string | number | undefined | null,
): string {
  return `opt-fee-${userId}-${target}-${new Date().toISOString().slice(0, 10)}`;
}

/**
 * POST /api/optimization-preview
 * Body: { items: [{serviceType, price?, duration?, dayNumber?}[]], eventType?, travelers? }
 * Returns heuristic estimate + fee — no LLM, no auth required.
 */
// R297 (decision-maker ruling, Oct 4, 2026): SESSION-GATED, like every other plan route. The rail
// had no sign-in requirement — a pre-existing gap the free-re-run removal exposed (its only session
// read was that check). It computes findings over a plan's items, so it carries plan READ access: a
// signed-in caller, and when the body names a plan (`tripId`), the same read gate the trip-addressed
// GET below runs.
router.post("/api/optimization-preview", isAuthenticated, async (req, res) => {
  try {
    const { items = [], eventType, travelers = 1 } = req.body;
    const userId = getUserId(req)!;
    // The plan the body NAMES (a read target, never an actor — the actor is the session, §14).
    const namedTripId = typeof req.body?.tripId === "string" && req.body.tripId ? req.body.tripId : null;
    if (namedTripId) {
      // Computes a preview from the body's items; persists nothing (F1 Phase 0).
      const denied = await authorizeTripLogistics(namedTripId, userId, "POST /api/optimization-preview", { requireWriteAccess: false });
      if (denied) return res.status(denied.status).json({ error: denied.message });
      // A bought ready-made comes complete: Optimize is refused outright, on every rail.
      const complete = await readyMadeOptimizeRefusal(namedTripId);
      if (complete) return res.status(409).json(complete);
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "items array is required" });
    }
    // Security-audit finding 15 (2026-09-01): `items` had no ceiling (the rail was then unauthenticated) —
    // CPU amplification behind only the IP limiter and the 10 MB body cap. Capped at the
    // platform's own itinerary-list ceiling (MAX_GENERATED_LIST_ITEMS = 100,
    // utils/generated-itinerary.ts) — no real plan exceeds it.
    if (items.length > 100) {
      return res.status(400).json({ error: "items array is too large (max 100)" });
    }

    // The cart's body-shaped ADAPTER: a cart row has no day number and no duration of its own,
    // so both are synthesised here. The SCORING that follows is the shared heuristic
    // (optimization-preview.service.ts) — one implementation, two callers (§18 rule 1); the GET
    // entry below feeds it real trip columns instead.
    const normalizedItems = items.map((it: any, i: number) => ({
      serviceType: it.serviceType || it.type || it.category || "sightseeing",
      price: it.price ?? 0,
      duration: it.duration ?? 90,
      dayNumber: it.dayNumber ?? Math.floor(i / 3) + 1,
    }));

    // `minItems: 1` preserves this endpoint's pre-existing contract verbatim — a one-item cart
    // has always received a scored body here, and this lane changes no existing surface.
    const preview = computeOptimizationPreviewHeuristic(
      normalizedItems,
      Number(travelers) || 1,
      eventType,
      { minItems: 1 },
    );
    if (!preview.computable) {
      return res.status(400).json({ error: preview.reason });
    }
    const metrics = preview.metrics;
    const tier = complexityTier(eventType);
    const { priceCents, currency, isDisabled, creditTowardCoordination } = await getOptimizeRunFee(eventType, tier);

    // The three EXTRAPOLATED numbers this endpoint has always returned (a flat percentage of the
    // score gap — not a measured saving). Segregated in the service so the boundary is visible;
    // the trip-addressed entry below deliberately does not emit them (§13).
    const { estimatedSavingsPct, estimatedCostDelta, estimatedScheduleTighteningPct } =
      legacyPreviewExtrapolation(preview);

    // R-ac (step 6): the unlimited 24-hour full re-run is retired — another full run is paid, or
    // covered by a Trip Pass up to its cap. `freeRerun` stays on the payload, always false, so older
    // clients read "not free" rather than an absent key.
    const freeRerun = false;

    return res.json({
      estimatedSavingsPct,
      estimatedCostDelta,
      estimatedScheduleTighteningPct,
      currentScore: preview.currentScore,
      complexityTier: tier,
      feeCents: isDisabled ? 0 : priceCents,
      currency,
      freeRerun,
      aiDisabled: isDisabled,
      creditTowardCoordination, // Phase 2: Event branch optimizers credit toward coordination fee
      metrics: {
        balanceScore: Math.round(metrics.balanceScore),
        wellnessScore: Math.round(metrics.wellnessScore),
        paceScore: Math.round(metrics.paceScore),
        diversityScore: Math.round(metrics.diversityScore),
      },
    });
  } catch (err: any) {
    console.error("[optimization-preview] error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/trips/:tripId/ai-planner/preview
 *
 * The adaptive AI planner's free pre-pay preview (Leon, Dec 11 2026). A read: no model call, no paid lookup, no
 * charge, no Stripe object. It returns the plan's state, what a run keeps, adds and checks, where added stops come
 * from, and the one flat price from the admin fee config (0 under a Trip Pass). The plan is read from the record;
 * nothing is taken from the caller but the id. A bought ready-made plan is 409.
 *
 * Gate: the people who may rewrite the plan's stops (owner or a write-status advisor), since that is what a run does.
 */
router.get("/api/trips/:tripId/ai-planner/preview", isAuthenticated, async (req, res) => {
  try {
    const tripId = String(req.params.tripId ?? "").trim();
    const userId = getUserId(req);
    const denied = await authorizeTripLogistics(tripId, userId, "GET /api/trips/:tripId/ai-planner/preview", { requireWriteAccess: true });
    if (denied) return res.status(denied.status).json({ error: denied.message });
    const result = await loadAiPlannerPreview(tripId);
    if (!result.ok) {
      if (result.reason === "ready_made") return res.status(409).json({ error: "ready_made_plan" });
      return res.status(404).json({ error: "not_found" });
    }
    return res.json(result.preview);
  } catch (err) {
    console.error("[ai-planner-preview] error:", err);
    return res.status(500).json({ error: "preview_failed" });
  }
});

/** The run and undo bodies name a run and nothing else. No amount, price or user is ever read from a request. */
const aiPlannerRunBody = z.object({ runId: z.string().min(1).max(64).optional() }).strict();
const aiPlannerUndoBody = z.object({ runId: z.string().min(1).max(64) }).strict();
const aiPlannerAreaBody = z.object({ neighborhoodId: z.string().min(1).max(64).nullable() }).strict();

/** The plan's owner. A run is paid for, so only the person who owns the plan starts or undoes one. */
async function aiPlannerOwnerGate(tripId: string, userId: string | undefined | null, route: string): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const denied = await authorizeTripLogistics(tripId, userId, route, { requireWriteAccess: true });
  if (denied) return { status: denied.status, body: { error: denied.message } };
  const [owner] = await db.select({ userId: trips.userId }).from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!owner) return { status: 404, body: { error: "not_found" } };
  if (owner.userId !== userId) return { status: 403, body: { error: "owner_only", message: AI_PLANNER_OWNER_ONLY_MESSAGE } };
  return null;
}

/**
 * POST /api/trips/:tripId/ai-planner/run
 *
 * The adaptive AI planner's paid run (Leon, Dec 11 2026). One flat price from the admin fee config
 * (`concierge:ai_task`) at every level; nothing to pay under a Trip Pass or inside the 24 hours after a paid run.
 * The plan, the level and the price are read from the record. The body may name a run this plan already started
 * paying for, and nothing else.
 *
 *   200  the run applied: `{ runId, level, basis, chargedCents, diff: { added, moved, removed, kept }, undo }`
 *   402  payment needed: `{ runId, amountCents, clientSecret, paymentIntentId }`. Pay, then call again with `runId`.
 *   409  a bought ready-made plan, nothing to do, or dates not set.
 */
router.post("/api/trips/:tripId/ai-planner/run", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
  try {
    const tripId = String(req.params.tripId ?? "").trim();
    const userId = getUserId(req)!;
    const gate = await aiPlannerOwnerGate(tripId, userId, "POST /api/trips/:tripId/ai-planner/run");
    if (gate) return res.status(gate.status).json(gate.body);
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    const parsed = aiPlannerRunBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_body" });
    const { runAiPlanner } = await import("../services/ai-planner-run.service");
    const out = await runAiPlanner({ tripId, userId, runId: parsed.data.runId ?? null });
    if (out.ok) return res.json(out);
    switch (out.reason) {
      case "payment_required":
        return res.status(402).json({ error: "payment_required", runId: out.runId, amountCents: out.amountCents, clientSecret: out.clientSecret, paymentIntentId: out.paymentIntentId });
      case "ready_made":
        return res.status(409).json({ error: "ready_made_plan" });
      case "nothing_to_do":
        return res.status(409).json({ error: "nothing_to_do", message: AI_PLANNER_NOTHING_TO_DO_MESSAGE });
      case "dates_needed":
        return res.status(409).json({ error: "dates_needed", message: AI_PLANNER_DATES_NEEDED_MESSAGE });
      case "no_level":
        return res.status(409).json({ error: "nothing_to_do", message: AI_PLANNER_NOTHING_TO_DO_MESSAGE });
      default:
        return res.status(404).json({ error: out.reason });
    }
  } catch (err) {
    console.error("[ai-planner-run] error:", err);
    return res.status(500).json({ error: "run_failed" });
  }
});

/**
 * POST /api/trips/:tripId/ai-planner/undo
 *
 * Puts the board back as it was before a run, for 10 seconds after it. No refund is made and the 24 hour free
 * re-run stays open. After 10 seconds: 409 with a plain message. A bought ready-made plan: 409.
 */
router.post("/api/trips/:tripId/ai-planner/undo", isAuthenticated, async (req, res) => {
  try {
    const tripId = String(req.params.tripId ?? "").trim();
    const userId = getUserId(req);
    const gate = await aiPlannerOwnerGate(tripId, userId, "POST /api/trips/:tripId/ai-planner/undo");
    if (gate) return res.status(gate.status).json(gate.body);
    const parsed = aiPlannerUndoBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_body" });
    const { undoAiPlannerRun } = await import("../services/ai-planner-run.service");
    const out = await undoAiPlannerRun({ tripId, runId: parsed.data.runId });
    if (out.ok) return res.json(out);
    if (out.reason === "ready_made") return res.status(409).json({ error: "ready_made_plan" });
    if (out.reason === "expired") return res.status(409).json({ error: "undo_expired", message: AI_PLANNER_UNDO_EXPIRED_MESSAGE });
    return res.status(404).json({ error: out.reason });
  } catch (err) {
    console.error("[ai-planner-undo] error:", err);
    return res.status(500).json({ error: "undo_failed" });
  }
});

/**
 * PUT /api/trips/:tripId/ai-planner/area-anchor
 *
 * Sets or clears the neighborhood a plan is built around. The id must be a neighborhood in the plan's own city;
 * anything else is refused. The one way `trips.anchor_neighborhood_id` is written.
 */
router.put("/api/trips/:tripId/ai-planner/area-anchor", isAuthenticated, async (req, res) => {
  try {
    const tripId = String(req.params.tripId ?? "").trim();
    const userId = getUserId(req);
    const gate = await aiPlannerOwnerGate(tripId, userId, "PUT /api/trips/:tripId/ai-planner/area-anchor");
    if (gate) return res.status(gate.status).json(gate.body);
    const parsed = aiPlannerAreaBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_body" });
    const { setTripAreaAnchor } = await import("../services/ai-planner-run.service");
    const out = await setTripAreaAnchor({ tripId, neighborhoodId: parsed.data.neighborhoodId });
    if (out.ok) return res.json(out);
    if (out.reason === "ready_made") return res.status(409).json({ error: "ready_made_plan" });
    if (out.reason === "not_found") return res.status(404).json({ error: "not_found" });
    return res.status(400).json({ error: out.reason, message: AI_PLANNER_AREA_NOT_IN_CITY_MESSAGE });
  } catch (err) {
    console.error("[ai-planner-area-anchor] error:", err);
    return res.status(500).json({ error: "area_anchor_failed" });
  }
});

/**
 * GET /api/optimization-preview?tripId=…
 *
 * THE TRIP-ADDRESSED ENTRY (ledger `2026-09-05-optimize-preview-on-slip`; CLAUDE.md Locked
 * Decision 41 (d)). The slip already has a trip; the server already holds its items. So the
 * slip sends an id and NOTHING else — no item list, no prices, no day numbers. That is the §14
 * read posture applied here: what a preview scores is read from the record, never accepted from
 * the caller, so a crafted body cannot make a plan look worse (or better) than it is.
 *
 * The read-set is `loadTripOptimizerInputs` — the SINGLE expression of the optimizer contract
 * (`in_planning` + `ready_for_checkout` are re-plannable; `purchased` is an immovable
 * constraint; `with_expert` is never read). Using it is the point: the preview and the paid run
 * must be looking at the same plan, or the preview describes a run that will not happen.
 *
 * NO FEE IS RETURNED HERE. The fee has one home for this surface — `GET /api/optimization-fee`
 * below — and a second copy on this response would be a second authority for the same number
 * (§18 rule 1). NO PAYMENT IS CREATED, NO CHARGE IS MADE and no Stripe object is touched: this
 * endpoint is the "see it before you pay" half of the ruling.
 *
 * Gate: `authorizeTripLogistics` — owner ‖ assigned advisor ‖ trip author ‖ admin, the same
 * principal set the plan-reading surfaces use.
 */
router.get("/api/optimization-preview", isAuthenticated, async (req, res) => {
  try {
    const tripId = typeof req.query.tripId === "string" ? req.query.tripId.trim() : "";
    if (!tripId) {
      return res.status(400).json({
        error: "trip_required",
        message: "Provide tripId to preview a plan.",
      });
    }

    // §14 (reads): the actor is the SESSION user. An owner id on the query string is not read.
    const userId = getUserId(req);
    const denied = await authorizeTripLogistics(tripId, userId, "GET /api/optimization-preview");
    if (denied) return res.status(denied.status).json({ error: denied.message });
    // A bought ready-made comes complete: Optimize is refused outright, on every rail.
    const complete = await readyMadeOptimizeRefusal(tripId);
    if (complete) return res.status(409).json(complete);

    // QA round 3 PR 5: every part is read through `buildTripPreviewResponse`, which names a part it cannot read in
    // `notChecked` and still answers (§13 — never a 500 for a plan the preview cannot fully read).
    return res.json(await buildTripPreviewResponse(tripId));
  } catch (err: any) {
    console.error("[optimization-preview:trip] error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/optimization-fee
 * Lightweight fee lookup for a trip or experience. No items required.
 * Auth required (to verify ownership and resolve the correct fee).
 * Returns the same fee shape as the preview endpoint.
 */
router.get("/api/optimization-fee", isAuthenticated, async (req, res) => {
  try {
    const { tripId, userExperienceId } = req.query as { tripId?: string; userExperienceId?: string };

    if (!tripId && !userExperienceId) {
      return res.status(400).json({
        error: "target_required",
        message: "Provide tripId or userExperienceId to determine optimization fee.",
      });
    }

    const userId = getUserId(req)!;
    const { eventType: dbEventType, ownerId } = await resolveTargetFromDb(tripId, userExperienceId);
    if (ownerId === undefined) {
      return res.status(404).json({ error: "Target trip or experience not found" });
    }
    if (ownerId !== userId) {
      return res.status(403).json({ error: "Not authorized to view this resource" });
    }

    const tier = complexityTier(dbEventType);
    const fee = await getOptimizeRunFee(dbEventType, tier);

    // Ruling `2026-08-29-trip-pass`, read-side (ledger `2026-09-05-optimize-preview-on-slip`):
    // coverage is SERVER truth, decided by the SAME `coversAction` predicate the charge path
    // uses — the client never infers it. Until this lane, a covered traveler learned they would
    // not be charged only AFTER pressing Optimize, from the response's `coveredByTripPass`; a
    // surface that shows the fee before the press must be able to say the same thing at the same
    // moment, or it states a price the platform will not charge. `false` here means "no active
    // pass covers this run", which is exactly what the charge path will decide.
    const coveredByTripPass = tripId ? await coversAction(String(tripId), "optimizer_run") : false;
    // R-ac (step 6): the pass's run allowance on this trip, for "N runs left" (absent ⇒ no pass).
    const tripPassRuns = tripId ? await tripPassRunsStatus(String(tripId)) : null;

    return res.json({
      complexityTier: tier,
      feeCents: fee.isDisabled ? 0 : fee.priceCents,
      currency: fee.currency,
      creditTowardCoordination: fee.creditTowardCoordination,
      aiDisabled: fee.isDisabled,
      coveredByTripPass,
      freeRetimesPerVersion: optimizerFreeRetimes(),
      ...(tripPassRuns ? { tripPassRuns } : {}),
    });
  } catch (err: any) {
    console.error("[optimization-fee] error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/optimization-payments
 * Creates a Stripe PaymentIntent for the optimization fee.
 * Auth required. Returns { clientSecret, paymentIntentId, feeCents, freeRerun }.
 */
/** Resolve event-type slug AND owner user ID from DB for a given trip or experience. */
async function resolveTargetFromDb(
  tripId: string | undefined,
  userExperienceId: string | undefined
): Promise<{ eventType: string | undefined; ownerId: string | undefined }> {
  if (tripId) {
    const [row] = await db
      .select({ eventType: trips.eventType, ownerId: trips.userId })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);
    if (!row) return { eventType: undefined, ownerId: undefined };
    return { eventType: row.eventType ?? undefined, ownerId: row.ownerId ?? undefined };
  }
  if (userExperienceId) {
    const [row] = await db
      .select({ slug: experienceTypes.slug, ownerId: userExperiences.userId })
      .from(userExperiences)
      .innerJoin(experienceTypes, eq(userExperiences.experienceTypeId, experienceTypes.id))
      .where(eq(userExperiences.id, userExperienceId))
      .limit(1);
    if (!row) return { eventType: undefined, ownerId: undefined };
    return { eventType: row.slug ?? undefined, ownerId: row.ownerId ?? undefined };
  }
  return { eventType: undefined, ownerId: undefined };
}

// ── Fix #971: the SAME pre-flight `routes.ts` runs before `POST /api/itinerary-comparisons`
// touches the optimizer, mirrored here (not imported — `routes.ts` mounts this router, so an
// import back into it would be circular) so this endpoint can refuse BEFORE it ever creates a
// Stripe PaymentIntent. Without this, a signed-in user with an empty trip and a full cart hit
// "Setting up…" and hung: the client paid first, then the comparisons-create 409 fired only
// AFTER the PaymentIntent step had already run. `respondIfCartAwaitsConversion` in `routes.ts`
// is the one-id existence probe this mirrors verbatim — it selects one cart_items id, joins
// nothing, and never reads a baseline from the cart; it only decides between two error/no-op
// paths.
async function respondIfCartAwaitsConversion(userId: string, res: any): Promise<boolean> {
  const [pending] = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.userId, userId))
    .limit(1);
  if (!pending) return false;
  res.status(409).json({
    error: "trip_empty_convert_cart",
    message:
      "There's nothing on this trip to optimize yet, but your cart isn't empty. Add your cart to the trip first, then run the optimization.",
  });
  return true;
}

function withResolvedPin<T extends Record<string, unknown>>(
  body: T,
  resolved: ResolvedCustomPin | null,
  placement: CustomPinPlacement | null,
): T & { resolvedPinnedAnchor?: ResolvedCustomPin; placement?: CustomPinPlacement } {
  if (!resolved && !placement) return body;
  return {
    ...body,
    ...(resolved ? { resolvedPinnedAnchor: resolved } : {}),
    ...(placement ? { placement } : {}),
  };
}

router.post("/api/optimization-payments", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
  try {
    const userId = getUserId(req)!;
    // P-1s (ledger `2026-11-02-p1s-waitlist-purchase-gate`): in traveler waitlist mode nobody but an admin or a
    // QA-domain account buys — refused before any read or Stripe call.
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }
    const { tripId, userExperienceId, comparisonContext } = req.body;

    // Require a concrete optimization target — cannot omit both
    if (!tripId && !userExperienceId) {
      return res.status(400).json({
        error: "target_required",
        message: "Provide tripId or userExperienceId to determine optimization tier.",
      });
    }

    // Resolve event type from DB and verify ownership
    const { eventType: dbEventType, ownerId } = await resolveTargetFromDb(tripId, userExperienceId);
    if (ownerId === undefined) {
      return res.status(404).json({ error: "Target trip or experience not found" });
    }
    if (ownerId !== userId) {
      return res.status(403).json({ error: "Not authorized to optimize this resource" });
    }
    // A bought ready-made comes complete: refused before any fee read or Stripe call.
    const complete = await readyMadeOptimizeRefusal(typeof tripId === "string" ? tripId : null);
    if (complete) return res.status(409).json(complete);

    // Fix #971: refuse BEFORE any Stripe call, same as the comparisons-create pre-flight —
    // a trip target with nothing optimizable and a non-empty cart means the traveler needs
    // to convert their cart first, not pay to run an optimizer with no baseline. Scoped to the
    // `tripId` path only (free-rerun / no-tripId / userExperienceId-only paths unchanged).
    let activityStops: NamedStop[] = [];
    if (tripId) {
      const tripInputs = await loadTripOptimizerInputs(tripId);
      activityStops = baselineItemsToAnchorStops(tripInputs.baselineItems);
      if (tripInputs.baselineItems.length === 0 && (await respondIfCartAwaitsConversion(userId, res))) {
        return;
      }
    }

    const tier = complexityTier(dbEventType);
    const { priceCents, currency, isDisabled, creditTowardCoordination } = await getOptimizeRunFee(dbEventType, tier);

    if (isDisabled) {
      return res.status(400).json({
        error: "ai_concierge_disabled",
        message: "Platform Concierge is currently disabled for this experience type.",
      });
    }

    // Custom pin: accept a signed placement, otherwise geocode, and refuse before
    // any charge, Trip Pass short-circuit, or free re-run. A non-custom catalog
    // id that does not resolve is 400 pinned_anchor_not_found here, before the
    // charge. A type with no free-text place and no catalog id is 400
    // pinned_anchor_invalid, also before the charge. A bare lat/lng is not trusted.
    const rawPinnedAnchor = req.body?.pinnedAnchor;
    const placedPin = await placeCustomPinBeforeCharge({
      rawPin: rawPinnedAnchor,
      userId,
      tripId: tripId ? String(tripId) : null,
      activityStops,
    });
    if (!placedPin.ok) {
      return res.status(placedPin.status).json(placedPin.body);
    }

    // Trip Pass (ruling 2026-08-29-trip-pass): a covered trip's optimizer runs are
    // INCLUDED — no PaymentIntent is ever created. Entitlement checked server-side here
    // (the client never asserts coverage). The durable record is the active
    // trip_entitlements row + the absence of a PI, matching the free-rerun precedent. Nothing
    // is written HERE: this is the charge point, not a run. The toll is recorded when a run is
    // actually authorized (`recordOptimizerRunToll` at the two run points in server/routes.ts,
    // ruling `2026-09-25-planning-tolls`) as a fee + `fee_waiver` pair — never a $0 row.
    if (tripId && (await coversAction(String(tripId), "optimizer_run"))) {
      console.info(`[trip-pass] optimizer charge suppressed (covered_by:trip_pass) trip=${tripId}`);
      return res.json(withResolvedPin({ coveredByTripPass: true, feeCents: 0, currency, complexityTier: tier }, placedPin.resolved, placedPin.placement));
    }

    // (The 24-hour free re-run is retired — R-ac, step 6. A run past a Trip Pass's cap, or with no
    //  pass, is charged here.)

    // FP-1: durable Stripe Customer (users.stripe_customer_id, migration 146) — replaces the
    // per-request customers.list({email}) lookup this endpoint previously carried.
    const stripeCustomerId = (await stripePaymentService.getOrCreateCustomer(userId)) ?? undefined;

    // One-click: when the client asks to use the saved method, confirm it on-session.
    // The amount is the same server-derived
    // priceCents (§14 unchanged; useSavedCard is a consent flag, never an amount). On success the
    // client calls the normal /confirm with this PI id — the confirm contract is unchanged. If
    // the bank demands 3DS we return the clientSecret and the client falls back to the sheet.
    if (req.body?.useSavedCard === true) {
      const oneClick = await stripePaymentService.chargeSavedMethod(userId, {
        amountCents: priceCents,
        currency,
        metadata: {
          type: "optimization_fee",
          userId,
          complexityTier: tier,
          eventType: dbEventType ?? "",
          targetTripId: tripId ?? "",
          targetExperienceId: userExperienceId ?? "",
          context: JSON.stringify(comparisonContext || {}),
        },
        description: `Traveloure AI Optimization (${tier})`,
        // §15: deterministic per-target-per-day key — a double-click can't double-charge.
        idempotencyKey: buildOptimizationFeeIdempotencyKey(userId, tripId ?? userExperienceId),
      });
      if (oneClick.status === "succeeded") {
        return res.json(withResolvedPin({
          freeRerun: false,
          oneClick: true,
          status: "succeeded",
          paymentIntentId: oneClick.paymentIntentId,
          feeCents: priceCents,
          currency,
          complexityTier: tier,
          creditTowardCoordination,
        }, placedPin.resolved, placedPin.placement));
      }
      if (oneClick.status === "requires_action") {
        return res.json(withResolvedPin({
          freeRerun: false,
          oneClick: false,
          requiresAction: true,
          clientSecret: oneClick.clientSecret,
          paymentIntentId: oneClick.paymentIntentId,
          feeCents: priceCents,
          currency,
          complexityTier: tier,
          creditTowardCoordination,
        }, placedPin.resolved, placedPin.placement));
      }
      // A CARD decline with no recoverable intent (ledger `2026-11-30-optimize-one-tap`): its own 402 so the pay
      // step can say "that card was declined" in place. Before this it fell through to the sheet flow, which built a
      // second PaymentIntent for a press that had already failed — the payer saw the sheet without being told why.
      if (oneClick.status === "declined") {
        return res.status(402).json({
          error: "card_declined",
          message: oneClick.message || "That card was declined.",
        });
      }
      // no_saved_method → fall through to the normal sheet flow below.
    }

    // Create Stripe PaymentIntent with saved-card support
    // #973: attaching the customer is OPTIONAL (falls back to a customer-less PI), but if the
    // stored id has gone stale, recover once via the shared #973 helper rather than 500ing.
    const buildOptimizationPaymentIntent = (customerId: string | undefined, idempotencyKey: string) =>
      stripe.paymentIntents.create(
        {
          amount: priceCents,
          currency: currency.toLowerCase(),
          ...(customerId ? { customer: customerId } : {}),
          setup_future_usage: "off_session",
          metadata: {
            type: "optimization_fee",
            userId,
            complexityTier: tier,
            eventType: dbEventType ?? "",
            targetTripId: tripId ?? "",
            targetExperienceId: userExperienceId ?? "",
            context: JSON.stringify(comparisonContext || {}),
          },
          description: `Traveloure AI Optimization (${tier})`,
          // LD 43(c): the optimizer-run charge offers wallets like every other platform charge.
          // This site previously specified NEITHER `payment_method_types` NOR
          // `automatic_payment_methods`, so what it offered was whatever Stripe's API-version
          // default happened to be — stating it is the point. `allow_redirects: 'never'` because
          // the pay sheet confirms in place with `redirect: 'if_required'` and the run starts
          // immediately after; wallets are not redirect methods and are unaffected.
          automatic_payment_methods: { enabled: true, allow_redirects: "never" as const },
        },
        // §15 (MONEY_MAP F-3): a deterministic key — a retried/duplicate press REPLAYS the plan's open
        // intent instead of minting a second (ledger `2026-10-08-optimize-pay-flow`; the chain below
        // skips a canceled or already-spent link).
        { idempotencyKey },
      );
    const createOrReplay = (idempotencyKey: string) =>
      stripeCustomerId
        ? stripePaymentService.runWithCustomerRecovery(userId, stripeCustomerId, (cid) =>
            buildOptimizationPaymentIntent(cid, idempotencyKey),
          )
        : buildOptimizationPaymentIntent(undefined, idempotencyKey);
    const paymentIntent = await reuseOrCreateOptimizationIntent(
      buildOptimizationFeeIdempotencyKey(userId, tripId ?? userExperienceId),
      {
        create: createOrReplay,
        consumed: async (piId) =>
          (await db.select({ id: itineraryComparisons.id }).from(itineraryComparisons)
            .where(eq(itineraryComparisons.optimizationPaymentId, piId)).limit(1)).length > 0,
      },
    );
    if (!paymentIntent) {
      return res.status(429).json({ error: "too_many_payment_attempts", message: "Too many payment attempts for this plan today. Try again tomorrow." });
    }
    // Paid and not yet run on (a press after a payment whose run never started): run on THIS payment.
    if (paymentIntent.status === "succeeded") {
      return res.json(withResolvedPin({
        freeRerun: false,
        reusedPaid: true,
        status: "succeeded",
        paymentIntentId: paymentIntent.id,
        feeCents: priceCents,
        currency,
        complexityTier: tier,
        creditTowardCoordination,
      }, placedPin.resolved, placedPin.placement));
    }

    return res.json(withResolvedPin({
      freeRerun: false,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      feeCents: priceCents,
      currency,
      complexityTier: tier,
      creditTowardCoordination, // Phase 2: Event branch optimizers credit toward coordination fee
    }, placedPin.resolved, placedPin.placement));
  } catch (err: any) {
    console.error("[optimization-payments] error:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/optimization-payments/cancel — Cancel on the Optimize pay sheet (ledger
 * `2026-10-08-optimize-pay-flow`). Cancels the traveler's OWN open optimize intent so nothing is left
 * pending; the next press mints a fresh one (the reuse chain skips a canceled link). `.strict()` body
 * of one id (§19); the intent is READ from Stripe and must be an `optimization_fee` bound to this
 * session user — anything else is one 404 (LD 40). Never cancels `processing` or `succeeded`.
 */
const cancelOptimizationBody = z.object({ paymentIntentId: z.string().trim().min(1).max(255) }).strict();
router.post("/api/optimization-payments/cancel", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const parsed = cancelOptimizationBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "paymentIntentId required" });
    const out = await cancelOwnOptimizationIntent(userId, parsed.data.paymentIntentId, {
      retrieve: (id) => stripe.paymentIntents.retrieve(id).catch(() => null) as any,
      cancel: (id) => stripePaymentService.cancelPaymentIntent(id, `opt-fee-cancel-${id}`, "requested_by_customer"),
    });
    if (out.httpStatus === 404) return res.status(404).json({ error: "not_found" });
    return res.json({ canceled: out.canceled, status: out.status });
  } catch (err: any) {
    console.error("[optimization-payments/cancel] error:", err?.message);
    return res.status(500).json({ error: "cancel_failed" });
  }
});

/**
 * POST /api/optimization-payments/confirm
 * Called after Stripe payment succeeds on the client. Records revenue.
 */
router.post("/api/optimization-payments/confirm", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { paymentIntentId, comparisonId, feeCents, currency = "USD" } = req.body;

    if (!paymentIntentId) {
      return res.status(400).json({ error: "paymentIntentId required" });
    }

    // Verify payment with Stripe
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (pi.status !== "succeeded") {
      return res.status(400).json({ error: "Payment not yet confirmed" });
    }

    // Ownership + type binding — prevent ledger pollution from unrelated PIs
    if (pi.metadata?.type !== "optimization_fee") {
      return res.status(400).json({ error: "invalid_payment_type", message: "PaymentIntent is not an optimization fee." });
    }
    // Fail closed: only an intent explicitly bound to this session user may mutate ledgers.
    // Legacy/malformed intents with no owner metadata must not be attributed to the caller.
    if (!pi.metadata?.userId || pi.metadata.userId !== userId) {
      return res.status(403).json({ error: "payment_belongs_to_another_user" });
    }

    // If comparisonId provided, verify it belongs to the requesting user
    if (comparisonId) {
      const [compRow] = await db
        .select({ ownerId: itineraryComparisons.userId })
        .from(itineraryComparisons)
        .where(eq(itineraryComparisons.id, comparisonId))
        .limit(1);
      if (!compRow) {
        return res.status(404).json({ error: "Comparison not found" });
      }
      if (compRow.ownerId !== userId) {
        return res.status(403).json({ error: "Not authorized to update this comparison" });
      }
    }

    // Amount always comes from Stripe (never from client)
    const confirmedAmount = pi.amount / 100;

    // Store payment ID on comparison if provided
    if (comparisonId) {
      await db
        .update(itineraryComparisons)
        .set({ optimizationPaymentId: paymentIntentId })
        .where(eq(itineraryComparisons.id, comparisonId));
    }

    // Idempotency: skip revenue recording if this PI was already recorded
    const [existingRev] = await db
      .select({ id: platformRevenue.id })
      .from(platformRevenue)
      .where(eq(platformRevenue.sourceId, paymentIntentId))
      .limit(1);

    if (!existingRev) {
      try {
        await revenueTrackingService.recordRevenueEvent({
          sourceType: "optimization_fee",
          sourceId: paymentIntentId,
          grossAmount: confirmedAmount,
          description: `AI Optimization fee (${pi.metadata?.complexityTier ?? "standard"})`,
          metadata: {
            type: "optimization_fee",
            complexityTier: pi.metadata?.complexityTier,
            userId,
            comparisonId,
            currency: pi.currency?.toUpperCase() ?? "USD",
          },
        });
      } catch (revErr) {
        console.warn("[optimization-payments/confirm] revenue record failed (non-critical):", revErr);
      }
    }

    // Paid-signal ledger (§7, migration 125). An Event-branch optimize fee that was ACTUALLY paid
    // is recorded as a coordination_fee_credit, so it can be credited against the traveler's eventual
    // coordination fee (the "$19.99 credited-toward-coordination" promise, honored only on real payment). fee-literal-ok: comment
    // Idempotent: source_payment_intent_id is UNIQUE → onConflictDoNothing makes a duplicate confirm a
    // no-op. amount_cents comes from Stripe (never the client); user_id is the session user (verified
    // above to match the PI). Non-Event optimizers (trip/experience branch) record no credit.
    const eventType = pi.metadata?.eventType as string | undefined;
    const refundClaimed = await db.execute(sql`
      SELECT 1 FROM refunds
       WHERE stripe_payment_intent_id = ${paymentIntentId}
         AND reason = ${OPTIMIZER_RUN_REFUND_REASON}
       LIMIT 1
    `);
    if (isEventOptimizer(eventType) && (refundClaimed.rows ?? []).length === 0) {
      try {
        await db
          .insert(coordinationFeeCredits)
          .values({
            userId,
            sourcePaymentIntentId: paymentIntentId,
            amountCents: pi.amount,
            currency: (pi.currency?.toUpperCase() ?? "USD"),
            eventType: eventType ?? null,
          })
          .onConflictDoNothing({ target: coordinationFeeCredits.sourcePaymentIntentId });
      } catch (creditErr) {
        console.warn("[optimization-payments/confirm] credit-ledger insert failed (non-critical):", creditErr);
      }
    }

    return res.json({ success: true });
  } catch (err: any) {
    console.error("[optimization-payments/confirm] error:", err);
    return res.status(500).json({ error: err.message });
  }
});

export default router;
