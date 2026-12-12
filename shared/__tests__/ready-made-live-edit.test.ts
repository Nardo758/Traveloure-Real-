/**
 * Ready-made builder part 4: admin review, the minimum score setting, and edits to a live listing.
 * Pure rules plus source pins on the routes. No database and no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  admitMinQualityScore, authorDraftView, holdsLiveEdits, isBuildContentWrite, liveEditState, mergePendingChanges,
  notReadyLine, pendingChangeLabels, readPendingChanges, READY_MADE_HELD_FIELDS, splitLiveEditPatch,
} from "../ready-made-live-edit";
import { evaluateBuildStandard, parseMinQualityScore, scoreShortfallLine } from "../ready-made-build-standard";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const admin = read("server/routes/admin.routes.ts");
const routes = read("server/routes/ready-made.routes.ts");
const purchase = read("server/services/ready-made-purchase.service.ts");
const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from) + from.length));

const LIVE = {
  id: "l1", status: "approved", liveTripId: "frozen-1", sourceTripId: "build-1", title: "Three days in Kyoto", durationDays: 3,
  priceCents: 4900, transportState: "included", goodToKnow: ["Cash only."], petsWelcome: true, heroImageUrl: "https://x/a.jpg",
  pendingChanges: null as unknown, editReviewStatus: null as string | null, reviewNotes: "internal",
};

// ── minimum score setting ──────────────────────────────────────────────────────────────────────────────────────────
test("M1 the minimum score admits a whole number from 0 to 100", () => {
  assert.equal(admitMinQualityScore(0), 0);
  assert.equal(admitMinQualityScore(70), 70);
  assert.equal(admitMinQualityScore(100), 100);
  assert.equal(admitMinQualityScore("85"), 85);
});
test("M2 anything else is refused, never clamped", () => {
  for (const bad of [-1, 101, 70.5, "70.5", "", " ", "abc", null, undefined, true, [70], { v: 70 }, "1e2", "0x10", NaN]) {
    assert.equal(admitMinQualityScore(bad), null, String(bad));
  }
});
test("M3 the stored value is what the evaluator reads, and 70 is the default", () => {
  assert.equal(parseMinQualityScore(String(admitMinQualityScore(85))), 85);
  assert.equal(parseMinQualityScore(null), 70);
});
test("M4 the setting route refuses a bad value before it writes, and writes through the one settings writer", () => {
  const put = between(admin, 'router.put("/api/admin/ready-made/min-quality-score"', "\n});");
  assert.ok(put.includes("requireReadyMadeAdmin"));
  assert.ok(put.indexOf("admitMinQualityScore(") < put.indexOf("upsertPlatformSetting("));
  assert.ok(put.includes("if (minimumScore === null) return res.status(400)"));
  assert.ok(put.includes("upsertPlatformSetting(READY_MADE_MIN_QUALITY_SCORE_SETTING, String(minimumScore), user.id)"));
});

// ── admin approval ─────────────────────────────────────────────────────────────────────────────────────────────────
test("A1 a failing score blocks, and the same number passes when the minimum is lowered", () => {
  const input = { listing: { durationDays: 1 }, stops: [], legs: [] };
  const strict = evaluateBuildStandard({ ...input, minimumScore: 100 } as any);
  assert.ok(strict.score < 100, "a build with no tips, season or price is not a full score");
  assert.equal(strict.scoreMet, false);
  assert.ok(scoreShortfallLine(strict), "the shortfall is a line the gate returns");
  const lowered = evaluateBuildStandard({ ...input, minimumScore: strict.score } as any);
  assert.equal(lowered.scoreMet, true);
  assert.equal(scoreShortfallLine(lowered), null);
  assert.ok(lowered.blocks.length > 0, "the must-be-met items still block whatever the minimum");
});
test("A2 approve runs the shared gate before it writes and has no way round it", () => {
  const approve = between(admin, 'router.post("/api/admin/ready-made/:id/approve"', "\n});");
  assert.ok(approve.indexOf("assertReadyMadeComplete(listing)") < approve.indexOf(".update(readyMadeTrips)"));
  assert.ok(approve.includes('return res.status(400).json({ message: "Not ready to approve", missing })'));
  assert.ok(!/force|bypass|skipGate|override/i.test(approve));
});
test("A3 approving an edit runs the same gate on the author's draft, and a refusal writes nothing", () => {
  const approve = between(admin, 'router.post("/api/admin/ready-made/:id/edit/approve"', "\n});");
  assert.ok(approve.includes("const draft = authorDraftView(row"));
  assert.ok(approve.indexOf("readyMadeGate(draft") < approve.indexOf("promoteLiveEdit("));
  assert.ok(approve.indexOf('"Not ready to approve"') < approve.indexOf("promoteLiveEdit("));
  assert.ok(!approve.includes(".update(readyMadeTrips)"), "the route writes only through the one promotion");
  assert.ok(!/force|bypass|skipGate|override/i.test(approve));
});
test("A4 the review read returns the gate's own result", () => {
  const review = between(admin, 'router.get("/api/admin/ready-made/:id/review"', "\n});");
  assert.ok(review.includes("readyMadeGate(draft"));
  assert.ok(review.includes("missing: gate.missing") && review.includes("standard: gate.standard"));
});
test("A5 send back needs a message, on a first review and on an edit", () => {
  const edit = between(admin, 'router.post("/api/admin/ready-made/:id/edit/send-back"', "\n});");
  assert.ok(edit.indexOf("if (!message) return res.status(400)") < edit.indexOf(".update(readyMadeTrips)"));
  const first = between(admin, 'router.post("/api/admin/ready-made/:id/reject"', "\n});");
  assert.ok(first.indexOf("if (!reason) return res.status(400)") < first.indexOf(".update(readyMadeTrips)"));
});
test("A6 sending an edit back leaves the listing approved and on sale", () => {
  const edit = between(admin, 'router.post("/api/admin/ready-made/:id/edit/send-back"', "\n});");
  const set = between(edit, ".set({", "})");
  assert.ok(set.includes('editReviewStatus: "rejected"'));
  assert.ok(!set.includes("status:"), "the listing's own status is not written");
  assert.ok(!set.includes("pendingChanges") && !set.includes("liveTripId"));
});
test("A7 reviewer notes are saved by their own route and no author read returns them", () => {
  const notes = between(admin, 'router.put("/api/admin/ready-made/:id/review-notes"', "\n});");
  assert.ok(notes.includes("requireReadyMadeAdmin") && notes.includes("reviewNotes: notes.trim() || null"));
  const payload = between(routes, "function authorListingPayload(", "\n}");
  assert.ok(payload.includes("reviewNotes: _internal"));
  assert.ok(routes.includes("res.json({ listings: rows.map((r) => authorListingPayload("));
  assert.ok(routes.includes("listing: listing ? authorListingPayload("));
  assert.ok(routes.includes("const updated = authorListingPayload(current"));
});
test("A8 the queue lists edits to live listings beside first submissions", () => {
  const queue = between(admin, 'router.get("/api/admin/ready-made/pending"', "\n});");
  assert.ok(queue.includes("rmt.status = 'approved' AND rmt.edit_review_status IN ('pending', 'after_check')"));
  assert.ok(queue.includes("AS is_live_edit"));
});
test("A9 the not-ready line counts the blocks", () => {
  assert.equal(notReadyLine(3), "Not ready: 3 to fix. Approve is off until the author fixes them.");
});

// ── live edit: the pure rules ──────────────────────────────────────────────────────────────────────────────────────
test("L1 only an approved listing with a frozen copy holds edits", () => {
  assert.equal(holdsLiveEdits(LIVE), true);
  assert.equal(holdsLiveEdits({ ...LIVE, status: "submitted" }), false);
  assert.equal(holdsLiveEdits({ ...LIVE, liveTripId: null }), false);
  assert.equal(holdsLiveEdits(null), false);
});
test("L2 a save splits into held fields and the rest", () => {
  const { held, direct } = splitLiveEditPatch({ transportState: "not_included", goodToKnow: ["a"], petsWelcome: false, heroImageUrl: "u", durationDays: 4, somethingElse: 1 });
  assert.deepEqual(Object.keys(held).sort(), ["durationDays", "goodToKnow", "heroImageUrl", "petsWelcome", "transportState"]);
  assert.deepEqual(direct, { somethingElse: 1 });
});
test("L3 every field a buyer reads is held", () => {
  for (const f of ["durationDays", "transportState", "transportNote", "goodToKnow", "heroImageUrl", "heroImageAuthor", "heroImageLicence", "petsWelcome", "title", "priceCents"]) {
    assert.ok((READY_MADE_HELD_FIELDS as readonly string[]).includes(f), f);
  }
});
test("L4 held changes stack across saves and the live row is not touched", () => {
  const before = JSON.stringify(LIVE);
  const first = mergePendingChanges(LIVE, null, { transportState: "not_included" });
  const second = mergePendingChanges(LIVE, first, { petsWelcome: false });
  assert.deepEqual(second, { transportState: "not_included", petsWelcome: false });
  assert.equal(JSON.stringify(LIVE), before);
});
test("L5 a change put back to the live value is no longer held, and nothing held is null", () => {
  const first = mergePendingChanges(LIVE, null, { transportState: "not_included" });
  assert.equal(mergePendingChanges(LIVE, first, { transportState: "included" }), null);
  assert.equal(mergePendingChanges(LIVE, null, { goodToKnow: ["Cash only."] }), null);
});
test("L6 the author sees the draft; the row buyers read is unchanged", () => {
  const row = { ...LIVE, pendingChanges: { transportState: "not_included", goodToKnow: ["New tip."] } };
  const draft = authorDraftView(row);
  assert.equal(draft.transportState, "not_included");
  assert.deepEqual(draft.goodToKnow, ["New tip."]);
  assert.equal(row.transportState, "included");
  assert.deepEqual(row.goodToKnow, ["Cash only."]);
  assert.equal(draft.petsWelcome, true, "a field with no held change reads the live value");
});
test("L7 held changes never carry a field outside the held set", () => {
  const stored = { transportState: "not_included", status: "draft", authorId: "x", active: false, liveTripId: "evil", feeBandKey: "k", reviewNotes: "n" };
  assert.deepEqual(readPendingChanges(stored), { transportState: "not_included" });
  const draft = authorDraftView({ ...LIVE, pendingChanges: stored });
  assert.equal(draft.status, "approved");
  assert.equal(draft.liveTripId, "frozen-1");
  assert.equal(readPendingChanges("x"), null);
  assert.equal(readPendingChanges([1]), null);
  assert.equal(readPendingChanges({}), null);
});
test("L8 a listing that is not live reads as stored, whatever the column holds", () => {
  const row = { ...LIVE, status: "submitted", pendingChanges: { transportState: "not_included" } };
  assert.equal(authorDraftView(row).transportState, "included");
});
test("L9 the change names group the cover and transport fields and name the stops", () => {
  assert.deepEqual(pendingChangeLabels({ heroImageUrl: "u", heroImageAuthor: "a", transportState: "x", transportNote: "n", petsWelcome: false }), ["Cover photo", "Transport between stops", "Pets"]);
  assert.deepEqual(pendingChangeLabels(null, true), ["Stops and legs"]);
  assert.deepEqual(pendingChangeLabels(null), []);
});
test("L10 the edit state is read only on an approved listing", () => {
  assert.equal(liveEditState({ status: "approved", editReviewStatus: "pending" }), "pending");
  assert.equal(liveEditState({ status: "approved", editReviewStatus: "rejected" }), "rejected");
  assert.equal(liveEditState({ status: "approved", editReviewStatus: null }), "none");
  assert.equal(liveEditState({ status: "submitted", editReviewStatus: "pending" }), "none");
});
test("L11 the hook reads writes to a build's stops and legs, and no read", () => {
  assert.equal(isBuildContentWrite("POST", "/api/trips/t1/itinerary-items"), true);
  assert.equal(isBuildContentWrite("PATCH", "/api/trips/t1/itinerary-items/i1"), true);
  assert.equal(isBuildContentWrite("DELETE", "/api/trips/t1/transport-legs/l1"), true);
  assert.equal(isBuildContentWrite("PATCH", "/api/transport-legs/l1/mode"), true);
  assert.equal(isBuildContentWrite("GET", "/api/trips/t1/itinerary-items"), false);
  assert.equal(isBuildContentWrite("PATCH", "/api/expert/ready-made/l1"), false);
  assert.equal(isBuildContentWrite("POST", "/api/ready-made/l1/purchase"), false);
});

// ── live edit: the routes ──────────────────────────────────────────────────────────────────────────────────────────
test("R1 the listing save holds buyer-facing fields on a live listing and never takes it off sale", () => {
  const patch = between(routes, 'router.patch("/api/expert/ready-made/:id"', "\n});");
  assert.ok(patch.includes("splitLiveEditPatch(patch)"));
  assert.ok(patch.includes("mergePendingChanges(stored as Record<string, any>, stored.pendingChanges, held)"));
  const set = between(patch, ".set({", "} as any)");
  assert.ok(set.includes("...direct") && !set.includes("...patch"));
  assert.ok(set.includes("pendingChanges: nextPending"));
  assert.ok(set.includes('editReviewStatus: stillWaiting ? "pending" : null'));
  assert.ok(set.includes("editSubmittedAt: stillWaiting ? new Date() : null"));
  assert.ok(!patch.includes('status: "submitted"'), "an edit no longer sends a live listing back to submitted");
});
test("R2 what is on sale is frozen before the save is judged or written", () => {
  const patch = between(routes, 'router.patch("/api/expert/ready-made/:id"', "\n});");
  assert.ok(patch.indexOf("ensureLiveCopy(stored") < patch.indexOf("patchListingSchema.safeParse"));
  const hook = read("server/services/ready-made-live-copy.service.ts");
  const fn = hook.slice(hook.indexOf("export function liveBuildEditHook"));
  assert.ok(fn.indexOf("await ensureLiveCopy(") < fn.indexOf('res.on("finish"'));
  assert.ok(fn.includes("eq(readyMadeTrips.authorId, userId)"), "only the build's own author");
  assert.ok(fn.includes("if (res.statusCode >= 400) return;"), "a refused write marks nothing");
  assert.ok(read("server/routes.ts").includes("app.use(liveBuildEditHook(getUserId, async (listingId) => {"));
});
test("R3 buyers read the approved build: the store page, the teaser map, the preview, the share images", () => {
  const detail = between(routes, 'router.get("/api/ready-made/:id", async', 'router.get("/api/ready-made/:id/teaser-map.svg"');
  assert.ok(detail.includes('assembleTripPlan(buyerBuildTripId(row), "teaser")'));
  assert.ok(!detail.includes("pendingChanges") && !detail.includes("reviewNotes"));
  const map = between(routes, 'router.get("/api/ready-made/:id/teaser-map.svg"', 'router.post("/api/ready-made/:id/purchase"');
  assert.ok(!map.includes("listing.sourceTripId") && map.includes("buyerBuildTripId(listing)"));
  for (const f of ["server/services/ready-made-preview.service.ts", "server/services/ready-made-share-data.service.ts"]) {
    const src = read(f);
    assert.ok(!src.includes("listing.sourceTripId"), f);
    assert.ok(src.includes("buyerBuildTripId(listing)"), f);
  }
});
test("R4 a purchase copies the approved build and the live row, never the held edit", () => {
  const fulfil = between(purchase, "export async function fulfillReadyMadePurchase", "// §15: the paid→cloned transition");
  assert.ok(fulfil.includes("const buildTripId = buyerBuildTripId(listing);"));
  assert.ok(!fulfil.includes("listing.sourceTripId"));
  assert.ok(!purchase.includes("pendingChanges") && !purchase.includes("authorDraftView"));
});
test("R5 the public reads never select the held edit", () => {
  const feed = between(routes, 'router.get("/api/ready-made", async', 'router.get("/api/ready-made/preview/:slug"');
  assert.ok(!feed.includes("pendingChanges") && !feed.includes("authorDraftView") && !feed.includes("reviewNotes"));
  const byClone = routes.slice(routes.indexOf('router.get("/api/ready-made/purchases/by-clone/:tripId"'));
  assert.ok(!byClone.slice(0, byClone.indexOf("\n});")).includes("pendingChanges"));
});
test("R6 an edit is promoted by one conditional statement: the held fields and the new frozen copy together", () => {
  const svc = read("server/services/ready-made-review.service.ts");
  const promote = between(svc, "export async function promoteLiveEdit", "\n}\n");
  const set = between(promote, ".set({", "} as any)");
  for (const part of ["...(readPendingChanges(row.pendingChanges) ?? {})", "liveTripId,", "pendingChanges: null", "editReviewStatus: opts.afterCheck ? \"after_check\" : null"]) {
    assert.ok(set.includes(part), part);
  }
  assert.equal(promote.split(".update(readyMadeTrips)").length - 1, 1, "one statement");
  assert.ok(promote.includes('eq(readyMadeTrips.editReviewStatus, "pending")'));
  assert.ok(promote.includes("IS NOT DISTINCT FROM ${row.editSubmittedAt}"), "an edit saved after the reviewer read it is not promoted");
  assert.ok(promote.includes("await liveCopy.discard(liveTripId);"));
  const approve = between(admin, 'router.post("/api/admin/ready-made/:id/edit/approve"', "\n});");
  assert.ok(approve.includes("promoteLiveEdit(row, { reviewedBy: user.id, afterCheck: false, clearPause: true })"));
});
test("R7 a first approval freezes the build it approved", () => {
  const approve = between(admin, 'router.post("/api/admin/ready-made/:id/approve"', "\n});");
  assert.ok(approve.indexOf("liveCopy.make(listing)") < approve.indexOf(".update(readyMadeTrips)"));
  assert.ok(between(approve, ".set({", "} as any)").includes("liveTripId,"));
});
test("R8 the frozen copy has no owner and no author", () => {
  const src = read("server/services/ready-made-live-copy.service.ts");
  const make = between(src, "export async function makeFrozenCopy", "export async function discardFrozenCopy");
  assert.ok(make.includes("userId: null,") && make.includes("authorId: null,"));
  assert.ok(make.includes("buildClonedItineraryItem(") && make.includes("buildClonedLeg("), "the purchase copy's own builders");
});
test("R9 the author's reads use the draft and the day count is held on a live listing", () => {
  assert.equal(routes.split("await loadAuthorDraft(req.params.id, userId)").length - 1, 2);
  assert.ok(routes.includes("readyMadeReadiness(authorDraftView(stored as Record<string, any>)"), "the readiness read judges the draft");
  const dayCount = read("server/services/ready-made-day-count.ts");
  assert.ok(dayCount.includes('eq(readyMadeTrips.status, "approved")') && dayCount.includes("'{durationDays}'"));
  assert.ok(dayCount.includes('ne(readyMadeTrips.status, "approved")'));
});
