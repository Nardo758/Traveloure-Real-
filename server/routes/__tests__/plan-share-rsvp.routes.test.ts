/**
 * Public RSVP rail (ledger `2026-12-08-plan-share-rsvp`, Batch 2 item B1).
 *
 * In-process app (the Batch 1 pattern). Proves the friend rail's contract: strict body, optional
 * email, opt-in only with an email, event answers only on event boards and only for THIS plan,
 * dietary only on guest-list boards, the manage key in a header (never the query), remove works
 * after the link is off, edit does not, the plan cap and the rate limit, no PII in logs, no IP or
 * user agent stored, and the public payload still carries no reply data.
 *
 * Run: npx tsx --test server/routes/__tests__/plan-share-rsvp.routes.test.ts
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

const { pool, db } = await import("../../db");
const { setupAuth } = await import("../../replit_integrations/auth/replitAuth");
const { registerAuthRoutes } = await import("../../replit_integrations/auth/routes");
const { setupEmailAuth } = await import("../../replit_integrations/auth/emailAuth");
const { trips, experienceTypes, userExperiences, planShareRsvps } = await import("@shared/schema");
const { logger } = await import("../../infrastructure/logger");
const planShareRoutes = (await import("../plan-share.routes")).default;

const DISPOSABLE = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const dbHost = new URL(process.env.DATABASE_URL ?? "postgres://localhost/traveloure").hostname;
if (!DISPOSABLE.has(dbHost)) throw new Error(`[plan-share-rsvp] refusing non-local host ${dbHost}`);

interface Hit {
  status: number;
  data: any;
  headers: http.IncomingHttpHeaders;
  setCookie?: string;
}

function request(
  server: http.Server,
  method: string,
  path: string,
  opts: { body?: object; cookie?: string; manage?: string } = {},
): Promise<Hit> {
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
  app.use((_req, res) => res.status(200).type("html").send("<!doctype html><html></html>"));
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
      }
      const { users } = await import("@shared/models/auth");
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } catch {
    /* best effort */
  }
  await pool.end().catch(() => undefined);
});

async function signIn(label: string): Promise<{ cookie: string; userId: string; email: string }> {
  const email = `planshare-rsvp-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@traveloure-qa.test`;
  const password = "TestPass123!";
  const reg = await request(server, "POST", "/api/auth/register", {
    body: { email, password, firstName: "Rsvp", lastName: label, consent: true },
  });
  assert.ok(reg.status >= 200 && reg.status < 300, `register ${reg.status}`);
  const login = await request(server, "POST", "/api/auth/login", { body: { email, password } });
  assert.ok(login.setCookie, `login ${login.status}`);
  const userId = login.data?.user?.id;
  createdUserIds.push(userId);
  return { cookie: login.setCookie, userId, email };
}

async function makeTrip(ownerId: string, values: Record<string, unknown> = {}): Promise<string> {
  const [row] = await db
    .insert(trips)
    .values({
      userId: ownerId,
      destination: "Kyoto, Japan",
      title: "RSVP test plan",
      startDate: "2027-11-02",
      endDate: "2027-11-04",
      datesConfirmedAt: new Date("2026-12-01T12:00:00.000Z"),
      ...values,
    } as any)
    .returning({ id: trips.id });
  createdTripIds.push(row.id);
  return row.id;
}

