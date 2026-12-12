/**
 * Plain-language search on the client: the feed adapter, the pins, the views and the two mounts.
 * Pure renders and source reads; no network.
 *
 * Run: npx tsx --test client/src/lib/__tests__/plain-search-ui.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { filterPlainItems, parsePlainQuery, plainRelaxations, toggleQuickFilter, EMPTY_PLAIN_FILTERS } from "@shared/plain-language-search";
import { PLS_COPY, PLS_PICKER_STARTERS, buildPlainItems, feedStarters, plainPins, plainSearchShown, relaxationLabel } from "@/lib/plain-search";
import { PlainActiveBar, PlainQuickFilters, PlainResultRow, PlainZeroMatch } from "@/components/plain-search/PlainSearch";
import { pickerCitySlug, pickerPlainSearch, planDayIso } from "@/components/r3/AddItemPicker";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const TOKYO = "Asia/Tokyo";
const NOW = new Date("2027-04-07T01:00:00Z");
const ctx = { now: NOW, timeZone: TOKYO };

const SOURCE = {
  neighborhoods: [
    { name: "Gion", slug: "gion", centroidLat: "35.0036", centroidLng: "135.7748", gems: [
      { id: "g1", placeName: "Yasaka Shrine", placeType: "shrine", neighborhood: "gion", hours: "Open 24 hours", admission: "Free", sourceUrl: "https://example.org/a" },
    ] },
    { name: "Downtown / Kawaramachi", slug: "downtown_kawaramachi", centroidLat: "35.0044", centroidLng: "135.7686", gems: [] },
  ],
  gems: [
    { id: "g1", placeName: "Yasaka Shrine", placeType: "shrine", neighborhood: "gion", hours: "Open 24 hours", admission: "Free", sourceUrl: "https://example.org/a" },
    { id: "g2", placeName: "Unsourced garden", placeType: "attraction", neighborhood: "gion", hours: "Open 24 hours", admission: "Free", sourceUrl: null },
    { id: "g3", placeName: "Soba house", placeType: "restaurant", neighborhood: "downtown_kawaramachi" },
  ],
  events: [
    { id: "ce-walk", sourceId: "walk", provider: "city_events", planKind: "city_event", title: "Gion lantern walk", areaName: "Gion", venueName: "Hanamikoji", date: "2027-04-10", startTime: "18:00", located: true, latitude: "35.0030", longitude: "135.7752" },
    { id: "fever-1", provider: "fever", title: "Candlelight concert", areaName: "Gion", date: "2027-04-10", startTime: "19:00", isFree: true, price: 0, latitude: "35.0040", longitude: "135.7760" },
  ],
  services: [{ id: "s1", serviceName: "Free walking tour", neighborhood: "gion", price: "0.00", categoryName: "Tours" }],
};
const built = buildPlainItems(SOURCE, "Kyoto");
const parseCtx = { areas: built.areas, timeZoneKnown: true };
const find = (text: string) => filterPlainItems(built.items, parsePlainQuery(text, parseCtx), ctx).map((i) => i.title);

describe("the feed adapter", () => {
  it("lists each thing once and reads an area by either half of its name", () => {
    assert.equal(built.items.filter((i) => i.title === "Yasaka Shrine").length, 1);
    assert.deepEqual(parsePlainQuery("dinner in kawaramachi", parseCtx).area, { key: "downtown-kawaramachi", label: "Downtown / Kawaramachi" });
    assert.deepEqual(find("dinner downtown"), ["Soba house"]);
  });

  it("free is our own sourced fact line: never a partner's zero price, a provider's zero-priced listing or an unsourced note", () => {
    assert.deepEqual(find("free"), ["Yasaka Shrine"]);
    const fever = built.items.find((i) => i.title === "Candlelight concert")!;
    assert.equal(fever.kind, "partner_event");
    assert.equal(built.items.find((i) => i.title === "Free walking tour")!.kind, "listing");
    assert.deepEqual(find("free saturday evening in gion"), ["Yasaka Shrine"]);
  });

  it("a place takes its area's center as its pin, and an event its own venue", () => {
    const results = filterPlainItems(built.items, parsePlainQuery("saturday evening in gion", parseCtx), ctx);
    assert.deepEqual(results.map((i) => i.title), ["Gion lantern walk", "Candlelight concert", "Yasaka Shrine", "Unsourced garden"]);
    const { pins, located } = plainPins(results);
    assert.equal(located, 4);
    assert.deepEqual(pins.map((p) => [p.kind, p.count]), [["event", 1], ["event", 1], ["area", 2]]);
    assert.equal(pins[2].lat, 35.0036);
  });

  it("the add payload names the content, not a price or a person", () => {
    const walk = built.items.find((i) => i.title === "Gion lantern walk")!;
    assert.deepEqual(walk.addPayload, { title: "Gion lantern walk", city: "Kyoto", type: "city_event", sourceContentId: "walk" });
    assert.deepEqual(Object.keys(built.items.find((i) => i.title === "Yasaka Shrine")!.addPayload).sort(), ["city", "description", "sourceContentId", "title", "type"]);
  });

  it("starter ideas are fixed by us per city, three or four of them", () => {
    assert.equal(feedStarters("kyoto").length, 4);
    assert.equal(feedStarters("lisbon").length, 3);
    assert.equal(PLS_PICKER_STARTERS.length, 3);
    for (const idea of [...feedStarters("kyoto"), ...PLS_PICKER_STARTERS]) assert.ok(plainSearchShown(parsePlainQuery(idea, parseCtx)) || parsePlainQuery(idea, parseCtx).category, idea);
  });
});

describe("the views", () => {
  it("draws a violet chip for a filter and a white chip for a word, each with its own remove button", () => {
    const filters = parsePlainQuery("quiet dinner saturday evening in gion", parseCtx);
    const html = renderToString(<PlainActiveBar filters={filters} count={2} timeLines={{ hours: "Evening is 5 pm to 10 pm, Kyoto time.", date: "Saturday is 10 Apr." }} onRemove={() => {}} onClear={() => {}} />);
    assert.equal((html.match(/data-chip-kind="filter"/g) ?? []).length, 3);
    assert.equal((html.match(/data-chip-kind="text"/g) ?? []).length, 1);
    assert.match(html, /aria-label="Remove Saturday evening"/);
    assert.match(html, /aria-label="Remove quiet"/);
    assert.match(html, /2 results/);
    assert.match(html, /Evening is 5 pm to 10 pm, Kyoto time\. Saturday is 10 Apr\./);
    assert.match(html, /Clear search/);
    assert.equal(renderToString(<PlainActiveBar filters={EMPTY_PLAIN_FILTERS} count={null} timeLines={{ hours: null, date: null }} onRemove={() => {}} onClear={() => {}} />), "");
  });

  it("the quick filters are lit from the same state, and hide the day pills when the city's zone is unknown", () => {
    const lit = renderToString(<PlainQuickFilters filters={toggleQuickFilter(parsePlainQuery("tonight", parseCtx), "free")} onChange={() => {}} timeZoneKnown />);
    assert.match(lit, /aria-pressed="true"[^>]*data-testid="pls-quick-tonight"/);
    assert.match(lit, /aria-pressed="false"[^>]*data-testid="pls-quick-weekend"/);
    assert.match(lit, /aria-pressed="true"[^>]*data-testid="pls-quick-free"/);
    const noZone = renderToString(<PlainQuickFilters filters={EMPTY_PLAIN_FILTERS} onChange={() => {}} timeZoneKnown={false} />);
    assert.doesNotMatch(noZone, /pls-quick-tonight|pls-quick-weekend/);
    assert.match(noZone, /pls-quick-free/);
  });

  it("every result says what it matched, and carries no photo", () => {
    const html = renderToString(<PlainResultRow item={built.items.find((i) => i.title === "Yasaka Shrine")!} matches={["Saturday evening", "free", "Gion"]} addLabel={PLS_COPY.addTo("Day 2")} onAdd={() => {}} />);
    assert.match(html, /Matches: Saturday evening, free, Gion/);
    assert.match(html, /Add to Day 2/);
    assert.match(html, /Open 24 hours/);
    assert.doesNotMatch(html, /<img/);
  });

  it("nothing found offers each one-part removal with its count, most first, and names what narrowed it most", () => {
    const filters = parsePlainQuery("free events saturday evening in gion", parseCtx);
    const options = plainRelaxations(built.items, filters, ctx);
    assert.deepEqual(options.map((o) => [relaxationLabel(o, filters, "Kyoto"), o.count]), [["Include paid options", 2], ["Any kind of place", 1]]);
    const html = renderToString(<PlainZeroMatch filters={filters} options={options} city="Kyoto" typed={null} onPick={() => {}} />);
    assert.match(html, /Nothing free for events on Saturday evening in Gion\./);
    assert.match(html, /Drop one of these to see more:/);
    assert.ok(html.indexOf("Include paid options") < html.indexOf("Any kind of place"));
    assert.match(html, /Free narrowed this the most\./);
    const none = renderToString(<PlainZeroMatch filters={parsePlainQuery("zzzz", parseCtx)} options={[]} city="Kyoto" typed="zzzz" onPick={() => {}} />);
    assert.match(none, /Nothing matches &quot;zzzz&quot;\./);
    assert.match(none, /Try fewer words, or tap one of the ideas above\./);
  });
});

describe("the picker", () => {
  it("works out the plan day's date only from chosen dates", () => {
    assert.equal(planDayIso("2027-04-09", 2), "2027-04-10");
    assert.equal(planDayIso("2027-04-30T00:00:00.000Z", 3), "2027-05-02");
    assert.equal(planDayIso(null, 2), null);
    assert.equal(planDayIso("2027-04-09", null), null);
    assert.equal(pickerCitySlug("Kyoto, Japan"), "kyoto");
    assert.equal(pickerCitySlug(null), null);
  });

  it("keeps the plan's day: an event on another day is out, a place is in", () => {
    const filters = parsePlainQuery("gion", parseCtx);
    const sat = pickerPlainSearch(built.items, filters, { iso: "2027-04-10", label: "Day 2" }, ctx).results.map((i) => i.title);
    const fri = pickerPlainSearch(built.items, filters, { iso: "2027-04-09", label: "Day 1" }, ctx).results.map((i) => i.title);
    assert.ok(sat.includes("Gion lantern walk"));
    assert.ok(!fri.includes("Gion lantern walk"));
    assert.ok(fri.includes("Yasaka Shrine"));
    assert.deepEqual(pickerPlainSearch(built.items, EMPTY_PLAIN_FILTERS, null, ctx), { results: [], options: [] });
  });

  it("searches our own guide, says Add to the day, and keeps the Search Google for more button", () => {
    const src = read("client/src/components/r3/AddItemPicker.tsx");
    assert.match(src, /\/api\/discover\/location\/\$\{citySlug\}/);
    assert.match(src, /PLS_COPY\.addTo\(`Day \$\{target\.dayNumber\}`\)/);
    assert.match(src, /data-testid="add-item-google"/);
    assert.match(src, /Search Google for more/);
    assert.match(src, /inputTestId="add-item-search"/);
  });
});

describe("the feed mount", () => {
  const page = read("client/src/pages/discover-location.tsx");
  it("puts the plain-words box above the quick filters and keeps one filter state", () => {
    const box = page.indexOf("<PlainSearchBox");
    const quick = page.indexOf("<PlainQuickFilters");
    const rail = page.indexOf("<SpineChipRail active={spineFilter}");
    assert.ok(box > 0 && box < quick && quick < rail);
    assert.match(page, /setActiveFilterOnly\(next\.category\?\.id \?\? "all"\)/);
    assert.match(page, /setPlainOnly\(\(current\) => setPlainCategory\(/);
    assert.equal((page.match(/useState<PlainFilters>/g) ?? []).length, 1);
  });

  it("reads the payload the page already holds, with the city's own zone and no fallback", () => {
    assert.match(page, /typeof data\?\.cityTimeZone === "string" && data\.cityTimeZone \? data\.cityTimeZone : null/);
    assert.doesNotMatch(read("client/src/lib/plain-search.ts") + read("client/src/components/plain-search/PlainSearch.tsx"), /fetch\(|resolvedOptions|apiRequest/);
  });

  it("the map is our own tiles and pins", () => {
    const map = read("client/src/components/plain-search/PlainPinsMap.tsx");
    assert.match(map, /\/api\/maps\/tiles/);
    assert.match(map, /OpenStreetMap contributors/);
    assert.doesNotMatch(map, /google/i);
  });
});
