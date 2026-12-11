/**
 * Board 5's logistics rows (2026-12-09, N36-N48) — every state, from fixtures, including the states that draw NOTHING.
 *
 * The rows ship before the data does: no column holds a three-state transport, a station + walk time or a previous stop,
 * so "no data" is the state production is in today, and it is the state these tests protect most carefully — an absent
 * field must never become "Unknown", "0 min" or an empty row.
 *
 * Run: npx tsx --test client/src/components/details/__tests__/details-rows.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  DetailsDayOneStartsNearRow,
  DetailsFromLastStopRow,
  DetailsNearestStationRow,
  DetailsTransportRow,
} from "../DetailsRows";
import {
  dayOneStartsNearRow,
  fromLastStopRow,
  nearestStationRow,
  offeredByLine,
  priceAndAvailabilityLine,
  priceFromLine,
  builtByLine,
  sourceLine,
  stationWalkLine,
  transportPickupType,
  transportRow,
  transportState,
  type TransportInput,
} from "@/lib/details-sections";

(globalThis as any).React = React;

const html = (node: React.ReactElement) => renderToString(node);
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").trim();

// ─── Transport: three states, and every "where" (N36-N43) ───────────────────────────────────────────

test("included with the provider's own words reads N37", () => {
  assert.deepEqual(transportRow({ state: "included", detail: "Pickup from your hotel." }), {
    label: "Transport",
    value: "Included. Pickup from your hotel.",
    testId: "details-row-transport",
  });
});

test("included with no detail still says Included. — never a dangling full stop pair", () => {
  assert.equal(transportRow({ state: "included" })?.value, "Included.");
});

test("not included picks the meeting point, the venue, or the plan's own line (N38-N39, N43)", () => {
  assert.equal(transportRow({ state: "not_included" })?.value, "Not included. Make your own way to the meeting point.");
  assert.equal(
    transportRow({ state: "not_included", where: "venue" })?.value,
    "Not included. Make your own way to the venue.",
  );
  assert.equal(transportRow({ state: "not_included", where: "between_stops" })?.value, "Not included");
});

test("not stated says ask the provider, or check the official site for an event (N40-N41)", () => {
  assert.equal(transportRow({ state: "not_stated" })?.value, "Not stated. Ask the provider.");
  assert.equal(transportRow({ state: "not_stated", where: "venue" })?.value, "Not stated. Check the official site.");
});

test("ready-made says the state once, then the note only when it adds something (Dec 10 2026)", () => {
  const withNote = transportRow({ state: "included", where: "between_stops", detail: "A private car meets you each morning." });
  assert.equal(withNote?.value, "Included");
  assert.equal(withNote?.note, "A private car meets you each morning.");
  for (const repeat of ["", "Included.", "Transport between stops is included.", "transport is included"]) {
    const row = transportRow({ state: "included", where: "between_stops", detail: repeat });
    assert.equal(row?.value, "Included");
    assert.equal(row?.note, undefined, repeat);
  }
  assert.equal(transportRow({ state: "not_stated", where: "between_stops" })?.value, "Not stated");
});

test("no stored state is NO ROW — silence is never read as 'not stated'", () => {
  assert.equal(transportRow(null), null);
  assert.equal(transportRow(undefined), null);
  assert.equal(transportRow({}), null);
  assert.equal(transportRow({ state: "" }), null);
  assert.equal(transportRow({ state: "something_else" }), null);
  assert.equal(html(<DetailsTransportRow />), "");
  assert.equal(html(<DetailsTransportRow transport={{ state: "not_applicable" as any }} />), "");
});

test("the shipped provider enum maps onto the three states, and not_applicable maps to nothing", () => {
  assert.equal(transportState("pickup_included"), "included");
  assert.equal(transportState("pickup_available"), "included");
  assert.equal(transportState("meet_at_point"), "not_included");
  assert.equal(transportState("not_applicable"), null);
  assert.equal(transportState(42), null);
});

test("the pickup list is closed to the four approved types (ruling 3)", () => {
  assert.equal(transportPickupType("hotel"), "hotel");
  assert.equal(transportPickupType("station"), "station");
  assert.equal(transportPickupType("meeting point"), "meeting_point");
  assert.equal(transportPickupType("shuttle"), "shuttle");
  assert.equal(transportPickupType("bus"), null);
});

test("the Transport row renders its label and value in the shared row shape", () => {
  const markup = html(<DetailsTransportRow transport={{ state: "not_included", where: "venue" } as TransportInput} />);
  assert.match(markup, /data-testid="details-row-transport"/);
  assert.match(markup, /Transport/);
  assert.match(markup, /Not included\. Make your own way to the venue\./);
});

// ─── Nearest station (N44-N45) ──────────────────────────────────────────────────────────────────────

test("a station and a walk time draw N45", () => {
  assert.equal(stationWalkLine("Higashiyama Station", 10), "Higashiyama Station, 10 min walk");
  assert.deepEqual(nearestStationRow({ station: "Higashiyama Station", walkMinutes: 10 }), {
    label: "Nearest station",
    value: "Higashiyama Station, 10 min walk",
    testId: "details-row-nearest-station",
  });
});

test("a station without a walk time is NOT read as '0 min walk'", () => {
  assert.equal(nearestStationRow({ station: "Higashiyama Station" }), null);
  assert.equal(nearestStationRow({ station: "Higashiyama Station", walkMinutes: null }), null);
  assert.equal(html(<DetailsNearestStationRow station="Higashiyama Station" />), "");
});

test("a walk time without a station draws nothing either", () => {
  assert.equal(nearestStationRow({ walkMinutes: 10 }), null);
  assert.equal(html(<DetailsNearestStationRow walkMinutes={10} />), "");
});

test("a negative or non-finite walk time is refused", () => {
  assert.equal(nearestStationRow({ station: "X", walkMinutes: -4 }), null);
  assert.equal(nearestStationRow({ station: "X", walkMinutes: Number.NaN }), null);
  assert.equal(nearestStationRow({ station: "   ", walkMinutes: 4 }), null);
});

test("zero minutes is a real walk time, not a missing one", () => {
  assert.equal(nearestStationRow({ station: "Kyoto Station", walkMinutes: 0 })?.value, "Kyoto Station, 0 min walk");
});

// ─── From your last stop (N46-N47) ──────────────────────────────────────────────────────────────────

test("a previous stop and a travel time draw N47", () => {
  assert.deepEqual(fromLastStopRow({ minutes: 14, stop: "Kodai-ji" }), {
    label: "From your last stop",
    value: "14 min from Kodai-ji",
    testId: "details-row-from-last-stop",
  });
});

test("from your last stop needs BOTH parts — half a pair is not a row", () => {
  assert.equal(fromLastStopRow({ minutes: 14 }), null);
  assert.equal(fromLastStopRow({ stop: "Kodai-ji" }), null);
  assert.equal(html(<DetailsFromLastStopRow minutes={14} />), "");
  assert.equal(html(<DetailsFromLastStopRow stop="Kodai-ji" />), "");
});

test("the row renders only when the item is in the plan with a stop before it — that is the caller's gate", () => {
  // The component has no plan of its own: it draws what it is given, and nothing when given nothing.
  assert.equal(html(<DetailsFromLastStopRow />), "");
  assert.match(html(<DetailsFromLastStopRow minutes={9} stop="Nishiki Market" />), /9 min from Nishiki Market/);
});

// ─── Day 1 starts near (N48, ready-made only) ───────────────────────────────────────────────────────

test("a ready-made shows where Day 1 starts (N48 + N45)", () => {
  assert.deepEqual(dayOneStartsNearRow({ station: "Kiyomizu-Gojo Station", walkMinutes: 12 }), {
    label: "Day 1 starts near",
    value: "Kiyomizu-Gojo Station, 12 min walk",
    testId: "details-row-day1-starts-near",
  });
  assert.equal(dayOneStartsNearRow({ station: "Kiyomizu-Gojo Station" }), null);
  assert.equal(html(<DetailsDayOneStartsNearRow station="Kiyomizu-Gojo Station" />), "");
});

// ─── Source and partner lines (N26, N31-N34) ────────────────────────────────────────────────────────

test("N26 states the source and the month it was checked", () => {
  assert.equal(sourceLine("Kibune Shrine official site", new Date("2026-12-01T00:00:00Z")), "Source: Kibune Shrine official site, checked December 2026");
  // No date: the source alone, never "checked Invalid Date".
  assert.equal(sourceLine("Kibune Shrine official site", null), "Source: Kibune Shrine official site");
  assert.equal(sourceLine("", new Date("2026-12-01T00:00:00Z")), null);
});

test("partner lines name the partner or say nothing (N31-N34)", () => {
  assert.equal(offeredByLine("Stay Partners"), "Offered by Stay Partners");
  assert.equal(priceFromLine("Stay Partners"), "Price from Stay Partners");
  assert.equal(
    priceAndAvailabilityLine("Stay Partners"),
    "Price and availability are shown by Stay Partners when you book.",
  );
  assert.equal(builtByLine("Aiko Tanaka"), "Built by Aiko Tanaka, local expert");
  assert.equal(offeredByLine("  "), null);
  assert.equal(priceFromLine(null), null);
  assert.equal(priceAndAvailabilityLine(undefined), null);
  assert.equal(builtByLine(""), null);
});
