/**
 * D2 (design pass 2026-12-05): the one default-city resolver.
 *
 * Run: npx tsx --test shared/__tests__/default-city.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultCitySlug } from "../ticker";

test("today's settings (beta kyoto, nothing live) resolve to kyoto", () => {
  assert.equal(defaultCitySlug({ launch: null, live: [], beta: ["kyoto"], dates: {} }), "kyoto");
  assert.equal(defaultCitySlug({ launch: null, live: [], beta: ["porto", "goa"], dates: {} }), "goa", "OPERATING_MARKETS order decides");
});

test("a live market wins over beta and the marquee", () => {
  assert.equal(defaultCitySlug({ launch: "kyoto", live: ["porto"], beta: ["kyoto"], dates: {} }), "porto");
});

test("the marquee is step 3, kyoto step 4", () => {
  assert.equal(defaultCitySlug({ launch: "goa", live: [], beta: [], dates: {} }), "goa");
  assert.equal(defaultCitySlug({ launch: null, live: [], beta: [], dates: {} }), "kyoto");
});
