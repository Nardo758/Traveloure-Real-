/**
 * STRIPE RECONCILIATION — the daily Stripe-vs-DB DRIFT DETECTOR.
 *
 * WHY THIS FILE CHANGED (reconciliation-detection lane; DECISIONS.md ruling 40)
 * ────────────────────────────────────────────────────────────────────────────
 * Recovery on the money path is three-layered — the client confirm, the Stripe webhook and the
 * TTL sweep, all driving ONE promotion implementation (ruling 39, CLAUDE.md §15c). DETECTION was
 * one-eyed. This job scanned ONLY the legacy `bookings` table, so **cart checkout — the primary
 * checkout — was invisible to it**: `service_bookings` ids never appear in the legacy table, the
 * two id spaces are disjoint, and the queries matched zero rows without erroring. Nothing in the
 * platform told anyone that money and the database disagreed about a cart purchase.
 *
 * ONE JOB, BOTH RAILS. The legacy rail is still live (`POST /api/bookings/process-cart`,
 * CLAUDE.md §15c), so its two original checks are kept verbatim in behaviour and simply
 * re-expressed as two of the classifications below. The cart rail gains seven more.
 * D-12 (ledger `2026-09-15-d12-service-bookings-canonical`) gave that endpoint a DATED
 * no-new-writes switch and retired its two client surfaces (`/booking-demo`, the
 * itinerary-comparison board's "Book Now"). THIS SCAN IS DELIBERATELY UNCHANGED BY THAT: a rail
 * that stops taking new rows still owns every row it already wrote, and a detector that stopped
 * looking would make the oldest money on the platform the least watched (§17).
 *
 * ONE JOB, *THREE* RAILS (ready-made-reconciliation-rail lane; punchlist V-3)
 * ─────────────────────────────────────────────────────────────────────────
 * `ready_made_purchases` — the store lane's purchase table (CLAUDE.md: "`ready_made_trips` is the
 * single store lane") — appeared NOWHERE in this file, so §17's own history repeated itself one
 * table over: a ready-made PaymentIntent carries `metadata.type='ready_made_purchase'` and NO
 * `bookingIds`, and its row is not a `service_bookings` row, so every cart-rail query matched zero
 * rows and errored on nothing. A Stripe success whose delivery never completed had no detector at
 * all, while the cart rail had three recovery layers and a scan.
 *
 * The rail is added in the SHAPE the existing two already take — a third `ReconciliationRail`
 * value, a third `scan*Rail` function, the same append-only exception rows, the same run row — and
 * NOT as a second job or a parallel scanner.
 *
 * ITS LINKAGE IS CLEANER THAN THE CART RAIL'S, and no new write was needed for it (§17 rule 4):
 * `ready_made_purchases.stripe_payment_intent_id` is **NOT NULL and UNIQUE**, the row is inserted
 * only AFTER Stripe says `succeeded` (so born-`paid` is correct and there is no provisional state
 * to reason about), and the PaymentIntent self-identifies through metadata `createPaymentIntent`
 * wrote server-side at `POST /api/ready-made/:id/purchase`.
 *
 * THERE IS NO *MONEY* REPAIR ON THIS RAIL, AND THAT HAS NOT CHANGED. `fulfillReadyMadePurchase`
 * is idempotent and would be TEMPTING to call here; it is deliberately NOT called. A detector that
 * fulfils is a second, unreviewed delivery path.
 *
 * THE RAIL DOES NOW TAKE THE CART RAIL'S SHAPE OF EXCEPTION, ONE CLASS OVER FROM MONEY (D-18,
 * ledger `2026-09-15-d18-announced-marker`). The cart exception exists because
 * `promotePaidCheckout` is a RATIFIED recovery layer whose logic is merely arriving late (§15c).
 * R6 hands a DELIVERED purchase carrying no announcement marker to `notifyBuyerOfReadyMadeDelivery`
 * — likewise an existing shared writer, likewise arriving late, and it moves NO money: it tells a
 * buyer about a delivery that already happened. The job writes `ready_made_purchases.notified_at`
 * NEVER; the sender owns it.
 *
 * THE FINDING THIS LANE RECORDED HAS SINCE BEEN RULED AND FIXED — AND THE FIX IS NOT HERE
 * (ledger 2026-09-12-readymade-recovery-path). This header used to read "the ready-made rail has NO
 * ratified recovery layer of its own", because the purchase row was created only by the buyer's own
 * browser calling `/purchase/confirm` while `handlePaymentSucceeded` keyed on `metadata.bookingIds`
 * and no-opped. That gap is closed ON THE WEBHOOK: it now recognises
 * `metadata.type === 'ready_made_purchase'` and drives the ONE shared
 * `recordAndFulfilReadyMadePurchase`. §17 is unchanged by that — the JOB still only detects, and
 * whether the drift job may ALSO fulfil a ready-made purchase is a separate decision nobody has
 * made. Expect `rm_pi_succeeded_no_purchase` to fire far less often now; if it still fires, that is
 * INFORMATION (an unresolvable PaymentIntent, a delivery that never arrived), not noise.
 *
 * DETECT, DON'T REPAIR — and the ONE exception
 * ────────────────────────────────────────────
 * This job writes exception rows. It NEVER voids, refunds, cancels or invents a booking. Repair
 * belongs to the three recovery layers plus a human; a detector that also repairs is a fourth,
 * unreviewed writer on the money path.
 *
 * The single exception is `pi_succeeded_claim_provisional`: a PaymentIntent Stripe says SUCCEEDED
 * whose booking is still an unpromoted claim. That is not new repair logic — it is recovery layer
 * 2's own logic arriving late, so the job hands it to the EXISTING shared promotion
 * (`promotePaidCheckout`, `actor="reconciliation"`), which is atomic-conditional, idempotent and
 * diary-logged exactly as the webhook path is. If the promotion does not take, the drift is
 * recorded as an exception like everything else.
 *
 * EVERY RUN IS RECORDED, INCLUDING A CLEAN ONE
 * ────────────────────────────────────────────
 * A `reconciliation_runs` row is written for every pass — completed, skipped (no Stripe key) or
 * failed. Silence must be distinguishable from the job not having run; the old version logged
 * "Clean" to stdout and left no durable trace at all, so "no exceptions today" and "the scheduler
 * died three weeks ago" looked identical from the admin page.
 *
 * ID LINKAGE — NO NEW WRITES WERE NEEDED
 * ─────────────────────────────────────
 *   • `service_bookings.stripe_payment_intent_id` — stamped by `stampAuthorization` (ruling 38).
 *   • `pi.metadata.bookingIds` — written by `createPaymentIntent`; the ONLY link for a claim whose
 *     PI was never stamped (the server-died-mid-authorization window). TRUNCATED past 490 chars,
 *     which is why the sibling `idempotency_key` convention below matters.
 *   • `service_bookings.idempotency_key` — bare on the first row of a checkout, `key#1`, `key#2` …
 *     on the rest, so one row identifies its whole checkout (`findPriorClaim` convention).
 *   • `refunds.stripe_refund_id` / `.stripe_payment_intent_id` — the DB side of a reversal.
 *   • Legacy rail: `charge.metadata.bookingId` ↔ `bookings.id`, `bookings.stripe_payment_intent_id`.
 *
 * THE EXPECTED CHARGE AMOUNT is server-derived, never taken from Stripe and never from a client
 * (§14), through the ONE `travelerChargeForRow` every charge/refund surface now shares (§18 rule 1,
 * ledger 2026-09-08-cart-fee-line). `POST /api/checkout` charges price + travel surcharge (both in
 * `total_amount`) + the concierge fee + the traveler service fee; `platform_fee` — the provider's
 * WITHHELD commission + insurance + concierge — is NOT charged to the traveler and is therefore no
 * longer expected. A row claimed BEFORE that ruling carries no `travelerCharge` snapshot and IS
 * still expected the old way (`total_amount + platform_fee`), because that is what it was charged:
 * reading a historical row the new way would raise a false amount_mismatch on every one of them
 * (§13). No rate literal anywhere in this file (§8).
 */

