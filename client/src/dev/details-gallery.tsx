/**
 * Details views — the capture harness (board 5, 2026-12-09).
 *
 * WHY A HARNESS AND NOT THE APP. The seven views need data that does not exist yet locally: a three-state transport
 * field, a nearest station with walk minutes, a previous stop. The strings file names those gaps. Rather than seeding a
 * database (this lane writes nothing) or hand-building markup that is not the shipped components, this page mounts the
 * REAL components — EventDetails, GemDetails, ServiceDetails, SupplyDetails, RecommendationDetails, ReadyMadeDetails,
 * ExpertProfileDetails and the one DetailsView they all draw — over fixtures.
 *
 * Every network call is answered from the fixture table below, so a capture is hermetic: no database, no server, no
 * live network. It is a dev-only page (`npx vite` serves /dev/details-gallery.html); the production build never sees it.
 *
 *   ?view=event|gem|service|supply|recommendation|ready-made|expert
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ReadyMadeDetailPage from "@/pages/ready-made-detail";
import { GuestTripProvider } from "@/contexts/GuestTripContext";
import { SignInModalProvider } from "@/contexts/SignInModalContext";
import { EventDetails } from "@/components/details/EventDetails";
import { GemDetails } from "@/components/details/GemDetails";
import { ServiceDetails } from "@/components/details/ServiceDetails";
import { SupplyDetails } from "@/components/details/SupplyDetails";
import { RecommendationDetails } from "@/components/details/RecommendationDetails";
import { ReadyMadeDetails } from "@/components/details/ReadyMadeDetails";
import { ExpertProfileDetails } from "@/components/details/ExpertProfileDetails";
import { Layout } from "@/components/layout";
import { Toaster } from "@/components/ui/toaster";
import { ReadyMadePlanCardView, stopDetailRows, type BoughtReadyMade } from "@/components/plan/ReadyMadePlanCard";
import { DayBlock } from "@/components/plan/DayBlock";
import { ItemRow } from "@/components/plan/ItemRow";
import { ItemSheet } from "@/components/plan/ItemSheet";
import { LegReviewDrawer } from "@/components/plan/LegReviewDrawer";
import ReadyMadeListingPanel from "@/components/expert/ready-made-listing-panel";
import { WorkstationCanvas } from "@/pages/expert/workspace";
import { PlanningProvider } from "@/contexts/PlanningContext";
import { ReadyMadeMinScoreSetting, ReadyMadeReviewPanel } from "@/components/admin/ready-made-review-panel";
import { ReadyMadeNotOnSale } from "@/components/details/ReadyMadeNotOnSale";
import { ReadyMadeBuyerPreview } from "@/components/expert/ready-made-buyer-preview";
import { evaluateBuildStandard, scoreShortfallLine } from "@shared/ready-made-build-standard";
import { ActiveConsoleProvider } from "@/contexts/ActiveConsoleContext";
import { TripQueueProvider } from "@/contexts/TripQueueContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocalEventForm } from "@/components/expert/local-event-form";
import { LocalEventsBoard } from "@/pages/expert/local-events";
import { LocalEventQueue } from "@/pages/admin/local-events";
import { BentoTile } from "@/components/bento/BentoTile";
import { BentoMeta } from "@/components/bento/BentoMeta";
import { bentoFront } from "@/lib/bento-front";
import { VenuePageBody } from "@/components/venues/VenuePageBody";
import { VenuesRow } from "@/components/venues/VenuesWithEventsRow";
import { DetailsRowLine } from "@/components/details/DetailsRows";
import { eventDetailsContent } from "@/lib/details-sections";
import type { VenuePageData } from "@/lib/venue-page";
import { WeekendDigestCardView } from "@/components/weekend-digest/WeekendDigestCard";
import { WeekendDigestPromptView } from "@/components/weekend-digest/WeekendDigestPrompt";
import { WeekendDigestUnsubscribeView } from "@/pages/weekend-digest-unsubscribe";
import type { DigestUnsubscribeState, WeekendDigestState } from "@/lib/weekend-digest";
import { gemDetailsFacts, serviceDetailsFacts } from "@/lib/bento-front";
import { ADD_COPY } from "@/lib/add-to-plan";

// ─── Fixtures: the board's own Kyoto example content, as records ────────────────────────────────────

const MY_EVENT_BASE = {
  status: "in_review", editReviewStatus: null, city: "Kyoto", neighbourhoodId: "nb-gion", venue: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa, Higashiyama Ward",
  venueLat: 35.0037, venueLng: 135.7785, startsAt: "2026-12-19T09:00:00.000Z", endsAt: "2026-12-19T13:00:00.000Z", startTimeKnown: true,
  priceKind: null, priceCents: null, priceCurrency: null, priceLine: null, description: "Paper lanterns, street food and craft stalls along the shrine approach.",
  imagePath: null, imageAuthor: null, imageLicense: null, imageSource: null, verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/lantern-market", verifyNote: null,
  teamMessage: null, editWaiting: false, canEdit: true, canWithdraw: true, submittedAt: "2026-12-10T02:00:00.000Z", reviewedAt: null,
};
const REVIEW_EVENT_BASE = {
  authorId: "harness-author", title: "Gion lantern night market", city: "Kyoto", neighbourhoodId: "nb-gion", venue: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa, Higashiyama Ward",
  venueLat: 35.0037, venueLng: 135.7785, startsAt: "2026-12-19T09:00:00.000Z", endsAt: "2026-12-19T13:00:00.000Z", startTimeKnown: true,
  priceKind: "free", priceCents: null, priceCurrency: null, description: "Paper lanterns, street food and craft stalls along the shrine approach.",
  imagePath: "https://example.org/lanterns.jpg", imageAuthor: "Aiko Tanaka", imageLicense: null, imageSource: null,
  verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/lantern-market", verifyNote: "I live two streets away. The shrine posts the dates on its notice board each December.",
  editReviewStatus: null, submittedAt: "2026-12-11T02:00:00.000Z", updatedAt: "2026-12-11T02:00:00.000Z",
};
/** Three feed rows as the location feed sends them: Free with a credit, no price with a credit, and Paid. */
// Venue "what's on" fixtures (board-venue-whats-on). The cover is a test fixture and says so in its credit.
const venueBadges = (over: Partial<{ tonight: boolean; thisWeekend: boolean; free: boolean }> = {}) => ({ tonight: false, thisWeekend: false, free: false, ...over });
const venueEvent = (over: Record<string, unknown>) => ({ city: "Kyoto", venue: "Yasaka Shrine", nights: 1, ...over }) as any;
const VENUE_PAGE: VenuePageData = {
  venue: {
    name: "Yasaka Shrine", city: "Kyoto", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine",
    neighbourhood: "Gion", neighbourhoodSlug: "gion", address: "625 Gionmachi Kitagawa, Higashiyama Ward, Kyoto",
    lat: 35.0037, lng: 135.7785, officialUrl: "https://yasaka.example/", placeId: "fixture-place-yasaka", canSave: true,
  },
  cover: { url: "/images/landing/hero-fushimi-inari.jpg", source: "fixture", license: "not a licensed photo", attribution: "Traveloure test fixture" },
  hours: { lines: ["Open 24 hours"], checked: "checked Dec 2, 2026", sourceName: "Yasaka Shrine", sourceUrl: "https://yasaka.example/hours" },
  events: [
    venueEvent({ id: "v-e1", sourceId: "ev-lantern-evening", title: "Winter lantern evening", firstDate: "2026-12-11", lastDate: "2026-12-11", startTime: "18:00", priceLine: "Free", isFree: true, badges: venueBadges({ tonight: true, free: true }) }),
    venueEvent({ id: "v-e2", sourceId: "ev-craft-market", title: "Gion craft market", firstDate: "2026-12-12", lastDate: "2026-12-12", startTime: "10:00", priceLine: "From JPY 1,500", isFree: false, badges: venueBadges({ thisWeekend: true }) }),
    venueEvent({ id: "v-e3", sourceId: "ev-okera-fire", title: "New Year's Eve okera fire", firstDate: "2026-12-31", lastDate: "2026-12-31", startTime: null, priceLine: null, isFree: false, badges: venueBadges() }),
  ],
  upcomingCount: 3, lastEventEndedOn: null, indexable: true,
};
const VENUE_EMPTY: VenuePageData = {
  venue: {
    name: "ROHM Theatre Kyoto", city: "Kyoto", cityKey: "kyoto", slug: "rohm-theatre-kyoto", path: "/venues/kyoto/rohm-theatre-kyoto",
    neighbourhood: "Okazaki", neighbourhoodSlug: "okazaki", address: "13 Okazaki Saishojicho, Sakyo Ward, Kyoto",
    lat: null, lng: null, officialUrl: null, placeId: null, canSave: false,
  },
  cover: null, hours: null, events: [], upcomingCount: 0, lastEventEndedOn: "2026-11-21", indexable: false,
};
const VENUE_BTN = "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-lg border px-3.5 text-[13px] font-semibold";

