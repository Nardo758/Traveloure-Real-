/**
 * Leon's ruling (Nov 27 2026): a photo credit needs an AUTHOR and a LICENCE. A third-party row carrying only one of
 * them is dropped by `placePhotosFor`; our own rows need neither.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { photoRowCredited } from "../place-photos-credit";
import { defaultPhotoDeps } from "../place-photos.service";

test("[v31-photos] author AND licence, or the row is dropped", () => {
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "Aiko", licence: "CC BY-SA 4.0" }), true);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "Aiko", licence: null }), false);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: null, licence: "CC BY-SA 4.0" }), false);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "  ", licence: "  " }), false);
  assert.equal(photoRowCredited({ source: "ours", attribution: null, licence: null }), true);
  console.log("[v31-photos] server rule: author+licence, ours exempt");
});

test("[v31-photos] Google Place Photo is hard-blocked regardless of flags", async () => {
  const saved = {
    cap: process.env.PLACE_PHOTOS_DAILY_CAP,
    facts: process.env.PLACE_FACTS_PLACES_ENABLED,
    key: process.env.GOOGLE_MAPS_API_KEY,
  };
  process.env.PLACE_PHOTOS_DAILY_CAP = "5";
  process.env.PLACE_FACTS_PLACES_ENABLED = "1";
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  try {
    assert.equal(await defaultPhotoDeps.googleAllowed(), false);
    assert.equal(await defaultPhotoDeps.googleLive({ lat: 35, lng: 135 } as any), null);
    const source = fs.readFileSync("server/services/place-photos.service.ts", "utf8");
    assert.match(source, /googleLive: async \(\) => null/);
    assert.match(source, /googleAllowed: async \(\) => false/);
    assert.match(source, /row\.source !== "google_live"/);
    console.log("[v31-photos] server rule: no Google photoUri can resolve");
  } finally {
    if (saved.cap === undefined) delete process.env.PLACE_PHOTOS_DAILY_CAP;
    else process.env.PLACE_PHOTOS_DAILY_CAP = saved.cap;
    if (saved.facts === undefined) delete process.env.PLACE_FACTS_PLACES_ENABLED;
    else process.env.PLACE_FACTS_PLACES_ENABLED = saved.facts;
    if (saved.key === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = saved.key;
  }
});
