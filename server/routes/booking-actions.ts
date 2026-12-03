/**
 * Booking Actions Routes
 * API endpoints for Expert Review, Save for Later, and Share
 */

import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { stripePaymentService } from '../services/stripe-payment.service';
import { isAuthenticated } from '../replit_integrations/auth';
import { refuseUnverifiedTravelerSender, requireVerifiedEmail } from '../services/verified-email-action-gate';
import { trackFunnelEvent } from '../utils/funnelTracker';
import { bookingService } from '../services/booking.service';
import { verifyTripOwnership } from '../utils/trip-ownership';
import { authorizeTripLogistics } from '../utils/trip-logistics-auth';
import { isTripAuthor } from '../utils/trip-authorship';
import { isTripAdvisor, isTripAdvisorWithWriteAccess, TRIP_ADVISOR_ACCESS_STATUSES, tripAdvisorStatusGrantsAccess } from '../utils/trip-advisor';
import { logItemTransition } from '../services/item-transition-log.service';
import { reFinalizeIfCurrentlyFinal } from '../services/trip-finalize.service';
import { stripClientPaymentIntent } from "../services/advisor-accept-basis.pure";
import { getUserId } from '../utils/auth';
import { sanitizeInput } from '../utils/sanitize';
import { storage } from '../storage';
import { datedItems } from '@shared/plan-dates';
import { db } from '../db';
import { and, desc, eq, inArray } from 'drizzle-orm';
// Aliased: this router already uses `itineraryItems` as a local variable name in more than one
// handler, and shadowing the table import would be a silent footgun.
import { notifications, itineraryItems as itineraryItemsTable, tripCollaborators, tripExpertAdvisors, tripItemComments, userExperiences, users, PLAN_APPROVAL_STATUSES, tripAdvisorHireSchema } from '@shared/schema';
import { hireAdvisorFromSlip, EXPERT_ADDRESS_REQUIRED_MESSAGE, type HireAdvisorEventResolution } from '../services/hire-advisor.service';
import { resolveEarnerByHandle } from '../services/contact-rails.service';
import { resolveItemEventLink } from '../services/item-event-link.service';
import { getExpertSplitRates } from '../services/commission';
import { resolveDirectProviderRate, pickOwnerShareRate } from '../services/direct-charge-rate.service';
import {
  sendPlanDeliveredEmail,
  sendPlanApprovedEmail,
  sendPlanChangesRequestedEmail,
  sendNewSuggestionEmail,
} from '../services/email.service';
import {
  completeExpertRequest,
  getPaidUncompletedExpertRequestIds,
  getExpertRequestsByUser,
  getVariantCost,
  getVariantOwnerAndCost,
  resolveExpertReviewAmount,
  insertSavedTrip,
  getSavedTripsForUser,
  insertSharedTrip,
  getSharedTripByVariantToken,
  incrementSharedTripViews,
  upsertTripShareToken,
  getCanonicalTripShare,
  getTripByShareToken,
  insertSharedTripView,
  getApprovedExperts,
  listTripExpertAdvisors,
  getExistingAdvisorRecord,
  isExpertApproved,
  isExpertHireable,
  getTripDestination,
  getExpertQueuePosition,
  assignExpertAdvisor,
  // The ONE author of a `trip_expert_advisors` row for an invited expert. The slip's
  // choose-an-expert rail below is a CALLER of it, never a second INSERT (§18 rule 1).
  ensureTripAdvisorRow,
  createExpertAssignmentNotification,
  getTripLabel,
  getExpertAssignedTrips,
  getTravelerTripAdvisors,
  isTripOwner,
  isExpertAssignedToTrip,
  tripExistsById,
  getTripSuggestions,
  createTripSuggestion,
  resolveSuggestableListing,
  getPendingSuggestion,
  updateSuggestionStatus,
  getGeneratedItinerary,
  updateGeneratedItineraryData,
  getTravelerProfile,
} from '../services/booking-actions.service';
import { isManagingEaForTrip } from '../services/ea-plan-delegate.service';
import { isAdminRole } from "@shared/roles";
import { waitlistPurchaseDecisionFor } from "../services/waitlist-purchase-gate";
import { TRAVELER_WAITLIST, TRAVELER_WAITLIST_MESSAGE } from "@shared/launch-signup";

const router = Router();

// Helper to generate secure tokens
function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Fix #969 — canonical owner check for `POST /api/trips/:id/share` (the routing.routes.ts
 * `isTripOwner` pattern, NEVER `getTripRole` — see CLAUDE.md L10). True when `userId` is the
 * trip's owner via `trips.userId` OR a `trip_collaborators` role='owner' row (the two places
 * ownership can live — `createTrip` writes both, some raw-SQL trip-minting paths write only
 * the `trips` row).
 */
async function isTripOwnerCanonical(tripId: string, userId: string): Promise<boolean> {
  if (await verifyTripOwnership(tripId, userId)) return true;
  const [row] = await db
    .select({ role: tripCollaborators.role })
    .from(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.tripId, tripId),
        eq(tripCollaborators.userId, userId),
        eq(tripCollaborators.role, 'owner'),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * POST /api/expert-requests/payment-intent
 * Create Stripe payment intent for expert review service (embedded checkout)
 */
router.post('/expert-requests/payment-intent', isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
  try {
    // Acting user = session, NEVER the body. (Was: userId from req.body — an identity-spoof hole.)
    const sessionUserId = getUserId(req)!;
    if (!sessionUserId) return res.status(401).json({ error: 'Not authenticated' });

    // WG-1: no payment starts in traveler waitlist mode. Run before any read or Stripe call.
    const waitlistGate = await waitlistPurchaseDecisionFor(sessionUserId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }

    // `amount` and `userId` are intentionally NOT read from the body. The charge amount is derived
    // server-side from the variant's stored cost + the tier; a client-sent amount is ignored.
    const { userEmail, variantId, comparisonId, destination, serviceType, notes } = req.body;

    if (!variantId || !comparisonId || !destination || !serviceType) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Ownership (IDOR) + server-side price derivation from the variant record.
    const ctx = await getVariantOwnerAndCost(variantId);
    if (!ctx) return res.status(404).json({ error: 'Variant not found' });
    if (ctx.ownerUserId !== sessionUserId) {
      return res.status(403).json({ error: 'You do not own this itinerary' });
    }
    const amount = await resolveExpertReviewAmount(serviceType, ctx.totalCost);
    if (amount == null) return res.status(400).json({ error: 'Invalid service tier' });

    // ── Traveler service fee (ruling 2026-09-02, path 5) ──────────────────────────────────────
    // On the expert-review amount, from the ONE band-driven resolver (§8/§14), $25 cap. Trip Pass
    // suppression via coversAction on the variant's trip (nullable — a comparison need not be tied to
    // a saved trip). Added to the PI amount; the snapshot rides the PI metadata (Stripe's own word) so
    // confirmation can ledger it. Covered → charged 0, waiver recorded.
    const { resolveTravelerServiceFee } = await import('../services/fee-resolution.service');
    const { coversAction } = await import('../services/trip-entitlement.service');
    const feeCovered = ctx.tripId
      ? await coversAction(ctx.tripId, 'traveler_service_fee').catch(() => false)
      : false;
    const travelerFeeResolved = await resolveTravelerServiceFee(amount);
    const feeChargedAmt = feeCovered ? 0 : travelerFeeResolved.amount;
    const travelerServiceFeeSnapshot = {
      charged: feeChargedAmt,
      wouldHaveBeen: travelerFeeResolved.amount,
      rate: travelerFeeResolved.rate,
      bandId: travelerFeeResolved.bandId,
      bandKey: travelerFeeResolved.bandKey,
      capApplied: travelerFeeResolved.capApplied,
      waived: feeCovered,
      waiverBasis: feeCovered ? 'trip_pass' : null,
    };

    const paymentIntent = await stripePaymentService.createExpertServicePaymentIntent(
      sessionUserId,
      userEmail || `user${sessionUserId}@traveloure.com`,
      variantId,
      comparisonId,
      destination,
      serviceType,
      amount + feeChargedAmt,
      notes || '',
      'usd',
      travelerServiceFeeSnapshot,
    );

    res.json(paymentIntent);
  } catch (error: any) {
    console.error('Expert payment intent error:', error);
    res.status(500).json({ error: error.message || 'Failed to create payment intent' });
  }
});

/**
 * GET /api/expert-requests
 * List expert requests for the authenticated user, optionally filtered by tripId
 */
