import { test } from "node:test";
import assert from "node:assert/strict";
import { BETA_KEEP_SENTENCE, earnKeepSentence, providerKeepLine, providerReviewKeepLine, platformTakePercent, waitlistProviderKeepLine } from "../fee-keep-copy";

test("K1: a non-zero resolver rate renders the line, without the beta-cohort clause", () => {
  assert.equal(
    earnKeepSentence({ expertPlatformRate: 0.25, providerPlatformRate: 0.1 }),
    "Experts and planners keep 75% of your planning fee. Providers keep 90% (10%).",
  );
  assert.doesNotMatch(earnKeepSentence({ expertPlatformRate: 0.15, providerPlatformRate: 0.1 })!, /cohort|locked|notice/);
});

test("K2: the numbers follow the resolver, not a literal", () => {
  assert.equal(providerKeepLine({ providerPlatformRate: 0.12 }), "Providers keep 88% (12%).");
  assert.equal(earnKeepSentence({ expertPlatformRate: 0.15 }), "Experts and planners keep 85% of your planning fee.");
});

test("K3: a rate with no usable answer gives no sentence for its half", () => {
  for (const bad of [null, undefined, "", "x", 1, 1.5, -0.1]) {
    assert.equal(platformTakePercent(bad as any), null);
    assert.equal(providerKeepLine({ providerPlatformRate: bad as any }), null);
  }
  assert.equal(earnKeepSentence(null), null);
  assert.equal(earnKeepSentence({ expertPlatformRate: null, providerPlatformRate: 0.1 }), "Providers keep 90% (10%).");
});

test("K4 (FE-2, A-30): a cohort rate carries the approved clause — no lock is claimed", () => {
  assert.equal(
    earnKeepSentence({ expertPlatformRate: 0.15, providerPlatformRate: 0.1, expertCohort: { label: "beta", noticeDays: 30 } }),
    "Experts and planners keep 85% of your planning fee. Beta cohort rate. Rates are set per band and shown before you accept any job. Providers keep 90% (10%).",
  );
  assert.equal(
    earnKeepSentence({ expertPlatformRate: 0.15, expertCohort: { label: "beta", noticeDays: null } }),
    "Experts and planners keep 85% of your planning fee. Beta cohort rate. Rates are set per band and shown before you accept any job.",
  );
  assert.doesNotMatch(earnKeepSentence({ expertPlatformRate: 0.15, expertCohort: { label: "beta", noticeDays: 30 } }) ?? "", /locked/);
  // A cohort with no rate still gives no sentence.
  assert.equal(earnKeepSentence({ expertPlatformRate: null, expertCohort: { label: "beta", noticeDays: 30 } }), null);
});

test("K5 (S-21): the provider review line is the earner's share, and a missing rate hides it", () => {
  assert.equal(providerReviewKeepLine({ providerPlatformRate: 0.12 }), "You keep 88% of each booking");
  // A 100% keep is the approved beta sentence, not "You keep 100% of each booking".
  assert.equal(providerReviewKeepLine({ providerPlatformRate: 0 }), BETA_KEEP_SENTENCE);
  for (const bad of [null, undefined, "", "x", 1, 1.5, -0.1]) {
    assert.equal(providerReviewKeepLine({ providerPlatformRate: bad as any }), null);
  }
  assert.equal(providerReviewKeepLine(null), null);
  // /earn keeps its own sentence.
  assert.equal(providerKeepLine({ providerPlatformRate: 0.12 }), "Providers keep 88% (12%).");
});

test("K6 (ledger 2026-11-30-zero-platform-commission): a 0% take uses the approved beta wording", () => {
  // Leon, Nov 30 2026: "You keep 100% of your price during beta. Travelers pay a 7% service fee,
  // capped at $25." It replaces the computed "keep 100% (0%)" shape, which reads as though the
  // earner pays something.
  assert.equal(
    BETA_KEEP_SENTENCE,
    "You keep 100% of your price during beta. Travelers pay a 7% service fee, capped at $25.",
  );
  assert.equal(providerKeepLine({ providerPlatformRate: 0 }), BETA_KEEP_SENTENCE);
  assert.equal(earnKeepSentence({ expertPlatformRate: 0 }), BETA_KEEP_SENTENCE);
  assert.equal(
    earnKeepSentence({ expertPlatformRate: 0, providerPlatformRate: 0 }),
    BETA_KEEP_SENTENCE,
    "both halves answering with the same sentence must say it ONCE, not twice",
  );
  // A mixed case still reports each half truthfully.
  assert.equal(
    earnKeepSentence({ expertPlatformRate: 0, providerPlatformRate: 0.1 }),
    `${BETA_KEEP_SENTENCE} Providers keep 90% (10%).`,
  );
  // The computed shape is still what a non-zero take gets — the beta wording is not a universal one.
  assert.equal(providerKeepLine({ providerPlatformRate: 0.1 }), "Providers keep 90% (10%).");
  // REVIEW 1: the WAITLIST provider column keeps "Paid through Stripe." at a 100% take (true at
  // any take — payouts run through Stripe Connect). /earn's own half does not gain it.
  assert.equal(
    waitlistProviderKeepLine({ providerPlatformRate: 0 }),
    `${BETA_KEEP_SENTENCE} Paid through Stripe.`,
  );
  assert.equal(waitlistProviderKeepLine({ providerPlatformRate: 0.1 }), "Providers keep 90% (10%).");
  assert.equal(waitlistProviderKeepLine({ providerPlatformRate: null }), null);
});
