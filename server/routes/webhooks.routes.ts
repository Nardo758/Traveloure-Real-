/**
 * Webhook handlers for third-party verification services.
 * Mounted at /api/webhooks in routes.ts.
 *
 * IMPORTANT: These routes receive raw request bodies because the server's
 * express.json() middleware captures req.rawBody via its `verify` callback.
 * Stripe webhook signature verification MUST use req.rawBody (Buffer), NOT req.body.
 */

import { Router } from "express";
import Stripe from "stripe";
import { storage } from "../storage";
import { revenueTrackingService } from "../services/revenue-tracking.service";
import { stripePaymentService } from "../services/stripe-payment.service";
import { activateVerificationHeldListings } from "../services/publish-verification.service";
// Batch L1: the identity form is resolved from the database, and a status write reports its row count.
import { identityStatusFromEventType } from "@shared/identity-verification";
import { resolveIdentityForm, writeIdentityStatus } from "../services/identity-verification.service";
import { dispatchModerationEvent } from "../automations/moderation/runtime";
import { db } from "../db";
import { localExpertForms, serviceProviderForms, serviceBookings, webhookEvents, adminNotifications, users } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import { getStripeSecretKey, getStripeWebhookSecret } from "../utils/stripe-key";
import { handleStripeDispute } from "../services/stripe-dispute.service";
import { markCheckoutPaymentFailed } from "../services/checkout-claim.service";
import { isCanonicalBookingEmailPersistenceError } from "../services/canonical-booking-email.service";
import {
  claimWebhookEvent,
  completeWebhookClaim,
  DISPUTE_EVENT_TYPES,
  failWebhookClaim,
  runUnderWebhookClaimTx,
  withExpandedDisputeCharge,
  WebhookClaimInFlightError,
} from "../services/webhook-claim.service";
import {
  CONNECT_FINANCIAL_EVENT_AUTOMATION_IDS,
  dispatchPaymentEvent,
} from "../automations/payments/runtime";
import { resendWebhookHandler } from "../services/resend-webhook";

const router = Router();

const stripe = new Stripe(getStripeSecretKey()!, {
  apiVersion: "2024-12-18.acacia" as any,
});

