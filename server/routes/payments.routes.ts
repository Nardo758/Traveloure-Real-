import { verifyTripOwnership } from '../utils/trip-ownership';
import { getUserId } from "../utils/auth";
import { Router } from "express";
import { db } from "../db";
import { storage } from "../storage";
import { markItemPurchased } from "../services/item-routing.service";
// Ledger `2026-09-18-concierge-handoff` (Locked Decision 51's hand-off paragraph): checkout of a
// Booking Concierge line creates the plan's partner requests. Mirrors the D6 rails-fee pattern
// below — this promotion path AND its recovery twin (`checkout-claim.service.ts`
// `promotePaidCheckout`) both call the ONE implementation.
import { createHandoffRequestsForBooking } from "../services/concierge-handoff.service";
// Memberships increment 2 (ledger `2026-09-21-membership-checkout`): the ONE rail that starts a
// recurring-plan subscription. Grants nothing — the webhook records the membership.
import { startMembershipCheckout } from "../services/membership-checkout.service";
// Ruling 38 (checkout atomicity): the claim → authorize → promote spine + the TTL reclaim.
import {
  findPriorClaim,
  markStripeAttempt,
  stampAuthorization,
  assertServiceOwnerNotAway,
  ProviderAwayError,
  // V-26 (ledger `2026-09-15-v26-slot-units`): the `booking_details` key that records how many
  // units of EACH claimed slot this booking holds — read back by every release path.
  CLAIMED_SLOT_UNITS_KEY,
} from "../services/checkout-claim.service";
// L2-1: a suspended owner's listing is refused at the claim, with its own code and its own copy.
import { ACCOUNT_STANDING_COPY, ProviderSuspendedError } from "../services/account-standing";
// D6 rails attribution (docs/DECISIONS.md ruling 61): the chain from a shared link to the single
// fee resolver. §14/§18 — the ref SELECTS a band lane and can carry no rate, amount or identity;
// every rate still comes from `fee_bands` through `resolveProviderRate`, one call, inside the
// service below. A ref that fails server-side validation degrades to the incumbent full rate.
import {
  validateRailsRef,
  resolveRailsForItem,
  railsSnapshot,
  resolveTripPassFeeWaiver,
  logRailsRefusal,
  type RailsItemResolution,
} from "../services/rails-attribution.service";
// R148 (ledger `2026-09-27-trip-pass-waiver-per-line`): the ONE per-line Trip Pass coverage
// decision — the line's own plan, owner-verified; the checkout body `tripId` grants nothing.
import {
  resolveOwnedLineTripIds,
  resolveTripPassCoveredTripIds,
  tripPassCoversLine,
  lineFeeWaiverBasis,
} from "../services/trip-pass-line-coverage.service";
// 1C direct-lane repoint (docs/DECISIONS.md ruling 69 disposition 6): a DIRECT provider booking
// prices through the same D1 resolver the rails lane uses, so `fee_bands` is the single authority
// on every provider charge path — not just the attributed one (ruling 68 §5's owed item).
import {
  resolveDirectProviderRate,
  pickOwnerShareRate,
  directRateSnapshot,
  type DirectRateResolution,
} from "../services/direct-charge-rate.service";
// Ruling 2026-09-02-traveler-fee-applies-everywhere: the traveler service fee is now CHARGED on
// every marketplace booking, computed ONLY by this one band-driven resolver (rate + cap from
// `fee_bands`, no literals, §8/§14). Per-item (per-booking) with a per-booking $25 cap.
// `resolveTravelerServiceFeeSnapshot` is the ONE booking_details.travelerServiceFee shape (ledger
// `2026-09-19-quote-born-traveler-fee`, §18 rule 1) — the cart loop below and the quote-born arm
// (`quote-charge.service.ts`) both call it rather than each building the object by hand.
import {
  resolveTravelerServiceFee,
  resolveTravelerServiceFeeSnapshot,
  type TravelerServiceFeeSnapshot,
} from "../services/fee-resolution.service";
import {
  composeTravelerCharge,
  travelerChargeForRow,
  TRAVELER_CHARGE_SNAPSHOT_KEY,
} from "../services/traveler-charge";
// Lane 7 (docs/DECISIONS.md ruling 72): deposits / partial payments. Deposit amounts are derived
// server-side from the listing's OWN opt-in config × the server-side line total (§14/§18) — never
// from req.body — and the balance is a SECOND checkout the traveler completes before a cutoff.
import { resolveDepositPlan, resolveBalanceDueAt } from "../services/deposit.service";
import { resolveTravelSurcharge, type TravelSurchargeResult } from "../services/travel-surcharge.service";
// LD 49's filed charge lane (ledger `2026-09-18-quote-born-charge`): the DECISION and the §15
// CLAIM of `/api/checkout`'s quote-born arm. Everything after the claim is this file's EXISTING
// `authorizeAndPromote` — one Stripe creation site, one promotion, one more caller (§18 rule 1).
import { resolveQuoteCharge, claimQuoteBornBooking } from "../services/quote-charge.service";
import { quoteCheckoutBodySchema } from "@shared/service-quotes";
import { cartLineUnitCount } from "@shared/cart-quantity";
// T2 (ruling 62/64 D7 capture; ruling 83 wiring): the D7 booking-eligibility gates — party size,
// start window, lead time — validated against the listing's own constraints BEFORE any slot claim or
// Stripe call (the B1 pickup_out_of_range placement). §13: NULL field ⇒ no constraint; §14: pure
// validation, no amount/rate off req.body.
import { resolveBookingEligibility } from "../services/booking-eligibility.service";
// V-11 one endpoint over (ledger `2026-09-13-cart-priceless-gap`): the ONE translation of the
// price column and the ONE sentence every rail refuses a priceless listing with (s18 rule 1).
import {
  hasPublishedPrice,
  listingIsSellable,
  PRICELESS_LISTING_REFUSAL,
  requestOnlyCartLines,
  requestOnlyListingRefusals,
  requestOnlyRefusalBody,
  UNSELLABLE_LISTING_REFUSAL,
} from "../services/buy-action-payload";
// Ruling 11 (ledger `2026-09-08-rulings-11-12`): plan work needs a plan, refused at the CLAIM.
import { isPlanWorkListing, PLAN_WORK_NEEDS_PLAN_REFUSAL } from "../services/plan-work-access.service";
// The ONE booking-concierge predicate (ledger `2026-09-12-offering-key-is-canonical`): reads the
// listing's own `expert_offering_type_key`, falls back to the legacy uuid for a row the backfill
// has not reached. It decides only WHICH lines are concierge lines — never a rate, never an amount.
import { resolveBookingConciergeItems } from "../services/booking-concierge.service";
import {
  stampBalanceAuthorization,
  promoteBalancePayment,
  // Ledger `2026-09-04-cost-split-phase-one`: the balance leg's §15 claim — taken BEFORE the Stripe
  // call, because on the saved-card branch that call CHARGES, and two payers with two idempotency
  // keys would take two charges for one balance.
  claimBalancePayer,
  recordedBalancePayer,
} from "../services/checkout-claim.service";
// Ledger `2026-09-04-cost-split-phase-one`: WHO may settle a deposit-paid booking's balance, and the
// idempotency key that now carries the actor. ONE helper, called only from pay-balance below — a
// second copy of the predicate is the derivation-drift class §18 rule 1 names.
import {
  canPayBalance,
  loadBalancePayerParticipants,
  buildBalanceIdempotencyKey,
} from "../services/balance-payer.service";
import { isCanonicalBookingEmailPersistenceError } from "../services/canonical-booking-email.service";
import { api } from "@shared/routes";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { PAYOUT_EMAIL_VERIFICATION_BODY, payoutEmailVerificationDenial, requireVerifiedEmail } from "../services/verified-email-action-gate";
import { isExpertRole, isProviderRole, isEarnerRole, isAdminRole } from "@shared/roles";
import { decidePayoutRequest, validatePayoutSetupWrite } from "../services/payout-setup";
import { lockPayoutRequestDecision, readOwnPayoutSetup, readPayoutFacts, saveOwnPayoutSetup } from "../services/payout-setup.service";
import { MIN_PAYOUT_CENTS, MIN_PAYOUT_DOLLARS, effectivePayoutMinimumCents, isPayoutStale, STALE_PAYOUT_PROCESSING_DAYS } from "../config/payout.config";
import { eq, and, or, like, ilike, sql, desc, count, ne, isNotNull, asc, inArray } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { 
  users, helpGuideTrips, touristPlaceResults, touristPlacesSearches, 
  aiBlueprints, vendors, insertVendorSchema,
  insertLocalExpertFormSchema, insertServiceProviderFormSchema,
  insertProviderServiceSchema, insertServiceCategorySchema,
  insertServiceSubcategorySchema, insertFaqSchema,
  insertServiceTemplateSchema, insertServiceBookingSchema, insertServiceReviewSchema,
  itineraryComparisons, itineraryVariants, itineraryVariantItems, itineraryVariantMetrics,
  userExperienceItems, userExperiences, providerServices, cartItems, trips,
  serviceBookings, serviceReviews, notifications, serviceProviderForms,
  shortLinks,
  bundleComponents,
  vendorAvailabilitySlots,
  insertCustomVenueSchema, insertGeneratedItinerarySchema,
  insertTemporalAnchorSchema, insertDayBoundarySchema, insertEnergyTrackingSchema,
  temporalAnchors, itineraryItems, generatedItineraries,
  userAndExpertChats, insertUserAndExpertChatSchema,
  expertPayouts, providerPayouts,
  eaClientRelationships,
  eaExecutives, insertEaExecutiveSchema,
  eaEvents, insertEaEventSchema,
  eaTravelArrangements, insertEaTravelArrangementSchema,
  eaGifts, insertEaGiftSchema,
  eaSavedVenues, insertEaSavedVenueSchema,
  eaCommunications, insertEaCommunicationSchema,
  eaAiTasks, insertEaAiTaskSchema,
  userAndExpertContracts,
  localKnowledgeNuggets, insertLocalKnowledgeNuggetSchema,
  contentPlacementRules,
  type InsertContentPlacementRule,
} from "@shared/schema";
import {
  TAB_CONTENT_TYPE_MAP,
  TAB_AFFILIATE_CATEGORIES,
  SURFACE_DEFAULT_CONTENT_TYPES,
  SURFACE_DEFAULT_AFFILIATE_CATEGORIES,
  SURFACE_SLUGS,
} from "@shared/content-surface-map";
import { generateOptimizedItineraries, getComparisonWithVariants, selectVariant } from "../itinerary-optimizer";
import { viatorService } from "../services/viator.service";
import { cacheService } from "../services/cache.service";
import { cacheSchedulerService } from "../services/cache-scheduler.service";
import { claudeService } from "../services/claude.service";
import { getTransitRoute, getMultipleTransitRoutes, TransitRequestSchema } from "../services/routes.service";
import { aiOrchestrator } from "../services/ai-orchestrator";
import { feverService } from "../services/fever.service";
import { partnerEventsCacheService } from "../services/partner-events-cache.service";
import { expertMatchScores, aiGeneratedItineraries, destinationIntelligence, localExpertForms, expertAiTasks, aiInteractions, destinationEvents, travelPulseTrending, travelPulseCities, travelPulseHappeningNow, visaRequirementsCache, expertServiceOfferings, expertServiceCategories, cityNeighborhoods, travelPulseHiddenGems } from "@shared/schema";
import { coordinationService } from "../services/coordination.service";
import { vendorManagementService } from "../services/vendor-management.service";
import { budgetService } from "../services/budget.service";
import { itineraryIntelligenceService } from "../services/itinerary-intelligence.service";
import { emergencyService } from "../services/emergency.service";
import { experienceCatalogService } from "../services/experience-catalog.service";
import { opportunityEngineService } from "../services/opportunity-engine.service";
import { aiUsageService } from "../services/ai-usage.service";
import { sanitizeUserForRole, sanitizeBookingForExpert, canSeeFullUserData, createPublicProfile, getDisplayName, redactContactInfo } from "../utils/data-sanitizer";
import { transportLegs, sharedItineraries, mapsExportCache, expertUpdatedItineraries, affiliateProducts, contentRegistry } from "@shared/schema";
import { calculateTransportLegs, regenerateMapsUrlsFromLegs } from "../services/transport-leg-calculator";
import { buildGoogleNavUrl, buildAppleNavUrl } from "../services/maps-url-builder";
import { generateKml } from "../services/kml-generator";
import { generateGpx } from "../services/gpx-generator";
import { asyncHandler, NotFoundError, ValidationError, ForbiddenError } from "../infrastructure";
import { 
  insertTripParticipantSchema, 
  insertVendorContractSchema, 
  insertTripTransactionSchema,
  insertItineraryItemSchema,
  insertTripEmergencyContactSchema,
  insertTripAlertSchema,
  insertProviderAvailabilityScheduleSchema,
  insertProviderBlackoutDateSchema,
  tripExpertAdvisors,
} from "@shared/schema";
import {
  resolveCommissionRates,
  serviceCategorySlugToFeeCategory,
  feeConfigFromRates,
  calcInsuranceFee,
  getConciergeBookingRate,
  requireConciergeBookingRate,
  getConciergeBookingCap,
  resolveConciergeBookingFee,
  resolveConciergeExpertShareRate,
  type CommissionRates,
} from "../services/commission";
import { calculateCommission, BookingType } from "../utils/commissionCalculator";
import { getStripeSecretKey } from "../utils/stripe-key";
import { sanitizeInput } from "../utils/sanitize";
import { waitlistPurchaseDecisionFor } from "../services/waitlist-purchase-gate";
import { TRAVELER_WAITLIST, TRAVELER_WAITLIST_MESSAGE } from "@shared/launch-signup";

const router = Router();

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// sanitizeInput: the ONE canonical copy lives in server/utils/sanitize.ts (board #1318).

function sanitizeObject<T extends Record<string, any>>(obj: T): T {
  const result = { ...obj };
  for (const key of Object.keys(result)) {
    if (typeof result[key] === 'string') {
      (result as Record<string, any>)[key] = sanitizeInput(result[key]);
    }
  }
  return result;
}


function logItineraryChange(tripId: string, who: string, action: string, changeType: string, role: string, activityId?: string, metadata?: any) {
  return storage.createItineraryChange({
    tripId,
    activityId: activityId || null,
    who,
    action,
    changeType,
    role,
    metadata: metadata || {},
  }).catch(err => console.error("Failed to log itinerary change:", err));
}

function mapFeverCategoryToEventType(category: string): string {
  const categoryMap: Record<string, string> = {
    'experiences': 'cultural', 'concerts': 'cultural', 'theater': 'cultural',
    'exhibitions': 'cultural', 'festivals': 'cultural', 'nightlife': 'nightlife',
    'food-drink': 'culinary', 'sports': 'sports', 'wellness': 'wellness',
    'tours': 'cultural', 'classes': 'cultural', 'family': 'family',
  };
  return categoryMap[category] || 'other';
}



// FP-3 (credits retirement, decision-maker ratified): the credits/wallet system is RETIRED.
// The per-use fee funnel (§ pricing) + saved-card one-click checkout is the AI monetization
// model; credits had ZERO real consumers (deductCredits has no callers) and
// POST /api/wallet/add-credits was a free-credits hole (any admin session could mint balance
// with no payment behind it). All four endpoints below now return 410 Gone. The `wallets` /
// `creditTransactions` tables and their storage methods (getWallet, getOrCreateWallet,
// addCredits, deductCredits, getCreditTransactions) stay DORMANT per the roadmap — no drops,
// no migration. Do not resurrect these routes without a real payment/fulfillment path.

router.get("/api/wallet", isAuthenticated, (req, res) => {
    res.status(410).json({ message: "Credits have been retired — AI features are billed per use." });
  });

router.get("/api/wallet/transactions", isAuthenticated, (req, res) => {
    res.status(410).json({ message: "Credits have been retired — AI features are billed per use." });
  });

router.post("/api/wallet/add-credits", isAuthenticated, (req, res) => {
    // Closes the free-credits hole: this endpoint used to grant balance from a client-sent
    // amount with no payment behind it (admin-gated, but still a hole — see FP-3).
    res.status(410).json({ message: "Credits have been retired — AI features are billed per use." });
  });

router.post("/api/credits/purchase", isAuthenticated, (req, res) => {
    res.status(410).json({ message: "Credits have been retired — AI features are billed per use." });
  });

  // === Service Templates Routes (Admin manages, Experts browse) ===
  
  // Get all active service templates
  // expert_service_offerings is the canonical template catalog.
  // Returns the 6 named templates seeded at startup, mapped to ServiceTemplate shape.

router.get("/api/revenue-splits", async (req, res) => {
    try {
      // Task 1151 (workspace reconciliation): revenue splits expose commercially
      // sensitive rate config (§18 posture) — admin-only.
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const splits = await storage.getRevenueSplits();
      res.json(splits);
    } catch (err) {
      console.error("Error fetching revenue splits:", err);
      res.status(500).json({ message: "Failed to fetch revenue splits" });
    }
  });

// ─── §17 Product Builder — PROPERTY rung (migration 153) ──────────────────────────────────
//
// A property IS a provider_services row (product_shape='property'); each room type is a
// child row (product_shape='property_room', parentServiceId → property, pricing_unit=
// 'per_night'). Ratified contract (CLAUDE.md §17, "PROPERTY rung RATIFIED"): availability
// rides the EXISTING date-only vendor_availability_slots rail (no new table); charge =
// nights × the stored nightly rate, §14 fully server-derived; a multi-night stay claims
// every night atomically, all-or-nothing (§15); the night range is snapshotted into
// bookingDetails and the first night's slot_id stamped on the booking.
//
// Date-range carrier: cart_items has no column for a range (slotId holds exactly one slot,
// scheduledDate exactly one timestamp) — a new column would be its own migration for a
// single feature. contentMeta (jsonb, already on every cart row, otherwise unused for a
// serviceId-based add) carries {checkIn, checkOut} instead — the smallest existing carrier,
// written by POST /api/cart (server/routes.ts) and read here unchanged.

