/**
 * Share-link rail (ledger `2026-12-08-plan-share-rsvp`, Batch 1 items A2 and A3).
 *
 * The app is mounted in-process (the `r3-trips-list-own.http.test.ts` self-boot pattern), so this
 * suite needs no dev server. A2 proves the owner contract: session-only, owner tier first, one live
 * link per plan, reset kills the old token, off then on mints a new one, and the three D11 refusals
 * (hidden occasion, ready-made authoring trip, unclaimed guest plan) answer the same 404 as a missing
 * plan. A3 proves the public read: the three privacy headers, the identical 404 for every refusal,
 * the field-by-field payload (first name only, private stops counted not named, no price/address/
 * trip id/token), and the IP+token limiter including its redacted block log.
 *
 * Run: npx tsx --test server/routes/__tests__/plan-share.routes.test.ts
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";

process.env.SESSION_COOKIE_INSECURE ??= "1";
process.env.SESSION_SECRET ??= "ci-test-secret-not-for-production";
process.env.STRIPE_SECRET_KEY ??= "sk_test_dummy";
process.env.NODE_ENV ??= "test";
delete process.env.RESEND_API_KEY;
delete process.env.RATE_LIMIT_LOOPBACK_SKIP;

const { pool, db } = await import("../../db");
const { setupAuth } = await import("../../replit_integrations/auth/replitAuth");
const { registerAuthRoutes } = await import("../../replit_integrations/auth/routes");
const { setupEmailAuth } = await import("../../replit_integrations/auth/emailAuth");
const { planShareLinks, planShareRsvps, planShareRsvpEvents, trips, experienceTypes, funnelEvents, itineraryItems, userExperiences, users } = await import("@shared/schema");
const { logger } = await import("../../infrastructure/logger");
const { FORBIDDEN_PUBLIC_KEYS, mintPlanShareToken } = await import("@shared/plan-share");
const { collectKeysWithValues } = await import("@shared/share-projection");
const planShareRoutes = (await import("../plan-share.routes")).default;

const DISPOSABLE = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const dbHost = new URL(process.env.DATABASE_URL ?? "postgres://localhost/traveloure").hostname;
if (!DISPOSABLE.has(dbHost)) {
  throw new Error(`[plan-share-routes] refusing to write fixtures on non-local host ${dbHost}`);
}

interface Hit {
  status: number;
  data: any;
  headers: http.IncomingHttpHeaders;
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
        const rawSet = res.headers["set-cookie"];
        const setCookie = rawSet?.find((c) => c.startsWith("connect.sid"))?.split(";")[0];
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
const createdOccasionSlugs: string[] = [];

before(async () => {
  const app = express();
  app.use(express.json());
  await setupAuth(app);
  registerAuthRoutes(app);
  setupEmailAuth(app);
  app.use(planShareRoutes);
  // The SPA catch-all stand-in: proves `/plan-share/:token` sets its headers and then falls through.
  app.use((_req, res) => res.status(200).type("html").send("<!doctype html><html><body>spa</body></html>"));
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    if (createdTripIds.length) await db.delete(trips).where(inArray(trips.id, createdTripIds));
    if (createdOccasionSlugs.length) await db.delete(experienceTypes).where(inArray(experienceTypes.slug, createdOccasionSlugs));
    if (createdUserIds.length) {
      for (const id of createdUserIds) {
        await db.execute(sql`DELETE FROM email_outbox WHERE metadata->>'signupAccountId' = ${id}`);
        await db.execute(sql`DELETE FROM email_verification_tokens WHERE user_id = ${id}`);
      }
      const { users } = await import("@shared/models/auth");
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } catch {
    // Cleanup is best effort; a leaked fixture never changes an assertion above.
  }
  await pool.end().catch(() => undefined);
});

async function signIn(label: string): Promise<{ cookie: string; userId: string; email: string }> {
  const email = `planshare-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@traveloure-qa.test`;
  const password = "TestPass123!";
  const reg = await request(server, "POST", "/api/auth/register", {
    body: { email, password, firstName: "Plan", lastName: label, consent: true },
  });
  assert.ok(reg.status >= 200 && reg.status < 300, `register failed (${reg.status}): ${JSON.stringify(reg.data)}`);
  const login = await request(server, "POST", "/api/auth/login", { body: { email, password } });
  assert.ok(login.setCookie, `sign-in must set a session cookie (${login.status}): ${JSON.stringify(login.data)}`);
  const userId = login.data?.user?.id;
  assert.ok(userId, `sign-in must name the user (${JSON.stringify(login.data)})`);
  createdUserIds.push(userId);
  return { cookie: login.setCookie!, userId, email };
}

async function makeTrip(values: Record<string, unknown>): Promise<string> {
  const [row] = await db
    .insert(trips)
    .values({
      destination: "Kyoto, Japan",
      title: "Share test plan",
      startDate: "2027-04-01",
      endDate: "2027-04-03",
      datesConfirmedAt: new Date("2026-12-01T12:00:00.000Z"),
      ...values,
    } as any)
    .returning({ id: trips.id });
  createdTripIds.push(row.id);
  return row.id;
}

function tokenOf(url: unknown): string {
  assert.equal(typeof url, "string", `expected a URL, got ${JSON.stringify(url)}`);
  const value = String(url);
  const token = value.slice(value.lastIndexOf("/") + 1);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/, `token is not 43 base64url chars: ${token}`);
  return token;
}

async function makeItem(tripId: string, values: Record<string, unknown>): Promise<string> {
  const [row] = await db
    .insert(itineraryItems)
    .values({ tripId, title: "A stop", itemType: "activity", ...values } as any)
    .returning({ id: itineraryItems.id });
  return row.id;
}

async function makeExperienceType(defaultVisibility: "shown" | "hidden"): Promise<{ id: string; slug: string }> {
  const slug = `plan-share-${defaultVisibility}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await db
    .insert(experienceTypes)
    .values({ name: `Plan share ${slug}`, slug, defaultVisibility })
    .returning({ id: experienceTypes.id });
  createdOccasionSlugs.push(slug);
  return { id: row.id, slug };
}

async function makeEvent(ownerId: string, experienceTypeId: string, tripId: string, values: Record<string, unknown> = {}): Promise<string> {
  const [row] = await db
    .insert(userExperiences)
    .values({
      userId: ownerId,
      experienceTypeId,
      tripId,
      title: "A plan event",
      eventDate: "2027-04-02",
      startTime: "14:00",
      location: "Venue Name",
      ...values,
    } as any)
    .returning({ id: userExperiences.id });
  return row.id;
}

async function insertLinkFixture(tripId: string, createdAt = new Date()): Promise<string> {
  const token = mintPlanShareToken();
  await db.insert(planShareLinks).values({ tripId, token, createdAt } as any);
  return token;
}

async function enableLink(ownerCookie: string, tripId: string): Promise<{ token: string; status: number; data: any }> {
  const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: ownerCookie });
  return { token: res.status < 300 && res.data?.url ? tokenOf(res.data.url) : "", status: res.status, data: res.data };
}

/** A link minted for an already-expired plan reports no URL (it is not a live grant), so read its token. */
async function liveTokenFromDb(tripId: string): Promise<string> {
  const [row] = await db
    .select({ token: planShareLinks.token })
    .from(planShareLinks)
    .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)))
    .limit(1);
  assert.ok(row?.token, "expected a minted link row");
  return row!.token;
}

