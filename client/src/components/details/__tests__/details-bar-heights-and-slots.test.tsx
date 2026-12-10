/**
 * The two checks Claude's list asked for (Dec 10 2026):
 *
 *   C1  every bottom-bar control is 44px tall at 390: each one is built with `h-11` (Tailwind 2.75rem = 44px) as its
 *       base height, and only widens to `md:h-9` from 640 up - so no control is shorter than Add to plan on a phone.
 *   C2  at 1280 with 3+ photos the three slots hold three DIFFERENT photos: the large slot and the two others, no URL
 *       twice.
 *
 * C1 reads the one place the bar controls are built (DetailsActions) and the shipped height token; C2 renders the real
 * gallery to static markup and compares the three slot URLs. No DOM, no network.
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-bar-heights-and-slots.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailsGallery } from "@/components/details/DetailsGallery";

(globalThis as any).React = React;

const read = (p: string) => fs.readFileSync(p, "utf8");

test("C1 every bottom-bar control is 44px tall at 390", () => {
  // Tailwind: h-11 = 11 * 0.25rem = 2.75rem = 44px at the root font size.
  const tokens = read("client/src/lib/details.ts");
  const actions = read("client/src/components/details/DetailsActions.tsx");
  // The three bar controls, each in the one place it is built: Book (both looks) and Ask.
  assert.match(tokens, /DETAILS_BOOK_CLASS =\s*\n?\s*"inline-flex h-11[^"]*md:h-9"/);
  assert.match(tokens, /DETAILS_BOOK_LIVE_CLASS =\s*\n?\s*"inline-flex h-11[^"]*md:h-9"/);
  assert.match(actions, /h-11 w-full justify-center whitespace-nowrap md:h-9 md:w-auto/);
  // Each of those strings is 44px on a phone and only shortens from md: up.
  for (const cls of [
    tokens.match(/DETAILS_BOOK_CLASS =\s*\n?\s*"([^"]+)"/)?.[1] ?? "",
    tokens.match(/DETAILS_BOOK_LIVE_CLASS =\s*\n?\s*"([^"]+)"/)?.[1] ?? "",
    actions.match(/(h-11 w-full justify-center whitespace-nowrap md:h-9 md:w-auto)/)?.[1] ?? "",
  ]) {
    assert.ok(cls.includes("h-11"), `the control states 44px: ${cls}`);
    const short = Array.from(cls.matchAll(/h-(?:8|9|10)/g))
      .map((m) => ({ at: m.index ?? 0 }))
      .filter(({ at }) => cls.slice(Math.max(0, at - 3), at) !== "md:");
    assert.deepEqual(short, [], `no phone height below 44px in: ${cls}`);
  }
});

test("C2 at 1280 the three slots hold three different photos", () => {
  const photo = (n: number) => ({
    url: `https://upload.wikimedia.org/photo-${n}.jpg`,
    author: `Author ${n}`,
    licence: "CC BY-SA 4.0",
    source: "Wikimedia Commons",
    creditRequired: true,
  });
  const html = renderToStaticMarkup(
    <DetailsGallery photos={[photo(1), photo(2), photo(3), photo(4)]} index={0} onIndex={() => {}} title="Chion-in" failed={false} onFail={() => {}} wide />,
  );
  const srcs = Array.from(html.matchAll(/<img[^>]*src="([^"]+)"/g)).map((m) => m[1]);
  assert.equal(srcs.length >= 3, true, "three slots are drawn");
  const slots = srcs.slice(0, 3);
  assert.equal(new Set(slots).size, 3, "the three slots are different photos");
  // The slots are the first three photos in order.
  assert.deepEqual(slots, [photo(1).url, photo(2).url, photo(3).url]);
});