// Reads + validates the stay a room's cart row is carrying. Returns null for every non-room
// item AND for a room item whose dates are missing/malformed/out-of-range (>30 nights) — the
// caller decides what null means (checkout 400s; the fee preview simply prices it as 0).
// Exported so other totals surfaces (GET /api/cart in routes.ts) can reuse the exact same
// math instead of re-deriving/duplicating it — the residual "price × quantity" bug this
// closed was precisely two independent, silently-diverging implementations of this math.
export function getRoomNights(item: any): { checkIn: string; checkOut: string; nights: number } | null {
  if (item?.service?.pricingUnit !== "per_night") return null;
  const meta = (item?.contentMeta ?? {}) as Record<string, unknown>;
  const checkIn = typeof meta.checkIn === "string" ? meta.checkIn : null;
  const checkOut = typeof meta.checkOut === "string" ? meta.checkOut : null;
  if (!checkIn || !checkOut || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return null;
  if (checkOut <= checkIn) return null;
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  if (!Number.isFinite(nights) || nights < 1 || nights > 30) return null;
  return { checkIn, checkOut, nights };
}

// ── S11 (DECISIONS.md ledger row 107, docs/briefs/S11_STAY_BOOKING_PROPOSAL.md): ONE
// preload+resolve pass for a stay's PER-NIGHT rate, on the B1 travel-surcharge precedent
// (resolveCartSurcharges above — "ONE pass … so the amount quoted and the amount charged can
// never disagree"). Reads ONLY persisted `vendor_availability_slots.pricing` — never req.body
// (§14). A night with no materialized row (a manually-created slot with no range/no snapshot, or
// a property that never adopted service_date_ranges) falls back to `provider_services.price`,
// byte-identical to the pre-S11 flat-rate behavior — no regression for existing listings.
export interface StayNightlyRateResult {
  perNight: number[];
  total: number;
}

export async function resolveStayNightlyRates(cartData: any[]): Promise<Map<string, StayNightlyRateResult>> {
  const out = new Map<string, StayNightlyRateResult>();
  const stays = cartData
    .map((item) => ({ item, stay: getRoomNights(item) }))
    .filter((x): x is { item: any; stay: { checkIn: string; checkOut: string; nights: number } } => x.stay !== null);
  if (stays.length === 0) return out;

  const serviceIds = Array.from(new Set(stays.map((x) => x.item.serviceId as string).filter(Boolean)));
  const allDates = Array.from(new Set(stays.flatMap((x) => nightDatesBetween(x.stay.checkIn, x.stay.checkOut))));

  const rateByServiceDate = new Map<string, number>();
  if (serviceIds.length > 0 && allDates.length > 0) {
    const rows = await db
      .select({
        serviceId: vendorAvailabilitySlots.serviceId,
        date: vendorAvailabilitySlots.date,
        pricing: vendorAvailabilitySlots.pricing,
      })
      .from(vendorAvailabilitySlots)
      .where(and(
        inArray(vendorAvailabilitySlots.serviceId, serviceIds),
        inArray(vendorAvailabilitySlots.date, allDates),
      ));
    for (const row of rows) {
      const nightly = (row.pricing as any)?.nightlyRate;
      const parsed = typeof nightly === "number" ? nightly : parseFloat(nightly);
      if (Number.isFinite(parsed)) {
        rateByServiceDate.set(`${row.serviceId}|${String(row.date)}`, parsed);
      }
    }
  }

  for (const { item, stay } of stays) {
    const fallbackRate = parseFloat(item?.service?.price || "0");
    const dates = nightDatesBetween(stay.checkIn, stay.checkOut);
    const perNight = dates.map((d) => rateByServiceDate.get(`${item.serviceId}|${d}`) ?? fallbackRate);
    const total = perNight.reduce((a, b) => a + b, 0);
    out.set(item.id, { perNight, total });
  }
  return out;
}

// §14: a room's charge is ALWAYS nights × the stored nightly rate — never quantity × price (a
// room's cart "quantity" is meaningless; the client pins it to 1). Every other item keeps the
// existing price × quantity math untouched, so this can replace that line everywhere it
// appears (checkout totals, checkout booking-creation, the cart fee-preview) with no behavior
// change for the rest of the catalog.
//
// S11: when `stayRates` (resolveStayNightlyRates' output) is passed AND carries an entry for
// this item, a stay's charge is the SUM OF EACH NIGHT'S OWN MATERIALIZED RATE — never a flat
// `price × nights` once real per-night rates exist. Every caller (checkout's charge loop, the
// rails/quote pre-passes, GET /api/cart, GET /api/cart/fee-preview) resolves the SAME map ONCE
// and threads it through here, so a quote and a charge can never disagree (§14, the B1
// discipline). Omitting `stayRates` (or a miss) falls back to the pre-S11 flat computation,
// byte-identical to today — this keeps the signature backward-compatible for any caller that
// hasn't been threaded yet.
/**
 * V-26 (ledger `2026-09-15-v26-slot-units`): ONE derivation of how many UNITS OF THE LISTING a
 * cart line holds — the number the charge multiplies by AND the number the inventory claim takes.
 *
 * D-14 (`2026-09-15-d14-quantity-is-units`) settled that `cart_items.quantity` is units of the
 * listing and `party_size` is the party and never a multiplier. Until V-26 the money read this
 * expression and `storage.bookSlot` read nothing at all, so a three-seat line was charged for
 * three and debited the provider's calendar one. Both now read THIS function (§18 rule 1) — a
 * second spelling of the same expression is how the charge and the claim start disagreeing again.
 *
 * §13: `|| 1` is the item model's own historical reading — an unstated count is ONE unit, never
 * zero and never unknown (the same reading `2026-09-15-d41-item-quantity` gave the plan column).
 *
 * Locked Decision 56 (ledger `2026-09-25-price-basis`): the count is read through the ONE shared
 * `cartLineUnitCount`, which the cart's own order review also reads (§18 rule 1). It returns the
 * row's count exactly as before for every rule but one: a PER-BOOKING place service (the listing's
 * `price_basis` is `per_booking` or never stated) is ONE unit whatever the row holds, so a line
 * admitted while the old seat rule wrote `quantity = party_size` is neither charged for nor claims
 * seats a fixed price never sold. The slot claim takes this same number — a per-booking line holds
 * ONE unit of its slot, because a per-booking listing's capacity counts BOOKINGS, not heads.
 */
export function resolveItemUnitCount(item: any): number {
  return cartLineUnitCount(item?.service ?? null, item?.quantity);
}

export function resolveItemBaseAmount(item: any, stayRates?: Map<string, StayNightlyRateResult>): number {
  const stay = getRoomNights(item);
  const rate = parseFloat(item?.service?.price || "0");
  if (stay) {
    const resolved = stayRates?.get(item.id);
    if (resolved) return resolved.total;
    return rate * stay.nights;
  }
  return rate * resolveItemUnitCount(item);
}

// ── B1 travel surcharge (ruling 81): ONE preload+resolve pass, shared by every quote/charge surface
// (POST /api/checkout, GET /api/cart, GET /api/cart/fee-preview) so the amount quoted and the amount
// charged can never disagree. Returns a Map keyed by cart-item id. Zones-mode tiers are loaded once
// (a single query for all zones-mode services in the cart), then the pure resolver decides each line
// from the listing config + the traveler's confirmed pickup (§14 — no client amount reaches it). A
// service with mode 'none'/null resolves to amount 0 with zero DB work.
export async function resolveCartSurcharges(cartData: any[]): Promise<Map<string, TravelSurchargeResult>> {
  const out = new Map<string, TravelSurchargeResult>();
  const zonesServiceIds = Array.from(new Set(
    cartData
      .filter((i) => i.service && i.service.surchargeMode === "zones")
      .map((i) => i.service.id as string)
      .filter(Boolean),
  ));
  const tiersByService = new Map<string, Array<{ radiusKm: string; fee: string }>>();
  for (const sid of zonesServiceIds) {
    const tiers = await storage.getServiceSurchargeTiers(sid);
    tiersByService.set(sid, tiers.map((t) => ({ radiusKm: t.radiusKm, fee: t.fee })));
  }
  for (const item of cartData) {
    if (!item.service) continue;
    const tiers = item.service.surchargeMode === "zones"
      ? (tiersByService.get(item.service.id) ?? [])
      : [];
    out.set(item.id, resolveTravelSurcharge(item.service, item.pickupLocation ?? null, tiers));
  }
  return out;
}

// Postgres unique-violation (SQLSTATE 23505). Drizzle re-wraps driver errors, so the pg code
// can sit on the error itself or on its `cause` — check both rather than string-matching.
function isUniqueViolation(err: any): boolean {
  return err?.code === "23505" || (err as any)?.cause?.code === "23505";
}

// The calendar-date sequence [checkIn, checkOut) — one entry per night stayed, checkout day
// itself excluded (standard hotel semantics: a checkOut-day slot is not consumed).
function nightDatesBetween(checkIn: string, checkOut: string): string[] {
  const dates: string[] = [];
  let d = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  while (d < end) {
    dates.push(d.toISOString().slice(0, 10));
    d = new Date(d.getTime() + 86400000);
  }
  return dates;
}

/**
 * STEPS 2+3 of the checkout spine (ruling 38): AUTHORIZE at Stripe, then — and only then —
 * PROMOTE the provisional claim into committed state.
 *
 * Shared by the first attempt and by the same-key re-drive, so "authorized" can only ever mean
 * one thing. Everything it needs about the claim is read from the DB, so the re-drive needs no
 * in-memory context and cannot price differently from the original attempt (§14: the charge is
 * derived from the persisted catalog-sourced rows, never from the client).
 *
 * ORDER IS THE WHOLE POINT:
 *   markStripeAttempt (Layer-1 marker) → paymentIntents.create → stampAuthorization (atomic,
 *   all-or-nothing) → item flips + counters + cart clear + notifications.
 * A failure at any point before the stamp leaves ONLY provisional rows, which the TTL sweep
 * reclaims. Nothing the traveler or the provider can see has changed, and the cart is intact.
 */
async function authorizeAndPromote(
  res: any,
  args: {
    userId: string;
    checkoutKey: string;
    bookings: Array<{ booking: any; contract?: any }>;
    subtotal: number;
    platformFee: number;
    conciergeFee: number;
    redriven?: boolean;
    /**
     * B2 one-click: attempt an OFF-SESSION confirm against the traveler's saved card instead of
     * handing back a clientSecret. An opt-in preference, not a money input — the amount is still
     * derived entirely from the claimed rows (§14), and the server independently verifies a saved
     * card actually exists. Absent or false ⇒ byte-identical to the previous behaviour.
     *
     * Named `useSavedCard` on the wire to match the vocabulary the optimize-fee one-click already
     * established (`/api/optimization-payments`: `useSavedCard` in; `oneClick` / `status` /
     * `requiresAction` out). Two one-click flows in one product should not speak two dialects.
     */
    useSavedCard?: boolean;
    /**
     * The saved card this one-click should charge. The server charges it only when it is
     * one of the session customer's vaulted cards (`resolveSavedCardChargeId`). Absent ⇒
     * the customer's default, never the most recently added card.
     */
    savedPaymentMethodId?: string;
    /**
     * Lane 7 (ruling 72): the amount to charge NOW when this checkout collects DEPOSITS. Server-
     * derived (§14) as the sum of per-line deposit amounts + full non-deposit lines; each booking
     * row already carries its own deposit_amount/balance_amount. Absent ⇒ charge the full total,
     * byte-identical to the pre-deposit behaviour (§13).
     */
    chargeAmount?: number;
    /**
     * B1 (ruling 81): the sum of per-line travel surcharges, server-derived from each listing's mode
     * + config × the traveler's confirmed pickup (§14 — never off req.body). Added to the charged
     * total AND disclosed as its own "travelSurcharge" response line (the F1 disclosure posture).
     * Absent/0 ⇒ byte-identical to the pre-surcharge behaviour (§13). On a re-drive it is omitted
     * because each claimed row's surcharge is already folded into its stored total_amount, so the
     * re-drive's subtotal (Σ total_amount) already carries it — passing it again would double it.
     */
    surchargeTotal?: number;
    /**
     * Ruling 2026-09-02-traveler-fee-applies-everywhere: the sum of per-booking traveler service fees
     * ACTUALLY charged (0 for each covered line), server-derived from `resolveTravelerServiceFee`
     * (§8/§14). Added to the charged total on the first attempt AND reconstructed on the re-drive from
     * each claimed row's `booking_details.travelerServiceFee.charged` snapshot — it is deliberately
     * NOT in total_amount/platform_fee (those are provider-facing), so the re-drive must pass it here
     * or it would under-charge relative to the first attempt. Absent/0 ⇒ byte-identical to pre-fee (§13).
     */
    travelerFeeTotal?: number;
    /**
     * LD 49's filed charge lane (ledger `2026-09-18-quote-born-charge`): this checkout is the
     * QUOTE-BORN ARM — ONE already-minted `service_bookings` row whose claim was taken by
     * `claimQuoteBornBooking`, not a set of rows claimed out of the traveler's cart.
     *
     * It changes exactly TWO things and must never be allowed to change a third:
     *   · the CART IS NOT CLEARED. The traveler's cart has nothing to do with this charge, and
     *     clearing it would destroy lines they never bought (§13 — an ancillary effect may not
     *     take something the operation did not authorize, §15b's own reasoning one step out).
     *   · the reported `bookingType` names what this is, rather than calling a single quoted
     *     provider booking an experience cart.
     * Everything else — the §15b marker, the Stripe call, the atomic stamp, the fee-ledger
     * writes, the promotion — is byte-identical to the cart arm's, which is the whole point of
     * the arm living here (§18 rule 1). Absent/false ⇒ unchanged for every existing caller.
     */
    quoteBorn?: boolean;
    /**
     * Ledger `2026-09-19-quote-born-traveler-fee`: the SAME `TravelerServiceFeeSnapshot` object
     * stamped onto the claimed row, echoed in the response so the quote-born arm's payer sees the
     * fee (and any Trip Pass waiver) BEFORE completing the Stripe Payment Element — the cart arm
     * already has its own pre-checkout disclosure surface (`GET /api/cart/fee-preview`), so this is
     * additive and quote-arm-only; absent ⇒ byte-identical response for every existing caller.
     */
    travelerServiceFeeDisclosure?: TravelerServiceFeeSnapshot;
  },
) {
  const { userId, checkoutKey, bookings, subtotal, platformFee, conciergeFee } = args;
  const surchargeTotal = args.surchargeTotal ?? 0;
  const travelerFeeTotal = args.travelerFeeTotal ?? 0;
  // ── THE TRAVELER'S TOTAL (ledger 2026-09-08-cart-fee-line; docs/ROADMAP.md §A A3) ────────────
  // ONE composition, shared with GET /api/cart and GET /api/cart/fee-preview so a quote and the
  // charge cannot drift apart again. `platformFee` is DELIBERATELY NOT A TERM: it is the provider's
  // WITHHELD share (commission + insurance + concierge), already deducted from `providerEarnings`,
  // and adding it here billed the traveler for the same commission a second time. It is still
  // resolved, still persisted on the row and still DISCLOSED in the response below — it is simply
  // no longer charged to the buyer.
  const fullTotal = composeTravelerCharge({
    subtotal,
    conciergeFee,
    surchargeTotal,
    travelerFee: travelerFeeTotal,
  });
  // Charge the deposit sum when this is a deposit checkout, else the full total (unchanged).
  const total = args.chargeAmount != null ? args.chargeAmount : fullTotal;
  const isDepositCheckout = args.chargeAmount != null && args.chargeAmount < fullTotal - 0.001;
  const bookingIds = bookings.map((b: any) => b.booking.id as string);

  // LAYER 1 of the paid-PI protection (see checkout-claim.service.ts): stamp the pre-flight
  // marker on EVERY row before Stripe is called. An unmarked row provably never reached Stripe,
  // which is what lets the sweep void it with no network call and zero risk of voiding a paid
  // booking. This must not be reordered below the Stripe call.
  await markStripeAttempt(bookingIds, `pi-${checkoutKey}`);

  const { stripePaymentService } = await import("../services/stripe-payment.service");
  let paymentIntent: any;
  try {
    paymentIntent = await stripePaymentService.createPaymentIntent(
      userId,
      bookings.map((b: any) => b.booking),
      total,
      isDepositCheckout,
      'usd',
      // §15 layer (a): the deterministic Stripe idempotency key. Uses the SAME normalised
      // key the DB claim used (`checkoutKey`, not the raw body value) so the two layers can
      // never disagree about what "this request" is — and so a re-drive of the same claim
      // returns Stripe's ORIGINAL PaymentIntent rather than creating a second one.
      checkoutKey,
      { offSession: args.useSavedCard === true, savedPaymentMethodId: args.savedPaymentMethodId },
    );
  } catch (stripeErr: any) {
    // THE FAILURE THIS LANE EXISTS FOR. Nothing irreversible has happened: no cart clear, no
    // purchased flip, no diary row, no provider email. The claim rows stay provisional and the
    // TTL sweep reclaims them (including their slot capacity) if the traveler walks away.
    // Answered as 503 with a machine-readable code — NOT the old bare 500 "Checkout failed",
    // which told the traveler nothing and told the client nothing it could act on.
    console.error(`[checkout] authorization failed for idempotencyKey=${checkoutKey}:`, stripeErr?.message ?? stripeErr);
    return res.status(503).json({
      success: false,
      error: "payment_unavailable",
      message:
        "We couldn't reach our payment provider, so nothing was charged and nothing was booked. " +
        "Your cart is exactly as you left it — please try again.",
      retryable: true,
    });
  }

  if (!paymentIntent?.paymentIntentId) {
    console.error(`[checkout] authorization returned no PaymentIntent id for idempotencyKey=${checkoutKey}`);
    return res.status(503).json({
      success: false,
      error: "payment_unavailable",
      message:
        "We couldn't reach our payment provider, so nothing was charged and nothing was booked. " +
        "Your cart is exactly as you left it — please try again.",
      retryable: true,
    });
  }

  // ── R162 (ledger `2026-09-27-failed-is-final`): "TRY AGAIN" RETIRES THE OLD INTENT ─────────────
  // The NEW PaymentIntent exists (above); now the OLD one — the traveler's earlier `failed` booking
  // of the same plan item — is cancelled in Stripe BEFORE anything is stamped or a client secret
  // leaves the server. If it cannot be retired, checkout does NOT open: nothing is stamped, the
  // claim stays provisional (the same-key re-POST re-drives this whole step under the same Stripe
  // key, and the TTL sweep reconciles it otherwise), the plan item keeps its failed booking and its
  // "Payment didn't go through" note. A one-click charge that already SUCCEEDED is the exception:
  // the money has moved, so the response proceeds and the failure is logged.
  const { retireStalePaymentIntentsForCheckout } = await import("../services/checkout-claim.service");
  const retired = await retireStalePaymentIntentsForCheckout({
    travelerId: userId,
    bookingIds,
    newPaymentIntentId: paymentIntent.paymentIntentId,
  });
  if (!retired.ok && paymentIntent?.status !== "succeeded" && retired.stale.some((e) => e.refundPending)) {
    // R162: the earlier payment went through AFTER it failed. The webhook refunds it (never this
    // route); until that refund is recorded, no new payment is started.
    return res.status(409).json({
      success: false,
      error: "previous_payment_refund_pending",
      message:
        "Your earlier payment went through after it had failed. We're refunding it to your card " +
        "automatically — you'll get a notice when it's done, and then you can book again. Nothing new was charged.",
      retryable: true,
    });
  }
  if (!retired.ok && paymentIntent?.status !== "succeeded") {
    return res.status(409).json({
      success: false,
      error: "previous_payment_not_closed",
      message:
        "We couldn't close your previous payment attempt, so we haven't started a new one. Nothing new " +
        "was charged. Please try again in a moment.",
      retryable: true,
    });
  }

  // The AUTHORIZE→PROMOTE gate: an atomic, all-or-nothing conditional stamp on the provisional
  // predicate. If the TTL sweep voided these rows first this returns false and we refuse to
  // promote — handing back a clientSecret for a voided booking is precisely the outcome the
  // race-safety requirement forbids.
  const claimed = await stampAuthorization(bookingIds, paymentIntent.paymentIntentId);
  if (!claimed) {
    return res.status(409).json({
      success: false,
      error: "checkout_claim_expired",
      message: "This checkout expired before payment could start. Your cart is intact — please try again.",
      retryable: true,
    });
  }

  // ── D6 (ruling 61): the fee EVENT for a rails-attributed booking ────────────────────────────
  // Written HERE, at the authorization stamp — migration 179's own stated strategy (b): the
  // PaymentIntent is in scope, and a provisional claim the TTL sweep may still void never gets a
  // row in an append-only table with no DELETE path. Rows are derived from the snapshot the claim
  // already carries, never re-resolved (a band re-priced in the last few seconds must not rewrite
  // what was charged), and the write is idempotent by a per-booking key + UNIQUE index, so the
  // re-drive and the webhook's own retry land EXACTLY ONE row.
  //
  // Best-effort in precisely the sense every post-authorization effect here is: Stripe has the
  // money and the booking row is the money truth, so a recording failure is logged loudly and the
  // promotion path retries the same idempotent write — it never fails a paid checkout.
  try {
    const { recordRailsFeeLedger, recordTravelerServiceFeeLedger } = await import(
      "../services/fee-ledger.service"
    );
    await recordRailsFeeLedger({
      bookingIds,
      stripePaymentRef: paymentIntent.paymentIntentId,
      actor: "checkout",
    });
    // Ruling 2026-09-02-traveler-fee-applies-everywhere: the traveler service fee event(s) for these
    // bookings — one `traveler_service_fee (+X)` row each, plus a `fee_waiver (−X)` leg on any covered
    // line (netting to $0; the amount<>0 CHECK stands). Reads each row's `travelerServiceFee` snapshot,
    // never re-resolves; idempotent per booking id, so the re-drive and the webhook land exactly one.
    await recordTravelerServiceFeeLedger({
      bookingIds,
      stripePaymentRef: paymentIntent.paymentIntentId,
      actor: "checkout",
    });
  } catch (ledgerErr: any) {
    console.error(
      `[checkout] fee-ledger write failed for idempotencyKey=${checkoutKey} ` +
        `(payment AUTHORIZED; the promotion path retries the same idempotent write):`,
      ledgerErr?.message ?? ledgerErr,
    );
  }

  await promoteAuthorizedCheckout(userId, bookingIds);

  // ── B2: the off-session confirm already SUCCEEDED, so payment is a fact, not a promise ──────
  // Drive the SAME shared promotion the webhook and the client fallback drive (§15c: one
  // promotion implementation, N callers — never a second implementation). Doing it inline is
  // what makes one-click actually one click: without it the booking would sit `payment_pending`
  // until the webhook arrived, and the traveler would be shown a pending purchase they have
  // already paid for.
  //
  // Safe against a double signal BY CONSTRUCTION: promotePaidCheckout's flip is an atomic
  // conditional on (status='payment_pending' AND stripe_payment_intent_id=<pi>), so the webhook
  // arriving moments later matches zero rows and is a no-op — exactly one flip, one diary row.
  // Actor "checkout" is deliberately NOT server-verified: this path passes bookingIds explicitly
  // and has already stamped them, so it never needs the ordering-1 stamping capability.
  //
  // Best-effort by the same logic as promoteAuthorizedCheckout: Stripe has taken the money, so a
  // failure here must not fail the response. The webhook and the drift job both still converge.
  let paidPromotion = false;
  if (paymentIntent?.status === "succeeded") {
    try {
      const { promotePaidCheckout } = await import("../services/checkout-claim.service");
      const promo = await promotePaidCheckout({
        paymentIntentId: paymentIntent.paymentIntentId,
        actor: "checkout",
        actorId: userId,
        bookingIds,
      });
      paidPromotion = promo.promoted.length > 0 || promo.alreadyConfirmed.length > 0;
    } catch (err: any) {
      if (isCanonicalBookingEmailPersistenceError(err)) {
        return res.status(503).json({
          success: false,
          error: "booking_confirmation_persistence_failed",
          message: "Payment succeeded, but we could not save your booking confirmation yet. We will retry automatically; please do not pay again.",
          retryable: true,
        });
      }
      console.error(
        `[checkout] one-click paid-promotion failed for ${paymentIntent.paymentIntentId} ` +
        `(payment SUCCEEDED; webhook/reconciliation will converge):`, err?.message ?? err,
      );
    }
  }

  // R3/F6: commissionRate is the REAL charged ratio (platformFee/subtotal), not the
  // calculateCommission display literal (0.30) that matched no actual rate. Display-only field.
  const effectiveCommissionRate = subtotal > 0 ? Number((platformFee / subtotal).toFixed(4)) : 0;

  return res.status(201).json({
    success: true,
    bookings,
    subtotal: subtotal.toFixed(2),
    platformFee: platformFee.toFixed(2),
    conciergeFee: conciergeFee.toFixed(2),
    // B1 (ruling 81): the travel surcharge disclosed as its OWN line, so the traveler sees it before
    // completing payment (the F1 fee-disclosure posture, ruling 80). Server-derived (§14).
    travelSurcharge: surchargeTotal.toFixed(2),
    // The ruled traveler service fee that ACTUALLY rode this charge (0 per covered line). It was
    // already inside `total`; disclosing it as its own line is what lets the client's summary add
    // up to the amount Stripe took (the F1 disclosure posture, ruling 80).
    travelerFee: travelerFeeTotal.toFixed(2),
    // Ledger `2026-09-19-quote-born-traveler-fee`: the RICH snapshot (charged/wouldHaveBeen/waived/
    // waiverBasis), disclosed only when a caller passed one — today, the quote-born arm only, ahead
    // of the cart's own pre-checkout `GET /api/cart/fee-preview` surface. `coveredByTripPass` is
    // derived from the SAME snapshot's `waiverBasis`, never a second entitlement check (§18 rule 1).
    ...(args.travelerServiceFeeDisclosure
      ? {
          travelerServiceFee: args.travelerServiceFeeDisclosure,
          coveredByTripPass: args.travelerServiceFeeDisclosure.waiverBasis === "trip_pass",
        }
      : {}),
    total: total.toFixed(2),
    paymentIntent,
    bookingType: args.quoteBorn ? BookingType.PROVIDER_BOOKING : BookingType.EXPERIENCE_CART,
    commissionRate: effectiveCommissionRate,
    // Lane 7 (ruling 72): when this checkout collected deposits, `total` is the amount charged NOW
    // (the deposit sum); `fullAmount` is the full cart value, and the outstanding balance is
    // collected later per booking via POST /api/bookings/:id/pay-balance.
    ...(isDepositCheckout ? { depositCheckout: true, amountChargedNow: total.toFixed(2), fullAmount: fullTotal.toFixed(2) } : {}),
    ...(args.redriven ? { redriven: true } : {}),
    // B2 — same three fields the optimize-fee one-click already returns, so the client can reuse
    // its existing branch shape. `oneClick && status === "succeeded"` ⇒ paid, nothing left to do,
    // and the client must NOT call stripe.confirmPayment with the clientSecret. `requiresAction`
    // ⇒ the saved card was declined or the bank demanded 3DS, so finish it interactively with the
    // clientSecret already in `paymentIntent`. Neither field appears unless one-click was asked
    // for, so existing callers see the response byte-identically.
    ...(args.useSavedCard
      ? {
          oneClick: true,
          status: paymentIntent?.status,
          requiresAction: paymentIntent?.status !== "succeeded",
          confirmed: paidPromotion,
        }
      : {}),
    message:
      paymentIntent?.status === "succeeded"
        ? "Payment complete. Your booking is confirmed."
        : "Booking created successfully. Complete payment.",
  });
}

/**
 * STEP 3 — everything that may only happen once a PaymentIntent exists.
 *
 * Reads its context from the booking rows so the first attempt and the re-drive execute the
 * identical promotion. Every effect here is best-effort in the same sense it always was: the
 * booking is the money truth, and a plan flag / counter / notification must never fail a
 * checkout that Stripe has already authorized.
 */
async function promoteAuthorizedCheckout(
  userId: string,
  bookingIds: string[],
): Promise<void> {
  if (bookingIds.length === 0) return;

  const rows = await db.execute(sql`
    SELECT sb.id,
           sb.service_id,
           sb.provider_id,
           sb.total_amount,
           sb.booking_details->>'itineraryItemId' AS itinerary_item_id,
           ps.service_name
    FROM service_bookings sb
    LEFT JOIN provider_services ps ON ps.id = sb.service_id
    WHERE sb.id IN (${sql.join(bookingIds.map((id) => sql`${id}`), sql`, `)})
  `);

  const traveler = await storage.getUser(userId).catch(() => null);
  const travelerName = traveler
    ? [traveler.firstName, traveler.lastName].filter(Boolean).join(" ") || traveler.email || "A traveler"
    : "A traveler";

  for (const raw of rows.rows as any[]) {
    const bookingId = String(raw.id);
    const price = parseFloat(raw.total_amount || "0");

    // ── W4 (H2): the purchase reaches the plan ────────────────────────────────────────
    // ROUTING_STATE_CONTRACT §2 — checkout is the SOLE writer of the forward
    // `ready_for_checkout → purchased` edge. It now writes it AFTER authorization (ruling 38):
    // the plan may only claim a purchase once a PaymentIntent exists to back it.
    //
    // Only a PROJECTED cart row has a plan item to flip — `itinerary_item_id` (migration 160)
    // is NULL on every legacy/guest/direct-add row, and those are skipped. The flip itself is
    // an atomic conditional UPDATE paired with its diary row inside the helper's own
    // transaction (ruling 18); 0 rows matched is LOGGED AND IGNORED, never fatal.
    if (raw.itinerary_item_id) {
      await markItemPurchased(String(raw.itinerary_item_id), bookingId);
    }

    // Ledger `2026-09-18-concierge-handoff`: mirrors the D6 rails-fee event below — a best-effort
    // effect run AFTER the money leg, never allowed to fail the checkout. The function itself
    // decides whether this booking is even a `booking_concierge` purchase (§13: everything else
    // is a no-op reason, not an error) and never throws (§15b).
    try {
      const handoff = await createHandoffRequestsForBooking(bookingId);
      if (handoff.handedOff > 0 || handoff.skipped > 0) {
        console.info(
          `[checkout] concierge hand-off for booking ${bookingId}: handedOff=${handoff.handedOff} skipped=${handoff.skipped}` +
            (handoff.reason ? ` reason=${handoff.reason}` : "") +
            (handoff.planBasis ? ` planBasis=${handoff.planBasis}` : ""),
        );
      }
    } catch (handoffErr) {
      console.error(`[checkout] concierge hand-off failed for booking ${bookingId} (booking stands):`, handoffErr);
    }

    if (raw.service_id) {
      await storage
        .incrementServiceBookings(String(raw.service_id), 1)
        .catch((e: any) => console.error(`[checkout] bookings-count increment failed for ${raw.service_id}:`, e));
    }

    // Provider notification + email. Post-authorization by design: the old ordering emailed a
    // provider "New Booking Request" for checkouts that never obtained a PaymentIntent, and an
    // email is the one effect no rollback or TTL can take back.
    try {
      if (raw.provider_id) {
        await storage.createNotification({
          userId: String(raw.provider_id),
          type: "booking_request",
          title: "New Booking Request",
          message: `${travelerName} booked "${raw.service_name ?? "a service"}" ($${price.toFixed(2)})`,
          relatedId: bookingId,
          relatedType: "booking",
          data: {
            bookingId,
            serviceName: raw.service_name ?? null,
            travelerName,
            amount: price.toFixed(2),
          },
        });

        const provider = await storage.getUser(String(raw.provider_id));
        // Migration 225: skip alert email when provider has opted out (emailBookingAlerts
        // defaults to true — existing providers are unaffected until they toggle it off).
        if (provider?.email && provider.emailBookingAlerts !== false) {
          const { enqueueBookingAlertEmail } = await import("../services/email-outbox.service");
          const providerName = [provider.firstName, provider.lastName].filter(Boolean).join(" ") || provider.email;
          // Through the retrying outbox (board #1564) — never throws, retried on a Resend outage.
          await enqueueBookingAlertEmail({
            // Migration 224: route alerts to the dedicated notification email when set.
            providerEmail: provider.notificationEmail || provider.email,
            providerName,
            bookingId,
            serviceName: raw.service_name ?? "a service",
            travelerName,
            amount: price.toFixed(2),
          });
        }
      }
    } catch (notifErr) {
      console.error("Failed to create checkout booking notification:", notifErr);
    }
  }

  // The cart is NOT cleared here. A PaymentIntent existing is not a charge: a declined card
  // leaves these rows `payment_pending` and the traveler must still have the lines to retry
  // (ledger `2026-10-02-checkout-display-equals-charge`). `performPaidCheckoutPromotion` clears
  // checked-out lines only after a row is actually promoted, and skips `quote-buy-` keys, which
  // never came from the cart. Partner lines the checkout did not charge stay
  // (`2026-09-26-checkout-keeps-partner-lines`).
}

/**
 * `POST /api/checkout` — THE QUOTE-BORN ARM (LD 49's filed lane; ledger
 * `2026-09-18-quote-born-charge`).
 *
 * A SECOND ARM ON ONE CHECKOUT, not a second checkout. It reuses the whole §15 spine below it:
 * `authorizeAndPromote` writes the §15b pre-flight marker, makes the ONE
 * `stripePaymentService.createPaymentIntent` call (wallets per LD 43(c), `metadata.bookingIds`
 * naming this booking), takes the atomic `stampAuthorization`, and hands back the clientSecret.
 * `promotePaidCheckout` is UNCHANGED and is reached by the webhook and by the client fallback
 * exactly as for a cart row — both are already generic over `service_bookings`.
 *
 * THE ORDER IS THE POINT, and it is the cart arm's own:
 *   resolve (read-only) → CLAIM (atomic, §15) → marker → Stripe → stamp → promote.
 * Nothing irreversible happens before the PaymentIntent exists, and a claim that never reaches
 * the stamp is reclaimed by the SAME TTL sweep (an unmarked quote-born claim is provably
 * un-attempted; a marked one is reconciled against Stripe, never voided blind).
 *
 * §14: the body carries ONE booking id and the one-click preference. The AMOUNT comes from the
 * row `acceptQuote` wrote from the provider's quote, and the ACTOR is the session.
 * §13: an unresolvable address — missing, not yours, not quote-born — is ONE 404, so the rail
 * cannot be used to probe which bookings exist; an expired quote is refused 409 `quote_expired`
 * with its expiry stated and is never repriced.
 */
async function chargeQuoteBornBooking(req: any, res: any, userId: string) {
  // §19 — a pick-based `.strict()` allowlist. An unknown key is REFUSED, which is also what makes
  // the two arms mutually exclusive (a cart term cannot ride a quote body, or the reverse).
  const parsed = quoteCheckoutBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: "invalid_body",
      message:
        "Paying for a quoted booking takes the booking id alone. Nothing was claimed and nothing was charged.",
    });
  }

  const plan = await resolveQuoteCharge({ bookingId: parsed.data.quoteBookingId, actorUserId: userId });
  if (!plan.ok) {
    return res.status(plan.status).json({
      success: false,
      error: plan.code,
      // `code` is what the client refusal parser reads. `error` stays for callers that already
      // key on it.
      code: plan.code,
      message: plan.message,
      ...(plan.expiresAt ? { expiresAt: plan.expiresAt } : {}),
      ...(plan.bookingStatus ? { bookingStatus: plan.bookingStatus } : {}),
    });
  }

  // ALREADY AUTHORIZED — hand back the SAME PaymentIntent (the cart arm's own prior-claim answer:
  // one claim, one PI, one charge). Never a second creation for the same booking.
  if (plan.authorizedPaymentIntentId) {
    const { stripePaymentService } = await import("../services/stripe-payment.service");
    const pi = await stripePaymentService
      .getPaymentIntentClientSecret(plan.authorizedPaymentIntentId)
      .catch(() => null);
    return res.status(200).json({
      success: true,
      duplicate: true,
      bookings: [{ booking: { id: plan.bookingId } }],
      ...(pi ? { paymentIntent: pi } : {}),
      // Ledger `2026-09-19-quote-born-traveler-fee`: the SAME disclosure the fresh-authorize branch
      // gives below, so a traveler who reloads mid-payment sees the same fee line, not a blank one.
      travelerServiceFee: plan.travelerServiceFee,
      coveredByTripPass: plan.coveredByTripPass,
      note: "This booking's payment was already started — completing the existing payment.",
    });
  }

  // THE §15 CLAIM. Skipped only when THIS traveler's earlier attempt already holds the provisional
  // claim and never authorized it — that is a RE-DRIVE against the same rows and the same Stripe
  // key, exactly as the cart arm re-drives a same-key claim, not a second checkout.
  if (!plan.alreadyClaimed) {
    const claimed = await claimQuoteBornBooking({
      bookingId: plan.bookingId,
      actorUserId: userId,
      travelerServiceFee: plan.travelerServiceFee,
      balanceDueAt: plan.balanceDueAt,
    });
    if (!claimed) {
      // The atomic conditional matched zero rows: a concurrent charge for this same booking took
      // the claim between the read above and this statement. Exactly one of them reaches Stripe.
      return res.status(409).json({
        success: false,
        error: "quote_charge_in_progress",
        code: "quote_charge_in_progress",
        message: "A payment for this booking has already been started. Reload and complete that one.",
        retryable: true,
      });
    }
  }

  return await authorizeAndPromote(res, {
    userId,
    // §15 layer (a): the key is derived from the BOOKING, so a retry rebuilds it verbatim and
    // Stripe returns the SAME PaymentIntent. Pinned in the K1 key-template set.
    checkoutKey: plan.idempotencyKey,
    bookings: [{ booking: { id: plan.bookingId } }],
    subtotal: plan.subtotal,
    // DISCLOSED, never charged (A3): platform_fee is the provider's withheld share.
    platformFee: plan.platformFee,
    // A quote-born row sells no booking-concierge line (see quote-charge.service.ts's header).
    conciergeFee: 0,
    // Present only when the accept rail pinned a deposit split — the amount due NOW, read off the
    // row, never re-derived from a listing whose config may have moved since (§13).
    ...(plan.chargeAmount != null ? { chargeAmount: plan.chargeAmount } : {}),
    // Ledger `2026-09-19-quote-born-traveler-fee`: the SAME ruled traveler service fee every other
    // service booking carries — resolved by `resolveQuoteCharge` and stamped by the claim above.
    // `travelerFeeTotal` folds it into the Stripe amount (the composition `authorizeAndPromote`
    // already runs for the cart); `travelerServiceFeeDisclosure` echoes the rich snapshot in the
    // response so the quotes panel can show it before the traveler completes the Payment Element.
    travelerFeeTotal: plan.travelerServiceFee.charged,
    travelerServiceFeeDisclosure: plan.travelerServiceFee,
    quoteBorn: true,
    useSavedCard: parsed.data.useSavedCard === true,
  });
}

