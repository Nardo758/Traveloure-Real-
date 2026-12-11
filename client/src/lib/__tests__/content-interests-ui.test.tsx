/**
 * "Interested" and "Popular on your plans": the client views and rules. Rendered to a string; no network.
 *
 * Run: npx tsx --test client/src/lib/__tests__/content-interests-ui.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import type { InterestSummary } from "@shared/content-interests";
import {
  GroupHeartsLine,
  InterestDetailsView,
  InterestSignalView,
} from "../../components/interests/InterestSignal";
import { InterestPrivacyCardView } from "../../components/interests/InterestPrivacyCard";
import { DaysBoard } from "../../components/r3/DaysBoard";
import {
  INTEREST_SETTINGS_HREF,
  INTEREST_UI_COPY,
  PENDING_INTEREST_KEY,
  hasPlanInCity,
  interestLines,
  interestRefForAddPayload,
  interestRefForEvent,
  interestRefForFeedItem,
  interestSummaryPath,
  interestsShownToPlans,
  takePendingInterest,
  withMine,
  writePendingInterest,
} from "../content-interests";

// tsconfig keeps JSX in "preserve"; the tsx transform's classic runtime reads the global React.
(globalThis as any).React = React;

const base: InterestSummary = { contentType: "city_event", contentId: "gion-lantern", total: null, mine: false, onYourPlans: null };
const html = (node: React.ReactElement) => renderToString(node).replace(/<!-- -->/g, "");
const count = (text: string, part: string) => text.split(part).length - 1;

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("the one heart on an event card", () => {
  it("draws exactly one control, labeled Interested, with no count when the server sent none", () => {
    const out = html(<InterestSignalView summary={base} testIdSuffix="a" />);
    assert.equal(count(out, "<button"), 1);
    assert.match(out, /data-testid="interest-heart-a"/);
    assert.match(out, /aria-label="Interested"/);
    assert.match(out, /aria-pressed="false"/);
    assert.match(out, /data-testid="interest-label"[^>]*>Interested</);
    assert.doesNotMatch(out, /interest-count|interested</);
  });

  it("hides the count below the threshold: a null total is nothing, never 0", () => {
    assert.deepEqual(interestLines({ ...base, total: null }), { mine: false, count: null, names: null, popular: false });
    const out = html(<InterestSignalView summary={{ ...base, total: null }} testIdSuffix="a" />);
    assert.doesNotMatch(out, /interest-count/);
    assert.equal(interestLines(undefined).count, null);
    assert.doesNotMatch(html(<InterestSignalView summary={undefined} testIdSuffix="a" />), /interest-count/);
  });

  it("shows the server's number at the threshold or above", () => {
    const out = html(<InterestSignalView summary={{ ...base, total: 128 }} testIdSuffix="a" />);
    assert.match(out, /data-testid="interest-count"[^>]*>128 interested</);
    assert.doesNotMatch(out, /interest-mine/);
  });

  it("always shows the viewer's own mark, with or without a count", () => {
    const alone = html(<InterestSignalView summary={{ ...base, mine: true }} testIdSuffix="a" />);
    assert.match(alone, /data-testid="interest-mine"[^>]*>You&#x27;re interested</);
    assert.match(alone, /aria-pressed="true"/);
    assert.match(alone, /aria-label="Not interested anymore"/);
    assert.doesNotMatch(alone, /interest-count/);
    const both = html(<InterestSignalView summary={{ ...base, mine: true, total: 128 }} testIdSuffix="a" />);
    assert.match(both, /You&#x27;re interested/);
    assert.match(both, /\u00B7/);
    assert.match(both, /128 interested/);
    assert.equal(withMine(undefined, base, true).mine, true);
    assert.equal(withMine({ ...base, total: 9 }, base, true).total, 9);
  });
});

describe("popular on your plans", () => {
  it("draws the tag and first names only as the server sent them", () => {
    const out = html(
      <InterestSignalView summary={{ ...base, onYourPlans: { count: 3, firstNames: ["Maya", "Sam", "Lee"], popular: true } }} testIdSuffix="a" />,
    );
    assert.match(out, /data-testid="interest-popular-tag"[^>]*>Popular on your plans</);
    assert.match(out, /data-testid="interest-names"[^>]*>Maya and 2 others on your plans are interested</);
    assert.doesNotMatch(out, /Sam|Lee/);
  });

  it("one person shows the name line and no tag; nobody shows neither", () => {
    const one = html(<InterestSignalView summary={{ ...base, onYourPlans: { count: 1, firstNames: ["Sam"], popular: false } }} testIdSuffix="a" />);
    assert.match(one, /Sam from your plans is interested/);
    assert.doesNotMatch(one, /interest-popular-tag/);
    const none = html(<InterestSignalView summary={base} testIdSuffix="a" />);
    assert.doesNotMatch(none, /interest-popular-tag|interest-names|on your plans/);
  });

  it("a counted person with no first name on file is never given a made-up name", () => {
    const out = html(<InterestSignalView summary={{ ...base, onYourPlans: { count: 2, firstNames: [], popular: true } }} testIdSuffix="a" />);
    assert.match(out, /Popular on your plans/);
    assert.doesNotMatch(out, /interest-names/);
  });
});

describe("events only", () => {
  it("a place, a stay, a package and an expert have no interest ref, so nothing is drawn on them", () => {
    const place = { id: "g1", kind: "gem", data: { placeName: "Yasaka Shrine" } };
    for (const kind of ["gem", "loose-gem", "service", "package", "expert", "lead-expert", "recommendation"]) {
      assert.equal(interestRefForFeedItem(place, kind), null, kind);
    }
    assert.equal(interestRefForAddPayload({ type: "gem", sourceContentId: "g1" }), null);
    assert.equal(interestRefForAddPayload(null), null);
  });

  it("names our own event by its source id and a partner event by its own id", () => {
    assert.deepEqual(interestRefForFeedItem({ id: "event-9", data: { provider: "city_events", sourceId: "gion-lantern-2027" } }, "event"), {
      contentType: "city_event",
      contentId: "gion-lantern-2027",
    });
    assert.deepEqual(interestRefForFeedItem({ id: "123456", data: { name: "Candlelight" } }, "event"), { contentType: "event", contentId: "123456" });
    assert.equal(interestRefForFeedItem({ id: "bad id", data: {} }, "event"), null);
    assert.deepEqual(interestRefForAddPayload({ type: "city_event", sourceContentId: "walk" }), { contentType: "city_event", contentId: "walk" });
    assert.deepEqual(interestRefForEvent({ sourceId: "walk" }), { contentType: "city_event", contentId: "walk" });
    assert.deepEqual(interestRefForEvent({ partner: true, id: 77 }), { contentType: "event", contentId: "77" });
    assert.equal(interestRefForEvent({}), null);
    assert.equal(interestSummaryPath([{ contentType: "city_event", contentId: "walk" }, { contentType: "event", contentId: "77" }]), "/api/interests/summary?items=city_event%3Awalk%2Cevent%3A77");
  });
});

describe("event details", () => {
  it("spells the control out, says what is shown, and links to the switch", () => {
    const out = html(
      <InterestDetailsView summary={{ ...base, mine: true, total: 128, onYourPlans: { count: 2, firstNames: ["Maya", "Sam"], popular: true } }} />,
    );
    assert.equal(count(out, "<button"), 1);
    assert.match(out, /data-testid="interest-heart-details"/);
    assert.match(out, /128 interested/);
    assert.match(out, /Popular on your plans/);
    assert.match(out, /Maya and 1 other on your plans are interested/);
    assert.ok(out.includes("We count how many people are interested. We never show who, unless they chose to show people on their plans."));
    assert.match(out, new RegExp(`href="${INTEREST_SETTINGS_HREF}"`));
    assert.match(out, /Who sees what you&#x27;re interested in/);
    const quiet = html(<InterestDetailsView summary={base} />);
    assert.doesNotMatch(quiet, /interest-count|interest-names|interest-popular-tag/);
    assert.match(quiet, />Interested</);
  });
});

describe("the account switch", () => {
  it("is off by default, and on only for a stored true", () => {
    assert.equal(interestsShownToPlans(undefined), false);
    assert.equal(interestsShownToPlans({}), false);
    assert.equal(interestsShownToPlans({ showInterestsToPlans: "true" }), false);
    assert.equal(interestsShownToPlans({ showInterestsToPlans: true }), true);
    const off = html(<InterestPrivacyCardView on={interestsShownToPlans(undefined)} />);
    assert.match(off, /data-testid="interest-privacy-switch"/);
    assert.match(off, /aria-checked="false"/);
    assert.match(off, /Show my interests to people on my plans/);
    assert.match(off, /Off unless you turn it on\./);
    assert.match(off, /id="interests"/);
    assert.match(html(<InterestPrivacyCardView on />), /aria-checked="true"/);
  });

  it("has one switch: there is no count-me-in-the-totals control", () => {
    const out = html(<InterestPrivacyCardView on={false} />);
    assert.equal(count(out, 'role="switch"'), 1);
    assert.doesNotMatch(out, /Count me in|totals|either/);
  });
});

describe("popular with your group", () => {
  it("says how many guests liked a stop and tags the favorite; no hearts draws nothing", () => {
    assert.equal(html(<GroupHeartsLine hearts={0} popular={false} />), "");
    assert.equal(html(<GroupHeartsLine hearts={undefined} popular />), "");
    const one = html(<GroupHeartsLine hearts={1} popular={false} />);
    assert.match(one, /1 guest would like this/);
    assert.doesNotMatch(one, /group-popular-tag/);
    const top = html(<GroupHeartsLine hearts={6} popular />);
    assert.match(top, /data-testid="group-popular-tag"[^>]*>Popular with your group</);
    assert.match(top, /6 guests would like this/);
  });

  it("the plan board tags the stop with the most hearts at 2 or more, and nothing below 2", () => {
    const data = {
      days: [
        { dayNumber: 1, date: "2027-04-09", activities: [{ id: "tenryu", name: "Tenryu-ji", dayNumber: 1 }, { id: "dinner", name: "Welcome dinner", dayNumber: 1 }] },
        { dayNumber: 2, date: "2027-04-10", activities: [{ id: "walk", name: "Gion lantern walk", dayNumber: 2 }, { id: "brunch", name: "Farewell brunch", dayNumber: 2 }] },
      ],
    };
    const board = (hearts: Record<string, number> | null) => html(<DaysBoard data={data as any} role="traveler" groupHearts={hearts} />);
    const plain = board(null);
    assert.equal(count(plain, 'data-testid="r3-stop-card"'), 4);
    assert.doesNotMatch(plain, /group-hearts/);
    const liked = board({ dinner: 6, walk: 2, brunch: 1 });
    assert.equal(count(liked, 'data-testid="group-popular-tag"'), 1);
    assert.match(liked, /6 guests would like this/);
    assert.match(liked, /2 guests would like this/);
    assert.match(liked, /1 guest would like this/);
    assert.doesNotMatch(board({ brunch: 1 }), /group-popular-tag/);
  });
});

describe("the mark carried across sign-in", () => {
  const ref = { contentType: "city_event" as const, contentId: "gion-lantern" };

  it("is replayed once, on its own card only, and not after it expires", () => {
    const store = memoryStore();
    writePendingInterest(ref, "Kyoto", 1_000, store);
    assert.equal(takePendingInterest({ contentType: "event", contentId: "other" }, 2_000, store), null);
    assert.ok(store.getItem(PENDING_INTEREST_KEY), "left for its own card");
    assert.deepEqual(takePendingInterest(ref, 2_000, store), { ...ref, city: "Kyoto", expiresAt: 1_000 + 60 * 60 * 1000 });
    assert.equal(takePendingInterest(ref, 2_000, store), null);
    writePendingInterest(ref, null, 1_000, store);
    assert.equal(takePendingInterest(ref, 1_000 + 60 * 60 * 1000 + 1, store), null);
    assert.equal(store.getItem(PENDING_INTEREST_KEY), null);
    store.setItem(PENDING_INTEREST_KEY, "{not json");
    assert.equal(takePendingInterest(ref, 2_000, store), null);
  });

  it("offers the city plan only when the traveler has one there", () => {
    assert.equal(hasPlanInCity("Kyoto", [{ destination: "Kyoto, Japan" }]), true);
    assert.equal(hasPlanInCity("Kyoto", [{ destination: "Osaka, Japan" }]), false);
    assert.equal(hasPlanInCity("Kyoto", null), false);
    assert.equal(hasPlanInCity("", [{ destination: "" }]), false);
    assert.equal(INTEREST_UI_COPY.addToCityPlan("Kyoto"), "Add to your Kyoto plan");
  });
});
