/**
 * What a FAILED on-session saved-card charge means (ledger `2026-11-30-optimize-one-tap`).
 *
 * Three outcomes, and the difference matters to the payer:
 *   - the bank wants a step (3DS/SCA), or Stripe declined off-session: Stripe attaches the PaymentIntent to the
 *     error, so hand its `client_secret` back and the traveler completes the charge in the interactive sheet;
 *   - a CARD decline with no recoverable intent: its own `declined` outcome, so the Optimize pay step can say so in
 *     place ("that card was declined") instead of telling someone with a card to go and add one, or dressing it as a
 *     500;
 *   - anything else (network, misconfiguration): `no_saved_method` — the caller falls back to the sheet, exactly as
 *     before this helper existed.
 *
 * PURE: no Stripe import, no database, no logging (the caller logs). Living in its own module is what lets the
 * mapping be unit-tested without a Stripe key — `stripe-payment.service.ts` imports a client at module load.
 */

export type OneClickChargeFailure =
  | { status: 'requires_action'; paymentIntentId: string; clientSecret: string }
  | { status: 'declined'; message: string }
  | { status: 'no_saved_method' };

export function oneClickErrorOutcome(err: unknown): OneClickChargeFailure {
  const e = err as any;
  const errPi = e?.raw?.payment_intent ?? e?.payment_intent;
  if (errPi?.client_secret) {
    return { status: 'requires_action', paymentIntentId: errPi.id, clientSecret: errPi.client_secret };
  }
  if (e?.type === 'StripeCardError') {
    return {
      status: 'declined',
      message: typeof e?.message === 'string' && e.message ? e.message : 'That card was declined.',
    };
  }
  return { status: 'no_saved_method' };
}
