/**
 * V16 event columns, the V17 hour list and the V18 single-day column
 * (ledger `2026-12-02-r3-occasion-layouts-shell`). The grammar is the brief's: `gap`, `fixed`,
 * role lines, `No venue yet`, `Open all day`, `Ends`, and the transfer / getting-home leg lines.
 * PR A's held panels (checklist body, budget-by-event, backup, rain, surprise, interest) have no
 * line kind here — the model cannot draw them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  R3_EVENT_ADD,
  R3_SINGLE_ADD,
  R3_SINGLE_CAPTION,
  r3EventColumns,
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
  assert.equal(columns[0].meta, "Sat, Apr 10 \u00b7 15:00 \u00b7 Nanzen-ji \u00b7 42 invited");
  assert.equal(columns[0].noVenue, false);
  assert.equal(columns[1].meta, "Sat, Apr 10");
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
  assert.equal(columns[0].lines[1].status, "gap", "a 90-minute hole after photo hour is a gap");
  assert.equal(columns[0].lines[2].status, "fixed");
  assert.equal(columns[0].lines[3].status, "open_all_day");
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

test("V17: no backup / rain / surprise copy exists in the model", () => {
  const lines = r3HourLines({ items: [{ id: "a", name: "Dinner", startTime: "19:00" }] });
  const text = lines.map((l) => `${l.label} ${l.note ?? ""}`).join(" ");
  assert.doesNotMatch(text, /backup|rain|surprise|would you want/i);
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
