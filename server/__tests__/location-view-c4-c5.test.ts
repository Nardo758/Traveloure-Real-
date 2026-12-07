import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { areaCovers, marketProfiles } from "@shared/schema";
import { locationViewService, invalidateMarketViewCaches } from "../services/location-view.service";

const city = `P4 C4C5 ${Date.now()}`;
const slug = city.toLowerCase().replace(/[^a-z0-9]+/g, "-");

test("C4/C5 unapproved cover hidden, approved shown, cache reflects profile change", async () => {
  try {
    await db.insert(marketProfiles).values({ marketSlug: slug, city, country: "Testland", timeZone: "UTC", status: "building", fallbackAreaLabel: "Old fallback" });
    const [cover] = await db.insert(areaCovers).values({
      city, areaSlug: "test-area", url: "https://example.test/cover.jpg", author: "test", authorUrl: "https://example.test/a",
      sourceUrl: "https://example.test/s", licence: "CC0", licenceUrl: "https://example.test/l",
      creditAuthor: "test", creditPrefix: "", creditSeparator: "", creditLicence: "CC0", creditSuffix: "",
    }).returning();
    const first: any = await locationViewService.getLocationView(city, null, {});
    assert.deepEqual(first.areaCovers, {});
    assert.equal(first.fallbackArea.tagline, "Old fallback");
    assert.equal(first.cityTimeZone, "UTC");

    await db.update(areaCovers).set({ approvedBy: "test-user-id", approvedOn: "2026-12-07" }).where(eq(areaCovers.id, cover.id));
    await db.update(marketProfiles).set({ fallbackAreaLabel: "New fallback" }).where(eq(marketProfiles.marketSlug, slug));
    invalidateMarketViewCaches(city);
    const second: any = await locationViewService.getLocationView(city, null, {});
    assert.equal(second.areaCovers["test-area"]?.url, "https://example.test/cover.jpg");
    assert.equal(second.fallbackArea.tagline, "New fallback");
    const closed: any = await locationViewService.getLocationView("Bogota", null, {});
    assert.equal(closed.areaCovers, undefined, "closed market still gets the reduced view");
  } finally {
    await db.delete(areaCovers).where(eq(areaCovers.city, city));
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, slug));
    invalidateMarketViewCaches(city);
  }
});