/** Itemized charge for a claim the server already holds. Surcharge is inside `total_amount`. */
function claimChargeDisclosure(rows: Array<{
  totalAmount: string;
  platformFee: string | null;
  depositAmount: string | null;
  travelerFeeCharged: string | null;
  travelerChargeConciergeFee: string | null;
}>): {
  subtotal: string;
  platformFee: string;
  conciergeFee: string;
  travelSurcharge: string;
  travelerFee: string;
  total: string;
} {
  let subtotal = 0;
  let platformFee = 0;
  let conciergeFee = 0;
  let travelerFee = 0;
  let charge = 0;
  for (const r of rows) {
    subtotal += parseFloat(r.totalAmount || "0");
    platformFee += parseFloat(r.platformFee || "0");
    conciergeFee += parseFloat(r.travelerChargeConciergeFee || "0");
    const fee = parseFloat(r.travelerFeeCharged || "0");
    travelerFee += fee;
    const line =
      r.depositAmount != null
        ? parseFloat(r.depositAmount)
        : travelerChargeForRow({
            totalAmount: r.totalAmount,
            platformFee: r.platformFee,
            conciergeFeeSnapshot: r.travelerChargeConciergeFee,
          }).amount;
    charge += line + fee;
  }
  const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
  return {
    subtotal: money(subtotal),
    platformFee: money(platformFee),
    conciergeFee: money(conciergeFee),
    travelSurcharge: "0.00",
    travelerFee: money(travelerFee),
    total: money(charge),
  };
}

