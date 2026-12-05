/**
 * R975: Unsplash is allowed with credit fields; Commons stays the fallback; the two temples are unblocked.
 * Run: npx tsx --test shared/__tests__/city-events-photo-gate.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedOwnOrCommonsPhoto, unsplashAttributionComplete } from "../city-events";
import { BANNED_PHOTOS, STATIC_PHOTO_BLOCKED_PLACES, isBannedPhotoUrl } from "../banned-photos";

test("Unsplash and Commons pass; an unrelated host does not", () => {
  assert.equal(isAllowedOwnOrCommonsPhoto("https://images.unsplash.com/photo-1?w=600"), true);
  assert.equal(isAllowedOwnOrCommonsPhoto("https://upload.wikimedia.org/wikipedia/commons/a.jpg"), true);
  assert.equal(isAllowedOwnOrCommonsPhoto("https://example.test/a.jpg"), false);
});

test("Unsplash needs photographer, profile and download_location", () => {
  assert.equal(unsplashAttributionComplete(null), false);
  assert.equal(unsplashAttributionComplete({ photographer: "A" }), false);
  assert.equal(
    unsplashAttributionComplete({
      photographer: "A",
      profileUrl: "https://unsplash.com/@a",
      downloadLocation: "https://api.unsplash.com/photos/x/download",
    }),
    true,
  );
});

test("photo 1545569341 is blocked; other Unsplash photos are not", () => {
  // Direct instruction 2026-12-05 (R588): the Pontocho/Kiyomizu-dera photo must never render again.
  assert.equal(STATIC_PHOTO_BLOCKED_PLACES.length, 0, "no place is blocked by name");
  assert.deepEqual(BANNED_PHOTOS, [{ host: "unsplash", id: "1545569341", shows: "Kiyomizu-dera" }]);
  assert.equal(
    isBannedPhotoUrl("https://images.unsplash.com/photo-1545569341-9eb8b30979d9?auto=format&fit=crop&w=800&q=80"),
    true,
    "every size variant of the photo is caught",
  );
  assert.equal(isBannedPhotoUrl("photo-1545569341-9eb8b30979d9"), true, "the bare key is caught too");
  assert.equal(isBannedPhotoUrl("https://images.unsplash.com/photo-1637679105331-abc"), false, "a different photo is not");
});