const SHARED_FEED_EVENTS = [
  { id: "fe-1", sourceId: "ev-lantern", planKind: "city_event", title: "Gion lantern night market", city: "Kyoto", date: "2026-12-19", firstDate: "2026-12-19", lastDate: "2026-12-19", startTime: "18:00", venueName: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa, Higashiyama Ward", areaName: "Gion", venueLat: 35.0037, venueLng: 135.7785, isFree: true, priceLine: "Free", description: "Paper lanterns, street food and craft stalls along the shrine approach.", officialUrl: "https://yasaka-shrine.example/lantern-market", ticketUrl: null, imageUrl: "/images/landing/hero-fushimi-inari.jpg", sharedBy: { name: "Aiko Tanaka", handle: "aiko" } },
  { id: "fe-2", sourceId: "ev-bamboo", planKind: "city_event", title: "Arashiyama bamboo light-up", city: "Kyoto", date: "2026-12-12", firstDate: "2026-12-12", lastDate: "2026-12-21", venueName: "Arashiyama bamboo grove", areaName: "Arashiyama", isFree: false, priceLine: null, description: "The grove path is lit after dark for ten nights.", ticketUrl: null, imageUrl: null, sharedBy: { name: "Kenji Mori", handle: null } },
  { id: "fe-3", sourceId: "ev-jazz", planKind: "city_event", title: "Kyoto jazz festival", city: "Kyoto", date: "2026-12-19", firstDate: "2026-12-19", lastDate: "2026-12-19", startTime: "19:00", venueName: "ROHM Theatre Kyoto", areaName: "Okazaki", isFree: false, priceLine: "From JPY 4,500", description: "One night, four bands.", ticketUrl: null, imageUrl: null, sharedBy: { name: "Kenji Mori", handle: null } },
];

const EVENT = {
  id: "ev-chionin",
  sourceId: "kyoto-chionin-bell",
  title: "New Year's Eve bell at Chion-in",
  city: "Kyoto",
  marketKey: "kyoto",
  neighbourhood: "Higashiyama",
  venue: "Chion-in",
  // The venue's own stored point (city_events.venue_lat/venue_lng). The Details map draws it; nothing is geocoded.
  venueLat: 35.0055,
  venueLng: 135.782,
  startsAt: "2026-12-31T22:40:00.000Z",
  endsAt: "2027-01-01T00:30:00.000Z",
  nights: 1,
  daysUntil: 22,
  firstDate: "2026-12-31",
  lastDate: "2027-01-01",
  startTime: "22:40",
  ticketUrl: null,
  officialUrl: "https://chion-in.example/new-year",
  blurb:
    "Seventeen monks strike the great bell 108 times to see out the year. You watch; you don't ring it.\n\nThe bell is among the largest in Japan. The team swings the beam together on a count, and one monk throws his whole weight back on the rope.",
  // A Commons-hosted cover with a full credit. The capture script intercepts the host and serves a local SVG, so the
  // gallery and its credit line are drawn exactly as they are in the product, with no live network call.
  imagePath: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c1/Capture-Chionin.svg/960px-Capture-Chionin.svg",
  imageAuthor: "Traveloure test fixture",
  // One display line, so the cover credit matches the gallery's fixture rows exactly.
  imageCreditDisplay: "Photo: Traveloure test fixture, not a licensed photo",
  imageLicense: "Test fixture, not a licensed photo",
  imageSource: "Traveloure test fixture",
  // The event's own approved city_event_photos (the seeder's rows): two more photos, each with its own credit. Test
  // fixtures, said out loud in the credit.
  photos: [
    {
      url: "/images/landing/hero-fushimi-inari.jpg",
      author: "Traveloure test fixture",
      licence: "not a licensed photo",
      source: "Traveloure test fixture",
      display: "Photo: Traveloure test fixture, not a licensed photo",
    },
    {
      url: "/images/landing/hero-bogota.jpg",
      author: "Traveloure test fixture",
      licence: "not a licensed photo",
      source: "Traveloure test fixture",
      display: "Photo: Traveloure test fixture, not a licensed photo",
    },
  ],
  partner: false,
  /** Fixture-only: the three fields board 5 adds but no table stores yet. */
  priceNote: "Free to watch",
  transport: { state: "not_included", where: "venue" },
  goodToKnow: [
    "The grounds fill early. Arrive well before the first strike.",
    "Entry closes once the viewing area is full.",
    "It is outdoors and cold. Dress for a long stand.",
  ],
  station: "Higashiyama Station",
  stationWalkMinutes: 10,
  lastStopName: "Kodai-ji",
  lastStopMinutes: 14,
};


const GEM = {
  id: "gem-kibune",
  placeId: "place-kibune",
  placeName: "Kibune Shrine",
  placeType: "shrine",
  city: "Kyoto",
  neighbourhood: "Kurama and Kibune",
  description: "A mountain shrine reached by a flight of stone steps lined with red lanterns.",
  whyLocalsLoveIt:
    "It is dedicated to the god of water. In summer the river below is lined with dining platforms built over the stream.",
  imageUrl: "/images/landing/hero-fushimi-inari.jpg",
  imageCredit:
    "Traveloure test fixture. Source: https://commons.wikimedia.org/wiki/File:Capture-Kibune.jpg License: https://creativecommons.org/licenses/by-sa/4.0/",
  // One display line, as the event fixture carries: a fixture never names a real author or licence.
  imageCreditDisplay: "Photo: Traveloure test fixture, not a licensed photo",
  sourceUrl: "https://kibune.example",
  // The gem's stored point, appended by the city gem read as of Dec 10 2026 (travel_pulse_hidden_gems.latitude/longitude).
  lat: 35.1155,
  lng: 135.7622,
  bestFor: ["A quiet morning", "photos of the lantern steps"],
  hours: "6 am to 8 pm, shorter in winter",
  admission: "Free",
  factCheckedOn: "2026-12-01",
  factSource: "Kibune Shrine official site",
  curatedBy: { id: "c1", firstName: "Mika", lastName: "" },
  transport: null,
  station: "Kibuneguchi Station",
  stationWalkMinutes: 30,
  lastStopName: "Kurama-dera",
  lastStopMinutes: 55,
};

const SERVICE = {
  id: "svc-tea",
  serviceName: "Tea ceremony in a Gion townhouse",
  serviceType: "experience",
  categoryName: "Service",
  city: "Kyoto",
  neighborhoodName: "Gion",
  description:
    "A host walks you through a full tea ceremony in a restored townhouse, then you whisk a bowl yourself.",
  providerName: "Hana Tea Room",
  serviceImage: "/dev/capture/sage.svg",
  galleryImages: ["/dev/capture/blue.svg", "/dev/capture/clay.svg"],
  durationMinutes: 90,
  priceLabel: "By quote",
  quoteOnly: true,
  transport: { state: "not_included", where: "meeting_point" },
  whatIncluded: ["A bowl of matcha and a seasonal sweet", "A guided walk through each step", "Time for photos at the end"],
  meetingPoint: "Gion",
  addressAfterBooking: true,
  // The listing's confirmed pin (provider_services.latitude/longitude). A blurred point would NOT draw (ruling 7).
  latitude: 35.0036,
  longitude: 135.7788,
  station: "Gion-Shijo Station",
  stationWalkMinutes: 6,
};

/** The five-photo fixture item: its own key, its own rows, every one credited as a fixture. */
const FIVE = {
  ...SERVICE,
  id: "svc-five",
  serviceName: "Gion walk with five photos",
  // Cover + four provider images = five photos, so the block shows the "+2" tile (a service has no 3-photo cap).
  galleryImages: [
    "/images/landing/hero-kyoto-temple.jpg",
    "/images/landing/hero-fushimi-inari.jpg",
    "/images/landing/hero-bogota.jpg",
    "/images/landing/hero-generic-expert.jpg",
  ],
};
const SUPPLY = {
  id: "stay-ryokan",
  _kind: "supply-hotel",
  name: "Riverside ryokan in Arashiyama",
  description: "A small inn on the Katsura River, a short walk from Togetsukyo Bridge.",
  area: "Arashiyama",
  partner: "Stay Partners",
  imageUrl: "/dev/capture/blue.svg",
  transport: { state: "not_stated" },
  checkIn: "15:00",
  checkOut: "11:00",
  station: "Arashiyama Station (Hankyu)",
  stationWalkMinutes: 8,
  bookingLink: "https://stay-partners.example.test/ryokan",
};

/** Board 5 D's other half — an ACTIVITY from the same partner feed, which carries "Activity" beside "Stay" (Dec 10). */
const ACTIVITY = {
  id: "act-rafting",
  _kind: "supply-activity",
  name: "Morning rafting on the Hozu River",
  description: "Two hours on the water below Arashiyama, with a guide in every boat.",
  area: "Arashiyama",
  partner: "Activity Partners",
  imageUrl: "/dev/capture/clay.svg",
  durationMinutes: 120,
  transport: { state: "included", detail: "Pickup from your hotel." },
  station: "Arashiyama Station (Hankyu)",
  stationWalkMinutes: 6,
  bookingLink: "https://activity-partners.example.test/hozu",
};

const RECOMMENDATION = {
  offeringId: "rec-ippodo",
  displayName: "Ippodo Tea Kaboku Tearoom",
  city: "Kyoto",
  area: "Kawaramachi / Sanjo",
  tagline: "Good for tea lovers",
  reason: "It is a short walk from your Day 2 stops.",
  expertEndorsed: true,
  partner: "Fever",
  imageUrl: "/dev/capture/clay.svg",
  station: "Kyoto Shiyakusho-mae Station",
  stationWalkMinutes: 5,
  lastStopName: "Nishiki Market",
  lastStopMinutes: 9,
};

const READY_MADE = {
  id: "rm-three-days",
  title: "Three days in Kyoto: temples and tea",
  market: "Kyoto",
  durationDays: 3,
  price: 900, // fee-literal-ok: dev gallery fixture listing price, not a fee
  description:
    "A plan package built by a local expert: three paced days with the walking already worked out.",
  // The server's own shapes (GET /api/ready-made/:id): one derived headline per day, the migration 482 transport
  // line and Good to know list. No "Day 1 starts near" row: no station lookup exists, so the page hides it.
  dayOutline: [
    { dayNumber: 1, title: "Sannenzaka and Ninenzaka & more" },
    { dayNumber: 2, title: "Tenryu-ji & more" },
    { dayNumber: 3, title: "Kurama-dera & more" },
  ],
  transport: { state: "included", pickupType: null, note: null, pickupPlace: null },
  goodToKnow: ["Best from April to November.", "Day 3 includes a hill walk of about an hour."],
  authorName: "Aiko Tanaka",
  imageUrl: "/dev/capture/clay.svg",
  imageCreditDisplay: "Photo: Traveloure test fixture, not a licensed photo",
  imageCredit:
    "Aiko Tanaka / Wikimedia Commons, not a licensed photo. Source: https://commons.wikimedia.org/wiki/File:Capture-Kyoto.jpg License: https://creativecommons.org/licenses/by-sa/4.0/",
};

const EXPERT_PHOTOS = [
  "/images/landing/hero-kyoto-temple.jpg",
  "/images/landing/hero-fushimi-inari.jpg",
  "/images/landing/hero-bogota.jpg",
];

const EXPERT = {
  photos: EXPERT_PHOTOS,
  id: "expert-aiko",
  handle: "aiko",
  displayName: "Aiko Tanaka",
  city: "Kyoto",
  languages: ["English", "Japanese"],
  tagline: "Plans your trip with you, start to finish.",
  about:
    "I grew up in Kyoto and have guided here for twelve years. I plan slow days: fewer stops, better timing, and somewhere good to sit down.",
  offerings: [
    { name: "Plan check", price: "By quote" },
    { name: "Full trip plan", price: "By quote" },
  ],
  /** Fix 12: the round portrait the profile draws first. */
  avatarUrl: "/dev/capture/sage.svg",
};

// ─── Hermetic network: every /api call is answered from here, nothing leaves the page ───────────────

const API: Record<string, unknown> = {
  // A getter: the day fixture is declared further down the file, so it is read when asked for, not here.
  get "/api/trips/harness-build/plancard"() { return { days: STOP_FORM_PLAN_DAYS, placeFacts: {}, trip: { timezone: "Asia/Tokyo" } }; },
  "/api/trips/harness-build/transport-legs": { legs: [] },
  "/api/expert/workspace-context/harness-build": { mode: "authoring", listing: { id: "harness-listing", durationDays: 3 } },
  "/api/expert/ready-made/harness-listing/earnings-preview": { available: false, reason: "fixture" },
  "/api/expert/ready-made/harness-listing/readiness": { blocking: [], advisory: [] },
  "/api/expert/ready-made/harness-standard/earnings-preview": { available: false, reason: "fixture" },
  get "/api/expert/ready-made/harness-standard/readiness"() { return standardReadinessFixture(); },
  // Part 4: the admin review of a first submission and of an edit to a live listing, and the author's live listing.
  "/api/admin/ready-made/min-quality-score": { minimumScore: 70 },
  // Part 5: the author's review level, a listing warned by the monthly check and a paused one.
  "/api/expert/ready-made/review-level": { level: "full", approved: 2, sales: 6, cleanDays: 41, approvedMet: false, salesMet: false, cleanMet: false, reviewedSinceResetMet: true, lastResetAt: null, lastResetReason: null },
  "/api/expert/ready-made/harness-warned/earnings-preview": { available: false, reason: "fixture" },
  get "/api/expert/ready-made/harness-warned/readiness"() { return { ...liveReadinessFixture(), recheckFailures: RECHECK_FAILURES.slice(0, 1) }; },
  "/api/expert/ready-made/harness-paused/earnings-preview": { available: false, reason: "fixture" },
  get "/api/expert/ready-made/harness-paused/readiness"() { return { ...liveReadinessFixture(), recheckFailures: RECHECK_FAILURES }; },
  get "/api/admin/ready-made/harness-review/review"() {
    const r = standardReadinessFixture();
    return { id: "harness-review", isLiveEdit: false, changes: [], missing: r.blocking, standard: r.standard, reviewNotes: "Checked the Gion tea house against its own site on Dec 9." };
  },
  get "/api/admin/ready-made/harness-edit/review"() {
    const standard = evaluateBuildStandard({ listing: LIVE_EDIT_LISTING as any, stops: STANDARD_STOPS.filter((s) => s.dayNumber === 1) as any, legs: [], comparablePerDayCents: [] });
    return { id: "harness-edit", isLiveEdit: true, changes: LIVE_EDIT_LISTING.liveEdit.changes, missing: [], standard, reviewNotes: "" };
  },
  "/api/expert/ready-made/harness-live-edit/earnings-preview": { available: false, reason: "fixture" },
  get "/api/expert/ready-made/harness-live-edit/readiness"() {
    const standard = evaluateBuildStandard({ listing: LIVE_EDIT_LISTING as any, stops: STANDARD_STOPS.filter((s) => s.dayNumber === 1) as any, legs: [], comparablePerDayCents: [] });
    return { blocking: [], advisory: [], standard };
  },
  get "/api/expert/ready-made/harness-standard/buyer-preview"() {
    return { listing: { ...BOUGHT_READY_MADE, petsWelcome: true }, days: [{ dayNum: 1, activities: BOUGHT_STOPS }] };
  },
  // The leg drawer's own review read (the drawer fetches nothing else).
  "/api/trips/harness-trip/transport-legs/review": {
    legs: [
      {
        id: "leg-1",
        dayNumber: 1,
        fromActivityId: "leg-stop-1",
        toActivityId: "leg-stop-2",
        from: { lat: 34.9671, lng: 135.7727 },
        to: { lat: 34.9949, lng: 135.785 },
        picked: false,
      },
    ],
    firstUnpickedIndex: 0,
  },
  "/api/auth/user": { id: "u-capture", email: "capture@traveloure.test", role: "traveler" },
  "/api/trips": [],
  // The live ready-made page's listing, in the server's own shape (GET /api/ready-made/:id).
  "/api/ready-made/rm-live": {
    preview: false,
    listing: {
      id: "rm-live",
      title: "Three days in Kyoto: temples and tea",
      planType: "cultural",
      planTypeCustom: null,
      market: "Kyoto",
      durationDays: 3,
      bestSeason: null,
      pricingMode: "fixed",
      priceCents: 90000,
      heroImageUrl: "/dev/capture/clay.svg",
      heroImageMeta: null,
      heroImageCredit: { author: "Traveloure test fixture", authorUrl: null, licence: "not a licensed photo", licenceUrl: null, source: null, sourceUrl: null },
      transport: { state: "included", pickupType: null, note: null, pickupPlace: null },
      goodToKnow: ["Best from April to November.", "Day 3 includes a hill walk of about an hour."],
      dayOutline: [{ dayNumber: 1, title: "Sannenzaka and Ninenzaka & more" }],
      badge: null,
      insideCounts: { days: 3, items: 11, byKind: { bookable_separately: 4, recommended: 7 } },
      authorName: "Aiko",
      authorHandle: null,
      section: "trips_by_locals",
    },
  },
  "/api/saved-items": [],
  // The public top bar the ready-made page sits under reads these two.
  "/api/notifications": [],
  "/api/notifications/unread-count": { count: 0 },
  "/api/expert-availability": { available: true },
  "/api/experts": [],
  // No place has photos unless an entry below names ITS OWN key: a gem is never handed another place's rows.
  "/api/place-photos": { photos: [] },
  // The Kibune Shrine gem's own approved rows (place_photos, source "ours"), credited as test fixtures.
  "/api/place-photos/place-five": {
    photos: [
      { url: "/images/landing/hero-kyoto-temple.jpg", display: "Photo: Traveloure test fixture, not a licensed photo", author: "Traveloure test fixture", licence: "Test fixture", source: "Traveloure test fixture" },
      { url: "/images/landing/hero-fushimi-inari.jpg", display: "Photo: Traveloure test fixture, not a licensed photo", author: "Traveloure test fixture", licence: "Test fixture", source: "Traveloure test fixture" },
      { url: "/images/landing/hero-bogota.jpg", display: "Photo: Traveloure test fixture, not a licensed photo", author: "Traveloure test fixture", licence: "Test fixture", source: "Traveloure test fixture" },
      { url: "/images/landing/hero-generic-expert.jpg", display: "Photo: Traveloure test fixture, not a licensed photo", author: "Traveloure test fixture", licence: "Test fixture", source: "Traveloure test fixture" },
    ],
  },
  "/api/place-photos/place-kibune": {
    photos: [
      {
        url: "/images/landing/hero-kyoto-temple.jpg",
        author: "Traveloure test fixture",
        licence: "Test fixture, not a licensed photo",
        source: "Traveloure test fixture",
        display: "Photo: Traveloure test fixture, not a licensed photo",
        sourceUrl: null,
        licenceUrl: null,

      },
      {
        url: "/images/landing/hero-fushimi-inari.jpg",
        author: "Traveloure test fixture",
        licence: "Test fixture, not a licensed photo",
        source: "Traveloure test fixture",
        display: "Photo: Traveloure test fixture, not a licensed photo",
        sourceUrl: null,
        licenceUrl: null,

      },
    ],
  },
  "/api/expert-requests": { ok: true },
  // Local events posted by local experts (board-expert-local-events): fixtures only.
  "/api/expert/local-events/cities": { cities: [{ name: "Kyoto", currency: "JPY", timeZone: "Asia/Tokyo" }], weeklyCap: 10, sentThisWeek: 2 },
  "/api/city-neighborhoods": { data: [{ id: "nb-gion", name: "Gion" }, { id: "nb-arashiyama", name: "Arashiyama" }, { id: "nb-okazaki", name: "Okazaki" }] },
  "/api/expert/local-events": {
    events: [
      { ...MY_EVENT_BASE, id: "ev-review", title: "Gion lantern night market", displayStatus: "in_review", status: "in_review", submittedAt: "2026-12-11T02:00:00.000Z", priceKind: "free", priceLine: "Free" },
      { ...MY_EVENT_BASE, id: "ev-live", title: "Arashiyama bamboo light-up", venue: "Arashiyama bamboo grove", displayStatus: "live", status: "live", startTimeKnown: false, startsAt: "2026-12-11T15:00:00.000Z", endsAt: "2026-12-21T14:59:00.000Z", reviewedAt: "2026-12-09T03:00:00.000Z" },
      { ...MY_EVENT_BASE, id: "ev-live-edit", title: "Kyoto jazz festival", venue: "ROHM Theatre Kyoto", displayStatus: "live", status: "live", editReviewStatus: "pending", editWaiting: true, startsAt: "2026-12-19T10:00:00.000Z", endsAt: null, reviewedAt: "2026-12-08T03:00:00.000Z", priceKind: "paid", priceCents: 450000, priceCurrency: "JPY", priceLine: "From JPY 4,500" },
      { ...MY_EVENT_BASE, id: "ev-back", title: "Nishiki market winter tasting", venue: "Nishiki Market", displayStatus: "sent_back", status: "sent_back", teamMessage: "The link is a ticket reseller. Please send the organizer's own page, or tell us how you know about it." },
      { ...MY_EVENT_BASE, id: "ev-ended", title: "Toji temple flea market", venue: "Toji", displayStatus: "ended", status: "live", canEdit: false, canWithdraw: false, startsAt: "2026-11-21T00:00:00.000Z", endsAt: "2026-11-21T07:00:00.000Z" },
    ],
  },
  "/api/admin/local-events/queue": { events: [{ id: "harness-event-new" }, { id: "harness-event-edit" }] },
  "/api/admin/local-events/harness-event-new": {
    submission: { ...REVIEW_EVENT_BASE, id: "harness-event-new", status: "in_review", reviewNotes: "Called the shrine office, confirmed dates." },
    authorName: "Aiko Tanaka", awaitsReview: true, isLiveEdit: false, changed: [], timeZone: "Asia/Tokyo",
    checks: [
      { key: "date", state: "met", message: "Date. Starts in the future and ends after it starts." },
      { key: "place", state: "met", message: "Place. The pin is on the map and inside Kyoto." },
      { key: "cover", state: "check", message: "Cover. A credit is missing, so the event goes live without its photo." },
      { key: "link", state: "met", message: "Link. Not a partner or ticket reseller site." },
      { key: "duplicate", state: "check", message: "Possible duplicate: Gion night market, Dec 19, 2026, 80 m away." },
    ],
  },
  "/api/admin/local-events/harness-event-edit": {
    submission: { ...REVIEW_EVENT_BASE, id: "harness-event-edit", title: "Kyoto jazz festival", venue: "ROHM Theatre Kyoto", venueAddress: "13 Okazaki Saishojicho, Sakyo Ward", status: "live", editReviewStatus: "pending", startsAt: "2026-12-19T10:00:00.000Z", endsAt: null, priceKind: "paid", priceCents: 450000, priceCurrency: "JPY", verifyKind: "link", verifyUrl: "https://tickets.example/kyoto-jazz", verifyNote: null, reviewNotes: "" },
    authorName: "Kenji Mori", awaitsReview: true, isLiveEdit: true, changed: ["startsAt", "priceCents", "officialUrl"], timeZone: "Asia/Tokyo",
    checks: [
      { key: "date", state: "met", message: "Date. Starts in the future and ends after it starts." },
      { key: "place", state: "met", message: "Place. The pin is on the map and inside Kyoto." },
      { key: "cover", state: "met", message: "Cover. No photo was added." },
      { key: "link", state: "missing", message: "Link. This is a partner or ticket reseller site." },
      { key: "duplicate", state: "met", message: "Duplicate. No similar event that day." },
    ],
  },
};

function installFixtureFetch() {
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const path = url.replace(/^https?:\/\/[^/]+/i, "").split("?")[0];
    if (path.startsWith("/api/")) {
      // The live ready-made page's two fixture states: a signed-out visitor, and an id the server does not know.
      const params = new URLSearchParams(window.location.search);
      if (path === "/api/auth/user" && params.get("auth") === "out") return new Response("{}", { status: 401, headers: { "content-type": "application/json" } });
      if (path === "/api/ready-made/missing") return new Response(JSON.stringify({ message: "Trip not found" }), { status: 404, headers: { "content-type": "application/json" } });
      const body = API[path] ?? {};
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    return real(input, init);
  };
}

// ─── The gallery ────────────────────────────────────────────────────────────────────────────────────

const VIEWS = ["digest-settings-card", "digest-feed-prompt", "digest-unsubscribe", "venue-whats-on-page", "venue-whats-on-empty", "venue-entry-points", "expert-event-form", "expert-event-list", "admin-event-verify", "expert-event-feed-details", "event", "gem", "service", "supply", "activity", "recommendation", "ready-made", "expert", "five", "bought-plan", "ready-made-live", "leg-drawer", "listing-panel", "stop-form", "readiness-quality", "preview-as-buyer", "admin-approval-review", "live-edit-pending-banner", "recheck-warning-banner", "paused-listing-view"] as const;
type ViewName = (typeof VIEWS)[number];

function viewFromQuery(): ViewName {
  const requested = new URLSearchParams(window.location.search).get("view");
  return (VIEWS as readonly string[]).includes(requested ?? "") ? (requested as ViewName) : "event";
}

const BOUGHT_READY_MADE: BoughtReadyMade = {
  id: "rm-three-days",
  title: "Three days in Kyoto: temples and tea",
  builtBy: "Aiko",
  heroImageUrl: "/dev/capture/clay.svg",
  heroImageCredit: { author: "Traveloure test fixture", authorUrl: null, licence: "not a licensed photo", licenceUrl: null, source: null, sourceUrl: null },
  transport: { state: "included", pickupType: null, note: null, pickupPlace: null },
  goodToKnow: ["Best from April to November.", "Day 3 includes a hill walk of about an hour."],
};

const BOUGHT_STOPS = [
  {
    id: "stop-1",
    name: "Sannenzaka and Ninenzaka",
    type: "activity",
    status: "planned",
    time: "09:00",
    endTime: "10:30",
    location: "Higashiyama",
    cost: 0,
    comments: 0,
    expertNote: "Go before the shops open; the lanes are empty until about ten.",
    description: "Two stone-paved lanes that climb toward Kiyomizu-dera, lined with wooden townhouses.",
    stopLengthMinutes: 90,
    pickupPoint: "Hotel lobby, 08:40",
    dropOffPoint: "Kiyomizu-michi bus stop",
  },
  {
    id: "stop-2",
    name: "Kodai-ji at dusk",
    type: "activity",
    status: "planned",
    time: "16:30",
    endTime: "17:30",
    location: "Higashiyama",
    cost: 0,
    comments: 0,
    expertNote: "",
    description: "A Zen temple with a bamboo grove and a garden lit after dark in season.",
    stopLengthMinutes: 60,
  },
];

// A stop fact the ready-made's expert confirmed, as it reads once copied into the buyer's plan.
const BOUGHT_STOP_FACTS = [
  {
    id: "copy-1",
    factType: "tip",
    need: "poi.practical",
    value: { text: "The lanes are stepped. Leave rolling bags at the hotel.", copiedFromFactId: "fact-1" },
    origin: "expert_nugget",
    sourceUrl: null,
    provenance: "A local expert",
    checkedAt: "2026-11-20T03:00:00.000Z",
    verifiedAt: "2026-11-20T03:00:00.000Z",
    stale: false,
    publishable: true,
  },
];

// The expert's day list fixture: two days with stops, a meal on your own, and an empty last day.
const STOP_FORM_TRIP = "harness-build";
const STOP_FORM_ITEMS = [
  { id: "sf-1", title: "Fushimi Inari Shrine", itemType: "activity", status: "planned", dayNumber: 1, startTime: "09:00", durationMinutes: 90, endTime: "10:30", locationName: "Fushimi Inari Taisha, Kyoto", latitude: "34.9671", longitude: "135.7727", description: "Walk the lower gates before the crowds, then take the quiet left fork to the bamboo grove.", pickupPoint: "Kyoto Station, Karasuma central gate", dropOffPoint: null },
  { id: "sf-2", title: "Lunch on your own", itemType: "meal_on_own", status: "planned", dayNumber: 1, startTime: "12:00", durationMinutes: 60, endTime: "13:00", locationName: null, latitude: null, longitude: null },
  { id: "sf-3", title: "Tofuku-ji Temple", itemType: "activity", status: "planned", dayNumber: 1, startTime: "13:30", durationMinutes: 60, endTime: "14:30", locationName: "Tofuku-ji, Kyoto", latitude: "34.9763", longitude: "135.7738" },
  { id: "sf-4", title: "Kinkaku-ji", itemType: "activity", status: "planned", dayNumber: 2, startTime: "10:00", durationMinutes: 90, endTime: "11:30", locationName: "Kinkaku-ji, Kyoto", latitude: "35.0394", longitude: "135.7292" },
];
const STOP_FORM_PLAN_DAYS = [1, 2].map((dayNum) => ({
  dayNum,
  date: "",
  label: "",
  transports: [],
  activities: STOP_FORM_ITEMS.filter((i) => i.dayNumber === dayNum).map((i) => ({
    id: i.id, name: i.title, type: i.itemType, status: "planned", time: i.startTime, endTime: i.endTime, location: i.locationName ?? "", cost: 0, comments: 0,
    ...(i.latitude ? { lat: Number(i.latitude), lng: Number(i.longitude) } : {}),
    ...(i.itemType === "meal_on_own" ? { type: "dining", mealOnYourOwn: true } : {}),
  })),
}));

// The expert's listing panel fixture: a draft with transport answered and three tips, and no cover yet.
const LISTING_PANEL_FIXTURE = {
  id: "harness-listing",
  title: "Three days in Kyoto: temples and tea",
  market: "Kyoto",
  durationDays: 2,
  planType: "city_itinerary",
  planTypeCustom: null,
  bestSeason: "Autumn",
  pricingMode: "fixed",
  priceCents: 4900,
  heroImageUrl: null,
  heroImageMeta: null,
  status: "draft",
  rejectionReason: null,
  transportState: "included",
  transportPickupType: "hotel",
  transportPickupPlace: "Hotel lobby",
  transportNote: "The driver waits from 08:40.",
  goodToKnow: ["Best from April to November.", "Day 2 includes a hill walk of about an hour.", "Most temples take cash only."],
};

// The build standard on fixtures: the REAL evaluator over a small build, so the capture draws what the rule returns.
const STANDARD_LISTING = { ...LISTING_PANEL_FIXTURE, id: "harness-standard", durationDays: 3, heroImageUrl: null, transportState: null, goodToKnow: ["Most temples take cash only.", "Day 2 includes a hill walk."], petsWelcome: true };
const STANDARD_STOPS = [
  { id: "q1", title: "Fushimi Inari Shrine", dayNumber: 1, itemType: "activity", latitude: "34.9671", longitude: "135.7727", startTime: "09:00", endTime: "10:30", durationMinutes: 90, description: "Walk the lower gates before the crowds." },
  { id: "q2", title: "Tofuku-ji Temple", dayNumber: 1, itemType: "activity", latitude: "34.9763", longitude: "135.7738", startTime: "11:15", endTime: "12:15", durationMinutes: 60, description: "The maple valley from the Tsutenkyo bridge." },
  { id: "q3", title: "Lunch on your own", dayNumber: 1, itemType: "meal_on_own", startTime: "12:30", endTime: "13:30", durationMinutes: 60 },
  { id: "q4", title: "Tea house in Gion", dayNumber: 1, itemType: "activity", latitude: "35.0037", longitude: "135.7751", startTime: "14:00", endTime: "15:00", durationMinutes: 60, description: "A seated tea service in a wooden townhouse." },
  { id: "q5", title: "Hotel in Gion", dayNumber: 1, itemType: "hotel", latitude: "35.0040", longitude: "135.7760", description: "Check in from 15:00." },
  ...["08:30", "09:45", "11:00", "13:15", "14:30", "15:45"].map((t, i) => ({
    id: `q2-${i}`, title: i === 0 ? "Kinkaku-ji" : `Temple walk ${i}`, dayNumber: 2, itemType: i === 3 ? "dining" : "activity", latitude: "35.0394", longitude: "135.7292",
    startTime: t, durationMinutes: 45, description: i === 0 ? "" : "A short visit.",
  })),
  { id: "q9", title: "Katsura Villa", dayNumber: 3, itemType: "activity", latitude: "34.9839", longitude: "135.7096", durationMinutes: 60, description: "A guided walk through the garden." },
  { id: "q10", title: "Arashiyama bamboo grove", dayNumber: 3, itemType: "activity", latitude: "35.0170", longitude: "135.6713", startTime: "10:00", endTime: "13:40", durationMinutes: 220, description: "The grove and the river path." },
];
// A live listing with an edit waiting for review: what the author's read returns (the draft, plus `liveEdit`).
const LIVE_EDIT_LISTING = {
  ...LISTING_PANEL_FIXTURE, id: "harness-live-edit", status: "approved", durationDays: 1, bestSeason: "Autumn", petsWelcome: false,
  heroImageUrl: "/dev/capture/clay.svg", heroImageAuthor: "Traveloure test fixture", heroImageLicence: "not a licensed photo", heroImageSource: "Traveloure",
  liveEdit: { state: "pending", changes: ["Transport between stops", "Good to know", "Pets", "Stops and legs"], message: null },
};
const RECHECK_FAILURES = [
  { requirement: "after_closing", message: "Tea house in Gion starts at 14:00, after it closes on every day.", action: "Open the stop", itemId: "q4", dayNumber: 1 },
  { requirement: "after_closing", message: "Tofuku-ji Temple starts at 11:15, after it closes on every day.", action: "Open the stop", itemId: "q2", dayNumber: 1 },
];
const WARNED_LISTING = {
  ...LIVE_EDIT_LISTING, id: "harness-warned", liveEdit: { state: "none", changes: [], message: null },
  recheck: { state: "warned", warnedAt: "2026-12-04T09:00:00Z", deadline: "2026-12-18T09:00:00Z", pausedAt: null, pausedReason: null, editWaiting: false },
};
const PAUSED_LISTING = {
  ...LIVE_EDIT_LISTING, id: "harness-paused", liveEdit: { state: "none", changes: [], message: null },
  recheck: { state: "paused", warnedAt: "2026-11-20T09:00:00Z", deadline: "2026-12-04T09:00:00Z", pausedAt: "2026-12-04T09:00:00Z", pausedReason: "recheck_unfixed", editWaiting: false },
};
function liveReadinessFixture() {
  const standard = evaluateBuildStandard({ listing: LIVE_EDIT_LISTING as any, stops: STANDARD_STOPS.filter((s) => s.dayNumber === 1) as any, legs: [], comparablePerDayCents: [] });
  return { blocking: [], advisory: [], standard };
}
function standardReadinessFixture() {
  const standard = evaluateBuildStandard({
    listing: STANDARD_LISTING as any,
    stops: STANDARD_STOPS as any,
    legs: [],
    hoursByStop: new Map([["q4", ["Monday: 10:00 AM – 5:00 PM", "Tuesday: 10:00 AM – 5:00 PM", "Wednesday: 10:00 AM – 1:00 PM", "Thursday: 10:00 AM – 5:00 PM", "Friday: 10:00 AM – 5:00 PM", "Saturday: 10:00 AM – 5:00 PM", "Sunday: 10:00 AM – 1:00 PM"]]]),
    timedEntryStopIds: new Set(["q9"]),
    comparablePerDayCents: [500, 600, 700, 800, 650],
    minimumScore: 70,
  });
  const strip = (l: any) => { const { action: _a, field: _f, ...rest } = l; return rest; };
  const shortfall = scoreShortfallLine(standard);
  return { blocking: [...standard.blocks.map(strip), ...(shortfall ? [shortfall] : [])], advisory: standard.warnings.map(strip), standard };
}

// The expert's leg drawer, fixtures only: one leg between two located stops.
const LEG_DRAWER_TRIP = "harness-trip";
const LEG_DRAWER_DAYS = [
  {
    dayNum: 1,
    activities: [
      { id: "leg-stop-1", name: "Fushimi Inari Taisha", type: "activity", status: "planned", time: "09:00", location: "Fushimi", cost: 0, comments: 0, lat: 34.9671, lng: 135.7727 },
      { id: "leg-stop-2", name: "Kiyomizu-dera", type: "activity", status: "planned", time: "11:30", location: "Higashiyama", cost: 0, comments: 0, lat: 34.9949, lng: 135.785 },
    ],
  },
];
const LEG_DRAWER_LEGS = [
  {
    id: "leg-1",
    dayNumber: 1,
    fromActivityId: "leg-stop-1",
    toActivityId: "leg-stop-2",
    fromName: "Fushimi Inari Taisha",
    toName: "Kiyomizu-dera",
    recommendedMode: "transit",
    userSelectedMode: null,
    candidateModes: ["transit", "walking", "taxi"],
    estimatedDurationMinutes: 24,
    distanceDisplay: "4.1 km",
    proposalStatus: "proposed",
    source: "osrm",
  },
];

function Gallery() {
  const view = viewFromQuery();
  const noop = () => {};
  switch (view) {
    case "expert-event-form": {
      // The form: a filled event with the pin placed, or (?state=issues) an empty one after a send was tried.
      const withIssues = new URLSearchParams(window.location.search).get("state") === "issues";
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="expert-event-form-harness">
          <div className="mx-auto w-full max-w-[860px]">
            <LocalEventForm
              cities={[{ name: "Kyoto", currency: "JPY", timeZone: "Asia/Tokyo" }]}
              sentThisWeek={2}
              now={new Date("2026-12-11T03:00:00.000Z")}
              tiles={false}
              showIssues={withIssues}
              initial={withIssues ? { price: "paid", imagePath: "https://example.org/lanterns.jpg", imageAuthor: "Aiko Tanaka" } : {
                title: "Gion lantern night market", neighbourhoodId: "nb-gion", venue: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa, Higashiyama Ward",
                pin: { lat: 35.0037, lng: 135.7785 }, startsOn: "2026-12-19", startTime: "18:00", endsOn: "2026-12-19", endTime: "22:00", price: "paid", priceAmount: "1500",
                description: "Paper lanterns, street food and craft stalls along the shrine approach.",
                imagePath: "https://upload.wikimedia.org/wikipedia/commons/a/a1/Lanterns.jpg", imageAuthor: "Aiko Tanaka", imageLicense: "CC BY-SA 4.0", imageSource: "Wikimedia Commons",
                verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/lantern-market",
              }}
              onDone={noop}
              onCancel={noop}
            />
          </div>
        </div>
      );
    }
    case "digest-settings-card": {
      // Weekend digest (#7): the settings card off, on with its saved line, and without a verified address.
      const cities = [{ marketKey: "kyoto", cityName: "Kyoto" }, { marketKey: "porto", cityName: "Porto" }, { marketKey: "edinburgh", cityName: "Edinburgh" }];
      const base: WeekendDigestState = { enabled: false, marketKey: null, cityName: null, emailVerified: true, sentTo: "l***@example.com", nextSendDate: null, cities };
      const cards: { id: string; state: WeekendDigestState; savedDate: string | null }[] = [
        { id: "off", state: base, savedDate: null },
        { id: "on", state: { ...base, enabled: true, marketKey: "kyoto", cityName: "Kyoto", nextSendDate: "2026-12-17" }, savedDate: "Thu, Dec 17" },
        { id: "unverified", state: { ...base, emailVerified: false }, savedDate: null },
      ];
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="digest-settings-harness">
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
            {cards.map((card) => (
              <div key={card.id} data-testid={`digest-card-${card.id}`}>
                <WeekendDigestCardView state={card.state} city={card.state.marketKey ?? "kyoto"} saving={false} savedDate={card.savedDate} error={null} onToggle={noop} onCity={noop} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "digest-feed-prompt": {
      // The prompt as it sits above the city feed's venues row, asking and after a yes.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="digest-prompt-harness">
          <div className="mx-auto w-full max-w-[1000px]">
            <WeekendDigestPromptView cityName="Kyoto" phase="ask" error={null} onYes={noop} onNo={noop} />
            <WeekendDigestPromptView cityName="Kyoto" phase="done" error={null} onYes={noop} onNo={noop} />
            <VenuesRow
              venues={[
                { name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine", neighbourhood: "Gion", upcomingCount: 3 },
                { name: "Minamiza Theatre", cityKey: "kyoto", slug: "minamiza-theatre", path: "/venues/kyoto/minamiza-theatre", neighbourhood: "Gion", upcomingCount: 2 },
              ]}
            />
          </div>
        </div>
      );
    }
    case "digest-unsubscribe": {
      // The signed-out unsubscribe page in its four states.
      const states: DigestUnsubscribeState[] = [
        { kind: "confirm", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com", posting: false },
        { kind: "done", cityName: "Kyoto", marketKey: "kyoto" },
        { kind: "already", cityName: "Kyoto", marketKey: "kyoto" },
        { kind: "invalid" },
      ];
      return (
        <div className="min-h-screen bg-[var(--earn-ground)]" data-testid="digest-unsubscribe-harness">
          <div className="mx-auto grid w-full max-w-[1000px] md:grid-cols-2">
            {states.map((s) => <WeekendDigestUnsubscribeView key={s.kind} state={s} onStop={noop} onRetry={noop} />)}
          </div>
        </div>
      );
    }
    case "venue-whats-on-page":
    case "venue-whats-on-empty": {
      const page = view === "venue-whats-on-page" ? VENUE_PAGE : VENUE_EMPTY;
      return (
        <div className="min-h-screen bg-[var(--earn-ground)]" data-testid="venue-page-harness">
          <VenuePageBody
            page={page}
            tiles={false}
            onDetails={noop}
            renderAdd={() => <span className={VENUE_BTN} style={{ borderColor: "var(--earn-navy)", color: "var(--earn-navy)" }}>{ADD_COPY.addToPlan}</span>}
            renderSave={() => <span className={VENUE_BTN} style={{ borderColor: "#D9D5CB", color: "#40505F" }}>Save</span>}
            renderShare={() => <span className={VENUE_BTN} style={{ borderColor: "#D9D5CB", color: "#40505F" }}>Share</span>}
          />
        </div>
      );
    }
    case "venue-entry-points": {
      // The three ways in: the feed tile's venue name, the Details venue row, and the city page's row. The second
      // tile and row have no venue page and stay plain.
      const venuePage = { name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine" };
      const tiles = [{ ...SHARED_FEED_EVENTS[0], venuePage, sharedBy: null }, { ...SHARED_FEED_EVENTS[2], sharedBy: null }];
      const rowsOf = (path: string | null, venue: string) =>
        eventDetailsContent({ venue, address: "625 Gionmachi Kitagawa", area: "Gion", venuePagePath: path }).sections.find((s) => s.testId === "section-location")?.rows ?? [];
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="venue-entry-harness">
          <div className="mx-auto grid w-full max-w-[1000px] gap-4 md:grid-cols-2">
            {tiles.map((data: any) => {
              const front = bentoFront({ kind: "event", id: data.id, data } as any, { shownPhotoUrl: data.imageUrl, city: "Kyoto", timeZone: "Asia/Tokyo" });
              return (
                <div key={data.id} className="min-w-0">
                  <BentoTile view={{ kind: "event", title: data.title, imageUrl: data.imageUrl, chip: front.badge, price: front.price, hook: front.hook, meta: <BentoMeta parts={front.meta} /> }} onOpen={noop} />
                </div>
              );
            })}
            {[rowsOf(venuePage.path, "Yasaka Shrine"), rowsOf(null, "ROHM Theatre Kyoto")].map((rows, i) => (
              <div key={i} className="min-w-0 rounded-[14px] border bg-white p-4" style={{ borderColor: "#E7E4DD" }} data-testid={`venue-entry-details-${i}`}>
                <div className="flex flex-col gap-1.5">{rows.map((row) => <DetailsRowLine key={row.label} row={row} />)}</div>
              </div>
            ))}
          </div>
          <div className="mx-auto mt-5 w-full max-w-[1000px]">
            <VenuesRow
              venues={[
                { name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine", neighbourhood: "Gion", upcomingCount: 3 },
                { name: "Minamiza Theatre", cityKey: "kyoto", slug: "minamiza-theatre", path: "/venues/kyoto/minamiza-theatre", neighbourhood: "Gion", upcomingCount: 2 },
                { name: "Kenninji", cityKey: "kyoto", slug: "kenninji", path: "/venues/kyoto/kenninji", neighbourhood: "Gion", upcomingCount: 1 },
              ]}
            />
          </div>
        </div>
      );
    }
    case "expert-event-list":
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="expert-event-list-harness">
          <div className="mx-auto w-full max-w-[860px]"><LocalEventsBoard tiles={false} /></div>
        </div>
      );
    case "admin-event-verify":
      return (
        <div className="min-h-screen bg-white p-4" data-testid="admin-event-verify-harness">
          <div className="mx-auto w-full max-w-[820px]"><LocalEventQueue /></div>
        </div>
      );
    case "expert-event-feed-details": {
      // The feed tiles for three shared events, and (?open=1) the Details view of the first.
      const open = new URLSearchParams(window.location.search).get("open") === "1";
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="expert-event-feed-harness">
          <div className="mx-auto grid w-full max-w-[1000px] gap-4 md:grid-cols-3">
            {SHARED_FEED_EVENTS.map((data) => {
              const item = { kind: "event", id: data.id, data } as any;
              const front = bentoFront(item, { shownPhotoUrl: data.imageUrl, city: "Kyoto", timeZone: "Asia/Tokyo" });
              return (
                <div key={data.id} className="min-w-0">
                  <BentoTile
                    view={{
                      kind: "event", title: data.title, imageUrl: data.imageUrl, chip: front.badge, price: front.price, hook: front.hook,
                      meta: (
                        <>
                          <BentoMeta parts={front.meta} />
                          {front.sharedBy ? <BentoMeta parts={[front.sharedBy]} testId="bento-shared-by" /> : null}
                        </>
                      ),
                    }}
                    onOpen={noop}
                  />
                </div>
              );
            })}
          </div>
          {open ? <EventDetails event={{ ...SHARED_FEED_EVENTS[0], venue: SHARED_FEED_EVENTS[0].venueName, neighbourhood: "Gion", blurb: SHARED_FEED_EVENTS[0].description, imagePath: null } as any} onClose={noop} /> : null}
        </div>
      );
    }
    case "event":
      return <EventDetails event={EVENT as any} onClose={noop} />;
    case "activity":
      return <SupplyDetails supply={ACTIVITY} city="Kyoto" isHotel={false} onClose={noop} onAdd={noop} />;
    case "gem":
      return (
        <GemDetails
          gem={GEM}
          city="Kyoto"
          area="Kurama and Kibune"
          curatorName="Mika"
          facts={gemDetailsFacts(GEM)}
          onClose={noop}
          onAdd={noop}
        />
      );
    case "ready-made-live": {
      // The REAL /ready-made/:id page (its own layout, card, notes and buy flow) on a fixture listing. ?id=missing is
      // the not-found state; ?auth=out is a signed-out visitor.
      const liveId = new URLSearchParams(window.location.search).get("id") === "missing" ? "missing" : "rm-live";
      return (
        <Router hook={memoryLocation({ path: `/ready-made/${liveId}` }).hook}>
          {/* The route in App.tsx wraps the page in the shared public layout; the app mounts the toaster once. */}
          <Route path="/ready-made/:id">
            <Layout>
              <ReadyMadeDetailPage />
            </Layout>
          </Route>
          <Toaster />
        </Router>
      );
    }
    case "bought-plan": {
      // A plan bought as a ready-made, fixtures only: the plan-level card, one day of the board's own rows, and
      // (with ?sheet=1) one stop's item sheet with its stored description, length and pickup points.
      const sheet = new URLSearchParams(window.location.search).get("sheet") === "1";
      return (
        <div className="min-h-screen bg-[var(--earn-ground)]">
          <div className="mx-auto w-full max-w-[792px] space-y-4 p-4 sm:p-6" data-testid="bought-plan-harness">
            <ReadyMadePlanCardView listing={BOUGHT_READY_MADE} />
            <DayBlock dayKey="day-1" heading="Day 1" stats="2 stops" defaultOpen>
              {BOUGHT_STOPS.map((stop) => (
                <ItemRow key={stop.id} item={stop as any} mode="read" role="traveler" />
              ))}
            </DayBlock>
            <ItemSheet
              open={sheet}
              onOpenChange={noop}
              item={{ id: BOUGHT_STOPS[0].id, name: BOUGHT_STOPS[0].name, time: BOUGHT_STOPS[0].time, location: BOUGHT_STOPS[0].location }}
              stopDetails={stopDetailRows(BOUGHT_STOPS[0])}
              facts={BOUGHT_STOP_FACTS as any}
              timeZone="Asia/Tokyo"
              expertNote={{ note: BOUGHT_STOPS[0].expertNote, author: "Aiko" }}
            />
          </div>
        </div>
      );
    }
    case "stop-form":
      // The expert's day list with the one stop form and the day controls, fixtures only. No map section is mounted.
      return (
        <div className="console-scope min-h-screen bg-[var(--earn-ground)] p-4" data-testid="stop-form-harness">
          <div className="mx-auto w-full max-w-[860px]">
            <WorkstationCanvas
              tripId={STOP_FORM_TRIP}
              destination="Kyoto"
              items={STOP_FORM_ITEMS as any}
              maxDay={3}
              dayCount={3}
              focusDay={1}
              onFocusDay={noop}
              workspaceMode="authoring"
              canEdit
              section="days"
              onDayMoved={noop}
              onOpenBookingBrief={noop}
              focusItemId={null}
              onFocusHandled={noop}
              suggestOrderForDay={null}
              onSuggestHandled={noop}
            />
          </div>
        </div>
      );
    case "listing-panel":
      // The expert's listing panel, fixtures only, at the width of the workspace's right rail.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="listing-panel-harness">
          <div className="mx-auto flex w-full max-w-[380px] flex-col rounded-xl border bg-white">
            <ReadyMadeListingPanel listing={LISTING_PANEL_FIXTURE as any} tripId="harness-build" days={[{ dayNumber: 1, items: [{ id: "a" }] }, { dayNumber: 2, items: [{ id: "b" }] }]} />
          </div>
        </div>
      );
    case "readiness-quality":
      // The listing panel with the build standard: quality score, the 13 items and the publish check, fixtures only.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="readiness-quality-harness">
          <div className="mx-auto flex w-full max-w-[420px] flex-col rounded-xl border bg-white">
            <ReadyMadeListingPanel listing={STANDARD_LISTING as any} tripId="harness-build" days={[{ dayNumber: 1, items: [{ id: "q1" }] }, { dayNumber: 2, items: [{ id: "q2-0" }] }, { dayNumber: 3, items: [{ id: "q9" }] }]} />
          </div>
        </div>
      );
    case "admin-approval-review":
      // The admin review: the minimum score setting, a first submission that is not ready, and an edit to a live listing.
      return (
        <div className="min-h-screen bg-white p-4" data-testid="admin-approval-review-harness">
          <div className="mx-auto w-full max-w-[720px] space-y-4">
            <ReadyMadeMinScoreSetting />
            <div className="rounded-xl border p-4"><ReadyMadeReviewPanel id="harness-review" onDone={noop} /></div>
            <div className="rounded-xl border p-4"><ReadyMadeReviewPanel id="harness-edit" onDone={noop} /></div>
          </div>
        </div>
      );
    case "recheck-warning-banner":
      // A live listing the monthly check warned: still on sale, with what failed and the date to fix it by.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="recheck-warning-harness">
          <div className="mx-auto flex w-full max-w-[420px] flex-col rounded-xl border bg-white">
            <ReadyMadeListingPanel listing={WARNED_LISTING as any} tripId="harness-build" days={[{ dayNumber: 1, items: [{ id: "q1" }] }]} />
          </div>
        </div>
      );
    case "paused-listing-view":
      // Paused: the author's panel, and what the store page shows a buyer for a listing that is not on sale.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="paused-listing-harness">
          <div className="mx-auto grid w-full max-w-[1100px] gap-4 md:grid-cols-[420px_1fr]">
            <div className="flex w-full flex-col rounded-xl border bg-white">
              <ReadyMadeListingPanel listing={PAUSED_LISTING as any} tripId="harness-build" days={[{ dayNumber: 1, items: [{ id: "q1" }] }]} />
            </div>
            <div className="self-start rounded-xl border bg-white" data-testid="paused-store-view">
              <ReadyMadeNotOnSale />
            </div>
          </div>
        </div>
      );
    case "live-edit-pending-banner":
      // The author's listing panel on a live listing with an edit in review.
      return (
        <div className="min-h-screen bg-[var(--earn-ground)] p-4" data-testid="live-edit-harness">
          <div className="mx-auto flex w-full max-w-[420px] flex-col rounded-xl border bg-white">
            <ReadyMadeListingPanel listing={LIVE_EDIT_LISTING as any} tripId="harness-build" days={[{ dayNumber: 1, items: [{ id: "q1" }] }]} />
          </div>
        </div>
      );
    case "preview-as-buyer":
      // Preview as buyer: the bought plan's own card and rows, read-only, fixtures only.
      return <ReadyMadeBuyerPreview listingId="harness-standard" onClose={noop} />;
    case "leg-drawer":
      return (
        <div className="min-h-screen bg-[var(--earn-ground)]" data-testid="leg-drawer-harness">
          <LegReviewDrawer
            open
            onOpenChange={noop}
            tripId={LEG_DRAWER_TRIP}
            days={LEG_DRAWER_DAYS as any}
            legs={LEG_DRAWER_LEGS as any}
            canEdit
            onLegPatch={async () => undefined}
            onShowStop={noop}
            onFinished={noop}
          />
        </div>
      );
    case "five":
      // The "+N" fixture: a provider gallery of five photos (cover + four), so "+2" rides the last slot.
      return (
        <ServiceDetails
          service={FIVE}
          city="Kyoto"
          extraFacts={serviceDetailsFacts(FIVE)}
          onClose={noop}
          onAdd={noop}
        />
      );
    case "service":
      return (
        <ServiceDetails
          service={SERVICE}
          city="Kyoto"
          extraFacts={serviceDetailsFacts(SERVICE)}
          onClose={noop}
          onAdd={noop}
        />
      );
    case "supply":
      return <SupplyDetails supply={SUPPLY} city="Kyoto" isHotel onClose={noop} onAdd={noop} />;
    case "recommendation":
      return <RecommendationDetails candidate={RECOMMENDATION} city="Kyoto" onClose={noop} onAdd={noop} />;
    case "ready-made":
      // A page, not a modal: the card sits on the warm page in the expert page's own frame, under the public top bar
      // (the harness has no signed-in console shell, so it draws the guest chrome).
      return (
        <Layout>
          <div className="min-h-screen bg-[var(--earn-ground)]">
            <div className="mx-auto w-full max-w-[792px] py-6 md:px-4 md:py-10">
              <ReadyMadeDetails listing={READY_MADE} city="Kyoto" onClose={noop} />
            </div>
          </div>
        </Layout>
      );
    case "expert":
      return <ExpertProfileDetails expert={EXPERT} />;
    default:
      return null;
  }
}