router.post("/api/checkout", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      // P-1s (ledger `2026-11-02-p1s-waitlist-purchase-gate`): in traveler waitlist mode nobody but an admin or a
      // QA-domain account buys — refused before any read or Stripe call.
      const waitlistGate = await waitlistPurchaseDecisionFor(userId);
      if (!waitlistGate.allowed) {
        return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
      }

      // ── THE QUOTE-BORN ARM (ledger `2026-09-18-quote-born-charge`) ──────────────────────────
      // Taken on the PRESENCE of the key, before the cart arm's own `idempotencyKey` requirement:
      // the two bodies are disjoint by `.strict()`, and a quote charge derives its key from the
      // booking rather than taking one from the client.
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, "quoteBookingId")) {
        return await chargeQuoteBornBooking(req, res, userId);
      }

      // R149 (ledger `2026-09-27-checkout-stamp-from-line-trip`): the body `tripId` is NOT read.
      // Each booking is stamped from its OWN line's `cart_items.trip_id`, owner-verified below; R148
      // already stopped the body `tripId` from granting a fee waiver, and this stops it choosing
      // which plan a booking belongs to (it re-stamped every booking of a mixed-trip cart).
      const { notes, idempotencyKey } = req.body;

      // ── Idempotency guard (DB level) ────────────────────────────────────────
      // §15: the key is REQUIRED. Previously the dedup only ran `if (idempotencyKey)`,
      // so a client that omitted it bypassed dedup entirely — a retry/double-click could
      // create duplicate bookings + Stripe charges. The real client always sends a UUID
      // (cart.tsx, generated once per mount so it is stable across retries), so requiring
      // it only blocks the replay-bypass path. Trimmed + length-capped: a whitespace-only
      // key is as good as no key, and an unbounded string would be stamped onto every row.
      const checkoutKey =
        typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
      if (!checkoutKey || checkoutKey.length > 200) {
        return res.status(400).json({
          success: false,
          error: "idempotencyKey is required",
        });
      }
      // ── Prior-claim resolution (ruling 38) ──────────────────────────────────────────────
      // §15 requires that a retry produce "the SAME single effect". The old code answered every
      // prior key with a bare `{duplicate:true}` carrying no clientSecret — which the cart page
      // rendered as "Booking created!" and redirected to /bookings, telling the traveler a
      // checkout with NO PaymentIntent behind it had succeeded. A prior claim has three states
      // and they are NOT the same answer:
      //
      //   • AUTHORIZED (stripe_payment_intent_id set) — the earlier attempt got a PaymentIntent.
      //     Hand the SAME one back: one claim, one PI, one charge.
      //   • PROVISIONAL (payment_pending + PI id NULL) — the earlier attempt claimed the key but
      //     never reached an authorization. RE-DRIVE it below against the SAME rows and the SAME
      //     Stripe key. Nothing irreversible was committed, so the cart is still intact and this
      //     is a genuine continuation, not a second checkout.
      //   • SPENT (confirmed / failed / expired by the TTL sweep) — report it honestly.
      //
      // Still only a fast path, never the concurrency guard: two simultaneous requests both read
      // "not found". The guard remains the atomic claim at the first booking insert, protected by
      // the unique partial index on service_bookings.idempotency_key (migration 096, re-asserted
      // by 155, DECLARED in shared/schema.ts so the deploy push maintains it).
      const priorClaim = await findPriorClaim(userId, checkoutKey);
      if (priorClaim.length > 0) {
        // R162 (ledger `2026-09-27-failed-is-final`): only a claim the promotion could still confirm
        // gets its PaymentIntent back. A `failed` (or expired/cancelled/refunded) row's intent is dead
        // to us — handing it back is how a card form re-confirms a payment its booking can never
        // receive — so such a key falls through to "spent" below.
        const { isTerminalUnpromotable } = await import("../services/checkout-claim.service");
        const authorized = priorClaim.find((r) => r.stripePaymentIntentId && !isTerminalUnpromotable(r.status));
        if (authorized) {
          const { stripePaymentService } = await import("../services/stripe-payment.service");
          const pi = await stripePaymentService
            .getPaymentIntentClientSecret(authorized.stripePaymentIntentId!)
            .catch(() => null);
          console.info(`[checkout] idempotencyKey=${checkoutKey} already authorized — returning the same PaymentIntent`);
          const disclosed = priorClaim.filter(
            (r) => r.stripePaymentIntentId === authorized.stripePaymentIntentId,
          );
          return res.status(200).json({
            success: true,
            duplicate: true,
            bookings: priorClaim.map((r) => ({ booking: { id: r.id } })),
            ...(pi ? { paymentIntent: pi } : {}),
            ...claimChargeDisclosure(disclosed.length > 0 ? disclosed : priorClaim),
            note: "This checkout was already authorized — completing the existing payment.",
          });
        }
        const provisional = priorClaim.filter(
          (r) => r.status === "payment_pending" && !r.stripePaymentIntentId,
        );
        if (provisional.length === priorClaim.length) {
          // Re-drive. The charge total is recomputed from the CLAIMED ROWS, not from the client
          // and not from a re-priced cart (§14): every row's totalAmount/platformFee was derived
          // from the catalog + fee_bands when the claim was written, so this cannot drift.
          console.info(`[checkout] idempotencyKey=${checkoutKey} has an unauthorized claim — re-driving authorization`);
          // Lane 7 (ruling 72): a re-drive charges the SAME amount the first attempt would have —
          // the per-row deposit for a deposit line, the full line otherwise — read from the claimed
          // rows, never recomputed from a re-priced cart (§14). No deposit rows ⇒ chargeAmount
          // equals the full total, so this is byte-identical to the pre-deposit re-drive (§13).
          const redriveAnyDeposit = provisional.some((r) => r.depositAmount != null);
          // Ruling 2026-09-02: the traveler fee is in booking_details, not total_amount, so it is
          // reconstructed from each row's snapshot and — like the first attempt — folded into the
          // per-line amount-due-now (it rode the deposit charge). Passing the sum via travelerFeeTotal
          // keeps a NON-deposit re-drive's fullTotal correct too. Either way the re-drive charges the
          // SAME amount the first attempt would have (§14, no divergence).
          const redriveTravelerFeeTotal = provisional.reduce(
            (s, r) => s + parseFloat(r.travelerFeeCharged || "0"),
            0,
          );
          // Ledger 2026-09-08-cart-fee-line: a non-deposit line's charge is read back through the
          // ONE `travelerChargeForRow`, so the re-drive charges exactly what the first attempt
          // would have — including for a row claimed BEFORE this change, which that helper reads
          // the pre-A3 way from its own absent snapshot rather than re-pricing it (§13/§14).
          const redriveChargeNow = provisional.reduce(
            (s, r) =>
              s +
              (r.depositAmount != null
                ? parseFloat(r.depositAmount)
                : travelerChargeForRow({
                    totalAmount: r.totalAmount,
                    platformFee: r.platformFee,
                    conciergeFeeSnapshot: r.travelerChargeConciergeFee,
                  }).amount) +
              parseFloat(r.travelerFeeCharged || "0"),
            0,
          );
          // The re-drive's own subtotal/concierge terms. `subtotal` is Σ total_amount (each row
          // already folds its surcharge in, which is why no surchargeTotal is passed); `conciergeFee`
          // is Σ the row's own snapshot, replacing the old empty-concierge note that only held
          // while the whole platform_fee rode the charge. `platformFee` is still passed because the
          // response DISCLOSES it — it is no longer a term of the total.
          const redriveConciergeFee = provisional.reduce(
            (s, r) => s + parseFloat(r.travelerChargeConciergeFee || "0"),
            0,
          );
          return await authorizeAndPromote(res, {
            userId,
            checkoutKey,
            bookings: provisional.map((r) => ({ booking: { id: r.id } })),
            subtotal: provisional.reduce((s, r) => s + parseFloat(r.totalAmount || "0"), 0),
            platformFee: provisional.reduce((s, r) => s + parseFloat(r.platformFee || "0"), 0),
            conciergeFee: Math.round(redriveConciergeFee * 100) / 100,
            travelerFeeTotal: Math.round(redriveTravelerFeeTotal * 100) / 100,
            ...(redriveAnyDeposit ? { chargeAmount: Math.round(redriveChargeNow * 100) / 100 } : {}),
            redriven: true,
            useSavedCard: req.body?.useSavedCard === true,
            savedPaymentMethodId:
              typeof req.body?.savedPaymentMethodId === "string" ? req.body.savedPaymentMethodId : undefined,
          });
        }
        // Mixed or terminal — the key is spent. Never a false success.
        console.info(`[checkout] idempotencyKey=${checkoutKey} is spent (statuses: ${priorClaim.map((r) => r.status).join(",")})`);
        return res.status(409).json({
          success: false,
          error: "checkout_key_spent",
          message:
            "This checkout has already been completed or has expired. Please start a new checkout.",
        });
      }

      // ── S4 acquisition attribution — vocabulary direct | link | cross_sell, DERIVED
      // SERVER-SIDE. 'link' is granted only when the client-captured ?ref= resolves to a real
      // short_links.code (migration 139) — a client cannot claim 'link' by assertion. Analytics
      // dimension only: never read into any fee/amount/payout decision.
      let acquisitionSource: "direct" | "link" | "cross_sell" = "direct";
      let acquisitionRef: string | null = null;
      const refCandidate =
        typeof req.body.ref === "string" ? req.body.ref.trim().toLowerCase() : "";
      if (refCandidate && refCandidate.length <= 12) {
        const [link] = await db
          .select({ code: shortLinks.code })
          .from(shortLinks)
          .where(eq(shortLinks.code, refCandidate))
          .limit(1);
        if (link) {
          acquisitionSource = "link";
          acquisitionRef = link.code;
        }
      }
      if (acquisitionSource === "direct" && req.body.source === "cross_sell") {
        acquisitionSource = "cross_sell";
      }

      // Get cart items
      const cartData = await storage.getCartItems(userId);

      if (cartData.length === 0) {
        return res.status(400).json({ message: "Cart is empty" });
      }

      // ── R149: EVERY LINE'S PLAN IS THE SESSION USER'S, OR NOTHING IS WRITTEN ─────────────────
      // (ledger `2026-09-27-checkout-stamp-from-line-trip`; §14 — the plan a booking attaches to is
      // an identity, and it comes from the server-side row, never the body.) The ONE ownership read
      // R148's waiver already uses (`resolveOwnedLineTripIds`, §18 rule 1): each distinct plan once.
      // Refused HERE, in the pre-flight block, BEFORE any slot claim, booking row or Stripe call
      // (§15b). A lookup that threw proves nothing, so it is refused too (503) rather than stamped on
      // a guess. A line with NO plan is not refused: it produces a booking with no plan (§13).
      const lineTrips = await resolveOwnedLineTripIds(userId, cartData as any[]);
      if (lineTrips.notOwned.size > 0) {
        return res.status(409).json({
          message: "line_trip_not_owned",
          reason: "line_trip_not_owned",
          detail: "A cart item belongs to a plan that is not yours. Remove it from your cart, then check out.",
          cartItemIds: (cartData as any[])
            .filter((i) => typeof i.tripId === "string" && lineTrips.notOwned.has(i.tripId))
            .map((i) => i.id),
        });
      }
      if (lineTrips.failed.size > 0) {
        return res.status(503).json({
          message: "line_trip_unverified",
          reason: "line_trip_unverified",
          detail: "We couldn't confirm the plan for an item in your cart. Please try again.",
        });
      }

      // ── Gap #18 (Gate G5): an archived listing is unbookable — "nobody can book it again" ──
      // Public surfaces already hide archived rows (they filter status='active'), but a line
      // added to a cart BEFORE the archive would still reach here. Refuse it before any slot
      // claim / booking row / Stripe call (the bundle/room re-verify posture below). Narrowly
      // scoped to 'archived': paused/unapproved mid-cart behavior is unchanged by this lane.
      for (const item of cartData) {
        if (item.service?.status === "archived") {
          return res.status(409).json({
            message: "service_unavailable",
            detail: `"${item.service.serviceName}" is no longer available — the provider has archived it.`,
          });
        }
      }

      // -- A LINE THAT PUBLISHES NO PRICE IS NOT CHARGEABLE (ledger
      // `2026-09-13-cart-priceless-gap`; V-11's rule, the checkout rail) ------------------------
      // The add rails now refuse a priceless listing, but a row added BEFORE that landed, or a
      // listing whose seller unpublished its price after the add, still reaches here -- and
      // there was NOTHING between such a line and the Stripe call. `resolveItemBaseAmount` reads
      // `parseFloat(service.price || "0")`, so the line priced at 0 and the request went all the
      // way to `createPaymentIntent`, where only Stripe's own minimum-amount rule stood in the
      // way. The platform must not rely on Stripe to enforce its own pricing rule.
      //
      // Refused HERE, in the same pre-flight block as its archived-listing sibling and for the
      // same reason -- before any slot claim, any booking row and any Stripe call -- so nothing
      // is claimed and nothing needs unwinding (s15b: the CLAIM is not the COMMITMENT). The
      // predicate is `hasPublishedPrice` and the reason is `PRICELESS_LISTING_REFUSAL.reason`,
      // both shared with the add rails and with `POST /api/bookings`; ruling 9's row 11 is the
      // author of the rule and is not restated. s14/s15 are untouched: no amount moved, no
      // idempotency key, claim or stamp changed, and a correctly-priced cart is byte-identical.
      for (const item of cartData) {
        if (item.service && !hasPublishedPrice(item.service.price)) {
          return res.status(409).json({
            message: PRICELESS_LISTING_REFUSAL.message,
            reason: PRICELESS_LISTING_REFUSAL.reason,
            detail: `"${item.service.serviceName}" publishes no price, so it cannot be bought here — remove it from your cart and request a quote instead.`,
          });
        }
      }

      // -- A LISTING THAT IS NOT ON SALE IS NOT CHARGED OFF THE CART (live QA, Dec 12 2026) -----
      // The bundle re-verify below already refuses a COMPONENT that is not approved+active ("F2: no
      // unapproved service hides inside a sellable bundle"), and the archived gate above states the
      // remainder of the gap in its own words: "paused/unapproved mid-cart behavior is unchanged by
      // this lane." This is that leftover. Nothing on this rail asked about `approval_status`, so a
      // listing whose own detail page answers 404 was carted at 201, charged at 201 and minted a
      // booking with a real PaymentIntent -- a top-level line doing what a component could not.
      //
      // ONE predicate (`listingIsSellable`), shared with the cart add rail, and the same sentence
      // (`UNSELLABLE_LISTING_REFUSAL`) so the two rails do not refuse in two voices. Placed in this
      // pre-flight block with its archived and priceless siblings: BEFORE any slot claim, booking
      // row or Stripe call (s15b), so nothing is claimed and nothing unwinds. s14/s15 untouched: no
      // amount, key, claim or stamp moved, and a cart of on-sale listings is byte-identical.
      //
      // The archived check above stays as it is: it names the archive to the traveler, which is a
      // fact the provider published, while this one deliberately does not say which column failed.
      for (const item of cartData) {
        if (item.service && !listingIsSellable(item.service)) {
          return res.status(409).json({
            message: UNSELLABLE_LISTING_REFUSAL.message,
            reason: UNSELLABLE_LISTING_REFUSAL.reason,
            detail: `"${item.service.serviceName}" is not on sale, so it cannot be bought here. Remove it from your cart.`,
          });
        }
      }

      // -- A LISTING THE SELLER MUST ACCEPT IS NEVER CHARGED OFF THE CART (ledger
      // `2026-09-25-checkout-request-mode`) ------------------------------------------------------
      // Until this, nothing on this rail read the booking mode. A `request`-mode listing (ruling
      // 75's `resolveBookingMode` — an UNSET mode on an owner with no instant flag is `request`,
      // the platform's safe default: the traveler asks, the seller accepts, and no money moves
      // without an acceptance) or a `custom_quote` listing (LD 49: priced by an issued quote,
      // never by the listing) was claimed, slotted and charged at LIST PRICE here, and promotion
      // then confirmed it with no acceptance from anyone. The provider-ACCEPTED commitment for
      // such a listing is the quote rail, whose charge is this route's own `quoteBookingId` arm
      // above — never a cart line — so the cart line itself is what is refused.
      //
      // ONE predicate (`requestOnlyListingRefusals`, which CALLS `resolveBookingMode` and restates
      // nothing — s18 rule 1), shared with both add rails, the LD 39 projection and the two cart
      // reads. Placed in this pre-flight block with its archived/priceless siblings: BEFORE any
      // slot claim, booking row or Stripe call (s15b), so nothing is claimed and nothing unwinds.
      // s14/s15 untouched: no amount, key, claim or stamp moved, and an instant cart is unchanged.
      {
        const requestOnly = await requestOnlyListingRefusals(cartData.map((i) => i.service ?? null));
        for (const item of cartData) {
          const refusal = item.service ? requestOnly.get(item.service.id) : undefined;
          if (!refusal) continue;
          return res.status(409).json(requestOnlyRefusalBody(refusal, item.service!));
        }
      }

      // -- RULING 11's PRECONDITION: PLAN WORK NEEDS A PLAN (ledger `2026-09-08-rulings-11-12`;
      // lane `2026-09-15-plan-work-one-rail`) ---------------------------------------------------
      // A planning-tier listing bought here GRANTS the seller write access to the traveler's plan
      // at the authorization stamp (`grantPlanWorkAdvisorAccess`, inside `stampAuthorization`'s own
      // transaction). LD 32 is the reason it cannot be sold without one: no expert touchpoint
      // exists without a slip, and `trip_expert_advisors.trip_id` is NOT NULL, so a plan-work line
      // with no trip is a purchase that can never deliver what it sold.
      //
      // The buy-side resolver does NOT refuse this today -- `resolveBuyAction` deliberately leaves
      // the `plan_work` class unconsulted (ruling 9's own note), and a guest's add lands in the
      // guest cart with no trip at all -- so the refusal belongs here, in the same pre-flight block
      // as its archived-listing and priceless-listing siblings: BEFORE any slot claim, any booking
      // row and any Stripe call (s15b -- the CLAIM is not the COMMITMENT). Never at promotion,
      // which is after money has moved.
      //
      // The class is `impactClassFor`'s, read through the SHARED `loadOfferingListingInput`
      // (s18 rule 1); the LIVE listing is the right thing to read at the claim, because that is
      // what the traveler is buying right now and no snapshot exists yet. The check runs ONLY for a
      // line that resolves to no trip, so a normal cart pays for no extra queries. s13: a listing
      // whose class cannot be derived is NOT plan work and is not refused.
      for (const item of cartData) {
        // R149: the line's OWN plan (owner-verified above), never the body `tripId`.
        if ((item as any).tripId) continue;
        if (!(await isPlanWorkListing(item.serviceId))) continue;
        return res.status(409).json({
          message: PLAN_WORK_NEEDS_PLAN_REFUSAL.message,
          reason: PLAN_WORK_NEEDS_PLAN_REFUSAL.reason,
          detail: `"${item.service?.serviceName ?? "This listing"}" is plan work, which is done inside a plan. Pick or start a plan, then check out.`,
        });
      }

      // ── §17 bundles (migration 151): re-verify + snapshot BEFORE any write ──────────
      // For each bundle in the cart, every component must STILL be approved+active
      // (F2: no unapproved service hides inside a sellable bundle) — 409 before any
      // slot claim / booking row / Stripe call otherwise. The component list is
      // snapshot into bookingDetails below (contents locked at purchase — the
      // ready-made snapshot posture). No-op for non-bundle services.
      //
      // D-33 (ledger `2026-09-16-d32-d35-bundle-components`): the snapshot carries each component's
      // PRICE AS IT WAS AT PURCHASE, in integer cents, SERVER-DERIVED from the catalog row in this
      // same SELECT (§14 — no request body is read here, and no rate touches it). It is the price a
      // component refund and a partial mint are later PRO-RATED over; reading the listing's price
      // at THAT time instead would let a seller's repricing move money on a sale already made. A
      // catalog price that does not parse is NOT CAPTURED (the key is omitted, §13) — never 0.
      // `storage.createServiceBooking` births one `booking_component_states` row per entry from it.
      const bundleSnapshots = new Map<string, Array<{ id: string; serviceName: string; priceCents?: number }>>();
      for (const item of cartData) {
        if (item.service?.productShape !== "bundle" || bundleSnapshots.has(item.service.id)) continue;
        const components = await db
          .select({
            id: providerServices.id,
            serviceName: providerServices.serviceName,
            price: providerServices.price,
            approvalStatus: providerServices.approvalStatus,
            status: providerServices.status,
          })
          .from(bundleComponents)
          .innerJoin(providerServices, eq(bundleComponents.componentServiceId, providerServices.id))
          .where(eq(bundleComponents.bundleServiceId, item.service.id))
          .orderBy(asc(bundleComponents.position));
        if (
          components.length === 0 ||
          components.some((c) => c.approvalStatus !== "approved" || c.status !== "active")
        ) {
          return res.status(409).json({ message: "bundle_component_unavailable" });
        }
        bundleSnapshots.set(
          item.service.id,
          components.map((c) => {
            const cents = Math.round(parseFloat(String(c.price ?? "")) * 100);
            return {
              id: c.id,
              serviceName: c.serviceName,
              ...(Number.isInteger(cents) && cents >= 0 ? { priceCents: cents } : {}),
            };
          }),
        );
      }

      // ── §17 property rooms: re-verify room + parent property BEFORE any claim/write ────
      // Same F2 posture as the bundle snapshot above — approval can change between add-to-cart
      // and checkout, so both the room AND its parent property must STILL be approved+active
      // here (409 otherwise). Keyed by cart item id (not serviceId — a service can appear in
      // exactly one cart row per the addToCart dedup, but item.id is the unambiguous key used
      // by every downstream loop below).
      const roomStays = new Map<
        string,
        {
          checkIn: string;
          checkOut: string;
          nights: number;
          propertyId: string;
          propertyName: string;
          roomName: string;
          nightlyRate: number;
          firstNightSlotId?: string;
          // RELEASE-ALL-NIGHTS hotfix (§18b-class): every night's claimed slot id, not just the
          // first — persisted onto the booking below so every release path (voidClaim,
          // refundServiceBooking, updateServiceBookingStatus) can give back the WHOLE stay, not
          // only the one night `slotId` represents.
          allNightSlotIds?: string[];
        }
      >();
      for (const item of cartData) {
        if (item.service?.pricingUnit !== "per_night") continue;
        const stay = getRoomNights(item);
        if (!stay) {
          return res.status(400).json({
            message: `Missing or invalid check-in/check-out dates for "${item.service?.serviceName ?? "a room"}"`,
          });
        }
        const room = item.service;
        if (room.approvalStatus !== "approved" || room.status !== "active") {
          return res.status(409).json({ message: "property_unavailable", detail: `"${room.serviceName}" is no longer available.` });
        }
        if (!room.parentServiceId) {
          return res.status(409).json({ message: "property_unavailable", detail: `"${room.serviceName}" is not attached to a property.` });
        }
        const [property] = await db.select().from(providerServices).where(eq(providerServices.id, room.parentServiceId));
        if (!property || property.approvalStatus !== "approved" || property.status !== "active") {
          return res.status(409).json({ message: "property_unavailable", detail: `The property for "${room.serviceName}" is no longer available.` });
        }
        roomStays.set(item.id, {
          ...stay,
          propertyId: property.id,
          propertyName: property.serviceName,
          roomName: room.serviceName,
          nightlyRate: parseFloat(room.price || "0"),
        });
      }

      // ── B1 (ruling 81): resolve travel surcharges ONCE, and refuse an out-of-range pickup BEFORE
      // any slot claim or Stripe call ─────────────────────────────────────────────────────────────
      // The surcharge for each line is SERVER-DERIVED (§14) from the listing's mode + config × the
      // traveler's CONFIRMED pickup (cart_items.pickup_location) — never off req.body. This one map
      // is read by both the quote loop and the charge loop below, so the amount quoted and the amount
      // charged cannot disagree (the one-resolver discipline). A confirmed pickup beyond the listing's
      // outer bound (surcharge_max_km, or — for zones — the largest ring) makes the booking
      // INELIGIBLE: refuse here, before any capacity is claimed or anything is charged.
      const surchargeByItemId = await resolveCartSurcharges(cartData);
      for (const item of cartData) {
        const sc = surchargeByItemId.get(item.id);
        if (sc && !sc.eligible) {
          return res.status(400).json({
            success: false,
            error: "pickup_out_of_range",
            serviceId: item.serviceId,
            serviceName: item.service?.serviceName,
            message: `"${item.service?.serviceName ?? "This service"}" doesn't travel that far — your pickup location is outside its coverage. Choose a closer pickup or a different service.`,
          });
        }
      }

      // ── T2 (ruling 62/64/83): D7 booking-ELIGIBILITY gates — refuse an ineligible request BEFORE
      // any slot claim or Stripe call (the B1 pickup_out_of_range placement above). ─────────────────
      // Each gate reads the LISTING's own D7 config (migration 195) + this booking line's own inputs
      // (cart_items.party_size, cart_items.scheduled_date — the latter server-derived from the slot at
      // add-to-cart) — SERVER-SIDE, never off req.body (§14: no amount/rate here, this is pure
      // validation). §13: an UNSET listing field is NO constraint (the provider never specified), so
      // that gate does not apply; an ABSENT booking input skips the gate that needs it — we never
      // fabricate a bound or a party count. No capacity is claimed and nothing is charged on refusal.
      // Room stays (per_night) are date-RANGE bookings, not point-in-time starts — the start-window /
      // lead-time gates key on a single scheduled instant, so their scheduled_date drives these the
      // same as any other line (a room carries none ⇒ time gates skip; party size still applies).
      const refuseMessages: Record<string, string> = {
        party_size_out_of_range: "party size out of range",
        outside_start_window: "requested start is outside this service's booking window",
        insufficient_lead_time: "requested start does not meet this service's lead-time notice",
      };
      for (const item of cartData) {
        if (!item.service) continue;
        const elig = resolveBookingEligibility(item.service as any, {
          partySize: (item as any).partySize ?? null,
          scheduledDate: (item as any).scheduledDate ?? null,
        });
        if (!elig.eligible) {
          return res.status(400).json({
            success: false,
            error: elig.reason,
            serviceId: item.serviceId,
            serviceName: item.service?.serviceName,
            message: elig.detail ?? refuseMessages[elig.reason!] ?? "This booking request is not eligible for this service.",
          });
        }
      }

      // ── C3 (§15): ATOMIC slot claims BEFORE any booking row or Stripe call ─────────────
      // Each slot-bound item claims capacity via storage.bookSlot (conditional UPDATE ...
      // WHERE booked_count < capacity RETURNING — the DB row transition IS the concurrency
      // guard). If ANY item's slot just filled, release the slots already claimed in this
      // request (compensation) and abort with 409 slot_unavailable — no bookings created,
      // nothing charged. Claims that succeed stay claimed while the booking completes; if
      // payment later fails the booking sits payment_pending and the slot stays held.
      //
      // STALE COMMENT CLOSED (QA-2 lane, ledger 96, Finding C — INVESTIGATED, not re-filed):
      // this used to say "release on abandoned/refunded bookings is a filed follow-up". Both
      // halves are landed and covered elsewhere, so nothing here needed building:
      //   • ABANDONED (payment never authorized/paid) — the §15b TTL sweep's voidClaim
      //     (checkout-claim.service.ts) already releases the slot atomically with the void.
      //   • REFUNDED (a paid, slot-bound booking) — stripe-payment.service.ts's
      //     refundServiceBooking already calls storage.releaseSlot after the refund succeeds.
      // The GAP the audit actually found was a THIRD case neither of those covers: a paid,
      // slot-bound booking cancelled with NO refund due (a non-refundable cancellation policy, or
      // an owner decline whose Stripe lookup could not confirm payment) — that path calls
      // storage.updateServiceBookingStatus directly and never touched the slot. FIXED there: the
      // canonical writer now releases the slot atomically on the booking's FIRST transition into
      // cancelled/refunded (see its docblock) — one fix, in the one writer, not a second reclaim
      // rail beside this claim machine (§18c).
      //
      // §17 room stays claim MULTIPLE nights (one slot per date) instead of a single itemSlotId
      // — all-or-nothing for the stay itself, released into the SAME claimedSlotIds compensation
      // list so a later item's failure also unwinds every night already claimed by this one.
      // Vacation-mode pre-flight (§06b ruling): a blocked item never reaches the DB claim.
      // Demand valve, not a money invariant — a race that slips past books normally (documented
      // in checkout-claim.service.ts beside the guard).
      try {
        const checkedOwners = new Set<string>();
        for (const item of cartData) {
          const sid = item.service?.id ?? item.serviceId;
          if (sid && !checkedOwners.has(sid)) {
            checkedOwners.add(sid);
            await assertServiceOwnerNotAway(sid);
          }
        }
      } catch (err) {
        // L2-1: a suspended owner is refused with its own code. The traveler is told the listing is
        // unavailable and never that the owner was suspended, which is the owner's business.
        if (err instanceof ProviderSuspendedError) {
          return res.status(409).json({ message: "listing_unavailable", detail: ACCOUNT_STANDING_COPY.listingUnavailable });
        }
        if (err instanceof ProviderAwayError) {
          return res.status(409).json({ message: "provider_away", detail: err.message });
        }
        throw err;
      }

      // V-26 (ledger `2026-09-15-v26-slot-units`): a claim now carries the LINE'S OWN UNIT COUNT,
      // so the compensation list has to remember how many units each claim took — releasing 1 for
      // a 3-unit claim would leak two seats of the provider's capacity on every aborted checkout.
      // The id list is kept alongside (unchanged) because it is what gets stamped on the row.
      const claimedSlotIds: string[] = [];
      const claimedSlots: Array<{ id: string; units: number }> = [];
      const releaseClaimed = async (claims: Array<{ id: string; units: number }>) => {
        for (const claim of claims) {
          await storage.releaseSlot(claim.id, claim.units).catch((e: any) =>
            console.error(`[checkout] slot compensation release failed for ${claim.id}:`, e));
        }
      };
      for (const item of cartData) {
        const stay = roomStays.get(item.id);
        if (stay) {
          const nightDates = nightDatesBetween(stay.checkIn, stay.checkOut);
          const nightSlots = await db
            .select({ id: vendorAvailabilitySlots.id, date: vendorAvailabilitySlots.date })
            .from(vendorAvailabilitySlots)
            .where(and(eq(vendorAvailabilitySlots.serviceId, item.serviceId!), inArray(vendorAvailabilitySlots.date, nightDates)));
          const slotIdByDate = new Map(nightSlots.map((s) => [String(s.date), s.id]));
          const unpublished = nightDates.filter((d) => !slotIdByDate.has(d));
          if (unpublished.length > 0) {
            await releaseClaimed(claimedSlots);
            return res.status(409).json({
              success: false,
              error: "nights_unavailable",
              message: `"${stay.roomName}" isn't available for ${unpublished.join(", ")}. Please pick different dates.`,
            });
          }
          const claimedThisStay: string[] = [];
          let nightFailed = false;
          for (const d of nightDates) {
            // V-26: a stay claims ONE unit of each NIGHT'S slot — the room itself, once per date.
            // Its unit count is not the multiplier here: D-14 pins a stay's `quantity` to 1 and
            // the CHARGE is nights x the nightly rate (`resolveItemBaseAmount`'s stay branch),
            // so the line's count would double-count the nights it is already spread across.
            // Passed as a literal, not as `resolveItemUnitCount(item)`, precisely so a legacy
            // row still carrying `quantity: 3` (D-14's V10 — nothing rewrites those) cannot claim
            // three rooms a night.
            const claimed = await storage.bookSlot(slotIdByDate.get(d)!, 1);
            if (!claimed) { nightFailed = true; break; }
            claimedThisStay.push(claimed.id);
          }
          if (nightFailed) {
            await releaseClaimed([...claimedThisStay.map((id) => ({ id, units: 1 })), ...claimedSlots]);
            return res.status(409).json({
              success: false,
              error: "nights_unavailable",
              message: `"${stay.roomName}" was just booked for one of ${stay.checkIn}–${stay.checkOut}. Please pick different dates.`,
            });
          }
          claimedSlotIds.push(...claimedThisStay);
          claimedSlots.push(...claimedThisStay.map((id) => ({ id, units: 1 })));
          // RELEASE-ALL-NIGHTS hotfix: keep BOTH the first-night representative id (unchanged,
          // still what `slotId` gets stamped with below) AND the full per-night list, so the
          // booking row can carry the complete claim (bookingDetails.claimedSlotIds below).
          roomStays.set(item.id, { ...stay, firstNightSlotId: claimedThisStay[0], allNightSlotIds: claimedThisStay });
          continue;
        }

        const itemSlotId = (item as any).slotId as string | null | undefined;
        if (!itemSlotId || !item.service) continue;
        // V-26: the claim takes the LINE'S OWN UNIT COUNT — the ONE number `resolveItemBaseAmount`
        // multiplies the rate by (§18 rule 1), read from the same `resolveItemUnitCount` so the
        // traveler cannot be charged for three seats while the provider's calendar is debited one.
        // REFUSED, NEVER CLAMPED (§13): a 3-unit line against 2 remaining seats returns undefined
        // from the single statement that IS the guard (§15/C3), and lands in the 409 below.
        const itemUnits = resolveItemUnitCount(item);
        const claimed = await storage.bookSlot(itemSlotId, itemUnits);
        if (!claimed) {
          await releaseClaimed(claimedSlots);
          return res.status(409).json({
            success: false,
            error: "slot_unavailable",
            serviceId: item.serviceId,
            serviceName: item.service?.serviceName,
            message: `The time slot for "${item.service?.serviceName ?? "an item"}" was just booked. Please pick another time.`,
          });
        }
        claimedSlotIds.push(itemSlotId);
        claimedSlots.push({ id: itemSlotId, units: itemUnits });
      }

      // S11 (§14, ledger row 107): ONE preload+resolve pass for every stay line's per-night rate,
      // read AFTER the slot claim above so the queried rows are the exact nights just claimed.
      // Every subsequent resolveItemBaseAmount call in this handler (the rails pre-pass, the
      // quote loop, the charge loop) threads this SAME map — so the amount quoted and the amount
      // charged, within this one request, can never disagree.
      const stayRatesByItemId = await resolveStayNightlyRates(cartData);

      // Preload category slugs once to avoid N+1 queries in the item loops below.
      // Maps serviceCategories.id (UUID) → booking_fee_configs category key.
      const distinctCatIds = Array.from(new Set(
        cartData.filter(i => i.service?.categoryId).map(i => i.service!.categoryId as string)
      ));
      const catSlugMap = new Map<string, string>(); // categoryId → fee-config slug
      if (distinctCatIds.length > 0) {
        const catRows = await storage.getServiceCategorySlugsByIds(distinctCatIds);
        for (const row of catRows) {
          catSlugMap.set(row.id, serviceCategorySlugToFeeCategory(row.slug));
        }
      }

      // Phase 3.4: which lines sell `booking_concierge`. Ledger `2026-09-12-offering-key-is-canonical`:
      // the listing's OWN key (migration 292) answers this, through the ONE resolver every money
      // surface calls — the per-site legacy-uuid → offering-key map this block used to build is
      // gone, and with it the chance of this quote and the charge loop below disagreeing about the
      // same cart (§18 rule 1). The legacy column itself is gone too (migration 296, ledger
      // `2026-09-15-offering-key-id-drop`), so the resolver now reaches no database at all. No rate
      // and no amount is decided there.
      const conciergeLines = await resolveBookingConciergeItems(
        cartData.map(i => i.service ?? null),
      );
      // Phase 3.4: Load the Booking Concierge facilitation fee RATE once.
      // expert_concierge_booking is rate_type='percent' since migration 066 (a
      // fraction, e.g. 0.05 = 5 % — NOT a dollar amount and NOT a split fraction).
      // Callers multiply by the item price: fee = itemPrice * rate.
      // This fee is added ON TOP of the normal 75/25 expert_standard split.
      // Money gate: if any cart item is booking_concierge, use the strict loader
      // which throws "Booking Concierge fee band not configured" if the band is
      // missing or zero — preventing a $0 charge on a misconfigured prod DB.
      const hasAnyBookingConciergeItem = conciergeLines.hasAny;
      const conciergeBookingRate = hasAnyBookingConciergeItem
        ? await requireConciergeBookingRate()
        : await getConciergeBookingRate();
      // Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`): the per-booking DOLLAR
      // cap and the expert's completion-time SPLIT, both loaded ONCE per checkout — same posture
      // as the rate above — and applied per line through the ONE pure resolver
      // `resolveConciergeBookingFee` (§18 rule 1), so the quote loop and the charge loop below can
      // never disagree about the cap.
      const conciergeBookingCap = await getConciergeBookingCap();
      const conciergeExpertShareRate = await resolveConciergeExpertShareRate();

      // ── D6 RAILS ATTRIBUTION (docs/DECISIONS.md ruling 61) ───────────────────────────────────
      // ONE pre-pass, consumed by BOTH loops below, so the amount QUOTED and the amount CLAIMED can
      // never disagree about attribution: the two loops already resolve rates twice, and this lane
      // deliberately does not add a third place where the decision could drift.
      //
      // §14/§18 — `req.body.ref` is an OPAQUE SELECTOR. It names a `short_links` row that the server
      // re-reads and re-authorizes against THIS traveler and THIS listing's owner; it can express
      // neither a rate nor an amount, and a forged one buys nothing. Every refusal (fabricated /
      // expired / wrong-provider / self-referral / non-provider lane) degrades to the incumbent full
      // rate, is recorded on the booking row, and can never fail the purchase.
      //
      // The rate itself is ONE call into the single resolver (`resolveProviderRate`, rulings 47/48)
      // made inside `resolveRailsForItem` — min(category band, rails) and the traveler-fee waiver
      // both stay in there. Nothing here computes a rate.
      //
      // The whole pre-pass is wrapped: rails is an OPTIONAL discount lane, so an attribution
      // failure of any kind leaves an empty map, every line prices at the incumbent full rate, and
      // the traveler still buys. It can never be the reason a checkout 500s.
      const railsByItemId = new Map<string, RailsItemResolution>();
      // Owner role, resolved ONCE per distinct owner and shared by the rails pre-pass, the 1C
      // direct pre-pass and both charge loops below — the loops used to re-query it per item per
      // loop, which is three chances for the same question to be answered differently.
      const ownerRoleById = new Map<string, string | null>();
      const ownerRoleOf = async (ownerId: string | null | undefined): Promise<string | null> => {
        if (!ownerId) return null;
        if (!ownerRoleById.has(ownerId)) {
          const [ownerRow] = await db
            .select({ role: users.role })
            .from(users)
            .where(eq(users.id, ownerId))
            .limit(1);
          ownerRoleById.set(ownerId, ownerRow?.role ?? null);
        }
        return ownerRoleById.get(ownerId) ?? null;
      };
      try {
        const railsValidation = await validateRailsRef({ ref: refCandidate, travelerUserId: userId });
        for (const item of cartData) {
          if (!item.service) continue;
          const ownerId = item.service.userId ?? null;
          await ownerRoleOf(ownerId);
          const railsResolution = await resolveRailsForItem({
            ref: refCandidate,
            travelerUserId: userId,
            serviceOwnerUserId: ownerId,
            ownerRole: ownerRoleById.get(ownerId ?? "") ?? null,
            categoryId: item.service.categoryId ?? null,
            itemSubtotal: resolveItemBaseAmount(item, stayRatesByItemId),
            preValidated: railsValidation,
          });
          railsByItemId.set(item.id, railsResolution);
          if (!railsResolution.attributed && railsResolution.reason) {
            logRailsRefusal({
              reason: railsResolution.reason,
              ref: railsResolution.ref,
              serviceId: item.service.id ?? item.serviceId,
              travelerUserId: userId,
            });
          }
        }
      } catch (railsErr: any) {
        railsByItemId.clear();
        console.error(
          `[checkout] rails attribution pre-pass failed — every line prices at the FULL rate:`,
          railsErr?.message ?? railsErr,
        );
      }

      // ── Trip Pass traveler-fee waiver (ruling 2026-08-29-trip-pass) ──────────────────────
      // Server-side entitlement check (the client never asserts coverage). Reuses the rails
      // waiver mechanism with basis 'trip_pass'; a line ALREADY waived by the provider link
      // keeps its rails waiver — one waiver per line, rails first. Best-effort: a failure
      // here means fees price at the full rate, never a guess.
      //
      // R148 (ledger `2026-09-27-trip-pass-waiver-per-line`, §14 SECURITY FIX): decided PER LINE
      // from the line's OWN `cart_items.trip_id`, owner-verified against the SESSION user, through
      // the ONE `resolveTripPassCoveredTripIds` (§18 rule 1 — `GET /api/cart`'s fee preview reads the
      // same basis). The body `tripId` NO LONGER grants any waiver: it was unverified, so a crafted
      // request naming someone else's Trip-Pass trip had its fee waived. A standalone line (no
      // trip_id) is never waived, by construction. R149: the body `tripId` is no longer read at all;
      // ownership comes from the SAME `lineTrips` read the stamp pre-flight above made.
      const tripPassWaiverByItemId = new Map<string, Record<string, unknown>>();
      try {
        const tripPassCoveredTripIds = await resolveTripPassCoveredTripIds(
          userId,
          cartData.filter((i: any) => i.service),
          undefined,
          lineTrips,
        );
        for (const item of cartData) {
          if (!item.service) continue;
          const rails = railsByItemId.get(item.id);
          if (rails?.travelerFeeWaiver) continue;
          if (!tripPassCoversLine(item, tripPassCoveredTripIds)) continue;
          const w = await resolveTripPassFeeWaiver(resolveItemBaseAmount(item, stayRatesByItemId));
          if (w) tripPassWaiverByItemId.set(item.id, w);
        }
      } catch (tpErr: any) {
        tripPassWaiverByItemId.clear();
        console.error(
          `[checkout] trip-pass waiver pre-pass failed — no waiver recorded:`,
          tpErr?.message ?? tpErr,
        );
      }

      // ── 1C DIRECT-LANE RATE (docs/DECISIONS.md ruling 69 disposition 6) ─────────────────────
      // The SECOND pre-pass, on the SAME shape and for the same reason as the rails one: the two
      // charge loops below resolve rates twice and two more surfaces quote the same cart, so the
      // attribution AND the band decision are each made ONCE here and read everywhere. The amount
      // quoted and the amount claimed cannot disagree because they are not two decisions.
      //
      // §18 rule 1 — nothing here computes a rate: `resolveDirectProviderRate` makes ONE call into
      // `resolveProviderRate`, the same single resolver the rails lane calls. A refusal (expert
      // lane, no category, breached band guard) leaves the incumbent legacy resolution standing
      // for that line; it never throws and never fails a purchase.
      const directRateByItemId = new Map<string, DirectRateResolution>();
      for (const item of cartData) {
        if (!item.service) continue;
        // A rails-attributed line is already priced by the resolver; asking twice would only
        // create a second answer to the same question.
        if (railsByItemId.get(item.id)?.rate) continue;
        directRateByItemId.set(
          item.id,
          await resolveDirectProviderRate({
            serviceOwnerUserId: item.service.userId ?? null,
            ownerRole: ownerRoleById.get(item.service.userId ?? "") ?? null,
            categoryId: item.service.categoryId ?? null,
            serviceId: item.service.id ?? item.serviceId,
          }),
        );
      }

      // Calculate totals — resolve per-item rates from booking_fee_configs then sum
      let checkoutSubtotal = 0;
      let checkoutBasePlatformFeeTotal = 0;
      let checkoutConciergeFeeTotal = 0;
      // B1 (ruling 81): the travel-surcharge sum, kept SEPARATE from subtotal/platformFee — it is
      // neither the service price nor a platform fee. Disclosed as its own line; added to the total.
      let checkoutSurchargeTotal = 0;
      for (const item of cartData) {
        if (!item.service) continue;
        // §17/§S11: nights × each night's own materialized rate for a room (§14), else the
        // existing price × quantity.
        const itemPrice = resolveItemBaseAmount(item, stayRatesByItemId);
        // Map service category UUID → booking_fee_configs slug → commission rates
        let feeCategory = item.service.categoryId
          ? (catSlugMap.get(item.service.categoryId) ?? "default")
          : "default";
        // Canonical vocabulary (shared/roles.ts): stored role is "service_provider" — the old
        // `=== "provider"` was always false, misrouting provider items to the expert band. The
        // role itself comes from the ONE pre-pass map above, so this loop, the booking loop and
        // both rate pre-passes cannot disagree about whose lane a line is on.
        const isProviderService = isProviderRole(ownerRoleById.get(item.service.userId ?? "") ?? null);
        // Provider-role items: route through source:"provider" + providerId so the
        // early-adopter gate in resolveCommissionRates picks the correct band
        // (beta_flat vs expert_standard) from platform_settings — no literal strings.
        const itemCategoryRates = await resolveCommissionRates(
          isProviderService
            ? { source: "provider", providerId: item.service.userId ?? null }
            : { category: feeCategory, expertId: item.service.userId ?? null } // EXP-OVR.P2
        );
        // ONE precedence, shared by every quote and charge surface (`pickOwnerShareRate`):
        //   rails (ruling 61) → direct D1 band (ruling 69 disposition 6) → the resolved band.
        // The per-service `revenueShareRate` snapshot is NOT an operand any more (ledger
        // 2026-11-30-zero-platform-commission). Ruling 47 dethroned it, but the legacy lane still
        // read it first, so an expert line — which has no D1 band and therefore always lands on
        // that lane — was priced by a stamp made when the listing was created. At a 0% take that
        // stamp is a 75% snapshot charging 25%, and no band edit could ever reach it: exactly the
        // stale-snapshot defeat audit C2/Q9 described, now with a money consequence. The band's
        // own share is the legacy operand, so the resolver is the only rate authority on every
        // lane. A line neither lane can price is still priced by this same resolved share.
        const itemRails = railsByItemId.get(item.id);
        const { shareRate: itemExpertShare } = pickOwnerShareRate({
          railsShareRate: itemRails?.rate?.providerShareRate ?? null,
          direct: directRateByItemId.get(item.id) ?? null,
          legacyShareRate: itemCategoryRates.expertShareRate,
        });
        checkoutSubtotal += itemPrice;
        // FEE-2: insurance is part of the platform take; include it in the Stripe charge total
        const itemInsuranceFee = calcInsuranceFee(itemPrice, itemCategoryRates, feeCategory);
        // Phase 3.4: Booking Concierge facilitation fee — 5 % of booking value (migration 066),
        // capped per Locked Decision 51 (migration 311) — the SAME `resolveConciergeBookingFee`
        // the charge loop below calls, so the quote can never exceed what checkout actually charges.
        const isBookingConcierge = conciergeLines.isBookingConcierge(item.service);
        checkoutBasePlatformFeeTotal += itemPrice * (1 - itemExpertShare) + itemInsuranceFee;
        if (isBookingConcierge) {
          checkoutConciergeFeeTotal += resolveConciergeBookingFee(
            itemPrice,
            conciergeBookingRate,
            conciergeBookingCap,
          ).fee;
        }
        // B1: the travel surcharge for this line — server-derived from the SAME map the charge loop
        // reads, so quote and charge cannot diverge (§14).
        checkoutSurchargeTotal += surchargeByItemId.get(item.id)?.amount ?? 0;
      }
      const subtotal = checkoutSubtotal;
      const platformFee = checkoutBasePlatformFeeTotal;
      const conciergeFee = checkoutConciergeFeeTotal;
      const surchargeTotal = Math.round(checkoutSurchargeTotal * 100) / 100;
      // The Stripe total (subtotal + base platform fee + concierge facilitation fee) is composed
      // by `authorizeAndPromote` from these three server-derived parts — one place, so the first
      // attempt and the same-key re-drive can never charge different amounts.

      // Create bookings for each cart item
      const bookings = [];
      // Lane 7 (ruling 72): the sum charged NOW. For a non-deposit cart this equals the full total,
      // so the Stripe charge and everything downstream is byte-identical (§13). For a deposit cart
      // it is Σ(per-line deposit) + Σ(full non-deposit line).
      let checkoutAmountDueNow = 0;
      let anyDepositLine = false;
      // Ruling 2026-09-02-traveler-fee-applies-everywhere: the per-booking traveler service fee sum
      // ACTUALLY charged now (0 for each covered line). Added to the Stripe total below and — for a
      // deposit line — folded into that line's amount-due-now, because the fee is assessed ONCE at
      // the deposit charge, never on the balance leg (ruling D). Kept OUT of total_amount/platform_fee
      // (those are provider-facing / reconciliation inputs); the row snapshots the fee separately.
      let checkoutTravelerFeeTotal = 0;
      for (const item of cartData) {
        if (!item.service) continue;

        // §17/§S11: nights × each night's own materialized rate for a room (§14), else the
        // existing price × quantity. SAME map the quote loop above just read — the charge cannot
        // diverge from the quote within this one request.
        const price = resolveItemBaseAmount(item, stayRatesByItemId);
        const stay = roomStays.get(item.id);
        // Map service category UUID → booking_fee_configs slug → commission rates
        let feeCategory2 = item.service.categoryId
          ? (catSlugMap.get(item.service.categoryId) ?? "default")
          : "default";
        // Canonical vocabulary (shared/roles.ts) — from the SAME pre-pass map the quote loop read.
        const isProviderService2 = isProviderRole(ownerRoleById.get(item.service.userId ?? "") ?? null);
        const itemCategoryRates2 = await resolveCommissionRates(
          isProviderService2
            ? { source: "provider", providerId: item.service.userId ?? null }
            : { category: feeCategory2, expertId: item.service.userId ?? null } // EXP-OVR.P2
        );
        // expertShareRate: fraction expert earns; platform gets (1 - expertShareRate)
        // The SAME precedence and the SAME pre-pass decisions the quote loop above read — rails
        // (ruling 61) then the direct D1 band (ruling 69 disposition 6), both through the single
        // resolver. The per-service snapshot is NOT an operand here either; the band's own share is
        // the legacy operand, so the charged split is the resolver's split (ledger
        // 2026-11-30-zero-platform-commission).
        const itemRails2 = railsByItemId.get(item.id);
        const itemDirect2 = directRateByItemId.get(item.id) ?? null;
        const { shareRate: expertShareRate, lane: rateLane } = pickOwnerShareRate({
          railsShareRate: itemRails2?.rate?.providerShareRate ?? null,
          direct: itemDirect2,
          legacyShareRate: itemCategoryRates2.expertShareRate,
        });
        const baseExpertEarningsAmt = price * expertShareRate;
        const basePlatformFeeAmt = price - baseExpertEarningsAmt;
        // Insurance tier (FEE-2 Phase 2): use feeCategory2 slug as bookingType so appliesTo filter works
        const insuranceFeeAmt = calcInsuranceFee(price, itemCategoryRates2, feeCategory2);
        // Phase 3.4: Booking Concierge facilitation fee — 5 % of booking value (migration 066),
        // capped per Locked Decision 51 through the SAME `resolveConciergeBookingFee` the quote
        // loop above calls — one decision per cart, so the amount quoted and the amount charged
        // can never disagree about which lines are concierge lines, or about the cap.
        const isBookingConcierge2 = conciergeLines.isBookingConcierge(item.service);
        const conciergeFeeAmt = isBookingConcierge2
          ? resolveConciergeBookingFee(price, conciergeBookingRate, conciergeBookingCap).fee
          : 0;
        // The expert's completion-time SPLIT of this line's concierge fee, snapshotted at
        // PURCHASE from the share band (LD 48: never re-resolved later at completion). 0 for a
        // non-concierge line, so a "0.00" snapshot beside `conciergeFee: "0.00"` is the SAME
        // present-but-zero posture P10 already proves for the fee itself (§13).
        const conciergeFeeExpertShareAmt = conciergeFeeAmt * conciergeExpertShareRate;
        const totalPlatformFeeAmt = basePlatformFeeAmt + insuranceFeeAmt + conciergeFeeAmt;
        // ── B1 (ruling 81): the travel surcharge for THIS line, server-derived (§14) from the SAME
        // map the quote loop read. The surcharge is a pure provider pass-through — it is NOT the
        // service price and NOT a platform fee, so the platform takes NO commission on it: the
        // provider keeps 100%. It is FOLDED INTO the row's total_amount (so §17 reconciliation's
        // SUM(total_amount + platform_fee) and the §15 re-drive — which recompute from the claimed
        // rows — both stay correct with NO change to those systems) and ADDED to the provider's net
        // earnings. `platform_fee` is computed on the base `price` only, untouched by the surcharge.
        const surchargeResult = surchargeByItemId.get(item.id);
        const surchargeAmt = surchargeResult?.amount ?? 0;
        const rowTotalAmount = price + surchargeAmt;
        const netExpertEarningsAmt = baseExpertEarningsAmt - insuranceFeeAmt + surchargeAmt;

        // ── Lane 7 (ruling 72): deposit split for THIS line, server-derived (§14) ──────────────
        // The line's full charge = price + travel surcharge + all platform fees. `resolveDepositPlan`
        // reads the listing's OWN deposit config (provider opt-in) — no client value reaches it — and
        // returns null when this listing takes no deposit, in which case the full line is charged now
        // and the deposit/balance columns stay NULL (byte-identical to pre-deposit, §13).
        // Ledger 2026-09-08-cart-fee-line: the line's full charge to the TRAVELER — price, its own
        // travel surcharge, and the concierge fee where it applies. `totalPlatformFeeAmt` (the
        // provider's withheld commission + insurance + concierge) used to be the third term, which
        // is what put the commission on the buyer's bill; the concierge fee is separated out of it
        // because that one leg IS the traveler's (it is never subtracted from providerEarnings).
        // This is also the base the deposit split is taken from, so a deposit line's stored
        // `balance_amount` — the amount §15d's pay-balance charges — drops the commission too.
        const lineFullCharge = price + surchargeAmt + conciergeFeeAmt;

        // ── Traveler service fee for THIS line (ruling 2026-09-02-traveler-fee-applies-everywhere) ──
        // Per-booking, on the line's own base price, from the ONE band-driven resolver (§8/§14): no
        // literal, no second calculator, $25 cap per booking. Suppression precedence — a rails waiver
        // wins, else Trip Pass (the trip-pass pre-pass already skips any line rails waived, so the two
        // are exclusive) — and the resolve-and-snapshot shape itself are the ONE
        // `resolveTravelerServiceFeeSnapshot` (§18 rule 1; ledger `2026-09-19-quote-born-traveler-fee`),
        // shared with the quote-born arm rather than built here a second way.
        const lineRailsWaiver = itemRails2?.travelerFeeWaiver ? true : false;
        const lineTripPassWaiver = tripPassWaiverByItemId.has(item.id);
        const lineWaiverBasis = lineFeeWaiverBasis({
          railsWaived: lineRailsWaiver,
          tripPassCovered: lineTripPassWaiver,
        });
        const travelerFeeSnapshot = await resolveTravelerServiceFeeSnapshot(price, lineWaiverBasis);
        const feeChargedAmt = travelerFeeSnapshot.charged;
        checkoutTravelerFeeTotal += feeChargedAmt;

        const depositPlan = resolveDepositPlan(
          {
            depositEnabled: (item.service as any).depositEnabled,
            depositType: (item.service as any).depositType,
            depositPercentage: (item.service as any).depositPercentage,
            depositFlatAmount: (item.service as any).depositFlatAmount,
          },
          lineFullCharge,
        );
        let lineBalanceDueAt: Date | null = null;
        if (depositPlan) {
          anyDepositLine = true;
          // Ruling D: the traveler fee is assessed ONCE, at the deposit charge — so it rides the
          // amount-due-now here and the balance leg (pay-balance) adds nothing.
          checkoutAmountDueNow += depositPlan.depositAmount + feeChargedAmt;
          // Cutoff derived from EXISTING listing/booking facts only (§13): the service date (room
          // check-in, else the cart line's scheduled date) minus the change window.
          const serviceDateStr = stay?.checkIn
            ?? (typeof item.scheduledDate === "string"
              ? item.scheduledDate.slice(0, 10)
              : item.scheduledDate instanceof Date
                ? item.scheduledDate.toISOString().slice(0, 10)
                : null);
          lineBalanceDueAt = resolveBalanceDueAt({
            serviceDate: serviceDateStr,
            changeCutoffHours: (item.service as any).changeCutoffHours,
            leadTimeHours: (item.service as any).leadTimeHours,
          });
        } else {
          checkoutAmountDueNow += lineFullCharge + feeChargedAmt;
        }

        // Create contract for this booking
        // Migration 157: stamp both principals. Both were already in scope here — the contract
        // row simply never recorded them, which is what left the two contract readers ungatable.
        // Same values the booking row below gets, so the two stay consistent by construction.
        const contract = await storage.createContract({
          title: `Booking: ${item.service.serviceName}`,
          tripTo: item.service.location || "N/A",
          description: `Service booking for ${item.service.serviceName}. ${notes || ""}`,
          amount: price.toFixed(2),
          travelerId: userId,
          earnerId: item.service.userId ?? null,
        });
        
        // ── Step A: Create booking as payment_pending BEFORE charging Stripe ──
        // If the server crashes after the Stripe charge but before this line,
        // the PaymentIntent webhook will recover it via stripe_payment_intent_id.
        //
        // §15 ATOMIC CLAIM + per-row key uniqueness. `service_bookings.idempotency_key`
        // carries a UNIQUE partial index (migration 096, re-asserted by 155), so:
        //  (a) the FIRST item's insert — which carries the BARE request key — IS the atomic
        //      claim for this whole checkout. Two concurrent same-key requests both pass the
        //      SELECT fast-path above, but only one can land this row; the loser gets a 23505
        //      and is handled as a duplicate BELOW, before any Stripe call. So a double-click
        //      can never produce two booking sets or two charges.
        //  (b) every SUBSEQUENT item is suffixed `#<n>`. This was a live P0: the bare key was
        //      stamped on EVERY row of a multi-item cart, so item 2 collided with item 1 on
        //      that same unique index and the whole checkout 500'd (leaving item 1 as an
        //      orphan payment_pending booking + leaked slot claims). Suffixing keeps each row
        //      unique while the bare key on item 1 keeps the equality dedup above working.
        const isClaimRow = bookings.length === 0;
        const rowIdempotencyKey = isClaimRow
          ? checkoutKey
          : `${checkoutKey}#${bookings.length}`;
        let booking: any;
        try {
          booking = await storage.createServiceBooking({
            serviceId: item.serviceId,
            travelerId: userId,
            providerId: item.service.userId,
            contractId: contract.id,
            // R149: the line's OWN plan, owner-verified in the pre-flight; NULL for a line with none.
            tripId: item.tripId ?? null,
            bookingDetails: {
              scheduledDate: item.scheduledDate,
              notes: item.notes || notes,
              // Locked Decision 56: the booking records the units it was PRICED at — the same
              // `resolveItemUnitCount` the charge multiplies by — so a per-booking line never
              // records a stale seat count the charge did not multiply by.
              quantity: resolveItemUnitCount(item),
              // V-26 (ledger `2026-09-15-v26-slot-units`): WHAT THE CLAIM ACTUALLY TOOK, per slot.
              // Deliberately NOT read back off `quantity` above: that is the cart line's priced
              // unit count, and a row born before this lane carries it while holding only ONE unit
              // of its slot (the old writer added 1 whatever the line held). The release reads
              // THIS key, so a pre-V-26 row gives back exactly what it took and a post-V-26 row
              // gives back all of it — the same posture `claimedSlotIds` takes for WHICH slots.
              // A stay records 1: it claims one unit of each NIGHT'S slot, never `quantity` rooms.
              ...(stay
                ? { [CLAIMED_SLOT_UNITS_KEY]: 1 }
                : (item as any).slotId
                  ? { [CLAIMED_SLOT_UNITS_KEY]: resolveItemUnitCount(item) }
                  : {}),
              // Lane S ruling 18 (reconciliation key): the plan item this booking intends to flip
              // to `purchased`. If the flip+log pair below ever rolls back, the
              // `bookings-have-purchased-items` invariant joins on this to find the booking whose
              // item was never flipped — making the swallowed failure detectable, not just logged.
              ...((item as any).itineraryItemId
                ? { itineraryItemId: (item as any).itineraryItemId }
                : {}),
              // §17: component snapshot verified above — bundle contents locked at purchase.
              ...(bundleSnapshots.has(item.serviceId)
                ? { bundleComponents: bundleSnapshots.get(item.serviceId) }
                : {}),
              // D6 (ruling 61): the rails decision, SNAPSHOT onto the row it priced — including
              // every REFUSAL with its reason, so "this ref bought nothing and here is why" is a DB
              // fact per booking and not only a log line (the ruling-66 precedent for a record that
              // must survive on a tripless booking). Server-derived in full; no client value reaches
              // it. The fee-ledger row is written from this snapshot at the authorization stamp, so
              // an admin re-pricing a band mid-checkout cannot rewrite what was charged.
              ...(itemRails2 ? { railsAttribution: railsSnapshot(itemRails2) } : {}),
              // Trip Pass (ruling 2026-08-29-trip-pass): the pass's traveler-fee waiver,
              // snapshotted on the row it covers — basis 'trip_pass' beside rails' own basis.
              // The waiver now suppresses REAL billing (ruling 2026-09-02); the authoritative
              // record is the `travelerServiceFee` snapshot below + the fee_waiver ledger leg.
              ...(tripPassWaiverByItemId.get(item.id)
                ? { tripPassFeeWaiver: tripPassWaiverByItemId.get(item.id) }
                : {}),
              // Traveler service fee SNAPSHOT (ruling 2026-09-02-traveler-fee-applies-everywhere),
              // locked at claim time so the fee-ledger row written at the authorization stamp records
              // what was CHARGED, never a re-resolved band. The shape is `travelerFeeSnapshot` itself
              // — the ONE `resolveTravelerServiceFeeSnapshot` object (§18 rule 1) — never rebuilt
              // field-by-field here. Read by recordTravelerServiceFeeLedger and by the re-drive
              // reconstruction.
              travelerServiceFee: travelerFeeSnapshot,
              // Ledger 2026-09-08-cart-fee-line: the part of `platform_fee` that the TRAVELER
              // actually paid — the concierge fee, and nothing else. Its PRESENCE is also how a
              // later reader knows this row was priced under the A3 composition: the re-drive, the
              // reconciliation job, the refund path and the cancellation quote all read it through
              // the ONE `travelerChargeForRow`, and a row without it is read the pre-A3 way rather
              // than re-derived (§13 — there is no backfill and no guess).
              // Locked Decision 51 (`conciergeFeeExpertShare`, ledger `2026-09-18-concierge-fee-cap-split`):
              // the expert's completion-time split of the concierge fee, computed at PURCHASE and
              // never re-resolved (LD 48). A row born before this lane carries no such key —
              // `mintCompletionEarningsForBooking` reads its absence as "splits nothing" (§13).
              [TRAVELER_CHARGE_SNAPSHOT_KEY]: {
                conciergeFee: conciergeFeeAmt.toFixed(2),
                conciergeFeeExpertShare: conciergeFeeExpertShareAmt.toFixed(2),
              },
              // 1C (ruling 69 disposition 6): the DIRECT-lane decision, on the same snapshot
              // posture and for the same reason — a line that fell back to the legacy lane must
              // SAY so on the row, or a later reader would infer a D1 charge that never happened
              // (§13). Present only for lines the direct pre-pass considered (a rails-priced line
              // records its provenance in `railsAttribution` instead).
              ...(itemDirect2 ? { directRateResolution: directRateSnapshot(itemDirect2, rateLane) } : {}),
              // §17 property rooms: the night range + rate SNAPSHOT into the booking (locked at
              // purchase — the same ready-made snapshot posture as bundle contents above).
              ...(stay
                ? {
                    propertyId: stay.propertyId,
                    propertyName: stay.propertyName,
                    roomName: stay.roomName,
                    checkIn: stay.checkIn,
                    checkOut: stay.checkOut,
                    nights: stay.nights,
                    nightlyRate: stay.nightlyRate,
                    // S11 (§14, ledger row 107): the ACTUAL per-night rates the charge was
                    // computed from — resolveStayNightlyRates' own per-item map, snapshotted so a
                    // mixed-rate stay (e.g. spanning two service_date_ranges with different
                    // nightly_price) is auditable on the row itself, not just re-derivable. The
                    // legacy `nightlyRate` field above is left unchanged (the room's flat list
                    // price at add-to-cart time) for backward compatibility with any existing
                    // reader; this is additive, present only when a stay actually resolved rates.
                    ...(stayRatesByItemId.get(item.id)
                      ? { perNightRates: stayRatesByItemId.get(item.id)!.perNight }
                      : {}),
                    // RELEASE-ALL-NIGHTS hotfix (§18b-class defect): `slotId` below stamps only the
                    // FIRST night's slot (backward compatibility — every existing reader keyed on
                    // `slotId` keeps working unchanged). The full per-night claim is persisted HERE
                    // so voidClaim / refundServiceBooking / updateServiceBookingStatus can release
                    // every night, not just the first. Present only when the stay actually claimed
                    // slots (it always does when `stay` exists — defensive length check regardless).
                    ...(stay.allNightSlotIds && stay.allNightSlotIds.length > 0
                      ? { claimedSlotIds: stay.allNightSlotIds }
                      : {}),
                  }
                : {}),
              // B1 (ruling 81): SNAPSHOT the travel surcharge and the pickup that triggered it onto
              // the row (locked at purchase — the same snapshot posture as the rails/deposit facts).
              // Present ONLY when a surcharge actually applied, so a non-surcharge booking is
              // byte-identical (§13). `travelSurcharge` is the amount already folded into total_amount
              // above; the row therefore SELF-DOCUMENTS how much of its total_amount is travel, and
              // the confirmed pickup is preserved for the provider (who must go there).
              ...(surchargeAmt > 0
                ? {
                    travelSurcharge: surchargeAmt.toFixed(2),
                    travelSurchargeMode: surchargeResult?.mode ?? null,
                    travelSurchargeBasis: surchargeResult?.basis ?? null,
                    pickupLocation: item.pickupLocation ?? null,
                  }
                : {}),
            },
            totalAmount: rowTotalAmount.toFixed(2),
            platformFee: totalPlatformFeeAmt.toFixed(2),
            insuranceFee: insuranceFeeAmt.toFixed(2),
            providerEarnings: netExpertEarningsAmt.toFixed(2),
            // Lane 7 (ruling 72): a deposit line is BORN with its split recorded (server-derived).
            // `deposit_paid`/`balance_paid` stay false until each payment promotes. The PROMOTION —
            // not the claim — lands the row in status='deposit_paid' once the deposit PI succeeds
            // (promoteOneBooking is deposit-aware); the claim itself is an ordinary payment_pending
            // row so the §15 spine (sweep/authorize/promote) is unchanged.
            ...(depositPlan
              ? {
                  depositAmount: depositPlan.depositAmount.toFixed(2),
                  balanceAmount: depositPlan.balanceAmount.toFixed(2),
                  ...(lineBalanceDueAt ? { balanceDueAt: lineBalanceDueAt } : {}),
                }
              : {}),
            status: "payment_pending",
            // S4: first real writer of the attribution columns (source existed unwritten).
            source: acquisitionSource,
            ...(acquisitionRef ? { acquisitionRef } : {}),
            // C3: stamped only because the atomic bookSlot claim above already succeeded for
            // this item — the booking row records WHICH slot's capacity it holds. A room stamps
            // its FIRST night's slot id (the stay claimed all of them; one representative id).
            ...(stay?.firstNightSlotId
              ? { slotId: stay.firstNightSlotId }
              : (item as any).slotId
                ? { slotId: (item as any).slotId }
                : {}),
            idempotencyKey: rowIdempotencyKey,
          } as any);
        } catch (insertErr: any) {
          // Lost the atomic claim (a concurrent request with the same key already inserted
          // the claim row). NO booking row of THIS request exists yet — bookings.length is 0 —
          // so the slot capacity claimed above is ours alone to give back, and nothing has been
          // charged. Return the same shape as the SELECT fast-path.
          if (isClaimRow && isUniqueViolation(insertErr)) {
            await releaseClaimed(claimedSlots);
            console.info(`[checkout] lost idempotency claim race, idempotencyKey=${checkoutKey} — returning duplicate`);
            return res.status(200).json({
              success: true,
              duplicate: true,
              note: "Booking already exists for this request",
            });
          }
          // Any other failure (or a failure after item 1 already has a booking row) bubbles to
          // the handler's 500. Slots are deliberately NOT released here: a booking row already
          // holds them, so releasing would desynchronise capacity from a live booking.
          throw insertErr;
        }

        // ── STEP 1 ends here: the CLAIM is PROVISIONAL ────────────────────────────────────
        // Ruling 38: everything irreversible that used to run inside this loop — the
        // `ready_for_checkout → purchased` flip + its diary row, the bookings counter, the
        // provider notification and its EMAIL — has moved to `promoteAuthorizedCheckout`, which
        // runs only AFTER a PaymentIntent exists. Those writes are not undoable (an email least
        // of all), so committing them ahead of the one operation that can fail was the defect.
        // What stays here is exactly the atomic claim §15 requires to precede the external call.
        bookings.push({ booking, contract });
      }

      // ── STEPS 2+3: AUTHORIZE, then PROMOTE ────────────────────────────────────────────────
      // The cart is deliberately still intact at this point and stays intact unless Stripe
      // answers. Same helper the re-drive path above uses — one implementation, so the two can
      // never diverge on what "authorized" means.
      return await authorizeAndPromote(res, {
        userId,
        checkoutKey,
        bookings,
        subtotal,
        platformFee,
        conciergeFee,
        // B1 (ruling 81): the travel-surcharge sum, added to the full total and disclosed as its own
        // line. On a re-drive this is NOT passed — each claimed row already carries the surcharge in
        // its total_amount, so the re-drive's subtotal (Σ total_amount) covers it (see the arg doc).
        surchargeTotal,
        // Ruling 2026-09-02: the per-booking traveler-fee sum actually charged (0 per covered line).
        // For a deposit checkout it is already folded into checkoutAmountDueNow above; passing it here
        // too is harmless because chargeAmount (when present) supersedes fullTotal — but it keeps
        // fullTotal correct for the isDepositCheckout comparison. On the re-drive it is reconstructed
        // from the claimed rows' snapshots (see that call site), never from a re-priced cart.
        travelerFeeTotal: Math.round(checkoutTravelerFeeTotal * 100) / 100,
        // Lane 7: charge the deposit sum now when any line takes a deposit; else undefined ⇒ the
        // full total is charged, unchanged (§13).
        ...(anyDepositLine ? { chargeAmount: Math.round(checkoutAmountDueNow * 100) / 100 } : {}),
        useSavedCard: req.body?.useSavedCard === true,
        savedPaymentMethodId:
          typeof req.body?.savedPaymentMethodId === "string" ? req.body.savedPaymentMethodId : undefined,
      });
    } catch (err: any) {
      console.error("Checkout error:", err);
      // Surface known configuration errors with a clear message so ops can act immediately
      // (e.g. "Booking Concierge fee band not configured" from requireConciergeBookingRate)
      if (err?.message?.includes("fee band not configured") || err?.message?.includes("not configured")) {
        return res.status(500).json({ message: err.message });
      }
      res.status(500).json({ message: "Checkout failed" });
    }
  });

  // ══ LANE 7 — BALANCE CHECKOUT (deposits / partial payments, DECISIONS.md ruling 72) ═══════════
  // The SECOND, separate checkout that settles the outstanding balance of a deposit-paid booking.
  // Its own authorized PaymentIntent on the SAME booking row (carried on stripe_balance_intent_id),
  // its own atomic promotion deposit_paid → confirmed (promoteBalancePayment).
  //
  // WHO MAY PAY — COST SPLIT, PHASE ONE (ledger `2026-09-04-cost-split-phase-one`). Formerly the
  // booking's OWNER and nobody else. Now the owner OR a `trip_participants` row on the booking's own
  // trip whose `user_id` is the session user and whose `role` is exactly `payer`. That decision is
  // ONE helper — `canPayBalance` (`server/services/balance-payer.service.ts`), pure and unit-tested
  // — never re-stated here. A collaborator who pays does NOT become the booking's owner: nothing
  // below writes `traveler_id`, so a later refund flows to the original payment method per Stripe's
  // own semantics, i.e. back to THAT COLLABORATOR'S card. No refund routing exists or is implied.
  //
  // Idempotent: the Stripe idempotency key is deterministic per (booking, PAYER) — one payer
  // retrying returns the SAME PaymentIntent and the SAME single charge (§15 layer a), while two
  // different payers can no longer present ONE key with different parameters (the PaymentIntent is
  // built from the actor's own Stripe customer and saved card, so a shared key is a wrong-card
  // hazard, not a cosmetic collision).
  //
  // TWO ATOMIC CONDITIONALS, IN THIS ORDER, AND NEITHER IS THE PERMISSION CHECK (§15). (1) The
  // balance-PAYER CLAIM (`claimBalancePayer`) is taken BEFORE the Stripe call, because on the
  // saved-card branch that call CHARGES at creation — two payers with two keys would otherwise take
  // two real charges for one balance, and no post-call stamp can undo money already moved. (2) The
  // balance-AUTHORIZATION stamp then records the PaymentIntent. A check-then-update would be the
  // bug in either position; both are single statements whose WHERE clause IS the guard.
  //
  // §14/§18 — the amount is SERVER-DERIVED from the booking row (`balance_amount`); the acting user
  // is the session; NOTHING is read from req.body. There is no `money-derive-ok` here because there
  // is no client-trusted read to exempt.

  // Resume a card form on a booking that is still `payment_pending` with a live PaymentIntent.
  // One 404 for absent and not-yours (LD 40). A `failed` attempt is closed (R162) and is not
  // reopened here — the traveler starts checkout again from the cart.
  router.post("/api/bookings/:id/resume-payment", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ success: false, error: "unauthenticated" });
      // WG-1: no payment starts in traveler waitlist mode. Run before any read or Stripe call.
      const waitlistGate = await waitlistPurchaseDecisionFor(userId);
      if (!waitlistGate.allowed) {
        return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
      }
      const bookingId = String(req.params.id || "");
      const found = await db.execute(sql`
        SELECT id, status, stripe_payment_intent_id, traveler_id
        FROM service_bookings
        WHERE id = ${bookingId}
        LIMIT 1
      `);
      const row = (found.rows as any[])[0];
      if (!row || String(row.traveler_id) !== userId) {
        return res.status(404).json({
          success: false,
          error: "not_found",
          code: "not_found",
          message: "No payment to resume.",
        });
      }
      const closed = row.status === "failed" || row.status === "expired" || row.status === "cancelled" || row.status === "refunded";
      if (row.status !== "payment_pending" || !row.stripe_payment_intent_id) {
        return res.status(409).json({
          success: false,
          error: closed ? "payment_attempt_closed" : "not_awaiting_payment",
          code: closed ? "payment_attempt_closed" : "not_awaiting_payment",
          message: closed
            ? "This payment attempt is closed. Start checkout again from your cart."
            : "This booking is not waiting on a card payment.",
        });
      }
      const { stripePaymentService } = await import("../services/stripe-payment.service");
      const pi = await stripePaymentService
        .getPaymentIntentClientSecret(String(row.stripe_payment_intent_id))
        .catch(() => null);
      if (!pi) {
        return res.status(409).json({
          success: false,
          error: "payment_not_resumable",
          code: "payment_not_resumable",
          message: "This payment can no longer be completed on this booking. Start checkout again from your cart.",
        });
      }
      const siblings = await db.execute(sql`
        SELECT id FROM service_bookings
        WHERE traveler_id = ${userId}
          AND stripe_payment_intent_id = ${String(row.stripe_payment_intent_id)}
      `);
      const bookingIds = (siblings.rows as any[]).map((r) => String(r.id));
      return res.json({
        success: true,
        paymentIntent: pi,
        bookingIds: bookingIds.length > 0 ? bookingIds : [bookingId],
      });
    } catch (err: any) {
      console.error("[resume-payment]", err);
      return res.status(500).json({
        success: false,
        error: "resume_failed",
        code: "resume_failed",
        message: "Payment could not be resumed.",
      });
    }
  });

  router.post("/api/bookings/:id/pay-balance", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const bookingId = req.params.id;
      // WG-1: no payment starts in traveler waitlist mode. Run before any read or Stripe call.
      const waitlistGate = await waitlistPurchaseDecisionFor(userId);
      if (!waitlistGate.allowed) {
        return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
      }
      const booking = await storage.getServiceBooking(bookingId);
      if (!booking) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      // Authorization gate (ledger `2026-09-04-cost-split-phase-one`): the OWNER, or a `payer`-role
      // participant on THIS booking's own trip. The participant lookup is scoped to (trip, SESSION
      // user) — it loads nobody else's row, so it discloses no other participant's PII — and the
      // acting id comes from `getUserId(req)`, never from the body (§14). The refusal stays an
      // undifferentiated 404 (§13 posture, unchanged): "not yours" and "no such booking" answer
      // alike, so this endpoint still cannot be used to probe for booking ids.
      const payerParticipants =
        booking.travelerId === userId || !booking.tripId
          ? []
          : await loadBalancePayerParticipants(booking.tripId, userId);
      const payerDecision = canPayBalance(booking, userId, payerParticipants);
      if (!payerDecision.allowed) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      // Only a deposit-paid booking with an outstanding balance is payable here. A payment_pending
      // claim (§15b) and a fully-paid `confirmed` booking are both refused, by construction.
      if (booking.status !== "deposit_paid" || (booking as any).balancePaid === true) {
        return res.status(409).json({
          error: "balance_not_payable",
          message: "This booking has no outstanding balance to pay.",
        });
      }
      // SERVER-DERIVED (§14) — the balance comes from the booking row, never from the request body.
      const balanceDue = parseFloat(String((booking as any).balanceAmount ?? "0"));
      if (!Number.isFinite(balanceDue) || balanceDue <= 0) {
        return res.status(409).json({
          error: "balance_not_payable",
          message: "This booking has no outstanding balance to pay.",
        });
      }

      const { stripePaymentService } = await import("../services/stripe-payment.service");

      // Already-authorized balance: a prior call stamped the balance PI — return the SAME
      // clientSecret, never a second PaymentIntent (idempotent).
      //
      // PAYER-SCOPED since ledger `2026-09-04-cost-split-phase-one`. Handing an existing balance
      // PaymentIntent to a DIFFERENT user is not idempotency, it is cross-account: the intent was
      // created against the first payer's Stripe customer with `setup_future_usage`, so a second
      // person confirming it would charge their card AND vault it on someone else's customer.
      // Same payer ⇒ byte-identical to the previous behaviour. A row with no recorded payer is a
      // pre-ruling stamp, which only the OWNER could have made — so the owner still gets it back
      // and nobody else does; an absent record is never read as "it must have been you" (§13).
      if ((booking as any).stripeBalanceIntentId) {
        const startedBy = recordedBalancePayer((booking as any).bookingDetails);
        const mayComplete = startedBy ? startedBy === userId : booking.travelerId === userId;
        if (!mayComplete) {
          return res.status(409).json({
            error: "balance_payment_in_progress",
            message: "Someone else has already started paying this balance.",
          });
        }
        const existingPi = await stripePaymentService
          .getPaymentIntentClientSecret((booking as any).stripeBalanceIntentId)
          .catch(() => null);
        return res.status(200).json({
          success: true,
          duplicate: true,
          bookingId,
          balanceAmount: balanceDue.toFixed(2),
          ...(existingPi ? { paymentIntent: existingPi } : {}),
          note: "Balance payment already started — completing the existing payment.",
        });
      }

      // ══ CLAIM BEFORE THE STRIPE CALL (§15 ordering; ledger `2026-09-04-cost-split-phase-one`) ══
      // This is the guard the widening REQUIRES, not a nicety. `createPaymentIntent` on the
      // saved-card branch sends `off_session: true, confirm: true` — a REAL CHARGE at creation,
      // BEFORE the stamp below can run. While the owner was the only possible payer, two concurrent
      // calls shared one idempotency key and Stripe returned ONE intent, so there was one charge.
      // With a second payer the key must differ by actor, so two concurrent payers would create TWO
      // intents and, on that branch, TAKE TWO REAL CHARGES for one balance — and a post-call stamp
      // cannot undo money already moved. Claiming the row atomically first is what makes the second
      // caller unable to pass (§15, verbatim).
      //
      // Idempotent for the payer who holds it: a retry/double-click re-claims and proceeds to the
      // SAME idempotency key, so §15 layer a is untouched.
      const payerClaim = await claimBalancePayer(bookingId, userId);
      if (!payerClaim.claimed) {
        if (payerClaim.heldBy) {
          return res.status(409).json({
            error: "balance_payment_in_progress",
            message: "Someone else has already started paying this balance.",
          });
        }
        // The row moved under us between the reads above and the claim (it was stamped, or left
        // `deposit_paid`). Answer from the CURRENT row, never from the stale one.
        const refreshed = await storage.getServiceBooking(bookingId);
        const refreshedPi = (refreshed as any)?.stripeBalanceIntentId ?? null;
        const refreshedPayer = recordedBalancePayer((refreshed as any)?.bookingDetails);
        if (refreshedPi && (refreshedPayer ? refreshedPayer === userId : refreshed?.travelerId === userId)) {
          const existingPi = await stripePaymentService.getPaymentIntentClientSecret(refreshedPi).catch(() => null);
          return res.status(200).json({
            success: true,
            duplicate: true,
            bookingId,
            ...(existingPi ? { paymentIntent: existingPi } : {}),
            note: "Balance payment already started — completing the existing payment.",
          });
        }
        return res.status(409).json({
          error: refreshedPi ? "balance_payment_in_progress" : "balance_not_payable",
          message: refreshedPi
            ? "Someone else has already started paying this balance."
            : "This booking has no outstanding balance to pay.",
        });
      }

      // Deterministic idempotency key per (booking, PAYER) — ledger `2026-09-04-cost-split-phase-one`
      // EXTENDED the pre-existing `bal-<bookingId>` key, it did not replace it. Stripe returns the
      // SAME PaymentIntent for THIS payer's retry/double-click, so one payer still cannot
      // double-charge (§15 layer a); two different payers no longer collide on a single key whose
      // parameters differ by actor.
      const balanceKey = buildBalanceIdempotencyKey(bookingId, userId);
      let paymentIntent: any;
      try {
        paymentIntent = await stripePaymentService.createPaymentIntent(
          userId,
          [{ id: bookingId }],
          balanceDue,
          false,
          "usd",
          balanceKey,
          { isBalance: true, offSession: req.body?.useSavedCard === true },
        );
      } catch (stripeErr: any) {
        console.error(`[balance] authorization failed for booking=${bookingId}:`, stripeErr?.message ?? stripeErr);
        // THE CLAIM IS DELIBERATELY NOT RELEASED HERE. `createPaymentIntent` returns (rather than
        // throws) whenever Stripe attaches a PaymentIntent to the error, so a THROW is precisely the
        // case where we cannot prove one does not exist — a timeout after Stripe created and, on the
        // saved-card branch, CHARGED it looks identical from here. Releasing would let a second payer
        // take a second charge for that same balance: exactly §15b's "never void a row whose
        // PaymentIntent may exist". The claim self-heals for the one person it affects — THIS payer's
        // retry rebuilds the SAME idempotency key and gets the SAME PaymentIntent back.
        return res.status(503).json({
          success: false,
          error: "payment_unavailable",
          message:
            "We couldn't reach our payment provider, so nothing was charged. Please try again.",
          retryable: true,
        });
      }
      if (!paymentIntent?.paymentIntentId) {
        // Same reasoning as the throw above: not provably PI-free, so the claim stands.
        return res.status(503).json({ success: false, error: "payment_unavailable", retryable: true });
      }

      // AUTHORIZE stamp — atomic conditional on the balance column (§15). Loses the race (another
      // concurrent call stamped first) ⇒ return that call's clientSecret, never a second charge.
      // The PAYER id rides the SAME atomic conditional that stamps the PI, so WHO paid is recorded
      // by whichever caller actually won the race — and the diary row the promotion writes can name
      // them even when the promoting signal is the WEBHOOK, which has no session to ask (see
      // `promoteBalancePayment`). This is not a second write path: it is one more column set by the
      // one statement that already decides the winner.
      const stamped = await stampBalanceAuthorization(bookingId, paymentIntent.paymentIntentId, userId);
      if (!stamped) {
        const refreshed = await storage.getServiceBooking(bookingId);
        // Payer-scoped for the same reason the early return above is: a PaymentIntent created
        // against one person's Stripe customer is never handed to another person's card.
        const refreshedPayer = recordedBalancePayer((refreshed as any)?.bookingDetails);
        if (refreshedPayer && refreshedPayer !== userId) {
          return res.status(409).json({
            error: "balance_payment_in_progress",
            message: "Someone else has already started paying this balance.",
          });
        }
        const existingPi = (refreshed as any)?.stripeBalanceIntentId
          ? await stripePaymentService.getPaymentIntentClientSecret((refreshed as any).stripeBalanceIntentId).catch(() => null)
          : null;
        return res.status(200).json({
          success: true,
          duplicate: true,
          bookingId,
          ...(existingPi ? { paymentIntent: existingPi } : {}),
          note: "Balance payment already started — completing the existing payment.",
        });
      }

      // Inline promotion when the PaymentIntent already SUCCEEDED (saved-card / off-session). The
      // interactive path relies on the webhook (isBalance → promoteBalancePayment). Both drive the
      // SAME atomic conditional, so a double signal is exactly one flip (§15).
      let confirmed = false;
      if (paymentIntent?.status === "succeeded") {
        const promo = await promoteBalancePayment({
          bookingId,
          paymentIntentId: paymentIntent.paymentIntentId,
          actor: "checkout",
          actorId: userId,
        });
        confirmed = promo.promoted || promo.alreadyConfirmed;
      }

      return res.status(201).json({
        success: true,
        bookingId,
        balanceAmount: balanceDue.toFixed(2),
        paymentIntent,
        status: paymentIntent?.status,
        confirmed,
        message:
          paymentIntent?.status === "succeeded"
            ? "Balance paid. Your booking is fully confirmed."
            : "Balance checkout started. Complete payment.",
      });
    } catch (err: any) {
      if (isCanonicalBookingEmailPersistenceError(err)) {
        return res.status(503).json({
          success: false,
          error: "booking_confirmation_persistence_failed",
          message: "Payment succeeded, but we could not save your booking confirmation yet. We will retry automatically; please do not pay again.",
          retryable: true,
        });
      }
      console.error("Pay-balance error:", err);
      res.status(500).json({ message: "Balance checkout failed" });
    }
  });

  // Read-only fee preview: mirrors checkout per-item resolution without creating bookings.
  // Returns { subtotal, platformFeeTotal, total, itemCount } for the current user's cart.

