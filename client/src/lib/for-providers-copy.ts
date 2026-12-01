/**
 * The provider-outreach copy, spelled once (ledger `2026-12-01-for-providers-landing`).
 *
 * PURE — no React, no router, no client imports — so the wording can be pinned by a unit test (`for-providers-copy.test.ts`)
 * and read by both surfaces that need it: the `/for-providers` page and the `/services` empty state.
 *
 * EVERY string marked APPROVED is Leon's wording, verbatim (Dec 1 2026). EVERY string marked DRAFT is new and waits for
 * his stamp; the DRAFT ones are listed in the PR body.
 *
 * THE COPY RULES are the reason the page exists, so the test enforces them mechanically: no waived-fee claim, no
 * fee number, no city name, and none of "AI", "bot", "verified", "founding" or "coming soon". A future edit that adds
 * one of those fails at unit speed instead of shipping.
 */

// ── The page (APPROVED) ───────────────────────────────────────────────────────────────────────────────────────────
export const FOR_PROVIDERS_EYEBROW = "FOR SERVICE PROVIDERS";
export const FOR_PROVIDERS_TITLE = "Your own booking page, built for your clients.";
export const FOR_PROVIDERS_SUBHEAD =
  "Use Traveloure to take direct bookings from your own clients and receive requests from travelers planning trips in your city.";
export const FOR_PROVIDERS_CTA = "Create your provider page";
export const FOR_PROVIDERS_APPLY_HREF = "/become-provider";

export const FOR_PROVIDERS_DIRECT_HEADING = "Built for your direct bookings";
export const FOR_PROVIDERS_DIRECT_INTRO =
  "Already have your own clients and referral network? Share your booking link anywhere — your site, Instagram, email, or in person — without changing how you run your business.";

export const FOR_PROVIDERS_TOOLS = [
  {
    key: "direct-booking-page",
    title: "Direct booking page",
    body: "Your own public page listing your services, availability, and details.",
  },
  {
    key: "booking-link-qr",
    title: "Booking link and QR code",
    body: "A shareable link and printable QR code so your own clients can book you directly.",
  },
  {
    key: "calendar",
    title: "Calendar",
    body: "Keep your availability in one place and avoid double bookings.",
  },
  {
    key: "inbox",
    title: "Inbox",
    body: "Message clients before and after they book, all in one thread.",
  },
  {
    key: "custom-quotes",
    title: "Custom quotes",
    body: "Send tailored quotes in USD for private groups, events, and custom requests.",
  },
  {
    key: "stripe-payouts",
    title: "Stripe payouts",
    body: "Payouts go through Stripe to your bank details. As a partner you never enter a card.",
  },
] as const;

export const FOR_PROVIDERS_CURRENCY_NOTE = "Quotes and Stripe payouts are processed in USD.";

export const FOR_PROVIDERS_REACH_HEADING = "Also reach travelers planning trips in your city";
export const FOR_PROVIDERS_REACH_BODY =
  "When travelers build a trip or event plan on Traveloure, your services can be discovered and added right alongside their schedule — using the same calendar and inbox you use for direct clients.";

export const FOR_PROVIDERS_BOTTOM_HEADING = "Ready to set up your page?";

// ── /services empty state (DRAFT — Leon's stamp needed) ──────────────────────────────────────────────────────────
/** DRAFT: the line above the empty state's provider link. City-agnostic, fee-free, promise-free. */
export const SERVICES_PROVIDER_INVITE_LINE = "Run a service travelers can book? You can set up your own provider page.";
/** DRAFT: the empty state's link label. */
export const SERVICES_PROVIDER_INVITE_CTA = "Set up your provider page →";

// ── /earn's provider door (DRAFT — Leon's stamp needed) ──────────────────────────────────────────────────────────
/** DRAFT: the link from the provider role's catalog to the outreach page. */
export const EARN_FOR_PROVIDERS_LABEL = "See what your provider page includes →";
