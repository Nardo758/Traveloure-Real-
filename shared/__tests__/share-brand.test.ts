/**
 * P1-8: the share-card and OG brand rule, as a rule.
 *
 * Run with: npx tsx --test shared/__tests__/share-brand.test.ts
 *
 * The guard (`scripts/check-share-brand.cjs`) holds what a grep can see; this holds the runtime
 * half, including the line that is easiest to get wrong - a credited Unsplash photo is allowed and
 * the random Unsplash endpoint is not.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BRAND_LOGO_MONO_SVG_PATH,
  BRAND_LOGO_SVG_PATH,
  BRAND_OG_IMAGE_PATH,
  FORBIDDEN_SHARE_IMAGE_SOURCES,
  licensedPhotoCredited,
  shareImageOrBrand,
  shareImageSourceForbidden,
} from "../share-brand";

test("P1-8: a stock or placeholder generator is forbidden", () => {
  for (const url of [
    "https://picsum.photos/seed/travel-cover/1200/630",
    "https://picsum.photos/seed/kyoto/1600/900",
    "https://placehold.co/1200x630",
    "https://via.placeholder.com/600",
    "https://placekitten.com/400/300",
    "https://loremflickr.com/320/240",
  ]) {
    assert.equal(shareImageSourceForbidden(url), true, url);
  }
});

test("P1-8: a Google image is forbidden", () => {
  for (const url of [
    "https://lh3.googleusercontent.com/p/AF1QipABC",
    "https://maps.googleapis.com/maps/api/place/photo?maxwidth=800",
    "https://maps.googleapis.com/maps/api/staticmap?center=35,135",
    "https://streetviewpixels-pa.googleapis.com/v1/thumbnail",
  ]) {
    assert.equal(shareImageSourceForbidden(url), true, url);
  }
});

test("P1-8: a CREDITED Unsplash photo is allowed, and the random endpoint is not", () => {
  // The distinction is the whole of rule 2: a specific photo has a photographer to credit, and
  // `source.unsplash.com` returns something different on every request with nobody to name.
  assert.equal(shareImageSourceForbidden("https://images.unsplash.com/photo-1234?w=1200"), false);
  assert.equal(shareImageSourceForbidden("https://source.unsplash.com/1600x900/?kyoto"), true);
});

test("P1-8: Wikimedia and a local expert's own upload are allowed", () => {
  assert.equal(shareImageSourceForbidden("https://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto.jpg"), false);
  assert.equal(shareImageSourceForbidden("/api/services/svc-1/cover-image"), false);
});

test("P1-8: the brand assets are allowed, and are the committed files", () => {
  assert.equal(shareImageSourceForbidden(BRAND_OG_IMAGE_PATH), false);
  assert.equal(BRAND_OG_IMAGE_PATH, "/og-cover.png");
  assert.equal(BRAND_LOGO_SVG_PATH, "/traveloure-logo.svg", "the real SVG mark, never a re-drawn one");
  assert.equal(BRAND_LOGO_MONO_SVG_PATH, "/traveloure-logo-mono.svg");
});

test("P1-8: the check is case-blind and survives a query string", () => {
  assert.equal(shareImageSourceForbidden("https://PICSUM.photos/seed/x/1/1"), true);
  assert.equal(shareImageSourceForbidden("https://picsum.photos/seed/x/1/1?v=2#frag"), true);
});

test("P1-8: absence is not a forbidden source, and nothing throws", () => {
  for (const value of [null, undefined, "", 0, {}, [], true]) {
    assert.equal(shareImageSourceForbidden(value), false);
  }
});

test("P1-8: a forbidden image is REPLACED by the brand cover, never passed through", () => {
  assert.equal(shareImageOrBrand("https://picsum.photos/seed/x/1/1"), BRAND_OG_IMAGE_PATH);
  assert.equal(
    shareImageOrBrand("https://picsum.photos/seed/x/1/1", "https://www.traveloure.com"),
    "https://www.traveloure.com/og-cover.png",
  );
  // An allowed image is handed back exactly as given, origin untouched.
  assert.equal(shareImageOrBrand("https://images.unsplash.com/photo-1", "https://x"), "https://images.unsplash.com/photo-1");
});

test("P1-8: absence falls back to the brand cover rather than an empty src", () => {
  assert.equal(shareImageOrBrand(null), BRAND_OG_IMAGE_PATH);
  assert.equal(shareImageOrBrand(""), BRAND_OG_IMAGE_PATH);
});

test("P1-8: a licensed photo without its credit is not admissible", () => {
  assert.equal(licensedPhotoCredited({ authorName: "A Photographer", authorUrl: "https://unsplash.com/@a" }), true);
  for (const photo of [
    { authorName: "A Photographer" },
    { authorUrl: "https://unsplash.com/@a" },
    { authorName: "   ", authorUrl: "https://unsplash.com/@a" },
    { authorName: "A", authorUrl: "  " },
    {},
    null,
    undefined,
  ]) {
    assert.equal(licensedPhotoCredited(photo as never), false, JSON.stringify(photo ?? null));
  }
});

test("P1-8: the forbidden list is lower-cased, so the substring check cannot miss", () => {
  for (const source of FORBIDDEN_SHARE_IMAGE_SOURCES) {
    assert.equal(source, source.toLowerCase(), source);
  }
  assert.ok(FORBIDDEN_SHARE_IMAGE_SOURCES.length >= 10, "the list is the real one, not a stub");
});
