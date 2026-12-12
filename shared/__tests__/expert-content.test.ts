/**
 * P0-11: the Content Studio library's value sets, its pick-based bodies and its schedule rule.
 *
 * Run with: npx tsx --test shared/__tests__/expert-content.test.ts
 *
 * The table carries no DB CHECK (migration 491, the publish-trap posture), so these ARE the
 * enforcement. The admission proofs matter most: a body may set what an author writes and nothing
 * else.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPERT_CONTENT_COPY,
  EXPERT_CONTENT_NOT_MEASURED,
  EXPERT_CONTENT_REFUSAL,
  EXPERT_CONTENT_STATUSES,
  EXPERT_CONTENT_TYPES,
  expertContentBodySchema,
  expertContentPatchSchema,
  expertContentScheduleProblem,
  expertContentStatusSchema,
} from "../expert-content";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const valid = {
  title: "Three days in Kyoto",
  contentType: "travel-guide" as const,
  status: "draft" as const,
};

test("P0-11: the ten content types and three statuses are the whole set", () => {
  assert.equal(EXPERT_CONTENT_TYPES.length, 10);
  assert.deepEqual([...EXPERT_CONTENT_STATUSES], ["draft", "scheduled", "published"]);
});

test("P0-11: the body is an ALLOWLIST - a privileged field is REFUSED, not stripped", () => {
  // `.strict()`, so an unknown key is an error rather than silently dropped: the author finds out.
  for (const extra of [
    { expertUserId: "someone-else" },
    { publishedAt: "2020-01-01T00:00:00.000Z" },
    { instagramPostId: "fake" },
    { id: "chosen-by-the-client" },
    { createdAt: "2020-01-01T00:00:00.000Z" },
  ]) {
    const parsed = expertContentBodySchema.safeParse({ ...valid, ...extra });
    assert.equal(parsed.success, false, Object.keys(extra)[0]);
  }
});

test("P0-11: a valid body parses, and an unknown type or status does not", () => {
  assert.equal(expertContentBodySchema.safeParse(valid).success, true);
  assert.equal(expertContentBodySchema.safeParse({ ...valid, contentType: "podcast" }).success, false);
  assert.equal(expertContentBodySchema.safeParse({ ...valid, status: "live" }).success, false);
});

test("P0-11: a title has to be a title", () => {
  assert.equal(expertContentBodySchema.safeParse({ ...valid, title: "ab" }).success, false);
  assert.equal(expertContentBodySchema.safeParse({ ...valid, title: "x".repeat(256) }).success, false);
});

test("P0-11: a cover image is a URL, or the empty string the form clears to", () => {
  assert.equal(expertContentBodySchema.safeParse({ ...valid, coverImageUrl: "https://images.unsplash.com/p" }).success, true);
  assert.equal(expertContentBodySchema.safeParse({ ...valid, coverImageUrl: "" }).success, true);
  assert.equal(expertContentBodySchema.safeParse({ ...valid, coverImageUrl: "not a url" }).success, false);
});

test("P0-11: a caption over Instagram's limit is refused with the number", () => {
  assert.equal(expertContentBodySchema.safeParse({ ...valid, instagramCaption: "x".repeat(2200) }).success, true);
  const over = expertContentBodySchema.safeParse({ ...valid, instagramCaption: "x".repeat(2201) });
  assert.equal(over.success, false);
  if (!over.success) assert.match(JSON.stringify(over.error.issues), /2200/);
});

test("P0-11: a patch may send a subset, and still nothing else", () => {
  assert.equal(expertContentPatchSchema.safeParse({ title: "A better title" }).success, true);
  assert.equal(expertContentPatchSchema.safeParse({}).success, true, "an empty patch is not an error");
  assert.equal(expertContentPatchSchema.safeParse({ expertUserId: "someone-else" }).success, false);
});

test("P0-11: the status body carries ONLY a status", () => {
  assert.equal(expertContentStatusSchema.safeParse({ status: "published" }).success, true);
  assert.equal(expertContentStatusSchema.safeParse({ status: "published", title: "sneaky" }).success, false);
  assert.equal(expertContentStatusSchema.safeParse({}).success, false);
});

test("P0-11: a scheduled row with no instant is refused", () => {
  // The same shape of defect as the deposit that was on with no type: an intention nothing can act on.
  assert.equal(expertContentScheduleProblem({ status: "scheduled" }, NOW), "scheduled_without_instant");
  assert.equal(expertContentScheduleProblem({ status: "scheduled", scheduledFor: null }, NOW), "scheduled_without_instant");
  assert.equal(expertContentScheduleProblem({ status: "scheduled", scheduledFor: "not a date" }, NOW), "scheduled_without_instant");
});

test("P0-11: a scheduled instant in the past is refused, never treated as now", () => {
  const past = new Date(NOW.getTime() - 60_000).toISOString();
  assert.equal(expertContentScheduleProblem({ status: "scheduled", scheduledFor: past }, NOW), "scheduled_in_past");
  assert.equal(expertContentScheduleProblem({ status: "scheduled", scheduledFor: NOW.toISOString() }, NOW), "scheduled_in_past", "exactly now has passed");
});

test("P0-11: a future instant is fine, and draft or published never asks for one", () => {
  const future = new Date(NOW.getTime() + 3_600_000).toISOString();
  assert.equal(expertContentScheduleProblem({ status: "scheduled", scheduledFor: future }, NOW), null);
  assert.equal(expertContentScheduleProblem({ status: "draft" }, NOW), null);
  assert.equal(expertContentScheduleProblem({ status: "published" }, NOW), null);
  assert.equal(expertContentScheduleProblem({}, NOW), null);
});

test("P0-11: every problem has a sentence naming the missing answer", () => {
  for (const problem of ["scheduled_without_instant", "scheduled_in_past"] as const) {
    assert.ok(EXPERT_CONTENT_COPY[problem].length > 10, problem);
    assert.doesNotMatch(EXPERT_CONTENT_COPY[problem], /—/, "no em dash in new copy");
  }
  assert.equal(EXPERT_CONTENT_REFUSAL, "expert_content_schedule_invalid");
});

test("P0-11: the not-measured sentence is one string, read by every surface", () => {
  // There is no view or like column, so no surface may render a zero for one.
  assert.equal(EXPERT_CONTENT_NOT_MEASURED, "Not measured");
});
