/**
 * Planning ideas 12, 15 and 17, today mode's desktop NEXT card (idea 6) and the map caption.
 * No network, no database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import * as React from "react";
(globalThis as any).React = React;
import { planToBook, planToBookLabel, type ToBookItem } from "@shared/plan-to-book";
import {
  PLAN_SHARE_GOING_NAMES_CAP,
  PLAN_SHARE_SHOW_GOING_KEY,
  planShareFirstName,
  planShareGoingNames,
  planShareShowsGoing,
} from "@shared/plan-share";
import { r3Readiness } from "../r3-readiness";
import { mapCaptionFor, MAP_PINS_CAPTION } from "../r3-landing";
import { R3_LANDING_COPY } from "../r3-facts";
import { PhoneNextCard } from "../../components/r3/PhoneDays";
import { PlanShareView, planShareReplyPrivacyLine } from "../../pages/plan-share";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const NOW = new Date("2026-12-11T12:00:00Z");

const item = (over: Partial<ToBookItem>): ToBookItem => ({
  id: "i",
  dayNumber: 1,
  itemType: "activity",
  providerServiceId: null,
  partnerBookable: false,
  bookingStatus: null,
  ...over,
});

test("idea 12: Finalize opens the chooser and finalizes only at the choice", () => {
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  const press = board.match(/const runFinalize = \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(press);
  assert.match(press![0], /setFinalizeOpen\(true\)/);
  assert.doesNotMatch(press![0], /mutate|apiRequest/, "the press finalizes nothing");
  assert.match(board, /onPick=\{async \(lane\) => \{\n\s+await finalizePlanMutation\.mutateAsync\(\{ path: lane \}\);/);
  const modal = read("client/src/components/plancard/FinalizeBookingModal.tsx");
  assert.match(modal, /onPick/);
});

test("idea 15: the count is bookable stops in a day that are not booked and have no live quote", () => {
  const items = [
    item({ id: "a", providerServiceId: "svc" }),
    item({ id: "b", partnerBookable: true }),
    item({ id: "c", providerServiceId: "svc", bookingStatus: "confirmed" }),
    item({ id: "d", providerServiceId: "svc", bookingStatus: "cancelled" }),
    item({ id: "e", providerServiceId: "svc" }),
    item({ id: "f", providerServiceId: "svc" }),
    item({ id: "g" }),
    item({ id: "idea", providerServiceId: "svc", dayNumber: null }),
    item({ id: "stay", providerServiceId: "svc", itemType: "accommodation" }),
  ];
  const quotes = [
    { itineraryItemId: "e", status: "requested", expiresAt: null },
    { itineraryItemId: "f", status: "quoted", expiresAt: "2026-12-01T00:00:00Z" },
  ];
  // a, b, d (its booking ended) and f (its quote expired) are to book; c is booked; e has a live request.
  assert.deepEqual(planToBook(items, quotes, NOW), { bookable: 6, toBook: 4 });
  assert.deepEqual(planToBook([], [], NOW), { bookable: 0, toBook: 0 });
});

test("idea 15: the list count agrees with the board's readiness count on the same plan", () => {
  const stops = [
    { id: "a", providerServiceId: "svc", startTime: "10:00" },
    { id: "b", affiliateBooking: { bookingToken: "t" }, startTime: "11:00" },
    { id: "c", providerServiceId: "svc", booking: { status: "confirmed" }, startTime: "12:00" },
    { id: "e", providerServiceId: "svc", startTime: "13:00" },
    { id: "g", startTime: "14:00" },
  ];
  const quotes = [{ itineraryItemId: "e", lifecycle: "requested" }];
  const board = r3Readiness({ columns: [{ day: 1, stops }], quotes: quotes as any, quotesReady: true, fixedTimes: [] });
  const list = planToBook(
    [
      item({ id: "a", providerServiceId: "svc" }),
      item({ id: "b", partnerBookable: true }),
      item({ id: "c", providerServiceId: "svc", bookingStatus: "confirmed" }),
      item({ id: "e", providerServiceId: "svc" }),
      item({ id: "g" }),
    ],
    [{ itineraryItemId: "e", status: "requested", expiresAt: null }],
    NOW,
  );
  assert.equal(list.toBook, board.toBook!.count);
});

test("idea 15: the row says the count, a clean ready state at zero, and nothing when nothing can be booked", () => {
  assert.equal(planToBookLabel({ bookable: 3, toBook: 2 }), "2 to book");
  assert.equal(planToBookLabel({ bookable: 3, toBook: 0 }), "All booked");
  assert.equal(planToBookLabel({ bookable: 0, toBook: 0 }), null);
  assert.equal(planToBookLabel(undefined), null, "no count from the server draws nothing");
  const bar = read("client/src/components/r3/TopBar.tsx");
  assert.match(bar, /planToBookLabel\(p\.toBook\) \? \(/);
  assert.match(bar, /data-testid="r3-plan-row-to-book"/);
  // Both list handlers add the count, and a failed read leaves the key off.
  for (const file of ["server/routes.ts", "server/routes/trips.routes.ts"]) {
    assert.match(read(file), /res\.json\(await withToBookCounts\(await withOccasionLabels\(trips as any\[\]\)\)\);/);
  }
  const svc = read("server/services/plan-to-book-counts.service.ts");
  assert.match(svc, /catch \(err\) \{[\s\S]*?return rows;/);
});

test("idea 17: off by default, and only an exact true turns it on", () => {
  assert.equal(planShareShowsGoing(null), false);
  assert.equal(planShareShowsGoing({}), false);
  assert.equal(planShareShowsGoing({ [PLAN_SHARE_SHOW_GOING_KEY]: "true" }), false);
  assert.equal(planShareShowsGoing({ [PLAN_SHARE_SHOW_GOING_KEY]: true }), true);
  // The general plan rails cannot set it: it is a server-owned preference key.
  assert.match(
    read("server/services/trip-profile-overlay.service.ts"),
    /SERVER_OWNED_TRIP_PREFERENCE_KEYS = \[TRIP_PROFILE_OVERLAY_KEY, PLAN_OPENS_ON_KEY, PLAN_SHARE_SHOW_GOING_KEY\]/,
  );
  const route = read("server/routes/plan-share.routes.ts");
  assert.match(route, /const showGoingBody = z\.object\(\{ showGoing: z\.boolean\(\) \}\)\.strict\(\);/);
});

test("idea 17: first names of Going replies only, never a last name, an email or another answer", () => {
  assert.equal(planShareFirstName("  Aiko   Tanaka "), "Aiko");
  assert.equal(planShareFirstName("mail@example.com"), null);
  assert.equal(planShareFirstName(""), null);
  const names = planShareGoingNames([
    { name: "Aiko Tanaka", status: "going" },
    { name: "Maybe Person", status: "maybe" },
    { name: "Nope Person", status: "declined" },
    { name: "ben@example.com", status: "going" },
    { name: "Ben Secretlast", status: "going" },
  ]);
  assert.deepEqual(names, ["Aiko", "Ben"]);
  const many = Array.from({ length: PLAN_SHARE_GOING_NAMES_CAP + 5 }, (_, i) => ({ name: `Guest${i} Last`, status: "going" }));
  assert.equal(planShareGoingNames(many).length, PLAN_SHARE_GOING_NAMES_CAP);
  // The payload carries the key only when the owner turned it on.
  const svc = read("server/services/plan-share.service.ts");
  assert.match(svc, /const goingNames = planShareShowsGoing\(trip\.preferences\)\n\s+\? planShareGoingNames\(/);
  assert.match(svc, /eq\(planShareRsvps\.status, "going"\)/);
  assert.match(svc, /\.\.\.\(goingNames \? \{ going: goingNames \} : \{\}\),/);
});

test("idea 17: the guest page lists the names only when the payload carries them", () => {
  const base: any = {
    plan: { title: "Autumn in Kyoto", destinationCity: "Kyoto", datesConfirmed: false, group: "trips" },
    ownerFirstName: "Maya",
    events: [],
    days: [],
    rsvpSummary: { going: 2, maybe: 1, declined: 0 },
    rsvpOpen: true,
    heartsEnabled: false,
  };
  const off = renderToString(createElement(PlanShareView, { data: base }));
  assert.doesNotMatch(off, /plan-share-going/);
  const on = renderToString(createElement(PlanShareView, { data: { ...base, going: ["Aiko", "Ben"] } }));
  assert.match(on, /data-testid="plan-share-going"/);
  assert.match(on, /Who&#x27;s coming/);
  assert.equal((on.match(/data-testid="plan-share-going-name"/g) ?? []).length, 2);
  // The form tells a friend before they answer, whenever the switch is on (even with nobody going yet).
  assert.equal(planShareReplyPrivacyLine(false), "Your reply is shown to the plan owner only.");
  assert.match(planShareReplyPrivacyLine(true), /other guests see your first name/);
  const page = read("client/src/pages/plan-share.tsx");
  assert.equal((page.match(/planShareReplyPrivacyLine\(Array\.isArray\(data\.going\)\)/g) ?? []).length, 2);
  assert.doesNotMatch(page, />Your reply is shown to the plan owner only\.</);
  const empty = renderToString(createElement(PlanShareView, { data: { ...base, going: [] } }));
  assert.doesNotMatch(empty, /plan-share-going/, "on with nobody going draws no empty box");
  // The owner's switch sends the one flag and reads the server's state.
  const pop = read("client/src/components/r3/SharePopover.tsx");
  assert.match(pop, /checked=\{state\?\.showGoing === true\}/);
  assert.match(pop, /\{ showGoing: on \}/);
});

test("today mode: the desktop board draws the phone's NEXT card on the trip's dates", () => {
  const stops = [
    { id: "1", name: "Breakfast", startTime: "08:00" },
    { id: "2", name: "Gion evening walk", startTime: "18:00" },
    { id: "3", name: "Tea", startTime: "15:30" },
  ];
  const html = renderToString(createElement(PhoneNextCard, { stops, nowClock: "12:00", idPrefix: "r3-next", className: "mt-3 max-w-md" }));
  assert.match(html, /data-testid="r3-next"/);
  assert.match(html, /data-testid="r3-next-label"[^>]*>NEXT</);
  assert.match(html, /Tea/);
  assert.match(html, /15:30/);
  assert.doesNotMatch(html, /Gion/, "one stop: the next one");
  assert.equal(renderToString(createElement(PhoneNextCard, { stops, nowClock: "23:00", idPrefix: "r3-next" })), "", "nothing left today draws nothing");
  // The phone's card keeps its own ids.
  assert.match(renderToString(createElement(PhoneNextCard, { stops, nowClock: "12:00" })), /data-testid="r3-phone-next"/);
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(board, /\{!occasionMode && desktop && todayDay != null \? \(\n\s+<PhoneNextCard stops=\{columns\.find\(\(c\) => c\.day === todayDay\)\?\.stops \?\? \[\]\} nowClock=\{clockIn\(planZone\)\} idPrefix="r3-next"/);
});

test("map caption: the empty-state line shows only while no pin is drawn", () => {
  assert.equal(mapCaptionFor(0), R3_LANDING_COPY.pinsAppear);
  assert.equal(mapCaptionFor(3), MAP_PINS_CAPTION);
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  // The caption reads the map's own located count, the one the "3 of 5 stops on the map" line reads.
  assert.match(board, /\{mapCaptionFor\(mapCounts\.located\)\}/);
  assert.doesNotMatch(board, /s\?\.latitude && s\?\.longitude\) \? "Pins only/);
});
