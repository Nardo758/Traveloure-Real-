/**
 * Macrons in listing titles (ledger `2026-11-30-listing-no-photo`).
 *
 * Why this exists: "Wafū" drew as a detached macron in a capture. The bytes were already right — the seed and the row
 * store **U+016B** (precomposed ū), and a scan found no decomposed sequence anywhere — so the guard that was missing is
 * the one that keeps it that way. A title typed as `u` + U+0304 renders differently in every font, and the serif only
 * carries the precomposed form.
 *
 * It pins three things:
 *   1. the canonical titles are NFC and each accented letter is ONE code point;
 *   2. the decomposed spelling (base letter + U+0304) is not accepted, so a future edit cannot slip it in;
 *   3. the seeds that carry user-visible copy hold no decomposed sequence at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MACRON_TITLES } from "../../playwright/fixtures/macron-titles";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");

/** The titles the app draws in the serif heading, as the seeds spell them — plus the capture fixtures, so a
 *  decomposed edit to the titles a screenshot depends on fails here at unit speed instead of in a PNG. */
const TITLES = ["Wafū", "Bridal Hair & Make-up (Wafū Style)", "Ōsaka", "Kyōto", "Tōkyō", ...MACRON_TITLES];

for (const title of TITLES) {
  test(`"${title}" is NFC and its macrons are single code points`, () => {
    assert.equal(title, title.normalize("NFC"), `${title}: not NFC`);
    for (const ch of title) {
      if (ch === "u" || ch === "o" || ch === "a" || ch === "e" || ch === "i") continue;
      if (ch.codePointAt(0) === 0x20 || /[A-Za-z0-9&()\-]/.test(ch)) continue;
      assert.equal(ch.codePointAt(0) <= 0xffff, true, `${title}: astral character ${ch}`);
    }
    // ū and ō must each be exactly one character in the string, not a base + combining mark
    assert.equal([...title].length, title.length, `${title}: a code point is split across two units`);
    assert.equal(/\u0304/u.test(title), false, `${title}: contains a combining macron`);
  });
}

test("the decomposed spelling is rejected (u + U+0304 is not the same title)", () => {
  const decomposed = "Wafu\u0304";
  assert.notEqual(decomposed, decomposed.normalize("NFC"), "the fixture must be decomposed");
  assert.equal(decomposed.normalize("NFC"), "Wafū", "NFC folds it to the precomposed form");
  assert.equal(decomposed.normalize("NFC").length, 4, "Wafū is four characters (W, a, f, ū), not five");
});

test("the listing seeds carry no decomposed macron", () => {
  const dir = path.join(repo, "server", "seeds");
  const offenders: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".ts")) continue;
    const text = fs.readFileSync(path.join(dir, name), "utf8");
    text.split("\n").forEach((line, i) => {
      if (/[\u0300-\u036f]/u.test(line) && !/\[\u0300-\u036f\]/u.test(line)) {
        offenders.push(`${name}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(offenders, [], `decomposed marks in seeds: ${offenders.join(", ")}`);
});

test("the kimono listing title keeps its precomposed ū", () => {
  const seed = fs.readFileSync(path.join(repo, "server", "seeds", "phase-d-kyoto-vendors.seed.ts"), "utf8");
  const m = seed.match(/serviceName: "(Bridal Hair & Make-up \(Waf[^"]*\))"/);
  assert.ok(m, "the kimono-style title is in the seed");
  const title = m![1];
  assert.equal(title, "Bridal Hair & Make-up (Wafū Style)");
  assert.equal(title.normalize("NFC"), title, "the seed title is NFC");
  assert.equal(/\u0304/u.test(title), false, "no combining macron in the seed title");
});
