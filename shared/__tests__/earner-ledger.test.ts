/**
 * Batch M1 (AUDIT-BACKOFFICE-OPS.md): one earning, one ledger.
 *
 * Run with: npx tsx --test shared/__tests__/earner-ledger.test.ts
 *
 * These are the PURE halves of the three fixes: the role rule the mint reads (M1-1), the mismatch
 * rule the admin payout route refuses on (M1-3), and the fallback's own honesty. The database
 * halves are proven by the SQL-shape test beside this one and by the source-shape test over the
 * mint; what cannot be proven without a live database is stated in the lane report, not implied
 * here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EARNER_ROLES, EXPERT_ROLES, PROVIDER_ROLES, STAFF_ROLES } from "../roles";
import {
  EARNER_LEDGER_COPY,
  earnerLedgerForRole,
  earnerLedgerMismatch,
  mintLedgerForRole,
} from "../earner-ledger";

test("every expert-family role earns in the expert ledger, and no other", () => {
  for (const role of EXPERT_ROLES) {
    assert.equal(earnerLedgerForRole(role), "expert", `${role} should be an expert earner`);
  }
});

test("every provider role earns in the provider ledger, and no other", () => {
  for (const role of PROVIDER_ROLES) {
    assert.equal(earnerLedgerForRole(role), "provider", `${role} should be a provider earner`);
  }
});

test("the two ledgers are disjoint over the whole earner vocabulary", () => {
  // The bug this lane fixes was one user id holding a row in BOTH tables. The rule that makes that
  // impossible is that no role resolves to two ledgers, so assert it over the real vocabulary
  // rather than over a hand-written list, which is what drifted last time (shared/roles.ts).
  const seen = new Map<string, string>();
  for (const role of EARNER_ROLES) {
    const ledger = earnerLedgerForRole(role);
    assert.ok(ledger !== null, `${role} is an earner role and must place in a ledger`);
    seen.set(role, ledger);
  }
  assert.equal(seen.size, EARNER_ROLES.length);
});

test("a bare 'provider' is not a stored role and places nowhere", () => {
  // shared/roles.ts records that `role === "provider"` is always false against the stored value.
  // A rule that accepted it would place a non-existent role in a real ledger.
  assert.equal(earnerLedgerForRole("provider"), null);
});

test("staff, travelers and an absent role place in neither ledger", () => {
  for (const role of STAFF_ROLES) {
    assert.equal(earnerLedgerForRole(role), null, `${role} does not earn`);
  }
  for (const role of ["user", "executive_assistant", "", "nonsense", null, undefined]) {
    assert.equal(earnerLedgerForRole(role as any), null, `${String(role)} does not earn`);
  }
});

test("a mismatch is only ever reported against a role that really places elsewhere", () => {
  assert.equal(earnerLedgerMismatch("service_provider", "expert"), true);
  assert.equal(earnerLedgerMismatch("local_expert", "provider"), true);
  assert.equal(earnerLedgerMismatch("service_provider", "provider"), false);
  assert.equal(earnerLedgerMismatch("local_expert", "expert"), false);
});

test("an unplaceable role is an unknown, never a mismatch in either direction", () => {
  // The refusal copy says "this account earns in the other ledger". For a staff or traveler
  // account that sentence would be false, so the route refuses those on their own ground
  // (notAnEarner) and this predicate must not claim them.
  for (const named of ["expert", "provider"] as const) {
    assert.equal(earnerLedgerMismatch("admin", named), false);
    assert.equal(earnerLedgerMismatch("user", named), false);
    assert.equal(earnerLedgerMismatch(null, named), false);
  }
});

test("the mint places a role it knows, and stamps no basis on the row", () => {
  assert.deepEqual(mintLedgerForRole("service_provider"), { ledger: "provider", placedByRole: true, basis: "" });
  assert.deepEqual(mintLedgerForRole("local_expert"), { ledger: "expert", placedByRole: true, basis: "" });
});

test("the mint's fallback is the provider ledger, is flagged, and says so on the row", () => {
  for (const role of ["admin", "user", null, undefined]) {
    const choice = mintLedgerForRole(role as any);
    assert.equal(choice.ledger, "provider", "the fallback ledger is where the booking's own figure lives");
    assert.equal(choice.placedByRole, false, "the caller must be able to see the fallback was taken");
    assert.equal(choice.basis, EARNER_LEDGER_COPY.unplaceableMintBasis);
    assert.notEqual(choice.basis, "", "a silent fallback is the thing this flag exists to prevent");
  }
});

test("the mint never answers with two ledgers", () => {
  // The whole defect in one assertion: the decision is a single value, so there is no state in
  // which a caller can read it as "both".
  const choices = [...EARNER_ROLES, "admin", "user", null].map((r) => mintLedgerForRole(r as any));
  for (const choice of choices) {
    assert.ok(choice.ledger === "expert" || choice.ledger === "provider");
  }
});
