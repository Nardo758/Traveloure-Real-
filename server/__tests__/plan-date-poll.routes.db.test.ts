/**
 * Group date polls: owner and guest rails (migration 486; rulings Q1 to Q10).
 *
 * In-process app against the local database. Proves: one open poll per plan, owner-only rails with the one 404,
 * add up to 6 and remove only an option with no votes, guest privacy (counts always, Yes first names only with
 * the owner's switch on, never an email, a last name, or a Maybe or Can't name), the edit key, the 200-voter cap,
 * voting closed after the deadline, the booked-stop refusal on "Use these dates", the pick setting the plan's
 * dates and closing the poll, and the vote rate limit. No network.
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/plan-date-poll.routes.db.test.ts
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import crypto from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";

process.env.SESSION_COOKIE_INSECURE ??= "1";
process.env.SESSION_SECRET ??= "ci-test-secret-not-for-production";
process.env.STRIPE_SECRET_KEY ??= "sk_test_dummy";
process.env.NODE_ENV ??= "test";
delete process.env.RESEND_API_KEY;
delete process.env.RATE_LIMIT_LOOPBACK_SKIP;

const { pool, db } = await import("../db");
const { setupAuth } = await import("../replit_integrations/auth/replitAuth");
const { registerAuthRoutes } = await import("../replit_integrations/auth/routes");
const { setupEmailAuth } = await import("../replit_integrations/auth/emailAuth");
const { trips, itineraryItems, serviceBookings, userExperiences, experienceTypes, planDatePolls, planDatePollVoters } = await import("@shared/schema");
const { PLAN_SHARE_RSVP_MAX_PER_10_MIN } = await import("../infrastructure/rate-limiter");
const planShareRoutes = (await import("../routes/plan-share.routes")).default;
const planDatePollRoutes = (await import("../routes/plan-date-poll.routes")).default;

const DISPOSABLE = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const dbHost = new URL(process.env.DATABASE_URL ?? "postgres://localhost/traveloure").hostname;
if (!DISPOSABLE.has(dbHost)) throw new Error(`[plan-date-poll] refusing non-local host ${dbHost}`);

interface Hit {
  status: number;
  data: any;
  headers: http.IncomingHttpHeaders;
  setCookie?: string;
}

function request(server: http.Server, method: string, path: string, opts: { body?: object; cookie?: string; manage?: string } = {}): Promise<Hit> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    const bodyStr = opts.body ? JSON.stringify(opts.body) : undefined;
    const headers: Record<string, string | number> = {};
    if (bodyStr) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(bodyStr);
    }
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (opts.manage) headers["X-Plan-Share-Manage"] = opts.manage;
    const req = http.request({ hostname: "127.0.0.1", port: addr.port, path, method, headers }, (res) => {
      let raw = "";
      res.on("data", (c) => {
        raw += c;
      });
      res.on("end", () => {
        const setCookie = res.headers["set-cookie"]?.find((c) => c.startsWith("connect.sid"))?.split(";")[0];
        try {
          resolve({ status: res.statusCode ?? 0, data: raw ? JSON.parse(raw) : null, headers: res.headers, setCookie });
        } catch {
          resolve({ status: res.statusCode ?? 0, data: raw, headers: res.headers, setCookie });
        }
      });
    });
    req.on("error", reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

let server: http.Server;
const createdUserIds: string[] = [];
const createdTripIds: string[] = [];
const createdBookingIds: string[] = [];
const createdOccasionSlugs: string[] = [];

before(async () => {
  const app = express();
  app.use(express.json());
  await setupAuth(app);
  registerAuthRoutes(app);
  setupEmailAuth(app);
  app.use(planShareRoutes);
  app.use(planDatePollRoutes);
  app.use((_req, res) => res.status(200).type("html").send("<!doctype html><html></html>"));
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    if (createdTripIds.length) await db.delete(trips).where(inArray(trips.id, createdTripIds));
    if (createdBookingIds.length) await db.delete(serviceBookings).where(inArray(serviceBookings.id, createdBookingIds));
    if (createdOccasionSlugs.length) await db.delete(experienceTypes).where(inArray(experienceTypes.slug, createdOccasionSlugs));
    if (createdUserIds.length) {
      for (const id of createdUserIds) {
        await db.execute(sql`DELETE FROM email_outbox WHERE metadata->>'signupAccountId' = ${id}`);
      }
      const { users } = await import("@shared/models/auth");
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } catch {
    /* best effort */
  }
  await pool.end().catch(() => undefined);
});