router.get("/api/cart/fee-preview", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });

      // ── Trip Pass awareness (display-honesty fix, ledger 2026-08-29-persona-coverage-complete's
      // filed finding: "fee-preview does not consider trip_entitlements at all") ─────────────────
      // Optional `?tripId=` query param, ownership-checked on the SAME pattern as the existing
      // `?tripId=` precedent (server/routes/trip-context.routes.ts `resolveTripIdParam`): absent →
      // byte-identical pre-existing behavior, no client change required; malformed → 400; present
      // but not the session user's own trip → 404 (doesn't exist) / 403 (someone else's) — never a
      // silent guess (§13). This is a READ-only ownership check; the preview never writes.
      const tripIdRaw = req.query?.tripId;
      let previewTripId: string | undefined;
      if (tripIdRaw !== undefined) {
        const parsedTripId = z.string().min(1).max(64).safeParse(tripIdRaw);
        if (!parsedTripId.success) {
          return res.status(400).json({ message: "Invalid tripId" });
        }
        previewTripId = parsedTripId.data;
        const owned = await verifyTripOwnership(previewTripId, userId);
        if (!owned) {
          const ownedTrip = await storage.getTrip(previewTripId);
          if (!ownedTrip) return res.status(404).json({ message: "Trip not found" });
          return res.status(403).json({ message: "Not authorized to access this trip" });
        }
      }
      // R148 (ledger `2026-09-27-trip-pass-waiver-per-line`): the `?tripId=` is still validated and
      // ownership-checked above (its 400/403/404 contract is unchanged), but it is NO LONGER the
      // waiver source. The charge (`POST /api/checkout`) now waives PER LINE from each line's OWN
      // `cart_items.trip_id`, owner-verified, through the ONE `resolveTripPassCoveredTripIds`; this
      // preview reads the SAME basis (§18 rule 1), so it can neither promise a waiver on a standalone
      // line the charge will bill nor hide one the charge will give. Fails closed per trip.
      void previewTripId;

      const cartData = await storage.getCartItems(userId);
      let previewTripPassCoveredTripIds = new Set<string>();
      try {
        previewTripPassCoveredTripIds = await resolveTripPassCoveredTripIds(
          userId,
          cartData.filter((i: any) => i.service),
        );
      } catch (tpCoverErr: any) {
        console.error("Fee preview: trip-pass coverage check failed:", tpCoverErr?.message ?? tpCoverErr);
      }

      if (cartData.length === 0) {
        return res.json({ subtotal: 0, platformFeeTotal: 0, conciergeFeeTotal: 0, total: 0, itemCount: 0, tripPassFeeWaiver: null });
      }

      // Preload category slugs once to avoid N+1 queries.
      const distinctCatIds = Array.from(new Set(
        cartData.filter(i => i.service?.categoryId).map(i => i.service!.categoryId as string)
      ));
      const catSlugMap = new Map<string, string>();
      if (distinctCatIds.length > 0) {
        const catRows = await storage.getServiceCategorySlugsByIds(distinctCatIds);
        for (const row of catRows) {
          catSlugMap.set(row.id, serviceCategorySlugToFeeCategory(row.slug));
        }
      }

      // Which lines sell `booking_concierge` — the SAME resolver /api/checkout calls (ledger
      // `2026-09-12-offering-key-is-canonical`), so the preview cannot classify a cart one way and
      // the charge another. Reads the listing's own key, which since migration 296 is the only
      // offering column there is (ledger `2026-09-15-offering-key-id-drop`).
      const previewConciergeLines = await resolveBookingConciergeItems(
        cartData.map(i => i.service ?? null),
      );

      // Load the concierge rate once. Task 1108: if the cart actually CONTAINS a
      // booking_concierge item, use the SAME strict loader checkout uses — a misconfigured
      // band must surface here as a machine-readable 503, not as a misleading $0 fee that
      // 500s later at POST /api/checkout. Carts without concierge items keep the lenient
      // loader (a zero rate is never applied to them anyway).
      const previewHasConciergeItem = previewConciergeLines.hasAny;
      let previewConciergeRate: number;
      if (previewHasConciergeItem) {
        try {
          previewConciergeRate = await requireConciergeBookingRate();
        } catch (bandErr: any) {
          // Same misconfiguration checkout would 500 on — surface it BEFORE the traveler
          // hits "Pay", with a code the cart UI can act on.
          console.error("Fee preview: concierge band misconfigured:", bandErr?.message ?? bandErr);
          return res.status(503).json({
            error: "concierge_fee_unconfigured",
            message:
              "The Destination Concierge booking fee isn't configured right now, so we can't show an accurate total. " +
              "Please try again shortly or contact support — checkout is paused for concierge items until this is fixed.",
            retryable: true,
          });
        }
      } else {
        previewConciergeRate = await getConciergeBookingRate();
      }
      // Locked Decision 51: the SAME cap the checkout quote/charge loops read, loaded once —
      // the preview cannot show a total lower than what /api/checkout will actually charge.
      const previewConciergeCap = await getConciergeBookingCap();

      // s13 (ledger `2026-09-13-cart-priceless-gap`): the same statement `GET /api/cart` makes.
      // This quote's own loop prices an unpriceable line at 0 through `resolveItemBaseAmount`,
      // so without this the traveler is quoted a total that silently omits a line they can see.
      // Same predicate, same reason, OMITTED when empty so a fully-priced cart is unchanged.
      const previewUnpriceableItemIds = cartData
        .filter((i: any) => i.service && !hasPublishedPrice(i.service.price))
        .map((i: any) => i.id as string);

      // Ledger `2026-09-25-checkout-request-mode`: the SAME statement `GET /api/cart` makes, through
      // the SAME helper — a line the seller must accept first is named and quoted at nothing,
      // because `POST /api/checkout` refuses it (s13: never a total for a charge that cannot happen).
      const previewRequestOnly = await requestOnlyCartLines(cartData as any[]);

      let previewSubtotal = 0;
      let previewPlatformFeeTotal = 0;
      let previewConciergeFeeTotal = 0;
      let previewSurchargeTotal = 0;
      // B1 (ruling 81): the SAME server-derived surcharge the checkout will charge, so the traveler
      // sees the travel line in the cart BEFORE Pay — the F1 disclosure posture. Pure preview: an
      // out-of-range pickup is NOT refused here (that is the checkout's 400), it simply shows 0.
      const previewSurcharges = await resolveCartSurcharges(cartData);
      // S11 (§14, ledger row 107): the SAME resolver checkout's charge loop calls — a stay's
      // preview cannot quote a number the checkout won't actually charge.
      const previewStayRates = await resolveStayNightlyRates(cartData);
      // Trip Pass waiver aggregation across the cart — same per-item resolver call the checkout's
      // pre-pass makes (resolveTripPassFeeWaiver), summed here because this endpoint's whole
      // response is cart-level aggregates (subtotal/platformFeeTotal/…), not per-item rows.
      let previewWaivedItemCount = 0;
      let previewWouldHaveBeenAmountTotal = 0;
      let previewWaiverBandKey: string | null = null;
      // Ruling 2026-09-02-traveler-fee-applies-everywhere: the per-booking traveler service fee the
      // checkout will ACTUALLY charge — 0 per covered line. Preview and charge ship together, so this
      // MUST use the same resolver + the same per-item coverage the charge loop uses, or the quoted
      // total ≠ the charged total from the traveler's view.
      let previewTravelerFeeChargedTotal = 0;

      for (const item of cartData) {
        if (!item.service) continue;
        if (previewRequestOnly.isRequestOnly(item)) continue;
        // §17/§S11: nights × each night's own materialized rate for a room (§14), else the
        // existing price × quantity.
        const itemPrice = resolveItemBaseAmount(item, previewStayRates);
        let feeCategory = item.service.categoryId
          ? (catSlugMap.get(item.service.categoryId) ?? "default")
          : "default";
        let ownerRolePreview: string | null = null;
        if (item.service.userId) {
          const [providerRow] = await db
            .select({ role: users.role })
            .from(users)
            .where(eq(users.id, item.service.userId))
            .limit(1);
          ownerRolePreview = providerRow?.role ?? null;
        }
        // Canonical vocabulary (shared/roles.ts) — mirrors the checkout loops.
        const isProviderServicePreview = isProviderRole(ownerRolePreview);
        const itemRates = await resolveCommissionRates(
          isProviderServicePreview
            ? { source: "provider", providerId: item.service.userId ?? null }
            : { category: feeCategory, expertId: item.service.userId ?? null }
        );
        // 1C (ruling 69 disposition 6): the PREVIEW must price a direct provider line the same way
        // the charge does, through the SAME `pickOwnerShareRate` precedence — a preview that keeps
        // the pre-1C lane would quote a number the checkout no longer charges. Rails is absent here
        // by construction: this surface has no ref, so it quotes the un-attributed (full) lane, as
        // it always has.
        const { shareRate: itemExpertShare } = pickOwnerShareRate({
          railsShareRate: null,
          direct: await resolveDirectProviderRate({
            serviceOwnerUserId: item.service.userId ?? null,
            ownerRole: ownerRolePreview,
            categoryId: item.service.categoryId ?? null,
            serviceId: item.service.id ?? item.serviceId,
          }),
          legacyShareRate: itemRates.expertShareRate,
        });
        previewSubtotal += itemPrice;
        const itemInsuranceFee = calcInsuranceFee(itemPrice, itemRates, feeCategory);
        previewPlatformFeeTotal += itemPrice * (1 - itemExpertShare) + itemInsuranceFee;
        // Concierge facilitation fee: charged ON TOP of the normal split (mirrors checkout),
        // capped through the SAME `resolveConciergeBookingFee` the checkout charge loop calls
        // (Locked Decision 51) — this preview can never quote higher than checkout will charge.
        const isBookingConciergePreview = previewConciergeLines.isBookingConcierge(item.service);
        if (isBookingConciergePreview) {
          previewConciergeFeeTotal += resolveConciergeBookingFee(
            itemPrice,
            previewConciergeRate,
            previewConciergeCap,
          ).fee;
        }
        // B1: only an ELIGIBLE surcharge is previewed as a charge (an out-of-range pickup shows 0
        // here; the checkout is where it becomes a hard 400).
        const psc = previewSurcharges.get(item.id);
        if (psc?.eligible) previewSurchargeTotal += psc.amount;

        // ── Traveler service fee for THIS line (ruling 2026-09-02) — SAME resolver the charge loop
        // calls, per item, $25 cap per booking. This surface has no rails ref, so the ONLY coverage
        // is Trip Pass (per line, R148 — the line's own plan, owner-verified): a covered line charges 0 and the fee is recorded as a
        // waiver counterfactual; an uncovered line adds the fee to the total. Preview == charge.
        try {
          const previewTripPassCovered = tripPassCoversLine(item, previewTripPassCoveredTripIds);
          const previewFeeResolved = await resolveTravelerServiceFee(itemPrice);
          const previewFeeCharged = previewTripPassCovered ? 0 : previewFeeResolved.amount;
          previewTravelerFeeChargedTotal += previewFeeCharged;
          if (previewTripPassCovered && previewFeeResolved.amount > 0) {
            previewWaivedItemCount += 1;
            previewWouldHaveBeenAmountTotal += previewFeeResolved.amount;
            previewWaiverBandKey = previewFeeResolved.bandKey ?? previewWaiverBandKey;
          }
        } catch (tpFeeErr: any) {
          console.error("Fee preview: traveler-fee resolution failed for an item:", tpFeeErr?.message ?? tpFeeErr);
        }
      }

      const previewSurcharge = Math.round(previewSurchargeTotal * 100) / 100;
      // Ruling 2026-09-02: the traveler service fee the checkout will charge (0 total when the whole
      // cart is covered). It is a term of the quoted total, so preview and charge agree.
      const previewTravelerFee = Math.round(previewTravelerFeeChargedTotal * 100) / 100;
      const previewWaivedTotal = Math.round(previewWouldHaveBeenAmountTotal * 100) / 100;
      res.json({
        subtotal: Math.round(previewSubtotal * 100) / 100,
        platformFeeTotal: Math.round(previewPlatformFeeTotal * 100) / 100,
        conciergeFeeTotal: Math.round(previewConciergeFeeTotal * 100) / 100,
        travelSurcharge: previewSurcharge,
        // The traveler service fee actually added to the charge (a disclosed line, like travelSurcharge).
        travelerFee: previewTravelerFee,
        // Ledger 2026-09-08-cart-fee-line: the SAME `composeTravelerCharge` the charge composes,
        // so the preview cannot quote a number the checkout will not charge. `platformFeeTotal` is
        // still resolved and still disclosed above (it is what the provider is paying, and the
        // effective-rate readers use it) — it is no longer added to the traveler's total.
        total: composeTravelerCharge({
          subtotal: previewSubtotal,
          conciergeFee: previewConciergeFeeTotal,
          surchargeTotal: previewSurcharge,
          travelerFee: previewTravelerFee,
        }),
        itemCount: cartData.filter(i => i.service).length,
        // The Trip Pass waiver — now a REAL reduction (ruling 2026-09-02): billedOnDirectPathToday is
        // true, `wouldHaveBeenAmountTotal` is the fee the pass suppressed, and `label` is the line the
        // cart shows the traveler. null when no line sits on an OWN plan with an active pass (R148).
        tripPassFeeWaiver: previewWaivedItemCount > 0
          ? {
              waived: true,
              basis: "trip_pass",
              bandKey: previewWaiverBandKey,
              itemCount: previewWaivedItemCount,
              wouldHaveBeenAmountTotal: previewWaivedTotal,
              billedOnDirectPathToday: true,
              label: `$${previewWaivedTotal.toFixed(2)} service fee — covered by Trip Pass`,
            }
          : null,
        // s13 (ledger `2026-09-13-cart-priceless-gap`): OMITTED when empty, so a fully-priced
        // cart's response is unchanged. When present, the quote above does not cover these lines
        // and `POST /api/checkout` will refuse the cart until they are removed.
        ...(previewUnpriceableItemIds.length > 0
          ? {
              unpriceableItemIds: previewUnpriceableItemIds,
              unpriceableReason: PRICELESS_LISTING_REFUSAL.reason,
            }
          : {}),
        ...previewRequestOnly.named,
      });
    } catch (err) {
      console.error("Fee preview error:", err);
      res.status(500).json({ message: "Fee preview failed" });
    }
  });

  // Get contract details

