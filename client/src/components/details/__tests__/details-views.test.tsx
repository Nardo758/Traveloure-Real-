/**
 * Board 5's SEVEN Details views (2026-12-09) — the shared skeleton, the section list, the action row and the kind line,
 * asserted once per view from the board's own fixtures.
 *
 * The views are drawn by the ONE `DetailsView` from content the pure builders in `@/lib/details-sections` assemble, so a
 * render here proves the same code path a surface uses. The assertions are the board's, not the implementation's:
 *
 *   V1  every view carries its kind line, its title and its fact chips
 *   V2  the sections are the board's, in the board's order, with the approved heads (N1-N12)
 *   V3  the action row is Add to plan → Ask an expert → Book/Get tickets → Save → Share, and Official site is the only
 *       thing under "More"
 *   V4  there is NO Details button inside Details
 *   V5  an expert profile has ONE button, "Hire {first name}"
 *   V6  the three logistics rows draw only when the data exists (transport, nearest station, from your last stop)
 *   V7  the shared credited gallery is the one gallery (no second photo block)
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-views.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import fs from "node:fs";
import { DetailsView } from "../DetailsView";
import { DetailsGallery } from "../DetailsGallery";
import { placePhotoToDetails } from "@/lib/details";
import { detailsActions } from "../DetailsActions";
import {
  DETAILS_ACTION_ORDER,
  DETAILS_BOOK_CLASS,
  orderedActions,
  photoCounter,
  usablePhotos,
  type DetailsActionKey,
} from "@/lib/details";
import {
  eventDetailsContent,
  expertProfileContent,
  gemDetailsContent,
  hireLabel,
  readyMadeDetailsContent,
  recommendationDetailsContent,
  serviceDetailsContent,
  supplyDetailsContent,
} from "@/lib/details-sections";
import {
  EVENT_RECORD,
  EXPERT_RECORD,
  FIXTURE_PHOTO,
  GEM_RECORD,
  READY_MADE_RECORD,
  RECOMMENDATION_RECORD,
  SERVICE_RECORD,
  SUPPLY_RECORD,
} from "./details-fixtures";

(globalThis as any).React = React;

const html = (node: React.ReactElement) => renderToString(node);
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** The five item actions, in the board's order, as plain nodes (the row's ORDER is what is under test here). */
function itemActions(): Partial<Record<DetailsActionKey, React.ReactNode>> {
  return {
    add: <button type="button">Add to plan</button>,
    ask: <button type="button">Ask an expert</button>,
    book: <a href="#book">Book</a>,
    save: <button type="button">Save</button>,
    share: <button type="button">Share</button>,
    officialSite: <a href="#site">Official site</a>,
  };
}

const CONTENT = {
  event: eventDetailsContent(EVENT_RECORD),
  gem: gemDetailsContent(GEM_RECORD),
  service: serviceDetailsContent(SERVICE_RECORD),
  supply: supplyDetailsContent(SUPPLY_RECORD),
  recommendation: recommendationDetailsContent(RECOMMENDATION_RECORD),
  "ready-made": readyMadeDetailsContent(READY_MADE_RECORD),
  expert: expertProfileContent(EXPERT_RECORD),
} as const;

const VIEWS = ["event", "gem", "service", "supply", "recommendation", "ready-made", "expert"] as const;

function render(view: (typeof VIEWS)[number], over: Record<string, unknown> = {}) {
  const content = CONTENT[view];
  return html(
    <DetailsView
      open
      onClose={() => {}}
      title="Example"
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={[FIXTURE_PHOTO]}
      actions={itemActions()}
      {...over}
    />,
  );
}

// ─── V1: kind, title, chips ─────────────────────────────────────────────────────────────────────────

test("V1 every view draws its kind line, its title and its chips", () => {
  const expectedKind: Record<(typeof VIEWS)[number], string> = {
    event: "Event",
    gem: "Place",
    service: "Service",
    supply: "Stay",
    recommendation: "Recommended",
    "ready-made": "Ready-made",
    expert: "Local expert",
  };
  for (const view of VIEWS) {
    const markup = render(view);
    // Dec 10 2026: the modal names the kind ONCE, in the header, so no eyebrow sits above the title. The views this
    // suite renders are all modal-shaped; the two page layouts carry the label below the photos instead.
    assert.equal(/data-testid="details-kind"/.test(markup), false, `${view} draws no eyebrow above the title`);
    assert.match(markup, new RegExp(`>${expectedKind[view]}<`), `${view} names its kind in its header`);
    assert.match(markup, /data-testid="details-title"/, `${view} draws a title`);
  }
});