import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { getStripeSecretKey } from "../utils/stripe-key";
import { gte, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { filterUnsuppressedByKeys, reconciliationDigest } from "../services/reconciliation-suppression";
import { bookings, adminNotifications, reconciliationExceptionSuppressions } from "@shared/schema";
import type { ReconciliationExceptionKind } from "@shared/schema";
import type { ReconciliationRail } from "@shared/reconciliation-kinds";
// M2-2: the payout rail's verdict and its staleness rule, pure and shared.
import { STUCK_PAYOUT_HOURS, classifyStuckPayout } from "@shared/payout-reconciliation";
import { LATE_SUCCESS_REFUND_KEY, promotePaidCheckout } from "../services/checkout-claim.service";
// Ledger `2026-09-21-membership-reconciliation`: §17's narrow exception, THIRD instance. The job
// hands a drifted subscription to the ONE writer of `plan_memberships` and writes that table
// through nothing of its own — and it IMPORTS the status mapping rather than re-deriving it, so the
// detector and the writer can never disagree about what a row should say (§18 rule 1).
import {
  upsertStripeMembership,
  mapStripeSubscriptionStatus,
} from "../services/plan-membership-writer.service";
// D-18 (ledger `2026-09-15-d18-announced-marker`): §17's ONE narrow exception, one rail over from
// `promotePaidCheckout`. The job hands an unannounced delivery to the EXISTING shared sender — it
// writes `ready_made_purchases.notified_at` through nothing of its own, ever.
import { notifyBuyerOfReadyMadeDelivery } from "../services/ready-made-notifications.service";
import { READY_MADE_ANNOUNCE_GRACE_MS, READY_MADE_ANNOUNCE_GRACE_MINUTES } from "../config/ready-made-announce.config";
import { bookingChargeShare, chargeShareTolerance } from "../services/booking-charge-share";
import {
  readNoItemReason,
  NO_ITEM_BOOKING_CLASSES,
  NO_ITEM_REASON_KEY,
} from "@shared/no-item-booking";
import { logger } from "../infrastructure/logger";

// ── Tunables ─────────────────────────────────────────────────────────────────────────────────

/** How far back a pass looks, on BOTH sides. One day, matching the daily schedule, with the
 *  overlap that a 24h job scanning a 24h window naturally gives. */
const SCAN_WINDOW_HOURS = 24;

/** Stripe list page size. One page per resource — a platform doing more than this in a day needs
 *  pagination, which is a deliberate follow-up rather than an unbounded loop inside a cron job. */
const STRIPE_PAGE_LIMIT = 100;

/** Cap on cart bookings examined per pass. Hitting it is LOGGED AS AN ERROR, never absorbed —
 *  see `loadCartBookings`. */
const CART_SCAN_LIMIT = 1000;

/** Cap on ready-made purchases examined per pass. Same posture as `CART_SCAN_LIMIT`: hitting it is
 *  logged as an error rather than absorbed, because a detector that silently stops looking is
 *  worse than no detector. */
const READY_MADE_SCAN_LIMIT = 1000;

/**
 * How long a ready-made purchase may sit `paid` with no clone before it is reported as undelivered.
 *
 * NOT a fee, a rate or a margin (§8) — it is a LIVENESS window, the same kind of constant as
 * `holdWindowDays` and `ADMIN_REFUND_OUTER_BOUND_DAYS`. `POST /purchase/confirm` INSERTs the row
 * and then calls `fulfillReadyMadePurchase` in the same request, so `paid`-with-no-clone is the
 * NORMAL state for the milliseconds in between. Reporting inside that gap would indict a purchase
 * that is being delivered while the scan reads it — the detector crying wolf on its own arithmetic,
 * exactly what `amountTolerance` exists to avoid one classification over.
 */
const READY_MADE_FULFILMENT_GRACE_MS = 15 * 60 * 1000;

/**
 * Money comparison tolerance, in DOLLARS — `chargeShareTolerance` (server/services/booking-charge-share.ts),
 * moved there unchanged by R163 (ledger `2026-09-27-dashboard-refund-reads-refunded`) so the refund
 * label and this job read ONE rounding bound (§18 rule 1).
 */
const amountTolerance = chargeShareTolerance;

/** Stripe statuses that mean the money actually moved. */
const PI_SUCCEEDED = "succeeded";

/** Booking statuses that assert the traveler HAS paid — each one must have a real PaymentIntent
 *  behind it (the `paid-service-bookings-have-payment-intent` invariant, scripts/invariants.mjs). */
//
// D-34 (ledger `2026-09-16-d32-d35-bundle-components`): `partially_completed` JOINS this list. A
// partially completed bundle is an ordinary cart-rail row with a real PaymentIntent behind it, and
// a status nobody's list knows is a paid state with no money-integrity oversight (brief §3). It does
// NOT join `TERMINAL_STATUSES` below — the row can still be refunded per component, and its
// `total_amount` is never rewritten (brief §2 rule 5), so kinds A and C must keep seeing it.
const PAID_EQUIVALENT_STATUSES = ["confirmed", "in_progress", "completed", "delivered", "disputed", "partially_completed"];

/** Statuses a claim can be in that are NOT yet a purchase — an in-flight checkout, not drift. */
const PROVISIONAL_STATUSES = ["payment_pending", "pending"];

/**
 * D-11 — the statuses for which "no plan item" is NOT a finding.
 *
 * `payment_pending` is an UNAUTHORIZED PROVISIONAL CLAIM by construction (§15b) and the item link
 * is written at PROMOTE (`markItemPurchased`), not at birth, so an in-flight checkout legitimately
 * has no linked item for the duration of the charge — reporting it would be the detector crying
 * wolf on the spine's own ordering, the same discipline `READY_MADE_FULFILMENT_GRACE_MS` keeps one
 * rail over. The other three are rows that are NO LONGER an obligation: a swept claim, a cancelled
 * booking, a reversed one. (A REFUNDED row that WAS linked keeps its `booking_id` — the reversal
 * edge deliberately leaves it on the row — so this exemption only ever covers rows that never had
 * one.)
 *
 * STATED NEGATIVE SPACE: an UNKNOWN status is deliberately NOT exempt. `service_bookings.status`
 * is a plain `varchar(30)` with no CHECK, so a value nobody listed here is reported rather than
 * silently excused — a detector that fails open on a vocabulary change is no detector.
 */
const NO_ITEM_EXEMPT_STATUSES = ["payment_pending", "expired", "cancelled", "refunded"];

/** Statuses from which a booking can never be promoted (ruling 39's TERMINAL_UNPROMOTABLE). */
const TERMINAL_STATUSES = ["expired", "failed", "payment_failed", "cancelled", "canceled", "refunded"];

// ── Types ────────────────────────────────────────────────────────────────────────────────────

// The rail vocabulary lives beside the kinds in `shared/reconciliation-kinds.ts` (§18 rule 1).
// Re-exported so existing importers of this module are untouched.
export type { ReconciliationRail } from "@shared/reconciliation-kinds";
export type ReconciliationSeverity = "critical" | "warning";

export interface ReconciliationException {
  rail: ReconciliationRail;
  kind: ReconciliationExceptionKind;
  severity: ReconciliationSeverity;
  /** Deterministic identity of the DRIFT FACT — the UNIQUE key that makes the append-only insert
   *  idempotent across daily passes (a month-long drift is ONE row, not thirty). */
  dedupeKey: string;
  bookingId?: string | null;
  paymentIntentId?: string | null;
  chargeId?: string | null;
  expectedAmount?: number | null;
  actualAmount?: number | null;
  currency?: string | null;
  details?: Record<string, unknown>;
}

export interface ReconciliationResult {
  runId: string | null;
  status: "completed" | "skipped" | "failed";
  skipReason?: string;
  exceptions: ReconciliationException[];
  /** Rows this pass actually inserted (detected minus already on record). */
  newExceptions: number;
  /** Claims recovered via the shared promotion (the one narrow repair). */
  promoted: number;
  checkedPaymentIntents: number;
  checkedCharges: number;
  checkedRefunds: number;
  checkedCartBookings: number;
  checkedBookings: number;
  /**
   * Ready-made purchase rows examined this pass.
   *
   * NOW PERSISTED (D-42, migration 301, ledger `2026-09-15-d42-reconciliation-tallies`). The V-3
   * lane recorded here that this count reached only this response and the pass's log line, leaving
   * a SCHEDULED pass with no durable record of the rail's work — the asymmetry §17 rule 2 exists
   * to prevent, since every other rail has a column. It is now written onto
   * `reconciliation_runs.checked_ready_made_purchases` by `closeRun`, the existing run-row writer,
   * on every terminal path. §13 on the column: it is NULLABLE with no default and there is no
   * backfill, so NULL on a row means that pass never tallied this rail — never that it examined
   * zero purchases.
   */
  checkedReadyMadePurchases: number;
  /**
   * Stripe subscriptions examined this pass (ledger `2026-09-21-membership-reconciliation`).
   * PERSISTED to `reconciliation_runs.checked_subscriptions` by `closeRun` on every terminal path
   * — §17 rule 2, the same reasoning that gave the ready-made rail its column in migration 301.
   * §13 on the column: NULLABLE, no default, no backfill, so NULL on a row means that pass never
   * tallied this rail — never that it examined zero subscriptions.
   */
  checkedSubscriptions: number;
  /**
   * M2-2: payouts parked in `processing` past the staleness window that this pass examined, and
   * Stripe transfers it read to decide them.
   *
   * NOT PERSISTED, and that is a stated limit rather than an oversight (section 17 rule 2 says
   * every rail should have a column). A column means a migration, which is not in this lane, so
   * these reach the response and the pass's log line only -- exactly where the ready-made rail's
   * tallies lived before migration 301 gave them columns.
   */
  checkedStuckPayouts: number;
  checkedTransfers: number;
  /** True when the injected reader exposes no `listTransfers`, so the payout rail did not run. A
   *  pass that did not look is not a pass that found nothing (section 13). */
  payoutRailSkipped: boolean;
  /**
   * Subscription ids this pass handed to the EXISTING `upsertStripeMembership` and which now carry
   * a converged membership row. §17's narrow exception, third instance (after `promotePaidCheckout`
   * on the cart rail and `notifyBuyerOfReadyMadeDelivery` on the ready-made rail): the job writes
   * `plan_memberships` through NOTHING of its own — the one writer owns it.
   */
  membershipHandOffs: string[];
  /**
   * D-18 — purchase ids this pass handed BACK to the shared notifier and which now carry an
   * announcement (ledger `2026-09-15-d18-announced-marker`). The COUNT is now persisted too, on
   * `reconciliation_runs.ready_made_announce_hand_offs` (D-42, migration 301) — the same nullable,
   * no-default, no-backfill posture. The IDS stay here and are deliberately not stored: which
   * purchases were announced is a per-purchase fact and lives on the purchase
   * (`ready_made_purchases.notified_at`), not on a run summary. A hand-off that FAILED is in
   * neither place — it is an `rm_delivery_not_announced` exception row, which IS durable.
   */
  readyMadeAnnounceHandOffs: string[];
  ranAt: string;
  /** Back-compat with the pre-existing admin page/endpoint shape, which renders `mismatches`.
   *  Legacy-rail entries only ever carried these two kinds; now every kind lands here. */
  mismatches: Array<{
    type: string;
    chargeId?: string;
    bookingId?: string;
    paymentIntentId?: string;
    amount?: number;
  }>;
}

/**
 * The Stripe half, injectable so the behavioural suite can seed every drift case against a real
 * database with NO network and NO Stripe key. Same technique as the sweep's `StripeIntentLookup`.
 */
export interface StripeReader {
  listPaymentIntents(createdGteUnix: number): Promise<Stripe.PaymentIntent[]>;
  listCharges(createdGteUnix: number): Promise<Stripe.Charge[]>;
  listRefunds(createdGteUnix: number): Promise<Stripe.Refund[]>;
  /** Ledger `2026-09-21-membership-reconciliation`. On the SAME injectable interface as the other
   *  three, which is what lets the membership rail's whole drift matrix be proven against a real
   *  database with NO network and NO Stripe key. */
  listSubscriptions(createdGteUnix: number): Promise<Stripe.Subscription[]>;
  /**
   * M2-2 (AUDIT-BACKOFFICE-OPS.md batch M2). OPTIONAL, deliberately: seven existing suites
   * implement this interface as a fake, and a required fifth method would break every one of them
   * at the type level for a rail none of them exercises. A reader that does not list transfers
   * SKIPS the payout rail and the result says `payout_rail_skipped`, which is the section 13 answer: the
   * pass did not look, and that is not the same fact as finding no drift.
   */
  listTransfers?(createdGteUnix: number): Promise<Stripe.Transfer[]>;
}

function defaultStripeReader(): StripeReader | null {
  const key = getStripeSecretKey();
  if (!key) return null;
  const stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as any });
  return {
    listPaymentIntents: async (from) =>
      (await stripe.paymentIntents.list({ created: { gte: from }, limit: STRIPE_PAGE_LIMIT })).data,
    listCharges: async (from) =>
      (await stripe.charges.list({ created: { gte: from }, limit: STRIPE_PAGE_LIMIT })).data,
    listRefunds: async (from) =>
      (await stripe.refunds.list({ created: { gte: from }, limit: STRIPE_PAGE_LIMIT })).data,
    listSubscriptions: async (from) =>
      (await stripe.subscriptions.list({
        created: { gte: from },
        // `status: "all"` is deliberate: a cancelled subscription whose row still GRANTS is exactly
        // the drift this rail exists to catch, and the default listing omits it.
        status: "all",
        limit: STRIPE_PAGE_LIMIT,
      })).data,
    // M2-2: transfers are LISTED and matched on `metadata.payoutId`, which the transfer path writes
    // server-side. They are deliberately not looked up by idempotency key: Stripe exposes no such
    // lookup, and transfers are not in the Search API, so a scan of the window with a metadata
    // match is the only way to ask "did this payout's transfer actually happen".
    listTransfers: async (from) =>
      (await stripe.transfers.list({ created: { gte: from }, limit: STRIPE_PAGE_LIMIT })).data,
  };
}

// ── DB row shapes (raw SQL so the cart rail can be read by PI id OR by booking id in one go) ──

interface CartBookingRow {
  id: string;
  status: string | null;
  stripePaymentIntentId: string | null;
  totalAmount: string;
  platformFee: string | null;
  idempotencyKey: string | null;
  travelerId: string | null;
  createdAt: Date | null;
  hasReconciliationException: boolean;
  /** PS15 / ruling 46 — the §15b pre-flight marker `bookingDetails.stripeAttemptAt`. Its presence
   *  is the ONLY evidence in the row that this booking's PaymentIntent came from the checkout
   *  spine (`markStripeAttempt` writes it immediately before `paymentIntents.create`, and both
   *  stamping paths act only on rows that already carry it). A stamped row without it has
   *  UNVERIFIABLE payment provenance — see the `payment_provenance_unverified` classification. */
  hasStripeAttempt: boolean;
  /** Ruling 2026-09-02-traveler-fee-applies-everywhere: the traveler service fee CHARGED on this row
   *  (0 when covered). It rode the Stripe charge but is deliberately NOT in total_amount/platform_fee
   *  (those are provider-facing), so the expected-charge derivation must add it back or every
   *  fee-bearing checkout would read as an amount_mismatch. */
  travelerFeeCharged: string | null;
  /** Ledger 2026-09-08-cart-fee-line: `booking_details.travelerCharge.conciergeFee` — the only part
   *  of `platform_fee` the traveler is charged. NULL ⇒ a PRE-A3 row, whose charge really did
   *  include the whole platform_fee; `travelerChargeForRow` reads the two apart, which is what
   *  keeps this job from manufacturing an amount_mismatch on every historical booking (§13). */
  travelerChargeConciergeFee: string | null;
  /** D-11 (ledger `2026-09-15-d11-no-item-booking-exception`): the trip this booking NAMES, if any.
   *  A booking with no trip is plain commerce and is not this classification's business. */
  tripId: string | null;
  /** Whether ANY `itinerary_items` row points at this booking (`booking_id`, migration 159) — the
   *  LD 39 item→booking link. Computed in SQL beside the row so the detector does no per-row read. */
  hasLinkedItem: boolean;
  /** `booking_details.noItemReason` — the NAMED-CLASS mark a birth site with no item reference
   *  composes (`shared/no-item-booking.ts`). Read as a raw string deliberately: an unrecognised
   *  value still exempts nothing, because the predicate below asks `readNoItemReason` and that
   *  refuses anything outside the ratified set (§13 — an unknown string is not a class). */
  noItemReason: string | null;
  /** R162: `booking_details.lateSuccessRefund.refundId` is present — the webhook refunded a late
   *  success on this `failed` row. Read only; the job never refunds (§17). */
  lateSuccessRefunded: boolean;
}

/** The expected Stripe amount for ONE row — `bookingChargeShare` (server/services/booking-charge-share.ts),
 *  moved there unchanged by R163 so the refund label and this job read ONE per-booking share. */
function expectedChargeForRow(r: CartBookingRow): number {
  return bookingChargeShare({
    totalAmount: r.totalAmount,
    platformFee: r.platformFee,
    conciergeFeeSnapshot: r.travelerChargeConciergeFee,
    travelerFeeCharged: r.travelerFeeCharged,
  });
}

function mapCartRow(r: any): CartBookingRow {
  return {
    id: String(r.id),
    status: r.status ?? null,
    stripePaymentIntentId: r.stripe_payment_intent_id ?? null,
    totalAmount: String(r.total_amount ?? "0"),
    platformFee: r.platform_fee == null ? null : String(r.platform_fee),
    idempotencyKey: r.idempotency_key ?? null,
    travelerId: r.traveler_id ?? null,
    createdAt: r.created_at ? new Date(String(r.created_at)) : null,
    hasReconciliationException: Boolean(r.has_recon_exception),
    hasStripeAttempt: Boolean(r.has_stripe_attempt),
    travelerFeeCharged: r.traveler_fee_charged == null ? null : String(r.traveler_fee_charged),
    travelerChargeConciergeFee:
      r.traveler_charge_concierge_fee == null ? null : String(r.traveler_charge_concierge_fee),
    tripId: r.trip_id ?? null,
    hasLinkedItem: Boolean(r.has_linked_item),
    noItemReason: r.no_item_reason == null ? null : String(r.no_item_reason),
    lateSuccessRefunded: Boolean(r.late_success_refunded),
  };
}

const CART_COLUMNS = sql`
  id, status, stripe_payment_intent_id, total_amount, platform_fee, idempotency_key,
  traveler_id, created_at, (booking_details ? 'reconciliationException') AS has_recon_exception,
  (COALESCE(booking_details, '{}'::jsonb) ? 'stripeAttemptAt') AS has_stripe_attempt,
  booking_details->'travelerServiceFee'->>'charged' AS traveler_fee_charged,
  booking_details->'travelerCharge'->>'conciergeFee' AS traveler_charge_concierge_fee,
  trip_id,
  /* ONE spelling of the key (see the NO_ITEM_REASON_KEY note on CartBookingRow, and §18 rule 1):
     the bind parameter is the same constant the composer and the strip use. The ::text cast is
     load-bearing — jsonb ->> unknown is ambiguous between the text and the integer operator, so an
     uncast bind parameter cannot be resolved at plan time. */
  booking_details->>${NO_ITEM_REASON_KEY}::text AS no_item_reason,
  /* R162: whether the WEBHOOK has recorded a late-success refund on this row (the job only reads it). */
  (COALESCE(booking_details -> ${LATE_SUCCESS_REFUND_KEY}::text, '{}'::jsonb) ? 'refundId') AS late_success_refunded,
  EXISTS (
    SELECT 1 FROM itinerary_items ii WHERE ii.booking_id = service_bookings.id
  ) AS has_linked_item
`;

// ── The job ──────────────────────────────────────────────────────────────────────────────────

