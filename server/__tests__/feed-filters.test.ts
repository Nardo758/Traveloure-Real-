/**
 * D4/D5 server filters:
 *   D4 the offering feed does not return an affiliate category with no real affiliate product for
 *      the market;
 *   D5 the feed drops events whose last day is before the city's local today, at the Asia/Tokyo
 *      boundary (not America/New_York).
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/feed-filters.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDate } from "@shared/city-events";
import { filterPastEventsForCity } from "../services/city-events.service";
import { gatherOfferingCandidates } from "../services/upsell-query.service";

test("D5 past events use the city's local date (Asia/Tokyo boundary)", () => {
  const now = new Date("2026-12-05T00:30:00Z"); // 09:30 on 2026-12-05 in Tokyo; still 12-04 in New York
  const today = localDate(now, "Asia/Tokyo");
  assert.equal(today, "2026-12-05");
  const kept = filterPastEventsForCity(
    [
      { id: "yesterday", lastDate: "2026-12-04" },
      { id: "today", lastDate: "2026-12-05" },
      { id: "date-yesterday", date: "2026-12-04" },
      { id: "end-today", endDate: "2026-12-05" },
      { id: "no-date" },
    ],
    today,
  ).map((event) => event.id);
  assert.deepEqual(kept, ["today", "end-today", "no-date"]);
});

test("D4 an affiliate category with no real affiliate product for Kyoto is not returned", async () => {
  const candidates = await gatherOfferingCandidates({ marketCity: "Kyoto" });
  assert.equal(
    candidates.some((candidate) => candidate.sourceType === "affiliate"),
    false,
    "no bare affiliate category reaches the API",
  );
});