router.get("/api/invoices/my", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      const invoices = await storage.getInvoicesByCustomer(getUserId(req)!);
      res.json(invoices);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get invoices", error: error.message });
    }
  });

  // =============================================
  // AI Usage & Cost Tracking Endpoints (Admin)
  // =============================================

  // Get AI usage summary with cost breakdown

router.post("/api/stripe/connect/onboard", isAuthenticated, async (req, res) => {
    try {
      // Honest degrade (§13): without a live Stripe key every call below throws a raw
      // Stripe SDK auth error, which the catch below would otherwise surface as a
      // generic 500. Never fake a connected/ready status — tell the earner plainly.
      if (!getStripeSecretKey()) {
        return res.status(503).json({ error: "stripe_unavailable", message: "Payouts onboarding is not yet available. Please check back soon." });
      }
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      // Full earner set (shared/roles.ts): the previous ['expert','service_provider'] pair
      // locked local_expert / travel_expert / event_planner out of payout onboarding entirely.
      if (!isEarnerRole(user.role)) {
        return res.status(403).json({ error: "Only experts and providers can onboard for payouts" });
      }

      const existing = await storage.getUserStripeAccount(userId);
      if (existing.stripeAccountId && existing.stripeAccountStatus === 'active') {
        return res.status(400).json({ error: "Stripe account already active" });
      }

      const { stripeConnectService } = await import('../services/stripe-connect.service');
      let accountId = existing.stripeAccountId;
      if (!accountId) {
        const result = await stripeConnectService.createConnectedAccount(
          // Connect account type follows the role FAMILY (any expert-family role → 'expert'),
          // not the bare string — local_expert/travel_expert/event_planner are experts here.
          userId, user.email!, isExpertRole(user.role) ? 'expert' : 'provider', (user as any).name || undefined
        );
        accountId = result.accountId;
        await storage.updateUserStripeAccount(userId, accountId!, 'onboarding_incomplete');
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const link = await stripeConnectService.createOnboardingLink(
        accountId!,
        `${baseUrl}/stripe/connect/return`,
        `${baseUrl}/stripe/connect/refresh`
      );
      res.json({ url: link.url, accountId });
    } catch (error: any) {
      console.error('Stripe Connect onboard error:', error);
      res.status(500).json({ message: "Failed to start Stripe onboarding", error: error.message });
    }
  });


router.get("/api/stripe/connect/status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });

      const account = await storage.getUserStripeAccount(userId);
      if (!account.stripeAccountId) {
        return res.json({ connected: false, status: 'not_connected' });
      }
      // Honest degrade (§13): an account was previously connected but the key is now
      // absent (e.g. this environment) — report the last-known DB status rather than
      // calling Stripe and surfacing a raw SDK error, or worse, faking "active".
      if (!getStripeSecretKey()) {
        return res.json({ connected: true, accountId: account.stripeAccountId, status: account.stripeAccountStatus ?? 'unknown', degraded: true });
      }

      const { stripeConnectService } = await import('../services/stripe-connect.service');
      const status = await stripeConnectService.getAccountStatus(account.stripeAccountId);

      if (status.status !== account.stripeAccountStatus) {
        await storage.updateUserStripeAccount(userId, account.stripeAccountId, status.status);
      }

      res.json({
        connected: true,
        accountId: account.stripeAccountId,
        ...status,
      });
    } catch (error: any) {
      console.error('Stripe Connect status error:', error);
      res.status(500).json({ message: "Failed to check Stripe status", error: error.message });
    }
  });