export async function runStripeReconciliation(opts?: {
  triggeredBy?: "scheduled" | "manual" | "test";
  stripeReader?: StripeReader;
  windowHours?: number;
  /** Restrict the CART-rail scan to these booking ids. Operational scoping (reconcile one
   *  checkout on demand) and what lets the behavioural suite assert exact per-pass counts
   *  without a neighbouring row in the same database changing them. */
  onlyBookingIds?: string[];
  /** Restrict the READY-MADE scan to these purchase ids. Same purpose as `onlyBookingIds` one
   *  rail over: operational scoping, and what lets the behavioural suite assert exact per-pass
   *  counts without a neighbouring row in the same database changing them. */
  onlyPurchaseIds?: string[];
  /** Restrict the MEMBERSHIP scan to these subscription ids. Same purpose as the two above. */
  onlySubscriptionIds?: string[];
  /** Restrict the PAYOUT scan to these payout ids. Same purpose as the three above. */
  onlyPayoutIds?: string[];
  /** Skip the DB write of the run + exception rows. Never used in production; the promotion
   *  path is unaffected. */
  dryRun?: boolean;
}): Promise<ReconciliationResult> {
  const ranAt = new Date().toISOString();
  const triggeredBy = opts?.triggeredBy ?? "scheduled";
  const windowStart = new Date(Date.now() - (opts?.windowHours ?? SCAN_WINDOW_HOURS) * 60 * 60 * 1000);
  const windowUnix = Math.floor(windowStart.getTime() / 1000);

  const runId = opts?.dryRun ? null : await openRun(triggeredBy, windowStart);

  const base: ReconciliationResult = {
    runId,
    status: "completed",
    exceptions: [],
    newExceptions: 0,
    promoted: 0,
    checkedPaymentIntents: 0,
    checkedCharges: 0,
    checkedRefunds: 0,
    checkedCartBookings: 0,
    checkedBookings: 0,
    checkedReadyMadePurchases: 0,
    readyMadeAnnounceHandOffs: [],
    checkedSubscriptions: 0,
    membershipHandOffs: [],
    checkedStuckPayouts: 0,
    checkedTransfers: 0,
    payoutRailSkipped: false,
    ranAt,
    mismatches: [],
  };

  const reader = opts?.stripeReader ?? defaultStripeReader();
  if (!reader) {
    logger.info("[RECONCILIATION] STRIPE_SECRET_KEY not set — skipping (run RECORDED as skipped)");
    base.status = "skipped";
    base.skipReason = "stripe_secret_key_missing";
    await closeRun(runId, base, "STRIPE_SECRET_KEY not set — nothing was compared");
    return base;
  }

  try {
    const [paymentIntents, charges, refunds, subscriptions] = await Promise.all([
      reader.listPaymentIntents(windowUnix),
      reader.listCharges(windowUnix),
      reader.listRefunds(windowUnix),
      reader.listSubscriptions(windowUnix),
    ]);
    base.checkedPaymentIntents = paymentIntents.length;
    base.checkedCharges = charges.length;
    base.checkedRefunds = refunds.length;

    const exceptions: ReconciliationException[] = [];

    // ── CART RAIL ────────────────────────────────────────────────────────────────────────────
    const cart = await scanCartRail({
      paymentIntents,
      refunds,
      windowStart,
      onlyBookingIds: opts?.onlyBookingIds,
      exceptions,
    });
    base.checkedCartBookings = cart.scannedBookings;
    base.promoted = cart.promoted;

    // ── LEGACY RAIL (behaviour preserved verbatim; still live per CLAUDE.md §15c) ────────────
    const legacy = await scanLegacyRail({ charges, windowStart, exceptions });
    base.checkedBookings = legacy.scannedBookings;

    // ── READY-MADE RAIL (the store lane; punchlist V-3) ──────────────────────────────────────
    const readyMade = await scanReadyMadeRail({
      paymentIntents,
      refunds,
      windowStart,
      onlyPurchaseIds: opts?.onlyPurchaseIds,
      exceptions,
    });
    base.checkedReadyMadePurchases = readyMade.scannedPurchases;
    base.readyMadeAnnounceHandOffs = readyMade.announceHandOffs;

    // ── MEMBERSHIP RAIL (ledger `2026-09-21-membership-reconciliation`) ─────────────────────
    const membership = await scanMembershipRail({
      subscriptions,
      onlySubscriptionIds: opts?.onlySubscriptionIds,
      exceptions,
    });
    base.checkedSubscriptions = membership.scannedSubscriptions;
    base.membershipHandOffs = membership.handOffs;

    // -- PAYOUT RAIL (M2-2) -------------------------------------------------------------------
    // Read AFTER the other four so an added Stripe call cannot delay the rails that were already
    // here, and skipped entirely by a reader that does not expose transfers.
    if (typeof reader.listTransfers === "function") {
      const transfers = await reader.listTransfers(windowUnix);
      base.checkedTransfers = transfers.length;
      const payout = await scanPayoutRail({
        transfers,
        onlyPayoutIds: opts?.onlyPayoutIds,
        exceptions,
      });
      base.checkedStuckPayouts = payout.scannedStuckPayouts;
    } else {
      base.payoutRailSkipped = true;
    }

    base.exceptions = exceptions;
    base.mismatches = exceptions.map((e) => ({
      type: e.kind,
      ...(e.chargeId ? { chargeId: e.chargeId } : {}),
      ...(e.bookingId ? { bookingId: e.bookingId } : {}),
      ...(e.paymentIntentId ? { paymentIntentId: e.paymentIntentId } : {}),
      ...(e.actualAmount != null ? { amount: e.actualAmount } : {}),
    }));

    if (runId) {
      base.newExceptions = await persistExceptions(runId, exceptions);
    }

    if (exceptions.length > 0) {
      logger.error(
        {
          runId,
          detected: exceptions.length,
          newlyRecorded: base.newExceptions,
          promoted: base.promoted,
          byKind: countByKind(exceptions),
        },
        "[RECONCILIATION] money/database DRIFT detected — see GET /api/admin/reconciliation/exceptions",
      );
      // Keep feeding the existing daily-digest surface (admin_notifications type
      // `reconciliation_mismatch` → admin-digest-scheduler §D → the digest email). The persisted
      // rows are the durable record; this is the notification that a human is already subscribed
      // to, and removing it would silently unsubscribe them.
      await notifyDigest(exceptions, base.newExceptions).catch((err) =>
        logger.error({ err }, "[RECONCILIATION] digest notification insert failed (rows still persisted)"),
      );
    } else {
      logger.info(
        {
          runId,
          paymentIntents: base.checkedPaymentIntents,
          charges: base.checkedCharges,
          refunds: base.checkedRefunds,
          cartBookings: base.checkedCartBookings,
          legacyBookings: base.checkedBookings,
          readyMadePurchases: base.checkedReadyMadePurchases,
          // D-18: a pass that re-drove an unannounced delivery DID something, and "clean" must not
          // be the only word for it (§17 rule 2's reasoning, one line down).
          readyMadeAnnounceHandOffs: base.readyMadeAnnounceHandOffs.length,
          subscriptions: base.checkedSubscriptions,
          // A pass that converged a membership DID something, and "clean" must not be the only
          // word for it — the same reasoning D-18 applied one rail over.
          membershipHandOffs: base.membershipHandOffs.length,
        },
        "[RECONCILIATION] clean pass — no drift (run RECORDED so silence is distinguishable from a dead job)",
      );
    }

    await closeRun(runId, base, null);
    return base;
  } catch (err: any) {
    logger.error({ err, runId }, "[RECONCILIATION] pass FAILED — recorded as failed, nothing repaired");
    base.status = "failed";
    await closeRun(runId, base, String(err?.message ?? err));
    return base;
  }
}

// ── MEMBERSHIP RAIL (plan_memberships; ledger `2026-09-21-membership-reconciliation`) ────────
//
// THE HOLE THIS CLOSES. `plan_memberships` has exactly ONE writer — `upsertStripeMembership` —
// driven ONLY by a signature-verified Stripe webhook. If that webhook is never delivered (retries
// exhausted, an outage, a deploy window, a misconfigured endpoint) the member is CHARGED BY STRIPE,
// holds NO entitlement, and until this rail existed NOTHING anywhere looked. §17's other three
// rails scan bookings and know nothing about subscriptions.
//
// THE COMPARISON KEYS ON LINKAGE THAT ALREADY EXISTS (§17 rule 4). It matches a Stripe subscription
// to `plan_memberships.stripe_subscription_id` and nothing else — no user resolution, no metadata
// interpretation, no new marker. Adding a write to the audited path to make detection easier would
// put the detector inside the thing it audits.
//
// §13 — A MANUAL OR BETA GRANT IS NEVER TOUCHED, AND THE REASON IS STRUCTURAL.
// `plan_memberships.source` is one of {stripe, manual, beta}. A manual or beta grant is a
// deliberate, legitimate row and must NEVER be reported as drift or disturbed.
//
// WHAT ACTUALLY PROTECTS IT is that this rail only ever acts on rows matched BY A SUBSCRIPTION ID
// IT READ FROM STRIPE, and a manual grant has none — so it cannot appear in the `IN (…)` list
// below whatever else changes. The `stripe_subscription_id IS NOT NULL` clause is therefore
// REDUNDANT given that list, and is kept only to state the intent at the point of the read. It is
// NOT the protection, and a test that "proves" it by deleting it proves nothing: verified by
// regression — removing the clause leaves the whole suite green.
//
// §18 rule 1 — THE STATUS MAPPING IS NOT RE-DERIVED HERE. `mapStripeSubscriptionStatus` already
// owns Stripe-status → {active,lapsed,cancelled}, including past_due/unpaid/incomplete → lapsed and
// an unknown status failing SAFE to lapsed. It is IMPORTED. A second mapping in the detector would
// let the job and the writer disagree about what a row should say, which is the one disagreement a
// drift detector must not have.
//
// §17's NARROW EXCEPTION, THIRD INSTANCE — AND THE JOB STILL WRITES NOTHING OF ITS OWN.
// "Detect, don't repair" carries one sanctioned move: handing a row to an EXISTING shared writer so
// that writer's own logic arrives late. `promotePaidCheckout` is that move on the cart rail;
// `notifyBuyerOfReadyMadeDelivery` is it on the ready-made rail (D-18). This is the same shape:
// the job calls `upsertStripeMembership` — the ONE writer — and never touches `plan_memberships`
// itself. It is safe by construction because that writer is a single atomic
// `INSERT … ON CONFLICT (stripe_subscription_id) DO UPDATE` against migration 316's partial unique
// index, so a hand-off cannot double-write and a retry converges. §17b already rules that this
// job's authenticated read with the platform's OWN secret key is server-verified, so the
// subscription it acts on is Stripe's word, not a client's.
// Ratified 2026-09-21 by the decision-maker.
//
// THE ORDINARY CASE RECORDS NOTHING (the D-18 rule). When the hand-off converges the row there is
// no drift left, and an exception would be a durable, append-only accusation about a fact the same
// pass just fixed. ONLY a hand-off that could not resolve the membership is recorded — and the
// recorded `details.reason` is the WRITER'S own named refusal (`no_user` / `no_plan_key`), never a
// reason this job invented.
//
// STATED NEGATIVE SPACE (§18d) — READ THIS BEFORE TRUSTING A GREEN PASS:
//   • THE WINDOW IS `created`, SO THIS CATCHES BIRTH DRIFT, NOT LATE STATUS DRIFT. A subscription
//     created three days ago and cancelled yesterday is outside a 24h created-window, so its stale
//     row is NOT seen by an ordinary daily pass. `status: "all"` widens WHAT is listed, not WHEN.
//     Closing that needs a listing strategy this lane did not build (paging every live subscription
//     daily is a different cost and a different decision).
//   • IT PROVES NOTHING ABOUT DELIVERY. A converged row means the entitlement now exists; whether
//     the member was ever told is not this rail's question and it does not pretend otherwise.
//   • A SUBSCRIPTION STRIPE NEVER RETURNED IS NOT SEEN AT ALL. This rail cannot detect a membership
//     row whose subscription has vanished from Stripe; it reads forward from Stripe, not back.
// -- PAYOUT RAIL (M2-2, AUDIT-BACKOFFICE-OPS.md batch M2) -------------------------------------
//
// WHY THIS RAIL EXISTS. This file is 1,958 lines about whether money and the database agree, and
// before this rail it contained the words "transfer" and "payout" exactly zero times. Meanwhile the
// admin transfer route deliberately PARKS a payout in `processing` whenever Stripe's answer is
// unknown, writes an audit row telling an operator to reconcile it against the deterministic
// transfer key, and answers 502 saying `requiresManualReview`. There was no reconciler and no
// surface: the payout simply sat there, its reserved earnings unavailable to any other payout, with
// nobody told. "Reconcile with Stripe" was an instruction addressed to nobody.
//
// DETECT, DON'T REPAIR -- AND THIS RAIL TAKES NO EXCEPTION TO THAT (section 17, this file's own
// ruling). The three narrow hand-offs the other rails make are each to an EXISTING ratified writer
// that moves no money (a claim promotion, a delivery notice, a membership upsert). Finishing a
// parked payout is not that shape: flipping it to `completed` flips its earnings to `paid_out`, and
// flipping it to `failed` releases reservations Stripe may already have acted on. Both are money
// writes, and the parked route's own comment says why neither may be guessed -- "releasing them or
// marking failed here could pay the same earnings twice". So this rail makes the stuck payout
// VISIBLE, with the transfer id and amount an operator needs to finish it through the existing
// mark-paid path, and takes no decision of its own. Completing a confirmed transfer automatically
// is the natural next step and needs its own ratification; it is deliberately not taken here.
//
// STATED NEGATIVE SPACE (section 18d). It sees transfers CREATED inside the scan window, so a
// payout parked longer ago than the window is reported as `payout_processing_no_transfer` on the
// evidence available -- "Stripe has no transfer in the window", which the row's details say in
// those words rather than claiming the transfer does not exist. It reads `metadata.payoutId`, the
// only link the transfer carries, so a transfer sent outside this code path is invisible to it. It
// does not tally into `reconciliation_runs`: every other rail has a persisted column and this one
// would need a migration, which is not in this lane, so the count reaches the response and the log
// line only, exactly as the ready-made rail's did before migration 301.

