/**
 * One-tap saved-card pay for Optimize (ledger `2026-11-30-optimize-one-tap`).
 *
 * S1 the ERROR mapping — the one piece of the on-session charge that decides what the payer is told:
 *      3DS attached      → requires_action (the sheet completes it)
 *      card decline      → declined (its own outcome, with Stripe's sentence)
 *      anything else     → no_saved_method (today's sheet fallback, unchanged)
 * S2 the ROUTE answers a decline with 402 card_declined, and the coordination-fee rail does too — neither records a
 *    PaymentIntent that does not exist, and neither drops the payer into a second sheet with no explanation
 * S3 OWNERSHIP: the trip is authorized before the charge, and a payment-method id that is not the caller's is refused
 *    by the one resolver (so a pm id is never a capability)
 * S4 IDEMPOTENCY / double-tap: one deterministic key per user+target+day, used by BOTH charge paths
 * S5 the service's success / requires_action branches still read the PaymentIntent status (nothing silently changed)
 *
 * No Stripe call, no database, no network, no git: S1 is a pure import; S2-S5 are static reads.
 *
 * Run: npx tsx --test server/__tests__/optimize-one-tap-saved-card.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { oneClickErrorOutcome } from "../services/one-click-charge-outcome";
import { resolveSavedCardChargeId } from "../services/saved-card-choice";

const here = dirname(fileURLToPath(import.meta.url));
const service = readFileSync(join(here, "../services/stripe-payment.service.ts"), "utf8");
const optRoute = readFileSync(join(here, "../routes/optimization.routes.ts"), "utf8");
const routes = readFileSync(join(here, "../routes.ts"), "utf8");

const stripComments = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
const code = (text: string) => stripComments(text);

function sliceBetween(text: string, start: string, end: string): string {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `missing slice ${start} .. ${end}`);
  return text.slice(i, j);
}

test("S1a: a recoverable 3DS/SCA intent comes back as requires_action with its clientSecret", () => {
  const out = oneClickErrorOutcome({ type: "StripeCardError", raw: { payment_intent: { id: "pi_3ds", client_secret: "cs_3" } } });
  assert.deepEqual(out, { status: "requires_action", paymentIntentId: "pi_3ds", clientSecret: "cs_3" });
});

test("S1b: a card decline with no intent is its own outcome, carrying Stripe's sentence", () => {
  const out = oneClickErrorOutcome({ type: "StripeCardError", message: "Your card was declined." });
  assert.deepEqual(out, { status: "declined", message: "Your card was declined." });
});

test("S1c: a decline that lost its message still answers the declined outcome with copy", () => {
  const out = oneClickErrorOutcome({ type: "StripeCardError" });
  assert.equal(out.status, "declined");
  assert.match((out as { message: string }).message, /declined/);
});

test("S1d: anything else keeps today's fallback — no_saved_method, never a decline", () => {
  assert.deepEqual(oneClickErrorOutcome(new Error("socket hang up")), { status: "no_saved_method" });
  assert.deepEqual(oneClickErrorOutcome({ type: "StripeAPIError", message: "boom" }), { status: "no_saved_method" });
  assert.deepEqual(oneClickErrorOutcome(undefined), { status: "no_saved_method" });
});

test("S2a: the Optimize route answers a decline with 402 card_declined and no PaymentIntent write", () => {
  const at = code(optRoute).indexOf('if (oneClick.status === "declined")');
  assert.ok(at > 0, "the declined branch exists");
  const branch = code(optRoute).slice(at, at + 400);
  assert.match(branch, /res\.status\(402\)\.json\(\{/);
  assert.match(branch, /error: "card_declined"/);
  assert.doesNotMatch(branch, /piecementIntentId: oneClick\.paymentIntentId|paymentIntentId: oneClick\.paymentIntentId/, "a declined attempt has no PI to hand back");
});

test("S2b: the coordination-fee rail answers the same decline the same way, before its PI write", () => {
  const at = code(routes).indexOf('if (oneClick.status === "declined")');
  assert.ok(at > 0, "the coordination rail has the declined branch too");
  const branch = code(routes).slice(at, at + 400);
  assert.match(branch, /res\.status\(402\)\.json\(\{ error: "card_declined"/);
  assert.ok(
    code(routes).indexOf('if (oneClick.status !== "no_saved_method")') > at,
    "the decline returns before the branch that records feePaymentIntentId",
  );
});

test("S3a: the trip is authorized BEFORE the saved-card charge (never charge a plan you may not touch)", () => {
  const codeOpt = code(optRoute);
  const authAt = codeOpt.indexOf("authorizeTripLogistics(");
  const chargeAt = codeOpt.indexOf("chargeSavedMethod(");
  assert.ok(authAt > 0 && chargeAt > authAt, "authorizeTripLogistics must precede chargeSavedMethod");
});

test("S3b: a payment-method id that is not the caller's own is refused, not charged", () => {
  const mine = [{ id: "pm_mine" }];
  assert.equal(resolveSavedCardChargeId(mine, null, "pm_mine"), "pm_mine");
  assert.equal(resolveSavedCardChargeId(mine, null, "pm_someone_else"), null);
  assert.equal(resolveSavedCardChargeId(mine, "pm_someone_else"), null, "a stale default is not charged either");
});

test("S4: one deterministic idempotency key, shared by the saved-card and sheet paths", () => {
  const codeOpt = code(optRoute);
  assert.match(codeOpt, /opt-fee-\$\{userId\}-\$\{target\}-\$\{new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\}/);
  // the one-tap press passes that key to the service ...
  const oneTap = codeOpt.slice(codeOpt.indexOf("useSavedCard === true"), codeOpt.indexOf("// Create Stripe PaymentIntent"));
  assert.match(oneTap, /idempotencyKey: buildOptimizationFeeIdempotencyKey\(userId, tripId \?\? userExperienceId\)/);
  // ... and the service hands it to Stripe, adding only its recovery suffix on the second attempt
  const charge = sliceBetween(code(service), "async chargeSavedMethod", "async createPaymentIntent");
  assert.match(charge, /idempotencyKey: attempt === 1 \? params\.idempotencyKey : `\$\{params\.idempotencyKey\}-recover`/);
});

test("S5: the service still reads the PaymentIntent status for success and 3DS", () => {
  const charge = sliceBetween(code(service), "async chargeSavedMethod", "async createPaymentIntent");
  assert.match(charge, /if \(pi\.status === 'succeeded'\)/);
  assert.match(charge, /pi\.status === 'requires_action' && pi\.client_secret/);
  assert.match(charge, /oneClickErrorOutcome\(err\)/, "the error branch is the ONE exported mapping");
});
