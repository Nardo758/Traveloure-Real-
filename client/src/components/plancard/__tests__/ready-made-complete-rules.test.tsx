/**
 * A ready-made comes complete (Leon, Dec 11 2026). Four rules, pinned without a network or a database.
 *
 *   O1 the Optimize refusal: one body, status 409, R59, and only for a bought ready-made
 *   O2 every Optimize rail asks the one refusal before it does its work (preview GET and POST, pay, create, generate)
 *   O3 the client draws no Optimize on a bought ready-made: days board card and header button, slip rail card,
 *      Trip Card prompt
 *   F1 only a fact the expert confirmed is carried into the buyer's plan
 *   F2 the copy keeps the expert's dates and expiry, and points at the buyer's plan and stop
 *   F3 the buyer's stop reads "Confirmed by your expert, <date>" (R44), and only for a copied expert fact
 *   F4 the purchase copies the facts, and a failed copy never fails the purchase
 *   T1 "Not stated" does not count as transport answered
 *   T2 the publish gate (submit, approval and the readiness list) uses that one rule
 *
 * Run: npx tsx --test client/src/components/plancard/__tests__/ready-made-complete-rules.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  READY_MADE_OPTIMIZE_REFUSAL,
  READY_MADE_TRANSPORT_UNANSWERED,
  readyMadeOptimizeRefusalBody,
  readyMadeTransportAnswered,
  readyMadeTransportLine,
} from "@shared/ready-made-extras";
import type { FactView } from "@shared/content-facts";
import { buildCopiedConfirmedFact, carriesToBuyer, copiesForClone } from "../../../../../server/services/content-facts/confirmed-fact-copy.pure";
import { expertConfirmedLine, sheetFactLines } from "@/lib/place-facts";
import { ItemSheet } from "../../plan/ItemSheet";

(globalThis as any).React = React;

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

// ── Optimize ─────────────────────────────────────────────────────────────────────────────────────────────────────────

test("O1 one refusal body, and only for a bought ready-made", () => {
  assert.equal(READY_MADE_OPTIMIZE_REFUSAL, "Optimize isn't available on a ready-made plan. It comes complete.");
  assert.equal(readyMadeOptimizeRefusalBody(false), null);
  assert.deepEqual(readyMadeOptimizeRefusalBody(true), {
    code: "ready_made_complete",
    error: READY_MADE_OPTIMIZE_REFUSAL,
    message: READY_MADE_OPTIMIZE_REFUSAL,
  });
});

/** The text of one route handler: from its registration to the next registration. */
function handler(source: string, start: string): string {
  const i = source.indexOf(start);
  assert.ok(i >= 0, `handler not found: ${start}`);
  const rest = source.slice(i + start.length);
  const next = rest.search(/\n(?:router|  app)\.(?:get|post|put|patch|delete)\(/);
  return next < 0 ? rest : rest.slice(0, next);
}

test("O2 every Optimize rail refuses a bought ready-made before its work", () => {
  const opt = read("server/routes/optimization.routes.ts");
  const monolith = read("server/routes.ts");
  const rails: Array<[string, string, string]> = [
    ["preview POST", handler(opt, 'router.post("/api/optimization-preview"'), "items array is required"],
    ["preview GET", handler(opt, 'router.get("/api/optimization-preview"'), "buildTripPreviewResponse"],
    ["pay", handler(opt, 'router.post("/api/optimization-payments"'), "reuseOrCreateOptimizationIntent"],
    ["create", handler(monolith, 'app.post("/api/itinerary-comparisons"'), "Lane 5b: resolve the baseline BEFORE anything is created"],
    ["generate", handler(monolith, 'app.post("/api/itinerary-comparisons/:id/generate"'), "fixedCommitments = "],
  ];
  for (const [name, body, work] of rails) {
    const refusal = body.indexOf("readyMadeOptimizeRefusal(");
    assert.ok(refusal >= 0, `${name}: asks the one refusal`);
    assert.match(body.slice(refusal, refusal + 400), /res\.status\(409\)\.json\(complete\)/, `${name}: answers 409 with the body`);
    const workAt = body.indexOf(work);
    assert.ok(workAt >= 0, `${name}: marker found (${work})`);
    assert.ok(refusal < workAt, `${name}: the refusal comes before the work`);
  }
  const service = read("server/services/ready-made-optimize-refusal.ts");
  assert.match(service, /eq\(readyMadePurchases\.cloneTripId, tripId\)/, "a bought ready-made is a purchase's copy");
});

test("O3 the client draws no Optimize on a bought ready-made", () => {
  const board = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(board, /const hideOptimize = readyMade;/, "the days board hides the card with or without dates");
  assert.match(board, /\{readyMade \? null : \(\s*<button[\s\S]{0,400}?data-testid="r3-header-optimize"/, "the header Optimize button is not drawn");
  const rail = read("client/src/components/plancard/SlipRail.tsx");
  assert.match(rail, /const optimizerBlock = readyMade \? null : \(/, "the slip rail card, its control and the Trip Pass offer under it are not drawn");
  assert.match(rail, /const previewEnabled = isOwner && !readyMade &&/, "the rail does not read the Optimize preview");
  assert.match(read("client/src/components/plancard/SlipView.tsx"), /readyMade=\{!!data\.readyMadeSource\}/);
  assert.match(read("client/src/components/plancard/TripCardDays.tsx"), /enabled: !props\.optimized && props\.isOwner && !boughtReadyMade/);
});

// ── Expert-confirmed facts ───────────────────────────────────────────────────────────────────────────────────────────

const NOW = new Date("2026-12-11T00:00:00Z");
const CONFIRMED = new Date("2026-11-20T03:00:00Z");
const EXPIRES = new Date("2027-02-18T03:00:00Z");
const row = (over: Record<string, unknown> = {}): any => ({
  id: "fact-1",
  placeRefKind: "google_place_id",
  placeRef: "place-abc",
  placeLat: "34.9949",
  placeLng: "135.7850",
  market: "kyoto",
  need: "poi.practical",
  factType: "tip",
  value: { text: "The side gate opens at 08:30, half an hour before the main one.", confirmedFromFactId: "crawl-9" },
  origin: "expert_nugget",
  sourceId: null,
  sourceUrl: null,
  license: null,
  verifiedBy: "expert-7",
  verifiedAt: CONFIRMED,
  fetchedAt: CONFIRMED,
  expiresAt: EXPIRES,
  costCents: "0",
  planId: "build-trip",
  itineraryItemId: "src-item-1",
  supersededBy: null,
  sourceClass: "local",
  reuseClass: "reusable",
  officialSourceFactId: null,
  ...over,
});

test("F1 only a fact the expert confirmed is carried", () => {
  assert.equal(carriesToBuyer(row(), NOW), true);
  assert.equal(carriesToBuyer(row({ origin: "places_api" }), NOW), false, "a Google fact is never carried");
  assert.equal(carriesToBuyer(row({ origin: "crawled" }), NOW), false, "a crawled fact is never carried");
  assert.equal(carriesToBuyer(row({ verifiedAt: null }), NOW), false, "not confirmed");
  assert.equal(carriesToBuyer(row({ verifiedBy: null }), NOW), false, "no person behind it");
  assert.equal(carriesToBuyer(row({ supersededBy: "fact-2" }), NOW), false, "replaced");
  assert.equal(carriesToBuyer(row({ expiresAt: new Date("2026-12-01T00:00:00Z") }), NOW), false, "expired");
  assert.equal(carriesToBuyer(row({ sourceClass: null }), NOW), false, "untagged");
});

test("F2 the copy keeps the dates and expiry and points at the buyer's plan and stop", () => {
  const copy = buildCopiedConfirmedFact(row(), "buyer-trip", "buyer-item-1");
  assert.notEqual(copy.id, "fact-1");
  assert.equal(copy.planId, "buyer-trip");
  assert.equal(copy.itineraryItemId, "buyer-item-1");
  assert.equal(copy.verifiedAt, CONFIRMED);
  assert.equal(copy.fetchedAt, CONFIRMED);
  assert.equal(copy.expiresAt, EXPIRES);
  assert.equal(copy.verifiedBy, "expert-7");
  assert.equal(copy.origin, "expert_nugget");
  assert.equal(copy.costCents, "0");
  assert.deepEqual(copy.value, {
    text: "The side gate opens at 08:30, half an hour before the main one.",
    confirmedFromFactId: "crawl-9",
    copiedFromFactId: "fact-1",
  });
  const map = new Map([["src-item-1", "buyer-item-1"]]);
  const copies = copiesForClone([row(), row({ id: "fact-2", itineraryItemId: "src-item-not-copied" }), row({ id: "fact-3", origin: "places_api" })], "buyer-trip", map, NOW);
  assert.equal(copies.length, 1, "a fact on a stop that was not copied, and a Google fact, are left behind");
  assert.equal(copies[0].itineraryItemId, "buyer-item-1");
});

const view = (over: Partial<FactView> = {}): FactView => ({
  id: "copy-1",
  factType: "tip",
  need: "poi.practical" as any,
  value: { text: "The side gate opens at 08:30, half an hour before the main one.", copiedFromFactId: "fact-1" },
  origin: "expert_nugget",
  sourceUrl: null,
  provenance: "A local expert · verified · checked 20 Nov 2026",
  checkedAt: CONFIRMED.toISOString(),
  verifiedAt: CONFIRMED.toISOString(),
  stale: false,
  publishable: true,
  ...over,
});

test("F3 the buyer's stop reads R44, and only for a copied expert fact", () => {
  assert.equal(expertConfirmedLine(view(), "Asia/Tokyo"), "Confirmed by your expert, 20 Nov");
  assert.equal(expertConfirmedLine(view({ value: { text: "x" } }), "Asia/Tokyo"), null, "an expert fact on the expert's own build is not a copy");
  assert.equal(expertConfirmedLine(view({ origin: "places_api" }), "Asia/Tokyo"), null);
  assert.equal(expertConfirmedLine(view({ verifiedAt: null }), "Asia/Tokyo"), null, "no date, no line");
  const lines = sheetFactLines([view()], "Asia/Tokyo");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].source, "Confirmed by your expert, 20 Nov");
  const html = renderToString(
    <ItemSheet open onOpenChange={() => {}} item={{ id: "stop-1", name: "Kiyomizu-dera", time: "09:00", location: "Higashiyama" }} facts={[view()]} timeZone="Asia/Tokyo" />,
  ).replace(/<!-- -->/g, "");
  // The sheet renders into a portal, so server HTML may be empty; the line rule above is the proof either way.
  if (html.includes("item-sheet-facts-stop-1")) assert.ok(html.includes("Confirmed by your expert, 20 Nov"));
});

test("F4 the purchase copies the facts and a failed copy never fails it", () => {
  const purchase = read("server/services/ready-made-purchase.service.ts");
  const copyAt = purchase.indexOf("copyConfirmedFactsForClone({ fromTripId: listing.sourceTripId, toTripId: cloneTrip.id, itemIdMap })");
  const claimAt = purchase.indexOf('.set({ status: "cloned", cloneTripId: cloneTrip.id }');
  assert.ok(copyAt >= 0 && claimAt >= 0 && copyAt < claimAt, "the copy runs with the rest of the clone, before the claim");
  assert.match(purchase.slice(copyAt - 200, copyAt + 400), /try \{[\s\S]*\} catch \(err\) \{[\s\S]*confirmed facts were not copied/);
  assert.match(purchase, /if \(copiedFacts > 0\) \{[\s\S]{0,200}removeCopiedFactsForPlan\(cloneTrip\.id\)/, "a lost claim removes its copies");
  const writer = read("server/services/content-facts/place-facts.service.ts");
  assert.match(writer, /const copies = copiesForClone\(rows, input\.toTripId, input\.itemIdMap, now\)/);
});

// ── Transport answered ───────────────────────────────────────────────────────────────────────────────────────────────

test("T1 Not stated does not count as transport answered", () => {
  assert.equal(readyMadeTransportAnswered({ transportState: "included" }), true);
  assert.equal(readyMadeTransportAnswered({ transportState: "not_included" }), true);
  for (const state of ["not_stated", null, undefined, "", "  ", "maybe"]) {
    assert.equal(readyMadeTransportAnswered({ transportState: state }), false, `state ${String(state)}`);
  }
  assert.equal(readyMadeTransportAnswered(null), false);
  assert.equal(readyMadeTransportLine({ transportState: "included" }), null);
  assert.deepEqual(readyMadeTransportLine({ transportState: "not_stated" }), { requirement: "transport", message: READY_MADE_TRANSPORT_UNANSWERED });
  assert.equal(READY_MADE_TRANSPORT_UNANSWERED, "Say whether transport between stops is included.");
});

test("T2 the publish gate uses the one rule and restates none", () => {
  const routes = read("server/routes/ready-made.routes.ts");
  assert.match(routes, /const transportLine = readyMadeTransportLine\(listing\);/);
  assert.ok(!/transportState\s*[!=]==?\s*"(?:included|not_included|not_stated)"/.test(routes), "no second copy of the rule in the route file");
});
