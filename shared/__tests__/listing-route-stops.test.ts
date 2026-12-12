/**
 * P0-2: a route-stops save that was STAGED is not a save that was APPLIED.
 *
 * Run with: npx tsx --test shared/__tests__/listing-route-stops.test.ts
 *
 * Both outcomes are a 200, so the discriminator is the BODY. The proofs that matter are the two
 * that caused the data loss: a staged body must not read as applied, and its empty `routePoints`
 * must not read as "this listing has no stops".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROUTE_STOPS_COPY,
  ROUTE_STOPS_STAGED_KEY,
  routeStopsFromSaveResult,
  routeStopsReviewEnvelope,
  routeStopsWentToReview,
} from "../listing-route-stops";

test("P0-2: the envelope the route sends is the envelope the surface reads", () => {
  const body = { routePoints: [], editReview: routeStopsReviewEnvelope() };
  assert.equal(routeStopsWentToReview(body), true);
  assert.deepEqual(routeStopsReviewEnvelope().stagedKeys, [ROUTE_STOPS_STAGED_KEY]);
});

test("P0-2: an applied save does not read as staged", () => {
  assert.equal(routeStopsWentToReview({ routePoints: [{ id: "a", position: 1 }] }), false);
});

test("P0-2: a staged body's empty routePoints is NOT read as the live list", () => {
  // This is the data-loss step: the editor re-seeded from this array and erased the typed stops.
  const body = { routePoints: [], editReview: routeStopsReviewEnvelope() };
  assert.equal(routeStopsWentToReview(body), true, "the surface must branch BEFORE it reads rows");
  assert.deepEqual(routeStopsFromSaveResult(body, "routePoints"), []);
});

test("P0-2: rows absent from the body is null, not an empty list", () => {
  // "the body said nothing" and "the listing has no stops" are different facts.
  assert.equal(routeStopsFromSaveResult({}, "routePoints"), null);
  assert.equal(routeStopsFromSaveResult({ routePoints: null }, "routePoints"), null);
  assert.deepEqual(routeStopsFromSaveResult({ routePoints: [] }, "routePoints"), []);
});

test("P0-2: the pickup field is read on its own name", () => {
  const body = { pickupRoutePoints: [{ id: "p1" }] };
  assert.equal(routeStopsFromSaveResult(body, "routePoints"), null);
  assert.deepEqual(routeStopsFromSaveResult(body, "pickupRoutePoints"), [{ id: "p1" }]);
});

test("P0-2: a malformed or absent body never throws and never reads as staged", () => {
  for (const body of [null, undefined, "", 0, [], { editReview: null }, { editReview: "pending" }, { editReview: { status: "applied" } }]) {
    assert.equal(routeStopsWentToReview(body), false, JSON.stringify(body ?? null));
    assert.equal(routeStopsFromSaveResult(body, "routePoints"), null);
  }
});

test("P0-2: the status line for a staged route does not claim it is saved live", () => {
  assert.match(ROUTE_STOPS_COPY.reviewStatus, /review/i);
  assert.doesNotMatch(ROUTE_STOPS_COPY.reviewStatus, /autosaved/i);
  assert.match(ROUTE_STOPS_COPY.reviewFallback, /unchanged/i);
  for (const line of Object.values(ROUTE_STOPS_COPY)) {
    assert.doesNotMatch(line, /—/, "no em dash in new copy");
  }
});
