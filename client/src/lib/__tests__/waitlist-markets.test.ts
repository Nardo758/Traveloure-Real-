/**
 * LW-2 (ledger `2026-10-16-lw2-all-markets-waitlist`): the waitlist's city list and its words for a city other
 * than Kyoto. DB-free.
 *
 *   M1  The picker list IS `OPERATING_MARKETS` — same keys, same city names, same order; no second list.
 *   M2  A market resolves: absent ⇒ the launch market, an operating key ⇒ itself, anything else ⇒ UNKNOWN_MARKET.
 *   M3  Consent is per city: Kyoto keeps F1's line word for word; every other city reads "Email me when Traveloure
 *       opens in <city>."; each market's version is `f1-2026-10-15:<market>`.
 *   M4  No city but Kyoto is promised "be first to book", a date, experts or providers — in the shared copy and in
 *       the page's non-Kyoto branches, which read that shared copy rather than restating it.
 *   M5  The picker is a single select: the page posts ONE `market`; each form has exactly TWO consent boxes (291b), each
 *       bound to its own key (`consent` → launch_waitlist_updates, `marketingConsent` → launch_marketing_news), the
 *       news box never pre-ticked. Neither is a multi-city box.
 *
 * Run: npx tsx --test client/src/lib/__tests__/waitlist-markets.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import {
  WAITLIST_CONSENT_LINE,
  WAITLIST_KYOTO_CONSENT_VERSION,
  WAITLIST_MARKET_OPTIONS,
  WAITLIST_TRIP_TYPES,
  waitlistJoinBodySchema,
  WAITLIST_OTHER_CITY_PROMPT,
  resolveWaitlistMarket,
  waitlistConsentLine,
  waitlistConsentVersion,
  waitlistOtherCityDone,
  waitlistOtherCityJoinButton,
  waitlistOtherCityProviderDone,
  waitlistOtherCityProviderLine,
} from "@shared/launch-waitlist";

const PAGE = fs.readFileSync(path.join(process.cwd(), "client/src/pages/launch-waitlist.tsx"), "utf8");

describe("M1 — the picker list is OPERATING_MARKETS", () => {
  it("matches key for key, name for name, in order", () => {
    assert.deepEqual(
      WAITLIST_MARKET_OPTIONS.map((m) => [m.key, m.city]),
      OPERATING_MARKETS.map((m) => [m.marketKey, m.cityName]),
    );
    assert.deepEqual(
      WAITLIST_MARKET_OPTIONS.map((m) => m.key),
      ["kyoto", "goa", "mumbai", "jaipur", "edinburgh", "porto", "bogota", "cartagena"],
    );
  });
});

describe("M2 — resolving the market", () => {
  it("defaults to the launch market and refuses anything off the list", () => {
    assert.deepEqual(resolveWaitlistMarket(undefined, "kyoto"), { ok: true, market: "kyoto" });
    assert.deepEqual(resolveWaitlistMarket("", "kyoto"), { ok: true, market: "kyoto" });
    assert.deepEqual(resolveWaitlistMarket("goa", "kyoto"), { ok: true, market: "goa" });
    assert.deepEqual(resolveWaitlistMarket("lisbon", "kyoto"), { ok: false, code: "UNKNOWN_MARKET" });
  });
});

describe("M3 — consent is per city", () => {
  it("keeps Kyoto's F1 line and names every other city", () => {
    assert.equal(waitlistConsentLine("kyoto"), WAITLIST_CONSENT_LINE);
    assert.equal(WAITLIST_CONSENT_LINE, "Join the Kyoto list");
    assert.equal(waitlistConsentVersion("kyoto"), WAITLIST_KYOTO_CONSENT_VERSION);
    assert.equal(waitlistConsentLine("goa"), "Email me when Traveloure opens in Goa.");
    assert.equal(waitlistConsentLine("cartagena"), "Email me when Traveloure opens in Cartagena.");
    for (const m of WAITLIST_MARKET_OPTIONS) {
      if (m.key === "kyoto") continue;
      assert.equal(waitlistConsentVersion(m.key), `f1-2026-10-15:${m.key}`);
    }
  });
});

describe("M4 — no promise for another city beyond an email when it opens", () => {
  const banned = /first to book|book first|\b(19|20)\d{2}\b|january|february|march|april|may|june|july|august|september|october|november|december|expert|provider|guide/i;
  it("in the shared copy", () => {
    assert.equal(WAITLIST_OTHER_CITY_PROMPT, "Planning somewhere else? Tell us where.");
    for (const m of WAITLIST_MARKET_OPTIONS.filter((x) => x.key !== "kyoto")) {
      const lines = [
        waitlistConsentLine(m.key),
        waitlistOtherCityJoinButton(m.city),
        waitlistOtherCityDone(m.city, true),
        waitlistOtherCityDone(m.city, false),
        waitlistOtherCityProviderLine(m.city),
        waitlistOtherCityProviderDone(m.city),
      ];
      for (const line of lines) assert.doesNotMatch(line, banned, line);
    }
    assert.equal(waitlistOtherCityDone("Goa", true), "We'll email you when Traveloure opens in Goa.");
    assert.equal(waitlistOtherCityProviderLine("Goa"), "Know Goa? Send us your details and we'll be in touch when we open there.");
  });
  it("on the page: the preset list is gone and the note is free text", () => {
    assert.equal((PAGE.match(/Planning somewhere else\? Tell us where\./g) ?? []).length, 0, "the prompt is the shared constant, not retyped");
    assert.ok(PAGE.includes("WAITLIST_OTHER_CITY_PROMPT"));
    assert.equal((PAGE.match(/<ElsewhereField /g) ?? []).length, 1, "only the traveler form carries the note");
    assert.doesNotMatch(PAGE, /<option[^>]*>Goa</);
    for (const city of ["Goa", "Mumbai", "Jaipur", "Edinburgh", "Porto", "Bogotá", "Cartagena"]) {
      assert.equal(PAGE.includes(city), false, city);
    }
    assert.ok(PAGE.includes("WAITLIST_PARTNER_CONSENT_LINE"));
    assert.ok(PAGE.includes("role === \"traveler\" ? waitlistConsentLine(market)"));
    assert.ok(WAITLIST_TRIP_TYPES.some((t) => t.key === "wedding" && t.label === "Wedding"));
    assert.equal(PAGE.includes("WAITLIST_TRIP_TYPES.map"), false, "WL-1 hides the traveler trip-type field");
    assert.equal(PAGE.includes('data-testid="input-waitlist-worry"'), false, "WL-1 hides the worry box");
  });
});

describe("M5 — the other city is an optional note, and the sign-up stays one market", () => {
  it("posts one market and an optional otherCity, with one consent box", () => {
    assert.equal((PAGE.match(/<select id=\{id\}/g) ?? []).length, 0, "no city select");
    assert.doesNotMatch(PAGE, /<select[^>]*multiple/);
    // WAIT-1 (§7, sanctioned): each form posts its markets list (the page's market pre-ticked), not one `market`.
    assert.equal((PAGE.match(/\n      markets,\n/g) ?? []).length, 2, "each form posts its markets");
    assert.equal((PAGE.match(/otherCity: otherCity\.trim\(\)/g) ?? []).length, 1, "only the traveler form posts the note");
    // 291b (ruling 2): exactly two boxes per form, through ONE shared component carrying the role.
    assert.equal((PAGE.match(/<ConsentBoxes\n/g) ?? []).length, 2, "each form draws the shared consent boxes once");
    assert.ok(PAGE.includes('<ConsentBoxes\n        role="traveler"') && PAGE.includes('<ConsentBoxes\n        role="provider"'));
    assert.equal((PAGE.match(/<ConsentTick /g) ?? []).length, 1, "box 1 inside the shared component");
    assert.equal((PAGE.match(/<MarketingTick /g) ?? []).length, 1, "box 2 inside the shared component");
    assert.ok(PAGE.includes("checked={consent} onChange={onConsent}"), "box 1 is bound to consent");
    assert.ok(PAGE.includes("checked={marketingConsent} onChange={onMarketingConsent}"), "box 2 is bound to marketingConsent");
    assert.equal((PAGE.match(/const \[marketingConsent, setMarketingConsent\] = useState\(false\);/g) ?? []).length, 2, "box 2 unticked by default");
    assert.equal((PAGE.match(/\n      consent,\n      marketingConsent: marketingOpen && marketingConsent,\n/g) ?? []).length, 2, "each key posted on its own");
    const parsed = waitlistJoinBodySchema.safeParse({ email: "a@b.co", contactName: "T", otherCity: "Lisbon" });
    assert.equal(parsed.success, true);
    const tooLong = waitlistJoinBodySchema.safeParse({ email: "a@b.co", contactName: "T", otherCity: "x".repeat(121) });
    assert.equal(tooLong.success, false);
  });
});
