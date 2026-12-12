/**
 * M2-2 (AUDIT-BACKOFFICE-OPS.md batch M2): the stuck-payout verdict, proven with no database, no
 * Stripe key and no network.
 *
 * Run with: npx tsx --test shared/__tests__/payout-reconciliation.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECONCILIATION_KIND_LABELS, RECONCILIATION_RAILS } from "../reconciliation-kinds";
import {
  PAYOUT_AMOUNT_TOLERANCE_CENTS,
  STUCK_PAYOUT_HOURS,
  classifyStuckPayout,
  payoutIsStuck,
  transferAmountAgrees,
} from "../payout-reconciliation";

const row = (over: Partial<Parameters<typeof classifyStuckPayout>[0]> = {}) => ({
  payoutId: "po_1",
  ledger: "provider" as const,
  ownerId: "user_1",
  amountDollars: 120,
  transferRefOnRow: null,
  parkedSince: "2026-12-10T00:00:00.000Z",
  ...over,
});

test("the payout rail is part of the declared vocabulary", () => {
  assert.ok((RECONCILIATION_RAILS as readonly string[]).includes("payout"));
});

test("both payout kinds carry a sentence that is not the identifier spelled back", () => {
  for (const kind of ["payout_processing_transfer_found", "payout_processing_no_transfer"] as const) {
    const label = RECONCILIATION_KIND_LABELS[kind];
    assert.ok(label && label.length > 0, `${kind} has a label`);
    assert.notEqual(label, kind, `${kind}'s label is prose, not the enum name`);
  }
});

test("a transfer Stripe holds for the payout is CRITICAL: real money left the platform", () => {
  const v = classifyStuckPayout(row(), { id: "tr_1", amount: 12000, currency: "usd" });
  assert.equal(v.kind, "payout_processing_transfer_found");
  assert.equal(v.severity, "critical");
  assert.equal(v.actualAmount, 120);
  assert.equal(v.amountsAgree, true);
  assert.equal(v.details.transferId, "tr_1");
  assert.match(String(v.details.explanation), /money left the platform/);
});

test("no transfer is a WARNING: nothing was taken, but the earner cannot be paid", () => {
  const v = classifyStuckPayout(row(), null);
  assert.equal(v.kind, "payout_processing_no_transfer");
  assert.equal(v.severity, "warning");
  assert.equal(v.actualAmount, null);
  assert.equal(v.amountsAgree, null);
  assert.match(String(v.details.explanation), /cannot be paid at all/);
});

test("the no-transfer verdict says what it actually checked, not that no transfer exists", () => {
  // The scan reads a window. Claiming "Stripe has no transfer" would be a claim about all of
  // Stripe from a window's worth of evidence.
  const v = classifyStuckPayout(row(), null);
  assert.match(String(v.details.explanation), /in the scanned\s+window/);
  assert.match(String(v.details.explanation), /on the evidence available/);
});

test("a transfer for a DIFFERENT amount is reported and flagged, never quietly accepted", () => {
  const v = classifyStuckPayout(row({ amountDollars: 120 }), { id: "tr_2", amount: 9500, currency: "usd" });
  assert.equal(v.amountsAgree, false);
  assert.equal(v.expectedAmount, 120);
  assert.equal(v.actualAmount, 95);
  assert.match(String(v.details.explanation), /DISAGREE/);
});

test("amounts within a cent are the same money; a cent beyond is not", () => {
  assert.equal(transferAmountAgrees(12000, 120), true);
  assert.equal(transferAmountAgrees(12001, 120), true, "one cent over is inside the tolerance");
  assert.equal(transferAmountAgrees(11999, 120), true, "one cent under is too");
  assert.equal(transferAmountAgrees(12002, 120), false);
  assert.equal(PAYOUT_AMOUNT_TOLERANCE_CENTS, 1);
});

test("the comparison is in integer cents, so no dollar amount lands on a float edge", () => {
  // The first draft compared dollars and got 120.01 against 120 wrong. Walk a range of cent
  // amounts: each must agree with itself exactly, whatever the binary expansion of its dollars.
  for (let cents = 1; cents <= 2000; cents += 7) {
    assert.equal(transferAmountAgrees(cents, cents / 100), true, `${cents} cents agrees with itself`);
    assert.equal(transferAmountAgrees(cents + 2, cents / 100), false, `${cents} cents rejects two cents out`);
  }
});

test("the dedupe key is per ledger AND per payout, so a month of drift is one row", () => {
  const a = classifyStuckPayout(row({ ledger: "provider", payoutId: "po_9" }), null);
  const b = classifyStuckPayout(row({ ledger: "expert", payoutId: "po_9" }), null);
  assert.notEqual(a.dedupeKey, b.dedupeKey, "one id space must not shadow the other");
  const again = classifyStuckPayout(row({ ledger: "provider", payoutId: "po_9" }), null);
  assert.equal(a.dedupeKey, again.dedupeKey, "the same fact is the same row on every pass");
});

test("the two kinds never share a dedupe key for one payout", () => {
  const found = classifyStuckPayout(row(), { id: "tr_3", amount: 12000 });
  const missing = classifyStuckPayout(row(), null);
  assert.notEqual(found.dedupeKey, missing.dedupeKey);
});

test("the verdict carries evidence and no instruction to write anything", () => {
  // DETECT, DON'T REPAIR: the shape of the answer is a finding, not a command. If a future edit
  // adds an action to this rule, this assertion is what notices.
  const v = classifyStuckPayout(row(), { id: "tr_4", amount: 12000 });
  assert.deepEqual(
    Object.keys(v).sort(),
    ["actualAmount", "amountsAgree", "currency", "dedupeKey", "details", "expectedAmount", "kind", "severity"],
  );
  assert.match(String(v.details.explanation), /moves no money/);
});

test("a payout parked longer than the window is stuck; a fresh one is not", () => {
  const now = new Date("2026-12-11T12:00:00.000Z");
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);
  assert.equal(payoutIsStuck(hoursAgo(STUCK_PAYOUT_HOURS + 1), now), true);
  assert.equal(payoutIsStuck(hoursAgo(STUCK_PAYOUT_HOURS), now), true, "exactly at the window counts");
  assert.equal(payoutIsStuck(hoursAgo(0), now), false, "a payout that just started is not drift");
});

test("a payout processing with NO timestamp is included, never skipped", () => {
  // Skipping it would hide the least explicable case: processing, and nothing says since when.
  const now = new Date("2026-12-11T12:00:00.000Z");
  assert.equal(payoutIsStuck(null, now), true);
  assert.equal(payoutIsStuck(undefined, now), true);
});

test("a Date and an ISO string parkedSince both record as a string", () => {
  const asDate = classifyStuckPayout(row({ parkedSince: new Date("2026-12-01T10:00:00.000Z") }), null);
  assert.equal(asDate.details.parkedSince, "2026-12-01T10:00:00.000Z");
  const asNull = classifyStuckPayout(row({ parkedSince: null }), null);
  assert.equal(asNull.details.parkedSince, null, "absent stays absent, never a made-up date");
});
