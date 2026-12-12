/**
 * The "What you've told us" fact edits: the shrink consequence, the booked block, the Undo body and the chips'
 * editor gate. The consequence arithmetic is the shared one the writer uses, so these tests pin the exact agreement
 * between the sheet's promise and the server's move.
 *
 * No network, no database: the route is read as source, the rest is pure.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  blockedChangeSentence,
  dateKeyOf,
  datesKeepDays,
  datesShrinkConsequence,
  movedToIdeasSentence,
  planDayLabel,
  planDays,
  removedDaySentence,
  restoreStopsBody,
} from "../../../../shared/dates-shrink";
import {
  PLAN_CHANGE_NOTICE_TYPE,
  planChangeNoticeRecipients,
  planChangeNoticeText,
} from "../../../../shared/plan-change-notice";
import { FACT_EDIT_COPY, R3_CHANGE_COPY, factChangeLabel, factEditable, partyLine, petLine } from "../r3-facts";
import { partySheetBody } from "../../components/r3/FactSheets";
import { FLIGHTS_COPY, flightAnchorBody } from "../../components/r3/FlightsSheet";

test("flights: an answer writes the anchor the reservation sheet already writes, times only", () => {
  const arrival = flightAnchorBody("arrival", { date: "2026-12-20", time: "16:40", place: "Kansai" });
  assert.deepEqual(arrival, {
    anchorType: "flight_arrival",
    anchorDatetime: "2026-12-20T16:40:00",
    description: "Arriving",
    location: "Kansai",
  });
  const departure = flightAnchorBody("departure", { date: "2026-12-23", time: "11:05" });
  assert.deepEqual(departure, { anchorType: "flight_departure", anchorDatetime: "2026-12-23T11:05:00", description: "Leaving" });
  assert.equal(flightAnchorBody("arrival", { date: "20/12/2026", time: "16:40" }), null, "a date the plan cannot read writes nothing");
  assert.equal(flightAnchorBody("arrival", { date: "2026-12-20", time: "" }), null, "no time, no anchor");
  assert.equal(FLIGHTS_COPY.timesOnly, "Times only. Nothing is booked.");

  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(board, /if \(key === "flight"\) return \(\) => setFlightsOpen\(true\);/);
  assert.match(board, /<FlightsSheet/, "the sheet is mounted");
  assert.match(board, /testId=\{`r3-chip-\$\{f\.fixedKind\}`\}/, "the Arriving and Leaving chips exist");
  // The stay question keeps Skip: its stored value needs a column, so no picker is wired yet.
  assert.match(board, /Stay keeps Skip only until the picker's one stored value exists/);
  assert.doesNotMatch(board, /if \(key === "stay"\)/);
});

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const stops = [
  { id: "s1", title: "Fushimi Inari", dayNumber: 1, booked: false },
  { id: "s2", title: "Nishiki Market", dayNumber: 3, booked: false },
  { id: "s3", title: "Gion walk", dayNumber: 3, booked: false },
  { id: "s4", title: "Sake tasting", dayNumber: null, booked: false },
];

test("days: a window is numbered from 1 and a reversed one is empty", () => {
  const days = planDays("2027-04-01", "2027-04-03");
  assert.deepEqual(days.map((d) => d.dateKey), ["2027-04-01", "2027-04-02", "2027-04-03"]);
  assert.deepEqual(days.map((d) => d.day), [1, 2, 3]);
  assert.deepEqual(planDays("2027-04-03", "2027-04-01"), []);
  assert.equal(dateKeyOf(null), null);
  assert.equal(dateKeyOf("2027-04-01T00:00:00.000Z"), "2027-04-01");
});

test("shrink: the stopped days' stops move, nothing else does, and their ids survive", () => {
  const c = datesShrinkConsequence({
    oldStart: "2027-04-01",
    oldEnd: "2027-04-03",
    newStart: "2027-04-01",
    newEnd: "2027-04-02",
    stops,
  });
  assert.deepEqual(c.removedDays.map((d) => d.day), [3]);
  assert.deepEqual(c.movedStops.map((s) => s.id), ["s2", "s3"]);
  assert.equal(c.blocked.length, 0, "nothing blocks an unbooked move");
  // Nothing is deleted: the same rows, with the same titles, are the ones that move.
  assert.deepEqual(c.movedStops.map((s) => s.title), ["Nishiki Market", "Gion walk"]);
  assert.equal(removedDaySentence(c.removedDays[0]), `${planDayLabel("2027-04-03")} is no longer in your trip. Its 2 stops move to Ideas.`);
});

test("shrink: a booked stop on a removed day blocks the whole change and says which", () => {
  const c = datesShrinkConsequence({
    oldStart: "2027-04-01",
    oldEnd: "2027-04-03",
    newStart: "2027-04-01",
    newEnd: "2027-04-02",
    stops: stops.map((s) => (s.id === "s2" ? { ...s, booked: true } : s)),
  });
  assert.equal(c.blocked.length, 1);
  assert.equal(c.blocked[0].stop.id, "s2");
  assert.equal(c.blocked[0].dateKey, "2027-04-03");
  assert.equal(
    blockedChangeSentence(c.blocked[0]),
    `Nishiki Market is booked on ${planDayLabel("2027-04-03")}. Change the booking before you change these dates.`,
  );
  // The sheet still names what WOULD move, so the refusal is explained rather than silent.
  assert.equal(c.movedStops.length, 2);
});

test("shift and grow: a same-length shift keeps every day, a longer window removes none", () => {
  const shift = { oldStart: "2027-04-01", oldEnd: "2027-04-03", newStart: "2027-04-02", newEnd: "2027-04-04" };
  assert.equal(datesKeepDays(shift), true);
  assert.deepEqual(datesShrinkConsequence({ ...shift, stops }).movedStops, []);
  const grow = { oldStart: "2027-04-01", oldEnd: "2027-04-02", newStart: "2027-04-01", newEnd: "2027-04-05" };
  assert.deepEqual(datesShrinkConsequence({ ...grow, stops }).removedDays, []);
  assert.equal(R3_CHANGE_COPY.stopsKeepDays, "Your stops keep their days.");
});

test("undo: the body puts every moved stop back on the day it came from", () => {
  const moved = [
    { id: "s2", title: "Nishiki Market", dayNumber: 3 },
    { id: "s3", title: "Gion walk", dayNumber: 3 },
    { id: "s9", title: "No day", dayNumber: null },
  ];
  assert.deepEqual(restoreStopsBody(moved), [
    { id: "s2", dayNumber: 3 },
    { id: "s3", dayNumber: 3 },
  ]);
  assert.equal(movedToIdeasSentence(1), "You changed your dates. 1 stop moved to Ideas.");
  assert.equal(movedToIdeasSentence(2), "You changed your dates. 2 stops moved to Ideas.");
  assert.equal(R3_CHANGE_COPY.nothingRemoved, "Nothing is removed. You can move them to a day again.");
});

test("chips: a guest gets no editor anywhere, and Where closes once a stop exists", () => {
  for (const key of ["where", "when", "who", "staying", "pace"] as const) {
    assert.equal(factEditable({ key, isOwner: false, stopCount: 0 }), false, `${key} is not a guest's`);
  }
  assert.equal(factEditable({ key: "where", isOwner: true, stopCount: 0 }), true);
  assert.equal(factEditable({ key: "where", isOwner: true, stopCount: 1 }), false, "Where hides its pencil with a stop");
  assert.equal(factEditable({ key: "when", isOwner: true, stopCount: 4 }), true, "dates stay editable with stops");
  assert.equal(factEditable({ key: "who", isOwner: true, stopCount: 4 }), true);
  assert.equal(factEditable({ key: "staying", isOwner: true, stopCount: 0 }), false, "the stay picker is another lane");
  assert.equal(factEditable({ key: "pace", isOwner: true, stopCount: 0 }), false, "pace has no column");
  assert.equal(factChangeLabel("When"), FACT_EDIT_COPY.change("When"));
  assert.equal(factChangeLabel("When"), "Change When");
});

test("the strip is a button with a pencil for the editor and a plain chip for a guest", () => {
  const src = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(src, /factEditable\(\{ key: key as FactKey, isOwner, stopCount: stops\.length \}\)/);
  assert.match(src, /onEdit=\{editable \? \(\) => openFactEditor\(key as FactKey\) : undefined\}/);
  assert.match(src, /ariaLabel=\{editable \? factChangeLabel\(R3_CHIP_LABEL\[key\]\) : undefined\}/);
  assert.match(src, /data-testid=\{`\$\{testId\}-pencil`\}/);
});

test("the dates sheet names the removed days before Save and sends the move in one request", () => {
  const sheet = read("client/src/components/r3/AddDatesSheet.tsx");
  assert.match(sheet, /datesShrinkConsequence\(\{ oldStart: startDate/);
  assert.match(sheet, /data-testid="r3-dates-removed-day"/);
  assert.match(sheet, /R3_CHANGE_COPY\.nothingRemoved/);
  assert.match(sheet, /blockedChangeSentence\(blocked\)/);
  assert.match(sheet, /moveStopsToIdeas: true/);
  assert.match(sheet, /onMoved\?\.\(moved\)/);
});

test("the server performs the move in the one PATCH and refuses a booked stop with 409", () => {
  const src = read("server/routes.ts");
  assert.match(src, /const moveStopsToIdeas = rawPatchBody\.moveStopsToIdeas === true;/);
  assert.match(src, /datesShrinkConsequence\(\{/);
  assert.match(src, /return res\.status\(409\)\.json\(\{\s*\n\s*message: blockedChangeSentence\(blocked\)/, "the block is a 409 naming the stop");
  assert.match(src, /for \(const stop of movedStops\) \{\s*\n\s*await storage\.updateItineraryItem\(stop\.id, \{ dayNumber: null \}/);
  assert.match(src, /const restoreStops = Array\.isArray\(rawPatchBody\.restoreStops\)/);
  assert.match(src, /res\.json\(\{ \.\.\.updatedTrip, movedStops \}\)/, "the response reports what moved");
  const shrink = read("server/routes.ts");
  assert.doesNotMatch(shrink, /DELETE FROM itinerary_items[\s\S]{0,80}moveStopsToIdeas/, "a move never deletes a row");
});

test("the change sentence reaches the owner and co-planners, never a guest", () => {
  const recipients = planChangeNoticeRecipients({
    ownerId: "u-owner",
    collaboratorIds: ["u-co1", null, "", "u-owner", "u-co2"],
    advisorIds: ["u-expert", "u-co1", null],
  });
  assert.deepEqual(recipients, ["u-owner", "u-co1", "u-co2", "u-expert"], "owner first, deduped, blanks dropped");
  assert.equal(planChangeNoticeRecipients({ ownerId: null }).length, 0, "a plan with no principals notifies nobody");
  assert.equal(planChangeNoticeText(2), "You changed your dates. 2 stops moved to Ideas.");
  assert.equal(PLAN_CHANGE_NOTICE_TYPE, "itinerary_update");
  // Guests are not a parameter: the function cannot be handed a share token, so it cannot notify one.
  assert.equal(planChangeNoticeRecipients.length, 1);

  // The ONE call site: after the move, inside the same dates PATCH.
  const route = read("server/routes.ts");
  assert.match(route, /if \(movedStops\.length > 0\) \{[\s\S]{0,160}notifyPlanChangeMovedStops\(\{ tripId: req\.params\.id, ownerId: trip\.userId, movedCount: movedStops\.length \}\)/);
  assert.ok(route.indexOf("notifyPlanChangeMovedStops({") > route.indexOf("for (const stop of movedStops)"));

  // The recipients and the notice itself live in the ONE service.
  const service = read("server/services/plan-change-notice.service.ts");
  assert.match(service, /tripCollaborators\.userId/);
  assert.match(service, /\["accepted", "assigned"\]\.includes\(String\(a\.status \?\? ""\)\)/, "accepted or assigned advisors only");
  assert.match(service, /type: PLAN_CHANGE_NOTICE_TYPE/);
  assert.match(service, /title: text/);
  assert.match(service, /a notice never fails the move/);
});

test("the change line carries a ten second undo on the stop removal's pattern", () => {
  const src = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(src, /setFactsChange\(\{ moved, prevStart, prevEnd \}\)/);
  assert.match(src, /window\.setTimeout\(\(\) => setFactsChange\(null\), 10_000\)/);
  assert.match(src, /data-testid="r3-facts-change"/);
  assert.match(src, /data-testid="r3-facts-change-undo"/);
  assert.match(src, /restoreStops: restoreStopsBody\(change\.moved\)/);
  assert.match(src, /startDate: change\.prevStart/);
});

test("idea 12: Finalize opens the chooser, and the plan is stamped only at the choice", () => {
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  // Pressing Finalize opens the chooser and calls nothing: no mutation, no version.
  const runFinalize = board.match(/const runFinalize = \(\) => \{[\s\S]*?\r?\n  \};/);
  assert.ok(runFinalize, "the handler is there");
  assert.match(runFinalize![0], /setFinalizeOpen\(true\)/);
  assert.doesNotMatch(runFinalize![0], /mutate/, "the press stamps nothing");
  // The choice stamps: onPick runs the ONE finalize mutation with the path.
  assert.match(board, /onPick=\{async \(lane\) => \{\r?\n\s+await finalizePlanMutation\.mutateAsync\(\{ path: lane \}\);/);
  // And the call carries the path.
  assert.match(read("client/src/components/plancard/SlipRail.tsx"), /vars\?\.path \? \{ path: vars\.path \} : undefined/);
  // The server refuses a path it does not know rather than finalizing anyway.
  const route = read("server/routes/routing.routes.ts");
  assert.match(route, /const pickedPath = \(req\.body \?\? \{\}\)\.path;/);
  assert.match(route, /!\["myself", "agent", "expert"\]\.includes\(String\(pickedPath\)\)/);
  assert.match(route, /code: "unknown_path"/);
  // Closing the chooser changes nothing: the close handler only resets state.
  const close = board.match(/onOpenChange=\{\(open\) => \{[\s\S]*?\n        \}\}/);
  assert.ok(close, "the close handler is there");
  assert.doesNotMatch(close![0], /mutate|apiRequest/);
});

test("board section A: the facts sit in one card, and the Who chip reads adults then children", () => {
  assert.equal(partyLine({ adults: 2, kids: 1 }), "2 adults, 1 child");
  assert.equal(partyLine({ adults: 1, kids: 2 }), "1 adult, 2 children");
  assert.equal(partyLine({ adults: 3, kids: 0 }), "3 adults");
  assert.equal(partyLine({ adults: 2, kids: null }), "2 adults");
  assert.equal(partyLine({ adults: null, kids: 2 }), "", "no stated adults, no line: the caller keeps its head count");

  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(board, /className="mt-4 rounded-xl border border-border bg-card p-4" data-testid="r3-strip"/, "one white card");
  assert.match(board, /uppercase[^"]*" data-testid="r3-strip-title">What you've told us</, "the label is drawn, small and uppercase");
  // A guest gets the card and the chips and never the row.
  assert.match(board, /\{!canEditBoard \? null : noDates \?/);
});

test("board section B: one shell, a party sheet of two steppers, and a stacked flights sheet", () => {
  const sheets = read("client/src/components/r3/FactSheets.tsx");
  assert.match(sheets, /createPortal\(/, "the backdrop is drawn on the body, so it covers the viewport");
  assert.match(sheets, /"absolute inset-0 flex flex-col overflow-y-auto p-6"/, "full screen at 390 with a 24px gutter");
  assert.match(sheets, /label="Adults"/);
  assert.match(sheets, /label="Children"/);
  // Not on this sheet: a child's age and the occasion form's nested box.
  assert.doesNotMatch(sheets, /InlineWhoPanel|Age of child/);
  assert.match(sheets, /style=\{\{ backgroundColor: BOARD_INK \}\}/, "Save is the black button");

  const flights = read("client/src/components/r3/FlightsSheet.tsx");
  assert.equal(flights.match(/FLIGHTS_COPY\.arriveTitle\}/g)?.length, 1, "the arrival question is the title and is not repeated");
  assert.match(flights, /FLIGHTS_COPY\.arriveWhere/);
  assert.ok(flights.indexOf("FLIGHTS_COPY.arriveWhere}") < flights.indexOf("FLIGHTS_COPY.leaveTitle}"), "arrival block, then leaving");
  assert.doesNotMatch(flights, /flex flex-wrap items-center gap-2/, "no side-by-side row to overflow at 390");

  const days = read("client/src/components/r3/DaysBoard.tsx");
  assert.equal(days.match(/className="shrink-0 rounded-xl border border-border bg-card p-3"/g)?.length, 2, "Ideas and each day carry the bottom bar's edge");
  assert.match(board_(), /rounded-xl border border-border bg-card" data-testid="r3-map-canvas-wrap"/);
});

function board_(): string {
  return read("client/src/pages/r3/PlanningSurface.tsx");
}

test("pets on the party sheet: a flat row, saved only when stated, and on the Who chip", () => {
  // The chip.
  assert.equal(partyLine({ adults: 2, kids: 0, petCount: 1, petKind: "Dog" }), "2 adults, 1 dog");
  assert.equal(partyLine({ adults: 2, kids: 1, petCount: 2, petKind: "dog" }), "2 adults, 1 child, 2 dogs");
  assert.equal(partyLine({ adults: 2, petCount: 1, petKind: null }), "2 adults, 1 pet");
  assert.equal(partyLine({ adults: 2, petCount: 3, petKind: " " }), "2 adults, 3 pets");
  assert.equal(partyLine({ adults: 2, petCount: 2, petKind: "dog and cat" }), "2 adults, 2 pets", "only one plain word is made plural");
  assert.equal(partyLine({ adults: 2, petCount: 0, petKind: "dog" }), "2 adults", "no pet, no mention");
  assert.equal(partyLine({ adults: 2, petCount: null }), "2 adults");
  assert.equal(petLine({ petCount: 0 }), "");

  // The save body.
  const base = { adults: 2, kids: 0, kidsStated: false };
  assert.deepEqual(partySheetBody({ ...base, pets: 0, petsStated: false, petKind: "" }), { adults: 2 }, "untouched: no petCount 0");
  assert.deepEqual(partySheetBody({ ...base, pets: 1, petsStated: true, petKind: " dog " }), { adults: 2, petCount: 1, petKind: "dog" });
  assert.deepEqual(partySheetBody({ ...base, pets: 2, petsStated: true, petKind: "" }), { adults: 2, petCount: 2, petKind: null });
  assert.deepEqual(partySheetBody({ ...base, pets: 0, petsStated: true, petKind: "dog" }), { adults: 2, petCount: 0, petKind: null }, "taking the pet off clears the kind");

  // The sheet: one more flat stepper row, the kind only once there is a pet, loaded from the plan.
  const sheets = read("client/src/components/r3/FactSheets.tsx");
  assert.match(sheets, /label="Pets"/);
  assert.match(sheets, /\{pets > 0 \? \(/);
  assert.match(sheets, /data-testid="r3-who-pet-kind"/);
  assert.match(sheets, /petsStated: petsTouched \|\| kindTouched \|\| current\.petCount != null/);
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(board, /petCount: \(trip as any\)\?\.petCount \?\? null,\n\s+petKind: \(trip as any\)\?\.petKind \?\? null,\n\s+\}\}/, "the sheet loads the plan's own pet fields");
});