installFixtureFetch();

// Every read goes through the fixture fetch above. A default queryFn is what lets the fixtures ANSWER — without it
// `useExpertAvailability` never settles, and "Ask an expert" would be hidden for a city that has Aiko (fix 1).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      queryFn: async ({ queryKey }) => {
        const head = String(queryKey[0] ?? "");
        // A key with a parameter is fetched AS that parameter (`/api/place-photos/<key>`), so a stub answers one ITEM
        // only: a gem can never be handed another place's photos (owner ruling, Dec 10 2026). A key with no such entry
        // falls back to the head alone.
        const tail = queryKey.slice(1).filter((part) => part !== null && part !== undefined && part !== "").map(String);
        const joined = tail.length ? `${head}/${tail.join("/")}` : head;
        const url = API[joined] ? joined : head;
        const res = await fetch(url, { credentials: "include" });
        return res.json();
      },
    },
  },
});

// The event page the modal reads for its organizer (the same query key EventDetails uses), answered from the fixture.
queryClient.setQueryData(["event-details", "kyoto-chionin-bell"], {
  organizer: { host: "Chion-in", url: "https://chion-in.example/new-year" },
});
createRoot(document.getElementById("capture-root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Router>
        <GuestTripProvider>
          <SignInModalProvider>
            <ActiveConsoleProvider>
              <TooltipProvider>
                <TripQueueProvider>
                  <PlanningProvider>
                    <Gallery />
                  </PlanningProvider>
                </TripQueueProvider>
              </TooltipProvider>
            </ActiveConsoleProvider>
          </SignInModalProvider>
        </GuestTripProvider>
      </Router>
    </QueryClientProvider>
  </StrictMode>,
);