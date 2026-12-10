/**
 * The planning board's readiness counts, booking state, Finalize gate, move variables, removal on close and the
 * checklist's day. Pure functions, plus source assertions for the wiring a pure test cannot reach (the board is a
 * data-driven surface, as in r3-share-wiring.test.ts). No network, no AI, no mail, no Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  READINESS_COPY,
  boardMoveVariables,
  bookingStateFor,
  r3FinalizeGate,
  r3Readiness,
  r3ReadinessShown,
  stopRemovalCloseRequest,
} from "../r3-readiness";
import { machineDayIn } from "../r3-today";
import { moveStopBody } from "../move-stop";
import { r3FixedStopNote } from "../r3-occasion-columns";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const SURFACE = "client/src/pages/r3/PlanningSurface.tsx";

const service = (id: string, extra: Record<string, unknown> = {}) => ({ id, providerServiceId: `svc-${id}`, startTime: "10:00", ...extra });
const gem = (id: string, extra: Record<string, unknown> = {}) => ({ id, startTime: "09:00", ...extra });

test("readiness: counts stops to book, without a time and overlapping, and names the first of each", () => {
  const columns = [
    { day: 1, dateKey: "2026-04-09", stops: [gem("a"), service("b"), service("c", { booking: { id: "bk" } })] },
    { day: 2, dateKey: "2026-04-10", stops: [gem("d", { startTime: "" }), service("e", { startTime: null }), gem("f", { startTime: "08:00" })] },
  ];
  const fixedTimes = [{ dayKey: "2026-04-10", hour: "09:00", fixedKind: "arrival", label: "Arrival in Kyoto", anchorId: "an1" }] as any;
  const r = r3Readiness({ columns, quotes: [], quotesReady: true, fixedTimes });
  assert.deepEqual(r.toBook, { count: 2, firstId: "b", firstDay: 1 });
  assert.deepEqual(r.noTime, { count: 2, firstId: "d", firstDay: 2 });
  assert.deepEqual(r.overlapping, { count: 1, firstId: "f", firstDay: 2 });
  assert.equal(r.ready, false);
});

test("readiness: a stop with a live quote is not to book; a dead quote does not count", () => {
  const columns = [{ day: 1, dateKey: null, stops: [service("a"), service("b")] }];
  const quotes = [
    { itineraryItemId: "a", lifecycle: "requested" },
    { itineraryItemId: "b", lifecycle: "withdrawn" },
  ];
  const r = r3Readiness({ columns, quotes, quotesReady: true, fixedTimes: [] });
  assert.equal(r.toBook?.count, 1);
  assert.equal(r.toBook?.firstId, "b");
});

test("readiness: while quotes load the to-book count is left out and the plan is never called ready", () => {
  const columns = [{ day: 1, dateKey: null, stops: [gem("a")] }];
  const loading = r3Readiness({ columns, quotes: [], quotesReady: false, fixedTimes: [] });
  assert.equal(loading.toBook, null);
  assert.equal(loading.ready, false);
  const settled = r3Readiness({ columns, quotes: [], quotesReady: true, fixedTimes: [] });
  assert.equal(settled.ready, true);
});

test("readiness: a stop waiting on its Undo is not counted, and a partner stop is to book", () => {
  const columns = [{ day: 1, dateKey: null, stops: [service("a"), gem("p", { affiliateBooking: { bookingToken: "tok" } })] }];
  const r = r3Readiness({ columns, quotes: [], quotesReady: true, fixedTimes: [], hiddenIds: new Set(["a"]) });
  assert.deepEqual(r.toBook, { count: 1, firstId: "p", firstDay: 1 });
});

test("readiness: shown only to the editor of a dated plan with a stop in a day", () => {
  assert.equal(r3ReadinessShown({ canEdit: true, datesConfirmed: true, stopCount: 1 }), true);
  assert.equal(r3ReadinessShown({ canEdit: false, datesConfirmed: true, stopCount: 1 }), false);
  assert.equal(r3ReadinessShown({ canEdit: true, datesConfirmed: false, stopCount: 1 }), false);
  assert.equal(r3ReadinessShown({ canEdit: true, datesConfirmed: true, stopCount: 0 }), false);
});

test("booking state: the existing tags win, then to book, then none; a guest sees booked only", () => {
  assert.equal(bookingStateFor(service("a", { booking: {} }), [], { owner: true }), "booked");
  assert.equal(bookingStateFor(service("a"), [{ itineraryItemId: "a", lifecycle: "quoted" }], { owner: true }), "quote");
  assert.equal(bookingStateFor(service("a"), [], { owner: true }), "to_book");
  assert.equal(bookingStateFor(gem("g"), [], { owner: true }), "none");
  assert.equal(bookingStateFor(service("a"), [], { owner: false }), null);
  assert.equal(bookingStateFor(service("a", { booking: {} }), [], { owner: false }), "booked");
});

test("approved strings (Dec 10) are exactly as stamped", () => {
  assert.equal(READINESS_COPY.label, "Before you finalize");
  assert.equal(READINESS_COPY.toBook(2), "2 to book");
  assert.equal(READINESS_COPY.noTime(1), "1 without a time");
  assert.equal(READINESS_COPY.overlapping(3), "3 overlapping");
  assert.equal(READINESS_COPY.ready, "Ready to finalize.");
  assert.equal(READINESS_COPY.toBookPill, "To book");
  assert.equal(READINESS_COPY.moveToDay, "Move to a day");
});

test("Finalize gate: owner only; off when finalized, undated or in flight", () => {
  assert.deepEqual(r3FinalizeGate({ owner: true, finalized: false, noDates: false, pending: false }), { shown: true, disabled: false });
  assert.equal(r3FinalizeGate({ owner: false, finalized: false, noDates: false, pending: false }).shown, false);
  assert.equal(r3FinalizeGate({ owner: true, finalized: true, noDates: false, pending: false }).disabled, true);
  assert.equal(r3FinalizeGate({ owner: true, finalized: false, noDates: true, pending: false }).disabled, true);
  assert.equal(r3FinalizeGate({ owner: true, finalized: false, noDates: false, pending: true }).disabled, true);
});

test("Finalize gate is wired: both buttons read it and the run refuses outside it", () => {
  const src = read(SURFACE);
  assert.equal((src.match(/hidden=\{!finalizeGate\.shown\}/g) ?? []).length, 2);
  assert.equal((src.match(/disabled=\{finalizeGate\.disabled\}/g) ?? []).length, 2);
  assert.match(src, /if \(!finalizeGate\.shown \|\| finalizeGate\.disabled\) return;/);
  assert.doesNotMatch(src, /disabled=\{noDates \|\| finalizePlanMutation\.isPending\}/);
});

test("move: the board sends the chosen day, a picked time only when one was picked, and nothing without a day", () => {
  assert.deepEqual(boardMoveVariables({ id: 7, dayNumber: 2, startTime: "10:00" }), { itemId: "7", dayNumber: 2 });
  assert.deepEqual(boardMoveVariables({ id: "x", dayNumber: 3, pickedStartTime: "14:30" }), { itemId: "x", dayNumber: 3, startTime: "14:30" });
  assert.equal(boardMoveVariables({ id: "x" }), null);
  assert.equal(boardMoveVariables({ id: "x", dayNumber: 0 }), null);
  assert.equal(boardMoveVariables({ dayNumber: 2 }), null);
});

test("move: an idea (no day yet) can go to any day through the sheet's own body", () => {
  assert.deepEqual(moveStopBody({ currentDay: 0, toDay: 1, pickedTime: null }), { dayNumber: 1 });
});

test("move: every board move goes through useMoveStop, with no raw PATCH left on the page", () => {
  const src = read(SURFACE);
  assert.match(src, /useMoveStop\(\{ tripId, itemId: "", onDone/);
  assert.doesNotMatch(src, /method: "PATCH"/);
  assert.doesNotMatch(src, /Number\(openDay\) \+ 1/);
  const sheet = read("client/src/components/plan/MoveStopSheet.tsx");
  assert.match(sheet, /SLIP_ITEM_ENDPOINTS\.edit\(tripId, forItem \?\? itemId\), patch\)/);
});

test("removal on close: the DELETE carries the shared headers and keepalive", () => {
  const req = stopRemovalCloseRequest("t1", "s9", { "X-Guest-Session": "g" });
  assert.equal(req.url, "/api/trips/t1/itinerary-items/s9");
  assert.deepEqual(req.init, { method: "DELETE", credentials: "include", keepalive: true, headers: { "X-Guest-Session": "g" } });
});

test("removal on close: the page flushes on pagehide and on unmount, and failure is not a toast", () => {
  const src = read(SURFACE);
  assert.match(src, /stopRemovalCloseRequest\(tripId, String\(item\.stop\.id\), buildHeaders\(\)\)/);
  assert.match(src, /window\.removeEventListener\("pagehide", flush\);\s*flush\(\);/);
  assert.doesNotMatch(src, /toast\(\{ title: "Couldn't remove that"/);
});

test("checklist day: the plan city's date, not UTC", () => {
  // 16:00Z on Dec 10 is already Dec 11 in Kyoto and still Dec 10 in New York.
  const now = new Date("2026-12-10T16:00:00.000Z");
  assert.equal(machineDayIn("Asia/Tokyo", now), "2026-12-11");
  assert.equal(machineDayIn("America/New_York", now), "2026-12-10");
  const src = read(SURFACE);
  assert.match(src, /r3ChecklistModel\(checklistItems, machineDayIn\(timeZoneForDestination\(trip\?\.destination\)\)\)/);
  assert.doesNotMatch(src, /toISOString\(\)\.slice\(0, 10\)/);
});

test("no dead controls: the header menus, the strip's Change, the idea menu and Browse nearby are gone", () => {
  const src = read(SURFACE);
  for (const id of ["r3-menu", "r3-strip-change", "r3-map-browse"]) assert.doesNotMatch(src, new RegExp(`data-testid="${id}"`));
  assert.doesNotMatch(read("client/src/components/r3/DaysBoard.tsx"), /data-testid="r3-idea-menu"/);
  assert.match(read("client/src/components/r3/PhoneDays.tsx"), /onClick=\{\(\) => onAdd\(openDay\)\}/);
});

test("overlap: a two-hour stop at 10:00 clashes with an 11:00 reservation", () => {
  // The window is [start, start + duration]. A stop whose length never reached the reader could only ever
  // collide on its own start minute, so the 10:00 stop looked free while the 11:00 dinner sat inside it.
  const fixedTimes = [
    { kind: "fixed", fixedKind: "reservation", anchorId: "a1", dayKey: "2027-06-01", hour: "11:00", label: "Dinner" },
  ] as any;
  const stop = { id: "s1", name: "Nishiki Market", startTime: "10:00", durationMinutes: 120 };

  const clash = r3FixedStopNote(stop, fixedTimes, "2027-06-01");
  assert.equal(clash, "This overlaps Dinner.");

  // Without a stated duration the reader may not claim the window: the same stop then only matches its start.
  assert.equal(r3FixedStopNote({ ...stop, durationMinutes: undefined }, fixedTimes, "2027-06-01"), null);
  // A reservation after the window still finds nothing.
  assert.equal(
    r3FixedStopNote(stop, [{ ...fixedTimes[0], hour: "12:01" }], "2027-06-01"),
    null,
  );
  // And the count the line draws uses the same predicate.
  const counts = r3Readiness({
    columns: [{ day: 1, dateKey: "2027-06-01", stops: [stop] }],
    quotes: [],
    quotesReady: true,
    fixedTimes,
  });
  assert.equal(counts.overlapping.count, 1);
});

test("overlap: the plancard carries the row's duration so the reader can see the window", () => {
  assert.match(
    read("server/services/trip-plan.service.ts"),
    /durationMinutes: item\.durationMinutes \?\? null,/,
    "the activity carries the row's own length, null when unstated",
  );
  assert.match(read("shared/trip-plan.ts"), /durationMinutes\?: number \| null;/, "the contract states the field");
});
