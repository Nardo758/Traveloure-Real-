import { test } from "node:test";
import assert from "node:assert/strict";
import {
  R3_NO_DATES_ACTION,
  R3_NO_DATES_SENTENCE,
  R3_NO_DATES_SKIP,
  r3AddDatesIntro,
  r3DatesConfirmed,
  r3DayCountLabel,
  r3EndDateFor,
  r3NoDatesSubline,
  r3StopIsBookable,
} from "../r3-no-dates";

test("[u12] no dates is the confirmed-date predicate, never the placeholder window", () => {
  assert.equal(r3DatesConfirmed(false), false);
  assert.equal(r3DatesConfirmed(undefined), false);
  assert.equal(r3DatesConfirmed(null), false);
  assert.equal(r3DatesConfirmed(true), true);
  assert.equal(r3DatesConfirmed("2026-10-01T00:00:00.000Z"), true);
  console.log("[u12] no-dates predicate asserted");
});

test("[u12] the board's sub-line and counts", () => {
  assert.equal(r3NoDatesSubline({ readyMade: true, dayCount: 3 }), "Ready-Made \u00b7 3 days \u00b7 No dates yet");
  assert.equal(r3NoDatesSubline({ readyMade: true, dayCount: 1 }), "Ready-Made \u00b7 1 day \u00b7 No dates yet");
  assert.equal(r3NoDatesSubline({ readyMade: false, dayCount: 3 }), "No dates yet");
  assert.equal(r3DayCountLabel(0), "0 days");
  assert.equal(r3DayCountLabel(1), "1 day");
  assert.equal(r3DayCountLabel(4), "4 days");
  assert.equal(r3AddDatesIntro(3), "Pick the first day. This trip is 3 days.");
  assert.equal(r3AddDatesIntro(1), "Pick the first day. This trip is 1 day.");
  assert.equal(R3_NO_DATES_SENTENCE, "When are you going? Your days stay in this order and take real dates.");
  assert.equal(R3_NO_DATES_ACTION, "Add dates");
  assert.equal(R3_NO_DATES_SKIP, "Skip for now");
  console.log("[u12] sub-line and counts asserted");
});

test("[u12] the first day selects the length, across a month and a year", () => {
  assert.equal(r3EndDateFor("2026-12-08", 3), "2026-12-10");
  assert.equal(r3EndDateFor("2026-12-30", 3), "2027-01-01");
  assert.equal(r3EndDateFor("2026-12-08", 1), "2026-12-08");
  assert.equal(r3EndDateFor("bad", 3), null);
  assert.equal(r3EndDateFor(null, 3), null);
  console.log("[u12] end-date derivation asserted");
});

test("[u12] a stop is bookable only when it names a service", () => {
  assert.equal(r3StopIsBookable({ providerServiceId: "svc-1" }), true);
  assert.equal(r3StopIsBookable({ serviceId: "svc-1" }), true);
  assert.equal(r3StopIsBookable({ title: "Fushimi Inari Shrine" }), false);
  assert.equal(r3StopIsBookable(null), false);
  console.log("[u12] bookable stop asserted");
});
