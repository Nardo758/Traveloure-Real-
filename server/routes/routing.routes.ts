/**
 * PER-ITEM ROUTING TRANSITIONS (W1) — Trip-Canon Lane 1 (Reconcile), Phase 1b.
 *
 * Governing docs: docs/briefs/RECONCILE_PHASE1_SCOPE.md (§1 W1, §3 Phase 1b, §4),
 * docs/briefs/ROUTING_STATE_CONTRACT.md (§1 state machine, §2 contract matrix, §4 enforcement).
 *
 * ONE endpoint: POST /api/trips/:tripId/items/:itemId/route  body { to: <RoutingStatus> }
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE STATE MACHINE THIS ENDPOINT MAY DRIVE (contract §1, as drawn)
 * ─────────────────────────────────────────────────────────────────────────────
 *     in_planning ──► with_expert ──► in_planning         (expert return)
 *          │
 *          └────────► ready_for_checkout ──► purchased
 *                             │                  │
 *                             ▼                  ▼
 *                       in_planning        in_planning    (refund/cancel reversal)
 *
 * This endpoint owns the FOUR traveler/expert edges only:
 *     in_planning        → with_expert
 *     with_expert        → in_planning        (un-route, or the expert-return edge)
 *     in_planning        → ready_for_checkout
 *     ready_for_checkout → in_planning
 *
 * It does NOT own, and REFUSES:
 *   • `→ purchased` — checkout is its SOLE writer (contract §2), atomic with the booking
 *     write. Accepting it here would let a client mark an unpaid item purchased. 403.
 *   • `purchased → in_planning` — the refund/cancellation path is its SOLE writer, atomic
 *     with the refund. A traveler must not be able to un-purchase a paid item by hand. 409.
 *     ONE exception, and it is not "by hand" over a PAID item (R157, ledger
 *     `2026-09-27-retry-failed-payment`): the owner's `purchased → ready_for_checkout` "Try again"
 *     on an item whose linked booking FAILED payment (read off the booking row, §14). It reverts
 *     through that same sole reverser, then takes the ordinary `in_planning → ready_for_checkout`
 *     edge — two diary rows, no new writer of either edge.
 *   • `with_expert → ready_for_checkout` — NOT AN EDGE ON THE MACHINE. The item must return
 *     to `in_planning` first. Skipping the return would let purchase intent be set on an item
 *     the expert still holds, which is precisely the "expert receives a purchase list"
 *     pollution the audit found live. 409.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ROLE ENFORCEMENT — IN CODE, NOT CONVENTION (contract §4)
 * ─────────────────────────────────────────────────────────────────────────────
 *   → ready_for_checkout : TRIP OWNER ONLY. Purchase intent is traveler-only; the contract
 *                          matrix marks the expert workspace **NEVER** on this state.
 *   → with_expert        : trip owner only (the traveler sends work to the expert).
 *   → in_planning        : trip owner (un-route) OR — only when the item currently sits in
 *                          `with_expert` — the assigned expert (the expert-return edge, the
 *                          single cell where the expert workspace has WRITES).
 *
 * Owner resolution deliberately does NOT go through `getTripRole` (scope §4 forbids routing
 * new mutations through it; L10 records that it never reads `trips`, so a trip's own owner
 * gets no role from it). We resolve the owner the way `authorizeTripLogistics` does — the
 * canonical `verifyTripOwnership` on `trips.userId` — PLUS an explicit `trip_collaborators`
 * role='owner' row, which is the other half of the same principal (createTrip writes both;
 * the three raw-SQL minters write only the `trips` row). Either one is the owner.
 *
 * The expert branch uses the canonical WRITE predicate `isTripAdvisorWithWriteAccess`
 * (server/utils/trip-advisor.ts): accepted|assigned PASS, pending/rejected/unknown DENY (Locked
 * Decision 12 — a pending advisor reads, never writes). Never a bespoke query.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * CONCURRENCY
 * ─────────────────────────────────────────────────────────────────────────────
 * The flip is an ATOMIC CONDITIONAL UPDATE — `WHERE id = :item AND trip_id = :trip AND
 * routing_status = :expectedFrom`, with `expectedFrom` taken from the read this request
 * validated against. 0 rows updated ⇒ someone else moved the item between our read and our
 * write ⇒ 409, never a blind overwrite. The state transition IS the concurrency guard (§15
 * discipline applied to a non-money state machine).
 *
 * After a successful flip the projection is reconciled (`syncItemProjection`). Projection
 * failure never fails the transition: the routing status is the source of truth, the cart is
 * the derived view, and the reconciler is re-runnable.
 */
