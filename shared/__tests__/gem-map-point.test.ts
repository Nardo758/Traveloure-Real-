/**
 * A gem's map point (owner ruling, Dec 10 2026): the gem Details draws the pins-only map, so the gem list carries the
 * point. Every state, from fixtures. Pure - no DB, no network.
 *
 *   G1  a stored decimal pair (string or number) becomes a point
 *   G2  a blank or missing pair yields null: no point, so the Details draws no map block
 *   G3  an out-of-range pair or (0, 0) is refused, never pinned
 *   G4  the gem TEASER key set is untouched: the point is added by the list read, not by widening the ruled projection
 *
 * Run: npx tsx --test shared/__tests__/gem-map-point.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gemMapPoint } from "../gem-map-point";
import { GEM_TEASER_KEYS } from "../gem-teaser";

test("G1 a stored decimal pair becomes a point, whatever shape it arrives in", () => {
  assert.deepEqual(gemMapPoint({ latitude: "35.0055000", longitude: "135.7820000" }), { lat: 35.0055, lng: 135.782 });
  assert.deepEqual(gemMapPoint({ latitude: 34.9995, longitude: 135.7808 }), { lat: 34.9995, lng: 135.7808 });
});

test("G2 a blank or missing pair yields NO point, so no block is drawn", () => {
  assert.equal(gemMapPoint({}), null);
  assert.equal(gemMapPoint(null), null);
  assert.equal(gemMapPoint({ latitude: null, longitude: null }), null);
  assert.equal(gemMapPoint({ latitude: "", longitude: "135.78" }), null);
  assert.equal(gemMapPoint({ latitude: "35.00", longitude: "   " }), null);
  assert.equal(gemMapPoint({ latitude: "not a number", longitude: "135.78" }), null);
});

test("G3 an out-of-range pair or (0, 0) is refused, never pinned", () => {
  assert.equal(gemMapPoint({ latitude: "91", longitude: "135" }), null);
  assert.equal(gemMapPoint({ latitude: "35", longitude: "181" }), null);
  assert.equal(gemMapPoint({ latitude: "0", longitude: "0" }), null);
});

test("G4 the teaser key set is unchanged: the point is a list field, not a widened projection", () => {
  assert.equal((GEM_TEASER_KEYS as readonly string[]).includes("lat"), false);
  assert.equal((GEM_TEASER_KEYS as readonly string[]).includes("lng"), false);
  assert.equal((GEM_TEASER_KEYS as readonly string[]).includes("latitude"), false);
});