async function scanPayoutRail(args: {
  transfers: Stripe.Transfer[];
  exceptions: ReconciliationException[];
  /** Restrict to these payout ids -- operational scoping, and what lets a suite assert exact
   *  per-pass counts without a neighbouring row changing them. */
  onlyPayoutIds?: string[];
  now?: Date;
}): Promise<{ scannedStuckPayouts: number }> {
  const { transfers, exceptions } = args;
  const scope = args.onlyPayoutIds ? new Set(args.onlyPayoutIds) : null;
  const now = args.now ?? new Date();
  const staleBefore = new Date(now.getTime() - STUCK_PAYOUT_HOURS * 60 * 60 * 1000);

  // Both payout tables in ONE read, labelled by ledger, so the rail cannot drift between them.
  // `processed_at` is when the claim flipped to processing; `requested_at` is the fallback for a row
  // that carries no processed stamp. A row with neither is included rather than skipped: a payout
  // that is processing with no timestamp at all is itself a thing to look at (section 13).
  const rowsRes = await db.execute(sql`
    SELECT 'expert' AS ledger, id, expert_id AS owner_id, amount, status, processed_at, requested_at,
           transaction_id AS transfer_ref
      FROM expert_payouts
     WHERE status = 'processing'
       AND (COALESCE(processed_at, requested_at) IS NULL OR COALESCE(processed_at, requested_at) < ${staleBefore})
    UNION ALL
    SELECT 'provider' AS ledger, id, provider_id AS owner_id, amount, status, processed_at, requested_at,
           payout_reference AS transfer_ref
      FROM provider_payouts
     WHERE status = 'processing'
       AND (COALESCE(processed_at, requested_at) IS NULL OR COALESCE(processed_at, requested_at) < ${staleBefore})`);

  const stuck = ((rowsRes.rows ?? []) as any[]).filter((r) => !scope || scope.has(String(r.id)));
  if (stuck.length === 0) return { scannedStuckPayouts: 0 };

  // `metadata.payoutId` is what the transfer path writes server-side; it is the only link.
  const transferByPayoutId = new Map<string, Stripe.Transfer>();
  for (const t of transfers) {
    const payoutId = (t.metadata as any)?.payoutId;
    if (typeof payoutId === "string" && payoutId) transferByPayoutId.set(payoutId, t);
  }

  for (const row of stuck) {
    const payoutId = String(row.id);
    const transfer = transferByPayoutId.get(payoutId);
    // The VERDICT is the one pure rule in shared/payout-reconciliation.ts (section 18 rule 1), so
    // the whole matrix is provable with no database and this function stays the reads.
    const verdict = classifyStuckPayout(
      {
        payoutId,
        ledger: String(row.ledger) === "expert" ? "expert" : "provider",
        ownerId: String(row.owner_id ?? ""),
        amountDollars: Number.parseFloat(String(row.amount ?? "0")),
        transferRefOnRow: row.transfer_ref ?? null,
        parkedSince: row.processed_at ?? row.requested_at ?? null,
      },
      transfer ? { id: transfer.id, amount: Number(transfer.amount ?? 0), currency: transfer.currency ?? null } : null,
    );
    exceptions.push({
      rail: "payout",
      kind: verdict.kind,
      severity: verdict.severity,
      dedupeKey: verdict.dedupeKey,
      expectedAmount: verdict.expectedAmount,
      actualAmount: verdict.actualAmount,
      currency: verdict.currency,
      details: verdict.details,
    });
  }

  return { scannedStuckPayouts: stuck.length };
}

async function scanMembershipRail(args: {
  subscriptions: Stripe.Subscription[];
  exceptions: ReconciliationException[];
  /** Restrict to these subscription ids — operational scoping, and what lets the behavioural suite
   *  assert exact per-pass counts without a neighbouring row changing them. */
  onlySubscriptionIds?: string[];
}): Promise<{ scannedSubscriptions: number; handOffs: string[] }> {
  const { subscriptions, exceptions } = args;
  const scope = args.onlySubscriptionIds ? new Set(args.onlySubscriptionIds) : null;
  const inScope = (id: string) => !scope || scope.has(id);

  const scanned = subscriptions.filter((s) => inScope(s.id));
  const handOffs: string[] = [];
  if (scanned.length === 0) return { scannedSubscriptions: 0, handOffs };

  // ONE read of the rows these subscriptions should have. `stripe_subscription_id IS NOT NULL` is
  // the §13 arm above: manual/beta grants are structurally out of scope.
  // `IN (…)` built with `sql.join`, the pattern the cart and ready-made rails already use. A bound
  // JS array with `= ANY($1)` reaches Postgres as a malformed array literal, which fails the whole
  // pass rather than this rail — caught by N1/N4 before this shipped.
  const ids = scanned.map((sub) => sub.id);
  const rowsRes = await db.execute(sql`
    SELECT stripe_subscription_id AS sub_id, status, plan_key, user_id
      FROM plan_memberships
     WHERE stripe_subscription_id IS NOT NULL
       AND stripe_subscription_id IN (${sql.join(ids.map((v) => sql`${v}`), sql`, `)})`);
  const byId = new Map<string, { status: string; planKey: string; userId: string }>();
  for (const r of (rowsRes.rows ?? []) as any[]) {
    byId.set(String(r.sub_id), {
      status: String(r.status),
      planKey: String(r.plan_key),
      userId: String(r.user_id),
    });
  }

  for (const sub of scanned) {
    const expected = mapStripeSubscriptionStatus(sub.status);
    const row = byId.get(sub.id);

    // Nothing to reconcile: Stripe's own view and the row already agree.
    if (row && row.status === expected) continue;

    // A subscription that never granted anything and still does not is not drift. Stripe reports
    // `incomplete`/`incomplete_expired` for an abandoned checkout, which maps to `lapsed`; with NO
    // row at all that is the CORRECT state — the member was never charged into an entitlement, and
    // inventing a `lapsed` row for every abandoned checkout would manufacture history (§13).
    if (!row && expected !== "active") continue;

    // §17's narrow exception: hand it to the ONE writer, which owns the table.
    const outcome = await upsertStripeMembership({
      subscriptionId: sub.id,
      status: sub.status,
      currentPeriodStart: (sub as any).current_period_start ?? null,
      currentPeriodEnd: (sub as any).current_period_end ?? null,
      metadataUserId: sub.metadata?.userId ?? null,
      metadataPlanKey: sub.metadata?.planKey ?? null,
      customerId: typeof sub.customer === "string" ? sub.customer : (sub.customer as any)?.id ?? null,
    });

    if (outcome.written) {
      handOffs.push(sub.id);
      continue; // converged by this pass — nothing left to accuse (the D-18 rule)
    }

    // The hand-off could NOT resolve the membership. THIS is the durable finding, and the reason is
    // the writer's own word.
    const kind = row ? "sub_status_drift" : "sub_active_no_membership";
    exceptions.push({
      rail: "membership",
      kind,
      severity: row ? "warning" : "critical",
      // The drift FACT's identity, so a month of unfixed drift is ONE append-only row, not thirty.
      dedupeKey: `membership:${kind}:${sub.id}`,
      details: {
        subscriptionId: sub.id,
        stripeStatus: sub.status,
        expectedStatus: expected,
        recordedStatus: row?.status ?? null,
        // The WRITER's named refusal — never a reason this job invented.
        handOffRefusal: outcome.reason,
        explanation: row
          ? "Stripe reports a different subscription status than the membership row holds, and the " +
            "one writer could not converge it. The recorded reason is the writer's own."
          : "Stripe holds an ACTIVE subscription with no membership row, and the one writer could " +
            "not resolve whose it is. The member may be billed and hold no entitlement.",
      },
    });
  }

  return { scannedSubscriptions: scanned.length, handOffs };
}

// ── CART RAIL ────────────────────────────────────────────────────────────────────────────────

