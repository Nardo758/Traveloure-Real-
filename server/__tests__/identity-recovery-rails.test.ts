/**
 * Batch L1 (AUDIT-BACKOFFICE-OPS.md): the identity rail's four repairs, read as source.
 *
 * Run with: npx tsx --test server/__tests__/identity-recovery-rails.test.ts
 *
 * The defects are structural: a catch that ACKs, a write with no row count, a form type taken from
 * a caller, a UI state with no action, and a promotion reachable from one place only. Each is
 * asserted as the shape it has to keep. STATED LIMIT: source shape cannot see behaviour, so a
 * Stripe call that fails or a rail that is present but mis-sequenced is outside what this proves;
 * the status mapping's behaviour is proven purely in shared/__tests__/identity-verification.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

/** The identity webhook handler, up to the retired Persona stub that follows it. */
function identityWebhook(): string {
  const source = read("server/routes/webhooks.routes.ts");
  const start = source.indexOf("const session = event.data?.object;");
  assert.ok(start > 0, "the identity webhook handler was not found; this test needs updating");
  const end = source.indexOf('router.post("/persona"', start);
  assert.ok(end > start, "the end of the handler was not found; this test needs updating");
  return source.slice(start, end);
}

const IDENTITY_ROUTES = "server/routes/identity.routes.ts";

// -- L1-1: a lost event is no longer a successful delivery ------------------------------------

test("L1-1: a database failure answers 5xx instead of ACKing", () => {
  const handler = identityWebhook();
  const catchAt = handler.indexOf("catch (err)");
  assert.ok(catchAt > 0, "the handler still has its catch");
  // The catch BLOCK only: the handler's ordinary success ACK sits just past its closing brace, and
  // a wider window would read that as the catch's own answer.
  const blockEnd = handler.indexOf("\n  }", catchAt);
  assert.ok(blockEnd > catchAt, "the catch block's end was not found; this test needs updating");
  const inCatch = handler.slice(catchAt, blockEnd);
  assert.match(inCatch, /res\.status\(500\)/, "a swallowed failure was the whole defect");
  assert.doesNotMatch(inCatch, /received: true/, "the catch must not report success");
});

test("L1-1: a write that matched no rows also refuses to ACK", () => {
  const handler = identityWebhook();
  assert.match(handler, /written === 0/);
  const refusals = handler.match(/Refusing to ACK/g) ?? [];
  assert.ok(refusals.length >= 2, "both the verified and the other-status branches refuse");
});

test("L1-1: an account with no form row is refused rather than written nowhere", () => {
  const handler = identityWebhook();
  assert.match(handler, /no expert or provider form row/);
  assert.match(handler, /No application form for this account/);
});

test("L1-1: the handler still ACKs the ordinary success path", () => {
  // The fix must not turn every delivery into a retry.
  const handler = identityWebhook();
  assert.match(handler, /res\.json\(\{ received: true \}\)/);
});

// -- L1-2 and P0-13: row counts and a form type read from the database ------------------------

test("L1-2: the webhook resolves the form from the database, not from Stripe metadata", () => {
  const handler = identityWebhook();
  assert.match(handler, /resolveIdentityForm\(userId, formType\)/);
  assert.doesNotMatch(handler, /formType === "expert" \? "expert" : "provider"/, "the metadata no longer picks the table");
});

test("L1-2: both status writes go through the row-count-checked writer", () => {
  const handler = identityWebhook();
  const writes = handler.match(/writeIdentityStatus\(/g) ?? [];
  assert.equal(writes.length, 2, "the verified branch and the shared-mapping branch");
  assert.doesNotMatch(handler, /storage\.updateFormIdentityVerification/, "the unchecked call is gone from here");
});

test("L1-2: the one status mapping is shared, not restated in the webhook", () => {
  const handler = identityWebhook();
  assert.match(handler, /identityStatusFromEventType\(event\.type\)/);
});

test("P0-13: create-session resolves the form BEFORE minting a Stripe session", () => {
  // Otherwise an account with no application gets a verification session whose result nothing can
  // ever record.
  const source = read(IDENTITY_ROUTES);
  const resolve = source.indexOf("resolveIdentityForm(userId, formType)");
  const create = source.indexOf("verificationSessions as any).create");
  assert.ok(resolve > 0 && create > resolve, "the form is resolved first");
});

test("P0-13: create-session checks the row count and stops reporting progress on zero", () => {
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /written === 0/);
  assert.match(source, /form_row_vanished/);
  assert.match(source, /nowhere to land/);
});

test("P0-13: the session metadata carries the RESOLVED form type, not the client's", () => {
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /form_type: form\.formType/);
});

