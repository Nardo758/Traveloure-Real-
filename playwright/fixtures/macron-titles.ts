/**
 * Macron-title fixtures (ledger `2026-11-30-listing-no-photo`).
 *
 * The seeded copy has no macron in a plan or ready-made title ("Kyoto Discovery Trip", "Quiet Gion: A Dawn-to-Dusk
 * Kyoto Day"), so a capture of those proves nothing about ō/ū. These fixtures exist for one reason: give the capture
 * spec a plan and a ready-made row whose titles really carry the macron vowels, owned by the same user the capture
 * session logs in as, so the plan page loads instead of rendering its "not found" state.
 *
 * Every title is authored as NFC with precomposed characters (U+014C Ō, U+014D ō, U+016B ū) — the same rule
 * `shared/__tests__/title-macrons.test.ts` pins for app copy.
 */

/** The plan the capture spec opens. Owned by the capture user so `/plans/:tripId` resolves. */
export const MACRON_PLAN = {
  title: "Ky\u014dto Autumn Plan",
  destination: "Kyoto",
  startDate: "2027-04-01",
  endDate: "2027-04-05",
  status: "draft",
} as const;

/** A ready-made title that exercises BOTH macrons (Ō U+014C and ū U+016B) in one string. */
export const MACRON_READY_MADE = {
  title: "\u014Chara Waf\u016b Day: Kyoto Bridal Textiles",
  market: "Kyoto",
} as const;

/** The substring each capture must find on the page. The spec fails when a locator matches nothing. */
export const MACRON_PROBES = {
  plan: "Ky\u014dto",
  readyMade: "Waf\u016b",
} as const;

/** Both fixture titles must be NFC; imported by the guard test so a decomposed edit fails at unit speed. */
export const MACRON_TITLES = [MACRON_PLAN.title, MACRON_READY_MADE.title];