import { isoTimestamp } from "@shared/iso-timestamp";
import { activateTripTransport } from "../services/trip-transport-legs.service";
import { travelTimeServiceEnabled } from "../config/travel-time.config";
import { Router } from "express";
import { getUserId } from "../utils/auth";
import { z } from "zod";
import { and, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { itineraryItems, notifications, serviceBookings, tripCollaborators, trips, ROUTING_STATUSES, type RoutingStatus } from "@shared/schema";
import { ITEM_BOOKING_STATUS_VOCABULARY, itemBookingStatusEntry } from "@shared/booking-visibility";
import { isAuthenticated } from "../replit_integrations/auth";
import { storage } from "../storage";
import { verifyTripOwnership } from "../utils/trip-ownership";
import { isTripAdvisorWithWriteAccess, tripHasWriteAccessAdvisor } from "../utils/trip-advisor";
import { syncItemProjection } from "../services/cart-projection.service";
import { revertPurchasedItemsForBooking } from "../services/item-routing.service";
import { logItemTransition } from "../services/item-transition-log.service";
import { finalizeTrip, getLatestTripFinal, TripNotFoundError } from "../services/trip-finalize.service";
import { itemHasOpenSet, openOptionSets } from "../services/plan-option-sets.service";
import { logger } from "../infrastructure/logger";

const router = Router();

function sessionUserId(req: any): string | undefined {
  return getUserId(req)!;
}

/**
 * States this endpoint may set. `purchased` is deliberately absent from the accepted set —
 * it is rejected with an explanation rather than silently 400'd as "invalid", because it IS
 * a valid routing status, just not one this caller owns.
 */
const TRANSITIONABLE = ["in_planning", "with_expert", "ready_for_checkout"] as const;

const routeBodySchema = z.object({
  // Validated against the canonical ROUTING_STATUSES (shared/schema.ts) so the endpoint and
  // the column can never drift; the owner check on `purchased` happens after parsing.
  to: z.enum(ROUTING_STATUSES as unknown as [RoutingStatus, ...RoutingStatus[]]),
});

/** The legal `from` states for each `to` this endpoint may drive (contract §1 as drawn). */
const LEGAL_FROM: Record<(typeof TRANSITIONABLE)[number], readonly RoutingStatus[]> = {
  with_expert: ["in_planning"],
  ready_for_checkout: ["in_planning"],
  in_planning: ["with_expert", "ready_for_checkout"],
};

/** True when `userId` is the trip's owner — trips.userId OR a trip_collaborators owner row. */
async function isTripOwner(tripId: string, userId: string): Promise<boolean> {
  if (await verifyTripOwnership(tripId, userId)) return true;
  const [row] = await db
    .select({ role: tripCollaborators.role })
    .from(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.tripId, tripId),
        eq(tripCollaborators.userId, userId),
        eq(tripCollaborators.role, "owner"),
      ),
    )
    .limit(1);
  return !!row;
}

