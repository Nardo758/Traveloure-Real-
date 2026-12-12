/**
 * Bento event dates — past events must not show (design pass 2026-12-04).
 *
 * Run: npx tsx --test client/src/lib/__tests__/bento-events.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bentoEventDateIso,
  bentoTodayNewYork,
  isPastBentoEvent,
  withoutPastBentoEvents,
} from "../bento-events";

test("past events drop; today, future and undated rows stay", () => {
  const rows = [
    { id: "oct-23", date: "2026-10-23" },
    { id: "dec-01", date: "2026-12-01" },
    { id: "today", date: "2026-12-04" },
    { id: "nye", date: "2026-12-31" },
    { id: "undated" },
  ];
  assert.deepEqual(
    withoutPastBentoEvents(rows, "2026-12-04").map((row) => row.id),
    ["today", "nye", "undated"],
  );
  assert.equal(isPastBentoEvent({ date: "2026-12-03" }, "2026-12-04"), true);
  assert.equal(isPastBentoEvent({ date: "2026-12-04" }, "2026-12-04"), false, "today is not past");
  assert.equal(isPastBentoEvent({ date: "2026-12-05" }, "2026-12-04"), false);
});

test("both row shapes are read, and an unreadable date is never called past", () => {
  assert.equal(bentoEventDateIso({ data: { date: "2026-11-20" } }), "2026-11-20", "feed-item shape");
  assert.equal(bentoEventDateIso({ firstDate: "2026-12-31T19:00:00" }), "2026-12-31", "firstDate, date part only");
  assert.equal(isPastBentoEvent({ data: { date: "2026-11-20" } }, "2026-12-04"), true);
  assert.equal(isPastBentoEvent({ date: "not a date" }, "2026-12-04"), false);
  assert.equal(isPastBentoEvent({}, "2026-12-04"), false);
  assert.equal(bentoEventDateIso({ date: "2026-12-31" }), "2026-12-31");
});

test("today is America/New_York, not UTC", () => {
  // 03:00Z is still 22:00 on the previous day in New York (UTC-5 in December).
  assert.equal(bentoTodayNewYork(new Date("2026-12-05T03:00:00Z")), "2026-12-04");
  assert.equal(bentoTodayNewYork(new Date("2026-12-05T06:00:00Z")), "2026-12-05");
});
