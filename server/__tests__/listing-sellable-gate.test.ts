/**
 * A listing that is not on sale may not be bought (live QA, Dec 12 2026).
 *
 * THE HOLE. Every public read gates on approved + active, so an unapproved listing is a 404 to a
 * traveler browsing. Both cart add rails and `POST /api/checkout` asked neither column: the add
 * takes a `serviceId` from the body and only checked that the row EXISTS, so a listing whose own
 * detail page answers 404 was added at 201, charged at 201 and minted a booking with a real
 * PaymentIntent. `POST /api/bookings` asked the `status` half only.
 *
 * It was the top-level version of something the rail already refused one level in: the bundle
 * re-verify turns away a COMPONENT that is not approved+active ("F2: no unapproved service hides
 * inside a sellable bundle"), and the archived gate beside it names the remainder of the gap in its
 * own words ("paused/unapproved mid-cart behavior is unchanged by this lane").
 *
 * G1-G4 are the predicate. G5-G8 are the four rails' structure: each must consult the ONE predicate
 * and refuse BEFORE any claim, booking row or Stripe call (§15b).
 *
 * Run: npx tsx --test server/__tests__/listing-sellable-gate.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { listingIsSellable, UNSELLABLE_LISTING_REFUSAL } from "../services/buy-action-payload";

const ROOT = resolve(import.meta.dirname, "..", "..");

/** Comments stripped: an assertion about code must not be satisfied by the prose describing it. */
function codeOf(relPath: string): string {
  return readFileSync(join(ROOT, relPath), "utf8")
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trim();
      return t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");
}

test("G1 approved and active is the only sellable pair", () => {
  assert.equal(listingIsSellable({ approvalStatus: "approved", status: "active" }), true);
});

test("G2 an unapproved listing is refused, however active it is", () => {
  for (const approvalStatus of ["submitted", "draft", "rejected", "", null, undefined]) {
    assert.equal(
      listingIsSellable({ approvalStatus, status: "active" }),
      false,
      `approval_status=${String(approvalStatus)} must not be sellable`,
    );
  }
});

test("G3 an approved listing that is not active is refused too", () => {
  for (const status of ["draft", "paused", "archived", "", null, undefined]) {
    assert.equal(
      listingIsSellable({ approvalStatus: "approved", status }),
      false,
      `status=${String(status)} must not be sellable`,
    );
  }
});

test("G4 an absent row is not sellable, and the refusal names no column", () => {
  assert.equal(listingIsSellable(null), false);
  assert.equal(listingIsSellable(undefined), false);
  // A buyer is not told whether it is awaiting review or paused: that is the seller's business.
  const said = `${UNSELLABLE_LISTING_REFUSAL.reason} ${UNSELLABLE_LISTING_REFUSAL.message}`.toLowerCase();
  for (const leak of ["approval", "submitted", "review", "paused", "draft", "rejected"]) {
    assert.ok(!said.includes(leak), `the refusal must not say "${leak}"`);
  }
});

test("G5 checkout refuses an unsellable line in the pre-flight block, before any claim", () => {
  const code = codeOf("server/routes/payments.routes.ts");
  assert.match(code, /listingIsSellable/, "checkout must consult the one predicate");
  assert.match(code, /UNSELLABLE_LISTING_REFUSAL\.reason/, "and answer in the one vocabulary");
  // It must sit with its archived and priceless siblings, which the rail documents as running
  // before any slot claim, booking row or Stripe call. Position is read against those siblings
  // rather than against the file, because `createPaymentIntent` also appears in earlier routes.
  const gate = code.indexOf("listingIsSellable(item.service)");
  const archived = code.indexOf('item.service?.status === "archived"');
  const priceless = code.indexOf("!hasPublishedPrice(item.service.price)");
  const bundleReverify = code.indexOf("bundle_component_unavailable");
  assert.ok(gate > 0, "the checkout gate should be there");
  assert.ok(archived > 0 && priceless > 0, "its two pre-flight siblings should still be there");
  assert.ok(gate > archived && gate > priceless, "it belongs in that same pre-flight block");
  assert.ok(gate < bundleReverify, "and ahead of the bundle re-verify, so nothing is claimed first");
});

test("G6 both cart add rails refuse before the row is written", () => {
  const code = codeOf("server/routes.ts");
  // Three consultations in this file: the two add rails' `if (!listingIsSellable(service))` and the
  // booking birth rail's `!service || !listingIsSellable(service)` (G7).
  const addRailGates = code.match(/if \(!listingIsSellable\(service\)\) \{/g) ?? [];
  assert.equal(addRailGates.length, 2, "POST /api/cart and POST /api/cart/items each consult the predicate");
  assert.match(code, /UNSELLABLE_LISTING_REFUSAL\.message/, "with the shared sentence");
  // Each refuses before the single cart writer runs.
  for (const m of code.matchAll(/if \(!listingIsSellable\(service\)\) \{/g)) {
    const after = code.slice(m.index!, m.index! + 300);
    assert.match(after, /res\.status\(400\)/, "the add rails answer 400, their siblings' code");
  }
});

test("G7 the booking birth rail asks both columns, not just status", () => {
  const code = codeOf("server/routes.ts");
  assert.match(code, /!service \|\| !listingIsSellable\(service\)/, "it consults the predicate");
  // The status-only half must be gone from THAT rail. A public read that asks both columns in one
  // expression (`... status !== "active" || ... approvalStatus !== "approved"`) is a different thing and
  // is left alone, so the check is for a status test with no approval test beside it.
  const statusOnly = [...code.matchAll(/!service \|\| service\.status !== "active"([^\n]*)/g)].filter(
    (m) => !m[1]!.includes("approvalStatus"),
  );
  assert.equal(statusOnly.length, 0, "no rail may gate on status alone, or an unapproved listing still passes");
});

test("G8 the predicate has one home, and no rail restates the pair inline", () => {
  // The rails this lane touched must not carry their own copy of the condition.
  const payments = codeOf("server/routes/payments.routes.ts");
  const added = payments.match(/approvalStatus !== "approved"/g) ?? [];
  // The three that predate this lane stay (bundle components, rooms, properties); the point is that
  // the top-level line gate did not become a fourth.
  assert.ok(added.length <= 3, `expected at most the three pre-existing inline checks, found ${added.length}`);
});
