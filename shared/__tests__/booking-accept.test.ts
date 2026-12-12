/**
 * B1-1 (AUDIT-BACKOFFICE-OPS.md batch B1): when Accept can actually succeed. Pure: no database, no
 * Stripe, no network.
 *
 * Run with: npx tsx --test shared/__tests__/booking-accept.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOKING_ACCEPT_COPY, acceptBlockedAsUnpaid, acceptIsOfferable } from "../booking-accept";

const paid = { status: "pending", paymentOnRecord: true };
const unpaid = { status: "pending", paymentOnRecord: false };

test("a paid pending request may be accepted", () => {
  assert.equal(acceptIsOfferable(paid), true);
  assert.equal(acceptBlockedAsUnpaid(paid), false);
});

test("an unpaid pending request may not, which is exactly what the server refuses", () => {
  assert.equal(acceptIsOfferable(unpaid), false);
  assert.equal(acceptBlockedAsUnpaid(unpaid), true);
});

test("the rule reads the server's projected answer when it is there", () => {
  // The earner payload carries `paymentOnRecord` and not the booking details, so a reader that
  // ignored it had no way to know. This is the whole fix in one assertion.
  assert.equal(acceptIsOfferable({ status: "pending", paymentOnRecord: true }), true);
  assert.equal(acceptIsOfferable({ status: "pending", paymentOnRecord: false }), false);
});

test("the rule also works off a raw row's own stamp", () => {
  // So a surface holding the drizzle shape gets the same answer as one holding the projection.
  const stamped = { status: "pending", bookingDetails: { paidCharge: { status: "confirmed", amount: 100, at: "2026-12-01T00:00:00.000Z" } } };
  assert.equal(acceptIsOfferable(stamped), true);
  assert.equal(acceptIsOfferable({ status: "pending", bookingDetails: {} }), false);
});

test("a malformed stamp is not a payment", () => {
  for (const details of [{ paidCharge: null }, { paidCharge: "yes" }, { paidCharge: { status: "nonsense" } }, null, "x"]) {
    assert.equal(acceptIsOfferable({ status: "pending", bookingDetails: details } as any), false);
  }
});

test("no row, and no answer either way, is not offerable", () => {
  assert.equal(acceptIsOfferable(null), false);
  assert.equal(acceptIsOfferable(undefined), false);
  // Neither the projection nor a stamp: the honest answer is that it cannot be accepted, because
  // the server would refuse it.
  assert.equal(acceptIsOfferable({ status: "pending" }), false);
});

test("the rule judges pending rows ONLY and says nothing about any other status", () => {
  // Accept is the pending transition. A confirmed or cancelled row is not this rule's business,
  // and reporting it as "blocked as unpaid" would be a claim about a transition nobody is making.
  for (const status of ["confirmed", "cancelled", "completed", "payment_pending", "deposit_paid", ""]) {
    assert.equal(acceptBlockedAsUnpaid({ status, paymentOnRecord: false }), false, `${status} is not judged`);
    assert.equal(acceptIsOfferable({ status, paymentOnRecord: true }), false, `${status} is not a pending accept`);
  }
});

test("the awaiting-payment copy states the fact, names what changes it, and keeps Decline open", () => {
  assert.match(BOOKING_ACCEPT_COPY.awaitingPaymentHint, /not been paid/);
  assert.match(BOOKING_ACCEPT_COPY.awaitingPaymentHint, /once the traveler pays/);
  assert.match(BOOKING_ACCEPT_COPY.awaitingPaymentHint, /decline it/);
});

test("the copy never tells the earner to try again", () => {
  // "Please try again" was the whole defect on the error path: advice that could not work.
  assert.doesNotMatch(BOOKING_ACCEPT_COPY.awaitingPayment, /try again/i);
  assert.doesNotMatch(BOOKING_ACCEPT_COPY.awaitingPaymentHint, /try again/i);
});

test("the fallback copy is for an UNNAMED failure only", () => {
  // It still says try again, which is right when the server named no reason, and the screens pass
  // the server's own message when it did.
  assert.match(BOOKING_ACCEPT_COPY.updateFailed, /try again/i);
});
