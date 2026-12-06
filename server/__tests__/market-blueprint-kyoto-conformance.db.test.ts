/**
 * Market Builder P3 Kyoto conformance: read the live Kyoto payload through the app's own location
 * view and verify the P3 rules that exist today. Provenance is grandfathered for market rows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { locationViewService } from "../services/location-view.service";
import { hookProblem } from "@shared/market-blueprint";
import { RECRUIT_ANCHOR_COVERS } from "../../client/src/lib/recruit-anchor-covers";

test("Kyoto payload carries its zone, fallback and seven covers; hooks and areas conform", async () => {
  const view: any = await locationViewService.getLocationView("Kyoto", null, {});
  assert.equal(view.cityTimeZone, "Asia/Tokyo");
  assert.deepEqual(view.fallbackArea, { name: "Kyoto", slug: "more-in-kyoto", tagline: "More in Kyoto" });
  assert.equal(Object.keys(view.areaCovers ?? {}).length, 7);
  for (const [slug, cover] of Object.entries(RECRUIT_ANCHOR_COVERS)) {
    assert.deepEqual(view.areaCovers[slug], cover, `cover ${slug}`);
  }

  const forbidden = Object.keys(view.areaCovers ?? {}).concat(["Kyoto", "More in Kyoto"]);
  const items: any[] = [
    ...(view.gems?.data ?? []),
    ...(view.events?.data?.events ?? []),
  ];
  assert.ok(items.length > 0);
  for (const item of items) {
    if (typeof item.hook === "string") assert.equal(hookProblem(item.hook, forbidden), null, `hook ${item.placeName ?? item.title}`);
    const ownArea = item.neighborhood ?? item.areaName;
    assert.ok(ownArea || view.fallbackArea, `area or fallback for ${item.placeName ?? item.title}`);
  }

  const coverUrls = new Set(Object.values(view.areaCovers ?? {}).map((cover: any) => cover.url));
  for (const item of view.gems?.data ?? []) {
    if (item.imageUrl) assert.equal(coverUrls.has(item.imageUrl), false, "a recruit cover must not be a feed photo");
  }
});
