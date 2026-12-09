import { test } from "node:test";
import assert from "node:assert/strict";
import { assignArea } from "../services/market-builder/s4-area";

const centroids = [
  { slug: "shibuya", lat: 35.0, lng: 139.0, radiusKm: 2 },
  { slug: "shinjuku", lat: 35.7, lng: 139.7, radiusKm: 2 },
];

test("S4 inside radius matches, outside falls back, no coords falls back, tie is ambiguous", () => {
  assert.equal(assignArea({ lat: 35.001, lng: 139.001 }, centroids, "tokyo").areaSlug, "shibuya");
  assert.equal(assignArea({ lat: 36.5, lng: 140.5 }, centroids, "tokyo").match, "unmatched");
  assert.equal(assignArea({ lat: null, lng: null }, centroids, "tokyo").areaSlug, "more-in-tokyo");
  assert.equal(assignArea({ lat: 0, lng: 1 }, [{ slug: "a", lat: 0, lng: 0, radiusKm: 500 }, { slug: "b", lat: 0, lng: 2, radiusKm: 500 }], "tokyo").match, "ambiguous");
});
