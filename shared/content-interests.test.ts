/**
 * "Interested" and "Popular on your plans": the pure rules. No database, no network.
 *
 * Run: npx tsx --test shared/content-interests.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  INTEREST_MIN_COUNT_DEFAULT,
  INTEREST_SUMMARY_MAX_ITEMS,
  guestsWouldLikeLabel,
  interestedCountLabel,
  markInterestBodySchema,
  onYourPlans,
  onYourPlansLine,
  parseInterestItems,
  popularWithGroupItemIds,
  resolveInterestThreshold,
  showsInterestsToPlans,
  shownInterestTotal,
  summarizeInterest,
  type InterestedPerson,
} from "./content-interests";

const person = (userId: string, firstName: string | null, optedIn: boolean): InterestedPerson => ({ userId, firstName, optedIn });

describe("the threshold", () => {
  it("is 5 unless the admin's setting is a whole number of 1 or more", () => {
    assert.equal(INTEREST_MIN_COUNT_DEFAULT, 5);
    assert.equal(resolveInterestThreshold(null), 5);
    assert.equal(resolveInterestThreshold(""), 5);
    assert.equal(resolveInterestThreshold("abc"), 5);
    assert.equal(resolveInterestThreshold("0"), 5);
    assert.equal(resolveInterestThreshold("-3"), 5);
    assert.equal(resolveInterestThreshold("2.5"), 5);
    assert.equal(resolveInterestThreshold("3"), 3);
    assert.equal(resolveInterestThreshold(" 12 "), 12);
  });

  it("hides a total below it and shows the real number at it or above", () => {
    assert.equal(shownInterestTotal(0, 5), null);
    assert.equal(shownInterestTotal(4, 5), null);
    assert.equal(shownInterestTotal(5, 5), 5);
    assert.equal(shownInterestTotal(128, 5), 128);
    assert.equal(shownInterestTotal(4, 3), 4);
    assert.equal(shownInterestTotal(Number.NaN, 5), null);
    assert.equal(interestedCountLabel(null), null);
    assert.equal(interestedCountLabel(128), "128 interested");
  });

  it("the viewer's own mark shows whatever the total, and never signed out", () => {
    const base = { ref: { contentType: "city_event" as const, contentId: "walk" }, count: 1, threshold: 5, coTravelerIds: new Set<string>(), people: [] };
    assert.deepEqual(summarizeInterest({ ...base, viewerId: "me", mine: true }), { contentType: "city_event", contentId: "walk", total: null, mine: true, onYourPlans: null });
    assert.equal(summarizeInterest({ ...base, viewerId: null, mine: true }).mine, false);
    assert.equal(summarizeInterest({ ...base, count: 9, viewerId: null, mine: false }).total, 9);
  });
});

describe("people on your plans", () => {
  const co = new Set(["maya", "sam", "lee", "quiet"]);
  const people = [
    person("maya", "Maya", true),
    person("sam", "Sam Okafor", true),
    person("quiet", "Quinn", false),
    person("stranger", "Zed", true),
    person("me", "Me", true),
  ];

  it("names only opted-in people who share a plan with the viewer, first name only", () => {
    const info = onYourPlans("me", co, people)!;
    assert.deepEqual(info, { count: 2, firstNames: ["Maya", "Sam"], popular: true });
    assert.equal(JSON.stringify(info).includes("Okafor"), false);
    assert.equal(JSON.stringify(info).includes("maya"), false);
  });

  it("a person who has not opted in is neither named nor counted", () => {
    assert.equal(onYourPlans("me", co, [person("quiet", "Quinn", false)]), null);
    assert.deepEqual(onYourPlans("me", co, [person("quiet", "Quinn", false), person("lee", "Lee", true)]), { count: 1, firstNames: ["Lee"], popular: false });
  });

  it("someone who is not on the viewer's plans is never named, opted in or not", () => {
    assert.equal(onYourPlans("me", co, [person("stranger", "Zed", true)]), null);
  });

  it("a share-link guest has no account, so is never in the set", () => {
    // Guests exist only as plan_share_rsvps rows: they cannot mark an event and are not in the co-traveler set.
    assert.equal(onYourPlans("me", new Set(), [person("guest-like", "Ana", true)]), null);
  });

  it("signed out, nobody is named", () => {
    assert.equal(onYourPlans(null, co, people), null);
  });

  it("an email in the name field is never shown, and the same person is counted once", () => {
    const info = onYourPlans("me", co, [person("maya", "maya@example.com", true), person("sam", "Sam", true), person("sam", "Sam", true)])!;
    assert.deepEqual(info, { count: 2, firstNames: ["Sam"], popular: true });
  });

  it("writes the approved lines", () => {
    assert.equal(onYourPlansLine({ count: 1, firstNames: ["Sam"], popular: false }), "Sam from your plans is interested");
    assert.equal(onYourPlansLine({ count: 2, firstNames: ["Maya", "Sam"], popular: true }), "Maya and 1 other on your plans are interested");
    assert.equal(onYourPlansLine({ count: 3, firstNames: ["Maya", "Sam", "Lee"], popular: true }), "Maya and 2 others on your plans are interested");
    assert.equal(onYourPlansLine({ count: 1, firstNames: [], popular: false }), null);
    assert.equal(onYourPlansLine(null), null);
  });

  it("the opt-in is off unless the stored setting is exactly true", () => {
    assert.equal(showsInterestsToPlans({ settings: { showInterestsToPlans: true } }), true);
    assert.equal(showsInterestsToPlans({ settings: { showInterestsToPlans: "true" } }), false);
    assert.equal(showsInterestsToPlans({ settings: {} }), false);
    assert.equal(showsInterestsToPlans({ showInterestsToPlans: true }), false);
    assert.equal(showsInterestsToPlans(null), false);
    assert.equal(showsInterestsToPlans({}), false);
  });
});

describe("the request shapes", () => {
  it("a mark names an event of ours or a partner's, and nothing else", () => {
    assert.equal(markInterestBodySchema.safeParse({ contentType: "city_event", contentId: "gion-lantern-2027" }).success, true);
    assert.equal(markInterestBodySchema.safeParse({ contentType: "event", contentId: "123456", city: "Kyoto" }).success, true);
    assert.equal(markInterestBodySchema.safeParse({ contentType: "gem", contentId: "g1" }).success, false);
    assert.equal(markInterestBodySchema.safeParse({ contentType: "event", contentId: "1", userId: "someone" }).success, false);
    assert.equal(markInterestBodySchema.safeParse({ contentType: "event", contentId: "a b" }).success, false);
    assert.equal(markInterestBodySchema.safeParse({ contentType: "event", contentId: "" }).success, false);
  });

  it("the batched read takes type:id pairs, drops what it cannot read, folds repeats and stops at the cap", () => {
    assert.deepEqual(parseInterestItems("city_event:walk,event:123,city_event:walk,gem:g1,bad,event:"), [
      { contentType: "city_event", contentId: "walk" },
      { contentType: "event", contentId: "123" },
    ]);
    assert.equal(parseInterestItems(""), null);
    assert.equal(parseInterestItems(undefined), null);
    assert.equal(parseInterestItems("gem:g1"), null);
    const many = Array.from({ length: 200 }, (_, i) => `event:${i}`).join(",");
    assert.equal(parseInterestItems(many)!.length, INTEREST_SUMMARY_MAX_ITEMS);
  });
});

describe("popular with your group", () => {
  it("tags the stop with the most hearts when it has at least 2, and every stop tied for the most", () => {
    assert.deepEqual(popularWithGroupItemIds({ dinner: 6, walk: 2, brunch: 1 }), ["dinner"]);
    assert.deepEqual(popularWithGroupItemIds({ dinner: 3, walk: 3, brunch: 1 }), ["dinner", "walk"]);
    assert.deepEqual(popularWithGroupItemIds({ brunch: 1 }), []);
    assert.deepEqual(popularWithGroupItemIds({}), []);
    assert.deepEqual(popularWithGroupItemIds(null), []);
  });

  it("says how many guests would like a stop, and nothing for none", () => {
    assert.equal(guestsWouldLikeLabel(0), null);
    assert.equal(guestsWouldLikeLabel(1), "1 guest would like this");
    assert.equal(guestsWouldLikeLabel(6), "6 guests would like this");
  });
});