describe("owner share link: session and owner tier", () => {
  it("refuses an anonymous caller with 401", async () => {
    const owner = await signIn("anon-owner");
    const tripId = await makeTrip({ userId: owner.userId });
    const res = await request(server, "POST", `/api/trips/${tripId}/share-link`);
    assert.equal(res.status, 401);
  });

  it("gives another signed-in user the SAME 404 as a missing plan", async () => {
    const owner = await signIn("owner");
    const other = await signIn("other");
    const tripId = await makeTrip({ userId: owner.userId });

    const foreign = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: other.cookie });
    const missing = await request(server, "POST", `/api/trips/${crypto.randomUUID()}/share-link`, { cookie: other.cookie });
    assert.equal(foreign.status, 404);
    assert.equal(missing.status, 404);
    assert.deepEqual(foreign.data, missing.data);
    assert.deepEqual(foreign.data, { error: "Not found" });
  });

  it("is no-store on every owner response", async () => {
    const owner = await signIn("nostore");
    const tripId = await makeTrip({ userId: owner.userId });
    const res = await request(server, "GET", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-store");
  });
});

describe("owner share link: on, idempotent, reset, off", () => {
  it("turns on with 201, then is idempotent with 200 and the same 43-character token", async () => {
    const owner = await signIn("idem");
    const tripId = await makeTrip({ userId: owner.userId });

    const first = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.equal(first.data.active, true);
    const firstToken = tokenOf(first.data.url);

    const second = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(second.status, 200, JSON.stringify(second.data));
    assert.equal(tokenOf(second.data.url), firstToken);

    const live = await db
      .select()
      .from(planShareLinks)
      .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)));
    assert.equal(live.length, 1, "exactly one live link");
  });

  it("reset kills the old token and mints a new one in one transaction", async () => {
    const owner = await signIn("reset");
    const tripId = await makeTrip({ userId: owner.userId });
    const first = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    const oldToken = tokenOf(first.data.url);

    const reset = await request(server, "POST", `/api/trips/${tripId}/share-link/reset`, { cookie: owner.cookie });
    assert.equal(reset.status, 201, JSON.stringify(reset.data));
    const newToken = tokenOf(reset.data.url);
    assert.notEqual(newToken, oldToken);

    const rows = await db.select().from(planShareLinks).where(eq(planShareLinks.tripId, tripId)).orderBy(desc(planShareLinks.createdAt));
    assert.equal(rows.length, 2, "one revoked row plus one live row");
    const oldRow = rows.find((r) => r.token === oldToken);
    const newRow = rows.find((r) => r.token === newToken);
    assert.ok(oldRow?.revokedAt, "the old token must be revoked");
    assert.equal(newRow?.revokedAt, null, "the new token must be live");
  });

  it("off then on mints a link that is NOT the old token", async () => {
    const owner = await signIn("offon");
    const tripId = await makeTrip({ userId: owner.userId });
    const first = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    const oldToken = tokenOf(first.data.url);

    const off = await request(server, "DELETE", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(off.status, 200, JSON.stringify(off.data));
    assert.equal(off.data.revoked, true);
    const offAgain = await request(server, "DELETE", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(offAgain.data.revoked, false, "turn-off is idempotent");

    const stateOff = await request(server, "GET", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(stateOff.data.active, false);
    assert.equal(stateOff.data.url, null);

    const on = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(on.status, 201, JSON.stringify(on.data));
    assert.notEqual(tokenOf(on.data.url), oldToken);
  });

  it("closes and reopens replies on the live link", async () => {
    const owner = await signIn("rsvpclosed");
    const tripId = await makeTrip({ userId: owner.userId });
    const on = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    const token = tokenOf(on.data.url);

    const closed = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { rsvpClosed: true } });
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(closed.data.rsvpClosed, true);
    assert.equal(tokenOf(closed.data.url), token, "closing replies keeps the same link");

    const reopened = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { rsvpClosed: false } });
    assert.equal(reopened.data.rsvpClosed, false);

    const bad = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { rsvpClosed: "yes" } });
    assert.equal(bad.status, 400);
    const extra = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { rsvpClosed: true, token: "x" } });
    assert.equal(extra.status, 400, "strict body refuses an unknown key");
  });
});

