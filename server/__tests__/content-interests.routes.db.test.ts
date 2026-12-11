/**
 * "Interested" on feed events: the rails (migration 488; rulings Q1 to Q10).
 *
 * In-process app against the local database. Proves: the mark is signed-in only and idempotent, a partner event
 * can be marked with no partner call, an unknown event is a 404, `saved_items` is never written, the total is null
 * below the threshold and the real number at it (including an admin override), the viewer's own mark always shows,
 * and "on your plans" names only opted-in accounts that share a plan with the viewer, by first name. No network.
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/content-interests.routes.db.test.ts
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import crypto from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";

process.env.SESSION_COOKIE_INSECURE ??= "1";
process.env.SESSION_SECRET ??= "ci-test-secret-not-for-production";
process.env.STRIPE_SECRET_KEY ??= "sk_test_dummy";
process.env.NODE_ENV ??= "test";
delete process.env.RESEND_API_KEY;

const { pool, db } = await import("../db");
const { setupAuth } = await import("../replit_integrations/auth/replitAuth");
const { registerAuthRoutes } = await import("../replit_integrations/auth/routes");
const { setupEmailAuth } = await import("../replit_integrations/auth/emailAuth");
const { trips, tripCollaborators, tripParticipants, cityEvents, feverEventCache, contentInterests, savedItems, platformSettingsTable } = await import("@shared/schema");
const { users } = await import("@shared/models/auth");
const { INTEREST_MIN_COUNT_SETTING } = await import("@shared/content-interests");
const contentInterestsRoutes = (await import("../routes/content-interests.routes")).default;
const storefrontRoutes = (await import("../routes/storefront.routes")).default;

const DISPOSABLE = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const dbHost = new URL(process.env.DATABASE_URL ?? "postgres://localhost/traveloure").hostname;
if (!DISPOSABLE.has(dbHost)) throw new Error(`[content-interests] refusing non-local host ${dbHost}`);

interface Hit {
  status: number;
  data: any;
  raw: string;
  setCookie?: string;
}

function request(server: http.Server, method: string, path: string, opts: { body?: object; cookie?: string } = {}): Promise<Hit> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    const bodyStr = opts.body ? JSON.stringify(opts.body) : undefined;
    const headers: Record<string, string | number> = {};
    if (bodyStr) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(bodyStr);
    }
    if (opts.cookie) headers.Cookie = opts.cookie;
    const req = http.request({ hostname: "127.0.0.1", port: addr.port, path, method, headers }, (res) => {
      let raw = "";
      res.on("data", (c) => {
        raw += c;
      });
      res.on("end", () => {
        const setCookie = res.headers["set-cookie"]?.find((c) => c.startsWith("connect.sid"))?.split(";")[0];
        let data: any = raw;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch {
          /* not JSON */
        }
        resolve({ status: res.statusCode ?? 0, data, raw, setCookie });
      });
    });
    req.on("error", reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

let server: http.Server;
const run = crypto.randomBytes(4).toString("hex");
const OWN = `ci-own-${run}`;
const OWN_QUIET = `ci-quiet-${run}`;
const WITHDRAWN = `ci-withdrawn-${run}`;
const PARTNER = `ci${run}77`;
const createdUserIds: string[] = [];
const createdTripIds: string[] = [];
let priorThreshold: string | null | undefined;

async function setThreshold(value: string | null): Promise<void> {
  await db.delete(platformSettingsTable).where(eq(platformSettingsTable.settingKey, INTEREST_MIN_COUNT_SETTING));
  if (value !== null) await db.insert(platformSettingsTable).values({ settingKey: INTEREST_MIN_COUNT_SETTING, settingValue: value });
}

before(async () => {
  const app = express();
  app.use(express.json());
  await setupAuth(app);
  registerAuthRoutes(app);
  setupEmailAuth(app);
  app.use(contentInterestsRoutes);
  app.use(storefrontRoutes);
  app.use((_req, res) => res.status(200).type("html").send("<!doctype html><html></html>"));
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const [setting] = await db.select().from(platformSettingsTable).where(eq(platformSettingsTable.settingKey, INTEREST_MIN_COUNT_SETTING)).limit(1);
  priorThreshold = setting ? setting.settingValue : null;
  await setThreshold(null);
  const event = (sourceId: string, extra: Record<string, unknown> = {}) => ({
    source: "manual",
    sourceId,
    title: `Interest test ${sourceId}`,
    city: "Kyoto",
    venue: "Test venue",
    startsAt: new Date("2027-04-10T09:00:00.000Z"),
    nights: 1,
    ...extra,
  });
  await db.insert(cityEvents).values([event(OWN), event(OWN_QUIET), event(WITHDRAWN, { withdrawnAt: new Date() })] as any);
  await db.insert(feverEventCache).values({
    eventId: PARTNER,
    title: "Interest test partner event",
    category: "music",
    city: "Kyoto",
    cityCode: "KYO",
    country: "Japan",
    bookingUrl: "https://example.org/partner-event",
    expiresAt: new Date("2030-01-01T00:00:00.000Z"),
  } as any);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    await db.delete(contentInterests).where(inArray(contentInterests.contentId, [OWN, OWN_QUIET, WITHDRAWN, PARTNER]));
    await db.delete(cityEvents).where(inArray(cityEvents.sourceId, [OWN, OWN_QUIET, WITHDRAWN]));
    await db.delete(feverEventCache).where(eq(feverEventCache.eventId, PARTNER));
    if (createdTripIds.length) await db.delete(trips).where(inArray(trips.id, createdTripIds));
    if (createdUserIds.length) {
      for (const id of createdUserIds) await db.execute(sql`DELETE FROM email_outbox WHERE metadata->>'signupAccountId' = ${id}`);
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await setThreshold(priorThreshold ?? null);
  } catch {
    /* best effort */
  }
  await pool.end().catch(() => undefined);
});

async function signIn(firstName: string, lastName = "Okafor"): Promise<{ cookie: string; userId: string }> {
  const email = `interest-${firstName.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@traveloure-qa.test`;
  const password = `${crypto.randomBytes(9).toString("base64url")}aA1!`;
  const reg = await request(server, "POST", "/api/auth/register", { body: { email, password, firstName, lastName, consent: true } });
  assert.ok(reg.status >= 200 && reg.status < 300, `register ${reg.status}`);
  const login = await request(server, "POST", "/api/auth/login", { body: { email, password } });
  assert.ok(login.setCookie, `login ${login.status}`);
  const userId = login.data?.user?.id;
  createdUserIds.push(userId);
  return { cookie: login.setCookie!, userId };
}

/** People who only need to exist and have marked something: rows, no sign-in. */
async function fillerMarks(n: number, contentType: string, contentId: string): Promise<void> {
  for (let i = 0; i < n; i++) {
    const id = crypto.randomUUID();
    await db.insert(users).values({ id, email: `interest-filler-${run}-${id.slice(0, 8)}@traveloure-qa.test`, firstName: "Filler", lastName: "Person" } as any);
    createdUserIds.push(id);
    await db.insert(contentInterests).values({ userId: id, contentType, contentId });
  }
}

async function makeTrip(ownerId: string): Promise<string> {
  const [row] = await db
    .insert(trips)
    .values({ userId: ownerId, destination: "Kyoto, Japan", title: "Interest test plan", startDate: "2027-04-09", endDate: "2027-04-12" } as any)
    .returning({ id: trips.id });
  createdTripIds.push(row.id);
  return row.id;
}

const summary = async (items: string, cookie?: string) => {
  const res = await request(server, "GET", `/api/interests/summary?items=${encodeURIComponent(items)}`, { cookie });
  assert.equal(res.status, 200, res.raw);
  return res;
};
const count = async (contentId: string) =>
  Number((await db.execute(sql`SELECT count(*)::int AS n FROM content_interests WHERE content_id = ${contentId}`)).rows[0].n);

describe("marking", () => {
  it("needs a session, takes only the event's name, and refuses an event we do not hold", async () => {
    const anon = await request(server, "POST", "/api/interests", { body: { contentType: "city_event", contentId: OWN } });
    assert.equal(anon.status, 401);
    const me = await signIn("Marker");
    const extra = await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "city_event", contentId: OWN, userId: "someone-else" } });
    assert.equal(extra.status, 400);
    const place = await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "gem", contentId: "g1" } });
    assert.equal(place.status, 400);
    const unknown = await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "city_event", contentId: `nope-${run}` } });
    assert.equal(unknown.status, 404);
    const withdrawn = await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "city_event", contentId: WITHDRAWN } });
    assert.equal(withdrawn.status, 404);
    assert.equal(await count(OWN), 0);
  });

  it("is idempotent per person and event, both ways, and never writes a saved item", async () => {
    const me = await signIn("Repeat");
    const body = { contentType: "city_event", contentId: OWN, city: "Kyoto" };
    const first = await request(server, "POST", "/api/interests", { cookie: me.cookie, body });
    assert.equal(first.status, 201);
    assert.deepEqual(first.data, { interested: true });
    const again = await request(server, "POST", "/api/interests", { cookie: me.cookie, body });
    assert.equal(again.status, 200);
    const both = await Promise.all([request(server, "POST", "/api/interests", { cookie: me.cookie, body }), request(server, "POST", "/api/interests", { cookie: me.cookie, body })]);
    assert.deepEqual(both.map((r) => r.status), [200, 200]);
    const rows = await db.select().from(contentInterests).where(and(eq(contentInterests.userId, me.userId), eq(contentInterests.contentId, OWN)));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cityKey, "kyoto");
    assert.equal((await db.select().from(savedItems).where(eq(savedItems.userId, me.userId))).length, 0);

    const off = await request(server, "DELETE", `/api/interests/city_event/${OWN}`, { cookie: me.cookie });
    assert.equal(off.status, 200);
    assert.deepEqual(off.data, { interested: false });
    const offAgain = await request(server, "DELETE", `/api/interests/city_event/${OWN}`, { cookie: me.cookie });
    assert.equal(offAgain.status, 200);
    assert.equal(await count(OWN), 0);
    assert.equal((await request(server, "DELETE", `/api/interests/city_event/${OWN}`)).status, 401);
    assert.equal((await request(server, "DELETE", `/api/interests/gem/${OWN}`, { cookie: me.cookie })).status, 400);
  });

  it("a partner event can be marked, held only in our own table", async () => {
    const me = await signIn("Partner");
    const res = await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "event", contentId: PARTNER } });
    assert.equal(res.status, 201);
    const read = await summary(`event:${PARTNER}`, me.cookie);
    assert.deepEqual(read.data.items, [{ contentType: "event", contentId: PARTNER, total: null, mine: true, onYourPlans: null }]);
    const src = (await import("node:fs")).readFileSync("server/services/content-interests.service.ts", "utf8");
    assert.doesNotMatch(src, /fetch\(|axios|fever\.service|savedItems/);
    await request(server, "DELETE", `/api/interests/event/${PARTNER}`, { cookie: me.cookie });
  });
});

