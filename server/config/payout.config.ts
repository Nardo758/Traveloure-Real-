/**
 * Payout floor — single source (MONEY_MAP F-7).
 *
 * The $10 minimum payout amount was duplicated as three separate literals
 * (server/routes/admin.routes.ts ×2, server/routes/payments.routes.ts ×1). Consolidated so
 * all three sites can't silently drift out of sync — and, since Nov 30 2026, so the Terms page
 * (a legal statement of the threshold) reads the same constant instead of typing its own.
 *
 * The values live in `shared/payout-minimum.ts` because the client must be able to state the
 * threshold too; this module re-exports them so every existing server import is unchanged.
 *
 * fee-literal-ok: single source, admin-configurable is a filed follow-up — today this is a code
 * constant (not a `fee_bands` row) below Stripe's own transfer-fee economics, not a business rate;
 * making it admin-editable via `fee_bands` is filed, not done here.
 */
import { MIN_PAYOUT_CENTS, MIN_PAYOUT_DOLLARS } from "../../shared/payout-minimum";

export { MIN_PAYOUT_CENTS, MIN_PAYOUT_DOLLARS };

/**
 * EFFECTIVE payout threshold = max(platform floor, the earner's own configured minimum).
 * Ledger 90 (FP-5, S2).
 *
 * The console offered a "Minimum Payout Amount $" control on Settings which persisted perfectly
 * to `provider_settings.minimum_payout_amount` and was consulted by NOTHING: the Money page gated
 * on a hardcoded `stats.available < 10` and the server on `MIN_PAYOUT_CENTS` alone. A provider who
 * set 250 to batch their payouts was offered a payout at 10 and never learned why.
 *
 * The rule, in one place, in both directions:
 *   • the PLATFORM FLOOR IS NEVER LOWERED — a user preference below $10 is inert, because the
 *     floor exists for Stripe's transfer economics, not for the earner's convenience;
 *   • a STRICTER user preference IS honoured — it is their own money and their own batching call.
 *
 * §14: `userMinimumDollars` is read SERVER-SIDE from the earner's own settings row and is never
 * accepted from a request body. A NULL/absent/garbage/negative value degrades to the floor — the
 * safe failure mode for a threshold (the same posture `resolveCoordinationFee` takes on an absent
 * `fee_bands` row, §8).
 */
/**
 * STALE_PAYOUT_PROCESSING_DAYS — a payout that has been `pending` or `processing` for longer
 * than this many days is considered stale. The self-service gate (POST /api/payouts/request)
 * treats a stale open payout as non-blocking so the earner can submit a fresh request without
 * waiting forever for an admin to resolve a stuck one. The admin queue surfaces a `isStale`
 * flag on every such row so the stuck payout is visible for manual resolution.
 *
 * 14 days is intentionally generous — a real admin processing cycle is hours, not weeks.
 * fee-literal-ok: a timeout threshold, not a money rate.
 */
export const STALE_PAYOUT_PROCESSING_DAYS = 14;

/**
 * STALE_PAYOUT_CONTACT_DAYS — the shorter UI-facing window. When a payout has been
 * `pending` or `processing` for this many days the Money page shows a "Contact support"
 * nudge beneath that payout row so the earner knows there is a self-service escalation path.
 */
export const STALE_PAYOUT_CONTACT_DAYS = 7;

/**
 * Returns true when a payout row is old enough to be considered stale (age > STALE_PAYOUT_PROCESSING_DAYS).
 * Works for both expert_payouts and provider_payouts — both tables have a `requestedAt` column.
 */
export function isPayoutStale(payout: { requestedAt?: Date | string | null; status?: string | null }): boolean {
  if (payout.status !== "pending" && payout.status !== "processing") return false;
  const requestedAt = payout.requestedAt ? new Date(payout.requestedAt as any) : null;
  if (!requestedAt || isNaN(requestedAt.getTime())) return false;
  const ageDays = (Date.now() - requestedAt.getTime()) / 86_400_000;
  return ageDays > STALE_PAYOUT_PROCESSING_DAYS;
}

/**
 * Recorded on an admin completion that did not go through Stripe Connect.
 * `externalPayoutMethod` never returns `stripe`.
 */
export const EXTERNAL_PAYOUT_METHOD = "external";

const PAYOUT_METHOD_LABEL = /^[a-z][a-z0-9_]{0,48}$/;

/**
 * A method label stored on an externally completed payout.
 * Blank, unknown, and any `stripe` spelling become `external`.
 */
export function externalPayoutMethod(label: string | null | undefined): string {
  const trimmed = String(label ?? "").trim().toLowerCase();
  if (!trimmed || trimmed === "stripe" || !PAYOUT_METHOD_LABEL.test(trimmed)) return EXTERNAL_PAYOUT_METHOD;
  return trimmed;
}

/** Optional arguments for the payout status updaters. Absent on the Stripe completion path. */
export type PayoutStatusUpdateOptions = {
  /** Set only when an admin completes the payout outside Stripe. Never stored as `stripe`. */
  payoutMethod?: string;
  /** When set, a `completed` transition matches only these current statuses. */
  onlyFrom?: readonly string[];
  /** Set when this call's completed UPDATE matched a row. Omitted by the Stripe path. */
  applied?: { current: boolean };
};

/** Statuses an admin may move to `completed` on the external mark-paid rail. */
export const EXTERNAL_MARK_PAID_FROM = ["pending", "approved"] as const;

export function effectivePayoutMinimumCents(
  userMinimumDollars: string | number | null | undefined,
): number {
  const parsed =
    typeof userMinimumDollars === "number" ? userMinimumDollars : parseFloat(String(userMinimumDollars ?? ""));
  if (!Number.isFinite(parsed) || parsed <= 0) return MIN_PAYOUT_CENTS;
  return Math.max(MIN_PAYOUT_CENTS, Math.round(parsed * 100));
}