describe("owner share link: D11 refusals", () => {
  it("refuses a hidden occasion", async () => {
    const owner = await signIn("hidden");
    const slug = `hidden-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    createdOccasionSlugs.push(slug);
    await db.insert(experienceTypes).values({ name: `Hidden ${slug}`, slug, defaultVisibility: "hidden" });
    const tripId = await makeTrip({ userId: owner.userId, occasionSlug: slug });

    const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(res.status, 404);
    assert.deepEqual(res.data, { error: "Not found" });
    const rows = await db.select().from(planShareLinks).where(eq(planShareLinks.tripId, tripId));
    assert.equal(rows.length, 0, "a refused plan mints nothing");
  });

  it("refuses a ready-made authoring trip (userId NULL, author signed in)", async () => {
    const author = await signIn("author");
    const tripId = await makeTrip({ userId: null, authorId: author.userId });
    const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: author.cookie });
    assert.equal(res.status, 404);
    assert.deepEqual(res.data, { error: "Not found" });
  });

  it("refuses an unclaimed guest plan", async () => {
    const owner = await signIn("guestplan");
    const tripId = await makeTrip({
      userId: null,
      guestSessionHash: crypto.randomBytes(32).toString("hex"),
    });
    const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(res.status, 404);
    assert.deepEqual(res.data, { error: "Not found" });
  });
});

describe("owner share link: the token stays out of logs and funnel events", () => {
  it("writes no token to a logger or to funnel_events", async () => {
    const captured: string[] = [];
    const originals: Array<[any, string, any]> = [];
    for (const target of [logger as any, console as any]) {
      for (const method of ["info", "warn", "error", "debug", "log"]) {
        if (typeof target[method] !== "function") continue;
        originals.push([target, method, target[method]]);
        target[method] = (...args: any[]) => {
          captured.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
        };
      }
    }
    try {
      const owner = await signIn("logproof");
      const tripId = await makeTrip({ userId: owner.userId });
      const on = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
      const token = tokenOf(on.data.url);
      await request(server, "GET", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
      await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { rsvpClosed: true } });
      await request(server, "POST", `/api/trips/${tripId}/share-link/reset`, { cookie: owner.cookie });
      await request(server, "DELETE", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });

      const joined = captured.join("\n");
      assert.ok(!joined.includes(token), "a logger printed the share token");

      const events = await db.select().from(funnelEvents).where(eq(funnelEvents.tripId, tripId));
      const serialized = JSON.stringify(events);
      assert.ok(!serialized.includes(token), "funnel_events stored the share token");
      assert.ok(serialized.includes(tripId), "the enable event records the plan id");
    } finally {
      for (const [target, method, original] of originals) target[method] = original;
    }
  });
});

describe("public plan read: headers, allowlist and no leaks", () => {
  const ownerLabel = "public";
  const privateTitle = "PRIVATE LOCAL PICK";
  const publicTitle = "Public garden";
  let owner: { cookie: string; userId: string; email: string };
  let tripId: string;
  let publicToken: string;
  let experienceTypeId: string;

  before(async () => {
    owner = await signIn(ownerLabel);
    await db.update(users).set({ firstName: "Maya", lastName: "Secretlast" }).where(eq(users.id, owner.userId));
    const occasion = await makeExperienceType("shown");
    experienceTypeId = occasion.id;
    tripId = await makeTrip({
      userId: owner.userId,
      title: "Autumn in Kyoto",
      occasionSlug: occasion.slug,
      startDate: "2027-11-02",
      endDate: "2027-11-04",
    });
    await makeItem(tripId, {
      title: publicTitle,
      dayNumber: 1,
      startTime: "09:00",
      locationName: "Public Garden Gate",
      sourceClass: "public",
      estimatedCost: "123.45",
      locationAddress: "1 Secret Street",
      latitude: "35.0000",
      longitude: "135.0000",
    });
    await makeItem(tripId, {
      title: privateTitle,
      dayNumber: 1,
      startTime: "11:00",
      locationName: "A local home",
      sourceClass: "local",
    });
    await makeEvent(owner.userId, experienceTypeId, tripId, {
      title: "Tea ceremony",
      eventDate: "2027-11-03",
      startTime: "14:00",
      location: "Camellia House",
      venueAddress: "99 Hidden Street",
    });
    publicToken = (await enableLink(owner.cookie, tripId)).token;
  });

  it("sets X-Robots-Tag, no-store and Referrer-Policy on the page route before the SPA", async () => {
    const res = await request(server, "GET", `/plan-share/${"A".repeat(43)}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.headers["referrer-policy"], "no-referrer");
  });

  it("serves the plan with only the owner's first name", async () => {
    const res = await request(server, "GET", `/api/plan-share/${publicToken}`);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.ownerFirstName, "Maya");
    assert.equal(res.data.plan.title, "Autumn in Kyoto");
    assert.equal(res.data.plan.destinationCity, "Kyoto");
    assert.equal(res.data.plan.datesConfirmed, true);
    assert.equal(res.data.events[0].venueName, "Camellia House");
  });

  it("names public stops and COUNTS the private ones (FD-4)", async () => {
    const res = await request(server, "GET", `/api/plan-share/${publicToken}`);
    const day = res.data.days[0];
    assert.equal(day.items.length, 1);
    assert.equal(day.items[0].title, publicTitle);
    assert.equal(day.localCount, 1);
    assert.ok(!JSON.stringify(res.data).includes(privateTitle), "a private stop was named");
  });

  it("carries no price, address, owner identity, trip id or token", async () => {
    const res = await request(server, "GET", `/api/plan-share/${publicToken}`);
    const keys = collectKeysWithValues(res.data);
    for (const forbidden of FORBIDDEN_PUBLIC_KEYS) {
      assert.ok(!keys.has(forbidden), `payload carried forbidden key ${forbidden}`);
    }
    const serialized = JSON.stringify(res.data);
    for (const value of [owner.email, "Secretlast", tripId, publicToken, "1 Secret Street", "99 Hidden Street", "123.45", privateTitle]) {
      assert.ok(!serialized.includes(value), `payload carried ${value}`);
    }
    assert.ok(!/@/.test(serialized), "payload carried an email");
    assert.ok(!serialized.includes("http"), "payload carried a URL");
  });

  it("answers the identical 404 for every refused kind of link", async () => {
    const bodies: any[] = [];
    const statuses: number[] = [];
    const read = async (token: string) => {
      const res = await request(server, "GET", `/api/plan-share/${token}`);
      statuses.push(res.status);
      bodies.push(res.data);
    };

    await read("B".repeat(43)); // unknown

    const offTrip = await makeTrip({ userId: owner.userId });
    const offToken = (await enableLink(owner.cookie, offTrip)).token;
    await request(server, "DELETE", `/api/trips/${offTrip}/share-link`, { cookie: owner.cookie });
    await read(offToken); // disabled

    const resetTrip = await makeTrip({ userId: owner.userId });
    const oldToken = (await enableLink(owner.cookie, resetTrip)).token;
    await request(server, "POST", `/api/trips/${resetTrip}/share-link/reset`, { cookie: owner.cookie });
    await read(oldToken); // reset away

    const expiredTrip = await makeTrip({ userId: owner.userId, startDate: "2020-01-01", endDate: "2020-01-02" });
    await enableLink(owner.cookie, expiredTrip);
    await read(await liveTokenFromDb(expiredTrip)); // confirmed end date in the past

    const oldTrip = await makeTrip({ userId: owner.userId, datesConfirmedAt: null });
    const oldTripToken = (await enableLink(owner.cookie, oldTrip)).token;
    await db
      .update(planShareLinks)
      .set({ createdAt: new Date(Date.now() - 91 * 86_400_000) })
      .where(eq(planShareLinks.token, oldTripToken));
    await read(oldTripToken); // unconfirmed and older than 90 days

    const hiddenTrip = await makeTrip({ userId: owner.userId, occasionSlug: (await makeExperienceType("shown")).slug });
    const hiddenToken = (await enableLink(owner.cookie, hiddenTrip)).token;
    const hiddenOccasion = await db
      .select({ id: experienceTypes.id })
      .from(experienceTypes)
      .innerJoin(trips, eq(trips.occasionSlug, experienceTypes.slug))
      .where(eq(trips.id, hiddenTrip))
      .limit(1);
    await db.update(experienceTypes).set({ defaultVisibility: "hidden" }).where(eq(experienceTypes.id, hiddenOccasion[0].id));
    await read(hiddenToken); // hidden occasion

    const authoringTrip = await makeTrip({ userId: null, authorId: owner.userId });
    await read(await insertLinkFixture(authoringTrip)); // ready-made authoring trip

    const guestTrip = await makeTrip({ userId: null, guestSessionHash: crypto.randomBytes(32).toString("hex") });
    await read(await insertLinkFixture(guestTrip)); // unclaimed guest plan

    assert.equal(statuses.length, 8);
    for (const status of statuses) assert.equal(status, 404);
    for (const body of bodies) assert.deepEqual(body, { error: "Not found" });
  });

  it("returns 429 after the read limit and logs a redacted path, never the token", async () => {
    const trip = await makeTrip({ userId: owner.userId });
    const token = (await enableLink(owner.cookie, trip)).token;
    const captured: Array<Record<string, unknown>> = [];
    const original = logger.warn;
    (logger as any).warn = (first: any) => {
      if (first && typeof first === "object") captured.push(first);
    };
    try {
      let lastStatus = 0;
      for (let i = 0; i < 61; i += 1) {
        const res = await request(server, "GET", `/api/plan-share/${token}`);
        lastStatus = res.status;
      }
      assert.equal(lastStatus, 429, "the 61st read in the window is refused");
    } finally {
      (logger as any).warn = original;
    }
    const block = captured.find((row) => row.path === "/api/plan-share/[token]");
    assert.ok(block, `expected a redacted block log, saw ${JSON.stringify(captured)}`);
    assert.ok(!JSON.stringify(captured).includes(token), "the limiter log carried the token");
  });
});

