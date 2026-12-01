/**
 * The payout floor — single source (MONEY_MAP F-7).
 *
 * `server/config/payout.config.ts` re-exports these, so every server reader keeps its existing
 * import and the Terms page can state the number the payout rail actually enforces instead of
 * carrying its own copy (§18 rule 1). It lived as three literals once (admin.routes ×2,
 * payments.routes ×1) and drifted nowhere, but a legal page is a fourth copy waiting to happen.
 *
 * fee-literal-ok: single source; admin-configurable is a filed follow-up — this is a code
 * constant (not a `fee_bands` row) below Stripe's own transfer-fee economics, not a business rate.
 */
export const MIN_PAYOUT_CENTS = 1000; // $10.00 — below this Stripe transfer fees consume too much

/** MIN_PAYOUT_CENTS expressed in whole dollars (10). */
export const MIN_PAYOUT_DOLLARS = MIN_PAYOUT_CENTS / 100;
