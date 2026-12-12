/**
 * Leon's ruling (Nov 27 2026): a photo credit needs an AUTHOR and a LICENCE. A third-party row carrying only one of
 * them is dropped by `placePhotosFor`; our own rows need neither.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { photoRowCredited } from "../place-photos-credit";

test("[v31-photos] author AND licence, or the row is dropped", () => {
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "Aiko", licence: "CC BY-SA 4.0" }), true);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "Aiko", licence: null }), false);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: null, licence: "CC BY-SA 4.0" }), false);
  assert.equal(photoRowCredited({ source: "wikimedia", attribution: "  ", licence: "  " }), false);
  assert.equal(photoRowCredited({ source: "ours", attribution: null, licence: null }), true);
  console.log("[v31-photos] server rule: author+licence, ours exempt");
});

// No-DB lane: `place-photos.service.ts` imports `server/db.ts`, so this proof reads the service's source rather
// than importing it. Both Google deps are constant functions, so no env flag can change what they answer.
test("[v31-photos] Google Place Photo is hard-blocked regardless of flags", () => {
  const source = fs.readFileSync("server/services/place-photos.service.ts", "utf8");
  assert.match(source, /googleLive: async \(\) => null/);
  assert.match(source, /googleAllowed: async \(\) => false/);
  assert.match(source, /row\.source !== "google_live"/);
  assert.doesNotMatch(source, /googleLive: async \([^)]/, "googleLive takes no argument it could act on");
  console.log("[v31-photos] server rule: no Google photoUri can resolve");
});
