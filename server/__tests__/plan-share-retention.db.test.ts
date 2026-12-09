/**
 * Batch 2 retention: plan-share replies and hearts are erased N days after the PLAN ends.
 *
 *   P1  N unset or unreadable: nothing is erased, including on a scoped pass.
 *   P2  With N set, a reply/heart whose plan end_date + N is on or before today is erased; a later
 *       plan stays. The reply's event answers cascade. The audit rows carry a count, never a name
 *       or an email, and a second pass is idle.
 *   P3  Due rows and no recorded admin behind N: nothing is erased and the job reports an error.
 *
 * Disposable database only. Every row is prefixed and removed in after(). The pass is scoped with
 * `tripIds` so a shared local database's other plans are untouched.
 *
 * Run: npx tsx --test --test-concurrency=1 server/__tests__/plan-share-retention.db.test.ts
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { GUEST_DATA_ERASED_ACTION, GUEST_ERASE_AUDIT_MISSING, runGuestDataRetention } from "../jobs/guestDataRetention";
import { GUEST_DATA_RETENTION_DAYS_SETTING } from "@shared/guest-data-retention";

const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
async function assertDisposableDb(): Promise<void> {
  const host = new URL(process.env.DATABASE_URL ?? "").hostname.toLowerCase();
  if (!DISPOSABLE_HOSTS.has(host)) throw new Error(`plan-share-retention refuses non-local db (${host})`);
}

const RUN = crypto.randomUUID().slice(0, 8);
const KEY = GUEST_DATA_RETENTION_DAYS_SETTING;
const ownerId = `psr-${RUN}-owner`;
const adminId = `psr-${RUN}-admin`;
const typeId = `psr-${RUN}-type`;
let saved: { value: string; updatedBy: string | null } | null | undefined;
let seq = 0;

async function putSetting(value: string | null, updatedBy: string | null) {
  if (value === null) {
    await db.execute(sql`DELETE FROM platform_settings WHERE setting_key = ${KEY}`);
    return;
  }
  await db.execute(sql`
    INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
    VALUES (${KEY}, ${value}, ${updatedBy}, NOW())
    ON CONFLICT (setting_key) DO UPDATE
      SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
  `);
}

async function makeTrip(endDate: string, timezone = "UTC"): Promise<string> {
  const id = `psr-${RUN}-trip-${++seq}`;
  await db.execute(sql`
    INSERT INTO trips (id, user_id, destination, start_date, end_date, timezone)
    VALUES (${id}, ${ownerId}, 'Kyoto', '2019-12-01', ${endDate}, ${timezone})
  `);
  return id;
}

async function makeEvent(tripId: string): Promise<string> {
  const id = `psr-${RUN}-event-${++seq}`;
  await db.execute(sql`
    INSERT INTO user_experiences (id, user_id, experience_type_id, trip_id, title, event_date)
    VALUES (${id}, ${ownerId}, ${typeId}, ${tripId}, 'Event', '2019-12-02')
  `);
  return id;
}

async function makeItem(tripId: string): Promise<string> {
  const id = `psr-${RUN}-item-${++seq}`;
  await db.execute(sql`
    INSERT INTO itinerary_items (id, trip_id, title, day_number)
    VALUES (${id}, ${tripId}, 'Stop', 1)
  `);
  return id;
}

async function makeReply(tripId: string, name: string): Promise<string> {
  const id = `psr-${RUN}-rsvp-${++seq}`;
  await db.execute(sql`
    INSERT INTO plan_share_rsvps (id, trip_id, name, email, status, party_size, manage_token_sha256)
    VALUES (${id}, ${tripId}, ${name}, 'secret-retention@example.com', 'going', 2, ${crypto.randomBytes(32).toString("hex")})
  `);
  return id;
}

async function makeHeart(tripId: string, itemId: string): Promise<string> {
  const id = `psr-${RUN}-heart-${++seq}`;
  await db.execute(sql`
    INSERT INTO plan_share_hearts (id, trip_id, item_id, voter_sha256)
    VALUES (${id}, ${tripId}, ${itemId}, ${crypto.randomBytes(32).toString("hex")})
  `);
  return id;
}

async function exists(table: "plan_share_rsvps" | "plan_share_rsvp_events" | "plan_share_hearts", id: string): Promise<boolean> {
  const result = await db.execute(sql.raw(`SELECT 1 FROM ${table} WHERE id = '${id}'`));
  return result.rows.length === 1;
}

describe("plan-share retention", { concurrency: 1 }, () => {
  before(async () => {
    await assertDisposableDb();
    const prior = await db.execute(sql`SELECT setting_value, updated_by FROM platform_settings WHERE setting_key = ${KEY} LIMIT 1`);
    const row = prior.rows[0] as { setting_value: string; updated_by: string | null } | undefined;
    saved = row ? { value: row.setting_value, updatedBy: row.updated_by } : null;
    await db.execute(sql`
      INSERT INTO users (id, email, role) VALUES
        (${ownerId}, ${`${ownerId}@traveloure-qa.test`}, 'user'),
        (${adminId}, ${`${adminId}@traveloure-qa.test`}, 'admin')
      ON CONFLICT (id) DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO experience_types (id, name, slug) VALUES (${typeId}, ${`PSR ${RUN}`}, ${`psr-${RUN}`})
      ON CONFLICT (id) DO NOTHING
    `);
  });

  after(async () => {
    await db.execute(sql`DELETE FROM access_audit_logs WHERE actor_id = ${adminId} OR resource_id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM plan_share_hearts WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM plan_share_rsvp_events WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM plan_share_rsvps WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM itinerary_items WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM user_experiences WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM trips WHERE id LIKE ${`psr-${RUN}-%`}`).catch(() => {});
    await db.execute(sql`DELETE FROM experience_types WHERE id = ${typeId}`).catch(() => {});
    await db.execute(sql`DELETE FROM users WHERE id IN (${ownerId}, ${adminId})`).catch(() => {});
    if (saved === null) await db.execute(sql`DELETE FROM platform_settings WHERE setting_key = ${KEY}`).catch(() => {});
    else if (saved) {
      await db.execute(sql`
        UPDATE platform_settings SET setting_value = ${saved.value}, updated_by = ${saved.updatedBy}
        WHERE setting_key = ${KEY}
      `).catch(() => {});
    }
  });

  it("P1 unset N erases nothing", async () => {
    const trip = await makeTrip("2019-12-31");
    const reply = await makeReply(trip, "Unset Reply");
    await putSetting(null, null);
    const res = await runGuestDataRetention({ now: new Date("2030-01-01T00:00:00Z"), tripIds: [trip] });
    assert.equal(res.status, "unset");
    assert.equal(await exists("plan_share_rsvps", reply), true);
  });

  it("P2 erases due replies and hearts, cascades answers, audits counts only, and is idempotent", async () => {
    const dueTrip = await makeTrip("2019-12-31");
    const laterTrip = await makeTrip("2025-12-31");
    const event = await makeEvent(dueTrip);
    const item = await makeItem(dueTrip);
    const dueReply = await makeReply(dueTrip, "Retention Secret Name");
    const laterReply = await makeReply(laterTrip, "Keep Me");
    const heart = await makeHeart(dueTrip, item);
    const answerId = `psr-${RUN}-answer-1`;
    await db.execute(sql`
      INSERT INTO plan_share_rsvp_events (id, rsvp_id, experience_id, status)
      VALUES (${answerId}, ${dueReply}, ${event}, 'going')
    `);
    await putSetting("10", adminId);

    const res = await runGuestDataRetention({ now: new Date("2020-01-11T12:00:00Z"), tripIds: [dueTrip, laterTrip] });
    assert.equal(res.status, "erased");
    assert.equal(res.erasedRsvps, 1);
    assert.equal(res.erasedHearts, 1);
    assert.equal(await exists("plan_share_rsvps", dueReply), false);
    assert.equal(await exists("plan_share_rsvp_events", answerId), false);
    assert.equal(await exists("plan_share_hearts", heart), false);
    assert.equal(await exists("plan_share_rsvps", laterReply), true);

    const rows = await db.execute(sql`
      SELECT resource_type, metadata::text AS meta FROM access_audit_logs
      WHERE actor_id = ${adminId} AND action = ${GUEST_DATA_ERASED_ACTION}
        AND resource_type IN ('plan_share_rsvp','plan_share_heart')
      ORDER BY resource_type
    `);
    assert.equal(rows.rows.length, 2);
    const all = JSON.stringify(rows.rows);
    assert.ok(!all.includes("Retention Secret Name"));
    assert.ok(!all.includes("secret-retention@example.com"));
    assert.match(all, /count/);

    const again = await runGuestDataRetention({ now: new Date("2020-01-11T12:00:00Z"), tripIds: [dueTrip, laterTrip] });
    assert.equal(again.status, "idle");
  });

  it("P3 due rows with no recorded admin erase nothing", async () => {
    const trip = await makeTrip("2019-12-31");
    const reply = await makeReply(trip, "No Actor");
    const ghost = `psr-${RUN}-ghost`;
    await putSetting("10", ghost);
    const res = await runGuestDataRetention({ now: new Date("2030-01-01T00:00:00Z"), tripIds: [trip] });
    assert.equal(res.status, "error");
    assert.equal(res.erased, 0);
    assert.equal((res as any).error, GUEST_ERASE_AUDIT_MISSING);
    assert.equal(await exists("plan_share_rsvps", reply), true);
  });
});
