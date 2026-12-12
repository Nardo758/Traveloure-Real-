/**
 * B1-2: the 48-hour clock on a paid booking nobody answered (Leon's ruling, Dec 12 2026).
 *
 * Run with: npx tsx --test shared/__tests__/unanswered-accept.test.ts
 *
 * The two proofs the ruling asks for are first: under 48 hours is untouched, at or past 48 hours
 * is declined. Everything after them is a reason NOT to decline, because this rail refunds a
 * captured charge and every one of those is money that should not move.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  UNANSWERED_ACCEPT_COPY,
  UNANSWERED_PAID_ACCEPT_HOURS,
  isUnansweredPaidBooking,
  unansweredPaidAcceptHours,
  unansweredPaidCutoff,
  unansweredWaitHours,
} from "../unanswered-accept";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
/** A paid, pending, non-concierge booking: the only shape this clock acts on. */
const paidPending = (createdAt: Date) => ({
  status: "pending",
  serviceType: "experience",
  hasPaidCharge: true,
  createdAt,
});

test("B1-2: the window is 48 hours", () => {
  assert.equal(UNANSWERED_PAID_ACCEPT_HOURS, 48);
});

test("B1-2: under 48 hours is UNTOUCHED", () => {
  for (const h of [0, 1, 12, 24, 40, 47, 47.9]) {
    assert.equal(isUnansweredPaidBooking(paidPending(hoursAgo(h)), NOW), false, `${h}h old`);
  }
});

test("B1-2: at exactly 48 hours is untouched, and past it is DECLINED", () => {
  // 48 hours is the point it becomes eligible, not a boundary to round across.
  assert.equal(isUnansweredPaidBooking(paidPending(hoursAgo(48)), NOW), false, "exactly at the window");
  for (const h of [48.01, 49, 72, 240]) {
    assert.equal(isUnansweredPaidBooking(paidPending(hoursAgo(h)), NOW), true, `${h}h old`);
  }
});

test("B1-2: a concierge booking is never touched by this arm", () => {
  // That lane has its own ruled window and its own job arm (R766/R791/R796).
  assert.equal(
    isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), serviceType: "concierge" }, NOW),
    false,
  );
});

test("B1-2: an UNPAID pending request is never declined", () => {
  // There is no captured money to return, so this clock protects nothing and declining would just
  // delete someone's request.
  assert.equal(isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), hasPaidCharge: false }, NOW), false);
  assert.equal(isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), hasPaidCharge: null }, NOW), false);
});

test("B1-2: only a pending booking is declined", () => {
  for (const status of ["confirmed", "completed", "cancelled", "declined", "payment_pending", "disputed", "refunded"]) {
    assert.equal(isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), status }, NOW), false, status);
  }
});

test("B1-2: a booking whose age cannot be read is never declined on a guess", () => {
  for (const createdAt of [null, undefined, "", "not a date"]) {
    assert.equal(
      isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), createdAt: createdAt as never }, NOW),
      false,
      String(createdAt),
    );
  }
  assert.equal(isUnansweredPaidBooking(null, NOW), false);
  assert.equal(isUnansweredPaidBooking(undefined, NOW), false);
});

test("B1-2: an ISO string created_at is read the same as a Date", () => {
  // The job reads `created_at` back from Postgres, which may hand over either.
  assert.equal(isUnansweredPaidBooking({ ...paidPending(hoursAgo(72)), createdAt: hoursAgo(72).toISOString() }, NOW), true);
  assert.equal(isUnansweredPaidBooking({ ...paidPending(hoursAgo(10)), createdAt: hoursAgo(10).toISOString() }, NOW), false);
});

test("B1-2: the cutoff is the window behind now", () => {
  assert.equal(unansweredPaidCutoff(NOW).toISOString(), hoursAgo(48).toISOString());
  assert.equal(unansweredPaidCutoff(NOW, 72).toISOString(), hoursAgo(72).toISOString());
});

test("B1-2: an operations override is honoured, and a malformed one falls back to the RULING", () => {
  assert.equal(unansweredPaidAcceptHours({ UNANSWERED_PAID_ACCEPT_HOURS: "72" }), 72);
  // Never zero and never "disabled": a malformed env var must not switch off a ruled clock, and
  // must not decline everything either.
  for (const raw of ["", "   ", "0", "-5", "abc", "NaN"]) {
    assert.equal(unansweredPaidAcceptHours({ UNANSWERED_PAID_ACCEPT_HOURS: raw }), 48, JSON.stringify(raw));
  }
  assert.equal(unansweredPaidAcceptHours({}), 48);
});

test("B1-2: an override actually changes which bookings are eligible", () => {
  const sixty = paidPending(hoursAgo(60));
  assert.equal(isUnansweredPaidBooking(sixty, NOW, 48), true);
  assert.equal(isUnansweredPaidBooking(sixty, NOW, 72), false, "a longer window spares it");
});

test("B1-2: the wait is reported in whole hours, and absence is null not zero", () => {
  assert.equal(unansweredWaitHours(hoursAgo(49.9), NOW), 49);
  assert.equal(unansweredWaitHours(null, NOW), null);
  assert.equal(unansweredWaitHours("not a date", NOW), null);
});

test("B1-2: the job's log line names the window, and carries no em dash", () => {
  assert.match(UNANSWERED_ACCEPT_COPY.declined, /48 hours/);
  assert.doesNotMatch(UNANSWERED_ACCEPT_COPY.declined, /—/);
});
