/**
 * CLEAN TILES WITH A HOOK + STRUCTURED DETAILS (design pass 2026-12-05).
 *
 *   F1  a place's front shows badge, title, hook, one meta line — and none of the fields that
 *       moved into Details (hours, admission, checked date, source, credit, "good for" when it is
 *       the hook);
 *   F2  the same place's Details (the real GemDetails through BentoDetails) shows the photo with
 *       its credit, the teaser, "Curated by", Hours / Admission / Good for, the checked wording and
 *       the official-site action wiring;
 *   F3  a photo its credit refuses draws no photo block;
 *   F4  no bestFor / no text means no hook element;
 *   F5  events: date + venue (or the price when no venue), commission under the actions, and the
 *       Details organizer / When / description;
 *   F6  services: "$" price, Featured, duration + linked source, Duration / Price / Featured facts;
 *   F7  a ready-made's front is "{n} days" and its Details is a link to its page;
 *   F8  an expert's rating line only when reviewCount > 0.
 *
 * Run: npx tsx --test client/src/components/bento/__tests__/bento-details-parity.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { SignInModalProvider } from "@/contexts/SignInModalContext";
import { BentoArea } from "../BentoArea";
import { BentoCardActions } from "../BentoCardActions";
import { BentoDetails } from "../BentoDetails";
import { GemDetails } from "../../details/GemDetails";
import { layoutBento } from "../../../lib/bento-spans";

(globalThis as any).React = React;
const ROOT = resolve(import.meta.dirname, "../../../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const SIGNUP_KEY = "/api/public/signup-mode";
const AUTH_KEY = "/api/auth/user";

function Providers({ children, queryData = [] }: { children: React.ReactNode; queryData?: [unknown[], unknown][] }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData([SIGNUP_KEY], { mode: "open" });
  qc.setQueryData([AUTH_KEY], null);
  for (const [key, value] of queryData) qc.setQueryData(key as any, value);
  return (
    <QueryClientProvider client={qc}>
      <Router ssrPath="/discover/location/Kyoto">
        <SignInModalProvider>{children}</SignInModalProvider>
      </Router>
    </QueryClientProvider>
  );
}

type Fixture = { kind: string; id: string; data: any };

const anchorGem: Fixture = {
  kind: "loose-gem",
  id: "anchor-gem",
  data: { id: "anchor-gem", placeName: "Anchor Place", placeType: "temple", imageUrl: "https://example.test/anchor.jpg" },
};
const fillerGem: Fixture = {
  kind: "loose-gem",
  id: "filler-gem",
  data: { id: "filler-gem", placeName: "Filler Gem", placeType: "temple", imageUrl: "https://example.test/filler.jpg" },
};
const fillerService: Fixture = {
  kind: "vendor-service",
  id: "filler-service",
  data: { serviceName: "Filler Service", price: "12.00", imageUrl: "https://example.test/filler-service.jpg" },
};

const gem: Fixture = {
  kind: "loose-gem",
  id: "g1",
  data: {
    id: "g1",
    placeName: "Tenryu-ji",
    placeType: "temple",
    bestFor: ["proposal", "romance"],
    whyLocalsLoveIt: "A quiet garden at dusk.",
    description: "A longer description used only by Details.",
    imageUrl: "https://example.test/tenryu.jpg",
    imageCredit:
      "Marco Almbauer / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Tenryu.jpg License: https://creativecommons.org/licenses/by-sa/4.0/",
    hours: "8:30–17:00",
    admission: "¥500",
    sourceUrl: "https://tenryuji.example/hours",
    factCheckedOn: "2026-10-20",
    curatedBy: { id: "c1", firstName: "Yuki", lastName: "Tanaka" },
  },
};

const event = (over: Record<string, any> = {}): Fixture => ({
  kind: "event",
  id: "e1",
  data: {
    id: "e1",
    sourceId: "src-1",
    title: "New Year's Eve bell at Chion-in",
    date: "2026-12-31",
    venueName: "Chion-in",
    // Dec 10: the overflow menu is an event's alone, and it exists only when the event names an official site.
    officialUrl: "https://chion-in.example/new-year",
    description: "The bell rings 108 times. Arrive early.",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Chionin.jpg",
    imageAuthor: "Someone",
    imageLicense: "CC BY 4.0",
    imageSource: "Wikimedia Commons",
    bookingToken: "tok-nye",
    ...over,
  },
});

const service: Fixture = {
  kind: "vendor-service",
  id: "s1",
  data: {
    id: "s1",
    serviceName: "Tea ceremony",
    shortDescription: "A tea ceremony in a machiya.",
    price: "45.00",
    isFeatured: true,
    durationMinutes: 90,
    providerHandle: "norisato",
    imageUrl: "https://example.test/tea.jpg",
    serviceImage: "https://example.test/tea.jpg",
    galleryImages: ["https://example.test/tea-2.jpg", "https://example.test/tea-3.jpg"],
  },
};

const pkg: Fixture = { kind: "package", id: "p1", data: { id: "p1", title: "Three days in Kyoto", durationDays: 3, price: "900" } };

function renderFront(items: Fixture[], surface = "area"): string {
  const placements = layoutBento(
    items.map((item) => ({ item, readyMade: item.kind === "package", hasPhoto: Boolean(item.data.imageUrl) })) as any,
  );
  return renderToString(
    <Providers>
      <BentoArea
        area="Gion"
        slug="gion"
        title="Gion"
        count={items.length}
        placements={placements as any}
        actionsFor={(item, kind) => (
          <BentoCardActions item={item} kind={kind} city="Kyoto" areaName="Gion" onAdd={() => {}} onDetails={() => {}} />
        )}
      />
    </Providers>,
  );
}

function renderDetails(item: Fixture, queryData: [unknown[], unknown][] = []): string {
  return renderToString(
    <Providers queryData={queryData}>
      <BentoDetails item={item as any} city="Kyoto" open onClose={() => {}} onAdd={() => {}} />
    </Providers>,
  );
}

/** The badge span's own text, so "Do" is read from the badge and not from prose. */
function badgeText(html: string): string | null {
  const m = /<span class="[^"]*absolute left-2\.5 top-2\.5[^"]*"[^>]*>([^<]+)<\/span>/.exec(html);
  return m ? m[1] : null;
}

