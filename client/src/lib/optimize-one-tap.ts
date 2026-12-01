/**
 * One-tap saved-card pay for the Optimize step (ledger `2026-11-30-optimize-one-tap`).
 *
 * The Optimize pay panel used to know one press only: mint a PaymentIntent and mount Stripe's sheet. A returning
 * traveler who already vaulted a card has to walk through that sheet again for the same fee. This module is the PURE
 * half of the one-tap cell — which cell the panel draws, and the words on it — so the branching is testable without a
 * browser, Stripe, or a card.
 *
 * THE MONEY IS NOT HERE. The amount always rides the server's band-resolved quote (`GET /api/optimization-fee`), the
 * charge is the existing `POST /api/optimization-payments` with `useSavedCard: true`, and the server still derives the
 * price and owns the idempotency key (§14/§15 unchanged). Nothing in this file can name a price.
 *
 * COPY IS DRAFT: every string marked `DRAFT` is new user-visible wording for Leon's stamp. The sheet path keeps its
 * stamped line (`OPTIMIZE_PAY_LINE`, untouched); the one-tap note reuses the already-ruled
 * `ON_SESSION_CLICK_NOTE` from `@shared/saved-payment-method` rather than inventing a second sentence for the same
 * promise.
 */
import { formatMoneyCents, type OptimizationFeeQuote } from "./optimization-preview";

/** DRAFT: the one-tap call to action. `${amount}` is the server's quote, formatted. */
export const PAY_WITH_SAVED_CARD = (amount: string) => `Pay ${amount}`;

/** DRAFT: the escape hatch beside it, the same wording the cart's one-click cell uses. */
export const USE_DIFFERENT_CARD = "Use a different card";

/** DRAFT: what a declined one-tap charge says in place. Stripe's own decline text rides along when it has one. */
export const CARD_DECLINED = "That card was declined. Try another card, or use the payment sheet.";

/** DRAFT: the label above the card row, so the cell says which card it will charge. */
export const SAVED_CARD_LABEL = "Charging";

export type OptimizePayCell = "one_tap" | "sheet";

/**
 * Which cell the press gets. `priced` is `state === "paid"` in the panel — the only state that carries a real fee;
 * a covered, disabled or still-loading quote keeps today's cell and never offers a one-tap charge.
 *
 * A saved Apple Pay method is NOT one-tapable (`savedMethodConfirmsOnClick` is false — Apple needs a fresh
 * device cryptogram), so it falls back to the sheet exactly as the cart's one-click cell does.
 */
export function optimizePayCell(input: {
  priced: boolean;
  hasSavedCard: boolean;
  confirmsOnClick: boolean;
}): OptimizePayCell {
  return input.priced && input.hasSavedCard && input.confirmsOnClick ? "one_tap" : "sheet";
}

/**
 * The one-tap CTA's text: `Pay <the server's formatted amount>`. Null when the quote carries no positive price — the
 * panel then keeps its existing label, and no amount is ever invented (§13).
 */
export function oneTapCtaLabel(fee: OptimizationFeeQuote | null | undefined): string | null {
  if (!fee || fee.aiDisabled || fee.coveredByTripPass) return null;
  if (!Number.isFinite(fee.feeCents) || fee.feeCents <= 0) return null;
  return PAY_WITH_SAVED_CARD(formatMoneyCents(fee.feeCents, fee.currency));
}
