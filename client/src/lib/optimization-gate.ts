/**
 * optimization-gate — the ONE client implementation of the optimizer fee/pay-gate sequence
 * (`POST /api/optimization-payments` → [Stripe sheet | one-click | free re-run] →
 * `POST /api/optimization-payments/confirm`), extracted verbatim from cart.tsx's
 * `requestOptimizationPayment` / `payWithSavedCard` / `handleOptimizationPaymentSuccess`
 * so the cart and the slip ("Optimize this plan", SlipView) consume a single implementation
 * instead of duplicating payment logic (console-fixes lane A, work item A1).
 *
 * Scope discipline: this module talks ONLY to the two optimization-payment endpoints above.
 * It never posts to /api/checkout or any /api/cart write path, and it makes no money
 * decision of its own — amount/tier/free-re-run eligibility are all server-derived
 * (`canRunOptimizer`, optimization-fee.service.ts), exactly as before the extraction (§14).
 *
 * Callers keep their own UI: what to do on each outcome (mount the Stripe sheet, open the
 * planning dialog on the `trip_empty_convert_cart` refusal, navigate after the comparison
 * is created) stays caller-side — see cart.tsx and SlipView.tsx.
 */

import {
  isCustomLocationRefusal,
  readCustomPinPlacement,
  readResolvedPinnedAnchor,
  type CustomLocationRefusalReason,
  type CustomPinPlacement,
  type PinnedAnchorNotFoundDetail,
  type ResolvedCustomPin,
} from "@shared/custom-location-pin";
import { isStalePinnedAnchor, pinnedAnchorDetail } from "./custom-pin-refusal";
import { CARD_DECLINED } from "./optimize-one-tap";
import type { ComparisonPinnedAnchorType } from "./create-comparison";

/** The state the Stripe payment sheet (StripeCheckout) needs — cart.tsx's OptimizationPaymentState. */
export interface OptimizationPaymentSheet {
  clientSecret: string;
  paymentIntentId: string;
  feeCents: number;
  currency: string;
}

export type OptimizationGateOutcome =
  /** Server says the 24h free re-run window is active — run the comparison, nothing to charge. */
  | { kind: "free_rerun"; resolvedPinnedAnchor?: ResolvedCustomPin; placement?: CustomPinPlacement }
  /** Ruling 2026-08-29-trip-pass: the trip's active Trip Pass covers this run — no charge.
   *  Server-decided (the client never asserts coverage); flow-wise identical to free_rerun. */
  | { kind: "covered_by_pass"; resolvedPinnedAnchor?: ResolvedCustomPin; placement?: CustomPinPlacement }
  /** FP-2 one-click: the saved default card was charged off-session and succeeded. */
  | { kind: "paid"; paymentIntentId: string; resolvedPinnedAnchor?: ResolvedCustomPin; placement?: CustomPinPlacement }
  /** A PaymentIntent needing the interactive sheet (fresh card, or 3DS `requiresAction` fallback). */
  | { kind: "payment_sheet"; payment: OptimizationPaymentSheet; resolvedPinnedAnchor?: ResolvedCustomPin; placement?: CustomPinPlacement }
  /**
   * Saved-card charge was requested but no usable method existed after all — the caller
   * should fall back to the sheet path (re-request without `useSavedCard`), matching
   * cart.tsx's payWithSavedCard fallback.
   */
  | { kind: "no_saved_card" }
  /**
   * A saved-card charge was offered and the card was DECLINED (HTTP 402 `card_declined`, ledger
   * `2026-11-30-optimize-one-tap`). Distinct from `no_saved_card`: there IS a card, it failed, and the
   * payer must be told that in place — telling them to add a payment method would be a lie.
   */
  | { kind: "card_declined"; message: string }
  /**
   * The server refused before any Stripe call (fix #971's pre-flight): currently
   * 409 `trip_empty_convert_cart`. Surfaced as data, never swallowed — each caller
   * owns its own honest UI for it.
   */
  | { kind: "refused"; status: number; body: Record<string, unknown> }
  /**
   * The fee row is `is_disabled`. A zero feeCents preview is not a free run; the charge
   * endpoint answers `ai_concierge_disabled`. Callers show that Optimize is unavailable and
   * do not open a pay sheet.
   */
  | { kind: "unavailable" }
  /**
   * A custom location could not be placed. HTTP 409, body
   * `{ error: "custom_location_unplaceable", reason }`. No traveler message — the dialog
   * lane branches on `reason` and owns the copy. Current slip and cart callers do not send
   * `pinnedAnchor`, so they do not receive this kind until that lane does, and they must
   * branch on it in the same change that starts sending the pin.
   */
  | {
      kind: "custom_location_unplaceable";
      status: number;
      reason: CustomLocationRefusalReason;
      body: Record<string, unknown>;
    }
  /**
   * A list pick's catalog id no longer resolves: HTTP 400 `pinned_anchor_not_found` (or
   * `pinned_anchor_invalid`). Returned before any charge. A stale id, not a placement refusal.
   */
  | { kind: "pinned_anchor_stale"; status: number; body: Record<string, unknown>; detail?: PinnedAnchorNotFoundDetail };

