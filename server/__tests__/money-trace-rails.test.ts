/**
 * Batches M2 and M3 (AUDIT-BACKOFFICE-OPS.md): money that moved with no trace, and a balance the
 * browser made up.
 *
 * Run with: npx tsx --test server/__tests__/money-trace-rails.test.ts
 *
 * These read SOURCE. The defects are structural - a route with no audit call, a job that never
 * mentions transfers, a page summing its own balance - and a structural guard is what catches each
 * of them coming back. It is the shape `check-advisor-row-author.cjs` and
 * `expert-work-protected.test.ts` already use here. STATED LIMIT: it cannot see behaviour. A rail
 * that is present but mis-sequenced, or a Stripe call that fails, is outside what this proves; the
 * payout verdict's own behaviour is proven purely in shared/__tests__/payout-reconciliation.test.ts
 * and the rest waits on the live-database pass.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

/** The body of POST /api/coordination-states/:id/refund. */
function coordinationRefundRoute(): string {
  const source = read("server/routes.ts");
  const start = source.indexOf('app.post("/api/coordination-states/:id/refund"');
  assert.ok(start > 0, "the coordination refund route was not found; this test needs updating");
  const end = source.indexOf('app.get("/api/coordination-states/:id/timeline"', start);
  assert.ok(end > start, "the end of the route was not found; this test needs updating");
  return source.slice(start, end);
}

// -- M2-1: the refund leaves a trace ----------------------------------------------------------

