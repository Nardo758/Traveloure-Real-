/**
 * Adaptive AI planner, part 2 (Leon, Dec 11 2026): the one adaptive button, its pre-pay preview card, the retired
 * free draft on the planning surface, and the board reading the shared logistics contract.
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
import { aiPlannerPrice } from "@shared/plan-state";
import { buildAiPlannerPreview } from "@shared/ai-planner-preview";
import { AI_PLANNER_COPY, aiPlannerButtonLabel, aiPlannerCardModel, aiPlannerPayLabel, aiPlannerShown, asksToOpenAiPlanner, type AiPlannerPreview } from "../ai-planner";
import { r3BoardLogistics, r3LegStatus } from "../r3-logistics";
import { r3HourLines } from "../r3-occasion-columns";
import { AiPlannerCardView } from "../../components/r3/AiPlannerCard";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const TRIP = { startDate: "2027-04-01", endDate: "2027-04-02", datesConfirmedAt: new Date(), adults: 2, kids: 1, petCount: null };
const PRICE = aiPlannerPrice({ flatCents: 700, coveredByTripPass: false });
const DAY = (d: number) => [
  { id: `m${d}`, title: "Temple", dayNumber: d, startTime: "09:00" },
  { id: `l${d}`, title: "Lunch", dayNumber: d, startTime: "12:30", itemType: "meal" },
  { id: `a${d}`, title: "Garden", dayNumber: d, startTime: "14:00" },
  { id: `d${d}`, title: "Dinner", dayNumber: d, startTime: "18:30", itemType: "meal" },
  { id: `e${d}`, title: "Show", dayNumber: d, startTime: "20:30" },
];
function preview(items: any[], o: { covered?: boolean; trip?: any; price?: any; bought?: boolean } = {}): AiPlannerPreview {
  return buildAiPlannerPreview({
    trip: o.trip ?? TRIP,
    items,
    legs: [],
    facts: {},
    sourceDetails: {},
    boughtReadyMade: o.bought === true,
    price: o.price === undefined ? (o.covered ? aiPlannerPrice({ flatCents: 700, coveredByTripPass: true }) : PRICE) : o.price,
  }).preview;
}
const EMPTY = preview([]);
const ANCHORED = preview([{ id: "ev", title: "Gion Matsuri", dayNumber: 1, startTime: "19:00", contentType: "city_event", lockedAt: new Date() }]);
const PARTIAL = preview([
  { id: "s1", title: "Kinkaku-ji", dayNumber: 1, startTime: "10:00" },
  { id: "s2", title: "Tea ceremony", dayNumber: 1, startTime: "14:00", bookingId: "b1" },
  { id: "s3", title: "Garden", dayNumber: 2, startTime: "10:00", lockedAt: new Date() },
]);
const FULL = preview([...DAY(1), ...DAY(2)]);

test("the one adaptive button: four states, one flat price, zero under a Trip Pass", () => {
  assert.equal(aiPlannerButtonLabel(EMPTY), "Build my plan \u00B7 $7.00");
  assert.equal(aiPlannerButtonLabel(ANCHORED), "Build around Gion Matsuri \u00B7 $7.00");
  assert.equal(aiPlannerButtonLabel(PARTIAL), "Fill the gaps \u00B7 $7.00");
  assert.equal(aiPlannerButtonLabel(FULL), "Optimize \u00B7 $7.00");
  assert.deepEqual([EMPTY, ANCHORED, PARTIAL, FULL].map((p) => p.state), ["empty", "anchored", "partial", "full"]);

  // Part 3B: a Trip Pass run is never written as a zero amount.
  for (const items of [[], DAY(1), [...DAY(1), ...DAY(2)]]) assert.match(aiPlannerButtonLabel(preview(items, { covered: true }))!, / \u00B7 Included with Trip Pass$/);
  assert.equal(aiPlannerPayLabel(preview([], { covered: true })), "Build now");

  // No price from the server: the button still names the action and prints no number.
  assert.equal(aiPlannerButtonLabel(preview([], { price: null })), "Build my plan");
  assert.equal(aiPlannerPayLabel(preview([], { price: null })), null);

  assert.deepEqual([EMPTY, ANCHORED, PARTIAL, FULL].map(aiPlannerPayLabel), ["Pay $7.00 and build", "Pay $7.00 and build", "Pay $7.00 and fill", "Pay $7.00 and optimize"]);
  // No price is written in the client.
  for (const f of ["client/src/lib/ai-planner.ts", "client/src/components/r3/AiPlannerCard.tsx"]) assert.doesNotMatch(read(f), /\$\d|\bcents:\s*\d|priceCents\s*=\s*\d/, f);
});

test("hidden on a bought ready-made plan, for a guest and in waitlist mode", () => {
  const bought = preview(DAY(1), { bought: true });
  assert.equal(bought.state, "ready_made");
  assert.equal(aiPlannerButtonLabel(bought), null);
  assert.equal(aiPlannerCardModel(bought, "Kyoto"), null);
  const base = { isOwner: true, waitlist: false, readyMade: false, preview: PARTIAL };
  assert.equal(aiPlannerShown(base), true);
  assert.equal(aiPlannerShown({ ...base, readyMade: true }), false);
  assert.equal(aiPlannerShown({ ...base, preview: bought }), false);
  assert.equal(aiPlannerShown({ ...base, preview: null }), false, "the 409, a failed read and a read in flight all draw nothing");
  assert.equal(aiPlannerShown({ ...base, isOwner: false }), false);
  assert.equal(aiPlannerShown({ ...base, waitlist: true }), false);
  const view = (p: AiPlannerPreview) => renderToString(createElement(Router, { ssrPath: "/plans/t1" } as any, createElement(AiPlannerCardView, { preview: p, open: true, onOpen() {}, onClose() {} })));
  assert.equal(view(bought), "");

  // The surface does not even ask for a bought ready-made plan, and falls back to the Optimize card it already had.
  const hook = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(hook, /const enabled = input\.isOwner && !waitlist && !input\.readyMade && !!input\.tripId;/);
  assert.match(hook, /if \(!res\.ok\) return null;/);
});

test("the preview card's words for each state", () => {
  const rows = (p: AiPlannerPreview) => Object.fromEntries(aiPlannerCardModel(p, "Kyoto, Japan")!.rows.map((r) => [r.key, r.lines]));

  assert.equal(aiPlannerCardModel(EMPTY, "Kyoto, Japan")!.summary, "Builds a first plan for your 2 days in Kyoto: stops, meals and an order that works.");
  assert.deepEqual(rows(EMPTY), {
    kept: ["Nothing to keep yet."],
    added: ["About 6 stops and 4 meals."],
    checked: ["Travel times between stops.", "Opening and closing times, where we have them."],
    sources: ["Our catalog first, then sites we index, then Google. Each stop says which."],
  });

  assert.equal(aiPlannerCardModel(ANCHORED, "Kyoto")!.summary, "Builds your days around Gion Matsuri. Gion Matsuri stays where it is.");
  assert.deepEqual(rows(ANCHORED).kept, ["0 booked and 1 pinned stops stay where they are."]);
  // An anchor nobody pinned or booked still stays: the row says so instead of counting zero and zero.
  assert.deepEqual(rows(preview([{ id: "ev", title: "Gion Matsuri", dayNumber: 1, startTime: "19:00", contentType: "city_event" }])).kept, ["Gion Matsuri stays where it is."]);

  assert.equal(aiPlannerCardModel(PARTIAL, "Kyoto")!.summary, "Fills 3 open slots and 4 meals around the stops you picked.");
  assert.deepEqual(rows(PARTIAL).kept, ["Your 3 stops stay on their days.", "1 booked and 1 pinned stops stay where they are."]);
  assert.deepEqual(rows(PARTIAL).added, ["About 3 stops and 4 meals."]);

  // Full: nothing is added, so there is no Added row and no sources row.
  assert.equal(aiPlannerCardModel(FULL, "Kyoto")!.summary, "Checks the order, travel times and closing times of your 10 stops.");
  assert.deepEqual(Object.keys(rows(FULL)), ["kept", "checked"]);
  const clash = { ...FULL, checked: { ...FULL.checked, hoursIssues: 2 } };
  assert.equal(rows(clash).checked[2], "2 stops clash with a closing time.");
  assert.equal(rows({ ...FULL, checked: { ...FULL.checked, hoursIssues: 1 } }).checked[2], "1 stop clashes with a closing time.");

  // No chosen dates: it says so, and a build cannot be paid for yet. Optimize does not need the day count.
  const undated = aiPlannerCardModel(preview([], { trip: { ...TRIP, datesConfirmedAt: null } }), "Kyoto")!;
  assert.deepEqual([undated.summary, undated.needsDates], ["Add dates so we know how many days to build.", true]);
  assert.equal(aiPlannerCardModel(preview([...DAY(1), ...DAY(2)], { trip: { ...TRIP, datesConfirmedAt: null } }), "Kyoto")!.needsDates, false);
});

const view = (p: AiPlannerPreview, props: Record<string, unknown> = {}) =>
  renderToString(createElement(Router, { ssrPath: "/plans/t1" } as any, createElement(AiPlannerCardView, { preview: p, city: "Kyoto, Japan", open: true, onOpen() {}, onClose() {}, ...props } as any)));

test("the preview card renders, and opening it charges nothing", () => {
  const closed = view(PARTIAL, { open: false });
  assert.match(closed, /data-testid="r3-ai-planner-button"[^>]*>Fill the gaps \u00B7 \$7\.00</);
  assert.match(closed, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /r3-ai-planner-preview/);
  assert.match(closed, /Get help from a local expert/);

  const open = view(PARTIAL);
  assert.match(open, /data-state="partial"/);
  for (const text of ["What this run will do", "Kept", "Added", "Checked", "Where stops come from", "Fills 3 open slots and 4 meals around the stops you picked.", AI_PLANNER_COPY.onePayment, "Not now", "Pay $7.00 and fill"]) {
    assert.ok(open.includes(text), text);
  }
  assert.ok(open.includes("One payment for this run. You see every change and can undo it."));
  // Part 3 brings the paid run: with no handler the Pay action is switched off.
  assert.match(open, /<button[^>]*disabled=""[^>]*data-testid="r3-ai-planner-pay"|data-testid="r3-ai-planner-pay"[^>]*disabled=""/);
  assert.doesNotMatch(view(FULL, { onPay() {} }).match(/<button[^>]*r3-ai-planner-pay[^>]*>/)![0], /disabled=""/, "Optimize hands off to the existing payment gate");
  assert.match(view(preview([], { trip: { ...TRIP, datesConfirmedAt: null } }), { onPay() {} }).match(/<button[^>]*r3-ai-planner-pay[^>]*>/)![0], /disabled=""/, "no dates: nothing to pay for yet");

  for (const p of [EMPTY, ANCHORED, FULL]) assert.match(view(p), /r3-ai-planner-preview/);
  const card = read("client/src/components/r3/AiPlannerCard.tsx");
  // Part 3B: the card now starts the paid run. It sends a run id and nothing else, and names no amount.
  assert.doesNotMatch(card, /amountCents:\s*\d|priceCents|chargeCents:/, "no amount is decided in the card");
  assert.match(card, /postJson\(`\$\{base\}\/run`, "POST", runId \? \{ runId \} : \{\}\)/);
});

test("the free AI draft and its cap are retired on the planning surface", () => {
  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.doesNotMatch(surface, /useSlipFreeDraft|runFreeDraft|free-drafts|draft\.datesPanel|draft\.failureAlert|slip-free-draft/);
  assert.match(surface, /<AiPlannerCard\b/);
  assert.match(surface, /useAiPlannerPreview\(\{/);
  // The old link opens the preview and starts nothing.
  assert.equal(asksToOpenAiPlanner("?draft=ai"), true);
  assert.equal(asksToOpenAiPlanner("?view=map"), false);
  const card = read("client/src/components/r3/AiPlannerCard.tsx");
  assert.match(card, /asksToOpenAiPlanner\(window\.location\.search\)\) return;\s*setOpen\(true\);/);
  // Optimize keeps its own card and payment gate until part 3: shown on the hand-off, or when there is no preview.
  assert.match(surface, /onOptimize=\{\(\) => setOptimizeHandoff\(true\)\}/);
  assert.match(surface, /legacyOptimizeShown\(\{ readyMade: hideOptimize, plannerLoading: aiPlanner\.loading, plannerShown: aiPlanner\.shown, optimizeHandoff \}\)/);
});

test("the board reads the shared contract: hotel pickup on the leg line, too tight and leg status", () => {
  const items = [
    { id: "a", name: "Temple", startTime: "09:00", durationMinutes: 120 },
    { id: "tour", name: "Tea tour", startTime: "11:10", sourceDetails: { kind: "listing", transport: { state: "included", pickupType: "hotel" } } },
    { id: "c", name: "Garden", startTime: "14:00" },
  ];
  const legs = [
    { id: "l1", mode: "taxi", durationMinutes: 25, fromActivityId: "a", toActivityId: "tour" },
    { id: "l2", mode: "walk", durationMinutes: 15, fromActivityId: "tour", toActivityId: "c" },
  ];
  const labels = r3HourLines({ items, legs } as any).filter((l) => l.kind === "transfer").map((l) => l.label);
  assert.deepEqual(labels.sort(), ["Pickup included", "Walk \u00B7 15 min"], "the taxi line into a hotel-pickup stop is replaced");
  // Transport not included keeps the stored leg's line.
  const paid = [{ ...items[1], sourceDetails: { kind: "listing", transport: { state: "not_included", pickupType: "hotel" } } }];
  assert.deepEqual(r3HourLines({ items: paid, legs: [legs[0]] } as any).filter((l) => l.kind === "transfer").map((l) => l.label), ["Taxi \u00B7 25 min"]);
  assert.match(read("client/src/lib/r3-occasion-columns.ts"), /pickupReplacesInboundLeg\(\(item as any\)\?\.sourceDetails\?\.transport\)/);

  const board = r3BoardLogistics({ columns: [{ day: 1, dateKey: "2027-04-01", stops: items }], legs, party: { adults: 2, kids: 1, petCount: null } });
  assert.deepEqual(board.legs.map(r3LegStatus), ["pickup_included", "timed"]);
  assert.equal(board.tight.length, 0, "the pickup counts no travel");
  // The same day without the pickup: 09:00 plus 120 minutes plus 25 minutes does not reach 11:10.
  const plain = r3BoardLogistics({ columns: [{ day: 1, stops: [items[0], { ...items[1], sourceDetails: undefined }, items[2]] }], legs, party: { adults: null, kids: null, petCount: null } });
  assert.deepEqual(plain.tight.map((t) => [t.fromId, t.toId, t.shortByMinutes]), [["a", "tour", 15]]);
  // Ideas (day 0) are not in a day; a pair with no stored leg is not checked.
  assert.equal(r3BoardLogistics({ columns: [{ day: 0, stops: items }], legs, party: { adults: null, kids: null, petCount: null } }).legs.length, 0);
  assert.deepEqual(r3BoardLogistics({ columns: [{ day: 1, stops: items }], legs: [], party: { adults: null, kids: null, petCount: null } }).legs.map(r3LegStatus), ["pickup_included", "not_checked"]);
});
