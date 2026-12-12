/**
 * The two regressions the Dec 10 2026 rulings created, pinned here so they cannot come back.
 *
 *   D1  a gem's Details map is ONE pin: its own point, no second point, no line, and no view hands the map a second
 *       point any more (the "from your last stop" leg was the one that added pin 2).
 *   D2  /api/place-photos for an item that is NOT Kibune Shrine returns no Kibune rows: the harness answers the bare
 *       endpoint with an empty list and keeps the rows under Kibune's OWN key, so a gem is never handed another
 *       place's photos.
 *
 * Source read with fs for the fixture table (it is a browser entry point, not importable in a node test); the scene is
 * built by the real module. No DOM, no network.
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-map-single-pin.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { detailsMapPoint, detailsMapScene } from "@/lib/details-map";

const read = (p: string) => fs.readFileSync(p, "utf8");
const VIEWS = ["EventDetails", "GemDetails", "ServiceDetails", "SupplyDetails"];

test("D1 a gem's Details map is exactly one pin: its own, no second point and no line", () => {
  const gem = { id: "gem-kibune", placeName: "Kibune Shrine", lat: 35.1155, lng: 135.7622 };
  const item = detailsMapPoint(gem, gem.id, gem.placeName);
  assert.ok(item, "the gem's stored point is read");
  const scene = detailsMapScene({ item });
  assert.ok(scene);
  assert.equal(scene.pins.length, 1, "one pin, never two");
  assert.equal(scene.pins[0].n, null, "a single pin shows no number");
  assert.deepEqual(scene.pins[0].id, "gem-kibune");
  assert.deepEqual(scene.connector, [], "no route line between pins");
  assert.equal(scene.anchor, null);

  // And no view can hand the map a second point: the prop is gone from all four.
  for (const view of VIEWS) {
    const src = read(`client/src/components/details/${view}.tsx`);
    assert.equal(/earlierStop/.test(src), false, `${view} passes no second point`);
    assert.match(src, /<DetailsMap item=\{mapPoint\} testId="details-map-/, `${view} hands the map its own pin only`);
  }
});

test("D2 /api/place-photos for another item returns no Kibune rows", () => {
  const src = read("client/src/dev/details-gallery.tsx");
  // The bare endpoint (any key the fixture table does not name) is empty.
  assert.match(src, /"\/api\/place-photos": \{ photos: \[\] \}/);
  // Exactly one populated place-photos entry, and it is Kibune's own key.
  const entries = Array.from(src.matchAll(/"\/api\/place-photos[^"]*":/g)).map((m) => m[0]);
  // Exactly the named items, in source order, and no wildcard entry: any other key falls to the empty list above.
  assert.deepEqual(entries, [
    '"/api/place-photos":',
    '"/api/place-photos/place-five":',
    '"/api/place-photos/place-kibune":',
  ]);
  // The harness fetches a parameterised key AS that key, so an unknown item asks a path with no rows behind it.
  assert.match(src, /const joined = tail\.length \? `\$\{head\}\/\$\{tail\.join\("\/"\)\}` : head;/);
  // The fixture rows are labelled fixtures: no real Commons byline rides on a repo photo.
  assert.equal(/author: "Marco Almbauer"/.test(src), false);
  assert.equal(/source: "Wikimedia Commons"/.test(src), false);
});
