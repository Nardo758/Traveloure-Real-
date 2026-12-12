/**
 * Adaptive AI planner, part 3A (Leon, Dec 11 2026): the paid run, its undo, server-stamped stop sources, the area
 * anchor and the OSM pin rule for a stop the planner added from Google.
 * Pure and source pins only: no network, no database, no AI, no Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveStopFacts, type StopFacts, type StopFactsInput } from "@shared/getting-there";
import { STOP_SOURCE_KIND_VALUES, STOP_SOURCE_LABEL_GOOGLE, stopSourceLabel, HOURS_NOT_CHECKED_LABEL } from "@shared/stop-logistics";
import { classifyPlanState, levelForState, type AiPlannerLevel } from "@shared/plan-state";
import { resolveAiPlannerPrice } from "@shared/ai-planner-preview";
import {
  AI_PLANNER_FREE_RERUN_MS,
  AI_PLANNER_RUN_APPLIED,
  AI_PLANNER_RUN_STATUSES,
  AI_PLANNER_UNDO_EXPIRED_MESSAGE,
  AI_PLANNER_UNDO_SECONDS,
  additionRow,
  neighborhoodInPlanCity,
  orderCandidates,
  planOptimizeMoves,
  planRun,
  planRunFromSources,
  plannerDiff,
  resolvePlannerRunBasis,
  undoWindowOpen,
  type CandidateSources,
  type PlannerCandidate,
} from "@shared/ai-planner-run";
import {
  everyLocatedPointNonGoogle,
  everyLocatedPointOsmPinnable,
  isAiAddedGoogleStop,
  itineraryItemCoordSourceSchema,
  osmPinAllowed,
  osmPinLabel,
} from "@shared/item-coord-source";
import { insertItineraryItemSchema, insertTripSchema, tripClientBodySchema } from "@shared/schema";
import { PLAN_PROPOSAL_STATUSES } from "@shared/plan-proposals";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const KYOTO = { lat: 35.0116, lng: 135.7681 };
const NEAR = { lat: 35.0126, lng: 135.7691 };
const MID = { lat: 35.02, lng: 135.775 };
const FAR = { lat: 35.0394, lng: 135.7292 };

function stop(id: string, item: Partial<StopFactsInput["item"]> = {}): StopFacts {
  return resolveStopFacts({ item: { id, title: id, dayNumber: 1, latitude: KYOTO.lat, longitude: KYOTO.lng, ...item }, dateIso: "2027-04-01" });
}
const cand = (key: string, sourceKind: PlannerCandidate["sourceKind"], extra: Partial<PlannerCandidate> = {}): PlannerCandidate => ({ key, title: key, kind: "stop", point: KYOTO, sourceKind, ...extra });
const emptyDays = (n: number) => classifyPlanState({ boughtReadyMade: false, dayCount: n, stops: [], anchors: [] }).days;

function slice(src: string, from: string, to: string): string {
  const i = src.indexOf(from);
  assert.ok(i >= 0, `not found: ${from}`);
  const j = src.indexOf(to, i + from.length);
  return src.slice(i, j < 0 ? undefined : j);
}

test("one flat price at all four levels, nothing under a Trip Pass", async () => {
  const levels = (["empty", "anchored", "partial", "full"] as const).map((s) => levelForState(s));
  assert.deepEqual(levels, ["build_from_scratch", "build_around_anchor", "fill_gaps", "optimize"]);
  let reads = 0;
  const flat = async () => { reads += 1; return 299; };
  const prices = await Promise.all(levels.map(() => resolveAiPlannerPrice("t1", { flatCents: flat, coveredByTripPass: async () => false })));
  assert.equal(new Set(prices.map((p) => p.chargeCents)).size, 1, "the level never changes the price");
  assert.equal(prices[0].chargeCents, 299);
  assert.equal(reads, 4);
  const covered = await resolveAiPlannerPrice("t1", { flatCents: flat, coveredByTripPass: async () => true });
  assert.equal(covered.chargeCents, 0);
  assert.equal(covered.priceCents, 299);
  assert.equal(covered.coveredByTripPass, true);

  // The run prices itself from the one band reader and takes no level into it.
  const svc = read("server/services/ai-planner-run.service.ts");
  assert.match(svc, /const amountCents = await resolveAiTaskChargeCents\(\);/);
  assert.equal(svc.match(/resolveAiTaskChargeCents\(/g)?.length, 1);
  assert.doesNotMatch(svc, /req\.body|amountCents: \d|priceCents/);
  assert.match(svc, /coversAction\(tripId, "ai_task"\)/);

  // Optimize reads the same flat band, through the same reader.
  const fee = slice(read("server/services/optimization-fee.service.ts"), "export async function getOptimizeRunFee", "\n}\n");
  assert.match(fee, /resolveAiTaskChargeCents\(\)/);
  for (const f of ["server/routes/optimization.routes.ts", "server/routes.ts", "server/services/version-board.service.ts"]) {
    assert.doesNotMatch(read(f), /(?<![A-Za-z])getFee\(/, `${f} prices Optimize from the flat band`);
    assert.match(read(f), /getOptimizeRunFee\(/);
  }
});

test("why a run may go ahead: Trip Pass, then the 24 hour free re-run, then a payment", () => {
  const now = new Date("2027-04-01T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: true, lastPaidRunAt: null, now, paymentSucceeded: false }), { run: true, basis: "trip_pass" });
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: true, lastPaidRunAt: ago(1000), now, paymentSucceeded: true }), { run: true, basis: "trip_pass" }, "a pass is the reason even when others also hold");
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: false, lastPaidRunAt: ago(AI_PLANNER_FREE_RERUN_MS - 1000), now, paymentSucceeded: false }), { run: true, basis: "free_rerun" });
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: false, lastPaidRunAt: ago(AI_PLANNER_FREE_RERUN_MS + 1000), now, paymentSucceeded: false }), { run: false, reason: "payment_required" });
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: false, lastPaidRunAt: null, now, paymentSucceeded: false }), { run: false, reason: "payment_required" });
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: false, lastPaidRunAt: null, now, paymentSucceeded: true }), { run: true, basis: "paid" });
  assert.deepEqual(resolvePlannerRunBasis({ coveredByTripPass: false, lastPaidRunAt: new Date(now.getTime() + 5000), now, paymentSucceeded: false }), { run: false, reason: "payment_required" }, "a run dated in the future grants nothing");
  assert.equal(AI_PLANNER_FREE_RERUN_MS, 24 * 60 * 60 * 1000);

  // The window is anchored to a PAID run, and an undone run still counts: undo returns no money.
  const last = slice(read("server/services/ai-planner-preview.service.ts"), "export async function lastPaidRunAt", "\n}\n");
  assert.match(last, /AI_PLANNER_RUN_APPLIED, AI_PLANNER_RUN_UNDONE/);
  assert.match(last, /eq\(planProposals\.chargeBasis, "paid"\)/);
});

test("the run and undo endpoints: signed in, owner only, 409 on a bought ready-made plan, nothing read from the body but a run id", () => {
  const routes = read("server/routes/optimization.routes.ts");
  const run = slice(routes, 'router.post("/api/trips/:tripId/ai-planner/run"', "\n});");
  const undo = slice(routes, 'router.post("/api/trips/:tripId/ai-planner/undo"', "\n});");
  const area = slice(routes, 'router.put("/api/trips/:tripId/ai-planner/area-anchor"', "\n});");
  for (const [name, r] of [["run", run], ["undo", undo], ["area", area]] as const) {
    assert.match(r, /isAuthenticated/, `${name} needs a session`);
    assert.match(r, /aiPlannerOwnerGate\(tripId, userId/, `${name} is the owner's`);
    assert.match(r, /res\.status\(409\)\.json\(\{ error: "ready_made_plan" \}\)/, `${name} refuses a bought ready-made plan`);
    assert.match(r, /safeParse\(req\.body \?\? \{\}\)/);
    assert.doesNotMatch(r, /req\.body\.(amount|price|userId|rate)/);
  }
  assert.match(run, /requireVerifiedEmail\("checkout"\)/);
  assert.match(run, /waitlistPurchaseDecisionFor\(userId\)/);
  assert.match(run, /res\.status\(402\)/);
  assert.match(routes, /const aiPlannerRunBody = z\.object\(\{ runId: z\.string\(\)\.min\(1\)\.max\(64\)\.optional\(\) \}\)\.strict\(\);/);
  assert.match(routes, /const aiPlannerUndoBody = z\.object\(\{ runId: z\.string\(\)\.min\(1\)\.max\(64\) \}\)\.strict\(\);/);
  const gate = slice(routes, "async function aiPlannerOwnerGate", "\n}\n");
  assert.match(gate, /requireWriteAccess: true/);
  assert.match(gate, /owner\.userId !== userId/);

  // The ready-made refusal is decided before anything is read or written.
  const svc = read("server/services/ai-planner-run.service.ts");
  assert.match(slice(svc, "export async function undoAiPlannerRun", "\n}\n"), /readyMadeProvenanceForTrip\(tripId\)\) return \{ ok: false, reason: "ready_made" \}/);
  assert.match(slice(svc, "export async function setTripAreaAnchor", "\n}\n"), /readyMadeProvenanceForTrip\(params\.tripId\)\) return \{ ok: false, reason: "ready_made" \}/);
  assert.match(read("server/services/ai-planner-preview.service.ts"), /readyMadeProvenanceForTrip\(tripId\)\) return \{ ok: false, reason: "ready_made" \}/);

  // A paid run is claimed before Stripe and applied by one conditional statement.
  const runFn = slice(svc, "export async function runAiPlanner", "\n// ---- Undo ----");
  assert.ok(runFn.indexOf("chargeClaimedAt: new Date()") < runFn.indexOf("createProposalChargeIntent({"), "the claim row is written before the Stripe call");
  assert.match(runFn, /eq\(planProposals\.status, AI_PLANNER_RUN_PENDING\)\)\)\.returning\(\)/);
  assert.match(runFn, /pg_advisory_xact_lock/);
  assert.match(runFn, /if \(named\.status !== AI_PLANNER_RUN_PENDING\) return outcomeFromRow\(named, true\);/, "a retry answers the run that applied");

  // A run's record does not show up as an Ask AI proposal, and its statuses are its own.
  assert.match(read("server/services/plan-proposals.service.ts"), /notInArray\(planProposals\.status, \[\.\.\.AI_PLANNER_RUN_STATUSES\]\)/);
  for (const s of AI_PLANNER_RUN_STATUSES) assert.ok(!(PLAN_PROPOSAL_STATUSES as readonly string[]).includes(s));
});

test("stops come from our catalog first, then sites we index, then Google", async () => {
  assert.deepEqual([...STOP_SOURCE_KIND_VALUES], ["catalog", "indexed", "google"]);
  const mixed = [cand("g-near", "google", { point: NEAR }), cand("i-far", "indexed", { point: FAR }), cand("c-far", "catalog", { point: FAR }), cand("c-near", "catalog", { point: NEAR }), cand("i-near", "indexed", { point: NEAR })];
  assert.deepEqual(orderCandidates(mixed, KYOTO).map((c) => c.key), ["c-near", "c-far", "i-near", "i-far", "g-near"], "the source decides before distance does");

  // Google is asked only for what our own sources left open, and told how much that is.
  const asked: Array<{ stops: number; meals: number }> = [];
  const sources = (catalog: PlannerCandidate[], indexed: PlannerCandidate[], google: PlannerCandidate[]): CandidateSources => ({
    catalog: async () => catalog,
    indexed: async () => indexed,
    google: async (_d, need) => { asked.push(need); return google; },
  });
  const days = emptyDays(1);
  const open = days[0].openDayparts.length;
  const meals = days[0].openMeals.length;
  assert.ok(open > 0 && meals > 0);
  const input = { level: "build_from_scratch" as AiPlannerLevel, destination: "Kyoto, Japan", stops: [], days, centre: KYOTO };

  const enough = [...Array.from({ length: open }, (_, i) => cand(`c${i}`, "catalog")), ...Array.from({ length: meals }, (_, i) => cand(`m${i}`, "indexed", { kind: "meal", site: "Kyoto City Guide" }))];
  const full = await planRunFromSources(input, sources(enough, [], [cand("never", "google")]));
  assert.equal(asked.length, 0, "no Google call when our own sources fill the plan");
  assert.equal(full.unfilled, 0);
  assert.ok(full.additions.every((a) => a.sourceKind !== "google"));

  const short = await planRunFromSources(input, sources([cand("c0", "catalog")], [], [cand("g1", "google", { point: NEAR }), cand("g2", "google", { kind: "meal", point: MID })]));
  assert.deepEqual(asked, [{ stops: open - 1, meals }]);
  assert.deepEqual(short.additions.map((a) => a.sourceKind).sort(), ["catalog", "google", "google"]);

  // A source that fails is treated as empty and named; the run goes on.
  const failed: string[] = [];
  const broken = await planRunFromSources(input, { catalog: async () => { throw new Error("down"); }, indexed: async () => [cand("i0", "indexed", { site: "Kyoto City Guide" })], google: async () => [] }, (s) => failed.push(s));
  assert.deepEqual(failed, ["catalog"]);
  assert.deepEqual(broken.additions.map((a) => a.key), ["i0"]);

  // An optimize run adds nothing and asks no source.
  let calls = 0;
  const counting: CandidateSources = { catalog: async () => { calls += 1; return []; }, indexed: async () => { calls += 1; return []; }, google: async () => { calls += 1; return []; } };
  const opt = await planRunFromSources({ ...input, level: "optimize" }, counting);
  assert.equal(calls, 0);
  assert.equal(opt.additions.length, 0);
});

test("a Google stop needs coordinates to pin; one without is skipped and named", () => {
  const days = emptyDays(1);
  const plan = planRun({
    level: "fill_gaps",
    stops: [stop("Nishiki Market")],
    days,
    centre: KYOTO,
    candidates: [
      cand("No pin cafe", "google", { point: null }),
      cand("Pinned garden", "google", { point: NEAR }),
      cand("Guide place with no pin", "indexed", { point: null, site: "Kyoto City Guide" }),
      cand("nishiki market", "catalog"),
      cand("Pinned garden", "google", { point: MID }),
    ],
  });
  assert.deepEqual(plan.skipped, [{ title: "No pin cafe", sourceKind: "google", reason: "no_coordinates" }]);
  const titles = plan.additions.map((a) => a.title);
  assert.ok(titles.includes("Pinned garden"));
  assert.ok(!titles.includes("No pin cafe"));
  assert.ok(titles.includes("Guide place with no pin"), "only Google needs a pin to be added");
  assert.ok(!titles.includes("nishiki market"), "a stop already on the plan is not added again");
  assert.equal(titles.filter((t) => t === "Pinned garden").length, 1);
  const google = plan.additions.find((a) => a.sourceKind === "google")!;
  assert.equal(google.sourceLabel, "Found on Google");
  assert.equal(google.hoursLabel, HOURS_NOT_CHECKED_LABEL, "unchecked hours are labelled, not hidden");
  assert.ok(plan.additions.every((a) => /^\d{2}:\d{2}$/.test(a.startTime)));
  assert.equal(plan.moves.length, 0, "a build or fill run never moves a stop");
});

test("source kind and label are stamped by the server and by nothing a client can send", () => {
  assert.equal(stopSourceLabel("google"), "Found on Google");
  assert.equal(STOP_SOURCE_LABEL_GOOGLE, "Found on Google");
  assert.equal(stopSourceLabel("catalog"), "Traveloure catalog");
  assert.equal(stopSourceLabel("indexed", "Kyoto City Guide"), "From Kyoto City Guide");

  const plan = planRun({ level: "build_from_scratch", stops: [], days: emptyDays(1), centre: KYOTO, candidates: [cand("Listing", "catalog", { providerServiceId: "svc-1" }), cand("Garden", "google", { point: NEAR })] });
  const rows = plan.additions.map((a, i) => additionRow("trip-1", a, 10 + i));
  const listing = rows.find((r) => r.title === "Listing")!;
  const garden = rows.find((r) => r.title === "Garden")!;
  assert.equal(listing.sourceKind, "catalog");
  assert.equal(listing.sourceLabel, "Traveloure catalog");
  assert.equal(listing.providerServiceId, "svc-1");
  assert.equal(listing.coordSource, null);
  assert.equal(garden.sourceKind, "google");
  assert.equal(garden.sourceLabel, "Found on Google");
  assert.equal(garden.coordSource, "places", "a Google point says it is Google's");
  assert.equal(garden.origin, "ai");
  assert.equal(garden.tripId, "trip-1");

  // No body schema admits either column, and storage strips both from every generic write.
  const parsed = insertItineraryItemSchema.parse({ tripId: "t", title: "x", sourceKind: "google", sourceLabel: "Found on Google" } as any) as Record<string, unknown>;
  assert.equal("sourceKind" in parsed, false);
  assert.equal("sourceLabel" in parsed, false);
  assert.equal(itineraryItemCoordSourceSchema.safeParse({ coordSource: "places", sourceKind: "google" }).success && "sourceKind" in (itineraryItemCoordSourceSchema.parse({ coordSource: "places", sourceKind: "google" }) as any), false);
  const strip = slice(read("server/storage.ts"), "coordSource: _coordSource,", "...safe");
  assert.match(strip, /sourceKind: _sourceKind,/);
  assert.match(strip, /sourceLabel: _sourceLabel,/);

  // The one place a server file sets them is the run's own row builder.
  const writers = ["server/storage.ts", "server/routes/trips.routes.ts", "server/routes/plancard.routes.ts", "server/services/proposal-charge.service.ts"].filter((f) => /sourceKind: (?!_sourceKind|String)/.test(read(f)));
  assert.deepEqual(writers, []);
  assert.match(read("server/services/ai-planner-run.service.ts"), /additionRow\(tripId, a, Number\(nextSort \?\? 1\) \+ i\)/);

  // The area anchor is server-set: neither trip body schema admits it.
  const trip = insertTripSchema.parse({ title: "t", destination: "Kyoto", startDate: "2027-04-01", endDate: "2027-04-02", anchorNeighborhoodId: "n1" } as any) as Record<string, unknown>;
  assert.equal("anchorNeighborhoodId" in trip, false);
  assert.equal("anchorNeighborhoodId" in (tripClientBodySchema.partial().parse({ anchorNeighborhoodId: "n1" } as any) as Record<string, unknown>), false);
});

test("the area anchor is a neighborhood in the plan's own city, checked by the server", () => {
  assert.equal(neighborhoodInPlanCity("Kyoto", "Kyoto, Japan"), true);
  assert.equal(neighborhoodInPlanCity(" kyoto ", "Kyoto"), true);
  assert.equal(neighborhoodInPlanCity("Osaka", "Kyoto, Japan"), false);
  assert.equal(neighborhoodInPlanCity("", "Kyoto"), false);
  assert.equal(neighborhoodInPlanCity("Kyoto", ""), false);
  const svc = slice(read("server/services/ai-planner-run.service.ts"), "export async function setTripAreaAnchor", "\n}\n");
  assert.match(svc, /if \(!n\) return \{ ok: false, reason: "unknown_neighborhood" \}/);
  assert.match(svc, /if \(!neighborhoodInPlanCity\(n\.city, trip\.destination\)\) return \{ ok: false, reason: "other_city" \}/);
  assert.ok(svc.indexOf("other_city") < svc.indexOf("db.update(trips)"), "the check comes before the write");
  // The preview and the run read the anchor from the plan's own column.
  const ctx = read("server/services/ai-planner-preview.service.ts");
  assert.match(ctx, /loadAreaAnchor\(\(trip as any\)\.anchorNeighborhoodId\)/);
  assert.match(ctx, /    area,\n    boughtReadyMade: false,/);

  // With an area set and nothing else on the plan, the plan is anchored and the run builds around it.
  const state = classifyPlanState({ boughtReadyMade: false, dayCount: 2, stops: [], anchors: [{ kind: "area", label: "Gion", point: NEAR, stopId: null }] });
  assert.equal(state.state, "anchored");
  assert.equal(state.level, "build_around_anchor");
});

test("optimize moves only free stops, among their own times; nothing is removed; the diff says what happened", () => {
  const a = stop("a", { startTime: "10:00", latitude: FAR.lat, longitude: FAR.lng });
  const b = stop("b", { startTime: "13:00", latitude: NEAR.lat, longitude: NEAR.lng });
  const c = stop("c", { startTime: "16:00", latitude: MID.lat, longitude: MID.lng });
  const booked = stop("booked", { startTime: "11:30", bookingId: "bk1", latitude: FAR.lat, longitude: FAR.lng });
  const locked = stop("locked", { startTime: "18:00", lockedAt: new Date() });
  const stops = [a, booked, b, c, locked];
  const moves = planOptimizeMoves(stops, KYOTO);
  assert.deepEqual(moves.map((m) => [m.itemId, m.fromStartTime, m.toStartTime]), [["b", "13:00", "10:00"], ["c", "16:00", "13:00"], ["a", "10:00", "16:00"]]);
  assert.ok(!moves.some((m) => m.itemId === "booked" || m.itemId === "locked"), "a booked or pinned stop never moves");
  assert.deepEqual(planOptimizeMoves([stop("x", { startTime: "10:00", latitude: NEAR.lat, longitude: NEAR.lng }), stop("y", { startTime: "13:00", latitude: FAR.lat, longitude: FAR.lng })], KYOTO), [], "a day already in order is left alone");

  const plan = planRun({ level: "optimize", stops, days: [], centre: KYOTO, candidates: [cand("ignored", "catalog")] });
  assert.equal(plan.additions.length, 0);
  const diff = plannerDiff({ plan, addedIds: [], stopsBefore: stops });
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.moved.map((m) => m.itemId).sort(), ["a", "b", "c"]);
  assert.deepEqual(diff.kept.itemIds.sort(), ["booked", "locked"]);
  assert.equal(diff.kept.count, 2);

  const build = planRun({ level: "fill_gaps", stops: [a], days: emptyDays(1), centre: KYOTO, candidates: [cand("New", "google", { point: NEAR })] });
  const d2 = plannerDiff({ plan: build, addedIds: ["item-9"], stopsBefore: [a] });
  assert.deepEqual(d2.added.map((x) => [x.itemId, x.title, x.sourceKind, x.sourceLabel, x.onMap]), [["item-9", "New", "google", "Found on Google", true]]);
  assert.deepEqual(d2.kept.itemIds, ["a"]);
  assert.deepEqual(Object.keys(d2).sort(), ["added", "kept", "moved", "removed", "skipped", "unfilled"]);
});

test("undo is open for 10 seconds, reverts the board, and returns no money", () => {
  const at = new Date("2027-04-01T12:00:00Z");
  assert.equal(AI_PLANNER_UNDO_SECONDS, 10);
  assert.equal(undoWindowOpen(at, new Date(at.getTime() + 9_900)), true);
  assert.equal(undoWindowOpen(at, new Date(at.getTime() + 10_000)), true);
  assert.equal(undoWindowOpen(at, new Date(at.getTime() + 10_100)), false);
  assert.equal(undoWindowOpen(null, at), false);
  assert.equal(undoWindowOpen(at, new Date(at.getTime() - 1)), false);

  const svc = read("server/services/ai-planner-run.service.ts");
  const undo = slice(svc, "export async function undoAiPlannerRun", "\n}\n");
  // The window is part of the one statement that claims the undo, so an expired or repeated undo changes nothing.
  assert.match(undo, /eq\(planProposals\.status, AI_PLANNER_RUN_APPLIED\),\n\s+sql`\$\{planProposals\.appliedAt\} > NOW\(\) - make_interval\(secs => \$\{AI_PLANNER_UNDO_SECONDS\}\)`/);
  assert.ok(undo.indexOf(".update(planProposals)") < undo.indexOf("deleteItineraryItem"), "the claim comes before any item is touched");
  assert.match(undo, /return \{ ok: false, reason: "expired" \}/);
  assert.match(undo, /isNotNull\(itineraryItems\.sourceKind\)/, "only a stop the run added is removed");
  assert.match(undo, /set\(\{ startTime: m\.startTime/, "a moved stop goes back to the time it had");
  // No refund, no Stripe, and the charge record that anchors the free re-run is left as it is.
  assert.doesNotMatch(undo, /stripe|refunds\b|createRefund|chargeBasis|chargedAmountCents|appliedAt:/i);
  assert.match(undo, /refunded: false/);
  assert.equal(AI_PLANNER_RUN_APPLIED, "run_applied");

  const route = slice(read("server/routes/optimization.routes.ts"), 'router.post("/api/trips/:tripId/ai-planner/undo"', "\n});");
  assert.match(route, /if \(out\.reason === "expired"\) return res\.status\(409\)\.json\(\{ error: "undo_expired", message: AI_PLANNER_UNDO_EXPIRED_MESSAGE \}\)/);
  assert.match(AI_PLANNER_UNDO_EXPIRED_MESSAGE, /10 seconds/);
  assert.doesNotMatch(AI_PLANNER_UNDO_EXPIRED_MESSAGE, /\u2014/);
});

test("OSM pin rule: a stop the planner added from Google is pinned and labelled; every other Google point stays off", () => {
  assert.equal(isAiAddedGoogleStop("google"), true);
  assert.equal(isAiAddedGoogleStop("catalog"), false);
  assert.equal(isAiAddedGoogleStop(null), false);

  assert.equal(osmPinAllowed({ coordSource: "places", sourceKind: "google" }), true);
  assert.equal(osmPinAllowed({ coordSource: null, sourceKind: "google" }), true);
  assert.equal(osmPinAllowed({ coordSource: "places", sourceKind: null }), false, "a Google point the traveler picked stays blocked");
  assert.equal(osmPinAllowed({ coordSource: null }), false, "an unknown source still reads as Google");
  assert.equal(osmPinAllowed({ coordSource: "geocode_google", sourceKind: "catalog" }), true, "part 3B: a stop the planner added from our catalog is pinned too");
  assert.equal(osmPinAllowed({ coordSource: "osm", sourceKind: null }), true);

  assert.equal(osmPinLabel({ sourceKind: "google", sourceLabel: "Found on Google" }), "Found on Google");
  assert.equal(osmPinLabel({ sourceKind: "google", sourceLabel: null }), "Found on Google");
  assert.equal(osmPinLabel({ sourceKind: "catalog", sourceLabel: "Traveloure catalog" }), null);
  assert.equal(osmPinLabel({}), null);

  const aiGoogle = { located: true, coordSource: "places", sourceKind: "google" };
  const picked = { located: true, coordSource: "places", sourceKind: null };
  assert.equal(everyLocatedPointOsmPinnable([aiGoogle]), true);
  assert.equal(everyLocatedPointNonGoogle([aiGoogle]), false, "the older rule is unchanged for everything that still reads it");
  assert.equal(everyLocatedPointOsmPinnable([aiGoogle, picked]), false);
  assert.equal(everyLocatedPointOsmPinnable([{ located: false, coordSource: null }]), false);

  // The planning map reads the new rule; the plan payload carries the two server-stamped fields.
  const panel = read("client/src/components/plan/DaysMapPanel.tsx");
  assert.match(panel, /everyLocatedPointOsmPinnable\(/);
  assert.doesNotMatch(panel, /everyLocatedPointNonGoogle/);
  assert.match(read("server/services/trip-plan.service.ts"), /\(item as any\)\.sourceKind \? \{ sourceKind: String\(\(item as any\)\.sourceKind\)/);

  // Still no Google tiles and no Google photos: the rule file names none, the run keeps no photo, and the search
  // it uses returns none.
  const rule = read("shared/item-coord-source.ts");
  assert.doesNotMatch(rule, /https?:\/\//);
  const google = slice(read("server/services/ai-planner-run.service.ts"), "export async function loadGoogleCandidates", "\n}\n");
  assert.doesNotMatch(google, /photoUrl|photos|tiles/);
  assert.match(google, /searchWorkspacePlaces\(/);
  assert.match(read("server/services/maps-billing/places-text-search.ts"), /photoUrl: null/);
  assert.doesNotMatch(read("shared/ai-planner-run.ts"), /photo/i);
});
