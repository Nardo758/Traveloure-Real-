/**
 * Market Builder P3 drift test: the markdown blueprint remains the human source; the module is the
 * enforced copy. A pinned excerpt removed from a COPY must fail; the real doc must carry every pin.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  AREA_RULES,
  CONTAINER_SIZES,
  DETAILS_ACTION_ORDER,
  HOOK_RULES,
  MARKET_BLUEPRINT_VERSION,
  marketBlueprintHash,
} from "../market-blueprint";
import { TILE_HOOK_MAX } from "../tile-hook";

const DOC = path.resolve(process.cwd(), "docs/design/bento-tile-blueprint.md");
const PINS = [
  "| A | 2 columns by 2 rows |",
  "2 lines at most with a photo, 3 lines without",
  'event date uses the event city\'s own timezone: ongoing "Now until Dec 13"',
  "Recruit ads use their own area cover and never borrow a place's photo",
  "Ask an expert, Book / Get tickets, Save, Share, Official site.",
];

function verifyDoc(text: string) {
  for (const pin of PINS) assert.ok(text.includes(pin), `blueprint excerpt missing: ${pin}`);
}

test("the real blueprint doc carries every pinned excerpt and the module matches", () => {
  const text = fs.readFileSync(DOC, "utf8");
  verifyDoc(text);
  assert.deepEqual(CONTAINER_SIZES.A, { columns: 2, rows: 2 });
  assert.deepEqual(CONTAINER_SIZES.S, { columns: 1, rows: 1 });
  assert.deepEqual(CONTAINER_SIZES.W, { columns: 2, rows: 1 });
  assert.deepEqual(CONTAINER_SIZES.F, { columns: 4, rows: 1 });
  assert.deepEqual(CONTAINER_SIZES.P, { columns: 1, rows: 1 });
  assert.equal(HOOK_RULES.maxChars, TILE_HOOK_MAX);
  assert.equal(DETAILS_ACTION_ORDER.at(-1), "official");
  assert.equal(AREA_RULES.recruitCoverNeverBorrowed, true);
  assert.equal(MARKET_BLUEPRINT_VERSION, "2026-12-06.1");
  assert.match(marketBlueprintHash(), /^[0-9a-f]{8}$/);
});

test("the content blueprint doc carries its pinned excerpts", () => {
  const content = fs.readFileSync(path.resolve(process.cwd(), "docs/design/market-content-blueprint.md"), "utf8");
  for (const pin of [
    "| `traveloure` | First-party",
    "| `lookup` | Google Places, Eventbrite, similar |",
    "A pointer only",
    "No migration in this project writes those rows.",
  ]) assert.ok(content.includes(pin), `content excerpt missing: ${pin}`);
});

test("removing a pinned excerpt from a copy makes the drift check fail", () => {
  const original = fs.readFileSync(DOC, "utf8");
  const copy = original.replace(PINS[3], "removed");
  assert.notEqual(copy, original);
  assert.throws(() => verifyDoc(copy), /blueprint excerpt missing/);
});