export interface OptimizationGateRequest {
  tripId?: string;
  userExperienceId?: string;
  /**
   * Optional "build around this" pin. Forwarded only when the caller provides it.
   * A custom location is `{ type, name }` with no id and no coordinates.
   */
  pinnedAnchor?: {
    type: ComparisonPinnedAnchorType;
    id?: string;
    name?: string;
    lat?: number;
    lng?: number;
    /** Echo of the payments/create `placement` object. Forwarded opaque; the server checks `sig`. */
    placement?: CustomPinPlacement;
  };
  /** Rides along as comparisonContext.destination (display context only — never a money input).
   *  `null` is accepted and forwarded as-is — cart.tsx's experienceTitle is `string | null`,
   *  and the pre-extraction requests sent it verbatim. */
  destination?: string | null;
  /** FP-2: charge the saved default card off-session instead of mounting the sheet. */
  useSavedCard?: boolean;
  /** Test seam — defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

/** True when this response body is the fix-#971 pre-flight refusal. */
export function isTripEmptyRefusal(status: number, body: unknown): boolean {
  return (
    status === 409 &&
    typeof body === "object" &&
    body !== null &&
    (body as Record<string, unknown>).error === "trip_empty_convert_cart"
  );
}

/**
 * Create (or short-circuit) the optimization-fee payment. One POST to
 * `/api/optimization-payments`, branched into a discriminated outcome exactly mirroring
 * the branches cart.tsx handled inline. Throws on any non-refusal error response (same
 * message fallbacks as the cart originals).
 */
function withResolved(
  outcome: OptimizationGateOutcome,
  data: Record<string, unknown>,
): OptimizationGateOutcome {
  if (
    outcome.kind !== "free_rerun" &&
    outcome.kind !== "covered_by_pass" &&
    outcome.kind !== "paid" &&
    outcome.kind !== "payment_sheet"
  ) {
    return outcome;
  }
  const resolved = readResolvedPinnedAnchor(data.resolvedPinnedAnchor);
  const placement = readCustomPinPlacement(data.placement);
  if (!resolved && !placement) return outcome;
  return {
    ...outcome,
    ...(resolved ? { resolvedPinnedAnchor: resolved } : {}),
    ...(placement ? { placement } : {}),
  };
}

export async function requestOptimizationGate(
  opts: OptimizationGateRequest,
): Promise<OptimizationGateOutcome> {
  const { tripId, userExperienceId, destination, useSavedCard, pinnedAnchor, fetchImpl } = opts;
  const doFetch = fetchImpl ?? fetch;

  const res = await doFetch("/api/optimization-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      tripId,
      userExperienceId,
      comparisonContext: { destination },
      ...(useSavedCard ? { useSavedCard: true } : {}),
      ...(pinnedAnchor !== undefined ? { pinnedAnchor } : {}),
    }),
  });

  // Read the body regardless of status — the refusal is a JSON error payload, not a network failure.
  const data: Record<string, unknown> = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (data.error === "ai_concierge_disabled") {
      return { kind: "unavailable" };
    }
    // The saved card was declined (402 from the one-tap path) — its own outcome, with the server's message when it
    // sent one, so the pay step says "declined" instead of "no card" (ledger `2026-11-30-optimize-one-tap`).
    if (res.status === 402 && data.error === "card_declined") {
      return { kind: "card_declined", message: typeof data.message === "string" && data.message ? data.message : CARD_DECLINED };
    }
    if (isTripEmptyRefusal(res.status, data)) {
      return { kind: "refused", status: res.status, body: data };
    }
    if (isCustomLocationRefusal(res.status, data)) {
      return { kind: "custom_location_unplaceable", status: res.status, reason: data.reason, body: data };
    }
    if (isStalePinnedAnchor(res.status, data)) {
      const detail = pinnedAnchorDetail(data);
      return { kind: "pinned_anchor_stale", status: res.status, body: data, ...(detail ? { detail } : {}) };
    }
    throw new Error(
      (typeof data?.message === "string" && data.message) ||
        (useSavedCard ? "Could not start payment" : "Could not create payment"),
    );
  }

  if (data.coveredByTripPass) return withResolved({ kind: "covered_by_pass" }, data);
  if (data.freeRerun) return withResolved({ kind: "free_rerun" }, data);
  // Ledger `2026-10-08-optimize-pay-flow`: the plan's open intent was already PAID and no run used it
  // (a press after a payment whose run never started) — the run goes ahead on that payment, no second charge.
  if (data.reusedPaid && data.status === "succeeded" && data.paymentIntentId) {
    return withResolved({ kind: "paid", paymentIntentId: String(data.paymentIntentId) }, data);
  }

  if (useSavedCard) {
    if (data.oneClick && data.status === "succeeded") {
      return withResolved({ kind: "paid", paymentIntentId: String(data.paymentIntentId) }, data);
    }
    if (data.requiresAction) {
      // Bank demands 3DS — fall back to the interactive sheet for this one charge.
      return withResolved({ kind: "payment_sheet", payment: toSheetState(data) }, data);
    }
    // No saved method after all (shouldn't happen if hasDefault was true) — caller falls
    // back to the sheet path.
    return { kind: "no_saved_card" };
  }

  return withResolved({ kind: "payment_sheet", payment: toSheetState(data) }, data);
}

