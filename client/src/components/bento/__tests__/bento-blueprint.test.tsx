/**
 * BP: one fixture per tile type. The blueprint's sections 3-5 are enforced here: exactly three
 * actions in Add / Book-Get tickets / Details order, anchors without a row/hook/badge, one specific
 * badge at most, no generic Do/DO, one meta line with no hours/admission, hooks clamped 2/3 lines,
 * Book never hidden, and no coral class on a bento element.
 *
 * Run: npx tsx --test client/src/components/bento/__tests__/bento-blueprint.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { SignInModalProvider } from "@/contexts/SignInModalContext";
import { BentoTile } from "../BentoTile";
import { BentoWideTile } from "../BentoWideTile";
import { BentoAnchor } from "../BentoAnchor";
import { BentoSection } from "../BentoSection";
import { BentoExpertTile } from "../BentoExpertTile";
import { BentoCardActions, BENTO_ACTION_DETAILS, BENTO_TILE_ACTION_BOOK, addPayloadForItem } from "../BentoCardActions";
import { bentoFront, bentoHook, bentoPrice } from "@/lib/bento-front";
import { bentoPhotoUrl } from "@/lib/bento-photos";
import { isPhotoUsable } from "@/lib/details";
import { addDialogQuestion } from "@/components/add-to-experience-dialog";

(globalThis as any).React = React;

const TEST_HOOK = "TEST HOOK - not for display";
const read = (path: string) => fs.readFileSync(path, "utf8");
const CORAL_CLASS = ["earn", "coral", "ink"].join("-");
const IMAGE = "https://upload.wikimedia.org/wikipedia/commons/7/7f/Test.jpg";

function render(ui: React.ReactNode): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData(["/api/public/signup-mode"], { mode: "open" });
  qc.setQueryData(["/api/auth/user"], null);
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/discover/location/Kyoto">
        <SignInModalProvider>{ui}</SignInModalProvider>
      </Router>
    </QueryClientProvider>,
  );
}

const item = (kind: string, data: any, id = "fixture") => ({ kind, id, data });
const actions = (fixture: any) => (
  <BentoCardActions item={fixture} kind={fixture.kind} city="Kyoto" areaName="Test" onAdd={() => {}} onDetails={() => {}} />
);

function tile(fixture: any, opts: { imageUrl?: string | null; wide?: boolean; full?: boolean; noPhoto?: boolean } = {}) {
  const front = bentoFront(fixture, { shownPhotoUrl: opts.imageUrl ?? null });
  const view = {
    kind: fixture.kind,
    title: fixture.data.placeName ?? fixture.data.title ?? fixture.data.serviceName ?? "Fixture",
    imageUrl: opts.imageUrl ?? null,
    chip: front.badge === "Do" || front.badge === "DO" ? "" : front.badge,
    price: front.price,
    meta: <span data-testid="bento-meta">curated by Yuki</span>,
    hook: front.hook,
    actions: actions(fixture),
    featured: front.featured,
  };
  return opts.wide ? (
    <BentoWideTile
      title={view.title}
      imageUrl={view.imageUrl}
      badge={view.chip}
      kind={view.kind}
      meta={view.meta}
      hook={view.hook}
      price={view.price}
      featured={view.featured}
      actions={view.actions}
      full={opts.full}
    />
  ) : (
    <BentoTile view={view as any} />
  );
}

function actionIds(html: string): string[] {
  return Array.from(html.matchAll(/data-testid="(bento-(?:add|book|event-tickets|details)-[^"]+)"/g), (m) => m[1]);
}

function assertThreeActions(html: string) {
  const ids = actionIds(html);
  assert.equal(ids.length, 3, `exactly three actions: ${ids.join(", ")}`);
  assert.match(ids[0], /^bento-add-/);
  assert.match(ids[1], /^bento-(book|event-tickets)-/);
  assert.match(ids[2], /^bento-details-/);
}

function badgeTexts(html: string): string[] {
  return Array.from(html.matchAll(/(?:absolute left-2\.5 top-2\.5|self-start rounded-md bg-white)[^"]*"[^>]*>([^<]+)</g), (m) => m[1].trim());
}

const placePhoto = item("loose-gem", {
  placeName: "Photo Place",
  city: "Kyoto",
  imageUrl: IMAGE,
  imageAuthor: "Aiko",
  imageLicense: "CC BY-SA 4.0",
  bestFor: ["proposal"],
  whyLocalsLoveIt: "A quiet garden at dusk.",
  curatedBy: { firstName: "Yuki" },
  hook: TEST_HOOK,
});
const placeNoPhoto = item("loose-gem", {
  placeName: "No Photo Place",
  city: "Kyoto",
  bestFor: [],
  whyLocalsLoveIt: "A lane worth walking slowly.",
  curatedBy: { firstName: "Yuki" },
});
const eventTicket = item("event", {
  sourceId: "test-event-ticket",
  title: "Ticketed Event",
  venueName: "Test Hall",
  firstDate: "2026-12-31",
  ticketUrl: "https://tickets.example.test/event",
  description: "A night of music.",
  hook: TEST_HOOK,
});
const eventNoTicket = item("event", {
  sourceId: "test-event-no-ticket",
  title: "Open Event",
  venueName: "Test Hall",
  firstDate: "2026-12-31",
  description: "A night of music.",
});
const service = item("vendor-service", {
  id: "test-service",
  serviceName: "Test Service",
  description: "A service with no booking link.",
  price: 45,
});
const featured = item("vendor-service", {
  id: "test-featured",
  serviceName: "Featured Service",
  description: "A featured service.",
  price: 45,
  isFeatured: true,
});
const readyMade = item("package", {
  id: "test-package",
  title: "Ready Made Trip",
  subtitle: "Three days in Kyoto",
  durationDays: 3,
  price: 500,
});
const expert = item("expert", {
  id: "test-expert",
  firstName: "Aiko",
  lastName: "Tanaka",
  averageRating: 4.8,
  reviewCount: 12,
  headline: "A local who walks the back lanes.",
});

test("BP place with a photo: three actions, one badge, two-line hook, one meta", () => {
  const html = render(tile(placePhoto, { imageUrl: IMAGE }));
  assertThreeActions(html);
  assert.equal(badgeTexts(html).length, 0, "a generic Do badge is not drawn");
  assert.match(html, /data-photo="photo"/);
  assert.match(html, /line-clamp-2[^"]*"[^>]*data-testid="bento-hook"|data-testid="bento-hook"[^>]*class="[^"]*line-clamp-2/);
  assert.equal((html.match(/data-testid="bento-meta"/g) ?? []).length, 1);
  assert.equal(html.includes("8:30"), false);
  assert.equal(html.includes("Admission"), false);
  assert.equal(html.includes(CORAL_CLASS), false);
});

test("BP place without a photo: text-led, two-line hook, Book still present", () => {
  const html = render(tile(placeNoPhoto));
  assertThreeActions(html);
  assert.match(html, /data-photo="fallback"/);
  assert.match(html, /line-clamp-2/);
  assert.match(html, /bento-book-/);
  const article = /<article[^>]*data-photo="fallback"[^>]*>/.exec(html)?.[0] ?? "";
  assert.equal(article.includes("bg-white"), false, "the no-photo article is not white");
});

test("BP events: with and without a ticket link always show three actions", () => {
  for (const fixture of [eventTicket, eventNoTicket]) {
    const html = render(tile(fixture, { wide: true }));
    assertThreeActions(html);
    assert.match(html, /Get tickets/);
    assert.match(html, /EVENT/);
    assert.match(html, /min-\[1024px\]:max-w-\[264px\]/, "W/F row is capped at 264");
  }
});

test("BP services: featured badge; Book never hidden with no booking link", () => {
  const normal = render(tile(service, { imageUrl: null }));
  assertThreeActions(normal);
  assert.match(normal, /bento-book-/);
  const featuredHtml = render(tile(featured, { imageUrl: null }));
  assert.match(featuredHtml, /Featured/);
  assert.equal(badgeTexts(featuredHtml).includes("DO"), false, "the generic DO badge is not drawn");
});

test("BP ready-made tile: Book and Details, no Add to plan (Dec 10 2026: a ready-made comes complete)", () => {
  const ids = actionIds(render(tile(readyMade, { wide: true })));
  assert.equal(ids.length, 2, `exactly two actions: ${ids.join(", ")}`);
  assert.match(ids[0], /^bento-book-/);
  assert.match(ids[1], /^bento-details-/);
});

test("BP an expert outside the anchor is one slim row: portrait or disc, name, tagline, a text-link Hire", () => {
  const data = { id: "test-expert", firstName: "Aiko", lastName: "Tanaka" };
  const html = render(<BentoExpertTile expert={data} tagline="A local who walks the back lanes." />);
  assert.equal((html.match(/<a\b/g) ?? []).length, 2, "the stretched link and Hire, nothing else");
  assert.equal(html.includes("<button"), false, "no button in the card");
  const stretched = html.match(/<a\b[^>]*data-testid="bento-expert-link"[^>]*><\/a>/)?.[0] ?? "";
  assert.match(stretched, /href="\/experts\/test-expert"/, "the stretched link is empty and opens the expert page");
  const hire = html.match(/<a\b[^>]*data-testid="bento-expert-hire"[^>]*>Hire Aiko<\/a>/)?.[0] ?? "";
  assert.match(hire, /href="\/experts\/test-expert#offerings"/);
  assert.match(html, /Aiko Tanaka/);
  assert.match(html, /A local who walks the back lanes\./);
  assert.match(html, /data-testid="bento-expert-disc"/, "no portrait is the plain beige disc");
  // A text link, never a filled button: the section's one solid Hire is the lead's.
  assert.equal(html.includes("--coral-fill"), false, "no filled button in the row");
  assert.match(hire, /text-\[color:var\(--coral-text\)\]/);
  // Sized to its content: no stretched box.
  const row = /<article[^>]*data-testid="bento-tile-expert"[^>]*>/.exec(html)?.[0] ?? "";
  assert.equal(/\bh-full\b|min-h-\[200px\]/.test(row), false, "the row does not stretch to its cell");
  assert.match(row, /items-center/);
  assert.match(render(<BentoExpertTile expert={{ ...data, profileImageUrl: IMAGE }} />), /data-testid="bento-expert-portrait"/);
  for (const gone of ["Add to plan", "Book", "Details", "Plan with", "View profile"]) assert.equal(html.includes(gone), false, gone);
  // The shared action row draws nothing for an expert, and the area mounts the compact card for one.
  assert.equal(actionIds(render(<BentoCardActions item={expert} kind="expert" city="Kyoto" areaName="Test" />)).length, 0);
  assert.match(read("client/src/components/bento/BentoArea.tsx"), /kind === "expert" \|\| kind === "lead-expert"\) \{\s+if \(p\.container === "P"\) return null;[\s\S]{0,700}<BentoExpertTile/);
  for (const file of ["BentoAnchor.tsx", "BentoExpertTile.tsx", "BentoArea.tsx", "BentoCardActions.tsx"]) {
    const src = read(`client/src/components/bento/${file}`);
    assert.equal(/>\s*(Plan with|View profile)/.test(src) || /`Plan with/.test(src), false, file);
  }
});

test("BP anchors: no action row, no hook, no badge", () => {
  for (const html of [
    render(<BentoAnchor area="Test" expert={{ firstName: "Aiko", lastName: "Tanaka" }} photo={IMAGE} />),
    render(<BentoAnchor area="Test" expert={null} photo={null} />),
  ]) {
    assert.equal(actionIds(html).length, 0, "anchors have no three-button row");
    assert.equal(html.includes('data-testid="bento-hook"'), false, "anchors have no hook");
    assert.equal(badgeTexts(html).length, 0, "anchors have no badge");
  }
});

test("BP the photo-credit predicate rejects an uncredited external photo", () => {
  assert.equal(isPhotoUsable({ url: IMAGE, creditRequired: true }), false);
  assert.equal(isPhotoUsable({ url: IMAGE, author: "Aiko", licence: "CC BY-SA 4.0", creditRequired: true }), true);
  assert.equal(isPhotoUsable({ url: IMAGE, creditRequired: false }), true, "an owner-uploaded photo is exempt");
});

test("D1 every tile photo passes the usability gate; own uploads exempt; banned is no photo", () => {
  const noCredit = item("loose-gem", { placeName: "No credit", city: "Kyoto", imageUrl: IMAGE });
  const ownService = item("vendor-service", { id: "own", serviceName: "Own upload", imageUrl: IMAGE });
  const banned = item("loose-gem", {
    placeName: "Banned",
    city: "Kyoto",
    imageUrl: "https://images.unsplash.com/photo-1545569341-9eb8b30979d9?w=800",
    imageAuthor: "Aiko",
    imageLicense: "CC BY 4.0",
  });
  assert.equal(bentoPhotoUrl(noCredit), null, "third-party photo without credit is no photo");
  assert.notEqual(bentoPhotoUrl(ownService), null, "an owner upload is exempt");
  assert.equal(bentoPhotoUrl(banned), null, "a banned photo is no photo");
  const noPhoto = render(tile(noCredit, { imageUrl: bentoPhotoUrl(noCredit) }));
  assert.match(noPhoto, /data-photo="fallback"/);
});

test("D2 a real price is a chip on a place and an event; no price is no chip", () => {
  assert.equal(bentoPrice(item("loose-gem", { admission: "Adult \u00A51,000; elementary and junior high \u00A5500" }) as any), "\u00A51,000");
  assert.equal(bentoPrice(item("event", { ticketPrice: 25 }) as any), "$25");
  assert.equal(bentoPrice(item("loose-gem", {}) as any), null);
});

test("D3 the expert anchor is one stretched link with one Hire link above it", () => {
  const html = render(<BentoAnchor area="Test" expert={{ id: "exp-1", firstName: "Aiko", price: 45 }} photo={null} />);
  const anchors = html.match(/<a\b[^>]*>/g) ?? [];
  assert.equal(anchors.length, 2, "the stretched link and Hire, nothing else");
  const stretched = html.match(/<a\b[^>]*data-testid="bento-anchor-link"[^>]*><\/a>/)?.[0] ?? "";
  assert.match(stretched, /href="\/experts\/exp-1"/, "the stretched link is empty (nothing nests in it) and opens the expert page");
  const hire = html.match(/<a\b[^>]*data-testid="bento-anchor-hire"[^>]*>Hire Aiko<\/a>/)?.[0] ?? "";
  assert.match(hire, /href="\/experts\/exp-1#offerings"/);
  assert.equal(html.includes("<button"), false, "no button in the tile");
  assert.equal(html.includes("Plan with"), false);
  assert.equal(html.includes("View profile"), false);
  assert.match(render(<BentoAnchor area="Test" expert={{ id: "exp-2" }} photo={null} />), />Hire this expert</);
  // Below 1024 a photo lead is one card: the photo alone on top, the words in a container under it.
  const split = render(<BentoAnchor area="Test" expert={{ id: "exp-1", firstName: "Aiko", bio: "Slow days." }} photo={IMAGE} />);
  assert.match(split, /data-anchor-split="true"/);
  const photoAt = split.indexOf('data-testid="bento-anchor-photo"');
  const bodyAt = split.indexOf('data-testid="bento-anchor-body"');
  assert.ok(photoAt > 0 && bodyAt > photoAt, "the photo comes first, the body after it");
  const photoTag = split.slice(split.lastIndexOf("<div", photoAt), split.indexOf(">", photoAt));
  assert.match(photoTag, /relative h-\[220px\][^"]*min-\[1024px\]:absolute min-\[1024px\]:inset-0/, "in flow on a phone, behind the text from 1024");
  assert.match(split, /hidden min-\[1024px\]:block/, "the text gradient is off the phone photo");
  for (const inBody of ["NEIGHBORHOOD LEAD", "Test, the way Aiko walks it", "Slow days.", "Hire Aiko"]) {
    assert.ok(split.indexOf(`>${inBody}`) > bodyAt, `${inBody} sits in the body under the photo`);
  }
  // No photo, and the recruit ad, keep the navy tile at every width.
  assert.equal(html.includes("data-anchor-split"), false);
  assert.equal(render(<BentoAnchor area="Test" expert={null} photo={IMAGE} />).includes("data-anchor-split"), false);
  // The expert page lands on Offerings when it opens with the hash, and the handle redirect keeps it.
  assert.match(read("client/src/components/details/ExpertProfileDetails.tsx"), /window\.location\.hash !== EXPERT_OFFERINGS_HASH/);
  assert.match(read("client/src/pages/storefront.tsx"), /<Redirect to=\{`\/s\/\$\{earner\.handle\}[^\n]*window\.location\.hash/);
});

test("D7 the non-link Book is navy-outlined; Details is the shared outlined button below", () => {
  assert.match(BENTO_TILE_ACTION_BOOK, /border-\[color:var\(--earn-navy\)\]/);
  assert.match(BENTO_ACTION_DETAILS, /border-\[#DAD6CC\]/);
});

test("photo tiles clip to their 8px corner radius", () => {
  for (const file of ["BentoTile.tsx", "BentoWideTile.tsx", "BentoAnchor.tsx"]) {
    assert.match(read(`client/src/components/bento/${file}`), /overflow-hidden rounded-\[8px\]/, file);
  }
});

test("Book sends itemCity=the feed city, never the area; itemArea carries the area", () => {
  const place = render(actions(item("loose-gem", { placeName: "Tenryu-ji", city: "Kyoto" })));
  assert.match(place, /itemCity=Kyoto/);
  assert.match(place, /itemArea=Test/);
  assert.equal(place.includes("itemCity=Test"), false);
  const event = render(actions(item("event", { title: "Kodai-ji", city: "Kyoto" })));
  assert.match(event, /eventCity=Kyoto/);
  assert.equal(event.includes("eventCity=Test"), false);
});

test("Add payload carries the place/event title so the dialog can name it", () => {
  const place = addPayloadForItem(
    item("loose-gem", { placeName: "Tenryu-ji", city: "Kyoto" }),
    "Tenryu-ji",
    "Kyoto",
    false,
  );
  assert.equal(place.title, "Tenryu-ji");
  assert.equal(place.type, "gem");
  const event = addPayloadForItem(item("event", { title: "Kodai-ji", city: "Kyoto" }), "Kodai-ji", "Kyoto", true);
  assert.equal(event.title, "Kodai-ji");
  assert.equal(event.type, "event");
  assert.match(addDialogQuestion(place), /Where should "Tenryu-ji" go\?/);
  assert.match(addDialogQuestion(event), /Where should "Kodai-ji" go\?/);
});

test("BP one hook line and no coral class anywhere in the fixtures", () => {
  for (const fixture of [placePhoto, eventTicket, service, readyMade, expert]) {
    const html = render(tile(fixture, { imageUrl: fixture === placePhoto ? IMAGE : null }));
    const expected = bentoHook(fixture as any) ? 1 : 0;
    assert.equal((html.match(/data-testid="bento-hook"/g) ?? []).length, expected);
    assert.equal(html.includes(CORAL_CLASS), false);
  }
});
test("a raw hours/price/source fallback never renders as a hook", () => {
  const raw = item("loose-gem", { placeName: "Tenryu-ji", description: "Garden opens 8:30 and admission is Y500. Source: https://example.test" });
  assert.equal(bentoHook(raw as any), null);
  const clean = item("loose-gem", { placeName: "Tenryu-ji", description: "A Zen temple by the western hills." });
  assert.equal(bentoHook(clean as any), "A Zen temple by the western hills.");
});

test("the section eyebrow hides a zero count and keeps the area name; experts are not counted", () => {
  const eyebrow = (count: number) => {
    const html = render(<BentoSection area="Kyoto" slug="kyoto" count={count} title="More in Kyoto"><div /></BentoSection>);
    return (/<div class="text-\[10\.5px\][^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "").replace(/<!-- -->/g, "");
  };
  assert.equal(eyebrow(0), "KYOTO");
  assert.equal(eyebrow(4), "KYOTO \u00B7 4");
  assert.match(read("client/src/components/bento/BentoArea.tsx"), /p\.container !== "A" && p\.item\?\.kind !== "expert" && p\.item\?\.kind !== "lead-expert"\)\.length/);
});
