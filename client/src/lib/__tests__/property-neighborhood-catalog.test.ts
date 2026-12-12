/**
 * P0-7: a neighborhood catalog that could not be READ is not an empty catalog.
 *
 * Run with: npx tsx --test client/src/lib/__tests__/property-neighborhood-catalog.test.ts
 *
 * The reported state is the first proof: the fetch failed, so there was nothing to pick, the page
 * passed -1 for the catalog size, and "Next: Rooms" stayed disabled with no way out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NEIGHBORHOOD_LOAD_FAILED,
  NEIGHBORHOOD_LOAD_RETRY,
  neighborhoodAnswered,
  neighborhoodCatalogState,
} from "../property-neighborhood";

test("P0-7: the three catalog states are told apart", () => {
  assert.equal(neighborhoodCatalogState(false, false), "loading");
  assert.equal(neighborhoodCatalogState(true, false), "ready");
  assert.equal(neighborhoodCatalogState(false, true), "failed");
  // An error wins over a stale success: the page must not act on a list it could not refresh.
  assert.equal(neighborhoodCatalogState(true, true), "failed");
});

test("P0-7: the reported dead end", () => {
  // What the page used to compute: failed fetch, no pick, no escape offered, -1 passed in.
  assert.equal(neighborhoodAnswered("", false, -1), false, "this is the stuck state");
  // With the failure NAMED, the provider's own explicit answer gets them through.
  assert.equal(neighborhoodAnswered("", true, -1, true), true, "the unlisted escape works");
});

test("P0-7: a failure is never read as an empty catalog", () => {
  // Treating it as empty would silently file the property with no neighborhood - the opposite
  // error, and a quieter one.
  assert.equal(neighborhoodAnswered("", false, -1, true), false);
  assert.equal(neighborhoodAnswered("", false, 0, false), true, "a genuinely empty catalog IS an answer");
});

test("P0-7: a picked slug is an answer whatever the catalog did", () => {
  assert.equal(neighborhoodAnswered("gion", false, 12, false), true);
  assert.equal(neighborhoodAnswered("gion", false, -1, true), true);
  assert.equal(neighborhoodAnswered("   ", false, 12, false), false, "whitespace is not a pick");
});

test("P0-7: loading is still not an answer", () => {
  // Nothing should let the step continue while the read is in flight: the catalog may have rows.
  assert.equal(neighborhoodAnswered("", false, -1, false), false);
});

test("P0-7: the failure is said out loud, with a way to retry", () => {
  assert.match(NEIGHBORHOOD_LOAD_FAILED, /could not load/i);
  assert.doesNotMatch(NEIGHBORHOOD_LOAD_FAILED, /no neighborhood/i, "never claims the list is empty");
  assert.match(NEIGHBORHOOD_LOAD_RETRY, /try again/i);
  for (const line of [NEIGHBORHOOD_LOAD_FAILED, NEIGHBORHOOD_LOAD_RETRY]) {
    assert.doesNotMatch(line, /—/, "no em dash in new copy");
  }
});