async function scanCartRail(args: {
  paymentIntents: Stripe.PaymentIntent[];
  refunds: Stripe.Refund[];
  windowStart: Date;
  onlyBookingIds?: string[];
  exceptions: ReconciliationException[];
}): Promise<{ scannedBookings: number; promoted: number }> {
  const { paymentIntents, refunds, windowStart, onlyBookingIds, exceptions } = args;

  // Load every cart booking that either was created in the window OR is named by a PaymentIntent
  // in the window (a PI can succeed a day after the claim was written — the row is older than the
  // window but the money is inside it, and a window-only query would miss exactly that drift).
  const piIds = paymentIntents.map((pi) => pi.id);
  const metadataIds = new Set<string>();
  for (const pi of paymentIntents) {
    for (const id of splitBookingIds(pi.metadata?.bookingIds)) metadataIds.add(id);
  }
  const rows = await loadCartBookings({
    windowStart,
    paymentIntentIds: piIds,
    bookingIds: Array.from(metadataIds),
    onlyBookingIds,
  });

  const byId = new Map(rows.map((r) => [r.id, r]));
  const byPi = new Map<string, CartBookingRow[]>();
  for (const r of rows) {
    if (!r.stripePaymentIntentId) continue;
    const list = byPi.get(r.stripePaymentIntentId) ?? [];
    list.push(r);
    byPi.set(r.stripePaymentIntentId, list);
  }
  const scope = onlyBookingIds ? new Set(onlyBookingIds) : null;
  const inScope = (id: string) => !scope || scope.has(id);

  let promoted = 0;

  // ── A. Stripe-first: every succeeded PaymentIntent must have promoted bookings behind it ────
  for (const pi of paymentIntents) {
    if (pi.status !== PI_SUCCEEDED) continue;

    const stamped = byPi.get(pi.id) ?? [];
    const named = splitBookingIds(pi.metadata?.bookingIds)
      .map((id) => byId.get(id))
      .filter((r): r is CartBookingRow => Boolean(r));
    const linked = dedupeRows([...stamped, ...named]).filter((r) => inScope(r.id));

    // A1 — money with NO record at all. The most serious classification in this file.
    if (linked.length === 0) {
      // A legacy-rail PaymentIntent legitimately has no service_bookings row; do not indict it.
      if (legacyOwnsIntent(pi)) continue;
      // Nor does a READY-MADE one (ready-made-reconciliation-rail lane, punchlist V-3). Its row
      // lives in `ready_made_purchases` and its own rail judges it below; without this the third
      // rail would have been bought at the price of reporting every store purchase as cart drift —
      // the cross-rail version of the disjoint-id-space failure §17 exists to close.
      if (isReadyMadeIntent(pi)) continue;
      exceptions.push({
        rail: "cart",
        kind: "pi_succeeded_no_booking",
        severity: "critical",
        dedupeKey: `cart:pi_succeeded_no_booking:${pi.id}`,
        paymentIntentId: pi.id,
        chargeId: typeof pi.latest_charge === "string" ? pi.latest_charge : null,
        actualAmount: centsToDollars(pi.amount_received || pi.amount),
        currency: pi.currency ?? null,
        details: {
          metadataBookingIds: pi.metadata?.bookingIds ?? null,
          note:
            "A PaymentIntent SUCCEEDED and no service_bookings row can be resolved from it — " +
            "neither by stamped stripe_payment_intent_id nor by its own bookingIds metadata. " +
            "The traveler may have been charged with nothing booked.",
        },
      });
      continue;
    }

    // A2 — the ONE narrow repair. A succeeded PI whose claim is still provisional is recovery
    // layer 2's own logic arriving late, so it goes to the EXISTING shared promotion.
    const provisional = linked.filter((r) => PROVISIONAL_STATUSES.includes(r.status ?? ""));
    if (provisional.length > 0) {
      const outcome = await promotePaidCheckout({
        paymentIntentId: pi.id,
        actor: "reconciliation",
        metadataBookingIds: splitBookingIds(pi.metadata?.bookingIds),
        bookingIds: provisional.map((r) => r.id),
      }).catch((err) => {
        logger.error({ err, paymentIntentId: pi.id }, "[RECONCILIATION] shared promotion threw (detect-only fallback)");
        return null;
      });

      promoted += outcome?.promoted.length ?? 0;
      for (const r of provisional) {
        const wasPromoted = outcome?.promoted.includes(r.id) || outcome?.alreadyConfirmed.includes(r.id);
        if (wasPromoted) {
          // Refresh the local view so the amount check below reads the post-promotion status.
          r.status = "confirmed";
          r.stripePaymentIntentId = r.stripePaymentIntentId ?? pi.id;
          continue;
        }
        // The promotion did not take. Record it — the drift is real and a human owns it now.
        exceptions.push({
          rail: "cart",
          kind: "pi_succeeded_claim_provisional",
          severity: "critical",
          dedupeKey: `cart:pi_succeeded_claim_provisional:${pi.id}:${r.id}`,
          bookingId: r.id,
          paymentIntentId: pi.id,
          actualAmount: centsToDollars(pi.amount_received || pi.amount),
          currency: pi.currency ?? null,
          details: {
            bookingStatus: r.status,
            promotionExceptions: outcome?.exceptions ?? null,
            note:
              "A PaymentIntent SUCCEEDED but its booking is still an unpromoted claim, and the " +
              "shared promotion (actor=reconciliation) could not move it. Paid, not booked.",
          },
        });
      }
    }

    // A3 — a succeeded PI whose booking is VOIDED/terminal. Ruling 39: never resurrect.
    //
    // R162 (ledger `2026-09-27-failed-is-final`): a succeeded PI whose booking is `failed` is refunded by
    // the `payment_intent.succeeded` WEBHOOK only. §17 is NOT amended — the decision-maker refused that
    // (Sep 27, 2026): this job DETECTS a late success the webhook did not refund and repairs nothing.
    for (const r of linked) {
      if (!TERMINAL_STATUSES.includes(r.status ?? "")) continue;
      if (r.status === "failed") {
        // The webhook refunded it: nothing drifted. Otherwise it is money taken and not returned.
        if (r.lateSuccessRefunded) continue;
        exceptions.push({
          rail: "cart",
          kind: "late_success_not_refunded",
          severity: "critical",
          dedupeKey: `cart:late_success_not_refunded:${pi.id}:${r.id}`,
          bookingId: r.id,
          paymentIntentId: pi.id,
          actualAmount: centsToDollars(pi.amount_received || pi.amount),
          currency: pi.currency ?? null,
          details: {
            bookingStatus: r.status,
            alreadyFlaggedOnRow: r.hasReconciliationException,
            note:
              "A PaymentIntent SUCCEEDED after its booking was marked failed (R162: failed is final) and no " +
              "late-success refund is recorded. The refund lives on the payment_intent.succeeded webhook only; " +
              "this job detects and repairs nothing (§17). Re-deliver the event from the Stripe dashboard or " +
              "refund manually.",
          },
        });
        continue;
      }
      exceptions.push({
        rail: "cart",
        kind: r.status === "refunded" ? "refund_not_reversed" : "pi_succeeded_booking_voided",
        severity: r.status === "refunded" ? "warning" : "critical",
        dedupeKey: `cart:${r.status === "refunded" ? "refund_state" : "pi_succeeded_booking_voided"}:${pi.id}:${r.id}`,
        bookingId: r.id,
        paymentIntentId: pi.id,
        actualAmount: centsToDollars(pi.amount_received || pi.amount),
        currency: pi.currency ?? null,
        details: {
          bookingStatus: r.status,
          alreadyFlaggedOnRow: r.hasReconciliationException,
          note:
            r.status === "refunded"
              ? "A succeeded PaymentIntent whose booking is marked refunded — confirm the refund exists at Stripe."
              : "A PaymentIntent SUCCEEDED for a booking in a terminal, unpromotable state (ruling 39: " +
                "the void wins, the row is never resurrected). If the charge is real it needs a manual " +
                "refund or a manual re-book.",
        },
      });
    }

    // A4 — AMOUNT MISMATCH. Expected total is server-derived from the persisted rows (§14).
    const chargeable = linked.filter((r) => !TERMINAL_STATUSES.includes(r.status ?? ""));
    if (chargeable.length > 0) {
      const expected = chargeable.reduce((sum, r) => sum + expectedChargeForRow(r), 0);
      const actual = centsToDollars(pi.amount_received || pi.amount);
      const delta = Math.abs(expected - actual);
      if (delta > amountTolerance(chargeable.length)) {
        exceptions.push({
          rail: "cart",
          kind: "amount_mismatch",
          severity: "critical",
          dedupeKey: `cart:amount_mismatch:${pi.id}:${expected.toFixed(2)}:${actual.toFixed(2)}`,
          bookingId: chargeable[0].id,
          paymentIntentId: pi.id,
          expectedAmount: round2(expected),
          actualAmount: actual,
          currency: pi.currency ?? null,
          details: {
            bookingIds: chargeable.map((r) => r.id),
            delta: round2(expected - actual),
            note:
              "Stripe's captured amount and the server-derived total of this PaymentIntent's booking " +
              "rows disagree beyond the rounding tolerance.",
          },
        });
      }
    }
  }

  // ── B. DB-first: a paid-equivalent booking must have a succeeded PaymentIntent behind it ────
  const piById = new Map(paymentIntents.map((pi) => [pi.id, pi]));
  // B0 — NO PAYMENTINTENT AT ALL, OVER EVERY ROW (ledger `2026-09-28-no-payment-no-earnings`). This
  // rule used to see only rows inside the scan window, so a `confirmed` row with no payment born
  // before the window — the seven production legacy rows — was never reported. It needs no Stripe
  // read (the absence is on the row), so it scans the WHOLE table: its own query, not the window's.
  // Detect only, never repair (§17): no status is touched.
  const noPiRows = await loadPaidEquivalentRowsWithoutPi(onlyBookingIds);
  for (const r of noPiRows) {
    if (!inScope(r.id)) continue;
    // R-1 (ledger `2026-09-14-transport-confirm-stamps-pi`) — WHY THIS DETECTOR IS UNCHANGED, and
    // why it must not learn to repair a transport row. Platform-transport bookings confirmed before
    // that lane carry no PaymentIntent and surface here, correctly: the fact is real, only its cause
    // was a missing write rather than drift. §19b's posture applies unchanged — DETECTION, never
    // silent trust and never silent repair — and the ordering-1 recovery that rescues a cart row
    // cannot reach these: a hosted Checkout Session sets its metadata on the SESSION, so the
    // PaymentIntent behind a transport booking carries no `bookingIds` for `resolveAndStamp` to
    // match, and `promotePaidCheckout` keys on `payment_pending`, a state a transport row never
    // enters. There is therefore no server-verified path from a PaymentIntent back to one of these
    // rows, and inventing one from a date window and an amount would be exactly the guess this job
    // refuses everywhere else. They are a human's to reconcile. No backfill was run.
    exceptions.push({
      rail: "cart",
      kind: "booking_confirmed_no_pi",
      severity: "critical",
      dedupeKey: `cart:booking_confirmed_no_pi:${r.id}`,
      bookingId: r.id,
      expectedAmount: round2(expectedChargeForRow(r)),
      details: {
        bookingStatus: r.status,
        note:
          "A paid-equivalent booking carries NO PaymentIntent — the booking says the traveler paid " +
          "and there is no payment to point at (scripts/invariants.mjs " +
          "`paid-service-bookings-have-payment-intent`, now ops-visible on a schedule).",
      },
    });
  }
  for (const r of rows) {
    if (!inScope(r.id)) continue;
    if (!PAID_EQUIVALENT_STATUSES.includes(r.status ?? "")) continue;
    // A row with no PaymentIntent was reported by B0's whole-table pass above.
    if (!r.stripePaymentIntentId) continue;

    const pi = piById.get(r.stripePaymentIntentId);
    // A PI outside the scan window is NOT drift — it is simply older than what we listed. Only
    // indict a PI we actually saw and that is not succeeded. Guessing about unseen PIs is exactly
    // the "never void on an unknown" discipline the sweep established.
    if (pi && pi.status !== PI_SUCCEEDED) {
      exceptions.push({
        rail: "cart",
        kind: "booking_confirmed_pi_not_succeeded",
        severity: "critical",
        dedupeKey: `cart:booking_confirmed_pi_not_succeeded:${r.id}:${pi.id}:${pi.status}`,
        bookingId: r.id,
        paymentIntentId: pi.id,
        actualAmount: centsToDollars(pi.amount_received || pi.amount),
        currency: pi.currency ?? null,
        details: {
          bookingStatus: r.status,
          paymentIntentStatus: pi.status,
          note: "A booking is paid-equivalent but its PaymentIntent is not succeeded at Stripe.",
        },
      });
    }
  }

  // ── B2. PROVENANCE drift: a PaymentIntent id nothing can vouch for (PS15, ruling 46) ────────
  // Rulings 39/40/41 gate the ordering-1 capability on the PROVENANCE of the PaymentIntent id —
  // that the platform itself obtained it from Stripe as a verified actor — and hold, immovably,
  // that a CLIENT-supplied PaymentIntent id may never resolve or stamp anything. Ruling 41 proved
  // the PROMOTION side of that clause (N17c). PS15 was the BIRTH side: `POST /api/bookings` spread
  // a body-parsed `insertServiceBookingSchema` into `createServiceBooking`, so a crafted request
  // could create a booking already carrying its own PI. Ruling 46 closes that (schema `.omit()`,
  // storage strip, route allowlist) — but a fix stops NEW rows and says nothing about rows already
  // on disk, and the detector's job is exactly the rows already on disk (§17).
  //
  // THE PREDICATE follows ruling 41's invariant as STATED — the PROVENANCE of the id, i.e. that the
  // platform itself obtained it from Stripe — rather than any one implementation of it. So there are
  // TWO independent forms of server provenance, and EITHER clears the row:
  //
  //   (1) THE §15b PRE-FLIGHT MARKER. `markStripeAttempt` writes `bookingDetails.stripeAttemptAt`
  //       immediately BEFORE `paymentIntents.create` — the marker the sweep already relies on to
  //       know a row may have reached Stripe — and BOTH stamping paths (`stampAuthorization` and the
  //       ordering-1 `resolveAndStamp`) only ever act on rows the checkout already marked. Its
  //       presence means the spine wrote this PI.
  //   (2) STRIPE'S OWN CORROBORATION. The drift job reads the PaymentIntent from the Stripe API with
  //       the platform's OWN secret key — a `SERVER_VERIFIED_ACTORS` read (§17b/ruling 40). If that
  //       PaymentIntent's `metadata.bookingIds` NAMES this booking, then Stripe is vouching for the
  //       linkage and the provenance is established independently of any marker. Ruling 41 exists
  //       precisely so this does not have to be re-litigated per actor.
  //
  // Corroboration is not a loophole a forger can walk through: `metadata.bookingIds` is written by
  // `createPaymentIntent` server-side, so a real PaymentIntent lifted from somewhere else names the
  // bookings it actually paid for — never the row it was planted on — and a PaymentIntent that does
  // not exist at Stripe is never seen at all. Both fail (2), as they must.
  //
  // WHAT THIS CANNOT TELL YOU, stated rather than hidden: once a row fails both, the PS15
  // mass-assignment, a seed (`server/seeds/beta-reviews-bookings.ts` mints synthetic `pi_…` values),
  // and a row predating ruling 38 produce the IDENTICAL signature. That indistinguishability IS the
  // finding — it is why the kind is *unverified* and not *forged*, why it is a `warning`, and why
  // the job does nothing about it. DETECT, DON'T REPAIR (§17): no promotion, no void, no refund, no
  // silent trust. A human reads the row and decides.
  //
  // Also note what bounds the blast radius on a first production run: `loadCartBookings` only loads
  // rows created inside the scan window OR named by an in-window PaymentIntent, so a backlog of old
  // bookings is not dragged in and indicted wholesale.
  for (const r of rows) {
    if (!inScope(r.id)) continue;
    if (!r.stripePaymentIntentId) continue;
    if (r.hasStripeAttempt) continue; // (1) the spine wrote it
    const pi = piById.get(r.stripePaymentIntentId);
    if (pi && splitBookingIds(pi.metadata?.bookingIds).includes(r.id)) continue; // (2) Stripe vouches
    exceptions.push({
      rail: "cart",
      kind: "payment_provenance_unverified",
      severity: "warning",
      // Keyed on the (booking, PI) PAIR, not the run: append-only + ON CONFLICT DO NOTHING means a
      // row that stays unverifiable for a month is ONE exception stamped with the run that first
      // saw it, while `exceptions_detected` keeps reporting it (§17 rule 1).
      dedupeKey: `cart:payment_provenance_unverified:${r.id}:${r.stripePaymentIntentId}`,
      bookingId: r.id,
      paymentIntentId: r.stripePaymentIntentId,
      expectedAmount: round2(expectedChargeForRow(r)),
      currency: pi?.currency ?? null,
      details: {
        bookingStatus: r.status,
        // Whether Stripe knows this id at all is the single most useful triage fact, so record it —
        // but only for PIs inside the scan window. "Not in this window's listing" is NOT "absent
        // from Stripe", and guessing about unseen PIs is the discipline the sweep established.
        paymentIntentSeenInWindow: Boolean(pi),
        paymentIntentStatus: pi?.status ?? null,
        hasCheckoutIdempotencyKey: Boolean(r.idempotencyKey),
        note:
          "This booking carries a PaymentIntent id that neither form of server provenance supports: " +
          "no `bookingDetails.stripeAttemptAt` pre-flight marker (so the checkout spine did not " +
          "write it) AND no corroborating `metadata.bookingIds` from Stripe naming this booking. " +
          "Indistinguishable causes: the PS15 mass-assignment on POST /api/bookings (closed by " +
          "ruling 46), a seeded fixture, or a row predating ruling 38. Not repaired and not trusted " +
          "— a human decides (rulings 41/46, §17 DETECT-DON'T-REPAIR).",
      },
    });
  }

  // ── B3. PLAN drift: a trip-level obligation the plan does not know about (D-11) ─────────────
  // Ledger `2026-09-15-d11-no-item-booking-exception` (decision-maker ruling, option A). LD 39:
  // `itinerary_items` is the ONE store of a plan's contents, and `itinerary_items.booking_id`
  // (migration 159) is the item→booking link. A `service_bookings` row that NAMES a trip while no
  // item points at it is therefore a purchase the slip renders (LD 42 D9 — `resolveTripBookings`
  // emits every booking on the trip, correctly, so the traveler is never shown a plan that hides
  // what they bought) with NO place in the itinerary: it cannot be reordered, the refund reversal
  // edge cannot reach it, and it carries no `origin`.
  //
  // THE RULING MAKES THAT A MIGRATION EXCEPTION, NOT A PATTERN. Two rails legitimately produce
  // one — the transport-commerce hosted checkout and the expert-booking-request rail, neither of
  // which has an item reference to carry — and each now MARKS its row server-side
  // (`booking_details.noItemReason`, the ONE composer in `shared/no-item-booking.ts`). A third
  // rail, `POST /api/bookings`, had no item reference either and is not a named class, so it now
  // REFUSES a `tripId` outright rather than birthing a stray. Everything else that reaches this
  // predicate is either a row born before the marks existed or a rail nobody has ratified — and
  // those two are INDISTINGUISHABLE after the fact, which is exactly why this is a finding and not
  // a repair.
  //
  // DETECT, DON'T REPAIR, AND NO BACKFILL (§17/§19b): the job writes no `noItemReason`, links no
  // item, and touches no booking. Stamping a reason onto a historical row would manufacture the
  // very fact the mark exists to state, and linking an item would be the job inventing a plan
  // entry the traveler never made (§13).
  //
  // NOT A MONEY CLASSIFICATION — `warning`. Nothing here reads an amount for its decision; the
  // expected charge is recorded only so the human who follows up knows the size of what is
  // unaccounted for, through the SAME `expectedChargeForRow` every other cart kind uses
  // (§18 rule 1).
  for (const r of rows) {
    if (!inScope(r.id)) continue;
    if (!r.tripId) continue; // plain commerce — no plan to be inconsistent with
    if (r.hasLinkedItem) continue; // the plan knows about it
    if (NO_ITEM_EXEMPT_STATUSES.includes(r.status ?? "")) continue;
    // `readNoItemReason` refuses anything outside the ratified set, so a row carrying an
    // unrecognised string is still reported (§13 — an unknown value is not a class).
    if (readNoItemReason({ [NO_ITEM_REASON_KEY]: r.noItemReason })) continue;
    exceptions.push({
      rail: "cart",
      kind: "trip_booking_without_item",
      severity: "warning",
      // Keyed on the BOOKING alone: the fact is about one row's relationship to its plan and does
      // not change from pass to pass, so append-only + ON CONFLICT DO NOTHING makes a long-lived
      // stray ONE row while `exceptions_detected` keeps reporting it (§17 rule 1).
      dedupeKey: `cart:trip_booking_without_item:${r.id}`,
      bookingId: r.id,
      paymentIntentId: r.stripePaymentIntentId,
      expectedAmount: round2(expectedChargeForRow(r)),
      details: {
        bookingStatus: r.status,
        tripId: r.tripId,
        // Present-only-when-set would hide the distinction that matters: a row carrying a string
        // this job does not recognise is NOT the same fact as a row carrying nothing (§13).
        noItemReasonOnRow: r.noItemReason,
        ratifiedClasses: [...NO_ITEM_BOOKING_CLASSES],
        note:
          "This booking names a trip and NO itinerary_items row points at it (LD 39's item→booking " +
          "link), and it carries no ratified `booking_details.noItemReason` — so the plan holds an " +
          "obligation it does not know about. Indistinguishable causes: a row born before the " +
          "marks existed, or a birth rail outside the named classes. Not repaired, not backfilled " +
          "and not trusted — a human decides (ledger 2026-09-15-d11-no-item-booking-exception, " +
          "\u00a717 DETECT-DON'T-REPAIR).",
      },
    });
  }

  // ── C. REFUND drift: Stripe reversed money the DB never recorded (rulings 12/18) ────────────
  if (refunds.length > 0) {
    const refundIds = refunds.map((rf) => rf.id);
    const known = await loadKnownRefundIds(refundIds);
    for (const rf of refunds) {
      if (known.has(rf.id)) continue;
      const piId = typeof rf.payment_intent === "string" ? rf.payment_intent : null;
      const linked = (piId ? byPi.get(piId) : undefined) ?? [];
      // Only the CART rail is ours to judge here: a refund against a legacy-rail or non-booking
      // PaymentIntent has no service_bookings row and is not this classification's business.
      if (linked.length === 0) continue;
      const unreversed = linked.filter((r) => r.status !== "refunded" && inScope(r.id));
      if (unreversed.length === 0) continue;
      exceptions.push({
        rail: "cart",
        kind: "refund_not_reversed",
        severity: "critical",
        dedupeKey: `cart:refund_not_reversed:${rf.id}`,
        bookingId: unreversed[0].id,
        paymentIntentId: piId,
        chargeId: typeof rf.charge === "string" ? rf.charge : null,
        actualAmount: centsToDollars(rf.amount),
        currency: rf.currency ?? null,
        details: {
          stripeRefundId: rf.id,
          bookingIds: unreversed.map((r) => r.id),
          bookingStatuses: unreversed.map((r) => r.status),
          note:
            "Stripe holds a refund with no matching `refunds` row and a booking that is not marked " +
            "refunded — money went back to the traveler and the ledger does not know.",
        },
      });
    }
  }

  return { scannedBookings: rows.length, promoted };
}

