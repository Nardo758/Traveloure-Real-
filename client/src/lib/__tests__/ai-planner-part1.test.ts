/**
 * Adaptive AI planner, part 1 (Leon, Dec 11 2026): the shared stop-facts and logistics contract, the five plan
 * states, the one flat price and the pre-pay preview. Pure: no network, no database, no AI, no Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  HOURS_NOT_CHECKED_LABEL,
  PICKUP_INCLUDED_LABEL,
  anchorCentre,
  chainDayLegs,
  logisticsPoint,
  normalizeFlightNumber,
  paidResultVerdict,
  partySize,
  planAnchors,
  planLogistics,
  resolveStopFacts,
  stopHoursCheck,
  stopPartyCheck,
  tooTightPairs,
  type StopFacts,
  type StopFactsInput,
} from "@shared/getting-there";
import { aiPlannerPrice, classifyPlanState, daySlots, levelForState } from "@shared/plan-state";
import { buildAiPlannerPreview, resolveAiPlannerPrice } from "@shared/ai-planner-preview";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const KYOTO = { lat: 35.0116, lng: 135.7681 };
const FAR = { lat: 35.0394, lng: 135.7292 };
const STATION = { lat: 34.9858, lng: 135.7588 };
// 2027-04-01 is a Thursday.
const THU = "2027-04-01";
const WEEK = ["Monday: 9:00 AM \u2013 5:00 PM", "Tuesday: 9:00 AM \u2013 5:00 PM", "Wednesday: Closed", "Thursday: 9:00 AM \u2013 5:00 PM", "Friday: 9:00 AM \u2013 5:00 PM", "Saturday: 9:00 AM \u2013 5:00 PM", "Sunday: 9:00 AM \u2013 5:00 PM"];

function stop(id: string, item: Partial<StopFactsInput["item"]> = {}, extra: Partial<StopFactsInput> = {}): StopFacts {
  return resolveStopFacts({ item: { id, title: id, dayNumber: 1, latitude: KYOTO.lat, longitude: KYOTO.lng, ...item }, dateIso: THU, ...extra });
}

test("the contract has one import point, and a stop is read once", () => {
  assert.equal(typeof normalizeFlightNumber, "function", "the flight helpers still come from the same module");
  assert.match(read("shared/getting-there.ts"), /export \* from "\.\/stop-logistics";/);

  assert.deepEqual(logisticsPoint("35.0116", "135.7681"), KYOTO);
  assert.equal(logisticsPoint(35, null), null, "a half coordinate is no coordinate");
  assert.equal(logisticsPoint("", ""), null);
  assert.equal(logisticsPoint(120, 10), null);

  const s = stop("tea", { durationMinutes: null, coordSource: "places", bookingId: "b1", maxParticipants: 6, itemType: "activity", contentType: "city_event" }, {
    source: { kind: "listing", durationMinutes: 90, transport: { state: "included", pickupType: "hotel" }, photo: { url: "/uploads/tea.jpg", source: "ours" } },
    weekdayDescriptions: WEEK,
  });
  assert.equal(s.durationMinutes, 90, "the source's duration stands in when the stop states none");
  assert.equal(s.pointFromGoogle, true);
  assert.equal(s.fixed, "booked");
  assert.equal(s.hours.slotHeld, true);
  assert.equal(s.isEvent, true);
  assert.equal(s.maxParty, 6);
  assert.equal(s.photo?.url, "/uploads/tea.jpg", "the licensed cover photo rides along");
  assert.deepEqual(s.hours.ranges, [[540, 1020]]);
  assert.equal(stop("x", { lockedAt: new Date() }).fixed, "locked");
  assert.equal(stop("x", { origin: "expert" }).fixed, "expert");
  assert.equal(stop("x", { itemType: "meal" }).kind, "meal");
  assert.equal(stop("x", { itemType: "accommodation" }).kind, "stay");
});

test("legs: hotel pickup replaces the inbound leg, and the next leg starts from the drop-off", () => {
  const a = stop("a", { startTime: "09:00", endTime: "10:00" });
  const tour = stop("tour", { startTime: "10:30", durationMinutes: 120, latitude: FAR.lat, longitude: FAR.lng }, {
    source: { kind: "listing", transport: { state: "included", pickupType: "hotel" } },
    dropOffPoint: STATION,
  });
  const c = stop("c", { startTime: "13:00" });
  const stored = [
    { fromId: "a", toId: "tour", minutes: 45 },
    { fromId: "tour", toId: "c", minutes: 40, routed: true },
  ];

  const asked: Array<[unknown, unknown]> = [];
  const legs = chainDayLegs([c, tour, a], stored, 1, (from, to) => { asked.push([from, to]); return 12; });
  assert.deepEqual(legs.map((l) => [l.fromId, l.toId, l.kind]), [["a", "tour", "pickup_included"], ["tour", "c", "travel"]], "ordered by time, not by input");
  assert.equal(legs[0].label, PICKUP_INCLUDED_LABEL);
  assert.equal(legs[0].label, "Pickup included");
  assert.equal(legs[0].minutes, null, "the stored 45 minutes are not counted");
  assert.equal(legs[1].originKind, "drop_off");
  assert.deepEqual(legs[1].origin, STATION);
  assert.equal(legs[1].minutes, 12, "the stored 40 minutes timed a different start, so our own estimate is used");
  assert.deepEqual(asked, [[STATION, KYOTO]]);

  // With nothing to time the moved leg, it is not checked. Never the stale stored minutes.
  const noEstimate = chainDayLegs([a, tour, c], stored, 1);
  assert.equal(noEstimate[1].kind, "not_checked");
  assert.equal(noEstimate[1].notChecked, "moved_end");

  // Transport stated as not included: an ordinary leg, even with a hotel pickup type left on the row.
  const paid = stop("tour", { startTime: "10:30", latitude: FAR.lat, longitude: FAR.lng }, { source: { kind: "listing", transport: { state: "not_included", pickupType: "hotel" } } });
  assert.deepEqual(chainDayLegs([a, paid], stored, 1).map((l) => [l.kind, l.minutes]), [["travel", 45]]);

  // A station or meeting-point pickup: the party still travels, to the pickup point.
  const meet = stop("tour", { startTime: "10:30", latitude: FAR.lat, longitude: FAR.lng }, { source: { kind: "listing", transport: { state: "included", pickupType: "station" } }, pickupPoint: STATION });
  const toStation = chainDayLegs([a, meet], stored, 1, () => 9)[0];
  assert.equal(toStation.destinationKind, "pickup_point");
  assert.deepEqual(toStation.destination, STATION);
  assert.equal(toStation.minutes, 9);

  // A drop-off at the stop's own door changes nothing.
  const same = stop("tour", { startTime: "10:30", endTime: "12:30", latitude: FAR.lat, longitude: FAR.lng }, { dropOffPoint: { lat: FAR.lat + 0.0001, lng: FAR.lng } });
  assert.deepEqual(chainDayLegs([same, c], stored, 1).map((l) => [l.originKind, l.minutes, l.routed]), [["stop", 40, true]]);

  // No stored leg, or no point: not checked, and it says which.
  assert.equal(chainDayLegs([a, c], [], 1)[0].notChecked, "no_leg");
  assert.equal(chainDayLegs([a, stop("c", { startTime: "13:00", latitude: null, longitude: null })], [], 1)[0].notChecked, "no_point");
  // Stays are not stops of the day; other days are not chained.
  assert.equal(chainDayLegs([a, stop("hotel", { itemType: "accommodation" }), stop("d2", { dayNumber: 2 })], [], 1).length, 0);
});

test("too tight: the end of A plus the leg against the start of B", () => {
  const leg = [{ fromId: "a", toId: "b", minutes: 30 }];
  const run = (a: StopFacts, b: StopFacts, legs = leg) => tooTightPairs([a, b], chainDayLegs([a, b], legs, 1));

  // End time: leaves 11:00, 30 minutes, B at 11:20 -> 10 minutes short.
  const byEnd = run(stop("a", { startTime: "09:00", endTime: "11:00" }), stop("b", { startTime: "11:20" }));
  assert.deepEqual(byEnd.tight.map((t) => [t.gapMinutes, t.shortByMinutes, t.basis]), [[20, 10, "end_time"]]);
  // Duration: starts 09:00 for 120 minutes -> the same answer, from the duration.
  const byDuration = run(stop("a", { startTime: "09:00", durationMinutes: 120 }), stop("b", { startTime: "11:20" }));
  assert.deepEqual(byDuration.tight.map((t) => [t.shortByMinutes, t.basis]), [[10, "duration"]]);
  // Without the duration the same pair looked fine: that is the bug the duration closes.
  assert.equal(run(stop("a", { startTime: "09:00" }), stop("b", { startTime: "11:20" })).tight.length, 0);
  // Start only is still checked, the weaker way.
  assert.deepEqual(run(stop("a", { startTime: "11:00" }), stop("b", { startTime: "11:20" })).tight.map((t) => t.basis), ["start_only"]);
  // Exactly enough time is not tight.
  assert.equal(run(stop("a", { startTime: "09:00", endTime: "10:50" }), stop("b", { startTime: "11:20" })).tight.length, 0);

  // Not checked is counted, never passed: no leg minutes, or no time on B.
  assert.deepEqual([run(stop("a", { startTime: "09:00" }), stop("b", { startTime: "11:20" }), []).notChecked, run(stop("a", { startTime: "09:00" }), stop("b")).notChecked], [1, 1]);

  // A pickup counts no travel, and still cannot start before the stop ahead of it ends.
  const pickup = { source: { kind: "listing" as const, transport: { state: "included" as const, pickupType: "hotel" as const } } };
  const fine = run(stop("a", { startTime: "09:00", endTime: "11:00" }), stop("b", { startTime: "11:05" }, pickup));
  assert.deepEqual([fine.tight.length, fine.pickups, fine.checked], [0, 1, 1]);
  const overlap = run(stop("a", { startTime: "09:00", endTime: "11:30" }), stop("b", { startTime: "11:05" }, pickup));
  assert.deepEqual(overlap.tight.map((t) => [t.legMinutes, t.shortByMinutes]), [[0, 25]]);
});

test("hours: closed days, last entry, closing before the visit ends, timed entry, and not checked", () => {
  const open = { weekdayDescriptions: WEEK };
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "10:00", durationMinutes: 60 }, open)), { status: "ok", issues: [] });
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "08:00" }, open)).issues, ["before_opening"]);
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "17:30" }, open)).issues, ["after_closing"]);
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "16:00", durationMinutes: 90 }, open)).issues, ["closes_before_end"]);
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "16:00", endTime: "17:00" }, open)).issues, [], "ending at closing time is fine");
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "16:00" }, open)).issues, [], "no stated length: only the arrival is checked");

  // Closed on its weekday (2027-03-31 is a Wednesday), with or without a time.
  assert.deepEqual(stopHoursCheck(stop("s", {}, { ...open, dateIso: "2027-03-31" })), { status: "issue", issues: ["closed_day"] });
  // A stored closed date wins over a weekday that reads open.
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "10:00" }, { ...open, closedOnDate: true })).issues, ["closed_day"]);

  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "16:30" }, { ...open, lastAdmissionMin: 16 * 60 })).issues, ["after_last_admission"]);
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "10:00" }, { ...open, timedEntryRequired: true })).issues, ["timed_entry_no_slot"]);
  assert.deepEqual(stopHoursCheck(stop("s", { startTime: "10:00", bookingId: "b1" }, { ...open, timedEntryRequired: true })).issues, [], "a booked stop holds its slot");

  // Q7: nothing stored, an unreadable line, or a plan with no chosen dates -> not checked, labelled, never hidden.
  assert.equal(stopHoursCheck(stop("s", { startTime: "10:00" })).status, "not_checked");
  assert.equal(stopHoursCheck(stop("s", { startTime: "10:00" }, { weekdayDescriptions: ["Thursday: by appointment"] })).status, "not_checked");
  assert.equal(stopHoursCheck(stop("s", { startTime: "10:00" }, { ...open, dateIso: null })).status, "not_checked");
  assert.equal(stopHoursCheck(stop("s", {}, open)).status, "no_time");
  assert.equal(HOURS_NOT_CHECKED_LABEL, "Hours not checked yet");
});

test("party and pets", () => {
  assert.equal(partySize({ adults: 2, kids: 1, petCount: null }), 3);
  assert.equal(partySize({ adults: null, kids: 2, petCount: null }), 2);
  assert.equal(partySize({ adults: null, kids: null, petCount: 1 }), null, "nobody stated a party: not a party of one");

  const small = stop("s", { minParticipants: 2, maxParticipants: 4 });
  assert.deepEqual(stopPartyCheck({ adults: 4, kids: 2, petCount: null }, small).issues, ["party_over_max"]);
  assert.deepEqual(stopPartyCheck({ adults: 1, kids: null, petCount: null }, small).issues, ["party_under_min"]);
  assert.deepEqual(stopPartyCheck({ adults: 2, kids: 2, petCount: null }, small), { issues: [], sizeChecked: true, petsChecked: true });
  assert.equal(stopPartyCheck({ adults: null, kids: null, petCount: null }, small).sizeChecked, false);
  assert.equal(stopPartyCheck({ adults: 9, kids: null, petCount: null }, stop("s")).sizeChecked, false, "a stop with no stated limits is not checked");

  const pets = { adults: 2, kids: null, petCount: 1 };
  assert.deepEqual(stopPartyCheck(pets, stop("s", {}, { petsAllowed: false })).issues, ["pets_not_allowed"]);
  assert.deepEqual(stopPartyCheck(pets, stop("s", {}, { petsAllowed: true })), { issues: [], sizeChecked: false, petsChecked: true });
  assert.equal(stopPartyCheck(pets, stop("s")).petsChecked, false, "nothing says either way: not checked");
  assert.equal(stopPartyCheck({ adults: 2, kids: null, petCount: 0 }, stop("s", {}, { petsAllowed: false })).issues.length, 0, "no pets, no pet finding");

  const all = planLogistics({ stops: [stop("a"), stop("b", {}, { petsAllowed: false }), stop("idea", { dayNumber: null })], legs: [], party: pets });
  assert.deepEqual(all.party.issues, [{ stopId: "b", issues: ["pets_not_allowed"] }]);
  assert.deepEqual(all.party.petsNotChecked, ["a"], "ideas are not in a day and are not counted");
});

test("anchors, the centre, and what a paid result may add", () => {
  const event = stop("Gion Matsuri", { contentType: "city_event", latitude: null, longitude: null });
  const booked = stop("Tea ceremony", { bookingId: "b1", latitude: FAR.lat, longitude: FAR.lng });
  const anchors = planAnchors({ stay: { label: "Hotel Kanra", point: null }, area: { label: "Gion", point: STATION }, stops: [booked, event, stop("free")] });
  assert.deepEqual(anchors.map((a) => a.kind), ["stay", "area", "event", "booked"]);
  assert.equal(anchorCentre(anchors)?.anchor.kind, "area", "the strongest anchor that has a point");
  assert.equal(anchorCentre(planAnchors({ stops: [event] })), null);

  // Q8: a Google stop needs coordinates to pin on our map; without them it is skipped.
  assert.deepEqual(paidResultVerdict({ sourceKind: "google", point: null, hoursChecked: false }), { include: false, skipReason: "no_coordinates", hoursLabel: "Hours not checked yet" });
  assert.deepEqual(paidResultVerdict({ sourceKind: "google", point: KYOTO, hoursChecked: false }), { include: true, skipReason: null, hoursLabel: "Hours not checked yet" });
  assert.deepEqual(paidResultVerdict({ sourceKind: "catalog", point: null, hoursChecked: true }), { include: true, skipReason: null, hoursLabel: null });
});

const timed = (id: string, startTime: string, day = 1, item: Partial<StopFactsInput["item"]> = {}) => stop(id, { startTime, dayNumber: day, ...item });
const fullDay = (day: number) => [timed(`m${day}`, "09:00", day), timed(`l${day}`, "12:30", day, { itemType: "meal" }), timed(`a${day}`, "14:00", day), timed(`e${day}`, "20:30", day), timed(`d${day}`, "18:30", day, { itemType: "meal" })];

test("all five plan states, their levels and their open slots", () => {
  const classify = (stops: StopFacts[], o: { stay?: boolean; area?: boolean; bought?: boolean; dayCount?: number | null } = {}) =>
    classifyPlanState({
      boughtReadyMade: o.bought === true,
      dayCount: o.dayCount ?? 2,
      stops,
      anchors: planAnchors({ stay: o.stay ? { label: "Hotel", point: KYOTO } : null, area: o.area ? { label: "Gion", point: KYOTO } : null, stops }),
    });

  const empty = classify([]);
  assert.deepEqual([empty.state, empty.level, empty.openSlots, empty.openMeals], ["empty", "build_from_scratch", 6, 4]);
  assert.equal(classify([stop("idea", { dayNumber: null })]).state, "empty", "ideas have no day");

  // Anchored: something to build around, and no other stop. A stay, an area, an event or a booking each count.
  assert.deepEqual([classify([], { stay: true }).state, classify([], { area: true }).state], ["anchored", "anchored"]);
  assert.equal(classify([stop("Gion Matsuri", { contentType: "city_event", startTime: "19:00" })]).state, "anchored");
  assert.equal(classify([stop("Tea", { bookingId: "b1", startTime: "10:00" })]).level, "build_around_anchor");
  assert.equal(classify([stop("Gion Matsuri", { contentType: "city_event" })], { stay: true }).state, "anchored", "a stay and an event, nothing else");

  // Partial: at least one stop of the traveler's own, and something still open.
  const partial = classify([timed("temple", "10:00")], { stay: true });
  assert.deepEqual([partial.state, partial.level, partial.openSlots, partial.openMeals], ["partial", "fill_gaps", 5, 4]);

  // Full: nothing open on any day.
  const full = classify([...fullDay(1), ...fullDay(2)]);
  assert.deepEqual([full.state, full.level, full.openSlots, full.openMeals], ["full", "optimize", 0, 0]);
  assert.equal(classify([...fullDay(1), ...fullDay(2)], { dayCount: 3 }).state, "partial", "a third day with nothing in it is open");

  // Bought ready-made: whatever else is true, the planner is not offered.
  const bought = classify(fullDay(1), { bought: true });
  assert.deepEqual([bought.state, bought.level], ["ready_made", null]);
  assert.equal(levelForState("ready_made"), null);

  // Slots: a meal fills its meal, not a daypart; an untimed stop takes the first open slot; a stay takes none.
  assert.deepEqual(daySlots([timed("l", "12:30", 1, { itemType: "meal" })], 1), { dayNumber: 1, openDayparts: ["morning", "afternoon", "evening"], openMeals: ["dinner"] });
  assert.deepEqual(daySlots([stop("untimed"), timed("eve", "19:00")], 1).openDayparts, ["afternoon"]);
  assert.deepEqual(daySlots([stop("hotel", { itemType: "accommodation", startTime: "15:00" })], 1).openDayparts.length, 3);
  // No dates: the highest day a stop sits in.
  assert.equal(classify([timed("x", "10:00", 3)], { dayCount: null }).dayCount, 3);
});

test("one flat price at every level, and 0 under a Trip Pass", async () => {
  assert.deepEqual(aiPlannerPrice({ flatCents: 499, coveredByTripPass: false }), { priceCents: 499, chargeCents: 499, coveredByTripPass: false, currency: "USD" });
  assert.deepEqual(aiPlannerPrice({ flatCents: 499, coveredByTripPass: true }), { priceCents: 499, chargeCents: 0, coveredByTripPass: true, currency: "USD" });
  assert.throws(() => aiPlannerPrice({ flatCents: 0, coveredByTripPass: false }), /positive/);
  assert.throws(() => aiPlannerPrice({ flatCents: 4.5, coveredByTripPass: false }), /positive/);

  // The price takes no state and no level, so the four levels cannot differ.
  assert.equal(aiPlannerPrice.length, 1);
  assert.doesNotMatch(read("shared/plan-state.ts").split("export function aiPlannerPrice")[1], /level|state/);

  const calls: string[] = [];
  const deps = (covered: boolean) => ({ flatCents: async () => { calls.push("band"); return 700; }, coveredByTripPass: async (id: string) => { calls.push(`pass:${id}`); return covered; } });
  assert.equal((await resolveAiPlannerPrice("t1", deps(false))).chargeCents, 700);
  assert.deepEqual(await resolveAiPlannerPrice("t1", deps(true)), { priceCents: 700, chargeCents: 0, coveredByTripPass: true, currency: "USD" });
  assert.deepEqual(calls.slice(0, 2).sort(), ["band", "pass:t1"]);
  // An unreadable band refuses; it never prices itself.
  await assert.rejects(resolveAiPlannerPrice("t1", { flatCents: async () => { throw new Error("no band"); }, coveredByTripPass: async () => false }), /no band/);

  // No amount in code: the loader reads the admin band and the pass through the existing resolvers.
  const svc = read("server/services/ai-planner-preview.service.ts");
  assert.match(svc, /flatCents: resolveAiTaskChargeCents/);
  assert.match(svc, /coversAction\(id, "ai_task"\)/);
  for (const f of ["shared/plan-state.ts", "shared/ai-planner-preview.ts", "server/services/ai-planner-preview.service.ts"]) assert.doesNotMatch(read(f), /\b\d{3,4}\s*(cents|\/\s*100)|priceCents:\s*\d/, f);
});

test("the preview: state, kept, added, checked, source order and price", () => {
  const trip = { startDate: "2027-04-01", endDate: "2027-04-02", datesConfirmedAt: new Date(), adults: 2, kids: 1, petCount: 1 };
  const price = aiPlannerPrice({ flatCents: 700, coveredByTripPass: false });
  const items = [
    { id: "hotel", title: "Hotel Kanra", itemType: "accommodation", dayNumber: 1, latitude: KYOTO.lat, longitude: KYOTO.lng },
    { id: "temple", title: "Kinkaku-ji", dayNumber: 1, startTime: "09:00", durationMinutes: 120, latitude: FAR.lat, longitude: FAR.lng },
    { id: "tea", title: "Tea ceremony", dayNumber: 1, startTime: "11:10", latitude: KYOTO.lat, longitude: KYOTO.lng, bookingId: "b1", providerServiceId: "svc-1" },
    { id: "garden", title: "Garden", dayNumber: 1, startTime: "15:00", lockedAt: new Date() },
    { id: "idea", title: "Maybe", dayNumber: null },
  ];
  const built = buildAiPlannerPreview({
    trip,
    items,
    legs: [{ fromId: "temple", toId: "tea", minutes: 25, routed: true }],
    facts: { temple: [{ factType: "hours", value: { weekdayDescriptions: WEEK } }], tea: [{ factType: "closed_dates", value: { ranges: [{ from: "2027-04-01", to: "2027-04-01" }] } }] },
    sourceDetails: { tea: { kind: "listing", detailsPath: "/services/svc-1" } },
    boughtReadyMade: false,
    price,
  });
  const p = built.preview;
  assert.deepEqual([p.state, p.level, p.dayCount, p.datesChosen], ["partial", "fill_gaps", 2, true]);
  assert.deepEqual(p.kept, { stops: 3, booked: 1, locked: 1, expert: 0, anchors: [{ kind: "stay", label: "Hotel Kanra" }, { kind: "booked", label: "Tea ceremony" }] });
  assert.deepEqual(p.add, { openSlots: 4, openMeals: 4, estimatedStops: 8 });
  assert.equal(p.checked.tooTight, 1, "09:00 plus 120 minutes plus a 25 minute leg does not reach 11:10");
  assert.equal(p.checked.hoursOk, 1);
  assert.equal(p.checked.hoursNotChecked, 1, "the garden has no stored hours");
  assert.equal(p.checked.unpinned, 1);
  assert.equal(p.checked.petsNotChecked, 3);
  assert.deepEqual(p.sourceMix.order, ["catalog", "indexed_site", "google"]);
  assert.deepEqual(p.sourceMix.onPlan, { fromOurCatalog: 1, typedByHand: 2 });
  assert.deepEqual(p.price, price);
  assert.equal(built.logistics.hours.issues.find((i) => i.stopId === "tea")?.issues[0], "closed_day");

  // Dates nobody chose: hours are not checked against a placeholder day.
  const undated = buildAiPlannerPreview({ trip: { ...trip, datesConfirmedAt: null }, items, legs: [], facts: { temple: [{ factType: "hours", value: { weekdayDescriptions: WEEK } }] }, sourceDetails: {}, boughtReadyMade: false, price: null }).preview;
  assert.deepEqual([undated.datesChosen, undated.checked.hoursOk, undated.checked.hoursNotChecked, undated.price], [false, 0, 3, null]);

  // Empty and full.
  const empty = buildAiPlannerPreview({ trip, items: [], legs: [], facts: {}, sourceDetails: {}, boughtReadyMade: false, price }).preview;
  assert.deepEqual([empty.state, empty.kept.stops, empty.add.estimatedStops], ["empty", 0, 10]);
  const fullItems = [1, 2].flatMap((d) => fullDay(d).map((s) => ({ id: s.id, title: s.id, dayNumber: d, startTime: s.startTime, itemType: s.kind === "meal" ? "meal" : "activity" })));
  assert.deepEqual(buildAiPlannerPreview({ trip, items: fullItems, legs: [], facts: {}, sourceDetails: {}, boughtReadyMade: false, price }).preview.add, { openSlots: 0, openMeals: 0, estimatedStops: 0 });
});

test("the endpoint: free, read-only, write-gated, and 409 on a bought ready-made plan", () => {
  const route = read("server/routes/optimization.routes.ts").split('router.get("/api/trips/:tripId/ai-planner/preview"')[1].split(/\r?\n\}\);/)[0];
  assert.match(route, /isAuthenticated/);
  assert.match(route, /authorizeTripLogistics\(tripId, userId, "GET \/api\/trips\/:tripId\/ai-planner\/preview", \{ requireWriteAccess: true \}\)/);
  assert.match(route, /result\.reason === "ready_made"\) return res\.status\(409\)\.json\(\{ error: "ready_made_plan" \}\)/);
  assert.doesNotMatch(route, /req\.body|req\.query|stripe|paymentIntent/i, "nothing but the id is taken from the caller, and nothing is charged");

  const svc = read("server/services/ai-planner-preview.service.ts");
  const refusal = svc.indexOf('reason: "ready_made"');
  assert.ok(refusal > 0 && refusal < svc.indexOf("db.select().from(itineraryItems)"), "a bought ready-made plan is refused before anything else is read");
  assert.match(svc, /readyMadeProvenanceForTrip\(tripId\)/);
  assert.doesNotMatch(svc, /\.insert\(|\.update\(|\.delete\(|anthropic|openai|stripe\./i, "no write, no model call, no payment");
});
