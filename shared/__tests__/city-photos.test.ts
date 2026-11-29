/**
 * Momentum rail photos (ledger `2026-11-29-momentum-commons`).
 *
 * M1  every entry is an allowed Commons original — `isAllowedOwnOrCommonsPhoto` passes, the host is
 *     `upload.wikimedia.org`, and nothing here is an Unsplash address
 * M2  every entry has an author, a licence and a Commons file page, and the licence is CC0 / public domain /
 *     CC BY / CC BY-SA — never NC, ND or fair use
 * M3  the credit string is "Author / Wikimedia Commons, Licence"
 * M4  a city with no entry resolves to null no matter what it is called, so the tile draws no photo — there is
 *     no Unsplash fallback (the API sends `imageUrl: null` for those cities)
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  CITY_PHOTOS,
  cityPhotoCredit,
  cityPhotoFor,
  citySlug,
} from "../city-photos";
import { isAllowedOwnOrCommonsPhoto } from "../city-events";

const ALLOWED_LICENSE = /^(cc0|public domain|pd|cc by(-sa)? [0-9.]+|cc by(-sa)?)$/i;

test("M1 every entry is an allowed Commons original and none is Unsplash", () => {
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.ok(photo.url.startsWith("https://upload.wikimedia.org/"), `${slug}: host`);
    assert.equal(isAllowedOwnOrCommonsPhoto(photo.url), true, `${slug}: the rail's gate`);
    assert.equal(/unsplash/i.test(photo.url), false, `${slug}: no Unsplash`);
    assert.equal(/images\.unsplash\.com/.test(photo.url), false, `${slug}: no Unsplash host`);
  }
});

test("M2 every entry has an author, a licence and a Commons file page, with an allowed licence", () => {
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.ok(photo.author.trim().length > 0, `${slug}: author`);
    assert.ok(photo.license.trim().length > 0, `${slug}: licence`);
    assert.match(photo.sourcePage, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, `${slug}: file page`);
    assert.match(photo.license, ALLOWED_LICENSE, `${slug}: licence is CC0/PD/CC BY/CC BY-SA`);
    assert.equal(/\b(nc|nd)\b/i.test(photo.license), false, `${slug}: no NC or ND`);
  }
});

test("M3 the credit string is the gem card's format", () => {
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.equal(cityPhotoCredit(photo), `${photo.author} / Wikimedia Commons, ${photo.license}`, slug);
  }
});

test("M4 a city with no entry resolves to no photo — never a fallback", () => {
  assert.equal(citySlug("New York"), "new-york");
  assert.equal(citySlug("  Cape Town "), "cape-town");
  assert.equal(cityPhotoFor("Atlantis"), null);
  assert.equal(cityPhotoFor(""), null);
  assert.equal(cityPhotoFor(null), null);
  assert.equal(cityPhotoFor(undefined), null);
  // Cities with no verified cover (Claude review 1 rejected every candidate): null, never an Unsplash address.
  // Tokyo and Dubai are the follow-up lane; the rail renders them as no-photo tiles and migration 448 clears
  // their stored URLs.
  assert.ok(cityPhotoFor("Tokyo"), "Tokyo has a verified cover since ledger 2026-11-30-city-photo-tokyo-dubai");
  assert.equal(cityPhotoFor("Dubai"), null, "Dubai still has no verified daytime exterior cover");
});
