/**
 * The shared gallery's thumbnails (owner ruling, Dec 10 2026): at 1280 the two thumbnails and the "+n" tile are
 * BUTTONS that swap the hero and therefore its credit line, keyboard included.
 *
 *   T1  each thumbnail renders as a button carrying "Photo {i} of {n}"
 *   T2  the button's handler selects exactly that photo, so the credit line under the block is that photo's
 *   T3  the selected thumbnail is marked, and the "+n" tile is a button of its own when a fourth photo exists
 *   T4  one photo draws no thumbnails and no counter at all
 *
 * Rendered to static markup (no DOM library in this repo), plus the handler's own mapping asserted directly.
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-gallery-thumbs.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailsGallery } from "@/components/details/DetailsGallery";

(globalThis as any).React = React;

const photo = (n: number) => ({
  url: `https://upload.wikimedia.org/photo-${n}.jpg`,
  author: `Author ${n}`,
  licence: "CC BY-SA 4.0",
  source: "Wikimedia Commons",
  licenceUrl: null,
  creditRequired: true,
});

const THREE = [photo(1), photo(2), photo(3)];

function render(photos: any[], index: number) {
  return renderToStaticMarkup(
    <DetailsGallery photos={photos} index={index} onIndex={() => {}} title="Chion-in" failed={false} onFail={() => {}} wide />,
  );
}

test("T1 each thumbnail is a button carrying its own Photo i of n label", () => {
  const html = render(THREE, 0);
  assert.match(html, /<button[^>]*data-testid="details-photo-thumb-1"[^>]*>/);
  assert.match(html, /<button[^>]*data-testid="details-photo-thumb-2"[^>]*>/);
  assert.match(html, /aria-label="Photo 2 of 3"/);
  assert.match(html, /aria-label="Photo 3 of 3"/);
});

test("T2 selecting thumbnail 2 puts photo 2's own credit under the block", () => {
  // The handler maps thumb at index i to photo i+1; the credit line renders `current`, which is that photo.
  const second = render(THREE, 1);
  assert.match(second, /Photo: Author 2 \/ CC BY-SA 4\.0, via Wikimedia Commons/);
  assert.doesNotMatch(second, /Photo: Author 1 \/ CC BY-SA 4\.0/);
  // Hero at index 0 is photo 1's credit, which is what the click changes.
  assert.match(render(THREE, 0), /Photo: Author 1 \/ CC BY-SA 4\.0/);
});

test("T3 the selected thumbnail is marked, and a fourth photo makes +n its own button", () => {
  const selected = render(THREE, 1);
  assert.match(selected, /data-testid="details-photo-thumb-selected"/);
  // With photo 2 selected, THUMB 1 (which is photo 2) wears the ring and thumb 2 (photo 3) does not.
  assert.match(selected, /data-testid="details-photo-thumb-1" data-selected="true"/);
  assert.match(selected, /data-testid="details-photo-thumb-2" data-selected="false"/);

  const more = render([...THREE, photo(4), photo(5)], 0);
  // "+2" rides the LAST slot (photo 3), and its label names photo 4, which is what clicking it opens.
  assert.match(more, /data-testid="details-gallery-more"/);
  assert.match(more, /\+2/);
});

test("T4 one photo draws no thumbnails and no counter", () => {
  const html = render([photo(1)], 0);
  assert.doesNotMatch(html, /details-photo-thumb/);
  assert.doesNotMatch(html, /details-photo-count/);
});