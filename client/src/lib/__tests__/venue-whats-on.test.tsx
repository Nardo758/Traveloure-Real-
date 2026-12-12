/**
 * Venue "what's on" part 2: the public page body, the entry points and the "Venues with upcoming events" row.
 * Rendered from fixtures with renderToString. No network, no providers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { VenueMissing, VenuePageBody } from "@/components/venues/VenuePageBody";
import { VenuesRow } from "@/components/venues/VenuesWithEventsRow";
import { DetailsRowLine } from "@/components/details/DetailsRows";
import { eventDetailsContent } from "@/lib/details-sections";
import { bentoFront } from "@/lib/bento-front";
import {
  VENUE_PAGE_COPY, eventVenuePage, upcomingEventsLabel, venueBackLinks, venueClock, venueEventLine, venueHoursCheckedLine,
  venuePageNoindex, venueSaveItem, venueWhereLine, type VenuePageData,
} from "@/lib/venue-page";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
const text = (html: string) => html.replace(/<!--.*?-->/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

const badges = (over: Partial<{ tonight: boolean; thisWeekend: boolean; free: boolean }> = {}) => ({ tonight: false, thisWeekend: false, free: false, ...over });
const event = (over: Record<string, unknown> = {}) => ({
  id: "e1", sourceId: "lantern-evening", title: "Winter lantern evening", city: "Kyoto", venue: "Yasaka Shrine",
  firstDate: "2026-12-11", lastDate: "2026-12-11", startTime: "18:00", priceLine: "Free", isFree: true,
  badges: badges({ tonight: true, free: true }), ...over,
}) as any;

const PAGE: VenuePageData = {
  venue: {
    name: "Yasaka Shrine", city: "Kyoto", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine",
    neighbourhood: "Gion", neighbourhoodSlug: "gion", address: "625 Gionmachi Kitagawa, Higashiyama Ward, Kyoto",
    lat: 35.0037, lng: 135.7785, officialUrl: "https://yasaka.example/", placeId: "place-yasaka", canSave: true,
  },
  cover: { url: "/fixtures/yasaka.jpg", source: "Wikimedia Commons", license: "CC BY-SA 4.0", attribution: "Fixture Author" },
  hours: { lines: ["Open 24 hours"], checked: "checked Dec 2, 2026", sourceName: "Yasaka Shrine", sourceUrl: "https://yasaka.example/hours" },
  events: [
    event(),
    event({ id: "e2", sourceId: "craft-market", title: "Gion craft market", firstDate: "2026-12-12", lastDate: "2026-12-12", startTime: "10:00", priceLine: "From JPY 1,500", isFree: false, badges: badges({ thisWeekend: true }) }),
    event({ id: "e3", sourceId: "okera-fire", title: "New Year's Eve okera fire", firstDate: "2026-12-31", lastDate: "2026-12-31", startTime: null, priceLine: null, isFree: false, badges: badges() }),
  ],
  upcomingCount: 3,
  lastEventEndedOn: null,
  indexable: true,
};
const EMPTY: VenuePageData = {
  ...PAGE,
  venue: { ...PAGE.venue, name: "ROHM Theatre Kyoto", slug: "rohm-theatre-kyoto", path: "/venues/kyoto/rohm-theatre-kyoto", neighbourhood: "Okazaki", neighbourhoodSlug: "okazaki", lat: null, lng: null, placeId: null, canSave: false, officialUrl: null },
  cover: null, hours: null, events: [], upcomingCount: 0, lastEventEndedOn: "2026-11-21", indexable: false,
};

const render = (page: VenuePageData) =>
  renderToString(
    <VenuePageBody
      page={page}
      tiles={false}
      renderAdd={(e) => <button data-testid={`add-${e.id}`}>Add to plan</button>}
      renderSave={(item) => <button data-testid="venue-save">{`Save ${item.contentId}`}</button>}
      renderShare={() => <button data-testid="venue-share">Share</button>}
    />,
  );

test("P1 the page draws the header, the place card and the upcoming list in the approved words", () => {
  const html = render(PAGE);
  const t = text(html);
  assert.match(html, /data-testid="venue-name"[^>]*>Yasaka Shrine</);
  assert.match(t, /Gion, Kyoto/);
  assert.match(t, /What's on at Yasaka Shrine/);
  assert.match(t, /3 upcoming/);
  assert.match(t, /625 Gionmachi Kitagawa/);
  assert.match(t, /Open 24 hours/);
  assert.match(t, /Checked Dec 2, 2026 on the official site/);
  assert.match(html, /data-testid="venue-official-site"/);
  assert.equal((html.match(/data-testid="venue-event-details-/g) ?? []).length, 3);
  assert.equal((html.match(/data-testid="add-e/g) ?? []).length, 3);
  // Soonest first, as the server sent them.
  assert.ok(html.indexOf("Winter lantern evening") < html.indexOf("Gion craft market"));
  assert.ok(html.indexOf("Gion craft market") < html.indexOf("okera fire"));
});

test("P2 Q5: no photo block when the cover is null; a stored cover is drawn with its credit", () => {
  assert.doesNotMatch(render({ ...PAGE, cover: null }), /data-testid="venue-cover"|<img/);
  const withCover = render(PAGE);
  assert.match(withCover, /data-testid="venue-cover"/);
  assert.match(text(withCover), /Fixture Author/);
  assert.match(text(withCover), /CC BY-SA 4\.0/);
  // A cover that is not a web or site address is not drawn either.
  assert.doesNotMatch(render({ ...PAGE, cover: { ...PAGE.cover!, url: "javascript:alert(1)" } }), /data-testid="venue-cover"/);
});

test("P3 Q4: Save is drawn only for a venue tied to a place; Share stays; the venue has no Add to plan of its own (Q3)", () => {
  const linked = render(PAGE);
  assert.match(linked, /data-testid="venue-save"[^>]*>Save place-yasaka</);
  const unlinked = render({ ...PAGE, venue: { ...PAGE.venue, placeId: null, canSave: false } });
  assert.doesNotMatch(unlinked, /data-testid="venue-save"/);
  assert.match(unlinked, /data-testid="venue-share"/);
  assert.equal(venueSaveItem({ ...PAGE.venue, canSave: true, placeId: " " }, null), null);
  assert.equal(venueSaveItem({ ...PAGE.venue, canSave: false }, null), null);
  // Every "Add to plan" belongs to an event row.
  const actions = linked.slice(linked.indexOf('data-testid="venue-actions"'), linked.indexOf('data-testid="venue-whats-on"'));
  assert.doesNotMatch(actions, /Add to plan/);
  assert.doesNotMatch(render(EMPTY), /Add to plan/);
});

test("P4 Q6: noindex while there is no upcoming event, and for a page that was not read", () => {
  assert.equal(venuePageNoindex({ indexable: false, upcomingCount: 0 }), true);
  assert.equal(venuePageNoindex({ indexable: true, upcomingCount: 0 }), true);
  assert.equal(venuePageNoindex({ indexable: true, upcomingCount: 1 }), false);
  assert.equal(venuePageNoindex({ indexable: true, upcomingCount: 4 }), false);
  assert.equal(venuePageNoindex(null), true);
  const page = read("client/src/pages/venue.tsx");
  assert.match(page, /noindex=\{venuePageNoindex\(page\)\}/);
  assert.match(read("client/src/App.tsx"), /<Route path="\/venues\/:city\/:slug">/);
});

test("P5 the map is drawn only with a stored point; hours fall back to the not-checked line", () => {
  const located = render(PAGE);
  assert.match(located, /data-testid="venue-map-block"/);
  assert.match(text(located), /© OpenStreetMap contributors/);
  assert.doesNotMatch(located, /google/i);
  const bare = render(EMPTY);
  assert.doesNotMatch(bare, /data-testid="venue-map-block"|data-testid="venue-map"/);
  assert.match(text(bare), /This venue is not on the map yet\./);
  assert.match(bare, /data-testid="venue-hours-not-checked"[^>]*>Hours not checked yet</);
  assert.doesNotMatch(render({ ...PAGE, venue: { ...PAGE.venue, address: null } }), /data-testid="venue-address"/);
});

test("P6 the empty state names the venue, the last event's day and the ways back", () => {
  const html = render(EMPTY);
  const t = text(html);
  assert.match(t, /Nothing is listed at ROHM Theatre Kyoto right now\./);
  assert.match(t, /The last event here ended Nov 21, 2026\./);
  assert.match(html, /href="\/discover\/location\/Kyoto\?neighborhood=okazaki"[^>]*data-testid="venue-back-neighborhood"/);
  assert.match(html, /href="\/discover\/location\/Kyoto"[^>]*data-testid="venue-back-city"/);
  assert.doesNotMatch(html, /data-testid="venue-upcoming-count"/);
  assert.doesNotMatch(text(render({ ...EMPTY, lastEventEndedOn: null })), /The last event here ended/);
  // No stored area: the city link alone.
  assert.deepEqual(venueBackLinks({ neighbourhood: null, city: "Kyoto" }).map((l) => l.testId), ["venue-back-city"]);
  assert.match(text(renderToString(<VenueMissing city="Kyoto" />)), /We could not find that venue\..*See what's on in Kyoto/);
  assert.doesNotMatch(renderToString(<VenueMissing />), /venue-back-city/);
});

test("P7 badges and the event line: Tonight, This weekend, Free, a time only when announced, the price as written", () => {
  const html = render(PAGE);
  assert.equal((html.match(/data-testid="venue-badge-tonight"/g) ?? []).length, 1);
  assert.equal((html.match(/data-testid="venue-badge-weekend"/g) ?? []).length, 1);
  assert.equal((html.match(/data-testid="venue-badge-free"/g) ?? []).length, 1);
  assert.equal(venueEventLine(PAGE.events[0]), "Tonight, 6:00 pm");
  assert.equal(venueEventLine(PAGE.events[1]), "Sat, Dec 12, 10:00 am · From JPY 1,500");
  assert.equal(venueEventLine(PAGE.events[2]), "Thu, Dec 31");
  assert.equal(venueEventLine(event({ firstDate: "2026-12-12", lastDate: "2026-12-14", startTime: null, priceLine: null, badges: badges() })), "Sat, Dec 12 to Mon, Dec 14");
  assert.equal(venueClock("00:05"), "12:05 am");
  assert.equal(venueClock("12:00"), "12:00 pm");
  assert.equal(venueClock("25:00"), null);
  assert.equal(venueClock(null), null);
  assert.equal(venueHoursCheckedLine("checked Dec 2, 2026"), "Checked Dec 2, 2026 on the official site");
  assert.equal(venueWhereLine({ neighbourhood: null, city: "Kyoto" }), "Kyoto");
});

test("E1 Details: the venue name is a link only when the event carries a venue page", () => {
  const linked = eventDetailsContent({ venue: "Yasaka Shrine", area: "Gion", venuePagePath: "/venues/kyoto/yasaka-shrine" });
  const row = linked.sections.find((s) => s.testId === "section-location")!.rows!.find((r) => r.testId === "details-row-venue")!;
  assert.equal(row.href, "/venues/kyoto/yasaka-shrine");
  assert.deepEqual(row.link, { label: "See what's on here", href: "/venues/kyoto/yasaka-shrine", testId: "details-link-venue-page" });
  const html = renderToString(<DetailsRowLine row={row} />);
  assert.match(html, /<a href="\/venues\/kyoto\/yasaka-shrine"[^>]*data-testid="details-row-venue-link"[^>]*>Yasaka Shrine<\/a>/);
  assert.match(text(html), /See what's on here/);

  for (const path of [null, undefined, "", "https://elsewhere.example/venues/x", "/events/abc"]) {
    const plain = eventDetailsContent({ venue: "Yasaka Shrine", venuePagePath: path as any });
    const plainRow = plain.sections.find((s) => s.testId === "section-location")!.rows!.find((r) => r.testId === "details-row-venue")!;
    assert.equal(plainRow.href, undefined);
    assert.equal(plainRow.link, undefined);
    const plainHtml = renderToString(<DetailsRowLine row={plainRow} />);
    assert.doesNotMatch(plainHtml, /<a /);
    assert.match(plainHtml, /Yasaka Shrine/);
  }
  assert.match(read("client/src/components/details/EventDetails.tsx"), /venuePagePath: eventVenuePage\(event\)\?\.path/);
});

test("E2 feed tile: the venue name is a link only when the feed row carries a venue page", () => {
  const data = { title: "Gion craft market", date: "2026-12-13", venueName: "Yasaka Shrine" };
  const venuePart = (d: Record<string, unknown>) =>
    bentoFront({ kind: "event", id: "fe-1", data: d } as any, { city: "Kyoto", timeZone: "Asia/Tokyo" }).meta.find((p) => p.text === "Yasaka Shrine");
  assert.equal(venuePart({ ...data, venuePage: { name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine" } })?.href, "/venues/kyoto/yasaka-shrine");
  assert.ok(venuePart(data));
  assert.equal(venuePart(data)?.href ?? null, null);
  assert.equal(venuePart({ ...data, venuePage: null })?.href ?? null, null);
  assert.equal(venuePart({ ...data, venuePage: { path: "https://elsewhere.example/" } })?.href ?? null, null);
  assert.equal(eventVenuePage({ venuePage: { name: "X", path: "/venues/kyoto/x" } })?.path, "/venues/kyoto/x");
  assert.equal(eventVenuePage({}), null);
  assert.equal(eventVenuePage(null), null);
});

test("E3 'Venues with upcoming events' is hidden when empty and lists venue links otherwise", () => {
  assert.equal(renderToString(<VenuesRow venues={[]} />), "");
  assert.equal(renderToString(<VenuesRow venues={null} />), "");
  assert.equal(renderToString(<VenuesRow venues={[{ name: "Quiet Hall", cityKey: "kyoto", slug: "quiet-hall", path: "/venues/kyoto/quiet-hall", neighbourhood: null, upcomingCount: 0 }]} />), "");
  const html = renderToString(
    <VenuesRow
      venues={[
        { name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine", neighbourhood: "Gion", upcomingCount: 3 },
        { name: "Kenninji", cityKey: "kyoto", slug: "kenninji", path: "/venues/kyoto/kenninji", neighbourhood: "Gion", upcomingCount: 1 },
      ]}
    />,
  );
  const t = text(html);
  assert.match(t, /Venues with upcoming events/);
  assert.doesNotMatch(t, /Popular venues/);
  assert.match(html, /href="\/venues\/kyoto\/yasaka-shrine"[^>]*data-testid="venue-link-yasaka-shrine"/);
  assert.match(t, /3 upcoming events/);
  assert.match(t, /1 upcoming event(?!s)/);
  assert.equal(upcomingEventsLabel(1), "1 upcoming event");
  assert.equal(VENUE_PAGE_COPY.venuesRowTitle, "Venues with upcoming events");
  const city = read("client/src/pages/discover-location.tsx");
  assert.match(city, /<VenuesWithEventsRow city=\{city\} neighborhood=\{neighbourhoodFilter\} \/>/);
  assert.match(read("client/src/components/venues/VenuesWithEventsRow.tsx"), /\/api\/venues\/\$\{encodeURIComponent\(city\)\}\/upcoming/);
});
