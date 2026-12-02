/**
 * The provider-outreach copy, pinned (ledger `2026-12-01-for-providers-landing`).
 *
 * The brief for `/for-providers` is mostly a set of NEGATIVE copy rules — no waived-fee claim, no fee number, no city
 * name, and none of "AI", "bot", "verified", "founding" or "coming soon". A review catches those once; a test catches
 * them on every future edit. This file is that test, plus the verbatim pins for Leon's approved wording.
 *
 * C1 every approved string is spelled exactly as approved (a rewording is a diff, not a silent drift)
 * C2 the copy carries no digit at all — no "0%", no "keep 100%", no "$5" and no invented price
 * C3 no city name from the ratified markets list appears (the page is city-agnostic by construction)
 * C4 none of the banned words appear ("AI", "bot", "verified", "founding", "coming soon")
 * C5 the DRAFT strings for the two other surfaces obey C2–C4 as well, and the destinations are the decided ones
 *
 * Run: npx tsx --test client/src/lib/__tests__/for-providers-copy.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import * as copy from "../for-providers-copy";

const PAGE_STRINGS = {
  FOR_PROVIDERS_EYEBROW: "FOR SERVICE PROVIDERS",
  FOR_PROVIDERS_TITLE: "Your own booking page, built for your clients.",
  FOR_PROVIDERS_SUBHEAD:
    "Use Traveloure to take direct bookings from your own clients and receive requests from travelers planning trips in your city.",
  FOR_PROVIDERS_CTA: "Create your provider page",
  FOR_PROVIDERS_DIRECT_HEADING: "Built for your direct bookings",
  FOR_PROVIDERS_DIRECT_INTRO:
    "Already have your own clients and referral network? Share your booking link anywhere — your site, Instagram, email, or in person — without changing how you run your business.",
  FOR_PROVIDERS_CURRENCY_NOTE: "Quotes and Stripe payouts are processed in USD.",
  FOR_PROVIDERS_REACH_HEADING: "Also reach travelers planning trips in your city",
  FOR_PROVIDERS_REACH_BODY:
    "When travelers build a trip or event plan on Traveloure, your services can be discovered and added right alongside their schedule — using the same calendar and inbox you use for direct clients.",
  FOR_PROVIDERS_BOTTOM_HEADING: "Ready to set up your page?",
} as const;

/** The six tool cards, in the approved order. */
const APPROVED_TOOLS = [
  ["Direct booking page", "Your own public page listing your services, availability, and details."],
  ["Booking link and QR code", "A shareable link and printable QR code so your own clients can book you directly."],
  ["Calendar", "Keep your availability in one place and avoid double bookings."],
  ["Inbox", "Message clients before and after they book, all in one thread."],
  ["Custom quotes", "Send tailored quotes in USD for private groups, events, and custom requests."],
  [
    "Stripe payouts",
    "Payouts go through Stripe to your bank details. As a partner you never enter a card.",
  ],
] as const;

/** Every string the page and the two other surfaces draw — what the rules below are applied to. */
const ALL_STRINGS: string[] = [
  ...Object.values(PAGE_STRINGS),
  ...copy.FOR_PROVIDERS_TOOLS.flatMap((tool) => [tool.title, tool.body]),
  copy.SERVICES_PROVIDER_INVITE_LINE,
  copy.SERVICES_PROVIDER_INVITE_CTA,
  copy.EARN_FOR_PROVIDERS_LABEL,
];

test("C1: the approved page copy is verbatim", () => {
  for (const [key, approved] of Object.entries(PAGE_STRINGS)) {
    assert.equal((copy as Record<string, unknown>)[key], approved, `${key} does not match the approved wording`);
  }
  assert.deepEqual(
    copy.FOR_PROVIDERS_TOOLS.map((tool) => [tool.title, tool.body]),
    APPROVED_TOOLS.map(([title, body]) => [title, body]),
    "the six tool cards, their wording and their order are the approved ones",
  );
  console.log(`[for-providers-copy] strings=${ALL_STRINGS.length} tools=${copy.FOR_PROVIDERS_TOOLS.length}`);
});

test("C2: no string carries a digit — no fee number, no percentage, no price", () => {
  const withDigits = ALL_STRINGS.filter((s) => /[0-9]/.test(s));
  assert.deepEqual(withDigits, [], "a fee number or percentage appeared in the copy");
});

/**
 * A city name as a WHOLE WORD, unicode-correct. `\b` is ASCII-only: it treats `á` as a non-word character, so
 * `\bBogotá\b` matches inside `Bogotános` (the boundary sits between `á` and `n`… inverted) and would MISS the city at
 * a string end. A letter lookaround is the honest test: no letter before, no letter after.
 */
function cityPattern(cityName: string): RegExp {
  return new RegExp(`(?<!\\p{L})${cityName}(?!\\p{L})`, "iu");
}

test("C3: no city from the ratified markets list is named", () => {
  const named = ALL_STRINGS.flatMap((s) =>
    OPERATING_MARKETS.filter((m) => cityPattern(m.cityName).test(s)).map((m) => `${m.cityName}: ${s.slice(0, 60)}`),
  );
  assert.deepEqual(named, [], "the page must stay city-agnostic");
});

test("C3b: the city predicate catches non-ASCII endings and refuses longer words", () => {
  const bogota = cityPattern("Bogotá");
  // flagged: mid-sentence, before punctuation, at end-of-string
  assert.equal(bogota.test("Plan a trip to Bogotá next spring"), true, "mid-sentence");
  assert.equal(bogota.test("We met in Bogotá."), true, "before punctuation");
  assert.equal(bogota.test("The market is Bogotá"), true, "at end-of-string");
  // not flagged: the same letters inside a longer word, in either direction
  assert.equal(bogota.test("Bogotános is not a city"), false, "a longer word that starts with the city");
  assert.equal(bogota.test("Bogotáite"), false, "a longer word that extends the city");
  assert.equal(cityPattern("Kyoto").test("Kyotoite"), false, "Kyoto inside Kyotoite is not the city");
  console.log("[for-providers-copy] city predicate: Bogotá flagged, Bogotános/Kyotoite refused");
});

test("C4: none of the banned words appear", () => {
  const banned = [/coming soon/i, /\bAI\b/, /\bbots?\b/i, /\bverified\b/i, /\bfounding\b/i];
  const hits = ALL_STRINGS.filter((s) => banned.some((re) => re.test(s)));
  assert.deepEqual(hits, [], "banned wording appeared in the copy");
});

test("C5: the two surfaces point at the decided destinations", () => {
  assert.equal(copy.FOR_PROVIDERS_APPLY_HREF, "/become-provider", "every page CTA goes to the provider application");
  // the /services empty state and the /earn door both target the outreach page (asserted on the pages by the spec)
  assert.match(copy.SERVICES_PROVIDER_INVITE_CTA, /provider page/i);
  assert.match(copy.EARN_FOR_PROVIDERS_LABEL, /provider page/i);
});

test("C6: the DRAFT strings are marked DRAFT where they are written", () => {
  const src = readFileSync(fileURLToPath(new URL("../for-providers-copy.ts", import.meta.url)), "utf8");
  for (const name of ["SERVICES_PROVIDER_INVITE_LINE", "SERVICES_PROVIDER_INVITE_CTA", "EARN_FOR_PROVIDERS_LABEL"]) {
    const at = src.indexOf(name);
    assert.ok(at > 0, `${name} is declared`);
    const before = src.slice(Math.max(0, at - 220), at);
    assert.match(before, /DRAFT/, `${name} carries a DRAFT marker for Leon's stamp`);
  }
});