// ── LEGACY RAIL (unchanged in behaviour — the two original checks) ────────────────────────────

async function scanLegacyRail(args: {
  charges: Stripe.Charge[];
  windowStart: Date;
  exceptions: ReconciliationException[];
}): Promise<{ scannedBookings: number }> {
  const { charges, windowStart, exceptions } = args;

  const dbBookings = await db.select().from(bookings).where(gte(bookings.createdAt, windowStart));
  const dbBookingIds = new Set(dbBookings.map((b) => b.id.toString()));

  // Charges whose metadata names a LEGACY booking id that does not exist. Kept exactly as the
  // original check, with one correction: a charge with NO `bookingId` metadata at all is a CART
  // charge (cart PaymentIntents carry `bookingIds`, plural), so indicting it here would report
  // every cart purchase as legacy drift. The cart rail judges those above.
  for (const charge of charges) {
    if (charge.status !== "succeeded") continue;
    const bookingId = charge.metadata?.bookingId;
    if (!bookingId) continue;
    if (dbBookingIds.has(bookingId)) continue;
    exceptions.push({
      rail: "legacy",
      kind: "stripe_charge_no_booking",
      severity: "critical",
      dedupeKey: `legacy:stripe_charge_no_booking:${charge.id}`,
      chargeId: charge.id,
      bookingId,
      paymentIntentId: typeof charge.payment_intent === "string" ? charge.payment_intent : null,
      actualAmount: centsToDollars(charge.amount),
      currency: charge.currency ?? null,
      details: {
        metadata: charge.metadata as Record<string, string>,
        note: "A succeeded Stripe charge names a legacy booking id that has no row.",
      },
    });
  }

  const chargesByPi = new Map<string, Stripe.Charge>();
  for (const charge of charges) {
    if (typeof charge.payment_intent === "string") chargesByPi.set(charge.payment_intent, charge);
  }

  for (const booking of dbBookings) {
    if (booking.status !== "confirmed") continue;
    if (!booking.stripePaymentIntentId) continue;
    const matching = chargesByPi.get(booking.stripePaymentIntentId);
    if (matching && matching.status === "succeeded") continue;
    exceptions.push({
      rail: "legacy",
      kind: "booking_no_stripe_charge",
      severity: "critical",
      dedupeKey: `legacy:booking_no_stripe_charge:${booking.id}:${booking.stripePaymentIntentId}`,
      bookingId: String(booking.id),
      paymentIntentId: booking.stripePaymentIntentId,
      details: {
        chargeStatus: matching?.status ?? null,
        note: "A confirmed legacy booking has no succeeded Stripe charge for its PaymentIntent.",
      },
    });
  }

  return { scannedBookings: dbBookings.length };
}


// ── READY-MADE RAIL (`ready_made_purchases` — the store lane; punchlist V-3) ──────────────────
//
// DETECT, DON'T REPAIR — WITH ONE NARROW EXCEPTION, AND IT IS NOT A MONEY ONE (§17).
//
// This block used to read "with no exception at all", and for money that is still exactly true:
// THIS SCANNER PROMOTES NOTHING, FULFILS NOTHING, REFUNDS NOTHING AND REVOKES NOTHING. Nothing
// but the buyer's own `/purchase/confirm` call and the `payment_intent.succeeded` webhook creates
// or fulfils a purchase, and this job is neither.
//
// What it now does have is §17's ONE sanctioned move, the same one `promotePaidCheckout` has on
// the cart rail: HANDING A ROW TO AN EXISTING SHARED WRITER so that writer's own logic arrives
// late. R6 below hands a DELIVERED purchase with no announcement marker back to
// `notifyBuyerOfReadyMadeDelivery` (D-18, ledger `2026-09-15-d18-announced-marker`). It composes
// no message, enqueues no email, and NEVER WRITES `ready_made_purchases.notified_at` — the sender
// owns that column (§18 rule 1), and a detector that stamped "announced" without sending anything
// would silence the finding it exists to raise.
//
// THE EXPECTED AMOUNT IS THE ROW'S OWN `price_paid_cents` (§17 rule 3). It is deliberately NOT the
// listing's current `price_cents`: the price is LOCKED at PaymentIntent creation (§14 — the
// purchase route derives the charge from the listing at that moment), so an author editing their
// price afterwards is an ordinary event and comparing against it would report every price edit as
// drift. No rate, no fee, no literal anywhere in this rail (§8).

/** Statuses in which the buyer still holds the product and the money has not been reversed. */
const READY_MADE_LIVE_STATUSES = ["paid", "cloned"];

interface ReadyMadePurchaseRow {
  id: string;
  buyerId: string | null;
  readyMadeTripId: string | null;
  status: string | null;
  /** NOT NULL + UNIQUE in the schema — the anchor that makes this rail's linkage exact. */
  stripePaymentIntentId: string;
  pricePaidCents: number;
  currency: string | null;
  cloneTripId: string | null;
  purchasedAt: Date | null;
  /** Migration 297 / D-18. NULL = NO RECORD OF AN ANNOUNCEMENT — never "the buyer was not told"
   *  (§13). The hand-off below is what turns the one into the other. */
  notifiedAt: Date | null;
  /** JOINED from `ready_made_trips`, because the shared notifier needs the listing's own words and
   *  this job may not compose a message of its own. NULL when the listing row is gone. */
  listingTitle: string | null;
  listingMarket: string | null;
}

function mapReadyMadeRow(r: any): ReadyMadePurchaseRow {
  return {
    id: String(r.id),
    buyerId: r.buyer_id ?? null,
    readyMadeTripId: r.ready_made_trip_id ?? null,
    status: r.status ?? null,
    stripePaymentIntentId: String(r.stripe_payment_intent_id ?? ""),
    pricePaidCents: Number(r.price_paid_cents ?? 0),
    currency: r.currency == null ? null : String(r.currency),
    cloneTripId: r.clone_trip_id ?? null,
    purchasedAt: r.purchased_at ? new Date(String(r.purchased_at)) : null,
    notifiedAt: r.notified_at ? new Date(String(r.notified_at)) : null,
    listingTitle: r.listing_title == null ? null : String(r.listing_title),
    listingMarket: r.listing_market == null ? null : String(r.listing_market),
  };
}

/** A ready-made PaymentIntent self-identifies through metadata `POST /api/ready-made/:id/purchase`
 *  wrote SERVER-SIDE — the same "linkage that already exists" the cart rail keys on (§17 rule 4).
 *  The cart rail's `bookingIds` and the legacy rail's singular `bookingId` are absent from it, so
 *  the three rails cannot indict each other's PaymentIntents. */
function isReadyMadeIntent(pi: Stripe.PaymentIntent): boolean {
  return pi.metadata?.type === "ready_made_purchase";
}

