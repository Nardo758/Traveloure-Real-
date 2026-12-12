/**
 * P5-7b (2026-12-05): a category/affiliate recommendation tile draws only when a real product,
 * offer or link exists for the city. A bare category is filtered before composition.
 *
 * Run: npx tsx --test client/src/lib/__tests__/recommendation-products.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recommendationHasRealProduct, realRecommendationCandidates } from "../recommendation-products";

const category = {
  offeringId: "aff_activities",
  categoryKey: "aff_activities",
  displayName: "Adventure Activity",
  tagline: "Hike, dive, climb — the active option.",
  sourceType: "affiliate",
};

test("P5-7b a bare category candidate has no product", () => {
  assert.equal(recommendationHasRealProduct(category), false);
  assert.equal(recommendationHasRealProduct(null), false);
  assert.equal(recommendationHasRealProduct({}), false);
});

test("P5-7b a real product, offer or link keeps the tile", () => {
  assert.equal(
    recommendationHasRealProduct({ ...category, bookable: { serviceId: "svc-1", serviceName: "Real", price: 20 } }),
    true,
    "an approved listing",
  );
  assert.equal(recommendationHasRealProduct({ ...category, productId: "prod-1" }), true, "a product id");
  assert.equal(recommendationHasRealProduct({ ...category, listingId: "listing-1" }), true, "a listing id");
  assert.equal(recommendationHasRealProduct({ ...category, url: "https://partner.example/x" }), true, "a link");
});

test("P5-7b the filter keeps the engine's order and drops only empty categories", () => {
  const withProduct = { ...category, displayName: "Real Product", bookable: { serviceId: "svc-1" } };
  const withLink = { ...category, displayName: "Linked Offer", url: "https://partner.example/y" };
  const kept = realRecommendationCandidates([category, withProduct, withLink]);
  assert.deepEqual(kept.map((c) => c.displayName), ["Real Product", "Linked Offer"]);
});

test("P5-7b the city page filters before composition", () => {
  const page = readFileSync("client/src/pages/discover-location.tsx", "utf8");
  assert.match(page, /realRecommendationCandidates\(discoverySlotResult\.candidates\)/);
});
