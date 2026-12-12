/**
 * Batches L2 and B1 (AUDIT-BACKOFFICE-OPS.md): suspension on the trading paths, the doomed Accept,
 * and the unanswered-paid clock.
 *
 * Run with: npx tsx --test server/__tests__/suspension-and-accept-rails.test.ts
 *
 * The suspension predicate is RENDERED through PgDialect, so the SQL it produces is asserted
 * without a database. Everything else is read as source: the defects are structural (a predicate
 * consulted nowhere, a button with no condition, a scan with a missing scope), and a structural
 * guard is what catches each returning. STATED LIMIT: no behaviour is executed here, so a predicate
 * wired into the wrong query, or a Postgres answer that surprises us, is outside what this proves.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  ACCOUNT_STANDING_COPY,
  ProviderSuspendedError,
  accountIsSuspended,
  notSuspendedOwnerSql,
  notSuspendedSql,
} from "../services/account-standing";
import { publicListingOwnerSql } from "../services/public-listing-owner";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
/**
 * The same file with line comments and docblock lines dropped. Several assertions below are about
 * what the CODE does, and these files explain at length what they used to do instead: matching the
 * prose would fail on the very comment that records the fix.
 */
const codeOf = (p: string) =>
  read(p)
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");
const render = (fragment: ReturnType<typeof sql>) =>
  new PgDialect().sqlToQuery(fragment).sql.replace(/\s+/g, " ");

// -- L2-1: the predicate ----------------------------------------------------------------------

test("L2-1: the owner predicate asks the users table about suspension", () => {
  const out = render(notSuspendedOwnerSql(sql`ps.user_id`));
  assert.match(out, /not exists/i);
  assert.match(out, /is_suspended/);
  assert.match(out, /ps\.user_id/, "it is correlated to the owner column the caller named");
});

test("L2-1: a row whose user is missing does not read as not suspended", () => {
  // COALESCE is not load-bearing on a NOT NULL column, but a LEFT JOIN that found no user would
  // otherwise pass silently.
  assert.match(render(notSuspendedSql(sql`u.is_suspended`)), /coalesce/i);
});

test("L2-1: the value form only answers true for a real suspension", () => {
  assert.equal(accountIsSuspended({ isSuspended: true }), true);
  for (const value of [false, null, undefined]) {
    assert.equal(accountIsSuspended({ isSuspended: value } as any), false, `${String(value)} is not suspended`);
  }
  assert.equal(accountIsSuspended(null), false);
  assert.equal(accountIsSuspended(undefined), false);
});

test("L2-1: the public listing predicate now carries the suspension clause", () => {
  // Added inside the shared predicate, so its ten existing call sites inherit it. This is the
  // assertion that the fix reached search, the listing reads and the location view at once.
  const out = render(publicListingOwnerSql(sql`ps.user_id`));
  assert.match(out, /is_suspended/);
});

test("L2-1: suspension is an AND over the whole approval test, not another OR arm", () => {
  // No amount of approval makes a suspended account public. If the clause were an OR arm, an
  // approved application would re-open the shopfront.
  const out = render(publicListingOwnerSql(sql`ps.user_id`));
  const suspendedAt = out.search(/is_suspended/);
  const firstOr = out.search(/\bor\b/i);
  assert.ok(suspendedAt > 0 && firstOr > suspendedAt, "the suspension clause precedes the OR arms");
  assert.match(out.slice(0, firstOr), /\band\b/i, "and is joined to them with AND");
});

// -- L2-1: the call sites ----------------------------------------------------------------------

test("L2-1: the checkout claim refuses a suspended owner BEFORE the away check", () => {
  const source = read("server/services/checkout-claim.service.ts");
  assert.match(source, /isSuspended: users\.isSuspended/, "the claim reads the column at all now");
  const suspended = source.indexOf("ProviderSuspendedError()");
  const away = source.indexOf("new ProviderAwayError(owner.vacationUntil)");
  assert.ok(suspended > 0 && away > suspended, "suspension is the stronger fact and is checked first");
});

test("L2-1: a suspended owner gets its own error, not the away error", () => {
  // Telling a traveler "away until <date>" about a suspended account would invent a return date.
  const standing = codeOf("server/services/account-standing.ts");
  assert.match(standing, /class ProviderSuspendedError/);
  assert.doesNotMatch(standing, /away until/i, "its message carries no return date");
});

