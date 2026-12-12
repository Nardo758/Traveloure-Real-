/**
 * Live QA, Dec 12 2026: three things a BOOKED stop got wrong on the board and in its sheet.
 *
 *   B1  the sheet drew no status badge at all, so a traveler who opened a booked stop could not
 *       tell it was booked, although the board card already tagged it;
 *   B2  the sheet's full-size photo wrapped `PhotoCreditLine`'s own <p> in another <p>, which is
 *       React's validateDOMNesting error (the credit's own side is pinned in
 *       components/details/__tests__/photo-credit-links.test.tsx);
 *   B3  on an undated plan a booked stop still showed a disabled "Book" and "Add dates to book."
 *
 * These are source-shape assertions, the same way `r3-facts.test.ts` pins PlanningSurface: the two
 * components need a board, a toast and a query client to render, and what went wrong here is which
 * branch exists, not what a mounted tree looks like.
 *
 * Run: npx tsx --test client/src/lib/__tests__/r3-booked-ui.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { STOP_STATE_LABEL, stopStateTagLabel } from "../r3-stop-state";

const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..");

/** Comments stripped: an assertion about code must not be satisfied by the prose describing it. */
function codeOf(relPath: string): string {
  return readFileSync(join(ROOT, relPath), "utf8")
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trim();
      return t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("{/*");
    })
    .join("\n");
}

const STOP_SHEET = "client/src/components/r3/StopSheet.tsx";
const DAYS_BOARD = "client/src/components/r3/DaysBoard.tsx";

test("B1 the sheet draws a status badge for a booked stop", () => {
  const code = codeOf(STOP_SHEET);
  assert.match(code, /state === "booked"/, "the sheet must branch on the booked state");
  assert.match(code, /data-testid="r3-sheet-state"/, "and give the badge a test id");
});

test("B1 the badge reads the shared label, so 'Booked' is never spelled twice", () => {
  const code = codeOf(STOP_SHEET);
  assert.match(code, /stopStateTagLabel\(state\)/, "the label comes from the one vocabulary");
  assert.doesNotMatch(code, /"Booked"/, "the sheet must not carry its own copy of the word");
  // And that shared label is the word the board shows.
  assert.equal(stopStateTagLabel("booked"), "Booked");
  assert.equal(STOP_STATE_LABEL.booked, "Booked");
});

test("B1 the badge reuses the sheet's own chip tokens, adding no colour of its own", () => {
  const code = codeOf(STOP_SHEET);
  const badge = code.slice(code.indexOf('data-testid="r3-sheet-state"') - 400, code.indexOf('data-testid="r3-sheet-state"'));
  assert.match(badge, /BOARD_TEXT/, "it states colour through the board token");
  assert.doesNotMatch(badge, /#[0-9a-fA-F]{3,8}\b/, "and introduces no hex literal");
});

test("B2 the full-size photo credit is not a paragraph inside a paragraph", () => {
  const code = codeOf(STOP_SHEET);
  const at = code.indexOf('data-testid="r3-photo-lightbox-credit"');
  assert.ok(at > 0, "the lightbox credit should still be there");
  const openingTag = code.slice(code.lastIndexOf("<", at), at);
  assert.match(openingTag, /^<div\b/, "the wrapper must not be a <p>: PhotoCreditLine renders its own");
});

test("B3 an undated plan does not ask a booked stop to add dates", () => {
  const code = codeOf(DAYS_BOARD);
  const at = code.indexOf('data-testid="r3-stop-book-reason"');
  assert.ok(at > 0, "the add-dates prompt should still be there for a stop that needs booking");
  const guard = code.slice(0, at);
  const lastBranch = guard.slice(guard.lastIndexOf("{noDates &&"));
  assert.match(lastBranch, /state !== "booked"/, "the prompt must be guarded on the booked state");
});

test("B3 the prompt still exists for a stop that is bookable and not booked", () => {
  const code = codeOf(DAYS_BOARD);
  assert.match(code, /noDates && r3StopIsBookable\(stop\) && state !== "booked"/, "the whole condition, in order");
  assert.match(code, /Add dates to book\./, "and the prompt's words are unchanged");
});
