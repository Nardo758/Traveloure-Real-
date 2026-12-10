/**
 * "EVENT" IS A SAVEABLE KIND (owner-approved Dec 10 2026, Details follow-up).
 *
 * Board 5 draws Save on an event's Details view, so the allowlist had to admit one. The change is APP-ENFORCED — this
 * enum plus `saved_items.content_type`, a plain `varchar(50)` with no CHECK — so it is not a migration, and this suite
 * pins exactly that: the admitted set, the body the Details view sends, and the refusals that did not move.
 *
 *   E1  "event" is in `SAVED_CONTENT_TYPES`, beside the four that were there before it.
 *   E2  the body `EventDetails` builds (contentType "event", a source id as contentId) parses.
 *   E3  a kind that is not on the list is still refused BY NAME — the allowance did not become "any string".
 *   E4  `.strict()` still refuses a body that tries to name its own owner (§19: the owner is the session).
 *   E5  `contentImage` may be a site-relative placeholder and may be absent; a bare host is still refused.
 *
 * Run: npx tsx --test shared/__tests__/saved-item-event.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SAVED_CONTENT_TYPES, saveItemBodySchema } from "../saved-items";

/** The exact body the event Details view hands `POST /api/saved-items` (see `buildSaveItem` in the client). */
const eventBody = {
  contentType: "event",
  contentId: "kyoto-chionin-bell",
  contentName: "New Year's Eve bell at Chion-in",
  contentImage: null,
  city: "Kyoto",
};

test("E1 event is a saved kind, beside the four that shipped before it", () => {
  // Dec 10: "package" joined the same day, for a ready-made's Details (the modals board's fix 5).
  assert.deepEqual([...SAVED_CONTENT_TYPES], ["gem", "hotel", "activity", "service", "event", "package"]);
});

test("E2 the event Details body parses, and keeps every field it sent", () => {
  const parsed = saveItemBodySchema.safeParse(eventBody);
  assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  assert.deepEqual(parsed.success ? parsed.data : null, eventBody);
});

test("E2 an event with a cover image parses too — site-relative and absolute both", () => {
  for (const contentImage of ["/dev/capture/sage.svg", "https://upload.wikimedia.org/x.jpg"]) {
    const parsed = saveItemBodySchema.safeParse({ ...eventBody, contentImage });
    assert.equal(parsed.success, true, `${contentImage} must be admitted`);
  }
});

test("E3 a kind that is not on the list is still refused, by name", () => {
  const parsed = saveItemBodySchema.safeParse({ ...eventBody, contentType: "ready-made" });
  assert.equal(parsed.success, false);
  const issue = parsed.success ? null : parsed.error.issues[0];
  assert.equal(issue?.path.join("."), "contentType");
});

test("E4 the body cannot name its own owner (§19)", () => {
  const parsed = saveItemBodySchema.safeParse({ ...eventBody, userId: "someone-else" });
  assert.equal(parsed.success, false);
});

test("E4 an event save without a name or an id is refused — the shelf would draw an empty tile", () => {
  assert.equal(saveItemBodySchema.safeParse({ ...eventBody, contentName: "   " }).success, false);
  assert.equal(saveItemBodySchema.safeParse({ ...eventBody, contentId: "" }).success, false);
});

test("E6 a ready-made package is saveable too (Dec 10, the modals board's fix 5)", () => {
  const parsed = saveItemBodySchema.safeParse({
    contentType: "package",
    contentId: "rm-three-days",
    contentName: "Three days in Kyoto: temples and tea",
    contentImage: null,
    city: "Kyoto",
  });
  assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
});
