import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketProfiles } from "@shared/schema";
import { partnerCalendarToday } from "../services/partner-calendar.service";

test("partner calendar uses the profile-first non-Kyoto zone; Kyoto unchanged", async () => {
  const slug = `p4test-partner-${Date.now()}`;
  try {
    await db.insert(marketProfiles).values({ marketSlug: slug, city: "P4 Partner City", country: "Testland", timeZone: "America/New_York", status: "building" });
    const now = new Date("2026-12-07T02:00:00Z");
    assert.equal(await partnerCalendarToday(slug, now), "2026-12-06");
    assert.equal(await partnerCalendarToday("kyoto", now), "2026-12-07");
  } finally {
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, slug));
  }
});