router.get("/api/stripe/connect/dashboard", isAuthenticated, async (req, res) => {
    try {
      // Honest degrade (§13): same reasoning as onboard/status above.
      if (!getStripeSecretKey()) {
        return res.status(503).json({ error: "stripe_unavailable", message: "Payouts onboarding is not yet available. Please check back soon." });
      }
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });

      const account = await storage.getUserStripeAccount(userId);
      if (!account.stripeAccountId) {
        return res.status(400).json({ error: "No Stripe account connected" });
      }

      const { stripeConnectService } = await import('../services/stripe-connect.service');
      const link = await stripeConnectService.createLoginLink(account.stripeAccountId);
      res.json({ url: link.url });
    } catch (error: any) {
      console.error('Stripe dashboard link error:', error);
      res.status(500).json({ message: "Failed to create dashboard link", error: error.message });
    }
  });


router.get("/stripe/connect/return", (req, res) => {
    // Email-auth sessions store role at req.user.claims.role; Replit-auth at req.user.role.
    const role = (req.user as any)?.role ?? (req.user as any)?.claims?.role;
    if (isProviderRole(role)) return res.redirect("/provider/settings?stripe=connected");
    if (isExpertRole(role)) return res.redirect("/expert/settings?stripe=connected");
    res.redirect("/dashboard?stripe=connected");
  });