router.post("/api/trips/:tripId/items/:itemId/route", isAuthenticated, async (req, res) => {
  let retryInFlightBookingId: string | null = null;
  try {
    const userId = sessionUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const { tripId, itemId } = req.params;

    const parsed = routeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: `"to" must be one of: ${TRANSITIONABLE.join(", ")}`,
        validRoutingStatuses: ROUTING_STATUSES,
      });
    }
    const to = parsed.data.to;

    // `purchased` is checkout-only (contract §2). Not a 400 — the value is valid, the CALLER
    // is not authorized to write it, and the reversal off it is refund-only.
    if (to === "purchased") {
      return res.status(403).json({
        message:
          "routing_status 'purchased' is written only by the checkout confirm path, atomically with the booking (ROUTING_STATE_CONTRACT §2); the reversal off it is refund-only.",
      });
    }

    // Read the item scoped to the trip in the URL — an item id from another trip must not be
    // reachable by pairing it with a trip the caller happens to own.
    const [item] = await db
      .select({
        id: itineraryItems.id,
        tripId: itineraryItems.tripId,
        routingStatus: itineraryItems.routingStatus,
        bookingId: itineraryItems.bookingId,
      })
      .from(itineraryItems)
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
      .limit(1);

    if (!item) return res.status(404).json({ message: "Itinerary item not found on this trip" });

    // §E3 (ledger `2026-09-29-a3-option-sets`): an item that is the slot of an OPEN comparison is
    // not decided yet, so it is routed nowhere until the traveler chooses or closes the comparison.
    if (to !== "in_planning" && (await itemHasOpenSet(itemId))) {
      return res.status(409).json({
        code: "open_option_set",
        message: "Choose between the places you're comparing before sending this on",
      });
    }

    let from = item.routingStatus as RoutingStatus;

    // ── Role gate (contract §4, enforced in code) ──────────────────────────────────────
    const owner = await isTripOwner(tripId, userId);
    let actor: "owner" | "expert";
    if (owner) {
      actor = "owner";
    } else if (to === "in_planning" && from === "with_expert" && (await isTripAdvisorWithWriteAccess(tripId, userId))) {
      // Locked Decision 12 (Phase 3 batch 2): this is an ITEM WRITE, so it takes the WRITE statuses
      // (accepted/assigned) — a `pending` advisor, including a booking concierge's read-only grant
      // (LD 51), may read the plan but not move its items. It used the READ predicate.
      // The ONE cell where the expert workspace has WRITES: returning a refined item to the
      // traveler's plan. An expert may not un-route a `ready_for_checkout` item, and may not
      // send an item to themselves.
      actor = "expert";
    } else {
      return res.status(403).json({
        message:
          to === "ready_for_checkout"
            ? "Only the traveler who owns this trip can mark an item for checkout (purchase intent is traveler-only)."
            : "Not authorized to route items on this trip",
      });
    }

    // ── Idempotent no-op: already in the requested state. Not a transition, so no edge is
    // traversed and no 409 is warranted; a double-clicked button must not error. Still
    // reconciles the projection so a divergent cart self-heals.
    if (from === to) {
      const projection = await safeSync(itemId);
      return res.json({ itemId, tripId, from, to, changed: false, actor, projection });
    }

    // ── "TRY AGAIN" AFTER A FAILED PAYMENT (R157, ledger `2026-09-27-retry-failed-payment`;
    // decision-maker ruled Sep 27, 2026: "re-project the item into the cart through the existing
    // ready_for_checkout writer (no new add path), then open checkout"). Authorization flips an item
    // `purchased` and clears its cart line BEFORE the card is charged (§15b); when the charge then
    // FAILS, Stripe's `payment_intent.payment_failed` event moves the booking to `failed` and leaves the
    // item `purchased` with no cart line — so "Try again" opened a checkout without the item in it.
    //
    // ONLY the owner, ONLY → ready_for_checkout, ONLY from `purchased`, and ONLY when the item's OWN
    // linked booking is — read off the DB row here, never taken from the client (§14) — in a status
    // whose ONE vocabulary entry offers the retry (`ITEM_BOOKING_STATUS_VOCABULARY`, R154; §18 rule 1:
    // the rail does not restate which statuses those are). A purchased item whose booking is live,
    // disputed, cancelled or anything else keeps every refusal it had. `failed` is terminal —
    // `promotePaidCheckout` refuses it and records a late success as a reconciliation exception — so
    // reverting cannot race a promotion. The revert itself happens BELOW, after every refusal has
    // had its say, so a refused request writes nothing.
    let failedPaymentRetry = false;
    if (actor === "owner" && to === "ready_for_checkout" && from === "purchased" && item.bookingId) {
      const [linked] = await db
        .select({ status: serviceBookings.status })
        .from(serviceBookings)
        .where(eq(serviceBookings.id, item.bookingId))
        .limit(1);
      failedPaymentRetry = !!linked && itemBookingStatusEntry(linked.status).action === "retry_checkout";
    }

    // ── A FINALIZED PLAN IS NOT RE-PLANNED THROUGH THIS RAIL (ledger
    // `2026-09-26-card-routing-read-only`; Locked Decision 42 D8; audit G1, VERIFIED: the Trip
    // Card's "Send to expert" returned 200 on a finalized plan). Refused whatever the client draws:
    // sending an item to an expert, and pulling one back into planning, are PLANNING changes and a
    // finalized plan is Reopened on the slip first. Two edges stay open, by name:
    //   · owner → ready_for_checkout — BOOKING a finalized plan is what Finalize is for (the
    //     Finalize chooser's "Book it myself", LD 42 D2 / R-F, stages items here after the flip).
    //     DECISION-MAKER RULING (Sep 26, 2026): allowed ONLY for an item IN THE CURRENT
    //     `trip_finals` VERSION that is NOT already purchased; anything else is a 409. Staging stays
    //     on this rail — it does not move into the finalize call.
    //   · expert with_expert → in_planning — returning routed work, so an item routed before the
    //     plan was finalized is never stranded with the expert.
    const [tripRow] = await db
      .select({ finalizedAt: trips.finalizedAt })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);
    if (tripRow?.finalizedAt) {
      const expertReturn = actor === "expert" && from === "with_expert" && to === "in_planning";
      const ownerBooking = actor === "owner" && to === "ready_for_checkout";
      if (!expertReturn && !ownerBooking) {
        return res.status(409).json({
          code: "plan_finalized",
          message: "This plan is finalized. Reopen it on the slip to change how its items are routed.",
          from,
          to,
        });
      }
      if (ownerBooking) {
        // Already bought: a purchased row, or one carrying a booking, is never staged again — except
        // the one whose payment FAILED (R157 above): nothing was bought, and the finalized plan's
        // "Try again" is exactly the booking Finalize exists for. It still has to be in the final.
        if (!failedPaymentRetry && (from === "purchased" || item.bookingId)) {
          return res.status(409).json({
            code: "already_purchased",
            message: "This item is already purchased.",
            from,
            to,
          });
        }
        // Only what the finalized plan actually contains: the CURRENT (latest) final version's items.
        const latestFinal = await getLatestTripFinal(tripId);
        const finalItems = ((latestFinal?.snapshot as any)?.items ?? []) as Array<{ id?: string }>;
        if (!finalItems.some((f) => f?.id === itemId)) {
          return res.status(409).json({
            code: "not_in_final",
            message:
              "This item is not part of the finalized plan. Reopen the plan and finalize it again to book it.",
            from,
            to,
          });
        }
      }
    }

    // ── "SEND TO EXPERT" NEEDS AN EXPERT (ledger `2026-09-26-send-to-expert-needs-expert`; audit
    // G2, VERIFIED: a plan with no advisor accepted the transition and the item then read "with
    // your expert" while nobody would ever see it). An advisor in a §12 WRITE status (accepted /
    // assigned) must be on the plan. Without one the traveler gets an expert first — the rail's
    // "Hand off to a local expert", which runs the existing lead → admin-confirm path; this rail
    // creates no lead of its own.
    if (to === "with_expert" && !(await tripHasWriteAccessAdvisor(tripId))) {
      return res.status(409).json({
        code: "no_expert_assigned",
        message: "No expert is assigned to this plan yet. Hand it off to a local expert first.",
        from,
        to,
      });
    }

    // ── R157: the failed payment's item goes back to planning through the ONE reverser
    // (`revertPurchasedItemsForBooking` — the refund path's own `purchased → in_planning` author,
    // never a second writer of that edge), scoped to THIS item and attributed to the traveler who
    // pressed "Try again". It is an atomic conditional (`WHERE booking_id = … AND routing_status =
    // 'purchased'`); 0 rows means the item moved underneath us, answered like any other lost race.
    // The ordinary `in_planning → ready_for_checkout` edge below then re-projects the cart line.
    if (failedPaymentRetry && item.bookingId) {
      const { reverted } = await revertPurchasedItemsForBooking(item.bookingId, {
        itemId,
        actorType: "traveler",
        actorId: userId,
        // The read above decided; THIS makes it safe. The revert re-checks the booking's status in
        // its own UPDATE, so a booking that stopped being "failed" in between reverts nothing.
        requireBookingStatusIn: RETRY_CHECKOUT_BOOKING_STATUSES,
      });
      if (reverted === 0) {
        return res.status(409).json({
          message: "Item routing state changed concurrently; re-read and retry.",
          expectedFrom: from,
        });
      }
      from = "in_planning";
    }
    // R157 — the SECOND step (in_planning → ready_for_checkout + the cart line) is a separate
    // writer, deliberately not one transaction with the revert (decision-maker, Sep 27, 2026). A
    // failure here leaves the item in planning with no cart line — recoverable by pressing "Add to
    // checkout" again, but otherwise silent — so every failure point below says so, with the booking.
    const retryBookingId = failedPaymentRetry ? item.bookingId : null;
    retryInFlightBookingId = retryBookingId;
    const logRetryStepFailure = (reason: string, extra: Record<string, unknown> = {}) => {
      if (!retryBookingId) return;
      logger.error(
        { bookingId: retryBookingId, itemId, tripId, reason, ...extra },
        "retry-after-failed-payment: item reverted to planning but not re-projected into the cart (recoverable by re-adding)",
      );
    };

    // ── Legal-edge validation (contract §1 state machine, as drawn) ────────────────────
    const legalFrom = LEGAL_FROM[to];
    if (!legalFrom.includes(from)) {
      logRetryStepFailure("illegal_edge", { from, to });
      return res.status(409).json({
        message: illegalEdgeMessage(from, to),
        from,
        to,
        legalFrom,
      });
    }

    // ── Atomic conditional flip + diary row, ONE transaction (Lane S, ruling 18). The
    // `expectedFrom` CAS is unchanged: if the row moved underneath us the UPDATE matches 0 rows
    // and we 409 rather than clobber (and write no diary row — no edge was traversed). On a
    // traveler/expert edge a diary failure MAY fail the request (500, transition rolled back) —
    // the money-path swallow contract applies only to checkout/refund, not here.
    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(itineraryItems)
        .set({ routingStatus: to, updatedAt: new Date() })
        .where(
          and(
            eq(itineraryItems.id, itemId),
            eq(itineraryItems.tripId, tripId),
            eq(itineraryItems.routingStatus, from),
          ),
        )
        .returning({ id: itineraryItems.id, routingStatus: itineraryItems.routingStatus });

      if (rows.length > 0) {
        await logItemTransition(tx, {
          tripId,
          itemId,
          eventType: "status_transition",
          fromStatus: from,
          toStatus: to,
          actorType: actor === "owner" ? "traveler" : "expert",
          actorId: userId,
        });
      }
      return rows;
    });

    if (updated.length === 0) {
      logRetryStepFailure("routing_flip_lost_race", { expectedFrom: from });
      return res.status(409).json({
        message: "Item routing state changed concurrently; re-read and retry.",
        expectedFrom: from,
      });
    }

    // ── W2: reconcile the cart projection with the new state. Never fails the transition.
    const projection = await safeSync(itemId);
    if ((projection as { action?: string }).action === "error") logRetryStepFailure("projection_error");

    return res.json({ itemId, tripId, from, to, changed: true, actor, projection });
  } catch (err) {
    if (retryInFlightBookingId) {
      logger.error(
        { err, bookingId: retryInFlightBookingId, reason: "exception" },
        "retry-after-failed-payment: item reverted to planning but not re-projected into the cart (recoverable by re-adding)",
      );
    }
    logger.error({ err }, "routing transition failed");
    return res.status(500).json({ message: "Failed to route item" });
  }
});

