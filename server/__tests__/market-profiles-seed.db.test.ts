import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../db";
import { marketProfiles } from "@shared/schema";
import { MARKET_TIMEZONES } from "@shared/market-today";

test("market_profiles seeds: Kyoto live, the other seven building, zones match MARKET_TIMEZONES", async () => {
  const seedSlugs = ["kyoto", "goa", "mumbai", "jaipur", "edinburgh", "porto", "bogota", "cartagena"];
  const rows = (await db.select().from(marketProfiles)).filter((r) => seedSlugs.includes(r.marketSlug));
  assert.equal(rows.length, 8);
  assert.equal(rows.find((r) => r.marketSlug === "kyoto")?.status, "live");
  for (const row of rows) {
    assert.equal(row.status, row.marketSlug === "kyoto" ? "live" : "building", row.marketSlug);
    assert.equal(row.timeZone, MARKET_TIMEZONES[row.marketSlug], row.marketSlug);
  }
});
