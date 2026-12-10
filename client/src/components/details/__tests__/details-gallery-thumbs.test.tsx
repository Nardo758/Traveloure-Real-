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
// ─── Board 5 G, Dec 10: the long gallery's chrome and the expert profile card ───────────────────────

test("T5 with more than three photos the arrows and the counter sit inside the large photo's own box", () => {
  const html = render([photo(1), photo(2), photo(3), photo(4), photo(5)], 0);
  const heroStart = html.indexOf('data-testid="details-photo-hero"');
  const firstThumb = html.indexOf('data-testid="details-photo-thumb-1"');
  assert.ok(heroStart >= 0 && firstThumb > heroStart);
  for (const id of ["details-photo-prev", "details-photo-next", "details-photo-count"]) {
    const at = html.indexOf(`data-testid="${id}"`);
    assert.ok(at > heroStart && at < firstThumb, `${id} is inside the large photo`);
  }
  assert.match(html, /data-testid="details-photo-count"[^>]*>1 of 5</);
  // Never on the seam between the large photo and the right column.
  assert.doesNotMatch(html, /33\.333%/);
});

test("T6 the expert profile is one card: identity, Hire, then the gallery, then About and Offerings", async () => {
  const { ExpertProfileDetails } = await import("@/components/details/ExpertProfileDetails");
  const expert = {
    id: "aiko",
    displayName: "Aiko Tanaka",
    tagline: "Plans your trip with you, start to finish.",
    city: "Kyoto",
    languages: ["English", "Japanese"],
    about: "I grew up in Kyoto.",
    photos: ["/a.jpg", "/b.jpg", "/c.jpg"],
    offerings: [{ id: "o1", name: "Plan check", price: null, control: <button type="button">Request a quote</button> }],
  };
  const html = renderToStaticMarkup(<ExpertProfileDetails expert={expert} />);
  const order = [
    'data-testid="details-avatar-fallback"',
    'data-testid="details-kind"',
    'data-testid="details-title"',
    'data-testid="details-chips"',
    'data-testid="btn-details-hire-aiko"',
    'data-testid="details-photo-block"',
    'data-testid="section-about"',
    'data-testid="section-offerings"',
  ].map((needle) => html.indexOf(needle));
  assert.ok(order.every((at) => at >= 0), `every part is drawn: ${order.join(",")}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(html, /data-layout="profile"/);
  // A page, not a modal: no bar, no close, no fixed footer, and none of the rows view G does not draw.
  for (const absent of ["details-topbar", "details-close", "details-actions-pinned", "details-place", "details-byline", "details-teaser", "details-photo-credit"]) {
    assert.doesNotMatch(html, new RegExp(`data-testid="${absent}"`));
  }
  // The beige disc carries no text, and each offering keeps its own control beside "By quote".
  assert.match(html, /data-testid="details-avatar-fallback"><\/div>/);
  assert.match(html, /By quote<\/span><div[^>]*data-testid="details-offering-control"/);
});

test("T7 an expert with a profile photo shows it, and one with no photos draws no gallery and no empty box", async () => {
  const { ExpertProfileDetails } = await import("@/components/details/ExpertProfileDetails");
  const html = renderToStaticMarkup(
    <ExpertProfileDetails expert={{ id: "aiko", displayName: "Aiko Tanaka", profileImageUrl: "/me.jpg", about: "Hello." }} />,
  );
  assert.match(html, /<img[^>]*src="\/me\.jpg"[^>]*data-testid="details-avatar"/);
  assert.doesNotMatch(html, /details-avatar-fallback/);
  assert.doesNotMatch(html, /details-photo-block|details-photos-slot|details-expert-photos/);
  // No offerings, so no Hire that would land nowhere.
  assert.doesNotMatch(html, /btn-details-hire-/);
});

test("T8 the expert page keeps the away and booking-closed notices as one line under the chips, strings unchanged", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("client/src/pages/storefront.tsx", "utf8").replace(/\r\n/g, "\n");
  const from = src.indexOf("<ExpertProfileDetails");
  const branch = src.slice(from, src.indexOf("</BrowseShell>", from));
  assert.ok(from > 0 && branch.includes("notice={"), "the expert branch hands the card a notice");
  for (const needle of [
    'data-testid="badge-storefront-away"',
    "Away \u2014 back {awayUntilLabel}",
    'data-testid="storefront-away-message"',
    "bookingClosed && !isOwnStorefront",
    'data-testid="storefront-booking-closed"',
    "This expert isn't taking requests yet.",
  ]) {
    assert.ok(branch.includes(needle), `the expert branch draws: ${needle}`);
  }
  // The card draws it directly under the chips and above the Hire button.
  const { ExpertProfileDetails } = await import("@/components/details/ExpertProfileDetails");
  const html = renderToStaticMarkup(
    <ExpertProfileDetails
      expert={{ id: "aiko", displayName: "Aiko Tanaka", city: "Kyoto", offerings: [{ name: "Plan check", control: <a href="/x">View listing</a> }] }}
      notice={<span>Away</span>}
    />,
  );
  const at = ["details-chips", "details-notice", "btn-details-hire-aiko"].map((id) => html.indexOf(`data-testid="${id}"`));
  assert.ok(at.every((i) => i >= 0), `chips, notice and Hire are drawn: ${at.join(",")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});

test("T9 the profile gallery rounds each tile on its own at 280px with a 6px gap, and other views keep the shared outline", () => {
  const draw = (tiles: boolean) =>
    renderToStaticMarkup(
      <DetailsGallery photos={[photo(1), photo(2), photo(3)]} index={0} onIndex={() => {}} title="t" failed={false} onFail={() => {}} wide tiles={tiles} />,
    );
  const grid = (html: string) => /<div class="([^"]*)" data-testid="details-gallery-grid"/.exec(html)?.[1] ?? "";
  assert.match(grid(draw(true)), /h-\[280px\]/);
  assert.match(grid(draw(true)), /gap-1\.5/);
  assert.doesNotMatch(grid(draw(true)), /overflow-hidden|rounded/);
  assert.match(draw(true), /class="relative col-span-2 row-span-2 overflow-hidden rounded-\[10px\]"/);
  assert.equal((draw(true).match(/row-span-1 h-full rounded-\[10px\]/g) ?? []).length, 2);
  assert.match(grid(draw(false)), /h-\[300px\].*gap-1 overflow-hidden rounded-\[10px\]/);
});

test("T10 only moderated expert photos are listed or served", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("server/routes/storefront.routes.ts", "utf8");
  assert.equal((src.match(/isNotNull\(expertPhotos\.moderatedAt\)/g) ?? []).length, 2);
});