router.get('/expert-requests', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { tripId } = req.query;
    const requests = await getExpertRequestsByUser(userId, tripId as string | undefined);
    res.json({ requests });
  } catch (error: any) {
    console.error('Get expert requests error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/expert-requests
 * Create expert review request
 */
router.post('/expert-requests', isAuthenticated, async (req, res) => {
  try {
    const authUserId = getUserId(req)!;
    const {
      userId,
      tripId,
      variantId,
      comparisonId,
      destination,
      requestType,
      expertFee,
      notes,
      optimizationContext,
      paymentIntentId,
      itemIds,
    } = req.body;

    const resolvedUserId = authUserId || userId;
    if (!resolvedUserId) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    if (authUserId && await refuseUnverifiedTravelerSender(res, authUserId)) return;

    // F3 (revenue-model review): when the request follows the paid PI path, verify the intent
    // server-side and derive the fee from Stripe — never trust the client-sent expertFee for a
    // paid request (§14) — then ledger the fee idempotently (§15, PI id as sourceId). Requests
    // without a paymentIntentId (free lead paths: template-sourced planSnapshot leads, trip-based
    // consults) keep their existing behavior.
    let verifiedFee: number | undefined;
    if (paymentIntentId) {
      const pi = await stripePaymentService.retrievePaymentIntent(paymentIntentId);
      if (
        !pi ||
        pi.status !== 'succeeded' ||
        pi.metadata?.type !== 'expert_service' ||
        pi.metadata?.userId !== resolvedUserId
      ) {
        return res.status(402).json({ error: 'Payment not verified for this request' });
      }
      // Ruling 2026-09-02 (path 5): the PI amount now includes the traveler service fee. Split it so
      // the expert-review REVENUE event records the expert's portion only, and the traveler fee is
      // recorded once in fee_ledger — never double-counted across the two systems. The snapshot is
      // the PI's own metadata (Stripe's word — server-verified, §14).
      let travelerFeeSnapshot: any = null;
      try {
        const rawSnap = (pi.metadata as any)?.travelerServiceFee;
        if (rawSnap) travelerFeeSnapshot = typeof rawSnap === 'string' ? JSON.parse(rawSnap) : rawSnap;
      } catch {
        travelerFeeSnapshot = null;
      }
      const travelerFeeCharged = Number(travelerFeeSnapshot?.charged ?? 0) || 0;
      verifiedFee = pi.amount / 100 - travelerFeeCharged; // the expert-review portion
      try {
        const { revenueTrackingService } = await import('../services/revenue-tracking.service');
        await revenueTrackingService.recordRevenueEventOnce({
          sourceType: 'expert_review_fee',
          sourceId: pi.id,
          grossAmount: verifiedFee,
          description: `Expert ${pi.metadata?.serviceType ?? requestType} fee — ${destination ?? pi.metadata?.destination ?? ''}`,
          metadata: { userId: resolvedUserId, serviceType: pi.metadata?.serviceType, paymentIntentId: pi.id },
        });
      } catch (revErr) {
        console.error('[expert-requests] revenue record failed (non-fatal):', revErr);
      }

      // The traveler service fee leg (idempotent per PI id; best-effort — payment is verified).
      try {
        if (travelerFeeSnapshot) {
          const { recordExpertReviewTravelerFeeLedger } = await import('../services/fee-ledger.service');
          await recordExpertReviewTravelerFeeLedger({ paymentIntentId: pi.id, snapshot: travelerFeeSnapshot, actor: 'expert_review_confirm' });
        }
      } catch (feeLedgerErr) {
        console.error('[expert-requests] traveler-fee ledger write failed (non-fatal):', feeLedgerErr);
      }
    }

    const isTripBased = !!tripId && !variantId;

    // A template-sourced lead carries the traveler's in-progress plan snapshot
    // (cart + destination/dates/travelers) instead of an optimizer comparison —
    // it lets an expert jump into a plan before it has been optimized.
    const hasPlanSnapshot = !!optimizationContext?.planSnapshot;

    if (!isTripBased && !hasPlanSnapshot && (!variantId || !comparisonId)) {
      return res.status(400).json({ error: 'Missing required fields: variantId and comparisonId are required for optimizer-based requests' });
    }
    if (!destination && !optimizationContext?.destination) {
      return res.status(400).json({ error: 'Missing required field: destination' });
    }

    const resolvedDestination = (destination || optimizationContext?.destination || '').toLowerCase();

    if (tripId) {
      const owns = await verifyTripOwnership(tripId, resolvedUserId);
      if (!owns) return res.status(403).json({ error: 'You do not own this trip' });
    }

    // ── Get Expert Help contract (dispatch §4 disposition table, ruling 13) ──────────────────
    // The request carries REFERENCES + the traveler's ask; slip content is NEVER copied into the
    // jsonb (the expert-advises-against-a-snapshot class-B failure — the workspace reads the trip
    // LIVE). Enforced at THIS boundary regardless of client version: strip the item-content
    // fields a legacy client may still send. The ask fields (destination/dates/travelers/
    // interests) are correspondence — frozen is correct for those.
    // Addendum 2: a client may not stamp its own PaymentIntent. The rail only ADDS a verified one below
    // (`:362-365`); it never removed one the body carried, so `optimization_context.paymentIntentId` could be
    // forged. The basis lookup now also requires the LEDGER row, and this removes the unverified key.
    let sanitizedContext = stripClientPaymentIntent(optimizationContext);
    if (sanitizedContext?.planSnapshot) {
      const { cartItems: _cartItems, cartTotal: _cartTotal, ...askOnly } = sanitizedContext.planSnapshot;
      sanitizedContext = { ...sanitizedContext, planSnapshot: askOnly };
    }

    // Selected-item routing (`in_planning → with_expert`, traveler actor): the transition half of
    // the Get Expert Help contract. Same discipline as POST /route — per-item atomic CAS flip +
    // diary row in ONE transaction (Lane S ruling 18); an item that is not `in_planning` on this
    // trip is skipped, never clobbered. No cart-projection sync needed: this edge starts from
    // `in_planning`, which never has a cart row (only `ready_for_checkout` materializes).
    // D2 (ledger `2026-09-05-dead-surfaces-and-cart-qty`): the routed subset is NOT recorded on
    // the request's jsonb. It used to be accumulated into `optimizationContext.routedItemIds`,
    // which nothing ever read — the workspace resolves the routed items LIVE off
    // `itinerary_items.routing_status`, which is exactly what this loop writes. A second,
    // frozen copy of a live fact is the derivation-drift class §18 rule 1 names, and it was
    // free to disagree with the rows it summarised the moment an item moved. The FLIP below is
    // load-bearing and unchanged; only the bookkeeping is gone.
    if (tripId && Array.isArray(itemIds) && itemIds.length > 0) {
      for (const rawId of itemIds.slice(0, 100)) {
        const itemId = String(rawId);
        await db.transaction(async (tx) => {
          const rows = await tx
            .update(itineraryItemsTable)
            .set({ routingStatus: "with_expert", updatedAt: new Date() })
            .where(
              and(
                eq(itineraryItemsTable.id, itemId),
                eq(itineraryItemsTable.tripId, tripId),
                eq(itineraryItemsTable.routingStatus, "in_planning"),
              ),
            )
            .returning({ id: itineraryItemsTable.id });
          if (rows.length > 0) {
            await logItemTransition(tx, {
              tripId,
              itemId,
              eventType: "status_transition",
              fromStatus: "in_planning",
              toStatus: "with_expert",
              actorType: "traveler",
              actorId: resolvedUserId,
            });
          }
        });
      }
    }
    // The only reference that rides the request: `tripId`, on its own column below. Nothing
    // about the ITEMS is copied into the jsonb — never ids, never titles/prices/providers.

    // R6: stamp the verified PI onto the request so completion can find the PAID signal and
    // credit the expert split from the LEDGER row (never from the client-writable expert_fee).
    const persistedContext =
      paymentIntentId && verifiedFee !== undefined
        ? { ...(sanitizedContext ?? {}), paymentIntentId }
        : sanitizedContext;

    const { requestId, queuePosition } = await bookingService.submitExpertRequest({
      userId: resolvedUserId, tripId, variantId, comparisonId,
      destination: resolvedDestination, requestType,
      expertFee: verifiedFee ?? expertFee, notes, optimizationContext: persistedContext,
    });

    // "book with an expert" requests originating from a Partnerize-backed
    // offer must only be routed to experts who've opted in to booking
    // affiliate offers on a traveler's behalf.
    const isPartnerizeAssisted = requestType === 'partnerize_booking_assist' || optimizationContext?.partnerizeAssisted === true;

    // Fire-and-forget: run lead routing to score experts, persist a
    // successful assignment (assigned_expert_id + status + notification),
    // and trigger the dead-end fallback (notifyNullAssign) when no approved
    // expert covers this destination. Passing expertRequestId lets the
    // service stamp the correct row with status='unassigned' + fallback_message
    // on the no-match path.
    Promise.all([
      import('../services/lead-routing.service'),
      import('../services/booking-actions.service'),
    ]).then(([{ leadRoutingService }, { assignExpertAdvisorToRequest, ensureTripAdvisorRow, createExpertAssignmentNotification, getTripLabel }]) => {
      leadRoutingService.routeLead({
        destination: resolvedDestination,
        topic: requestType,
        tripId: tripId ?? undefined,
        userId: resolvedUserId,
        requestType,
        expertRequestId: requestId,
        requireCanBookOnBehalf: isPartnerizeAssisted,
      }).then(async (result) => {
        if (!result.assignedExpertId) return;
        await assignExpertAdvisorToRequest(requestId, result.assignedExpertId);
        if (tripId) {
          // F1: without this row the routed lead never appears in Assigned Trips and the
          // workspace refuses the expert — the notification below pointed at unreachable work.
          await ensureTripAdvisorRow(tripId, result.assignedExpertId, notes ?? null).catch(err =>
            console.error('[ExpertRequests] Failed to create advisor row for routed lead:', err)
          );
          const tripLabel = await getTripLabel(tripId);
          await createExpertAssignmentNotification(result.assignedExpertId, tripId, tripLabel).catch(err =>
            console.error('[ExpertRequests] Failed to create assignment notification:', err)
          );
        }
      }).catch(err =>
        console.error('[ExpertRequests] Lead routing fire-and-forget failed:', err)
      );
    }).catch(err =>
      console.error('[ExpertRequests] Failed to import lead-routing/booking-actions service:', err)
    );

    res.json({
      success: true,
      requestId,
      queuePosition,
      message: `Expert request submitted. You are #${queuePosition} in the queue for ${resolvedDestination}.`,
    });
  } catch (error: any) {
    if (error.code === 'DUPLICATE_REQUEST') {
      return res.status(409).json({ error: error.message, requestId: error.requestId });
    }
    console.error('Expert request error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * PATCH /api/expert-requests/:id/complete
 * Assigned expert marks a request as completed. When the request was a
 * Partnerize-assisted "book with an expert" action, bumps the expert's
 * total_bookings_assisted counter (local_expert_forms).
 */
router.patch('/expert-requests/:id/complete', isAuthenticated, async (req, res) => {
  try {
    const expertUserId = getUserId(req)!;
    if (!expertUserId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;
    const result = await completeExpertRequest(id, expertUserId);
    if (!result) {
      return res.status(404).json({ error: 'Expert request not found or not assigned to you' });
    }

    res.json({ success: true, requestId: result.id, partnerizeAssisted: result.partnerizeAssisted });
  } catch (error: any) {
    console.error('Complete expert request error:', error);
    res.status(500).json({ error: error.message || 'Failed to complete expert request' });
  }
});

/**
 * POST /api/saved-trips
 * Save trip for later
 */
router.post('/saved-trips', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { variantId, comparisonId, notes } = req.body;
    if (!variantId || !comparisonId) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const priceSnapshot = await getVariantCost(variantId);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    const savedTripId = await insertSavedTrip({ userId, variantId, comparisonId, notes, priceSnapshot, expiresAt });

    res.json({
      success: true,
      savedTripId,
      expiresAt: expiresAt.toISOString(),
      message: 'Trip saved! You will receive reminder emails.',
    });
  } catch (error: any) {
    console.error('Save trip error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/saved-trips/:id/convert
 * Convert a saved trip into an active Trip record
 */
router.post('/saved-trips/:id/convert', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { tripId } = await bookingService.convertSavedTrip(req.params.id, userId);
    res.json({ success: true, tripId });
  } catch (error: any) {
    const status = (error as any).status;
    if (status === 404) return res.status(404).json({ error: error.message });
    if (status === 409) return res.status(409).json({ error: error.message });
    console.error('Convert saved trip error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/saved-trips
 * Get user's saved trips with variant/comparison details
 */
router.get('/saved-trips', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const trips = await getSavedTripsForUser(userId);
    res.json(trips);
  } catch (error: any) {
    console.error('Get saved trips error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shared-trips
 * Generate shareable link (variant-based)
 */
router.post('/shared-trips', isAuthenticated, async (req, res) => {
  try {
    const { variantId, comparisonId, sharedBy } = req.body;
    if (!variantId || !comparisonId || !sharedBy) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const shareToken = generateToken();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 90);

    await insertSharedTrip({ variantId, comparisonId, sharedBy, shareToken, expiresAt });

    res.json({
      success: true,
      shareToken,
      expiresAt: expiresAt.toISOString(),
      message: 'Share link generated',
    });
  } catch (error: any) {
    console.error('Share trip error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/shared-trips/:token
 * View shared trip (public) — itinerary-variant-based sharing
 */
router.get('/shared-trips/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const row = await getSharedTripByVariantToken(token);
    if (!row) {
      return res.status(404).json({ error: 'Shared trip not found or expired' });
    }
    await incrementSharedTripViews(token);
    res.json({ success: true, shared: row });
  } catch (error: any) {
    console.error('Get shared trip error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/trips/:id/share
 * Generate (or retrieve) a share token for a trip plan.
 */
router.post('/trips/:id/share', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(id)) {
      return res.status(404).json({ error: 'Trip not found' });
    }

    const exists = await tripExistsById(id);
    if (!exists) {
      return res.status(404).json({ error: 'Trip not found' });
    }

    const owns = await isTripOwnerCanonical(id, userId);
    if (!owns) {
      return res.status(403).json({ error: 'Only the trip owner can create a share link for this trip' });
    }

    const shareToken = generateToken();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 90);

    await upsertTripShareToken(id, userId, shareToken, expiresAt);
    const canonical = await getCanonicalTripShare(id);

    // Fire-and-forget: T7 funnel event (viral share link created). The share TOKEN is a live
    // 90-day read grant on this plan and is NEVER written to funnel_events; the event records the
    // non-secret `shared_trips.id` instead (ledger `2026-09-27-funnel-share-token-purged`).
    try {
      await trackFunnelEvent({
        userId,
        tripId: id,
        eventType: "viral_share",
        funnelStage: "T7",
        eventData: canonical ? { sharedTripId: canonical.id } : undefined,
      });
    } catch (_) { /* fire-and-forget funnel event — never blocks the share response */ }

    res.json({ success: true, shareToken: canonical?.shareToken ?? null });
  } catch (error: any) {
    console.error('Trip share error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/trips/shared/:token
 * Public endpoint — fetch trip plan by share token, log the view.
 */
router.get('/trips/shared/:token', async (req, res) => {
  try {
    const { token } = req.params;

    const result = await getTripByShareToken(token);
    if (!result) {
      return res.status(404).json({ error: 'Shared trip not found or link has expired' });
    }

    const { row, sharedTripId } = result;

    const viewerIp = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim()
      || req.socket?.remoteAddress
      || null;

    await insertSharedTripView(sharedTripId, viewerIp);
    await incrementSharedTripViews(token);

    res.json({ success: true, trip: row });
  } catch (error: any) {
    console.error('Get shared trip error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/trip-experts?destination=X
 * Return approved experts, optionally filtered by destination.
 */
router.get('/trip-experts', async (req, res) => {
  try {
    const { destination } = req.query as { destination?: string };
    // B3 ruling 4: a list of experts to hire is a recommendation — ROUTABLE only.
    const { routableUserIds } = await import('../services/expert-routability');
    const approved = await getApprovedExperts(destination);
    const routable = await routableUserIds(approved.map((e: any) => String(e.user_id)));
    const experts = approved.filter((e: any) => routable.has(String(e.user_id)));
    res.json(experts);
  } catch (error: any) {
    console.error('Get experts error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/trips/:id/expert-advisor
 *
 * RETURNS EVERY ADVISOR ON THE PLAN — Locked Decision 42 **D7**, ledger
 * `2026-09-07-all-advisors-reader`. It used to answer with ONE row (`LIMIT 1`, newest first), so a
 * plan with two advisors named only one of them, and the other — who may hold §12 WRITE access —
 * appeared nowhere the owner could see.
 *
 * THE SHAPE IS ADDITIVE, DELIBERATELY. `advisors` is the new, complete list. `advisor` STAYS and
 * is **the first row of that same list** — the most recently assigned one — because six client
 * surfaces read that key today and a rename would blank every one of them mid-deploy. It is a
 * DELIBERATE, NAMED pick rather than a silent `[0]`: it is the advisor most recently put on this
 * plan, it is the row a single-advisor control should act on, and any surface that wants to state
 * how many people are on the plan must read `advisors` (§13 — one of many is incomplete, and only
 * the list can say so).
 */
router.get('/trips/:id/expert-advisor', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;

    const owns = await isTripOwner(id, userId);
    if (!owns) {
      return res.status(404).json({ error: 'Trip not found' });
    }

    const advisorRows = await listTripExpertAdvisors(id);

    // The first-message teaser is per ROW, computed once here rather than at each of the six
    // client surfaces that render it (§18 rule 1).
    const advisors = advisorRows.map((row) => {
      const rawResponse = row.expert_response as string | null;
      return {
        ...row,
        expertFirstMessage: rawResponse
          ? (rawResponse.length > 140 ? rawResponse.slice(0, 140) + '…' : rawResponse)
          : null,
      };
    });

    // §13: no advisor in a read-access status ⇒ `advisor: null` and an EMPTY list. An empty list
    // and "we did not look" are never rendered the same way by any caller, and nothing here
    // fabricates a placeholder advisor.
    res.json({ advisors, advisor: advisors[0] ?? null });
  } catch (error: any) {
    console.error('Get trip expert advisor error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/trips/:id/expert-advisor
 * Assign an expert to a trip — creates trip_expert_advisors record (status: pending).
 * Idempotent: if an active advisor exists, returns existing record.
 */
router.post('/trips/:id/expert-advisor', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    if (await refuseUnverifiedTravelerSender(res, userId)) return;

    const { id } = req.params;
    const { expertUserId, message } = req.body;

    if (!expertUserId) {
      return res.status(400).json({ error: 'expertUserId is required' });
    }

    const owns = await isTripOwner(id, userId);
    if (!owns) return res.status(404).json({ error: 'Trip not found' });

    const existing = await getExistingAdvisorRecord(id);
    if (existing) {
      return res.json({
        success: true,
        advisorId: existing.id,
        status: existing.status,
        existing: true,
      });
    }

    const expertOk = await isExpertApproved(expertUserId);
    if (!expertOk) {
      return res.status(404).json({ error: 'Expert not found or not approved' });
    }

    const destination = await getTripDestination(id);
    const queuePosition = await getExpertQueuePosition(destination);

    const { expertRequestId, advisorId } = await assignExpertAdvisor({
      userId, tripId: id, expertUserId, destination, queuePosition, message,
    });

    // Notify assigned expert (non-blocking)
    getTripLabel(id)
      .then(label => createExpertAssignmentNotification(expertUserId, id, label))
      .catch(err => console.warn('Could not create expert assignment notification:', err));

    res.json({ success: true, advisorId, expertRequestId, status: 'pending' });
  } catch (error: any) {
    console.error('Assign expert advisor error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/trips/:tripId/advisors — CHOOSING an expert from the slip.
 *
 * Ledger `2026-09-04-hire-from-slip`; the missing piece clause (c) of
 * `2026-09-04-slip-precondition` named. Until now the slip could hire only by AUTO-ROUTE
 * (`EscalationCTA` -> `POST /api/expert-requests` -> `lead-routing.service.ts`): the traveler
 * could ask for AN expert, never THIS one. This is the choose rail, and it is deliberately the
 * thinnest possible thing that can exist beside the routed one — the decisions live in
 * `hire-advisor.service.ts` and the row is written by the SAME `ensureTripAdvisorRow` a routed
 * lead uses. One author, one more caller (§18 rule 1).
 *
 * §14/§19 posture, spelled out because this endpoint takes an identity in its body:
 *   · the acting user is the SESSION's, the plan is the URL's, and ownership is re-verified
 *     server-side by the shared `verifyTripOwnership` — a body may not name either;
 *   · the body is parsed by the pick-based ALLOWLIST `tripAdvisorHireSchema`, so `status`,
 *     `workspaceStatus`, `planApprovalStatus` and `expertResponse` are unreachable from a request
 *     no matter what a caller sends. The row is born `pending` and only the expert can move it
 *     (Locked Decision 12: a PENDING advisor may not write to the plan);
 *   · no money, no rate and no amount is decided here — an invitation costs nothing.
 *
 * The event id is VERIFIED and then used only to NAME the event in the note. There is no
 * advisor->event column and this lane did not add one — see `hire-advisor.service.ts`.
 */
router.post('/trips/:tripId/advisors', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    if (await refuseUnverifiedTravelerSender(res, userId)) return;

    const parsed = tripAdvisorHireSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: EXPERT_ADDRESS_REQUIRED_MESSAGE });
    }
    const { tripId } = req.params;

    const outcome = await hireAdvisorFromSlip(
      {
        verifyTripOwnership,
        // Approved AND not the platform's reserved concierge account (`isExpertHireable`), so an
        // invite to that account is the ordinary 404 instead of the author's thrown refusal.
        isExpertApproved: isExpertHireable,
        // The event->trip pairing is answered by the SHARED resolver every item write rail uses
        // (migration 277, Locked Decision 29). A second "does this event belong to this trip?"
        // written here is the derivation-drift class §18 rule 1 names — and it is exactly where a
        // cross-trip event id would eventually be let through. The title read that follows is for
        // the note only, and happens ONLY once the pairing has been proven.
        resolveEventOnTrip: async (tid, eventId): Promise<HireAdvisorEventResolution> => {
          const link = await resolveItemEventLink(tid, true, eventId);
          if (!link.ok) return { ok: false, message: link.message };
          const [row] = await db
            .select({ title: userExperiences.title })
            .from(userExperiences)
            .where(eq(userExperiences.id, eventId))
            .limit(1);
          return { ok: true, title: row?.title ?? null };
        },
        ensureTripAdvisorRow,
        // The ONE statement of which account a public handle names (§18 rule 1) — the same function
        // the contact rail calls. The service resolves it only AFTER the ownership check.
        resolveExpertHandle: async (handle) => (await resolveEarnerByHandle(handle))?.id ?? null,
      },
      {
        tripId,
        userId,
        localExpertId: parsed.data.localExpertId ?? null,
        handle: parsed.data.handle ?? null,
        message: parsed.data.message ?? null,
        userExperienceId: parsed.data.userExperienceId ?? null,
      },
    );

    if (!outcome.ok) {
      return res.status(outcome.httpStatus).json({ error: outcome.message });
    }

    // Ancillary, and never allowed to break the operation that authorized it (§15b): the expert
    // is notified exactly as a routed lead notifies them, fire-and-forget.
    getTripLabel(tripId)
      .then(label => createExpertAssignmentNotification(outcome.expertUserId, tripId, label))
      .catch(err => console.warn('Could not create expert assignment notification:', err));

    return res.json({
      success: true,
      // Always `pending` — the invitation is sent, nothing is accepted. The traveler-facing copy
      // says "awaiting <name>" and never promises a response time we do not have (§13).
      status: outcome.status,
      // LOCKED DECISION 40: a request addressed by HANDLE gets no `users.id` back — the caller named
      // the expert publicly, so it has no use for their internal id and must not be handed one.
      // The legacy id-addressed path keeps its shape so `HireExpertDialog` is unchanged (it types
      // the field but does not read it; removing it there is LD 40 lane 2's follow-up).
      ...(outcome.addressedBy === 'id' ? { expertUserId: outcome.expertUserId } : {}),
      eventTitle: outcome.eventTitle,
    });
  } catch (error: any) {
    // `trip_expert_advisors` carries a UNIQUE (trip_id, local_expert_id) index while
    // `ensureTripAdvisorRow` skipped only PENDING/ACCEPTED rows — so re-inviting an expert who
    // previously REJECTED this plan collided. That was a real traveler action, not a server fault,
    // so it answers as a plain 409 instead of a 500.
    //
    // THE GAP IS CLOSED AT THE SHARED AUTHOR, as this comment predicted (ledger
    // `2026-09-04-advisor-row-one-author`): `upsertTripAdvisorRow` absorbs the collision — the
    // stored status simply outranks the invitation and the write is a no-op — so this arm is now
    // near-unreachable and stands only as belt-and-braces for any other unique collision.
    // NAMED, NOT TAKEN (§13): the success response above still reports the INVITATION (`pending`),
    // not the row's RESOLVED status, so a re-invite of an already-accepted expert now answers
    // "awaiting" where it used to answer 409. Surfacing the resolved status means widening
    // `HireAdvisorOutcome` and its stubs, which is this route's lane, not the author's.
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'That expert has already been asked about this plan.' });
    }
    console.error('Hire advisor from slip error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/expert/assigned-trips
 * Return all trips where the current user is an assigned expert.
 */
router.get('/expert/assigned-trips', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const trips = await getExpertAssignedTrips(userId);
    res.json(trips);
  } catch (error: any) {
    console.error('Get expert assigned trips error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/trips/mine/advisors — traveler-side mirror of /api/expert/assigned-trips (above).
 * Returns the SESSION traveler's own trips' real active advisor linkage
 * ({ trip_id, expert_id, status, expert_first_name, expert_last_name,
 * expert_profile_image_url }, pending|accepted). Built for chat.tsx's inline plan-events
 * feature (claude/chat-plan-events) to resolve which trip is "shared" with a given expert
 * conversation partner — the same real linkage getExpertAssignedTrips already gives the expert
 * side, mirrored in reverse. The expert name/avatar fields are additive (L2 home-honesty, ledger
 * `2026-09-07-home-honesty`): Home's Active experts panel lists these same real advisors.
 * Read-only, session-scoped (§14 — never a body-supplied userId).
 */
router.get('/trips/mine/advisors', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const advisors = await getTravelerTripAdvisors(userId);
    res.json(advisors);
  } catch (error: any) {
    console.error('Get traveler trip advisors error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/expert/bookings/:id/plan-snapshot — Sprint 2.1 expert plan handoff.
 *
 * The expert side of the funnel's "Find a Trip Planner" escalation: when a
 * booking request carries a tripId (the cart passes it at every escalation
 * point), the receiving expert can view the traveler's plan — trip basics,
 * itinerary items, and the plan items the traveler has routed to them.
 *
 * Access gate: the session user must be the booking's provider/expert (or an
 * admin). The traveler consented to the share by requesting help with this
 * trip. Read-only; all fields server-derived; nothing from req.body.
 *
 * ── W6 (Lane 1 Phase 1c): THIS READS THE TRIP, NOT THE CART ──────────────────
 * It used to call `storage.getCartItems(booking.travelerId)` and hand the expert
 * the traveler's whole basket — including their UNASSIGNED items (`|| !i.tripId`),
 * i.e. shopping for other trips entirely. That is the expert-cart pollution the
 * Trip-Gravity Audit found live, and ROUTING_STATE_CONTRACT §2 settles it: the
 * expert workspace reads `in_planning` + `with_expert` as "the plan", and is
 * marked **NEVER** on `ready_for_checkout` — purchase intent is not the expert's
 * business. So the plan list is now sourced from `itinerary_items` on THIS trip,
 * filtered to those two states. No cart query runs on this path at all.
 */
router.get('/expert/bookings/:id/plan-snapshot', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const booking = await storage.getServiceBooking(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });

    if (booking.providerId !== userId) {
      const requester = await storage.getUser(userId);
      if (!isAdminRole(requester?.role)) {
        return res.status(403).json({ message: 'Not your booking' });
      }
    }

    if (!booking.tripId) {
      return res.status(404).json({ message: 'No trip plan attached to this booking' });
    }

    const trip = await storage.getTrip(booking.tripId);
    if (!trip) return res.status(404).json({ message: 'Trip not found' });

    // The workstation's live-trip read (scope §1 W6: "already canonical — keep").
    const tripItems = await storage.getItineraryItems(trip.id);

    // W6: "the plan" as the contract defines it for an expert — this trip's own items in
    // `in_planning` or `with_expert`. Trip-scoped by construction, so an expert can never see the
    // traveler's other trips; `ready_for_checkout` and `purchased` are excluded because the
    // contract marks the expert workspace NEVER / READS-only on those, and a purchase list is not
    // what an expert is being asked to work on.
    const planItems = await db
      .select({
        id: itineraryItemsTable.id,
        title: itineraryItemsTable.title,
        itemType: itineraryItemsTable.itemType,
        dayNumber: itineraryItemsTable.dayNumber,
        locationName: itineraryItemsTable.locationName,
        estimatedCost: itineraryItemsTable.estimatedCost,
        scheduledDate: itineraryItemsTable.scheduledDate,
        routingStatus: itineraryItemsTable.routingStatus,
        providerServiceId: itineraryItemsTable.providerServiceId,
      })
      .from(itineraryItemsTable)
      .where(
        and(
          eq(itineraryItemsTable.tripId, trip.id),
          inArray(itineraryItemsTable.routingStatus, ["in_planning", "with_expert"]),
        ),
      );

    res.json({
      trip: {
        id: trip.id,
        title: trip.title,
        destination: trip.destination,
        startDate: trip.startDate,
        endDate: trip.endDate,
        numberOfTravelers: trip.numberOfTravelers,
        eventType: (trip as any).eventType ?? null,
      },
      itineraryItems: tripItems.slice(0, 100).map((i: any) => ({
        title: i.title,
        description: i.description,
        dayNumber: i.dayNumber,
        itemType: i.itemType,
        scheduledDate: i.scheduledDate ?? null,
      })),
      // Same field SHAPE the dialog already renders (name/type/price/quantity/city/scheduledDate),
      // now sourced from the plan. `quantity` is 1 because a plan item IS one item — it is not a
      // basket line with a multiplier; that was a cart-only concept and is mapped honestly rather
      // than dropped, so the client contract is unchanged. `routingStatus` is additive.
      planItems: planItems.slice(0, 100).map((i: any) => ({
        name: i.title ?? 'Item',
        type: i.providerServiceId ? 'service' : (i.itemType ?? 'item'),
        price: i.estimatedCost ?? null,
        quantity: 1,
        city: i.locationName ?? null,
        scheduledDate: i.scheduledDate ?? null,
        routingStatus: i.routingStatus,
      })),
    });
  } catch (error: any) {
    console.error('Get plan snapshot error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/trips/:id/suggestions
 * Return all expert suggestions for a trip. Trip owner sees all; expert sees their own.
 * A managing executive assistant (LD 52) reads the plan they are building — the same read as
 * the owner. Approving a suggestion stays on the owner-only PATCH below.
 */
router.get('/trips/:id/suggestions', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;

    const owner = await isTripOwner(id, userId);
    let expert = false;
    if (!owner) {
      expert = await isExpertAssignedToTrip(id, userId);
    }
    const delegate = !owner && !expert && await isManagingEaForTrip(id, userId);

    if (!owner && !expert && !delegate) {
      const exists = await tripExistsById(id);
      if (!exists) return res.status(404).json({ error: 'Trip not found' });
      return res.status(403).json({ error: 'Access denied' });
    }

    const suggestions = await getTripSuggestions(id, expert && !owner ? userId : undefined);
    res.json({ suggestions });
  } catch (error: any) {
    console.error('Get trip suggestions error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/trips/:id/suggestions
 * Expert submits a curated suggestion for a trip they are assigned to.
 */
router.post('/trips/:id/suggestions', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;
    const { type, dayNumber, description, estimatedCost } = req.body;
    let { title } = req.body;
    // LD 52 (option B, ledger `2026-09-24-suggestion-names-listing`): a suggestion may name ONE
    // platform listing. It is VERIFIED here — approved and active, the public read gate — and the
    // id is the only thing taken from the body; the name and price come from the row (§14).
    const rawServiceId = req.body?.providerServiceId;
    if (rawServiceId !== undefined && rawServiceId !== null && (typeof rawServiceId !== 'string' || !rawServiceId.trim())) {
      return res.status(400).json({ error: 'providerServiceId must be a listing id' });
    }

    const assigned = await isExpertAssignedToTrip(id, userId);
    if (!assigned) {
      return res.status(403).json({ error: 'You are not an assigned expert for this trip' });
    }

    let listing: Awaited<ReturnType<typeof resolveSuggestableListing>> = null;
    if (typeof rawServiceId === 'string') {
      listing = await resolveSuggestableListing(rawServiceId.trim());
      if (!listing) {
        return res.status(400).json({ error: "That listing isn't available on Traveloure right now, so it can't be suggested." });
      }
      if (!title) title = listing.name;
    }

    if (!type || !title) {
      return res.status(400).json({ error: 'type and title are required' });
    }

    const suggestionId = await createTripSuggestion({
      tripId: id, expertId: userId, type,
      dayNumber: dayNumber ?? null, title,
      description: description ?? null,
      // A listing's display estimate is its own published price unless the expert stated one.
      estimatedCost: estimatedCost ?? listing?.price ?? null,
      providerServiceId: listing?.id ?? null,
    });

    // GAP 3 fix (expert-loop object-flow audit, Jul 30 2026): the Suggest submission was
    // completely silent — no notification, so the traveler only discovers a pending suggestion by
    // manually revisiting the trip page. Mirrors the (correctly-wired) workspace-status
    // notification shape: `data.tripId` + `data.workspacePath` pointed at the traveler's own trip
    // view (never the expert workspace) so the notifications-page action button renders and
    // resolves. Best-effort: a notification failure never fails the suggestion create already
    // committed above.
    try {
      const trip = await storage.getTrip(id);
      if (trip?.userId) {
        await db.insert(notifications).values({
          userId: trip.userId,
          type: "itinerary_update",
          title: "New suggestion from your expert",
          message: `Your expert suggested "${title}" for your trip.`,
          relatedId: id,
          relatedType: "trip",
          data: { tripId: id, workspacePath: `/trip/${id}?tab=itinerary` },
        } as any);

        // W3-B ③: POST-APPROVAL suggestion created -> customer email, ONLY when the assignment's
        // plan is already approved (`plan_approval_status='approved'`). An in-planning suggestion
        // (NULL / 'changes_requested') stays bell-only, deliberately — the whole point of the
        // pre-approval phase is the expert iterating freely without emailing the customer on every
        // suggestion. `(tripId, localExpertId)` is unique (migration 164 `uniqueTripExpert`
        // index), so this is an exact-match lookup, not a "most recent advisor" pick. Best-effort,
        // inside the same try/catch as the bell insert above.
        const [advisor] = await db
          .select({ planApprovalStatus: tripExpertAdvisors.planApprovalStatus })
          .from(tripExpertAdvisors)
          .where(and(eq(tripExpertAdvisors.tripId, id), eq(tripExpertAdvisors.localExpertId, userId)))
          .limit(1);
        if (advisor?.planApprovalStatus === PLAN_APPROVAL_STATUSES[0] /* 'approved' */) {
          const customer = await storage.getUser(trip.userId);
          if (customer?.email) {
            await sendNewSuggestionEmail({
              toEmail: customer.email,
              firstName: customer.firstName ?? null,
              tripId: id,
              suggestionTitle: title,
              suggestionId,
            });
          }
        }
      }
    } catch (notifyErr) {
      console.error("[Expert] suggestion notify failed (non-fatal):", notifyErr);
    }

    res.json({ success: true, suggestionId });
  } catch (error: any) {
    console.error('Create trip suggestion error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * PATCH /api/trips/:id/suggestions/:suggestionId
 * Trip owner approves or rejects a suggestion.
 */
router.patch('/trips/:id/suggestions/:suggestionId', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id, suggestionId } = req.params;
    const { status, rejectionNote } = req.body;

    if (!status || !['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be "approved" or "rejected"' });
    }

    const owns = await isTripOwner(id, userId);
    if (!owns) return res.status(403).json({ error: 'Access denied' });

    const suggestion = await getPendingSuggestion(suggestionId, id);
    if (!suggestion) {
      return res.status(404).json({ error: 'Suggestion not found or already reviewed' });
    }

    const claimed = await updateSuggestionStatus(suggestionId, id, status, rejectionNote ?? null);
    if (!claimed) {
      // Lost a race: a concurrent decision already moved this suggestion off 'pending'.
      return res.status(409).json({ error: 'Suggestion already reviewed' });
    }

    let createdItemId: string | undefined;

    if (status === 'approved') {
      const itinerary = await getGeneratedItinerary(id);
      if (itinerary) {
        const itineraryData = itinerary.itinerary_data || {};
        const days: any[] = Array.isArray(itineraryData.days) ? itineraryData.days : [];

        const newActivity = {
          type: suggestion.type || 'activity',
          title: suggestion.title,
          description: suggestion.description || '',
          estimatedCost: suggestion.estimated_cost ? parseFloat(suggestion.estimated_cost) : undefined,
          time: '',
          expertCurated: true,
        };

        const targetDay = suggestion.day_number ?? 1;
        const dayEntry = days.find((d: any) => d.day === targetDay);

        if (dayEntry) {
          if (!Array.isArray(dayEntry.activities)) dayEntry.activities = [];
          dayEntry.activities.push(newActivity);
        } else {
          if (days.length > 0) {
            const lastDay = days[days.length - 1];
            if (!Array.isArray(lastDay.activities)) lastDay.activities = [];
            lastDay.activities.push(newActivity);
          } else {
            days.push({ day: targetDay, title: `Day ${targetDay}`, activities: [newActivity] });
          }
        }

        await updateGeneratedItineraryData(itinerary.id, { ...itineraryData, days });
      }

      // W3-A (FABLE-REVIEW): the legacy `generated_itineraries` write above lands in a jsonb blob
      // that `days`/`ItemsEditorPanel` in the expert Workstation — and the traveler's Trip Card —
      // do NOT read; both render from the canonical `itinerary_items` table (GET
      // /api/trips/:tripId/itinerary-items, §18). Without this, an "approved" suggestion never
      // actually materialized on the plan the traveler/expert look at — the doc's assumption that
      // "the existing suggestion-approve flow already applies approved suggestions into the
      // itinerary" did not hold for the canonical model. This closes that gap for every suggestion
      // (not just partner-catalog ones): approval now also creates a real itinerary_items row,
      // through the same storage path every other Add-panel source writes through.
      const created = await storage.createItineraryItem({
        tripId: id,
        title: suggestion.title,
        description: suggestion.description ?? undefined,
        itemType: suggestion.type || 'activity',
        dayNumber: suggestion.day_number ?? 1,
        estimatedCost: suggestion.estimated_cost ?? undefined,
        // LD 52 (option B): a listing-backed suggestion materializes as a BOOKABLE item — the
        // traveler can then route it to checkout. NULL (free text, or a since-deleted listing)
        // makes the same free-text item as before (§13).
        ...(suggestion.provider_service_id ? { providerServiceId: suggestion.provider_service_id } : {}),
        // D2: the suggestion this materializes is the expert-curated proposal the traveler just
        // approved (`expertCurated: true` above) — provenance is the expert who suggested it.
        origin: 'expert',
      } as any);
      createdItemId = created.id;
    }

    // Phase 2 auto-v+1 (ledger 2026-08-31-two-surfaces-one-handoff): if this trip is CURRENTLY
    // finalized, capture the just-approved suggestion as a new final version so the snapshot-rendered
    // Trip Card shows it immediately. Best-effort — the approval already committed; a re-final failure
    // must never turn a successful approval into a 500 (the change is captured on the next finalize).
    if (createdItemId) {
      try {
        await reFinalizeIfCurrentlyFinal(id, userId);
      } catch (err) {
        console.error('[suggestion-approve] auto re-finalize failed (non-fatal):', (err as any)?.message);
      }
    }

    res.json({ success: true, suggestion: { id: suggestionId, status }, itemId: createdItemId });
  } catch (error: any) {
    console.error('Review trip suggestion error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/trips/:tripId/traveler-profile
 * Returns traveler contact info for an assigned expert.
 */
router.get('/trips/:tripId/traveler-profile', isAuthenticated, async (req, res) => {
  try {
    const expertId = getUserId(req)!;
    if (!expertId) return res.status(401).json({ error: 'Not authenticated' });

    const { tripId } = req.params;

    const assigned = await isExpertAssignedToTrip(tripId, expertId);
    if (!assigned) {
      return res.status(403).json({ error: 'Not authorized to view this trip profile' });
    }

    const row: any = await getTravelerProfile(tripId);
    if (!row) {
      return res.status(404).json({ error: 'Trip not found' });
    }

    res.json({
      tripId: row.trip_id,
      tripTitle: row.trip_title,
      destination: row.destination,
      startDate: row.start_date,
      endDate: row.end_date,
      numberOfTravelers: row.number_of_travelers,
      travelerName: [row.first_name, row.last_name].filter(Boolean).join(' ') || 'Traveler',
      travelerEmail: row.email || null,
      profileImageUrl: row.profile_image_url || null,
    });
  } catch (error: any) {
    console.error('Get traveler profile error:', error);
    res.status(500).json({ error: error.message });
  }
});

// --------------------------------------------------------------------------
// Expert Workspace endpoints — ported VERBATIM from the imported-but-UNMOUNTED
// trips.routes.ts + experts.routes.ts (§9 shadow-route class). These power the
// expert trip workspace (workspace.tsx); the dark copies never served traffic
// (Vite catch-all → 200-HTML), so notes/commission/status-advance silently
// failed. Mounted here (app.use("/api", …)) so the paths lose their "/api" prefix.
// The dark copies are deleted in the same change so no stale twin remains.
// --------------------------------------------------------------------------

// POST /api/expert/assignments/:assignmentId/accept — expert accepts a PENDING advisory
// assignment (pending → accepted), so a newly-assigned trip has a path into the workspace.
// Owner-gated; the pending→accepted flip is atomic (§15) so a double-click accepts once.
router.post("/expert/assignments/:assignmentId/accept", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { assignmentId } = req.params;
    const assignment = await storage.getExpertAssignment(assignmentId);
    if (!assignment) return res.status(404).json({ message: "Assignment not found" });
    if (assignment.localExpertId !== userId) return res.status(403).json({ message: "Access denied" });
    // Step 7b (R323, R-n/R-q): when this pending row is a HANDOFF's proposal, accepting it IS the
    // handoff's accept — the fee is captured under its claim, and only then does the row reach a
    // write status. One accept, two doors; this door never bypasses the capture.
    {
      const { getTripHandoff, acceptHandoff } = await import("../services/handoff.service");
      const h = await getTripHandoff(assignment.tripId);
      if (h && h.status === "proposed" && h.assignedExpertId === userId) {
        const out = await acceptHandoff(h.id, userId);
        if (!out.ok) return res.status(out.status).json({ code: out.code, message: out.message });
        const refreshed = await storage.getExpertAssignment(assignmentId);
        return res.json(refreshed);
      }
    }
    // LANE A (brief 0): a plain accept reaches a WRITE status only with a PAID BASIS for this (trip, expert)
    // pair — a handoff whose fee is captured and whose work is open, or a non-handoff request carrying the
    // verified PaymentIntent. Anything else is refused BY NAME before the transition, so the atomic
    // conditional below is untouched and nothing is written. Amendment 3: once approval returns the pen the
    // handoff is `approved`, which is not a basis, so a re-accept is refused here too.
    {
      const { loadAdvisorAcceptBasis, advisorAcceptRefusal, ADVISOR_UNPAID_REFUSAL, ADVISOR_FINISHED_REFUSAL } = await import(
        "../services/advisor-accept-basis.service"
      );
      const finding = await loadAdvisorAcceptBasis(assignment.tripId, userId);
      const refusal = advisorAcceptRefusal(finding);
      if (refusal) {
        // Two facts, two codes (addendum 4): `finished` says the work is over, `unpaid` says nobody paid.
        const named = finding?.kind === "finished" ? ADVISOR_FINISHED_REFUSAL : ADVISOR_UNPAID_REFUSAL;
        return res.status(named.status).json({ code: named.code, message: named.message });
      }
    }
    const updated = await storage.acceptTripAssignment(assignmentId, userId);
    if (!updated) return res.status(409).json({ message: "Assignment is not pending (already accepted or rejected)" });
    res.json(updated);
  } catch (err) {
    console.error("[Expert] accept assignment error:", err);
    res.status(500).json({ message: "Failed to accept assignment" });
  }
});

// PATCH /api/expert/assignments/:assignmentId/workspace-status — transition-validated
// state machine (draft → in_review → delivered), assigned-expert-only.
router.patch("/expert/assignments/:assignmentId/workspace-status", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { assignmentId } = req.params;
    const { workspaceStatus, intent } = req.body;
    const validTransitions: Record<string, string[]> = {
      draft: ["in_review"],
      in_review: ["delivered"],
      delivered: [],
    };
    const isAdvance = intent === "advance";
    if (!isAdvance && (!workspaceStatus || !(workspaceStatus in validTransitions))) {
      return res.status(400).json({ message: "Invalid workspaceStatus. Must be: draft, in_review, or delivered" });
    }
    const assignment = await storage.getExpertAssignment(assignmentId);
    if (!assignment) return res.status(404).json({ message: "Assignment not found" });
    if (assignment.localExpertId !== userId) return res.status(403).json({ message: "Access denied" });
    const current = assignment.workspaceStatus ?? "draft";
    // Ruling 25: the server derives the next status; the client sends an intent, not a target.
    const nextStatus = isAdvance ? validTransitions[current]?.[0] : workspaceStatus;
    if (!nextStatus || !validTransitions[current]?.includes(nextStatus)) {
      return res.status(400).json({ message: `Cannot transition workspace status from '${current}'${nextStatus ? ` to '${nextStatus}'` : ""}. Allowed: ${validTransitions[current]?.join(", ") || "none"}` });
    }
    // Step 7b (R323, §12 step 5): when this (trip, expert) pair holds a live HANDOFF, delivering is
    // the handoff's deliver — refused while a suggestion is open or a scoped item is unbooked, and
    // checked BEFORE the workspace flip so the two never disagree. One deliver rule, two doors.
    let liveHandoffId: string | null = null;
    if (nextStatus === "delivered") {
      const { liveHandoffIdFor } = await import("../services/expert-suggestions.service");
      liveHandoffId = await liveHandoffIdFor(assignment.tripId, userId);
      if (liveHandoffId) {
        const { deliverHandoff } = await import("../services/handoff.service");
        // A yes/no the expert states about their own offer — never an amount or an identity (§14).
        const offerOnTripSupport = req.body?.offerOnTripSupport === true;
        const out = await deliverHandoff(liveHandoffId, userId, { offerOnTripSupport });
        if (!out.ok) return res.status(out.status).json({ code: out.code, message: out.message });
      }
    }
    // Task 1028: the helper flips the status AND writes the append-only item_transition_log row
    // (actor, from/to, timestamp) in one transaction — rulings 12/16/18. Pass the acting expert.
    // The status is server-derived (ruling 25): nextStatus, never the raw client value.
    const updated = await storage.updateExpertAssignmentWorkspaceStatus(assignmentId, nextStatus, current, userId);
    if (!updated) {
      // Lost the race — a concurrent call already moved this row off `current` (§15).
      return res.status(409).json({ message: `Cannot transition workspace status from '${current}' to '${nextStatus}'. A concurrent update already changed it.` });
    }

    // F2 (workstation-flows audit): delivery was SILENT — the expert advanced the status and the
    // traveler was never told, discovering changes only by reopening their trip. Notify the trip
    // owner on both outward transitions, mirroring the suggestion loop's notification symmetry.
    // Best-effort: a notification failure never fails the status change.
    try {
      const trip = await storage.getTrip(assignment.tripId);
      if (trip?.userId) {
        const copy =
          nextStatus === "in_review"
            ? { title: "Your itinerary is ready for review", message: "Your expert sent an itinerary update for your review." }
            : { title: "Your itinerary has been delivered", message: "Your expert marked your itinerary as complete." };
        await db.insert(notifications).values({
          userId: trip.userId,
          type: "itinerary_update",
          title: copy.title,
          message: copy.message,
          relatedId: assignment.tripId,
          relatedType: "trip",
          // The notifications page links via data.workspacePath — for a TRAVELER that must be
          // their own trip view, never the expert workspace.
          data: { tripId: assignment.tripId, workspacePath: `/trip/${assignment.tripId}?tab=itinerary` },
        } as any);

        // W3-B ①: plan DELIVERED -> customer email. Same trigger + same trip/userId already
        // resolved above for the bell insert; fired only on the outward `delivered` transition
        // (never `in_review`), never for a logged-out/no-account trip (trip.userId null-guarded
        // by the same `if` this sits inside). Best-effort — inside the same try/catch as the bell
        // insert, so a send failure never fails the already-committed workspace-status transition.
        if (nextStatus === "delivered") {
          const customer = await storage.getUser(trip.userId);
          if (customer?.email) {
            await sendPlanDeliveredEmail({
              toEmail: customer.email,
              firstName: customer.firstName ?? null,
              tripId: assignment.tripId,
            });
          }
        }
      }
    } catch (notifyErr) {
      console.error("[Expert] workspace-status notify failed (non-fatal):", notifyErr);
    }

    // R7 (GAP 2 fix, expert-loop object-flow audit, ratified Jul 30 2026): delivering the
    // bridged work is the trigger that completes any PAID `expert_requests` row bridging to this
    // same (trip, expert) pair, crediting the expert's R6 split as a HELD escrow earning (7-day
    // window, tied to the refund/dispute window — see earnings-hold.config.ts). Reuses
    // `completeExpertRequest`/`creditExpertReviewSplit` VERBATIM (the only crediting logic that
    // exists — PATCH /api/expert-requests/:id/complete had zero callers, this is the missing
    // trigger); no third copy is written. §14: amount comes from the stored, PI-verified
    // platform_revenue ledger row only. §15: idempotent — `completeExpertRequest`'s atomic
    // `status <> 'completed'` claim and `creditExpertReviewSplit`'s atomic
    // `expert_id IS NULL` claim both guard against double-credit on a repeated/racing delivered
    // flip. Best-effort: a credit failure never blocks the workspace-status transition already
    // committed above.
    if (nextStatus === "delivered") {
      try {
        const paidRequestIds = await getPaidUncompletedExpertRequestIds(assignment.tripId, userId);
        for (const requestId of paidRequestIds) {
          await completeExpertRequest(requestId, userId);
        }
      } catch (creditErr) {
        console.error("[Expert] delivered-transition expert-request credit failed (non-fatal):", creditErr);
      }
    }

    res.json(updated);
  } catch (err) {
    console.error("[Expert] workspace-status error:", err);
    res.status(500).json({ message: "Failed to update workspace status" });
  }
});

// POST /api/trips/:id/plan-review — the delivery handshake (QA_PUNCH_LIST W2-A, items 11+13+14b;
// migration 164). Customer signs off on a `delivered` plan (`decision: "approve"`) or sends it
// back (`decision: "request_changes"`, optional `note`). This is what flips the assigned expert's
// direct-edit mode to suggest-mode (see server/utils/plan-approval.ts + the item-write gates).
//
// FABLE-REVIEW: owner gate. Same predicate as the suggestion-approve handler above (`isTripOwner`
// — trips.userId only), NEVER getTripRole (CLAUDE.md L10: getTripRole never reads `trips` and
// under-grants the owner on several live gates; this handler must not inherit that class of bug).
router.post('/trips/:id/plan-review', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { id } = req.params;
    const { decision, note } = req.body ?? {};

    if (decision !== 'approve' && decision !== 'request_changes') {
      return res.status(400).json({ error: 'decision must be "approve" or "request_changes"' });
    }
    if (note !== undefined && typeof note !== 'string') {
      return res.status(400).json({ error: 'note must be a string' });
    }

    const owns = await isTripOwner(id, userId);
    if (!owns) return res.status(403).json({ error: 'Access denied' });

    // §15 posture: claim the candidate row first (find the one delivered advisor row — the
    // uniqueTripExpert index means at most one row per (trip, expert), so if more than one
    // expert has ever advised this trip we take the most recently assigned), then flip it with
    // the SAME 'delivered' precondition re-asserted in the UPDATE's WHERE clause — that is the
    // atomic conditional guard, not the earlier SELECT. A racing/duplicate request_changes call
    // loses the race because the first one already moved workspace_status off 'delivered', so
    // the second UPDATE matches 0 rows -> 409. A racing approve is naturally idempotent (both
    // converge on the same 'approved' end state).
    const [candidate] = await db
      .select({ id: tripExpertAdvisors.id, localExpertId: tripExpertAdvisors.localExpertId })
      .from(tripExpertAdvisors)
      .where(and(eq(tripExpertAdvisors.tripId, id), eq(tripExpertAdvisors.workspaceStatus, 'delivered')))
      .orderBy(desc(tripExpertAdvisors.assignedAt))
      .limit(1);

    if (!candidate) {
      return res.status(409).json({ error: 'This trip has no delivered plan awaiting review' });
    }

    // Step 7b (R323, R-s): a delivered HANDOFF on this plan is answered by the SAME decision — approve
    // pays the expert and returns the pen; request changes spends one of the two included rounds and
    // is refused once both are used (checked before the advisor row moves, so the two agree).
    let handoffAnswered = false;
    {
      const { getTripHandoff, approveHandoff, requestHandoffChanges } = await import('../services/handoff.service');
      const h = await getTripHandoff(id);
      if (h && h.status === 'delivered' && h.assignedExpertId === candidate.localExpertId) {
        const out =
          decision === 'approve'
            ? await approveHandoff(h.id, 'traveler', userId)
            : await requestHandoffChanges(h.id, userId, note ?? null);
        if (!out.ok) return res.status(out.status).json({ error: out.message, code: out.code });
        handoffAnswered = true;
      }
    }

    const setValues =
      decision === 'approve'
        ? { planApprovalStatus: PLAN_APPROVAL_STATUSES[0] /* 'approved' */, planApprovedAt: new Date() }
        : {
            planApprovalStatus: PLAN_APPROVAL_STATUSES[1] /* 'changes_requested' */,
            planReviewNote: note ?? null,
            workspaceStatus: 'draft', // send the expert back to work; re-delivery re-runs this handshake
          };

    // Task 1028: `request_changes` also flips workspaceStatus (delivered → draft), so it must
    // write its trip-scoped workspace_status_transition diary row in the SAME transaction as the
    // flip (rulings 12/16/18) — actor is the TRAVELER here, not the expert. The `approve` branch
    // changes no workspaceStatus, so it logs nothing.
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(tripExpertAdvisors)
        .set(setValues as any)
        .where(and(eq(tripExpertAdvisors.id, candidate.id), eq(tripExpertAdvisors.workspaceStatus, 'delivered')))
        .returning();
      if (row && decision === 'request_changes') {
        await logItemTransition(tx, {
          tripId: id,
          itemId: null, // trip-scoped event (ruling 16)
          eventType: 'workspace_status_transition',
          fromStatus: 'delivered',
          toStatus: 'draft',
          actorType: 'traveler',
          actorId: userId,
        });
      }
      return row;
    });

    if (!updated) {
      // Lost the race (a concurrent decision already moved this row off 'delivered').
      return res.status(409).json({ error: 'This trip has no delivered plan awaiting review' });
    }

    // LANE A amendment 4: approval returns the pen on EVERY path, not only the handoff's. This calls the
    // SAME author `approveHandoff` calls (`returnPenFor`, exported for this), so the rule has one copy and
    // the two paths cannot drift. Before this, an expert accepted on a path with no handoff kept a WRITE
    // status after approval, which is how suggestions could still be filed post-approval.
    if (decision === 'approve' && !handoffAnswered && updated.localExpertId) {
      const { returnPenFor } = await import('../services/handoff.service');
      // NOT caught (addendum 3). `approveHandoff` awaits its own `returnPen` with no catch
      // (`handoff.service.ts:680`), so a failed pen return fails that approval; this path does the same.
      // An approval must never be reported as done while the expert still holds a write status.
      await returnPenFor(id, updated.localExpertId);
    }

    // Reverse notification (item 14b): the expert learns the customer's decision without polling
    // the workspace. Mirrors the traveler-notify inserts above exactly (type, data shape); points
    // at the EXPERT's own workspace surface, never the traveler's trip view. Best-effort — a
    // notification failure never fails the decision already committed above.
    try {
      await db.insert(notifications).values({
        userId: updated.localExpertId,
        type: 'itinerary_update',
        title: decision === 'approve' ? 'Plan approved' : 'Changes requested',
        message:
          decision === 'approve'
            ? 'Your client approved the delivered plan.'
            : `Your client requested changes${note ? `: ${note}` : '.'}`,
        relatedId: id,
        relatedType: 'trip',
        data: { tripId: id, workspacePath: `/expert/workspace/${id}` },
      } as any);
    } catch (notifyErr) {
      console.error('[PlanReview] expert notify failed (non-fatal):', notifyErr);
    }

    // W3-B ②/④: CHANGES REQUESTED / plan APPROVED -> expert email, symmetric with the bell
    // insert directly above (same trigger, same recipient — the expert who delivered the plan).
    // Best-effort, own try/catch so an email failure never fails the decision already committed
    // by the atomic UPDATE above.
    try {
      const expertUser = await storage.getUser(updated.localExpertId);
      if (expertUser?.email) {
        if (decision === 'approve') {
          await sendPlanApprovedEmail({
            toEmail: expertUser.email,
            firstName: expertUser.firstName ?? null,
            tripId: id,
          });
        } else {
          await sendPlanChangesRequestedEmail({
            toEmail: expertUser.email,
            firstName: expertUser.firstName ?? null,
            tripId: id,
            note: note ?? null,
          });
        }
      }
    } catch (emailErr) {
      console.error('[PlanReview] expert email failed (non-fatal):', emailErr);
    }

    res.json({
      success: true,
      planApprovalStatus: updated.planApprovalStatus,
      workspaceStatus: updated.workspaceStatus,
    });
  } catch (error: any) {
    console.error('Plan review error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Per-item plan comments (QA_PUNCH_LIST W3-C item 12, migration 165) ────────────────────
// The communication half of the delivery loop: "can we do this earlier?" lives on the item,
// not in detached chat.

/**
 * FABLE-REVIEW: access gate. Same tri-predicate as the rest of this file — trip OWNER
 * (`isTripOwner`, trips.userId only), OR assigned advisor via the CANONICAL allow-list
 * predicate (`isTripAdvisor` from server/utils/trip-advisor.ts — pending|accepted|assigned
 * grant, rejected denies; NEVER `storage.isExpertAssignedToTrip`/the stale
 * `getExistingAdvisorRecord`-style `status IN ('pending','accepted')` filters, which
 * under-grant admin-confirmed 'assigned' experts), OR trip AUTHOR (`isTripAuthor` —
 * authored/speculative builds). Never `getTripRole` (CLAUDE.md L10: it never reads `trips`
 * and under-grants the owner).
 *
 * R150 (ledger `2026-09-27-pending-advisor-no-comments-fix`; implements R139, LD 12): POSTING a
 * comment is a WRITE onto the plan, so the advisor arm of the POST passes `{ write: true }` and asks
 * the CANONICAL §12 WRITE predicate `isTripAdvisorWithWriteAccess` (accepted/assigned — the status
 * list is never re-typed here). READING comments stays on `isTripAdvisor`, so a `pending` advisor
 * reads the thread while deciding — LD 12 keeps `pending` on every read surface.
 */
async function resolveItemCommentRole(
  tripId: string,
  userId: string,
  opts: { write?: boolean } = {},
): Promise<'owner' | 'expert' | 'author' | null> {
  if (await isTripOwner(tripId, userId)) return 'owner';
  const advisor = opts.write
    ? await isTripAdvisorWithWriteAccess(tripId, userId)
    : await isTripAdvisor(tripId, userId);
  if (advisor) return 'expert';
  if (await isTripAuthor(tripId, userId)) return 'author';
  return null;
}

const itemCommentBodySchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

/** Shared read: comment rows for an item, joined to the real author name (§13 — never fabricated). */
async function loadItemComments(itemId: string) {
  const rows = await db
    .select({
      id: tripItemComments.id,
      body: tripItemComments.body,
      createdAt: tripItemComments.createdAt,
      authorId: tripItemComments.authorId,
      authorFirstName: users.firstName,
      authorLastName: users.lastName,
    })
    .from(tripItemComments)
    .innerJoin(users, eq(users.id, tripItemComments.authorId))
    .where(eq(tripItemComments.itemId, itemId))
    .orderBy(tripItemComments.createdAt);

  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt,
    authorId: r.authorId,
    authorName: [r.authorFirstName, r.authorLastName].filter(Boolean).join(' ') || 'Member',
  }));
}

router.get('/trips/:tripId/items/:itemId/comments', isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const { tripId, itemId } = req.params;

    const role = await resolveItemCommentRole(tripId, userId);
    if (!role) return res.status(403).json({ error: 'Access denied' });

    const item = await storage.getItineraryItemByIdAndTrip(itemId, tripId);
    if (!item) return res.status(404).json({ error: 'Item not found in this trip' });

    const comments = await loadItemComments(itemId);
    res.json({ comments });
  } catch (error: any) {
    console.error('Get item comments error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/trips/:tripId/items/:itemId/comments', isAuthenticated, async (req, res) => {
  try {
    // §14: author is the SESSION user — never a body-supplied id.
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const { tripId, itemId } = req.params;

    const parsed = itemCommentBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'body must be a string of 1-2000 characters' });
    }

    // R150: a comment is a WRITE — a `pending` advisor is refused here (LD 12), while GET above keeps it.
    const role = await resolveItemCommentRole(tripId, userId, { write: true });
    if (!role) return res.status(403).json({ error: 'Access denied' });

    const item = await storage.getItineraryItemByIdAndTrip(itemId, tripId);
    if (!item) return res.status(404).json({ error: 'Item not found in this trip' });

    const [inserted] = await db
      .insert(tripItemComments)
      .values({ tripId, itemId, authorId: userId, body: parsed.data.body })
      .returning({ id: tripItemComments.id });

    // Reverse notification, mirroring the plan-review/suggestion notification inserts above
    // exactly (type, data shape). Owner comments -> notify the assigned expert at their
    // workspace path; expert comments -> notify the trip owner at their trip path. Author-mode
    // comments (authored/speculative builds) have no traveler owner and no guaranteed advisor —
    // skip silently, never fabricate a recipient. Best-effort: a notification failure never
    // fails the comment already committed above.
    try {
      if (role === 'owner') {
        const [advisor] = await db
          .select({ localExpertId: tripExpertAdvisors.localExpertId })
          .from(tripExpertAdvisors)
          .where(
            and(
              eq(tripExpertAdvisors.tripId, tripId),
              inArray(tripExpertAdvisors.status, [...TRIP_ADVISOR_ACCESS_STATUSES]),
            ),
          )
          .orderBy(desc(tripExpertAdvisors.assignedAt))
          .limit(1);
        if (advisor) {
          await db.insert(notifications).values({
            userId: advisor.localExpertId,
            type: 'itinerary_update',
            title: 'New comment on the plan',
            message: `Your client commented: "${parsed.data.body.slice(0, 140)}"`,
            relatedId: itemId,
            relatedType: 'trip',
            data: { tripId, itemId, workspacePath: `/expert/workspace/${tripId}` },
          } as any);
        }
      } else if (role === 'expert') {
        const trip = await storage.getTrip(tripId);
        if (trip?.userId) {
          await db.insert(notifications).values({
            userId: trip.userId,
            type: 'itinerary_update',
            title: 'New comment from your expert',
            message: `Your expert commented: "${parsed.data.body.slice(0, 140)}"`,
            relatedId: itemId,
            relatedType: 'trip',
            data: { tripId, itemId, workspacePath: `/trip/${tripId}?tab=itinerary` },
          } as any);
        }
      }
      // role === 'author': no counterpart to notify — skip silently.
    } catch (notifyErr) {
      console.error('[ItemComments] notify failed (non-fatal):', notifyErr);
    }

    const comments = await loadItemComments(itemId);
    const comment = comments.find((c) => c.id === inserted.id) ?? comments[comments.length - 1];
    res.status(201).json({ comment });
  } catch (error: any) {
    console.error('Create item comment error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/trips/:tripId/my-assignment — expert's assignment record (id + workspaceStatus).
router.get("/trips/:tripId/my-assignment", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { tripId } = req.params;
    const assignment = await storage.getTripExpertAdvisoryAssignment(tripId, userId);
    if (!assignment) return res.status(404).json({ message: "Not assigned to this trip" });
    res.json(assignment);
  } catch (err) {
    console.error("[Expert] getMyAssignment error:", err);
    res.status(500).json({ message: "Failed to get assignment" });
  }
});

// GET /api/trips/:tripId/expert-notes — BUILDER-SIDE ONLY (§21, hardened Aug 9 2026): assigned
// expert or ready-made author. trips.expert_notes is the Workstation's PRIVATE build notes
// ("Notes to yourself…") — the trip OWNER (the traveler) must never read it. Owner readability
// here was a live §21 leak: PlanCard components fetched this endpoint and rendered the private
// note as "Note from your expert". The traveler-facing note is trips.expert_traveler_note,
// delivered via the plancard payload — not this endpoint.
router.get("/trips/:tripId/expert-notes", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { tripId } = req.params;
    // §12 (hardened Aug 29 2026): the advisor branch resolves against the WRITE
    // allow-list (accepted/assigned), not bare assignment existence — a pending
    // or rejected advisor could previously reach the private build notes through
    // this rail, the one §21 endpoint the allow-list had missed.
    const advisorHasWriteAccess = await isTripAdvisorWithWriteAccess(tripId, userId);
    // Authoring mode (ready-made brief §2): the author reads their own build's notes.
    if (!advisorHasWriteAccess && !(await isTripAuthor(tripId, userId))) {
      return res.status(403).json({ message: "Not authorized to view notes for this trip" });
    }
    const expertNotes = await storage.getTripExpertNotes(tripId);
    res.json({ expertNotes });
  } catch (err) {
    console.error("[Expert] getExpertNotes error:", err);
    res.status(500).json({ message: "Failed to get expert notes" });
  }
});

// PATCH /api/trips/:tripId/expert-notes — auto-save. §12: WRITE-access advisor
// only (accepted/assigned — isTripAdvisorWithWriteAccess), same as every other
// advisor mutation path; previously any advisor ROW (pending/rejected included)
// passed. The ready-made-author branch stays GET-only, as before.
router.patch("/trips/:tripId/expert-notes", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { tripId } = req.params;
    const { expertNotes } = req.body;
    if (typeof expertNotes !== "string") return res.status(400).json({ message: "expertNotes must be a string" });
    if (!(await isTripAdvisorWithWriteAccess(tripId, userId))) {
      return res.status(403).json({ message: "Not assigned to this trip" });
    }
    // #1123: sanitize even though the field is private today (self-XSS only) —
    // closes the hole before the notes are ever surfaced to another viewer.
    await storage.updateTrip(tripId, { expertNotes: sanitizeInput(expertNotes) });
    res.json({ ok: true });
  } catch (err) {
    console.error("[Expert] saveExpertNotes error:", err);
    res.status(500).json({ message: "Failed to save expert notes" });
  }
});

// GET /api/trips/:tripId/commission — server-derived expert revenue-share breakdown
// (read-only; amount from the catalog/records, acting user from session — §14-clean).
router.get("/trips/:tripId/commission", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { tripId } = req.params;
    const assignment = await storage.getTripExpertAdvisoryAssignment(tripId, userId);
    // §12 same-class fix: existence alone let a REJECTED advisor read commission figures.
    // Deliberately the READ predicate, not the write one — this is a read surface, and §12
    // keeps `pending` on read surfaces (an invited expert previewing the gig before accepting);
    // only rejected/unknown statuses now fall through. Flagged for decision-maker confirmation.
    if (!assignment || !tripAdvisorStatusGrantsAccess(assignment.status)) {
      return res.status(403).json({ message: "Not assigned to this trip" });
    }

    // This endpoint is a fully fortified door to an empty room: auth-gated (§12 pending-advisor
    // read gate, #623, above), confirmed display-only (itineraryItems.bookingStatus is
    // client-settable but no money path reads it — see the grandfather note in
    // scripts/check-privileged-field-completeness.cjs), and consumed by no client yet (future:
    // the fee-attribution sidebar DISPLAY lane from the marketplace audit). When that lane lands,
    // switch the filter below off bookingStatus onto routingStatus/bookingId presence.
    const allItems = await storage.getItineraryItems(tripId);
    const CONFIRMED_STATUSES = ["planned", "confirmed", "in_progress", "booked"];
    const items = allItems.filter((item: any) =>
      CONFIRMED_STATUSES.includes(item.status) &&
      item.bookingStatus !== "cancelled"
    );

    // Expert-favorable split policy: expert_standard band (75% default) floor. Do NOT
    // lower without a product decision — it inverts the split in experts' disfavor.
    // Ruling 25: the fallback share resolves from fee_bands so admin edits apply live.
    const safeParseRate = (value: any, fallback: number): number => {
      const n = parseFloat(value);
      return Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback;
    };
    const { expertShareRate: fallbackExpertShare } = await getExpertSplitRates();
    const expertServices = await storage.getProviderServicesByStatus(userId, "active");
    // 1C charge-path repoint (docs/DECISIONS.md ruling 71): this displayed estimate must agree with
    // what the D1 resolver would actually CHARGE, so each service's owner share resolves through the
    // SAME `pickOwnerShareRate` precedence the cart/charge paths use — the direct D1 band (ruling 69
    // D6) outranking the dethroned per-service `revenueShareRate` snapshot (ruling 47). This is a live
    // recompute (itinerary estimatedCost × rate), NOT a historical read of an already-charged row, so
    // it is repointed rather than left as-is. The owner is fixed (this advisor), so the direct
    // resolution is memoised per category — no N+1 across the service list. An expert-owned line
    // refuses the provider lane and falls through to the snapshot/band exactly as before.
    const ownerRole = (
      await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1)
    )[0]?.role ?? null;
    const directByCategory = new Map<string, Awaited<ReturnType<typeof resolveDirectProviderRate>>>();
    const resolveOwnerShare = async (svc: any): Promise<number> => {
      const catKey = svc.categoryId ?? "__none__";
      let direct = directByCategory.get(catKey);
      if (!direct) {
        direct = await resolveDirectProviderRate({
          serviceOwnerUserId: userId,
          ownerRole,
          categoryId: svc.categoryId ?? null,
          serviceId: svc.id,
        });
        directByCategory.set(catKey, direct);
      }
      return pickOwnerShareRate({
        railsShareRate: null,
        direct,
        legacyShareRate: safeParseRate(svc.revenueShareRate, fallbackExpertShare),
      }).shareRate;
    };
    let expertRate = fallbackExpertShare;
    if (expertServices.length > 0) {
      let shareSum = 0;
      for (const svc of expertServices) shareSum += await resolveOwnerShare(svc);
      expertRate = shareSum / expertServices.length;
    }

    let totalGross = 0;
    let expertShare = 0;
    const itemBreakdown: Array<{ id: string; title: string; dayNumber: number | null; cost: number; revenueShareRate: number; expertEarning: number; platformFee: number }> = [];

    for (const item of items) {
      const cost = parseFloat(item.estimatedCost ?? "0");
      const rate = expertRate;
      const earning = cost * rate;
      const fee = cost - earning;
      totalGross += cost;
      expertShare += earning;
      itemBreakdown.push({
        id: item.id,
        title: item.title,
        dayNumber: item.dayNumber,
        cost,
        revenueShareRate: parseFloat(rate.toFixed(4)),
        expertEarning: earning,
        platformFee: fee,
      });
    }

    const platformFee = totalGross - expertShare;

    res.json({
      tripId,
      expertId: userId,
      totalGross: totalGross.toFixed(2),
      expertShare: expertShare.toFixed(2),
      platformFee: platformFee.toFixed(2),
      revenueShareRate: parseFloat(expertRate.toFixed(4)),
      itemCount: items.length,
      itemBreakdown: itemBreakdown.map(b => ({
        ...b,
        cost: b.cost.toFixed(2),
        expertEarning: b.expertEarning.toFixed(2),
        platformFee: b.platformFee.toFixed(2),
      })),
    });
  } catch (err) {
    console.error("[Commission] GET error:", err);
    res.status(500).json({ message: "Failed to calculate commission" });
  }
});

// GET /api/trips/:tripId/workspace-constraints — anchors/boundaries/energy + conflict detection.
router.get("/trips/:tripId/workspace-constraints", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const { tripId } = req.params;
    const owned = await verifyTripOwnership(tripId, userId);
    if (!owned) {
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (isAdminRole(user.role)) {
        // admins pass through
      } else {
        const assigned = await storage.isExpertAssignedToTrip(tripId, userId);
        // Authoring mode (ready-made brief §2): the author sees their own build's constraints.
        if (!assigned && !(await isTripAuthor(tripId, userId))) {
          return res.status(403).json({ message: "Access denied" });
        }
      }
    }

    const trip = await storage.getTrip(tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });

    const [anchors, boundaries, energyRecords, items] = await Promise.all([
      storage.getTemporalAnchors(tripId),
      storage.getDayBoundaries(tripId),
      storage.getEnergyTracking(tripId),
      storage.getItineraryItems(tripId),
    ]);

    const { detectAnchorImpacts } = await import('../services/logistics-presets.service');
    const anchorConflicts: Array<{
      anchorId: string;
      anchorType: string;
      description: string;
      impacts: Array<{ type: string; message: string; severity: 'warning' | 'critical' }>;
    }> = [];
    for (const anchor of anchors) {
      const impacts = await detectAnchorImpacts(tripId, anchor.id);
      if (impacts.length > 0) {
        anchorConflicts.push({
          anchorId: anchor.id,
          anchorType: anchor.anchorType,
          description: anchor.description || anchor.anchorType,
          impacts,
        });
      }
    }

    // Idea (day_number NULL): not on a day — boundaries are per-day, so an Idea never joins this map.
    const itemsByDay = new Map<number, typeof items>();
    for (const item of datedItems(items)) {
      if (!itemsByDay.has(item.dayNumber)) itemsByDay.set(item.dayNumber, []);
      itemsByDay.get(item.dayNumber)!.push(item);
    }

    const boundaryViolations: Array<{ dayNumber: number; violation: string; severity: 'warning' | 'critical' }> = [];

    for (const boundary of boundaries) {
      const dayItems = itemsByDay.get(boundary.dayNumber) || [];

      if (boundary.latestActivityEnd && dayItems.length > 0) {
        for (const item of dayItems) {
          const itemTime = item.endTime || item.startTime;
          if (itemTime && itemTime > boundary.latestActivityEnd) {
            boundaryViolations.push({
              dayNumber: boundary.dayNumber,
              violation: `Item "${item.title}" ends at ${itemTime}, past the Day ${boundary.dayNumber} limit of ${boundary.latestActivityEnd}`,
              severity: 'warning',
            });
          }
        }
      }

      if (boundary.mustReturnToHotel && dayItems.length > 0) {
        const hasHotel = dayItems.some(i => {
          const t = (i.itemType || '').toLowerCase();
          return t === 'hotel' || t === 'accommodation' || t === 'lodging';
        });
        if (!hasHotel) {
          boundaryViolations.push({
            dayNumber: boundary.dayNumber,
            violation: `Day ${boundary.dayNumber} requires return to hotel but no accommodation item is scheduled`,
            severity: 'warning',
          });
        }
      }
    }

    let optimizerScores: Record<string, number> | null = null;
    const latestComparison = await storage.getLatestComparisonByTripId(tripId);
    if (latestComparison) {
      const latestVariant = await storage.getLatestVariantByComparisonId(latestComparison.id);
      if (latestVariant) {
        const scoreMetrics = await storage.getVariantMetricsByKeys(latestVariant.id, ['balance_score', 'wellness_score', 'pace_score', 'diversity_score']);
        if (scoreMetrics.length > 0) {
          optimizerScores = {};
          for (const m of scoreMetrics) {
            optimizerScores[m.metricKey] = parseFloat(m.value as string);
          }
        }
      }
    }

    res.json({
      anchors,
      dayBoundaries: boundaries,
      energyTracking: energyRecords,
      anchorConflicts,
      boundaryViolations,
      optimizerScores,
      tripExperienceType: trip.experienceType || null,
    });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to fetch workspace constraints", error: error.message });
  }
});

// GET /api/trips/:tripId/transport-gaps — QA_PUNCH_LIST item 21, the rules-first transport-gap
// checker (server/services/transport-gap.service.ts). Same principal set as workspace-constraints
// (owner ‖ assigned-expert ‖ authored-build author ‖ admin) via the canonical authorizeTripLogistics.
router.get("/trips/:tripId/transport-gaps", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ message: "Not authenticated" });
    const denied = await authorizeTripLogistics(req.params.tripId, userId, "GET /api/trips/:tripId/transport-gaps");
    if (denied) return res.status(denied.status).json({ message: denied.message });

    const trip = await storage.getTrip(req.params.tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });

    const { analyzeTransportGaps } = await import('../services/transport-gap.service');
    const analysis = await analyzeTransportGaps(req.params.tripId);
    res.json(analysis);
  } catch (error: any) {
    res.status(500).json({ message: "Failed to analyze transport gaps", error: error.message });
  }
});

// POST /api/trips/:tripId/calculate-energy — per-day energy depletion; owner/admin/expert.
router.post("/trips/:tripId/calculate-energy", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ message: "Not authenticated" });
    const trip = await storage.getTrip(req.params.tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });
    // Pure computation over the plan's items; persists nothing (F1 Phase 0).
    const denied = await authorizeTripLogistics(req.params.tripId, userId, `${req.method} ${req.path}`, { requireWriteAccess: false });
    if (denied) return res.status(denied.status).json({ message: denied.message });

    const items = await storage.getItineraryItems(req.params.tripId);

    // Idea (day_number NULL): not on a day — energy is per-day, so an Idea is excluded here.
    const dayMap = new Map<number, typeof items>();
    for (const item of datedItems(items)) {
      const day = item.dayNumber;
      if (!dayMap.has(day)) dayMap.set(day, []);
      dayMap.get(day)!.push(item);
    }

    const energyByDay: Array<{ dayNumber: number; startingEnergy: number; activityDepletion: number; endingEnergy: number; breakdown: Array<{ itemId: string; title: string; energyCost: number }> }> = [];

    for (const [dayNumber, dayItems] of Array.from(dayMap)) {
      let depletion = 0;
      const breakdown: Array<{ itemId: string; title: string; energyCost: number }> = [];

      for (const item of dayItems) {
        const cost = item.energyCost || 20;
        depletion += cost;
        breakdown.push({ itemId: item.id, title: item.title, energyCost: cost });
      }

      const startingEnergy = 100;
      const endingEnergy = Math.max(0, startingEnergy - depletion);

      energyByDay.push({ dayNumber, startingEnergy, activityDepletion: depletion, endingEnergy, breakdown });

      await storage.saveEnergyTracking({
        tripId: req.params.tripId,
        dayNumber,
        startingEnergy,
        activityDepletion: depletion,
        endingEnergy,
        recoveryNeeded: endingEnergy < 20,
        recoveryReason: endingEnergy < 20 ? `Energy critically low (${endingEnergy}%) - consider lighter activities` : null,
        energyBreakdown: breakdown,
      });
    }

    res.json({
      tripId: req.params.tripId,
      totalDays: energyByDay.length,
      energyByDay,
      warnings: energyByDay.filter(d => d.endingEnergy < 30).map(d => `Day ${d.dayNumber}: energy drops to ${d.endingEnergy}%`),
    });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to calculate energy", error: error.message });
  }
});

// POST /api/trips/:tripId/generate-presets — logistics presets from a template; owner/admin/expert.
router.post("/trips/:tripId/generate-presets", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ message: "Not authenticated" });
    const trip = await storage.getTrip(req.params.tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });
    const denied = await authorizeTripLogistics(req.params.tripId, userId, `${req.method} ${req.path}`, { requireWriteAccess: true });
    if (denied) return res.status(denied.status).json({ message: denied.message });

    const { templateSlug, eventDate, userExperienceId } = req.body;
    if (!templateSlug || !eventDate) {
      return res.status(400).json({ message: "templateSlug and eventDate are required" });
    }

    const { generatePresetsForTrip } = await import('../services/logistics-presets.service');
    const result = await generatePresetsForTrip(
      req.params.tripId,
      templateSlug,
      eventDate,
      userExperienceId
    );
    res.status(201).json(result);
  } catch (error: any) {
    res.status(500).json({ message: "Failed to generate presets", error: error.message });
  }
});

export default router;
