/**
 * Migration 454 — QA checklist progress on the server.
 *
 * Real DB path: save/read/update/clear for one admin, the one-time localStorage import rule, and the
 * failing check ids read from qa_run_snapshots.results. The admin guard is pinned statically: both
 * endpoints must sit behind isAuthenticated + isAdminRole in admin.routes.ts.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db";
import {
  clearQaProgress,
  failingCheckIds,
  readQaProgress,
  saveQaProgress,
  shouldImportLocalStorage,
} from "../services/qa-checklist-progress";

const hasDb = !!process.env.DATABASE_URL;
let adminId = "";

before(async () => {
  if (!hasDb) return;
  const r = await db.execute(sql`
    INSERT INTO users (email, password, role, first_name, last_name)
    VALUES (${`spec-454-${randomUUID()}@traveloure.test`}, 'x', 'platform_admin', 'Spec', 'QA')
    RETURNING id
  `);
  adminId = String((r.rows[0] as any).id);
});

after(async () => {
  if (!hasDb || !adminId) return;
  await clearQaProgress(adminId);
  await db.execute(sql`DELETE FROM users WHERE id = ${adminId}`);
});

test("[454 db] progress round-trips, imports once, clears, and names failing checks", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set");
  assert.equal(await readQaProgress(adminId), null);
  // one-time import rule
  assert.equal(shouldImportLocalStorage(null, true), true);
  assert.equal(shouldImportLocalStorage({ adminUserId: adminId }, true), false);
  assert.equal(shouldImportLocalStorage(null, false), false);

  const saved = await saveQaProgress(adminId, {
    statuses: { "A1": "pass", "A2": "fail" },
    notes: { A2: "needs a fix" },
    tester: "Spec QA",
    startedAt: "2026-11-30T10:00:00.000Z",
  });
  assert.equal(saved.tester, "Spec QA");
  const read = await readQaProgress(adminId);
  assert.deepEqual(read?.statuses, { "A1": "pass", "A2": "fail" });
  assert.deepEqual(read?.notes, { A2: "needs a fix" });

  const updated = await saveQaProgress(adminId, { statuses: { A1: "pass" }, notes: {}, tester: "Spec QA" });
  assert.deepEqual(updated.statuses, { A1: "pass" });

  await clearQaProgress(adminId);
  assert.equal(await readQaProgress(adminId), null);

  assert.deepEqual(
    failingCheckIds({ A1: { pass: true, detail: "" }, B2: { pass: false, detail: "x" }, C3: { pass: false, detail: "y" } }),
    ["B2", "C3"],
  );
  console.log("[454] progress round-trip, import rule and failing ids");
});

test("[454 static] both endpoints sit behind the admin guard", () => {
  const src = readFileSync(path.join(process.cwd(), "server/routes/admin.routes.ts"), "utf8");
  for (const route of [
    'router.get("/api/admin/qa/checklist-progress"',
    'router.put("/api/admin/qa/checklist-progress"',
    'router.delete("/api/admin/qa/checklist-progress"',
  ]) {
    const at = src.indexOf(route);
    assert.ok(at > 0, `${route} is registered`);
    const window = src.slice(at, at + 700);
    assert.match(window, /isAuthenticated/, `${route} requires a session`);
    assert.match(window, /isAdminRole\(/, `${route} requires an admin role`);
  }
});
