/**
 * Batch M1 (AUDIT-BACKOFFICE-OPS.md): the rails, proven without a database.
 *
 * Run with: npx tsx --test server/__tests__/earner-ledger-rails.test.ts
 *
 * Two kinds of proof here, and the limit of each is stated:
 *
 *   1. THE CROSS-LEDGER PREDICATE IS RENDERED, not executed. `PgDialect` turns the fragment into
 *      the SQL Postgres would receive, so this proves the predicate asks the right question of the
 *      right table and treats a reservation as settled. It does not prove Postgres answers it as
 *      expected on real rows; that needs the database test named in the lane report.
 *
 *   2. THE MINT AND THE ADMIN PAYOUT ROUTE ARE READ AS SOURCE. The defect being guarded is
 *      structural (a second insert; a body value trusted; a missing audit call), and a structural
 *      guard is what catches it coming back. This is the shape `check-advisor-row-author.cjs` and
 *      `expert-work-protected.test.ts` already use in this repo. It cannot see behaviour: a rail
 *      present but mis-sequenced passes here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PgDialect } from "drizzle-orm/pg-core";
import { crossLedgerUnspentSql } from "../services/earner-ledger.service";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
const render = (ledger: "expert" | "provider") =>
  new PgDialect().sqlToQuery(crossLedgerUnspentSql(ledger, "owner-1")).sql.replace(/\s+/g, " ");

// -- 1. the predicate ----------------------------------------------------------------------------

test("the provider-ledger predicate asks the expert ledger about the same booking", () => {
  const sql = render("provider");
  assert.match(sql, /not exists/i);
  assert.match(sql, /"expert_earnings"/, "it must look in the OTHER ledger");
  assert.match(sql, /"reference_id" = "provider_earnings"\."source_id"/, "joined on the booking id, correlated to the outer row");
  assert.match(sql, /"reference_type" = \$\d/, "scoped to the booking-mint reference type");
});

test("the expert-ledger predicate asks the provider ledger about the same booking", () => {
  const sql = render("expert");
  assert.match(sql, /not exists/i);
  assert.match(sql, /"provider_earnings"/, "it must look in the OTHER ledger");
  assert.match(sql, /"source_id" = "expert_earnings"\."reference_id"/, "joined on the booking id, correlated to the outer row");
  assert.match(sql, /"source_type" = \$\d/, "scoped to the booking-mint source type");
});

test("a reservation counts as settled, not only a completed payout", () => {
  // A reserved row is money a Stripe call may already be relying on. Treating only `paid_out` as
  // settled would leave the exact race the in-ledger claim already closes.
  for (const ledger of ["provider", "expert"] as const) {
    const sql = render(ledger);
    assert.match(sql, /'paid_out'/, `${ledger}: a paid-out twin blocks`);
    assert.match(sql, /"payout_id" is not null/, `${ledger}: a reserved twin blocks too`);
  }
});

test("an earning that is not a booking mint is never filtered", () => {
  // A ready-made author credit, an affiliate commission, a tip and an adjustment have no twin by
  // construction. If the predicate did not let them through, the guard would quietly withhold
  // money that was never at risk.
  for (const ledger of ["provider", "expert"] as const) {
    assert.match(render(ledger), /is distinct from/, `${ledger}: a non-booking row passes on its own`);
  }
});

test("the owner is a bound parameter, never inlined", () => {
  for (const ledger of ["provider", "expert"] as const) {
    const q = new PgDialect().sqlToQuery(crossLedgerUnspentSql(ledger, "owner-1"));
    assert.ok(q.params.includes("owner-1"), `${ledger}: the owner id is passed as a parameter`);
    assert.doesNotMatch(q.sql, /owner-1/, `${ledger}: and never concatenated into the statement`);
  }
});

// -- 2. the mint writes to one ledger ------------------------------------------------------------

/** The completion mint's body: from its `providerEarningsAmount > 0` gate to the `return applied`. */
function mintBlock(): string {
  const source = read("server/storage.ts");
  const start = source.indexOf("if (providerEarningsAmount > 0) {");
  assert.ok(start > 0, "the completion mint's earnings block was not found; this test needs updating");
  const end = source.indexOf("return applied;", start);
  assert.ok(end > start, "the end of the mint block was not found; this test needs updating");
  return source.slice(start, end);
}

