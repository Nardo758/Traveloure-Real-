/**
 * Pure tests for `shared/plan-share.ts` (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A1).
 *
 * No DB, no env, no network. The expiry cases pin design section 3.3: confirmed dates die at 00:00 of
 * the day AFTER `end_date` in the plan's own zone; unconfirmed dates die 90 days after `created_at`.
 *
 * Run: npx tsx --test shared/plan-share.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FORBIDDEN_PUBLIC_KEYS,
  PLAN_SHARE_HEART_CAP,
  PLAN_SHARE_LINK_TTL_DAYS,
  PLAN_SHARE_RSVP_CAP,
  PLAN_SHARE_STATUSES,
  PLAN_SHARE_TOKEN_LENGTH,
  isSharablePlan,
  mintPlanShareManageKey,
  mintPlanShareToken,
  planShareExpiresAt,
  planSharePrivateStopsLine,
  planShareTokenLooksValid,
  sha256Hex,
} from "./plan-share";

describe("the status vocabulary", () => {
  it("is exactly going, maybe, declined", () => {
    assert.deepEqual([...PLAN_SHARE_STATUSES], ["going", "maybe", "declined"]);
  });

  it("carries the D15 caps and the 90-day fallback", () => {
    assert.equal(PLAN_SHARE_RSVP_CAP, 500);
    assert.equal(PLAN_SHARE_HEART_CAP, 60);
    assert.equal(PLAN_SHARE_LINK_TTL_DAYS, 90);
  });
});

describe("token and key helpers", () => {
  it("mints 43 base64url characters", () => {
    const token = mintPlanShareToken();
    assert.equal(token.length, PLAN_SHARE_TOKEN_LENGTH);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(planShareTokenLooksValid(token), true);
  });

  it("two mints differ", () => {
    assert.notEqual(mintPlanShareToken(), mintPlanShareToken());
    assert.notEqual(mintPlanShareManageKey(), mintPlanShareManageKey());
  });

  it("rejects anything that is not the 43-character shape", () => {
    assert.equal(planShareTokenLooksValid(""), false);
    assert.equal(planShareTokenLooksValid("a".repeat(42)), false);
    assert.equal(planShareTokenLooksValid("a".repeat(44)), false);
    assert.equal(planShareTokenLooksValid("a".repeat(42) + "+"), false);
    assert.equal(planShareTokenLooksValid(null), false);
    assert.equal(planShareTokenLooksValid(undefined), false);
  });

  it("hashes the same value to the same hex, and different values differently", () => {
    assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(sha256Hex("abc"), sha256Hex("abc"));
    assert.notEqual(sha256Hex("abc"), sha256Hex("abd"));
    assert.match(sha256Hex("anything"), /^[a-f0-9]{64}$/);
  });
});

describe("planShareExpiresAt: confirmed dates", () => {
  it("dies at 00:00 of the day after end_date in the plan's zone", () => {
    const at = planShareExpiresAt({
      datesConfirmedAt: "2026-12-01T12:00:00.000Z",
      endDate: "2026-12-31",
      timezone: "Asia/Tokyo",
      createdAt: "2026-11-01T00:00:00.000Z",
    });
    assert.equal(at?.toISOString(), "2026-12-31T15:00:00.000Z");
  });

  it("uses the zone's own midnight across a DST boundary", () => {
    // America/New_York is still EST (UTC-5) at midnight on 2026-03-08; the clocks change at 02:00.
    const at = planShareExpiresAt({
      datesConfirmedAt: true,
      endDate: "2026-03-07",
      timezone: "America/New_York",
    });
    assert.equal(at?.toISOString(), "2026-03-08T05:00:00.000Z");
  });

  it("falls back to UTC for an absent or unusable zone", () => {
    const absent = planShareExpiresAt({ datesConfirmedAt: true, endDate: "2026-12-31" });
    assert.equal(absent?.toISOString(), "2027-01-01T00:00:00.000Z");
    const junk = planShareExpiresAt({ datesConfirmedAt: true, endDate: "2026-12-31", timezone: "Not/AZone" });
    assert.equal(junk?.toISOString(), "2027-01-01T00:00:00.000Z");
  });

  it("a later end_date pushes the link later: expiry is read, not stored", () => {
    const base = { datesConfirmedAt: true, timezone: "UTC" } as const;
    const shorter = planShareExpiresAt({ ...base, endDate: "2026-12-10" });
    const longer = planShareExpiresAt({ ...base, endDate: "2026-12-20" });
    assert.ok(shorter && longer && longer.getTime() > shorter.getTime());
  });
});

describe("planShareExpiresAt: unconfirmed dates", () => {
  it("dies 90 days after created_at", () => {
    const at = planShareExpiresAt({ datesConfirmedAt: null, createdAt: "2026-01-01T00:00:00.000Z" });
    assert.equal(at?.toISOString(), "2026-04-01T00:00:00.000Z");
  });

  it("accepts a Date as created_at", () => {
    const at = planShareExpiresAt({ datesConfirmedAt: null, createdAt: new Date("2026-02-01T06:30:00.000Z") });
    assert.equal(at?.toISOString(), "2026-05-02T06:30:00.000Z");
  });
});

describe("planShareExpiresAt: invalid input names no instant", () => {
  it("returns null when confirmed dates carry no usable end_date", () => {
    assert.equal(planShareExpiresAt({ datesConfirmedAt: true, endDate: "not-a-date" }), null);
    assert.equal(planShareExpiresAt({ datesConfirmedAt: true, endDate: null }), null);
  });

  it("returns null for an impossible calendar day", () => {
    assert.equal(planShareExpiresAt({ datesConfirmedAt: true, endDate: "2026-02-30", timezone: "UTC" }), null);
  });

  it("returns null when unconfirmed dates carry no usable created_at", () => {
    assert.equal(planShareExpiresAt({ datesConfirmedAt: null, createdAt: null }), null);
    assert.equal(planShareExpiresAt({ datesConfirmedAt: null, createdAt: "junk" }), null);
  });

  it("returns null for no input at all", () => {
    assert.equal(planShareExpiresAt(undefined as any), null);
  });
});

describe("isSharablePlan (Decision D11)", () => {
  it("accepts an owned plan", () => {
    assert.equal(isSharablePlan({ userId: "user-1" }), true);
  });

  it("refuses a ready-made authoring trip or an unclaimed guest plan (userId NULL)", () => {
    assert.equal(isSharablePlan({ userId: null }), false);
    assert.equal(isSharablePlan({ userId: "" }), false);
    assert.equal(isSharablePlan({}), false);
    assert.equal(isSharablePlan(null), false);
  });

  it("refuses a hidden occasion", () => {
    assert.equal(isSharablePlan({ userId: "user-1", hiddenOccasion: true }), false);
    assert.equal(isSharablePlan({ userId: "user-1", hiddenOccasion: false }), true);
  });
});

describe("the forbidden public key list", () => {
  it("names money, identity, address and expert-only fields", () => {
    for (const key of [
      "estimatedCost",
      "actualCost",
      "totalCost",
      "budget",
      "price",
      "bookingReference",
      "confirmationNumber",
      "tripId",
      "email",
      "lastName",
      "locationAddress",
      "venueAddress",
      "latitude",
      "longitude",
      "participantIds",
      "token",
      "source_class",
      "expertNotes",
      "expertTravelerNote",
    ]) {
      assert.ok((FORBIDDEN_PUBLIC_KEYS as readonly string[]).includes(key), `missing forbidden key ${key}`);
    }
  });

  it("is unique, so a leak test can read it as a set", () => {
    assert.equal(new Set(FORBIDDEN_PUBLIC_KEYS).size, FORBIDDEN_PUBLIC_KEYS.length);
  });
});

describe("the private stops sentence", () => {
  it("uses the singular form for exactly one stop", () => {
    assert.equal(planSharePrivateStopsLine(1), "1 stop is private and not shown.");
  });

  it("uses the plural form for two stops", () => {
    assert.equal(planSharePrivateStopsLine(2), "2 stops are private and not shown.");
  });
});
