/**
 * Owner share-link rail (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A2).
 *
 * The app is mounted in-process (the `r3-trips-list-own.http.test.ts` self-boot pattern), so this
 * suite needs no dev server. It proves the rail's contract: session-only, owner tier first, one live
 * link per plan, reset kills the old token, off then on mints a new one, and the three D11 refusals
 * (hidden occasion, ready-made authoring trip, unclaimed guest plan) answer the same 404 as a
 * missing plan. Finally it proves the token never reaches a logger or `funnel_events`.
 *
 * Run: npx tsx --test server/routes/plan-share.routes.test.ts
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

const { pool, db } = await import("../db");
const { setupAuth } = await import("../replit_integrations/auth/replitAuth");
const { registerAuthRoutes } = await import("../replit_integrations/auth/routes");
const { setupEmailAuth } = await import("../replit_integrations/auth/emailAuth");
const { planShareLinks, trips, experienceTypes, funnelEvents } = await import("@shared/schema");
const { logger } = await import("../infrastructure/logger");
const planShareRoutes = (await import("./plan-share.routes")).default;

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

async function signIn(label: string): Promise<{ cookie: string; userId: string }> {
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
  return { cookie: login.setCookie!, userId };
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
