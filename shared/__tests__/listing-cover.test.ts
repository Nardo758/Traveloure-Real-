/**
 * P0-1: what a cover value is, and what is only ever a read of one.
 *
 * Run with: npx tsx --test shared/__tests__/listing-cover.test.ts
 *
 * The whole defect was a confusion between a STORED reference and a DERIVED path, so these proofs
 * are about telling the two apart, including the near misses that must NOT be mistaken for the
 * derived path (a real URL that merely mentions the route, a path for a different resource).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LISTING_COVER_COPY,
  MANAGED_COVER_PREFIX,
  coverProxyPath,
  coverProxyServiceId,
  coverValueIsServerDerived,
  isManagedCoverRef,
} from "../listing-cover";

test("P0-1: the proxy path has one spelling, and it round trips to the listing id", () => {
  assert.equal(coverProxyPath("svc-1"), "/api/services/svc-1/cover-image");
  assert.equal(coverProxyServiceId(coverProxyPath("svc-1")), "svc-1");
});

test("P0-1: a stored managed reference is recognised, and is not the derived path", () => {
  const stored = `${MANAGED_COVER_PREFIX}covers/svc-1/abc.jpg`;
  assert.equal(isManagedCoverRef(stored), true);
  assert.equal(
    coverValueIsServerDerived(stored),
    false,
    "the stored reference is the value we KEEP; only the path handed to a client is refused",
  );
});

test("P0-1: an owner's pasted URL is storable", () => {
  for (const url of [
    "https://images.example.com/a.jpg",
    "http://example.com/x.png",
    "https://example.com/api/services/svc-1/cover-image.jpg",
  ]) {
    assert.equal(coverValueIsServerDerived(url), false, url);
  }
});

test("P0-1: an absolute URL that merely CONTAINS the proxy path is not the proxy path", () => {
  // The guard anchors on a leading slash. A third-party URL whose own path happens to look like
  // ours is the owner's content, and dropping it would be the mirror-image bug.
  assert.equal(coverValueIsServerDerived("https://cdn.example.com/api/services/svc-1/cover-image"), false);
});

test("P0-1: the derived path is refused for ANY listing, not just its own", () => {
  assert.equal(coverValueIsServerDerived("/api/services/other-listing/cover-image"), true);
  assert.equal(coverProxyServiceId("/api/services/other-listing/cover-image"), "other-listing");
});

test("P0-1: a cache buster on the derived path is still the derived path", () => {
  assert.equal(coverValueIsServerDerived("/api/services/svc-1/cover-image?v=2"), true);
  assert.equal(coverProxyServiceId("/api/services/svc-1/cover-image#x"), "svc-1");
});

test("P0-1: near misses are not the proxy path", () => {
  for (const value of [
    "/api/services/svc-1/cover-image/extra",
    "/api/services//cover-image",
    "/api/services/svc-1/gallery-image",
    "/api/service/svc-1/cover-image",
    "",
  ]) {
    assert.equal(coverValueIsServerDerived(value), false, JSON.stringify(value));
  }
});

test("P0-1: absence is not a cover value, and never throws", () => {
  for (const value of [null, undefined, 0, {}, [], true]) {
    assert.equal(coverValueIsServerDerived(value), false);
    assert.equal(isManagedCoverRef(value), false);
    assert.equal(coverProxyServiceId(value), null);
  }
});

test("P0-1: the hint tells the owner that saving KEEPS the photo", () => {
  // The field holds a value they did not type; the one thing they must not fear is that saving
  // destroys it, which is exactly what used to happen.
  assert.match(LISTING_COVER_COPY.managedCoverHint, /keeps it/i);
  assert.doesNotMatch(LISTING_COVER_COPY.managedCoverHint, /—/, "no em dash in new copy");
});
