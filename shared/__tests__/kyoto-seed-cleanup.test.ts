/**
 * Row 300a — Kyoto seed cleanup.
 *
 *   C1  the removed phrases are detected, and the cleaned strings do not carry them
 *   C2  the seed files no longer contain those phrases on a Kyoto gem field
 *   C3  migration 421 writes the cleaned copy, the held Ginkaku-ji fact, and the
 *       remaining photo credits, and is data-only. The file does not carry an
 *       approval sentence.
 *   C4  the popular-cities seed and KYOTO_CANONICAL_GEMS equal the Ginkaku-ji
 *       fact migration 421 writes. The held sentences are imported, not copied.
 *
 * Run: npx tsx --test shared/__tests__/kyoto-seed-cleanup.test.ts shared/__tests__/kyoto-feed-cleanup.test.ts shared/__tests__/kyoto-gem-photos.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { composeGemFactLine } from "../gem-fact-line";
import { KYOTO_CANONICAL_GEMS } from "../kyoto-feed-cleanup";
import { kyotoGemPhoto } from "../kyoto-gem-photos";
import { kyotoRemovedPhrase, rewordKyotoBannedCopy, scanKyotoGemRemovedPhrases } from "../kyoto-gem-copy";
import {
  FUSHIMI_DAWN_DESCRIPTION,
  FUSHIMI_DAWN_DESCRIPTION_PRIOR,
  FUSHIMI_DAWN_WHY,
  FUSHIMI_DAWN_WHY_PRIOR,
  GINKAKU_ACCESS_SOURCE_URL,
  GINKAKU_ADMISSION_HELD,
  GINKAKU_ADMISSION_PRIOR,
  GINKAKU_AUTUMN_SOURCE_URL,
  GINKAKU_AUTUMN_VIEWING_HELD,
  GINKAKU_FACT_CHECKED_ON,
  GINKAKU_HOURS,
  GINKAKU_HOURS_PRIOR,
  KYOTO_COPY_FIXES,
  KYOTO_REMAINING_GEM_PHOTOS,
  PHILOSOPHER_DESCRIPTION,
  PHILOSOPHER_DESCRIPTION_PRIOR,
  PONTOCHO_WHY_PRIOR,
  PRE_DAWN_DESCRIPTION,
  PRE_DAWN_DESCRIPTION_PRIOR,
  PRE_DAWN_WHY,
  PRE_DAWN_WHY_PRIOR,
  YOSHIDA_SANSO_ADDRESS,
  YOSHIDA_SANSO_ADDRESS_PRIOR,
  kyotoRemainingGemPhoto,
} from "../kyoto-seed-cleanup";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const sql = read("server/migrations/421_kyoto_seed_cleanup.sql");
const sqlBody = sql
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

const SEED_FILES = [
  "server/seeds/popular-cities-content.seed.ts",
  "server/seeds/phase-4-kyoto-fill.seed.ts",
  "server/data/hidden-gems.json",
  "playwright/tests/fixtures/discover-location-kyoto.json",
];

test("C1 removed phrases are caught on the prior text and absent from the cleaned text", () => {
  const pairs: Array<[string, string | null]> = [
    [FUSHIMI_DAWN_DESCRIPTION_PRIOR, FUSHIMI_DAWN_DESCRIPTION],
    [FUSHIMI_DAWN_WHY_PRIOR, FUSHIMI_DAWN_WHY],
    [PHILOSOPHER_DESCRIPTION_PRIOR, PHILOSOPHER_DESCRIPTION],
    [PRE_DAWN_DESCRIPTION_PRIOR, PRE_DAWN_DESCRIPTION],
    [PRE_DAWN_WHY_PRIOR, PRE_DAWN_WHY],
    [PONTOCHO_WHY_PRIOR, null],
    [YOSHIDA_SANSO_ADDRESS_PRIOR, YOSHIDA_SANSO_ADDRESS],
    [GINKAKU_ADMISSION_PRIOR, GINKAKU_ADMISSION_HELD],
  ];
  for (const [prior, next] of pairs) {
    assert.ok(kyotoRemovedPhrase(prior), prior);
    assert.equal(kyotoRemovedPhrase(next), null, next ?? "(cleared)");
    assert.equal(rewordKyotoBannedCopy(prior), prior, "the approved-swap function does not rewrite these lines");
  }
  assert.equal(YOSHIDA_SANSO_ADDRESS, "59-1 Yoshida Shimooji-cho");
  assert.match(GINKAKU_ADMISSION_HELD, /elementary and junior high/);
  assert.equal(GINKAKU_AUTUMN_VIEWING_HELD, "Autumn viewing Nov 1 – Dec 5, 2026");
  assert.match(GINKAKU_AUTUMN_VIEWING_HELD, /Nov 1 – Dec 5, 2026/);
  assert.match(GINKAKU_HOURS, new RegExp(GINKAKU_AUTUMN_VIEWING_HELD.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(GINKAKU_HOURS.includes(GINKAKU_AUTUMN_SOURCE_URL), false);
  assert.equal(/https?:\/\//.test(GINKAKU_HOURS), false);
  const line = composeGemFactLine({
    hours: GINKAKU_HOURS,
    admission: GINKAKU_ADMISSION_HELD,
    sourceUrl: GINKAKU_ACCESS_SOURCE_URL,
    factCheckedOn: GINKAKU_FACT_CHECKED_ON,
  });
  assert.ok(line);
  assert.equal(line.checkedLabel, "31 Oct 2026");
  assert.equal(line.sourceUrl, GINKAKU_ACCESS_SOURCE_URL);
  assert.match(line.lead, /elementary and junior high ¥500/);
  assert.match(line.lead, /Autumn viewing Nov 1 – Dec 5, 2026/);
  assert.equal(/https?:\/\//.test(line.lead), false);
});

test("C2 Kyoto gem seed fields no longer carry a removed phrase", () => {
  const seed = read("server/seeds/popular-cities-content.seed.ts");
  for (const file of SEED_FILES) {
    assert.deepEqual(scanKyotoGemRemovedPhrases(read(file)), [], file);
  }
  for (const fix of KYOTO_COPY_FIXES) {
    assert.equal(seed.includes(fix.prior), false, fix.placeName);
  }
  for (const name of [
    "FUSHIMI_DAWN_DESCRIPTION",
    "FUSHIMI_DAWN_WHY",
    "PHILOSOPHER_DESCRIPTION",
    "PRE_DAWN_DESCRIPTION",
    "PRE_DAWN_WHY",
    "YOSHIDA_SANSO_ADDRESS",
  ]) {
    assert.match(seed, new RegExp(name));
  }
  assert.match(seed, /kyotoRemainingGemPhoto\(gem\.placeName\)/);
  assert.match(seed, /whyText === "" \? null : whyText/);
  assert.equal(seed.includes("photo-1569144157591"), false);
  assert.equal(seed.includes("photo-1564419320461"), false);
  assert.equal(seed.includes("photo-1492571350019"), false);
  // S5e (ledger `2026-11-28-photo-rule-g`): the pre-dawn row no longer carries its Unsplash file either. It had no
  // photographer page to credit, so it showed an uncredited stock photo; the row now falls to the no-photo state and a
  // Commons file comes in a later seed PR. The three replaced ids above stay gone.
  assert.equal(seed.includes("photo-1478436127897"), false);
  // Ledger 2026-11-28-kyoto-gem-commons-covers: the Sheet's credited Commons file replaces the uncredited one that
  // photo-rule-g removed, so the row is back to having a photo — a credited one this time.
  const preDawn = kyotoRemainingGemPhoto("Fushimi Inari Pre-Dawn Hike");
  assert.ok(preDawn);
  assert.match(preDawn.imageUrl, /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//);
  assert.match(preDawn.imageCredit, /^Ilya Grigorik \/ Wikimedia Commons, CC BY-SA 3\.0\. Source: https:\/\/commons\.wikimedia\.org\//);
});

const SQL_446 = read("server/migrations/446_kyoto_gem_photos.sql");

test("C3 migration 421 writes the cleanup and nothing else", () => {
  assert.match(sql, /HELD for Leon's comment/);
  assert.doesNotMatch(sql, /SQL approved/);
  const registry = read("server/migrations/migration-files.ts");
  const entryStart = registry.lastIndexOf("// 421 ");
  const entry = registry.slice(entryStart, registry.indexOf('"421_kyoto_seed_cleanup.sql"', entryStart) + '"421_kyoto_seed_cleanup.sql"'.length);
  // The entry is ONLY migration 421's comment and file name: a later migration's approval citation is
  // not this entry's.
  assert.match(entry, /"421_kyoto_seed_cleanup.sql"/);
  assert.doesNotMatch(entry, /SQL approved/);
  assert.doesNotMatch(sqlBody, /\bALTER\b/i);
  assert.doesNotMatch(sqlBody, /\bDELETE\b/i);
  assert.doesNotMatch(sqlBody, /\bINSERT\b/i);
  assert.doesNotMatch(sqlBody, /CHECK \(/);
  assert.doesNotMatch(sqlBody, /CREATE INDEX/i);
  for (const fix of KYOTO_COPY_FIXES) {
    assert.ok(sql.includes(fix.prior), fix.placeName);
    if (fix.next) assert.ok(sql.includes(fix.next), fix.placeName);
    else assert.match(sql, /SET why_locals_love_it = NULL/);
  }
  assert.ok(sql.includes(GINKAKU_HOURS));
  assert.ok(sql.includes(GINKAKU_ADMISSION_HELD));
  assert.ok(sql.includes(GINKAKU_ACCESS_SOURCE_URL));
  assert.ok(sql.includes(GINKAKU_FACT_CHECKED_ON));
  assert.ok(sql.includes("avoiding crowds"));
  for (const photo of KYOTO_REMAINING_GEM_PHOTOS) {
    assert.match(photo.sourcePageUrl, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, photo.placeName);
    assert.match(photo.licenseUrl, /^https:\/\/creativecommons\.org\//, photo.placeName);
    assert.ok(photo.imageCredit.includes(photo.sourcePageUrl), photo.placeName);
    assert.ok(photo.imageCredit.includes(photo.licenseUrl), photo.placeName);
    assert.ok(sql.includes(photo.imageUrl) || SQL_446.includes(photo.imageUrl), photo.placeName);
    assert.ok(sql.includes(photo.imageCredit) || SQL_446.includes(photo.imageCredit), photo.placeName);
    assert.ok(sql.includes(photo.placeName.replace(/'/g, "''")) || SQL_446.includes(photo.placeName.replace(/'/g, "''")), photo.placeName);
    for (const prior of photo.replacesUrls) assert.ok(sql.includes(prior) || SQL_446.includes(prior), photo.placeName);
    assert.equal(kyotoGemPhoto(photo.placeName), null, photo.placeName);
    assert.equal(kyotoRemainingGemPhoto(photo.placeName)?.imageUrl, photo.imageUrl);
  }
  // 421 wrote one statement per copy fix plus the rows the list had then. The one row this lane added
  // (Fushimi Inari Pre-Dawn Hike — ledger `2026-11-28-kyoto-gem-commons-covers`) is written by 446
  // instead, so 421's own count is fixed at 15 and stays that way. Pontocho now has its own cover in
  // the row's seed and migration 459, so it is no longer in this list.
  assert.equal(sqlBody.match(/UPDATE travel_pulse_hidden_gems/g)?.length, 15);
  for (const name of ["Fushimi Inari Pre-Dawn Hike"]) {
    const row = KYOTO_REMAINING_GEM_PHOTOS.find((r) => r.placeName === name);
    assert.ok(row, `${name} has a photo row`);
    assert.ok(SQL_446.includes(row!.imageUrl), `${name} is written by 446`);
  }
});

test("C4 the seed and the canonical Ginkaku-ji card equal migration 421", () => {
  const hoursExpr = "${GINKAKU_HOURS_PRIOR}. ${GINKAKU_AUTUMN_VIEWING_HELD}";
  const canonicalSrc = read("shared/kyoto-feed-cleanup.ts");
  const seed = read("server/seeds/popular-cities-content.seed.ts");
  for (const file of ["shared/kyoto-seed-cleanup.ts", "shared/kyoto-feed-cleanup.ts", "server/seeds/popular-cities-content.seed.ts"]) {
    assert.ok(read(file).includes(hoursExpr), file);
  }
  for (const name of [
    "GINKAKU_ADMISSION_HELD",
    "GINKAKU_AUTUMN_VIEWING_HELD",
    "GINKAKU_ACCESS_SOURCE_URL",
    "GINKAKU_FACT_CHECKED_ON",
  ]) {
    assert.match(seed, new RegExp(`\\b${name}\\b`), name);
    assert.match(canonicalSrc, new RegExp(`\\b${name}\\b`), name);
  }
  assert.equal(seed.includes(GINKAKU_ADMISSION_HELD), false);
  assert.equal(seed.includes(GINKAKU_AUTUMN_VIEWING_HELD), false);
  assert.equal(seed.includes(GINKAKU_ACCESS_SOURCE_URL), false);
  assert.equal(seed.includes(GINKAKU_AUTUMN_SOURCE_URL), false);
  assert.equal(seed.includes(GINKAKU_FACT_CHECKED_ON), false);
  assert.equal(seed.includes(GINKAKU_HOURS), false);
  assert.equal(canonicalSrc.includes(GINKAKU_ADMISSION_HELD), false);
  assert.equal(canonicalSrc.includes(GINKAKU_AUTUMN_VIEWING_HELD), false);
  assert.equal(canonicalSrc.includes(GINKAKU_ACCESS_SOURCE_URL), false);
  assert.equal(canonicalSrc.includes(GINKAKU_AUTUMN_SOURCE_URL), false);
  assert.equal(canonicalSrc.includes(GINKAKU_FACT_CHECKED_ON), false);
  assert.equal(canonicalSrc.includes(GINKAKU_HOURS), false);
  assert.match(seed, /admission: GINKAKU_ADMISSION_HELD/);
  assert.match(seed, /sourceUrl: GINKAKU_ACCESS_SOURCE_URL/);
  assert.match(seed, /factCheckedOn: GINKAKU_FACT_CHECKED_ON/);
  assert.match(canonicalSrc, /admission: GINKAKU_ADMISSION_HELD/);
  assert.match(canonicalSrc, /sourceUrl: GINKAKU_ACCESS_SOURCE_URL/);
  assert.match(canonicalSrc, /factCheckedOn: GINKAKU_FACT_CHECKED_ON/);

  const ginkaku = KYOTO_CANONICAL_GEMS.find((row) => row.placeName === "Ginkaku-ji");
  assert.ok(ginkaku);
  assert.equal(ginkaku.hours, GINKAKU_HOURS);
  assert.equal(ginkaku.admission, GINKAKU_ADMISSION_HELD);
  assert.equal(ginkaku.sourceUrl, GINKAKU_ACCESS_SOURCE_URL);
  assert.equal(ginkaku.factCheckedOn, GINKAKU_FACT_CHECKED_ON);
  assert.ok(ginkaku.hours.includes(GINKAKU_AUTUMN_VIEWING_HELD));
  assert.equal(ginkaku.hours.includes(GINKAKU_AUTUMN_SOURCE_URL), false);
  assert.equal(/https?:\/\//.test(ginkaku.hours), false);
  assert.ok(ginkaku.hours.startsWith(GINKAKU_HOURS_PRIOR));
  assert.ok(sql.includes(ginkaku.hours));
  assert.ok(sql.includes(ginkaku.admission));
  assert.ok(sql.includes(ginkaku.sourceUrl));
  assert.ok(sql.includes(ginkaku.factCheckedOn));
  assert.equal(seed.includes(ginkaku.hours), false);
  assert.equal(canonicalSrc.includes(ginkaku.hours), false);
});

test("C5 the Pontocho seed row carries Leon's 2026-12-05 Commons cover", () => {
  const seed = read("server/seeds/popular-cities-content.seed.ts");
  const migration = read("server/migrations/459_pontocho_photo.sql");
  const imageUrl =
    "https://upload.wikimedia.org/wikipedia/commons/7/7f/Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg";
  const credit =
    "Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons. Source: https://commons.wikimedia.org/wiki/File:Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg License: https://creativecommons.org/licenses/by-sa/4.0/";
  assert.ok(seed.includes(imageUrl), "the row stores the Commons file");
  assert.ok(seed.includes(credit), "the row stores the exact credit");
  assert.ok(seed.includes('placeName: "Pontocho Alley Stroll"'), "the seed row uses the new title");
  assert.ok(
    seed.includes("gem.imageCredit ? { imageUrl: gem.imageUrl, imageCredit: gem.imageCredit }"),
    "the existing-row patch sets the credit alongside the photo",
  );
  assert.ok(
    seed.includes(": gem.imageCredit ? { imageCredit: gem.imageCredit }"),
    "the insert keeps an explicitly stored credit",
  );
  // The migration writes the same two strings, matches the previous title in its WHERE, and renames
  // the row to the new title.
  assert.ok(migration.includes(imageUrl), "the migration carries the file");
  assert.ok(migration.includes(credit), "the migration carries the exact credit");
  assert.ok(migration.includes("WHERE lower(city) = 'kyoto'"), "the WHERE is scoped to Kyoto");
  assert.ok(migration.includes("place_name = 'Pontocho Alley Stroll'"), "the migration renames the row");
  // The old Kiyomizu-dera id is never used by the seed; only the banned-photo backstop names it.
  assert.equal(seed.includes("photo-1545569341"), false, "the banned photo is not seeded");
});
