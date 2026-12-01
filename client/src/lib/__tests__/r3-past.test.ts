import { test } from "node:test";
import assert from "node:assert/strict";
import {
  r3BookingCountLabel,
  r3PastDatesLine,
  r3PastEyebrow,
  r3PastPlanRows,
  r3PastPlans,
  r3PlanCountLabel,
  r3PlanIsPast,
  r3ReviewCountLabel,
  r3ReviewTargets,
  r3ReviewsToWrite,
} from "../r3-past";

const plan = (over: Record<string, unknown> = {}) => ({
  id: "trip-1",
  title: "Your Kyoto plan",
  destination: "Kyoto, Japan",
  startDate: "2026-11-08",
  endDate: "2026-11-10",
  datesConfirmedAt: "2026-10-01T00:00:00.000Z",
  ...over,
});

test("[u11] past is the plan city's day after the end date, never the device's", () => {
  // 2026-11-11T03:30Z is still Nov 10 in New York (22:30) and already Nov 11 in Tokyo (12:30).
  const now = new Date("2026-11-11T03:30:00.000Z");
  // Kyoto has turned over: the plan ended Nov 10, so it is past in Kyoto.
  assert.equal(r3PlanIsPast(plan(), now), true);
  // A plan whose stored zone is New York is NOT past yet at the same instant: its Nov 10 is still running.
  assert.equal(r3PlanIsPast(plan({ timezone: "America/New_York" }), now), false);
  // The same plan one day earlier in Kyoto: on its end date, still not past.
  assert.equal(r3PlanIsPast(plan(), new Date("2026-11-10T03:30:00.000Z")), false);
  // Mid-trip: not past.
  assert.equal(r3PlanIsPast(plan(), new Date("2026-11-09T03:30:00.000Z")), false);
  // The plancard DTO hands the SAME fact as a boolean (`trip.datesConfirmed`) - the one predicate reads either.
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: undefined, datesConfirmed: true }), now), true);
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: undefined, datesConfirmed: false }), now), false);
  console.log("[u11] plan-city past boundary asserted");
});

test("[u11] a plan with no confirmed dates never becomes past", () => {
  const now = new Date("2030-01-01T00:00:00.000Z");
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: null }), now), false);
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: undefined }), now), false);
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: false }), now), false);
  // The clone's placeholder window is a real date on the row; the marker is what refuses the claim.
  assert.equal(r3PlanIsPast(plan({ datesConfirmedAt: null, startDate: "2026-01-01", endDate: "2026-01-03" }), now), false);
  // An unreadable end date is not a past verdict either.
  assert.equal(r3PlanIsPast(plan({ endDate: "not-a-date" }), now), false);
  console.log("[u11] no-dates never past asserted");
});

test("[u11] the past list is newest first and leaves live and undated plans out", () => {
  const now = new Date("2026-12-01T12:00:00.000Z");
  const rows = [
    plan({ id: "old", endDate: "2026-09-02", startDate: "2026-08-30" }),
    plan({ id: "new", endDate: "2026-11-20", startDate: "2026-11-18" }),
    plan({ id: "live", endDate: "2026-12-03", startDate: "2026-12-01" }),
    plan({ id: "undated", endDate: "2026-10-01", datesConfirmedAt: null }),
  ];
  assert.deepEqual(r3PastPlans(rows, now).map((p) => p.id), ["new", "old"]);
  console.log("[u11] past list order asserted");
});

test("[u11] review rows are one per completed service booking, reviewed rows kept", () => {
  const bookings = [
    { id: "b1", tripId: "trip-1", status: "completed", hasReview: false, serviceId: "s1", service: { serviceName: "Dinner in Gion" } },
    { id: "b2", tripId: "trip-1", status: "completed", hasReview: true, serviceId: "s2", service: { serviceName: "Tea ceremony" } },
    { id: "b3", tripId: "trip-1", status: "confirmed", hasReview: false, serviceId: "s3", service: { serviceName: "Not yet done" } },
    { id: "b4", tripId: "other", status: "completed", hasReview: false, serviceId: "s4", service: { serviceName: "Another plan" } },
    { id: "b5", tripId: "trip-1", status: "completed", hasReview: false, serviceId: null, service: null },
  ];
  const targets = r3ReviewTargets(bookings as any, "trip-1");
  assert.deepEqual(targets.map((t) => t.bookingId), ["b1", "b2"], "completed service bookings only, both kept");
  assert.equal(targets[0].serviceName, "Dinner in Gion");
  assert.equal(targets[0].reviewed, false);
  assert.equal(targets[1].reviewed, true);
  assert.equal(r3ReviewsToWrite(bookings as any, "trip-1"), 1, "only the unreviewed one is owed");
  // A service id from the nested projection works when the raw column is absent.
  assert.deepEqual(r3ReviewTargets([{ id: "b6", tripId: "t", status: "completed", service: { id: "s6", serviceName: "Nested" } }] as any, "t")[0].serviceId, "s6");
  console.log("[u11] review rows asserted");
});

test("[u11] the past page's rows carry each plan's open review count", () => {
  const now = new Date("2026-12-01T12:00:00.000Z");
  const plans = [
    plan({ id: "kyoto", endDate: "2026-11-20" }),
    plan({ id: "goa", endDate: "2026-10-05" }),
    plan({ id: "live", endDate: "2026-12-09", startDate: "2026-12-01" }),
  ];
  const bookings = [
    { id: "b1", tripId: "kyoto", status: "completed", serviceId: "s1" },
    { id: "b2", tripId: "kyoto", status: "completed", serviceId: "s2", hasReview: true },
    { id: "b3", tripId: "goa", status: "completed", serviceId: "s3" },
    { id: "b4", tripId: "live", status: "completed", serviceId: "s4" },
  ];
  const rows = r3PastPlanRows(plans, bookings as any, now);
  assert.deepEqual(rows.map((r) => [r.plan.id, r.reviewsToWrite]), [["kyoto", 1], ["goa", 1]]);
  console.log("[u11] past rows asserted");
});

test("[u11] the board's lines: dates, counts, eyebrow", () => {
  assert.equal(r3PastDatesLine("2026-12-08", "2026-12-10"), "8 \u2013 10 Dec 2026");
  assert.equal(r3PastDatesLine("2026-11-28", "2026-12-02"), "28 Nov \u2013 2 Dec 2026");
  assert.equal(r3PastDatesLine("2026-12-30", "2027-01-02"), "30 Dec 2026 \u2013 2 Jan 2027");
  assert.equal(r3PastDatesLine(null, "2026-12-10"), "");
  assert.equal(r3PastDatesLine("2026-12-08", "bad"), "");
  assert.equal(r3PlanCountLabel(1), "1 plan");
  assert.equal(r3PlanCountLabel(3), "3 plans");
  assert.equal(r3ReviewCountLabel(1), "1 review to write");
  assert.equal(r3ReviewCountLabel(2), "2 reviews to write");
  assert.equal(r3BookingCountLabel(1), "1 booking");
  assert.equal(r3BookingCountLabel(3), "3 bookings");
  assert.equal(r3PastEyebrow(1), "Trip Card \u00b7 final v1 \u00b7 Past");
  assert.equal(r3PastEyebrow(null), "Trip Card \u00b7 Past");
  assert.equal(r3PastEyebrow(0), "Trip Card \u00b7 Past");
  console.log("[u11] lines asserted");
});
