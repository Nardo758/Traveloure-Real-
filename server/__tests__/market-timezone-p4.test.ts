import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketProfiles } from "@shared/schema";
import { invalidateMarketTimeZoneCache, marketTimeZoneFor } from "../services/market-timezone.service";
import { eventDayInMarket } from "../services/guest-item-source.service";
import { orderUpcomingCards } from "../services/city-events.service";
import { invalidateMarketViewCaches } from "../services/location-view.service";

const slug = `p4test-two-word-${Date.now()}`;

test("F7 profile zone wins, cache invalidates by slug, and event day uses that zone", async () => {
  try {
    await db.insert(marketProfiles).values({ marketSlug: slug, city: "P4 Two Word", country: "Testland", timeZone: "Asia/Tokyo", status: "building" });
    assert.equal(await marketTimeZoneFor(slug), "Asia/Tokyo");
    await db.update(marketProfiles).set({ timeZone: "America/New_York" }).where(eq(marketProfiles.marketSlug, slug));
    assert.equal(await marketTimeZoneFor(slug), "Asia/Tokyo", "cached until invalidated");
    invalidateMarketTimeZoneCache(slug);
    const zone = await marketTimeZoneFor(slug);
    assert.equal(zone, "America/New_York");
    assert.equal(eventDayInMarket("2026-12-07T02:00:00Z", slug, zone), "2026-12-06");
    const kyoto = await marketTimeZoneFor("kyoto");
    assert.equal(kyoto, "Asia/Tokyo");
    assert.equal(eventDayInMarket("2026-12-07T16:30:00Z", "kyoto", kyoto), "2026-12-08");
    assert.equal(await marketTimeZoneFor("p4test-unprofiled"), "UTC");
  } finally {
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, slug));
    invalidateMarketTimeZoneCache(slug);
  }
});

test("F7 multi-market list drops each event by its own zone", () => {
  const now = new Date("2026-12-07T16:30:00Z"); // Dec 8 JST, Dec 7 New York
  const cards = [
    { id: "kyoto", marketKey: "kyoto", firstDate: "2026-12-07", lastDate: "2026-12-07" },
    { id: "ny", marketKey: "p4test-ny", firstDate: "2026-12-07", lastDate: "2026-12-07" },
  ];
  const zones = new Map([["kyoto", "Asia/Tokyo"], ["p4test-ny", "America/New_York"]]);
  assert.deepEqual(orderUpcomingCards(cards, null, now, zones).map((c) => c.id), ["ny"]);
});

test("F7 two-word city invalidates by slug", async () => {
  const city = `New York P4 Test ${Date.now()}`;
  const citySlug = city.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  try {
    await db.insert(marketProfiles).values({ marketSlug: citySlug, city, country: "Testland", timeZone: "Asia/Tokyo", status: "building" });
    assert.equal(await marketTimeZoneFor(citySlug), "Asia/Tokyo");
    await db.update(marketProfiles).set({ timeZone: "America/New_York" }).where(eq(marketProfiles.marketSlug, citySlug));
    assert.equal(await marketTimeZoneFor(citySlug), "Asia/Tokyo");
    invalidateMarketViewCaches(city);
    assert.equal(await marketTimeZoneFor(citySlug), "America/New_York");
  } finally {
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, citySlug));
    invalidateMarketViewCaches(city);
  }
});
