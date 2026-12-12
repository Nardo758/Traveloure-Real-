import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { tileHooks } from "@shared/schema";
import { seedTileHooksFromFile } from "../services/tile-hooks.service";
import { cityTodayIso } from "../services/location-view.service";
import { filterPastEventsForCity } from "../services/city-events.service";
import { fallbackAreaFor, EVENT_RULES } from "@shared/market-blueprint";
import { eventWhenText } from "../../client/src/lib/event-when";

test("a market_builder hook survives the file seeder; the seeder still deletes staff only", async () => {
  const key = "gem:kyoto:p3-seeder-test";
  await db.insert(tileHooks).values({
    subjectKey: key,
    hook: "A P3 seeder proof only.",
    status: "approved",
    source: "market_builder",
    approvedBy: "test-importer",
    approvedOn: "2026-12-06",
  }).onConflictDoUpdate({
    target: tileHooks.subjectKey,
    set: { source: "market_builder", status: "approved" },
  });
  try {
    await seedTileHooksFromFile(undefined, { info: () => {}, warn: () => {}, error: () => {} });
    const [row] = await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, key));
    assert.equal(row?.source, "market_builder");
  } finally {
    await db.delete(tileHooks).where(eq(tileHooks.subjectKey, key));
  }
});

test("a second city gets its own fallback and zone; a New York event uses that zone", () => {
  assert.deepEqual(fallbackAreaFor("Testville"), { name: "Testville", slug: "more-in-testville", tagline: "More in Testville" });
  assert.deepEqual(fallbackAreaFor("Testville", "Testville picks"), { name: "Testville", slug: "more-in-testville", tagline: "Testville picks" });
  const when = eventWhenText({
    firstDate: "2026-12-01",
    lastDate: "2026-12-13",
    city: "Testville",
    timeZone: "America/New_York",
    now: new Date("2026-12-05T12:00:00Z"),
  });
  assert.equal(when, "Now until Dec 13");
  assert.equal(EVENT_RULES.cityTimeZone, true);
});

test("the same city zone decides the payload date and the past-event filter", () => {
  const now = new Date("2026-12-05T16:00:00Z"); // Dec 6 in Tokyo, Dec 5 in UTC/New York
  const events = [
    { id: "yesterday", lastDate: "2026-12-05" },
    { id: "today", lastDate: "2026-12-06" },
  ];
  const tokyoToday = cityTodayIso("Asia/Tokyo", "kyoto", now);
  assert.equal(tokyoToday, "2026-12-06");
  assert.deepEqual(filterPastEventsForCity(events, tokyoToday).map((e) => e.id), ["today"]);
  const nyToday = cityTodayIso("America/New_York", "unmapped", now);
  assert.equal(nyToday, "2026-12-05");
  assert.deepEqual(filterPastEventsForCity(events, nyToday).map((e) => e.id), ["yesterday", "today"]);
  assert.equal(cityTodayIso(null, "unmapped", now), "2026-12-05");
});