async function signIn(label: string): Promise<{ cookie: string; userId: string }> {
  const email = `datepoll-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@traveloure-qa.test`;
  const password = `${crypto.randomBytes(9).toString("base64url")}aA1!`;
  const reg = await request(server, "POST", "/api/auth/register", { body: { email, password, firstName: "Maya", lastName: label, consent: true } });
  assert.ok(reg.status >= 200 && reg.status < 300, `register ${reg.status}`);
  const login = await request(server, "POST", "/api/auth/login", { body: { email, password } });
  assert.ok(login.setCookie, `login ${login.status}`);
  const userId = login.data?.user?.id;
  createdUserIds.push(userId);
  return { cookie: login.setCookie!, userId };
}

async function makeTrip(ownerId: string, values: Record<string, unknown> = {}): Promise<string> {
  const [row] = await db
    .insert(trips)
    .values({
      userId: ownerId,
      destination: "Kyoto, Japan",
      title: "Date poll test plan",
      startDate: "2027-04-09",
      endDate: "2027-04-12",
      datesConfirmedAt: new Date("2026-12-01T12:00:00.000Z"),
      ...values,
    } as any)
    .returning({ id: trips.id });
  createdTripIds.push(row.id);
  return row.id;
}

async function enable(cookie: string, tripId: string): Promise<string> {
  const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const url = String(res.data.url);
  return url.slice(url.lastIndexOf("/") + 1);
}

const THREE = [
  { startDate: "2027-04-09", endDate: "2027-04-12" },
  { startDate: "2027-04-16", endDate: "2027-04-19" },
  { startDate: "2027-04-09", endDate: "2027-04-10" },
];

async function startPoll(cookie: string, tripId: string, body: object = { options: THREE }): Promise<any> {
  const res = await request(server, "POST", `/api/trips/${tripId}/date-poll`, { cookie, body });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.poll;
}

function vote(token: string, body: object) {
  return request(server, "POST", `/api/plan-share/${token}/date-poll/votes`, { body });
}

describe("owner rails", () => {
  it("starts one open poll per plan, and only for the owner", async () => {
    const owner = await signIn("owner");
    const other = await signIn("other");
    const trip = await makeTrip(owner.userId);

    const anon = await request(server, "POST", `/api/trips/${trip}/date-poll`, { body: { options: THREE } });
    assert.equal(anon.status, 401);
    const foreign = await request(server, "POST", `/api/trips/${trip}/date-poll`, { cookie: other.cookie, body: { options: THREE } });
    assert.equal(foreign.status, 404, "a foreign plan is the same 404 as a missing one");
    const missing = await request(server, "GET", `/api/trips/${crypto.randomUUID()}/date-poll`, { cookie: other.cookie });
    assert.equal(missing.status, 404);
    assert.deepEqual(foreign.data, missing.data);

    const empty = await request(server, "GET", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie });
    assert.deepEqual(empty.data, { poll: null, hasBookedStop: false });

    const one = await request(server, "POST", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie, body: { options: THREE.slice(0, 1) } });
    assert.equal(one.status, 400);
    assert.equal(one.data.error, "too_few_options");
    const extra = await request(server, "POST", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie, body: { options: THREE, userId: other.userId } });
    assert.equal(extra.status, 400, "an unknown key is refused");

    const poll = await startPoll(owner.cookie, trip);
    assert.equal(poll.state, "open");
    assert.deepEqual(poll.options.map((o: any) => [o.startDate, o.endDate, o.yes]), [["2027-04-09", "2027-04-12", 0], ["2027-04-16", "2027-04-19", 0], ["2027-04-09", "2027-04-10", 0]]);
    assert.deepEqual(poll.leader, { kind: "none" });

    const second = await request(server, "POST", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie, body: { options: THREE } });
    assert.equal(second.status, 409);
    assert.equal(second.data.error, "poll_open");
    const [count] = (await db.select({ n: sql<number>`count(*)::int` }).from(planDatePolls).where(eq(planDatePolls.tripId, trip)));
    assert.equal(count.n, 1);
  });

  it("adds options up to 6, refuses a repeat, and removes only an option with no votes", async () => {
    const owner = await signIn("options");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const poll = await startPoll(owner.cookie, trip);
    const add = (body: object) => request(server, "POST", `/api/trips/${trip}/date-poll/options`, { cookie: owner.cookie, body });

    const repeat = await add(THREE[0]);
    assert.equal(repeat.status, 409);
    assert.equal(repeat.data.error, "duplicate_option");
    for (const day of ["2027-05-01", "2027-05-02", "2027-05-03"]) {
      const res = await add({ startDate: day, endDate: day, startTime: "19:00" });
      assert.equal(res.status, 201, JSON.stringify(res.data));
    }
    const seventh = await add({ startDate: "2027-05-04", endDate: "2027-05-04" });
    assert.equal(seventh.status, 409);
    assert.equal(seventh.data.error, "too_many_options");

    const voted = await vote(token, { name: "Ben", votes: [{ optionId: poll.options[0].id, answer: "yes" }] });
    assert.equal(voted.status, 201, JSON.stringify(voted.data));
    const del = (id: string) => request(server, "DELETE", `/api/trips/${trip}/date-poll/options/${id}`, { cookie: owner.cookie });
    const withVotes = await del(poll.options[0].id);
    assert.equal(withVotes.status, 409);
    assert.equal(withVotes.data.error, "option_has_votes");
    const noVotes = await del(poll.options[1].id);
    assert.equal(noVotes.status, 200, JSON.stringify(noVotes.data));
    assert.equal(noVotes.data.poll.options.length, 5);
    assert.equal((await del(crypto.randomUUID())).status, 404);
  });
});

