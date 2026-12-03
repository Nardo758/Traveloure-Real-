/**
 * SH-1 item 11 — every expert call-to-action reads ONE answer (rulings Q11.1–Q11.3).
 *
 *   EA1 the market answer IS the in-plan hook's answer (switch off, other city, switch on with nobody to ask)
 *   EA2 GET /api/expert-availability: a known city, an unknown city, a blank city and no city all answer a bare
 *       boolean — no expert, no count, no user id — and an unconfigured or empty market answers no
 *   EA3 the path is not under /api/experts/, where `/api/experts/:id` would answer it first
 *
 * Negative space (as in fb1-expert-hook): a market that answers YES needs a routable, byline-eligible expert fixture
 * (Identity, Connect, a verified neighbourhood). That answer is the chooser's own (`chooserHasExperts`), proven by its
 * suites; the client's reading of a yes is proven in `client/src/lib/__tests__/sh1-expert-availability.test.ts`.
 *
 * DISPOSABLE DB ONLY. The setting is restored to what it was.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";

const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname.toLowerCase();
  } catch {
    return "<none>";
  }
})();
if (process.env.JOURNEY_DB_WRITES_OK !== "1" && !["localhost", "127.0.0.1", "::1", ""].includes(host)) {
  throw new Error(`[sh1-expert-availability] REFUSING to write fixtures to '${host}'.`);
}

const { db, pool } = await import("../db");
const { expertHookForTrip, expertAvailabilityForMarket, anyMarketHasExperts } = await import("../services/expert-hook.service");
const { invalidatePlatformFlagCache } = await import("../services/platform-flags");
const { EXPERT_HOOK_CITIES_SETTING } = await import("@shared/expert-hook");
const { default: doorRouter, resetExpertAvailabilityCache } = await import("../routes/expert-door.routes");
const { createClaim, submitClaim, markClaimScored, ratifyClaim } = await import("../services/neighborhood-claims.service");

const RUN = crypto.randomUUID().slice(0, 8);
const OWNER = `sh1ea-${RUN}-owner`;
const TRIP = `sh1ea-${RUN}-trip`;
let prior: string | null = null;

async function setCities(value: string | null) {
  if (value === null) await db.execute(sql`DELETE FROM platform_settings WHERE setting_key = ${EXPERT_HOOK_CITIES_SETTING}`);
  else
    await db.execute(sql`INSERT INTO platform_settings (setting_key, setting_value, updated_at) VALUES (${EXPERT_HOOK_CITIES_SETTING}, ${value}, NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`);
  invalidatePlatformFlagCache(EXPERT_HOOK_CITIES_SETTING);
  resetExpertAvailabilityCache();
}

/**
 * EA4's fixture: ONE qualifying Kyoto expert, written the way `scripts/seed-fixture-kyoto-expert.ts` writes it
 * (approved application, handle, live storefront, verified neighbourhood through the ONE claim services). A yes
 * cannot be produced any other way, and EA4 is about the cached YES going stale after an out-of-process write.
 */
