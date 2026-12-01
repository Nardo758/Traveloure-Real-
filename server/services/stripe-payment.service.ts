/**
 * Stripe Payment Service — Cart Bookings, Expert Services & Refunds
 *
 * OWNERSHIP: This service is the canonical owner of Stripe PaymentIntents and Checkout
 * Sessions for cart-based bookings (multi-service checkout) and expert advisory service
 * purchases (review-only, review-and-book, full-concierge). It also owns the central
 * webhook event dispatcher: it routes `payment_intent.succeeded/failed/canceled`,
 * `charge.refunded`, and checkout-session events to the appropriate handler,
 * delegating transport-booking confirmation to stripe.service.ts via
 * `handleStripePaymentSuccess`. Refund creation (stripe.refunds.create) is owned here.
 *
 * DOES NOT OWN: Checkout Sessions for transport bookings (owned by stripe.service.ts),
 * Connect account management or payouts to experts/providers (owned by
 * stripe-connect.service.ts).
 *
 * Stripe API calls made here:
 *   - stripe.paymentIntents.create    — cart checkout and expert service embedded checkout
 *   - stripe.paymentIntents.retrieve  — payment intent status lookup
 *   - stripe.checkout.sessions.create — expert service hosted checkout
 *   - stripe.refunds.create           — booking refunds
 */

import Stripe from 'stripe';
import { db } from '../db';
import { sql } from 'drizzle-orm';
import { handleStripePaymentSuccess } from './stripe.service';
import { kickLegacyConfirmationDelivery, persistLegacyBookingConfirmationEmail } from './email-outbox.service';
import { trackFunnelEvent } from '../utils/funnelTracker';
import { logger } from '../infrastructure/logger';
import { oneClickErrorOutcome } from './one-click-charge-outcome';
import {
  BOOKING_IS_NOT_PAID,
  BOOKING_IS_PENDING,
  STRIPE_TERMINAL_FROM_STATUSES,
} from '../utils/booking-from-states';
import { resolveSavedCardChargeId } from './saved-card-choice';
import { mapStripePaymentMethod, savedMethodConfirmsOnClick, type SavedPaymentMethod } from '../../shared/saved-payment-method';
import { createPaymentIntentPreservingKey } from './stripe-intent-key';
// RELEASE-ALL-NIGHTS hotfix (§18b-class): the ONE shared derivation of a booking's full claimed-
// slot set (see its docblock in checkout-claim.service.ts) — used here so refundServiceBooking's
// release can never drift from voidClaim's / updateServiceBookingStatus's.
import { deriveClaimedSlotIds, deriveClaimedSlotUnits } from './checkout-claim.service';
import { travelerChargeForRow } from './traveler-charge';
import { computeRefundBreakdown, travelerFeeChargedOf } from './refund-breakdown';
import { APP_REFUND_REFUSED_FROM_STATUSES, LEGACY_PREPAYMENT_STATUSES } from '../utils/booking-from-states';
import { REFUND_ATTEMPT_KEY, REFUND_RECORD_KEY } from '../../shared/booking-refund-record';
import { OPTIMIZER_RUN_REFUND_REASON, OPTIMIZER_RUN_REFUND_SOURCE } from '../../shared/optimizer-run-refund';
import { getStripeSecretKey } from '../utils/stripe-key';
import { upsertStripeMembership } from "./plan-membership-writer.service";
import { isCanonicalBookingEmailPersistenceError } from "./canonical-booking-email.service";
import { dispatchPaymentTrigger } from "../automations/payments/runtime";
import { runUnderWebhookClaim, WebhookClaimInFlightError } from "./webhook-claim.service";
import { customerCreateIdempotencyKey, customerIdAfterCreate } from "./stripe-customer-create";
import { vaultRecordLogLine, vaultWebhookDisposition } from "./vault-webhook";
import { checkoutSessionFulfillment, checkoutSessionWithholdLogLine } from "./checkout-session-fulfillment";

export const stripe = new Stripe(getStripeSecretKey() || '', {
  apiVersion: '2024-12-18.acacia' as any,
});

/**
 * R3 U8a (D2, Leon Nov 26 2026): the FIRST saved card becomes the default, and only then. True only when this call set
 * it. It never creates a customer, never charges, writes no local row and logs no payment-method detail.
 *
 * Amendments to ledger `2026-10-21-saved-method-required`: `payment_method.attached` may set this one default; the event
 * stays record-only in every other respect.
 */
export async function defaultFirstSavedMethod(
  customerId: string,
  paymentMethodId: string,
  client: Pick<Stripe, "customers" | "paymentMethods"> = stripe,
): Promise<boolean> {
  let customer: Stripe.Customer | Stripe.DeletedCustomer;
  try {
    customer = (await client.customers.retrieve(customerId)) as Stripe.Customer | Stripe.DeletedCustomer;
  } catch (err) {
    // A customer Stripe says does not exist is a settled answer, not a retryable failure.
    const code = (err as { code?: string; statusCode?: number })?.code;
    const status = (err as { statusCode?: number })?.statusCode;
    if (code === "resource_missing" || status === 404) return false;
    throw err;
  }
  if ((customer as Stripe.DeletedCustomer).deleted) return false;
  const live = customer as Stripe.Customer;
  if (live.invoice_settings?.default_payment_method) return false;
  const list = await client.paymentMethods.list({ customer: customerId, limit: 2 });
  if (list.data.length !== 1) return false;
  const only = list.data[0];
  if (only.id !== paymentMethodId) return false;
  const mapped = mapStripePaymentMethod(only);
  if (!savedMethodConfirmsOnClick(mapped)) return false; // D10: saved Apple Pay is never made the default
  // A throw here is NOT swallowed: the caller answers non-2xx so Stripe retries the delivery.
  await client.customers.update(customerId, { invoice_settings: { default_payment_method: paymentMethodId } });
  return true;
}

/**
 * The webhook's saved-method branch, as one testable unit: the record log for all three events, and the one amendment
 * (D2) only for `payment_method.attached`. `claim` defaults to running inline - in production the branch already runs
 * inside `runUnderWebhookClaim`, so a replay never reaches it.
 */
export async function handleSavedMethodEvent(
  event: Stripe.Event,
  deps: {
    client?: Pick<Stripe, "customers" | "paymentMethods">;
    claim?: <T>(run: () => Promise<T>) => Promise<T>;
  } = {},
): Promise<boolean> {
  const claim = deps.claim ?? (async <T>(run: () => Promise<T>) => run());
  return claim(async () => {
    console.info(vaultRecordLogLine(event.type));
    if (event.type !== "payment_method.attached") return false;
    const pm = event.data.object as Stripe.PaymentMethod;
    const customerId = typeof pm.customer === "string" ? pm.customer : (pm.customer?.id ?? null);
    if (!customerId) return false;
    return defaultFirstSavedMethod(customerId, pm.id, deps.client ?? stripe);
  });
}


/**
 * D-51 (ledger `2026-09-16-bundle-partial-settlement`): the `metadata.source` a partial-settlement
 * refund carries, so the `charge.refunded` webhook can tell it from a whole-row refund
 * (`service_booking`) and promote the right record. Stated ONCE; both the issuer and the webhook
 * read this constant.
 */
export const BUNDLE_SETTLEMENT_REFUND_SOURCE = 'bundle_partial_settlement';

/**
 * A `processing` refund claim older than this is treated as abandoned (its process died mid-call)
 * and is RE-DRIVEN with its own stored key and amount by the next caller — never replaced by a
 * different refund, so Stripe answers with the one refund that key may already have made.
 */
const REFUND_ATTEMPT_RECLAIM_MS = 15 * 60 * 1000;

/** The app-issued refund refuses this booking's state (R163 amendment). Callers answer 409. */
export class ServiceBookingRefundRefusedError extends Error {
  constructor(public readonly bookingStatus: string) {
    super(
      bookingStatus === 'disputed'
        ? 'This booking has an open dispute; it can only be refunded by resolving the dispute.'
        : bookingStatus === 'failed'
          ? "This booking's payment failed, so there is nothing to refund."
          : bookingStatus === 'payment_pending'
            ? "This booking's payment has not gone through yet, so there is nothing to refund."
            : `This booking cannot be refunded from status '${bookingStatus}'.`,
    );
    this.name = 'ServiceBookingRefundRefusedError';
  }
}

/** Runaway guard for paging a charge's refund list (100 per page). Not a business limit. */
const REFUND_LIST_MAX_PAGES = 50;

/**
 * THE ONE WRITER of a `refunds` audit row (R163 amendment, merged design Sep 27, 2026). At most one
 * row per Stripe refund id, whichever of the app-issued path and the `charge.refunded` webhook sees
 * the refund first; the other only fills in what it knows (the booking and the internal reason).
 * `refunds` has no UNIQUE over `stripe_refund_id` (publish-trap posture), so writers for one id are
 * serialized by a transaction-scoped advisory lock and the insert is conditional inside the lock.
 * A status Stripe already made final (`succeeded`/`failed`/`canceled`) is never overwritten by an
 * older snapshot's `pending`.
 */