describe("guest rails", () => {
  it("counts always; names only with the owner's switch; never an email, a last name, or a Maybe or Can't name", async () => {
    const owner = await signIn("privacy");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const poll = await startPoll(owner.cookie, trip);
    const [a, b] = poll.options.map((o: any) => o.id);

    assert.equal((await vote(token, { votes: [{ optionId: a, answer: "yes" }] })).status, 400, "a name is required");
    assert.equal((await vote(token, { name: "X", votes: [{ optionId: crypto.randomUUID(), answer: "yes" }] })).status, 400, "an option of another poll");

    const aiko = await vote(token, { name: "Aiko Tanaka", email: "aiko.private@example.com", marketingOptIn: true, votes: [{ optionId: a, answer: "yes" }, { optionId: b, answer: "no" }] });
    assert.equal(aiko.status, 201, JSON.stringify(aiko.data));
    assert.match(aiko.data.manageKey, /^[A-Za-z0-9_-]{43}$/);
    const dan = await vote(token, { name: "Dan Maybeperson", marketingOptIn: true, votes: [{ optionId: a, answer: "maybe" }, { optionId: b, answer: "yes" }] });
    assert.equal(dan.status, 201);

    const stored = await db.select().from(planDatePollVoters).where(eq(planDatePollVoters.pollId, poll.id));
    const danRow = stored.find((row) => row.name === "Dan Maybeperson")!;
    assert.equal(danRow.marketingOptIn, false, "a ticked box with no email is stored false");
    assert.equal(stored.find((row) => row.name === "Aiko Tanaka")!.marketingOptIn, true);
    assert.equal(stored.some((row) => row.manageTokenSha256 === aiko.data.manageKey), false, "only the key's hash is stored");

    const off = await request(server, "GET", `/api/plan-share/${token}/date-poll`);
    assert.equal(off.status, 200);
    assert.equal(off.headers["cache-control"], "no-store");
    assert.deepEqual(off.data.poll.options.slice(0, 2).map((o: any) => [o.yes, o.maybe, o.no]), [[1, 1, 0], [1, 0, 1]]);
    assert.equal(off.data.mine, undefined, "no key, no own answers");
    const offText = JSON.stringify(off.data);
    for (const leak of ["Aiko", "Dan", "Tanaka", "Maybeperson", "example.com", "yesNames", "manage"]) {
      assert.equal(offText.includes(leak), false, `${leak} must not reach a guest`);
    }

    const on = await request(server, "PATCH", `/api/trips/${trip}/share-link`, { cookie: owner.cookie, body: { showGoing: true } });
    assert.equal(on.status, 200);
    const named = await request(server, "GET", `/api/plan-share/${token}/date-poll`);
    assert.deepEqual(named.data.poll.options[0].yesNames, ["Aiko"]);
    assert.deepEqual(named.data.poll.options[1].yesNames, ["Dan"]);
    const namedText = JSON.stringify(named.data);
    for (const leak of ["Tanaka", "Maybeperson", "example.com", "maybeNames", "noNames"]) {
      assert.equal(namedText.includes(leak), false, `${leak} must not reach a guest`);
    }

    const results = await request(server, "GET", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie });
    assert.deepEqual(results.data.poll.options[0].maybeNames, ["Dan"]);
    assert.deepEqual(results.data.poll.options[1].noNames, ["Aiko"]);
    assert.equal(JSON.stringify(results.data).includes("example.com"), false, "the owner's results carry no email");
    assert.equal(results.data.poll.voterCount, 2);

    // The edit key: the guest reads and changes their own votes; a wrong key is the 404.
    const mine = await request(server, "GET", `/api/plan-share/${token}/date-poll`, { manage: aiko.data.manageKey });
    assert.equal(mine.data.mine.name, "Aiko Tanaka");
    assert.equal(mine.data.mine.votes.length, 2);
    const put = (manage: string | undefined, body: object) => request(server, "PUT", `/api/plan-share/${token}/date-poll/votes`, { manage, body });
    const body = { name: "Aiko T", votes: [{ optionId: a, answer: "no" }] };
    assert.equal((await put(undefined, body)).status, 404);
    assert.equal((await put(crypto.randomBytes(32).toString("base64url"), body)).status, 404);
    const changed = await put(aiko.data.manageKey, body);
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    assert.deepEqual(changed.data.poll.options.slice(0, 2).map((o: any) => [o.yes, o.maybe, o.no]), [[0, 1, 1], [1, 0, 0]]);
    assert.equal(changed.data.poll.voterCount, 2, "an update is not a second voter");
    assert.deepEqual(changed.data.mine.votes, [{ optionId: a, answer: "no" }]);
    assert.equal((await db.select().from(planDatePollVoters).where(eq(planDatePollVoters.pollId, poll.id))).length, 2);

    // An unknown link is the share page's 404.
    assert.equal((await request(server, "GET", `/api/plan-share/${crypto.randomBytes(32).toString("base64url")}/date-poll`)).status, 404);
  });

  it("stops at 200 voters, and at the deadline", async () => {
    const owner = await signIn("cap");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const poll = await startPoll(owner.cookie, trip);
    await db.insert(planDatePollVoters).values(
      Array.from({ length: 200 }, (_, i) => ({
        pollId: poll.id,
        name: `Guest ${i}`,
        manageTokenSha256: crypto.createHash("sha256").update(`cap-${poll.id}-${i}`).digest("hex"),
      })),
    );
    const full = await vote(token, { name: "Late", votes: [{ optionId: poll.options[0].id, answer: "yes" }] });
    assert.equal(full.status, 409);
    assert.equal(full.data.error, "voter_cap");
    assert.equal((await db.select().from(planDatePollVoters).where(eq(planDatePollVoters.pollId, poll.id))).length, 200);

    const trip2 = await makeTrip(owner.userId);
    const token2 = await enable(owner.cookie, trip2);
    const poll2 = await startPoll(owner.cookie, trip2, { options: THREE, closesAt: new Date(Date.now() + 60_000).toISOString() });
    await db.update(planDatePolls).set({ closesAt: new Date(Date.now() - 1000) }).where(eq(planDatePolls.id, poll2.id));
    const late = await vote(token2, { name: "Late", votes: [{ optionId: poll2.options[0].id, answer: "yes" }] });
    assert.equal(late.status, 409);
    assert.equal(late.data.error, "voting_closed");
    const read = await request(server, "GET", `/api/plan-share/${token2}/date-poll`);
    assert.equal(read.data.poll.state, "voting_closed");
    const past = await request(server, "POST", `/api/trips/${await makeTrip(owner.userId)}/date-poll`, { cookie: owner.cookie, body: { options: THREE, closesAt: "2020-01-01T00:00:00Z" } });
    assert.equal(past.status, 400);
  });
});