describe("the total", () => {
  it("is null below 5 and the real number at 5, signed in or out, with the viewer's own mark always shown", async () => {
    const me = await signIn("Counter");
    await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "city_event", contentId: OWN } });
    await fillerMarks(3, "city_event", OWN);
    let mine = await summary(`city_event:${OWN},city_event:${OWN_QUIET}`, me.cookie);
    assert.deepEqual(mine.data.items, [
      { contentType: "city_event", contentId: OWN, total: null, mine: true, onYourPlans: null },
      { contentType: "city_event", contentId: OWN_QUIET, total: null, mine: false, onYourPlans: null },
    ]);
    let anon = await summary(`city_event:${OWN}`);
    assert.deepEqual(anon.data.items, [{ contentType: "city_event", contentId: OWN, total: null, mine: false, onYourPlans: null }]);

    await fillerMarks(1, "city_event", OWN);
    mine = await summary(`city_event:${OWN}`, me.cookie);
    assert.equal(mine.data.items[0].total, 5);
    assert.equal(mine.data.items[0].mine, true);
    anon = await summary(`city_event:${OWN}`);
    assert.equal(anon.data.items[0].total, 5);
    assert.equal(anon.data.items[0].mine, false);
  });

  it("follows the admin's setting, and a setting that is not a number falls back to 5", async () => {
    await setThreshold("8");
    assert.equal((await summary(`city_event:${OWN}`)).data.items[0].total, null);
    await setThreshold("2");
    assert.equal((await summary(`city_event:${OWN}`)).data.items[0].total, 5);
    await setThreshold("lots");
    assert.equal((await summary(`city_event:${OWN}`)).data.items[0].total, 5);
    await setThreshold(null);
  });

  it("an empty or unreadable list is an empty answer, and no user id rides the query", async () => {
    assert.deepEqual((await summary("")).data, { items: [] });
    assert.deepEqual((await summary("gem:g1,nonsense")).data, { items: [] });
    const me = await signIn("Query");
    await request(server, "POST", "/api/interests", { cookie: me.cookie, body: { contentType: "city_event", contentId: OWN_QUIET } });
    const spoof = await request(server, "GET", `/api/interests/summary?items=city_event:${OWN_QUIET}&userId=${me.userId}&viewerId=${me.userId}`);
    assert.equal(spoof.data.items[0].mine, false);
    await request(server, "DELETE", `/api/interests/city_event/${OWN_QUIET}`, { cookie: me.cookie });
  });
});

