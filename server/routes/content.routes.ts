import { verifyTripOwnership } from '../utils/trip-ownership';
import { toPublicPartnerProducts } from "../services/public-partner-product";
import { claimFreeDraft, promoteFreeDraft, releaseFreeDraft, freeDraftRefusalBody, freeDraftStatus, FREE_DRAFT_REFUSAL_STATUS } from "../services/free-draft-cap.service";
import { optimizedItinerariesGate } from "../config/optimized-itineraries.config";
import { cityPhotoCredit, cityPhotoFor } from "@shared/city-photos";
import { freeDraftCopy } from "@shared/free-draft-cap";
import { bannedCopyPromptLine, sanitizePartnerCardCopy } from "@shared/banned-copy";
import { zodErrorBody } from "../utils/zod-error-body";
import { getTripRole } from "../utils/trip-role";
import { demoSeedsAllowed, demoSeedSkipMessage } from "../seeds/lib/demo-seed-gate";
import { getUserId, requireDbAdmin } from "../utils/auth";
import { eraseGuestDataOnHostDelete } from "../jobs/guestDataRetention";
import { isCustomVenueOwner, scopeTripFilter } from '../utils/custom-venue-owner';
import { sanitizeStringFields, sanitizeText } from '../utils/text-sanitizer';
import { withQueryTimer } from '../utils/queryTimer';
import { affiliateProductsPage, parsePagination } from '../utils/pagination';
import { toPublicServiceListing, toPublicListing, publicRouteSummary } from '../utils/public-service-listing';
import { viewerSeesExactLocation, cityNeighborhoodNames } from '../services/listing-location-access.service';
import { isConciergePoolAccount } from '../services/expert-routability';
import { listingOwnerIsPublic, withoutUnapprovedOwnerListings } from '../services/public-listing-owner';
import { dedupedRequest, callWithCircuitBreaker } from '../utils/requestDeduplication';
import { sanitizeAiProviderFailure, retryAfterSecondsFromError } from '../utils/ai-error-sanitizer';
import { aiFailureResponse } from '../services/ai-upstream-errors';
import {
  normalizeGeneratedEstimatedCost,
  normalizeGeneratedItineraryPayload,
  parseGeneratedActivityDurationMinutes,
  MAX_GENERATED_DESTINATION_CHARS,
  MAX_GENERATED_SPECIAL_REQUEST_CHARS,
  validateGeneratedItineraryDateRange,
  validateGeneratedItineraryTextLength,
} from "../utils/generated-itinerary";
import { Router } from "express";
import {
  DISCOVER_IMPRESSION_WINDOWS,
  loadDiscoverImpressions,
  loadEarnerDiscoverImpressions,
  resolveClickAttribution,
} from "../services/discover-impressions.service";
import { UNKNOWN_THEME_MESSAGE, parseDiscoverThemeParam } from "@shared/experience-themes";
import { parseServiceTypeQuery, UNKNOWN_SERVICE_TYPE_MESSAGE } from "@shared/service-type-query";
import { conciergeListingExtras, loadListingConciergeTasks } from "../services/concierge-listing.service";
import { resolveThemeIdsBySlug } from "../services/experience-themes.service";
import { db } from "../db";
import { storage } from "../storage";
import { reFinalizeIfCurrentlyFinal } from "../services/trip-finalize.service";
import { markLinkedItemBooked } from "../services/partner-item-write.service";
import { api } from "@shared/routes";
import {
  bookingAgentStatusRefusal,
  isHumanPurchaseBookingAgentStatus,
  isHumanSettableBookingAgentStatus,
} from "@shared/booking-agent-vocabulary";
// The booking-agent CLAIM (ledger `2026-09-08-assignment-is-claimed`) — the gate, the atomic write
// and the classification of a lost race live in ONE module; this router is its thin adapter.
import {
  BOOKING_AGENT_CLAIM_MESSAGE,
  BOOKING_AGENT_CLAIM_STATUS,
  claimBodySchema,
  bookingRequestWriteStanding,
  claimBookingRequest,
} from "../services/booking-agent-claim.service";
import { z } from "zod";
import { trackFunnelEvent } from "../utils/funnelTracker";
import { FREE_DRAFT_RUN_EVENT, SLIP_FUNNEL_STAGE, freeDraftRunEventData } from "../services/free-draft-event";
import {
  ANCHOR_NEEDED_ERROR,
  ANCHOR_NEEDED_MESSAGE,
  ANCHOR_NEEDED_STATUS,
  decideDraftBasis,
  draftBasisKey,
  draftBasisLine,
  draftBasisPromptBlock,
  heldSlotsFor,
  withoutHeldItems,
  withoutHotelWording,
  type DraftBasis,
  type HeldSlot,
} from "@shared/draft-basis";
import { draftBasisInputs } from "../services/plan-option-sets.service";
import { logBannedCopyDrops, newBannedCopyDrops, sanitizeCanonicalItems, sanitizeGeneratedPlan } from "../utils/ai-draft-sanitize";
import { coveringEventsForTrip } from "../services/content-facts/covering-events";
import { healthFlags, healthEgressFlags, healthMapsCaps, healthKeyPresence } from "../services/runtime-flags";
import { readHotelSupply } from "../services/hotel-supply.service";
import { enrichPlanItems } from "../services/content-facts/place-facts.service";
import { isAuthenticated } from "../replit_integrations/auth";
import { waitlistPurchaseDecisionFor } from "../services/waitlist-purchase-gate";
import { TRAVELER_WAITLIST, TRAVELER_WAITLIST_MESSAGE } from "@shared/launch-signup";
import { requireVerifiedEmail } from "../services/verified-email-action-gate";
import { aiRateLimiter, strictRateLimiter } from "../infrastructure/rate-limiter";
import { geocodeAddress } from "../utils/geocode";
import { EgressBlockedError } from "../utils/egress-guard";
import { RobotsDisallowedError } from "../utils/robots-txt";
import { buildAttributedAffiliateUrl } from "../services/affiliate-attribution.service";
import { dispatchPaymentTrigger } from "../automations/payments/runtime";
// §16: live-feed DTOs never ship partner URLs to the client — they are vaulted server-side and
// replaced with opaque bookingTokens the booking-agent rail resolves back (affiliate-url-vault).
import { vaultAndStripItems, mintBookingTokens, resolveBookingToken, type VaultedBooking } from "../services/affiliate-url-vault.service";
import { toPublicFeverEvents, toPublicFeverEvent, FEVER_PROVIDER } from "../services/fever-public";
import { getProviderHealth } from "../services/provider-health.service";
import { getBuildInfo } from "../services/build-info";
import { readMigrationState } from "../services/migration-state";
// L23 (brief §11.5, ruling 9): the ONE author of a buy button, shipped on the payload.
import { buildListingBuyAction, buildListingBuyActions, listingBuyFacts, resolveBuyerState } from "../services/buy-action-payload";
import { applyPropertyLocationPrivacy } from "../services/property-location-privacy.service";
import { nightDatesInclusive } from "../services/availability-materializer.service";
import { attachRolesNeeded } from "../services/occasion-roles.service";
import { isContentLocale, effectiveSourceLocale } from "../services/service-translation.service";
// Demand-signal writer (ratified §10/§11/§12 build, migration 189's demand_signal_events).
// Fire-and-forget: never awaited, never allowed to fail the host request (see its own header).
import { logDemandSignal } from "./demand.routes";
import {
  verifyBookingRequest,
  VerificationInFlightError,
  VerificationThrottledError,
} from "../services/booking-verification.service";

// Additive-only honesty seam (provider-health task): looks up a single provider's CURRENT registry
// status for a per-source catalog response. Never restructures the response — callers spread the
// result into the existing `{items, total}` shape as an extra optional field a client can ignore.
function sourceStatusField(provider: string): { sourceStatus: { status: string; configured: boolean; retired: boolean; detail: string | null } } | {} {
  const entry = getProviderHealth().find((p) => p.provider === provider);
  if (!entry) return {};
  return {
    sourceStatus: {
      status: entry.status,
      configured: entry.configured,
      retired: entry.retired,
      detail: entry.lastDetail,
    },
  };
}
import {
  dbHealthCheckWithin, getServiceOfferingTypes, getExpertOfferingTypes,
  getFeedCompositionConfig, insertContactSubmission, getAdminUserIds,
  getUserById, insertExpertChat, insertChatNotification,
  insertAiBlueprint, getProviderCountsByCategory, getExperienceTypeById,
  getDefaultServiceTemplates, getServiceTemplateById, insertAiInteraction,
  getReviewById, flagReview, getLocalExpertUsers, getRoutableLocalExpertUsers, getApprovedExpertForms,
  insertExpertMatchScore, getCachedDestinationIntelligence,
  getCachedDestinationIntelligenceWithDates, insertDestinationIntelligence,
  insertDestinationIntelligenceStrict, insertAiGeneratedItinerary,
  getAiItinerariesForUser, getAiItineraryById,
  insertItineraryComparison, saveGeneratedItinerarySnapshot, updateItineraryComparisonStatus,
  stampAiGeneratedItineraryTrip,
  getActiveProviderServices, getDestinationEventsByCity,
  getAiDiscoveredGemById,
  getAffiliateProductsByIds, getContentRegistryByIds,
  getAffiliateProductsByLocation, getContentRegistryByLocation,
  insertAffiliateClick, getPlatformStats, getFeaturedTestimonials,
  insertSearchAnalytics, insertPageViewAnalytics, insertBookingFunnelAnalytics,
  insertActivityBookingAnalytics, insertTripAnalyticsEnhanced,
  getTripAnalyticsEnhancedByTripId, updateTripAnalyticsEnhanced,
  getAdminUserByEmail, insertUser, getFirstUser,
  getAllDestinationEvents, insertHelpGuideTrips, insertTouristPlacesSearch,
  insertContentImpression, getDemandCountsForCity,
  filterOutAwayOwners,
} from "../services/content-query.service";
import {
  resolveAiDraftEligibility,
  aiDraftRefusalBody,
  isAiDraftSlipHasItemsError,
  AI_DRAFT_REFUSAL_ERROR,
  AI_DRAFT_REFUSAL_MESSAGE,
  AI_DRAFT_REFUSAL_STATUS,
} from "../services/ai-draft-eligibility";
import { hasExistingConversation, isBlockedBetween } from "../services/messages.service";
import { checkMessageRateLimit } from "../infrastructure/message-rate-limiter";
import { refuseUnverifiedTravelerContact } from "../services/verified-email-action-gate";
import { broadcastToUser } from "../websocket";
import { dispatchMessagingEvent } from "../automations/messaging/runtime";
import { eq, and, or, like, ilike, sql, desc, count, ne, inArray, isNotNull, asc, gte, lte } from "drizzle-orm";
import { trendScoreAgeReport } from "@shared/trend-display";
import { trendScoreMaxAgeHours } from "../config/trend-display.config";
// NOTE: db is intentionally NOT imported here. All raw queries use content-query.service.ts or storage.
import Anthropic from "@anthropic-ai/sdk";
import { 
  users, contactSubmissions, helpGuideTrips, touristPlaceResults, touristPlacesSearches, 
  aiBlueprints, vendors, insertVendorSchema,
  insertLocalExpertFormSchema, insertServiceProviderFormSchema,
  insertProviderServiceSchema, insertServiceCategorySchema,
  insertServiceSubcategorySchema, insertFaqSchema,
  insertServiceTemplateSchema, insertServiceBookingSchema, insertServiceReviewSchema,
  itineraryComparisons, itineraryVariants, itineraryVariantItems, itineraryVariantMetrics,
  userExperienceItems, userExperiences, providerServices, cartItems, trips,
  serviceBookings, serviceReviews, reviewModerationLogs, notifications, wallets, creditTransactions, serviceProviderForms, serviceOfferingTypes,
  insertCustomVenueSchema, insertGeneratedItinerarySchema, insertUserExperienceSchema, userExperienceStartTimeSchema, userExperienceBudgetSchema,
  userExperienceHostNoteSchema, userExperienceVenueAddressSchema, userExperienceRsvpBySchema,
  insertUserExperienceItemSchema,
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
  bundleComponents,
  vendorAvailabilitySlots,
} from "@shared/schema";
import {
  TAB_CONTENT_TYPE_MAP,
  TAB_AFFILIATE_CATEGORIES,
  SURFACE_DEFAULT_CONTENT_TYPES,
  SURFACE_DEFAULT_AFFILIATE_CATEGORIES,
  SURFACE_SLUGS,
} from "@shared/content-surface-map";
// S10 (Gate G4): the ONE bundle delivery-method derivation, shared with the write path
// (provider.routes.ts) — read time re-derives from the components that are STILL visible on this
// read rather than trusting the stored column, which can drift after a component is paused or
// un-approved without the bundle itself ever being edited.
import { deriveBundleDeliveryMethod as deriveBundleDeliveryMethodFromMethods } from "@shared/bundle-delivery-method";
import { contentOriginFor, CONTENT_ORIGIN_TRAVELER_LABEL } from "@shared/content-origin";
import { generateOptimizedItineraries, getComparisonWithVariants, selectVariant } from "../itinerary-optimizer";
import { viatorService } from "../services/viator.service";
import { cacheService } from "../services/cache.service";
import { cacheSchedulerService } from "../services/cache-scheduler.service";
import { claudeService } from "../services/claude.service";
import { getTransitRoute, getMultipleTransitRoutes, TransitRequestSchema } from "../services/routes.service";
import { aiOrchestrator } from "../services/ai-orchestrator";
import { buildAnchorPromptBlock, validateAnchorConflicts } from "../services/smart-sequencing.service";
import { canonicalWithinFlightWindows, daysWithinFlightWindows } from "../utils/draft-flight-windows";
import { feverService } from "../services/fever.service";
import { partnerEventsCacheService } from "../services/partner-events-cache.service";
import { expertMatchScores, aiGeneratedItineraries, destinationIntelligence, localExpertForms, expertAiTasks, aiInteractions, destinationEvents, travelPulseTrending, travelPulseCities, travelPulseHappeningNow, serviceCategories, visaRequirementsCache, expertServiceOfferings, expertServiceCategories, cityNeighborhoods, travelPulseHiddenGems, providerNeighborhoodCoverage } from "@shared/schema";
import { coordinationService } from "../services/coordination.service";
import { vendorManagementService } from "../services/vendor-management.service";
import { budgetService, BudgetValidationError } from "../services/budget.service";
import { itineraryIntelligenceService } from "../services/itinerary-intelligence.service";
import { emergencyService } from "../services/emergency.service";
import { experienceCatalogService } from "../services/experience-catalog.service";
import { opportunityEngineService } from "../services/opportunity-engine.service";
import { aiUsageService } from "../services/ai-usage.service";
import { sanitizeUserForRole, sanitizeBookingForExpert, canSeeFullUserData, createPublicProfile, getDisplayName, redactContactInfo, omitFields } from "../utils/data-sanitizer";
import { transportLegs, sharedItineraries, mapsExportCache, expertUpdatedItineraries, affiliateProducts, affiliatePartners, contentRegistry } from "@shared/schema";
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
  type CommissionRates,
  serviceCategorySlugToFeeCategory,
} from "../services/commission";
import instagramRoutes from "./instagram";
import bookingsRoutes from "./bookings";
import bookingActionsRoutes from "./booking-actions";
import messagesRouter from "./messages";
import myItineraryRoutes from "./my-itinerary.routes";
import transportHubRoutes from "./transport-hub.routes";
import plancardRoutes from "./plancard.routes";
import identityRoutes from "./identity.routes";
import webhooksRoutes from "./webhooks.routes";
import { affiliateClicks } from "@shared/schema";
import { isExpertRole, isAdminRole } from "@shared/roles";
import { travelPulseService } from "../services/travelpulse.service";
import { omitTravelerSeasonalFields } from "../services/travelpulse-traveler-projection";
import { travelPulseScheduler } from "../services/travelpulse-scheduler.service";
import { trackAnthropicResponse } from "../services/ai-cost-tracker";
import { sanitizeInput } from "../utils/sanitize";
import { scrubTravelpayoutsToken } from "../services/travelpayouts/travelpayouts-client";
import { affiliateProductNotPausedWhere, contentRegistryNotPausedWhere } from "../services/partner-pause.service";
import { visibleListingImage } from "../services/place-photo-blocks.service";

const router = Router();

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

function boundedJson(maxChars: number) {
  return z.unknown().refine((value) => {
    try {
      const encoded = JSON.stringify(value);
      return encoded === undefined || encoded.length <= maxChars;
    } catch {
      return false;
    }
  }, `JSON value must be at most ${maxChars} characters`);
}

const aiBlueprintRequestSchema = z.object({
  eventType: z.string().trim().min(1).max(80).default("vacation"),
  destination: z.string().trim().min(1).max(200).default("To be determined"),
  travelers: z.coerce.number().int().min(1).max(50).default(2),
  startDate: z.string().trim().max(32).optional(),
  endDate: z.string().trim().max(32).optional(),
  budget: z.union([z.string().trim().max(100), z.number().nonnegative().max(100_000_000)]).optional(),
  preferences: boundedJson(5_000).optional(),
}).strict();

const aiChatRequestSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(4_000),
  }).strict()).min(1).max(30).refine(
    (messages) => messages.reduce((total, message) => total + message.content.length, 0) <= 12_000,
    "Combined message content must be at most 12000 characters",
  ),
  tripContext: boundedJson(8_000).optional(),
}).strict();

const optimizeExperienceRequestSchema = z.object({
  experienceType: z.string().trim().min(1).max(100),
  destination: z.string().trim().max(200).optional(),
  date: z.string().trim().max(32).optional(),
  selectedServices: z.array(z.object({
    name: z.string().trim().max(200).optional(),
    provider: z.string().trim().max(200).optional(),
    price: z.union([z.number().nonnegative().max(100_000_000), z.string().trim().max(50)]).optional(),
    category: z.string().trim().max(100).optional(),
  }).strict()).max(50).default([]),
  preferences: boundedJson(5_000).optional(),
}).strict();

function sendValidationError(res: any, error: z.ZodError) {
  return res.status(400).json({
    message: "Validation failed",
    errors: error.errors.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  });
}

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

// serviceCategorySlugToFeeCategory is imported from services/commission (one definition, §18 rule 1).


function mapFeverCategoryToEventTypeLocal(category: string): string {
  return mapFeverCategoryToEventType(category);
}

// Public, unauthenticated. `build` carries the SAME object `GET /api/version` returns — ONE
  // resolver (`server/services/build-info.ts`), so a deploy check reading either endpoint gets
  // the same answer (§18 rule 1). It is a commit sha and a timestamp: not a secret, and
  // deliberately not an env dump. §13: `commit: null` + `source: "unknown"` when nothing could
  // name the build — a fabricated sha would be compared, match nothing, and blame the code.
  // Present when the database is down too: "which build is up" is the question a
  // platform healthcheck asks. HTTP stays 200 — a Neon wake-up is not a dead process.
  // `migrations: null` is still not a publish pass (ledger `2026-09-29-health-last-migration`).
  router.get("/api/health", async (_req, res) => {
    const build = getBuildInfo();
    // Ledger `2026-09-30-health-flags` (+ `2026-10-04-health-flight-flag`): operator switches as booleans only — never a value.
    const flags = healthFlags();
    // Step 9c D6 (ledger `2026-10-07-step9c-leg-options`): each Maps caller's effective daily cap, beside the switches.
    const mapsCaps = healthMapsCaps();
    const egress = healthEgressFlags();
    // P0-b item 6: whether the Maps key is SET — a boolean, never the value.
    const keys = healthKeyPresence();
    try {
      const ok = await dbHealthCheckWithin();
      if (ok) {
        // Ledger `2026-09-29-health-last-migration`: the database's own migration state, read
        // from `schema_migrations` in registry order (§20 — read, never inferred). A failed read
        // is `null`, never "current" (§13), and never fails the health answer itself.
        const migrations = await readMigrationState(db).catch(() => null);
        // Ledger `2026-09-29-travelpulse-hygiene`: how old the newest trend score is, so a
        // stopped ingestion is visible from the probe rather than from a stale rail. A failed
        // read reports no age (§13) and never fails the health answer.
        const newestScore = await db
          .execute(sql`SELECT MAX(computed_at) AS newest FROM trend_scores`)
          .then((r: any) => (r.rows ?? r)[0]?.newest ?? null)
          .catch(() => null);
        const trendScores = trendScoreAgeReport(newestScore, trendScoreMaxAgeHours());
        // Item 3 (ledger `2026-10-10-health-hotel-supply`): rankable hotel supply per live market, report
        // only. A failed read is `null` (§13) and never fails the health answer.
        const supply = { hotels: await readHotelSupply().catch(() => null) };
        res.json({ status: "ok", db: true, timestamp: new Date().toISOString(), build, flags, egress, mapsCaps, keys, migrations, trendScores, supply });
      } else {
        res.status(200).json({ status: "degraded", db: false, timestamp: new Date().toISOString(), build, flags, egress, mapsCaps, keys, migrations: null, trendScores: null, supply: null });
      }
    } catch {
      res.status(200).json({ status: "degraded", db: false, timestamp: new Date().toISOString(), build, flags, egress, mapsCaps, keys, migrations: null, trendScores: null, supply: null });
    }
  });

router.get("/api/status", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // ─── Phase 7: Offering type catalogs (public; read-only) ─────────────────────
  // Powers /earn — the traveler/onboarding page that lists what providers and
  // experts can offer. Phase 2 seeded these tables (75 provider + 39 expert rows).
  // No auth: pre-signup discovery surface.

  // GET /api/offering-types/services?market=kyoto
  // Returns active service_offering_types. Optional ?market filter intersects
  // marketScoped (universal rows always included).
  router.get("/api/offering-types/services", async (req, res) => {
    try {
      const market = typeof req.query.market === "string" ? req.query.market.trim() : null;
      const rows = await getServiceOfferingTypes(market);
      // 5-min cache — catalog data drifts slowly; admin edits show up promptly.
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // GET /api/offering-types/experts?tier=advisory
  // Returns active expert_offering_types. Optional ?tier filter.
  router.get("/api/offering-types/experts", async (req, res) => {
    try {
      const tier = typeof req.query.tier === "string" ? req.query.tier.trim() : null;
      const rows = await getExpertOfferingTypes(tier);
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // GET /api/feed-composition-config — public read of the Discover feed
  // composition knobs (Discover Feed Composition Brief): recommendation
  // cadence, wanted-slot cap/spacing, honest-disclosure label copy. These are
  // admin rows, not hardcode: platform_settings keys
  //   feed_rec_cadence, feed_wanted_slot_max, feed_wanted_slot_spacing,
  //   feed_rec_label, feed_rec_affiliate_label
  // upserted via PATCH /api/admin/platform-settings/:settingKey. Missing rows
  // fall back to code defaults. Short cache so admin edits show promptly.
  router.get("/api/feed-composition-config", async (_req, res) => {
    const defaults = {
      recCadence: 4,
      wantedSlotMax: 2,
      wantedSlotSpacing: 6,
      recommendedLabel: "Picked for your days",
      affiliateLabel: "Paid partner",
    };
    try {
      const configRows = await getFeedCompositionConfig();
      const rows = new Map(
        configRows.map((r: any) => [String(r.setting_key), String(r.setting_value)]),
      );
      const intOr = (key: string, dflt: number, min: number): number => {
        const v = Number(rows.get(key));
        return Number.isFinite(v) && v >= min ? Math.floor(v) : dflt;
      };
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json({
        recCadence: intOr("feed_rec_cadence", defaults.recCadence, 1),
        wantedSlotMax: intOr("feed_wanted_slot_max", defaults.wantedSlotMax, 0),
        wantedSlotSpacing: intOr("feed_wanted_slot_spacing", defaults.wantedSlotSpacing, 1),
        recommendedLabel: rows.get("feed_rec_label") || defaults.recommendedLabel,
        affiliateLabel: rows.get("feed_rec_affiliate_label") || defaults.affiliateLabel,
      });
    } catch {
      // platform_settings may not exist on fresh installs — defaults keep the feed composing.
      res.json(defaults);
    }
  });

  // Contact form endpoint
  const contactSchema = z.object({
    name: z.string().min(1, "Name is required").max(100),
    email: z.string().email("Invalid email"),
    phone: z.string().optional(),
    subject: z.string().min(1, "Subject is required").max(200),
    message: z.string().min(10, "Message must be at least 10 characters").max(2000),
    preferredContactMethod: z.enum(["email", "phone"]).optional(),
  });


router.post("/api/contact", strictRateLimiter, async (req, res) => {
    try {
      const input = sanitizeStringFields(contactSchema.parse(req.body));

      // Persist the submission
      const submission = await insertContactSubmission({
        name: input.name,
        email: input.email,
        phone: input.phone || null,
        subject: input.subject,
        message: input.message,
        reason: (input as any).reason || null,
        preferredContactMethod: input.preferredContactMethod || null,
        source: (input as any).source || "contact_page",
        ipAddress: (req.ip || req.socket.remoteAddress || "").toString().slice(0, 45),
        userAgent: (req.headers["user-agent"] || "").toString().slice(0, 500),
      });

      // Notify all admins (fire & forget)
      try {
        const adminIds = await getAdminUserIds();
        for (const admin of adminIds.map(id => ({ id }))) {
          try {
            await storage.createNotification({
              userId: admin.id,
              type: "contact_submission",
              title: `New ${(input as any).reason || "Contact"} Inquiry`,
              message: `${input.name} (${input.email}): ${input.subject}`,
              relatedId: submission.id,
              relatedType: "contact_submission",
              data: {
                submissionId: submission.id,
                name: input.name,
                email: input.email,
                subject: input.subject,
                reason: (input as any).reason,
              },
            });
          } catch (notifErr) {
            console.error(`Failed to notify admin ${admin.id}:`, notifErr);
          }
        }
      } catch (notifyErr) {
        console.error("Failed to notify admins of contact submission:", notifyErr);
      }

      res.status(200).json({
        success: true,
        submissionId: submission.id,
        message: "Thank you for your message. We'll get back to you soon!"
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Validation failed", 
          errors: err.errors.map(e => ({ field: e.path.join('.'), message: e.message }))
        });
      }
      console.error("Contact form error:", err);
      res.status(500).json({ message: "Failed to submit contact form" });
    }
  });
  
  // Start a chat with an expert

router.post("/api/chat/start", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { expertId, message, tripId } = req.body;

      if (!expertId) {
        return res.status(400).json({ message: "Expert ID is required" });
      }

      // Verify expert exists
      const expert = await getUserById(expertId);
      if (!expert) {
        return res.status(404).json({ message: "Expert not found" });
      }

      // Row 101: unknown expert stays 404. Refusal is before the rate-limit increment,
      // the chat insert, the notification, and the fan-out. An earner sender is allowed.
      if (await refuseUnverifiedTravelerContact(res, userId, expertId)) return;

      // Messaging rate limit — this endpoint opens NEW conversations, so cold-contact
      // throttling is the relevant guard here.
      const isNewConversation = !(await hasExistingConversation(userId, expertId));
      const rate = checkMessageRateLimit({ senderId: userId, recipientId: expertId, isNewConversation, peerIp: req.ip });
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfterSec ?? 60));
        return res.status(429).json({ message: rate.message, scope: rate.scope, retryAfter: rate.retryAfterSec });
      }

      // Block enforcement: reject before any insert or notification if a block exists
      // in either direction so a blocked sender cannot bypass the guard by using this
      // endpoint instead of POST /api/messages or the WebSocket path.
      if (await isBlockedBetween(userId, expertId)) {
        return res.status(403).json({ message: "You cannot send messages to this user." });
      }

      // Create initial chat message
      const chat = await insertExpertChat({
        senderId: userId,
        receiverId: expertId,
        message: message || "Hello, I would like to connect with you.",
      });

      await dispatchMessagingEvent(
        "messaging.message-follow-ons",
        "message.created",
        { messageId: chat.id, senderId: userId, recipientId: expertId },
        { messageId: chat.id, senderId: userId, recipientId: expertId },
        async () => {
          // Create notification for expert
          await insertChatNotification({ userId: expertId, chatId: chat.id, senderId: userId, tripId });
          // Ledger 2026-09-24-earner-email-notifications: the email twin, through the ONE sender.
          void import("../services/activity-email.service").then(async ({ sendActivityEmail, displayNameOf }) =>
            sendActivityEmail({
              recipientId: expertId,
              kind: "new_message",
              actorName: await displayNameOf(userId),
              destination: "messages",
              throttleKey: `${userId}>${expertId}`,
            }),
          );
        },
      );

      // Live-push to the expert's open chat client (same frame shape as the /ws relay).
      const frame = {
        type: "chat",
        id: chat.id,
        senderId: userId,
        recipientId: expertId,
        content: chat.message,
        timestamp: chat.createdAt?.toISOString?.() || new Date().toISOString(),
      };
      await dispatchMessagingEvent(
        "messaging.chat-realtime-fanout",
        "chat.realtime.requested",
        frame,
        { recipientId: expertId, messageId: chat.id, transport: "http" },
        () => broadcastToUser(expertId, frame),
      );

      res.status(201).json({
        message: "Chat started successfully",
        chatId: chat.id,
        chat,
      });
    } catch (error) {
      console.error("Error starting chat:", error);
      res.status(500).json({ message: "Failed to start chat" });
    }
  });

  // Instagram API routes
router.use("/api/instagram", instagramRoutes);

  // Bookings API routes - Stripe payments, availability, pricing
router.use("/api/bookings", bookingsRoutes);

  // Booking Actions API routes - Expert Review, Save, Share
router.use("/api", bookingActionsRoutes);
router.use("/api/messages", messagesRouter);

  // My Itinerary routes - final itinerary view with smart sequencing
router.use(myItineraryRoutes);

  // Transport Hub routes - booking interface for transport legs
router.use(transportHubRoutes);

  // PlanCard routes - change tracking, comments, structured day data
router.use(plancardRoutes);

  // Identity verification routes (Stripe Identity + Persona KYB)
router.use("/api/identity", identityRoutes);
  // Webhook handlers for Stripe Identity and Persona — mounted at /api/webhooks
router.use("/api/webhooks", webhooksRoutes);

  // Trips Routes

router.post("/api/generated-itineraries", isAuthenticated, async (req, res) => {
    try {
      const parseResult = insertGeneratedItinerarySchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Invalid itinerary data", 
          errors: parseResult.error.errors 
        });
      }
      
      const { tripId, itineraryData, status } = parseResult.data;
      
      const trip = await storage.getTrip(tripId);
      if (!trip) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const userId = getUserId(req)!;
      if (trip.userId !== userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const itinerary = await storage.createGeneratedItinerary({
        tripId,
        itineraryData: itineraryData || {},
        status: status || "generated",
      });
      
      res.status(201).json(itinerary);
    } catch (err) {
      console.error("Error saving generated itinerary:", err);
      res.status(500).json({ message: "Failed to save itinerary" });
    }
  });

  // Request expert booking assistance
  const expertBookingRequestSchema = z.object({
    tripId: z.string().optional(),
    notes: z.string().optional().default(""),
    serviceId: z.string().optional(),
    bookingMetadata: z.record(z.any()).optional(),
  });


router.get("/api/generated-itineraries/:tripId", isAuthenticated, async (req, res) => {
    try {
      const trip = await storage.getTrip(req.params.tripId);
      if (!trip) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const userId = getUserId(req)!;
      if (trip.userId !== userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const itinerary = await storage.getGeneratedItineraryByTripId(req.params.tripId);
      if (!itinerary) {
        return res.status(404).json({ message: "Itinerary not found" });
      }
      res.json(itinerary);
    } catch (err) {
      console.error("Error fetching generated itinerary:", err);
      res.status(500).json({ message: "Failed to fetch itinerary" });
    }
  });

  // Tourist Places Routes

router.post("/api/ai/generate-blueprint", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }
    try {
      const { eventType, destination, travelers, startDate, endDate, budget, preferences } =
        aiBlueprintRequestSchema.parse(req.body);

      const prompt = `You are an expert travel planner. Create a detailed trip blueprint for the following:
      
Event Type: ${eventType || 'vacation'}
Destination: ${destination || 'To be determined'}
Number of Travelers: ${travelers || 2}
Dates: ${startDate || 'flexible'} to ${endDate || 'flexible'}
Budget: ${budget || 'moderate'}
Special Preferences: ${JSON.stringify(preferences || {})}

Please provide a comprehensive travel blueprint in JSON format with this structure:
{
  "title": "Trip title",
  "overview": "Brief trip overview",
  "estimatedBudget": { "min": number, "max": number, "currency": "USD" },
  "recommendedDuration": { "days": number, "nights": number },
  "highlights": ["highlight1", "highlight2", ...],
  "itinerary": [
    {
      "day": 1,
      "title": "Day title",
      "description": "Day overview",
      "activities": [
        { "time": "<HH:MM AM/PM>", "title": "Activity", "description": "Description", "estimatedCost": 50 }
      ],
      "meals": { "breakfast": "suggestion", "lunch": "suggestion", "dinner": "suggestion" },
      "accommodation": "Hotel recommendation"
    }
  ],
  "packingList": ["item1", "item2"],
  "travelTips": ["tip1", "tip2"],
  "recommendedVendors": [
    { "type": "hotel", "name": "Hotel Name", "reason": "Why recommended" }
  ]
}
${bannedCopyPromptLine()}`;

      const completion = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 4000,
        system: "You are a professional travel planning assistant. Always respond with valid JSON.",
        messages: [
          { role: "user", content: prompt }
        ],
      });
      trackAnthropicResponse(completion, { sourceType: "ai_traveler" });

      const blueprintContent = completion.content[0]?.type === "text" ? completion.content[0].text : null;
      let blueprintData: unknown = {};
      try {
        blueprintData = blueprintContent ? JSON.parse(blueprintContent) : {};
      } catch {
        return res.status(502).json({ message: "The blueprint could not be read" });
      }

      const blueprint = await insertAiBlueprint({ userId, eventType: eventType || 'vacation', destination, blueprintData });

      res.status(201).json(blueprint);
    } catch (error) {
      if (error instanceof z.ZodError) return sendValidationError(res, error);
      console.error("Error generating blueprint:", error);
      res.status(500).json({ message: "Failed to generate blueprint" });
    }
  });

  // AI Chat Endpoint for Trip Planning

router.post("/api/ai/chat", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }
    try {
      const { messages, tripContext } = aiChatRequestSchema.parse(req.body);

      const systemPrompt = `You are an expert travel advisor assistant for Traveloure. 
You help users plan trips, answer questions about destinations, provide recommendations for hotels, restaurants, activities, and help with wedding/honeymoon/special event planning.
${tripContext ? `Current trip context: ${JSON.stringify(tripContext)}` : ''}
Be friendly, helpful, and provide specific actionable advice. If recommending specific places, provide names and brief descriptions.`;

      // Transform messages to ensure proper Anthropic format with alternation
      const anthropicMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
      for (const m of messages || []) {
        const role = m.role as "user" | "assistant";
        const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
        const lastRole = anthropicMessages.length > 0 ? anthropicMessages[anthropicMessages.length - 1].role : null;
        if (lastRole === role) {
          anthropicMessages[anthropicMessages.length - 1].content += "\n" + content;
        } else {
          anthropicMessages.push({ role, content });
        }
      }
      
      // Ensure first message is from user
      if (anthropicMessages.length === 0 || anthropicMessages[0].role !== "user") {
        anthropicMessages.unshift({ role: "user", content: "Hello, I need help with travel planning." });
      }

      const completion = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 1500,
        system: systemPrompt,
        messages: anthropicMessages,
      });
      trackAnthropicResponse(completion, { sourceType: "ai_chat" });

      const response = completion.content[0]?.type === "text" ? completion.content[0].text : "I'm sorry, I couldn't process your request.";
      res.json({ response });
    } catch (error) {
      if (error instanceof z.ZodError) return sendValidationError(res, error);
      console.error("Error in chat:", error);
      res.status(500).json({ message: "Failed to process chat request" });
    }
  });

  // Experience AI Optimization endpoint
  // Restricted to admin/expert only (CON-A.P1): full LLM optimization is delivered to
  // travelers via the gated paid path (/api/optimization-payments → /confirm), not here.

router.post("/api/ai/optimize-experience", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }
    try {
      const user = await storage.getUser(userId);
      // Full expert family (shared/roles.ts): bare `role !== "expert"` locked out
      // local_expert / travel_expert / event_planner.
      if (!user || (!isAdminRole(user.role) && !isExpertRole(user.role))) {
        return res.status(403).json({ message: "Admin or expert access required" });
      }
      const { experienceType, destination, date, selectedServices, preferences } =
        optimizeExperienceRequestSchema.parse(req.body);
      
      const servicesContext = selectedServices?.map((s: any) => ({
        name: s.name,
        provider: s.provider,
        price: s.price,
        category: s.category
      })) || [];

      const systemPrompt = `You are an expert experience planning optimizer for Traveloure. 
Analyze the user's selected services and provide optimization recommendations.
Experience Type: ${experienceType}
Destination: ${destination || "Not specified"}
Date: ${date || "Flexible"}
Selected Services: ${JSON.stringify(servicesContext)}
Preferences: ${JSON.stringify(preferences || {})}

Provide a comprehensive optimization analysis in JSON format with this structure:
{
  "overallScore": number between 0-100,
  "summary": "Brief summary of the analysis",
  "recommendations": [
    { 
      "type": "timing" | "cost" | "quality" | "logistics" | "alternative",
      "title": "Recommendation title",
      "description": "Detailed recommendation",
      "impact": "high" | "medium" | "low",
      "potentialSavings": number or null
    }
  ],
  "optimizedSchedule": [
    {
      "time": "HH:MM AM/PM",
      "activity": "Activity name",
      "location": "Location",
      "notes": "Any special notes"
    }
  ],
  "estimatedTotal": {
    "original": number,
    "optimized": number,
    "savings": number
  },
  "warnings": ["Any concerns or warnings about the plan"]
}`;

      const completion = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 2000,
        system: systemPrompt,
        messages: [
          { role: "user", content: `Please analyze and optimize my ${experienceType} experience plan.` }
        ],
      });
      trackAnthropicResponse(completion, { sourceType: "ai_optimization" });

      const responseText = completion.content[0]?.type === "text" ? completion.content[0].text : "{}";
      const optimization = JSON.parse(responseText);
      
      res.json(optimization);
    } catch (error) {
      if (error instanceof z.ZodError) return sendValidationError(res, error);
      console.error("Error in experience optimization:", error);
      res.status(500).json({ 
        message: "Failed to optimize experience",
        overallScore: 0,
        summary: "Unable to process optimization request",
        recommendations: [],
        optimizedSchedule: [],
        estimatedTotal: { original: 0, optimized: 0, savings: 0 },
        warnings: ["Optimization service temporarily unavailable"]
      });
    }
  });

  // Vendors Routes

router.get("/api/city-neighborhoods", async (req, res) => {
    try {
      // Reference data — high default (200, also the hard cap) so existing consumers still see
      // the full catalog today, while the response can never grow unbounded.
      const { limit, offset } = parsePagination(req.query, { defaultLimit: 200 });
      // Step 5: an optional `?city=` filter (case-insensitive) — the slip map's neighbourhood shading
      // reads one city's centroids. Absent ⇒ the whole catalog, exactly as before.
      const city = typeof req.query.city === "string" && req.query.city.trim() ? req.query.city.trim() : null;
      const where = city ? sql`lower(${cityNeighborhoods.city}) = lower(${city})` : undefined;
      const [agg] = await db
        .select({ total: count() })
        .from(cityNeighborhoods)
        .where(where);
      const total = Number(agg?.total ?? 0);
      const rows = await db
        .select()
        .from(cityNeighborhoods)
        .where(where)
        .orderBy(cityNeighborhoods.city, cityNeighborhoods.name)
        .limit(limit)
        .offset(offset);
      res.json({ data: rows, total, hasMore: offset + rows.length < total, limit, offset });
    } catch (err) {
      console.error("Error fetching city neighborhoods:", err);
      res.status(500).json({ message: "Failed to fetch neighborhoods" });
    }
  });

  // === Location View aggregation orchestrator (v2 spec §3, §5, §10) ===
  // Thin routing layer that fans out to existing TravelPulse / enriched /
  // recommendation / events services and returns one shaped payload with
  // per-section { data, error } envelopes for graceful degradation.

router.get("/api/discover/location/:city", async (req, res) => {
    try {
      const { city } = req.params;
      const country = typeof req.query.country === "string" ? req.query.country : null;
      const month = req.query.month ? Number(req.query.month) : undefined;
      const year = req.query.year ? Number(req.query.year) : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      // date passthrough harvested from the routes.ts shadow copy — the service's
      // LocationViewOptions.date exists for this route (no behavior change server-side yet).
      const date = typeof req.query.date === "string" ? req.query.date : undefined;
      // CN-1c: the city page (/city/:slug → this payload) can ask for one listing type.
      // Absent means every type. The services section keeps its approved-and-active gate.
      const parsedType = parseServiceTypeQuery(req.query.serviceType);
      if (!parsedType.ok) {
        return res.status(400).json({ message: UNKNOWN_SERVICE_TYPE_MESSAGE });
      }

      const { locationViewService } = await import("../services/location-view.service");
      const payload = await locationViewService.getLocationView(city, country, {
        month,
        year,
        limit,
        date,
        ...(parsedType.serviceType ? { serviceType: parsedType.serviceType } : {}),
      });
      res.set("Cache-Control", "public, max-age=300");
      res.json(payload);
    } catch (err: any) {
      console.error("Error building location view:", err);
      res.status(500).json({ message: "Failed to build location view", error: err?.message });
    }
  });

  // Row 303a — tile detail panel. Facts are sourced or omitted. The store is the held DDL.
  router.get("/api/discover/tiles/:tileId/panel", async (req, res) => {
    const { isTilePanelId } = await import("@shared/tile-detail-panel");
    const tileId = req.params.tileId;
    if (typeof tileId !== "string" || !isTilePanelId(tileId)) {
      res.status(400).json({ reason: "invalid_tile_id" });
      return;
    }
    try {
      const { readTileDetailPanel } = await import("../services/tile-detail-panel.service");
      const panel = await readTileDetailPanel(tileId, new Date());
      res.set("Cache-Control", "private, no-store");
      res.json(panel);
    } catch (err) {
      const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "error";
      console.error(`[tile-panel] read failed (${code})`);
      res.status(500).json({ reason: "panel_read_failed" });
    }
  });

  // === Service Categories Routes ===

  // Get all categories

router.get("/api/service-categories", async (req, res) => {
    const categories = await storage.getServiceCategories();
    res.json(categories);
  });


router.get("/api/service-categories/provider-counts", async (_req, res) => {
    try {
      // Providers don't carry a category column directly — they pick an offering
      // type on /earn (service_provider_forms.offering_type_key), which maps to a
      // service category via service_offering_types.category_key → service_categories.
      // The old query grouped by a NON-EXISTENT service_provider_forms.category_id,
      // so it always threw and the endpoint silently returned {} (empty counts).
      const counts = await db
        .select({
          categoryId: serviceCategories.id,
          count: sql<number>`count(*)::int`,
        })
        .from(serviceProviderForms)
        .innerJoin(
          serviceOfferingTypes,
          eq(serviceOfferingTypes.offeringTypeKey, serviceProviderForms.offeringTypeKey),
        )
        .innerJoin(
          serviceCategories,
          eq(serviceCategories.categoryKey, serviceOfferingTypes.categoryKey),
        )
        .where(eq(serviceProviderForms.status, "approved"))
        .groupBy(serviceCategories.id);
      const map: Record<string, number> = {};
      counts.forEach(c => { if (c.categoryId) map[c.categoryId] = c.count; });
      res.json(map);
    } catch (error: any) {
      console.error("Failed to fetch provider counts:", error?.message || error);
      res.status(500).json({});
    }
  });

  // Create category (admin)

router.post("/api/service-categories", isAuthenticated, async (req, res) => {
    try {
      const user = await storage.getUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertServiceCategorySchema.parse(req.body);
      const category = await storage.createServiceCategory(input);
      res.status(201).json(category);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create category" });
    }
  });

  // Get subcategories for a category

router.get("/api/service-categories/:categoryId/subcategories", async (req, res) => {
    const subcategories = await storage.getServiceSubcategories(req.params.categoryId);
    res.json(subcategories);
  });

  // Create subcategory (admin)

router.post("/api/service-subcategories", isAuthenticated, async (req, res) => {
    try {
      const user = await storage.getUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertServiceSubcategorySchema.parse(req.body);
      const subcategory = await storage.createServiceSubcategory(input);
      res.status(201).json(subcategory);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create subcategory" });
    }
  });

  // === Custom Venues Routes ===
  
  // Get custom venues (with optional filters)

router.get("/api/custom-venues", isAuthenticated, async (req, res) => {
    // §14 applied to READS (ledger `2026-09-05-custom-venues-owner-scope`). This route had NO
    // `isAuthenticated` and took `userId` straight off `req.query`, which the storage layer treats
    // as an OPTIONAL filter — so no `userId` meant no WHERE clause and the response was every
    // custom venue on the table, including rows carrying a private residential address. A caller
    // who did send one could name anybody. The owner now comes from the session and nowhere else.
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const { tripId, experienceType } = req.query;
    // A `userId` in the query is IGNORED, not rejected: a stale client build may still send its
    // own id and 400-ing it would break that client for no safety gain — the value simply never
    // reaches the query. Nothing is logged about it; it is old code, not an attack signal.
    const { limit, offset } = parsePagination(req.query);
    // A tripId only narrows the list, and a foreign one would already match nothing (the owner
    // filter is unconditional). It is still verified rather than passed through, so this route
    // never runs a query keyed on a trip the caller does not own; an unowned or malformed id is
    // treated as ABSENT (the caller's own unfiltered venue list), never as an error.
    const scopedTripId = await scopeTripFilter(tripId, userId, verifyTripOwnership);
    const { venues, total } = await storage.getCustomVenuesPage(
      userId,
      scopedTripId,
      typeof experienceType === "string" && experienceType ? experienceType : undefined,
      limit,
      offset,
    );
    res.json({ data: venues, total, hasMore: offset + venues.length < total, limit, offset });
  });

  // Get single custom venue

router.get("/api/custom-venues/:id", isAuthenticated, async (req, res) => {
    // Same lane: this route was unauthenticated and unowned, so any id (guessed, or harvested from
    // the list hole above) returned somebody else's venue row verbatim.
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const venue = await storage.getCustomVenue(req.params.id);
    // UNDIFFERENTIATED 404 (§13 posture): "does not exist" and "is not yours" are answered
    // identically, so this route cannot be used to probe which venue ids exist.
    if (!isCustomVenueOwner(venue, userId)) {
      return res.status(404).json({ message: "Custom venue not found" });
    }
    res.json(venue);
  });

  // Create custom venue

router.post("/api/custom-venues", isAuthenticated, async (req, res) => {
    try {
      // §14: the owner comes from the SESSION. `insertCustomVenueSchema` used to be `.omit()`-based
      // and this route never stamped a userId, so `req.body.userId` was written verbatim — a caller
      // could birth a venue owned by someone else, who then owns it for the PATCH/DELETE ownership
      // checks below. The schema is now a pick-based allowlist (§19) that cannot carry userId at all;
      // the stamp here is the second layer, so every caller is covered.
      const userId = getUserId(req)!;
      const input = sanitizeStringFields(insertCustomVenueSchema.parse(req.body));
      // A tripId FK only requires the trip to EXIST, not to be yours — verify before attaching.
      if (input.tripId && !(await verifyTripOwnership(input.tripId, userId))) {
        return res.status(403).json({ message: "Not your trip" });
      }
      const venue = await storage.createCustomVenue({ ...input, userId });
      res.status(201).json(venue);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      console.error("Error creating custom venue:", err);
      res.status(500).json({ message: "Failed to create custom venue" });
    }
  });

  // Update custom venue

router.patch("/api/custom-venues/:id", isAuthenticated, async (req, res) => {
    try {
      // Ownership check (IDOR) — harvested from the routes.ts shadow copy (571b593f
      // applied this fix to the dead duplicate; see docs/audits/shadow-route-sweep.md).
      const userId = getUserId(req)!;
      const venue = await storage.getCustomVenue(req.params.id);
      if (!venue) {
        return res.status(404).json({ message: "Custom venue not found" });
      }
      // ONE predicate for all four routes (§18 rule 1) — the hand-written comparison that used to
      // sit here existed on two of the four and was absent from both GETs.
      if (!isCustomVenueOwner(venue, userId)) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const input = sanitizeStringFields(insertCustomVenueSchema.partial().parse(req.body));
      // Same trip check as the create path: the allowlist permits tripId, the FK does not care whose
      // trip it is. (userId is not in the allowlist at all, so a venue can no longer be handed to
      // another account through this route.)
      if (input.tripId && !(await verifyTripOwnership(input.tripId, userId))) {
        return res.status(403).json({ message: "Not your trip" });
      }
      const updated = await storage.updateCustomVenue(req.params.id, input);
      if (!updated) {
        return res.status(404).json({ message: "Custom venue not found" });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update custom venue" });
    }
  });

  // Delete custom venue

router.delete("/api/custom-venues/:id", isAuthenticated, async (req, res) => {
    try {
      // Ownership check (IDOR) — harvested from the routes.ts shadow copy (571b593f).
      const userId = getUserId(req)!;
      const venue = await storage.getCustomVenue(req.params.id);
      if (!venue) {
        return res.status(404).json({ message: "Custom venue not found" });
      }
      if (!isCustomVenueOwner(venue, userId)) {
        return res.status(403).json({ message: "Forbidden" });
      }
      await storage.deleteCustomVenue(req.params.id);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to delete custom venue" });
    }
  });

  // === Experience Types Routes ===
  
  // Slug aliasing for slugs that have NO row of their own. EMPTY on purpose since ledger
  // `2026-09-03-occasion-hygiene`: `romance` and `corporate` used to alias to `date-night` /
  // `corporate-events`, which silently served the wrong template on `/experiences/romance` and
  // `/experiences/corporate` AND hid both rows from the list endpoint — the two occasions ledger
  // `2026-09-03-occasion-switches` seeded for the nav were unreachable by their own slug. A slug
  // may be added here ONLY while it has no `experience_types` row; `occasions.test.ts` O6 fails
  // the build if an alias key is ever a seeded slug.
  const slugAliases: Record<string, string> = {};
  
  function resolveSlug(slug: string): string {
    return slugAliases[slug] || slug;
  }
  
  // Get all experience types (filter out legacy slugs for frontend)

router.get("/api/experience-types", async (req, res) => {
    const types = await storage.getExperienceTypes();
    // Filter out legacy slugs that have been aliased
    const legacySlugs = Object.keys(slugAliases);
    const filteredTypes = types.filter(t => !legacySlugs.includes(t.slug));
    res.json(filteredTypes);
  });

  // Get experience type by slug (with alias resolution)

router.get("/api/experience-types/:slug", async (req, res) => {
    const resolvedSlug = resolveSlug(req.params.slug);
    const type = await storage.getExperienceTypeBySlug(resolvedSlug);
    if (!type) {
      return res.status(404).json({ message: "Experience type not found" });
    }
    res.json(type);
  });

  // Get template steps for an experience type

router.get("/api/experience-types/:id/steps", async (req, res) => {
    const steps = await storage.getExperienceTemplateSteps(req.params.id);
    res.json(steps);
  });

  // Get template tabs with filters for an experience type

router.get("/api/experience-types/:id/tabs", async (req, res) => {
    try {
      const tabs = await storage.getExperienceTemplateTabs(req.params.id);
      res.json(tabs);
    } catch (error) {
      console.error("Error fetching template tabs:", error);
      res.status(500).json({ message: "Failed to fetch template tabs" });
    }
  });

  // Get universal filters for an experience type

router.get("/api/experience-types/:id/universal-filters", async (req, res) => {
    try {
      const filters = await storage.getExperienceUniversalFilters(req.params.id);
      res.json(filters);
    } catch (error) {
      console.error("Error fetching universal filters:", error);
      res.status(500).json({ message: "Failed to fetch universal filters" });
    }
  });

  // === Experience Catalog API ===

  // Search unified experience catalog across all providers

router.get("/api/catalog/search", async (req, res) => {
    try {
      const { 
        destination, 
        query, 
        priceMin, 
        priceMax, 
        rating, 
        sortBy, 
        limit, 
        offset,
        providers,
        type,
        experienceTypeSlug,
        tabSlug
      } = req.query;

      const validContentTypes = ["activity", "event", "hotel", "flight", "poi", "transfer", "safety", "restaurant"] as const;
      type ContentType = typeof validContentTypes[number];
      const parsedTypes: ContentType[] | undefined = type
        ? (type as string).split(",").filter((t): t is ContentType => validContentTypes.includes(t as ContentType))
        : undefined;

      const result = await experienceCatalogService.searchCatalog({
        destination: destination as string | undefined,
        query: query as string | undefined,
        priceMin: priceMin ? parseFloat(priceMin as string) : undefined,
        priceMax: priceMax ? parseFloat(priceMax as string) : undefined,
        rating: rating ? parseFloat(rating as string) : undefined,
        sortBy: sortBy as "popular" | "price_low" | "price_high" | "rating" | undefined,
        limit: limit ? parseInt(limit as string) : undefined,
        offset: offset ? parseInt(offset as string) : undefined,
        providers: providers ? (providers as string).split(",") : undefined,
        type: parsedTypes && parsedTypes.length > 0 ? parsedTypes : undefined,
        experienceTypeSlug: experienceTypeSlug as string | undefined,
        tabSlug: tabSlug as string | undefined,
      });

      // §16: partner URLs never reach the client — vaulted server-side, tokens out.
      res.json({ ...result, items: await vaultAndStripItems(result.items) });
    } catch (error) {
      console.error("Catalog search error:", error);
      res.status(500).json({ message: "Failed to search catalog" });
    }
  });

  // Hybrid catalog search with SERP fallback

router.get("/api/catalog/search-hybrid", async (req, res) => {
    try {
      const { hybridCatalogSearchQuerySchema } = await import("@shared/schema");
      const parseResult = hybridCatalogSearchQuerySchema.safeParse(req.query);
      
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: parseResult.error.flatten().fieldErrors
        });
      }

      const result = await experienceCatalogService.searchWithSerpFallback(parseResult.data);

      // §16: partner URLs never reach the client — vaulted server-side, tokens out.
      res.json({ ...result, items: await vaultAndStripItems(result.items) });
    } catch (error) {
      console.error("Hybrid catalog search error:", error);
      res.status(500).json({ message: "Failed to search catalog" });
    }
  });

  // Get experience type with all tabs and filters

router.get("/api/catalog/templates/:slug", async (req, res) => {
    try {
      const result = await experienceCatalogService.getExperienceTypeWithTabs(req.params.slug);
      if (!result.experienceType) {
        return res.status(404).json({ message: "Experience type not found" });
      }
      res.json(result);
    } catch (error) {
      console.error("Error fetching template:", error);
      res.status(500).json({ message: "Failed to fetch template" });
    }
  });

  // Get single catalog item by ID and type

router.get("/api/catalog/items/:type/:id", async (req, res) => {
    try {
      const item = await experienceCatalogService.getCatalogItem(req.params.id, req.params.type);
      if (!item) {
        return res.status(404).json({ message: "Item not found" });
      }
      // §16: partner URLs never reach the client — vaulted server-side, token out.
      const [safeItem] = await vaultAndStripItems([item]);
      res.json(safeItem);
    } catch (error) {
      console.error("Error fetching catalog item:", error);
      res.status(500).json({ message: "Failed to fetch catalog item" });
    }
  });

  // Get available destinations from all providers

router.get("/api/catalog/destinations", async (req, res) => {
    try {
      // Reference data — high default limit (200 = cap); paged from the deduped in-memory set
      // (its sources are already capped at 100 distinct rows each).
      const { limit, offset } = parsePagination(req.query, { defaultLimit: 200 });
      const destinations = await experienceCatalogService.getDestinations();
      const total = destinations.length;
      const page = destinations.slice(offset, offset + limit);
      res.json({ data: page, total, hasMore: offset + page.length < total, limit, offset });
    } catch (error) {
      console.error("Error fetching destinations:", error);
      res.status(500).json({ message: "Failed to fetch destinations" });
    }
  });

  // === Travelpayouts Provider Routes ===

  // Flights: Aviasales
  // Kiwi (Tequila) is RETIRED as a source — see server/services/travelpayouts/kiwi.service.ts for the
  // evidence (401 against TRAVELPAYOUTS_TOKEN; Tequila closed to new partners in 2023). Aviasales is now
  // the sole source; a `provider=kiwi` request still resolves cleanly to zero items, never an error.

router.get("/api/catalog/flights", isAuthenticated, async (req, res) => {
    try {
      const { searchAviasalesFlights } = await import("../services/travelpayouts/aviasales.service");
      const { origin, destination, departDate, returnDate, currency, limit, provider } = req.query;

      if (!origin) return res.status(400).json({ message: "origin is required" });

      const items = !provider || provider === "aviasales"
        ? await searchAviasalesFlights({ origin: origin as string, destination: destination as string, departDate: departDate as string, returnDate: returnDate as string, currency: currency as string, limit: limit ? parseInt(limit as string) : 10 })
        : [];

      // Health is reported under the REAL provider ("aviasales") — this route previously
      // labeled itself "kiwi", a retired source, which made the honest-empty seam lie.
      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("aviasales") });
    } catch (error) {
      console.error("Flights search error:", error);
      res.status(500).json({ message: "Failed to search flights" });
    }
  });

  // Flights: Kiwi Nomad routing — RETIRED (Kiwi/Tequila is the only nomad source there is; see
  // kiwi.service.ts). Still calls through to searchKiwiNomad so the KIWI_TEQUILA_API_KEY revival seam
  // stays live end-to-end (not just inside the service) — it always returns [] today, so this is
  // presently equivalent to the honest static retired shape, but a future partner key just works
  // without a route change. `retired` reflects whether the seam is currently ACTIVE, not a hardcoded flag.

router.get("/api/catalog/nomad", isAuthenticated, async (req, res) => {
    try {
      const { searchKiwiNomad } = await import("../services/travelpayouts/kiwi.service");
      const { cities, nights_from, nights_to, currency } = req.query;

      if (!cities) return res.status(400).json({ message: "cities[] is required" });

      const cityList = Array.isArray(cities) ? cities as string[] : (cities as string).split(",");
      const items = await searchKiwiNomad({
        cities: cityList,
        nights_in_dst_from: nights_from ? parseInt(nights_from as string) : undefined,
        nights_in_dst_to: nights_to ? parseInt(nights_to as string) : undefined,
        currency: currency as string,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length, retired: !process.env.KIWI_TEQUILA_API_KEY, ...sourceStatusField("kiwi") });
    } catch (error) {
      console.error("Nomad search error:", error);
      res.status(500).json({ message: "Failed to search nomad routes" });
    }
  });

  // Transfers: GetTransfer

router.get("/api/catalog/transfers", isAuthenticated, async (req, res) => {
    try {
      const { searchGetTransferOptions } = await import("../services/travelpayouts/gettransfer.service");
      const { from, to, date, passengers, currency } = req.query;

      if (!from || !to) return res.status(400).json({ message: "from and to are required" });

      const items = await searchGetTransferOptions({
        from: from as string,
        to: to as string,
        date: date as string,
        passengers: passengers ? parseInt(passengers as string) : 2,
        currency: currency as string,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("gettransfer") });
    } catch (error) {
      console.error("Transfers search error:", error);
      res.status(500).json({ message: "Failed to search transfers" });
    }
  });

  // Car Rentals: DiscoverCars

router.get("/api/catalog/cars", isAuthenticated, async (req, res) => {
    try {
      const { searchDiscoverCars } = await import("../services/travelpayouts/discovercars.service");
      const { location, pickup, dropoff, dropoffLocation, currency, limit } = req.query;

      if (!location && !pickup) return res.status(400).json({ message: "location or pickup is required" });
      if (!pickup) return res.status(400).json({ message: "pickup date is required" });
      if (!dropoff) return res.status(400).json({ message: "dropoff date is required" });

      const items = await searchDiscoverCars({
        pickupLocation: (location || pickup) as string,
        pickupDate: pickup as string,
        dropoffDate: dropoff as string,
        dropoffLocation: dropoffLocation as string,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 10,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("discovercars") });
    } catch (error) {
      console.error("Car rental search error:", error);
      res.status(500).json({ message: "Failed to search car rentals" });
    }
  });

  // eSIM: Airalo

router.get("/api/catalog/esim", isAuthenticated, async (req, res) => {
    try {
      const { searchAiraloEsim } = await import("../services/travelpayouts/airalo.service");
      const { country, countryCode, limit } = req.query;

      const items = await searchAiraloEsim({
        country: country as string,
        countryCode: countryCode as string,
        limit: limit ? parseInt(limit as string) : 10,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (error) {
      console.error("eSIM search error:", error);
      res.status(500).json({ message: "Failed to search eSIM plans" });
    }
  });

  // Activities: Tiqets

router.get("/api/catalog/tiqets", isAuthenticated, async (req, res) => {
    try {
      const { searchTiqetsProducts } = await import("../services/travelpayouts/tiqets.service");
      const { destination, city, currency, limit } = req.query;

      const items = await searchTiqetsProducts({
        city: (city || destination) as string,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 20,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("tiqets") });
    } catch (error) {
      console.error("Tiqets search error:", error);
      res.status(500).json({ message: "Failed to search Tiqets products" });
    }
  });

  // Activities: WeGoTrip

router.get("/api/catalog/wegotrip", isAuthenticated, async (req, res) => {
    try {
      const { searchWeGoTripProducts } = await import("../services/travelpayouts/wegotrip.service");
      const { destination, city, limit } = req.query;

      const items = await searchWeGoTripProducts({
        city: (city || destination) as string,
        limit: limit ? parseInt(limit as string) : 20,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("wegotrip") });
    } catch (error) {
      console.error("WeGoTrip search error:", error);
      res.status(500).json({ message: "Failed to search WeGoTrip products" });
    }
  });

  // Activities: Viator discounted feed

// VD-1 (ledger `2026-10-18-viator-direct-live`): the Travelpayouts Viator feed is RETIRED. Viator is
// live only, through `/api/viator/live/products`.
router.get("/api/catalog/viator-feed", isAuthenticated, (_req, res) => {
  res.status(410).json({ message: "The Viator feed is retired; Viator results are live only.", items: [], total: 0 });
});

// Row 305 (CS-3 brief 8, D): catalogue single-search. One box over our listings, checked places, official
// sites, Viator (signed-in only, live, link-out) and hotels (links only); each result carries exactly one
// action and an add-to-plan body. Public read, nothing written; behind the /api/search rate limiter.
router.get("/api/search/catalogue", async (req, res) => {
  try {
    const { searchCatalogue } = await import("../services/catalogue-search.service");
    const city = typeof req.query.city === "string" ? req.query.city : "";
    const query = typeof req.query.q === "string" ? req.query.q : "";
    const result = await searchCatalogue({ city, query, signedIn: !!getUserId(req) });
    res.set("Cache-Control", "private, no-store");
    res.json(result);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "error";
    console.error(`[catalogue-search] failed (${code})`);
    res.status(500).json({ reason: "catalogue_search_failed" });
  }
});

// Row 306 (CS-3 brief 10): the traveler's own selection profile. Session-owned (§14): the owner is the session,
// never the body or the query. While `selection_profile` is off the read answers { enabled: false, traits: [] }.
router.get("/api/me/selection-profile", isAuthenticated, async (req, res) => {
  try {
    const { readSelectionTraits, selectionProfileOn } = await import("../services/selection-profile.service");
    const enabled = await selectionProfileOn();
    const traits = enabled ? await readSelectionTraits(getUserId(req)) : [];
    res.set("Cache-Control", "private, no-store");
    res.json({ enabled, traits });
  } catch (err) {
    console.error(`[selection-profile] read failed (${(err as any)?.code ?? "error"})`);
    res.status(500).json({ reason: "selection_profile_read_failed" });
  }
});

// Reset clears the traveler's own rows. It takes no body; the owner is the session.
router.post("/api/me/selection-profile/reset", isAuthenticated, async (req, res) => {
  try {
    const { resetSelectionProfile } = await import("../services/selection-profile.service");
    const removed = await resetSelectionProfile(getUserId(req)!);
    res.json({ reset: true, removed });
  } catch (err) {
    console.error(`[selection-profile] reset failed (${(err as any)?.code ?? "error"})`);
    res.status(500).json({ reason: "selection_profile_reset_failed" });
  }
});

// VD-1: live Viator product search (Partner API, Basic Access). Nothing is stored; the price is as of
// this request; every item names Viator. Off unless VIATOR_DIRECT_ENABLED=1; Kyoto only.
router.get("/api/viator/live/products", isAuthenticated, async (req, res) => {
  const { searchViatorLive } = await import("../services/viator-live.service");
  const city = typeof req.query.destination === "string" ? req.query.destination : typeof req.query.city === "string" ? req.query.city : "";
  const surface = req.query.surface === "browse" ? "browse" : "expert_picker";
  const limit = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : undefined;
  const result = await searchViatorLive({ city, surface, count: Number.isFinite(limit) ? limit : undefined });
  res.set("Cache-Control", "no-store");
  res.json({ ...result, total: result.items.length });
});

// VD-1 / §16: an outbound open of a live Viator card is recorded (ids only — no Viator content).
const viatorLiveClickBody = z.object({
  productCode: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  tripId: z.string().max(64).optional(),
  surface: z.enum(["browse", "expert_picker"]),
}).strict();
router.post("/api/viator/live/click", isAuthenticated, async (req, res) => {
  const parsed = viatorLiveClickBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid click" });
  try {
    await db.insert(affiliateClicks).values({
      userId: getUserId(req)!,
      tripId: parsed.data.tripId ?? null,
      clickContentType: `viator_live_${parsed.data.surface}`,
      clickContentId: parsed.data.productCode,
      initiatedBy: "user",
    } as any);
  } catch (err) {
    console.warn("[viator-live] click not recorded:", (err as any)?.code ?? "error");
  }
  res.status(204).end();
});

  // Ground transport: Omio

router.get("/api/catalog/ground-transport", isAuthenticated, async (req, res) => {
    try {
      const { searchOmioRoutes } = await import("../services/travelpayouts/omio.service");
      const { origin, destination, limit } = req.query;

      const items = await searchOmioRoutes({
        origin: origin as string,
        destination: destination as string,
        limit: limit ? parseInt(limit as string) : 10,
      });

      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (error) {
      console.error("Ground transport error:", error);
      res.status(500).json({ message: "Failed to search ground transport" });
    }
  });

  // HotelLook RETIRED 2026-08 — Travelpayouts shut down the public Hotellook data API
  // (engine.hotellook.com/api/v2/* return 404; see hotellook.service.ts). The endpoint
  // stays as an explicit empty response so any stale clients don't see a broken 404/500.

router.get("/api/catalog/hotels-look", isAuthenticated, async (_req, res) => {
    res.json({ items: [], total: 0, retired: true });
  });

  // Agoda hotels (instant-connect ⚡)

router.get("/api/catalog/agoda", isAuthenticated, async (req, res) => {
    try {
      const { searchAgoda } = await import("../services/travelpayouts/agoda.service");
      const { destination, checkIn, checkOut, guests, limit } = req.query;
      if (!destination) return res.status(400).json({ message: "destination required" });
      const items = await searchAgoda({
        destination: destination as string,
        checkIn: checkIn as string,
        checkOut: checkOut as string,
        guests: guests ? parseInt(guests as string) : 2,
        limit: limit ? parseInt(limit as string) : 4,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Agoda error:", err);
      res.status(500).json({ message: "Failed to search Agoda" });
    }
  });

  // Booking.com hotels via Travelpayouts affiliate (instant-connect ⚡)

router.get("/api/catalog/booking", isAuthenticated, async (req, res) => {
    try {
      const { searchBooking } = await import("../services/travelpayouts/booking.service");
      const { destination, checkIn, checkOut, guests, limit, currency } = req.query;
      if (!destination) return res.status(400).json({ message: "destination required" });
      const items = await searchBooking({
        destination: destination as string,
        checkIn: checkIn as string,
        checkOut: checkOut as string,
        guests: guests ? parseInt(guests as string) : 2,
        limit: limit ? parseInt(limit as string) : 5,
        currency: currency as string,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Booking.com (TP) error:", err);
      res.status(500).json({ message: "Failed to fetch Booking.com results" });
    }
  });

  // GetYourGuide activities (instant-connect ⚡)

router.get("/api/catalog/activities-gyg", isAuthenticated, async (req, res) => {
    try {
      const { searchGetYourGuide } = await import("../services/travelpayouts/getyourguide.service");
      const { destination, currency, limit } = req.query;
      if (!destination) return res.status(400).json({ message: "destination required" });
      const items = await searchGetYourGuide({
        destination: destination as string,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 12,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length, ...sourceStatusField("getyourguide") });
    } catch (err) {
      console.error("GetYourGuide error:", err);
      res.status(500).json({ message: "Failed to search GetYourGuide" });
    }
  });

  // Klook Asia activities (instant-connect ⚡)

router.get("/api/catalog/klook", isAuthenticated, async (req, res) => {
    try {
      const { searchKlook } = await import("../services/travelpayouts/klook.service");
      const { destination, currency, limit } = req.query;
      if (!destination) return res.status(400).json({ message: "destination required" });
      const items = await searchKlook({
        destination: destination as string,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 6,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Klook error:", err);
      res.status(500).json({ message: "Failed to search Klook" });
    }
  });

  // Travel insurance — SafetyWing (instant-connect ⚡)

router.get("/api/catalog/insurance", isAuthenticated, async (req, res) => {
    try {
      const { searchSafetyWingPlans } = await import("../services/travelpayouts/safetywing.service");
      const { destination, travelers, limit } = req.query;
      const items = await searchSafetyWingPlans({
        destination: destination as string,
        travelers: travelers ? parseInt(travelers as string) : 1,
        limit: limit ? parseInt(limit as string) : 3,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("SafetyWing error:", err);
      res.status(500).json({ message: "Failed to fetch insurance plans" });
    }
  });

  // Busbud bus routes (instant-connect ⚡)

router.get("/api/catalog/bus", isAuthenticated, async (req, res) => {
    try {
      const { searchBusbud } = await import("../services/travelpayouts/busbud.service");
      const { origin, destination, date, passengers, limit, currency } = req.query;
      const items = await searchBusbud({
        origin: (origin as string) || "",
        destination: (destination as string) || "",
        date: date as string,
        passengers: passengers ? parseInt(passengers as string) : 1,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 10,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Busbud error:", err);
      res.status(500).json({ message: "Failed to search Busbud" });
    }
  });

  // Airport transfers — Kiwi Taxi + Welcome Pickups (instant-connect ⚡)

router.get("/api/catalog/airport-transfers", isAuthenticated, async (req, res) => {
    try {
      const { searchKiwiTaxi } = await import("../services/travelpayouts/kiwitaxi.service");
      const { searchWelcomePickups } = await import("../services/travelpayouts/welcomepickups.service");
      const { from, to, destination, date, passengers, limit } = req.query;

      const dest = (to || destination) as string || "";
      const origin = (from as string) || "";

      const [kiwiItems, welcomeItems] = await Promise.all([
        searchKiwiTaxi({ from: origin, to: dest, date: date as string, passengers: passengers ? parseInt(passengers as string) : 2, limit: 3 }),
        searchWelcomePickups({ destination: dest, from: origin, passengers: passengers ? parseInt(passengers as string) : 2, limit: 2 }),
      ]);

      const items = [...kiwiItems, ...welcomeItems];
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Airport transfers error:", err);
      res.status(500).json({ message: "Failed to search airport transfers" });
    }
  });

  // Stasher luggage storage (instant-connect ⚡)

router.get("/api/catalog/luggage-storage", isAuthenticated, async (req, res) => {
    try {
      const { searchStasher } = await import("../services/travelpayouts/stasher.service");
      const { destination, date, days, bags, limit } = req.query;
      if (!destination) return res.status(400).json({ message: "destination required" });
      const items = await searchStasher({
        destination: destination as string,
        date: date as string,
        days: days ? parseInt(days as string) : 1,
        bags: bags ? parseInt(bags as string) : 1,
        limit: limit ? parseInt(limit as string) : 6,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Stasher error:", err);
      res.status(500).json({ message: "Failed to search Stasher" });
    }
  });

  // Rentalcars.com car hire (instant-connect ⚡)

router.get("/api/catalog/rentalcars", isAuthenticated, async (req, res) => {
    try {
      const { searchRentalcars } = await import("../services/travelpayouts/rentalcars.service");
      const { pickupLocation, pickupDate, dropoffDate, driverAge, limit, currency } = req.query;
      if (!pickupLocation) return res.status(400).json({ message: "pickupLocation required" });
      const items = await searchRentalcars({
        pickupLocation: pickupLocation as string,
        pickupDate: pickupDate as string,
        dropoffDate: dropoffDate as string,
        driverAge: driverAge ? parseInt(driverAge as string) : 30,
        currency: currency as string,
        limit: limit ? parseInt(limit as string) : 4,
      });
      res.json({ items: await vaultAndStripItems(items), total: items.length });
    } catch (err) {
      console.error("Rentalcars error:", err);
      res.status(500).json({ message: "Failed to search Rentalcars" });
    }
  });

  // Alias: /api/destinations -> /api/catalog/destinations

router.get("/api/destinations", async (req, res) => {
    try {
      // Alias of /api/catalog/destinations — apply same pagination contract.
      const { limit, offset } = parsePagination(req.query, { defaultLimit: 200 });
      const all = await experienceCatalogService.getDestinations();
      const deduped = Array.from(new Set(all)) as string[];
      const page = deduped.slice(offset, offset + limit);
      res.json({ data: page, total: deduped.length, hasMore: offset + page.length < deduped.length, limit, offset });
    } catch (error) {
      console.error("Error fetching destinations:", error);
      res.status(500).json({ message: "Failed to fetch destinations" });
    }
  });

  // === User Experiences Routes ===

  // Get user's experiences

router.get("/api/user-experiences", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const experiences = await storage.getUserExperiences(userId);
    // Ledger `2026-09-04-which-event-hint` (migration 280, Locked Decision 31). ADDITIVE READ
    // EXPOSURE: each row gains the `roles_needed` of the occasion it names, so the "Which event?"
    // picker can mark the rows whose occasion actually asks for the discipline being added —
    // reading the SERVER's list instead of restating a role→occasion table on the client (§18
    // rule 1). `null` when the occasion is absent or its column is NOT SET, which every reader
    // renders as no hint at all (§13). Resolved through the ONE shared reader the plancard
    // `events` DTO also uses; ordering is untouched.
    res.json(await attachRolesNeeded(experiences));
  });

  // Get single experience with items

router.get("/api/user-experiences/:id", isAuthenticated, async (req, res) => {
    // Ownership check (audit finding 6). Without it this returned another account's budget,
    // location, preferences and stepData — plus every item — to any authenticated caller, while
    // the list sibling above correctly scopes by userId.
    //
    // 404 (not 403) deliberately, matching the PATCH/DELETE siblings in this same block: a
    // non-owner learns nothing about whether the id exists. Every handler on this resource now
    // answers "Experience not found" identically to a missing row and to someone else's row.
    const userId = getUserId(req)!;
    const experience = await storage.getUserExperience(req.params.id);
    if (!experience || experience.userId !== userId) {
      return res.status(404).json({ message: "Experience not found" });
    }
    const items = await storage.getUserExperienceItems(req.params.id);
    res.json({ ...experience, items });
  });

  // Create new experience

// Allowlist body schema for user-experience writes (§19). Derived from the existing insert schema
// with .pick(), the same shape ruling 46 used for createBookingRequestSchema — NOT a
// createInsertSchema call site, so the omit-schema ratchet neither counts nor is affected by it.
//
// Both routes below used to pass RAW `req.body` straight through: POST spread it into
// createUserExperience and PATCH assigned `const updates = req.body` into a `.set({...updates})`.
// `insertUserExperienceSchema` already omits userId — the routes simply never used it. So every
// column was writable, including `userId` (ownership transfer / re-attribution on PATCH) and the
// UNIQUE `trackingNumber`. tripId stays writable but is ownership-checked below: the FK requires
// the trip to exist, not to be yours.
// Exported so the negative test asserts against the REAL artifact, not a copy of it.
export const userExperienceBodySchema = insertUserExperienceSchema.pick({
  experienceTypeId: true,
  tripId: true,
  title: true,
  status: true,
  eventDate: true,
  startTime: true,
  location: true,
  budget: true,
  guestCount: true,
  preferences: true,
  stepData: true,
  currentStep: true,
  mapData: true,
  hostNote: true,
  venueAddress: true,
  rsvpBy: true,
}).extend({
  // Migration 282, ledger `2026-09-04-stops-and-event-time` (CLAUDE.md Locked Decision 35): the
  // EVENT'S OWN wall-clock start time. Admitted through THIS pick — the one allowlist the POST and
  // the PATCH already share — rather than a second admission rail for the same column (§19; the
  // ruling-29 posture, one field, named deliberately).
  //
  // The narrowing comes from `userExperienceStartTimeSchema` in shared/schema.ts, which is the ONE
  // format authority for the column (it carries no DB CHECK — publish-trap posture). Re-stating the
  // regex here would be the second copy §18 rule 1 names.
  startTime: userExperienceStartTimeSchema,
  // Ledger `2026-09-04-event-budget` (CLAUDE.md Locked Decision 29): the EVENT'S OWN stated
  // budget. The column is pre-existing and was ALREADY in this pick — what changes is its SHAPE.
  // `createInsertSchema` derives `z.string()` for a `decimal`, so this rail accepted "abc" (a
  // value the column cannot hold) and refused the number a client naturally sends. The narrowing
  // comes from `userExperienceBudgetSchema` in shared/schema.ts, which is the ONE shape authority
  // for the column (it carries no DB CHECK — publish-trap posture) and converts to the DB's
  // string at the column's own scale. Re-stating any of that here would be the second copy §18
  // rule 1 names.
  //
  // A BUDGET IS PLANNING CONTENT, NOT A MONEY FIELD: it is the traveler's own stated number, no
  // charge/fee/payout/rate path reads it, and none may start (§14 — the prohibition there is on a
  // client-supplied amount reaching a MONEY decision, which is exactly what this value must never
  // become).
  budget: userExperienceBudgetSchema,
  // Row 277 (migration 413, ledger `2026-10-28-guest-landing-fields`): the guest-landing fields,
  // admitted through THIS pick with the shared shape authorities (never a re-stated rule here).
  // A guest-facing read returns them only through the invite `landing` key.
  hostNote: userExperienceHostNoteSchema,
  venueAddress: userExperienceVenueAddressSchema,
  rsvpBy: userExperienceRsvpBySchema,
});

router.post("/api/user-experiences", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const body = userExperienceBodySchema.parse(req.body);
      if (body.tripId && !(await verifyTripOwnership(body.tripId, userId))) {
        return res.status(403).json({ message: "Not your trip" });
      }
      const experience = await storage.createUserExperience({ ...body, userId });

      // Auto-create a linked trip
      let tripId: string | null = experience.tripId ?? null;
      if (!tripId) {
        const expType = experience.experienceTypeId
          ? await getExperienceTypeById(experience.experienceTypeId)
          : null;
        const today = new Date().toISOString().split("T")[0];
        const startDate = experience.eventDate || today;
        // MINT SITE 6 of 10 (migration 302, ledger `2026-09-15-d22-dates-confirmed`, punchlist
        // D-22). The window is the EVENT's own date when the traveler gave one, and today when
        // they did not — so the claim rides `experience.eventDate` and nothing else. §13: a
        // today-fallback window renders as a placeholder rather than as the day of the event.
        const trip = await storage.createTrip({
          userId,
          title: experience.title || (expType ? `${expType.name} Trip` : "My Trip"),
          destination: experience.location || "TBD",
          startDate,
          endDate: startDate,
          eventType: expType?.slug || "vacation",
          status: "draft",
        }, { datesChosenByTraveler: Boolean(experience.eventDate) });
        tripId = trip.id;
        const updated = await storage.updateUserExperience(experience.id, { tripId });
        return res.status(201).json(updated || { ...experience, tripId });
      }

      res.status(201).json(experience);
    } catch (err) {
      res.status(500).json({ message: "Failed to create experience" });
    }
  });

  // Update experience

router.patch("/api/user-experiences/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const experience = await storage.getUserExperience(req.params.id);
    if (!experience || experience.userId !== userId) {
      return res.status(404).json({ message: "Experience not found" });
    }

    // Allowlisted — never the raw body. `userId` is not pickable, so an owner can no longer hand
    // this experience to another account, and the UNIQUE trackingNumber is not settable either.
    const updates: Record<string, any> = userExperienceBodySchema.partial().parse(req.body);
    if (updates.tripId && !(await verifyTripOwnership(updates.tripId, userId))) {
      return res.status(403).json({ message: "Not your trip" });
    }

    // Auto-create linked trip on first save if not already linked
    if (!experience.tripId && !updates.tripId) {
      try {
        const expType = experience.experienceTypeId
          ? await getExperienceTypeById(experience.experienceTypeId)
          : null;
        const today = new Date().toISOString().split("T")[0];
        const statedEventDate = updates.eventDate || experience.eventDate;
        const startDate = statedEventDate || today;
        const destination = updates.location || experience.location || "TBD";
        const title = updates.title || experience.title || (expType ? `${expType.name} Trip` : "My Trip");
        // MINT SITE 7 of 10 (migration 302, punchlist D-22). Same rule as the sibling mint on the
        // POST above, read off the same fact: the event's stated date is the traveler's answer,
        // the today-fallback is this handler satisfying a NOT NULL column (§13).
        const trip = await storage.createTrip({
          userId,
          title,
          destination,
          startDate,
          endDate: startDate,
          eventType: expType?.slug || "vacation",
          status: "draft",
        }, { datesChosenByTraveler: Boolean(statedEventDate) });
        updates.tripId = trip.id;
      } catch (tripErr) {
        console.error("Failed to auto-create trip on experience update:", tripErr);
      }
    }

    const updated = await storage.updateUserExperience(req.params.id, updates);
    res.json(updated);
  });

  // Delete experience

router.delete("/api/user-experiences/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const experience = await storage.getUserExperience(req.params.id);
    if (!experience || experience.userId !== userId) {
      return res.status(404).json({ message: "Experience not found" });
    }
    // Row 210. Guest RSVP rows go in the same transaction as the audit count, then the event.
    // A host delete does not wait for the retention setting.
    await eraseGuestDataOnHostDelete({ experienceId: req.params.id, actorId: userId });
    res.status(204).send();
  });

  // Add item to experience

// Allowlist body schema for experience-item writes (§19). Same pick-based shape as
// userExperienceBodySchema above, derived from the schema VARIABLE (not a createInsertSchema call
// site), so the omit-schema ratchet neither counts it nor is affected by it. `userExperienceId` is
// deliberately NOT pickable: an item's parent — and therefore its owner — is fixed at creation
// from the path, and re-parenting it is the ownership transfer this pass exists to prevent.
// `id` is not pickable either (the raw body reached `values()` on the create path).
// Exported so the negative test asserts against the REAL artifact, not a copy of it.
export const userExperienceItemBodySchema = insertUserExperienceItemSchema.pick({
  stepId: true,
  providerServiceId: true,
  externalServiceData: true,
  isExternal: true,
  name: true,
  description: true,
  price: true,
  scheduledDate: true,
  scheduledTime: true,
  location: true,
  latitude: true,
  longitude: true,
  status: true,
  notes: true,
  metadata: true,
  sortOrder: true,
});

router.post("/api/user-experiences/:id/items", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const experience = await storage.getUserExperience(req.params.id);
    if (!experience || experience.userId !== userId) {
      return res.status(404).json({ message: "Experience not found" });
    }
    // The parent ownership check above is the authorization (it was already correct — audit
    // finding 4 was about the sibling item routes, not this one). The allowlist is the §19 half:
    // the raw body previously reached `values()`, so `id` was client-settable.
    try {
      const body = userExperienceItemBodySchema.parse(req.body);
      const item = await storage.addUserExperienceItem({ ...body, userExperienceId: req.params.id });
      res.status(201).json(item);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to add experience item" });
    }
  });

  // Update experience item

router.patch("/api/user-experience-items/:id", isAuthenticated, async (req, res) => {
    // Audit finding 4: this was `isAuthenticated` only and handed the path id straight to a writer
    // keyed on `id` alone, so any account could edit any item. Ownership is now enforced IN the
    // storage writer's WHERE (via the parent user_experiences.user_id), not by a pre-check here —
    // so a non-owner matches zero rows and is indistinguishable from a missing item.
    try {
      const userId = getUserId(req)!;
      const updates = userExperienceItemBodySchema.partial().parse(req.body);
      const updated = await storage.updateUserExperienceItem(req.params.id, userId, updates);
      if (!updated) {
        return res.status(404).json({ message: "Item not found" });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update experience item" });
    }
  });

  // Remove experience item

router.delete("/api/user-experience-items/:id", isAuthenticated, async (req, res) => {
    // Audit finding 4 (delete half). Same ownership-in-the-WHERE shape; false ⇒ nothing matched,
    // which is 404 for a non-owner and for a missing row alike.
    const userId = getUserId(req)!;
    const removed = await storage.removeUserExperienceItem(req.params.id, userId);
    if (!removed) {
      return res.status(404).json({ message: "Item not found" });
    }
    res.status(204).send();
  });

  // === FAQ Routes ===
  
  // Get all FAQs

router.get("/api/faqs", async (req, res) => {
    const category = req.query.category as string | undefined;
    const faqsList = await storage.getFAQs(category);
    res.json(faqsList);
  });

  // Create FAQ (admin)

router.post("/api/faqs", isAuthenticated, async (req, res) => {
    try {
      const user = await storage.getUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertFaqSchema.parse(req.body);
      const faq = await storage.createFAQ(input);
      res.status(201).json(faq);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create FAQ" });
    }
  });

  // Update FAQ (admin)

router.patch("/api/faqs/:id", isAuthenticated, async (req, res) => {
    try {
      const user = await storage.getUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertFaqSchema.partial().parse(req.body);
      const updated = await storage.updateFAQ(req.params.id, input);
      if (!updated) {
        return res.status(404).json({ message: "FAQ not found" });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update FAQ" });
    }
  });

  // Delete FAQ (admin)

router.delete("/api/faqs/:id", isAuthenticated, async (req, res) => {
    const user = await storage.getUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    await storage.deleteFAQ(req.params.id);
    res.status(204).send();
  });

router.get("/api/service-templates", async (_req, res) => {
    try {
      const rows = await getDefaultServiceTemplates();

      const esoTemplates = rows.map(o => ({
        id:               o.id,
        title:            o.name,
        description:      o.description,
        categoryId:       null,
        serviceType:      null,
        deliveryMethod:   null,
        deliveryTimeframe: null,
        suggestedPrice:   o.price,
        requirements:     null,
        whatIncluded:     null,
        isActive:         o.isDefault ?? true,
        sortOrder:        o.sortOrder,
        createdAt:        o.createdAt,
        category:         o.categoryName,
      }));

      // If ESO has no isDefault=true rows yet (clean DB / partial seed),
      // fall back to legacy service_templates so the UI always shows templates.
      if (esoTemplates.length === 0) {
        const stRows = await storage.getServiceTemplates();
        return res.json(stRows.map((t: any) => ({ ...t, suggestedPrice: t.suggestedPrice ?? t.price })));
      }

      res.json(esoTemplates);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch service templates" });
    }
  });

  // Get single template — tries expert_service_offerings first, falls back to service_templates

router.get("/api/service-templates/:id", async (req, res) => {
    const esoRow = await getServiceTemplateById(req.params.id);
    if (esoRow) {
      return res.json({
        id: esoRow.id, title: esoRow.name, description: esoRow.description,
        categoryId: null, serviceType: null, deliveryMethod: null, deliveryTimeframe: null,
        suggestedPrice: esoRow.price, requirements: null, whatIncluded: null,
        isActive: esoRow.isDefault ?? true, sortOrder: esoRow.sortOrder, createdAt: esoRow.createdAt,
      });
    }
    const template = await storage.getServiceTemplate(req.params.id);
    if (!template) {
      return res.status(404).json({ message: "Template not found" });
    }
    res.json(template);
  });

  // Create template (admin only)

router.get("/api/destination-calendar/countries", async (req, res) => {
    try {
      const countries = await storage.getCalendarCountries();
      res.json(countries);
    } catch (err) {
      console.error("Error fetching calendar countries:", err);
      res.status(500).json({ message: "Failed to fetch countries" });
    }
  });

  // Get approved events for a destination (public)

router.get("/api/destination-calendar/events", async (req, res) => {
    try {
      const country = req.query.country as string;
      const city = req.query.city as string | undefined;
      
      if (!country) {
        return res.status(400).json({ message: "Country is required" });
      }
      
      const events = await storage.getApprovedDestinationEvents(country, city);
      res.json(events);
    } catch (err) {
      console.error("Error fetching destination events:", err);
      res.status(500).json({ message: "Failed to fetch events" });
    }
  });

  // Get seasons for a destination (public)

router.get("/api/destination-calendar/seasons", async (req, res) => {
    try {
      const country = req.query.country as string;
      const city = req.query.city as string | undefined;
      
      if (!country) {
        return res.status(400).json({ message: "Country is required" });
      }
      
      const seasons = await storage.getDestinationSeasons(country, city);
      res.json(seasons);
    } catch (err) {
      console.error("Error fetching destination seasons:", err);
      res.status(500).json({ message: "Failed to fetch seasons" });
    }
  });

  // Get contributor's own destination events (authenticated)

router.get("/api/destination-calendar/my-events", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const events = await storage.getContributorDestinationEvents(userId);
      res.json(events);
    } catch (err) {
      console.error("Error fetching contributor events:", err);
      res.status(500).json({ message: "Failed to fetch events" });
    }
  });

  // Create a new destination event (authenticated - contributor)

router.post("/api/destination-calendar/events", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const event = await storage.createDestinationEvent({
        ...req.body,
        contributorId: userId,
        status: "draft",
        sourceType: "manual"
      });
      res.json(event);
    } catch (err) {
      console.error("Error creating destination event:", err);
      res.status(500).json({ message: "Failed to create event" });
    }
  });

  // Update destination event (authenticated - contributor only)

router.put("/api/destination-calendar/events/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const event = await storage.getDestinationEventById(req.params.id);
      
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }
      if (event.contributorId !== userId) {
        return res.status(403).json({ message: "Not authorized to update this event" });
      }
      if (event.status !== "draft" && event.status !== "rejected") {
        return res.status(400).json({ message: "Can only update draft or rejected events" });
      }

      const updated = await storage.updateDestinationEvent(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      console.error("Error updating destination event:", err);
      res.status(500).json({ message: "Failed to update event" });
    }
  });

  // Submit destination event for approval (authenticated - contributor only)

router.post("/api/destination-calendar/events/:id/submit", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const event = await storage.getDestinationEventById(req.params.id);
      
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }
      if (event.contributorId !== userId) {
        return res.status(403).json({ message: "Not authorized to submit this event" });
      }
      if (event.status !== "draft" && event.status !== "rejected") {
        return res.status(400).json({ message: "Can only submit draft or rejected events" });
      }

      const submitted = await storage.submitDestinationEvent(req.params.id);
      res.json(submitted);
    } catch (err) {
      console.error("Error submitting destination event:", err);
      res.status(500).json({ message: "Failed to submit event" });
    }
  });

  // Delete destination event (authenticated - contributor only)

router.delete("/api/destination-calendar/events/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const event = await storage.getDestinationEventById(req.params.id);
      
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }
      if (event.contributorId !== userId) {
        return res.status(403).json({ message: "Not authorized to delete this event" });
      }
      if (event.status === "approved") {
        return res.status(400).json({ message: "Cannot delete approved events" });
      }

      await storage.deleteDestinationEvent(req.params.id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting destination event:", err);
      res.status(500).json({ message: "Failed to delete event" });
    }
  });

  // Admin: Get pending destination events

// Demand counts for wanted-slot recruitment cards on the Discover feed.
  // ROUTE ORDER: MUST be registered BEFORE /api/services/:id below (same router) —
  // otherwise "demand" is captured as :id and 404s. This router (content.routes.ts) is
  // mounted before routes.ts registers its own /api/services/:id, so this wins globally.
  // Response shape: Record<offeringTypeKey, number> (discover-location.tsx:1415).
  router.get("/api/services/demand", async (req, res) => {
    try {
      const city = typeof req.query.city === "string" ? req.query.city.trim() : "";
      const keysRaw = typeof req.query.offeringTypeKeys === "string" ? req.query.offeringTypeKeys : "";
      const offeringTypeKeys = Array.from(
        new Set(keysRaw.split(",").map((k) => k.trim()).filter(Boolean)),
      ).slice(0, 50);
      if (!city || offeringTypeKeys.length === 0) {
        return res.json({});
      }
      const dateRangeStart =
        typeof req.query.dateRangeStart === "string" ? req.query.dateRangeStart : undefined;

      const counts = await getDemandCountsForCity(city, offeringTypeKeys, dateRangeStart);
      res.json(counts);
    } catch (err) {
      console.error("Error fetching service demand counts:", err);
      res.status(500).json({ error: "Failed to fetch demand counts" });
    }
  });

router.get("/api/services/:id", async (req, res) => {
    const rawService = await storage.getProviderServiceById(req.params.id);
    // Public surface: F2 read-gate (approval_status = 'approved') — harvested from the
    // routes.ts shadow copy, where 23ece804 applied the gate to the dead duplicate.
    if (!rawService || rawService.status !== "active" || rawService.approvalStatus !== "approved") {
      return res.status(404).json({ message: "Service not found" });
    }
    // The concierge pool account's listing is never public, by id either (R353's rule, extended by
    // ledger `2026-10-07-public-service-ids`): the SAME 404 as absent, so the read cannot be used to
    // probe for it. Its fallback is offered by notification and bought through the cart and checkout,
    // which read storage, never this route.
    if (await isConciergePoolAccount(rawService.userId)) {
      return res.status(404).json({ message: "Service not found" });
    }
    // A pending account stays invisible by id too, same 404 as a missing listing.
    if (!(await listingOwnerIsPublic(rawService.userId))) {
      return res.status(404).json({ message: "Service not found" });
    }
    // D3 leak-prevention: this is the public service-detail read — serviceFile is the
    // pdf-delivery product itself and must never surface pre-purchase. Stripped once, up
    // front, so every branch below (bundle/property/room/default) inherits the strip.
    // T-REP (G5 #13 audit): `storage.getProviderServiceById` is a bare `SELECT *`, so this was
    // the only place standing between the full row and the public wire. §18's revenueShareRate
    // strip already exists on the owner-write echoes (routes.ts CC-8/NEW-2) but was never applied
    // to THIS public read — a rate-bearing field is never expose-able, no exceptions (§14/§18/§19).
    // The rest of this list is the approval-workflow's internal bookkeeping (who reviewed it, when,
    // why it was rejected, its pre-approval form status) — none of it is a traveler-facing fact
    // about the LISTING; every row reaching this handler is already `approved`/`active` by the F2
    // gate above, so these columns carry no information the traveler needs and some (rejectionReason,
    // reviewedBy) are closer to provider-private notes than public content.
    // S9 (docs/DECISIONS.md ledger row 102): joinLink joins the never-expose list — it is the
    // provider's OWN meeting link for a scheduled remote session (call/video), revealed only to
    // a CONFIRMED traveler + the owning provider (see GET /api/service-bookings), never on this
    // public pre-purchase read (§12's PENDING-advisor read grant does not extend to it either).
    // `userId` joins the strip — CLAUDE.md Locked Decision 40 lane 2 (ledger
    // `2026-09-05-user-id-is-internal`). This is an UNAUTHENTICATED detail read, and the owner's
    // `users.id` rode it on every product shape via the `...service` spread below. An earner's
    // public identity is their HANDLE; the one thing this page needed the id for — the provider
    // verification badge — now has a SERVICE-addressed route (`GET /api/services/:id/
    // provider-verification`, routes.ts) that resolves the owner server-side, so nothing on the
    // wire has to name them by row id. Contact is likewise `POST /api/conversations/start` with
    // `{ serviceId }` (lane 3). The OWNER id is still needed INSIDE this handler — read it from
    // `rawService` below, never from `service`.
    const ownerUserId = rawService.userId;
    const service = omitFields(rawService, [
      "serviceFile",
      "revenueShareRate",
      "userId",
      "reviewedBy",
      "rejectionReason",
      "formStatus",
      "submittedAt",
      "reviewedAt",
      "totalRevenue",
      "joinLink",
    ] as const);
    // Vacation mode (link-landing polish, mockup §08 / CLAUDE.md §06b, migration 189): the
    // storefront read (storefront.routes.ts loadStorefront) already surfaces the owner's
    // away state as `away:{until,message}`; the service-detail read did not carry it at all,
    // so a texted service link during vacation mode showed a bookable page with no away
    // signal. Same derivation (non-null vacationUntil in the future), read-only — never
    // touches provider_services rows or their status/approval; enforcement of the actual
    // booking block lives at the checkout claim, not here.
    const [owner] = await db
      .select({ vacationUntil: users.vacationUntil, vacationMessage: users.vacationMessage })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .limit(1);
    const away =
      owner?.vacationUntil && owner.vacationUntil.getTime() > Date.now()
        ? { until: owner.vacationUntil.toISOString(), message: owner.vacationMessage ?? null }
        : null;
    // Ruling 22: ordered route stops ride the public detail on every product shape. The
    // traveler map renders LOCATED stops only; unlocated stops still list by name and the
    // client states "X of Y stops placed" rather than guessing a pin (§13).
    const routePoints = await storage.getServiceRoutePoints(service.id);
    // Lane M3 (gap #13's "Starts" row): the weekly repeat rule. `service_availability_patterns`
    // (ledger row 102) had an owner-gated PUT and an owner-gated GET and NO public read — so a
    // provider could author "every Tuesday and Thursday at 18:00" and no traveler could ever see
    // it. That is the exact shape gap #13 forbids; T-REP (row 101) deferred availability to lane
    // S7, so the rule was never applied here. Threaded through every product-shape branch like
    // `routePoints` above, behind the SAME F2 read-gate already applied at the top of this handler
    // (an unapproved listing leaks no schedule — the /availability endpoint's own posture).
    // DELIBERATELY NOT `capacity`: how many seats remain is inventory and belongs to the
    // availability calendar; this is only the rhythm the listing runs on.
    const availabilityPatterns = (await storage.getServiceAvailabilityPatterns(service.id)).map((p) => ({
      dayOfWeek: p.dayOfWeek,
      startTime: p.startTime,
      endTime: p.endTime,
    }));
    // B1 (ruling 81): the zones-mode surcharge rings ride the public detail so the traveler map can
    // render the surcharge ring(s) — DISPLAY-ONLY (the charge is derived at checkout, §14). Only
    // loaded for a zones listing; the surcharge CONFIG columns (surchargeMode/flat/per-km/max) already
    // ride the `...service` spread. Loaded here once and threaded through every product-shape branch.
    const surchargeTiers = service.surchargeMode === "zones"
      ? await storage.getServiceSurchargeTiers(service.id)
      : [];

    // L23 (brief §11.5, ruling 9 — register §A4): the buy button and the landing rule are authored
    // by ONE resolver and SHIPPED on the payload; the page renders `buyAction` and never re-derives
    // it (the `optimizer-run-authorization` posture).
    //
    // THAT SENTENCE WAS FALSE FOR SIX DAYS AND IS NOW TRUE (punchlist V-13, ledger
    // `2026-09-13-service-detail-buy-action`). `client/src/pages/service-detail.tsx` shipped with
    // three FIXED CTAs and never read this field, so a custom-quote listing was offered a "Book"
    // the booking and cart rails refuse. It now renders the descriptor's `primary`/`secondary`
    // labels, prints its `refusal.reason` as a sentence, and authors no buy verb of its own.
    // Precisely: it OBEYS `landing` (row 11's `booking_request` is why its request control writes
    // nothing) and deliberately does not PRINT it — rows 12/13 land on `checkout` while the page's
    // Book writes the plan/cart row and sends the traveler to the slip to route it (LD 39), so
    // rendering "goes to checkout" would be a §13 claim the page does not keep.
    //
    // `isLive` is true by construction — the F2
    // gate at the top of this handler already refused anything not approved+active. The buyer comes
    // from the SESSION (§14) and this read stays unauthenticated: no session ⇒ `guest`, which is a
    // complete answer, not a missing one. The plan CHIP is client state the server does not hold,
    // so the descriptor carries no chip; a surface holding one calls the same resolver with it.
    // Threaded through every product-shape branch below like `routePoints`/`categoryKey`.
    const buyer = await resolveBuyerState(req);
    const buyActionFor = (deliveryMethod: string | null | undefined) =>
      buildListingBuyAction(
        {
          id: service.id,
          ownerUserId,
          bookingMode: (service as any).bookingMode ?? null,
          deliveryMethod,
          productShape: service.productShape,
          price: service.price,
          isLive: true,
          ...listingBuyFacts(service as any),
        },
        buyer,
      );
    const buyAction = await buyActionFor(service.deliveryMethod);

    // CP-1 (ledger `2026-10-15-cp1-public-payloads`): this read is public, so WHERE the service
    // happens is coarse — a ~500 m point, no meeting point / pickup / drop-off / bring / access
    // text, and the route as a stop count plus the first stop's area. The OWNER and a traveler who
    // has BOOKED this listing (session-derived, §14) read it exact. One projector for every
    // product-shape branch below; start times and weekly patterns stay public.
    const viewerId = getUserId(req) ?? null;
    const exactLocation = await viewerSeesExactLocation(service.id, ownerUserId, viewerId);
    const routeSummary = exactLocation
      ? null
      : publicRouteSummary(
          routePoints,
          service.city ? await cityNeighborhoodNames(service.city) : [],
          (service as any).neighborhood ?? null,
        );
    const publicDetail = (payload: Record<string, any>) => {
      const projected = toPublicListing(payload, { exact: exactLocation });
      if (routeSummary) {
        delete projected.routePoints;
        Object.assign(projected, routeSummary);
      }
      return projected;
    };

    // T-REP (G5 #13): neighborhoods served — same derivation `GET /api/provider/services/:id`
    // (the owner's own edit surface, routes.ts) already uses to pre-populate its multi-select, run
    // here read-only for the public detail. `provider_neighborhood_coverage` is keyed on
    // (providerId, categoryKey) — provider-level coverage for the category this LISTING belongs to,
    // not a column on the listing itself, so there is no bare `service.neighborhoods` to spread; it
    // has to be joined. Non-sensitive (a coverage-area list, not PII) — no gate beyond the F2 one
    // already applied above. Absent category/coverage rows ⇒ an honest empty list, never a guess.
    //
    // Ledger `2026-09-04-which-event-hint`: the SAME lookup now also yields the listing's own
    // `category_key`, which rides the response as `categoryKey`. The page had only `categoryId` —
    // a raw id — so it could not tell whether a plan's event asks for this listing's discipline.
    // The key is what `experience_types.roles_needed` is written in (migration 034 is the sole
    // authority on both), so exposing it is what lets the client compare the two lists instead of
    // inventing a mapping. A listing whose category predates the key column carries `null` and
    // gets no hint anywhere (§13) — never a guess from the service's name or description.
    let categoryKey: string | null = null;
    let neighborhoods: { slug: string; name: string }[] = [];
    if (service.categoryId) {
      const [cat] = await db
        .select({ categoryKey: serviceCategories.categoryKey })
        .from(serviceCategories)
        .where(eq(serviceCategories.id, service.categoryId));
      categoryKey = cat?.categoryKey ?? null;
      if (cat?.categoryKey) {
        neighborhoods = await db
          .select({ slug: cityNeighborhoods.slug, name: cityNeighborhoods.name })
          .from(providerNeighborhoodCoverage)
          .innerJoin(cityNeighborhoods, eq(providerNeighborhoodCoverage.neighborhoodId, cityNeighborhoods.id))
          .where(and(
            eq(providerNeighborhoodCoverage.providerId, ownerUserId),
            eq(providerNeighborhoodCoverage.categoryKey, cat.categoryKey),
          ))
          .orderBy(providerNeighborhoodCoverage.sortOrder);
      }
    }

    // Ruling 60 Phase B — provider CONTENT translation (system B). The active locale is the
    // client's resolved chrome locale (Phase A: account pref → localStorage → Accept-Language →
    // en), passed as ?locale=. §13's honesty rule for CONTENT (distinct from chrome's silent
    // fallback): serve the `approved` translation's content when one exists; otherwise serve the
    // ORIGINAL English with an explicit fallback flag the client renders as "shown in English /
    // 原文（英語）". NEVER on-the-fly machine-translate; NEVER return a `draft`-status row's content
    // to a traveler; NEVER show a JA locale a half-translated listing without the label.
    const rawLocale = typeof req.query.locale === "string" ? req.query.locale : "en";
    const activeLocale = isContentLocale(rawLocale) ? rawLocale : "en";
    // Ruling 115: the comparison point is the LISTING'S OWN source language (source_locale,
    // NULL = en — every pre-216 row was authored under ruling 60's source-is-English assumption).
    const listingSourceLocale = effectiveSourceLocale((service as any).sourceLocale);
    let contentOverlay: Record<string, unknown> = {};
    let translationMeta: {
      locale: string;
      status: "approved" | "fallback";
      source?: string;
      // Kept for back-compat with pre-115 clients: true only for the original case (en-source
      // listing, no approved translation). New clients key the label off sourceLocale instead.
      shownInEnglish: boolean;
      sourceLocale: string;
    } | null = null;
    if (activeLocale !== listingSourceLocale) {
      const t = await storage.getServiceTranslation(service.id, activeLocale);
      if (t && t.status === "approved") {
        // Overlay only the fields the provider actually translated; an untranslated field falls
        // back to the original (never blanked). status/source describe the row, not the fields.
        if (t.serviceName) contentOverlay.serviceName = t.serviceName;
        if (t.shortDescription) contentOverlay.shortDescription = t.shortDescription;
        if (t.description) contentOverlay.description = t.description;
        // CP-1: a translated meeting point is still the exact place — owner / booked traveler only.
        if (t.meetingPoint && exactLocation) contentOverlay.meetingPoint = t.meetingPoint;
        translationMeta = { locale: activeLocale, status: "approved", source: t.source, shownInEnglish: false, sourceLocale: listingSourceLocale };
      } else {
        // No approved translation (none authored, or only a draft exists) → honest original +
        // a truthful "shown in <source language>" label (§13). A draft's content is deliberately
        // NOT overlaid.
        translationMeta = {
          locale: activeLocale,
          status: "fallback",
          shownInEnglish: listingSourceLocale === "en",
          sourceLocale: listingSourceLocale,
        };
      }
    }
    const withTranslation = <T extends Record<string, unknown>>(payload: T) => ({
      ...payload,
      ...contentOverlay,
      translation: translationMeta,
    });

    // §17/S10 bundles (migrations 151, Gate G4): additive component list on the public detail.
    // LEFT JOIN (not the old INNER JOIN) so a component that has been paused/un-approved SINCE
    // the bundle was built still produces a row — §13 requires the bundle to say so honestly
    // (name-only, no link) rather than silently shrinking the list with no explanation. The FK is
    // ON DELETE RESTRICT (migration 151), so a component row going missing entirely is a
    // referential-integrity break, not an expected case; it gets the same honest fallback rather
    // than a thrown 500.
    if (service.productShape === "bundle") {
      const rows = await db
        .select({
          id: providerServices.id,
          serviceName: providerServices.serviceName,
          shortDescription: providerServices.shortDescription,
          deliveryMethod: providerServices.deliveryMethod,
          serviceImage: providerServices.serviceImage,
          approvalStatus: providerServices.approvalStatus,
          status: providerServices.status,
        })
        .from(bundleComponents)
        .leftJoin(providerServices, eq(bundleComponents.componentServiceId, providerServices.id))
        .where(eq(bundleComponents.bundleServiceId, service.id))
        .orderBy(asc(bundleComponents.position));

      // Same F2 predicate as every other public read-gate: still approved AND active, right now —
      // never the state the component was in when it joined the bundle.
      const isPublicComponent = (r: (typeof rows)[number]) =>
        r.id != null && r.approvalStatus === "approved" && r.status === "active";
      const publicRows = rows.filter(isPublicComponent);

      // FABLE-REVIEW: response shape for GET /api/services/:id (bundle branch) — an unapproved,
      // paused, or (theoretically) missing component now renders name-only with no `id` at all,
      // so the client cannot construct a link to it and no non-public detail (image, description,
      // method) ever rides the wire for it. §13: never a broken link, never invented detail.
      const bundleComponentsOut = rows.map((r) =>
        isPublicComponent(r)
          ? {
              available: true as const,
              id: r.id!,
              serviceName: r.serviceName!,
              shortDescription: r.shortDescription,
              deliveryMethod: r.deliveryMethod,
              // CS-1 item 1: no cover photo of a place under a no_photos block.
              serviceImage: visibleListingImage({ serviceName: r.serviceName, city: (service as any).city ?? null, serviceImage: r.serviceImage }),
            }
          : {
              available: false as const,
              // The FK guarantees the row exists (ON DELETE RESTRICT) even when it's hidden for
              // approval/status reasons, so the real name is still honest to show; only the
              // theoretical missing-row case falls back to a stated placeholder, never a blank.
              serviceName: r.serviceName ?? "Unavailable listing",
            },
      );

      // S10/Gate G4: the displayed method chip is DERIVED fresh on every read from the components
      // still visible above — never trusted from the stored `delivery_method` column, which only
      // reflects whatever was true at the bundle's last create/edit (migration 208's B2 repair
      // fixed that once; a component paused afterwards, with the bundle itself never touched,
      // would otherwise drift it right back to stale). This value is NEVER written back to the
      // row — read-time-only, per CLAUDE.md §18 rule 1 (derivation delegates, never re-implements)
      // sharing the identical predicate the write path (provider.routes.ts) uses at create/patch.
      const derivedDeliveryMethod = deriveBundleDeliveryMethodFromMethods(
        publicRows.map((r) => r.deliveryMethod),
      );

      return res.json(withTranslation(publicDetail({
        ...service,
        // No public component carries a derivable method (e.g. every one is currently hidden) ⇒
        // keep the last-known stored value rather than guessing (§13) — never blank the chip.
        deliveryMethod: derivedDeliveryMethod ?? service.deliveryMethod,
        bundleComponents: bundleComponentsOut,
        away,
        routePoints,
        availabilityPatterns,
        surchargeTiers,
        neighborhoods,
        categoryKey,
        // L23: the bundle's displayed method is DERIVED fresh above, so the buy action reads that
        // same method — otherwise `timed`/`placeAnchored` would describe the stale stored column.
        // One implementation, a second caller; never a second derivation (§18 rule 1).
        buyAction: derivedDeliveryMethod && derivedDeliveryMethod !== service.deliveryMethod
          ? await buyActionFor(derivedDeliveryMethod)
          : buyAction,
      })));
    }
    // §17 Product Builder — PROPERTY rung: additive room list on a property's public detail.
    // Same F2 read-gate as the bundle branch above — only STILL approved+active rooms are ever
    // exposed, so a paused/unapproved room never leaks through the property's page.
    if (service.productShape === "property") {
      const rooms = await db
        .select({
          id: providerServices.id,
          serviceName: providerServices.serviceName,
          shortDescription: providerServices.shortDescription,
          price: providerServices.price,
          categoryAttributes: providerServices.categoryAttributes,
        })
        .from(providerServices)
        .where(and(
          eq(providerServices.parentServiceId, service.id),
          eq(providerServices.approvalStatus, "approved"),
          eq(providerServices.status, "active"),
        ))
        .orderBy(asc(providerServices.price));
      // S8/G2 privacy circle (docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger row 102): pre-booking,
      // a property's exact confirmed pin never rides the public wire — the SAME deterministic
      // technique the Ready Made teaser map already uses, at a wider (~500m) radius, with an
      // explicit `locationApproximate` flag so the client labels the circle honestly (§13). The
      // exact pin is revealed only on the confirmed-booking surface — the GET
      // /api/service-bookings list read, which jitters every non-confirmed row and leaves a
      // confirmed booking's row exact (mirroring the /deliverable gate's status check).
      const jitteredProperty = applyPropertyLocationPrivacy(service);
      return res.json(withTranslation(publicDetail({ ...jitteredProperty, rooms, away, routePoints, availabilityPatterns, surchargeTiers, neighborhoods, categoryKey, buyAction })));
    }
    // A room's detail carries a link back to its property — gated the same way (an
    // unapproved/paused property never surfaces as a clickable link on its own room's page).
    if (service.productShape === "property_room" && service.parentServiceId) {
      const [property] = await db
        .select({
          id: providerServices.id,
          serviceName: providerServices.serviceName,
          approvalStatus: providerServices.approvalStatus,
          status: providerServices.status,
          // Read-time-only fallback source for the room's OWN pin (S8-Q3, absolute inheritance —
          // a room never writes its own coordinates). Never re-exposed on `visibleProperty` below;
          // used only to seed the jitter when the room's own latitude/longitude are NULL.
          latitude: providerServices.latitude,
          longitude: providerServices.longitude,
        })
        .from(providerServices)
        .where(eq(providerServices.id, service.parentServiceId));
      const visibleProperty =
        property && property.approvalStatus === "approved" && property.status === "active"
          ? { id: property.id, serviceName: property.serviceName }
          : null;
      // S8/G2 privacy circle, room branch: `room.latitude ?? parent.latitude` at READ TIME ONLY
      // (never written to either row), then jittered exactly like the property branch above.
      const jitteredRoom = applyPropertyLocationPrivacy(service, {
        fallbackLat: property?.latitude ?? null,
        fallbackLon: property?.longitude ?? null,
      });
      return res.json(withTranslation(publicDetail({ ...jitteredRoom, property: visibleProperty, away, routePoints, availabilityPatterns, surchargeTiers, neighborhoods, categoryKey, buyAction })));
    }
    // CN-1d-UI (ledger `2026-11-01-cn1d-ui-server-reads`): a concierge listing carries its task list and
    // its two CN-1 labels on the public read — the SAME `conciergeListingExtras` the owner routes
    // spread (§18 rule 1). This branch is already behind the approved-and-active gate above. Any other
    // listing type gets nothing new, so its payload is unchanged.
    const conciergeExtras =
      service.serviceType === "concierge"
        ? conciergeListingExtras(service, await loadListingConciergeTasks(service.id))
        : {};
    res.json(withTranslation(publicDetail({ ...service, ...conciergeExtras, away, routePoints, availabilityPatterns, surchargeTiers, neighborhoods, categoryKey, buyAction })));
  });

  // C2: public read-only availability calendar for a service's detail page.
  // Same F2 read-gate as GET /api/services/:id above (approved + active only) — an
  // unapproved/submitted listing must not leak its schedule any more than its own
  // detail page would. Reads the C0-canonical vendor_availability_slots table only
  // (never provider_availability_schedule/provider_availability). No booking-slot
  // selection here — that is C3's cart/checkout concern, untouched.
  router.get("/api/services/:id/availability", async (req, res) => {
    try {
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.status !== "active" || service.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Service not found" });
      }
      // L2-1 (AUDIT-BACKOFFICE-OPS.md batch L2): the F2 gate above asks about the LISTING and never
      // about its owner, so a suspended earner's calendar stayed public and bookable. The owner
      // test is the same predicate the search and listing reads use, which now carries the
      // suspension clause. ONE answer for an absent, unapproved and un-tradeable listing alike, so
      // the route cannot be used to tell those apart.
      if (!(await listingOwnerIsPublic(service.userId))) {
        return res.status(404).json({ message: "Service not found" });
      }

      const monthParam = typeof req.query.month === "string" ? req.query.month : undefined;
      const now = new Date();
      const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam)
        ? monthParam
        : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const [yearStr, monthStr] = month.split("-");
      const year = parseInt(yearStr, 10);
      const monthIndex = parseInt(monthStr, 10) - 1;
      const startDate = `${month}-01`;
      const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
      const endDate = `${month}-${String(lastDay).padStart(2, "0")}`;

      const slots = await storage.getVendorAvailabilitySlotsInRange(req.params.id, startDate, endDate);
      const days = slots.map((slot) => {
        const capacity = slot.capacity ?? 1;
        const bookedCount = slot.bookedCount ?? 0;
        const remaining = Math.max(capacity - bookedCount, 0);
        return {
          // C3: the slot id lets the traveler PICK this slot (add-to-cart carries it; the
          // capacity claim itself stays server-side at checkout — the id is not sensitive).
          id: slot.id,
          date: slot.date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          remaining,
          status: remaining <= 0 ? "fully_booked" : (slot.status || "available"),
        };
      });

      res.json({ month, days });
    } catch (err) {
      console.error("Error fetching service availability:", err);
      res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  // S11 (DECISIONS.md ledger row 107, docs/briefs/S11_STAY_BOOKING_PROPOSAL.md, Open Question 6
  // — "recommend the new redacted route"): public REDACTED per-night calendar for a property/room
  // stay. Deliberately a NEW endpoint rather than a second consumer of `GET
  // /api/vendor-availability/:serviceId` (that route is provider/internal-shaped — it returns raw
  // rows including `bookedCount`, `providerId`, internal `pricing`/`discounts`/`cancellationPolicy`
  // — building a traveler-facing consumer on top of it would bake that leak in as a de facto
  // public API; flagged, not fixed, per the ballot's Negative Space). Returns ONLY
  // `{date, available, nightlyRate}` per night — mirrors the T-REP read-strip precedent (ledger
  // row 101): never bookedCount/capacity/providerId/id/internal pricing keys.
  //
  // Same F2 read-gate as GET /api/services/:id (approved + active) and scoped to property/room
  // shapes only — a scheduled-slot service has its own calendar contract at GET
  // /api/services/:id/availability (C2) above; this endpoint answers "which NIGHTS can I book",
  // not "which time slots".
  router.get("/api/services/:id/stay-availability", async (req, res) => {
    try {
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.status !== "active" || service.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Service not found" });
      }
      // L2-1: the same owner test as the slot calendar above, for the same reason.
      if (!(await listingOwnerIsPublic(service.userId))) {
        return res.status(404).json({ message: "Service not found" });
      }
      if (service.productShape !== "property" && service.productShape !== "property_room") {
        return res.status(400).json({ message: "Stay availability applies only to property or property_room listings" });
      }
      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
      const checkInParam = typeof req.query.checkIn === "string" && DATE_RE.test(req.query.checkIn)
        ? req.query.checkIn
        : new Date().toISOString().slice(0, 10);
      // Integrator default (S7-Q1 precedent, amendable): a 60-night forward window when no
      // checkOut is given — a browsing calendar, not a specific stay request.
      const defaultWindowEnd = (() => {
        const d = new Date(`${checkInParam}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + 60);
        return d.toISOString().slice(0, 10);
      })();
      const checkOutParam = typeof req.query.checkOut === "string" && DATE_RE.test(req.query.checkOut)
        ? req.query.checkOut
        : defaultWindowEnd;
      if (checkOutParam < checkInParam) {
        return res.status(400).json({ message: "checkOut must be on or after checkIn" });
      }
      // Bounded response size (same 730-night ceiling as the date-ranges write rail) — a browsing
      // window is never unbounded.
      const allNights = nightDatesInclusive(checkInParam, checkOutParam).slice(0, 730);

      const rows = await db
        .select({
          date: vendorAvailabilitySlots.date,
          capacity: vendorAvailabilitySlots.capacity,
          bookedCount: vendorAvailabilitySlots.bookedCount,
          pricing: vendorAvailabilitySlots.pricing,
        })
        .from(vendorAvailabilitySlots)
        .where(and(
          eq(vendorAvailabilitySlots.serviceId, service.id),
          gte(vendorAvailabilitySlots.date, checkInParam),
          lte(vendorAvailabilitySlots.date, checkOutParam),
        ));
      const byDate = new Map(rows.map((r) => [String(r.date), r]));

      const nights = allNights.map((date) => {
        const row = byDate.get(date);
        const capacity = row?.capacity ?? 0;
        const bookedCount = row?.bookedCount ?? 0;
        const nightlyRaw = (row?.pricing as any)?.nightlyRate;
        const nightlyParsed = typeof nightlyRaw === "number" ? nightlyRaw : parseFloat(nightlyRaw);
        return {
          date,
          available: Boolean(row) && bookedCount < capacity,
          nightlyRate: Number.isFinite(nightlyParsed) ? nightlyParsed : null,
        };
      });

      res.json({ checkIn: checkInParam, checkOut: checkOutParam, nights });
    } catch (err) {
      console.error("Error fetching stay availability:", err);
      res.status(500).json({ message: "Failed to fetch stay availability" });
    }
  });

  // Public provider verification status (for service detail page badge)

router.get("/api/services", async (req, res) => {
    const categoryId = req.query.categoryId as string | undefined;
    const location = req.query.location as string | undefined;
    // CN-1c: optional serviceType. The approved-and-active gate stays inside getAllActiveServices.
    const parsedType = parseServiceTypeQuery(req.query.serviceType);
    if (!parsedType.ok) {
      return res.status(400).json({ message: UNKNOWN_SERVICE_TYPE_MESSAGE });
    }
    const services = await storage.getAllActiveServices(categoryId, location, parsedType.serviceType ?? undefined);
    // S8/G2 privacy circle (docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger row 102): the same
    // pre-booking jitter as the public detail read, applied here so the public BROWSE list never
    // carries an exact property/room pin either. Every other product shape is returned untouched
    // (applyPropertyLocationPrivacy is a no-op for them) — routePoints/serviceRadius rendering for
    // non-property shapes is unaffected.
    // LD 40 (ledger `2026-10-07-public-service-ids`): the owner's `users.id` never rides this public
    // list — `toPublicServiceListing` removes it; `check-public-user-id` predicate (3) requires the call.
    // CP-1: and the public listing projection — no file, session link or rate, a coarse pin and no
    // address-like text (ledger `2026-10-15-cp1-public-payloads`).
    res.json(services.map((s) => toPublicListing(toPublicServiceListing(applyPropertyLocationPrivacy(s)))));
  });

  // Unified Discovery Search (public - with advanced filtering)

router.get("/api/discover", async (req, res) => {
    const { limit, offset } = parsePagination(req.query, { defaultLimit: 20 });
    const parsedThemes = parseDiscoverThemeParam(req.query.theme);
    if (!parsedThemes.ok) {
      return res.status(400).json({ message: parsedThemes.message || UNKNOWN_THEME_MESSAGE });
    }
    const resolvedThemes = await resolveThemeIdsBySlug(parsedThemes.slugs);
    if (!resolvedThemes.ok) {
      return res.status(400).json({ message: UNKNOWN_THEME_MESSAGE });
    }
    // CN-1c-UI: the same optional serviceType the /api/services read takes (one parser, one refusal).
    const parsedDiscoverType = parseServiceTypeQuery(req.query.serviceType);
    if (!parsedDiscoverType.ok) {
      return res.status(400).json({ message: UNKNOWN_SERVICE_TYPE_MESSAGE });
    }
    // Row 306: a signed-in traveler's text search is one "search" row — the action only, never the words
    // (no-op unless `selection_profile` is on; never delays or fails the search).
    if (typeof req.query.q === "string" && req.query.q.trim() && getUserId(req)) {
      const { recordSelection } = await import("../services/selection-profile.service");
      void recordSelection({ userId: getUserId(req), action: "search" });
    }
    const filters = {
      query: req.query.q as string | undefined,
      categoryId: req.query.categoryId as string | undefined,
      location: req.query.location as string | undefined,
      minPrice: req.query.minPrice ? parseFloat(req.query.minPrice as string) : undefined,
      maxPrice: req.query.maxPrice ? parseFloat(req.query.maxPrice as string) : undefined,
      minRating: req.query.minRating ? parseFloat(req.query.minRating as string) : undefined,
      sortBy: req.query.sortBy as "rating" | "price_low" | "price_high" | "reviews" | undefined,
      limit,
      offset,
      themeIds: resolvedThemes.ids.length > 0 ? resolvedThemes.ids : undefined,
      serviceType: parsedDiscoverType.serviceType ?? undefined,
    };
    const result = await storage.unifiedSearch(filters);

    // Track search pattern for trend analytics (non-blocking)
    if (filters.query || filters.location) {
      const userId = getUserId(req)!;
      storage.createDestinationSearchPattern({
        destination: filters.location || filters.query || "unknown",
        city: filters.location || undefined,
        searchQuery: filters.query || undefined,
        searchType: "discover",
        userId: userId || undefined,
        resultsViewed: result.total,
        date: new Date().toISOString().split("T")[0],
        hour: new Date().getHours(),
      }).catch(err => console.error("Failed to track search pattern:", err));
    }

    // Provider action buttons (ledger `2026-09-25-provider-action-buttons`): the Discover services
    // card drew a hard-coded "Book now" for every listing. It now draws the SAME resolved action
    // every other listing surface ships (ruling 9) — ONE gatherer, the buyer from the SESSION
    // (§14; no session ⇒ `guest`), two batched queries for the page plus one for category keys.
    // `isLive` is true by construction: `unifiedSearch` selects `status='active'` AND
    // `approval_status='approved'` only (its F2 read-gate).
    const buyer = await resolveBuyerState(req);
    const discoverBuyActions = await buildListingBuyActions(
      result.services.map((s: any) => ({
        id: s.id,
        ownerUserId: s.userId,
        bookingMode: s.bookingMode ?? null,
        deliveryMethod: s.deliveryMethod ?? null,
        productShape: s.productShape ?? null,
        price: s.price,
        isLive: true,
        ...listingBuyFacts(s),
      })),
      buyer,
    );

    // `packages` (expert_templates) retired from unified search — see
    // ledger 2026-09-03-expert-templates-consumer-sunset.
    res.json({
      ...result,
      services: result.services.map((s) => ({ ...s, buyAction: discoverBuyActions.get(s.id) })),
      hasMore: offset + result.services.length < result.total,
      limit,
      offset,
    });
  });

  // Analytics: Get destination search trends

router.get("/api/analytics/search-trends", isAuthenticated, async (req, res) => {
    try {
      const days = req.query.days ? parseInt(req.query.days as string) : 7;
      const trends = await storage.getDestinationSearchTrends(days);
      res.json(trends);
    } catch (err) {
      console.error("Error fetching search trends:", err);
      res.status(500).json({ message: "Failed to fetch search trends" });
    }
  });

  // Analytics: Get expert match trends

router.get("/api/analytics/expert-match-trends/:expertId", isAuthenticated, async (req, res) => {
    try {
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const trends = await storage.getExpertMatchTrends(req.params.expertId, days);
      res.json(trends);
    } catch (err) {
      console.error("Error fetching expert match trends:", err);
      res.status(500).json({ message: "Failed to fetch expert match trends" });
    }
  });

  // Analytics: Get destination metrics history (time-series)

router.get("/api/analytics/destination-metrics/:destination", isAuthenticated, async (req, res) => {
    try {
      const metricType = (req.query.metricType as string) || "trend_score";
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const history = await storage.getDestinationMetricsHistory(
        decodeURIComponent(req.params.destination),
        metricType,
        days
      );
      res.json(history);
    } catch (err) {
      console.error("Error fetching destination metrics:", err);
      res.status(500).json({ message: "Failed to fetch destination metrics" });
    }
  });

  // === Tourism Analytics Event Tracking (Fire-and-forget) ===
  
  // Track destination search events
  const searchEventSchema = z.object({
    destination: z.string(),
    origin: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    travelers: z.number().optional(),
    experienceType: z.string().optional(),
    searchContext: z.string().optional(), // "discover" | "experience-template" | "quick-start"
  });


// #323: recruitment clicks (the /earn door on Discover, the "wanted" slots, the /earn role picks).
// Fire-and-forget like the other analytics beacons: answers 202 before any work, never fails the
// click, and admits only a strict allowlist of short fields (§19) — no identity from the body; the
// user id, when there is one, is the session's.
const recruitmentClickSchema = z
  .object({
    source: z.enum(["discover_earn_card", "discover_wanted_slot", "earn_offering"]),
    target: z.string().trim().max(120).optional(),
    city: z.string().trim().max(100).optional(),
  })
  .strict();

router.post("/api/analytics/recruitment-click", (req, res) => {
  res.status(202).json({ received: true });
  const parsed = recruitmentClickSchema.safeParse(req.body);
  if (!parsed.success) return;
  const userId = getUserId(req) ?? undefined;
  void trackFunnelEvent({
    userId,
    eventType: "recruitment_click",
    funnelStage: "T0",
    source: parsed.data.source,
    eventData: {
      ...(parsed.data.target ? { target: parsed.data.target } : {}),
      ...(parsed.data.city ? { city: parsed.data.city } : {}),
    },
  });
});

router.post("/api/analytics/search-event", async (req, res) => {
    // Fire-and-forget - respond immediately, process async
    res.status(202).json({ received: true });
    
    try {
      const validation = searchEventSchema.safeParse(req.body);
      if (!validation.success) {
        console.warn("[Analytics] Invalid search-event payload:", validation.error.flatten());
        return;
      }
      
      const data = validation.data;
      const userId = getUserId(req)!;
      
      // Log to destination search patterns for trend analysis
      await storage.createDestinationSearchPattern({
        destination: data.destination,
        city: data.destination.split(",")[0]?.trim(),
        searchQuery: data.destination,
        searchType: data.searchContext || "search",
        userId: userId || undefined,
        resultsViewed: 0,
        date: new Date().toISOString().split("T")[0],
        hour: new Date().getHours(),
      }).catch(err => console.error("[Analytics] Failed to track search event:", err));
      
      console.log("[Analytics] Search event tracked:", {
        destination: data.destination,
        context: data.searchContext,
        userId: userId?.substring(0, 8),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error("[Analytics] Error processing search event:", err);
    }
  });

  // Track itinerary generation events
  const itineraryGeneratedSchema = z.object({
    tripId: z.string().optional(),
    destination: z.string(),
    activities: z.array(z.string()).optional(),
    duration: z.number().optional(), // days
    travelers: z.number().optional(),
    budget: z.number().optional(),
    variationType: z.string().optional(), // "user_plan" | "weather_optimized" | "best_value"
    experienceType: z.string().optional(),
  });


router.post("/api/analytics/itinerary-generated", async (req, res) => {
    // Fire-and-forget - respond immediately
    res.status(202).json({ received: true });
    
    try {
      const validation = itineraryGeneratedSchema.safeParse(req.body);
      if (!validation.success) {
        console.warn("[Analytics] Invalid itinerary-generated payload:", validation.error.flatten());
        return;
      }
      
      const data = validation.data;
      const userId = getUserId(req)!;
      
      // Track as AI interaction for analytics
      await insertAiInteraction({
        userId: userId || null,
        interactionType: "itinerary_generation",
        model: "claude-sonnet",
        inputTokens: 0,
        outputTokens: 0,
        responseTimeMs: 0,
        success: true,
        metadata: {
          destination: data.destination,
          tripId: data.tripId,
          duration: data.duration,
          travelers: data.travelers,
          budget: data.budget,
          variationType: data.variationType,
          experienceType: data.experienceType,
          activitiesCount: data.activities?.length || 0,
        },
      });
      
      console.log("[Analytics] Itinerary generated event tracked:", {
        destination: data.destination,
        duration: data.duration,
        variationType: data.variationType,
        userId: userId?.substring(0, 8),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error("[Analytics] Error processing itinerary-generated event:", err);
    }
  });

  // Track booking events
  const bookingEventSchema = z.object({
    type: z.string(), // "hotel" | "activity" | "flight" | "service" | "transport"
    destination: z.string().optional(),
    price: z.number().optional(),
    travelers: z.number().optional(),
    tripId: z.string().optional(),
    itemId: z.string().optional(),
    provider: z.string().optional(), // "amadeus" | "viator" | "platform" | "external"
    bookingStatus: z.string().optional(), // "initiated" | "confirmed" | "pending"
  });


router.post("/api/analytics/booking", async (req, res) => {
    // Fire-and-forget - respond immediately
    res.status(202).json({ received: true });
    
    try {
      const validation = bookingEventSchema.safeParse(req.body);
      if (!validation.success) {
        console.warn("[Analytics] Invalid booking payload:", validation.error.flatten());
        return;
      }
      
      const data = validation.data;
      const userId = getUserId(req)!;
      
      // Track booking event
      console.log("[Analytics] Booking event tracked:", {
        type: data.type,
        destination: data.destination,
        price: data.price,
        provider: data.provider,
        status: data.bookingStatus,
        userId: userId?.substring(0, 8),
        timestamp: new Date().toISOString(),
      });
      
      // Also log to destination search patterns if destination provided (to track conversion)
      if (data.destination) {
        await storage.createDestinationSearchPattern({
          destination: data.destination,
          city: data.destination.split(",")[0]?.trim(),
          searchQuery: `booking:${data.type}`,
          searchType: "booking",
          userId: userId || undefined,
          resultsViewed: 1,
          date: new Date().toISOString().split("T")[0],
          hour: new Date().getHours(),
        }).catch(err => console.error("[Analytics] Failed to track booking destination:", err));
      }
    } catch (err) {
      console.error("[Analytics] Error processing booking event:", err);
    }
  });

  // The AI-Powered Service Recommendations endpoint
  // (POST /api/discover/recommendations) was REMOVED Jul 17, 2026 — its last
  // client consumer (the Discover "AI Suggestions" panel) was retired by the
  // funnel unification (PR #228), leaving a consumer-less endpoint (roadmap
  // 3.4, proven-dead-then-remove). If the AI-matcher growth item revives the
  // idea, restore from git history rather than rebuilding.

  // Get expert's services by status

router.get("/api/notifications", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const unreadOnly = req.query.unread === "true";
    const notifications = await storage.getNotifications(userId, unreadOnly);
    res.json(notifications);
  });

  // Get unread count

router.get("/api/notifications/unread-count", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const count = await storage.getUnreadCount(userId);
    res.json({ count });
  });

  // Mark notification as read

router.patch("/api/notifications/:id/read", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // Ownership enforced IN the update's WHERE (id + userId) — the old shape mutated first and
    // checked after, so a cross-user write landed before the 403. 404 for missing-or-not-yours
    // alike (no id-space oracle).
    const notification = await storage.markAsRead(req.params.id, userId);
    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }
    res.json(notification);
  });

  // Mark all as read

router.post("/api/notifications/mark-all-read", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    await storage.markAllAsRead(userId);
    res.json({ success: true });
  });

  // Delete notification

router.delete("/api/notifications/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // Ownership enforced IN the delete's WHERE — audit A1 proved any authenticated user could
    // delete any other user's notification (IDOR). 404 for missing-or-not-yours alike.
    const deleted = await storage.deleteNotification(req.params.id, userId);
    if (!deleted) {
      return res.status(404).json({ message: "Notification not found" });
    }
    res.json({ success: true });
  });

  // === Service Reviews Routes ===
  
  // Get reviews for a service (public: approved only)

router.get("/api/services/:serviceId/reviews", async (req, res) => {
    const all = await storage.getServiceReviews(req.params.serviceId);
    const visible = all
      .filter(r => (r as any).status === "approved" || (r as any).status === "removed")
      .map(r => {
        if ((r as any).status === "removed") {
          return { id: r.id, status: "removed", createdAt: r.createdAt };
        }
        return r;
      });
    res.json(visible);
  });

  // Flag a review (any authenticated user)
router.post("/api/reviews/:id/flag", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { reason } = req.body;
      const review = await getReviewById(req.params.id);
      if (!review) return res.status(404).json({ message: "Review not found" });
      if (review.status === "removed") return res.status(400).json({ message: "Review already removed" });
      const created = await flagReview(req.params.id, reason || null, userId);
      if (!created) return res.status(409).json({ message: "You already flagged this review" });
      res.json({ success: true });
    } catch (err) {
      console.error("Flag review error:", err);
      res.status(500).json({ message: "Failed to flag review" });
    }
  });

  // Create a review (only after completed booking)

router.post("/api/services/:serviceId/reviews", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      // Verify user has a completed booking for this service
      const bookings = await storage.getServiceBookings({ 
        travelerId: userId, 
        status: "completed" 
      });
      const bookingId = typeof req.body?.bookingId === "string" ? req.body.bookingId : "";
      const completedBooking = bookings.find(
        b => b.id === bookingId && b.serviceId === req.params.serviceId,
      );
      if (!completedBooking) {
        return res.status(403).json({ message: "You can only review services you've completed" });
      }
      
      const service = await storage.getProviderServiceById(req.params.serviceId);
      if (!service) {
        return res.status(404).json({ message: "Service not found" });
      }
      
      const input = sanitizeStringFields(insertServiceReviewSchema.parse({
        ...req.body,
        serviceId: req.params.serviceId,
        travelerId: userId,
        providerId: service.userId,
        status: "pending",
      }));
      
      const review = await storage.createServiceReview(input);
      // Ledger 2026-09-24-earner-email-notifications: the seller was never told a review landed.
      // Once per review, in-app and on their own email consent. Ancillary (§15b).
      if (service.userId && review?.id) {
        const sellerId = service.userId;
        const reviewerId = userId;
        void (async () => {
          try {
            const { sendActivityEmail, displayNameOf, earnerConsolePath } = await import("../services/activity-email.service");
            const seller = await storage.getUser(sellerId);
            const actorName = await displayNameOf(reviewerId);
            const { inserted } = await storage.createNotificationOnce({
              userId: sellerId,
              type: "review_received",
              title: "New review",
              message: `${actorName ?? "A traveler"} reviewed ${service.serviceName}. It appears on your listing once it has been checked.`,
              relatedId: String(review.id),
              relatedType: "review",
              data: { workspacePath: earnerConsolePath(seller?.role, "catalog") },
              dedupeKey: `review-received:${review.id}`,
            } as any);
            if (inserted) {
              await sendActivityEmail({
                recipientId: sellerId,
                kind: "review_received",
                actorName,
                subject: service.serviceName,
                destination: "catalog",
              });
            }
          } catch (err) {
            console.error("[reviews] seller notify failed (non-fatal):", err);
          }
        })();
      }
      res.status(201).json(review);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if (err instanceof Error && err.message === "REVIEW_ALREADY_EXISTS") {
        return res.status(409).json({ message: "This booking has already been reviewed" });
      }
      console.error("Error creating review:", err);
      res.status(500).json({ message: "Failed to create review" });
    }
  });

  // Provider responds to a review

router.get("/api/amadeus/locations", async (req, res) => {
    try {
      const { keyword, subType } = req.query;
      if (!keyword || typeof keyword !== 'string') {
        return res.status(400).json({ message: "Keyword is required" });
      }
      
      console.log(`[Amadeus Locations] Searching for: "${keyword}", subType: ${subType}`);
      
      const locationType = subType === 'CITY' ? 'CITY' : 'AIRPORT';
      
      // First, search the database cache
      const cachedLocations = await storage.searchLocationCache(keyword, locationType);
      console.log(`[Amadeus Locations] Found ${cachedLocations.length} cached locations for "${keyword}"`);
      
      if (cachedLocations.length > 0) {
        // Return cached locations using rawData for exact Amadeus API format matching
        const formattedLocations = cachedLocations.map(loc => {
          // If rawData exists, use it directly for exact API format
          if (loc.rawData && typeof loc.rawData === 'object' && Object.keys(loc.rawData).length > 0) {
            return loc.rawData;
          }
          // Fallback: construct from individual fields
          return {
            type: "location",
            subType: loc.locationType,
            name: loc.name,
            detailedName: loc.detailedName,
            id: loc.iataCode,
            iataCode: loc.iataCode,
            geoCode: loc.latitude && loc.longitude ? {
              latitude: Number(loc.latitude),
              longitude: Number(loc.longitude)
            } : undefined,
            address: {
              cityName: loc.cityName,
              cityCode: loc.cityCode,
              countryName: loc.countryName,
              countryCode: loc.countryCode,
              regionCode: loc.regionCode,
              stateCode: loc.stateCode,
            },
            timeZoneOffset: loc.timeZoneOffset,
            analytics: loc.travelerScore ? { travelers: { score: loc.travelerScore } } : undefined,
          };
        });
        // Sort by relevance: exact name match first, then by traveler score
        formattedLocations.sort((a: any, b: any) => {
          const keywordLower = keyword.toLowerCase();
          const nameA = (a.name || '').toLowerCase();
          const nameB = (b.name || '').toLowerCase();
          const cityA = (a.address?.cityName || '').toLowerCase();
          const cityB = (b.address?.cityName || '').toLowerCase();
          
          // Exact match on name or city name gets highest priority
          const exactMatchA = nameA === keywordLower || cityA === keywordLower;
          const exactMatchB = nameB === keywordLower || cityB === keywordLower;
          
          if (exactMatchA && !exactMatchB) return -1;
          if (!exactMatchA && exactMatchB) return 1;
          
          // Then sort by traveler score (higher is better)
          const scoreA = a.analytics?.travelers?.score ?? 0;
          const scoreB = b.analytics?.travelers?.score ?? 0;
          return scoreB - scoreA;
        });
        console.log(`[Amadeus Locations] Sorted results - first: ${(formattedLocations[0] as any)?.name} (score: ${(formattedLocations[0] as any)?.analytics?.travelers?.score ?? 0})`);
        return res.json(formattedLocations);
      }
      
      // Cache miss: the live location provider (Amadeus) was dropped per
      // DECISIONS.md ruling 34 (2026-08-05). location_cache is the only source now.
      const locations: any[] = [];
      
      // Sort by relevance: exact name match first, then by traveler score
      locations.sort((a: any, b: any) => {
        const keywordLower = keyword.toLowerCase();
        const nameA = (a.name || '').toLowerCase();
        const nameB = (b.name || '').toLowerCase();
        const cityA = (a.address?.cityName || '').toLowerCase();
        const cityB = (b.address?.cityName || '').toLowerCase();
        
        // Exact match on name or city name gets highest priority
        const exactMatchA = nameA === keywordLower || cityA === keywordLower;
        const exactMatchB = nameB === keywordLower || cityB === keywordLower;
        
        if (exactMatchA && !exactMatchB) return -1;
        if (!exactMatchA && exactMatchB) return 1;
        
        // Then sort by traveler score (higher is better)
        const scoreA = a.analytics?.travelers?.score ?? 0;
        const scoreB = b.analytics?.travelers?.score ?? 0;
        return scoreB - scoreA;
      });
      
      res.json(locations);
    } catch (error: any) {
      console.error('Location search error:', error);
      res.status(500).json({ message: error.message || "Location search failed" });
    }
  });

  // GET /api/amadeus/flights RETIRED (flight-repoint, Aug 2026): the Amadeus service was
  // deleted (DECISIONS.md ruling 34) and the stub answered `[]` to a client that no longer
  // exists — flights are served by GET /api/catalog/flights (Aviasales/Travelpayouts).

  // ============ VIATOR API ROUTES ============

  // Search activities by destination (freetext search)

router.get("/api/viator/activities", isAuthenticated, async (req, res) => {
    try {
      const { destination, currency, count } = req.query;
      
      if (!destination || typeof destination !== 'string') {
        return res.status(400).json({ message: "destination is required" });
      }
      
      // Try to get from API first
      try {
        const result = await viatorService.searchByFreetext(
          destination,
          (currency as string) || 'USD',
          count ? parseInt(count as string, 10) : 20
        );
        res.json(result);
      } catch (apiError: any) {
        // If API fails, check if it's a temporary server error
        if (apiError.message?.includes('500')) {
          console.error('Viator API temporarily unavailable:', apiError.message);
          // Return empty results with a service notice instead of error
          res.json({
            products: [],
            totalCount: 0,
            serviceNotice: "The activities service is temporarily unavailable. Please try again in a few minutes."
          });
        } else {
          throw apiError;
        }
      }
    } catch (error: any) {
      console.error('Viator activity search error:', error);
      res.status(500).json({ message: error.message || "Activity search failed" });
    }
  });

  // Get activity details by product code

router.get("/api/viator/activities/:productCode", isAuthenticated, async (req, res) => {
    try {
      const { productCode } = req.params;
      
      const product = await viatorService.getProductDetails(productCode);
      
      if (!product) {
        return res.status(404).json({ message: "Activity not found" });
      }
      
      res.json(product);
    } catch (error: any) {
      console.error('Viator product details error:', error);
      res.status(500).json({ message: error.message || "Failed to get activity details" });
    }
  });

  // Check availability for an activity

router.post("/api/viator/availability", isAuthenticated, async (req, res) => {
    try {
      const { productCode, travelDate, travelers } = req.body;
      
      if (!productCode || !travelDate) {
        return res.status(400).json({ message: "productCode and travelDate are required" });
      }
      
      const paxMix = [{ ageBand: 'ADULT', numberOfTravelers: travelers || 1 }];
      const availability = await viatorService.checkAvailability(productCode, travelDate, paxMix);
      
      res.json(availability);
    } catch (error: any) {
      console.error('Viator availability check error:', error);
      res.status(500).json({ message: error.message || "Availability check failed" });
    }
  });

  // Get Viator destinations

router.get("/api/viator/destinations", isAuthenticated, async (req, res) => {
    try {
      const destinations = await viatorService.getDestinations();
      res.json(destinations);
    } catch (error: any) {
      console.error('Viator destinations error:', error);
      res.status(500).json({ message: error.message || "Failed to get destinations" });
    }
  });

  // ============ CACHED DATA WITH LOCATIONS API ============

  // Get cached hotels with location data for mapping

router.get("/api/cache/hotels", isAuthenticated, async (req, res) => {
    try {
      const { cityCode, checkInDate, checkOutDate, adults, rooms, currency } = req.query;
      
      if (!cityCode || !checkInDate || !checkOutDate || !adults) {
        return res.status(400).json({ 
          message: "Required fields: cityCode, checkInDate, checkOutDate, adults" 
        });
      }
      
      const result = await cacheService.getHotelsWithCache({
        cityCode: cityCode as string,
        checkInDate: checkInDate as string,
        checkOutDate: checkOutDate as string,
        adults: parseInt(adults as string, 10),
        roomQuantity: rooms ? parseInt(rooms as string, 10) : 1,
        currency: (currency as string) || 'USD',
      });
      
      res.json({
        hotels: result.data,
        fromCache: result.fromCache,
        lastUpdated: result.lastUpdated,
      });
    } catch (error: any) {
      console.error('Cached hotel search error:', error);
      res.status(500).json({ message: error.message || "Hotel search failed" });
    }
  });

  // Get cached activities with location data for mapping

router.get("/api/cache/activities", async (req, res) => {
    try {
      const { destination, currency, count } = req.query;
      
      if (!destination || typeof destination !== 'string') {
        return res.status(400).json({ message: "destination is required" });
      }
      
      const result = await cacheService.getActivitiesWithCache(
        destination,
        (currency as string) || 'USD',
        count ? parseInt(count as string, 10) : 20
      );
      
      res.json({
        activities: result.data,
        fromCache: result.fromCache,
        lastUpdated: result.lastUpdated,
      });
    } catch (error: any) {
      console.error('Cached activity search error:', error);
      res.status(500).json({ message: error.message || "Activity search failed" });
    }
  });

  // GET /api/cache/flights RETIRED (flight-repoint, Aug 2026): the flight_cache table had no
  // writer since the Amadeus drop (ruling 34), so this could only ever replay stale rows or
  // answer empty. Its sole client (the GDS-style FlightSearch component) is deleted; the
  // flights tab now reads GET /api/catalog/flights. The table itself is now RETIRED too —
  // dropped by migration 176 (with transfer_cache and safety_cache) and removed from
  // shared/schema.ts in the same commit.

  // Get map markers for hotels in a destination

router.get("/api/cache/map/hotels", isAuthenticated, async (req, res) => {
    try {
      const { cityCode } = req.query;
      const markers = await cacheService.getCachedHotelsWithLocations(cityCode as string);
      res.json(markers);
    } catch (error: any) {
      console.error('Hotel map markers error:', error);
      res.status(500).json({ message: error.message || "Failed to get hotel markers" });
    }
  });

  // Get map markers for activities in a destination

router.get("/api/cache/map/activities", isAuthenticated, async (req, res) => {
    try {
      const { destination } = req.query;
      const markers = await cacheService.getCachedActivitiesWithLocations(destination as string);
      res.json(markers);
    } catch (error: any) {
      console.error('Activity map markers error:', error);
      res.status(500).json({ message: error.message || "Failed to get activity markers" });
    }
  });

  // Verify availability before purchase
  const verifyItemSchema = z.object({
    type: z.enum(['hotel', 'activity', 'flight']),
    id: z.string(),
    checkInDate: z.string().optional(),
    checkOutDate: z.string().optional(),
    travelDate: z.string().optional(),
    adults: z.number().optional(),
    rooms: z.number().optional(),
    currency: z.string().optional(),
  });

  const verifyAvailabilitySchema = z.object({
    items: z.array(verifyItemSchema).min(1).max(50),
  });


router.post("/api/cache/verify-availability", isAuthenticated, async (req, res) => {
    try {
      const parseResult = verifyAvailabilitySchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Invalid request", 
          errors: parseResult.error.errors 
        });
      }

      const { items } = parseResult.data;
      
      const results = await Promise.all(items.map(async (item) => {
        if (item.type === 'hotel') {
          const hotelId = item.id.replace('hotel-', '');
          if (!item.checkInDate || !item.checkOutDate) {
            return { ...item, available: false, error: 'checkInDate and checkOutDate required for hotels' };
          }
          const result = await cacheService.verifyHotelAvailability(
            hotelId, 
            item.checkInDate, 
            item.checkOutDate,
            { 
              adults: item.adults, 
              rooms: item.rooms, 
              currency: item.currency 
            }
          );
          return { ...item, ...result };
        } else if (item.type === 'activity') {
          const productCode = item.id.replace('activity-', '');
          const result = await cacheService.verifyActivityAvailability(productCode, item.travelDate);
          return { ...item, ...result };
        }
        return { ...item, available: true };
      }));
      
      res.json({ 
        items: results,
        allAvailable: results.every(r => r.available),
        priceChanges: results.filter((r: any) => r.priceChanged),
      });
    } catch (error: any) {
      console.error('Availability verification error:', error);
      res.status(500).json({ message: error.message || "Verification failed" });
    }
  });

  // Clean up expired cache entries

router.post("/api/cache/cleanup", isAuthenticated, async (req, res) => {
    try {
      const result = await cacheService.cleanupExpiredCache();
      res.json({ 
        message: "Cache cleanup complete",
        deleted: result,
      });
    } catch (error: any) {
      console.error('Cache cleanup error:', error);
      res.status(500).json({ message: error.message || "Cleanup failed" });
    }
  });

  // ============ FILTERING AND SORTING API ============

  // Zod schemas for filter validation
  const hotelFilterSchema = z.object({
    cityCode: z.string().max(10).optional(),
    searchQuery: z.string().max(200).optional(),
    priceMin: z.coerce.number().min(0).max(100000).optional(),
    priceMax: z.coerce.number().min(0).max(100000).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    preferenceTags: z.string().max(500).optional(),
    county: z.string().max(100).optional(),
    state: z.string().max(100).optional(),
    countryCode: z.string().max(5).optional(),
    sortBy: z.enum(['price_low', 'price_high', 'rating', 'popularity', 'newest']).optional(),
    limit: z.coerce.number().min(1).max(100).default(20),
    offset: z.coerce.number().min(0).default(0),
  });

  const activityFilterSchema = z.object({
    destination: z.string().max(200).optional(),
    searchQuery: z.string().max(200).optional(),
    priceMin: z.coerce.number().min(0).max(100000).optional(),
    priceMax: z.coerce.number().min(0).max(100000).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    preferenceTags: z.string().max(500).optional(),
    category: z.string().max(100).optional(),
    county: z.string().max(100).optional(),
    state: z.string().max(100).optional(),
    countryCode: z.string().max(5).optional(),
    sortBy: z.enum(['price_low', 'price_high', 'rating', 'popularity', 'newest']).optional(),
    limit: z.coerce.number().min(1).max(100).default(20),
    offset: z.coerce.number().min(0).default(0),
  });

  // Get filtered hotels with pagination

router.get("/api/cache/filter/hotels", isAuthenticated, async (req, res) => {
    try {
      const parsed = hotelFilterSchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid filter parameters", errors: parsed.error.errors });
      }
      const filters = parsed.data;

      const result = await cacheService.getFilteredHotels({
        cityCode: filters.cityCode,
        searchQuery: filters.searchQuery,
        priceMin: filters.priceMin,
        priceMax: filters.priceMax,
        minRating: filters.minRating,
        preferenceTags: filters.preferenceTags ? filters.preferenceTags.split(',').filter(t => t.trim()) : undefined,
        county: filters.county,
        state: filters.state,
        countryCode: filters.countryCode,
        sortBy: filters.sortBy,
        limit: filters.limit,
        offset: filters.offset,
      });

      res.json(result);
    } catch (error: any) {
      console.error('Filter hotels error:', error);
      res.status(500).json({ message: error.message || "Filter failed" });
    }
  });

  // Get filtered activities with pagination

router.get("/api/cache/filter/activities", isAuthenticated, async (req, res) => {
    try {
      const parsed = activityFilterSchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid filter parameters", errors: parsed.error.errors });
      }
      const filters = parsed.data;

      const result = await cacheService.getFilteredActivities({
        destination: filters.destination,
        searchQuery: filters.searchQuery,
        priceMin: filters.priceMin,
        priceMax: filters.priceMax,
        minRating: filters.minRating,
        preferenceTags: filters.preferenceTags ? filters.preferenceTags.split(',').filter(t => t.trim()) : undefined,
        category: filters.category,
        county: filters.county,
        state: filters.state,
        countryCode: filters.countryCode,
        sortBy: filters.sortBy,
        limit: filters.limit,
        offset: filters.offset,
      });

      res.json(result);
    } catch (error: any) {
      console.error('Filter activities error:', error);
      res.status(500).json({ message: error.message || "Filter failed" });
    }
  });

  // Get available preference tags with counts

router.get("/api/cache/preference-tags/:itemType", isAuthenticated, async (req, res) => {
    try {
      const { itemType } = req.params;
      if (itemType !== 'hotel' && itemType !== 'activity') {
        return res.status(400).json({ message: "itemType must be 'hotel' or 'activity'" });
      }
      const tags = await cacheService.getAvailablePreferenceTags(itemType);
      res.json(tags);
    } catch (error: any) {
      console.error('Get preference tags error:', error);
      res.status(500).json({ message: error.message || "Failed to get preference tags" });
    }
  });

  // Get available categories with counts (for activities)

router.get("/api/cache/categories", isAuthenticated, async (req, res) => {
    try {
      const categories = await cacheService.getAvailableCategories();
      res.json(categories);
    } catch (error: any) {
      console.error('Get categories error:', error);
      res.status(500).json({ message: error.message || "Failed to get categories" });
    }
  });

  // ============ CACHE SCHEDULER ROUTES ============

  // Get cache freshness status

router.get("/api/cache/status", isAuthenticated, async (req, res) => {
    try {
      const status = await cacheSchedulerService.getCacheFreshnessStatus();
      res.json(status);
    } catch (error: any) {
      console.error('Get cache status error:', error);
      res.status(500).json({ message: error.message || "Failed to get cache status" });
    }
  });

  // Trigger manual cache refresh (admin only)

// Admin-only (board task #1334, ledger `2026-09-23-phase1-security`): a full refresh re-fetches every
// external API the cache holds, so any signed-in user could spend the platform's partner quotas.
// Same gate as the two Fever refresh routes below; no client calls this route.
router.post("/api/cache/refresh", isAuthenticated, requireDbAdmin, async (req, res) => {
    try {
      if (cacheSchedulerService.isCurrentlyRefreshing()) {
        return res.status(409).json({ message: "Cache refresh already in progress" });
      }
      
      const stats = await cacheSchedulerService.triggerManualRefresh();
      res.json({
        message: "Cache refresh completed",
        stats,
      });
    } catch (error: any) {
      console.error('Manual cache refresh error:', error);
      res.status(500).json({ message: error.message || "Cache refresh failed" });
    }
  });

  // Pre-checkout verification endpoint
  const checkoutVerifySchema = z.object({
    items: z.array(z.object({
      type: z.enum(['hotel', 'activity', 'flight']),
      id: z.string().max(100),
      params: z.object({
        checkInDate: z.string().optional(),
        checkOutDate: z.string().optional(),
        travelDate: z.string().optional(),
        adults: z.number().optional(),
        rooms: z.number().optional(),
        currency: z.string().optional(),
      }).optional(),
    })).max(20),
  });


router.post("/api/cache/checkout-verify", isAuthenticated, async (req, res) => {
    try {
      const parsed = checkoutVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.errors });
      }

      const results = await cacheSchedulerService.verifyAndRefreshForCheckout(parsed.data.items);
      
      const allVerified = results.every(r => r.verified);
      const priceChanges = results.filter(r => r.priceChanged);
      
      res.json({
        verified: allVerified,
        items: results,
        priceChanges: priceChanges.length > 0 ? priceChanges : null,
        message: allVerified 
          ? "All items verified successfully" 
          : "Some items could not be verified",
      });
    } catch (error: any) {
      console.error('Checkout verification error:', error);
      res.status(500).json({ message: error.message || "Verification failed" });
    }
  });

  // ============ CLAUDE AI ROUTES ============

  // Zod schemas for Claude API validation
  const claudeCartItemSchema = z.object({
    id: z.string().max(100),
    type: z.string().max(50),
    name: z.string().max(500),
    price: z.number().min(0).max(1000000),
    details: z.string().max(1000).optional(),
    metadata: z.object({
      cabin: z.string().max(50).optional(),
      baggage: z.string().max(100).optional(),
      stops: z.number().min(0).max(10).optional(),
      duration: z.string().max(50).optional(),
      airline: z.string().max(100).optional(),
      departureTime: z.string().max(50).optional(),
      arrivalTime: z.string().max(50).optional(),
      refundable: z.boolean().optional(),
      cancellationDeadline: z.string().max(100).optional(),
      boardType: z.string().max(50).optional(),
      nights: z.number().min(0).max(365).optional(),
      checkInDate: z.string().max(20).optional(),
      checkOutDate: z.string().max(20).optional(),
      meetingPoint: z.string().max(500).optional(),
      meetingPointCoordinates: z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }).optional(),
      travelers: z.number().min(1).max(100).optional(),
    }).passthrough().optional(),
  });

  const claudeOptimizeSchema = z.object({
    destination: z.string().min(1).max(200),
    startDate: z.string().max(20),
    endDate: z.string().max(20),
    travelers: z.number().min(1).max(100).optional(),
    budget: z.number().min(0).max(10000000).optional(),
    cartItems: z.array(claudeCartItemSchema).max(50),
    preferences: z.object({
      pacePreference: z.enum(['relaxed', 'moderate', 'packed']).optional(),
      prioritizeProximity: z.boolean().optional(),
      prioritizeBudget: z.boolean().optional(),
      prioritizeRatings: z.boolean().optional(),
    }).optional(),
  });

  const claudeTransportSchema = z.object({
    hotelLocation: z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      address: z.string().max(500),
    }),
    activityLocations: z.array(z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      address: z.string().max(500),
      name: z.string().max(300),
    })).max(20),
  });

  const claudeRecommendationsSchema = z.object({
    destination: z.string().min(1).max(200),
    dates: z.object({
      start: z.string().max(20),
      end: z.string().max(20),
    }),
    interests: z.array(z.string().max(50)).max(20),
  });

  // Optimize itinerary using Claude
  //
  // AI RATE LIMIT (audit finding 9, ledger 2026-09-03-security-9-11-13): every /api/claude/* and
  // /api/grok/* handler below (today only /api/grok/match-experts) carries the SHARED `aiRateLimiter` (infrastructure/rate-limiter,
  // 10/min/IP) as its FIRST middleware — the same limiter and the same limiter-before-auth
  // placement the five already-covered AI routes use (advisor.routes.ts, demand.routes.ts,
  // trip-context.routes.ts, /api/transport-packages/generate below, routes.ts's itinerary
  // recommendations). ONE limiter, never a second implementation (§18 rule 1).
  // These paths are NOT under the /api/ai prefix, so `app.use("/api/ai", aiRateLimiter)` in
  // server/index.ts never matched them and only the general 100/min IP limiter applied — which
  // made POST /api/grok/chat (arbitrary `messages` + `systemContext` forwarded to the model) an
  // open LLM proxy on the platform's keys for anyone with an account. (That route and its four
  // client-less siblings were deleted with the xAI retirement, ledger `2026-09-30-retire-xai`;
  // /api/grok/match-experts keeps its path because a client calls it, and runs on Anthropic.)
  // Pinned by server/__tests__/ai-rate-limit-coverage.test.ts.

router.post("/api/claude/optimize-itinerary", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const parsed = claudeOptimizeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const { destination, startDate, endDate, travelers, budget, cartItems, preferences } = parsed.data;
      
      // Strip rawData from cart items to prevent prompt injection and reduce payload size
      const sanitizedCartItems = cartItems.map(item => ({
        ...item,
        metadata: item.metadata ? { ...item.metadata, rawData: undefined } : undefined,
      }));
      
      const result = await claudeService.optimizeItinerary({
        destination,
        startDate,
        endDate,
        travelers: travelers || 1,
        budget,
        cartItems: sanitizedCartItems,
        preferences,
      });
      
      res.json(result);
    } catch (error: any) {
      console.error('Claude itinerary optimization error:', error);
      res.status(500).json({ message: error.message || "Itinerary optimization failed" });
    }
  });

  // Analyze transportation needs

router.post("/api/claude/transportation-analysis", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const parsed = claudeTransportSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const { hotelLocation, activityLocations } = parsed.data;
      
      const result = await claudeService.analyzeTransportationNeeds(hotelLocation, activityLocations);
      res.json(result);
    } catch (error: any) {
      console.error('Claude transportation analysis error:', error);
      res.status(500).json({ message: error.message || "Transportation analysis failed" });
    }
  });

  // Generate transport packages for trip segments
  const transportPackageSegmentSchema = z.object({
    id: z.string().trim().min(1).max(100),
    type: z.string().trim().min(1).max(80),
    from: z.object({
      name: z.string().trim().min(1).max(200),
      type: z.string().trim().min(1).max(80),
    }).strict(),
    to: z.object({
      name: z.string().trim().min(1).max(200),
      type: z.string().trim().min(1).max(80),
    }).strict(),
    date: z.string().trim().max(32).optional(),
  }).strict();

  const transportPackageRequestSchema = z.object({
    segments: z.array(transportPackageSegmentSchema).min(1).max(50),
    destination: z.string().trim().min(1).max(200),
    travelers: z.number().int().min(1).max(50).default(1),
    tripDays: z.number().int().min(1).max(365).default(1),
  }).strict();


router.post("/api/transport-packages/generate", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const parsed = transportPackageRequestSchema.parse(req.body);
      const { segments, destination, travelers, tripDays } = parsed;

      const segmentsDescription = segments.map(s =>
        `- Segment "${s.id}" (${s.type}): from ${s.from.name} (${s.from.type}) to ${s.to.name} (${s.to.type})${s.date ? ` on ${s.date}` : ''}`
      ).join('\n');

      const systemPrompt = `You are a transportation planning expert. Generate exactly 3 transport packages for a trip. Always respond with valid JSON only, no markdown or explanation outside the JSON.`;

      const userPrompt = `Generate 3 transport packages for a ${tripDays}-day trip to ${destination} with ${travelers} traveler(s).

TRANSPORT SEGMENTS NEEDED:
${segmentsDescription}

Generate exactly 3 packages:
1. "Private Car Service" (id: "private") - Private car/taxi for all legs. Icon: "car". High convenience, low eco score.
2. "Public Transit" (id: "public") - Buses, metro, trains for all legs. Icon: "train". Low cost, high eco score.
3. "Smart Hybrid" (id: "hybrid") - AI picks the best mode per leg balancing cost, time, and convenience. Icon: "sparkles". Best overall value.

For each package, provide:
- Realistic cost estimates (min/max in USD) based on ${destination} local transport prices
- Total estimated travel time across all legs
- Convenience score (0-100)
- Eco score (0-100)
- Best for description
- Per-leg details with mode, provider name, estimated cost range, estimated duration, and notes

Respond with this exact JSON structure:
{
  "packages": [
    {
      "id": "private",
      "name": "Private Car Service",
      "icon": "car",
      "description": "Door-to-door private car for all legs",
      "totalCost": { "min": <number>, "max": <number> },
      "totalTime": "<e.g. 2h 30m>",
      "convenience": <0-100>,
      "ecoScore": <0-100>,
      "bestFor": "<short description>",
      "legs": [
        {
          "segmentId": "<matching segment id>",
          "mode": "<private_car|taxi|uber|metro|bus|train|shuttle|rideshare|walk|ferry>",
          "provider": "<provider name>",
          "estimatedCost": { "min": <number>, "max": <number> },
          "estimatedDuration": "<e.g. 35 min>",
          "notes": "<helpful note about this leg>"
        }
      ]
    }
  ]
}`;

      const aiResponse = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      });
      trackAnthropicResponse(aiResponse, { sourceType: "ai_content" });

      const responseText = aiResponse.content[0]?.type === "text" ? aiResponse.content[0].text : "";

      let jsonText = responseText;
      const codeBlockMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlockMatch) {
        jsonText = codeBlockMatch[1].trim();
      } else {
        const jsonObjMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonObjMatch) {
          jsonText = jsonObjMatch[0];
        }
      }

      const result = JSON.parse(jsonText);

      const packageResponseSchema = z.object({
        packages: z.array(z.object({
          id: z.string(),
          name: z.string(),
          icon: z.string(),
          description: z.string(),
          totalCost: z.object({ min: z.number(), max: z.number() }),
          totalTime: z.string(),
          convenience: z.number().min(0).max(100),
          ecoScore: z.number().min(0).max(100),
          bestFor: z.string(),
          legs: z.array(z.object({
            segmentId: z.string(),
            mode: z.string(),
            provider: z.string(),
            estimatedCost: z.object({ min: z.number(), max: z.number() }),
            estimatedDuration: z.string(),
            notes: z.string(),
          })),
        })).min(1),
      });

      const validated = packageResponseSchema.safeParse(result);
      if (!validated.success) {
        console.error("AI response validation failed:", validated.error.flatten());
        return res.status(500).json({ message: "AI generated an invalid response format. Please try again." });
      }

      res.json(validated.data);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid request", errors: error.flatten() });
      }
      console.error("Transport package generation error:", error);
      res.status(500).json({ message: error.message || "Failed to generate transport packages" });
    }
  });

  // Full itinerary graph analysis (Airport → Hotel → Activities → Hotel → Airport)

router.post("/api/claude/full-itinerary-graph", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const schema = z.object({
        flightInfo: z.object({
          arrivalAirport: z.string().optional(),
          arrivalAirportCoords: z.object({ lat: z.number(), lng: z.number() }).optional(),
          departureAirport: z.string().optional(),
          departureAirportCoords: z.object({ lat: z.number(), lng: z.number() }).optional(),
          arrivalTime: z.string().optional(),
          departureTime: z.string().optional(),
        }).optional().default({}),
        hotelLocation: z.object({
          lat: z.number(),
          lng: z.number(),
          address: z.string(),
          name: z.string(),
        }),
        activityLocations: z.array(z.object({
          lat: z.number(),
          lng: z.number(),
          address: z.string(),
          name: z.string(),
          date: z.string().optional(),
          time: z.string().optional(),
        })),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const { flightInfo, hotelLocation, activityLocations } = parsed.data;
      
      const result = await claudeService.analyzeFullItineraryGraph(
        flightInfo || {},
        hotelLocation,
        activityLocations
      );
      res.json(result);
    } catch (error: any) {
      console.error('Claude full itinerary graph analysis error:', error);
      res.status(500).json({ message: error.message || "Full itinerary graph analysis failed" });
    }
  });

  // Get travel recommendations

router.post("/api/claude/recommendations", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const parsed = claudeRecommendationsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const { destination, dates, interests } = parsed.data;
      
      const result = await claudeService.generateTravelRecommendations(destination, dates, interests);
      res.json(result);
    } catch (error: any) {
      console.error('Claude recommendations error:', error);
      res.status(500).json({ message: error.message || "Recommendations generation failed" });
    }
  });

  // Google Routes API - Single transit route

router.post("/api/routes/transit", isAuthenticated, async (req, res) => {
    try {
      const parsed = TransitRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const route = await getTransitRoute(parsed.data);
      
      if (!route) {
        return res.status(404).json({ message: "No transit route found" });
      }
      
      res.json(route);
    } catch (error: any) {
      console.error('Routes API error:', error);
      res.status(500).json({ message: error.message || "Transit route lookup failed" });
    }
  });

  // Google Routes API - Multiple transit routes from one origin to many destinations
  const multiTransitSchema = z.object({
    origin: z.object({
      lat: z.number(),
      lng: z.number(),
      name: z.string().optional(),
    }),
    destinations: z.array(z.object({
      id: z.string(),
      lat: z.number(),
      lng: z.number(),
      name: z.string(),
    })),
  });


router.post("/api/routes/transit-multi", isAuthenticated, async (req, res) => {
    try {
      const parsed = multiTransitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }
      
      const { origin, destinations } = parsed.data;
      const routesMap = await getMultipleTransitRoutes(origin, destinations);
      
      const routes: Record<string, any> = {};
      routesMap.forEach((route, id) => {
        routes[id] = route;
      });
      
      res.json({ routes });
    } catch (error: any) {
      console.error('Routes API multi error:', error);
      res.status(500).json({ message: error.message || "Transit routes lookup failed" });
    }
  });

  // Google Maps Geocoding API - Convert place name to coordinates
  const geocodeSchema = z.object({
    address: z.string().min(1),
  });

  // Geocoding endpoint - public access since it's just a geographic lookup.
  // Routes through the single server geocode path (server/utils/geocode.ts) — same one
  // GET /api/geocode uses — instead of hand-rolling its own fetch. No fabricated fallback:
  // a substring-matched hardcoded city-centre dictionary (FALLBACK_COORDINATES) used to stand
  // in here on a Google miss, which contradicted the §13 / migration-129 no-fabrication
  // posture (docs/briefs/PROVIDER_LOGISTICS_DISTRIBUTION_SPEC.md D4). A miss now returns an
  // honest 404 — never a guessed coordinate. Both known callers already treat a non-ok
  // response as "no location", not a crash (client/src/components/provider/catalog-map-view.tsx,
  // client/src/pages/experience-template.tsx).

  // R312: session required — every call spends a Maps request (Geocoding / Places), and a public
  // endpoint that spends money is an abuse vector whatever its daily cap (decision-maker, Oct 4).
router.post("/api/geocode", isAuthenticated, async (req, res) => {
    try {
      const parsed = geocodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }

      const { address } = parsed.data;
      const result = await geocodeAddress(address);
      if (result) {
        return res.json(result);
      }
      // DB-backed fallback (migration 217): admin-curated city-centre coordinates in
      // geocode_fallbacks — curated data, not fabrication, so the §13 posture holds.
      // A miss there too stays an honest 404, never a guessed coordinate.
      const dbFallback = await storage.getGeocodeFallback(address);
      if (dbFallback) {
        return res.json({ ...dbFallback, fallback: true });
      }
      return res.status(404).json({ message: "Location not found" });
    } catch (error: any) {
      console.error('Geocoding API error:', error);
      res.status(500).json({ message: error.message || "Geocoding failed" });
    }
  });

  // === GROK AI INTEGRATION ROUTES ===

  // Expert Matching - Match experts to traveler needs
  const expertMatchSchema = z.object({
    // Legacy format: full travelerProfile object
    travelerProfile: z.object({
      destination: z.string(),
      tripDates: z.object({
        start: z.string(),
        end: z.string(),
      }).optional(),
      eventType: z.string().optional(),
      budget: z.number().optional(),
      travelers: z.number(),
      interests: z.array(z.string()).optional(),
      preferences: z.record(z.any()).optional(),
    }).optional(),
    // New format from AIMatchedExpertsSection
    tripDetails: z.object({
      destination: z.string(),
      dates: z.object({ start: z.string().optional(), end: z.string().optional() }).optional(),
      travelers: z.number().optional(),
      experienceType: z.string().optional(),
      preferences: z.array(z.string()).optional(),
      budget: z.object({ min: z.number(), max: z.number() }).optional(),
    }).optional(),
    tripId: z.string().optional(),
    expertIds: z.array(z.string()).optional(),
    limit: z.number().optional().default(5),
  });


router.post("/api/grok/match-experts", aiRateLimiter, isAuthenticated, async (req, res) => {
    try {
      const parsed = expertMatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }

      if (!parsed.data.travelerProfile && !parsed.data.tripDetails) {
        return res.status(400).json({ message: "Either travelerProfile or tripDetails is required" });
      }

      // Support both Replit Auth (claims.sub) and email auth (id)
      const userId = getUserId(req)!;
      const { expertIds, limit } = parsed.data;

      // Normalize to a common travelerProfile shape
      let travelerProfile: any;
      if (parsed.data.travelerProfile) {
        travelerProfile = parsed.data.travelerProfile;
      } else {
        const td = parsed.data.tripDetails!;
        travelerProfile = {
          destination: td.destination,
          tripDates: td.dates,
          budget: td.budget?.max,
          travelers: td.travelers ?? 2,
          eventType: td.experienceType,
          interests: td.preferences || [],
        };
      }

      // Get expert profiles from database. B3 ruling 4: a RECOMMENDATION is a first match, so only
      // ROUTABLE experts (the predicate every routing selector reads) — never a seed or Pending account.
      const expertsQuery = await getRoutableLocalExpertUsers();

      let expertsList = expertIds
        ? expertsQuery.filter(e => expertIds.includes(e.id))
        : expertsQuery.slice(0, limit || 5);

      if (expertsList.length === 0) {
        return res.json({ matches: [] });
      }

      // Get local expert forms for more profile info
      const expertForms = await getApprovedExpertForms();

      // Build full expert objects matching the client's MatchedExpert.expert shape
      const expertObjs = expertsList.map(expert => {
        const form = expertForms.find((f: any) => f.userId === expert.id);
        return {
          id: expert.id,
          firstName: expert.firstName || "",
          lastName: expert.lastName || "",
          profileImageUrl: expert.profileImageUrl || null,
          bio: form?.bio || "",
          specialties: (form?.specialties as string[]) || [],
          reviewsCount: 0,
          tripsCount: 0,
          responseTime: (form as any)?.responseTime || "< 1 hour",
          verified: (expert as any).verified || false,
          superExpert: false,
          expertForm: form ? {
            destinations: (form.destinations as string[]) || [],
            languages: (form.languages as string[]) || [],
            yearsExperience: form.yearsOfExperience || "",
            responseTime: (form as any).responseTime || "",
          } : undefined,
          experienceTypes: [],
          selectedServices: [],
          specializations: (form?.specialties as string[]) || [],
        };
      });

      // Simplified profiles for AI matching
      const grokProfiles = expertObjs.map(e => ({
        id: e.id,
        name: `${e.firstName} ${e.lastName}`.trim() || "Expert",
        destinations: (e.expertForm?.destinations as string[]) || [],
        specialties: e.specialties,
        experienceTypes: [],
        languages: (e.expertForm?.languages as string[]) || [],
        yearsOfExperience: e.expertForm?.yearsExperience || "1-3 years",
        bio: e.bio,
        averageRating: 4.5,
        reviewCount: 0,
      }));

      let shapedMatches: any[];
      try {
        const grokMatches = await aiOrchestrator.matchExperts(
          travelerProfile,
          grokProfiles,
          { userId, limit }
        );

        shapedMatches = grokMatches.map((m: any) => {
          const expertObj = expertObjs.find(e => e.id === m.expertId) || expertObjs[0];
          return {
            expert: expertObj,
            score: m.overallScore ?? 85,
            breakdown: {
              destinationExpertise: m.breakdown?.destinationMatch ?? 80,
              styleAlignment: m.breakdown?.specialtyMatch ?? 80,
              budgetFit: m.breakdown?.budgetAlignment ?? 80,
              experienceRelevance: m.breakdown?.experienceTypeMatch ?? 80,
              availability: m.breakdown?.availabilityScore ?? 80,
            },
            reasoning: m.reasoning || `Expert in ${travelerProfile.destination || "this destination"}`,
            strengths: m.strengths || [],
          };
        });

        // Store match scores (fire-and-forget)
        for (const m of grokMatches) {
          insertExpertMatchScore({
            expertId: m.expertId,
            travelerId: userId,
            overallScore: m.overallScore,
            destinationMatch: m.breakdown?.destinationMatch ?? 0,
            specialtyMatch: m.breakdown?.specialtyMatch ?? 0,
            experienceTypeMatch: m.breakdown?.experienceTypeMatch ?? 0,
            budgetAlignment: m.breakdown?.budgetAlignment ?? 0,
            availabilityScore: m.breakdown?.availabilityScore ?? 0,
            strengths: m.strengths,
            reasoning: m.reasoning,
            requestContext: travelerProfile,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          });

          storage.createExpertMatchAnalytics({
            expertId: m.expertId,
            travelerId: userId,
            matchScore: m.overallScore,
            breakdown: m.breakdown,
            reasoning: m.reasoning,
            travelerDestination: travelerProfile.destination,
            travelerBudget: travelerProfile.budget?.toString(),
            travelerInterests: travelerProfile.interests || [],
            travelerGroupSize: travelerProfile.travelers,
          }).catch(err => console.error("Failed to store match analytics:", err));
        }
      } catch (_grokErr) {
        // Fallback: return DB experts with default scores when the AI match is unavailable
        console.warn("AI matching unavailable, using DB fallback:", (_grokErr as any)?.message);
        shapedMatches = expertObjs.map((e, i) => ({
          expert: e,
          score: 90 - i * 5,
          breakdown: {
            destinationExpertise: 85,
            styleAlignment: 80,
            budgetFit: 80,
            experienceRelevance: 80,
            availability: 85,
          },
          reasoning: `Expert in ${travelerProfile.destination || "this destination"}`,
          strengths: e.specialties.slice(0, 3),
        }));
      }

      res.json({ matches: shapedMatches });
    } catch (error: any) {
      console.error("AI expert matching error:", error);
      res.status(500).json({ message: error.message || "Expert matching failed" });
    }
  });

// FD-1 (ledger `2026-10-09-fd1-free-draft-cap`; content-tiers ruling §6): the session account's own free-draft
// numbers and the §6 sentence, from the ONE count the claim uses. The account is the session, never a query (§14).
router.get("/api/me/free-drafts", isAuthenticated, async (req, res) => {
  try {
    const status = await freeDraftStatus(getUserId(req)!);
    res.json({ ...status, message: status.exempt ? null : freeDraftCopy(status) });
  } catch (err) {
    console.error("[free-drafts] status read failed:", err);
    res.status(500).json({ message: "Could not read your free drafts" });
  }
});

router.post("/api/ai/generate-itinerary", isAuthenticated, async (req, res) => {
    // FD-1 (ledger `2026-10-09-fd1-free-draft-cap`): the claimed free-draft run, released on our failure.
    let freeDraftRunId: string | null = null;
    try {
      const userId = getUserId(req)!;
      const { 
        destination: destinationRaw,
        destinations,
        dates: datesRaw,
        startDate: startDateRaw,
        endDate: endDateRaw,
        travelers, 
        budget, 
        eventType,
        experienceType,
        interests, 
        pacePreference,
        mustSeeAttractions,
        dietaryRestrictions,
        mobilityConsiderations,
        specialRequests,
        momentKey,
        tripId: tripIdParam,
        withoutAnchor: withoutAnchorRaw,
      } = req.body;
      // A5 (§M5): the traveler's own answer to "Where are you staying?" — "draft without a hotel".
      // Only a literal `true` counts; anything else is "not answered".
      const withoutAnchor = withoutAnchorRaw === true;

      // Landing v2.5 Moment CTA (ruling 2026-09-01-moment-key; L2): the FINE occasion reaches the
      // generation PROMPT only — as an "Occasion:" line — and is NEVER written to a user-authored
      // column (trips.special_requests is in the finalize fingerprint, so a system write there would
      // fork Trip Card versions). A present-but-invalid momentKey is rejected (400), never silently
      // ignored. The occasion line is composed into promptSpecialRequests (prompt + dedup) below;
      // the persisted specialRequests stays the user's text.
      const { isMomentKeyAcceptable, occasionPromptLine } = await import("../services/landing-moments");
      if (!isMomentKeyAcceptable(momentKey)) {
        return res.status(400).json({ message: "Invalid momentKey" });
      }
      const occasionLine = occasionPromptLine(momentKey); // prompt-only; "" when absent

      // Normalize destination: accept either a string or an array of {city, country} objects
      const normalizedDestination: string | null =
        destinationRaw && typeof destinationRaw === "string"
          ? destinationRaw
          : Array.isArray(destinations) && destinations.length > 0
            ? destinations
                .map((d: any) => [d.city, d.country].filter(Boolean).join(", "))
                .join("; ")
            : null;
      const destination = normalizedDestination?.trim() || null;

      // Normalize dates: accept either {start, end} object or flat startDate/endDate fields
      const dates = datesRaw?.start
        ? datesRaw
        : startDateRaw && endDateRaw
          ? { start: startDateRaw, end: endDateRaw }
          : null;

      // Validate required fields
      if (!destination) {
        return res.status(400).json({ message: "Destination is required" });
      }
      const destinationLengthError = validateGeneratedItineraryTextLength(
        destination,
        "Destination",
        MAX_GENERATED_DESTINATION_CHARS,
      );
      if (destinationLengthError) {
        return res.status(400).json({ message: destinationLengthError });
      }
      if (specialRequests !== undefined && specialRequests !== null) {
        const specialRequestsLengthError = validateGeneratedItineraryTextLength(
          specialRequests,
          "Special requests",
          MAX_GENERATED_SPECIAL_REQUEST_CHARS,
        );
        if (specialRequestsLengthError) {
          return res.status(400).json({ message: specialRequestsLengthError });
        }
      }
      // PERSISTED value — the user's text ONLY (L2). The occasion is NOT part of this.
      const normalizedSpecialRequests =
        typeof specialRequests === "string" ? specialRequests.trim() || undefined : undefined;
      // PROMPT value — the occasion line + the user's text, for the model + the dedup key. This is
      // never persisted; only normalizedSpecialRequests reaches the trip row.
      const promptSpecialRequests =
        [occasionLine, normalizedSpecialRequests].filter(Boolean).join(" ") || undefined;
      if (!dates?.start || !dates?.end) {
        return res.status(400).json({ message: "Start and end dates are required" });
      }
      const dateRangeError = validateGeneratedItineraryDateRange(dates.start, dates.end);
      if (dateRangeError) {
        return res.status(400).json({ message: dateRangeError });
      }
      /**
       * RC-12 (ledger `2026-09-25-rc12-party-size`): a party nobody stated is NOT invented. This
       * route used to refuse a missing count, so every client made one up (the AI modal sent 2).
       * Now an ABSENT count is accepted and means "not stated": the model is told so, and a plan
       * this route creates carries no count. A count that IS sent must still be a real one (§13 —
       * a 0, a negative or a non-integer is refused, never coerced).
       */
      const travelersStated: number | undefined =
        travelers === undefined || travelers === null ? undefined : travelers;
      if (
        travelersStated !== undefined &&
        (typeof travelersStated !== "number" || !Number.isInteger(travelersStated) || travelersStated < 1)
      ) {
        return res.status(400).json({ message: "Number of travelers must be at least 1" });
      }
      const effectiveInterests = Array.isArray(interests) && interests.length > 0
        ? interests
        : ["sightseeing", "local culture", "food"];

      // Anchor-aware generation (Lane 2a): if this request targets an existing
      // trip, steer the model around that trip's immovable temporal commitments.
      // No trip / no anchors → anchorBlock is "" and the prompt is unchanged.
      let tripAnchors: Awaited<ReturnType<typeof storage.getTemporalAnchors>> = [];
      let tripBoundaries: Awaited<ReturnType<typeof storage.getDayBoundaries>> = [];
      let resolvedTripId = "";
      let draftBasis: DraftBasis = { kind: "not_anchored" };
      let heldSlots: HeldSlot[] = [];
      let openSetCount: number | null = null;
      if (tripIdParam) {
        if (!(await verifyTripOwnership(tripIdParam, userId))) {
          return res.status(403).json({ message: "Forbidden: you do not own this trip" });
        }
        resolvedTripId = tripIdParam;

        // LD 41 (b) / ledger `2026-09-05-draft-only-on-empty`: the FREE draft runs only on an
        // EMPTY slip. With a tripId this handler re-applies through
        // `saveGeneratedItinerarySnapshot`, whose rebuild delete replaces the trip's items — a
        // free re-optimize of a plan the traveler already built. A slip holding ANY item is
        // refused with a 409 the client routes to Optimize. ONE predicate, one place (§18 rule 1).
        // Placed BEFORE the model call so a refused request costs zero AI tokens; the snapshot
        // itself carries the second, in-transaction copy of the same check.
        const draftEligibility = await resolveAiDraftEligibility(tripIdParam);
        if (!draftEligibility.eligible) {
          // E6 (slip-funnel-events.md §3.6): one row per refused request; no model call was made.
          void trackFunnelEvent({
            userId,
            tripId: tripIdParam,
            eventType: FREE_DRAFT_RUN_EVENT,
            funnelStage: SLIP_FUNNEL_STAGE,
            eventData: freeDraftRunEventData({ outcome: "refused_not_empty" }),
          });
          return res.status(AI_DRAFT_REFUSAL_STATUS).json(aiDraftRefusalBody(draftEligibility));
        }

        // A5 (ledger `2026-09-29-a5-draft-open-set`; §M5, R126): what the draft is built around,
        // and the slots open option sets hold. A lodging-anchored Trip with no stay and no open set
        // ASKS instead of drafting — before the model call, so the question costs no tokens.
        const basisInputs = await draftBasisInputs(tripIdParam);
        const decision = decideDraftBasis({ ...basisInputs, withoutAnchor });
        if (decision.ask) {
          void trackFunnelEvent({
            userId,
            tripId: tripIdParam,
            eventType: FREE_DRAFT_RUN_EVENT,
            funnelStage: SLIP_FUNNEL_STAGE,
            eventData: freeDraftRunEventData({ outcome: "anchor_asked" }),
          });
          return res.status(ANCHOR_NEEDED_STATUS).json({ error: ANCHOR_NEEDED_ERROR, message: ANCHOR_NEEDED_MESSAGE, tripId: tripIdParam });
        }
        draftBasis = decision.basis;
        heldSlots = heldSlotsFor(basisInputs.openSets);
        openSetCount = basisInputs.openSets.length;

        [tripAnchors, tripBoundaries] = await Promise.all([
          storage.getTemporalAnchors(tripIdParam),
          storage.getDayBoundaries(tripIdParam),
        ]);
      }
      // Row 306: the planner reads the traveler's own selection pattern; "" while `selection_profile` is off or with
      // no trait, so the prompt is unchanged. A read failure is no signal, never a failed draft.
      let selectionProfileLine = "";
      try {
        const { readSelectionTraits } = await import("../services/selection-profile.service");
        const { selectionTraitsPromptLine } = await import("@shared/selection-profile");
        selectionProfileLine = selectionTraitsPromptLine(await readSelectionTraits(userId));
      } catch (err) {
        console.warn(`[generate-itinerary] selection profile read failed (${(err as any)?.code ?? "error"})`);
      }
      const anchorBlock =
        buildAnchorPromptBlock(tripAnchors, tripBoundaries, dates.start) + draftBasisPromptBlock(draftBasis, heldSlots) + selectionProfileLine;

      // Generate itinerary (Anthropic draft tier) — deduplicated + circuit-broken.
      //
      // Dedup key: all params that affect AI output so concurrent requests for
      // the same trip params share a single model call instead of N identical calls.
      // personalisation fields (dietary, mobility, mustSee) are included so users
      // with different needs still get their own AI call. The anchor block is folded
      // in so trips with different fixed commitments don't share a cached generation.
      const dedupKey = [
        "itinerary:draft",
        destination,
        dates?.start,
        dates?.end,
        travelersStated ?? "party-unstated",
        JSON.stringify(effectiveInterests),
        pacePreference || "moderate",
        JSON.stringify((mustSeeAttractions || []).slice().sort()),
        JSON.stringify((dietaryRestrictions || []).slice().sort()),
        JSON.stringify((mobilityConsiderations || []).slice().sort()),
        budget ?? "",
        eventType ?? "",
        promptSpecialRequests ?? "",
        anchorBlock,
      ].join(":");

      const { aiGenerationService } = await import("../services/ai-generation.service");
      // T6-2: EVERY provider failure returns the sanitized 503 shape, not just
      // the ones that happen after the circuit breaker has tripped. The breaker
      // still decides retryAfterSeconds (via retryAfterSecondsFromError, which
      // reads the breaker's real "seconds remaining" when it supplied one) — it
      // no longer decides WHETHER the response is sanitized. This makes the
      // first failure after a breaker reset indistinguishable from a post-trip
      // failure apart from that number, closing the leak window the breaker's
      // FAILURE_THRESHOLD used to leave open.
      // FD-1: the free-draft cap is CLAIMED before the model call (§15b) — 3 per 30 days per counted account,
      // one per plan; a paid-tier plan is not a free draft and QA accounts are exempt. A refusal costs no tokens.
      const freeDraftClaim = await claimFreeDraft({ rail: "slip", tripId: resolvedTripId || null, countedUserId: userId });
      if (freeDraftClaim.kind === "refused") {
        return res.status(FREE_DRAFT_REFUSAL_STATUS).json(freeDraftRefusalBody(freeDraftClaim));
      }
      if (freeDraftClaim.kind === "claimed") freeDraftRunId = freeDraftClaim.runId;
      let result: Awaited<ReturnType<typeof aiGenerationService.generateAutonomousItinerary>>["result"];
      let usage: Awaited<ReturnType<typeof aiGenerationService.generateAutonomousItinerary>>["usage"];
      // LD 41 (c): which model actually produced the draft (the Anthropic draft tier) — reported
      // by the generator, never guessed here, because the cost row names it.
      let draftModelUsed: string;
      // S9-8: ONE read of the R-p event facts covering the trip's dates — the prompt's list and this
      // route's storage pass read the same answer.
      const coveringEvents = await coveringEventsForTrip({ destination, startDate: dates?.start ?? null, endDate: dates?.end ?? null });
      try {
        ({ result, usage, model: draftModelUsed } = await dedupedRequest(dedupKey, () =>
          callWithCircuitBreaker(() =>
            aiGenerationService.generateAutonomousItinerary({
              destination,
              dates,
              travelers: travelersStated,
              budget: budget || undefined,
              eventType: eventType || undefined,
              interests: effectiveInterests,
              pacePreference: pacePreference || "moderate",
              mustSeeAttractions: mustSeeAttractions || [],
              dietaryRestrictions: dietaryRestrictions || [],
              mobilityConsiderations: mobilityConsiderations || [],
              specialRequests: promptSpecialRequests,
              immovableConstraints: anchorBlock,
              coveringEvents,
            }, { sourceType: "ai_itinerary", userId })
          )
        ));
      } catch (aiError: any) {
        // Real cause (provider name, request id, key text) stays server-side only.
        console.error("AI itinerary generation failed:", aiError);
        // FD-1 ruling 3: a provider failure is ours — the run never counts.
        if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
        if (resolvedTripId) {
          void trackFunnelEvent({
            userId,
            tripId: resolvedTripId,
            eventType: FREE_DRAFT_RUN_EVENT,
            funnelStage: SLIP_FUNNEL_STAGE,
            eventData: freeDraftRunEventData({ outcome: "provider_failed" }),
          });
        }
        // Ledger `2026-10-01-ai-upstream-error-classes`: a non-retryable upstream failure (credit,
        // auth, bad request) answers the distinct 502 with no retry prompt; everything else keeps the
        // sanitized 503 exactly as before. Recorded and (first per hour) alerted in the one module.
        const failure = await aiFailureResponse(aiError, {
          route: "POST /api/ai/generate-itinerary",
          sourceType: "ai_itinerary",
          userId,
        });
        return res.status(failure.status).json(failure.body);
      }

      const tripDayCount = Math.floor(
        (Date.parse(`${dates.end}T00:00:00Z`) - Date.parse(`${dates.start}T00:00:00Z`))
          / (24 * 60 * 60 * 1000),
      ) + 1;
      const normalizedResult = normalizeGeneratedItineraryPayload(result as any, tripDayCount);
      // R126: a held slot is never filled — whatever the model wrote, an item of a held category
      // on a held day is dropped here, and a held lodging slot carries no hotel suggestions either.
      if (heldSlots.length) {
        normalizedResult.canonicalItems = withoutHeldItems(normalizedResult.canonicalItems, heldSlots).kept;
        // The stored generated plan must not disagree with the rows (the normalizer's own rule).
        normalizedResult.dailyItinerary = normalizedResult.dailyItinerary.map((d: any) => ({
          ...d,
          activities: withoutHeldItems(
            (Array.isArray(d.activities) ? d.activities : []).map((a: any) => ({ ...a, dayNumber: Number(d.day) })),
            heldSlots,
          ).kept.map(({ dayNumber: _d, ...a }: any) => a),
        }));
        if (heldSlots.some((h) => h.categoryKey === "accommodation")) normalizedResult.accommodationSuggestions = [];
      }
      // Smoke 10 S10-1(b) (R-i, R-an): nothing before arrival + buffer on the arrival day and nothing past
      // the departure cut-off on the departure day — the prompt says so; storage makes it true. The
      // stored plan is filtered by the same rule so the two never disagree.
      if (tripAnchors.length) {
        const startIso = dates?.start ?? normalizedResult.dailyItinerary[0]?.date;
        const cut = canonicalWithinFlightWindows(normalizedResult.canonicalItems, tripAnchors as any, startIso);
        if (cut.dropped.length) {
          console.info(`[ai-draft] flight-window plan_id=${resolvedTripId || "none"} dropped=${cut.dropped.length}`);
        }
        normalizedResult.canonicalItems = cut.kept;
        normalizedResult.dailyItinerary = daysWithinFlightWindows(normalizedResult.dailyItinerary, tripAnchors as any, startIso);
      }
      // Smoke 4, item 4 (ledger `2026-10-02-smoke4-draft-fixes`): a draft with no place to stay has
      // no hotel in it. Day 1's hotel item becomes the arrival and the last day's the departure, with
      // no hotel wording; the stored plan is rewritten with the rows so the two never disagree.
      if (draftBasis.kind === "none_asked") {
        const arrivalCity = String(destination ?? "").split(",")[0].trim();
        normalizedResult.canonicalItems = withoutHotelWording(normalizedResult.canonicalItems, tripDayCount, arrivalCity)
          .map((it) => ({ ...it, name: it.title }));
        normalizedResult.dailyItinerary = normalizedResult.dailyItinerary.map((d: any) => ({
          ...d,
          activities: withoutHotelWording(
            (Array.isArray(d.activities) ? d.activities : []).map((a: any) => ({ ...a, title: String(a.name ?? ""), dayNumber: Number(d.day) })),
            tripDayCount,
            arrivalCity,
          ).map(({ dayNumber: _d, title, ...a }: any) => ({ ...a, name: title })),
        }));
      }
      // R-w (ledger `2026-10-03-rw-ai-place-text`): the draft is sanitised BEFORE it is saved or
      // answered, so the stored rows, the stored draft JSON and this response carry the same text.
      // The snapshot writer runs the same pass again (idempotent) for its other callers.
      const noLodging = draftBasis.kind === "none_asked";
      {
        const o = { noLodging, city: destination, coveringEvents };
        const drops = newBannedCopyDrops();
        normalizedResult.canonicalItems = sanitizeCanonicalItems(normalizedResult.canonicalItems, { ...o, drops }).map((it) => ({ ...it, name: it.title }));
        logBannedCopyDrops("free-draft", drops);
        const cleaned = sanitizeGeneratedPlan(
          {
            itineraryData: normalizedResult.dailyItinerary,
            summary: normalizedResult.summary,
            travelTips: normalizedResult.travelTips,
            accommodationSuggestions: normalizedResult.accommodationSuggestions,
          },
          o,
        );
        normalizedResult.dailyItinerary = cleaned.itineraryData;
        normalizedResult.summary = cleaned.summary;
        normalizedResult.travelTips = cleaned.travelTips;
        normalizedResult.accommodationSuggestions = cleaned.accommodationSuggestions;
      }
      const snapshot = await saveGeneratedItinerarySnapshot({
        userId,
        tripId: resolvedTripId || null,
        noLodging,
        trip: {
          title: normalizedResult.title || `${destination} Trip`,
          destination,
          startDate: dates.start,
          endDate: dates.end,
          numberOfTravelers: travelersStated ?? null,
          status: "draft",
          eventType: eventType || experienceType || "vacation",
          specialRequests: normalizedSpecialRequests || null,
          // MINT SITE 8b (migration 302, ledger `2026-09-15-d22-dates-confirmed`, punchlist
          // D-22). This route REFUSES a request with no dates (`400 "Start and end dates are
          // required"` above), so `dates.start`/`dates.end` are always the traveler's own answer
          // — nothing here defaults them, and there is no branch in which they could be a
          // platform guess. The claim is therefore unconditional on this rail.
          datesChosenByTraveler: true,
          // L3: stamp the fine occasion when this trip is born from a Moment CTA. Already validated
          // above (isMomentKeyAcceptable → 400 on a present-but-invalid key); an absent key stamps
          // NULL. Never raw req.body — the value is the validated momentKey only.
          momentKey: occasionLine ? momentKey : null,
        },
        generatedPlan: {
          destination,
          startDate: dates.start,
          endDate: dates.end,
          title: normalizedResult.title,
          summary: normalizedResult.summary,
          totalEstimatedCost: normalizedResult.totalEstimatedCost,
          itineraryData: normalizedResult.dailyItinerary,
          accommodationSuggestions: normalizedResult.accommodationSuggestions,
          packingList: normalizedResult.packingList,
          travelTips: normalizedResult.travelTips,
          provider: "claude",
          status: "generated",
        },
        canonicalItems: normalizedResult.canonicalItems,
        // B3/B6 (ledger `2026-09-30-b3-b6-draft-is-the-deliverable`): the free draft creates NO
        // comparison. The draft IS the deliverable; alternatives are the PAID step (Optimize, LD 41
        // (b)/(d)), reached from the slip and charged on confirm — never auto-started from here.
      });
      resolvedTripId = snapshot.trip.id;
      // FD-1: the draft committed — it counts, against the plan it was written into.
      if (freeDraftRunId) await promoteFreeDraft(freeDraftRunId, resolvedTripId).catch((e) => console.error("[free-draft] promote failed:", e));
      const savedItinerary = snapshot.savedItinerary;
      const insertedItems = snapshot.insertedItems;
      // E6 (slip-funnel-events.md §3.6): written AFTER the snapshot commits, for a plan-bound draft
      // only (a draft with no plan has no slip to count against). Never blocks the response (§15b).
      if (resolvedTripId) {
        void trackFunnelEvent({
          userId,
          tripId: resolvedTripId,
          eventType: FREE_DRAFT_RUN_EVENT,
          funnelStage: SLIP_FUNNEL_STAGE,
          eventData: freeDraftRunEventData({
            outcome: "drafted",
            itemsWritten: insertedItems.length,
            draftBasis: draftBasisKey(draftBasis),
            ...(openSetCount !== null ? { heldSlots: openSetCount } : {}),
          }),
        });
        // A5: the drafted stops' facts (hours, dining basics, coordinates) — cache first, then the
        // Places spine when it is switched on. Fire-and-forget: it never blocks or fails the draft.
        void enrichPlanItems({
          trigger: "draft",
          tripId: resolvedTripId,
          market: snapshot.trip.marketSlug ?? null,
          city: destination,
          items: insertedItems.map((it: any) => ({ id: it.id, title: it.title, type: it.type ?? null, dayNumber: it.dayNumber ?? null, locationName: it.location ?? it.locationName ?? null, googlePlaceId: it.googlePlaceId ?? null })),
          // Smoke 5 item 8: progress is recorded on this draft's row, so the slip can say which
          // items are still being checked and re-read until the run is done.
          draftId: savedItinerary?.id ?? null,
        });
      }
      // LD 41 (c): THE PRIMARY GENERATE PATH WRITES `ai_cost_tracking` — now inside the generator
      // itself (`aiGenerationService.generateAutonomousItinerary`, ledger
      // `2026-09-30-ai-task-honest-numbers`), through the same `trackAnthropicResponse` every other
      // Anthropic call uses, attributed to this user as `ai_itinerary`. Writing it here as well would
      // count the same call twice. One consequence, stated: a deduplicated request (a concurrent
      // identical draft sharing one call) is ONE row, attributed to the caller that made the call.

      // Analytics is deliberately outside the snapshot transaction. It remains
      // best-effort and cannot roll back (or partially commit) itinerary state.
      await insertAiInteraction({
        taskType: "autonomous_itinerary",
        provider: "claude",
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        totalTokens: usage.promptTokens + usage.completionTokens,
        estimatedCost: usage.estimatedCost.toFixed(6),
        durationMs: 0,
        success: true,
        userId,
        tripId: resolvedTripId,
        metadata: { destination, dates, travelers: travelersStated ?? null, interests, itineraryId: savedItinerary.id },
      });

      // B3/B6 (ledger `2026-09-30-b3-b6-draft-is-the-deliverable`): this handler used to start
      // `generateOptimizedItineraries` in the background on every draft — the PAID optimizer, run
      // free and unasked, whose failure then sat between the traveler and their draft ("Generation
      // failed"), and whose completion stamped `optimized_at`, which the run gate reads as a paid
      // run inside the 24h free re-run window. Deleted, not gated (§18c): the draft is saved by the
      // snapshot above, and a run is the traveler's own Optimize on the slip.

      // Post-generation anchor validation (Lane 2a): warn, never block. Only
      // meaningful when the (owned) target trip carries anchors/boundaries — a
      // no-op { hasConstraints:false } otherwise. Returned on the plan payload so
      // Lane 4 can render conflicts. (The generator's dailyItinerary is a bare array, so it
      // is surfaced on the response rather than nested inside itineraryData.)
      let anchorValidation: ReturnType<typeof validateAnchorConflicts> | undefined;
      try {
        const daysForValidation = normalizedResult.dailyItinerary.map(
          (d: any) => ({
            day: d.day,
            activities: (Array.isArray(d.activities) ? d.activities : []).map((a: any) => ({
              title: a.name || a.title,
              time: a.time,
              durationMinutes: parseGeneratedActivityDurationMinutes(a.duration) ?? undefined,
            })),
          }),
        );
        anchorValidation = validateAnchorConflicts(
          daysForValidation,
          tripAnchors,
          tripBoundaries,
          dates.start,
          new Date().toISOString(),
        );
      } catch (vErr) {
        console.error("anchor validation failed (non-blocking):", vErr);
      }

      // The draft is saved; the response names the plan it was written into (no comparison, B3/B6).
      // Also include tripId and itinerary.items with DB-assigned IDs so the
      // PlanningWithBooking cart conversion can look up prices via booking.service.ts.
      res.json({
        success: true,
        id: savedItinerary.id,
        tripId: resolvedTripId,
        itineraryId: savedItinerary.id,
        itinerary: { items: insertedItems },
        anchorValidation,
        // A5 (§M5 "says which"): what the draft was built around, in the server's own words. Present
        // only when this lane decided a basis; absent otherwise (§13).
        ...(draftBasisKey(draftBasis) ? { draftBasis: { kind: draftBasisKey(draftBasis), line: draftBasisLine(draftBasis) } } : {}),
        message: 'Itinerary generated.',
        title: normalizedResult.title,
        summary: normalizedResult.summary,
        totalEstimatedCost: normalizedResult.totalEstimatedCost === null
          ? null
          : Number(normalizedResult.totalEstimatedCost),
        dailyItinerary: normalizedResult.dailyItinerary,
        accommodationSuggestions: normalizedResult.accommodationSuggestions,
        packingList: normalizedResult.packingList,
        travelTips: normalizedResult.travelTips,
        estimatedSavingsWithExpert: normalizedResult.estimatedSavingsWithExpert === null
          ? null
          : Number(normalizedResult.estimatedSavingsWithExpert),
        createdAt: savedItinerary.createdAt,
        status: savedItinerary.status
      });
    } catch (error: any) {
      // FD-1 ruling 3: our exception before the draft committed — the run never counts (a no-op once promoted).
      if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
      // LD 41 (b): the snapshot's in-transaction second layer refused. The pre-check above is not
      // inside that transaction, so a slip that gained an item in between lands here — answer the
      // same honest 409 rather than a 500 that reads like a platform fault (§13).
      if (isAiDraftSlipHasItemsError(error)) {
        return res.status(AI_DRAFT_REFUSAL_STATUS).json({
          error: AI_DRAFT_REFUSAL_ERROR,
          message: AI_DRAFT_REFUSAL_MESSAGE,
          optimize: true,
          itemCount: error.itemCount,
          tripId: error.tripId,
        });
      }
      // Defense in depth: the primary AI call above is already caught and
      // sanitized inline, but keep this branch as a safety net in case a
      // breaker-open error surfaces from elsewhere in the handler.
      if (error?.code === "AI_SERVICE_TEMPORARILY_UNAVAILABLE") {
        return res.status(503).json(sanitizeAiProviderFailure(retryAfterSecondsFromError(error)));
      }
      console.error("Error generating AI itinerary:", error);
      res.status(500).json({
        message: error.message || "Failed to generate itinerary. Please try again."
      });
    }
  });

  // Trip Optimization Framework: Generate 3 itinerary variations with real-time intelligence

router.post("/api/ai/generate-optimized-itineraries", isAuthenticated, async (req, res) => {
    // FB-1 step 0: off unless the flag is set — 410 before any read, write or model call.
    const retired = optimizedItinerariesGate();
    if (retired) return res.status(retired.status).json(retired.body);
    try {
      const userId = getUserId(req)!;
      const { 
        destination, 
        dates, 
        travelers, 
        budget, 
        eventType, 
        interests, 
        pacePreference,
        cartItems,
        mustSeeAttractions,
        dietaryRestrictions,
        mobilityConsiderations,
        tripId
      } = req.body;

      if (!destination || typeof destination !== "string") {
        return res.status(400).json({ message: "Destination is required" });
      }
      if (!dates?.start || !dates?.end) {
        return res.status(400).json({ message: "Start and end dates are required" });
      }
      if (!travelers || typeof travelers !== "number" || travelers < 1) {
        return res.status(400).json({ message: "Number of travelers must be at least 1" });
      }
      const effectiveInterests2 = Array.isArray(interests) && interests.length > 0
        ? interests
        : ["sightseeing", "local culture", "food"];

      const { tripOptimizationService } = await import("../services/trip-optimization.service");

      // T6-1: this surface has no compatible fallback generator — the canned
      // stub used by POST /api/trips/:id/generate-itinerary produces a single
      // day-by-day itinerary shape, not the 3-variation
      // {variationType, variationLabel, optimizationInsights, ...} shape this
      // endpoint's callers expect — so on provider failure (the Anthropic generator
      // inside aiGenerationService.generateAutonomousItinerary) return the sanitized 503 rather than fabricate a mismatched result.
      // The real error (which used to reach the client verbatim, e.g. a raw
      // Anthropic "invalid x-api-key" / request_id string) is logged server-side only.
      let result: Awaited<ReturnType<typeof tripOptimizationService.generateOptimizedItineraries>>;
      try {
        result = await tripOptimizationService.generateOptimizedItineraries({
          destination,
          dates,
          travelers,
          budget: budget || undefined,
          eventType: eventType || undefined,
          interests: effectiveInterests2,
          pacePreference: pacePreference || "moderate",
          cartItems: cartItems || [],
          mustSeeAttractions: mustSeeAttractions || [],
          dietaryRestrictions: dietaryRestrictions || [],
          mobilityConsiderations: mobilityConsiderations || []
        }, userId);
      } catch (aiError: any) {
        console.error("AI optimized-itinerary generation failed:", aiError);
        // Ledger `2026-10-01-ai-upstream-error-classes`: the three variations are generated in
        // sequence, so a non-retryable failure on the base call throws before either alternative is
        // attempted — the alternatives run never fires against a provider that refused the first call.
        const failure = await aiFailureResponse(aiError, {
          route: "POST /api/ai/generate-optimized-itineraries",
          sourceType: "ai_itinerary",
          userId,
        });
        return res.status(failure.status).json(failure.body);
      }

      // ledger 2026-08-22-ai-slip-defects: the stored row ids ride the response so the
      // client can materialize a chosen variation via save-as-trip — from the SERVER's
      // stored copy, never from client-round-tripped JSON.
      const variationIds: string[] = [];
      for (const variation of result.variations) {
        const savedRow = await insertAiGeneratedItinerary({
          userId,
          tripId: tripId || null,
          destination,
          startDate: dates.start,
          endDate: dates.end,
          title: `${variation.variationLabel}: ${variation.title}`,
          summary: variation.summary,
          totalEstimatedCost: normalizeGeneratedEstimatedCost(variation.totalEstimatedCost),
          itineraryData: variation.dailyItinerary,
          accommodationSuggestions: variation.accommodationSuggestions,
          packingList: variation.packingList,
          travelTips: variation.travelTips,
          provider: "claude",
          status: "generated",
        });
        variationIds.push(savedRow.id);
      }

      await insertAiInteraction({
        taskType: "trip_optimization",
        provider: "claude",
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedCost: "0.00",
        durationMs: 0,
        success: true,
        userId,
        metadata: { destination, dates, travelers, interests, variationsGenerated: result.variations.length },
      });

      res.json({ ...result, variationIds });
    } catch (error: any) {
      console.error("Error generating optimized itineraries:", error);
      res.status(500).json({ 
        message: error.message || "Failed to generate optimized itineraries. Please try again."
      });
    }
  });

  // Materialize a stored AI generation as a real Trip Slip (trip + itinerary_items)
  // — ledger 2026-08-22-ai-slip-defects. The AIItineraryBuilder's old save path
  // POSTed /api/trips + /api/generated-itineraries and NEVER inserted items, shipping
  // travelers to an empty PlanCard. This endpoint materializes from the SERVER's own
  // stored `ai_generated_itineraries` row (owner-scoped via getAiItineraryById — §14
  // identity from the session, plan content never trusted from the client), through
  // the SAME canonical snapshot rail the main generate handler uses (L6). Repeat
  // saves re-apply into the same trip (the row is stamped with its trip), never
  // minting duplicates. Body is a §19 ALLOWLIST of non-privileged trip metadata.
  const saveAiItineraryAsTripSchema = z.object({
    travelers: z.number().int().min(1).max(50).optional(),
    eventType: z.string().trim().max(60).optional(),
    preferences: z.object({
      interests: z.array(z.string().trim().max(80)).max(20).optional(),
      pacePreference: z.string().trim().max(40).optional(),
      mustSeeAttractions: z.array(z.string().trim().max(120)).max(20).optional(),
      dietaryRestrictions: z.array(z.string().trim().max(80)).max(20).optional(),
      mobilityConsiderations: z.array(z.string().trim().max(80)).max(20).optional(),
    }).optional(),
  });

router.post("/api/ai/itineraries/:id/save-as-trip", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const parsed = saveAiItineraryAsTripSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid save request" });
      }
      const body = parsed.data;

      const row = await getAiItineraryById(req.params.id, userId);
      if (!row) {
        return res.status(404).json({ message: "Itinerary not found" });
      }
      if (!row.startDate || !row.endDate || !row.destination) {
        // §13: a row without real dates/destination cannot honestly become a trip.
        return res.status(422).json({ message: "This generation is missing its dates or destination and can't be saved as a trip." });
      }

      const startDate = String(row.startDate).slice(0, 10);
      const endDate = String(row.endDate).slice(0, 10);
      const tripDayCount = Math.max(
        1,
        Math.floor(
          (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`))
            / (24 * 60 * 60 * 1000),
        ) + 1,
      );

      // Re-normalize the SERVER-stored plan through the same allow-listing pass the
      // generate rail uses — the stored blob and the materialized rows can't disagree.
      const normalizedResult = normalizeGeneratedItineraryPayload(
        {
          title: row.title,
          summary: row.summary,
          totalEstimatedCost: row.totalEstimatedCost,
          dailyItinerary: row.itineraryData,
          accommodationSuggestions: row.accommodationSuggestions,
          packingList: row.packingList,
          travelTips: row.travelTips,
        } as any,
        tripDayCount,
      );
      if (normalizedResult.canonicalItems.length === 0) {
        return res.status(422).json({ message: "This generation has no activities to save." });
      }

      // LD 41 (b) / ledger `2026-09-05-draft-only-on-empty`: a stored generation whose row is
      // already stamped with a trip RE-APPLIES into that trip, and the snapshot's rebuild delete
      // replaces what is there. That is the free re-optimize the ruling closes, so a slip holding
      // ANY item is refused with the same 409. Note what this changes: the first save of a
      // generation still materializes (`row.tripId` is NULL ⇒ `new_trip` ⇒ a mint), and a REPEAT
      // save onto the trip that first save created is now refused rather than silently rebuilding
      // it — the behaviour this endpoint's header called "repeat saves re-apply into the same
      // trip". No model call happens here at all, so the placement is about the DELETE, not tokens.
      const draftEligibility = await resolveAiDraftEligibility(row.tripId || null);
      if (!draftEligibility.eligible) {
        return res.status(AI_DRAFT_REFUSAL_STATUS).json(aiDraftRefusalBody(draftEligibility));
      }

      const snapshot = await saveGeneratedItinerarySnapshot({
        userId,
        // A row already materialized (or generated FOR a trip) re-applies into that
        // trip — the snapshot rail row-locks and replaces, so no duplicate trips.
        tripId: row.tripId || null,
        trip: {
          title: normalizedResult.title || `${row.destination} Trip`,
          destination: row.destination,
          startDate,
          endDate,
          // RC-12 (ledger `2026-09-25-rc12-party-size`): no count sent ⇒ none saved, never 1.
          numberOfTravelers: body.travelers ?? null,
          status: "draft",
          eventType: body.eventType || "vacation",
          specialRequests: null,
          // MINT SITE 8c (migration 302, punchlist D-22). The window is the STORED generation's
          // own `start_date`/`end_date`, which reached that row from the traveler's generate
          // request — and a row missing either is refused 422 a few lines above rather than
          // defaulted (§13, already this route's posture). So these are the traveler's dates.
          datesChosenByTraveler: true,
        },
        generatedPlan: {
          destination: row.destination,
          startDate,
          endDate,
          title: normalizedResult.title,
          summary: normalizedResult.summary,
          totalEstimatedCost: normalizedResult.totalEstimatedCost,
          itineraryData: normalizedResult.dailyItinerary,
          accommodationSuggestions: normalizedResult.accommodationSuggestions,
          packingList: normalizedResult.packingList,
          travelTips: normalizedResult.travelTips,
          provider: row.provider || "grok",
          status: "generated",
        },
        canonicalItems: normalizedResult.canonicalItems,
        comparison: {
          title: `${row.destination} Trip`,
          destination: row.destination,
          startDate,
          endDate,
          budget: null,
          travelers: body.travelers ?? 1,
          status: "generating",
        },
      });

      if (!row.tripId) {
        await stampAiGeneratedItineraryTrip(row.id, snapshot.trip.id);
      }
      if (body.preferences && Object.keys(body.preferences).length > 0) {
        // Owner-authored, non-privileged trip metadata (no amount/identity/rate — §19
        // strip not required); best-effort outside the snapshot transaction.
        await storage.updateTrip(snapshot.trip.id, { preferences: body.preferences } as any).catch(() => {});
      }

      res.json({
        tripId: snapshot.trip.id,
        comparisonId: snapshot.comparison?.id ?? null,
        itemCount: snapshot.insertedItems.length,
      });
    } catch (error: any) {
      // LD 41 (b): same in-transaction second-layer refusal as the generate rail — a 409, not a 500.
      if (isAiDraftSlipHasItemsError(error)) {
        return res.status(AI_DRAFT_REFUSAL_STATUS).json({
          error: AI_DRAFT_REFUSAL_ERROR,
          message: AI_DRAFT_REFUSAL_MESSAGE,
          optimize: true,
          itemCount: error.itemCount,
          tripId: error.tripId,
        });
      }
      console.error("Error saving AI itinerary as trip:", error);
      res.status(500).json({ message: "Failed to save itinerary as a trip" });
    }
  });

  // Get user's AI-generated itineraries

router.get("/api/ai/itineraries", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      const itineraries = await getAiItinerariesForUser(userId);
      res.json(itineraries);
    } catch (error: any) {
      console.error("Error fetching user itineraries:", error);
      res.status(500).json({ message: "Failed to fetch itineraries" });
    }
  });

  // Get single AI-generated itinerary

router.get("/api/ai/itineraries/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { id } = req.params;
      
      const itinerary = await getAiItineraryById(id, userId);
      if (!itinerary) {
        return res.status(404).json({ message: "Itinerary not found" });
      }
      res.json(itinerary);
    } catch (error: any) {
      console.error("Error fetching itinerary:", error);
      res.status(500).json({ message: "Failed to fetch itinerary" });
    }
  });

  // ============================================
  // TRAVELPULSE API - Real-Time Travel Intelligence
  // ============================================
  
router.get("/api/travelpulse/trending/:city", async (req, res) => {
    try {
      const { city } = req.params;
      const limit = parseInt(req.query.limit as string) || 10;
      
      const trending = await travelPulseService.getTrendingDestinations(city, limit);
      res.json({ trending, city, count: trending.length });
    } catch (error: any) {
      console.error("Error fetching trending destinations:", error);
      res.status(500).json({ message: "Failed to fetch trending destinations", error: error.message });
    }
  });


router.post("/api/travelpulse/truth-check", async (req, res) => {
    try {
      const { query, city } = req.body;
      
      if (!query) {
        return res.status(400).json({ message: "Query is required" });
      }
      
      const result = await travelPulseService.getTruthCheck(query, city);
      res.json(result);
    } catch (error: any) {
      console.error("Error performing truth check:", error);
      res.status(500).json({ message: "Failed to perform truth check", error: error.message });
    }
  });


router.get("/api/travelpulse/destination/:city/:name", async (req, res) => {
    try {
      const { city, name } = req.params;
      
      const intelligence = await travelPulseService.getDestinationIntelligence(
        decodeURIComponent(name),
        city
      );
      res.json(intelligence);
    } catch (error: any) {
      console.error("Error fetching destination intelligence:", error);
      res.status(500).json({ message: "Failed to fetch destination intelligence", error: error.message });
    }
  });


router.get("/api/travelpulse/livescore/:city/:entity", async (req, res) => {
    try {
      const { city, entity } = req.params;
      
      const liveScore = await travelPulseService.getLiveScore(
        decodeURIComponent(entity),
        city
      );
      res.json(liveScore);
    } catch (error: any) {
      console.error("Error fetching LiveScore:", error);
      res.status(500).json({ message: "Failed to fetch LiveScore", error: error.message });
    }
  });


router.get("/api/travelpulse/calendar/:city", async (req, res) => {
    try {
      const { city } = req.params;
      const startDate = new Date(req.query.startDate as string || new Date());
      const endDate = new Date(req.query.endDate as string || new Date(Date.now() + 90 * 24 * 60 * 60 * 1000));
      
      const events = await travelPulseService.getCalendarEvents(city, startDate, endDate);
      res.json({ events, city, startDate, endDate });
    } catch (error: any) {
      console.error("Error fetching calendar events:", error);
      res.status(500).json({ message: "Failed to fetch calendar events", error: error.message });
    }
  });


router.get("/api/travelpulse/help-decide", async (req, res) => {
    try {
      const { query, city } = req.query;
      
      if (!query) {
        return res.status(400).json({ message: "Query parameter is required" });
      }
      
      const truthCheck = await travelPulseService.getTruthCheck(query as string, city as string);
      res.json({
        question: query,
        answer: truthCheck,
        timestamp: new Date(),
      });
    } catch (error: any) {
      console.error("Error in help-decide:", error);
      res.status(500).json({ message: "Failed to process query", error: error.message });
    }
  });

  // ============================================
  // TRAVELPULSE CITY-LEVEL ENDPOINTS
  // ============================================

  // Get all trending cities for the grid view

router.get("/api/travelpulse/cities", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      // Momentum rail (ledger `2026-11-29-momentum-commons`): a city draws the Commons photo from
      // `shared/city-photos.ts` or NO photo — the stored Unsplash URL is never served, so the rail is
      // correct before migration 448 runs and after it.
      const cities = (await travelPulseService.getTrendingCities(limit)).map((city) => {
        const photo = cityPhotoFor(city.cityName);
        return {
          ...omitTravelerSeasonalFields(city),
          imageUrl: photo?.url ?? null,
          thumbnailUrl: photo?.thumbnailUrl ?? null,
          photoCredit: photo ? cityPhotoCredit(photo) : null,
          photoSourcePage: photo?.sourcePage ?? null,
        };
      });
      res.json({ cities, count: cities.length });
    } catch (error: any) {
      console.error("Error fetching trending cities:", error);
      res.status(500).json({ message: "Failed to fetch trending cities", error: error.message });
    }
  });

  // Get full city intelligence (city details + hidden gems + alerts + happening now + activity)

router.get("/api/travelpulse/cities/:cityName", async (req, res) => {
    try {
      const { cityName } = req.params;
      const intelligence = await travelPulseService.getCityIntelligence(cityName);
      
      if (!intelligence) {
        return res.status(404).json({ message: "City not found" });
      }

      res.json({
        ...intelligence,
        city: omitTravelerSeasonalFields(intelligence.city),
      });
    } catch (error: any) {
      console.error("Error fetching city intelligence:", error);
      res.status(500).json({ message: "Failed to fetch city intelligence", error: error.message });
    }
  });

  // Get hidden gems for a city

router.get("/api/travelpulse/cities/:cityName/hidden-gems", async (req, res) => {
    try {
      const { cityName } = req.params;
      const limit = parseInt(req.query.limit as string) || 10;
      const gems = await travelPulseService.getHiddenGems(cityName, limit);
      res.json({ gems, city: cityName, count: gems.length });
    } catch (error: any) {
      console.error("Error fetching hidden gems:", error);
      res.status(500).json({ message: "Failed to fetch hidden gems", error: error.message });
    }
  });

  // Get live activity for a city

router.get("/api/travelpulse/cities/:cityName/activity", async (req, res) => {
    try {
      const { cityName } = req.params;
      const limit = parseInt(req.query.limit as string) || 20;
      const activities = await travelPulseService.getLiveActivity(cityName, limit);
      res.json({ activities, city: cityName, count: activities.length });
    } catch (error: any) {
      console.error("Error fetching live activity:", error);
      res.status(500).json({ message: "Failed to fetch live activity", error: error.message });
    }
  });

  // Get alerts for a city

router.get("/api/travelpulse/cities/:cityName/alerts", async (req, res) => {
    try {
      const { cityName } = req.params;
      const alerts = await travelPulseService.getCityAlerts(cityName);
      res.json({ alerts, city: cityName, count: alerts.length });
    } catch (error: any) {
      console.error("Error fetching city alerts:", error);
      res.status(500).json({ message: "Failed to fetch city alerts", error: error.message });
    }
  });

  // Get happening now events for a city

router.get("/api/travelpulse/cities/:cityName/happening-now", async (req, res) => {
    try {
      const { cityName } = req.params;
      const events = await travelPulseService.getHappeningNow(cityName);
      res.json({ events, city: cityName, count: events.length });
    } catch (error: any) {
      console.error("Error fetching happening now events:", error);
      res.status(500).json({ message: "Failed to fetch happening now events", error: error.message });
    }
  });

  // Get global live activity feed (across all cities)

router.get("/api/travelpulse/activity/global", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const activities = await travelPulseService.getGlobalLiveActivity(limit);
      res.json({ activities, count: activities.length });
    } catch (error: any) {
      console.error("Error fetching global activity:", error);
      res.status(500).json({ message: "Failed to fetch global activity", error: error.message });
    }
  });

  // Seed cities data (for initial setup)

router.post("/api/travelpulse/seed", isAuthenticated, async (req, res) => {
    try {
      await travelPulseService.seedTrendingCities();
      res.json({ message: "Cities seeded successfully" });
    } catch (error: any) {
      console.error("Error seeding cities:", error);
      res.status(500).json({ message: "Failed to seed cities", error: error.message });
    }
  });

  // ============================================
  // TRAVELPULSE AI INTELLIGENCE ROUTES (Admin-only)
  // ============================================

  // Middleware to check admin role for AI endpoints
  const requireAdmin = async (req: any, res: any, next: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    const user = await storage.getUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    // #1434 — this copy is the ONLY admin gate in the codebase that is the SOLE gate on
    // routes OUTSIDE the `/api/admin/*` prefix: the four `/api/travelpulse/ai/*` routes
    // below (three of them writes) carry neither `isAuthenticated` nor the §2 blanket
    // `adminApiGuard`, so without these two lines a deleted or suspended admin session
    // reaches them. Every other `requireAdmin` in the repo sits behind one or the other.
    // Same check, same order and same wording as `adminApiGuard` and `requireAdminLocal`
    // — one question, one answer (§18 rule 1).
    if (user.isDeleted) {
      req.logout(() => {});
      return res.status(403).json({ message: "This account has been deleted" });
    }
    if (user.isSuspended) {
      req.logout(() => {});
      return res.status(403).json({
        message: "Your account has been suspended. Please contact support.",
        reason: user.suspensionReason ?? undefined,
      });
    }
    next();
  };

  // Global rate limiter for AI endpoints (max 10 refreshes per hour)
  let aiRefreshCount = 0;
  let aiRefreshResetTime = Date.now() + 60 * 60 * 1000;
  
  const checkAIRateLimit = (req: any, res: any, next: any) => {
    if (Date.now() > aiRefreshResetTime) {
      aiRefreshCount = 0;
      aiRefreshResetTime = Date.now() + 60 * 60 * 1000;
    }
    if (aiRefreshCount >= 10) {
      return res.status(429).json({ 
        message: "AI refresh rate limit exceeded. Maximum 10 manual refreshes per hour.",
        resetAt: new Date(aiRefreshResetTime),
      });
    }
    aiRefreshCount++;
    next();
  };

  // Get AI scheduler status (admin only)

router.get("/api/travelpulse/ai/status", requireAdmin, async (req, res) => {
    try {
      const status = travelPulseScheduler.getStatus();
      const citiesNeedingRefresh = await travelPulseService.getCitiesNeedingRefresh();
      res.json({
        scheduler: status,
        citiesNeedingRefresh: citiesNeedingRefresh.length,
        cities: citiesNeedingRefresh.map(c => ({ name: c.cityName, country: c.country, lastAiUpdate: c.aiGeneratedAt })),
        feedbackLoop: {
          lastRunAt: status.feedbackLoop.lastRunAt,
          totalSignalsProcessed: status.feedbackLoop.totalSignalsProcessed,
          totalCycles: status.feedbackLoop.totalRunCount,
          citiesProcessedLifetime: status.feedbackLoop.citiesProcessed,
          description: "Demand signal regeneration pass runs after every city intelligence cycle. Funnel events (view, cart, complete) increment service_demand_signals in real time. Zero-result searches via /api/track/search boost supply-gap scores as gap/opportunity signals.",
        },
      });
    } catch (error: any) {
      console.error("Error getting AI status:", error);
      res.status(500).json({ message: "Failed to get AI status", error: error.message });
    }
  });

  // Manually trigger AI refresh for a specific city (admin only, rate limited)

router.post("/api/travelpulse/ai/refresh/:cityName/:country", requireAdmin, checkAIRateLimit, async (req, res) => {
    try {
      const { cityName, country } = req.params;
      
      // Per-city rate limiting check - prevent refresh if city was updated in last hour
      const city = await travelPulseService.getCityByName(cityName);
      if (city?.aiGeneratedAt) {
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        if (city.aiGeneratedAt > oneHourAgo) {
          return res.status(429).json({
            message: "City was recently updated. Please wait before refreshing again.",
            lastUpdate: city.aiGeneratedAt,
            nextAllowedRefresh: new Date(city.aiGeneratedAt.getTime() + 60 * 60 * 1000),
          });
        }
      }
      
      const result = await travelPulseScheduler.triggerManualRefresh(cityName, country);
      res.json(result);
    } catch (error: any) {
      console.error("Error triggering AI refresh:", error);
      res.status(500).json({ message: "Failed to trigger AI refresh", error: error.message });
    }
  });

  // Manually trigger AI refresh for all stale cities (admin only, rate limited)

router.post("/api/travelpulse/ai/refresh-all", requireAdmin, checkAIRateLimit, async (req, res) => {
    try {
      const result = await travelPulseScheduler.triggerManualRefresh();
      res.json(result);
    } catch (error: any) {
      console.error("Error triggering batch AI refresh:", error);
      res.status(500).json({ message: "Failed to trigger batch AI refresh", error: error.message });
    }
  });


  // Get full destination calendar data (seasonal + events) for a city

router.get("/api/travelpulse/destination-calendar/:cityName/:country", async (req, res) => {
    try {
      const { cityName, country } = req.params;
      const calendarData = await travelPulseService.getFullCalendarData(cityName, country);
      
      res.json({
        city: cityName,
        country,
        ...calendarData
      });
    } catch (error: any) {
      console.error("Error getting destination calendar:", error);
      res.status(500).json({ message: "Failed to get destination calendar", error: error.message });
    }
  });

  // AI-enhanced recommendations based on calendar data

router.get("/api/travelpulse/ai-recommendations/:cityName/:country", async (req, res) => {
    try {
      const { cityName, country } = req.params;
      const { month, budget, preferences, limit } = req.query;
      
      const { aiRecommendationEngineService } = await import("../services/recommendation.service");
      
      const recommendations = await aiRecommendationEngineService.getAIEnhancedRecommendations({
        cityName,
        country,
        travelMonth: month ? parseInt(month as string) : undefined,
        budget: budget as "budget" | "mid-range" | "luxury" | undefined,
        preferences: preferences ? (preferences as string).split(",") : undefined,
      }, limit ? parseInt(limit as string) : 20);
      
      res.json(recommendations);
    } catch (error: any) {
      console.error("Error getting AI recommendations:", error);
      res.status(500).json({ message: "Failed to get AI recommendations", error: error.message });
    }
  });

  // Event-aligned recommendations

router.get("/api/travelpulse/event-recommendations/:cityName/:country/:eventId", async (req, res) => {
    try {
      const { cityName, country, eventId } = req.params;
      
      const { aiRecommendationEngineService } = await import("../services/recommendation.service");
      
      const recommendations = await aiRecommendationEngineService.getEventAlignedRecommendations(
        cityName,
        country,
        eventId
      );
      
      if (!recommendations) {
        return res.status(404).json({ message: "Event not found" });
      }
      
      res.json(recommendations);
    } catch (error: any) {
      console.error("Error getting event recommendations:", error);
      res.status(500).json({ message: "Failed to get event recommendations", error: error.message });
    }
  });

  // Best time to visit analysis

router.get("/api/travelpulse/best-time/:cityName/:country", async (req, res) => {
    try {
      const { cityName, country } = req.params;
      
      const { aiRecommendationEngineService } = await import("../services/recommendation.service");
      
      const analysis = await aiRecommendationEngineService.getBestTimeRecommendations(cityName, country);
      
      res.json({
        city: cityName,
        country,
        ...analysis
      });
    } catch (error: any) {
      console.error("Error getting best time analysis:", error);
      res.status(500).json({ message: "Failed to get best time analysis", error: error.message });
    }
  });

  // Get city with full AI intelligence data (admin only)

router.get("/api/travelpulse/ai/city/:cityName", requireAdmin, async (req, res) => {
    try {
      const { cityName } = req.params;
      const city = await travelPulseService.getCityByName(cityName);
      
      if (!city) {
        return res.status(404).json({ message: "City not found" });
      }

      res.json({
        city,
        aiData: {
          generatedAt: city.aiGeneratedAt,
          sourceModel: city.aiSourceModel,
          bestTimeToVisit: city.aiBestTimeToVisit,
          seasonalHighlights: city.aiSeasonalHighlights,
          upcomingEvents: city.aiUpcomingEvents,
          travelTips: city.aiTravelTips,
          localInsights: city.aiLocalInsights,
          safetyNotes: city.aiSafetyNotes,
          optimalDuration: city.aiOptimalDuration,
          budgetEstimate: city.aiBudgetEstimate,
          mustSeeAttractions: city.aiMustSeeAttractions,
          avoidDates: city.aiAvoidDates,
        },
      });
    } catch (error: any) {
      console.error("Error getting city AI data:", error);
      res.status(500).json({ message: "Failed to get city AI data", error: error.message });
    }
  });

  // Global Calendar - Get all cities ranked by seasonal rating for a given month
  // NOTE: this is the LIVE handler (app.use(contentRoutes) mounts before the inline
  // app.get copy in server/routes.ts, which is shadowed dead code — edit here only).

router.get("/api/travelpulse/global-calendar", async (req, res) => {
    try {
      const month = parseInt(req.query.month as string) || new Date().getMonth() + 1;
      const vibeFilter = req.query.vibe as string;
      const limit = parseInt(req.query.limit as string) || 20;

      // Get all cities with their seasonal data for the given month
      const cities = await travelPulseService.getAllCities();
      const resolverTrends = await travelPulseService.resolverTrendsByCity();

      // Get seasonal data for all cities for this month
      const { destinationSeasons, destinationEvents, expertNeighborhoods } = await import("@shared/schema");
      const seasonsData = await db
        .select()
        .from(destinationSeasons)
        .where(eq(destinationSeasons.month, month));
      
      // Get upcoming events for this month
      const eventsData = await db
        .select()
        .from(destinationEvents)
        .where(
          and(
            eq(destinationEvents.startMonth, month),
            eq(destinationEvents.status, "approved")
          )
        );
      
      // D3 honest counts (§13): grouped queries across the whole city set — no N+1.
      // The packages count / "from $X" per city RETIRED with the expert-template lane
      // (ledger 2026-09-03-expert-templates-consumer-sunset): the product has no detail
      // page, feed or purchase path left, so a count and a price for it are claims with
      // nothing behind them.

      // Local experts = DISTINCT experts with neighborhood coverage in the city.
      const expertCountRows = await db
        .select({
          city: sql<string>`LOWER(${cityNeighborhoods.city})`,
          expertCount: sql<number>`COUNT(DISTINCT ${expertNeighborhoods.expertId})::int`,
        })
        .from(expertNeighborhoods)
        .innerJoin(cityNeighborhoods, eq(expertNeighborhoods.neighborhoodId, cityNeighborhoods.id))
        .groupBy(sql`LOWER(${cityNeighborhoods.city})`);
      const expertCountMap = new Map<string, number>();
      for (const row of expertCountRows) {
        expertCountMap.set(row.city, Number(row.expertCount) || 0);
      }

      // Distinct neighbourhood NAMES an expert actually covers, per city — powers the
      // modal's "cover Gion, Higashiyama, Arashiyama" line (real coverage, not filler).
      const expertNeighborhoodRows = await db
        .select({
          city: sql<string>`LOWER(${cityNeighborhoods.city})`,
          name: cityNeighborhoods.name,
        })
        .from(expertNeighborhoods)
        .innerJoin(cityNeighborhoods, eq(expertNeighborhoods.neighborhoodId, cityNeighborhoods.id))
        .groupBy(sql`LOWER(${cityNeighborhoods.city})`, cityNeighborhoods.name);
      const expertNeighborhoodMap = new Map<string, string[]>();
      for (const row of expertNeighborhoodRows) {
        const arr = expertNeighborhoodMap.get(row.city) ?? [];
        arr.push(row.name);
        expertNeighborhoodMap.set(row.city, arr);
      }

      // Create a map of city+country to seasonal data, with a country-level fallback.
      // destination_seasons rows are seeded COUNTRY-level (city = NULL, see
      // server/seed-destination-calendar.ts), so a strict city+country join matches
      // nothing and every city gets dropped. Fix bf93f45e ("match seasons by country
      // with city-level override") was applied to the routes.ts shadow copy and lost
      // in the defrag — harvested back here (docs/audits/shadow-route-sweep.md).
      const seasonMap = new Map<string, typeof seasonsData[0]>();
      const countrySeasonMap = new Map<string, typeof seasonsData[0]>();
      for (const season of seasonsData) {
        if (season.city) {
          const key = `${season.city}-${season.country}`.toLowerCase();
          seasonMap.set(key, season);
        } else {
          const key = season.country.toLowerCase();
          if (!countrySeasonMap.has(key)) countrySeasonMap.set(key, season);
        }
      }

      // Create a map of city to events (country-level events fall back the same way)
      const eventMap = new Map<string, typeof eventsData>();
      const countryEventMap = new Map<string, typeof eventsData>();
      for (const event of eventsData) {
        if (event.city) {
          const key = `${event.city}-${event.country}`.toLowerCase();
          if (!eventMap.has(key)) eventMap.set(key, []);
          eventMap.get(key)!.push(event);
        } else {
          const key = event.country.toLowerCase();
          if (!countryEventMap.has(key)) countryEventMap.set(key, []);
          countryEventMap.get(key)!.push(event);
        }
      }

      // Combine cities with seasonal data — city-level season wins, else country-level;
      // keep cities with no season but events this month (events-only bucket).
      const citiesWithSeasons = cities
        .map(city => {
          const cityKey = `${city.cityName}-${city.country}`.toLowerCase();
          const countryKey = city.country.toLowerCase();
          const season = seasonMap.get(cityKey) ?? countrySeasonMap.get(countryKey) ?? null;
          const cityEvents = eventMap.get(cityKey) || [];
          const countryEvents = countryEventMap.get(countryKey) || [];
          const events = [...cityEvents, ...countryEvents];

          // Skip cities with neither seasonal data nor events for this month
          if (!season && events.length === 0) return null;

          // R-07: getAllCities is a whole-row read. The helper strips the seasonal pair even
          // if a later edit spreads `city` into this object. `highlights` below is
          // destination_seasons, a different column, and stays.
          return omitTravelerSeasonalFields({
            id: city.id,
            cityName: city.cityName,
            country: city.country,
            countryCode: city.countryCode,
            heroImage: city.imageUrl,
            // TravelPulse PR 1 (ledger `2026-09-29-travelpulse-hygiene`): ONE Trend number, the
            // resolver's (null ⇒ none shown); no legacy pulse score and no crowd claim until PR 2.
            trendingScore: resolverTrends.get(city.cityName.toLowerCase()) ?? null,
            vibeTags: city.vibeTags as string[] || [],
            weatherScore: city.weatherScore,
            highlightEmoji: city.highlightEmoji,
            // Seasonal data for this month (null when the city is events-only)
            seasonalRating: season?.rating || null,
            weatherDescription: season?.weatherDescription || null,
            averageTemp: season?.averageTemp || null,
            rainfall: season?.rainfall || null,
            priceLevel: season?.priceLevel || null,
            highlights: season?.highlights || [],
            // Events this month
            events: events.map(e => ({
              id: e.id,
              title: e.title,
              eventType: e.eventType,
              description: e.description,
              specificDate: e.specificDate,
            })),
            // D3 honest counts — real aggregates only (§13)
            expertsCount: expertCountMap.get(city.cityName.toLowerCase()) || 0,
            // Real neighbourhood coverage names for the EXPERTS row (empty when none).
            expertNeighborhoods: expertNeighborhoodMap.get(city.cityName.toLowerCase()) ?? [],
            // AI data
            aiBestTimeToVisit: city.aiBestTimeToVisit,
            aiBudgetEstimate: city.aiBudgetEstimate as any,
          });
        })
        .filter((city): city is NonNullable<typeof city> => city !== null);
      
      // Filter by vibe if specified (with null-safety)
      let filteredCities = citiesWithSeasons;
      if (vibeFilter && vibeFilter !== "all") {
        filteredCities = citiesWithSeasons.filter(city => {
          const tags = city.vibeTags || [];
          return tags.some((tag: string) => 
            tag && tag.toLowerCase().includes(vibeFilter.toLowerCase())
          );
        });
      }
      
      // Sort by rating priority: best > good > average > avoid
      const ratingOrder: Record<string, number> = {
        "best": 0,
        "excellent": 0,
        "good": 1,
        "average": 2,
        "avoid": 3,
        "poor": 3,
      };
      
      filteredCities.sort((a: typeof citiesWithSeasons[0], b: typeof citiesWithSeasons[0]) => {
        const aRating = a.seasonalRating ? ratingOrder[a.seasonalRating] ?? 2 : 2;
        const bRating = b.seasonalRating ? ratingOrder[b.seasonalRating] ?? 2 : 2;
        if (aRating !== bRating) return aRating - bRating;
        // Secondary sort by the resolver's Trend number (PR 1: the legacy pulse score is gone;
        // an unshown Trend sorts last, then by name so the order is stable).
        const d = (b.trendingScore ?? -1) - (a.trendingScore ?? -1);
        return d !== 0 ? d : a.cityName.localeCompare(b.cityName);
      });
      
      // Group by rating for easier display
      type CityWithSeason = typeof citiesWithSeasons[0];
      const grouped = {
        best: filteredCities.filter((c: CityWithSeason) => c.seasonalRating === "best" || c.seasonalRating === "excellent"),
        good: filteredCities.filter((c: CityWithSeason) => c.seasonalRating === "good"),
        average: filteredCities.filter((c: CityWithSeason) => c.seasonalRating === "average"),
        // events-only: explicit rating value, or a city surfaced with events but no season row
        eventsOnly: filteredCities.filter((c: CityWithSeason) => c.seasonalRating === "events-only" || !c.seasonalRating),
        avoid: filteredCities.filter((c: CityWithSeason) => c.seasonalRating === "avoid" || c.seasonalRating === "poor"),
      };
      
      res.json({
        month,
        monthName: new Date(2024, month - 1).toLocaleString("default", { month: "long" }),
        totalCities: filteredCities.length,
        vibeFilter: vibeFilter || null,
        cities: filteredCities.slice(0, limit),
        grouped,
        allEvents: eventsData.map(e => ({
          id: e.id,
          title: e.title,
          eventType: e.eventType,
          city: e.city,
          country: e.country,
          description: e.description,
          specificDate: e.specificDate,
          startMonth: e.startMonth,
          endMonth: e.endMonth,
        })),
      });
    } catch (error: any) {
      console.error("Error getting global calendar:", error);
      res.status(500).json({ message: "Failed to get global calendar", error: error.message });
    }
  });

  // Year summary (D10) — best-time cities per month from destination_seasons.
  // "Best" = rating best/excellent (the ratings that score >= 8 on the client's
  // 10-point scale; the rating column is categorical, not numeric). ONE grouped
  // query covers all 12 months — no per-month N+1. There was previously NO
  // server handler at this path (the client computed year summaries itself).

router.get("/api/travelpulse/year-summary", async (_req, res) => {
    try {
      const { destinationSeasons } = await import("@shared/schema");
      const bestRows = await db
        .select({
          month: destinationSeasons.month,
          city: destinationSeasons.city,
          country: destinationSeasons.country,
        })
        .from(destinationSeasons)
        .where(inArray(destinationSeasons.rating, ["best", "excellent"]))
        .orderBy(asc(destinationSeasons.month), asc(destinationSeasons.city));

      const byMonth = new Map<number, { cityName: string; country: string }[]>();
      for (const row of bestRows) {
        if (!row.city || !row.month) continue;
        const list = byMonth.get(row.month) || [];
        const dupe = list.some(
          c =>
            c.cityName.toLowerCase() === row.city!.toLowerCase() &&
            c.country.toLowerCase() === row.country.toLowerCase()
        );
        if (!dupe) list.push({ cityName: row.city, country: row.country });
        byMonth.set(row.month, list);
      }

      res.json({
        months: Array.from({ length: 12 }, (_, i) => {
          const list = byMonth.get(i + 1) || [];
          return {
            month: i + 1,
            bestCities: list.slice(0, 2),
            bestCitiesTotal: list.length,
          };
        }),
      });
    } catch (error: any) {
      console.error("Error getting year summary:", error);
      res.status(500).json({ message: "Failed to get year summary", error: error.message });
    }
  });

  // Get all upcoming events globally

router.get("/api/travelpulse/global-events", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const eventType = req.query.eventType as string;
      
      const { destinationEvents } = await import("@shared/schema");
      const currentMonth = new Date().getMonth() + 1;
      
      // Get events from current month onwards
      const events = await getAllDestinationEvents().catch(() => []);
      
      // Filter to approved events starting from current month
      let filteredEvents = events.filter(e => 
        e.status === "approved" && 
        (e.startMonth ? e.startMonth >= currentMonth : true)
      );
      
      if (eventType && eventType !== "all") {
        filteredEvents = filteredEvents.filter(e => e.eventType === eventType);
      }
      
      // Sort by start month
      filteredEvents.sort((a, b) => (a.startMonth || 12) - (b.startMonth || 12));
      
      res.json({
        total: filteredEvents.length,
        events: filteredEvents.slice(0, limit).map(e => ({
          id: e.id,
          title: e.title,
          description: e.description,
          eventType: e.eventType,
          city: e.city,
          country: e.country,
          startMonth: e.startMonth,
          endMonth: e.endMonth,
          seasonRating: e.seasonRating,
          highlights: e.highlights,
          tips: e.tips,
        })),
      });
    } catch (error: any) {
      console.error("Error getting global events:", error);
      res.status(500).json({ message: "Failed to get global events", error: error.message });
    }
  });

  // Get enriched recommendations for a city (AI + affiliate/booking links)

router.get("/api/travelpulse/enriched/:cityName", async (req, res) => {
    try {
      const { cityName } = req.params;
      if (!cityName) {
        return res.status(400).json({ message: "City name is required" });
      }

      const { contentEnrichmentService } = await import("../services/content-enrichment.service");
      const enrichedContent = await contentEnrichmentService.getEnrichedContentForCity(cityName);

      // Return 200 with empty arrays for consistent empty-state handling
      if (!enrichedContent) {
        return res.json({
          cityName,
          country: "",
          lastUpdated: new Date(),
          restaurants: [],
          attractions: [],
          nightlife: [],
          hiddenGems: [],
          trendingNow: [],
        });
      }

      // §16: per-platform bookingOptions power CityDetailView's book-via-agent buttons — vault the
      // partner URLs server-side and ship opaque bookingTokens instead. Clone first: the service
      // may serve a cached object, and stripping in place would corrupt it for later callers.
      const safeContent = JSON.parse(JSON.stringify(enrichedContent));
      const vaultEntries: VaultedBooking[] = [];
      const optionSlots: Array<{ option: any }> = [];
      for (const section of ["restaurants", "attractions", "nightlife", "hiddenGems", "trendingNow"]) {
        const recs = (safeContent as any)[section];
        if (!Array.isArray(recs)) continue;
        for (const rec of recs) {
          if (!Array.isArray(rec?.bookingOptions)) continue;
          for (const option of rec.bookingOptions) {
            if (option && typeof option.url === "string" && option.url) {
              vaultEntries.push({
                url: option.url,
                name: typeof rec.name === "string" ? rec.name : null,
                provider: typeof option.platform === "string" ? option.platform : null,
              });
              optionSlots.push({ option });
            }
          }
        }
      }
      const tokens = await mintBookingTokens(vaultEntries);
      optionSlots.forEach(({ option }, i) => {
        delete option.url;
        option.bookingToken = tokens[i];
      });

      res.json(safeContent);
    } catch (error: any) {
      console.error("Error getting enriched content:", error);
      res.status(500).json({ message: "Failed to get enriched content", error: error.message });
    }
  });

  // Search SERP for venue-specific results

router.get("/api/travelpulse/serp-search", async (req, res) => {
    try {
      const { query, city, country, type } = req.query;
      if (!city) {
        return res.status(400).json({ message: "City is required" });
      }

      const { serpService } = await import("../services/serp.service");
      let results;
      
      switch (type as string) {
        case "restaurant":
          results = await serpService.searchRestaurants(city as string, country as string || "", query as string);
          break;
        case "nightlife":
          results = await serpService.searchNightlife(city as string, country as string || "");
          break;
        default:
          results = await serpService.searchAttractions(city as string, country as string || "", query as string);
      }

      res.json({ results });
    } catch (error: any) {
      console.error("Error searching SERP:", error);
      res.status(500).json({ message: "Failed to search venues", error: error.message });
    }
  });

  // Template-aware SERP search with caching

router.get("/api/serp/template-search", async (req, res) => {
    try {
      const { serpTemplateSearchQuerySchema } = await import("@shared/schema");
      const parseResult = serpTemplateSearchQuerySchema.safeParse(req.query);
      
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: parseResult.error.flatten().fieldErrors
        });
      }

      const { serviceType, destination, template, priceRange, style, groupSize } = parseResult.data;

      const { serpService } = await import("../services/serp.service");
      
      const queryParams = serpService.buildQueryForTemplate(
        serviceType,
        destination,
        template,
        { priceRange, style, groupSize }
      );

      const results = await serpService.searchAttractions(
        destination,
        "",
        queryParams.query
      );

      res.json({ 
        results,
        query: queryParams.query,
        cached: false,
        source: "serp"
      });
    } catch (error: any) {
      console.error("Error in template SERP search:", error);
      res.status(500).json({ message: "Failed to search", error: error.message });
    }
  });

  // Track SERP provider click

router.post("/api/serp/track-click", async (req, res) => {
    try {
      const { serpTrackClickBodySchema } = await import("@shared/schema");
      const parseResult = serpTrackClickBodySchema.safeParse(req.body);
      
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: parseResult.error.flatten().fieldErrors
        });
      }

      const { providerId, metadata } = parseResult.data;

      const { serpService } = await import("../services/serp.service");
      const userId = (req.user as any)?.id || null;
      
      await serpService.trackClick(providerId, userId, metadata);

      res.json({ success: true });
    } catch (error: any) {
      console.error("Error tracking SERP click:", error);
      res.status(500).json({ message: "Failed to track click", error: error.message });
    }
  });

  // Create inquiry to SERP provider

router.post("/api/serp/inquiry", isAuthenticated, async (req, res) => {
    try {
      const { serpInquiryBodySchema } = await import("@shared/schema");
      const parseResult = serpInquiryBodySchema.safeParse(req.body);
      
      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: parseResult.error.flatten().fieldErrors
        });
      }

      const { 
        serpProviderId, 
        providerName, 
        providerEmail, 
        providerPhone, 
        providerWebsite, 
        message, 
        destination, 
        category, 
        template 
      } = parseResult.data;

      const { serpService } = await import("../services/serp.service");
      
      const inquiry = await serpService.createInquiry({
        userId: (req.user as any).id,
        serpProviderId,
        providerName,
        providerEmail,
        providerPhone,
        providerWebsite,
        message,
        destination,
        category,
        template
      });

      if (!inquiry) {
        return res.status(500).json({ message: "Failed to create inquiry" });
      }

      res.json({ success: true, inquiry });
    } catch (error: any) {
      console.error("Error creating SERP inquiry:", error);
      res.status(500).json({ message: "Failed to create inquiry", error: error.message });
    }
  });

  // Get partnership opportunities (admin)

router.get("/api/serp/partnerships", isAuthenticated, async (req, res) => {
    try {
      const { limit = "20", byMarket } = req.query;
      
      const { serpService } = await import("../services/serp.service");
      
      if (byMarket === "true") {
        const report = await serpService.getPartnershipReportByMarket();
        return res.json({ byMarket: true, report });
      }

      const opportunities = await serpService.getTopPartnershipOpportunities(parseInt(limit as string));
      res.json({ opportunities });
    } catch (error: any) {
      console.error("Error fetching partnerships:", error);
      res.status(500).json({ message: "Failed to fetch partnerships", error: error.message });
    }
  });

  // ============================================
  // GEOCODE HELPER (for map centering)
  // ============================================


  // R312: session required — every call spends a Maps request (Geocoding / Places), and a public
  // endpoint that spends money is an abuse vector whatever its daily cap (decision-maker, Oct 4).
router.get("/api/geocode", isAuthenticated, async (req, res) => {
    try {
      const { address } = req.query as { address?: string };
      if (!address) return res.status(400).json({ message: "address required" });
      // R299: the geocoder answers only when its Maps billing switch is on (and a key is set).
      if (!process.env.GOOGLE_MAPS_API_KEY || process.env.MAPS_GEOCODE_ENABLED !== "1") return res.status(503).json({ message: "Maps API not configured" });
      const result = await geocodeAddress(address);
      if (!result) return res.status(404).json({ message: "Location not found" });
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ message: "Geocode failed", error: e.message });
    }
  });

  // ============================================
  // LIVE EXPERIENCE SEARCH (Google Places + Platform)
  // Used by the Expert Workspace Browse tab
  // ============================================


  // R312: session required — every call spends a Maps request (Geocoding / Places), and a public
  // endpoint that spends money is an abuse vector whatever its daily cap (decision-maker, Oct 4).
router.get("/api/search/experiences", isAuthenticated, async (req, res) => {
    try {
      const { q, destination, category, sources } = req.query as Record<string, string>;
      // The board picker asks for 20; every other caller keeps its old unbounded response.
      const requestedLimit = req.query.limit
        ? Math.min(20, Math.max(1, Number(req.query.limit) || 20))
        : null;
      // The picker's Google fallback is five rows even though its sourced cap is 20.
      const googleLimit = requestedLimit ? Math.min(5, requestedLimit) : 15;
      if (!q && !destination) {
        return res.status(400).json({ message: "q or destination is required" });
      }

      // Sources filter (default "all" — today's exact behavior, every existing caller untouched).
      // "platform" skips the Google Places arm entirely (no API spend); "google" skips the
      // platform arm. Response shape is unchanged in every case.
      const sourcesFilter = sources === "platform" || sources === "google" ? sources : "all";
      const includePlatform = sourcesFilter !== "google";
      const includeGoogle = sourcesFilter !== "platform";

      // Demand signal (§10/§11/§12): sources=google means the caller already knows/decided the
      // platform arm has nothing for this destination+category and fell through to Google Places
      // — a real occurrence of unmet platform-catalog demand. Fire-and-forget, minimal context
      // (no free-text query — §13 no-PII posture).
      if (sourcesFilter === "google") {
        logDemandSignal({
          kind: "places_fallthrough",
          market: destination || null,
          category: category || null,
          context: { hasQuery: !!q },
        });
      }

      const results: any[] = [];

      // ── Platform provider services FIRST (W-3 task 2: "one registry-backed search" —
      //    platform inventory is the primary catalog; external places supplement it) ──
      if (includePlatform) try {
        // F2 public read-gate: approved+active listings only. (W-3 repair: this block used to call
        // getProviderServices with a filter object in the USERID position, so it matched no rows and
        // the platform arm of this search had always been empty — now reads the full catalog and
        // applies the status + approval gates here.)
        const approvedProviders = (await storage.getAllProviderServices())
          .filter((s: any) => s.status === "active" && s.approvalStatus === "approved");
        // §16 vacation-mode enforcement (deferred arm, ratified Aug 9 2026 — see
        // filterOutAwayOwners doc in content-query.service.ts): a currently-away owner's
        // listings drop out of platform search results; they reappear automatically once
        // the flag clears. Read-only — no provider_services row is touched.
        const platformProviders = await withoutUnapprovedOwnerListings(
          await filterOutAwayOwners(approvedProviders, (s: any) => s.userId),
          (s: any) => s.userId,
        );
        const dest = (destination || "").toLowerCase();
        const qLower = (q || "").toLowerCase();
        const catLower = (category || "").toLowerCase();
        // L27-P3: emit the row's REAL coordinates (migration 129 columns) instead of the
        // hardcoded `location: null` this arm used to return — which is why platform
        // inventory never pinned on the expert Workstation browse map even when it had
        // coordinates. Shape matches what the map consumer reads (`r.location?.lat` →
        // numbers). §13: a row without coordinates still returns null — no centroid
        // guess, no city-centre fallback — and `locationPrecision` travels with the
        // point so a consumer can say "approximate" when it is a neighborhood centroid
        // rather than a confirmed pin.
        const emitLocation = (row: any): { lat: number; lng: number } | null => {
          const lat = parseFloat(String(row.latitude ?? ""));
          const lng = parseFloat(String(row.longitude ?? ""));
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
          return { lat, lng };
        };
        for (const p of platformProviders) {
          // W-3/QA fix: when a free-text query is present it must actually filter (name or
          // description match required) — previously `nameMatch || destMatch` let destMatch
          // alone satisfy the predicate, so a query matching almost every row in the searched
          // city (which is basically all of them) made the text box a no-op. Destination stays
          // an AND filter in both cases; an empty query keeps returning the destination's full
          // catalog exactly as before (other callers/behavior unaffected — see grep note above).
          const nameMatch = p.serviceName?.toLowerCase().includes(qLower);
          const descMatch = p.description?.toLowerCase().includes(qLower);
          const catMatch = !catLower || catLower === "all" || p.serviceType?.toLowerCase().includes(catLower) || (p as any).category?.toLowerCase().includes(catLower);
          const destMatch = !dest || p.location?.toLowerCase().includes(dest);
          const textMatch = !qLower || nameMatch || descMatch;
          if (textMatch && destMatch && catMatch) {
            results.push({
              id: `pl_${p.id}`,
              source: "platform",
              name: p.serviceName,
              address: p.location || null,
              category: p.serviceType || (p as any).category || "activity",
              rating: null,
              reviewCount: null,
              priceLevel: null,
              priceLabel: p.price ? `$${p.price}` : null,
              location: emitLocation(p),
              locationPrecision: (p as any).locationPrecision ?? null,
              photoUrl: null,
              mapsUrl: null,
              // W-3 task 1: the stable provider_services linkage — the client passes this
              // as providerServiceId into POST /api/trips/:tripId/itinerary-items so a
              // build assembled from bookable inventory keeps the inventory link.
              platformId: p.id,
            });
          }
        }
      } catch (_) {}

      // ── Google Places Text Search (secondary — supplements the platform catalog) ──
      // R299: Places API (New) behind the Maps billing gate, explicit mask, NO photo (the legacy
      // photo URL carried the server key to the browser and billed "Places Photo" per image load).
      if (includeGoogle) {
        const catToType: Record<string, string> = {
          dining: "restaurant",
          hotels: "lodging",
          activities: "tourist_attraction",
          all: "",
        };
        const includedType = catToType[category || "all"] || null;
        const searchQuery = [q, destination].filter(Boolean).join(" in ");
        const { searchWorkspacePlaces } = await import("../services/maps-billing/places-text-search");
        results.push(...(await searchWorkspacePlaces(searchQuery, includedType, googleLimit)));
      }

      const capped = requestedLimit ? results.slice(0, requestedLimit) : results;
      res.json({ results: capped, count: capped.length });
    } catch (error: any) {
      console.error("Error in /api/search/experiences:", error);
      res.status(500).json({ message: "Search failed", error: error.message });
    }
  });

  // ============================================
  // VENUE SEARCH API ROUTES
  // Google Places API integration for venues/vendors
  // ============================================

  // Search for venues by type and location

router.get("/api/venues/search", async (req, res) => {
    try {
      const { location, type = 'venue', radius, minRating, priceLevel, keyword } = req.query;

      if (!location) {
        return res.status(400).json({ message: "Location parameter is required" });
      }

      const { venueSearchService } = await import("../services/venue-search.service");
      
      const results = await venueSearchService.searchVenues({
        location: location as string,
        type: type as any,
        radius: radius ? parseInt(radius as string) : undefined,
        minRating: minRating ? parseFloat(minRating as string) : undefined,
        priceLevel: priceLevel as string,
        keyword: keyword as string
      });

      res.json({ 
        results,
        count: results.length,
        source: "serpapi"
      });
    } catch (error: any) {
      console.error("Error searching venues:", error);
      res.status(500).json({ message: "Failed to search venues", error: error.message });
    }
  });

  // Search for wedding vendors (photographers, florists, etc.)
  // IMPORTANT: This route must be defined BEFORE /api/venues/:placeId to avoid being caught by the dynamic route

router.get("/api/venues/wedding-vendors", async (req, res) => {
    try {
      const { location, vendorType } = req.query;

      if (!location || !vendorType) {
        return res.status(400).json({ message: "Location and vendorType parameters are required" });
      }

      const { venueSearchService } = await import("../services/venue-search.service");
      
      const results = await venueSearchService.searchWeddingVendors(
        location as string,
        vendorType as string
      );

      res.json({ 
        results,
        count: results.length,
        vendorType,
        location
      });
    } catch (error: any) {
      console.error("Error searching wedding vendors:", error);
      res.status(500).json({ message: "Failed to search wedding vendors", error: error.message });
    }
  });

  // Get venue details by place ID

router.get("/api/venues/:placeId", async (req, res) => {
    try {
      const { placeId } = req.params;

      const { venueSearchService } = await import("../services/venue-search.service");
      
      const venue = await venueSearchService.getVenueDetails(placeId);

      if (!venue) {
        return res.status(404).json({ message: "Venue not found" });
      }

      res.json(venue);
    } catch (error: any) {
      console.error("Error fetching venue details:", error);
      res.status(500).json({ message: "Failed to fetch venue details", error: error.message });
    }
  });

  // ============================================
  // FEVER PARTNER API ROUTES
  // Events and experiences from Fever (feverup.com)
  // ============================================

  // Get Fever service status and supported cities

router.get("/api/fever/status", async (_req, res) => {
    try {
      const cities = feverService.getSupportedCities();
      const categories = feverService.getCategories();
      const isConfigured = feverService.isReady();

      res.json({
        configured: isConfigured,
        message: isConfigured 
          ? "Fever API is configured and ready" 
          : "Fever API not configured - add FEVER_API_KEY and FEVER_PARTNER_ID secrets",
        supportedCities: cities.length,
        cities: cities.map(c => ({ code: c.code, name: c.name, country: c.country })),
        categories,
      });
    } catch (error) {
      console.error("[Fever] Status check error:", error);
      res.status(500).json({ error: "Failed to get Fever status" });
    }
  });

  // Search events by city

router.get("/api/fever/events", async (req, res) => {
    try {
      const { 
        city, 
        query, 
        category, 
        startDate, 
        endDate, 
        minPrice, 
        maxPrice, 
        free, 
        page, 
        limit, 
        sortBy 
      } = req.query;

      if (!city || typeof city !== 'string') {
        return res.status(400).json({ error: "City parameter is required" });
      }

      // SH-1 Q7.3: a chosen price band leaves Fever events out — their prices are the partner's, never ours.
      if (minPrice !== undefined || maxPrice !== undefined || free === 'true') {
        return res.json({ events: [], total: 0, page: 1, totalPages: 0, city: null, excluded: "partner_priced" });
      }

      const result = await feverService.searchEvents({
        city,
        query: query as string | undefined,
        category: category as string | undefined,
        startDate: startDate as string | undefined,
        endDate: endDate as string | undefined,
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
        sortBy: sortBy as 'date' | 'popularity' | 'price' | 'rating' | undefined,
      });

      if (!result) {
        return res.status(404).json({ error: "No events found or city not supported" });
      }

      // SH-1 Q7.4: no Fever amount or partner URL reaches a traveler.
      res.json({ ...result, events: await toPublicFeverEvents(result.events) });
    } catch (error) {
      console.error("[Fever] Event search error:", error);
      res.status(500).json({ error: "Failed to search Fever events" });
    }
  });

  // Get event details by ID

router.get("/api/fever/events/:eventId", async (req, res) => {
    try {
      const { eventId } = req.params;
      const event = await feverService.getEventById(eventId);

      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }

      res.json(await toPublicFeverEvent(event));
    } catch (error) {
      console.error("[Fever] Event details error:", error);
      res.status(500).json({ error: "Failed to get event details" });
    }
  });

  // Get upcoming events for a city

router.get("/api/fever/cities/:cityCode/upcoming", async (req, res) => {
    try {
      const { cityCode } = req.params;
      const { limit, category } = req.query;

      const events = await feverService.getUpcomingEvents(cityCode, {
        limit: limit ? Number(limit) : 10,
        category: category as string | undefined,
      });

      res.json({ events: await toPublicFeverEvents(events), count: events.length });
    } catch (error) {
      console.error("[Fever] Upcoming events error:", error);
      res.status(500).json({ error: "Failed to get upcoming events" });
    }
  });

  // Get free events for a city

router.get("/api/fever/cities/:cityCode/free", async (_req, res) => {
    // SH-1 Q7.2/Q7.3: "Free" is an amount, and a price filter leaves Fever events out — so this list is always
    // empty. Kept as an answer rather than deleted so an old client gets a list, not the SPA's 200-HTML.
    res.json({ events: [], count: 0, excluded: "partner_priced" });
  });

  // Get events by date range for a city

router.get("/api/fever/cities/:cityCode/dates", async (req, res) => {
    try {
      const { cityCode } = req.params;
      const { startDate, endDate, category, limit } = req.query;

      if (!startDate || !endDate) {
        return res.status(400).json({ error: "startDate and endDate are required" });
      }

      const events = await feverService.getEventsByDateRange(
        cityCode,
        startDate as string,
        endDate as string,
        {
          category: category as string | undefined,
          limit: limit ? Number(limit) : 50,
        }
      );

      res.json({ events: await toPublicFeverEvents(events), count: events.length });
    } catch (error) {
      console.error("[Fever] Date range events error:", error);
      res.status(500).json({ error: "Failed to get events by date range" });
    }
  });

  // Get list of supported cities

router.get("/api/fever/cities", async (_req, res) => {
    try {
      const cities = feverService.getSupportedCities();
      res.json({ cities, count: cities.length });
    } catch (error) {
      console.error("[Fever] Cities list error:", error);
      res.status(500).json({ error: "Failed to get cities list" });
    }
  });

  // Merge Fever events with TravelPulse destination events for calendar integration

router.get("/api/travelpulse/fever-events/:cityName", async (req, res) => {
    try {
      const { cityName } = req.params;
      const { year, month, limit } = req.query;

      // Find matching Fever city
      const feverCity = feverService.findCity(cityName);
      
      // Get Fever events for this city
      let feverEvents: any[] = [];
      if (feverCity) {
        const currentYear = year ? Number(year) : new Date().getFullYear();
        const currentMonth = month ? Number(month) : new Date().getMonth() + 1;
        
        // Calculate date range for the month (or year if no month specified)
        let startDate: string;
        let endDate: string;
        
        if (month) {
          startDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
          const lastDay = new Date(currentYear, currentMonth, 0).getDate();
          endDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${lastDay}`;
        } else {
          startDate = `${currentYear}-01-01`;
          endDate = `${currentYear}-12-31`;
        }

        const result = await feverService.searchEvents({
          city: feverCity.code,
          startDate,
          endDate,
          limit: limit ? Number(limit) : 50,
          sortBy: 'date',
        });

        if (result?.events) {
          // SH-1 Q7.4: no Fever amount, "Free" or partner URL — the token goes through the tracked redirect.
          const publicEvents = await toPublicFeverEvents(result.events);
          feverEvents = result.events.map((event, i) => ({
            id: `fever-${event.id}`,
            source: 'fever',
            title: event.title,
            description: event.shortDescription || event.description,
            city: event.city,
            country: event.country,
            eventType: mapFeverCategoryToEventType(event.category),
            specificDate: event.dates.startDate?.split('T')[0],
            startMonth: currentMonth,
            endMonth: currentMonth,
            // TravelPulse PR 1: no hard-coded crowd claim (a constant 'moderate' was never measured).
            priceSource: publicEvents[i].priceSource,
            bookingToken: publicEvents[i].bookingToken,
            imageUrl: event.imageUrl,
            rating: event.rating,
            tags: event.tags,
          }));
        }
      }

      // Get existing TravelPulse destination events for this city
      const existingEvents = await getDestinationEventsByCity(cityName);

      // Merge and deduplicate (prefer Fever events for matching titles)
      const mergedEvents = [...feverEvents];
      for (const event of existingEvents) {
        const isDuplicate = feverEvents.some(
          fe => fe.title.toLowerCase().includes(event.title.toLowerCase()) ||
                event.title.toLowerCase().includes(fe.title.toLowerCase())
        );
        if (!isDuplicate) {
          mergedEvents.push({
            ...event,
            source: 'travelpulse',
          });
        }
      }

      res.json({
        city: cityName,
        feverSupported: !!feverCity,
        feverCity: feverCity || null,
        events: mergedEvents,
        count: mergedEvents.length,
        feverCount: feverEvents.length,
        travelpulseCount: existingEvents.length,
      });
    } catch (error) {
      console.error("[TravelPulse] Fever events merge error:", error);
      res.status(500).json({ error: "Failed to get merged Fever events" });
    }
  });

  // ============ FEVER CACHE ENDPOINTS ============

  // Get Fever cache status

router.get("/api/fever/cache/status", async (_req, res) => {
    try {
      const status = await partnerEventsCacheService.getCacheStatus();
      res.json({
        ...status,
        supportedCities: feverService.getSupportedCities().length,
        cacheEnabled: true,
        cacheDurationHours: 24,
      });
    } catch (error) {
      console.error("[FeverCache] Status error:", error);
      res.status(500).json({ error: "Failed to get cache status" });
    }
  });

  // Get cached events for a city (uses cache, refreshes if stale)

router.get("/api/fever/cache/events/:cityCode", async (req, res) => {
    try {
      const { cityCode } = req.params;
      const events = await partnerEventsCacheService.getEventsOrRefresh(cityCode);
      
      res.json({
        events: await toPublicFeverEvents(events),
        count: events.length,
        fromCache: true,
        cityCode: cityCode.toUpperCase(),
      });
    } catch (error) {
      console.error("[FeverCache] Get events error:", error);
      res.status(500).json({ error: "Failed to get cached events" });
    }
  });

  // Manually refresh cache for a city (admin only).
  // Audit finding 14: this checked `req.user?.role`, a field the Replit OIDC session shape
  // never carries — so it 403'd real admins while trusting a 7-day-stale claim for
  // email-auth ones. These paths are NOT under /api/admin, so the blanket `adminApiGuard`
  // (CLAUDE.md §2) does not cover them; `requireDbAdmin` is that same default-deny posture
  // (DB role lookup on the session user, 401/403/500, no bypass) applied here.

router.post("/api/fever/cache/refresh/:cityCode", isAuthenticated, requireDbAdmin, async (req, res) => {
    try {
      const { cityCode } = req.params;
      const result = await partnerEventsCacheService.refreshCityCache(cityCode);
      
      res.json({
        message: `Refreshed ${result.refreshed} events for ${cityCode}`,
        ...result,
      });
    } catch (error) {
      console.error("[FeverCache] Refresh error:", error);
      res.status(500).json({ error: "Failed to refresh cache" });
    }
  });

  // Get comprehensive location summary for admin panel

router.post("/api/fever/cache/refresh-all", isAuthenticated, requireDbAdmin, async (req, res) => {
    try {
      // Admin gate: requireDbAdmin above (audit finding 14 — see the sibling route).
      const result = await partnerEventsCacheService.refreshAllCities();
      
      res.json({
        message: `Refreshed ${result.totalRefreshed} events across all cities`,
        ...result,
      });
    } catch (error) {
      console.error("[FeverCache] Refresh all error:", error);
      res.status(500).json({ error: "Failed to refresh all caches" });
    }
  });

  // Start the scheduler when routes are registered
  travelPulseScheduler.start();

  // === Logistics Intelligence Layer Routes ===

  // --- Coordination / Participants Routes (using asyncHandler for consistent error handling) ---

/**
 * §19 ALLOWLIST for PATCH /api/participants/:id (ledger `2026-09-04-guest-list-reconciliation`).
 *
 * The sibling CREATE rail (`POST /api/trips/:tripId/participants`, server/routes.ts) already
 * strips `userId` with an explicit L20 note — "a caller must never be able to assert which user
 * ACCOUNT a participant row points at". This UPDATE rail parsed NOTHING: it handed `req.body`
 * straight to `coordinationService.updateParticipant`, which spreads it into a Drizzle
 * `.set()`. Every real column was therefore settable, `user_id` and `trip_id` included, by any
 * caller who owns the participant's trip. §18 rule 2 — "update paths are checked as hard as
 * inserts" — and §19's fix shape (a pick-based allowlist, so a column added later is unreachable
 * until someone names it here) both point at exactly this.
 *
 * What is DELIBERATELY absent, and why (each exclusion is a rail that already owns the field —
 * a second author of the same fact is the derivation-drift class §18 rule 1 names):
 *   - `tripId` / `userId` — linkage & identity. Never client-settable (§14). `tripId` would
 *     re-home a participant onto another plan; `userId` is the L20 authorization grant.
 *   - `status` / `rsvpNotes` — owned by `PATCH /api/participants/:id/rsvp`, which also stamps
 *     `respondedAt`. Admitting them here would let a caller move an RSVP without the stamp.
 *   - `amountPaid` / `paymentStatus` / `paymentMethod` / `paymentNotes` — owned by
 *     `POST /api/participants/:id/payment`, which DERIVES the running total and the status from
 *     the stored row (`updatePayment`). A direct write would contradict that derivation.
 *   - `amountOwed` — money-shaped with no client-reachable writer today (`setAmountOwed` is a
 *     service method with no route). §18 rule 3: a field with no consumer is still stripped.
 *   - `invitedAt` / `respondedAt` / `createdAt` / `updatedAt` — server-stamped facts.
 *
 * Exported so the negative test asserts against the REAL artifact, not a copy of it (the
 * `userExperienceBodySchema` precedent above).
 */
export const tripParticipantPatchSchema = insertTripParticipantSchema
  .pick({
    name: true,
    email: true,
    phone: true,
    role: true,
    dietaryRestrictions: true,
    accessibilityNeeds: true,
    specialRequests: true,
    emergencyContactName: true,
    emergencyContactPhone: true,
    emergencyContactRelation: true,
    mobilityLevel: true,
    mandatoryEventIds: true,
    optionalEventIds: true,
  })
  .extend({
    // Route-boundary coercion (the `anchorCreateInput` precedent in trips.routes.ts): JSON
    // cannot carry a JS Date, so the Drizzle contract's strict `z.date()` is unsatisfiable over
    // HTTP. `.nullable()` wraps the coercion so an explicit `null` — how the tracker clears a
    // time — short-circuits instead of coercing to the epoch. A non-date still 400s.
    arrivalDatetime: z.coerce.date().nullable().optional(),
    departureDatetime: z.coerce.date().nullable().optional(),
  })
  .partial();

/**
 * §19 ALLOWLIST for POST /api/trips/:tripId/participants (ledger `2026-09-04-plan-islands`).
 *
 * The live CREATE rail (the `server/routes.ts` copy, which registers first and SHADOWS the
 * `trips.routes.ts` twin) parsed `insertTripParticipantSchema.omit({ userId: true })` — a
 * DENYLIST. That closed the one hole its author knew about (`userId`, the L20 authorization
 * grant) and left every other column reachable, money included: `amountOwed`, `amountPaid`,
 * `paymentStatus`, `paymentMethod`. §19 states why a denylist is the wrong shape here — "a
 * privileged column is client-settable BY DEFAULT under a denylist schema, and nobody edits an
 * omit list for a column that did not exist when it was written" — and the traveling-party UI
 * this lane adds is the first screen that writes this rail at all, so it lands on the allowlist.
 *
 * IT IS DERIVED FROM THE PATCH ALLOWLIST, NOT RESTATED BESIDE IT. A second literal field list
 * would be the derivation-drift class §18 rule 1 names: the day a field moves lanes, create and
 * update would start disagreeing about who may set it. So the shared body is exactly
 * `tripParticipantPatchSchema` (its `.pick()` + the two route-boundary date coercions), and this
 * schema adds only the two things a CREATE needs and an UPDATE does not:
 *
 *   - `name` — NOT NULL on the row and the only thing a participant must have. Its constraint
 *     comes from `insertTripParticipantSchema.shape.name` (the Drizzle contract), never a
 *     re-stated `z.string().max(200)`, which would be a second authority for the column.
 *   - `tripId` — linkage. It is in the schema so the parse can carry it, but the route STAMPS it
 *     from `req.params` AFTER spreading the body, so a body value can never win (§14). The trip
 *     is separately ownership-checked before the parse.
 *
 * Everything the patch allowlist deliberately refuses is refused here for the same reasons, and
 * the money columns are the ones that matter most on a birth rail: `amountOwed`/`amountPaid`/
 * `paymentStatus` are DERIVED by `POST /api/participants/:id/payment` from the stored row, and a
 * participant who is born already owing $0 — or already "paid" — contradicts that derivation
 * before any payment rail ever runs. `status`/`invitedAt` stay server-stamped
 * (`createParticipant` writes `invitedAt`; the column default supplies `invited`).
 *
 * Exported so the negative test asserts against the REAL artifact, not a copy of it.
 */
export const tripParticipantCreateSchema = tripParticipantPatchSchema.extend({
  name: insertTripParticipantSchema.shape.name,
  tripId: insertTripParticipantSchema.shape.tripId,
});

router.patch("/api/participants/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await coordinationService.getParticipant(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Participant not found" });
      }
      // OWNER-only, deliberately WITHOUT the §12 advisor branch: the participant row carries
      // dietary/accessibility/phone/emergency-contact PII, and the live bulk-invite rail records
      // the standing ruling as "L20 tier 4 — participant PII is OWNER-only, never an assigned
      // expert". `verifyTripOwnership` resolves the trip from the STORED row, never from the URL.
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const updates = tripParticipantPatchSchema.parse(req.body);
      const participant = await coordinationService.updateParticipant(req.params.id, updates);
      res.json(participant);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(error));
      }
      res.status(500).json({ message: "Failed to update participant" });
    }
  });


router.patch("/api/participants/:id/rsvp", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await coordinationService.getParticipant(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Participant not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const { status, notes } = req.body;
      const participant = await coordinationService.updateRSVP(req.params.id, status, notes);
      res.json(participant);
    } catch (error) {
      res.status(500).json({ message: "Failed to update RSVP" });
    }
  });


router.post("/api/participants/:id/payment", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await coordinationService.getParticipant(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Participant not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const { amount, method, notes } = req.body;
      const participant = await coordinationService.updatePayment(req.params.id, amount, method, notes);
      res.json(participant);
    } catch (error) {
      res.status(500).json({ message: "Failed to record payment" });
    }
  });


router.delete("/api/participants/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await coordinationService.getParticipant(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Participant not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      await coordinationService.deleteParticipant(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete participant" });
    }
  });


router.post("/api/budget/convert-currency", isAuthenticated, async (req, res) => {
    try {
      const { amount, fromCurrency, toCurrency } = req.body;
      const conversion = await budgetService.convertCurrency(amount, fromCurrency, toCurrency);
      res.json(conversion);
    } catch (error) {
      if (error instanceof BudgetValidationError) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to convert currency" });
    }
  });


router.post("/api/budget/calculate-tip", isAuthenticated, async (req, res) => {
    try {
      const { amount, countryCode, serviceType } = req.body;
      const tip = budgetService.calculateTip(amount, countryCode, serviceType);
      res.json(tip);
    } catch (error) {
      res.status(500).json({ message: "Failed to calculate tip" });
    }
  });


router.patch("/api/transactions/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await budgetService.getTransaction(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Transaction not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const transaction = await budgetService.updateTransaction(req.params.id, req.body);
      res.json(transaction);
    } catch (error) {
      res.status(500).json({ message: "Failed to update transaction" });
    }
  });


router.delete("/api/transactions/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await budgetService.getTransaction(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Transaction not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      await budgetService.deleteTransaction(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete transaction" });
    }
  });

  // --- Itinerary Intelligence Routes ---
  // Authoritative GET: requires trip ownership or expert assignment; returns items grouped by day

router.patch("/api/emergency-contacts/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await emergencyService.getContact(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Emergency contact not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const contact = await emergencyService.updateContact(req.params.id, req.body);
      res.json(contact);
    } catch (error) {
      res.status(500).json({ message: "Failed to update emergency contact" });
    }
  });


router.delete("/api/emergency-contacts/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await emergencyService.getContact(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Emergency contact not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      await emergencyService.deleteContact(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete emergency contact" });
    }
  });


router.post("/api/alerts/:id/acknowledge", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await emergencyService.getAlert(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Alert not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const alert = await emergencyService.acknowledgeAlert(req.params.id, userId);
      res.json(alert);
    } catch (error) {
      res.status(500).json({ message: "Failed to acknowledge alert" });
    }
  });


router.post("/api/alerts/:id/dismiss", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await emergencyService.getAlert(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Alert not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const alert = await emergencyService.dismissAlert(req.params.id);
      res.json(alert);
    } catch (error) {
      res.status(500).json({ message: "Failed to dismiss alert" });
    }
  });


router.get("/api/emergency/numbers/:countryCode", async (req, res) => {
    try {
      const numbers = emergencyService.getEmergencyNumbers(req.params.countryCode);
      res.json(numbers);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch emergency numbers" });
    }
  });


router.get("/api/emergency/embassy/:countryCode", async (req, res) => {
    try {
      const embassy = emergencyService.getEmbassyInfo(req.params.countryCode);
      res.json(embassy);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch embassy info" });
    }
  });


router.get("/api/emergency/rebooking-options/:itemType", isAuthenticated, async (req, res) => {
    try {
      const tripId = req.query.tripId as string;
      const options = await emergencyService.getRebookingOptions(tripId, req.params.itemType);
      res.json(options);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch rebooking options" });
    }
  });

  // ============ SPONTANEOUS ACTIVITIES & LIVE INTEL ENGINE ============
  
  // GET /api/spontaneous/opportunities - Get spontaneous opportunities based on location

router.get("/api/spontaneous/opportunities", async (req, res) => {
    try {
      const schema = z.object({
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional(),
        city: z.string().optional(),
        radius: z.coerce.number().min(1).max(100).default(10),
        limit: z.coerce.number().min(1).max(50).default(20),
        types: z.string().optional(), // comma-separated types
        categories: z.string().optional(), // comma-separated categories
        maxPrice: z.coerce.number().optional(),
        timeWindow: z.enum(["tonight", "tomorrow", "weekend", "week", "surprise_me"]).optional(),
      });
      
      const params = schema.parse(req.query);
      const userId = getUserId(req)!;
      
      const opportunities = await opportunityEngineService.getOpportunities(userId, {
        lat: params.lat,
        lng: params.lng,
        city: params.city,
        radius: params.radius,
        limit: params.limit,
        types: params.types?.split(","),
        categories: params.categories?.split(","),
        maxPrice: params.maxPrice,
        timeWindow: params.timeWindow,
      });
      
      res.json({
        opportunities,
        total: opportunities.length,
        refreshedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error fetching spontaneous opportunities:", error);
      res.status(500).json({ message: "Failed to fetch opportunities" });
    }
  });

  // GET /api/spontaneous/preferences - Get user spontaneity preferences

router.get("/api/spontaneous/preferences", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const preferences = await opportunityEngineService.getUserPreferences(userId);
      res.json(preferences || {});
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch preferences" });
    }
  });

  // POST /api/spontaneous/preferences - Save user spontaneity preferences

router.post("/api/spontaneous/preferences", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      const schema = z.object({
        spontaneityLevel: z.number().min(0).max(100).optional(),
        notificationRadius: z.number().min(1).max(100).optional(),
        preferredCities: z.array(z.string()).optional(),
        preferredCategories: z.array(z.string()).optional(),
        blacklistedTypes: z.array(z.string()).optional(),
        priceSensitivity: z.number().min(0).max(100).optional(),
        maxBudgetPerActivity: z.number().optional(),
        timeWindows: z.array(z.object({
          day: z.enum(["weekday", "weekend", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]),
          hours: z.array(z.string()),
        })).optional(),
        enableNotifications: z.boolean().optional(),
      });
      
      const preferences = schema.parse(req.body);
      const saved = await opportunityEngineService.saveUserPreferences(userId, {
        ...preferences,
        maxBudgetPerActivity: preferences.maxBudgetPerActivity?.toString(),
      });
      
      res.json(saved);
    } catch (error) {
      console.error("Error saving spontaneous preferences:", error);
      res.status(500).json({ message: "Failed to save preferences" });
    }
  });

  // POST /api/spontaneous/:id/book - Book a spontaneous opportunity

router.post("/api/spontaneous/:id/book", isAuthenticated, requireVerifiedEmail("booking"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const opportunityId = req.params.id;
      
      const result = await opportunityEngineService.bookOpportunity(userId, opportunityId);
      
      if (result.success) {
        res.json(result);
      } else {
        res.status(404).json(result);
      }
    } catch (error) {
      res.status(500).json({ message: "Failed to process booking" });
    }
  });

  // GET /api/spontaneous/quick-search/:window - Quick search for opportunities

router.get("/api/spontaneous/quick-search/:window", async (req, res) => {
    try {
      const window = req.params.window as "tonight" | "tomorrow" | "weekend" | "surprise_me";
      const city = req.query.city as string | undefined;
      const lat = req.query.lat ? parseFloat(req.query.lat as string) : undefined;
      const lng = req.query.lng ? parseFloat(req.query.lng as string) : undefined;
      
      const userId = getUserId(req)!;
      
      const opportunities = await opportunityEngineService.getOpportunities(userId, {
        lat,
        lng,
        city,
        timeWindow: window,
        limit: 12,
      });
      
      res.json({
        // §16: the Book action goes through the tracked /api/spontaneous/:id/book rail, which
        // re-resolves the redirect server-side by id — the client never needs the affiliate URL.
        opportunities: opportunities.map(({ affiliateUrl: _url, ...rest }: any) => rest),
        timeWindow: window,
        total: opportunities.length,
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch opportunities" });
    }
  });

  // === Affiliate Booking Requests ===


// §16 CLOSED (server-derivation rewrite): the rail no longer accepts an affiliate URL from the
// client at all — req.body.affiliateUrl is deliberately never read (§14 posture: client-supplied
// data must not steer the transaction the booking agent performs; a forged URL is simply ignored).
// The caller passes exactly ONE booking reference and the server re-derives the partner URL itself:
//   • bookingToken       — opaque token minted by the affiliate-url vault when a live catalog feed
//                          response was served (TP /api/catalog/*, catalog search family,
//                          TravelPulse booking options). Resolution is entirely server-side.
//   • affiliateProductId — affiliate_products registry row: URL comes from the DB row
//                          (approved-partner-gated, same posture as /api/content/affiliate-redirect).
//   • transportOptionId  — transport_booking_options row: URL comes from the DB row
//                          (affiliate/deep_link options only — platform options have their own rail).
//   • partnerRoute       — { partner: "12go" | "fever", origin?, destination? }: the server BUILDS
//                          the partner deep link itself, so the affiliate/campaign id lives
//                          server-side only.
// itemName/partnerName prefer the server-resolved values; body values are display-only fallbacks.
router.post("/api/affiliate-booking-requests", isAuthenticated, async (req, res) => {
    try {
      // Session shape is {claims:{sub,...}} for BOTH email and OIDC auth — a bare `.id` read
      // is undefined and violated the users FK (audit P0). Same pattern as every live handler.
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const { itemName, itemDescription, partnerName, partnerCategory, travelDate, travelers, userNotes,
              bookingToken, affiliateProductId, transportOptionId, partnerRoute, tripId: rawTripId } = req.body;

      // A trip link is optional for discover/non-trip surfaces, but when a caller supplies one it
      // must refer to a trip they can actually access. Keep the owner check as a compatibility
      // fallback for older trips that predate their owner collaborator row; getTripRole covers
      // explicit collaborators and assigned experts without trusting a client-supplied ID.
      if (rawTripId !== undefined && rawTripId !== null && typeof rawTripId !== "string") {
        return res.status(400).json({ message: "tripId must be a string" });
      }
      const tripId = typeof rawTripId === "string" && rawTripId.trim() ? rawTripId.trim() : null;
      if (tripId) {
        const ownsTrip = await verifyTripOwnership(tripId, userId);
        const hasTripAccess = ownsTrip || !!(await getTripRole(tripId, userId));
        if (!hasTripAccess) {
          return res.status(403).json({ message: "Not authorized to attach this booking request to that trip" });
        }
      }

      let resolved: { url: string; name: string | null; partner: string | null } | null = null;
      if (typeof bookingToken === "string" && bookingToken) {
        const { resolveBookingToken } = await import("../services/affiliate-url-vault.service");
        const entry = await resolveBookingToken(bookingToken);
        if (entry) resolved = { url: entry.url, name: entry.name, partner: entry.provider };
      } else if (typeof affiliateProductId === "string" && affiliateProductId) {
        // §18 rule 1: this resolution is shared with the concierge hand-off
        // (`server/services/concierge-handoff.service.ts`) through the ONE implementation in
        // `affiliate-product-resolution.service.ts`. `partner: null` is kept here deliberately —
        // this route's existing fallback chain (`resolved.partner || partnerName || "Partner"`)
        // is unchanged; the shared resolver's richer `partnerName` is a hand-off-only need.
        const { resolveAffiliateProductBookingReference } = await import(
          "../services/affiliate-product-resolution.service"
        );
        const ref = await resolveAffiliateProductBookingReference(affiliateProductId);
        if (ref) resolved = { url: ref.url, name: ref.name, partner: null };
      } else if (typeof transportOptionId === "string" && transportOptionId) {
        const option = await storage.getTransportBookingOptionById(transportOptionId);
        if (option && option.externalUrl && (option.bookingType === "affiliate" || option.bookingType === "deep_link")) {
          resolved = { url: option.externalUrl, name: option.title ?? null, partner: option.source ?? null };
        }
      } else if (partnerRoute && typeof partnerRoute === "object" && partnerRoute.partner === "12go") {
        const { affiliateService } = await import("../services/affiliate.service");
        resolved = {
          url: affiliateService.buildTwelveGoDeepLink({
            origin: typeof partnerRoute.origin === "string" ? partnerRoute.origin.slice(0, 100) : undefined,
            destination: typeof partnerRoute.destination === "string" ? partnerRoute.destination.slice(0, 100) : undefined,
          }),
          name: null,
          partner: "12Go",
        };
      } else if (partnerRoute && typeof partnerRoute === "object" && partnerRoute.partner === "fever") {
        // Same server-side construction posture as 12Go: the Impact campaign id never
        // lives in client code (§16).
        const { affiliateService } = await import("../services/affiliate.service");
        resolved = {
          url: affiliateService.buildFeverDeepLink(),
          name: null,
          partner: "Fever",
        };
      } else {
        return res.status(400).json({
          message: "A booking reference is required (bookingToken, affiliateProductId, transportOptionId, or partnerRoute)",
        });
      }
      if (!resolved) {
        return res.status(404).json({ message: "This item is no longer available to book — try refreshing the list" });
      }

      const finalItemName = (resolved.name || (typeof itemName === "string" ? itemName : "") || "Partner booking").slice(0, 255);
      const finalPartnerName = (resolved.partner || (typeof partnerName === "string" ? partnerName : "") || "Partner").slice(0, 100);

      // AUTO-ASSIGNMENT IS RETIRED — A REQUEST IS CLAIMED FROM THE POOL (CLAUDE.md Locked
      // Decision 44's reserved question, ruled by ledger `2026-09-08-assignment-is-claimed`,
      // executed by `2026-09-15-booking-agent-claim`). What stood here stamped
      // `getExpertUserIds(10)[0]` — the first `role='expert'` row the table happened to return, no
      // category, no city, no load, no availability — onto every request. That created an OWNER WHO
      // NEVER AGREED TO THE WORK and hid the request from everyone else, which is the real defect.
      // NO ASSIGNEE IS STAMPED AT CREATE. The row is born unclaimed and lands in the pooled queue
      // the expert inbox already reads (`getAffiliateBookingRequestsByExpert` returns
      // `expert_id = me OR expert_id IS NULL`), where it is CLAIMED through the ONE claim rail
      // below (`POST /api/affiliate-booking-requests/:id/claim`). Nothing is notified to a person
      // as its owner, because there is no owner yet.
      // §13: `status` is UNCHANGED — the birth state stays the legacy `pending` this rail has
      // always written, which the ONE reader (`client/src/lib/booking-agent-status.ts`) already
      // maps to `received`. Re-pointing it at the ruled value is a vocabulary move LD 44 (e)
      // phase 0 deliberately did not make, and this lane does not make it either. `assigned` is
      // simply never written at create any more, and rows already carrying it keep it (NO BACKFILL
      // — a row that was assigned was assigned).
      const expertId: string | null = null;
      const status = "pending";

      // MONEY_MAP F-5 (LIVE — ledger `2026-09-05-affiliate-subid-live`): attribution is per
      // REQUEST, so this row's id is stamped into the partner's own attribution parameter through
      // the ONE builder. Pre-generate the id so the token is baked into affiliateUrl BEFORE the
      // row is written once — never patched after. A partner whose link carries no attribution
      // parameter gets the URL back byte-identical and says so (§13, never a fake parameter).
      const bookingRequestId = crypto.randomUUID();
      const attribution = buildAttributedAffiliateUrl({
        affiliateUrl: resolved.url,
        requestId: bookingRequestId,
      });
      const affiliateUrlToStore = attribution.url;

      const record = await storage.createAffiliateBookingRequest({
        id: bookingRequestId,
        userId, expertId, tripId,
        itemName: finalItemName,
        itemDescription: typeof itemDescription === "string" ? itemDescription.slice(0, 2000) : null,
        partnerName: finalPartnerName,
        partnerCategory: typeof partnerCategory === "string" ? partnerCategory.slice(0, 50) : null,
        affiliateUrl: affiliateUrlToStore,
        travelDate: typeof travelDate === "string" ? travelDate : null,
        travelers: Number.isInteger(travelers) && travelers > 0 ? travelers : 1,
        userNotes: typeof userNotes === "string" ? userNotes.slice(0, 2000) : null,
        expertNotes: null, confirmationRef: null, price: null,
        status,
      } as any);
      // Never return affiliateUrl to client
      const { affiliateUrl: _url, ...safe } = record;
      return res.json(safe);
    } catch (err: any) {
      console.error("[AffiliateBooking] create error:", err);
      return res.status(500).json({ message: "Failed to create booking request" });
    }
  });

// §16 catalog variant of the rail above, for surfaces that deliberately hold NO affiliate URL
// (the Workstation Transport drawer strips bookingUrl/affiliateUrl at its query layer). The
// client sends only a catalog reference — {provider, itemId, destination} — and the SERVER
// re-resolves the item from the same catalog feed and attaches its affiliateUrl itself, so the
// URL never exists client-side while the booking agent still gets a real link to book through.
// affiliate_url stays NOT NULL; item name/description/price come from the server-resolved
// catalog row, never from the body.
router.post("/api/affiliate-booking-requests/from-catalog", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const { provider, itemId, destination, origin, travelDate, travelers, userNotes } = req.body;
      if (!provider || !itemId) {
        return res.status(400).json({ message: "provider and itemId are required" });
      }
      // Allow-list of catalog resolvers — extend here when sibling transport feeds
      // (/api/catalog/bus, /airport-transfers) gain a book-via-agent action.
      let resolved: { title: string; description: string | null; affiliateUrl: string; partnerName: string; partnerCategory: string } | undefined;
      if (provider === "omio") {
        const { searchOmioRoutes } = await import("../services/travelpayouts/omio.service");
        const items = await searchOmioRoutes({
          origin: typeof origin === "string" ? origin : undefined,
          destination: typeof destination === "string" ? destination : undefined,
          limit: 50,
        });
        const item = items.find((i: any) => i.id === itemId);
        if (item?.affiliateUrl) {
          resolved = {
            title: item.title,
            description: item.description ?? null,
            affiliateUrl: item.affiliateUrl,
            partnerName: "Omio",
            partnerCategory: "ground-transport",
          };
        }
      } else {
        return res.status(400).json({ message: "Unknown catalog provider" });
      }
      if (!resolved) {
        return res.status(404).json({ message: "This route is no longer available in the catalog — try refreshing the list" });
      }
      // Same retirement as the rail above, for the same reason and by the same ruling
      // (`2026-09-08-assignment-is-claimed`): no assignee is stamped at create, the row is born
      // unclaimed into the pooled queue, and the claim rail below is its ONE assignee author. See
      // the full note on the sibling create path — a second copy of the reasoning is the drift
      // §18 rule 1 names.
      const expertId: string | null = null;
      const status = "pending";

      // MONEY_MAP F-5 (LIVE — ledger `2026-09-05-affiliate-subid-live`): stamp the booking-request
      // id onto the outbound link's attribution parameter so the partner's commission report echoes
      // it back and the reconciliation matcher can adopt a REAL amount on an exact match instead of
      // ever estimating one. Pre-generate the id (rather than reading it back post-insert) so the
      // token can be baked into affiliateUrl BEFORE it is stored — the record is written once,
      // never patched. Same ONE builder as the rail above; a partner with no attribution parameter
      // gets the URL unchanged and the return shape says so (§13).
      const bookingRequestId = crypto.randomUUID();
      const attribution = buildAttributedAffiliateUrl({
        affiliateUrl: resolved.affiliateUrl,
        requestId: bookingRequestId,
      });
      const affiliateUrlToStore = attribution.url;

      const record = await storage.createAffiliateBookingRequest({
        id: bookingRequestId,
        userId, expertId,
        itemName: resolved.title, itemDescription: resolved.description,
        partnerName: resolved.partnerName, partnerCategory: resolved.partnerCategory,
        affiliateUrl: affiliateUrlToStore,
        travelDate: typeof travelDate === "string" ? travelDate : null,
        travelers: Number.isInteger(travelers) && travelers > 0 ? travelers : 1,
        userNotes: typeof userNotes === "string" ? userNotes.slice(0, 2000) : null,
        expertNotes: null, confirmationRef: null, price: null,
        status,
      } as any);
      // Never return affiliateUrl to client
      const { affiliateUrl: _url2, ...safe } = record;
      return res.json(safe);
    } catch (err: any) {
      console.error("[AffiliateBooking] from-catalog create error:", err);
      return res.status(500).json({ message: "Failed to create booking request" });
    }
  });


router.get("/api/affiliate-booking-requests/user", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const tripId = typeof req.query.tripId === "string" && req.query.tripId.trim()
        ? req.query.tripId.trim()
        : undefined;
      const records = await storage.getAffiliateBookingRequestsByUser(userId, tripId);
      return res.json(records);
    } catch (err: any) {
      console.error("[AffiliateBooking] user list error:", err);
      return res.status(500).json({ message: "Failed to fetch booking requests" });
    }
  });


router.get("/api/affiliate-booking-requests/expert", isAuthenticated, async (req, res) => {
    try {
      // Audit P0: session objects carry {claims:{sub}} — top-level .id/.role are undefined on
      // every auth shape, so this handler 403'd all real experts. Id from the session pattern,
      // role from the DB (§2 posture — never the session's possibly-stale/absent role string).
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const dbUser = await storage.getUser(userId);
      if (!dbUser || (!isExpertRole(dbUser.role ?? "") && !isAdminRole(dbUser.role))) {
        return res.status(403).json({ message: "Expert role required" });
      }
      const tripId = typeof req.query.tripId === "string" && req.query.tripId.trim()
        ? req.query.tripId.trim()
        : undefined;
      const records = await storage.getAffiliateBookingRequestsByExpert(userId, tripId);
      return res.json(records);
    } catch (err: any) {
      console.error("[AffiliateBooking] expert list error:", err);
      return res.status(500).json({ message: "Failed to fetch booking requests" });
    }
  });



// §16 + MONEY_MAP F-5 (LIVE — ledger `2026-09-05-affiliate-subid-live`): THE TRACKED OPEN.
//
// The partner URL never reaches a client. Both list readers strip `affiliate_url` and both create
// rails strip it from their response, so the ONE way anybody opens a partner link for an
// `affiliate_booking_requests` row is this route: it resolves the URL server-side, runs it through
// the ONE attribution builder, records an `affiliate_clicks` row carrying `booking_request_id`,
// and 302s. Nothing is returned in a response body.
//
// WHO MAY OPEN IT — two audiences, one route:
//   • the booking AGENT: an expert or admin, the same pooled-queue authorization the PATCH and the
//     expert list use (this rail has never had per-row expertId ownership).
//   • the TRAVELER whose request it is (`row.userId === session`), the traveler-facing tracked
//     open. §14: the identity comes from the SESSION, never from the body or the query string.
// Anyone else gets a 403 and no URL.
//
// The builder is IDEMPOTENT, which is why the open re-runs it rather than trusting the stored
// string: a row created before this lane (or one whose partner link carried no attribution
// parameter at create time) is attributed here on the way out, and a row created after it is
// rewritten to the identical value. The stored row is deliberately NOT patched — it is written
// once at create.
//
// §14/§15: no amount, no rate, no identity and no money movement is decided here. This is
// attribution and click tracking only.
router.get("/api/affiliate-booking-requests/:id/open", isAuthenticated, async (req, res) => {
    try {
      const sessionUserId = getUserId(req)!;
      if (!sessionUserId) return res.status(401).json({ message: "Unauthorized" });
      const { id } = req.params;
      const row = await storage.getAffiliateBookingRequestById(id);
      if (!row) return res.status(404).json({ message: "Request not found" });

      const isOwner = row.userId === sessionUserId;
      let openedBy: "user" | "expert" = "user";
      if (!isOwner) {
        const dbUser = await storage.getUser(sessionUserId);
        const isAgent = !!dbUser && (isExpertRole(dbUser.role ?? "") || isAdminRole(dbUser.role));
        if (!isAgent) {
          return res.status(403).json({ message: "Not authorized to open this booking link" });
        }
        // Phase 3 batch 2: the same standing the write rail uses. Any agent could open ANY
        // request's partner link, including one another agent holds. The holder and an admin
        // may; an unclaimed (pooled) request stays open to every agent; another agent's request
        // is one 404 (Locked Decision 40 — "not yours" and "no such thing" are the same answer).
        const standing = bookingRequestWriteStanding({
          actorUserId: sessionUserId,
          actorIsAdmin: isAdminRole(dbUser!.role),
          holderUserId: row.expertId ?? null,
        });
        if (standing === "not_yours") return res.status(404).json({ message: "Request not found" });
        openedBy = "expert";
      }

      if (!row.affiliateUrl) {
        // §13: an absent link is said out loud, never papered over with a partner homepage.
        return res.status(404).json({ message: "This request has no partner link to open" });
      }

      // Pre-generate the click id so the ONE builder sees the same attribution decision the click
      // row records. The click id is deliberately NOT written into the URL — the partner report
      // echoes exactly one attribution field and the booking-request id is the token the
      // reconciliation matcher keys on (see affiliate-attribution.service.ts).
      const clickId = crypto.randomUUID();
      const attribution = buildAttributedAffiliateUrl({
        affiliateUrl: row.affiliateUrl,
        requestId: row.id,
        clickId,
      });

      try {
        await insertAffiliateClick({
          id: clickId,
          productId: null,
          partnerId: null,
          userId: sessionUserId,
          tripId: row.tripId ?? null,
          bookingRequestId: row.id,
          referrer: req.headers.referer || null,
          userAgent: (req.headers["user-agent"] as string) || null,
          ipAddress: req.ip || null,
          initiatedBy: openedBy,
          agentType: null,
          sessionId: row.partnerName || null,
        });
      } catch (clickErr) {
        // Best-effort ledger write: a tracking failure must not strand the agent mid-booking. The
        // attribution that actually earns the commission rides on the URL itself, which is built
        // above regardless. Logged, never swallowed silently.
        console.error(`[AffiliateBooking] click ledger write failed for ${id} (non-fatal):`, clickErr);
      }

      if (!attribution.attributed) {
        // §13: say why a link went out unattributed — "this partner has no sub_id concept" and
        // "we forgot to stamp it" must not render identically in the logs.
        console.info(
          `[AffiliateBooking] outbound open ${id} not attributed (${attribution.reason}) — partner ${row.partnerName}`,
        );
      }

      // §16: the URL is never in a response BODY. It leaves only as a Location header.
      return res.redirect(302, attribution.url);
    } catch (err: any) {
      console.error("[AffiliateBooking] open error:", err);
      return res.status(500).json({ message: "Failed to open booking link" });
    }
  });


// THE CLAIM — ledger `2026-09-08-assignment-is-claimed`, executed by
// `2026-09-15-booking-agent-claim`. Auto-assignment is retired (see both create rails above): a
// request is born unclaimed into the pooled queue and CLAIMED here by whoever takes it.
//
// §14 — the claimant is `getUserId(req)` and nothing else. The body is parsed against a `.strict()`
// allowlist of NOTHING, so a request naming its own `expertId` is REFUSED, never honoured and never
// silently stripped. The path carries the row id; no identity arrives on the wire.
//
// §15 — the guard is the statement: `UPDATE … SET expert_id = $me WHERE id = $id AND expert_id IS
// NULL`, in `storage.claimAffiliateBookingRequest`, the column's ONE author. Two agents claiming at
// the same instant produce exactly one winner; the loser gets 409 naming the FACT and never the
// holder. The winner's own retry is idempotent (`alreadyYours`) — see the service for why.
//
// A claim writes NO status: `assigned` is a legacy value outside the human-settable allowlist, and
// `researching`/`purchased_by_api` are machine states (LD 44 (e)). Ownership is `expert_id`'s answer.
router.post("/api/affiliate-booking-requests/:id/claim", isAuthenticated, async (req, res) => {
    try {
      const sessionUserId = getUserId(req)!;
      if (!sessionUserId) return res.status(401).json({ message: "Unauthorized" });

      const parsedBody = claimBodySchema.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        // §19: an unknown key is refused rather than stripped — most of all `expertId`, which is
        // the one field this rail must never take from a caller.
        return res.status(400).json({
          message: "A claim takes no fields — the claimant is the signed-in booking agent",
        });
      }

      const outcome = await claimBookingRequest({
        requestId: req.params.id,
        actorUserId: sessionUserId,
      });
      if (!outcome.ok) {
        return res
          .status(BOOKING_AGENT_CLAIM_STATUS[outcome.reason])
          .json({ message: BOOKING_AGENT_CLAIM_MESSAGE[outcome.reason], reason: outcome.reason });
      }

      // §16: the partner URL never leaves in a response body — same strip as every other rail here.
      const { affiliateUrl: _claimedUrl, ...safe } = outcome.row;
      return res.json({ ...safe, alreadyYours: outcome.alreadyYours });
    } catch (err: any) {
      console.error("[AffiliateBooking] claim error:", err);
      return res.status(500).json({ message: "Failed to claim booking request" });
    }
  });


// Map a booking's travelDate onto a 1-based trip day: (travelDate − trip.start) + 1,
// clamped to the trip's [start, end] range. Falls back to day 1 when travelDate is
// absent/unparseable or the trip has no start date.
function deriveItineraryDayNumber(
  travelDate: string | null | undefined,
  trip: { startDate?: string | null; endDate?: string | null } | undefined | null,
): number {
  if (!travelDate || !trip?.startDate) return 1;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const start = Date.parse(`${trip.startDate}T00:00:00Z`);
  const travel = Date.parse(`${travelDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(travel)) return 1;
  let day = Math.floor((travel - start) / DAY_MS) + 1;
  if (day < 1) day = 1;
  if (trip.endDate) {
    const end = Date.parse(`${trip.endDate}T00:00:00Z`);
    if (!Number.isNaN(end)) {
      const maxDay = Math.floor((end - start) / DAY_MS) + 1;
      if (maxDay >= 1 && day > maxDay) day = maxDay;
    }
  }
  return day;
}

router.patch("/api/affiliate-booking-requests/:id", isAuthenticated, async (req, res) => {
    try {
      // Audit P0: same session-shape fix as the expert list above — id from claims, role from DB.
      const sessionUserId = getUserId(req)!;
      if (!sessionUserId) return res.status(401).json({ message: "Unauthorized" });
      const dbUser = await storage.getUser(sessionUserId);
      if (!dbUser || (!isExpertRole(dbUser.role ?? "") && !isAdminRole(dbUser.role))) {
        return res.status(403).json({ message: "Expert role required" });
      }
      const { id } = req.params;
      // tripId is intentionally NOT in this blind-allow list — it is only attached
      // after the cross-trip guard below passes (Phase 2.3). Never blindly trust it.
      //
      // `expertId` IS NO LONGER HERE (ledger `2026-09-08-assignment-is-claimed`, executed by
      // `2026-09-15-booking-agent-claim`). It used to ride this list with a `"self"` sentinel, which
      // meant two things at once: any caller could PATCH an ARBITRARY user id onto the row (an
      // identity taken from the body — the §14 class), and the write was a plain UPDATE, so two
      // agents claiming the same request both "succeeded" and the second silently took it from the
      // first (§15: a write with no conditional is not a claim). Assignment now has ONE rail —
      // `POST /api/affiliate-booking-requests/:id/claim` above — and `storage` strips the field a
      // second time, so an internal caller cannot reach it either.
      // `price` LEFT this list (Phase 3 batch 2, §14): it was a hand-typed figure that became the
      // purchase's `affiliate_earnings.bookingAmount` — an amount taken from the request body into a
      // money record. The row keeps the price the server set when the request was created; what the
      // partner actually charged arrives with the partner's own report (the reconciliation matcher).
      // No client sent it.
      const allowed = ["status", "expertNotes", "confirmationRef"] as const;
      const data: any = {};
      for (const key of allowed) {
        if (req.body[key] !== undefined) data[key] = req.body[key];
      }

      // LD 44 (e) phase 0 (ledger `2026-09-08-agent-phase-zero`): the status VALUE SET is
      // app-enforced — there is no DB CHECK and no migration (the publish-trap posture) — and this
      // is the one human write rail, so it is where the allowlist lives. `researching` and
      // `purchased_by_api` are SERVER-WRITTEN ONLY: a human may not type themselves into a machine
      // state. The allowlist and its refusal wording are the SHARED ones
      // (`shared/booking-agent-vocabulary.ts`), never restated here (§18 rule 1). A status the
      // caller did not send is untouched — this refuses a bad value, it never invents one.
      //
      // D-10 (ledger `2026-09-15-d10-confirmed-needs-partner-evidence`): `confirmed` LEFT that
      // allowlist, so this same line is now what refuses it — a body carrying `status:'confirmed'`
      // gets a 400 naming the rule, whoever sends it. The ONE writer of `confirmed` is the sub_id
      // reconciliation matcher, on the partner's own reported conversion
      // (`server/services/affiliate-booking-confirmation.service.ts`).
      if (data.status !== undefined && !isHumanSettableBookingAgentStatus(data.status)) {
        return res.status(400).json({ message: bookingAgentStatusRefusal(data.status) });
      }

      const prior = await storage.getAffiliateBookingRequestById(id);
      if (!prior) return res.status(404).json({ message: "Request not found" });

      // ONLY THE REQUEST'S CLAIMANT MAY WRITE IT (board task #1678, ledger
      // `2026-09-23-phase1-security`). This rail checked the caller's ROLE and nothing else, so any
      // expert could change another agent's request — its status, notes, price and confirmation.
      // The standing is decided once (`bookingRequestWriteStanding`): the holder and an admin write;
      // an UNCLAIMED request is claimed first through the ONE claim author (the Workstation lists
      // unclaimed trip requests and records a purchase in one press, so the first write IS the
      // claim), and a request another agent holds is one 404 — "not yours" and "no such thing" are
      // the same sentence (Locked Decision 40), and the pooled list never showed it to this caller.
      const standing = bookingRequestWriteStanding({
        actorUserId: sessionUserId,
        actorIsAdmin: isAdminRole(dbUser.role),
        holderUserId: prior.expertId ?? null,
      });
      if (standing === "not_yours") return res.status(404).json({ message: "Request not found" });
      if (standing === "unclaimed") {
        const claim = await claimBookingRequest({ requestId: id, actorUserId: sessionUserId });
        if (!claim.ok) {
          return res
            .status(BOOKING_AGENT_CLAIM_STATUS[claim.reason])
            .json({ message: BOOKING_AGENT_CLAIM_MESSAGE[claim.reason] });
        }
      }

      // Phase 2.3 cross-trip guard. Attaching a booking to a Trip + logging it onto
      // that Trip's itinerary is gated on a confirm transition AND BOTH:
      //   (a) the booking belongs to the trip's owner (booking.userId === trip.userId)
      //   (b) the confirming expert is assigned to that trip (trip_expert_advisors row)
      // Fail-closed: if either fails, the booking is still marked confirmed but is
      // NOT attached to / logged onto the trip, and the block is surfaced as an
      // anomaly (durable note + response flag). Never log onto a trip the traveler
      // doesn't own.
      const requestedTripId = typeof req.body.tripId === "string" ? req.body.tripId : null;
      // D-10: the transition that carries the side-effects is now the PURCHASE, not a confirmation.
      // A human press records that a named actor bought the thing (`purchased_by_human` /
      // `purchased_by_traveler`, LD 44 (e)); the partner's later report is what makes the row read
      // as confirmed, and it arrives through the matcher with no session and no side-effects.
      //
      // WHY THE SIDE-EFFECTS MOVED WITH IT rather than staying on `confirmed`: the affiliate
      // earning row written below IS the internal row the reconciliation matcher adopts the
      // partner's reported commission onto. If it were only written at `confirmed`, the matcher
      // would have nothing to match and `confirmed` could never be reached — the rail would
      // deadlock. The trip attachment moved for a second, independent reason: its guard needs a
      // SESSION actor (the confirming expert must be assigned to the trip), which the matcher does
      // not have and must never fabricate.
      const purchaseStatus = isHumanPurchaseBookingAgentStatus(data.status) ? data.status : null;
      const isRecordingPurchase = purchaseStatus !== null;
      let trip: Awaited<ReturnType<typeof storage.getTrip>> | undefined;
      let attachmentBlocked = false;
      let attachmentReason: string | null = null;

      if (requestedTripId && isRecordingPurchase) {
        trip = await storage.getTrip(requestedTripId);
        const ownerOk = !!trip && !!prior.userId && prior.userId === trip.userId;
        const assignedOk = await storage.isExpertAssignedToTrip(requestedTripId, sessionUserId);
        if (ownerOk && assignedOk) {
          data.tripId = requestedTripId; // attachment granted
        } else {
          attachmentBlocked = true;
          attachmentReason = !trip
            ? "trip_not_found"
            : !ownerOk
              ? "booking_not_owned_by_trip_traveler"
              : "expert_not_assigned_to_trip";
          // Durable, non-destructive anomaly note the expert/admin can see.
          const marker = `[ATTACHMENT BLOCKED] ${attachmentReason} — purchase recorded without linking to trip ${requestedTripId} @ ${new Date().toISOString()}`;
          const baseNotes = data.expertNotes ?? prior.expertNotes ?? "";
          data.expertNotes = baseNotes ? `${baseNotes}\n${marker}` : marker;
        }
      }

      // R4/F7 (§15): the purchase transition is claimed atomically so a duplicate/concurrent PATCH
      // can't double-fire its side-effects (itinerary logging + affiliate earning). Every OTHER
      // field update (notes, price edits after the fact, non-purchase status changes) keeps using
      // the plain update — only the transition needs the atomic guard. The from-list lives in the
      // shared vocabulary and refuses a row already `confirmed` or already purchased (D-10).
      const updated = purchaseStatus
        ? await storage.recordAffiliateBookingPurchase(id, purchaseStatus, data)
        : await storage.updateAffiliateBookingRequest(id, data);
      if (!updated) {
        if (isRecordingPurchase) {
          // Lost the atomic claim race, or the row is already purchased / already confirmed by the
          // partner. Idempotent no-op: return the current row, not a 404/error. It is deliberately
          // NOT called "alreadyConfirmed" — the row may be at `purchased_by_*`, and saying
          // "confirmed" for it would be exactly the claim D-10 exists to stop (§13).
          const current = await storage.getAffiliateBookingRequestById(id);
          if (current) {
            // §16: same strip as the success path below — never publish the partner URL.
            const { affiliateUrl: _currentUrl, ...safeCurrent } = current;
            return res.json({ ...safeCurrent, alreadyRecorded: true });
          }
        }
        return res.status(404).json({ message: "Request not found" });
      }

      // Log onto the canonical Trip/PlanCard only when attachment was granted (first purchase
      // wins — guarded on the atomic transition so a repeat PATCH never duplicates).
      //
      // D-10 (§13): the item lands on the plan because a NAMED ACTOR BOUGHT IT, and it says only
      // that. `status: "booked"` (the `itineraryItemStatusEnum` value for exactly this) replaces
      // the old `"confirmed"`, and `bookingStatus: "pending"` replaces it too — so no surface
      // renders a "Confirmed" tick for a booking the partner has not confirmed. The agent's typed
      // reference still rides along, because it is a real fact.
      //
      // LANE P (design doc §5 S5; ledger `2026-09-19-linked-item-purchase-write`) — REPLACES the
      // D-10 "NAMED LIMITATION" note that used to sit here: it said no column linked an itinerary
      // item back to its booking request. That stopped being true when migration 312
      // (`2026-09-18-concierge-handoff`) added `affiliate_booking_requests.itinerary_item_id`,
      // stamped by `concierge-handoff.service.ts` on every Booking Concierge hand-off. A LINKED
      // request therefore updates that plan item IN PLACE — never a second item beside the one the
      // traveler planned (`server/services/partner-item-write.service.ts` `markLinkedItemBooked`;
      // never writes `routing_status`/`booking_id`/`origin` — LD 44). An UNLINKED request (no plan
      // item named — every traveler-initiated request today; LD 44's `origin` question for a
      // partner-purchased item stays OPEN, not decided here) keeps today's create, byte-for-byte —
      // wiring a link onto that path is Lane 5 (design doc §9), not this lane.
      if (updated.tripId && isRecordingPurchase) {
        if (updated.itineraryItemId) {
          await markLinkedItemBooked(updated.id, { confirmationRef: updated.confirmationRef ?? null });
        } else {
          await storage.createItineraryItem({
            tripId: updated.tripId,
            title: updated.itemName,
            description: updated.itemDescription ?? `Booked via ${updated.partnerName}`,
            itemType: "activity",
            status: "booked",
            dayNumber: deriveItineraryDayNumber(updated.travelDate, trip),
            scheduledDate: updated.travelDate ?? null,
            bookingReference: updated.confirmationRef ?? null,
            bookingStatus: "pending",
            confirmationNumber: updated.confirmationRef ?? null,
            estimatedCost: updated.price ?? null,
            actualCost: updated.price ?? null,
            suggestedBy: "expert",
            // D2: purchased by the assigned booking agent/expert (isExpertAssignedToTrip-gated
            // above) on the traveler's behalf — provenance is the expert.
            origin: "expert",
          } as any);
        }

        // Mid-trip purchase auto-versions the Trip Card (ledger 2026-08-31-mid-trip-purchase-versions):
        // a completed booking that adds a NEW item to a FINALIZED trip creates v+1 — the traveler
        // buying is the acceptance, exactly like accepting a suggestion (reFinalizeIfCurrentlyFinal).
        // Without this, a service bought mid-trip via Explore → Book now is paid for but absent from
        // the frozen Trip Card until a manual re-final. A booking STATUS change on an existing item is
        // NOT a new item — it never reaches this branch (cart checkout promotes via markItemPurchased
        // and creates no item), and even if re-finalized the fingerprint excludes booking status
        // (Phase 1), so status-only changes stay a live overlay and never fork a version. Best-effort,
        // non-fatal — the booking is the money truth; the version bump is a render convenience.
        try {
          const finalActor = (await storage.getTrip(updated.tripId))?.userId ?? sessionUserId;
          await reFinalizeIfCurrentlyFinal(updated.tripId, finalActor);
        } catch (reFinalErr) {
          console.error("[affiliate-confirm] reFinalizeIfCurrentlyFinal failed (non-fatal):", reFinalErr);
        }
      }

      // R4/F7 — affiliate reconciliation ledger spine. Runs exactly once per booking (gated on the
      // atomic purchase claim above, same as the itinerary-item write). §14: bookingAmount is
      // read back from the persisted row (updated.price), never trusted off req.body directly for
      // the money decision. §13: the partner's REAL commission is unknown until they report it
      // (that's the whole F7 problem) — never invent a rate/amount here; commission fields are
      // honestly recorded 0 pending reconciliation (the reconciliationStatus/reconciliationNotes
      // fields exist precisely for an admin to fill these in once the partner report arrives).
      // D-10: this runs at the PURCHASE, not at a confirmation — and it must, because this row is
      // precisely what the reconciliation matcher adopts the partner's reported commission onto,
      // and that adoption is what later produces `confirmed`. The honest `"0.00"` is unchanged.
      if (isRecordingPurchase) {
        try {
          // §8: admin-editable band (migration 143), falls back to the AFFILIATE_PLATFORM_FEE /
          // AFFILIATE_EXPERT_SHARE code constants — snapshotted for the eventual reconciliation
          // pass, not applied to a fabricated commission figure today.
          await dispatchPaymentTrigger(
            "payments.affiliate-booking-purchase-ledger",
            "affiliate.booking_request.purchase_recorded",
            { requestId: updated.id },
            { purchaseClaimed: true },
            async () => {
              const splitRates = await resolveCommissionRates({ source: "affiliate" });
              let partnerId: string | undefined;
              try {
                const [partnerRow] = await db
                  .select({ id: affiliatePartners.id })
                  .from(affiliatePartners)
                  .where(sql`LOWER(${affiliatePartners.name}) = LOWER(${updated.partnerName})`)
                  .limit(1);
                partnerId = partnerRow?.id;
              } catch {
                // Best-effort name match only — never block confirmation on this.
              }
              await storage.createAffiliateEarning({
                partnerId: partnerId ?? null,
                expertId: updated.expertId ?? null,
                bookingAmount: updated.price != null ? String(updated.price) : "0.00",
                commissionRate: "0.00",
                totalCommission: "0.00",
                platformShare: "0.00",
                expertShare: "0.00",
                providerShare: "0.00",
                currency: "USD",
                partnerReferenceId: updated.confirmationRef ?? null,
                externalReportData: {
                  affiliateBookingRequestId: updated.id,
                  partnerName: updated.partnerName,
                  note: "Confirmed via the agent-booking rail; the partner's real commission is not yet "
                    + "known (arrives via partner report) so commission/total/share fields are recorded 0, "
                    + "not fabricated — reconcile via reconciliationStatus/reconciliationNotes once the "
                    + "partner report lands.",
                  internalSplitRatesAtConfirm: {
                    platformFeeRate: splitRates.platformFeeRate,
                    expertShareRate: splitRates.expertShareRate,
                  },
                },
              } as any);
            },
          );
        } catch (earnErr) {
          // Non-critical: the booking is already confirmed; a ledger-write failure must not
          // undo that or 500 the response.
          console.error(`[AffiliateBooking] earning ledger write failed for ${id} (non-critical):`, earnErr);
        }
      }

      // §16 (ledger `2026-09-05-affiliate-subid-live`): the partner URL is NOT in this response
      // either — it used to be ("Include affiliateUrl for expert responses"). The agent opens the
      // link through GET /api/affiliate-booking-requests/:id/open, which resolves and attributes it
      // server-side and 302s, so the attributed URL never exists client-side.
      const { affiliateUrl: _patchedUrl, ...safeUpdated } = updated;
      if (attachmentBlocked) {
        console.warn(`[AffiliateBooking] attachment blocked for ${id} (expert ${sessionUserId}): ${attachmentReason}`);
        return res.json({ ...safeUpdated, attachmentBlocked: true, attachmentReason });
      }
      return res.json(safeUpdated);
    } catch (err: any) {
      console.error("[AffiliateBooking] patch error:", err);
      return res.status(500).json({ message: "Failed to update booking request" });
    }
  });

// AI booking copilot — verification leg (decision-maker ratified). Tavily-extracts the partner
// product page + LLM-extracts current facts, diffs against the request, and persists a
// verified-as-of-now snapshot the assigned expert can review before they make the (human) booking.
// This lane never books anything itself — see server/services/booking-verification.service.ts.
// Authorization mirrors the PATCH handler above EXACTLY (role-based: expert or admin — the same
// pooled-expert-queue model the rest of this rail uses; no per-row expertId ownership check).
router.post("/api/affiliate-booking-requests/:id/verify", isAuthenticated, async (req, res) => {
    try {
      const sessionUserId = getUserId(req)!;
      if (!sessionUserId) return res.status(401).json({ message: "Unauthorized" });
      const dbUser = await storage.getUser(sessionUserId);
      if (!dbUser || (!isExpertRole(dbUser.role ?? "") && !isAdminRole(dbUser.role))) {
        return res.status(403).json({ message: "Expert role required" });
      }
      const { id } = req.params;
      // Phase 3 batch 2: verification makes paid research calls, so it takes the write rail's
      // standing — the holder, an admin, or any agent on an unclaimed request; another agent's
      // request is one 404.
      const target = await storage.getAffiliateBookingRequestById(id);
      if (!target) return res.status(404).json({ message: "Request not found" });
      const standing = bookingRequestWriteStanding({
        actorUserId: sessionUserId,
        actorIsAdmin: isAdminRole(dbUser.role),
        holderUserId: target.expertId ?? null,
      });
      if (standing === "not_yours") return res.status(404).json({ message: "Request not found" });
      const result = await verifyBookingRequest(id);
      if (!result.available && result.reason === "request_not_found") {
        return res.status(404).json({ message: "Request not found" });
      }
      return res.json(result);
    } catch (err: any) {
      if (err instanceof VerificationInFlightError) {
        return res.status(409).json({ message: err.message });
      }
      if (err instanceof VerificationThrottledError) {
        return res.status(429).json({ message: err.message, retryAfterMs: err.retryAfterMs });
      }
      console.error("[AffiliateBooking] verify error:", err);
      return res.status(500).json({ message: "Failed to verify booking request" });
    }
  });

// Seed Database Function
async function hashPassword(password: string): Promise<string> {
  const crypto = await import("crypto");
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.scrypt(password, salt, 64, (err: Error | null, derivedKey: Buffer) => {
      if (err) reject(err);
      resolve(salt + ":" + derivedKey.toString("hex"));
    });
  });
}

export async function seedDatabase() {
  // The admin@traveloure.test "always ensure" account is DEMO/TEST content — a
  // fixed, publicly-known password (`AdminPass123!`) on a reserved `*.traveloure.test`
  // domain — and is gated by the SAME shared predicate as everything below it
  // (§18 rule 1). Ledger `2026-09-20-admin-test-account-not-in-prod`: prod's own
  // `purgeE2EAccountsFromProd` (server/seeds/e2e-test-accounts.seed.ts, called from
  // server/index.ts) deletes every `@traveloure.test` account on every prod boot by
  // rule, so creating this one unconditionally was a create/purge loop that left a
  // known-password admin account live for ~2 minutes per boot (observed 2026-09-20
  // 20:12→20:14Z). Do NOT change the purge — this only stops the re-creation.
  if (demoSeedsAllowed()) {
    const adminCheck = await getAdminUserByEmail("admin@traveloure.test");
    if (!adminCheck) {
      const hashedPassword = await hashPassword("AdminPass123!");
      await insertUser({
        email: "admin@traveloure.test",
        password: hashedPassword,
        firstName: "Admin",
        lastName: "Traveloure",
        role: "admin",
        emailVerified: new Date(),
        authProvider: "email",
      });
      console.log("Admin account created: admin@traveloure.test");
    }
  } else {
    console.log(demoSeedSkipMessage("seedDatabase admin@traveloure.test ensure"));
  }

  // DEMO/FICTIONAL content below this line — the "dummy user" + help-guide demo trips — is
  // gated by the ONE shared predicate (server/seeds/lib/demo-seed-gate.ts, §18 rule 1), never a
  // per-call-site NODE_ENV check. Ledger `2026-09-20-dummy-seeder-gated-preview-widened`;
  // CLAUDE.md §13 (fictional content must never seed in production). The platform-admin ensure
  // ABOVE this line is ALSO gated by the same predicate as of ledger
  // `2026-09-20-admin-test-account-not-in-prod` — it is a separate `if`, not merged into this
  // one, because it is checked and logged first and independently of the help-guide branch.
  if (!demoSeedsAllowed()) {
    console.log(demoSeedSkipMessage("seedDatabase help-guide demo"));
    return;
  }

  const existingTrips = await storage.getHelpGuideTrips();
  if (existingTrips.length === 0) {
    // Check if any user exists
    let firstUser = await getFirstUser();
    let userId = firstUser?.id;

    if (!userId) {
       // Create a dummy user
       const newUser = await insertUser({
         email: "admin@traveloure.com",
         firstName: "Admin",
         lastName: "User",
       });
       userId = newUser.id;
    }

    await insertHelpGuideTrips([
      {
        userId: userId,
        country: "Japan",
        state: "Tokyo",
        city: "Tokyo",
        title: "Tokyo Adventure 5 Days",
        description: "Experience the vibrant culture of Tokyo.",
        highlights: "Shibuya Crossing, Senso-ji Temple, Meiji Shrine",
        days: 5,
        nights: 4,
        price: "1500.00",
        startDate: "2024-04-01",
        endDate: "2024-04-05",
        inclusive: "Hotel, Breakfast",
        exclusive: "Flights, Dinner"
      },
      {
        userId: userId,
        country: "France",
        state: "Île-de-France",
        city: "Paris",
        title: "Romantic Paris Getaway",
        description: "Enjoy 3 days in the city of love.",
        highlights: "Eiffel Tower, Louvre Museum, Seine Cruise",
        days: 3,
        nights: 2,
        price: "1200.00",
        startDate: "2024-05-10",
        endDate: "2024-05-13",
        inclusive: "Hotel, Breakfast, Cruise ticket",
        exclusive: "Flights, Lunch, Dinner"
      }
    ]);

    // Create a search record first to satisfy foreign key
    const search = await insertTouristPlacesSearch({ search: "Tokyo" });
  }
}

// ============================================
// AI DISCOVERY (HIDDEN GEMS) ROUTES
// AI-powered (Anthropic) discovery of local secrets
// ============================================

export async function registerDiscoveryRoutes() {
  const { gemDiscoveryService } = await import("../services/gem-discovery.service");

  // Local admin guard (mirrors the one in registerRoutes)
  const requireAdmin = async (req: any, res: any, next: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    const user = await storage.getUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    next();
  };

  // Trigger discovery for a destination

router.post("/api/discovery/scan", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { destination, categories } = req.body;

      if (!destination || typeof destination !== "string") {
        return res.status(400).json({ message: "destination is required" });
      }

      const validCategories = categories?.filter((c: string) => 
        ["local_food_secrets", "hidden_viewpoints", "off_tourist_path", "seasonal_events", 
         "cultural_experiences", "secret_beaches", "street_art", "local_markets", 
         "sunset_spots", "historic_gems", "nature_escapes", "nightlife_secrets"].includes(c)
      );

      const result = await gemDiscoveryService.discoverGemsForDestination(
        destination,
        validCategories?.length > 0 ? validCategories : undefined,
        { actorUserId: getUserId(req) ?? null },
      );

      res.json({
        success: true,
        jobId: result.jobId,
        totalGems: result.totalGems,
        message: `Discovered ${result.totalGems} hidden gems in ${destination}`
      });
    } catch (error: any) {
      console.error("Discovery scan error:", error);
      res.status(500).json({ message: "Discovery failed", error: error.message });
    }
  });

  // Get available categories

router.get("/api/discovery/categories", async (req, res) => {
    try {
      const { gemDiscoveryService } = await import("../services/gem-discovery.service");
      // A-20: with ?destination=, only the categories that city has reviewed items in.
      const destination = typeof req.query.destination === "string" ? req.query.destination.trim().slice(0, 120) : "";
      const categories = await gemDiscoveryService.getAvailableCategories(destination || null);
      res.json({ categories });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get categories", error: error.message });
    }
  });

  // Get gems for a destination

router.get("/api/discovery/gems", async (req, res) => {
    try {
      const { destination, category, limit, offset } = req.query;

      if (destination) {
        const result = await withQueryTimer(
          "hidden-gems-by-destination",
          () => gemDiscoveryService.getGemsForDestination(
            destination as string,
            {
              category: category as any,
              limit: limit ? parseInt(limit as string) : undefined,
              offset: offset ? parseInt(offset as string) : undefined
            }
          ),
          (req.user as any)?.claims?.role
        );
        return res.json(result);
      }

      const result = await withQueryTimer(
        "hidden-gems-all",
        () => gemDiscoveryService.getAllGems({
          category: category as any,
          limit: limit ? parseInt(limit as string) : undefined,
          offset: offset ? parseInt(offset as string) : undefined
        }),
        (req.user as any)?.claims?.role
      );
      res.json(result);
    } catch (error: any) {
      console.error("Get gems error:", error);
      res.status(500).json({ message: "Failed to get gems", error: error.message });
    }
  });

  // Get a specific gem and increment view

router.get("/api/discovery/gems/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const { aiDiscoveredGems } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");

      const gem = await getAiDiscoveredGemById(id);

      if (!gem) {
        return res.status(404).json({ message: "Gem not found" });
      }

      await gemDiscoveryService.incrementViewCount(id);

      res.json({ gem });
    } catch (error: any) {
      console.error("Get gem error:", error);
      res.status(500).json({ message: "Failed to get gem", error: error.message });
    }
  });

  // Get destinations with gems

router.get("/api/discovery/destinations", async (_req, res) => {
    try {
      const destinations = await gemDiscoveryService.getDestinationsWithGems();
      res.json({ destinations });
    } catch (error: any) {
      console.error("Get destinations error:", error);
      res.status(500).json({ message: "Failed to get destinations", error: error.message });
    }
  });

  // Get discovery job history

router.get("/api/discovery/jobs", isAuthenticated, async (req, res) => {
    try {
      const { limit } = req.query;
      const jobs = await gemDiscoveryService.getDiscoveryJobs(
        limit ? parseInt(limit as string) : undefined
      );
      res.json({ jobs });
    } catch (error: any) {
      console.error("Get jobs error:", error);
      res.status(500).json({ message: "Failed to get jobs", error: error.message });
    }
  });

  // ==================== AFFILIATE PARTNER MANAGEMENT ====================
  
  const { affiliateScraperService, PageExtractNotPermittedError } = await import("../services/affiliate-scraper.service");

  // Phase 4 affiliate read-gate helper: is the (optionally-authenticated) requester an admin?
  // Non-blocking — public affiliate reads pass approvedOnly = !isAdmin so admins see the full
  // catalog (incl. submitted/rejected partners) on the same endpoints the admin console uses,
  // while travellers/experts see only approved-partner content.
  const isRequestAdmin = async (req: any): Promise<boolean> => {
    try {
      if (!req.isAuthenticated?.() && !req.user) return false;
      const uid = getUserId(req)!;
      if (!uid) return false;
      const user = await storage.getUser(uid);
      return isAdminRole(user?.role);
    } catch {
      // Fail closed: if the admin-role lookup fails, deny access rather than accidentally granting it.
      return false;
    }
  };

  // §16: registry-product DTOs for travelers carry NO partner URLs. The rail re-resolves the URL
  // from the affiliate_products row by id (affiliateProductId), and informational outbound goes
  // through the tracked /api/content/affiliate-redirect — neither needs the URL client-side.
  // PX-2 (ledger `2026-10-18-public-partner-price-strip`): the stored price, its currency and its scrape
  // time leave the public DTO the same way (`toPublicPartnerProducts`); admin reads keep every field.
  const stripProductUrls = <T extends Record<string, unknown>>(products: T[]) => toPublicPartnerProducts(products);

  // Get partner categories

router.get("/api/affiliate/categories", async (_req, res) => {
    try {
      const categories = await affiliateScraperService.getPartnerCategories();
      res.json({ categories });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get categories", error: error.message });
    }
  });

  // ─── Affiliate partner WRITES — admin-only, under the §2 blanket guard ────────────────────
  // These four endpoints create/modify/delete/refresh platform-level affiliate partner rows and
  // were registered at /api/affiliate/partners on `isAuthenticated` alone: ANY authenticated user
  // could rewrite a partner's `commission_rate` (read at affiliate.service.ts resolveCommission as
  // the platform's affiliate commission — a §18 rate-bearing field), its `affiliate_tracking_id`
  // and `website_url` (the outbound target), or delete the row outright. Their only client callers
  // are client/src/pages/admin/affiliate-partners.tsx.
  //
  // Fixed STRUCTURALLY, not per-endpoint: the paths now sit under /api/admin, which
  // `app.use("/api/admin", adminApiGuard)` (server/routes.ts, registered before this router is
  // mounted) covers by prefix with a fail-closed DB role lookup. §2 is explicit that per-endpoint
  // opt-in "is what leaked", so an inline check here would have reproduced the shape that failed —
  // and the approve/reject siblings already live at /api/admin/affiliate/partners/:id/*, so this
  // is the convention, not a new one. The public READS below are unchanged.
  // Create affiliate partner

// TC-2 decision 1 (migration 376, ledger `2026-10-12-tc2-affiliate-legs`): the partner's license, attribution
// and public answer, from an admin body. A blank string is NULL (not stated); a value of the wrong shape is
// dropped rather than stored, so it can never read as stated. (Line comments on purpose: a block comment here
// pairs with an earlier "/*" inside a string in source-reading pins.)
function affiliateRegistryFields(body: any): { license?: string | null; attribution?: string | null; publicOk?: boolean | null } {
  const out: { license?: string | null; attribution?: string | null; publicOk?: boolean | null } = {};
  const text = (v: unknown, max: number) => (typeof v === "string" ? (v.trim() ? v.trim().slice(0, max) : null) : v === null ? null : undefined);
  const license = text(body?.license, 40);
  if (license !== undefined) out.license = license;
  const attribution = text(body?.attribution, 300);
  if (attribution !== undefined) out.attribution = attribution;
  if (body?.publicOk === true || body?.publicOk === false || body?.publicOk === null) out.publicOk = body.publicOk;
  return out;
}

router.post("/api/admin/affiliate/partners", isAuthenticated, async (req, res) => {
    try {
      const { name, websiteUrl, category, affiliateTrackingId, affiliateLinkTemplate, description, logoUrl, commissionRate, scrapeConfig } = req.body;

      if (!name || !websiteUrl || !category) {
        return res.status(400).json({ message: "name, websiteUrl, and category are required" });
      }

      const partner = await affiliateScraperService.createPartner({
        name,
        websiteUrl,
        category,
        affiliateTrackingId,
        affiliateLinkTemplate,
        description,
        logoUrl,
        commissionRate,
        scrapeConfig,
        ...affiliateRegistryFields(req.body),
      });

      res.status(201).json({ partner, message: "Partner created successfully" });
    } catch (error: any) {
      console.error("Create partner error:", error);
      res.status(500).json({ message: "Failed to create partner", error: error.message });
    }
  });

  // Get all affiliate partners

router.get("/api/affiliate/partners", async (req, res) => {
    try {
      const { category, isActive, limit, offset } = req.query;
      const approvedOnly = !(await isRequestAdmin(req)); // public sees approved partners only
      const result = await affiliateScraperService.getPartners({
        category: category as string,
        isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
        approvedOnly,
        limit: limit ? parseInt(limit as string) : undefined,
        offset: offset ? parseInt(offset as string) : undefined,
      });
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get partners", error: error.message });
    }
  });

  // Get single affiliate partner

router.get("/api/affiliate/partners/:id", async (req, res) => {
    try {
      const approvedOnly = !(await isRequestAdmin(req));
      const partner = await affiliateScraperService.getPartnerById(req.params.id, { approvedOnly });
      if (!partner) {
        return res.status(404).json({ message: "Partner not found" });
      }
      res.json({ partner });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get partner", error: error.message });
    }
  });

  // Update affiliate partner

router.patch("/api/admin/affiliate/partners/:id", isAuthenticated, async (req, res) => {
    try {
      // Phase 4: approval is set ONLY via the admin approve/reject endpoints — strip any
      // approval fields a client tries to mass-assign through this general update path (D1a).
      // Same strip for the page-extract terms gate (ledger `2026-09-30-affiliate-extract-compliant`):
      // its ONE writer is POST /api/admin/affiliate/partners/:id/page-extract below.
      const {
        approvalStatus, reviewedAt, reviewedBy, rejectionReason, submittedAt,
        pageExtractPermitted, termsCheckedAt,
        license: _license, attribution: _attribution, publicOk: _publicOk,
        ...safeBody
      } = req.body ?? {};
      const partner = await affiliateScraperService.updatePartner(req.params.id, { ...safeBody, ...affiliateRegistryFields(req.body) });
      if (!partner) {
        return res.status(404).json({ message: "Partner not found" });
      }
      res.json({ partner, message: "Partner updated successfully" });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to update partner", error: error.message });
    }
  });

  // Delete affiliate partner

router.delete("/api/admin/affiliate/partners/:id", isAuthenticated, async (req, res) => {
    try {
      const deleted = await affiliateScraperService.deletePartner(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Partner not found" });
      }
      res.json({ message: "Partner deleted successfully" });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to delete partner", error: error.message });
    }
  });

  // Record, after reading the partner program's terms, whether page extraction is allowed (ledger
  // `2026-09-30-affiliate-extract-compliant`). The ONE writer of page_extract_permitted and
  // terms_checked_at; `.strict()` so the date is never client-supplied (§19) — it is the moment the
  // admin answered. Under §2's blanket /api/admin guard.
  const pageExtractPermissionBody = z.object({ permitted: z.boolean() }).strict();

router.post("/api/admin/affiliate/partners/:id/page-extract", isAuthenticated, async (req, res) => {
    try {
      const parsed = pageExtractPermissionBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Body must be exactly { permitted: boolean }" });
      }
      const partner = await affiliateScraperService.setPageExtractPermission(req.params.id, parsed.data.permitted);
      if (!partner) {
        return res.status(404).json({ message: "Partner not found" });
      }
      res.json({ partner });
    } catch (error: any) {
      console.error("Page-extract permission error:", error);
      res.status(500).json({ message: "Failed to record the page-extract permission" });
    }
  });

  // Trigger partner website scrape (page extraction — runs only where the partner's terms allow it)

router.post("/api/admin/affiliate/partners/:id/scrape", isAuthenticated, async (req, res) => {
    try {
      const result = await affiliateScraperService.scrapePartnerWebsite(req.params.id, getUserId(req) ?? null);
      res.json(result);
    } catch (error: any) {
      // Terms gate (ledger `2026-09-30-affiliate-extract-compliant`): refused before any job row or
      // outbound request. 409 — the partner's recorded state forbids it, not a server fault.
      if (error instanceof PageExtractNotPermittedError) {
        return res.status(409).json({ message: error.message, reason: error.reason });
      }
      // SSRF guard refusal (audit §2, ledger 2026-09-02-outbound-fetch-egress): the target
      // was refused BEFORE any request left the server. That is a bad partner row, not a
      // server fault — 400 with the guard's plain reason, which never carries a resolved
      // address, only the category the target fell into.
      if (error instanceof EgressBlockedError) {
        return res.status(400).json({
          message: `Scrape target refused by the egress guard: ${error.message}`,
          reason: error.reason,
        });
      }
      // robots.txt refusal (ledger 2026-09-18-scraper-robots): the target's own
      // robots.txt disallows this path for our honest UA — refused BEFORE any
      // page request left the server. Same posture as the egress-guard refusal
      // above: a bad partner row / disallowed path, not a server fault, and
      // never surfaced as a silent "0 products".
      if (error instanceof RobotsDisallowedError) {
        return res.status(400).json({
          message: `Scrape target refused by robots.txt: ${error.message}`,
          reason: error.reason,
          origin: error.origin,
          path: error.path,
        });
      }
      console.error("Scrape error:", error);
      res.status(500).json({ message: "Failed to scrape partner website", error: error.message });
    }
  });

  // Get scrape jobs for a partner

router.get("/api/affiliate/partners/:id/jobs", isAuthenticated, async (req, res) => {
    try {
      const { limit } = req.query;
      const jobs = await affiliateScraperService.getScrapeJobs({
        partnerId: req.params.id,
        limit: limit ? parseInt(limit as string) : undefined,
      });
      res.json({ jobs });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get scrape jobs", error: error.message });
    }
  });

  // Get all affiliate products

router.get("/api/affiliate/products", async (req, res) => {
    try {
      const { partnerId, category, city, country, search, minPrice, maxPrice, minRating } = req.query;
      // Bounded like every other public list (ledger `2026-10-07-public-service-ids`): the shared
      // `parsePagination` caps `limit` at MAX_PAGE_LIMIT; it was passed through unbounded.
      const { limit, offset } = affiliateProductsPage(req.query);
      const isAdmin = await isRequestAdmin(req);
      const approvedOnly = !isAdmin; // public sees approved-partner products only
      const result = await affiliateScraperService.getProducts({
        partnerId: partnerId as string,
        category: category as string,
        city: city as string,
        country: country as string,
        search: search as string,
        minPrice: minPrice ? parseFloat(minPrice as string) : undefined,
        maxPrice: maxPrice ? parseFloat(maxPrice as string) : undefined,
        minRating: minRating ? parseFloat(minRating as string) : undefined,
        approvedOnly,
        limit,
        offset,
      });
      // §16: traveler-facing product DTOs never carry partner URLs — these are registry rows, so
      // the booking-agent rail re-resolves the URL from the DB by affiliateProductId, and the
      // tracked informational path (/api/content/affiliate-redirect) resolves it by id too.
      // Admin console keeps the raw rows (the partner-management surface needs the links).
      res.json(isAdmin ? result : { ...result, products: stripProductUrls(result.products) });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get products", error: error.message });
    }
  });

  // Get single product

router.get("/api/affiliate/products/:id", async (req, res) => {
    try {
      const isAdmin = await isRequestAdmin(req);
      const product = await affiliateScraperService.getProductById(req.params.id, { approvedOnly: !isAdmin });
      if (!product) {
        return res.status(404).json({ message: "Product not found" });
      }
      // §16: see /api/affiliate/products — public DTOs carry no partner URLs.
      // G-02: a public name that is only a banned phrase is the same as no product.
      const pub = stripProductUrls([product])[0];
      if (!isAdmin && !pub) {
        return res.status(404).json({ message: "Product not found" });
      }
      res.json({ product: isAdmin ? product : pub });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get product", error: error.message });
    }
  });

  // Content Hub Discover endpoint — returns curated affiliate + registry items matched to a destination.
  // When a ?surface= param is provided (e.g. "travelpulse-discover"), explicit content_placement_rules
  // for that surface + city are fetched first (pinned items float to the top). The normal ILIKE
  // fallback still runs but excludes sourceIds already covered by explicit rules to avoid duplicates.

router.get("/api/content/discover", async (req, res) => {
    try {
      const destination = (req.query.destination as string || "").trim();
      const tabParam = (req.query.tab as string || "").trim();
      const surfaceParam = (req.query.surface as string || "").trim();
      // Support both ?content_types=foo,bar (string) and ?content_types[]=foo&content_types[]=bar (array)
      const rawContentTypes = req.query.content_types;
      const contentTypesParam: string = Array.isArray(rawContentTypes)
        ? (rawContentTypes as string[]).join(",")
        : (rawContentTypes as string || "").trim();

      if (!destination) {
        return res.json({ items: [], total: 0 });
      }

      // Extract city and country from destination string "City, Country"
      const parts = destination.split(",");
      const city = parts[0].trim();
      const country = parts.length > 1 ? parts[parts.length - 1].trim() : city;

      // Tab → content type and affiliate category mappings (from shared/content-surface-map.ts)
      const allowedContentTypes = tabParam && TAB_CONTENT_TYPE_MAP[tabParam]
        ? TAB_CONTENT_TYPE_MAP[tabParam]
        : contentTypesParam
          ? contentTypesParam.split(",").map(t => t.trim()).filter(Boolean)
          : ["experience", "template", "service", "media", "other"];

      const affiliateCategoryFilter = tabParam && TAB_AFFILIATE_CATEGORIES[tabParam]
        ? TAB_AFFILIATE_CATEGORIES[tabParam]
        : null;

      // ── Step 1: Explicit placement rules (when surface is provided) ───────────
      // Fetch city's current pulse score so we can honour minPulseScore thresholds.
      let cityPulseScore = 0;
      if (surfaceParam) {
        const pulseRow = await db
          .select({ pulseScore: travelPulseCities.pulseScore })
          .from(travelPulseCities)
          .where(ilike(travelPulseCities.cityName, `%${city}%`))
          .limit(1);
        cityPulseScore = pulseRow[0]?.pulseScore ?? 0;
      }

      // Load active placement rules for this surface + city.
      // A rule matches when isPinned=true OR cityPulseScore >= minPulseScore.
      const placementRules = surfaceParam
        ? await storage.getContentPlacementRules({
            cityName: city,
            surface: surfaceParam,
            isActive: true,
          })
        : [];

      const eligibleRules = placementRules.filter(
        r => r.isPinned || (r.minPulseScore ?? 0) <= cityPulseScore
      );

      // Separate rules by source type and collect sourceIds
      const pinnedAffiliateIds = eligibleRules
        .filter(r => r.contentSource === "affiliate_product" && r.isPinned)
        .map(r => r.sourceId).filter(Boolean) as string[];
      const pinnedRegistryIds = eligibleRules
        .filter(r => r.contentSource === "content_registry" && r.isPinned)
        .map(r => r.sourceId).filter(Boolean) as string[];
      const eligibleAffiliateIds = eligibleRules
        .filter(r => r.contentSource === "affiliate_product")
        .map(r => r.sourceId).filter(Boolean) as string[];
      const eligibleRegistryIds = eligibleRules
        .filter(r => r.contentSource === "content_registry")
        .map(r => r.sourceId).filter(Boolean) as string[];

      // Fetch explicitly-placed affiliate products
      const placedAffiliate = await getAffiliateProductsByIds(eligibleAffiliateIds);

      // Fetch explicitly-placed registry items
      const placedRegistry = await getContentRegistryByIds(eligibleRegistryIds);

      // ── Step 2: ILIKE fallback (excludes items already covered by rules) ─────
      const affiliateBaseCondition = and(
        eq(affiliateProducts.isActive, true),
        or(
          ilike(affiliateProducts.city, `%${city}%`),
          ilike(affiliateProducts.country, `%${country}%`),
          ilike(affiliateProducts.location, `%${city}%`)
        )
      );
      const affiliateCategoryCondition = affiliateCategoryFilter
        ? and(affiliateBaseCondition, or(
            ...affiliateCategoryFilter.map(cat => ilike(affiliateProducts.category, `%${cat}%`))
          ))
        : affiliateBaseCondition;

      // Use notInArray to safely exclude IDs already covered by placement rules
      const affiliateItems = await getAffiliateProductsByLocation({
        city,
        country,
        allowedCategories: affiliateCategoryFilter,
        excludeIds: eligibleAffiliateIds,
      });

      // Query content_registry for published items with location metadata matching destination.
      // Exclude registry items already loaded via placement rules.
      const registryItems = await getContentRegistryByLocation({
        city,
        country,
        allowedContentTypes: allowedContentTypes as string[],
        excludeIds: eligibleRegistryIds,
      });

      // ── Normalizer helpers ────────────────────────────────────────────────────
      const normalizeAffiliate = (p: any, isPinned = false) => {
        const card = {
          id: `affiliate-${p.id}`,
          sourceId: p.id,
          type: "affiliate" as const,
          contentCategory: p.category || "experience",
          title: p.name,
          description: p.shortDescription || p.description || "",
          cover_image: p.imageUrl || null,
          // PX-1 (ruling 3): a partner's STORED price has no source and no as-of time, so no number is
          // sent — the card offers the partner's current price instead.
          price: null,
          price_display: null,
          // PX-1: a stored link from before AF-2 may hold the API token; it never leaves with it.
          affiliate_url: scrubTravelpayoutsToken(p.affiliateUrl || p.productUrl || null),
          source: "Affiliate Partner",
          // Item ⑤: canonical origin + disclosure label (was a hardcoded "Affiliate Partner" — G7).
          origin: "affiliate" as const,
          originLabel: CONTENT_ORIGIN_TRAVELER_LABEL.affiliate, // "Paid partner"
          // Item ④: CTA classifier so the shared resolveContentCTA can pick the right button.
          bookingType: p.bookingType ?? null,
          availabilityStatus: p.availabilityStatus ?? null,
          rating: p.rating ? parseFloat(String(p.rating)) : null,
          city: p.city || null,
          country: p.country || null,
          duration: p.duration || null,
          highlights: p.highlights || [],
          metadata: p.metadata || {},
          isPinned,
          tracking: {
            productId: p.id,
            partnerId: null as string | null,
            isAffiliateTracked: true,
          },
        };
        // G-02: drop hidden-gem / secret / geisha phrases; a title left empty is not a card.
        return sanitizePartnerCardCopy(card);
      };

      const normalizeRegistry = (r: any, isPinned = false) => {
        const meta = r.metadata || {};
        const affiliateUrl = meta.affiliate_url || null;
        const metaPartnerId: string | null = meta.partnerId || meta.partner_id || null;
        return {
          id: `registry-${r.id}`,
          sourceId: r.id,
          type: "curated" as const,
          contentCategory: r.contentType,
          title: r.title || "Curated Experience",
          description: r.description || "",
          cover_image: meta.cover_image || meta.imageUrl || meta.image_url || null,
          price: meta.price ? String(meta.price) : null,
          price_display: meta.price ? `USD ${parseFloat(meta.price).toFixed(0)}` : null,
          affiliate_url: affiliateUrl,
          source: "Traveloure Curated",
          // Item ⑤: registry content is platform-origin unless its type says otherwise; a registry row
          // carrying an affiliate link is disclosed as a paid partner.
          origin: affiliateUrl ? ("affiliate" as const) : contentOriginFor(r.contentType),
          originLabel: affiliateUrl ? CONTENT_ORIGIN_TRAVELER_LABEL.affiliate : CONTENT_ORIGIN_TRAVELER_LABEL[contentOriginFor(r.contentType)],
          rating: meta.rating ? parseFloat(String(meta.rating)) : null,
          city: meta.city || meta.location || city,
          country: meta.country || country,
          duration: meta.duration || null,
          highlights: meta.highlights || [],
          metadata: meta,
          isPinned,
          tracking: {
            productId: null as string | null,
            partnerId: metaPartnerId,
            isAffiliateTracked: !!(affiliateUrl && metaPartnerId),
          },
        };
      };

      // ── Assemble final list ───────────────────────────────────────────────────
      // Order: pinned placed items → other placed items → ILIKE fallback items
      const placedAffiliateCards = placedAffiliate
        .map(p => normalizeAffiliate(p, pinnedAffiliateIds.includes(p.id)))
        .filter((c): c is NonNullable<typeof c> => c != null);
      const placedRegistryCards = placedRegistry.map(r =>
        normalizeRegistry(r, pinnedRegistryIds.includes(r.id))
      );

      const pinnedItems = [
        ...placedAffiliateCards.filter(c => c.isPinned),
        ...placedRegistryCards.filter(c => c.isPinned),
      ];
      const placedItems = [
        ...placedAffiliateCards.filter(c => !c.isPinned),
        ...placedRegistryCards.filter(c => !c.isPinned),
      ];
      const fallbackItems = [
        ...affiliateItems.map(p => normalizeAffiliate(p)).filter((c): c is NonNullable<typeof c> => c != null),
        ...registryItems.map(r => normalizeRegistry(r)),
      ];

      const allItems = [...pinnedItems, ...placedItems, ...fallbackItems];

      res.json({ items: allItems, total: allItems.length });
    } catch (err: any) {
      console.error("Content discover error:", err);
      res.status(500).json({ message: "Failed to fetch curated content", items: [], total: 0 });
    }
  });

  // Content Hub Checkout — GATED OFF (MONEY_MAP F-1).
  // This used to create a real Stripe Checkout Session for non-affiliate curated items (tagged
  // with a dedicated content-hub-purchase metadata type), but NO webhook branch, ledger write, or
  // fulfillment path exists for that metadata type anywhere in the codebase — a traveler could pay
  // and nothing would be recorded or delivered. Per the W0.4 tip-endpoint 501 pattern, this now
  // refuses honestly instead of collecting money it can't fulfill. The Stripe-session code is
  // removed (not commented out — git history has it) pending a decision-maker call on whether to
  // build the fulfillment leg or retire this surface. See docs/MONEY_MAP.md F-1.
  router.post("/api/content/checkout", isAuthenticated, async (_req, res) => {
    res.status(501).json({
      message: "Checkout for curated content isn't available yet.",
      code: "content_checkout_unavailable",
    });
  });

  // Content Hub Affiliate Redirect — unified intermediary for ALL affiliate-linked content hub items.
  // Routes through the established affiliateScraperService.trackClick() path so all content-hub
  // affiliate clicks share the same tracking flow as other affiliate clicks.
  // For affiliate_products rows: productId is passed (valid FK).
  // For content_registry rows: partnerId from metadata is passed when present; otherwise neither
  //   ID is set (both FK fields are nullable) — the service still inserts the tracking row,
  //   then throws "not found" (expected); we catch it and return our locally-resolved URL.

router.post("/api/content/affiliate-redirect", async (req, res) => {
    try {
      const { itemId, itemType } = req.body;
      if (!itemId || !itemType) {
        return res.status(400).json({ message: "itemId and itemType are required" });
      }

      let affiliateUrl: string | null = null;
      const trackPayload: Record<string, any> = {
        initiatedBy: "user" as const,
        referrer: req.headers.referer || undefined,
        userAgent: req.headers["user-agent"] || undefined,
        ipAddress: req.ip || undefined,
      };
      const authUserId = getUserId(req)!;
      if (authUserId) trackPayload.userId = authUserId;

      if (itemType === "affiliate") {
        const [product] = await db
          .select()
          .from(affiliateProducts)
          .where(and(
            eq(affiliateProducts.id, itemId),
            eq(affiliateProducts.isActive, true),
            // Partner-level read-gate (migration 121, audit G-SEC): never emit an affiliate URL for a
            // product whose partner is not admin-approved. An unapproved product is treated as absent.
            sql`EXISTS (SELECT 1 FROM ${affiliatePartners} WHERE ${affiliatePartners.id} = ${affiliateProducts.partnerId} AND ${affiliatePartners.approvalStatus} = 'approved')`,
            affiliateProductNotPausedWhere(), // PX-1: a paused partner's product is treated as absent
          ))
          .limit(1);
        if (!product) return res.status(404).json({ message: "Item not found" });
        affiliateUrl = product.affiliateUrl || product.productUrl || null;
        trackPayload.productId = product.id;  // valid FK → affiliate_products.id
      } else if (itemType === "booking_token") {
        // SH-1 Q7.1: a Fever event's "See current price" — the opaque, expiring token minted by
        // `toPublicFeverEvents` is resolved here, server-side, and the click is recorded below. Only a Fever token is
        // accepted; an expired, unknown or other-provider token is one 404.
        const entry = typeof itemId === "string" ? await resolveBookingToken(itemId) : null;
        if (!entry || entry.provider !== FEVER_PROVIDER) return res.status(404).json({ message: "Item not found" });
        affiliateUrl = entry.url;
      } else {
        // content_registry
        const [item] = await db
          .select()
          .from(contentRegistry)
          .where(and(eq(contentRegistry.id, itemId), contentRegistryNotPausedWhere()))
          .limit(1);
        if (!item) return res.status(404).json({ message: "Item not found" });
        const meta = (item.metadata as any) || {};
        affiliateUrl = meta.affiliate_url || null;
        // Pass partnerId when metadata carries a valid affiliate_partners FK value
        const metaPartnerId = meta.partnerId || meta.partner_id || null;
        if (metaPartnerId) trackPayload.partnerId = metaPartnerId;
      }

      if (!affiliateUrl) {
        return res.status(400).json({ message: "No affiliate URL available for this item" });
      }

      // Route through established service tracking path.
      // For registry items without productId/partnerId the service inserts the row (both FK cols are
      // nullable → null is valid), then throws "Product or partner not found" because it cannot look
      // up a return URL. We catch that narrow error and use our already-resolved affiliateUrl.
      const { affiliateScraperService } = await import("../services/affiliate-scraper.service");
      try {
        await affiliateScraperService.trackClick(trackPayload as any);
      } catch (trackErr: any) {
        if (trackErr?.message && !trackErr.message.includes("not found")) {
          console.error("Affiliate click tracking error:", trackErr);
        }
        // Otherwise: expected for registry items with no partner/product FK — insert already committed
      }

      // AF-2: a stored product link from before the fix may hold the API token — never sent out.
      res.json({ url: scrubTravelpayoutsToken(affiliateUrl) });
    } catch (err: any) {
      console.error("Affiliate redirect error:", err);
      res.status(500).json({ message: "Failed to process affiliate redirect" });
    }
  });

  // Track affiliate click

router.post("/api/affiliate/track-click", async (req, res) => {
    try {
      const { productId, partnerId, tripId, itineraryItemId, initiatedBy, agentType, sessionId } = req.body;

      if (!productId && !partnerId) {
        return res.status(400).json({ message: "productId or partnerId is required" });
      }

      // §14: the acting user comes from the SESSION, never from req.body. This endpoint is
      // unauthenticated (the feed is public) and used to write `req.body.userId` straight into
      // affiliate_clicks.user_id — a column with no FK, so any string landed, and affiliate
      // attribution/revenue reads it. The sibling /api/affiliates/track already did it this way;
      // this one was the outlier.
      const userId = getUserId(req) ?? undefined;

      const result = await affiliateScraperService.trackClick({
        productId,
        partnerId,
        userId,
        tripId,
        itineraryItemId,
        referrer: req.headers.referer,
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
        initiatedBy: initiatedBy || "user",
        agentType: agentType || null,
        sessionId: sessionId || null,
      });

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to track click", error: error.message });
    }
  });

  // Lightweight iVisa / generic partner affiliate click tracker.
  // Unlike /api/affiliate/track-click this endpoint does NOT require a DB-stored productId/partnerId.
  // It inserts directly into affiliate_clicks with those FKs as null and uses `sessionId` to
  // record the partner name (e.g. "ivisa") so revenue reports can filter by it.

router.post("/api/affiliates/track", async (req, res) => {
    try {
      const { partner, destination, tripId, itineraryId } = req.body;
      if (!partner) {
        return res.status(400).json({ message: "partner is required" });
      }
      const userId = getUserId(req)!;
      // Board #621: the Discover cards send which card was pressed and the impression it came
      // from; until now all three were dropped here. Stored for analytics only — the impression
      // is linked only when it exists and names the same card (see resolveClickAttribution).
      const attribution = await resolveClickAttribution({
        contentType: req.body?.contentType,
        contentId: req.body?.contentId,
        impressionId: req.body?.impressionId,
      });
      await insertAffiliateClick({
        clickContentType: attribution.clickContentType,
        clickContentId: attribution.clickContentId,
        sourceImpressionId: attribution.sourceImpressionId,
        productId: null,
        partnerId: null,
        userId: userId || null,
        tripId: tripId || itineraryId || null,
        referrer: req.headers.referer || null,
        userAgent: (req.headers["user-agent"] as string) || null,
        ipAddress: req.ip || null,
        initiatedBy: "user",
        agentType: null,
        sessionId: [partner, destination].filter(Boolean).join(":") || partner,
      });
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error tracking affiliates click:", error);
      res.status(500).json({ message: "Failed to track click" });
    }
  });

  // === Content Tracking System API ===

  // Get content tracking summary (admin only)

router.post("/api/content/:trackingNumber/flag", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      const { trackingNumber } = req.params;
      const { flagType, severity, description, evidence } = req.body;

      if (!flagType) {
        return res.status(400).json({ message: "flagType is required" });
      }

      const flag = await storage.createContentFlag({
        trackingNumber,
        reporterId: getUserId(req)!,
        flagType,
        severity: severity || 'medium',
        description,
        evidence: evidence || [],
      });

      res.json(flag);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to flag content", error: error.message });
    }
  });

  // Get pending flags (admin only)

router.get("/api/platform/stats", async (_req, res) => {
    try {
      const stats = await getPlatformStats();
      res.json(stats);
    } catch (err) {
      console.error("Platform stats error:", err);
      res.status(500).json({ message: "Failed to fetch platform stats" });
    }
  });

  // GET /api/platform/featured-testimonials — the §13 curated testimonial rail.
  // Public, unauthenticated (the landing page is public). Returns ONLY real,
  // admin-curated, booking-gated service_reviews — never fabricated content.
  // Empty featured list → { testimonials: [] }; the client hides the section.
  router.get("/api/platform/featured-testimonials", async (_req, res) => {
    try {
      const testimonials = await getFeaturedTestimonials();
      res.json({ testimonials });
    } catch (err) {
      console.error("Featured testimonials error:", err);
      res.status(500).json({ message: "Failed to fetch featured testimonials" });
    }
  });

  // === Admin Notifications (admin-specific) ===

// Feed content-impression tracking (public — the feed is public; userId is
  // opportunistic). Contract of use-impression-tracker.ts: one POST per card scrolled
  // into view, expects { impressionId } back so clicks can carry sourceImpressionId.
  // Deduped server-side by the migration-116 unique index — a duplicate returns the
  // EXISTING impression id. Analytics-only, fire-and-forget: single insert, no auth.
  const impressionBodySchema = z.object({
    contentType: z.string().min(1).max(40),
    contentId: z.string().min(1),
    city: z.string().nullable().optional(),
    cardPosition: z.number().int().nullable().optional(),
    sessionId: z.string().min(1),
  });

  // Board #621 — admin read of the impressions above (the §2 blanket guard covers /api/admin).
  // Click-through is counted only from the earliest impression a click was linked to; see
  // server/services/discover-impressions.service.ts for why nothing earlier can be.
  const discoverImpressionsQuery = z.object({
    window: z.enum(DISCOVER_IMPRESSION_WINDOWS).optional(),
    city: z.string().trim().min(1).max(100).optional(),
  });

  router.get("/api/admin/discover/impressions", isAuthenticated, requireDbAdmin, async (req, res) => {
    const parsed = discoverImpressionsQuery.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid filter" });
    }
    try {
      const city = parsed.data.city && parsed.data.city !== "all" ? parsed.data.city : null;
      res.json(await loadDiscoverImpressions({ window: parsed.data.window ?? "30", city }));
    } catch (err) {
      console.error("Error loading Discover impressions:", err);
      res.status(500).json({ message: "Failed to load impressions" });
    }
  });

  // Board #621, earner half: the SESSION user's own listings on Discover (ledger
  // `2026-09-25-discover-impressions-earner`). Owner-scoped in the query (§14 applied to a read);
  // no role gate is needed because a person with no listings simply owns no rows.
  const earnerImpressionsQuery = z.object({ window: z.enum(DISCOVER_IMPRESSION_WINDOWS).optional() });

  router.get("/api/me/discover-impressions", isAuthenticated, async (req, res) => {
    const parsed = earnerImpressionsQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ message: "Invalid filter" });
    try {
      const userId = getUserId(req)!;
      res.json(await loadEarnerDiscoverImpressions({ userId, window: parsed.data.window ?? "30" }));
    } catch (err) {
      console.error("Error loading earner Discover impressions:", err);
      res.status(500).json({ message: "Failed to load impressions" });
    }
  });

  router.post("/api/tracking/impression", async (req, res) => {
    try {
      const parsed = impressionBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid impression payload" });
      }
      const userId =
        getUserId(req)!;

      const impressionId = await insertContentImpression({
        contentType: parsed.data.contentType,
        contentId: parsed.data.contentId,
        city: parsed.data.city ?? null,
        cardPosition: parsed.data.cardPosition ?? null,
        sessionId: parsed.data.sessionId,
        userId,
      });
      res.json({ impressionId });
    } catch (err) {
      console.error("Error recording content impression:", err);
      res.status(500).json({ error: "Failed to record impression" });
    }
  });

router.post("/api/track/search", async (req, res) => {
    try {
      const { searchAnalytics } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      await insertSearchAnalytics({
        sessionId: req.body.sessionId || req.headers["x-session-id"] as string,
        userId,
        searchType: req.body.searchType,
        query: req.body.query,
        destination: req.body.destination,
        originCountry: req.body.originCountry,
        travelDates: req.body.travelDates,
        travelers: req.body.travelers,
        budget: req.body.budget,
        filters: req.body.filters,
        resultsCount: req.body.resultsCount,
        deviceType: req.body.deviceType,
        ipCountry: req.headers["cf-ipcountry"] as string,
      });

      // Feed zero-result searches back into demand signal layer as gap/opportunity signals (non-blocking)
      if (req.body.resultsCount === 0 && req.body.destination) {
        const { serviceRecommendationEngine } = await import("../services/recommendation.service");
        serviceRecommendationEngine
          .recordNoResultsSignal(req.body.destination, req.body.searchType)
          .catch((err: any) =>
            console.error("[track/search] no-results demand signal update failed:", err?.message),
          );
      }

      res.json({ success: true });
    } catch (err) {
      console.error("Track search error:", err);
      res.status(500).json({ success: false });
    }
  });

  // Track page views

router.post("/api/track/pageview", async (req, res) => {
    try {
      const { pageViewAnalytics } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      await insertPageViewAnalytics({
        sessionId: req.body.sessionId,
        userId,
        pagePath: req.body.pagePath,
        pageType: req.body.pageType,
        referrer: req.body.referrer,
        utmSource: req.body.utmSource,
        utmMedium: req.body.utmMedium,
        utmCampaign: req.body.utmCampaign,
        deviceType: req.body.deviceType,
        ipCountry: req.headers["cf-ipcountry"] as string,
      });

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // Track booking funnel events

router.post("/api/track/funnel", async (req, res) => {
    try {
      const { bookingFunnelAnalytics } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      await insertBookingFunnelAnalytics({
        sessionId: req.body.sessionId,
        userId,
        funnelStage: req.body.stage,
        serviceType: req.body.serviceType,
        serviceId: req.body.serviceId,
        providerId: req.body.providerId,
        destination: req.body.destination,
        price: req.body.price,
        abandonReason: req.body.abandonReason,
        ipCountry: req.headers["cf-ipcountry"] as string,
      });

      // Feed this funnel event back into the demand signal layer (non-blocking)
      const { serviceRecommendationEngine } = await import("../services/recommendation.service");
      serviceRecommendationEngine
        .recordFunnelEventAsSignal({
          stage: req.body.stage,
          serviceType: req.body.serviceType,
          destination: req.body.destination,
        })
        .catch((err: any) =>
          console.error("[track/funnel] demand signal update failed:", err?.message),
        );

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // === DATA REPORTS FOR MONETIZATION ===

  // Destination Demand Report (sell to tourism boards)

router.post("/api/track/activity", async (req, res) => {
    try {
      const { activityBookingAnalytics } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      await insertActivityBookingAnalytics({
        sessionId: req.body.sessionId,
        userId,
        activityType: req.body.activityType,
        activityCategory: req.body.activityCategory,
        serviceName: req.body.serviceName,
        providerId: req.body.providerId,
        providerType: req.body.providerType,
        destination: req.body.destination,
        country: req.body.country,
        city: req.body.city,
        bookingStatus: req.body.status,
        price: req.body.price,
        groupSize: req.body.groupSize,
        tripType: req.body.tripType,
        travelerOriginCountry: req.headers["cf-ipcountry"] as string || req.body.originCountry,
        bookingLeadDays: req.body.leadDays,
        deviceType: req.body.deviceType,
        referralSource: req.body.referralSource,
      });

      res.json({ success: true });
    } catch (err) {
      console.error("Track activity error:", err);
      res.status(500).json({ success: false });
    }
  });

  // Activity Demand Report - What activities are trending

router.post("/api/track/trip-enhanced", async (req, res) => {
    try {
      const { tripAnalyticsEnhanced } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      await insertTripAnalyticsEnhanced({
        tripId: req.body.tripId,
        userId,
        destinationCountry: req.body.destinationCountry,
        destinationRegion: req.body.destinationRegion,
        destinationCity: req.body.destinationCity,
        destinationType: req.body.destinationType,
        originCountry: req.headers["cf-ipcountry"] as string || req.body.originCountry,
        originCity: req.body.originCity,
        bookingDate: new Date(),
        tripStartDate: req.body.startDate ? new Date(req.body.startDate) : undefined,
        tripEndDate: req.body.endDate ? new Date(req.body.endDate) : undefined,
        leadTimeDays: req.body.leadTimeDays,
        lengthOfStay: req.body.lengthOfStay,
        season: req.body.season,
        partySize: req.body.partySize,
        partyComposition: req.body.partyComposition,
        hasChildren: req.body.hasChildren,
        tripPurpose: req.body.tripPurpose,
        totalBudget: req.body.totalBudget,
        spendPerDay: req.body.spendPerDay,
        priceSegment: req.body.priceSegment,
        activitiesBooked: req.body.activitiesBooked,
        primaryActivity: req.body.primaryActivity,
        accommodationType: req.body.accommodationType,
        starRating: req.body.starRating,
        otherDestinationsConsidered: req.body.otherDestinationsConsidered,
        deviceUsed: req.body.deviceType,
      });

      res.json({ success: true });
    } catch (err) {
      console.error("Track trip enhanced error:", err);
      res.status(500).json({ success: false });
    }
  });

  // Destination Benchmark Report (premium product for tourism boards)

router.post("/api/track/destination-search", async (req, res) => {
    try {
      const { searchAnalytics } = await import("@shared/schema");
      const userId = getUserId(req)!;
      const sessionId = req.body.sessionId || req.headers["x-session-id"] as string;
      
      // Track this search
      await insertSearchAnalytics({
        sessionId,
        userId,
        searchType: "destination",
        destination: req.body.destination,
        query: req.body.query,
        ipCountry: req.headers["cf-ipcountry"] as string,
        deviceType: req.body.deviceType,
      });

      // If user has a draft trip, track this as a "considered" destination
      if (userId && req.body.tripId) {
        const existing = await getTripAnalyticsEnhancedByTripId(req.body.tripId);
        
        if (existing) {
          const considered = (existing.otherDestinationsConsidered as string[] || []);
          if (!considered.includes(req.body.destination) && req.body.destination !== existing.destinationCity) {
            considered.push(req.body.destination);
            await updateTripAnalyticsEnhanced(req.body.tripId, { otherDestinationsConsidered: considered.slice(-10) });
          }
        }
      }

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // ─── Booking Fee Config (Admin) ─────────────────────────────────────────────

router.post("/api/track/accommodation-preference", async (req, res) => {
    try {
      const { tripAnalyticsEnhanced } = await import("@shared/schema");
      const userId = getUserId(req)!;
      
      if (userId && req.body.tripId) {
        await updateTripAnalyticsEnhanced(req.body.tripId, {
          accommodationType: req.body.accommodationType,
          starRating: req.body.starRating,
        });
      }

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // POST /api/cross-sell-events — retired from this file.
  // The full persisting handler (storage.recordCrossSellEvents) now lives in
  // server/routes/cross-sell.routes.ts which is mounted in routes.ts. Keeping
  // this stub would shadow the real handler because contentRoutes is mounted first.

  // ─── Content-to-Supply Matching ─────────────────────────────────────────────
  // GET /api/content-match?type=restaurant&neighborhood=arashiyama&city=Kyoto&limit=3
  // Returns matched provider services and experts for a given content context.

  const contentMatchQuerySchema = z.object({
    type: z.string().min(1, "type is required"),
    neighborhood: z.string().optional().default(""),
    city: z.string().optional().default(""),
    lat: z.coerce.number().optional(),
    lng: z.coerce.number().optional(),
    limit: z.coerce.number().int().min(1).max(10).optional().default(3),
  });

  router.get("/api/content-match", async (req, res) => {
    try {
      const parsed = contentMatchQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          error: "Invalid query parameters",
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const { resolveMatches } = await import("../services/content-matching.service");
      const result = await resolveMatches({
        type: parsed.data.type,
        neighborhood: parsed.data.neighborhood || undefined,
        city: parsed.data.city || undefined,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        limit: parsed.data.limit,
      });

      res.json(result);
    } catch (err: any) {
      console.error("[content-match] error:", err.message);
      res.status(500).json({ providers: [], experts: [], affiliateFallback: true });
    }
  });

} // end registerDiscoveryRoutes

// === Exchange Rate Endpoint (top-level, always registered) ===
let _exchangeRateCache: { rates: Record<string, number>; fetchedAt: number } | null = null;
const EXCHANGE_RATE_TTL_MS = 60 * 60 * 1000;

router.get("/api/exchange-rates", async (_req, res) => {
  try {
    const now = Date.now();
    if (_exchangeRateCache && now - _exchangeRateCache.fetchedAt < EXCHANGE_RATE_TTL_MS) {
      return res.json({ base: "USD", rates: _exchangeRateCache.rates, cachedAt: _exchangeRateCache.fetchedAt });
    }
    const resp = await fetch("https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY,AUD,SGD");
    if (!resp.ok) throw new Error(`Frankfurter API error: ${resp.status}`);
    const data = await resp.json() as { rates: Record<string, number> };
    _exchangeRateCache = { rates: data.rates, fetchedAt: now };
    res.json({ base: "USD", rates: data.rates, cachedAt: now });
  } catch (err) {
    console.error("Exchange rate fetch error:", err);
    // DB-backed fallback (migration 217): fx_rates is seeded at migration time and
    // refreshed daily by fx-rate-refresh.service.ts — never a hardcoded literal that
    // goes stale between deploys. If the DB has no rows either, say so honestly.
    try {
      const dbRates = await storage.getLatestFxRates();
      if (dbRates) {
        return res.json({
          base: "USD",
          rates: dbRates.rates,
          cachedAt: dbRates.updatedAt ? new Date(dbRates.updatedAt).getTime() : Date.now(),
          fallback: true,
        });
      }
    } catch (dbErr) {
      console.error("Exchange rate DB fallback error:", dbErr);
    }
    res.status(503).json({ base: "USD", rates: null, error: "Exchange rates unavailable" });
  }
});

export default router;