// POST /api/webhooks/stripe-identity
// Uses req.rawBody (Buffer) captured by the server's JSON verify callback for signature verification.
router.post("/stripe-identity", async (req: any, res) => {
  const sig = req.headers["stripe-signature"] as string | undefined;
  const webhookSecret = process.env.STRIPE_IDENTITY_WEBHOOK_SECRET;
  let event: any;

  if (webhookSecret) {
    if (!sig) {
      return res.status(400).json({ message: "Missing Stripe-Signature header" });
    }
    if (!req.rawBody) {
      return res.status(500).json({ message: "Raw body unavailable for signature verification" });
    }
    try {
      event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
    } catch (err: any) {
      console.error("Stripe Identity signature verification failed:", err.message);
      return res.status(400).json({ message: `Webhook signature error: ${err.message}` });
    }
  } else {
    // Dev/test mode: no secret configured — only allow in non-production environments
    if (process.env.NODE_ENV === "production") {
      return res.status(400).json({ message: "STRIPE_IDENTITY_WEBHOOK_SECRET must be set in production" });
    }
    try {
      event = typeof req.body === "object" ? req.body : JSON.parse(req.rawBody?.toString() ?? "{}");
    } catch (err: any) {
      return res.status(400).json({ message: "Invalid JSON body" });
    }
  }

  const session = event.data?.object;
  const userId: string | undefined = session?.metadata?.user_id;
  const formType: string | undefined = session?.metadata?.form_type;

  if (!userId) return res.json({ received: true });

  // L1-1 and L1-2 (AUDIT-BACKOFFICE-OPS.md batch L1): A LOST IDENTITY EVENT WAS A DEAD END.
  //
  // This handler used to catch its own database failure, log it, and still answer
  // `{received: true}`, so Stripe recorded a successful delivery and never retried. The core Stripe
  // processor in this same file states the opposite rule at the top of its own comment: "Finish
  // durable processing before acknowledging Stripe, so transient failures can be retried rather
  // than becoming silently successful deliveries." This handler is now held to it.
  //
  // The second half was quieter. `form_type` came from Stripe metadata and chose a TABLE, and the
  // write was a bare `WHERE user_id` with no row count, so an event naming the wrong form type (or
  // an account whose form row was created after the session) wrote nothing and reported success.
  // The form is now resolved from the database, and a write that touches no rows is a failure, not
  // a no-op.
  //
  // WHY A ZERO-ROW WRITE ALSO RETURNS 5xx. It is not obviously transient, and a retry loop on a
  // permanently unresolvable event is real waste. But the alternative is the behaviour this lane
  // exists to delete: an event Stripe believes was handled, a person left in `processing`, and
  // nothing anywhere recording it. Stripe retries on its own schedule for about three days and then
  // marks the event failed in its dashboard, which is a durable record an operator can actually
  // see; and the commonest cause of a zero-row write is a race the retry simply wins, because the
  // form row is created moments later. A noisy recoverable failure beats a silent terminal one.
  try {
    const mapped = identityStatusFromEventType(event.type);
    const resolved = mapped ? await resolveIdentityForm(userId, formType) : null;
    if (mapped && !resolved) {
      console.error(
        `[webhooks/stripe-identity] ${event.type} for user ${userId}: no expert or provider form row ` +
        `exists, so there is nothing to write this status onto (metadata form_type was ` +
        `${formType ?? "absent"}). Refusing to ACK.`,
      );
      return res.status(500).json({ message: "No application form for this account" });
    }

    if (event.type === "identity.verification_session.verified") {
      const ft = resolved!.formType;
      const written = await writeIdentityStatus({ formType: ft, userId, status: "verified", verifiedAt: new Date() });
      if (written === 0) {
        console.error(
          `[webhooks/stripe-identity] verified for user ${userId}: the ${ft} form status write ` +
          `matched ZERO rows. Refusing to ACK so Stripe retries.`,
        );
        return res.status(500).json({ message: "Verification status write matched no rows" });
      }
      // QA_PUNCH_LIST.md P0 auto-activation sweep: identity verifying may be the LAST
      // outstanding half of the publish predicate for this user (the whole predicate for
      // experts; one of two for providers) — re-evaluate and promote any approved+draft
      // held listings. No-ops safely if the provider side is still unverified.
      await dispatchModerationEvent(
        "moderation.verification-held-listing-activation",
        event.type,
        session,
        { userId },
        () => activateVerificationHeldListings(userId),
      ).catch((err) =>
        // Still non-fatal: the status write above is the durable fact, and L1-4 gave the owner's own
        // re-check the SAME promotion, so a failure here is no longer the only chance it gets.
        console.error("[webhooks/stripe-identity] activateVerificationHeldListings failed (non-fatal):", err)
      );
    } else if (mapped && resolved) {
      // requires_input, processing and canceled, through the ONE shared mapping. The handler used
      // to recognise `requires_input` alone, so a session Stripe moved back to `processing` or that
      // the person abandoned left our status wherever it had been.
      const written = await writeIdentityStatus({ formType: resolved.formType, userId, status: mapped });
      if (written === 0) {
        console.error(
          `[webhooks/stripe-identity] ${event.type} for user ${userId}: the ${resolved.formType} ` +
          `form status write matched ZERO rows. Refusing to ACK so Stripe retries.`,
        );
        return res.status(500).json({ message: "Verification status write matched no rows" });
      }
    }
  } catch (err) {
    // L1-1: a database failure is NOT a successful delivery. 5xx so Stripe retries.
    console.error("Stripe Identity webhook DB update error:", err);
    return res.status(500).json({ message: "Identity webhook processing failed" });
  }

  res.json({ received: true });
});

// POST /api/webhooks/persona — RETIRED (Persona KYB removed Aug 2026)
// Business verification now flows through the Stripe account.updated webhook below.
router.post("/persona", (_req, res) => {
  res.status(410).json({ message: "Persona KYB webhook retired. Business verification is now Stripe Connect-derived." });
});