describe("on your plans", () => {
  it("names only opted-in accounts that share a plan with the viewer, by first name, and leaks nothing else", async () => {
    const viewer = await signIn("Viewer");
    const maya = await signIn("Maya", "Okafor-Lindqvist");
    const sam = await signIn("Sam", "Castellanos");
    const quinn = await signIn("Quinn", "Abernathy");
    const zed = await signIn("Zed", "Vasquez");
    const expert = await signIn("Expert", "Montgomery");

    // Viewer owns a plan; Maya and the expert collaborate on it, Quinn travels on it. Sam owns a plan the viewer travels on.
    const mine = await makeTrip(viewer.userId);
    await db.insert(tripCollaborators).values([
      { tripId: mine, userId: maya.userId, role: "friend" },
      { tripId: mine, userId: expert.userId, role: "expert" },
    ] as any);
    await db.insert(tripParticipants).values({ tripId: mine, userId: quinn.userId, name: "Quinn Abernathy", email: "quinn-private@example.org" } as any);
    // A share-link style guest: a participant row with no account.
    await db.insert(tripParticipants).values({ tripId: mine, userId: null, name: "Guest Without Account", email: "guest@example.org" } as any);
    const sams = await makeTrip(sam.userId);
    await db.insert(tripParticipants).values({ tripId: sams, userId: viewer.userId, name: "Viewer" } as any);

    for (const who of [maya, sam, quinn, zed, expert]) {
      const res = await request(server, "POST", "/api/interests", { cookie: who.cookie, body: { contentType: "city_event", contentId: OWN_QUIET } });
      assert.equal(res.status, 201);
    }
    const read = () => summary(`city_event:${OWN_QUIET}`, viewer.cookie);

    // Nobody has opted in: nothing is drawn, though four people on or near the viewer's plans marked it.
    assert.equal((await read()).data.items[0].onYourPlans, null);

    // The opt-in rides the existing preferences rail; absent is off.
    const prefs = await request(server, "GET", "/api/me/preferences", { cookie: maya.cookie });
    assert.notEqual(prefs.data.showInterestsToPlans, true);
    for (const who of [maya, zed, expert]) {
      const on = await request(server, "PATCH", "/api/me/preferences", { cookie: who.cookie, body: { showInterestsToPlans: true } });
      assert.equal(on.status, 200, on.raw);
    }
    assert.equal((await request(server, "GET", "/api/me/preferences", { cookie: maya.cookie })).data.showInterestsToPlans, true);
    assert.equal((await request(server, "PATCH", "/api/me/preferences", { cookie: sam.cookie, body: { showInterestsToPlans: "yes" } })).status, 400);

    // Maya opted in and is on the viewer's plan. Zed opted in but shares no plan. The expert is not a co-traveler.
    let got = await read();
    assert.deepEqual(got.data.items[0].onYourPlans, { count: 1, firstNames: ["Maya"], popular: false });

    await request(server, "PATCH", "/api/me/preferences", { cookie: sam.cookie, body: { showInterestsToPlans: true } });
    got = await read();
    assert.deepEqual(got.data.items[0], { contentType: "city_event", contentId: OWN_QUIET, total: 5, mine: false, onYourPlans: { count: 2, firstNames: ["Maya", "Sam"], popular: true } });

    // Nothing private rides the answer: no last name, email, user id, or anyone who did not opt in.
    for (const secret of ["Okafor", "Lindqvist", "Castellanos", "Abernathy", "Quinn", "Zed", "Expert", "Guest", "@", maya.userId, sam.userId, quinn.userId, viewer.userId, mine, sams]) {
      assert.equal(got.raw.includes(secret), false, secret);
    }

    // Signed out, and for a stranger, the same event shows the total and no names.
    assert.equal((await summary(`city_event:${OWN_QUIET}`)).data.items[0].onYourPlans, null);
    assert.equal((await summary(`city_event:${OWN_QUIET}`, zed.cookie)).data.items[0].onYourPlans, null);

    // Turning the switch off, or taking the mark back, removes the name at once.
    await request(server, "PATCH", "/api/me/preferences", { cookie: maya.cookie, body: { showInterestsToPlans: false } });
    assert.deepEqual((await read()).data.items[0].onYourPlans, { count: 1, firstNames: ["Sam"], popular: false });
    await request(server, "DELETE", `/api/interests/city_event/${OWN_QUIET}`, { cookie: sam.cookie });
    got = await read();
    assert.equal(got.data.items[0].onYourPlans, null);
    assert.equal(got.data.items[0].total, null);
  });
});
