/**
 * The two behaviours Claude's check asked to pin (Dec 10 2026):
 *
 *   B1  the bottom action bar stays put while the sheet scrolls: it is a SIBLING of the scrolling body, it carries
 *       `shrink-0`, and the body is the only scroller (`overflow-y-auto`) - so no scroll can move the bar.
 *   B2  the 390 carousel advances on a swipe, in both directions, and a tap (a short move) does not move it.
 *
 * B1 reads the source (the structure IS the behaviour, and there is no DOM library in this repo); B2 drives the real
 * pure function the gesture calls. No DOM, no network.
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-bar-and-swipe.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { swipeIndex } from "@/components/details/DetailsGallery";

const read = (p: string) => fs.readFileSync(p, "utf8");

test("B1 the bottom bar is a fixed sibling of the scrolling body", () => {
  const src = read("client/src/components/details/DetailsView.tsx");
  // The body is the one scroller.
  assert.match(src, /className="flex-1 overflow-x-hidden overflow-y-auto" data-testid="details-body"/);
  // The bar is a shrink-0 sibling with its own border, and it sits at the SAME indent as the body, i.e. one level
  // outside the scroller - so no scroll can move it.
  const lines = src.split("\n");
  const bodyIdx = lines.findIndex((l) => l.includes('data-testid="details-body"'));
  const barIdx = lines.findIndex((l) => l.includes('data-testid="details-actions-pinned"'));
  // The bar's own <div> starts a line or two above its testid attribute.
  let barStart = barIdx;
  while (barStart > 0 && !lines[barStart].trim().startsWith("<div")) barStart--;
  const barBlock = lines.slice(barStart, barIdx + 1).join("\n");
  const indent = (l: string) => l.match(/^\s*/)?.[0].length ?? 0;
  assert.ok(barBlock.includes("shrink-0"), "the bar never shrinks");
  assert.ok(barBlock.includes("border-t"), "the bar draws its own top edge");
  assert.equal(indent(lines[barStart]), indent(lines[bodyIdx]), "the bar is a sibling of the body, not a child of it");
});

test("B2 the 390 carousel advances on a swipe, both ways, and a tap does nothing", () => {
  // A leftward drag (finger moves left) goes to the NEXT photo.
  assert.equal(swipeIndex({ startX: 300, endX: 120, index: 0, count: 5 }), 1);
  // A rightward drag goes back, wrapping.
  assert.equal(swipeIndex({ startX: 120, endX: 300, index: 0, count: 5 }), 4);
  assert.equal(swipeIndex({ startX: 120, endX: 300, index: 2, count: 5 }), 1);
  // A short move is a tap: the index stays.
  assert.equal(swipeIndex({ startX: 200, endX: 210, index: 3, count: 5 }), 3);
  // One photo has nowhere to go.
  assert.equal(swipeIndex({ startX: 300, endX: 0, index: 0, count: 1 }), 0);
});