// ─── Core Stripe event processor ────────────────────────────────────────────
// Finish durable processing before acknowledging Stripe, so transient failures
// can be retried rather than becoming silently successful deliveries.
//
// Responsibilities:
//   1. Deduplication  — check webhook_events for already-processed event IDs
//   2. Event logging  — INSERT into webhook_events before any business logic
//   3. Business logic — switch on event.type (account, transfer, payment)
//   4. Mark complete  — UPDATE webhook_events.processed=true or record error
//
// Any unhandled error is surfaced via the error column on webhook_events and
// will appear in GET /api/admin/webhooks/unprocessed for manual review.
export async function processStripeWebhookEvent(event: Stripe.Event): Promise<void> {
  // ── Row 98, option (b) (ledger `2026-10-30-row98-webhook-dedupe-replay`) ──
  // A dispute's handler already takes a transaction, so its claim, its work and its completion share ONE: a throw
  // rolls the claim back with the work and the next delivery re-runs it. The charge is fetched first, outside the
  // transaction (no Stripe call inside it). Every other event keeps the separate claim below.
  if (event.id && DISPUTE_EVENT_TYPES.has(String(event.type))) {
    await processConnectDisputeEvent(event);
    return;
  }

  // ── 1. Claim (PAY-1 §3, ledger `2026-10-15-pay1-payment-checks`) ──────────
  // Stripe guarantees at-least-once delivery; the same event ID can arrive twice, and two deliveries
  // can arrive at once. The old check-then-insert on webhook_events.processed let both run. The
  // decision is now ONE atomic claim on platform_webhook_consumers (consumer 'connect'): a completed
  // claim is a replay and skipped; a live one held by another delivery answers 500 so Stripe retries.
  const claim = event.id ? await claimWebhookEvent(event, "connect", event) : ({ claimed: true } as const);
  if (!claim.claimed) {
    if (claim.reason === "completed") {
      console.info(`[WEBHOOK] Duplicate event ${event.id} (${event.type}) already completed — skipping`);
      return;
    }
    throw new WebhookClaimInFlightError(event.id, "connect");
  }

  // ── 2. Event log insert ───────────────────────────────────────────────────
  // ON CONFLICT DO NOTHING handles any concurrent delivery of the same event.
  await db.execute(sql`
    INSERT INTO webhook_events (stripe_event_id, event_type, processed, raw_payload)
    VALUES (
      ${event.id},
      ${event.type},
      FALSE,
      ${JSON.stringify(event)}::jsonb
    )
    ON CONFLICT (stripe_event_id) DO NOTHING
  `);

  let processingError: string | null = null;

  try {
    // ── 3. Business logic ─────────────────────────────────────────────────
    switch (event.type) {
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        const userId = account.metadata?.userId;

        // ── Restriction detection ─────────────────────────────────────────────
        // Stripe sets requirements.disabled_reason when it restricts or suspends
        // an account (compliance violation, dispute, etc.). This can happen AFTER
        // an expert is already approved and receiving leads, so we must detect it
        // at webhook time and alert admins immediately — not just at onboarding.
        const disabledReason = account.requirements?.disabled_reason;
        const isRestricted =
          disabledReason !== null && disabledReason !== undefined && disabledReason !== "";

        // Canonical stripeConnectStatus for this event
        const newStripeConnectStatus = isRestricted
          ? "restricted"
          : account.details_submitted && account.charges_enabled && account.payouts_enabled
          ? "complete"
          : account.details_submitted
          ? "pending"
          : "not_started";

        // ── Path A: Update via metadata.userId (normal onboarding flow) ───────
        if (userId) {
          const userStatus =
            !isRestricted && account.details_submitted && account.charges_enabled && account.payouts_enabled
              ? "active"
              : account.details_submitted
              ? "under_review"
              : "onboarding_incomplete";

          await storage.updateUserStripeAccount(userId, account.id, userStatus);

          await db
            .update(localExpertForms)
            .set({ stripeConnectStatus: newStripeConnectStatus } as any)
            .where(eq(localExpertForms.userId, userId));
        }

        // ── Path B: Restriction alert via stripeAccountId lookup ─────────────
        // Stripe compliance events often lack metadata.userId. We resolve the
        // expert by matching account.id against local_expert_forms.stripe_account_id.
        // Fire an admin notification if an already-approved expert gets restricted.
        const expertByAccount = await db
          .select()
          .from(localExpertForms)
          .where(eq(localExpertForms.stripeAccountId, account.id))
          .limit(1);

        if (expertByAccount.length > 0) {
          const expert = expertByAccount[0];

          // Sync status (only if Path A didn't already write the same row)
          if (!userId || expert.userId !== userId) {
            await db
              .update(localExpertForms)
              .set({ stripeConnectStatus: newStripeConnectStatus } as any)
              .where(eq(localExpertForms.id, expert.id));
          }

          // Alert admin when an approved expert's account becomes restricted.
          // The expert may still appear in lead routing and be receiving leads
          // but will be unable to receive payouts — admin must act immediately.
          if (newStripeConnectStatus === "restricted" && expert.status === "approved") {
            await db.insert(adminNotifications).values({
              type: "expert_stripe_restricted",
              message:
                `Expert ${expert.id} Stripe account restricted: ` +
                `${disabledReason ?? "unknown reason"}`,
              reason: "stripe_account_restricted",
            } as any);

            console.error(
              `[STRIPE RESTRICTION] Expert ${expert.id} ` +
              `(${expert.firstName ?? ""} ${expert.lastName ?? ""}) ` +
              `account restricted. Reason: ${disabledReason}`
            );
          }
        }

        // ── Path D: Derive businessVerificationStatus for service providers ──
        // Stripe Connect Express performs its own KYB during Express onboarding.
        // We map the account's verification signals to businessVerificationStatus
        // so providers no longer need a separate Persona check. This replaces the
        // retired Persona webhook handler.
        //
        // Lookup: users.stripeAccountId → users.id → serviceProviderForms.userId
        // (serviceProviderForms has no stripeAccountId column; the Connect account ID
        //  is stored only on the users row.)
        //
        // Mapping:
        //   rejected.* disabled_reason          → "failed"
        //   details_submitted + charges_enabled → "verified"
        //   details_submitted only              → "submitted"  (mid-onboarding, manual fallback)
        //   anything else                       → "pending"
        const userByConnectId = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.stripeAccountId, account.id))
          .limit(1);

        if (userByConnectId.length > 0) {
          const provUserId = userByConnectId[0].id;
          const [providerForm] = await db
            .select({
              id: serviceProviderForms.id,
              businessVerificationStatus: serviceProviderForms.businessVerificationStatus,
            })
            .from(serviceProviderForms)
            .where(eq(serviceProviderForms.userId, provUserId))
            .limit(1);

          if (providerForm) {
            const newBizStatus =
              (disabledReason && /^rejected/i.test(disabledReason))
                ? "failed"
                : (!isRestricted && account.details_submitted && account.charges_enabled)
                ? "verified"
                : account.details_submitted
                ? "submitted"
                : "pending";

            if (newBizStatus !== providerForm.businessVerificationStatus) {
              await db
                .update(serviceProviderForms)
                .set({ businessVerificationStatus: newBizStatus } as any)
                .where(eq(serviceProviderForms.id, providerForm.id));
              console.log(
                `[WEBHOOK] account.updated: provider userId=${provUserId} ` +
                `businessVerificationStatus → ${newBizStatus} (connectId=${account.id})`
              );
              // QA_PUNCH_LIST.md P0 auto-activation sweep: business verifying may be the
              // last outstanding half of the provider publish predicate — re-evaluate and
              // promote any approved+draft held listings. Only worth attempting on the
              // "verified" transition; the sweep itself re-checks the full predicate
              // (identity too) and no-ops safely if it still fails.
              if (newBizStatus === "verified") {
                await dispatchModerationEvent(
                  "moderation.verification-held-listing-activation",
                  "account.updated.business_verification_verified",
                  account,
                  { userId: provUserId, businessVerified: true },
                  () => activateVerificationHeldListings(provUserId),
                ).catch((err) =>
                  console.error("[webhooks/stripe] activateVerificationHeldListings failed (non-fatal):", err)
                );
              }
            }
          }
        }

        console.log(
          `[WEBHOOK] account.updated: connectId=${account.id} userId=${userId ?? "—"} ` +
          `newStripeStatus=${newStripeConnectStatus} restricted=${isRestricted}`
        );
        break;
      }

      // NOTE (F8, Leon Nov 19 2026): these cases are kept, but on the LIVE configuration this endpoint is a
      // connected-accounts endpoint and transfer.* are ACCOUNT events - they are delivered to
      // `/api/bookings/webhooks/stripe` (bookings.ts:584, which now routes transfer.created / transfer.reversed to
      // this very function). They are here for the paths where this endpoint is subscribed as an account endpoint.
      case "transfer.created":
      case "transfer.paid": {
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.payoutId;
        const requesterType = transfer.metadata?.requesterType;
        if (!payoutId || !requesterType) break;

        if (requesterType === "expert") {
          await storage.updateExpertPayoutStatus(payoutId, "completed", undefined, transfer.id);
        } else if (requesterType === "provider") {
          await storage.updateProviderPayoutStatus(payoutId, "completed", undefined, transfer.id);
        }
        console.info(`Stripe ${event.type}: payoutId=${payoutId} transferId=${transfer.id}`);
        break;
      }

      case "transfer.reversed": {
        // F8 (#1243), Leon Nov 19 2026: ALL OR NOTHING. One transaction wraps the payout row, both earnings statements
        // and the admin row; the payout moves FIRST and earnings follow only if it moved. `transfer.reversed === true`
        // is a FULL reversal; `reversed === false` with `amount_reversed < amount` is partial and changes no earnings.
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.payoutId;
        const requesterType = transfer.metadata?.requesterType;
        const fullyReversed = (transfer as any).reversed === true;
        const knownRail = requesterType === "expert" || requesterType === "provider";

        await db.transaction(async (tx) => {
          const earningsTable = requesterType === "expert" ? "expert_earnings" : "provider_earnings";
          const payoutsTable = requesterType === "expert" ? "expert_payouts" : "provider_payouts";
          let returnedRows = 0;
          let payoutMoved = 0;
          let payoutStatusNow: string | null = null;
          const needsManualReviewReasons: string[] = [];

          if (!payoutId || !knownRail) {
            // (3) an unknown rail touches NO table; the admin row is the only trace.
            needsManualReviewReasons.push(!payoutId ? "no payout id on the transfer metadata" : `unknown requesterType '${String(requesterType)}'`);
          } else if (fullyReversed) {
            // (2) the payout first, guarded: completed -> failed, RETURNING id.
            if (requesterType === "expert") {
              const moved = await tx.execute(sql`
                UPDATE expert_payouts SET
                  status = 'failed',
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('transferReversedEventId', ${event.id}::text)
                WHERE id = ${payoutId} AND status = 'completed'
                RETURNING id
              `);
              payoutMoved = (moved.rows ?? []).length;
            } else {
              const moved = await tx.execute(sql`
                UPDATE provider_payouts SET
                  status = 'failed',
                  notes = CONCAT_WS(' | ', notes, ${"transfer.reversed " + event.id}::text)
                WHERE id = ${payoutId} AND status = 'completed'
                RETURNING id
              `);
              payoutMoved = (moved.rows ?? []).length;
            }

            if (payoutMoved) {
              // Earnings return to payable ONLY because the payout moved. A disputed row goes to `held`.
              const updated = await tx.execute(sql`
                UPDATE ${sql.raw(earningsTable)} SET
                  status = CASE WHEN COALESCE(dispute_state, 'none') = 'open' THEN 'held' ELSE 'releasable' END,
                  payout_id = NULL
                WHERE payout_id = ${payoutId} AND status = 'paid_out'
                RETURNING id
              `);
              returnedRows = (updated.rows ?? []).length;
            } else {
              // Nothing moved: change no earnings, ask a human, and record where the payout actually stands.
              const [row] = (await tx.execute(sql`
                SELECT status FROM ${sql.raw(payoutsTable)} WHERE id = ${payoutId} LIMIT 1
              `)).rows as Array<{ status?: string | null }>;
              payoutStatusNow = row?.status ?? null;
              needsManualReviewReasons.push(
                payoutStatusNow ? `payout is '${payoutStatusNow}', not 'completed'` : "no payout row for that id",
              );
            }
          } else {
            needsManualReviewReasons.push("partial reversal: no earnings row may change");
          }

          const needsManualReview = needsManualReviewReasons.length > 0;
          await tx.insert(adminNotifications).values({
            type: "stripe_connect_transfer_reversed",
            message:
              `Connect transfer ${transfer.id} for payout ${payoutId ?? "<none>"} was ${fullyReversed ? "fully" : "PARTIALLY"} reversed` +
              (needsManualReview
                ? `; no earnings row was changed - manual review: ${needsManualReviewReasons.join("; ")}.`
                : `; ${returnedRows} earning row(s) returned to payable, payout marked failed.`),
            reason: "transfer.reversed",
            metadata: {
              eventId: event.id,
              transferId: transfer.id,
              payoutId: payoutId ?? null,
              requesterType: requesterType ?? null,
              full: fullyReversed,
              returnedEarnings: returnedRows,
              payoutRowsMoved: payoutMoved,
              payoutStatus: payoutStatusNow,
              stripeCreated: new Date(event.created * 1000).toISOString(),
              needsManualReview,
            },
          } as any);
        });
        console.info(
          `[WEBHOOK] transfer.reversed payoutId=${payoutId} full=${fullyReversed} rail=${String(requesterType)}`,
        );
        break;
      }


      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;

        // ── Step 1: Confirm bookings on BOTH rails (authoritative path) ─────
        // handlePaymentSucceeded now drives the shared payment promotion
        // (checkout-claim.service.ts `promotePaidCheckout`) for the CART rail —
        // service_bookings, resolved by the stamped PaymentIntent id and, for a
        // claim whose PI was never stamped, by the PI's own bookingIds metadata —
        // and then the legacy `bookings` rail unchanged. Both are idempotent:
        // an already-confirmed booking matches 0 rows and is a no-op.
        try {
          await stripePaymentService.handlePaymentSucceeded(paymentIntent);
        } catch (bookingErr: any) {
          console.error("payment_intent.succeeded: booking confirmation error:", bookingErr.message);
          if (isCanonicalBookingEmailPersistenceError(bookingErr)) throw bookingErr;
          // Non-fatal: continue to revenue tracking even if booking confirmation fails
        }

        // ── Step 2 REMOVED (legacy-reconciliation lane, task #212) ──────────
        // A raw inline `UPDATE service_bookings SET status='confirmed' WHERE
        // stripe_payment_intent_id = … AND status='payment_pending'` used to live here.
        // It was a SECOND, divergent implementation of the payment promotion: no diary
        // row (rulings 12/16/18), no actor attribution, no plan-side catch-up, and — because
        // it keyed exclusively on a stamped PI id — no help whatsoever in the one case the
        // webhook is the only possible rescuer (server died mid-authorization, PI created,
        // never stamped). Step 1 now performs the same transition through the ONE shared
        // promotion, which handles all of the above. Do not reintroduce an inline UPDATE here.

        // ── Step 3: Revenue tracking ────────────────────────────────────────
        const sourceType = paymentIntent.metadata?.sourceType as any;
        const sourceId = paymentIntent.metadata?.sourceId;
        const expertId = paymentIntent.metadata?.expertId;
        const providerId = paymentIntent.metadata?.providerId;

        if (sourceId && sourceType) {
          // Fast-path pre-check (advisory, not the authoritative dedup gate).
          // The real guard is the DB unique index on metadata->>'paymentIntentId'
          // (migration 244): recordRevenueEvent → insertPlatformRevenueOnce uses
          // ON CONFLICT DO NOTHING and skips earnings mints when inserted===false,
          // so a concurrent duplicate that slips past this read is handled safely.
          const alreadyRecorded = await storage.hasPaymentIntentRevenue(paymentIntent.id);
          if (alreadyRecorded) {
            console.info(`Stripe payment_intent.succeeded: already recorded for paymentIntentId=${paymentIntent.id}, skipping`);
            break;
          }

          const amount = paymentIntent.amount / 100;
          const expertShare = expertId && paymentIntent.metadata?.expertShare
            ? parseFloat(paymentIntent.metadata.expertShare)
            : undefined;
          const providerShare = providerId && paymentIntent.metadata?.providerShare
            ? parseFloat(paymentIntent.metadata.providerShare)
            : undefined;

          try {
            await revenueTrackingService.recordRevenueEvent({
              sourceType: sourceType || "other",
              sourceId,
              grossAmount: amount,
              expertId,
              expertShare,
              providerId,
              providerShare,
              description: `Payment intent ${paymentIntent.id}`,
              metadata: { paymentIntentId: paymentIntent.id },
            });
            console.info(`Stripe payment_intent.succeeded: recorded revenue for sourceId=${sourceId} paymentIntentId=${paymentIntent.id}`);
          } catch (err: any) {
            // Treat a unique-constraint violation (postgres 23505) as a successful dedup —
            // this is the last-resort safety net if the ON CONFLICT DO NOTHING path in
            // insertPlatformRevenueOnce ever doesn't fire (e.g. the index is missing).
            const pgCode = (err as any)?.code ?? (err?.cause as any)?.code;
            if (pgCode === "23505") {
              console.info(`Stripe payment_intent.succeeded: duplicate revenue row blocked by DB constraint for paymentIntentId=${paymentIntent.id}`);
            } else {
              console.error("Failed to record revenue for payment_intent.succeeded:", err.message);
            }
          }
        }
        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;

        // ONE failure flip, TWO callers (ledger `2026-09-27-platform-payment-failed`, R161): the
        // PLATFORM endpoint's stripePaymentService.handlePaymentFailed calls the same function. It
        // moves this PI's `service_bookings` rows payment_pending -> failed (atomic conditional,
        // never a demotion), emails only the rows it flipped, and updates the payment_intents ledger
        // row. Do not reintroduce an inline UPDATE here.
        try {
          await markCheckoutPaymentFailed({ paymentIntentId: paymentIntent.id, actor: "connect_webhook" });
        } catch (failErr: any) {
          console.error("payment_intent.payment_failed: service_booking update error:", failErr.message);
        }

        console.info(`Stripe payment_intent.payment_failed: pi=${paymentIntent.id} last_error=${(paymentIntent as any).last_payment_error?.message ?? 'unknown'}`);
        break;
      }

      case "charge.dispute.created": {
        await db.transaction(async (tx) =>
          handleStripeDispute(event.data.object as Stripe.Dispute, stripe, { closed: false, eventId: event.id }, tx)
        );
        break;
      }

      case "charge.dispute.closed": {
        await db.transaction(async (tx) =>
          handleStripeDispute(event.data.object as Stripe.Dispute, stripe, { closed: true, eventId: event.id }, tx)
        );
        break;
      }

      case "charge.dispute.updated":
      case "charge.dispute.funds_withdrawn":
      case "charge.dispute.funds_reinstated": {
        await db.transaction(async (tx) =>
          handleStripeDispute(event.data.object as Stripe.Dispute, stripe, { closed: false, eventId: event.id }, tx)
        );
        break;
      }

      default:
        // Acknowledge unhandled event types without error
        break;
    }
  } catch (err: any) {
    processingError = err.message ?? String(err);
    console.error(`[WEBHOOK] Processing error for ${event.type} (${event.id}):`, err);
  }

  // ── 4. Mark processed / record error ──────────────────────────────────────
  // processed=false + error text → shows in GET /api/admin/webhooks/unprocessed
  if (processingError === null) {
    if (event.id) await completeWebhookClaim(event.id, "connect");
    await db.execute(sql`
      UPDATE webhook_events
      SET processed    = TRUE,
          processed_at = NOW()
      WHERE stripe_event_id = ${event.id}
    `);
  } else {
    // completed_at stays NULL on the claim, so the next delivery re-takes it.
    if (event.id) await failWebhookClaim(event.id, "connect", processingError);
    await db.execute(sql`
      UPDATE webhook_events
      SET error = ${processingError}
      WHERE stripe_event_id = ${event.id}
    `);
    throw new Error(processingError);
  }
}

