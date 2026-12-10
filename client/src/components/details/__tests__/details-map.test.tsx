/**
 * The Details map block's brain (owner ruling, Dec 10 2026): every state, from fixtures.
 *
 * The block itself is the existing planning renderer (`SceneMapLeaflet`, pins only), so what needs proving here is the
 * INPUT: which stored fields become a pin, when a record yields NO pin (so no block is drawn, never a placeholder), and
 * the two-pin case where an earlier located plan stop is known. No DOM, no leaflet, no network.
 *
 *   M1  a record's own coordinate pair is read, under every field name the app stores
 *   M2  a blurred or unset location yields null: no pin, no block
 *   M3  an out-of-range or (0,0) pair is refused
 *   M4  one pin is pin 1 (the board's single-pin block); two pins read 1 then 2 in plan order
 *   M5  the scene carries NO connector, NO anchor and NO area: pins only
 *   M6  the earlier stop is the nearest PRECEDING located stop, or null when the item leads the plan
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-map.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { asCoord, detailsMapPoint, detailsMapScene, earlierPlanStop, earlierStopFromRow } from "@/lib/details-map";

(globalThis as any).React = React;

test("M1 a record's own pair is read, under every name the app stores", () => {
  const cases: Array<[Record<string, unknown>, number, number]> = [
    [{ venueLat: 35.0055, venueLng: 135.782 }, 35.0055, 135.782],
    [{ lat: "35.0116", lng: "135.7681" }, 35.0116, 135.7681],
    [{ latitude: "35.0036", longitude: "135.7788" }, 35.0036, 135.7788],
    [{ location: { lat: 35.0142, lng: 135.7709 } }, 35.0142, 135.7709],
  ];
  for (const [record, lat, lng] of cases) {
    const point = detailsMapPoint(record, "x1", "Chion-in");
    assert.ok(point, `a point from ${JSON.stringify(record)}`);
    assert.equal(point!.lat, lat);
    assert.equal(point!.lng, lng);
    assert.equal(point!.id, "x1");
    assert.equal(point!.name, "Chion-in");
  }
});

test("M2 a blurred or unset location yields NO point, so no block is drawn", () => {
  assert.equal(detailsMapPoint({}, "x", "n"), null);
  assert.equal(detailsMapPoint({ lat: null, lng: null }, "x", "n"), null);
  assert.equal(detailsMapPoint({ lat: "", lng: "" }, "x", "n"), null);
  assert.equal(detailsMapPoint({ latitude: 35.1, longitude: null }, "x", "n"), null);
  // A deliberately blurred partner point is not a location (ruling 7): the row says so itself.
  assert.equal(detailsMapPoint({ latitude: 35.1, longitude: 135.7, locationApproximate: true }, "x", "n"), null);
  assert.equal(detailsMapPoint(null, "x", "n"), null);
});

test("M3 an out-of-range or (0,0) pair is refused, never pinned", () => {
  assert.equal(asCoord(91, 135), null);
  assert.equal(asCoord(35, 181), null);
  assert.equal(asCoord(0, 0), null);
  assert.equal(asCoord("nope", "135"), null);
  assert.deepEqual(asCoord("35.5", "135.5"), { lat: 35.5, lng: 135.5 });
});

test("M4 one pin is pin 1; two pins read 1 then 2 in plan order", () => {
  const item = { id: "e1", name: "Chion-in", lat: 35.0055, lng: 135.782 };
  const single = detailsMapScene({ item });
  assert.equal(single?.pins.length, 1);
  assert.equal(single?.pins[0].n, 1);
  assert.equal(single?.pins[0].id, "e1");

  const stop = { id: "s1", name: "Kodai-ji", lat: 34.9995, lng: 135.7808 };
  const two = detailsMapScene({ item, earlierStop: stop });
  assert.equal(two?.pins.length, 2);
  assert.deepEqual(two?.pins.map((p) => [p.n, p.id]), [[1, "s1"], [2, "e1"]]);
});

test("M5 the scene is pins only: no connector, no anchor, no areas", () => {
  const scene = detailsMapScene({ item: { id: "e1", name: "Chion-in", lat: 35.0055, lng: 135.782 } });
  assert.ok(scene);
  assert.deepEqual(scene!.connector, []);
  assert.equal(scene!.anchor, null);
  assert.deepEqual(scene!.areas, []);
  assert.deepEqual(scene!.browse, []);
});

test("M6 the earlier stop is the nearest PRECEDING located stop, or none", () => {
  const stops = [
    { id: "a", name: "A", lat: null, lng: null },
    { id: "b", name: "B", lat: 35, lng: 135 },
    { id: "c", name: "C", lat: null, lng: null },
    { id: "item", name: "Item", lat: 35.1, lng: 135.1 },
  ];
  assert.deepEqual(earlierPlanStop(stops, "item"), { id: "b", name: "B", lat: 35, lng: 135 });
  // Leading the plan: nothing before it draws.
  assert.equal(earlierPlanStop(stops, "a"), null);
  // Not in the plan at all: no second pin, no guessed one.
  assert.equal(earlierPlanStop(stops, "zz"), null);
  assert.equal(earlierPlanStop([], "item"), null);
});

test("M6 an item with no coordinates draws nothing even when a plan stop exists", () => {
  const scene = detailsMapScene({
    item: null,
    earlierStop: { id: "s1", name: "Kodai-ji", lat: 34.9995, lng: 135.7808 },
  });
  assert.equal(scene, null);
});

// ─── The second pin, resolved from the row the view already draws ───────────────────────────────────

test("M7 'From your last stop' resolves to a pin when the plan holds that stop, located", () => {
  const plan = [
    { id: "s1", name: "Kodai-ji", lat: 34.9995, lng: 135.7808 },
    { id: "s2", name: "Chion-in", lat: 35.0055, lng: 135.782 },
  ];
  // The row carries a NAME and minutes, never a coordinate: this is the link that was missing.
  assert.deepEqual(earlierStopFromRow({ lastStopName: "Kodai-ji" }, plan, "s2"), {
    id: "s1",
    name: "Kodai-ji",
    lat: 34.9995,
    lng: 135.7808,
  });
  // Case and padding never decide a match.
  assert.equal(earlierStopFromRow({ lastStopName: "  kodai-ji " }, plan, "s2")?.id, "s1");
});

test("M7 a row naming a stop the plan holds WITHOUT a point keeps one pin, never a guess", () => {
  const plan = [
    { id: "s1", name: "Kodai-ji", lat: null, lng: null },
    { id: "s2", name: "Chion-in", lat: 35.0055, lng: 135.782 },
  ];
  assert.equal(earlierStopFromRow({ lastStopName: "Kodai-ji" }, plan, "s2"), null);
});

test("M7 no plan, a stop the plan does not hold, or no row name all stay at one pin", () => {
  const plan = [{ id: "s2", name: "Chion-in", lat: 35.0055, lng: 135.782 }];
  assert.equal(earlierStopFromRow({ lastStopName: "Kodai-ji" }, null, "s2"), null);
  assert.equal(earlierStopFromRow({ lastStopName: "Kodai-ji" }, plan, "s2"), null);
  assert.equal(earlierStopFromRow({}, plan, "s2"), null);
  // A name the plan does not hold falls back to the nearest preceding located stop of the ITEM, if the item is in it.
  const two = [
    { id: "s1", name: "Kodai-ji", lat: 34.9995, lng: 135.7808 },
    { id: "s2", name: "Chion-in", lat: 35.0055, lng: 135.782 },
  ];
  assert.equal(earlierStopFromRow({ lastStopName: "Somewhere else" }, two, "s2")?.id, "s1");
});