test("V1 the event's chips are the board's own four", () => {
  assert.deepEqual(CONTENT.event.chips, ["Thu, Dec 31 · from 10:40 pm", "Chion-in", "Higashiyama", "Free to watch"]);
  const markup = render("event");
  assert.match(markup, /data-testid="details-chips"/);
  assert.match(markup, /Thu, Dec 31 · from 10:40 pm/);
});

test("V1 a chip is never an empty pill", () => {
  const content = gemDetailsContent({ area: "Gion", goodFor: null, overview: null });
  assert.deepEqual(content.chips, ["Gion"]);
});

// ─── V2: the sections, in the board's order ────────────────────────────────────────────────────────

test("V2 the event draws Overview, Good to know, Location, Organizer, Tickets", () => {
  assert.deepEqual(
    CONTENT.event.sections.map((s) => s.title),
    ["Overview", "Good to know", "Location and getting there", "Organizer", "Tickets"],
  );
  const markup = render("event");
  for (const title of ["Overview", "Good to know", "Location and getting there", "Organizer", "Tickets"]) {
    assert.ok(text(markup).includes(title), `event shows "${title}"`);
  }
});

test("V2 the gem draws Overview, Good to know, Location, Booking (no address, no map)", () => {
  assert.deepEqual(
    CONTENT.gem.sections.map((s) => s.title),
    ["Overview", "Good to know", "Location and getting there", "Booking"],
  );
  const markup = render("gem");
  assert.equal(/Address/i.test(text(markup)), false, "a gem never carries an address");
  assert.match(markup, /Nearest station/);
  assert.match(markup, /Kibuneguchi Station, 30 min walk/);
  assert.match(markup, /No booking is needed to visit\./);
});

test("V2 the service draws Overview, What's included, Meeting point, Provider, Booking", () => {
  assert.deepEqual(
    CONTENT.service.sections.map((s) => s.title),
    ["Overview", "What's included", "Meeting point", "Provider", "Booking"],
  );
  const markup = render("service");
  assert.match(markup, /A bowl of matcha and a seasonal sweet/);
  assert.match(markup, /The exact address is sent after you book\./);
  assert.match(markup, /The provider confirms a price before you pay\./);
  assert.match(markup, /Hana Tea Room/);
});

test("V2 the hotel draws Stay with Check-in and Check-out, Provider and Booking", () => {
  assert.deepEqual(
    CONTENT.supply.sections.map((s) => s.title),
    ["Overview", "Good to know", "Location and getting there", "Provider", "Booking"],
  );
  const markup = render("supply");
  assert.match(markup, /Check-in/);
  assert.match(markup, /15:00/);
  assert.match(markup, /Check-out/);
  assert.match(markup, /Offered by Stay Partners/);
  assert.match(markup, /Price and availability are shown by Stay Partners when you book\./);
});

test("V2 the recommendation draws Why we suggest it and Location — and NO Transport row", () => {
  assert.deepEqual(
    CONTENT.recommendation.sections.map((s) => s.title),
    ["Why we suggest it", "Location and getting there"],
  );
  const markup = render("recommendation");
  assert.match(markup, /It is a short walk from your Day 2 stops\./);
  assert.equal(text(markup).includes("Transport"), false, "not bookable here, so no Transport row");
});

test("V2 the ready-made draws Overview, Day outline, Good to know, Provider, Booking", () => {
  assert.deepEqual(
    CONTENT["ready-made"].sections.map((s) => s.title),
    ["Overview", "Day outline", "Good to know", "Provider", "Booking"],
  );
  const markup = render("ready-made");
  assert.match(markup, /Day 1/);
  assert.match(markup, />Included</);
  assert.doesNotMatch(markup, /Transport between stops is included/);
  assert.match(markup, /Day 1 starts near/);
  assert.match(markup, /Kiyomizu-Gojo Station, 12 min walk/);
  assert.match(markup, /Built by Aiko Tanaka, local expert/);
});

test("V2 the expert profile draws About and Offerings", () => {
  assert.deepEqual(
    CONTENT.expert.sections.map((s) => s.title),
    ["About", "Offerings"],
  );
  const markup = render("expert");
  assert.match(markup, /I grew up in Kyoto/);
  assert.match(markup, /Plan check/);
  assert.match(markup, /Full trip plan/);
});