/** Row 98: a Connect dispute event — the webhook_events record, then one transaction for claim + handler + completion. */
async function processConnectDisputeEvent(event: Stripe.Event): Promise<void> {
  await db.execute(sql`
    INSERT INTO webhook_events (stripe_event_id, event_type, processed, raw_payload)
    VALUES (${event.id}, ${event.type}, FALSE, ${JSON.stringify(event)}::jsonb)
    ON CONFLICT (stripe_event_id) DO NOTHING
  `);
  try {
    const expanded = await withExpandedDisputeCharge(event, stripe);
    const outcome = await runUnderWebhookClaimTx(event, "connect", event, (tx) =>
      handleStripeDispute(
        expanded.data.object as Stripe.Dispute,
        stripe,
        { closed: event.type === "charge.dispute.closed", eventId: event.id },
        tx,
      ),
    );
    if (outcome === "already_completed") {
      console.info(`[WEBHOOK] Duplicate event ${event.id} (${event.type}) already completed — skipping`);
    }
  } catch (err: any) {
    if (!(err instanceof WebhookClaimInFlightError)) {
      const processingError = err?.message ?? String(err);
      await db.execute(sql`
        UPDATE webhook_events SET error = ${processingError} WHERE stripe_event_id = ${event.id}
      `);
    }
    throw err;
  }
  await db.execute(sql`
    UPDATE webhook_events SET processed = TRUE, processed_at = NOW() WHERE stripe_event_id = ${event.id}
  `);
}

