/**
 * Ready-made builder part 5: review levels, the monthly check with its 14-day warning, the pause and coming back.
 * Pure rules plus source pins on the routes and the job. No database and no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  evaluateReviewLevel, isOnSale, lightEditRefusal, pausedBecauseLine, recheckDeadline, recheckState, recheckStep,
  recheckWarningLine, reviewProgressLine, RECHECK_FIX_DAYS, type ReviewLevelInput,
} from "../ready-made-review-level";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from) + from.length));
const NOW = new Date("2026-12-11T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000);
const earned = (over: Partial<ReviewLevelInput> = {}): ReviewLevelInput => ({
  approvals: [{ reviewedAt: daysAgo(200) }, { reviewedAt: daysAgo(150) }, { reviewedAt: daysAgo(120) }],
  salesCount: 10, upheldAt: [], qualityRefundAt: [], recheckFailedAt: [], now: NOW, ...over,
});

// ── review level ───────────────────────────────────────────────────────────────────────────────────────────────────
test("V1 light review is earned at 3 approved, 10 sales and 90 clean days", () => {
  const r = evaluateReviewLevel(earned());
  assert.equal(r.level, "light");
  assert.deepEqual([r.approvedMet, r.salesMet, r.cleanMet, r.reviewedSinceResetMet], [true, true, true, true]);
});
test("V2 each threshold alone keeps full review", () => {
  assert.equal(evaluateReviewLevel(earned({ approvals: earned().approvals.slice(0, 2) })).level, "full");
  assert.equal(evaluateReviewLevel(earned({ salesCount: 9 })).level, "full");
  const young = evaluateReviewLevel(earned({ approvals: [{ reviewedAt: daysAgo(89) }, { reviewedAt: daysAgo(80) }, { reviewedAt: daysAgo(70) }] }));
  assert.equal(young.level, "full");
  assert.equal(young.cleanDays, 89);
  assert.equal(evaluateReviewLevel(earned({ approvals: [{ reviewedAt: daysAgo(90) }, { reviewedAt: daysAgo(80) }, { reviewedAt: daysAgo(70) }] })).level, "light");
});
test("V3 a new expert is on full review with honest zeros", () => {
  const r = evaluateReviewLevel({ approvals: [], salesCount: 0, upheldAt: [], qualityRefundAt: [], recheckFailedAt: [], now: NOW });
  assert.equal(r.level, "full");
  assert.equal(r.cleanDays, 0);
  assert.equal(reviewProgressLine(r), "Progress: 0 of 3 approved, 0 of 10 sales, 90 clean days: 0");
});
test("V4 an upheld complaint, a quality refund or an unfixed monthly check sends the expert back to full review", () => {
  for (const [key, reason] of [["upheldAt", "upheld_complaint"], ["qualityRefundAt", "quality_refund"], ["recheckFailedAt", "recheck_unfixed"]] as const) {
    const r = evaluateReviewLevel(earned({ [key]: [daysAgo(10)] }));
    assert.equal(r.level, "full", key);
    assert.equal(r.lastResetReason, reason);
    assert.equal(r.cleanDays, 10);
  }
});
test("V5 a dismissed or open concern is not a reset: only what the caller passes as upheld counts", () => {
  assert.equal(evaluateReviewLevel(earned({ upheldAt: [] })).level, "light");
  const svc = read("server/services/ready-made-review.service.ts");
  assert.ok(svc.includes('p.disputeOutcome === "upheld" && p.disputeResolvedAt'));
  assert.ok(svc.includes('p.disputeStatus === "resolved_refunded" && p.disputeResolvedAt'));
  assert.ok(!svc.includes('"dismissed"'), "a dismissed concern is read nowhere as a reset");
});
test("V6 after a reset, light review needs 90 clean days AND one new approval from our team", () => {
  const waited = evaluateReviewLevel(earned({ upheldAt: [daysAgo(100)] }));
  assert.equal(waited.cleanMet, true);
  assert.equal(waited.reviewedSinceResetMet, false);
  assert.equal(waited.level, "full");
  const again = evaluateReviewLevel(earned({ upheldAt: [daysAgo(100)], approvals: [...earned().approvals, { reviewedAt: daysAgo(20) }] }));
  assert.equal(again.level, "light");
});
test("V7 the clean days count from the LATEST reset, and a future date is ignored", () => {
  const r = evaluateReviewLevel(earned({ upheldAt: [daysAgo(300)], recheckFailedAt: [daysAgo(30)], qualityRefundAt: [new Date(NOW.getTime() + 86400000)] }));
  assert.equal(r.cleanDays, 30);
  assert.equal(r.lastResetReason, "recheck_unfixed");
});
test("V8 the progress line caps each number at its target", () => {
  assert.equal(reviewProgressLine({ approved: 7, sales: 42, cleanDays: 400 }), "Progress: 3 of 3 approved, 10 of 10 sales, 90 clean days: 90");
});
test("V9 the level is one derived read from the session's own rows, and the dispute outcome has its two writers", () => {
  const routes = read("server/routes/ready-made.routes.ts");
  const level = between(routes, 'router.get("/api/expert/ready-made/review-level"', "\n});");
  assert.ok(level.includes("loadReviewLevel(userId)") && !/req\.(query|params|body)/.test(level));
  const admin = read("server/routes/admin.routes.ts");
  assert.ok(admin.includes('disputeStatus: "resolved_refunded", disputeOutcome: "upheld"'));
  assert.ok(admin.includes('disputeStatus: "resolved_dismissed", disputeOutcome: "dismissed"'));
  assert.ok(between(admin, 'router.get("/api/admin/ready-made/:id/review"', "\n});").includes("loadReviewLevel(row.authorId)"));
});

// ── light review: what may go on sale at once ──────────────────────────────────────────────────────────────────────
test("G1 under light review an edit that passes goes on sale; a block, a cover change, stopped text or a pause waits", () => {
  const ok = { level: "light" as const, blockCount: 0, pendingChanges: { transportState: "included" }, textHits: 0, paused: false };
  assert.equal(lightEditRefusal(ok), null);
  assert.equal(lightEditRefusal({ ...ok, pendingChanges: null }), null);
  assert.equal(lightEditRefusal({ ...ok, level: "full" }), "full_review");
  assert.equal(lightEditRefusal({ ...ok, blockCount: 1 }), "blocked");
  assert.equal(lightEditRefusal({ ...ok, pendingChanges: { heroImageUrl: "u" } }), "cover_changed");
  assert.equal(lightEditRefusal({ ...ok, pendingChanges: { heroImageLicence: "CC" } }), "cover_changed");
  assert.equal(lightEditRefusal({ ...ok, textHits: 2 }), "text_screen");
  assert.equal(lightEditRefusal({ ...ok, paused: true }), "paused");
});
test("G2 light review never skips the gate, and a new listing is still checked first", () => {
  const svc = read("server/services/ready-made-review.service.ts");
  const fn = between(svc, "export async function lightRefusalFor", "\n}");
  assert.ok(fn.includes("await gate(authorDraftView(row"));
  assert.ok(fn.includes("blockCount: missing.length"));
  const pub = between(svc, "export async function tryLightPublish", "\n}");
  assert.ok(pub.includes('row.status !== "approved" || row.editReviewStatus !== "pending"'), "only an edit to a live listing");
  assert.ok(pub.indexOf("lightRefusalFor(row, gate)") < pub.indexOf("promoteLiveEdit("));
  assert.ok(pub.includes("afterCheck: true"), "it is queued for our after-check");
  const submit = between(read("server/routes/ready-made.routes.ts"), 'router.post("/api/expert/ready-made/:id/submit"', "\n});");
  assert.ok(!submit.includes("tryLightPublish") && !submit.includes('status: "approved"'));
});
test("G3 an after-check edit is listed for our team and cleared only by the after-check", () => {
  const admin = read("server/routes/admin.routes.ts");
  assert.ok(admin.includes("rmt.edit_review_status IN ('pending', 'after_check')"));
  const checked = between(admin, 'router.post("/api/admin/ready-made/:id/edit/checked"', "\n});");
  assert.ok(checked.includes('eq(readyMadeTrips.editReviewStatus, "after_check")'));
  assert.ok(!checked.includes("liveTripId") && !checked.includes("pendingChanges"));
});

// ── the monthly check: pass, warn, pause, fix and come back ────────────────────────────────────────────────────────
const step = (over: Partial<Parameters<typeof recheckStep>[0]>) => recheckStep({ failing: false, warnedAt: null, pausedAt: null, editWaitingOnUs: false, now: NOW, ...over });
test("C1 a passing listing with no warning is left alone", () => {
  assert.equal(step({}), "none");
});
test("C2 a first failure warns and the listing stays on sale", () => {
  assert.equal(step({ failing: true }), "warn");
  assert.equal(isOnSale({ status: "approved", active: true, pausedAt: null }), true);
  assert.equal(recheckState({ recheckWarnedAt: NOW, pausedAt: null }), "warned");
});
test("C3 inside the 14 days a failing listing is not paused", () => {
  assert.equal(RECHECK_FIX_DAYS, 14);
  assert.equal(step({ failing: true, warnedAt: daysAgo(1) }), "none");
  assert.equal(step({ failing: true, warnedAt: daysAgo(13.99) }), "none");
  assert.equal(recheckDeadline(daysAgo(4))!.getTime(), NOW.getTime() + 10 * 86400000);
});
test("C4 still failing at 14 days pauses it", () => {
  assert.equal(step({ failing: true, warnedAt: daysAgo(14) }), "pause");
  assert.equal(step({ failing: true, warnedAt: daysAgo(40) }), "pause");
});
test("C5 a fix inside the window clears the warning", () => {
  assert.equal(step({ failing: false, warnedAt: daysAgo(5) }), "clear");
  assert.equal(step({ failing: false, warnedAt: daysAgo(30) }), "clear");
});
test("C6 the 14 days do not run out while the fix is waiting on our team", () => {
  assert.equal(step({ failing: true, warnedAt: daysAgo(20), editWaitingOnUs: true }), "none");
});
test("C7 a paused listing is left alone by the check; it comes back only through the gate", () => {
  assert.equal(step({ failing: true, warnedAt: daysAgo(30), pausedAt: daysAgo(2) }), "none");
  assert.equal(step({ failing: false, warnedAt: daysAgo(30), pausedAt: daysAgo(2) }), "none");
  assert.equal(recheckState({ recheckWarnedAt: daysAgo(30), pausedAt: daysAgo(2) }), "paused");
});
test("C8 the whole run: pass, warn, pause, fix and resume", () => {
  let warnedAt: Date | null = null; let pausedAt: Date | null = null; let active = true;
  const run = (failing: boolean, at: Date) => {
    const a = recheckStep({ failing, warnedAt, pausedAt, editWaitingOnUs: false, now: at });
    if (a === "warn") warnedAt = at;
    if (a === "pause") { pausedAt = at; active = false; }
    if (a === "clear") warnedAt = null;
    return a;
  };
  const day = (n: number) => new Date(NOW.getTime() + n * 86400000);
  assert.equal(run(false, day(0)), "none");
  assert.equal(run(true, day(30)), "warn");
  assert.equal(isOnSale({ status: "approved", active, pausedAt }), true);
  assert.equal(run(true, day(37)), "none");
  assert.equal(run(true, day(44)), "pause");
  assert.equal(isOnSale({ status: "approved", active, pausedAt }), false);
  assert.equal(run(true, day(45)), "none");
  // The expert fixes it and asks; the promotion clears the pause and the warning (pinned in P3).
  pausedAt = null; warnedAt = null; active = true;
  assert.equal(isOnSale({ status: "approved", active, pausedAt }), true);
  assert.equal(run(false, day(60)), "none");
});
test("C9 the job writes each outcome as one conditional statement and never touches a purchase", () => {
  const svc = read("server/services/ready-made-review.service.ts");
  const job = svc.slice(svc.indexOf("export async function runReadyMadeRecheck"));
  assert.ok(job.includes('eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.active, true), isNull(readyMadeTrips.pausedAt)'), "only listings on sale");
  assert.ok(job.includes("gate(onSaleVersion(row))"), "the version on sale is what is checked");
  assert.ok(job.includes("set({ recheckWarnedAt: now } as any).where(and(mine, isNull(readyMadeTrips.recheckWarnedAt)))"));
  assert.ok(job.includes('pausedAt: now, pausedReason: "recheck_unfixed", recheckFailedAt: now, active: false'));
  assert.ok(job.includes(".where(and(mine, isNotNull(readyMadeTrips.recheckWarnedAt)))"));
  assert.ok(!job.includes("readyMadePurchases") && !job.includes("cloneTripId"));
  assert.ok(svc.includes('blocks.filter((b) => b.requirement === "after_closing")'), "stored hours only");
  const internal = read("server/routes/internal.routes.ts");
  assert.ok(internal.includes('router.post("/internal/jobs/ready-made-recheck", requireInternalSecret'));
  assert.ok(internal.includes('{ job: "ready-made-recheck"'));
});

// ── paused: off sale for new buyers, bought plans untouched, and the way back ──────────────────────────────────────
test("P1 a paused listing is not on sale, and every public read and the purchase require active", () => {
  assert.equal(isOnSale({ status: "approved", active: false, pausedAt: NOW }), false);
  assert.equal(isOnSale({ status: "approved", active: true, pausedAt: NOW }), false);
  assert.equal(isOnSale({ status: "withdrawn", active: true, pausedAt: null }), false);
  const routes = read("server/routes/ready-made.routes.ts");
  const buy = between(routes, 'router.post("/api/ready-made/:id/purchase"', "\n});");
  assert.ok(buy.includes('listing.status !== "approved" || !listing.active'), "a paused listing cannot be bought");
  const feed = between(routes, 'router.get("/api/ready-made", async', 'router.get("/api/ready-made/preview/:slug"');
  assert.ok(feed.includes("eq(readyMadeTrips.active, true)"));
  assert.ok(routes.includes('const isPublic = row.status === "approved" && row.active;'));
});
test("P2 plans already bought are read without the listing's sale state", () => {
  const routes = read("server/routes/ready-made.routes.ts");
  const mine = between(routes, 'router.get("/api/ready-made/purchases/mine"', "\n});");
  assert.ok(!mine.includes("readyMadeTrips.active") && !mine.includes("pausedAt"));
  const byClone = between(routes, 'router.get("/api/ready-made/purchases/by-clone/:tripId"', "\n});");
  assert.ok(!byClone.includes("readyMadeTrips.active") && !byClone.includes("pausedAt"));
});
test("P3 one promotion clears the warning, and the pause only when asked to", () => {
  const svc = read("server/services/ready-made-review.service.ts");
  const promote = between(svc, "export async function promoteLiveEdit", "\n}\n");
  assert.equal(promote.split(".update(readyMadeTrips)").length - 1, 1, "one statement");
  assert.ok(promote.includes("recheckWarnedAt: null,"));
  assert.ok(promote.includes("...(opts.clearPause ? { pausedAt: null, pausedReason: null, active: true } : {})"));
  assert.ok(promote.includes("opts.clearPause ? sql`true` : isNull(readyMadeTrips.pausedAt)"), "a light publish never un-pauses");
  assert.ok(!promote.includes("recheckFailedAt"), "the unfixed check stays on record after the pause ends");
  const admin = read("server/routes/admin.routes.ts");
  const approve = between(admin, 'router.post("/api/admin/ready-made/:id/edit/approve"', "\n});");
  assert.ok(approve.indexOf("readyMadeGate(draft") < approve.indexOf("promoteLiveEdit(row, { reviewedBy: user.id, afterCheck: false, clearPause: true })"));
});
test("P4 asking to go back on sale runs the gate first and a block refuses it", () => {
  const svc = read("server/services/ready-made-review.service.ts");
  const ask = between(svc, "export async function askBackOnSale", "\n}\n");
  assert.ok(ask.indexOf("await gate(authorDraftView(row") < ask.indexOf(".update(readyMadeTrips)"));
  assert.ok(ask.includes('if (missing.length > 0) return { outcome: "refused", missing };'));
  assert.ok(ask.includes("isNotNull(readyMadeTrips.pausedAt)"));
  assert.ok(ask.includes('if (refusal) return { outcome: "queued" };'), "under full review it lands in our queue");
  const route = between(read("server/routes/ready-made.routes.ts"), 'router.post("/api/expert/ready-made/:id/ask-back-on-sale"', "\n});");
  assert.ok(route.includes("loadAuthorListing(req.params.id, userId)") && route.includes('res.status(404).json({ message: "Listing not found" })'));
  assert.ok(route.includes('listing.status !== "approved" || !listing.pausedAt'));
  assert.ok(!/req\.body/.test(route));
});
test("P5 a reviewer's pause and its undo are conditional, and the undo never lifts a monthly-check pause", () => {
  const admin = read("server/routes/admin.routes.ts");
  const pause = between(admin, 'router.post("/api/admin/ready-made/:id/pause"', "\n});");
  assert.ok(pause.includes('pausedReason: "reviewer", active: false') && pause.includes("isNull(readyMadeTrips.pausedAt)"));
  const undo = between(admin, 'router.post("/api/admin/ready-made/:id/unpause"', "\n});");
  assert.ok(undo.includes('eq(readyMadeTrips.pausedReason, "reviewer")'));
});
test("P6 the lines the expert reads", () => {
  assert.equal(recheckWarningLine("Tea house in Gion starts at 14:00, after it closes on every day.", "2026-12-25T00:00:00Z"),
    "Monthly check: Tea house in Gion starts at 14:00, after it closes on every day. Fix it by Dec 25, 2026 or the listing is paused.");
  assert.equal(pausedBecauseLine("2026-12-25T00:00:00Z", 2), "Paused on Dec 25, 2026 because 2 stops need fixing.");
  assert.equal(pausedBecauseLine("2026-12-25T00:00:00Z", 1), "Paused on Dec 25, 2026 because 1 stop needs fixing.");
});
test("P7 the author's read carries the check's standing and the readiness read carries what failed", () => {
  const routes = read("server/routes/ready-made.routes.ts");
  const payload = between(routes, "function authorListingPayload(", "\n}");
  assert.ok(payload.includes("deadline: recheckDeadline(row.recheckWarnedAt)") && payload.includes("pausedReason: row.pausedReason ?? null"));
  const readiness = between(routes, 'router.get("/api/expert/ready-made/:id/readiness"', "\n});");
  assert.ok(readiness.includes("recheckFailures((await readyMadeGate(onSaleVersion(stored)"));
});