export async function recordRefundAuditRow(input: {
  refundId: string;
  chargeId: string | null;
  paymentIntentId: string | null;
  amountDollars: number;
  currency: string;
  status: string;
  bookingId?: string | null;
  reason?: string | null;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.refundId}), hashtext('stripe-refund-audit'))`);
    await tx.execute(sql`
      INSERT INTO refunds (
        booking_id, stripe_refund_id, stripe_charge_id, stripe_payment_intent_id,
        amount, currency, status, reason, created_at
      )
      SELECT ${input.bookingId ?? null}, ${input.refundId}, ${input.chargeId}, ${input.paymentIntentId},
             ${input.amountDollars}, ${input.currency}, ${input.status}, ${input.reason ?? null}, NOW()
       WHERE NOT EXISTS (SELECT 1 FROM refunds WHERE stripe_refund_id = ${input.refundId})
    `);
    await tx.execute(sql`
      UPDATE refunds
         SET booking_id = COALESCE(booking_id, ${input.bookingId ?? null}),
             stripe_charge_id = COALESCE(stripe_charge_id, ${input.chargeId}),
             stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, ${input.paymentIntentId}),
             reason = COALESCE(reason, ${input.reason ?? null}),
             -- 'voided_uncaptured' (migration 355) is terminal too: a released hold never becomes a refund.
             status = CASE WHEN status IN ('succeeded', 'failed', 'canceled', 'voided_uncaptured') THEN status ELSE ${input.status} END
       WHERE stripe_refund_id = ${input.refundId}
    `);
  });
}
/**
 * The `source` a proposal-fee refund carries in its Stripe metadata (OPTION B — refund the fee on
 * expiry; ledger `2026-09-16-l16-lane1-review-fixes`). Same job as the bundle constant above.
 */
export const AI_TASK_PROPOSAL_REFUND_SOURCE = 'ai_task_proposal';
/** Step 7b (R323): the handoff fee's refund source (a withdrawal after capture, R-t). */
export const HANDOFF_REFUND_SOURCE = 'handoff_withdrawal';

/**
 * R162 (ledger `2026-09-27-failed-is-final`): the `metadata.source` and the `refunds.reason` of the
 * automatic refund a LATE SUCCESS on a `failed` booking receives. Stated ONCE. The source tag is what
 * tells the `charge.refunded` webhook this refund was ours (never out-of-band).
 */
export const LATE_SUCCESS_REFUND_SOURCE = 'late_success_on_failed_booking';
export const LATE_SUCCESS_REFUND_REASON = 'late_success_on_failed_booking';

/**
 * LD 46 / D-27's money outcome (ledger `2026-09-17-ld50-remainder-and-artifact-refund`): the
 * `metadata.source` an artifact-rejection refund carries, so the `charge.refunded` webhook can tell it
 * from a whole-row refund (`service_booking`) and from a partial settlement. Stated ONCE. The webhook
 * promotes NOTHING for this source — the refund's own rail flipped the booking before the Stripe call,
 * so there is no claimed-but-unpromoted record for a redelivery to rescue.
 */
export const ARTIFACT_REJECTION_REFUND_SOURCE = 'artifact_rejection_refund';

// ── Refund-reason mapping (L14 money-path P0) ──────────────────────────────────────────────
//
// THE BUG THIS CLOSES: `refundServiceBooking` used to forward its caller's reason straight to
// Stripe behind a cast — `reason: (reason as Stripe.RefundCreateParams.Reason)`. The cast
// silenced TypeScript, but Stripe's API accepts ONLY the three values below; anything else is a
// 400 (`invalid_request_error`). Both callers pass values outside that set: the admin
// dispute-uphold terminal passes `reason || "dispute_upheld"` where `reason` originates as the
// traveler's FREE-TEXT dispute reason, and POST /api/bookings/refund passes a body-supplied
// reason. Because both flows are deliberately LEDGER-FIRST (§18 Phase 4 — reverse the escrow
// earnings + write the compensating platform_revenue row, THEN call Stripe, so a Stripe failure
// leaves a fully-reversed ledger a retry re-confirms), the 400 landed after the ledger was
// already reversed: the earner was debited, the traveler never refunded, and the caller got a 500.
//
// THE FIX: keep the rich internal reason for the audit trail (`refunds.reason`, TEXT — migration
// 156), send a VALID enum to Stripe. Unknown/free-text MUST fall back to a valid enum and must
// NEVER be forwarded — fail-safe, because the alternative is money stuck mid-flight.
//
// `fraudulent` is deliberately only reachable when a caller passes it VERBATIM. No internal
// reason maps onto it: labelling a refund fraudulent in Stripe has real consequences for the
// account's dispute/radar record, so it is never inferred (no invented fraud path).
type StripeRefundReason = Stripe.RefundCreateParams.Reason;

/**
 * Cents already refunded on a PaymentIntent, read from an expanded `latest_charge`.
 * PaymentIntent itself has no refunded-amount field. An unexpanded charge id answers
 * zero — the caller must pass `expand: ['latest_charge']`.
 */
export function refundedCentsOnPaymentIntent(pi: Stripe.PaymentIntent): number {
  const charge = pi.latest_charge;
  if (!charge || typeof charge !== 'object') return 0;
  return Number.isFinite(charge.amount_refunded) ? charge.amount_refunded : 0;
}

/**
 * What a FAILED on-session saved-card charge means — moved to its own module (`one-click-charge-outcome.ts`) so the
 * mapping is testable without a Stripe key; imported here and re-exported for the callers that grew up with it.
 */
export { oneClickErrorOutcome } from './one-click-charge-outcome';

const STRIPE_REFUND_REASONS: readonly StripeRefundReason[] = [
  'duplicate',
  'fraudulent',
  'requested_by_customer',
];

/** Internal reason vocabulary → the Stripe enum. Extend HERE, never at a call site. */
const INTERNAL_REFUND_REASON_MAP: Readonly<Record<string, StripeRefundReason>> = {
  // Admin upheld a traveler dispute (admin.routes.ts /api/admin/disputes/:bookingId/uphold).
  // The traveler asked for their money back and an admin agreed — customer-requested.
  dispute_upheld: 'requested_by_customer',
  // A PAID AI-proposal apply refused because the proposal went stale or a listing it names went
  // away (OPTION B, ledger `2026-09-16-l16-lane1-review-fixes`). The traveler paid for an apply the
  // platform could not deliver as read — money returned for an undelivered product, which is the
  // customer-facing class, never `duplicate` or `fraudulent`.
  ai_task_proposal_refused: 'requested_by_customer',
  // A paid Optimize run produced no optimized version. The traveler paid for a run the
  // platform did not deliver — customer-facing, never `duplicate` or `fraudulent`.
  optimizer_run_failed: 'requested_by_customer',
  // R162: a payment that succeeded AFTER its booking was marked `failed` (failed is final). The
  // traveler is owed money for a booking the platform does not hold — customer-facing, never
  // `duplicate` (it is not a second charge for one booking) and never `fraudulent`.
  late_success_on_failed_booking: 'requested_by_customer',
  // Traveller/admin-initiated cancellation refunds (POST /api/bookings/refund).
  cancelled: 'requested_by_customer',
  canceled: 'requested_by_customer',
  cancellation: 'requested_by_customer',
  customer_request: 'requested_by_customer',
  duplicate_booking: 'duplicate',
};

/**
 * Map an internal/free-text refund reason to a reason Stripe will actually accept.
 *
 * - the three Stripe enum values pass through unchanged (case/whitespace-normalised);
 * - a known internal reason maps via INTERNAL_REFUND_REASON_MAP;
 * - anything else (free text, empty, null) → 'requested_by_customer'.
 *
 * The ORIGINAL string is what gets persisted to `refunds.reason` — nothing is lost by this
 * mapping. Exported for the money-path tests.
 */
export function toStripeRefundReason(reason?: string | null): StripeRefundReason {
  const normalized = (reason ?? '').trim().toLowerCase();
  if (!normalized) return 'requested_by_customer';
  if ((STRIPE_REFUND_REASONS as readonly string[]).includes(normalized)) {
    return normalized as StripeRefundReason;
  }
  const mapped = INTERNAL_REFUND_REASON_MAP[normalized];
  if (mapped) return mapped;
  // Unrecognised (typically the traveler's free-text dispute reason). Fail SAFE.
  return 'requested_by_customer';
}

class StripePaymentService {
  /**
   * Return the list of supported currency codes
   */
  getSupportedCurrencies(): string[] {
    return ['usd', 'eur', 'gbp', 'jpy', 'aud', 'sgd'];
  }

  // ── FP-1: Stripe Customer + saved payment methods (frictionless payments) ──────────────
  //
  // The durable customer layer. Cards are vaulted by Stripe only — this codebase stores just
  // users.stripe_customer_id (migration 146) and reads payment_method ids live from Stripe.
  // Create is idempotent on the user id. An email-matched Customer is never adopted.

  isReady(): boolean {
    return !!getStripeSecretKey();
  }

  /**
   * Get (or lazily create) the user's Stripe Customer, persisting the id. Resolution order:
   * persisted id, otherwise create. Returns null when Stripe is unconfigured or the user has
   * no email (never fabricates). An email match is never adopted: `customers.list({ email })`
   * can attach someone else's Customer (ledger `2026-10-21-saved-method-required`).
   *
   * Create is idempotent on the user id. Two concurrent creates therefore receive one
   * Customer. The conditional update stores it only while the column is still NULL; a loser
   * re-reads and returns the stored id, and does not use a Customer this attempt created
   * when that id differs. `idempotencyKey` overrides the default for a recovery after a
   * deleted Customer, which must not replay the deleted id.
   *
   * NOTE: this does NOT validate that a persisted id still exists in Stripe — that would cost
   * an extra API call on every hot-path invocation. A stored id can go stale (a row carrying a
   * live-mode id while the server runs test-mode keys, or the customer deleted from the Stripe
   * dashboard) and Stripe will 500 the FIRST call that actually uses it with `resource_missing`.
   * Recovery from that lives in `retryOnMissingCustomer`/`withResolvedCustomer` below, at the
   * call sites that make the Stripe request — not here.
   */
  async getOrCreateCustomer(userId: string, opts?: { idempotencyKey?: string }): Promise<string | null> {
    if (!this.isReady()) return null;
    const existing = await db.execute(sql`
      SELECT stripe_customer_id, email, first_name, last_name FROM users WHERE id = ${userId} LIMIT 1
    `);
    const row = existing.rows?.[0] as any;
    if (!row) return null;
    if (row.stripe_customer_id) return String(row.stripe_customer_id);
    if (!row.email) return null;

    const idempotencyKey = opts?.idempotencyKey ?? customerCreateIdempotencyKey(userId);
    let createdId: string;
    try {
      const created = await stripe.customers.create(
        {
          email: row.email,
          name: [row.first_name, row.last_name].filter(Boolean).join(' ') || undefined,
          metadata: { userId },
        },
        { idempotencyKey },
      );
      createdId = created.id;
    } catch (err) {
      // Same key, different parameters (email or name changed while the first
      // request was in flight). If that request stored an id, use it. Do not
      // create a second Customer under a new key.
      const code = (err as { code?: string } | null)?.code;
      if (code === 'idempotency_error') {
        const stored = await this.readStoredStripeCustomerId(userId);
        if (stored) return stored;
      }
      throw err;
    }

    const updated = await db.execute(sql`
      UPDATE users SET stripe_customer_id = ${createdId}
      WHERE id = ${userId} AND stripe_customer_id IS NULL
      RETURNING stripe_customer_id
    `);
    const returned = (updated.rows?.[0] as { stripe_customer_id?: string } | undefined)?.stripe_customer_id;
    const updateReturnedId = returned ? String(returned) : null;
    const rereadId = updateReturnedId ? null : await this.readStoredStripeCustomerId(userId);
    const decision = customerIdAfterCreate({ createdId, updateReturnedId, rereadId });
    if (decision.orphanedCreatedId) {
      logger.warn(
        { userId, createdCustomerId: decision.orphanedCreatedId, storedCustomerId: decision.returnId },
        '[stripe] customer create was not the id stored for this user; the stored id is the one that will be used',
      );
    }
    return decision.returnId;
  }

  private async readStoredStripeCustomerId(userId: string): Promise<string | null> {
    const reread = await db.execute(sql`
      SELECT stripe_customer_id FROM users WHERE id = ${userId} LIMIT 1
    `);
    const stored = (reread.rows?.[0] as { stripe_customer_id?: string | null } | undefined)?.stripe_customer_id;
    return stored ? String(stored) : null;
  }

  /**
   * True when `err` is Stripe reporting `resource_missing` for EXACTLY `customerId` (Stripe's
   * error message always names the missing resource's id, e.g. "No such customer: 'cus_xxx'") —
   * never a broader match. This keeps recovery scoped to "the STORED customer id is gone", not
   * any other `resource_missing` (e.g. a missing payment_method), which must propagate as-is.
   */
  private isMissingCustomerError(err: unknown, customerId: string): boolean {
    const stripeErr = err as { code?: string; message?: string } | null | undefined;
    return (
      !!stripeErr &&
      stripeErr.code === 'resource_missing' &&
      typeof stripeErr.message === 'string' &&
      stripeErr.message.includes(customerId)
    );
  }

  /**
   * Recovery step for a confirmed-stale customer id: clear it (guarded so a concurrent
   * recovery that already fixed the row isn't clobbered) and mint+persist a fresh customer.
   * The create key includes the stale id so Stripe does not replay the deleted Customer.
   * Returns null if no fresh customer could be created (e.g. the user has no email) so the
   * caller can surface the ORIGINAL error.
   */
  private async recreateCustomer(userId: string, staleCustomerId: string): Promise<string | null> {
    await db.execute(sql`
      UPDATE users SET stripe_customer_id = NULL WHERE id = ${userId} AND stripe_customer_id = ${staleCustomerId}
    `);
    return this.getOrCreateCustomer(userId, {
      idempotencyKey: customerCreateIdempotencyKey(userId, staleCustomerId),
    });
  }

  /**
   * Run a Stripe `operation` that references `customerId`. If Stripe reports THAT exact
   * customer id as `resource_missing` (#973 — stale/deleted customer), recover once: clear the
   * stored id, mint+persist a fresh customer, and retry `operation` with the fresh id. Any
   * OTHER error (including resource_missing for something else) propagates unchanged — fail
   * loudly, never swallow. Retries exactly once: a second failure (even resource_missing again)
   * is not caught here and propagates, so this can never loop.
   *
   * `operation` receives the attempt number (1 | 2) alongside the customer id. This matters for
   * any caller passing a Stripe idempotencyKey: Stripe rejects reusing the SAME key with
   * DIFFERENT request parameters ("Keys for idempotent requests can only be used with the same
   * parameters..."), and the retry's `customer` differs from the original by construction — a
   * caller with an idempotencyKey must vary it by `attempt` (e.g. append `-recover` on attempt
   * 2) or the recovery attempt itself would fail. Callers with no idempotencyKey can ignore it.
   */
  private async retryOnMissingCustomer<T>(
    userId: string,
    customerId: string,
    operation: (customerId: string, attempt: 1 | 2) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(customerId, 1);
    } catch (err) {
      if (!this.isMissingCustomerError(err, customerId)) throw err;
      logger.warn(
        { userId, staleCustomerId: customerId },
        '[stripe] stored customer id missing in Stripe (resource_missing) — recreating and retrying once',
      );
      const freshId = await this.recreateCustomer(userId, customerId);
      if (!freshId) throw err; // could not recover — surface the ORIGINAL error
      return operation(freshId, 2);
    }
  }

  /**
   * Resolve the user's Stripe customer (getOrCreateCustomer) and run `operation` against it,
   * with the same #973 stale-id recovery as retryOnMissingCustomer. The single call site to use
   * for any Stripe request that REQUIRES a customer (returns null, like getOrCreateCustomer,
   * when none can be resolved at all — Stripe unconfigured / no email). For a call site that
   * tolerates proceeding WITHOUT a customer, resolve the id yourself and use
   * retryOnMissingCustomer directly (see createPaymentIntent).
   */
  private async withResolvedCustomer<T>(
    userId: string,
    operation: (customerId: string, attempt: 1 | 2) => Promise<T>,
  ): Promise<T | null> {
    const customerId = await this.getOrCreateCustomer(userId);
    if (!customerId) return null;
    return this.retryOnMissingCustomer(userId, customerId, operation);
  }

  /**
   * PUBLIC #973 entry point for callers OUTSIDE this service that already resolved a
   * (possibly-stale) customer id via getOrCreateCustomer and build their own Stripe request
   * around it — e.g. a route handler attaching the customer to a PaymentIntent it constructs
   * itself. Same one-retry stale-customer recovery as the private helpers above (see the
   * `attempt` note on retryOnMissingCustomer if your request carries an idempotencyKey).
   */
  async runWithCustomerRecovery<T>(
    userId: string,
    customerId: string,
    operation: (customerId: string, attempt: 1 | 2) => Promise<T>,
  ): Promise<T> {
    return this.retryOnMissingCustomer(userId, customerId, operation);
  }

  /**
   * H7: start the add-card flow. A SetupIntent authorizes Stripe to vault a card against the
   * user's Customer for future off-session use — it moves no money (no amount anywhere on this
   * path, §14-clean by construction). Returns null when Stripe is unconfigured or the user has
   * no resolvable Customer (never fabricates a client secret).
   */
  async createSetupIntent(userId: string): Promise<{ clientSecret: string } | null> {
    if (!this.isReady()) return null;
    const result = await this.withResolvedCustomer(userId, async (customerId) => {
      const setupIntent = await stripe.setupIntents.create({
        customer: customerId,
        usage: 'off_session',
        // LD 43(b)/(c): the add-card sheet is a PLATFORM surface, so it offers the same wallets
        // every platform charge does (Apple Pay / Google Pay / Link) rather than card-only.
        // `allow_redirects: 'never'` because AddCardDialog confirms with `redirect: 'if_required'`
        // and a return_url of the CURRENT page — a redirect method would leave the dialog and land
        // back with no dialog state. Nothing about the vault changes: `usage: 'off_session'` still
        // says what the card is being saved FOR, and no money moves on this path (§14-clean).
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' as const },
      });
      return setupIntent.client_secret ? { clientSecret: setupIntent.client_secret } : null;
    });
    return result ?? null;
  }

  /** Saved payment methods for the session user — read live from Stripe, safe display fields only. */
  async listSavedPaymentMethods(userId: string): Promise<{
    defaultPaymentMethodId: string | null;
    methods: SavedPaymentMethod[];
  }> {
    const result = await this.withResolvedCustomer(userId, async (customerId) => {
      const [customer, methods] = await Promise.all([
        stripe.customers.retrieve(customerId),
        (async () => {
          const collected: Stripe.PaymentMethod[] = [];
          let startingAfter: string | undefined;
          // Stripe's default page is 10. Stopping there hid every later method, so the
          // traveler could not remove them (payments QA bug 6). Omitting `type` lists
          // every current and future type (ledger `2026-10-21-saved-method-list-and-express`).
          for (let page = 0; page < 10; page++) {
            const batch = await stripe.paymentMethods.list({
              customer: customerId,
              limit: 100,
              ...(startingAfter ? { starting_after: startingAfter } : {}),
            });
            collected.push(...batch.data);
            if (!batch.has_more || batch.data.length === 0) break;
            startingAfter = batch.data[batch.data.length - 1]?.id;
          }
          return { data: collected };
        })(),
      ]);
      const defaultPm =
        !('deleted' in customer) && customer.invoice_settings?.default_payment_method
          ? String(customer.invoice_settings.default_payment_method)
          : null;
      return {
        defaultPaymentMethodId: defaultPm,
        methods: methods.data.flatMap((pm) => {
          const mapped = mapStripePaymentMethod(pm);
          return mapped ? [mapped] : [];
        }),
      };
    });
    return result ?? { defaultPaymentMethodId: null, methods: [] };
  }

  /** Detach a saved card — ONLY if it belongs to the session user's own customer (§14). */
  async detachSavedPaymentMethod(userId: string, paymentMethodId: string): Promise<boolean> {
    // No Stripe call here takes the customer id as a request parameter (only the local
    // `pm.customer` ownership comparison below) — a stale id just fails that comparison
    // safely (returns false), so #973 recovery doesn't apply to this call site.
    const customerId = await this.getOrCreateCustomer(userId);
    if (!customerId) return false;
    const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
    if (pm.customer !== customerId) return false;
    await stripe.paymentMethods.detach(paymentMethodId);
    return true;
  }

  /** Set the default saved card — same ownership check as detach (§14). */
  async setDefaultSavedPaymentMethod(userId: string, paymentMethodId: string): Promise<boolean> {
    const customerId = await this.getOrCreateCustomer(userId);
    if (!customerId) return false;
    const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
    // Ownership check happens BEFORE any customer-id Stripe call — a stale/mismatched id fails
    // this safely (false) without ever reaching customers.update, so the common case never hits
    // #973 recovery here. Still wrapped for the case where the id was genuinely valid at
    // ownership-check time but the customer was deleted between then and this call.
    if (pm.customer !== customerId) return false;
    await this.retryOnMissingCustomer(userId, customerId, (cid) =>
      stripe.customers.update(cid, { invoice_settings: { default_payment_method: paymentMethodId } }),
    );
    return true;
  }

  /**
   * One-click while the person is here: confirm the saved method on-session.
   * The AMOUNT always comes from the caller's server-side fee derivation
   * (§14) and the caller supplies a deterministic idempotencyKey (§15).
   * Saved Apple Pay is not confirmed here (ledger `2026-10-21-saved-method-onsession`).
   *
   * Outcomes (never throws for the expected cases):
   *   'succeeded'        — charged; caller proceeds exactly as if the Elements flow confirmed.
   *   'requires_action'  — the bank demands 3DS; clientSecret returned so the client falls back
   *                        to the payment sheet for this one charge.
   *   'no_saved_method'  — nothing vaulted, Apple Pay, or Stripe unconfigured; caller uses the sheet.
   */
  async chargeSavedMethod(
    userId: string,
    params: {
      amountCents: number;
      currency?: string;
      metadata: Record<string, string>;
      description: string;
      idempotencyKey: string;
      /** A card the traveler named. Ignored when it is not one of theirs. */
      paymentMethodId?: string;
    },
  ): Promise<
    | { status: 'succeeded'; paymentIntentId: string }
    | { status: 'requires_action'; paymentIntentId: string; clientSecret: string }
    | { status: 'declined'; message: string }
    | { status: 'no_saved_method' }
  > {
    if (!this.isReady()) return { status: 'no_saved_method' };
    const { defaultPaymentMethodId, methods } = await this.listSavedPaymentMethods(userId);
    const paymentMethodId = resolveSavedCardChargeId(methods, defaultPaymentMethodId, params.paymentMethodId);
    const chosen = paymentMethodId ? methods.find((method) => method.id === paymentMethodId) : null;
    // Saved Apple Pay is not confirmed from a click. The sheet lets the device make a new cryptogram.
    if (!chosen || !savedMethodConfirmsOnClick(chosen)) return { status: 'no_saved_method' };
    const customerId = await this.getOrCreateCustomer(userId);
    if (!customerId) return { status: 'no_saved_method' };

    try {
      // #973: retryOnMissingCustomer recovers once if `customerId` has gone stale between the
      // listSavedPaymentMethods() read above and this charge (low-probability race — the common
      // stale-id case already short-circuits to 'no_saved_method' above, since a recreated
      // customer starts with zero saved payment methods).
      const pi = await this.retryOnMissingCustomer(userId, customerId, (cid, attempt) => {
        // `chosen` is the narrowed method. paymentMethodId stays `string | null`.
        // automatic_payment_methods with allow_redirects never sits beside confirm so Stripe
        // does not demand a return_url. The legacy object is built on its own, in the previous
        // field order, so an old idempotency key still replays the body it was created with.
        const onSession: Stripe.PaymentIntentCreateParams = {
          amount: params.amountCents,
          currency: (params.currency ?? 'usd').toLowerCase(),
          customer: cid,
          payment_method: chosen.id,
          confirm: true,
          automatic_payment_methods: { enabled: true, allow_redirects: 'never' as const },
          metadata: params.metadata,
          description: params.description,
        };
        // ld43-wallets-exempt: named saved card, confirmed on-session, allow_redirects never.
        // The previous body also set off_session. A key already used with that body is replayed
        // as-is so the retry returns the original PaymentIntent. New clicks omit off_session.
        const legacyOffSession: Stripe.PaymentIntentCreateParams = {
          amount: params.amountCents,
          currency: (params.currency ?? 'usd').toLowerCase(),
          customer: cid,
          payment_method: chosen.id,
          confirm: true,
          metadata: params.metadata,
          description: params.description,
          off_session: true as const,
        };
        return createPaymentIntentPreservingKey(
          (body: Stripe.PaymentIntentCreateParams) =>
            stripe.paymentIntents.create(body, {
              // The recover suffix stays on this property so the idempotency-key pin can see it.
              idempotencyKey: attempt === 1 ? params.idempotencyKey : `${params.idempotencyKey}-recover`,
            }),
          onSession,
          legacyOffSession,
        );
      });
      if (pi.status === 'succeeded') return { status: 'succeeded', paymentIntentId: pi.id };
      if (pi.status === 'requires_action' && pi.client_secret) {
        return { status: 'requires_action', paymentIntentId: pi.id, clientSecret: pi.client_secret };
      }
      // Any other terminal state — treat as needing the interactive sheet.
      return pi.client_secret
        ? { status: 'requires_action', paymentIntentId: pi.id, clientSecret: pi.client_secret }
        : { status: 'no_saved_method' };
    } catch (err: any) {
      // ONE mapping, exported and unit-tested (`oneClickErrorOutcome`): a decline is its own outcome now, so the
      // Optimize pay step can say "that card was declined" in place instead of dressing a decline as "no saved card"
      // (which would tell a traveler with a card to go add one) or as a 500.
      const outcome = oneClickErrorOutcome(err);
      if (outcome.status === 'no_saved_method') {
        logger.warn({ err: err?.message, userId }, '[FP-1] on-session saved-method charge failed without recoverable PI');
      }
      return outcome;
    }
  }

  /**
   * Create payment intent for bookings
   * @param currency - Three-letter ISO currency code (defaults to 'usd'). Supported: usd, eur, gbp, jpy, aud, sgd.
   */
  /**
   * B2 (one-click booking checkout): `options.offSession` asks for the PaymentIntent to be
   * CONFIRMED here, server-side, against the user's saved card — instead of returning a
   * clientSecret for the browser to confirm interactively.
   *
   * WHY THIS IS AN OPTION ON THIS METHOD, NOT A NEW METHOD. Two things other code depends on are
   * written here and nowhere else: `metadata.bookingIds` (§15c ordering-1 lets ONLY a
   * server-verified PaymentIntent resolve bookings from it, and §19b clears a row's payment
   * provenance from it) and the `payment_intents` row. A parallel off-session helper would have
   * to reproduce both, and the moment it drifted, the webhook and the drift job would stop being
   * able to identify what a one-click checkout paid for. One writer, parameterised.
   *
   * Falls back to the interactive path whenever there is no usable saved method — never a hard
   * failure, so a user without a vaulted card still checks out exactly as before.
   */
  async createPaymentIntent(
    userId: string,
    bookings: any[],
    amount: number,
    isDeposit: boolean = false,
    currency: string = 'usd',
    idempotencyKey?: string,
    options?: { offSession?: boolean; isBalance?: boolean; savedPaymentMethodId?: string }
  ) {
    try {
      // Get user details
      const user = await db.execute(sql`
        SELECT email, first_name, last_name FROM users WHERE id = ${userId}
      `);

      if (!user.rows || user.rows.length === 0) {
        throw new Error('User not found');
      }

      const userRow = user.rows[0] as { email?: string; first_name?: string; last_name?: string };
      const userEmail = userRow.email || `user${userId}@traveloure.com`;

      // Validate currency and compute Stripe amount
      const supportedCurrencies = this.getSupportedCurrencies();
      const effectiveCurrency = supportedCurrencies.includes(currency.toLowerCase()) ? currency.toLowerCase() : 'usd';
      const isZeroDecimal = effectiveCurrency === 'jpy';
      const stripeAmount = isZeroDecimal ? Math.round(amount) : Math.round(amount * 100);

      // Create payment intent
      // Stripe metadata values have 500 char limit, so truncate booking IDs if needed
      const allBookingIds = bookings.map(b => b.id).join(',');
      const truncatedBookingIds = allBookingIds.length > 490 
        ? allBookingIds.substring(0, 490) + '...' 
        : allBookingIds;
      
      const stripeRequestOptions = idempotencyKey
        ? { idempotencyKey: `pi-${idempotencyKey}` }
        : undefined;

      // FP-1: attach the durable Stripe Customer so the PaymentElement sheet offers the user's
      // saved cards (near-one-click) and newly entered cards can be vaulted for next time.
      // Attaching is OPTIONAL here (falls back to a customer-less PI, not a hard failure), so
      // this doesn't use withResolvedCustomer (which bails to null when no customer resolves at
      // all) — it resolves the id itself and, if attaching it 500s with #973's resource_missing,
      // recovers via retryOnMissingCustomer and rebuilds the SAME params with the fresh id.
      const fpCustomerId = await this.getOrCreateCustomer(userId).catch(() => null);

      // B2: resolve a saved card ONLY when off-session confirmation was asked for. A customer with
      // no vaulted method leaves `offSessionMethodId` null and the interactive path is used
      // unchanged — the absence of a saved card must never fail a checkout.
      let offSessionMethodId: string | null = null;
      if (options?.offSession) {
        try {
          const { defaultPaymentMethodId, methods } = await this.listSavedPaymentMethods(userId);
          offSessionMethodId = resolveSavedCardChargeId(
            methods,
            defaultPaymentMethodId,
            options?.savedPaymentMethodId,
          );
          const chosen = offSessionMethodId ? methods.find((method) => method.id === offSessionMethodId) : null;
          if (chosen && !savedMethodConfirmsOnClick(chosen)) offSessionMethodId = null;
        } catch {
          offSessionMethodId = null; // treat a lookup failure as "no saved card", never as an error
        }
      }

      // Shared fields of the previous PaymentIntent body. The named-method legacy replay
      // builds from this and never from buildPaymentIntentParams, so it cannot gain
      // automatic_payment_methods. setup_future_usage stays on the interactive branch only:
      // Stripe rejects it together with off_session confirm, and a vaulted card has nothing to set up.
      const paymentIntentShared = (customerId: string | null) => ({
        amount: stripeAmount,
        currency: effectiveCurrency,
        ...(customerId
          ? {
              customer: customerId,
              ...(offSessionMethodId ? {} : { setup_future_usage: 'off_session' as const }),
            }
          : {}),
        metadata: {
          userId,
          bookingIds: truncatedBookingIds,
          isDeposit: isDeposit.toString(),
          // Lane 7 (ruling 72): the BALANCE leg of a deposit booking. The webhook branches on this
          // to drive `promoteBalancePayment` (deposit_paid → confirmed on stripe_balance_intent_id)
          // instead of `promotePaidCheckout` (which keys on stripe_payment_intent_id).
          ...(options?.isBalance ? { isBalance: 'true' } : {}),
          bookingCount: bookings.length.toString(),
        },
        description: `Traveloure ${options?.isBalance ? 'Balance' : isDeposit ? 'Deposit' : 'Booking'} - ${bookings.length} item(s)`,
        receipt_email: userEmail,
      });
      const buildPaymentIntentParams = (customerId: string | null) => ({
        ...paymentIntentShared(customerId),
        // A named saved card confirms here and also sets automatic_payment_methods with
        // allow_redirects never, so Stripe does not demand a return_url. The named branch
        // is taken only when customerId resolved.
        // LD 43(c): the interactive branch offers wallets (Apple Pay / Google Pay / Link) via
        // automatic payment methods. `allow_redirects: 'never'` is deliberate and is what makes
        // that safe here: every sheet that confirms this PI (StripeCheckout) uses
        // `redirect: 'if_required'` with a SINGLE hard-coded return_url (/booking/confirmation),
        // which is wrong for the deposit, balance and pass flows that share this helper — so a
        // redirect-based method enabled in the Stripe dashboard would strand the traveler on the
        // wrong page. Wallets are NOT redirect methods, so none of them is suppressed by this.
        ...(offSessionMethodId && customerId
          ? { payment_method: offSessionMethodId, confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: 'never' as const } }
          : { automatic_payment_methods: { enabled: true, allow_redirects: 'never' as const } }),
      });
      const legacyPaymentIntentParams = (customerId: string | null) => {
        if (!(offSessionMethodId && customerId)) return buildPaymentIntentParams(customerId);
        return {
          ...paymentIntentShared(customerId),
          payment_method: offSessionMethodId,
          confirm: true,
          off_session: true as const,
        };
      };

      // Stripe rejects reusing an idempotencyKey with different params (`customer` differs on
      // the recovery retry) — vary the key on attempt 2 so the retry can actually land.
      const requestOptionsForAttempt = (attempt: 1 | 2) =>
        attempt === 1 || !stripeRequestOptions
          ? stripeRequestOptions
          : { idempotencyKey: `${stripeRequestOptions.idempotencyKey}-recover` };

      // ld43-wallets-ok: both calls below take `buildPaymentIntentParams`, which sets
      // `automatic_payment_methods: { enabled: true, allow_redirects: 'never' }` on the
      // interactive branch and on the named saved-card branch. ONE author of these params,
      // two callers (§18 rule 1).
      const paymentIntent = fpCustomerId
        ? await this.retryOnMissingCustomer(userId, fpCustomerId, (cid, attempt) =>
            createPaymentIntentPreservingKey(
              (body) => stripe.paymentIntents.create(body, requestOptionsForAttempt(attempt)),
              buildPaymentIntentParams(cid),
              legacyPaymentIntentParams(cid),
            ),
          )
        : await createPaymentIntentPreservingKey(
            (body) => stripe.paymentIntents.create(body, stripeRequestOptions),
            buildPaymentIntentParams(null),
            legacyPaymentIntentParams(null),
          );

      // Store payment intent in database
      const metadataJson = JSON.stringify(paymentIntent.metadata);
      await db.execute(sql`
        INSERT INTO payment_intents (
          stripe_payment_intent_id, user_id, amount, currency,
          status, is_deposit, metadata, created_at
        ) VALUES (${paymentIntent.id}, ${userId}, ${amount}, ${effectiveCurrency}, ${paymentIntent.status}, ${isDeposit}, ${metadataJson}, NOW())
      `);

      return {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amount: paymentIntent.amount,
        // B2: 'succeeded' only ever comes back on the off-session branch. The interactive branch
        // creates without confirming, so it reports 'requires_payment_method' as it always has.
        // Callers that ignore this field behave exactly as before.
        status: paymentIntent.status,
      };
    } catch (error: any) {
      // B2 — a DECLINED or SCA-required off-session confirm. Stripe attaches the PaymentIntent to
      // the error, and that PI is REAL: it exists, it is stamped-able, and the traveler can still
      // complete it interactively. Returning it (rather than throwing) is what keeps a soft
      // decline from being reported to the traveler as "we couldn't reach our payment provider",
      // and keeps the authorized claim rather than sending it to the TTL sweep.
      //
      // Safe either way: markStripeAttempt already ran, so per §15b the sweep must reconcile such
      // a row against Stripe instead of blind-voiding it. This branch just avoids needing that.
      const errPi = error?.raw?.payment_intent ?? error?.payment_intent;
      if (options?.offSession && errPi?.client_secret) {
        console.warn(
          `[checkout] off-session confirm failed (${error?.code ?? 'unknown'}) — falling back to ` +
          `interactive confirmation for PaymentIntent ${errPi.id}`,
        );
        return {
          clientSecret: errPi.client_secret,
          paymentIntentId: errPi.id,
          // Read off the PaymentIntent Stripe attached to the error — the only authoritative
          // amount available here (the locally-computed one is scoped inside the try above).
          amount: errPi.amount ?? 0,
          status: errPi.status,
        };
      }
      console.error('Stripe payment intent error:', error);
      throw new Error(`Payment intent creation failed: ${error.message}`);
    }
  }

  /**
   * Handle Stripe webhook events
   */
  async handleWebhook(event: Stripe.Event) {
    // Every signature-verified Stripe delivery gets one durable event record, including
    // PaymentIntents owned by rails that do not create a row in `payment_intents`.
    // `stripe_event_id` is UNIQUE, so a redelivery or a concurrent delivery converges on
    // one row. This is a RECORD, not a claim — see below.
    //
    // THIS RAIL DOES NOT SKIP ON `processed` (§18 rule 1).
    // `webhook_events` is shared by TWO signature-verified endpoints with two different secrets:
    //
    //   server/routes/bookings.ts (`handleWebhook`, here)            STRIPE_WEBHOOK_SECRET          — the platform ACCOUNT endpoint
    //   server/routes/webhooks.routes.ts (`processStripeWebhookEvent`) STRIPE_CONNECT_WEBHOOK_SECRET — the CONNECT endpoint
    //
    // CORRECTED (R165, G3, ledger `2026-09-27-dispute-hardening`): this comment used to say the two
    // endpoints OVERLAP on `payment_intent.succeeded` / `payment_intent.payment_failed` because
    // Stripe sends one event to "every endpoint subscribed to that type". That is not how the LIVE
    // configuration works. A Connect endpoint receives events that happen ON CONNECTED ACCOUNTS; an
    // account endpoint receives the PLATFORM account's own events. Every checkout PaymentIntent is
    // created on the platform account (no `stripeAccount` header, no `transfer_data`/`on_behalf_of` anywhere under `server/`; sellers are paid by separate transfers), so its
    // `payment_intent.*`, `charge.*` and dispute events can reach THIS endpoint only — whichever of
    // those types it is subscribed to in the dashboard (a subscription list is operator state, so it
    // is deliberately not restated here).
    // The Connect arm's revenue tracking and earnings mint therefore do not run for a platform PI;
    // the platform rail's own promotion (`promotePaidCheckout`) and the completion mint are what
    // do that work. Do not build on an overlap that does not exist.
    //
    // The skip lives on `platform_webhook_consumers` (PAY-1 §3, consumer 'platform'), not on this
    // row. Connect's `processStripeWebhookEvent` used to read `processed` and skip; it no longer
    // does, so marking the row here cannot make the other endpoint skip its switch. A row another
    // rail already marked processed is still handled here.
    //
    // After this handler finishes, the row is marked the same way Connect marks it: `processed=true`
    // on success, or `error` set when the handler throws. That write is not a claim. Success still
    // returns `{ received: true }`. A throw still rejects, so the route still answers 500 and Stripe
    // still retries. An in-flight claim still rejects before any `error` write.
    if (event.id) {
      await db.execute(sql`
        INSERT INTO webhook_events (stripe_event_id, event_type, processed, raw_payload)
        VALUES (${event.id}, ${event.type}, FALSE, ${JSON.stringify(event)}::jsonb)
        ON CONFLICT (stripe_event_id) DO NOTHING
      `);
    }

    try {
      // PAY-1 §3 (ledger `2026-10-15-pay1-payment-checks`): the work runs under ONE claim on
      // platform_webhook_consumers (consumer 'platform'); see webhook-claim.service.ts. A completed
      // claim is a replay and skipped; a live claim held by another delivery answers 500 so Stripe
      // retries; a failure records `error`, leaves `completed_at` NULL and answers 500.
      const claimOutcome = await runUnderWebhookClaim(event, "platform", event, async () => {
      // Saved-method events are a record only. They must not fall through into a
      // payment handler, and they must not grow a local card table.
      if (vaultWebhookDisposition(event.type) === "record_only") {
        // R3 U8a: one amendment to the record-only ruling. `handleSavedMethodEvent` logs for all three types and, for
        // `payment_method.attached` only, may set the traveller's first card as the default. It runs inside this claim,
        // so a replay is skipped and a Stripe failure rethrows into the claim and answers non-2xx for a retry.
        await handleSavedMethodEvent(event);
        return;
      }
      switch (event.type) {
        case 'payment_intent.succeeded':
          await this.handlePaymentSucceeded(event.data.object as Stripe.PaymentIntent);
          break;

        case 'payment_intent.payment_failed':
          await this.handlePaymentFailed(event.data.object as Stripe.PaymentIntent, event);
          break;

        case 'payment_intent.canceled':
          await this.handlePaymentCanceled(event.data.object as Stripe.PaymentIntent, event);
          break;

        case 'payment_intent.requires_action':
          await this.handleRequiresAction(event.data.object as Stripe.PaymentIntent);
          break;

        case 'charge.refunded':
          await this.handleRefund(event.data.object as Stripe.Charge);
          break;

        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
        case 'checkout.session.async_payment_failed': {
          const session = event.data.object as Stripe.Checkout.Session;
          // Delayed methods complete the session before the payment is paid.
          // Fulfillment waits for payment_status paid. A failed async payment
          // never fulfills. Membership stays on customer.subscription.*.
          const fulfillment = checkoutSessionFulfillment(event.type, session.payment_status);
          if (fulfillment !== "fulfill") {
            console.info(checkoutSessionWithholdLogLine(event.type, session.payment_status, session.id));
            break;
          }
          if (session.metadata?.type === 'expert_service') {
            await this.handleExpertServicePayment(session);
          } else if (session.metadata?.type === 'transport_booking') {
            await handleStripePaymentSuccess(session.id);
          }
          break;
        }

        // ── Subscription lifecycle -> plan_memberships (2026-09-21-membership-writer) ──────
        // These three fell through to "Unhandled" before this lane, so a Stripe subscription
        // granted no entitlement at all. Only a SIGNATURE-VERIFIED delivery reaches here, which
        // is why the writer trusts it (§15c: Stripe's word, never a client's).
        //
        // `.deleted` is handled by the SAME writer rather than a second path: Stripe sends the
        // subscription object with `status: "canceled"`, which the writer's explicit mapping turns
        // into `cancelled`. A separate "delete the row" path would be a second author of this
        // table and would also destroy the record of a membership that really existed (§18 rule 1).
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const sub = event.data.object as any;
          const result = await upsertStripeMembership({
            subscriptionId: sub?.id,
            status: sub?.status,
            currentPeriodStart: sub?.current_period_start ?? null,
            currentPeriodEnd: sub?.current_period_end ?? null,
            metadataUserId: sub?.metadata?.userId ?? null,
            metadataPlanKey: sub?.metadata?.planKey ?? null,
            customerId: typeof sub?.customer === 'string' ? sub.customer : sub?.customer?.id ?? null,
          });
          if (!result.written) {
            // §13: a refused write is NAMED, never silent. An unresolvable user or plan key means
            // a real Stripe subscription exists with no entitlement behind it — someone is paying
            // for nothing, and that must be visible in the logs rather than inferred later.
            console.error(
              `[stripe-webhook] subscription ${sub?.id} did NOT record a membership ` +
                `(reason: ${result.reason}, event: ${event.type}). A paying subscriber may have no entitlement.`,
            );
          } else {
            console.log(
              `[stripe-webhook] membership recorded: user=${result.userId} plan=${result.planKey} ` +
                `status=${result.status} (${event.type})`,
            );
          }
          break;
        }

        default:
          console.log(`Unhandled event type: ${event.type}`);
      }
      });
      if (claimOutcome === "already_completed") {
        console.info(`[stripe-webhook] ${event.id} (${event.type}) already completed by consumer=platform — skipped`);
      }
    } catch (error: any) {
      console.error('Webhook handling error:', error);
      // Connect records `error` when the handler throws, then rethrows so the route still
      // answers 500. An in-flight claim throws before that write on the Connect rail.
      if (!(error instanceof WebhookClaimInFlightError)) {
        const processingError = error?.message ?? String(error);
        if (event.id) {
          await db.execute(sql`
            UPDATE webhook_events
            SET error = ${processingError}
            WHERE stripe_event_id = ${event.id}
          `);
        }
      }
      throw error;
    }

    // Same mark Connect writes after its handler finishes. A failure here rejects the
    // delivery, so Stripe retries, matching that handler. It does not re-run the switch.
    if (event.id) {
      await db.execute(sql`
        UPDATE webhook_events
        SET processed    = TRUE,
            processed_at = NOW()
        WHERE stripe_event_id = ${event.id}
      `);
    }
    return { received: true };
  }

  /**
   * Generate a unique booking confirmation code
   */
  private generateConfirmationCode(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = 'TRV';
    for (let i = 0; i < 10; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  /**
   * Handle successful payment — authoritative confirmation path via Stripe webhook.
   * Idempotent: already-confirmed bookings are skipped.
   *
   * TWO RAILS, BOTH SERVED (task #212, legacy-reconciliation lane)
   * ─────────────────────────────────────────────────────────────
   * This handler used to query ONLY the legacy `bookings` table. That table is still live —
   * `POST /api/bookings/process-cart` writes it (its two client surfaces were retired and the
   * endpoint took a DATED no-new-writes switch under D-12, but the ROWS remain and this is how
   * they get confirmed) — so its loop below is KEPT verbatim. But the CART CHECKOUT
   * rail (`POST /api/checkout`) writes `service_bookings`, and its PaymentIntent metadata carries
   * `service_bookings` ids. Passing those ids to `SELECT … FROM bookings` matched zero rows, so
   * the documented "authoritative confirmation path" did nothing at all for a cart checkout
   * (ruling 38 filed this as #212; the TTL sweep was left as the only recovery mechanism).
   *
   * Both rails now run: the cart rail through the ONE shared promotion (`promotePaidCheckout`,
   * the same implementation `POST /api/bookings/confirm-payment` drives — #213), then the legacy
   * rail unchanged. The two id spaces do not overlap, and each path no-ops on ids it does not own.
   *
   * THREE RAILS AS OF ledger 2026-09-12-readymade-recovery-path. The store's `ready_made_purchases`
   * was the SAME failure one table over: a ready-made PaymentIntent carries no `bookingIds` and its
   * row is not a `service_bookings` row, so this handler read the delivery and did nothing, leaving
   * the buyer's own browser as the rail's ONLY writer. It is now recognised by
   * `metadata.type === 'ready_made_purchase'` and driven through the ONE shared
   * `recordAndFulfilReadyMadePurchase` the confirm route drives. Handled FIRST and returned, since
   * a ready-made PI belongs to neither of the booking rails below.
   */
  async handlePaymentSucceeded(paymentIntent: Stripe.PaymentIntent) {
    const { userId, bookingIds, isDeposit, isBalance } = paymentIntent.metadata;

    // Update payment intent status
    await db.execute(sql`
      UPDATE payment_intents SET status = 'succeeded' WHERE stripe_payment_intent_id = ${paymentIntent.id}
    `);

    // ── LANE 7 (ruling 72): the BALANCE leg of a deposit booking ──────────────────────────
    // A balance PI is carried on `stripe_balance_intent_id`, NOT `stripe_payment_intent_id`, so the
    // shared `promotePaidCheckout` below would mis-resolve it (the row's stamped PI is the DEPOSIT
    // PI). Route it to `promoteBalancePayment` (deposit_paid → confirmed, atomic conditional on the
    // balance column). Idempotent: a double signal matches 0 rows and is a no-op. Never fails the
    // webhook — the booking row is the money truth.
    if (isBalance === 'true') {
      try {
        const { promoteBalancePayment } = await import('./checkout-claim.service');
        const balanceIds = (bookingIds ?? '').split(',').map((id: string) => id.trim()).filter(Boolean);
        for (const bId of balanceIds) {
          await promoteBalancePayment({ bookingId: bId, paymentIntentId: paymentIntent.id, actor: 'webhook' });
        }
      } catch (balErr: any) {
        console.error('[webhook] balance payment promotion failed:', balErr?.message ?? balErr);
        if (isCanonicalBookingEmailPersistenceError(balErr)) throw balErr;
      }
      // A balance PI belongs to a service_bookings row already born on the cart rail; the legacy
      // `bookings` loop below never owns it, so return here rather than fall through.
      return;
    }

    // ── READY-MADE STORE RAIL (ready_made_purchases) — the recovery layer this rail never had ──
    // (ledger 2026-09-12-readymade-recovery-path; §15c's "one implementation, two callers" applied
    // one table over.) A ready-made PaymentIntent carries NO `bookingIds` and its row is not a
    // `service_bookings` row, so every branch of this handler matched zero rows and this webhook
    // silently no-opped on it. The purchase row was written ONLY by the buyer's own browser calling
    // `/purchase/confirm`; a tab closed between capture and confirm meant money taken with no
    // purchase, no clone and no author earning — the hole the V-3 detector reports as
    // `rm_pi_succeeded_no_purchase`. The webhook is authorization arriving late, so it drives the
    // SAME `recordAndFulfilReadyMadePurchase` the confirm route drives, never a second fulfilment.
    //
    // The `webhook` actor is what licenses resolving the buyer from `metadata.buyerId` alone: this
    // object came from a signature-verified Stripe delivery (§15c/§17b's SERVER_VERIFIED_ACTORS).
    // Idempotent by construction — an untargeted ON CONFLICT across both unique indexes
    // (`stripe_payment_intent_id` and `idx_rmp_buyer_trip_active`) and the atomic
    // `paid → cloned` claim — so a second delivery, or a race with the buyer's own confirm, creates
    // exactly one row, one clone and one author earning. A live purchase of the same listing on a
    // different PaymentIntent is refused and left for the detector. Never fails the webhook: the purchase row
    // is the money truth and the detector still reports anything this could not resolve (§13).
    // A ready-made PI belongs to no other rail, so this returns rather than falling through.
    if (paymentIntent.metadata?.type === 'ready_made_purchase') {
      try {
        const { recordAndFulfilReadyMadePurchase } = await import('./ready-made-purchase.service');
        const outcome = await recordAndFulfilReadyMadePurchase({
          intent: paymentIntent as any,
          actor: 'webhook',
        });
        if (outcome.ok) {
          logger.info(
            { paymentIntentId: paymentIntent.id, purchaseId: outcome.purchaseId, createdRow: outcome.createdRow },
            `[webhook] ready-made purchase ${outcome.createdRow ? 'RECOVERED' : 'already recorded'} ` +
            `(clone=${outcome.fulfilment.cloneTripId ?? 'none'})`,
          );
        } else {
          logger.warn(
            { paymentIntentId: paymentIntent.id, reason: outcome.reason },
            `[webhook] ready-made purchase NOT recorded: ${outcome.message} — left for the drift detector`,
          );
        }
      } catch (rmErr: any) {
        console.error('[webhook] ready-made purchase recovery failed:', rmErr?.message ?? rmErr);
      }
      return;
    }

    // ── CART-CHECKOUT RAIL (service_bookings) — the shared payment promotion ──────────────
    // Resolved by the row's server-stamped `stripe_payment_intent_id`, and additionally by the
    // PI's own `bookingIds` metadata so the webhook can still recover a booking whose PI was
    // created but never stamped (server died mid-authorization) — the case where the webhook is
    // the FIRST signal of success. Idempotent by atomic conditional: a booking the client
    // already confirmed matches 0 rows and is a no-op, never a double flip.
    try {
      const { promotePaidCheckout, refundLateSuccessOnFailedIntent } = await import('./checkout-claim.service');
      const promotion = await promotePaidCheckout({
        paymentIntentId: paymentIntent.id,
        actor: 'webhook',
        metadataBookingIds: (bookingIds ?? '').split(',').map((id: string) => id.trim()).filter(Boolean),
      });
      // R162 (ledger `2026-09-27-failed-is-final`): THE ONE PLACE A LATE SUCCESS IS REFUNDED. A success
      // on a PaymentIntent whose booking is `failed` is never promoted (failed is final; the promotion
      // recorded the exception). The traveler paid for a booking the platform no longer holds, so it is
      // refunded here — once (the refund's own claim + PI-derived Stripe key), with one traveler notice
      // and the fee record reversed. Only this signature-verified webhook arm calls it: client
      // confirm-payment and one-click refuse without refunding, and the drift job only reports (CLAUDE.md
      // §17; decision-maker ruling Sep 27, 2026). Never throws into the webhook.
      if (promotion.exceptions.some((e) => e.status === 'failed' && e.reason === 'not_promotable')) {
        const refund = await refundLateSuccessOnFailedIntent({ paymentIntentId: paymentIntent.id, actor: 'webhook' });
        logger.info({ paymentIntentId: paymentIntent.id, outcome: refund.outcome }, '[webhook] late success on a failed booking');
      }
    } catch (promoteErr: any) {
      // Never let the cart rail take the legacy rail (or the webhook) down.
      console.error('[webhook] cart-checkout payment promotion failed:', promoteErr?.message ?? promoteErr);
      if (isCanonicalBookingEmailPersistenceError(promoteErr)) throw promoteErr;
    }

    if (!bookingIds) {
      console.log(`[webhook] payment_intent.succeeded: no bookingIds in metadata for ${paymentIntent.id}`);
      return;
    }

    // ── LEGACY RAIL (`bookings`) — the process-cart flow. Unchanged (D-12 closes that rail to
    // NEW writes on a date; confirming rows it already wrote is untouched). ──────────────────
    const bookingIdList = bookingIds.split(',').map((id: string) => id.trim())
      .filter((id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
    if (bookingIdList.length === 0) return;
    await dispatchPaymentTrigger(
      "payments.platform-legacy-booking-success",
      "payment_intent.succeeded",
      paymentIntent,
      { signatureVerified: true },
      async () => {
        for (const bookingId of bookingIdList) {
          // Claim confirmation in the UPDATE itself, not in an earlier SELECT: PostgreSQL rechecks
          // the predicate after a concurrent writer commits, so exactly one delivery wins. The
          // predicate admits only the PRE-PAYMENT statuses (§15c — a late signal never resurrects a
          // cancelled, refunded or expired row). The winner's traveler notice is persisted in the
          // SAME transaction, so a confirmed booking always carries its confirmation email row.
          const confirmationOutboxId = await db.transaction(async (tx) => {
            const confirmationCode = this.generateConfirmationCode();
            let claimed;
            if (isDeposit === 'true') {
              claimed = await tx.execute(sql`
                UPDATE bookings SET
                  status = 'confirmed',
                  payment_status = 'succeeded',
                  confirmed_at = NOW(),
                  confirmation_code = ${confirmationCode},
                  deposit_paid = true,
                  -- PAY-1 §2 (ledger 2026-10-15-pay1-payment-checks): the deposit PaymentIntent is
                  -- recorded on the row it paid for, never overwriting one already there, so the
                  -- refund and the drift job can find it. Stripe's own id (signature-verified).
                  stripe_deposit_intent_id = COALESCE(stripe_deposit_intent_id, ${paymentIntent.id}),
                  stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, ${paymentIntent.id})
                WHERE id = ${bookingId}
                  AND status IN (${sql.join(LEGACY_PREPAYMENT_STATUSES.map(s => sql`${s}`), sql`, `)})
                RETURNING confirmation_code
              `);
            } else {
              claimed = await tx.execute(sql`
                UPDATE bookings SET
                  status = 'confirmed',
                  payment_status = 'succeeded',
                  confirmed_at = NOW(),
                  confirmation_code = ${confirmationCode},
                  deposit_paid = true,
                  balance_paid = true
                WHERE id = ${bookingId}
                  AND status IN (${sql.join(LEGACY_PREPAYMENT_STATUSES.map(s => sql`${s}`), sql`, `)})
                RETURNING confirmation_code
              `);
            }
            if (!claimed.rows?.[0]) return null;
            return persistLegacyBookingConfirmationEmail(tx, bookingId);
          });

          if (confirmationOutboxId === null) {
            await this.reportUnclaimedLegacyPaymentSignal(bookingId, paymentIntent.id);
            continue;
          }

          console.log(`[webhook] confirmed booking ${bookingId} via payment_intent.succeeded (pi=${paymentIntent.id})`);
          // Committed: try the traveler's confirmation once now. The outbox drain is the guarantee.
          kickLegacyConfirmationDelivery(confirmationOutboxId);
        }
      },
    );
  }

  /**
   * A success signal the legacy claim did not take. `confirmed` is a duplicate delivery and a
   * missing row has nothing to confirm; both are skipped quietly. Any OTHER status (cancelled,
   * refunded, expired, disputed) is a LATE payment signal (§15c rule 3): the booking is not
   * resurrected, an error is logged, and ONE `admin_notifications` row
   * (`legacy_late_payment_signal`) records it per booking and PaymentIntent — a redelivered event
   * adds none, because the check and the insert run under one transaction-scoped advisory lock on
   * that pair. `scanLegacyRail` (§17) reports the same drift on its next daily pass. Never throws:
   * the alert must not fail the webhook that carries other bookings.
   */
  private async reportUnclaimedLegacyPaymentSignal(bookingId: string, paymentIntentId: string) {
    try {
      const current = await db.execute(sql`SELECT status FROM bookings WHERE id = ${bookingId}`);
      const status = (current.rows?.[0] as { status: string | null } | undefined)?.status;
      if (current.rows?.length === 0 || status === 'confirmed') {
        console.log(`[webhook] booking ${bookingId} already confirmed or missing — skipping`);
        return;
      }
      logger.error({ bookingId, paymentIntentId, status },
        '[webhook] legacy booking received a payment success signal after leaving pre-payment; not confirmed');
      const metadata = { bookingId, paymentIntentId, status };
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`legacy_late_payment_signal:${bookingId}:${paymentIntentId}`}))`);
        await tx.execute(sql`
          INSERT INTO admin_notifications (type, message, reason, metadata)
          SELECT 'legacy_late_payment_signal',
                 ${`Booking ${bookingId} was paid (PaymentIntent ${paymentIntentId}) while ${status ?? 'without a status'}. It was not confirmed. Check whether to refund the charge.`},
                 'payment_after_terminal_status',
                 ${JSON.stringify(metadata)}::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM admin_notifications
            WHERE type = 'legacy_late_payment_signal'
              AND metadata->>'bookingId' = ${bookingId}
              AND metadata->>'paymentIntentId' = ${paymentIntentId}
          )
        `);
      });
    } catch (err) {
      logger.error({ err, bookingId, paymentIntentId },
        '[webhook] late legacy payment signal could not be recorded in admin_notifications — this log line is the only record');
    }
  }

  /**
   * Handle failed payment
   */
  private logNonCartTerminalPayment(
    paymentIntent: Stripe.PaymentIntent,
    terminalStatus: 'failed' | 'canceled',
  ) {
    const type = paymentIntent.metadata?.type;
    switch (type) {
      case 'optimization_fee':
      case 'trip_pass_purchase':
      case 'ready_made_purchase':
      case 'coordination_fee':
      case 'expert_service':
      case 'ai_task_fee':
      case 'booking_request':
      case 'transport_booking':
        logger.warn(
          { paymentIntentId: paymentIntent.id, type, terminalStatus },
          '[webhook] non-cart payment terminal event recorded; owning rail has no terminal-state mutation in this lane',
        );
        return;
      default:
        logger.warn(
          { paymentIntentId: paymentIntent.id, type: type ?? 'untyped', terminalStatus },
          '[webhook] untyped payment terminal event recorded; no bookingIds or owned rail mutation',
        );
    }
  }

  private async handlePaymentFailed(paymentIntent: Stripe.PaymentIntent, event: Stripe.Event) {
    const { bookingIds } = paymentIntent.metadata;

    // THE CART RAIL (ledger `2026-09-27-platform-payment-failed`, R161). A cart checkout's PI is a
    // PLATFORM PI, so its failure arrives HERE -- and this handler used to update only the legacy
    // `bookings` table below, by `service_bookings` ids that matched nothing, so a declined cart
    // checkout was never marked `failed` (the success-side twin of this bug was §15c / #212). The
    // ONE shared flip -- also the Connect endpoint's -- keys on the row's own stamped PI id, never
    // demotes, emails only what it flipped, and updates the payment_intents ledger row (formerly
    // written inline here). Runs for every PI: it no-ops on PIs no `service_bookings` row carries.
    const { markCheckoutPaymentFailed } = await import('./checkout-claim.service');
    await markCheckoutPaymentFailed({ paymentIntentId: paymentIntent.id, actor: 'platform_webhook' });
    // The cart rail's own late-event trace (its guarded flip no-ops on a booking that is already past pending).
    await this.recordLateCartEvent(event, paymentIntent, 'failed');

    if (!bookingIds) {
      this.logNonCartTerminalPayment(paymentIntent, 'failed');
      return;
    }

    // THE LEGACY RAIL -- still live (D-12 dated cutoff; §15c: both rails run, each no-ops on ids it
    // does not own). The `service_bookings` ids a cart PI carries match nothing here, harmlessly.
    const bookingIdList = bookingIds.split(',').map((id) => id.trim()).filter(Boolean);
    for (const bookingId of bookingIdList) {
      // F7 (#1820, ruling 2026-11-10 brief lines 20-56): a paid or confirmed booking never moves backward. The
      // from-state is part of the SAME statement, so two webhooks racing cannot both win.
      const updated = await db.execute(sql`
        UPDATE bookings SET
          status = 'payment_failed',
          payment_status = 'failed'
        WHERE id = ${bookingId} AND ${BOOKING_IS_PENDING} AND ${BOOKING_IS_NOT_PAID}
        RETURNING id
      `);
      if ((updated.rows ?? []).length === 0) {
        await this.ignoreLateTerminalEvent(event, paymentIntent, bookingId, 'legacy', 'failed');
      }
    }

    // The cart rail's traveler notice is sent by markCheckoutPaymentFailed above; the legacy rail
    // still sends none (unchanged).
  }

  /**
   * F7: ONE warn line for the case the guards now refuse.
   *
   * The booking is already paid, confirmed or canceled, so a later failure/cancel event changes nothing. The line
   * carries `stripeCreated` (the event's own `created`, epoch seconds) because the brief's ordering rule is about
   * time: an event created BEFORE the booking's confirmation can never be the truth about it.
   *
   * NOT DONE IN THIS COMMIT: the brief's step 4 asks for one admin-visible `lateFailureIgnored` record through the
   * existing section 15c record. The 15c record is the reconciliation job's detection surface, and writing to it from
   * the webhook is a separate, reviewable change; logged in the pack's findings (Q-28) rather than guessed here.
   */
  /**
   * F7: the ONE place a refused terminal event is reported.
   *
   * Leon's ruling (Nov 19 2026): log ONLY when the row exists and is paid or confirmed. An id that matches no row
   * (a cart PI's `service_bookings` ids on the legacy rail) says nothing; a redelivery of an already-failed booking
   * says nothing either. The line carries the EVENT's clock (`event.created`, ISO), never the PaymentIntent's, plus
   * the event id, the booking, the rail and the event type.
   *
   * STEP 4 IS STOPPED, not guessed: the brief names `bookings.metadata` for the legacy rail, and that column does
   * not exist in `shared/schema.ts` (`bookings`, line 9111). Leon's rule is "no new column", so the admin-visible
   * record waits for a store that exists. The cart rail's `service_bookings.booking_details` does exist, and its
   * record lands in the cart-path commit.
   */
  private async ignoreLateTerminalEvent(
    event: Stripe.Event,
    paymentIntent: Stripe.PaymentIntent,
    bookingId: string,
    rail: "legacy" | "cart",
    kind: "failed" | "canceled",
  ) {
    try {
      const row = await db.execute(sql`
        SELECT status, payment_status, confirmed_at FROM bookings WHERE id = ${bookingId} LIMIT 1
      `);
      const current = (row.rows ?? [])[0] as
        | { status?: string | null; payment_status?: string | null; confirmed_at?: Date | string | null }
        | undefined;
      // Nothing is said about an id that matches no row (the cart ids on the legacy rail).
      if (!current) return;
      const status = String(current.status ?? "");
      const alreadyTerminal = ["payment_failed", "failed", "canceled", "cancelled"].includes(status);
      const stillPending = (STRIPE_TERMINAL_FROM_STATUSES as readonly string[]).includes(status);
      // Leon's rule (Nov 19 2026): record whenever the row exists, its status is OUTSIDE the pending set, and it is
      // not already failed/cancelled. "Paid or confirmed" was too narrow - it misses completed and in-progress rows.
      if (alreadyTerminal) return;
      if (stillPending) return;
      logger.warn(
        {
          eventId: event.id,
          eventType: event.type,
          bookingId,
          rail,
          kind,
          paymentIntentId: paymentIntent.id,
          stripeCreated: new Date(event.created * 1000).toISOString(),
          bookingStatus: current.status ?? null,
          bookingPaymentStatus: current.payment_status ?? null,
          bookingConfirmedAt: current.confirmed_at ?? null,
          predatesConfirmation:
            current.confirmed_at != null &&
            event.created * 1000 < new Date(current.confirmed_at).getTime(),
        },
        "[stripe-no-backward] late terminal event ignored: the booking has already moved past pending",
      );
      // Step 4: one admin-visible record, merged into the row's own jsonb column, deduplicated on the event id.
      await this.recordLateFailureIgnored(event, bookingId, rail, kind);
    } catch (err: any) {
      logger.warn(
        { eventId: event.id, eventType: event.type, bookingId, rail, kind, paymentIntentId: paymentIntent.id, err: err?.message },
        "[stripe-no-backward] late terminal event ignored (could not read the row for the log line)",
      );
    }
  }

  /**
   * F7 step 4 (Leon, Nov 19 2026): the admin-visible record, in the row's existing jsonb column - never a new column.
   *
   * `bookings.metadata` for the legacy rail, `service_bookings.booking_details` for the cart rail. The entry carries
   * the event id, its type and the event's own `created` (ISO), and the write is deduplicated ON THE EVENT ID: a
   * redelivered event updates nothing and appends nothing, which is what makes "one record" true under retries.
   * `GET /api/admin/bookings/reconciliation-exceptions` lists them beside the reconciliation job's findings.
   */
  private async recordLateFailureIgnored(
    event: Stripe.Event,
    bookingId: string,
    rail: "legacy" | "cart",
    kind: "failed" | "canceled",
  ) {
    const stripeCreated = new Date(event.created * 1000).toISOString();
    const recordedAt = new Date().toISOString();
    const column = rail === "legacy" ? "bookings" : "service_bookings";
    const field = rail === "legacy" ? "metadata" : "booking_details";
    try {
      // The JSON is built IN SQL with every parameter cast: jsonb_build_object cannot infer a type for a bare
      // parameter (that was the warning the CI log carried - Q-34), so each one is `::text`.
      await db.execute(sql`
        UPDATE ${sql.raw(column)} SET ${sql.raw(field)} = jsonb_set(
          COALESCE(${sql.raw(field)}, '{}'::jsonb),
          '{lateFailureIgnored}',
          COALESCE(${sql.raw(field)}->'lateFailureIgnored', '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object(
              'eventId', ${event.id}::text,
              'eventType', ${event.type}::text,
              'kind', ${kind}::text,
              'rail', ${rail}::text,
              'stripeCreated', ${stripeCreated}::text,
              'recordedAt', ${recordedAt}::text
            )
          )
        )
        WHERE id = ${bookingId}
          AND NOT (
            COALESCE(${sql.raw(field)}->'lateFailureIgnored', '[]'::jsonb)
            @> jsonb_build_array(jsonb_build_object('eventId', ${event.id}::text))
          )
      `);
    } catch (err: any) {
      logger.warn(
        { eventId: event.id, bookingId, rail, kind, err: err?.message },
        "[stripe-no-backward] could not write the lateFailureIgnored record",
      );
    }
  }

  /**
   * F7 (Leon, Nov 19 2026): the CART rail's late event.
   *
   * `markCheckoutPaymentFailed` and `releaseClaimsForCanceledIntent` are already guarded - they only flip and release
   * `payment_pending` rows - so when a cart booking is already confirmed, a later failure/cancel matches ZERO rows and
   * left no trace. This reads the row the event named and applies the same rule as the legacy path: the row exists,
   * its status is outside the pending set, and it is not already failed/cancelled. Then it logs and records once.
   */
  private async recordLateCartEvent(
    event: Stripe.Event,
    paymentIntent: Stripe.PaymentIntent,
    kind: "failed" | "canceled",
  ) {
    try {
      // ONE PI CAN CARRY SEVERAL CART BOOKINGS (Leon, Nov 19 2026): a cart checkout stamps every claim's id on the
      // same intent. Read them ALL and record on each row that is past the pending set and not already terminal.
      const res = await db.execute(sql`
        SELECT id, status FROM service_bookings WHERE stripe_payment_intent_id = ${paymentIntent.id}
      `);
      const rows = (res.rows ?? []) as Array<{ id?: string; status?: string | null }>;
      for (const row of rows) {
        if (!row?.id) continue;
        const status = String(row.status ?? "");
        if (["payment_failed", "failed", "canceled", "cancelled"].includes(status)) continue;
        if ((STRIPE_TERMINAL_FROM_STATUSES as readonly string[]).includes(status)) continue;
        logger.warn(
          {
            eventId: event.id,
            eventType: event.type,
            bookingId: row.id,
            rail: "cart",
            kind,
            paymentIntentId: paymentIntent.id,
            stripeCreated: new Date(event.created * 1000).toISOString(),
            bookingStatus: status,
          },
          "[stripe-no-backward] late terminal event ignored: the cart booking has already moved past payment_pending",
        );
        await this.recordLateFailureIgnored(event, row.id, "cart", kind);
      }
    } catch (err: any) {
      logger.warn(
        { eventId: event.id, paymentIntentId: paymentIntent.id, err: err?.message },
        "[stripe-no-backward] could not read the cart booking for a late event",
      );
    }
  }

  /**
   * Handle canceled payment
   */
  private async handlePaymentCanceled(paymentIntent: Stripe.PaymentIntent, event: Stripe.Event) {
    const { bookingIds } = paymentIntent.metadata;

    // Update payment intent status
    await db.execute(sql`
      UPDATE payment_intents SET status = 'canceled' WHERE stripe_payment_intent_id = ${paymentIntent.id} AND status NOT IN ('succeeded')
    `);

    // THE CART RAIL (R165, G3). A cart checkout's stamped claims on this intent are released at once
    // — slot back, item back in the plan, the traveler told once — through the SAME release the
    // stale-authorized sweep uses. No-ops on intents no `payment_pending` row carries.
    const { releaseClaimsForCanceledIntent } = await import('./checkout-claim.service');
    await releaseClaimsForCanceledIntent(paymentIntent.id);
    // The same trace on the cancel side.
    await this.recordLateCartEvent(event, paymentIntent, 'canceled');

    if (!bookingIds) {
      this.logNonCartTerminalPayment(paymentIntent, 'canceled');
      return;
    }

    // Update bookings
    const bookingIdList = bookingIds.split(',').map((id) => id.trim()).filter(Boolean);
    for (const bookingId of bookingIdList) {
      // F7: the same from-state guard as the failed path.
      const updated = await db.execute(sql`
        UPDATE bookings SET
          status = 'canceled',
          payment_status = 'canceled'
        WHERE id = ${bookingId} AND ${BOOKING_IS_PENDING} AND ${BOOKING_IS_NOT_PAID}
        RETURNING id
      `);
      if ((updated.rows ?? []).length === 0) {
        await this.ignoreLateTerminalEvent(event, paymentIntent, bookingId, 'legacy', 'canceled');
      }
    }
  }

  /**
   * Handle 3DS / bank-authentication pending
   * Fires when Stripe cannot auto-confirm a PaymentIntent and needs
   * the customer to complete a challenge (3D Secure, bank redirect, etc.).
   * We stamp the DB row so the admin stuck-payment report picks it up,
   * and log it for observability.
   */
  private async handleRequiresAction(paymentIntent: Stripe.PaymentIntent) {
    const { userId, bookingIds } = paymentIntent.metadata;

    logger.warn(
      {
        paymentIntentId: paymentIntent.id,
        userId,
        bookingIds,
        nextAction: paymentIntent.next_action?.type,
      },
      '[WEBHOOK] payment_intent.requires_action — 3DS / bank challenge pending'
    );

    await db.execute(sql`
      UPDATE payment_intents
      SET status = 'requires_action'
      WHERE stripe_payment_intent_id = ${paymentIntent.id}
    `);
  }

  /**
   * Handle refund
   */
  private async handleRefund(charge: Stripe.Charge) {
    const paymentIntentId =
      typeof charge.payment_intent === 'string' ? charge.payment_intent : (charge.payment_intent as any)?.id ?? null;

    // ── Smoke 13 #1 (ledger `2026-10-06-smoke13-handoff-money`): A RELEASED HOLD IS NOT A REFUND ──
    // Cancelling an UNCAPTURED manual-capture PaymentIntent (the handoff hold, on-trip support) makes
    // Stripe mark its charge `refunded` and attach a refund object for the full authorized amount —
    // but nothing was ever taken (`captured: false`, captured $0). Recording that as a `succeeded`
    // refund is a phantom money fact (§13). Such a delivery writes NOTHING: no audit row, no
    // out-of-band stamp, no settlement promote. The release itself is recorded by the path that
    // cancelled the hold (`released_at` / `withdrawn_at` on the handoff row).
    if (charge.captured === false) {
      logger.info(
        { chargeId: charge.id, paymentIntentId, amount: charge.amount },
        '[WEBHOOK] charge.refunded on an uncaptured charge — a released hold, not a refund; nothing recorded',
      );
      return;
    }

    // R163 amendment (merged design, decision-maker Sep 27, 2026): THE CHARGE'S CUMULATIVE CENTS ARE
    // THE AUTHORITY. The complete refund list is PAGED (never truncated at 100), and a charge whose
    // amounts cannot be trusted is refused BEFORE anything is written — an error answers the
    // delivery and Stripe's retry re-runs it. Refund metadata never decides full vs partial.
    const chargeRefunds = await this.listRefundsForCharge(charge);
    const { validateChargeRefundSnapshot } = await import('../../shared/out-of-band-refund');
    const invalid = validateChargeRefundSnapshot(charge, chargeRefunds);
    if (invalid) throw new Error(`charge.refunded ${charge.id}: ${invalid}`);

    // ── #1288 (ledger `2026-09-24-out-of-band-refund-blocks-mint`): A REFUND WE DID NOT ISSUE ──
    // Runs FIRST and is allowed to throw: it is idempotent, so a failure answers the delivery with an
    // error and Stripe's retry re-runs it. It stamps, holds and alerts; it writes no booking status,
    // releases no slot and reverses no earnings or revenue (R163 — a person resolves the booking).
    const { recordOutOfBandRefund } = await import('./out-of-band-refund.service');
    await recordOutOfBandRefund({
      paymentIntentId,
      chargeId: charge.id,
      chargeAmountCents: charge.amount,
      refunds: chargeRefunds.map((r) => ({
        id: r.id,
        amount: r.amount,
        status: r.status ?? null,
        metadata: r.metadata as Record<string, string> | null,
      })),
    });

    // ONE audit row per Stripe refund id, ours and foreign alike. The previous insert wrote one row
    // with NO refund id on EVERY delivery, so a redelivery duplicated the money record. The same
    // writer serves the app-issued path, so whichever of the two sees a refund first writes its row
    // and the other only enriches it.
    for (const r of chargeRefunds) {
      await recordRefundAuditRow({
        refundId: r.id,
        chargeId: charge.id,
        paymentIntentId,
        amountDollars: r.amount / 100,
        currency: r.currency || charge.currency || 'usd',
        status: r.status ?? 'succeeded',
      });
    }

    // ── D-51 (ledger `2026-09-16-bundle-partial-settlement`): THE WEBHOOK IS THE SECOND PROMOTER ──
    // A refund this charge carries whose metadata names a bundle partial settlement promotes that
    // settlement through the SAME atomic conditional the settlement itself uses
    // (`UPDATE … WHERE settled_at IS NULL` — §15c's one-promotion-two-callers). A redelivery matches
    // zero rows. This rescues the process-died-between-Stripe-and-promote window; it never issues a
    // refund and never touches the booking's status. Dynamic import: the settlement service imports
    // this module statically. Best-effort — a promoter failure must not fail the webhook.
    // The list fetched above (#1288) — the event's own charge omits it on this API version.
    const refundsOnCharge = chargeRefunds;
    for (const r of refundsOnCharge) {
      const md = (r && typeof r === 'object' ? r.metadata : null) as Record<string, string> | null;
      if (!r?.id || md?.source !== BUNDLE_SETTLEMENT_REFUND_SOURCE || typeof md?.bookingId !== 'string') continue;
      try {
        const { promoteBundlePartialSettlement } = await import('./bundle-partial-settlement.service');
        await promoteBundlePartialSettlement({ bookingId: md.bookingId, stripeRefundId: r.id, now: new Date() });
      } catch (err) {
        logger.error({ err, bookingId: md.bookingId, refundId: r.id }, '[WEBHOOK] bundle partial settlement promote failed');
      }
    }

    // A failed-booking refund stays pending until Stripe says succeeded. Best-effort:
    // a promoter failure must not fail the webhook delivery.
    try {
      const { promoteHandoffFailedBookingRefunds } = await import('./handoff.service');
      await promoteHandoffFailedBookingRefunds({
        paymentIntentId,
        refunds: chargeRefunds.map((r) => ({ id: r.id, status: r.status ?? null })),
      });
    } catch (err) {
      logger.error({ err, paymentIntentId }, '[WEBHOOK] failed-booking refund promote failed');
    }
  }

  /**
   * The COMPLETE refund list for a charge, paged. A charge with more than 100 refunds is paged with
   * `starting_after` rather than failing the delivery — a failure that could never succeed would
   * only make Stripe's retry schedule (days, in live mode) hammer a handler. The page cap is a
   * runaway guard, not a business limit; reaching it fails the delivery loudly.
   */
  private async listRefundsForCharge(charge: Stripe.Charge): Promise<Stripe.Refund[]> {
    const embedded = (charge as any).refunds as { data?: Stripe.Refund[]; has_more?: boolean } | null | undefined;
    if (Array.isArray(embedded?.data) && embedded!.has_more === false && (embedded!.data.length > 0 || charge.amount_refunded === 0)) {
      return embedded!.data;
    }
    const all: Stripe.Refund[] = [];
    let startingAfter: string | undefined;
    for (let page = 0; page < REFUND_LIST_MAX_PAGES; page++) {
      const listed = await stripe.refunds.list({
        charge: charge.id,
        limit: 100,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      all.push(...listed.data);
      if (!listed.has_more || listed.data.length === 0) return all;
      startingAfter = listed.data[listed.data.length - 1].id;
    }
    throw new Error(`Charge ${charge.id} has more than ${REFUND_LIST_MAX_PAGES * 100} refunds; refusing a partial list`);
  }

  // NOTE: the legacy `createRefund(bookingId, amount, reason)` was DELETED here (L5 money
  // hardening). It read the legacy `bookings` table — real bookings live in `service_bookings`
  // (CLAUDE.md "Service Model") — accepted a CLIENT-SUPPLIED `amount` (§14), and resolved the
  // payment intent with `JOIN payment_intents pi ON pi.user_id = b.user_id`, which matches ANY
  // payment intent belonging to that user rather than the booking's own (the "wrong-PI bug"
  // recorded in docs/audits/booking-custody-map.md). Its only caller,
  // POST /api/bookings/refund, was re-pointed onto refundServiceBooking below, leaving it dead.
  // Use refundServiceBooking — it is service-booking-native, server-derives the amount, and is
  // idempotent on both layers (§15).

  /**
   * THE amount a service-booking refund sends, server-derived from the row (§14). One computation,
   * two callers: `refundServiceBooking` and `previewServiceBookingRefundCents`, which the refund
   * entry points use to check a lost chargeback BEFORE they touch the ledger (PR #1066).
   */
  private computeServiceBookingRefund(
    row: any,
    options?: { amountOverride?: number; feeRefundPercent?: number },
  ): { amount: number; amountCharged: number; feeRefund: number; totalRefund: number } {
    const totalAmount = parseFloat(row.total_amount || '0');
    // The clamp ceiling is what the traveler was actually CHARGED — read through the ONE
    // `travelerChargeForRow` (§18 rule 1, ledger 2026-09-08-cart-fee-line), never re-composed here.
    // For a row priced under A3 that is price + travel surcharge + the concierge fee: the provider's
    // commission and the insurance leg were WITHHELD FROM THE PAYOUT and never billed, so refunding
    // them would hand back money the traveler never paid. For a PRE-A3 row it is byte-identical to
    // the previous derivation, `total_amount + platform_fee + insurance_fee` (platform-owner ruling
    // 2026-08-10 — a fee-included refund must not be truncated back to total_amount), because that
    // is what those rows really were charged.
    const { amount: amountCharged } = travelerChargeForRow({
      totalAmount,
      platformFee: row.platform_fee,
      insuranceFee: row.insurance_fee,
      conciergeFeeSnapshot: (row.booking_details as any)?.travelerCharge?.conciergeFee ?? null,
    });
    // The two shares — the booking's and the traveler service fee's — are ONE computation shared
    // with the cancellation preview (`computeRefundBreakdown`, ledger
    // `2026-09-27-cancel-preview-equals-refund`), so the number a traveler is shown is the number
    // Stripe is asked for. A FULL refund (no override) is the fee-inclusive charged amount; the fee
    // (ruling 2026-09-02-traveler-fee-refundability, R156) lives in
    // `booking_details.travelerServiceFee`, NOT in total_amount/platform_fee, and refunds at the
    // caller's percent. Both server-derived (§14).
    const b = computeRefundBreakdown({
      bookingChargedDollars: amountCharged,
      feeChargedDollars: travelerFeeChargedOf(row.booking_details),
      amountOverride: options?.amountOverride,
      feeRefundPercent: options?.feeRefundPercent,
    });
    const amount = b.bookingRefundDollars;
    const feeRefund = b.feeRefundDollars;
    const totalRefund = b.totalRefundDollars;
    return { amount, amountCharged, feeRefund, totalRefund };
  }

  /**
   * What this booking charged the traveler, as the two shares a refund works in: the booking share
   * (`travelerChargeForRow`) and the traveler service fee actually charged. The SAME derivation
   * `refundServiceBooking` uses (a full refund's shares), read by the admin exception refund's quote.
   */
  chargedSharesForRow(row: any): { bookingChargedDollars: number; feeChargedDollars: number } {
    const full = this.computeServiceBookingRefund(row, undefined);
    return { bookingChargedDollars: full.amountCharged, feeChargedDollars: full.feeRefund };
  }

  /** The cents `refundServiceBooking` would send for these options, with no side effects. */
  async previewServiceBookingRefundCents(
    bookingId: string,
    options?: { amountOverride?: number; feeRefundPercent?: number },
  ): Promise<number | null> {
    const rows = await db.execute(sql`
      SELECT total_amount, platform_fee, insurance_fee, booking_details
      FROM service_bookings WHERE id = ${bookingId} LIMIT 1
    `);
    const row = rows.rows?.[0] as any;
    if (!row) return null;
    return Math.round(this.computeServiceBookingRefund(row, options).totalRefund * 100);
  }

  /**
   * Refund a SERVICE booking (escrow Phase 4 / docs/design/escrow-spine.md).
   *
   * Unlike the deleted legacy createRefund (which read the legacy `bookings` table), this refunds against
   * service_bookings' OWN stripe_payment_intent_id + total_amount — the real booking rail where
   * disputes live. Amount is server-derived from the row (never client-supplied — §14).
   *
   * Idempotent (§15) on BOTH layers: (a) an atomic NON-FINAL claim (`serviceBookingRefundAttempt`)
   * taken before the Stripe call, whose WHERE also refuses payment_pending/failed/disputed/refunded
   * (§18b); the booking becomes `refunded` only after Stripe returns a refund that did not fail, in
   * one conditional keyed on that claim (R163 amendment); (b) a deterministic Stripe idempotencyKey
   * so even a cross-process retry returns the same refund rather than issuing a second one.
   */
  async refundServiceBooking(
    bookingId: string,
    reason?: string,
    options?: {
      /**
       * Policy-derived partial refund (cancellation-policy.service.ts). Still SERVER-derived —
       * never client-supplied (§14). Clamped to [0, total_amount]; undefined = full refund.
       */
      amountOverride?: number;
      /**
       * Ruling 2026-09-02-traveler-fee-refundability: the percentage (0–100) of the assessed
       * traveler service fee to refund. SERVER-derived by the caller (§14): the cancellation-tier %
       * for a traveler cancellation, 100 for a provider/expert cancellation or a made-whole refund.
       * Omitted → a full booking refund (no `amountOverride`) refunds the full fee; a policy-scaled
       * refund refunds none (conservative — never over-refund without an explicit percent).
       */
      feeRefundPercent?: number;
      /**
       * R163 amendment: only the DISPUTE path (admin dispute-uphold) may refund a `disputed` booking.
       * Every other caller is refused there, so a refund never races an open dispute.
       */
      allowDisputed?: boolean;
    },
  ) {
    const rows = await db.execute(sql`
      SELECT id, total_amount, platform_fee, insurance_fee, stripe_payment_intent_id, status, slot_id, booking_details
      FROM service_bookings WHERE id = ${bookingId} LIMIT 1
    `);
    const row = rows.rows?.[0] as any;
    if (!row) throw new Error('Service booking not found');

    const { amount, amountCharged, feeRefund, totalRefund } = this.computeServiceBookingRefund(row, options);

    if (options?.amountOverride !== undefined && totalRefund <= 0) {
      throw new Error('Refund amount must be greater than zero');
    }
    if (row.status === 'refunded') {
      return { alreadyRefunded: true, amount: totalRefund, status: 'refunded' as const };
    }
    // R163 amendment: the states this refund never touches (payment_pending, failed, disputed,
    // refunded), named ONCE in booking-from-states.ts. The dispute path opts in to `disputed`.
    const refusedFrom = options?.allowDisputed
      ? APP_REFUND_REFUSED_FROM_STATUSES.filter((st) => st !== 'disputed')
      : APP_REFUND_REFUSED_FROM_STATUSES;
    if (refusedFrom.includes(row.status)) {
      throw new ServiceBookingRefundRefusedError(row.status);
    }
    const paymentIntentId = row.stripe_payment_intent_id;
    if (!paymentIntentId) throw new Error('Booking has no payment intent to refund');

    // The internal reason is kept VERBATIM for the audit row below (`refunds.reason`, TEXT);
    // Stripe gets a value from its 3-value enum. See toStripeRefundReason above for why:
    // forwarding 'dispute_upheld' or the traveler's free text 400s at Stripe, and because this
    // flow is ledger-first that 400 left the earner debited and the traveler un-refunded.
    const internalReason = (reason ?? '').trim() || 'requested_by_customer';
    const stripeReason = toStripeRefundReason(internalReason);

    // The idempotency key must be UNAMBIGUOUS for the (operation, amount) pair: Stripe rejects a
    // key reuse with different params, so a policy-scaled partial refund cannot share the plain
    // `refund-sb-<id>` key a full refund may have attempted earlier (or vice versa, or a retry
    // after the policy window shifted the computed amount). Amount-scoped on the TOTAL (booking +
    // fee) so a fee-inclusive refund and a bare-booking refund are retry-distinct at Stripe.
    let amountCents = Math.round(totalRefund * 100);
    let idempotencyKey =
      options?.amountOverride !== undefined
        ? `refund-sb-${bookingId}-${amountCents}`
        : `refund-sb-${bookingId}`;
    let bookingRefund = amount;
    let feeRefundDollars = feeRefund;

    // ── THE CLAIM IS NOT THE COMMITMENT (§15b; R163 amendment, decision-maker Sep 27, 2026) ────────
    // This used to write status='refunded' BEFORE Stripe was called, so a booking read "Refunded"
    // for money that had not moved (and stayed so if the process died). Now the claim is a NON-FINAL
    // marker, `booking_details.serviceBookingRefundAttempt`, taken by ONE atomic conditional that
    // also enforces the refused states (§18b). The booking becomes `refunded` only once Stripe has
    // returned a refund that did not fail (the finalize below).
    const attemptJson = JSON.stringify({
      state: 'processing',
      idempotencyKey,
      amountCents,
      bookingRefundCents: Math.round(amount * 100),
      feeRefundCents: Math.round(feeRefund * 100),
      claimedAt: new Date().toISOString(),
    });
    const claim = await db.execute(sql`
      UPDATE service_bookings
         SET booking_details = COALESCE(booking_details, '{}'::jsonb)
               || jsonb_build_object(${REFUND_ATTEMPT_KEY}::text, ${attemptJson}::jsonb),
             updated_at = NOW()
       WHERE id = ${bookingId}
         AND status NOT IN (${sql.join(refusedFrom.map((st) => sql`${st}`), sql`, `)})
         AND (COALESCE(booking_details, '{}'::jsonb) -> ${REFUND_ATTEMPT_KEY}::text) IS NULL
      RETURNING id
    `);
    if (!claim.rows || claim.rows.length === 0) {
      const latest = (await db.execute(sql`
        SELECT status, booking_details FROM service_bookings WHERE id = ${bookingId} LIMIT 1
      `)).rows?.[0] as any;
      if (!latest) throw new Error('Service booking not found');
      if (latest.status === 'refunded') {
        return { alreadyRefunded: true, amount: totalRefund, status: 'refunded' as const };
      }
      if (refusedFrom.includes(latest.status)) throw new ServiceBookingRefundRefusedError(latest.status);
      const prior = latest.booking_details?.[REFUND_ATTEMPT_KEY];
      const stale =
        prior?.state === 'processing' &&
        Date.parse(prior?.claimedAt ?? '') < Date.now() - REFUND_ATTEMPT_RECLAIM_MS;
      if (prior?.state === 'processing' && (prior.idempotencyKey === idempotencyKey || stale)) {
        // The SAME attempt re-driven (a retry, or a claim left by a process that died mid-call):
        // its STORED key and amounts, so Stripe answers with the one refund that key may have made.
        idempotencyKey = String(prior.idempotencyKey);
        amountCents = Number(prior.amountCents);
        bookingRefund = Number(prior.bookingRefundCents ?? 0) / 100;
        feeRefundDollars = Number(prior.feeRefundCents ?? 0) / 100;
      } else {
        // Another caller holds a live claim for a DIFFERENT refund. That caller owns the booking's
        // refund; this one did not happen (the loser's answer, as before).
        return { alreadyRefunded: true, inFlight: true, amount: totalRefund, status: latest.status };
      }
    }

    let refund: Stripe.Refund;
    try {
      // D-51 (ledger `2026-09-16-bundle-partial-settlement`): the ONE Stripe refund call site for a
      // service booking, shared with the partial settlement below — one implementation, two callers.
      refund = await this.createStripeRefundForBooking({
        paymentIntentId,
        amountCents,
        stripeReason,
        idempotencyKey,
        metadata: { bookingId, source: 'service_booking' },
      });
    } catch (err: any) {
      // §15b: a thrown call does not prove no refund exists. Only a DEFINITIVE refusal — Stripe
      // rejected the request, or our own pre-flight refused before calling — releases the claim so
      // a later, different refund can proceed. Anything else (network, 5xx, timeout) KEEPS it, and
      // the next attempt re-drives the same key.
      const definitive =
        err?.name === 'LostChargebackRefundBlockedError' ||
        err?.type === 'StripeInvalidRequestError' ||
        err?.type === 'StripeCardError';
      if (definitive) {
        await db.execute(sql`
          UPDATE service_bookings
             SET booking_details = booking_details - ${REFUND_ATTEMPT_KEY}::text, updated_at = NOW()
           WHERE id = ${bookingId}
             AND booking_details #>> ${`{${REFUND_ATTEMPT_KEY},idempotencyKey}`}::text[] = ${idempotencyKey}
        `);
      }
      console.error('Service-booking refund error:', err);
      // A lost-chargeback refusal keeps its type so the caller can answer 409 with the reason.
      if (err?.name === 'LostChargebackRefundBlockedError') throw err;
      throw new Error(`Refund failed: ${err.message}`);
    }
    if (refund.status === 'failed' || refund.status === 'canceled') {
      await db.execute(sql`
        UPDATE service_bookings
           SET booking_details = booking_details - ${REFUND_ATTEMPT_KEY}::text, updated_at = NOW()
         WHERE id = ${bookingId}
           AND booking_details #>> ${`{${REFUND_ATTEMPT_KEY},idempotencyKey}`}::text[] = ${idempotencyKey}
      `);
      throw new Error(`Refund failed: Stripe reported refund ${refund.id} as ${refund.status}`);
    }

    // ── FINALIZE: Stripe has the refund; NOW the booking is `refunded` ──────────────────────────
    // ONE atomic conditional keyed on THIS attempt: exactly one caller wins it, and only the winner
    // releases the slot below (a retry that re-drove the same key matches zero rows). The amount
    // refunded is recorded beside the final status, so a partial policy refund reads "Refunded (50%)"
    // — the status is final either way (decision-maker Sep 27, 2026: a cancelled booking must reach
    // a final status or the completion timer pays out on it).
    const chargedCents = Math.round(amountCharged * 100) + Math.round(travelerFeeChargedOf(row.booking_details) * 100);
    const refundRecord = JSON.stringify({
      refundId: refund.id,
      amountCents,
      bookingRefundCents: Math.round(bookingRefund * 100),
      feeRefundCents: Math.round(feeRefundDollars * 100),
      chargedCents,
      refundedAt: new Date().toISOString(),
    });
    const finalized = await db.execute(sql`
      UPDATE service_bookings
         SET status = 'refunded',
             booking_details = (booking_details - ${REFUND_ATTEMPT_KEY}::text)
               || jsonb_build_object(${REFUND_RECORD_KEY}::text, ${refundRecord}::jsonb),
             updated_at = NOW()
       WHERE id = ${bookingId}
         AND status <> 'refunded'
         AND booking_details #>> ${`{${REFUND_ATTEMPT_KEY},idempotencyKey}`}::text[] = ${idempotencyKey}
      RETURNING id
    `);
    const wonFinalize = (finalized.rows?.length ?? 0) > 0;

    await this.recordIssuedRefund({
      bookingId,
      paymentIntentId,
      refund,
      amount: amountCents / 100,
      internalReason,
      feeRefund: feeRefundDollars,
      feeReversalActor: 'refund',
    });
    if (!wonFinalize) {
      return { alreadyRefunded: true, refundId: refund.id, amount: amountCents / 100, status: 'refunded' as const };
    }

    // COMPLETION/REFUND RACE SWEEP (task 1091 review): callers reverse the ledger BEFORE this
    // atomic claim (ledger-first order). A completion mint can commit in between — the caller's
    // reversal finds nothing, the mint wins the confirmed-status guard, and the booking would end
    // 'refunded' with live positive earnings. Now that this refund EXCLUSIVELY owns the terminal
    // status (the claim above), re-run the reversals to sweep any mint that raced in. Both are
    // idempotent flips: if the caller's earlier reversal already did the work, these no-op.
    // Earnings are only swept for FULL refunds (partial refunds deliberately keep the retained
    // share's earnings); platform revenue is swept proportionally, matching caller semantics.
    try {
      const { storage } = await import('../storage');
      const fraction = amountCharged > 0 ? Math.min(bookingRefund / amountCharged, 1) : 1;
      if (fraction >= 1) {
        await storage.reverseEarningsForBooking(bookingId);
      }
      await storage.reversePlatformRevenueForBooking(bookingId, new Date(), fraction);
    } catch (sweepErr) {
      // The refund already succeeded; a sweep failure must not undo it. The admin refund rail
      // re-runs the same idempotent reversals on retry.
      console.error(`[refund] post-claim ledger sweep failed for booking ${bookingId}:`, sweepErr);
    }

    // C3 filed follow-up: a refunded slot-bound booking gives its capacity back so another
    // traveler can book the time. Runs only under this refund's atomic status claim (the flip
    // above matched exactly one caller — §15), so a repeat refund cannot double-release; the
    // release itself floors at 0 and never un-blocks a provider-blocked slot. Best-effort:
    // the refund already succeeded, a release failure must not undo it.
    //
    // RELEASE-ALL-NIGHTS hotfix (§18b-class defect): `row.slot_id` is only the FIRST night of a
    // multi-night stay. `deriveClaimedSlotIds` returns the whole per-night list when the booking
    // carries it (`booking_details.claimedSlotIds`) and falls back to the single `slot_id`
    // otherwise — a pre-fix row releases exactly as it always did. `storage.releaseSlot` is called
    // once PER slot, mirroring its existing floor-at-0 / re-open-if-under-capacity shape per slot
    // (unchanged from before this fix for the single-slot case).
    const slotIdsToRelease = deriveClaimedSlotIds(
      (row.booking_details ?? null) as Record<string, unknown> | null,
      row.slot_id ? String(row.slot_id) : null,
    );
    // V-26 (ledger `2026-09-15-v26-slot-units`): a claim can hold MORE THAN ONE unit of a slot, so
    // the refund gives back exactly what the booking RECORDED it claimed (`claimedSlotUnits`) —
    // not the cart line's priced quantity, and not a flat 1. A pre-V-26 row carries no record and
    // releases 1, which is precisely what it took (§13).
    const slotUnitsToRelease = deriveClaimedSlotUnits(
      (row.booking_details ?? null) as Record<string, unknown> | null,
    );
    if (slotIdsToRelease.length > 0) {
      const { storage } = await import('../storage');
      // Each slot released independently — one slot's failure must not stop the others (a
      // multi-night stay must not leak the remaining nights because night 1's release threw).
      for (const slotId of slotIdsToRelease) {
        try {
          await storage.releaseSlot(slotId, slotUnitsToRelease);
        } catch (releaseErr) {
          console.error(`[refund] slot release failed for booking ${bookingId}, slot ${slotId} (non-critical):`, releaseErr);
        }
      }
    }

    return { refundId: refund.id, amount: amountCents / 100, bookingRefund, feeRefund: feeRefundDollars, status: refund.status };
  }

  /**
   * THE ONE `stripe.refunds.create` CALL SITE for a service booking (D-51, ledger
   * `2026-09-16-bundle-partial-settlement`; §18 rule 1). Three callers drive it: `refundServiceBooking`
   * (the whole-row refund, whose claim is `status = 'refunded'`), `refundBundlePartialSettlement`
   * (the partial settlement, whose claim is the `bundle_partial_settlements` row) and
   * `refundAiTaskProposalFee` (the AI-proposal fee, whose claim is the `plan_proposals` status flip
   * to `refunded` — OPTION B, ledger `2026-09-16-l16-lane1-review-fixes`). It takes NO claim
   * and flips NO status — each caller owns its own §15b claim and decides what a Stripe failure means
   * for it — and it throws the RAW Stripe error so the caller can apply its posture (the whole-row
   * rail reverts its status claim; the settlement leaves its claim reclaimable). The amount and the
   * idempotency key arrive SERVER-DERIVED from the caller's own rows (§14/§15); nothing here reads a
   * request.
   */
  private async createStripeRefundForBooking(input: {
    paymentIntentId: string;
    amountCents: number;
    stripeReason: StripeRefundReason;
    idempotencyKey: string;
    metadata: Record<string, string>;
  }): Promise<Stripe.Refund> {
    // PR #1066: the second layer of the lost-chargeback guard. A route that skipped its pre-ledger
    // check still cannot send money the bank already returned. Throws before any Stripe call.
    const { checkRefundAgainstLostChargebacks, LostChargebackRefundBlockedError } = await import(
      './lost-chargeback-guard.service'
    );
    const guard = await checkRefundAgainstLostChargebacks({
      paymentIntentId: input.paymentIntentId,
      requestedCents: input.amountCents,
      replay: { source: input.metadata.source, bookingId: input.metadata.bookingId },
    });
    if (!guard.allowed) throw new LostChargebackRefundBlockedError(guard);
    return stripe.refunds.create(
      {
        payment_intent: input.paymentIntentId,
        amount: input.amountCents,
        reason: input.stripeReason,
        metadata: input.metadata,
      },
      { idempotencyKey: input.idempotencyKey },
    );
  }

  /**
   * THE ONE RECORDER of an issued refund (the other half of the split above): the `refunds` audit
   * row (migration 156 — the money record that outlives the booking) and the traveler-service-fee
   * `reversal` ledger row (ruling 2026-09-02-traveler-fee-refundability). Best-effort on the ledger
   * half exactly as before: the money already moved, so a recording failure is logged, never undoes
   * the refund. Idempotent per (booking, amount). Skipped when no fee was billed — `feeRefund` is 0.
   */
  private async recordIssuedRefund(input: {
    /**
     * NULL for a refund that reverses no booking — the AI-proposal fee (OPTION B). The column is
     * nullable by design (ON DELETE SET NULL: the audit row outlives its booking), so "no booking"
     * is a state it already holds; `stripe_payment_intent_id` + `reason` identify the refund.
     */
    bookingId: string | null;
    paymentIntentId: string;
    refund: Stripe.Refund;
    /** DOLLARS, 2-decimal — the `refunds.amount` scale (same as `service_bookings.total_amount`). */
    amount: number;
    internalReason: string;
    /** DOLLARS of traveler service fee inside `amount` — 0 when none was billed or refunded. */
    feeRefund: number;
    feeReversalActor: string;
    /**
     * Retained for its callers. Every caller now records at most ONE audit row per Stripe refund id
     * (R163 amendment), so this flag no longer changes anything.
     */
    onceByStripeRefundId?: boolean;
  }): Promise<void> {
    const { bookingId, paymentIntentId, refund, amount, internalReason, feeRefund } = input;
    // ONE audit row per Stripe refund id, whichever of this path and the `charge.refunded` webhook
    // sees the refund first (R163 amendment). `onceByStripeRefundId` is kept for its callers and is
    // now the behaviour for every caller: a second row for one refund double-counts one money movement.
    await recordRefundAuditRow({
      refundId: refund.id,
      chargeId: typeof refund.charge === 'string' ? refund.charge : (refund.charge as any)?.id ?? null,
      paymentIntentId,
      amountDollars: amount,
      currency: refund.currency || 'usd',
      status: refund.status ?? 'succeeded',
      bookingId,
      reason: internalReason,
    });

    if (feeRefund > 0 && bookingId === null) {
      // A traveler service fee is billed on a BOOKING; a booking-less refund (the AI-proposal fee)
      // carries none and its caller passes 0. Reaching here is a caller contract error — said out
      // loud, never silently skipped (§13).
      console.error(
        `[refund] traveler-fee reversal requested for a booking-less refund ${refund.id}; no ledger row can carry it`,
      );
    } else if (feeRefund > 0 && bookingId !== null) {
      try {
        const { recordTravelerServiceFeeReversal } = await import('./fee-ledger.service');
        const res = await recordTravelerServiceFeeReversal({
          bookingId,
          refundAmount: feeRefund,
          actor: input.feeReversalActor,
          stripeRefundRef: refund.id,
          reason: internalReason,
        });
        if (!res.reversed && res.reason === 'original_row_missing') {
          console.error(
            `[refund] traveler-fee reversal skipped for booking ${bookingId}: original ledger row not found (fee refunded; ledger gap logged)`,
          );
        }
      } catch (revErr) {
        console.error(`[refund] traveler-fee ledger reversal failed for booking ${bookingId} (fee already refunded):`, revErr);
      }
    }
  }

  /**
   * D-51 (ledger `2026-09-16-bundle-partial-settlement`) — THE PARTIAL SETTLEMENT'S REFUND. One more
   * caller of the shared call site above, never a second Stripe call site. The amount is the
   * `bundle_partial_settlements` row's PINNED `traveler_refund_cents` — the caller
   * (`bundle-partial-settlement.service.ts`) took that claim BEFORE calling here and re-reads the
   * same cents on every retry, which is what lets the amount-scoped key `bundle-settle-<bookingId>`
   * be unambiguous by construction: one booking settles ONCE, at one amount, and a Stripe retry with
   * that key returns the SAME refund. NO status flip, NO earnings or platform-revenue sweep, NO slot
   * release: the booking stays `partially_completed` and its delivered components stand. Throws the
   * raw Stripe error — the caller's claim stays claimed-but-unpromoted for the TTL sweep (§15b), never
   * a compensating rollback.
   */
  async refundBundlePartialSettlement(input: {
    bookingId: string;
    paymentIntentId: string;
    amountCents: number;
    /** DOLLARS of traveler service fee inside `amountCents` — the proportional share, 0 when none. */
    travelerServiceFeeRefund: number;
    internalReason: string;
  }): Promise<{ id: string; status: string | null }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason(input.internalReason),
      idempotencyKey: `bundle-settle-${input.bookingId}`,
      metadata: { bookingId: input.bookingId, source: BUNDLE_SETTLEMENT_REFUND_SOURCE },
    });
    await this.recordIssuedRefund({
      bookingId: input.bookingId,
      paymentIntentId: input.paymentIntentId,
      refund,
      amount: Math.round(input.amountCents) / 100,
      internalReason: input.internalReason,
      feeRefund: input.travelerServiceFeeRefund,
      feeReversalActor: 'bundle_partial_settlement',
    });
    return { id: refund.id, status: refund.status ?? null };
  }

  /**
   * LD 46 / D-27's money outcome — THE REFUND ON A REJECTED ARTIFACT (ledger
   * `2026-09-17-ld50-remainder-and-artifact-refund`). A THIRD caller of the shared
   * `createStripeRefundForBooking` above, never a fourth Stripe call site.
   *
   * It is deliberately NOT `refundServiceBooking`: that rail's claim is `status <> 'refunded'` (any
   * state may refund) and its key is `refund-sb-<id>`. This outcome may only consume the DISPUTED state
   * the D-27 escalation or the traveler's own dispute created, so its caller
   * (`artifact-rejection-refund.service.ts`) owns a narrower §15b claim and hands the cents in. The key
   * is `artifact-reject-refund-<bookingId>`: one booking is resolved this way ONCE, at one amount, so a
   * cross-process retry returns the SAME refund rather than issuing a second one.
   *
   * NO CLAIM AND NO STATUS FLIP HAPPEN HERE — the caller took both before calling (§15b: claim first,
   * then the external call) — and the raw Stripe error is thrown so the caller can apply its own
   * posture. The amount arrives SERVER-DERIVED from the booking row (§14); nothing here reads a request.
   */
  async refundRejectedArtifact(input: {
    bookingId: string;
    paymentIntentId: string;
    amountCents: number;
    /** DOLLARS of traveler service fee inside `amountCents` — refunded in full with the charge, 0 when none. */
    travelerServiceFeeRefund: number;
    internalReason: string;
  }): Promise<{ id: string; status: string | null }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason(input.internalReason),
      idempotencyKey: `artifact-reject-refund-${input.bookingId}`,
      metadata: { bookingId: input.bookingId, source: ARTIFACT_REJECTION_REFUND_SOURCE },
    });
    await this.recordIssuedRefund({
      bookingId: input.bookingId,
      paymentIntentId: input.paymentIntentId,
      refund,
      amount: Math.round(input.amountCents) / 100,
      internalReason: input.internalReason,
      feeRefund: input.travelerServiceFeeRefund,
      feeReversalActor: 'artifact_rejection_refund',
    });
    return { id: refund.id, status: refund.status ?? null };
  }

  /**
   * OPTION B — REFUND THE AI-PROPOSAL FEE ON EXPIRY (decision-maker ruling 2026-09-16; ledger
   * `2026-09-16-l16-lane1-review-fixes`). The THIRD caller of the shared call site above, never a
   * second `stripe.refunds.create` site (§18 rule 1).
   *
   * The CLAIM is not here: `refundRefusedProposalCharge` (`proposal-charge.service.ts`) flips the
   * `plan_proposals` row to `refunded` with an atomic conditional BEFORE calling this, exactly as
   * the bundle settlement owns its claim on its own table. The AMOUNT arrives server-derived — it is
   * what Stripe reported the proposal's PaymentIntent actually took, recorded on the row at the claim
   * (§14) — and the KEY is `planProposalRefundIdempotencyKey`, derived from the proposal id alone,
   * so a retry and a concurrent loser both get the SAME refund back from Stripe. The audit row is
   * written ONCE per Stripe refund id for the same reason. NO booking is touched (there is none), NO
   * earning is swept (an AI-task fee is 100% platform revenue and was never ledgered — the charge is
   * ledgered at APPLY, and a refused apply never reached that write), NO slot is released. Throws the
   * raw Stripe error: the caller's claim stays claimed-but-unrefunded and its retry re-drives the
   * same key (§15b — never a compensating rollback).
   */
  async refundAiTaskProposalFee(input: {
    proposalId: string;
    tripId: string;
    paymentIntentId: string;
    amountCents: number;
    idempotencyKey: string;
    /** The `refunds.reason` text — `planProposalRefundReason(...)`, carrying the refusal. */
    auditReason: string;
  }): Promise<{ id: string; status: string | null }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason('ai_task_proposal_refused'),
      idempotencyKey: input.idempotencyKey,
      metadata: {
        proposalId: input.proposalId,
        tripId: input.tripId,
        source: AI_TASK_PROPOSAL_REFUND_SOURCE,
      },
    });
    await this.recordIssuedRefund({
      bookingId: null,
      paymentIntentId: input.paymentIntentId,
      refund,
      amount: Math.round(input.amountCents) / 100,
      internalReason: input.auditReason,
      feeRefund: 0,
      feeReversalActor: AI_TASK_PROPOSAL_REFUND_SOURCE,
      onceByStripeRefundId: true,
    });
    return { id: refund.id, status: refund.status ?? null };
  }

  /**
   * A paid Optimize run that ended with no optimized version (ledger
   * `2026-10-20-optimize-paid-failure-refund`). One more caller of the shared refund
   * call site, never a second `stripe.refunds.create`. The claim is the pending
   * `refunds` row `refundFailedPaidOptimizerRun` inserts BEFORE this call. The amount
   * and the key arrive from that caller (Stripe's own remaining amount, one key per
   * PaymentIntent). This method does not write the audit row: the caller promotes the
   * pending row so a retry cannot insert a second one. Throws the raw Stripe error.
   */
  async refundFailedOptimizerRun(input: {
    comparisonId: string;
    paymentIntentId: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<{ id: string; status: string | null; chargeId: string | null; currency: string }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason(OPTIMIZER_RUN_REFUND_REASON),
      idempotencyKey: input.idempotencyKey,
      metadata: {
        comparisonId: input.comparisonId,
        source: OPTIMIZER_RUN_REFUND_SOURCE,
      },
    });
    const chargeId = typeof refund.charge === 'string' ? refund.charge : (refund.charge as { id?: string } | null)?.id ?? null;
    return { id: refund.id, status: refund.status ?? null, chargeId, currency: refund.currency || 'usd' };
  }

  /**
   * R162 (ledger `2026-09-27-failed-is-final`) — A LATE SUCCESS ON A `failed` BOOKING IS REFUNDED.
   * The FOURTH caller of the shared call site above, never a second `stripe.refunds.create` site
   * (§18 rule 1). `failed` is final: when a PaymentIntent whose booking(s) were marked `failed`
   * later SUCCEEDS, the booking stays `failed` and the money goes back.
   *
   * The CLAIM is not here: `refundLateSuccessOnFailedIntent` (`checkout-claim.service.ts`) stamps
   * `booking_details.lateSuccessRefund` on the PI's rows with an atomic conditional BEFORE calling
   * this (§15b). The AMOUNT arrives from Stripe's own read of the PaymentIntent (§14 — what it
   * actually received, less anything already refunded), and the KEY is derived from the PI alone,
   * so a retry, a concurrent loser and a webhook redelivery all get the SAME refund back from Stripe.
   * The audit row is written ONCE per Stripe refund id. Throws the raw Stripe error: the claim stays
   * claimed-but-unrefunded and the next signal re-drives the same key (never a compensating rollback).
   */
  async refundLateSuccessOnFailedBooking(input: {
    paymentIntentId: string;
    amountCents: number;
    idempotencyKey: string;
    /** The booking the audit row names (the first of the PI's rows); all of them ride the metadata. */
    bookingId: string;
    bookingIds: string[];
  }): Promise<{ id: string; status: string | null }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason(LATE_SUCCESS_REFUND_REASON),
      idempotencyKey: input.idempotencyKey,
      metadata: {
        bookingId: input.bookingId,
        bookingIds: input.bookingIds.join(','),
        source: LATE_SUCCESS_REFUND_SOURCE,
      },
    });
    await this.recordIssuedRefund({
      bookingId: input.bookingId,
      paymentIntentId: input.paymentIntentId,
      refund,
      amount: Math.round(input.amountCents) / 100,
      internalReason: LATE_SUCCESS_REFUND_REASON,
      feeRefund: 0,
      feeReversalActor: LATE_SUCCESS_REFUND_SOURCE,
      onceByStripeRefundId: true,
    });
    return { id: refund.id, status: refund.status ?? null };
  }

  /**
   * R162 — Stripe's own facts about a PaymentIntent, for the two decisions that must never be taken
   * on a guess: whether it is safe to CANCEL (never `processing`/`succeeded`), and whether money
   * MOVED (a late success to refund). Throws when Stripe cannot be consulted; callers treat that as
   * "unknown" and act on nothing.
   */
  async retrievePaymentIntentFacts(
    paymentIntentId: string,
  ): Promise<{ id: string; status: string; amountReceivedCents: number; amountRefundedCents: number }> {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] });
    return {
      id: pi.id,
      status: pi.status,
      amountReceivedCents: Number(pi.amount_received ?? 0),
      amountRefundedCents: refundedCentsOnPaymentIntent(pi),
    };
  }

  /**
   * R162 — THE ONE `stripe.paymentIntents.cancel` CALL SITE. The first time the platform cancels a
   * PaymentIntent. `cancelStalePaymentIntent` (`checkout-claim.service.ts`) owns the decision (it
   * reads the intent first and never cancels one that is `processing` or `succeeded`); this is only
   * the call, under a key derived from the PI, so a retry is the same single cancel.
   */
  async cancelPaymentIntent(
    paymentIntentId: string,
    idempotencyKey: string,
    // Smoke 13 #5: a traveler's own withdrawal is `requested_by_customer`; a timer's release (and
    // every pre-existing caller) stays `abandoned`.
    cancellationReason: 'abandoned' | 'requested_by_customer' = 'abandoned',
  ): Promise<{ id: string; status: string }> {
    const pi = await stripe.paymentIntents.cancel(
      paymentIntentId,
      { cancellation_reason: cancellationReason },
      { idempotencyKey },
    );
    return { id: pi.id, status: pi.status };
  }

  /**
   * Step 7b (R323, R-q) — THE handoff AUTHORIZATION: a PaymentIntent with `capture_method: 'manual'`,
   * the first in this codebase. Confirming it places a HOLD on the traveler's card; nothing is taken
   * until `captureHandoffPayment` (the expert's accept) — and `cancelPaymentIntent` releases it when
   * nobody accepts in time. The amount arrives SERVER-DERIVED (§14): the fee band through
   * `resolveExpertReviewAmount` plus the traveler service fee. The key is the logical ask (trip,
   * traveler, kind, scope) so a retry gets the SAME intent back (§15).
   */
  async createHandoffAuthorization(input: {
    userId: string;
    tripId: string;
    kind: string;
    amountCents: number;
    idempotencyKey: string;
    destination: string | null;
    travelerServiceFee?: Record<string, unknown> | null;
    /** Smoke 13 #6: the `expert_requests` row this hold belongs to — named on the PaymentIntent. */
    requestId?: string | null;
  }): Promise<{ clientSecret: string | null; paymentIntentId: string; amountCents: number }> {
    const customerId = await this.getOrCreateCustomer(input.userId).catch(() => null);
    const legacy = {
      amount: Math.round(input.amountCents),
      currency: 'usd' as const,
      capture_method: 'manual' as const,
      metadata: {
        type: 'expert_handoff',
        userId: input.userId,
        tripId: input.tripId,
        handoffKind: input.kind,
        ...(input.requestId ? { handoffRequestId: input.requestId } : {}),
        ...(input.travelerServiceFee ? { travelerServiceFee: JSON.stringify(input.travelerServiceFee).substring(0, 480) } : {}),
      },
      description: `Local expert handoff${input.destination ? ` - ${input.destination}` : ''}`,
      // LD 43(c): wallets on this platform charge too; the handoff sheet confirms with
      // `redirect: 'if_required'` and has no redirect-return page.
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' as const },
    };
    const next = customerId
      ? { ...legacy, customer: customerId, setup_future_usage: 'off_session' as const }
      : legacy;
    const pi = await createPaymentIntentPreservingKey(
      (body) => stripe.paymentIntents.create(body, { idempotencyKey: input.idempotencyKey }),
      next,
      legacy,
    );
    return { clientSecret: pi.client_secret, paymentIntentId: pi.id, amountCents: pi.amount };
  }

  /** Step 7b: the handoff intent as Stripe reports it — status, amounts and our own metadata. */
  async retrieveHandoffPaymentIntent(paymentIntentId: string): Promise<{
    id: string;
    status: string;
    amountCents: number;
    amountCapturableCents: number;
    amountReceivedCents: number;
    metadata: Record<string, string>;
  }> {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    return {
      id: pi.id,
      status: pi.status,
      amountCents: pi.amount,
      amountCapturableCents: Number(pi.amount_capturable ?? 0),
      amountReceivedCents: Number(pi.amount_received ?? 0),
      metadata: (pi.metadata ?? {}) as Record<string, string>,
    };
  }

  /**
   * Step 7b (R323, R-q) — THE ONE `stripe.paymentIntents.capture` CALL SITE. The caller
   * (`handoff.service.ts` accept) owns the claim, taken with an atomic conditional BEFORE this call
   * (§15b); this is only the call, under a key derived from the request, so a retry is one capture.
   */
  async captureHandoffPayment(paymentIntentId: string, idempotencyKey: string): Promise<{ id: string; status: string; amountReceivedCents: number }> {
    const pi = await stripe.paymentIntents.capture(paymentIntentId, {}, { idempotencyKey });
    return { id: pi.id, status: pi.status, amountReceivedCents: Number(pi.amount_received ?? 0) };
  }

  /**
   * Step 7b (R323, R-t) — a withdrawal after capture refunds the fee less the band-named share kept.
   * The SIXTH caller of the shared refund call site, never a second `stripe.refunds.create` (§18 rule
   * 1). The claim (the request's `withdrawn_at`) is the caller's, taken BEFORE this; the amount and
   * the key arrive server-derived from the row. Throws the raw Stripe error.
   */
  async refundHandoffFee(input: {
    requestId: string;
    tripId: string;
    paymentIntentId: string;
    amountCents: number;
    idempotencyKey: string;
    auditReason: string;
  }): Promise<{ id: string; status: string | null }> {
    const refund = await this.createStripeRefundForBooking({
      paymentIntentId: input.paymentIntentId,
      amountCents: input.amountCents,
      stripeReason: toStripeRefundReason(HANDOFF_REFUND_SOURCE),
      idempotencyKey: input.idempotencyKey,
      metadata: { requestId: input.requestId, tripId: input.tripId, source: HANDOFF_REFUND_SOURCE },
    });
    await this.recordIssuedRefund({
      bookingId: null,
      paymentIntentId: input.paymentIntentId,
      refund,
      amount: Math.round(input.amountCents) / 100,
      internalReason: input.auditReason,
      feeRefund: 0,
      feeReversalActor: HANDOFF_REFUND_SOURCE,
      onceByStripeRefundId: true,
    });
    return { id: refund.id, status: refund.status ?? null };
  }

  /** Stripe's status for a handoff refund. An id is not success until this says succeeded. */
  async retrieveHandoffRefund(refundId: string): Promise<{ id: string; status: string | null }> {
    const refund = await stripe.refunds.retrieve(refundId);
    return { id: refund.id, status: refund.status ?? null };
  }

  /**
   * Re-fetch an EXISTING PaymentIntent's client secret (ruling 38).
   *
   * Used by `POST /api/checkout` when the idempotency key resolves to a claim that was already
   * authorized: the retry must be handed back the SAME PaymentIntent (§15 — "a retry produces
   * the same single effect"), never a second one and never a bare `{duplicate:true}` the client
   * would mis-render as success. Returns null for a terminal intent so the caller does not offer
   * a payment sheet that cannot be completed.
   */
  async getPaymentIntentClientSecret(
    paymentIntentId: string,
  ): Promise<{ clientSecret: string; paymentIntentId: string; amount: number } | null> {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (!pi.client_secret) return null;
    if (pi.status === 'succeeded' || pi.status === 'canceled') return null;
    return { clientSecret: pi.client_secret, paymentIntentId: pi.id, amount: pi.amount };
  }

  /**
   * Get payment intent status
   */
  async getPaymentIntentStatus(paymentIntentId: string) {
    try {
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
      return {
        id: paymentIntent.id,
        status: paymentIntent.status,
        amount: paymentIntent.amount / 100,
        currency: paymentIntent.currency,
      };
    } catch (error: any) {
      console.error('Error retrieving payment intent:', error);
      throw new Error(`Payment intent retrieval failed: ${error.message}`);
    }
  }
  /**
   * Create Payment Intent for Expert Review Service (for embedded checkout)
   */
  async createExpertServicePaymentIntent(
    userId: string,
    userEmail: string,
    variantId: number,
    comparisonId: number,
    destination: string,
    serviceType: 'review' | 'review_and_book' | 'full_concierge',
    amount: number,
    notes: string,
    currency: string = 'usd',
    /** Ruling 2026-09-02 (path 5): the traveler-fee snapshot, carried in the PI metadata so the
     *  request-confirmation step can ledger it from Stripe's own word (server-verified, §14). */
    travelerServiceFee?: Record<string, unknown>,
  ) {
    try {
      const serviceTitles = {
        review: 'Review Only',
        review_and_book: 'Review & Book',
        full_concierge: 'Full Concierge',
      };

      const supportedCurrencies = this.getSupportedCurrencies();
      const effectiveCurrency = supportedCurrencies.includes(currency.toLowerCase()) ? currency.toLowerCase() : 'usd';
      const isZeroDecimal = effectiveCurrency === 'jpy';
      const stripeAmount = isZeroDecimal ? Math.round(amount) : Math.round(amount * 100);

      const customerId = await this.getOrCreateCustomer(userId).catch(() => null);
      const legacy = {
        amount: stripeAmount,
        currency: effectiveCurrency,
        metadata: {
          type: 'expert_service',
          userId,
          variantId: variantId.toString(),
          comparisonId: comparisonId.toString(),
          destination,
          serviceType,
          notes: notes.substring(0, 450),
          // Ruling 2026-09-02 (path 5): the traveler-fee snapshot as a compact JSON string, read
          // back at request confirmation to write the fee_ledger row (bounded well under 500 chars).
          ...(travelerServiceFee ? { travelerServiceFee: JSON.stringify(travelerServiceFee).substring(0, 480) } : {}),
        },
        description: `Expert ${serviceTitles[serviceType]} - ${destination}`,
        receipt_email: userEmail,
        // LD 43(c): wallets on this platform charge too. allow_redirects 'never' — the expert
        // service sheet confirms with `redirect: 'if_required'` and has no redirect-return page.
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: 'never' as const,
        },
      };
      const next = customerId
        ? { ...legacy, customer: customerId, setup_future_usage: 'off_session' as const }
        : legacy;
      // §15 (MONEY_MAP F-3): deterministic key — variantId+comparisonId+serviceType+userId is
      // the stable identity of this logical charge (a retry can't mint a second uncaptured PI;
      // a different serviceType/variant for the same user is a genuinely different charge).
      const paymentIntent = await createPaymentIntentPreservingKey(
        (body) => stripe.paymentIntents.create(body, {
          idempotencyKey: `expert-svc-${variantId}-${comparisonId}-${serviceType}-${userId}`,
        }),
        next,
        legacy,
      );

      return {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amount: paymentIntent.amount,
      };
    } catch (error: any) {
      console.error('Expert payment intent error:', error);
      throw new Error(`Payment intent creation failed: ${error.message}`);
    }
  }

  /**
   * Create Stripe Checkout Session for Expert Review Service
   */
  async createExpertServiceCheckout(
    userId: string,
    userEmail: string,
    variantId: number,
    comparisonId: number,
    destination: string,
    serviceType: 'review' | 'review_and_book' | 'full_concierge',
    amount: number,
    notes: string,
    successUrl: string,
    cancelUrl: string,
    currency: string = 'usd'
  ) {
    try {
      const serviceTitles = {
        review: 'Review Only',
        review_and_book: 'Review & Book',
        full_concierge: 'Full Concierge',
      };

      const supportedCurrencies = this.getSupportedCurrencies();
      const effectiveCurrency = supportedCurrencies.includes(currency.toLowerCase()) ? currency.toLowerCase() : 'usd';
      const isZeroDecimal = effectiveCurrency === 'jpy';
      const unitAmount = isZeroDecimal ? Math.round(amount) : Math.round(amount * 100);

      // Hosted Checkout uses the Dashboard's dynamic payment methods. Fulfillment
      // waits for payment_status paid (ledger `2026-10-21-checkout-dynamic-methods`).
      // The expert-service PaymentIntent above is the embedded sheet.
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: userEmail,
        line_items: [
          {
            price_data: {
              currency: effectiveCurrency,
              product_data: {
                name: `Expert ${serviceTitles[serviceType]} - ${destination}`,
                description: `Travel expert service for your ${destination} trip`,
              },
              unit_amount: unitAmount,
            },
            quantity: 1,
          },
        ],
        metadata: {
          type: 'expert_service',
          userId,
          variantId: variantId.toString(),
          comparisonId: comparisonId.toString(),
          destination,
          serviceType,
          notes: notes.substring(0, 450), // Stripe metadata limit
        },
        success_url: successUrl,
        cancel_url: cancelUrl,
      });

      return {
        sessionId: session.id,
        url: session.url,
      };
    } catch (error: any) {
      console.error('Stripe checkout session error:', error);
      throw new Error(`Checkout session creation failed: ${error.message}`);
    }
  }

  /**
   * Handle successful expert service payment (called from webhook)
   */
  /** Retrieve a PaymentIntent for server-side verification; null on any error (treated as
   *  unverified by callers — the safe failure direction for a payment check). */
  async retrievePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent | null> {
    try {
      return await stripe.paymentIntents.retrieve(paymentIntentId);
    } catch {
      // Safe failure direction: callers treat null as unverified (see JSDoc above).
      return null;
    }
  }

  async handleExpertServicePayment(session: Stripe.Checkout.Session) {
    try {
      if (session.payment_status !== "paid") {
        console.info(checkoutSessionWithholdLogLine("checkout.session", session.payment_status, session.id));
        return;
      }
      const { userId, variantId, comparisonId, destination, serviceType, notes } = session.metadata || {};
      
      if (!userId || !variantId || !comparisonId) {
        console.error('Missing metadata in expert service session');
        return;
      }

      // Create the expert request now that payment is complete
      await db.execute(sql`
        INSERT INTO expert_requests (
          user_id, variant_id, comparison_id, destination,
          request_type, expert_fee, notes, status, payment_status,
          stripe_session_id, created_at
        ) VALUES (
          ${userId}, ${parseInt(variantId)}, ${parseInt(comparisonId)}, ${destination},
          ${serviceType}, ${(session.amount_total || 0) / 100}, ${notes || ''}, 'pending', 'paid',
          ${session.id}, NOW()
        )
      `);

      console.log(`Expert service payment completed for user ${userId}`);

      // F3 (revenue-model review): this fee was collected but never ledgered. Record it as 100%
      // platform revenue at capture (coordination-fee precedent — the reviewing expert is paid via
      // the earnings ledger when the work completes, split = filed decision). Idempotent on the
      // Stripe session id (§15 — checkout.session webhooks redeliver).
      try {
        const { revenueTrackingService } = await import("./revenue-tracking.service");
        await revenueTrackingService.recordRevenueEventOnce({
          sourceType: "expert_review_fee",
          sourceId: session.id,
          grossAmount: (session.amount_total || 0) / 100,
          description: `Expert ${serviceType} fee — ${destination}`,
          metadata: { userId, serviceType, destination },
        });
      } catch (revErr) {
        console.error("[expert-service] revenue record failed (non-fatal):", revErr);
      }

      // Fire-and-forget: T5 funnel event (expert requested after payment)
      try {
        await trackFunnelEvent({
          userId,
          eventType: "expert_requested",
          funnelStage: "T5",
          eventData: {
            variantId,
            comparisonId,
            destination,
            serviceType,
            stripeSessionId: session.id,
          },
        });
      } catch (_) {}
    } catch (error: any) {
      console.error('Error handling expert service payment:', error);
      throw error;
    }
  }
}

export const stripePaymentService = new StripePaymentService();
