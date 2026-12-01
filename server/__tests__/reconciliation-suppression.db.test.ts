/**
 * Migration 453 — the REAL path: the job's own digest function plus the suppression write paths the
 * admin routes call. No pure-helper stand-ins.
 *
 *   A. a suppressed drift fact is skipped by notifyDigest (no notification row written at all when
 *      nothing unsuppressed is left);
 *   B. real lingering drift with no suppression row alerts on every pass;
 *   C. UNDO (deleting the suppression row) restores the alert.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { adminNotifications, reconciliationExceptions, reconciliationRuns } from "@shared/schema";
import { notifyDigest } from "../jobs/stripeReconciliation";
import {
  suppressExceptionForAdmin,
  suppressedDedupeKeys,
  undoSuppressionForAdmin,
} from "../services/reconciliation-suppression";

const hasDb = !!process.env.DATABASE_URL;
const runId = randomUUID();
const suppressedKey = `test-453-suppressed-${randomUUID()}`;
const realKey = `test-453-real-${randomUUID()}`;
let suppressedId = "";
let realId = "";
let adminId = "";
let createdAdminId = "";

before(async () => {
  if (!hasDb) return;
  // A throwaway admin actor: db-suites starts from a fresh database, so the fixture is created here
  // (and deleted below) rather than assumed to be seeded.
  const admin = await db.execute(sql`
    INSERT INTO users (email, password, role, first_name, last_name, created_at)
    VALUES (${`spec-453-${randomUUID()}@traveloure.test`}, 'x', 'platform_admin', 'Spec', 'Admin', now())
    RETURNING id
  `);
  adminId = String((admin.rows[0] as any).id);
  createdAdminId = adminId;
  await db.insert(reconciliationRuns).values({
    id: runId,
    startedAt: new Date(),
    finishedAt: new Date(),
    triggeredBy: "test",
    status: "completed",
    windowStart: new Date(),
  } as any);
  const inserted = await db
    .insert(reconciliationExceptions)
    .values([
      { runId, rail: "cart", kind: "pi_succeeded_booking_missing", severity: "warning", dedupeKey: suppressedKey, bookingId: "sb-453" },
      { runId, rail: "legacy", kind: "charge_without_payment", severity: "critical", dedupeKey: realKey, bookingId: "b-453" },
    ] as any)
    .returning({ id: reconciliationExceptions.id, dedupeKey: reconciliationExceptions.dedupeKey });
  suppressedId = inserted.find((r) => r.dedupeKey === suppressedKey)!.id;
  realId = inserted.find((r) => r.dedupeKey === realKey)!.id;
});

after(async () => {
  if (!hasDb) return;
  await db.delete(adminNotifications).where(inArray(adminNotifications.message, []) as any).catch(() => {});
  await db.delete(reconciliationExceptions).where(eq(reconciliationExceptions.runId, runId));
  await db.delete(reconciliationRuns).where(eq(reconciliationRuns.id, runId));
  if (createdAdminId) await db.execute(sql`DELETE FROM users WHERE id = ${createdAdminId}`);
});

test("[453 db] suppressed drift is skipped; real drift alerts; undo restores", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set");
  const exceptions = [
    { dedupeKey: suppressedKey, kind: "pi_succeeded_booking_missing", rail: "cart" as const },
    { dedupeKey: realKey, kind: "charge_without_payment", rail: "legacy" as const },
  ];
  const startedAt = new Date().toISOString();
  const countNotifications = async () => {
    const rows = await db.execute(sql`
      SELECT count(*)::int AS n FROM admin_notifications
      WHERE type = 'reconciliation_mismatch' AND created_at >= now() - interval '5 minutes' 
    `);
    return Number((rows.rows[0] as any).n);
  };

  // suppress the known test item through the SAME path the admin route calls
  const outcome = await suppressExceptionForAdmin({ exceptionId: suppressedId, actorUserId: adminId, reason: "known_test", note: "QA booking" });
  assert.equal(outcome.ok, true);
  assert.deepEqual(await suppressedDedupeKeys([suppressedKey, realKey]), [suppressedKey]);

  const before = await countNotifications();
  await notifyDigest(exceptions as any, 1);
  const afterFirst = await countNotifications();
  assert.equal(afterFirst, before + 1, "the real drift still alerts");
  const latest = await db.execute(sql`SELECT reason FROM admin_notifications WHERE type = 'reconciliation_mismatch' ORDER BY created_at DESC LIMIT 1`);
  const reason = String((latest.rows[0] as any).reason);
  assert.match(reason, /charge_without_payment/, "the digest names the real drift's kind");
  assert.doesNotMatch(reason, /pi_succeeded_booking_missing/, "the suppressed fact is absent from the digest");

  // suppress BOTH: nothing unsuppressed is left => no notification is written
  const second = await suppressExceptionForAdmin({ exceptionId: realId, actorUserId: adminId, reason: "known_test", note: null });
  assert.equal(second.ok, true);
  const beforeAll = await countNotifications();
  await notifyDigest(exceptions as any, 0);
  assert.equal(await countNotifications(), beforeAll, "all-suppressed pass writes no notification");

  // UNDO both: the alert comes back
  assert.equal((await undoSuppressionForAdmin({ exceptionId: suppressedId })).ok, true);
  assert.equal((await undoSuppressionForAdmin({ exceptionId: realId })).ok, true);
  await notifyDigest(exceptions as any, 0);
  assert.equal(await countNotifications(), beforeAll + 1, "undo restores the alert");
});