/** Rendered text with React's SSR comment separators removed, for phrase assertions. */
function plain(html: string): string {
  return html
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

describe("clean tile front + structured Details", () => {
  it("F1/F2 a place: front is clean; Details carries the moved fields", () => {
    const frontHtml = renderFront([anchorGem, gem, fillerGem, fillerService]);
    const front = plain(frontHtml);
    // G2: the generic "Do" badge says nothing specific, so it is not drawn at all.
    assert.equal(badgeText(frontHtml), null);
    assert.match(front, /Tenryu-ji/);
    assert.match(front, /Good for proposal/);
    assert.match(front, /curated by Yuki/);
    assert.match(front, /\u00A5500/, "the admission price is now a chip");
    assert.match(front, /Marco Almbauer \/ Wikimedia Commons/, "the stored photo credit stays on the photo");
    for (const moved of ["8:30", "20 Oct 2026", "tenryuji.example", "A quiet garden at dusk."]) {
      assert.equal(front.includes(moved), false, `${moved} must live in Details, not on the front`);
    }

    const details = renderDetails(gem);
    const detailsText = plain(details);
    // Dec 10: the curator is a CHIP, and the credit line is the approved Commons form.
    for (const shown of ["Photo: Marco Almbauer", "A quiet garden at dusk.", "curated by Yuki Tanaka", "Hours", "8:30–17:00", "Admission", "¥500", "Good for", "proposal, romance", "Checked 20 Oct 2026"]) {
      assert.ok(detailsText.includes(shown), `Details shows ${shown}`);
    }
    // Dec 10, fix 4: the overflow menu is an event's alone, so a gem draws none.
    assert.equal(/details-actions-more/.test(details), false, "a gem draws no More menu");
    // Owner ruling, Dec 10 2026: a gem with no booking path draws NO Book. This fixture has no booking link, and its
    // Booking section says so, so the bar is Add to plan and Ask an expert only.
    assert.equal(/details-action-slot-book/.test(details), false, "a no-booking gem draws no Book");
    assert.equal(/data-testid="btn-details-book-gem-g1"/.test(details), false, "no Book control at all");
    assert.equal(/>Book</.test(details), false, "the word Book is not drawn");
    assert.match(detailsText, /No booking is needed to visit\./);
    // Dec 10 (board note c): Save and Share are the header icons now, not footer slots.
    assert.match(details, /data-testid="btn-details-save-gem-g1"/, "Save is the header icon");
    assert.match(details, /data-testid="btn-details-share-gem-g1"/, "Share is the header icon");
    // Dec 10, fix 6/7: ONE source line under the facts (never one per row), and the curator is a chip.
    assert.equal((detailsText.match(/Checked 20 Oct 2026/g) ?? []).length, 1, "the source is one line, not a note per row");
    assert.match(detailsText, /curated by Yuki Tanaka/);
    assert.equal(detailsText.includes("Curated by"), false, "no separate Curated by line");
    assert.match(read("client/src/components/details/GemDetails.tsx"), /curatedBy:/);
  });

  it("F3 a photo its stored credit refuses draws no photo block in Details", () => {
    const uncredited: Fixture = { kind: "loose-gem", id: "g2", data: { ...gem.data, id: "g2", imageCredit: "Source: https://example.test/only-a-url" } };
    const details = renderDetails(uncredited);
    assert.equal(details.includes("details-photo-block"), false);
  });

  it("F4 no bestFor falls to the first sentence; no text means no hook element", () => {
    const whyOnly: Fixture = {
      kind: "loose-gem",
      id: "g3",
      data: { id: "g3", placeName: "Why Only", placeType: "shrine", whyLocalsLoveIt: "Locals come at dawn. The gate is quiet.", imageUrl: "https://example.test/g3.jpg" },
    };
    const withed = plain(renderFront([anchorGem, whyOnly, fillerGem, fillerService]));
    assert.ok(withed.includes("Locals come at dawn."), "the first sentence is the hook");

    const silent: Fixture = { kind: "loose-gem", id: "g4", data: { id: "g4", placeName: "Silent Place", placeType: "shrine", imageUrl: "https://example.test/g4.jpg" } };
    const silentFront = renderFront([anchorGem, silent, fillerGem, fillerService]);
    assert.equal(silentFront.includes('data-testid="bento-hook"'), false);
  });

  it("F5 events: date + venue, the price when no venue, commission under the actions, Details text", () => {
    const withVenue = plain(renderFront([anchorGem, event(), fillerGem, fillerService]));
    assert.match(withVenue, /Thu, Dec 31/);
    assert.match(withVenue, /Chion-in/);
    assert.match(withVenue, /Traveloure earns a commission on this booking/);

    const noVenue = plain(renderFront([anchorGem, event({ venueName: null, minPrice: 25 }), fillerGem, fillerService]));
    assert.match(noVenue, /From \$25/);

    const eventHtml = renderDetails(event(), [[["event-details", "src-1"], { organizer: { host: "chion-in.or.jp", url: "https://chion-in.or.jp" } }]]);
    const details = plain(eventHtml);
    assert.match(details, /Organizer/);
    assert.match(details, /Thu, Dec 31/);
    assert.match(details, /Thu, Dec 31/);
    assert.match(details, /The bell rings 108 times\. Arrive early\./);
    // Q1 (2026-12-05): the event's photo credit travels with the feed row into the Details sheet.
    // Dec 10: the Commons line is the approved one, and the event keeps the overflow menu.
    assert.match(details, /Photo: Someone \/ CC BY 4\.0, via Wikimedia Commons/);
    assert.match(eventHtml, /details-actions-more/, "the event keeps its More menu");
    // DETAILS-FOLLOW-UP (owner-approved Dec 10 2026): "event" is a saved kind, so the event carries Save.
    assert.match(eventHtml, /data-testid="event-details-save"/);
    // Dec 10 (board note c): the save control is the header icon; its words are the aria-label, not body text.
    assert.match(eventHtml, /data-testid="details-top-save"/);

    const fever = event({ imageAuthor: null, imageLicense: null, imageSource: null, provider: "fever", bookingToken: "tok-fever" });
    const feverHtml = renderDetails(fever);
    assert.match(feverHtml, /details-photo/, "Fever keeps its tile photo in Details");
    assert.match(plain(feverHtml), /Image: Fever/);
    assert.match(plain(renderFront([anchorGem, fever, fillerGem, fillerService])), /Image: Fever/);
    assert.equal(details.includes("Invalid Date"), false);
    // Owner ruling, Dec 10 2026: an event with NO ticket link has no booking path, so it draws no "Get tickets" (its
    // Tickets section says "No ticket is listed for this event."). This fixture carries no ticket URL.
    assert.equal(/event-details-tickets-e1/.test(eventHtml), false, "no Get tickets without a ticket link");
    assert.equal(/Get tickets/.test(eventHtml), false, "the words are not drawn either");
    assert.match(eventHtml, /data-testid="event-details-share"/);
    assert.match(eventHtml, /Share/);
  });

  it("F6 services: price, Featured, the length as a chip, and the facts that survived Dec 10", () => {
    const front = renderFront([anchorGem, service, fillerGem, fillerSvc()]);
    const frontText = plain(front);
    assert.match(frontText, /\$45/);
    assert.match(frontText, /Featured/);
    assert.match(frontText, /90 min/);
    assert.match(front, /href="\/s\/norisato"/);

    const serviceHtml = renderDetails(service);
    const details = plain(serviceHtml);
    // Dec 10, fix 9: the length is the "1h 30m" CHIP; there is no Duration row any more.
    for (const shown of ["1h 30m", "Price", "$45"]) {
      assert.ok(details.includes(shown), `service Details shows ${shown}`);
    }
    assert.equal(details.includes("Duration"), false, "the Duration row is gone");
    assert.match(serviceHtml, /data-testid="btn-svc-details-book-s1"/);
    // Board 5 (2026-12-09): a link-less Book is the expert request, not the concierge listing.
    assert.equal(/href="\/services\?serviceType=concierge/.test(serviceHtml), false);
    assert.match(serviceHtml, /border-\[color:var\(--earn-navy\)\]/);
    assert.match(serviceHtml, /data-testid="btn-svc-details-share-s1"/);
    assert.match(serviceHtml, />Book</);
    // Dec 10: Share is an icon (aria-label), not a word in the row.
    assert.match(serviceHtml, /aria-label="Share"/);
    assert.match(serviceHtml, /details-photo-count/, "cover plus gallery_images share the Details gallery");
    assert.match(serviceHtml, /1 of 3/);
    assert.match(serviceHtml, /tea\.jpg/);
  });

  it("F7 ready-made: front is '{n} days'; Details is a link to the page", () => {
    const front = renderFront([anchorGem, fillerGem, fillerSvc(), pkg, fillerGem]);
    assert.match(front, /3 days/);
    assert.match(front, /href="\/ready-made\/p1"/);
  });

  it("F8 an expert's rating line only when reviewCount > 0", () => {
    const rated: Fixture = {
      kind: "expert",
      id: "x1",
      data: { id: "x1", firstName: "Aiko", lastName: "Fixture", headline: "Kyoto, slowly.", averageRating: 4.8, reviewCount: 12, profileImageUrl: "https://example.test/aiko.jpg" },
    };
    const ratedFront = renderFront([anchorGem, rated, fillerGem, fillerService]);
    assert.match(ratedFront, /\u2605 4\.8 \(12\)/);
    assert.match(ratedFront, /Kyoto, slowly\./);

    const unrated: Fixture = { kind: "expert", id: "x2", data: { id: "x2", firstName: "No Reviews", headline: "A guide.", reviewCount: 0 } };
    const unratedFront = renderFront([anchorGem, unrated, fillerGem, fillerService]);
    assert.equal(unratedFront.includes("\u2605"), false);
  });

  it("D6 a place's Details draws Ask an expert only when the city has an eligible expert", () => {
    const key = "/api/expert-availability?city=Kyoto";
    const renderGem = (available: boolean) =>
      renderToString(
        <Providers queryData={[[[key], { available }]]}>
          <GemDetails gem={gem} city="Kyoto" open onClose={() => {}} onAdd={() => {}} />
        </Providers>,
      );
    assert.equal(renderGem(false).includes("btn-details-ask-gem-g1"), false);
    const withAsk = renderGem(true);
    assert.match(withAsk, /data-testid="btn-details-ask-gem-g1"/);
    assert.match(withAsk, /border-\[color:var\(--earn-navy\)\]/, "Ask uses the Book navy outline");
    assert.match(withAsk, /font-semibold/, "Ask uses the Book font");
  });
});

/** A second filler so the ready-made lands in W (A + two fillers + W + F). */
function fillerSvc(): Fixture {
  return fillerService;
}