async function seedQualifyingKyotoExpert(): Promise<{ expertId: string; adminId: string }> {
  const run = crypto.randomUUID().slice(0, 6);
  const expertId = `sh1cache-${run}-expert`;
  const adminId = `sh1cache-${run}-admin`;
  const handle = `sh1cache${run}`;
  const hoods = await db.execute(sql`SELECT id FROM city_neighborhoods WHERE lower(city) = 'kyoto' ORDER BY slug LIMIT 1`);
  const hood = (hoods.rows as Array<{ id: string }>)[0];
  assert.ok(hood, "a Kyoto neighbourhood is seeded — the §7 fixture needs the same row");
  await db.execute(sql`
    INSERT INTO users (id, email, first_name, last_name, role, handle)
    VALUES (${expertId}, ${`${expertId}@sh1cache.test`}, 'Cache', 'Fixture', 'local_expert', ${handle}),
           (${adminId}, ${`${adminId}@sh1cache.test`}, 'Cache', 'Admin', 'admin', NULL)
  `);
  await db.execute(sql`
    INSERT INTO local_expert_forms (id, user_id, first_name, last_name, email, city, country, status,
                                    identity_verification_status, identity_verified_at, stripe_connect_status)
    VALUES (${crypto.randomUUID()}, ${expertId}, 'Cache', 'Fixture', ${`${expertId}@sh1cache.test`}, 'Kyoto', 'Japan', 'approved', 'verified', now(), 'complete')
  `);
  await db.execute(sql`
    INSERT INTO provider_services (id, user_id, service_name, short_description, price, city,
                                   expert_offering_type_key, approval_status, status, delivery_method)
    VALUES (${crypto.randomUUID()}, ${expertId}, 'A local checks your Kyoto plan',
            'I read your days and tell you what to change.', 60.00, 'Kyoto',
            'itinerary_2nd_opinion', 'approved', 'active', 'async_messaging')
  `);
  const created = await createClaim({ expertId, neighborhoodId: hood.id, actorType: "ops", actorId: adminId });
  assert.ok(created.ok, `createClaim: ${(created as any).code}`);
  const claimId = created.value.claim.id;
  const submitted = await submitClaim({
    claimId,
    expertId: null,
    actorType: "ops",
    actorId: adminId,
    consent: true,
    consentVersion: "fixture",
    capture: {
      p1: [
        { name: `Yasaka Shrine ${run}`, category: "shrine", doThis: "Use the south gate.", when: { hours: "from 18:00", days: "", season: "" }, watchOut: "The main gate queues.", priceBand: null, expertConfidence: "certain" },
        { name: `Kagizen ${run}`, category: "tea house", doThis: "Order the kuzukiri.", when: { hours: "before 16:00", days: "", season: "" }, watchOut: "Last orders are early.", priceBand: "$$", expertConfidence: "usually_right" },
      ],
      p2: {
        items: [
          { name: `Yasaka Shrine ${run}`, durationMin: 40, transition: null },
          { name: `Kagizen ${run}`, durationMin: 50, transition: { mode: "walk", minutes: 8 } },
          { name: `Shirakawa canal ${run}`, durationMin: 60, transition: { mode: "walk", minutes: 10 } },
        ],
        orderReason: "Lanterns first, tea before it closes, the canal after dark.",
        hardConstraints: [{ kind: "closure_day", detail: "Kagizen closes Monday." }],
      },
      p3: {
        trigger: "rain",
        replacesPosition: 3,
        alternate: { name: `Nishiki arcade ${run}`, durationMin: 60, transition: { mode: "bus", minutes: 15 } },
        reason: "The canal walk dies in rain; the arcade is covered.",
      },
      p4: [],
    },
  });
  assert.ok(submitted.ok, `submitClaim: ${(submitted as any).code}`);
  const scored = await markClaimScored({ claimId, version: submitted.value.version, scorerJson: { note: "fixture" } });
  assert.ok(scored.ok, `markClaimScored: ${(scored as any).code}`);
  const ratified = await ratifyClaim({ claimId, adminId });
  assert.ok(ratified.ok, `ratifyClaim: ${(ratified as any).code}`);
  return { expertId, adminId };
}

before(async () => {
  const r = await db.execute(sql`SELECT setting_value FROM platform_settings WHERE setting_key = ${EXPERT_HOOK_CITIES_SETTING}`);
  prior = r.rows.length ? String((r.rows[0] as any).setting_value) : null;
  await db.execute(sql`INSERT INTO users (id, email, first_name, last_name) VALUES (${OWNER}, ${`${OWNER}@t.test`}, 'Ea', 'One')`);
  await db.execute(sql`INSERT INTO trips (id, user_id, title, destination, market_slug, start_date, end_date)
    VALUES (${TRIP}, ${OWNER}, 'Kyoto days', 'Kyoto, Japan', 'kyoto', '2027-05-01', '2027-05-03')`);
});

after(async () => {
  try {
    await db.execute(sql`DELETE FROM trips WHERE id = ${TRIP}`);
    await db.execute(sql`DELETE FROM users WHERE id = ${OWNER}`);
    await setCities(prior);
  } finally {
    await pool.end();
  }
});

test("EA1: the market answer is the in-plan hook's answer", async () => {
  for (const value of [null, '["tokyo"]', '["kyoto"]']) {
    await setCities(value);
    const hook = await expertHookForTrip(TRIP, OWNER);
    const market = await expertAvailabilityForMarket("kyoto");
    assert.deepEqual(market, { switchOn: hook!.switchOn, canAsk: hook!.canAsk }, `setting ${value}`);
  }
  assert.deepEqual(await expertAvailabilityForMarket(null), { switchOn: false, canAsk: false });
  await setCities(null);
  assert.equal(await anyMarketHasExperts(), false, "no switched-on market ⇒ no");
});