describe("idea 17: guests see first names of those going, only when the owner turns it on", () => {
  it("is off by default, lists Going first names when on, and goes away when turned off", async () => {
    const owner = await signIn("going");
    const tripId = await makeTrip({ userId: owner.userId });
    const { token } = await enableLink(owner.cookie, tripId);
    const reply = (name: string, status: string, email: string | null) =>
      db.insert(planShareRsvps).values({
        tripId,
        name,
        email,
        status,
        manageTokenSha256: crypto.createHash("sha256").update(crypto.randomBytes(16)).digest("hex"),
      } as any);
    await reply("Aiko Tanaka", "going", "aiko@example.com");
    await reply("Ben Secretlast", "going", null);
    await reply("Maybe Person", "maybe", null);
    await reply("Nope Person", "declined", null);
    await reply("mail@example.com", "going", null);

    const state = await request(server, "GET", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(state.data.showGoing, false);
    const off = await request(server, "GET", `/api/plan-share/${token}`);
    assert.equal(off.status, 200);
    assert.equal("going" in off.data, false, "off by default: the key is absent");

    const on = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { showGoing: true } });
    assert.equal(on.status, 200, JSON.stringify(on.data));
    assert.equal(on.data.showGoing, true);
    const shown = await request(server, "GET", `/api/plan-share/${token}`);
    assert.deepEqual(shown.data.going, ["Aiko", "Ben"]);
    const text = JSON.stringify(shown.data);
    for (const secret of ["Tanaka", "Secretlast", "aiko@example.com", "mail@example.com", "Maybe", "Nope"]) {
      assert.equal(text.includes(secret), false, `${secret} must not be on the public page`);
    }

    // The choice belongs to the plan: a reset link keeps it, and the general plan rail cannot set it.
    const reset = await request(server, "POST", `/api/trips/${tripId}/share-link/reset`, { cookie: owner.cookie });
    assert.equal(reset.data.showGoing, true);

    const offAgain = await request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie, body: { showGoing: false } });
    assert.equal(offAgain.data.showGoing, false);
    const hidden = await request(server, "GET", `/api/plan-share/${tokenOf(reset.data.url)}`);
    assert.equal("going" in hidden.data, false);
  });

  it("refuses a stranger, a mixed body and a non-boolean", async () => {
    const owner = await signIn("going-owner");
    const stranger = await signIn("going-stranger");
    const tripId = await makeTrip({ userId: owner.userId });
    await enableLink(owner.cookie, tripId);
    const hit = (cookie: string | undefined, body: object) => request(server, "PATCH", `/api/trips/${tripId}/share-link`, { cookie, body });
    assert.equal((await hit(stranger.cookie, { showGoing: true })).status, 404);
    assert.equal((await hit(undefined, { showGoing: true })).status, 401);
    assert.equal((await hit(owner.cookie, { showGoing: true, rsvpClosed: true })).status, 400);
    assert.equal((await hit(owner.cookie, { showGoing: "yes" })).status, 400);
    const state = await request(server, "GET", `/api/trips/${tripId}/share-link`, { cookie: owner.cookie });
    assert.equal(state.data.showGoing, false);
  });
});