/**
 * The booking statuses whose ONE vocabulary entry offers "Try again" (R154 `retry_checkout`) — derived
 * from the table, never restated (§18 rule 1). The revert re-checks the booking against this list
 * inside its own UPDATE.
 */
const RETRY_CHECKOUT_BOOKING_STATUSES: readonly string[] = Object.entries(ITEM_BOOKING_STATUS_VOCABULARY)
  .filter(([, entry]) => entry.action === "retry_checkout")
  .map(([status]) => status);

function illegalEdgeMessage(from: RoutingStatus, to: RoutingStatus): string {
  if (from === "purchased") {
    return "A purchased item is returned to planning only by the refund/cancellation path, atomically with the refund (ROUTING_STATE_CONTRACT §1).";
  }
  if (from === "with_expert" && to === "ready_for_checkout") {
    return "with_expert → ready_for_checkout is not an edge on the state machine: return the item to in_planning first (ROUTING_STATE_CONTRACT §1).";
  }
  return `Illegal transition ${from} → ${to} (ROUTING_STATE_CONTRACT §1).`;
}

/** Reconcile the projection without ever failing the (already-committed) transition. */
async function safeSync(itemId: string) {
  try {
    return await syncItemProjection(itemId);
  } catch (err) {
    logger.error({ err, itemId }, "cart projection sync failed after routing transition (re-runnable)");
    return { action: "error" as const };
  }
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TRIP CARD DELIVERY — FINALIZE / REOPEN (Console Realign ruling R-F)
 * ─────────────────────────────────────────────────────────────────────────────
 * Governing doc: docs/briefs/CONSOLE_REALIGN_BRIEF.md, R-F.
 *
 * `POST /api/trips/:tripId/finalize` — owner-gated (the canonical `verifyTripOwnership`, per
 * R-F, not the extended owner-or-collaborator check above — Finalize is a traveler-only handover,
 * not a shared routing edge). Atomic conditional flip `finalized_at: NULL -> now()`; already-set
 * is NOT an error — idempotent 200 `{ alreadyFinalized: true }`. Writes a trip-scoped
 * (`itemId: null`) diary row `plan_finalized` in the SAME transaction as the flip (Lane S ruling
 * 18/16 pattern — mirrors `variant_applied` in plancard.routes.ts). Fires a best-effort
 * `trip_card_ready` notification (never fails the already-committed finalize). Reports
 * `stagedCount` — items in `ready_for_checkout` — for the client to WARN on, never to block: this
 * is a rendering flip, not a money event (R-F).
 *
 * `POST /api/trips/:tripId/reopen` — same owner gate; atomic conditional flip `finalized_at: SET
 * -> NULL`; already-open is idempotent 200. Diary row `plan_reopened`. No notification (R-F).
 *
 * Both use the SAME diary vocabulary/module as the per-item routing edges above (one append-only
 * log), but neither touches `itinerary_items.routing_status` — this is trip-level state only.
 */

router.post("/api/trips/:tripId/finalize", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const { tripId } = req.params;

    // Idea 12 (approved Dec 10): the board finalizes when the traveler PICKS A PATH, so the one finalize call takes
    // that path. Optional for a caller that already chose (the slip's own flow); a path outside the three is refused
    // rather than ignored, so a typo cannot read as "finalized anyway".
    const pickedPath = (req.body ?? {}).path;
    if (pickedPath !== undefined && !["myself", "agent", "expert"].includes(String(pickedPath))) {
      return res.status(400).json({ code: "unknown_path", message: "Choose how you want to book it" });
    }

    const trip = await storage.getTrip(tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });

    if (!(await verifyTripOwnership(tripId, userId))) {
      return res.status(403).json({ message: "Only the trip owner can finalize this plan" });
    }

    // R125 (ledger `2026-09-29-a3-option-sets`): a plan with an open comparison is not decided, so
    // it is not finalized. Checked at the route, before the one finalize author; a comparison opened
    // in the instant between this read and the flip is the stated limit (it stays open on the slip).
    const openSets = await openOptionSets(tripId);
    if (openSets.length > 0) {
      return res.status(409).json({
        code: "open_option_sets",
        message: "Choose between the places you're comparing before you finalize",
        openSets,
      });
    }

    // ONE finalize author (§18 rule 1): the versioned trip_finals snapshot + the finalized_at flip
    // + the plan_finalized diary row all live in finalizeTrip's single transaction (Trip Card
    // rebuild Phase 1, ledger 2026-08-31-two-surfaces-one-handoff). The route keeps ownership, the
    // best-effort notification, and the staged-items warning.
    let result;
    try {
      result = await finalizeTrip(tripId, userId);
    } catch (err) {
      if (err instanceof TripNotFoundError) {
        return res.status(404).json({ message: "Trip not found" });
      }
      throw err;
    }

    // `flipped` (finalized_at NULL→now on this call) preserves the route's previous
    // `updated.length > 0` semantics exactly — the notification and the diary row fire ONLY on the
    // flip, never on an idempotent re-final.
    if (!result.flipped) {
      // Already finalized — double-click / retry, or a re-final that wrote a new version without
      // re-flipping the render signal. Idempotent, not an error (R-F).
      return res.json({
        alreadyFinalized: true,
        finalizedAt: isoTimestamp(result.finalizedAt),
        finalVersion: result.version,
        finalCreated: result.finalCreated,
      });
    }

    // Best-effort notification — the finalize above already committed; a notify failure must
    // never turn a successful finalize into a 500. Same traveler-facing deep-link shape the rest
    // of the codebase uses (booking-actions.ts, trips.routes.ts): `workspacePath` starting
    // "/trip/" is what makes `resolveNotificationLink` (client/src/lib/notification-icons.tsx)
    // resolve to `/plans/:tripId` instead of the expert-workspace fallback.
    //
    // Dedup against the T-48h auto-handover scheduler (trip-card-handover-scheduler.service.ts):
    // if that scheduler already nudged this trip, a later manual Finalize must not send a SECOND
    // "Your Trip Card is ready" notification. Mirrors the scheduler's own NOT EXISTS predicate
    // (same (userId, type, data->>'tripId') triple) exactly.
    if (trip.userId) {
      try {
        const [existing] = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, trip.userId),
              eq(notifications.type, "trip_card_ready"),
              sql`${notifications.data} ->> 'tripId' = ${tripId}`,
            ),
          )
          .limit(1);

        if (!existing) {
          await storage.createNotification({
            userId: trip.userId,
            type: "trip_card_ready",
            title: "Your Trip Card is ready",
            message: `Your Trip Card for ${trip.destination || "your trip"} is ready to view.`,
            relatedId: tripId,
            relatedType: "trip",
            data: { tripId, workspacePath: `/trip/${tripId}?tab=itinerary` },
          } as any);
        }
      } catch (err) {
        logger.error({ err, tripId }, "trip_card_ready notification failed after finalize (non-fatal)");
      }
    }

    // A8 (R228): behind the flag, Finalize runs activate-transport — the plan's items become
    // trip-scoped `proposed` legs through the ONE travel-time service. Best-effort after the
    // commit (§15b): a leg failure never turns a successful finalize into an error.
    let transportLegsCreated: number | undefined;
    if (travelTimeServiceEnabled()) {
      try {
        transportLegsCreated = (await activateTripTransport(tripId)).created;
      } catch (err) {
        logger.error({ err, tripId }, "activate-transport after finalize failed (non-fatal)");
      }
    }

    // Staged-items warning surface (R-F: WARN, never block). Read after the commit — this trip's
    // own items, no cross-trip leak.
    const [stagedRow] = await db
      .select({ n: count() })
      .from(itineraryItems)
      .where(and(eq(itineraryItems.tripId, tripId), eq(itineraryItems.routingStatus, "ready_for_checkout")));

    return res.json({
      alreadyFinalized: false,
      finalizedAt: isoTimestamp(result.finalizedAt),
      stagedCount: Number(stagedRow?.n ?? 0),
      finalVersion: result.version,
      ...(transportLegsCreated !== undefined ? { transportLegsCreated } : {}),
      finalCreated: result.finalCreated,
    });
  } catch (err) {
    logger.error({ err }, "trip finalize failed");
    return res.status(500).json({ message: "Failed to finalize plan" });
  }
});

router.post("/api/trips/:tripId/reopen", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const { tripId } = req.params;

    const trip = await storage.getTrip(tripId);
    if (!trip) return res.status(404).json({ message: "Trip not found" });

    if (!(await verifyTripOwnership(tripId, userId))) {
      return res.status(403).json({ message: "Only the trip owner can reopen this plan" });
    }

    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(trips)
        .set({ finalizedAt: null })
        .where(and(eq(trips.id, tripId), isNotNull(trips.finalizedAt)))
        .returning({ id: trips.id });

      if (rows.length > 0) {
        await logItemTransition(tx, {
          tripId,
          itemId: null,
          eventType: "plan_reopened",
          actorType: "traveler",
          actorId: userId,
        });
      }
      return rows;
    });

    // Idempotent either way — already-open (never finalized, or already reopened) is not an error.
    return res.json({ alreadyOpen: updated.length === 0, finalizedAt: null });
  } catch (err) {
    logger.error({ err }, "trip reopen failed");
    return res.status(500).json({ message: "Failed to reopen plan" });
  }
});

export default router;
