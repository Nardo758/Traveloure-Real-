/**
 * Local events posted by local experts, part 1 (migration 485): what may be sent, the reviewer's automated checks,
 * the price rules, and the pins that keep an unverified event off the feed and reviewer notes out of every expert
 * and public read. Pure rules plus source pins. No database and no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  admitEventSubmission, approvedEventCities, eventApproveBodySchema, eventAutomatedChecks, eventAwaitsReview, eventChecksBlock,
  eventCity, eventCoverState, EVENT_COPY, eventDisplayStatus, eventHorizon, eventIsFree, eventIsOpen, EVENT_PRICE_KINDS, eventPriceLine,
  eventSendBackBodySchema, eventSubmissionBodySchema, EVENT_WEEKLY_CAP, expertSubmissionView, findPossibleDuplicate, sharedByLine,
  statusAfterEdit, titlesAreSimilar, toCityEventValues, type EventSubmissionBody,
} from "../expert-local-events";
import { CITY_EVENT_SOURCES } from "../city-events";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const fn = (src: string, name: string) => {
  const from = src.indexOf(`export async function ${name}(`);
  assert.ok(from >= 0, `${name} not found`);
  const end = src.indexOf("\n}\n", from);
  return src.slice(from, end < 0 ? undefined : end + 3);
};
const NOW = new Date("2026-12-11T03:00:00Z"); // noon in Kyoto
const body = (over: Partial<EventSubmissionBody> = {}): EventSubmissionBody => ({
  title: "Gion lantern night market", city: "Kyoto", venue: "Yasaka Shrine forecourt", venueLat: 35.0037, venueLng: 135.7786,
  startsOn: "2026-12-19", startTime: "18:00", priceKind: "free", verifyKind: "link", verifyUrl: "https://www.yasaka-jinja.or.jp/event/lantern",
  ...over,
});
const ctx = (over: Partial<Parameters<typeof admitEventSubmission>[1]> = {}) => ({
  approvedCities: ["Kyoto"], partnerHosts: ["viator.com"], sentThisWeek: 0, isNew: true, now: NOW, ...over,
});
const admit = (b: Partial<EventSubmissionBody> = {}, c: Parameters<typeof ctx>[0] = {}) => admitEventSubmission(body(b), ctx(c));
const messages = (r: ReturnType<typeof admit>) => (r.ok ? [] : r.issues.map((i) => i.message));

// ── what may be sent ───────────────────────────────────────────────────────────────────────────────────────────────
test("S1 a complete event is admitted, with the city's zone and no currency for a free event", () => {
  const r = admit();
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.event.startsAt.toISOString(), "2026-12-19T09:00:00.000Z");
  assert.equal(r.event.startTimeKnown, true);
  assert.deepEqual([r.event.priceKind, r.event.priceCents, r.event.priceCurrency], ["free", null, null]);
});
test("S2 city scope: only a city of the expert's approved application, and only a city we run", () => {
  assert.deepEqual(messages(admit({ city: "Porto" })), [EVENT_COPY.cityNotYours]);
  assert.deepEqual(messages(admit({ city: "Lisbon" }, { approvedCities: ["Lisbon"] })), [EVENT_COPY.cityNotYours]);
  assert.ok(admit({ city: "kyoto" }).ok);
  assert.deepEqual(approvedEventCities(["Kyoto", "kyoto", null, "Lisbon", "Porto"]), ["Kyoto", "Porto"]);
  assert.equal(eventCity("Atlantis"), null);
});
test("S3 the weekly cap is 10 and applies to new events, not to edits", () => {
  assert.equal(EVENT_WEEKLY_CAP, 10);
  assert.ok(admit({}, { sentThisWeek: 9 }).ok);
  assert.deepEqual(messages(admit({}, { sentThisWeek: 10 })), [EVENT_COPY.weeklyCap]);
  assert.ok(admit({}, { sentThisWeek: 10, isNew: false }).ok);
});
test("S4 the start must be today or later and at most six months ahead", () => {
  assert.deepEqual(messages(admit({ startsOn: "2026-12-10" })), [EVENT_COPY.startPast]);
  assert.deepEqual(messages(admit({ startsOn: "2026-12-11", startTime: "09:00" })), [EVENT_COPY.startPast]);
  assert.ok(admit({ startsOn: "2026-12-11", startTime: "20:00" }).ok);
  assert.ok(admit({ startsOn: "2027-06-11" }).ok);
  assert.deepEqual(messages(admit({ startsOn: "2027-06-13" })), [EVENT_COPY.tooFarAhead]);
  assert.equal(eventHorizon(NOW).toISOString().slice(0, 10), "2027-06-11");
  assert.deepEqual(messages(admit({ startsOn: null })), [EVENT_COPY.addStart]);
});
test("S5 a start with no announced time is stored date-only, and an end before the start is refused", () => {
  const r = admit({ startTime: null });
  assert.ok(r.ok && r.event.startTimeKnown === false);
  assert.deepEqual(messages(admit({ endsOn: "2026-12-18" })), [EVENT_COPY.endBeforeStart]);
  assert.deepEqual(messages(admit({ endTime: "17:00" })), [EVENT_COPY.endBeforeStart]);
  const multi = admit({ endsOn: "2026-12-20", endTime: "22:00" });
  assert.ok(multi.ok && multi.event.endsAt!.toISOString() === "2026-12-20T13:00:00.000Z");
});
test("S6 price: free, paid with an amount in the city's currency, or nothing", () => {
  const paid = admit({ priceKind: "paid", priceAmount: 1500 });
  assert.ok(paid.ok && paid.event.priceCents === 150000 && paid.event.priceCurrency === "JPY");
  assert.deepEqual(messages(admit({ priceKind: "paid", priceAmount: null })), [EVENT_COPY.addPrice]);
  const none = admit({ priceKind: null, priceAmount: 900 });
  assert.ok(none.ok && none.event.priceKind === null && none.event.priceCents === null && none.event.priceCurrency === null);
  const free = admit({ priceKind: "free", priceAmount: 900 });
  assert.ok(free.ok && free.event.priceCents === null, "an amount sent with free is not stored");
});
test("S7 'By quote' is not a price kind, and no other kind, currency or status can be sent", () => {
  assert.deepEqual([...EVENT_PRICE_KINDS], ["free", "paid"]);
  for (const kind of ["by_quote", "By quote", "quote", "donation"]) {
    assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), priceKind: kind }).success, false, kind);
  }
  for (const extra of [{ priceCurrency: "USD" }, { status: "live" }, { authorId: "u1" }, { reviewNotes: "x" }, { cityEventId: "c1" }, { teamMessage: "x" }]) {
    assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), ...extra }).success, false, Object.keys(extra)[0]);
  }
  assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), priceAmount: 12.5 }).success, false);
  assert.equal(eventPriceLine({ priceKind: "by_quote", priceCents: 100, priceCurrency: "JPY" }), null);
});
test("S8 the pin is required and must be a real coordinate", () => {
  assert.deepEqual(messages(admit({ venueLat: null })), [EVENT_COPY.dropPin]);
  assert.deepEqual(messages(admit({ venueLat: null, venueLng: null })), [EVENT_COPY.dropPin]);
  assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), venueLat: 95 }).success, false);
  assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), venueLng: 181 }).success, false);
});
test("S9 one way to verify is required; a reseller or partner link is refused; a note alone is enough", () => {
  assert.deepEqual(messages(admit({ verifyKind: null, verifyUrl: null })), [EVENT_COPY.addVerify]);
  assert.deepEqual(messages(admit({ verifyUrl: null })), [EVENT_COPY.addVerify]);
  assert.deepEqual(messages(admit({ verifyUrl: "https://www.stubhub.com/e/1" })), [EVENT_COPY.resellerLink]);
  assert.deepEqual(messages(admit({ verifyUrl: "https://www.viator.com/tours/1" })), [EVENT_COPY.resellerLink]);
  assert.deepEqual(messages(admit({ verifyUrl: "not a link" })), [EVENT_COPY.badLink]);
  const note = admit({ verifyKind: "note", verifyUrl: "https://ignored.example", verifyNote: "I help run it." });
  assert.ok(note.ok && note.event.verifyUrl === null && note.event.verifyNote === "I help run it.");
  assert.equal(eventSubmissionBodySchema.safeParse({ ...body(), verifyKind: "flyer" }).success, false, "no flyer upload in v1");
});
test("S10 every problem is reported at once, each with its field", () => {
  const r = admit({ venueLat: null, startsOn: null, verifyKind: null, verifyUrl: null });
  assert.ok(!r.ok);
  if (r.ok) return;
  assert.deepEqual(r.issues.map((i) => i.field).sort(), ["pin", "startsOn", "verify"]);
});

// ── price line and the Free filter ─────────────────────────────────────────────────────────────────────────────────
test("F1 the price line is Free, From JPY 1,500, or nothing", () => {
  assert.equal(eventPriceLine({ priceKind: "free" }), "Free");
  assert.equal(eventPriceLine({ priceKind: "paid", priceCents: 150000, priceCurrency: "JPY" }), "From JPY 1,500");
  assert.equal(eventPriceLine({ priceKind: "paid", priceCents: 1250, priceCurrency: "EUR" }), "From EUR 12.5");
  assert.equal(eventPriceLine({ priceKind: null }), null);
  assert.equal(eventPriceLine({ priceKind: "paid", priceCents: null, priceCurrency: "JPY" }), null);
});
test("F2 only a stored free price is free; no price line never is", () => {
  assert.equal(eventIsFree({ priceKind: "free" }), true);
  assert.equal(eventIsFree({ priceKind: null }), false);
  assert.equal(eventIsFree({}), false);
  assert.equal(eventIsFree({ priceKind: "paid", priceCents: 0 }), false);
  const svc = read("server/services/city-events.service.ts");
  assert.ok(svc.includes("isFree: eventIsFree(row),") && svc.includes("priceLine: eventPriceLine(row),"));
  assert.ok(svc.includes("isFree: c.isFree === true,"), "the location feed row carries the stored answer");
  assert.ok(!/minPrice:\s*c\./.test(svc), "a paid amount in the city's currency is never sent as a dollar minPrice");
});

// ── the reviewer's automated checks ────────────────────────────────────────────────────────────────────────────────
const row = (over: Record<string, any> = {}) => ({
  id: "s1", title: "Gion lantern night market", city: "Kyoto", startsAt: new Date("2026-12-19T09:00:00Z"), endsAt: null as Date | null,
  venueLat: 35.0037, venueLng: 135.7786, verifyKind: "link", verifyUrl: "https://www.yasaka-jinja.or.jp/event/lantern",
  imagePath: null as string | null, imageAuthor: null as string | null, imageLicense: null as string | null, imageSource: null as string | null, ...over,
});
const checks = (over: Record<string, any> = {}, candidates: any[] = []) => eventAutomatedChecks(row(over), { now: NOW, partnerHosts: ["viator.com"], candidates });
const state = (lines: ReturnType<typeof checks>, key: string) => lines.find((l) => l.key === key)!.state;
test("K1 a sound event passes all five checks", () => {
  const lines = checks();
  assert.deepEqual(lines.map((l) => l.key), ["date", "place", "cover", "link", "duplicate"]);
  assert.ok(lines.every((l) => l.state === "met"));
  assert.equal(eventChecksBlock(lines), false);
});
test("K2 a past date, a missing or far pin, and a reseller link each block approval", () => {
  assert.equal(state(checks({ startsAt: new Date("2026-12-01T09:00:00Z") }), "date"), "missing");
  assert.equal(state(checks({ venueLat: null }), "place"), "missing");
  const far = checks({ venueLat: 34.6937, venueLng: 135.5023 }, []);
  assert.equal(state(eventAutomatedChecks(row({ venueLat: 34.6937, venueLng: 135.5023 }), { now: NOW, partnerHosts: [], candidates: [], cityRadiusKm: 20 }), "place"), "missing");
  assert.equal(state(far, "place"), "met", "inside the default radius");
  assert.equal(state(checks({ verifyUrl: "https://www.viator.com/x" }), "link"), "missing");
  for (const over of [{ startsAt: new Date("2026-12-01T09:00:00Z") }, { venueLat: null }, { verifyUrl: "https://www.viator.com/x" }]) {
    assert.equal(eventChecksBlock(checks(over)), true);
  }
});
test("K3 a cover with no credit, or from a site we do not show, is flagged and never blocks", () => {
  const noCredit = checks({ imagePath: "https://upload.wikimedia.org/a.jpg", imageAuthor: "Mika Sato" });
  assert.equal(state(noCredit, "cover"), "check");
  assert.equal(eventChecksBlock(noCredit), false);
  assert.equal(eventCoverState({ imagePath: "https://upload.wikimedia.org/a.jpg", imageAuthor: "A", imageLicense: "CC BY-SA 4.0", imageSource: "Wikimedia Commons" }), "ok");
  assert.equal(eventCoverState({ imagePath: "https://images.pexels.com/a.jpg", imageAuthor: "A", imageLicense: "Pexels", imageSource: "Pexels" }), "host_not_shown");
  assert.equal(eventCoverState({}), "none");
});
test("K4 a possible duplicate is same city, same day, and a similar title or a pin within 150 m; it only flags", () => {
  const other = { id: "c9", title: "Gion night market", city: "Kyoto", startsAt: new Date("2026-12-19T10:00:00Z"), venueLat: 35.0200, venueLng: 135.7600 };
  const lines = checks({}, [other]);
  assert.equal(state(lines, "duplicate"), "check");
  assert.equal(eventChecksBlock(lines), false);
  assert.ok(lines.find((l) => l.key === "duplicate")!.message.startsWith("Possible duplicate: Gion night market, Dec 19, 2026"));
  const nearby = { ...other, title: "Taiko evening", venueLat: 35.0040, venueLng: 135.7788 };
  assert.ok(findPossibleDuplicate(row(), [nearby], "Asia/Tokyo"));
  assert.equal(findPossibleDuplicate(row(), [{ ...nearby, venueLat: 35.02, venueLng: 135.76 }], "Asia/Tokyo"), null);
  assert.equal(findPossibleDuplicate(row(), [{ ...other, startsAt: new Date("2026-12-20T10:00:00Z") }], "Asia/Tokyo"), null, "another day");
  assert.equal(findPossibleDuplicate(row(), [{ ...other, city: "Porto" }], "Asia/Tokyo"), null, "another city");
  assert.equal(findPossibleDuplicate(row(), [{ ...other, id: "s1" }], "Asia/Tokyo"), null, "itself");
  assert.equal(titlesAreSimilar("Kyoto jazz festival", "Gion lantern night market"), false);
});
test("K5 the checks open no link and call no outside service", () => {
  const shared = read("shared/expert-local-events.ts");
  assert.ok(!/fetch\(|axios|googleapis|maps\.google/i.test(shared.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  const svc = read("server/services/expert-local-events.service.ts");
  assert.ok(!/fetch\(|axios|googleapis|nominatim/i.test(svc));
});

// ── status ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test("T1 the pill is derived; Ended comes from the end time and is not a stored status", () => {
  const base = { startsAt: new Date("2026-12-19T09:00:00Z"), endsAt: null };
  assert.equal(eventDisplayStatus({ ...base, status: "in_review" }, NOW), "in_review");
  assert.equal(eventDisplayStatus({ ...base, status: "sent_back" }, NOW), "sent_back");
  assert.equal(eventDisplayStatus({ ...base, status: "live" }, NOW), "live");
  assert.equal(eventDisplayStatus({ ...base, status: "live" }, new Date("2026-12-20T00:00:00Z")), "ended");
  assert.equal(eventDisplayStatus({ ...base, status: "withdrawn" }, new Date("2026-12-20T00:00:00Z")), "withdrawn");
  assert.equal(eventIsOpen({ ...base, status: "live" }, new Date("2026-12-20T00:00:00Z")), false);
  assert.equal(eventIsOpen({ ...base, status: "withdrawn" }, NOW), false);
});
test("T2 an edit to a live event keeps it live and waits; any other edit goes back into review", () => {
  assert.deepEqual(statusAfterEdit("live"), { status: "live", editReviewStatus: "pending" });
  assert.deepEqual(statusAfterEdit("sent_back"), { status: "in_review", editReviewStatus: null });
  assert.deepEqual(statusAfterEdit("in_review"), { status: "in_review", editReviewStatus: null });
  assert.equal(eventAwaitsReview({ status: "live", editReviewStatus: "pending" }), true);
  assert.equal(eventAwaitsReview({ status: "live", editReviewStatus: null }), false);
  assert.equal(eventAwaitsReview({ status: "sent_back", editReviewStatus: null }), false);
});

// ── an unverified event never reaches the feed ─────────────────────────────────────────────────────────────────────
const svc = read("server/services/expert-local-events.service.ts");
test("U1 creating and editing never write the feed table; approval is its one insert", () => {
  for (const name of ["createSubmission", "saveSubmissionEdit", "sendBackSubmission", "saveReviewNotes", "listMySubmissions"]) {
    assert.ok(!fn(svc, name).includes("cityEvents"), `${name} must not touch city_events`);
  }
  assert.equal(svc.split(".insert(cityEvents)").length - 1, 1);
  assert.ok(fn(svc, "approveSubmission").includes(".insert(cityEvents)"));
  assert.ok(fn(svc, "createSubmission").includes('status: "in_review"'));
  // Nothing else in the server writes an 'expert' feed row.
  assert.ok(!read("server/routes/expert-local-events.routes.ts").includes("cityEvents"));
});
test("U2 approval claims the exact version the reviewer read before anything reaches the feed", () => {
  const approve = fn(svc, "approveSubmission");
  assert.ok(approve.indexOf(".update(expertEventSubmissions)") < approve.indexOf(".insert(cityEvents)"));
  assert.ok(approve.includes("IS NOT DISTINCT FROM ${row.updatedAt}"));
  assert.ok(approve.includes("if (!claimed) return null;"));
  assert.ok(approve.includes("db.transaction("));
  assert.ok(approve.includes("target: [cityEvents.source, cityEvents.sourceId]"), "an edit updates the same feed row");
});
test("U3 the approve route needs the reviewer's tick and runs the checks again itself", () => {
  assert.equal(eventApproveBodySchema.safeParse({}).success, false);
  assert.equal(eventApproveBodySchema.safeParse({ confirmed: false }).success, false);
  assert.equal(eventApproveBodySchema.safeParse({ confirmed: true }).success, true);
  assert.equal(eventApproveBodySchema.safeParse({ confirmed: true, cityEventId: "x" }).success, false);
  const routes = read("server/routes/expert-local-events.routes.ts");
  const approve = routes.slice(routes.indexOf('router.post("/api/admin/local-events/:id/approve"'), routes.indexOf('router.post("/api/admin/local-events/:id/send-back"'));
  assert.ok(approve.indexOf("eventApproveBodySchema.safeParse") < approve.indexOf("approveSubmission("));
  assert.ok(approve.indexOf("eventChecksBlock(checks)") < approve.indexOf("approveSubmission("));
  assert.ok(approve.includes("requireEventAdmin(req, res)") && approve.includes("eventAwaitsReview(row)"));
});
test("U4 send back needs a message and never touches the feed row of a live event", () => {
  assert.equal(eventSendBackBodySchema.safeParse({ message: "  " }).success, false);
  assert.equal(eventSendBackBodySchema.safeParse({ message: "Send the organizer page." }).success, true);
  const back = fn(svc, "sendBackSubmission");
  assert.ok(back.includes('liveEdit ? { editReviewStatus: "sent_back" } : { status: "sent_back" }'));
});
test("U5 the row an approved event becomes: source expert, tagged public, checked link, no internal fields", () => {
  assert.ok((CITY_EVENT_SOURCES as readonly string[]).includes("expert"));
  const sub = {
    id: "s1", title: "Gion lantern night market", city: "Kyoto", venue: "Yasaka Shrine forecourt", venueAddress: "625 Gionmachi", venueLat: 35.0037, venueLng: 135.7786,
    neighbourhoodId: "n1", startsAt: new Date("2026-12-19T09:00:00Z"), endsAt: new Date("2026-12-20T13:00:00Z"), startTimeKnown: true,
    priceKind: "paid", priceCents: 150000, priceCurrency: "JPY", description: "Lanterns.",
    imagePath: "https://upload.wikimedia.org/a.jpg", imageAuthor: "Mika Sato", imageLicense: "CC BY-SA 4.0", imageSource: "Wikimedia Commons",
    verifyKind: "link", verifyUrl: "https://www.yasaka-jinja.or.jp/event/lantern", verifyNote: "I help run it.",
    reviewNotes: "Called the shrine.", teamMessage: "old message", authorId: "user-1", reviewedBy: "admin-1",
  };
  const v = toCityEventValues(sub, "Asia/Tokyo") as Record<string, any>;
  assert.deepEqual([v.source, v.sourceId, v.sourceClass, v.reuseClass], ["expert", "s1", "public", "link_only"]);
  assert.equal(v.officialUrl, "https://www.yasaka-jinja.or.jp/event/lantern");
  assert.equal(v.blurb, "Lanterns.");
  assert.equal(v.nights, 2);
  assert.deepEqual([v.priceKind, v.priceCents, v.priceCurrency, v.venueAddress], ["paid", 150000, "JPY", "625 Gionmachi"]);
  assert.equal(v.imageLicense, "CC BY-SA 4.0");
  for (const key of ["reviewNotes", "teamMessage", "verifyNote", "authorId", "reviewedBy", "ticketUrl"]) assert.ok(!(key in v), key);
  assert.ok(!JSON.stringify(v).includes("Called the shrine") && !JSON.stringify(v).includes("I help run it"));
  // A note leaves no link, a cover with no credit is left off, and a free event carries no amount.
  const bare = toCityEventValues({ ...sub, verifyKind: "note", imageLicense: null, priceKind: "free" }, "Asia/Tokyo") as Record<string, any>;
  assert.deepEqual([bare.officialUrl, bare.imagePath, bare.imageAuthor, bare.priceCents, bare.priceCurrency], [null, null, null, null, null]);
});

// ── a live edit leaves the live row alone ──────────────────────────────────────────────────────────────────────────
test("L1 saving an edit is one conditional statement on the submission only", () => {
  const save = fn(svc, "saveSubmissionEdit");
  assert.equal(save.split(".update(").length - 1, 1);
  assert.ok(save.includes(".update(expertEventSubmissions)") && save.includes("...statusAfterEdit(row.status)"));
  assert.ok(save.includes("eq(expertEventSubmissions.status, row.status)") && save.includes("eq(expertEventSubmissions.authorId, row.authorId)"));
  const routes = read("server/routes/expert-local-events.routes.ts");
  const patch = routes.slice(routes.indexOf('router.patch("/api/expert/local-events/:id"'), routes.indexOf('router.post("/api/expert/local-events/:id/withdraw"'));
  assert.ok(patch.includes("loadMySubmission(req.params.id, userId)") && patch.includes('res.status(404).json({ message: "Event not found" })'));
  assert.ok(patch.includes("EVENT_COPY.editWaiting"));
});
test("L2 withdrawing takes the feed row off the feed in the same transaction", () => {
  const w = fn(svc, "withdrawSubmission");
  assert.ok(w.includes("db.transaction(") && w.includes("withdrawFeedRow(tx, row.id, now)"));
  assert.ok(svc.includes("eq(cityEvents.source, EXPERT_EVENT_SOURCE), eq(cityEvents.sourceId, submissionId), isNull(cityEvents.withdrawnAt)"));
});

// ── reviewer notes and user ids stay inside ────────────────────────────────────────────────────────────────────────
test("N1 the expert's view has no reviewer notes, reviewer id or author id, and our message only while sent back", () => {
  const stored = {
    id: "s1", status: "live", editReviewStatus: null, title: "T", city: "Kyoto", venue: "V", startsAt: new Date("2026-12-19T09:00:00Z"), endsAt: null,
    reviewNotes: "INTERNAL-NOTE", reviewedBy: "admin-1", authorId: "user-1", teamMessage: "OLD-MESSAGE", cityEventId: "c1", reviewerConfirmedAt: NOW,
  };
  const view = expertSubmissionView(stored, NOW) as Record<string, any>;
  for (const key of ["reviewNotes", "reviewedBy", "authorId", "cityEventId", "reviewerConfirmedAt"]) assert.ok(!(key in view), key);
  assert.ok(!JSON.stringify(view).includes("INTERNAL-NOTE") && !JSON.stringify(view).includes("OLD-MESSAGE"));
  assert.equal(expertSubmissionView({ ...stored, status: "sent_back" }, NOW).teamMessage, "OLD-MESSAGE");
  assert.equal(expertSubmissionView({ ...stored, editReviewStatus: "sent_back" }, NOW).teamMessage, "OLD-MESSAGE");
  assert.equal(expertSubmissionView({ ...stored, editReviewStatus: "pending" }, NOW).editWaiting, true);
});
test("N2 every expert route answers through the expert view, from the session's own rows", () => {
  const routes = read("server/routes/expert-local-events.routes.ts");
  const expert = routes.slice(routes.indexOf("const router = Router();"), routes.indexOf("async function requireEventAdmin"));
  assert.ok(!expert.includes("reviewNotes") && !expert.includes("loadReviewCard") && !expert.includes("loadSubmission("));
  assert.equal(expert.split("expertSubmissionView(").length - 1, 3, "the list, the create and the edit");
  assert.ok(!/res\.(status\(\d+\)\.)?json\(\s*(row|updated|\{ event: (row|updated))/.test(expert), "a stored row is never sent as it is");
  assert.ok(!/req\.(query|body)\.(userId|authorId)/.test(routes));
  assert.equal(expert.split("getUserId(req)").length - 1, 5, "five expert routes, each reading the session");
  const admin = routes.slice(routes.indexOf("async function requireEventAdmin"));
  assert.equal(admin.split("router.").length - 1, admin.split("await requireEventAdmin(req, res)").length - 1, "every admin route checks the role");
  assert.ok(admin.split("router.").slice(1).every((r) => r.startsWith('get("/api/admin/') || r.startsWith('post("/api/admin/') || r.startsWith('put("/api/admin/')));
});
test("N3 the public credit is a name and a storefront handle, never a user id", () => {
  assert.equal(sharedByLine({ name: "Aiko Tanaka", handle: "aiko" }), "Shared by Aiko Tanaka, local expert");
  const credits = fn(svc, "loadSharedByCredits");
  assert.ok(credits.includes("out.set(f.id, { name, handle: f.handle ?? null })"));
  assert.ok(credits.includes(".select({ id: expertEventSubmissions.id, firstName: users.firstName, lastName: users.lastName, handle: users.handle })"), "no user id is selected");
  const feed = read("server/services/city-events.service.ts");
  assert.ok(feed.includes("sharedBy: (c.sourceId && credits.get(c.sourceId)) || null,"));
  assert.ok(read("server/services/event-page.service.ts").includes("sharedByCreditsFor([row])"));
});
test("N4 the cap and the city scope are read from the server's own rows", () => {
  assert.ok(fn(svc, "loadApprovedEventCities").includes('eq(localExpertForms.status, "approved")'));
  assert.ok(fn(svc, "countSentThisWeek").includes("eq(expertEventSubmissions.authorId, userId)"));
  const routes = read("server/routes/expert-local-events.routes.ts");
  const create = routes.slice(routes.indexOf('router.post("/api/expert/local-events"'), routes.indexOf('router.patch("/api/expert/local-events/:id"'));
  assert.ok(create.indexOf("loadApprovedEventCities(userId)") < create.indexOf("createSubmission("));
  assert.ok(create.includes("countSentThisWeek(userId, now)") && create.includes("isNew: true"));
  assert.ok(create.includes("createSubmission(userId, admitted.event, now)"), "the author is the session user");
});