describe("owner RSVP list, headcount and delete", () => {
  async function makeRsvp(tripId: string, values: Record<string, unknown>): Promise<string> {
    const [row] = await db
      .insert(planShareRsvps)
      .values({
        tripId,
        name: "A guest",
        status: "going",
        partySize: 1,
        manageTokenSha256: crypto.randomBytes(32).toString("hex"),
        ...values,
      } as any)
      .returning({ id: planShareRsvps.id });
    return row.id;
  }

  it("is owner-only, no-store, sums party size and counts maybe separately", async () => {
    const owner = await signIn("rsvp-owner");
    const other = await signIn("rsvp-other");
    const tripId = await makeTrip({ userId: owner.userId });
    await makeRsvp(tripId, { name: "Ada", email: "ada@example.com", status: "going", partySize: 2 });
    await makeRsvp(tripId, { name: "Ben", status: "maybe", partySize: 3 });
    await makeRsvp(tripId, { name: "Cy", status: "declined", partySize: 1 });

    const list = await request(server, "GET", `/api/trips/${tripId}/share-rsvps`, { cookie: owner.cookie });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    assert.equal(list.headers["cache-control"], "no-store");
    assert.equal(list.data.replies.length, 3);
    assert.deepEqual(list.data.summary, {
      going: 1,
      maybe: 1,
      declined: 1,
      goingHeadcount: 2,
      goingAndMaybeHeadcount: 5,
    });

    const foreign = await request(server, "GET", `/api/trips/${tripId}/share-rsvps`, { cookie: other.cookie });
    assert.equal(foreign.status, 404);
    const anonymous = await request(server, "GET", `/api/trips/${tripId}/share-rsvps`);
    assert.equal(anonymous.status, 401);
  });

  it("deletes one reply scoped to the plan, cascades event answers, and audits a count only", async () => {
    const owner = await signIn("rsvp-delete");
    const tripId = await makeTrip({ userId: owner.userId });
    const otherTrip = await makeTrip({ userId: owner.userId });
    const occasion = await makeExperienceType("shown");
    const eventId = await makeEvent(owner.userId, occasion.id, tripId, { title: "Ceremony" });

    const rsvpId = await makeRsvp(tripId, { name: "Ada Secret", email: "ada-secret@example.com", status: "going" });
    await db.insert(planShareRsvpEvents).values({
      rsvpId,
      experienceId: eventId,
      status: "going",
    } as any);
    const foreignRsvp = await makeRsvp(otherTrip, { name: "Other" });

    const foreignDelete = await request(server, "DELETE", `/api/trips/${tripId}/share-rsvps/${foreignRsvp}`, {
      cookie: owner.cookie,
    });
    assert.equal(foreignDelete.status, 404);
    assert.equal((await db.select().from(planShareRsvps).where(eq(planShareRsvps.id, foreignRsvp))).length, 1);

    const deleted = await request(server, "DELETE", `/api/trips/${tripId}/share-rsvps/${rsvpId}`, { cookie: owner.cookie });
    assert.equal(deleted.status, 200);
    assert.equal((await db.select().from(planShareRsvpEvents).where(eq(planShareRsvpEvents.rsvpId, rsvpId))).length, 0);

    const audits = await db.execute(sql`
      SELECT metadata::text AS meta FROM access_audit_logs
      WHERE action = 'guest_data_erased' AND resource_id = ${rsvpId}
    `);
    assert.equal(audits.rows.length, 1);
    const meta = (audits.rows[0] as { meta: string }).meta;
    assert.ok(!meta.includes("Ada Secret"));
    assert.ok(!meta.includes("ada-secret@example.com"));
    assert.ok(meta.includes("\"count\": 1") || meta.includes("\"count\":1"));
    await db.execute(sql`DELETE FROM access_audit_logs WHERE resource_id = ${rsvpId}`);
  });

  it("deletes all replies for the plan and leaves another plan alone", async () => {
    const owner = await signIn("rsvp-delete-all");
    const tripId = await makeTrip({ userId: owner.userId });
    const otherTrip = await makeTrip({ userId: owner.userId });
    await makeRsvp(tripId, { name: "One" });
    await makeRsvp(tripId, { name: "Two" });
    await makeRsvp(otherTrip, { name: "Keep" });

    const deleted = await request(server, "DELETE", `/api/trips/${tripId}/share-rsvps`, { cookie: owner.cookie });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.data.deleted, 2);
    assert.equal((await db.select().from(planShareRsvps).where(eq(planShareRsvps.tripId, tripId))).length, 0);
    assert.equal((await db.select().from(planShareRsvps).where(eq(planShareRsvps.tripId, otherTrip))).length, 1);

    await db.execute(sql`DELETE FROM access_audit_logs WHERE resource_id = ${tripId}`);
  });
});
