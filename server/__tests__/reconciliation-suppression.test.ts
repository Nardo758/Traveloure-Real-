/**
 * Migration 453 — Stripe reconciliation drift-alert suppression.
 *
 * A suppression is an OPERATOR ADJUDICATION: the append-only exception fact is untouched, and only the
 * daily admin digest changes. These tests pin the three behaviours the lane exists for:
 *   - a suppressed row is skipped in the digest;
 *   - real (unsuppressed) drift still alerts;
 *   - UNDO (deleting the suppression row) restores the alert on the next pass.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterUnsuppressed, reconciliationDigest } from "../services/reconciliation-suppression";

const exceptions = [
  { id: "exc-test", kind: "pi_succeeded_booking_missing", rail: "cart", bookingId: "sb-1", actualAmount: "12.00" },
  { id: "exc-real", kind: "charge_without_payment", rail: "legacy", paymentIntentId: "pi_live", actualAmount: "99.00" },
];

test("[453] a suppressed row is skipped in the digest, real drift still alerts", () => {
  const suppressed = new Set(["exc-test"]);
  const kept = filterUnsuppressed(exceptions, suppressed);
  assert.deepEqual(kept.map((e) => e.id), ["exc-real"], "only the unsuppressed fact is digested");
  const digest = reconciliationDigest(kept, 2);
  assert.ok(digest, "real drift still alerts");
  assert.match(digest!.message, /^1 payment\/booking drift exception/);
  assert.equal(JSON.parse(digest!.reason).length, 1);
  assert.equal(JSON.parse(digest!.reason)[0].type, "charge_without_payment");
  console.log("[453] suppressed skipped, real drift alerts");
});

test("[453] when every row is suppressed NO notification is written", () => {
  const kept = filterUnsuppressed(exceptions, new Set(exceptions.map((e) => e.id)));
  assert.equal(kept.length, 0);
  assert.equal(reconciliationDigest(kept, 0), null, "nothing unsuppressed => no digest at all");
  console.log("[453] all-suppressed => no notification");
});

test("[453] UNDO restores the alert (the suppression row is deleted, the fact is not)", () => {
  const suppressed = new Set(["exc-test"]);
  assert.equal(filterUnsuppressed(exceptions, suppressed).length, 1);
  suppressed.delete("exc-test"); // DELETE ... WHERE exception_id = ...
  const after = filterUnsuppressed(exceptions, suppressed);
  assert.equal(after.length, 2, "both facts alert again once the suppression row is gone");
  assert.ok(reconciliationDigest(after, 0), "the digest is written again");
  console.log("[453] undo restores the alert");
});