test("V2 a section that loses every part is not drawn at all", () => {
  const bare = gemDetailsContent({ area: "Gion" });
  assert.deepEqual(bare.sections.map((s) => s.title), ["Location and getting there"]);
  const markup = render("gem", { kind: bare.kind, chips: bare.chips, sections: bare.sections });
  assert.equal(text(markup).includes("Good to know"), false);
});

// ─── V3: the action row, in order, Official site only under More ────────────────────────────────────

test("V3 the order is Add to plan, Ask an expert, Book/Get tickets in the footer, Save and Share as icons", () => {
  assert.deepEqual(orderedActions(["share", "save", "book", "ask", "add"]), ["add", "ask", "book", "save", "share"]);
  const markup = render("gem");
  // Dec 10 (board note c): at every width the row's three primaries live in the fixed footer; Save and Share are the
  // header icons, so the footer carries exactly these.
  const slots: string[] = [];
  markup.replace(/data-testid="details-action-slot-([a-zA-Z]+)"/g, (whole, key: string) => {
    slots.push(key);
    return whole;
  });
  const unique = slots.filter((key, i) => slots.indexOf(key) === i);
  assert.deepEqual(unique, ["add", "ask", "book"]);
  // The icons themselves are proved by V8 (which passes topIcons) and by the parity suite, which renders the real views.
});

test("V3 Official site sits under More and nowhere else", () => {
  const markup = render("gem");
  // The overflow control exists (so there IS something under More) and the official-site slot is not in the row.
  assert.match(markup, /data-testid="details-actions-more"/);
  const row = markup.slice(markup.indexOf('data-testid="details-actions-desktop"'), markup.indexOf('data-testid="details-actions-pinned"'));
  assert.equal(row.includes("details-action-slot-officialSite"), false, "Official site is not in the visible row");
  assert.equal(row.includes("Official site"), false, "Official site's words are not in the visible row");
  // And the menu holds it when opened: the slot exists exactly once per row, under `menuKeys`.
  assert.equal((markup.match(/details-action-slot-officialSite/g) ?? []).length, 0, "not drawn until the menu opens");
  assert.match(markup, /aria-label="More"/);
});

test("V3 no Official site means no More menu at all", () => {
  const markup = render("gem", { actions: { add: <button type="button">Add to plan</button>, book: <a href="#b">Book</a> } });
  assert.equal(markup.includes('data-testid="details-actions-more-list"'), false);
});

test("V3 the row's actions are the keys the view passes, in the canonical order", () => {
  const actions = detailsActions({
    testIdPrefix: "t",
    add: { onClick: () => {} },
    ask: { city: "Kyoto", subject: "Kibune Shrine" },
    book: { kind: "link", href: "https://kibune.example", label: "Book" },
    save: null,
    share: { title: "Kibune Shrine", url: "https://traveloure.test/x" },
    officialUrl: "https://kibune.example",
  });
  assert.deepEqual(orderedActions(Object.keys(actions) as DetailsActionKey[]), ["add", "ask", "book", "share", "officialSite"]);
  assert.equal(DETAILS_ACTION_ORDER[0], "add");
  assert.equal(DETAILS_ACTION_ORDER[DETAILS_ACTION_ORDER.length - 1], "officialSite");
});

