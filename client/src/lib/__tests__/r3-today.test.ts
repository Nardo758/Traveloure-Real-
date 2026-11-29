import { test } from "node:test";
import assert from "node:assert/strict";
import { machineDayIn, planTodayDay, timeZoneForDestination } from "../r3-today";

test("[u10] Today is the plan city's day, not the device's, near midnight", () => {
  // 2026-11-29T03:30Z is still Nov 28 in New York (22:30) and already Nov 29 in Tokyo (12:30).
  const now = new Date("2026-11-29T03:30:00.000Z");
  assert.equal(machineDayIn("America/New_York", now), "2026-11-28");
  assert.equal(machineDayIn("Asia/Tokyo", now), "2026-11-29");
  // A Kyoto plan starting Nov 29 is on its FIRST day for the traveler in New York, because Kyoto has turned over.
  assert.equal(planTodayDay("2026-11-29", 3, "Asia/Tokyo", now), 1);
  // The device's own zone would say "not started" - which is exactly the bug this rules out.
  assert.equal(planTodayDay("2026-11-29", 3, "America/New_York", now), null);
  assert.equal(planTodayDay(null, 3, "Asia/Tokyo", now), null);
  assert.equal(timeZoneForDestination("Kyoto, Japan"), "Asia/Tokyo");
  assert.equal(timeZoneForDestination("Somewhere else"), null);
  console.log("[u10] plan-city today asserted");
});
