/**
 * Ledger 2026-09-24-earner-email-notifications — the earner activity email builder.
 * Run with: npx tsx --test server/utils/__tests__/activity-email-copy.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildActivityEmail, type ActivityEmailKind } from "../activity-email-copy";

/**
 * N1-1 (AUDIT-BACKOFFICE-OPS.md batch N1): the kinds the back-office events need. `PREFERENCE_FOR`
 * in activity-email.service.ts is an exhaustive `Record` over this type, so a kind added without a
 * preference is a compile error, not a send no switch can stop; that is why this file checks the
 * WORDING and the list, and the mapping is held by the type checker.
 */
const BACK_OFFICE_KINDS = [
  "listing_approved",
  "listing_changes_approved",
  "listing_sent_back",
  "listing_rejected",
  "listing_paused",
  "quote_accepted",
  "payout_paid",
] as const satisfies readonly ActivityEmailKind[];

describe("buildActivityEmail", () => {
  it("E1: a message email names the sender, links to the thread and quotes no message body", () => {
    const e = buildActivityEmail({ kind: "new_message", actorName: "Aiko", url: "https://x.test/chat" });
    assert.equal(e.subject, "New message from Aiko");
    assert.match(e.html, /href="https:\/\/x\.test\/chat"/);
    assert.match(e.text, /Read and reply: https:\/\/x\.test\/chat/);
  });

  it("E2: user-controlled names are escaped in the HTML", () => {
    const e = buildActivityEmail({ kind: "review_received", actorName: "<b>x</b>", subject: "Tea & <i>y</i>", url: "https://x.test/r" });
    assert.ok(!e.html.includes("<b>x</b>"));
    assert.ok(e.html.includes("&lt;b&gt;x&lt;/b&gt;"));
    assert.ok(e.html.includes("Tea &amp; &lt;i&gt;y&lt;/i&gt;"));
  });

  it("E3: an absent actor or subject is left out, never invented", () => {
    const e = buildActivityEmail({ kind: "quote_request", url: "https://x.test/q" });
    assert.equal(e.subject, "A traveler asked you for a quote");
    assert.match(e.text, /^A traveler asked you for a quote\. Nothing is booked/);
  });

  it("E4: a quote request says nothing is booked; an invite says the plan opens on accept", () => {
    assert.match(buildActivityEmail({ kind: "quote_request", subject: "Tea", url: "u" }).text, /Nothing is booked/);
    assert.match(buildActivityEmail({ kind: "advisor_invite", subject: "Kyoto", url: "u" }).text, /Accept it in your Inbox/);
  });

  // N1-1: the back-office kinds.

  it("N1: every back-office kind builds a subject, a body and a working link", () => {
    for (const kind of BACK_OFFICE_KINDS) {
      const e = buildActivityEmail({ kind, subject: "Kyoto tea walk", url: "https://x.test/c" });
      assert.ok(e.subject.trim().length > 0, `${kind} has a subject`);
      assert.ok(e.text.trim().length > 0, `${kind} has a body`);
      assert.match(e.html, /href="https:\/\/x\.test\/c"/, `${kind} links somewhere`);
      assert.doesNotMatch(e.subject, /undefined|null/, `${kind} subject says nothing about absent values`);
      assert.doesNotMatch(e.text, /undefined|null/, `${kind} body says nothing about absent values`);
    }
  });

  it("N2: a back-office kind with no subject still reads as a sentence", () => {
    // These emails are sent by our team's own action, so there is no traveler to name and often no
    // listing title to hand. The fallback must be a sentence, not "What you submitted undefined".
    for (const kind of BACK_OFFICE_KINDS) {
      const e = buildActivityEmail({ kind, url: "u" });
      assert.doesNotMatch(e.text, /undefined|null/, `${kind} reads without a subject`);
      assert.ok(/[.!]/.test(e.text), `${kind} is punctuated prose`);
    }
  });

  it("N3: a review decision never claims the reason, which lives in the console", () => {
    assert.match(buildActivityEmail({ kind: "listing_sent_back", subject: "Tea walk", url: "u" }).text, /in your console/);
    assert.match(buildActivityEmail({ kind: "listing_rejected", subject: "Tea walk", url: "u" }).text, /in your console/);
  });

  it("N4: an approved EDIT does not claim the listing has only now gone live", () => {
    // The listing was live throughout an edit review (Locked Decision 23). Saying "is now live"
    // would tell the earner their listing had been down, which is the opposite of what happened.
    const e = buildActivityEmail({ kind: "listing_changes_approved", subject: "Tea walk", url: "u" });
    assert.match(e.text, /now the live version/);
    assert.doesNotMatch(e.text, /was approved and is live\./);
  });

  it("N5: a pause is not a rejection, and says what ends it", () => {
    const e = buildActivityEmail({ kind: "listing_paused", subject: "Tea walk", url: "u" });
    assert.match(e.text, /not on sale/);
    assert.match(e.text, /what it needs/);
    assert.doesNotMatch(e.text, /not approved|rejected/i);
  });

  it("N6: an accepted quote is not a payment", () => {
    const e = buildActivityEmail({ kind: "quote_accepted", subject: "Tea walk", url: "u" });
    assert.match(e.text, /whether it has been paid for yet/);
    assert.doesNotMatch(e.text, /you have been paid|payment received/i);
  });

  it("N7: a payout says sent, never arrived, and promises no date", () => {
    const e = buildActivityEmail({ kind: "payout_paid", subject: "$120.00", url: "u" });
    assert.match(e.text, /was sent/);
    assert.match(e.text, /up to your bank/);
    assert.doesNotMatch(e.text, /arrived|in your account now|within \d/i);
  });

  it("N8: a back-office subject is escaped like any other", () => {
    const e = buildActivityEmail({ kind: "listing_rejected", subject: "<script>x</script>", url: "u" });
    assert.ok(!e.html.includes("<script>"));
    assert.ok(e.html.includes("&lt;script&gt;"));
  });
});