function toSheetState(data: Record<string, unknown>): OptimizationPaymentSheet {
  return {
    clientSecret: String(data.clientSecret),
    paymentIntentId: String(data.paymentIntentId),
    feeCents: Number(data.feeCents),
    currency: (typeof data.currency === "string" && data.currency) || "USD",
  };
}

/**
 * Post-payment confirm (`/api/optimization-payments/confirm`). Best-effort by design —
 * cart.tsx treated a confirm failure as non-critical (the server reconciles from Stripe's
 * side), and that behavior is preserved verbatim: errors are swallowed, the caller
 * proceeds to create the comparison either way.
 */
export async function confirmOptimizationPayment(
  paymentIntentId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const doFetch = fetchImpl ?? fetch;
  try {
    await doFetch("/api/optimization-payments/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ paymentIntentId }),
    });
  } catch {
    /* non-critical */
  }
}

/**
 * Cancel on the Optimize pay sheet (ledger `2026-10-08-optimize-pay-flow`): cancels the plan's open
 * intent server-side so nothing is left pending; the next press mints a fresh one. Best-effort — a
 * failure leaves the intent open, and the next press replays it rather than minting another.
 */
export async function cancelOptimizationPayment(paymentIntentId: string, fetchImpl?: typeof fetch): Promise<boolean> {
  try {
    const res = await (fetchImpl ?? fetch)("/api/optimization-payments/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ paymentIntentId }),
    });
    const body = await res.json().catch(() => ({}));
    return res.ok && body?.canceled === true;
  } catch {
    return false;
  }
}
