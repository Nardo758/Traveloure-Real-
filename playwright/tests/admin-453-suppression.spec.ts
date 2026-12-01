/**
 * Migration 453 — /admin/reconciliation against the REAL routes and a REAL exception row.
 *
 * No stubs: the spec seeds one reconciliation run + two exceptions in the database, one of them
 * suppressed through the same table the admin route writes, then drives the page's own
 * POST/DELETE suppression endpoints.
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

const runId = randomUUID();
const knownKey = `spec-453-known-${randomUUID()}`;
const realKey = `spec-453-real-${randomUUID()}`;
let knownId = "";
let realId = "";

test("admin 453: known-test badge, note box, filter and undo on the real routes", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO reconciliation_runs (id, started_at, finished_at, triggered_by, status, window_start)
       VALUES ($1, now(), now(), 'spec', 'completed', now())`,
      [runId],
    );
    const ins = await db.query(
      `INSERT INTO reconciliation_exceptions (run_id, rail, kind, severity, dedupe_key, booking_id, payment_intent_id, actual_amount, currency)
       VALUES ($1,'cart','pi_succeeded_booking_missing','warning',$2,'sb-spec-453','pi_test_known',12.00,'usd'),
              ($1,'legacy','charge_without_payment','critical',$3,'b-spec-453','pi_live_real',99.00,'usd')
       RETURNING id, dedupe_key`,
      [runId, knownKey, realKey],
    );
    for (const row of ins.rows) {
      if (row.dedupe_key === knownKey) knownId = row.id;
      if (row.dedupe_key === realKey) realId = row.id;
    }
    const admin = await db.query(`SELECT id FROM users WHERE email = $1`, [adminAccount.email]);
    // seed the "already adjudicated" row exactly as the route would (same table, same key)
    await db.query(
      `INSERT INTO reconciliation_exception_suppressions (exception_id, dedupe_key, reason, note, actor_user_id)
       VALUES ($1, $2, 'known_test', 'QA booking', $3)`,
      [knownId, knownKey, admin.rows[0].id],
    );

    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAs(page, adminAccount.email, adminAccount.password);
    await page.goto(`${BASE}/admin/reconciliation`);

    const badge = page.getByTestId(`badge-known-test-${knownId}`);
    await expect(badge).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`text-known-note-${knownId}`)).toContainText("QA booking");
    await expect(page.getByTestId(`text-known-date-${knownId}`)).toBeVisible();
    await badge.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "drift-suppression-badge-1280.png") });

    // the note box with Save / Cancel, on the unsuppressed row
    await page.getByTestId(`button-mark-known-${realId}`).click();
    await expect(page.getByTestId(`input-known-note-${realId}`)).toBeVisible();
    await page.getByTestId(`input-known-note-${realId}`).fill("Stripe test-mode charge, QA-42");
    const box = page.getByTestId(`input-known-note-${realId}`);
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "drift-suppression-note-box-1280.png") });

    // Save writes through the REAL POST route, then the filter hides both suppressed rows
    await page.getByTestId(`button-save-known-${realId}`).click();
    await expect(page.getByTestId(`badge-known-test-${realId}`)).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("checkbox-hide-suppressed").check();
    await expect(page.getByTestId(`row-drift-${realId}`)).toHaveCount(0);
    await page.screenshot({ path: path.join(OUT, "drift-suppression-filter-1280.png") });
    await page.getByTestId("checkbox-hide-suppressed").uncheck();

    // Undo through the REAL DELETE route: the badge goes, the fact stays
    await page.getByTestId(`button-undo-known-${realId}`).click();
    await expect(page.getByTestId(`badge-known-test-${realId}`)).toHaveCount(0, { timeout: 15_000 });
    await page.getByTestId(`row-drift-${realId}`).scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "drift-suppression-undo-1280.png") });
  } finally {
    await db.query(`DELETE FROM reconciliation_exception_suppressions WHERE dedupe_key = ANY($1)`, [[knownKey, realKey]]);
    await db.query(`DELETE FROM reconciliation_exceptions WHERE run_id = $1`, [runId]);
    await db.query(`DELETE FROM reconciliation_runs WHERE id = $1`, [runId]);
    await db.end();
  }
});
