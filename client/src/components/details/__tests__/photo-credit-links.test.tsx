/**
 * P5-7a (2026-12-05) and the Dec 10 modals board: the Details credit links like the tile credit — author → source page,
 * licence → licence page; no link when no URL is stored. One format per source, exact:
 *
 *   Commons   "Photo: {author} / {licence}, via Wikimedia Commons"
 *   Unsplash  "Photo by {name} on Unsplash"
 *   partner   "Image: {partner}" (a stored display line, shown as stored)
 *
 * Run: npx tsx --test client/src/components/details/__tests__/photo-credit-links.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { PhotoCreditLine } from "../PhotoCredit";
import type { DetailsPhoto } from "@/lib/details";

(globalThis as any).React = React;

const textOf = (html: string) => html.replace(/<[^>]+>/g, "");

test("a Commons credit links the author and the licence, and says exactly the approved words", () => {
  const photo: DetailsPhoto = {
    url: "https://upload.wikimedia.org/x.jpg",
    author: "Marco Almbauer",
    source: "Wikimedia Commons",
    licence: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Tenryu.jpg",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  };
  const html = renderToString(<PhotoCreditLine photo={photo} className="credit" />);
  assert.match(html, /data-testid="details-photo-credit"/);
  assert.match(
    html,
    /href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Tenryu\.jpg"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Marco Almbauer<\/a>/,
  );
  assert.match(html, /href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"[^>]*>CC BY-SA 4\.0<\/a>/);
  assert.equal(textOf(html), "Photo: Marco Almbauer / CC BY-SA 4.0, via Wikimedia Commons");
});

test("an Unsplash credit reads 'Photo by {name} on Unsplash' with the name and Unsplash linked", () => {
  const photo: DetailsPhoto = {
    url: "https://images.unsplash.com/photo-x",
    author: "Thien Nguyen",
    source: "Unsplash",
    licence: "Unsplash License",
    sourceUrl: "https://unsplash.com/photos/4kXzahbiiJc",
    licenceUrl: "https://unsplash.com/license",
  };
  const html = renderToString(<PhotoCreditLine photo={photo} />);
  assert.match(html, /href="https:\/\/unsplash\.com\/photos\/4kXzahbiiJc"[^>]*>Thien Nguyen<\/a>/);
  assert.match(html, /href="https:\/\/unsplash\.com\/license"[^>]*>Unsplash<\/a>/);
  assert.equal(textOf(html), "Photo by Thien Nguyen on Unsplash");
});

test("no stored URL means no link, and the words do not change", () => {
  const html = renderToString(
    <PhotoCreditLine photo={{ url: "u", author: "Aiko", source: "Wikimedia Commons", licence: "CC BY-SA 4.0" }} />,
  );
  assert.equal(html.includes("<a "), false);
  assert.equal(textOf(html), "Photo: Aiko / CC BY-SA 4.0, via Wikimedia Commons");
});

test("a partner's own feed image is its stored display line", () => {
  const html = renderToString(
    <PhotoCreditLine photo={{ url: "https://images.example.test/ryokan.jpg", display: "Image: Stay Partners", creditRequired: false }} />,
  );
  assert.equal(html.includes("<a "), false);
  assert.equal(textOf(html), "Image: Stay Partners");
});

test("a stored display line keeps its exact words and links author + licence in place", () => {
  const display = "Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons";
  const html = renderToString(
    <PhotoCreditLine
      photo={{
        url: "https://upload.wikimedia.org/x.jpg",
        display,
        author: "Smiley.toerist",
        source: "Wikimedia Commons",
        licence: "CC BY-SA 4.0",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:Backstreet.jpg",
        licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      }}
    />,
  );
  assert.equal(textOf(html), display);
  assert.match(html, /href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Backstreet\.jpg"[^>]*>Smiley\.toerist<\/a>/);
  assert.match(html, /href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"[^>]*>CC BY-SA 4\.0<\/a>/);
});