test("L1-2: the sanctioned storage writer delegates rather than keeping a second unchecked write", () => {
  const source = read("server/storage.ts");
  const start = source.indexOf("async updateFormIdentityVerification(");
  assert.ok(start > 0);
  const body = source.slice(start, start + 1400);
  assert.match(body, /writeIdentityStatus\(/, "one implementation of this write");
  assert.doesNotMatch(body, /db\.update\(localExpertForms\)/, "the bare update is gone");
  assert.match(body, /written === 0/, "and zero rows is at least said out loud");
});

// -- L1-3: a way out of processing -------------------------------------------------------------

test("L1-3: a re-check route exists and asks Stripe about the caller's own session", () => {
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /router\.post\("\/recheck", isAuthenticated/);
  assert.match(source, /verificationSessions as any\)\.retrieve/, "retrieve was called nowhere in the codebase before");
});

test("L1-3: the re-check takes no identity from the request", () => {
  const source = read(IDENTITY_ROUTES);
  const start = source.indexOf('router.post("/recheck"');
  const route = source.slice(start, source.indexOf('router.post("/business/create-inquiry"', start));
  assert.match(route, /resolveIdentityForm\(userId\)/, "the session is whichever the caller's own form holds");
  assert.doesNotMatch(route, /req\.body/, "nothing in the body can redirect it at another account");
});

test("L1-3: an unreadable Stripe status writes nothing and says so", () => {
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /unknown_stripe_status/);
  assert.match(source, /Nothing written/);
});

test("L1-3: both status screens offer the re-check in processing, where the dead end was", () => {
  for (const page of ["client/src/pages/expert-status.tsx", "client/src/pages/provider-status.tsx"]) {
    const source = read(page);
    assert.match(source, /\/api\/identity\/recheck/, `${page} calls the re-check`);
    assert.match(source, /button-recheck-identity/, `${page} renders the button`);
    // The badge stays: it is still true, and removing it would lose the state.
    assert.match(source, /Processing<\/Badge>/, `${page} keeps saying what is true`);
  }
});

test("L1-3: the screens share one wording rather than each inventing it", () => {
  for (const page of ["client/src/pages/expert-status.tsx", "client/src/pages/provider-status.tsx"]) {
    const source = read(page);
    assert.match(source, /IDENTITY_COPY\.recheckAction/, `${page} reads the shared label`);
    assert.match(source, /IDENTITY_COPY\.stillProcessing/, `${page} reads the shared still-processing line`);
  }
});

// -- L1-4: held listings no longer depend on one delivery -------------------------------------

test("L1-4: the owner's own re-check runs the same promotion the webhook runs", () => {
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /activateVerificationHeldListings\(userId\)/);
  const webhook = read("server/routes/webhooks.routes.ts");
  assert.match(webhook, /activateVerificationHeldListings\(userId\)/, "and the webhook still does too");
});

test("L1-4: the promotion only runs on a verified result", () => {
  const source = read(IDENTITY_ROUTES);
  const start = source.indexOf('router.post("/recheck"');
  const route = source.slice(start, source.indexOf('router.post("/business/create-inquiry"', start));
  const guard = route.indexOf('mapped === "verified"');
  const promote = route.indexOf("activateVerificationHeldListings(");
  assert.ok(guard > 0 && promote > guard, "nothing is promoted for a status that is not verified");
});

test("L1-4: a promotion failure never fails the re-check", () => {
  // The status write is the durable fact, and the next re-check runs the promotion again.
  const source = read(IDENTITY_ROUTES);
  const promote = source.indexOf("activateVerificationHeldListings(");
  assert.match(source.slice(promote, promote + 300), /\.catch\(/);
});

test("L1-4: the answer separates what was held from what was activated", () => {
  // Otherwise "0 activated" cannot be told apart from "nothing was held in the first place".
  const source = read(IDENTITY_ROUTES);
  assert.match(source, /heldListings: heldBefore/);
  assert.match(source, /activatedListings: activated/);
  assert.match(source, /countHeldListings\(userId\)/);
});

test("L1-4: the publish gate itself is unchanged, so a re-check grants nothing else", () => {
  // A provider whose business verification is still outstanding must re-check successfully and
  // still have their listings held.
  const source = read(IDENTITY_ROUTES);
  const start = source.indexOf('router.post("/recheck"');
  const route = source.slice(start, source.indexOf('router.post("/business/create-inquiry"', start));
  assert.ok(!route.includes("businessVerificationStatus"), "the re-check must not touch business verification");
  assert.doesNotMatch(route, /approvalStatus|approval_status/, "and it approves nothing");
});