test("EA2: the route answers a bare boolean, and no for an unknown, blank, unconfigured or empty market", async () => {
  const app = express();
  app.use(doorRouter);
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ask = async (q: string) => {
      const res = await fetch(`${base}/api/expert-availability${q}`);
      assert.equal(res.status, 200);
      return res.json();
    };
    await setCities(null);
    assert.deepEqual(await ask("?city=Kyoto"), { available: false }, "switch off");
    await setCities('["kyoto"]');
    const kyoto = await ask("?city=Kyoto");
    assert.deepEqual(Object.keys(kyoto), ["available"], "nothing but the boolean");
    assert.equal(kyoto.available, (await expertAvailabilityForMarket("kyoto")).canAsk, "the route reads the one rule");
    assert.equal(kyoto.available, false, "the CI database has nobody in Kyoto's chooser");
    assert.deepEqual(await ask("?city=Atlantis"), { available: false }, "unknown city");
    assert.deepEqual(await ask("?city=%20%20"), { available: false }, "blank city is the any-market question, which answers no here");
    assert.deepEqual(await ask(""), { available: await anyMarketHasExperts() }, "no city = any live market");
  } finally {
    server.close();
  }
});

test("EA4: an out-of-process expert_hook_cities write is visible on the next GET (no in-process reset)", async () => {
  // The SQL writes the Playwright fixtures make (and the admin PATCH) advance `updated_at`; neither can call
  // resetExpertAvailabilityCache() from this process. A cached YES must not outlive such a write, and a removed
  // row must behave like switch-off.
  const { expertId, adminId } = await seedQualifyingKyotoExpert();
  const app = express();
  app.use(doorRouter);
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ask = async (q: string) => {
      const res = await fetch(`${base}/api/expert-availability${q}`);
      assert.equal(res.status, 200);
      return res.json();
    };

    // 1. Switch on with a qualifying expert ⇒ yes, and that yes is cached.
    await setCities('["kyoto"]');
    assert.equal((await expertAvailabilityForMarket("kyoto")).canAsk, true, "the fixture qualifies in Kyoto's chooser");
    assert.deepEqual(await ask("?city=Kyoto"), { available: true }, "the live answer is yes");

    // 2. SQL the switch OFF, invalidate the 15s flag cache ONLY (all a different process can do), then ask again.
    //    Today's 60s availability cache answers "yes" here; the fix must recompute.
    await db.execute(sql`
      INSERT INTO platform_settings (setting_key, setting_value, updated_at) VALUES (${EXPERT_HOOK_CITIES_SETTING}, '[]', NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()
    `);
    invalidatePlatformFlagCache(EXPERT_HOOK_CITIES_SETTING);
    assert.deepEqual(await ask("?city=Kyoto"), { available: false }, "a newer updated_at is a cache miss, never a stale yes");

    // 3. A REMOVED row is switch-off; it must not keep a cached yes either.
    await setCities('["kyoto"]');
    assert.deepEqual(await ask("?city=Kyoto"), { available: true }, "yes again once the switch is back on");
    await db.execute(sql`DELETE FROM platform_settings WHERE setting_key = ${EXPERT_HOOK_CITIES_SETTING}`);
    invalidatePlatformFlagCache(EXPERT_HOOK_CITIES_SETTING);
    assert.deepEqual(await ask("?city=Kyoto"), { available: false }, "a missing row is switch-off, not a stale yes");
  } finally {
    server.close();
    // users cascade → application, listings, claims and the verified neighbourhood.
    await db.execute(sql`DELETE FROM users WHERE id IN (${expertId}, ${adminId})`);
  }
});

test("EA3: the path is not under /api/experts/", () => {
  const src = readFileSync("server/routes/expert-door.routes.ts", "utf8");
  assert.match(src, /router\.get\("\/api\/expert-availability"/);
  const client = readFileSync("client/src/lib/expert-availability.ts", "utf8");
  assert.match(client, /EXPERT_AVAILABILITY_ROUTE = "\/api\/expert-availability"/);
});
