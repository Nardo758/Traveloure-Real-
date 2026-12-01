/**
 * Migration 454 — /admin/qa-checklist shows the SERVER-saved progress and the last run's failing check ids.
 * The progress row is seeded in the database for the real admin account; the last-run reply is stubbed with
 * `failingCheckIds`, which is the field the route now returns.
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { loginAs } from "../utils/auth";
import { adminAccount } from "../fixtures/test-accounts";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/admin-captures");
const dbUrl = process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/traveloure";
const testerName = `Spec QA ${randomUUID().slice(0, 8)}`;

test("admin 454: saved progress and failing check ids", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  try {
    const admin = await db.query(`SELECT id FROM users WHERE email = $1`, [adminAccount.email]);
    const adminId = admin.rows[0].id;
    await db.query(
      `INSERT INTO qa_checklist_progress (admin_user_id, statuses, notes, tester, started_at, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, now() - interval '2 hours', now())
       ON CONFLICT (admin_user_id) DO UPDATE SET statuses = EXCLUDED.statuses, notes = EXCLUDED.notes, tester = EXCLUDED.tester`,
      [
        adminId,
        JSON.stringify({ "A1": "pass", "A2": "fail", "A3": "partial" }),
        JSON.stringify({ A2: "saved note from the server" }),
        testerName,
      ],
    );

    // A REAL snapshot: the endpoint reads qa_run_snapshots.results and computes failingCheckIds itself.
    await db.query(`DELETE FROM qa_run_snapshots WHERE triggered_by = 'spec'`);
    const snapshot = await db.query(
      `INSERT INTO qa_run_snapshots (ran_at, triggered_by, results, pass_count, fail_count, partial_count, total_count)
       VALUES (now() + interval '1 day', 'spec', $1::jsonb, 3, 2, 0, 5) RETURNING id`,
      [JSON.stringify({ A1: { pass: true, detail: "" }, A2: { pass: false, detail: "spec fail" }, B3: { pass: false, detail: "spec fail" } })],
    );
    const snapshotId = snapshot.rows[0].id;
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAs(page, adminAccount.email, adminAccount.password);
    await page.goto(`${BASE}/admin/qa-checklist`);
    await expect(page.getByTestId("text-failing-check-ids")).toContainText("A2", { timeout: 30_000 });
    await expect(page.getByTestId("text-failing-check-ids")).toContainText("B3");
    await expect
      .poll(async () => page.locator("input").evaluateAll((els, name) => els.some((e) => (e as HTMLInputElement).value === name), testerName))
      .toBe(true);
    await page.getByTestId("text-failing-check-ids").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "qa-checklist-progress-1280.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("text-failing-check-ids").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "qa-checklist-progress-390.png") });
  } finally {
    await db.query(`DELETE FROM qa_checklist_progress WHERE tester = $1`, [testerName]);
    await db.query(`DELETE FROM qa_run_snapshots WHERE triggered_by = 'spec'`).catch(() => {});
    await db.end();
  }
});
