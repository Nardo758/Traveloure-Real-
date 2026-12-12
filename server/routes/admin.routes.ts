import { verifyTripOwnership } from '../utils/trip-ownership';
import { resendDiagnosticHandler } from "./resend-diagnostic";
import { getBuildInfo } from "../services/build-info";
import { EVENT_OUTSIDE_CITY_THRESHOLD_SETTING, isValidOutsideCityThresholdSetting } from "@shared/city-events";
import { BOT_FACT_DEFAULT_EXPIRY_SETTING, isValidExpiryDaysSetting } from "@shared/bot-proposals";
import { WELCOME_VERIFICATION_WINDOW_SETTING, isValidWelcomeVerificationWindowSetting } from "@shared/welcome-verification";
import { GUEST_DATA_RETENTION_DAYS_SETTING, guestDataRetentionDaysRefusal } from "@shared/guest-data-retention";
import { BLOG_FOOTER_MIN_PUBLISHED_SETTING, isValidBlogFooterMinPublishedSetting } from "@shared/blog-footer";
import { TRAVELER_SIGNUP_MODE_SETTING, TRAVELER_SIGNUP_OPENED_AT_SETTING, LAUNCH_MARKET_SLUG_SETTING, isTravelerSignupModeValue } from "@shared/launch-signup";
import { PHONE_DELIVERY_SWITCH_KEYS } from "@shared/phone-delivery";
import { HANDOFF_BOOKING_SETTING } from "@shared/traveler-doors";
import {
  BETA_MARKET_SLUGS_SETTING,
  LIVE_MARKET_SLUGS_SETTING,
  MARKET_LAUNCH_DATES_SETTING,
  betaMarketSlugsRefusal,
  liveMarketSlugsRefusal,
  marketLaunchDatesRefusal,
} from "@shared/ticker";
import { EXPERT_HOOK_CITIES_SETTING, expertHookCitiesRefusal } from "@shared/expert-hook";
import { seasonWindowsSettingRefusal } from "@shared/busy-bus";
import { enteredStatus } from "../utils/form-status-transition";
import { zodErrorBody } from "../utils/zod-error-body";
import { getUserId } from "../utils/auth";
import { COMMON_PASSWORD_ERROR, isCommonPassword } from "@shared/common-passwords";
import { requireStaff } from "../utils/staff-access";
import { strictRateLimiter } from "../infrastructure/rate-limiter";
import { hashPassword } from "../replit_integrations/auth/emailAuth";
import { resetQaPasswordAsAdmin } from "../services/password-reset-tokens.service";
import { sendPasswordChangedEmail } from "../services/email.service";
import { assertReadyMadeComplete, readyMadeGate } from "./ready-made.routes";
import { liveCopy } from "../services/ready-made-live-copy.service";
import { loadReviewLevel, promoteLiveEdit, readyMadeInsideCounts } from "../services/ready-made-review.service";
import { getReadyMadeMinQualityScore } from "../services/ready-made-build-standard.service";
import { READY_MADE_MIN_QUALITY_SCORE_SETTING } from "@shared/ready-made-build-standard";
import { admitMinQualityScore, authorDraftView, pendingChangeLabels, readPendingChanges, REVIEW_COPY, REVIEW_MESSAGE_MAX_CHARS, REVIEW_NOTES_MAX_CHARS } from "@shared/ready-made-live-edit";
import { resolveConciergeTierView } from "../utils/concierge-tier-filter";
import { pgTextArray } from "../services/upsell-query.service";
import { sanitizeText, sanitizeStringFields } from "../utils/text-sanitizer";
import { listingBannedWording } from "../services/listing-banned-wording";
import { readyMadeApprovalScreen } from "../services/public-record-screen";
import { withQueryTimer } from '../utils/queryTimer';
import { DISPUTE_REJECT_FROM_STATUSES } from '../utils/booking-from-states';
import { parsePagination } from '../utils/pagination';
import { Router } from "express";
import { storage } from "../storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { db } from "../db";
import { csvCell } from "../utils/csv";
import { bookingExpiryScheduler } from "../services/booking-expiry-scheduler.service";
import { computeJobHealth, isAnyJobUnhealthy } from "../services/job-heartbeats.service";
import { JOB_CADENCE } from "./internal.routes";
import { listGemCandidates, approveGemCandidate, rejectGemCandidate, verifyGem } from "../services/gem-promotion.service";
import { MOMENTS } from "../services/landing-moments";
import { invalidatePlatformFlagCache } from "../services/platform-flags";
import { MIN_PAYOUT_CENTS, MIN_PAYOUT_DOLLARS, isPayoutStale } from "../config/payout.config";
import {
  feeBandDeactivationRuling,
  feeBandMaxAmountClearRuling,
  feeBandPatchBodySchema,
} from "../services/fee-band-admin.service";
import { EXPERT_STANDARD_BAND } from "../services/fee-band-requirements";
import {
  FEE_POLICY_SETTING_KEYS,
  feeBandPatchNeedsConfirm,
  percentBandRateInUnitInterval,
} from "@shared/fee-policy";
import { stripePaymentService } from "../services/stripe-payment.service";
import { eq, and, or, like, ilike, sql, desc, count, ne, inArray, isNotNull, isNull, asc } from "drizzle-orm";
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
  serviceBookings, serviceReviews, reviewModerationLogs, notifications, adminNotifications as adminNotificationsTable, wallets, creditTransactions, serviceProviderForms,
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
  accessAuditLogs,
  serviceOfferingTypes, insertServiceOfferingTypeSchema,
  expertOfferingTypes, insertExpertOfferingTypeSchema,
  localExpertForms, expertRequests,
  coordinationStates,
  readyMadeTrips,
  readyMadePurchases,
  refunds,
  expertTypeEnum,
  bundleComponents,
  serviceCategories,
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
import { affiliateScraperService } from "../services/affiliate-scraper.service";
import { dispatchPaymentTrigger } from "../automations/payments/runtime";
import { dispatchModerationEvent } from "../automations/moderation/runtime";
import { dispatchProviderEvent } from "../automations/provider/runtime";
import { cacheService } from "../services/cache.service";
import { cacheSchedulerService } from "../services/cache-scheduler.service";
import { claudeService } from "../services/claude.service";
import { getTransitRoute, getMultipleTransitRoutes, TransitRequestSchema } from "../services/routes.service";
import { aiOrchestrator } from "../services/ai-orchestrator";
import { feverService } from "../services/fever.service";
import { partnerEventsCacheService } from "../services/partner-events-cache.service";
import { ingestKyotoHeritage, ingestKyotoContentGaps, isDmoIngestReady } from "../services/dmo-ingestion.service";
import { ingestYoutubeGuides, isYoutubeIngestReady } from "../services/youtube-ingestion.service";
import { analyzeKyotoContentGaps, listOpenKyotoGaps } from "../services/content-gap.service";
import { getGapFillSummary, getGapFillSourceTotals } from "../services/optimizer-gap-ledger.service";
import { getProviderHealth } from "../services/provider-health.service";
import { classifyDmoShape } from "../services/dmo-place-extraction.service";
import { getExtractedPlacesCounts, isConcludedEmptyMarker } from "../services/dmo-extracted-places.service";
import { getLatestDmoExtractionRun } from "../services/dmo-extraction-runs.service";
import { cityNeighborhoods, expertNeighborhoods, dmoRawContent, dmoSources, dmoExtractedPlaces } from "@shared/schema";
import { messageReports, userBlocks } from "@shared/schema";
import { clampReportContextCount } from "@shared/report-context";
import { loadReportContext } from "../services/report-context.service";
import { countItemKindsForTrip } from "../services/item-kind-counts.service";
import { emailOutbox } from "@shared/schema";
import { adminOutboxRetryRefusal, drainOutboxForAdminRetry } from "../services/email-outbox.service";
import { isExpertRole, isProviderRole, EXPERT_ROLES, PROVIDER_ROLES, isAdminRole } from "@shared/roles";
import { staffHasPermission } from "@shared/staff-permissions";
import { actorMarketScope, marketForListing, marketForProviderForm, marketForProviderFormRow, scopeCovers, staffMayActOn } from "../services/staff-scope";
import { approvalWaitsForOwner, readProviderSignoffSetting, stampListingStaffApproval, stampProviderFormStaffApproval } from "../services/staff-signoff.service";
import { isReadyMadeBadge, READY_MADE_BADGE_VALUES } from "@shared/ready-made-badges";
import { coordinationService } from "../services/coordination.service";
import { resolvePublishVerification } from "../services/publish-verification.service";
import { vendorManagementService } from "../services/vendor-management.service";
import { budgetService } from "../services/budget.service";
import { itineraryIntelligenceService } from "../services/itinerary-intelligence.service";
import { emergencyService } from "../services/emergency.service";
import { experienceCatalogService } from "../services/experience-catalog.service";
import { opportunityEngineService } from "../services/opportunity-engine.service";
import { aiUsageService } from "../services/ai-usage.service";
import { sanitizeUserForRole, sanitizeBookingForExpert, canSeeFullUserData, createPublicProfile, getDisplayName, redactContactInfo } from "../utils/data-sanitizer";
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
} from "@shared/schema";
import { travelpayoutsCache } from "@shared/schema";
import {
  resolveCommissionRates,
  type CommissionRates,
  serviceCategorySlugToFeeCategory,
  clearExpertSplitCache,
} from "../services/commission";
import { calculateCommission, BookingType } from "../utils/commissionCalculator";
import { revertPurchasedItemsForBooking } from "../services/item-routing.service";
import { RoleTransitionError } from "../services/role-transition";
// M1-3: the recipient's own stored role decides which ledger an admin payout is funded from.
import { EARNER_LEDGER_COPY, earnerLedgerMismatch } from "@shared/earner-ledger";
import { readEarnerLedger } from "../services/earner-ledger.service";
import {
  getAdminRole, getFullAdminUser, insertAccessAuditLog, recordAdminAudit, getAllUsersBasic, getUserCommissionOverrides,
  updateUserRole, assertUserRoleTransitionAllowed, getUserVerificationStatus, getUserCommissionOverride,
  setUserCommissionOverride, insertNotification, getAdminNotifications,
  getApprovedProviderForms, getProviderUserInfo, getProviderServicesForUser,
  getProviderUsersBulk, updateProviderServiceStatus, updateProviderServiceFeatured,
  updateProviderServiceAffinityTags, checkAndDeleteProviderService,
  resolveOrCreateItineraryPlanningCategory, createExpertServiceOfferingRow,
  getAllExpertServiceOfferings, updateExpertServiceOfferingRoles,
  validateDefaultCommissionBandInheritance, validateCommissionBand,
  getPayoutRecipientId, getPayoutAmount, getAdminUsersPaginated, getAdminUsersPage,
  getUserTripCount, getUserBookingSpend, getUserServiceBookings, getAdminTripsList, getAdminTrips, getAdminTripsPage,
  getAllServiceReviewsForAnalytics, getAllTripsForAnalytics, getAllTrips, getAllServiceReviews,
  getExpertsByCountryAnalytics, getProvidersByCountryAnalytics, getTripsByDestinationAnalytics,
  getExpertsByCountryDetailed, getExpertsByCity, getExpertStatusSummary, getExpertsByExperience,
  getProvidersByBusinessType, getProvidersByCountryDetailed, getProviderStatusSummary,
  getActiveServicesCount, getTopProvidersByBookings,
  getTourismDestinationDemand, getTourismBookingTrends, getTourismSourceMarkets,
  getUsersByMonth, getTourismSpendingPatterns, getTourismPartyComposition,
  getTourismSeasonality, getTourismEventTypes, getTourismSummaryMetrics,
  dbHealthPing, pingDb, adminSearchUsers, adminSearchTrips, adminSearchServices, getAdminGlobalCounts,
  getAnalyticsByCountry, getExpertAnalytics, getProviderAnalytics, getTourismAnalytics,
  adminGlobalSearch, getAdminSearchCounts,
  getServiceReviewsList, getAdminReviews, getReviewModerationLogs, getServiceReviewById, getReviewById,
  updateServiceReviewStatus, moderateReview, insertReviewModerationLog,
  getFeeBands, getFeeBand, checkActiveBand,
  getPlatformSettings, getPlatformSettingValue, upsertPlatformSetting,
  getServiceOfferingTypesList, getAllServiceOfferingTypes,
  createServiceOfferingTypeRow, updateServiceOfferingTypeRow, deleteServiceOfferingTypeRow,
  getExpertOfferingTypesList, createExpertOfferingTypeRow, updateExpertOfferingTypeRow, deleteExpertOfferingTypeRow,
  getLeadRoutingLogs, overrideLeadRouting, getRoutingQueueItems, getExpertRequest,
  // `confirmLeadAssignmentTx` is imported but has no caller in the tree (side finding, ledger
  // `2026-09-04-advisor-row-one-author`): the confirm handler below carries its own copy of the
  // same transaction. Both now go through the ONE advisor-row author; consolidating the two
  // transactions themselves is a separate lane.
  confirmLeadAssignmentTx, reassignExpertRequest, getExpertNameById, getExpertRequestRow,
  getLocalKnowledgeNuggetCounts,
  getTravelPulseCitiesForAutoIndex, getTravelPulseCitiesList,
  getAffiliateProductsForAutoIndex, getActiveAffiliateProducts,
  getContentRegistryForAutoIndex, getPublishedContentRegistry,
  getOptimizationFees, findOptimizationFee, updateOptimizationFee, createOptimizationFee,
  getEventPackages, createEventPackage, patchEventPackage, archiveEventPackage,
  getNeighborhoodsWithSummary, getNeighborhoodById, getNeighborhoodExperts,
  getNeighborhoodCoverageTargets, validateCategoryKey, getServiceCategoryByKey,
  upsertNeighborhoodCoverageTarget, deleteNeighborhoodCoverageTargetRow, deleteNeighborhoodCoverageTarget,
  getNeighborhoodCurrentLead, getExpertFormForNeighborhoodCheck, getExpertFormCityInfo,
  clearNeighborhoodLeadTx, swapNeighborhoodLeadTx,
  validateAdjacencyTargets, updateNeighborhoodAdjacencyTx,
  getUntaggedProviderServices, backfillProviderServiceNeighborhoods,
  getItineraryForTrip, getGeneratedItinerary, upsertTripAnalyticsEnhanced,
  getLocationSummary, getLocationSummaryData, getDestinationDemandReport, getProviderMarketReport,
  getGeographicInsightsReport, getConversionFunnelReport,
  getActivityDemandReport, getActivityTrendsReport, getDestinationBenchmarkReport,
  getUsersBasicByIds, getProviderServiceById, deleteProviderService,
  getRoleChangeAuditLogs,
  getAuditLogsForResource,
} from "../services/admin-query.service";
import { suppressExceptionForAdmin, undoSuppressionForAdmin } from "../services/reconciliation-suppression";
import {
  recordAdminDecisionAudit,
  featuredDecisionStatus,
  tagListDecisionStatus,
  LISTING_STATUS_ACTION,
  LISTING_FEATURED_ACTION,
  LISTING_AFFINITY_TAGS_ACTION,
  LISTING_DELETE_ACTION,
  MESSAGE_REPORT_DECISION_ACTION,
  MESSAGE_REPORT_CONTEXT_VIEWED_ACTION,
  PROVIDER_SERVICE_RESOURCE,
  MESSAGE_REPORT_RESOURCE,
  EMAIL_OUTBOX_RETRY_ACTION,
  OUT_OF_BAND_REFUND_CLEARED_ACTION,
  AUTO_CANCEL_CONFIG_ACTION,
  AUTO_CANCEL_RUN_ACTION,
  EMAIL_OUTBOX_RESOURCE,
  SERVICE_BOOKING_RESOURCE,
  AUTO_CANCEL_RESOURCE,
  SUPPORT_STATUS_ACTION,
  SUPPORT_ASSIGN_ACTION,
  SUPPORT_NOTE_ACTION,
  CONTACT_SUBMISSION_RESOURCE,
} from "../services/admin-decision-audit";
import { listNotRoutableExperts } from "../services/expert-routability";
import { adminRemindStripeConnect, reminderCooldownEndsAt } from "../services/stripe-connect-reminder.service";
import { listOwedEarners, markPaidBodySchema, markPayoutPaidExternally } from "../services/payout-admin.service";
import { ADMIN_PAYOUT_NOT_CREATED_MESSAGE, buildPayoutSetup } from "../services/payout-setup";
import { lockAdminCreateAllowed, lockStripeTransferDecision, readPayoutFacts } from "../services/payout-setup.service";
import { PAYOUT_EMAIL_VERIFICATION_BODY, payoutEmailVerificationDenial } from "../services/verified-email-action-gate";
import { SUPPORT_STATUSES, isSupportStatus, supportPatchBodySchema, SUPPORT_FIRST_RESPONSE_HOURS_SETTING, isValidSupportFirstResponseHoursSetting } from "@shared/support-intake";
import { applySupportPatch, isSupportAssignee, listSupportAssignees, listSupportSubmissions } from "../services/support-inbox.service";
import { bandLockedByCohort } from "../services/expert-rate-cohort.service";
import { expertCohortSettingRefusal } from "@shared/expert-rate-cohort";
import { parseAdminBookingListQuery } from "@shared/admin-booking-list";
// THE ONE AUTHOR of `trip_expert_advisors` (ledger `2026-09-04-advisor-row-one-author`,
// CLAUDE.md Locked Decision 32 CORRECTION, §18 rule 1). The lead-confirm handler below calls it;
// it never inserts the row itself.
import { upsertTripAdvisorRow } from "../services/booking-actions.service";
import {
  syncPlatformConciergeListingPrice,
  PLATFORM_CONCIERGE_PRICE_BAND_KEY,
  type PlatformConciergePriceSyncResult,
} from "../services/platform-concierge-price.service";
import { sanitizeInput } from "../utils/sanitize";
import { escHtml } from "../utils/email-escape";
import { resolveResendKey } from "../services/resend-key";
import { logger } from "../infrastructure/logger";
import { hasPaymentOnRecord, NO_PAYMENT_ON_RECORD } from "@shared/payment-on-record";
import { listAuditLogs, parseAuditLogQuery } from "../services/audit-log-query";

const router = Router();

/**
 * Test seam — populated only by unit tests to intercept the Resend call without
 * hitting the real API. Empty object in production; no behaviour change when unset.
 */
export const _adminTestEmailHooks: {
  resendSend?: (payload: Record<string, unknown>) => Promise<{
    data: { id?: string } | null;
    error: { message?: string } | null;
  }>;
  /** Override the Resend call timeout (ms). Defaults to 12 000 in production; set low in tests. */
  resendTimeoutMs?: number;
  /** #1426: intercept the delivery-status read (`emails.get`) in tests. */
  resendGet?: (id: string) => Promise<{
    data: { last_event?: string } | null;
    error: { message?: string } | null;
  }>;
} = {};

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

// serviceCategorySlugToFeeCategory is imported from services/commission (one definition, §18 rule 1).


const requireAdminLocal = async (req: any, res: any, next: any) => {
  if (!req.isAuthenticated()) return res.status(401).json({ message: "Authentication required" });
  // Use getFullAdminUser (SELECT *) so we can also check isSuspended — getAdminRole
  // only fetches { role } and would allow a suspended admin session through.
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });
  // Replicate the same suspension gate that isAuthenticated enforces.  Routes that
  // skip isAuthenticated and use only requireAdminLocal would otherwise let a
  // suspended admin's stale session reach handler logic.
  // #1434: the DELETED half of that same gate was missing here. `isAuthenticated`
  // refuses both, this refused only suspension, and the blanket `adminApiGuard`
  // refused neither — three gates, one question, three different answers. Thirteen
  // of this file's sixteen `requireAdminLocal` routes carry no `isAuthenticated` in
  // front of it, so for those this is the only place the check can happen.
  if (user.isDeleted) {
    req.logout(() => {});
    return res.status(403).json({ message: "This account has been deleted" });
  }
  if (user.isSuspended) {
    req.logout(() => {});
    return res.status(403).json({
      message: "Your account has been suspended. Please contact support.",
      reason: (user as any).suspensionReason ?? undefined,
    });
  }
  next();
};

const qaPasswordResetSchema = z.object({
  adminPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200).superRefine((value, ctx) => {
    if (isCommonPassword(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: COMMON_PASSWORD_ERROR });
    }
  }),
}).strict();

router.post("/api/admin/users/:id/qa-password-reset", isAuthenticated, requireAdminLocal, strictRateLimiter, async (req, res) => {
  const parsed = qaPasswordResetSchema.safeParse(req.body);
  if (!parsed.success || !req.params.id || req.params.id.length > 128) {
    const issues = parsed.success ? [] : parsed.error.errors;
    if (
      issues.length === 1
      && issues[0].path.length === 1
      && issues[0].path[0] === "newPassword"
      && issues[0].message === COMMON_PASSWORD_ERROR
    ) {
      return res.status(400).json({ message: COMMON_PASSWORD_ERROR });
    }
    return res.status(400).json({ message: "Check the password fields and try again." });
  }
  let result: Awaited<ReturnType<typeof resetQaPasswordAsAdmin>>;
  try {
    result = await resetQaPasswordAsAdmin({
      adminId: getUserId(req)!, targetId: req.params.id,
      adminPassword: parsed.data.adminPassword,
      hashedPassword: await hashPassword(parsed.data.newPassword),
    });
  } catch {
    // Never log request bodies, passwords, hashes, recipient addresses or raw database errors.
    console.error("[admin/qa-password-reset] decision=failed");
    // A lost COMMIT acknowledgement is indeterminate; do not promise that nothing committed.
    return res.status(500).json({ message: "Password reset could not be confirmed. Check the account before retrying." });
  }
  if (!result.ok) {
    return res.status(403).json({ message: "Reset not permitted. Check your password and the account's QA eligibility." });
  }
  // Existing best-effort producer, after commit. It retains all current send gates.
  // This endpoint does NOT claim atomic notice delivery or bypass a held/disabled type.
  try {
    await sendPasswordChangedEmail({
      toEmail: result.email, firstName: result.firstName, tokenHash: result.auditId,
    });
  } catch {
    console.error("[admin/qa-password-reset] decision=notice_unconfirmed");
  }
  return res.json({ message: "QA password reset. Existing sessions and reset links were revoked." });
});

router.post("/api/admin/gems/backfill-photos", isAuthenticated, requireAdminLocal, async (req, res) => {
  try {
    const { gemDiscoveryService } = await import("../services/gem-discovery.service");
    const result = await gemDiscoveryService.backfillGemPhotos();
    res.json({
      message: `Backfill complete: ${result.processed} gem(s) processed, ${result.updated} updated, ${result.failed} failed.`,
      ...result,
    });
  } catch (err: any) {
    console.error("Gem photo backfill failed:", err);
    res.status(500).json({ message: err?.message ?? "Gem photo backfill failed" });
  }
});

router.get("/api/admin/commission-test", isAuthenticated, async (req, res) => {
  const userId = getUserId(req)!;
  const user = await getFullAdminUser(userId);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    // Ruling 25 / migration 174: EXPERIENCE_CART rate resolves from fee_bands.
    const { requireExperienceCartRate } = await import("../services/commission");
    const experienceCartRate = await requireExperienceCartRate();
    res.json({
      expertNew:          calculateCommission(100, BookingType.EXPERT_SESSION,   { isNewExpert: true }),
      expertEstablished:  calculateCommission(100, BookingType.EXPERT_SESSION,   { isNewExpert: false }),
      providerTier1:      calculateCommission(100, BookingType.PROVIDER_BOOKING, { providerTier: 1 }),
      providerTier4:      calculateCommission(100, BookingType.PROVIDER_BOOKING, { providerTier: 4 }),
      experienceCart:     calculateCommission(100, BookingType.EXPERIENCE_CART,  { experienceCartRate }),
      creditPurchase:     calculateCommission(100, BookingType.CREDIT_PURCHASE),
    });
  } catch (err: any) {
    // Fail loud with the configuration message (e.g. missing experience_cart_checkout band).
    res.status(500).json({ message: err?.message || "Commission test failed" });
  }
});

router.get("/api/admin/stats", isAuthenticated, async (req, res) => {
    const userId = getUserId(req)!;
    const user = await getFullAdminUser(userId);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    
    try {
      // Get counts from database
      const allUsers = await getAllUsersBasic();
      const allBookings = await storage.getServiceBookings({});
      const pendingExperts = await storage.getLocalExpertForms("pending");
      const pendingProviders = await storage.getServiceProviderForms("pending");
      
      const totalUsers = allUsers.length;
      const totalBookings = allBookings.length;
      
      // Calculate revenue from completed bookings
      const completedBookings = allBookings.filter(b => b.status === "completed");
      const totalRevenue = completedBookings.reduce((sum, b) => sum + parseFloat(b.platformFee || "0"), 0);
      
      // This month's revenue
      const now = new Date();
      const thisMonth = now.getMonth();
      const thisYear = now.getFullYear();
      const monthlyRevenue = completedBookings
        .filter(b => {
          const date = b.createdAt ? new Date(b.createdAt) : null;
          return date && date.getMonth() === thisMonth && date.getFullYear() === thisYear;
        })
        .reduce((sum, b) => sum + parseFloat(b.platformFee || "0"), 0);
      
      // New users today
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const newUsersToday = allUsers.filter(u => {
        const created = u.createdAt ? new Date(u.createdAt) : null;
        return created && created >= today;
      }).length;
      
      res.json({
        totalUsers,
        totalBookings,
        totalRevenue,
        monthlyRevenue,
        newUsersToday,
        pendingExpertApplications: pendingExperts.length,
        pendingProviderApplications: pendingProviders.length,
      });
    } catch (err) {
      console.error("Admin stats error:", err);
      res.status(500).json({ message: "Failed to fetch stats" });
    }
  });


router.get("/api/admin/bookings", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      // PAY-1c: with `kind` (service | legacy | liteapi) this answers the /admin/bookings list — one
      // table, filtered by status and by creation day — through the same service the detail page
      // reads. Without `kind` the response is the original enriched service-bookings array, unchanged.
      if (req.query.kind !== undefined) {
        const parsed = parseAdminBookingListQuery(req.query as Record<string, unknown>);
        if (!parsed.ok) return res.status(400).json({ message: parsed.message });
        const { listAdminBookings, ADMIN_BOOKING_LIST_LIMIT } = await import("../services/admin-booking-detail.service");
        const rows = await listAdminBookings(parsed.filters);
        return res.json({ rows, limit: ADMIN_BOOKING_LIST_LIMIT, filters: parsed.filters });
      }
      const status = req.query.status as string | undefined;
      const allBookings = await storage.getServiceBookings(status ? { status } : {});
      const enrichedBookings = await Promise.all(allBookings.map(async (booking) => {
        const traveler = booking.travelerId ? await storage.getUser(booking.travelerId) : null;
        const provider = booking.providerId ? await storage.getUser(booking.providerId) : null;
        const service = booking.serviceId ? await storage.getProviderServiceById(booking.serviceId) : null;
        return {
          ...booking,
          traveler: traveler ? { id: traveler.id, firstName: traveler.firstName, lastName: traveler.lastName, email: traveler.email } : null,
          provider: provider ? { id: provider.id, firstName: provider.firstName, lastName: provider.lastName, email: provider.email } : null,
          service: service ? { id: service.id, serviceName: service.serviceName } : null,
        };
      }));
      res.json(enrichedBookings);
    } catch (err) {
      console.error("Admin bookings error:", err);
      res.status(500).json({ message: "Failed to fetch bookings" });
    }
  });


/**
 * GET /api/admin/bookings/stale-pending
 * Returns bookings stuck in pending_payment status for more than 24 hours.
 * These are bookings where the client never called confirm-payment AND no
 * Stripe webhook arrived (e.g. browser closed mid-payment).
 */
router.get("/api/admin/bookings/stale-pending", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        b.id,
        b.user_id,
        b.trip_id,
        b.title,
        b.status,
        b.total_amount,
        b.created_at,
        b.booking_date,
        u.email AS user_email,
        u.first_name AS user_first_name,
        u.last_name AS user_last_name
      FROM bookings b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.status = 'pending_payment'
        AND b.created_at < NOW() - INTERVAL '24 hours'
      ORDER BY b.created_at ASC
      LIMIT 100
    `);
    res.json({ bookings: result.rows, count: result.rows.length });
  } catch (err) {
    console.error("Stale pending bookings error:", err);
    res.status(500).json({ message: "Failed to fetch stale pending bookings" });
  }
});

/**
 * GET /api/admin/bookings/balance-overdue  (Lane 7, DECISIONS.md ruling 72)
 *
 * DETECTION for the deposit-partial-payment overdue case. A deposit-paid booking whose
 * `balance_due_at` cutoff has passed while `balance_paid` is still false. The v1 ruling builds
 * DETECTION only — no automatic cancel/refund sweep yet (deferred to v2, to run per the listing's
 * EXISTING cancellationPolicyType). By construction such a booking reads as `deposit_paid`, NEVER
 * `confirmed`, so it never looks fully paid and releases no earning (§13 — the gap is visible, not
 * silent). Rows with a NULL cutoff are honestly excluded (no date the platform can key on).
 */
router.get("/api/admin/bookings/balance-overdue", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        sb.id,
        sb.traveler_id,
        sb.service_id,
        sb.trip_id,
        sb.status,
        sb.total_amount,
        sb.deposit_amount,
        sb.balance_amount,
        sb.balance_due_at,
        sb.stripe_deposit_intent_id,
        sb.created_at,
        u.email AS traveler_email
      FROM service_bookings sb
      LEFT JOIN users u ON u.id = sb.traveler_id
      WHERE sb.status = 'deposit_paid'
        AND sb.balance_paid IS NOT TRUE
        AND sb.balance_due_at IS NOT NULL
        AND sb.balance_due_at < NOW()
      ORDER BY sb.balance_due_at ASC
      LIMIT 200
    `);
    res.json({ bookings: result.rows, count: result.rows.length });
  } catch (err) {
    console.error("Balance-overdue bookings error:", err);
    res.status(500).json({ message: "Failed to fetch balance-overdue bookings" });
  }
});

/**
 * GET /api/admin/bookings/stuck-pending
 * Returns service_bookings stuck in payment_pending status for more than 10 minutes.
 * These are bookings where Stripe was (or may have been) charged but the server
 * crashed before the PI ID was stamped or before the webhook arrived.
 * Ops should cross-check each against Stripe dashboard before manually reconciling.
 */
router.get("/api/admin/bookings/stuck-pending", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        sb.id,
        sb.traveler_id,
        sb.provider_id,
        sb.service_id,
        sb.status,
        sb.total_amount,
        sb.stripe_payment_intent_id,
        sb.idempotency_key,
        sb.created_at,
        u.email   AS traveler_email,
        u.first_name AS traveler_first_name,
        u.last_name  AS traveler_last_name,
        ps.service_name
      FROM service_bookings sb
      LEFT JOIN users  u  ON u.id  = sb.traveler_id
      LEFT JOIN provider_services ps ON ps.id = sb.service_id
      WHERE sb.status = 'payment_pending'
        AND sb.created_at < NOW() - INTERVAL '10 minutes'
      ORDER BY sb.created_at ASC
      LIMIT 200
    `);
    res.json({
      bookings: result.rows,
      count: result.rows.length,
      note: "These bookings may have been charged. Cross-check each stripe_payment_intent_id in the Stripe dashboard before manually reconciling.",
    });
  } catch (err) {
    console.error("Stuck pending bookings error:", err);
    res.status(500).json({ message: "Failed to fetch stuck pending bookings" });
  }
});

/**
 * GET /api/admin/bookings/reconciliation-exceptions
 *
 * The OPS SURFACE for the reconciliation-exception state (legacy-reconciliation lane,
 * tasks #212/#213). A payment signal — the Stripe webhook, or the client's confirm-payment
 * fallback — arrived for a booking that could NOT be promoted, canonically a LATE webhook for a
 * claim the TTL sweep already voided. Ruling 38 §15b: the void wins, the row is never
 * resurrected. But if that PaymentIntent genuinely succeeded, real money moved with no booking
 * behind it, so the exception is recorded on the row (`booking_details.reconciliationException`)
 * and surfaced here — ops-visible, never silent.
 *
 * EVERY ROW HERE NEEDS A HUMAN: check the paymentIntentId in the Stripe dashboard. Succeeded ⇒
 * refund it or re-create the booking manually. Not succeeded ⇒ nothing moved; the row can be
 * dismissed.
 */
router.get("/api/admin/bookings/reconciliation-exceptions", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
  // F6 (Leon, Nov 19 2026): `offset` pages the list; the 50-row cap is a PAGE SIZE, not a ceiling.
  const offset = Math.max(0, Math.min(10_000, Number.parseInt(String((req.query as any).offset ?? "0"), 10) || 0));
    const result = await db.execute(sql`
      SELECT
        sb.id,
        sb.traveler_id,
        sb.status,
        sb.total_amount,
        sb.stripe_payment_intent_id,
        sb.booking_details->'reconciliationException' AS exception,
        sb.created_at,
        sb.updated_at,
        u.email      AS traveler_email,
        u.first_name AS traveler_first_name,
        u.last_name  AS traveler_last_name,
        ps.service_name
      FROM service_bookings sb
      LEFT JOIN users u ON u.id = sb.traveler_id
      LEFT JOIN provider_services ps ON ps.id = sb.service_id
      WHERE sb.booking_details ? 'reconciliationException'
      ORDER BY sb.updated_at DESC
      LIMIT 50 OFFSET ${offset}
    `);
    // F6 (Leon, Nov 19 2026): the cap must never HIDE rows. The total comes from the same WHERE, and `offset` pages
    // through the rest, so 51 exceptions are 50 + a reachable 1, never 50 and silence.
    const totalRes = await db.execute(sql`
      SELECT COUNT(*)::int AS total FROM service_bookings WHERE booking_details ? 'reconciliationException'
    `);
    const total = Number((totalRes.rows ?? [])[0]?.total ?? 0);
    // F6 (#1823): the refund state is read from Stripe PER ROW at request time, over a page capped at 50 rows, so one
    // request costs at most fifty reads. It is never cached and never guessed from the local row.
    const { readPaymentRefundState } = await import("../services/checkout-claim.service");
    const withRefund = await Promise.all(
      result.rows.map(async (row: any) => {
        const refund = await readPaymentRefundState(String(row.stripe_payment_intent_id ?? ""));
        return { ...row, refundState: refund.state, refundMessage: refund.message };
      }),
    );
    // The two tables key their id differently (`bookings.id` is uuid, `service_bookings.id` is varchar), so the
    // UNION must agree on types: every column is cast to text (F6, after the handler answered 500 in CI).
    const late = await db.execute(sql`
      SELECT 'legacy'::text AS rail, b.id::text AS id, b.status::text AS status,
             b.metadata->'lateFailureIgnored' AS records, b.updated_at
      FROM bookings b
      WHERE b.metadata ? 'lateFailureIgnored'
      UNION ALL
      SELECT 'cart'::text AS rail, sb.id::text AS id, sb.status::text AS status,
             sb.booking_details->'lateFailureIgnored' AS records, sb.updated_at
      FROM service_bookings sb
      WHERE sb.booking_details ? 'lateFailureIgnored'
      ORDER BY updated_at DESC
      LIMIT 200
    `);

    res.json({
      bookings: withRefund,
      lateFailureIgnored: late.rows,
      count: withRefund.length,
      total,
      offset,
      truncated: offset + withRefund.length < total,
      note:
        "A payment signal arrived for a booking that could not be promoted (the row was NOT resurrected). " +
        "Each row carries the refund state read from Stripe for its payment.",
    });
  } catch (err) {
    console.error("Reconciliation exceptions error:", err);
    res.status(500).json({ message: "Failed to fetch reconciliation exceptions" });
  }
});

/**
 * #1288 (ledger `2026-09-24-out-of-band-refund-blocks-mint`): bookings stamped by a refund we did
 * not issue (a Stripe dashboard refund). They cannot complete or mint earnings until resolved:
 * refund or cancel the booking through its normal rail, or — for a goodwill partial refund whose
 * seller should still be paid — clear the stamp below with a note (decision-maker, Sep 24, 2026).
 */
router.get("/api/admin/bookings/out-of-band-refunds", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { listOutOfBandRefundBookings } = await import("../services/out-of-band-refund.service");
    const bookings = await listOutOfBandRefundBookings();
    res.json({ bookings, count: bookings.length });
  } catch (err: any) {
    console.error("Admin out-of-band refunds list error:", err);
    res.status(500).json({ message: "Failed to load bookings refunded outside the platform" });
  }
});

// The body is a `.strict()` pick of ONE required note (§19): it is recorded on the booking's clear
// history and in the audit log, and nothing money-related is read from it.
const outOfBandRefundClearBody = z.object({ note: z.string().trim().min(10).max(2000) }).strict();
router.post("/api/admin/bookings/:bookingId/out-of-band-refund/clear", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = outOfBandRefundClearBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      message: "Say why the seller should still be paid (note, at least 10 characters); nothing else is accepted.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  try {
    const { bookingId } = req.params;
    const { clearOutOfBandRefund } = await import("../services/out-of-band-refund.service");
    const outcome = await clearOutOfBandRefund({ bookingId, actorId: user.id, note: parsed.data.note });
    if (!outcome.cleared) {
      return res.status(404).json({ message: "No refund-outside-the-platform mark on this booking" });
    }
    // Ops gap 8: the mark's before → after, through gap 13's one helper. The booking's status is unchanged.
    const auditWarning = await recordAdminDecisionAudit({
      actorId: user.id,
      actorRole: user.role,
      action: OUT_OF_BAND_REFUND_CLEARED_ACTION,
      resourceType: SERVICE_BOOKING_RESOURCE,
      resourceId: bookingId,
      beforeStatus: "refunded_outside_platform",
      afterStatus: "cleared",
      metadata: {
        note: parsed.data.note,
        refundIds: outcome.refundIds,
        releasedEarnings: outcome.releasedEarnings,
        holdKeptForDispute: outcome.holdKeptForDispute,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ ...outcome, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    console.error("Admin out-of-band refund clear error:", err);
    res.status(500).json({ message: "Failed to clear the mark" });
  }
});

/**
 * LANE 4 — THE ADMIN EXCEPTION REFUND (decision-maker ruled Sep 27, 2026; ledger
 * `2026-09-27-admin-exception-refund`). A refund outside the cancellation policy, full or a partial
 * amount the admin names, with a required reason. It runs the ONE app refund path
 * (`admin-exception-refund.service.ts` → `refundServiceBookingWithLedger`), at most once per booking,
 * and refuses payment_pending, failed and disputed (and anything already refunded or never paid) by
 * name before anything moves. Under §2's blanket `/api/admin` guard as well as the in-handler check.
 *
 * §14: the admin's amount is a DECISION, not a price — bounded server-side by what the traveler was
 * charged (both shares server-derived), refused (never clamped) above it, and never the source of the
 * booking's own price or rate. The body is a `.strict()` allowlist (§19).
 */
router.get("/api/admin/bookings/:bookingId/exception-refund", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { quoteExceptionRefund } = await import("../services/admin-exception-refund.service");
    const quote = await quoteExceptionRefund(req.params.bookingId);
    if (quote.refusal === "not_found") return res.status(404).json({ message: quote.refusalMessage });
    res.json(quote);
  } catch (err: any) {
    console.error("Admin exception refund quote error:", err);
    res.status(500).json({ message: "Failed to load the booking's refund details" });
  }
});

const exceptionRefundBody = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("full"), reason: z.string().trim().min(10).max(2000) }).strict(),
  z
    .object({
      mode: z.literal("partial"),
      amountCents: z.number().int().positive(), // money-derive-ok: an admin's refund decision, capped server-side at the charge
      reason: z.string().trim().min(10).max(2000),
    })
    .strict(),
]);
router.post("/api/admin/bookings/:bookingId/exception-refund", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = exceptionRefundBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      message: "Choose full or partial (partial needs an amount in cents), and say why (reason, at least 10 characters).",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const { bookingId } = req.params;
  try {
    const { issueExceptionRefund } = await import("../services/admin-exception-refund.service");
    const request = parsed.data.mode === "full" ? { mode: "full" as const } : { mode: "partial" as const, amountCents: parsed.data.amountCents };
    const outcome = await issueExceptionRefund({ bookingId, adminId: user.id, reason: parsed.data.reason, request });
    if (!outcome.ok) {
      if (outcome.refusal === "not_found") return res.status(404).json({ message: outcome.message });
      const status = outcome.refusal === "invalid_amount" ? 400 : 409;
      return res.status(status).json({ refused: outcome.refusal, message: outcome.message, ...(outcome.body ? { detail: outcome.body } : {}) });
    }
    const auditWarning = outcome.alreadyRefunded
      ? undefined
      : await recordAdminAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "exception_refund_issued",
          resourceType: "service_booking",
          resourceId: bookingId,
          metadata: {
            reason: parsed.data.reason,
            mode: parsed.data.mode,
            refundId: outcome.refundId,
            refundedCents: outcome.refundedCents,
            bookingRefundCents: outcome.bookingRefundCents,
            feeRefundCents: outcome.feeRefundCents,
            reversedEarnings: outcome.reversedEarnings,
            skippedPaidOut: outcome.skippedPaidOut,
          },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
    res.json({ ...outcome, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    if (err?.name === "ServiceBookingRefundRefusedError") {
      return res.status(409).json({ refused: err.bookingStatus, message: err.message });
    }
    if (err?.name === "LostChargebackRefundBlockedError") {
      const { lostChargebackRefusalBody } = await import("../services/lost-chargeback-guard.service");
      return res.status(409).json({ refused: "lost_chargeback", ...lostChargebackRefusalBody(err.result) });
    }
    console.error("Admin exception refund error:", err);
    res.status(500).json({ message: "The refund failed. Nothing was recorded as refunded; it can be retried." });
  }
});

/**
 * PR #1066 (decision-maker, Sep 24, 2026): the LEDGER-ONLY way to close a lost chargeback. The bank
 * already returned the money, so this sends nothing: it reverses the platform revenue in the share the
 * bank took back, reverses the seller's in-escrow earnings when that share is the whole payment, and
 * records who did it and why. The refund actions refuse a lost chargeback's money; this is the path
 * they point to. `.strict()` body of ONE required note (§19); one 404 for a booking that has no lost
 * chargeback on record (Locked Decision 40's posture).
 */
const lostChargebackReconcileBody = z.object({ note: z.string().trim().min(10).max(2000) }).strict();
router.post("/api/admin/bookings/:bookingId/lost-chargeback/reconcile", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = lostChargebackReconcileBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      message: "Say how this lost chargeback was resolved (note, at least 10 characters); nothing else is accepted.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  try {
    const { bookingId } = req.params;
    const { reconcileLostChargeback } = await import("../services/lost-chargeback-guard.service");
    const outcome = await reconcileLostChargeback({ bookingId, actorId: user.id, note: parsed.data.note });
    if (!outcome.reconciled) {
      if (outcome.reason === "not_found") {
        return res.status(404).json({ message: "No lost chargeback on record for this booking" });
      }
      return res.status(409).json({ message: outcome.message, reason: outcome.reason });
    }
    const auditWarning = outcome.alreadyReconciled
      ? undefined
      : await recordAdminAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "lost_chargeback_reconciled",
          resourceType: "service_booking",
          resourceId: bookingId,
          metadata: {
            note: parsed.data.note,
            fraction: outcome.fraction,
            reversedEarnings: outcome.reversedEarnings,
            skippedPaidOut: outcome.skippedPaidOut,
            earningsLeftOnHold: outcome.earningsLeftOnHold,
            reversedRevenueRows: outcome.reversedRevenueRows,
            ledgerOnly: true,
          },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
    res.json({
      ...outcome,
      ...(outcome.skippedPaidOut > 0
        ? { note: `${outcome.skippedPaidOut} earning(s) were already paid out and were NOT reversed — reconcile those with the seller manually.` }
        : {}),
      ...(auditWarning ? { auditWarning } : {}),
    });
  } catch (err: any) {
    console.error("Admin lost chargeback reconcile error:", err);
    res.status(500).json({ message: "Failed to reconcile the lost chargeback" });
  }
});

// ── PAY-1 §4 (ledger `2026-10-15-pay1-payment-checks`) ─────────────────────────────────────────
// ONE admin read of a booking across service_bookings, the legacy bookings table and liteapi_bookings,
// and the ONLY path out of `needs_review`. The kind is in the path (`service|legacy|liteapi`) so it
// can never be confused with the `:bookingId/<action>` routes above. Every read and every resolve is
// written to the access audit log.
// The paths are literals (not a shared constant) so the mutation-auth inventory can read them.
router.get("/api/admin/bookings/:kind(service|legacy|liteapi)/:id", isAuthenticated, requireStaff("booking_detail_read"), async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { loadAdminBookingDetail } = await import("../services/admin-booking-detail.service");
    const kind = req.params.kind as "service" | "legacy" | "liteapi";
    const detail = await loadAdminBookingDetail(kind, req.params.id);
    if (!detail) return res.status(404).json({ message: "No such booking." });
    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "booking_detail_viewed",
      resourceType: `${kind}_booking`,
      resourceId: req.params.id,
      targetUserId: detail.traveler.id ?? undefined,
      metadata: { kind },
    } as any);
    res.json({ ...detail, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err) {
    console.error("Admin booking detail error:", err);
    res.status(500).json({ message: "Failed to load the booking" });
  }
});

const resolveNeedsReviewBody = z
  .object({
    outcome: z.enum(["confirmed", "cancelled"]),
    reason: z.string().trim().min(1).max(500),
    // An admin-entered PaymentIntent id, recorded only where the row carries none (or this one).
    paymentIntentId: z.string().trim().regex(/^pi_[A-Za-z0-9]+$/).optional(),
  })
  .strict();

router.post("/api/admin/bookings/:kind(service|legacy|liteapi)/:id/resolve", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = resolveNeedsReviewBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(zodErrorBody(parsed.error));
  try {
    const { resolveNeedsReviewBooking } = await import("../services/admin-booking-detail.service");
    const kind = req.params.kind as "service" | "legacy" | "liteapi";
    const result = await resolveNeedsReviewBooking(kind, req.params.id, parsed.data.outcome, parsed.data.paymentIntentId ?? null);
    if (!result.ok) return res.status(result.httpStatus).json({ message: result.message, reason: result.reason, ...("field" in result && result.field ? { field: result.field } : {}) });
    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "booking_needs_review_resolved",
      resourceType: `${kind}_booking`,
      resourceId: req.params.id,
      metadata: {
        kind,
        outcome: result.status,
        reason: parsed.data.reason,
        paymentIntentId: result.paymentIntentId,
        paymentIntentSuppliedByAdmin: !!parsed.data.paymentIntentId,
      },
    } as any);
    res.json({ status: result.status, paymentIntentId: result.paymentIntentId, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err) {
    console.error("Admin needs_review resolve error:", err);
    res.status(500).json({ message: "Failed to resolve the booking" });
  }
});

/**
 * GET /api/admin/webhooks/unprocessed
 * Returns platform_webhook_consumers claims that no consumer completed and nobody has claimed for
 * over an hour (PAY-1 §3): failed (error set) or abandoned mid-flight.
 */
router.get("/api/admin/webhooks/unprocessed", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    // PAY-1 §3 (ledger `2026-10-15-pay1-payment-checks`): read the per-consumer claims, not
    // webhook_events.processed — the platform rail never wrote that flag, so every platform event read
    // as stuck. A claim is stuck when nobody completed it and nobody has claimed it for over an hour
    // (created_at is the last-claim time on this table).
    const result = await db.execute(sql`
      SELECT
        stripe_event_id,
        consumer,
        event_type,
        completed_at,
        error,
        created_at
      FROM platform_webhook_consumers
      WHERE completed_at IS NULL
        AND created_at < NOW() - INTERVAL '1 hour'
      ORDER BY created_at ASC
      LIMIT 200
    `);
    res.json({
      events: result.rows,
      count: result.rows.length,
      note: "Events with error set failed during processing and need manual review. Events without error may be stuck mid-flight.",
    });
  } catch (err) {
    console.error("Unprocessed webhooks error:", err);
    res.status(500).json({ message: "Failed to fetch unprocessed webhook events" });
  }
});

/**
 * POST /api/admin/webhook-events/:stripeEventId/replay
 * Row 98 (ledger `2026-10-30-row98-webhook-dedupe-replay`): re-run ONE failed Stripe event for one consumer, through
 * the same claim the delivery used. Only a FAILED claim (`error` set, `completed_at` NULL) replays; a processed
 * event is refused `replay_already_completed`, a claim with no error `replay_not_failed`, an unknown one
 * `replay_not_found`. The event is the stored payload; nothing is taken from the body but the consumer.
 */
const webhookReplayBodySchema = z.object({ consumer: z.enum(["platform", "connect"]) }).strict();
router.post("/api/admin/webhook-events/:stripeEventId/replay", requireAdminLocal, async (req, res) => {
  const parsed = webhookReplayBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ reason: "replay_invalid_body" });
  const consumer = parsed.data.consumer;
  const eventId = String(req.params.stripeEventId);
  try {
    const found = await db.execute(sql`
      SELECT raw_payload, completed_at, error FROM platform_webhook_consumers
      WHERE stripe_event_id = ${eventId} AND consumer = ${consumer}
    `);
    const row = found.rows[0] as { raw_payload: any; completed_at: unknown; error: string | null } | undefined;
    if (!row) return res.status(404).json({ reason: "replay_not_found" });
    if (row.completed_at) return res.status(409).json({ reason: "replay_already_completed" });
    if (!row.error) return res.status(409).json({ reason: "replay_not_failed" });
    const event = row.raw_payload;
    if (!event || event.id !== eventId) return res.status(409).json({ reason: "replay_payload_missing" });
    console.info(`[admin/webhooks/replay] ${eventId} (${consumer}) replayed by ${getUserId(req)}`);
    if (consumer === "connect") {
      const { processStripeWebhookEvent } = await import("./webhooks.routes");
      await processStripeWebhookEvent(event);
    } else {
      const { stripePaymentService } = await import("../services/stripe-payment.service");
      await stripePaymentService.handleWebhook(event);
    }
    return res.json({ replayed: true, stripeEventId: eventId, consumer });
  } catch (err: any) {
    console.error("[admin/webhooks/replay] replay failed:", err?.message);
    return res.status(500).json({ reason: "replay_failed" });
  }
});

/**
 * GET /api/admin/disputes
 * Returns all SERVICE bookings with status="disputed", most recent first — the queue the
 * POST /api/admin/disputes/:bookingId/reject action operates on.
 *
 * Reads `service_bookings` (NOT the legacy `bookings` table): the escrow dispute flow
 * (POST /api/bookings/:id/dispute) marks service_bookings.status='disputed' and links the disputed
 * earnings via provider_earnings.source_id / expert_earnings.reference_id. The old query read the
 * legacy `bookings` table, so escrow disputes never appeared here and admins had no way to see the
 * queue they were meant to resolve. The dispute reason is surfaced from booking_metadata (where the
 * dispute endpoint persists it, since service_bookings has no dispute_reason column).
 *
 * D-27: this queue is ALSO where an unanswered artifact acceptance window lands
 * (`awaiting_acceptance -> disputed`, `booking_metadata.systemDisputeReason =
 * 'acceptance_window_elapsed'`). It is the EXISTING queue by ruling — never a second one and never
 * a new `admin_review` status — and the two reasons are surfaced as SEPARATE fields so
 * "window elapsed, no one answered" renders distinctly from a traveler-raised dispute (brief §6).
 *
 * WHY TWO FIELDS AND NOT ONE. `dispute_reason` holds a TRAVELER'S OWN WORDS. The escalation's
 * reason is nobody's words — it is the platform recording that a window closed unanswered — so
 * writing it into the same field would attribute a claim to a traveler who never made one (§13).
 * A surface reading only `dispute_reason` would render an escalation as a dispute with no reason
 * at all; reading only the system field would lose the traveler's. They are told apart by which
 * one is set. Reader-side exposure only: this lane ships no UI.
 */
router.get("/api/admin/disputes", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        sb.id,
        sb.status,
        sb.booking_metadata->>'disputeReason' AS dispute_reason,
        -- D-27: the SYSTEM reason, a DIFFERENT fact from the line above (see this route doc).
        sb.booking_metadata->>'systemDisputeReason' AS system_dispute_reason,
        -- D-38: the two instants the queue DERIVES the dispute's stage from (see below).
        sb.completion_declared_at,
        sb.completed_at,
        sb.stripe_payment_intent_id,
        sb.total_amount,
        sb.traveler_id AS user_id,
        sb.provider_id,
        sb.service_id,
        ps.service_name AS title,
        sb.created_at,
        sb.updated_at
      FROM service_bookings sb
      LEFT JOIN provider_services ps ON ps.id = sb.service_id
      WHERE sb.status = 'disputed'
      ORDER BY sb.updated_at DESC NULLS LAST
      LIMIT 200
    `);
    // D-38 (ledger `2026-09-15-d36-d39-completion-declared`): a dispute raised inside the seller's
    // declared window is the SAME `disputed` row as a post-completion one — same status, same
    // reason field, this same queue — and the queue tells them apart by DERIVATION
    // (`disputeStageFor`: `completed_at` set ⇒ post_completion; else `completion_declared_at` set ⇒
    // declared_window; else pre_completion), never by a second status the predicate above could not
    // see. The distinction is load-bearing for the admin: in `declared_window` NOTHING has minted,
    // so `setBookingEarningsDispute` held zero rows and a reject re-completes AND mints.
    const { disputeStageFor } = await import("@shared/declared-completion-window");
    const disputes = (result.rows as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      dispute_stage: disputeStageFor({
        completionDeclaredAt: row.completion_declared_at as string | null,
        completedAt: row.completed_at as string | null,
      }),
    }));
    res.json({
      disputes,
      count: disputes.length,
      note: "Do NOT refund or claw back expert payouts without manual Stripe dashboard confirmation.",
    });
  } catch (err: any) {
    console.error("Admin disputes error:", err);
    res.status(500).json({ message: "Failed to fetch disputed bookings" });
  }
});

// Concierge request queue — the follow-up surface for the concierge tiers.
// The concierge entry (client/src/pages/concierge) captures a durable concierge_requests
// row when a traveler picks a tier; the Full ("done-for-you") tier tells the traveler
// "we'll follow up with a personalized quote". This read-only queue is what makes that
// promise real. Lane C / C2: the Platform tier ('ai') is a ruled HYBRID (AI starts,
// a human steps in), so its requests are staff work too — `?tier=` selects the view
// (human [default: expert+full, unchanged muscle-memory] | ai | expert | full | all)
// via resolveConciergeTierView; ONE query, tier list as a parameter — never a forked
// route. Read-only over the existing table; no schema change.
// (Full white-glove fulfillment/messaging is filed as a separate build.)
router.get("/api/admin/concierge-requests", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const tierList = resolveConciergeTierView(req.query.tier);
    // Join the coordination engagement a Full-tier request spun up (Phase 1a wires it via
    // user_request->>'conciergeRequestId'), plus the currently-assigned coordinator, so the admin
    // queue can assign/see the coordinator + fee status inline (Phase 1c).
    const result = await db.execute(sql`
      SELECT
        cr.id,
        cr.intent,
        cr.event_type,
        cr.chosen_tier,
        cr.status,
        cr.created_at,
        u.email       AS user_email,
        u.first_name  AS user_first_name,
        u.last_name   AS user_last_name,
        cs.id                          AS coordination_id,
        cs.status                      AS coordination_status,
        cs.fee_payment_status          AS fee_payment_status,
        cs.revenue_reversal_missing    AS revenue_reversal_missing,
        cs.revenue_reversal_reviewed_at AS revenue_reversal_reviewed_at,
        cs.assigned_expert_id          AS assigned_expert_id,
        ce.first_name          AS coordinator_first_name,
        ce.last_name           AS coordinator_last_name,
        ce.email               AS coordinator_email
      FROM concierge_requests cr
      LEFT JOIN users u ON u.id = cr.user_id
      LEFT JOIN coordination_states cs ON cs.user_request->>'conciergeRequestId' = cr.id::text
      LEFT JOIN users ce ON ce.id = cs.assigned_expert_id
      WHERE cr.chosen_tier = ANY(${pgTextArray([...tierList])}::text[])
      ORDER BY cr.created_at DESC NULLS LAST
      LIMIT 200
    `);
    res.json({ requests: result.rows, count: result.rows.length });
  } catch (err: any) {
    console.error("Admin concierge-requests error:", err);
    res.status(500).json({ message: "Failed to fetch concierge requests" });
  }
});

// GET /api/admin/business-funnel — Build 1 (activation) funnel report. Every count is a pure
// read aggregation over EXISTING tables (§13: nothing tracked separately, nothing to drift):
// applications → approved → earner accounts → handle claimed → first offering → approved
// offering → payouts connected → first booking. Role lists mirror shared/roles.ts.
router.get("/api/admin/business-funnel", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM local_expert_forms)                                   AS expert_applications,
        (SELECT count(*)::int FROM local_expert_forms WHERE status = 'approved')         AS expert_approved,
        (SELECT count(*)::int FROM service_provider_forms)                               AS provider_applications,
        (SELECT count(*)::int FROM service_provider_forms WHERE status = 'approved')     AS provider_approved,
        (SELECT count(*)::int FROM users
           WHERE role IN ('expert','local_expert','travel_expert','event_planner','service_provider')
             AND (is_deleted IS NULL OR is_deleted = false))                             AS earners,
        (SELECT count(*)::int FROM users
           WHERE role IN ('expert','local_expert','travel_expert','event_planner','service_provider')
             AND (is_deleted IS NULL OR is_deleted = false)
             AND handle IS NOT NULL)                                                     AS with_handle,
        (SELECT count(*)::int FROM users
           WHERE role IN ('expert','local_expert','travel_expert','event_planner','service_provider')
             AND (is_deleted IS NULL OR is_deleted = false)
             AND stripe_account_status = 'active')                                       AS payouts_connected,
        (SELECT count(DISTINCT owner)::int FROM (
             SELECT user_id AS owner FROM provider_services
             UNION SELECT expert_id FROM expert_templates
             UNION SELECT author_id FROM ready_made_trips) o)                            AS with_offering,
        (SELECT count(DISTINCT owner)::int FROM (
             SELECT user_id AS owner FROM provider_services WHERE approval_status = 'approved'
             UNION SELECT expert_id FROM expert_templates WHERE approval_status = 'approved'
             UNION SELECT author_id FROM ready_made_trips WHERE status = 'approved') o)  AS with_approved_offering,
        (SELECT count(DISTINCT provider_id)::int FROM service_bookings
           WHERE provider_id IS NOT NULL)                                                AS with_booking
    `);
    res.json(result.rows[0] ?? {});
  } catch (err: any) {
    console.error("Admin business-funnel error:", err);
    res.status(500).json({ message: "Failed to compute business funnel" });
  }
});

// GET /api/admin/coordinators — eligible expert coordinators for the assign-coordinator picker.
// Any expert-family role (shared/roles.ts), excluding deleted/suspended. The original list
// omitted event_planner — the single most relevant coordinator role for event coordination.
router.get("/api/admin/coordinators", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT id, first_name, last_name, email, role
      FROM users
      WHERE role IN ('expert', 'local_expert', 'travel_expert', 'event_planner')
        AND (is_suspended IS NULL OR is_suspended = false)
        AND (is_deleted IS NULL OR is_deleted = false)
      ORDER BY first_name NULLS LAST, last_name NULLS LAST
      LIMIT 500
    `);
    res.json({ coordinators: result.rows });
  } catch (err: any) {
    console.error("Admin coordinators error:", err);
    res.status(500).json({ message: "Failed to fetch coordinators" });
  }
});

// POST /api/admin/coordination-states/:id/assign-coordinator — assign (or reassign) an expert
// coordinator to a coordination engagement. Sets assigned_expert_id; the expert coordinator
// workspace reads engagements by that field. Validates the target is a real expert-type user.
router.post("/api/admin/coordination-states/:id/assign-coordinator", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { expertId } = z.object({ expertId: z.string().min(1) }).parse(req.body);

    const [expert] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, expertId))
      .limit(1);
    if (!expert || !["expert", "local_expert", "travel_expert"].includes(expert.role as string)) {
      return res.status(400).json({ message: "Target user is not an eligible expert coordinator" });
    }

    const [updated] = await db
      .update(coordinationStates)
      .set({ assignedExpertId: expertId, updatedAt: new Date() })
      .where(eq(coordinationStates.id, req.params.id))
      .returning({
        id: coordinationStates.id,
        assignedExpertId: coordinationStates.assignedExpertId,
        tripId: coordinationStates.tripId,
        experienceType: coordinationStates.experienceType,
        destination: coordinationStates.destination,
      });
    if (!updated) {
      return res.status(404).json({ message: "Coordination engagement not found" });
    }

    // Phase 3 batch 2: the notice below sends the coordinator to the plan's workspace, but the
    // assignment wrote no advisor row, so that workspace refused them (403) — a dead end. The
    // coordinator is given `assigned` standing on the plan through the ONE advisor-row author
    // (Locked Decision 32; a conflict never downgrades). No plan on the engagement ⇒ nothing to
    // grant; the notice then points at the Inbox, as before.
    if (updated.tripId) {
      try {
        await upsertTripAdvisorRow({
          tripId: updated.tripId,
          localExpertId: expertId,
          status: "assigned",
          message: "Assigned as event coordinator by the Traveloure team",
        });
      } catch (grantErr) {
        console.error("Admin assign-coordinator advisor grant failed (non-fatal):", grantErr);
      }
    }

    // F5 (workstation-flows audit): the assignment previously happened in silence — the expert
    // found out only if they visited Assigned Trips. Best-effort notification, never fails the assign.
    // Honours the expert's own "Booking Request" in-app toggle (board #1230) — the same key and
    // channel as the trip-assignment notice.
    try {
      const { isNotificationChannelEnabled } = await import("../services/notification-preferences.service");
      if (await isNotificationChannelEnabled(expertId, "bookingRequest", "push"))
      await db.insert(notifications).values({
        userId: expertId,
        type: "booking_request",
        title: "New event coordination assignment",
        message: `You've been assigned to coordinate a ${updated.experienceType} in ${updated.destination ?? "TBC"}. Find it under Coordination engagements in your Inbox.`,
        relatedId: updated.id,
        relatedType: "coordination_state",
        data: {
          ...(updated.tripId ? { tripId: updated.tripId } : {}),
          // C5: /expert/assigned-trips retired — coordination engagements live on Inbox's Queue.
          workspacePath: updated.tripId ? `/expert/workspace/${updated.tripId}` : "/expert/inbox",
        },
      } as any);
    } catch (notifyErr) {
      console.error("Admin assign-coordinator notify failed (non-fatal):", notifyErr);
    }

    res.json({ success: true, coordinationId: updated.id, assignedExpertId: updated.assignedExpertId });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ message: "Validation error", errors: err.errors });
    }
    console.error("Admin assign-coordinator error:", err);
    res.status(500).json({ message: "Failed to assign coordinator" });
  }
});

// POST /api/admin/coordination-states/:id/review-ledger-gap — #877: acknowledge a coordination
// "revenue_reversal_missing" ledger-gap warning (migration 128) so it stops rendering as an open
// warning in the admin concierge panel forever. Additive-only (migration 169): stamps
// revenue_reversal_reviewed_at/_by; NEVER touches revenue_reversal_missing itself or any other
// ledger data — the underlying gap flag and its history are never deleted, only annotated as
// reviewed. Idempotent: re-marking an already-reviewed gap just re-stamps the timestamp/reviewer,
// no error, no duplicate side effect (there is nothing else to duplicate).
router.post("/api/admin/coordination-states/:id/review-ledger-gap", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [updated] = await db
      .update(coordinationStates)
      .set({ revenueReversalReviewedAt: new Date(), revenueReversalReviewedBy: user.id })
      .where(eq(coordinationStates.id, req.params.id))
      .returning({
        id: coordinationStates.id,
        revenueReversalMissing: coordinationStates.revenueReversalMissing,
        revenueReversalReviewedAt: coordinationStates.revenueReversalReviewedAt,
      });
    if (!updated) {
      return res.status(404).json({ message: "Coordination engagement not found" });
    }
    res.json({ success: true, ...updated });
  } catch (err: any) {
    console.error("Admin review-ledger-gap error:", err);
    res.status(500).json({ message: "Failed to mark ledger gap reviewed" });
  }
});

// ─── Ready-Made store-listing approvals (task #158; the §10 shared-queue pattern, NOT a fork) ───
// Same lifecycle vocabulary as expert_templates/provider_services: submitted → approved|rejected,
// reject-reason required, §15 atomic conditional transitions. Approval is the gate the author
// cannot self-satisfy (D1a) — the submit endpoint can only ever reach 'submitted'.

async function requireReadyMadeAdmin(req: any, res: any) {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    res.status(403).json({ message: "Admin access required" });
    return null;
  }
  return user;
}

// GET /api/admin/ready-made/min-quality-score: the minimum quality score a ready-made needs to be submitted.
router.get("/api/admin/ready-made/min-quality-score", isAuthenticated, async (req, res) => {
  if (!(await requireReadyMadeAdmin(req, res))) return;
  res.json({ minimumScore: await getReadyMadeMinQualityScore() });
});

// PUT /api/admin/ready-made/min-quality-score: a whole number from 0 to 100, stored in platform_settings. Anything
// else is refused and nothing is written.
router.put("/api/admin/ready-made/min-quality-score", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const body = req.body ?? {};
    const minimumScore = Object.keys(body).length === 1 ? admitMinQualityScore(body.minimumScore) : null;
    if (minimumScore === null) return res.status(400).json({ message: REVIEW_COPY.minScoreRefusal });
    await upsertPlatformSetting(READY_MADE_MIN_QUALITY_SCORE_SETTING, String(minimumScore), user.id);
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_min_quality_score",
      resourceType: "platform_setting", resourceId: READY_MADE_MIN_QUALITY_SCORE_SETTING,
      metadata: { minimumScore }, ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    res.json({ minimumScore });
  } catch (err: any) {
    console.error("Admin ready-made minimum score error:", err);
    res.status(500).json({ message: "Failed to save the minimum score" });
  }
});

// GET /api/admin/ready-made/:id/review: one listing as the reviewer reads it. The checklist and the score are the
// SAME evaluation the author sees and the same gate Approve runs (`readyMadeGate`). For an edit to a live listing
// the evaluation is of the author's draft: the live row with the held changes on top, over the author's build.
router.get("/api/admin/ready-made/:id/review", isAuthenticated, async (req, res) => {
  if (!(await requireReadyMadeAdmin(req, res))) return;
  try {
    const [row] = await db.select().from(readyMadeTrips).where(eq(readyMadeTrips.id, req.params.id)).limit(1);
    if (!row) return res.status(404).json({ message: "Listing not found" });
    const isAfterCheck = row.status === "approved" && row.editReviewStatus === "after_check";
    const isLiveEdit = (row.status === "approved" && row.editReviewStatus === "pending") || isAfterCheck;
    if (row.status !== "submitted" && !isLiveEdit) return res.status(409).json({ message: "Listing is not awaiting review" });
    const draft = authorDraftView(row as Record<string, any>);
    const [gate, [author], reviewLevel] = await Promise.all([
      readyMadeGate(draft as any),
      db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, row.authorId)).limit(1),
      loadReviewLevel(row.authorId),
    ]);
    res.json({
      id: row.id,
      isLiveEdit,
      title: draft.title, market: draft.market, durationDays: draft.durationDays, priceCents: draft.priceCents,
      pricingMode: draft.pricingMode, heroImageUrl: draft.heroImageUrl, transportState: draft.transportState,
      goodToKnow: draft.goodToKnow ?? null, petsWelcome: draft.petsWelcome ?? null,
      sourceTripId: row.sourceTripId,
      authorName: [author?.firstName, author?.lastName].filter(Boolean).join(" ") || null,
      submittedAt: isLiveEdit ? row.editSubmittedAt : row.submittedAt,
      changes: isLiveEdit ? pendingChangeLabels(row.pendingChanges, true) : [],
      missing: gate.missing,
      standard: gate.standard,
      reviewNotes: row.reviewNotes ?? "",
      isAfterCheck,
      reviewLevel,
      pausedAt: row.pausedAt ?? null,
      pausedReason: row.pausedReason ?? null,
    });
  } catch (err: any) {
    console.error("Admin ready-made review error:", err);
    res.status(500).json({ message: "Failed to load the review" });
  }
});

// PUT /api/admin/ready-made/:id/review-notes: the reviewer's own notes. Internal: no author read returns them.
router.put("/api/admin/ready-made/:id/review-notes", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const notes = req.body?.reviewNotes;
    if (typeof notes !== "string" || notes.length > REVIEW_NOTES_MAX_CHARS) return res.status(400).json({ message: "Invalid notes" });
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ reviewNotes: notes.trim() || null } as any)
      .where(eq(readyMadeTrips.id, req.params.id))
      .returning({ id: readyMadeTrips.id, reviewNotes: readyMadeTrips.reviewNotes });
    if (!updated) return res.status(404).json({ message: "Listing not found" });
    res.json({ reviewNotes: updated.reviewNotes ?? "" });
  } catch (err: any) {
    console.error("Admin ready-made review notes error:", err);
    res.status(500).json({ message: "Failed to save the notes" });
  }
});

// POST /api/admin/ready-made/:id/edit/approve: put an edit to a live listing on sale. The gate is the same one a
// first approval runs, on the author's draft; a block or a score under the minimum refuses it and the approved
// version stays on sale. The held fields, the new frozen copy and the cleared edit state land in ONE conditional
// statement, so buyers see the old version or the new one and never a mix. An edit saved after the reviewer read
// it (a later `edit_submitted_at`) matches nothing and is not promoted unseen.
router.post("/api/admin/ready-made/:id/edit/approve", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const [row] = await db.select().from(readyMadeTrips).where(eq(readyMadeTrips.id, req.params.id)).limit(1);
    if (!row) return res.status(404).json({ message: "Listing not found" });
    if (row.status !== "approved" || row.editReviewStatus !== "pending") {
      return res.status(409).json({ message: "No edit is awaiting review" });
    }
    const draft = authorDraftView(row as Record<string, any>);
    const { missing } = await readyMadeGate(draft as any);
    if (missing.length > 0) return res.status(400).json({ message: "Not ready to approve", missing });

    const dayText = await db
      .select({ title: itineraryItems.title, description: itineraryItems.description, expertNote: itineraryItems.expertNote })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, row.sourceTripId));
    const screen = readyMadeApprovalScreen({ listing: draft as any, dayText, body: req.body });
    if (!screen.ok) return res.status(422).json(screen.refusal);

    // ONE promotion (`promoteLiveEdit`): the held fields, the new frozen copy and the cleared edit state in one
    // conditional statement. Our approval also clears a monthly-check warning and puts a paused listing back on sale.
    const updated = await promoteLiveEdit(row, { reviewedBy: user.id, afterCheck: false, clearPause: true });
    if (!updated) {
      return res.status(409).json({ message: "This edit changed while you were reviewing it. Reload and review it again." });
    }
    // The copy that was on sale is kept: a purchase paid a moment ago may still be copying from it.
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_edit_approve",
      resourceType: "ready_made_trip", resourceId: row.id,
      metadata: { changes: pendingChangeLabels(row.pendingChanges, true), previousLiveTripId: row.liveTripId ?? null, liveTripId: updated.liveTripId, wasPaused: !!row.pausedAt },
      ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    void import("../services/ready-made-share-data.service")
      .then((m) => m.warmReadyMadeShareImages(row.id))
      .catch((e) => console.error("[rmt-share] warm on edit approve failed:", e?.message ?? e));
    res.json({ success: true, listing: updated });
  } catch (err: any) {
    console.error("Admin ready-made edit approve error:", err);
    res.status(500).json({ message: "Failed to approve the edit" });
  }
});

// POST /api/admin/ready-made/:id/edit/send-back: return an edit to the author with a message. The listing stays
// approved and on sale as it was; only the edit's own state moves (pending to rejected).
router.post("/api/admin/ready-made/:id/edit/send-back", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const message = String(req.body?.reason ?? "").trim();
    if (!message) return res.status(400).json({ message: REVIEW_COPY.messageRequired });
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ editReviewStatus: "rejected", rejectionReason: message.slice(0, REVIEW_MESSAGE_MAX_CHARS), reviewedAt: new Date(), reviewedBy: user.id } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.editReviewStatus, "pending")))
      .returning({ id: readyMadeTrips.id });
    if (!updated) return res.status(409).json({ message: "No edit is awaiting review" });
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_edit_send_back",
      resourceType: "ready_made_trip", resourceId: req.params.id,
      metadata: { reason: message.slice(0, REVIEW_MESSAGE_MAX_CHARS) }, ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Admin ready-made edit send back error:", err);
    res.status(500).json({ message: "Failed to send the edit back" });
  }
});

// POST /api/admin/ready-made/:id/edit/checked: our after-check of an edit that went on sale under light review.
// It only clears the after-check mark; the edit is already on sale.
router.post("/api/admin/ready-made/:id/edit/checked", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ editReviewStatus: null, editSubmittedAt: null, reviewedAt: new Date(), reviewedBy: user.id } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.editReviewStatus, "after_check")))
      .returning({ id: readyMadeTrips.id });
    if (!updated) return res.status(409).json({ message: "No edit is awaiting an after-check" });
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_edit_after_check",
      resourceType: "ready_made_trip", resourceId: req.params.id, metadata: {}, ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Admin ready-made after-check error:", err);
    res.status(500).json({ message: "Failed to record the check" });
  }
});

// POST /api/admin/ready-made/:id/pause: a reviewer takes a live listing off sale (`paused_reason = 'reviewer'`).
// Plans already bought are untouched. One conditional statement: an already paused listing matches nothing.
router.post("/api/admin/ready-made/:id/pause", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ pausedAt: new Date(), pausedReason: "reviewer", active: false, updatedAt: new Date() } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.active, true), isNull(readyMadeTrips.pausedAt)))
      .returning({ id: readyMadeTrips.id });
    if (!updated) return res.status(409).json({ message: "This listing is not on sale" });
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_pause",
      resourceType: "ready_made_trip", resourceId: req.params.id, metadata: { reason: "reviewer" }, ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Admin ready-made pause error:", err);
    res.status(500).json({ message: "Failed to pause the listing" });
  }
});

// POST /api/admin/ready-made/:id/unpause: undo a REVIEWER's pause. A listing the monthly check paused comes back
// only through the gate ("Ask to go back on sale", then our approval), so this never matches one.
router.post("/api/admin/ready-made/:id/unpause", isAuthenticated, async (req, res) => {
  const user = await requireReadyMadeAdmin(req, res);
  if (!user) return;
  try {
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ pausedAt: null, pausedReason: null, active: true, updatedAt: new Date() } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "approved"), eq(readyMadeTrips.pausedReason, "reviewer"), isNotNull(readyMadeTrips.pausedAt)))
      .returning({ id: readyMadeTrips.id });
    if (!updated) return res.status(409).json({ message: "This listing was not paused by a reviewer" });
    await recordAdminAudit({
      actorId: user.id, actorRole: user.role as string, action: "ready_made_unpause",
      resourceType: "ready_made_trip", resourceId: req.params.id, metadata: {}, ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Admin ready-made unpause error:", err);
    res.status(500).json({ message: "Failed to put the listing back on sale" });
  }
});

// GET /api/admin/ready-made/pending — submitted listings + author identity + build coverage.
router.get("/api/admin/ready-made/pending", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        rmt.id, rmt.title, rmt.plan_type, rmt.market, rmt.duration_days, rmt.best_season,
        rmt.pricing_mode, rmt.price_cents, rmt.hero_image_url, rmt.submitted_at,
        rmt.source_trip_id,
        (rmt.status = 'approved') AS is_live_edit, rmt.edit_submitted_at,
        (rmt.edit_review_status = 'after_check') AS is_after_check, rmt.paused_at, rmt.paused_reason,
        u.first_name AS author_first_name, u.last_name AS author_last_name, u.role AS author_role,
        (SELECT COUNT(*) FROM itinerary_items ii WHERE ii.trip_id = rmt.source_trip_id)::int AS item_count,
        (SELECT COUNT(DISTINCT ii.day_number) FROM itinerary_items ii WHERE ii.trip_id = rmt.source_trip_id)::int AS days_with_items
      FROM ready_made_trips rmt
      JOIN users u ON u.id = rmt.author_id
      WHERE (rmt.active = true OR rmt.paused_at IS NOT NULL)
        AND (rmt.status = 'submitted' OR (rmt.status = 'approved' AND rmt.edit_review_status IN ('pending', 'after_check')))
      ORDER BY COALESCE(CASE WHEN rmt.status = 'approved' THEN rmt.edit_submitted_at END, rmt.submitted_at) ASC NULLS LAST
    `);
    res.json({ pending: result.rows ?? [] });
  } catch (err: any) {
    console.error("Admin ready-made pending error:", err);
    res.status(500).json({ message: "Failed to fetch pending store listings" });
  }
});

// POST /api/admin/ready-made/:id/approve — approve + SNAPSHOT insideCounts at this transition.
// The snapshot is taken here (not at read time) so the public card never recomputes from a trip
// the author keeps editing — what was approved is what the shelf describes.
router.post("/api/admin/ready-made/:id/approve", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [listing] = await db
      .select({
        id: readyMadeTrips.id,
        sourceTripId: readyMadeTrips.sourceTripId,
        title: readyMadeTrips.title,
        planType: readyMadeTrips.planType,
        planTypeCustom: readyMadeTrips.planTypeCustom,
        bestSeason: readyMadeTrips.bestSeason,
        goodToKnow: readyMadeTrips.goodToKnow,
        heroImageUrl: readyMadeTrips.heroImageUrl,
        heroImageMeta: readyMadeTrips.heroImageMeta,
        priceCents: readyMadeTrips.priceCents,
        market: readyMadeTrips.market,
        durationDays: readyMadeTrips.durationDays,
        transportState: readyMadeTrips.transportState,
        heroImageAuthor: readyMadeTrips.heroImageAuthor,
        heroImageLicence: readyMadeTrips.heroImageLicence,
        heroImageSource: readyMadeTrips.heroImageSource,
        status: readyMadeTrips.status,
      })
      .from(readyMadeTrips)
      .where(eq(readyMadeTrips.id, req.params.id))
      .limit(1);
    if (!listing) return res.status(404).json({ message: "Listing not found" });
    if (listing.status !== "submitted") {
      return res.status(409).json({ message: "Only submitted listings can be approved" });
    }


    const missing = await assertReadyMadeComplete(listing);
    if (missing.length > 0) {
      return res.status(400).json({ message: "Not ready to approve", missing });
    }

    // CMS-1 (ledger `2026-11-04-cms1-launch-screens`): nothing goes public unscreened. The listing's own text and every
    // day's item text are screened with the public-record list, and the admin confirms the cover photo's rights; the
    // reject path is unchanged.
    const dayText = await db
      .select({ title: itineraryItems.title, description: itineraryItems.description, expertNote: itineraryItems.expertNote })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, listing.sourceTripId));
    const screen = readyMadeApprovalScreen({ listing, dayText, body: req.body });
    if (!screen.ok) return res.status(422).json(screen.refusal);

    const insideCounts = await readyMadeInsideCounts(listing.sourceTripId);
    // The frozen copy buyers read and buy (migration 483 part A), made before the claim and removed if the claim is lost.
    const liveTripId = await liveCopy.make(listing);

    // §15: the transition is the concurrency guard — a double-approve (or an approve racing a
    // reject) matches 0 rows and returns 409 with no second snapshot.
    const [updated] = await db
      .update(readyMadeTrips)
      .set({
        status: "approved",
        insideCounts,
        liveTripId,
        pendingChanges: null,
        editReviewStatus: null,
        editSubmittedAt: null,
        reviewedAt: new Date(),
        reviewedBy: user.id,
        rejectionReason: null,
        updatedAt: new Date(),
      } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "submitted")))
      .returning();
    if (!updated) {
      await liveCopy.discard(liveTripId);
      return res.status(409).json({ message: "Listing is not awaiting review" });
    }
    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "ready_made_approve",
      resourceType: "ready_made_trip",
      resourceId: req.params.id,
      metadata: { insideCounts },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    // Slice B2 (ledger `2026-10-05-rmt-share-images`): generate-on-publish — render the four share
    // cards into the cache now. Not awaited and never failing the approval (§15b).
    void import("../services/ready-made-share-data.service")
      .then((m) => m.warmReadyMadeShareImages(req.params.id))
      .catch((e) => console.error("[rmt-share] warm on approve failed:", e?.message ?? e));
    res.json({ success: true, listing: updated });
  } catch (err: any) {
    console.error("Admin ready-made approve error:", err);
    res.status(500).json({ message: "Failed to approve listing" });
  }
});

// CMS-1 (ledger `2026-11-04-cms1-launch-screens`): PARTNER-1's editorial editor. GET lists cached partner items with
// their editorial text; PATCH writes our own description and stamps it reviewed, only after the public-record screen
// (422 banned_copy with the hits). The table is one of the four migration 432 gave the columns to. Rides the blanket
// /api/admin guard (§2) and the explicit admin check the sibling handlers carry.
router.get("/api/admin/partner-items", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });
  try {
    const { isPartnerItemTable, listPartnerItems } = await import("../services/partner-editorial-admin.service");
    const table = req.query.table;
    if (!isPartnerItemTable(table)) return res.status(400).json({ message: "Unknown table" });
    const reviewed = req.query.reviewed === "yes" || req.query.reviewed === "no" ? req.query.reviewed : null;
    const items = await listPartnerItems({
      table,
      city: typeof req.query.city === "string" ? req.query.city.trim() : null,
      source: typeof req.query.source === "string" ? req.query.source.trim() : null,
      reviewed,
    });
    res.json({ items });
  } catch (err: any) {
    console.error("Admin partner items list error:", err);
    res.status(500).json({ message: "Failed to list partner items" });
  }
});

router.patch("/api/admin/partner-items/:table/:id", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });
  try {
    const { isPartnerItemTable, reviewPartnerItem } = await import("../services/partner-editorial-admin.service");
    if (!isPartnerItemTable(req.params.table)) return res.status(400).json({ message: "Unknown table" });
    const body = req.body ?? {};
    const keys = Object.keys(body);
    if (keys.some((k) => k !== "editorialDescription")) return res.status(400).json({ message: "Only editorialDescription may be sent" });
    const out = await reviewPartnerItem(req.params.table, req.params.id, body.editorialDescription);
    if (!out.ok) {
      if (out.status === 422) return res.status(422).json(out.refusal);
      return res.status(out.status).json({ message: out.message });
    }
    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "partner_item_editorial_review",
      resourceType: req.params.table,
      resourceId: req.params.id,
      metadata: { length: out.editorialDescription.length },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json(out);
  } catch (err: any) {
    console.error("Admin partner item review error:", err);
    res.status(500).json({ message: "Failed to save the description" });
  }
});

// PATCH /api/admin/ready-made/:id/badge — set or clear the store's editorial badge (MP-3).
//
// Why this endpoint exists: `ready_made_trips.badge` was READ on all four public DTOs and
// RENDERED on the store card + detail page, but NOTHING in the repo ever wrote it — a
// decorative column that could only ever be empty, so the store had no curation lever at all.
//
// The value is validated against the CLOSED shared vocabulary (shared/ready-made-badges.ts),
// never free text: the string is rendered verbatim to travelers, so an open field would let an
// unbacked trust claim ("Most popular") reach a buyer — the §13 class. `null` clears the badge.
// Admin-only, and it rides the blanket /api/admin adminApiGuard (§2) as well as this explicit
// role check, matching the sibling ready-made handlers.
router.patch("/api/admin/ready-made/:id/badge", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const raw = (req.body ?? {}).badge;
    const badge = raw === null || raw === undefined || raw === "" ? null : raw;
    if (badge !== null && !isReadyMadeBadge(badge)) {
      return res.status(400).json({
        message: "Unknown badge",
        allowed: READY_MADE_BADGE_VALUES,
      });
    }
    // Only an APPROVED listing can carry a badge — badging a draft/submitted build would
    // put an editorial claim on something the store has not accepted yet (D1a in spirit).
    const [updated] = await db
      .update(readyMadeTrips)
      .set({ badge, updatedAt: new Date() } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "approved")))
      .returning();
    if (!updated) {
      return res.status(409).json({ message: "Listing is not approved" });
    }
    res.json({ success: true, listing: updated });
  } catch (err: any) {
    console.error("Admin ready-made badge error:", err);
    res.status(500).json({ message: "Failed to update badge" });
  }
});

// POST /api/admin/ready-made/:id/reject — reason required (the author sees it verbatim).
router.post("/api/admin/ready-made/:id/reject", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const reason = String(req.body?.reason ?? "").trim();
    if (!reason) return res.status(400).json({ message: "A rejection reason is required" });

    const [updated] = await db
      .update(readyMadeTrips)
      .set({
        status: "rejected",
        rejectionReason: reason.slice(0, 2000),
        reviewedAt: new Date(),
        reviewedBy: user.id,
        updatedAt: new Date(),
      } as any)
      .where(and(eq(readyMadeTrips.id, req.params.id), eq(readyMadeTrips.status, "submitted")))
      .returning();
    if (!updated) {
      return res.status(409).json({ message: "Listing is not awaiting review" });
    }
    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "ready_made_reject",
      resourceType: "ready_made_trip",
      resourceId: req.params.id,
      metadata: { reason: reason.slice(0, 2000) },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ success: true, listing: updated });
  } catch (err: any) {
    console.error("Admin ready-made reject error:", err);
    res.status(500).json({ message: "Failed to reject listing" });
  }
});

// ─── Concierge disputes (ledger 2026-08-22-concierge-p3) ────────────────────────────────────
//
// The ready-made recourse ladder's top rung: a buyer's concern (POST /api/ready-made/
// purchases/:id/concern) lands here for an ADMIN decision — refund (the escape hatch) or
// dismiss. Guarded with our OWN §15 atomic conditionals (the audit found the service-booking
// dispute routes below check nothing — copying them would copy the hole): every resolution
// claims `WHERE dispute_status='open'`, so refund-after-dismiss and dismiss-after-refund 409.
// The queue shows FACTS, not a verdict (A5/§13): revision requested-at, the expert's workspace
// status, the suggestion count, and the earning's recoverability — the admin judges.

// GET the open concierge-dispute queue (newest concern first).
router.get("/api/admin/ready-made/disputes", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const result = await db.execute(sql`
      SELECT
        rmp.id, rmp.status AS purchase_status, rmp.dispute_status, rmp.dispute_reason,
        rmp.disputed_at, rmp.price_paid_cents, rmp.currency, rmp.purchased_at,
        rmp.revision_status, rmp.revision_requested_at, rmp.clone_trip_id,
        rmt.id AS listing_id, rmt.title AS listing_title,
        buyer.id AS buyer_id, buyer.first_name AS buyer_first_name, buyer.last_name AS buyer_last_name,
        author.id AS author_id, author.first_name AS author_first_name, author.last_name AS author_last_name,
        -- A5 facts (never a fabricated Yes/No): the selling expert's workspace status on the
        -- buyer's clone + how many suggestions they actually made there.
        tea.workspace_status AS advisor_workspace_status,
        (SELECT COUNT(*) FROM trip_suggestions ts WHERE ts.trip_id = rmp.clone_trip_id)::int AS suggestion_count,
        -- Recoverability: the author's earning state decides whether the refund path is even
        -- open (Q1 "prevent" — a paid_out earning refuses the refund server-side).
        ee.status AS earning_status, ee.dispute_state AS earning_dispute_state, ee.amount AS earning_amount
      FROM ready_made_purchases rmp
      JOIN ready_made_trips rmt ON rmt.id = rmp.ready_made_trip_id
      JOIN users buyer ON buyer.id = rmp.buyer_id
      JOIN users author ON author.id = rmt.author_id
      LEFT JOIN trip_expert_advisors tea
        ON tea.trip_id = rmp.clone_trip_id AND tea.local_expert_id = rmt.author_id
      LEFT JOIN expert_earnings ee
        ON ee.reference_id = rmp.id AND ee.type = 'ready_made_sale'
      WHERE rmp.dispute_status = 'open'
      ORDER BY rmp.disputed_at DESC NULLS LAST
    `);
    res.json({ disputes: result.rows ?? [] });
  } catch (err: any) {
    console.error("Admin concierge disputes list error:", err);
    res.status(500).json({ message: "Failed to fetch concierge disputes" });
  }
});

// POST refund — the admin escape hatch. Sequence (§15b posture — the money claim is the ledger
// service's own atomic flip; no state we can't re-enter is written before the leg it depends on):
// (1) pre-read for message quality; (2) refundReadyMadePurchaseLedger actor:'admin' — enforces
// the ratified Q1 paid_out-refusal + Q3 90-day bound + Q2 always-soft-revoke and reverses the
// earning/revenue atomically; (3) Stripe refund with the SAME deterministic key AND byte-identical
// params as the retired buyer route (A4 — actor/reason live in the audit log, never on the Stripe
// call, so a cross-actor retry can never idempotency-conflict); (4) refunds audit row (the sibling
// rail writes one — now this rail does too); (5) dispute terminal flip WHERE 'open'; (6) buyer +
// author notifications; (7) access-audit row. A Stripe failure leaves the dispute OPEN with the
// ledger settled — the queue shows "reversal pending", and a retry re-runs only the Stripe leg.
router.post("/api/admin/ready-made/disputes/:purchaseId/refund", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { purchaseId } = req.params;
    const [pre] = await db.select().from(readyMadePurchases)
      .where(eq(readyMadePurchases.id, purchaseId)).limit(1);
    if (!pre) return res.status(404).json({ message: "Purchase not found" });
    if (pre.disputeStatus !== "open") {
      return res.status(409).json({ message: `No open dispute on this purchase (state: ${pre.disputeStatus ?? "none"})` });
    }

    const { refundReadyMadePurchaseLedger } = await import("../services/ready-made-purchase.service");
    const ledger = await refundReadyMadePurchaseLedger(purchaseId, null, { actor: "admin" });
    if (!ledger.ok) return res.status(ledger.status).json({ message: ledger.message });

    const Stripe = (await import("stripe")).default;
    const { getStripeSecretKey } = await import("../utils/stripe-key");
    const stripeClient = new Stripe(getStripeSecretKey() || "", {
      apiVersion: "2024-12-18.acacia" as any,
    });
    let refundId: string | null = null;
    try {
      const refund = await stripeClient.refunds.create(
        { payment_intent: ledger.purchase.stripePaymentIntentId },
        { idempotencyKey: `rm-refund-${ledger.purchase.id}` },
      );
      refundId = refund.id;
    } catch (stripeErr: any) {
      console.error("[admin/concierge-disputes] refund Stripe leg failed:", stripeErr?.message);
      return res.status(502).json({
        message: "Refund recorded on the ledger but the payment reversal failed — retry this action; only the payment leg re-runs",
        purchase: ledger.purchase,
      });
    }

    // Refunds audit row (A4) — bookingId NULL is the documented ready-made shape (the FK is to
    // service_bookings; the PI + reason carry the linkage).
    await db.insert(refunds).values({
      bookingId: null,
      stripeRefundId: refundId,
      stripePaymentIntentId: ledger.purchase.stripePaymentIntentId,
      amount: (Number(ledger.purchase.pricePaidCents ?? 0) / 100).toFixed(2),
      currency: (ledger.purchase.currency ?? "usd").toLowerCase(),
      status: "succeeded",
      reason: `ready_made_dispute_refund: purchase ${purchaseId}`,
    } as any).catch((err: any) =>
      console.error("[admin/concierge-disputes] refunds row insert failed (non-fatal):", err?.message));

    // Terminal flip — atomic, resolver identity KEPT (provenance posture).
    const [resolved] = await db.update(readyMadePurchases)
      .set({ disputeStatus: "resolved_refunded", disputeOutcome: "upheld", disputeResolvedAt: new Date(), disputeResolvedBy: user.id } as any)
      .where(and(eq(readyMadePurchases.id, purchaseId), eq(readyMadePurchases.disputeStatus, "open")))
      .returning();
    if (!resolved) {
      console.error(`[admin/concierge-disputes] dispute flip lost a race on ${purchaseId} (refund already settled)`);
    }

    // A6: both humans hear about it — the buyer their outcome, the author their reversal.
    await insertNotification({
      userId: ledger.purchase.buyerId,
      type: "concierge_dispute_resolved",
      title: "Your concern was resolved — refund issued",
      message: "We reviewed your concern and refunded this Ready-Made purchase. Your trip stays in your account.",
      data: { purchaseId, outcome: "refunded" },
    }).catch(() => {});
    const [listingRow] = await db.select({ authorId: readyMadeTrips.authorId, title: readyMadeTrips.title })
      .from(readyMadeTrips).where(eq(readyMadeTrips.id, ledger.purchase.readyMadeTripId)).limit(1);
    if (listingRow?.authorId) {
      await insertNotification({
        userId: listingRow.authorId,
        type: "ready_made_sale_reversed",
        title: "A Ready-Made sale was refunded",
        message: `An admin resolved a buyer concern on "${listingRow.title}" with a refund — the sale's earning was reversed.`,
        data: { purchaseId, listingId: ledger.purchase.readyMadeTripId },
      }).catch(() => {});
    }

    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "ready_made_dispute_refunded",
      resourceType: "ready_made_dispute",
      resourceId: purchaseId,
      metadata: {
        reason: String(pre.disputeReason ?? "").slice(0, 2000),
        stripeRefundId: refundId,
        amountCents: ledger.purchase.pricePaidCents,
        alreadyRefunded: ledger.alreadyRefunded,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ success: true, refundId, purchase: resolved ?? ledger.purchase });
  } catch (err: any) {
    console.error("Admin concierge dispute refund error:", err);
    res.status(500).json({ message: `Failed to refund dispute: ${err.message}` });
  }
});

// POST dismiss — the concern is not upheld. Atomic claim WHERE 'open', UN-freeze the author's
// earning (release resumes on its own clock), tell the buyer, audit-log with identity kept.
router.post("/api/admin/ready-made/disputes/:purchaseId/dismiss", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { purchaseId } = req.params;
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2000) : "";
    const [resolved] = await db.update(readyMadePurchases)
      .set({ disputeStatus: "resolved_dismissed", disputeOutcome: "dismissed", disputeResolvedAt: new Date(), disputeResolvedBy: user.id } as any)
      .where(and(eq(readyMadePurchases.id, purchaseId), eq(readyMadePurchases.disputeStatus, "open")))
      .returning();
    if (!resolved) {
      const [current] = await db.select({ disputeStatus: readyMadePurchases.disputeStatus })
        .from(readyMadePurchases).where(eq(readyMadePurchases.id, purchaseId)).limit(1);
      if (!current) return res.status(404).json({ message: "Purchase not found" });
      return res.status(409).json({ message: `No open dispute on this purchase (state: ${current.disputeStatus ?? "none"})` });
    }

    // Un-freeze (Q1 half 2): the dispute no longer blocks the author's release clock.
    await storage.setBookingEarningsDispute(purchaseId, false).catch((err: any) =>
      console.error("[admin/concierge-disputes] earnings un-freeze failed:", err?.message));

    await insertNotification({
      userId: resolved.buyerId,
      type: "concierge_dispute_resolved",
      title: "Your concern was reviewed",
      message: note
        ? `We reviewed your concern on this Ready-Made purchase: ${note}`
        : "We reviewed your concern on this Ready-Made purchase and are keeping the purchase as-is. Your included revision remains available if you haven't used it.",
      data: { purchaseId, outcome: "dismissed" },
    }).catch(() => {});

    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "ready_made_dispute_dismissed",
      resourceType: "ready_made_dispute",
      resourceId: purchaseId,
      metadata: { note: note || null, reason: String(resolved.disputeReason ?? "").slice(0, 2000) },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ success: true, purchase: resolved });
  } catch (err: any) {
    console.error("Admin concierge dispute dismiss error:", err);
    res.status(500).json({ message: `Failed to dismiss dispute: ${err.message}` });
  }
});

// Escrow Phase 3 (docs/design/escrow-spine.md): admin REJECTS a service-booking dispute (the
// traveler's claim is not upheld) — clear the dispute flag so the earnings resume normal release,
// and restore the booking to completed. Upholding a dispute (reversing the earning + refunding the
// traveler) is the Phase-4 /uphold endpoint below. Operates on service_bookings + the linked
// earnings — the GET /api/admin/disputes list above now reads service_bookings too, so the queue
// and both actions operate on the same rows.
router.post("/api/admin/disputes/:bookingId/reject", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { bookingId } = req.params;
    // V-24 (§18b; ledger `2026-09-15-v23-v25-from-state-guards`). This handler read NO status before
    // writing and discarded the writer's return value, so it answered `success: true` for a write
    // that changed nothing — and, worse, it was a TWO-argument call, so the guard fell back to
    // `eq(id)`. The target status is `completed`, and inside `updateServiceBookingStatus` that
    // STAMPS `completed_at` and MINTS held earnings in the same transaction: rejecting a dispute on
    // a row that had since been refunded, cancelled or swept minted real money against it. The
    // named list is `DISPUTE_REJECT_FROM_STATUSES` (`["disputed"]`) — the only state a rejection can
    // put back is the one the dispute created.
    //
    // A 404 needs its own read, because the writer cannot tell "no such booking" from "wrong state"
    // (both come back `undefined`), and those are different facts to an admin (§13).
    const existing = await storage.getServiceBooking(bookingId);
    if (!existing) return res.status(404).json({ message: "Booking not found" });
    // NO PAYMENT, NO EARNINGS (ledger `2026-09-28-no-payment-no-earnings`): a rejection re-completes
    // the booking, which mints — so a row with no payment on record is refused by name, before any
    // write. The status writer's WHERE refuses it too (the guard); this is the honest message.
    if (!hasPaymentOnRecord(existing)) {
      logger.warn({ bookingId, reason: NO_PAYMENT_ON_RECORD }, "[admin-dispute-reject] no payment on record — refused");
      return res.status(409).json({
        error: NO_PAYMENT_ON_RECORD,
        message: "This booking has no payment on record, so rejecting the dispute would pay out money nobody paid.",
        currentStatus: existing.status,
      });
    }
    const cleared = await storage.setBookingEarningsDispute(bookingId, false);
    const restored = await storage.updateServiceBookingStatus(
      bookingId,
      "completed",
      undefined,
      DISPUTE_REJECT_FROM_STATUSES,
    );
    if (!restored) {
      // Lost race or wrong state. Nothing was stamped and NOTHING WAS MINTED — the mint lives inside
      // the guarded UPDATE's own transaction, so a refused transition mints by construction, not by
      // a second check here (§18b: the transition is the guard).
      return res.status(409).json({
        message:
          "This booking is no longer disputed, so the rejection was not applied. Reload the queue and try again.",
        currentStatus: existing.status,
      });
    }
    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "dispute_rejected",
      resourceType: "dispute",
      resourceId: bookingId,
      metadata: { reason: String(req.body?.reason ?? "").slice(0, 2000) || null, clearedEarnings: cleared },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({
      success: true,
      cleared,
      note: "Dispute rejected; earnings resume release.",
      ...(auditWarning ? { auditWarning } : {}),
    });
  } catch (err: any) {
    console.error("Admin dispute reject error:", err);
    res.status(500).json({ message: "Failed to reject dispute" });
  }
});

// Escrow Phase 4 (docs/design/escrow-spine.md): admin UPHOLDS a service-booking dispute (the
// traveler's claim IS valid). This is the reversal terminal: (1) reverse the in-escrow earnings
// (held/releasable → 'reversed'; paid_out is NOT auto-clawed-back — surfaced as skippedPaidOut for
// manual handling), (2) reverse the recognised platform revenue (compensating negative entry), and
// (3) refund the traveler via Stripe against the service booking's own payment intent. Ledger
// reversal runs FIRST (internal, idempotent) then the Stripe refund (idempotency-keyed) — so a
// retry after a Stripe failure re-runs cleanly without double-reversing or double-refunding. Amount
// is server-derived from the booking; the acting user is the admin session (§14/§15).
router.post("/api/admin/disputes/:bookingId/uphold", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { bookingId } = req.params;
    const { reason } = req.body ?? {};

    // PR #1066: a lost chargeback already returned the disputed money. Refuse BEFORE the ledger moves
    // when this make-whole refund would reach into it — same options the refund below is given.
    const {
      checkServiceBookingRefundPreflight,
      lostChargebackRefusalBody,
      openChargebacksOnBooking,
      openChargebackRefusalBody,
    } = await import("../services/lost-chargeback-guard.service");
    // And while a chargeback is still OPEN the bank decides the money: refuse before anything moves.
    const openChargebacks = await openChargebacksOnBooking(bookingId);
    if (openChargebacks.length > 0) return res.status(409).json(openChargebackRefusalBody(openChargebacks));
    const chargebackGuard = await checkServiceBookingRefundPreflight(bookingId, {
      feeRefundPercent: 100, // fee-literal-ok: 100 = full make-whole refund %, not a fee_bands rate
    });
    if (!chargebackGuard.allowed) return res.status(409).json(lostChargebackRefusalBody(chargebackGuard));

    // 1+2: reverse the ledger (idempotent atomic flips). Runs before the external refund so a
    // Stripe failure leaves a fully-reversed ledger that a retry simply re-confirms (no-ops).
    const earnings = await storage.reverseEarningsForBooking(bookingId);
    const revenueRows = await storage.reversePlatformRevenueForBooking(bookingId);

    // 3: refund the traveler (idempotency-keyed; also sets service_bookings.status='refunded').
    // `reason` here is an INTERNAL/free-text reason (it originates as the traveler's own dispute
    // text) and is stored verbatim in the `refunds.reason` audit column. refundServiceBooking maps
    // it to Stripe's 3-value refund-reason enum before the API call — it used to forward it
    // unmapped, which 400'd at Stripe AFTER the ledger reversal above had already run.
    // Ruling 2026-09-02-traveler-fee-refundability: a dispute upheld in the traveler's favor is a
    // made-whole full refund — the traveler service fee refunds at 100% (explicit, not relying on
    // the full-refund default).
    const refund = await stripePaymentService.refundServiceBooking(bookingId, reason || "dispute_upheld", {
      feeRefundPercent: 100, // fee-literal-ok: 100 = full make-whole refund %, not a fee_bands rate
      // R163 amendment: this route IS the dispute path, the one caller that may refund a
      // `disputed` booking (it refused above while a chargeback is still open).
      allowDisputed: true,
    });

    // 4: Lane 1 W4 — the ROUTING reversal edge (ROUTING_STATE_CONTRACT §1: the refund path is its
    // SOLE writer; this is the second of its two callers, sharing ONE helper rather than a second
    // copy). Returns the refunded item to `in_planning` so the Trip Card stops showing it as
    // bought. After the refund, atomic, idempotent, never throws.
    const routingReversal = await revertPurchasedItemsForBooking(bookingId);

    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "dispute_refunded",
      resourceType: "dispute",
      resourceId: bookingId,
      metadata: {
        reason: String(reason ?? "").slice(0, 2000) || "dispute_upheld",
        reversedEarnings: earnings.reversed,
        skippedPaidOut: earnings.skippedPaidOut,
        reversedRevenueRows: revenueRows,
        revertedPlanItems: routingReversal.reverted,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({
      success: true,
      revertedPlanItems: routingReversal.reverted,
      reversedEarnings: earnings.reversed,
      skippedPaidOut: earnings.skippedPaidOut,
      reversedRevenueRows: revenueRows,
      refund,
      note: earnings.skippedPaidOut > 0
        ? `${earnings.skippedPaidOut} earning(s) were already paid out and were NOT auto-reversed — a post-payout clawback must be handled manually.`
        : "Dispute upheld: earnings reversed, platform revenue reversed, traveler refunded.",
      ...(auditWarning ? { auditWarning } : {}),
    });
  } catch (err: any) {
    console.error("Admin dispute uphold error:", err);
    if (err?.name === "LostChargebackRefundBlockedError") {
      const { lostChargebackRefusalBody } = await import("../services/lost-chargeback-guard.service");
      return res.status(409).json(lostChargebackRefusalBody(err.result));
    }
    if (err?.name === "ServiceBookingRefundRefusedError") {
      return res.status(409).json({ error: "refund_refused_status", status: err.bookingStatus, message: err.message });
    }
    res.status(500).json({ message: `Failed to uphold dispute: ${err.message}` });
  }
});

// ── LD 46 / D-27's MONEY OUTCOME — "RESOLVED FOR THE TRAVELER ON A REJECTED ARTIFACT" ────────────
// (decision-maker ruled 2026-09-17; ledger `2026-09-17-ld50-remainder-and-artifact-refund`.)
//
// THE THIRD RESOLUTION OUTCOME on this rail, beside /reject and /uphold, because the rail spells one
// outcome per route. A traveler's REJECTION of a delivered artifact moves no money by itself — D-27
// ASKs and then ESCALATEs it into this queue through the ONE dispute writer — so the refund is the
// ADMIN's finding, taken by an admin session (§2's blanket guard plus the explicit role check every
// action on this rail carries, and §14's rule that the actor of a money movement is a session).
//
// The whole spine lives in `artifact-rejection-refund.service.ts`: the §15b claim on the `disputed`
// from-state taken BEFORE the Stripe call, the ledger reversals first, ONE more caller of the ONE
// `stripe.refunds.create` site under the key `artifact-reject-refund-<bookingId>`, the `refunds` audit
// row through the ONE recorder, and the booking plus its bundle components moved to `refunded` in the
// same statement. NOTHING money-related is read from the body: the body is a `.strict()` pick of an
// optional admin note, recorded in the audit log and nowhere else (§19).
const artifactRejectionRefundBody = z.object({ note: z.string().trim().max(2000).optional() }).strict();
router.post("/api/admin/disputes/:bookingId/refund-rejected-artifact", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = artifactRejectionRefundBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      message: "Optionally record why you resolved this for the traveler (note); nothing else is accepted.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  try {
    const { bookingId } = req.params;
    const { refundRejectedArtifact } = await import("../services/artifact-rejection-refund.service");
    const outcome = await refundRejectedArtifact({ bookingId, actorUserId: user.id });
    if (!outcome.refunded) {
      switch (outcome.reason) {
        case "booking_not_found":
          return res.status(404).json({ message: "Booking not found" });
        case "wrong_status":
          return res.status(409).json({
            message:
              "This booking is not in the disputed state this resolution consumes, so nothing was refunded. Reload the queue and try again.",
            reason: outcome.reason,
            currentStatus: outcome.currentStatus ?? null,
          });
        case "no_payment_intent":
          return res.status(409).json({
            message:
              "This booking records no Traveloure payment, so no refund can be issued against it — custody is unknown. Handle it outside this rail.",
            reason: outcome.reason,
          });
        case "nothing_charged":
          return res.status(409).json({
            message: "This booking records no traveler charge, so there is nothing to refund.",
            reason: outcome.reason,
          });
        case "lost_chargeback": {
          const { lostChargebackRefusalBody } = await import("../services/lost-chargeback-guard.service");
          return res.status(409).json(lostChargebackRefusalBody(outcome.guard!));
        }
        case "open_chargeback": {
          const { openChargebackRefusalBody } = await import("../services/lost-chargeback-guard.service");
          return res.status(409).json(openChargebackRefusalBody(outcome.openChargebacks ?? []));
        }
        case "stripe_refund_failed":
          return res.status(502).json({
            message: "Stripe refused the refund; the booking was left disputed and can be retried.",
            reason: outcome.reason,
            ...(outcome.detail ? { detail: outcome.detail } : {}),
          });
      }
    }
    // The ROUTING reversal edge, exactly as /uphold takes it: a refunded booking's plan item goes back
    // to `in_planning` so the Trip Card stops showing it as bought. ONE helper, one more caller.
    const routingReversal = await revertPurchasedItemsForBooking(bookingId);

    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "dispute_artifact_rejection_refunded",
      resourceType: "dispute",
      resourceId: bookingId,
      metadata: {
        note: parsed.data.note ?? null,
        stripeRefundId: outcome.stripeRefundId,
        amountCents: outcome.amountCents,
        componentsRefunded: outcome.componentsRefunded,
        reversedEarnings: outcome.reversedEarnings,
        skippedPaidOut: outcome.skippedPaidOut,
        reversedRevenueRows: outcome.reversedRevenueRows,
        revertedPlanItems: routingReversal.reverted,
        alreadyRefunded: outcome.alreadyRefunded,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    // §13: "refund issued" is said only with a refund id in hand. A retry that found the booking already
    // refunded reports `alreadyRefunded` and carries no id, because THIS call issued none.
    return res.json({
      success: true,
      alreadyRefunded: outcome.alreadyRefunded,
      stripeRefundId: outcome.stripeRefundId,
      amountCents: outcome.amountCents,
      travelerServiceFeeRefundCents: outcome.travelerServiceFeeRefundCents,
      componentsRefunded: outcome.componentsRefunded,
      reversedEarnings: outcome.reversedEarnings,
      skippedPaidOut: outcome.skippedPaidOut,
      reversedRevenueRows: outcome.reversedRevenueRows,
      revertedPlanItems: routingReversal.reverted,
      note: outcome.alreadyRefunded
        ? "Already resolved — this booking was refunded before; nothing moved and no second refund was issued."
        : "Rejected artifact resolved for the traveler: earnings reversed, platform revenue reversed, full refund issued.",
      ...(auditWarning ? { auditWarning } : {}),
    });
  } catch (err: any) {
    console.error("Admin artifact-rejection refund error:", err);
    res.status(500).json({ message: `Failed to refund the rejected artifact: ${err.message}` });
  }
});

// ── GET /api/admin/jobs/health ─────────────────────────────────────────────────────────────────
// The admin-authenticated twin of GET /internal/jobs/health (internal-jobs-hardening, L6). ONE
// compute (computeJobHealth over JOB_CADENCE), TWO callers — the ops/cron read behind the shared
// secret, and this one behind the §2 blanket /api/admin guard. Two implementations of "is the cron
// alive" would be two answers.
//
// What it measures is the LAST CRON-DRIVEN SUCCESS, not job health at large: the in-process
// defense-in-depth timers deliberately do not stamp, which is what lets this detect a dead cron
// channel while a warm timer is masking the symptom. The `measures` field carries that wording to
// the UI so a red row is never read as "the job is broken".
router.get("/api/admin/jobs/health", isAuthenticated, async (_req, res) => {
  try {
    const jobs = await computeJobHealth(JOB_CADENCE);
    return res.json({
      healthy: !isAnyJobUnhealthy(jobs),
      staleCount: jobs.filter((j) => j.status !== "ok").length,
      measures: "last cron-driven success",
      jobs,
    });
  } catch (err: any) {
    console.error("[admin/jobs/health] failed:", err?.message ?? err);
    return res.status(500).json({ message: "Failed to read scheduled-job health" });
  }
});

/**
 * POST /api/admin/reconciliation/run-now
 * Triggers Stripe reconciliation immediately and returns the result.
 * Useful for on-demand checks without waiting for the daily schedule.
 *
 * Row 270 (Architect, Oct 28 and Oct 29, 2026): a POST, never a GET. The detector's narrow repair can
 * promote a paid checkout (promotePaidCheckout), so the trigger changes payment state; a GET on this
 * path is now an unknown /api route (404) and runs nothing. Listed in the mutation-auth manifest.
 */
router.post("/api/admin/reconciliation/run-now", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { runStripeReconciliation } = await import("../jobs/stripeReconciliation");
    const result = await dispatchPaymentTrigger(
      "payments.stripe-reconciliation-manual",
      "admin.stripe-reconciliation.run_now",
      { adminAuthorized: true },
      {},
      () => runStripeReconciliation({ triggeredBy: "manual" }),
    );
    res.json({
      ...result,
      note: result.status === "skipped"
        ? "Skipped — STRIPE_SECRET_KEY is not set, so nothing was compared. The run is recorded as skipped."
        : result.exceptions.length > 0
          ? `${result.exceptions.length} drift exception(s) detected (${result.newExceptions} newly recorded). ` +
            "They are persisted — see the Drift exceptions panel below. Cross-check each in the Stripe dashboard."
          : "Clean — every Stripe charge, PaymentIntent and refund in the window aligns with the database.",
    });
  } catch (err: any) {
    console.error("Reconciliation run-now error:", err);
    res.status(500).json({ message: "Failed to run reconciliation", error: err.message });
  }
});

/**
 * GET /api/admin/reconciliation/exceptions
 *
 * THE PERSISTED DRIFT SURFACE (reconciliation-detection lane, ruling 40). The daily job scans
 * BOTH rails — cart checkout (`service_bookings`) and the still-live legacy `bookings` — and
 * writes one APPEND-ONLY row per distinct drift fact. Log lines are not a surface: a drift found
 * at 03:00 has to still be readable at 09:00 without grepping a container.
 *
 * SIBLING, NOT REPLACEMENT, of GET /api/admin/bookings/reconciliation-exceptions (ruling 39):
 * that one shows exceptions a PAYMENT SIGNAL recorded on a booking row it could not promote — it
 * can only ever describe a row that exists. This one is the SCAN's output and can describe money
 * with no row behind it at all. Both are listed on /admin/reconciliation.
 *
 * EVERY ROW HERE NEEDS A HUMAN. This job never repairs (its one narrow exception, a
 * PI-succeeded/still-provisional claim, goes through the existing shared promotion and therefore
 * does not appear here unless that promotion failed).
 *
 * Query: ?limit= (default 100, max 500) · ?kind= · ?rail=cart|legacy · ?since=<ISO>
 */
router.get("/api/admin/reconciliation/exceptions", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
    const kind = typeof req.query.kind === "string" && req.query.kind ? req.query.kind : null;
    const rail = req.query.rail === "cart" || req.query.rail === "legacy" ? req.query.rail : null;
    const since = typeof req.query.since === "string" && req.query.since ? new Date(req.query.since) : null;

    const result = await db.execute(sql`
      SELECT e.id, e.dedupe_key, e.run_id, e.detected_at, e.rail, e.kind, e.severity, e.booking_id,
             e.payment_intent_id, e.charge_id, e.expected_amount, e.actual_amount, e.currency, e.details,
             s.id AS suppression_id, s.reason AS suppression_reason, s.note AS suppression_note,
             s.created_at AS suppressed_at, (s.id IS NOT NULL) AS suppressed
      FROM reconciliation_exceptions e
      LEFT JOIN reconciliation_exception_suppressions s ON s.dedupe_key = e.dedupe_key
      WHERE TRUE
        ${kind ? sql`AND e.kind = ${kind}` : sql``}
        ${rail ? sql`AND e.rail = ${rail}` : sql``}
        ${since && !isNaN(since.getTime()) ? sql`AND e.detected_at >= ${since.toISOString()}` : sql``}
      ORDER BY e.detected_at DESC
      LIMIT ${limit}
    `);

    // The LAST RUN is part of the answer, not a separate question: an empty list means "clean"
    // only if a run actually happened. Without this, a dead scheduler renders identically to a
    // healthy platform — the exact failure this lane exists to close.
    const lastRun = await db.execute(sql`
      SELECT id, started_at, finished_at, triggered_by, status, window_start,
             scanned_payment_intents, scanned_charges, scanned_refunds,
             scanned_cart_bookings, scanned_legacy_bookings,
             -- D-42 (migration 301): the ready-made rail's per-pass tallies. NULLABLE with no
             -- default and no backfill, so a pre-migration run reads NULL — "not tallied", never
             -- 0 (§13). Emitted as-is; the page omits the figure rather than zero-filling it.
             checked_ready_made_purchases, ready_made_announce_hand_offs,
             exceptions_detected, exceptions_new, promoted, note
      FROM reconciliation_runs
      ORDER BY started_at DESC
      LIMIT 1
    `);

    res.json({
      exceptions: result.rows,
      count: result.rows.length,
      lastRun: lastRun.rows[0] ?? null,
      note:
        "Drift between Stripe and the database, detected by the daily scan across BOTH booking rails. " +
        "Append-only: a drift that persists is ONE row stamped with the run that first saw it. " +
        "Nothing here has been auto-repaired — check each paymentIntentId in Stripe before acting.",
    });
  } catch (err: any) {
    console.error("Reconciliation exceptions list error:", err);
    res.status(500).json({ message: "Failed to fetch reconciliation exceptions", error: err.message });
  }
});

/**
 * POST /api/admin/reconciliation/exceptions/:id/suppression
 *
 * An operator's "known test item" adjudication (migration 453). It records a SEPARATE row keyed on the
 * exception's dedupe_key - the key the scan's exception objects carry - and the fact itself is never
 * updated or deleted (append-only). A second press answers the existing adjudication.
 */
router.post("/api/admin/reconciliation/exceptions/:id/suppression", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const exceptionId = String(req.params.id ?? "");
  const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim() : "known_test";
  const note = typeof req.body?.note === "string" && req.body.note.trim() ? req.body.note.trim() : null;
  try {
    const outcome = await suppressExceptionForAdmin({
      exceptionId,
      actorUserId: getUserId(req)!,
      reason,
      note,
    });
    if (!outcome.ok) return res.status(outcome.status).json({ message: outcome.message });
    const auditWarning = await recordAdminAudit({
      actorId: getUserId(req)!,
      actorRole: user.role,
      action: "reconciliation.exception_suppress",
      resourceType: "reconciliation_exception",
      resourceId: exceptionId,
      metadata: { reason, note },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ suppression: outcome.suppression, auditWarning });
  } catch (err: any) {
    console.error("Reconciliation suppress error:", err);
    res.status(500).json({ message: "Failed to suppress the exception", error: err.message });
  }
});

/**
 * DELETE /api/admin/reconciliation/exceptions/:id/suppression - UNDO. Deletes the suppression row
 * ONLY; the append-only fact stays and the next pass alerts for it again.
 */
router.delete("/api/admin/reconciliation/exceptions/:id/suppression", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const exceptionId = String(req.params.id ?? "");
  try {
    const outcome = await undoSuppressionForAdmin({ exceptionId });
    if (!outcome.ok) return res.status(outcome.status).json({ message: outcome.message });
    const auditWarning = await recordAdminAudit({
      actorId: getUserId(req)!,
      actorRole: user.role,
      action: "reconciliation.exception_unsuppress",
      resourceType: "reconciliation_exception",
      resourceId: exceptionId,
      metadata: {},
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ undone: true, auditWarning });
  } catch (err: any) {
    console.error("Reconciliation unsuppress error:", err);
    res.status(500).json({ message: "Failed to undo the suppression", error: err.message });
  }
});


/**
 * GET /api/admin/reconciliation/runs
 *
 * The run log. A clean pass is RECORDED, so "no exceptions" and "the job has not run since the
 * deploy three weeks ago" are distinguishable — which they were not before this lane.
 */
router.get("/api/admin/reconciliation/runs", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "30"), 10) || 30, 1), 200);
    const result = await db.execute(sql`
      SELECT id, started_at, finished_at, triggered_by, status, window_start,
             scanned_payment_intents, scanned_charges, scanned_refunds,
             scanned_cart_bookings, scanned_legacy_bookings,
             -- D-42 (migration 301): the ready-made rail's per-pass tallies. NULLABLE with no
             -- default and no backfill, so a pre-migration run reads NULL — "not tallied", never
             -- 0 (§13). Emitted as-is; the page omits the figure rather than zero-filling it.
             checked_ready_made_purchases, ready_made_announce_hand_offs,
             exceptions_detected, exceptions_new, promoted, note
      FROM reconciliation_runs
      ORDER BY started_at DESC
      LIMIT ${limit}
    `);
    res.json({ runs: result.rows, count: result.rows.length });
  } catch (err: any) {
    console.error("Reconciliation runs list error:", err);
    res.status(500).json({ message: "Failed to fetch reconciliation runs", error: err.message });
  }
});

/**
 * GET /api/admin/bookings/auto-cancel/config
 * Returns the current auto-cancel scheduler configuration.
 */
router.get("/api/admin/bookings/auto-cancel/config", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  res.json({
    config: bookingExpiryScheduler.getConfig(),
    lastRun: bookingExpiryScheduler.getLastStats(),
    isRunning: bookingExpiryScheduler.isCurrentlyRunning(),
  });
});

/**
 * PATCH /api/admin/bookings/auto-cancel/config
 * Updates the staleness threshold (hours) used by the auto-cancel scheduler.
 */
router.patch("/api/admin/bookings/auto-cancel/config", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const schema = z.object({ staleThresholdHours: z.number().min(1).max(720) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid config", errors: parsed.error.flatten() });
  }
  try {
    const before = bookingExpiryScheduler.getConfig();
    const updated = bookingExpiryScheduler.updateConfig(parsed.data);
    const auditWarning = await recordAdminDecisionAudit({
      actorId: user.id,
      actorRole: user.role,
      action: AUTO_CANCEL_CONFIG_ACTION,
      resourceType: AUTO_CANCEL_RESOURCE,
      resourceId: "staleThresholdHours",
      beforeStatus: String(before.staleThresholdHours),
      afterStatus: String(updated.staleThresholdHours),
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ config: updated, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

/**
 * POST /api/admin/bookings/auto-cancel/run
 * Manually triggers the auto-cancel sweep immediately.
 * `?dryRun=1` (ops gap 8) answers `{ dryRun: true, count }` — how many bookings a run now would cancel —
 * and acts on nothing, so the admin confirm step can show the count. A dry run writes no audit row.
 */
router.post("/api/admin/bookings/auto-cancel/run", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  if (req.query.dryRun === "1") {
    try {
      return res.json({ dryRun: true, count: await bookingExpiryScheduler.countStale() });
    } catch (err: any) {
      console.error("Auto-cancel dry run error:", err);
      return res.status(500).json({ message: "Failed to count bookings for auto-cancel" });
    }
  }
  if (bookingExpiryScheduler.isCurrentlyRunning()) {
    return res.status(409).json({ message: "Auto-cancel sweep is already in progress" });
  }
  try {
    const stats = await bookingExpiryScheduler.triggerManualRun();
    const auditWarning = await recordAdminDecisionAudit({
      actorId: user.id,
      actorRole: user.role,
      action: AUTO_CANCEL_RUN_ACTION,
      resourceType: AUTO_CANCEL_RESOURCE,
      resourceId: "run",
      beforeStatus: null,
      afterStatus: null,
      metadata: {
        cancelledCount: stats.cancelledCount,
        bookingIds: stats.bookingIds,
        errorCount: stats.errors.length,
        staleThresholdHours: bookingExpiryScheduler.getConfig().staleThresholdHours,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ message: "Auto-cancel sweep completed", stats, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    console.error("Manual auto-cancel sweep error:", err);
    res.status(500).json({ message: "Auto-cancel sweep failed", error: err.message });
  }
});

// ── DMO ingestion (D3, Kyoto-first, Tavily-only) ─────────────────────────────
// Readiness probe for the admin UI — tells the button whether a Tavily key is configured.
router.get("/api/admin/dmo/ingest-kyoto/status", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  res.json({
    ready: isDmoIngestReady(),
    reason: isDmoIngestReady() ? undefined : "TAVILY_API_KEY not set on this environment.",
  });
});

// Runs one Kyoto DMO enrichment pass on demand (Tavily search + extract). Enriched rows stay
// born-hidden (D1a); if no Tavily key, writes nothing and reports ready:false (§13, no fabrication).
router.post("/api/admin/dmo/ingest-kyoto", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const force = req.body?.force === true;
    const stats = await ingestKyotoHeritage({ force });
    if (!stats.ready) {
      return res.status(200).json({ message: stats.reason || "DMO ingestion not ready", stats });
    }
    res.json({ message: "Kyoto DMO ingestion complete", stats });
  } catch (err: any) {
    console.error("Kyoto DMO ingestion error:", err);
    res.status(500).json({ message: "DMO ingestion failed", error: err.message });
  }
});

// ── Content-gap tracker (#2) ─────────────────────────────────────────────────
// Tracks how much DMO content we hold per type vs. an editorial target, and drives the scraper's
// priorities. Read-only list, an analyze action, and a gap-fill ingestion action (all admin-gated).

// List the current Kyoto coverage picture (met + unmet) plus the open gap queue.
router.get("/api/admin/dmo/gaps", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [analysis, openAlerts] = await Promise.all([
      analyzeKyotoContentGaps(),
      listOpenKyotoGaps(),
    ]);
    res.json({ ready: isDmoIngestReady(), analysis, openAlerts });
  } catch (err: any) {
    console.error("DMO gap list error:", err);
    res.status(500).json({ message: "Failed to load content gaps", error: err.message });
  }
});

// Recompute coverage and reconcile the gap alerts (idempotent).
router.post("/api/admin/dmo/analyze-gaps", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const analysis = await analyzeKyotoContentGaps();
    res.json({ message: "Content-gap analysis complete", analysis });
  } catch (err: any) {
    console.error("DMO gap analysis error:", err);
    res.status(500).json({ message: "Content-gap analysis failed", error: err.message });
  }
});

// Fill the thinnest categories from their gap alerts via Tavily discovery. New rows are born-hidden
// (D1a); no Tavily key ⇒ zero writes (§13, ready:false).
router.post("/api/admin/dmo/ingest-gaps", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const maxGaps = Number(req.body?.maxGaps) || undefined;
    const maxPerGap = Number(req.body?.maxPerGap) || undefined;
    const stats = await ingestKyotoContentGaps({ maxGaps, maxPerGap });
    if (!stats.ready) {
      return res.status(200).json({ message: stats.reason || "Gap-fill ingestion not ready", stats });
    }
    res.json({ message: "Kyoto gap-fill ingestion complete", stats });
  } catch (err: any) {
    console.error("DMO gap-fill error:", err);
    res.status(500).json({ message: "Gap-fill ingestion failed", error: err.message });
  }
});

// ── YouTube guide-video ingestion (social-source build, decision-maker ratified Aug 9 2026) ──────
// "Top 10 <city>" guide videos are the same content shape the Research Reader already extracts
// places from; see server/services/youtube-ingestion.service.ts for the full posture writeup.
// Rows land born-hidden (D1a) — the existing DMO intake queue/approve endpoints above admit them
// into the expert library exactly like any other dmo_raw_content row. Auth: this path is under
// /api/admin, so the blanket adminApiGuard (server/routes.ts, §2) is the real gate; the inline
// getFullAdminUser check below is belt-and-suspenders, matching every neighboring dmo endpoint's
// style — no extra middleware is added here.
const youtubeIngestBodySchema = z.object({
  market: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  query: z.string().trim().min(1).max(300).optional(),
  maxResults: z.number().int().min(1).max(15).optional(),
});

router.post("/api/admin/dmo/ingest-youtube", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  // Keyless check first and separate from body validation, so an unconfigured environment always
  // reports 503 regardless of what else is (or isn't) in the request body (§13 — honest keyless).
  if (!isYoutubeIngestReady()) {
    return res.status(503).json({ message: "YouTube ingestion not configured (YOUTUBE_API_KEY)" });
  }
  const parsed = youtubeIngestBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid body", errors: parsed.error.flatten() });
  }
  try {
    const stats = await ingestYoutubeGuides(parsed.data);
    if (!stats.ready) {
      // Not the keyless case (already handled above) — e.g. the youtube.com dmo_sources row isn't
      // registered yet. Mirrors the neighboring ingest-kyoto/ingest-gaps endpoints' 200-with-reason
      // shape for this class of "ready:false but not a config error" outcome.
      return res.status(200).json({ message: stats.reason || "YouTube ingestion not ready", stats });
    }
    res.json({ message: "YouTube guide ingestion complete", stats });
  } catch (err: any) {
    console.error("YouTube DMO ingestion error:", err);
    res.status(500).json({ message: "YouTube ingestion failed", error: err.message });
  }
});

// Read-model for the admin "Content Ops" page's YouTube ingestion card (mockup §09, decision-maker
// ratified Aug 10 2026): configuration readiness + the most recent dmo_extraction_runs row (kind
// "youtube_ingest"). Absent = "no runs yet", never fabricated (§13).
router.get("/api/admin/dmo/ingest-youtube/last-run", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const lastRun = await getLatestDmoExtractionRun("youtube_ingest");
    res.json({ ready: isYoutubeIngestReady(), lastRun });
  } catch (err: any) {
    console.error("GET /api/admin/dmo/ingest-youtube/last-run error:", err);
    res.status(500).json({ message: "Failed to load last run", error: err.message });
  }
});

// ── Content Ops: extraction & enrichment status (mockup §09, decision-maker ratified Aug 10
// 2026) ──────────────────────────────────────────────────────────────────────────────────────
// Per-guide place-extraction + enrichment counts, for every expert-workspace-visible guide-shaped
// dmo_raw_content row (classifyDmoShape — same rule the warmup sweep and admin-approve hook use),
// plus the latest warmup-sweep run row. Every count is a real query result; a guide with zero
// extracted places is reported honestly as "not yet extracted" or, when the pipeline itself ran a
// live fetch and concluded there was nothing to find, "concluded empty" (isConcludedEmptyMarker)
// — never guessed at, never labeled "failed" without a persisted signal that says so (§13).
router.get("/api/admin/dmo/extraction-status", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const rows = await db
      .select({
        id: dmoRawContent.id,
        name: dmoRawContent.name,
        city: dmoRawContent.city,
        latitude: dmoRawContent.latitude,
        longitude: dmoRawContent.longitude,
        address: dmoRawContent.address,
        description: dmoRawContent.description,
        extractedData: dmoRawContent.extractedData,
        sourceId: dmoRawContent.sourceId,
      })
      .from(dmoRawContent)
      .where(and(eq(dmoRawContent.expertWorkspaceVisible, true), ne(dmoRawContent.status, "rejected")))
      .orderBy(desc(dmoRawContent.createdAt))
      .limit(100);

    const guideRows = rows.filter((r) => classifyDmoShape(r) === "guide");
    const guideIds = guideRows.map((r) => r.id);

    const placeCounts = await getExtractedPlacesCounts(guideIds);

    // Enriched-place counts per content id (enrichment IS NOT NULL) — mirrors
    // getExtractedPlacesCounts' shape but with the enrichment predicate added.
    const enrichedRows = guideIds.length > 0
      ? await db
          .select({ dmoContentId: dmoExtractedPlaces.dmoContentId, cnt: count() })
          .from(dmoExtractedPlaces)
          .where(and(inArray(dmoExtractedPlaces.dmoContentId, guideIds), isNotNull(dmoExtractedPlaces.enrichment)))
          .groupBy(dmoExtractedPlaces.dmoContentId)
      : [];
    const enrichedCounts = new Map(enrichedRows.map((r) => [r.dmoContentId, Number(r.cnt)]));

    // Source domain lookup — one query for every distinct sourceId referenced.
    const sourceIds = Array.from(new Set(guideRows.map((r) => r.sourceId)));
    const sourceRows = sourceIds.length > 0
      ? await db.select({ id: dmoSources.id, domain: dmoSources.domain }).from(dmoSources).where(inArray(dmoSources.id, sourceIds))
      : [];
    const domainById = new Map(sourceRows.map((r) => [r.id, r.domain]));

    const guides = guideRows.map((r) => {
      const placeCount = placeCounts.get(r.id) ?? 0;
      const enrichedCount = enrichedCounts.get(r.id) ?? 0;
      const state: "extracted" | "concluded_empty" | "not_extracted" =
        placeCount > 0 ? "extracted" : isConcludedEmptyMarker(r.extractedData) ? "concluded_empty" : "not_extracted";
      return {
        id: r.id,
        name: r.name,
        city: r.city,
        sourceDomain: domainById.get(r.sourceId) ?? null,
        placeCount,
        enrichedCount,
        state,
      };
    });

    const latestWarmupRun = await getLatestDmoExtractionRun("warmup_sweep");

    res.json({ guides, latestWarmupRun });
  } catch (err: any) {
    console.error("GET /api/admin/dmo/extraction-status error:", err);
    res.status(500).json({ message: "Failed to load extraction status", error: err.message });
  }
});

// ── Optimizer gap-fill ledger (OPTIMIZER_SOURCING_BUILD_SPEC WP-B) ──────────────
// Real-time, market-agnostic sibling of the Kyoto-only content-gap tracker above: every time the
// optimizer/Apply flow could not place a platform (provider_services) match, one row lands in
// `optimizer_gap_fills` (append-only). This is a read-only summary so the decision-maker sees
// exactly what supply to recruit (city × category, counts + a 7-day trend). Admin-gated.

router.get("/api/admin/optimizer/gap-fills", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [rows, sourceTotals] = await Promise.all([
      getGapFillSummary(),
      getGapFillSourceTotals(),
    ]);
    res.json({ rows, sourceTotals });
  } catch (err: any) {
    console.error("Optimizer gap-fill summary error:", err);
    res.status(500).json({ message: "Failed to load optimizer gap fills", error: err.message });
  }
});

// ── Provider health registry ──────────────────────────────────────────────────
// In-memory, process-lifetime-only view of every /api/catalog/* source's last outcome — closes the
// "silent 0 results" theme from the Aug 2026 live probe (Kiwi 401, Tiqets 404, Amadeus/GetTransfer DNS
// failures, SerpAPI 429, Google Places REQUEST_DENIED, etc. all degraded to an indistinguishable empty
// array before this). See server/services/provider-health.service.ts.

router.get("/api/admin/provider-health", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    res.json({ providers: getProviderHealth() });
  } catch (err: any) {
    console.error("Provider health error:", err);
    res.status(500).json({ message: "Failed to load provider health", error: err.message });
  }
});

// ── Integration configuration status ─────────────────────────────────────────
// Real "is this integration configured" checks for the Platform Providers admin page — secret
// PRESENCE only (never values). Previously the page inferred "Connected" from usage/revenue data
// provenance, which showed Fever as connected regardless of credentials and omitted Resend entirely.
// Each check mirrors the exact env gate the corresponding service performs (cited inline).
router.get("/api/admin/integration-status", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const env = process.env;
    const providers: Record<string, { configured: boolean }> = {
      // server/services/ai/* — Anthropic client gate
      anthropic: { configured: !!env.ANTHROPIC_API_KEY },
      // server/services/viator.service.ts: `!!VIATOR_API_KEY`
      viator: { configured: !!env.VIATOR_API_KEY },
      // server/services/booking-com.service.ts: `!!AFFILIATE_ID`
      booking: { configured: !!env.BOOKING_COM_AFFILIATE_ID },
      // 12Go rides via the Travelpayouts network token
      "12go": { configured: !!env.TRAVELPAYOUTS_TOKEN },
      // the Maps billing callers (`@shared/maps-billing`) + client maps
      googlemaps: { configured: !!env.GOOGLE_MAPS_API_KEY },
      // server/services/serp.service.ts
      serpapi: { configured: !!env.SERP_API_KEY },
      // server/services/fever.service.ts: `!!(accountSid && authToken)`
      fever: { configured: !!(env.IMPACT_ACCOUNT_SID && env.IMPACT_AUTH_TOKEN) },
      // server/services/email.service.ts: requires the Resend key plus a from-address
      resend: { configured: !!(resolveResendKey(env).key && (env.EMAIL_FROM_NOREPLY || env.EMAIL_FROM)) },
      // Decommissioned (DECISIONS.md ruling 34, 2026-08-05) — never configured regardless of env.
      amadeus: { configured: false },
    };
    res.json({ providers });
  } catch (err: any) {
    console.error("Integration status error:", err);
    res.status(500).json({ message: "Failed to load integration status", error: err.message });
  }
});

// ── DMO intake approval queue ("B") ──────────────────────────────────────────
// Scraped/DMO content is born hidden from experts (expert_workspace_visible=false). An admin must
// approve raw content INTO the expert library before an expert can curate it or build trips from it.
// This is the intake gate: admin pre-filters what enters the library, distinct from the §10 template
// approval that gates the finished product. Kyoto-scoped (§12).

// List content awaiting admin intake — not yet expert-visible, not rejected/quarantined.
router.get("/api/admin/dmo/intake", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const city = typeof req.query.city === "string" && req.query.city ? req.query.city : "Kyoto";
    const items = await db
      .select()
      .from(dmoRawContent)
      .where(
        and(
          ilike(dmoRawContent.city, city),
          eq(dmoRawContent.expertWorkspaceVisible, false),
          sql`${dmoRawContent.status} NOT IN ('rejected', 'quarantined')`,
        ),
      )
      .orderBy(dmoRawContent.contentType, dmoRawContent.name)
      .limit(200);
    res.json({ city, count: items.length, items });
  } catch (err: any) {
    console.error("DMO intake list error:", err);
    res.status(500).json({ message: "Failed to load DMO intake queue", error: err.message });
  }
});

// Approve raw content INTO the expert library (flip expert_workspace_visible true). Idempotent:
// only transitions rows that are still hidden and not rejected.
router.post("/api/admin/dmo/intake/:id/approve", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [updated] = await db
      .update(dmoRawContent)
      .set({ expertWorkspaceVisible: true, updatedAt: new Date() })
      .where(
        and(
          eq(dmoRawContent.id, req.params.id),
          eq(dmoRawContent.expertWorkspaceVisible, false),
          sql`${dmoRawContent.status} NOT IN ('rejected', 'quarantined')`,
        ),
      )
      .returning();
    if (!updated) return res.status(409).json({ message: "Not pending intake (already approved or rejected)" });
    // Register the approved DMO row into the central content_registry as 'sourced' origin (approach A).
    // Best-effort — never blocks the intake approval. sourced content is expert-only (resolver-gated).
    try {
      const { registerDmoContentById } = await import("../services/dmo-registry-sync.service");
      await registerDmoContentById(updated.id);
    } catch { /* non-blocking */ }
    // Pre-extraction hook (decision-maker ratified, Aug 9 2026, part 1 of 3 — see
    // dmo-place-extraction.service.ts header): fire the place-extraction pipeline the moment a
    // guide-shaped row enters the expert library, so it's already pre-extracted before an expert
    // opens the Research Reader. FIRE-AND-FORGET — the approve response must never wait on an AI
    // call, and a failure here must never fail the approve. The service's own shape gate no-ops
    // for `place`-shaped rows at zero cost, so no classifyDmoShape check is duplicated here.
    void (async () => {
      const { runPlaceExtraction } = await import("../services/dmo-place-extraction.service");
      const outcome = await runPlaceExtraction(updated.id, { source: "admin_approve", actorId: user.id });
      console.log(`[dmo-intake-approve] pre-extraction hook finished for ${updated.id}: ${outcome.status}`);
    })().catch((err) =>
      console.error(`[dmo-intake-approve] pre-extraction hook failed for ${updated.id}:`, err),
    );
    res.json({ message: "Approved into the expert library", item: updated });
  } catch (err: any) {
    console.error("DMO intake approve error:", err);
    res.status(500).json({ message: "Approve failed", error: err.message });
  }
});

// Backfill: register ALL existing dmo_raw_content into the central registry as 'sourced' (idempotent).
router.post("/api/admin/dmo/sync-registry", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const { syncDmoContentToRegistry } = await import("../services/dmo-registry-sync.service");
    const result = await syncDmoContentToRegistry();
    res.json({ message: `Synced DMO content into the central registry`, ...result });
  } catch (err: any) {
    console.error("DMO registry sync error:", err);
    res.status(500).json({ message: "Sync failed", error: err.message });
  }
});

// §16 catalog unification (P7): ingest Travelpayouts network inventory into the central
// affiliate_products + content_registry. Key-gated (§13 — no token ⇒ ready:false, zero writes).
// Body: { city (required), network? } — one network or all. Kyoto-first (§12).
router.post("/api/admin/catalog/ingest", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const city = typeof req.body?.city === "string" ? req.body.city.trim() : "";
  if (!city) return res.status(400).json({ message: "city is required" });
  const network = typeof req.body?.network === "string" ? req.body.network.trim() : "";
  try {
    const svc = await import("../services/catalog-ingest.service");
    const result = network
      ? [await svc.ingestNetwork(network, city)]
      : await svc.ingestAllNetworks(city);
    const ready = result.some(r => r.ready);
    res.json({
      message: ready ? `Ingested catalog inventory for ${city}` : "No Travelpayouts token — nothing ingested (§13 key-gate)",
      ready,
      city,
      results: result,
    });
  } catch (err: any) {
    console.error("Catalog ingest error:", err);
    res.status(500).json({ message: "Ingest failed", error: err.message });
  }
});

// Reject raw content at intake — it never enters the expert library. Stays hidden.
router.post("/api/admin/dmo/intake/:id/reject", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    const [updated] = await db
      .update(dmoRawContent)
      .set({
        status: "rejected",
        expertWorkspaceVisible: false,
        discoverPageVisible: false,
        expertNotes: reason || null,
        updatedAt: new Date(),
      })
      .where(and(eq(dmoRawContent.id, req.params.id), eq(dmoRawContent.expertWorkspaceVisible, false)))
      .returning();
    if (!updated) return res.status(409).json({ message: "Not pending intake (already approved or rejected)" });
    res.json({ message: "Rejected at intake", item: updated });
  } catch (err: any) {
    console.error("DMO intake reject error:", err);
    res.status(500).json({ message: "Reject failed", error: err.message });
  }
});

// ── DMO discover PUBLISH gate (Operation Trailhead LANE T4.2, R-T1-e) ─────────
// The second half of the intake ladder. Intake approve (above) flips
// expert_workspace_visible so an expert can curate the stub. PUBLISH flips
// discover_page_visible so the TRAVELER discover surfaces render it — the
// born-hidden safety (default false) is what keeps scraped content invisible
// until an admin deliberately publishes it here. Eligibility (a reviewed stub:
// already expert-visible, not yet published, not rejected/quarantined) is the
// SINGLE predicate canPublishToDiscover() in shared/discover-stub.ts, and the
// state transition is itself the guard — an atomic conditional UPDATE whose WHERE
// re-asserts every from-state (the §12/§18b posture), so a double-click or a race
// flips exactly one row and the loser is a 409 no-op. Audit-logged.

// Publish ONE reviewed stub to the traveler discover surfaces.
router.post("/api/admin/dmo/publish/:id", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const [updated] = await db
      .update(dmoRawContent)
      .set({ discoverPageVisible: true, publishedAt: new Date(), publishedBy: user.id, updatedAt: new Date() })
      .where(
        and(
          eq(dmoRawContent.id, req.params.id),
          // from-state allow-list == canPublishToDiscover(): reviewed, unpublished, not rejected.
          eq(dmoRawContent.expertWorkspaceVisible, true),
          eq(dmoRawContent.discoverPageVisible, false),
          sql`${dmoRawContent.status} NOT IN ('rejected', 'quarantined')`,
        ),
      )
      .returning();
    if (!updated) {
      return res.status(409).json({
        message: "Not eligible to publish (must be reviewed into the expert library, unpublished, and not rejected)",
      });
    }
    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "dmo_discover_publish",
      resourceType: "dmo_raw_content",
      resourceId: updated.id,
      metadata: { city: updated.city, country: updated.country, contentType: updated.contentType, inventoryClass: updated.inventoryClass },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ message: "Published to Discover", item: updated });
  } catch (err: any) {
    console.error("DMO publish error:", err);
    res.status(500).json({ message: "Publish failed", error: err.message });
  }
});

// Bulk publish per reviewed batch (gated conceptually by Leon's T2.4 review; the admin surface is
// the mechanism). Body: { ids: string[] }. Each id flips through the SAME atomic conditional, so
// an already-published or rejected id is silently skipped, never force-flipped. One audit row per
// id actually flipped.
router.post("/api/admin/dmo/publish-batch", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: any) => typeof x === "string") : [];
  if (ids.length === 0) return res.status(400).json({ message: "ids (non-empty string array) is required" });
  try {
    const publishedIds: string[] = [];
    const skippedIds: string[] = [];
    for (const id of ids) {
      const [updated] = await db
        .update(dmoRawContent)
        .set({ discoverPageVisible: true, publishedAt: new Date(), publishedBy: user.id, updatedAt: new Date() })
        .where(
          and(
            eq(dmoRawContent.id, id),
            eq(dmoRawContent.expertWorkspaceVisible, true),
            eq(dmoRawContent.discoverPageVisible, false),
            sql`${dmoRawContent.status} NOT IN ('rejected', 'quarantined')`,
          ),
        )
        .returning();
      if (updated) {
        publishedIds.push(updated.id);
        await recordAdminAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "dmo_discover_publish",
          resourceType: "dmo_raw_content",
          resourceId: updated.id,
          metadata: { city: updated.city, country: updated.country, contentType: updated.contentType, inventoryClass: updated.inventoryClass, batch: true },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
      } else {
        skippedIds.push(id);
      }
    }
    res.json({ message: `Published ${publishedIds.length} of ${ids.length}`, publishedIds, skippedIds });
  } catch (err: any) {
    console.error("DMO publish-batch error:", err);
    res.status(500).json({ message: "Batch publish failed", error: err.message });
  }
});

// Operation Trailhead T3.5 — manually trigger a resolution PASS over published stubs. The waterfall
// (R-T3-a provider → affiliate → external) is owned by stub-resolution.service.ts; this admin surface
// is only the trigger. Guarded §2 (admin-only). Body: { mode: 'full'|'delta', city?: string }.
//
// ⚑ R-T3-e HARD STOP: the FIRST pass's matches go to Leon as an evidence table BEFORE render consumes
// them (see docs/findings/trailhead-t3-first-pass-dispatch.md). This route is the mechanism; running
// the first pass is gated on the T2.4 verdict + T0. With the shipped config every affiliate program is
// disabled, so a first pass produces only provider matches + an honest external majority.
router.post("/api/admin/dmo/resolve", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const mode = req.body?.mode === "delta" ? "delta" : "full";
  const city = typeof req.body?.city === "string" && req.body.city.trim() ? req.body.city.trim() : undefined;
  try {
    const { runResolutionPass } = await import("../services/stub-resolution.service");
    const result = await runResolutionPass({ mode, city });
    await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "dmo_resolution_pass",
      resourceType: "dmo_raw_content",
      resourceId: result.passId,
      metadata: { mode, city: city ?? null, scanned: result.scanned, changed: result.changed, upgrades: result.upgrades, downgrades: result.downgrades, byClass: result.byClass },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ message: `Resolution pass complete (${mode})`, result });
  } catch (err: any) {
    console.error("DMO resolution pass error:", err);
    res.status(500).json({ message: "Resolution pass failed", error: err.message });
  }
});

router.get("/api/admin/revenue", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const allBookings = await storage.getServiceBookings({});
      const completedBookings = allBookings.filter(b => b.status === "completed");
      const totalRevenue = completedBookings.reduce((sum, b) => sum + parseFloat(b.platformFee || "0"), 0);
      const totalGross = completedBookings.reduce((sum, b) => sum + parseFloat(b.totalAmount || "0"), 0);
      res.json({
        totalRevenue,
        totalGross,
        totalBookings: allBookings.length,
        completedBookings: completedBookings.length,
      });
    } catch (err) {
      console.error("Admin revenue error:", err);
      res.status(500).json({ message: "Failed to fetch revenue" });
    }
  });

  // Admin: the support inbox (ops gap 7, ledger `2026-10-22-support-intake-queue`). List by status, newest first;
  // each row carries `overdue` (null while `support_first_response_hours` is unset), plus the assignable admins.
router.get("/api/admin/contact-submissions", isAuthenticated, requireStaff("contact_submissions"), async (req, res) => {
    try {
      const rawStatus = typeof req.query.status === "string" && req.query.status !== "" ? req.query.status : null;
      if (rawStatus !== null && !isSupportStatus(rawStatus)) {
        return res.status(400).json({ message: `status must be one of ${SUPPORT_STATUSES.join(", ")}` });
      }
      const limit = parseInt(req.query.limit as string) || 50;
      const [list, assignees] = await Promise.all([listSupportSubmissions(rawStatus, limit), listSupportAssignees()]);
      res.json({ ...list, assignees });
    } catch (err) {
      console.error("List contact submissions error:", err);
      res.status(500).json({ message: "Failed to load contact submissions" });
    }
  });

  // Admin: set a submission's status, assignee and note. A `.strict()` pick (§19); an empty body is 400 and changes
  // nothing. Each field sent writes one audit row through `recordAdminDecisionAudit`, after the update commits.
router.patch("/api/admin/contact-submissions/:id", isAuthenticated, requireStaff("contact_submissions"), async (req, res) => {
    const parsed = supportPatchBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        message: "Send at least one of status, assignedAdminId or responseNotes; nothing else is accepted.",
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    try {
      const actor = await getFullAdminUser(getUserId(req)!);
      const actorRole = actor?.role;
      if (!actor || !actorRole) return res.status(401).json({ message: "Authentication required" });
      const body = parsed.data;
      if (body.assignedAdminId && !(await isSupportAssignee(body.assignedAdminId))) {
        return res.status(400).json({ message: "assignedAdminId must be an admin account" });
      }
      const result = await applySupportPatch(req.params.id, body);
      if (!result.ok) return res.status(404).json({ message: "Submission not found" });
      const id = req.params.id;
      const common = {
        actorId: actor.id,
        actorRole,
        resourceType: CONTACT_SUBMISSION_RESOURCE,
        resourceId: id,
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      };
      const warnings: string[] = [];
      const push = (w: string | undefined) => { if (w) warnings.push(w); };
      if (body.status !== undefined) {
        push(await recordAdminDecisionAudit({ ...common, action: SUPPORT_STATUS_ACTION, beforeStatus: result.before.status, afterStatus: result.after.status }));
      }
      if (body.assignedAdminId !== undefined) {
        push(await recordAdminDecisionAudit({
          ...common,
          action: SUPPORT_ASSIGN_ACTION,
          beforeStatus: result.before.assignedAdminId,
          afterStatus: result.after.assignedAdminId,
          targetUserId: result.after.assignedAdminId,
        }));
      }
      if (body.responseNotes !== undefined) {
        push(await recordAdminDecisionAudit({
          ...common,
          action: SUPPORT_NOTE_ACTION,
          beforeStatus: result.before.responseNotes ? "noted" : null,
          afterStatus: result.after.responseNotes ? "noted" : null,
          metadata: { noteLength: result.after.responseNotes?.length ?? 0 },
        }));
      }
      res.json({ ...result.row, ...(warnings.length ? { auditWarning: warnings.join("; ") } : {}) });
    } catch (err) {
      console.error("Update contact submission error:", err);
      res.status(500).json({ message: "Failed to update contact submission" });
    }
  });

  // Admin: Get all expert applications

// GET /api/admin/experts/stripe-restricted
// Returns all experts whose Stripe Connect account is currently in 'restricted' status.
// Restricted experts are automatically excluded from lead routing but may still hold
// active assignments made before the restriction — admin must review and reassign.

router.get("/api/admin/experts/not-routable", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const rows = await listNotRoutableExperts();
      // Gap 9 screens: when each Remind button's 72h cooldown ends (null = can remind now).
      const cooldown = await reminderCooldownEndsAt(rows.map((r) => r.userId));
      const experts = rows.map((r) => ({ ...r, reminderCooldownEndsAt: cooldown.get(r.userId) ?? null }));
      res.json({ count: experts.length, experts });
    } catch (err) {
      console.error("Admin not-routable experts error:", err);
      res.status(500).json({ message: "Failed to fetch experts who are not routable" });
    }
  });

router.get("/api/admin/experts/stripe-restricted", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const restricted = await db
        .select({
          expertFormId: localExpertForms.id,
          userId: localExpertForms.userId,
          firstName: localExpertForms.firstName,
          lastName: localExpertForms.lastName,
          email: localExpertForms.email,
          city: localExpertForms.city,
          stripeAccountId: localExpertForms.stripeAccountId,
          stripeConnectStatus: localExpertForms.stripeConnectStatus,
          status: localExpertForms.status,
          createdAt: localExpertForms.createdAt,
        })
        .from(localExpertForms)
        .where(eq(localExpertForms.stripeConnectStatus, "restricted"))
        .orderBy(desc(localExpertForms.createdAt));

      res.json({
        count: restricted.length,
        experts: restricted,
      });
    } catch (err) {
      console.error("Admin stripe-restricted experts error:", err);
      res.status(500).json({ message: "Failed to fetch restricted experts" });
    }
  });

router.get("/api/admin/expert-applications", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const status = req.query.status as string | undefined;
    const forms = await storage.getLocalExpertForms(status);
    // EXP-OVR.P3: enrich each application with the expert's current commission
    // override so the admin UI can pre-populate the editor.
    const userIds = Array.from(new Set(forms.map(f => f.userId).filter(Boolean)));
    let overrideByUser = new Map<string, { platformFee: string | null; expertShare: string | null }>();
    if (userIds.length > 0) {
      const overrideRows = await getUserCommissionOverrides(userIds);
      overrideByUser = new Map(overrideRows.map(r => [r.id, { platformFee: r.platformFee ?? null, expertShare: r.expertShare ?? null }]));
    }
    // FE-1 (a): the editable override is the platform fee; the expert-share column is shown
    // read-only ("Earner's share — deprecated, read-only").
    const { adminSummaryForForms } = await import("../services/city-knowledge/attempt.service");
    const cityKnowledge = await adminSummaryForForms(forms.map((f) => ({
      id: f.id,
      userId: f.userId,
      expertType: f.expertType ?? null,
      city: f.city ?? null,
    })));
    const enriched = forms.map(f => ({
      ...f,
      commissionOverridePlatformFeePercent: overrideByUser.get(f.userId)?.platformFee ?? null,
      commissionOverrideExpertSharePercent: overrideByUser.get(f.userId)?.expertShare ?? null,
      cityKnowledge: cityKnowledge.get(f.id) ?? null,
    }));
    res.json(enriched);
  });

  // Admin: Update expert application status

router.patch("/api/admin/expert-applications/:id/status", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const { status, rejectionMessage } = req.body;
    const [existing] = await db
      .select({
        status: localExpertForms.status,
        userId: localExpertForms.userId,
        expertType: localExpertForms.expertType,
        city: localExpertForms.city,
      })
      .from(localExpertForms)
      .where(eq(localExpertForms.id, req.params.id));
    const priorStatus = existing?.status;

    // A local expert is not approved for a city without a qualifying city-knowledge pass.
    // Re-saving an application that is already approved does not ask again.
    if (status === "approved" && priorStatus !== "approved" && existing?.userId) {
      const { approvalForForm } = await import("../services/city-knowledge/attempt.service");
      const gate = await approvalForForm({
        expertType: existing.expertType,
        city: existing.city,
        userId: existing.userId,
      });
      if (!gate.allowed) {
        return res.status(409).json({ message: gate.message });
      }
    }

    // ONE account, ONE earning role (ledger `2026-09-04-earn-role-safety`) — checked BEFORE the
    // form-status flip so a refusal leaves the application row untouched. `updateUserRole`
    // asserts the same thing inside its transaction (the guarantee); this is the pre-check that
    // keeps the row from being half-updated. The target user comes from the FORM ROW, never from
    // req.body (§14 — identity is server-derived).
    if (status === "approved" && existing?.userId) {
      const preExpertType = (existing as any).expertType;
      const preRole = (expertTypeEnum as readonly string[]).includes(preExpertType)
        ? preExpertType
        : "expert";
      try {
        await assertUserRoleTransitionAllowed(existing.userId, preRole);
      } catch (err: any) {
        if (err instanceof RoleTransitionError) {
          return res.status(err.statusCode).json({ message: err.message });
        }
        throw err;
      }
    }

    const updated = await storage.updateLocalExpertFormStatus(req.params.id, status, rejectionMessage);
    if (!updated) {
      return res.status(404).json({ message: "Application not found" });
    }
    
    // If approved, update user role based on expert type
    if (status === "approved") {
      // Use the expertType from the form, default to "expert" for backwards compatibility.
      // CLAMP to the known expert-type vocabulary (role-vocabulary audit): users.role must
      // never receive an arbitrary form string — legacy rows carry unvalidated values
      // (e.g. "service_provider"), and copying a crafted value like "admin" verbatim
      // would be privilege escalation. Unknown values fall back to "expert".
      const formExpertType = (updated as any).expertType;
      const role = (expertTypeEnum as readonly string[]).includes(formExpertType)
        ? formExpertType
        : "expert";
      try {
        await updateUserRole(updated.userId, role, {
          actorId: user.id,
          actorRole: user.role,
          reason: "admin_expert_application_approved",
        }, { assignRateCohort: true });
      } catch (err) {
        // Role+audit transaction rolled back — revert the form status too so an
        // approved-but-unprivileged applicant is impossible, and fail loudly.
        console.error("[admin] Expert approval role update failed; reverting form status:", err);
        await storage.updateLocalExpertFormStatus(req.params.id, priorStatus ?? "pending", rejectionMessage).catch((revertErr) => {
          console.error("[admin] CRITICAL: failed to revert form status after role-update failure:", revertErr);
        });
        // The single-earning-role refusal keeps its own status and message so the admin sees WHICH
        // role blocks the approval, not a generic 500 (ledger `2026-09-04-earn-role-safety`).
        if (err instanceof RoleTransitionError) {
          return res.status(err.statusCode).json({ message: err.message });
        }
        return res.status(500).json({ message: "Role update failed; application status was reverted" });
      }

      // The role write above is idempotent and always re-asserted; the one-time messages below go
      // out only when this save ENTERED `approved` — a re-save of an approved application must not
      // congratulate the applicant again (board #905, ledger `2026-09-23-phase2-messages`).
      if (enteredStatus(updated, "approved")) {
        await dispatchProviderEvent(
          "provider.expert-application-decision-follow-ons",
          "expert.application.decision",
          { applicationId: req.params.id, userId: updated.userId, decision: "approved", enteredTerminalStatus: true },
          { applicationId: req.params.id, userId: updated.userId, decision: "approved", enteredTerminalStatus: true },
          async () => {
            // Notify the user to complete Stripe Connect setup
            await insertNotification({
              userId: updated.userId,
              type: "application_approved",
              title: "Application Approved! 🎉",
              message: "Congratulations! Your expert application has been approved. Complete your Stripe Connect setup to start receiving payouts.",
              data: { link: "/expert/money" }, // C8: Earnings module renamed Money (§17); old route redirects
            });

            // Send the applicant a congratulations email with a link to /expert/money
            const [approvedApplicant] = await db
              .select({ email: users.email, firstName: users.firstName })
              .from(users)
              .where(eq(users.id, updated.userId));
            if (approvedApplicant?.email) {
              try {
                const { sendExpertApplicationApprovalEmail } = await import("../services/email.service");
                sendExpertApplicationApprovalEmail({
                  toEmail: approvedApplicant.email,
                  firstName: approvedApplicant.firstName ?? null,
                  applicationId: req.params.id,
                  priorStatus: updated.priorStatus ?? null,
                });
              } catch (err) {
                console.error("[admin] Failed to send expert approval email (non-fatal):", err);
              }
            }
          },
        );
      }
    }

    // If rejected, send the applicant an email with the rejection reason (if any).
    // Guard: only when this save ENTERED `rejected` (read under the row lock) — not on re-saves.
    if (status === "rejected" && enteredStatus(updated, "rejected")) {
      await dispatchProviderEvent(
        "provider.expert-application-decision-follow-ons",
        "expert.application.decision",
        { applicationId: req.params.id, userId: updated.userId, decision: "rejected", enteredTerminalStatus: true },
        { applicationId: req.params.id, userId: updated.userId, decision: "rejected", enteredTerminalStatus: true },
        async () => {
          const [applicant] = await db
            .select({ email: users.email, firstName: users.firstName })
            .from(users)
            .where(eq(users.id, updated.userId));
          if (applicant?.email) {
            try {
              const { sendExpertApplicationRejectionEmail } = await import("../services/email.service");
              sendExpertApplicationRejectionEmail({
                toEmail: applicant.email,
                firstName: applicant.firstName ?? null,
                rejectionMessage: rejectionMessage ?? null,
                applicationId: req.params.id,
                priorStatus: updated.priorStatus ?? null,
              });
            } catch (err) {
              console.error("[admin] Failed to send expert rejection email (non-fatal):", err);
            }
          }
        }
      );
    }

    const { priorStatus: _expertPriorStatus, ...expertForm } = updated;
    res.json(expertForm);
  });

  // Admin: re-score an application's knowledge-proof answers (EX-1). Admin-only; idempotent — it
  // runs the SAME scorer and the SAME single UPDATE (`updateLocalExpertFormKnowledgeScore`) the
  // submit rails use, so a repeat overwrites the score rather than adding a row. Advisory only:
  // it changes no status or approval. No request body is read. Audit-logged.
router.post("/api/admin/expert-applications/:id/rescore", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const [form] = await db
      .select({
        id: localExpertForms.id,
        userId: localExpertForms.userId,
        knowledgeProofAnswers: localExpertForms.knowledgeProofAnswers,
        localityProof: localExpertForms.localityProof,
        city: localExpertForms.city,
      })
      .from(localExpertForms)
      .where(eq(localExpertForms.id, req.params.id))
      .limit(1);
    if (!form) {
      return res.status(404).json({ message: "Application not found" });
    }
    const { scoreKnowledgeProof, KNOWLEDGE_PROOF_QUESTIONS } = await import("../services/expertise-scoring.service");
    const score = await scoreKnowledgeProof(
      (form.knowledgeProofAnswers as any[]) ?? [],
      KNOWLEDGE_PROOF_QUESTIONS,
      form.localityProof ?? null,
      form.city ?? "",
    );
    await storage.updateLocalExpertFormKnowledgeScore(form.id, score);
    const auditWarning = await recordAdminAudit({
      actorId: user.id,
      actorRole: user.role,
      action: "expert_application_rescore",
      resourceType: "local_expert_form",
      resourceId: form.id,
      targetUserId: form.userId,
      metadata: { verdict: score.verdict, overall: score.overall },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ knowledgeScore: score, ...(auditWarning ? { auditWarning } : {}) });
  });

  // Admin: Update rejection reason only (without changing status)
router.patch("/api/admin/expert-applications/:id/rejection-reason", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const schema = z.object({ rejectionMessage: z.string().trim().min(1, "rejectionMessage must be a non-empty string").max(2000, "rejectionMessage must be 2000 characters or fewer") });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(zodErrorBody(parsed.error));
    }
    const { rejectionMessage } = parsed.data;
    const updated = await storage.updateLocalExpertFormRejectionMessage(req.params.id, rejectionMessage);
    if (!updated) {
      return res.status(404).json({ message: "Application not found" });
    }
    await dispatchProviderEvent(
      "provider.expert-rejection-feedback-notification",
      "expert.application.rejection-feedback-updated",
      { applicationId: req.params.id, userId: updated.userId, requestedContext: "rejection-feedback-update" },
      { applicationId: req.params.id, userId: updated.userId, requestedContext: "rejection-feedback-update" },
      () => insertNotification({
        userId: updated.userId,
        type: "rejection_reason_updated",
        title: "Rejection Feedback Updated",
        message: "An admin has updated the feedback on your expert application. Review the new message to understand what you can improve before reapplying.",
        data: { link: "/expert-status" },
      }),
    );
    res.json(updated);
  });

  // ─── Per-expert commission override (EXP-OVR.P3) ──────────────────────────
  // Admin sets/clears the override that commission.ts:resolveCommissionRates
  // reads before falling back to category. Stored value is the expert-share
  // percent (e.g. 80 → expert keeps 80%, platform takes 20%).

router.patch("/api/admin/users/:id/verification", isAuthenticated, async (req, res) => {
  const admin = await getAdminRole(getUserId(req)!);
  if (!admin || !isAdminRole(admin.role)) return res.status(403).json({ message: "Admin access required" });

  const schema = z.object({
    providerVerificationStatus: z.enum(["pending", "verified", "rejected"]).optional(),
    backgroundCheckConfirmed: z.boolean().optional(),
    reason: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });

  const { reason, ...verificationUpdate } = parsed.data;

  // Capture the prior status + recipient BEFORE the update so we only email on an
  // ACTUAL decision change (re-saving an already-verified provider must not re-send).
  const [target] = await db
    .select({ email: users.email, firstName: users.firstName, priorStatus: users.providerVerificationStatus })
    .from(users)
    .where(eq(users.id, req.params.id));
  if (!target) return res.status(404).json({ message: "User not found" });

  await storage.updateProviderVerification(req.params.id, verificationUpdate);
  const updated = await getUserVerificationStatus(req.params.id);
  if (!updated) return res.status(404).json({ message: "User not found" });

  // Fire-and-forget email to the provider when a decision CHANGES to verified/rejected.
  const decision = verificationUpdate.providerVerificationStatus;
  if ((decision === "verified" || decision === "rejected") && decision !== target.priorStatus) {
    const email = target.email;
    if (email) {
      await dispatchProviderEvent(
        "provider.verification-decision-email",
        "provider.verification.decision-changed",
        { userId: req.params.id, email, decision, priorStatus: target.priorStatus },
        { userId: req.params.id, email, decision, priorStatus: target.priorStatus },
        async () => {
          try {
            const { sendVerificationDecisionEmail } = await import("../services/email.service");
            sendVerificationDecisionEmail({
              toEmail: email,
              firstName: target.firstName ?? null,
              decision,
              reason: reason ?? null,
              userId: req.params.id,
              priorStatus: target.priorStatus ?? null,
            }).catch((e: any) => console.error("[email] verification-decision send error:", e?.message));
          } catch (mailErr: any) {
            console.error("[admin verification] email send error (non-fatal):", mailErr.message);
          }
        },
      );
    }
  }

  res.json(updated);
});

// FE-1 (a): the commission-override PATCH body — the platform-fee override and nothing else.
const commissionOverrideBodySchema = z
  .object({ commissionOverridePlatformFeePercent: z.union([z.number(), z.string(), z.null()]).optional() })
  .strict();

router.patch("/api/admin/users/:id/commission-override", isAuthenticated, async (req, res) => {
    const admin = await getFullAdminUser(getUserId(req)!);
    if (!admin || !isAdminRole(admin.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const targetId = req.params.id;
    // FE-1 (a): the override is stated as the PLATFORM FEE. The deprecated expert-share column is
    // read-only — a body that names it is refused, never written. `.strict()` allowlist (§19).
    const parsedOverride = commissionOverrideBodySchema.safeParse(req.body ?? {});
    if (!parsedOverride.success) {
      return res.status(400).json({
        message: "Send commissionOverridePlatformFeePercent (a number in [0, 100], or null). The earner's-share override is deprecated and read-only.",
      });
    }
    const raw = parsedOverride.data.commissionOverridePlatformFeePercent;
    let nextValue: string | null;
    if (raw === null || raw === undefined || raw === "") {
      nextValue = null;
    } else {
      const pct = Number(raw);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return res.status(400).json({ message: "commissionOverridePlatformFeePercent must be a number in [0, 100] or null" });
      }
      nextValue = pct.toFixed(2);
    }
    const before = await getUserCommissionOverride(targetId);
    if (!before) {
      return res.status(404).json({ message: "User not found" });
    }
    await setUserCommissionOverride(targetId, nextValue);
    await insertAccessAuditLog({
      actorId: admin.id,
      actorRole: "admin",
      action: "update_commission_override",
      resourceType: "user",
      resourceId: targetId,
      targetUserId: targetId,
      metadata: { field: "commission_override_platform_fee_percent", previous: before.prev ?? null, next: nextValue },
    });
    res.json({ id: targetId, commissionOverridePlatformFeePercent: nextValue });
  });

  // SH-1 item 12 (ledger `2026-10-19-sh1-test-flag`): the ONE writer of `users.is_test` after sign-up.
  // Admin only, `.strict()` body, audit-logged. A test account's listings leave every public reader and the
  // account is never routed (server/services/test-account.ts). Never client-settable (§19).
router.patch("/api/admin/users/:id/test-flag", isAuthenticated, async (req, res) => {
    const admin = await getFullAdminUser(getUserId(req)!);
    if (!admin || !isAdminRole(admin.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const parsed = z.object({ isTest: z.boolean() }).strict().safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: "Send { isTest: true | false }." });
    }
    const targetId = req.params.id;
    const before = await db.execute(sql`SELECT is_test FROM users WHERE id = ${targetId} LIMIT 1`);
    if (!before.rows?.length) {
      return res.status(404).json({ message: "User not found" });
    }
    const previous = (before.rows[0] as any).is_test ?? null;
    await db.execute(sql`UPDATE users SET is_test = ${parsed.data.isTest}, updated_at = NOW() WHERE id = ${targetId}`);
    await insertAccessAuditLog({
      actorId: admin.id,
      actorRole: "admin",
      action: "update_test_flag",
      resourceType: "user",
      resourceId: targetId,
      targetUserId: targetId,
      metadata: { field: "is_test", previous, next: parsed.data.isTest },
    });
    res.json({ id: targetId, isTest: parsed.data.isTest });
  });

  // === Provider Application Routes ===
  
  // Get current user's provider application

router.get("/api/admin/provider-applications", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !staffHasPermission(user.role, "approvals")) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const status = req.query.status as string | undefined;
    const forms = await storage.getServiceProviderForms(status);
    // Slice 0: a market-scoped role sees only the applications in its assigned markets (Phase 0 F3).
    const scope = await actorMarketScope({ id: user.id, role: user.role });
    res.json(scope === "all" ? forms : forms.filter((f: any) => scopeCovers(scope, marketForProviderFormRow(f))));
  });

  // Admin: Get active platform service providers with their services

router.get("/api/admin/platform-service-providers", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    // Get approved provider forms
    const approvedForms = await getApprovedProviderForms();

    // For each provider, fetch their services and user info
    const enriched = await Promise.all(approvedForms.map(async (form: any) => {
      const providerUser = await getProviderUserInfo(form.userId);
      const services = await getProviderServicesForUser(form.userId);

      const totalBookings = services.reduce((s, sv) => s + (sv.bookingsCount ?? 0), 0);
      const totalRevenue = services.reduce((s, sv) => s + parseFloat(sv.totalRevenue ?? "0"), 0);
      const activeServices = services.filter(sv => sv.status === "active").length;

      return {
        ...form,
        user: providerUser ? { id: providerUser.id, name: [providerUser.firstName, providerUser.lastName].filter(Boolean).join(" "), email: providerUser.email, profileImageUrl: providerUser.profileImageUrl } : null,
        providerVerificationStatus: providerUser?.providerVerificationStatus ?? "pending",
        backgroundCheckConfirmed: providerUser?.backgroundCheckConfirmed ?? false,
        stripeAccountId: providerUser?.stripeAccountId ?? null,
        stripeAccountStatus: providerUser?.stripeAccountStatus ?? null,
        canReceivePayments: providerUser?.canReceivePayments ?? false,
        services, totalBookings, totalRevenue, activeServices,
      };
    }));

    // Gap 9 screens: the provider row's Remind button reads the same 72h cooldown as the experts list.
    const cooldown = await reminderCooldownEndsAt(enriched.map((p: any) => p.userId).filter(Boolean));
    res.json(enriched.map((p: any) => ({ ...p, reminderCooldownEndsAt: cooldown.get(p.userId) ?? null })));
  });

  // Admin: Get count of providers missing Stripe Connect setup
router.get("/api/admin/providers/stripe-incomplete-count", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const approvedForms = await getApprovedProviderForms();
    let count = 0;
    for (const form of approvedForms) {
      const providerUser = await getProviderUserInfo(form.userId);
      if (!providerUser?.stripeAccountStatus || providerUser.stripeAccountStatus !== "complete") {
        count++;
      }
    }
    res.json({ count });
  });

  // Admin: Stripe Connect reminder. Notification row + one audit row. No email.
  // A routable expert, or a provider already set up for payouts, is 409 with neither row.
  // The expert and provider routes share adminRemindStripeConnect (72h cooldown).
async function postStripeConnectReminder(req: any, res: any, earnerKind: "expert" | "provider") {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const target = await storage.getUser(req.params.userId);
    const roleOk = earnerKind === "expert" ? isExpertRole(target?.role) : isProviderRole(target?.role);
    if (!target || !roleOk) {
      return res.status(404).json({ message: "Account not found" });
    }
    const sent = await adminRemindStripeConnect({
      ...(await decisionActor(req)),
      targetUserId: target.id,
      targetRole: target.role,
      earnerKind,
    });
    if (!sent.ok) {
      return res.status(sent.status).json({ message: sent.message });
    }
    res.json(sent.auditWarning ? { ok: true, auditWarning: sent.auditWarning } : { ok: true });
  }

router.post("/api/admin/experts/:userId/remind-stripe", isAuthenticated, async (req, res) => {
    await postStripeConnectReminder(req, res, "expert");
  });

router.post("/api/admin/providers/:userId/remind-stripe", isAuthenticated, async (req, res) => {
    await postStripeConnectReminder(req, res, "provider");
  });

  // Admin: Update provider application status

router.patch("/api/admin/provider-applications/:id/status", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !staffHasPermission(user.role, "approvals")) {
      return res.status(403).json({ message: "Admin access required" });
    }
    // Slice 0: outside the actor's markets this application does not exist for them (one 404).
    if (!(await staffMayActOn({ id: user.id, role: user.role }, await marketForProviderForm(req.params.id)))) {
      return res.status(404).json({ message: "Application not found" });
    }
    const { status, rejectionMessage } = req.body;
    // Slice 0, ruling 1: a staff approval waits for the owner's sign-off (platform_settings.provider_signoff_required_for).
    // The status is untouched; the owner's own approval through this same route flips it.
    if (status === "approved" && approvalWaitsForOwner(user.role, await readProviderSignoffSetting())) {
      const stamp = await stampProviderFormStaffApproval(req.params.id, user.id);
      if (!stamp.stamped) return res.status(409).json({ message: "This application is not waiting for an approval", code: "not_waiting" });
      const warning = await recordAdminAudit({
        actorId: user.id,
        actorRole: user.role ?? "unknown",
        action: "provider_application.staff_approve",
        resourceType: "service_provider_form",
        resourceId: req.params.id,
        metadata: { awaitingOwnerSignoff: true },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });
      return res.status(202).json({ awaitingOwnerSignoff: true, ...(warning ? { auditWarning: warning } : {}) });
    }
    const [existingProviderForm] = await db
      .select({ status: serviceProviderForms.status, userId: serviceProviderForms.userId })
      .from(serviceProviderForms)
      .where(eq(serviceProviderForms.id, req.params.id));
    const priorProviderStatus = existingProviderForm?.status;

    // ONE account, ONE earning role (ledger `2026-09-04-earn-role-safety`) — see the expert
    // handler above; same pre-check, same shared predicate, target user read from the FORM ROW.
    if (status === "approved" && existingProviderForm?.userId) {
      try {
        await assertUserRoleTransitionAllowed(existingProviderForm.userId, "service_provider");
      } catch (err: any) {
        if (err instanceof RoleTransitionError) {
          return res.status(err.statusCode).json({ message: err.message });
        }
        throw err;
      }
    }

    const updated = await storage.updateServiceProviderFormStatus(req.params.id, status, rejectionMessage);
    if (!updated) {
      return res.status(404).json({ message: "Application not found" });
    }
    
    // If approved, update user role to service_provider
    if (status === "approved") {
      try {
        await updateUserRole(updated.userId, "service_provider", {
          actorId: user.id,
          actorRole: user.role ?? "unknown",
          reason: "admin_provider_application_approved",
        });
      } catch (err) {
        // Role+audit transaction rolled back — revert the form status too so an
        // approved-but-unprivileged provider is impossible, and fail loudly.
        console.error("[admin] Provider approval role update failed; reverting form status:", err);
        await storage.updateServiceProviderFormStatus(req.params.id, priorProviderStatus ?? "pending", rejectionMessage).catch((revertErr) => {
          console.error("[admin] CRITICAL: failed to revert provider form status after role-update failure:", revertErr);
        });
        // Same as the expert handler: surface the single-earning-role refusal verbatim.
        if (err instanceof RoleTransitionError) {
          return res.status(err.statusCode).json({ message: err.message });
        }
        return res.status(500).json({ message: "Role update failed; application status was reverted" });
      }
      // One-time messages only on ENTRY into `approved` (board #905) — the role write stays.
      if (enteredStatus(updated, "approved")) {
        await dispatchProviderEvent(
          "provider.provider-application-decision-follow-ons",
          "provider.application.decision",
          { applicationId: req.params.id, userId: updated.userId, decision: "approved", enteredTerminalStatus: true },
          { applicationId: req.params.id, userId: updated.userId, decision: "approved", enteredTerminalStatus: true },
          async () => {
            // Notify the user to complete Stripe Connect setup
            await insertNotification({
              userId: updated.userId,
              type: "application_approved",
              title: "Application Approved! 🎉",
              message: "Congratulations! Your provider application has been approved. Complete your Stripe Connect setup to start receiving payouts.",
              // C9: provider Earnings module renamed Money (§17) — /provider/earnings redirects here.
              data: { link: "/provider/money" },
            });
            // Send approval email (fire-and-forget)
            const providerUser = await storage.getUser(updated.userId);
            if (providerUser?.email) {
              const { sendProviderApplicationApprovalEmail } = await import("../services/email.service");
              sendProviderApplicationApprovalEmail({
                toEmail: providerUser.email,
                firstName: providerUser.firstName ?? null,
                applicationId: req.params.id,
                priorStatus: updated.priorStatus ?? null,
              });
            }
          },
        );
      }
    }

    // Only on ENTRY into `rejected` (board #905): a re-save must not re-send the notice or the email.
    // Changing the feedback on an already-rejected application is the separate rejection-reason
    // route, which re-sends by design.
    if (status === "rejected" && enteredStatus(updated, "rejected")) {
      await dispatchProviderEvent(
        "provider.provider-application-decision-follow-ons",
        "provider.application.decision",
        { applicationId: req.params.id, userId: updated.userId, decision: "rejected", enteredTerminalStatus: true },
        { applicationId: req.params.id, userId: updated.userId, decision: "rejected", enteredTerminalStatus: true },
        async () => {
          // Notify the user in-app
          await insertNotification({
            userId: updated.userId,
            type: "application_rejected",
            title: "Application Not Approved",
            message: rejectionMessage
              ? `Your provider application was not approved. Feedback: ${rejectionMessage}`
              : "Unfortunately, your provider application was not approved at this time. You can review the feedback and reapply when you're ready.",
            data: { link: "/provider-status", rejectionMessage: rejectionMessage ?? null },
          });
          // Send rejection email (fire-and-forget)
          const providerUser = await storage.getUser(updated.userId);
          if (providerUser?.email) {
            const { sendProviderApplicationRejectionEmail } = await import("../services/email.service");
            sendProviderApplicationRejectionEmail({
              toEmail: providerUser.email,
              firstName: providerUser.firstName ?? null,
              rejectionMessage: rejectionMessage ?? null,
              applicationId: req.params.id,
              priorStatus: updated.priorStatus ?? null,
            });
          }
        },
      );
    }

    const { priorStatus: _providerPriorStatus, ...providerForm } = updated;
    res.json(providerForm);
  });

  // Admin: Update provider application rejection reason only (without changing status)
router.patch("/api/admin/provider-applications/:id/rejection-reason", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const schema = z.object({ rejectionMessage: z.string().trim().min(1, "rejectionMessage must be a non-empty string").max(2000, "rejectionMessage must be 2000 characters or fewer") });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(zodErrorBody(parsed.error));
    }
    const { rejectionMessage } = parsed.data;
    const updated = await storage.updateServiceProviderFormRejectionMessage(req.params.id, rejectionMessage);
    if (!updated) {
      return res.status(404).json({ message: "Application not found" });
    }
    await dispatchProviderEvent(
      "provider.provider-rejection-feedback-follow-ons",
      "provider.application.rejection-feedback-updated",
      { applicationId: req.params.id, userId: updated.userId, requestedContext: "rejection-feedback-update" },
      { applicationId: req.params.id, userId: updated.userId, requestedContext: "rejection-feedback-update" },
      async () => {
        await insertNotification({
          userId: updated.userId,
          type: "rejection_reason_updated",
          title: "Rejection Feedback Updated",
          message: "An admin has updated the feedback on your provider application. Review the new message to understand what you can improve before reapplying.",
          data: { link: "/provider-status" },
        });
        // Send updated rejection feedback email (fire-and-forget)
        const providerUser = await storage.getUser(updated.userId);
        if (providerUser?.email) {
          const { sendProviderApplicationRejectionEmail } = await import("../services/email.service");
          sendProviderApplicationRejectionEmail({
            toEmail: providerUser.email,
            firstName: providerUser.firstName ?? null,
            rejectionMessage: rejectionMessage,
            applicationId: req.params.id,
          });
        }
      },
    );
    res.json(updated);
  });

  // GET /api/expert/application-status — user-facing live step status for expert applicants

router.post("/api/admin/service-templates", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const { title, description, suggestedPrice, sortOrder } = req.body;
      if (!title) {
        return res.status(400).json({ message: "title is required" });
      }
      const categoryRow = await resolveOrCreateItineraryPlanningCategory();
      const esoRow = await createExpertServiceOfferingRow({
        categoryId:  categoryRow.id,
        name:        sanitizeText(title) as string,
        description: sanitizeText(description ?? null),
        price:       suggestedPrice ?? "0",
        isDefault:   true,
        sortOrder:   sortOrder ?? 0,
      });
      // Return ServiceTemplate-compatible shape so existing admin UIs don't break
      res.status(201).json({
        id:               esoRow.id,
        title:            esoRow.name,
        description:      esoRow.description,
        categoryId:       null,
        serviceType:      null,
        deliveryMethod:   null,
        deliveryTimeframe: null,
        suggestedPrice:   esoRow.price,
        requirements:     null,
        whatIncluded:     null,
        isActive:         esoRow.isDefault ?? true,
        sortOrder:        esoRow.sortOrder,
        createdAt:        esoRow.createdAt,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create template" });
    }
  });

  // Update template (admin only)

router.patch("/api/admin/service-templates/:id", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = sanitizeStringFields(insertServiceTemplateSchema.partial().parse(req.body));
      const updated = await storage.updateServiceTemplate(req.params.id, input);
      if (!updated) {
        return res.status(404).json({ message: "Template not found" });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update template" });
    }
  });

  // Delete template (admin only - soft delete)

router.delete("/api/admin/service-templates/:id", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    await storage.deleteServiceTemplate(req.params.id);
    res.status(204).send();
  });

  // === Role-Scoped Expert Templates (ESO platform rows) ===

  // GET /api/admin/expert-templates
  // Returns all platform templates (expertId IS NULL) from expert_service_offerings.
  // Accepts optional ?role= filter to scope to a specific expert role.

router.get("/api/admin/expert-templates", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const roleFilter = req.query.role as string | undefined;

      const rows = await getAllExpertServiceOfferings();

      // Apply role filter in JS (simpler than Postgres array operator for admin use)
      const filtered = roleFilter
        ? rows.filter((r) =>
            r.targetRoles == null ||
            (r.targetRoles as string[]).includes(roleFilter)
          )
        : rows;

      const templates = filtered.map((o) => ({
        id: o.id,
        title: o.name,
        description: o.description,
        price: o.price,
        sortOrder: o.sortOrder,
        createdAt: o.createdAt,
        targetRoles: (o.targetRoles as string[] | null) ?? [],
      }));

      res.json(templates);
    } catch (err) {
      console.error("Error fetching admin expert templates:", err);
      res.status(500).json({ message: "Failed to fetch templates" });
    }
  });

  // PATCH /api/admin/expert-templates/:id/roles
  // Update the targetRoles array on a platform template.
  // Pass { targetRoles: ["local_expert", "travel_expert"] } — empty array = all roles.

router.patch("/api/admin/expert-templates/:id/roles", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { targetRoles } = req.body;
      if (!Array.isArray(targetRoles)) {
        return res.status(400).json({ message: "targetRoles must be an array" });
      }

      const VALID_ROLES = ["local_expert", "travel_expert", "event_planner", "executive_assistant"];
      const invalid = (targetRoles as string[]).filter((r) => !VALID_ROLES.includes(r));
      if (invalid.length > 0) {
        return res.status(400).json({ message: `Invalid roles: ${invalid.join(", ")}` });
      }

      const updated = await updateExpertServiceOfferingRoles(req.params.id, targetRoles.length > 0 ? targetRoles : null);

      if (!updated) {
        return res.status(404).json({ message: "Template not found" });
      }

      res.json({
        id: updated.id,
        title: updated.name,
        targetRoles: (updated.targetRoles as string[] | null) ?? [],
      });
    } catch (err) {
      console.error("Error updating expert template roles:", err);
      res.status(500).json({ message: "Failed to update template roles" });
    }
  });

  // === Admin Service Category Management ===

  // Get all categories with subcategories

router.get("/api/admin/categories", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const type = req.query.type as string | undefined;
    const categories = await storage.getServiceCategories(type);
    const subcategories = await storage.getAllServiceSubcategories();
    
    // Attach subcategories to each category
    const categoriesWithSubs = categories.map(cat => ({
      ...cat,
      subcategories: subcategories.filter(sub => sub.categoryId === cat.id)
    }));
    res.json(categoriesWithSubs);
  });

  // Get single category

router.get("/api/admin/categories/:id", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const category = await storage.getServiceCategoryById(req.params.id);
    if (!category) {
      return res.status(404).json({ message: "Category not found" });
    }
    const subcategories = await storage.getServiceSubcategories(req.params.id);
    res.json({ ...category, subcategories });
  });

  // Create category (admin only)

router.post("/api/admin/categories", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertServiceCategorySchema.parse(req.body);

      // ── R2 (fee-ledger lane): a category may NEVER be created without a commission band ──────
      // Layer 1 of the two-layer guard (ruling 35); layer 2 is the NOT NULL added by migration 180.
      // The resolver is fail-loud by design (no silent fallback rate, ever — D0/R2), so a bandless
      // category is not a degraded state, it is a category whose bookings throw at checkout.
      if (!input.commissionBandKey) {
        return res.status(400).json({
          error: "category_requires_commission_band",
          message:
            "commission_band_key is required: a category cannot exist without a commission band (R2). " +
            "Pick one of the provider bands (limited | moderate | commercial | premium).",
        });
      }
      const createBandRow = await validateCommissionBand(input.commissionBandKey);
      if (!createBandRow) {
        return res.status(400).json({
          error: "commission_band_not_found",
          message: `commission_band_key='${input.commissionBandKey}' does not match any fee_bands row.`,
        });
      }
      if (!createBandRow.is_active) {
        return res.status(400).json({
          error: "commission_band_inactive",
          message: `commission_band_key='${input.commissionBandKey}' is inactive in fee_bands.`,
        });
      }

      const category = await storage.createServiceCategory(input);
      res.status(201).json(category);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create category" });
    }
  });

  // Update category (admin only)
  // Phase 8.2: includes footgun validation for the billing-aware fields
  // (commission_band_key, insurance_band, risk_profile, etc.). A category
  // cannot be saved with a commission_band_key that doesn't reference an
  // active percent band; an explicit NULL is permitted only when the
  // platform-wide default_commission_band_key inheritance fallback is itself
  // a valid active band. Edits are audit-logged.

router.patch("/api/admin/categories/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getFullAdminUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertServiceCategorySchema.partial().parse(req.body);

      // ── Phase 8.2 footgun validation ────────────────────────────────────
      if ("commissionBandKey" in input) {
        const newBandKey = input.commissionBandKey;
        if (newBandKey === null || newBandKey === "" || newBandKey === undefined) {
          // ── R2 (fee-ledger lane): clearing the band is no longer a legal operation ───────────
          // This branch previously permitted "explicit inheritance" — clearing the column and
          // letting platform_settings.default_commission_band_key stand in. R2 ends that: a
          // category must never exist without a band, and migration 180 backs it with NOT NULL, so
          // a clear would now fail at the DB anyway. Rejecting here turns a 500 into a typed 400
          // and states the rule. (The inheritance HELPER stays for the settings surface that reads
          // the default; it is only this write path that may no longer produce a bandless row.)
          return res.status(400).json({
            error: "category_requires_commission_band",
            message:
              "commission_band_key cannot be cleared: a category cannot exist without a commission " +
              "band (R2). Pick an explicit band (limited | moderate | commercial | premium) instead " +
              "of inheriting a platform default.",
          });
        } else {
          // Explicit band — validate it exists, is active, rate_type='percent'.
          const bandRow = await validateCommissionBand(newBandKey);
          if (!bandRow) {
            return res.status(400).json({
              error: "commission_band_not_found",
              message: `commission_band_key='${newBandKey}' does not match any fee_bands row.`,
            });
          }
          if (!bandRow.is_active) {
            return res.status(400).json({
              error: "commission_band_inactive",
              message: `Band '${newBandKey}' exists but is inactive — activate it before pinning a category to it.`,
            });
          }
          if (bandRow.rate_type !== "percent") {
            return res.status(400).json({
              error: "commission_band_wrong_type",
              message: `Band '${newBandKey}' is rate_type='${bandRow.rate_type}', expected 'percent' for a commission band.`,
            });
          }
        }
      }

      if ("insuranceBand" in input && input.insuranceBand !== null && input.insuranceBand !== undefined) {
        const ib = Number(input.insuranceBand);
        if (!Number.isInteger(ib) || ib < 1 || ib > 4) {
          return res.status(400).json({
            error: "invalid_insurance_band",
            message: "insurance_band must be 1, 2, 3, or 4 (Premium escalation per §5.2).",
          });
        }
      }

      if ("riskProfile" in input && input.riskProfile !== null && input.riskProfile !== undefined) {
        if (!["low", "moderate", "high"].includes(String(input.riskProfile))) {
          return res.status(400).json({
            error: "invalid_risk_profile",
            message: "risk_profile must be 'low' | 'moderate' | 'high'.",
          });
        }
      }

      // ── Snapshot before for audit ────────────────────────────────────────
      const before = await storage.getServiceCategoryById(req.params.id);
      const updated = await storage.updateServiceCategory(req.params.id, input);
      if (!updated) {
        return res.status(404).json({ message: "Category not found" });
      }

      // Audit-log changes to billing-aware fields.
      const billingFields = [
        "commissionBandKey", "insuranceBand", "riskProfile", "requiresBackgroundCheck",
        "sourceType", "launchTier", "affiliatePartnerKey", "categoryKey",
      ] as const;
      const changedBilling = before
        ? billingFields.filter(f => (input as any)[f] !== undefined && (before as any)[f] !== (input as any)[f])
        : [];
      if (changedBilling.length > 0) {
        await recordAdminAudit({
          actorId: userId,
          actorRole: user.role,
          action: "service_category_billing_update",
          resourceType: "service_category",
          resourceId: req.params.id,
          metadata: {
            changed: changedBilling,
            before: Object.fromEntries(changedBilling.map(f => [f, (before as any)?.[f] ?? null])),
            after: Object.fromEntries(changedBilling.map(f => [f, (input as any)[f] ?? null])),
          },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
      }

      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update category" });
    }
  });

  // Delete category (admin only)

router.delete("/api/admin/categories/:id", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    await storage.deleteServiceCategory(req.params.id);
    res.status(204).send();
  });

  // Create subcategory (admin only)

router.post("/api/admin/categories/:categoryId/subcategories", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const category = await storage.getServiceCategoryById(req.params.categoryId);
      if (!category) {
        return res.status(404).json({ message: "Category not found" });
      }
      const input = insertServiceSubcategorySchema.parse({ ...req.body, categoryId: req.params.categoryId });
      const subcategory = await storage.createServiceSubcategory(input);
      res.status(201).json(subcategory);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to create subcategory" });
    }
  });

  // Update subcategory (admin only)

router.patch("/api/admin/subcategories/:id", isAuthenticated, async (req, res) => {
    try {
      const user = await getFullAdminUser(getUserId(req)!);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const input = insertServiceSubcategorySchema.partial().parse(req.body);
      const updated = await storage.updateServiceSubcategory(req.params.id, input);
      if (!updated) {
        return res.status(404).json({ message: "Subcategory not found" });
      }
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(zodErrorBody(err));
      }
      res.status(500).json({ message: "Failed to update subcategory" });
    }
  });

  // Delete subcategory (admin only)

router.delete("/api/admin/subcategories/:id", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    await storage.deleteServiceSubcategory(req.params.id);
    res.status(204).send();
  });

  // Seed 15 core categories (admin only - run once)

router.post("/api/admin/seed-categories", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    
    const coreCategories = [
      { name: "Photography & Videography", slug: "photography-videography", description: "Portrait, event, engagement, family, architectural photography and travel videos, drone footage", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["portfolio", "insurance"], priceRange: { min: 150, max: 1000 }, sortOrder: 1 , commissionBandKey: "limited" },
      { name: "Transportation & Logistics", slug: "transportation-logistics", description: "Private drivers, airport transfers, day trips, specialty transport", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["license", "insurance", "vehicle_registration"], priceRange: { min: 50, max: 800 }, sortOrder: 2 , commissionBandKey: "commercial" },
      { name: "Food & Culinary", slug: "food-culinary", description: "Private chefs, cooking lessons, meal prep, sommelier services, food tours", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["culinary_credentials", "food_handler_license"], priceRange: { min: 100, max: 600 }, sortOrder: 3 , commissionBandKey: "moderate" },
      { name: "Childcare & Family", slug: "childcare-family", description: "Babysitters, nannies, kids activity coordinators, family assistants", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["background_check", "cpr_certification", "references"], priceRange: { min: 20, max: 150 }, sortOrder: 4 , commissionBandKey: "moderate" },
      { name: "Tours & Experiences", slug: "tours-experiences", description: "Tour guides, walking tours, museum tours, adventure guides, cultural experiences", categoryType: "hybrid", verificationRequired: true, requiredDocuments: ["tour_guide_license", "insurance"], priceRange: { min: 100, max: 500 }, sortOrder: 5 , commissionBandKey: "limited" },
      { name: "Personal Assistance", slug: "personal-assistance", description: "Travel companions, personal concierge, executive assistants", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["background_check", "references", "first_aid"], priceRange: { min: 100, max: 300 }, sortOrder: 6 , commissionBandKey: "limited" },
      { name: "TaskRabbit Services", slug: "taskrabbit-services", description: "Handyman, delivery, cleaning, property management", categoryType: "service_provider", verificationRequired: false, requiredDocuments: [], priceRange: { min: 30, max: 200 }, sortOrder: 7 , commissionBandKey: "moderate" },
      { name: "Health & Wellness", slug: "health-wellness", description: "Fitness instructors, massage therapists, yoga teachers, wellness coaches", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["certification", "insurance"], priceRange: { min: 50, max: 200 }, sortOrder: 8 , commissionBandKey: "moderate" },
      { name: "Beauty & Styling", slug: "beauty-styling", description: "Hair stylists, makeup artists, personal stylists", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 75, max: 300 }, sortOrder: 9 , commissionBandKey: "limited" },
      { name: "Pets & Animals", slug: "pets-animals", description: "Pet sitters, dog walkers, animal experience guides", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["references"], priceRange: { min: 25, max: 100 }, sortOrder: 10 , commissionBandKey: "moderate" },
      { name: "Events & Celebrations", slug: "events-celebrations", description: "Event coordinators, florists, bakers, party planners", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 100, max: 1500 }, sortOrder: 11 , commissionBandKey: "moderate" },
      { name: "Technology & Connectivity", slug: "technology-connectivity", description: "Tech support, social media management, photography editing", categoryType: "service_provider", verificationRequired: false, requiredDocuments: [], priceRange: { min: 50, max: 150 }, sortOrder: 12 , commissionBandKey: "commercial" },
      { name: "Language & Translation", slug: "language-translation", description: "Translators, interpreters, language tutors", categoryType: "hybrid", verificationRequired: true, requiredDocuments: ["certification", "references"], priceRange: { min: 50, max: 200 }, sortOrder: 13 , commissionBandKey: "commercial" },
      { name: "Specialty Services", slug: "specialty-services", description: "Wedding coordinators, relocation specialists, legal/visa assistants", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["license", "insurance"], priceRange: { min: 200, max: 2000 }, sortOrder: 14 , commissionBandKey: "moderate" },
      // FP-1 / A1: `categoryKey` mirrors server/seed-categories.ts — the provider offering picker's
      // catch-all (service_offering_types.custom_other_offering) points at 'custom_other', and a row
      // created without it leaves the wizard's derived-category lock unresolvable and Publish
      // permanently disabled. Keep the two lists in step.
      { name: "Custom / Other", slug: "custom-other", categoryKey: "custom_other", description: "Custom service requests, user-suggested categories", categoryType: "service_provider", verificationRequired: true, requiredDocuments: [], priceRange: { min: 0, max: 0 }, sortOrder: 15 , commissionBandKey: "moderate" },
      // New categories from comprehensive directory
      { name: "Lodging & Accommodation", slug: "lodging-accommodation", description: "Vacation rentals, B&Bs, homestays, glamping, houseboat rentals, room hosts", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["property_license", "insurance"], priceRange: { min: 50, max: 1000 }, sortOrder: 16 , commissionBandKey: "commercial" },
      { name: "Music & Performance", slug: "music-performance", description: "Live musicians, bands, DJs, string quartets, vocalists, ceremony musicians, music instructors", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 100, max: 2000 }, sortOrder: 17 , commissionBandKey: "moderate" },
      { name: "Entertainment", slug: "entertainment", description: "Comedians, magicians, acrobats, fire performers, caricature artists, game coordinators, kids entertainers", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 100, max: 1500 }, sortOrder: 18 , commissionBandKey: "moderate" },
      { name: "Floral & Decoration", slug: "floral-decoration", description: "Florists, floral designers, balloon artists, event stylists, backdrop designers, centerpiece designers", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 100, max: 3000 }, sortOrder: 19 , commissionBandKey: "limited" },
      { name: "Arts & Crafts Instruction", slug: "arts-crafts-instruction", description: "Painting, pottery, jewelry making, dance, calligraphy, woodworking, drawing, photography instruction", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio", "certification"], priceRange: { min: 50, max: 300 }, sortOrder: 20 , commissionBandKey: "moderate" },
      { name: "Companionship & Assistance", slug: "companionship-assistance", description: "Travel companions, local friends, shopping assistants, elderly and child travel companions, day-of coordinators", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["background_check", "references"], priceRange: { min: 50, max: 400 }, sortOrder: 21 , commissionBandKey: "moderate" },
      { name: "Rental Services", slug: "rental-services", description: "Bicycle, car, scooter, boat, camping, beach equipment, sports equipment, costume and baby equipment rentals", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["insurance", "business_license"], priceRange: { min: 20, max: 500 }, sortOrder: 22 , commissionBandKey: "moderate" },
      { name: "Cultural & Educational", slug: "cultural-educational", description: "Cultural ambassadors, history lecturers, etiquette consultants, wedding officiants, archaeologist guides", categoryType: "hybrid", verificationRequired: true, requiredDocuments: ["credentials", "references"], priceRange: { min: 50, max: 500 }, sortOrder: 23 , commissionBandKey: "moderate" },
      { name: "Attire & Fashion", slug: "attire-fashion", description: "Wedding dress designers, tailors, tuxedo rental, wardrobe stylists, jewelry rental and accessories", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 50, max: 2000 }, sortOrder: 24 , commissionBandKey: "moderate" },
      { name: "Safety & Security", slug: "safety-security", description: "Personal security guards, safety consultants, first aid trainers, crowd control specialists", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["license", "certification", "insurance"], priceRange: { min: 100, max: 500 }, sortOrder: 25 , commissionBandKey: "moderate" },
      { name: "Business & Professional", slug: "business-professional", description: "Notaries, legal consultants, real estate consultants, permit coordinators, immigration consultants", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["license", "credentials"], priceRange: { min: 100, max: 1000 }, sortOrder: 26 , commissionBandKey: "moderate" },
      { name: "Technical Services", slug: "technical-services", description: "Audio engineers, lighting technicians, sound systems, LED screen operators, projection mapping, visual effects", categoryType: "service_provider", verificationRequired: false, requiredDocuments: ["portfolio"], priceRange: { min: 100, max: 2000 }, sortOrder: 27 , commissionBandKey: "moderate" },
      { name: "Restaurants & Dining", slug: "restaurants-dining", description: "Restaurants, dining experiences, private dining, food and drink venues", categoryType: "service_provider", verificationRequired: true, requiredDocuments: ["business_license", "food_handler_license"], priceRange: { min: 20, max: 500 }, sortOrder: 28 , commissionBandKey: "moderate" },
    ];
    
    const created = [];
    for (const cat of coreCategories) {
      try {
        const existing = await storage.getServiceCategoryBySlug(cat.slug);
        if (!existing) {
          const newCat = await storage.createServiceCategory(cat as any);
          created.push(newCat);
        }
      } catch (err) {
        console.error(`Failed to create category ${cat.name}:`, err);
      }
    }
    
    res.json({ message: `Created ${created.length} categories`, categories: created });
  });

  // === Enhanced Expert Services Routes ===

  // Get all expert service categories with offerings (public)


  // Ruling 112 / R3 (Run-2 finding): the review-decision NOTIFICATION promise, kept. The wizard
  // says "you'll be notified when it's been looked at" — these writers make that true for every
  // decision arm (born-approval, rejection, edit-review apply/discard). Durable at-most-once via
  // dedupe_key (migration 209's partial UNIQUE); a 23505 means the notification already exists.
  async function notifyListingDecision(opts: {
    userId: string;
    type: string;
    title: string;
    message: string;
    serviceId: string;
    dedupeKey: string;
  }): Promise<void> {
    try {
      await dispatchProviderEvent(
        "provider.listing-review-decision-notification",
        "provider.listing-review.decision-notification",
        {
          userId: opts.userId,
          serviceId: opts.serviceId,
          dedupeKey: opts.dedupeKey,
          requestedContext: "listing-review-decision-notification",
        },
        {
          userId: opts.userId,
          serviceId: opts.serviceId,
          dedupeKey: opts.dedupeKey,
          requestedContext: "listing-review-decision-notification",
        },
        () => storage.createNotification({
          userId: opts.userId,
          type: opts.type,
          title: opts.title,
          message: opts.message,
          relatedId: opts.serviceId,
          relatedType: "provider_service",
          dedupeKey: opts.dedupeKey,
        } as any),
      );
    } catch (err: any) {
      const pgCode = err?.code ?? err?.cause?.code;
      if (pgCode !== "23505") {
        console.error("[notifyListingDecision] failed (non-fatal):", err);
      }
    }
  }

router.get("/api/admin/provider-services/pending", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !staffHasPermission(user.role, "approvals")) {
      return res.status(403).json({ message: "Admin access required" });
    }
    // Slice 0: a market-scoped role's queue is its assigned markets only (Phase 0 F3).
    const pendingScope = await actorMarketScope({ id: user.id, role: user.role });
    const inScope = async <T extends { id: string }>(rows: T[]): Promise<T[]> => {
      if (pendingScope === "all") return rows;
      const kept: T[] = [];
      for (const r of rows) if (scopeCovers(pendingScope, await marketForListing(r.id))) kept.push(r);
      return kept;
    };
    const services = await inScope(await storage.getProviderServiceListingsByStatus("submitted"));
    // Ruling 112 Q8 (CLAUDE.md §23): EDIT REVIEWS share this queue — approved listings whose
    // identity edit waits in pending_changes. The live listing is untouched while it waits;
    // the card carries `editReview: true` + the staged patch so the admin sees exactly what
    // would change.
    const editReviews = await inScope(await storage.getEditReviewServiceListings());
    // Flag only (Architect, Oct 23, 2026). Hits are computed on this read and not stored.
    // A staged name is included so an edit review shows the wording that would go live.
    res.json([
      ...editReviews.map((item) => ({
        ...item,
        bannedWording: listingBannedWording({
          serviceName: item.title,
          description: item.description,
          pendingChanges: item.pendingChanges,
        }),
      })),
      ...services.map((item) => ({
        ...item,
        bannedWording: listingBannedWording({
          serviceName: item.title,
          description: item.description,
        }),
      })),
    ]);
  });

  // Admin: Approve custom service

router.post("/api/admin/provider-services/:id/approve", isAuthenticated, async (req, res) => {
    try {
      const adminId = getUserId(req)!;
      const user = await getFullAdminUser(adminId);
      if (!user || !staffHasPermission(user.role, "approvals")) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const service = await storage.getProviderServiceListingById(req.params.id);
      if (!service || !(await staffMayActOn({ id: user.id, role: user.role }, await marketForListing(req.params.id)))) {
        return res.status(404).json({ message: "Custom service not found" });
      }

      // Ruling 112 Q8 (CLAUDE.md §23): approving an EDIT REVIEW applies the staged identity
      // patch to the live row (atomic conditional on edit_review_status='pending' — a double
      // click is one effect). The listing was approved all along; nothing was ever taken down.
      const fullRow = await storage.getProviderServiceById(req.params.id);
      if (fullRow && (fullRow as any).editReviewStatus === "pending") {
        const applied = await storage.applyPendingChanges(req.params.id, adminId);
        await recordAdminAudit({
          actorId: adminId,
          actorRole: user.role ?? "unknown",
          action: "provider_service_edit_review_approve",
          resourceType: "provider_service",
          resourceId: req.params.id,
          metadata: { appliedKeys: Object.keys(((fullRow as any).pendingChanges ?? {}) as object) },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
        await notifyListingDecision({
          userId: (fullRow as any).userId,
          type: "listing_edit_approved",
          title: "Your listing edit was approved",
          message: `The changes you submitted for "${(fullRow as any).serviceName}" are now live.`,
          serviceId: req.params.id,
          dedupeKey: `service:${req.params.id}:edit-approved:${Date.now()}`,
        });
        return res.json(applied ?? fullRow);
      }

      if (service.status !== "submitted") {
        return res.status(400).json({ message: "Can only approve submitted services" });
      }

      // Slice 0, ruling 1: a staff approval waits for the owner's sign-off; the owner's own approval below publishes.
      if (approvalWaitsForOwner(user.role, await readProviderSignoffSetting())) {
        const stamp = await stampListingStaffApproval(req.params.id, adminId);
        if (!stamp.stamped) return res.status(409).json({ message: "This listing is not waiting for an approval", code: "not_waiting" });
        const warning = await recordAdminAudit({
          actorId: adminId,
          actorRole: user.role ?? "unknown",
          action: "provider_service.staff_approve",
          resourceType: "provider_service",
          resourceId: req.params.id,
          metadata: { awaitingOwnerSignoff: true },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
        return res.status(202).json({ awaitingOwnerSignoff: true, ...(warning ? { auditWarning: warning } : {}) });
      }

      // QA_PUNCH_LIST.md P0 / DECISIONS.md ruling 53's amending ruling — option (B): admin
      // approval always records the approval (preserves the admin's review work) but only
      // goes publicly live when the LISTING OWNER (service.expertId, NEVER adminId — the
      // acting admin's own verification is irrelevant here) already satisfies the publish
      // predicate. An unverified owner's listing lands approved+draft — held, not live;
      // go-live then follows automatically the next time the owner completes verification
      // (activateVerificationHeldListings, wired at the verification write paths).
      const ownerVerification = await resolvePublishVerification(service.expertId);
      const approved = await storage.approveProviderServiceListing(req.params.id, adminId, ownerVerification.ok);

      // Ruling 112 / R3: keep the wizard's promise — the owner hears about the decision.
      await notifyListingDecision({
        userId: service.expertId,
        type: "listing_approved",
        title: "Your listing was approved",
        message: ownerVerification.ok
          ? `"${service.title}" is approved and live — travelers can find and book it now.`
          : `"${service.title}" is approved. It goes live automatically once your verification completes.`,
        serviceId: req.params.id,
        dedupeKey: `service:${req.params.id}:approved`,
      });

      // ESO promotion was using expert_id / external_id columns dropped in migration 013.
      // Expert-owned services now live in provider_services; no ESO write needed here.

      await recordAdminAudit({
        actorId: adminId,
        actorRole: user.role ?? "unknown",
        action: "provider_service_approve",
        resourceType: "provider_service",
        resourceId: req.params.id,
        metadata: {},
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });

      res.json(approved);
    } catch (err) {
      console.error("Error approving custom service:", err);
      res.status(500).json({ message: "Failed to approve custom service" });
    }
  });

  // Admin: Reject custom service

router.post("/api/admin/provider-services/:id/reject", isAuthenticated, async (req, res) => {
    try {
      const adminId = getUserId(req)!;
      const user = await getFullAdminUser(adminId);
      if (!user || !staffHasPermission(user.role, "approvals")) {
        return res.status(403).json({ message: "Admin access required" });
      }
      // Slice 0: outside the actor's markets the listing does not exist for them (one 404).
      if (!(await staffMayActOn({ id: user.id, role: user.role }, await marketForListing(req.params.id)))) {
        return res.status(404).json({ message: "Custom service not found" });
      }

      const { reason } = req.body;
      if (!reason) {
        return res.status(400).json({ message: "Rejection reason is required" });
      }

      const service = await storage.getProviderServiceListingById(req.params.id);
      if (!service) {
        return res.status(404).json({ message: "Custom service not found" });
      }

      // Ruling 112 Q8 (CLAUDE.md §23): rejecting an EDIT REVIEW discards the staged patch —
      // the live listing stays approved exactly as it was. Never touches approval_status.
      const fullRowReject = await storage.getProviderServiceById(req.params.id);
      if (fullRowReject && (fullRowReject as any).editReviewStatus === "pending") {
        const discarded = await storage.discardPendingChanges(req.params.id);
        await recordAdminAudit({
          actorId: adminId,
          actorRole: user.role ?? "unknown",
          action: "provider_service_edit_review_reject",
          resourceType: "provider_service",
          resourceId: req.params.id,
          metadata: { reason, discardedKeys: Object.keys(((fullRowReject as any).pendingChanges ?? {}) as object) },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
        await notifyListingDecision({
          userId: (fullRowReject as any).userId,
          type: "listing_edit_rejected",
          title: "Your listing edit was not approved",
          message: `The changes you submitted for "${(fullRowReject as any).serviceName}" were not approved: ${reason}. Your live listing is unchanged.`,
          serviceId: req.params.id,
          dedupeKey: `service:${req.params.id}:edit-rejected:${Date.now()}`,
        });
        return res.json(discarded ?? fullRowReject);
      }

      if (service.status !== "submitted") {
        return res.status(400).json({ message: "Can only reject submitted services" });
      }

      const rejected = await storage.rejectProviderServiceListing(req.params.id, adminId, reason);

      // Ruling 112 / R3: rejection is a decision too — say it, with the reason.
      await notifyListingDecision({
        userId: service.expertId,
        type: "listing_rejected",
        title: "Your listing was not approved",
        message: `"${service.title}" was not approved: ${reason}. Edit it and resubmit when ready.`,
        serviceId: req.params.id,
        dedupeKey: `service:${req.params.id}:rejected`,
      });

      await recordAdminAudit({
        actorId: adminId,
        actorRole: user.role ?? "unknown",
        action: "provider_service_reject",
        resourceType: "provider_service",
        resourceId: req.params.id,
        metadata: { reason },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });

      res.json(rejected);
    } catch (err) {
      console.error("Error rejecting custom service:", err);
      res.status(500).json({ message: "Failed to reject custom service" });
    }
  });

  // === Expert Templates (Income Streams) ===
  
  // Get all published templates (public)

router.get("/api/admin/destination-events/pending", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const events = await storage.getPendingDestinationEvents();
    res.json(events);
  });

  // Admin: Approve destination event

router.post("/api/admin/destination-events/:id/approve", isAuthenticated, async (req, res) => {
    try {
      const adminId = getUserId(req)!;
      const user = await getFullAdminUser(adminId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const event = await storage.getDestinationEventById(req.params.id);
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }
      if (event.status !== "pending") {
        return res.status(400).json({ message: "Can only approve pending events" });
      }

      const approved = await storage.approveDestinationEvent(req.params.id, adminId);
      res.json(approved);
    } catch (err) {
      console.error("Error approving destination event:", err);
      res.status(500).json({ message: "Failed to approve event" });
    }
  });

  // Admin: Reject destination event

router.post("/api/admin/destination-events/:id/reject", isAuthenticated, async (req, res) => {
    try {
      const adminId = getUserId(req)!;
      const user = await getFullAdminUser(adminId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { reason } = req.body;
      if (!reason) {
        return res.status(400).json({ message: "Rejection reason is required" });
      }

      const event = await storage.getDestinationEventById(req.params.id);
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }
      if (event.status !== "pending") {
        return res.status(400).json({ message: "Can only reject pending events" });
      }

      const rejected = await storage.rejectDestinationEvent(req.params.id, adminId, reason);
      res.json(rejected);
    } catch (err) {
      console.error("Error rejecting destination event:", err);
      res.status(500).json({ message: "Failed to reject event" });
    }
  });

  // Get single service by ID (public - for booking page)

router.get("/api/admin/data/location-summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      // flights RETIRED from this summary (migration 176 dropped flight_cache — it was
      // writerless since the Amadeus drop and this only ever counted an empty table).
      const { eventData, hotelData, activityData } = await getLocationSummaryData();

      const totals = {
        events: eventData.reduce((sum: number, e: any) => sum + e.count, 0),
        hotels: hotelData.reduce((sum: number, h: any) => sum + h.count, 0),
        activities: activityData.reduce((sum: number, a: any) => sum + a.count, 0),
      };

      res.json({
        events: eventData,
        hotels: hotelData,
        activities: activityData,
        totals,
      });
    } catch (error) {
      console.error("[Admin] Location summary error:", error);
      res.status(500).json({ error: "Failed to get location summary" });
    }
  });

  // Manually refresh all cities (admin only)

  // Row 272 (Architect, Oct 28 and Oct 29, 2026; ledger `2026-10-29-affiliate-reconciliation-post`): a POST,
  // because getReconciliationView runs matchRecords, which writes affiliate_earnings (matched status, partner
  // reference, report data) and, on an exact report-token match, the linked expert_earnings amount. Period
  // and partner come from the JSON body.
router.post("/api/admin/affiliate/reconciliation", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const body = (req.body ?? {}) as { period?: unknown; partner?: unknown };
      const period = typeof body.period === "string" && body.period !== "" ? body.period : "this_month";
      const partner = typeof body.partner === "string" && body.partner !== "" ? body.partner : undefined;
      const validPeriods = ["this_month", "last_month", "last_90_days"];
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Use: this_month, last_month, last_90_days" });
      }

      const { affiliateReconciliationService } = await import("../services/affiliate-reconciliation.service");
      const result = await dispatchPaymentTrigger(
        "payments.affiliate-admin-reconciliation-view",
        "admin.affiliate.reconciliation_view.requested",
        { adminAuthorized: true, period, partner },
        {},
        () => affiliateReconciliationService.getReconciliationView(period, partner),
      );
      res.json(result);
    } catch (error: any) {
      console.error("[Reconciliation] Error:", error);
      res.status(500).json({ message: "Failed to get reconciliation data", error: error.message });
    }
  });

  // Admin: Update reconciliation status for an earnings row

router.patch("/api/admin/affiliate/reconciliation/:earningId", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { earningId } = req.params;
      const { status, notes, partnerReferenceId } = req.body;
      const validStatuses = ["unmatched", "matched", "disputed", "written_off"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }

      const { affiliateReconciliationService } = await import("../services/affiliate-reconciliation.service");
      await affiliateReconciliationService.updateReconciliationStatus(earningId, status, notes, partnerReferenceId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[Reconciliation] Update error:", error);
      res.status(500).json({ message: "Failed to update reconciliation status", error: error.message });
    }
  });

  // Get products for a specific location (for itinerary integration)

router.get("/api/admin/content/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const summary = await storage.getContentTrackingSummary();
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get content summary", error: error.message });
    }
  });

  // Get all content registry entries (admin only)

router.get("/api/admin/content/registry", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { status, contentType, ownerId, flagged, provider, limit, offset } = req.query;
      const content = await storage.getContentRegistry({
        status: status as string,
        contentType: contentType as string,
        ownerId: ownerId as string,
        flagged: flagged === 'true',
        provider: provider as string,
        limit: limit ? parseInt(limit as string) : 50,
        offset: offset ? parseInt(offset as string) : 0,
      });

      res.json(content);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get content registry", error: error.message });
    }
  });

  // Get distinct affiliate providers present in the content registry

router.get("/api/admin/content/providers", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const providers = await storage.getAffiliateProviders();
      res.json(providers);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get providers", error: error.message });
    }
  });

  // Get content by tracking number

router.get("/api/admin/content/:trackingNumber", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { trackingNumber } = req.params;
      const content = await storage.getContentByTrackingNumber(trackingNumber);
      if (!content) {
        return res.status(404).json({ message: "Content not found" });
      }

      // Get related data
      const versions = await storage.getContentVersions(trackingNumber);
      const flags = await storage.getContentFlags(trackingNumber);
      const invoices = await storage.getInvoicesByTrackingNumber(trackingNumber);

      res.json({
        content,
        versions,
        flags,
        invoices,
      });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get content details", error: error.message });
    }
  });

  // Register new content (manual registration via API)

router.post("/api/admin/content/register", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { contentType, contentId, ownerId, title, description, status, metadata } = req.body;

      if (!contentType || !contentId) {
        return res.status(400).json({ message: "contentType and contentId are required" });
      }

      // Auto-generate tracking number for manual API registration
      const trackingNumber = await storage.generateTrackingNumber('TRV');

      const content = await storage.registerContent({
        trackingNumber,
        contentType,
        contentId,
        ownerId,
        title,
        description,
        status: status || 'published',
        metadata: metadata || {},
      });

      res.json(content);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to register content", error: error.message });
    }
  });

  // Get moderation queue (flagged content)

router.get("/api/admin/content/moderation/queue", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const queue = await storage.getModerationQueue();
      res.json(queue);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get moderation queue", error: error.message });
    }
  });

  // Moderate content

router.post("/api/admin/content/:trackingNumber/moderate", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { trackingNumber } = req.params;
      const { action, notes } = req.body;

      if (!['approve', 'suspend', 'delete'].includes(action)) {
        return res.status(400).json({ message: "Invalid action. Must be: approve, suspend, or delete" });
      }

      const result = await storage.moderateContent(
        trackingNumber,
        userId,
        action,
        notes
      );

      if (!result) {
        return res.status(404).json({ message: "Content not found" });
      }

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to moderate content", error: error.message });
    }
  });

  // Flag content

router.get("/api/admin/content/flags/pending", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const flags = await storage.getPendingFlags();
      res.json(flags);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get pending flags", error: error.message });
    }
  });

  // Resolve flag (admin only)

router.post("/api/admin/content/flags/:flagId/resolve", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { flagId } = req.params;
      const { resolution } = req.body;

      if (!resolution) {
        return res.status(400).json({ message: "resolution is required" });
      }

      const result = await storage.resolveFlag(flagId, userId, resolution);
      if (!result) {
        return res.status(404).json({ message: "Flag not found" });
      }

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to resolve flag", error: error.message });
    }
  });

  // ============================================================
  // ADMIN SERVICES REGISTRY
  // ============================================================


router.get("/api/admin/services/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const all = await storage.getAllProviderServices();
      const byStatus: Record<string, number> = {};
      let totalRevenue = 0;
      let totalBookings = 0;
      let featuredCount = 0;
      for (const s of all) {
        const sKey = s.status ?? "unknown";
        byStatus[sKey] = (byStatus[sKey] || 0) + 1;
        totalRevenue += parseFloat(s.totalRevenue ?? "0");
        totalBookings += s.bookingsCount ?? 0;
        if (s.isFeatured) featuredCount++;
      }
      res.json({
        total: all.length,
        byStatus,
        totalRevenue,
        totalBookings,
        featuredCount,
        averageRating: all.length > 0
          ? all.reduce((sum, s) => sum + parseFloat(s.averageRating ?? "0"), 0) / all.filter(s => s.averageRating).length
          : 0,
      });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to fetch services summary", error: err.message });
    }
  });


router.get("/api/admin/services", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const { status, search, category } = req.query;
      const all = await storage.getAllProviderServices();

      const providerIds = Array.from(new Set(all.map(s => s.userId)));
      const providerRows = providerIds.length > 0
        ? await getUsersBasicByIds(providerIds)
        : [];
      const providerMap = Object.fromEntries(providerRows.map(p => [p.id, p]));

      // ── FP-1 / B10 (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1) ──────────────────────────
      // VISIBILITY ONLY — zero behavior change to any charge. A listing with no category (every
      // property, room and bundle the Workstation builders create) resolves no
      // service_categories.commission_band_key, so the resolver falls through to the configured
      // platform default band. Nothing surfaced that anywhere; an admin reviewing a catalog could
      // not see which listings were on a default band. This annotates the row with the BAND KEY
      // and whether it resolved — never a rate, never a percentage, and it does not participate in
      // resolution (§8/§18: the fee lanes own rates and amounts; this read touches neither).
      const catBandRows = await db
        .select({ id: serviceCategories.id, commissionBandKey: serviceCategories.commissionBandKey })
        .from(serviceCategories);
      const bandByCategoryId = new Map(catBandRows.map((c) => [c.id, c.commissionBandKey ?? null]));

      let services = all.map(s => ({
        ...s,
        providerName: providerMap[s.userId]
          ? `${providerMap[s.userId].firstName ?? ""} ${providerMap[s.userId].lastName ?? ""}`.trim() || providerMap[s.userId].email
          : "Unknown",
        providerEmail: providerMap[s.userId]?.email,
        commissionBand: (() => {
          const bandKey = s.categoryId ? (bandByCategoryId.get(s.categoryId) ?? null) : null;
          return {
            resolved: !!bandKey,
            bandKey,
            reason: bandKey
              ? null
              : s.categoryId
                ? "category has no commission band — platform default applies"
                : "no category — platform default commission band applies",
          };
        })(),
      }));

      if (status && status !== "all") services = services.filter(s => s.status === status);
      if (category && category !== "all") services = services.filter(s => s.categoryId === category);
      if (search) {
        const q = (search as string).toLowerCase();
        services = services.filter(s =>
          s.serviceName.toLowerCase().includes(q) ||
          (s.providerName as string).toLowerCase().includes(q) ||
          s.trackingNumber?.toLowerCase().includes(q) ||
          s.location?.toLowerCase().includes(q)
        );
      }

      services.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
      res.json(services);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to fetch services", error: err.message });
    }
  });


async function decisionActor(req: any): Promise<{
  actorId: string;
  actorRole: string;
  ipAddress: string | null;
  userAgent: string | null;
}> {
  const actorId = getUserId(req)!;
  const actor = await storage.getUser(actorId);
  return {
    actorId,
    actorRole: actor?.role ?? "unknown",
    ipAddress: req.ip ?? null,
    userAgent: req.get?.("user-agent") ?? null,
  };
}

router.patch("/api/admin/services/:id/status", isAuthenticated, requireStaff("listing_status"), async (req, res) => {
    try {
      const { status } = req.body;
      if (!["active", "paused", "draft", "suspended"].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }
      const existing = await getProviderServiceById(req.params.id);
      if (!existing) return res.status(404).json({ message: "Service not found" });
      const updated = await updateProviderServiceStatus(req.params.id, status);
      if (!updated) return res.status(404).json({ message: "Service not found" });
      const auditWarning = await recordAdminDecisionAudit({
        ...(await decisionActor(req)),
        action: LISTING_STATUS_ACTION,
        resourceType: PROVIDER_SERVICE_RESOURCE,
        resourceId: req.params.id,
        targetUserId: existing.userId,
        beforeStatus: existing.status ?? null,
        afterStatus: updated.status ?? null,
      });
      res.json(auditWarning ? { ...updated, auditWarning } : updated);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to update service status", error: err.message });
    }
  });


router.patch("/api/admin/services/:id/featured", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const { isFeatured } = req.body;
      const existing = await getProviderServiceById(req.params.id);
      if (!existing) return res.status(404).json({ message: "Service not found" });
      const updated = await updateProviderServiceFeatured(req.params.id, Boolean(isFeatured));
      if (!updated) return res.status(404).json({ message: "Service not found" });
      const auditWarning = await recordAdminDecisionAudit({
        ...(await decisionActor(req)),
        action: LISTING_FEATURED_ACTION,
        resourceType: PROVIDER_SERVICE_RESOURCE,
        resourceId: req.params.id,
        targetUserId: existing.userId,
        beforeStatus: featuredDecisionStatus(existing.isFeatured),
        afterStatus: featuredDecisionStatus(updated.isFeatured),
      });
      res.json(auditWarning ? { ...updated, auditWarning } : updated);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to update featured status", error: err.message });
    }
  });


router.patch("/api/admin/services/:id/affinity-tags", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const { contentAffinityTags } = req.body;
      if (!Array.isArray(contentAffinityTags)) {
        return res.status(400).json({ message: "contentAffinityTags must be an array" });
      }

      const validTags = [
        "hotel_arrival", "photo_shoot", "restaurant_visit", "cultural_attraction",
        "wellness_experience", "nightlife", "hiking_outdoor", "wedding_proposal", "general_logistics",
      ];
      const sanitized: string[] = contentAffinityTags.filter((t: any) => typeof t === "string" && validTags.includes(t));

      const existing = await getProviderServiceById(req.params.id);
      if (!existing) return res.status(404).json({ message: "Service not found" });
      const updated = await updateProviderServiceAffinityTags(req.params.id, sanitized);
      if (!updated) return res.status(404).json({ message: "Service not found" });
      const auditWarning = await recordAdminDecisionAudit({
        ...(await decisionActor(req)),
        action: LISTING_AFFINITY_TAGS_ACTION,
        resourceType: PROVIDER_SERVICE_RESOURCE,
        resourceId: req.params.id,
        targetUserId: existing.userId,
        beforeStatus: tagListDecisionStatus(existing.contentAffinityTags),
        afterStatus: tagListDecisionStatus(updated.contentAffinityTags),
      });
      res.json(auditWarning ? { ...updated, auditWarning } : updated);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to update affinity tags", error: err.message });
    }
  });


router.delete("/api/admin/services/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const row = await getProviderServiceById(req.params.id);
      if (!row) return res.status(404).json({ message: "Service not found" });

      // Financial-history guard: service_bookings.service_id is ON DELETE CASCADE, so a
      // hard delete would silently destroy historical bookings (and the platform_fee
      // snapshots the revenue dashboard sums). If any bookings reference this service,
      // soft-delete instead — mark it suspended so it disappears from public surfaces
      // while every historical record keeps its reference intact.
      //
      // Runs in a single transaction with the service row locked FOR UPDATE: a booking
      // INSERT takes a FK KEY SHARE lock on this row, which conflicts with FOR UPDATE,
      // so a concurrent checkout blocks until we commit — it can never slip a booking
      // in between the count and the delete (post-delete it fails the FK honestly).
      const outcome = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${req.params.id} FOR UPDATE`);
        const [{ bookingCount }] = await tx
          .select({ bookingCount: sql<number>`count(*)::int` })
          .from(serviceBookings)
          .where(eq(serviceBookings.serviceId, req.params.id));
        if (bookingCount > 0) {
          await tx
            .update(providerServices)
            .set({ status: "suspended", updatedAt: new Date() })
            .where(eq(providerServices.id, req.params.id));
          return { softDeleted: true as const, bookingCount };
        }
        await tx.delete(providerServices).where(eq(providerServices.id, req.params.id));
        return { softDeleted: false as const, bookingCount: 0 };
      });

      const auditWarning = await recordAdminDecisionAudit({
        ...(await decisionActor(req)),
        action: LISTING_DELETE_ACTION,
        resourceType: PROVIDER_SERVICE_RESOURCE,
        resourceId: req.params.id,
        targetUserId: row.userId,
        beforeStatus: row.status ?? null,
        afterStatus: outcome.softDeleted ? "suspended" : "deleted",
        metadata: { softDeleted: outcome.softDeleted, bookingCount: outcome.bookingCount },
      });

      if (outcome.softDeleted) {
        return res.json({
          ok: true,
          softDeleted: true,
          message: `Service has ${outcome.bookingCount} booking(s) — it was archived (suspended) instead of deleted so booking history stays intact.`,
          ...(auditWarning ? { auditWarning } : {}),
        });
      }
      res.json({ ok: true, ...(auditWarning ? { auditWarning } : {}) });
    } catch (err: any) {
      // Migration 151 (§17): bundle_components.component_service_id is ON DELETE RESTRICT —
      // a service inside a bundle can't be deleted until removed from it. Surface the FK
      // violation (23503) as an honest 409 naming the bundle(s), not an opaque 500.
      if ((err?.code ?? err?.cause?.code) === "23503") {
        const inBundles = await db
          .select({ serviceName: providerServices.serviceName })
          .from(bundleComponents)
          .innerJoin(providerServices, eq(bundleComponents.bundleServiceId, providerServices.id))
          .where(eq(bundleComponents.componentServiceId, req.params.id));
        if (inBundles.length > 0) {
          return res.status(409).json({
            message: "This service is part of a bundle — remove it from the bundle(s) before deleting it.",
            bundles: inBundles.map((r) => r.serviceName),
          });
        }
      }
      res.status(500).json({ message: "Failed to delete service", error: err.message });
    }
  });

  // === Content Invoices API ===

  // Create invoice for content

router.post("/api/admin/invoices", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { trackingNumber, customerId, providerId, invoiceType, amount, currency, taxAmount, discountAmount, notes, dueDate } = req.body;

      if (!trackingNumber || !invoiceType || !amount) {
        return res.status(400).json({ message: "trackingNumber, invoiceType, and amount are required" });
      }

      const totalAmount = amount + (taxAmount || 0) - (discountAmount || 0);

      const invoice = await storage.createContentInvoice({
        invoiceNumber: `INV-${trackingNumber}`,
        trackingNumber,
        customerId,
        providerId,
        invoiceType,
        amount,
        currency: currency || 'USD',
        taxAmount: taxAmount || 0,
        discountAmount: discountAmount || 0,
        totalAmount,
        notes,
        dueDate: dueDate ? new Date(dueDate) : undefined,
      });

      res.json(invoice);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to create invoice", error: error.message });
    }
  });

  // Get invoice by number

router.get("/api/admin/invoices/:invoiceNumber", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { invoiceNumber } = req.params;
      const invoice = await storage.getContentInvoice(invoiceNumber);

      if (!invoice) {
        return res.status(404).json({ message: "Invoice not found" });
      }

      res.json(invoice);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get invoice", error: error.message });
    }
  });

  // Update invoice status

router.patch("/api/admin/invoices/:invoiceNumber/status", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { invoiceNumber } = req.params;
      const { status, paymentReference } = req.body;

      if (!status) {
        return res.status(400).json({ message: "status is required" });
      }

      const result = await storage.updateInvoiceStatus(invoiceNumber, status, paymentReference);
      if (!result) {
        return res.status(404).json({ message: "Invoice not found" });
      }

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to update invoice status", error: error.message });
    }
  });

  // Get invoices by customer

router.get("/api/admin/ai-usage/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { startDate, endDate } = req.query;
      const start = startDate ? new Date(startDate as string) : undefined;
      const end = endDate ? new Date(endDate as string) : undefined;

      const summary = await aiUsageService.getSummary(start, end);
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get AI usage summary", error: error.message });
    }
  });

  // Get daily AI usage for charts

router.get("/api/admin/ai-usage/daily", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const days = parseInt(req.query.days as string) || 30;
      const dailyUsage = await aiUsageService.getDailyUsage(days);
      res.json(dailyUsage);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get daily AI usage", error: error.message });
    }
  });

  // Get recent AI usage logs

router.get("/api/admin/ai-usage/logs", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await aiUsageService.getRecentLogs(limit);
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get AI usage logs", error: error.message });
    }
  });

  // Get AI pricing info

router.get("/api/admin/ai-usage/pricing", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      res.json({
        providers: {
          anthropic: {
            models: {
              'claude-3-sonnet': { input: 300, output: 1500 },
              'claude-3-opus': { input: 1500, output: 7500 },
            },
            note: "Prices in cents per 1M tokens"
          }
        },
        lastUpdated: "2026-01-27"
      });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get pricing info", error: error.message });
    }
  });

router.get("/api/admin/ai/circuit-breaker", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { getCircuitBreakerState } = await import("../utils/requestDeduplication");
      const state = getCircuitBreakerState();

      res.json({
        ...state,
        retryAfterSeconds: state.open && state.openedAt
          ? Math.max(0, Math.ceil((state.recoveryWindowMs - (Date.now() - state.openedAt)) / 1000))
          : null,
        checkedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get circuit breaker state", error: error.message });
    }
  });

  // External API Usage Tracking (Amadeus, etc.)

router.get("/api/admin/api-usage/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { apiUsageService } = await import('../services/api-usage.service');
      const summary = await apiUsageService.getUsageSummary(30);
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get API usage summary", error: error.message });
    }
  });


router.get("/api/admin/api-usage/daily", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { apiUsageService } = await import('../services/api-usage.service');
      const daily = await apiUsageService.getDailyUsage(30);
      res.json(daily);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get daily API usage", error: error.message });
    }
  });


router.get("/api/admin/api-usage/logs", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { apiUsageService } = await import('../services/api-usage.service');
      const logs = await apiUsageService.getRecentLogs(100);
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get API usage logs", error: error.message });
    }
  });


router.get("/api/admin/api-usage/pricing", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { apiUsageService } = await import('../services/api-usage.service');
      const pricing = apiUsageService.getPricingInfo();
      res.json(pricing);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get API pricing info", error: error.message });
    }
  });

  // === Revenue Tracking Endpoints ===

  // Admin unified revenue dashboard

router.get("/api/admin/revenue/dashboard", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { revenueTrackingService } = await import('../services/revenue-tracking.service');
      const dashboard = await withQueryTimer(
        "admin-revenue-dashboard",
        () => revenueTrackingService.getUnifiedDashboard(),
        (req.user as any)?.role
      );
      res.json(dashboard);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get revenue dashboard", error: error.message });
    }
  });

  // Platform revenue summary with filters

router.get("/api/admin/revenue/summary", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const startDate = req.query.startDate ? new Date(String(req.query.startDate)) : undefined;
      const endDate = req.query.endDate ? new Date(String(req.query.endDate)) : undefined;
      
      const summary = await storage.getPlatformRevenueSummary(startDate, endDate);
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get revenue summary", error: error.message });
    }
  });

  // Platform revenue transactions list

router.get("/api/admin/revenue/transactions", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const startDate = req.query.startDate ? new Date(String(req.query.startDate)) : undefined;
      const endDate = req.query.endDate ? new Date(String(req.query.endDate)) : undefined;
      const sourceType = req.query.sourceType ? String(req.query.sourceType) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      
      const transactions = await storage.getPlatformRevenue({ startDate, endDate, sourceType, status });
      res.json(transactions);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get revenue transactions", error: error.message });
    }
  });

  // Revenue report by content tracking number

router.get("/api/admin/revenue/content/:trackingNumber", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { revenueTrackingService } = await import('../services/revenue-tracking.service');
      const report = await revenueTrackingService.getContentRevenueReport(req.params.trackingNumber);
      res.json(report);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to get content revenue report", error: error.message });
    }
  });

  // Unified revenue endpoint — fans out to all affiliate/payment streams in parallel

router.get("/api/admin/revenue/unified", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const period = (req.query.period as string) || "this_month";
      const validPeriods = ["this_month", "last_month", "last_90_days"];
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Use: this_month, last_month, last_90_days" });
      }

      const [
        { getTravelpayoutsStatistics },
        { getViatorCommissions },
        { getFeverCommissions },
        { getBookingComCommissions },
        { summarizeAffiliateRevenue },
        { getApiCostsSummary, getTavilyMonthToDateUsd },
      ] = await Promise.all([
        import("../services/travelpayouts/statistics.service"),
        import("../services/viator-commissions.service"),
        import("../services/fever-commissions.service"),
        import("../services/booking-com-commissions.service"),
        import("../services/affiliate-commission-report"),
        import("../services/api-costs.service"),
      ]);

      // Compute period-specific date bounds for Stripe query
      const now = new Date();
      const periodBounds = (() => {
        if (period === "last_month") {
          return {
            start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
            end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59),
          };
        }
        if (period === "last_90_days") {
          return {
            start: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000),
            end: now,
          };
        }
        // this_month
        return {
          start: new Date(now.getFullYear(), now.getMonth(), 1),
          end: now,
        };
      })();

      // Comparison (prior) period bounds for MoM badge
      const priorPeriodBounds = (() => {
        if (period === "last_month") {
          return {
            start: new Date(now.getFullYear(), now.getMonth() - 2, 1),
            end: new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59),
          };
        }
        if (period === "last_90_days") {
          return {
            start: new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000),
            end: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000),
          };
        }
        // this_month → compare against last calendar month
        return {
          start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
          end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59),
        };
      })();

      const [travelpayouts, viator, fever, bookingCom, apiCosts, tavilySpend, stripePeriodSummary, stripePriorSummary] = await Promise.all([
        getTravelpayoutsStatistics(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD", balance: 0, byPartner: [] })),
        getViatorCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getFeverCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getBookingComCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getApiCostsSummary(period).catch(() => ({ entries: [], totalCostDollars: 0 })),
        // READ only — TAVILY_MONTHLY_CAP_USD (R-T1-c) is not enforced (ledger 2026-09-18-tavily-spend-logged).
        getTavilyMonthToDateUsd().catch(() => null),
        // Fetch period-accurate Stripe total directly from DB
        storage.getPlatformRevenueSummary(periodBounds.start, periodBounds.end).catch(() => ({ totalPlatformFee: 0, totalGross: 0, bySource: {} })),
        // Fetch prior period for MoM comparison
        storage.getPlatformRevenueSummary(priorPeriodBounds.start, priorPeriodBounds.end).catch(() => ({ totalPlatformFee: 0, totalGross: 0, bySource: {} })),
      ]);

      const stripeThisMonth = stripePeriodSummary.totalPlatformFee;
      const stripeLastMonth = stripePriorSummary.totalPlatformFee;
      // Use period-accurate DB query result (not all-time totalRevenue)
      const stripeTotal = stripePeriodSummary.totalPlatformFee;
      const stripeGrowthPercent = stripeLastMonth > 0
        ? Math.round(((stripeThisMonth - stripeLastMonth) / stripeLastMonth) * 1000) / 10
        : 0;

      // Use only reconciliation-confirmed affiliate totals when available
      let confirmedAffiliateTotal = 0;
      try {
        const { affiliateReconciliationService } = await import("../services/affiliate-reconciliation.service");
        confirmedAffiliateTotal = await affiliateReconciliationService.getConfirmedAffiliateTotal(
          periodBounds.start,
          periodBounds.end
        );
      } catch (_) { /* ignore — fallback to raw totals */ }

      const rawAffiliateRevenue = summarizeAffiliateRevenue([
        { name: "Travelpayouts", report: travelpayouts },
        { name: "Viator", report: viator },
        { name: "Fever", report: fever },
        { name: "Booking.com", report: bookingCom },
      ]);

      // Always use confirmed (matched) totals; raw affiliate numbers are for context only.
      // If reconciliation has never run, confirmed will be 0 — that is the correct conservative figure.
      const totalAffiliateRevenue = confirmedAffiliateTotal;

      const totalNetRevenue = stripeTotal + totalAffiliateRevenue - apiCosts.totalCostDollars;

      res.json({
        period,
        totalNetRevenue,
        stripe: {
          configured: true,
          thisMonth: stripeThisMonth,
          lastMonth: stripeLastMonth,
          total: stripeTotal,
          currency: "USD",
          growthPercent: stripeGrowthPercent,
        },
        travelpayouts,
        viator,
        fever,
        bookingCom,
        affiliateRevenue: rawAffiliateRevenue,
        apiCosts: { ...apiCosts, tavilyCap: tavilySpend },
      });
    } catch (error: any) {
      console.error("[UnifiedRevenue] Error:", error);
      res.status(500).json({ message: "Failed to get unified revenue data", error: error.message });
    }
  });

  // Admin unified revenue export (CSV or PDF)

router.get("/api/admin/revenue/unified/export", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const period = (req.query.period as string) || "this_month";
      const format = ((req.query.format as string) || "csv").toLowerCase();
      const validPeriods = ["this_month", "last_month", "last_90_days"];
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Use: this_month, last_month, last_90_days" });
      }
      if (!["csv", "pdf"].includes(format)) {
        return res.status(400).json({ message: "Invalid format. Use: csv, pdf" });
      }

      const [
        { getTravelpayoutsStatistics },
        { getViatorCommissions },
        { getFeverCommissions },
        { getBookingComCommissions },
        { formatAffiliateAmount, summarizeAffiliateRevenue },
        { getApiCostsSummary },
        { revenueTrackingService },
      ] = await Promise.all([
        import("../services/travelpayouts/statistics.service"),
        import("../services/viator-commissions.service"),
        import("../services/fever-commissions.service"),
        import("../services/booking-com-commissions.service"),
        import("../services/affiliate-commission-report"),
        import("../services/api-costs.service"),
        import("../services/revenue-tracking.service"),
      ]);

      const now = new Date();
      const periodBounds = (() => {
        if (period === "last_month") {
          return {
            start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
            end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59),
          };
        }
        if (period === "last_90_days") {
          return {
            start: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000),
            end: now,
          };
        }
        return {
          start: new Date(now.getFullYear(), now.getMonth(), 1),
          end: now,
        };
      })();

      const [stripe, travelpayouts, viator, fever, bookingCom, apiCosts, stripePeriodSummary, transactions] = await Promise.all([
        revenueTrackingService.getUnifiedDashboard().catch(() => null),
        getTravelpayoutsStatistics(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD", balance: 0, byPartner: [] })),
        getViatorCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getFeverCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getBookingComCommissions(period).catch(() => ({ configured: false, thisMonth: 0, lastMonth: 0, total: 0, currency: "USD" })),
        getApiCostsSummary(period).catch(() => ({ entries: [], totalCostDollars: 0 })),
        storage.getPlatformRevenueSummary(periodBounds.start, periodBounds.end).catch(() => ({ totalPlatformFee: 0, totalGross: 0, bySource: {} })),
        storage.getPlatformRevenue({ startDate: periodBounds.start, endDate: periodBounds.end }).catch(() => []),
      ]);

      const stripeTotal = stripePeriodSummary.totalPlatformFee;
      const affiliateRevenue = summarizeAffiliateRevenue([
        { name: "Travelpayouts", report: travelpayouts },
        { name: "Viator", report: viator },
        { name: "Fever", report: fever },
        { name: "Booking.com", report: bookingCom },
      ]);
      const totalNetRevenue = stripeTotal + affiliateRevenue.total - apiCosts.totalCostDollars;

      const periodLabel = period === "last_month" ? "Last Month" : period === "last_90_days" ? "Last 90 Days" : "This Month";
      const exportedAt = now.toISOString();
      const fmt = (n: number) => n.toFixed(2);

      if (format === "csv") {
        const rows: string[] = [];
        const addRow = (...cols: (string | number)[]) => rows.push(cols.map(c => `"${String(c).replace(/"/g, '""')}"`).join(","));
        const addBlank = () => rows.push("");
        const addHeader = (title: string) => { addBlank(); addRow(title); };

        addRow("Traveloure - Unified Revenue Export");
        addRow(`Period: ${periodLabel}`);
        addRow(`Exported: ${exportedAt}`);

        addHeader("REVENUE STREAM TOTALS");
        addRow("Stream", "This Month (USD)", "Last Month (USD)", "Period Total (USD)");
        addRow("Stripe (Platform Fees)", fmt(stripe?.platform?.thisMonth || 0), fmt(stripe?.platform?.lastMonth || 0), fmt(stripeTotal));
        addRow("Travelpayouts", fmt(travelpayouts.thisMonth || 0), fmt(travelpayouts.lastMonth || 0), fmt(travelpayouts.total || 0));
        addRow("Viator", formatAffiliateAmount(viator.thisMonth), formatAffiliateAmount(viator.lastMonth), formatAffiliateAmount(viator.total));
        addRow("Fever", formatAffiliateAmount(fever.thisMonth), formatAffiliateAmount(fever.lastMonth), formatAffiliateAmount(fever.total));
        addRow("Booking.com", formatAffiliateAmount(bookingCom.thisMonth), formatAffiliateAmount(bookingCom.lastMonth), formatAffiliateAmount(bookingCom.total));
        if (affiliateRevenue.partial) {
          addRow("AFFILIATE REVENUE (PARTIAL)", "", "", fmt(affiliateRevenue.total));
          addRow("Unreadable partners", "", "", affiliateRevenue.unknownPartners.join(", "));
        }
        addRow("API Costs (deducted)", "", "", `-${fmt(apiCosts.totalCostDollars)}`);
        addRow("NET REVENUE", "", "", fmt(totalNetRevenue));

        if ((travelpayouts as any).byPartner?.length) {
          addHeader("TRAVELPAYOUTS PARTNER BREAKDOWN");
          addRow("Partner", "This Month (USD)", "Last Month (USD)", "Period Total (USD)");
          for (const p of (travelpayouts as any).byPartner) {
            addRow(p.partnerLabel || p.partner, fmt(p.thisMonth || 0), fmt(p.lastMonth || 0), fmt(p.total || 0));
          }
        }

        if (apiCosts.entries?.length) {
          addHeader("API COST BREAKDOWN");
          addRow("Provider", "API Calls", "Cost (USD)");
          for (const e of apiCosts.entries) {
            addRow(e.provider, e.calls, fmt(e.costDollars));
          }
          addRow("TOTAL API COSTS", "", fmt(apiCosts.totalCostDollars));
        }

        if (Array.isArray(transactions) && transactions.length) {
          addHeader("RECENT TRANSACTIONS");
          addRow("Date", "Source Type", "Gross Amount (USD)", "Platform Fee (USD)", "Tracking #");
          for (const tx of transactions) {
            addRow(
              new Date((tx as any).date).toLocaleDateString("en-US"),
              tx.sourceType || "",
              fmt(Number(tx.grossAmount) || 0),
              fmt(Number(tx.platformFee) || 0),
              tx.trackingNumber || ""
            );
          }
        }

        const csvContent = rows.join("\r\n");
        const filename = `traveloure-revenue-${period}-${now.toISOString().slice(0, 10)}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.send("\uFEFF" + csvContent); // BOM for Excel UTF-8
      }

      // PDF: generate a real PDF using pdfkit
      const PDFDocument = (await import("pdfkit")).default;
      const periodTransactions = Array.isArray(transactions) ? transactions : [];

      const filename = `traveloure-revenue-${period}-${now.toISOString().slice(0, 10)}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

      const doc = new PDFDocument({ margin: 50, size: "A4" });
      doc.pipe(res);

      const COL_GRAY = "#6b7280";
      const COL_GREEN = "#16a34a";
      const COL_BLACK = "#111827";
      const COL_HEADER_BG = "#f3f4f6";

      // Helper: sanitize string for PDF output (strip control chars)
      const safe = (v: unknown) => String(v ?? "").replace(/[\x00-\x1F\x7F]/g, " ").slice(0, 200);

      // Title
      doc.fontSize(18).fillColor(COL_BLACK).font("Helvetica-Bold").text("Traveloure – Unified Revenue Report");
      doc.fontSize(10).fillColor(COL_GRAY).font("Helvetica").text(`Period: ${periodLabel}   |   Exported: ${exportedAt}`);
      doc.moveDown(0.5);

      // Net Revenue highlight
      doc.fontSize(13).fillColor(COL_GREEN).font("Helvetica-Bold").text(
        `Net Revenue${affiliateRevenue.partial ? " (partial affiliate data)" : ""}: $${fmt(totalNetRevenue)} USD`,
      );
      if (affiliateRevenue.partial) {
        doc.fontSize(9).fillColor(COL_GRAY).font("Helvetica")
          .text(`Unreadable affiliate partners: ${affiliateRevenue.unknownPartners.join(", ")}`);
      }
      doc.moveDown(1);

      // Helper: draw a simple table
      const drawTable = (headers: string[], colWidths: number[], rows: (string | number)[][], highlightLast = false) => {
        const startX = doc.page.margins.left;
        const rowH = 18;
        let y = doc.y;

        // Header row
        doc.font("Helvetica-Bold").fontSize(9).fillColor(COL_BLACK);
        let x = startX;
        headers.forEach((h, i) => {
          doc.rect(x, y, colWidths[i], rowH).fill(COL_HEADER_BG).stroke("#d1d5db");
          doc.fillColor(COL_BLACK).text(h, x + 4, y + 4, { width: colWidths[i] - 8, lineBreak: false });
          x += colWidths[i];
        });
        y += rowH;

        // Data rows
        doc.font("Helvetica").fontSize(9);
        rows.forEach((row, ri) => {
          if (y + rowH > doc.page.height - doc.page.margins.bottom) {
            doc.addPage();
            y = doc.page.margins.top;
          }
          const isLast = highlightLast && ri === rows.length - 1;
          x = startX;
          row.forEach((cell, ci) => {
            doc.rect(x, y, colWidths[ci], rowH).fill(isLast ? "#f9fafb" : "#ffffff").stroke("#e5e7eb");
            doc.font(isLast ? "Helvetica-Bold" : "Helvetica").fillColor(COL_BLACK)
              .text(safe(cell), x + 4, y + 4, { width: colWidths[ci] - 8, lineBreak: false });
            x += colWidths[ci];
          });
          y += rowH;
        });
        doc.y = y;
        doc.moveDown(1);
      };

      // Revenue Streams
      doc.font("Helvetica-Bold").fontSize(12).fillColor(COL_BLACK).text("Revenue Stream Totals");
      doc.moveDown(0.3);
      drawTable(
        ["Stream", "This Month", "Last Month", "Period Total"],
        [210, 100, 100, 100],
        [
          ["Stripe (Platform Fees)", `$${fmt(stripe?.platform?.thisMonth || 0)}`, `$${fmt(stripe?.platform?.lastMonth || 0)}`, `$${fmt(stripeTotal)}`],
          ["Travelpayouts", `$${fmt(travelpayouts.thisMonth || 0)}`, `$${fmt(travelpayouts.lastMonth || 0)}`, `$${fmt(travelpayouts.total || 0)}`],
          ["Viator", formatAffiliateAmount(viator.thisMonth), formatAffiliateAmount(viator.lastMonth), formatAffiliateAmount(viator.total)],
          ["Fever", formatAffiliateAmount(fever.thisMonth), formatAffiliateAmount(fever.lastMonth), formatAffiliateAmount(fever.total)],
          ["Booking.com", formatAffiliateAmount(bookingCom.thisMonth), formatAffiliateAmount(bookingCom.lastMonth), formatAffiliateAmount(bookingCom.total)],
          ["API Costs (deducted)", "", "", `-$${fmt(apiCosts.totalCostDollars)}`],
          ["NET REVENUE", "", "", `$${fmt(totalNetRevenue)}`],
        ],
        true
      );

      // Travelpayouts partner breakdown
      const partners = (travelpayouts as any).byPartner ?? [];
      if (partners.length) {
        doc.font("Helvetica-Bold").fontSize(12).fillColor(COL_BLACK).text("Travelpayouts Partner Breakdown");
        doc.moveDown(0.3);
        drawTable(
          ["Partner", "This Month", "Last Month", "Period Total"],
          [210, 100, 100, 100],
          partners.map((p: any) => [
            safe(p.partnerLabel || p.partner),
            `$${fmt(p.thisMonth || 0)}`,
            `$${fmt(p.lastMonth || 0)}`,
            `$${fmt(p.total || 0)}`,
          ])
        );
      }

      // API costs breakdown
      if (apiCosts.entries?.length) {
        doc.font("Helvetica-Bold").fontSize(12).fillColor(COL_BLACK).text("API Cost Breakdown");
        doc.moveDown(0.3);
        drawTable(
          ["Provider", "API Calls", "Cost (USD)"],
          [240, 130, 130],
          [
            ...apiCosts.entries.map((e: any) => [safe(e.provider), String(e.calls), `$${fmt(e.costDollars)}`]),
            ["TOTAL API COSTS", "", `$${fmt(apiCosts.totalCostDollars)}`],
          ],
          true
        );
      }

      // Transactions
      if (periodTransactions.length) {
        doc.font("Helvetica-Bold").fontSize(12).fillColor(COL_BLACK).text(`Transactions (${periodTransactions.length})`);
        doc.moveDown(0.3);
        drawTable(
          ["Date", "Source Type", "Gross Amount", "Platform Fee", "Tracking #"],
          [80, 140, 90, 90, 110],
          periodTransactions.map((tx: any) => [
            new Date(tx.date).toLocaleDateString("en-US"),
            safe(tx.sourceType),
            `$${fmt(tx.grossAmount || 0)}`,
            `$${fmt(tx.platformFee || 0)}`,
            safe(tx.trackingNumber || ""),
          ])
        );
      }

      doc.end();
      return;
    } catch (error: any) {
      console.error("[RevenueExport] Error:", error);
      res.status(500).json({ message: "Failed to export revenue data", error: error.message });
    }
  });

  // Provider earnings endpoints
  // Uses same auth pattern as /api/provider/services, /api/provider/bookings

router.get("/api/admin/payouts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const status = req.query.status as string | undefined;
      const validStatuses = ['pending', 'processing', 'approved', 'completed', 'failed'];
      if (status && !validStatuses.includes(status)) {
        return res.status(400).json({ error: "Invalid status filter" });
      }
      const [expertPayouts, providerPayouts] = await Promise.all([
        storage.getAllExpertPayouts(status),
        storage.getAllProviderPayouts(status),
      ]);
      const allPayouts = [
        ...expertPayouts.map(p => ({ ...p, requesterType: 'expert' as const, isStale: isPayoutStale(p) })),
        ...providerPayouts.map(p => ({ ...p, requesterType: 'provider' as const, isStale: isPayoutStale(p) })),
      ].sort((a, b) => new Date(b.requestedAt || 0).getTime() - new Date(a.requestedAt || 0).getTime());
      res.json(allPayouts);
    } catch (error: any) {
      console.error("Error fetching admin payouts:", error);
      res.status(500).json({ message: "Failed to get payouts", error: error.message });
    }
  });

router.get("/api/admin/payouts/owed", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const earners = await listOwedEarners();
      res.json({ earners });
    } catch (error: any) {
      console.error("Error fetching amounts owed:", error);
      res.status(500).json({ message: "Failed to get amounts owed", error: error.message });
    }
  });


router.post("/api/admin/payouts", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { requesterType, requesterId, amountCents, notes } = req.body;
      if (!requesterType || !requesterId) {
        return res.status(400).json({ error: "requesterType and requesterId are required" });
      }
      if (!['expert', 'provider'].includes(requesterType)) {
        return res.status(400).json({ error: "requesterType must be 'expert' or 'provider'" });
      }
      const earnerType = requesterType as "expert" | "provider";
      // M1-3: THE LEDGER IS THE RECIPIENT'S, NOT THE BODY'S (AUDIT-BACKOFFICE-OPS.md batch M1).
      //
      // `requesterType` decides which ledger this payout is funded from, and it was taken from the
      // request body and checked only against the two-value enum: never against the recipient's own
      // role. Paired with the completion mint's double write, that let one set of earnings fund a
      // payout in each ledger. The recipient's stored role is now the authority, through the ONE
      // rule in `shared/earner-ledger.ts` (section 18 rule 1).
      //
      // An account whose role places it in NEITHER ledger is refused on its own ground: there is no
      // ledger to draw from, and `earnerLedgerMismatch` deliberately does not call that a mismatch,
      // because "this person earns in the other ledger" is not what was found (section 13).
      const recipient = await readEarnerLedger(db, requesterId);
      if (recipient.ledger === null) {
        return res.status(400).json({
          error: "earner_ledger_unknown",
          message: EARNER_LEDGER_COPY.notAnEarner,
          recipientRole: recipient.role,
        });
      }
      if (earnerLedgerMismatch(recipient.role, earnerType)) {
        return res.status(400).json({
          error: "earner_ledger_mismatch",
          message: EARNER_LEDGER_COPY.mismatch,
          requestedLedger: earnerType,
          actualLedger: recipient.ledger,
        });
      }
      if (await payoutEmailVerificationDenial(db, requesterId)) {
        return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
      }
      // Earnings can exist before setup. A payout row cannot. Re-checked under a row lock at insert.
      const earlyFacts = await readPayoutFacts(requesterId);
      const earlySetup = earlyFacts ? buildPayoutSetup(earlyFacts, earnerType) : null;
      if (!earlySetup?.setupComplete) {
        return res.status(400).json({
          error: "payout_setup_incomplete",
          message: ADMIN_PAYOUT_NOT_CREATED_MESSAGE,
        });
      }

      let summary;
      if (requesterType === 'expert') {
        summary = await storage.getExpertEarningsSummary(requesterId);
      } else {
        summary = await storage.getProviderEarningsSummary(requesterId);
      }

      const payoutAmountCents = amountCents ?? Math.round(summary.available * 100);
      if (payoutAmountCents <= 0) {
        return res.status(400).json({ error: "No available earnings to payout" });
      }
      if (payoutAmountCents < MIN_PAYOUT_CENTS) {
        return res.status(400).json({
          error: `Payout amount is below the minimum threshold of $${(MIN_PAYOUT_CENTS / 100).toFixed(2)}. Current amount: $${(payoutAmountCents / 100).toFixed(2)}.`,
          minimumCents: MIN_PAYOUT_CENTS,
          requestedCents: payoutAmountCents,
        });
      }
      if (payoutAmountCents > Math.round(summary.available * 100)) {
        return res.status(400).json({ error: "Payout amount exceeds available earnings" });
      }

      let payout;
      const now = new Date();
      const amount = (payoutAmountCents / 100).toFixed(2);
      const payoutNotes = notes || "Admin-triggered payout";
      try {
        payout = await db.transaction(async (tx) => {
          const allowed = await lockAdminCreateAllowed(tx, requesterId, earnerType);
          if (!allowed.ok) {
            throw Object.assign(new Error("payout_setup_incomplete"), {
              code: allowed.error,
              clientMessage: allowed.message,
            });
          }
          if (await payoutEmailVerificationDenial(tx, requesterId)) {
            throw Object.assign(new Error("email_verification_required"), { code: "email_verification_required" });
          }
          if (earnerType === "expert") {
            // expert_payouts has no notes column. The admin note lives in metadata.
            const [inserted] = await tx.insert(expertPayouts).values({
              expertId: requesterId,
              amount,
              status: "pending",
              requestedAt: now,
              metadata: { source: "admin_request", note: payoutNotes },
            }).returning();
            return inserted;
          }
          const [inserted] = await tx.insert(providerPayouts).values({
            providerId: requesterId,
            amount,
            status: "pending",
            requestedAt: now,
            notes: payoutNotes,
          }).returning();
          return inserted;
        });
      } catch (createErr: any) {
        if (createErr?.code === "email_verification_required") {
          return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
        }
        if (createErr?.code === "payout_setup_incomplete") {
          return res.status(400).json({ error: createErr.code, message: createErr.clientMessage });
        }
        throw createErr;
      }

      // M1-3, second half: this route created a real payable and wrote no audit row, so an
      // admin-created payout was the one money action on the platform with no record of who made
      // it. The audit is written AFTER the row exists, so it never claims a payout that was not
      // created; `recordAdminAudit` returns a warning instead of throwing, and that warning is
      // carried on the response rather than swallowed.
      const auditWarning = await recordAdminAudit({
        actorId: user.id,
        actorRole: user.role,
        action: "payout_created",
        resourceType: earnerType === "expert" ? "expert_payout" : "provider_payout",
        resourceId: String((payout as any)?.id ?? ""),
        targetUserId: requesterId,
        metadata: {
          ledger: earnerType,
          recipientRole: recipient.role,
          amount,
          amountCents: payoutAmountCents,
          amountSource: amountCents == null ? "available_earnings" : "admin_entered",
          note: payoutNotes,
        },
      } as any);

      res.status(201).json({ ...payout, requesterType, ...(auditWarning ? { auditWarning } : {}) });
    } catch (error: any) {
      console.error("Error creating admin payout:", error);
      res.status(500).json({ message: "Failed to create payout", error: error.message });
    }
  });

router.patch("/api/admin/payouts/:id", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const { id } = req.params;
      const { status, notes, transactionId, payoutReference, requesterType } = req.body;
      const validStatuses = ['processing', 'completed', 'failed'];
      const validTypes = ['expert', 'provider'];
      if (!status || !validStatuses.includes(status)) {
        return res.status(400).json({ error: "Invalid status. Must be one of: processing, completed, failed" });
      }
      if (!requesterType || !validTypes.includes(requesterType)) {
        return res.status(400).json({ error: "Invalid requesterType. Must be 'expert' or 'provider'" });
      }
      let updated;
      if (status === 'completed') {
        const recipientId = await getPayoutRecipientId(id, requesterType);

        if (!recipientId) {
          return res.status(404).json({ error: "Payout not found" });
        }

        // Fast refuse before the platform-balance read. This transaction commits
        // here, so it does not authorize the transfer. The claim re-reads setup
        // under the payout row lock and the users row lock, and both locks are
        // released before createTransfer. mark-paid is unchanged.
        const transferDecision = await db.transaction(async (tx) => {
          const decision = await lockStripeTransferDecision(tx, recipientId, requesterType as "expert" | "provider");
          if (decision.action === "block") return decision;
          if (await payoutEmailVerificationDenial(tx, recipientId)) {
            return { action: "email_verification_required" as const };
          }
          return decision;
        });
        if (transferDecision.action === "email_verification_required") {
          return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
        }
        if (transferDecision.action === "block") {
          return res.status(400).json({ error: transferDecision.error, message: transferDecision.message });
        }

        const recipientStripe = await storage.getUserStripeAccount(recipientId);

        if (recipientStripe.stripeAccountId && recipientStripe.canReceivePayments) {
          const { stripeConnectService } = await import('../services/stripe-connect.service');
          const payoutAmount = await getPayoutAmount(id, requesterType);

          const payoutAmountNum = parseFloat(payoutAmount || '0');

          // Minimum payout threshold — same floor as the creation gate (MONEY_MAP F-7)
          if (payoutAmountNum < MIN_PAYOUT_DOLLARS) {
            return res.status(400).json({
              error: `Payout of $${payoutAmountNum.toFixed(2)} is below the $${MIN_PAYOUT_DOLLARS.toFixed(2)} minimum. Accumulate more earnings before transferring.`,
              minimumDollars: MIN_PAYOUT_DOLLARS,
              requestedDollars: payoutAmountNum,
            });
          }

          // Check platform balance before initiating transfer
          try {
            const platformBalance = await stripeConnectService.getAccountBalance();
            if (platformBalance.available < payoutAmountNum) {
              return res.status(402).json({
                error: `Insufficient platform balance. Available: $${platformBalance.available.toFixed(2)}, Required: $${payoutAmountNum.toFixed(2)}`,
                platformAvailable: platformBalance.available,
                required: payoutAmountNum,
              });
            }
          } catch (balanceError: any) {
            console.error('Failed to check platform balance:', balanceError);
            return res.status(500).json({ error: "Failed to check platform balance before transfer" });
          }

          // Atomic claim BEFORE the transfer (money-safety idempotency): flip the row to
          // 'processing' only if it isn't already completed/processing. If zero rows claim, another
          // concurrent call / retry already owns this payout → do NOT transfer again. The DB
          // transition is the guard (a check-then-transfer is the double-spend TOCTOU we're closing).
          const claimResult = requesterType === 'expert'
            ? await storage.claimExpertPayoutForStripeTransfer(id, recipientId)
            : await storage.claimProviderPayoutForStripeTransfer(id, recipientId);
          if (!claimResult.payout) {
            if (claimResult.reason === 'email_verification_required') {
              return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
            }
            if (claimResult.reason === 'payout_setup_blocked') {
              return res.status(400).json({ error: claimResult.error, message: claimResult.message });
            }
            if (claimResult.reason === 'insufficient_releasable_earnings') {
              return res.status(409).json({
                error: "Payout remains pending: insufficient undisputed, unreserved releasable earnings to fund this payout.",
                reason: "insufficient_releasable_earnings",
                payoutId: id,
              });
            }
            return res.status(409).json({
              error: claimResult.reason === 'already_processing'
                ? "Payout is already processing and may already have been sent to Stripe; refusing to retry or reverse it."
                : "Payout is completed or failed — refusing to transfer again.",
              payoutId: id,
            });
          }

          // Claim has committed. Re-read setup and release the users lock before Stripe.
          // A paypal switch after the claim returns this payout to pending and does not transfer.
          const sendGate = await storage.recheckStripeTransferBeforeSend(
            id,
            requesterType as 'expert' | 'provider',
            recipientId,
          );
          if (!sendGate.proceed) {
            if ('code' in sendGate) {
              return res.status(403).json(PAYOUT_EMAIL_VERIFICATION_BODY);
            }
            if ('reason' in sendGate) {
              return res.status(409).json({
                error: "Payout is no longer claimed for a Stripe transfer.",
                payoutId: id,
              });
            }
            return res.status(400).json({ error: sendGate.error, message: sendGate.message });
          }

          try {
            // The users-row lock is not held across this call. A method change that
            // lands after the re-check above and before Stripe accepts the transfer
            // is the window left open so a database lock is not held across HTTP.
            const transfer = await stripeConnectService.createTransfer(
              payoutAmountNum,
              'usd',
              recipientStripe.stripeAccountId,
              `Traveloure ${requesterType} payout`,
              { payoutId: id, requesterType, recipientId },
              // Deterministic key so even a process-level retry of the SAME payout can't double-transfer at Stripe.
              `payout-${requesterType}-${id}`,
            );

            if (requesterType === 'expert') {
              updated = await storage.updateExpertPayoutStatus(id, 'completed', notes, transfer.transferId);
            } else {
              updated = await storage.updateProviderPayoutStatus(id, 'completed', notes, transfer.transferId);
            }

            // Audit-log the approve (this is the money-moving branch — a real Stripe transfer just fired).
            await recordAdminAudit({
              actorId: userId,
              actorRole: user.role,
              action: "payout_approve",
              resourceType: "payout",
              resourceId: id,
              targetUserId: recipientId,
              metadata: { requesterType, amountDollars: payoutAmountNum, transferId: transfer.transferId, notes: notes ?? null },
              ipAddress: req.ip ?? null,
              userAgent: req.get("user-agent") ?? null,
            });

            // Send in-app notification to the recipient
            try {
              await storage.createNotification({
                userId: recipientId,
                type: 'payout_processed',
                title: 'Payout Processed',
                message: `Your payout of $${payoutAmountNum.toFixed(2)} has been processed and is on its way to your Stripe account.`,
                data: { payoutId: id, amount: payoutAmountNum, transferId: transfer.transferId },
              });
            } catch (notifError) {
              console.error('Failed to send payout notification:', notifError);
            }
          } catch (stripeError: any) {
            // A network/API error after a transfer request is not proof that Stripe
            // rejected it. Leave the claimed payout and its earning reservations in
            // processing until an operator reconciles the deterministic Stripe key.
            // Releasing them or marking failed here could pay the same earnings twice.
            console.error('Stripe transfer outcome needs reconciliation:', stripeError);
            await recordAdminAudit({
              actorId: userId,
              actorRole: user.role,
              action: "payout_approve_reconcile",
              resourceType: "payout",
              resourceId: id,
              targetUserId: recipientId,
              metadata: { requesterType, amountDollars: payoutAmountNum, stripeError: stripeError.message },
              ipAddress: req.ip ?? null,
              userAgent: req.get("user-agent") ?? null,
            });
            return res.status(502).json({
              error: "Transfer outcome is unknown. The payout remains processing; reconcile with Stripe before any retry.",
              payoutId: id,
              requiresManualReview: true,
            });
          }
        } else {
          return res.status(400).json({
            error: "Recipient does not have an active Stripe Connect account. They must complete onboarding first.",
            recipientId,
            hasStripeAccount: !!recipientStripe.stripeAccountId,
            canReceivePayments: recipientStripe.canReceivePayments,
          });
        }
      } else {
        if (requesterType === 'expert') {
          updated = await storage.updateExpertPayoutStatus(id, status, notes, transactionId);
        } else {
          updated = await storage.updateProviderPayoutStatus(id, status, notes, payoutReference);
        }
        if (status === 'failed' && updated?.status !== 'failed') {
          return res.status(409).json({
            error: "A processing payout may already have reached Stripe. Reconcile its transfer before changing its status or releasing its reserved earnings.",
            payoutId: id,
            requiresManualReview: true,
          });
        }
        // status is 'processing' or 'failed' here (the 'completed' branch is handled above).
        // 'failed' at this stage is an admin explicitly rejecting the payout request (no transfer attempted).
        if (updated) {
          await recordAdminAudit({
            actorId: userId,
            actorRole: user.role,
            action: status === 'failed' ? "payout_reject" : "payout_status_update",
            resourceType: "payout",
            resourceId: id,
            metadata: { requesterType, status, notes: notes ?? null },
            ipAddress: req.ip ?? null,
            userAgent: req.get("user-agent") ?? null,
          });
        }
      }
      if (!updated) {
        return res.status(404).json({ error: "Payout not found" });
      }
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to update payout", error: error.message });
    }
  });

router.post("/api/admin/payouts/:id/mark-paid", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const parsed = markPaidBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid mark-paid request" });
      }
      const actor = await decisionActor(req);
      const result = await markPayoutPaidExternally({
        payoutId: req.params.id,
        requesterType: parsed.data.requesterType,
        method: parsed.data.method,
        notes: parsed.data.notes,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      res.json(result.auditWarning ? { ...result.payout, auditWarning: result.auditWarning } : result.payout);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to mark payout paid", error: error.message });
    }
  });

  // === Logistics: Temporal Anchors ===


router.get("/api/admin/users", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const search = (req.query.search as string) || "";
      const role = req.query.role as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = (page - 1) * limit;
      // Admin's IANA timezone (e.g. "America/New_York") so the "New Today"
      // aggregate uses the admin's local day boundary, not server UTC.
      const timezone = (req.query.timezone as string) || undefined;

      let conditions: any[] = [];
      // Always exclude soft-deleted users from the normal admin listing.
      // Deleted users are visible at GET /api/admin/users/deleted instead.
      conditions.push(eq(users.isDeleted, false));
      if (search) {
        conditions.push(
          or(
            like(users.email, `%${search}%`),
            like(users.firstName, `%${search}%`),
            like(users.lastName, `%${search}%`)
          )
        );
      }
      if (role) {
        // Filter-key vocabulary matches the client tabs: role *groups* expand to
        // the shared role lists (shared/roles.ts); anything else is an exact role.
        const roleGroups: Record<string, readonly string[]> = {
          expert: EXPERT_ROLES,
          provider: PROVIDER_ROLES,
          ea: ["executive_assistant"],
        };
        const roleList = roleGroups[role] ?? [role];
        conditions.push(inArray(users.role, [...roleList]));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const { allUsers, totalResult, stats } = await withQueryTimer(
        "admin-users-paginated",
        () => getAdminUsersPage(whereClause, limit, offset, timezone),
        (req.user as any)?.claims?.role
      );

      const enrichedUsers = await Promise.all(allUsers.map(async (u: any) => {
        const userTrips = await getUserTripCount(u.id);
        const userBookings = await getUserServiceBookings(u.id);
        const totalSpent = userBookings.reduce((sum, b) => sum + parseFloat(b.totalAmount || "0"), 0);
        return {
          id: u.id,
          name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "Unknown",
          email: u.email || "",
          role: u.role || "user",
          status: u.isSuspended ? "suspended" : "active",
          suspensionReason: u.suspensionReason || null,
          joined: u.createdAt ? new Date(u.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Unknown",
          trips: Number(userTrips) || 0,
          spent: `$${totalSpent.toLocaleString()}`,
          // LW-1d: the supply sign-up source tag, as stored (NULL = not recorded, never "other").
          signupSource: u.signupSource ?? null,
          // SH-1 item 12: the stored test flag (NULL reads as false).
          isTest: u.isTest === true,
        };
      }));

      res.json({
        users: enrichedUsers,
        total: totalResult?.count || 0,
        // Whole-filtered-set aggregates so the stat cards don't change per page.
        stats,
        page,
        limit,
      });
    } catch (err) {
      console.error("Admin users error:", err);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  // === Admin: user CSV export (LW-1d) ===
  // Every non-deleted account with its supply sign-up source tag (`users.signup_source`, migration 381; NULL = not
  // recorded). Admin only — the blanket /api/admin guard plus this DB-role check — and every export writes one
  // `users_export` audit row. Formula-neutralised RFC 4180 cells, `no-store`.
  router.get("/api/admin/users/export", isAuthenticated, async (req, res) => {
    const admin = await getFullAdminUser(getUserId(req)!);
    if (!admin || !isAdminRole(admin.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const rows = await db
        .select({
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
          isSuspended: users.isSuspended,
          createdAt: users.createdAt,
          signupSource: users.signupSource,
        })
        .from(users)
        .where(eq(users.isDeleted, false))
        .orderBy(desc(users.createdAt));
      await recordAdminAudit({
        actorId: admin.id,
        actorRole: admin.role,
        action: "users_export",
        resourceType: "users",
        resourceId: "all",
        metadata: { rows: rows.length },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });
      const header = ["email", "name", "role", "status", "joined_at", "signup_source"];
      const lines = [
        header.join(","),
        ...rows.map((u) =>
          [
            u.email ?? "",
            [u.firstName, u.lastName].filter(Boolean).join(" "),
            u.role ?? "user",
            u.isSuspended ? "suspended" : "active",
            u.createdAt ? new Date(u.createdAt).toISOString() : "",
            u.signupSource ?? "",
          ]
            .map(csvCell)
            .join(","),
        ),
      ];
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="users.csv"');
      res.setHeader("Cache-Control", "no-store");
      res.send(lines.join("\n"));
    } catch (err) {
      console.error("Admin users export error:", err);
      res.status(500).json({ message: "Failed to export users" });
    }
  });

  // === Admin: Soft-deleted user recovery list ===
  // Returns only users with is_deleted=true so support/recovery workflows can
  // inspect or restore accounts without commingling them with active users.

router.get("/api/admin/users/deleted", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const deletedUsers = await db
        .select({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
          deletedAt: users.deletedAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.isDeleted, true))
        .orderBy(desc(users.deletedAt));

      res.json({ users: deletedUsers, total: deletedUsers.length });
    } catch (err) {
      console.error("Admin deleted users error:", err);
      res.status(500).json({ message: "Failed to fetch deleted users" });
    }
  });

  // === Admin: Force soft-delete a user account ===
  // Performs the same cascade as the self-service DELETE /api/auth/account but
  // allows an admin to delete any account (except their own, as a safety guard).

router.delete("/api/admin/users/:id", isAuthenticated, async (req, res) => {
    try {
      const adminUser = req.user as any;
      if (!isAdminRole(adminUser?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const targetUserId = req.params.id;
      const adminId: string = getUserId(req)!;

      if (targetUserId === adminId) {
        return res.status(400).json({ message: "Admins cannot delete their own account via this endpoint" });
      }

      const [targetUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, targetUserId));

      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (targetUser.isDeleted) {
        return res.json({ success: true, message: "User already deleted" });
      }

      const anonymizedEmail = `deleted_${targetUserId}@deleted.traveloure.com`;

      // 1 & 2: Anonymize PII + mark deleted
      await db
        .update(users)
        .set({
          isDeleted: true,
          deletedAt: new Date(),
          email: anonymizedEmail,
          password: null,
          instagramAccessToken: null,
        })
        .where(eq(users.id, targetUserId));

      // 3: Cancel pending expert requests
      await db
        .update(expertRequests)
        .set({ status: "cancelled" })
        .where(eq(expertRequests.userId, targetUserId));

      // 4a: Deactivate local expert form
      await db
        .update(localExpertForms)
        .set({ status: "deactivated" })
        .where(eq(localExpertForms.userId, targetUserId));

      // 4b: Deactivate service provider form
      await db
        .update(serviceProviderForms)
        .set({ status: "deactivated" })
        .where(eq(serviceProviderForms.userId, targetUserId));

      // 5: Destroy all sessions for target user from the PostgreSQL session store
      await db.execute(sql`
        DELETE FROM sessions
        WHERE sess -> 'passport' -> 'user' -> 'claims' ->> 'sub' = ${targetUserId}
           OR sess -> 'passport' -> 'user' ->> 'id' = ${targetUserId}
      `);

      console.info(`[admin-delete] Admin ${adminId} soft-deleted user ${targetUserId}`);
      res.json({ success: true, message: "User account deleted successfully" });
    } catch (err) {
      console.error("Admin delete user error:", err);
      res.status(500).json({ message: "Failed to delete user" });
    }
  });

  // === Admin Trips/Plans Management ===

// CLAUDE.md §13: `trips.status` is a dead write-once field (born draft/planning at creation,
// nothing ever advances it) — do not read it for phase. Every phase derivation here mirrors the
// date-derived convention already used by every traveler-facing renderer (client/src/pages/my-trips.tsx:
// past = endDate < now, active = startDate <= now <= endDate, upcoming = startDate > now).
// See docs/briefs/L3-trips-status-brief.md (Option B, ratified Jul 31, 2026).
function deriveTripPhase(startDate: unknown, endDate: unknown, now: Date): "upcoming" | "active" | "past" {
  const start = new Date(startDate as any);
  const end = new Date(endDate as any);
  if (end < now) return "past";
  if (start <= now && end >= now) return "active";
  return "upcoming";
}

router.get("/api/admin/trips", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const search = (req.query.search as string) || "";
      // §13: `status` filtering used to run `eq(trips.status, status)` against the dead field —
      // it never matched the client's "active"/"pending"/"completed" filter values (which aren't
      // trips.status vocabulary at all) and would have silently returned zero rows. Phase is now
      // date-derived IN SQL (getAdminTripsPage) so filtering + paging happen before enrichment.
      const rawPhase = req.query.status as string | undefined;
      const phaseFilter = rawPhase === "upcoming" || rawPhase === "active" || rawPhase === "past" ? rawPhase : undefined;
      const { limit, offset } = parsePagination(req.query);

      const { rows, stats, filteredTotal } = await getAdminTripsPage({
        search: search || undefined,
        phase: phaseFilter,
        limit,
        offset,
      });

      const now = new Date();

      // Batch owner lookup (one query per page, not one per trip).
      const ownerIds = Array.from(new Set(rows.map((t) => t.userId).filter((id): id is string => !!id)));
      const owners = await getUsersBasicByIds(ownerIds);
      const ownerMap = new Map(owners.map((u) => [u.id, u]));

      const enrichedTrips = rows.map((t) => {
        const owner = t.userId ? ownerMap.get(t.userId) : undefined;
        return {
          id: t.id,
          title: t.title || "Untitled Trip",
          type: t.eventType || "Travel",
          destination: t.destination || "TBD",
          startDate: t.startDate,
          endDate: t.endDate,
          guests: t.numberOfTravelers || 1,
          budget: t.budget ? `$${Number(t.budget).toLocaleString()}` : "N/A",
          // Honest, date-derived phase (§13) — NOT trips.status (dead field).
          status: deriveTripPhase(t.startDate, t.endDate, now),
          user: owner ? [owner.firstName, owner.lastName].filter(Boolean).join(" ") || owner.email : "Unknown",
          created: t.createdAt ? new Date(t.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Unknown",
        };
      });

      // Honest labels (§13) — the three buckets are exactly the three phases SQL can derive.
      const statusCounts = {
        total: Number(stats.total ?? 0),
        upcoming: Number(stats.upcoming ?? 0),
        active: Number(stats.active ?? 0),
        past: Number(stats.past ?? 0),
      };

      res.json({
        trips: enrichedTrips,
        stats: statusCounts,
        total: filteredTotal,
        hasMore: offset + enrichedTrips.length < filteredTotal,
        limit,
        offset,
      });
    } catch (err) {
      console.error("Admin trips error:", err);
      res.status(500).json({ message: "Failed to fetch trips" });
    }
  });

  // === Admin Analytics Overview ===

router.get("/api/admin/analytics/overview", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const allUsers = await getAllUsersBasic();
      const allBookings = await storage.getServiceBookings({});
      const allTrips = await getAllTrips();
      const allReviews = await getAllServiceReviews();

      const totalUsers = allUsers.length;
      const completedBookings = allBookings.filter(b => b.status === "completed");
      const totalRevenue = completedBookings.reduce((sum, b) => sum + parseFloat(b.totalAmount || "0"), 0);

      const destCounts: Record<string, { bookings: number; revenue: number }> = {};
      allTrips.forEach(t => {
        const dest = t.destination || "Unknown";
        if (!destCounts[dest]) destCounts[dest] = { bookings: 0, revenue: 0 };
        destCounts[dest].bookings++;
        destCounts[dest].revenue += Number(t.budget || 0);
      });
      const topDestinations = Object.entries(destCounts)
        .map(([name, data]) => ({ name, bookings: data.bookings, revenue: `$${data.revenue.toLocaleString()}` }))
        .sort((a, b) => b.bookings - a.bookings)
        .slice(0, 5);

      const roleCounts: Record<string, number> = {};
      allUsers.forEach(u => {
        const role = u.role || "user";
        roleCounts[role] = (roleCounts[role] || 0) + 1;
      });
      const userDemographics = Object.entries(roleCounts)
        .map(([segment, count]) => ({
          segment: segment.charAt(0).toUpperCase() + segment.slice(1) + "s",
          percentage: Math.round((count / totalUsers) * 100),
        }))
        .sort((a, b) => b.percentage - a.percentage);

      const now = new Date();
      const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const weeklyActivity = weekDays.map((day, i) => {
        const dayDate = new Date(now);
        dayDate.setDate(now.getDate() - (now.getDay() - i));
        const dayUsers = allUsers.filter(u => {
          if (!u.createdAt) return false;
          const d = new Date(u.createdAt);
          return d.toDateString() === dayDate.toDateString();
        }).length;
        return { day, users: dayUsers };
      });

      const avgRating = allReviews.length > 0
        ? allReviews.reduce((sum, r) => sum + (r.rating || 0), 0) / allReviews.length
        : 0;

      res.json({
        metrics: [
          { label: "Total Users", value: totalUsers.toLocaleString(), change: `+${allUsers.filter(u => { const d = u.createdAt ? new Date(u.createdAt) : null; return d && d > new Date(now.getTime() - 30*24*60*60*1000); }).length} this month`, positive: true },
          { label: "Total Bookings", value: allBookings.length.toLocaleString(), change: `${completedBookings.length} completed`, positive: true },
          { label: "Total Revenue", value: `$${totalRevenue.toLocaleString()}`, change: `${allBookings.filter(b => b.status === "pending").length} pending`, positive: true },
          { label: "Avg Rating", value: avgRating.toFixed(1), change: `${allReviews.length} reviews`, positive: avgRating >= 4.0 },
        ],
        topDestinations,
        userDemographics,
        weeklyActivity,
      });
    } catch (err) {
      console.error("Admin analytics error:", err);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

// GET /api/admin/analytics/export?from=&to=&format=csv — CSV download of the same data the
// analytics overview shows, optionally filtered to a created-at date range. Additive; the
// overview endpoint is untouched.
router.get("/api/admin/analytics/export", isAuthenticated, async (req, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  try {
    const fromParam = typeof req.query.from === "string" && req.query.from ? new Date(req.query.from) : null;
    const toParam = typeof req.query.to === "string" && req.query.to ? new Date(req.query.to) : null;
    const from = fromParam && !isNaN(fromParam.getTime()) ? fromParam : null;
    const to = toParam && !isNaN(toParam.getTime()) ? toParam : null;
    const inRange = (d: Date | string | null | undefined) => {
      if (!from && !to) return true;
      if (!d) return false;
      const t = new Date(d).getTime();
      if (from && t < from.getTime()) return false;
      if (to && t > to.getTime()) return false;
      return true;
    };

    const allUsers = (await getAllUsersBasic()).filter(u => inRange(u.createdAt as any));
    const allBookings = (await storage.getServiceBookings({})).filter(b => inRange(b.createdAt as any));
    const allTrips = (await getAllTrips()).filter((t: any) => inRange(t.createdAt));
    const allReviews = (await getAllServiceReviews()).filter((r: any) => inRange(r.createdAt));

    const completedBookings = allBookings.filter(b => b.status === "completed");
    const totalRevenue = completedBookings.reduce((sum, b) => sum + parseFloat(b.totalAmount || "0"), 0);
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum: number, r: any) => sum + (r.rating || 0), 0) / allReviews.length
      : 0;

    const destCounts: Record<string, { bookings: number; revenue: number }> = {};
    allTrips.forEach((t: any) => {
      const dest = t.destination || "Unknown";
      if (!destCounts[dest]) destCounts[dest] = { bookings: 0, revenue: 0 };
      destCounts[dest].bookings++;
      destCounts[dest].revenue += Number(t.budget || 0);
    });

    const roleCounts: Record<string, number> = {};
    allUsers.forEach(u => {
      const role = u.role || "user";
      roleCounts[role] = (roleCounts[role] || 0) + 1;
    });

    const esc = (v: unknown) => {
      let s = String(v ?? "");
      // Neutralize spreadsheet formula injection: a leading =, +, -, @, tab, or CR would be
      // evaluated by Excel/Sheets even inside a quoted cell. Prefix with an apostrophe.
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines: string[] = [];
    lines.push("Section,Label,Value");
    lines.push(`Range,From,${esc(from ? from.toISOString() : "all time")}`);
    lines.push(`Range,To,${esc(to ? to.toISOString() : "now")}`);
    lines.push(`Metrics,Total Users,${allUsers.length}`);
    lines.push(`Metrics,Total Bookings,${allBookings.length}`);
    lines.push(`Metrics,Completed Bookings,${completedBookings.length}`);
    lines.push(`Metrics,Total Revenue,${totalRevenue.toFixed(2)}`);
    lines.push(`Metrics,Avg Rating,${avgRating.toFixed(2)}`);
    lines.push(`Metrics,Total Reviews,${allReviews.length}`);
    Object.entries(destCounts)
      .sort((a, b) => b[1].bookings - a[1].bookings)
      .forEach(([name, d]) => lines.push(`Top Destinations,${esc(name)},${d.bookings} trips / $${d.revenue.toFixed(2)}`));
    Object.entries(roleCounts).forEach(([role, count]) => lines.push(`User Roles,${esc(role)},${count}`));

    const filename = `analytics-export-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Admin analytics export error:", err);
    res.status(500).json({ message: "Failed to export analytics" });
  }
});

  // Country/Region Analytics

router.get("/api/admin/analytics/by-country", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { expertsByCountry, providersByCountry, tripsByDestination } = await getAnalyticsByCountry();

      // Get bookings summary
      const allBookings = await storage.getServiceBookings({});
      const bookingsByStatus = {
        total: allBookings.length,
        completed: allBookings.filter(b => b.status === "completed").length,
        pending: allBookings.filter(b => b.status === "pending").length,
        cancelled: allBookings.filter(b => b.status === "cancelled").length,
      };

      res.json({
        expertsByCountry: expertsByCountry.map(e => ({
          country: e.country || "Unknown",
          total: e.count,
          approved: e.approved || 0,
          pending: e.pending || 0,
        })),
        providersByCountry: providersByCountry.map(p => ({
          country: p.country || "Unknown",
          total: p.count,
          approved: p.approved || 0,
          pending: p.pending || 0,
        })),
        tripsByDestination: tripsByDestination.map(t => ({
          destination: t.destination || "Unknown",
          count: t.count,
        })),
        bookingsSummary: bookingsByStatus,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Country analytics error:", err);
      res.status(500).json({ message: "Failed to fetch country analytics" });
    }
  });

  // Expert Analytics - detailed breakdown

router.get("/api/admin/analytics/experts", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { byCountry, byCity, statusSummary, byExperience } = await getExpertAnalytics();

      res.json({
        byCountry: byCountry.map(c => ({
          country: c.country || "Unknown",
          total: c.count,
          approved: c.approved || 0,
        })),
        byCity: byCity.map(c => ({
          city: c.city || "Unknown",
          country: c.country || "",
          count: c.count,
        })),
        statusSummary: {
          total: statusSummary.reduce((sum, s) => sum + s.count, 0),
          pending: statusSummary.find(s => s.status === "pending")?.count || 0,
          approved: statusSummary.find(s => s.status === "approved")?.count || 0,
          rejected: statusSummary.find(s => s.status === "rejected")?.count || 0,
        },
        byExperience: byExperience.map(e => ({
          years: e.years || "Unknown",
          count: e.count,
        })),
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Expert analytics error:", err);
      res.status(500).json({ message: "Failed to fetch expert analytics" });
    }
  });

  // Provider Analytics - detailed breakdown

router.get("/api/admin/analytics/providers", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { byBusinessType, byCountry, statusSummary, activeServices, topProviders } = await getProviderAnalytics();

      res.json({
        byBusinessType: byBusinessType.map(b => ({
          type: b.businessType || "Unknown",
          total: b.count,
          approved: b.approved || 0,
        })),
        byCountry: byCountry.map(c => ({
          country: c.country || "Unknown",
          total: c.count,
          approved: c.approved || 0,
        })),
        statusSummary: {
          total: statusSummary.reduce((sum, s) => sum + s.count, 0),
          pending: statusSummary.find(s => s.status === "pending")?.count || 0,
          approved: statusSummary.find(s => s.status === "approved")?.count || 0,
          rejected: statusSummary.find(s => s.status === "rejected")?.count || 0,
        },
        activeServicesCount: activeServices[0]?.count || 0,
        topProviders: topProviders.map(p => ({
          serviceName: p.serviceName,
          bookings: p.bookingsCount || 0,
          revenue: `$${Number(p.totalRevenue || 0).toLocaleString()}`,
          rating: Number(p.averageRating || 0).toFixed(1),
        })),
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Provider analytics error:", err);
      res.status(500).json({ message: "Failed to fetch provider analytics" });
    }
  });

  // === Tourism Analytics Dashboard ===

router.get("/api/admin/analytics/tourism", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const {
        destinationDemand, bookingTrends, sourceMarkets, usersByMonth,
        spendingPatterns, allTrips,
      } = await getTourismAnalytics();

      const partyComposition = {
        solo: 0,
        couples: 0,
        families: 0,
        groups: 0,
      };

      allTrips.forEach(trip => {
        const adults = trip.adults || 1;
        const kids = trip.kids || 0;
        const total = trip.numberOfTravelers || adults + kids;

        if (total === 1) {
          partyComposition.solo++;
        } else if (total === 2 && kids === 0) {
          partyComposition.couples++;
        } else if (kids > 0) {
          partyComposition.families++;
        } else if (total > 2) {
          partyComposition.groups++;
        } else {
          partyComposition.couples++;
        }
      });

      // NEW-1 (V3): getTourismSummaryMetrics never returned seasonality/eventTypes — those
      // come from their own (previously imported-but-uncalled) query helpers.
      const [{ totalBookings, completedBookings, avgTripDuration }, seasonality, eventTypes] = await Promise.all([
        getTourismSummaryMetrics(),
        getTourismSeasonality(),
        getTourismEventTypes(),
      ]);
      const totalTrips = allTrips.length;

      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

      res.json({
        destinationDemand: destinationDemand.map(d => ({
          destination: d.destination || "Unknown",
          searches: d.searchCount,
          totalBudget: Math.round(Number(d.totalBudget || 0)),
          avgBudget: Math.round(Number(d.avgBudget || 0)),
        })),
        bookingTrends: bookingTrends.map(b => ({
          month: b.month,
          bookings: b.count,
          revenue: Math.round(Number(b.revenue || 0)),
        })),
        sourceMarkets: sourceMarkets.map(s => ({
          country: s.country || "Unknown",
          travelers: s.count,
        })),
        userGrowth: usersByMonth.map(u => ({
          month: u.month,
          users: u.count,
        })),
        spendingPatterns: spendingPatterns.map(s => ({
          destination: s.destination || "Unknown",
          avgSpend: Math.round(Number(s.avgSpend || 0)),
          minSpend: Math.round(Number(s.minSpend || 0)),
          maxSpend: Math.round(Number(s.maxSpend || 0)),
          trips: s.tripCount,
        })),
        partyComposition: [
          { type: "Solo", count: partyComposition.solo, color: "#8884d8" },
          { type: "Couples", count: partyComposition.couples, color: "#82ca9d" },
          { type: "Families", count: partyComposition.families, color: "#ffc658" },
          { type: "Groups", count: partyComposition.groups, color: "#ff7c43" },
        ],
        seasonality: monthNames.map((name, i) => {
          const monthData = seasonality.find(s => s.month === i + 1);
          return {
            month: name,
            monthNum: i + 1,
            bookings: monthData?.count || 0,
            avgBudget: Math.round(Number(monthData?.avgBudget || 0)),
          };
        }),
        eventTypes: eventTypes.map(e => ({
          type: e.eventType || "vacation",
          count: e.count,
        })),
        summary: {
          totalTrips,
          totalBookings: totalBookings[0]?.count || 0,
          completedBookings: completedBookings[0]?.count || 0,
          totalRevenue: Math.round(Number(completedBookings[0]?.revenue || 0)),
          avgTripDuration: Math.round(Number(avgTripDuration[0]?.avgDays || 0)),
          avgPartySize: totalTrips > 0 
            ? Math.round(allTrips.reduce((sum, t) => sum + (t.numberOfTravelers || t.adults || 1) + (t.kids || 0), 0) / totalTrips * 10) / 10
            : 0,
        },
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Tourism analytics error:", err);
      res.status(500).json({ message: "Failed to fetch tourism analytics" });
    }
  });

  // === Audit Logs ===

/**
 * GET /api/admin/audit-logs/role-changes
 * Returns paginated role-change events from access_audit_logs.
 * Query params: limit, offset, targetUserId, dateFrom, dateTo
 */
router.get("/api/admin/audit-logs/role-changes", isAuthenticated, requireAdminLocal, async (req, res) => {
  try {
    const limit  = Math.min(parseInt(String(req.query.limit  ?? "25"), 10) || 25, 100);
    const offset = parseInt(String(req.query.offset ?? "0"),  10) || 0;
    const targetUserId = req.query.targetUserId ? String(req.query.targetUserId) : undefined;
    const dateFrom = req.query.dateFrom ? new Date(String(req.query.dateFrom)) : undefined;
    const dateTo   = req.query.dateTo   ? new Date(String(req.query.dateTo) + "T23:59:59Z") : undefined;

    const result = await getRoleChangeAuditLogs({ targetUserId, dateFrom, dateTo, limit, offset });
    res.json({ ...result, limit, offset });
  } catch (err) {
    console.error("Audit-log role-changes error:", err);
    res.status(500).json({ message: "Failed to fetch audit logs" });
  }
});

/**
 * GET /api/admin/audit-logs/all  (ops gap 12, fix queue row 112; ledger `2026-10-22-audit-log-all-actions`)
 * Every audited action, newest first, paged (`limit` capped at AUDIT_LOG_PAGE_MAX, `offset`), filtered by `action`,
 * `actor` (a user id, or an email), `resourceType`, `resourceId` and `dateFrom`/`dateTo` (YYYY-MM-DD, inclusive).
 * The same guard as role-changes: `isAuthenticated` + `requireAdminLocal`, under the blanket `/api/admin` guard (§2).
 * A malformed date or page is a 400.
 */
router.get("/api/admin/audit-logs/all", isAuthenticated, requireAdminLocal, async (req, res) => {
  const parsed = parseAuditLogQuery(req.query as Record<string, unknown>);
  if (!parsed.ok) return res.status(400).json({ message: "Invalid filter", code: parsed.reason });
  try {
    const result = await listAuditLogs(parsed.filters);
    res.json({ ...result, limit: parsed.filters.limit, offset: parsed.filters.offset });
  } catch (err) {
    console.error("Audit-log list error:", (err as Error)?.message);
    res.status(500).json({ message: "Failed to fetch audit logs" });
  }
});

/**
 * GET /api/admin/audit-logs?resourceType=&resourceId=  (provenance spine move 5)
 * The per-resource audit timeline: every logged action against ONE resource, newest first. Makes
 * the "write-only in practice" audit log readable — the approve/reject/edit-review/refund/dispute
 * rows the platform already writes become queryable by (resourceType, resourceId). Admin-gated.
 */
router.get("/api/admin/audit-logs", isAuthenticated, requireAdminLocal, async (req, res) => {
  try {
    const resourceType = req.query.resourceType ? String(req.query.resourceType) : "";
    const resourceId = req.query.resourceId ? String(req.query.resourceId) : "";
    if (!resourceType || !resourceId) {
      return res.status(400).json({ message: "resourceType and resourceId are required" });
    }
    const limit = Math.min(parseInt(String(req.query.limit ?? "50"), 10) || 50, 100);
    const offset = parseInt(String(req.query.offset ?? "0"), 10) || 0;
    const result = await getAuditLogsForResource({ resourceType, resourceId, limit, offset });
    res.json({ ...result, limit, offset });
  } catch (err) {
    console.error("Audit-log resource error:", err);
    res.status(500).json({ message: "Failed to fetch audit logs" });
  }
});

  // === Admin System Health ===

router.get("/api/admin/system/health", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const dbStart = Date.now();
      let dbStatus = "operational";
      try {
        await pingDb();
      } catch {
        // DB ping failure is represented as degraded status — never abort the health response.
        dbStatus = "degraded";
      }
      const dbLatency = Date.now() - dbStart;

      const services = [
        { service: "Web Server", status: "operational", uptime: "99.9%", latency: `${process.uptime().toFixed(0)}s uptime` },
        { service: "Database", status: dbStatus, uptime: dbLatency < 100 ? "99.9%" : "99.0%", latency: `${dbLatency}ms` },
        { service: "AI Processing", status: "operational", uptime: "99.5%" },
        { service: "Payment Gateway", status: "operational", uptime: "99.9%" },
        { service: "Email Service", status: "operational", uptime: "99.5%" },
        { service: "CDN", status: "operational", uptime: "99.9%" },
      ];

      let aiUsage = { used: 0, limit: 1000000, cost: "$0" };
      let apiUsage = { transactions: 0, volume: "$0" };
      try {
        const { aiUsageService: aiSvc } = await import('../services/ai-usage.service');
        const summary = await aiSvc.getSummary();
        aiUsage = { used: summary.totalTokens || 0, limit: 1000000, cost: `$${(summary.totalCostDollars || 0).toFixed(2)}` };
      } catch (aiErr) {
        console.warn("[admin/system-health] Could not load AI usage summary — returning defaults:", aiErr);
      }

      try {
        const allBookings = await storage.getServiceBookings({});
        const completedBookings = allBookings.filter(b => b.status === "completed");
        const volume = completedBookings.reduce((sum, b) => sum + parseFloat(b.totalAmount || "0"), 0);
        apiUsage = { transactions: allBookings.length, volume: `$${volume.toLocaleString()}` };
      } catch (bookingErr) {
        console.warn("[admin/system-health] Could not load booking usage stats — returning defaults:", bookingErr);
      }

      res.json({
        services,
        apiUsage: {
          claude: aiUsage,
          stripe: apiUsage,
          email: { sent: 0, bounceRate: "0%" },
        },
      });
    } catch (err) {
      console.error("System health error:", err);
      res.status(500).json({ message: "Failed to fetch system health" });
    }
  });

  // === Admin Test Email ===

  function adminTestEmailRefusal(suppressed: string): { reason: string; error: string } {
    if (suppressed === "sends_disabled") {
      return { reason: "sends_flag", error: "Refused by the sends flag (EMAIL_SENDS_ENABLED is not true)" };
    }
    if (suppressed === "template_not_allowed") {
      return { reason: "allowlist", error: "Refused by the template allowlist (EMAIL_TEMPLATE_ALLOWLIST)" };
    }
    if (suppressed === "kill_switch") {
      return { reason: "kill_switch", error: "Refused by the notification kill switch (email_notifications_enabled is off)" };
    }
    if (suppressed === "development_gate") {
      return { reason: "development_gate", error: "Refused by the development no-send gate" };
    }
    return { reason: suppressed, error: `Refused before send (${suppressed})` };
  }

  router.post("/api/admin/system/email-key-diagnostic", isAuthenticated, resendDiagnosticHandler({
    isAdmin: async (userId) => {
      const user = await getFullAdminUser(userId);
      return Boolean(user && isAdminRole(user.role));
    },
    buildCommit: () => getBuildInfo().commit,
  }));

  router.post("/api/admin/system/test-email", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ message: "Unauthorized" });

      const adminUser = await getFullAdminUser(userId);
      if (!adminUser || !isAdminRole(adminUser.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      // Optional custom recipient — falls back to admin's own address.
      const rawTo = (req.body?.to as string | undefined)?.trim();
      if (rawTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTo)) {
        return res.status(400).json({ ok: false, error: "Invalid email address in 'to' field" });
      }
      const toEmail = rawTo || adminUser.email;
      if (!toEmail) {
        return res.status(400).json({ ok: false, error: "Admin account has no email address on file" });
      }

      // Production sends through sendEmail, so EMAIL_SENDS_ENABLED, the template
      // allowlist, and the notification switch all apply. The unit-test hook
      // still replaces that call.
      const { getAppBaseUrl, sendEmail } = await import("../services/email.service");
      const appUrl = getAppBaseUrl();

      const apiKey = resolveResendKey().key;
      const from = process.env.EMAIL_FROM_NOREPLY ?? process.env.EMAIL_FROM;
      const replyTo = process.env.EMAIL_REPLY_TO ?? toEmail;
      if (!apiKey) return res.status(502).json({ ok: false, error: "RESEND_API_KEY is not configured" });
      if (!from) return res.status(502).json({ ok: false, error: "EMAIL_FROM is not configured" });

      const emailPayload: Record<string, unknown> = {
        from,
        to: toEmail,
        replyTo,
        subject: "[Traveloure] Test email — delivery verified",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #FF385C; margin-bottom: 8px;">Test Email</h2>
            <p style="color: #374151;">Hi ${escHtml(adminUser.firstName ?? adminUser.email)},</p>
            <p style="color: #374151;">
              This is a test email sent from the Traveloure admin panel to confirm that email
              delivery is working correctly.
            </p>
            <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background: #F9FAFB; border-radius: 8px; overflow: hidden;">
              <tr>
                <td style="padding: 12px 16px; color: #6B7280; width: 40%;">Sent to</td>
                <td style="padding: 12px 16px; color: #111827; font-weight: 600;">${escHtml(toEmail)}</td>
              </tr>
              <tr style="background: #F3F4F6;">
                <td style="padding: 12px 16px; color: #6B7280;">Sent at</td>
                <td style="padding: 12px 16px; color: #111827; font-weight: 600;">${new Date().toISOString()}</td>
              </tr>
              <tr>
                <td style="padding: 12px 16px; color: #6B7280;">Platform</td>
                <td style="padding: 12px 16px; color: #111827; font-weight: 600;">${appUrl}</td>
              </tr>
            </table>
            <p style="color: #9CA3AF; font-size: 12px; margin-top: 32px;">
              This email was triggered manually from the admin system settings page.<br>
              If you did not initiate this, another admin may have sent it.
            </p>
          </div>
        `,
        text: [
          "Test Email",
          "",
          `Hi ${adminUser.firstName ?? adminUser.email},`,
          "",
          "This is a test email sent from the Traveloure admin panel to confirm that email delivery is working correctly.",
          "",
          `Sent to:  ${toEmail}`,
          `Sent at:  ${new Date().toISOString()}`,
          `Platform: ${appUrl}`,
          "",
          "This email was triggered manually from the admin system settings page.",
        ].join("\n"),
      };

      // Use test hook when set (unit tests only). Production goes through sendEmail.
      const sender = _adminTestEmailHooks.resendSend
        ? _adminTestEmailHooks.resendSend
        : async (payload: Record<string, unknown>) => {
            const result = await sendEmail({
              to: String(payload.to ?? ""),
              subject: String(payload.subject ?? ""),
              html: String(payload.html ?? ""),
              text: typeof payload.text === "string" ? payload.text : undefined,
              replyTo: typeof payload.replyTo === "string" && payload.replyTo.length > 0 ? payload.replyTo : undefined,
              emailType: "admin_test_email",
            });
            if (result.suppressed) return { data: null, error: null, suppressed: result.suppressed };
            if (!result.ok) return { data: null, error: { message: result.error ?? "Email was not sent" } };
            return { data: result.id ? { id: result.id } : null, error: null };
          };

      const timeoutMs = _adminTestEmailHooks.resendTimeoutMs ?? 12_000;

      let sendResult: { data: { id?: string } | null; error: { message?: string } | null; suppressed?: string };
      try {
        sendResult = await Promise.race([
          sender(emailPayload),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error("__RESEND_TIMEOUT__")),
              timeoutMs,
            ),
          ),
        ]);
      } catch (sendErr) {
        const errMsg = (sendErr as Error)?.message ?? String(sendErr);
        if (errMsg === "__RESEND_TIMEOUT__") {
          console.error("[admin/test-email] Resend API timed out after", timeoutMs, "ms");
          return res.status(504).json({
            ok: false,
            error: "Email service did not respond in time. Please try again.",
          });
        }
        console.error("[admin/test-email] send error:", errMsg);
        return res.status(502).json({ ok: false, error: errMsg });
      }

      const { data: emailData, error: emailError, suppressed } = sendResult;

      if (suppressed) {
        const refusal = adminTestEmailRefusal(suppressed);
        console.warn(`[admin/test-email] not sent (${suppressed}) email_type=admin_test_email`);
        return res.json({ ok: false, suppressed, reason: refusal.reason, error: refusal.error, to: toEmail });
      }

      if (emailError) {
        const msg = String((emailError as { message?: string }).message ?? emailError);
        console.error("[admin/test-email] Resend error:", msg);
        return res.status(502).json({ ok: false, error: msg });
      }

      const emailId = (emailData as { id?: string } | null)?.id;
      return res.json({ ok: true, id: emailId, to: toEmail });
    } catch (err) {
      console.error("[admin/test-email] unexpected error:", err);
      return res.status(500).json({ ok: false, error: "Internal server error" });
    }
  });

  // #1426: "sent" is not "delivered". The send call only proves Resend ACCEPTED the message; this
  // reads Resend's own record of what happened to it (`last_event`: delivered, bounced, …) so the
  // test panel can say which. Under the /api/admin blanket guard (§2). The id is Resend's, echoed
  // back from the send; its shape is checked so nothing else is forwarded upstream.
  router.get("/api/admin/system/test-email/:id", async (req, res) => {
    const id = String(req.params.id ?? "");
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
      return res.status(400).json({ ok: false, error: "Invalid message id" });
    }
    try {
      let getter = _adminTestEmailHooks.resendGet;
      if (!getter) {
        const apiKey = resolveResendKey().key;
        if (!apiKey) return res.status(502).json({ ok: false, error: "RESEND_API_KEY is not configured" });
        const { Resend } = await import("resend");
        const client = new Resend(apiKey);
        getter = (messageId: string) => client.emails.get(messageId) as any;
      }
      const { data, error } = await getter(id);
      if (error) return res.status(502).json({ ok: false, error: String(error.message ?? error) });
      // §13: an absent last_event is reported as unknown, never as delivered.
      return res.json({ ok: true, id, lastEvent: data?.last_event ?? null });
    } catch (err) {
      console.error("[admin/test-email] status read failed:", (err as Error)?.message ?? err);
      return res.status(502).json({ ok: false, error: "Could not read the delivery status" });
    }
  });

  // === Admin Global Search ===

router.get("/api/admin/search", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const q = (req.query.q as string) || "";
      if (!q.trim()) {
        return res.json({ results: [], counts: {} });
      }

      const searchPattern = `%${q}%`;

      const { matchedUsers, matchedTrips, matchedServices } = await adminGlobalSearch(searchPattern);

      const results = [
        ...matchedUsers.map(u => ({
          id: u.id,
          // Role families from shared/roles.ts — the old bare-string checks typed every
          // local_expert/travel_expert/event_planner AND every service_provider as "user".
          type: isExpertRole(u.role) ? "expert" as const : isProviderRole(u.role) ? "provider" as const : "user" as const,
          name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "Unknown",
          description: u.email || "",
          meta: `Role: ${u.role || "user"}`,
        })),
        ...matchedTrips.map(t => ({
          id: t.id,
          type: "plan" as const,
          name: t.title || "Untitled Trip",
          description: `${t.destination || "TBD"} - ${t.startDate || ""}`,
          meta: t.budget ? `Budget: $${Number(t.budget).toLocaleString()}` : undefined,
        })),
        ...matchedServices.map(s => ({
          id: s.id,
          type: "provider" as const,
          name: s.serviceName || "Unnamed Service",
          description: s.location || "",
          meta: s.averageRating ? `${s.averageRating} rating` : undefined,
        })),
      ];

      const { userCount, expertCount, tripCount, serviceCount } = await getAdminSearchCounts();

      res.json({
        results,
        counts: {
          users: userCount?.count || 0,
          experts: expertCount?.count || 0,
          providers: serviceCount?.count || 0,
          plans: tripCount?.count || 0,
        },
      });
    } catch (err) {
      console.error("Admin search error:", err);
      res.status(500).json({ message: "Search failed" });
    }
  });

  // === Platform Stats (Public) ===

router.get("/api/admin/notifications", isAuthenticated, async (req, res) => {
    try {
      // DB role lookup harvested from the routes.ts shadow copy — the previous
      // `claims?.role` check 403'd every real admin (no auth flow writes a role
      // claim into the session; role lives in the users table). Belt-and-suspenders
      // under the blanket adminApiGuard (§2).
      const userId = getUserId(req)!;
      const user = await storage.getUser(userId);
      if (!user || !isAdminRole(user.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      const [userNotifs, adminAlerts] = await Promise.all([
        getAdminNotifications(userId),
        db.select().from(adminNotificationsTable)
          .orderBy(desc(adminNotificationsTable.createdAt))
          .limit(50),
      ]);

      const enrichedUser = userNotifs.map(n => ({
        id: n.id,
        type: n.type?.includes("warning") || n.type?.includes("dispute") ? "warning"
          : n.type?.includes("success") || n.type?.includes("payment") ? "success"
          : n.type?.includes("alert") ? "alert"
          : "info",
        category: n.relatedType || "System",
        title: n.title || "Notification",
        message: n.message || "",
        time: n.createdAt ? getRelativeTime(n.createdAt) : "Unknown",
        createdAt: n.createdAt,
        read: n.isRead || false,
      }));

      // Platform-level alerts (reconciliation mismatches, unassigned leads,
      // service requests, etc.) live in admin_notifications with numeric ids;
      // prefix them so PATCH can route to the right table.
      const alertCategory = (type: string) =>
        type.includes("reconciliation") ? "Reconciliation"
          : type.includes("lead") || type.includes("expert") ? "Lead Routing"
          : type.includes("service") ? "Service Requests"
          : "Platform Alert";
      const enrichedAlerts = adminAlerts.map(n => ({
        id: `alert-${n.id}`,
        type: n.type?.includes("mismatch") || n.type?.includes("reconciliation") ? "warning"
          : "alert",
        category: alertCategory(n.type || ""),
        title: n.destination ? `${alertCategory(n.type || "")}: ${n.destination}` : alertCategory(n.type || ""),
        message: [n.message, n.reason].filter(Boolean).join(" — "),
        time: n.createdAt ? getRelativeTime(n.createdAt) : "Unknown",
        createdAt: n.createdAt,
        read: n.isRead || false,
      }));

      const merged = [...enrichedUser, ...enrichedAlerts]
        .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())
        .map(({ createdAt, ...rest }) => rest);

      res.json(merged);
    } catch (err) {
      console.error("Admin notifications error:", err);
      res.status(500).json({ message: "Failed to fetch notifications" });
    }
  });

  function getRelativeTime(date: Date | string): string {
    const now = new Date();
    const d = new Date(date);
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins} min ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? "s" : ""} ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  // ============================================================
  // SHAREABLE ITINERARY CARD SYSTEM
  // ============================================================

  // POST /api/itinerary-variants/:variantId/share

router.get("/api/admin/reports/destination-demand", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const destinationDemand = await getDestinationDemandReport();

      res.json({
        reportType: "destination_demand",
        generatedAt: new Date().toISOString(),
        data: destinationDemand,
        summary: {
          totalDestinations: destinationDemand.length,
          totalSearches: destinationDemand.reduce((sum, d) => sum + d.searchCount, 0),
        }
      });
    } catch (err) {
      console.error("Destination demand report error:", err);
      res.status(500).json({ message: "Failed to generate report" });
    }
  });

  // Service Provider Market Report

router.get("/api/admin/reports/provider-market", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { marketByType, topServices } = await getProviderMarketReport();

      res.json({
        reportType: "provider_market",
        generatedAt: new Date().toISOString(),
        marketByType,
        topServices,
      });
    } catch (err) {
      console.error("Provider market report error:", err);
      res.status(500).json({ message: "Failed to generate report" });
    }
  });

  // Geographic Insights Report (sell to countries/tourism boards)

router.get("/api/admin/reports/geographic-insights", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { travelerOrigins, expertCoverage } = await getGeographicInsightsReport();

      res.json({
        reportType: "geographic_insights",
        generatedAt: new Date().toISOString(),
        travelerOrigins,
        expertCoverage,
        insights: {
          topDestinations: travelerOrigins.slice(0, 5).map(t => t.country),
          underservedMarkets: expertCoverage.filter(e => e.expertCount < 3).map(e => `${e.city}, ${e.country}`),
        }
      });
    } catch (err) {
      console.error("Geographic insights error:", err);
      res.status(500).json({ message: "Failed to generate report" });
    }
  });

  // Conversion Funnel Report

router.get("/api/admin/reports/conversion-funnel", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const funnelData = await getConversionFunnelReport();

      const stages = ["search", "view", "cart", "checkout", "payment", "complete"];
      const orderedFunnel = stages.map(stage => {
        const data = funnelData.find(f => f.stage === stage);
        return {
          stage,
          count: data?.count || 0,
          uniqueUsers: data?.uniqueUsers || 0,
          avgPrice: data?.avgPrice || 0,
        };
      });

      res.json({
        reportType: "conversion_funnel",
        generatedAt: new Date().toISOString(),
        funnel: orderedFunnel,
        conversionRates: {
          searchToView: orderedFunnel[0].count > 0 ? ((orderedFunnel[1].count / orderedFunnel[0].count) * 100).toFixed(1) + "%" : "0%",
          viewToCart: orderedFunnel[1].count > 0 ? ((orderedFunnel[2].count / orderedFunnel[1].count) * 100).toFixed(1) + "%" : "0%",
          cartToComplete: orderedFunnel[2].count > 0 ? ((orderedFunnel[5].count / orderedFunnel[2].count) * 100).toFixed(1) + "%" : "0%",
        }
      });
    } catch (err) {
      console.error("Conversion funnel error:", err);
      res.status(500).json({ message: "Failed to generate report" });
    }
  });


  // Track activity/service interactions

router.get("/api/admin/reports/activity-demand", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { byActivityType, byDestination, byTripType, byOriginCountry } = await getActivityDemandReport();

      res.json({
        reportType: "activity_demand",
        generatedAt: new Date().toISOString(),
        byActivityType: byActivityType.map(a => ({
          type: a.activityType,
          views: a.views || 0,
          inquiries: a.inquiries || 0,
          bookings: a.bookings || 0,
          revenue: `$${Number(a.revenue || 0).toLocaleString()}`,
          avgPrice: `$${Number(a.avgPrice || 0).toFixed(0)}`,
          avgGroupSize: a.avgGroupSize || 0,
          conversionRate: a.views > 0 ? `${((a.bookings / a.views) * 100).toFixed(1)}%` : "0%",
        })),
        byDestination,
        byTripType,
        byOriginCountry: byOriginCountry.map(o => ({
          country: o.originCountry || "Unknown",
          activityType: o.activityType,
          bookings: o.bookings,
          avgSpend: `$${Number(o.avgSpend || 0).toFixed(0)}`,
        })),
        insights: {
          topActivities: byActivityType.slice(0, 5).map(a => a.activityType),
          highestRevenue: byActivityType.sort((a, b) => Number(b.revenue) - Number(a.revenue)).slice(0, 3).map(a => a.activityType),
          highestConversion: byActivityType.filter(a => a.views > 10).sort((a, b) => (b.bookings / b.views) - (a.bookings / a.views)).slice(0, 3).map(a => a.activityType),
        }
      });
    } catch (err) {
      console.error("Activity demand report error:", err);
      res.status(500).json({ message: "Failed to generate activity report" });
    }
  });

  // Activity trends by category (for selling to specific industries)

router.get("/api/admin/reports/activity-trends/:activityType", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const activityType = req.params.activityType;
      const { destinations, travelerProfiles } = await getActivityTrendsReport(activityType);

      res.json({
        reportType: `activity_trends_${activityType}`,
        activityType,
        generatedAt: new Date().toISOString(),
        topDestinations: destinations,
        travelerProfiles,
        summary: {
          totalBookings: destinations.reduce((sum, d) => sum + d.bookings, 0),
          totalRevenue: `$${destinations.reduce((sum, d) => sum + Number(d.revenue || 0), 0).toLocaleString()}`,
          topMarket: destinations[0]?.destination || "N/A",
        }
      });
    } catch (err) {
      console.error("Activity trends report error:", err);
      res.status(500).json({ message: "Failed to generate activity trends" });
    }
  });


  // Track enhanced trip analytics

router.get("/api/admin/reports/destination-benchmark/:destination", isAuthenticated, async (req, res) => {
    try {
      const user = req.user as any;
      if (!isAdminRole(user?.claims?.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const destination = decodeURIComponent(req.params.destination);
      const { metrics, sourceMarkets, tripPurposes, partyTypes, activities, seasonality } = await getDestinationBenchmarkReport(destination);

      res.json({
        reportType: "destination_benchmark",
        destination,
        generatedAt: new Date().toISOString(),
        overview: metrics[0] || {},
        sourceMarkets: sourceMarkets.map(s => ({
          country: s.country || "Unknown",
          visitors: s.count,
          avgSpend: `$${Number(s.avgSpend || 0).toLocaleString()}`,
          share: metrics[0]?.totalTrips ? `${((s.count / metrics[0].totalTrips) * 100).toFixed(1)}%` : "0%",
        })),
        tripPurposes: tripPurposes.map(t => ({
          purpose: t.purpose || "Unknown",
          count: t.count,
        })),
        partyTypes: partyTypes.map(p => ({
          type: p.composition || "Unknown",
          count: p.count,
          avgSpend: `$${Number(p.avgSpend || 0).toLocaleString()}`,
        })),
        topActivities: activities.map(a => ({
          activity: a.activityType,
          bookings: a.bookings,
          revenue: `$${Number(a.revenue || 0).toLocaleString()}`,
        })),
        seasonality: seasonality.map(s => ({
          month: s.month?.trim() || "Unknown",
          bookings: s.count,
        })),
        insights: {
          topSourceMarket: sourceMarkets[0]?.country || "N/A",
          primaryTripPurpose: tripPurposes[0]?.purpose || "N/A",
          mostPopularActivity: activities[0]?.activityType || "N/A",
          peakSeason: seasonality[0]?.month?.trim() || "N/A",
        }
      });
    } catch (err) {
      console.error("Destination benchmark error:", err);
      res.status(500).json({ message: "Failed to generate benchmark report" });
    }
  });


  // === AUTO-INFER ANALYTICS FROM USER BEHAVIOR ===
  
  // Middleware/helper to infer trip analytics from itinerary data
  async function inferTripAnalytics(tripId: string, userId: string) {
    try {
      const { tripAnalyticsEnhanced } = await import("@shared/schema");
      
      // Get trip data
      const trip = await storage.getTrip(tripId);
      if (!trip) return;

      // Get itinerary items for this trip
      const itineraryData = await getGeneratedItinerary(tripId);
      const items = itineraryData?.itineraryData as any;

      // Infer party composition from travelers + event type
      let partyComposition = "group";
      const travelers = trip.numberOfTravelers || 1;
      const eventType = trip.eventType || "vacation";
      
      if (travelers === 1) partyComposition = "solo";
      else if (travelers === 2 && ["honeymoon", "anniversary", "proposal", "romantic"].includes(eventType)) partyComposition = "couple";
      else if (travelers <= 4 && eventType === "vacation") partyComposition = "family";
      else partyComposition = "group";

      // Infer if has children from activities (look for kid-friendly keywords)
      let hasChildren = false;
      if (items?.dailyItinerary) {
        const allActivities = JSON.stringify(items.dailyItinerary).toLowerCase();
        hasChildren = allActivities.includes("kid") || allActivities.includes("child") || 
                     allActivities.includes("family") || allActivities.includes("playground") ||
                     allActivities.includes("zoo") || allActivities.includes("aquarium");
      }

      // Calculate length of stay
      const startDate = trip.startDate ? new Date(trip.startDate) : null;
      const endDate = trip.endDate ? new Date(trip.endDate) : null;
      const lengthOfStay = startDate && endDate ? Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) : null;

      // Determine season
      let season = null;
      if (startDate) {
        const month = startDate.getMonth();
        if (month >= 2 && month <= 4) season = "spring";
        else if (month >= 5 && month <= 7) season = "summer";
        else if (month >= 8 && month <= 10) season = "fall";
        else season = "winter";
      }

      // Infer destination details
      const destination = trip.destination || "";
      // Try to extract country from destination string
      const destinationParts = destination.split(",").map(s => s.trim());
      const destinationCity = destinationParts[0] || destination;
      const destinationCountry = destinationParts.length > 1 ? destinationParts[destinationParts.length - 1] : null;

      // Infer price segment from budget
      let priceSegment = "mid-range";
      const budget = parseFloat(trip.budget || "0");
      const dailyBudget = lengthOfStay && lengthOfStay > 0 ? budget / lengthOfStay : budget;
      if (dailyBudget < 100) priceSegment = "budget";
      else if (dailyBudget < 300) priceSegment = "mid-range";
      else if (dailyBudget < 500) priceSegment = "luxury";
      else priceSegment = "ultra-luxury";

      // Infer primary activity from itinerary
      let primaryActivity = null;
      if (items?.dailyItinerary) {
        const activityCounts: Record<string, number> = {};
        for (const day of items.dailyItinerary) {
          for (const activity of day.activities || []) {
            const type = activity.type || activity.category || "sightseeing";
            activityCounts[type] = (activityCounts[type] || 0) + 1;
          }
        }
        primaryActivity = Object.entries(activityCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      }

      // Upsert analytics record
      await upsertTripAnalyticsEnhanced({
        tripId,
        userId,
        destinationCity,
        destinationCountry,
        tripStartDate: startDate,
        tripEndDate: endDate,
        lengthOfStay,
        season,
        partySize: travelers,
        partyComposition,
        hasChildren,
        tripPurpose: eventType,
        totalBudget: trip.budget,
        priceSegment,
        primaryActivity,
      });

      return true;
    } catch (err) {
      console.error("Error inferring trip analytics:", err);
      return false;
    }
  }

  // === Review Moderation Routes (REV-MOD) ===

// ─── Message-abuse moderation queue (migration 228) ──────────────────────────
// GET  /api/admin/message-reports   — list reports filterable by status
// PATCH /api/admin/message-reports/:id — update status + optional admin note

router.get("/api/admin/message-reports", isAuthenticated, requireStaff("message_reports"), async (req, res) => {
  try {
    const statusParam = (req.query.status as string) || "pending";
    const rows = await db
      .select({
        id: messageReports.id,
        reporterId: messageReports.reporterId,
        reportedUserId: messageReports.reportedUserId,
        messageId: messageReports.messageId,
        reportType: messageReports.reportType,
        reason: messageReports.reason,
        details: messageReports.details,
        status: messageReports.status,
        adminNote: messageReports.adminNote,
        createdAt: messageReports.createdAt,
      })
      .from(messageReports)
      .where(eq(messageReports.status, statusParam))
      .orderBy(desc(messageReports.createdAt))
      .limit(100);

    const enriched = await Promise.all(
      rows.map(async (row) => {
        const reporter = await storage.getUser(row.reporterId);
        const reported = await storage.getUser(row.reportedUserId);
        let messageText: string | null = null;
        if (row.messageId) {
          const [msg] = await db
            .select({ message: userAndExpertChats.message })
            .from(userAndExpertChats)
            .where(eq(userAndExpertChats.id, row.messageId));
          messageText = msg?.message ?? null;
        }
        return {
          ...row,
          reporterName: reporter
            ? [reporter.firstName, reporter.lastName].filter(Boolean).join(" ") || reporter.email || "Unknown"
            : "Unknown",
          reportedUserName: reported
            ? [reported.firstName, reported.lastName].filter(Boolean).join(" ") || reported.email || "Unknown"
            : "Unknown",
          messageText,
        };
      }),
    );
    res.json(enriched);
  } catch (err) {
    console.error("Admin message-reports list error:", err);
    res.status(500).json({ message: "Failed to fetch reports" });
  }
});

// Ops gap 10 (ledger `2026-10-22-report-message-context`): the read-only thread behind one report. Its own grant,
// `report_context` (reading private messages is not `message_reports`). `before`/`after` are clamped to 25 each,
// default 10. Every successful open writes exactly one audit row; a refused or unknown report writes none.
router.get("/api/admin/message-reports/:id/context", isAuthenticated, requireStaff("report_context"), async (req, res) => {
  try {
    const before = clampReportContextCount(req.query.before);
    const after = clampReportContextCount(req.query.after);
    const result = await loadReportContext(req.params.id, before, after);
    if (!result) return res.status(404).json({ message: "Report not found" });
    const auditWarning = await recordAdminDecisionAudit({
      ...(await decisionActor(req)),
      action: MESSAGE_REPORT_CONTEXT_VIEWED_ACTION,
      resourceType: MESSAGE_REPORT_RESOURCE,
      resourceId: req.params.id,
      targetUserId: result.reportedUserId,
      beforeStatus: null,
      afterStatus: null,
      metadata: {
        mode: result.payload.mode,
        before: result.payload.before,
        after: result.payload.after,
        messageCount: result.payload.messages.length,
      },
    });
    res.json(auditWarning ? { ...result.payload, auditWarning } : result.payload);
  } catch (err) {
    console.error("Admin message-report context error:", err);
    res.status(500).json({ message: "Failed to load the conversation" });
  }
});

router.patch("/api/admin/message-reports/:id", isAuthenticated, requireStaff("message_reports"), async (req, res) => {
  try {
    const actorId = getUserId(req)!;
    const { status, adminNote } = req.body;
    const VALID_STATUSES = ["reviewed", "actioned", "dismissed"];
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: `status must be one of: ${VALID_STATUSES.join(", ")}` });
    }
    const [existing] = await db
      .select({
        id: messageReports.id,
        status: messageReports.status,
        reportedUserId: messageReports.reportedUserId,
      })
      .from(messageReports)
      .where(eq(messageReports.id, req.params.id));
    if (!existing) return res.status(404).json({ message: "Report not found" });
    const [updated] = await db
      .update(messageReports)
      .set({ status, adminNote: adminNote ?? null, reviewedBy: actorId, reviewedAt: new Date() })
      .where(eq(messageReports.id, req.params.id))
      .returning({ id: messageReports.id, status: messageReports.status });
    if (!updated) return res.status(404).json({ message: "Report not found" });
    const auditWarning = await recordAdminDecisionAudit({
      ...(await decisionActor(req)),
      action: MESSAGE_REPORT_DECISION_ACTION,
      resourceType: MESSAGE_REPORT_RESOURCE,
      resourceId: req.params.id,
      targetUserId: existing.reportedUserId,
      beforeStatus: existing.status ?? null,
      afterStatus: updated.status ?? null,
      metadata: { adminNote: adminNote ?? null },
    });
    res.json(auditWarning ? { ...updated, auditWarning } : updated);
  } catch (err) {
    console.error("Admin message-report update error:", err);
    res.status(500).json({ message: "Failed to update report" });
  }
});

// ─────────────────────────────────────────────────────────────────────────────

router.get("/api/admin/reviews", isAuthenticated, async (req, res) => {
    try {
      const actorId0 = getUserId(req)!;
      const adminUser = await getAdminRole(actorId0);
      if (!adminUser || !isAdminRole(adminUser.role)) return res.status(403).json({ message: "Admin access required" });
      const status = req.query.status as string | undefined;
      const rows = await getAdminReviews(status);
      // Enrich with traveler + service names
      const enriched = await Promise.all(rows.map(async r => {
        const traveler = await storage.getUser(r.travelerId);
        const service = await storage.getProviderServiceById(r.serviceId);
        const logs = await getReviewModerationLogs(r.id);
        return {
          id: r.id,
          serviceId: r.serviceId,
          travelerId: r.travelerId,
          rating: r.rating,
          reviewText: r.reviewText ?? null,
          responseText: r.responseText ?? null,
          responseAt: r.responseAt ?? null,
          // §06d: the provider's public reply (distinct from the legacy responseText/responseAt
          // above) — moderators see it here, read-only in v1 (no clear-reply admin action).
          providerReply: r.providerReply ?? null,
          providerRepliedAt: r.providerRepliedAt ?? null,
          status: r.status,
          flagReason: r.flagReason ?? null,
          moderatedAt: r.moderatedAt ?? null,
          createdAt: r.createdAt,
          travelerName: traveler ? [traveler.firstName, traveler.lastName].filter(Boolean).join(" ") || traveler.email : "Unknown",
          serviceName: service?.serviceName ?? "Unknown Service",
          logs,
        };
      }));
      res.json(enriched);
    } catch (err) {
      console.error("Admin reviews error:", err);
      res.status(500).json({ message: "Failed to fetch reviews" });
    }
  });

router.patch("/api/admin/reviews/:id/status", isAuthenticated, async (req, res) => {
    try {
      const actorId = getUserId(req)!;
      const adminCheck = await getAdminRole(actorId);
      if (!adminCheck || !isAdminRole(adminCheck.role)) return res.status(403).json({ message: "Admin access required" });
      const { status, reason } = req.body;
      if (!["approved", "flagged", "removed", "pending"].includes(status)) {
        return res.status(400).json({ message: "Invalid status. Must be approved, flagged, removed, or pending." });
      }
      const updated = await moderateReview(req.params.id, status, actorId, reason);
      if (!updated) return res.status(404).json({ message: "Review not found" });
      res.json(updated);
    } catch (err) {
      console.error("Admin review status error:", err);
      res.status(500).json({ message: "Failed to update review status" });
    }
  });

  // Response-scoped moderation (W0.7): clears an inappropriate provider/expert RESPONSE
  // (responseText/responseAt) without touching the traveler's review, its status, or the
  // service rating. Logged to review_moderation_logs as 'response_cleared'.
  router.post("/api/admin/reviews/:id/clear-response", isAuthenticated, async (req, res) => {
    try {
      const actorId = getUserId(req)!;
      const adminCheck = await getAdminRole(actorId);
      if (!adminCheck || !isAdminRole(adminCheck.role)) return res.status(403).json({ message: "Admin access required" });
      const review = await getReviewById(req.params.id);
      if (!review) return res.status(404).json({ message: "Review not found" });
      if (!review.responseText) return res.status(400).json({ message: "Review has no response to clear" });
      const { reason } = req.body;
      const updated = await updateServiceReviewStatus(req.params.id, { responseText: null, responseAt: null });
      await insertReviewModerationLog({ reviewId: req.params.id, action: "response_cleared", actorId, reason: reason ?? null });
      res.json(updated);
    } catch (err) {
      console.error("Admin clear-response error:", err);
      res.status(500).json({ message: "Failed to clear review response" });
    }
  });

  // ─── Featured testimonials (curated rail, §13) ───────────────────────────
  // The landing page's testimonial rail is admin-curated, never fabricated:
  // an admin picks real service_reviews ids here; storage is the existing
  // platform_settings key/value store (no new table) — see CLAUDE.md §13.
  // GET returns the raw curated id list (for the review-moderation "featured"
  // toggle to know what's already picked); PUT replaces the whole list.
  const featuredTestimonialIdsSchema = z.object({
    ids: z.array(z.string().min(1)).max(12),
  });

  router.get("/api/admin/testimonials/featured", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const raw = await getPlatformSettingValue("featured_testimonial_review_ids");
      let ids: string[] = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === "string");
        } catch {
          ids = []; // malformed setting → honest empty, never throw
        }
      }
      res.json({ ids });
    } catch (err) {
      console.error("Admin get featured testimonials error:", err);
      res.status(500).json({ message: "Failed to fetch featured testimonials" });
    }
  });

  router.put("/api/admin/testimonials/featured", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ message: "Admin access required" });

      const parsed = featuredTestimonialIdsSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid body", errors: parsed.error.errors });

      // Dedupe while preserving the admin's chosen (display) order.
      const ids = Array.from(new Set(parsed.data.ids));

      await upsertPlatformSetting("featured_testimonial_review_ids", JSON.stringify(ids), userId);
      res.json({ ok: true, ids });
    } catch (err) {
      console.error("Admin set featured testimonials error:", err);
      res.status(500).json({ message: "Failed to update featured testimonials" });
    }
  });

  // Hook into itinerary generation to auto-capture analytics

  // ─── Phase 8.1: fee_bands + platform_settings admin CRUD ─────────────────────
  // Live source of truth for the new resolver. Replaces the removed legacy
  // GET + POST /api/admin/fee-config endpoints (which wrote to booking_fee_configs,
  // dormant since Phase 1.3). Admin UI redirects /admin/fee-config → /admin/fee-bands.

  // GET /api/admin/fee-bands — list all bands grouped by rate_type
  router.get("/api/admin/fee-bands", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ error: "Admin access required" });

      const result = await db.execute(sql`
        SELECT
          id, band_key, rate_type,
          CAST(default_rate AS FLOAT) AS default_rate,
          CAST(min_rate AS FLOAT)     AS min_rate,
          CAST(max_rate AS FLOAT)     AS max_rate,
          -- V-4: the DOLLAR cap the resolver applies (the $25 on the 7% traveler service fee).
          -- Distinct from max_rate, which bounds the RATE. It was neither selected nor patchable,
          -- so the one number an operator most needs to see on a capped band was invisible.
          CAST(max_amount AS FLOAT)   AS max_amount,
          display_name, description, is_active, updated_by, updated_at
        FROM fee_bands
        ORDER BY rate_type ASC, band_key ASC
      `);
      // V-5: every row carries its deactivation ruling, so the operator is told what switching a
      // band off would do BEFORE they try it — not after a refusal. The ruling is READ from the
      // resolver manifest (§18 rule 1); this route restates no list of its own.
      const rows = (result.rows ?? []).map((row: any) => ({
        ...row,
        deactivation: feeBandDeactivationRuling(String(row.band_key)),
        maxAmountClear: feeBandMaxAmountClearRuling(String(row.band_key)),
      }));
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // PATCH /api/admin/fee-bands/:bandKey — update one band.
  // Editable fields: the `feeBandPatchBodySchema` ALLOWLIST (§19) — default_rate, min_rate,
  // max_rate, max_amount, display_name, description, is_active, and nothing else.
  // band_key and rate_type are immutable post-seed (they identify the band).
  // Validates default_rate falls within min/max if set, and refuses a deactivation that would
  // break a fail-loud charge path (V-5).
  router.patch("/api/admin/fee-bands/:bandKey", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ error: "Admin access required" });

      const bandKey = String(req.params.bandKey || "").trim();
      if (!bandKey) return res.status(400).json({ error: "Invalid bandKey" });

      // §19: a PICK-SHAPED ALLOWLIST, not a destructure. The handler used to read `req.body`
      // field by field, which is the denylist shape — adding `max_amount` to it would have made
      // the next privileged column on `fee_bands` client-settable by default. `.strict()` refuses
      // an unknown key outright rather than silently dropping it, and present-but-invalid values
      // (a non-numeric rate, a negative cap) are 400s, never a fallback to the stored value.
      // money-derive-ok: §18 rule 4 — this IS the privileged-by-design admin band editor, the one
      // surface where a rate may legitimately arrive in a request body. It sits behind §2's
      // blanket requireAdmin guard and the admin-role check above.
      const parsedBody = feeBandPatchBodySchema.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        return res.status(400).json({ error: "Invalid body", errors: parsedBody.error.errors });
      }
      const { defaultRate, minRate, maxRate, maxAmount, displayName, description, isActive, confirm } = parsedBody.data;
      if (feeBandPatchNeedsConfirm(parsedBody.data) && confirm !== true) {
        return res.status(400).json({ error: "Confirm the change before saving", code: "confirmation_required" });
      }

      // Fetch current row for audit + validation context.
      const current = await db.execute(sql`
        SELECT band_key, rate_type, CAST(default_rate AS FLOAT) AS default_rate,
               CAST(min_rate AS FLOAT) AS min_rate, CAST(max_rate AS FLOAT) AS max_rate,
               CAST(max_amount AS FLOAT) AS max_amount, is_active, display_name, description
        FROM fee_bands WHERE band_key = ${bandKey} LIMIT 1
      `);
      if (!current.rows || current.rows.length === 0) {
        return res.status(404).json({ error: "Band not found", bandKey });
      }
      const before = current.rows[0] as any;

      // ── V-5: is this edit a DEACTIVATION, and may this band be deactivated? ───────────────
      // Only an actual transition true → false is a deactivation; re-sending `isActive:false`
      // for an already-inactive band changes nothing and is not refused.
      const isDeactivation = isActive === false && before.is_active === true;
      if (isDeactivation) {
        const ruling = feeBandDeactivationRuling(bandKey);
        if (!ruling.allowed) {
          // A REFUSED deactivation is audit-logged under its own action, so the log distinguishes
          // it from a successful edit — an attempt to switch off a live charge path is itself the
          // event worth keeping.
          await recordAdminAudit({
            actorId: userId,
            actorRole: user.role,
            action: "fee_band_deactivation_refused",
            resourceType: "fee_band",
            resourceId: bandKey,
            metadata: { reason: ruling.reason, owner: ruling.owner, consequence: ruling.consequence },
            ipAddress: req.ip ?? null,
            userAgent: req.get("user-agent") ?? null,
          });
          return res.status(409).json({
            error: "Band cannot be deactivated",
            bandKey,
            reason: ruling.reason,
            consequence: ruling.consequence,
            owner: ruling.owner,
          });
        }
      }

      // ── V-4: the dollar cap. A band whose reader REQUIRES a cap may not have it cleared. ──
      if (maxAmount === null && before.max_amount !== null) {
        const capRuling = feeBandMaxAmountClearRuling(bandKey);
        if (!capRuling.allowed) {
          return res.status(409).json({ error: "Cap cannot be cleared", bandKey, consequence: capRuling.refusal });
        }
      }

      // Apply min/max validation against the proposed (or unchanged) default_rate.
      const nextDefault = defaultRate !== undefined ? defaultRate : Number(before.default_rate);
      const nextMin = minRate === undefined ? (before.min_rate === null ? null : Number(before.min_rate)) : (minRate === null ? null : minRate);
      const nextMax = maxRate === undefined ? (before.max_rate === null ? null : Number(before.max_rate)) : (maxRate === null ? null : maxRate);
      const nextMaxAmount = maxAmount === undefined
        ? (before.max_amount === null ? null : Number(before.max_amount))
        : maxAmount;
      if (nextMin !== null && nextDefault < nextMin) {
        return res.status(400).json({ error: "default_rate below min_rate", nextDefault, nextMin });
      }
      if (nextMax !== null && nextDefault > nextMax) {
        return res.status(400).json({ error: "default_rate above max_rate", nextDefault, nextMax });
      }
      if (before.rate_type === "percent") {
        for (const [field, value] of [["defaultRate", defaultRate], ["minRate", minRate], ["maxRate", maxRate]] as const) {
          if (typeof value === "number" && !percentBandRateInUnitInterval(value)) {
            return res.status(400).json({ error: "Percent bands store a fraction from 0 to 1", field, code: "percent_out_of_range" });
          }
        }
      }

      // FE-1 (b): the edit and its `fee_band_update` audit row commit TOGETHER. The audit write used
      // to run after the UPDATE with no transaction and a never-throwing writer, so an edit could
      // land with no trail. Now a failed audit insert rolls the edit back and the PATCH answers an
      // error: a band change nobody can account for is not saved. `before`/`after` carry every
      // field this PATCH can change.
      const nextDisplayName = displayName ?? before.display_name ?? null;
      const nextDescription = description ?? before.description ?? null;
      const nextIsActive = isActive ?? before.is_active;
      // FE-2 ruling 2 — LOCK = IMMUTABILITY. A band that some expert's current rate cohort pays may
      // not have its rate changed: an admin creates a new cohort instead. Checked INSIDE the edit's
      // transaction, so a refusal writes nothing. The cohort → band map is @shared/expert-rate-cohort.
      const rateChanging =
        defaultRate !== undefined && Number(defaultRate) !== Number(before.default_rate);
      let cohortLocked = false;
      try {
        await db.transaction(async (tx) => {
          if (rateChanging && (await bandLockedByCohort(bandKey, tx))) {
            cohortLocked = true;
            throw new Error("cohort_band_locked");
          }
          await tx.execute(sql`
            UPDATE fee_bands
            SET
              default_rate = ${nextDefault},
              min_rate     = ${nextMin},
              max_rate     = ${nextMax},
              max_amount   = ${nextMaxAmount},
              display_name = COALESCE(${displayName ?? null}, display_name),
              description  = COALESCE(${description ?? null}, description),
              is_active    = COALESCE(${isActive ?? null}, is_active),
              updated_by   = ${userId},
              updated_at   = NOW()
            WHERE band_key = ${bandKey}
          `);
          await tx.insert(accessAuditLogs).values({
            actorId: userId,
            actorRole: user.role,
            action: "fee_band_update",
            resourceType: "fee_band",
            resourceId: bandKey,
            metadata: {
              before: {
                default_rate: before.default_rate,
                min_rate: before.min_rate,
                max_rate: before.max_rate,
                max_amount: before.max_amount,
                display_name: before.display_name ?? null,
                description: before.description ?? null,
                is_active: before.is_active,
              },
              after: {
                default_rate: nextDefault,
                min_rate: nextMin,
                max_rate: nextMax,
                max_amount: nextMaxAmount,
                display_name: nextDisplayName,
                description: nextDescription,
                is_active: nextIsActive,
              },
              deactivated: isDeactivation,
            },
            ipAddress: req.ip ?? null,
            userAgent: req.get("user-agent") ?? null,
          } as any);
        });
      } catch (txErr: any) {
        if (cohortLocked) {
          await recordAdminAudit({
            actorId: userId,
            actorRole: user.role,
            action: "fee_band_rate_edit_refused",
            resourceType: "fee_band",
            resourceId: bandKey,
            metadata: { reason: "cohort_band_locked", attemptedDefaultRate: defaultRate, currentDefaultRate: before.default_rate },
            ipAddress: req.ip ?? null,
            userAgent: req.get("user-agent") ?? null,
          });
          return res.status(422).json({
            error: "This band's rate is locked: experts in a rate cohort pay it. Create a new cohort instead.",
            code: "cohort_band_locked",
            bandKey,
          });
        }
        console.error(`[fee-bands] band ${bandKey} edit rolled back — the audit row could not be written:`, txErr?.message || txErr);
        return res.status(500).json({
          error: "The band was not changed: its audit record could not be written. Try again.",
          code: "fee_band_audit_failed",
          bandKey,
        });
      }
      if (bandKey === EXPERT_STANDARD_BAND) clearExpertSplitCache();

      // ── The platform Booking Concierge listing's price is EDITABLE FROM THIS PANEL ──────
      // Ledger `2026-09-21-platform-concierge-price-editable`. Migration 313 seeded this band AND
      // a static `provider_services.price` from it, and nothing re-resolved the column — so before
      // this hook an admin could change the band here, get a 200 and an audit row, and the live
      // price would not move. That is a control that lies about setting a price, on a money
      // surface (§13).
      //
      // The column stays the AUTHORITY (Locked Decision 51's `conciergeFeeAmt` reads the cart
      // line's own `provider_services.price` at checkout; a second authority at the till is the
      // drift class §18 rule 1 names). This propagates the admin's number into it through the ONE
      // writer, and REPORTS rather than throws — the band write above is the operation the admin
      // asked for and is already committed, so an ancillary effect may not fail it (§15b).
      let listingPriceSync: PlatformConciergePriceSyncResult | undefined;
      if (bandKey === PLATFORM_CONCIERGE_PRICE_BAND_KEY && defaultRate !== undefined) {
        listingPriceSync = await syncPlatformConciergeListingPrice(nextDefault).catch((err: any) => {
          console.error("[fee-bands] platform concierge listing reprice failed:", err?.message || err);
          return { updated: false, rowsUpdated: 0, reason: "no_listing" as const };
        });
        if (!listingPriceSync.updated) {
          console.error(
            `[fee-bands] band ${bandKey} moved to ${nextDefault} but the platform listing did NOT ` +
              `reprice (reason: ${listingPriceSync.reason}). The panel value and the live price now differ.`,
          );
        }
      }

      res.json({
        ok: true,
        bandKey,
        defaultRate: nextDefault,
        maxAmount: nextMaxAmount,
        // §13: when the operator HAS switched a band off, the response says what now takes over.
        // Silence here would leave a successful deactivation indistinguishable from a rate edit.
        ...(isDeactivation ? { deactivated: true, consequence: feeBandDeactivationRuling(bandKey).consequence } : {}),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ──────────────────────────────────────────────────────────────────────
  // Phase 8 — Offering-types admin CRUD (service_offering_types + expert_offering_types).
  // These are the Phase-2 catalog vocabularies the /earn page and the offering
  // selection flows read. Read-only to the app; mutated only here by admins.
  // Writes are audit-logged. offeringTypeKey is the immutable identity (unique);
  // PATCH/DELETE address rows by it. serviceTier / deliveryFormats values are
  // constrained by DB CHECKs (mapped to 400 below).
  // ──────────────────────────────────────────────────────────────────────

  /** Resolve the caller and ensure admin; on failure sends the response and returns null. */
  const requireAdmin = async (req: any, res: any): Promise<{ userId: string; role: string } | null> => {
    const userId = getUserId(req)!;
    const user = await getAdminRole(userId);
    if (!user || !isAdminRole(user.role)) {
      res.status(403).json({ error: "Admin access required" });
      return null;
    }
    return { userId, role: user.role };
  };

  const auditOfferingWrite = (admin: { userId: string; role: string }, req: any, action: string, resourceType: string, resourceId: string, metadata: any) =>
    recordAdminAudit({
      actorId: admin.userId,
      actorRole: admin.role,
      action,
      resourceType,
      resourceId,
      metadata,
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

  /** Map a Postgres write error to a client-meaningful status. */
  const offeringWriteError = (error: any, res: any) => {
    if (error?.name === "ZodError") return res.status(400).json({ error: "Validation failed", details: error.errors });
    // Drizzle wraps the driver error, so the pg code/detail live on `.cause` — read through it or
    // every constraint violation falls through to a generic 500 instead of its 409/400.
    const code = error?.code ?? error?.cause?.code;
    const detail = error?.detail ?? error?.cause?.detail ?? null;
    if (code === "23505") return res.status(409).json({ error: "offeringTypeKey already exists" });
    if (code === "23514") return res.status(400).json({ error: "Value violates a DB constraint (serviceTier / deliveryFormats enum)", detail });
    if (code === "23502") return res.status(400).json({ error: "Missing required field", detail });
    return res.status(500).json({ error: error?.message ?? "Unknown error" });
  };

  // ── service_offering_types ────────────────────────────────────────────
  router.get("/api/admin/service-offering-types", isAuthenticated, async (req, res) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const rows = await getAllServiceOfferingTypes();
      res.json(rows);
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  router.post("/api/admin/service-offering-types", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const parsed = insertServiceOfferingTypeSchema.parse(req.body);
      const created = await createServiceOfferingTypeRow(parsed);
      auditOfferingWrite(admin, req, "service_offering_type_create", "service_offering_type", created.offeringTypeKey, { after: created });
      res.status(201).json(created);
    } catch (error: any) { offeringWriteError(error, res); }
  });

  router.patch("/api/admin/service-offering-types/:key", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const key = String(req.params.key || "").trim();
      const b = req.body ?? {};
      // offeringTypeKey is immutable identity; everything else is editable.
      const updates: Record<string, unknown> = {};
      if (b.categoryKey !== undefined) updates.categoryKey = b.categoryKey;
      if (b.displayName !== undefined) updates.displayName = b.displayName;
      if (b.tagline !== undefined) updates.tagline = b.tagline;
      if (b.isSurprising !== undefined) updates.isSurprising = b.isSurprising;
      if (b.marketScoped !== undefined) updates.marketScoped = b.marketScoped;
      if (b.isActive !== undefined) updates.isActive = b.isActive;
      if (b.sortOrder !== undefined) updates.sortOrder = b.sortOrder;
      if (Object.keys(updates).length === 0) return res.status(400).json({ error: "No editable fields supplied" });
      updates.updatedAt = new Date();
      const updated = await updateServiceOfferingTypeRow(key, updates);
      if (!updated) return res.status(404).json({ error: "Offering type not found", key });
      auditOfferingWrite(admin, req, "service_offering_type_update", "service_offering_type", key, { after: updated });
      res.json(updated);
    } catch (error: any) { offeringWriteError(error, res); }
  });

  router.delete("/api/admin/service-offering-types/:key", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const key = String(req.params.key || "").trim();
      const deleted = await deleteServiceOfferingTypeRow(key);
      if (!deleted) return res.status(404).json({ error: "Offering type not found", key });
      auditOfferingWrite(admin, req, "service_offering_type_delete", "service_offering_type", key, { before: deleted });
      res.json({ ok: true, key });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  // ── expert_offering_types ─────────────────────────────────────────────
  router.get("/api/admin/expert-offering-types", isAuthenticated, async (req, res) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const rows = await getExpertOfferingTypesList();
      res.json(rows);
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  router.post("/api/admin/expert-offering-types", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const parsed = insertExpertOfferingTypeSchema.parse(req.body);
      const created = await createExpertOfferingTypeRow(parsed);
      auditOfferingWrite(admin, req, "expert_offering_type_create", "expert_offering_type", created.offeringTypeKey, { after: created });
      res.status(201).json(created);
    } catch (error: any) { offeringWriteError(error, res); }
  });

  router.patch("/api/admin/expert-offering-types/:key", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const key = String(req.params.key || "").trim();
      const b = req.body ?? {};
      const updates: Record<string, unknown> = {};
      if (b.serviceTier !== undefined) updates.serviceTier = b.serviceTier;
      if (b.displayName !== undefined) updates.displayName = b.displayName;
      if (b.tagline !== undefined) updates.tagline = b.tagline;
      if (b.deliveryFormats !== undefined) updates.deliveryFormats = b.deliveryFormats;
      if (b.isSurprising !== undefined) updates.isSurprising = b.isSurprising;
      if (b.isActive !== undefined) updates.isActive = b.isActive;
      if (b.sortOrder !== undefined) updates.sortOrder = b.sortOrder;
      if (Object.keys(updates).length === 0) return res.status(400).json({ error: "No editable fields supplied" });
      updates.updatedAt = new Date();
      const updated = await updateExpertOfferingTypeRow(key, updates);
      if (!updated) return res.status(404).json({ error: "Offering type not found", key });
      auditOfferingWrite(admin, req, "expert_offering_type_update", "expert_offering_type", key, { after: updated });
      res.json(updated);
    } catch (error: any) { offeringWriteError(error, res); }
  });

  router.delete("/api/admin/expert-offering-types/:key", isAuthenticated, async (req, res) => {
    try {
      const admin = await requireAdmin(req, res); if (!admin) return;
      const key = String(req.params.key || "").trim();
      const deleted = await deleteExpertOfferingTypeRow(key);
      if (!deleted) return res.status(404).json({ error: "Offering type not found", key });
      auditOfferingWrite(admin, req, "expert_offering_type_delete", "expert_offering_type", key, { before: deleted });
      res.json({ ok: true, key });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  // GET /api/admin/platform-settings — list all key/value settings
  router.get("/api/admin/platform-settings", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ error: "Admin access required" });

      const result = await db.execute(sql`
        SELECT setting_key, setting_value, description, updated_by, updated_at
        FROM platform_settings
        ORDER BY setting_key ASC
      `);
      res.json(result.rows ?? []);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // PATCH /api/admin/platform-settings/:settingKey — update one setting.
  // The active_provider_commission_policy flip lives here. Audit-logged.
  router.patch("/api/admin/platform-settings/:settingKey", isAuthenticated, async (req, res) => {
    try {
      const userId = getUserId(req)!;
      const user = await getAdminRole(userId);
      if (!user || !isAdminRole(user.role)) return res.status(403).json({ error: "Admin access required" });

      const settingKey = String(req.params.settingKey || "").trim();
      const { settingValue } = req.body;
      if (!settingKey) return res.status(400).json({ error: "Invalid settingKey" });
      if (typeof settingValue !== "string") return res.status(400).json({ error: "settingValue must be a string" });
      if ((FEE_POLICY_SETTING_KEYS as readonly string[]).includes(settingKey) && req.body?.confirm !== true) {
        return res.status(400).json({ error: "Confirm the change before saving", code: "confirmation_required" });
      }

      // Boolean flags from /admin/system must be exactly "true"/"false" so the
      // enforcement middleware never misreads a junk value.
      // §8 phone delivery: one switch per channel, all off until an admin turns them on.
      const BOOLEAN_FLAG_KEYS = ["maintenance_mode", "new_user_registration_enabled", "email_notifications_enabled", ...PHONE_DELIVERY_SWITCH_KEYS, HANDOFF_BOOKING_SETTING]; // CN-1g: event_concierge retired
      if (BOOLEAN_FLAG_KEYS.includes(settingKey) && !["true", "false"].includes(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be 'true' or 'false'`, got: settingValue });
      }

      // Footgun guard: validate the policy enum at the boundary so an admin
      // can't set active_provider_commission_policy to a junk string that
      // would route every provider through the default fallback band.
      // BOT-1 decision B (ledger `2026-10-15-bot1-phase1`): the default expiry of an approved bot fact is a whole
      // number of days — a junk value would leave every approval refused with `expiry_unset`.
      if (settingKey === BOT_FACT_DEFAULT_EXPIRY_SETTING && !isValidExpiryDaysSetting(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a whole number of days from 1 to 9999`, got: settingValue });
      }
      // AUTH-1 Finding A (ii): days a signup welcome waits for verification — whole days, or a junk value
      // would silently fall back to the default.
      if (settingKey === WELCOME_VERIFICATION_WINDOW_SETTING && !isValidWelcomeVerificationWindowSetting(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a whole number of days from 1 to 9999`, got: settingValue });
      }
      // Row 210. Empty unsets N (the daily job then erases nothing). There is no code default.
      if (settingKey === GUEST_DATA_RETENTION_DAYS_SETTING) {
        const refusal = guestDataRetentionDaysRefusal(settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      // Slice 0 (owner-only at the guard): whose approvals wait for the owner's sign-off, and the bot audit retention.
      if (settingKey === "provider_signoff_required_for" && !["all_staff", "regional_only", "none"].includes(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be all_staff, regional_only or none`, got: settingValue });
      }
      if (settingKey === "bot_audit_retention_days" && !/^[1-9][0-9]{0,3}$/.test(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a whole number of days from 1 to 9999`, got: settingValue });
      }
      // ED-1 footer count: the published-post minimum for the footer's Blog link is a whole number.
      if (settingKey === BLOG_FOOTER_MIN_PUBLISHED_SETTING && !isValidBlogFooterMinPublishedSetting(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a whole number from 1 to 9999`, got: settingValue });
      }
      // Ops gap 7: the support first-response target in hours (1–720). An empty value leaves it unset, so nothing is
      // overdue and the digest's overdue count is null.
      if (
        settingKey === SUPPORT_FIRST_RESPONSE_HOURS_SETTING &&
        !(String(settingValue ?? "").trim() === "" || isValidSupportFirstResponseHoursSetting(settingValue))
      ) {
        return res.status(400).json({ error: `${settingKey} must be a whole number of hours from 1 to 720, or empty`, got: settingValue });
      }
      // LW-1b: the traveler sign-up switch is exactly 'waitlist' or 'open' (shared/launch-signup.ts), and the
      // launch market is a slug — a junk value must never reach the sign-up gates or the waitlist redirect.
      if (settingKey === TRAVELER_SIGNUP_MODE_SETTING && !isTravelerSignupModeValue(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be 'waitlist' or 'open'`, got: settingValue });
      }
      // LW-1h: the opening instant is the server's record of the flip, never an admin's typed value.
      if (settingKey === TRAVELER_SIGNUP_OPENED_AT_SETTING) {
        return res.status(400).json({ error: `${settingKey} is set by the server when traveler sign-up first opens`, code: "server_written_setting" });
      }
      // LW-1f-b: the beta list is a JSON array of operating-market keys; an unknown or repeated key is refused.
      if (settingKey === BETA_MARKET_SLUGS_SETTING) {
        const refusal = betaMarketSlugsRefusal(settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      // WAIT-1: the live list (same shape as the beta list) and the launch months (operating key → YYYY-MM).
      if (settingKey === LIVE_MARKET_SLUGS_SETTING) {
        const refusal = liveMarketSlugsRefusal(settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      if (settingKey === MARKET_LAUNCH_DATES_SETTING) {
        const refusal = marketLaunchDatesRefusal(settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      // FB-1: the expert hook's cities — the same shape as the beta list; an unknown or repeated key is refused.
      if (settingKey === EXPERT_HOOK_CITIES_SETTING) {
        const refusal = expertHookCitiesRefusal(settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      // SH-1 item 4: the outside-the-city distance is a positive number of km; Leon sets it, no number lives in code.
      if (settingKey === EVENT_OUTSIDE_CITY_THRESHOLD_SETTING && !isValidOutsideCityThresholdSetting(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a positive number of kilometres`, got: settingValue });
      }
      // FB-1 step 5d: a market's season windows (`season_windows_<market>`) — a JSON list of {from, to} dates.
      {
        const refusal = seasonWindowsSettingRefusal(settingKey, settingValue);
        if (refusal) return res.status(400).json({ error: refusal, got: settingValue });
      }
      if (settingKey === LAUNCH_MARKET_SLUG_SETTING && !/^[a-z0-9-]{1,64}$/.test(settingValue)) {
        return res.status(400).json({ error: `${settingKey} must be a market slug (lower-case letters, digits, hyphens)`, got: settingValue });
      }
      // FE-2 (ledger 2026-10-16-fe2-beta-cohort): the cohort end date, the approval cohort and the
      // notice days are checked at the boundary, so a typo never ends or extends a cohort by accident.
      const cohortSettingRefusal = expertCohortSettingRefusal(settingKey, settingValue);
      if (cohortSettingRefusal) {
        return res.status(400).json({ error: cohortSettingRefusal, got: settingValue });
      }
      if (settingKey === "active_provider_commission_policy" && !["beta_flat", "tiered"].includes(settingValue)) {
        return res.status(400).json({ error: "active_provider_commission_policy must be 'beta_flat' or 'tiered'", got: settingValue });
      }
      // Footgun guard #2: default_commission_band_key must reference an existing
      // active band — otherwise the tiered-policy fallback is unpriced.
      if (settingKey === "default_commission_band_key") {
        const bandCheck = await db.execute(sql`
          SELECT 1 FROM fee_bands WHERE band_key = ${settingValue} AND is_active = true LIMIT 1
        `);
        if (!bandCheck.rows || bandCheck.rows.length === 0) {
          return res.status(400).json({ error: "default_commission_band_key must reference an active fee_bands row", got: settingValue });
        }
      }

      // Fetch before-value for audit.
      const before = await db.execute(sql`
        SELECT setting_value FROM platform_settings WHERE setting_key = ${settingKey} LIMIT 1
      `);
      const beforeValue = before.rows && before.rows.length > 0 ? (before.rows[0] as any).setting_value : null;

      // LW-1h (ledger `2026-10-16-lw1h-waitlist-retention`): the FIRST flip of traveler sign-up to "open" also
      // records its instant, in the same transaction, so the waitlist retention clock can never start without the
      // flip or the flip land without its clock. ON CONFLICT DO NOTHING: a later reopen keeps the first date.
      const opensSignup = settingKey === TRAVELER_SIGNUP_MODE_SETTING && settingValue === "open" && beforeValue !== "open";
      const openedAtValue = await db.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES (${settingKey}, ${settingValue}, ${userId}, NOW())
          ON CONFLICT (setting_key) DO UPDATE SET
            setting_value = EXCLUDED.setting_value,
            updated_by    = EXCLUDED.updated_by,
            updated_at    = NOW()
        `);
        if (!opensSignup) return null;
        const stamped = await tx.execute(sql`
          INSERT INTO platform_settings (setting_key, setting_value, description, updated_by, updated_at)
          VALUES (
            ${TRAVELER_SIGNUP_OPENED_AT_SETTING},
            to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'LW-1h: the instant traveler sign-up first opened (UTC). Server-written on that flip; starts the waitlist retention clock.',
            ${userId},
            NOW()
          )
          ON CONFLICT (setting_key) DO NOTHING
          RETURNING setting_value
        `);
        return (stamped.rows[0] as { setting_value: string } | undefined)?.setting_value ?? null;
      });

      await recordAdminAudit({
        actorId: userId,
        actorRole: user.role,
        action: "platform_setting_update",
        resourceType: "platform_setting",
        resourceId: settingKey,
        metadata: { before: beforeValue, after: settingValue },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });

      if (openedAtValue) {
        await recordAdminAudit({
          actorId: userId,
          actorRole: user.role,
          action: "platform_setting_update",
          resourceType: "platform_setting",
          resourceId: TRAVELER_SIGNUP_OPENED_AT_SETTING,
          metadata: { before: null, after: openedAtValue, cause: `${TRAVELER_SIGNUP_MODE_SETTING} opened` },
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent") ?? null,
        });
      }

      // Apply toggles immediately in-process (flag reads are otherwise TTL-cached).
      invalidatePlatformFlagCache(settingKey);

      res.json({ ok: true, settingKey, settingValue });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

router.get("/api/admin/lead-routing-logs", isAuthenticated, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const result = await withQueryTimer(
        "admin-routing-logs-fetch",
        () => db.execute(sql`
          SELECT
            lrl.*,
            u.first_name || ' ' || u.last_name AS user_name,
            eu.first_name || ' ' || eu.last_name AS expert_name
          FROM lead_routing_logs lrl
          LEFT JOIN users u ON u.id = lrl.user_id
          LEFT JOIN users eu ON eu.id = lrl.assigned_expert_id
          ORDER BY lrl.created_at DESC
          LIMIT ${limit}
        `),
        (req.user as any)?.role
      );
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // PATCH /api/admin/lead-routing-logs/:id/override — admin override assignment

router.patch("/api/admin/lead-routing-logs/:id/override", isAuthenticated, async (req, res) => {
    try {
      const adminId = getUserId(req)!;
      const { id } = req.params;
      const { newExpertId } = req.body;

      await db.execute(sql`
        UPDATE lead_routing_logs
        SET assigned_expert_id = ${newExpertId}, overridden_by = ${adminId}
        WHERE id = ${id}
      `);

      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // GET /api/admin/routing-queue — routed leads awaiting admin confirmation

router.get("/api/admin/routing-queue", isAuthenticated, async (req, res) => {
    try {
      const adminUser = await getFullAdminUser(getUserId(req)!);
      if (!adminUser || !isAdminRole(adminUser.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }
      // E2(b): stranded rows — leadRoutingService.scoreExperts returned [] (e.g. a
      // swallowed SQL error), so the request has no assigned_expert_id and was
      // stamped status='unassigned'. They never satisfy the base WHERE below (it
      // requires assigned_expert_id IS NOT NULL) and were previously invisible to
      // any admin surface. `?unassigned=1` widens the query to also include them;
      // default (no query param) keeps the original routed-queue-only shape.
      const includeUnassigned = req.query.unassigned === "1";
      const result = await db.execute(sql`
        SELECT
          er.id,
          er.trip_id,
          er.user_id,
          er.destination_city,
          er.request_type,
          er.status,
          er.assigned_expert_id,
          er.created_at,
          er.assigned_at,
          u.first_name || ' ' || u.last_name AS traveler_name,
          u.email AS traveler_email,
          eu.first_name || ' ' || eu.last_name AS expert_name,
          eu.email AS expert_email,
          lrl.top_score,
          lrl.scores_json
        FROM expert_requests er
        LEFT JOIN users u ON u.id = er.user_id
        LEFT JOIN users eu ON eu.id = er.assigned_expert_id
        LEFT JOIN lead_routing_logs lrl ON lrl.trip_id::text = er.trip_id
          AND lrl.assigned_expert_id = er.assigned_expert_id
        WHERE (
          er.assigned_expert_id IS NOT NULL
          AND er.status NOT IN ('confirmed', 'completed', 'cancelled')
          AND NOT EXISTS (
            SELECT 1 FROM trip_expert_advisors tea
            WHERE tea.trip_id = er.trip_id
              AND tea.local_expert_id = er.assigned_expert_id
          )
        )
        ${includeUnassigned ? sql`OR er.status = 'unassigned'` : sql``}
        ORDER BY er.created_at DESC
        LIMIT 100
      `);
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/admin/leads/:expertRequestId/assign — manual admin assignment for a lead that
  // auto-routing failed to place (E2: scoreExperts returned [], the row was stamped
  // status='unassigned' with no assigned_expert_id, and previously had no way back into the
  // pipeline). Stamps the same fields the successful auto-routed path stamps
  // (assignExpertAdvisorToRequest in booking-actions.service.ts: assigned_expert_id +
  // status='assigned' + assigned_at) so the EXISTING confirm endpoint below can run unchanged.
router.post("/api/admin/leads/:expertRequestId/assign", isAuthenticated, async (req, res) => {
    const adminUser = await getFullAdminUser(getUserId(req)!);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const { expertId } = z.object({ expertId: z.string().min(1) }).parse(req.body);

      // Mirror the assign-coordinator picker's eligibility check: a real,
      // non-suspended, non-deleted expert-family user.
      const [expert] = await db
        .select({ id: users.id, role: users.role, isSuspended: users.isSuspended, isDeleted: users.isDeleted })
        .from(users)
        .where(eq(users.id, expertId))
        .limit(1);
      if (
        !expert ||
        !isExpertRole(expert.role) ||
        expert.isSuspended ||
        expert.isDeleted
      ) {
        return res.status(400).json({ message: "Target user is not an eligible expert" });
      }

      const { expertRequestId } = req.params;
      const [updated] = await db
        .update(expertRequests)
        .set({ assignedExpertId: expertId, status: "assigned", assignedAt: new Date() })
        .where(eq(expertRequests.id, expertRequestId))
        .returning();
      if (!updated) {
        return res.status(404).json({ message: "Lead not found" });
      }

      res.json({ success: true, expertRequest: updated });
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: "Validation error", errors: err.errors });
      }
      console.error("Admin manual lead-assign error:", err);
      res.status(500).json({ message: "Failed to assign expert to lead" });
    }
  });

  // Shared handler: confirm lead → workspace bridge (used by both route aliases below)
  async function confirmLeadAssignmentHandler(requestId: string, req: any, res: any) {
    const adminUser = await getFullAdminUser(getUserId(req)!);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    const queueResult = await db.execute(sql`
      SELECT * FROM expert_requests WHERE id = ${requestId}
    `);
    const row = queueResult.rows?.[0] as any;
    if (!row) return res.status(404).json({ error: "Routing request not found" });
    if (!row.assigned_expert_id) return res.status(400).json({ error: "No expert assigned to this request" });
    if (!row.trip_id) return res.status(400).json({ error: "Request has no associated trip" });

    const { assignment, wasCreated } = await db.transaction(async (tx) => {
      // Lock the expert_requests row to serialise concurrent confirms
      await tx.execute(sql`SELECT id FROM expert_requests WHERE id = ${requestId} FOR UPDATE`);

      // ONE author (ledger `2026-09-04-advisor-row-one-author`, §18 rule 1). This handler used to
      // carry its own copy of the check-then-insert-then-refetch dance — a SELECT, an early
      // return, an `ON CONFLICT DO NOTHING` insert and a re-SELECT for the racer's row. The shared
      // upsert does all of it in ONE atomic statement, inside this transaction (`tx`) so the
      // `FOR UPDATE` lock above still serialises concurrent confirms. `wasCreated` keeps its exact
      // meaning — true only when THIS statement inserted the tuple — so the expert's
      // "you have been assigned" notification below still fires once and a re-confirm stays silent.
      const { row: result, created } = await upsertTripAdvisorRow({
        tripId: row.trip_id,
        localExpertId: row.assigned_expert_id,
        status: "assigned",
        tx,
      });

      // Flip expert_requests status
      await tx.execute(sql`
        UPDATE expert_requests SET status = 'assigned', assigned_at = NOW() WHERE id = ${requestId}
      `);

      return { assignment: result, wasCreated: created };
    });

    // Task 1113: notify the expert the moment they're assigned a trip. Fires only when a NEW
    // advisor row was created (idempotent re-confirms stay silent). Non-fatal — the assignment
    // itself must still succeed even if the notification insert fails.
    if (wasCreated && assignment) {
      try {
        const { createExpertAssignmentNotification, getTripLabel } = await import("../services/booking-actions.service");
        const tripLabel = await getTripLabel(row.trip_id);
        await createExpertAssignmentNotification(row.assigned_expert_id, row.trip_id, tripLabel);
      } catch (notifyErr) {
        console.error("Failed to notify expert of trip assignment:", notifyErr);
      }
    }

    return res.json({ assignment });
  }

  // POST /api/admin/leads/:expertRequestId/confirm — canonical endpoint (task spec)

router.post("/api/admin/leads/:expertRequestId/confirm", isAuthenticated, async (req, res) => {
    try {
      await confirmLeadAssignmentHandler(req.params.expertRequestId, req, res);
    } catch (error: any) {
      // B3 ruling 1: the one advisor author refuses a NEW non-routable expert; say so, never a 500.
      if (error?.code === "expert_not_routable") return res.status(409).json({ error: error.message, code: error.code });
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/admin/routing-queue/:requestId/confirm — legacy alias (UI still uses this)

router.post("/api/admin/routing-queue/:requestId/confirm", isAuthenticated, async (req, res) => {
    try {
      await confirmLeadAssignmentHandler(req.params.requestId, req, res);
    } catch (error: any) {
      // B3 ruling 1: the one advisor author refuses a NEW non-routable expert; say so, never a 500.
      if (error?.code === "expert_not_routable") return res.status(409).json({ error: error.message, code: error.code });
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/admin/routing-queue/:requestId/reassign — pick a different expert

router.post("/api/admin/routing-queue/:requestId/reassign", isAuthenticated, async (req, res) => {
    try {
      const adminUser = await getFullAdminUser(getUserId(req)!);
      if (!adminUser || !isAdminRole(adminUser.role)) {
        return res.status(403).json({ message: "Admin access required" });
      }

      const { requestId } = req.params;
      const { expertId } = req.body;
      if (!expertId) return res.status(400).json({ error: "expertId is required" });

      const queueResult = await db.execute(sql`
        SELECT * FROM expert_requests WHERE id = ${requestId}
      `);
      const row = queueResult.rows?.[0] as any;
      if (!row) return res.status(404).json({ error: "Routing request not found" });
      if (row.status === "confirmed") return res.status(409).json({ error: "Assignment already confirmed; cannot reassign" });

      await db.execute(sql`
        UPDATE expert_requests
        SET assigned_expert_id = ${expertId}, assigned_at = NOW()
        WHERE id = ${requestId}
      `);

      const expertResult = await db.execute(sql`
        SELECT first_name || ' ' || last_name AS expert_name FROM users WHERE id = ${expertId}
      `);
      const expertName = (expertResult.rows?.[0] as any)?.expert_name || expertId;

      res.json({ success: true, newExpertId: expertId, expertName });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Auto-capture accommodation preference from hotel searches/bookings

router.get("/api/admin/local-experts/nugget-counts", isAuthenticated, async (req, res) => {
    try {
      const rows = await db
        .select({ expertUserId: localKnowledgeNuggets.expertUserId, count: count() })
        .from(localKnowledgeNuggets)
        .groupBy(localKnowledgeNuggets.expertUserId);
      const map: Record<string, number> = {};
      for (const r of rows) map[r.expertUserId] = Number(r.count);
      res.json(map);
    } catch (err) {
      console.error("[Knowledge Nuggets] admin counts error:", err);
      res.status(500).json({ message: "Failed to fetch nugget counts" });
    }
  });

  // ─── Nugget → gem promotion queue (2026-08-29-replit-gem-audit ruling 4) ─────────────
  // The §10 shared-queue vocabulary (submitted → approved|rejected) over
  // local_knowledge_nuggets.promotion_status. Approval BIRTHS the hidden-gem row with
  // the admin-assigned score, and PROVENANCE comes from the rail — the born gem's
  // curated_by_expert_id is the nugget's expert_user_id, never a body field (ruling 1:
  // no fabricated attribution). Rides the blanket /api/admin adminApiGuard (§2) plus
  // the explicit per-handler admin check, matching the ready-made queue siblings.

  // GET /api/admin/gem-candidates — submitted nuggets + author identity.
  router.get("/api/admin/gem-candidates", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      res.json({
        candidates: await listGemCandidates(),
        momentOptions: MOMENTS.map(({ key, label, city }) => ({ key, label, city })),
      });
    } catch (err) {
      console.error("[Gem Candidates] list error:", err);
      res.status(500).json({ message: "Failed to fetch gem candidates" });
    }
  });

  // POST /api/admin/gems/:id/verify — FD-2 ruling 3 (ledger `2026-10-09-fd2-content-tier-tags`). A person
  // verifies an untagged (e.g. AI-written) gem; the session's admin becomes its author. No body is read (§19).
  router.post("/api/admin/gems/:id/verify", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const result = await verifyGem({ gemId: req.params.id, verifierUserId: user.id });
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      res.json({ gem: result.gem });
    } catch (err) {
      console.error("[admin] verify gem failed:", err);
      res.status(500).json({ message: "Could not verify the gem" });
    }
  });

  // POST /api/admin/gem-candidates/:id/approve — SCORING happens here: the reviewing
  // admin assigns gem_score (1–100, integer, validated). Body is a hand-named
  // allowlist (§19): gemScore + optional placeName/placeType/country/momentKey overrides.
  // The place name defaults to the nugget's linked POI; with neither, the approve
  // is refused rather than a gem born nameless (§13 — never guess a place).
  router.post("/api/admin/gem-candidates/:id/approve", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      // Allowlist body (§19): gemScore + optional placeName/placeType/country.
      const result = await approveGemCandidate({
        id: req.params.id,
        adminId: user.id,
        gemScore: Number((req.body ?? {}).gemScore),
        placeName: typeof req.body?.placeName === "string" ? req.body.placeName : null,
        placeType: typeof req.body?.placeType === "string" ? req.body.placeType : null,
        country: typeof req.body?.country === "string" ? req.body.country : null,
        momentKey: typeof req.body?.momentKey === "string" ? req.body.momentKey : null,
      });
      if (!result.ok) return res.status(result.status).json({ message: result.message });

      await recordAdminAudit({
        actorId: user.id,
        actorRole: user.role,
        action: "gem_candidate_approve",
        resourceType: "local_knowledge_nugget",
        resourceId: req.params.id,
        metadata: {
          gemId: result.gem.id,
          gemScore: result.gem.gemScore,
          placeName: result.gem.placeName,
          curatedByExpertId: result.gem.curatedByExpertId,
          momentKey: result.gem.momentKey,
        },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });

      res.json({ success: true, gem: result.gem, candidateId: req.params.id });
    } catch (err) {
      console.error("[Gem Candidates] approve error:", err);
      res.status(500).json({ message: "Failed to approve gem candidate" });
    }
  });

  // POST /api/admin/gem-candidates/:id/reject — reason required (the expert sees it).
  router.post("/api/admin/gem-candidates/:id/reject", isAuthenticated, async (req, res) => {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    try {
      const result = await rejectGemCandidate({
        id: req.params.id,
        adminId: user.id,
        reason: String(req.body?.reason ?? ""),
      });
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      await recordAdminAudit({
        actorId: user.id,
        actorRole: user.role,
        action: "gem_candidate_reject",
        resourceType: "local_knowledge_nugget",
        resourceId: req.params.id,
        metadata: { reason: result.candidate.promotionReviewNote },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });
      res.json({ success: true, candidate: result.candidate });
    } catch (err) {
      console.error("[Gem Candidates] reject error:", err);
      res.status(500).json({ message: "Failed to reject gem candidate" });
    }
  });

  // The #698 v1 neighborhood-claims admin queue (list/verify/decline) that sat here was retired when
  // #699 v2 became canonical (ledger 2026-09-02-field-knowledge-v2-canonical); the v2 queue
  // (Ratify / Return, scorer output, web-gap verdict) is Phase 2 and lives in
  // server/routes/neighborhood-claims.routes.ts.

  // GET /api/knowledge-nuggets/city — for AI to pull nuggets by city

router.get("/api/admin/content-placement-rules", requireAdminLocal, async (req, res) => {
    try {
      const { cityName, surface, contentSource } = req.query as Record<string, string>;
      const rules = await storage.getContentPlacementRules({
        cityName: cityName || undefined,
        surface: surface || undefined,
        contentSource: contentSource || undefined,
        isActive: undefined,
      });
      res.json(rules);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to fetch placement rules", error: err.message });
    }
  });

  // POST /api/admin/content-placement-rules — create a rule

router.post("/api/admin/content-placement-rules", requireAdminLocal, async (req, res) => {
    try {
      const rule = await storage.createContentPlacementRule(req.body as InsertContentPlacementRule);
      res.status(201).json(rule);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to create placement rule", error: err.message });
    }
  });

  // PATCH /api/admin/content-placement-rules/:id — update a rule

router.patch("/api/admin/content-placement-rules/:id", requireAdminLocal, async (req, res) => {
    try {
      const rule = await storage.updateContentPlacementRule(req.params.id, req.body);
      if (!rule) return res.status(404).json({ message: "Rule not found" });
      res.json(rule);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to update placement rule", error: err.message });
    }
  });

  // DELETE /api/admin/content-placement-rules/:id — delete a rule

router.delete("/api/admin/content-placement-rules/:id", requireAdminLocal, async (req, res) => {
    try {
      await storage.deleteContentPlacementRule(req.params.id);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to delete placement rule", error: err.message });
    }
  });

  // POST /api/admin/content-placement-rules/auto-index
  // Scans affiliate_products and content_registry, matches them to active TravelPulse
  // cities by city/country name, and upserts placement rules with appropriate surfaces.

router.post("/api/admin/content-placement-rules/auto-index", requireAdminLocal, async (req, res) => {
    try {
      // 1. Load all TravelPulse cities
      const cities = await getTravelPulseCitiesList();

      if (!cities.length) {
        return res.json({ created: 0, message: "No TravelPulse cities found. Seed city data first." });
      }

      // Build a fast lookup: lowercase city name → city data
      const cityLookup = new Map(cities.map(c => [c.cityName.toLowerCase(), c]));

      const rulesToUpsert: InsertContentPlacementRule[] = [];

      // 2. Scan affiliate_products
      const products = await getActiveAffiliateProducts();

      // §13 no-silent-caps: count inventory dropped for want of a matching TravelPulse city so the
      // response reports coverage honestly instead of silently under-indexing.
      let affiliateSkippedNoCity = 0;
      let registrySkippedNoCity = 0;

      for (const p of products) {
        const cityKey = (p.city ?? "").toLowerCase();
        const cityData = cityKey
          ? (cityLookup.get(cityKey) ||
            Array.from(cityLookup.values()).find(c =>
              cityKey.includes(c.cityName.toLowerCase()) ||
              c.cityName.toLowerCase().includes(cityKey)
            ))
          : undefined;
        if (!cityData) { affiliateSkippedNoCity++; continue; }

        // Determine which surfaces this product's category matches
        const surfaces = (SURFACE_SLUGS as readonly string[]).filter(slug => {
          const cats = SURFACE_DEFAULT_AFFILIATE_CATEGORIES[slug as keyof typeof SURFACE_DEFAULT_AFFILIATE_CATEGORIES] ?? [];
          const pCat = (p.category ?? "").toLowerCase();
          return cats.some(c => pCat.includes(c) || c.includes(pCat));
        });
        if (!surfaces.length) surfaces.push("travelpulse-discover");

        rulesToUpsert.push({
          contentSource: "affiliate_product",
          sourceId: p.id,
          contentLabel: p.name,
          cityName: cityData.cityName,
          country: cityData.country,
          surfaces,
          minPulseScore: 0,
          isPinned: false,
          isAutoTagged: true,
          isActive: true,
          notes: `Auto-indexed from affiliate_products`,
        });
      }

      // 3. Scan content_registry (published only, with location metadata)
      const registryItems = await getPublishedContentRegistry();

      for (const r of registryItems) {
        const meta = (r.metadata ?? {}) as Record<string, any>;
        const rawCity: string = meta.city ?? meta.location ?? meta.destination ?? "";
        if (!rawCity) { registrySkippedNoCity++; continue; }

        const cityKey = rawCity.toLowerCase().split(",")[0].trim();
        const cityData = cityLookup.get(cityKey) ||
          Array.from(cityLookup.values()).find(c =>
            cityKey.includes(c.cityName.toLowerCase()) ||
            c.cityName.toLowerCase().includes(cityKey)
          );
        if (!cityData) { registrySkippedNoCity++; continue; }

        // Determine surfaces from content type
        const surfaces = (SURFACE_SLUGS as readonly string[]).filter(slug => {
          const types = SURFACE_DEFAULT_CONTENT_TYPES[slug as keyof typeof SURFACE_DEFAULT_CONTENT_TYPES] ?? [];
          return types.includes(r.contentType as any);
        });
        if (!surfaces.length) surfaces.push("travelpulse-discover");

        rulesToUpsert.push({
          contentSource: "content_registry",
          sourceId: r.id,
          contentLabel: r.title ?? undefined,
          cityName: cityData.cityName,
          country: cityData.country,
          surfaces,
          minPulseScore: 0,
          isPinned: false,
          isAutoTagged: true,
          isActive: true,
          notes: `Auto-indexed from content_registry`,
        });
      }

      const created = await storage.bulkUpsertContentPlacementRules(rulesToUpsert);
      const totalSkippedNoCity = affiliateSkippedNoCity + registrySkippedNoCity;
      res.json({
        created,
        total: rulesToUpsert.length,
        cities: cities.length,
        affiliateScanned: products.length,
        registryScanned: registryItems.length,
        // §13 no-silent-caps: surface inventory that couldn't be placed for want of a matching city.
        skippedNoCity: totalSkippedNoCity,
        affiliateSkippedNoCity,
        registrySkippedNoCity,
        message: `Auto-indexed ${created} new rules across ${cities.length} TravelPulse cities` +
          (totalSkippedNoCity > 0 ? ` (${totalSkippedNoCity} items skipped — no matching city)` : ""),
      });
    } catch (err: any) {
      console.error("[ContentMap] auto-index error:", err);
      res.status(500).json({ message: "Auto-index failed", error: err.message });
    }
  });

// ─── Optimization Fee Tier Admin ─────────────────────────────────────────────

router.get("/api/admin/optimization-fees", requireAdminLocal, async (req, res) => {
  try {
    // CON-A.P2: include event_type + is_disabled. Tier-level defaults first (event_type IS NULL),
    // then per-event-type overrides alphabetically.
    const result = await db.execute(sql`
      SELECT id, complexity_tier, event_type, price_cents, currency, is_active, is_disabled, updated_by, updated_at
      FROM optimization_fees
      ORDER BY
        CASE WHEN event_type IS NULL THEN 0 ELSE 1 END,
        CASE complexity_tier
          WHEN 'simple'   THEN 1
          WHEN 'standard' THEN 2
          WHEN 'complex'  THEN 3
          ELSE 4
        END,
        event_type
    `);
    res.json(result.rows);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/api/admin/optimization-fees", requireAdminLocal, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { complexityTier, eventType = null, priceCents, currency = "USD", isActive = true, isDisabled = false } = req.body;

    if (!complexityTier || !["simple", "standard", "complex"].includes(complexityTier)) {
      return res.status(400).json({ error: "complexityTier must be simple | standard | complex" });
    }
    if (typeof priceCents !== "number" || priceCents < 0) {
      return res.status(400).json({ error: "priceCents must be a non-negative integer" });
    }

    // CON-A.P2: upsert keyed by (complexity_tier, event_type). Composite unique not
    // enforced at DB level (NULL semantics) — update-then-insert preserves single-row
    // invariant per (tier, event_type|NULL).
    const existing = await db.execute(sql`
      SELECT id FROM optimization_fees
      WHERE complexity_tier = ${complexityTier}
        AND ((${eventType}::text IS NULL AND event_type IS NULL) OR event_type = ${eventType})
      LIMIT 1
    `);

    if (existing.rows.length > 0) {
      await db.execute(sql`
        UPDATE optimization_fees
        SET price_cents = ${priceCents},
            currency    = ${currency},
            is_active   = ${isActive},
            is_disabled = ${isDisabled},
            updated_by  = ${userId},
            updated_at  = NOW()
        WHERE id = ${(existing.rows[0] as any).id}
      `);
    } else {
      await db.execute(sql`
        INSERT INTO optimization_fees (id, complexity_tier, event_type, price_cents, currency, is_active, is_disabled, updated_by, created_at, updated_at)
        VALUES (gen_random_uuid(), ${complexityTier}, ${eventType}, ${priceCents}, ${currency}, ${isActive}, ${isDisabled}, ${userId}, NOW(), NOW())
      `);
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── Event Packages Admin (CON-A.P8 / N6) ────────────────────────────────────
// Minimal CRUD for the Full/DFY catalog. Phase A is catalog-only; Phase C/C1
// will add the transactional flow (quote → approve → PI → workspace bundle).

router.get("/api/admin/event-packages", requireAdminLocal, async (req, res) => {
  try {
    const result = await db.execute(sql`
      SELECT id, event_type, market, title, description, price_from_cents, status, created_at, updated_at
      FROM event_packages
      ORDER BY status ASC, created_at DESC
    `);
    res.json(result.rows);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/api/admin/event-packages", requireAdminLocal, async (req, res) => {
  try {
    const { eventType, market, title, description = null, priceFromCents = null, status = "active" } = req.body;
    if (!eventType || !market || !title) {
      return res.status(400).json({ error: "eventType, market, and title are required" });
    }
    if (priceFromCents !== null && (typeof priceFromCents !== "number" || priceFromCents < 0)) {
      return res.status(400).json({ error: "priceFromCents must be null or a non-negative integer" });
    }
    if (!["active", "paused", "archived"].includes(status)) {
      return res.status(400).json({ error: "status must be active | paused | archived" });
    }
    await db.execute(sql`
      INSERT INTO event_packages (id, event_type, market, title, description, price_from_cents, status, created_at, updated_at)
      VALUES (gen_random_uuid(), ${eventType}, ${market}, ${title}, ${description}, ${priceFromCents}, ${status}, NOW(), NOW())
    `);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.patch("/api/admin/event-packages/:id", requireAdminLocal, async (req, res) => {
  try {
    const { id } = req.params;
    const { eventType, market, title, description, priceFromCents, status } = req.body;
    if (status !== undefined && !["active", "paused", "archived"].includes(status)) {
      return res.status(400).json({ error: "status must be active | paused | archived" });
    }
    if (priceFromCents !== undefined && priceFromCents !== null && (typeof priceFromCents !== "number" || priceFromCents < 0)) {
      return res.status(400).json({ error: "priceFromCents must be null or a non-negative integer" });
    }
    await db.execute(sql`
      UPDATE event_packages SET
        event_type        = COALESCE(${eventType ?? null}::text, event_type),
        market            = COALESCE(${market ?? null}::text, market),
        title             = COALESCE(${title ?? null}::text, title),
        description       = ${description !== undefined ? description : sql`description`},
        price_from_cents  = ${priceFromCents !== undefined ? priceFromCents : sql`price_from_cents`},
        status            = COALESCE(${status ?? null}::text, status),
        updated_at        = NOW()
      WHERE id = ${id}::uuid
    `);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/api/admin/event-packages/:id", requireAdminLocal, async (req, res) => {
  // Soft delete: status='archived' so historical references survive.
  try {
    const { id } = req.params;
    await db.execute(sql`
      UPDATE event_packages SET status = 'archived', updated_at = NOW() WHERE id = ${id}::uuid
    `);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── Phase 8.3: Neighborhood admin ───────────────────────────────────────────
// Three surfaces:
//   1. Coverage targets (CRUD on neighborhood_coverage_target)
//   2. Expert lead assignment (atomic swap — never raw partial-index violation)
//   3. Adjacency editing (symmetric writes: A→B implies B→A)
//
// Footgun discipline carries over from Phase 8.2:
//   - coverage_target.category_key must resolve in service_categories.
//   - lead expert must serve the neighborhood's market (city) per their
//     localExpertForms row; mismatch with concrete-evidence rejects, missing
//     data allows with warning.
//   - adjacency must stay within the same (city, country) — graph is undirected
//     and city-scoped.

async function isAdmin(req: any): Promise<{ ok: true; userId: string } | { ok: false }> {
  const userId = getUserId(req)!;
  if (!userId) return { ok: false };
  const user = await getAdminRole(userId);
  if (!user || !isAdminRole(user.role)) return { ok: false };
  return { ok: true, userId };
}

// GET /api/admin/neighborhoods?city=Kyoto — list with current lead summary.
router.get("/api/admin/neighborhoods", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const city = typeof req.query.city === "string" ? req.query.city.trim() : null;
    const result = await db.execute(sql`
      SELECT
        cn.id, cn.city, cn.country, cn.name, cn.slug,
        cn.adjacent_keys, cn.lead_expert_target,
        CAST(cn.radius_km AS FLOAT) AS radius_km,
        (SELECT en.expert_id FROM expert_neighborhoods en
          WHERE en.neighborhood_id = cn.id AND en.is_lead = true LIMIT 1) AS lead_expert_id,
        (SELECT COUNT(*) FROM neighborhood_coverage_target t WHERE t.neighborhood_id = cn.id) AS coverage_target_count
      FROM city_neighborhoods cn
      ${city ? sql`WHERE cn.city = ${city}` : sql``}
      ORDER BY cn.city, cn.name
    `);
    res.json(result.rows ?? []);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/neighborhoods/untagged + POST /api/admin/neighborhoods/backfill —
// L4 fix (docs/audits/ux-walkthrough-5-roles-jul29.md): these two routes never existed.
// GET fell through to the /:id route below with id="untagged" and 404'd on
// "Neighborhood not found"; POST 404'd the same way for any client that tried it. Both
// are registered here, BEFORE /:id, so a literal "untagged" segment can never be
// re-shadowed by the param route (the §9 route-shadow class — order matters).
router.get("/api/admin/neighborhoods/untagged", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const rows = await getUntaggedProviderServices();
    const services = (rows as any[]).map((r) => ({
      id: r.id,
      serviceName: r.service_name,
      city: r.city ?? (r.location && r.location.toLowerCase() !== "unknown" ? r.location : null),
      providerFirstName: r.provider_first_name,
      providerLastName: r.provider_last_name,
      providerEmail: r.provider_email,
    }));
    res.json({ services, count: services.length });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/api/admin/neighborhoods/backfill", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const serviceId = typeof req.body?.serviceId === "string" ? req.body.serviceId : undefined;
    const result = await backfillProviderServiceNeighborhoods(serviceId);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/neighborhoods/:id — full detail with coverage targets + adjacency.
router.get("/api/admin/neighborhoods/:id", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const id = req.params.id;
    const neighborhood = await getNeighborhoodById(id);
    if (!neighborhood) return res.status(404).json({ error: "Neighborhood not found" });

    const experts = await db.execute(sql`
      SELECT en.expert_id, en.is_lead, en.sort_order,
             u.first_name, u.last_name, u.email
      FROM expert_neighborhoods en
      JOIN users u ON u.id = en.expert_id
      WHERE en.neighborhood_id = ${id}
      ORDER BY en.is_lead DESC, en.sort_order ASC
    `);

    const coverage = await getNeighborhoodCoverageTargets(id);

    res.json({ neighborhood, experts: experts.rows ?? [], coverage });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/neighborhoods/:id/coverage-targets — upsert one target row.
router.post("/api/admin/neighborhoods/:id/coverage-targets", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const id = req.params.id;
    const { categoryKey, targetCount } = req.body;
    if (typeof categoryKey !== "string" || !categoryKey.trim()) {
      return res.status(400).json({ error: "categoryKey required" });
    }
    const count = Number(targetCount);
    if (!Number.isInteger(count) || count < 0) {
      return res.status(400).json({ error: "targetCount must be a non-negative integer" });
    }

    // Footgun: categoryKey must resolve in service_categories.
    const cat = await getServiceCategoryByKey(categoryKey);
    if (!cat) {
      return res.status(400).json({
        error: "category_key_not_found",
        message: `categoryKey='${categoryKey}' does not resolve to any service_categories row. Reconcile the taxonomy first.`,
      });
    }

    await db.execute(sql`
      INSERT INTO neighborhood_coverage_target (neighborhood_id, category_key, target_count)
      VALUES (${id}, ${categoryKey}, ${count})
      ON CONFLICT (neighborhood_id, category_key) DO UPDATE SET
        target_count = EXCLUDED.target_count,
        updated_at = NOW()
    `);

    await recordAdminAudit({
      actorId: auth.userId,
      actorRole: "admin",
      action: "neighborhood_coverage_target_upsert",
      resourceType: "neighborhood_coverage_target",
      resourceId: `${id}:${categoryKey}`,
      metadata: { neighborhoodId: id, categoryKey, targetCount: count },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ ok: true, neighborhoodId: id, categoryKey, targetCount: count });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/admin/neighborhoods/:id/coverage-targets/:categoryKey
router.delete("/api/admin/neighborhoods/:id/coverage-targets/:categoryKey", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const { id, categoryKey } = req.params;
    await deleteNeighborhoodCoverageTarget(id, categoryKey);
    await recordAdminAudit({
      actorId: auth.userId,
      actorRole: "admin",
      action: "neighborhood_coverage_target_delete",
      resourceType: "neighborhood_coverage_target",
      resourceId: `${id}:${categoryKey}`,
      metadata: { neighborhoodId: id, categoryKey },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/admin/neighborhoods/:id/lead — atomic swap (demote old, promote new).
// Body: { expertId: string } to assign, or { clear: true } to vacate.
// The transaction prevents the partial-unique index from ever firing.
router.put("/api/admin/neighborhoods/:id/lead", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const id = req.params.id;
    const { expertId, clear } = req.body;

    const neighborhood = await getNeighborhoodById(id);
    if (!neighborhood) return res.status(404).json({ error: "Neighborhood not found" });

    if (clear === true) {
      // Vacate the lead slot. No-op if already vacant.
      await db.transaction(async (tx) => {
        await tx.update(expertNeighborhoods)
          .set({ isLead: false, updatedAt: new Date() })
          .where(and(eq(expertNeighborhoods.neighborhoodId, id), eq(expertNeighborhoods.isLead, true)));
      });
      await recordAdminAudit({
        actorId: auth.userId,
        actorRole: "admin",
        action: "neighborhood_lead_clear",
        resourceType: "neighborhood",
        resourceId: id,
        metadata: { neighborhoodId: id },
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
      });
      return res.json({ ok: true, cleared: true });
    }

    if (typeof expertId !== "string" || !expertId.trim()) {
      return res.status(400).json({ error: "expertId or clear required" });
    }

    // Footgun: lead must serve the neighborhood's market. Check localExpertForms.
    // Concrete-evidence rejection: if the form exists AND its city + destinations
    // both disagree with the neighborhood's city. Missing-data soft-pass (with audit).
    const form = await getExpertFormCityInfo(expertId);

    let marketCheck: "match" | "missing" | "mismatch" = "missing";
    if (form && (form.city || (Array.isArray(form.destinations) && form.destinations.length > 0))) {
      const nbhCity = (neighborhood.city || "").toLowerCase();
      const expertCity = (form.city || "").toLowerCase();
      const destinationsArr = Array.isArray(form.destinations) ? form.destinations.map(d => String(d).toLowerCase()) : [];
      if (expertCity === nbhCity || destinationsArr.some(d => d.includes(nbhCity))) {
        marketCheck = "match";
      } else {
        marketCheck = "mismatch";
      }
    }

    if (marketCheck === "mismatch") {
      return res.status(400).json({
        error: "expert_outside_market",
        message: `Expert serves '${form?.city ?? "unknown"}', not '${neighborhood.city}'. Assign a lead whose localExpertForms covers this market.`,
      });
    }

    // Get current lead (for "Reassign from A to B?" UI surfacing — server still does it).
    const currentLead = await getNeighborhoodCurrentLead(id);

    // Lead swap is UPDATE-ONLY (ruling 2026-08-29-neighborhood-claims; Phase 0 D1): is_lead toggles on
    // an EXISTING expert_neighborhoods row — rows are born only by claim ratification, and the
    // migration-272 trigger refuses any other INSERT. An expert with no row cannot be made lead.
    const swap = await swapNeighborhoodLeadTx(id, expertId);
    if (!swap.promoted) {
      return res.status(409).json({
        error: "expert_not_in_neighborhood",
        message: "This expert has no verified or existing row for this neighborhood. A lead is chosen among experts whose neighborhood claim has been ratified.",
      });
    }

    await recordAdminAudit({
      actorId: auth.userId,
      actorRole: "admin",
      action: "neighborhood_lead_assigned",
      resourceType: "neighborhood",
      resourceId: id,
      targetUserId: expertId,
      metadata: {
        neighborhoodId: id,
        replaced: currentLead?.expertId ?? null,
        marketCheck,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({
      ok: true,
      neighborhoodId: id,
      newLeadExpertId: expertId,
      replacedLeadExpertId: currentLead?.expertId ?? null,
      marketCheck,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/admin/neighborhoods/:id/adjacency — set adjacent_keys with symmetric writes.
// Body: { adjacentKeys: string[] }. All slugs must reference neighborhoods in the
// SAME (city, country). Removing a slug also removes this neighborhood from
// that slug's adjacent_keys. Adding does the same in reverse. Transactional.
router.patch("/api/admin/neighborhoods/:id/adjacency", isAuthenticated, async (req, res) => {
  const auth = await isAdmin(req);
  if (!auth.ok) return res.status(403).json({ error: "Admin access required" });
  try {
    const id = req.params.id;
    const { adjacentKeys } = req.body;
    if (!Array.isArray(adjacentKeys) || !adjacentKeys.every(s => typeof s === "string" && s.length <= 100)) {
      return res.status(400).json({ error: "adjacentKeys must be an array of slugs" });
    }
    const newKeys: string[] = Array.from(new Set(adjacentKeys.map(s => s.trim()).filter(Boolean)));

    const self = await getNeighborhoodById(id);
    if (!self) return res.status(404).json({ error: "Neighborhood not found" });
    if (newKeys.includes(self.slug)) {
      return res.status(400).json({ error: "adjacency_self_loop", message: "A neighborhood cannot be adjacent to itself." });
    }

    // Validate every target slug is in the same (city, country).
    if (newKeys.length > 0) {
      const validTargets = await db.execute(sql`
        SELECT slug FROM city_neighborhoods
        WHERE city = ${self.city} AND country = ${self.country} AND slug = ANY(${newKeys})
      `);
      const validSlugs = new Set((validTargets.rows ?? []).map((r: any) => r.slug));
      const invalid = newKeys.filter(k => !validSlugs.has(k));
      if (invalid.length > 0) {
        return res.status(400).json({
          error: "adjacency_cross_market",
          message: `Adjacency must stay within (${self.city}, ${self.country}). Invalid slugs: ${invalid.join(", ")}`,
        });
      }
    }

    const oldKeys: string[] = Array.isArray(self.adjacentKeys) ? self.adjacentKeys : [];
    const added = newKeys.filter(k => !oldKeys.includes(k));
    const removed = oldKeys.filter(k => !newKeys.includes(k));

    await db.transaction(async (tx) => {
      // Update self.
      await tx.update(cityNeighborhoods)
        .set({ adjacentKeys: newKeys, updatedAt: new Date() })
        .where(eq(cityNeighborhoods.id, id));

      // For each ADDED slug: append self.slug to that neighborhood's adjacent_keys.
      for (const slug of added) {
        await tx.execute(sql`
          UPDATE city_neighborhoods
          SET adjacent_keys = ARRAY(SELECT DISTINCT unnest(COALESCE(adjacent_keys, ARRAY[]::TEXT[]) || ARRAY[${self.slug}]::TEXT[])),
              updated_at = NOW()
          WHERE city = ${self.city} AND country = ${self.country} AND slug = ${slug}
        `);
      }

      // For each REMOVED slug: drop self.slug from that neighborhood's adjacent_keys.
      for (const slug of removed) {
        await tx.execute(sql`
          UPDATE city_neighborhoods
          SET adjacent_keys = ARRAY(SELECT x FROM unnest(COALESCE(adjacent_keys, ARRAY[]::TEXT[])) AS x WHERE x <> ${self.slug}),
              updated_at = NOW()
          WHERE city = ${self.city} AND country = ${self.country} AND slug = ${slug}
        `);
      }
    });

    await recordAdminAudit({
      actorId: auth.userId,
      actorRole: "admin",
      action: "neighborhood_adjacency_update",
      resourceType: "neighborhood",
      resourceId: id,
      metadata: { neighborhoodId: id, before: oldKeys, after: newKeys, added, removed, symmetric: true },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ ok: true, neighborhoodId: id, adjacentKeys: newKeys, added, removed });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Admin-only trigger for the daily digest — useful for ops verification without
// waiting for the 24-hour cron. Protected by requireAdminLocal (role=admin check).
router.post("/api/admin/trigger-digest", requireAdminLocal, async (_req, res) => {
  try {
    const { runDailyAdminDigest } = await import("../jobs/dailyAdminDigest");
    await runDailyAdminDigest();
    res.json({ ok: true, message: "Digest run complete — check server log for result" });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Canonical on-demand digest endpoint (matches user-facing API contract).
// Alias of /api/admin/trigger-digest with a standardised response envelope.
router.post("/api/admin/digest/send-now", requireAdminLocal, async (_req, res) => {
  try {
    const { runDailyAdminDigest } = await import("../jobs/dailyAdminDigest");
    await runDailyAdminDigest();
    res.json({
      success: true,
      message: "Digest triggered successfully",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: "Digest failed",
      error: String(err),
    });
  }
});

// ─── Account suspension management ──────────────────────────────────────────
// Suspension is a temporary, recoverable block distinct from soft-delete.
// PII is NOT anonymized — admins can unsuspend and the user can log back in.
// Active sessions are terminated immediately: isAuthenticated checks isSuspended
// on every request, so a currently-logged-in user is kicked out at their next call.

const suspendBodySchema = z.object({
  reason: z.string().min(1, "Suspension reason is required").max(500),
});

router.patch("/api/admin/users/:id/suspend", isAuthenticated, async (req, res) => {
  try {
    // Email-auth sessions carry user.id (no claims); Replit Auth carries claims.sub.
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    const parsed = suspendBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed", errors: parsed.error.errors });
    }

    const { id } = req.params;
    const { reason } = parsed.data;

    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) return res.status(404).json({ message: "User not found" });
    if (target.isDeleted) return res.status(400).json({ message: "Cannot suspend a deleted account" });
    if (isAdminRole(target.role)) return res.status(400).json({ message: "Cannot suspend another admin account" });

    // Idempotent: re-suspending an already-suspended user must not overwrite the
    // original suspendedAt/suspensionReason (enforcement evidence). This also makes
    // moderation-queue retries safe when a prior suspend succeeded but the report
    // status update failed, or when multiple reports target the same user.
    if (target.isSuspended) {
      return res.json({
        message: "Account already suspended",
        alreadySuspended: true,
        user: { id: target.id, isSuspended: true, suspendedAt: target.suspendedAt, suspensionReason: target.suspensionReason },
      });
    }

    const [updated] = await db
      .update(users)
      .set({ isSuspended: true, suspendedAt: new Date(), suspensionReason: reason, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    await dispatchModerationEvent(
      "moderation.suspension-session-cleanup",
      "admin.user_suspension.persisted",
      { userId: id, suspensionPersisted: true },
      { userId: id, suspensionPersisted: true },
      async () => {
        // Destroy all active sessions for this user so the suspension takes effect immediately.
        // All login paths serialize `claims.sub`, so this selector reaches every session shape.
        try {
          await db.execute(
            sql`DELETE FROM sessions WHERE sess->'passport'->'user'->'claims'->>'sub' = ${id}`
          );
        } catch (sessErr) {
          console.warn("[admin/suspend] session purge failed (non-fatal):", (sessErr as any)?.message);
        }

        // Session deletion cannot close an already-open WebSocket; retain the existing
        // best-effort disconnect immediately after the persisted manual suspension.
        try {
          const { disconnectUser } = await import("../websocket");
          const closed = disconnectUser(id);
          console.log(
            closed
              ? `[admin/suspend] closed live WebSocket for ${id}`
              : `[admin/suspend] no live WebSocket for ${id}`
          );
        } catch (wsErr) {
          console.warn("[admin/suspend] WebSocket disconnect failed (non-fatal):", (wsErr as any)?.message);
        }
      },
    );

    await recordAdminAudit({
      actorId: adminUserId,
      actorRole: adminUser.role,
      action: "user_suspend",
      resourceType: "user",
      resourceId: id,
      targetUserId: id,
      metadata: { reason },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ message: "Account suspended", user: { id: updated.id, isSuspended: updated.isSuspended, suspendedAt: updated.suspendedAt, suspensionReason: updated.suspensionReason } });
  } catch (error: any) {
    console.error("Error suspending user:", error);
    res.status(500).json({ message: "Failed to suspend account", error: error.message });
  }
});

// ─── QA Live Verify endpoint ─────────────────────────────────────────────────
// GET /api/admin/qa/last-run
// Returns the most recent QA run snapshot so the checklist page can show a badge.
router.get("/api/admin/qa/last-run", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const { qaRunSnapshots } = await import("@shared/schema");
    const { desc: descOrd } = await import("drizzle-orm");
    const rows = await db.select().from(qaRunSnapshots).orderBy(descOrd(qaRunSnapshots.ranAt)).limit(1);
    if (rows.length === 0) return res.json({ lastRun: null });
    const r = rows[0];
    res.json({
      lastRun: {
        id: r.id,
        ranAt: r.ranAt,
        triggeredBy: r.triggeredBy,
        passCount: r.passCount,
        failCount: r.failCount,
        totalCount: r.totalCount,
        failingCheckIds: failingCheckIds(r.results),
      },
    });
  } catch (err: any) {
    console.error("QA last-run error:", err);
    res.status(500).json({ message: "Failed to fetch last run" });
  }
});

// GET /api/admin/qa/checklist-progress — the signed-in admin's own checklist row (null when none).
router.get("/api/admin/qa/checklist-progress", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const progress = await readQaProgress(adminUserId);
    res.json({ progress });
  } catch (err: any) {
    console.error("QA checklist progress read error:", err);
    res.status(500).json({ message: "Failed to fetch checklist progress" });
  }
});

// PUT /api/admin/qa/checklist-progress — upsert the signed-in admin's checklist row.
router.put("/api/admin/qa/checklist-progress", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const progress = await saveQaProgress(adminUserId, {
      statuses: req.body?.statuses,
      notes: req.body?.notes,
      tester: req.body?.tester ?? null,
      startedAt: req.body?.startedAt ?? null,
    });
    res.json({ progress });
  } catch (err: any) {
    console.error("QA checklist progress save error:", err);
    res.status(500).json({ message: "Failed to save checklist progress" });
  }
});

// DELETE /api/admin/qa/checklist-progress — reset (clears the server copy after the UI confirms).
router.delete("/api/admin/qa/checklist-progress", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    await clearQaProgress(adminUserId);
    res.json({ cleared: true });
  } catch (err: any) {
    console.error("QA checklist progress clear error:", err);
    res.status(500).json({ message: "Failed to reset checklist progress" });
  }
});

// POST /api/admin/qa/run-nightly
// Triggers the nightly QA job on-demand (same as the scheduled 02:00 UTC run).
router.post("/api/admin/qa/run-nightly", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const { runNightlyQA } = await import("../jobs/nightlyQA");
    const result = await runNightlyQA("manual");
    res.json({ ok: true, ...result });
  } catch (err: any) {
    console.error("QA run-nightly error:", err);
    res.status(500).json({ message: "Failed to run nightly QA", error: err.message });
  }
});

// GET /api/admin/qa/verify
// Runs all DB / filesystem checks for the Architect Sign-Off Audit and
// returns a flat map of checkId → { pass, detail }.
// Admin-only. Safe to call repeatedly — read-only queries throughout.

router.get("/api/admin/qa/verify", isAuthenticated, async (req, res) => {
  try {
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    const { runQAVerify } = await import("../services/qa-verify.service");
    const summary = await runQAVerify();
    return res.json({ ok: true, results: summary.results, checkedAt: summary.checkedAt });
  } catch (error: any) {
    console.error("QA verify error:", error);
    res.status(500).json({ message: "Verify failed", error: error.message });
  }
});

// ── Tombstone: the old inline verify body was removed. All check logic
// now lives in server/services/qa-verify.service.ts. Delete this comment
// once the migration has been verified in production.

router.patch("/api/admin/users/:id/unsuspend", isAuthenticated, async (req, res) => {
  try {
    // Email-auth sessions carry user.id (no claims); Replit Auth carries claims.sub.
    const adminUserId = getUserId(req)!;
    const adminUser = await storage.getUser(adminUserId);
    if (!adminUser || !isAdminRole(adminUser.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    const { id } = req.params;
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) return res.status(404).json({ message: "User not found" });
    if (!target.isSuspended) return res.status(400).json({ message: "Account is not suspended" });

    const [updated] = await db
      .update(users)
      .set({ isSuspended: false, suspendedAt: null, suspensionReason: null, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    await recordAdminAudit({
      actorId: adminUserId,
      actorRole: adminUser.role,
      action: "user_unsuspend",
      resourceType: "user",
      resourceId: id,
      targetUserId: id,
      metadata: { previousReason: target.suspensionReason ?? null },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    res.json({ message: "Account reinstated", user: { id: updated.id, isSuspended: updated.isSuspended } });
  } catch (error: any) {
    console.error("Error unsuspending user:", error);
    res.status(500).json({ message: "Failed to reinstate account", error: error.message });
  }
});

// ─── Phase 4: affiliate partner approval (partner-level admin gate, D1a) ──────────────
// Rides the blanket /api/admin adminApiGuard (§2). Approval is set ONLY here — a partner
// can never self-approve via the client-facing create/update paths. Approving a partner
// clears its whole product catalog to the public read-gate; rejecting keeps it hidden.

router.post("/api/admin/affiliate/partners/:id/approve", isAuthenticated, async (req: any, res) => {
  try {
    const reviewerId = getUserId(req)!;
    const partner = await affiliateScraperService.setPartnerApproval(req.params.id, "approved", reviewerId);
    if (!partner) return res.status(404).json({ message: "Partner not found" });
    res.json({ partner, message: "Partner approved" });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to approve partner", error: error.message });
  }
});

router.post("/api/admin/affiliate/partners/:id/reject", isAuthenticated, async (req: any, res) => {
  try {
    const reviewerId = getUserId(req)!;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (!reason) return res.status(400).json({ message: "A rejection reason is required." });
    const partner = await affiliateScraperService.setPartnerApproval(req.params.id, "rejected", reviewerId, reason);
    if (!partner) return res.status(404).json({ message: "Partner not found" });
    res.json({ partner, message: "Partner rejected" });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to reject partner", error: error.message });
  }
});

// ─── Email Outbox admin view ──────────────────────────────────────────────────
// Surface failed/dead outbox rows so admins can identify confirmation emails
// that were never delivered and manually trigger retries when necessary.
// All routes are gated by isAuthenticated (role=admin blanket guard at mount).

/**
 * GET /api/admin/email-outbox
 * List outbox rows ordered newest-first. Query params:
 *   status  — filter by status (pending|failed|dead|sent); omit for all
 *   limit   — max rows (default 50, max 200)
 *   offset  — pagination offset (default 0)
 */
router.get("/api/admin/email-outbox", isAuthenticated, async (req, res) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const limit  = Math.min(parseInt(String(req.query.limit  ?? "50"),  10) || 50,  200);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"),   10) || 0,   0);

    const rows = await db.execute(sql`
      SELECT id, email_type, to_email, subject, status,
             attempt_count, max_attempts, last_error, resend_id,
             retry_after, sent_at,
             metadata, created_at, updated_at
      FROM   email_outbox
      WHERE  (${status}::text IS NULL OR status = ${status}::text)
      ORDER  BY created_at DESC
      LIMIT  ${limit}
      OFFSET ${offset}
    `);

    const total = await db.execute(sql`
      SELECT COUNT(*)::int AS n
      FROM   email_outbox
      WHERE  (${status}::text IS NULL OR status = ${status}::text)
    `);

    res.json({
      rows:   rows.rows,
      total:  (total.rows[0] as any)?.n ?? 0,
      limit,
      offset,
    });
  } catch (err: any) {
    console.error("[admin/email-outbox] list error:", err);
    res.status(500).json({ message: "Failed to fetch email outbox", error: err.message });
  }
});

/** Row 209: "j•••@domain" — first character, then •••, then @ and the domain. The full address never leaves. */
function maskHeldInviteEmail(address: unknown): string {
  const value = typeof address === "string" ? address.trim() : "";
  const at = value.lastIndexOf("@");
  if (at < 0) return "•••";
  const first = at > 0 ? value.charAt(0) : "";
  return `${first}•••@${value.slice(at + 1)}`;
}

/**
 * GET /api/admin/email-outbox/held-guest-invites
 * Row 209 (ledger `2026-10-30-row209-held-guest-invites-view`): guest_invite rows held off the allowlist,
 * newest first. Read-only: no send, no retry, no status change; the allowlist is untouched. Admin-only.
 */
router.get("/api/admin/email-outbox/held-guest-invites", requireAdminLocal, async (req, res) => {
  try {
    const limit  = Math.min(parseInt(String(req.query.limit  ?? "50"),  10) || 50,  200);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"),   10) || 0,   0);

    const rows = await db.execute(sql`
      SELECT id, created_at, subject, last_error, to_email,
             metadata->>'inviteId' AS invite_id
      FROM   email_outbox
      WHERE  email_type = 'guest_invite' AND status = 'held'
      ORDER  BY created_at DESC, id DESC
      LIMIT  ${limit}
      OFFSET ${offset}
    `);
    const total = await db.execute(sql`
      SELECT COUNT(*)::int AS n
      FROM   email_outbox
      WHERE  email_type = 'guest_invite' AND status = 'held'
    `);

    res.json({
      rows: (rows.rows as any[]).map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        subject: r.subject ?? null,
        lastError: r.last_error ?? null,
        inviteId: r.invite_id ?? null,
        toEmail: maskHeldInviteEmail(r.to_email),
      })),
      total: (total.rows[0] as any)?.n ?? 0,
      limit,
      offset,
    });
  } catch (err: any) {
    console.error("[admin/email-outbox] held guest invites error:", err?.message);
    res.status(500).json({ message: "Failed to fetch held guest invites" });
  }
});

/**
 * POST /api/admin/email-outbox/:id/retry
 * Reset a single outbox row back to pending=0 attempts so the next drain
 * picks it up, then immediately triggers a drain pass.
 */
router.post("/api/admin/email-outbox/:id/retry", isAuthenticated, async (req, res) => {
  try {
    const user = await getFullAdminUser(getUserId(req)!);
    if (!user || !isAdminRole(user.role)) {
      return res.status(403).json({ message: "Admin access required" });
    }
    const id = parseInt(req.params.id, 10);
    if (!id || isNaN(id)) return res.status(400).json({ message: "Invalid id" });

    const current = await db.execute(sql`
      SELECT email_type, status FROM email_outbox WHERE id = ${id}
    `);
    const existing = current.rows[0] as { email_type?: string; status?: string } | undefined;
    if (!existing || (existing.status !== "failed" && existing.status !== "dead")) {
      return res.status(404).json({ message: "Row not found or not in a retryable status" });
    }
    const refusal = adminOutboxRetryRefusal(existing.email_type, id);
    if (refusal) {
      return res.status(409).json({ ok: false, reason: refusal });
    }

    // Ops gap 8: the row is locked and its prior status read in the same statement as the reset, so
    // the audit row's before status is the one this retry replaced.
    const updated = await db.execute(sql`
      UPDATE email_outbox AS o
      SET    status        = 'pending',
             attempt_count = 0,
             last_error    = NULL,
             retry_after   = NULL,
             updated_at    = NOW()
      FROM   (SELECT id, status AS prior_status FROM email_outbox WHERE id = ${id} FOR UPDATE) AS p
      WHERE  o.id          = p.id
        AND  p.prior_status IN ('failed', 'dead')
      RETURNING o.id, o.status, o.to_email, o.subject, p.prior_status
    `);

    if (!updated.rows.length) {
      return res.status(404).json({ message: "Row not found or not in a retryable status" });
    }
    const { prior_status: priorStatus, ...row } = updated.rows[0] as Record<string, unknown> & { prior_status: string };
    const auditWarning = await recordAdminDecisionAudit({
      actorId: user.id,
      actorRole: user.role,
      action: EMAIL_OUTBOX_RETRY_ACTION,
      resourceType: EMAIL_OUTBOX_RESOURCE,
      resourceId: String(id),
      beforeStatus: priorStatus,
      afterStatus: "pending",
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });

    // Fire the drain in the background — don't wait for delivery.
    drainOutboxForAdminRetry(id).catch(err =>
      console.error("[admin/email-outbox/retry] drainOutbox error:", err)
    );

    res.json({ ok: true, row, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    console.error("[admin/email-outbox/retry] error:", err);
    res.status(500).json({ message: "Failed to retry outbox row", error: err.message });
  }
});

/**
 * GET /api/admin/email-outbox/summary
 * Counts per status — useful for a dashboard badge or health check.
 */
router.get("/api/admin/email-outbox/summary", isAuthenticated, async (_req, res) => {
  try {
    const rows = await db.execute(sql`
      SELECT status, COUNT(*)::int AS n
      FROM   email_outbox
      GROUP  BY status
    `);
    const summary: Record<string, number> = {};
    for (const row of rows.rows as Array<{ status: string; n: number }>) {
      summary[row.status] = row.n;
    }
    res.json(summary);
  } catch (err: any) {
    console.error("[admin/email-outbox/summary] error:", err);
    res.status(500).json({ message: "Failed to fetch email outbox summary", error: err.message });
  }
});

// ─── Travelpayouts cache status ────────────────────────────────────────────────
// Rides the blanket /api/admin adminApiGuard (§2). Aggregates all cache rows by
// brand so operators can see whether displayed eSIM, transport, and activity
// cards are fresh or stale. refreshedAt (migration 221, stamped on every upsert
// by shared-cache.service.ts) is the accurate last-refresh time — createdAt is
// immutable after first insert and is not surfaced here. Pre-migration rows with
// null refreshedAt are represented as lastRefreshedAt: null ("unknown").
router.get("/api/admin/travelpayouts-cache/status", isAuthenticated, async (_req, res) => {
  try {
    const now = new Date();
    const rows = await db
      .select({
        brand: travelpayoutsCache.brand,
        cacheKey: travelpayoutsCache.cacheKey,
        expiresAt: travelpayoutsCache.expiresAt,
        refreshedAt: travelpayoutsCache.refreshedAt,
      })
      .from(travelpayoutsCache)
      .orderBy(travelpayoutsCache.brand, travelpayoutsCache.cacheKey);

    const { aggregateBrandStatus } = await import("../services/travelpayouts/travelpayouts-cache-status");
    const brands = aggregateBrandStatus(rows, now);
    res.json({ brands, retrievedAt: now });
  } catch (error: any) {
    console.error("[admin/travelpayouts-cache/status] error:", error);
    res.status(500).json({ message: "Failed to retrieve cache status", error: error.message });
  }
});

// ── QA FREE OPTIMIZE RUNS (ledger `2026-10-08-qa-trip-pass-issue`) ─────────────────────────────────
// An admin issues a ZERO-CHARGE Trip Pass on a QA-domain account's own plan: the existing trip_pass run
// authorization, 5-run cap and per-run fee + waiver pair do the rest. `.strict()` body (§19); refused
// unless the account's email domain EQUALS `QA_ACCOUNT_EMAIL_DOMAIN` (unset ⇒ every issue refused) and the
// plan is that account's. No ledger row and no Stripe object at issue; the issue is audit-logged.
const qaTripPassIssueBody = z
  .object({
    userId: z.string().trim().min(1).max(255),
    tripId: z.string().trim().min(1).max(255),
    reason: z.string().trim().min(3).max(200),
  })
  .strict();
router.post("/api/admin/trip-pass/issue", isAuthenticated, async (req, res) => {
  const admin = await getFullAdminUser(getUserId(req)!);
  if (!admin || !isAdminRole(admin.role)) {
    return res.status(403).json({ message: "Admin access required" });
  }
  const parsed = qaTripPassIssueBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ message: "Send userId, tripId and a reason; nothing else is accepted." });
  }
  try {
    const { issueQaTripPass, qaIssueRefusalStatus } = await import("../services/qa-trip-pass.service");
    const { grantTripPass } = await import("../services/trip-entitlement.service");
    const { PLAN_KEYS, requirePlan } = await import("../services/plans.service");
    const outcome = await issueQaTripPass(
      { ...parsed.data, issuedBy: admin.id },
      {
        qaDomain: () => process.env.QA_ACCOUNT_EMAIL_DOMAIN,
        getUser: async (id) => {
          const u = await storage.getUser(id);
          return u ? { id: u.id, email: u.email ?? null } : null;
        },
        getTrip: async (id) => {
          const t = await storage.getTrip(id);
          return t ? { id: t.id, userId: t.userId ?? null } : null;
        },
        passAllowances: async () => {
          const plan = await requirePlan(PLAN_KEYS.TRIP_PASS);
          return { allowances: plan.allowances as Record<string, unknown>, name: plan.name };
        },
        grant: async (g) => {
          const { created } = await grantTripPass(g);
          return { created };
        },
      },
    );
    if (!outcome.ok) {
      return res.status(qaIssueRefusalStatus(outcome.refusal)).json({ refused: outcome.refusal });
    }
    const auditWarning = await recordAdminAudit({
      actorId: admin.id,
      actorRole: admin.role,
      action: "qa_trip_pass_issued",
      resourceType: "trip",
      resourceId: outcome.tripId,
      metadata: { userId: parsed.data.userId, reason: parsed.data.reason, created: outcome.created },
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    });
    res.json({ ...outcome, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    console.error("Admin QA trip pass issue error:", err?.message);
    res.status(500).json({ message: "Failed to issue the Trip Pass" });
  }
});

/**
 * DELETE /api/admin/guest-plans/:tripId — A-26 (ledger `2026-11-05-lane7-guest-slip`): remove one guest TEST row.
 * Only an unclaimed guest plan is deleted (`deleteUnclaimedGuestPlan`); a member's plan, a claimed plan and an unknown
 * id are one 404. The action is written to the admin audit log.
 */
router.delete("/api/admin/guest-plans/:tripId", requireAdminLocal, async (req: any, res) => {
  const user = await getFullAdminUser(getUserId(req)!);
  const { tripId } = req.params;
  try {
    const { deleteUnclaimedGuestPlan } = await import("../services/guest-plan.service");
    const deleted = await deleteUnclaimedGuestPlan(tripId);
    if (!deleted) return res.status(404).json({ message: "No unclaimed guest plan with that id" });
    const auditWarning = await recordAdminAudit({
      actorId: user?.id ?? getUserId(req)!,
      actorRole: user?.role ?? "admin",
      action: "guest_plan_deleted",
      resourceType: "trip",
      resourceId: tripId,
      ipAddress: req.ip ?? null,
      userAgent: req.get?.("user-agent") ?? null,
    });
    return res.json({ deleted: true, tripId, ...(auditWarning ? { auditWarning } : {}) });
  } catch (err: any) {
    console.error("[admin/guest-plans] delete error:", err?.code ?? err?.message);
    return res.status(500).json({ message: "Failed to delete the guest plan" });
  }
});

export default router;
import { clearQaProgress, failingCheckIds, readQaProgress, saveQaProgress } from "../services/qa-checklist-progress";
