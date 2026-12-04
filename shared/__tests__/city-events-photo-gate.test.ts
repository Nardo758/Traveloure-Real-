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

test("Kiyomizu-dera and Kinkaku-ji are unblocked", () => {
  assert.equal(STATIC_PHOTO_BLOCKED_PLACES.length, 0);
  assert.equal(BANNED_PHOTOS.length, 0);
  assert.equal(isBannedPhotoUrl("https://images.unsplash.com/photo-1637679105331-abc"), false);
});
