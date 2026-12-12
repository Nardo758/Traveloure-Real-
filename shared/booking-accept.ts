/**
 * B1-1 (AUDIT-BACKOFFICE-OPS.md batch B1): WHEN ACCEPT CAN ACTUALLY SUCCEED.
 *
 * The owner rail's Accept moves a booking `pending -> confirmed`, and the server refuses that for a
 * row nobody has paid for: `ownerTransitionRefusal` returns "unpaid" when the row carries no
 * PaymentIntent, because confirming one would be a booking agreed around the checkout. A storefront
 * request is born exactly that way, so Accept on one could never succeed.
 *
 * Both earner inboxes rendered the button anyway, and both collapsed the server's 409 into "Could
 * not update booking status. Please try again." The earner clicked, read "try again", clicked
 * again, and nothing ever changed. Meanwhile the answer was already on the wire: the server
 * projects `paymentOnRecord` onto both of those lists (`sanitizeBookingForExpert`), and neither
 * screen read it.
 *
 * This module is the ONE rule both screens read (section 18 rule 1), over the predicate that is
 * already the platform's single definition of a payment on record.
 *
 * WHY THE CLIENT RULE KEYS ON `paymentOnRecord` AND NOT ON THE PAYMENT INTENT. The earner payload
 * does not carry `stripePaymentIntentId`, and it should not: it is cut down to operational keys.
 * `paymentOnRecord` is the server's own answer about the same money, stamped in the same
 * transaction as every paid transition, so going forward a row that can be accepted has it and a
 * row that cannot does not. Stated limit: a LEGACY row carrying a PaymentIntent but no stamp would
 * read here as not acceptable while the server would accept it. That direction is the safe one (an
 * action withheld, not an action promised that fails), the shared predicate's own docblock records
 * that production held zero such rows when the stamp landed, and the Decline path is never gated by
 * this, so such a row is not stuck.
 */
import { hasPaymentOnRecord, type PaymentOnRecordRow } from "./payment-on-record";

export type AcceptableRow = PaymentOnRecordRow & { status?: string | null };

/**
 * True when this row's Accept would be refused as unpaid. Only `pending` rows are judged: every
 * other status is outside the Accept transition and this rule says nothing about them.
 */
export function acceptBlockedAsUnpaid(row: AcceptableRow | null | undefined): boolean {
  if (!row || row.status !== "pending") return false;
  return !hasPaymentOnRecord(row);
}

/** True when Accept may be offered for this row. */
export function acceptIsOfferable(row: AcceptableRow | null | undefined): boolean {
  return !!row && row.status === "pending" && !acceptBlockedAsUnpaid(row);
}

export const BOOKING_ACCEPT_COPY = {
  /** Shown in place of Accept. States the fact, not a fault, and names what changes it. */
  awaitingPayment: "Awaiting payment",
  /** The line under it. Deliberately says Decline is still available, so the row is not a dead end. */
  awaitingPaymentHint:
    "This request has not been paid yet, so it cannot be accepted. It becomes acceptable once the traveler pays, and you can decline it in the meantime.",
  /** The fallback when a status update fails for a reason the server did not name. */
  updateFailed: "Could not update this booking. Please try again.",
} as const;
