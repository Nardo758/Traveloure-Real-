import type { Express, RequestHandler } from "express";
import { followBuildDayCount } from "./services/ready-made-day-count";
import { liveBuildEditHook } from "./services/ready-made-live-copy.service";
import { applyAuthoredStopRules } from "@shared/ready-made-stop-rules";
import { refuseItemWrite, issuePaths } from "./services/item-write-refusal";
import { tripGetsRoutedLegs } from "./services/routing/plan-routed-legs.service";
import { enqueuePlanLegRecompute } from "./services/routing/plan-legs-queue";
import { decorateComparison, openSetSlotsForRun } from "./services/version-options.service";
import { type RunRecordContext } from "./services/optimizer-runs.service";
import { optimizerRunRecordsEnabled } from "./config/optimizer-runs.config";
import { versionPerOptionEnabled } from "./config/version-options.config";
import { activateTripTransport, getTripTransportLegs } from "./services/trip-transport-legs.service";
import { travelTimeServiceEnabled } from "./config/travel-time.config";
import { zodErrorBody } from "./utils/zod-error-body";
import express from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { getUserId, getDbRole } from "./utils/auth";
import { staffMayPassBlanketGuard } from "@shared/staff-permissions";
// ONE ownership predicate for a custom venue (ledger `2026-09-05-custom-venues-owner-scope`).
import { isCustomVenueOwner } from "./utils/custom-venue-owner";
import { isBusinessVerificationStatus } from "./utils/earner-verification";
import { OWNER_BOOKING_TRANSITIONS, ownerTransitionRefusal } from "./utils/booking-from-states";
import { applyOwnerDecline } from "./services/booking-owner-decline.service";
import { grantConciergeAdvisorOnAccept } from "./services/concierge-engagement.service";
// Ledger `2026-09-17-surfaces-acceptance-completion` — READ EXPOSURE ONLY. The three booking LISTS
// below carry the SAME two server derivations the single-booking GET already carries
// (`describeAcceptance`, `describeCompletionDeclaration`), so no surface has to restate an
// acceptance window or a dispute deadline on the client (§18 rule 1). No rail, no write, no column.
import { describeCompletionDeclaration } from "@shared/declared-completion-window";
import { tripDateRangeRefusal } from "@shared/trip-date-range";
import { blockedChangeSentence, datesShrinkConsequence } from "@shared/dates-shrink";
import { bannedCopyPromptLine } from "@shared/banned-copy";
import { declaredCompletionWindowDays } from "./config/completion-windows.config";
import { describeAcceptance } from "./services/booking-acceptance.service";
import { outOfBandFullyRefundedBookingIds, refundSummariesFor } from "./services/out-of-band-refund.service";
import { bookingReceiptFromRow } from "./services/booking-receipt";
import {
  normalizeGeneratedActivityDurationMinutes,
  normalizeGeneratedDayNumber,
  normalizeGeneratedEstimatedCost,
  validateGeneratedItineraryDateRange,
} from "./utils/generated-itinerary";
import * as messagingService from "./services/messages.service";
import { checkMessageRateLimit } from "./infrastructure/message-rate-limiter";
import { broadcastToUser } from "./websocket";
import { dispatchMessagingEvent } from "./automations/messaging/runtime";
import { dispatchProviderEvent } from "./automations/provider/runtime";
import { validateImageDataUrl } from "./utils/imageValidation";
import { strictRateLimiter } from "./infrastructure/rate-limiter";
import type { Server } from "http";
import { adminRateLimit, leadRoutingRateLimit, heavyReadRateLimit } from "./middleware/rateLimiter";
import { getSlowQueryLog, clearSlowQueryLog } from "./utils/queryTimer";
import { extractServiceLocation, ServiceLocationError } from "./utils/service-location";
import { deriveCityPatch } from "./utils/service-city";
import { accommodationCategoryId, isPropertyProductShape } from "./utils/property-category";
import { trackFunnelEvent } from "./utils/funnelTracker";
import fs from "fs";
import path from "path";
import { REORDER_BODY_ERROR, reorderDayNumber, reorderRefused } from "@shared/itinerary-reorder";
import { storage, ExpertApplicationExistsError, stampItemSourceClass, type BookingStatusNotification, type BookingStatusInTransaction } from "./storage";
// P0-1: the cover photo's stored prefix and its derived proxy path, spelled once.
import { coverProxyPath, MANAGED_COVER_PREFIX } from "@shared/listing-cover";
// P0-2: the staged-for-review envelope a route-stops save returns, composed once.
import { routeStopsReviewEnvelope } from "@shared/listing-route-stops";
// P0-8: the weekly availability window's one rule, shared with the editor that has to satisfy it.
import { AVAILABILITY_WINDOW_COPY, availabilityWindowValid } from "@shared/availability-window";
// P0-10: a deposit that is on must be one a checkout can actually read.
import { DEPOSIT_CONFIG_COPY, DEPOSIT_CONFIG_REFUSAL, depositConfigProblem } from "@shared/deposit-config";
import { withOccasionLabels } from "./services/occasion-label.service";
import { withToBookCounts } from "./services/plan-to-book-counts.service";
import { claimFreeDraft, promoteFreeDraft, releaseFreeDraft, freeDraftRefusalBody, FREE_DRAFT_REFUSAL_STATUS } from "./services/free-draft-cap.service";
import { isFreeDraftEligible } from "@shared/content-tiers";
import { freeDraftGemContext } from "@shared/share-projection";
import { admitItemCoordSource } from "@shared/item-coord-source";
import { assessServiceDeletion } from "./services/service-delete-guard.service";
import { itineraryItemRebuildDeletable } from "./services/itinerary-rebuild-guard";
import { splitTripMintBody, tripCreatedEventData } from "./services/trip-mint-entry";
import { checkMintEvent } from "./services/plan-event-mint.service";
import { resolveAiDraftModel } from "./services/ai-draft-model";
import { buildStubTripItinerary, isE2eAiStubEnabled } from "./services/ai-draft-stub";
import { buildTravelerFeePreview, type TravelerFeePreviewInputLine } from "./services/traveler-fee-preview.service"; // R144 (ledger 2026-09-27-service-fee-before-checkout)
import { resolveTripPassCoveredTripIds, tripPassCoversLine, lineFeeWaiverBasis, cartAddTripRefusal } from "./services/trip-pass-line-coverage.service"; // R148 (ledger 2026-09-27-trip-pass-waiver-per-line)
import { buildListingBuyActions, listingBuyFacts, resolveBuyerState, hasPublishedPrice, listingIsSellable, PRICELESS_LISTING_REFUSAL, requestOnlyListingRefusals, requestOnlyRefusalBody, requestOnlyCartLines, UNSELLABLE_LISTING_REFUSAL } from "./services/buy-action-payload"; // L23 (brief §11.5, ruling 9); refusal shared by the booking + cart rails (ledger 2026-09-13-cart-priceless-gap)
import type { BuyRefusalReason } from "@shared/buy-action"; // V-11 refusal vocabulary (ruling 9)
// D-11 (ledger 2026-09-15-d11-no-item-booking-exception): the named no-item classes, the ONE
// composer of their mark, and the refusal the item-referenceless birth rail answers with.
import {
  noItemBookingDetail,
  PLAN_BOOKING_NEEDS_CART_REFUSAL,
  type PlanBookingRefusalReason,
} from "@shared/no-item-booking";
import { BOOKING_CANCELLABLE_FROM_STATUSES, isBookingCancellable } from "@shared/booking-cancellation"; // §18b/§18 rule 1 — the ONE traveler-cancellation from-state list (ledger 2026-09-14-transport-card-cancel)
import { parseAiJsonObjectOrThrow } from "./utils/ai-json";
import {
  resolveAiDraftEligibility,
  aiDraftRefusalBody,
  itineraryItemNotPlanAnchor,
  AI_DRAFT_REFUSAL_STATUS,
} from "./services/ai-draft-eligibility";
import {
  materializeServiceAvailability,
  materializeDateRangeAvailability,
  repriceDateRangeAvailability,
  DATE_RANGE_MAX_NIGHTS,
  nightDatesInclusive,
} from "./services/availability-materializer.service";
import { dispatchBookingEvent } from "./automations/bookings/runtime";
import { api } from "@shared/routes";
// ONE derivation of the plan's party total, shared with the client (ledger
// `2026-09-05-slip-events-first-render`; CLAUDE.md Locked Decision 33 / §18 rule 1).
import { partyTotal, MAX_PARTY_COUNT } from "@shared/plan-vocabulary";
import { pendingPlanItemMarker } from "@shared/pending-plan-items";
// Ledger 90 (FP-5, X1): the ONE booking-visibility predicate shared by every console surface —
// see shared/booking-visibility.ts for why three tabs disagreed about one row.
import { isActionableBooking, isProvisionalBooking } from "@shared/booking-visibility";
import { IDENTITY_EDIT_FIELDS } from "@shared/edit-split";
import { z } from "zod";
import { setupAuth, registerAuthRoutes, isAuthenticated, setupFacebookAuth, setupEmailAuth, registerAppleAuthRoutes } from "./replit_integrations/auth";
import { refuseUnverifiedTravelerContact, refuseUnverifiedTravelerSender, requireVerifiedEmail } from "./services/verified-email-action-gate";
import { emailVerificationGate } from "./middleware/email-verification-gate";
import { isExpert, isProvider, isEarner, isEarnerOrPendingDraft } from "./middleware/role-rbac";
import { formatVendorAuditCsv } from "./utils/vendor-export";
import { projectVendorForDirectory } from "./utils/vendor-read-scope";
import { toPublicExpert, toPublicExperts } from "./utils/expert-read-scope";
import { toBookingService, toBookingProvider, toBookingTrip } from "./utils/booking-read-scope";
import { registerChatRoutes } from "./replit_integrations/chat/routes";
import { 
  users, helpGuideTrips, touristPlaceResults, touristPlacesSearches, 
  aiBlueprints, vendors, insertVendorSchema,
  insertLocalExpertFormSchema, insertServiceProviderFormSchema,
  insertProviderServiceSchema, insertServiceCategorySchema,
  insertServiceSubcategorySchema, insertFaqSchema,
  insertServiceTemplateSchema, insertServiceBookingSchema, createBookingRequestSchema, insertServiceReviewSchema,
  itineraryComparisons, itineraryVariants, itineraryVariantItems, itineraryVariantMetrics,
  userExperienceItems, userExperiences, providerServices, cartItems, trips,
  serviceBookings, serviceReviews, notifications, serviceProviderForms,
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
  adminNotifications,
  expertRequests,
  funnelEvents,
  bundleComponents,
  deliverableDownloads,
  resolveBookingMode,
  isBookingModeChosen,
  convertCartToItinerarySchema,
} from "@shared/schema";
import { notifyPlanChangeMovedStops } from "./services/plan-change-notice.service";
import {
  TAB_CONTENT_TYPE_MAP,
  TAB_AFFILIATE_CATEGORIES,
  SURFACE_DEFAULT_CONTENT_TYPES,
  SURFACE_DEFAULT_AFFILIATE_CATEGORIES,
  SURFACE_SLUGS,
} from "@shared/content-surface-map";
import { db } from "./db";
import { getPlatformFlag, FLAG_MAINTENANCE_MODE } from "./services/platform-flags";
import { applyPropertyLocationPrivacy } from "./services/property-location-privacy.service";
import { visibleGemCondition, visibleHappeningNowCondition } from "./services/gem-visibility";
import { filterOutAwayOwners } from "./services/content-query.service";
import { resolveMissingItemCoordinates } from "./services/trip-plan.service";
import { resolveMarketSlug } from "./services/trend-engine/operating-markets";
import { eq, and, or, ilike, sql, desc, count, ne, inArray, asc, isNull } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { toPublicListing } from "./utils/public-service-listing";
import { scoreKnowledgeProof, KNOWLEDGE_PROOF_QUESTIONS, type KnowledgeProofAnswerInput } from "./services/expertise-scoring.service";
import { saveApplicationClaims, stampNoNeighborhoodsAvailable } from "./services/neighborhood-claims.service";
// W2 (Trip-Canon Lane 1 Phase 1b): `cart_items` has exactly ONE writer — the projection module.
// Every cart write below goes through `cartProjection.*`; the functions are thin passthroughs to
// the storage layer, so behavior is identical to the pre-funnel code. Do not call
// storage.addToCart / updateCartItem / removeFromCart / clearCart / migrateGuestCart /
// replaceUserCartWithVariantItems directly from a route again, and never `db.insert(cartItems)`.
import * as cartProjection from "./services/cart-projection.service";
import { generateOptimizedItineraries, getComparisonWithVariants, selectVariant, type FixedCommitment, type TripPreferences } from "./itinerary-optimizer";
// Lane 5b: the Trip is the optimizer's baseline. Single expression of the ratified read-set.
import { loadTripOptimizerInputs, loadOptimizerCatalog } from "./services/optimizer-baseline.service";
// Phase 1c: the traveler's "build around THIS" pin is resolved here on the LIVE generate handler.
import { baselineItemsToAnchorStops, resolveOptimizerPinnedAnchor } from "./services/anchor-candidates";
import { paidPinFellBack, recordUnresolvedPaidPin } from "./services/paid-pin-resolution";
import { placeCustomPinBeforeCharge } from "./services/custom-pin-place";
import { groundAiItems } from "./services/slip-grounding.service";
import messagesRouter from "./routes/messages";
import conversationsRoutes from "./routes/conversations.routes";
import serviceQuotesRoutes from "./routes/service-quotes.routes";
import pushRoutes from "./routes/push.routes";
import guestPlansRoutes from "./routes/guest-plans.routes";
import liveHelpRoutes from "./routes/live-help.routes";
import planOptionSetsRoutes from "./routes/plan-option-sets.routes";
import { expertRequestSentProperties } from "./services/expert-door.service";
import expertDoorRoutes from "./routes/expert-door.routes";
import expertInboxQuestionsRoutes from "./routes/expert-inbox-questions.routes";
import { loadLiveStatus } from "./services/live-status.service";
import { liveListingTermsRefusal } from "@shared/live-availability";
import bookingComponentsRoutes from "./routes/booking-components.routes";
import { availableAtFor } from "./config/earnings-hold.config";
import { aiOrchestrator } from "./services/ai-orchestrator";
import { aiGenerationService } from "./services/ai-generation.service";
import { draftCityPromptFields } from "./services/travelpulse-traveler-projection";
import { draftServiceTranslation, isContentLocale, effectiveSourceLocale, CONTENT_LOCALES } from "./services/service-translation.service";
import { resolveCoverageGaps, resolveDemandBuckets, MIN_DEMAND_SIGNAL } from "./services/market-insights.service";
import { aiGeneratedItineraries, localExpertForms, expertAiTasks, aiInteractions, travelPulseTrending, travelPulseCities, travelPulseHappeningNow, serviceCategories, visaRequirementsCache, expertServiceOfferings, expertServiceCategories, cityNeighborhoods, travelPulseHiddenGems, providerNeighborhoodCoverage } from "@shared/schema";
import { coordinationService } from "./services/coordination.service";
import { vendorManagementService } from "./services/vendor-management.service";
import { budgetService, BudgetValidationError } from "./services/budget.service";
import { itineraryIntelligenceService } from "./services/itinerary-intelligence.service";
import { emergencyService } from "./services/emergency.service";
import { aiUsageService } from "./services/ai-usage.service";
import { complexityTier, buildAnchorPromptBlock, validateAnchorConflicts } from "./services/smart-sequencing.service";
import { daysWithinFlightWindows } from "./utils/draft-flight-windows";
import { placeholderMintDay } from "./services/trip-placeholder-dates";
import { logBannedCopyDrops, newBannedCopyDrops, reduceUncoveredEventActivities, withNormalizedTravelTitles } from "./utils/ai-draft-sanitize";
import { coveringEventsForTrip } from "./services/content-facts/covering-events";
import { seasonPromptLineForTrip } from "./services/content-facts/season-facts";
import { AI_MEAL_PROMPT_LINE, aiEventPromptLine } from "@shared/ai-place-text";
import { getOptimizeRunFee, resolveCoordinationFee, getAvailableCoordinationCreditCents, claimCoordinationCredit, releaseCoordinationCredit } from "./services/optimization-fee.service";
import { ensureTripAdvisorRow } from "./services/booking-actions.service";
import { authorizeExpertBookingRequest } from "./services/expert-booking-request-guard.service";
import { buildEventTimeline, getEventVendorGaps } from "./services/event-coordination.service";
import { trackAnthropicResponse } from "./services/ai-cost-tracker";
import { sanitizeAiContentFailure } from "./utils/ai-error-sanitizer";
import { revenueTrackingService } from "./services/revenue-tracking.service";
import { experienceTypes as experienceTypesTable, coordinationStates, coordinationFeeCredits, platformRevenue, refunds } from "@shared/schema";
// M2-1: the coordination fee refund records itself like every other refund on the platform.
import { recordAdminAudit } from "./services/admin-query.service";
// L2-1: the public-standing test for a listing's owner, shared with every other public read.
import { listingOwnerIsPublic } from "./services/public-listing-owner";
import { isExpertRole, isProviderRole, isAdminRole } from "@shared/roles";
import { isArtifactDelivery, SESSION_END_METHODS } from "@shared/service-fundamentals";
import { DELIVERABLE_READABLE_STATUSES, resolveDeliverable } from "@shared/acceptance-window";
import { resolvePublishVerification } from "./services/publish-verification.service";
import Stripe from "stripe";
import { getStripeSecretKey } from "./utils/stripe-key";
import { sharedCache } from "./services/shared-cache.service";
import { vaultAndStripItems } from "./services/affiliate-url-vault.service";
import { sanitizeUserForRole, sanitizeBookingForExpert, canSeeFullUserData, createPublicProfile, getDisplayName, redactContactInfo, pickPublicFields, EXPERT_APPLICATION_PUBLIC_FIELDS, omitFields } from "./utils/data-sanitizer";
import { offeringKeyUnrecorded } from "./services/offering-type-clamp";
import { sanitizeDeep } from "./utils/text-sanitizer";
import { normalizeDeclineReason } from "./utils/normalize-decline-reason";
import { transportLegs, sharedItineraries, mapsExportCache, expertUpdatedItineraries, affiliateProducts, contentRegistry } from "@shared/schema";
import { calculateTransportLegs, regenerateMapsUrlsFromLegs } from "./services/transport-leg-calculator";
import { buildGoogleNavUrl, buildAppleNavUrl } from "./services/maps-url-builder";
import { generateKml } from "./services/kml-generator";
import { generateGpx } from "./services/gpx-generator";
import { asyncHandler, NotFoundError, ValidationError, ForbiddenError } from "./infrastructure";
import instagramRoutes from "./routes/instagram";
import bookingsRoutes from "./routes/bookings";
import bookingActionsRoutes from "./routes/booking-actions";
import myItineraryRoutes from "./routes/my-itinerary.routes";
import transportHubRoutes from "./routes/transport-hub.routes";
import transportLegsRoutes from "./routes/transport-legs.routes";
import { resolveItemEventLink } from "./services/item-event-link.service";
import { resolveItemAffiliateLink } from "./services/item-affiliate-link.service";
import { authoredItemPriceRefusal } from "@shared/item-kind";
// D-14 (ruling 2026-09-15, ledger `2026-09-15-d14-quantity-is-units`): `cart_items.quantity` is
// UNITS of the listing (the price multiplier) and `cart_items.party_size` is the PARTY fact. Which
// question a cart rail admits is the ONE derivation in `@shared/cart-quantity`, called by all three
// write rails below so they cannot disagree (§18 rule 1).
import { archetypeAsks, resolveCartLineCounts, PINNED_UNIT_QUANTITY } from "@shared/cart-quantity";
import { isCartContentType, isAdmissibleContentId, pickCartContentMeta } from "@shared/cart-content-line";
import { enforceTripComparisonRetention } from "./services/comparison-retention.service";
// LD 41 (ledger `2026-09-05-trip-pass-run-gate`): the ONE optimizer run-authorization predicate,
// shared by the comparison create and regenerate handlers below.
import {
  resolveOptimizerRunAuthorization,
  logOptimizerRunBasis,
  type OptimizerRunAuthorizationDeps,
} from "./services/optimizer-run-authorization";
import type { OptimizerRunAuthorization } from "./services/optimizer-run-authorization";
import { optimizerRunTollPlan, recordOptimizerRunToll } from "./services/fee-ledger.service";
import { coversAction } from "./services/trip-entitlement.service";
import plancardRoutes from "./routes/plancard.routes";
import optimizationRoutes from "./routes/optimization.routes";
import travelerDoorsRoutes from "./routes/traveler-doors.routes";
import { conciergeRetiredMiddleware } from "./routes/concierge-retired";
import upsellRoutes from "./routes/upsell.routes";
import tripsRoutes from "./routes/trips.routes";
import { marketOpenDecisionFor } from "./services/market-open-gate";
import { waitlistPurchaseDecisionFor } from "./services/waitlist-purchase-gate";
import { TRAVELER_WAITLIST, TRAVELER_WAITLIST_MESSAGE } from "@shared/launch-signup";
import advisorRoutes from "./routes/advisor.routes";
import demandRoutes from "./routes/demand.routes";
import providerListingHealthRoutes from "./routes/provider-listing-health.routes";
import serviceAttestationsRoutes from "./routes/service-attestations.routes";
import marketsRoutes from "./routes/markets.routes";
import feedbackRoutes from "./routes/feedback.routes";
import handoffRoutes from "./routes/handoff.routes";
import versionsRoutes from "./routes/versions.routes";
import adminMarketsRoutes from "./routes/admin-markets.routes";
import adminAiKeysRoutes from "./routes/admin-ai-keys.routes";
import adminAiModelsRoutes from "./routes/admin-ai-models.routes";
import adminMarketBuilderRoutes from "./routes/admin-market-builder.routes";
import adminPlaceCoordsRoutes from "./routes/admin-place-coords.routes";
import experienceThemesRoutes from "./routes/experience-themes.routes";
import conciergeTaskKindRoutes from "./routes/concierge-task-kinds.routes";
import conciergeTaskLogRoutes from "./routes/concierge-task-log.routes";
import {
  admitConciergeListingWrite,
  admitDuplicatedConciergeListing,
  admitFromTemplateConciergeListing,
  commitConciergeTasks,
  conciergeListingExtras,
  loadListingConciergeTasks,
} from "./services/concierge-listing.service";
import { dedupedRequest, callWithCircuitBreaker } from "./utils/requestDeduplication";
import { aiFailureResponse, isNonRetryableAiError, reportAiUpstreamError } from "./services/ai-upstream-errors";
import adminRoutes from "./routes/admin.routes";
import cityKnowledgeRoutes from "./routes/city-knowledge.routes";
import { insertAccessAuditLog } from "./services/admin-query.service";
import expertsRoutes from "./routes/experts.routes";
import eaRoutes from "./routes/ea.routes";
import providerRoutes from "./routes/provider.routes";
import bookingModePromptRoutes from "./routes/booking-mode-prompt.routes";
import blogRoutes from "./routes/blog.routes";
import contentSourcesRoutes from "./routes/content-sources.routes";
import placePhotoBlocksRoutes from "./routes/place-photo-blocks.routes";
import kyotoGemCopyRoutes from "./routes/kyoto-gem-copy.routes";
import contentFactsRoutes from "./routes/content-facts.routes";
import storefrontRoutes from "./routes/storefront.routes";
import seoRoutes from "./routes/seo.routes";
import travelerProfileRoutes from "./routes/traveler-profile.routes";
import vacationRoutes from "./routes/vacation.routes";
import offeringRequestRoutes from "./routes/offering-requests.routes";
import reviewRepliesRoutes from "./routes/review-replies.routes";
// Sibling's statements router (mockup §06e) — landed on disk during this session; mounted here
// per the file-ownership split (sibling owns statements.routes.ts + provider/earnings.tsx only).
import statementsRoutes from "./routes/statements.routes";
import launchWaitlistRoutes from "./routes/launch-waitlist.routes";
import tickerRoutes from "./routes/ticker.routes";
import phoneDeliveryRoutes from "./routes/phone-delivery.routes";
import planShareRoutes from "./routes/plan-share.routes";
import planDatePollRoutes from "./routes/plan-date-poll.routes";
import contentInterestsRoutes from "./routes/content-interests.routes";
import shortLinksRoutes from "./routes/short-links.routes";
import launchPublicRoutes from "./routes/launch-public.routes";
import discoverRedirectRoutes from "./routes/discover-redirect.routes";
import readyMadeRoutes from "./routes/ready-made.routes";
import expertLocalEventsRoutes from "./routes/expert-local-events.routes";
import eventVenuesRoutes from "./routes/event-venues.routes";
import weekendDigestRoutes from "./routes/weekend-digest.routes";
import expertConsoleRoutes from "./routes/expert-console.routes";
import neighborhoodClaimsRoutes from "./routes/neighborhood-claims.routes";
import calendarRoutes from "./routes/calendar.routes";
import customersRoutes from "./routes/customers.routes";
import contentRoutes, { seedDatabase, registerDiscoveryRoutes, tripParticipantCreateSchema } from "./routes/content.routes";
import paymentsRoutes, { resolveItemBaseAmount, resolveCartSurcharges, resolveStayNightlyRates } from "./routes/payments.routes";
import { cartAmountDue, composeTravelerCharge } from "./services/traveler-charge";
import {
  FEE_SETTING_UNRESOLVED,
  isProviderBookingStatusRequest,
  resolvePayoutBlock,
} from "./services/provider-payout-block.service";
import crossSellRoutes from "./routes/cross-sell.routes";
import expertWorkspaceRoutes from "./routes/expert-workspace.routes";
import { createDMOCrawler } from "./content/scrapers/DMOCrawler";
import { ALL_DMO_SOURCES, getMarketGapSummary } from "./content/providers/DMOSourceRegistry";
import savedItemsRoutes from "./routes/saved-items.routes";
import serviceRequestsRoutes from "./routes/service-requests.routes";
import tripContextRoutes from "./routes/trip-context.routes";
import itineraryEmailPreferencesRoutes from "./routes/itinerary-email-preferences.routes";
import profilePhotoRoutes from "./routes/profile-photo.routes";
import planActivityRoutes from "./routes/plan-activity.routes";
import upcomingRoutes from "./routes/upcoming.routes";
import routingRoutes from "./routes/routing.routes";
import guestInvitesRoutes from "./routes/guest-invites";
import shareImagesRoutes from "./routes/share-images.routes";
import promoTextRoutes from "./routes/promo-text.routes";
import paymentMethodsRoutes from "./routes/payment-methods.routes";
import pricingRoutes from "./routes/pricing.routes";
import landingRoutes from "./routes/landing.routes";
import tripPassRoutes from "./routes/trip-pass.routes";
import tripCapabilitiesRoutes from "./routes/trip-capabilities.routes";
import occasionsRoutes from "./routes/occasions.routes";
import internalRoutes from "./routes/internal.routes";
import botRoutes from "./routes/bot.routes";
import botAdminRoutes from "./routes/bot-admin.routes";
import staffAdminRoutes from "./routes/staff-admin.routes";
import {
  insertTripParticipantSchema, 
  insertVendorContractSchema, 
  insertTripTransactionSchema,
  insertItineraryItemSchema,
  itineraryItemBookingInputsSchema,
  itineraryItemEventLinkSchema,
  itineraryItemAffiliateLinkSchema,
  insertTripEmergencyContactSchema,
  insertTripAlertSchema,
  insertProviderAvailabilityScheduleSchema,
  insertProviderBlackoutDateSchema,
  tripExpertAdvisors,
} from "@shared/schema";
import { sanitizeText } from "./utils/text-sanitizer";
import { sanitizeStringFields } from "./utils/text-sanitizer";

// ─── Commission constants & resolver (canonical source: server/services/commission.ts) ─
import {
  resolveExpertSharePct,
  PROCESSING_FEE_RATE,
  resolveCommissionRates,
  calcInsuranceFee,
  getConciergeBookingRate,
  getConciergeBookingCap,
  resolveConciergeBookingFee,
  resolveServiceOwnerShareRate,
  serviceCategorySlugToFeeCategory,
  type CommissionRates,
} from "./services/commission";
// 1C direct-lane repoint (docs/DECISIONS.md ruling 69 disposition 6) — the cart quote must price a
// direct provider line through the same D1 resolver /api/checkout charges it through.
import {
  resolveDirectProviderRate,
  pickOwnerShareRate,
} from "./services/direct-charge-rate.service";
// SS-5a attestation publish gate (docs/DECISIONS.md ruling 69 disposition 3) — beside the F2
// verification gate at the same three choke points; grandfathering is the transition condition.
import {
  resolveAttestationShape,
  readAffirmAttestationsField,
  validateAffirmKeys,
  checkAttestationPublishGate,
} from "./services/attestation-publish-gate.service";
// OC-A4 activation validation (ledger `2026-09-11-offering-activation-validation`): a listing may
// not go LIVE if `resolveOfferingCommerceContract` cannot say how it is sold. Scoped to
// transitions INTO active — rows already active are untouched by ruling.
import { checkOfferingActivationGate } from "./services/offering-activation-gate.service";
import { listingPriceGate, listingReviewReadiness } from "./services/listing-price-gate";
import { admitListingSaveIntent } from "@shared/listing-save-intent";
import { buildExpertApplicationTimeline, buildProviderApplicationTimeline } from "@shared/application-status";
import { readSupplyAccount, refuseUnapprovedListingWrite } from "./services/pending-supply-account";
// Migration 292 / ledger `2026-09-12-listing-names-its-expert-offering`: the ONE admission of
// `provider_services.expert_offering_type_key` off a request body (§19 allowlist), shared by the
// two `/api/provider/services` write rails below — never a second copy (§18 rule 1).
import { admitExpertOfferingTypeKey } from "./services/expert-offering-key.service";
import { admitListingTheme, recordThemeSuggestion } from "./services/experience-themes.service";
import { admitDeclaredArtifactDeliverable } from "./services/declared-artifact.service";
import { admitPriceBasis } from "./services/price-basis.service";
// The ONE booking-concierge predicate (ledger `2026-09-12-offering-key-is-canonical`) — see the
// cart quote below; it decides only which lines are concierge lines, never a rate or an amount.
import { resolveBookingConciergeItems } from "./services/booking-concierge.service";
// SS-5c protected-title soft warning (ruling 69 disposition 5) — advisory only, never a block.
import { detectProtectedTitleClaims } from "@shared/service-attestations";
import { listingBannedWording } from "./services/listing-banned-wording";
import { calculateCommission, BookingType } from "./utils/commissionCalculator";
// Ready-made authoring mode (brief §2): explicit present-value author check. Never getTripRole.
import { isTripAuthor } from "./utils/trip-authorship";
// The item-mutation predicate (LD 42 D17): the optimizer RUN is an item write and is authorized
// through THE SAME predicate every other item write uses — owner ‖ WRITE-status advisor
// (accepted/assigned, never pending) — not the logistics read tier.
import { verifyTripOwnership } from "./utils/trip-ownership";
// Canonical per-trip mutation authorization: owner ‖ trip-assigned expert ‖ trip author ‖
// audit-logged admin. Returns null when authorized, else the {status, message} to send.
import { authorizeTripLogistics } from "./utils/trip-logistics-auth";
import { isManagingEaForTrip } from "./services/ea-plan-delegate.service";
// Plan-approval mode-flip (migration 164, QA_PUNCH_LIST W2-A item 13): once the customer
// approves a delivered plan, the assigned expert's DIRECT item writes on that trip are refused —
// checked ONLY on the advisor/assigned-expert path, never for the owner or an authored-build author.
import { sanitizeInput } from "./utils/sanitize";
import { locationQueryMatches } from "@shared/location-match";
import { refuseIfComparisonApplyToCartDisabled } from "./config/comparison-apply-to-cart.config";

/** S1 (ledger `2026-10-09-s1-one-stay`): the stay pick after an Optimize run. Lazy; never throws (§15b). */
function scheduleStayPickLazy(tripId: string | null | undefined): void {
  if (!tripId) return;
  void import("./services/stay-pick.service").then((m) => m.scheduleStayPick(tripId)).catch(() => undefined);
}

// ─── Service-category → booking_fee_configs category mapping ─────────────────
// serviceCategories.slug values are detailed provider-category slugs (e.g.
// "transportation-logistics"). booking_fee_configs.category uses broader domain
// names ("transportation", "accommodation", …). This helper bridges the two.
// serviceCategorySlugToFeeCategory is imported from services/commission (one definition, §18 rule 1).

// verifyTripOwnership now comes from ./utils/trip-ownership — the shared single source of
// truth (it additionally handles raw-SQL snake_case rows and never throws). The local copy
// this file used to carry was the "duplicate implementation" the role-config map flagged.

/**
 * OWNER-tier gate for per-trip data an assigned expert must NEVER see or write
 * (L20 ratified tier table): money-between-people (transactions / budget / settle-up /
 * split), participant PII (bulk-invite), vendor-contract CREATION, and emergency-contact
 * WRITES. Same principal set as the canonical `authorizeTripLogistics` **minus the
 * assigned-expert branch** — it is deliberately composed from the same three branches the
 * neighbouring owner-gated handlers in this file use, not a new bespoke check:
 *
 *   owner (`verifyTripOwnership`) ‖ trip author (`isTripAuthor`) ‖ admin (audit-logged)
 *
 * A "friend"/participant principal is intentionally absent: no code path mints a
 * `trip_collaborators` friend row and `trip_participants.userId` is left NULL by the only
 * automated writer, so a participant is not an expressible principal today (L20 Part C).
 *
 * Returns `null` when authorized; otherwise the `{status, message}` the route should send.
 */
async function authorizeTripOwnerTier(
  tripId: string,
  userId: string | undefined | null,
  route: string,
): Promise<{ status: number; message: string } | null> {
  if (!userId) return { status: 401, message: "Not authenticated" };

  if (await verifyTripOwnership(tripId, userId)) return null;

  // Authoring mode (ready-made brief §2): the expert who AUTHORS this trip. Explicit named
  // check — deliberately NOT routed through getTripRole (known pre-launch bypass).
  if (await isTripAuthor(tripId, userId)) return null;

  // Admin: allowed, but audit-logged (interim, mirroring authorizeTripLogistics).
  const user = await storage.getUser(userId);
  if (isAdminRole(user?.role)) {
    console.log(
      `[audit] admin cross-trip owner-tier access actor=${userId} route=${route} tripId=${tripId}`,
    );
    return null;
  }

  return { status: 403, message: "Not authorized to access this trip" };
}

// Guards /api/trips/:id GET and PATCH: requires either an authenticated session
// OR a shareToken query param (guest link access). Does NOT validate the token
// against the trip here — that per-trip check still happens in the handler
// (isGuestWithToken). This only blocks fully-anonymous requests with neither
// a session nor a token, closing the null===null bypass at the middleware layer
// as a defense-in-depth backstop to the handler-level null-guards.
function requireAuthOrShareToken(req: any, res: any, next: any) {
  const hasSession = typeof req.isAuthenticated === "function" && req.isAuthenticated();
  const hasToken = typeof req.query?.token === "string" && req.query.token.length > 0;
  if (!hasSession && !hasToken) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

// F2 publish-verification gate (role-aware; ratified Aug 10 2026 — see QA_PUNCH_LIST.md P0).
// Shared by POST /api/provider/services, PATCH /api/provider/services/:id, PATCH
// /api/expert/services/:id/status (target "active"), and admin approval (server/routes/
// admin.routes.ts) — every publish-adjacent enforcement point resolves through the SAME
// predicate so the two call sites this gate originally had cannot drift the way they did
// before this fix (be78a9c introduced two hand-copied, provider-only checks that also
// blocked every expert), and so the P0 class (gate correct but unreachable through the
// paths that actually go live) cannot recur.
//
// The branch logic itself lives in ONE place: resolvePublishVerification
// (server/services/publish-verification.service.ts). This function only shapes that
// result into the 403 body/message pair, keeping the existing wire format (and the 11
// f2-verification-gate.http proofs) unchanged.
//
// Role is resolved with a DB lookup on the session user id inside the resolver — the same
// pattern `requireAdmin` uses (server/routes.ts ~:8861) — never `req.user.role`/
// `req.user.claims.role`, which is a stale session snapshot (CLAUDE.md §2).
// Returns null when the caller may proceed; otherwise the exact { status, body } to send.
async function checkPublishVerificationGate(
  userId: string
): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const verification = await resolvePublishVerification(userId);
  if (verification.ok) return null;

  if (isProviderRole(verification.role)) {
    return {
      status: 403,
      body: {
        message: "Identity and business verification must be complete before publishing an offering. Complete verification in your provider status page.",
        code: "VERIFICATION_GATE",
        identityVerified: verification.identityVerified,
        businessVerified: verification.businessVerified,
      },
    };
  }

  if (isExpertRole(verification.role)) {
    return {
      status: 403,
      body: {
        message: "Identity verification must be complete before publishing an offering. Complete verification in your expert status page.",
        code: "VERIFICATION_GATE",
        identityVerified: verification.identityVerified,
        businessVerified: null, // not applicable — experts have no business-verification check
      },
    };
  }

  // Role in neither family (executive_assistant, plain user, unknown) — default-deny.
  return {
    status: 403,
    body: {
      message: "Identity verification must be complete before publishing an offering.",
      code: "VERIFICATION_GATE",
      identityVerified: false,
      businessVerified: null,
    },
  };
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

// Helper function to map Fever categories to TravelPulse event types
function mapFeverCategoryToEventType(category: string): string {
  const categoryMap: Record<string, string> = {
    'experiences': 'cultural',
    'concerts': 'cultural',
    'theater': 'cultural',
    'exhibitions': 'cultural',
    'festivals': 'cultural',
    'nightlife': 'nightlife',
    'food-drink': 'culinary',
    'sports': 'sports',
    'wellness': 'wellness',
    'tours': 'cultural',
    'classes': 'cultural',
    'family': 'family',
  };
  return categoryMap[category] || 'other';
}

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// sanitizeInput: the ONE canonical copy lives in server/utils/sanitize.ts (board #1318).

// Sanitize all string fields in a plain object, including every nested array and object.
// Delegates to the exported, tested sanitizeDeep (server/utils/text-sanitizer.ts) so that
// the recursion is exercised by unit tests independently of this route module.
function sanitizeObject<T extends Record<string, any>>(obj: T): T {
  return sanitizeDeep(obj) as T;
}

// Note: knowledgeProofAnswers[].answer is sanitized by sanitizeObject (via sanitizeDeep),
// which recurses into JSONB arrays and objects and applies sanitizeText to every nested string.
// The unit tests in server/utils/__tests__/text-sanitizer.test.ts verify this path explicitly.

// Migration 151 (§17 Product Builder): bundle_components.component_service_id is
// ON DELETE RESTRICT — a service that sits inside a bundle cannot be deleted until it is
// removed from the bundle. Postgres surfaces that as FK violation 23503; translate it into
// an honest 409 naming the containing bundle(s) instead of an opaque 500. Returns true
// when the response was sent (the error was this case), false to fall through.
async function respondIfServiceInBundle(err: any, serviceId: string, res: any): Promise<boolean> {
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23503") return false;
  const rows = await db
    .select({ serviceName: providerServices.serviceName })
    .from(bundleComponents)
    .innerJoin(providerServices, eq(bundleComponents.bundleServiceId, providerServices.id))
    .where(eq(bundleComponents.componentServiceId, serviceId));
  // A 23503 from some other referencing table (not bundle membership) falls through.
  if (rows.length === 0) return false;
  res.status(409).json({
    message: "This service is part of a bundle — remove it from the bundle(s) before deleting it.",
    bundles: rows.map((r) => r.serviceName),
  });
  return true;
}

// ── Lane 5b: the honest dead-end when a signed-in caller's TRIP has nothing to optimize ─────
// The optimizer reads the Trip now (docs/briefs/L5-optimizer-repoint-brief.md, ratified
// Jul 31 2026). A user who built a cart signed-out, signed up, and hit Optimize has a full cart
// and an empty trip. Silently reading their cart instead would rebuild exactly the dual-source
// ambiguity the reconcile dissolved, so the server says so specifically and points at the real
// fix — `POST /api/cart/convert-to-itinerary` (W3-fixed) materialises the cart onto the trip.
//
// The `cart_items` touch here is an EXISTENCE PROBE, not a baseline read: it selects one id, joins
// nothing, and its result can only ever choose between two error/no-op paths — it never reaches
// the optimizer. The cart⋈provider_services baseline read is guest-only (see the create handler).
// Convention mirrors `respondIfServiceInBundle` above: returns true when the response was sent.
async function respondIfCartAwaitsConversion(userId: string, res: any): Promise<boolean> {
  const [pending] = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.userId, userId))
    .limit(1);
  if (!pending) return false;
  res.status(409).json({
    error: "trip_empty_convert_cart",
    message:
      "There's nothing on this trip to optimize yet, but your cart isn't empty. Add your cart to the trip first, then run the optimization.",
  });
  return true;
}

// ── Lane 5a Defect 1: the paid-optimization gate ────────────────────────────────────────────
// HARVESTED per §9 from the mount-order-dead twin that lived in `server/routes/trips.routes.ts`
// (that copy carried the gate; this inline copy wins the path race and did NOT, so the costly
// `generateOptimizedItineraries` LLM run was free to anyone authenticated). The twin's colliding
// `POST /api/itinerary-comparisons` handler is deleted in the same change — no born-dead duplicate.
//
// §14: every input to the decision is server-derived — the event type comes from the trip/experience
// row, the required amount from `getFee` (config), and the acting user from the session. The client
// supplies only the PaymentIntent id, which is then verified against Stripe.
const stripeForOptimization = new Stripe(getStripeSecretKey() || "", {
  apiVersion: "2024-12-18.acacia" as any,
});

// LD 41: the free-re-run window moved to `optimizer-run-authorization.ts` with the rest of the
// run decision — one clock, one predicate, two callers (§18 rule 1). It is imported at the top of
// this file; nothing here re-declares it.

type OptimizationPaymentCheck =
  | { ok: true }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * THE optimizer's price for one target — the ONE derivation the payment verifier and the toll
 * record both read (§18 rule 1): the target's event type from the DB (never PI metadata, never a
 * body), its complexity tier, and `getFee` (table `optimization_fees`, §8 — no literal here).
 * `null` = no target at all: a run with nothing to price has no price, and none is guessed (§13).
 */
async function resolveOptimizationFeeForTarget(target: {
  tripId?: string | null;
  userExperienceId?: string | null;
}): Promise<{ eventType: string | null; tier: string; priceCents: number; isDisabled: boolean } | null> {
  if (!target.tripId && !target.userExperienceId) return null;
  const eventType = target.tripId
    ? ((await storage.getTripEventType(target.tripId)) ?? undefined)
    : ((await storage.getExperienceTypeSlugByExperienceId(target.userExperienceId!)) ?? undefined);
  const tier = complexityTier(eventType);
  const { priceCents, isDisabled } = await getOptimizeRunFee(eventType, tier);
  return { eventType: eventType ?? null, tier, priceCents, isDisabled };
}

/**
 * Record one AUTHORIZED optimizer run's toll in `fee_ledger` (ruling `2026-09-25-planning-tolls`).
 * ONE implementation, two callers — create and regenerate (§18 rule 1). Never throws (§15b): a
 * ledger write may never break the run it records.
 *
 *   - paid, fresh PaymentIntent (`claimRequired`) ⇒ one fee row keyed on that PaymentIntent, at the
 *     resolver's price — which the payment verifier below just proved IS the charged amount;
 *   - paid, reusing the comparison's recorded payment ⇒ NOTHING: not a new charge;
 *   - Trip Pass / free re-run ⇒ fee + `fee_waiver` naming `covered_by`, keyed on a run id minted
 *     here, because regenerate re-runs the same comparison id (decision-maker ruling, 2026-09-25).
 * A run with no target, a disabled fee or no positive price writes nothing (§13).
 */
async function recordOptimizerRunTollFor(
  runAuth: Extract<OptimizerRunAuthorization, { authorized: true }>,
  ctx: { comparisonId: string; tripId?: string | null; userExperienceId?: string | null; actor: string },
): Promise<{ tollRunId: string | null }> {
  // A9 (§N2): the toll's run id is returned so the run record can name it (`toll_run_id`); a paid
  // run's toll is keyed on its PaymentIntent, which the record carries separately. NULL = no toll row.
  let tollRunId: string | null = null;
  try {
    const plan = optimizerRunTollPlan(runAuth, randomUUID);
    if (!plan) return { tollRunId };
    const fee = await resolveOptimizationFeeForTarget(ctx);
    if (!fee || fee.isDisabled) return { tollRunId };
    await recordOptimizerRunToll({
      comparisonId: ctx.comparisonId,
      tripId: ctx.tripId ?? null,
      userExperienceId: ctx.userExperienceId ?? null,
      eventType: fee.eventType,
      tier: fee.tier,
      priceCents: fee.priceCents,
      actor: ctx.actor,
      ...plan,
    });
    if ("runId" in plan) tollRunId = plan.runId;
  } catch (err: any) {
    console.error("[optimizer-toll] toll record failed (non-fatal):", err?.message);
  }
  return { tollRunId };
}

/**
 * A9 (§N2, ledger `2026-09-30-a9-run-records`): the record context the generator stamps on the run it
 * is about to make — the authorization basis from the ONE run predicate, the PaymentIntent only for a
 * paid run, the toll's run id. Undefined with the flag off or an unauthorized run (nothing recorded).
 */
function runRecordFor(
  runAuth: OptimizerRunAuthorization,
  ctx: { tripId: string | null; comparisonId: string; createdBy: string; tollRunId: string | null },
): RunRecordContext | undefined {
  if (!optimizerRunRecordsEnabled() || !runAuth.authorized) return undefined;
  return {
    tripId: ctx.tripId,
    comparisonId: ctx.comparisonId,
    basis: runAuth.basis,
    paymentIntentId: runAuth.basis === "paid" ? runAuth.optimizationPaymentId : null,
    tollRunId: ctx.tollRunId,
    createdBy: ctx.createdBy,
  };
}

/**
 * Verify a client-supplied optimization PaymentIntent before the optimizer is allowed to run.
 * Ported verbatim-in-spirit from the dead twin: reuse rejection, concrete target, Stripe
 * `status === 'succeeded'`, PI→user binding, PI type, PI→target binding, and a re-derived
 * fee-vs-PI-amount check (anti-tampering by server-side recompute — never an allow-list of amounts).
 */
async function verifyOptimizationPayment(params: {
  userId: string;
  optimizationPaymentId: string;
  tripId?: string;
  userExperienceId?: string;
}): Promise<OptimizationPaymentCheck> {
  const { userId, optimizationPaymentId, tripId, userExperienceId } = params;

  // Reject reuse: this PI must not already be tied to another comparison.
  const alreadyUsed = await storage.getComparisonByOptimizationPaymentId(optimizationPaymentId);
  if (alreadyUsed) {
    return {
      ok: false,
      status: 409,
      body: {
        error: "payment_already_used",
        message: "This optimization payment has already been used. Please start a new optimization.",
      },
    };
  }

  // Require a concrete target when using a payment.
  if (!tripId && !userExperienceId) {
    return {
      ok: false,
      status: 400,
      body: { error: "target_required", message: "Provide tripId or userExperienceId for paid optimization." },
    };
  }

  try {
    const pi = await stripeForOptimization.paymentIntents.retrieve(optimizationPaymentId, {
      expand: ["latest_charge"],
    });
    if (pi.status !== "succeeded") {
      return { ok: false, status: 402, body: { error: "payment_not_confirmed", message: "Optimization payment has not been confirmed." } };
    }
    const { refundedCentsOnPaymentIntent } = await import("./services/stripe-payment.service");
    if (refundedCentsOnPaymentIntent(pi) > 0) {
      return {
        ok: false,
        status: 402,
        body: {
          error: "payment_refunded",
          message: "This payment was refunded, so it can't be used for another run. You can start Optimize again whenever you're ready.",
        },
      };
    }
    if (pi.metadata?.userId && pi.metadata.userId !== userId) {
      return { ok: false, status: 403, body: { error: "payment_belongs_to_another_user" } };
    }
    if (pi.metadata?.type !== "optimization_fee") {
      return { ok: false, status: 402, body: { error: "invalid_payment_type" } };
    }
    // Strict PI-to-target binding: PI metadata target must match the request target.
    const piTargetTrip = pi.metadata?.targetTripId || undefined;
    const piTargetExp = pi.metadata?.targetExperienceId || undefined;
    if (piTargetTrip && piTargetTrip !== tripId) {
      return { ok: false, status: 402, body: { error: "payment_target_mismatch", message: "Payment was issued for a different trip." } };
    }
    if (piTargetExp && piTargetExp !== userExperienceId) {
      return { ok: false, status: 402, body: { error: "payment_target_mismatch", message: "Payment was issued for a different experience." } };
    }
    // Re-derive the expected fee from the actual resource (not PI metadata), through the single
    // fee resolver so admin event-type overrides pass validation (§8 — no rate/amount literals here).
    const { priceCents: requiredCents, isDisabled: feeDisabled } = (await resolveOptimizationFeeForTarget({
      tripId,
      userExperienceId,
    }))!;
    if (feeDisabled) {
      return {
        ok: false,
        status: 402,
        body: { error: "ai_concierge_disabled", message: "Platform Concierge is currently disabled for this experience type." },
      };
    }
    if (pi.amount !== requiredCents) {
      return {
        ok: false,
        status: 402,
        body: { error: "payment_amount_mismatch", message: "Payment amount does not match the required fee for this resource." },
      };
    }
    return { ok: true };
  } catch (stripeErr: any) {
    if (stripeErr?.statusCode || stripeErr?.type === "StripeInvalidRequestError") {
      return { ok: false, status: 402, body: { error: "payment_verification_failed", message: stripeErr.message } };
    }
    throw stripeErr;
  }
}

/**
 * The production wiring for the shared run-authorization predicate (LD 41). Three server-side
 * reads, nothing else: the trip's entitlement (`coversAction` — the SAME call the charge point in
 * `optimization.routes.ts` makes, so the two gates cannot disagree about a covered trip), the
 * caller's own recent-run clock, and the Stripe verification above. Declared ONCE and shared by
 * both call sites so neither can quietly wire a different set (§18 rule 1).
 */
const optimizerRunAuthorizationDeps: OptimizerRunAuthorizationDeps = {
  tripPassCoversRun: (tripId) => coversAction(tripId, "optimizer_run"),
  verifyPayment: verifyOptimizationPayment,
};

// hint: Logic changed on both sides. Requires understanding intent of each change.
/**
 * D-14 / ruling 83: read a `partySize` off a cart write body. ONE parser for all three cart write
 * rails (`POST /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/:id`) so the three cannot
 * validate the same field three ways (§18 rule 1).
 *
 * Three OUTCOMES, deliberately distinct (§13): the key was ABSENT (do not touch a saved answer),
 * the key was an explicit `null` (the traveler cleared it — "never told us" again), or it is a
 * positive integer. Anything else is refused rather than coerced. No amount or rate is derived
 * from it anywhere (§14) — it is a booking input like `scheduledDate`.
 */
function readCartPartySize(
  body: any,
): { ok: true; present: boolean; value: number | null } | { ok: false; message: string } {
  if (!body || !Object.prototype.hasOwnProperty.call(body, "partySize")) {
    return { ok: true, present: false, value: null };
  }
  const raw = body.partySize;
  if (raw === null) return { ok: true, present: true, value: null };
  const n = typeof raw === "number" ? raw : parseInt(String(raw), 10);
  if (!Number.isInteger(n) || n < 1 || n > 100000) {
    return { ok: false, message: "partySize must be a positive integer, or null to clear" };
  }
  return { ok: true, present: true, value: n };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Auth setup
  try {
    await setupAuth(app);
    app.use(emailVerificationGate);
    registerAuthRoutes(app);
    setupFacebookAuth(app);
    setupEmailAuth(app);
    registerAppleAuthRoutes(app);
  } catch (error) {
    console.warn("Auth setup failed (OK for development):", (error as Error).message);
    // Continue without auth - public routes will still work
  }

  // ─── Admin API backstop: default-deny on /api/admin/* ──────────────────────
  // Root-cause fix for the leak class: admin protection was per-endpoint opt-in
  // with no backstop, so routes leaked when a guard was forgotten (POST
  // /api/admin/fee-config was world-writable — any authed user could rewrite the
  // platform's fee/commission splits). This middleware runs BEFORE every admin
  // route is registered below (inline routes here and the mounted adminRoutes
  // router alike), so it covers all /api/admin/* regardless of which router
  // ultimately handles the request. Role is read from a DB lookup on the
  // authenticated session — never a request-supplied value — and it fails
  // closed (401 unauth / 403 non-admin / 500 on lookup error). Existing
  // per-endpoint checks are left in place as harmless belt-and-suspenders.
  const adminApiGuard = async (req: any, res: any, next: any) => {
    try {
      if (typeof req.isAuthenticated !== "function" || !req.isAuthenticated()) {
        return res.status(401).json({ message: "Authentication required" });
      }
      const uid = getUserId(req)!;
      const user = uid
        ? await db.select().from(users).where(eq(users.id, uid)).then((r) => r[0])
        : undefined;
      // Admin passes every /api/admin route. support and moderator pass only the
      // routes on the staff permission map. Every other path — payouts, refunds,
      // fees, deletes — stays admin-only. Per-route checks on those paths are unchanged.
      if (!user || !staffMayPassBlanketGuard(user.role, req.method, req.originalUrl || req.path)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      // #1434 — account STATUS, checked after the role so a non-admin's answer is unchanged.
      // This guard is the ONLY gate on 15 of the 248 /api/admin/* routes (six of them
      // mutations: POST /api/admin/markets, its refresh-geography sibling, the three
      // demand-onepager writes and PATCH /api/admin/service-requests/:id) — every other admin
      // route also carries `isAuthenticated`, which has refused a deleted or suspended account
      // since it was written. Both siblings that answer this same question already do it:
      // `isAuthenticated` (replitAuth.ts) refuses deleted AND suspended, and `requireAdminLocal`
      // (admin.routes.ts) refuses suspended with a comment saying exactly why — "Routes that skip
      // isAuthenticated and use only requireAdminLocal would otherwise let a suspended admin's
      // stale session reach handler logic." That reasoning is true of the blanket guard too; it
      // was the one of the three that never got the check (§18 rule 1 — one question, one answer).
      // Not theoretical: the suspend handler's session purge is deliberately NON-FATAL
      // (admin.routes.ts, "session purge failed (non-fatal)"), so a surviving session is a state
      // the code already admits can happen.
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
      // Slice 0: the DB role this guard just read travels with the request, so a handler's market scope
      // (`staffMayActOn`) and its audit row's actorRole read the same answer, never the session's claims.
      req.staffActor = { id: user.id, role: user.role };
      return next();
    } catch (err) {
      console.error("adminApiGuard error:", err);
      return res.status(500).json({ message: "Authorization check failed" });
    }
  };
  app.use("/api/admin", adminApiGuard);

  // A live ready-made stays on sale as approved while its author edits the build (migration 483 part A): what is on
  // sale is frozen before an author's write to their own build, and the edit is marked for review. Grants nothing.
  app.use(liveBuildEditHook(getUserId, async (listingId) => {
    const [{ tryLightPublish }, { readyMadeGate }] = await Promise.all([import("./services/ready-made-review.service"), import("./routes/ready-made.routes")]);
    return tryLightPublish(listingId, readyMadeGate as any);
  }));

  // ─── Maintenance mode gate ──────────────────────────────────────────────────
  // When the admin flips the "Maintenance Mode" switch on /admin/system
  // (platform_settings.maintenance_mode = 'true'), block non-admin API access
  // with a 503. Exemptions so the platform stays administrable:
  //   - /api/auth/* and /api/login|logout|callback — admins must be able to sign in
  //   - /api/admin/* — the admin panel itself (adminApiGuard above already
  //     enforces the admin role for this prefix)
  //   - authenticated admins on any route
  // Flag reads are cached (see platform-flags.ts); the role lookup only runs
  // while maintenance mode is active.
  app.use(async (req: any, res: any, next: any) => {
    const p: string = req.path;
    if (!p.startsWith("/api")) return next();
    if (
      p.startsWith("/api/auth") ||
      p.startsWith("/api/login") ||
      p.startsWith("/api/logout") ||
      p.startsWith("/api/callback") ||
      p.startsWith("/api/admin")
    ) {
      return next();
    }
    try {
      const enabled = await getPlatformFlag(FLAG_MAINTENANCE_MODE, false);
      if (!enabled) return next();
      const userId = getUserId(req)!;
      if (userId) {
        const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
        if (isAdminRole(user?.role)) return next();
      }
      return res.status(503).json({
        maintenance: true,
        message: "The platform is temporarily down for maintenance. Please try again shortly.",
      });
    } catch (err) {
      // Fail open — a flag/DB read error must not take the whole API down.
      console.error("[maintenance] gate check failed, allowing request:", err);
      return next();
    }
  });

  // ─── Expert / Provider self-service RBAC backstop ──────────────────────────
  // Mirrors the admin guard pattern above. Protects all /api/expert/* and
  // /api/provider/* self-service endpoints so that a regular "user" role account
  // cannot reach expert or provider data even by hitting the API directly.
  //
  // Public/application paths are explicitly excluded:
  //   - /api/expert/application-status  — users checking their own application
  //   - /api/expert/offering-types      — public catalog (no auth needed)
  //   - /api/expert/:id/tip             — regular users tipping an expert
  //   - /api/provider/application-status — users checking their provider application
  //
  // All other /api/expert/* and /api/provider/* routes require the matching role.
  const EXPERT_SELF_SERVICE_PREFIXES = [
    "/api/expert/neighborhoods",
    "/api/expert/profile-notes",
    "/api/expert/profile",
    "/api/expert/photo",
    "/api/expert/selected-services",
    "/api/expert/specializations",
    "/api/expert/service-listings",
    "/api/expert/earnings",
    "/api/expert/tips",
    "/api/expert/referrals",
    "/api/expert/affiliate-earnings",
    "/api/expert/revenue-optimization",
    "/api/expert/services",
    "/api/expert/dashboard",
    "/api/expert/analytics",
    "/api/expert/knowledge-nuggets",
    "/api/expert/assigned-trips",
    "/api/expert/neighborhood-claims",
    // Blog signing (ledger `2026-09-27-blog-lifecycle`): only an expert ever signs a byline.
    "/api/expert/blog",
    // Ask-a-local questions (work plan L1-13): the feed and the answer rail are expert-only.
    "/api/expert/inbox",
  ];
  const PROVIDER_SELF_SERVICE_PREFIXES = [
    "/api/provider/verification-status",
    "/api/provider/request-verification-review",
    "/api/provider/dashboard",
    "/api/provider/analytics",
    "/api/provider/earnings",
  ];
  // GAP 1 fix (expert-loop object-flow audit, Jul 30 2026): `/api/provider/services` is CLAUDE.md
  // §5's single shared offering-creation endpoint for BOTH roles (ServiceForm posts here for
  // role="expert" and role="provider" alike) — it does NOT belong under the provider-only
  // PROVIDER_SELF_SERVICE_PREFIXES gate. Kept as its own prefix, gated by
  // `isEarnerOrPendingDraft` (earner, admin, or an open application saving a draft).
  // `isEarner` itself stays a hard role gate — POST /api/vendors still refuses role user.
  // Handlers still refuse publish. A plain user with no application is still refused here.
  const EARNER_SELF_SERVICE_PREFIXES = [
    "/api/provider/services",
  ];
  app.use((req: any, res: any, next: any) => {
    if (req.method === "OPTIONS") return next();
    const p: string = req.path;
    const matchesPrefix = (prefixes: string[]) =>
      prefixes.some((prefix) => p === prefix || p.startsWith(prefix + "/"));
    if (matchesPrefix(EARNER_SELF_SERVICE_PREFIXES)) return isEarnerOrPendingDraft(req, res, next);
    if (matchesPrefix(EXPERT_SELF_SERVICE_PREFIXES)) return isExpert(req, res, next);
    if (matchesPrefix(PROVIDER_SELF_SERVICE_PREFIXES)) return isProvider(req, res, next);
    next();
  });

  // Chat / Conversations routes (GET/POST/PATCH/DELETE /api/conversations)
  registerChatRoutes(app);

  // The canonical service templates, the booking_fee_configs default row and the canonical
  // expert_service_offerings used to be seeded here, unlocked, on every boot. They now run inside the boot
  // seeding lock (ledger `2026-10-18-boot-reference-seeding`): server/seeds/canonical-service-templates.seed.ts.

  // Pricing display bundle (Phase 1 of the /pricing rebuild lane) — public, read-only.
  app.use(pricingRoutes);

  // Landing hero bento (landing-build lane Phase 1) — public, read-only, honest-null legs.
  app.use(landingRoutes);
  // Trip Pass purchase/status (ruling 2026-08-29-trip-pass).
  app.use(tripPassRoutes);
  // CAP-1: the trip capabilities read, mounted beside the Trip Pass routes.
  app.use(tripCapabilitiesRoutes);

  // Instagram API routes
  app.use("/api/instagram", instagramRoutes);

  // Bookings API routes - Stripe payments, availability, pricing
  app.use("/api/bookings", bookingsRoutes);

  // Booking Actions API routes - Expert Review, Save, Share
  app.use("/api", bookingActionsRoutes);
  app.use("/api/messages", messagesRouter);

  // Contact rails — CLAUDE.md Locked Decision 40 (ledger `2026-09-05-user-id-is-internal`).
  // `POST /api/conversations/start` addresses an earner by handle / service / booking and resolves
  // the recipient SERVER-SIDE; `GET /api/admin/conversations` indexes threads by that context and
  // rides §2's blanket `adminApiGuard`, mounted above at line ~663. Declares full `/api/...` paths
  // internally, so it is mounted without a prefix. Registered AFTER `registerChatRoutes` (line
  // ~766), which owns the unrelated AI-assistant `/api/conversations` family; the paths do not
  // collide (that router has no POST `/api/conversations/start`).
  app.use(conversationsRoutes);

  // Custom quotes — punchlist D-28..D-31 (ledger `2026-09-15-d28-d31-service-quotes`). A quote is
  // a `service_quotes` row with an expiry; the request creates NO booking, and acceptance is an
  // atomic claim that mints through the EXISTING birth-rail writer with the quote's amount as the
  // server-derived total (§14/§15). Declares full `/api/...` paths; mounted without a prefix.
  app.use(serviceQuotesRoutes);
  app.use(pushRoutes);
  // GATE-1B (ledger 2026-11-04-gate1b-guest-plan): the waitlist-mode guest plan rails.
  app.use(guestPlansRoutes);
  app.use(liveHelpRoutes);
  // Track A step A3 (ledger `2026-09-29-a3-option-sets`): comparisons on the plan and M8's promote.
  app.use(planOptionSetsRoutes);
  // The expert door (ledger `2026-09-29-expert-door`): help-level card and the gated picker.
  app.use(expertDoorRoutes);
  app.use(expertInboxQuestionsRoutes);
  // ledger `2026-09-17-surfaces-quotes-settlement`: the ONE read of a purchased bundle's
  // components + its settlement (GET /api/bookings/:id/components). Read-only; every action on
  // those surfaces still calls the existing component rails.
  app.use(bookingComponentsRoutes);

  // My Itinerary routes - final itinerary view with smart sequencing
  app.use(myItineraryRoutes);

  // Transport Hub routes - booking interface for transport legs
  app.use(transportHubRoutes);

  // Trip-scoped transport legs (§18 L4 "BOTH", migration 154): the engine PROPOSES legs for an
  // expert-built trip, the expert CONFIRMS/EDITS, and only confirmed legs reach traveler surfaces.
  // POST …/generate + PATCH/DELETE …/:legId only — the GET on the same base path is served by the
  // pre-existing live handler in trips.routes.ts (extended in place; §9 no-shadow rule).
  app.use(transportLegsRoutes);

  // PlanCard routes - change tracking, comments, structured day data
  app.use(plancardRoutes);

  // Advisor Phases 2-4: route-efficiency (straight-line optimize-order comparison),
  // stay-anchor (platform-first lodging near the trip's located-item centroid), and on-demand
  // narration (cached per tripId, planHash staleness key). Full paths declared in the router.
  app.use(advisorRoutes);

  // Demand tab / Trending rail / Business Advisor (ratified §10/§11/§12 build, migration 189's
  // append-only demand_signal_events): GET /api/me/demand-signals + POST/GET
  // /api/me/business-advisor. `logDemandSignal` (its named export) is the one writer used by
  // advisor.routes.ts and content.routes.ts.
  app.use(demandRoutes);

  // Market geography (CLAUDE.md §20b): public DB-first read for the client geography layer,
  // and the admin "Add market" flow (paths under /api/admin/markets — §2 blanket requireAdmin
  // on the /api/admin prefix is the auth).
  app.use(marketsRoutes);
  // Feedback at the moments it means something (ledger 2026-10-04-feedback-phase-a).
  app.use(feedbackRoutes);
  app.use(handoffRoutes);
  // Surface step 5: the versions board — read, per-day apply, day re-time (R-ac).
  app.use(versionsRoutes);
  app.use(adminMarketsRoutes);
  app.use(adminAiKeysRoutes);
  app.use(adminAiModelsRoutes);
  app.use(adminMarketBuilderRoutes);
  // LG-1: admin-entered routing coordinates (§2 blanket guard on /api/admin).
  app.use(adminPlaceCoordsRoutes);
  app.use(experienceThemesRoutes);
  app.use(conciergeTaskKindRoutes);

  // Optimization routes - heuristic preview + payment-gated AI optimization
  app.use(optimizationRoutes);

  // CN-1g: the legacy /api/concierge/* funnel answers a permanent 410 (exact paths only); the
  // traveler-doors read moved to its own module.
  app.use(conciergeRetiredMiddleware);
  app.use(travelerDoorsRoutes);
  // CN-1e: the concierge task log (traveler OKs, the assigned expert resolves inside the access window).
  app.use(conciergeTaskLogRoutes);

  // Phase 5.2: upsell engine surfaces (cart + discover-location + discover-date).
  // Calls into server/services/upsell-engine.service.ts which enforces the
  // relevance-dominance contract (revenue can never override fit across bands).
  app.use(upsellRoutes);

  // Phase 1.3+: fee-bands + booking-fee-config resolver endpoints.
  // Contains GET /api/booking-fee-config (itinerary fee display) and
  // GET /api/fee-bands/:bandKey (live band rates for pricing surfaces).
  app.use(paymentsRoutes);

  // Content routes — extracted in the defrag, unmounted by the fb77adb merge
  // resolution (same regression class 91ffcab fixed for paymentsRoutes).
  // Contains GET /api/offering-types/services + /experts (powers /earn),
  // /api/health, /api/status, /api/contact, and other content surfaces.
  app.use(contentRoutes);

  // DMO Expert Workspace routes — DMO content ingestion, curation, and publishing
  // All DMO content routes to experts first. Nothing reaches Discover without expert review.
  // See: research/traveloure_dmo_implementation_map.md
  app.use("/api/expert-workspace", expertWorkspaceRoutes);

  // Identity and webhook routers are mounted inside contentRoutes. Registering them
  // again here was a shadowed copy. The unmounted-router guard follows that mount.
  // Admin routes — role-guarded endpoints for platform administration
  app.use(adminRoutes);
  app.use(cityKnowledgeRoutes);

  // Executive-Assistant (EA) console — /api/ea/* namespace, guarded by isEA (RBAC)
  app.use(eaRoutes);

  // Provider supply tools — /api/provider/settings (Kyoto-supply activation); provider-role gated
  app.use(providerRoutes);

  // Seller booking-mode prompt (ledger `2026-09-25-seller-booking-mode-prompt`): the owner's
  // live-listing mode status, the bulk decide for undecided listings, and the admin summary
  // (its /api/admin path sits behind the blanket guard registered above).
  app.use(bookingModePromptRoutes);
  // Expert-signed blog (ledger `2026-09-27-blog-lifecycle`, Locked Decision 57): admin rails sit under
  // the §2 blanket guard registered above; the expert sign rail derives the signer from the session.
  app.use(blogRoutes);
  // Content source registry (A6 (2), ledger `2026-10-01-a6-registry-surface`): admin-only, under
  // the §2 blanket guard registered above; activation is restricted further to a config allowlist.
  app.use(contentSourcesRoutes);
  // CS-1 item 1: per-place no_photos (admin, under the §2 blanket guard).
  app.use(placePhotoBlocksRoutes);
  // Kyoto gem copy still waiting on a marketing replacement (read-only, under the §2 blanket guard).
  app.use(kyotoGemCopyRoutes);
  // Expert-action fresh lookup (A6 (3), ledger `2026-10-01-a6-tavily-extract`): §12 write-status
  // advisor only; spend capped per plan/day/source; the free draft never reaches it.
  app.use(contentFactsRoutes);

  // Listing Health (Catalog card meter, §13-deterministic checks). MUST mount before the inline
  // GET /api/provider/services/:id below (~line 2075) — that route greedily matches /health as
  // id="health" and 404s (live-verified), so order is load-bearing here.
  app.use(providerListingHealthRoutes);

  // D9 onboarding attestations (docs/DECISIONS.md ruling 62's D9 clause, executed by ruling 67;
  // migration 197) — GET/POST /api/provider/services/:id/attestations. Mounted in the same slot
  // rule as the health router above: ahead of the inline GET /api/provider/services/:id. The
  // applicable SET is server-derived from the live row on every read AND every write
  // (shared/service-attestations.ts); the body is a §19 allowlist of one field.
  app.use(serviceAttestationsRoutes);

  // Public earner storefront (backoffice Phase 1a/1b) — /s/:handle OG shell + /api/storefront/:handle
  // + PATCH /api/me/handle. Mounted per §9; /s/:handle must register before the Vite catch-all.
  app.use(storefrontRoutes);

  // Crawler surfaces (2026-08-17 SEO audit): /sitemap.xml + per-route canonical/title
  // injection for the public marketing routes. Must register before the Vite catch-all
  // for the same reason as storefrontRoutes above.
  app.use(seoRoutes);

  // Traveler profile (WP-A, docs/briefs/OPTIMIZER_SOURCING_BUILD_SPEC.md) — GET/PATCH
  // /api/me/traveler-profile, the `travelerProfile` namespace on the same users.preferences
  // jsonb column /api/me/preferences already uses. Mounted per §9 (unmounted-router guard).
  app.use(travelerProfileRoutes);

  // Vacation mode (provider back-office wave, migration 189, decision-maker ratified Aug 9
  // 2026) — GET/PATCH /api/me/vacation. Business-level flag only; never touches
  // provider_services. Mounted per §9.
  app.use(vacationRoutes);

  // "Don't see your offering?" request flow (mockup §06c, migration 189) — POST
  // /api/me/offering-requests + GET /api/admin/offering-requests (under the §2 blanket
  // adminApiGuard). Mounted per §9.
  app.use(offeringRequestRoutes);

  // Reviews — provider public replies (mockup §06d, migration 190, decision-maker ratified
  // Aug 9 2026) — GET /api/me/reviews + PATCH /api/me/reviews/:id/reply. Mounted per §9.
  app.use(reviewRepliesRoutes);
  // Sibling's statements router (mockup §06e) — mounted per §9; owned/authored by the sibling.
  app.use(statementsRoutes);

  // LW-1c: POST /api/waitlist + the admin counts/CSV. Mounted per §9.
  app.use(launchWaitlistRoutes);
  app.use(tickerRoutes);
  // §8 phone delivery (ledger 2026-10-17-phone-delivery-calendar): the chooser rails and the /cal/<token>.ics feed.
  app.use(phoneDeliveryRoutes);

  // Shareable plan link (ledger `2026-12-08-plan-share-rsvp`): the owner's link on/off/reset rail and, in
  // Batch 1 item A3, the public read-only `GET /api/plan-share/:token`. Mounted with the other trip routers
  // and before every SPA fallback, so an unknown token answers the route's own JSON 404, not index.html.
  app.use(planShareRoutes);
  // Group date polls on the same share link (migration 486).
  app.use(planDatePollRoutes);
  // "Interested" on feed events (migration 488).
  app.use(contentInterestsRoutes);

  // Short-link + click store (backoffice S3) — POST /api/short-links + GET /r/:code. Mounted per §9.
  app.use(shortLinksRoutes);

  // LW-1b: GET /api/public/signup-mode — the traveler sign-up switch, read fail-closed. Mounted per §9.
  app.use(launchPublicRoutes);

  // GET /discover/location/:city — 301 to canonical city casing (case-match fix).
  // Server page route: must beat the SPA catch-all, so mounted here in registerRoutes
  // (which runs before setupVite/mountSpaFallback). Unknown/already-canonical ⇒ next().
  app.use(discoverRedirectRoutes);

  // Ready-Made Trips authoring (Phase 1) — POST /api/expert/ready-made + workspace-context mode
  // resolution. Author auth = explicit authorId check (never getTripRole). Mounted per §9.
  app.use(readyMadeRoutes);
  // Local events posted by local experts (migration 485). Its /api/admin paths ride the blanket admin guard above.
  app.use(expertLocalEventsRoutes);
  // Venue "what's on" pages (migration 487): two public reads and the admin venue and link routes.
  app.use(eventVenuesRoutes);
  // #7: the weekend digest setting and its signed-out unsubscribe.
  app.use(weekendDigestRoutes);
  // Sidebar-audit repair: formerly-dark expert console endpoints (role, ESO service-template
  // catalog, knowledge-nuggets) — ported verbatim out of the unmounted experts.routes.ts (§9).
  app.use(expertConsoleRoutes);
  // Expert field knowledge v2 Phase 1 — neighborhood claims (expert side + ops manual entry +
  // evidence_thresholds admin). Mounted per §9; the /api/admin paths ride the blanket guard above.
  app.use(neighborhoodClaimsRoutes);
  // Channel Calendar (Console IA PR-Ca C3, §17): GET /api/me/calendar — read-only, session-scoped
  // aggregate over existing tables (slots, bookings, agent requests, store purchases/lifecycle,
  // assigned-trip deliveries). Zero writes. Mounted per §9.
  app.use(calendarRoutes);
  // Customers (Console IA PR-Ca C4, §17 module 6): GET /api/me/customers — read-only,
  // session-scoped honest aggregation over this earner's real bookings / store purchases /
  // assigned trips. No invented CRM fields, zero writes. Mounted per §9.
  app.use(customersRoutes);

  // Saved items / dashboard Wishlist — GET/POST/DELETE /api/saved-items (session-scoped, owner-gated).
  // Was imported-but-unmounted, so the dashboard Wishlist hit the Vite catch-all and never loaded;
  // mounting restores it (caught by the unmounted-router guard). Routes carry full /api paths.
  app.use(savedItemsRoutes);

  // Plus occasions (ledger 2026-08-27-plus-is-delivery): the member intake surface — /api/occasions
  // CRUD, /api/me/home-city, /api/plus/config. Session-scoped, owner-gated; routes carry full /api
  // paths. The internal drafts trigger is a SEPARATE machine-to-machine router below.
  app.use(occasionsRoutes);
  // Internal machine-to-machine trigger — POST /internal/run-occasion-drafts, auth'd by
  // INTERNAL_JOB_SECRET (NOT a user session). The authoritative daily runner on Autoscale (fired by
  // the GitHub Actions cron / another external cron); the in-process timer is defense-in-depth only.
  app.use(internalRoutes);
  // BOT-1 Phase 1 (ledger `2026-10-15-bot1-phase1`): the bot surface at /api/bot/* — OUTSIDE /api/admin, token-authed,
  // off unless BOT_API_ENABLED=1 — and its admin side under /api/admin (the blanket adminApiGuard above).
  app.use(botRoutes);
  app.use(botAdminRoutes);
  // Slice 0 (Addendum A v2): staff roles, market grants, the owner sign-off queue and the issue queue.
  app.use(staffAdminRoutes);

  // Traveler service requests ("request a service that doesn't exist yet"):
  // POST/GET /api/service-requests (session-scoped) + /api/admin/service-requests
  // (inherits the blanket adminApiGuard registered above). New table, migration 123.
  app.use(serviceRequestsRoutes);
  app.use(tripContextRoutes);
  app.use(itineraryEmailPreferencesRoutes);
  // RC-10 (ledger `2026-09-25-rc10-profile-photo`): the profile photo's ONE file host —
  // POST/DELETE /api/me/profile-photo (session-scoped) and the public /api/avatars/:file proxy.
  app.use(profilePhotoRoutes);
  // "While you were away" digest (Console Realign R-H, Lane E7): GET /api/me/plan-activity —
  // read-only, session-scoped, cross-trip read of item_transition_log for non-traveler actors
  // (expert/agent/checkout). Zero writes. Mounted per §9.
  app.use(planActivityRoutes);
  // Home's time axis (Locked Decision 45 (8), ledger `2026-09-07-home-time-axis`):
  // GET /api/me/upcoming — read-only, session-scoped, the dated rows across the session user's
  // own plans, nearest first. Zero writes. Same posture as plan-activity above.
  app.use(upcomingRoutes);

  // Per-item routing transitions (Trip-Canon Lane 1 W1, Phase 1b):
  // POST /api/trips/:tripId/items/:itemId/route — the four traveler/expert edges of the
  // ROUTING_STATE_CONTRACT §1 machine. `purchased` is refused (checkout-only) and the
  // reversal off it is refund-only. Role enforcement is IN CODE per contract §4:
  // →ready_for_checkout is trip-owner-only (purchase intent is traveler-only), →with_expert
  // is owner-only, →in_planning is owner OR the assigned expert when the item currently sits
  // in with_expert (the single expert-WRITES cell). Owner resolution deliberately avoids
  // getTripRole (scope §4). A successful flip reconciles the W2 cart projection.
  // NO PATH COLLISION: no other router or inline handler registers /api/trips/:tripId/items/*
  // (the itinerary family lives at /api/trips/:tripId/itinerary-items) — §9 no-shadow rule.
  app.use(routingRoutes);

  // Guest-invite system (destination weddings/events): organizer invite management
  // (session-authenticated + experience-ownership-gated, §14) and public token-based
  // guest RSVP/origin/travel-plan endpoints (rate-limited; scoped to the token's own
  // invite row; parent experience redacted to guest-safe fields). Was a never-imported
  // dark file (the class the never-imported-router guard now catches) — A0 activation.
  app.use(guestInvitesRoutes);

  // SH1 share-image render pipeline: public GET /api/share-image/service/:id.png?format=feed|story
  // + GET /api/share-image/review/:id.png (satori -> SVG -> @resvg/resvg-js PNG). Data is loaded +
  // F2/REV-MOD-gated in the router; the render itself is pure in share-image.service.ts. Mounted
  // per §9.
  app.use(shareImagesRoutes);

  // Phase A3: GET /api/promo-text — shared server-side caption generation (AI best-effort,
  // deterministic fallback) for the service/ready_made/storefront distribution lanes. Session-
  // authenticated + owner-verified (§14). Mounted per §9.
  app.use(promoTextRoutes);

  // FP-1 frictionless payments: saved-card management (GET/POST/DELETE /api/me/payment-methods*).
  // Session-scoped; cards live only in Stripe's vault. Mounted per §9.
  app.use(paymentMethodsRoutes);

  // Trips + Itinerary-Comparison Routes — was imported at line 95 but never mounted
  // NOTE (§9 shadow fix): tripsRoutes is mounted LAST (just before `return httpServer`),
  // NOT here. Some of its handlers duplicate inline registrations below that are the
  // documented-canonical, battle-tested copies (they carry divergent auth models +
  // side-effects like expert-notify-on-add that the router copies lack). Mounting the
  // router HERE (before the inline routes) silently made the stale router copies win for
  // core trip CRUD / generate-itinerary / itinerary-comparisons / budget+transactions.
  // Mounting it AFTER the inline routes lets the canonical inline copies win those
  // paths, while the router still serves its 32 UNIQUE (consumer-backed) endpoints
  // (anchors, transport-legs, itinerary-share, expert-review, logistics, …).
  // S4 SWEEP (ledger `2026-09-07-shadowed-trip-twins`): the fourteen POST mutation twins
  // (claim, participants, bulk-invite, contracts, transactions, split, calculate-split,
  // itinerary-items, reorder, optimize-order, activate-transport, emergency-contacts,
  // emergency/initialize, alerts) were proven unreachable (each inline twin responds and
  // never calls next()) and DELETED from trips.routes.ts; `check-trip-route-shadows`
  // guards both halves (no resurrection, no canonical removal). The remaining duplicate
  // registrations (GETs and read paths) are still filed as a future sweep — each needs
  // the same per-handler auth-model reconciliation before deletion.

  // Expert routes — role management, service templates, vendor coordination, constraints,
  // provider blackout dates, assigned trips, knowledge nuggets, visa info, and more.
  // Imported at line 98 but previously unmounted; mounting restores all /api/expert/* and
  // /api/provider/blackout-dates endpoints for live consumers.
  app.use(expertsRoutes);

  // Cross-sell event tracking — POST /api/cross-sell-events (anonymous/auth),
  // GET /api/cross-sell-events/provider-stats (auth), GET /api/admin/cross-sell/funnel (admin).
  // Imported at line 103 but previously unmounted; mounting restores provider analytics
  // and admin cross-sell funnel pages.
  app.use(crossSellRoutes);

  // Trips Routes (inline — superseded by tripsRoutes mount above; kept as-is per task scope)
  // GET /api/trips — list trips (auth only, since guests access via shareToken)
  app.get(api.trips.list.path, isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const status = req.query.status as string | undefined;
    const trips = await storage.getTrips(userId, status);
    // R3-23: the ONE occasion label from `occasion_slug` (null stays null, A-8).
    // Idea 15: each row carries its booking count (left off when the read fails).
    res.json(await withToBookCounts(await withOccasionLabels(trips as any[])));
  });

  // GET /api/trips/:id — handled by tripsRoutes (trips.routes.ts), which owns the canonical
  // handler with IDOR logging, 403 for non-owners, and expertWorkspaceStatus enrichment.
  // The previous inline duplicate here shadowed that handler and suppressed security logging;
  // it has been removed so the tripsRoutes registration (mounted above) wins. See task fix.
  // Migration 281 (Locked Decision 34) added the plan's ordered `destinations` array to that
  // canonical handler. It is named here so the next reader of this file does not re-add an inline
  // twin that would shadow it back into silence — there is deliberately NO copy at this address.

  // POST /api/trips — create a plan. AUTHENTICATED ONLY, and the gate is the first thing here.
  //
  // WHAT THIS USED TO DO, AND WHY REPAIRING IT WAS THE WRONG FIX (ledger
  // `2026-09-14-guest-trip-mint-responds`, punchlist R-9). An anonymous caller was minted a
  // NULL-owner `trips` row and then handed a `shareToken` — except the token line read the BARE
  // GLOBAL `crypto`. This file imports only `randomBytes` from `node:crypto`, and in an ESM module
  // `crypto` is the Web Crypto object, which has no `randomBytes`; so the line threw
  // `TypeError: crypto.randomBytes is not a function` into the `catch` below, which re-threw it out
  // of an async Express 4 handler — a rejection Express never sees. THE RESPONSE NEVER ARRIVED: the
  // row was already committed, and the request hung until the client gave up (reproduced: row
  // present, no reply in 60 s). A guest was left with an orphan plan they had no address for, which
  // is strictly worse than being told no (§13).
  //
  // SO THE ANONYMOUS MINT IS REFUSED, NOT REPAIRED. `2026-09-13-guest-cart-becomes-plan` states the
  // negative space out loud — "NO GUEST PLAN AND NO GUEST OPTIMIZATION (G2 stays HELD, nothing lets
  // an anonymous principal own a `trips` row)" — and punchlist D-15 rules the flow it replaces:
  // the guest's work lives in the CART (LD 39's sanctioned fallback), they sign in AT THE MOMENT
  // with the gate checked BEFORE anything is minted (LD 42 D5), and the cart's lines become the
  // plan's items through `POST /api/cart/resolve-trip`. Making the token line work would have
  // SHIPPED guest trips — a product G2 holds — as a side effect of fixing a hang.
  //
  // NOT A NEW POLICY FOR NULL-OWNER ROWS: the expert-AUTHORING builds (`ready-made.routes.ts`,
  // `expert-workspace.routes.ts`) legitimately mint `userId: null` and do not come through here.
  // NO BACKFILL (§17, §13): NULL-owner rows already on disk stay exactly as they are — a row that
  // was written was written, and it is indistinguishable from an authoring draft.
  app.post(api.trips.create.path, async (req, res) => {
    // Before the parse and before any write (LD 42 D5). A refusal an anonymous caller can act on;
    // it names no trip, so nothing is minted for them to be told about.
    const actorUserId = getUserId(req);
    if (!actorUserId) {
      return res.status(401).json({ message: "Sign in to create a plan" });
    }
    try {
      // 2A.3 / R8 party-size DE-MASKING: the schema no longer fabricates a default 1/2/0, so an
      // omitted party size stays undefined ⇒ NULL (an honest "not captured", §13). We still derive
      // a coherent numberOfTravelers when the caller gave REAL component data (adults present) —
      // that is a computed real value, not a fabricated default — but when NOTHING was provided we
      // leave it NULL rather than inventing "2 adults". Booking/pricing consumers already guard
      // (`?? 1` / `|| 1`); the demand rollup reads NULL as unknown, never as a count.
      // E1 (ledger `2026-09-28-a0-slice-spec`): `entry` is split off BEFORE the trip schema sees
      // the body. It is admitted by its own `.strict()` pick for the funnel row ONLY and never
      // reaches `storage.createTrip` (§19); a refused `entry` records nothing and mints anyway.
      const { tripBody, entry: mintEntry } = splitTripMintBody(req.body);
      const numberOfTravelersProvided =
        tripBody.numberOfTravelers !== undefined && tripBody.numberOfTravelers !== null && tripBody.numberOfTravelers !== "";
      const input = api.trips.create.input.parse(tripBody);
      // Sanitize string inputs to prevent XSS
      const sanitizedInput = sanitizeObject(input);
      if (!numberOfTravelersProvided && sanitizedInput.adults != null) {
        // ONE derivation, shared with the client and with `PATCH /api/trips/:tripId/occasion`
        // (ledger `2026-09-05-slip-events-first-render`; CLAUDE.md Locked Decision 33, §18 rule 1).
        // This addition used to be written out inline here AND in the client's `partyTotal`, and
        // the occasion PATCH — the rail step 4 writes the pair through — had neither, which is how
        // the slip header came to read "1 traveler" beside a chip that said "2 guests".
        // §13 keeps its direction: a pair that states nothing writes nothing.
        const total = partyTotal(sanitizedInput.adults, sanitizedInput.kids ?? null);
        if (total !== undefined) sanitizedInput.numberOfTravelers = total;
      }

      // Additional validations
      if (sanitizedInput.startDate && sanitizedInput.endDate) {
        if (new Date(sanitizedInput.endDate) < new Date(sanitizedInput.startDate)) {
          return res.status(400).json({ message: "End date must be on or after start date" });
        }
      }
      if (sanitizedInput.budget && parseFloat(sanitizedInput.budget) < 0) {
        return res.status(400).json({ message: "Budget must be a positive number" });
      }

      // CITY-1 (ledger `2026-11-04-city1-marquee-defaults`): only an OPEN market — the marquee or a live one — runs the
      // full planner. Refused before any write; admin and QA-domain accounts pass (market-open-gate.ts).
      const marketGate = await marketOpenDecisionFor(actorUserId, sanitizedInput.destination);
      if (!marketGate.allowed) {
        return res.status(409).json({ code: marketGate.code, market: marketGate.market });
      }

      // MINT SITE 1 of 10 — THE TRAVELER'S OWN DOOR (migration 302, ledger
      // `2026-09-15-d22-dates-confirmed`, punchlist D-22). A body that STATES dates carries dates the
      // traveler chose, and this mint says so. AMENDED (ledger `2026-10-08-e1-zero-questions`, E1
      // ruling 2): the dates are OPTIONAL on this body (`tripMintBodySchema` — both or neither). A body
      // with NEITHER is the Experiences page's zero-question start: the row takes the placeholder
      // window (the mint day, `placeholderMintDay`) because the columns are NOT NULL, and NOTHING is
      // stamped — `dates_confirmed_at` stays NULL, so every reader calls the window a placeholder and
      // the slip asks for dates (LD 42 D12: the fact, not the schema, says no date was invented).
      // `datesConfirmedAt` is still `.omit()`ed from the body schema (§19).
      // SH-1 Launch Q14.3/Q15.3 (ledger `2026-10-22-sh1-launch-pr5`): a plan built around an event names its
      // `city_events` row. An ended or unknown event is refused before any write.
      if (mintEntry?.eventSourceId) {
        const verdict = await checkMintEvent(mintEntry.eventSourceId);
        if (!verdict.ok) {
          return res.status(409).json({
            code: verdict.reason,
            message: verdict.reason === "event_ended" ? "This event has ended" : "This event is not on our calendar",
          });
        }
        // E-1 (round 2 ruling, Nov 4, 2026): the event's own start and end carry verbatim — the start is no longer moved
        // to the market's today (supersedes SH-1 Launch Q15.3's clamp). An ended event is still refused above.
      }
      const datesChosenByTraveler = !!(sanitizedInput.startDate && sanitizedInput.endDate);
      const placeholderDay = datesChosenByTraveler ? null : placeholderMintDay(sanitizedInput.destination);
      const trip = await storage.createTrip(
        {
          ...sanitizedInput,
          ...(placeholderDay ? { startDate: placeholderDay, endDate: placeholderDay } : {}),
          userId: actorUserId,
        } as any,
        // Slip-first (round 5 hotfix): no mint stamps an opening view any more — every plan opens on Days.
        { datesChosenByTraveler },
      );
      // CAP-2 Phase 2 (ruling 9): "Plan around it" on a city event lands the event on the plan as an item, through the
      // one resolver. The event was verified above; landing it never fails the mint.
      if (mintEntry?.eventSourceId) {
        const { landRefOnNewPlan } = await import("./services/plan-item-ref-write.service");
        await landRefOnNewPlan(trip as any, { kind: "city_event", source_id: mintEntry.eventSourceId, city: String(sanitizedInput.destination ?? "").split(",")[0].trim() });
      }

      // Fire-and-forget: T2 funnel event. E1: `door` / `occasionSource` are CLIENT-SUPPLIED (the
      // door the traveler came through — the server cannot observe it) and omitted when not sent;
      // `datesConfirmed` is this mint's own fact; `market` is the row's (omitted when NULL, §13).
      trackFunnelEvent({
        userId: actorUserId,
        tripId: trip.id,
        eventType: "trip_created",
        funnelStage: "T2",
        eventData: tripCreatedEventData({
          entry: mintEntry,
          datesChosenByTraveler,
          marketSlug: trip.marketSlug ?? null,
        }),
      }).catch(() => {}); // fire-and-forget funnel event — never blocks trip creation

      // The guest `shareToken` mint that used to stand here is DELETED, not disabled: past the gate
      // above `actorUserId` is always set, so the branch was unreachable — and it was the branch
      // that threw (see the header). A plan's share link is minted on press by the rail that owns
      // it (`SlipRail`), never as a side effect of creation.
      res.status(201).json(trip);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      // FOUND, NOT FIXED (punchlist R-9): this re-throw is the MECHANISM the guest branch's
      // TypeError rode out on — there is no Express error-handling middleware in this app and
      // Express 4 never sees an async rejection, so any non-Zod throw here still hangs the
      // request instead of answering 500. R-9 removed the one thing that threw, not the class.
      // Giving it an answer is a behaviour change on the OWNER path that no ruling covers.
      throw err;
    }
  });

  // PATCH /api/trips/:id — update trip (auth: owner/EA, or guest via shareToken)
  //
  // ── THE ONE RE-DATE RAIL (punchlist **R-4**, migration 302, ledger
  //    `2026-09-15-d22-dates-confirmed`) ──────────────────────────────────────────────────────
  //
  // R-4's blocker was never the availability question; it was that THERE WAS NO MOMENT AT WHICH A
  // TRAVELER PICKS REAL DATES. The plan modal's step 3 writes its dates into the `trip_contexts`
  // jsonb for a plan that already exists, `PATCH /api/trips/:tripId/occasion` carries no dates at
  // all, and this handler — which always could have taken them — had no client caller:
  // `useUpdateTrip` (`client/src/hooks/use-trips.ts`) had ZERO call sites anywhere in `client/`,
  // `e2e/` or `playwright/`. Dates reached a trip row at MINT and never again. This is that
  // moment, and this lane gives it its first caller (the slip header's "Set your dates").
  //
  // THREE THINGS IT MUST KEEP DOING, none of which is visible from the handler body below:
  //
  //   (a) IT WRITES THROUGH `storage.updateTrip`, never a raw UPDATE. That is what re-runs Locked
  //       Decision 30's `timezone` derivation and Locked Decision 42 D12's `market_slug` one when
  //       the destination moves, and it is the path Locked Decision 34's position-0 mirror is
  //       written through for the same reason (a trigger could not re-derive, and would be a
  //       second author of `trips.destination`).
  //
  //   (b) IT STAMPS `dates_confirmed_at` — SERVER-SIDE, in that same one writer, whenever a start
  //       or end date is part of the update. The column is `.omit()`ed from `insertTripSchema`
  //       (§19) and re-admitted by no pick, and `storage.updateTrip` deletes it off the incoming
  //       object as the second layer, so **a client may change its dates and may never certify
  //       them**. Before this, a plan minted on a placeholder window (a ready-made clone, an
  //       authoring build, a cart mint's today-fallback) had no way to ever stop being one.
  //
  //   (c) AVAILABILITY REVALIDATION IS **NOT** TRIGGERED HERE, AND THAT IS STATED RATHER THAN
  //       ASSUMED. R-4's third clause asks that a re-date re-check the bookable services on the
  //       plan. There is NO such function on `main` to call: the lane that was to build it
  //       (ledger `2026-09-14-clone-date-revalidation`) landed VERIFICATION ONLY and nothing else
  //       — precisely because the moment this handler now provides did not exist — and the
  //       punchlist's own lane list keeps availability revalidation as a THIRD lane. Writing one
  //       here would mean inventing the read half too: `resolveBuyAction` is date-blind
  //       (`hasPublishedAvailability` means "a slot dated today or later", explicitly not "free on
  //       these dates"), and the only date-scoped read is one month-at-a-time query per service
  //       that no slip surface makes. §13: an unbuilt check is said out loud, never faked with a
  //       call that cannot answer the question.
  app.patch(api.trips.update.path, requireAuthOrShareToken, async (req, res) => {
    try {
      const input = api.trips.update.input.parse(req.body);
      // Sanitize string inputs to prevent XSS
      const sanitizedInput = sanitizeObject(input);
      const trip = await storage.getTrip(req.params.id);
      if (!trip) return res.status(404).json({ message: "Trip not found" });

      const userId = getUserId(req)!;
      const shareToken = req.query.token as string | undefined;
      const isOwner = trip.userId && trip.userId === userId;
      // LD 52 (C): the grant is the LIVE accepted link, never the bare column (which was
      // client-settable through this very rail until ledger `2026-09-24-trip-body-allowlist`).
      const isManagingEa = !isOwner && userId != null && (await isManagingEaForTrip(trip.id, userId));
      const isGuestWithToken = shareToken && trip.shareToken === shareToken;

      if (!isOwner && !isManagingEa && !isGuestWithToken) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // R4-8 (QA round 4): a trip's window may never be saved reversed. The PATCH body is MERGED over
      // the row, so a body that moves only ONE end is judged against the other end already stored -
      // otherwise "end before start" is reachable one field at a time. Same-day is a one-day trip and
      // stays valid. Calendar days are compared as their YYYY-MM-DD prefix, never through a Date, so
      // no timezone can shift the verdict. The code is stable for callers; the message is the one the
      // create rail already returns (trips.routes.ts:591), so no new copy.
      // (Line comments, not a block: this file carries stray /* sequences inside strings, and a new
      // block terminator re-pairs them in the unmounted-router guard's naive stripper.)
      const nextStart = sanitizedInput.startDate ?? (trip.startDate as unknown as string | null);
      const nextEnd = sanitizedInput.endDate ?? (trip.endDate as unknown as string | null);
      const refusal = tripDateRangeRefusal(nextStart, nextEnd);
      if (refusal) return res.status(400).json(refusal);

      // ── SHRINKING THE DATES MOVES STOPS TO IDEAS (board-planning-facts, ruling 1; no migration) ──
      // Two optional keys beside the dates, read RAW (they are not trip columns, so the insert schema never sees
      // them): `moveStopsToIdeas` performs the consequence the sheet just showed, and `restoreStops` is the change
      // line's Undo putting each stop back on its day. Nothing is deleted either way.
      const rawPatchBody = (req.body ?? {}) as Record<string, unknown>;
      const moveStopsToIdeas = rawPatchBody.moveStopsToIdeas === true;
      const restoreStops = Array.isArray(rawPatchBody.restoreStops)
        ? (rawPatchBody.restoreStops as Array<{ id?: unknown; dayNumber?: unknown }>)
        : null;

      let movedStops: Array<{ id: string; title: string; dayNumber: number | null }> = [];
      if (moveStopsToIdeas) {
        const items = await storage.getItineraryItems(req.params.id);
        const consequence = datesShrinkConsequence({
          oldStart: trip.startDate as any,
          oldEnd: trip.endDate as any,
          newStart: nextStart as any,
          newEnd: nextEnd as any,
          stops: items.map((i: any) => ({
            id: String(i.id),
            title: String(i.title ?? i.name ?? ""),
            dayNumber: i.dayNumber ?? null,
            booked: !!i.bookingId,
          })),
        });
        // A booked stop on a removed day refuses the whole change, and says which stop and which day (§13).
        const blocked = consequence.blocked[0];
        if (blocked) {
          return res.status(409).json({
            message: blockedChangeSentence(blocked),
            blocked: consequence.blocked.map((b) => ({ id: b.stop.id, title: b.stop.title, dateKey: b.dateKey })),
          });
        }
        movedStops = consequence.movedStops.map((s) => ({ id: s.id, title: s.title, dayNumber: s.dayNumber }));
      }

      const updatedTrip = await storage.updateTrip(req.params.id, sanitizedInput);
      // The one request performs the move, after the trip's own writer has accepted the dates.
      for (const stop of movedStops) {
        await storage.updateItineraryItem(stop.id, { dayNumber: null } as any);
      }
      if (restoreStops) {
        for (const entry of restoreStops) {
          const id = String(entry?.id ?? "");
          const day = Number(entry?.dayNumber);
          if (!id || !Number.isInteger(day) || day < 1) continue;
          await storage.updateItineraryItem(id, { dayNumber: day } as any);
        }
      }
      // THE CHANGE SENTENCE ON A SHARED PLAN (ruled): the owner and the co-planners see it in the updates panel, a
      // guest does not. ONE implementation in the service; best-effort, so it may never fail the move.
      if (movedStops.length > 0) {
        await notifyPlanChangeMovedStops({ tripId: req.params.id, ownerId: trip.userId, movedCount: movedStops.length });
      }
      // Ledger `2026-10-08-e1-zero-questions`: leg compute skips a plan whose dates are unconfirmed, so a
      // re-date (the ONE rail that stamps `dates_confirmed_at`) runs it again. Idempotent and gated by the
      // engine's own qualifier, so a free plan still computes nothing.
      if (sanitizedInput.startDate || sanitizedInput.endDate) enqueuePlanLegRecompute(req.params.id);
      res.json({ ...updatedTrip, movedStops });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      throw err;
    }
  });

  app.delete(api.trips.delete.path, isAuthenticated, async (req, res) => {
    const trip = await storage.getTrip(req.params.id);
    if (!trip) return res.status(404).json({ message: "Trip not found" });
    
    const userId = getUserId(req)!;
    if (trip.userId !== userId) return res.status(401).json({ message: "Unauthorized" });

    await storage.deleteTrip(req.params.id);
    res.status(204).send();
  });

  // POST /api/trips/:id/claim — link a guest trip to an authenticated user
  // Called after a guest signs up, to claim their draft trips.
  app.post("/api/trips/:id/claim", isAuthenticated, async (req, res) => {
    try {
      const trip = await storage.getTrip(req.params.id);
      if (!trip) return res.status(404).json({ message: "Trip not found" });

      const { shareToken } = req.body;
      if (!shareToken || trip.shareToken !== shareToken) {
        return res.status(401).json({ message: "Invalid share token" });
      }

      // Only unclaimed (null userId) trips can be claimed
      if (trip.userId) {
        return res.status(409).json({ message: "Trip already claimed" });
      }

      const userId = getUserId(req)!;
      const [updated] = await db.update(trips)
        .set({ userId })
        .where(eq(trips.id, req.params.id))
        .returning();

      res.json(updated);
    } catch (err) {
      console.error("[trips] claim error:", err);
      res.status(500).json({ message: "Failed to claim trip" });
    }
  });

  // REMOVED (Lane 2a): the hardcoded 2-day "Visit City Center" stub that served
  // POST /api/trips/generate-itinerary. It had zero client producers (whole-repo grep),
  // and returned fake fixed content. Real generation lives at the two AI paths:
  //   • POST /api/trips/:id/generate-itinerary  (Claude, below)
  //   • POST /api/ai/generate-itinerary          (Grok, content.routes.ts)
  // A duplicate copy in trips.routes.ts was deleted in the same change.

  app.post(api.trips.generateItinerary.path, isAuthenticated, async (req, res) => {
    // FD-1 (ledger `2026-10-09-fd1-free-draft-cap`): the claimed free-draft run; released on our failure.
    let freeDraftRunId: string | null = null;
    try {
      const trip = await storage.getTrip(req.params.id);
      if (!trip) return res.status(404).json({ message: "Trip not found" });

      // SECURITY (P0-b, Jul 30 2026): this endpoint carried `isAuthenticated` ONLY — no trip
      // authorization at all — while it wipes and rebuilds the trip's itinerary
      // (`db.delete(itineraryItems)` below) and burns AI spend. Any authenticated user could
      // destroy any other user's plan by guessing a trip UUID: the same wipe-and-overwrite
      // primitive as the apply-to-trip IDOR closed in 4d26971b.
      //
      // SCOPED STOPGAP, deliberately conservative: the mutation is authorized against the SAME
      // access set that can already READ the page hosting the Generate/Regenerate button, i.e.
      // `GET /api/trips/:id` (trips.routes.ts), whose arms are owner ‖ assigned advisor ‖
      // `trips.managedByEaId` ‖ share-token guest. So: allow when the canonical
      // `authorizeTripLogistics` passes (owner ‖ trip-assigned expert via trip_expert_advisors ‖
      // trip author ‖ audit-logged admin) OR when the caller matches the EA column, which that
      // helper does not read. Because the endpoint was open to EVERYONE before this check existed,
      // narrowing it to its host page's read-access set is a strict improvement that regresses
      // nobody (EA-managed trips keep working) while closing it to strangers.
      // The read gate's fourth branch (guest with `shareToken`) is deliberately NOT mirrored:
      // `isAuthenticated` already excludes unauthenticated guests here and the client hook
      // (`useGenerateItinerary`) sends no token, so mirroring it would WIDEN today's reachable
      // set rather than preserve it.
      //
      // V-33 (ledger `2026-09-15-v32-v33-leads-door-item-read-gate`): this block used to carry a
      // third arm, `isTripColumnExpert = trip.expertId === callerUserId`. `trips.expert_id` has NO
      // writer anywhere under `server/`, so that arm could never be true — dead code on an
      // authorization path, which is worse than useless because it reads as a live grant (§18c:
      // no consumer ⇒ delete, don't gate). Removing it narrows NOTHING: the expert principal it was
      // reaching for is admitted by `authorizeTripLogistics` through `trip_expert_advisors`, which
      // is where an assigned expert actually lives. The EA arm is untouched.
      //
      // This is explicitly NOT a new platform policy. Whether `authorizeTripLogistics` itself
      // should admit `trips.managedByEaId` (and the owner/status-blind divergences around it) is
      // the trip-role lane's call. Do not generalise from this local predicate.
      //
      // Placed after the trip fetch (it needs the EA column) but BEFORE the AI call and BEFORE
      // the destructive delete, so a denied caller costs zero AI tokens and destroys nothing.
      // LD 52 (C), ledger `2026-09-24-ea-plans-for-executive`: `authorizeTripLogistics` now admits
      // the managing executive assistant itself (through the live accepted link, not the bare
      // column), so the local EA arm this stopgap carried is gone — one predicate, one caller.
      const callerUserId = getUserId(req)!;
      {
        const denied = await authorizeTripLogistics(
          req.params.id,
          callerUserId,
          "POST /api/trips/:id/generate-itinerary",
        { requireWriteAccess: true },
        );
        if (denied) return res.status(denied.status).json({ message: denied.message });
      }

      // LD 41 (b) / ledger `2026-09-05-draft-only-on-empty`: the FREE AI draft runs only on an
      // EMPTY slip. This handler's whole job below is a wipe-and-rebuild of the trip's items — a
      // free re-optimize competing with the paid Optimize rail — so a slip that already holds
      // ANY item (purchased, in checkout, expert-authored or plain in_planning) is refused here
      // with a 409 the client routes to Optimize. ONE predicate, one place (§18 rule 1).
      // Placed after authorization and BEFORE the Anthropic call and the destructive delete, so a
      // refused request costs zero AI tokens and destroys nothing — the same reason the
      // authorization check above sits where it does.
      const draftEligibility = await resolveAiDraftEligibility(req.params.id);
      if (!draftEligibility.eligible) {
        return res.status(AI_DRAFT_REFUSAL_STATUS).json(aiDraftRefusalBody(draftEligibility));
      }

      // FD-1: claim the free draft BEFORE the model call, against the PLAN OWNER whoever pressed (ruling 5).
      // A paid-tier plan (`planGetsRoutedLegs` — e.g. an accepted handoff) is not a free draft at all.
      const freeDraftClaim = await claimFreeDraft({ rail: "trip", tripId: trip.id, countedUserId: trip.userId ?? null });
      if (freeDraftClaim.kind === "refused") {
        return res.status(FREE_DRAFT_REFUSAL_STATUS).json(freeDraftRefusalBody(freeDraftClaim));
      }
      if (freeDraftClaim.kind === "claimed") freeDraftRunId = freeDraftClaim.runId;

      const start = new Date(trip.startDate);
      const end = new Date(trip.endDate);
      const duration = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
      const destination = trip.destination || "the destination";
      const travelers = trip.numberOfTravelers || 1;
      const preferences = trip.preferences || "";

      let itineraryData: any;

      // Anchor-aware generation (Lane 2a): fetch the trip's immovable temporal
      // commitments and steer the generator around them. Empty for the vast
      // majority of trips → anchorBlock is "" and the prompt is unchanged.
      const [tripAnchors, tripBoundaries] = await Promise.all([
        storage.getTemporalAnchors(trip.id),
        storage.getDayBoundaries(trip.id),
      ]);
      const anchorBlock = buildAnchorPromptBlock(tripAnchors, tripBoundaries, trip.startDate);
      // Step 6 (R-aa, R-bc, S10-7 on every drafting path): the meal windows, the events confirmed on
      // the trip's dates ("no festivals or events unless listed") and the season facts — the same
      // lines the free draft's prompt carries, from the same loaders.
      const tripStartIso = trip.startDate ? new Date(trip.startDate).toISOString().slice(0, 10) : null;
      const tripEndIso = trip.endDate ? new Date(trip.endDate).toISOString().slice(0, 10) : null;
      const coveringEvents = await coveringEventsForTrip({ destination: trip.destination, startDate: tripStartIso, endDate: tripEndIso });
      const draftRulesBlock = [
        `\n\nMeals at meal times: ${AI_MEAL_PROMPT_LINE}`,
        `\nEvents: ${aiEventPromptLine(tripStartIso, tripEndIso, coveringEvents)}`,
        await seasonPromptLineForTrip({ destination: trip.destination, startDate: tripStartIso, endDate: tripEndIso }).then((l) => (l ? `\nSeason: ${l}` : "")),
      ].join("");

      // Dedup key covers all parameters that affect the AI output.
      // Generic (non-personalised) — preferences string is included so
      // trips with different prefs get independent AI calls. The anchor block
      // is folded in verbatim so two same-destination trips with different
      // anchors don't share a cached generation (in-memory map key; length is fine).
      const dedupKey = `itinerary:claude:${destination}:${duration}:${travelers}:${preferences}${anchorBlock ? `:${anchorBlock}` : ""}:${draftRulesBlock}`;

      try {
        if (isE2eAiStubEnabled()) {
          // Happy path only. The catch below is unchanged: a real provider failure (stub off)
          // is still `aiFailureResponse` — 502 `ai_unavailable` or 503 high demand — and stores nothing.
          itineraryData = buildStubTripItinerary({ destination, durationDays: duration });
        } else {
        const prompt = `Create a detailed ${duration}-day travel itinerary for ${destination} for ${travelers} traveler(s).${preferences ? ` Preferences: ${preferences}.` : ""}${anchorBlock}${draftRulesBlock}

Return ONLY valid JSON in this exact structure:
{
  "days": [
    {
      "day": 1,
      "title": "Day theme title",
      "activities": [
        {
          "time": "<HH:MM AM/PM>",
          "title": "Activity name",
          "description": "2-3 sentence description",
          "type": "sightseeing|food|travel|rest|adventure|shopping|culture",
          "locationName": "Specific place name",
          "durationMinutes": 90,
          "estimatedCost": 20
        }
      ]
    }
  ]
}

Include 4-6 activities per day. Make it realistic, specific to ${destination}, and culturally accurate.
${bannedCopyPromptLine()}`;

        // One AI call shared across all concurrent requests with the same key.
        // callWithCircuitBreaker prevents further calls when AI is failing repeatedly.
        itineraryData = await dedupedRequest(dedupKey, () =>
          callWithCircuitBreaker(async () => {
            // LD 41 (c) / ledger `2026-09-05-draft-cost-tracking-and-tier`: the FREE draft's tier
            // is a COST decision, env-configurable and defaulted to the cheaper current tier by
            // `resolveAiDraftModel()`. It is never surfaced to the traveler in either direction —
            // no "lite" badge and no degraded-quality disclaimer (§13) — and it is NOT the paid
            // optimizer's model, which keeps its own Sonnet-class id.
            const draftModel = resolveAiDraftModel();
            const completion = await anthropic.messages.create({
              model: draftModel,
              max_tokens: 4000,
              messages: [{ role: "user", content: prompt }],
            });

            // T6-5: this is the one Anthropic call site outside claude.service.ts — without
            // this the primary generate-itinerary surface never writes ai_cost_tracking.
            // LD 41 (c): the tracked row now also carries WHOSE generation it was. `userId` was
            // absent, so every draft landed in the cost table attributed to nobody; the admin cost
            // breakdown could total spend but not attribute it. `trackAnthropicResponse` swallows
            // its own failures (§15b — an ancillary effect may not break the operation).
            trackAnthropicResponse(completion, {
              sourceType: "ai_itinerary",
              userId: callerUserId ?? null,
            });

            const text = (completion.content[0] as any).text;
            // ONE parse implementation (§18 rule 1) — brace-matched, fence-tolerant, and it never
            // repairs a truncated response into an object the model did not produce (§13).
            return parseAiJsonObjectOrThrow(text, "AI itinerary draft");
          })
        );
        }
      } catch (aiErr: any) {
        // Circuit open → surface to outer handler as 503 (do NOT fall back).
        if (aiErr?.code === "AI_SERVICE_TEMPORARILY_UNAVAILABLE") throw aiErr;
        // Ledger `2026-10-01-ai-upstream-error-classes`: a NON-RETRYABLE upstream failure (credit,
        // auth, bad request) is not papered over with the canned fallback either — the traveler is
        // told planning is unavailable, and the failure is recorded and alerted in the one module.
        if (isNonRetryableAiError(aiErr)) {
          const failure = await aiFailureResponse(aiErr, {
            route: "POST /api/trips/:id/generate-itinerary",
            sourceType: "ai_itinerary",
            userId: callerUserId,
          });
          if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
          return res.status(failure.status).json(failure.body);
        }
        // FB-1 step 5 (ledger `2026-10-19-fb1-prompt-cleanup`): a retryable provider failure stores NO draft. The canned
        // fallback it used to store (the same four generic stops on every day, replacing the plan's AI items) is gone:
        // the failure is recorded and answered the way every other AI failure here is (`aiFailureResponse` — 503 with
        // retry-after), the plan is left as it was, the free draft does not count (FD-1 ruling 3), and the traveler
        // can try again.
        const failure = await aiFailureResponse(aiErr, {
          route: "POST /api/trips/:id/generate-itinerary",
          sourceType: "ai_itinerary",
          userId: callerUserId,
        });
        if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
        return res.status(failure.status).json(failure.body);
      }

      // Step 6 (R-aa, R-w): the same storage rules the snapshot writer applies to every other drafting
      // path — nothing before arrival + buffer or past departure − buffer (the ONE rule,
      // `draft-flight-windows`), and an event-named title not confirmed for these dates reduced.
      if (Array.isArray(itineraryData?.days)) {
        const bannedDrops = newBannedCopyDrops();
        itineraryData.days = withNormalizedTravelTitles(
          daysWithinFlightWindows(itineraryData.days, tripAnchors as any, tripStartIso).map((d: any) => ({
            ...d,
            activities: Array.isArray(d.activities) ? reduceUncoveredEventActivities(d.activities, coveringEvents, bannedDrops) : d.activities,
          })),
          trip.destination,
        );
        logBannedCopyDrops("trip-generate", bannedDrops);
      }

      // Post-generation anchor validation (Lane 2a): warn, never block. Attaches
      // conflict notes onto the plan so the data exists (Lane 4 renders it). Skips
      // to a no-op { hasConstraints:false } when the trip has no anchors/boundaries.
      try {
        itineraryData.anchorValidation = validateAnchorConflicts(
          itineraryData.days || [],
          tripAnchors,
          tripBoundaries,
          trip.startDate,
          new Date().toISOString(),
        );
      } catch (vErr) {
        console.error("anchor validation failed (non-blocking):", vErr);
      }

      // Upsert: update if exists, create if not
      const existing = await storage.getGeneratedItineraryByTripId(trip.id);
      let itinerary;
      if (existing) {
        [itinerary] = await db
          .update(generatedItineraries)
          .set({ itineraryData, status: "generated" })
          .where(eq(generatedItineraries.id, existing.id))
          .returning();
      } else {
        itinerary = await storage.createGeneratedItinerary({ tripId: trip.id, itineraryData, status: "generated" });
      }

      // Fire-and-forget: T3 funnel event (AI itinerary generated)
      trackFunnelEvent({
        userId: getUserId(req)!,
        tripId: trip.id,
        eventType: "itinerary_generated",
        funnelStage: "T3",
      }).catch(() => {}); // fire-and-forget funnel event — never blocks itinerary response

      // Rebuild itinerary_items — delete old, insert new.
      // T1-1 (P1, data loss): this used to unconditionally wipe EVERY item for the trip,
      // silently destroying expert-added items (stamped `suggestedBy = 'expert'` by CC-1)
      // alongside the stale AI set. Now the delete PRESERVES expert-attributed rows — their
      // dayNumber/sortOrder are untouched, so they simply keep occupying their existing day/slot
      // while the freshly-generated set is inserted alongside them.
      // D2 (origin provenance, ratified Aug 7 2026): the PROVENANCE LIMITATION noted here
      // previously — traveler-manually-added items were NOT distinguishable from AI-generated
      // ones, both carrying `suggestedBy = null` — is now closed by `itinerary_items.origin`.
      // New rows are stamped 'ai' (this insert loop) or 'traveler' (every user-facing create
      // site) going forward, so the delete now ALSO spares `origin = 'traveler'` rows. Legacy
      // rows with `origin IS NULL` are ambiguous by construction (born before this column
      // existed) and keep the pre-existing replaced behavior — the same
      // `suggestedBy <> 'expert'` fallback as before, now reached only when `origin` itself
      // gives no answer.
      // D-1 money-safety (ledger 2026-08-31-two-surfaces-one-handoff): the origin clause below spares
      // expert/traveler rows, but an `origin='ai'` stop the traveler routed to checkout or purchased
      // was still deletable — a regenerate could drop a paid row and sever its `booking_id`. The shared
      // rebuild guard restricts this delete to rows with no protected status and no booking reference.
      // item-removed:replace — AI itinerary regeneration (delete the prior AI/traveler set,
      // insert the freshly-generated one below). A plan rebuild, not a removal: no `item_removed`
      // signal (§13, R15) — the traveler removed nothing, the generator replaced the set.
      await db.delete(itineraryItems).where(
        and(
          eq(itineraryItems.tripId, trip.id),
          or(
            eq(itineraryItems.origin, "ai"),
            and(
              isNull(itineraryItems.origin),
              or(isNull(itineraryItems.suggestedBy), ne(itineraryItems.suggestedBy, "expert")),
            ),
          ),
          itineraryItemRebuildDeletable(),
          // Smoke 9 S9-1: the plan's lodging anchor is what the draft is built around — never rebuilt.
          itineraryItemNotPlanAnchor(),
        ),
      );

      // Item 2 Phase 1 (ledger 2026-08-23-item2-grounding): build the item set, then run ONE
      // fail-closed grounding pass before writing — a confident match links the item to a bookable
      // catalog service (providerServiceId, which the cart projection already turns into an
      // add-to-cart affordance — Q2 mark-bookable-never-auto-cart) or a recognized DMO place
      // (dmoExtractedPlaceId, informational — Q3), copying the matched entity's REAL coords so the
      // item pins with no client change. No confident match ⇒ the item stays an honest AI suggestion
      // (Q4 fail-closed, §13). Grounding never blocks the build — a failure degrades to ungrounded.
      const builtItems = (itineraryData.days || []).flatMap((day: any) =>
        (day.activities || []).map((activity: any) => ({
          tripId: trip.id,
          title: activity.title || "Activity",
          description: activity.description || "",
          itemType: activity.type || "activity",
          status: "planned" as const,
          dayNumber: day.day,
          startTime: activity.time || "",
          durationMinutes: activity.durationMinutes || 60,
          locationName: activity.locationName || destination,
          estimatedCost: activity.estimatedCost != null ? String(activity.estimatedCost) : null,
          currency: "USD",
          origin: "ai" as const,
          providerServiceId: null as string | null,
          affiliateProductId: null as string | null,
          dmoExtractedPlaceId: null as string | null,
          latitude: null as string | null,
          longitude: null as string | null,
        })),
      );
      const { items: groundedItems } = await groundAiItems(builtItems, trip.destination);
      for (const item of groundedItems) {
        // FD-2 ruling 9: stamped from the row's own origin ('ai' over public inputs ⇒ public).
        await db.insert(itineraryItems).values(stampItemSourceClass(item as Record<string, unknown>) as any);
      }
      enqueuePlanLegRecompute(trip.id); // step 9a ruling 10 (ledger 2026-10-07-step9a-routing-engine)
      if (freeDraftRunId) {
        await promoteFreeDraft(freeDraftRunId, trip.id)
          .catch((e) => console.error("[free-draft] settle failed:", e));
      }

      res.status(201).json(itinerary);
    } catch (err: any) {
      // FD-1 ruling 3: our exception before the draft committed — the run never counts.
      if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
      if (err?.code === "AI_SERVICE_TEMPORARILY_UNAVAILABLE") {
        return res.status(503).json({
          message: "Our AI is experiencing high demand. Please try again in a moment.",
          retryAfterSeconds: err.retryAfterSeconds,
        });
      }
      console.error("Error generating itinerary:", err);
      res.status(500).json({ message: "Failed to generate itinerary" });
    }
  });

  // Request expert booking assistance
  // Ruling 2026-09-04-slip-precondition (lane b), CLAUDE.md Locked Decision 32: no expert
  // touchpoint exists without a slip — the tripId is what authorizes the expert's view of the
  // plan. This endpoint is OVERLOADED by five client callers, some of them plain commerce with
  // no trip involved (e.g. visa-help's service purchase), so tripId stays OPTIONAL on the
  // schema — the ruling binds the ADVISOR ATTACHMENT below, not every caller. A tripId that IS
  // supplied must still resolve to a trip the session owns (404/401), never silently downgraded
  // to a trip-less request. The storefront (storefront.tsx, which also serves `/experts/:id`) is the actual touchpoint this
  // ruling closes: with no trip to share, it sends the traveler through the planning ladder and
  // returns via the existing `?tripId=` handoff before ever calling this endpoint. Validation +
  // ownership authorization lives in expert-booking-request-guard.service.ts (a pure function,
  // no DB) so it can be unit-tested directly; this handler is a thin caller.
  app.post("/api/expert-booking-requests", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!; // §14: acting user is the session, never req.body
      const waitlistGate = await waitlistPurchaseDecisionFor(userId);
      if (!waitlistGate.allowed) {
        return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
      }
      if (userId && await refuseUnverifiedTravelerSender(res, userId)) return;

      // A tripId that isn't even a non-empty string never resolves to a trip; the lookup is
      // skipped in that case and the guard's own schema check reports the honest 400.
      const rawTripId = typeof (req.body as any)?.tripId === "string" ? (req.body as any).tripId : undefined;
      const trip = rawTripId ? await storage.getTrip(rawTripId) : undefined;

      // req.body here supplies only tripId/notes/serviceId/bookingMetadata to the schema — userId
      // is the session value bound above, not read off the body (§14).
      const auth = authorizeExpertBookingRequest(req.body, userId, trip); // money-derive-ok
      if (!auth.ok) {
        return res.status(auth.status).json({ message: auth.message });
      }
      const { tripId, notes, serviceId, bookingMetadata } = auth.data;

      let bookingId: string | undefined;

      // If a specific service is requested, create a service_bookings row.
      // All financial and attribution values are derived server-side from the service record.
      if (serviceId) {
        const service = await storage.getProviderServiceById(serviceId);
        if (!service) {
          return res.status(404).json({ message: "Service not found" });
        }

        // ── D-30's second half (punchlist V-22; ledger `2026-09-15-d28-d31-service-quotes`) ───────
        // This was the FIFTH add rail, and the only one that did not refuse a listing publishing no
        // price: `Number(service.price ?? 0)` birthed a REAL `service_bookings` row at `"0"` for
        // every custom-quote listing, with a commission split computed off zero — the exact §13
        // lie ("no price stated" rendered as "free") that `POST /api/bookings`, both cart add rails
        // and `POST /api/checkout` already refuse. The ruling gives a priceless listing its own
        // rail — a `service_quotes` row via `POST /api/services/:id/quote-requests`, and a booking
        // ONLY at acceptance, priced off the quote — so this rail carries the SAME refusal its four
        // siblings carry: same predicate, same sentence, same reason (§18 rule 1). A PRICED listing
        // is untouched: for every row that passes, `Number(service.price ?? 0)` is `Number(service.price)`.
        if (!hasPublishedPrice(service.price)) {
          return res.status(400).json({
            message: PRICELESS_LISTING_REFUSAL.message,
            reason: PRICELESS_LISTING_REFUSAL.reason,
          });
        }

        // B3 ruling 1 (ledger `2026-10-09-b3-expert-routability`): the storefront request rail
        // books an EXPERT only when that expert is routable — approved, Identity verified, Connect
        // complete, not seed-sourced. Refused BEFORE any row is written, so a non-routable expert
        // never gains a booking or a plan (the advisor author refuses the plan half too). A service
        // provider's listing is outside the expert predicate and is unchanged.
        {
          const { requestRailOwnerAllowed } = await import("./services/expert-routability");
          if (!(await requestRailOwnerAllowed(service.userId))) {
            return res.status(409).json({
              code: "expert_not_routable",
              message: "This expert isn't taking requests yet.",
            });
          }
        }

        // Derive provider and pricing server-side — never trust client input.
        const providerId = service.userId;
        const totalAmount = Number(service.price ?? 0);

        // Determine booking type from the service owner's role so each surface
        // gets the correct commission split (expert 75/25, provider tier-based).
        let platformFeeAmt: string;
        let providerEarningsAmt: string;
        let bookingType: BookingType;

        if (providerId) {
          const [ownerRow] = await db
            .select({ role: users.role, createdAt: users.createdAt })
            .from(users)
            .where(eq(users.id, providerId))
            .limit(1);
          const ownerRole = ownerRow?.role ?? null;

          // isNewExpert: registered within the last 90 days
          // Role-vocabulary audit (Jul 27, 2026): users.role stores "service_provider",
          // NEVER bare "provider" — the previous `ownerRole === "provider"` was always
          // false, silently routing every provider-owned booking through the expert split.
          const ownerIsProvider = isProviderRole(ownerRole);

          bookingType =
            ownerIsProvider ? BookingType.PROVIDER_BOOKING : BookingType.EXPERT_SESSION;

          // ── 1C charge-path repoint (docs/DECISIONS.md ruling 71; completes ruling 69 D6) ──────
          // The RATE this booking records resolves through the SAME D1 seam cart checkout uses:
          // `resolveDirectProviderRate` makes ONE call into `resolveProviderRate` (§18 rule 1 —
          // delegate, never re-implement), and `pickOwnerShareRate` applies the ONE precedence
          // (rails → direct D1 band → legacy). The direct band deliberately OUTRANKS the per-service
          // `revenueShareRate` snapshot, which ruling 47 dethroned as a first operand — pricing a
          // booking off the stale snapshot here would defeat an admin band edit exactly as the cart
          // path already prevents. §14/§18: the rate is server-resolved from `fee_bands`, never from
          // `req.body` and never from the snapshot as an override.
          //
          // A refusal (expert lane / no category / breached band guard) never throws — the seam
          // leaves the INCUMBENT legacy rate standing for that line, so a booking-create is never the
          // casualty of a misconfigured band (the ruling-70 disposition-6 fallback posture, reused —
          // not a second handler). The legacy operand is now the RESOLVED share (ledger
          // 2026-11-30-zero-platform-commission): it used to be the per-service `revenueShareRate`
          // snapshot, else `calculateCommission`'s hardcoded pre-1C share. An expert line has no D1
          // band, so it always lands on this lane — and a 75% snapshot stamped when the listing was
          // created would keep charging 25% after the band went to 0%. The resolver is the rate
          // authority; the provider lane is priced by `direct` above and never reaches this operand.
          const directRate = await resolveDirectProviderRate({
            serviceOwnerUserId: providerId,
            ownerRole,
            categoryId: service.categoryId ?? null,
            serviceId,
          });
          const resolvedOwnerRates = await resolveCommissionRates(
            ownerIsProvider
              ? { source: "provider", providerId }
              : { category: "default", expertId: providerId },
          );
          const { shareRate: ownerShareRate } = pickOwnerShareRate({
            railsShareRate: null,
            direct: directRate,
            legacyShareRate: resolvedOwnerRates.expertShareRate,
          });
          platformFeeAmt = (totalAmount * (1 - ownerShareRate)).toFixed(2);
          providerEarningsAmt = (totalAmount * ownerShareRate).toFixed(2);
        } else {
          // No owner on record — fall back to expert standard split
          const commission = calculateCommission(totalAmount, BookingType.EXPERT_SESSION);
          platformFeeAmt = commission.platformFee.toFixed(2);
          providerEarningsAmt = (commission.expertPayout ?? 0).toFixed(2);
          bookingType = BookingType.EXPERT_SESSION;
        }

        const booking = await storage.createServiceBooking({
          serviceId,
          travelerId: userId,
          providerId,
          tripId: tripId || null,
          // D-11 (ledger `2026-09-15-d11-no-item-booking-exception`): the NAMED-CLASS mark. This
          // rail births a booking REQUEST for an expert's help on a plan — what attaches it to the
          // trip is the advisor row below, never an `itinerary_items` row, and the rail carries no
          // item reference it could link. So a trip-bearing row here is the ratified migration
          // EXCEPTION and says so on itself, rather than surfacing as unexplained drift.
          // Composed SERVER-SIDE through the ONE composer (§18 rule 1); the key is in
          // `SERVER_AUTHORED_BOOKING_DETAIL_KEYS`, so no client body can plant it.
          bookingDetails: { notes, ...noItemBookingDetail("expert_booking_request") },
          status: "pending",
          totalAmount: String(totalAmount),
          platformFee: platformFeeAmt,
          providerEarnings: providerEarningsAmt,
          ...(bookingMetadata ? { bookingMetadata } : {}),
        } as any);
        bookingId = booking.id;

        // Ruling 2026-09-04-slip-precondition (lane b): when the request named a tripId, it was
        // already verified above to be owned by this session — that authorized tripId attaches
        // the expert as an advisor the same way a routed lead does — ONE implementation
        // (ensureTripAdvisorRow, server/services/booking-actions.service.ts), one more caller
        // (§18 rule 1). A tripId-less request (plain commerce — e.g. visa-help's service
        // purchase) creates the booking exactly as before and attaches NO advisor — this
        // endpoint is overloaded by five callers and only the ones that actually share a plan
        // are an expert touchpoint. providerId is the storefront's own expert/provider
        // (resolved server-side from the service record, never from req.body — §14), so when
        // a trip IS present this is exactly the account the traveler requested help from.
        if (providerId && tripId) {
          await ensureTripAdvisorRow(tripId, providerId, notes || null).catch(err =>
            console.error("[ExpertBookingRequest] Failed to create advisor row:", err)
          );
        }

        // The expert door's `expert_request_sent` (ledger `2026-09-29-expert-door`): a request that
        // names a plan. NOT `expert_requested`, which is the PAID event written by the payment path
        // and carries no plan; this row is the request itself. Fire-and-forget — an analytics row
        // never fails the request (§15b).
        if (tripId && serviceId) {
          void trackFunnelEvent({
            userId,
            tripId,
            eventType: "expert_request_sent",
            funnelStage: "SLIP",
            eventData: expertRequestSentProperties((service as any).expertOfferingTypeKey ?? null, serviceId),
          });
        }

        // NO T6 revenue event here: this is a booking REQUEST — nothing has been charged. Revenue is
        // recorded by the paid transition itself (`promoteOneBooking` / `promoteBalancePayment`,
        // ledger `2026-09-27-funnel-revenue-on-paid`). Do not re-add an emitter at request time.

        // Notify the expert/provider that a new booking request has arrived
        try {
          const traveler = await storage.getUser(userId);
          const travelerName = traveler
            ? [traveler.firstName, traveler.lastName].filter(Boolean).join(" ") || traveler.email || "A traveler"
            : "A traveler";
          await storage.createNotification({
            userId: providerId,
            type: "booking_request",
            title: "New Booking Request",
            message: `${travelerName} requested "${service.serviceName}" ($${totalAmount.toFixed(2)})`,
            relatedId: booking.id,
            relatedType: "booking",
            data: {
              bookingId: booking.id,
              serviceName: service.serviceName,
              travelerName,
              amount: totalAmount.toFixed(2),
            },
          });

          // Send email alert to the provider (skipped when they have opted out)
          const provider = await storage.getUser(providerId);
          if (provider?.email && provider.emailBookingAlerts !== false) {
            const { enqueueBookingAlertEmail } = await import("./services/email-outbox.service");
            const providerName = [provider.firstName, provider.lastName].filter(Boolean).join(" ") || provider.email;
            // Through the retrying outbox (board #1564) — never throws, retried on a Resend outage.
            await enqueueBookingAlertEmail({
              providerEmail: provider.notificationEmail || provider.email,
              providerName,
              bookingId: booking.id,
              serviceName: service.serviceName,
              travelerName,
              amount: totalAmount.toFixed(2),
            });
          }
        } catch (notifErr) {
          // Non-fatal: log but don't fail the booking creation
          console.error("Failed to create booking notification:", notifErr);
        }

        // Expose commission breakdown on the booking confirmation response.
        // Stored as local vars so the res.json() below can include them.
        (req as any).__bookingCommission = {
          subtotal: totalAmount,
          platformFee: Number(platformFeeAmt),
          ...(bookingType === BookingType.EXPERT_SESSION
            ? { expertPayout: Number(providerEarningsAmt) }
            : { providerPayout: Number(providerEarningsAmt) }),
          bookingType,
          commissionRate:
            totalAmount > 0 ? Number(platformFeeAmt) / totalAmount : 0,
        };
      } else if (tripId) {
        // No specific service — route inquiry to relevant experts for the trip destination
        try {
          const trip = await storage.getTrip(tripId);
          if (trip) {
            const destination = trip.destination?.toLowerCase() || '';
            const traveler = await storage.getUser(userId);
            const travelerName = traveler
              ? [traveler.firstName, traveler.lastName].filter(Boolean).join(" ") || traveler.email || "A traveler"
              : "A traveler";

            // Find experts specializing in this destination
            const expertsResult = await db.execute(sql`
              SELECT DISTINCT u.id, u.first_name, u.last_name
              FROM users u
              JOIN local_expert_forms lef ON u.id = lef.user_id
              WHERE u.role = 'expert' AND u.status = 'verified'
                AND (LOWER(lef.destinations) LIKE LOWER(${'%' + destination + '%'})
                  OR LOWER(u.display_name) LIKE LOWER(${'%' + destination + '%'}))
              LIMIT 15
            `);

            for (const expert of (expertsResult.rows || []) as any[]) {
              try {
                await storage.createNotification({
                  userId: expert.id,
                  type: 'expert_inquiry',
                  title: 'New Expert Inquiry',
                  message: `${travelerName} is looking for expert help planning a trip to ${trip.destination}.`,
                  relatedId: tripId,
                  relatedType: 'trip',
                  data: {
                    tripId,
                    destination: trip.destination,
                    notes,
                    travelerName,
                  },
                });
              } catch (err) {
                console.error(`Failed to notify expert ${expert.id} of inquiry:`, err);
              }
            }
          }
        } catch (routeErr) {
          // Non-fatal: log but don't fail the inquiry submission
          console.error("Failed to route inquiry to experts:", routeErr);
        }
      }

      res.status(201).json({
        success: true,
        message: bookingId
          ? "Booking request submitted successfully"
          : "Inquiry submitted — no service selected so no booking record was created",
        tripId,
        bookingId: bookingId || null,
        bookingCreated: !!bookingId,
        requestedAt: new Date().toISOString(),
        // Commission breakdown — present only when a booking record was created
        ...((req as any).__bookingCommission ?? {}),
      });
    } catch (err) {
      console.error("Error creating expert booking request:", err);
      res.status(500).json({ message: "Failed to submit expert booking request" });
    }
  });

  // Tourist Places Routes
  app.get(api.touristPlaces.search.path, async (req, res) => {
    const query = req.query.query as string;
    if (!query) return res.json([]);
    const results = await storage.searchTouristPlaces(query);
    res.json(results);
  });

  // Chats Routes
  // SECURITY: User data is sanitized and contact info in messages is redacted
  app.get(api.chats.list.path, isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // Redaction tier is an authorization decision → DB role (CLAUDE.md §2; audit finding 8
    // class). The session's `claims.role` is a login-time snapshot with a 7-day TTL, so a
    // demoted admin kept sanitizeUserForRole's full-PII branch on every chat participant.
    const userRole = (await getDbRole(req)) ?? 'user';
    const chats = await storage.getChats(userId);
    
    // Log access for audit trail
    storage.logAccess({
      actorId: userId,
      actorRole: userRole,
      action: 'view_chats',
      resourceType: 'chat',
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });
    
    // Enrich chats with sanitized participant info and redacted messages
    const enrichedChats = await Promise.all(chats.map(async (chat) => {
      // Get the other participant's info (sanitized)
      const otherUserId = chat.senderId === userId ? chat.receiverId : chat.senderId;
      
      // Redact any contact info from message content
      const redactedMessage = redactContactInfo(chat.message);
      
      let participant = null;
      if (otherUserId) {
        const otherUser = await storage.getUser(otherUserId);
        if (otherUser) {
          const sanitizedUser = sanitizeUserForRole(otherUser, userRole, false);
          participant = {
            ...sanitizedUser,
            displayName: getDisplayName(otherUser.firstName, otherUser.lastName)
          };
        }
      }
      
      return {
        ...chat,
        message: redactedMessage, // Contact info redacted
        participant
      };
    }));
    
    res.json(enrichedChats);
  });

  // Locked Decision 40, lane 1: the id-addressed input stays alive for one release so no client
  // breaks, and warns ONCE PER PROCESS (never per message — a per-message log would be noise on a
  // busy instance and would be muted long before lane 3) so "have clients stopped sending it yet?"
  // is answerable from a boot log rather than by guessing.
  let warnedDeprecatedReceiverId = false;
  function warnDeprecatedReceiverIdOnce() {
    if (warnedDeprecatedReceiverId) return;
    warnedDeprecatedReceiverId = true;
    console.warn(
      "[chat] DEPRECATED: POST /api/chats received a body-sourced receiverId. " +
        "Address conversations by handle/service/booking (POST /api/conversations/start) or by " +
        "public conversationId — CLAUDE.md Locked Decision 40. Removed after lane 3.",
    );
  }

  // CLAUDE.md Locked Decision 40 (ledger `2026-09-05-user-id-is-internal`): this rail now accepts
  // `{ conversationId: <PUBLIC id>, message }` — the server resolves the counterpart from the
  // SESSION USER'S OWN conversations, so no user id crosses the wire in either direction. The
  // legacy `{ receiverId }` shape still works and is DEPRECATED — removed after lane 3.
  app.post(api.chats.create.path, isAuthenticated, async (req, res) => {
     try {
      // Sender is always the session user — a body-sent senderId would let any
      // authenticated user write messages as someone else (§14's identity rule,
      // applied to chat integrity). Unchanged by Locked Decision 40; the ruling adds the same
      // rule for the RECIPIENT.
      const sessionUserId = getUserId(req)!;

      // CANONICAL PATH: a public conversation id. Resolved against the caller's own threads
      // (`resolvePublicConversationId`), so a non-participant holding a valid-looking id resolves
      // nothing. A public id that does not resolve is a 404 — the same answer as "no such thread"
      // and "not yours", so the rail is not an oracle (§13).
      const publicConversationId = (req.body as any)?.conversationId;
      if (messagingService.isPublicConversationIdShape(publicConversationId)) {
        const resolved = await messagingService.resolvePublicConversationId(sessionUserId, publicConversationId);
        if (!resolved) return res.status(404).json({ message: "Conversation not found" });
        const input = api.chats.create.input.parse({
          ...(req.body as any),
          conversationId: undefined,
          senderId: sessionUserId,
          receiverId: resolved.otherUserId,
        });
        if (await refuseUnverifiedTravelerContact(res, sessionUserId, resolved.otherUserId)) return;
        const isNewConversation = !(await messagingService.hasExistingConversation(sessionUserId, resolved.otherUserId));
        const rate = checkMessageRateLimit({ senderId: sessionUserId, recipientId: resolved.otherUserId, isNewConversation, peerIp: req.ip });
        if (!rate.allowed) {
          res.setHeader("Retry-After", String(rate.retryAfterSec ?? 60));
          return res.status(429).json({ message: rate.message, scope: rate.scope, retryAfter: rate.retryAfterSec });
        }
        const chat = await storage.createChat({ ...input, senderId: sessionUserId, receiverId: resolved.otherUserId });
        const frame = {
          type: "chat",
          id: chat.id,
          senderId: sessionUserId,
          recipientId: chat.receiverId,
          content: chat.message,
          timestamp: chat.createdAt?.toISOString?.() || new Date().toISOString(),
        };
        await dispatchMessagingEvent(
          "messaging.chat-realtime-fanout",
          "chat.realtime.requested",
          frame,
          { recipientId: chat.receiverId, messageId: chat.id, transport: "http" },
          () => broadcastToUser(String(chat.receiverId), frame),
        );
        // The response carries the PUBLIC id; the row's own id-shaped fields are the deprecated
        // half and lane 2/3 remove them.
        return res.status(201).json({ ...chat, conversationId: publicConversationId });
      }

      const input = api.chats.create.input.parse(req.body);
      const recipientId = (input as any).receiverId as string | undefined;
      if (recipientId) {
        if (await refuseUnverifiedTravelerContact(res, sessionUserId, recipientId)) return;
        warnDeprecatedReceiverIdOnce();
        const isNewConversation = !(await messagingService.hasExistingConversation(sessionUserId, recipientId));
        const rate = checkMessageRateLimit({ senderId: sessionUserId, recipientId, isNewConversation, peerIp: req.ip });
        if (!rate.allowed) {
          res.setHeader("Retry-After", String(rate.retryAfterSec ?? 60));
          return res.status(429).json({ message: rate.message, scope: rate.scope, retryAfter: rate.retryAfterSec });
        }
      }
      const chat = await storage.createChat({ ...input, senderId: sessionUserId });

      // Live-push to the recipient's open chat client (same frame shape as the /ws relay).
      const frame = {
        type: "chat",
        id: chat.id,
        senderId: sessionUserId,
        recipientId: chat.receiverId,
        content: chat.message,
        timestamp: chat.createdAt?.toISOString?.() || new Date().toISOString(),
      };
      await dispatchMessagingEvent(
        "messaging.chat-realtime-fanout",
        "chat.realtime.requested",
        frame,
        { recipientId: chat.receiverId, messageId: chat.id, transport: "http" },
        () => broadcastToUser(String(chat.receiverId), frame),
      );

      res.status(201).json(chat);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      // Block enforcement: storage.createChat throws a sentinel when a block exists in
      // either direction. Return a deterministic 403 so the client can surface a clear
      // message rather than leaving the request hanging or treating it as a server error.
      if ((err as any)?.code === "BLOCKED_USER") {
        return res.status(403).json({ message: "You cannot send messages to this user." });
      }
      throw err;
    }
  });

  // Help Guide Trips Routes
  app.get(api.helpGuideTrips.list.path, async (req, res) => {
    const trips = await storage.getHelpGuideTrips();
    res.json(trips);
  });

  app.get(api.helpGuideTrips.get.path, async (req, res) => {
    const trip = await storage.getHelpGuideTrip(req.params.id);
    if (!trip) return res.status(404).json({ message: "Trip not found" });
    res.json(trip);
  });

  // Vendors Routes
  //
  // CLAUDE.md §14 applied to READS (ledger `2026-09-05-vendors-read-scope`; found by the sweep
  // that landed `2026-09-05-custom-venues-owner-scope`). This route was UNAUTHENTICATED, took
  // `createdById` off the query string, and its storage reader JOINED `users` — so any caller at
  // all, with no session, received the whole vendor table with the CREATING ACCOUNT'S EMAIL on
  // every row, and could enumerate one named account's creations at will. Nothing errored; the
  // page renders identically either way.
  //
  // THE SHAPE OF THE FIX, and why it is not the custom-venues shape:
  //
  //   1. `isAuthenticated`. There is no anonymous consumer — the only caller is
  //      `client/src/pages/vendors.tsx`, which App.tsx mounts behind `ProtectedRoute` — so the
  //      gate costs nothing and closes the "no session at all" half.
  //   2. The list is NOT owner-scoped, deliberately. Every signed-in traveler legitimately browses
  //      the whole directory ("Browse trusted service providers"); scoping the ROWS to the session
  //      user would hide listings the caller is entitled to see, which is a §13 lie by omission. A
  //      vendor row is a shared business listing, not a user-owned private row — the opposite of
  //      `custom_venues`, which is why this lane's shape differs from that one's.
  //   3. The CREATOR is the privileged part, so it leaves this route entirely. The browse reader
  //      does not join `users` at all, and `projectVendorForDirectory` is the second layer over it
  //      (§18's "so every caller is covered" placement, applied to a column on the way OUT).
  //   4. The creator FILTER moves to `GET /api/admin/vendors` below, under the §2 blanket
  //      `adminApiGuard`. It is not merely ignored here — it is not read here, which is strictly
  //      stronger, and it puts an admin-audit control on an admin path beside the audit export
  //      that already lives there. A per-route exemption in `check-query-userid-reads.cjs` was the
  //      alternative and was REJECTED: it would have made that guard permanently blind to the one
  //      route this lane exists to fix.
  //
  // NOT BUILT, deliberately: a "vendors I added" self-filter. Nothing in the UI asks for one, and
  // inventing a feature inside a security fix is how a fix grows a surface nobody reviewed.
  app.get("/api/vendors", isAuthenticated, async (req, res) => {
    const { category, city } = req.query;
    const vendorList = await storage.getVendorsForDirectory(
      category as string | undefined,
      city as string | undefined,
    );
    res.json(vendorList.map((vendor) => projectVendorForDirectory(vendor as any)));
  });

  // Admin vendor directory: the same listing WITH creator provenance, plus the creator filter the
  // admin screen's dropdown drives. Rides the §2 blanket `adminApiGuard` mounted above
  // (`app.use("/api/admin", adminApiGuard)`) — the role is a DB lookup on the session, never a
  // request-supplied value — with `isAuthenticated` kept as belt-and-suspenders in the same style
  // as the export route beneath it. `createdById` is caller-chosen HERE by design: auditing who
  // created what across the whole directory is precisely what an admin surface is for.
  app.get("/api/admin/vendors", isAuthenticated, async (req, res) => {
    const { category, city, createdById } = req.query;
    const vendorList = await storage.getVendorsWithCreator(
      category as string | undefined,
      city as string | undefined,
      createdById as string | undefined,
    );
    res.json(vendorList);
  });

  // Admin-only offline audit export. Creator provenance is read-only: the export derives
  // display fields from the existing nullable createdById relationship and never backfills
  // or changes that immutable source field.
  app.get("/api/admin/vendors/export", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) {
        return res.status(401).json({ message: "Authentication required" });
      }
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const vendorList = await storage.getVendorsWithCreator();
      const csv = formatVendorAuditCsv(vendorList);

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="vendor-creator-export-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
      return res.send(csv);
    } catch (err) {
      console.error("Admin vendor export error:", err);
      return res.status(500).json({ message: "Failed to export vendors" });
    }
  });

  // CLAUDE.md §2/§19 gap (endpoint-auth completeness sweep, Aug 29 2026): this route was
  // `isAuthenticated`-only — any signed-in traveler could POST a live, publicly-listed vendor row
  // (`GET /api/vendors` above is fully public and `vendors.status` defaults `'active'`, so the row
  // is immediately world-visible). NOT admin-only by design: `client/src/pages/vendors.tsx` gates
  // its "Add Vendor" dialog on `isPlanner` (PLANNER_ROLES = admin + EARNER_ROLES + the "provider"
  // client alias), so `requireAdmin` here would break the legitimate expert/provider add-vendor
  // flow — `isEarner` (shared/roles.ts `isEarnerRole` = expert-family OR provider, plus admin) is
  // the server-side mirror of that same UI gate, queried from the SESSION (never `req.body`, §14).
  app.post("/api/vendors", isAuthenticated, isEarner, async (req, res) => {
    try {
      const input = insertVendorSchema.parse(req.body);
      const creatorId = getUserId(req);
      if (!creatorId) {
        return res.status(401).json({ message: "Authentication required" });
      }
      // Creator provenance is immutable application metadata: it comes from the authenticated
      // session, never from request JSON. insertVendorSchema also omits createdById defensively.
      const vendor = await storage.createVendor({ ...input, createdById: creatorId });
      res.status(201).json(vendor);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      console.error("Error creating vendor:", err);
      res.status(500).json({ message: "Failed to create vendor" });
    }
  });

  // === Expert Application Routes ===
  
  // Get current user's expert application
  // CC-8: verified no client surface calls this route at all (the expert console's status
  // pages read /api/expert/application-status instead — see EXPERT_APPLICATION_PUBLIC_FIELDS'
  // comment); projected anyway rather than left as a directly-reachable full-row internals leak.
  app.get("/api/expert-application", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const form = await storage.getLocalExpertForm(userId);
    res.json(form ? pickPublicFields(form, EXPERT_APPLICATION_PUBLIC_FIELDS) : null);
  });

  // Intake bio mirror (intake-fixes C1/C2, decision-maker ratified Aug 27 2026): onboarding
  // writes the bio to users.bio IN ADDITION to the role form, mirroring what the profile
  // editor already does (see the PATCH profile handler's userUpdates.bio below) — because the
  // public storefront (/s/:handle) and the /api/experts browse listing read users.bio, which
  // onboarding previously never filled. The read stays on users.bio; the intake fills it.
  // Unconditional overwrite matches the editor's posture (the newest submission is the newest
  // statement); empty/absent bio never writes (§13 — no fabricated empty-string bio). Failure
  // is logged, never fails the submission — the form row is already committed, and the
  // backfill script (scripts/backfill-users-bio.cjs) sweeps up any missed mirror.
  async function mirrorBioToUsersRow(userId: string, bio: unknown): Promise<void> {
    if (typeof bio !== "string" || bio.trim().length === 0) return;
    try {
      await dispatchProviderEvent(
        "provider.application-bio-mirror",
        "application.bio_mirror",
        null,
        { userId },
        async () => {
          await db.update(users).set({ bio: bio.trim() }).where(eq(users.id, userId));
        },
      );
    } catch (e: any) {
      console.error("[intake-bio-mirror] users.bio mirror failed:", e?.message);
    }
  }

  // DX-3 (option A): the application carries its picked neighborhoods; the service applies the cap.
  const applicationNeighborhoodClaimsSchema = z.object({
    neighborhoodClaims: z.array(z.object({ neighborhoodId: z.string().min(1) })).max(100).optional(),
    neighborhoodCapture: z.unknown().optional(),
  });

  // Submit expert application
  app.post("/api/expert-application", isAuthenticated, strictRateLimiter, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      const existing = await storage.getLocalExpertForm(userId);
      if (existing) {
        if (existing.status === "rejected") {
          // Resubmission after rejection: upsert the existing row and reset to pending
          // sanitizeObject (via sanitizeDeep) recurses into knowledgeProofAnswers[].answer.
          const input = sanitizeObject(insertLocalExpertFormSchema.parse(req.body));
          const imgErr = validateImageDataUrl(input.govId, "govId") ?? validateImageDataUrl(input.travelLicence, "travelLicence");
          if (imgErr) return res.status(400).json({ message: imgErr });
          const claimsParsed = applicationNeighborhoodClaimsSchema.safeParse(req.body ?? {});
          if (!claimsParsed.success) return res.status(400).json(zodErrorBody(claimsParsed.error));
          const form = await storage.updateLocalExpertForm(existing.id, {
            ...input,
            status: "pending",
            rejectionMessage: null,
          });
          const neighborhoodClaims = await saveApplicationClaims({
            userId,
            city: form!.city ?? null,
            claims: claimsParsed.data.neighborhoodClaims ?? [],
            capture: claimsParsed.data.neighborhoodCapture,
          });
          await mirrorBioToUsersRow(userId, input.bio);
          void scoreKnowledgeProof(
            (form!.knowledgeProofAnswers as KnowledgeProofAnswerInput[]) ?? [],
            KNOWLEDGE_PROOF_QUESTIONS,
            form!.localityProof ?? null,
            form!.city ?? "",
          )
            .then((s) => storage.updateLocalExpertFormKnowledgeScore(form!.id, s))
            .catch((e: any) => console.error("[expertise-scoring] persist failed:", e?.message));
          // CC-8: project the response — see EXPERT_APPLICATION_PUBLIC_FIELDS for why.
          // Same honest clamp signal as the create path below. NOTE (recorded, not fixed here):
          // `storage.updateLocalExpertForm` carries no clamp of its own, so on this resubmission
          // rail an unknown key reaches the FK — this comparison reports what the row ended up
          // with either way, and never invents a clamp that did not happen.
          return res.status(200).json({
            ...pickPublicFields(form!, EXPERT_APPLICATION_PUBLIC_FIELDS),
            offeringTypeKeyUnrecorded: offeringKeyUnrecorded(input.offeringTypeKey, form!.offeringTypeKey),
            neighborhoodClaims,
          });
        }
        return res.status(400).json({ message: "You already have an application submitted" });
      }

      // sanitizeObject (via sanitizeDeep) recurses into knowledgeProofAnswers[].answer.
      const input = sanitizeObject(insertLocalExpertFormSchema.parse(req.body));
      const imgErr = validateImageDataUrl(input.govId, "govId") ?? validateImageDataUrl(input.travelLicence, "travelLicence");
      if (imgErr) return res.status(400).json({ message: imgErr });
      const claimsParsed = applicationNeighborhoodClaimsSchema.safeParse(req.body ?? {});
      if (!claimsParsed.success) return res.status(400).json(zodErrorBody(claimsParsed.error));
      const form = await storage.createLocalExpertForm({ ...input, userId });
      const neighborhoodClaims = await saveApplicationClaims({
        userId,
        city: form.city ?? null,
        claims: claimsParsed.data.neighborhoodClaims ?? [],
        capture: claimsParsed.data.neighborhoodCapture,
      });
      await mirrorBioToUsersRow(userId, input.bio);
      // Field-knowledge Phase 0 D5 (amended): when the picker had no city_neighborhoods rows for
      // this city and the applicant holds no claim, stamp the honest skip so ops can backfill the
      // claim when that market's rows land. Server-derived, idempotent, never blocks the submit.
      try {
        await dispatchProviderEvent(
          "provider.expert-application-neighborhood-stamp",
          "expert_application.neighborhood_stamp",
          null,
          { formId: form.id, userId },
          () => stampNoNeighborhoodsAvailable({ formId: form.id, userId, city: form.city ?? null }),
        );
      } catch (e: any) {
        console.error("[neighborhood-claims] no-neighborhoods stamp failed:", e?.message);
      }
      // Kyoto Knowledge-Bar (advisory): score the knowledge-proof answers in the background and store
      // the result for the admin queue. Fire-and-forget — best-effort, never blocks the submission.
      void scoreKnowledgeProof(
        (form.knowledgeProofAnswers as KnowledgeProofAnswerInput[]) ?? [],
        KNOWLEDGE_PROOF_QUESTIONS,
        form.localityProof ?? null,
        form.city ?? "",
      )
        .then((s) => storage.updateLocalExpertFormKnowledgeScore(form.id, s))
        .catch((e: any) => console.error("[expertise-scoring] persist failed:", e?.message));
      // CC-8: project the response — see EXPERT_APPLICATION_PUBLIC_FIELDS for why.
      // The clamp is VISIBLE (ledger `2026-09-04-earn-planner-roles`): `offering_type_key` FKs into
      // expert_offering_types (migration 107) and storage clamps an unknown key to NULL rather than
      // failing the signup. When that happened, say so — the applicant picked something and the
      // platform did not record it, which is a different fact from picking nothing (§13). Derived by
      // comparing what we sent against what came back; the rule itself lives in the storage writer
      // and is not restated here (§18 rule 1).
      res.status(201).json({
        ...pickPublicFields(form, EXPERT_APPLICATION_PUBLIC_FIELDS),
        offeringTypeKeyUnrecorded: offeringKeyUnrecorded(input.offeringTypeKey, form.offeringTypeKey),
        neighborhoodClaims,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      // A concurrent duplicate lost the per-user lock (board #1725): same answer as a sequential one.
      if (err instanceof ExpertApplicationExistsError) {
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      console.error("Error creating expert application:", err);
      res.status(500).json({ message: "Failed to submit application" });
    }
  });

  // Alias: /api/expert-forms -> /api/expert-application (for API compatibility)
  app.post("/api/expert-forms", isAuthenticated, strictRateLimiter, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await storage.getLocalExpertForm(userId);
      if (existing) {
        if (existing.status === "rejected") {
          // Resubmission after rejection: upsert the existing row and reset to pending
          // sanitizeObject (via sanitizeDeep) recurses into knowledgeProofAnswers[].answer.
          const input = sanitizeObject(insertLocalExpertFormSchema.parse(req.body));
          const imgErr = validateImageDataUrl(input.govId, "govId") ?? validateImageDataUrl(input.travelLicence, "travelLicence");
          if (imgErr) return res.status(400).json({ message: imgErr });
          const form = await storage.updateLocalExpertForm(existing.id, {
            ...input,
            status: "pending",
            rejectionMessage: null,
          });
          await mirrorBioToUsersRow(userId, input.bio);
          void scoreKnowledgeProof(
            (form!.knowledgeProofAnswers as KnowledgeProofAnswerInput[]) ?? [],
            KNOWLEDGE_PROOF_QUESTIONS,
            form!.localityProof ?? null,
            form!.city ?? "",
          )
            .then((s) => storage.updateLocalExpertFormKnowledgeScore(form!.id, s))
            .catch((e: any) => console.error("[expertise-scoring] persist failed:", e?.message));
          // CC-8: project the response — see EXPERT_APPLICATION_PUBLIC_FIELDS for why.
          return res.status(200).json(pickPublicFields(form!, EXPERT_APPLICATION_PUBLIC_FIELDS));
        }
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      // sanitizeObject (via sanitizeDeep) recurses into knowledgeProofAnswers[].answer.
      const input = sanitizeObject(insertLocalExpertFormSchema.parse(req.body));
      const imgErr = validateImageDataUrl(input.govId, "govId") ?? validateImageDataUrl(input.travelLicence, "travelLicence");
      if (imgErr) return res.status(400).json({ message: imgErr });
      const form = await storage.createLocalExpertForm({ ...input, userId });
      await mirrorBioToUsersRow(userId, input.bio);
      // Field-knowledge Phase 0 D5 (amended): when the picker had no city_neighborhoods rows for
      // this city and the applicant holds no claim, stamp the honest skip so ops can backfill the
      // claim when that market's rows land. Server-derived, idempotent, never blocks the submit.
      try {
        await dispatchProviderEvent(
          "provider.expert-application-neighborhood-stamp",
          "expert_application.neighborhood_stamp",
          null,
          { formId: form.id, userId },
          () => stampNoNeighborhoodsAvailable({ formId: form.id, userId, city: form.city ?? null }),
        );
      } catch (e: any) {
        console.error("[neighborhood-claims] no-neighborhoods stamp failed:", e?.message);
      }
      // Kyoto Knowledge-Bar (advisory): score the knowledge-proof answers in the background and store
      // the result for the admin queue. Fire-and-forget — best-effort, never blocks the submission.
      void scoreKnowledgeProof(
        (form.knowledgeProofAnswers as KnowledgeProofAnswerInput[]) ?? [],
        KNOWLEDGE_PROOF_QUESTIONS,
        form.localityProof ?? null,
        form.city ?? "",
      )
        .then((s) => storage.updateLocalExpertFormKnowledgeScore(form.id, s))
        .catch((e: any) => console.error("[expertise-scoring] persist failed:", e?.message));
      // CC-8: project the response — see EXPERT_APPLICATION_PUBLIC_FIELDS for why.
      res.status(201).json(pickPublicFields(form, EXPERT_APPLICATION_PUBLIC_FIELDS));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if (err instanceof ExpertApplicationExistsError) {
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      res.status(500).json({ message: "Failed to submit application" });
    }
  });

  // Admin: Payout-gap report — approved experts who haven't completed Stripe Connect
  app.get("/api/admin/expert-payout-gap", isAuthenticated, async (req, res) => {
    const user = await db.select().from(users).where(eq(users.id, getUserId(req)!)).then(r => r[0]);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const rows = await db.execute(sql`
        SELECT
          lef.user_id               AS expert_id,
          u.first_name              AS first_name,
          u.last_name               AS last_name,
          u.email                   AS email,
          lef.city                  AS destination,
          lef.created_at            AS approval_date,
          lef.stripe_connect_status AS stripe_connect_status
        FROM local_expert_forms lef
        JOIN users u ON u.id = lef.user_id
        WHERE lef.status = 'approved'
          AND (lef.stripe_connect_status IS NULL OR lef.stripe_connect_status != 'complete')
        ORDER BY lef.created_at DESC
      `);
      const experts = (rows.rows || []).map((r: any) => ({
        expertId: r.expert_id,
        name: `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.expert_id,
        email: r.email,
        destination: r.destination,
        approvalDate: r.approval_date,
        stripeConnectStatus: r.stripe_connect_status ?? "not_started",
      }));
      res.json({ count: experts.length, experts });
    } catch (err) {
      console.error("[payout-gap] error:", err);
      res.status(500).json({ message: "Failed to fetch payout gap report" });
    }
  });

  // === Provider Application Routes ===

  // Rejected/deleted/deactivated forms are retained as history. A provider may submit a new
  // current application after one of those terminal/history states, but concurrent requests
  // for a current application are guarded by the database partial unique index.
  const PROVIDER_APPLICATION_HISTORY_STATUSES = new Set(["rejected", "deleted", "deactivated"]);
  const isCurrentProviderApplication = (form: { status?: string | null } | undefined): boolean =>
    !!form && !PROVIDER_APPLICATION_HISTORY_STATUSES.has(form.status ?? "");
  
  // Get current user's provider application
  app.get("/api/provider-application", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const form = await storage.getServiceProviderForm(userId);
    const [userRow] = await db
      .select({
        providerVerificationStatus: users.providerVerificationStatus,
        backgroundCheckConfirmed: users.backgroundCheckConfirmed,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    // The application row carries identity/business verification; the account row
    // carries the separate category/background gate. Return both from the same
    // canonical application read so seed reports and provider clients can compare
    // one complete verification state.
    res.json(
      form
        ? {
            ...form,
            providerVerificationStatus: userRow?.providerVerificationStatus ?? "pending",
            backgroundCheckConfirmed: userRow?.backgroundCheckConfirmed ?? false,
          }
        : null,
    );
  });

  // Submit provider application
  app.post("/api/provider-application", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      const existing = await storage.getServiceProviderForm(userId);
      if (isCurrentProviderApplication(existing)) {
        return res.status(400).json({ message: "You already have an application submitted" });
      }

      const input = insertServiceProviderFormSchema.parse(req.body);
      const form = await storage.createServiceProviderForm({ ...input, userId });
      // Intake-fixes C2 (ratified): service_provider_forms.description IS the provider's
      // public bio — mirror it into users.bio, the column /s/:handle and the directory read.
      // The description column stays the form's field; it is no longer collected-never-read.
      await mirrorBioToUsersRow(userId, input.description);
      res.status(201).json(form);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if ((err as any)?.code === "23505" || (err as any)?.cause?.code === "23505") {
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      console.error("Error creating provider application:", err);
      res.status(500).json({ message: "Failed to submit application" });
    }
  });

  // Ruling 85: SET / UPDATE / CLEAR the provider's account-level office / place-of-business
  // location AFTER onboarding. Owner-gated — the row is resolved by the SESSION userId, never a
  // body id, so a provider can only ever touch their OWN service_provider_forms row. The body is an
  // ALLOWLIST (a hand-written zod pick of just `officeLocation`) — NOT the denylist create schema —
  // so no unrelated column can ride in, and the #PS18 omit-ratchet is untouched (no new
  // createInsertSchema). `officeLocation` is provider CONFIG, not a money/identity/rate field: the
  // §14/§18/§19 strips do not apply (nothing derives a charge from it), but the coordinate is still
  // validated to a finite in-range {address?,lat,lng} (or null-to-clear) — the §13 honesty gate is
  // the client Confirm + NULL-stays-NULL, never a fabricated coordinate. The client geocodes the
  // typed address through the EXISTING POST /api/geocode and emits a point ONLY on explicit Confirm
  // (the meeting-pin posture).
  app.patch("/api/provider-application", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await storage.getServiceProviderForm(userId);
      if (!existing) {
        return res.status(404).json({ message: "No provider application found for this account" });
      }
      if (!Object.prototype.hasOwnProperty.call(req.body ?? {}, "officeLocation")) {
        return res.status(400).json({ message: "officeLocation is required (object with lat/lng, or null to clear)" });
      }
      const raw = req.body.officeLocation;
      let officeLocation: { address: string | null; lat: number; lng: number } | null;
      if (raw === null) {
        officeLocation = null; // explicit clear — NULL is the honest "not set" state (§13)
      } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const lat = typeof raw.lat === "number" ? raw.lat : parseFloat(String(raw.lat));
        const lng = typeof raw.lng === "number" ? raw.lng : parseFloat(String(raw.lng));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          return res.status(400).json({ message: "officeLocation must carry numeric lat/lng within range, or be null to clear" });
        }
        const address = typeof raw.address === "string" ? raw.address.slice(0, 500) : null;
        officeLocation = { address, lat, lng };
      } else {
        return res.status(400).json({ message: "officeLocation must be an object with lat/lng, or null" });
      }
      const updated = await storage.updateServiceProviderFormOfficeLocation(userId, officeLocation);
      res.json(updated ?? null);
    } catch (err) {
      console.error("Error updating provider office location:", err);
      res.status(500).json({ message: "Failed to update office location" });
    }
  });

  // Alias: /api/provider-forms -> /api/provider-application (for API compatibility)
  app.post("/api/provider-forms", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await storage.getServiceProviderForm(userId);
      if (isCurrentProviderApplication(existing)) {
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      const input = insertServiceProviderFormSchema.parse(req.body);
      const form = await storage.createServiceProviderForm({ ...input, userId });
      // Intake-fixes C2: mirror description → users.bio (see /api/provider-application above).
      await mirrorBioToUsersRow(userId, input.description);
      res.status(201).json(form);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if ((err as any)?.code === "23505" || (err as any)?.cause?.code === "23505") {
        return res.status(400).json({ message: "You already have an application submitted" });
      }
      res.status(500).json({ message: "Failed to submit application" });
    }
  });

  // GET /api/me/supply-account — one read for the dashboard card and the denial page.
  app.get("/api/me/supply-account", isAuthenticated, async (req, res) => {
    try {
      const account = await readSupplyAccount(getUserId(req)!);
      res.json({
        kind: account.kind,
        applicationStatus: account.applicationStatus,
        phase: account.phase,
        phaseTitle: account.phaseTitle,
        phaseDetail: account.phaseDetail,
        currentStepId: account.currentStepId,
        canSaveDraftListing: account.canSaveDraftListing,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // GET /api/expert/application-status — user-facing live step status for expert applicants.
  // Steps come from the one walker in shared/application-status.ts.
  app.get("/api/expert/application-status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const [form] = await db.select().from(localExpertForms).where(eq(localExpertForms.userId, userId)).limit(1);
      const identityStatus = (form as any)?.identityVerificationStatus ?? "pending";
      const cityKnowledgeFacts = form?.expertType === "local_expert"
        ? await (await import("./services/city-knowledge/attempt.service")).timelineFactsForForm(form)
        : {};
      const timeline = buildExpertApplicationTimeline({
        hasForm: !!form,
        applicationStatus: form?.status ?? null,
        destinationsCount: Array.isArray(form?.destinations) ? (form.destinations as unknown[]).length : 0,
        specialtiesCount: Array.isArray(form?.specialties) ? (form.specialties as unknown[]).length : 0,
        hasBio: typeof form?.bio === "string" && form.bio.trim().length > 0,
        hasPortfolio: typeof (form as any)?.portfolio === "string" && (form as any).portfolio.trim().length > 0,
        identityStatus,
        basicCompletedAt: form ? new Date((form as any).createdAt).toLocaleDateString() : null,
        ...cityKnowledgeFacts,
      });

      res.json({
        steps: timeline.steps,
        phase: timeline.phase,
        phaseTitle: timeline.phaseTitle,
        phaseDetail: timeline.phaseDetail,
        currentStepId: timeline.currentStepId,
        overallStatus: form?.status ?? "pending",
        rejectionMessage: form?.status === "rejected" ? (form.rejectionMessage ?? null) : null,
        identityVerificationStatus: identityStatus,
        identityVerifiedAt: (form as any)?.identityVerifiedAt,
        form: form ? { id: form.id, status: form.status, firstName: (form as any).firstName, createdAt: (form as any).createdAt } : null,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // GET /api/provider/application-status — user-facing live step status for provider applicants
  app.get("/api/provider/application-status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const form = await storage.getServiceProviderForm(userId);
      const identityStatus = (form as any)?.identityVerificationStatus ?? "pending";
      const bizStatus = (form as any)?.businessVerificationStatus ?? "pending";
      const [userRow] = await db
        .select({
          providerVerificationStatus: users.providerVerificationStatus,
          backgroundCheckConfirmed: users.backgroundCheckConfirmed,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      const offers = (form as any)?.serviceOffers;
      const timeline = buildProviderApplicationTimeline({
        hasForm: !!form,
        applicationStatus: form?.status ?? null,
        hasServiceOffers: Array.isArray(offers) && offers.length > 0,
        hasOfferingTypeKey: typeof form?.offeringTypeKey === "string" && form.offeringTypeKey.trim().length > 0,
        hasDescription: typeof form?.description === "string" && form.description.trim().length > 0,
        hasLocation: !!(form && (form.country || form.city || form.address)),
        identityStatus,
        businessStatus: bizStatus,
        basicCompletedAt: form ? new Date((form as any).createdAt).toLocaleDateString() : null,
      });

      // #924: a resubmission creates a NEW row, and the current row outranks the rejected one, so
      // the reason the applicant was asked to address vanished the moment they resubmitted. The
      // most recent earlier rejection that carries a message is returned alongside — NULL when there
      // is none (never an invented "no feedback", §13).
      let previousRejection: { message: string; submittedAt: string | null } | null = null;
      if (form && form.status !== "rejected") {
        const [prior] = await db
          .select({ message: serviceProviderForms.rejectionMessage, createdAt: serviceProviderForms.createdAt })
          .from(serviceProviderForms)
          .where(and(
            eq(serviceProviderForms.userId, userId),
            eq(serviceProviderForms.status, "rejected"),
            ne(serviceProviderForms.id, form.id),
          ))
          .orderBy(desc(serviceProviderForms.createdAt))
          .limit(1);
        if (prior?.message?.trim()) {
          previousRejection = { message: prior.message, submittedAt: prior.createdAt ? new Date(prior.createdAt).toISOString() : null };
        }
      }

      res.json({
        steps: timeline.steps,
        phase: timeline.phase,
        phaseTitle: timeline.phaseTitle,
        phaseDetail: timeline.phaseDetail,
        currentStepId: timeline.currentStepId,
        overallStatus: form?.status ?? "pending",
        rejectionMessage: form?.status === "rejected" ? (form.rejectionMessage ?? null) : null,
        previousRejection,
        identityVerificationStatus: identityStatus,
        identityVerifiedAt: (form as any)?.identityVerifiedAt,
        businessVerificationStatus: bizStatus,
        businessCountry: (form as any)?.businessCountry,
        providerVerificationStatus: userRow?.providerVerificationStatus ?? "pending",
        backgroundCheckConfirmed: userRow?.backgroundCheckConfirmed ?? false,
        form: form ? {
          id: form.id,
          status: form.status,
          businessName: form.businessName,
          country: form.country,
          createdAt: (form as any).createdAt,
        } : null,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // === Provider Services Routes ===
  
  // Get all active provider services (public - for experience browsing)
  app.get("/api/provider-services", async (req, res) => {
    // F2 public read-gate: this route is unauthenticated (public). getAllProviderServices is shared with
    // admin (which must see all), so gate here at the call site — return approved listings only.
    const services = await storage.getAllProviderServices();
    const approved = services.filter((s) => s.approvalStatus === "approved");
    // §16 vacation-mode enforcement (deferred arm, ratified Aug 9 2026 — see
    // filterOutAwayOwners doc in content-query.service.ts): a currently-away owner's
    // listings drop out of this public surfacing rail; they reappear automatically once
    // the flag clears. Read-only — no provider_services row is touched.
    // The concierge pool account's listings are never public (ledger `2026-10-06-pool-listings-not-public`).
    const { withoutConciergePoolListings } = await import("./services/expert-routability");
    // TC-3 catalog rides surface only as rides, never in this browse (ledger `2026-10-11-tc3-ride-seed`).
    const { withoutRideListings } = await import("./services/ride-listings");
    // SH-1 item 12: a test account's listings are never public (server/services/test-account.ts).
    const { withoutTestOwnerListings } = await import("./services/test-account");
    const { withoutUnapprovedOwnerListings } = await import("./services/public-listing-owner");
    const live = await withoutUnapprovedOwnerListings(
      await withoutTestOwnerListings(
        await withoutRideListings(
          await withoutConciergePoolListings(await filterOutAwayOwners(approved, (s) => s.userId), (s) => s.userId),
          (s) => s.id,
        ),
        (s) => s.userId,
      ),
      (s) => s.userId,
    );
    // D3 leak-prevention: this route is UNAUTHENTICATED public browse — serviceFile is the
    // product itself for a pdf-delivery listing and must never surface pre-purchase.
    // getAllProviderServices() is shared with admin (which legitimately needs the full row),
    // so the strip happens here at the public call site, not in the storage function.
    // S9 (ledger row 102): joinLink joins the strip for the same reason — no confirmed booking
    // exists on this pre-purchase browse.
    //
    // `userId` joins it under CLAUDE.md Locked Decision 40 lane 2 (ledger
    // `2026-09-05-user-id-is-internal`): this is unauthenticated browse and the owner's `users.id`
    // rode every row. No consumer reads it (`RecommendedServices`, `experience-template`), and an
    // earner's public identity is their handle, which the storefront and detail reads carry.
    //
    // `revenueShareRate` joins it under §18/§14: a rate-bearing column is never expose-able, in
    // either direction. Ruling 42 stripped it from the WRITE rails and ledger
    // `2026-09-05-experts-public-projection` stripped it from the embedded-listing read
    // (`getApprovedServicesForExpert`) and from `GET /api/services/:id` — this browse route is the
    // same column on the third public read, and was missed by both. `filterOutAwayOwners` above
    // reads `s.userId` BEFORE this map, so the §16 vacation gate is unaffected.
    //
    // L23 (brief §11.5, ruling 9 — register §A4): the buy button and the landing rule are authored
    // by ONE resolver and shipped on the row, so a card renders `buyAction` instead of deciding for
    // itself what button a listing gets. Resolved BEFORE the `userId` strip above, because the
    // booking mode of an unset listing is inherited from its OWNER's account flag — the strip is
    // about what leaves the server, not about what the server may read. Two batched queries for the
    // whole response (never per row), and the buyer comes from the SESSION (§14); an unauthenticated
    // browse is a `guest`, which is a complete answer rather than a missing one.
    const buyer = await resolveBuyerState(req);
    const buyActions = await buildListingBuyActions(
      live.map((s) => ({
        id: s.id,
        ownerUserId: s.userId,
        bookingMode: (s as any).bookingMode ?? null,
        deliveryMethod: s.deliveryMethod,
        productShape: (s as any).productShape ?? null,
        price: s.price,
        // True by construction: `getAllProviderServices` selects `status='active'`, `approved` was
        // filtered above, and `filterOutAwayOwners` has already dropped an away owner's rows.
        isLive: true,
        ...listingBuyFacts(s as any),
      })),
      buyer,
    );
    res.json(
      live.map((s) => ({
        // CP-1 (ledger `2026-10-15-cp1-public-payloads`): the ONE public listing projection — the
        // same never-fields this line stripped, plus a coarse pin and no address-like text.
        ...toPublicListing(omitFields(s, ["serviceFile", "joinLink", "userId", "revenueShareRate"] as const)),
        buyAction: buyActions.get(s.id),
      })),
    );
  });
  
  // Get provider's services
  app.get("/api/provider/services", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const { destination, category, activeOnly } = req.query as Record<string, string>;
    const services = await storage.getProviderServices(userId, {
      destination: destination || undefined,
      category: category || undefined,
      activeOnly: activeOnly === "true",
    });
    // C3 (ruling 74/75): resolve each listing's card booking mode server-side with the SAME
    // derivation the public storefront read uses (resolveBookingMode), so the Catalog Preview card
    // is concrete AND identical to what travelers see ("what you see = what users see"). The
    // account instant-booking flag is read ONCE (never duplicated per row); showPrice is already
    // concrete via its column DEFAULT. The RAW column value is preserved for any consumer that
    // needs it — resolution only fills the unset case.
      const ownerForm = await storage.getServiceProviderForm(userId);
      const ownerInstantBooking = ownerForm?.instantBooking ?? false;
    const withDisplayOptions = services.map((s) => ({
      ...s,
      showPrice: (s as any).showPrice ?? true,
      bookingMode: resolveBookingMode((s as any).bookingMode, ownerInstantBooking),
      // Seller booking-mode prompt (ledger `2026-09-25-seller-booking-mode-prompt`): whether a
      // seller CHOSE this mode or the platform default answered — the ONE predicate beside the
      // resolver, fed the UNCOERCED account flag, so the Catalog row can say "not chosen yet".
      bookingModeChosen: isBookingModeChosen((s as any).bookingMode, ownerForm ? ownerForm.instantBooking ?? null : undefined),
    }));
    res.json(withDisplayOptions);
  });

  // ── Market insights (lane B2, ruling 84; CLAUDE.md §13/§20) ────────────────────────────────────
  //    Owner-gated (session identity, never req.body — §14 posture) READ-ONLY, non-money overlay for
  //    the Catalog map. Two REAL layers, both server-aggregated (counts per bucket — a traveler's row
  //    or coords NEVER leaves the server, so no address leak by construction):
  //      • gaps   — per (neighborhood, categoryKey) admin target vs REAL located supply; a gap only
  //                 where target > have. No target row ⇒ no claim (§13).
  //      • demand — REAL search intent bucketed by destination STRING to neighborhood/market
  //                 centroids, thresholded at MIN_DEMAND_SIGNAL. Below threshold ⇒ hasSignal=false
  //                 ("not enough signal yet"). NEVER a per-lat/lng heat cell; booking pickup coords
  //                 are NOT a demand source (this endpoint reads no bookings at all).
  //    Estimated / TravelPulse aggregates are excluded. ODbL attribution rides the response.
  const DEMAND_WINDOW_DAYS = 90; // recent window for the search-intent rollup.
  app.get("/api/provider/market-insights", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const attribution = "© OpenStreetMap contributors";
      const emptyDemand = {
        byNeighborhood: [] as any[],
        cityLevel: [] as any[],
        unplaceableCount: 0,
        threshold: MIN_DEMAND_SIGNAL,
        hasSignal: false,
      };

      // STEP 3.7 Part B (B1, R13): this is a PARTNER-facing surface, so scope to the 8 OPERATING
      // markets — a provider's raw provider_services.city strings are unvalidated, so a non-operating
      // market they declared (e.g. "Bali") would otherwise leak here. Keep only cities that resolve to
      // an operating-market slug (the allow-list, never a literal list); admin surfaces keep the full
      // feed. Absent-from-the-8 ⇒ dropped, never rendered to the partner.
      const declaredCities = await storage.getProviderMarketCities(userId);
      const cities = declaredCities.filter((c) => resolveMarketSlug(c) != null);
      if (cities.length === 0) {
        // No operating-market footprint yet — honest empty surface, nothing invented (§13).
        return res.json({
          asOf: new Date().toISOString(),
          cities,
          demand: emptyDemand,
          gaps: [],
          attribution,
        });
      }

      const neighborhoods = await storage.getMarketNeighborhoods(cities);
      const [targets, supply] = await Promise.all([
        storage.getCoverageTargetsForNeighborhoods(neighborhoods.map((n) => n.id)),
        storage.getLocatedSupplyForCities(cities),
      ]);
      const gaps = resolveCoverageGaps(supply, targets, neighborhoods);

      const neighborhoodTokens = neighborhoods.flatMap((n) => [n.name, n.slug]);
      const demandRows = await storage.getMarketDemandRows(cities, neighborhoodTokens, DEMAND_WINDOW_DAYS);
      const demand = resolveDemandBuckets(demandRows, neighborhoods, cities, MIN_DEMAND_SIGNAL);

      res.json({ asOf: new Date().toISOString(), cities, demand, gaps, attribution });
    } catch (err) {
      console.error("[market-insights] failed:", (err as any)?.message);
      res.status(500).json({ message: "Failed to load market insights" });
    }
  });

  // Get a single provider service by ID (ownership required)
  app.get("/api/provider/services/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      // Attach current coverage neighborhood slugs so the form can pre-populate the multi-select
      let neighborhoods: string[] = [];
      if (service.categoryId) {
        const [cat] = await db.select({ categoryKey: serviceCategories.categoryKey })
          .from(serviceCategories).where(eq(serviceCategories.id, service.categoryId));
        const catKey = cat?.categoryKey;
        if (catKey) {
          const rows = await db
            .select({ slug: cityNeighborhoods.slug })
            .from(providerNeighborhoodCoverage)
            .innerJoin(cityNeighborhoods, eq(providerNeighborhoodCoverage.neighborhoodId, cityNeighborhoods.id))
            .where(and(
              eq(providerNeighborhoodCoverage.providerId, userId),
              eq(providerNeighborhoodCoverage.categoryKey, catKey)
            ))
            .orderBy(providerNeighborhoodCoverage.sortOrder);
          neighborhoods = rows.map(r => r.slug);
        }
      }
      // Ruling 22: route stops ride the same owner read the edit surfaces already use
      const [routePoints, pickupRoutePoints, conciergeTaskViews] = await Promise.all([
        storage.getServiceRoutePoints(service.id),
        storage.getServicePickupRoutePoints(service.id),
        loadListingConciergeTasks(service.id),
      ]);
      res.json({
        ...service,
        neighborhoods,
        routePoints,
        pickupRoutePoints,
        ...conciergeListingExtras(service, conciergeTaskViews),
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch service" });
    }
  });

  // ── D1 (ruling 74/76): per-listing publish-readiness summary for the Distribute
  //    Marketplace channel. Owner-gated (service.userId === session user, §14 identity from
  //    the session never the body) and read-only. It COMPOSES the three existing gate
  //    authorities — it re-derives none of them:
  //      • approval + active status  ← the provider_services row (the owner console read)
  //      • verification gate         ← resolvePublishVerification(ownerId)  (F2, account-level)
  //      • attestation gate          ← resolveAttestationShape + checkAttestationPublishGate
  //                                     (SS-5a, per-listing, applicable set server-derived)
  //    §13: a listing that CANNOT go live returns the TRUE blocker(s) with a fix deep-link,
  //    never an optimistic "ready". "Live" is asserted only when approval='approved' AND
  //    status='active' AND both gates pass — the same predicate the storefront read enforces.
  //    The attestation gate is resolved against the LIVE row shape (no overrides — this is a
  //    read of what-is, not a would-be write). Justification for a new endpoint over composing
  //    client-side: the attestation APPLICABLE set is server-derived only (a client deciding
  //    its own applicable set is exactly the walk-past the gate service forbids), so the honest
  //    state cannot be assembled on the client without duplicating that logic.
  app.get("/api/provider/services/:id/publish-readiness", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }

      const approvalStatus = service.approvalStatus ?? "draft";
      const status = service.status ?? "draft";

      // Verification gate — the SAME resolver the publish choke points use; owner id, not actor.
      const verification = await resolvePublishVerification(userId);

      // Attestation gate — resolve the live shape, then ask the shared gate whether it blocks.
      const attestShape = await resolveAttestationShape({ serviceId: service.id });
      const attestGate = await checkAttestationPublishGate({ serviceId: service.id, shape: attestShape });
      const attestationOk = attestGate === null;
      const unaffirmed = attestGate
        ? ((attestGate.body.attestations as { key: string; label: unknown }[] | undefined) ?? [])
        : [];

      const isApproved = approvalStatus === "approved";
      const isActive = status === "active";
      // Share-image availability must have one server author. These facts mirror the
      // share-image route's F2 gate and ruling 22(d) Route-stop gate; the client must
      // render them rather than probing the rate-limited PNG endpoints.
      const routePoints = await storage.getServiceRoutePoints(service.id);
      const hasRouteStops = routePoints.length > 0;
      // "Live" = the SAME predicate the public storefront read (loadStorefront) actually serves:
      // approved AND active. The verification/attestation gates are PUBLISH gates — they block a
      // TRANSITION to active, not continuous serving — so a grandfathered approved+active listing
      // on an as-yet-unverified account is genuinely live to travelers, and the Storefront header
      // on THIS page reports it live too. Folding the publish gates into `isLive` would contradict
      // both. Instead they surface below as the reasons a NON-active listing can't be activated.
      const isLive = isApproved && isActive;

      // Honest, ordered blocker list for a listing that is NOT live — each carries a fix
      // deep-link (§13: the real reason, never a fake "ready"). Order = the sequence the owner
      // resolves them in. Empty when the listing is live.
      const blockers: { code: string; message: string; fixHref: string }[] = [];
      if (!isLive) {
        if (!verification.ok) {
          blockers.push({
            code: "VERIFICATION_GATE",
            message: isProviderRole(verification.role)
              ? "Finish identity and business verification before this listing can go live."
              : "Finish identity verification before this listing can go live.",
            fixHref: isExpertRole(verification.role) ? "/expert-status" : "/provider-status",
          });
        }
        if (!attestationOk) {
          blockers.push({
            code: "ATTESTATION_GATE",
            message: "Affirm the statements on this listing before publishing it.",
            fixHref: `/provider/services/${service.id}/edit`,
          });
        }
        if (!isApproved) {
          blockers.push({
            code: approvalStatus === "rejected" ? "APPROVAL_REJECTED" : "APPROVAL_PENDING",
            message:
              approvalStatus === "rejected"
                ? "This listing was rejected in review — edit and resubmit it."
                : "This listing is in review. It goes live once approved.",
            fixHref: `/provider/services/${service.id}/edit`,
          });
        } else if (!isActive) {
          blockers.push({
            code: "NOT_ACTIVE",
            message:
              status === "paused"
                ? "This listing is paused. Reactivate it in Catalog to sell it."
                : "This listing is approved but not active yet. Activate it in Catalog.",
            fixHref: `/provider/services`,
          });
        }
      }

      res.json({
        serviceId: service.id,
        name: (service as any).serviceName ?? (service as any).name ?? "",
        approvalStatus,
        status,
        isLive,
        shareFrames: {
          story: isLive,
          feed: isLive,
          route: isLive && hasRouteStops,
        },
        hasRouteStops,
        publicHref: `/services/${service.id}`,
        verification: {
          ok: verification.ok,
          role: verification.role,
          identityVerified: verification.identityVerified,
          businessVerified: verification.businessVerified,
        },
        attestation: {
          ok: attestationOk,
          unaffirmed,
        },
        blockers,
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to resolve publish readiness" });
    }
  });

  // Ruling 22: replace-list write for a service's ordered route stops. Owner-gated like the
  // sibling PATCH; ALLOWLIST body (§19 posture — nothing but name + coordinates can reach a
  // row, and positions are derived server-side from array order, never client-numbered).
  const routeStopsBodySchema = z.object({
    stops: z.array(z.object({
      name: z.string().trim().min(1).max(255),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
    })).max(40),
  });
  app.put("/api/provider/services/:id/route-points", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const parsed = routeStopsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid route stops", errors: parsed.error.flatten() });
      }
      const stops: Array<{ name: string; latitude: number | null; longitude: number | null }> = [];
      for (const s of parsed.data.stops) {
        const hasLat = typeof s.latitude === "number";
        const hasLng = typeof s.longitude === "number";
        if (hasLat !== hasLng) {
          // A half-coordinate is a guess waiting to happen (§13): both or neither.
          return res.status(400).json({ message: "A stop must carry both latitude and longitude, or neither" });
        }
        stops.push({ name: s.name, latitude: hasLat ? s.latitude! : null, longitude: hasLng ? s.longitude! : null });
      }
      // Ruling 112 Q8 (CLAUDE.md §23): ADDING A ROUTE WHERE THERE WAS NONE is an identity edit —
      // it changes what the approved listing IS (a point service became a route). The staged
      // stops wait in pending_changes under the reserved __routePoints key; editing an EXISTING
      // route (reorder, rename, locate, remove) stays a safe edit and applies immediately.
      if (service.approvalStatus === "approved" && stops.length > 0) {
        const existingStops = await storage.getServiceRoutePoints(service.id);
        if (existingStops.length === 0) {
          const staged = await storage.stagePendingChanges(service.id, { __routePoints: stops });
          return res.json({
            routePoints: [],
            // P0-2: the envelope the authoring surface reads to tell STAGED from APPLIED, composed
            // once (shared/listing-route-stops.ts) so the two sides cannot drift.
            editReview: routeStopsReviewEnvelope(),
            message: "Adding a route to an approved listing goes through review — your live listing is unchanged meanwhile.",
            editReviewStatus: (staged as any)?.editReviewStatus ?? "pending",
          });
        }
      }
      const routePoints = await storage.replaceServiceRoutePoints(service.id, stops);
      res.json({ routePoints });
    } catch (err: any) {
      // The FOR UPDATE lock in replaceServiceRoutePoints serializes concurrent saves; a 23505
      // here is the residual race backstop — the route changed under this caller, and a fresh
      // read + retry succeeds. Never a silent 500 either way.
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Route changed elsewhere — reload and try again" });
      }
      console.error("[route-points] save failed:", err);
      res.status(500).json({ message: "Failed to save route stops" });
    }
  });

  // Pickup collection points are deliberately separate from service itinerary stops. Both share
  // the same validation and owner-only replace-list posture, but never the same table or endpoint.
  app.put("/api/provider/services/:id/pickup-route-points", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const parsed = routeStopsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid pickup stops", errors: parsed.error.flatten() });
      }
      const stops: Array<{ name: string; latitude: number | null; longitude: number | null }> = [];
      for (const stop of parsed.data.stops) {
        const hasLat = typeof stop.latitude === "number";
        const hasLng = typeof stop.longitude === "number";
        if (hasLat !== hasLng) {
          return res.status(400).json({ message: "A pickup stop must carry both latitude and longitude, or neither" });
        }
        stops.push({ name: stop.name, latitude: hasLat ? stop.latitude! : null, longitude: hasLng ? stop.longitude! : null });
      }
      const pickupRoutePoints = await storage.replaceServicePickupRoutePoints(service.id, stops);
      res.json({ pickupRoutePoints });
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Pickup route changed elsewhere — reload and try again" });
      }
      console.error("[pickup-route-points] save failed:", err);
      res.status(500).json({ message: "Failed to save pickup stops" });
    }
  });

  // ══ B1 (ruling 81): replace-list write for a service's ZONE surcharge tiers ═══════════════════
  // Owner-gated like the sibling route-points PUT; ALLOWLIST body (§19 posture — nothing but
  // radiusKm + fee reaches a row, positions derived server-side from array order, never
  // client-numbered). These are owner LISTING config (radius rings + fee), NOT §18 rates — the
  // CHARGE is derived server-side at checkout (travel-surcharge.service.ts), never off this body.
  const surchargeTiersBodySchema = z.object({
    tiers: z.array(z.object({
      radiusKm: z.coerce.number().gt(0).max(100000),
      fee: z.coerce.number().min(0).max(1000000),
    })).max(20),
  });
  app.put("/api/provider/services/:id/surcharge-tiers", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const parsed = surchargeTiersBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid surcharge tiers", errors: parsed.error.flatten() });
      }
      // Positions follow array order; the resolver sorts by radius regardless, so the owner may send
      // the rings in any order and get honest smallest-ring-contains behaviour.
      const tiers = parsed.data.tiers.map((t) => ({ radiusKm: t.radiusKm, fee: t.fee }));
      const surchargeTiers = await storage.replaceServiceSurchargeTiers(service.id, tiers);
      res.json({ surchargeTiers });
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Tiers changed elsewhere — reload and try again" });
      }
      console.error("[surcharge-tiers] save failed:", err);
      res.status(500).json({ message: "Failed to save surcharge tiers" });
    }
  });

  // Read: a service's surcharge config + tiers (owner OR any reader — display-only, no secrets).
  app.get("/api/provider/services/:id/surcharge-tiers", isAuthenticated, async (req, res) => {
    try {
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service) return res.status(404).json({ message: "Service not found" });
      const surchargeTiers = await storage.getServiceSurchargeTiers(service.id);
      res.json({ surchargeTiers });
    } catch (err) {
      console.error("[surcharge-tiers] read failed:", err);
      res.status(500).json({ message: "Failed to read surcharge tiers" });
    }
  });

  // ══ S7 availability model (DECISIONS.md ledger 102) — three owner-gated replace-list rails ═══
  // Modeled byte-for-byte on the route-points/surcharge-tiers PUTs above: ALLOWLIST body (§19 — no
  // createInsertSchema), owner resolved by id + session userId (404, never 403, so a non-owner
  // can't distinguish "not yours" from "doesn't exist"), ids/timestamps server-derived.

  const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // ── availability-patterns (weekly repeat rule) ─────────────────────────────────────────────
  const availabilityPatternsBodySchema = z.object({
    patterns: z.array(z.object({
      dayOfWeek: z.number().int().min(0).max(6), // 0=Sun..6=Sat, app-enforced (no DB CHECK)
      startTime: z.string().regex(HHMM_RE, "startTime must be HH:MM"),
      endTime: z.string().regex(HHMM_RE, "endTime must be HH:MM"),
      capacity: z.coerce.number().int().min(1).max(1000).optional(),
    })).max(200), // 7 days × generous slots/day headroom
  });
  app.put("/api/provider/services/:id/availability-patterns", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const parsed = availabilityPatternsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid availability patterns", errors: parsed.error.flatten() });
      }
      for (const p of parsed.data.patterns) {
        // P0-8: the SAME rule the editor now checks before it offers Save, read from one place
        // (shared/availability-window.ts) so the two cannot drift.
        if (!availabilityWindowValid(p.startTime, p.endTime)) {
          return res.status(400).json({ message: AVAILABILITY_WINDOW_COPY.endAfterStart });
        }
      }
      // Ruling 112 Q5 (R4b): a payload carrying two identical windows used to trip the UNIQUE
      // constraint and get misreported as a concurrency 409 ("changed elsewhere") on a first-ever
      // save. Duplicates inside ONE payload are a validation error, not a race — say so.
      const windowKeys = new Set<string>();
      for (const p of parsed.data.patterns) {
        const key = `${p.dayOfWeek}|${p.startTime}|${p.endTime}`;
        if (windowKeys.has(key)) {
          return res.status(400).json({
            message: "Two repeating windows are identical (same day, start and end) — merge them or change one.",
          });
        }
        windowKeys.add(key);
      }
      const patterns = parsed.data.patterns.map((p) => ({
        dayOfWeek: p.dayOfWeek,
        startTime: p.startTime,
        endTime: p.endTime,
        capacity: p.capacity ?? 1,
      }));
      const saved = await storage.replaceServiceAvailabilityPatterns(service.id, patterns);
      // Trigger 1/2 (materializer service header): expand the rolling window immediately so a
      // saved pattern is bookable without waiting for the daily horizon-extension sweep.
      const materialized = await dispatchBookingEvent(
        "bookings.availability-pattern-authoring",
        "provider.availability.patterns.saved",
        { serviceId: service.id },
        { serviceId: service.id },
        () => materializeServiceAvailability(service.id),
      );
      res.json({ patterns: saved, materialized });
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Patterns changed elsewhere — reload and try again" });
      }
      console.error("[availability-patterns] save failed:", err);
      res.status(500).json({ message: "Failed to save availability patterns" });
    }
  });

  app.get("/api/provider/services/:id/availability-patterns", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const patterns = await storage.getServiceAvailabilityPatterns(service.id);
      res.json({ patterns });
    } catch (err) {
      console.error("[availability-patterns] read failed:", err);
      res.status(500).json({ message: "Failed to read availability patterns" });
    }
  });

  // ── date-ranges (property/property_room date-range authoring; S11 owns the range-claim
  //    machinery — this wave is authoring only) ──────────────────────────────────────────────
  const dateRangesBodySchema = z.object({
    ranges: z.array(z.object({
      startDate: z.string().regex(DATE_RE, "startDate must be YYYY-MM-DD"),
      endDate: z.string().regex(DATE_RE, "endDate must be YYYY-MM-DD"),
      nightlyPrice: z.coerce.number().min(0).max(1000000).nullable().optional(), // S7-Q4: provider-authored config like `price`; §14 — S11 must derive the charge server-side from THIS row, never req.body
      capacity: z.coerce.number().int().min(1).max(1000).optional(),
    })).max(200),
  });
  app.put("/api/provider/services/:id/date-ranges", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      // Ballot requirement: date-ranges are property/room-shaped authoring only.
      if (service.productShape !== "property" && service.productShape !== "property_room") {
        return res.status(400).json({ message: "Date-range availability applies only to property or property_room listings" });
      }
      const parsed = dateRangesBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid date ranges", errors: parsed.error.flatten() });
      }
      for (const r of parsed.data.ranges) {
        if (r.endDate < r.startDate) {
          return res.status(400).json({ message: "Each range's endDate must be on or after its startDate" });
        }
        // S11-Q1 (DECISIONS.md ledger row 107): a range is bounded by its own dates — no rolling
        // window — but a mistaken/malicious multi-decade range is REJECTED here (400), never
        // silently truncated (§13). Inclusive both ends, matching nightDatesInclusive below.
        if (nightDatesInclusive(r.startDate, r.endDate).length > DATE_RANGE_MAX_NIGHTS) {
          return res.status(400).json({
            message: `Each date range may span at most ${DATE_RANGE_MAX_NIGHTS} nights`,
          });
        }
      }
      const ranges = parsed.data.ranges.map((r) => ({
        startDate: r.startDate,
        endDate: r.endDate,
        nightlyPrice: r.nightlyPrice ?? null,
        capacity: r.capacity ?? 1,
      }));
      const saved = await storage.replaceServiceDateRanges(service.id, ranges);
      // S11 (ledger row 107): materialize each range's nights into claimable
      // vendor_availability_slots rows (mirrors the pattern/blackout triggers above), then
      // re-price any already-materialized, STILL-UNBOOKED night in the (possibly edited) range —
      // a booked/claimed night is never touched (§18b posture).
      const { materialized, repriced } = await dispatchBookingEvent(
        "bookings.availability-date-range-authoring",
        "provider.availability.date-ranges.saved",
        { serviceId: service.id },
        { serviceId: service.id },
        async () => ({
          materialized: await materializeDateRangeAvailability(service.id),
          repriced: await repriceDateRangeAvailability(service.id),
        }),
      );
      res.json({ dateRanges: saved, materialized, repriced });
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Date ranges changed elsewhere — reload and try again" });
      }
      console.error("[date-ranges] save failed:", err);
      res.status(500).json({ message: "Failed to save date ranges" });
    }
  });

  app.get("/api/provider/services/:id/date-ranges", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const dateRanges = await storage.getServiceDateRanges(service.id);
      res.json({ dateRanges });
    } catch (err) {
      console.error("[date-ranges] read failed:", err);
      res.status(500).json({ message: "Failed to read date ranges" });
    }
  });

  // ── blackouts (applies to either shape — scheduled-slot services or property date-ranges) ───
  const blackoutsBodySchema = z.object({
    blackouts: z.array(z.object({
      startDate: z.string().regex(DATE_RE, "startDate must be YYYY-MM-DD"),
      endDate: z.string().regex(DATE_RE, "endDate must be YYYY-MM-DD"),
      reason: z.string().trim().max(255).nullable().optional(),
    })).max(200),
  });
  app.put("/api/provider/services/:id/blackouts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const parsed = blackoutsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid blackouts", errors: parsed.error.flatten() });
      }
      for (const b of parsed.data.blackouts) {
        if (b.endDate < b.startDate) {
          return res.status(400).json({ message: "Each blackout's endDate must be on or after its startDate" });
        }
      }
      const blackouts = parsed.data.blackouts.map((b) => ({
        startDate: b.startDate,
        endDate: b.endDate,
        reason: b.reason ?? null,
      }));
      const saved = await storage.replaceServiceAvailabilityBlackouts(service.id, blackouts);
      // Trigger 2/2 (materializer service header): S7-Q3 — a blackout blocks FUTURE
      // materialization only. This re-run never touches an already-materialized slot (ADD-ONLY,
      // ON CONFLICT DO NOTHING) — it only prevents newly-blacked-out dates from being generated
      // going forward, while any date that already has a row (booked or not) survives untouched.
      // Blackouts apply to EITHER shape (scheduled-slot services or property date-ranges), so
      // both materializers run — each is a no-op for a service with nothing of that shape to
      // expand (a scheduled service has no date-ranges; a property has no weekly patterns).
      const { materialized, materializedDateRanges } = await dispatchBookingEvent(
        "bookings.availability-blackout-authoring",
        "provider.availability.blackouts.saved",
        { serviceId: service.id },
        { serviceId: service.id },
        async () => ({
          materialized: await materializeServiceAvailability(service.id),
          materializedDateRanges: await materializeDateRangeAvailability(service.id),
        }),
      );
      res.json({ blackouts: saved, materialized, materializedDateRanges });
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode === "23505") {
        return res.status(409).json({ message: "Blackouts changed elsewhere — reload and try again" });
      }
      console.error("[blackouts] save failed:", err);
      res.status(500).json({ message: "Failed to save blackouts" });
    }
  });

  app.get("/api/provider/services/:id/blackouts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found" });
      }
      const blackouts = await storage.getServiceAvailabilityBlackouts(service.id);
      res.json({ blackouts });
    } catch (err) {
      console.error("[blackouts] read failed:", err);
      res.status(500).json({ message: "Failed to read blackouts" });
    }
  });

  // ══ Ruling 60 Phase B — provider CONTENT translation (service_translations) ══════════════════
  // System B (the provider's OWN traveler-facing content), NOT system A (chrome). §13's honesty
  // rule binds here: a draft is never shown to a traveler, an AI draft is labeled by construction,
  // and a missing translation is served as the honest ORIGINAL with a "shown in English" label
  // (that last part lives on the traveler read in content.routes.ts).
  //
  // Owner-gated: the service is resolved by id + `service.userId === session user`. The write body
  // is a hand-written zod ALLOWLIST of exactly the four translatable content fields (§19 — no
  // client-settable status/source/updatedBy/timestamp; status/source are set server-side by the
  // path, updatedBy from the session per §14). A PUT is replace-for-that-locale.
  const translationContentBodySchema = z.object({
    serviceName: z.string().trim().max(255).nullish(),
    shortDescription: z.string().trim().max(150).nullish(),
    description: z.string().trim().max(20000).nullish(),
    meetingPoint: z.string().trim().max(20000).nullish(),
  });
  const normalizeContent = (b: z.infer<typeof translationContentBodySchema>) => ({
    serviceName: b.serviceName ?? null,
    shortDescription: b.shortDescription ?? null,
    description: b.description ?? null,
    meetingPoint: b.meetingPoint ?? null,
  });
  async function resolveOwnedService(req: any, res: any) {
    const userId = getUserId(req)!;
    const service = await storage.getProviderServiceById(req.params.id);
    if (!service || service.userId !== userId) {
      res.status(404).json({ message: "Service not found" });
      return null;
    }
    return { userId, service };
  }
  function parseTargetLocale(raw: string, res: any, service: any): string | null {
    // Ruling 115: a translation TARGET must be a shipped content locale other than the LISTING'S
    // OWN source language (source_locale, NULL = en — ruling 60's assumption made explicit).
    const src = effectiveSourceLocale(service?.sourceLocale);
    if (!isContentLocale(raw) || raw === src) {
      res.status(400).json({
        message: `Unsupported translation locale '${raw}' (source is '${src}'; targets: ${CONTENT_LOCALES.filter((l) => l !== src).join(", ")})`,
      });
      return null;
    }
    return raw;
  }

  // Owner read: the translation row for one locale (null when never authored). Includes status +
  // source so the console can label a draft / an AI draft and gate the "Approve" action.
  app.get("/api/provider/services/:id/translations/:locale", isAuthenticated, async (req, res) => {
    try {
      const owned = await resolveOwnedService(req, res);
      if (!owned) return;
      const locale = parseTargetLocale(req.params.locale, res, owned.service);
      if (!locale) return;
      const translation = await storage.getServiceTranslation(owned.service.id, locale);
      res.json({ locale, translation: translation ?? null });
    } catch (err) {
      console.error("[service-translation] owner read failed:", err);
      res.status(500).json({ message: "Failed to fetch translation" });
    }
  });

  // Owner replace-for-locale write: a provider supplying/editing their OWN translation. Sets
  // status='approved', source='human' — the provider authored and owns this text. updatedBy is
  // the session user (§14); status/source/timestamps are NEVER read from the body (§19).
  app.put("/api/provider/services/:id/translations/:locale", isAuthenticated, async (req, res) => {
    try {
      const owned = await resolveOwnedService(req, res);
      if (!owned) return;
      const locale = parseTargetLocale(req.params.locale, res, owned.service);
      if (!locale) return;
      const parsed = translationContentBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid translation content", errors: parsed.error.flatten() });
      }
      const translation = await storage.upsertServiceTranslation({
        serviceId: owned.service.id,
        locale,
        // Sanitize translated free-text before storing (task 1135 / task 1138).
        content: sanitizeStringFields(normalizeContent(parsed.data)) as ReturnType<typeof normalizeContent>,
        status: "approved",
        source: "human",
        updatedBy: owned.userId,
      });
      res.json({ locale, translation });
    } catch (err) {
      console.error("[service-translation] owner write failed:", err);
      res.status(500).json({ message: "Failed to save translation" });
    }
  });

  // Owner approve: flip an existing (typically ai_draft) row to approved/human. Review gate, not a
  // rewrite — the reviewed content is kept verbatim. 404 when nothing exists to approve.
  app.post("/api/provider/services/:id/translations/:locale/approve", isAuthenticated, async (req, res) => {
    try {
      const owned = await resolveOwnedService(req, res);
      if (!owned) return;
      const locale = parseTargetLocale(req.params.locale, res, owned.service);
      if (!locale) return;
      const translation = await storage.approveServiceTranslation(owned.service.id, locale, owned.userId);
      if (!translation) return res.status(404).json({ message: "No translation to approve for this locale" });
      res.json({ locale, translation });
    } catch (err) {
      console.error("[service-translation] approve failed:", err);
      res.status(500).json({ message: "Failed to approve translation" });
    }
  });

  // Owner opt-in AI first draft: generate a machine translation and store it labeled
  // source='ai_draft', status='draft' — NEVER shown to a traveler until the provider approves it
  // (§13). Degrades HONESTLY with no translation provider configured: 503 + a clear state, never a
  // fabricated/echoed translation. Uses the existing AI infra + ai_cost_tracking (no new client).
  app.post("/api/provider/services/:id/translations/:locale/draft", isAuthenticated, async (req, res) => {
    try {
      const owned = await resolveOwnedService(req, res);
      if (!owned) return;
      const locale = parseTargetLocale(req.params.locale, res, owned.service);
      if (!locale) return;
      const s = owned.service as any;
      const outcome = await draftServiceTranslation(
        {
          serviceName: s.serviceName ?? null,
          shortDescription: s.shortDescription ?? null,
          description: s.description ?? null,
          meetingPoint: s.meetingPoint ?? null,
        },
        locale,
        owned.userId,
        // Ruling 115: translate FROM the listing's own source language, not an assumed English.
        effectiveSourceLocale(s.sourceLocale),
      );
      if (outcome.status === "no_api_key") {
        return res.status(503).json({
          message: "AI draft unavailable — no translation provider configured.",
          code: "AI_DRAFT_UNAVAILABLE",
        });
      }
      if (outcome.status === "unsupported_locale") {
        return res.status(400).json({ message: `Unsupported translation locale '${locale}'` });
      }
      if (outcome.status === "ai_error") {
        return res.status(502).json({ message: "AI draft failed — please try again.", code: "AI_DRAFT_ERROR" });
      }
      const translation = await storage.upsertServiceTranslation({
        serviceId: owned.service.id,
        locale,
        content: outcome.content,
        status: "draft",
        source: "ai_draft",
        updatedBy: owned.userId,
      });
      res.json({ locale, translation });
    } catch (err) {
      console.error("[service-translation] AI draft endpoint failed:", err);
      res.status(500).json({ message: "Failed to generate draft" });
    }
  });

  // Create a new service
  app.post("/api/provider/services", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      // Extract neighborhoods before schema parse (not a DB column)
      const { neighborhoods: neighborhoodSlugs, ...bodyWithoutNeighborhoods } = req.body;
      // L27-P3: pull the confirmed map point out and STRIP any client-sent
      // latitude/longitude/locationPrecision — precision is derived server-side and
      // is 'exact' only for a point the earner actually confirmed (§13; see
      // utils/service-location.ts for the full rule set).
      const { body: bodyWithoutLocation, patch: locationPatch } = extractServiceLocation(bodyWithoutNeighborhoods);
      // Sanitize provider-authored free-text fields to strip HTML injection vectors before
      // they reach the database, emails, or AI prompts (task 1135 / task 1138).
      const input = sanitizeStringFields(insertProviderServiceSchema.parse(bodyWithoutLocation) as Record<string, unknown>);
      // P0-10: the same coherence rule the PATCH applies. A create has no stored row to merge
      // over, so the body is the whole set.
      {
        const problem = depositConfigProblem(input as Record<string, unknown>);
        if (problem) {
          return res.status(400).json({ message: DEPOSIT_CONFIG_COPY[problem], code: DEPOSIT_CONFIG_REFUSAL, reason: problem });
        }
      }
      // CS-1 item 1: a photo of a place under a no_photos block is refused at upload, with the reason.
      if ((input as any).serviceImage || ((input as any).galleryImages ?? []).length) {
        const { photoBlockedFor, listingPhotoSubject, PHOTO_BLOCK_REFUSAL } = await import("./services/place-photo-blocks.service");
        const block = await photoBlockedFor(listingPhotoSubject(input as any));
        if (block) return res.status(422).json({ message: PHOTO_BLOCK_REFUSAL, reason: block.reason, code: "PHOTO_BLOCKED" });
      }
      // PB-1 R1 (ledger `2026-10-10-pb1-property-category-city`): a property or room is lodging by
      // construction — its category is server-set to `accommodation`, never the body's, on this rail too.
      if (isPropertyProductShape((input as any).productShape)) {
        (input as any).categoryId = await accommodationCategoryId();
      }

      // Save-as-Draft is a pick, not `approvalStatus` (that column stays omitted, §19).
      // An explicit draft is born `draft` and skips every publish/review gate. Anything else
      // keeps F2's born-`submitted` default.
      const saveIntent = admitListingSaveIntent(bodyWithoutLocation);
      if (!saveIntent.ok) {
        return res.status(saveIntent.status).json(saveIntent.body);
      }
      if (saveIntent.draft) {
        (input as any).status = "draft";
      }

      // A pending account may save a draft. Publish and a born-submitted create stay closed
      // until the account is an earner. Absent saveIntent is not a draft.
      const createWriteRefusal = await refuseUnapprovedListingWrite(userId, {
        draft: saveIntent.draft,
        enteringReview: !saveIntent.draft,
        statusActive: (input as any).status === "active",
      });
      if (createWriteRefusal) {
        return res.status(createWriteRefusal.status).json(createWriteRefusal.body);
      }

      // ── THE LISTING NAMES ITS OWN EXPERT OFFERING (migration 292, ledger
      // `2026-09-12-listing-names-its-expert-offering`; punchlist D-13/V-12) ──────────────────
      // §19: `insertProviderServiceSchema` OMITS `expertOfferingTypeKey`, because under an
      // `.omit()` denylist a freshly-added column is client-settable BY DEFAULT and nobody edits
      // an omit list for a column that did not exist when it was written. It is re-admitted here,
      // deliberately and by name, through the pick-based `providerServiceExpertOfferingSchema`.
      // ONE implementation, two callers — the PATCH rail below is the other (§18 rule 1).
      // NO ROLE GATE (decision-maker, explicitly): any owner may name any key the expert catalog
      // carries. It says WHAT IS SOLD, never WHO THE SELLER IS — not a credential, grants nothing.
      // THE KEY IS THE ONLY OFFERING THIS RAIL WRITES (ledger `2026-09-12-offering-key-is-canonical`),
      // and since migration 296 the only offering column there is (`2026-09-15-offering-key-id-drop`
      // dropped the legacy migration-057 uuid). The same-body contradiction check went with it — a
      // contradiction it could catch can no longer be authored.
      const expertOfferingAdmission = await admitExpertOfferingTypeKey(bodyWithoutLocation);
      if (expertOfferingAdmission.refusal) {
        return res
          .status(expertOfferingAdmission.refusal.status)
          .json(expertOfferingAdmission.refusal.body);
      }
      const expertOfferingPatch = expertOfferingAdmission.present
        ? { expertOfferingTypeKey: expertOfferingAdmission.key }
        : {};

      // Migration 409: themeId is omitted from the insert schema (§19) and re-admitted here.
      // A body that never names a theme leaves the column untouched. "Other" does not set themeId.
      const themeAdmission = await admitListingTheme(bodyWithoutLocation);
      if (!themeAdmission.ok) {
        return res.status(themeAdmission.status).json(themeAdmission.body);
      }
      const themePatch = themeAdmission.themePatch;

      // D-40 (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`): a `hybrid` listing may
      // DECLARE ONE artifact deliverable that takes D-6 acceptance on its own while the booking
      // keeps D-7 completion. §19 — the generic body schema `.omit()`s the column, so this pick-based
      // `.strict()` admission is the ONLY way a request body reaches it. An explicit `null`
      // withdraws the declaration; an ABSENT key leaves the column untouched.
      const declaredArtifactAdmission = admitDeclaredArtifactDeliverable(bodyWithoutLocation);
      if (declaredArtifactAdmission.refusal) {
        return res
          .status(declaredArtifactAdmission.refusal.status)
          .json(declaredArtifactAdmission.refusal.body);
      }
      const declaredArtifactPatch = declaredArtifactAdmission.present
        ? { declaredArtifactDeliverable: declaredArtifactAdmission.value }
        : {};

      // Locked Decision 56 (migration 325, ledger `2026-09-25-price-basis`): is the price per
      // person or for the whole booking? §19 — the generic body schema `.omit()`s the column, so
      // this pick-based `.strict()` admission (ONE implementation, both rails) is the only way a
      // request body reaches it. An invalid value is REFUSED, never coerced; an ABSENT key leaves
      // the column untouched. A pricing setting ⇒ a SAFE edit under §23 (not an identity field).
      const priceBasisAdmission = admitPriceBasis(bodyWithoutLocation);
      if (priceBasisAdmission.refusal) {
        return res.status(priceBasisAdmission.refusal.status).json(priceBasisAdmission.refusal.body);
      }
      const priceBasisPatch = priceBasisAdmission.present ? { priceBasis: priceBasisAdmission.value } : {};

      // CN-1a: concierge type, per-trip price unit, and task picks. A null serviceType
      // is not a clear — the column default still applies on create.
      if ((input as any).serviceType === null) delete (input as any).serviceType;
      const conciergeAdmission = await admitConciergeListingWrite({
        userId,
        body: bodyWithoutLocation,
        storedServiceType: null,
        nextServiceType: (input as any).serviceType ?? "planning",
        pricingUnitProvided: Object.prototype.hasOwnProperty.call(input, "pricingUnit"),
        nextPricingUnit: (input as any).pricingUnit ?? null,
        storedPricingUnit: null,
      });
      if (!conciergeAdmission.ok) {
        return res.status(conciergeAdmission.status).json(conciergeAdmission.body);
      }

      // Meeting-point completeness gate: an in-person/hybrid service can't go live (status:"active")
      // without telling the traveler where to meet. Draft saves are exempt. Grandfathers existing
      // listings (only enforced on this publish write).
      if (input.status === "active" && ["in_person", "hybrid"].includes((input as any).deliveryMethod)
          && !((input as any).meetingPoint ?? "").toString().trim()) {
        return res.status(400).json({
          message: "In-person services need a meeting point before publishing. Save as draft to finish later.",
          code: "MEETING_POINT_REQUIRED",
        });
      }

      // Verification publish-gate: block status:"active" on gated categories
      if (input.status === "active") {
        const categoryId = (input as any).categoryId as string | undefined;
        if (categoryId) {
          const [cat] = await db.select({
            requiresBackgroundCheck: serviceCategories.requiresBackgroundCheck,
            insuranceBand: serviceCategories.insuranceBand,
          }).from(serviceCategories).where(eq(serviceCategories.id, categoryId));
          const needsGate = cat?.requiresBackgroundCheck || ((cat?.insuranceBand ?? 0) >= 2);
          if (needsGate) {
            const [userRow] = await db.select({
              providerVerificationStatus: users.providerVerificationStatus,
              backgroundCheckConfirmed: users.backgroundCheckConfirmed,
            }).from(users).where(eq(users.id, userId));
            const verified = userRow?.providerVerificationStatus === "verified";
            const bgOk = !cat?.requiresBackgroundCheck || userRow?.backgroundCheckConfirmed;
            if (!verified || !bgOk) {
              return res.status(422).json({
                message: "This category requires background verification before publishing. Save as draft and complete your provider verification first.",
                code: "VERIFICATION_REQUIRED",
              });
            }
          }
        }
      }

      // Compute price scalar from lowest tier when package_tiers pricing is used
      const pricingTiersInput = (input as any).pricingTiers;
      if ((input as any).priceType === "package_tiers" && Array.isArray(pricingTiersInput) && pricingTiersInput.length > 0) {
        const prices = pricingTiersInput.map((t: any) => Number(t.price)).filter((p: number) => p > 0);
        if (prices.length > 0) {
          (input as any).price = String(Math.min(...prices));
        }
      }

      // Entering review (explicit submit, or a publish that is born into the queue) needs a
      // category, and — unless the status is `active`, whose price refusal stays the publish
      // gate below — a positive price. A saveIntent draft never reaches this. Runs AFTER the
      // package_tiers recompute so a tiers listing is judged on its derived scalar.
      const rawApprovalStatus = (bodyWithoutLocation as { approvalStatus?: unknown }).approvalStatus;
      const enteringReview =
        !saveIntent.draft &&
        (saveIntent.submit || rawApprovalStatus === "submitted" || (input as any).status === "active");
      if (enteringReview) {
        const review = listingReviewReadiness({
          categoryId: (input as any).categoryId,
          priceType: (input as any).priceType,
          price: (input as any).price,
        });
        if (review.ok === false && (review.code === "CATEGORY_REQUIRED" || (input as any).status !== "active")) {
          return res.status(400).json({ message: review.message, code: review.code });
        }
      }

      // EX-2 publish gate: a listing cannot go LIVE without a positive price — UNLESS its price
      // authority is the quote, not the listing (ledger `2026-09-20-quote-listing-goes-live`, §18
      // rule 1: the ONE predicate `listingPriceGate` is shared with the PATCH rail below, never
      // restated). Runs AFTER the package_tiers recompute above (so a tiers listing is judged on its
      // derived scalar) and only on status:"active" — a draft with price "0" (ServiceForm's
      // price-not-set default) still saves. Negative prices never get this far (schema-level floor).
      // Same draft-exempt shape as the meeting-point gate above.
      if (input.status === "active") {
        const priceGate = listingPriceGate({ priceType: (input as any).priceType, price: (input as any).price });
        if (!priceGate.ok) {
          return res.status(400).json({
            message: "Set a price greater than zero before publishing. Save as draft to finish later.",
            code: priceGate.code,
          });
        }
      }

      // Locked Decision 54: the live-help listing terms (per-day = messaging; a chat Q&A states its
      // length) — ONE predicate shared with the PATCH rail, draft-exempt like the gates above.
      if (input.status === "active") {
        const liveRefusal = liveListingTermsRefusal({
          deliveryMethod: (input as any).deliveryMethod,
          pricingUnit: (input as any).pricingUnit,
          expertOfferingTypeKey: (expertOfferingPatch as any).expertOfferingTypeKey ?? null,
          durationMinutes: (input as any).durationMinutes,
        });
        if (liveRefusal) return res.status(400).json({ message: liveRefusal.message, code: liveRefusal.code });
      }

      // FP-1 / B7 DELIVERABLE PUBLISH GATE (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1) —
      // placed beside the price gate, on the same draft-exempt rule (ruling 56's placement
      // discipline). The wizard labels the field "Deliverable File URL *" and warns in amber, but
      // nothing enforced it: an $18 pdf guide published, went live and was sellable with the
      // column empty, so a buyer could pay and receive nothing. Artifact-delivery only, via the
      // SHARED predicate (isArtifactDelivery — pdf; shared/service-fundamentals.ts), so no other
      // shape is newly blocked. Drafts still save incomplete.
      if (input.status === "active" &&
          isArtifactDelivery({
            deliveryMethod: (input as any).deliveryMethod ?? null,
            productShape: (input as any).productShape ?? null,
          }) &&
          !((input as any).serviceFile ?? "").toString().trim()) {
        return res.status(400).json({
          message: "A downloadable listing needs its deliverable file before publishing — upload the PDF or paste a link. Save as draft to finish later.",
          code: "DELIVERABLE_FILE_REQUIRED",
        });
      }

      // F2 identity (+ business, provider-only) verification publish gate (Phase 0.5 —
      // docs/backoffice/EARN_PIPELINE_EVAL.md). Role-aware — see checkPublishVerificationGate
      // for the full rule (providers: service_provider_forms, both statuses; experts:
      // local_expert_forms, identity only; admin bypass via DB role lookup; default-deny
      // otherwise). Ratified Aug 10 2026 — QA_PUNCH_LIST.md P0.
      if (input.status === "active") {
        const gateResult = await checkPublishVerificationGate(userId);
        if (gateResult) {
          return res.status(gateResult.status).json(gateResult.body);
        }
      }

      // SS-5a ATTESTATION PUBLISH GATE (ruling 69 disposition 3) — beside the F2 gate, at the same
      // choke point, on the same draft-exempt rule. A CREATE is always a transition to active when
      // `status:'active'`, so grandfathering has nothing to say here. The affirmations travel with
      // the write (see the service header for why a child row cannot pre-exist a create), are
      // re-validated against the SERVER-resolved applicable set, and are recorded after the row
      // exists.
      const attestShapeCreate = await resolveAttestationShape({
        overrides: {
          deliveryMethod: (input as any).deliveryMethod ?? null,
          productShape: (input as any).productShape ?? null,
          categoryId: (input as any).categoryId ?? null,
        },
      });
      const affirmRequestedCreate = readAffirmAttestationsField(req.body) ?? [];
      const affirmCheckCreate = validateAffirmKeys(affirmRequestedCreate, attestShapeCreate);
      if (!affirmCheckCreate.ok) {
        return res.status(affirmCheckCreate.refusal.status).json(affirmCheckCreate.refusal.body);
      }
      if (input.status === "active") {
        const attestGate = await checkAttestationPublishGate({
          shape: attestShapeCreate,
          affirmingNow: affirmCheckCreate.keys,
        });
        if (attestGate) {
          return res.status(attestGate.status).json(attestGate.body);
        }
      }

      // OC-A4 ACTIVATION VALIDATION (ledger `2026-09-11-offering-activation-validation`; design
      // §15's closing rule). A listing born ACTIVE is a transition into active, so the same gate
      // the PATCH rail runs applies here. There is no stored row yet, so the write's own fields
      // are the whole shape. The decision belongs to `resolveOfferingCommerceContract` — this is
      // one more caller, never a second copy of it (§18 rule 1).
      if (input.status === "active") {
        const contractGate = await checkOfferingActivationGate({
          ownerUserId: userId,
          overrides: {
            // Migration 292: the offering the seller just named is part of the shape being judged,
            // so the gate resolves the contract this listing will actually have.
            ...expertOfferingPatch,
            serviceType: (input as any).serviceType,
            deliveryMethod: (input as any).deliveryMethod,
            productShape: (input as any).productShape,
            priceType: (input as any).priceType,
            bookingMode: (input as any).bookingMode,
            categoryId: (input as any).categoryId,
            depositEnabled: (input as any).depositEnabled,
            meetingPoint: (input as any).meetingPoint,
          },
        });
        if (contractGate) {
          return res.status(contractGate.status).json(contractGate.body);
        }
      }

      // D7 (docs/DECISIONS.md ruling 62): the service-logistics capture fields ride this same
      // deliberate write, exactly like `serviceRadius`/`meetingPoint` beside them — they are
      // ordinary owner-authored listing facts, NOT privileged §14/§18/§19 fields (no amount, no
      // identity, no rate), so they need no allowlist/strip. Their vocabularies are enforced by
      // insertProviderServiceSchema above (no DB CHECK — migration-195 posture).
      // FP-1 / B4 (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1): `city` is SERVER-DERIVED from the
      // neighborhood slug this write stores — the one structured location signal a listing carries
      // — and only when that slug resolves to exactly one city. Never read from the body, never
      // parsed out of the free-text `location`, NULL when unresolvable (§13; see
      // utils/service-city.ts for the full rule set). Any client-sent `city` is dropped here.
      const { city: _clientCity, ...inputWithoutCity } = input as any;
      const cityPatch = await deriveCityPatch((input as any).neighborhood, {
        neighborhoodPresent: (input as any).neighborhood !== undefined,
      });
      const service = await storage.createProviderService({
        ...inputWithoutCity,
        ...locationPatch,
        ...cityPatch,
        ...expertOfferingPatch,
        ...declaredArtifactPatch,
        ...priceBasisPatch,
        ...themePatch,
        userId,
        ...(saveIntent.draft ? { approvalStatus: "draft" as const } : {}),
      });
      if (conciergeAdmission.tasks !== null) {
        await commitConciergeTasks(service.id, conciergeAdmission.tasks);
      }
      const conciergeTaskViews = await loadListingConciergeTasks(service.id);
      if (themeAdmission.suggestion) {
        await recordThemeSuggestion({
          label: themeAdmission.suggestion,
          serviceId: service.id,
          suggestedBy: userId,
        });
      }

      // The affirmations validated above, now that the child row has a parent. Append-only and
      // idempotent (UNIQUE + ON CONFLICT DO NOTHING); `affirmedBy` is stamped from the session.
      if (affirmCheckCreate.keys.length > 0) {
        await storage.affirmServiceAttestations(service.id, affirmCheckCreate.keys, userId);
      }

      // Write (or clear) neighborhood coverage rows whenever the neighborhoods
      // field is present in the payload — including empty arrays, which must
      // delete any existing stale rows for this provider+category.
      if (Array.isArray(neighborhoodSlugs) && service.categoryId) {
        const [cat] = await db.select({ categoryKey: serviceCategories.categoryKey })
          .from(serviceCategories).where(eq(serviceCategories.id, service.categoryId));
        if (cat?.categoryKey) {
          await storage.upsertProviderNeighborhoodCoverage(userId, cat.categoryKey, neighborhoodSlugs);
        }
      }

      // CC-8: revenueShareRate is a commission split (§18) — never client-settable AND never
      // client-visible. ServiceForm.tsx's create mutation only reads service.id/status/
      // approvalStatus from this response (verified); omit just this one verified field
      // rather than a full allowlist — provider_services is large and read by several
      // other unaudited surfaces this endpoint's response itself does not feed.
      // SS-5c SOFT WARNING (ruling 69 disposition 5) — advisory, non-blocking, never auto-editing.
      // Attached to a SUCCESSFUL response: the listing genuinely saved, and the warning is a nudge
      // toward the `title_claim_honesty` statement, not a verdict. Absence proves nothing (§13).
      const titleWarning = detectProtectedTitleClaims({
        serviceName: (input as any).serviceName,
        description: (input as any).description,
      });
      res.status(201).json({
        ...omitFields(service, ["revenueShareRate"] as const),
        ...conciergeListingExtras(service, conciergeTaskViews),
        ...(titleWarning ? { warnings: { protectedTitleClaim: titleWarning } } : {}),
        bannedWording: listingBannedWording({
          serviceName: service.serviceName,
          description: service.description,
        }),
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if (err instanceof ServiceLocationError) {
        return res.status(400).json({ message: err.message, code: "INVALID_LOCATION_POINT" });
      }
      // Defense-in-depth (sweep F4): insertProviderServiceSchema now validates every vocabulary
      // client-side, but if schema/constraint drift ever recurs, a CHECK violation is a CLIENT
      // error (400), never a bare 500. Drizzle wraps the driver error — the pg code lives on
      // `.cause` (same read-through as admin.routes.ts offeringWriteError).
      const pgCode = (err as any)?.code ?? (err as any)?.cause?.code;
      if (pgCode === "23514") {
        return res.status(400).json({ message: "Value violates a database constraint", code: "CONSTRAINT_VIOLATION" });
      }
      console.error("Error creating provider service:", err);
      res.status(500).json({ message: "Failed to create service" });
    }
  });

  // Verification status for the current authenticated provider/expert
  app.get("/api/provider/verification-status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const [userRow] = await db.select({
        providerVerificationStatus: users.providerVerificationStatus,
        backgroundCheckConfirmed: users.backgroundCheckConfirmed,
      }).from(users).where(eq(users.id, userId));
      res.json({
        providerVerificationStatus: userRow?.providerVerificationStatus ?? "pending",
        backgroundCheckConfirmed: userRow?.backgroundCheckConfirmed ?? false,
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch verification status" });
    }
  });

  // Provider self-service: request a background/category verification review.
  // Sets providerVerificationStatus → "requested" (a non-verified state, so the
  // publish gate still blocks) and drops a row into the existing admin_notifications
  // queue so admins see it where they already look. Idempotent: an already-"requested"
  // (or "verified") provider does not re-notify. Admin flips to "verified" in
  // admin/providers.tsx after manual review.
  app.post("/api/provider/request-verification-review", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const [userRow] = await db.select({
        providerVerificationStatus: users.providerVerificationStatus,
        email: users.email,
      }).from(users).where(eq(users.id, userId));

      const current = userRow?.providerVerificationStatus ?? "pending";
      if (current === "verified") {
        return res.json({ providerVerificationStatus: "verified", alreadyRequested: false });
      }
      if (current === "requested") {
        // Already in the queue — no duplicate notification.
        return res.json({ providerVerificationStatus: "requested", alreadyRequested: true });
      }

      await storage.updateProviderVerification(userId, { providerVerificationStatus: "requested" });

      // Non-fatal: the state change is the important part; the notification is a surfacing aid.
      try {
        await db.insert(adminNotifications).values({
          type: "provider_verification_request",
          message: `Provider ${userRow?.email ?? userId} requested a background/category verification review.`,
          isRead: false,
          metadata: { userId, kind: "provider_verification_request" },
        });
      } catch (notifErr: any) {
        console.warn("[Verification] admin_notifications insert failed (non-fatal):", notifErr?.message);
      }

      res.json({ providerVerificationStatus: "requested", alreadyRequested: false });
    } catch (err) {
      console.error("Error requesting verification review:", err);
      res.status(500).json({ message: "Failed to request verification review" });
    }
  });

  // Update a service
  app.patch("/api/provider/services/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const services = await storage.getProviderServices(userId);
      const ownedService = services.find(s => s.id === req.params.id);
      if (!ownedService) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      // ── Gap #18 (Gate G5): 'archived' is terminal and has ONE write path ─────────────────────
      // POST /api/provider/services/:id/archive is the only writer of status='archived' (so the
      // refusal dialog's semantics can't be bypassed by a raw PATCH), and an archived listing is
      // never edited back to life — "nobody can book it again" is a promise, not a pause. Delete
      // (behind its own booking guard) is the only exit.
      if (req.body?.status === "archived") {
        return res.status(400).json({
          message: "Archiving has its own action — use the Archive option on the listing.",
          code: "ARCHIVE_VIA_ENDPOINT",
        });
      }
      if (ownedService.status === "archived") {
        return res.status(409).json({
          message: "This listing is archived. Archived listings can't be edited or reactivated — they exist so past bookings keep a listing to point at.",
          code: "LISTING_ARCHIVED",
        });
      }
      // Extract neighborhoods before schema parse (not a DB column).
      // Also capture approvalStatus before schema parse — the generic updater strips it
      // for security (prevents self-approval), but "submitted" is a legitimate provider
      // action handled via the dedicated submitProviderServiceListing path below.
      const requestedApprovalStatus: string | undefined = req.body.approvalStatus;
      const { neighborhoods: neighborhoodSlugs, ...bodyWithoutNeighborhoods } = req.body;
      // L27-P3: same server-derived location handling as create. A PATCH that carries
      // no `locationPoint` leaves latitude/longitude/location_precision untouched — so a
      // migration-129 'neighborhood_centroid' row is never upgraded to 'exact' by an
      // unrelated edit (§13). `locationPoint: null` is an explicit pin removal.
      const { body: bodyWithoutLocation, patch: locationPatch } = extractServiceLocation(bodyWithoutNeighborhoods);
      // Sanitize provider-authored free-text fields on update (task 1135 / task 1138).
      const input = sanitizeStringFields(insertProviderServiceSchema.partial().parse(bodyWithoutLocation) as Record<string, unknown>);
      // P0-10: a deposit that is ON with no readable type or amount is refused. The schema admits
      // `depositType: null`, so "Take a deposit" saved happily and every checkout then collected
      // the full price - the listing recorded an intention it could not carry out. Judged on the
      // MERGED set (the patch over the stored row), because a PATCH that touches one deposit field
      // is not a statement about the other three.
      {
        const merged = {
          depositEnabled: Object.prototype.hasOwnProperty.call(input, "depositEnabled") ? (input as any).depositEnabled : (ownedService as any).depositEnabled,
          depositType: Object.prototype.hasOwnProperty.call(input, "depositType") ? (input as any).depositType : (ownedService as any).depositType,
          depositPercentage: Object.prototype.hasOwnProperty.call(input, "depositPercentage") ? (input as any).depositPercentage : (ownedService as any).depositPercentage,
          depositFlatAmount: Object.prototype.hasOwnProperty.call(input, "depositFlatAmount") ? (input as any).depositFlatAmount : (ownedService as any).depositFlatAmount,
        };
        const problem = depositConfigProblem(merged);
        if (problem) {
          return res.status(400).json({ message: DEPOSIT_CONFIG_COPY[problem], code: DEPOSIT_CONFIG_REFUSAL, reason: problem });
        }
      }
      // CS-1 item 1: adding a photo of a place under a no_photos block is refused, with the reason.
      if ((input as any).serviceImage || ((input as any).galleryImages ?? []).length) {
        const { photoBlockedFor, listingPhotoSubject, PHOTO_BLOCK_REFUSAL } = await import("./services/place-photo-blocks.service");
        const block = await photoBlockedFor(listingPhotoSubject({ ...(ownedService as any), ...(input as any) }));
        if (block) return res.status(422).json({ message: PHOTO_BLOCK_REFUSAL, reason: block.reason, code: "PHOTO_BLOCKED" });
      }

      const saveIntent = admitListingSaveIntent(bodyWithoutLocation);
      if (!saveIntent.ok) {
        return res.status(saveIntent.status).json(saveIntent.body);
      }
      if (saveIntent.draft && ownedService.approvalStatus !== "approved") {
        (input as any).status = "draft";
      }

      const patchWriteRefusal = await refuseUnapprovedListingWrite(userId, {
        draft: saveIntent.draft,
        enteringReview: saveIntent.submit || requestedApprovalStatus === "submitted",
        statusActive: (input as any).status === "active",
      });
      if (patchWriteRefusal) {
        return res.status(patchWriteRefusal.status).json(patchWriteRefusal.body);
      }

      // THE LISTING NAMES ITS OWN EXPERT OFFERING — the UPDATE half (migration 292, ledger
      // `2026-09-12-listing-names-its-expert-offering`). Same ONE admission the create rail runs
      // (§18 rule 1), and the update path is checked as hard as the insert (§18 rule 2). An
      // explicit `null` is a CLEAR — back to unclassified, which is an honest state (§13) — and an
      // ABSENT key leaves the column untouched, so an unrelated edit never wipes it.
      const expertOfferingAdmission = await admitExpertOfferingTypeKey(bodyWithoutLocation);
      if (expertOfferingAdmission.refusal) {
        return res
          .status(expertOfferingAdmission.refusal.status)
          .json(expertOfferingAdmission.refusal.body);
      }
      const expertOfferingPatch = expertOfferingAdmission.present
        ? { expertOfferingTypeKey: expertOfferingAdmission.key }
        : {};

      // Migration 409: themeId is omitted from the insert schema (§19) and re-admitted here.
      // A body that never names a theme leaves the column untouched. "Other" does not set themeId.
      const themeAdmission = await admitListingTheme(bodyWithoutLocation);
      if (!themeAdmission.ok) {
        return res.status(themeAdmission.status).json(themeAdmission.body);
      }
      const themePatch = themeAdmission.themePatch;

      // D-40 (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`): a `hybrid` listing may
      // DECLARE ONE artifact deliverable that takes D-6 acceptance on its own while the booking
      // keeps D-7 completion. §19 — the generic body schema `.omit()`s the column, so this pick-based
      // `.strict()` admission is the ONLY way a request body reaches it. An explicit `null`
      // withdraws the declaration; an ABSENT key leaves the column untouched.
      const declaredArtifactAdmission = admitDeclaredArtifactDeliverable(bodyWithoutLocation);
      if (declaredArtifactAdmission.refusal) {
        return res
          .status(declaredArtifactAdmission.refusal.status)
          .json(declaredArtifactAdmission.refusal.body);
      }
      const declaredArtifactPatch = declaredArtifactAdmission.present
        ? { declaredArtifactDeliverable: declaredArtifactAdmission.value }
        : {};

      // Locked Decision 56 (migration 325, ledger `2026-09-25-price-basis`): is the price per
      // person or for the whole booking? §19 — the generic body schema `.omit()`s the column, so
      // this pick-based `.strict()` admission (ONE implementation, both rails) is the only way a
      // request body reaches it. An invalid value is REFUSED, never coerced; an ABSENT key leaves
      // the column untouched. A pricing setting ⇒ a SAFE edit under §23 (not an identity field).
      const priceBasisAdmission = admitPriceBasis(bodyWithoutLocation);
      if (priceBasisAdmission.refusal) {
        return res.status(priceBasisAdmission.refusal.status).json(priceBasisAdmission.refusal.body);
      }
      const priceBasisPatch = priceBasisAdmission.present ? { priceBasis: priceBasisAdmission.value } : {};

      // CN-1a: same admission as create. An omitted serviceType leaves the stored type.
      if ((input as any).serviceType === null) delete (input as any).serviceType;
      const nextServiceType = Object.prototype.hasOwnProperty.call(input, "serviceType")
        ? (input as any).serviceType
        : (ownedService.serviceType ?? "planning");
      const conciergeAdmission = await admitConciergeListingWrite({
        userId,
        body: bodyWithoutLocation,
        storedServiceType: ownedService.serviceType ?? null,
        nextServiceType: nextServiceType ?? "planning",
        pricingUnitProvided: Object.prototype.hasOwnProperty.call(input, "pricingUnit"),
        nextPricingUnit: (input as any).pricingUnit ?? null,
        storedPricingUnit: (ownedService as any).pricingUnit ?? null,
      });
      if (!conciergeAdmission.ok) {
        return res.status(conciergeAdmission.status).json(conciergeAdmission.body);
      }

      // Meeting-point completeness gate on publish — resolve from the patch or the existing row.
      if (input.status === "active") {
        const effMethod = (input as any).deliveryMethod ?? ownedService.deliveryMethod;
        const effMeeting = ((input as any).meetingPoint ?? ownedService.meetingPoint ?? "").toString().trim();
        if (["in_person", "hybrid"].includes(effMethod) && !effMeeting) {
          return res.status(400).json({
            message: "In-person services need a meeting point before publishing. Save as draft to finish later.",
            code: "MEETING_POINT_REQUIRED",
          });
        }
      }

      // EX-2 publish gate (docs/testing/EXPERT_UX_WALKTHROUGH.md): activating a listing requires a
      // positive price — resolved from the patch or the existing row, same shape as the
      // meeting-point gate above — UNLESS its price authority is the quote, not the listing (ledger
      // `2026-09-20-quote-listing-goes-live`; ONE predicate, `listingPriceGate`, shared with CREATE
      // above, §18 rule 1). Negative prices never reach here (schema-level floor survives
      // .partial()); this closes the remaining hole where a stored "0" (price-not-set draft) is
      // flipped straight to active.
      if (input.status === "active") {
        const priceGate = listingPriceGate({
          priceType: (input as any).priceType ?? ownedService.priceType,
          price: (input as any).price ?? ownedService.price,
        });
        if (!priceGate.ok) {
          return res.status(400).json({
            message: "Set a price greater than zero before publishing. Save as draft to finish later.",
            code: priceGate.code,
          });
        }
      }

      // Locked Decision 54: same live-help terms as CREATE, resolved from the patch or the row.
      if ((input.status ?? ownedService.status) === "active") {
        const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
        const liveRefusal = liveListingTermsRefusal({
          deliveryMethod: has("deliveryMethod") ? (input as any).deliveryMethod : ownedService.deliveryMethod,
          pricingUnit: has("pricingUnit") ? (input as any).pricingUnit : (ownedService as any).pricingUnit,
          expertOfferingTypeKey: expertOfferingAdmission.present
            ? (expertOfferingPatch as any).expertOfferingTypeKey ?? null
            : (ownedService as any).expertOfferingTypeKey ?? null,
          durationMinutes: has("durationMinutes") ? (input as any).durationMinutes : (ownedService as any).durationMinutes,
        });
        if (liveRefusal) return res.status(400).json({ message: liveRefusal.message, code: liveRefusal.code });
      }

      // FP-1 / B7 DELIVERABLE PUBLISH GATE — same rule as CREATE above, resolved from the patch or
      // the existing row (the meeting-point/price gate shape). This is the arm that also catches a
      // stored draft with an empty deliverable being flipped straight to active, and — because the
      // effective value falls back to the stored one — a row whose file arrived through the
      // owner-gated upload rail (POST .../deliverable-file writes serviceFile directly) publishes
      // with no field in the body at all.
      if (input.status === "active") {
        const effMethodFile = (input as any).deliveryMethod ?? ownedService.deliveryMethod;
        const effProductShape = (input as any).productShape ?? (ownedService as any).productShape ?? null;
        // KEY-PRESENCE, not `??`: an explicit `serviceFile: null` in the body is a CLEAR, and the
        // write below performs it — falling back to the stored value there would pass the gate on
        // a file this very request is about to delete.
        const fileFromBody = Object.prototype.hasOwnProperty.call(input, "serviceFile");
        const effFile = ((fileFromBody ? (input as any).serviceFile : ownedService.serviceFile) ?? "")
          .toString()
          .trim();
        if (isArtifactDelivery({ deliveryMethod: effMethodFile, productShape: effProductShape }) && !effFile) {
          return res.status(400).json({
            message: "A downloadable listing needs its deliverable file before publishing — upload the PDF or paste a link. Save as draft to finish later.",
            code: "DELIVERABLE_FILE_REQUIRED",
          });
        }
      }

      // Verification publish-gate: block activating on gated categories
      if (input.status === "active") {
        const categoryId = ((input as any).categoryId ?? ownedService.categoryId) as string | undefined;
        if (categoryId) {
          const [cat] = await db.select({
            requiresBackgroundCheck: serviceCategories.requiresBackgroundCheck,
            insuranceBand: serviceCategories.insuranceBand,
          }).from(serviceCategories).where(eq(serviceCategories.id, categoryId));
          const needsGate = cat?.requiresBackgroundCheck || ((cat?.insuranceBand ?? 0) >= 2);
          if (needsGate) {
            const [userRow] = await db.select({
              providerVerificationStatus: users.providerVerificationStatus,
              backgroundCheckConfirmed: users.backgroundCheckConfirmed,
            }).from(users).where(eq(users.id, userId));
            const verified = userRow?.providerVerificationStatus === "verified";
            const bgOk = !cat?.requiresBackgroundCheck || userRow?.backgroundCheckConfirmed;
            if (!verified || !bgOk) {
              return res.status(422).json({
                message: "This category requires background verification before publishing. Save as draft and complete your provider verification first.",
                code: "VERIFICATION_REQUIRED",
              });
            }
          }
        }
      }

      // F2 identity (+ business, provider-only) verification publish gate (Phase 0.5 — same
      // rule as CREATE above; see checkPublishVerificationGate). Ratified Aug 10 2026 —
      // QA_PUNCH_LIST.md P0.
      if (input.status === "active") {
        const gateResult = await checkPublishVerificationGate(userId);
        if (gateResult) {
          return res.status(gateResult.status).json(gateResult.body);
        }
      }

      // SS-5a ATTESTATION PUBLISH GATE (ruling 69 disposition 3). GRANDFATHERING lives in the
      // condition: it fires only on a TRANSITION to active, so a listing that is already `active`
      // is never evaluated on an edit and can never be knocked off by this. The shape is the one
      // the listing will HAVE after this save (live row overlaid with the write's own fields), so
      // the gate cannot be walked past by omitting a field from the body.
      const attestShapeUpd = await resolveAttestationShape({
        serviceId: req.params.id,
        overrides: {
          ...((input as any).deliveryMethod !== undefined ? { deliveryMethod: (input as any).deliveryMethod } : {}),
          ...((input as any).productShape !== undefined ? { productShape: (input as any).productShape } : {}),
          ...((input as any).categoryId !== undefined ? { categoryId: (input as any).categoryId } : {}),
        },
      });
      const affirmRequestedUpd = readAffirmAttestationsField(req.body) ?? [];
      const affirmCheckUpd = validateAffirmKeys(affirmRequestedUpd, attestShapeUpd);
      if (!affirmCheckUpd.ok) {
        return res.status(affirmCheckUpd.refusal.status).json(affirmCheckUpd.refusal.body);
      }
      if (affirmCheckUpd.keys.length > 0) {
        // Recorded BEFORE the gate is judged: an affirmation is a statement the provider made, and
        // it is a fact whether or not the publish that carried it succeeds (append-only, ruling 67).
        await storage.affirmServiceAttestations(req.params.id, affirmCheckUpd.keys, userId);
      }
      if (input.status === "active" && ownedService.status !== "active") {
        const attestGate = await checkAttestationPublishGate({
          serviceId: req.params.id,
          shape: attestShapeUpd,
          affirmingNow: affirmCheckUpd.keys,
        });
        if (attestGate) {
          return res.status(attestGate.status).json(attestGate.body);
        }
      }

      // OC-A4 ACTIVATION VALIDATION (ledger `2026-09-11-offering-activation-validation`; design
      // §15's closing rule — "activation of a new unclassifiable listing must fail with a
      // machine-readable reason"). THE TRANSITION CONDITION IS THE RULING, not a softening: the 61
      // demo listings are KEPT by `2026-09-11-oc-a1-ratified` and resolve as unclassified, so a
      // gate that ran on an ordinary edit of an already-active row would refuse the corpus the
      // platform is being tested with. Same shape as the attestation gate above — the row as it
      // WILL BE after this save, so the gate cannot be walked past by omitting a field.
      if (input.status === "active" && ownedService.status !== "active") {
        const contractGate = await checkOfferingActivationGate({
          serviceId: req.params.id,
          ownerUserId: userId,
          overrides: {
            // Migration 292: overlay the offering this write names, absent ⇒ the stored one stands.
            ...expertOfferingPatch,
            ...((input as any).serviceType !== undefined ? { serviceType: (input as any).serviceType } : {}),
            ...((input as any).deliveryMethod !== undefined ? { deliveryMethod: (input as any).deliveryMethod } : {}),
            ...((input as any).productShape !== undefined ? { productShape: (input as any).productShape } : {}),
            ...((input as any).priceType !== undefined ? { priceType: (input as any).priceType } : {}),
            ...((input as any).bookingMode !== undefined ? { bookingMode: (input as any).bookingMode } : {}),
            ...((input as any).categoryId !== undefined ? { categoryId: (input as any).categoryId } : {}),
            ...((input as any).depositEnabled !== undefined ? { depositEnabled: (input as any).depositEnabled } : {}),
            ...((input as any).meetingPoint !== undefined ? { meetingPoint: (input as any).meetingPoint } : {}),
          },
        });
        if (contractGate) {
          return res.status(contractGate.status).json(contractGate.body);
        }
      }

      // Compute price scalar from lowest tier when package_tiers pricing is used
      const pricingTiersUpd = (input as any).pricingTiers;
      if ((input as any).priceType === "package_tiers" && Array.isArray(pricingTiersUpd) && pricingTiersUpd.length > 0) {
        const prices = pricingTiersUpd.map((t: any) => Number(t.price)).filter((p: number) => p > 0);
        if (prices.length > 0) {
          (input as any).price = String(Math.min(...prices));
        }
      }

      // Review entry is refused BEFORE the row write, so a missing category or price
      // does not land and then 400. The submit itself still happens after the update.
      const leavingDraftForReview =
        !saveIntent.draft &&
        requestedApprovalStatus === "submitted" &&
        ownedService.approvalStatus !== "submitted" &&
        ownedService.approvalStatus !== "in_review" &&
        ownedService.approvalStatus !== "approved";
      if (leavingDraftForReview) {
        const review = listingReviewReadiness({
          categoryId: (input as any).categoryId ?? ownedService.categoryId,
          priceType: (input as any).priceType ?? ownedService.priceType,
          price: (input as any).price ?? ownedService.price,
        });
        if (!review.ok) {
          return res.status(400).json({ message: review.message, code: review.code });
        }
      }

      // D7 NEVER-CLOBBER RULE (docs/DECISIONS.md ruling 62's amendment, §13): declaring a
      // `pickupCoverageMode` switches only what is RENDERED. It must never delete, null or
      // overwrite the other mode's data — so this handler writes the mode column and NOTHING
      // else: it does not touch `serviceRadius`, and it does not touch `service_route_points`
      // (whose one write path is the owner-gated replace-list PUT .../route-points, ruling 22).
      // A provider who picks `radius` keeps every saved route stop, and one who picks `route`
      // keeps their saved radius; the authoring UI says so out loud rather than silently
      // discarding work. Do not "tidy up" by clearing the unused side here.
      //
      // Remove userId from input to prevent ownership transfer
      // FP-1 / B4: `city` is server-derived (utils/service-city.ts), never client-settable — the
      // body's value is dropped and the column is re-derived ONLY when this PATCH carries a
      // neighborhood. A patch that does not mention the neighborhood leaves the stored city
      // exactly as it is (the extractServiceLocation rule-3 never-clobber posture); one that
      // clears it clears the city with it, rather than keeping a city derived from a claim the
      // listing no longer makes.
      const { userId: _, city: _clientCityUpd, ...safeInputWithoutLocation } = input as any;
      const cityPatchUpd = await deriveCityPatch((input as any).neighborhood, {
        neighborhoodPresent: Object.prototype.hasOwnProperty.call(input, "neighborhood"),
      });
      // Migration 292: the offering key joins the patch here, BEFORE the §23 edit split below —
      // it is an IDENTITY field (`IDENTITY_EDIT_FIELDS`, "Category and offering"), so on an
      // APPROVED listing it is staged for review rather than applied to the live row.
      let safeInput = { ...safeInputWithoutLocation, ...locationPatch, ...cityPatchUpd, ...expertOfferingPatch, ...declaredArtifactPatch, ...priceBasisPatch, ...themePatch };

      // Row 307 (CN-1c follow-up, Leon Oct 31 2026): changing serviceType on an APPROVED
      // listing is an identity edit that returns the listing to review. The review-queue
      // value is approval_status 'submitted' — the same writer and the same
      // /api/admin/provider-services/pending list a first submission uses. The new type is
      // written on the row the reviewer sees. GET /api/services and the city payload keep
      // their approved-and-active gate, so the listing leaves both. A draft stays a draft.
      // A listing already in review stays there. Sending the stored type again is a no-op
      // (the wizard PATCHes full payloads). Any other approved edit keeps the §23 split
      // below: this return-to-review runs only when the type actually changes, and in that
      // case the rest of the patch is part of the resubmission rather than a staged edit
      // on a listing that is no longer live.
      const serviceTypeNorm = (v: unknown) => (v === undefined || v === null ? "" : String(v));
      const serviceTypeChanged =
        Object.prototype.hasOwnProperty.call(safeInput, "serviceType") &&
        serviceTypeNorm((safeInput as any).serviceType) !== serviceTypeNorm(ownedService.serviceType);
      const serviceTypeReturnsToReview =
        serviceTypeChanged && ownedService.approvalStatus === "approved";

      // ── Ruling 112 Q8 (CLAUDE.md §23) — the EDIT SPLIT, decided ONLY here ─────────────────
      // An APPROVED listing is never taken down for an edit that does not change serviceType.
      // Identity-changing fields are diverted into pending_changes (the approved version stays
      // live and bookable, the admin queue applies them); everything else applies immediately.
      // The split compares against the STORED row — the wizard PATCHes full payloads, so an
      // unchanged serviceName must pass through as a no-op, not trigger a review.
      // S-1 (ledger 2026-08-16-console-sweep): the field list lives in @shared/edit-split so
      // the listing home's "Editing a live listing" panel reads THIS handler's own predicate
      // rather than restating it (§18 rule 1). The split is still decided only here.
      let stagedEditKeys: string[] = [];
      if (ownedService.approvalStatus === "approved" && !serviceTypeReturnsToReview) {
        const identityPatch: Record<string, unknown> = {};
        for (const key of IDENTITY_EDIT_FIELDS) {
          if (!Object.prototype.hasOwnProperty.call(safeInput, key)) continue;
          const next = (safeInput as any)[key];
          const stored = (ownedService as any)[key];
          const norm = (v: unknown) => (v === undefined || v === null ? "" : String(v));
          if (norm(next) !== norm(stored)) identityPatch[key] = next;
          delete (safeInput as any)[key]; // unchanged identity keys are no-ops, changed ones are staged — neither touches the live row
        }
        if (Object.keys(identityPatch).length > 0) {
          await storage.stagePendingChanges(req.params.id, identityPatch);
          stagedEditKeys = Object.keys(identityPatch);
        }
      }
      // A neighborhoods-only PATCH leaves no listing columns to update —
      // drizzle's .set({}) throws, which 500'd the pure "edit coverage areas"
      // save before the coverage writer below could run. Skip the row update
      // and let the coverage writer operate against the existing row.
      const updated = Object.keys(safeInput).length > 0
        ? await storage.updateProviderService(req.params.id, safeInput)
        : ownedService;

      // Write (or clear) neighborhood coverage rows whenever the neighborhoods
      // field is present in the payload — including empty arrays, which must
      // delete any existing stale rows for this provider+category.
      // Additionally, if the category changed, purge coverage for the OLD
      // category key so stale rows can't produce wrong engine matches.
      if (updated) {
        const prevCategoryId = ownedService.categoryId as string | undefined;
        const newCategoryId = (updated.categoryId ?? prevCategoryId) as string | undefined;
        const categoryChanged = prevCategoryId && newCategoryId && prevCategoryId !== newCategoryId;

        if (categoryChanged) {
          // Clear all coverage rows for the old category key first
          const [oldCat] = await db.select({ categoryKey: serviceCategories.categoryKey })
            .from(serviceCategories).where(eq(serviceCategories.id, prevCategoryId!));
          if (oldCat?.categoryKey) {
            await storage.upsertProviderNeighborhoodCoverage(userId, oldCat.categoryKey, []);
          }
        }

        if (Array.isArray(neighborhoodSlugs) && newCategoryId) {
          const [newCat] = await db.select({ categoryKey: serviceCategories.categoryKey })
            .from(serviceCategories).where(eq(serviceCategories.id, newCategoryId));
          if (newCat?.categoryKey) {
            await storage.upsertProviderNeighborhoodCoverage(userId, newCat.categoryKey, neighborhoodSlugs);
          }
        }
      }

      // ── Submit-for-review transition ────────────────────────────────────────────────────────
      // The client sends { approvalStatus: "submitted" } from the listing-home "Submit for
      // review" button. The generic updateProviderService call above strips this field (D1a
      // security barrier prevents self-approval). Handle it here via the dedicated storage
      // method, which is the same writer the admin queue uses on the submit side.
      // Only allow the transition from draft/rejected → submitted; ignore it for listings that
      // are already submitted, in_review, or approved (idempotency / no regression).
      // Re-fetch via getProviderServiceById so the response is the raw ProviderService shape
      // the client's ServiceDetail interface expects (serviceName, approvalStatus, etc.), not
      // the mapped ProviderServiceListing shape (title, status/isActive) submitProviderServiceListing returns.
      let finalRow: typeof updated = updated;
      if (leavingDraftForReview) {
        await storage.submitProviderServiceListing(req.params.id);
        finalRow = (await storage.getProviderServiceById(req.params.id)) ?? updated;
      } else if (
        saveIntent.draft &&
        ownedService.approvalStatus !== "approved" &&
        ownedService.approvalStatus !== "draft"
      ) {
        // A Save-as-Draft on a listing that already entered review pulls it back out.
        // An approved listing is not taken down here (§23 edit-split owns that).
        await db
          .update(providerServices)
          .set({ approvalStatus: "draft", updatedAt: new Date() })
          .where(eq(providerServices.id, req.params.id));
        finalRow = (await storage.getProviderServiceById(req.params.id)) ?? updated;
      } else if (serviceTypeReturnsToReview) {
        // Same submit writer as a first submission. updateProviderService strips
        // approvalStatus, so the review transition cannot ride the generic patch.
        await storage.submitProviderServiceListing(req.params.id);
        finalRow = (await storage.getProviderServiceById(req.params.id)) ?? updated;
        const { invalidateLocationViewCache } = await import("./services/location-view.service");
        invalidateLocationViewCache(ownedService.city);
        invalidateLocationViewCache(finalRow?.city);
      }

      // CC-8/T3-4: same omission as POST /api/provider/services — revenueShareRate is a
      // commission split (§18) and must never round-trip to the client, on create OR update.
      // SS-5c SOFT WARNING (ruling 69 disposition 5) — same posture as CREATE. Scanned against
      // the text this write actually produces: the field from the body when it was edited, else
      // the stored value, so an untouched offending description keeps warning on every save.
      if (themeAdmission.suggestion) {
        await recordThemeSuggestion({
          label: themeAdmission.suggestion,
          serviceId: req.params.id,
          suggestedBy: userId,
        });
      }

      if (conciergeAdmission.tasks !== null && finalRow) {
        await commitConciergeTasks(finalRow.id, conciergeAdmission.tasks);
      }
      const conciergeTaskViews = finalRow ? await loadListingConciergeTasks(finalRow.id) : [];

      const scannedName = (input as any).serviceName ?? finalRow?.serviceName ?? ownedService.serviceName;
      const scannedDescription = (input as any).description ?? finalRow?.description ?? ownedService.description;
      const titleWarningUpd = detectProtectedTitleClaims({
        serviceName: scannedName,
        description: scannedDescription,
      });
      res.json(
        finalRow
          ? {
              ...omitFields(finalRow, ["revenueShareRate"] as const),
              ...conciergeListingExtras(finalRow, conciergeTaskViews),
              ...(titleWarningUpd ? { warnings: { protectedTitleClaim: titleWarningUpd } } : {}),
              // Ruling 112 Q8: tell the owner which fields went to re-review — the live listing
              // is unchanged for those, and nothing was taken down.
              ...(stagedEditKeys.length > 0
                ? { editReview: { status: "pending", stagedKeys: stagedEditKeys } }
                : {}),
              bannedWording: listingBannedWording({
                serviceName: scannedName,
                description: scannedDescription,
              }),
            }
          : finalRow,
      );
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      if (err instanceof ServiceLocationError) {
        return res.status(400).json({ message: err.message, code: "INVALID_LOCATION_POINT" });
      }
      // Same defense-in-depth as the create path (sweep F4): a CHECK violation is a CLIENT
      // error (400), never a bare 500. Drizzle wraps the driver error — pg code on `.cause`.
      const pgCode = (err as any)?.code ?? (err as any)?.cause?.code;
      if (pgCode === "23514") {
        return res.status(400).json({ message: "Value violates a database constraint", code: "CONSTRAINT_VIOLATION" });
      }
      res.status(500).json({ message: "Failed to update service" });
    }
  });

  // Submit a draft service for review (provider-owned path)
  app.post("/api/provider/services/:id/submit", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      // Eligibility is based on the review lifecycle (approvalStatus), not the
      // availability toggle (status). A provider may submit from approvalStatus
      // "draft" (never submitted) or "rejected" (resubmitting after admin rejection).
      const currentApproval = service.approvalStatus ?? "draft";
      if (currentApproval !== "draft" && currentApproval !== "rejected") {
        return res.status(400).json({ message: "Only draft or rejected services can be submitted for review" });
      }
      const submitWriteRefusal = await refuseUnapprovedListingWrite(userId, {
        draft: false,
        enteringReview: true,
        statusActive: false,
      });
      if (submitWriteRefusal) {
        return res.status(submitWriteRefusal.status).json(submitWriteRefusal.body);
      }
      const submitted = await storage.submitProviderServiceListing(req.params.id);
      res.json(
        submitted
          ? {
              ...omitFields(submitted as any, ["revenueShareRate"] as const),
              bannedWording: listingBannedWording({
                serviceName: submitted.title,
                description: submitted.description,
              }),
            }
          : submitted,
      );
    } catch (err) {
      console.error("Error submitting provider service:", err);
      res.status(500).json({ message: "Failed to submit service for review" });
    }
  });

  // Delete a service
  app.delete("/api/provider/services/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const services = await storage.getProviderServices(userId);
    const ownedService = services.find(s => s.id === req.params.id);
    if (!ownedService) {
      return res.status(404).json({ message: "Service not found or not owned by you" });
    }
    // Gap #18 (Gate G5): a listing with open bookings or transacted history is never deleted —
    // service_bookings.service_id is ON DELETE CASCADE, so the delete would take the booking
    // rows (receipts, reviews, payout records) with it. 409 + the archive offer instead.
    const refusal = await assessServiceDeletion([req.params.id], ownedService.serviceName);
    if (refusal) return res.status(409).json(refusal);
    try {
      await storage.deleteProviderService(req.params.id);
    } catch (err: any) {
      // Migration 151 RESTRICT: honest 409 when the service sits inside a bundle.
      if (await respondIfServiceInBundle(err, req.params.id, res)) return;
      console.error("Error deleting provider service:", err);
      return res.status(500).json({ message: "Failed to delete service" });
    }
    res.status(204).send();
  });

  // ── Gap #18 (Gate G5, ratified Aug 13 2026): ARCHIVE — the honest alternative to delete ──────
  // The ONE write path into status='archived' (the meeting-pin one-write-path posture; the PATCH
  // rail refuses the value). Archiving is always allowed — it claims nothing about bookings and
  // breaks nothing they point at: every public read filters status='active', so the listing
  // leaves search/storefront/marketplace immediately, existing bookings stand, and history keeps
  // a listing to point at. Archived is terminal except deletion (which stays behind the booking
  // guard above): "nobody can book it again" is a promise, not a pause.
  app.post("/api/provider/services/:id/archive", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const services = await storage.getProviderServices(userId);
      const ownedService = services.find(s => s.id === req.params.id);
      if (!ownedService) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      if (ownedService.status === "archived") {
        return res.json({ success: true, alreadyArchived: true });
      }
      // A property's rooms are separate bookable rows that inherit the property — archiving the
      // parent archives them with it, so no room stays bookable under an archived property.
      await db
        .update(providerServices)
        .set({ status: "archived", updatedAt: new Date() })
        .where(
          or(
            eq(providerServices.id, req.params.id),
            eq(providerServices.parentServiceId, req.params.id),
          ),
        );
      res.json({ success: true });
    } catch (err: any) {
      console.error("Error archiving provider service:", err);
      res.status(500).json({ message: "Failed to archive service" });
    }
  });

  // City lookup endpoint for planning modals
  app.get("/api/cities/lookup", async (req, res) => {
    try {
      const q = (req.query.q as string)?.trim();
      if (!q) return res.json({ cityId: null });
      const rows = await db
        .select({
          id: travelPulseCities.id,
          cityName: travelPulseCities.cityName,
          country: travelPulseCities.country,
          countryCode: travelPulseCities.countryCode,
        })
        .from(travelPulseCities)
        .where(ilike(travelPulseCities.cityName, `%${q}%`))
        .limit(1);
      if (rows.length === 0) return res.json({ cityId: null });
      return res.json({
        cityId: rows[0].id,
        cityName: rows[0].cityName,
        country: rows[0].country,
        countryCode: rows[0].countryCode,
      });
    } catch (err: any) {
      console.error("Error in city lookup:", err);
      res.status(500).json({ message: "Lookup failed", error: err.message });
    }
  });

  // Neighborhoods for a specific city (filtered, for planning modal dropdown)
  app.get("/api/cities/neighborhoods", async (req, res) => {
    try {
      const city = (req.query.city as string)?.trim();
      if (!city) return res.json([]);
      const rows = await db
        .select({
          id: cityNeighborhoods.id,
          name: cityNeighborhoods.name,
          slug: cityNeighborhoods.slug,
          description: cityNeighborhoods.description,
        })
        .from(cityNeighborhoods)
        .where(ilike(cityNeighborhoods.city, city))
        .orderBy(cityNeighborhoods.name);
      return res.json(rows);
    } catch (err: any) {
      console.error("Error fetching city neighborhoods:", err);
      res.status(500).json({ message: "Failed to fetch neighborhoods" });
    }
  });

  // Hidden gems for a city (for planning modal chips)
  app.get("/api/cities/gems", async (req, res) => {
    try {
      const city = (req.query.city as string)?.trim();
      if (!city) return res.json([]);
      const limit = parseInt(req.query.limit as string) || 5;
      const rows = await db
        .select({
          id: travelPulseHiddenGems.id,
          placeName: travelPulseHiddenGems.placeName,
          placeType: travelPulseHiddenGems.placeType,
          description: travelPulseHiddenGems.description,
          gemScore: travelPulseHiddenGems.gemScore,
          descriptionHiddenAt: travelPulseHiddenGems.descriptionHiddenAt,
        })
        .from(travelPulseHiddenGems)
        .where(and(ilike(travelPulseHiddenGems.city, city), visibleGemCondition()))
        .orderBy(desc(travelPulseHiddenGems.gemScore))
        .limit(limit);
      return res.json(rows.map(({ descriptionHiddenAt, ...row }) => (
        descriptionHiddenAt ? { ...row, description: null } : row
      )));
    } catch (err: any) {
      console.error("Error fetching city gems:", err);
      res.status(500).json({ message: "Failed to fetch gems" });
    }
  });

  // V31: the gallery for ONE place/item — cover first (position 0), at most 8, uncredited rows dropped. Public: these are
// the same photos the surface it belongs to already shows.
app.get("/api/place-photos/:key", async (req, res) => {
  try {
    const key = String(req.params.key ?? "").slice(0, 200);
    if (!key) return res.json({ photos: [] });
    const { placePhotosFor } = await import("./services/place-photos.service");
    return res.json({ photos: await placePhotosFor(key) });
  } catch (err: any) {
    console.error("Error fetching place photos:", err);
    return res.status(500).json({ message: "Failed to fetch photos" });
  }
});

  // === Service Categories Routes ===

  // GET /api/service-categories/:categoryKey/fields — per-category dynamic field schema
  app.get("/api/service-categories/:categoryKey/fields", async (req, res) => {
    try {
      const fields = await storage.getCategoryFieldSchema(req.params.categoryKey);
      res.json(fields);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch category fields" });
    }
  });

  // === Custom Venues Routes ===
  
  // === Experience Types Routes ===
  
  // Slug aliasing for backward compatibility
  const slugAliases: Record<string, string> = {
    "romance": "date-night",
    "corporate": "corporate-events",
  };
  
  function resolveSlug(slug: string): string {
    return slugAliases[slug] || slug;
  }
  
  // === Experience Catalog API ===

  // === Travelpayouts Provider Routes ===

  // === Deals Aggregation Endpoint ===
  // --- /api/deals caching state (module-scoped, survives across requests) ---
  type DealItem = {
    id: string;
    type: string;
    title: string;
    destination: string;
    price: number | null;
    currency: string;
    rating: number | null;
    reviewCount: number | null;
    imageUrl: string | null;
    affiliateUrl: string | null;
    provider: string;
    providerLabel: string;
    featured: boolean;
  };
  type DealsPayload = { deals: DealItem[]; total: number };
  const DEALS_CACHE_NS = "deals";
  const DEALS_TTL_MS = 60 * 60 * 1000; // 1 hour
  const DEALS_STALE_MAX = 50; // max in-memory stale entries (FIFO eviction)
  const dealsStaleCache = new Map<string, DealsPayload>();
  const dealsRevalidating = new Set<string>();

  function setDealsStale(key: string, payload: DealsPayload): void {
    if (dealsStaleCache.size >= DEALS_STALE_MAX) {
      const oldest = dealsStaleCache.keys().next().value;
      if (oldest !== undefined) dealsStaleCache.delete(oldest);
    }
    dealsStaleCache.set(key, payload);
  }

  async function fetchDealsFromProviders(
    type: string,
    destination: string,
    origin: string
  ): Promise<DealsPayload> {
    const { searchAviasalesFlights } = await import("./services/travelpayouts/aviasales.service");
    // Hotellook retired 2026-08 — Travelpayouts shut down the public data API (see hotellook.service.ts).
    const { searchAgoda } = await import("./services/travelpayouts/agoda.service");
    const { searchGetYourGuide } = await import("./services/travelpayouts/getyourguide.service");
    const { searchKlook } = await import("./services/travelpayouts/klook.service");
    const { searchTiqetsProducts } = await import("./services/travelpayouts/tiqets.service");
    const { searchDiscoverCars } = await import("./services/travelpayouts/discovercars.service");

    const popularHotelDests = destination ? [destination] : ["Tokyo", "Paris", "Bali"];
    const popularCarDests = destination ? [destination] : ["Bali", "Barcelona", "Lisbon"];
    const pickupDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const dropoffDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);

    const providerLabel: Record<string, string> = {
      aviasales: "via Aviasales",
      hotellook: "via Hotellook",
      agoda: "via Agoda",
      getyourguide: "via GetYourGuide",
      klook: "via Klook",
      tiqets: "via Tiqets",
      discovercars: "via DiscoverCars",
    };

    const normalize = (items: any[], featured = false): DealItem[] =>
      items.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        destination: item.destination || "",
        price: item.price,
        currency: item.currency || "USD",
        rating: item.rating,
        reviewCount: item.reviewCount,
        imageUrl: item.imageUrl,
        affiliateUrl: item.affiliateUrl || item.bookingUrl,
        provider: item.provider,
        providerLabel: providerLabel[item.provider] || `via ${item.provider}`,
        featured: featured || (item.rating !== null && item.rating >= 4.7),
      }));

    const tasks: Promise<DealItem[]>[] = [];

    if (type === "all" || type === "flights") {
      tasks.push(
        searchAviasalesFlights({ origin, destination: destination || undefined, limit: 8 })
          .then((r) => normalize(r, false))
          .catch(() => [])
      );
    }

    if (type === "all" || type === "hotels") {
      for (const dest of popularHotelDests.slice(0, 2)) {
        tasks.push(
          searchAgoda({ destination: dest, checkIn: pickupDate, checkOut: dropoffDate, limit: 6 })
            .then((r) => normalize(r, false))
            .catch(() => [])
        );
      }
    }

    if (type === "all" || type === "experiences") {
      const expDests = destination ? [destination] : ["Tokyo", "Paris", "Bali"];
      for (const dest of expDests.slice(0, 2)) {
        tasks.push(
          searchGetYourGuide({ destination: dest, limit: 3 })
            .then((r) => normalize(r, false))
            .catch(() => [])
        );
        tasks.push(
          searchKlook({ destination: dest, limit: 2 })
            .then((r) => normalize(r, false))
            .catch(() => [])
        );
        tasks.push(
          searchTiqetsProducts({ city: dest, limit: 2 })
            .then((r) => normalize(r, true))
            .catch(() => [])
        );
      }
    }

    if (type === "all" || type === "cars") {
      for (const dest of popularCarDests.slice(0, 2)) {
        tasks.push(
          searchDiscoverCars({ pickupLocation: dest, pickupDate, dropoffDate, limit: 3 })
            .then((r) => normalize(r, false))
            .catch(() => [])
        );
      }
    }

    const results = await Promise.all(tasks);
    let deals: DealItem[] = results.flat();

    if (destination) {
      const q = destination.toLowerCase();
      deals = deals.filter(
        (d) =>
          d.destination.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q)
      );
    }

    const seen = new Set<string>();
    deals = deals.filter((d) => {
      if (seen.has(d.id)) return false;
      seen.add(d.id);
      return true;
    });

    return { deals, total: deals.length };
  }

  app.get("/api/deals", async (req, res) => {
    try {
      const type = (req.query.type as string) || "all";
      const destination = (req.query.destination as string) || "";
      const origin = (req.query.origin as string) || "NYC";
      const cacheKey = `${type}:${destination || "all"}:${origin}`;

      // 1. Fresh DB cache hit → return immediately
      const cached = await sharedCache.get<DealsPayload>(DEALS_CACHE_NS, cacheKey);
      if (cached) {
        // §16: deals ship an opaque bookingToken, never the affiliate URL (vaulted server-side).
        return res.json({ ...cached, deals: await vaultAndStripItems(cached.deals) });
      }

      // 2. Stale-while-revalidate: serve last known result while refreshing in background.
      //    Always return stale immediately; only *start* a new refresh if none is running.
      const stale = dealsStaleCache.get(cacheKey);
      if (stale) {
        if (!dealsRevalidating.has(cacheKey)) {
          dealsRevalidating.add(cacheKey);
          fetchDealsFromProviders(type, destination, origin)
            .then(async (fresh) => {
              await sharedCache.set(DEALS_CACHE_NS, cacheKey, fresh, DEALS_TTL_MS);
              setDealsStale(cacheKey, fresh);
            })
            .catch((err) => console.error("[Deals] Background revalidation error:", err))
            .finally(() => dealsRevalidating.delete(cacheKey));
        }
        return res.json({ ...stale, deals: await vaultAndStripItems(stale.deals), stale: true });
      }

      // 3. Cold fetch: no cache at all → fetch synchronously, then cache
      const fresh = await fetchDealsFromProviders(type, destination, origin);
      await sharedCache.set(DEALS_CACHE_NS, cacheKey, fresh, DEALS_TTL_MS);
      setDealsStale(cacheKey, fresh);
      return res.json({ ...fresh, deals: await vaultAndStripItems(fresh.deals) });
    } catch (error) {
      console.error("Deals aggregation error:", error);
      res.status(500).json({ message: "Failed to fetch deals" });
    }
  });

  // === Enhanced Expert Services Routes ===

  // Get all expert service categories with offerings (public)
  app.get("/api/expert-service-categories", async (_req, res) => {
    const categories = await storage.getExpertServiceCategories();
    const categoriesWithOfferings = await Promise.all(categories.map(async (cat) => {
      const offerings = await storage.getExpertServiceOfferings(cat.id);
      return { ...cat, offerings };
    }));
    res.json(categoriesWithOfferings);
  });

  // Get expert service offerings for a specific category
  app.get("/api/expert-service-categories/:categoryId/offerings", async (req, res) => {
    const offerings = await storage.getExpertServiceOfferings(req.params.categoryId);
    res.json(offerings);
  });

  // Get expert counts grouped by role (public) — used for role tab badges
  app.get("/api/experts/counts", async (req, res) => {
    const experienceTypeId = req.query.experienceTypeId as string | undefined;
    const location = req.query.location as string | undefined;
    const neighbourhood = req.query.neighbourhood as string | undefined;

    // Smoke 13 #3: the directory lists ROUTABLE experts only, never the concierge pool account
    // (expert-routability.ts `directoryExperts` — the same predicate routing reads).
    const { directoryExperts } = await import("./services/expert-routability");
    const experts = await directoryExperts(await storage.getExpertsWithProfiles(experienceTypeId) as any[]);
    let filtered = experts as any[];

    if (location) {
      filtered = filtered.filter((expert: any) => {
        const form = expert.expertForm;
        if (!form) return false;
        // #1385: exact city (or single-word country) match — the ONE rule in shared/location-match.ts.
        return locationQueryMatches(location, {
          destinations: form.destinations || [],
          city: form.city,
          country: form.country,
        });
      });
    }

    if (neighbourhood) {
      const nbh = neighbourhood.toLowerCase().trim();
      filtered = filtered.filter((expert: any) => {
        // A too-short term used to `return false` for EVERY expert — silently nuking
        // all results (the §13 "2-char neighbourhood empty-result trap"). Now a 1-char
        // term is a no-op filter (include), and 2-char+ terms match normally.
        if (nbh.length < 2) return true;
        const neighborhoods: string[] = Array.isArray(expert.expertForm?.neighborhoods) ? expert.expertForm.neighborhoods : [];
        return neighborhoods.some((n: string) => n.toLowerCase().includes(nbh));
      });
    }

    const counts: Record<string, number> = { local_expert: 0, travel_expert: 0, event_planner: 0 };
    for (const expert of filtered) {
      const r = expert.role as string;
      // The stored `expert` role is a valid expert-family role but has no
      // standalone browse tab. Surface it alongside trip planners so claimed
      // expert storefronts do not become discoverable only by a copied URL.
      if (r === "expert") {
        counts.travel_expert++;
      } else if (r in counts) {
        counts[r]++;
      }
    }
    // No projector call here on purpose: this route publishes COUNTS, never a row. Its filters
    // read `expertForm.destinations/city/country/neighborhoods`, all of which
    // `EXPERT_FORM_PUBLIC_FIELDS` keeps, so layer 1's projection does not change what it counts
    // (ledger `2026-09-05-experts-public-projection`).
    res.json(counts);
  });

  // Get all experts with their full profiles (public)
  app.get("/api/experts", async (req, res) => {
    const experienceTypeId = req.query.experienceTypeId as string | undefined;
    const location = req.query.location as string | undefined;
    const experienceType = req.query.experienceType as string | undefined;
    const neighbourhood = req.query.neighbourhood as string | undefined;
    const role = req.query.role as string | undefined;
    // Smoke 13 #3: the directory lists ROUTABLE experts only, never the concierge pool account
    // (expert-routability.ts `directoryExperts` — the same predicate routing reads).
    const { directoryExperts } = await import("./services/expert-routability");
    const experts = await directoryExperts(await storage.getExpertsWithProfiles(experienceTypeId) as any[]);

    let filtered = experts;

    // Filter by role. The legacy generic `expert` stored role belongs in the
    // Trip Planners browse lane; the UI has no separate generic-expert tab.
    if (role) {
      filtered = filtered.filter((expert: any) =>
        role === "travel_expert"
          ? expert.role === "travel_expert" || expert.role === "expert"
          : expert.role === role,
      );
    }

    // Filter by location (match against expert form destinations, city, or country)
    if (location) {
      filtered = filtered.filter((expert: any) => {
        const form = expert.expertForm;
        if (!form) return false;
        // #1385: exact city (or single-word country) match — the ONE rule in shared/location-match.ts.
        return locationQueryMatches(location, {
          destinations: form.destinations || [],
          city: form.city,
          country: form.country,
        });
      });
    }

    // Filter by neighbourhood name (case-insensitive substring match, minimum 3 chars to avoid noise)
    if (neighbourhood) {
      const nbh = neighbourhood.toLowerCase().trim();
      filtered = filtered.filter((expert: any) => {
        // A too-short term used to `return false` for EVERY expert — silently nuking
        // all results (the §13 "2-char neighbourhood empty-result trap"). Now a 1-char
        // term is a no-op filter (include), and 2-char+ terms match normally.
        if (nbh.length < 2) return true;
        const neighborhoods: string[] = Array.isArray(expert.expertForm?.neighborhoods) ? expert.expertForm.neighborhoods : [];
        return neighborhoods.some((n: string) => n.toLowerCase().includes(nbh));
      });
    }

    // Filter by experience type name (not ID)
    if (experienceType) {
      const et = experienceType.toLowerCase();
      filtered = filtered.filter((expert: any) =>
        expert.experienceTypes?.some((t: any) =>
          t.experienceType?.name?.toLowerCase().includes(et) ||
          t.experienceType?.slug?.toLowerCase().includes(et)
        )
      );
    }

    // Storefront metrics for expert cards — all REAL aggregates, never fabricated (§13):
    //   servicesCount / serviceBookings : approved+active provider_services for this expert
    //     (owner console gate) — count + SUM(bookingsCount), the real booking volume.
    // Applied to every role (local_expert / travel_expert / event_planner) so trip advisors
    // + event planners carry booking numbers too.
    // packagesCount / packagesSold RETIRED (ledger 2026-09-03-expert-templates-consumer-sunset):
    // they counted approved+published `expert_templates`, a product that no longer has a
    // detail page, a feed or a purchase path — a count of something a reader cannot reach
    // is the §13 unbacked-claim class. The store lane's own counts live on `ready_made_trips`.
    try {
      const expertIds = Array.from(new Set(filtered.map((e: any) => String(e.id)).filter(Boolean)));
      if (expertIds.length > 0) {
        const serviceRows = await db
          .select({
            userId: providerServices.userId,
            count: sql<number>`cast(count(*) as int)`,
            bookings: sql<number>`cast(coalesce(sum(${providerServices.bookingsCount}), 0) as int)`,
          })
          .from(providerServices)
          .where(
            and(
              inArray(providerServices.userId, expertIds),
              eq(providerServices.approvalStatus, "approved"),
              eq(providerServices.status, "active"),
            ),
          )
          .groupBy(providerServices.userId);
        const svcMap = new Map(serviceRows.map((r) => [r.userId, r]));
        filtered = filtered.map((e: any) => {
          const svc = svcMap.get(String(e.id));
          return {
            ...e,
            servicesCount: svc?.count ?? 0,
            serviceBookings: svc?.bookings ?? 0,
            // The expert-level rating is the ONE earner-rating rule (board task #1665,
            // `earner-rating.service.ts`), already computed by `getExpertsWithProfiles` as
            // averageRating/reviewCount — restated here under the names the card reads rather than
            // re-queried, so /experts and /s/:handle cannot disagree. null → "New", never a score (§13).
            expertRating: e.averageRating ?? null,
            expertReviewCount: e.reviewCount ?? 0,
          };
        });
      }
    } catch (err) {
      console.error("Error attaching expert storefront metrics:", err);
      // Non-fatal: experts list still returns without counts.
    }

    // Locked Decision 54: "Available now" (the earner's own switch, vacation wins) and the MEASURED
    // "Usually replies within …" bucket — ONE loader shared with the detail and the storefront.
    // `?availableNow=1` narrows the list to earners who are available right now. Composed keys, not
    // users columns, so the projector below passes them and never publishes the raw timestamp.
    try {
      const live = await loadLiveStatus(filtered.map((e: any) => String(e.id)));
      filtered = filtered.map((e: any) => ({
        ...e,
        availableNow: live.get(String(e.id))?.availableNow ?? false,
        replyTime: live.get(String(e.id))?.replyTime ?? null,
      }));
      if (req.query.availableNow === "1") filtered = filtered.filter((e: any) => e.availableNow);
    } catch (err) {
      console.error("Error attaching live status:", err);
    }

    // SECOND LAYER (ledger `2026-09-05-experts-public-projection`). `storage.getExpertsWithProfiles`
    // already projected every row; this re-applies the SAME projector — §18's "so every caller is
    // covered" placement — because the block above rebuilds each row with `...e` while attaching
    // storefront metrics, and a spread is exactly how a stripped column comes back. `toPublicExpert`
    // is idempotent, so on an already-clean row this changes nothing.
    res.json(toPublicExperts(filtered as any[]));
  });

  // Get a single expert with profile by ID (public)
  app.get("/api/experts/:id", async (req, res) => {
    const experts = await storage.getExpertsWithProfiles();
    const expert = experts.find(e => e.id === req.params.id);
    if (!expert) {
      return res.status(404).json({ message: "Expert not found" });
    }
    // B3 ruling 4: the same public-account rule the storefront applies — a seed-sourced or
    // not-approved expert is one 404 (LD 40: "no such thing" and "not shown" are the same answer).
    {
      const { isPublicExpertProfileId } = await import("./services/expert-routability");
      if (!(await isPublicExpertProfileId(req.params.id))) {
        return res.status(404).json({ message: "Expert not found" });
      }
    }
    // The ONE earner-rating rule (board task #1665), already on the row from
    // `getExpertsWithProfiles`, under the names the profile reads (same as the list route).
    (expert as any).expertRating = expert.averageRating ?? null;
    (expert as any).expertReviewCount = expert.reviewCount ?? 0;
    // Locked Decision 54 — same loader as the list route.
    const live = (await loadLiveStatus([String(expert.id)])).get(String(expert.id));
    (expert as any).availableNow = live?.availableNow ?? false;
    (expert as any).replyTime = live?.replyTime ?? null;
    // SECOND LAYER — same projector as the list route and as storage (ledger
    // `2026-09-05-experts-public-projection`). This route `res.json`d the row verbatim, so it was
    // the widest of the three: the whole `users` row plus the whole `local_expert_forms` row for
    // any id, with no session.
    res.json(toPublicExpert(expert));
  });

  // Get services offered by a specific expert (public)
  app.get("/api/experts/:id/services", async (req, res) => {
    try {
      const expertId = req.params.id;
      // F2 public read-gate: this is a public expert-profile surface — approved+active listings only.
      const services = await storage.getApprovedServicesForExpert(expertId);
      // CP-1: projected again here (idempotent) — the route never trusts storage alone (§18 placement).
      res.json(services.map((s: Record<string, any>) => toPublicListing(s)));
    } catch (err) {
      console.error("Error fetching expert services:", err);
      res.json([]);
    }
  });

  // Get reviews for a specific expert (public) — roadmap 3.5.
  // Was a stub returning []. Now returns the expert's REAL approved service
  // reviews (service_reviews.provider_id = expert id), newest first, with a
  // sanitized reviewer display name (never the full account). Only 'approved'
  // reviews surface — the same moderation gate the rating aggregate uses.
  app.get("/api/experts/:id/reviews", async (req, res) => {
    try {
      const expertId = req.params.id;
      const rows = await db
        .select({
          id: serviceReviews.id,
          rating: serviceReviews.rating,
          reviewText: serviceReviews.reviewText,
          responseText: serviceReviews.responseText,
          createdAt: serviceReviews.createdAt,
          serviceName: providerServices.serviceName,
          reviewerFirst: users.firstName,
          reviewerLast: users.lastName,
        })
        .from(serviceReviews)
        .leftJoin(providerServices, eq(serviceReviews.serviceId, providerServices.id))
        .leftJoin(users, eq(serviceReviews.travelerId, users.id))
        .where(
          and(
            eq(serviceReviews.providerId, expertId),
            eq(serviceReviews.status, "approved"),
          ),
        )
        .orderBy(desc(serviceReviews.createdAt))
        .limit(50);

      const reviews = rows.map((r) => {
        const first = (r.reviewerFirst || "").trim();
        const lastInitial = (r.reviewerLast || "").trim().charAt(0);
        const reviewerName = first
          ? (lastInitial ? `${first} ${lastInitial}.` : first)
          : "Traveler";
        return {
          id: r.id,
          rating: r.rating,
          reviewText: r.reviewText,
          responseText: r.responseText,
          createdAt: r.createdAt,
          serviceName: r.serviceName,
          reviewerName,
        };
      });
      res.json(reviews);
    } catch (err) {
      console.error("Error fetching expert reviews:", err);
      res.json([]);
    }
  });

  // GET /api/expert/neighborhoods — Return current expert's neighborhoods + locality proof
  app.get("/api/expert/neighborhoods", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const form = await storage.getLocalExpertForm(userId);
      res.json({
        neighborhoods: (form?.neighborhoods as string[]) || [],
        localityProof: form?.localityProof || "",
        // Additive (ledger 2026-08-29-neighborhood-claims): the claim picker needs the expert's
        // city to scope /api/cities/neighborhoods. Read-only here — the claims lane never writes
        // through this endpoint.
        city: form?.city || null,
      });
    } catch (err) {
      console.error("Error fetching expert neighborhoods:", err);
      res.status(500).json({ message: "Failed to fetch" });
    }
  });

  // PATCH /api/expert/neighborhoods — Save expert's neighbourhood coverage
  app.patch("/api/expert/neighborhoods", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { neighborhoods, localityProof } = req.body;
      if (!Array.isArray(neighborhoods)) {
        return res.status(400).json({ message: "neighborhoods must be an array" });
      }
      if (localityProof !== undefined && typeof localityProof !== "string") {
        return res.status(400).json({ message: "localityProof must be a string" });
      }

      // Normalise: trim whitespace, drop empty strings, deduplicate case-insensitively
      // (first occurrence wins — preserves the casing the user typed first)
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const raw of neighborhoods) {
        if (typeof raw !== "string") continue;
        // Sanitize server-side: strip HTML tags / escape dangerous characters (stored-XSS defense)
        const trimmed = sanitizeInput(raw);
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          cleaned.push(trimmed);
        }
      }

      const MAX_NEIGHBORHOODS = 20;
      if (cleaned.length > MAX_NEIGHBORHOODS) {
        return res.status(400).json({
          message: `You can add at most ${MAX_NEIGHBORHOODS} neighbourhoods. Please remove some before saving.`,
        });
      }

      await storage.updateLocalExpertFormNeighborhoods(
        userId,
        cleaned,
        sanitizeInput(localityProof ?? ""),
      );
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving expert neighborhoods:", err);
      res.status(500).json({ message: "Failed to save" });
    }
  });

  // PATCH /api/expert/profile-notes — Save expert's notes style description
  app.patch("/api/expert/profile-notes", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { notesStyle } = req.body;
      if (typeof notesStyle !== "string") {
        return res.status(400).json({ message: "notesStyle must be a string" });
      }
      // Sanitize server-side (stored-XSS defense) and reject empty/whitespace-only input
      const cleanedNotesStyle = sanitizeInput(notesStyle);
      if (!cleanedNotesStyle) {
        return res.status(400).json({ message: "notesStyle cannot be empty" });
      }
      await storage.updateLocalExpertFormNotesStyle(userId, cleanedNotesStyle);
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving expert notes style:", err);
      res.status(500).json({ message: "Failed to save" });
    }
  });

  // GET /api/expert/profile — the OWNER's read-back of exactly what PATCH below writes (EX-1).
  // The editor used to read the PUBLIC `/api/experts/:id`, which is a 404 for a pending or
  // unapproved expert, so every save looked lost: the fields were written and blanked on reload.
  // Owner from the session (§14); an explicit field list, never a spread row. No form row yet ⇒
  // the form fields are null (never invented), and the names fall back to the users row.
  app.get("/api/expert/profile", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const [me] = await db
        .select({ firstName: users.firstName, lastName: users.lastName, bio: users.bio })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!me) return res.status(404).json({ message: "Profile not found" });
      const form = await storage.getLocalExpertForm(userId);
      res.json({
        firstName: form?.firstName ?? me.firstName ?? null,
        lastName: form?.lastName ?? me.lastName ?? null,
        displayName: form?.displayName ?? null,
        headline: form?.headline ?? null,
        bio: me.bio ?? form?.bio ?? null,
        city: form?.city ?? null,
        country: form?.country ?? null,
        languages: (form?.languages as string[] | null) ?? [],
        expertNotesStyle: form?.expertNotesStyle ?? null,
        expertForm: form ? { expertType: form.expertType ?? null } : null,
      });
    } catch (err) {
      console.error("Error loading expert profile:", err);
      res.status(500).json({ message: "Failed to load profile" });
    }
  });

  // PATCH /api/expert/profile — Save the expert's public profile fields
  // (bio / headline / displayName / first+last name / city / country / languages).
  // Writes name+bio to the users row (the auth identity + public listing source)
  // and the display fields to local_expert_forms (the public detail-page source).
  app.patch("/api/expert/profile", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const body = req.body ?? {};

      const strField = (key: string, max: number): string | undefined => {
        const v = body[key];
        if (v === undefined) return undefined;
        if (typeof v !== "string") throw new Error(`${key} must be a string`);
        // Sanitize server-side: strip HTML tags / escape dangerous characters (stored-XSS defense)
        const trimmed = sanitizeInput(v.trim());
        if (trimmed.length > max) throw new Error(`${key} must be at most ${max} characters`);
        return trimmed;
      };

      let firstName: string | undefined,
        lastName: string | undefined,
        displayName: string | undefined,
        headline: string | undefined,
        bio: string | undefined,
        city: string | undefined,
        country: string | undefined;
      let languages: string[] | undefined;
      try {
        firstName = strField("firstName", 100);
        lastName = strField("lastName", 100);
        displayName = strField("displayName", 100);
        headline = strField("headline", 150);
        bio = strField("bio", 500);
        city = strField("city", 100);
        country = strField("country", 100);
        if (body.languages !== undefined) {
          if (!Array.isArray(body.languages)) throw new Error("languages must be an array");
          const seen = new Set<string>();
          languages = [];
          for (const raw of body.languages) {
            if (typeof raw !== "string") continue;
            // Sanitize server-side (stored-XSS defense)
            const trimmed = sanitizeInput(raw.trim());
            if (!trimmed || trimmed.length > 50) continue;
            const key = trimmed.toLowerCase();
            if (!seen.has(key)) {
              seen.add(key);
              languages.push(trimmed);
            }
          }
          if (languages.length > 20) throw new Error("You can list at most 20 languages");
        }
      } catch (e: any) {
        return res.status(400).json({ message: e.message });
      }

      // CMS-1 (ledger `2026-11-04-cms1-launch-screens`): profile text reaches public pages, so it is screened on
      // save with the public-record list — refused with the hits, never trimmed.
      {
        const { profileTextScreen } = await import("./services/public-record-screen");
        const screen = profileTextScreen({ bio, headline, displayName });
        if (!screen.ok) return res.status(422).json(screen.refusal);
      }

      // users row: identity + the bio the public /api/experts listing reads.
      const userUpdates: Record<string, any> = {};
      if (firstName !== undefined) userUpdates.firstName = firstName;
      if (lastName !== undefined) userUpdates.lastName = lastName;
      if (bio !== undefined) userUpdates.bio = bio;
      if (Object.keys(userUpdates).length > 0) {
        await db.update(users).set(userUpdates).where(eq(users.id, userId));
      }

      // local_expert_forms row: public detail-page display fields.
      const formUpdates: Record<string, any> = {};
      if (firstName !== undefined) formUpdates.firstName = firstName;
      if (lastName !== undefined) formUpdates.lastName = lastName;
      if (displayName !== undefined) formUpdates.displayName = displayName;
      if (headline !== undefined) formUpdates.headline = headline;
      if (bio !== undefined) formUpdates.bio = bio;
      if (city !== undefined) formUpdates.city = city;
      if (country !== undefined) formUpdates.country = country;
      if (languages !== undefined) formUpdates.languages = languages;
      if (Object.keys(formUpdates).length > 0) {
        await storage.updateLocalExpertFormProfileFields(userId, formUpdates);
      }

      res.json({ success: true });
    } catch (err) {
      console.error("Error saving expert profile:", err);
      res.status(500).json({ message: "Failed to save profile" });
    }
  });

  // PATCH /api/expert/photo — the SHARED earner profile-photo rail (intake-fixes C3).
  // Deliberately isAuthenticated-only, NOT role-gated: it writes the caller's own
  // users.profileImageUrl and nothing else, so expert AND provider profile editors both
  // reuse it (expert/profile.tsx, provider/profile.tsx). The "expert" in the path is
  // historical; do not fork a parallel provider endpoint.
  // Accepts a base64 data URL; server-side validation of type + decoded size.
  app.patch("/api/expert/photo", isAuthenticated, strictRateLimiter, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { imageData } = req.body ?? {};
      if (typeof imageData !== "string") {
        return res.status(400).json({ message: "imageData must be a base64 data URL string" });
      }
      const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB decoded
      const imageError = validateImageDataUrl(imageData, "Photo", {
        maxBytes: MAX_PHOTO_BYTES,
        allowedMimeTypes: ["image/jpeg", "image/png"],
      });
      if (imageError) return res.status(400).json({ message: imageError });
      await db.update(users).set({ profileImageUrl: imageData }).where(eq(users.id, userId));
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving expert photo:", err);
      res.status(500).json({ message: "Failed to save photo" });
    }
  });

  // Get current expert's selected services (authenticated)
  app.get("/api/expert/selected-services", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const services = await storage.getExpertSelectedServices(userId);
    res.json(services);
  });

  // Add service offering to expert's profile (authenticated)
  app.post("/api/expert/selected-services", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const { serviceOfferingId, customPrice } = req.body;
    const service = await storage.addExpertSelectedService(userId, serviceOfferingId, customPrice);
    res.json(service);
  });

  // Remove service offering from expert's profile (authenticated)
  app.delete("/api/expert/selected-services/:serviceOfferingId", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    await storage.removeExpertSelectedService(userId, req.params.serviceOfferingId);
    res.json({ success: true });
  });

  // Get current expert's specializations (authenticated)
  app.get("/api/expert/specializations", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const specializations = await storage.getExpertSpecializations(userId);
    res.json(specializations);
  });

  // Add specialization to expert's profile (authenticated)
  app.post("/api/expert/specializations", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { specialization } = req.body;
      if (typeof specialization !== "string") {
        return res.status(400).json({ message: "specialization must be a string" });
      }
      // Sanitize server-side (stored-XSS defense) and reject empty/whitespace-only input
      const cleaned = sanitizeInput(specialization);
      if (!cleaned) {
        return res.status(400).json({ message: "specialization cannot be empty" });
      }
      if (cleaned.length > 100) {
        return res.status(400).json({ message: "specialization must be 100 characters or fewer" });
      }
      const spec = await storage.addExpertSpecialization(userId, cleaned);
      res.json(spec);
    } catch (err) {
      console.error("Error adding expert specialization:", err);
      res.status(500).json({ message: "Failed to add specialization" });
    }
  });

  // Remove specialization from expert's profile (authenticated)
  app.delete("/api/expert/specializations/:specialization", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    await storage.removeExpertSpecialization(userId, req.params.specialization);
    res.json({ success: true });
  });

  // === Expert Custom Services (User-submitted offerings) ===
  
  // Get current expert's custom services (authenticated)
  app.get("/api/expert/service-listings", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const services = await storage.getProviderServiceListings(userId);
    res.json(services);
  });

  // Get single custom service by ID (authenticated - owner only)
  app.get("/api/expert/service-listings/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const service = await storage.getProviderServiceListingById(req.params.id);
    if (!service) {
      return res.status(404).json({ message: "Custom service not found" });
    }
    if (service.expertId !== userId) {
      return res.status(403).json({ message: "Not authorized to view this service" });
    }
    res.json(service);
  });

  // Create new custom service (authenticated - experts only)
  app.post("/api/expert/service-listings", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await db.select().from(users).where(eq(users.id, userId)).then(r => r[0]);
      
      // Full expert family (shared/roles.ts): the previous bare `role !== "expert"` check
      // 403'd local_expert / travel_expert / event_planner off their own listings endpoint.
      if (!user || (!isExpertRole(user.role) && !isAdminRole(user.role))) {
        return res.status(403).json({ message: "Expert access required" });
      }

      const { title, description, categoryName, existingCategoryId, price, duration, deliverables, cancellationPolicy, leadTime, imageUrl, galleryImages, experienceTypes, isActive } = req.body;
      
      if (!title || !price) {
        return res.status(400).json({ message: "Title and price are required" });
      }

      const service = await storage.createProviderServiceListing(userId, {
        title,
        description,
        categoryName,
        existingCategoryId,
        price: price.toString(),
        duration,
        deliverables,
        cancellationPolicy,
        leadTime,
        imageUrl,
        galleryImages,
        experienceTypes,
        isActive: isActive !== false,
      });
      res.status(201).json({
        ...service,
        bannedWording: listingBannedWording({
          serviceName: service.title,
          description: service.description,
        }),
      });
    } catch (err) {
      console.error("Error creating custom service:", err);
      res.status(500).json({ message: "Failed to create custom service" });
    }
  });

  // Update custom service (authenticated - owner only, draft status only)
  app.patch("/api/expert/service-listings/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceListingById(req.params.id);
      
      if (!service) {
        return res.status(404).json({ message: "Custom service not found" });
      }
      if (service.expertId !== userId) {
        return res.status(403).json({ message: "Not authorized to update this service" });
      }
      if (service.status !== "draft" && service.status !== "rejected") {
        return res.status(400).json({ message: "Can only update draft or rejected services" });
      }

      const updated = await storage.updateProviderServiceListing(req.params.id, req.body);
      res.json(
        updated
          ? {
              ...updated,
              bannedWording: listingBannedWording({
                serviceName: updated.title,
                description: updated.description,
              }),
            }
          : updated,
      );
    } catch (err) {
      console.error("Error updating custom service:", err);
      res.status(500).json({ message: "Failed to update custom service" });
    }
  });

  // Submit custom service for approval (authenticated - owner only)
  app.post("/api/expert/service-listings/:id/submit", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceListingById(req.params.id);
      
      if (!service) {
        return res.status(404).json({ message: "Custom service not found" });
      }
      if (service.expertId !== userId) {
        return res.status(403).json({ message: "Not authorized to submit this service" });
      }
      if (service.status !== "draft" && service.status !== "rejected") {
        return res.status(400).json({ message: "Can only submit draft or rejected services" });
      }
      const expertSubmitRefusal = await refuseUnapprovedListingWrite(userId, {
        draft: false,
        enteringReview: true,
        statusActive: false,
      });
      if (expertSubmitRefusal) {
        return res.status(expertSubmitRefusal.status).json(expertSubmitRefusal.body);
      }

      const submitted = await storage.submitProviderServiceListing(req.params.id);
      res.json(
        submitted
          ? {
              ...submitted,
              bannedWording: listingBannedWording({
                serviceName: submitted.title,
                description: submitted.description,
              }),
            }
          : submitted,
      );
    } catch (err) {
      console.error("Error submitting custom service:", err);
      res.status(500).json({ message: "Failed to submit custom service" });
    }
  });

  // Delete custom service (authenticated - owner only, draft/rejected status only)
  app.delete("/api/expert/service-listings/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceListingById(req.params.id);
      
      if (!service) {
        return res.status(404).json({ message: "Custom service not found" });
      }
      if (service.expertId !== userId) {
        return res.status(403).json({ message: "Not authorized to delete this service" });
      }
      if (service.status === "approved") {
        return res.status(400).json({ message: "Cannot delete approved services. Deactivate instead." });
      }
      // Gap #18 (Gate G5): same booking guard as the provider delete rail — one assessment,
      // both rails. A non-approved listing can still carry booking rows (e.g. approved once,
      // then edited back into review), and the CASCADE would take them with it.
      const refusal = await assessServiceDeletion([req.params.id], (service as any).serviceName ?? (service as any).name);
      if (refusal) return res.status(409).json(refusal);

      await storage.deleteProviderServiceListing(req.params.id);
      res.json({ success: true });
    } catch (err) {
      // Migration 151 RESTRICT: honest 409 when the service sits inside a bundle
      // (a since-rejected component still occupies its bundle_components row).
      if (await respondIfServiceInBundle(err, req.params.id, res)) return;
      console.error("Error deleting custom service:", err);
      res.status(500).json({ message: "Failed to delete custom service" });
    }
  });

  // === Expert-template marketplace — CONSUMER SURFACE RETIRED ===
  // Ledger 2026-09-03-expert-templates-consumer-sunset completes the Jul 27 2026 SELLER-side
  // sunset (archive §10): the `expert_templates` lane is closed in favour of the single
  // `ready_made_trips` store lane. The gate the July ruling set — PROD purchase counts — was
  // read on 2026-09-03: nothing was ever bought or sold through this product. Retired here:
  // the public feed + detail read, POST /api/expert-templates/:id/purchase and its
  // /purchase/confirm, GET /api/my-purchased-templates, the template review read/write, the
  // owner console (GET/PATCH/DELETE /api/expert/templates, /:id/submit, /api/expert/template-sales)
  // and the admin approval queue (/api/admin/expert-templates/pending|approve|reject).
  // NOT retired: the `expert_templates`, `template_purchases` and `template_reviews` TABLES and
  // their `server/storage.ts` accessors — historical rows are kept, no migration lands.
  // NOTE: `/api/admin/expert-templates` and `/api/admin/expert-templates/:id/roles` in
  // server/routes/admin.routes.ts are a NAME COLLISION — they read `expert_service_offerings`
  // (the read-only onboarding catalog), not this lane, and are deliberately untouched.

  // NOTE (task retirement, Aug 2026): the legacy GET /api/expert/earnings endpoint was removed.
  // It built pseudo-transactions from service_bookings (refunded bookings still appeared as earned,
  // grossBookingTotal included refunds, revenueShareRate was a meaningless derived ratio, and
  // lastPayout reported pending payout requests as paid). The live UI and tests use the
  // ledger-backed GET /api/expert/earnings/details (server/routes/experts.routes.ts).

  // === Income Streams & Revenue Splits ===
  
  // Expert Tips - Create a tip for an expert
  // GATED 501 (W0.4): the tip PAYMENT leg does not exist. This handler used to call
  // storage.createExpertTip directly, which writes a real expert_earnings ledger row
  // (held → releasable → payable via the payout rail) plus platform_revenue — from a
  // client-sent amount, with NO Stripe charge anywhere. Any authenticated session could
  // mint payable earnings for free. Re-enable ONLY behind a real two-step payment flow
  // (PaymentIntent create → server-verified confirm → THEN createExpertTip), mirroring
  // the coordination-fee /pay + /pay/confirm pattern (§7/§14/§15). createExpertTip
  // itself is kept in storage — it is the correct post-payment leg.
  app.post("/api/expert/:expertId/tip", isAuthenticated, async (_req, res) => {
    res.status(501).json({
      message: "Tipping is not available yet — tip payment processing has not launched.",
    });
  });

  // Get tips received by expert
  app.get("/api/expert/tips", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const result = await storage.getTipsForExpert(userId);
      res.json(result);
    } catch (err) {
      console.error("Error fetching tips:", err);
      res.status(500).json({ message: "Failed to fetch tips" });
    }
  });

  // Expert Referrals - Get referral code and stats
  app.get("/api/expert/referrals", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const referrals = await storage.getExpertReferrals(userId);
      
      // Get the expert's referral code from their profile
      const expertProfile = await storage.getLocalExpertForm(userId);
      const referralCode = expertProfile?.referralCode || `REF-${userId.substring(0, 8).toUpperCase()}`;
      
      const stats = {
        totalReferrals: referrals.length,
        pendingReferrals: referrals.filter(r => r.status === 'pending').length,
        qualifiedReferrals: referrals.filter(r => r.status === 'qualified' || r.status === 'paid').length,
        totalEarned: referrals.filter(r => r.status === 'paid').reduce((sum, r) => sum + parseFloat(r.bonusAmount || '0'), 0),
      };

      res.json({ referralCode, referrals, stats });
    } catch (err) {
      console.error("Error fetching referrals:", err);
      res.status(500).json({ message: "Failed to fetch referrals" });
    }
  });

  // Affiliate earnings for expert
  app.get("/api/expert/affiliate-earnings", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const earnings = await storage.getAffiliateEarnings(userId);
      const summary = await storage.getAffiliateEarningsSummary(userId);
      res.json({ earnings, summary });
    } catch (err) {
      console.error("Error fetching affiliate earnings:", err);
      res.status(500).json({ message: "Failed to fetch affiliate earnings" });
    }
  });

  // Comprehensive Revenue Optimization endpoint
  app.get("/api/expert/revenue-optimization", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      // Get all earnings data
      const [
        earningsData,
        templateSales,
        templates,
        tips,
        affiliateEarnings,
        referrals,
        services,
        bookings,
        revenueSplits
      ] = await Promise.all([
        storage.getExpertEarningsSummary(userId),
        storage.getTemplatePurchases({ expertId: userId }),
        storage.getExpertTemplates({ expertId: userId }),
        storage.getTipsForExpert(userId),
        storage.getAffiliateEarningsSummary(userId),
        storage.getExpertReferrals(userId),
        storage.getProviderServices(userId),
        // Fixed (was Task #1037): pass the proper filter object — the old call passed a
        // bare userId string where {providerId?,travelerId?,status?} is expected, which
        // matched nothing and zeroed the service-revenue figures on this page.
        storage.getServiceBookings({ providerId: userId }),
        storage.getRevenueSplits()
      ]);

      // Get revenue split configurations
      const affiliateSplit = revenueSplits.find((s) => s.type === 'affiliate_commission');
      const tipSplit = revenueSplits.find((s) => s.type === 'tip');
      const serviceSplit = revenueSplits.find((s) => s.type === 'service_booking');
      const templateSplit = revenueSplits.find((s) => s.type === 'template_sale');

      // Expert share fractions for this DISPLAY breakdown: the revenue_splits row wins
      // when present; a missing row band-backs to fee_bands `expert_standard` via
      // resolveExpertSharePct (Task #1036 / ruling 32 — no hardcoded '75' fallback).
      const [serviceExpertPct, templateExpertPct] = await Promise.all([
        resolveExpertSharePct(serviceSplit),
        resolveExpertSharePct(templateSplit),
      ]);
      
      // Calculate real earnings breakdown - using expert's share after platform fees
      const publishedTemplates = templates.filter((t) => t.isPublished);
      const templateGrossRevenue = templateSales.reduce((sum: number, s) => sum + parseFloat(s.price || '0'), 0);
      const templateExpertRevenue = templateSales.reduce((sum: number, s) => sum + parseFloat(s.expertEarnings || '0'), 0);
      
      // Calculate service booking revenue - apply expert's share
      const completedBookings = bookings.filter((b: any) => b.status === 'completed');
      const serviceGrossRevenue = completedBookings.reduce((sum: number, b: any) => sum + parseFloat(b.amount || '0'), 0);
      const serviceExpertRevenue = serviceGrossRevenue * serviceExpertPct; // Expert's share after platform fee

      // Calculate income streams with real data - using expert's share
      const incomeStreams = {
        serviceBookings: {
          name: "Service Bookings",
          description: "Direct consulting, planning, and concierge services",
          revenue: serviceExpertRevenue, // Expert's share after platform fee
          grossRevenue: serviceGrossRevenue,
          bookings: completedBookings.length,
          split: {
            expert: parseFloat(serviceSplit?.expertPercentage || '85'),
            platform: parseFloat(serviceSplit?.platformPercentage || '15'),
            provider: 0
          },
          status: services.length > 0 ? "active" : "setup"
        },
        templateSales: {
          name: "Itinerary Templates",
          description: "Pre-built itineraries sold on the marketplace",
          revenue: templateExpertRevenue, // Expert's share after platform fee
          grossRevenue: templateGrossRevenue,
          sales: templateSales.length,
          publishedCount: publishedTemplates.length,
          split: {
            expert: parseFloat(templateSplit?.expertPercentage || '80'),
            platform: parseFloat(templateSplit?.platformPercentage || '20'),
            provider: 0
          },
          status: publishedTemplates.length > 0 ? "active" : "setup"
        },
        affiliateCommissions: {
          name: "Affiliate Commissions",
          description: "Earnings from client bookings via your links",
          revenue: affiliateEarnings.total,
          pending: affiliateEarnings.pending,
          confirmed: affiliateEarnings.confirmed,
          split: {
            expert: parseFloat(affiliateSplit?.expertPercentage || '60'),
            platform: parseFloat(affiliateSplit?.platformPercentage || '20'),
            provider: parseFloat(affiliateSplit?.providerPercentage || '20')
          },
          status: affiliateEarnings.total > 0 ? "active" : "available"
        },
        tips: {
          name: "Tips",
          description: "Gratuity from satisfied travelers",
          revenue: tips.totalAmount,
          count: tips.tips.length,
          split: {
            expert: parseFloat(tipSplit?.expertPercentage || '95'),
            platform: parseFloat(tipSplit?.platformPercentage || '5'),
            provider: 0
          },
          status: tips.tips.length > 0 ? "active" : "available"
        },
        referralBonuses: {
          name: "Referral Bonuses",
          description: "Earn $50 for each qualified expert referral",
          revenue: referrals.filter((r) => r.status === 'paid').reduce((sum: number, r) => sum + parseFloat(r.bonusAmount || '0'), 0),
          referrals: referrals.length,
          qualified: referrals.filter((r) => r.status === 'qualified' || r.status === 'paid').length,
          split: {
            expert: 100,
            platform: 0,
            provider: 0
          },
          status: referrals.length > 0 ? "active" : "available"
        }
      };

      // Total earnings
      const totalRevenue = 
        incomeStreams.serviceBookings.revenue +
        incomeStreams.templateSales.revenue +
        incomeStreams.affiliateCommissions.revenue +
        incomeStreams.tips.revenue +
        incomeStreams.referralBonuses.revenue;

      // Calculate earnings projection based on actual trends (using expert's share)
      const monthlyBookings = completedBookings.length;
      const avgBookingValue = monthlyBookings > 0 ? serviceExpertRevenue / monthlyBookings : 0;
      
      const projections = {
        currentMonthly: totalRevenue,
        projectedGrowth: Math.round(totalRevenue * 1.15), // 15% growth target
        potentialMax: Math.round(totalRevenue * 1.5), // With all optimizations
        avgBookingValue,
        monthlyBookings
      };

      // Generate AI-powered insights based on actual data
      const insights = [];
      
      if (incomeStreams.templateSales.status === 'setup') {
        insights.push({
          type: 'opportunity',
          title: 'Create Your First Template',
          description: 'Publish itinerary templates to earn passive income while you sleep.',
          impact: 'Avg template earns $50-200/month',
          priority: 'high'
        });
      }
      
      if (incomeStreams.affiliateCommissions.status === 'available') {
        insights.push({
          type: 'opportunity',
          title: 'Enable Affiliate Links',
          description: 'Earn commissions when your clients book hotels and activities.',
          impact: `You keep ${affiliateSplit?.expertPercentage || 60}% of each commission`,
          priority: 'high'
        });
      }
      
      if (services.length === 0) {
        insights.push({
          type: 'urgent',
          title: 'Create Your First Service',
          description: 'Set up your consulting or planning services to start earning.',
          impact: 'Unlock your primary income stream',
          priority: 'high'
        });
      }

      res.json({
        summary: {
          totalRevenue,
          availableBalance: earningsData.available,
          pendingBalance: earningsData.pending,
          paidOut: earningsData.paidOut
        },
        incomeStreams,
        projections,
        revenueSplits: {
          serviceBooking: serviceSplit,
          templateSale: templateSplit,
          affiliateCommission: affiliateSplit,
          tip: tipSplit
        },
        insights
      });
    } catch (err) {
      console.error("Error fetching revenue optimization data:", err);
      res.status(500).json({ message: "Failed to fetch revenue optimization data" });
    }
  });

  // === Destination Calendar (Public travel guide) ===
  
  // Public provider verification status (for the service-detail page badge).
  //
  // ONE implementation, TWO callers (CLAUDE.md §18 rule 1). The DTO carries no user id of its own
  // — it never did — but it was only reachable by NAMING the owner's `users.id`, which is what
  // forced `service.userId` onto the public `GET /api/services/:id` payload. Locked Decision 40
  // lane 2 removed that field, so the address moved to the thing the traveler is actually looking
  // at: the LISTING. See the two route registrations below.
  //
  // A6: `handle` and `role` let the service-detail page choose the role-specific canonical
  // storefront path — additive, null when the user is absent.
  // Ledger 90 (FP-5, I3): `displayName` is additive here. The service-detail page's "Contact
  // Provider" CTA needs the owner's display name to render the recipient card — `/api/experts/:id`
  // resolves EXPERT-FAMILY roles only, so a `service_provider` owner 404s there. Derived exactly
  // as storefront.routes.ts derives `earner.name`, so the two surfaces name the same person the
  // same way. Nothing private is added: this name is already public on the storefront and every
  // listing card.
  //
  // Fail closed: an unreadable verification profile reports as UNVERIFIED (never as verified, and
  // never as a 500 that would blank the whole page).
  const PUBLIC_VERIFICATION_UNKNOWN = {
    identityVerified: false,
    businessVerified: false,
    handle: null as string | null,
    role: null as string | null,
    displayName: null as string | null,
  };
  async function loadPublicVerification(ownerUserId: string) {
    const form = await storage.getServiceProviderForm(ownerUserId);
    const [userRow] = await db.select({
      handle: users.handle,
      role: users.role,
      firstName: users.firstName,
      lastName: users.lastName,
    })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .limit(1);
    const handle = userRow?.handle ?? null;
    const role = userRow?.role ?? null;
    const displayName = userRow
      ? ([userRow.firstName, userRow.lastName].filter(Boolean).join(" ") || null)
      : null;
    if (!form) return { identityVerified: false, businessVerified: false, handle, role, displayName };
    return {
      identityVerified: form.identityVerificationStatus === "verified",
      businessVerified: isBusinessVerificationStatus(form.businessVerificationStatus),
      handle,
      role,
      displayName,
    };
  }

  // CANONICAL (LD 40 lane 2): the LISTING is the address, and the server resolves its owner. Same
  // F2 read-gate the public detail read applies — an unapproved or paused listing tells a caller
  // nothing about its owner, and a listing that does not resolve is ONE 404 (never a 403), so this
  // route cannot be used to probe which listings exist (the same posture
  // `POST /api/conversations/start` takes for its three address kinds).
  app.get("/api/services/:id/provider-verification", async (req, res) => {
    try {
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.status !== "active" || service.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Service not found" });
      }
      return res.json(await loadPublicVerification(service.userId));
    } catch {
      return res.json(PUBLIC_VERIFICATION_UNKNOWN);
    }
  });

  // DEPRECATED — user-id-addressed. Removed one release after lane 2; its one shipped consumer
  // (`client/src/pages/service-detail.tsx`) moved to the service-addressed route above, and no
  // public payload carries a `users.id` to feed it any more. Kept only so a cached SPA bundle
  // mid-deploy does not lose the badge. Do NOT add a new consumer.
  app.get("/api/providers/:userId/public-verification", async (req, res) => {
    try {
      res.json(await loadPublicVerification(req.params.userId));
    } catch {
      res.json(PUBLIC_VERIFICATION_UNKNOWN);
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

  // GET /api/expert/offering-types — returns active expert offering type rows (5-tier catalog)
  // Public (no auth required) so the /earn page and unauthenticated service form can load it.
  app.get("/api/expert/offering-types", async (req, res) => {
    try {
      const rows = await storage.getActiveExpertOfferingTypes();
      res.json(rows);
    } catch (err) {
      console.error("Failed to fetch expert offering types:", err);
      res.status(500).json({ message: "Failed to fetch offering types" });
    }
  });

  // Get expert's services by status
  app.get("/api/expert/services", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const status = req.query.status as string | undefined;
    const services = await storage.getProviderServicesByStatus(userId, status);
    res.json(services);
  });

  // Toggle service status (pause/activate)
  app.patch("/api/expert/services/:id/status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      const { status } = req.body;
      if (!["active", "paused", "draft"].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }
      // F2 publish-verification gate (QA_PUNCH_LIST.md P0 — this was the owner's-own-toggle
      // door the original gate placement missed): re-lives an already-approved listing, so
      // it must pass the same predicate as first publish before landing 'active'. userId
      // here is the owner (already ownership-checked above), same actor the gate expects.
      if (status === "active") {
        const gateResult = await checkPublishVerificationGate(userId);
        if (gateResult) {
          return res.status(gateResult.status).json(gateResult.body);
        }
      }
      // SS-5a ATTESTATION PUBLISH GATE (ruling 69 disposition 3) — the third choke point, same
      // transition rule. This toggle carries no listing fields at all, so the shape is read
      // wholly from the live row, and this door has no inline-affirm path: the provider confirms
      // in the wizard (where the card is) and toggles afterwards.
      if (status === "active" && service.status !== "active") {
        const attestGate = await checkAttestationPublishGate({
          serviceId: req.params.id,
          shape: await resolveAttestationShape({ serviceId: req.params.id }),
        });
        if (attestGate) {
          return res.status(attestGate.status).json(attestGate.body);
        }
      }
      const updated = await storage.toggleServiceStatus(req.params.id, status);
      res.json(updated);
    } catch (err) {
      res.status(500).json({ message: "Failed to update status" });
    }
  });

  // Duplicate a service
  app.post("/api/expert/services/:id/duplicate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      // CN-1h: a concierge copy is admitted before the row exists. Any other type is unchanged.
      const conciergeAdmission = await admitDuplicatedConciergeListing({
        userId,
        serviceId: service.id,
        serviceType: service.serviceType,
        pricingUnit: service.pricingUnit,
      });
      if (!conciergeAdmission.ok) {
        return res.status(conciergeAdmission.status).json(conciergeAdmission.body);
      }
      const duplicated = await storage.duplicateService(req.params.id, userId);
      if (duplicated && conciergeAdmission.tasks !== null) {
        await commitConciergeTasks(duplicated.id, conciergeAdmission.tasks);
      }
      // NEW-2 (V3): the raw .returning() row leaks revenueShareRate (§18 read-side) — same
      // projection as the POST/PATCH create paths.
      res.status(201).json(duplicated ? omitFields(duplicated, ["revenueShareRate"] as const) : duplicated);
    } catch (err) {
      // T3-1: this catch previously swallowed the error with no log at all.
      console.error("Error duplicating service (expert route):", err);
      res.status(500).json({ message: "Failed to duplicate service" });
    }
  });

  // Provider-namespaced duplicate (same logic + ownership gate as the expert path). Both roles'
  // services live in provider_services; duplicateService resets the copy to approval 'submitted'
  // and status 'draft' (F2 — a copy of an approved listing is never born-approved).
  app.post("/api/provider/services/:id/duplicate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const service = await storage.getProviderServiceById(req.params.id);
      if (!service || service.userId !== userId) {
        return res.status(404).json({ message: "Service not found or not owned by you" });
      }
      // CN-1h: same admission as the expert duplicate above, before the row exists.
      const conciergeAdmission = await admitDuplicatedConciergeListing({
        userId,
        serviceId: service.id,
        serviceType: service.serviceType,
        pricingUnit: service.pricingUnit,
      });
      if (!conciergeAdmission.ok) {
        return res.status(conciergeAdmission.status).json(conciergeAdmission.body);
      }
      const duplicated = await storage.duplicateService(req.params.id, userId);
      if (duplicated && conciergeAdmission.tasks !== null) {
        await commitConciergeTasks(duplicated.id, conciergeAdmission.tasks);
      }
      // NEW-2 (V3): same §18 read-side projection as the expert duplicate above.
      res.status(201).json(duplicated ? omitFields(duplicated, ["revenueShareRate"] as const) : duplicated);
    } catch (err) {
      // T3-1: this catch previously swallowed the error with no log at all — the always-500
      // trackingNumber collision was invisible in server logs. Log it now.
      console.error("Error duplicating service (provider route):", err);
      res.status(500).json({ message: "Failed to duplicate service" });
    }
  });

  app.post("/api/expert/services/from-template/:templateId", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const templateId = req.params.templateId;

      // expert_service_offerings is the primary catalog; service_templates is legacy fallback
      let serviceName: string;
      let description: string | undefined;
      let price: string;
      let serviceType: string | undefined;
      let deliveryMethod: string | undefined;
      let deliveryTimeframe: string | undefined;
      let requirements: string | undefined;
      let whatIncluded: string | undefined;

      const esoRow = await db.select().from(expertServiceOfferings)
        .where(eq(expertServiceOfferings.id, templateId)).then(r => r[0]);

      if (esoRow) {
        // Primary: expert_service_offerings
        serviceName     = esoRow.name;
        description     = esoRow.description ?? undefined;
        price           = esoRow.price;
      } else {
        // Fallback: service_templates (legacy / admin-created)
        const stRow = await storage.getServiceTemplate(templateId);
        if (!stRow) {
          return res.status(404).json({ message: "Template not found" });
        }
        serviceName     = stRow.title;
        description     = stRow.description ?? undefined;
        price           = stRow.suggestedPrice ?? "0";
        serviceType     = stRow.serviceType ?? undefined;
        deliveryMethod  = stRow.deliveryMethod ?? undefined;
        deliveryTimeframe = stRow.deliveryTimeframe ?? undefined;
        requirements    = stRow.requirements as string | undefined;
        whatIncluded    = stRow.whatIncluded as string | undefined;
      }

      const serviceData = {
        userId,
        serviceName,
        description,
        categoryId: null,
        price: price || "0",
        serviceType,
        deliveryMethod,
        deliveryTimeframe,
        requirements,
        whatIncluded,
        status: "draft",
        // Creation provenance (2026-08-23): a template-seeded listing is now distinguishable, and
        // the template id it came from is retained (the audit's "create-from-template drops the link").
        createdVia: "template",
        sourceRef: templateId,
      };

      // CN-1h: a concierge template is admitted before the row exists. Any other type is unchanged.
      const conciergeAdmission = await admitFromTemplateConciergeListing({
        userId,
        serviceType,
        body: req.body,
      });
      if (!conciergeAdmission.ok) {
        return res.status(conciergeAdmission.status).json(conciergeAdmission.body);
      }

      const service = await storage.createProviderService(serviceData as any);
      if (conciergeAdmission.tasks !== null) {
        await commitConciergeTasks(service.id, conciergeAdmission.tasks);
      }
      res.status(201).json(service);
    } catch (err) {
      console.error("Error creating service from template:", err);
      res.status(500).json({ message: "Failed to create service from template" });
    }
  });

  // === Service Bookings Routes ===
  
  // Get bookings for provider (their services)
  // NOTE: User data is sanitized - experts cannot see full traveler info (email, phone, etc.)
  app.get("/api/expert/bookings", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // DB role (CLAUDE.md §2): this value picks sanitizeBookingForExpert's canSeeFull branch,
    // i.e. whether the Stripe payment-intent columns are stripped. Resolved ONCE per request
    // and passed into the map below — never looked up inside the loop.
    const userRole = (await getDbRole(req)) ?? 'expert';
    const status = req.query.status as string | undefined;
    const bookings = await storage.getServiceBookings({ providerId: userId, status });
    
    // Enrich with traveler info (sanitized for privacy)
    const enrichedBookings = await Promise.all(bookings.map(async (booking) => {
      const traveler = await storage.getUser(booking.travelerId);
      const sanitizedTraveler = traveler ? sanitizeUserForRole(traveler, userRole, false) : null;
      const sellerDeclaration = describeCompletionDeclaration(booking, declaredCompletionWindowDays());
      // CN-1e-UI-s (ledger `2026-11-02-cn1e-ui-server-reads`): the listing this booking is for, so the console can
      // tell a concierge hire apart. Three fields only; null when the booking names no listing (transport).
      const listing = booking.serviceId ? await storage.getProviderServiceById(booking.serviceId) : null;
      return {
        ...sanitizeBookingForExpert(booking, userRole, userId),
        service: listing ? { id: listing.id, serviceName: listing.serviceName, serviceType: listing.serviceType ?? null } : null,
        // LD 47 read exposure (ledger `2026-09-17-surfaces-acceptance-completion`): the SELLER's
        // console must say "you declared this on <date>; the traveler's window closes <date>", and
        // that date is the SERVER's derivation — a console that added N days itself would be a
        // second authority the day `declaredCompletionWindowDays()` moves. §13: OMITTED on every
        // row that was never declared or has already completed, never `declared: false`.
        ...(sellerDeclaration ? { completionDeclaration: sellerDeclaration } : {}),
        traveler: sanitizedTraveler ? {
          ...sanitizedTraveler,
          displayName: getDisplayName(traveler.firstName, traveler.lastName)
        } : null
      };
    }));
    
    res.json(enrichedBookings);
  });

  // Get bookings for traveler (services they booked)
  // Provider bookings (for calendar)
  // NOTE: User data is sanitized - providers cannot see full traveler info
  app.get("/api/provider/bookings", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // DB role (CLAUDE.md §2) — same redaction decision as /api/expert/bookings above.
    const userRole = (await getDbRole(req)) ?? 'provider';
    const status = req.query.status as string | undefined;
    const bookings = await storage.getServiceBookings({ providerId: userId, status });
    
    // Enrich with service details and sanitized traveler info
    const enrichedBookings = await Promise.all(bookings.map(async (booking) => {
      const service = await storage.getProviderServiceById(booking.serviceId);
      const traveler = await storage.getUser(booking.travelerId);
      const sanitizedTraveler = traveler ? sanitizeUserForRole(traveler, userRole, false) : null;
      const sellerDeclaration = describeCompletionDeclaration(booking, declaredCompletionWindowDays());
      // Row 292a: the payout block is on this provider list only. Omitted entirely when
      // it cannot be shown (no null, no zeros standing in for an unresolved setting).
      const payout = await resolvePayoutBlock(booking, { categoryId: service?.categoryId ?? null });
      return {
        ...sanitizeBookingForExpert(booking, userRole, userId),
        // LD 47 read exposure — same derivation, same reason as /api/expert/bookings above.
        ...(sellerDeclaration ? { completionDeclaration: sellerDeclaration } : {}),
        ...(payout.kind === "block" ? { payoutBlock: payout.block } : {}),
        service,
        traveler: sanitizedTraveler ? {
          ...sanitizedTraveler,
          displayName: getDisplayName(traveler.firstName, traveler.lastName)
        } : null
      };
    }));
    
    res.json(enrichedBookings);
  });

  // L12 (ledger 2026-09-07-bookings-by-plan), brief §11.2 finding F10: the row used to ship as the
  // bare `service_bookings` record, so My Bookings could name no service, no provider and no plan.
  // Each row now carries three PROJECTED references — see server/utils/booking-read-scope.ts for
  // why they are allowlists checked against the drizzle tables and not object literals.
  //
  // §14: the owner is the SESSION user; `travelerId: userId` scopes the whole list, and the trip
  // lookup below re-checks `trip.userId` rather than trusting the booking's FK.
  //
  // BALANCE: nothing here re-derives who may pay one. Every row in this list is the session user's
  // OWN booking, so `canPayBalance`'s owner branch (server/services/balance-payer.service.ts) holds
  // by construction; the surface only NOTES an outstanding balance off the row's own
  // `balanceAmount`/`balancePaid` columns and links to the slip, and
  // `POST /api/bookings/:id/pay-balance` remains the sole authority on the payment itself
  // (§18 rule 1 — no second copy of that predicate, §14/§15 untouched by this lane).
  app.get("/api/my-bookings", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const status = req.query.status as string | undefined;
    const bookings = await storage.getServiceBookings({ travelerId: userId, status });

    // One lookup per distinct id, not per booking row — several bookings commonly share a plan or
    // a provider. A row that is absent stays absent: §13, the projector maps it to `null` and the
    // client says the fact is unavailable rather than inventing a name.
    const serviceCache = new Map<string, any>();
    const providerCache = new Map<string, any>();
    const tripCache = new Map<string, any>();
    const loadOnce = async <T,>(cache: Map<string, T>, id: string | null | undefined, load: () => Promise<T>) => {
      if (!id) return null;
      if (!cache.has(id)) cache.set(id, (await load()) as T);
      return cache.get(id) ?? null;
    };

    // R163 (ledger `2026-09-27-dashboard-refund-reads-refunded`): which rows a Stripe-dashboard
    // refund covered IN FULL, by the ONE refund reconciliation rule. Read once for the page; a row
    // carries `refundedOutOfBand: true` only then (§13), and its `status` is left as the row holds it.
    const refundedOutOfBand = await outOfBandFullyRefundedBookingIds(bookings.map((b) => b.id));
    // R163 amendment: what went back, stated by the server from the booking's own refund record or
    // the cumulative #1288 stamp (never computed by the client). OMITTED when there is no refund.
    const refundSummaries = await refundSummariesFor(bookings as any);

    const enrichedBookings = await Promise.all(bookings.map(async (booking) => {
      const [reviews, serviceRow, providerRow, tripRow] = await Promise.all([
        storage.getReviewsByBookingId(booking.id),
        loadOnce(serviceCache, booking.serviceId, () => storage.getProviderServiceById(booking.serviceId!)),
        loadOnce(providerCache, booking.providerId, () => storage.getUser(booking.providerId!)),
        loadOnce(tripCache, booking.tripId, () => storage.getTrip(booking.tripId!)),
      ]);
      // §14 read clause: a plan is named on this response only when it is the SESSION USER'S OWN
      // plan. A booking whose trip belongs to someone else groups as unlinked rather than
      // publishing that plan's destination and dates.
      const ownTrip = tripRow && (tripRow as any).userId === userId ? tripRow : null;
      // Ledger `2026-09-17-surfaces-acceptance-completion` (LD 46 / LD 47 surfaces): My Bookings is
      // where the traveler accepts, asks for a revision and reads a declared window, so the row
      // must carry the SERVER's own answers — the acceptance mode, the delivery instant, the
      // DERIVED acceptance deadline, the live revision allowance and rows, and the declared
      // window's dispute-by date. Every one of them comes from the SAME derivation the
      // single-booking GET uses; nothing is recomputed here and no client restates a window length.
      //
      // §13: `describeAcceptance` answers `null` for a booking whose listing takes no acceptance at
      // all, and `describeCompletionDeclaration` answers `null` for one never declared or already
      // completed. Both keys are then OMITTED ENTIRELY — never `accepted: false`, never
      // `declared: false`, never a zero.
      const acceptance = await describeAcceptance(booking.id);
      const completionDeclaration = describeCompletionDeclaration(booking, declaredCompletionWindowDays());
      const receipt = bookingReceiptFromRow(booking);
      return {
        ...booking,
        ...(receipt.amountCharged ? { amountCharged: receipt.amountCharged } : {}),
        // #533: a service booking's reference is its `tracking_number`, minted at birth — the
        // same value `POST /api/bookings/bulk-status` already answers as `confirmationCode`. My
        // Bookings read a `confirmationCode` field this row never had, so every confirmed booking
        // said "Confirmation code not yet available". NULL only on a row that has none (§13).
        confirmationCode: (booking as any).confirmationCode ?? booking.trackingNumber ?? null,
        ...(refundedOutOfBand.has(booking.id) ? { refundedOutOfBand: true as const } : {}),
        ...(refundSummaries.has(booking.id) ? { refundSummary: refundSummaries.get(booking.id) } : {}),
        hasReview: reviews.length > 0,
        service: toBookingService(serviceRow),
        provider: toBookingProvider(providerRow),
        trip: toBookingTrip(ownTrip),
        ...(acceptance ? { acceptance } : {}),
        ...(completionDeclaration ? { completionDeclaration } : {}),
      };
    }));

    res.json(enrichedBookings);
  });

  app.get("/api/service-bookings", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const status = req.query.status as string | undefined;
      const bookings = await storage.getServiceBookings({ travelerId: userId, status });
      const enrichedBookings = await Promise.all(bookings.map(async (booking) => {
        const rawService = await storage.getProviderServiceById(booking.serviceId);
        const provider = await storage.getUser(booking.providerId);
        // D3 leak-prevention: this is the traveler's OWN booking, but the booking can exist
        // in a pre-payment claim state (§15b) before it is ever confirmed — serviceFile is
        // the product itself and must never ride a general read. The one sanctioned reveal
        // is GET /api/service-bookings/:id/deliverable, gated on a CONFIRMED booking.
        //
        // S9 (ledger row 102): joinLink is the same shape of sensitive field, but handled here
        // as a CONDITIONAL INCLUDE rather than a blanket strip — this IS the traveler's own
        // confirmed-booking read (riding an existing read, per the ballot's REC, rather than a
        // new endpoint), so each row carries its own reveal decision. The gate mirrors
        // GET /api/service-bookings/:id/deliverable EXACTLY: booking.travelerId === session
        // user (this whole list is already scoped to travelerId=userId above), booking.status
        // === 'confirmed' (never 'payment_pending', §15b), and the service's deliveryMethod is
        // a scheduled remote session (SESSION_END_METHODS — call/video). A PENDING advisor has
        // no read path onto this endpoint at all (it is travelerId-scoped, not advisor-scoped),
        // so no separate advisor exclusion is needed here.
        const revealJoinLink =
          !!rawService &&
          booking.status === "confirmed" &&
          SESSION_END_METHODS.has(rawService.deliveryMethod ?? "");
        let service = rawService ? omitFields(rawService, ["serviceFile", "joinLink"] as const) : rawService;
        // S8/G2 (docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger row 102): the property/room exact
        // pin is a §15b-gated reveal too — a payment_pending (or any non-confirmed) claim on a
        // property must NOT expose the exact coordinates just because it's the traveler's own
        // booking. Mirrors the /deliverable gate's status check. Once confirmed, the row is left
        // exactly as-is (the exact pin, honestly).
        if (service && booking.status !== "confirmed") {
          service = applyPropertyLocationPrivacy(service as any) as typeof service;
        }
        return {
          ...booking,
          service: service && revealJoinLink ? { ...service, joinLink: rawService!.joinLink ?? null } : service,
          // §14's third instance (ledger `2026-09-05-experts-public-projection`, applied here by
          // `2026-09-08-recorded-cleanups`): the provider object was HAND-COMPOSED, and one of the
          // four keys it named — `profileImage` — is NOT a `users` column at all (the column is
          // `profileImageUrl`), so it shipped as `undefined` for this route's whole life. That is
          // exactly what a hand-copied literal buys: nothing checks it. It now goes through the
          // SHARED projector (§18 rule 1), whose allowlist is verified against the drizzle table at
          // module load, so a non-column throws on boot instead of shipping an always-absent key.
          // Two consequences, both deliberate: the real avatar column is published (this route had
          // never managed to), and `users.id` is NOT (Locked Decision 40 — an id is internal; the
          // one client reader of this list uses it only for the service's join link, and My
          // Bookings already renders providers from `GET /api/my-bookings`, the same projector).
          // §13: a booking whose provider account is gone stays `null`, never an empty object.
          provider: toBookingProvider(provider),
        };
      }));
      res.json(enrichedBookings);
    } catch (err) {
      console.error("Service bookings error:", err);
      res.status(500).json({ message: "Failed to fetch service bookings" });
    }
  });

  // R4 (docs/DECISIONS.md ruling 58; QA_PUNCH_LIST.md P1): `objstore:<key>` is the by-construction
  // discriminator (the ruling-56/§15b pattern) between a platform-managed upload — proxied,
  // revocable — and a legacy pasted URL — link delivery, unrevokable — sharing the SAME
  // provider_services.serviceFile column. No new column, no enum change (publish-trap avoidance).
  const DELIVERABLE_OBJSTORE_PREFIX = "objstore:";
  const DELIVERABLE_MAX_BYTES = 20 * 1024 * 1024; // 20MB
  const PDF_MAGIC = Buffer.from("%PDF-");

  // R4 upload intake — owner-gated (same session/ownership check as the rest of
  // POST/PATCH /api/provider/services; serviceFile is not a privileged §14/§18/§19 field, so no
  // allowlist/omit is needed here either). No multipart plumbing exists anywhere in this codebase
  // (no multer/busboy/formidable) — `express.raw()` reads the whole PDF into one Buffer, scoped to
  // THIS route only so the global express.json() body parser (server/index.ts) is untouched for
  // every other route.
  app.post(
    "/api/provider/services/:id/deliverable-file",
    isAuthenticated,
    express.raw({ type: ["application/pdf", "application/octet-stream"], limit: "20mb" }) as RequestHandler,
    async (req, res) => {
      try {
        const userId = getUserId(req)!;
        const service = await storage.getProviderServiceById(req.params.id);
        if (!service || service.userId !== userId) {
          return res.status(404).json({ message: "Service not found or not owned by you" });
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({
            message: "Send the file as a raw request body with Content-Type: application/pdf",
            code: "DELIVERABLE_FILE_REQUIRED",
          });
        }
        const buffer: Buffer = req.body;
        if (buffer.length > DELIVERABLE_MAX_BYTES) {
          return res.status(400).json({
            message: "File exceeds the 20MB deliverable size limit",
            code: "DELIVERABLE_TOO_LARGE",
          });
        }
        // Content-Type is client-declared and not trusted on its own; the magic-byte check is
        // the real gate for this pdf-only rail (D3 scope — shared/service-fundamentals.ts
        // ARTIFACT_DELIVERY_METHODS = {"pdf"}).
        if (!buffer.subarray(0, 5).equals(PDF_MAGIC)) {
          return res.status(400).json({ message: "Only PDF files are accepted", code: "DELIVERABLE_NOT_PDF" });
        }

        // Unguessable key regardless of the bucket's actual public/private posture (see the
        // privacy finding in server/infrastructure/object-storage.ts) — never serviceId/filename
        // alone.
        const key = `deliverables/${service.id}/${randomBytes(16).toString("hex")}.pdf`;
        const { uploadBuffer, deleteObject } = await import("./infrastructure/object-storage");
        try {
          await uploadBuffer(key, buffer);
        } catch (storageErr) {
          // Honest degradation when REPLIT_OBJECT_STORAGE_BUCKET is absent (this container, any
          // cold Replit start before a bucket is attached) — a clear error, never a crash, never
          // a fabricated success.
          console.error("Deliverable upload failed:", storageErr);
          return res.status(503).json({
            message: "Object storage is not available right now. Try again shortly.",
            code: "OBJECT_STORAGE_UNAVAILABLE",
          });
        }

        // Best-effort cleanup of the PREVIOUS managed object, if any — never blocks the response.
        const previous = (service.serviceFile ?? "").trim();
        if (previous.startsWith(DELIVERABLE_OBJSTORE_PREFIX)) {
          deleteObject(previous.slice(DELIVERABLE_OBJSTORE_PREFIX.length)).catch(() => {});
        }

        await storage.updateProviderService(service.id, { serviceFile: `${DELIVERABLE_OBJSTORE_PREFIX}${key}` });

        // Never echo the key/URL back, even to the owner — the point of the rail is that no
        // location is ever disclosed outside the server.
        res.json({ message: "Deliverable file uploaded", protected: true });
      } catch (err) {
        console.error("Deliverable upload error:", err);
        res.status(500).json({ message: "Failed to upload deliverable file" });
      }
    },
  );

  // ── Gap #16 reconciliation (Aug 17): TWO parallel builds of this rail existed — this
  // session's platform-URL variant and the workspace's covers:-discriminator variant. The
  // WORKSPACE rail below is canonical (decision-maker: Replit is the continuation base; it
  // also empirically verified the bucket is private, which the proxy design depends on).
  // The listing home's Photos & media drawer posts to THIS endpoint.
  // Cover photo upload for provider services.
  //
  // PRIVACY POSTURE (mirrors deliverable rail, D3): the object-storage bucket is private
  // (empirically verified Aug 2026 — unauthenticated GCS GETs return 403). Cover photos are
  // public marketing images, but they are served through a server-side proxy endpoint (below)
  // rather than by exposing the GCS URL. We persist a `covers:${key}` opaque reference to
  // `serviceImage`, and the GET /api/services/:id/cover-image endpoint streams the bytes.
  // This is the same `prefix:key` pattern the deliverable rail uses for `objstore:${key}`.
  //
  // Owner-gated write. Accepts JPEG/PNG only, validated by magic bytes. No multipart —
  // `express.raw()` scoped to this route only (same as deliverable-file above).
  // P0-1: one spelling, shared with the normalizer and the write-side guard (shared/listing-cover.ts).
  const COVER_OBJSTORE_PREFIX = MANAGED_COVER_PREFIX;
  const COVER_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
  const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
  const PNG_MAGIC  = Buffer.from([0x89, 0x50, 0x4e, 0x47]); // \x89PNG

  app.post(
    "/api/provider/services/:id/cover-photo",
    isAuthenticated,
    express.raw({ type: ["image/jpeg", "image/png", "application/octet-stream"], limit: "5mb" }) as RequestHandler,
    async (req, res) => {
      try {
        const userId = getUserId(req)!;
        // Raw read — we need the opaque `covers:${key}` reference for old-file cleanup;
        // the normalized read returns the proxy URL which cannot be parsed back to a key.
        const service = await storage.getProviderServiceByIdRaw(req.params.id);
        if (!service || service.userId !== userId) {
          return res.status(404).json({ message: "Service not found or not owned by you" });
        }
        // CS-1 item 1: a photo of a place under a no_photos block is refused at upload, with the reason.
        {
          const { photoBlockedFor, listingPhotoSubject, PHOTO_BLOCK_REFUSAL } = await import("./services/place-photo-blocks.service");
          const block = await photoBlockedFor(listingPhotoSubject(service as any));
          if (block) return res.status(422).json({ message: PHOTO_BLOCK_REFUSAL, reason: block.reason, code: "PHOTO_BLOCKED" });
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({
            message: "Send the image as a raw request body with Content-Type: image/jpeg or image/png",
            code: "COVER_PHOTO_REQUIRED",
          });
        }
        const buffer: Buffer = req.body;
        if (buffer.length > COVER_MAX_BYTES) {
          return res.status(400).json({
            message: "Image exceeds the 5 MB size limit",
            code: "COVER_PHOTO_TOO_LARGE",
          });
        }
        // Detect format from magic bytes — never trust client Content-Type alone.
        let ext: string;
        let contentType: string;
        if (buffer.subarray(0, 3).equals(JPEG_MAGIC)) {
          ext = "jpg"; contentType = "image/jpeg";
        } else if (buffer.subarray(0, 4).equals(PNG_MAGIC)) {
          ext = "png"; contentType = "image/png";
        } else {
          return res.status(400).json({
            message: "Only JPEG and PNG images are accepted",
            code: "COVER_PHOTO_INVALID_FORMAT",
          });
        }

        const key = `covers/${service.id}/${randomBytes(16).toString("hex")}.${ext}`;
        const { uploadBuffer, deleteObject } = await import("./infrastructure/object-storage");
        try {
          await uploadBuffer(key, buffer);
        } catch (storageErr) {
          console.error("Cover photo upload failed:", storageErr);
          return res.status(503).json({
            message: "Object storage is not available right now. Try again shortly.",
            code: "OBJECT_STORAGE_UNAVAILABLE",
          });
        }

        // Persist the opaque `covers:${key}` reference first. On persistence failure, delete the
        // newly uploaded object best-effort so it does not orphan in storage.
        const storedValue = `${COVER_OBJSTORE_PREFIX}${key}`;
        try {
          await storage.updateProviderService(service.id, { serviceImage: storedValue });
        } catch (dbErr) {
          console.error("Cover photo DB persist failed:", dbErr);
          deleteObject(key).catch(() => {});
          return res.status(500).json({ message: "Failed to save cover photo" });
        }

        // Best-effort cleanup of the previous managed cover object (now that the DB is updated).
        const prevStored = (service.serviceImage ?? "").trim();
        if (prevStored.startsWith(COVER_OBJSTORE_PREFIX)) {
          deleteObject(prevStored.slice(COVER_OBJSTORE_PREFIX.length)).catch(() => {});
        }

        // Return the proxy URL — the GCS URL is never disclosed (bucket is private).
        res.json({
          message: "Cover photo uploaded",
          imageUrl: coverProxyPath(service.id),
          contentType,
        });
      } catch (err) {
        console.error("Cover photo upload error:", err);
        res.status(500).json({ message: "Failed to upload cover photo" });
      }
    },
  );

  // Public cover-image proxy: streams a managed cover photo stored as `covers:${key}`.
  // No auth required — cover photos are public marketing images. Falls back to a redirect
  // for legacy external `serviceImage` URLs (Unsplash etc.) that predate the managed rail.
  // Raw read — the normalized value is the proxy URL itself, which breaks the key extraction.
  app.get("/api/services/:id/cover-image", async (req, res) => {
    try {
      const service = await storage.getProviderServiceByIdRaw(req.params.id);
      if (!service) return res.status(404).json({ message: "Service not found" });
      // CS-1 item 1: a blocked place's cover is hidden (the bytes stay stored, never deleted).
      {
        const { photoBlockedFor, listingPhotoSubject } = await import("./services/place-photo-blocks.service");
        if (await photoBlockedFor(listingPhotoSubject(service as any))) return res.status(404).json({ message: "Service not found" });
      }

      const stored = (service.serviceImage ?? "").trim();
      if (stored.startsWith(COVER_OBJSTORE_PREFIX)) {
        const key = stored.slice(COVER_OBJSTORE_PREFIX.length);
        const { downloadBytes } = await import("./infrastructure/object-storage");
        let bytes: Buffer;
        try {
          bytes = await downloadBytes(key);
        } catch {
          return res.status(404).json({ message: "Cover image not found" });
        }
        const ct = key.endsWith(".png") ? "image/png" : "image/jpeg";
        res.setHeader("Content-Type", ct);
        res.setHeader("Cache-Control", "public, max-age=3600");
        return res.send(bytes);
      }

      // Legacy external URL — redirect so existing images keep working.
      if (stored.startsWith("http")) {
        return res.redirect(302, stored);
      }

      return res.status(404).json({ message: "No cover image on file" });
    } catch (err) {
      console.error("Cover image serve error:", err);
      res.status(500).json({ message: "Failed to serve cover image" });
    }
  });

  // ── #159: gallery photo upload. The gallery was paste-a-URL only, so a provider with photos on
  // their phone had nowhere to put them. Same rail as the cover photo above — owner-gated write,
  // JPEG/PNG by magic bytes, 5 MB, private bucket served through a proxy — but it only UPLOADS and
  // returns the proxy URL. The form adds that URL to `galleryImages` and the listing's normal save
  // persists it (gallery changes are a SAFE edit, CLAUDE.md Locked Decision 23), so there is one
  // writer of the gallery array and a later form save can never drop an image this route wrote.
  const GALLERY_FILE_RE = /^[a-f0-9]{32}\.(jpg|png)$/;
  app.post(
    "/api/provider/services/:id/gallery-photo",
    isAuthenticated,
    express.raw({ type: ["image/jpeg", "image/png", "application/octet-stream"], limit: "5mb" }) as RequestHandler,
    async (req, res) => {
      try {
        const userId = getUserId(req)!;
        const service = await storage.getProviderServiceByIdRaw(req.params.id);
        if (!service || service.userId !== userId) {
          return res.status(404).json({ message: "Service not found or not owned by you" });
        }
        // CS-1 item 1: a photo of a place under a no_photos block is refused at upload, with the reason.
        {
          const { photoBlockedFor, listingPhotoSubject, PHOTO_BLOCK_REFUSAL } = await import("./services/place-photo-blocks.service");
          const block = await photoBlockedFor(listingPhotoSubject(service as any));
          if (block) return res.status(422).json({ message: PHOTO_BLOCK_REFUSAL, reason: block.reason, code: "PHOTO_BLOCKED" });
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({ message: "Send the image as a raw request body (JPEG or PNG)", code: "GALLERY_PHOTO_REQUIRED" });
        }
        const buffer: Buffer = req.body;
        if (buffer.length > COVER_MAX_BYTES) {
          return res.status(400).json({ message: "Image exceeds the 5 MB size limit", code: "GALLERY_PHOTO_TOO_LARGE" });
        }
        let ext: "jpg" | "png";
        if (buffer.subarray(0, 3).equals(JPEG_MAGIC)) ext = "jpg";
        else if (buffer.subarray(0, 4).equals(PNG_MAGIC)) ext = "png";
        else return res.status(400).json({ message: "Only JPEG and PNG images are accepted", code: "GALLERY_PHOTO_INVALID_FORMAT" });

        const file = `${randomBytes(16).toString("hex")}.${ext}`;
        const { uploadBuffer } = await import("./infrastructure/object-storage");
        try {
          await uploadBuffer(`gallery/${service.id}/${file}`, buffer);
        } catch (storageErr) {
          console.error("Gallery photo upload failed:", storageErr);
          return res.status(503).json({ message: "Object storage is not available right now. Try again shortly.", code: "OBJECT_STORAGE_UNAVAILABLE" });
        }
        res.json({ message: "Gallery photo uploaded", imageUrl: `/api/services/${service.id}/gallery-image/${file}` });
      } catch (err) {
        console.error("Gallery photo upload error:", err);
        res.status(500).json({ message: "Failed to upload gallery photo" });
      }
    },
  );

  // Public gallery-image proxy (listing photos are public marketing images, like the cover). The
  // file name is checked against the exact shape the upload mints, so no other key is reachable.
  app.get("/api/services/:id/gallery-image/:file", async (req, res) => {
    const file = String(req.params.file ?? "");
    if (!GALLERY_FILE_RE.test(file)) return res.status(404).json({ message: "Gallery image not found" });
    try {
      const service = await storage.getProviderServiceByIdRaw(req.params.id);
      if (!service) return res.status(404).json({ message: "Gallery image not found" });
      // CS-1 item 1: a blocked place's gallery is hidden (the bytes stay stored, never deleted).
      {
        const { photoBlockedFor, listingPhotoSubject } = await import("./services/place-photo-blocks.service");
        if (await photoBlockedFor(listingPhotoSubject(service as any))) return res.status(404).json({ message: "Gallery image not found" });
      }
      const { downloadBytes } = await import("./infrastructure/object-storage");
      let bytes: Buffer;
      try {
        bytes = await downloadBytes(`gallery/${service.id}/${file}`);
      } catch {
        return res.status(404).json({ message: "Gallery image not found" });
      }
      res.setHeader("Content-Type", file.endsWith(".png") ? "image/png" : "image/jpeg");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(bytes);
    } catch (err) {
      console.error("Gallery image serve error:", err);
      res.status(500).json({ message: "Failed to serve gallery image" });
    }
  });

  // D3 (docs/briefs/SERVICE_FUNDAMENTALS_DECISIONS.md): the post-purchase delivery surface for
  // artifact-delivery (pdf) services. Server-derives EVERY condition — never trusts client
  // state (§14 posture, extended to this non-money reveal because the asset itself is the
  // thing of value): (1) the booking exists and belongs to the SESSION user (travelerId, never
  // req.body), (2) its status is 'confirmed' (a payment_pending claim — §15b — never unlocks
  // the file), (3) its service's deliveryMethod is an artifact-delivery method
  // (isArtifactDelivery — pdf only), (4) the service actually carries a serviceFile. Any one
  // condition failing is an honest, undifferentiated 404 (§13 — never leaks WHICH condition
  // failed to a caller probing booking ids that aren't theirs).
  //
  // R4 (ruling 58): once entitlement is granted, branch on the STORED VALUE. A
  // `DELIVERABLE_OBJSTORE_PREFIX`-prefixed key is a platform-managed upload — the bytes are
  // downloaded server-side and STREAMED; the storage location is never returned, redirected to,
  // or otherwise disclosed. A legacy plain URL keeps the pre-R4 JSON-reveal shape for backward
  // compatibility, now carrying an explicit `protected: false` honesty marker.
  //
  // R5: every SUCCESSFUL fetch (either shape) writes one deliverable_downloads row — the download
  // signal a future D8 auto-complete pass would need (this endpoint implements no completion
  // logic itself; D8 is unruled).
  app.get("/api/service-bookings/:id/deliverable", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.travelerId !== userId) {
        return res.status(404).json({ message: "Deliverable not found" });
      }
      // D-6 (ledger `2026-09-15-d24-d26-acceptance-columns`): the gate was `status === 'confirmed'`
      // alone. An accepting traveler must be able to READ the thing they are being asked to accept,
      // and one waiting on a revision must still hold what they were sent — so the list is
      // `DELIVERABLE_READABLE_STATUSES`, stated ONCE in `shared/acceptance-window.ts` and read by
      // this rail and its metadata probe below (§18 rule 1). It is a READ list, not a from-state
      // list: `payment_pending` is still absent, so a provisional claim (§15b) never unlocks a file.
      if (!DELIVERABLE_READABLE_STATUSES.includes(booking.status ?? "")) {
        return res.status(404).json({ message: "Deliverable not found" });
      }
      if (!booking.serviceId) {
        return res.status(404).json({ message: "Deliverable not found" });
      }
      const service = await storage.getProviderServiceById(booking.serviceId);
      if (!service || !isArtifactDelivery({ deliveryMethod: service.deliveryMethod, productShape: service.productShape })) {
        return res.status(404).json({ message: "Deliverable not found" });
      }
      // D-26: THE PER-BOOKING FILE WHEN SET, ELSE THE LISTING'S — and the caller is TOLD which. The
      // fallback is honest, not silent: after a revision those are different documents, and a
      // traveler reading "the file your expert made for you" must not be shown the one the listing
      // ships to everyone without knowing it.
      const resolvedDeliverable = resolveDeliverable((booking as any).deliverableFile, service.serviceFile);
      const fileValue = resolvedDeliverable?.value ?? "";
      const deliverableSource = resolvedDeliverable?.source ?? null;
      if (!fileValue) {
        // §13: honest absence — the booking and service are real and qualify, but the
        // provider hasn't uploaded anything yet. Distinguishable from "not found" so the
        // client can render "not uploaded yet" instead of a generic error.
        return res.status(404).json({ message: "The provider hasn't uploaded a deliverable yet", code: "NO_DELIVERABLE_UPLOADED" });
      }

      const logDownload = (isProtected: boolean) =>
        db.insert(deliverableDownloads).values({
          bookingId: booking.id,
          serviceId: service.id,
          userId,
          protected: isProtected,
        }).catch((logErr) => console.error("Deliverable download log failed:", logErr));

      if (fileValue.startsWith(DELIVERABLE_OBJSTORE_PREFIX)) {
        const key = fileValue.slice(DELIVERABLE_OBJSTORE_PREFIX.length);
        let bytes: Buffer;
        try {
          const { downloadBytes } = await import("./infrastructure/object-storage");
          bytes = await downloadBytes(key);
        } catch (storageErr) {
          console.error("Deliverable download failed:", storageErr);
          return res.status(500).json({ message: "Failed to fetch deliverable" });
        }
        await logDownload(true);
        const filename = `${(service.serviceName || "deliverable").replace(/[^a-z0-9.-]/gi, "_").slice(0, 100)}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        // D-26: a STREAMED response carries no JSON body, so the "which file did I get" answer
        // rides a header — and it is also LOGGED below, so the server's own record says which one
        // it served even for a client that ignores it.
        if (deliverableSource) res.setHeader("X-Deliverable-Source", deliverableSource);
        res.setHeader("Content-Length", String(bytes.length));
        console.log(`[deliverable] served booking=${booking.id} source=${deliverableSource ?? "none"} protected=true`);
        return res.end(bytes);
      }

      await logDownload(false);
      console.log(`[deliverable] served booking=${booking.id} source=${deliverableSource ?? "none"} protected=false`);
      res.json({
        fileUrl: fileValue,
        deliveryMethod: service.deliveryMethod,
        protected: false,
        // D-26: WHICH file this is — `booking` = the artifact made for this traveler,
        // `listing` = the listing's own file, served as the honest fallback.
        deliverableSource,
      });
    } catch (err) {
      console.error("Deliverable fetch error:", err);
      res.status(500).json({ message: "Failed to fetch deliverable" });
    }
  });

  // Deliverables-surfacing lane (ledger 2026-08-23-deliverables-surfacing): the METADATA probe.
  // The GET above STREAMS the PDF (objstore) — so the client could not use it to decide whether to
  // render a download button without (a) parsing bytes as JSON (it did — `.json()` threw, the catch
  // hid the deliverable, and the button NEVER rendered for the protected path) and (b) logging a
  // `deliverable_downloads` row on every page view, arming the artifact_timer completion clock on a
  // mere render, not a real download. This probe answers "is there a deliverable, and what kind"
  // with NO byte download and NO download-log write; the actual download stays the GET above, now
  // hit only on the user's click — so the log becomes a real download record. Same four gates.
  app.get("/api/service-bookings/:id/deliverable/meta", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (
        !booking ||
        booking.travelerId !== userId ||
        !DELIVERABLE_READABLE_STATUSES.includes(booking.status ?? "") ||
        !booking.serviceId
      ) {
        return res.json({ available: false });
      }
      const service = await storage.getProviderServiceById(booking.serviceId);
      if (!service || !isArtifactDelivery({ deliveryMethod: service.deliveryMethod, productShape: service.productShape })) {
        return res.json({ available: false });
      }
      // D-26: same resolution as the download rail, through the SAME shared helper — a probe that
      // answered from the listing while the download served the booking's own file would be two
      // answers to one question (§18 rule 1).
      const resolvedMeta = resolveDeliverable((booking as any).deliverableFile, service.serviceFile);
      const fileValue = resolvedMeta?.value ?? "";
      if (!fileValue) {
        // §13 honest absence: qualifies, but nothing uploaded yet — distinguishable from "not a
        // deliverable booking" so the client can say "your expert hasn't uploaded it yet".
        return res.json({ available: false, code: "NO_DELIVERABLE_UPLOADED", deliveryMethod: service.deliveryMethod });
      }
      const isProtected = fileValue.startsWith(DELIVERABLE_OBJSTORE_PREFIX);
      // A protected file is fetched by-id on click (never expose the objstore key); a legacy
      // pasted URL is the provider's own external link and is safe to hand the client directly.
      return res.json({
        available: true,
        protected: isProtected,
        deliveryMethod: service.deliveryMethod,
        deliverableSource: resolvedMeta?.source ?? null,
        ...(isProtected ? {} : { fileUrl: fileValue }),
      });
    } catch (err) {
      console.error("Deliverable meta error:", err);
      res.status(500).json({ message: "Failed to check deliverable" });
    }
  });

  app.get("/api/bookings/user", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const status = req.query.status as string | undefined;
      const bookings = await storage.getServiceBookings({ travelerId: userId, status });
      const enrichedBookings = await Promise.all(bookings.map(async (booking) => {
        const reviews = await storage.getReviewsByBookingId(booking.id);
        return { ...booking, hasReview: reviews.length > 0 };
      }));
      res.json(enrichedBookings);
    } catch (err) {
      console.error("User bookings error:", err);
      res.status(500).json({ message: "Failed to fetch bookings" });
    }
  });

  app.post("/api/cart/items", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { serviceId, customVenueId, quantity, tripId, scheduledDate, notes, experienceSlug: rawSlug } = req.body;
      // Ledger `2026-09-28-cart-add-trip-ownership`: a line is never BORN on someone else's plan.
      // The ONE ownership read the checkout pre-flight uses (R209), before any lookup or write.
      const tripRefusal = await cartAddTripRefusal(userId, tripId);
      if (tripRefusal) return res.status(tripRefusal.status).json(tripRefusal.body);
      if (!serviceId && !customVenueId) {
        return res.status(400).json({ message: "Service ID or Custom Venue ID is required" });
      }
      // Hoisted out of the block below (was block-scoped) — the D-14 admission further down reads
      // the resolved listing row for its archetype facts.
      let itemsService: any = null;
      if (serviceId) {
        const service = await storage.getProviderServiceById(serviceId);
        if (!service) {
          return res.status(404).json({ message: "Service not found" });
        }
        itemsService = service;
        // A listing that is not on sale is not a cart line (live QA, Dec 12 2026). This rail only
        // ever checked that the row EXISTS, so a listing whose own detail page answers 404 -- not
        // approved, or paused -- was added at 201 and charged. The SAME predicate and sentence
        // checkout and `POST /api/cart` use (s18 rule 1); it can still go on the PLAN.
        if (!listingIsSellable(service)) {
          return res.status(400).json({
            message: UNSELLABLE_LISTING_REFUSAL.message,
            reason: UNSELLABLE_LISTING_REFUSAL.reason,
          });
        }
        // The SECOND live add-to-cart rail (ledger `2026-09-13-cart-priceless-gap`). It takes the
        // same `serviceId` and calls the same single cart writer as `POST /api/cart`, so it is
        // reachable with a priceless listing in exactly the same way and carries the same
        // refusal -- same predicate, same sentence, same status code (s18 rule 1).
        if (!hasPublishedPrice(service.price)) {
          return res.status(400).json({
            message: PRICELESS_LISTING_REFUSAL.message,
            reason: PRICELESS_LISTING_REFUSAL.reason,
          });
        }
        // Ledger `2026-09-25-checkout-request-mode`: a listing the SELLER must accept (resolved
        // `request`, `hidden`, or a `custom_quote`) is never a list-price cart line — the SAME
        // predicate `POST /api/cart` and checkout call (s18 rule 1). It can still go on the PLAN.
        const requestOnly = (await requestOnlyListingRefusals([service])).get(service.id);
        if (requestOnly) {
          return res.status(400).json(requestOnlyRefusalBody(requestOnly, service));
        }
      }
      if (customVenueId) {
        const venue = await storage.getCustomVenue(customVenueId);
        if (!venue) {
          return res.status(404).json({ message: "Custom venue not found" });
        }
        if (!isCustomVenueOwner(venue, userId)) {
          return res.status(403).json({ message: "Unauthorized" });
        }
      }
      const experienceSlug = rawSlug ? resolveSlug(rawSlug) : "general";
      // D-14: the SECOND live add rail carries the SAME admission as `POST /api/cart` — one
      // derivation, one more caller (§18 rule 1). A service was resolved above when `serviceId` is
      // present; a custom-venue add passes `null` facts and keeps today's behaviour exactly.
      const itemsPartyRead = readCartPartySize(req.body);
      if (!itemsPartyRead.ok) {
        return res.status(400).json({ message: itemsPartyRead.message });
      }
      const itemsCounts = resolveCartLineCounts(itemsService, {
        quantity: quantity == null ? undefined : Number(quantity),
        partySize: itemsPartyRead.present ? itemsPartyRead.value : undefined,
      });
      if (!itemsCounts.ok) {
        return res.status(400).json({ message: itemsCounts.message, reason: itemsCounts.reason, rule: itemsCounts.rule });
      }
      const item = await cartProjection.addToCart(userId, {
        serviceId: serviceId || undefined,
        customVenueId: customVenueId || undefined,
        quantity: itemsCounts.quantity ?? PINNED_UNIT_QUANTITY,
        ...(itemsPartyRead.present ? { partySize: itemsCounts.partySize ?? null } : {}),
        unitsPinnedToOne: !archetypeAsks(itemsService).asksUnits,
        tripId,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
        notes,
        experienceSlug,
      });
      res.status(201).json(item);
    } catch (error: any) {
      console.error("Failed to add to cart:", error);
      res.status(500).json({ message: "Failed to add to cart" });
    }
  });

  // Get client profile (for experts/providers) - sanitized view
  // SECURITY: Experts can only see limited client information for their bookings
  app.get("/api/client/:clientId", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    // DB role (CLAUDE.md §2): canSeeFullUserData(userRole) below is the admin bypass of the
    // "must have a booking relationship" check, so it must not ride on a stale session claim.
    const userRole = (await getDbRole(req)) ?? 'user';
    const { clientId } = req.params;
    
    // Check if requester has a legitimate relationship with this client
    // (i.e., they have bookings with this client)
    const bookings = await storage.getServiceBookings({ providerId: userId });
    const hasRelationship = bookings.some(b => b.travelerId === clientId);
    
    // Admins can see any client
    const isAdmin = canSeeFullUserData(userRole);
    
    if (!hasRelationship && !isAdmin) {
      // Log unauthorized access attempt
      storage.logAccess({
        actorId: userId,
        actorRole: userRole,
        action: 'view_profile_denied',
        resourceType: 'user',
        resourceId: clientId,
        targetUserId: clientId,
        metadata: { reason: 'no_relationship' },
        ipAddress: req.ip,
        userAgent: req.get('User-Agent'),
      });
      return res.status(403).json({ message: "Not authorized to view this client" });
    }
    
    const client = await storage.getUser(clientId);
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }
    
    // Log successful profile access
    storage.logAccess({
      actorId: userId,
      actorRole: userRole,
      action: 'view_profile',
      resourceType: 'user',
      resourceId: clientId,
      targetUserId: clientId,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });
    
    // Return sanitized profile based on role
    const sanitizedClient = sanitizeUserForRole(client, userRole, false);
    res.json({
      ...sanitizedClient,
      displayName: getDisplayName(client.firstName, client.lastName),
      // Include booking stats for this relationship
      bookingCount: bookings.filter(b => b.travelerId === clientId).length
    });
  });

  // Create a booking. Body allowlist: `createBookingRequestSchema` (module scope, PS15/ruling 46).
  app.post("/api/bookings", isAuthenticated, requireVerifiedEmail("booking"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const input = createBookingRequestSchema.parse(req.body);

      // ── D-11 (ledger `2026-09-15-d11-no-item-booking-exception`): NO STRAY PLAN OBLIGATIONS ───
      // A `service_bookings` row that NAMES a trip while no `itinerary_items.booking_id` points at
      // it is a plan-level obligation the plan itself does not know about (LD 39: `itinerary_items`
      // is the ONE store of a plan's contents, and `booking_id` is the item→booking link). The
      // 2026-09-15 ruling makes that a MIGRATION EXCEPTION confined to named classes, never a
      // supported pattern.
      //
      // THIS RAIL HAS NO ITEM REFERENCE AT ALL. Its body allowlist is
      // {serviceId, tripId, contractId, bookingDetails, bookingMetadata} (B6 pins it) and nothing
      // downstream writes `itinerary_items.booking_id` — so every trip-bearing booking it births is
      // a stray BY CONSTRUCTION, and it is not one of the named classes. Marking the row would be a
      // reason that is not true; the honest disposition is to refuse the `tripId` and say why.
      // The plan-linked path is the CART: add the service to the plan and check out, where the
      // claim spine links item to booking at promote (`markItemPurchased`).
      //
      // BEFORE ANY WRITE, and before the catalog read — a refusal is not a booking, and no row,
      // counter or content-registry entry is touched. Plain commerce with no `tripId` is
      // byte-identical to before; this rail has no client caller in `client/` today either way.
      if (input.tripId) {
        const reason: PlanBookingRefusalReason = PLAN_BOOKING_NEEDS_CART_REFUSAL.reason;
        return res.status(400).json({
          message: PLAN_BOOKING_NEEDS_CART_REFUSAL.message,
          reason,
        });
      }

      // Verify the service exists and is on sale. This read already asked the `status` half of the
      // pair; it now asks both through the shared predicate (live QA, Dec 12 2026), so a listing
      // that is active but NOT APPROVED can no longer be booked straight off this rail while the
      // public detail read for it answers 404. The code and the sentence are unchanged, and ONE
      // answer covers absent, unapproved and paused alike -- LD 40's posture, so the rail cannot be
      // used to read which listings exist or where one sits in review.
      const service = await storage.getProviderServiceById(input.serviceId);
      if (!service || !listingIsSellable(service)) {
        return res.status(404).json({ message: "Service not found or not available" });
      }

      // ── V-11 (ledger `2026-09-12-booking-birth-holes`): NO PRICE IS NOT A PRICE OF ZERO ───────
      // §14 was already satisfied below — the amount comes from the catalog, not the body — but
      // `Number(service.price) || 0` turned a NULL price into `0.00`, i.e. into "free", which is a
      // claim the listing never made (§13). Every custom-quote listing carries NULL by design
      // (`priceAuthority: server_quote`), so that expression was the whole of §9.2's "do not send
      // a quote through generic checkout": a rule with no enforcement behind it.
      //
      // THE RULE IS NOT RE-DECIDED HERE. `resolveBuyAction` is the sole author of the buy/landing
      // rule (ruling 9) and its row 11 already says a priceless listing can only ever be
      // REQUESTED, never charged — and its `no_published_price` is the vocabulary this refusal
      // answers in, so a surface can say WHY out loud rather than re-deriving the condition. The
      // fact itself comes from the ONE translation of the price column, `hasPublishedPrice`
      // (§18 rule 1) — the same predicate that produced the button the traveler pressed.
      //
      // WHY A REFUSAL RATHER THAN A ROW WITH NO AMOUNT: `service_bookings.total_amount` is NOT
      // NULL, so "not quoted yet" is not a state this table can hold. Committing the row anyway
      // would make the platform state a price nobody set; refusing states the truth and leaves the
      // quote rail (which does not exist yet) to be built deliberately.
      //
      // A PRICED LISTING IS UNTOUCHED: everything below this gate runs exactly as before, and for
      // any listing that passes it `Number(service.price) || 0` is `Number(service.price)`.
      // The sentence and the reason now live in ONE place (ledger `2026-09-13-cart-priceless-gap`)
      // because the cart rails refuse the same thing; the RESPONSE is byte-identical to V-11's.
      if (!hasPublishedPrice(service.price)) {
        const reason: BuyRefusalReason = PRICELESS_LISTING_REFUSAL.reason;
        return res.status(400).json({
          message: PRICELESS_LISTING_REFUSAL.message,
          reason,
        });
      }

      // §14: the amount comes from the server-side catalog record, never from req.body.
      const totalAmount = Number(service.price) || 0;
      // §8/ruling 42: the split comes from fee_bands through the one existing resolver. A null
      // resolution leaves the derived columns at their DB defaults rather than inventing a rate.
      const ownerShareRate = await resolveServiceOwnerShareRate({
        ownerUserId: service.userId ?? null,
        ownerIsProvider: isProviderRole(
          (await storage.getUser(service.userId ?? ""))?.role,
        ),
        // Mapped to its fee category the way /api/checkout maps a cart line — a raw slug names no
        // band, throws inside the resolver and leaves platform_fee at 0 (ledger
        // `2026-09-25-quote-platform-fee`).
        feeCategory: serviceCategorySlugToFeeCategory(
          service.categoryId
            ? (await storage.getServiceCategorySlugsByIds([service.categoryId]))[0]?.slug ?? null
            : null,
        ),
      });

      // createServiceBookingAtomic wraps the insert + bookings_count increment in a single
      // DB transaction: either both commit (→ 201) or both roll back (→ 500, no phantom row).
      // Previously the two operations were separate: if the counter update failed after the
      // booking row was committed the handler returned 500, causing the user to retry and
      // create a duplicate "phantom" booking.
      const booking = await storage.createServiceBookingAtomic({
        ...input,
        travelerId: userId,
        providerId: service.userId,
        totalAmount: totalAmount.toFixed(2),
        ...(ownerShareRate !== null
          ? {
              platformFee: (totalAmount * (1 - ownerShareRate)).toFixed(2),
              providerEarnings: (totalAmount * ownerShareRate).toFixed(2),
            }
          : {}),
      });

      res.status(201).json(booking);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      console.error("Error creating booking:", err);
      res.status(500).json({ message: "Failed to create booking" });
    }
  });

  // Update booking status (provider actions)
  // Booking-owner status control. The owner (provider/expert who owns the
  // service, gated by booking.providerId) may only ACCEPT (confirmed) or DECLINE
  // (cancelled) a booking. "completed" is deliberately NOT allowed here: marking a
  // booking completed fires the escrow earnings side-effect (createProviderEarning),
  // so allowing the owner to set it would let them self-credit. Completion stays
  // traveler/escrow-driven (POST /api/bookings/:id/confirm-completion + the release
  // job). Applied to BOTH the expert and provider status endpoints.
  const OWNER_SETTABLE_BOOKING_STATUSES = ["confirmed", "cancelled"];
  // The FROM-state allow-list (SD-1, ruling 42) now lives in `server/utils/booking-from-states.ts`
  // beside the dispute and dispute-reject lists that ledger `2026-09-15-v23-v25-from-state-guards`
  // added — ONE home for "which statuses may become X" on this table (§18 rule 1). The behaviour
  // here is unchanged: the list and its reasoning moved verbatim.
  const handleOwnerBookingStatus = async (req: any, res: any) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.providerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      const { status } = req.body;
      // Normalize and validate the optional decline reason via the shared utility so the
      // server-side check and the unit-tested production code are the same code path.
      const reasonResult = normalizeDeclineReason(req.body.reason);
      if (!reasonResult.ok) {
        return res.status(reasonResult.status).json({ message: reasonResult.message });
      }
      const reason = reasonResult.reason;
      if (!OWNER_SETTABLE_BOOKING_STATUSES.includes(status)) {
        return res.status(400).json({
          message: "You can only accept (confirmed) or decline (cancelled) a booking. Completion is confirmed by the traveler.",
        });
      }
      const allowedFrom = OWNER_BOOKING_TRANSITIONS[status];
      // Fast, legible rejection. This is NOT the guard — it is the good error message. The GUARD is
      // the atomic conditional below (§15: a check-then-update is the TOCTOU bug, not a guard), so a
      // concurrent caller that also passes this check still loses at the UPDATE.
      if (!allowedFrom.includes(booking.status ?? "")) {
        return res.status(409).json({
          message: `This booking is "${booking.status}" and cannot be moved to "${status}". A checkout still awaiting payment is not yours to accept — it resolves itself when the traveler pays, or is released automatically if they do not.`,
          currentStatus: booking.status,
        });
      }
      // WG-1 addition (P6 path b is not built yet): a concierge accept needs a plan. A
      // concierge booking with no trip cannot grant the expert plan access, and accepting it
      // would move money before that missing link is repaired. Refuse BEFORE any capture or
      // status flip. Remove this when P6 path (b) lands.
      if (status === "confirmed" && !booking.tripId) {
        const earlyAcceptService = booking.serviceId ? await storage.getProviderServiceById(booking.serviceId) : null;
        if (earlyAcceptService?.serviceType === "concierge") {
          console.warn("[concierge-accept] skipped: booking has no plan", req.params.id, userId);
          return res.status(409).json({
            code: "concierge_needs_plan",
            message: "This booking needs a plan before it can be accepted.",
          });
        }
      }
      // ── ACCEPT NEVER CONFIRMS AROUND THE CHECKOUT (ledger `2026-09-24-request-rail-unpaid`) ──
      // A `pending` row with NO PaymentIntent on record is a request nobody has paid for: an
      // expert-booking-request (storefront / visa-help) or a quote-born booking awaiting its
      // `/api/checkout` charge. Accepting it moved it to `confirmed` with no money taken — and the
      // quote charge only claims a `pending` row, so the traveler could then never pay it, while
      // the artifact-acceptance and bundle completion rails could mint an earning on it. The
      // legitimate paid-request rows carry the PaymentIntent the checkout stamped. The column only
      // ever goes NULL → set (payment starting), never back, so this refusal cannot race into a
      // wrong acceptance; the atomic conditional below remains the status guard (§15).
      if (ownerTransitionRefusal(status, booking) === "unpaid") {
        return res.status(409).json({
          message:
            "This request hasn't been paid yet, so it can't be accepted. It becomes acceptable once the traveler pays — or you can decline it.",
          currentStatus: booking.status,
          reason: "unpaid",
        });
      }
      // Row 292a — provider accept only. A stored purchase-time split is not recomputed
      // and is not snapshotted. A booking with no stored split is resolved now; nothing
      // resolved refuses the accept and writes nothing. The expert alias does not enter
      // here. No client fee id or rate is compared.
      let acceptPayoutSnapshot: Record<string, unknown> | undefined;
      if (status === "confirmed" && isProviderBookingStatusRequest(req)) {
        const payout = await resolvePayoutBlock(booking);
        if (payout.kind === "unresolved") {
          return res.status(409).json({
            message:
              "No admin fee setting resolves a payout for this booking, so it cannot be accepted.",
            currentStatus: booking.status,
            reason: FEE_SETTING_UNRESOLVED,
          });
        }
        if (payout.kind === "block" && payout.writeSnapshot) {
          acceptPayoutSnapshot = { ...payout.block };
        }
      }
      // Decline (captured refund, uncaptured cancel, or an unpaid status flip) is
      // ONE implementation, shared with the concierge accept-window timeout.
      if (status === "cancelled") {
        const role = (await getDbRole(req)) ?? "provider";
        const outcome = await applyOwnerDecline({
          booking,
          bookingId: String(req.params.id),
          reason: reason ?? null,
          actorUserId: userId,
          role,
        });
        return res.status(outcome.status).json(outcome.body);
      }

      // QA-2 (ledger 96, Finding A/B): the accept notification travels IN the same transaction
      // as the status flip (storage.updateServiceBookingStatus). Decline uses that same writer
      // from applyOwnerDecline. dedupeKey = `booking:<id>:<event>` makes a retry of this
      // transition a no-op (ON CONFLICT DO NOTHING on notifications.dedupe_key).
      const notify: BookingStatusNotification | undefined = booking.travelerId
        ? {
            userId: booking.travelerId,
            type: "booking_confirmed",
            title: "Booking accepted",
            message: `Your booking ${booking.trackingNumber ?? ""} was accepted by the provider.`,
            data: { bookingId: req.params.id, acceptedBy: "provider" },
            dedupeKey: `booking:${req.params.id}:accepted`,
          }
        : undefined;

      // CN-1d: a concierge accept grants the expert plan access, and that grant is PART of the
      // accept — it runs on the status flip's own transaction, so if it fails the booking is not
      // accepted and the error is returned. Decided BEFORE the flip; the acting expert is the
      // session user, already checked as the booking's owner (§14).
      let conciergeGrant: BookingStatusInTransaction | undefined;
      if (status === "confirmed" && booking.tripId) {
        const [ownerRow] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
        const acceptService = booking.serviceId ? await storage.getProviderServiceById(booking.serviceId) : null;
        if (isExpertRole(ownerRow?.role) && acceptService?.serviceType === "concierge") {
          const tripId = booking.tripId;
          conciergeGrant = (tx) => grantConciergeAdvisorOnAccept({ tripId, localExpertId: userId, tx });
        }
      }

      let updated: Awaited<ReturnType<typeof storage.updateServiceBookingStatus>>;
      try {
        updated = await storage.updateServiceBookingStatus(
          req.params.id,
          status,
          reason,
          allowedFrom,
          notify,
          acceptPayoutSnapshot,
          conciergeGrant,
        );
      } catch (grantErr: any) {
        if (!conciergeGrant) throw grantErr;
        // The accept rolled back with the grant. Return the error as it was raised (its own
        // message, code and status — e.g. expert_not_routable 409); never a silent success.
        console.error("[concierge-accept] advisor grant failed; accept rolled back", req.params.id, grantErr);
        return res
          .status(typeof grantErr?.status === "number" ? grantErr.status : 500)
          .json({ message: grantErr?.message ?? String(grantErr), ...(grantErr?.code ? { code: grantErr.code } : {}) });
      }
      if (!updated) {
        // Lost the atomic race (or the row vanished): another actor moved it first. Exactly one
        // caller wins; the loser changes nothing and fires no side-effects — including no
        // notification (the notify insert lives inside the same transaction the lost race rolled
        // back).
        return res.status(409).json({ message: "This booking changed before your update was applied. Reload and try again." });
      }
      // F25 (brief 25; Leon, Nov 18 2026): THE TRIP-SHARE BRIDGE IS DELETED. It gave an expert a write status on
      // the plan for ANY confirmed booking carrying a `tripId`, whatever was bought - a question session, a
      // "Text a local", anything - while the one class that SHOULD grant (plan work) already receives `accepted`
      // at checkout from `plan-work-access.service.ts` (RULING 11, `grantPlanWorkAdvisorAccess`). So the bridge
      // only ever added access where it should not, and it was the second caller of `acceptTripAssignment`.
      // The concierge accept keeps its own grant in the status flip above (`conciergeGrant`), unchanged.

      res.json(updated ? sanitizeBookingForExpert(updated, (await getDbRole(req)) ?? 'provider', userId) : updated);
    } catch (err) {
      res.status(500).json({ message: "Failed to update booking status" });
    }
  };
  app.patch("/api/expert/bookings/:id/status", isAuthenticated, handleOwnerBookingStatus);
  // Provider-named alias — the provider bookings page had NO accept/fulfill surface
  // (only experts had one), so provider bookings dead-ended at "pending". Same
  // ownership gate + transition allow-list.
  app.patch("/api/provider/bookings/:id/status", isAuthenticated, handleOwnerBookingStatus);

  // ── D8 OWNER-DECLARED COMPLETION (docs/DECISIONS.md ruling 63, executed by ruling 66) ────────
  //
  // Ruling 63 makes three of the six completion rules the OWNER's to declare: `session_end`
  // (call/video/voice_notes — "session end per booked slot, provider-confirmed"),
  // `provider_declared` (async_messaging — "SLA satisfied + scope delivered, provider-declared,
  // disputable window") and `bundle_components` ("all components complete").
  //
  // HOW THIS RECONCILES WITH THE `status` RAIL ABOVE, which deliberately refuses `completed`
  // ("marking a booking completed fires the escrow earnings side-effect, so allowing the owner to
  // set it would let them self-credit"). That objection is answered here, not waived:
  //   (1) it is not a free-text status write — the rule is resolved SERVER-SIDE from the service
  //       row via the shared `completionRuleFor`, and an owner may only declare the rules ruling
  //       63 assigns them. in_person/hybrid stay traveler-driven and pdf/property stay
  //       timer-driven; both are REFUSED here with a stated reason;
  //   (2) `session_end` is EVIDENCE-GATED against the booked slot's own end time — a provider
  //       cannot declare a session complete before it has happened, and a booking with no slot or
  //       no slot end time is refused rather than guessed (§13);
  //   (3) completion is not payout — AND, SINCE D-7 (ledger `2026-09-15-d36-d39-completion-declared`),
  //       A DECLARATION IS NOT A COMPLETION. This rail no longer flips to `completed` at all: it
  //       DECLARES (`confirmed → completion_declared`, `declareBookingCompletion`), which MINTS
  //       NOTHING, and the traveler's dispute window (`declaredCompletionWindowDays()` =
  //       `holdWindowDays('service_booking')`, the same number `POST /api/bookings/:id/dispute`
  //       enforces) then runs BEFORE the booking reads "completed" anywhere. The nightly job says
  //       "completed" and mints — with the earning anchored to this declaration (D-37) — only once
  //       the window closes undisputed. So the self-credit objection is answered one step earlier
  //       than before: a wrongly-declared booking never even reads as done.
  //       Bundles are the one exception: a component record still completes the booking when it
  //       is the last one and every component was delivered, and — since D-32..D-35 (ledger
  //       `2026-09-16-d32-d35-bundle-components`) — moves it to `partially_completed` when the rest
  //       had FAILED (see the component-failed rail below). Whether a bundle DECLARES (D-7's
  //       window) is still unruled; a bundle mints at its last component's answer.
  //
  // BODY IS AN EXPLICIT ALLOWLIST (§19): the ONLY field read is `componentServiceId`, and only
  // for a bundle. The acting user comes from the session, the booking from the path, and every
  // amount/rate from the server-side record (§14/§18) — this handler reads none of them.
  const handleOwnerBookingComplete = async (req: any, res: any) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      // Ownership gate: the booking's service belongs to the session user. Undifferentiated 404
      // so a caller probing ids that are not theirs learns nothing (§13 posture).
      if (!booking || booking.providerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }

      const {
        declareBookingCompletion,
        ownerActorFor,
        recordBundleComponentCompletion,
        resolveCompletionEligibility,
      } = await import("./services/booking-completion.service");

      const eligibility = await resolveCompletionEligibility(req.params.id);
      if (!eligibility.rule) {
        return res.status(409).json({
          message: "This booking's completion rule cannot be determined from its service, so it cannot be completed here.",
          reason: eligibility.reason,
        });
      }
      // Ruling 69 disposition 1's NARROW arm. in_person/hybrid is a TIMER rule now, so the owner
      // rail refuses it exactly like pdf/property — EXCEPT for a booking the platform holds no
      // service date for, where the timer can never fire and the owner is the only actor left.
      // The service, not this route, decides that (`ownerDeclarableFallback`), and the flip still
      // mints a HELD earning inside the traveler's dispute window, so the self-credit objection is
      // answered the same way the other owner-declared rules answer it.
      const noDateFallback = eligibility.rule === "service_date_timer" && !!eligibility.ownerDeclarableFallback;
      const actor = noDateFallback ? "provider_declared" : ownerActorFor(eligibility.rule);
      if (!actor) {
        return res.status(409).json({
          message:
            eligibility.rule === "service_date_timer"
              ? "This in-person booking completes automatically after its booked date — you do not need to mark it complete."
              : "This booking completes automatically — you do not need to mark it complete.",
          rule: eligibility.rule,
          reason: "rule_not_owner_declared",
          ...(eligibility.eligibleAt ? { eligibleAt: eligibility.eligibleAt } : {}),
        });
      }

      if (eligibility.rule === "bundle_components") {
        // ALLOWLIST: one field, string, nothing else off the body.
        const componentServiceId =
          typeof req.body?.componentServiceId === "string" ? req.body.componentServiceId.trim() : "";
        if (!componentServiceId) {
          return res.status(400).json({
            message: "Name the bundle component you delivered (componentServiceId).",
            rule: eligibility.rule,
            evidence: eligibility.evidence,
          });
        }
        const outcome = await recordBundleComponentCompletion({
          bookingId: req.params.id,
          componentServiceId,
          actor,
        });
        if (!outcome.recorded) {
          return res.status(400).json({
            message: outcome.unknownComponent
              ? "That service is not one of this bundle's components."
              : "This bundle component could not be recorded.",
            rule: outcome.rule,
            reason: outcome.reason,
            evidence: outcome.evidence,
          });
        }
        // A component still pending is a SUCCESSFUL record and an explicitly UNCOMPLETED booking.
        // D-34 (ledger `2026-09-16-d32-d35-bundle-components`): when this delivery was the last
        // answer outstanding and another component had FAILED, the parent moved to
        // `partially_completed` and minted ONCE over the reduced figures (D-35) — `partiallyCompleted`
        // says so, `completed` stays false (that word still means EVERY component), and
        // `componentStateSource` names which record answered (§13: rows, or the legacy jsonb).
        return res.json({
          recorded: true,
          completed: outcome.completed,
          partiallyCompleted: outcome.partiallyCompleted === true,
          // D-51 (ledger `2026-09-16-bundle-partial-settlement`): the money leg's NAMED result, present
          // only when a partial settlement was attempted on this call (§13 — never a zero-filled stub).
          ...(outcome.settlement ? { settlement: outcome.settlement } : {}),
          alreadyRecorded: outcome.alreadyRecorded === true,
          componentStateSource: outcome.componentStateSource,
          rule: outcome.rule,
          reason: outcome.reason,
          evidence: outcome.evidence,
        });
      }

      // D-7: DECLARE, do not complete. Same eligibility, same evidence, same no-date arm; the only
      // thing that changed is the word the row carries afterwards and WHEN the money event happens.
      const outcome = await declareBookingCompletion({
        bookingId: req.params.id,
        actor,
        reason: noDateFallback ? "d8_owner:service_date_timer_no_date" : `d8_owner:${eligibility.rule}`,
        ...(noDateFallback ? { allowOwnerDeclaredFallback: true } : {}),
      });
      if (!outcome.declared) {
        return res.status(409).json({
          message:
            outcome.reason === "session_not_ended"
              ? "This session has not ended yet."
              : outcome.reason === "no_booked_slot" || outcome.reason === "slot_has_no_end_time"
                ? "This booking has no booked slot with an end time, so its session end cannot be confirmed."
                : "This booking cannot be marked done right now.",
          rule: outcome.rule,
          reason: outcome.reason,
          evidence: outcome.evidence,
        });
      }
      // `completed: false` is stated, not omitted: a client that read `completed` off this response
      // before D-7 must now read the truth — declared, window open, not yet completed (§13). The
      // window's end comes from the server's own derivation, never restated on the client.
      return res.json({
        declared: true,
        completed: false,
        rule: outcome.rule,
        evidence: outcome.evidence,
        declaredAt: outcome.declaredAt,
        ...(outcome.disputeBy ? { disputeBy: outcome.disputeBy } : {}),
        windowDays: outcome.windowDays,
      });
    } catch (err) {
      console.error("Owner booking completion error:", err);
      res.status(500).json({ message: "Failed to complete booking" });
    }
  };
  app.post("/api/provider/bookings/:id/complete", isAuthenticated, handleOwnerBookingComplete);
  app.post("/api/expert/bookings/:id/complete", isAuthenticated, handleOwnerBookingComplete);

  // ── D-32/D-34 OWNER-DECLARED COMPONENT FAILURE (ledger `2026-09-16-d32-d35-bundle-components`) ──
  //
  // The seller's statement that ONE bundle component will NOT be delivered. It is the other half of
  // the component-completion rail above: same ownership gate (the booking's service belongs to the
  // session user, undifferentiated 404 otherwise), same server-side rule resolution (only a
  // `bundle_components` booking may take it), same posture on the body.
  //
  // BODY IS A `.strict()` PICK (§19): `componentServiceId` and an optional free-text `reason`, and
  // NOTHING else — a body cannot name a status (the transition is this rail's, `pending → failed`),
  // a price (the snapshot's, server-derived at checkout), a timestamp or an amount. An unknown key is
  // REFUSED, not stripped. The acting user comes from the session (§14).
  //
  // WHAT IT MAY CAUSE, all server-decided: if the remaining components were already delivered the
  // parent moves to `partially_completed` and mints ONCE over the reduced figures (D-35); if NONE
  // were — every component now terminal-undelivered — the PARENT IS CANCELLED by the ONE component
  // writer (ledger `2026-09-17-all-undelivered-parent`: `confirmed → cancelled` as one atomic
  // statement that also releases the booking's claimed slot units exactly once, then the EXISTING
  // D-51 money leg refunds every allocation at its own pinned answer), and the response carries
  // `allUndelivered` beside `parentOutcome: "all_undelivered"`; if some are still pending, the
  // failure is recorded and the parent waits. A LEGACY bundle (no `booking_component_states` rows) is refused with
  // `bundle_component_states_unavailable` — the jsonb never held FAILED (§13).
  const componentFailureBody = z
    .object({
      componentServiceId: z.string().trim().min(1).max(255),
      reason: z.string().trim().max(500).optional(),
    })
    .strict();
  const handleOwnerBookingComponentFailed = async (req: any, res: any) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.providerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      const parsed = componentFailureBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          message: "Name the bundle component that will not be delivered (componentServiceId), and optionally why (reason).",
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      const { recordBundleComponentFailure, resolveCompletionEligibility } = await import(
        "./services/booking-completion.service"
      );
      const eligibility = await resolveCompletionEligibility(req.params.id);
      if (eligibility.rule !== "bundle_components") {
        return res.status(409).json({
          message: "Only a bundle's components can be marked as not delivered.",
          rule: eligibility.rule,
          reason: eligibility.reason ?? "rule_not_owner_declared",
        });
      }
      const outcome = await recordBundleComponentFailure({
        bookingId: req.params.id,
        componentServiceId: parsed.data.componentServiceId,
        actor: "provider_bundle_components",
        reason: parsed.data.reason ?? null,
      });
      if (!outcome.recorded) {
        const status = outcome.reason === "bundle_component_states_unavailable" ? 409 : 400;
        return res.status(status).json({
          message: outcome.unknownComponent
            ? "That service is not one of this bundle's components."
            : outcome.reason === "bundle_component_states_unavailable"
              ? "This bundle was bought before per-component records existed, so a component cannot be marked as not delivered here — use the refund lane."
              : "This bundle component could not be marked as not delivered.",
          rule: outcome.rule,
          reason: outcome.reason,
          evidence: outcome.evidence,
        });
      }
      return res.json({
        recorded: true,
        alreadyRecorded: outcome.alreadyRecorded === true,
        partiallyCompleted: outcome.partiallyCompleted,
        // D-51: the money leg's NAMED result, present only when a settlement was attempted (§13).
        ...(outcome.settlement ? { settlement: outcome.settlement } : {}),
        // Ledger `2026-09-17-all-undelivered-parent`: present only when THIS failure was the last
        // answer outstanding and nothing had been delivered — the parent cancel, its ONE slot release
        // and the money leg it drove (§13: never a zero-filled stub on the other branches).
        ...(outcome.allUndelivered ? { allUndelivered: outcome.allUndelivered } : {}),
        ...(outcome.parentOutcome ? { parentOutcome: outcome.parentOutcome } : {}),
        componentStateSource: outcome.componentStateSource,
        rule: outcome.rule,
        reason: outcome.reason,
        evidence: outcome.evidence,
      });
    } catch (err) {
      console.error("Owner bundle component failure error:", err);
      res.status(500).json({ message: "Failed to record the component failure" });
    }
  };
  app.post("/api/provider/bookings/:id/component-failed", isAuthenticated, handleOwnerBookingComponentFailed);
  app.post("/api/expert/bookings/:id/component-failed", isAuthenticated, handleOwnerBookingComponentFailed);

  // ── THE TRAVELER CANCELS ONE BUNDLE COMPONENT (Locked Decision 50, third paragraph, second sentence;
  // ledger `2026-09-16-bundle-component-traveler-cancel`; migration 309) ───────────────────────────
  //
  // "When the traveler voluntarily cancels an outstanding component, the component's allocated amount
  // follows the SNAPSHOTTED cancellation policy and deadline." The third component recorder, and the
  // only traveler-side one: the two rails above are the SELLER's answers (delivered / will not deliver).
  //
  // GATE: the session user must be the booking's TRAVELER (§14 — never a body field); a mismatch and
  // a missing booking answer the same undifferentiated 404 (§13 posture, the `/api/bookings/:id/cancel`
  // twin above). The component comes from the PATH. BODY IS A `.strict()` PICK (§19): an optional
  // free-text `reason` and NOTHING else — no status (the transition is this rail's), no percent, no
  // amount, no timestamp; an unknown key is REFUSED, not stripped.
  //
  // WHAT IT MAY CAUSE, all server-decided: the component flips `pending → cancelled` in ONE atomic
  // conditional with the parent `confirmed` in the same WHERE, pinning the snapshotted policy's
  // percent on the row; if that was the last answer outstanding and another component was delivered,
  // the parent moves to `partially_completed`, mints ONCE over the kept share (the retained remainder
  // of this cancel INCLUDED, named in the mint's basis) and settles — one Stripe refund of the refunded
  // allocation plus the same share of every traveler-paid fee, or NO Stripe call when the policy
  // yielded 0. If NOTHING was delivered, the PARENT IS CANCELLED by the same ONE writer the seller's
  // failure rail calls (ledger `2026-09-17-all-undelivered-parent`) — one atomic flip that also
  // releases the booking's claimed slot units once, then the EXISTING settlement — and the response
  // carries `allUndelivered`.
  //
  // WHAT IT REFUSES, by name (§13): a component no longer pending (`component_not_pending`, the current
  // state stated); a bundle with no per-component rows or no allocation (`bundle_component_states_
  // unavailable` / `allocation_missing` — nothing to apply a percent to, so no cancel at a guessed
  // share); a booking with NO purchase-time policy snapshot (`policy_snapshot_missing` — the tier the
  // traveler bought under is unknown, and the live listing is deliberately NOT read: that is the
  // retroactive tightening the snapshot exists to prevent). A refused cancel moves nothing; the
  // whole-row cancel rail and support remain.
  const componentCancelBody = z
    .object({
      reason: z.string().trim().max(500).optional(),
    })
    .strict();
  app.post("/api/bookings/:id/components/:componentServiceId/cancel", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const parsed = componentCancelBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          message: "Optionally say why you are cancelling this component (reason); nothing else is accepted.",
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      // R163: a bundle whose whole share a Stripe-dashboard refund already covered has nothing left to
      // cancel — the component settlement would attempt a second refund. Checked only for the
      // booking's own traveler, so a stranger still gets the recorder's one 404 below (LD 40).
      {
        const own = await storage.getServiceBooking(req.params.id);
        if (own && own.travelerId === userId) {
          const { isFullyRefundedOutOfBand, REFUNDED_OUT_OF_BAND_REFUSAL } = await import(
            "./services/out-of-band-refund.service"
          );
          if (await isFullyRefundedOutOfBand(own.id)) {
            return res.status(409).json({ ...REFUNDED_OUT_OF_BAND_REFUSAL });
          }
        }
      }
      const { recordBundleComponentCancellation } = await import("./services/booking-completion.service");
      const outcome = await recordBundleComponentCancellation({
        bookingId: req.params.id,
        componentServiceId: req.params.componentServiceId,
        travelerUserId: userId,
        reason: parsed.data.reason ?? null,
      });
      if (!outcome.recorded) {
        switch (outcome.reason) {
          case "booking_not_found":
          case "not_traveler":
            return res.status(404).json({ message: "Booking not found or not yours" });
          case "unknown_component":
            return res.status(404).json({ message: "That service is not one of this bundle's components.", reason: outcome.reason });
          case "rule_not_bundle":
            return res.status(409).json({
              message: "Only a bundle's components can be cancelled one at a time — cancel the booking itself instead.",
              reason: outcome.reason,
              ...(outcome.detail ? { detail: outcome.detail } : {}),
            });
          case "bundle_component_states_unavailable":
            return res.status(409).json({
              message: "This bundle was bought before per-component records existed, so a single component cannot be cancelled — cancel the booking itself, or contact support.",
              reason: outcome.reason,
            });
          case "allocation_missing":
            return res.status(409).json({
              message: "This bundle's purchase did not record a per-component allocation, so a component refund cannot be computed — cancel the booking itself, or contact support.",
              reason: outcome.reason,
            });
          case "policy_snapshot_missing":
            return res.status(409).json({
              message: "This booking did not record the cancellation policy it was bought under, so a component cannot be cancelled under it — cancel the booking itself, or contact support.",
              reason: outcome.reason,
            });
          case "component_not_pending":
            return res.status(409).json({
              message: "This component is no longer outstanding, so it cannot be cancelled.",
              reason: outcome.reason,
              currentStatus: outcome.currentStatus ?? null,
              ...(outcome.detail ? { detail: outcome.detail } : {}),
            });
        }
      }
      // The terms STATED, never estimated: the pinned percent, the allocation share coming back and the
      // share the seller retains. The fees follow at the same share when the bundle settles — that total
      // is the settlement's own pinned amount, present only when a settlement was attempted on this call.
      return res.json({
        cancelled: true,
        alreadyRecorded: outcome.alreadyRecorded,
        componentServiceId: outcome.componentServiceId,
        terms: outcome.terms,
        partiallyCompleted: outcome.partiallyCompleted,
        ...(outcome.settlement ? { settlement: outcome.settlement } : {}),
        // Ledger `2026-09-17-all-undelivered-parent`: present only when THIS cancel was the last answer
        // outstanding and nothing had been delivered — the parent cancel, its ONE slot release and the
        // money leg it drove (§13: never a zero-filled stub on the other branches).
        ...(outcome.allUndelivered ? { allUndelivered: outcome.allUndelivered } : {}),
        ...(outcome.parentOutcome ? { parentOutcome: outcome.parentOutcome } : {}),
        reason: outcome.reason,
        evidence: outcome.evidence,
      });
    } catch (err) {
      console.error("Traveler bundle component cancel error:", err);
      res.status(500).json({ message: "Failed to cancel the component" });
    }
  });

  // Update visa application status on a service booking (expert/provider action)
  app.patch("/api/service-bookings/:id/visa-status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.providerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      const VALID_VISA_STATUSES = ["pending", "submitted", "in_review", "approved", "rejected"];
      const { visaApplicationStatus, notes, documentChecklist } = req.body;
      if (!VALID_VISA_STATUSES.includes(visaApplicationStatus)) {
        return res.status(400).json({ message: "Invalid visa application status" });
      }
      const metadata: Record<string, any> = { visaApplicationStatus };
      if (notes !== undefined) metadata.visaStatusNotes = notes;
      if (documentChecklist !== undefined) {
        if (!Array.isArray(documentChecklist)) {
          return res.status(400).json({ message: "documentChecklist must be an array" });
        }
        metadata.documentChecklist = documentChecklist.map((item: any) => ({
          label: String(item.label || ""),
          checked: Boolean(item.checked),
        }));
      }
      metadata.visaStatusUpdatedAt = new Date().toISOString();
      const updated = await storage.updateServiceBookingMetadata(req.params.id, metadata);

      // Send notification to the traveler about the visa status change
      try {
        const service = await storage.getProviderServiceById(booking.serviceId);
        const serviceName = service?.title || "your visa application";
        const statusMessages: Record<string, string> = {
          pending: `Your visa application for ${serviceName} is being prepared.`,
          submitted: `Your visa application for ${serviceName} has been submitted to the embassy.`,
          in_review: `Your visa application for ${serviceName} is currently under review.`,
          approved: `Great news! Your visa application for ${serviceName} has been approved.`,
          rejected: `Your visa application for ${serviceName} has been rejected. Please contact your expert for next steps.`,
        };
        const statusTitles: Record<string, string> = {
          pending: "Visa Application: Pending",
          submitted: "Visa Application: Submitted",
          in_review: "Visa Application: Under Review",
          approved: "Visa Application: Approved",
          rejected: "Visa Application: Rejected",
        };
        await storage.createNotification({
          userId: booking.travelerId,
          type: "visa_status_update",
          title: statusTitles[visaApplicationStatus] || "Visa Application Update",
          message: statusMessages[visaApplicationStatus] || `Your visa application status has been updated to: ${visaApplicationStatus}.`,
          relatedId: booking.id,
          relatedType: "booking",
          data: { bookingId: booking.id, visaApplicationStatus, serviceName: service?.title },
        });
      } catch (notifErr) {
        console.error("Failed to create visa status notification:", notifErr);
      }

      res.json(updated ? sanitizeBookingForExpert(updated, (await getDbRole(req)) ?? 'provider', userId) : updated);
    } catch (err) {
      console.error("Visa status update error:", err);
      res.status(500).json({ message: "Failed to update visa status" });
    }
  });

  // Update traveler's document checklist checked state
  app.patch("/api/service-bookings/:id/document-checklist", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.travelerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      const { documentChecklist } = req.body;
      if (!Array.isArray(documentChecklist)) {
        return res.status(400).json({ message: "documentChecklist must be an array" });
      }
      const sanitized = documentChecklist.map((item: any) => ({
        label: String(item.label || ""),
        checked: Boolean(item.checked),
      }));
      const updated = await storage.updateServiceBookingMetadata(req.params.id, { documentChecklist: sanitized });
      res.json(updated);
    } catch (err) {
      console.error("Document checklist update error:", err);
      res.status(500).json({ message: "Failed to update document checklist" });
    }
  });

  // Cancellation refund preview (traveler action) — what the traveler gets back if they cancel
  // NOW, computed from the service's cancellation_policy_type + time-to-scheduled-start
  // (cancellation-policy.service.ts). The confirmation dialog in my-bookings.tsx shows this
  // before the traveler confirms, so there are no surprise deductions.
  app.get("/api/bookings/:id/cancel-preview", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { quoteCancellationForBooking } = await import("./services/cancellation-policy.service");
      const quote = await quoteCancellationForBooking(req.params.id);
      if (!quote || quote.travelerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      // The SAME list the cancel route below accepts a booking in, so the preview can never
      // offer a cancellation the route would refuse (§18 rule 1).
      const cancellable = isBookingCancellable(quote.bookingStatus);
      const { travelerId, bookingStatus, ...publicQuote } = quote;
      res.json({ ...publicQuote, cancellable, bookingStatus });
    } catch (err) {
      console.error("Cancel preview error:", err);
      res.status(500).json({ message: "Failed to compute cancellation preview" });
    }
  });

  // Cancel booking (traveler action). Enforces the service's cancellation policy: the refund
  // amount is server-derived from policy type + time-to-start — the same computation the
  // preview endpoint above shows the traveler. Non-refundable (and lapsed-window) cancellations
  // set status only; refundable ones also issue the policy-scaled Stripe refund.
  app.post("/api/bookings/:id/cancel", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getServiceBooking(req.params.id);
      if (!booking || booking.travelerId !== userId) {
        return res.status(404).json({ message: "Booking not found or not yours" });
      }
      // R163 (ledger `2026-09-27-dashboard-refund-reads-refunded`): a booking whose share a Stripe-
      // dashboard refund already covered reads "Refunded", whatever its row status. Refuse FIRST —
      // before the cancellable check (so the traveler is told the true reason) and before the ledger
      // reversal and the Stripe call below, which would be refused by Stripe after the ledger moved.
      {
        const { isFullyRefundedOutOfBand, REFUNDED_OUT_OF_BAND_REFUSAL } = await import(
          "./services/out-of-band-refund.service"
        );
        if (await isFullyRefundedOutOfBand(booking.id)) {
          return res.status(409).json({ ...REFUNDED_OUT_OF_BAND_REFUSAL });
        }
      }
      if (!isBookingCancellable(booking.status)) {
        return res.status(400).json({ message: "Cannot cancel this booking" });
      }
      const { reason } = req.body;

      const { quoteCancellationForBooking } = await import("./services/cancellation-policy.service");
      const quote = await quoteCancellationForBooking(req.params.id);
      if (!quote) return res.status(404).json({ message: "Booking not found or not yours" });

      const refundDue = quote.automaticRefundAllowed && quote.refundAmount > 0 && !!booking.stripePaymentIntentId;

      let refundResult: any = null;
      let updated: any;
      if (refundDue) {
        // RETRY-SAFE ORDER: refund BEFORE any terminal status write. refundServiceBooking's
        // atomic claim flips pending/confirmed → refunded; if Stripe fails it restores the
        // prior status and throws, so the booking stays cancellable and the traveler can
        // simply retry — no cancelled-but-unrefunded dead end.
        //
        // Ledger: same ledger-first order as POST /api/bookings/refund, but PROPORTIONAL —
        // a partial (e.g. 50%) refund reverses only the refunded fraction of platform
        // revenue, keeping the retained share recognised. Both reversals are idempotent
        // flips, so a Stripe failure + retry re-confirms them as no-ops. Earnings for a
        // pending/confirmed booking don't exist yet (they are created at completion), so a
        // full-fraction earnings reversal is only run for 100% refunds as a safety net —
        // never on a partial refund, where it would wrongly zero any retained share.
        // PR #1066: refuse BEFORE the ledger moves when a lost chargeback on this payment already
        // returned the money this refund would send — same options the refund below is given.
        {
          const { checkServiceBookingRefundPreflight, lostChargebackRefusalBody } = await import(
            "./services/lost-chargeback-guard.service"
          );
          // Ledger `2026-09-27-cancel-preview-equals-refund`: the SAME options the refund below takes.
          const { refundOptionsForQuote } = await import("./services/cancellation-policy.service");
          const guard = await checkServiceBookingRefundPreflight(req.params.id, refundOptionsForQuote(quote));
          if (!guard.allowed) return res.status(409).json(lostChargebackRefusalBody(guard));
        }
        const refundFraction = quote.refundPercent / 100;
        if (quote.refundPercent === 100) {
          await storage.reverseEarningsForBooking(req.params.id);
        }
        await storage.reversePlatformRevenueForBooking(req.params.id, new Date(), refundFraction);

        const { stripePaymentService } = await import("./services/stripe-payment.service");
        refundResult = await stripePaymentService.refundServiceBooking(
          req.params.id,
          reason || "requested_by_customer",
          // Ruling 2026-09-02-traveler-fee-refundability: a TRAVELER cancellation refunds the
          // traveler service fee at the SAME cancellation-tier % as the booking. The booking share
          // and the fee percent come from the quote the traveler was SHOWN (ledger
          // `2026-09-27-cancel-preview-equals-refund`), so Stripe is asked for `quote.refundAmount`.
          (await import("./services/cancellation-policy.service")).refundOptionsForQuote(quote),
        );

        // Refund issued (status now 'refunded' — set by refundServiceBooking only after Stripe
        // returned the refund, R163 amendment) — stamp the cancellation audit fields without
        // touching the terminal status.
        const { db } = await import("./db");
        const { sql } = await import("drizzle-orm");
        await db.execute(sql`
          UPDATE service_bookings
          SET cancelled_at = NOW(), cancellation_reason = ${reason ?? null}, updated_at = NOW()
          WHERE id = ${req.params.id}
        `);
        updated = await storage.getServiceBooking(req.params.id);

        const { revertPurchasedItemsForBooking } = await import("./services/item-routing.service");
        await revertPurchasedItemsForBooking(req.params.id);
      } else {
        // No automatic refund (non-refundable policy, lapsed window, or nothing charged) —
        // a plain status cancellation, exactly what the preview told the traveler.
        // §18b — THE TRANSITION IS THE GUARD, not the pre-check at the top of this handler.
        // That read and this write are separated by an awaited policy quote, so a concurrent
        // cancellation, a provider status flip or a late paid signal can move the row in
        // between: a check-then-update is the TOCTOU bug, never the guard. The from-state list
        // is the SAME one the pre-check reads (§18 rule 1), so the two can never disagree, and
        // a row that has left a cancellable state writes NOTHING and comes back undefined.
        // The refund branch above already carried its atomic claim inside
        // `refundServiceBooking`; this branch had none.
        updated = await storage.updateServiceBookingStatus(
          req.params.id,
          "cancelled",
          reason,
          BOOKING_CANCELLABLE_FROM_STATUSES,
        );
        if (!updated) {
          // §13: the row moved under us. Say so — never report a cancellation that did not
          // happen, and never write the notification or the refund line for one.
          return res.status(409).json({ message: "This booking is no longer cancellable" });
        }
      }

      // In-app receipt — no silent state changes, even for traveler-initiated actions.
      try {
        await storage.createNotification({
          userId,
          type: "booking_cancelled",
          title: refundResult
            ? `Booking cancelled — $${quote.refundAmount.toFixed(2)} refund issued`
            : "Booking cancelled",
          message: refundResult
            ? `Your booking ${updated?.trackingNumber ?? ""} was cancelled. A ${quote.refundPercent}% refund of $${quote.refundAmount.toFixed(2)} has been issued to your original payment method.`
            : `Your booking ${updated?.trackingNumber ?? ""} was cancelled. ${quote.message}`,
          relatedId: req.params.id,
          relatedType: "booking",
          data: { bookingId: req.params.id, refundAmount: refundResult ? quote.refundAmount : 0, cancelledBy: "traveler" },
        });
      } catch (notifyErr) {
        console.error("Failed to write traveler cancellation notification:", notifyErr);
      }

      // Ledger 2026-09-24-earner-email-notifications: the SELLER was never told a traveler
      // cancelled. Once (the booking id is the dedupe key), in-app and on their own email consent.
      // Ancillary — never fails the cancellation that already committed (§15b).
      if (booking.providerId) {
        const sellerId = booking.providerId;
        void (async () => {
          try {
            const { sendActivityEmail, displayNameOf, earnerConsolePath } = await import("./services/activity-email.service");
            const seller = await storage.getUser(sellerId);
            const service = booking.serviceId ? await storage.getProviderServiceById(booking.serviceId) : undefined;
            const actorName = await displayNameOf(userId);
            const { inserted } = await storage.createNotificationOnce({
              userId: sellerId,
              type: "traveler_cancelled",
              title: "Booking cancelled by the traveler",
              message: `${actorName ?? "A traveler"} cancelled booking ${updated?.trackingNumber ?? ""}${service?.serviceName ? ` for ${service.serviceName}` : ""}.`,
              relatedId: req.params.id,
              relatedType: "booking",
              data: { bookingId: req.params.id, workspacePath: earnerConsolePath(seller?.role, "bookings") },
              dedupeKey: `traveler-cancelled:${req.params.id}`,
            } as any);
            if (inserted) {
              await sendActivityEmail({
                recipientId: sellerId,
                kind: "booking_cancelled",
                actorName,
                subject: service?.serviceName ?? null,
                destination: "bookings",
              });
            }
          } catch (err) {
            console.error("[cancel] seller notify failed (non-fatal):", err);
          }
        })();
      }

      res.json({
        ...updated,
        refund: {
          policyType: quote.policyType,
          refundPercent: quote.refundPercent,
          refundAmount: refundResult ? quote.refundAmount : 0,
          message: quote.message,
          issued: !!refundResult,
        },
      });
    } catch (err) {
      console.error("Cancel booking error:", err);
      res.status(500).json({ message: "Failed to cancel booking" });
    }
  });

  // === Notifications Routes ===

  // === Service Reviews Routes ===
  
  // Provider responds to a review
  app.post("/api/expert/reviews/:id/respond", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const review = await storage.getServiceReview(req.params.id);
      if (!review || review.providerId !== userId) {
        return res.status(404).json({ message: "Review not found or not for your service" });
      }
      const { responseText } = req.body;
      if (!responseText) {
        return res.status(400).json({ message: "Response text required" });
      }
      const updated = await storage.addReviewResponse(req.params.id, responseText);
      res.json(updated);
    } catch (err) {
      res.status(500).json({ message: "Failed to respond to review" });
    }
  });

  // Get expert's analytics/stats
  app.get("/api/expert/analytics", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const services = await storage.getProviderServicesByStatus(userId);
    const bookings = await storage.getServiceBookings({ providerId: userId });
    
    const totalRevenue = services.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
    const totalBookings = services.reduce((sum, s) => sum + (s.bookingsCount || 0), 0);
    const avgRating = services.filter(s => s.averageRating).reduce((sum, s, _, arr) => 
      sum + Number(s.averageRating) / arr.length, 0
    );
    
    const pendingBookings = bookings.filter(b => b.status === "pending").length;
    const completedBookings = bookings.filter(b => b.status === "completed").length;
    
    res.json({
      totalServices: services.length,
      activeServices: services.filter(s => s.status === "active").length,
      draftServices: services.filter(s => s.status === "draft").length,
      pausedServices: services.filter(s => s.status === "paused").length,
      totalRevenue,
      totalBookings,
      averageRating: avgRating || null,
      pendingBookings,
      completedBookings,
    });
  });

  app.get("/api/expert/dashboard", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const services = await storage.getProviderServicesByStatus(userId);
      const bookings = await storage.getServiceBookings({ providerId: userId });
      const earnings = await storage.getExpertEarnings(userId);
      const form = await storage.getLocalExpertForm(userId);
      const totalRevenue = services.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
      const totalBookings = services.reduce((sum, s) => sum + (s.bookingsCount || 0), 0);
      const completedBookings = bookings.filter(b => b.status === "completed");
      const pendingBookings = bookings.filter(b => b.status === "pending");
      // Routing/payout eligibility flags — consumed by expert/dashboard.tsx (PayoutBanner) and the
      // admin QA-checklist L3 assertion. Ported from the (now-removed) dark experts.routes.ts twin.
      const approvalStatus = form?.status ?? null;
      const stripeConnectStatus = (form as any)?.stripeConnectStatus ?? "not_started";
      res.json({
        summary: { totalRevenue, totalBookings, completedBookings: completedBookings.length, pendingBookings: pendingBookings.length },
        services: services.map(s => ({ id: s.id, serviceName: s.serviceName, status: s.status, bookingsCount: s.bookingsCount, totalRevenue: s.totalRevenue })),
        recentEarnings: earnings.slice(0, 10),
        approvalStatus,
        stripeConnectStatus,
        isRoutingEligible: approvalStatus === "approved",
        isPayable: stripeConnectStatus === "complete",
      });
    } catch (err) {
      console.error("Expert dashboard error:", err);
      res.status(500).json({ message: "Failed to fetch dashboard" });
    }
  });

  // GET /api/provider/dashboard REMOVED (Punchlist Phase 3): orphaned handler, zero client
  // callers (grepped client/src for both the API path and any queryKey referencing it — none).
  // The real provider dashboard page (client/src/pages/provider/dashboard.tsx) reads
  // /api/provider/analytics/dashboard instead. Left in the PROVIDER_SELF_SERVICE_PREFIXES
  // role-gate list above (line ~600) since that list is a harmless prefix guard, not a route
  // registration — an absent path never reaches it.

  // Get comprehensive expert analytics dashboard data
  app.get("/api/expert/analytics/dashboard", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const services = await storage.getProviderServicesByStatus(userId);
      const bookings = await storage.getServiceBookings({ providerId: userId });
      const earnings = await storage.getExpertEarnings(userId);
      const templates = await storage.getExpertTemplates({ expertId: userId });
      
      // Get expert's profile for selected services and specializations
      const expertProfile = await storage.getLocalExpertForm(userId);
      const selectedServicesAtSignup = (expertProfile?.selectedServices as string[]) || [];
      const expertSpecializations = (expertProfile?.specializations as string[]) || [];
      const expertDestinations = (expertProfile?.destinations as string[]) || [];
      
      // Calculate key metrics
      const totalRevenue = services.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
      const totalBookings = services.reduce((sum, s) => sum + (s.bookingsCount || 0), 0);
      const avgRating = services.filter(s => s.averageRating).reduce((sum, s, _, arr) => 
        sum + Number(s.averageRating) / arr.length, 0
      ) || 0;
      
      const completedBookings = bookings.filter(b => b.status === "completed");
      const pendingBookings = bookings.filter(b => b.status === "pending");
      const confirmedBookings = bookings.filter(b => b.status === "confirmed");
      
      // Template analytics
      const publishedTemplates = templates.filter(t => t.isPublished);
      const templateRevenue = earnings
        .filter(e => e.type === "template_sale")
        .reduce((sum, e) => sum + Number(e.amount || 0), 0);
      
      // Calculate conversion metrics
      const inquiryCount = bookings.length;
      const conversionRate = inquiryCount > 0 ? (completedBookings.length / inquiryCount) * 100 : 0;
      
      // Revenue by service type
      const revenueByService = services.reduce((acc: any[], s) => {
        const revenue = Number(s.totalRevenue || 0);
        if (revenue > 0) {
          acc.push({
            service: s.serviceName || "Unnamed Service",
            revenue,
            bookings: s.bookingsCount || 0,
            percentage: totalRevenue > 0 ? (revenue / totalRevenue) * 100 : 0
          });
        }
        return acc;
      }, []).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
      
      // Conversion funnel — only stages backed by a REAL count. Phase 1 (lane
      // partner-demand-data) removed the two fabricated top-of-funnel stages that multiplied
      // the booking count by invented ratios: no impressions or quotes are captured yet, so
      // inventing them is dishonest (§13). The honest funnel is inquiries → booked → completed.
      const inquiriesStarted = totalBookings;
      const bookingsMade = completedBookings.length + confirmedBookings.length;

      const conversionFunnel = [
        { stage: "Inquiries", count: inquiriesStarted, percent: 100 },
        { stage: "Booked", count: bookingsMade, percent: inquiriesStarted > 0 ? (bookingsMade / inquiriesStarted) * 100 : 0 },
        { stage: "Completed", count: completedBookings.length, percent: bookingsMade > 0 ? (completedBookings.length / bookingsMade) * 100 : 0 },
      ];
      
      // Benchmarks — Phase 1 / R4 (lane partner-demand-data). The fabricated comparison
      // TARGETS (the hardcoded response-time, conversion-rate, rating and booking-value goals)
      // and the verdicts they drove (excellent/good/needs_improvement) are removed: each was
      // an invented constant, not a real pooled comparison. Real targets return ONLY via the
      // §10 pooled category-aggregate
      // with the 5-floor (FOLLOWUPS, not this lane). Each metric now shows its REAL value with
      // no invented verdict; status is "no_data" only when there is genuinely no data — the
      // client renders that as "No data yet" (D5/§13 pattern) and shows no badge otherwise.
      // The hardcoded `responseTime` metric is deleted outright — nothing measures it yet.
      const benchmarks = {
        conversionRate: {
          value: `${conversionRate.toFixed(0)}%`,
          status: inquiryCount === 0 ? "no_data" : "no_benchmark",
        },
        avgRating: {
          value: avgRating.toFixed(1),
          status: avgRating === 0 ? "no_data" : "no_benchmark",
        },
        avgBookingValue: {
          value: `$${totalBookings > 0 ? (totalRevenue / totalBookings).toFixed(0) : 0}`,
          status: totalBookings === 0 ? "no_data" : "no_benchmark",
        },
      };

      // Client lifetime value — DELETED (Phase 1). Every figure was fabricated: the ×1.8
      // multiplier on average revenue, a hardcoded repeatRate of 35, and avgBookingsPerClient
      // of 1.8. Nothing computes lifetime value yet, so the block returns no_data and its
      // client card renders "No data yet" rather than an invented dollar figure (§13).
      const clientLifetimeValue = { status: "no_data" as const };

      // Track which selected services have been created vs pending.
      //
      // Gap 10 (ledger `2026-09-04-earn-contained-fixes`): `local_expert_forms.selected_services`
      // holds `expert_service_offerings` IDS — the application wizard toggles `offering.id`, not a
      // name — and this block compared those UUIDs against `provider_services.serviceName`. A UUID
      // never matches a service name, so EVERY selection reported "pending" forever, including the
      // ones `addExpertSelectedService` had already turned into real listings. ONE join resolves
      // the ids to the catalog names the created listings actually carry.
      //
      // §13: an id the catalog no longer holds is OMITTED rather than reported as pending —
      // nothing here can say what the expert picked, and "pending" would be a claim.
      const selectedOfferingRows = selectedServicesAtSignup.length > 0
        ? await db.select({ id: expertServiceOfferings.id, name: expertServiceOfferings.name })
            .from(expertServiceOfferings)
            .where(inArray(expertServiceOfferings.id, selectedServicesAtSignup))
        : [];
      const offeringNameById = new Map(selectedOfferingRows.map(r => [r.id, r.name]));
      // `.filter(Boolean)`: an unnamed listing would make `needle.includes("")` true and mark
      // every selection "created".
      const createdServiceNames = services.map(s => (s.serviceName || "").toLowerCase()).filter(Boolean);
      const serviceAlignment = selectedServicesAtSignup.flatMap(selected => {
        const name = offeringNameById.get(selected);
        if (!name) return [];
        const needle = name.toLowerCase();
        return [{
          name,
          status: createdServiceNames.some(cs => cs.includes(needle) || needle.includes(cs))
            ? "created"
            : "pending",
        }];
      });
      
      res.json({
        expertProfile: {
          selectedServices: selectedServicesAtSignup,
          specializations: expertSpecializations,
          destinations: expertDestinations,
          city: expertProfile?.city,
          country: expertProfile?.country
        },
        serviceAlignment,
        summary: {
          totalRevenue,
          totalBookings,
          avgRating,
          activeServices: services.filter(s => s.status === "active").length,
          publishedTemplates: publishedTemplates.length,
          templateRevenue,
          pendingBookings: pendingBookings.length,
          completedBookings: completedBookings.length,
        },
        keyMetrics: benchmarks,
        conversionFunnel,
        revenueByService,
        clientLifetimeValue,
        earnings: earnings.slice(0, 10)
      });
    } catch (err) {
      console.error("Error fetching expert analytics dashboard:", err);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Get market intelligence for experts - filtered by their markets
  app.get("/api/expert/market-intelligence", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      // Get expert's profile to find their markets/destinations
      const expertProfile = await storage.getLocalExpertForm(userId);
      const expertDestinations = (expertProfile?.destinations as string[]) || [];
      const expertCity = expertProfile?.city;
      const expertCountry = expertProfile?.country;
      
      // Fetch all trending destinations from TravelPulse
      const allTrending = await db.select().from(travelPulseTrending).limit(50);
      const allCities = await db.select().from(travelPulseCities).limit(20);
      const allHappeningNow = await db
        .select()
        .from(travelPulseHappeningNow)
        .where(visibleHappeningNowCondition())
        .limit(20);
      
      // Filter trending to match expert's markets
      let filteredTrending = allTrending;
      if (expertDestinations.length > 0 || expertCity || expertCountry) {
        const marketKeywords = [...expertDestinations, expertCity, expertCountry].filter(Boolean).map(s => s?.toLowerCase());
        filteredTrending = allTrending.filter(t => {
          const destLower = (t.destinationName || "").toLowerCase();
          const cityLower = (t.city || "").toLowerCase();
          const countryLower = (t.country || "").toLowerCase();
          return marketKeywords.some(keyword => 
            destLower.includes(keyword!) || cityLower.includes(keyword!) || countryLower.includes(keyword!)
          );
        });
        // Phase 1: no global "show anything" fallback. An expert with no market match sees
        // an honestly empty list, never another market's trending (§13).
      }
      
      // Filter cities to match expert's markets
      let filteredCities = allCities;
      if (expertDestinations.length > 0 || expertCity || expertCountry) {
        const marketKeywords = [...expertDestinations, expertCity, expertCountry].filter(Boolean).map(s => s?.toLowerCase());
        filteredCities = allCities.filter(c => {
          const cityLower = (c.cityName || "").toLowerCase();
          const countryLower = (c.country || "").toLowerCase();
          return marketKeywords.some(keyword => 
            cityLower.includes(keyword!) || countryLower.includes(keyword!)
          );
        });
        // Phase 1: no global-fallback (§13).
      }
      
      // Filter happening now to match expert's markets
      let filteredHappeningNow = allHappeningNow;
      if (expertDestinations.length > 0 || expertCity || expertCountry) {
        const marketKeywords = [...expertDestinations, expertCity, expertCountry].filter(Boolean).map(s => s?.toLowerCase());
        filteredHappeningNow = allHappeningNow.filter(h => {
          const cityLower = (h.city || "").toLowerCase();
          return marketKeywords.some(keyword => cityLower.includes(keyword!));
        });
        // Phase 1: no global-fallback (§13).
      }
      
      // Seasonal demand — DELETED (Phase 1 / lane partner-demand-data). The entire hardcoded
      // per-region demand table (fixed demandIncrease / suggestedRateIncrease constants), its
      // keyword-match loop, and its "show the first 4 regardless of market" fallback were
      // fabricated: no seasonal demand is computed
      // anywhere. Returned empty so the client renders an honest empty state (§13). Real
      // seasonal signal, if built, comes from the demand rollup (Phase 3.6 / trend lane),
      // never a literal table here.
      const seasonalDemand: any[] = [];

      res.json({
        expertMarkets: {
          destinations: expertDestinations,
          city: expertCity,
          country: expertCountry
        },
        trending: filteredTrending.slice(0, 10).map(t => ({
          destination: t.destinationName,
          score: t.trendScore || 0,
          reason: t.triggerEvent || "Trending destination",
          category: t.destinationType || "destination"
        })),
        cities: filteredCities.slice(0, 5).map(c => ({
          name: c.cityName,
          country: c.country,
          bestTimeToVisit: c.aiBestTimeToVisit || "Year-round",
          summary: c.aiTravelTips || "Explore this destination"
        })),
        happeningNow: filteredHappeningNow.slice(0, 5).map(h => ({
          title: h.title,
          type: h.eventType,
          location: h.city,
          urgency: h.crowdLevel || "moderate"
        })),
        seasonalDemand
      });
    } catch (err) {
      console.error("Error fetching market intelligence:", err);
      res.status(500).json({ message: "Failed to fetch market intelligence" });
    }
  });

  // === Service Recommendation Engine API Endpoints ===

  // Get service recommendations for experts based on TravelPulse trends
  app.get("/api/recommendations/expert", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const limit = parseInt(req.query.limit as string) || 10;
      
      // Get expert's profile to find their markets/destinations
      const expertProfile = await storage.getLocalExpertForm(userId);
      const expertDestinations = (expertProfile?.destinations as string[]) || [];
      const expertCity = expertProfile?.city;
      
      // Build cities list from expert's markets
      const cities = expertDestinations.length > 0 
        ? expertDestinations 
        : expertCity ? [expertCity] : [];
      
      if (cities.length === 0) {
        return res.json({ 
          recommendations: [],
          message: "Set your destination markets in your expert profile to receive recommendations" 
        });
      }

      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      const recommendations = await serviceRecommendationEngine.getExpertRecommendations(userId, cities, limit);
      
      res.json({ recommendations });
    } catch (err) {
      console.error("Error fetching expert recommendations:", err);
      res.status(500).json({ message: "Failed to fetch recommendations" });
    }
  });

  // Get service recommendations for providers
  app.get("/api/recommendations/provider", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const limit = parseInt(req.query.limit as string) || 10;
      
      // Get provider's service locations
      const services = await storage.getProviderServicesByStatus(userId);
      const locations = Array.from(new Set(services.map(s => s.location).filter((l): l is string => Boolean(l))));
      const location = locations[0] || (req.query.city as string);
      
      if (!location) {
        return res.json({ 
          recommendations: [],
          message: "Create a service or specify a city to receive recommendations" 
        });
      }

      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      const recommendations = await serviceRecommendationEngine.getProviderRecommendations(userId, location, limit);
      
      res.json({ recommendations, location });
    } catch (err) {
      console.error("Error fetching provider recommendations:", err);
      res.status(500).json({ message: "Failed to fetch recommendations" });
    }
  });

  // Get service recommendations for users (trip planning)
  app.get("/api/recommendations/user", async (req, res) => {
    try {
      const city = req.query.city as string | undefined;
      const experienceType = req.query.experienceType as string | undefined;
      const preferences = req.query.preferences ? (req.query.preferences as string).split(",") : undefined;
      const limit = parseInt(req.query.limit as string) || 10;
      const userId = getUserId(req)! || "anonymous";
      
      // If no city provided, return trending destinations as recommendations
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      
      if (!city) {
        // Return general trending recommendations without city filter
        const recommendations = await serviceRecommendationEngine.getTrendingRecommendations(experienceType, limit);
        return res.json({ recommendations, message: "Showing trending destinations" });
      }

      const prefs = preferences || (experienceType ? [experienceType] : undefined);
      // The additive `packages` field is RETIRED with the expert-template lane
      // (ledger 2026-09-03-expert-templates-consumer-sunset). Consumers always read
      // `.recommendations`; nothing else changes here.
      const recommendations = await serviceRecommendationEngine.getUserRecommendations(userId, city, prefs, limit);

      res.json({ recommendations, city });
    } catch (err) {
      console.error("Error fetching user recommendations:", err);
      res.status(500).json({ message: "Failed to fetch recommendations" });
    }
  });

  // Get market intelligence for a city
  app.get("/api/recommendations/market-intelligence/:city", async (req, res) => {
    try {
      const { city } = req.params;
      
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      const intelligence = await serviceRecommendationEngine.getMarketIntelligence(city);
      
      res.json(intelligence);
    } catch (err) {
      console.error("Error fetching market intelligence:", err);
      res.status(500).json({ message: "Failed to fetch market intelligence" });
    }
  });

  // Get seasonal opportunities
  app.get("/api/recommendations/seasonal/:city", async (req, res) => {
    try {
      const { city } = req.params;
      const month = req.query.month ? parseInt(req.query.month as string) : undefined;
      
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      const opportunities = await serviceRecommendationEngine.getSeasonalOpportunities(city, month);
      
      res.json({ opportunities, city, month: month || new Date().getMonth() + 1 });
    } catch (err) {
      console.error("Error fetching seasonal opportunities:", err);
      res.status(500).json({ message: "Failed to fetch seasonal opportunities" });
    }
  });

  // Refresh demand signals for a city (authenticated users only for now)
  app.post("/api/recommendations/refresh/:city", isAuthenticated, async (req, res) => {
    try {
      const { city } = req.params;
      const country = req.query.country as string;
      
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      const count = await serviceRecommendationEngine.refreshDemandSignalsForCity(city);
      
      res.json({ message: `Generated ${count} demand signals for ${city}`, count });
    } catch (err) {
      console.error("Error refreshing demand signals:", err);
      res.status(500).json({ message: "Failed to refresh demand signals" });
    }
  });

  // Record recommendation conversion (when user acts on a recommendation)
  app.post("/api/recommendations/:id/convert", isAuthenticated, async (req, res) => {
    try {
      const { id } = req.params;
      const userId = getUserId(req)!;
      
      // Validate request body
      const conversionSchema = z.object({
        conversionType: z.string().min(1, "Conversion type is required"),
        resultId: z.string().optional(),
        revenueGenerated: z.number().optional(),
      });
      
      const validatedBody = conversionSchema.safeParse(req.body);
      if (!validatedBody.success) {
        return res.status(400).json({ message: "Invalid request body", errors: validatedBody.error.errors });
      }
      
      const { conversionType, resultId, revenueGenerated } = validatedBody.data;
      
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      await serviceRecommendationEngine.recordConversion(id, userId, conversionType, resultId, revenueGenerated);
      
      res.json({ message: "Conversion recorded" });
    } catch (err) {
      console.error("Error recording conversion:", err);
      res.status(500).json({ message: "Failed to record conversion" });
    }
  });

  // Dismiss a recommendation
  app.post("/api/recommendations/:id/dismiss", isAuthenticated, async (req, res) => {
    try {
      const { id } = req.params;
      
      const { serviceRecommendationEngine } = await import("./services/recommendation.service");
      await serviceRecommendationEngine.dismissRecommendation(id);
      
      res.json({ message: "Recommendation dismissed" });
    } catch (err) {
      console.error("Error dismissing recommendation:", err);
      res.status(500).json({ message: "Failed to dismiss recommendation" });
    }
  });

  // Get provider analytics dashboard
  app.get("/api/provider/analytics/dashboard", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const services = await storage.getProviderServicesByStatus(userId);
      const bookings = await storage.getServiceBookings({ providerId: userId });
      
      const totalRevenue = services.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
      const totalBookings = services.reduce((sum, s) => sum + (s.bookingsCount || 0), 0);
      const avgRating = services.filter(s => s.averageRating).reduce((sum, s, _, arr) => 
        sum + Number(s.averageRating) / arr.length, 0
      ) || 0;
      
      const completedBookings = bookings.filter(b => b.status === "completed");
      // Ledger 90 (FP-5, X1): the ONE shared predicate (shared/booking-visibility.ts), so this
      // tile, Today's Action Items and the Inbox queue count the same rows. `payment_pending` is
      // excluded BY RULE — an unauthorized §15b claim is not provider-actionable (§18b) — and is
      // reported separately, additively, so the surface can disclose it without banking it.
      const pendingBookings = bookings.filter(b => isActionableBooking(b.status));
      const awaitingPaymentBookings = bookings.filter(b => isProvisionalBooking(b.status));

      // Monthly breakdown from real booking data
      const now = new Date();
      const monthlyRevenue = Array.from({ length: 6 }, (_, i) => {
        const date = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
        const nextDate = new Date(now.getFullYear(), now.getMonth() - (5 - i) + 1, 1);
        const month = date.toLocaleString('en-US', { month: 'short' });
        const monthBookings = bookings.filter(b => {
          if (!b.createdAt) return false;
          const d = new Date(b.createdAt);
          return d >= date && d < nextDate && b.status === 'completed';
        });
        return {
          month,
          revenue: monthBookings.reduce((sum, b) => sum + Number(b.totalAmount || 0), 0),
          bookings: monthBookings.length,
        };
      });
      
      // Service performance
      const servicePerformance = services.map(s => ({
        id: s.id,
        title: s.serviceName || "Unnamed Service",
        revenue: Number(s.totalRevenue || 0),
        bookings: s.bookingsCount || 0,
        rating: Number(s.averageRating || 0),
        status: s.status
      })).sort((a, b) => b.revenue - a.revenue);

      // Benchmarks (§13 fix — the previous `categoryAvg: 280, topPerformerAvg: 450` were
      // fabricated literals). "Primary category" = the categoryId most common among the
      // provider's OWN listings (mode, ties broken by first-seen); a provider with no
      // categorized listings has no category to benchmark against, hence no_data.
      // Comparison pool: OTHER providers' approved+active, priced listings in that same
      // category (this provider's own rows are excluded — comparing yourself to yourself
      // isn't a benchmark). categoryAvg = plain mean price. topPerformerAvg = the average
      // price of listings at/above the 75th percentile ("top quartile average" — a top
      // performer's typical price, not just the boundary value). Below a 5-listing sample
      // the numbers are too noisy to be honest, so we return a `no_data` status with NO
      // numbers rather than a fabricated fallback (§13).
      const categoryCounts = new Map<string, number>();
      for (const s of services) {
        if (s.categoryId) categoryCounts.set(s.categoryId, (categoryCounts.get(s.categoryId) || 0) + 1);
      }
      let primaryCategoryId: string | null = null;
      let primaryCategoryCount = 0;
      for (const [catId, cnt] of Array.from(categoryCounts.entries())) {
        if (cnt > primaryCategoryCount) {
          primaryCategoryId = catId;
          primaryCategoryCount = cnt;
        }
      }

      let benchmarkSampleSize = 0;
      let benchmarkCategoryAvg: number | null = null;
      let benchmarkTopPerformerAvg: number | null = null;
      if (primaryCategoryId) {
        const statsResult = await db.execute(sql`
          WITH priced AS (
            SELECT price::numeric AS price
            FROM provider_services
            WHERE category_id = ${primaryCategoryId}
              AND approval_status = 'approved'
              AND status = 'active'
              AND user_id != ${userId}
              AND price IS NOT NULL
          ),
          stats AS (
            SELECT
              COUNT(*)::int AS sample_size,
              AVG(price) AS category_avg,
              percentile_cont(0.75) WITHIN GROUP (ORDER BY price) AS p75
            FROM priced
          )
          SELECT
            s.sample_size,
            s.category_avg,
            (SELECT AVG(price) FROM priced WHERE price >= s.p75) AS top_quartile_avg
          FROM stats s
        `);
        const row = statsResult.rows?.[0] as any;
        benchmarkSampleSize = row ? Number(row.sample_size) || 0 : 0;
        if (benchmarkSampleSize >= 5) {
          benchmarkCategoryAvg = row.category_avg !== null ? Math.round(Number(row.category_avg)) : null;
          benchmarkTopPerformerAvg = row.top_quartile_avg !== null ? Math.round(Number(row.top_quartile_avg)) : null;
        }
      }
      const benchmarkStatus = benchmarkSampleSize >= 5 ? "ok" : "no_data";

      res.json({
        summary: {
          totalRevenue,
          totalBookings,
          avgRating,
          activeServices: services.filter(s => s.status === "active").length,
          pendingBookings: pendingBookings.length,
          // Ledger 90 (FP-5, X1): additive — provisional §15b claims, counted separately so the
          // console can DISCLOSE them without any surface treating them as actionable or as money.
          awaitingPaymentBookings: awaitingPaymentBookings.length,
          completedBookings: completedBookings.length,
        },
        monthlyRevenue,
        servicePerformance,
        benchmarks: {
          avgBookingValue: totalBookings > 0 ? totalRevenue / totalBookings : 0,
          // status/sampleSize are additive; categoryAvg/topPerformerAvg keep their names but
          // are null (never a fabricated number) when status is "no_data".
          status: benchmarkStatus,
          sampleSize: benchmarkSampleSize,
          categoryAvg: benchmarkCategoryAvg,
          topPerformerAvg: benchmarkTopPerformerAvg,
        }
      });
    } catch (err) {
      console.error("Error fetching provider analytics:", err);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // === Cart Routes ===

  // Get cart items
  app.get("/api/cart", isAuthenticated, async (req, res) => {
    try {
    const userId = getUserId(req)!;
    const rawSlug = req.query.experience as string | undefined;
    const experienceSlug = rawSlug ? resolveSlug(rawSlug) : undefined;
    const scopedTripId = typeof req.query.tripId === "string" && req.query.tripId ? req.query.tripId : null;
    const cartItems = await storage.getCartItems(userId, experienceSlug);
    // The plan band reads only this plan's projected lines. Existing callers send no tripId and get
    // the whole cart exactly as before.
    const items = scopedTripId
      ? cartItems.filter((item: any) => String(item.tripId ?? "") === scopedTripId)
      : cartItems;

    // Per-item commission lookup — matches the logic in /api/checkout so the
    // quoted fee never diverges from the charged fee.
    const distinctIds = Array.from(new Set(
      items.filter(i => i.service?.categoryId).map(i => i.service!.categoryId as string)
    ));
    const cartCatMap = new Map<string, string>(); // categoryId → fee-config slug
    if (distinctIds.length > 0) {
      const catRows = await db.select({ id: serviceCategories.id, slug: serviceCategories.slug })
        .from(serviceCategories)
        .where(inArray(serviceCategories.id, distinctIds));
      for (const row of catRows) {
        cartCatMap.set(row.id, serviceCategorySlugToFeeCategory(row.slug));
      }
    }

    // FP-4 filed follow-up (parity): the quote previously omitted the provider-source rate
    // branch, the insurance leg, and the booking_concierge facilitation fee that /api/checkout
    // charges — so a cart with those items quoted LOWER than the eventual charge. Mirror all
    // three legs so the quoted fee never diverges from the charged fee (R3 disclosure posture).
    // Which lines sell `booking_concierge` — the SAME resolver /api/checkout and the fee preview
    // call (ledger `2026-09-12-offering-key-is-canonical`), so this quote cannot classify a cart
    // one way and the charge another. Reads the listing's own `expert_offering_type_key`
    // (migration 292), which since migration 296 is the only offering column there is (ledger
    // `2026-09-15-offering-key-id-drop`). No rate and no amount is decided there.
    const cartConciergeLines = await resolveBookingConciergeItems(
      items.map(i => i.service ?? null),
    );
    const cartHasConcierge = cartConciergeLines.hasAny;
    const cartConciergeRate = cartHasConcierge ? await getConciergeBookingRate() : 0;
    // Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`): the SAME per-booking cap
    // /api/checkout and /api/cart/fee-preview read — this live cart total cannot quote higher
    // than the eventual charge.
    const cartConciergeCap = cartHasConcierge ? await getConciergeBookingCap() : null;

    // -- s13 ON THE TOTALS (ledger `2026-09-13-cart-priceless-gap`) ---------------------------
    // The add rails now refuse a priceless listing, but rows added BEFORE this landed are still
    // on disk, and a seller may unpublish a price after an add. Those rows are NOT deleted (see
    // the ledger row: a row that was added was added, and we cannot know it was priceless then),
    // so this read must not keep telling the old lie. `resolveItemBaseAmount` reads
    // `parseFloat(service.price || "0")`, which prices such a line at 0 -- indistinguishable
    // from a genuinely free one. It still contributes nothing to the total, because there is no
    // number to contribute; what changes is that the response NAMES the lines it could not
    // price, so the surface can say "this line has no price" instead of "$0.00".
    //
    // SCOPED TO THE V-11 CLASS ONLY: a row that names a `provider_services` listing whose price
    // is absent or non-positive, through the SAME `hasPublishedPrice` the add rails use (s18
    // rule 1). A content row (a gem, a hotel card) names no listing and is deliberately NOT in
    // this set -- it has no catalog price to publish, which is a different fact.
    //
    // PRESENT-ONLY-WHEN-SET: a fully-priced cart's response is byte-identical to before.
    const unpriceableItemIds = items
      .filter((i) => i.service && !hasPublishedPrice(i.service.price))
      .map((i) => i.id as string);

    // Ledger `2026-09-25-checkout-request-mode`: a line whose listing the SELLER must accept
    // (resolved `request`/`hidden`, or a `custom_quote`) is refused at checkout, so this quote must
    // not state a charge for it (s13). It is NAMED — never deleted on the traveler's behalf — and
    // skipped in the totals below. Same predicate as the add rails and checkout (s18 rule 1).
    // PRESENT-ONLY-WHEN-SET: an all-instant cart's response is byte-identical to before.
    const cartRequestOnly = await requestOnlyCartLines(items as any[]);

    let subtotal = 0;
    let platformFeeTotal = 0;
    let conciergeFeeTotal = 0;
    let surchargeTotal = 0;
    // B1 (ruling 81): the SAME server-derived travel surcharge the checkout will charge, so the live
    // cart total already includes it and the traveler is never surprised at Pay (§13/§14, F1
    // disclosure). Out-of-range pickups show 0 here; the hard refusal is the checkout's 400.
    const cartSurcharges = await resolveCartSurcharges(items);
    // S11 (§14, ledger row 107): the SAME per-night rate resolver /api/checkout and
    // /api/cart/fee-preview call — a room's live cart total cannot diverge from the charge.
    const cartStayRates = await resolveStayNightlyRates(items);
    // R144 (ledger `2026-09-27-service-fee-before-checkout`): the lines the traveler service fee
    // will be charged on, collected in the SAME loop and at the SAME `price` the charge loop hands
    // `resolveTravelerServiceFeeSnapshot` — a listing line, priced, not request-only.
    const travelerFeePreviewLines: TravelerFeePreviewInputLine[] = [];
    // R148 (ledger `2026-09-27-trip-pass-waiver-per-line`): the SAME per-line Trip Pass basis the
    // charge uses — each line's OWN `cart_items.trip_id`, owner-verified against the session user,
    // through the ONE `resolveTripPassCoveredTripIds` (§18 rule 1). Fails closed per trip; a
    // standalone line is never covered.
    let travelerFeeCoveredTripIds = new Set<string>();
    try {
      travelerFeeCoveredTripIds = await resolveTripPassCoveredTripIds(
        userId,
        items.filter((i: any) => i.service),
      );
    } catch (tpErr: any) {
      console.error("[Cart] trip-pass coverage for the fee preview failed — no waiver shown:", tpErr?.message ?? tpErr);
    }
    for (const item of items) {
      // A request-only line is named above and quoted at nothing — checkout will refuse it.
      if (cartRequestOnly.isRequestOnly(item)) continue;
      // §17/§S11 property rooms: nights × each night's own materialized rate (never quantity ×
      // price — a room's cart "quantity" is meaningless, the client pins it to 1). Reuses the
      // exact same helper /api/checkout and /api/cart/fee-preview already use (payments.routes.ts)
      // so this quote can never silently diverge from the charged total again.
      const price = resolveItemBaseAmount(item, cartStayRates);
      const feeCategory = item.service?.categoryId
        ? (cartCatMap.get(item.service.categoryId) ?? "default")
        : "default";
      let ownerRole: string | null = null;
      if (item.service?.userId) {
        const [providerRow] = await db
          .select({ role: users.role })
          .from(users)
          .where(eq(users.id, item.service.userId))
          .limit(1);
        ownerRole = providerRow?.role ?? null;
      }
      // Canonical vocabulary (shared/roles.ts): stored role is "service_provider", never "provider".
      const isProviderService = isProviderRole(ownerRole);
      const rates = await resolveCommissionRates(
        isProviderService
          ? { source: "provider", providerId: item.service?.userId ?? null }
          : { category: feeCategory, expertId: item.service?.userId ?? null }
      );
      // 1C (ruling 69 disposition 6): the cart quote prices a direct provider line through the SAME
      // `pickOwnerShareRate` precedence /api/checkout charges through, so this quote cannot silently
      // diverge from the charged total (the same reason the §17 base-amount helper is shared).
      // No rails here: this surface carries no ref, so it quotes the un-attributed (full) lane.
      const { shareRate: expertShare } = pickOwnerShareRate({
        railsShareRate: null,
        direct: await resolveDirectProviderRate({
          serviceOwnerUserId: item.service?.userId ?? null,
          ownerRole,
          categoryId: item.service?.categoryId ?? null,
          serviceId: item.service?.id ?? item.serviceId,
        }),
        legacyShareRate: rates.expertShareRate,
      });
      subtotal += price;
      platformFeeTotal += price * (1 - expertShare) + calcInsuranceFee(price, rates, feeCategory);
      const isConciergeItem = cartConciergeLines.isBookingConcierge(item.service);
      if (isConciergeItem) {
        conciergeFeeTotal += resolveConciergeBookingFee(price, cartConciergeRate, cartConciergeCap).fee;
      }
      const sc = cartSurcharges.get(item.id);
      if (sc?.eligible) surchargeTotal += sc.amount;
      if (item.service && hasPublishedPrice(item.service.price)) {
        travelerFeePreviewLines.push({
          cartItemId: item.id as string,
          tripId: ((item as any).tripId as string | null) ?? null,
          subtotal: price,
          // THE WAIVER BASIS IS THE ONE THE CHARGE WILL USE (§13). Since R148 (ledger
          // `2026-09-27-trip-pass-waiver-per-line`) `POST /api/checkout` waives per line from the
          // line's OWN plan, owner-verified — the basis read here through the SAME
          // `tripPassCoversLine` + `lineFeeWaiverBasis`, so preview and charge agree. A
          // referral-link ("rails") waiver depends on a `ref` this read does not carry; it can only
          // LOWER the charge, which the surfaces' "estimate" wording states.
          waiverBasis: lineFeeWaiverBasis({
            railsWaived: false,
            tripPassCovered: tripPassCoversLine(item, travelerFeeCoveredTripIds),
          }),
        });
      }
    }
    surchargeTotal = Math.round(surchargeTotal * 100) / 100;
    // R144: null ⇒ the key is OMITTED (§13 — an unresolvable band, or no line to fee, is no answer,
    // never a $0 fee). The ONE resolver computes it; this read writes nothing.
    const travelerFeePreview = await buildTravelerFeePreview(travelerFeePreviewLines);
    // The figure Book & Pay and the card form must equal. `total` stays pre-fee (V7). Omitted
    // when fee lines exist and the band did not resolve — never claim the pre-fee total is the charge.
    const amountDue = cartAmountDue({
      subtotal,
      conciergeFee: conciergeFeeTotal,
      surchargeTotal,
      previewCharged: travelerFeePreview ? travelerFeePreview.chargedTotal : null,
      hadFeeLines: travelerFeePreviewLines.length > 0,
    });

    res.json({
      items,
      subtotal: subtotal.toFixed(2),
      platformFee: platformFeeTotal.toFixed(2),
      conciergeFee: conciergeFeeTotal.toFixed(2),
      travelSurcharge: surchargeTotal.toFixed(2),
      // Ledger 2026-09-08-cart-fee-line (docs/ROADMAP.md §A A3): the SAME composition
      // /api/checkout charges and /api/cart/fee-preview quotes — the cart no longer adds the
      // provider's withheld commission (`platformFee`, still returned above as disclosure) to the
      // buyer's total. §13: `travelerFee` is 0 HERE and only here, because this surface takes no
      // tripId and therefore cannot know whether a rails link or a Trip Pass covers the fee —
      // quoting a fee that will be waived is as false as omitting one that will be charged.
      // /api/cart/fee-preview is the coverage-aware quote and carries the real number.
      total: composeTravelerCharge({
        subtotal,
        conciergeFee: conciergeFeeTotal,
        surchargeTotal,
        travelerFee: 0,
      }).toFixed(2),
      // Present when the charge is knowable. Equals `total` plus the preview's charged fee.
      ...(amountDue != null ? { amountDue } : {}),
      itemCount: items.length,
      // s13: OMITTED when empty, so a fully-priced cart is unchanged. When present it is the
      // honest statement that `subtotal`/`total` do not cover these lines and checkout will
      // refuse them (`POST /api/checkout` answers 409 `no_published_price`).
      ...(unpriceableItemIds.length > 0
        ? { unpriceableItemIds, unpriceableReason: PRICELESS_LISTING_REFUSAL.reason }
        : {}),
      // Ledger `2026-09-25-checkout-request-mode`: OMITTED when empty. When present, these lines
      // are NOT in `subtotal`/`total` and `POST /api/checkout` answers 409 for them.
      ...cartRequestOnly.named,
      // R144 (ledger `2026-09-27-service-fee-before-checkout`): the traveler service fee, shown
      // BEFORE checkout as an estimate. Deliberately NOT folded into `total` above: `total` keeps
      // its existing meaning, and the checkout's own snapshot is what is billed. OMITTED when null.
      ...(travelerFeePreview ? { travelerFeePreview } : {}),
    });
    } catch (err) {
      console.error("[Cart] GET /api/cart failed:", err);
      res.status(500).json({ message: "Failed to load cart" });
    }
  });

  // Resolve cart items into a trip (creates draft trip + backfills tripId on cart items)
  app.post("/api/cart/resolve-trip", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { experienceSlug, userExperienceId } = req.body;

      // External (affiliate/AI) cart items live only in the client's sessionStorage —
      // they have no cart_items rows. The client sends a minimal descriptor list so an
      // external-only cart can still resolve a trip. Prices are deliberately ignored
      // (no money decision here; the trip is a draft container).
      const externalItems: Array<{ name?: string; date?: string; city?: string }> =
        (Array.isArray(req.body.externalItems) ? req.body.externalItems.slice(0, 50) : [])
          .filter((e: any) => e && typeof e === "object")
          .map((e: any) => ({
            name: typeof e.name === "string" ? e.name.slice(0, 200) : undefined,
            date: typeof e.date === "string" ? e.date.slice(0, 30) : undefined,
            city: typeof e.city === "string" ? e.city.slice(0, 120) : undefined,
          }));
      const isYmd = (s: any): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
      const bodyStart = isYmd(req.body.startDate) ? req.body.startDate : null;
      const bodyEnd = isYmd(req.body.endDate) ? req.body.endDate : null;
      const destinationHint =
        typeof req.body.destination === "string" ? req.body.destination.trim().slice(0, 120) : "";

      // 1. Get all cart items for this user (optionally filtered by experience slug)
      const items: any[] = experienceSlug
        ? await storage.getCartItems(userId, experienceSlug)
        : await storage.getCartItems(userId);

      // Guard: a cart with neither platform nor external items cannot generate a meaningful trip
      if ((!items || items.length === 0) && externalItems.length === 0) {
        return res.status(400).json({ message: "Cannot resolve trip: cart is empty" });
      }

      // 2. Reuse an existing trip: a cart item's tripId, or the client's remembered tripId
      // (external-only carts have no cart_items rows to remember it on) — ownership-checked.
      const existingTripId = items.find((i) => i.tripId)?.tripId
        ?? (typeof req.body.tripId === "string" ? req.body.tripId : undefined);
      if (existingTripId) {
        const trip = await storage.getTrip(existingTripId);
        if (trip && trip.userId === userId) {
          // The SAME materialization the fresh-mint branch runs (ledger
          // `2026-09-13-guest-cart-becomes-plan`). A second resolve therefore creates NOTHING —
          // every line it already materialized is keyed and invisible to the reader — while a
          // line added to the cart AFTER the plan was minted still becomes an item.
          const planItems = await cartProjection.materializeCartLinesAsItems(
            userId,
            existingTripId,
            experienceSlug,
          );
          return res.json({
            tripId: existingTripId,
            created: false,
            trip,
            planItems: cartProjection.describePlanItemMaterialization(planItems, externalItems.length),
          });
        }
      }

      // 3. Infer destination: most common city across cart items, then external items,
      // then the client's experience-context hint
      const cityCounts: Record<string, number> = {};
      for (const item of items) {
        const city =
          (item.contentMeta as any)?.city ||
          item.service?.location ||
          null;
        if (city) cityCounts[city] = (cityCounts[city] || 0) + 1;
      }
      for (const ext of externalItems) {
        if (ext.city) cityCounts[ext.city] = (cityCounts[ext.city] || 0) + 1;
      }
      const destination =
        Object.entries(cityCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        destinationHint ||
        "Your Destination";

      // 4. Start date: the traveler's explicit header dates win; else earliest
      // scheduledDate across platform + external items; else today + 30 days
      const scheduledDates = [
        ...items.map((i) => (i.scheduledDate ? new Date(i.scheduledDate) : null)),
        ...externalItems.map((e) => (e.date ? new Date(e.date) : null)),
      ].filter((d): d is Date => d instanceof Date && !isNaN(d.getTime()));
      const defaultStart = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const inferredStart = bodyStart
        ? new Date(`${bodyStart}T00:00:00Z`)
        : scheduledDates.length > 0
          ? scheduledDates.reduce((min, d) => (d < min ? d : min), scheduledDates[0])
          : defaultStart;
      const inferredEnd = bodyEnd && (!bodyStart || bodyEnd >= bodyStart)
        ? new Date(`${bodyEnd}T00:00:00Z`)
        : new Date(inferredStart.getTime() + 7 * 24 * 60 * 60 * 1000);

      const startDate = inferredStart.toISOString().split("T")[0];
      const endDate = inferredEnd.toISOString().split("T")[0];

      // 5. Party size: the client's trip context wins (validated), then the
      // user_experience guestCount resolved via slug, then contentMeta, then 2.
      const bodyTravelers = Number.isInteger(req.body.travelers) && req.body.travelers >= 1 && req.body.travelers <= MAX_PARTY_COUNT
        ? (req.body.travelers as number)
        : null;
      let resolvedUserExperienceId: string | null = userExperienceId || null;
      let inferredTravelers = bodyTravelers ?? 2; // default fallback

      if (experienceSlug) {
        // Resolve experienceType by slug, then find the user's experience row
        const [expType] = await db
          .select({ id: experienceTypesTable.id })
          .from(experienceTypesTable)
          .where(eq(experienceTypesTable.slug, experienceSlug))
          .limit(1);

        if (expType) {
          const [userExp] = await db
            .select({ id: userExperiences.id, guestCount: userExperiences.guestCount })
            .from(userExperiences)
            .where(
              and(
                eq(userExperiences.userId, userId),
                eq(userExperiences.experienceTypeId, expType.id)
              )
            )
            .limit(1);

          if (userExp) {
            resolvedUserExperienceId = resolvedUserExperienceId || userExp.id;
            if (!bodyTravelers && userExp.guestCount && userExp.guestCount > 0) {
              inferredTravelers = userExp.guestCount;
            }
          }
        }
      }

      // Also check cart item contentMeta for any travelers hint
      const metaTravelers = items
        .map((i) => (i.contentMeta as any)?.travelers || (i.contentMeta as any)?.numberOfTravelers)
        .filter((v) => typeof v === "number" && v > 0);
      if (!bodyTravelers && metaTravelers.length > 0 && inferredTravelers === 2) {
        inferredTravelers = Math.max(...metaTravelers);
      }

      // 6. Create the trip with inferred metadata
      const title = `Your ${destination} trip`;
      // MINT SITE 3 of 10 (migration 302, punchlist D-22). This window is INFERRED, and only
      // sometimes from the traveler: `bodyStart`/`bodyEnd` are their own answer, while the
      // scheduled-item minimum and `defaultStart` are this handler filling a NOT NULL column. So
      // the claim is made ONLY when both dates came off the request, and otherwise nothing is
      // claimed and the slip renders the window as the placeholder it is (§13).
      const trip = await storage.createTrip({
        userId,
        title,
        destination,
        startDate,
        endDate,
        numberOfTravelers: inferredTravelers,
        adults: inferredTravelers,
        kids: 0,
        status: "draft",
      }, { datesChosenByTraveler: Boolean(bodyStart && bodyEnd) });

      // 7. Backfill tripId on all matching cart items.
      // W2: routed through the projection module (the single cart writer). The WHERE/SET moved
      // verbatim — same rows, same column, same result as the raw db.update this replaced.
      await cartProjection.attachTripToCartItems(userId, trip.id, experienceSlug);

      // 7b. THE CART'S LINES BECOME THE PLAN'S ITEMS (ledger `2026-09-13-guest-cart-becomes-plan`;
      // punchlist D-15). Until this, resolve-trip minted a trip and backfilled `tripId` and created
      // ZERO `itinerary_items` — so a traveler who signed in and resolved landed on an EMPTY plan,
      // and under LD 41(b) an AI action on an empty plan is the FREE DRAFT, which drafts from
      // scratch: their chosen items were not merely unoptimized, they were absent, and the AI never
      // saw them. The write goes through the ONE projection module (LD 39) — never from here — and
      // runs AFTER step 7 because it selects on the `tripId` step 7 just stamped.
      const planItems = await cartProjection.materializeCartLinesAsItems(
        userId,
        trip.id,
        experienceSlug,
      );

      // 8. Link to user_experience idempotently (via client-supplied id or slug-resolved id)
      if (resolvedUserExperienceId) {
        await db
          .update(userExperiences)
          .set({ tripId: trip.id })
          .where(
            and(
              eq(userExperiences.id, resolvedUserExperienceId),
              eq(userExperiences.userId, userId)
            )
          );
      }

      res.json({
        tripId: trip.id,
        created: true,
        trip,
        planItems: cartProjection.describePlanItemMaterialization(planItems, externalItems.length),
      });
    } catch (err) {
      console.error("Error resolving cart trip:", err);
      res.status(500).json({ message: "Failed to resolve trip" });
    }
  });

  // Add to cart
  app.post("/api/cart", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { serviceId, customVenueId, quantity, tripId, scheduledDate, notes, experienceSlug: rawSlug, contentType, contentId, contentMeta, slotId } = req.body;
      // Ledger `2026-09-28-cart-add-trip-ownership`: a line is never BORN on someone else's plan.
      // The ONE ownership read the checkout pre-flight uses (R209), before any lookup or write.
      const tripRefusal = await cartAddTripRefusal(userId, tripId);
      if (tripRefusal) return res.status(tripRefusal.status).json(tripRefusal.body);

      console.log("[Cart] Add to cart request:", { serviceId, customVenueId, contentType, contentId, experienceSlug: rawSlug });

      // Funnel consistency: Discover-feed CONTENT items (gems/hotels/activities/
      // events) add straight to the cart like services — the trip/experience
      // question is asked once, in the cart's Trip-details step, not at add-time.
      // Storage + cart UI already supported content rows; this is the missing
      // write path. contentMeta is DISPLAY-ONLY and whitelisted to string fields —
      // no price is accepted (§14: a client-supplied price must never reach a charge).
      // The admission is stated ONCE in `@shared/cart-content-line` (ledger
      // `2026-09-26-rc9-external-cart-lines`), so the experience template's partner picks and this
      // rail read the same content types, id bound and meta allowlist (§18 rule 1).
      const isContentAdd = isCartContentType(contentType) && isAdmissibleContentId(contentId);

      if (!serviceId && !customVenueId && !isContentAdd) {
        return res.status(400).json({ message: "Service ID, Custom Venue ID, or content item is required" });
      }

      // Verify service or custom venue exists. Hoisted out of the block below (was
      // block-scoped) — the §17 room-stay branch further down needs the resolved row too.
      let service: any = null;
      if (serviceId) {
        service = await storage.getProviderServiceById(serviceId);
        if (!service) {
          console.log("[Cart] Service not found for ID:", serviceId);
          return res.status(404).json({ message: "Service not found" });
        }
        // A listing that is not on sale is not a cart line (live QA, Dec 12 2026). Both add rails
        // only ever checked that the row EXISTS, so a listing the public detail read answers 404
        // for -- awaiting review, or paused -- was added at 201 and charged at 201, which is the
        // top-level version of what the bundle re-verify already refuses for a component. The SAME
        // predicate and sentence checkout and the `/api/cart/items` rail use (s18 rule 1). It can
        // still go on the PLAN: this refuses a purchase, not a plan item.
        if (!listingIsSellable(service)) {
          return res.status(400).json({
            message: UNSELLABLE_LISTING_REFUSAL.message,
            reason: UNSELLABLE_LISTING_REFUSAL.reason,
          });
        }
        // -- THE CART RAIL'S HALF OF V-11 (ledger `2026-09-13-cart-priceless-gap`) -------------
        // V-11 closed this on `POST /api/bookings`; the cart had the IDENTICAL hole. A listing
        // with a NULL price went in at 201 and `GET /api/cart` then reported
        // `subtotal: "0.00", total: "0.00", itemCount: 1` -- "no price stated" rendered to the
        // traveler as FREE, which is the s13 lie V-11 exists to refuse, and `POST /api/checkout`
        // then walked all the way to the Stripe call with nothing between it and a charge.
        //
        // THE RULE IS NOT RE-DECIDED HERE (ruling 9). `resolveBuyAction` is the sole author of
        // the buy button and the landing rule, and its row 11 already says a priceless listing
        // can only ever be REQUESTED -- in EVERY branch its landing is `booking_request`, never
        // `checkout`. Carting is the first step of a checkout, so it is refused here for exactly
        // that reason. The predicate is the ONE translation of the price column
        // (`hasPublishedPrice`) and the sentence is the ONE the booking rail says
        // (`PRICELESS_LISTING_REFUSAL`) -- two rails refusing the same thing in two voices is
        // the drift class s18 rule 1 names. No amount, rate or fee literal is involved: this
        // refuses a purchase, it does not price one (s8/s14).
        if (!hasPublishedPrice(service.price)) {
          return res.status(400).json({
            message: PRICELESS_LISTING_REFUSAL.message,
            reason: PRICELESS_LISTING_REFUSAL.reason,
          });
        }
        // -- A LISTING THE SELLER MUST ACCEPT IS NOT A CART LINE (ledger
        // `2026-09-25-checkout-request-mode`) ----------------------------------------------------
        // Carting is the first step of a checkout (LD 39: the cart is the `ready_for_checkout`
        // projection), and a `request`-mode, `hidden` or `custom_quote` listing is never charged
        // at list price: `resolveBuyAction` row 11 lands it on `booking_request`, and its
        // provider-accepted commitment is the quote rail (LD 49). ONE predicate, the same one
        // checkout calls (s18 rule 1). The traveler can still add it to their PLAN.
        const requestOnly = (await requestOnlyListingRefusals([service])).get(service.id);
        if (requestOnly) {
          return res.status(400).json(requestOnlyRefusalBody(requestOnly, service));
        }
      }

      if (customVenueId) {
        const venue = await storage.getCustomVenue(customVenueId);
        if (!venue) {
          return res.status(404).json({ message: "Custom venue not found" });
        }
        // Verify user owns the custom venue — one shared predicate, never a re-typed comparison.
        if (!isCustomVenueOwner(venue, userId)) {
          return res.status(403).json({ message: "Unauthorized" });
        }
      }
      
      // C3: optional availability-slot pick. Soft validation only at add-time (the slot must
      // exist, belong to THIS service, and currently look bookable) — the hard atomic capacity
      // CLAIM happens at checkout (storage.bookSlot), so an abandoned cart never holds a slot.
      // The item's scheduledDate is SERVER-DERIVED from the slot (slot wins over any client date).
      let slotScheduledDate: Date | undefined;
      let validatedSlotId: string | undefined;
      if (slotId) {
        if (typeof slotId !== "string" || !serviceId) {
          return res.status(400).json({ message: "Invalid slot selection" });
        }
        const slot = await storage.getVendorAvailabilitySlot(slotId);
        if (!slot || slot.serviceId !== serviceId) {
          return res.status(400).json({ message: "That slot does not belong to this service" });
        }
        const remaining = (slot.capacity ?? 1) - (slot.bookedCount ?? 0);
        if (slot.status === "blocked" || remaining <= 0 || String(slot.date) < new Date().toISOString().slice(0, 10)) {
          return res.status(409).json({ error: "slot_unavailable", message: "That time slot is no longer available. Please pick another." });
        }
        validatedSlotId = slot.id;
        slotScheduledDate = new Date(`${slot.date}T${(slot.startTime || "09:00").slice(0, 5)}:00`);
      }

      // §17 Product Builder — property rooms: a stay is a DATE RANGE, which cart_items has no
      // column for (slotId holds exactly one slot; scheduledDate holds exactly one timestamp).
      // contentMeta (jsonb, already on every cart row) is the smallest honest carrier — it's
      // untouched for a serviceId-based add otherwise (the branch above only reads it for
      // content-type adds). §14: nights/amount are NEVER computed here — checkout derives the
      // charge itself from the stored room row + these dates; this is an input, not money.
      let roomStayMeta: Record<string, string> | undefined;
      if (service?.pricingUnit === "per_night") {
        const { checkIn, checkOut } = req.body;
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        const todayStr = new Date().toISOString().slice(0, 10);
        if (typeof checkIn !== "string" || typeof checkOut !== "string" || !dateRe.test(checkIn) || !dateRe.test(checkOut)) {
          return res.status(400).json({ message: "checkIn and checkOut (YYYY-MM-DD) are required for this room" });
        }
        if (checkIn < todayStr) {
          return res.status(400).json({ message: "checkIn must be today or later" });
        }
        if (checkOut <= checkIn) {
          return res.status(400).json({ message: "checkOut must be after checkIn" });
        }
        const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
        if (nights > 30) {
          return res.status(400).json({ message: "Stays longer than 30 nights aren't supported yet" });
        }
        roomStayMeta = { checkIn, checkOut };
      }

      // Resolve slug aliases. A caller with no explicit slug (Discover, service-detail,
      // trip-details, the guest-cart migration, the upsell add) leaves this undefined —
      // NOT the literal string "general". storage.getCartItems()'s experience-scoped read
      // deliberately unions in `experienceSlug IS NULL` rows as "belongs in every experience
      // cart view until scoped to one" (see its comment); writing the literal "general" here
      // defeated that NULL-fallback (it's neither NULL nor equal to any real slug), so an
      // item added via any of those generic paths would silently vanish from GET /api/cart
      // whenever TripContext.experienceSlug pointed at a different (or unrelated, stale)
      // experience — exactly the state-divergence between the trip-strip cart chip (reads
      // the unfiltered /api/cart) and the /cart page's own historical slug-scoped fetch.
      const experienceSlug = rawSlug ? resolveSlug(rawSlug) : undefined;

      // Whitelist display metadata for content items (strings only, capped).
      const safeContentMeta: Record<string, string> | undefined =
        isContentAdd ? pickCartContentMeta(contentMeta) : undefined;

      // ── D-14 (ruling 2026-09-15): WHICH COUNT THIS ARCHETYPE ACCEPTS ──────────────────────
      // `quantity` is UNITS of the listing and prices the line `rate × quantity`; `party_size` is
      // the traveler's head-count and prices nothing. `@shared/cart-quantity` is the ONE place that
      // says which of the two an archetype asks for — a stay and a bundle are ONE unit whose party
      // varies, a scheduled place service is sold by the SEAT (so its unit count IS its party
      // count), and an artifact/async listing is delivered once and asks neither.
      //
      // REFUSED, NOT CLAMPED (§13): a multi-unit body on a pinned archetype is a 400 naming the
      // rule, because silently reducing it would change what the traveler is charged without
      // telling them. A seat body's `quantity` is SERVER-DERIVED from the party answer (§14's
      // posture applied to the multiplier) — never read off the body.
      const partyRead = readCartPartySize(req.body);
      if (!partyRead.ok) {
        return res.status(400).json({ message: partyRead.message });
      }
      const counts = resolveCartLineCounts(service, {
        quantity: quantity == null ? undefined : Number(quantity),
        partySize: partyRead.present ? partyRead.value : undefined,
      });
      if (!counts.ok) {
        return res.status(400).json({ message: counts.message, reason: counts.reason, rule: counts.rule });
      }

      const item = await cartProjection.addToCart(userId, {
        serviceId: serviceId || undefined,
        customVenueId: customVenueId || undefined,
        ...(isContentAdd ? { contentType, contentId, contentMeta: safeContentMeta } : {}),
        ...(roomStayMeta ? { contentMeta: roomStayMeta } : {}),
        quantity: counts.quantity ?? PINNED_UNIT_QUANTITY,
        ...(partyRead.present ? { partySize: counts.partySize ?? null } : {}),
        // A re-add of a units-pinned archetype must not INCREMENT the stored count: adding a
        // villa to the cart twice is the same one booking, and the dedupe branch's `+ 1` is
        // exactly how D-14's defect reached a charge.
        unitsPinnedToOne: !archetypeAsks(service).asksUnits,
        tripId,
        scheduledDate: slotScheduledDate ?? (scheduledDate ? new Date(scheduledDate) : undefined),
        ...(validatedSlotId ? { slotId: validatedSlotId } : {}),
        notes,
        experienceSlug,
      });

      res.status(201).json(item);
    } catch (err) {
      console.error("Add to cart error:", err);
      res.status(500).json({ message: "Failed to add to cart" });
    }
  });

  // Update cart item
  app.patch("/api/cart/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await storage.getCartItemById(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Cart item not found" });
      }
      if (existing.userId !== userId) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const { quantity, scheduledDate, notes } = req.body;
      // B1 (ruling 81): the traveler's CONFIRMED pickup location — the travel-surcharge trigger.
      // Validated here to a {address?, lat, lng} shape (or null to clear); the surcharge AMOUNT is
      // NEVER read off this body (§14) — it is derived server-side at checkout from these coords +
      // the listing config. Only touched when the key is present, so an ordinary quantity/notes PATCH
      // never disturbs a saved pickup (§13, never-clobber).
      let pickupLocationUpdate: { pickupLocation?: unknown } = {};
      if (Object.prototype.hasOwnProperty.call(req.body, "pickupLocation")) {
        const raw = req.body.pickupLocation;
        if (raw === null) {
          pickupLocationUpdate = { pickupLocation: null };
        } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const lat = typeof raw.lat === "number" ? raw.lat : parseFloat(String(raw.lat));
          const lng = typeof raw.lng === "number" ? raw.lng : parseFloat(String(raw.lng));
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return res.status(400).json({ message: "pickupLocation must carry numeric lat/lng within range, or be null to clear" });
          }
          const address = typeof raw.address === "string" ? raw.address.slice(0, 500) : null;
          pickupLocationUpdate = { pickupLocation: { address, lat, lng } };
        } else {
          return res.status(400).json({ message: "pickupLocation must be an object with lat/lng, or null" });
        }
      }
      // T2 (ruling 83): the traveler's CONFIRMED party count — the D7 party-size eligibility gate's
      // trigger-input. Validated to a positive integer (or null to clear) by the ONE parser both
      // add rails use; the gate DERIVES nothing from a body amount/rate (§14) — this is a booking
      // input like quantity. Only touched when the key is present, so an ordinary
      // quantity/notes/pickup PATCH never disturbs a saved party size.
      const partyRead = readCartPartySize(req.body);
      if (!partyRead.ok) {
        return res.status(400).json({ message: partyRead.message });
      }
      // ── D-14 (ruling 2026-09-15): THE SAME ADMISSION THE ADD RAILS RUN ────────────────────
      // The archetype facts live on the listing this line names, so the row is read here (a line
      // naming no listing — a content row, a custom venue — passes `null` facts and keeps today's
      // behaviour byte-for-byte). A multi-unit PATCH on a stay / bundle / artifact is REFUSED with
      // the rule named, never clamped (§13); on a seat-shaped listing a stated `partySize` DERIVES
      // the unit count, and clearing it returns the line to one unit.
      const patchService = existing.serviceId
        ? await storage.getProviderServiceById(existing.serviceId)
        : null;
      const counts = resolveCartLineCounts(patchService ?? null, {
        quantity: quantity == null ? undefined : Number(quantity),
        partySize: partyRead.present ? partyRead.value : undefined,
      });
      if (!counts.ok) {
        return res.status(400).json({ message: counts.message, reason: counts.reason, rule: counts.rule });
      }
      const updated = await cartProjection.updateCartItem(req.params.id, {
        quantity: counts.quantity,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
        notes,
        ...pickupLocationUpdate,
        ...(partyRead.present ? { partySize: counts.partySize ?? null } : {}),
      });
      res.json(updated);
    } catch (err) {
      res.status(500).json({ message: "Failed to update cart item" });
    }
  });

  // Remove from cart
  app.delete("/api/cart/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await storage.getCartItemById(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Cart item not found" });
      }
      if (existing.userId !== userId) {
        return res.status(403).json({ message: "Forbidden" });
      }
      await cartProjection.removeFromCart(req.params.id);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to remove from cart" });
    }
  });

  // Clear cart
  app.delete("/api/cart", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const experienceSlug = req.query.experience as string | undefined;
      await cartProjection.clearCart(userId, experienceSlug);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to clear cart" });
    }
  });

  // Migrate guest cart after login/signup
  app.post("/api/cart/migrate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { guestSessionId } = req.body;
      if (!guestSessionId || typeof guestSessionId !== "string") {
        return res.status(400).json({ message: "guestSessionId is required" });
      }
      const result = await cartProjection.migrateGuestCart(guestSessionId, userId);
      res.json({ success: true, ...result });
    } catch (err) {
      console.error("Cart migration error:", err);
      res.status(500).json({ message: "Failed to migrate cart" });
    }
  });

  // Convert cart lines into itinerary items — the rail that MOVES a line onto a plan.
  //
  // Ledger `2026-09-15-d16-plan-holds-venues-and-content` (ruling 2026-09-15, punchlist D-16):
  // this route used to compose its own `itinerary_items` values inline, beside the projection
  // module that composes them for `POST /api/cart/resolve-trip` — two authors of one mapping, the
  // drift class §18 rule 1 names, and how a converted item and a projected item came to describe
  // the same cart line differently. It is now a CALLER of the ONE builder
  // (`cartProjection.convertCartLinesToItems`), which keeps this rail's own disposition: the item
  // is born `in_planning` and the cart line is DELETED in the same transaction.
  app.post("/api/cart/convert-to-itinerary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      // §19 ALLOWLIST. This body used to be read raw off `req.body` — four names destructured from
      // an object with no shape at all. `.strict()` is load-bearing and deliberate: an unknown key
      // is a 400 rather than a silently ignored field, so a client that starts sending (say) a
      // `customVenueId` or a `contentType` learns immediately that this rail does not accept one.
      // Those three columns are stamped SERVER-SIDE from the cart row by the projection module and
      // are settable by no client anywhere (`insertItineraryItemSchema` omits all three).
      const parsed = convertCartToItinerarySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json(zodErrorBody(parsed.error, "Invalid request body"));
      }
      const { tripId, newTripName, destination, cartItemIds } = parsed.data;

      let targetTripId: string;

      if (!tripId) {
        if (!newTripName) {
          return res.status(400).json({ message: "Either tripId or newTripName is required" });
        }
        // LD 42 D12: NO MINT MAY INVENT A DESTINATION. This mint used to write the literal
        // "To be determined" when the traveler left the field blank — a manufactured answer to the
        // one question `trips.destination` (NOT NULL) exists to record, and the fact every
        // market-scoped reader and `resolveTripTimezone`/`market_slug` derive from (LD 30/D12). The
        // traveler is ASKED instead: the dialog requires it and the server refuses without it.
        // The DATES this mint still infers (today → +7d) are the same shape of guess and are
        // RECORDED, not fixed here — `POST /api/cart/resolve-trip` infers them identically, so
        // they are one lane, not a side effect of this one.
        if (!destination) {
          return res.status(400).json({
            message: "A destination is required to start a plan — we never invent one for you.",
            reason: "destination_required",
          });
        }
        const today = new Date();
        const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
        // The ONE mint helper (LD 42 D12/D11): `storage.createTrip` derives `market_slug` and
        // `timezone` from the destination. A raw insert here would carry neither.
        const newTrip = await storage.createTrip({
          title: newTripName,
          destination,
          startDate: today.toISOString().split("T")[0],
          endDate: nextWeek.toISOString().split("T")[0],
          status: "draft",
          userId,
          adults: 2,
          kids: 0,
          numberOfTravelers: 2, // consistent with adults (kids=0) — see trip-defaults fix
        } as any);
        // MINT SITE 4 of 10 (migration 302, ledger `2026-09-15-d22-dates-confirmed`, punchlist
        // D-22). NO CLAIM, and deliberately: `today`/`nextWeek` directly above are this handler's
        // own arithmetic, not an answer anybody gave — the destination is refused when absent
        // (D12) but the window is filled in because `start_date`/`end_date` are NOT NULL. Leaving
        // `dates_confirmed_at` NULL is what makes the slip label it a placeholder instead of
        // presenting next week as the traveler's plan (§13). Nothing is passed rather than
        // `false`: omission is the no-claim shape (see `TripMintOptions`).
        targetTripId = newTrip.id;
      } else {
        targetTripId = tripId;
        const trip = await storage.getTrip(targetTripId);
        if (!trip) return res.status(404).json({ message: "Trip not found" });
        if (trip.userId !== userId) return res.status(403).json({ message: "Forbidden" });
      }

      // THE ONE BUILDER (§18 rule 1). Everything the old inline loop did — the per-line ownership
      // check, the service read, the "Unknown" location refusal, the `providerServiceId` the W3 fix
      // restored — lives in `cart-projection.service.ts` now, shared with the projection rail, and
      // it additionally carries the two links migration 295 added (a traveler's own venue, and the
      // Discover content a line came from). §13: a line that names nothing a plan item can carry
      // comes back NAMED rather than silently dropped.
      const result = await cartProjection.convertCartLinesToItems(userId, targetTripId, cartItemIds);

      res.json({
        tripId: targetTripId,
        convertedCount: result.converted,
        ...(result.skipped.length > 0 ? { skipped: result.skipped } : {}),
      });
    } catch (err) {
      console.error("Convert to itinerary error:", err);
      res.status(500).json({ message: "Failed to convert items to itinerary" });
    }
  });

  // === Checkout & Auto-Contract Generation ===

  // Get contract details.
  //
  // SECURITY (migration 157): this had NO ownership check — any authenticated caller who had a
  // contract id got the whole row (service name, trip destination, the traveler's free-text
  // notes, the amount, the payment URL). Until 157 there was no principal on the table to check
  // against, which is why the gate could not be written before now.
  //
  // Access = the traveler who bought ‖ the earner who sold ‖ admin. A row whose attribution
  // is NULL (157 could not link it to a booking) is ADMIN-ONLY by construction: an
  // unattributable financial artifact should not be shown to a caller who merely guessed an id.
  // 404, not 403, so the endpoint does not confirm that an id exists to someone probing.
  app.get("/api/contracts/:id", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const contract = await storage.getContract(req.params.id);
    if (!contract) {
      return res.status(404).json({ message: "Contract not found" });
    }

    const isParty =
      (contract.travelerId && contract.travelerId === userId) ||
      (contract.earnerId && contract.earnerId === userId);
    if (!isParty) {
      const actor = await storage.getUser(userId);
      if (!isAdminRole(actor?.role)) {
        return res.status(404).json({ message: "Contract not found" });
      }
    }
    res.json(contract);
  });

  // === Itinerary Comparison & Optimization Routes ===

  app.post("/api/itinerary-comparisons", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { userExperienceId, tripId, title, destination, startDate, endDate, budget, travelers, baselineItems: inlineBaselineItems, experienceTypeSlug, optimizationPaymentId, pinnedAnchor: rawPinnedAnchor } = req.body;

      // SECURITY: `tripId` is caller-supplied and is persisted onto the comparison row, which
      // downstream handlers (notably POST /api/itinerary-comparisons/:id/apply-to-trip, which
      // DELETES the trip's itinerary items) treat as the trip to mutate. Without a check here an
      // attacker could point their own comparison at someone else's trip and then apply it.
      // A comparison with NO trip is legitimate (cart / experience-template flows create one before
      // any trip exists), so only authorize when a tripId is actually supplied.
      // D17 (LD 42, Sep 5 2026): the optimizer RUN rewrites the plan's items — the largest item
      // write on the platform — so it is authorized by THE SAME predicate item mutations use,
      // §12-narrowed, never the read-shaped tier that grants `pending`.
      // ONE TRIP-WRITE RESOLVER (punchlist V-29 = option B, decision-maker ruled 2026-09-15;
      // ledger `2026-09-15-v29-one-trip-write-resolver`). D17's predicate is
      // `authorizeTripLogistics(…, { requireWriteAccess: true })` — owner off `trips.user_id`,
      // §12 WRITE-status advisor (accepted/assigned, NEVER pending), trip author, audit-logged
      // admin — NOT the collaborator-only `getTripWriteRole`/`canMutateTrip` with a hand-rolled
      // author branch beside it, which is deleted. BEHAVIOUR DELTA, by name: (a) an OWNER WITH NO
      // `trip_collaborators` ROW is no longer 403'd on their own plan; (b) the trip AUTHOR and an
      // AUDIT-LOGGED ADMIN gain write here, exactly as they already have on the reorder rail a few
      // hundred lines below. §12 is unweakened and the refusal keeps its status and body shape.
      if (tripId) {
        const denial = await authorizeTripLogistics(
          tripId,
          userId,
          "POST /api/itinerary-comparisons",
          { requireWriteAccess: true },
        );
        if (denial) return res.status(denial.status).json({ message: "Access denied" });
        // A bought ready-made comes complete: Optimize is refused outright, before anything is created.
        const { readyMadeOptimizeRefusal } = await import("./services/ready-made-optimize-refusal");
        const complete = await readyMadeOptimizeRefusal(tripId);
        if (complete) return res.status(409).json(complete);
      }

      // ── Lane 5b: resolve the baseline BEFORE anything is created or verified ────────────────
      // Deliberately ahead of the pay gate and the insert: a request that has nothing to optimize
      // must not create a comparison row, and must not send the payer through Stripe verification
      // for a run that cannot happen.
      let baselineItems: any[] = [];
      let fixedCommitments: FixedCommitment[] = [];

      if (tripId) {
        // THE RE-POINT. The trip was authorized immediately above; `loadTripOptimizerInputs`
        // applies the ratified read-set (in_planning + ready_for_checkout optimizable, purchased
        // as constraints, with_expert never read). Trip-first is deliberate — when a trip exists
        // it IS the plan, so a client-supplied `baselineItems` snapshot must not shadow it (that
        // is the dual-source ambiguity again, and it would let a stale snapshot hide a booking).
        const tripInputs = await loadTripOptimizerInputs(tripId);
        baselineItems = tripInputs.baselineItems;
        fixedCommitments = tripInputs.fixedCommitments;

        if (baselineItems.length === 0 && (await respondIfCartAwaitsConversion(userId, res))) return;
      } else if (inlineBaselineItems && inlineBaselineItems.length > 0) {
        baselineItems = inlineBaselineItems.map((item: any, index: number) => ({
          id: `inline-${index}`,
          name: item.name,
          description: item.description || "",
          serviceType: item.category || "service",
          price: parseFloat(item.price || "0"),
          // §13: honest-or-absent — no fabricated stand-in rating for an item that has none.
          // itinerary-optimizer.ts already averages/compares only over items that HAVE a real
          // rating (baselineAvgRating), so an undefined value here correctly excludes it rather
          // than polluting that average with an invented 4.5.
          rating: typeof item.rating === "number" ? item.rating : undefined,
          location: item.location || "",
          duration: item.duration || 120,
          dayNumber: item.dayNumber || Math.floor(index / 3) + 1,
          timeSlot: item.timeSlot || ["morning", "afternoon", "evening"][index % 3],
          category: item.category || "service",
          provider: item.provider || "Provider"
        }));
      } else if (!userId) {
        // ── GUEST-ONLY cart fallback — deliberate debt, ratified Jul 31 2026 ────────────────────
        // Guests have carts but no trips (guest trips are deferred to G2), so the cart read stays
        // as their transition path. RETIREMENT CONDITION, written down so this dies by plan rather
        // than by archaeology: it retires when G2 lands guest trips
        // (docs/planning/TRIP_CANON_MASTER_BRIEF.md §3, deferred inventory row).
        //
        // UNREACHABLE TODAY BY CONSTRUCTION, and that is the point: this route is `isAuthenticated`,
        // so `userId` is always set. NO logged-in user may ever touch the cart-read path — a
        // signed-in caller reading the cart is precisely the dual-source ambiguity the reconcile
        // fixed. The branch is kept, labelled and gated rather than written fresh later.
        const cartItemsData = await db
          .select({
            cartItem: cartItems,
            service: providerServices,
          })
          .from(cartItems)
          .leftJoin(providerServices, eq(cartItems.serviceId, providerServices.id))
          .where(eq(cartItems.userId, userId));

        baselineItems = cartItemsData.map((item, index) => ({
          id: item.cartItem.id,
          // Lane 5a Defect 3: `id` above is the CART ITEM id; the catalog link is the joined
          // service's own id. Carrying it means the baseline variant keeps its buyable link.
          providerServiceId: item.service?.id ?? undefined,
          name: item.service?.serviceName || "Unknown Service",
          description: item.service?.shortDescription,
          serviceType: item.service?.serviceType,
          price: parseFloat(item.service?.price || "0"),
          // §13: same honest-or-absent rule as the inline-baseline mapping above — an unrated
          // service carries no rating, never a fabricated 4.5 stand-in.
          rating: item.service?.averageRating ? parseFloat(item.service.averageRating) : undefined,
          location: item.service?.location,
          duration: 120,
          dayNumber: Math.floor(index / 3) + 1,
          timeSlot: ["morning", "afternoon", "evening"][index % 3],
          category: item.service?.serviceType || "service",
          provider: "Provider"
        }));
      } else if (await respondIfCartAwaitsConversion(userId, res)) {
        // Signed in, no trip, no inline items — the cart read above is not theirs to use.
        return;
      }

      // Custom pin: accept a signed placement or geocode, and refuse before the pay
      // gate, the comparison insert, and the toll. A type-only pin is 400
      // pinned_anchor_invalid on this same return. Server coords are written onto
      // rawPinnedAnchor so the resolver call below stays the existing one.
      const placedPinForCreate = await placeCustomPinBeforeCharge({
        rawPin: rawPinnedAnchor,
        userId,
        tripId: tripId ? String(tripId) : null,
        activityStops: baselineItemsToAnchorStops(baselineItems),
      });
      if (!placedPinForCreate.ok) {
        return res.status(placedPinForCreate.status).json(placedPinForCreate.body);
      }

      // ── Optimization authorization gate (Lane 5a Defect 1, harvested from the §9 dead twin) ──
      // The comparison record is ALWAYS created (never blocked) — only the paid LLM run is gated.
      // authorized=false → born "pending_payment", no AI call; true → "generating" + optimizer.
      //
      // CLAUDE.md Locked Decision 41 (ledger `2026-09-05-trip-pass-run-gate`): the four ways a run
      // can be authorized — an active TRIP PASS on the trip, the documented 24h free re-run, the
      // payment already recorded on the comparison, and a freshly verified PaymentIntent — now
      // live in ONE predicate shared with the regenerate handler below (§18 rule 1). The pass
      // basis is the one this lane ADDED: it was consulted only at the CHARGE point, so a covered
      // trip was told the run was included and then born `pending_payment` with no variants.
      const runAuth = await resolveOptimizerRunAuthorization(
        { userId, tripId, userExperienceId, optimizationPaymentId },
        optimizerRunAuthorizationDeps,
      );
      if (runAuth.authorized === false && runAuth.reason === "payment_rejected") {
        return res.status(runAuth.status).json(runAuth.body);
      }
      const canRunOptimizer = runAuth.authorized;
      const runBasis = runAuth.authorized ? runAuth.basis : null;
      // ── End authorization gate ────────────────────────────────────────────────────────────

      const [comparison] = await db
        .insert(itineraryComparisons)
        .values({
          userId,
          userExperienceId,
          tripId,
          title: title || "My Itinerary Comparison",
          destination,
          startDate,
          endDate,
          budget: budget != null && !isNaN(Number(budget)) ? String(budget) : null,
          travelers: travelers || 1,
          experienceTypeSlug: experienceTypeSlug || null,
          status: canRunOptimizer ? "generating" : "pending_payment",
          ...(optimizationPaymentId ? { optimizationPaymentId } : {}),
        })
        .returning();

      // Retention (owner ruling 2026-09-06, AMENDED by ledger `2026-09-27-paid-runs-never-pruned`):
      // a run that ran is NEVER pruned; only never-authorized `pending_payment` previews beyond the
      // newest 3 are discarded. Fires only on an authorized run. Non-fatal (§15b posture): the new
      // run is already inserted and valid — a sweep failure must never turn it into a 500.
      if (tripId && canRunOptimizer) {
        try {
          const discarded = await enforceTripComparisonRetention(tripId);
          if (discarded.length > 0) {
            console.log(`[comparison-retention] trip ${tripId}: discarded ${discarded.length} unpaid preview(s) beyond the 3-preview window`);
          }
        } catch (retentionErr) {
          console.error("[comparison-retention] sweep failed (non-fatal):", (retentionErr as any)?.message);
        }
      }

      // LD 41: announce a pass-covered run the same way the charge gate announces a suppressed
      // charge. No-op for every other basis (the function itself decides — one place, §18 rule 1).
      if (runBasis) logOptimizerRunBasis(runBasis, { tripId, comparisonId: comparison.id });
      // The toll (ruling `2026-09-25-planning-tolls`). A PAID run is recorded whenever it was
      // authorized — the charge happened. A covered run is recorded only when the optimizer
      // actually starts below: a waiver for a run that never ran would record a toll nobody took.
      let createToll: { tollRunId: string | null } = { tollRunId: null };
      if (runAuth.authorized && (runAuth.basis === "paid" || baselineItems.length > 0)) {
        createToll = await recordOptimizerRunTollFor(runAuth, {
          comparisonId: comparison.id,
          tripId,
          userExperienceId,
          actor: userId,
        });
      }

      // Trigger AI optimization in background only when authorized (pass, free re-run, or payment)
      if (canRunOptimizer && baselineItems.length > 0) {
        // ONE shared catalog query (L6, ledger 2026-08-22-optimizer-catalog-honesty):
        // active + APPROVED + destination-scoped. The previous inline pull filtered
        // status only — no approval gate, no market scoping.
        const availableServices = await loadOptimizerCatalog(destination);

        // Ensure dates are in YYYY-MM-DD format
        const formatDate = (d: string | undefined | null) => {
          if (!d) return new Date().toISOString().split('T')[0];
          if (d.includes('T')) return d.split('T')[0];
          return d;
        };

        // First-run personalization (ledger 2026-08-22-first-run-prefs, decision-maker
        // ratified): a trip-backed FIRST run now reads the trip's own eventType / budget /
        // travelStyles into TripPreferences — the same block the regenerate path has always
        // built — so the variant-strategy matrix applies from the first paid optimization
        // instead of every first run collapsing to the default pair. Server-derived from the
        // authorized trip row only (§14 posture); guest/inline runs stay undefined.
        let tripPreferencesForCreate: TripPreferences | undefined;
        if (tripId) {
          const tripRowForCreate = await storage.getTrip(tripId);
          if (tripRowForCreate) {
            const prefsForCreate = (tripRowForCreate.preferences as Record<string, any>) || {};
            tripPreferencesForCreate = {
              eventType: tripRowForCreate.eventType,
              budget: tripRowForCreate.budget ? parseFloat(tripRowForCreate.budget) : null,
              travelStyles: Array.isArray(prefsForCreate.travelStyles) ? prefsForCreate.travelStyles : [],
            };
          }
        }

        const resolvedPinnedAnchor = await resolveOptimizerPinnedAnchor(
          rawPinnedAnchor,
          baselineItems,
        );
        // A pin the traveler sent that did not resolve is not auto-anchor mode.
        // Payment is already authorized on this row; fail the run and refund it.
        if (paidPinFellBack(rawPinnedAnchor, resolvedPinnedAnchor)) {
          const failed = await recordUnresolvedPaidPin(comparison.id);
          return res.status(201).json({
            ...failed,
            runBasis,
            ...(placedPinForCreate.placement ? { placement: placedPinForCreate.placement } : {}),
          });
        }

        generateOptimizedItineraries(
          comparison.id,
          userId,
          baselineItems,
          availableServices,
          destination || "Unknown",
          formatDate(startDate),
          formatDate(endDate),
          budget ? parseFloat(budget) : undefined,
          travelers || 1,
          // tripId / userTransportPrefs stay UNPASSED here, exactly as before Lane 5b.
          // Passing `tripId` would newly activate this handler's temporal-anchor and
          // day-boundary reads — a real behaviour change that belongs to whoever owns that
          // gap, not to this lane (the ledger row flags it as still open).
          // `tripPreferences` IS now passed (first-run personalization, above);
          // `fixedCommitments` is passed directly so the purchased-item constraint works on
          // both entry points without touching the anchor plumbing.
          undefined,
          undefined,
          tripPreferencesForCreate,
          fixedCommitments,
          resolvedPinnedAnchor,
          await openSetSlotsForRun(tripId, baselineItems, resolvedPinnedAnchor),
          runRecordFor(runAuth, { tripId: tripId ?? null, comparisonId: comparison.id, createdBy: userId, tollRunId: createToll.tollRunId }),
        )
          // S1 (ledger `2026-10-09-s1-one-stay`, ruling 3): Optimize finished — pick the plan's stay.
          .then(() => scheduleStayPickLazy(tripId))
          .catch((err) => console.error("Background optimization error:", err));
      }

      // `runBasis` rides on the response so the surface can say WHY the run was free (LD 41):
      // "Included in your Trip Pass" and "free re-run" are different facts (§13). It is additive —
      // `CreateComparisonResult` carries an index signature and no client requires it.
      res.status(201).json({
        ...comparison,
        runBasis,
        ...(placedPinForCreate.placement ? { placement: placedPinForCreate.placement } : {}),
      });
    } catch (error) {
      console.error("Error creating comparison:", error);
      res.status(500).json({ message: "Failed to create comparison" });
    }
  });

  app.get("/api/dashboard/trip-scores", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;

      const allComps = await db
        .select({
          tripId: itineraryComparisons.tripId,
          selectedVariantId: itineraryComparisons.selectedVariantId,
          createdAt: itineraryComparisons.createdAt,
        })
        .from(itineraryComparisons)
        .where(eq(itineraryComparisons.userId, userId))
        .orderBy(desc(itineraryComparisons.createdAt));

      const seenTripIds = new Set<string>();
      const comps = allComps.filter(c => {
        if (!c.tripId || seenTripIds.has(c.tripId)) return false;
        seenTripIds.add(c.tripId);
        return true;
      });

      const variantIds = comps
        .map(c => c.selectedVariantId)
        .filter((v): v is string => !!v);

      const [variants, shares] = await Promise.all([
        variantIds.length
          ? db
              .select({ id: itineraryVariants.id, optimizationScore: itineraryVariants.optimizationScore })
              .from(itineraryVariants)
              .where(inArray(itineraryVariants.id, variantIds))
          : Promise.resolve([]),
        variantIds.length
          ? db
              .select({ variantId: sharedItineraries.variantId, shareToken: sharedItineraries.shareToken })
              .from(sharedItineraries)
              .where(inArray(sharedItineraries.variantId, variantIds))
          : Promise.resolve([]),
      ]);

      const scoreMap = new Map(variants.map(v => [v.id, v.optimizationScore]));
      const tokenMap = new Map(shares.map(s => [s.variantId, s.shareToken]));

      const result = comps
        .filter(c => !!c.tripId)
        .map(c => ({
          tripId: c.tripId!,
          optimizationScore: c.selectedVariantId ? (scoreMap.get(c.selectedVariantId) ?? null) : null,
          shareToken: c.selectedVariantId ? (tokenMap.get(c.selectedVariantId) ?? null) : null,
        }));

      res.json(result);
    } catch (error) {
      console.error("Error fetching trip scores:", error);
      res.status(500).json({ message: "Failed to fetch trip scores" });
    }
  });

  app.get("/api/itinerary-comparisons", heavyReadRateLimit, isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const comparisons = await db
        .select()
        .from(itineraryComparisons)
        .where(eq(itineraryComparisons.userId, userId))
        .orderBy(itineraryComparisons.createdAt);

      res.json(comparisons);
    } catch (error) {
      console.error("Error fetching comparisons:", error);
      res.status(500).json({ message: "Failed to fetch comparisons" });
    }
  });

  app.get("/api/itinerary-comparisons/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const result = await getComparisonWithVariants(req.params.id);

      if (!result) {
        return res.status(404).json({ message: "Comparison not found" });
      }

      if (result.comparison.userId !== userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { optimizationFeeRefundForComparison } = await import("./services/optimizer-run-refund.service");
      const optimizationFeeRefund = await optimizationFeeRefundForComparison({
        id: result.comparison.id,
        status: result.comparison.status ?? null,
        optimizationPaymentId: result.comparison.optimizationPaymentId ?? null,
      });
      const withRefund = {
        ...result,
        comparison: { ...result.comparison, optimizationFeeRefund },
      };

      // A7 (§M5 / §F2 / R128, ledger `2026-09-30-a7-version-per-option`): behind the flag, each
      // version names the option it anchors on and carries only the badges its metrics EARN; the
      // open set's options no version names are listed "not run". Derived here, never stored.
      if (versionPerOptionEnabled()) {
        const deco = await decorateComparison(withRefund.comparison.tripId ?? null, withRefund.variants as any);
        return res.json({
          ...withRefund,
          variants: withRefund.variants.map((v) => ({ ...v, ...deco.byVariant[v.id] })),
          notRunOptionIds: deco.notRunOptionIds,
        });
      }

      res.json(withRefund);
    } catch (error) {
      console.error("Error fetching comparison:", error);
      res.status(500).json({ message: "Failed to fetch comparison" });
    }
  });

  app.post("/api/itinerary-comparisons/:id/generate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const comparisonId = req.params.id;
      const { baselineItems: inlineBaselineItems, feedback: rawFeedback, optimizationPaymentId, pinnedAnchor: rawPinnedAnchor } = req.body;

      // Sprint-1 dislike loop (this inline registration is the LIVE POST /generate — it is
      // registered before the trips.routes.ts router is app.use()d, so it shadows the router's
      // copy; §9 route-shadow class). NOTE: the GET .../anchor-candidates read rail lives only on
      // the router, so it is reachable; but the pinned-anchor WRITE must land HERE to take effect.
      // whitelisted "what to fix" chips
      // from a re-run flow into TripPreferences.feedback, where
      // selectVariantStrategy gives them top priority over inferred preferences.
      const FEEDBACK_CHIPS = new Set(["too_expensive", "too_packed", "wrong_areas", "wrong_vibe"]);
      const dislikeFeedback: string[] = Array.isArray(rawFeedback)
        ? rawFeedback.filter((f: unknown): f is string => typeof f === "string" && FEEDBACK_CHIPS.has(f)).slice(0, 4)
        : [];

      const comparison = await db.query.itineraryComparisons.findFirst({
        where: eq(itineraryComparisons.id, comparisonId),
      });

      if (!comparison) {
        return res.status(404).json({ message: "Comparison not found" });
      }

      if (comparison.userId !== userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // ── Lane 5b: resolve the baseline BEFORE the pay gate ───────────────────────────────────
      // Order matters and is deliberate: the gate's third branch RECORDS a PaymentIntent on this
      // row via an atomic conditional claim (§15) — a PI can only ever be spent once. Resolving
      // the baseline first means a caller with nothing to optimize is never charged for a run that
      // cannot happen. (Pre-5b the gate ran first, so a 400 could follow a consumed PI.)
      let baselineItems: any[] = [];
      let fixedCommitments: FixedCommitment[] = [];

      if (comparison.tripId) {
        // THE RE-POINT (see the create handler for the full rationale). The stored `tripId` is
        // re-authorized here rather than trusted from the create-time check: access can be revoked
        // between the two calls, and this handler triggers a paid run over that trip's contents.
        // D17 (LD 42): the run is an item write — authorized by THE item-mutation predicate,
        // §12-narrowed (never pending), never the logistics READ tier. V-29 = option B (ledger
        // `2026-09-15-v29-one-trip-write-resolver`): that predicate is `authorizeTripLogistics`
        // with `requireWriteAccess: true`. Delta, by name — see the create handler above: (a) an
        // owner with no `trip_collaborators` row is no longer refused on their own plan; (b) the
        // trip author and an audit-logged admin gain write here.
        const denial = await authorizeTripLogistics(
          comparison.tripId,
          userId,
          "POST /api/itinerary-comparisons/:id/generate",
          { requireWriteAccess: true },
        );
        if (denial) return res.status(denial.status).json({ message: "Access denied" });
        // A bought ready-made comes complete: Optimize is refused outright, before the pay gate.
        const { readyMadeOptimizeRefusal } = await import("./services/ready-made-optimize-refusal");
        const complete = await readyMadeOptimizeRefusal(comparison.tripId);
        if (complete) return res.status(409).json(complete);

        const tripInputs = await loadTripOptimizerInputs(comparison.tripId);
        baselineItems = tripInputs.baselineItems;
        fixedCommitments = tripInputs.fixedCommitments;

        // A trip-linked comparison never falls through to the client's `baselineItems` snapshot —
        // on the regenerate path that snapshot is sessionStorage from the original run and can be
        // arbitrarily stale (it predates any purchase the traveler has since made).
        if (baselineItems.length === 0 && (await respondIfCartAwaitsConversion(userId, res))) return;
      } else if (inlineBaselineItems && inlineBaselineItems.length > 0) {
        baselineItems = inlineBaselineItems.map((item: any, index: number) => ({
          id: `inline-${index}`,
          name: item.name,
          description: item.description || "",
          serviceType: "external",
          price: parseFloat(item.price || "0"),
          // §13: no fabricated fallback rating — unknown stays unknown.
          rating: typeof item.rating === "number" ? item.rating : undefined,
          location: item.location || "",
          duration: item.duration || 120,
          dayNumber: item.dayNumber || Math.floor(index / 3) + 1,
          timeSlot: item.timeSlot || ["morning", "afternoon", "evening"][index % 3],
          category: item.category || "service",
          provider: item.provider || "Provider"
        }));
      } else if (comparison.userExperienceId) {
        const items = await db
          .select()
          .from(userExperienceItems)
          .where(eq(userExperienceItems.userExperienceId, comparison.userExperienceId));

        baselineItems = items.map((item) => ({
          id: item.id,
          // Lane 5a Defect 3: user-experience items already carry the catalog link — pass it on
          // instead of only using it to decide a label.
          providerServiceId: item.providerServiceId ?? undefined,
          name: item.name,
          description: item.description,
          serviceType: item.providerServiceId ? "provider" : "external",
          price: parseFloat(item.price || "0"),
          // §13: user-experience items have no rating source — omit, don't invent.
          location: item.location,
          duration: 120,
          dayNumber: 1,
          timeSlot: item.scheduledTime || "morning",
        }));
      } else if (!userId) {
        // GUEST-ONLY cart fallback — see the create handler's block for the full rationale and the
        // written-down retirement condition (G2 guest trips). Unreachable today: `isAuthenticated`.
        const cartItemsData = await db
          .select({
            cartItem: cartItems,
            service: providerServices,
          })
          .from(cartItems)
          .leftJoin(providerServices, eq(cartItems.serviceId, providerServices.id))
          .where(eq(cartItems.userId, userId));

        baselineItems = cartItemsData.map((item, index) => ({
          id: item.cartItem.id,
          // Lane 5a Defect 3: carry the joined service's catalog id (the `id` above is the cart row).
          providerServiceId: item.service?.id ?? undefined,
          name: item.service?.serviceName || "Unknown Service",
          description: item.service?.shortDescription,
          serviceType: item.service?.serviceType,
          price: parseFloat(item.service?.price || "0"),
          // §13: only the service's REAL aggregate; no 4.5 stand-in for unrated.
          rating: item.service?.averageRating ? parseFloat(item.service.averageRating) : undefined,
          location: item.service?.location,
          duration: 120,
          dayNumber: Math.floor(index / 3) + 1,
          timeSlot: ["morning", "afternoon", "evening"][index % 3],
        }));
      } else if (await respondIfCartAwaitsConversion(userId, res)) {
        return;
      }

      if (baselineItems.length === 0) {
        return res.status(400).json({
          message: comparison.tripId
            ? "No items to optimize. Add items to your trip first."
            : "No items to optimize. Add services to your cart or experience first.",
        });
      }

      // Same custom-pin gate as create: a signed placement is accepted, anything else is
      // re-geocoded, a type-only pin is 400 pinned_anchor_invalid, and a refusal returns
      // before the pay gate, the PaymentIntent claim, and the toll.
      const placedPinForGenerate = await placeCustomPinBeforeCharge({
        rawPin: rawPinnedAnchor,
        userId,
        tripId: comparison.tripId ? String(comparison.tripId) : null,
        activityStops: baselineItemsToAnchorStops(baselineItems),
      });
      if (!placedPinForGenerate.ok) {
        return res.status(placedPinForGenerate.status).json(placedPinForGenerate.body);
      }

      // ── Optimization authorization gate on REGENERATE (Lane 5a Defect 1) ────────────────────
      // Same defect as create: this handler fired the paid LLM run with zero payment verification.
      // The rule is now the SHARED predicate `resolveOptimizerRunAuthorization` (CLAUDE.md Locked
      // Decision 41, ledger `2026-09-05-trip-pass-run-gate`) — one implementation, this caller and
      // the create handler above (§18 rule 1). The four bases, unchanged in substance except for
      // the pass, which is what this lane added:
      //   (0) an ACTIVE TRIP PASS on this comparison's own trip covers the run (ruling
      //       2026-08-29-trip-pass). It was previously read at the CHARGE point only, so a covered
      //       traveler was refused 402 here after being told the run was included;
      //   (a) the caller has ANY completed optimization run in the last 24h  → the DOCUMENTED free
      //       re-run (identical clock/query to `POST /api/optimization-payments`, which answers
      //       `freeRerun:true, feeCents:0` in exactly this case); fee-literal-ok: comment
      //   (b) THIS comparison's own run was paid inside that same window (its
      //       `optimizationPaymentId` was Stripe-verified at create) — covers the re-run fired
      //       before the first run has stamped `optimizedAt`, so a just-paid user is never charged twice;
      //   (c) the request carries a fresh PaymentIntent that passes the SAME verification as create.
      //       Accepted only for a comparison that carries no payment yet (the `pending_payment` rows
      //       created by the unpaid surfaces), and the PI is recorded on the row by an ATOMIC
      //       conditional update — the claim STAYS HERE (§15: the predicate decides, it never writes),
      //       so a PI can never be spent twice.
      // Otherwise 402: the comparison is untouched and no AI call is made.
      // A paid run that stored no optimized version is refunded. That PaymentIntent does not
      // authorize another run. A run that stored a version still reuses its payment inside the window.
      const { recordedOptimizerPaymentForRetry } = await import("./services/optimizer-run-refund.service");
      const recordedPaymentId = await recordedOptimizerPaymentForRetry(comparison);
      const runAuth = await resolveOptimizerRunAuthorization(
        {
          userId,
          // §14: every target is read from the stored comparison, never from the body.
          tripId: comparison.tripId,
          userExperienceId: comparison.userExperienceId,
          optimizationPaymentId,
          recordedPaymentId,
          recordedPaymentAt: comparison.createdAt,
        },
        optimizerRunAuthorizationDeps,
      );
      if (runAuth.authorized === false) {
        if (runAuth.reason === "payment_rejected") {
          return res.status(runAuth.status).json(runAuth.body);
        }
        return res.status(402).json({
          error: "payment_required",
          message: "This optimization requires payment. Complete the optimization fee to re-run.",
        });
      }
      if (runAuth.basis === "paid" && runAuth.claimRequired) {
        const claimed = await db
          .update(itineraryComparisons)
          .set({ optimizationPaymentId: runAuth.optimizationPaymentId })
          .where(and(eq(itineraryComparisons.id, comparisonId), isNull(itineraryComparisons.optimizationPaymentId)))
          .returning({ id: itineraryComparisons.id });
        if (claimed.length === 0) {
          return res.status(409).json({
            error: "payment_already_recorded",
            message: "This comparison already has an optimization payment. Please start a new optimization.",
          });
        }
      }
      logOptimizerRunBasis(runAuth.basis, { tripId: comparison.tripId, comparisonId });
      // The toll (ruling `2026-09-25-planning-tolls`) — the same one implementation create uses.
      const genToll = await recordOptimizerRunTollFor(runAuth, {
        comparisonId,
        tripId: comparison.tripId,
        userExperienceId: comparison.userExperienceId,
        actor: userId,
      });

      // Resolve the pin before the started response. A pin that does not resolve
      // after this comparison's payment is authorized fails the run here; it is
      // not handed to the optimizer as "no pin" (auto anchors).
      const resolvedPinnedAnchor = await resolveOptimizerPinnedAnchor(
        rawPinnedAnchor,
        baselineItems,
      );
      if (paidPinFellBack(rawPinnedAnchor, resolvedPinnedAnchor)) {
        const failed = await recordUnresolvedPaidPin(comparisonId);
        return res.status(200).json({
          ...failed,
          runBasis: runAuth.basis,
          ...(placedPinForGenerate.placement ? { placement: placedPinForGenerate.placement } : {}),
        });
      }

      // Same shared catalog query as the create path (L6, ledger
      // 2026-08-22-optimizer-catalog-honesty): active + APPROVED + destination-scoped.
      const availableServices = await loadOptimizerCatalog(comparison.destination);

      // LD 41: the basis rides on the response for the same reason it does on create — the
      // surface must be able to say "included in your Trip Pass" rather than guess (§13).
      res.json({ message: "Optimization started", status: "generating", runBasis: runAuth.basis, ...(placedPinForGenerate.placement ? { placement: placedPinForGenerate.placement } : {}) });

      // Build trip preferences for the adaptive variant strategy. Dislike
      // feedback applies even without a trip row (it's an explicit instruction,
      // not an inferred preference).
      let tripPreferencesForGen: TripPreferences | undefined =
        dislikeFeedback.length > 0 ? { feedback: dislikeFeedback } : undefined;
      if (comparison.tripId) {
        const tripRowForGen = await storage.getTrip(comparison.tripId);
        if (tripRowForGen) {
          const prefsForGen = (tripRowForGen.preferences as Record<string, any>) || {};
          tripPreferencesForGen = {
            eventType: tripRowForGen.eventType,
            budget: tripRowForGen.budget ? parseFloat(tripRowForGen.budget) : null,
            travelStyles: Array.isArray(prefsForGen.travelStyles) ? prefsForGen.travelStyles : [],
            ...(dislikeFeedback.length > 0 ? { feedback: dislikeFeedback } : {}),
          };
        }
      }

      generateOptimizedItineraries(
        comparisonId,
        userId,
        baselineItems,
        availableServices,
        comparison.destination || "Unknown",
        comparison.startDate || new Date().toISOString(),
        comparison.endDate || new Date().toISOString(),
        comparison.budget ? parseFloat(comparison.budget) : undefined,
        comparison.travelers || 1,
        comparison.tripId || undefined,
        undefined,
        tripPreferencesForGen,
        fixedCommitments,
        resolvedPinnedAnchor,
        await openSetSlotsForRun(comparison.tripId, baselineItems, resolvedPinnedAnchor),
        runRecordFor(runAuth, { tripId: comparison.tripId ?? null, comparisonId, createdBy: userId, tollRunId: genToll.tollRunId }),
      )
        // S1 (ledger `2026-10-09-s1-one-stay`, ruling 3): Optimize finished — pick the plan's stay.
        .then(() => scheduleStayPickLazy(comparison.tripId))
        .catch((err) => console.error("Background optimization error:", err));

    } catch (error) {
      console.error("Error starting optimization:", error);
      res.status(500).json({ message: "Failed to start optimization" });
    }
  });

  app.post("/api/itinerary-comparisons/:id/select", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { variantId } = req.body;

      const comparison = await db.query.itineraryComparisons.findFirst({
        where: eq(itineraryComparisons.id, req.params.id),
      });

      if (!comparison) {
        return res.status(404).json({ message: "Comparison not found" });
      }

      if (comparison.userId !== userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const result = await selectVariant(req.params.id, variantId);

      if (!result.success) {
        return res.status(400).json({ message: result.error });
      }

      res.json({ message: "Variant selected", variant: result.variant });
    } catch (error) {
      console.error("Error selecting variant:", error);
      res.status(500).json({ message: "Failed to select variant" });
    }
  });

  app.post("/api/itinerary-comparisons/:id/apply-to-cart", isAuthenticated, async (req, res) => {
    try {
      // R131 (ledger `2026-09-26-apply-to-cart-flag-off`): OFF by default — refused 410
      // `apply_to_cart_disabled` BEFORE any read or write. Full retirement = Trip Slip map step 7.
      if (refuseIfComparisonApplyToCartDisabled(res)) return;
      const userId = getUserId(req)!;
      const comparisonId = req.params.id;

      const comparison = await db.query.itineraryComparisons.findFirst({
        where: eq(itineraryComparisons.id, comparisonId),
      });

      if (!comparison || comparison.userId !== userId) {
        return res.status(404).json({ message: "Comparison not found" });
      }

      if (!comparison.selectedVariantId) {
        return res.status(400).json({ message: "No variant selected" });
      }

      const variantItems = await db
        .select()
        .from(itineraryVariantItems)
        .where(eq(itineraryVariantItems.variantId, comparison.selectedVariantId));

      // W2: routed through the projection module (the single cart writer). The storage
      // implementation performs the IDENTICAL delete-all-then-insert-per-variant-item this
      // replaced (same rows, same notes string, same providerServiceId filter).
      const itemsAdded = await cartProjection.replaceUserCartWithVariantItems(userId, variantItems);

      // W5 companion (H6): the writer has ALWAYS skipped variant items with no
      // `providerServiceId` (an AI-invented activity has no catalog row, so there is nothing to
      // put in a cart) — but the response reported `variantItems.length`, so the traveler was told
      // "9 items added" when 4 landed. The BEHAVIOR is deliberately unchanged (scope §1 W5: "do
      // not change its behavior, just stop it being silent"); only the reporting becomes honest —
      // the real inserted count plus an explicit skip count and message (§13).
      const skippedExternalItems = variantItems.length - itemsAdded;

      // Fire-and-forget: T4 funnel event
      trackFunnelEvent({
        userId,
        eventType: "cart_populated",
        funnelStage: "T4",
      }).catch(() => {}); // fire-and-forget funnel event — never blocks cart response

      res.json({
        message:
          skippedExternalItems > 0
            ? `Cart updated with ${itemsAdded} bookable item${itemsAdded === 1 ? "" : "s"}. ` +
              `${skippedExternalItems} item${skippedExternalItems === 1 ? " is" : "s are"} not bookable ` +
              `on Traveloure and stayed on your itinerary only.`
            : "Cart updated with selected itinerary",
        itemsAdded,
        skippedExternalItems,
      });
    } catch (error) {
      console.error("Error applying to cart:", error);
      res.status(500).json({ message: "Failed to apply itinerary to cart" });
    }
  });

  // === COORDINATION HUB API ROUTES ===

  // Vendor Availability Slots
  app.get("/api/vendor-availability/:serviceId", async (req, res) => {
    try {
      const { serviceId } = req.params;
      const { date } = req.query;
      // L2-1 (AUDIT-BACKOFFICE-OPS.md batch L2): this route is unauthenticated and had no owner
      // test at all, so a suspended earner's slots stayed readable and bookable here even after the
      // listing and calendar reads stopped showing them. The owner test is the shared predicate the
      // public reads use, which now carries the suspension clause.
      //
      // What this does NOT fix, and is recorded rather than quietly half-fixed: the route still
      // returns raw rows including `bookedCount`, `providerId` and internal pricing, which is L2-3
      // in the same audit and its own batch. This adds the standing gate; it does not redact the
      // payload.
      const service = await storage.getProviderServiceById(serviceId);
      if (!service || !(await listingOwnerIsPublic(service.userId))) {
        return res.status(404).json({ message: "Service not found" });
      }
      const slots = await storage.getVendorAvailabilitySlots(serviceId, date as string | undefined);
      res.json(slots);
    } catch (error) {
      console.error("Error fetching availability slots:", error);
      res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  app.get("/api/provider/availability", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const slots = await storage.getProviderAvailabilitySlots(userId);
      res.json(slots);
    } catch (error) {
      console.error("Error fetching provider availability:", error);
      res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  // C2 repair: the client (provider-availability-manager.tsx) previously POSTed a
  // {dayOfWeek, startTime, endTime, isAvailable, pricingModifier} weekly-schedule shape
  // that this handler's zod never accepted (it required serviceId + date) — every real
  // submit 400d, so no slots ever existed. Aligned the zod to the actual
  // vendor_availability_slots columns (C0-canonical: date + startTime/endTime + capacity,
  // no dayOfWeek/isAvailable/notes — those columns don't exist on this table) and added
  // the missing §14 ownership check: serviceId must belong to the session's own
  // provider_services row, or a provider could create slots on another provider's service.
  app.post("/api/provider/availability", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const availabilityInput = z.object({
        serviceId: z.string().min(1),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
        startTime: z.string().min(1).max(10),
        endTime: z.string().min(1).max(10),
        capacity: z.number().int().min(1).max(1000).optional(),
      }).parse(req.body);

      // P0-8: the one-off rail took ANY two strings, so a slot could be saved ending before it
      // started while the weekly rail refused the same window. One rule, both rails
      // (shared/availability-window.ts). Stated tightening: the times must now be zero-padded
      // HH:MM, which is what `<input type="time">` emits and what the weekly rail already demanded.
      if (!availabilityWindowValid(availabilityInput.startTime, availabilityInput.endTime)) {
        return res.status(400).json({ message: AVAILABILITY_WINDOW_COPY.endAfterStart });
      }

      // §14 ownership check: a provider must not create slots on another provider's service.
      const ownedService = await storage.getProviderServiceById(availabilityInput.serviceId);
      if (!ownedService || ownedService.userId !== userId) {
        return res.status(403).json({ message: "You do not own this service" });
      }

      const slot = await storage.createVendorAvailabilitySlot({ ...availabilityInput, providerId: userId });
      res.status(201).json(slot);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error creating availability slot:", error);
      res.status(500).json({ message: "Failed to create availability slot" });
    }
  });

  app.patch("/api/provider/availability/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const updateInput = z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD").optional(),
        startTime: z.string().min(1).max(10).optional(),
        endTime: z.string().min(1).max(10).optional(),
        capacity: z.number().int().min(1).max(1000).optional(),
        status: z.enum(["available", "blocked"]).optional(),
      }).parse(req.body);
      const existingSlot = await storage.getVendorAvailabilitySlot(req.params.id);
      if (!existingSlot) return res.status(404).json({ message: "Slot not found" });
      if (existingSlot.providerId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const slot = await storage.updateVendorAvailabilitySlot(req.params.id, updateInput);
      res.json(slot);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error updating availability slot:", error);
      res.status(500).json({ message: "Failed to update availability slot" });
    }
  });

  app.delete("/api/provider/availability/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existingSlot = await storage.getVendorAvailabilitySlot(req.params.id);
      if (!existingSlot) return res.status(404).json({ message: "Slot not found" });
      if (existingSlot.providerId !== userId) return res.status(403).json({ message: "Unauthorized" });
      await storage.deleteVendorAvailabilitySlot(req.params.id);
      res.json({ message: "Slot deleted" });
    } catch (error) {
      console.error("Error deleting availability slot:", error);
      res.status(500).json({ message: "Failed to delete availability slot" });
    }
  });

  // ── AC-1 (provider money-hardening lane, ruling 42): `POST /api/vendor-availability/:id/book`
  //    is DELETED, not hardened. ────────────────────────────────────────────────────────────────
  // The whole handler was `storage.bookSlot(req.params.id)` behind `isAuthenticated` and nothing
  // else: no ownership check, no purchase, no booking row — so any authenticated account could
  // increment any provider's `booked_count` and flip their slots to `fully_booked`, exhausting a
  // competitor's sellable inventory. It was IRREVERSIBLE by design: the TTL sweep reclaims capacity
  // by iterating provisional `service_bookings` rows and releasing `row.slotId`, and this endpoint
  // created no row, so there was nothing to sweep and `storage.releaseSlot` had no reachable caller.
  // It had ZERO consumers — `vendor-availability` appears nowhere under `client/src`.
  // An endpoint with no consumer and an irreversible effect is deleted rather than gated: gating it
  // would have preserved a second, unaudited way to consume inventory alongside the checkout spine.
  // The legitimate claim path is unchanged and untouched: `storage.bookSlot` is still the atomic
  // conditional the checkout calls (`payments.routes.ts`), paired with `releaseSlot` and the sweep.

  // Coordination States
  app.get("/api/coordination-states", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const states = await storage.getCoordinationStates(userId);
      res.json(states);
    } catch (error) {
      console.error("Error fetching coordination states:", error);
      res.status(500).json({ message: "Failed to fetch coordination states" });
    }
  });

  app.get("/api/coordination-states/:id", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      res.json(state);
    } catch (error) {
      console.error("Error fetching coordination state:", error);
      res.status(500).json({ message: "Failed to fetch coordination state" });
    }
  });

  app.get("/api/coordination-states/active/:experienceType", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const state = await storage.getActiveCoordinationState(userId, req.params.experienceType);
      res.json(state || null);
    } catch (error) {
      console.error("Error fetching active coordination state:", error);
      res.status(500).json({ message: "Failed to fetch active coordination state" });
    }
  });

  app.post("/api/coordination-states", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const coordInput = z.object({
        experienceType: z.string().min(1).max(100),
        title: z.string().min(1).max(255).optional(),
        status: z.string().max(50).optional(),
        metadata: z.record(z.any()).optional(),
        tripId: z.string().min(1).max(255).optional(),
      }).parse(req.body);
      // D-BUDGET(interim): persist the event budget into the existing `budget` jsonb column
      // ({ amount: dollars, currency }). The request carries it as metadata.budget (dollars); the
      // fee reads budget.amount ×100 (GET /fee). NOTE: title/metadata are accepted but map to no
      // columns and are silently dropped by Drizzle — filed known-issue, not fixed here.
      const budgetAmount = Number((coordInput.metadata as any)?.budget);
      const budget = Number.isFinite(budgetAmount) && budgetAmount > 0
        ? { amount: budgetAmount, currency: "USD" }
        : undefined;
      // Trip-Canon Lane 2: coordination_states.tripId is a reader-without-writer
      // (GET /api/trips/:tripId/coordination-states reads it, but nothing wrote it).
      // §14 posture: never trust a body-supplied tripId/ownership linkage without
      // server verification — load the trip and require the session user own it.
      // 404 on missing trip, 403 on mismatch. Absent/invalid tripId → create without
      // one, exactly as before (honest null, not a fabricated link).
      let tripId: string | undefined;
      if (coordInput.tripId) {
        const trip = await storage.getTrip(coordInput.tripId);
        if (!trip) {
          return res.status(404).json({ message: "Trip not found" });
        }
        if (trip.userId !== userId) {
          return res.status(403).json({ message: "You do not own this trip" });
        }
        tripId = coordInput.tripId;
      }
      const { tripId: _omitTripId, ...coordInputRest } = coordInput;
      const state = await storage.createCoordinationState({
        ...coordInputRest,
        userId,
        ...(budget ? { budget } : {}),
        ...(tripId ? { tripId } : {}),
      });
      res.status(201).json(state);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error creating coordination state:", error);
      res.status(500).json({ message: "Failed to create coordination state" });
    }
  });

  app.patch("/api/coordination-states/:id", isAuthenticated, async (req, res) => {
    try {
      const coordUpdateInput = z.object({
        title: z.string().min(1).max(255).optional(),
        status: z.string().max(50).optional(),
        metadata: z.record(z.any()).optional(),
      }).parse(req.body);
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      // D-BUDGET(interim): if the patch carries metadata.budget, persist it to the `budget` column
      // (same { amount: dollars, currency } contract as create).
      const patchBudgetAmount = Number((coordUpdateInput.metadata as any)?.budget);
      const budgetPatch = Number.isFinite(patchBudgetAmount) && patchBudgetAmount > 0
        ? { budget: { amount: patchBudgetAmount, currency: "USD" } }
        : {};
      const updated = await storage.updateCoordinationState(req.params.id, { ...coordUpdateInput, ...budgetPatch });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error updating coordination state:", error);
      res.status(500).json({ message: "Failed to update coordination state" });
    }
  });

  app.patch("/api/coordination-states/:id/status", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;

      const isTraveler = state.userId === userId;
      const isCoordinator = state.assignedExpertId === userId;

      if (!isTraveler && !isCoordinator) {
        return res.status(403).json({ message: "Unauthorized" });
      }

      const { status, ...historyEntry } = req.body;

      // The status this request was decided against. V-25(b) (§15/§18b; ledger
      // `2026-09-15-v23-v25-from-state-guards`): BOTH arms pass it to the writer, which turns the
      // UPDATE into `… WHERE id = ? AND status IN (…)`. Everything below is a PRE-CHECK and
      // therefore only the error message — the row is read here, so two concurrent requests both
      // pass their own check and the guard is what makes exactly one of them land.
      const fromStatus = state.status ?? "intake";

      // BOTH ARMS' RULES LIVE IN ONE MODULE — `server/utils/coordination-from-states.ts` (D-39,
      // ledger `2026-09-15-d36-d39-completion-declared`; §18 rule 1). The ordering list that used to
      // be declared inline here moved there so the nightly job's window close can read the SAME one.
      const {
        coordinatorMayAdvance,
        travelerMaySet,
      } = await import("./utils/coordination-from-states");

      if (isTraveler) {
        // THE TRAVELER ARM NOW HAS ITS RULE — brief §15 F3, owned by D-39 and answered here. The
        // traveler's ONE move on this rail is to OBJECT inside the declared window
        // (`completion_declared → disputed`); every other target is refused with the reason. The
        // §19 shape: an allow-list of targets, each naming the statuses it may consume.
        if (typeof status !== "string" || !travelerMaySet(fromStatus, status)) {
          return res.status(403).json({
            message:
              "As the traveler you can only dispute an engagement your coordinator has declared complete.",
            reason: "traveler_transition_not_allowed",
            currentStatus: fromStatus,
          });
        }
      } else {
        // Coordinators can only advance status forward — never regress or cancel — and, since D-39,
        // never to `completed`: the coordinator DECLARES, and the WINDOW closes the engagement.
        const verdict = coordinatorMayAdvance(fromStatus, String(status));
        if (!verdict.ok) {
          return res.status(403).json({
            message:
              verdict.reason === "window_closes_engagement"
                ? "Declare the engagement complete instead — it completes on its own once the traveler's window closes."
                : "Coordinators can only advance status forward",
            reason: verdict.reason,
            currentStatus: fromStatus,
          });
        }
      }

      // V-25(b): BOTH arms pass the status they read through this ONE call site, so both are guarded
      // by construction — whatever an arm is allowed to set, it sets against the row it actually read.
      const updated = await storage.updateCoordinationStatus(req.params.id, status, historyEntry, [fromStatus]);
      if (!updated) {
        // Lost race (or the row moved between the read and the write). Nothing was written and
        // nothing was appended to `state_history`.
        return res.status(409).json({
          message: "This engagement changed while your update was in flight. Reload and try again.",
          currentStatus: fromStatus,
        });
      }
      res.json(updated);
    } catch (error) {
      console.error("Error updating coordination status:", error);
      res.status(500).json({ message: "Failed to update coordination status" });
    }
  });

  app.delete("/api/coordination-states/:id", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      await storage.deleteCoordinationState(req.params.id);
      res.json({ message: "Coordination state deleted" });
    } catch (error) {
      console.error("Error deleting coordination state:", error);
      res.status(500).json({ message: "Failed to delete coordination state" });
    }
  });

  // Coordination Bookings
  app.get("/api/coordination-states/:coordinationId/bookings", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.coordinationId);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const bookings = await storage.getCoordinationBookings(req.params.coordinationId);
      res.json(bookings);
    } catch (error) {
      console.error("Error fetching coordination bookings:", error);
      res.status(500).json({ message: "Failed to fetch bookings" });
    }
  });

  app.post("/api/coordination-states/:coordinationId/bookings", isAuthenticated, async (req, res) => {
    try {
      const bookingInput = z.object({
        itemType: z.string().min(1),
        itemId: z.string().min(1),
        itemName: z.string().min(1).max(255),
        vendorName: z.string().min(1).max(255).optional(),
        serviceType: z.string().max(100).optional(),
        status: z.string().max(50).optional(),
        amount: z.string().optional(),
        scheduledDate: z.string().optional(),
        notes: z.string().max(1000).optional(),
      }).parse(req.body);
      const state = await storage.getCoordinationState(req.params.coordinationId);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const booking = await storage.createCoordinationBooking({ 
        ...bookingInput, 
        coordinationId: req.params.coordinationId 
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error creating coordination booking:", error);
      res.status(500).json({ message: "Failed to create booking" });
    }
  });

  app.patch("/api/coordination-bookings/:id", isAuthenticated, async (req, res) => {
    try {
      const bookingUpdateInput = z.object({
        vendorName: z.string().min(1).max(255).optional(),
        serviceType: z.string().max(100).optional(),
        status: z.string().max(50).optional(),
        amount: z.string().optional(),
        scheduledDate: z.string().optional(),
        notes: z.string().max(1000).optional(),
      }).parse(req.body);
      const userId = getUserId(req)!;
      const booking = await storage.getCoordinationBooking(req.params.id);
      if (!booking) return res.status(404).json({ message: "Booking not found" });
      const state = await storage.getCoordinationState(booking.coordinationId);
      if (!state || state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const updated = await storage.updateCoordinationBooking(req.params.id, bookingUpdateInput);
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("Error updating coordination booking:", error);
      res.status(500).json({ message: "Failed to update booking" });
    }
  });

  app.post("/api/coordination-bookings/:id/confirm", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getCoordinationBooking(req.params.id);
      if (!booking) return res.status(404).json({ message: "Booking not found" });
      const state = await storage.getCoordinationState(booking.coordinationId);
      if (!state || state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const { bookingReference, confirmationDetails } = req.body;
      const updated = await storage.confirmCoordinationBooking(req.params.id, bookingReference, confirmationDetails);
      res.json(updated);
    } catch (error) {
      console.error("Error confirming booking:", error);
      res.status(500).json({ message: "Failed to confirm booking" });
    }
  });

  app.delete("/api/coordination-bookings/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const booking = await storage.getCoordinationBooking(req.params.id);
      if (!booking) return res.status(404).json({ message: "Booking not found" });
      const state = await storage.getCoordinationState(booking.coordinationId);
      if (!state || state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      await storage.deleteCoordinationBooking(req.params.id);
      res.json({ message: "Booking deleted" });
    } catch (error) {
      console.error("Error deleting booking:", error);
      res.status(500).json({ message: "Failed to delete booking" });
    }
  });

  // ── Event Coordination Extensions (CON-A.P4 / Stage 2) ─────────────────
  // Wire resolveCoordinationFee + buildEventTimeline into the coordination state
  // surface so the frontend can display fee previews and event timelines.

  app.get("/api/coordination-states/:id/fee", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });

      const eventType = state.experienceType;
      // D-BUDGET(interim): read the event budget from the `budget` jsonb column
      // ({ amount: dollars, currency }), NOT total_estimated_cost (which means *cost*, not budget).
      // Absent/{}/non-positive → 0 → intentional floor-only (max(floor, 8%×0) = floor).
      const budgetDollars = Number((state.budget as any)?.amount);
      const budgetCents = Number.isFinite(budgetDollars) && budgetDollars > 0
        ? Math.round(budgetDollars * 100)
        : 0;

      // Paid-signal credit (§7, scoped by migration 126): surface the traveler's total available
      // paid-optimize credit in the QUOTE, filtered to the same event type so cross-event bleeding
      // is impossible (legacy null-event credits are still eligible). Read-only — not consumed here;
      // consumption happens under the atomic claim in /pay.
      const availableCreditCents = await getAvailableCoordinationCreditCents(userId, eventType);
      const fee = await resolveCoordinationFee(eventType, budgetCents, availableCreditCents);
      res.json({ ...fee, feePaymentStatus: state.feePaymentStatus });
    } catch (error) {
      console.error("Error resolving coordination fee:", error);
      res.status(500).json({ message: "Failed to resolve coordination fee" });
    }
  });

  // ── Coordination fee CAPTURE (§7 "Quote-only → CAPTURED", ratified Jul 22, 2026) ──────
  // Charges the server-derived coordination fee for real, mirroring optimization-payments.
  //   POST /api/coordination-states/:id/pay          → atomic-claim + Stripe PaymentIntent (net of credit)
  //   POST /api/coordination-states/:id/pay/confirm   → verify intent, mark paid, record platform_revenue
  // §14: amount derived server-side from the state's own experienceType + budget (never req.body).
  // §15: atomic conditional UPDATE + deterministic Stripe idempotencyKey, both directions.
  app.post("/api/coordination-states/:id/pay", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    const coordinationId = req.params.id;
    const userId = getUserId(req)!;
    // WG-1: in traveler waitlist mode no payment may start. This gate runs before any read or Stripe call.
    const waitlistGate = await waitlistPurchaseDecisionFor(userId);
    if (!waitlistGate.allowed) {
      return res.status(403).json({ code: TRAVELER_WAITLIST, message: TRAVELER_WAITLIST_MESSAGE });
    }
    let claimedCreditCents = 0;
    try {
      const state = await storage.getCoordinationState(coordinationId);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      if (state.feePaymentStatus === "paid") {
        return res.json({ alreadyPaid: true, feePaymentStatus: "paid" });
      }
      if (state.feePaymentStatus === "refunded") {
        return res.json({ alreadyRefunded: true, feePaymentStatus: "refunded" });
      }

      // §15 step 1 — claim the state atomically (unpaid → pending). The `WHERE ... IN (unpaid)` guard
      // is the concurrency lock: only one caller wins. A loser returns the in-flight PI (or 409 if the
      // winner hasn't stored it yet), never a second charge.
      const claimed = await db
        .update(coordinationStates)
        .set({ feePaymentStatus: "pending" })
        .where(and(
          eq(coordinationStates.id, coordinationId),
          eq(coordinationStates.feePaymentStatus, "unpaid"),
        ))
        .returning({ id: coordinationStates.id });
      if (claimed.length === 0) {
        const fresh = await storage.getCoordinationState(coordinationId);
        if (fresh?.feePaymentStatus === "paid") return res.json({ alreadyPaid: true, feePaymentStatus: "paid" });
        if (fresh?.feePaymentStatus === "refunded") return res.json({ alreadyRefunded: true, feePaymentStatus: "refunded" });
        if (fresh?.feePaymentIntentId) {
          const stripeR = new Stripe(getStripeSecretKey() || "", { apiVersion: "2024-12-18.acacia" as any });
          const existingPi = await stripeR.paymentIntents.retrieve(fresh.feePaymentIntentId);
          return res.json({
            clientSecret: existingPi.client_secret,
            paymentIntentId: existingPi.id,
            feeCents: fresh.feeAmountCents ?? existingPi.amount,
            creditCents: fresh.feeCreditCents ?? 0,
            currency: (existingPi.currency ?? "usd").toUpperCase(),
            reused: true,
          });
        }
        return res.status(409).json({ error: "payment_in_progress", message: "A payment for this engagement is already being created — retry shortly." });
      }

      try {
        // §14 — derive the fee from the state's own experienceType + budget. Never trust the client.
        const eventType = state.experienceType;
        const budgetDollars = Number((state.budget as any)?.amount);
        const budgetCents = Number.isFinite(budgetDollars) && budgetDollars > 0 ? Math.round(budgetDollars * 100) : 0;

        // §7 / migration 126: Consume ALL eligible credits for this event type (atomic — §15).
        //
        // Step 1: compute the gross fee (0 credits) so we know the ceiling for credit consumption.
        //   Passing 0 credits means resolveCoordinationFee returns feeCents = rawFeeCents (the floor
        //   or percent, whichever is larger). We need this number to cap the claim so credits beyond
        //   the ceiling are preserved for a future engagement rather than wasted.
        const { feeCents: grossFeeCents } = await resolveCoordinationFee(eventType, budgetCents, 0);
        //
        // Step 2: atomically claim all eligible credits up to the gross fee ceiling, scoped to the
        //   same event type as this coordination. Credits with event_type IS NULL (legacy) are also
        //   eligible. Oldest credits are consumed first. The `consumed IS NULL` guard on the UPDATE
        //   is the concurrency lock — two coordinations racing for the same credits, only one wins
        //   each row.
        claimedCreditCents = await claimCoordinationCredit(userId, coordinationId, eventType, grossFeeCents);
        //
        // Step 3: recompute the net fee with the actually-consumed credit total.
        const { feeCents: netFeeCents, breakdown, rule } = await resolveCoordinationFee(eventType, budgetCents, claimedCreditCents);

        // Fully-credited edge (only reachable if an admin sets a $0 floor AND 0% while a credit exists):
        // no Stripe charge, mark paid immediately, record nothing.
        if (netFeeCents <= 0) {
          await db
            .update(coordinationStates)
            .set({ feePaymentStatus: "paid", feeAmountCents: 0, feeCreditCents: claimedCreditCents, feePaidAt: new Date() })
            .where(eq(coordinationStates.id, coordinationId));
          return res.json({ paid: true, feeCents: 0, creditCents: claimedCreditCents, feePaymentStatus: "paid" });
        }

        // FP-1 one-click: charge the saved default card off-session when the client asks —
        // same server-derived netFeeCents (§14 unchanged; useSavedCard is only a consent flag),
        // same deterministic idempotency key (§15). On success the client calls the normal
        // /pay/confirm with this PI id (confirm contract unchanged); requires_action falls back
        // to the payment sheet; no saved method falls through to the sheet flow below.
        if (req.body?.useSavedCard === true) {
          const { stripePaymentService } = await import("./services/stripe-payment.service");
          const oneClick = await stripePaymentService.chargeSavedMethod(userId, {
            amountCents: netFeeCents,
            currency: "usd",
            metadata: {
              type: "coordination_fee",
              coordinationId,
              userId,
              eventType: eventType ?? "",
              creditCents: String(claimedCreditCents),
            },
            description: `Traveloure event coordination fee (${eventType})`,
            idempotencyKey: `coord-fee-${coordinationId}`,
          });
          // A DECLINE is its own answer (ledger `2026-11-30-optimize-one-tap` generalises the outcome): nothing was
          // charged, there is no PaymentIntent to record, and the payer must be told the card failed rather than be
          // dropped into a second sheet with no explanation.
          if (oneClick.status === "declined") {
            return res.status(402).json({ error: "card_declined", message: oneClick.message || "That card was declined." });
          }
          if (oneClick.status !== "no_saved_method") {
            await db
              .update(coordinationStates)
              .set({ feePaymentIntentId: oneClick.paymentIntentId, feeAmountCents: netFeeCents, feeCreditCents: claimedCreditCents })
              .where(eq(coordinationStates.id, coordinationId));
            if (oneClick.status === "succeeded") {
              return res.json({
                oneClick: true,
                status: "succeeded",
                paymentIntentId: oneClick.paymentIntentId,
                feeCents: netFeeCents,
                creditCents: claimedCreditCents,
                currency: "USD",
                rule,
                breakdown,
              });
            }
            return res.json({
              oneClick: false,
              requiresAction: true,
              clientSecret: oneClick.clientSecret,
              paymentIntentId: oneClick.paymentIntentId,
              feeCents: netFeeCents,
              creditCents: claimedCreditCents,
              currency: "USD",
              rule,
              breakdown,
            });
          }
        }

        const stripe = new Stripe(getStripeSecretKey() || "", { apiVersion: "2024-12-18.acacia" as any });
        // FP-1/FP-2 parity: attach the durable customer so this sheet ALSO offers saved cards
        // and can vault a new one (the optimize + cart sheets already do) — the asymmetry FP-2's
        // ground-truth flagged.
        const { stripePaymentService: fpService } = await import("./services/stripe-payment.service");
        const coordCustomerId = await fpService.getOrCreateCustomer(userId).catch(() => null);
        // #973: attaching the customer is OPTIONAL (falls back to a customer-less PI), but if
        // the stored id has gone stale, recover once via the shared #973 helper rather than
        // 500ing (which previously left the atomic claim rolled back to "unpaid" every retry).
        // Stripe rejects reusing an idempotencyKey with different params (`customer` differs on
        // the recovery retry) — vary the key on attempt 2 so the retry can actually land.
        const buildCoordinationPaymentIntent = (customerId: string | undefined, idempotencyKey: string) =>
          stripe.paymentIntents.create(
            {
              amount: netFeeCents,
              currency: "usd",
              ...(customerId ? { customer: customerId, setup_future_usage: "off_session" as const } : {}),
              metadata: {
                type: "coordination_fee",
                coordinationId,
                userId,
                eventType: eventType ?? "",
                creditCents: String(claimedCreditCents),
              },
              description: `Traveloure event coordination fee (${eventType})`,
              // LD 43(c): the coordination fee is a platform charge, so it offers wallets too.
              // Like the optimizer site, this one named neither option before, so what it offered
              // was an API-version default. `allow_redirects: 'never'` — the fee sheet confirms in
              // place with `redirect: 'if_required'`; wallets are not redirect methods.
              automatic_payment_methods: { enabled: true, allow_redirects: "never" as const },
            },
            { idempotencyKey },
          );
        const paymentIntent = coordCustomerId
          ? await fpService.runWithCustomerRecovery(userId, coordCustomerId, (cid, attempt) =>
              buildCoordinationPaymentIntent(
                cid,
                attempt === 1 ? `coord-fee-${coordinationId}` : `coord-fee-${coordinationId}-recover`,
              ),
            )
          : await buildCoordinationPaymentIntent(undefined, `coord-fee-${coordinationId}`);

        await db
          .update(coordinationStates)
          .set({ feePaymentIntentId: paymentIntent.id, feeAmountCents: netFeeCents, feeCreditCents: claimedCreditCents })
          .where(eq(coordinationStates.id, coordinationId));

        return res.json({
          clientSecret: paymentIntent.client_secret,
          paymentIntentId: paymentIntent.id,
          feeCents: netFeeCents,
          creditCents: claimedCreditCents,
          currency: "USD",
          rule,
          breakdown,
        });
      } catch (inner) {
        // Roll back so a retry starts clean: release the claimed credit and return the state to unpaid.
        // Best-effort rollback, still re-throwing the original error. A step that FAILS strands state
        // a human must repair — a credit the traveler cannot use again, or a claim stuck `pending`
        // that answers every retry with 409 — so it raises an ops alert (admin notifications list +
        // the daily digest), never just a log line (board #1174, ledger `2026-09-23-phase2-messages`).
        const { raiseOpsAlert } = await import("./services/ops-alert.service");
        const alertContext = { coordinationId, userId, claimedCreditCents, originalError: inner instanceof Error ? inner.message : String(inner) };
        if (claimedCreditCents > 0) await releaseCoordinationCredit(coordinationId).catch((rollbackErr) =>
          raiseOpsAlert({
            type: "coordination_rollback_failed",
            reason: "release_credit",
            message: `Coordination ${coordinationId}: releasing a claimed $${(claimedCreditCents / 100).toFixed(2)} credit failed after the fee payment could not be created. The credit is still marked used — release it by hand.`,
            metadata: alertContext,
            error: rollbackErr,
          }),
        );
        await db
          .update(coordinationStates)
          .set({ feePaymentStatus: "unpaid" })
          .where(and(eq(coordinationStates.id, coordinationId), eq(coordinationStates.feePaymentStatus, "pending")))
          .catch((rollbackErr) =>
            raiseOpsAlert({
              type: "coordination_rollback_failed",
              reason: "reset_status",
              message: `Coordination ${coordinationId}: resetting the fee status to 'unpaid' failed after the fee payment could not be created. It is stuck 'pending', so every retry is refused — reset it by hand.`,
              metadata: alertContext,
              error: rollbackErr,
            }),
          );
        throw inner;
      }
    } catch (error: any) {
      console.error("Error creating coordination payment:", error);
      res.status(500).json({ message: "Failed to create coordination payment", error: error?.message });
    }
  });

  app.post("/api/coordination-states/:id/pay/confirm", isAuthenticated, async (req, res) => {
    try {
      const coordinationId = req.params.id;
      const userId = getUserId(req)!;
      const state = await storage.getCoordinationState(coordinationId);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });

      // #874 fix: a refunded state must stay refunded — Stripe's PaymentIntent.status stays
      // "succeeded" after a refund (refunds live on the Charge/Refund objects, not the PI status),
      // and refund never clears feePaymentIntentId, so without this early return the atomic
      // transition below (which used to guard only `<> 'paid'`) would happily flip a refunded
      // engagement back to "paid" on a stray/replayed confirm call. Mirrors the /pay endpoint's
      // existing refunded early-return.
      if (state.feePaymentStatus === "refunded") {
        return res.json({ alreadyRefunded: true, feePaymentStatus: "refunded" });
      }

      // §14 — take the PI from the SERVER record, not the client body.
      const paymentIntentId = state.feePaymentIntentId;
      if (!paymentIntentId) return res.status(400).json({ error: "no_payment", message: "No coordination payment has been started." });

      const stripe = new Stripe(getStripeSecretKey() || "", { apiVersion: "2024-12-18.acacia" as any });
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
      if (pi.status !== "succeeded") return res.status(400).json({ error: "payment_not_confirmed", message: "Payment not yet confirmed." });
      if (pi.metadata?.type !== "coordination_fee") return res.status(400).json({ error: "invalid_payment_type" });
      if (pi.metadata?.coordinationId !== coordinationId) return res.status(400).json({ error: "payment_coordination_mismatch" });
      if (pi.metadata?.userId && pi.metadata.userId !== userId) return res.status(403).json({ error: "payment_belongs_to_another_user" });

      // §15 — atomic transition, restricted to `pending → paid` (the ONLY legitimate pre-confirm
      // state — set by the /pay claim). #874 fix: this used to be `<> 'paid'`, which admitted BOTH
      // "unpaid" (no real claim in flight) and "refunded" (terminal — must never move again) into
      // the flip. Record revenue ONLY if a row flipped, so a duplicate confirm is a no-op (no
      // double revenue); a call against any non-"pending" state (already paid, or the refunded
      // case already returned above) is reported as alreadyPaid, matching prior behavior for the
      // legitimate duplicate-confirm case.
      const flipped = await db
        .update(coordinationStates)
        .set({ feePaymentStatus: "paid", feePaidAt: new Date() })
        .where(and(eq(coordinationStates.id, coordinationId), eq(coordinationStates.feePaymentStatus, "pending")))
        .returning({ id: coordinationStates.id });
      if (flipped.length === 0) return res.json({ alreadyPaid: true, feePaymentStatus: "paid" });

      // Idempotent revenue (defence-in-depth): skip if this PI was already recorded.
      const [existingRev] = await db
        .select({ id: platformRevenue.id })
        .from(platformRevenue)
        .where(eq(platformRevenue.sourceId, paymentIntentId))
        .limit(1);
      if (!existingRev) {
        try {
          await revenueTrackingService.recordRevenueEvent({
            sourceType: "coordination_fee",
            sourceId: paymentIntentId,
            grossAmount: pi.amount / 100, // amount from Stripe, never the client
            description: `Event coordination fee (${state.experienceType})`,
            metadata: { type: "coordination_fee", coordinationId, userId, creditCents: pi.metadata?.creditCents ?? "0" },
          });
        } catch (revErr) {
          console.warn("[coordination pay/confirm] revenue record failed (non-critical):", revErr);
        }
      }

      return res.json({ success: true, feePaymentStatus: "paid", feeCents: pi.amount });
    } catch (error: any) {
      console.error("Error confirming coordination payment:", error);
      res.status(500).json({ message: "Failed to confirm coordination payment", error: error?.message });
    }
  });

  // ── Coordination fee REFUND (admin-only) ─────────────────────────────────────────────────
  // POST /api/coordination-states/:id/refund
  // Reverses a paid coordination fee: issues a Stripe refund, releases the consumed credit row,
  // flips the linked platform_revenue to 'reversed', and sets fee_payment_status = 'refunded'.
  // Atomic guarantee: Stripe is called first; the DB transaction only runs on Stripe success,
  // so a Stripe failure leaves the ledger untouched.
  // M2-1 (AUDIT-BACKOFFICE-OPS.md batch M2): THIS ROUTE MOVES REAL MONEY AND LEFT NO TRACE.
  //
  // It sits outside `/api/admin`, so the blanket `adminApiGuard` above never covered it, and its
  // own inline check read `users.role` and nothing else: it passed a DELETED or SUSPENDED admin
  // whose session had outlived the purge (the suspend handler's session purge is deliberately
  // non-fatal, so that is a state the code already admits can happen). It is now gated by the
  // SAME `adminApiGuard` every `/api/admin` route gets, applied to this one path: one guard, one
  // more caller (section 18 rule 1), rather than a second inline copy of the same question that
  // was already a release behind. The guard also stamps `req.staffActor`, so the audit row below
  // records the role the guard itself read rather than the session's claims.
  //
  // It also issued a Stripe refund and wrote NO `refunds` row, NO audit row and NO notification,
  // which made it the one money movement on the platform that left nothing behind: the traveler
  // was not told, and nobody could say afterwards who had done it. All three are written below,
  // in the shape the ready-made dispute refund already uses.
  app.post("/api/coordination-states/:id/refund", isAuthenticated, adminApiGuard, async (req, res) => {
    try {
      const coordinationId = req.params.id;
      const callerId = getUserId(req)!;
      // The actor the guard read. Falls back to a fresh read only if the guard did not stamp it,
      // so this handler never invents an actor identity.
      const actorRole = (req as any).staffActor?.role ?? null;
      // Optional: the existing admin client sends an empty body, so a reason is recorded when one
      // is given and never required. An absent reason is stored as absent, never as a made-up one.
      const refundReason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 2000) : "";

      const state = await storage.getCoordinationState(coordinationId);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });

      // Idempotency: already refunded → treat as success
      if (state.feePaymentStatus === "refunded") {
        return res.json({ alreadyRefunded: true, feePaymentStatus: "refunded" });
      }

      if (state.feePaymentStatus !== "paid") {
        return res.status(400).json({
          error: "not_paid",
          message: `Coordination fee is in '${state.feePaymentStatus}' status — only 'paid' fees can be refunded.`,
        });
      }

      // D-39 (ledger `2026-09-15-d36-d39-completion-declared`): THE DECLARED WINDOW GATES THIS
      // REFUND — AND NOTHING ELSE, BECAUSE THERE IS NOTHING ELSE. The coordination fee is
      // platform_revenue captured up front; NO COORDINATOR EARNING IS EVER MINTED, so the traveler's
      // window on this rail cannot gate a release and a surface must never say one happened (§13).
      // What it honestly gates is this: once the coordinator declared and the window passed
      // UNDISPUTED, the fee window for a refund has CLOSED. An engagement never declared (legacy,
      // or still in progress) has NO window and is refundable exactly as before; a disputed one is
      // refundable regardless of the clock — the refund IS the admin's answer to the question.
      // ONE derivation of the declaration instant (`coordinationDeclaredAt`, from `state_history`)
      // and ONE gate (`coordinationRefundWindowGate`), shared with the nightly close.
      const { coordinationDeclaredAt } = await import("@shared/declared-completion-window");
      const { coordinationRefundWindowGate } = await import("./utils/coordination-from-states");
      const { declaredCompletionWindowDays } = await import("./config/completion-windows.config");
      const refundWindow = coordinationRefundWindowGate({
        status: state.status,
        declaredAt: coordinationDeclaredAt(state.stateHistory),
        windowDays: declaredCompletionWindowDays(),
        now: new Date(),
      });
      if (refundWindow === "closed") {
        return res.status(409).json({
          error: "refund_window_closed",
          message: "The traveler's dispute window on this engagement closed undisputed, so the coordination fee is no longer refundable here.",
        });
      }

      const paymentIntentId = state.feePaymentIntentId;
      if (!paymentIntentId) {
        return res.status(400).json({ error: "no_payment_intent", message: "No payment intent on record for this coordination fee." });
      }

      const feeCents = state.feeAmountCents ?? 0;

      // Step 1 — Stripe refund. Idempotency-keyed so retries are safe.
      // A Stripe failure leaves the DB untouched (satisfies the atomicity contract).
      const stripe = new Stripe(getStripeSecretKey() || "", { apiVersion: "2024-12-18.acacia" as any });
      let stripeRefundId: string | null = null;
      if (feeCents > 0) {
        const stripeRefund = await stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            amount: feeCents,
            reason: "requested_by_customer",
            metadata: { coordinationId, source: "coordination_fee_refund" },
          },
          { idempotencyKey: `coord-refund-${coordinationId}` },
        );
        stripeRefundId = stripeRefund.id;
      }

      // Step 2 — Atomic DB mutations: all three ledger/state writes in one transaction.
      // Stripe call (step 1) already succeeded; a transaction failure here propagates as a 500
      // so the admin can retry — the Stripe idempotency key prevents a duplicate charge on retry.
      let reversedRevenueRows = 0;
      const compensatingRows: Array<{ grossAmount: string; platformFee: string; netAmount: string; transactionDate: Date }> = [];
      await db.transaction(async (tx) => {
        // 2a. Release the consumed credit row (null out consumed_by / consumed_at).
        await tx
          .update(coordinationFeeCredits)
          .set({ consumedByCoordinationId: null, consumedAt: null })
          .where(eq(coordinationFeeCredits.consumedByCoordinationId, coordinationId));

        // 2b. Reverse platform revenue (sourceId = paymentIntentId as recorded at pay/confirm).
        //     Flip original row(s) to 'reversed' and insert a compensating negative entry per row
        //     (double-entry: same pattern as reversePlatformRevenueForBooking in storage.ts).
        const originals = await tx
          .update(platformRevenue)
          .set({ status: "reversed" })
          .where(and(eq(platformRevenue.sourceId, paymentIntentId), ne(platformRevenue.status, "reversed")))
          .returning();

        reversedRevenueRows = originals.length;
        const now = new Date();
        for (const o of originals) {
          const neg = (v: string | null) => String(-parseFloat(v || "0"));
          const negGross = neg(o.grossAmount);
          const negFee = neg(o.platformFee);
          const negNet = neg(o.netAmount);
          await tx.insert(platformRevenue).values({
            sourceType: o.sourceType,
            sourceId: o.sourceId,
            trackingNumber: o.trackingNumber,
            grossAmount: negGross,
            platformFee: negFee,
            netAmount: negNet,
            processingFees: neg(o.processingFees),
            currency: o.currency,
            expertId: o.expertId,
            expertEarnings: neg(o.expertEarnings),
            providerId: o.providerId,
            providerEarnings: neg(o.providerEarnings),
            description: `Reversal of platform revenue ${o.id} (coordination ${coordinationId})`,
            metadata: { reversalOf: o.id, reason: "coordination_fee_refund" },
            status: "reversed",
            transactionDate: now,
          } as any);
          compensatingRows.push({ grossAmount: negGross, platformFee: negFee, netAmount: negNet, transactionDate: now });
        }

        // 2c. Mark the coordination state as refunded (terminal state).
        // If no revenue rows were reversed AND a real fee was charged, flag the ledger gap
        // so admins can see and investigate it in the concierge panel.
        await tx
          .update(coordinationStates)
          .set({
            feePaymentStatus: "refunded",
            revenueReversalMissing: originals.length === 0 && feeCents > 0,
          })
          .where(eq(coordinationStates.id, coordinationId));
      });

      // Step 3 — Update daily revenue summary for each compensating entry (analytics cache;
      // runs outside the transaction like recordPlatformRevenue does in storage.ts). Fire-and-forget:
      // a summary staleness is tolerable; a duplicate charge is not.
      for (const row of compensatingRows) {
        const date = row.transactionDate.toISOString().split("T")[0];
        storage.updateDailyRevenueSummary(date, {
          totalGross: row.grossAmount,
          totalPlatformFee: row.platformFee,
          totalNet: row.netAmount,
        } as any).catch((e: any) =>
          console.warn("[coordination refund] daily summary update failed (non-critical):", e)
        );
      }

      const revenueReversalMissing = reversedRevenueRows === 0 && feeCents > 0;

      // M2-1, step 4: the record. All three writes happen AFTER the money and the ledger have
      // moved, so none of them can claim a refund that did not happen.
      //
      // 4a. The `refunds` row. `bookingId` is NULL because the FK is to `service_bookings` and a
      // coordination fee is not one; the payment intent carries the linkage, which is the same
      // documented shape the ready-made dispute refund uses. Non-fatal: the money and the ledger
      // are already correct, and losing the audit copy must not turn a completed refund into a
      // 500 that invites a retry.
      if (feeCents > 0) {
        await db.insert(refunds).values({
          bookingId: null,
          stripeRefundId,
          stripePaymentIntentId: paymentIntentId,
          amount: (feeCents / 100).toFixed(2),
          currency: "usd",
          status: "succeeded",
          reason: `coordination_fee_refund: coordination ${coordinationId}${refundReason ? ` (${refundReason})` : ""}`,
        } as any).catch((err: any) =>
          console.error("[coordination refund] refunds row insert failed (non-fatal):", err?.message));
      }

      // 4b. The traveler is told. They paid this fee, and until now the only way they could learn
      // it had been returned was to notice it on a statement. This is the in-app rail, not
      // `sendActivityEmail`, which by its own rule reaches EARNERS only and so cannot serve a
      // traveler; an email for this is a send site that does not exist yet, and saying so is the
      // honest half of shipping the notice that does.
      if (state.userId) {
        await storage.createNotification({
          userId: state.userId,
          type: "coordination_fee_refunded",
          title: "Your coordination fee was refunded",
          message: feeCents > 0
            ? `We refunded the $${(feeCents / 100).toFixed(2)} coordination fee. How long it takes to appear is up to your bank.`
            : "We cancelled the coordination fee on this request. Nothing was charged.",
          relatedId: coordinationId,
          relatedType: "coordination_state",
          data: { coordinationId, refundedCents: feeCents, stripeRefundId },
        } as any).catch((err: any) =>
          console.error("[coordination refund] traveler notification failed (non-fatal):", err?.message));
      }

      // 4c. Who did it. `revenueReversalMissing` is recorded too: a refund that reversed no
      // revenue row is the case an operator has to look at, and the audit row is where that is
      // discoverable after the fact.
      const auditWarning = await recordAdminAudit({
        actorId: callerId,
        actorRole,
        action: "coordination_fee_refunded",
        resourceType: "coordination_state",
        resourceId: coordinationId,
        targetUserId: state.userId ?? undefined,
        metadata: {
          refundedCents: feeCents,
          stripeRefundId,
          paymentIntentId,
          reversedRevenueRows,
          revenueReversalMissing,
          refundWindow,
          ...(refundReason ? { reason: refundReason } : {}),
        },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      } as any);

      return res.json({
        success: true,
        feePaymentStatus: "refunded",
        stripeRefundId,
        reversedRevenueRows,
        revenueReversalMissing,
        ...(auditWarning ? { auditWarning } : {}),
      });
    } catch (error: any) {
      console.error("Error processing coordination fee refund:", error);
      res.status(500).json({ message: "Failed to refund coordination fee", error: error?.message });
    }
  });

  app.get("/api/coordination-states/:id/timeline", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });

      const tripId = state.tripId;
      const eventType = state.experienceType;
      if (!tripId) {
        return res.status(400).json({ message: "No trip linked to this coordination state" });
      }

      const timeline = await buildEventTimeline(tripId, eventType);
      res.json(timeline);
    } catch (error) {
      console.error("Error building event timeline:", error);
      res.status(500).json({ message: "Failed to build event timeline" });
    }
  });

  app.get("/api/coordination-states/:id/vendor-gaps", isAuthenticated, async (req, res) => {
    try {
      const state = await storage.getCoordinationState(req.params.id);
      if (!state) return res.status(404).json({ message: "Coordination state not found" });
      const userId = getUserId(req)!;
      if (state.userId !== userId) return res.status(403).json({ message: "Unauthorized" });

      const tripId = state.tripId;
      const eventType = state.experienceType;
      if (!tripId) {
        return res.status(400).json({ message: "No trip linked to this coordination state" });
      }

      const gaps = await getEventVendorGaps(tripId, eventType);
      res.json(gaps);
    } catch (error) {
      console.error("Error getting vendor gaps:", error);
      res.status(500).json({ message: "Failed to get vendor gaps" });
    }
  });

  // ── Expert Coordination State (CON-A.P4 / Stage 2) ───────────────────
  // Experts can read the coordination state for trips they are assigned to.

  app.get("/api/expert/coordination-states/:tripId", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      // Verify the expert is assigned to this trip
      const isAssigned = await storage.isExpertAssignedToTrip(req.params.tripId, userId);
      if (!isAssigned) {
        return res.status(403).json({ message: "Not assigned to this trip" });
      }
      // Find the active coordination state for this trip
      const states = await storage.getCoordinationStatesByTripId(req.params.tripId);
      if (!states || states.length === 0) {
        return res.status(404).json({ message: "No coordination state found for this trip" });
      }
      res.json(states[0]);
    } catch (error) {
      console.error("Error fetching expert coordination state:", error);
      res.status(500).json({ message: "Failed to fetch coordination state" });
    }
  });

  // Call seed database
  seedDatabase().catch(err => console.error("Error seeding database:", err));

  // ============ VIATOR API ROUTES ============

  // ============ CACHED DATA WITH LOCATIONS API ============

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

  // ============ CACHE SCHEDULER ROUTES ============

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

  // Generate transport packages for trip segments
  const transportPackageSegmentSchema = z.object({
    id: z.string(),
    type: z.string(),
    from: z.object({ name: z.string(), type: z.string() }),
    to: z.object({ name: z.string(), type: z.string() }),
    date: z.string().optional(),
  });

  const transportPackageRequestSchema = z.object({
    segments: z.array(transportPackageSegmentSchema).min(1),
    destination: z.string().min(1),
    travelers: z.number().int().min(1).default(1),
    tripDays: z.number().int().min(1).default(1),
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

  // NOTE: the hardcoded FALLBACK_COORDINATES map that used to live here (and its unused
  // geocodeSchema twin) is gone — city-coordinate fallbacks are now admin-curated rows in
  // the geocode_fallbacks table (migration 217), consulted by POST /api/geocode in
  // server/routes/content.routes.ts via storage.getGeocodeFallback().

  // === GROK AI INTEGRATION ROUTES ===

  // Expert Matching - Match experts to traveler needs
  const expertMatchSchema = z.object({
    travelerProfile: z.object({
      destination: z.string(),
      tripDates: z.object({
        start: z.string(),
        end: z.string(),
      }),
      eventType: z.string().optional(),
      budget: z.number().optional(),
      travelers: z.number(),
      interests: z.array(z.string()).optional(),
      preferences: z.record(z.any()).optional(),
    }),
    expertIds: z.array(z.string()).optional(),
    limit: z.number().optional().default(5),
  });

  // Content Generation - Generate bio, descriptions, responses
  const contentGenerationSchema = z.object({
    type: z.enum(["bio", "service_description", "inquiry_response", "welcome_message"]),
    context: z.record(z.any()),
    tone: z.enum(["professional", "friendly", "casual"]).optional(),
    length: z.enum(["short", "medium", "long"]).optional(),
  });

  // Real-Time Intelligence - Get current events, weather, trends for destination
  const intelligenceSchema = z.object({
    destination: z.string(),
    dates: z.object({
      start: z.string(),
      end: z.string(),
    }).optional(),
    topics: z.array(z.enum(["events", "weather", "safety", "trending", "deals"])).optional(),
  });

  // Autonomous Itinerary Generation - Full AI trip planning
  const autonomousItinerarySchema = z.object({
    destination: z.string(),
    dates: z.object({
      start: z.string(),
      end: z.string(),
    }),
    travelers: z.number(),
    budget: z.number().optional(),
    eventType: z.string().optional(),
    interests: z.array(z.string()),
    pacePreference: z.enum(["relaxed", "moderate", "packed"]).optional(),
    mustSeeAttractions: z.array(z.string()).optional(),
    dietaryRestrictions: z.array(z.string()).optional(),
    mobilityConsiderations: z.array(z.string()).optional(),
    tripId: z.string().optional(),
  });

  // AI Quick Start Itinerary - Fetches city intelligence and generates itinerary
  const quickStartItinerarySchema = z.object({
    destination: z.string().min(1),
    country: z.string().optional(),
    dates: z.object({
      start: z.string(),
      end: z.string(),
    }).optional(),
    travelers: z.number().min(1).default(2),
    interests: z.array(z.string()).default([]),
    pacePreference: z.enum(["relaxed", "moderate", "packed"]).default("moderate"),
  });

  app.post("/api/quick-start-itinerary", isAuthenticated, async (req, res) => {
    // FD-1 ruling 4: every quick-start is a free draft (it mints its own plan). Released on our failure.
    let freeDraftRunId: string | null = null;
    try {
      const parsed = quickStartItinerarySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }

      const userId = getUserId(req)!;
      const { destination, country, dates, travelers, interests, pacePreference } = parsed.data;

      // Fetch city intelligence from TravelPulse
      const cityIntelligence = await travelPulseService.getCityIntelligence(destination, { forDraft: true });
      
      // Build TravelPulse context for the AI
      let travelPulseContext: any = undefined;
      
      if (cityIntelligence) {
        const city = cityIntelligence.city;
        travelPulseContext = {
          ...draftCityPromptFields(city),
          // FD-1 tier filter: quick-start is a FREE draft (FD-2 ruling 5), so it takes public gems only.
          // travel_pulse_hidden_gems has no `name` column — the field is placeName (fixed Aug 29 2026).
          // FD-4: the ONE free-draft gem projection, pinned by share-projection.test.ts.
          hiddenGems: freeDraftGemContext(cityIntelligence.hiddenGems as any, (g) => isFreeDraftEligible(g as any)),
          happeningNow: cityIntelligence.happeningNow?.slice(0, 5).map((h: any) => ({
            name: h.name,
            type: h.type,
          })),
        };
      }

      // Generate default dates if not provided (3-day trip starting tomorrow)
      const startDate = dates?.start || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const endDate = dates?.end || new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const dateRangeError = validateGeneratedItineraryDateRange(startDate, endDate);
      if (dateRangeError) {
        return res.status(400).json({ message: dateRangeError });
      }

      // Generate itinerary with city intelligence context
      const itineraryRequest = {
        destination: country ? `${destination}, ${country}` : destination,
        dates: { start: startDate, end: endDate },
        travelers,
        interests: interests.length > 0 ? interests : ["culture", "food", "nature"],
        pacePreference,
        travelPulseContext,
      };

      // FD-1: claim before the model call; the plan does not exist yet, so the requester is counted.
      const freeDraftClaim = await claimFreeDraft({ rail: "quick_start", tripId: null, countedUserId: userId });
      if (freeDraftClaim.kind === "refused") {
        return res.status(FREE_DRAFT_REFUSAL_STATUS).json(freeDraftRefusalBody(freeDraftClaim));
      }
      if (freeDraftClaim.kind === "claimed") freeDraftRunId = freeDraftClaim.runId;

      const result = await aiOrchestrator.generateAutonomousItinerary(itineraryRequest, {
        userId,
      });

      // Create a backing trip so itinerary_items can FK-reference it.
      // MINT SITE 5 of 10 (migration 302, punchlist D-22). `startDate`/`endDate` above are
      // `dates?.start`/`dates?.end` when the request carried them and a "3-day trip starting
      // tomorrow" default when it did not, so the claim is made only in the first case (§13).
      const quickTrip = await storage.createTrip({
        userId,
        title: result.title || `${itineraryRequest.destination} Trip`,
        destination: itineraryRequest.destination,
        startDate: itineraryRequest.dates.start,
        endDate: itineraryRequest.dates.end,
        numberOfTravelers: travelers,
        status: "draft",
        eventType: "vacation",
      }, { datesChosenByTraveler: Boolean(dates?.start && dates?.end) });

      // Store the generated plan only after the backing trip exists so the
      // read model and its itinerary_items share one canonical trip linkage.
      const [saved] = await db.insert(aiGeneratedItineraries).values({
        userId,
        tripId: quickTrip.id,
        destination: itineraryRequest.destination,
        startDate: itineraryRequest.dates.start,
        endDate: itineraryRequest.dates.end,
        title: result.title,
        summary: result.summary,
        totalEstimatedCost: normalizeGeneratedEstimatedCost(result.totalEstimatedCost),
        itineraryData: result.dailyItinerary,
        accommodationSuggestions: result.accommodationSuggestions || [],
        packingList: result.packingList || [],
        travelTips: result.travelTips || [],
        provider: "claude",
        status: "generated",
      }).returning();

      // Insert itinerary_items rows so the booking service can resolve prices by DB ID.
      const qsDailyItinerary = Array.isArray(result.dailyItinerary) ? result.dailyItinerary : [];
      const qsInsertedItems: any[] = [];
      const qsUsedLocalGems = (travelPulseContext?.hiddenGems?.length ?? 0) > 0;
      // FD-1: quick-start's plan now exists — the draft counts against it (promoted once items are written below).
      for (const day of qsDailyItinerary) {
        const activities = Array.isArray(day?.activities) ? day.activities : [];
        const dayNumber = normalizeGeneratedDayNumber(day?.day);
        for (const activity of activities) {
          const durationMinutes = normalizeGeneratedActivityDurationMinutes(activity.duration);
          const [inserted] = await db.insert(itineraryItems).values(stampItemSourceClass({
            tripId: quickTrip.id,
            title: activity.name || activity.title || "Activity",
            description: activity.description || "",
            itemType: activity.type || "activity",
            status: "planned",
            dayNumber,
            startTime: activity.time || "",
            durationMinutes,
            locationName: activity.location || itineraryRequest.destination,
            estimatedCost: activity.estimatedCost != null ? String(activity.estimatedCost) : null,
            currency: "USD",
            suggestedBy: "ai",
            origin: "ai",
            // FD-2 ruling 9 (conservative): an item produced by a prompt that carried local gems is local.
          }, { fromLocalInput: qsUsedLocalGems }) as any).returning();
          qsInsertedItems.push({ ...activity, id: inserted.id, dayNumber, durationMinutes });
        }
      }

      if (freeDraftRunId) await promoteFreeDraft(freeDraftRunId, quickTrip.id).catch((e) => console.error("[free-draft] promote failed:", e));
      res.json({
        ...result,
        id: saved.id,
        tripId: quickTrip.id,
        itinerary: { items: qsInsertedItems },
        cityIntelligence: cityIntelligence ? {
          trendingScore: cityIntelligence.city?.trendingScore,
          hiddenGemsCount: cityIntelligence.hiddenGems?.length || 0,
          happeningNowCount: cityIntelligence.happeningNow?.length || 0,
          alertsCount: cityIntelligence.alerts?.length || 0,
        } : null,
      });
    } catch (error: any) {
      // FD-1 ruling 3: our failure (provider or exception) — the run never counts (a no-op once promoted).
      if (freeDraftRunId) await releaseFreeDraft(freeDraftRunId).catch(() => {});
      console.error("Quick start itinerary error:", error);
      res.status(500).json({ message: error.message || "Itinerary generation failed" });
    }
  });


  // === EXPERT AI TASKS ROUTES ===
  //
  // `confidence` / `quality_score` (ledger `2026-09-30-ai-task-honest-numbers`): no measure of either
  // exists, and the two writers that filled them stamped Math.random() — 85–94% and 8.5–9.5/10 on
  // every task. The writers are deleted, so a new task carries NULL; every value already on a row
  // was invented by those writers, so every read projects both as null rather than showing them
  // (§13 — no backfill, the rows are untouched; a real measure gets its own writer and ruling).
  const withoutUnmeasuredScores = <T extends { confidence?: unknown; qualityScore?: unknown }>(task: T): T =>
    task ? { ...task, confidence: null, qualityScore: null } : task;
  
  // Get expert's AI tasks
  app.get("/api/expert/ai-tasks", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const status = req.query.status as string | undefined;
      
      const tasks = await db.select()
        .from(expertAiTasks)
        .where(status 
          ? and(eq(expertAiTasks.expertId, userId), eq(expertAiTasks.status, status))
          : eq(expertAiTasks.expertId, userId)
        )
        .orderBy(sql`${expertAiTasks.createdAt} DESC`)
        .limit(50);
      
      res.json(tasks.map(withoutUnmeasuredScores));
    } catch (error: any) {
      console.error("Error fetching expert AI tasks:", error);
      res.status(500).json({ message: error.message || "Failed to fetch tasks" });
    }
  });

  // Delegate a task to AI
  const delegateTaskSchema = z.object({
    taskType: z.enum(["client_message", "vendor_research", "itinerary_update", "content_draft", "response_draft"]),
    taskDescription: z.string().min(10, "Task description must be at least 10 characters"),
    clientName: z.string().optional(),
    context: z.record(z.any()).optional(),
  });

  app.post("/api/expert/ai-tasks/delegate", isAuthenticated, async (req, res) => {
    try {
      const parsed = delegateTaskSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.flatten() });
      }

      const userId = getUserId(req)!;
      const { taskType, taskDescription, clientName, context } = parsed.data;

      // Create task in pending status
      const [task] = await db.insert(expertAiTasks).values({
        expertId: userId,
        taskType,
        taskDescription,
        clientName,
        context: context || {},
        status: "in_progress",
      }).returning();

      // Generate AI content based on task type
      const startTime = Date.now();
      try {
        const contentType = taskType === "client_message" ? "inquiry_response" 
          : taskType === "vendor_research" ? "service_description"
          : taskType === "content_draft" ? "bio"
          : "welcome_message";

        const { result, usage } = await aiGenerationService.generateContent({
          userId,
          type: contentType,
          context: {
            taskType,
            clientName,
            description: taskDescription,
            ...context,
          },
          tone: "professional",
          length: "medium",
        });

        const durationMs = Date.now() - startTime;

        // Update task with result
        const [updatedTask] = await db.update(expertAiTasks)
          .set({
            status: "pending",
            aiResult: result,
            tokensUsed: usage.totalTokens,
            costEstimate: usage.estimatedCost.toFixed(6),
            updatedAt: new Date(),
          })
          .where(eq(expertAiTasks.id, task.id))
          .returning();

        // Log AI interaction
        await db.insert(aiInteractions).values({
          taskType: "content_generation",
          provider: "claude",
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          estimatedCost: usage.estimatedCost.toFixed(6),
          durationMs,
          success: true,
          userId,
          metadata: { expertTaskId: task.id, taskType },
        });

        res.json(withoutUnmeasuredScores(updatedTask));
      } catch (aiError: any) {
        // T6-4: never persist the raw provider error (it can carry infra text
        // like "403 Host not in allowlist: api.x.ai. Add this host to your
        // network egress settings...") — it round-trips back to the expert's
        // own dashboard on the next GET /api/expert/ai-tasks. Log the real
        // cause server-side only; store/return the sanitized copy.
        console.error("AI content generation failed (delegate):", aiError);
        const sanitized = sanitizeAiContentFailure();
        await db.update(expertAiTasks)
          .set({
            status: "pending",
            aiResult: { error: sanitized.message, fallbackContent: "Unable to generate content. Please try again or write manually." },
            confidence: 0,
            updatedAt: new Date(),
          })
          .where(eq(expertAiTasks.id, task.id));

        return res.status(502).json(sanitized);
      }
    } catch (error: any) {
      console.error("Error delegating task:", error);
      res.status(500).json({ message: "Failed to delegate task. Please try again." });
    }
  });

  // Approve/Send a task
  app.post("/api/expert/ai-tasks/:taskId/approve", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { taskId } = req.params;
      const { editedContent } = req.body;

      const [task] = await db.select()
        .from(expertAiTasks)
        .where(and(eq(expertAiTasks.id, taskId), eq(expertAiTasks.expertId, userId)));

      if (!task) {
        return res.status(404).json({ message: "Task not found" });
      }

      const [updatedTask] = await db.update(expertAiTasks)
        .set({
          status: "completed",
          editedContent: editedContent || null,
          wasEdited: !!editedContent,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(expertAiTasks.id, taskId))
        .returning();

      res.json(withoutUnmeasuredScores(updatedTask));
    } catch (error: any) {
      console.error("Error approving task:", error);
      res.status(500).json({ message: error.message || "Failed to approve task" });
    }
  });

  // Reject a task
  app.post("/api/expert/ai-tasks/:taskId/reject", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { taskId } = req.params;

      const [task] = await db.select()
        .from(expertAiTasks)
        .where(and(eq(expertAiTasks.id, taskId), eq(expertAiTasks.expertId, userId)));

      if (!task) {
        return res.status(404).json({ message: "Task not found" });
      }

      const [updatedTask] = await db.update(expertAiTasks)
        .set({
          status: "rejected",
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(expertAiTasks.id, taskId))
        .returning();

      res.json(withoutUnmeasuredScores(updatedTask));
    } catch (error: any) {
      console.error("Error rejecting task:", error);
      res.status(500).json({ message: error.message || "Failed to reject task" });
    }
  });

  // Regenerate a task
  app.post("/api/expert/ai-tasks/:taskId/regenerate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { taskId } = req.params;

      const [task] = await db.select()
        .from(expertAiTasks)
        .where(and(eq(expertAiTasks.id, taskId), eq(expertAiTasks.expertId, userId)));

      if (!task) {
        return res.status(404).json({ message: "Task not found" });
      }

      // T6-4b: capture the pre-regenerate status so a failed regeneration can
      // revert to it rather than leaving the row stuck at 'regenerating'
      // forever (no sweep exists for this table). Falls back to 'failed' in
      // the (unexpected) case the row was already 'regenerating'.
      const priorStatus = task.status && task.status !== "regenerating" ? task.status : "failed";

      // Mark as regenerating
      await db.update(expertAiTasks)
        .set({ status: "regenerating", updatedAt: new Date() })
        .where(eq(expertAiTasks.id, taskId));

      // Generate new content
      const startTime = Date.now();
      const contentType = task.taskType === "client_message" ? "inquiry_response"
        : task.taskType === "vendor_research" ? "service_description"
        : task.taskType === "content_draft" ? "bio"
        : "welcome_message";

      let result: Awaited<ReturnType<typeof aiGenerationService.generateContent>>["result"];
      let usage: Awaited<ReturnType<typeof aiGenerationService.generateContent>>["usage"];
      try {
        ({ result, usage } = await aiGenerationService.generateContent({
          userId,
          type: contentType,
          context: {
            taskType: task.taskType,
            clientName: task.clientName,
            description: task.taskDescription,
            previousAttempt: true,
            ...(task.context as object || {}),
          },
          tone: "professional",
          length: "medium",
        }));
      } catch (aiError: any) {
        // Real cause (e.g. "403 Host not in allowlist: api.x.ai...") logged
        // server-side only; the row is reverted in the SAME handler (no sweep
        // job) so it never sits at 'regenerating' forever.
        console.error("AI content generation failed (regenerate):", aiError);
        await db.update(expertAiTasks)
          .set({ status: priorStatus, updatedAt: new Date() })
          .where(eq(expertAiTasks.id, taskId));
        return res.status(502).json(sanitizeAiContentFailure());
      }

      const durationMs = Date.now() - startTime;

      const [updatedTask] = await db.update(expertAiTasks)
        .set({
          status: "pending",
          aiResult: result,
          tokensUsed: (task.tokensUsed || 0) + usage.totalTokens,
          costEstimate: (parseFloat(task.costEstimate?.toString() || "0") + usage.estimatedCost).toFixed(6),
          updatedAt: new Date(),
        })
        .where(eq(expertAiTasks.id, taskId))
        .returning();

      // Log AI interaction
      await db.insert(aiInteractions).values({
        taskType: "content_generation",
        provider: "claude",
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        totalTokens: usage.totalTokens,
        estimatedCost: usage.estimatedCost.toFixed(6),
        durationMs,
        success: true,
        userId,
        metadata: { expertTaskId: task.id, taskType: task.taskType, regeneration: true },
      });

      res.json(withoutUnmeasuredScores(updatedTask));
    } catch (error: any) {
      console.error("Error regenerating task:", error);
      res.status(500).json({ message: "Failed to regenerate task. Please try again." });
    }
  });

  // Get expert AI stats
  app.get("/api/expert/ai-stats", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const tasks = await db.select()
        .from(expertAiTasks)
        .where(and(
          eq(expertAiTasks.expertId, userId),
          sql`${expertAiTasks.createdAt} >= ${thirtyDaysAgo.toISOString()}`
        ));

      const totalDelegated = tasks.length;
      const completed = tasks.filter(t => t.status === "completed").length;
      const edited = tasks.filter(t => t.wasEdited).length;
      const totalTokens = tasks.reduce((sum, t) => sum + (t.tokensUsed || 0), 0);


      res.json({
        tasksDelegated: totalDelegated,
        tasksCompleted: completed,
        completionRate: totalDelegated > 0 ? Math.round((completed / totalDelegated) * 100) : 0,
        // No time measurement exists: the old figure was "completed × 10 minutes", an assumption
        // shown as a fact. null until measured, and the surface omits the row (§13).
        timeSaved: null,
        // No quality measure exists (see withoutUnmeasuredScores): null, never "0.0" and never an
        // average of the random values older rows still carry (§13).
        avgQualityScore: null,
        editRate: completed > 0 ? Math.round((edited / completed) * 100) : 0,
        tokensUsed: totalTokens,
      });
    } catch (error: any) {
      console.error("Error fetching AI stats:", error);
      res.status(500).json({ message: error.message || "Failed to fetch stats" });
    }
  });

  // =================================================================
  // PHASE 4: Real-Time Destination Intelligence API
  // =================================================================
  
  // ============================================
  // TRAVELPULSE API - Real-Time Travel Intelligence
  // ============================================
  
  const { travelPulseService } = await import("./services/travelpulse.service");

  // ============================================
  // TRAVELPULSE CITY-LEVEL ENDPOINTS
  // ============================================

  // ============================================
  // TRAVELPULSE AI INTELLIGENCE ROUTES (Admin-only)
  // ============================================

  const { travelPulseScheduler } = await import("./services/travelpulse-scheduler.service");

  // Middleware to check admin role for AI endpoints
  const requireAdmin = async (req: any, res: any, next: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ message: "Authentication required" });
    }
    const user = await db.select().from(users).where(eq(users.id, getUserId(req)!)).then(r => r[0]);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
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

  // FRONTEND TODO: Add a small widget on the admin dashboard that calls GET
  // /api/admin/slow-queries every 60 seconds and shows count + last 5 slow
  // queries in a collapsible panel.

  // GET slow queries — admin only
  app.get("/api/admin/slow-queries", requireAdmin, (req, res) => {
    res.json({
      count: getSlowQueryLog().length,
      threshold: process.env.SLOW_QUERY_THRESHOLD_MS || 500,
      queries: getSlowQueryLog(),
    });
  });

  // DELETE to clear log — admin only
  app.delete("/api/admin/slow-queries", requireAdmin, (req, res) => {
    clearSlowQueryLog();
    res.json({ message: "Slow query log cleared" });
  });

  // GET /api/admin/funnel-stats — event counts per stage for the last 30 days
  app.get("/api/admin/funnel-stats", requireAdmin, async (req, res) => {
    try {
      const result = await db.execute(
        // Void rows (migration 326: revenue emitted before anything was paid) are kept on disk and
        // never counted (ledger `2026-09-27-funnel-revenue-on-paid`).
        sql`SELECT stage, COUNT(*)::int AS count FROM funnel_events
            WHERE created_at >= NOW() - INTERVAL '30 days'
              AND NOT COALESCE((properties->>'void')::boolean, false)
            GROUP BY stage ORDER BY stage`
      );
      res.json({ windowDays: 30, stages: result.rows });
    } catch (err) {
      console.error("Funnel stats error:", err);
      res.status(500).json({ message: "Failed to fetch funnel stats" });
    }
  });

  // ============================================
  // GEOCODE HELPER (for map centering)
  // ============================================

  // ============================================
  // LIVE EXPERIENCE SEARCH (Google Places + Platform)
  // Used by the Expert Workspace Browse tab
  // ============================================

  // ============================================
  // VENUE SEARCH API ROUTES
  // Google Places API integration for venues/vendors
  // ============================================

  // ============================================
  // FEVER PARTNER API ROUTES
  // Events and experiences from Fever (feverup.com)
  // ============================================

  // ============ FEVER CACHE ENDPOINTS ============

  // Start the scheduler when routes are registered
  travelPulseScheduler.start();

  // === Logistics Intelligence Layer Routes ===

  // --- Coordination / Participants Routes (using asyncHandler for consistent error handling) ---
  app.get("/api/trips/:tripId/participants", isAuthenticated, asyncHandler(async (req, res) => {
    const userId = getUserId(req)!;
    if (!await verifyTripOwnership(req.params.tripId, userId)) {
      throw new ForbiddenError("Access denied to this trip");
    }
    const participants = await coordinationService.getParticipants(req.params.tripId);
    res.json(participants);
  }));

  app.get("/api/trips/:tripId/participants/stats", isAuthenticated, asyncHandler(async (req, res) => {
    const userId = getUserId(req)!;
    if (!await verifyTripOwnership(req.params.tripId, userId)) {
      throw new ForbiddenError("Access denied to this trip");
    }
    const stats = await coordinationService.getParticipantStats(req.params.tripId);
    res.json(stats);
  }));

  app.get("/api/trips/:tripId/participants/payment-stats", isAuthenticated, asyncHandler(async (req, res) => {
    const userId = getUserId(req)!;
    if (!await verifyTripOwnership(req.params.tripId, userId)) {
      throw new ForbiddenError("Access denied to this trip");
    }
    const stats = await coordinationService.getPaymentStats(req.params.tripId);
    res.json(stats);
  }));

  app.get("/api/trips/:tripId/participants/dietary", isAuthenticated, asyncHandler(async (req, res) => {
    const userId = getUserId(req)!;
    if (!await verifyTripOwnership(req.params.tripId, userId)) {
      throw new ForbiddenError("Access denied to this trip");
    }
    const dietary = await coordinationService.getDietaryRequirements(req.params.tripId);
    res.json(dietary);
  }));

  app.post("/api/trips/:tripId/participants", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!await verifyTripOwnership(req.params.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      // §19 ALLOWLIST (ledger `2026-09-04-plan-islands`). This used to be
      // `insertTripParticipantSchema.omit({ userId: true })` — a DENYLIST that stripped the one
      // hole its author knew about (`userId`, the L20 authorization grant: "a caller must never
      // be able to assert which user ACCOUNT a participant row points at", populated only by a
      // real invite→accept flow) and left every other column reachable, the money family
      // included. `tripParticipantCreateSchema` is the pick-based sibling of the PATCH rail's
      // allowlist — derived from it, never restated beside it (§18 rule 1) — so `amountOwed`,
      // `amountPaid`, `paymentStatus`, `paymentMethod`, `status` and `userId` are all
      // unreachable from this body, and a column added to the table later is unreachable until
      // someone deliberately names it.
      //
      // `tripId` is stamped from the route param AFTER the spread, so a body value can never win
      // (§14); the trip was ownership-checked immediately above.
      const validatedData = tripParticipantCreateSchema.parse({
        ...req.body,
        tripId: req.params.tripId,
      });
      const participant = await coordinationService.createParticipant(validatedData);
      res.status(201).json(participant);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(error));
      }
      res.status(500).json({ message: "Failed to create participant" });
    }
  });

  // L20 tier 4 — participant PII is OWNER-only, never an assigned expert: the participant
  // record carries dietary/accessibility/phone/amount-owed/per-person emergency contacts, a
  // materially larger disclosure than anything an expert surface has ever shown.
  app.post("/api/trips/:tripId/participants/bulk-invite", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/participants/bulk-invite",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });

      // L20 hardening: a non-array body used to reach `for (const email of emails)` and throw
      // (→ 500). Validate shape, cap the batch, and drop non-string/blank entries.
      const { emails } = req.body ?? {};
      if (!Array.isArray(emails)) {
        return res.status(400).json({ message: "`emails` must be an array of email addresses" });
      }
      const MAX_BULK_INVITES = 50;
      if (emails.length > MAX_BULK_INVITES) {
        return res.status(400).json({
          message: `Too many invites in one request (max ${MAX_BULK_INVITES})`,
        });
      }
      const cleaned = emails
        .filter((e: unknown): e is string => typeof e === "string" && e.trim().length > 0)
        .map((e: string) => e.trim());

      // Dedup within the request too (the service already dedups against existing rows).
      const participants = await coordinationService.bulkInvite(
        req.params.tripId, Array.from(new Set(cleaned)),
      );
      res.status(201).json(participants);
    } catch (error) {
      res.status(500).json({ message: "Failed to send invites" });
    }
  });

  // --- Vendor Contracts Routes ---
  // SECURITY (contract-read IDOR): contracts and their payment schedule are financial/legal
  // artifacts, so READS and CREATION both take the L20 OWNER tier (owner ‖ trip author ‖
  // audit-logged admin). An assigned expert never gets them. The same four reads are gated in
  // `routes/trips.routes.ts`; these inline copies register first and are the live handlers.
  app.get("/api/trips/:tripId/contracts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/contracts",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const contracts = await vendorManagementService.getContracts(req.params.tripId);
      res.json(contracts);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch contracts" });
    }
  });

  app.get("/api/trips/:tripId/contracts/stats", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/contracts/stats",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const stats = await vendorManagementService.getContractStats(req.params.tripId);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch contract stats" });
    }
  });

  app.get("/api/trips/:tripId/contracts/upcoming-payments", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/contracts/upcoming-payments",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const days = parseInt(req.query.days as string) || 30;
      const payments = await vendorManagementService.getUpcomingPayments(req.params.tripId, days);
      res.json(payments);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch upcoming payments" });
    }
  });

  app.get("/api/trips/:tripId/contracts/overdue", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/contracts/overdue",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const overdue = await vendorManagementService.getOverduePayments(req.params.tripId);
      res.json(overdue);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch overdue payments" });
    }
  });

  app.post("/api/trips/:tripId/contracts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/contracts",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const contract = await vendorManagementService.createContract({
        ...req.body,
        tripId: req.params.tripId,
      });
      res.status(201).json(contract);
    } catch (error) {
      res.status(500).json({ message: "Failed to create contract" });
    }
  });

  app.patch("/api/contracts/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await vendorManagementService.getContract(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Contract not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const contract = await vendorManagementService.updateContract(req.params.id, req.body);
      res.json(contract);
    } catch (error) {
      res.status(500).json({ message: "Failed to update contract" });
    }
  });

  app.post("/api/contracts/:id/payment", isAuthenticated, requireVerifiedEmail("checkout"), async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await vendorManagementService.getContract(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Contract not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const { amount, milestoneName } = req.body;
      const contract = await vendorManagementService.recordPayment(req.params.id, amount, milestoneName);
      res.json(contract);
    } catch (error) {
      res.status(500).json({ message: "Failed to record payment" });
    }
  });

  app.post("/api/contracts/:id/milestone", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await vendorManagementService.getContract(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Contract not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const contract = await vendorManagementService.addPaymentMilestone(req.params.id, req.body);
      res.json(contract);
    } catch (error) {
      res.status(500).json({ message: "Failed to add milestone" });
    }
  });

  app.post("/api/contracts/:id/communication", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await vendorManagementService.getContract(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Contract not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const contract = await vendorManagementService.logCommunication(req.params.id, req.body);
      res.json(contract);
    } catch (error) {
      res.status(500).json({ message: "Failed to log communication" });
    }
  });

  app.delete("/api/contracts/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await vendorManagementService.getContract(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Contract not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      await vendorManagementService.deleteContract(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete contract" });
    }
  });

  // --- Budget / Transactions Routes ---
  // L20 tier 1 — money-between-people is OWNER-only (+ author/admin). The settle-up graph
  // decides who owes whom inside the traveler's own party; an assigned expert has their own
  // commission view and never needs it, so `authorizeTripOwnerTier` (no expert branch) is used
  // throughout this block, NOT `authorizeTripLogistics`.
  app.get("/api/trips/:tripId/transactions", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/transactions",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const transactions = await budgetService.getTransactions(req.params.tripId);
      res.json(transactions);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch transactions" });
    }
  });

  app.get("/api/trips/:tripId/budget/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/budget/summary",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const budget = parseFloat(req.query.budget as string) || 0;
      const summary = await budgetService.getBudgetSummary(req.params.tripId, budget);
      res.json(summary);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch budget summary" });
    }
  });

  app.get("/api/trips/:tripId/budget/categories", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/budget/categories",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const breakdown = await budgetService.getCategoryBreakdown(req.params.tripId);
      res.json(breakdown);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch category breakdown" });
    }
  });

  app.get("/api/trips/:tripId/budget/settle-up", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "GET /api/trips/:tripId/budget/settle-up",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const settleUp = await budgetService.getSettleUpSummary(req.params.tripId);
      res.json(settleUp);
    } catch (error) {
      res.status(500).json({ message: "Failed to calculate settle up" });
    }
  });

  app.post("/api/trips/:tripId/transactions", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/transactions",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const transaction = await budgetService.createTransaction({
        ...req.body,
        tripId: req.params.tripId,
      });
      res.status(201).json(transaction);
    } catch (error) {
      res.status(500).json({ message: "Failed to create transaction" });
    }
  });

  app.post("/api/trips/:tripId/transactions/split", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/transactions/split",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const { totalAmount, category, description, paidByParticipantId, splits } = req.body ?? {};
      const transactions = await budgetService.createSplitTransaction(
        req.params.tripId,
        totalAmount,
        category,
        description,
        paidByParticipantId,
        splits
      );
      res.status(201).json(transactions);
    } catch (error) {
      // Caller-input failures (foreign participant id, non-array splits) are 400, not 500.
      if (error instanceof BudgetValidationError) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to create split transaction" });
    }
  });

  app.post("/api/trips/:tripId/budget/calculate-split", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/budget/calculate-split",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const { totalAmount, method, customSplits } = req.body ?? {};
      const splits = await budgetService.calculateSplit(req.params.tripId, totalAmount, method, customSplits);
      res.json(splits);
    } catch (error) {
      // Zero-participant equal split → honest 400 instead of NaN money numbers.
      if (error instanceof BudgetValidationError) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to calculate split" });
    }
  });

  // --- Itinerary Intelligence Routes ---
  // Authoritative GET: requires trip ownership or expert assignment; returns items grouped by day
  app.get("/api/trips/:tripId/itinerary-items", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const { tripId } = req.params;
      const owned = await verifyTripOwnership(tripId, userId);
      const assigned = owned ? true : await storage.isExpertAssignedToTrip(tripId, userId);
      // Authoring mode (ready-made brief §2): the trip's author may read its own build.
      const authored = (owned || assigned) ? false : await isTripAuthor(tripId, userId);
      // LD 52 (C): the managing executive assistant reads the plan it builds (live accepted link).
      const managingEa = (owned || assigned || authored) ? false : await isManagingEaForTrip(tripId, userId);
      if (!owned && !assigned && !authored && !managingEa) return res.status(403).json({ message: "Access denied" });
      const items = await storage.getItineraryItems(tripId);
      // Migration 277 (ledger 2026-09-03-item-event-link): each row carries `userExperienceId` —
      // the EVENT inside the plan it is scheduled under — and it needs NO mapping here because
      // this handler emits the ROWS themselves (`getItineraryItems` is a bare `db.select()`), so
      // declaring the column in shared/schema.ts is what puts it on this response. Recorded
      // explicitly so a future reader does not "add" it and end up with two shapes. NULL means the
      // plan's ONE implicit unnamed event, never "unknown" (§13). Resolve ids against the
      // plancard's `events` array.
      // WORKSTATION_LOCATION_MAP_SPEC Part A item 2/5: the SAME resolve-on-write backfill the
      // traveler-facing PlanCard already runs (trip-plan.service.ts) — reused here, not
      // reimplemented, so an item added without coordinates (e.g. a DMO pick whose source row
      // carries none) gets pinned on the expert's own Workstation canvas map too, not only once
      // the traveler opens the PlanCard. Bounded + best-effort; never fabricates a pin (§13).
      const trip = await storage.getTrip(tripId);
      await resolveMissingItemCoordinates(items as any, trip?.destination);
      // An undated add is an Idea (day_number NULL): group it under `ideas`, never under a day. The ONE pure
      // grouping helper, identical to `trips.routes.ts`'s duplicate handler.
      const { groupItemsByDay } = await import("@shared/plan-dates");
      const { days, ideas } = groupItemsByDay(items);
      res.json({ days, ideas, total: items.length });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch itinerary items" });
    }
  });

  // L20 tier 5 — the three itinerary-intelligence reads are owner ‖ assigned expert ‖ author ‖
  // admin (`authorizeTripLogistics`): reasoning over the plan is squarely the expert's job.
  app.get("/api/trips/:tripId/itinerary/schedules", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/itinerary/schedules",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const schedules = await itineraryIntelligenceService.getDaySchedules(req.params.tripId);
      res.json(schedules);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch day schedules" });
    }
  });

  app.get("/api/trips/:tripId/itinerary/analyze", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/itinerary/analyze",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const analysis = await itineraryIntelligenceService.analyzeItinerary(req.params.tripId);
      res.json(analysis);
    } catch (error) {
      res.status(500).json({ message: "Failed to analyze itinerary" });
    }
  });

  // GET /api/trips/:tripId/itinerary/recommendations was DELETED with the xAI retirement (ledger
  // `2026-09-30-retire-xai`): its one model call was xAI's grok-3-mini and no client called it.

  // Authoritative POST: requires trip ownership or expert assignment; validates via Zod schema
  app.post("/api/trips/:tripId/itinerary-items", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const userName = (req.user as any).claims.name || "User";
      const { tripId } = req.params;
      const owned = await verifyTripOwnership(tripId, userId);
      const pendingGemId = req.body?.pendingGemId;
      if (pendingGemId !== undefined) {
        if (
          typeof pendingGemId !== "string" ||
          pendingGemId.trim() === "" ||
          pendingGemId.length > 255
        ) {
          return refuseItemWrite(res, "invalid_pending_gem", { message: "Invalid pending gem source id" }, { tripId, userId, detail: { type: typeof pendingGemId, length: typeof pendingGemId === "string" ? pendingGemId.length : null } });
        }
        // The retry/idempotency key is reserved for the traveler who owns this plan.
        if (!owned) return res.status(403).json({ message: "Only the plan owner can add a pending gem." });
      }
      // Split out from the OR'd `assigned` boolean below so the mode-flip gate can target the
      // advisor-only path — never the owner (owned ? true : ...) short-circuits, so `isAdvisor`
      // is deliberately NOT that combined flag.
      // D1 (ruling, Aug 7 2026 — "a PENDING advisor may not write"): this is a trip-item
      // MUTATION path, so it is gated on WRITE access (accepted/assigned) — NOT
      // `storage.isExpertAssignedToTrip` (read access, includes pending). A pending advisor no
      // longer reaches `assigned` here and falls through to the 403 below (or the author branch).
      const isAdvisor = owned ? false : await storage.isExpertAssignedToTripForWrite(tripId, userId);
      const assigned = owned || isAdvisor;
      // Authoring mode (ready-made brief §2): the trip's author may build it.
      const authored = (owned || assigned) ? false : await isTripAuthor(tripId, userId);
      // LD 52 (C): the executive assistant managing this plan under a LIVE accepted link builds it
      // for the executive. Never an advisor (no mode-flip gate, no expert note, never "expert").
      const managingEa = (owned || assigned || authored) ? false : await isManagingEaForTrip(tripId, userId);
      if (!owned && !assigned && !authored && !managingEa) return res.status(403).json({ message: "Access denied" });
      // Step 7b (R323, R-n): the plan-approval mode-flip that used to 409 here is SUBSUMED — an
      // advisor's write on a traveler's plan never reaches storage at all; it becomes a suggestion
      // at the point of write below, before AND after approval.
      const parsed = insertItineraryItemSchema.safeParse({ ...req.body, tripId });
      if (!parsed.success) return refuseItemWrite(res, "invalid_body", { message: "Invalid data", errors: parsed.error.errors }, { tripId, userId, detail: { fields: issuePaths(parsed.error.errors) } });
      const itemData = parsed.data as any;
      // CC-1 / §14 server-derivation: expert-attribution provenance is never client-trusted.
      // Strip whatever the client sent for suggestedBy and re-derive it from the SESSION user
      // (via the isAdvisor check already computed above from trip_expert_advisors, not from
      // req.body) so a traveler/template item can no longer be forged as "expert" and a real
      // expert-authored item can no longer be forged as anonymous. Owner-authored items are
      // untouched — isAdvisor is false for the owner by construction (see `owned ? false : …`).
      delete itemData.suggestedBy;
      if (isAdvisor) {
        itemData.suggestedBy = "expert";
      }
      // D2 (origin provenance, ratified Aug 7 2026): server-derived, never client-trusted — the
      // schema already omits `origin` (shared/schema.ts), this is the explicit re-derivation
      // mirroring `suggestedBy` immediately above. `isAdvisor` here is the WRITE-gated flag, so
      // an item can only be stamped 'expert' by a caller who actually has write access.
      delete itemData.origin;
      // LD 52 (C): an assistant's item says so ("assistant"), so the owner's slip never labels it
      // "you added" (§13). Regenerate spares it exactly as it spares 'traveler' (it deletes 'ai' only).
      itemData.origin = isAdvisor ? "expert" : managingEa ? "assistant" : "traveler";
      // D4 (LD 42, ratified Sep 5 2026): `expert_note` is the SAME authorship class as
      // `suggestedBy`/`origin` above — the insert schema does NOT omit it (the column post-dates
      // that omit list: D4's "a privileged column reachable by default through a body schema
      // nobody re-read"), so an owner or ready-made author could mint a row carrying a note
      // labelled as the expert's. Stripped from the generic parse for every caller; only a
      // WRITE-status advisor (`isAdvisor` — accepted/assigned, never pending) re-admits it,
      // mirroring the suggestedBy shape exactly.
      const expertNoteFromBody = req.body?.expertNote;
      delete itemData.expertNote;
      if (isAdvisor && typeof expertNoteFromBody === "string") {
        itemData.expertNote = expertNoteFromBody;
      }
      // Ledger 2026-09-03-slip-convergence — the ONE door for the migration-275 booking inputs.
      // `insertItineraryItemSchema` OMITS slotId/checkIn/checkOut precisely so the generic body
      // parse above cannot grant them; they are re-admitted here through a pick-based ALLOWLIST
      // (§19/#PS18 shape), which is what makes the acceptance deliberate for a column that did
      // not exist when that omit list was written. Nothing privileged rides this schema: it picks
      // exactly three traveler booking inputs — a slot INTENT (the capacity claim is still the
      // atomic `storage.bookSlot` at checkout, §15) and a stay's night range (the CHARGE is still
      // derived server-side from `vendor_availability_slots.pricing`, §14). A malformed range is
      // a visible 400, never a silently dropped date.
      const bookingInputs = itineraryItemBookingInputsSchema.safeParse(req.body);
      if (!bookingInputs.success) {
        return refuseItemWrite(res, "invalid_booking_inputs", { message: "Invalid booking inputs", errors: bookingInputs.error.errors }, { tripId, userId, detail: { fields: issuePaths(bookingInputs.error.errors) } });
      }
      for (const [key, value] of Object.entries(bookingInputs.data)) {
        if (value !== undefined) itemData[key] = value;
      }
      // Ledger 2026-09-03-item-event-link (migration 277) — the item→EVENT link, admitted through
      // its OWN pick-based allowlist for the same §19 reason as the booking inputs above:
      // `insertItineraryItemSchema` omits `userExperienceId`, so the generic parse cannot grant a
      // column that names a row in ANOTHER table. Shape is all the schema proves; the PAIRING —
      // that the event exists AND sits on THIS trip — is re-read from the DB by the shared
      // resolver (§14: never trust the client's pairing, the route's own auth only answered
      // "may this caller write to this trip"). A cross-trip or nonexistent id is a visible 400,
      // never a silently dropped link.
      const eventLink = itineraryItemEventLinkSchema.safeParse(req.body);
      if (!eventLink.success) {
        return refuseItemWrite(res, "invalid_event_link", { message: "Invalid event link", errors: eventLink.error.errors }, { tripId, userId, detail: { fields: issuePaths(eventLink.error.errors) } });
      }
      const resolvedEvent = await resolveItemEventLink(
        tripId,
        Object.prototype.hasOwnProperty.call(req.body ?? {}, "userExperienceId"),
        eventLink.data.userExperienceId,
      );
      if (!resolvedEvent.ok) return refuseItemWrite(res, "event_link_refused", { message: resolvedEvent.message }, { tripId, userId, detail: { userExperienceId: eventLink.data.userExperienceId ?? null } });
      if (resolvedEvent.action === "set") itemData.userExperienceId = resolvedEvent.value;
      // Ledger 2026-09-18-add-to-plan-lossless (migration 256) — the item→AFFILIATE PRODUCT link,
      // admitted through its OWN pick-based allowlist for the same §19 reason as the event link
      // immediately above: `insertItineraryItemSchema` omits `affiliateProductId`, so the generic
      // parse cannot grant a column that names a row in another table. Shape is all the schema
      // proves; the PAIRING — that the product exists and is currently active — is re-read from the
      // DB by the shared resolver (§14). An unknown or retired id is a visible 400, never a
      // silently dropped link; absent leaves the column NULL exactly as before this lane.
      const affiliateLink = itineraryItemAffiliateLinkSchema.safeParse(req.body);
      if (!affiliateLink.success) {
        return refuseItemWrite(res, "invalid_affiliate_link", { message: "Invalid affiliate link", errors: affiliateLink.error.errors }, { tripId, userId, detail: { fields: issuePaths(affiliateLink.error.errors) } });
      }
      const resolvedAffiliate = await resolveItemAffiliateLink(
        Object.prototype.hasOwnProperty.call(req.body ?? {}, "affiliateProductId"),
        affiliateLink.data.affiliateProductId,
      );
      if (!resolvedAffiliate.ok) {
        return refuseItemWrite(res, "affiliate_refused", { message: "That partner item could not be found or is no longer available.", reason: resolvedAffiliate.reason }, { tripId, userId, detail: { affiliateProductId: affiliateLink.data.affiliateProductId ?? null, reason: resolvedAffiliate.reason } });
      }
      if (resolvedAffiliate.action === "set") itemData.affiliateProductId = resolvedAffiliate.value;
      // CAP-2 Phase 3 (FU-CAP2-2; ruling, Nov 5, 2026): the Viator add path is retired. Viator is not a PlanItemRef kind
      // (it has no row of ours to re-read), so a body naming a Viator product is refused, never stored. Items saved
      // before are ordinary rows and are untouched.
      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "viatorProductCode")) {
        return refuseItemWrite(res, "unknown_kind", { message: "Couldn't save that. Try again." }, { tripId, userId, detail: { field: "viatorProductCode" } });
      }
      // ── CAP-2 (ledger `2026-11-05-cap2-plan-item-ref`; rulings 3, 4, 8) ─────────────────────────────────────────
      // A content save names a PlanItemRef (`ref`). The ONE resolver the guest rail uses re-reads the row for the item's
      // name, point, link and placement; the body's title, coordinates and coordinate source are ignored for it. A
      // legacy listing or partner link (`providerServiceId` / `affiliateProductId`) goes through the same resolver, so
      // its point is the row's (R323's client-coordinate path is retired) and a withdrawn row is refused. A refusal is a
      // 400 carrying its reason code. A typed item with no link is untouched.
      const hasRef = Object.prototype.hasOwnProperty.call(req.body ?? {}, "ref");
      const legacyLink = !hasRef
        ? (typeof itemData.providerServiceId === "string" && itemData.providerServiceId
            ? { kind: "listing" as const, source_id: itemData.providerServiceId as string }
            : typeof itemData.affiliateProductId === "string" && itemData.affiliateProductId
              ? { kind: "affiliate_product" as const, source_id: itemData.affiliateProductId as string }
              : null)
        : null;
      let contentLink: { contentType: string; contentId: string } | undefined;
      let resolvedRef = false;
      if (hasRef || legacyLink) {
        const { parsePlanItemRef } = await import("@shared/plan-item-ref");
        const { planMarkets, resolvePlanItemRef } = await import("./services/guest-item-source.service");
        const tripRow = await storage.getTrip(tripId);
        const parsedRef = hasRef ? parsePlanItemRef(req.body.ref) : { ok: true as const, ref: { ...legacyLink!, city: String(tripRow?.destination ?? "") } };
        if (!parsedRef.ok) return refuseItemWrite(res, parsedRef.reason, { message: "Couldn't save that. Try again." }, { tripId, userId, detail: { step: "parse_ref" } });
        const planDays = tripRow
          ? Math.round((Date.parse(`${String(tripRow.endDate).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(tripRow.startDate).slice(0, 10)}T00:00:00Z`)) / 86_400_000) + 1
          : null;
        const resolved = await resolvePlanItemRef(parsedRef.ref as any, { markets: await planMarkets(tripId), planDays: Number.isFinite(planDays as number) ? planDays : null });
        if (!resolved.ok) {
          // R4-9: a day past the plan's last day is refused as `unplaceable` (decision 4: it stays refused); the log
          // says it was the day, and which day against how many, so it is never confused with a malformed envelope.
          const chosenDay = (parsedRef.ref as any).placement?.day_number ?? null;
          const { dayPastPlanEnd, DAY_PAST_PLAN_END_REASON } = await import("@shared/plan-dates");
          const dayPastEnd = resolved.reason === "unplaceable" && dayPastPlanEnd(chosenDay, planDays);
          // R4-9 (wording approved — Leon, t2011u): the body names the day refusal so the client can say so.
          return refuseItemWrite(res, resolved.reason, { message: "Couldn't save that. Try again.", ...(dayPastEnd ? { reason: DAY_PAST_PLAN_END_REASON } : {}) }, {
            tripId,
            userId,
            detail: {
              step: dayPastEnd ? "day_past_plan_end" : "resolve_ref",
              kind: (parsedRef.ref as any).kind ?? null,
              sourceId: (parsedRef.ref as any).source_id ?? null,
              dayNumber: chosenDay,
              planDays,
              planStart: tripRow ? String(tripRow.startDate).slice(0, 10) : null,
              planEnd: tripRow ? String(tripRow.endDate).slice(0, 10) : null,
              datesConfirmed: tripRow ? (tripRow as any).datesConfirmedAt != null : null,
            },
          });
        }
        const src = resolved.source;
        // R4b-1: the guest rail's rule — an event outside the plan's CONFIRMED dates is refused, naming its day.
        const { eventOutsideConfirmedDates, eventOutsideDatesMessage } = await import("@shared/plan-dates");
        // QA round 3 major 1: any overlap is inside; the placement below reads the same days through the same rule file.
        const eventDays = { start: src.eventDate, end: src.eventEndDate };
        const planWindow = tripRow ? { startDate: tripRow.startDate, endDate: tripRow.endDate, datesConfirmed: (tripRow as any).datesConfirmedAt != null } : null;
        if (planWindow && eventOutsideConfirmedDates(eventDays, planWindow)) {
          const day = String(src.eventDate).slice(0, 10);
          return refuseItemWrite(res, "event_outside_dates", { eventDate: day, message: eventOutsideDatesMessage(day) }, { tripId, userId, detail: { eventDate: day, eventEndDate: src.eventEndDate ? String(src.eventEndDate).slice(0, 10) : null, planStart: String(planWindow.startDate).slice(0, 10), planEnd: String(planWindow.endDate).slice(0, 10) } });
        }
        resolvedRef = true;
        // Ruling 4: the point is the row's, never the body's.
        delete itemData.latitude;
        delete itemData.longitude;
        if (src.latitude != null && src.longitude != null) {
          itemData.latitude = src.latitude;
          itemData.longitude = src.longitude;
        }
        delete itemData.providerServiceId;
        delete itemData.affiliateProductId;
        if (src.providerServiceId) itemData.providerServiceId = src.providerServiceId;
        if (src.affiliateProductId) itemData.affiliateProductId = src.affiliateProductId;
        if (src.contentType && src.contentId) contentLink = { contentType: src.contentType, contentId: src.contentId };
        if (hasRef) {
          // The row names the item; the envelope places it.
          itemData.title = src.title;
          if (src.locationName) itemData.locationName = src.locationName;
          else delete itemData.locationName;
          if (src.itemType) itemData.itemType = src.itemType;
          const { eventPlanPlacement, storedAddDayNumber } = await import("@shared/plan-dates");
          const placement = planWindow ? eventPlanPlacement(eventDays, planWindow) : null;
          const chosenDay = (parsedRef.ref as any).placement?.day_number as number | undefined;
          // No event day and no explicit "Add to Day {n}" ⇒ null (Ideas). Never Day 1.
          itemData.dayNumber = storedAddDayNumber(placement?.dayNumber, chosenDay);
          if (placement) itemData.scheduledDate = placement.scheduledDate;
          if (src.startTime) itemData.startTime = src.startTime;
        }
      }
      // ── THE AUTHORING CONTRACT (decision-maker ruling 2026-09-15, punchlist D-4 option A;
      // ledger `2026-09-15-d4-item-kind-contract`) ────────────────────────────────────────────
      // A READY-MADE AUTHOR MAY NOT PUBLISH A PRICED ITEM THAT NAMES NO BOOKABLE THING. Checkout
      // skips an item with no service on BOTH loops (`if (!item.service) continue;`,
      // payments.routes.ts), so a price on such a row is a number nobody can ever charge — a claim
      // (§13), and one a BUYER would read as part of what they were sold.
      //
      // THE AUTHOR BRANCH ONLY, and that is the whole point: `authored` is `isTripAuthor` on an
      // authoring build (userId NULL by design), i.e. someone publishing a PRODUCT. An owner or an
      // advisor jotting "dinner, about $60" on a real traveler's plan is writing a note, not
      // publishing a price, and is deliberately untouched — their branch is byte-identical to
      // before this lane.
      //
      // ONE PREDICATE, TWO CALLERS (§18 rule 1): the other is the PATCH rail in trips.routes.ts,
      // which applies it to the MERGED row so the same item cannot acquire a price a moment later.
      // It reads the row it is judging — the parsed `itemData`, whose link fields are exactly the
      // ones the item-kind derivation reads — so the rule and the label a surface renders can never
      // disagree. NEW WRITES ONLY: nothing is backfilled and no existing row is rewritten (§19b
      // posture); a legacy priced free-text item simply renders as `recommended`, its price hidden
      // by the reader rather than deleted from the row.
      const authoringRefusal = authored ? authoredItemPriceRefusal(itemData) : null;
      if (authoringRefusal) return refuseItemWrite(res, "authoring_price_refused", { message: authoringRefusal }, { tripId, userId });
      // The ready-made builder's stop rules (Leon, Dec 11 2026), AUTHOR branch only: start, length and end are kept
      // consistent (a set that disagrees is refused), and a meal on your own carries no map location. ONE pure
      // rule, two callers; the other is the edit rail in server/routes/trips.routes.ts.
      if (authored) {
        const ruled = applyAuthoredStopRules(itemData as Record<string, unknown>, null);
        if (!ruled.ok) return refuseItemWrite(res, "authored_stop_refused", { message: ruled.message }, { tripId, userId });
        Object.assign(itemData, ruled.set);
        // Days come from the day list: a stop on a day past the listing's length grows the listing to that day.
        await followBuildDayCount(tripId, itemData.dayNumber);
      }
      // Step 7b (R323; surface spec §12 step 3, R-n): "nothing is written to the plan without the
      // traveler's accept". On a traveler's plan an advisor's add is FILED as a suggestion carrying
      // the final, validated write object; the owner's accept replays this same storage write. The
      // expert's own authoring build is the AUTHOR branch, never `isAdvisor`, and writes directly.
      if (isAdvisor) {
        const { fileExpertSuggestion } = await import("./services/expert-suggestions.service");
        const suggestion = await fileExpertSuggestion({
          tripId, expertId: userId, kind: "add",
          payload: { item: contentLink ? { ...itemData, contentLink } : itemData },
        });
        return res.status(202).json({ suggested: true, suggestion });
      }
      const gemWrite = pendingGemId
        ? await storage.createPendingBillboardGemItemIfAbsent(
            { ...itemData, notes: pendingPlanItemMarker(pendingGemId) },
            pendingGemId,
          )
        : null;
      // GC-1 (migration 387): the body may mark its coordinate as Google (`places` | `geocode_google`) and
      // nothing else; absent ⇒ NULL, which reads as Google.
      const item = gemWrite?.item ?? await storage.createItineraryItem(itemData, {
        // CAP-2: a resolved save's point is the row's — the body's coordinate source is not read for it.
        coordSource: resolvedRef ? undefined : admitItemCoordSource(req.body),
        ...(contentLink ? { contentLink } : {}),
      });
      if (!gemWrite || gemWrite.created) {
        logItineraryChange(tripId, userName, `Added "${item.title}"`, "add", owned ? "owner" : "expert", item.id);
      }
      // Row 306: the owner's own add is one selection row (no-op unless `selection_profile` is on; never fails the add).
      if (owned && (!gemWrite || gemWrite.created)) {
        const { recordSelection } = await import("./services/selection-profile.service");
        void recordSelection({ userId, action: "add", tripId, item: item as any });
      }

      // If traveler added item and expert is assigned, notify the expert
      if (owned && (!gemWrite || gemWrite.created)) {
        try {
          const advisors = await db.select().from(tripExpertAdvisors)
            .where(and(
              eq(tripExpertAdvisors.tripId, tripId),
              eq(tripExpertAdvisors.status, "assigned")
            ));

          for (const advisor of advisors) {
            try {
              await storage.createNotification({
                userId: advisor.localExpertId,
                type: 'itinerary_item_added',
                title: 'Trip Item Added',
                message: `"${item.title}" was added to the itinerary.`,
                relatedId: tripId,
                relatedType: 'trip',
                data: {
                  tripId,
                  itemId: item.id,
                  itemTitle: item.title,
                  itemType: item.itemType,
                },
              });
            } catch (err) {
              console.error(`Failed to notify expert ${advisor.localExpertId}:`, err);
            }
          }
        } catch (notifErr) {
          console.error("Failed to notify experts of added item:", notifErr);
        }
      }

      // Slice A3 (ledger `2026-10-05-stay-reroute-gaps`): a stay added by hand re-routes a copy's end
      // legs exactly as the where-to-stay chooser does. Best-effort, never fails the add (§15b).
      if (!gemWrite || gemWrite.created) {
        const { rerouteIfStayItemChanged } = await import("./services/stay-reroute.service");
        await rerouteIfStayItemChanged(tripId, [item as any]);
      }

      // AP-1 (ledger `2026-10-13-ap1-save-then-warn`): a stop added from one of the three slip add surfaces
      // (they send `addChecks: true` — a UI request, never a column) is SAVED above; only then does its one
      // Places lookup start, unawaited and never failing the save (§15b), and the response carries the first
      // check read as `addChecks` (additive — older callers ignore it; the check read is the truth after).
      if ((owned || managingEa) && req.body?.addChecks === true && (!gemWrite || gemWrite.created)) {
        const { addChecksAfterSave } = await import("./services/add-checks.service");
        const { checks: addChecks } = await addChecksAfterSave(tripId, item.id);
        return res.status(201).json(addChecks ? { ...item, addChecks } : item);
      }

      res.status(gemWrite && !gemWrite.created ? 200 : 201).json(item);
    } catch (error) {
      res.status(500).json({ message: "Failed to create itinerary item" });
    }
  });

  // RETIRED (V4 rail-unification, Aug 7 2026): PATCH /api/itinerary-items/:id used to live here,
  // gated ONLY by `verifyTripOwnership` — owner-only, no advisor branch, no plan-approval mode-flip.
  // That diverged from the canonical trip-scoped rail (`PATCH /api/trips/:tripId/itinerary-items/:itemId`,
  // server/routes/trips.routes.ts) which resolves access through the ONE trip-write predicate
  // (`authorizeTripLogistics(…, { requireWriteAccess: true })` — owner ‖ §12 WRITE-status advisor
  // ‖ trip author ‖ audit-logged admin; V-29) and applies the `isPlanApprovedForExpert` mode-flip. Caller trace (client/src,
  // server, playwright, scripts/journeys) found ZERO live callers of the bare path — every caller
  // already uses the trip-scoped route (see client/src/pages/expert/workspace.tsx's own comment
  // explaining why it deliberately avoids this bare path). Per CLAUDE.md §18c ("no consumer ⇒
  // delete, don't gate"), the handler is retired rather than re-gated — a second, unaudited
  // authorization implementation of the same operation is exactly the class this closes. Use
  // PATCH /api/trips/:tripId/itinerary-items/:itemId instead. Proof:
  // server/__tests__/itinerary-item-rail-unification.db.test.ts.

  app.post("/api/itinerary-items/:id/backup", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const existing = await itineraryIntelligenceService.getItem(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Itinerary item not found" });
      }
      if (!await verifyTripOwnership(existing.tripId, userId)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const { backupItemId } = req.body;
      const item = await itineraryIntelligenceService.setBackupPlan(req.params.id, backupItemId);
      res.json(item);
    } catch (error) {
      res.status(500).json({ message: "Failed to set backup plan" });
    }
  });

  app.post("/api/trips/:tripId/itinerary/reorder", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const userName = (req.user as any).claims.name || "User";
      // SECURITY: this mutates another user's itinerary ordering; `isAuthenticated` alone was the
      // only gate. Canonical authorization, matching the sibling itinerary-item handlers above.
      // D1 (ruling, Aug 7 2026): a trip-item MUTATION path — `requireWriteAccess: true` narrows
      // the advisor branch to accepted/assigned (no pending).
      const denied = await authorizeTripLogistics(req.params.tripId, userId, "POST /api/trips/:tripId/itinerary/reorder", { requireWriteAccess: true });
      if (denied) return res.status(denied.status).json({ message: denied.message });
      // FABLE-REVIEW: the mode-flip gate (QA_PUNCH_LIST item 18), same derivation as the
      // item-create handler's `isAdvisor` above — never the owner, never the author. Computed
      // AFTER authorizeTripLogistics has already passed, so it narrows nothing that handler
      // grants; it only refuses the advisor branch once the assignment's plan is approved.
      const owned = await verifyTripOwnership(req.params.tripId, userId);
      const isAdvisor = owned ? false : await storage.isExpertAssignedToTripForWrite(req.params.tripId, userId);
      const { dayNumber: rawDay, itemIds } = req.body;
      // ONLY THIS PLAN'S STOPS ON THE DAY SENT (Leon, Nov 20, 2026). Authorization above answers "may this
      // person write THIS plan"; it says nothing about the ids in the body, and the write below is keyed on the
      // id alone. So the list is checked against the plan's own day before either branch - the owner's write
      // and the advisor's filed suggestion - and a refusal writes nothing.
      const dayNumber = reorderDayNumber(rawDay);
      const dayItemIds = dayNumber == null
        ? []
        : (await storage.getItineraryItems(req.params.tripId)).filter((i) => i.dayNumber === dayNumber).map((i) => i.id);
      if (dayNumber == null || reorderRefused({ dayNumber, itemIds, dayItemIds })) {
        return res.status(400).json({ message: REORDER_BODY_ERROR });
      }
      // Step 7b (R323, R-n): an advisor's reorder on a traveler's plan is a `move` suggestion.
      if (isAdvisor) {
        const { fileExpertSuggestion } = await import("./services/expert-suggestions.service");
        const suggestion = await fileExpertSuggestion({
          tripId: req.params.tripId,
          expertId: userId,
          kind: "move",
          payload: { dayNumber, itemIds },
        });
        return res.status(202).json({ suggested: true, suggestion });
      }
      const items = await itineraryIntelligenceService.reorderItems(req.params.tripId, dayNumber, itemIds);
      // Change-log role, derived honestly (§13 applies to logs): this used to hardcode "owner",
      // which was a lie for every non-owner caller. `authorizeTripLogistics` returns null for EVERY
      // passing branch (owner ‖ assigned expert ‖ author ‖ admin) and does not report which one, so
      // ownership is the only branch we can state as fact; every other authorized party gets the
      // neutral "editor" label rather than a guess (the `logLegChange` precedent in
      // transport-legs.routes.ts). Reuses the `owned` flag computed above for the mode-flip gate.
      const role = owned ? "owner" : "editor";
      logItineraryChange(req.params.tripId, userName, `Reordered Day ${dayNumber} activities`, "reorder", role);
      // Row 306: the owner's own reorder is one "move" row (no stop fields; no-op unless `selection_profile` is on).
      if (owned) {
        const { recordSelection } = await import("./services/selection-profile.service");
        void recordSelection({ userId, action: "move", tripId: req.params.tripId });
      }
      res.json(items);
    } catch (error) {
      res.status(500).json({ message: "Failed to reorder items" });
    }
  });

  app.post("/api/trips/:tripId/itinerary/optimize-order", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      // SECURITY: same omission as the reorder handler above — `isAuthenticated` only, no trip
      // authorization, so any authenticated user could compute an optimized order for any trip.
      // D17 (LD 42, Sep 5 2026): this handler was already DECLARED a trip-item mutation path (the
      // comment below), and it is gated by THE item-mutation predicate, §12-narrowed.
      // ONE TRIP-WRITE RESOLVER (punchlist V-29 = option B, decision-maker ruled 2026-09-15;
      // ledger `2026-09-15-v29-one-trip-write-resolver`). D17's predicate is
      // `authorizeTripLogistics(…, { requireWriteAccess: true })` — owner off `trips.user_id`,
      // §12 WRITE-status advisor (accepted/assigned, NEVER pending), trip author, audit-logged
      // admin — NOT the collaborator-only `getTripWriteRole`/`canMutateTrip` with a hand-rolled
      // author branch beside it, which is deleted. BEHAVIOUR DELTA, by name: (a) an OWNER WITH NO
      // `trip_collaborators` ROW is no longer 403'd on their own plan; (b) the trip AUTHOR and an
      // AUDIT-LOGGED ADMIN gain write here, exactly as they already have on the reorder rail a few
      // hundred lines below. §12 is unweakened and the refusal keeps its status and body shape.
      const denial = await authorizeTripLogistics(
        req.params.tripId,
        userId,
        "POST /api/trips/:tripId/itinerary/optimize-order",
        { requireWriteAccess: true },
      );
      if (denial) return res.status(denial.status).json({ message: "Access denied" });
      // FABLE-REVIEW: the mode-flip gate (QA_PUNCH_LIST item 18) — same derivation as the
      // reorder handler above (itself mirroring the item-create handler's `isAdvisor`). This
      // endpoint only COMPUTES a suggested order (no write), but gating it too means an
      // advisor on an approved plan can't even fish for a machine order to hand-apply via
      // the reorder endpoint under a different guise.
      // Step 7b (R323): this only COMPUTES an order; applying one goes through the reorder rail, where
      // an advisor's order becomes a suggestion — so the old approval gate here has nothing to guard.
      const { dayNumber } = req.body;
      const optimizedOrder = await itineraryIntelligenceService.optimizeOrder(req.params.tripId, dayNumber);
      res.json({ optimizedOrder });
    } catch (error) {
      res.status(500).json({ message: "Failed to optimize order" });
    }
  });

  app.post("/api/itinerary/estimate-travel", isAuthenticated, async (req, res) => {
    try {
      const { fromLat, fromLng, toLat, toLng, mode } = req.body;
      const estimate = itineraryIntelligenceService.estimateTravelTime(fromLat, fromLng, toLat, toLng, mode);
      res.json(estimate);
    } catch (error) {
      res.status(500).json({ message: "Failed to estimate travel time" });
    }
  });

  // POST /api/trips/:tripId/activate-transport
  // Creates or reuses an itinerary comparison+variant for the trip's AI-generated itinerary,
  // then calculates and persists real transport legs so users can select modes.
  app.post("/api/trips/:tripId/activate-transport", isAuthenticated, async (req, res) => {
    try {
      const { tripId } = req.params;
      // Email/password sessions carry the id at claims.sub, not .id — a bare .id read
      // made this endpoint 404 for every standard account (plancard audit F2 class).
      const userId = getUserId(req)!;

      const [trip] = await db
        .select()
        .from(trips)
        .where(and(eq(trips.id, tripId), eq(trips.userId, userId)));
      if (!trip) return res.status(404).json({ error: "Trip not found" });

      // Step 9a ruling 5 (ledger `2026-10-07-step9a-routing-engine`): a plan that fails
      // `planGetsRoutedLegs` gets NOTHING written here — it used to get a comparison, an "ai" variant
      // and routed drive legs on any free plan (the R-e leak). Its airport legs are drawn from its
      // anchors, never stored; legs already written on such plans are hidden by the same predicate.
      if (!(await tripGetsRoutedLegs(tripId))) {
        return res.json({ tripScoped: true, routedLegs: false, created: 0, keptConfirmed: 0, replacedProposed: 0, skipped: [], scheduleUnresolved: [], legs: [] });
      }

      // A8 (R228): activate-transport takes its stops from the PLAN'S ITEMS and resolves every leg
      // through the routing engine (step 9a; the same step Finalize runs).
      // P0 ruling 4 (ledger `2026-10-10-p0-legs-baseline`): with the engine OFF, a routed plan gets
      // NOTHING written — the legacy variant writer (every leg "driving", no source) is retired for
      // routed plans and its code is deleted (§18c). The response says the engine is off; never a guess.
      if (!travelTimeServiceEnabled()) {
        return res.json({ tripScoped: true, routedLegs: true, engineOff: true, created: 0, keptConfirmed: 0, replacedProposed: 0, skipped: [], scheduleUnresolved: [], legs: [] });
      }
      const result = await activateTripTransport(tripId);
      const legs = await getTripTransportLegs(tripId, { includeProposed: true });
      return res.json({ tripScoped: true, ...result, legs });
    } catch (err: any) {
      console.error("Activate transport error:", err);
      res.status(500).json({ error: "Failed to activate transport" });
    }
  });

  // RETIRED (V4 rail-unification, Aug 7 2026): DELETE /api/itinerary-items/:id used to live here,
  // same owner-only gate divergence as the PATCH handler above (see that comment for the full
  // rationale + zero-caller trace). It also carried the L22 orphan-leg cascade gap (deleted via
  // `itineraryIntelligenceService.deleteItem`, not the cascade-safe `storage.deleteItineraryItem`
  // the canonical rail uses) — retiring this path closes that gap as a side effect, not a
  // rewrite. Use DELETE /api/trips/:tripId/itinerary-items/:itemId instead.

  // --- Emergency Routes ---
  // L20 tier 3 — READS are owner ‖ assigned expert ‖ author ‖ admin (the local fixer needs to
  // reach your people in a crisis); WRITES that redefine WHO those people are stay owner-only;
  // RAISING an alert is the one write the assigned expert may perform (see POST /alerts below).
  app.get("/api/trips/:tripId/emergency-contacts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/emergency-contacts",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const contacts = await emergencyService.getContacts(req.params.tripId);
      res.json(contacts);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch emergency contacts" });
    }
  });

  app.get("/api/trips/:tripId/emergency-contacts/by-type", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/emergency-contacts/by-type",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const contacts = await emergencyService.getContactsByType(req.params.tripId);
      res.json(contacts);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch emergency contacts" });
    }
  });

  app.post("/api/trips/:tripId/emergency-contacts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/emergency-contacts",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const contact = await emergencyService.createContact({
        ...req.body,
        tripId: req.params.tripId,
      });
      res.status(201).json(contact);
    } catch (error) {
      res.status(500).json({ message: "Failed to create emergency contact" });
    }
  });

  app.post("/api/trips/:tripId/emergency/initialize", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripOwnerTier(
        req.params.tripId, userId, "POST /api/trips/:tripId/emergency/initialize",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const { countryCode } = req.body ?? {};
      // Idempotent (L20 hardening): repeat calls reuse the already-seeded police/ambulance/
      // embassy contacts and welcome alert instead of appending duplicates.
      const result = await emergencyService.initializeTripEmergencyInfo(req.params.tripId, countryCode);
      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ message: "Failed to initialize emergency info" });
    }
  });

  app.get("/api/trips/:tripId/alerts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/alerts",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const alerts = await emergencyService.getActiveAlerts(req.params.tripId);
      res.json(alerts);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch alerts" });
    }
  });

  app.get("/api/trips/:tripId/alerts/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "GET /api/trips/:tripId/alerts/summary",
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const summary = await emergencyService.getAlertSummary(req.params.tripId);
      res.json(summary);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch alert summary" });
    }
  });

  // The ONE tier-3 write the assigned expert may perform: raising a safety alert. The local
  // fixer on the ground is often the first to know, so `authorizeTripLogistics` (owner ‖
  // assigned expert ‖ author ‖ admin) — NOT the owner-only tier.
  app.post("/api/trips/:tripId/alerts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const denied = await authorizeTripLogistics(
        req.params.tripId, userId, "POST /api/trips/:tripId/alerts",
      { requireWriteAccess: true },
      );
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const alert = await emergencyService.createAlert({
        ...req.body,
        tripId: req.params.tripId,
      });
      res.status(201).json(alert);
    } catch (error) {
      res.status(500).json({ message: "Failed to create alert" });
    }
  });

  // ============ SPONTANEOUS ACTIVITIES & LIVE INTEL ENGINE ============
  
  // PATCH /api/admin/notifications/:id/read — mark a single lead alert as resolved
  app.patch("/api/admin/notifications/:id/read", requireAdmin, async (req, res) => {
    try {
      const rawId = String(req.params.id);
      // Ids come in two flavors: "alert-<int>" rows from admin_notifications
      // (platform alerts) and UUID rows from the user notifications table.
      const alertMatch = rawId.match(/^alert-(\d+)$/) || (/^\d+$/.test(rawId) ? [rawId, rawId] : null);
      if (alertMatch) {
        const notifId = parseInt(alertMatch[1], 10);
        const [updated] = await db
          .update(adminNotifications)
          .set({ isRead: true })
          .where(eq(adminNotifications.id, notifId))
          .returning();
        if (!updated) {
          return res.status(404).json({ message: "Notification not found" });
        }
        return res.json({ ok: true, id: `alert-${updated.id}` });
      }
      const userId = getUserId(req)!;
      const [updated] = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, rawId), eq(notifications.userId, userId)))
        .returning();
      if (!updated) {
        return res.status(404).json({ message: "Notification not found" });
      }
      res.json({ ok: true, id: updated.id });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to mark notification as read", error: err.message });
    }
  });

  // DELETE /api/admin/notifications/:id — remove a notification (either table)
  app.delete("/api/admin/notifications/:id", requireAdmin, async (req, res) => {
    try {
      const rawId = String(req.params.id);
      const alertMatch = rawId.match(/^alert-(\d+)$/) || (/^\d+$/.test(rawId) ? [rawId, rawId] : null);
      if (alertMatch) {
        const notifId = parseInt(alertMatch[1], 10);
        const [deleted] = await db
          .delete(adminNotifications)
          .where(eq(adminNotifications.id, notifId))
          .returning();
        if (!deleted) return res.status(404).json({ message: "Notification not found" });
        return res.json({ ok: true });
      }
      const userId = getUserId(req)!;
      const [deleted] = await db
        .delete(notifications)
        .where(and(eq(notifications.id, rawId), eq(notifications.userId, userId)))
        .returning();
      if (!deleted) return res.status(404).json({ message: "Notification not found" });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to delete notification", error: err.message });
    }
  });

  // PATCH /api/admin/notifications/read-all — mark all unread lead alerts as resolved
  app.patch("/api/admin/notifications/read-all", requireAdmin, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const [alertRows, userRows] = await Promise.all([
        db.update(adminNotifications)
          .set({ isRead: true })
          .where(eq(adminNotifications.isRead, false))
          .returning(),
        db.update(notifications)
          .set({ isRead: true })
          .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))
          .returning(),
      ]);
      res.json({ success: true, updated: alertRows.length + userRows.length });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to mark all notifications as read", error: err.message });
    }
  });

  // GET /api/trips/:tripId/expert-request-status — traveler polls this to show
  // fallback message when their lead could not be auto-assigned
  app.get("/api/trips/:tripId/expert-request-status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const { tripId } = req.params;
      const rows = await db
        .select({
          id: expertRequests.id,
          status: expertRequests.status,
          assignedExpertId: expertRequests.assignedExpertId,
          fallbackMessage: expertRequests.fallbackMessage,
          createdAt: expertRequests.createdAt,
          assignedAt: expertRequests.assignedAt,
        })
        .from(expertRequests)
        .where(eq(expertRequests.tripId, tripId))
        .orderBy(desc(expertRequests.createdAt))
        .limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ message: "No expert request found for this trip" });
      }
      res.json(rows[0]);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to fetch expert request status", error: error.message });
    }
  });

  // Register AI Discovery routes
  await registerDiscoveryRoutes(app);

  // §9 shadow fix: mount tripsRoutes LAST so the canonical inline trip/itinerary handlers
  // above win the 57 duplicated paths, while tripsRoutes still serves its 32 UNIQUE,
  // consumer-backed endpoints (anchors, day-boundaries, transport-legs, itinerary-share,
  // expert-review, logistics presets, itinerary-variants, vendor contact-sheet/bulk-email,
  // /api/trips/:tripId/itinerary-items/:itemId). Express matches in registration order, so
  // an inline route registered earlier claims a shared path before this router sees it.
  app.use(tripsRoutes);

  return httpServer;
}