test("M2-1: the refund route is gated by the same guard every /api/admin route gets", () => {
  // Its own inline check read `users.role` only, so it passed a deleted or suspended admin whose
  // session outlived the non-fatal purge. The blanket guard answers all three questions.
  const route = coordinationRefundRoute();
  assert.match(route, /app\.post\("\/api\/coordination-states\/:id\/refund",\s*isAuthenticated,\s*adminApiGuard/);
});

test("M2-1: the route no longer carries a second copy of the admin question", () => {
  const route = coordinationRefundRoute();
  assert.doesNotMatch(route, /isAdminRole\(/, "the inline role test is gone, not left beside the guard");
});

test("M2-1: a refund writes a refunds row carrying the payment intent as its linkage", () => {
  const route = coordinationRefundRoute();
  assert.match(route, /insert\(refunds\)/, "this route issued a Stripe refund and recorded none");
  assert.match(route, /stripePaymentIntentId: paymentIntentId/);
  assert.match(route, /bookingId: null/, "a coordination fee is not a service booking");
});

test("M2-1: the traveler who paid is told", () => {
  const route = coordinationRefundRoute();
  assert.match(route, /createNotification\(/);
  assert.match(route, /coordination_fee_refunded/);
  assert.match(route, /userId: state\.userId/, "the notice goes to whoever paid the fee");
});

test("M2-1: the refund notice promises no arrival date", () => {
  const route = coordinationRefundRoute();
  assert.match(route, /up to your bank/, "how long it takes is not ours to state");
  assert.doesNotMatch(route, /refunded to your account now|has arrived/i);
});

test("M2-1: a zero-fee cancellation does not claim money was returned", () => {
  // A coordination state can carry a zero fee. Saying "we refunded $0.00" would be a claim about a
  // payment nobody made.
  const route = coordinationRefundRoute();
  assert.match(route, /Nothing was charged\./);
});

test("M2-1: who did it is recorded, with the actor the guard itself read", () => {
  const route = coordinationRefundRoute();
  assert.match(route, /recordAdminAudit\(/, "this route wrote no audit row at all before M2-1");
  assert.match(route, /action: "coordination_fee_refunded"/);
  assert.match(route, /actorRole/, "the role travels with the request from the guard");
  assert.match(route, /staffActor/, "and is not re-derived from session claims");
});

test("M2-1: the audit records the case an operator has to look at", () => {
  // A refund that reversed no revenue row is the one an operator must investigate, and the audit
  // row is where that is discoverable after the fact.
  const route = coordinationRefundRoute();
  assert.match(route, /revenueReversalMissing,/);
  assert.match(route, /reversedRevenueRows,/);
});

test("M2-1: the record is written after the money and the ledger moved", () => {
  const route = coordinationRefundRoute();
  const stripeCall = route.indexOf("stripe.refunds.create");
  const refundsRow = route.indexOf("insert(refunds)");
  const audit = route.indexOf("recordAdminAudit(");
  assert.ok(stripeCall > 0);
  assert.ok(refundsRow > stripeCall, "nothing claims a refund before Stripe accepted it");
  assert.ok(audit > stripeCall, "and neither does the audit row");
});

test("M2-1: losing the record does not turn a completed refund into a 500", () => {
  // The money and the ledger are already correct by then. A throw here would invite a retry of a
  // refund that already happened.
  const route = coordinationRefundRoute();
  const refundsRow = route.indexOf("insert(refunds)");
  const afterRow = route.slice(refundsRow, refundsRow + 700);
  assert.match(afterRow, /\.catch\(/, "the refunds row insert is non-fatal");
});

test("M2-1: a reason is recorded when given and never invented", () => {
  const route = coordinationRefundRoute();
  assert.match(route, /refundReason/);
  // The existing admin client posts an empty body, so requiring one would break it.
  assert.doesNotMatch(route, /reason is required|reason: z\.string\(\)\.min/);
});

// -- M2-2: the reconciliation job can see transfers and payouts -------------------------------

const JOB = "server/jobs/stripeReconciliation.ts";

test("M2-2: the job that reconciles money now mentions transfers and payouts at all", () => {
  // Before this rail, 1,958 lines about whether money and the database agree contained the words
  // transfer and payout exactly zero times.
  const source = read(JOB);
  assert.ok(/transfer/i.test(source), "the job reads transfers");
  assert.ok(/payout/i.test(source), "the job reads payouts");
});

test("M2-2: the payout rail is wired into the pass, not merely defined", () => {
  const source = read(JOB);
  assert.match(source, /async function scanPayoutRail\(/);
  assert.match(source, /await scanPayoutRail\(/, "a rail nothing calls is a rail that does not run");
});

test("M2-2: both payout tables are scanned, so one ledger cannot be the only one watched", () => {
  const source = read(JOB);
  const rail = source.slice(source.indexOf("async function scanPayoutRail("));
  assert.match(rail, /FROM expert_payouts/);
  assert.match(rail, /FROM provider_payouts/);
});

test("M2-2: the rail matches a transfer by the metadata the transfer path writes", () => {
  const source = read(JOB);
  const rail = source.slice(source.indexOf("async function scanPayoutRail("));
  assert.match(rail, /metadata as any\)\?\.payoutId|metadata\?\.\s*payoutId/);
});

test("M2-2: a reader with no transfer listing SKIPS the rail and says so", () => {
  // A pass that did not look is not a pass that found nothing.
  const source = read(JOB);
  assert.match(source, /typeof reader\.listTransfers === "function"/);
  assert.match(source, /payoutRailSkipped = true/);
});

test("M2-2: listTransfers is optional, so the existing reader fakes still satisfy the interface", () => {
  const source = read(JOB);
  assert.match(source, /listTransfers\?\(/, "a required method would break seven suites for a rail they do not use");
});

test("M2-2: the rail detects and writes no money", () => {
  // This file's own ruling is DETECT, DON'T REPAIR. Finishing a parked payout flips earnings to
  // paid_out or releases reservations Stripe may have acted on; both are money writes.
  const source = read(JOB);
  const railStart = source.indexOf("async function scanPayoutRail(");
  const rail = source.slice(railStart, source.indexOf("async function scanMembershipRail(", railStart));
  assert.ok(rail.length > 0, "the rail body was not found; this test needs updating");
  for (const forbidden of [
    "updateExpertPayoutStatus",
    "updateProviderPayoutStatus",
    "markEarningsPaidOut",
    "db.update(",
    "db.insert(",
    "UPDATE expert_payouts",
    "UPDATE provider_payouts",
  ]) {
    assert.ok(!rail.includes(forbidden), `the payout rail must not ${forbidden}`);
  }
});

test("M2-2: the verdict comes from the one pure rule, not a second copy in the job", () => {
  const source = read(JOB);
  assert.match(source, /classifyStuckPayout\(/);
  const railStart = source.indexOf("async function scanPayoutRail(");
  const rail = source.slice(railStart, source.indexOf("async function scanMembershipRail(", railStart));
  assert.doesNotMatch(rail, /severity: "critical"/, "severity is the rule's answer, not the reader's");
});

// -- M3-1: the payable balance is the server's ------------------------------------------------

const EARNINGS_PAGE = "client/src/pages/provider/earnings.tsx";

test("M3-1: the headline balance and the payout gate read the server's figure", () => {
  const source = read(EARNINGS_PAGE);
  assert.match(source, /const payableBalance: number \| null =/);
  assert.match(source, /earningsSummary\?\.available === "number"/);
  assert.match(source, /payableBalance !== null &&/, "the gate requires a known figure");
});

test("M3-1: the browser no longer sums a balance of its own", () => {
  // The accumulator is deleted rather than left unread: leaving it is how the wrong number gets
  // picked back up by the next edit. The page's comments still explain what was removed and why,
  // so the match is made against CODE with line comments stripped.
  const code = read(EARNINGS_PAGE)
    .split("\n")
    .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
    .join("\n");
  assert.doesNotMatch(code, /available \+= earnings/, "the booking-row sum is gone");
  assert.doesNotMatch(code, /\bstats\.available\b/, "and nothing reads it");
  assert.doesNotMatch(code, /let available = 0/, "the accumulator itself is gone");
});

test("M3-1: an unknown balance renders as unknown, never as zero", () => {
  const source = read(EARNINGS_PAGE);
  assert.match(source, /payableBalance === null\s*\n?\s*\?\s*"--"/);
  assert.doesNotMatch(source, /payableBalance \?\? 0/, "a missing figure is not a balance of zero");
});

test("M3-1: the page states the balance in one place, so the two cards cannot disagree", () => {
  const source = read(EARNINGS_PAGE);
  const uses = source.match(/payableBalanceLabel/g) ?? [];
  assert.ok(uses.length >= 3, "the label is used by the tile, the stat card and its definition");
});
