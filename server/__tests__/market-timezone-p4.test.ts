import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketProfiles } from "@shared/schema";
import { invalidateMarketTimeZoneCache, marketTimeZoneFor } from "../services/market-timezone.service";
import { eventDayInMarket } from "../services/guest-item-source.service";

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
