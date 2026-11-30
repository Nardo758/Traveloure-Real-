/**
 * Migration 453 — /admin/reconciliation shows the operator's "known test" adjudication.
 *
 * The exception payload is stubbed (no Stripe, no DB): one row already suppressed and one real drift row.
 * Captures: the "Known test" badge, the hide/show filter, and Undo restoring the row to an alert.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { loginAs } from "../utils/auth";
import { adminAccount } from "../fixtures/test-accounts";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/admin-captures");

type Row = Record<string, any>;

async function stubSuppressions(page: Page) {
  const suppressed: Row = {
    id: "exc-known",
    run_id: "run-1",
    detected_at: new Date().toISOString(),
    rail: "cart",
    kind: "pi_succeeded_booking_missing",
    severity: "warning",
    booking_id: "sb-known",
    payment_intent_id: "pi_test_known",
    charge_id: null,
    expected_amount: null,
    actual_amount: "12.00",
    currency: "usd",
    details: {},
    suppression_id: "sup-1",
    suppression_reason: "known_test",
    suppression_note: "QA booking",
    suppressed_at: new Date().toISOString(),
  };
  const real: Row = {
    id: "exc-real",
    run_id: "run-1",
    detected_at: new Date().toISOString(),
    rail: "legacy",
    kind: "charge_without_payment",
    severity: "critical",
    booking_id: "b-real",
    payment_intent_id: "pi_live_real",
    charge_id: null,
    expected_amount: "99.00",
    actual_amount: "0.00",
    currency: "usd",
    details: {},
    suppression_id: null,
  };
  let rows = [suppressed, real];
  let suppressedRow = suppressed;
  const lastRun = {
    id: "run-1",
    started_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    triggered_by: "schedule",
    status: "completed",
    window_start: new Date().toISOString(),
    scanned_payment_intents: 4,
    scanned_charges: 4,
    scanned_refunds: 0,
    scanned_cart_bookings: 2,
    scanned_legacy_bookings: 2,
    checked_ready_made_purchases: 0,
    ready_made_announce_hand_offs: 0,
    exceptions_detected: 2,
    exceptions_new: 0,
    promoted: 0,
    note: null,
  };
  await page.route("**/api/admin/reconciliation/exceptions**", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ exceptions: rows, count: rows.length, lastRun, note: "stubbed for the capture" }) });
    }
    if (route.request().method() === "POST") {
      suppressedRow = { ...suppressedRow, suppression_id: "sup-1", suppression_reason: "known_test", suppression_note: "QA booking", suppressed_at: new Date().toISOString() };
      rows = rows.map((r) => (r.id === "exc-known" ? suppressedRow : r));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ suppression: { id: "sup-1" } }) });
    }
    return route.continue();
  });
  await page.route("**/api/admin/reconciliation/exceptions/*/suppression", (route) => {
    if (route.request().method() === "DELETE") {
      suppressedRow = { ...suppressedRow, suppression_id: null, suppression_reason: null, suppression_note: null, suppressed_at: null };
      rows = rows.map((r) => (r.id === "exc-known" ? suppressedRow : r));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ undone: true }) });
    }
    return route.continue();
  });
}

test("admin 453: known-test badge, filter and undo", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await stubSuppressions(page);
  await loginAs(page, adminAccount.email, adminAccount.password);
  await page.goto(`${BASE}/admin/reconciliation`);
  const badge = page.getByTestId("badge-known-test-exc-known");
  await expect(badge).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("row-drift-exc-real")).toBeVisible();
  await badge.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "drift-suppression-badge-1280.png") });

  // filter: hiding suppressed rows leaves only the real drift
  await page.getByTestId("checkbox-hide-suppressed").check();
  await expect(page.getByTestId("row-drift-exc-known")).toHaveCount(0);
  await expect(page.getByTestId("row-drift-exc-real")).toBeVisible();
  await page.getByTestId("label-hide-suppressed").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "drift-suppression-filter-1280.png") });
  await page.getByTestId("checkbox-hide-suppressed").uncheck();

  // undo: the badge goes and the row is a plain alert again
  await page.getByTestId("button-undo-known-exc-known").click();
  await expect(page.getByTestId("badge-known-test-exc-known")).toHaveCount(0, { timeout: 15_000 });
  await page.getByTestId("row-drift-exc-known").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "drift-suppression-undo-1280.png") });
});