router.get("/stripe/connect/refresh", (req, res) => {
    // Email-auth sessions store role at req.user.claims.role; Replit-auth at req.user.role.
    const role = (req.user as any)?.role ?? (req.user as any)?.claims?.role;
    if (isProviderRole(role)) return res.redirect("/provider/settings?stripe=refresh");
    if (isExpertRole(role)) return res.redirect("/expert/settings?stripe=refresh");
    res.redirect("/dashboard?stripe=refresh");
  });

  // === Admin Payouts Management ===


router.get("/api/booking-fee-config", async (req, res) => {
    try {
      const category = (req.query.category as string) || "default";
      // Forward the SAME context the checkout charge resolves with (category +
      // per-expert override id + early-adopter/provider id) — not a generic default —
      // so display == charge for the SAME booking context, not merely same-source.
      // The charge loop above calls resolveCommissionRates({ category: feeCategory,
      // expertId: service.userId }); this mirrors those inputs.
      const expertId = (req.query.expertId as string) || null;
      const providerId = (req.query.providerId as string) || null;
      // Canonical source: fee_bands via the commission resolver. Previously read
      // booking_fee_configs directly, which diverged from the charge once Phase 1.3
      // made fee_bands canonical (12% fallback on prod, where the table was absent).
      // feeConfigFromRates is the single shared mapper, so source + conversion can't
      // drift. Insurance still loads from booking_fee_configs inside the resolver.
      const rates = await resolveCommissionRates({ category, expertId, providerId });
      res.json(feeConfigFromRates(rates));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─── Phase 1.4: GET /api/fee-bands/:bandKey (public; read-only) ──────────────
  // Returns the live default_rate for a fee_bands row. Used by client-side
  // pricing surfaces (optimize.tsx, etc.) so admin edits propagate without redeploy.
  // Percent bands return rate as a fraction (0.25 = 25 %); flat bands return rate
  // as USD dollars (49.99 = $49.99). The rateType field disambiguates. // fee-literal-ok: comment example, fee resolves from config
// CP-2 (ledger `2026-10-16-cp2-public-copy`): the platform rates the fee resolver applies today to
// an expert sale and a provider line, for the public "keep N%" copy. Public, read-only; a rate the
// resolver cannot state as one number is null (§13).
router.get("/api/fee-policies/keep-rates", async (_req, res) => {
    try {
      const { resolvePublicKeepRates } = await import("../services/earn-keep-rates.service");
      res.setHeader("Cache-Control", "public, max-age=60");
      return res.json(await resolvePublicKeepRates());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

router.get("/api/fee-bands/:bandKey", async (req, res) => {
    try {
      const bandKey = String(req.params.bandKey || "").trim();
      if (!bandKey || bandKey.length > 100) {
        return res.status(400).json({ error: "Invalid bandKey" });
      }
      const band = await storage.getFeeBandByKey(bandKey);
      if (band) {
        // Cache for 60 s — same TTL as the server-side resolver cache.
        res.setHeader("Cache-Control", "public, max-age=60");
        return res.json(band);
      }
      return res.status(404).json({ error: "Band not found", bandKey });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─── Earner payout setup (ledger 2026-10-23-payout-setup-server) ─────────────
  // Own row only. The session user id is the only address. The handle is not logged.
  router.get("/api/me/payout-setup", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ error: "not_authenticated", message: "Not authenticated" });
    try {
      const result = await readOwnPayoutSetup(userId);
      if (!result.ok) return res.status(result.status).json({ error: result.error, message: result.message });
      return res.json(result.setup);
    } catch (error: any) {
      console.error("payout setup read failed", { code: error?.code ?? null });
      return res.status(500).json({ error: "payout_setup_read_failed", message: "Failed to read payout setup" });
    }
  });

  router.put("/api/me/payout-setup", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ error: "not_authenticated", message: "Not authenticated" });
    try {
      const write = validatePayoutSetupWrite(req.body);
      if (!write.ok) return res.status(400).json({ error: write.error, message: write.message });
      const result = await saveOwnPayoutSetup(userId, {
        payoutMethodType: write.payoutMethodType,
        payoutHandle: write.payoutHandle,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error, message: result.message });
      return res.json(result.setup);
    } catch (error: any) {
      console.error("payout setup save failed", { code: error?.code ?? null });
      return res.status(500).json({ error: "payout_setup_save_failed", message: "Failed to save payout setup" });
    }
  });

  // ─── Self-service payout request (provider/expert) ───────────────────────────
  // The payout MODEL OF RECORD stays admin-initiated processing (Payout rail note). This
  // only lets an earner REQUEST a payout of their own cleared balance; the request lands as
  // a `pending` payout in the admin queue, which an admin processes via the already-audited,
  // idempotency-safe Stripe transfer (PATCH /api/admin/payouts/:id, §15 FIX 1). No new
  // payout mechanics. Buildable now that the escrow spine defines a real "available" balance
  // (releasable earnings) — the reason self-service was deferred is resolved.
  // Minimum floor mirrors the admin path threshold — single-sourced (MONEY_MAP F-7).

  router.post("/api/payouts/request", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const isProvider = isProviderRole(user.role);
      const isExpert = isExpertRole(user.role);
      if (!isProvider && !isExpert) {
        return res.status(403).json({ error: "Only providers and experts can request payouts" });
      }

      // Session user only. Earnings and payout setup stay writable; the request does not.
      if (await payoutEmailVerificationDenial(db, userId)) {
        return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
      }

      // §13: the admin processing step (PATCH /api/admin/payouts/:id) already refuses to
      // transfer to a recipient without an active Stripe Connect account — but only AFTER
      // the earner has already been told "Payout requested" and the request sits in the
      // admin queue with no way back to explain why it stalled. Surface the same honest,
      // actionable block up front so a not-ready earner learns why immediately instead of
      // a request that can never be fulfilled. §14: read is session-scoped (own account).
      // A complete paypal/other method passes this block and still only creates a pending
      // row — this handler does not call Stripe or any other payout API. The row lock
      // inside the insert re-checks the same decision.
      const payoutDecision = decidePayoutRequest(await readPayoutFacts(userId));
      if (payoutDecision.action === "block") {
        return res.status(400).json({ error: payoutDecision.error, message: payoutDecision.message });
      }

      // §15: one open request at a time. Three sub-cases:
      //
      // (A) FRESH pending/processing (age ≤ STALE_PAYOUT_PROCESSING_DAYS) → 409.
      //
      // (B) STALE processing (age > STALE_PAYOUT_PROCESSING_DAYS) → 409 with contactSupport.
      //     A 'processing' row means the admin has the row in hand; a Stripe transfer could
      //     have been issued out-of-band. Do NOT auto-cancel — the earner must contact support.
      //     The Money page already shows a 7-day "Contact support" nudge for these rows.
      //
      // (C) STALE pending (age > STALE_PAYOUT_PROCESSING_DAYS) → atomic supersession.
      //     'pending' rows have never been claimed for a Stripe transfer (the claim guard in
      //     storage.ts only promotes pending→processing at the moment a completed attempt fires).
      //     Safe to cancel. The cancellation and the new INSERT happen in ONE DB transaction
      //     with a conditional UPDATE (WHERE status='pending') so a concurrent admin claim
      //     between our read and the tx causes the UPDATE to return 0 rows, which rolls back
      //     the entire tx and returns 409 to the earner to retry. The claimForProcessing guards
      //     also exclude 'failed' (storage.ts task-1193 fix) so a superseded row can never
      //     have Stripe money moved against it.
      const existing = isProvider
        ? await storage.getProviderPayouts(userId)
        : await storage.getExpertPayouts(userId);

      // (A) Fresh open payout — normal duplicate gate.
      const freshOpen = existing.find(
        (p: any) => (p.status === "pending" || p.status === "processing") && !isPayoutStale(p),
      );
      if (freshOpen) {
        return res.status(409).json({
          error: "payout_request_pending",
          message: "You already have a payout request awaiting review.",
          payout: freshOpen,
        });
      }

      // (B) Stale processing — cannot auto-cancel; Stripe transfer may have been issued.
      const staleProcessing = existing.find(
        (p: any) => p.status === "processing" && isPayoutStale(p),
      );
      if (staleProcessing) {
        return res.status(409).json({
          error: "payout_processing_stale",
          message:
            `Your payout has been in processing for over ${STALE_PAYOUT_PROCESSING_DAYS} days. ` +
            `Please contact support to resolve it before a new request can be submitted.`,
          payout: staleProcessing,
          contactSupport: true,
        });
      }

      // (C) Stale pending — safe to supersede atomically.
      const stalePending = existing.filter(
        (p: any) => p.status === "pending" && isPayoutStale(p),
      );

      // §14: amount is SERVER-DERIVED from the earner's releasable balance, never from the
      // body (a self-service withdrawal of the user's OWN cleared balance — money-derive-ok).
      const summary = isProvider
        ? await storage.getProviderEarningsSummary(userId)
        : await storage.getExpertEarningsSummary(userId);
      const amountCents = Math.round((summary.available ?? 0) * 100); // money-derive-ok: own cleared balance
      if (amountCents <= 0) {
        return res.status(400).json({ error: "no_balance", message: "You have no available balance to withdraw." });
      }
      // Ledger 90 (FP-5, S2): the threshold is max(platform floor, this earner's own configured
      // minimum). The floor is never lowered; a stricter preference is respected. §14: the
      // preference is READ SERVER-SIDE from the earner's own settings row — it is never taken from
      // req.body, and it can only ever RAISE the bar on the caller's own withdrawal, never lower a
      // floor or move an amount. Experts have no settings row today, so they get the bare floor.
      const settingsRow = isProvider
        ? await storage.getProviderSettings(userId) // money-derive-ok: own settings row, session-scoped
        : null;
      const minimumCents = effectivePayoutMinimumCents(settingsRow?.minimumPayoutAmount);
      if (amountCents < minimumCents) {
        const isOwnPreference = minimumCents > MIN_PAYOUT_CENTS;
        return res.status(400).json({
          error: "below_minimum",
          minimumCents,
          platformFloorCents: MIN_PAYOUT_CENTS,
          source: isOwnPreference ? "provider_setting" : "platform_floor",
          message: isOwnPreference
            ? `Your payout minimum is set to $${(minimumCents / 100).toFixed(2)} in Settings (the platform floor is $${MIN_PAYOUT_DOLLARS.toFixed(2)}). Your available balance is $${(amountCents / 100).toFixed(2)}.`
            : `The minimum payout is $${(minimumCents / 100).toFixed(2)}. Your available balance is $${(amountCents / 100).toFixed(2)}.`,
        });
      }

      const amount = (amountCents / 100).toFixed(2);

      // requestedAt is DB-defaulted (defaultNow) — not in the insert type, so it's omitted here.
      let payout: any;
      if (stalePending.length > 0) {
        // (C) Atomic supersession: cancel stale pending row(s) and create replacement in ONE tx.
        // The conditional UPDATE (WHERE status='pending') is the guard against a concurrent admin
        // claim between our read above and this tx: if 0 rows are updated the tx rolls back and
        // we return 409 so the earner can retry.
        const supersessionNote =
          `Automatically superseded after ${STALE_PAYOUT_PROCESSING_DAYS} days with no admin resolution. ` +
          `A fresh payout request was submitted by the earner on ${new Date().toISOString()}. ` +
          `No Stripe transfer was issued for this row.`;
        try {
          payout = await db.transaction(async (tx) => {
            const held = await lockPayoutRequestDecision(tx, userId);
            if (held.action === "block") {
              throw Object.assign(new Error("payout_request_blocked"), { code: held.error, clientMessage: held.message });
            }
            if (await payoutEmailVerificationDenial(tx, userId)) {
              throw Object.assign(new Error("email_verification_required"), { code: "email_verification_required" });
            }
            for (const stale of stalePending) {
              const cancelled = isProvider
                ? await tx
                    .update(providerPayouts)
                    .set({ status: "failed", notes: supersessionNote })
                    .where(and(eq(providerPayouts.id, stale.id), eq(providerPayouts.status, "pending")))
                    .returning()
                : await tx
                    .update(expertPayouts)
                    .set({ status: "failed", failureReason: supersessionNote })
                    .where(and(eq(expertPayouts.id, stale.id), eq(expertPayouts.status, "pending")))
                    .returning();
              if (cancelled.length === 0) {
                // Admin claimed this payout concurrently — our window closed. Roll back.
                throw Object.assign(
                  new Error("Stale payout was claimed concurrently — please try again."),
                  { code: "concurrent_claim" },
                );
              }
              console.info(
                `[payouts] superseded stale pending ${isProvider ? "provider" : "expert"} payout ` +
                `${stale.id} (age > ${STALE_PAYOUT_PROCESSING_DAYS}d)`,
              );
            }
            // Create the replacement inside the same transaction.
            if (isProvider) {
              const [inserted] = await tx
                .insert(providerPayouts)
                .values({ providerId: userId, amount, status: "pending", notes: "Requested by provider (superseded stale)" })
                .returning();
              return inserted;
            } else {
              const [inserted] = await tx
                .insert(expertPayouts)
                .values({ expertId: userId, amount, status: "pending", metadata: { source: "self_request_superseded" } })
                .returning();
              return inserted;
            }
          });
        } catch (txErr: any) {
          if (txErr.code === "concurrent_claim") {
            return res.status(409).json({
              error: "payout_request_pending",
              message: "Your payout was just picked up for processing. Please try again in a moment.",
            });
          }
          if (txErr.code === "email_verification_required") {
            return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
          }
          if (txErr.code === "stripe_not_connected" || txErr.code === "payout_setup_incomplete") {
            return res.status(400).json({ error: txErr.code, message: txErr.clientMessage });
          }
          throw txErr;
        }
      } else {
        // No stale pending rows. Lock the users row and insert in one transaction so a
        // concurrent clear of payout setup cannot land a payout the hold already refused.
        try {
          payout = await db.transaction(async (tx) => {
            const held = await lockPayoutRequestDecision(tx, userId);
            if (held.action === "block") {
              throw Object.assign(new Error("payout_request_blocked"), { code: held.error, clientMessage: held.message });
            }
            if (await payoutEmailVerificationDenial(tx, userId)) {
              throw Object.assign(new Error("email_verification_required"), { code: "email_verification_required" });
            }
            if (isProvider) {
              const [inserted] = await tx
                .insert(providerPayouts)
                .values({ providerId: userId, amount, status: "pending", notes: "Requested by provider" })
                .returning();
              return inserted;
            }
            const [inserted] = await tx
              .insert(expertPayouts)
              .values({ expertId: userId, amount, status: "pending", metadata: { source: "self_request" } })
              .returning();
            return inserted;
          });
        } catch (txErr: any) {
          if (txErr.code === "email_verification_required") {
            return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
          }
          if (txErr.code === "stripe_not_connected" || txErr.code === "payout_setup_incomplete") {
            return res.status(400).json({ error: txErr.code, message: txErr.clientMessage });
          }
          throw txErr;
        }
      }

      res.status(201).json({ ...payout, requesterType: isProvider ? "provider" : "expert" });
    } catch (error: any) {
      console.error("Error creating payout request:", error);
      res.status(500).json({ error: "Failed to submit payout request" });
    }
  });

  // ─── Payout history (task #142) ───────────────────────────────────────────────
  // §14: earner + role are derived from the session, never from a query/body param — this returns
  // ONLY the caller's own payouts (role-aware provider/expert), reusing the existing storage reads
  // that already back the admin queue. No admin data leakage — there is no id/userId input at all.
  router.get("/api/payouts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const isProvider = isProviderRole(user.role);
      const isExpert = isExpertRole(user.role);
      if (!isProvider && !isExpert) {
        return res.status(403).json({ error: "Only providers and experts have payout history" });
      }

      const payouts = isProvider
        ? await storage.getProviderPayouts(userId)
        : await storage.getExpertPayouts(userId);

      res.json(payouts.map((p: any) => ({ ...p, requesterType: isProvider ? "provider" : "expert" })));
    } catch (error: any) {
      console.error("Error fetching payout history:", error);
      res.status(500).json({ error: "Failed to fetch payout history" });
    }
  });

// ─── Smart Lead Routing: the HTTP door is RETIRED, deliberately ──────────────────────────────
// (punchlist V-32, ledger `2026-09-15-v32-v33-leads-door-item-read-gate`.)
//
// A `// POST /api/leads/route — score experts and auto-assign` comment stood here with no handler
// under it: the body lived at `server/routes.ts:18777` until the June 2026 route-defragmentation
// commit `a8d7a8bf2`, which carried the comment across and left the handler behind, so the door
// answered 404 for three months while its own comment claimed it existed. It is NOT restored, and
// the comment is removed so the file stops describing a route it does not serve.
//
// WHY RETIRED RATHER THAN REPAIRED. A door whose job is "score experts and auto-assign" would be a
// SECOND author of the advisor row. Locked Decision 42 D7 rules ONE advisor-add rail
// (`POST /api/trips/:tripId/advisors` → `upsertTripAdvisorRow`) and Locked Decision 32 routes a
// LEAD through `POST /api/expert-requests`, which creates the `expert_requests` row and then runs
// `leadRoutingService.routeLead` itself, stamping the assignment and calling
// `ensureTripAdvisorRow` — the same one author. `scripts/check-advisor-row-author.cjs` would refuse
// a new insert here anyway (ledger `2026-09-04-advisor-row-one-author`). Restoring the door would
// re-create the derivation-drift shape §18 rule 1 names, for a rail two ratified ones already
// serve.
//
// `server/services/lead-routing.service.ts` is UNTOUCHED and stays live: what was missing was the
// HTTP door, not the scoring logic, and it has real importers
// (`server/routes/booking-actions.ts`, `server/services/content-matching.service.ts`).
// Do not re-add `/api/leads/route`.

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/memberships/checkout — memberships increment 2
// (ledger `2026-09-21-membership-checkout`)
//
// Starts a Stripe subscription Checkout Session for a recurring plan. Increment 1 landed the
// RECORDING half first on purpose; this is the collecting half, and it GRANTS NOTHING — the
// membership row is written later by the signature-verified webhook, through increment 1's one
// atomic upsert.
//
// §19 — THE BODY IS A PICK-BASED ALLOWLIST AND IT ADMITS EXACTLY ONE FIELD. `.strict()` REFUSES
// an unknown key rather than silently stripping it, so a request carrying `priceId`, `amount`,
// `userId`, `interval` or `currency` is rejected outright instead of being quietly ignored — the
// difference matters, because silent stripping is how a caller comes to believe it set something.
// There is no denylist schema anywhere on this rail: nothing derived from `createInsertSchema`
// reaches it, so a column added to `plans` later is not client-settable BY DEFAULT.
//
// §14 — the actor is `getUserId(req)`; no identity is read from the body. No amount is read from
// anywhere at all: the Stripe Price is the authority on what is charged.
//
// While PLUS_SALES_ENABLED is off — the default, and the state today — this answers 403
// `sales_disabled` before touching the database or Stripe.
// ─────────────────────────────────────────────────────────────────────────────
const membershipCheckoutBody = z
  .object({ planKey: z.string().min(1).max(64) })
  .strict();

/** Refusal → HTTP status. A misconfiguration is OURS (500); the rest are the caller's or the gate's. */
const MEMBERSHIP_CHECKOUT_STATUS: Record<string, number> = {
  sales_disabled: 403,
  plan_not_subscribable: 400,
  plan_unavailable: 404,
  already_member: 409,
  price_not_configured: 500,
  stripe_error: 502,
};

router.post("/api/memberships/checkout", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ message: "Authentication required" });

  // WG-1: Plus is not sold in traveler waitlist mode. Run before parsing the body or calling Stripe.
  const waitlistGate = await waitlistPurchaseDecisionFor(userId);
  if (!waitlistGate.allowed) {
    return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
  }

  const parsed = membershipCheckoutBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "planKey is required", reason: "invalid_body" });
  }

  const result = await startMembershipCheckout({ userId, planKey: parsed.data.planKey });

  if (!result.ok) {
    const status = MEMBERSHIP_CHECKOUT_STATUS[result.reason] ?? 400;
    // `detail` is operator-facing and names the refusal; it carries no key material and no amount.
    return res.status(status).json({ message: result.detail, reason: result.reason });
  }

  // The session id is returned for the client to correlate; the URL is where the member goes.
  return res.json({ url: result.url, sessionId: result.sessionId });
});

export default router;