test("the mint inserts into each earnings ledger at most once", () => {
  const block = mintBlock();
  const providerInserts = block.match(/insert\(providerEarnings\)/g) ?? [];
  const expertInserts = block.match(/insert\(expertEarnings\)/g) ?? [];
  assert.equal(providerInserts.length, 1, "exactly one provider_earnings insert");
  assert.equal(expertInserts.length, 1, "exactly one expert_earnings insert");
});

test("the mint's two inserts are the arms of one choice, so only one can run", () => {
  // The regression this guards: the two inserts used to run one after the other, unconditionally,
  // for the same user id and amount. They are now the two arms of a single conditional, which is
  // what makes "both" unreachable rather than merely unlikely.
  const block = mintBlock();
  const choice = block.indexOf("ledger === 'expert'");
  const expertInsert = block.indexOf("insert(expertEarnings)");
  const providerInsert = block.indexOf("insert(providerEarnings)");
  assert.ok(choice > 0, "the ledger choice must be made before either insert");
  assert.ok(expertInsert > choice && providerInsert > choice, "both inserts sit inside the choice");
  assert.doesNotMatch(
    block,
    /provider may be an expert/i,
    "the comment that justified writing to both ledgers must not come back",
  );
});

test("the mint reads the ledger from the one shared rule, not a role test of its own", () => {
  const block = mintBlock();
  assert.match(block, /mintLedgerForRole\(/, "the rule lives in shared/earner-ledger.ts");
  assert.doesNotMatch(block, /isExpertRole\(|isProviderRole\(/, "a second role test here is how the two would drift");
});

test("the listing revenue rollup does not depend on which ledger won", () => {
  // `provider_services.total_revenue` is a statistic about the listing, not a ledger entry. When
  // the mint wrote to both tables it hung off the provider insert; if it still did, an
  // expert-owned listing would silently stop counting its own revenue.
  const block = mintBlock();
  const rollup = block.indexOf("totalRevenue");
  const guard = block.indexOf("insertedId.length > 0");
  assert.ok(guard > 0 && rollup > guard, "the rollup is applied by whichever insert won");
});

// -- 3. the admin payout route -------------------------------------------------------------------

/** The body of POST /api/admin/payouts. */
function adminPayoutRoute(): string {
  const source = read("server/routes/admin.routes.ts");
  const start = source.indexOf('router.post("/api/admin/payouts"');
  assert.ok(start > 0, "POST /api/admin/payouts was not found; this test needs updating");
  const end = source.indexOf('router.patch("/api/admin/payouts/:id"', start);
  assert.ok(end > start, "the end of the route was not found; this test needs updating");
  return source.slice(start, end);
}

test("the admin payout route reads the recipient's own role", () => {
  assert.match(adminPayoutRoute(), /readEarnerLedger\(/, "the ledger is read from the users row");
});

test("the admin payout route refuses a ledger the recipient's role does not place them in", () => {
  const route = adminPayoutRoute();
  assert.match(route, /earnerLedgerMismatch\(/, "the mismatch rule is the shared one");
  assert.match(route, /earner_ledger_mismatch/, "and it refuses rather than warns");
});

test("the admin payout route refuses an account with no earner role at all", () => {
  const route = adminPayoutRoute();
  assert.match(route, /earner_ledger_unknown/);
  assert.match(route, /EARNER_LEDGER_COPY\.notAnEarner/, "refused on its own ground, not as a mismatch");
});

test("the refusals come before the payout row is created", () => {
  const route = adminPayoutRoute();
  const mismatch = route.indexOf("earnerLedgerMismatch(");
  const insertExpert = route.indexOf("insert(expertPayouts)");
  const insertProvider = route.indexOf("insert(providerPayouts)");
  assert.ok(mismatch > 0);
  assert.ok(insertExpert > mismatch && insertProvider > mismatch, "nothing is inserted before the check");
});

test("an admin-created payout writes an audit row naming the actor, the recipient and the ledger", () => {
  const route = adminPayoutRoute();
  assert.match(route, /recordAdminAudit\(/, "this route wrote no audit row at all before M1-3");
  assert.match(route, /action: "payout_created"/);
  assert.match(route, /targetUserId: requesterId/, "the audit names who was paid");
  assert.match(route, /ledger: earnerType/, "and which ledger funded it");
});

test("the audit is written after the payout exists, so it never records one that was not created", () => {
  const route = adminPayoutRoute();
  const audit = route.indexOf("recordAdminAudit(");
  const created = route.indexOf("payout = await db.transaction(");
  assert.ok(created > 0 && audit > created, "the audit follows the insert");
});
