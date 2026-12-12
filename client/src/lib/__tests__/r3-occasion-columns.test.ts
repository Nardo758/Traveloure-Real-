/**
 * V16 event columns, the V17 hour list and the V18 single-day column
 * (ledger `2026-12-02-r3-occasion-layouts-shell`). The grammar is the brief's: `gap`, `fixed`,
 * role lines, `No venue yet`, `Open all day`, `Ends`, and the transfer / getting-home leg lines.
 * PR A's held panels (checklist body, budget-by-event, backup, rain, surprise, interest) have no
 * line kind here — the model cannot draw them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BedDouble, CalendarDays, Camera, Coffee, ConciergeBell, Footprints, Landmark, MapPin, Mountain, Music, ShoppingBag, TrainFront, Trees, UserRound, Utensils, Waves, Wine } from "lucide-react";
import { itemTypeIcon } from "../item-type-icon";
import {
  R3_EVENT_ADD,
  R3_EVENT_UNASSIGNED,
  R3_SINGLE_ADD,
  R3_SINGLE_CAPTION,
  r3EventColumns,
  r3FixedStopNote,
  r3FixedTimes,
  r3HourLines,
  r3LegLine,
} from "../r3-occasion-columns";

test("V16: one column per event, with the meta line built from the facts it has", () => {
  const columns = r3EventColumns(
    [
      { id: "e1", title: "Ceremony", eventDate: "2027-04-10", startTime: "15:00", location: "Nanzen-ji", guestCount: 42 },
      { id: "e2", title: "Dinner", eventDate: "2027-04-10" },
    ],
    [],
  );
  assert.equal(columns.length, 2);
  assert.equal(columns[0].meta, "Sat 10 Apr \u00b7 15:00 \u00b7 Nanzen-ji \u00b7 42 invited");
  assert.equal(columns[0].noVenue, false);
  assert.equal(columns[1].meta, "Sat 10 Apr");
  assert.equal(columns[1].noVenue, true);
});

test("V16: items link by userExperienceId, sorted by time, and gap/fixed/open-all-day marks", () => {
  const columns = r3EventColumns(
    [{ id: "e1", title: "Ceremony", eventDate: "2027-04-10", startTime: "15:00", location: "Nanzen-ji" }],
    [
      { id: "a", name: "Ceremony", startTime: "15:00", endTime: "16:00", userExperienceId: "e1" },
      { id: "b", name: "Photos", startTime: "17:30", userExperienceId: "e1" },
      { id: "c", name: "Dinner", startTime: "18:30", userExperienceId: "e1", locked: true },
      { id: "d", name: "Unplaced", userExperienceId: "e1" },
      { id: "x", name: "Not this event", startTime: "09:00" },
    ],
  );
  assert.deepEqual(columns[0].lines.map((l) => l.id), ["a", "b", "c", "d"]);
  // The row linked to no event is not dropped: it is the trailing Unassigned column.
  assert.equal(columns.length, 2);
  assert.deepEqual(columns[1].lines.map((l) => l.id), ["x"]);
  assert.equal(columns[0].lines[1].status, "gap", "a 90-minute hole after photo hour is a gap");
  assert.equal(columns[0].lines[2].status, "fixed");
  assert.equal(columns[0].lines[3].status, "open_all_day");
});

test("V16: every plan row is on the board — rows with no event land in one trailing Unassigned column", () => {
  const events = [{ id: "e1", title: "Ceremony" }, { id: "e2", title: "Dinner" }];
  const items = [
    { id: "a", name: "Officiant", startTime: "15:00", userExperienceId: "e1" },
    { id: "late", name: "Welcome drinks", startTime: "18:00" },
    { id: "early", name: "Hair and make-up", startTime: "09:00", userExperienceId: null },
    { id: "stray", name: "Linked to another plan's event", userExperienceId: "not-on-this-plan" },
  ];
  const columns = r3EventColumns(events, items);
  assert.deepEqual(columns.map((c) => c.title), ["Ceremony", "Dinner", R3_EVENT_UNASSIGNED]);
  const last = columns[2];
  assert.equal(last.unassigned, true);
  assert.equal(last.noVenue, false, "Unassigned is not an event, so it never says No venue yet");
  assert.equal(last.meta, "");
  assert.deepEqual(last.lines.map((l) => l.id), ["early", "late", "stray"], "time order, untimed last");
  // Conservation: every row is drawn exactly once, whatever it is linked to.
  const drawn = columns.flatMap((c) => c.lines.map((l) => l.id)).sort();
  assert.deepEqual(drawn, items.map((i) => i.id).sort());
});

test("V16: a hosted plan whose stops all sit on days draws them, with or without events", () => {
  const items = [{ id: "a", name: "Tea ceremony", startTime: "10:00" }, { id: "b", name: "Dinner" }];
  const noEvents = r3EventColumns([], items);
  assert.equal(noEvents.length, 1);
  assert.equal(noEvents[0].title, R3_EVENT_UNASSIGNED);
  assert.deepEqual(noEvents[0].lines.map((l) => l.id), ["a", "b"]);
  // Every row linked ⇒ no Unassigned column; nothing at all ⇒ no column (no invented empty event).
  assert.equal(r3EventColumns([{ id: "e1", title: "Ceremony" }], [{ id: "a", name: "x", userExperienceId: "e1" }]).length, 1);
  assert.deepEqual(r3EventColumns([], []), []);
});

test("V16: a stated role line is passed through verbatim", () => {
  const columns = r3EventColumns(
    [{ id: "e1", title: "Ceremony" }],
    [{ id: "a", name: "Catering", userExperienceId: "e1", roleLine: "Caterer: not hired" }],
  );
  assert.equal(columns[0].lines[0].role, "Caterer: not hired");
});

test("V17: the moment row, fixed reservation, transfers, getting home and Ends", () => {
  const lines = r3HourLines({
    moment: { place: "Nanzen-ji", pinned: true },
    items: [
      { id: "r1", name: "Kaiseki", startTime: "18:00", booked: true },
      { id: "s1", name: "Walk the Philosopher's Path", startTime: "16:00", locked: true },
    ],
    legs: [
      { id: "l1", mode: "walk", durationMinutes: 12, leaveBy: "15:40" },
      { id: "l2", mode: "taxi", durationMinutes: 9, leaveBy: "21:10" },
      { id: "l3", mode: "taxi", durationMinutes: 14, home: true, leaveBy: "22:00" },
    ],
    endTime: "22:30",
  });
  assert.equal(lines[0].kind, "moment");
  assert.equal(lines[0].label, "The moment \u00b7 Nanzen-ji");
  assert.equal(lines[0].note, "Kept \u00b7 won't be moved");
  assert.ok(lines.some((l) => l.label === "Walk \u00b7 12 min"));
  assert.ok(lines.some((l) => l.label === "Taxi \u00b7 9 min \u00b7 leave by 21:10"));
  assert.ok(lines.some((l) => l.label === "Getting home \u00b7 taxi \u00b7 14 min"));
  assert.ok(lines.some((l) => l.label === "Booked \u00b7 confirmation shown to you only" && l.status === "Fixed"));
  assert.equal(lines[lines.length - 1].label, "Ends");
  assert.ok(lines.some((l) => l.id === "s1" && l.status === "fixed"));
});

test("V17: a timed moment sorts between the timed lines at its own clock", () => {
  const lines = r3HourLines({
    moment: { place: "Yasaka Pagoda viewpoint", time: "17:15", pinned: true },
    items: [
      { id: "walk", name: "Walk the Philosopher's Path", startTime: "16:00" },
      { id: "dinner", name: "Kaiseki dinner", startTime: "18:00" },
    ],
  });
  assert.deepEqual(lines.map((l) => [l.kind, l.time, l.label]), [
    ["line", "16:00", "Walk the Philosopher's Path"],
    ["moment", "17:15", "The moment \u00b7 Yasaka Pagoda viewpoint"],
    ["line", "18:00", "Kaiseki dinner"],
  ]);
  assert.equal(lines[1].note, "Kept \u00b7 won't be moved");
});

test("V17: no backup / rain / surprise copy exists in the model", () => {
  const lines = r3HourLines({ items: [{ id: "a", name: "Dinner", startTime: "19:00" }] });
  const text = lines.map((l) => `${l.label} ${l.note ?? ""}`).join(" ");
  assert.doesNotMatch(text, /backup|rain|surprise|would you want/i);
});

test("V17: with no moment fact the list is just the plan's timed lines — no venue is promoted to one", () => {
  const lines = r3HourLines({
    items: [
      { id: "walk", name: "Walk the Philosopher's Path", startTime: "16:00" },
      { id: "dinner", name: "Kaiseki dinner", startTime: "18:00" },
    ],
  });
  assert.deepEqual(lines.map((l) => [l.kind, l.time, l.label]), [
    ["line", "16:00", "Walk the Philosopher's Path"],
    ["line", "18:00", "Kaiseki dinner"],
  ]);
});

test("V18 single: no moment row, Ends from the plan's own end time", () => {
  const lines = r3HourLines({ items: [{ id: "a", name: "Brunch", startTime: "11:00" }], endTime: "20:00" });
  assert.ok(!lines.some((l) => l.kind === "moment"));
  assert.equal(lines[lines.length - 1].label, "Ends");
  assert.equal(R3_SINGLE_CAPTION, "The day, in hours");
  assert.equal(R3_SINGLE_ADD, "+ Add to the day");
  assert.equal(R3_EVENT_ADD, "+ Add to this event");
});

test("leg lines never invent a duration", () => {
  assert.equal(r3LegLine({ mode: "walk" }, 0), null);
  assert.equal(r3LegLine({ mode: "taxi", durationMinutes: 0 }, 0), null);
  assert.equal(r3LegLine({ mode: "train", durationMinutes: 20 }, 0), null, "an unknown mode draws no leg line");
});

test("V17 fixed: arrival/departure/reservation map, hotels and wedding types do not", () => {
  const fixed = r3FixedTimes([
    { id: "a", anchorType: "flight_arrival", anchorDatetime: "2026-12-09T15:00:00", location: "Kyoto Station" },
    { id: "d", anchorType: "flight_departure", anchorDatetime: "2026-12-11T11:00:00" },
    { id: "r", anchorType: "dinner_reservation", anchorDatetime: "2026-12-09T19:00:00", description: "Dinner at Kikunoi", location: "Kikunoi" },
    { id: "h", anchorType: "hotel_checkin", anchorDatetime: "2026-12-09T15:00:00" },
    { id: "w", anchorType: "ceremony_time", anchorDatetime: "2026-12-09T16:00:00" },
  ], "Kyoto, Japan");
  assert.deepEqual(fixed.map((f) => [f.fixedKind, f.hour, f.label]), [
    ["arrival", "15:00", "Arrival in Kyoto"],
    ["departure", "11:00", "Departure"],
    ["reservation", "19:00", "Dinner at Kikunoi"],
  ]);
  assert.equal(fixed[0].where, "Kyoto Station");
});

test("V17 fixed: same hour sorts the fixed row before a stop", () => {
  const lines = r3HourLines({
    items: [{ id: "s", name: "Kodai-ji", startTime: "15:00" }],
    fixedTimes: r3FixedTimes([
      { id: "a", anchorType: "flight_arrival", anchorDatetime: "2026-12-09T15:00:00" },
    ], "Kyoto"),
    dayKey: "2026-12-09",
  });
  assert.deepEqual(lines.map((l) => l.kind), ["fixed", "line"]);
  assert.equal(lines[0].fixedKind, "arrival");
  assert.equal(lines[1].kind, "line");
});

test("V17 fixed: overlap notes and precedence", () => {
  const fixed = r3FixedTimes([
    { id: "a", anchorType: "flight_arrival", anchorDatetime: "2026-12-09T15:00:00" },
    { id: "d", anchorType: "flight_departure", anchorDatetime: "2026-12-10T11:00:00" },
    { id: "r", anchorType: "custom", anchorDatetime: "2026-12-09T16:00:00", description: "Dinner" },
  ], "Kyoto");
  assert.equal(r3FixedStopNote({ startTime: "14:00" }, fixed, "2026-12-09"), "Before you arrive.");
  assert.equal(r3FixedStopNote({ startTime: "12:00" }, fixed, "2026-12-10"), "After you leave.");
  assert.equal(r3FixedStopNote({ startTime: "15:00", durationMinutes: 90 }, fixed, "2026-12-09"), "This overlaps Dinner.");
  assert.equal(r3FixedStopNote({ startTime: "14:00", durationMinutes: 180 }, fixed, "2026-12-09"), "Before you arrive.");
});

test("item icon: every type maps by the item's own type, never its theme", () => {
  assert.equal(itemTypeIcon({ kind: "event" }), CalendarDays);
  assert.equal(itemTypeIcon({ kind: "service" }), ConciergeBell);
  assert.equal(itemTypeIcon({ kind: "expert" }), UserRound);
  assert.equal(itemTypeIcon({ kind: "hotel" }), BedDouble);
  assert.equal(itemTypeIcon({ type: "restaurant" }), Utensils);
  assert.equal(itemTypeIcon({ type: "cafe" }), Coffee);
  assert.equal(itemTypeIcon({ type: "bar" }), Wine);
  assert.equal(itemTypeIcon({ type: "temple" }), Landmark);
  assert.equal(itemTypeIcon({ type: "museum" }), Landmark);
  assert.equal(itemTypeIcon({ type: "park" }), Trees);
  assert.equal(itemTypeIcon({ type: "shop" }), ShoppingBag);
  assert.equal(itemTypeIcon({ type: "photo spot" }), Camera);
  assert.equal(itemTypeIcon({ type: "nature" }), Mountain);
  assert.equal(itemTypeIcon({ type: "onsen" }), Waves);
  assert.equal(itemTypeIcon({ type: "station" }), TrainFront);
  assert.equal(itemTypeIcon({ type: "tour" }), Footprints);
  assert.equal(itemTypeIcon({ type: "theater" }), Music);
  assert.equal(itemTypeIcon({ type: "mystery" }), MapPin);
  assert.equal(itemTypeIcon({ type: "mystery", theme: "cultural_heritage" }), Landmark, "an unknown type falls back to the theme icon");
  assert.equal(itemTypeIcon({ type: "restaurant", placeType: "temple" }), Utensils, "the item type wins over a temple theme");
  assert.equal(itemTypeIcon({ type: "attraction", name: "Kanga-an Temple Shojin Ryori" }), Landmark, "a temple name breaks the generic attraction type");
  assert.equal(itemTypeIcon({ type: "attraction", name: "Autumn evenings at Kodai-ji", contentType: "city_event" }), CalendarDays);
  assert.equal(itemTypeIcon({ type: "attraction", name: "Philosopher's Path" }), Footprints);
});