describe("use these dates", () => {
  it("refuses an option that would move a booked stop, naming it, and leaves the poll open and the dates unchanged", async () => {
    const owner = await signIn("booked");
    const trip = await makeTrip(owner.userId);
    const [booking] = await db.insert(serviceBookings).values({ travelerId: owner.userId, status: "confirmed", totalAmount: "50.00" } as any).returning({ id: serviceBookings.id });
    createdBookingIds.push(booking.id);
    await db.insert(itineraryItems).values([
      { tripId: trip, title: "Tea ceremony", itemType: "activity", dayNumber: 2, bookingId: booking.id },
      { tripId: trip, title: "Sake tour", itemType: "activity", dayNumber: 4 },
    ] as any);
    const poll = await startPoll(owner.cookie, trip);

    const results = await request(server, "GET", `/api/trips/${trip}/date-poll`, { cookie: owner.cookie });
    assert.equal(results.data.hasBookedStop, true);
    assert.equal(results.data.poll.options[0].blocked, null, "the plan's own dates move nothing");
    assert.equal(results.data.poll.options[1].blocked.title, "Tea ceremony");
    assert.equal(results.data.poll.options[2].blocked, null);
    assert.equal(results.data.poll.options[2].movedStops, 1);

    const pick = (cookie: string | undefined, optionId: string) => request(server, "POST", `/api/trips/${trip}/date-poll/pick`, { cookie, body: { optionId } });
    assert.equal((await pick(undefined, poll.options[1].id)).status, 401);
    const refused = await pick(owner.cookie, poll.options[1].id);
    assert.equal(refused.status, 409);
    assert.equal(refused.data.error, "booked_stop");
    assert.equal(refused.data.message, "Tea ceremony is booked for Sat \u00B7 10 Apr. Change the booking before you pick these dates.");
    assert.deepEqual(refused.data.blocked.map((b: any) => b.title), ["Tea ceremony"]);
    const [row] = await db.select().from(trips).where(eq(trips.id, trip));
    assert.equal(String(row.startDate).slice(0, 10), "2027-04-09");
    assert.equal(String(row.endDate).slice(0, 10), "2027-04-12");
    const [open] = await db.select().from(planDatePolls).where(eq(planDatePolls.id, poll.id));
    assert.equal(open.closedAt, null);
    assert.equal(open.pickedOptionId, null);

    assert.equal((await pick(owner.cookie, crypto.randomUUID())).status, 404);

    // A shorter window from the same first day keeps the booked stop: it is picked, and the unbooked stop on a
    // dropped day moves to Ideas.
    const ok = await pick(owner.cookie, poll.options[2].id);
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual([ok.data.startDate, ok.data.endDate], ["2027-04-09", "2027-04-10"]);
    assert.deepEqual(ok.data.movedStops.map((s: any) => s.title), ["Sake tour"]);
    assert.equal(ok.data.poll.state, "closed");
    assert.equal(ok.data.poll.picked.optionId, poll.options[2].id);
    const [after] = await db.select().from(trips).where(eq(trips.id, trip));
    assert.equal(String(after.endDate).slice(0, 10), "2027-04-10");
    const items = await db.select().from(itineraryItems).where(eq(itineraryItems.tripId, trip));
    assert.equal(items.find((i) => i.title === "Sake tour")!.dayNumber, null);
    assert.equal(items.find((i) => i.title === "Tea ceremony")!.dayNumber, 2);

    // A second pick finds no open poll.
    assert.equal((await pick(owner.cookie, poll.options[0].id)).status, 404);
  });

  it("sets unchosen dates as chosen, closes the poll for guests, offers the time to a one-event plan, and frees the plan for a new poll", async () => {
    const owner = await signIn("pick");
    const slug = `datepoll-occ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [occasion] = await db.insert(experienceTypes).values({ name: `Poll ${slug}`, slug } as any).returning({ id: experienceTypes.id });
    createdOccasionSlugs.push(slug);
    const trip = await makeTrip(owner.userId, { datesConfirmedAt: null, startDate: "2027-04-10", endDate: "2027-04-10" });
    const [event] = await db.insert(userExperiences).values({ userId: owner.userId, experienceTypeId: occasion.id, tripId: trip, title: "Dinner" } as any).returning({ id: userExperiences.id });
    const poll = await startPoll(owner.cookie, trip, {
      options: [
        { startDate: "2027-04-09", endDate: "2027-04-09", startTime: "19:00" },
        { startDate: "2027-04-17", endDate: "2027-04-17" },
      ],
    });
    const token = await enable(owner.cookie, trip);
    const ben = await vote(token, { name: "Ben", votes: [{ optionId: poll.options[0].id, answer: "yes" }] });
    assert.equal(ben.status, 201, JSON.stringify(ben.data));
    assert.deepEqual(ben.data.poll.leader, { kind: "leader", optionId: poll.options[0].id });

    const picked = await request(server, "POST", `/api/trips/${trip}/date-poll/pick`, { cookie: owner.cookie, body: { optionId: poll.options[0].id } });
    assert.equal(picked.status, 200, JSON.stringify(picked.data));
    assert.deepEqual(picked.data.eventTimeOffer, { experienceId: event.id, startTime: "19:00" });
    const [row] = await db.select().from(trips).where(eq(trips.id, trip));
    assert.equal(String(row.startDate).slice(0, 10), "2027-04-09");
    assert.ok(row.datesConfirmedAt, "the trip's own writer stamped the dates as chosen");
    const [eventRow] = await db.select().from(userExperiences).where(eq(userExperiences.id, event.id));
    assert.equal(eventRow.startTime, null, "the time is offered, never written by the pick");

    const guest = await request(server, "GET", `/api/plan-share/${token}/date-poll`, { manage: ben.data.manageKey });
    assert.equal(guest.data.poll.state, "closed");
    assert.deepEqual(guest.data.poll.picked, { optionId: poll.options[0].id, startDate: "2027-04-09", endDate: "2027-04-09", startTime: "19:00", yes: 1 });
    const late = await vote(token, { name: "Late", votes: [{ optionId: poll.options[0].id, answer: "yes" }] });
    assert.equal(late.status, 404, "no open poll to vote on");
    const edit = await request(server, "PUT", `/api/plan-share/${token}/date-poll/votes`, { manage: ben.data.manageKey, body: { name: "Ben", votes: [{ optionId: poll.options[0].id, answer: "no" }] } });
    assert.equal(edit.status, 404);

    // Q6: a plan with chosen dates can be polled again; closing without a pick leaves its dates alone.
    const again = await startPoll(owner.cookie, trip);
    const closed = await request(server, "POST", `/api/trips/${trip}/date-poll/close`, { cookie: owner.cookie, body: {} });
    assert.equal(closed.status, 200);
    assert.equal(closed.data.poll.id, again.id);
    assert.equal(closed.data.poll.picked, null);
    assert.equal((await request(server, "POST", `/api/trips/${trip}/date-poll/close`, { cookie: owner.cookie, body: {} })).status, 404);
    const [unchanged] = await db.select().from(trips).where(eq(trips.id, trip));
    assert.equal(String(unchanged.startDate).slice(0, 10), "2027-04-09");
  });
});

describe("rate limit", () => {
  it("a guest's votes on one link share the reply rail's numbers, in a bucket of their own", async () => {
    const owner = await signIn("limit");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    await startPoll(owner.cookie, trip);
    let last = 0;
    for (let i = 0; i <= PLAN_SHARE_RSVP_MAX_PER_10_MIN; i += 1) {
      last = (await vote(token, { name: "" })).status;
      if (i < PLAN_SHARE_RSVP_MAX_PER_10_MIN) assert.equal(last, 400, `request ${i + 1} reaches the handler`);
    }
    assert.equal(last, 429);
    // A reply on the same link is not spent by votes.
    const reply = await request(server, "POST", `/api/plan-share/${token}/rsvp`, { body: { name: "Ben", status: "going" } });
    assert.equal(reply.status, 201, JSON.stringify(reply.data));
  });
});