// POST /api/webhooks/stripe
// Handles Stripe Connect account events, transfer confirmations, and payment intents.
// No auth middleware — verified via Stripe-Signature header using raw body.
export function createConnectStripeWebhookHandler(
  processEvent: (event: Stripe.Event) => Promise<void> = processStripeWebhookEvent,
) {
  return async (req: any, res: any) => {
    const sig = req.headers["stripe-signature"] as string | undefined;
    const webhookSecret = getStripeWebhookSecret("connect");
    let event: Stripe.Event;

    if (!webhookSecret) {
      return res.status(503).json({ message: "Stripe Connect webhook not configured for this environment" });
    }
    if (!sig) {
      return res.status(400).json({ message: "Missing Stripe-Signature header" });
    }
    if (!req.rawBody) {
      return res.status(500).json({ message: "Raw body unavailable for signature verification" });
    }
    try {
      event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
    } catch (err: any) {
      console.error("Stripe Connect webhook signature verification failed:", err.message);
      return res.status(400).json({ message: `Webhook signature error: ${err.message}` });
    }

    try {
      const eventType = String(event.type);
      const automationId = CONNECT_FINANCIAL_EVENT_AUTOMATION_IDS.get(eventType);
      const transferMetadata = eventType === "transfer.created" || eventType === "transfer.paid"
        ? (event.data.object as Stripe.Transfer).metadata
        : undefined;
      const transferSupported = eventType !== "transfer.created" && eventType !== "transfer.paid" ||
        (!!transferMetadata?.payoutId &&
          (transferMetadata.requesterType === "expert" || transferMetadata.requesterType === "provider"));
      if (automationId && transferSupported) {
        await dispatchPaymentEvent(
          automationId,
          event.type,
          event,
          () => processEvent(event),
        );
      } else {
        await processEvent(event);
      }
      res.json({ received: true });
    } catch (err) {
      console.error("[WEBHOOK PROCESSING ERROR]", event.type, err);
      res.status(500).json({ message: "Webhook processing failed; delivery can be retried" });
    }
  };
}

router.post("/stripe", createConnectStripeWebhookHandler());

// POST /api/webhooks/resend — Resend bounce and complaint events.
// Signature is required. RESEND_WEBHOOK_SECRET is the verifier. No session.
router.post("/resend", (req, res) => {
  void resendWebhookHandler(req, res);
});

export default router;