async function scanReadyMadeRail(args: {
  paymentIntents: Stripe.PaymentIntent[];
  refunds: Stripe.Refund[];
  windowStart: Date;
  onlyPurchaseIds?: string[];
  exceptions: ReconciliationException[];
}): Promise<{ scannedPurchases: number; announceHandOffs: string[] }> {
  const { paymentIntents, refunds, windowStart, onlyPurchaseIds, exceptions } = args;

  /** D-18: purchases this pass handed BACK to the shared notifier and which now carry an
   *  announcement. Reported so a healed row is visible in the run rather than silently absent —
   *  the §17 rule that a clean pass and a pass that did work must not render identically. */
  const announceHandOffs: string[] = [];

  const readyMadeIntents = paymentIntents.filter(isReadyMadeIntent);
  // A refund can name a PaymentIntent whose purchase row predates the window — load by BOTH, the
  // same reason the cart rail loads by PI id as well as by creation time.
  const refundIntentIds = refunds
    .map((rf) => (typeof rf.payment_intent === "string" ? rf.payment_intent : null))
    .filter((v): v is string => Boolean(v));

  const rows = await loadReadyMadePurchases({
    windowStart,
    paymentIntentIds: [...readyMadeIntents.map((pi) => pi.id), ...refundIntentIds],
    onlyPurchaseIds,
  });

  const byPi = new Map(rows.map((r) => [r.stripePaymentIntentId, r]));
  const piById = new Map(paymentIntents.map((pi) => [pi.id, pi]));
  const scope = onlyPurchaseIds ? new Set(onlyPurchaseIds) : null;
  const inScope = (id: string) => !scope || scope.has(id);

  // ── R1. Stripe-first: a succeeded ready-made PaymentIntent must have a purchase behind it ────
  for (const pi of readyMadeIntents) {
    if (pi.status !== PI_SUCCEEDED) continue;
    const row = byPi.get(pi.id);

    if (!row) {
      // Money taken and NOTHING recorded — no purchase, no clone, no author earning. The live
      // shape of this is a buyer whose browser never got to call `/purchase/confirm`.
      exceptions.push({
        rail: "ready_made",
        kind: "rm_pi_succeeded_no_purchase",
        severity: "critical",
        dedupeKey: `ready_made:rm_pi_succeeded_no_purchase:${pi.id}`,
        paymentIntentId: pi.id,
        chargeId: typeof pi.latest_charge === "string" ? pi.latest_charge : null,
        actualAmount: centsToDollars(pi.amount_received || pi.amount),
        currency: pi.currency ?? null,
        details: {
          // Recorded because they are the only handles a human has on an unrecorded purchase —
          // both are written server-side by the purchase route, never by a client.
          metadataListingId: pi.metadata?.listingId ?? null,
          metadataBuyerId: pi.metadata?.buyerId ?? null,
          note:
            "A ready-made PaymentIntent SUCCEEDED and no ready_made_purchases row carries its id. " +
            "The buyer may have been charged with no purchase, no cloned trip and no author " +
            "earning. Two writers should have produced that row: POST /api/ready-made/:id/purchase/" +
            "confirm (the buyer's own browser) and, since ledger 2026-09-12-readymade-recovery-path, " +
            "the payment_intent.succeeded webhook, which drives the SAME fulfilment. So this " +
            "finding now means one of: the delivery never arrived or failed, or the PaymentIntent " +
            "is UNRESOLVABLE (a deleted listing, a buyer whose account is gone) — which the webhook " +
            "deliberately refuses to invent into a purchase (§13). " +
            "NOT REPAIRED BY THIS JOB (§17): a human decides refund vs. manual fulfilment.",
        },
      });
      continue;
    }
    if (!inScope(row.id)) continue;

    // R2. AMOUNT — server-derived from the purchase row's own column (§17 rule 3), never from
    // Stripe and never from a rate. Both sides are integer cents, so there is nothing to round
    // and no tolerance to justify: any difference is a real disagreement.
    const actualCents = Math.round(Number(pi.amount_received || pi.amount));
    if (row.pricePaidCents !== actualCents) {
      exceptions.push({
        rail: "ready_made",
        kind: "rm_amount_mismatch",
        severity: "critical",
        dedupeKey: `ready_made:rm_amount_mismatch:${pi.id}:${row.pricePaidCents}:${actualCents}`,
        bookingId: row.id,
        paymentIntentId: pi.id,
        expectedAmount: centsToDollars(row.pricePaidCents),
        actualAmount: centsToDollars(actualCents),
        currency: pi.currency ?? null,
        details: {
          purchaseStatus: row.status,
          deltaCents: row.pricePaidCents - actualCents,
          // Currency is reported as a FACT, never folded into the amount test: "the sums differ"
          // and "the denominations differ" are different findings and the kind names the first.
          rowCurrency: row.currency,
          paymentIntentCurrency: pi.currency ?? null,
          note:
            "ready_made_purchases.price_paid_cents and the amount Stripe captured disagree. The " +
            "expected figure is the purchase row's own column (§14/§17 rule 3), NOT the listing's " +
            "current price — a listing's price may legitimately change after a sale, since the " +
            "price is locked at PaymentIntent creation.",
        },
      });
    }
  }

  // ── R3/R4. DB-first: a live purchase must be DELIVERED and must stand on a succeeded PI ──────
  const now = Date.now();
  for (const row of rows) {
    if (!inScope(row.id)) continue;
    if (!READY_MADE_LIVE_STATUSES.includes(row.status ?? "")) continue;

    // R3 — PAID, NEVER DELIVERED (V-3's named case). `cloned` is deliberately NOT tested for a
    // missing clone id: `clone_trip_id` is ON DELETE SET NULL and a buyer deleting their own trip
    // is an ordinary act, so a `cloned` row with a NULL id is a deleted product, not a failed
    // delivery — indicting it would report the buyer's own housekeeping as drift (§13).
    if (row.status === "paid" && !row.cloneTripId) {
      const ageMs = row.purchasedAt ? now - row.purchasedAt.getTime() : null;
      // A row with no `purchased_at` cannot be aged, and the column is NOT NULL DEFAULT now() —
      // so this is unreachable rather than tolerated. If it ever happens, the honest answer is to
      // say nothing rather than guess the row is old enough to indict (§13).
      if (ageMs !== null && ageMs > READY_MADE_FULFILMENT_GRACE_MS) {
        exceptions.push({
          rail: "ready_made",
          kind: "rm_purchase_paid_not_cloned",
          severity: "critical",
          dedupeKey: `ready_made:rm_purchase_paid_not_cloned:${row.id}`,
          bookingId: row.id,
          paymentIntentId: row.stripePaymentIntentId,
          expectedAmount: centsToDollars(row.pricePaidCents),
          currency: row.currency,
          details: {
            purchaseStatus: row.status,
            readyMadeTripId: row.readyMadeTripId,
            // The buyer is the one person a human MUST reach on an undelivered purchase. This is
            // an admin-only surface under the §2 blanket guard, not a public payload — LD 40's
            // rule is about what a PUBLIC response carries, and none of this is one.
            buyerId: row.buyerId,
            purchasedAt: row.purchasedAt?.toISOString() ?? null,
            graceMinutes: Math.round(READY_MADE_FULFILMENT_GRACE_MS / 60000),
            note:
              "A ready-made purchase is still `paid` with no clone trip well past the fulfilment " +
              "grace: fulfillReadyMadePurchase's atomic paid→cloned claim never took, so the buyer " +
              "paid and has no trip and the author has no earning. NOT REPAIRED (§17) — the " +
              "fulfilment is idempotent and could be re-driven, but this job is a detector and " +
              "the ready-made rail has no ratified recovery layer for it to stand in for.",
          },
        });
      }
    }

    // R4 — the purchase is live but Stripe does not say the money moved. Only judged for a PI this
    // pass actually SAW: "not in this window's listing" is not "not succeeded at Stripe", and
    // guessing about unseen PaymentIntents is the discipline the sweep established.
    const pi = piById.get(row.stripePaymentIntentId);
    if (pi && pi.status !== PI_SUCCEEDED) {
      exceptions.push({
        rail: "ready_made",
        kind: "rm_purchase_pi_not_succeeded",
        severity: "critical",
        dedupeKey: `ready_made:rm_purchase_pi_not_succeeded:${row.id}:${pi.id}:${pi.status}`,
        bookingId: row.id,
        paymentIntentId: pi.id,
        expectedAmount: centsToDollars(row.pricePaidCents),
        actualAmount: centsToDollars(pi.amount_received || pi.amount),
        currency: pi.currency ?? null,
        details: {
          purchaseStatus: row.status,
          paymentIntentStatus: pi.status,
          note:
            "A live ready-made purchase stands on a PaymentIntent that is not succeeded at Stripe. " +
            "The row is written only after /purchase/confirm retrieves a `succeeded` intent, so a " +
            "PaymentIntent that is no longer succeeded is a fact a human has to look at.",
        },
      });
    }
  }

  // ── R6. DELIVERED, BUT WAS THE BUYER TOLD? (D-18; ledger `2026-09-15-d18-announced-marker`) ──
  //
  // THE ONE PLACE THIS RAIL REPAIRS, AND IT REPAIRS NOTHING ITSELF. §17 is "detect, don't repair"
  // with ONE narrow exception: handing a row to an EXISTING shared writer so that writer's own
  // logic arrives late. `promotePaidCheckout` is that exception on the cart rail; this is the same
  // shape here. The job calls `notifyBuyerOfReadyMadeDelivery` — the ONE shared sender (§18 rule 1)
  // — and writes NOTHING of its own: it never composes a message, never enqueues an email, and
  // above all NEVER WRITES `notified_at`. A detector that stamped "announced" without sending
  // anything would silence the very finding it exists to raise.
  //
  // THE PREDICATE. `status = 'cloned'` (delivered — the clone trip and items are committed before
  // the `paid → cloned` claim, so `cloned` IS delivery on this rail), a NULL marker, and an age
  // past `READY_MADE_ANNOUNCE_GRACE_MS`. The grace is CONFIG, not a literal
  // (`server/config/ready-made-announce.config.ts`, the `envDays` posture); §8 is untouched —
  // nothing here is a rate and nothing multiplies money.
  //
  // WHY `paid` IS NOT IN THE PREDICATE. A `paid` row was never delivered, so there is nothing to
  // announce; R3 above is its classification, and announcing an undelivered purchase would tell
  // the buyer their plan is in their account when it is not (§13). The two never overlap.
  //
  // §13 — AN UNAGEABLE ROW IS NOT INDICTED AND IS NOT TOUCHED. `purchased_at` is NOT NULL DEFAULT
  // now(), so a null age is unreachable rather than tolerated; if it ever happens the honest answer
  // is to say nothing, exactly as R3 already decides one classification up.
  //
  // §13 — A `cloned` ROW WITH NO CLONE TRIP IS THE BUYER'S OWN HOUSEKEEPING, NOT A FAILED
  // ANNOUNCEMENT, AND IS SKIPPED ENTIRELY. `clone_trip_id` is ON DELETE SET NULL and a buyer
  // deleting their own trip is an ordinary act — R3 above refuses to indict exactly that shape, and
  // this rail must refuse it for the same reason. There is also nothing left to announce: the
  // notice links to the plan, so "your plan is in your account" would name a trip that is gone.
  //
  // THE ORDINARY CASE RECORDS NOTHING. When the hand-off succeeds the announcement now exists and
  // the marker is stamped, so there is no drift left to report — an exception row would be a
  // durable, append-only accusation about a fact the same pass just fixed. Only a hand-off that
  // could NOT produce an announcement is recorded, and the kind says so.
  for (const row of rows) {
    if (!inScope(row.id)) continue;
    if (row.status !== "cloned") continue;
    if (row.notifiedAt) continue;
    const ageMs = row.purchasedAt ? now - row.purchasedAt.getTime() : null;
    if (ageMs === null || ageMs <= READY_MADE_ANNOUNCE_GRACE_MS) continue;

    // The buyer's own deletion — see the header above. Nothing is reported and nothing is sent.
    if (!row.cloneTripId) continue;

    // What remains that could still block a hand-off: the shared sender's notice REQUIRES a buyer
    // and the listing's own title, and this job may not invent either (§13). Both columns are NOT
    // NULL and the listing is an FK, so this arm is expected to be unreachable — it is written
    // rather than assumed, because the alternative to naming it is passing a fabricated notice
    // down to the one writer that speaks to the traveler.
    const canHandOff = Boolean(row.buyerId && row.listingTitle);
    let handOff: { notified: boolean; emailed: boolean; announced: boolean; stamped: boolean } | null = null;
    let handOffError: string | null = null;
    if (canHandOff) {
      try {
        handOff = await notifyBuyerOfReadyMadeDelivery({
          purchaseId: row.id,
          buyerId: row.buyerId!,
          cloneTripId: row.cloneTripId!,
          listingTitle: row.listingTitle!,
          market: row.listingMarket,
          // §14: the purchase row's OWN recorded numbers — never the listing's price today, never
          // recomputed, and never taken from Stripe.
          pricePaidCents: row.pricePaidCents,
          currency: row.currency || "USD",
        });
      } catch (err) {
        // The sender is documented never to throw; the belt is here because a detector that dies
        // on one row stops examining the rest of the window.
        handOffError = err instanceof Error ? err.message : String(err);
        logger.error({ err, purchaseId: row.id }, "[RECONCILIATION] ready-made announce hand-off threw");
      }
    }

    if (handOff?.announced) {
      // HEALED ON THIS PASS, and deliberately NOT counted as `promoted`: that field means "claims
      // recovered via the shared PROMOTION" and is persisted on the run row as such; an
      // announcement is not a promotion and borrowing the counter would make a money-recovery
      // number read high for a notification (§13). It is reported on this pass's response and in
      // the log line below, where a healed pass stops looking identical to a silent one.
      logger.warn(
        { purchaseId: row.id, stamped: handOff.stamped, emailed: handOff.emailed },
        "[RECONCILIATION] delivered ready-made purchase had no announce marker — handed to the shared notifier",
      );
      announceHandOffs.push(row.id);
      continue;
    }

    exceptions.push({
      rail: "ready_made",
      kind: "rm_delivery_not_announced",
      // The money is right and the product was delivered; what is wrong is that the buyer does not
      // know. That is a warning, on the `payment_provenance_unverified` precedent.
      severity: "warning",
      dedupeKey: `ready_made:rm_delivery_not_announced:${row.id}`,
      bookingId: row.id,
      paymentIntentId: row.stripePaymentIntentId,
      expectedAmount: centsToDollars(row.pricePaidCents),
      currency: row.currency,
      details: {
        purchaseStatus: row.status,
        readyMadeTripId: row.readyMadeTripId,
        // Admin-only surface under §2's blanket guard — LD 40's rule governs PUBLIC payloads, and
        // the buyer is the one person a human must reach about a delivery they never heard of.
        buyerId: row.buyerId,
        cloneTripId: row.cloneTripId,
        purchasedAt: row.purchasedAt?.toISOString() ?? null,
        graceMinutes: READY_MADE_ANNOUNCE_GRACE_MINUTES,
        handOffAttempted: canHandOff,
        // §13: the reasons a hand-off is impossible are DIFFERENT facts and are named, never
        // collapsed into "could not notify".
        ...(canHandOff
          ? {}
          : { missingBuyerId: !row.buyerId, missingListingRow: !row.listingTitle }),
        ...(handOffError ? { handOffError } : {}),
        note:
          "A ready-made purchase is `cloned` — delivered, with the clone trip committed and the " +
          "author credited — and ready_made_purchases.notified_at is still NULL past the announce " +
          "grace, so nothing on disk says the buyer was ever told. This job HANDED the row to the " +
          "one shared sender (notifyBuyerOfReadyMadeDelivery, §17's narrow recovery exception) and " +
          "the announcement still does not exist afterwards, which is why this row is here at all: " +
          "the ordinary case self-heals on the pass that finds it and records nothing. The job " +
          "never writes notified_at itself.",
      },
    });
  }

  // ── R5. REFUND drift: Stripe reversed money the purchase row still treats as live ────────────
  for (const rf of refunds) {
    const piId = typeof rf.payment_intent === "string" ? rf.payment_intent : null;
    if (!piId) continue;
    const row = byPi.get(piId);
    // Not ours to judge: a refund against a cart-rail, legacy or non-purchase PaymentIntent has no
    // ready_made_purchases row and belongs to another rail's classification (or to none).
    if (!row || !inScope(row.id)) continue;
    if (!READY_MADE_LIVE_STATUSES.includes(row.status ?? "")) continue;

    exceptions.push({
      rail: "ready_made",
      kind: "rm_refund_not_reversed",
      severity: "critical",
      dedupeKey: `ready_made:rm_refund_not_reversed:${rf.id}`,
      bookingId: row.id,
      paymentIntentId: piId,
      chargeId: typeof rf.charge === "string" ? rf.charge : null,
      expectedAmount: centsToDollars(row.pricePaidCents),
      actualAmount: centsToDollars(rf.amount),
      currency: rf.currency ?? null,
      details: {
        stripeRefundId: rf.id,
        purchaseStatus: row.status,
        cloneTripId: row.cloneTripId,
        note:
          "Stripe holds a refund against this ready-made PaymentIntent and the purchase is still " +
          "live (paid/cloned) — the buyer has the money back AND the trip, and the author's " +
          "escrowed earning was never reversed. The platform's own admin refund flips the status " +
          "BEFORE it calls Stripe, so this shape is typically a refund issued straight from the " +
          "Stripe dashboard. DETECT-ONLY: nothing here reverses the earning or revokes the clone.",
      },
    });
  }

  return { scannedPurchases: rows.length, announceHandOffs };
}