async function makeOccasion(values: Record<string, unknown> = {}): Promise<{ id: string; slug: string }> {
  const slug = `rsvp-occ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await db
    .insert(experienceTypes)
    .values({ name: `RSVP ${slug}`, slug, ...values } as any)
    .returning({ id: experienceTypes.id });
  createdOccasionSlugs.push(slug);
  return { id: row.id, slug };
}

async function makeHostedTrip(ownerId: string, occasionId?: string): Promise<{ tripId: string; occasionId: string; occasionSlug: string }> {
  const occasion = occasionId
    ? { id: occasionId, slug: (await db.select({ slug: experienceTypes.slug }).from(experienceTypes).where(eq(experienceTypes.id, occasionId)).limit(1))[0].slug }
    : await makeOccasion({
        defaultDuration: "range",
        defaultGuests: true,
        defaultStops: "one",
        rolesNeeded: ["venue"],
      });
  const tripId = await makeTrip(ownerId, { occasionSlug: occasion.slug });
  return { tripId, occasionId: occasion.id, occasionSlug: occasion.slug };
}

async function makeEvent(ownerId: string, occasionId: string, tripId: string): Promise<string> {
  const [row] = await db
    .insert(userExperiences)
    .values({ userId: ownerId, experienceTypeId: occasionId, tripId, title: "Plan event" } as any)
    .returning({ id: userExperiences.id });
  return row.id;
}

async function enable(cookie: string, tripId: string): Promise<string> {
  const res = await request(server, "POST", `/api/trips/${tripId}/share-link`, { cookie });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const url = String(res.data.url);
  return url.slice(url.lastIndexOf("/") + 1);
}

function postRsvp(token: string, body: object) {
  return request(server, "POST", `/api/plan-share/${token}/rsvp`, { body });
}

describe("public RSVP: body and rules", () => {
  it("requires a name, accepts no email, and defaults the marketing flag to false", async () => {
    const owner = await signIn("basic");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);

    const missing = await postRsvp(token, { status: "going" });
    assert.equal(missing.status, 400);

    const ok = await postRsvp(token, { name: "  Maya  ", status: "going" });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    assert.match(ok.data.manageKey, /^[A-Za-z0-9_-]{43}$/);
    const mine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: ok.data.manageKey });
    assert.equal(mine.status, 200);
    assert.equal(mine.data.name, "Maya");
    assert.equal(mine.data.email, null);
    assert.equal(mine.data.marketingOptIn, false);
  });

  it("keeps marketing true only when an email is present", async () => {
    const owner = await signIn("marketing");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);

    const noEmail = await postRsvp(token, { name: "No Email", status: "going", marketingOptIn: true });
    assert.equal(noEmail.status, 201);
    const noEmailMine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: noEmail.data.manageKey });
    assert.equal(noEmailMine.data.marketingOptIn, false);

    const withEmail = await postRsvp(token, {
      name: "With Email",
      email: "friend@example.com",
      status: "going",
      marketingOptIn: true,
    });
    assert.equal(withEmail.status, 201);
    const withEmailMine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: withEmail.data.manageKey });
    assert.equal(withEmailMine.data.marketingOptIn, true);
  });

  it("refuses an unknown status", async () => {
    const owner = await signIn("status");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const res = await postRsvp(token, { name: "Nope", status: "probably" });
    assert.equal(res.status, 400);
  });
});

describe("public RSVP: event answers and dietary rules", () => {
  it("refuses event answers on a trips board and a foreign experience id", async () => {
    const owner = await signIn("events");
    const occasion = await makeOccasion({ defaultDuration: "range", defaultGuests: true, defaultStops: "one", rolesNeeded: ["venue"] });
    const trip = await makeTrip(owner.userId, { occasionSlug: occasion.slug });
    const otherTrip = await makeTrip(owner.userId, { occasionSlug: occasion.slug });
    const [event] = await db
      .insert(userExperiences)
      .values({ userId: owner.userId, experienceTypeId: occasion.id, tripId: otherTrip, title: "Other event" } as any)
      .returning({ id: userExperiences.id });
    const token = await enable(owner.cookie, trip);

    const foreign = await postRsvp(token, {
      name: "Foreign",
      status: "going",
      eventAnswers: [{ experienceId: event.id, status: "going" }],
    });
    assert.equal(foreign.status, 400);

    const tripsToken = await enable(owner.cookie, await makeTrip(owner.userId));
    const refused = await postRsvp(tripsToken, {
      name: "No events here",
      status: "going",
      eventAnswers: [{ experienceId: event.id, status: "going" }],
    });
    assert.equal(refused.status, 400);

    const hosted = await makeHostedTrip(owner.userId);
    const ownEvent = await makeEvent(owner.userId, hosted.occasionId, hosted.tripId);
    const hostedToken = await enable(owner.cookie, hosted.tripId);
    const accepted = await postRsvp(hostedToken, {
      name: "Event guest",
      status: "going",
      eventAnswers: [{ experienceId: ownEvent, status: "maybe" }],
    });
    assert.equal(accepted.status, 201, JSON.stringify(accepted.data));
    const mine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: accepted.data.manageKey });
    assert.deepEqual(mine.data.eventAnswers, [{ experienceId: ownEvent, status: "maybe" }]);
  });

  it("drops dietary on a trips board and keeps it on a hosted-events board", async () => {
    const owner = await signIn("dietary");
    const plainTrip = await makeTrip(owner.userId);
    const plainToken = await enable(owner.cookie, plainTrip);
    const plain = await postRsvp(plainToken, { name: "Plain", status: "going", dietaryNotes: "nuts" });
    assert.equal(plain.status, 201);

    const hosted = await makeHostedTrip(owner.userId);
    const eventToken = await enable(owner.cookie, hosted.tripId);
    const kept = await postRsvp(eventToken, { name: "Guest", status: "going", dietaryNotes: "vegan" });
    assert.equal(kept.status, 201);
    const mine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: kept.data.manageKey });
    assert.equal(mine.data.dietaryNotes, "vegan");

    const plainMine = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: plain.data.manageKey });
    assert.equal(plainMine.data.dietaryNotes, null);
  });
});

describe("public RSVP: manage key and link state", () => {
  it("uses the header, answers 404 for a wrong key, and ignores a key in the query", async () => {
    const owner = await signIn("manage");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const created = await postRsvp(token, { name: "Mine", status: "maybe" });

    const viaHeader = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: created.data.manageKey });
    assert.equal(viaHeader.status, 200);
    assert.equal(viaHeader.data.status, "maybe");

    const wrong = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: "A".repeat(43) });
    assert.equal(wrong.status, 404);

    const inQuery = await request(server, "GET", `/api/plan-share/rsvps/mine?manageKey=${created.data.manageKey}`);
    assert.equal(inQuery.status, 404, "the key is only read from the header");
  });

  it("lets a friend remove after the link is off, but refuses an edit", async () => {
    const owner = await signIn("off");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const created = await postRsvp(token, { name: "Leaving", status: "going" });

    await request(server, "DELETE", `/api/trips/${trip}/share-link`, { cookie: owner.cookie });

    const edit = await request(server, "PUT", "/api/plan-share/rsvps/mine", {
      manage: created.data.manageKey,
      body: { name: "Leaving", status: "declined" },
    });
    assert.equal(edit.status, 404);

    const removed = await request(server, "DELETE", "/api/plan-share/rsvps/mine", { manage: created.data.manageKey });
    assert.equal(removed.status, 200);
    const gone = await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: created.data.manageKey });
    assert.equal(gone.status, 404);
  });

  it("answers 404 for create on an expired or disabled link", async () => {
    const owner = await signIn("expired");
    const expiredTrip = await makeTrip(owner.userId, { startDate: "2020-01-01", endDate: "2020-01-02" });
    const expiredToken = await enable(owner.cookie, expiredTrip);
    assert.equal((await postRsvp(expiredToken, { name: "Late", status: "going" })).status, 404);

    const offTrip = await makeTrip(owner.userId);
    const offToken = await enable(owner.cookie, offTrip);
    await request(server, "DELETE", `/api/trips/${offTrip}/share-link`, { cookie: owner.cookie });
    assert.equal((await postRsvp(offToken, { name: "Off", status: "going" })).status, 404);
  });
});

describe("public RSVP: cap, limiter, logs and privacy", () => {
  it("refuses the 501st reply with 409", async () => {
    const owner = await signIn("cap");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    const rows = Array.from({ length: 500 }, (_, i) => ({
      tripId: trip,
      name: `Guest ${i}`,
      status: "going",
      partySize: 1,
      manageTokenSha256: crypto.randomBytes(32).toString("hex"),
    }));
    await db.insert(planShareRsvps).values(rows as any);
    const res = await postRsvp(token, { name: "Over", status: "going" });
    assert.equal(res.status, 409);
    assert.equal(res.data.error, "rsvp_cap");
  });

  it("returns 429 after the per-token create limit", async () => {
    const owner = await signIn("limit");
    const trip = await makeTrip(owner.userId);
    const token = await enable(owner.cookie, trip);
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const res = await postRsvp(token, { name: `Limit ${i}`, status: "going" });
      last = res.status;
    }
    assert.equal(last, 429);
  });

  it("stores no IP or user agent column", async () => {
    const cols = await db.execute(`SELECT column_name FROM information_schema.columns WHERE table_name = 'plan_share_rsvps'`);
    const names = (cols.rows as { column_name: string }[]).map((row) => row.column_name);
    assert.ok(!names.includes("ip"));
    assert.ok(!names.includes("user_agent"));
    assert.ok(!names.includes("session_id"));
  });

  it("keeps names, emails and keys out of logger and console output", async () => {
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
      const trip = await makeTrip(owner.userId);
      const token = await enable(owner.cookie, trip);
      const created = await postRsvp(token, { name: "Secret Name", email: "secret@example.com", status: "going" });
      await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: created.data.manageKey });
      await request(server, "GET", "/api/plan-share/rsvps/mine", { manage: "B".repeat(43) });
      await request(server, "PUT", "/api/plan-share/rsvps/mine", { manage: created.data.manageKey, body: { name: "Secret Name", status: "nope" } });
      const joined = captured.join("\n");
      assert.ok(!joined.includes("Secret Name"));
      assert.ok(!joined.includes("secret@example.com"));
      assert.ok(!joined.includes(created.data.manageKey));
    } finally {
      for (const [target, method, original] of originals) target[method] = original;
    }
  });

  it("still serves a public payload with no reply data when replies exist", async () => {
    const owner = await signIn("payload");
    const trip = await makeTrip(owner.userId, { title: "Private guest names" });
    const token = await enable(owner.cookie, trip);
    await postRsvp(token, { name: "Hidden Person", email: "hidden@example.com", status: "going", dietaryNotes: "shellfish" });
    const res = await request(server, "GET", `/api/plan-share/${token}`);
    assert.equal(res.status, 200);
    const serialized = JSON.stringify(res.data);
    assert.ok(!serialized.includes("Hidden Person"));
    assert.ok(!serialized.includes("hidden@example.com"));
    assert.ok(!serialized.includes("shellfish"));
    assert.deepEqual(res.data.rsvpSummary, { going: 1, maybe: 0, declined: 0 });
  });
});