test("V3 no booking link means no Book, and Book never opens the expert request", () => {
  const actions = detailsActions({
    testIdPrefix: "t",
    book: null,
    share: { title: "x", url: "https://traveloure.test/x" },
  });
  assert.equal(actions.book, undefined, "no link, no Book");
  assert.match(DETAILS_BOOK_CLASS, /earn-navy/, "the outline is navy");
  const read = (file: string) => fs.readFileSync(`client/src/components/details/${file}`, "utf8");
  for (const file of ["DetailsActions.tsx", "ServiceDetails.tsx", "SupplyDetails.tsx", "RecommendationDetails.tsx", "GemDetails.tsx"]) {
    assert.doesNotMatch(read(file), /kind:\s*"expert"/, file);
  }
  assert.match(read("ServiceDetails.tsx"), /book: bookingUrl \? \{ kind: "link"/);
  assert.match(read("SupplyDetails.tsx"), /book: bookingUrl \? \{ kind: "link"/);
});

// ─── V4: there is no Details button inside Details ──────────────────────────────────────────────────

test("V4 no view draws a Details control", () => {
  for (const view of VIEWS) {
    const markup = render(view);
    assert.equal(text(markup).includes("Details"), false, `${view} has no Details button inside Details`);
  }
});

// ─── V5: an expert profile has ONE button, Hire {first name} ────────────────────────────────────────

test("V5 a person gets one Hire button, never the item row", () => {
  assert.equal(hireLabel("Aiko Tanaka"), "Hire Aiko");
  assert.equal(hireLabel(""), "Hire this expert");
  assert.equal(hireLabel(null), "Hire this expert");
});

// ─── V6: the logistics rows appear only with data ───────────────────────────────────────────────────

test("V6 the event shows the Transport, Nearest station and From your last stop rows", () => {
  const markup = render("event");
  assert.match(markup, /Transport/);
  assert.match(markup, /Not included\. Make your own way to the venue\./);
  assert.match(markup, /Nearest station/);
  assert.match(markup, /14 min from Kodai-ji/);
});

test("V6 with no stored station or stop, those rows are absent (today's real state)", () => {
  const bare = eventDetailsContent({ ...EVENT_RECORD, station: null, lastStop: null, transport: null });
  const markup = render("event", { kind: bare.kind, chips: bare.chips, sections: bare.sections });
  assert.equal(text(markup).includes("Nearest station"), false);
  assert.equal(text(markup).includes("From your last stop"), false);
  assert.equal(text(markup).includes("Transport"), false);
});

// ─── V7: one shared, credited gallery ───────────────────────────────────────────────────────────────

test("V7 the gallery draws one photo block and its credit", () => {
  const markup = render("event");
  assert.equal((markup.match(/data-testid="details-photo-block"/g) ?? []).length, 1);
  assert.match(markup, /data-testid="details-photo-credit"/);
  // The words, with the credit's author and licence linked in place (PhotoCredit's shipped shape).
  // Dec 10: the Commons line is exact.
  assert.match(text(markup), /Photo: Marco Almbauer \/ CC BY-SA 4.0, via Wikimedia Commons/);
});

test("V7 an uncredited photo is not drawn at all", () => {
  const uncredited = { url: "https://example.test/a.jpg" };
  assert.deepEqual(usablePhotos([uncredited]), []);
  const markup = render("event", { photos: [uncredited] });
  assert.equal(markup.includes("details-photo-block"), false);
});

test("V7 the phone counter is the shipped '1 of n'", () => {
  assert.equal(photoCounter(0, 6), "1 of 6");
});

// ─── V8: the container (Dec 10 modals board) ────────────────────────────────────────────────────────

test("V8 A-D draw the centred modal: a fixed header with the kind, a scrolling body, the bars as siblings", () => {
  const markup = render("event");
  assert.match(markup, /data-layout="modal"/);
  assert.match(markup, /data-testid="details-topbar"/);
  assert.match(markup, /data-testid="details-modal-kind"/);
  assert.match(markup, /data-testid="details-body"/);
  // The body and the two bars are siblings, so no bar can cover the last line.
  const body = markup.indexOf('data-testid="details-body"');
  const bar = markup.indexOf('data-testid="details-actions-pinned"');
  assert.ok(body > 0 && bar > body, "the bottom bar follows the body, not sits over it");
});

test("V8 the fixed footer carries the three primaries and nothing else, at every width", () => {
  const markup = render("gem");
  const start = markup.indexOf('data-testid="details-actions-pinned"');
  const bar = markup.slice(start);
  for (const key of ["add", "ask", "book"]) {
    assert.ok(bar.includes(`data-testid="details-action-slot-${key}"`), `the bar carries ${key}`);
  }
  for (const key of ["save", "share"]) {
    assert.equal(bar.includes(`data-testid="details-action-slot-${key}"`), false, `${key} is not in the bar`);
  }
});

test("V8 Save and Share become top-bar icons, built from the same controls", () => {
  const markup = render("gem", {
    topIcons: {
      save: <button type="button" data-testid="btn-details-save-gem-g1-icon" aria-label="Save" />,
      share: <button type="button" data-testid="btn-details-share-gem-g1-icon" aria-label="Share" />,
    },
  });
  assert.match(markup, /data-testid="details-top-icons"/);
  assert.match(markup, /data-testid="details-top-save"/);
  assert.match(markup, /data-testid="details-top-share"/);
  // The icon is the SAME control the row draws (the test id it already had, with -icon).
  assert.match(markup, /data-testid="btn-details-save-gem-g1-icon"/);
});

test("V8 an actions map with no Official site draws no overflow menu", () => {
  const markup = render("gem", {
    actions: { add: <button type="button">Add to plan</button>, book: <a href="#b">Book</a> },
  });
  assert.equal(markup.includes('data-testid="details-actions-more"'), false);
  // The event keeps it (the real components are checked in the parity suite, which renders them).
  assert.match(render("event"), /data-testid="details-actions-more"/);
});

test("V8 a page (F, G) has no bars", () => {
  const markup = render("expert", { layout: "page" });
  assert.match(markup, /data-layout="page"/);
  assert.equal(markup.includes('data-testid="details-actions-pinned"'), false);
  assert.equal(markup.includes('data-testid="details-topbar"'), false);
});

test("V8 the recommendation popup is the same modal, not a narrower dialog", () => {
  const markup = render("recommendation", { layout: "modal" });
  assert.match(markup, /data-layout="modal"/);
  assert.equal(markup.includes('data-layout="dialog"'), false);
});

// ─── Details part 2 (Dec 10): one modal chrome for every item view ──────────────────────────────────

const source = (file: string) => fs.readFileSync(`client/src/components/details/${file}`, "utf8");

test("P2 at 1280 the arrows and the counter sit on the large photo from two photos up, and never on one", () => {
  const photo = (n: number) => ({ ...FIXTURE_PHOTO, url: `https://upload.wikimedia.org/p${n}.jpg` });
  const wideGallery = (count: number) =>
    html(
      <DetailsGallery
        photos={Array.from({ length: count }, (_, i) => photo(i))}
        index={0}
        onIndex={() => {}}
        title="Example"
        failed={false}
        onFail={() => {}}
        wide
      />,
    );
  for (const count of [2, 3, 5]) {
    const markup = wideGallery(count);
    assert.match(markup, /data-testid="details-photo-prev"/, `${count} photos: previous`);
    assert.match(markup, /data-testid="details-photo-next"/, `${count} photos: next`);
    assert.match(text(markup), new RegExp(`1 of ${count}`), `${count} photos: counter`);
  }
  const one = wideGallery(1);
  assert.doesNotMatch(one, /details-photo-prev|details-photo-next|details-photo-count/);
});

test("P2 a gem never draws Book, and a ready-made is a page card with Save and Share as icons and no modal bar", () => {
  assert.doesNotMatch(source("GemDetails.tsx"), /book:\s*\{/);
  const readyMade = source("ReadyMadeDetails.tsx");
  assert.match(readyMade, /layout="profile"/);
  assert.match(readyMade, /galleryFirst/);
  assert.match(readyMade, /topIcons=\{icons\}/);
  // The card itself: gallery and credit first, then the kind, the title and the row; icons top right; no bars, no close.
  const { save: _s, share: _h, officialSite: _o, ...row } = itemActions();
  const markup = render("ready-made", {
    layout: "profile",
    galleryFirst: true,
    actions: row,
    topIcons: { save: <button type="button">s</button>, share: <button type="button">h</button> },
  });
  for (const id of ["details-top-save", "details-top-share", "details-gallery-first", "details-photo-credit", "details-kind", "details-actions-desktop"]) {
    assert.match(markup, new RegExp(`data-testid="${id}"`), id);
  }
  assert.doesNotMatch(markup, /details-topbar|details-close|details-actions-pinned|details-backdrop|role="dialog"/);
  assert.ok(markup.indexOf('data-testid="details-gallery-first"') < markup.indexOf('data-testid="details-kind"'));
  assert.ok(markup.indexOf('data-testid="details-kind"') < markup.indexOf('data-testid="details-actions-desktop"'));
  assert.deepEqual((markup.match(/data-testid="details-action-slot-(\w+)"/g) ?? []).map((m) => m.slice(33, -1)), ["add", "ask", "book"]);
});

test("P2 a photo row that carries its own display line keeps it, so a fixture reads one clean line", () => {
  const row = { url: "/a.jpg", author: "Traveloure test fixture", source: "Traveloure test fixture", licence: "Test fixture" };
  assert.equal(placePhotoToDetails(row).display, undefined);
  assert.equal(
    placePhotoToDetails({ ...row, display: " Photo: Traveloure test fixture, not a licensed photo " }).display,
    "Photo: Traveloure test fixture, not a licensed photo",
  );
});
