/**
 * A plan stop's live source details (Leon, Dec 11 2026): the batched lookup, the licensed-photo rule, and the row
 * thumbnail, stop sheet and lightbox that draw it.
 *
 * The lookup is tested through injected fetchers, so the "one query per kind" claim is counted, not asserted in prose.
 * No network, no database, no AI, no mail, no Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import * as React from "react";
import { Router } from "wouter";
(globalThis as any).React = React;
import {
  STOP_SOURCE_KINDS,
  buildOne,
  resolveStopSourceDetails,
  stopSourceKey,
  usablePhotoUrl,
  type SourceRow,
  type StopSourceFetchers,
  type StopSourceKind,
} from "@shared/stop-source-details";
import { stopCoverPhoto, stopDetailsPath, stopDurationLabel, stopPriceLabel, stopTransportLines, hoursNotChecked } from "../r3-stop-source";
import { StopSheet } from "../../components/r3/StopSheet";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const GEM_CREDIT =
  "Marco Almbauer / Wikimedia Commons, CC0. Source: https://commons.wikimedia.org/wiki/File:Romon.jpg License: https://creativecommons.org/publicdomain/zero/1.0/";
const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/Romon.jpg/960px-Romon.jpg";

const ROWS: Record<StopSourceKind, Record<string, SourceRow>> = {
  listing: {
    "svc-1": {
      status: "active", approvalStatus: "approved", serviceImage: "/uploads/tea.jpg", description: "A tea ceremony in Gion.",
      durationMinutes: 90, price: "80.00", priceType: "fixed", showPrice: true,
      transportProvided: "yes", pickupAvailable: true, pickupAddress: "Kyoto Station", meetingPoint: "Yasaka Shrine gate", dropOffPoint: "Gion Shijo",
    },
    "svc-quote": { status: "active", approvalStatus: "approved", price: "500.00", priceType: "custom_quote", showPrice: true },
    "svc-hidden-price": { status: "active", approvalStatus: "approved", price: "120.00", priceType: "fixed", showPrice: false },
    "svc-482": {
      status: "active", approvalStatus: "approved", price: "40", priceType: "fixed", showPrice: true, transportProvided: "yes",
      transportState: "not_included", transportPickupType: "station", transportPickupPlace: "Saga-Arashiyama", transportNote: "Meet by the north exit.",
    },
    "svc-draft": { status: "active", approvalStatus: "submitted", serviceImage: "/uploads/x.jpg", price: "10" },
  },
  affiliate_product: {
    "prod-1": { isActive: true, editorialDescription: "Our reviewed words.", duration: "3 hours", price: "55.00", currency: "EUR", imageUrl: "https://partner.example/p.jpg", affiliateUrl: "https://partner.example/buy" },
  },
  gem: {
    "gem-1": { city: "Kyoto", hiddenAt: null, description: "The gate at dawn.", descriptionHiddenAt: null, priceRange: "$$", imageUrl: COMMONS, imageCredit: GEM_CREDIT },
    "gem-nocredit": { city: "Kyoto", hiddenAt: null, imageUrl: COMMONS, imageCredit: null },
    "gem-google": { city: "Kyoto", hiddenAt: null, imageUrl: "https://lh3.googleusercontent.com/p/abc", imageCredit: GEM_CREDIT },
  },
  event: { "fever-1": { editorialDescription: "A candlelight concert.", minPrice: "30", maxPrice: "60", currency: "USD", imageUrl: "https://fever.example/i.jpg" } },
  city_event: {
    "kyoto-gion-matsuri-2027": { withdrawnAt: null, imagePath: "/events/gion.jpg", imageAuthor: "Jane Doe", imageLicense: "CC BY-SA 4.0", imageSource: "Wikimedia Commons", imageAuthorUrl: "https://commons.wikimedia.org/wiki/File:Gion.jpg" },
    "ce-author-only": { withdrawnAt: null, imagePath: "/events/x.jpg", imageAuthor: "Jane Doe", imageLicense: null },
  },
  hotel: { "hotel-1": { editorialDescription: "A quiet ryokan.", mainImageUrl: "https://static.cupid.travel/h.jpg" } },
  activity: { "act-1": { editorialDescription: null, durationMinutes: 120, price: "25.00", currency: "USD", imageUrl: "https://partner.example/a.jpg" } },
};

function countingFetchers() {
  const calls: Array<{ kind: StopSourceKind; ids: string[] }> = [];
  const fetchers = Object.fromEntries(
    STOP_SOURCE_KINDS.map((kind) => [
      kind,
      async (ids: string[]) => {
        calls.push({ kind, ids: [...ids] });
        return new Map(ids.filter((id) => ROWS[kind][id]).map((id) => [id, ROWS[kind][id]]));
      },
    ]),
  ) as StopSourceFetchers;
  return { calls, fetchers };
}

const REFS = [
  { itemId: "i1", providerServiceId: "svc-1" },
  { itemId: "i2", providerServiceId: "svc-quote" },
  { itemId: "i3", providerServiceId: "svc-1" }, // the same listing twice: asked once
  { itemId: "i4", affiliateProductId: "prod-1" },
  { itemId: "i5", contentType: "gem", contentId: "gem-1" },
  { itemId: "i6", contentType: "event", contentId: "fever-1" },
  { itemId: "i7", contentType: "city_event", contentId: "kyoto-gion-matsuri-2027" },
  { itemId: "i8", contentType: "hotel", contentId: "hotel-1" },
  { itemId: "i9", contentType: "activity", contentId: "act-1" },
  { itemId: "custom" }, // typed by hand
  { itemId: "gone", providerServiceId: "svc-missing" },
  { itemId: "odd", contentType: "neighborhood", contentId: "n1" },
];

test("the lookup is batched: one call per kind with every id, and none for a kind no stop names", async () => {
  const { calls, fetchers } = countingFetchers();
  const out = await resolveStopSourceDetails(REFS, fetchers);
  assert.equal(calls.length, 7, "seven kinds, seven calls, for twelve stops");
  assert.deepEqual(calls.find((c) => c.kind === "listing")!.ids.sort(), ["svc-1", "svc-missing", "svc-quote"], "ids are de-duplicated");
  for (const kind of STOP_SOURCE_KINDS) assert.equal(calls.filter((c) => c.kind === kind).length, 1, kind);
  assert.deepEqual(Object.keys(out).sort(), ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8", "i9"]);
  assert.equal(out.custom, undefined, "a stop with no source row has no details");
  assert.equal(out.gone, undefined, "a reference to a row that is gone has no details");
  assert.equal(out.odd, undefined, "an unknown content type is not a source");

  const only = countingFetchers();
  await resolveStopSourceDetails([{ itemId: "a", contentType: "gem", contentId: "gem-1" }, { itemId: "b" }], only.fetchers);
  assert.deepEqual(only.calls.map((c) => c.kind), ["gem"], "a plan with only gems asks only the gem table");

  // A failing table costs its own stops and nothing else.
  const broken = countingFetchers();
  broken.fetchers.gem = async () => { throw new Error("down"); };
  const partial = await resolveStopSourceDetails(REFS, broken.fetchers);
  assert.equal(partial.i5, undefined);
  assert.ok(partial.i1);
});

test("each reference kind: what is read, and which stop a reference names", () => {
  assert.deepEqual(stopSourceKey({ itemId: "x", providerServiceId: "s", affiliateProductId: "p", contentType: "gem", contentId: "g" }), { kind: "listing", id: "s" });
  assert.deepEqual(stopSourceKey({ itemId: "x", affiliateProductId: "p" }), { kind: "affiliate_product", id: "p" });
  assert.deepEqual(stopSourceKey({ itemId: "x", contentType: "city_event", contentId: "c" }), { kind: "city_event", id: "c" });
  assert.equal(stopSourceKey({ itemId: "x" }), null);

  const listing = buildOne("listing", "svc-1", ROWS.listing["svc-1"])!;
  assert.deepEqual(listing.photo, { url: "/uploads/tea.jpg", source: "ours" });
  assert.equal(listing.description, "A tea ceremony in Gion.");
  assert.equal(listing.durationMinutes, 90);
  assert.deepEqual(listing.price, { kind: "amount", amount: 80, currency: "USD" });
  assert.equal(listing.detailsPath, "/services/svc-1");
  assert.deepEqual(listing.transport, { state: "included", pickupPlace: "Kyoto Station", meetingPoint: "Yasaka Shrine gate", dropOffPoint: "Gion Shijo" });

  // "By quote" is preserved: a quote-only listing and a hidden price both read it, never an amount.
  assert.deepEqual(buildOne("listing", "svc-quote", ROWS.listing["svc-quote"])!.price, { kind: "quote" });
  assert.deepEqual(buildOne("listing", "svc-hidden-price", ROWS.listing["svc-hidden-price"])!.price, { kind: "quote" });
  // Migration 482's stated answer wins over the older flag where the database has it.
  assert.deepEqual(buildOne("listing", "svc-482", ROWS.listing["svc-482"])!.transport, {
    state: "not_included", pickupType: "station", pickupPlace: "Saga-Arashiyama", note: "Meet by the north exit.",
  });
  assert.equal(buildOne("listing", "svc-draft", ROWS.listing["svc-draft"]), null, "an unapproved listing shows nothing");

  const gem = buildOne("gem", "gem-1", ROWS.gem["gem-1"])!;
  assert.equal(gem.photo?.url, COMMONS);
  assert.equal(gem.photo?.credit, GEM_CREDIT);
  assert.deepEqual(gem.price, { kind: "band", label: "$$" });
  assert.equal(gem.detailsPath, "/discover/location/Kyoto?gem=gem-1");

  const cityEvent = buildOne("city_event", "kyoto-gion-matsuri-2027", ROWS.city_event["kyoto-gion-matsuri-2027"])!;
  assert.equal(cityEvent.photo?.author, "Jane Doe");
  assert.equal(cityEvent.photo?.licence, "CC BY-SA 4.0");
  assert.equal(cityEvent.detailsPath, "/events/kyoto-gion-matsuri-2027");

  const fever = buildOne("event", "fever-1", ROWS.event["fever-1"])!;
  assert.deepEqual(fever.price, { kind: "amount", amount: 30, currency: "USD", from: true });
  assert.equal(fever.detailsPath, undefined, "no Details page of ours for a partner event");

  assert.deepEqual(buildOne("hotel", "hotel-1", ROWS.hotel["hotel-1"]), { kind: "hotel", description: "A quiet ryokan." });
  assert.deepEqual(buildOne("activity", "act-1", ROWS.activity["act-1"]), { kind: "activity", durationMinutes: 120, price: { kind: "amount", amount: 25, currency: "USD" } });
  const product = buildOne("affiliate_product", "prod-1", ROWS.affiliate_product["prod-1"])!;
  assert.equal(product.durationText, "3 hours");
  assert.equal(product.description, "Our reviewed words.");
});

test("photos are licensed only, and no partner or external URL leaves the server", () => {
  // Unlicensed: a partner image, a gem with no credit, a city event with an author and no licence.
  for (const [kind, id] of [["event", "fever-1"], ["hotel", "hotel-1"], ["activity", "act-1"], ["affiliate_product", "prod-1"], ["gem", "gem-nocredit"], ["city_event", "ce-author-only"]] as const) {
    assert.equal(buildOne(kind, id, ROWS[kind][id])!.photo, undefined, `${kind} ${id}`);
  }
  // Never a Google photo, whatever credit sits beside it.
  assert.equal(buildOne("gem", "gem-google", ROWS.gem["gem-google"])!.photo, undefined);
  assert.equal(usablePhotoUrl("https://maps.googleapis.com/maps/api/place/photo?x=1"), null);
  assert.equal(usablePhotoUrl("https://lh3.googleusercontent.com/p/abc"), null);
  assert.equal(usablePhotoUrl("javascript:alert(1)"), null);
  assert.equal(usablePhotoUrl("//evil.example/x.jpg"), null);
  assert.equal(usablePhotoUrl("/uploads/a.jpg"), "/uploads/a.jpg");

  // Nothing built carries a partner or booking URL.
  const all = JSON.stringify(Object.entries(ROWS).flatMap(([kind, rows]) => Object.entries(rows).map(([id, row]) => buildOne(kind as StopSourceKind, id, row))));
  assert.doesNotMatch(all, /partner\.example|fever\.example|cupid\.travel|affiliateUrl|bookingUrl|productUrl/);

  // The client's second layer: a gem credit is parsed, and a credit with no licence is not a photo.
  const cover = stopCoverPhoto({ sourceDetails: buildOne("gem", "gem-1", ROWS.gem["gem-1"]) });
  assert.equal(cover?.author, "Marco Almbauer / Wikimedia Commons");
  assert.equal(cover?.licence, "CC0");
  assert.equal(stopCoverPhoto({ sourceDetails: { kind: "gem", photo: { url: COMMONS, source: "wikimedia", credit: "Someone" } } }), null);
  assert.equal(stopCoverPhoto({ sourceDetails: { kind: "city_event", photo: { url: "/e.jpg", source: "x", author: "A" } } }), null);
  assert.equal(stopCoverPhoto({ name: "typed by hand" }), null);
  assert.equal(stopCoverPhoto({ sourceDetails: { kind: "listing", photo: { url: "/uploads/tea.jpg", source: "ours" } } })?.url, "/uploads/tea.jpg");
});

test("the words: price, pickup and transport, duration, the Details path, hours", () => {
  assert.equal(stopPriceLabel({ kind: "quote" }), "By quote");
  assert.equal(stopPriceLabel({ kind: "amount", amount: 80, currency: "USD" }), "$80");
  assert.equal(stopPriceLabel({ kind: "amount", amount: 30, currency: "USD", from: true }), "From $30");
  assert.equal(stopPriceLabel({ kind: "band", label: "$$" }), "$$");
  assert.equal(stopPriceLabel(null), "");
  assert.match(stopPriceLabel({ kind: "amount", amount: 55, currency: "EUR" }), /55/);

  assert.deepEqual(stopTransportLines({ state: "included", pickupType: "hotel", pickupPlace: "Hotel Kanra" }), ["Transport included", "Hotel pickup: Hotel Kanra"]);
  assert.deepEqual(stopTransportLines({ state: "not_included", meetingPoint: "Yasaka Shrine gate" }), ["Transport not included", "Meet at: Yasaka Shrine gate"]);
  assert.deepEqual(stopTransportLines({ pickupPlace: "Kyoto Station", meetingPoint: "Kyoto Station", dropOffPoint: "Gion Shijo" }), ["Pickup: Kyoto Station", "Drop-off: Gion Shijo"]);
  assert.deepEqual(stopTransportLines(undefined), []);

  assert.equal(stopDurationLabel({ kind: "listing", durationMinutes: 90 }), "1h 30m");
  assert.equal(stopDurationLabel({ kind: "affiliate_product", durationText: "3 hours" }), "3 hours");
  assert.equal(stopDetailsPath({ sourceDetails: { kind: "listing", detailsPath: "/services/svc-1" } }), "/services/svc-1");
  assert.equal(stopDetailsPath({ sourceDetails: { kind: "listing", detailsPath: "https://elsewhere.example/x" } }), null, "only our own path");
  assert.equal(stopDetailsPath({ name: "typed by hand" }), null);
  assert.equal(hoursNotChecked([{ label: "Address" }]), true);
  assert.equal(hoursNotChecked([{ label: "Hours" }]), false);
});

const sheet = (stop: any, placeFacts?: any[]) =>
  renderToString(
    // The Details link is a wouter link, which needs a location outside a browser.
    createElement(Router, { ssrPath: "/plans/t1" } as any, createElement(StopSheet, {
      open: true, tripId: "t1", stop, dayLabel: "Thu 1 Apr", timeZone: "Asia/Tokyo", role: "owner", placeFacts,
      askOpen: false, canAsk: false, onAskOpen: () => {}, onAskClose: () => {}, onClose: () => {},
    } as any)),
  );

test("the stop sheet: photo and credit, hours, price, pickup, description, duration and our Details link", () => {
  const out = sheet({ id: "i1", name: "Tea ceremony", startTime: "10:00", sourceDetails: buildOne("listing", "svc-1", ROWS.listing["svc-1"]) });
  assert.match(out, /data-testid="r3-sheet-cover-open"/);
  assert.match(out, /src="\/uploads\/tea\.jpg"/);
  assert.match(out, /Hours not checked yet/, "no stored hours: said honestly");
  assert.match(out, /data-testid="r3-sheet-price"[\s\S]*\$80/);
  assert.match(out, /Pickup and transport/);
  assert.match(out, /Transport included/);
  assert.match(out, /Pickup: Kyoto Station/);
  assert.match(out, /A tea ceremony in Gion\./);
  assert.match(out, /1h 30m/);
  assert.match(out, /href="\/services\/svc-1"[^>]*data-testid="r3-sheet-details-link"|data-testid="r3-sheet-details-link"[^>]*href="\/services\/svc-1"/);
  assert.match(out, /View details/);
  // The only URL in the markup is the close icon's SVG namespace.
  const urls = (out.match(/https?:\/\/[^"<\s]+/g) ?? []).filter((u) => u !== "http://www.w3.org/2000/svg");
  assert.deepEqual(urls, [], "no external link on the sheet");
  assert.doesNotMatch(out, /Official site/);

  // A credited photo carries its credit line under it.
  const gem = sheet({ id: "i5", name: "Fushimi Inari Shrine", sourceDetails: buildOne("gem", "gem-1", ROWS.gem["gem-1"]) });
  assert.match(gem, /data-testid="r3-sheet-cover-credit"[\s\S]*Marco Almbauer/);
  assert.match(gem, /CC0/);

  // "By quote" stays "By quote".
  assert.match(sheet({ id: "i2", name: "Private guide", sourceDetails: buildOne("listing", "svc-quote", ROWS.listing["svc-quote"]) }), /By quote/);
});

test("a stop typed by hand: no photo, no price, no pickup, no Details link, and still an honest hours line", () => {
  const out = sheet({ id: "c1", name: "Walk by the river", startTime: "16:00" });
  assert.doesNotMatch(out, /r3-sheet-cover|r3-sheet-price|r3-sheet-transport|r3-sheet-details-link|r3-sheet-description/);
  assert.match(out, /Hours not checked yet/);
});

test("the row thumbnail and the lightbox are wired where a render test cannot reach", () => {
  const days = read("client/src/components/r3/DaysBoard.tsx");
  assert.match(days, /const cover = stopCoverPhoto\(stop\);[\s\S]{0,400}return cover \? \([\s\S]{0,400}onDetails\?\.\(stop[\s\S]{0,120}data-testid="r3-stop-thumb"[\s\S]{0,160}className="h-11 w-11 shrink-0 rounded-lg object-cover"/, "44px, rounded, only with a licensed photo, and it opens the stop sheet");
  assert.match(read("client/src/components/r3/PhoneDays.tsx"), /data-testid="r3-phone-stop-thumb"/);
  const sheetSrc = read("client/src/components/r3/StopSheet.tsx");
  assert.match(sheetSrc, /onClick=\{\(\) => setLightbox\(true\)\}/);
  assert.match(sheetSrc, /data-testid="r3-photo-lightbox"[\s\S]*data-testid="r3-photo-lightbox-close"[\s\S]*data-testid="r3-photo-lightbox-credit"/);
  // The plan read asks once for the whole plan, outside the per-item map.
  const read_ = read("server/services/trip-plan.service.ts");
  assert.equal(read_.match(/loadStopSourceDetails\(/g)?.length, 1);
  const svc = read("server/services/stop-source-details.service.ts");
  assert.equal(svc.match(/inArray\(/g)?.length, 7, "one IN query per source table");
  assert.doesNotMatch(svc, /affiliateUrl|productUrl|bookingUrl|ticketUrl|mainImageUrl|thumbnailUrl/, "no partner URL or partner image is selected");
});
