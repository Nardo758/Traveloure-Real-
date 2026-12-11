/**
 * Plan legs and the one getting-there rule (travel-time board section 5, board-plan-legs; strings T23 to T27,
 * N49 to N52). No network, no database, no map.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import * as React from "react";
(globalThis as any).React = React;
import {
  chainDayLegs,
  estimateTravel,
  gettingThere,
  gettingThereChip,
  gettingThereDetails,
  gettingThereLegLine,
  pickupReplacesInboundLeg,
  planLogistics,
  resolveStopFacts,
  tooTightNote,
  tooTightPairs,
  travelTimeText,
  type GettingThereItem,
  type TravelLookup,
} from "@shared/getting-there";
import { r3LegRows } from "../r3-logistics";
import { LegLine, TightNote } from "../../components/r3/LegLine";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const GION = { lat: 35.0037, lng: 135.7751 };
const NISHIKI = { lat: 35.005, lng: 135.7649 };
const ARASHIYAMA = { lat: 35.0094, lng: 135.6668 };
const STATION = { lat: 34.9858, lng: 135.7588 };
const train: TravelLookup = (from, to) => (from && to ? { minutes: 35, mode: "transit", estimated: false, routed: true } : null);
const item = (over: Partial<GettingThereItem>): GettingThereItem => ({ transport: null, point: GION, pickupPoint: null, bookable: true, ...over });
const stop = (id: string, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  resolveStopFacts({ item: { id, title: id, dayNumber: 1, ...over } as any, ...extra });

test("one rule: the same item and start give the same answer to the chip, Details, the plan leg and too tight", () => {
  const cases: Array<{ name: string; item: GettingThereItem }> = [
    { name: "not included", item: item({ transport: { state: "not_included" } }) },
    { name: "not stated", item: item({}) },
    { name: "hotel pickup", item: item({ transport: { state: "included", pickupType: "hotel" } }) },
    { name: "station pickup", item: item({ transport: { state: "included", pickupType: "station", pickupPlace: "Kyoto Station" }, pickupPoint: STATION }) },
  ];
  for (const c of cases) {
    const direct = gettingThere(c.item, ARASHIYAMA, train);
    // The plan leg: the previous stop is the start, and the same lookup answers.
    const prev = stop("prev", { startTime: "09:00", durationMinutes: 60, latitude: ARASHIYAMA.lat, longitude: ARASHIYAMA.lng, coordSource: "catalog" });
    const next = stop(
      "next",
      { startTime: "10:10", latitude: GION.lat, longitude: GION.lng, coordSource: "catalog" },
      { source: { kind: "listing", transport: c.item.transport ?? undefined }, pickupPoint: c.item.pickupPoint },
    );
    const [leg] = chainDayLegs([prev, next], [], 1, (from, to) => train(from, to));
    assert.deepEqual(leg.gettingThere, direct, `${c.name}: the plan leg is the same answer`);
    // Every reader formats that one answer.
    assert.equal(gettingThereChip(leg.gettingThere), gettingThereChip(direct), c.name);
    assert.deepEqual(gettingThereDetails(leg.gettingThere), gettingThereDetails(direct), c.name);
    assert.deepEqual(gettingThereLegLine(leg.gettingThere), gettingThereLegLine(direct), c.name);
    // Too tight reads the leg's minutes, which are the answer's minutes.
    const t = tooTightPairs([prev, next], [leg]);
    if (direct.kind === "pickup_included") assert.equal(t.tight.length, 0, c.name);
    else assert.deepEqual(t.tight.map((x) => x.legMinutes), [direct.minutes], `${c.name}: 10 minutes free against ${direct.minutes}`);
  }
  // The AI planner and the board both go through planLogistics, which chains legs through the same rule.
  assert.match(read("shared/ai-planner-preview.ts") + read("server/services/ai-planner-preview.service.ts"), /planLogistics\(/);
  assert.match(read("shared/stop-logistics.ts"), /const g = gettingThere\(\{ transport: b\.transport, point: b\.point, pickupPoint, bookable: b\.bookable \}, origin, lookup\);/);
  assert.match(read("shared/getting-there.ts"), /export \* from "\.\/stop-logistics";/);
});

test("pickup included shows before any stay pick, and hotel pickup is included however far the start is", () => {
  const hotel = item({ transport: { state: "included", pickupType: "hotel" } });
  const noStay = gettingThere(hotel, null, null);
  assert.equal(noStay.kind, "pickup_included");
  assert.equal(noStay.minutes, null);
  assert.equal(noStay.notChecked, null, "no stay pick is not a missing fact here");
  assert.equal(gettingThereChip(noStay), "Pickup included");
  assert.deepEqual(gettingThereDetails(noStay), { value: "Pickup included", transport: "Pickup included" });
  const far = gettingThere(hotel, { lat: 34.69, lng: 135.5 }, train);
  assert.deepEqual(far, { ...noStay });
  assert.equal(pickupReplacesInboundLeg(hotel.transport), true);
  assert.equal(pickupReplacesInboundLeg({ state: "not_included", pickupType: "hotel" }), false);
  // A station or meeting-point pickup with no coordinates falls back to pickup included, with no time.
  const noPlace = gettingThere(item({ transport: { state: "included", pickupType: "station", pickupPlace: "Kyoto Station" } }), ARASHIYAMA, train);
  assert.equal(noPlace.kind, "pickup_included");
  assert.equal(gettingThereDetails(noPlace).transport, "Included. Pickup at Kyoto Station.");
  // A tile with no stay pick and no pickup has no chip at all.
  assert.equal(gettingThereChip(gettingThere(item({ transport: { state: "not_included" } }), null, train)), null);
});

test("T23 to T27: a pickup away from the venue is timed to the pickup place", () => {
  const station = gettingThere(item({ transport: { state: "included", pickupType: "station", pickupPlace: "Kyoto Station" }, pickupPoint: STATION }), ARASHIYAMA, train);
  assert.equal(station.kind, "to_pickup");
  assert.deepEqual(station.destination, STATION);
  assert.equal(station.providerCarriesOn, true);
  assert.equal(gettingThereChip(station), "35 min by train to pickup");
  assert.deepEqual(gettingThereDetails(station), { value: "35 min by train to pickup at Kyoto Station", transport: "Transport is included from there." });
  const meeting = gettingThere(item({ transport: { state: "included", pickupType: "meeting_point", pickupPlace: "12 Secret Lane" }, pickupPoint: NISHIKI }), GION, () => ({ minutes: 12, mode: "walk", estimated: true }));
  const details = gettingThereDetails(meeting, { area: "Nakagyo" });
  assert.equal(details.value, "12 min walk to the meeting point in Nakagyo");
  assert.doesNotMatch(JSON.stringify(details), /Secret Lane/, "a meeting point is named by area only");
  assert.equal(gettingThereLegLine(station).time, "35 min by train to pickup");
  assert.equal(gettingThereLegLine(station).label, "Make your own way");
});

test("the leg line: who gets you there, the mode and the minutes", () => {
  assert.equal(travelTimeText(8, "walk"), "8 min walk");
  assert.equal(travelTimeText(25, "transit"), "25 min by train");
  assert.equal(travelTimeText(15, "drive"), "15 min");
  assert.deepEqual(gettingThereLegLine(gettingThere(item({ transport: { state: "not_included" } }), NISHIKI, (from, to) => (from && to ? estimateTravel(from, to) : null))).label, "Make your own way");
  // Not stated: the time still shows. A bookable item says to ask; a gem or a walk is the traveler's own way.
  const ask = gettingThereLegLine(gettingThere(item({}), ARASHIYAMA, train));
  assert.deepEqual(ask, { label: "Ask the provider", time: "35 min by train", estimated: false, notChecked: null });
  assert.equal(gettingThereDetails(gettingThere(item({}), ARASHIYAMA, train)).transport, "Not stated. Ask the provider.");
  assert.equal(gettingThereLegLine(gettingThere(item({ bookable: false }), ARASHIYAMA, train)).label, "Make your own way");
  // Our own estimate: a walk up to 20 minutes, else a ride; always marked as an estimate.
  const near = estimateTravel(GION, NISHIKI);
  assert.equal(near.mode, "walk");
  assert.equal(near.estimated, true);
  assert.equal(estimateTravel(GION, ARASHIYAMA).mode, "transit");
  // A plan leg keeps its minutes past the hour; only the chip says "Over 1 hr".
  const long = gettingThere(item({ transport: { state: "not_included" } }), ARASHIYAMA, () => ({ minutes: 75, mode: "transit", estimated: false }));
  assert.equal(gettingThereChip(long), "Over 1 hr");
  assert.equal(gettingThereLegLine(long).time, "75 min by train");
  assert.equal(tooTightNote("Arashiyama bamboo grove", 35), "Too tight. Travel from Arashiyama bamboo grove takes 35 min.");
});

test("too tight runs on a leg whose transport is not stated, and a leg that cannot be timed is never a pass", () => {
  const a = stop("a", { startTime: "11:00", latitude: ARASHIYAMA.lat, longitude: ARASHIYAMA.lng, coordSource: "catalog" });
  const b = stop("b", { startTime: "11:30", latitude: GION.lat, longitude: GION.lng, coordSource: "catalog" }, { source: { kind: "listing" } });
  const known = planLogistics({ stops: [a, b], legs: [{ fromId: "a", toId: "b", minutes: 35, mode: "transit", routed: true }], party: { adults: null, kids: null, petCount: null } });
  assert.equal(known.legs[0].gettingThere.who, "ask_provider", "transport not stated");
  assert.deepEqual(known.tight.map((t) => [t.fromId, t.toId, t.legMinutes, t.gapMinutes]), [["a", "b", 35, 30]]);
  assert.equal(known.unverified.length, 0);

  // No stored leg and no coordinates on the next stop: the gap cannot be confirmed.
  const blind = stop("b", { startTime: "11:30" }, { source: { kind: "listing" } });
  const unknown = planLogistics({ stops: [a, blind], legs: [], party: { adults: null, kids: null, petCount: null }, estimate: estimateTravel });
  assert.equal(unknown.tight.length, 0);
  assert.deepEqual(unknown.unverified, [{ dayNumber: 1, fromId: "a", toId: "b", reason: "no_leg_time" }]);
  assert.equal(unknown.legsChecked, 0);
  assert.equal(unknown.legsNotChecked, 1);
  assert.equal(gettingThereLegLine(unknown.legs[0].gettingThere).notChecked, "Travel time not checked yet");

  // A point that came from Google is never estimated from; a stored leg for the pair is still read.
  const google = stop("b", { startTime: "11:30", latitude: GION.lat, longitude: GION.lng, coordSource: "places" });
  assert.equal(planLogistics({ stops: [a, google], legs: [], party: { adults: null, kids: null, petCount: null }, estimate: estimateTravel }).unverified.length, 1);
  assert.equal(planLogistics({ stops: [a, google], legs: [{ fromId: "a", toId: "b", minutes: 20 }], party: { adults: null, kids: null, petCount: null }, estimate: estimateTravel }).legs[0].minutes, 20);
  // A stop with no time cannot be checked either, and says so.
  const untimed = stop("b", { latitude: GION.lat, longitude: GION.lng, coordSource: "catalog" });
  assert.deepEqual(planLogistics({ stops: [a, untimed], legs: [], party: { adults: null, kids: null, petCount: null }, estimate: estimateTravel }).unverified.map((u) => u.reason), ["no_stop_time"]);
});

const DATA = {
  trip: { startDate: "2027-04-10", datesConfirmed: true },
  days: [
    {
      dayNumber: 1,
      date: "2027-04-10",
      activities: [
        { id: "s1", name: "Tenryu-ji", startTime: "09:00", lat: ARASHIYAMA.lat, lng: ARASHIYAMA.lng, coordSource: "catalog" },
        { id: "s2", name: "Arashiyama bamboo grove", startTime: "11:00", lat: 35.017, lng: 135.6717, coordSource: "catalog" },
        { id: "s3", name: "Tea ceremony in a Gion townhouse", startTime: "11:30", providerServiceId: "svc", sourceDetails: { kind: "listing", transport: { state: "not_included" } } },
        { id: "s4", name: "Sake brewery tour in Fushimi", startTime: "14:00", providerServiceId: "svc2", sourceDetails: { kind: "listing", transport: { state: "included", pickupType: "hotel" } } },
        { id: "s5", name: "Evening with a maiko in Gion", startTime: "18:00", providerServiceId: "svc3", sourceDetails: { kind: "listing" } },
      ],
      transports: [{ id: "l1", fromActivityId: "s2", toActivityId: "s3", mode: "transit", durationMin: 35 }],
    },
  ],
};

test("the board's leg rows: normal legs, pickup included, too tight and not checked", () => {
  const columns = [{ day: 1, dateKey: "2027-04-10", stops: DATA.days[0].activities }];
  const rows = r3LegRows(DATA, columns);
  assert.equal(rows.size, 4, "one leg into each stop after the first");
  const walk = rows.get("s2")!;
  assert.equal(walk.line.label, "Make your own way");
  assert.match(walk.line.time!, /^\d+ min walk$/);
  assert.equal(walk.line.estimated, true, "timed from our own coordinates");
  // The plan read's own leg (durationMin) is read, and the gap of 30 minutes is too tight for it.
  const tight = rows.get("s3")!;
  assert.equal(tight.line.time, "35 min by train");
  assert.equal(tight.tight, "Too tight. Travel from Arashiyama bamboo grove takes 35 min.");
  const pickup = rows.get("s4")!;
  assert.deepEqual(pickup.line, { label: "Pickup included", time: null, estimated: false, notChecked: null });
  assert.equal(pickup.tight, null);
  const ask = rows.get("s5")!;
  assert.equal(ask.line.label, "Ask the provider");
  assert.equal(ask.line.notChecked, "Travel time not checked yet", "no coordinates and no stored leg");
  assert.equal(ask.unverified, true);

  const html = [walk, tight, pickup, ask].map((row) => renderToString(createElement(LegLine, { row }))).join("");
  assert.equal((html.match(/data-testid="r3-leg-line"/g) ?? []).length, 4);
  assert.match(html, /data-leg-kind="pickup_included"/);
  assert.match(html, /Pickup included/);
  assert.match(html, /data-testid="r3-leg-est"/);
  assert.match(html, /data-leg-unverified="true"/);
  assert.match(renderToString(createElement(TightNote, { row: tight })), /data-testid="r3-stop-tight-note"[^>]*>Too tight\. Travel from Arashiyama bamboo grove takes 35 min\.</);
  assert.equal(renderToString(createElement(TightNote, { row: pickup })), "");
});

test("where legs draw: the day view gets the lines, side-by-side columns get only the too-tight note", () => {
  const board = read("client/src/components/r3/DaysBoard.tsx");
  assert.match(board, /const dayView = onlyDay != null \|\| columns\.length === 1;/);
  assert.match(board, /\{dayView && legRow \? <LegLine row=\{legRow\} \/> : null\}/);
  // One sub-line per stop: a fixed-time note comes first, then too tight.
  assert.match(board, /\{clash \? <p [^>]*data-testid="r3-stop-fixed-note">\{clash\}<\/p> : <TightNote row=\{legRow\} \/>\}/);
  const phone = read("client/src/components/r3/PhoneDays.tsx");
  assert.match(phone, /\{legRow \? <LegLine row=\{legRow\} \/> : null\}/);
  assert.match(phone, /<TightNote row=\{legRow\} \/>/);
  // Nothing here asks a directions service or draws a route.
  for (const file of ["client/src/components/r3/LegLine.tsx", "client/src/lib/r3-logistics.ts", "shared/stop-logistics.ts"]) {
    assert.doesNotMatch(read(file), /fetch\(|apiRequest|maps\.googleapis|directions|polyline/i, file);
  }
});
