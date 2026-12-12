/**
 * Adaptive AI planner, part 3B (Leon, Dec 11 2026): the card wired to the paid run, "What changed" with the
 * 10 second Undo, anchor framing, slot-aware add, source badges, the legacy Optimize card on a bought ready-made
 * plan, and the OSM pin allowance for our own stops.
 * No network, no database, no AI, no Stripe.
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
import { aiPlannerPrice, daySlots } from "@shared/plan-state";
import { buildAiPlannerPreview } from "@shared/ai-planner-preview";
import { resolveStopFacts } from "@shared/getting-there";
import { everyLocatedPointOsmPinnable, osmPinAllowed } from "@shared/item-coord-source";
import {
  AI_PLANNER_COPY,
  aiPlannerButtonLabel,
  aiPlannerChargeBasis,
  aiPlannerPayLabel,
  aiPlannerPaymentLine,
  aiPlannerPriceLabel,
  anchorChips,
  clockLabel,
  daySlotChips,
  headerUsesAdaptiveRun,
  legacyOptimizeShown,
  slotAddTarget,
  stopSourceBadge,
  undoBar,
  undoSecondsLeft,
  whatChangedModel,
  type AiPlannerPreview,
  type AiPlannerRunResult,
} from "../ai-planner";
import { AiPlannerCardView, AiPlannerResultView } from "../../components/r3/AiPlannerCard";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const TRIP = { startDate: "2027-04-01", endDate: "2027-04-02", datesConfirmedAt: new Date(), adults: 2, kids: 1, petCount: null };
function preview(items: any[], o: { covered?: boolean; area?: any; extra?: Partial<AiPlannerPreview> } = {}): AiPlannerPreview {
  const built = buildAiPlannerPreview({
    trip: TRIP,
    items,
    legs: [],
    facts: {},
    sourceDetails: {},
    area: o.area ?? null,
    boughtReadyMade: false,
    price: aiPlannerPrice({ flatCents: 700, coveredByTripPass: o.covered === true }),
  });
  return { ...built.preview, slots: built.state.days, areaAnchor: null, freeRerunUntil: null, ...o.extra };
}
const PARTIAL_ITEMS = [
  { id: "s1", title: "Kinkaku-ji", dayNumber: 1, startTime: "10:00" },
  { id: "s2", title: "Tea ceremony", dayNumber: 1, startTime: "14:00", bookingId: "b1" },
];
const render = (el: React.ReactElement) => renderToString(createElement(Router, { ssrPath: "/plans/t1" } as any, el));
const card = (p: AiPlannerPreview, props: Record<string, unknown> = {}) =>
  render(createElement(AiPlannerCardView, { preview: p, city: "Kyoto, Japan", open: true, onOpen() {}, onClose() {}, onPay() {}, ...props } as any));

const AT = Date.parse("2027-04-01T12:00:00Z");
const RESULT: AiPlannerRunResult = {
  runId: "run-1",
  level: "fill_gaps",
  basis: "paid",
  chargedCents: 700,
  diff: {
    added: [
      { itemId: "n1", title: "Nishiki Market", dayNumber: 1, startTime: "12:30", sourceKind: "catalog", sourceLabel: "Traveloure catalog", hoursLabel: "Hours not checked yet", onMap: true },
      { itemId: "n2", title: "Pontocho alley", dayNumber: 1, startTime: "18:30", sourceKind: "google", sourceLabel: "Found on Google", hoursLabel: null, onMap: true },
      { itemId: "n3", title: "Guide teahouse", dayNumber: 2, startTime: "14:30", sourceKind: "indexed", sourceLabel: "From Kyoto City Guide", hoursLabel: null, onMap: false },
    ],
    moved: [],
    removed: [],
    kept: { count: 2, itemIds: ["s1", "s2"] },
    skipped: [],
    unfilled: 0,
  },
  undo: { runId: "run-1", expiresAt: new Date(AT + 10_000).toISOString(), seconds: 10 },
};
const result = (nowMs: number, props: Record<string, unknown> = {}) =>
  render(createElement(AiPlannerResultView, { result: RESULT, nowMs, undone: false, undoing: false, onUndo() {}, onDone() {}, ...props } as any));

test("a Trip Pass run reads \"Included with Trip Pass\" and never a zero amount", () => {
  const covered = preview(PARTIAL_ITEMS, { covered: true });
  assert.equal(aiPlannerChargeBasis(covered), "trip_pass");
  assert.equal(aiPlannerPriceLabel(covered), "Included with Trip Pass");
  assert.equal(aiPlannerButtonLabel(covered), "Fill the gaps \u00B7 Included with Trip Pass");
  assert.equal(aiPlannerPayLabel(covered), "Fill now");
  assert.equal(aiPlannerPaymentLine(covered), AI_PLANNER_COPY.tripPassLine);
  for (const html of [card(covered), card(covered, { open: false }), card(preview([], { covered: true }))]) {
    assert.doesNotMatch(html, /\$0|0\.00|Pay /, "nothing is paid, so nothing says Pay or a zero price");
    assert.match(html, /Included with Trip Pass/);
  }

  // Inside the 24 hours after a paid run: a free re-run, said in words.
  const rerun = preview(PARTIAL_ITEMS, { extra: { freeRerunUntil: new Date(AT + 3 * 3600_000).toISOString() } });
  assert.equal(aiPlannerChargeBasis(rerun, AT), "free_rerun");
  assert.equal(aiPlannerChargeBasis(rerun, AT + 4 * 3600_000), "pay", "the window closes on the server's own time");
  assert.match(aiPlannerPaymentLine(rerun, AT), /^Free re-run until .+\. You see every change and can undo it\.$/);
  const far = preview(PARTIAL_ITEMS, { extra: { freeRerunUntil: new Date(Date.now() + 3600_000).toISOString() } });
  assert.equal(aiPlannerButtonLabel(far), "Fill the gaps \u00B7 Free re-run");
  assert.equal(aiPlannerPayLabel(far), "Fill now");
  assert.doesNotMatch(card(far), /\$\d|Pay /);

  // Otherwise the flat price, as before.
  const paid = preview(PARTIAL_ITEMS);
  assert.equal(aiPlannerChargeBasis(paid), "pay");
  assert.equal(aiPlannerPayLabel(paid), "Pay $7.00 and fill");
  assert.equal(aiPlannerPaymentLine(paid), AI_PLANNER_COPY.onePayment);
  // A Trip Pass wins over a free re-run, the same order the server uses.
  assert.equal(aiPlannerChargeBasis({ ...covered, freeRerunUntil: new Date(Date.now() + 3600_000).toISOString() }), "trip_pass");
});

test("the 10 second Undo counts down, then goes away", () => {
  const exp = RESULT.undo.expiresAt;
  assert.equal(undoSecondsLeft(exp, AT), 10);
  assert.equal(undoSecondsLeft(exp, AT + 1_500), 9);
  assert.equal(undoSecondsLeft(exp, AT + 9_999), 1);
  assert.equal(undoSecondsLeft(exp, AT + 10_000), 0);
  assert.equal(undoSecondsLeft(exp, AT + 60_000), 0);
  assert.equal(undoSecondsLeft(null, AT), 0);
  assert.equal(undoSecondsLeft("not a date", AT), 0);

  assert.deepEqual(undoBar({ expiresAt: exp, nowMs: AT + 2_000, undone: false, undoing: false }), { canUndo: true, secondsLeft: 8, label: "Undo \u00B7 8s" });
  assert.equal(undoBar({ expiresAt: exp, nowMs: AT + 2_000, undone: false, undoing: true }).canUndo, false, "one press at a time");
  assert.deepEqual(undoBar({ expiresAt: exp, nowMs: AT + 10_001, undone: false, undoing: false }), { canUndo: false, secondsLeft: 0, label: null });
  assert.deepEqual(undoBar({ expiresAt: exp, nowMs: AT + 2_000, undone: true, undoing: false }), { canUndo: false, secondsLeft: 0, label: null });

  const open = result(AT + 3_000);
  assert.match(open, /data-testid="r3-ai-planner-undo"[^>]*>Undo \u00B7 7s</);
  assert.doesNotMatch(open.match(/<button[^>]*r3-ai-planner-undo[^>]*>/)![0], /disabled=""/);
  assert.match(result(AT + 3_000, { undoing: true }).match(/<button[^>]*r3-ai-planner-undo[^>]*>/)![0], /disabled=""/);

  const closed = result(AT + 11_000);
  assert.doesNotMatch(closed, /r3-ai-planner-undo"/, "after 10 seconds there is no Undo to press");
  assert.match(closed, /r3-ai-planner-what-changed/, "the changes stay readable");

  const undone = result(AT + 3_000, { undone: true });
  assert.match(undone, /Run undone\. Your plan is back as it was\./);
  assert.doesNotMatch(undone, /r3-ai-planner-undo"|r3-ai-planner-what-changed/);
  assert.match(result(AT + 3_000, { undoError: "The 10 seconds to undo this run have passed. Your plan stays as it is now." }), /role="alert"[^>]*>The 10 seconds to undo/);

  // The card asks the server; the server decides whether the window is still open.
  const src = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(src, /postJson\(`\$\{base\}\/undo`, "POST", \{ runId: result\.runId \}\)/);
  assert.match(src, /if \(!windowOpen\) return;\n\s+const t = setInterval\(\(\) => setNowMs\(Date\.now\(\)\), 250\);/, "the clock ticks only while the window is open");
});

test("what changed: one line, then Added, Moved and Kept", () => {
  const m = whatChangedModel(RESULT);
  assert.equal(m.line, "3 gaps filled. Your stops did not move.");
  assert.deepEqual(m.added.map((r) => r.title), ["Nishiki Market", "Pontocho alley", "Guide teahouse"]);
  assert.equal(m.added[0].detail, "Day 1 \u00B7 12:30 PM \u00B7 Traveloure catalog \u00B7 Hours not checked yet");
  assert.equal(m.added[1].detail, "Day 1 \u00B7 6:30 PM \u00B7 Found on Google");
  assert.deepEqual(m.added[0].tags, ["New"]);
  assert.deepEqual(m.added[2].tags, ["New", "Not on the map"]);
  assert.equal(m.kept, "Your 2 stops stay on their days.");
  assert.equal(m.footer, "Booked and pinned stops did not move.");

  const built = whatChangedModel({ ...RESULT, level: "build_from_scratch", diff: { ...RESULT.diff, moved: [{ itemId: "x", title: "Garden", dayNumber: 2, from: "10:00", to: "13:00" }], kept: { count: 0, itemIds: [] } } });
  assert.equal(built.line, "Your plan is built. 3 stops added, 1 moved.");
  assert.equal(built.moved[0].detail, "Day 2 \u00B7 10:00 AM to 1:00 PM");
  assert.equal(built.kept, null);
  assert.equal(clockLabel("00:15"), "12:15 AM");
  assert.equal(clockLabel("12:00"), "12:00 PM");

  const html = result(AT);
  for (const text of ["What changed", "Added", "Kept", "Nishiki Market", "Found on Google", "From Kyoto City Guide", "Not on the map", "Booked and pinned stops did not move."]) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /r3-ai-planner-changed-moved/, "a fill moves nothing, so there is no Moved row");
  assert.doesNotMatch(html, /\u2014/);
});

test("the card starts the paid run, pays when asked, and re-asks for the same run by its id", () => {
  const src = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(src, /postJson\(`\$\{base\}\/run`, "POST", runId \? \{ runId \} : \{\}\)/);
  assert.match(src, /out\.status === 402 && out\.data\?\.clientSecret && out\.data\?\.runId/);
  assert.match(src, /onSuccess=\{\(\) => void run\(sheet\.runId\)\}/, "after the payment the same run is asked for again");
  assert.match(src, /if \(inFlight\.current\) return;/, "a double press starts one run");
  assert.match(src, /typeof out\.data\?\.message === "string" && out\.data\.message \? out\.data\.message : AI_PLANNER_COPY\.runFailed/);
  assert.doesNotMatch(src, /amountCents:\s*\d|priceCents|import StripeCheckout/, "no amount is decided here, and Stripe loads only when a payment is needed");
  // All four levels run here, Optimize on a full plan included: there is no hand-off to the older panel.
  assert.match(src, /onPay=\{\(\) => void run\(\)\}/);
  assert.doesNotMatch(src, /onOptimize|level === "optimize" \?/);
  const fullPlan = preview([1, 2].flatMap((d) => [["Temple", "09:00"], ["Lunch", "12:30", "meal"], ["Garden", "14:00"], ["Dinner", "18:30", "meal"], ["Show", "20:30"]].map(([t, s, k]) => ({ id: `${t}${d}`, title: t, dayNumber: d, startTime: s, ...(k ? { itemType: k } : {}) }))));
  assert.equal(fullPlan.level, "optimize");
  assert.match(card(fullPlan), /data-testid="r3-ai-planner-pay"[^>]*>Pay \$7\.00 and optimize</);
  assert.equal(whatChangedModel({ ...RESULT, level: "optimize", diff: { ...RESULT.diff, added: [], moved: [{ itemId: "x", title: "Garden", dayNumber: 1, from: "14:00", to: "10:30" }] } }).line, "Your plan is built. 0 stops added, 1 moved.");

  const busy = card(preview(PARTIAL_ITEMS), { busy: true });
  assert.match(busy.match(/<button[^>]*r3-ai-planner-pay[^>]*>/)![0], /disabled=""/);
  assert.match(busy, /Working on your plan/);
  assert.match(card(preview(PARTIAL_ITEMS), { error: "There is nothing to add or move on this plan right now. You have not been charged." }), /role="alert"[^>]*>There is nothing to add/);
});

test("the legacy Optimize card is never drawn on a bought ready-made plan", () => {
  for (const plannerShown of [true, false]) for (const plannerLoading of [true, false]) {
    assert.equal(legacyOptimizeShown({ readyMade: true, plannerShown, plannerLoading }), false);
  }
  assert.equal(legacyOptimizeShown({ readyMade: false, plannerShown: false, plannerLoading: false }), true);
  assert.equal(legacyOptimizeShown({ readyMade: false, plannerShown: true, plannerLoading: false }), false, "the adaptive button is the only Optimize where it is drawn");
  assert.equal(legacyOptimizeShown({ readyMade: false, plannerShown: false, plannerLoading: true }), false);

  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(surface, /const hideOptimize = readyMade;/, "dated or not, a bought ready-made plan hides it");
  assert.match(surface, /legacyOptimizeShown\(\{ readyMade: hideOptimize,/);
  assert.match(surface, /\{hideOptimize \? null : <button[\s\S]{0,400}data-testid="r3-header-optimize"/, "the occasion header's Optimize goes too");
  // The planner itself is not asked for, and not drawn, on such a plan.
  assert.match(read("client/src/components/r3/AiPlannerCard.tsx"), /const enabled = input\.isOwner && !waitlist && !input\.readyMade && !!input\.tripId;/);
});

test("the occasion header's button is the adaptive AI button and runs through the adaptive run", () => {
  assert.equal(headerUsesAdaptiveRun({ occasionMode: true, plannerShown: true, hasPreview: true }), true);
  assert.equal(headerUsesAdaptiveRun({ occasionMode: false, plannerShown: true, hasPreview: true }), false, "ordinary boards draw the card itself");
  assert.equal(headerUsesAdaptiveRun({ occasionMode: true, plannerShown: false, hasPreview: true }), false, "not the owner, a waitlist, a ready-made plan");
  assert.equal(headerUsesAdaptiveRun({ occasionMode: true, plannerShown: true, hasPreview: false }), false);

  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(surface, /onClick=\{headerAdaptive \? \(\) => setHeaderAiSignal\(\(n\) => n \+ 1\) : openHeaderOptimize\}/);
  assert.match(surface, /\{headerAdaptive \? aiPlannerButtonLabel\(aiPlanner\.preview!\) \?\? headerOptimize : headerOptimize\}/);
  assert.match(surface, /\{headerAdaptive && aiPlanner\.preview \? \(\n\s+<AiPlannerCard[\s\S]{0,400}headless\n\s+openSignal=\{headerAiSignal\}/);
  assert.match(surface, /\{occasionMode && !headerAdaptive \? \(\n\s+<OptimizePayPanel/, "the older pay panel is not mounted beside it");
  assert.match(surface, /useOptimizerLeadData\(tripId, occasionMode && !headerAdaptive && !aiPlanner\.loading\)/, "and its fee is not read");
  assert.match(surface, /\{hideOptimize \? null : <button/, "a bought ready-made plan still has no button at all");

  // Opened from the header, the card draws nothing until then, and opening charges nothing.
  const p = preview(PARTIAL_ITEMS);
  assert.equal(card(p, { headless: true, open: false }), "");
  assert.match(card(p, { headless: true }), /r3-ai-planner-preview/);
  const src = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(src, /if \(openSignal <= 0\) return;\n\s+setResult\(null\);\n\s+setOpen\(true\);/);
});

test("our own stops pin on the OSM map; a Google point picked by hand still does not", () => {
  assert.equal(osmPinAllowed({ coordSource: null, sourceKind: "catalog" }), true);
  assert.equal(osmPinAllowed({ coordSource: null, sourceKind: "indexed" }), true);
  assert.equal(osmPinAllowed({ coordSource: "places", sourceKind: "google" }), true);
  assert.equal(osmPinAllowed({ coordSource: null, catalogRef: true }), true, "a stop that points at our catalog");
  assert.equal(osmPinAllowed({ coordSource: "places", catalogRef: false }), false);
  assert.equal(osmPinAllowed({ coordSource: null }), false);
  assert.equal(osmPinAllowed({ coordSource: "places", sourceKind: "made_up" }), false, "only the three kinds the server stamps");

  const mix = [
    { located: true, coordSource: null, sourceKind: "catalog" },
    { located: true, coordSource: null, sourceKind: "indexed" },
    { located: true, coordSource: "places", sourceKind: "google" },
    { located: true, coordSource: null, catalogRef: true },
    { located: false, coordSource: null },
  ];
  assert.equal(everyLocatedPointOsmPinnable(mix), true);
  assert.equal(everyLocatedPointOsmPinnable([...mix, { located: true, coordSource: "places" }]), false);
  const panel = read("client/src/components/plan/DaysMapPanel.tsx");
  assert.match(panel, /sourceKind: \(a as any\)\.sourceKind \?\? null, catalogRef: !!\(a as any\)\.sourceDetails/);
  assert.doesNotMatch(read("shared/item-coord-source.ts"), /https?:\/\//, "the rule names no tiles and no photos");
});

test("source badges say where a stop the planner added came from", () => {
  assert.equal(stopSourceBadge({ sourceKind: "google", sourceLabel: "Found on Google" }), "Found on Google");
  assert.equal(stopSourceBadge({ sourceKind: "catalog", sourceLabel: "Traveloure catalog" }), "Traveloure catalog");
  assert.equal(stopSourceBadge({ sourceKind: "indexed", sourceLabel: "From Kyoto City Guide" }), "From Kyoto City Guide");
  assert.equal(stopSourceBadge({ sourceKind: null, sourceLabel: "Found on Google" }), null, "no stamp, no badge");
  assert.equal(stopSourceBadge({ sourceKind: "other", sourceLabel: "x" }), null);
  assert.equal(stopSourceBadge({ sourceKind: "google", sourceLabel: " " }), null, "the label is the server's; none is made up here");
  assert.equal(stopSourceBadge(null), null);
  for (const f of ["client/src/components/r3/DaysBoard.tsx", "client/src/components/r3/PhoneDays.tsx"]) {
    assert.match(read(f), /\{stopSourceBadge\(stop\) \? \(\n\s+<p [^>]*data-testid="r3-stop-source-badge"/, f);
  }
});

test("slot-aware add: a day's open slots open the picker on that day and hour", () => {
  const p = preview(PARTIAL_ITEMS);
  assert.deepEqual(daySlotChips(p.slots, 1).map((c) => [c.slot, c.label, c.meal]), [["lunch", "Add lunch", true], ["dinner", "Add dinner", true], ["evening", "Evening", false]]);
  assert.deepEqual(daySlotChips(p.slots, 2).map((c) => c.label), ["Morning", "Add lunch", "Afternoon", "Add dinner", "Evening"]);
  assert.deepEqual(daySlotChips(p.slots, 9), []);
  assert.deepEqual(daySlotChips(null, 1), []);

  assert.deepEqual(slotAddTarget(2, "Fri Apr 2", "afternoon"), { dayNumber: 2, label: "Fri Apr 2 afternoon", startTime: "14:00" });
  assert.deepEqual(slotAddTarget(1, "Thu Apr 1", "lunch"), { dayNumber: 1, label: "Thu Apr 1 lunch", startTime: "12:00", itemType: "meal" });

  // A stop added from a slot closes that slot, by the server's own slot rule.
  for (const slot of ["morning", "lunch", "afternoon", "dinner", "evening"] as const) {
    const t = slotAddTarget(1, "Day 1", slot);
    const stop = resolveStopFacts({ item: { id: "x", title: "x", dayNumber: 1, startTime: t.startTime, itemType: t.itemType ?? "activity" }, dateIso: "2027-04-01" });
    const after = daySlots([stop], 1);
    assert.ok(![...after.openDayparts, ...after.openMeals].includes(slot as any), `${slot} closes`);
    assert.match(t.startTime, /^\d{2}:00$/, "the picker offers whole hours");
  }

  const picker = read("client/src/components/r3/AddItemPicker.tsx");
  assert.match(picker, /setHour\(target\?\.dayNumber && target\.startTime \? target\.startTime : ""\);/);
  assert.match(picker, /itemType: target\?\.itemType \?\? itemTypeFor\(result\.category\),/);
  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(surface, /setAddTarget\(slot && dayNumber != null \? slotAddTarget\(dayNumber, label, slot\) : \{ dayNumber, label \}\);/);
  assert.equal((surface.match(/daySlots=\{canEditBoard && aiPlanner\.shown \? aiPlanner\.preview\?\.slots \?\? null : null\}/g) ?? []).length, 2, "desktop and phone");
  for (const f of ["client/src/components/r3/DaysBoard.tsx", "client/src/components/r3/PhoneDays.tsx"]) assert.match(read(f), /data-testid=\{`r3-day-slot-\$\{chip\.slot\}`\}/, f);
});

test("anchor framing: the plan says what it is built around, and an area is picked from the plan's city", () => {
  const event = preview([{ id: "ev", title: "Gion Matsuri", dayNumber: 1, startTime: "19:00", contentType: "city_event", lockedAt: new Date() }]);
  assert.deepEqual(anchorChips(event), [{ kind: "event", chip: "Event", label: "Gion Matsuri" }]);
  const area = preview([], { area: { label: "Gion", point: { lat: 35.0037, lng: 135.7788 } }, extra: { areaAnchor: { id: "n-gion", label: "Gion" } } });
  assert.equal(area.state, "anchored");
  assert.deepEqual(anchorChips(area), [{ kind: "area", chip: "Area", label: "Gion" }]);
  assert.equal(aiPlannerButtonLabel(area), "Build around Gion \u00B7 $7.00");

  const areas = [{ id: "n-gion", name: "Gion" }, { id: "n-arashi", name: "Arashiyama" }];
  const html = card(area, { areas, onArea() {} });
  assert.match(html, /data-testid="r3-ai-planner-anchor"/);
  assert.match(html, /Plan around/);
  assert.match(html, /data-testid="r3-ai-planner-anchor-area"/);
  assert.match(html, /<option value="n-gion" selected="">Gion<\/option>/);
  assert.match(html, /<option value="">No area<\/option>/, "the picked area can be cleared");
  assert.match(card(preview([]), { areas, onArea() {} }), /<option value="" selected="">An area<\/option>/);
  assert.doesNotMatch(card(preview([]), { areas: [], onArea() {} }), /r3-ai-planner-area"/, "no neighborhoods on record: no picker");

  const src = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(src, /postJson\(`\$\{base\}\/area-anchor`, "PUT", \{ neighborhoodId \}\)/);
  assert.match(src, /\/api\/city-neighborhoods\?city=\$\{encodeURIComponent\(cityName\)\}/);
});

test("every Optimize price read uses the one flat band", () => {
  for (const f of ["server/routes/pricing.routes.ts", "server/services/concierge-router.service.ts", "server/routes/optimization.routes.ts", "server/routes.ts", "server/services/version-board.service.ts"]) {
    assert.doesNotMatch(read(f), /(?<![A-Za-z])getFee\(/, f);
    assert.match(read(f), /getOptimizeRunFee\(/, f);
  }
  const svc = read("server/services/ai-planner-preview.service.ts");
  assert.match(svc, /slots: ctx\.state\.days,/);
  assert.match(svc, /freeRerunUntil: until && until\.getTime\(\) > Date\.now\(\) \? until\.toISOString\(\) : null,/);
  assert.match(svc, /!ctx\.preview\.price\.coveredByTripPass \? await lastPaidRunAt\(tripId\)/, "a Trip Pass plan is never told about a free re-run");
});
