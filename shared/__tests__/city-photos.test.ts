/**
 * Momentum rail photos (ledger `2026-11-30-momentum-unsplash`).
 *
 * M1  every entry is an images.unsplash.com URL and the momentum gate accepts it
 * M2  every entry has an author, the Unsplash License and an unsplash.com photo page
 * M3  the credit string is "Author / Unsplash" (accented/Japanese names included verbatim)
 * M4  all 21 rail cities resolve; an unknown city stays null and draws no photo (#2135)
 */
import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { CITY_PHOTOS, cityPhotoCredit, cityPhotoFor, citySlug } from "../city-photos";
import { isAllowedMomentumPhoto } from "../city-events";

const CITY_NAMES = [
  "Bali", "Bangkok", "Barcelona", "Cartagena", "Cape Town", "Edinburgh", "Goa", "Jaipur",
  "Lisbon", "London", "Marrakech", "Mumbai", "New York", "Kyoto", "Porto", "Paris",
  "Rome", "Sydney", "Bogotá", "Tokyo", "Dubai",
];

test("M1 every entry is an Unsplash image and the momentum gate accepts it", () => {
  assert.equal(Object.keys(CITY_PHOTOS).length, CITY_NAMES.length);
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.ok(photo.url.startsWith("https://images.unsplash.com/photo-"), `${slug}: host`);
    assert.equal(isAllowedMomentumPhoto(photo.url), true, `${slug}: momentum gate`);
    assert.match(photo.thumbnailUrl, /\?auto=format&fit=crop&w=640&q=80$/, `${slug}: thumb params`);
    assert.match(photo.url, /\?auto=format&fit=crop&w=1280&q=80$/, `${slug}: params`);
  }
});

test("M2 every entry has an author, the Unsplash License and a photo page", () => {
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.ok(photo.author.trim().length > 0, `${slug}: author`);
    assert.equal(photo.license, "Unsplash License", `${slug}: licence`);
    assert.match(photo.sourcePage, /^https:\/\/unsplash\.com\/photos\/[a-zA-Z0-9_-]+$/, `${slug}: page`);
  }
});

test("M3 the credit string is Author / Unsplash, names rendered verbatim", () => {
  for (const [slug, photo] of Object.entries(CITY_PHOTOS)) {
    assert.equal(cityPhotoCredit(photo), `${photo.author} / Unsplash`, slug);
  }
  const sample = { url: "", thumbnailUrl: "", sourcePage: "", author: "そらみみ", license: "Unsplash License" };
  assert.equal(cityPhotoCredit(sample), "そらみみ / Unsplash");
  assert.equal(cityPhotoCredit({ ...sample, author: "José Álvarez" }), "José Álvarez / Unsplash");
});

test("M4 all 21 rail cities resolve; unknown cities stay null", () => {
  assert.equal(citySlug("New York"), "new-york");
  assert.equal(citySlug("  Cape Town "), "cape-town");
  assert.equal(citySlug("Bogotá"), "bogota");
  for (const city of CITY_NAMES) assert.ok(cityPhotoFor(city), city);
  assert.equal(cityPhotoFor("Atlantis"), null);
  assert.equal(cityPhotoFor(""), null);
  assert.equal(cityPhotoFor(null), null);
  assert.equal(cityPhotoFor(undefined), null);
});

test("M5 migration 449 is UTF-8, names Bogotá with C3 A1, and has no mojibake", () => {
  const bytes = readFileSync("server/migrations/449_momentum_unsplash_photos.sql");
  assert.notEqual(bytes[0], 0xef, "no BOM");
  assert.equal(bytes.includes(Buffer.from("Bogotá", "utf8")), true, "Bogotá is C3 A1");
  assert.equal(bytes.includes(Buffer.from("\u00C3", "utf8")), false, "no mojibake");
  const line = bytes.toString("utf8").split("\n")[83];
  assert.equal(line, "  WHERE city_name = 'Bogotá';");
});

test("M6 migration 451 is UTF-8, no BOM, updates all 21 cities, and matches CITY_PHOTOS", () => {
  const bytes = readFileSync("server/migrations/451_momentum_city_tile_people.sql");
  assert.notEqual(bytes[0], 0xef, "no BOM");
  assert.equal(bytes.includes(Buffer.from("Bogotá", "utf8")), true, "Bogotá is C3 A1");
  assert.equal(bytes.includes(Buffer.from("\u00C3", "utf8")), false, "no mojibake");
  const text = bytes.toString("utf8");
  const blocks = text.split(/UPDATE travel_pulse_cities/).slice(1);
  const byCity = new Map<string, string>();
  for (const b of blocks) {
    const m = /WHERE city_name = '([^']+)';/.exec(b);
    if (m) byCity.set(m[1], b);
  }
  assert.equal(byCity.size, CITY_NAMES.length, "one statement per rail city");
  for (const cityName of CITY_NAMES) {
    const block = byCity.get(cityName);
    assert.ok(block, `${cityName}: migration statement`);
    const photo = cityPhotoFor(cityName);
    assert.ok(photo, `${cityName}: shared photo`);
    const base = photo!.url.split("?")[0];
    assert.ok(block!.includes(base), `${cityName}: migration carries the shared image URL`);
    assert.ok(block!.includes(photo!.thumbnailUrl.split("?")[0]), `${cityName}: thumbnail`);
  }
});
