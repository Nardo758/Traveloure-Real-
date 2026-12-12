/**
 * Batch L1 (AUDIT-BACKOFFICE-OPS.md): the identity status mapping, proven with no database, no
 * Stripe key and no network.
 *
 * Run with: npx tsx --test shared/__tests__/identity-verification.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDENTITY_COPY,
  IDENTITY_STATUSES,
  identityCanRecheck,
  identityIsVerified,
  identityStatusFromEventType,
  identityStatusFromSession,
} from "../identity-verification";

test("a verified session is verified, and that is the only status the publish gate accepts", () => {
  assert.equal(identityStatusFromSession("verified"), "verified");
  assert.equal(identityIsVerified("verified"), true);
  for (const other of ["processing", "failed", "pending", "", null, undefined]) {
    assert.equal(identityIsVerified(other as any), false, `${String(other)} does not pass the gate`);
  }
});

test("requires_input is a failure the person can retry, matching the webhook's own old mapping", () => {
  assert.equal(identityStatusFromSession("requires_input"), "failed");
});

test("an abandoned session is pending, NOT failed", () => {
  // "Failed" tells the person their ID was rejected. Nobody looked at it. Pending is where they
  // started, and it puts the Verify button back.
  assert.equal(identityStatusFromSession("canceled"), "pending");
});

test("a status Stripe reports that this build does not know returns null", () => {
  // The publish gate reads the stored value, so mapping an unknown status onto the nearest-looking
  // one would record a verification decision nobody made.
  for (const unknown of ["requires_action", "expired", "SUCCEEDED", "", null, undefined]) {
    assert.equal(identityStatusFromSession(unknown as any), null, `${String(unknown)} is not guessed`);
  }
});

test("every mapped status is one the column actually holds", () => {
  const mapped = ["verified", "processing", "requires_input", "canceled"]
    .map((s) => identityStatusFromSession(s))
    .filter((s): s is NonNullable<typeof s> => s !== null);
  assert.equal(mapped.length, 4);
  for (const status of mapped) {
    assert.ok((IDENTITY_STATUSES as readonly string[]).includes(status), `${status} is a declared status`);
  }
});

test("the event-type mapping and the session mapping agree on every shared outcome", () => {
  // The webhook reads one and the re-check reads the other. If they disagreed, the same Stripe
  // outcome would land differently depending on which path saw it first.
  const pairs: Array<[string, string]> = [
    ["identity.verification_session.verified", "verified"],
    ["identity.verification_session.requires_input", "requires_input"],
    ["identity.verification_session.processing", "processing"],
    ["identity.verification_session.canceled", "canceled"],
  ];
  for (const [eventType, sessionStatus] of pairs) {
    assert.equal(
      identityStatusFromEventType(eventType),
      identityStatusFromSession(sessionStatus),
      `${eventType} and session "${sessionStatus}" must mean the same thing`,
    );
  }
});

test("the webhook now recognises more than the two event types it used to", () => {
  // It handled verified and requires_input only, so a session Stripe moved back to processing, or
  // that the person abandoned, left the stored status wherever it happened to be.
  assert.equal(identityStatusFromEventType("identity.verification_session.processing"), "processing");
  assert.equal(identityStatusFromEventType("identity.verification_session.canceled"), "pending");
});

test("an event type we do not handle returns null and is not written", () => {
  for (const other of ["identity.verification_session.created", "charge.succeeded", "", null, undefined]) {
    assert.equal(identityStatusFromEventType(other as any), null);
  }
});

test("a re-check is offered in processing and nowhere else", () => {
  // In every other state the person already has a button, so a second one would just be noise.
  assert.equal(identityCanRecheck("processing"), true);
  for (const other of ["pending", "verified", "failed", "", null, undefined]) {
    assert.equal(identityCanRecheck(other as any), false, `${String(other)} needs no re-check`);
  }
});

test("the re-check copy never promises a result or blames the person", () => {
  assert.match(IDENTITY_COPY.stillProcessing, /Nothing more is needed from you/);
  assert.doesNotMatch(IDENTITY_COPY.stillProcessing, /failed|rejected|problem/i);
  // An unreadable status must not read as a rejection either.
  assert.match(IDENTITY_COPY.unknownStatus, /Nothing has changed/);
  assert.doesNotMatch(IDENTITY_COPY.unknownStatus, /failed|rejected/i);
});

test("the copy is prose, not identifiers", () => {
  for (const [key, value] of Object.entries(IDENTITY_COPY)) {
    assert.ok(value.length > 0, `${key} says something`);
    assert.notEqual(value, key, `${key} is prose, not its own name`);
  }
});