// ── DB access ────────────────────────────────────────────────────────────────────────────────

async function loadCartBookings(args: {
  windowStart: Date;
  paymentIntentIds: string[];
  bookingIds: string[];
  onlyBookingIds?: string[];
}): Promise<CartBookingRow[]> {
  const { windowStart, paymentIntentIds, bookingIds, onlyBookingIds } = args;
  if (onlyBookingIds && onlyBookingIds.length === 0) return [];

  const clauses = [sql`created_at >= ${windowStart.toISOString()}`];
  if (paymentIntentIds.length > 0) {
    clauses.push(sql`stripe_payment_intent_id IN (${sql.join(paymentIntentIds.map((v) => sql`${v}`), sql`, `)})`);
  }
  if (bookingIds.length > 0) {
    clauses.push(sql`id IN (${sql.join(bookingIds.map((v) => sql`${v}`), sql`, `)})`);
  }

  const rows = await db.execute(sql`
    SELECT ${CART_COLUMNS}
    FROM service_bookings
    WHERE (${sql.join(clauses, sql` OR `)})
      ${
        onlyBookingIds
          ? sql`AND id IN (${sql.join(onlyBookingIds.map((v) => sql`${v}`), sql`, `)})`
          : sql``
      }
    ORDER BY created_at ASC
    LIMIT ${CART_SCAN_LIMIT}
  `);
  if (rows.rows.length === CART_SCAN_LIMIT) {
    // A detector that silently stops looking is worse than no detector. Say so loudly rather
    // than reporting a clean tail that was never examined; pagination is a named follow-up.
    logger.error(
      { limit: CART_SCAN_LIMIT },
      "[RECONCILIATION] cart-rail scan hit its row cap — the WINDOW WAS NOT FULLY EXAMINED. " +
        "Raise CART_SCAN_LIMIT or paginate; do not read this pass as clean.",
    );
  }
  return (rows.rows as any[]).map(mapCartRow);
}

/**
 * Every paid-equivalent cart booking with NO PaymentIntent, over the WHOLE table — no scan window
 * (ledger `2026-09-28-no-payment-no-earnings`). The rule it feeds reads nothing from Stripe, so
 * bounding it by the window only hid old rows. Capped and logged like the windowed loader.
 */
async function loadPaidEquivalentRowsWithoutPi(onlyBookingIds?: string[]): Promise<CartBookingRow[]> {
  if (onlyBookingIds && onlyBookingIds.length === 0) return [];
  const statuses = sql.join(PAID_EQUIVALENT_STATUSES.map((v) => sql`${v}`), sql`, `);
  const rows = await db.execute(sql`
    SELECT ${CART_COLUMNS}
    FROM service_bookings
    WHERE stripe_payment_intent_id IS NULL
      AND status IN (${statuses})
      ${
        onlyBookingIds
          ? sql`AND id IN (${sql.join(onlyBookingIds.map((v) => sql`${v}`), sql`, `)})`
          : sql``
      }
    ORDER BY created_at ASC
    LIMIT ${CART_SCAN_LIMIT}
  `);
  if (rows.rows.length === CART_SCAN_LIMIT) {
    logger.error(
      { limit: CART_SCAN_LIMIT },
      "[RECONCILIATION] no-PaymentIntent scan hit its row cap — NOT FULLY EXAMINED; do not read this pass as clean.",
    );
  }
  return (rows.rows as any[]).map(mapCartRow);
}

/**
 * Ready-made purchases created inside the window, OR carrying a PaymentIntent id the window's
 * Stripe listing named (a PaymentIntent can be refunded a week after the purchase — the row is
 * older than the window and the money event is inside it, and a window-only query would miss
 * exactly that drift). Same two-sided predicate as `loadCartBookings`, one table over.
 */
async function loadReadyMadePurchases(args: {
  windowStart: Date;
  paymentIntentIds: string[];
  onlyPurchaseIds?: string[];
}): Promise<ReadyMadePurchaseRow[]> {
  const { windowStart, paymentIntentIds, onlyPurchaseIds } = args;
  if (onlyPurchaseIds && onlyPurchaseIds.length === 0) return [];

  // Qualified to `p.` since the LEFT JOIN on `ready_made_trips` below — neither column exists on
  // that table today, but an unqualified predicate over a join is one added column from ambiguous.
  const clauses = [sql`p.purchased_at >= ${windowStart.toISOString()}`];
  if (paymentIntentIds.length > 0) {
    const unique = Array.from(new Set(paymentIntentIds));
    clauses.push(
      sql`p.stripe_payment_intent_id IN (${sql.join(unique.map((v) => sql`${v}`), sql`, `)})`,
    );
  }

  const rows = await db.execute(sql`
    SELECT p.id, p.buyer_id, p.ready_made_trip_id, p.status, p.stripe_payment_intent_id,
           p.price_paid_cents, p.currency, p.clone_trip_id, p.purchased_at,
           -- Migration 297 / D-18. Read here, and written NOWHERE in this file (§17).
           p.notified_at,
           -- The listing's OWN words, for the hand-off below. A LEFT JOIN because a purchase
           -- outliving its listing is a real state and must not vanish from every other
           -- classification on this rail just because one of them wanted a title (§13).
           t.title AS listing_title, t.market AS listing_market
    FROM ready_made_purchases p
    LEFT JOIN ready_made_trips t ON t.id = p.ready_made_trip_id
    WHERE (${sql.join(clauses, sql` OR `)})
      ${
        onlyPurchaseIds
          // Qualified: since the LEFT JOIN above, a bare `id` is ambiguous across both tables.
          ? sql`AND p.id IN (${sql.join(onlyPurchaseIds.map((v) => sql`${v}`), sql`, `)})`
          : sql``
      }
    ORDER BY p.purchased_at ASC
    LIMIT ${READY_MADE_SCAN_LIMIT}
  `);
  if (rows.rows.length === READY_MADE_SCAN_LIMIT) {
    // Same posture as the cart rail's cap: say it loudly rather than report a tail nobody looked at.
    logger.error(
      { limit: READY_MADE_SCAN_LIMIT },
      "[RECONCILIATION] ready-made scan hit its row cap — the WINDOW WAS NOT FULLY EXAMINED. " +
        "Raise READY_MADE_SCAN_LIMIT or paginate; do not read this pass as clean.",
    );
  }
  return (rows.rows as any[]).map(mapReadyMadeRow);
}

async function loadKnownRefundIds(stripeRefundIds: string[]): Promise<Set<string>> {
  if (stripeRefundIds.length === 0) return new Set();
  const rows = await db.execute(sql`
    SELECT stripe_refund_id FROM refunds
    WHERE stripe_refund_id IN (${sql.join(stripeRefundIds.map((v) => sql`${v}`), sql`, `)})
      -- R163 amendment: the charge.refunded webhook now writes an audit row per refund id for
      -- EVERY refund on the charge, dashboard refunds included, and never names a booking. "Known"
      -- keeps its meaning — an app path recorded this refund against a booking — so a refund we did
      -- not issue still surfaces as refund_not_reversed (#1288's backstop is unchanged).
      AND booking_id IS NOT NULL
  `);
  return new Set((rows.rows as any[]).map((r) => String(r.stripe_refund_id)));
}

/** Open the run row FIRST, so a pass that dies mid-flight still leaves `status='running'` behind
 *  rather than nothing at all — a stuck run is itself a finding. */
async function openRun(triggeredBy: string, windowStart: Date): Promise<string | null> {
  try {
    // The id is supplied HERE rather than left to the column default. Migration 177 declares
    // `DEFAULT gen_random_uuid()::varchar`, but the deploy's drizzle-kit push is authoritative
    // over the shape it finds in shared/schema.ts, where the id is a `$defaultFn` (an APP-side
    // default the push cannot express). A push-canonical database therefore has NO column
    // default, and a raw-SQL insert that omitted the id would hit a NOT NULL violation on
    // exactly the environments the deploy push governs. Supplying it works on both.
    const r = await db.execute(sql`
      INSERT INTO reconciliation_runs (id, triggered_by, status, window_start)
      VALUES (${randomUUID()}, ${triggeredBy}, 'running', ${windowStart.toISOString()})
      RETURNING id
    `);
    return String((r.rows[0] as any)?.id ?? "") || null;
  } catch (err) {
    logger.error({ err }, "[RECONCILIATION] could not open a run row — the pass will still run, unrecorded");
    return null;
  }
}

async function closeRun(runId: string | null, result: ReconciliationResult, note: string | null): Promise<void> {
  if (!runId) return;
  try {
    await db.execute(sql`
      UPDATE reconciliation_runs
      SET finished_at = NOW(),
          status = ${result.status},
          scanned_payment_intents = ${result.checkedPaymentIntents},
          scanned_charges = ${result.checkedCharges},
          scanned_refunds = ${result.checkedRefunds},
          scanned_cart_bookings = ${result.checkedCartBookings},
          scanned_legacy_bookings = ${result.checkedBookings},
          /* D-42 (migration 301): the ready-made rail's two per-pass tallies, written by the SAME
             statement as the five above — on EVERY terminal path, clean, skipped and failed alike
             (§17 rule 2). Nullable columns with no default, but this writer always states a real
             number; NULL on a row means the pass predates the migration (§13). */
          checked_ready_made_purchases = ${result.checkedReadyMadePurchases},
          ready_made_announce_hand_offs = ${result.readyMadeAnnounceHandOffs.length},
          /* Migration 318, same posture and same statement: written on every terminal path — clean,
             skipped and failed alike (§17 rule 2). */
          checked_subscriptions = ${result.checkedSubscriptions},
          exceptions_detected = ${result.exceptions.length},
          exceptions_new = ${result.newExceptions},
          promoted = ${result.promoted},
          note = ${note}
      WHERE id = ${runId}
    `);
  } catch (err) {
    logger.error({ err, runId }, "[RECONCILIATION] could not close the run row");
  }
}

/**
 * APPEND-ONLY insert. `ON CONFLICT (dedupe_key) DO NOTHING` is what keeps a drift that persists
 * for a month as ONE row (stamped with the run that FIRST saw it) instead of thirty — without
 * ever mutating a recorded fact. The run row separately records detected-vs-new, so "still
 * drifting" stays visible.
 */
async function persistExceptions(runId: string, exceptions: ReconciliationException[]): Promise<number> {
  let inserted = 0;
  for (const e of exceptions) {
    try {
      const r = await db.execute(sql`
        INSERT INTO reconciliation_exceptions (
          id, run_id, rail, kind, severity, dedupe_key, booking_id, payment_intent_id, charge_id,
          expected_amount, actual_amount, currency, details
        ) VALUES (
          ${randomUUID()}, ${runId}, ${e.rail}, ${e.kind}, ${e.severity}, ${e.dedupeKey},
          ${e.bookingId ?? null}, ${e.paymentIntentId ?? null}, ${e.chargeId ?? null},
          ${e.expectedAmount == null ? null : e.expectedAmount.toFixed(2)},
          ${e.actualAmount == null ? null : e.actualAmount.toFixed(2)},
          ${e.currency ?? null}, ${JSON.stringify(e.details ?? {})}::jsonb
        )
        ON CONFLICT (dedupe_key) DO NOTHING
        RETURNING id
      `);
      if (r.rows.length > 0) inserted += 1;
    } catch (err) {
      logger.error({ err, dedupeKey: e.dedupeKey }, "[RECONCILIATION] exception row insert failed");
    }
  }
  return inserted;
}

export async function notifyDigest(exceptions: ReconciliationException[], newCount: number): Promise<void> {
  // Migration 453: an operator's "known test item" adjudication keeps its row out of the digest. The
  // exception fact itself is untouched (append-only), and REAL drift (no suppression row) still alerts.
  const keys = exceptions.map((e) => e.dedupeKey);
  const suppressed = keys.length
    ? await db
        .select({ dedupeKey: reconciliationExceptionSuppressions.dedupeKey })
        .from(reconciliationExceptionSuppressions)
        .where(inArray(reconciliationExceptionSuppressions.dedupeKey, keys))
    : [];
  const kept = filterUnsuppressedByKeys(exceptions as any, suppressed.map((r) => r.dedupeKey));
  const digest = reconciliationDigest(kept, newCount);
  // Nothing unsuppressed is left: no notification at all, rather than a zero-exception one.
  if (!digest) return;
  await db.insert(adminNotifications).values({
    type: "reconciliation_mismatch",
    message: digest.message,
    reason: digest.reason,
  } as any);
}

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

function splitBookingIds(raw: unknown): string[] {
  return String(raw ?? "")
    .split(",")
    .map((s) => s.trim())
    // `createPaymentIntent` appends '...' when the list exceeds Stripe's 500-char metadata cap;
    // the truncated tail is not a booking id.
    .filter((s) => s.length > 0 && s !== "...");
}

function dedupeRows(rows: CartBookingRow[]): CartBookingRow[] {
  const seen = new Map<string, CartBookingRow>();
  for (const r of rows) if (!seen.has(r.id)) seen.set(r.id, r);
  return Array.from(seen.values());
}

/** A legacy-rail PaymentIntent carries the SINGULAR `bookingId` metadata that
 *  `POST /api/bookings/process-cart` writes; the cart rail writes `bookingIds` (plural). Both
 *  rails run and each no-ops on ids it does not own (CLAUDE.md §15c). */
function legacyOwnsIntent(pi: Stripe.PaymentIntent): boolean {
  return Boolean(pi.metadata?.bookingId) && !pi.metadata?.bookingIds;
}

function centsToDollars(cents: number | null | undefined): number {
  return Math.round(Number(cents ?? 0)) / 100;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function countByKind(exceptions: ReconciliationException[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of exceptions) out[e.kind] = (out[e.kind] ?? 0) + 1;
  return out;
}