test("L2-1: the traveler is never told the owner was suspended", () => {
  const standing = codeOf("server/services/account-standing.ts");
  assert.match(standing, /listingUnavailable: "This listing is not available for booking right now\."/);
  // The two traveler-facing strings this module owns: the copy constant and the error's message.
  // Asserted by value rather than by scanning for quotes, which cannot tell a string from the code
  // between two of them.
  assert.equal(ACCOUNT_STANDING_COPY.listingUnavailable, "This listing is not available for booking right now.");
  assert.doesNotMatch(ACCOUNT_STANDING_COPY.listingUnavailable, /suspend/i);
  assert.doesNotMatch(new ProviderSuspendedError().message, /suspend/i, "the error's own message says nothing either");
  // The route answers with that copy and a neutral code, never a reason the traveler cannot act on.
  const payments = codeOf("server/routes/payments.routes.ts");
  // The HANDLER, not the import of the same name at the top of the file.
  const at = payments.indexOf("instanceof ProviderSuspendedError");
  assert.ok(at > 0, "the refusal branch was not found; this test needs updating");
  const handler = payments.slice(at, at + 400);
  // The BODY is a neutral code plus the shared copy, so nothing about the owner's standing reaches
  // the traveler. Asserted on the body's shape: the branch necessarily names the error type, and
  // scanning the whole slice for the word would only be matching that identifier.
  assert.match(handler, /message: "listing_unavailable", detail: ACCOUNT_STANDING_COPY\.listingUnavailable/);
  assert.doesNotMatch(handler, /detail: ".*suspend/i, "no inline sentence discloses it either");
});

test("L2-1: expert routability excludes a suspended account, and nothing relaxes it", () => {
  const source = read("server/services/expert-routability.ts");
  assert.match(source, /notSuspendedSql\(sql`u\.is_suspended`\)/);
  // The seed exclusion is relaxed by SHOW_DEMO_EXPERTS; this one must not be.
  const clause = source.slice(source.indexOf("const suspendedClause"), source.indexOf("const routable"));
  assert.doesNotMatch(clause, /showDemoExperts/);
});

test("L2-1: the pure routable rule reads suspension too", () => {
  const source = read("server/services/expert-routability.ts");
  assert.match(source, /!accountIsSuspended\(\{ isSuspended: input\.isSuspended \}\)/);
});

test("L2-1: both public availability readers test the owner, not just the listing", () => {
  const source = read("server/routes/content.routes.ts");
  const slot = source.indexOf('router.get("/api/services/:id/availability"');
  const stay = source.indexOf('router.get("/api/services/:id/stay-availability"');
  assert.ok(slot > 0 && stay > 0);
  for (const [name, start] of [["slot calendar", slot], ["stay calendar", stay]] as const) {
    const body = source.slice(start, start + 1600);
    assert.match(body, /listingOwnerIsPublic\(service\.userId\)/, `${name} tests the owner`);
  }
});

test("L2-1: the unauthenticated vendor-availability route tests the owner", () => {
  const source = read("server/routes.ts");
  const start = source.indexOf('app.get("/api/vendor-availability/:serviceId"');
  assert.ok(start > 0);
  const body = source.slice(start, start + 1600);
  assert.match(body, /listingOwnerIsPublic\(service\.userId\)/);
  // And it says, rather than quietly implying, that the payload leak is a different finding.
  assert.match(body, /L2-3/);
});

test("L2-1: an un-tradeable listing answers the same 404 as an absent one", () => {
  // Otherwise the route tells a stranger that an account exists and was suspended.
  const content = read("server/routes/content.routes.ts");
  const slot = content.indexOf('router.get("/api/services/:id/availability"');
  const body = content.slice(slot, slot + 1600);
  const refusals = body.match(/message: "Service not found"/g) ?? [];
  assert.ok(refusals.length >= 2, "the owner refusal reuses the not-found answer");
});

test("L2-1: nothing in this lane cancels or refunds a booking the suspended earner already holds", () => {
  // Suspension stops NEW work. What happens to work in flight is a separate ruling, and the module
  // says so; what matters here is that it has no way to act on one.
  // Whitespace-normalized, with the docblock's leading asterisks dropped: the sentence wraps.
  const prose = read("server/services/account-standing.ts")
    .replace(/^\s*\*\s?/gm, " ")
    .replace(/\s+/g, " ");
  assert.match(prose, /says nothing about bookings a suspended earner already holds/, "the limit is stated");
  assert.match(prose, /separate ruling nobody has made/, "and whose decision it is");
  const standing = codeOf("server/services/account-standing.ts");
  assert.doesNotMatch(standing, /db\.(update|insert|delete)\(/, "the predicate module writes nothing");
  assert.doesNotMatch(standing, /import .*\bdb\b/, "and cannot: it does not even import the database");
});

// -- B1-1: the doomed Accept -------------------------------------------------------------------

test("B1-1: both inboxes gate Accept on the shared rule", () => {
  for (const page of ["client/src/pages/expert/inbox.tsx", "client/src/pages/provider/inbox.tsx"]) {
    const source = read(page);
    assert.match(source, /acceptIsOfferable\(/, `${page} reads the rule`);
    assert.match(source, /BOOKING_ACCEPT_COPY\.awaitingPayment/, `${page} says what is true instead`);
    assert.match(source, /text-awaiting-payment-/, `${page} renders it`);
  }
});

test("B1-1: both inboxes surface the server's own refusal instead of 'try again'", () => {
  for (const page of ["client/src/pages/expert/inbox.tsx", "client/src/pages/provider/inbox.tsx"]) {
    const source = read(page);
    assert.match(source, /parseApiErrorMessage\(err, BOOKING_ACCEPT_COPY\.updateFailed\)/, `${page} shows the server's words`);
    assert.doesNotMatch(source, /Could not update booking status\. Please try again\./, `${page} dropped the dead-end copy`);
  }
});

test("B1-1: Decline is never gated by the payment rule", () => {
  // An unpaid request must not become a row the earner can neither accept nor refuse.
  for (const page of ["client/src/pages/expert/inbox.tsx", "client/src/pages/provider/inbox.tsx"]) {
    const source = read(page);
    const decline = source.indexOf("button-decline-booking-");
    assert.ok(decline > 0, `${page} still has Decline`);
    const around = source.slice(Math.max(0, decline - 900), decline);
    assert.doesNotMatch(around, /acceptIsOfferable/, `${page} does not gate Decline on it`);
  }
});

test("B1-1: the server's refusal still exists and still names its reason", () => {
  const source = read("server/routes.ts");
  assert.match(source, /ownerTransitionRefusal\(status, booking\) === "unpaid"/);
  assert.match(source, /reason: "unpaid"/);
});

// -- B1-2: the unanswered-paid clock -----------------------------------------------------------

const TIMEOUT_SERVICE = "server/services/concierge-accept-timeout.service.ts";

test("B1-2: the job now counts paid pending bookings outside the concierge lane", () => {
  const source = read(TIMEOUT_SERVICE);
  assert.match(source, /unansweredPaidNonConcierge/);
  assert.match(source, /<> 'concierge'/, "the count is the complement of the scan's own scope");
  assert.match(source, /'paidCharge' IS NOT NULL/, "and it counts PAID rows, not every pending one");
});

// Leon ruled the window on Dec 12 2026, so this arm DECLINES. Batch 7's count-only assertions are retired
// with the behaviour they described; the window itself is proven in `shared/__tests__/unanswered-accept.test.ts`
// and the decline wiring in `server/__tests__/studio-crud-and-window-rails.test.ts`.
test("B1-2: it declines through the existing owner-decline path, and adds no refund rail of its own", () => {
  const source = read(TIMEOUT_SERVICE);
  const start = source.indexOf("async function runUnansweredPaidDeclines");
  const block = source.slice(start);
  assert.match(block, /applyOwnerDecline/, "the decline is the existing path");
  assert.doesNotMatch(block, /stripe\.refunds\.create/, "and it mints no refund call of its own");
  assert.doesNotMatch(block, /createNotification/, "nor a second traveler notice");
});

test("B1-2: a failed scan never fails the pass", () => {
  // The concierge arm's declines are already committed by the time this runs.
  const source = read(TIMEOUT_SERVICE);
  const block = source.slice(source.indexOf("async function runUnansweredPaidDeclines"));
  assert.match(block, /catch \(err\)/);
  assert.match(block, /non-fatal/);
});

test("B1-2: the arm runs on its own ruled window, not the concierge env var", () => {
  // A ruling does not wait on an unrelated env var: the concierge-disabled early return still carries this
  // arm's result, so an unset CONCIERGE_ACCEPT_HOURS does not switch the 48-hour clock off.
  const source = read(TIMEOUT_SERVICE);
  assert.match(source, /sb\.created_at < \$\{cut\}/);
  const disabledReturn = source.slice(source.indexOf("disabled: true") - 200, source.indexOf("disabled: true") + 40);
  assert.match(disabledReturn, /\.\.\.unanswered/, "the disabled return reports this arm's own work");
  assert.match(source, /unansweredPaidAcceptHours/, "the window comes from the ruled constant");
  assert.doesNotMatch(
    source.slice(source.indexOf("async function runUnansweredPaidDeclines")),
    /CONCIERGE_ACCEPT_HOURS/,
    "this arm never reads the concierge env var",
  );
});

test("B1-2: no oldest-wait figure is reported when there is nothing waiting", () => {
  const source = read(TIMEOUT_SERVICE);
  assert.match(source, /oldestUnansweredHours: number \| null/);
  assert.match(source, /Never 0 for none/);
});

test("B1-2: the legacy expiry sweep is left owning the legacy table", () => {
  // The audit read this as misdirected for querying `bookings`. It is not: that rail owns the rows
  // it wrote, and the canonical table's claims have their own TTL sweep.
  const source = read("server/services/booking-expiry-scheduler.service.ts");
  assert.match(source, /FROM bookings b/, "unchanged, deliberately");
  assert.match(read(TIMEOUT_SERVICE), /[Ii]t is not\. That sweep OWNS the legacy\n? ?\* ?table's rows/);
});
