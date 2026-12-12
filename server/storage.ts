import { toPublicListing } from "./utils/public-service-listing";
import { IDENTITY_EDIT_FIELDS } from "@shared/edit-split";
import { hideBlockedListingImages } from "./services/place-photo-blocks.service";
import { db } from "./db";
import { scrubStoredTransportOption } from "./services/transport-option-client";
import { enqueuePlanLegRecompute } from "./services/routing/plan-legs-queue";
import { lockTripRow } from "./services/trip-row-lock";
import { flightAnchorPoint, isFlightAnchorType } from "./services/airport-coords";
import { dispatchModerationEvent } from "./automations/moderation/runtime";
import { dispatchBookingEvent } from "./automations/bookings/runtime";
import { dispatchMessagingEvent } from "./automations/messaging/runtime";
import { sql } from "drizzle-orm";
import { guardedDeleteProviderService } from "./services/service-delete-guard";
import { availableAtFor, conciergeAvailableAt } from "./config/earnings-hold.config";
import { conciergeAccessUntil } from "@shared/concierge-access";
import { isTripAdvisor, isTripAdvisorWithWriteAccess } from "./utils/trip-advisor";
// THE ONE AUTHOR of `trip_expert_advisors` (ledger `2026-09-04-advisor-row-one-author`,
// CLAUDE.md Locked Decision 32 CORRECTION, §18 rule 1). `createTripExpertAdvisor` below is a
// CALLER of it, not a second insert. (booking-actions.service imports storage DYNAMICALLY, so
// this static edge introduces no import cycle.)
import { upsertTripAdvisorRow } from "./services/booking-actions.service";
import type { TripAdvisorRowStatus } from "./utils/trip-advisor-status";
import { PROCESSING_FEE_RATE, resolveCommissionRates, resolveServiceOwnerShareRate } from "./services/commission";
// Locked Decision 51 lane F (ledger `2026-09-18-platform-concierge-listing`): the ONE helper that
// answers "is this the platform's own reserved Booking Concierge account" — read here so the
// concierge-fee expert-share re-split is skipped when the listing owner is not a person.
import { isPlatformConciergeUserId } from "./services/platform-concierge.service";
import { isEditorialUserId } from "./services/editorial-account.service";
import { notConciergePoolListingSql } from "./services/expert-routability";
import { notTestOwnerListingSql } from "./services/test-account";
import { publicListingOwnerSql } from "./services/public-listing-owner";
import { notRideListingSql } from "./services/ride-listings";
// D-32..D-35 (ledger `2026-09-16-d32-d35-bundle-components`): the child-row BIRTH inside the checkout
// claim's transaction, the ROW READ inside the mint, and the ONE reduced-figures derivation.
import { bornBundleComponentRows, readBundleComponentRows } from "./services/bundle-component-states.service";
import { PARTIALLY_COMPLETED_STATUS, reducedBundleFigures } from "@shared/bundle-component-states";
import { pendingPlanItemMarker } from "@shared/pending-plan-items";
import { OUT_OF_BAND_REFUND_KEY, outOfBandRefundOf } from "@shared/out-of-band-refund";
import { paymentOnRecordSql } from "./services/payment-on-record";
import { hasPaymentOnRecord, NO_PAYMENT_ON_RECORD } from "@shared/payment-on-record";
// P0-1: the one definition of what a cover value is, and of the derived path that is never one.
import { coverProxyPath, coverProxyServiceId, coverValueIsServerDerived, isManagedCoverRef } from "@shared/listing-cover";
import { isProviderRole, isAdminRole } from "@shared/roles";
import { mintLedgerForRole } from "@shared/earner-ledger";
import type { IdentityStatus } from "@shared/identity-verification";
import { writeIdentityStatus } from "./services/identity-verification.service";
import { crossLedgerUnspentSql, readEarnerLedger } from "./services/earner-ledger.service";
import { externalPayoutMethod, type PayoutStatusUpdateOptions } from "./config/payout.config";
import { lockStripeTransferDecision } from "./services/payout-setup.service";
import { payoutEmailVerificationDenial } from "./services/verified-email-action-gate";
import { isPriceBasis } from "@shared/price-basis";
import type { TripListItem } from "@shared/routes";
import { omitFields } from "./utils/data-sanitizer";
import { toPublicExperts } from "./utils/expert-read-scope";
import { sanitizeText } from "./utils/text-sanitizer";
import { 
  trips, tripFinals, occasions, occasionDrafts, generatedItineraries, touristPlaceResults, touristPlacesSearches,
  userAndExpertChats, helpGuideTrips, vendors,
  localExpertForms, serviceProviderForms, providerServices, serviceRoutePoints, servicePickupRoutePoints,
  type ServiceRoutePoint,
  type ServicePickupRoutePoint,
  serviceSurchargeTiers, type ServiceSurchargeTier,
  serviceAvailabilityPatterns, type ServiceAvailabilityPattern,
  serviceDateRanges, type ServiceDateRange,
  serviceAvailabilityBlackouts, type ServiceAvailabilityBlackout,
  serviceAttestations, type ServiceAttestation,
  serviceTranslations, type ServiceTranslation,
  serviceCategories, serviceSubcategories, faqs, wallets, creditTransactions,
  serviceTemplates, serviceBookings, serviceReviews, cartItems, userAndExpertContracts,
  notifications, experienceTypes, experienceTemplateSteps, expertExperienceTypes,
  userExperiences, userExperienceItems, users, customVenues,
  vendorAvailabilitySlots, coordinationStates, coordinationBookings,
  expertServiceCategories, expertServiceOfferings, expertSpecializations,
  destinationEvents, destinationSeasons, locationCache,
  fxRates, geocodeFallbacks,
  experienceTemplateTabs, experienceTemplateFilters, experienceTemplateFilterOptions,
  experienceUniversalFilters, experienceUniversalFilterOptions,
  expertTemplates, templatePurchases, templateReviews, expertEarnings, expertPayouts,
  revenueSplits, expertTips, expertReferrals, affiliateEarnings, accessAuditLogs,
  providerEarnings, providerPayouts, platformRevenue, dailyRevenueSummary,
  contentRegistry, contentInvoices, contentVersions, contentFlags, contentAnalytics, trackingSequences,
  contentPlacementRules,
  type ContentPlacementRule, type InsertContentPlacementRule,
  type ContentRegistry, type InsertContentRegistry,
  type ContentInvoice, type InsertContentInvoice,
  type ContentVersion, type InsertContentVersion,
  type ContentFlag, type InsertContentFlag,
  type ContentAnalytics, type InsertContentAnalytics,
  type TrackingSequence,
  type Trip, type InsertTrip,
  type GeneratedItinerary, type InsertGeneratedItinerary,
  type TouristPlaceResult,
  type UserAndExpertChat, type HelpGuideTrip,
  type Vendor, type VendorWithCreator, type InsertVendor,
  type LocalExpertForm, type InsertLocalExpertForm,
  type ServiceProviderForm, type InsertServiceProviderForm,
  type ProviderService, type InsertProviderService,
  type ServiceCategory, type InsertServiceCategory,
  type ServiceSubcategory, type InsertServiceSubcategory,
  type FAQ, type InsertFAQ,
  type Wallet, type InsertWallet,
  type CreditTransaction, type InsertCreditTransaction,
  type ServiceTemplate, type InsertServiceTemplate,
  type ServiceBooking, type InsertServiceBooking,
  type ServiceReview, type InsertServiceReview,
  type CartItem, type Contract,
  type Notification, type InsertNotification,
  type ExperienceType, type InsertExperienceType,
  type ExperienceTemplateStep, type InsertExperienceTemplateStep,
  type ExpertExperienceType, type InsertExpertExperienceType,
  type UserExperience, type InsertUserExperience,
  type UserExperienceItem, type InsertUserExperienceItem,
  type CustomVenue, type InsertCustomVenue,
  type VendorAvailabilitySlot, type InsertVendorAvailabilitySlot,
  type CoordinationState, type InsertCoordinationState,
  type CoordinationBooking, type InsertCoordinationBooking,
  type ProviderServiceListing, type InsertProviderServiceListing,
  type DestinationEvent, type InsertDestinationEvent,
  type DestinationSeason, type InsertDestinationSeason,
  type LocationCache, type InsertLocationCache,
  type ExpertTemplate, type InsertExpertTemplate,
  type TemplatePurchase, type InsertTemplatePurchase,
  type TemplateReview, type InsertTemplateReview,
  type ExpertEarning, type InsertExpertEarning,
  type ExpertPayout, type InsertExpertPayout,
  type RevenueSplit, type InsertRevenueSplit,
  type ExpertTip, type InsertExpertTip,
  type ExpertReferral, type InsertExpertReferral,
  type AffiliateEarning, type InsertAffiliateEarning,
  type ProviderEarning, type InsertProviderEarning,
  type ProviderPayout, type InsertProviderPayout,
  type PlatformRevenue, type InsertPlatformRevenue,
  type DailyRevenueSummary, type InsertDailyRevenueSummary,
  temporalAnchors, dayBoundaries, energyTracking,
  type TemporalAnchor, type InsertTemporalAnchor,
  type DayBoundary, type InsertDayBoundary,
  type EnergyTracking, type InsertEnergyTracking,
  providerAvailabilitySchedule, providerBlackoutDates,
  providerBookingRequests, expertVendorCoordination,
  type ProviderAvailabilitySchedule, type InsertProviderAvailabilitySchedule,
  type ProviderBlackoutDate, type InsertProviderBlackoutDate,
  type ProviderBookingRequest, type InsertProviderBookingRequest,
  type ExpertVendorCoordination, type InsertExpertVendorCoordination,
  expertOfferingTypes,
  serviceOfferingTypes,
  expertMatchAnalytics, destinationSearchPatterns, destinationMetricsHistory,
  type ExpertMatchAnalytics, type InsertExpertMatchAnalytics,
  type DestinationSearchPattern, type InsertDestinationSearchPattern,
  type DestinationMetricsHistory, type InsertDestinationMetricsHistory,
  itineraryChanges,
  type ItineraryChange, type InsertItineraryChange,
  itineraryItems, tripExpertAdvisors, providerSettings, tripCollaborators,
  type ItineraryItem, type InsertItineraryItem,
  type ProviderSettings, type InsertProviderSettings,
  affiliateBookingRequests,
  type AffiliateBookingRequest, type InsertAffiliateBookingRequest,
  providerNeighborhoodCoverage,
  cityNeighborhoods,
  neighborhoodCoverageTarget,
  searchAnalytics,
  demandSignals,
  expertNeighborhoods,
  travelPulseCities,
  dmoRawContent,
  dmoScrapeJobs,
  crossSellEvents,
  itineraryComparisons, itineraryVariants, itineraryVariantItems, itineraryVariantMetrics,
  sharedItineraries, mapsExportCache,
  transportLegs, transportBookingOptions, affiliateClicks,
  expertUpdatedItineraries,
  tripAnalyticsEnhanced,
  bundleComponents,
  experienceThemes,
  vendorContracts,
  // D-18 (migration 297): the announcement marker's one stamp site lives here.
  readyMadePurchases,
} from "@shared/schema";
import { stampItemSourceClass, PUBLIC_REUSABLE_TAGS } from "@shared/content-tiers";
import type { GoogleCoordSource } from "@shared/item-coord-source";
export { stampItemSourceClass };
import { stripServerAuthoredBookingDetails } from "@shared/booking-details-admission";
// D-10 (ledger `2026-09-15-d10-confirmed-needs-partner-evidence`): the purchase writer's §15
// from-list and its target type come from the ONE vocabulary module — never restated here.
import {
  PURCHASE_CLAIMABLE_FROM_STATUSES,
  type HumanPurchaseBookingAgentStatus,
} from "@shared/booking-agent-vocabulary";
import { eq, ilike, and, not, desc, or, count, gt, gte, lte, avg, inArray, asc, isNotNull, isNull, ne, sql as sqlOp, getTableColumns } from "drizzle-orm";
import { HELD_VARIANT_STATUS } from "@shared/version-check";

/** FB-1 step 3: a version is shown unless it is held. NULL status is shown (IS DISTINCT FROM, never `<>`). */
function variantIsShownSql() {
  return sqlOp`${itineraryVariants.status} IS DISTINCT FROM ${HELD_VARIANT_STATUS}`;
}
/**
 * F8 (#1243), Leon Nov 19 2026: a payout that a reversal moved to `failed` must NOT be re-completed by a late
 * `transfer.created` - retrying a failed payout is a separate, explicit action, out of F8's scope. So the guard
 * refuses `failed -> completed` as well as `completed -> completed`; the webhook then answers 200 to Stripe having
 * changed nothing (the earnings rows keep their state too).
 */
function completedPayoutGuard(statusColumn: any, options?: PayoutStatusUpdateOptions) {
  if (options?.onlyFrom?.length) return inArray(statusColumn, [...options.onlyFrom]);
  return sqlOp`${statusColumn} NOT IN ('completed', 'failed')`;
}

type PayoutClaimResult<T> = {
  payout?: T;
  reason?: 'insufficient_releasable_earnings' | 'already_processing' | 'terminal' | 'payout_setup_blocked' | 'email_verification_required';
  error?: 'payout_setup_incomplete' | 'payout_not_stripe_transfer';
  message?: string;
};

/**
 * Pre-Stripe re-read. `proceed: true` means the users-row lock was taken and
 * already released; the caller must not hold it across the Stripe HTTP call.
 */
type StripeTransferSendGate =
  | { proceed: true }
  | { proceed: false; error: 'payout_setup_incomplete' | 'payout_not_stripe_transfer'; message: string }
  | { proceed: false; reason: 'not_processing' }
  | { proceed: false; code: 'email_verification_required' };
import type {
  NeighborhoodRow as MarketNeighborhoodRow,
  CoverageTargetRow as MarketCoverageTargetRow,
  SupplyServiceRow as MarketSupplyServiceRow,
  DemandRow as MarketDemandRow,
} from "./services/market-insights.service";
import { authStorage } from "./replit_integrations/auth/storage";
import { logItemTransition, type TransitionActorType } from "./services/item-transition-log.service";
import { itineraryItemRebuildDeletable, itineraryItemNotMachineProtected } from "./services/itinerary-rebuild-guard";
import { resolveMarketSlug } from "./services/trend-engine/operating-markets";
import { resolveTripTimezone } from "./services/trip-timezone";
import { drainPendingEventsIntoTrip } from "./services/pending-events.service";
import { preferencesKeepingStoredOverlay, stripClientProfileOverlay } from "./services/trip-profile-overlay.service";
// RELEASE-ALL-NIGHTS hotfix (§18b-class): the ONE shared derivation of a booking's full claimed-
// slot set (see its docblock in checkout-claim.service.ts) — used here so
// updateServiceBookingStatus's release can never drift from voidClaim's / refundServiceBooking's.
import {
  deriveClaimedSlotIds,
  // V-26 (ledger `2026-09-15-v26-slot-units`): the other half of a release — HOW MANY units each
  // claimed slot holds — and the shared refusal rule for a non-positive/fractional count.
  deriveClaimedSlotUnits,
  assertPositiveSlotUnits,
} from "./services/checkout-claim.service";
// OC-B1 (ledger `2026-09-12-offering-contract-snapshot`): the terms a booking was committed under.
// Stamped in the two creators below so every caller is covered — the same placement rationale as
// the PS15 PI strip beside it. It never fails a booking (see the module header).
import { safeOfferingContractSnapshot } from "./services/offering-contract-snapshot";
import { createServiceReviewWithAggregate } from "./services/review-mutation.service";
import { resolveOccasionTemplate } from "./services/occasion-templates";
import { logger } from "./infrastructure/logger";
import { loadEarnerRatings } from "./services/earner-rating.service";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { buildGuestLanding } from "./services/guest-invite-landing";
import type { User } from "@shared/models/auth";
import {
  eventInvites,
  inviteTemplates,
  inviteSendLog,
  type EventInvite,
  type InviteTemplate,
  type InviteSendLog,
} from "../shared/guest-invites-schema";

// QA-2 (ledger 96, migration 209): the durable-notification shape a caller of
// updateServiceBookingStatus may attach to a status transition. Inserted INSIDE the same
// transaction as the status flip (the ruling-80 "flip-and-mint in one transaction" precedent,
// applied to notifications), keyed by `dedupeKey` against notifications.dedupe_key's partial
// UNIQUE index (ON CONFLICT DO NOTHING) so a crash-retry of the SAME transition never inserts a
// duplicate row. `dedupeKey` should be shaped `booking:<id>:<event>` (e.g. `booking:<id>:accepted`).
/** CN-1d: a write that belongs to a status transition, run on the transition's own transaction. */
export type BookingStatusInTransaction = (
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  updated: ServiceBooking,
) => Promise<void>;

/**
 * B2-1: how a caller that is ALREADY inside a transaction mints a booking INSIDE it.
 *
 * `createServiceBookingAtomic` opens its own `db.transaction` by default, and a `db.transaction`
 * started from inside another one runs on a SEPARATE POOL CONNECTION: it commits on its own and
 * survives the outer rollback. `acceptQuote` (service-quotes.service.ts) is such a caller, and its
 * own header rule 3 states that the claim, the mint and the booking_id stamp commit together. They
 * did not. A failure after the mint rolled the quote back to `quoted` with the booking already
 * committed and unstamped, and the next accept minted a SECOND booking from the one quote.
 *
 * Both fields are REQUIRED together, which is why this is a single object and not two optional
 * parameters: `tx` without `afterCommit` would leave the post-commit content registration firing
 * inside someone else's open transaction, registering a booking that may still roll back. tsc
 * refuses that shape rather than this file having to state a fallback for it.
 *
 * The same posture `mintCompletionEarningsForBooking`'s `outerTx` already takes in this file.
 */
export interface BookingBirthOuterTransaction {
  /** The caller's open transaction. The insert and the counter run ON it, never beside it. */
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0];
  /** Takes the writer's post-commit effects; the CALLER runs them once its transaction commits. */
  afterCommit: (effect: () => Promise<void>) => void;
}


export interface BookingStatusNotification {
  userId: string;
  type: string;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  dedupeKey: string;
}

/**
 * WHAT A MINT SITE KNOWS THAT THE TRIP ROW DOES NOT (migration 302, ledger
 * `2026-09-15-d22-dates-confirmed`, punchlist D-22).
 *
 * `trips.start_date`/`end_date` are NOT NULL, so every caller of `createTrip` supplies a window —
 * but only the caller knows whether the TRAVELER chose it or whether it was filled in to satisfy
 * the column (a clone's placeholder, an authoring build's synthetic anchor, a cart line with no
 * date of its own). `datesChosenByTraveler` is that one fact, stated at the mint site.
 *
 * IT IS OPT-IN, AND THE DEFAULT IS THE SAFE FAILURE MODE (§13). Omitting it makes **no claim** —
 * `dates_confirmed_at` stays NULL and every reader renders the window as a placeholder. A mint
 * added tomorrow by someone who never read this ruling therefore under-claims rather than
 * certifying a guess as the traveler's answer; the reverse default would make forgetting a lie.
 *
 * It is deliberately NOT part of `InsertTrip`: the column is `.omit()`ed from `insertTripSchema`
 * (§19), so no request body can reach it, and a server caller states it here instead.
 */
export interface TripMintOptions {
  datesChosenByTraveler?: boolean;
}

import type { FormStatusWriteResult } from "./utils/form-status-transition";
import { listingLocationMatches } from "./utils/location-filter-sql";

export interface IStorage {
  // Trips
  getTrips(userId?: string, status?: string): Promise<TripListItem[]>;

  getTrip(id: string): Promise<Trip | undefined>;

  createTrip(trip: InsertTrip & { userId: string }, options?: TripMintOptions): Promise<Trip>;

  updateTrip(id: string, trip: Partial<InsertTrip>): Promise<Trip | undefined>;

  deleteTrip(id: string): Promise<void>;

  // Itineraries

  createGeneratedItinerary(itinerary: InsertGeneratedItinerary): Promise<GeneratedItinerary>;

  getGeneratedItineraryByTripId(tripId: string): Promise<GeneratedItinerary | undefined>;

  // Tourist Places

  searchTouristPlaces(query: string): Promise<TouristPlaceResult[]>;

  // Users

  getUser(userId: string): Promise<User | undefined>;

  // Security & Audit Logging

  logAccess(log: {
    actorId: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId?: string;
    targetUserId?: string;
    metadata?: any;
    ipAddress?: string;
    userAgent?: string;

  }): Promise<void>;

  // Chats

  getChats(userId: string): Promise<UserAndExpertChat[]>;

  createChat(chat: any): Promise<UserAndExpertChat>;

  // Help Guide Trips

  getHelpGuideTrips(): Promise<HelpGuideTrip[]>;

  getHelpGuideTrip(id: string): Promise<HelpGuideTrip | undefined>;

  // Vendors

  // Ledger `2026-09-05-vendors-read-scope`: TWO readers, because one reader that joins `users`
  // by default is one leak away from every caller. `getVendorsForDirectory` does not join at all;
  // `getVendorsWithCreator` carries the creator's email and is named so a caller cannot reach it
  // by accident. The old `getVendors` name is retired so no existing call site keeps the join
  // silently.
  getVendorsForDirectory(category?: string, city?: string, createdById?: string): Promise<Vendor[]>;
  getVendorsWithCreator(category?: string, city?: string, createdById?: string): Promise<VendorWithCreator[]>;

  getVendor(id: string): Promise<Vendor | undefined>;

  createVendor(vendor: InsertVendor & { createdById: string }): Promise<Vendor>;

  // Local Expert Forms

  getLocalExpertForm(userId: string): Promise<LocalExpertForm | undefined>;

  getLocalExpertForms(status?: string): Promise<LocalExpertForm[]>;

  createLocalExpertForm(form: InsertLocalExpertForm & { userId: string }): Promise<LocalExpertForm>;

  updateLocalExpertForm(id: string, form: Partial<InsertLocalExpertForm> & { status?: string; rejectionMessage?: string | null }): Promise<LocalExpertForm | undefined>;

  updateLocalExpertFormStatus(id: string, status: string, rejectionMessage?: string): Promise<(LocalExpertForm & FormStatusWriteResult) | undefined>;

  updateLocalExpertFormRejectionMessage(id: string, rejectionMessage: string): Promise<LocalExpertForm | undefined>;

  updateLocalExpertFormKnowledgeScore(id: string, knowledgeScore: unknown): Promise<void>;

  updateLocalExpertFormNotesStyle(userId: string, notesStyle: string): Promise<void>;

  updateLocalExpertFormNeighborhoods(userId: string, neighborhoods: string[], localityProof: string): Promise<void>;

  updateLocalExpertFormProfileFields(userId: string, fields: Partial<Pick<InsertLocalExpertForm, "displayName" | "headline" | "city" | "country" | "languages" | "bio" | "firstName" | "lastName">>): Promise<void>;

  updateLocalExpertFormType(userId: string, expertType: string, audit?: { actorId: string; actorRole: string; oldRole: string | null; reason: string }): Promise<void>;

  // Provider Verification (publish-gate Step 1)

  updateProviderVerification(userId: string, updates: { providerVerificationStatus?: string; backgroundCheckConfirmed?: boolean }): Promise<void>;

  // Service Provider Forms

  getServiceProviderForm(userId: string): Promise<ServiceProviderForm | undefined>;

  getServiceProviderForms(status?: string): Promise<ServiceProviderForm[]>;

  createServiceProviderForm(form: InsertServiceProviderForm & { userId: string }): Promise<ServiceProviderForm>;

  updateServiceProviderFormStatus(id: string, status: string, rejectionMessage?: string): Promise<(ServiceProviderForm & FormStatusWriteResult) | undefined>;

  updateServiceProviderFormRejectionMessage(id: string, rejectionMessage: string): Promise<ServiceProviderForm | undefined>;
  // Ruling 85: owner-gated (by userId, never a body id) set/update/clear of the account-level
  // office location. The value is a pre-validated {address,lat,lng} or null-to-clear.

  updateServiceProviderFormOfficeLocation(userId: string, officeLocation: { address: string | null; lat: number; lng: number } | null): Promise<ServiceProviderForm | undefined>;

  // Provider Services

  getProviderServices(userId: string, filters?: { destination?: string; category?: string; activeOnly?: boolean }): Promise<ProviderService[]>;

  getAllProviderServices(): Promise<ProviderService[]>;

  getServiceRoutePoints(serviceId: string): Promise<ServiceRoutePoint[]>;

  getRoutePointsByServiceIds(serviceIds: string[]): Promise<ServiceRoutePoint[]>;

  replaceServiceRoutePoints(serviceId: string, stops: Array<{ name: string; latitude: number | null; longitude: number | null }>): Promise<ServiceRoutePoint[]>;

  getServicePickupRoutePoints(serviceId: string): Promise<ServicePickupRoutePoint[]>;

  replaceServicePickupRoutePoints(serviceId: string, stops: Array<{ name: string; latitude: number | null; longitude: number | null }>): Promise<ServicePickupRoutePoint[]>;

  getServiceSurchargeTiers(serviceId: string): Promise<ServiceSurchargeTier[]>;

  getSurchargeTiersByServiceIds(serviceIds: string[]): Promise<ServiceSurchargeTier[]>;

  replaceServiceSurchargeTiers(serviceId: string, tiers: Array<{ radiusKm: number; fee: number }>): Promise<ServiceSurchargeTier[]>;
  // S7 availability model (DECISIONS.md ledger 102) — replace-list write rails, patterns.md
  // route-points precedent (delete+insert under a parent-row lock).

  getServiceAvailabilityPatterns(serviceId: string): Promise<ServiceAvailabilityPattern[]>;

  replaceServiceAvailabilityPatterns(serviceId: string, patterns: Array<{ dayOfWeek: number; startTime: string; endTime: string; capacity: number }>): Promise<ServiceAvailabilityPattern[]>;

  getServiceDateRanges(serviceId: string): Promise<ServiceDateRange[]>;

  replaceServiceDateRanges(serviceId: string, ranges: Array<{ startDate: string; endDate: string; nightlyPrice: number | null; capacity: number }>): Promise<ServiceDateRange[]>;

  getServiceAvailabilityBlackouts(serviceId: string): Promise<ServiceAvailabilityBlackout[]>;

  replaceServiceAvailabilityBlackouts(serviceId: string, blackouts: Array<{ startDate: string; endDate: string; reason: string | null }>): Promise<ServiceAvailabilityBlackout[]>;

  getServiceAttestations(serviceId: string): Promise<ServiceAttestation[]>;

  affirmServiceAttestations(serviceId: string, keys: string[], affirmedBy: string): Promise<ServiceAttestation[]>;

  // Ruling 60 Phase B — provider CONTENT translation (service_translations).

  getServiceTranslation(serviceId: string, locale: string): Promise<ServiceTranslation | undefined>;

  getServiceTranslations(serviceId: string): Promise<ServiceTranslation[]>;

  upsertServiceTranslation(input: {
    serviceId: string;
    locale: string;
    content: { serviceName: string | null; shortDescription: string | null; description: string | null; meetingPoint: string | null };
    status: "draft" | "approved";
    source: "human" | "ai_draft";
    updatedBy: string;

  }): Promise<ServiceTranslation>;

  approveServiceTranslation(serviceId: string, locale: string, updatedBy: string): Promise<ServiceTranslation | undefined>;

  createProviderService(service: InsertProviderService & { userId: string }): Promise<ProviderService>;

  updateProviderService(id: string, updates: Partial<InsertProviderService>): Promise<ProviderService | undefined>;
  // Ruling 112 Q8 (CLAUDE.md §23): the edit-split rail's three writers/readers. stage merges an
  // identity-field patch into pending_changes; apply/discard are atomic conditionals on
  // edit_review_status='pending' so a double admin click is one effect.

  stagePendingChanges(serviceId: string, patch: Record<string, unknown>): Promise<ProviderService | undefined>;

  applyPendingChanges(serviceId: string, adminId: string): Promise<ProviderService | undefined>;

  discardPendingChanges(serviceId: string): Promise<ProviderService | undefined>;

  getEditReviewServiceListings(): Promise<(ProviderServiceListing & { editReview: true; pendingChanges: Record<string, unknown> })[]>;

  deleteProviderService(id: string): Promise<void>;

  upsertProviderNeighborhoodCoverage(providerId: string, categoryKey: string, neighborhoodSlugs: string[]): Promise<void>;

  // Category Field Schema

  getCategoryFieldSchema(categoryKey: string): Promise<any[]>;

  // Service Categories (Enhanced for Admin Management)

  getServiceCategories(type?: string): Promise<ServiceCategory[]>;

  getServiceCategoryById(id: string): Promise<ServiceCategory | undefined>;

  getServiceCategoryBySlug(slug: string): Promise<ServiceCategory | undefined>;

  createServiceCategory(category: InsertServiceCategory): Promise<ServiceCategory>;

  updateServiceCategory(id: string, updates: Partial<InsertServiceCategory>): Promise<ServiceCategory | undefined>;

  deleteServiceCategory(id: string): Promise<void>;

  getServiceSubcategories(categoryId: string): Promise<ServiceSubcategory[]>;

  getAllServiceSubcategories(): Promise<ServiceSubcategory[]>;

  createServiceSubcategory(subcategory: InsertServiceSubcategory): Promise<ServiceSubcategory>;

  updateServiceSubcategory(id: string, updates: Partial<InsertServiceSubcategory>): Promise<ServiceSubcategory | undefined>;

  deleteServiceSubcategory(id: string): Promise<void>;

  // FAQs

  getFAQs(category?: string): Promise<FAQ[]>;

  createFAQ(faq: InsertFAQ): Promise<FAQ>;

  updateFAQ(id: string, updates: Partial<InsertFAQ>): Promise<FAQ | undefined>;

  deleteFAQ(id: string): Promise<void>;

  // Wallets

  getWallet(userId: string): Promise<Wallet | undefined>;

  getOrCreateWallet(userId: string): Promise<Wallet>;

  addCredits(userId: string, amount: number, description: string, referenceId?: string): Promise<CreditTransaction>;

  deductCredits(userId: string, amount: number, description: string, referenceId?: string): Promise<CreditTransaction | null>;

  getCreditTransactions(walletId: string): Promise<CreditTransaction[]>;

  // Service Templates

  getServiceTemplates(categoryId?: string): Promise<ServiceTemplate[]>;

  getServiceTemplate(id: string): Promise<ServiceTemplate | undefined>;

  createServiceTemplate(template: InsertServiceTemplate): Promise<ServiceTemplate>;

  updateServiceTemplate(id: string, updates: Partial<InsertServiceTemplate>): Promise<ServiceTemplate | undefined>;

  deleteServiceTemplate(id: string): Promise<void>;

  // Enhanced Provider Services (for Expert Services Menu)

  getProviderServiceById(id: string): Promise<ProviderService | undefined>;
  // Raw read — serviceImage is NOT normalized; use ONLY inside upload/proxy routes that need the opaque `covers:` key.
  getProviderServiceByIdRaw(id: string): Promise<ProviderService | undefined>;

  getProviderServicesByStatus(userId: string, status?: string): Promise<ProviderService[]>;

  getAllActiveServices(categoryId?: string, location?: string, serviceType?: string): Promise<ProviderService[]>;

  toggleServiceStatus(id: string, status: string): Promise<ProviderService | undefined>;

  duplicateService(id: string, userId: string): Promise<ProviderService | undefined>;

  incrementServiceBookings(id: string, amount: number): Promise<void>;

  // Service Bookings

  getServiceBookings(filters: { providerId?: string; travelerId?: string; status?: string }): Promise<ServiceBooking[]>;

  getServiceBooking(id: string): Promise<ServiceBooking | undefined>;

  createServiceBooking(booking: InsertServiceBooking): Promise<ServiceBooking>;

  /**
   * Atomically insert a booking row AND increment the service's bookings_count in a single
   * DB transaction.  If either step fails the whole transaction rolls back — no phantom booking
   * row is ever left committed without a matching 201 response.  Use this instead of calling
   * createServiceBooking + incrementServiceBookings separately from a route handler.
   *
   * B2-1: a caller already inside a transaction passes `outer` so the insert and the counter run
   * ON that transaction instead of on a second connection that commits independently of it.
   */
  createServiceBookingAtomic(booking: InsertServiceBooking, outer?: BookingBirthOuterTransaction): Promise<ServiceBooking>;

  updateServiceBookingStatus(id: string, status: string, reason?: string, expectedFromStatuses?: readonly string[], notify?: BookingStatusNotification | BookingStatusNotification[], payoutSnapshot?: Record<string, unknown> | null, inTransaction?: BookingStatusInTransaction): Promise<ServiceBooking | undefined>;

  mintCompletionEarningsForBooking(booking: ServiceBooking, outerTx?: unknown): Promise<boolean>;

  updateServiceBookingMetadata(id: string, metadata: Record<string, any>): Promise<ServiceBooking | undefined>;

  // Service Reviews

  getServiceReviews(serviceId: string): Promise<ServiceReview[]>;

  getServiceReview(id: string): Promise<ServiceReview | undefined>;

  getReviewsByBookingId(bookingId: string): Promise<ServiceReview[]>;

  createServiceReview(review: InsertServiceReview): Promise<ServiceReview>;

  addReviewResponse(id: string, responseText: string): Promise<ServiceReview | undefined>;

  // Unified Discovery

  unifiedSearch(filters: {
    query?: string;
    categoryId?: string;
    location?: string;
    minPrice?: number;
    maxPrice?: number;
    minRating?: number;
    sortBy?: "rating" | "price_low" | "price_high" | "reviews";
    limit?: number;
    offset?: number;
    themeIds?: string[];
    serviceType?: string;
  }): Promise<{ services: (ProviderService & { providerFirstName?: string | null; providerLastName?: string | null; providerImageUrl?: string | null; providerRating?: string | null; providerBusinessName?: string | null; providerHandle?: string | null; themeSlug: string | null; themeLabel: string | null })[]; total: number; suggestion: string | null }>;

  // Cart

  getCartItems(userId: string, experienceSlug?: string): Promise<any[]>;

  getGuestCartItems(guestSessionId: string, experienceSlug?: string): Promise<any[]>;

  getCartItemById(id: string): Promise<any | undefined>;

  addToCart(userId: string | null, item: { serviceId?: string; customVenueId?: string; contentType?: string; contentId?: string; contentMeta?: Record<string, any>; quantity?: number; tripId?: string; scheduledDate?: Date; notes?: string; experienceSlug?: string; guestSessionId?: string }): Promise<any>;

  updateCartItem(id: string, updates: { quantity?: number; scheduledDate?: Date; notes?: string; pickupLocation?: unknown; partySize?: number | null }): Promise<any | undefined>;

  removeFromCart(id: string): Promise<void>;

  clearCart(userId: string, experienceSlug?: string): Promise<void>;
  clearCheckedOutCartLines(userId: string): Promise<void>;

  migrateGuestCart(guestSessionId: string, userId: string): Promise<{ migrated: number; deduplicated: number }>;

  // Contracts

  getContract(id: string): Promise<any | undefined>;
  // travelerId/earnerId REQUIRED (migration 157) — see the implementation note.

  createContract(contract: { title: string; tripTo: string; description: string; amount: string; attachment?: string; travelerId: string; earnerId: string | null }): Promise<any>;

  updateContractStatus(id: string, status: string, paymentUrl?: string): Promise<any | undefined>;

  // Notifications

  getNotifications(userId: string, unreadOnly?: boolean): Promise<Notification[]>;

  getUnreadCount(userId: string): Promise<number>;

  createNotification(notification: InsertNotification): Promise<Notification>;
  /**
   * At-most-once notification writer (the `insertExpertEarningOnce` / `insertPlatformRevenueOnce`
   * naming precedent, one table over). `dedupeKey` is REQUIRED and the write is
   * `ON CONFLICT DO NOTHING` against migration 209's partial UNIQUE index on
   * `notifications.dedupe_key`, so a retried or duplicated call for the SAME event inserts zero
   * extra rows and truthfully reports `{ inserted: false }`. Callers use that answer as the
   * exactly-once gate for any NON-idempotent sibling effect (e.g. an email).
   */
  createNotificationOnce(
    notification: InsertNotification & { dedupeKey: string },
  ): Promise<{ inserted: boolean }>;

  /**
   * Stamp `ready_made_purchases.notified_at` — the durable record that the buyer's delivery
   * announcement exists (migration 297, punchlist D-18; ledger `2026-09-15-d18-announced-marker`).
   *
   * §15 shape: the ATOMIC CONDITIONAL (`WHERE id = ? AND notified_at IS NULL`) is the guard, never
   * a check-then-update, so the first stamp wins and every later one is a truthful no-op reporting
   * `{ stamped: false }`. The purchase's own `paid → cloned` claim already makes the send
   * once-only; this keeps the MARKER once-only too, so a recovery pass racing a live fulfilment
   * cannot move a timestamp somebody already wrote.
   *
   * ONE CALLER BY RULING (§18 rule 1): `notifyBuyerOfReadyMadeDelivery`, the one shared sender.
   * §17's drift job must NOT call this — a detector that stamps "announced" without sending
   * anything silences the finding it exists to raise.
   */
  markReadyMadePurchaseNotified(purchaseId: string): Promise<{ stamped: boolean }>;

  markAsRead(id: string, userId: string): Promise<Notification | undefined>;

  markAllAsRead(userId: string): Promise<void>;

  deleteNotification(id: string, userId: string): Promise<boolean>;

  // Experience Types

  getExperienceTypes(): Promise<ExperienceType[]>;

  getExperienceType(id: string): Promise<ExperienceType | undefined>;

  getExperienceTypeBySlug(slug: string): Promise<ExperienceType | undefined>;

  getExperienceTemplateSteps(experienceTypeId: string): Promise<ExperienceTemplateStep[]>;
  
  // Experience Template Tabs & Filters

  getExperienceTemplateTabs(experienceTypeId: string): Promise<any[]>;

  getExperienceTemplateFilters(tabId: string): Promise<any[]>;

  getExperienceUniversalFilters(experienceTypeId: string): Promise<any[]>;
  
  // User Experiences

  getUserExperiences(userId: string): Promise<UserExperience[]>;

  getUserExperienceById(experienceId: string): Promise<UserExperience | null>;
  /** Migration 277 / CLAUDE.md entry 29 — the EVENTS inside one plan (`user_experiences.trip_id`). */
  getUserExperiencesByTrip(tripId: string): Promise<UserExperience[]>;

  getUserExperience(id: string): Promise<UserExperience | undefined>;

  createUserExperience(experience: InsertUserExperience & { userId: string }): Promise<UserExperience>;

  updateUserExperience(id: string, updates: Partial<InsertUserExperience>): Promise<UserExperience | undefined>;

  deleteUserExperience(id: string): Promise<void>;
  
  // User Experience Items

  getUserExperienceItems(userExperienceId: string): Promise<UserExperienceItem[]>;

  addUserExperienceItem(item: InsertUserExperienceItem): Promise<UserExperienceItem>;

  /** Ownership-scoped: `userId` is the ACTING user (from the session, never the body — §14).
   *  An item's owner lives on its parent `user_experiences.user_id`; a non-owner matches zero rows
   *  and gets `undefined`. */
  updateUserExperienceItem(id: string, userId: string, updates: Partial<InsertUserExperienceItem>): Promise<UserExperienceItem | undefined>;

  /** Ownership-scoped (see above). Returns false when nothing matched, so the route can 404. */
  removeUserExperienceItem(id: string, userId: string): Promise<boolean>;

  // Expert Experience Types

  getExpertExperienceTypes(expertId: string): Promise<ExpertExperienceType[]>;

  getExpertsByExperienceType(experienceTypeId: string): Promise<any[]>;

  addExpertExperienceType(data: InsertExpertExperienceType): Promise<ExpertExperienceType>;

  removeExpertExperienceType(id: string): Promise<void>;

  // Expert Service Categories & Offerings

  getExpertServiceCategories(): Promise<any[]>;

  getExpertServiceOfferings(categoryId?: string): Promise<any[]>;

  getActiveExpertOfferingTypes(): Promise<any[]>;

  getExpertSelectedServices(expertId: string): Promise<any[]>;

  getApprovedServicesForExpert(expertId: string): Promise<any[]>;

  addExpertSelectedService(expertId: string, serviceOfferingId: string, customPrice?: string): Promise<any>;

  removeExpertSelectedService(expertId: string, serviceOfferingId: string): Promise<void>;
  
  // Expert Specializations

  getExpertSpecializations(expertId: string): Promise<any[]>;

  addExpertSpecialization(expertId: string, specialization: string): Promise<any>;

  removeExpertSpecialization(expertId: string, specialization: string): Promise<void>;
  
  // Get experts with full profile (experience types, services, specializations)

  getExpertsWithProfiles(experienceTypeId?: string): Promise<any[]>;

  // Expert Custom Services

  getProviderServiceListings(expertId: string): Promise<ProviderServiceListing[]>;

  getProviderServiceListingById(id: string): Promise<ProviderServiceListing | undefined>;

  getProviderServiceListingsByStatus(status: string): Promise<ProviderServiceListing[]>;

  createProviderServiceListing(expertId: string, service: InsertProviderServiceListing): Promise<ProviderServiceListing>;

  updateProviderServiceListing(id: string, updates: Partial<InsertProviderServiceListing>): Promise<ProviderServiceListing | undefined>;

  submitProviderServiceListing(id: string): Promise<ProviderServiceListing | undefined>;

  approveProviderServiceListing(id: string, reviewedBy: string, goLive: boolean): Promise<ProviderServiceListing | undefined>;

  rejectProviderServiceListing(id: string, reviewedBy: string, reason: string): Promise<ProviderServiceListing | undefined>;

  deleteProviderServiceListing(id: string): Promise<void>;

  getApprovedProviderServiceListingsForExperts(expertIds: string[]): Promise<ProviderServiceListing[]>;

  // Custom Venues

  // userId is REQUIRED, not an optional filter (ledger `2026-09-05-custom-venues-owner-scope`).
  getCustomVenues(userId: string, tripId?: string, experienceType?: string): Promise<CustomVenue[]>;

  getCustomVenue(id: string): Promise<CustomVenue | undefined>;

  // The owner is stamped by the caller from the SESSION and is deliberately NOT part of
  // InsertCustomVenue any more — the body schema is a pick-based allowlist that cannot carry it
  // (§19). Requiring it here means a caller physically cannot forget it.
  createCustomVenue(venue: InsertCustomVenue & { userId: string }): Promise<CustomVenue>;

  updateCustomVenue(id: string, venue: Partial<InsertCustomVenue>): Promise<CustomVenue | undefined>;

  deleteCustomVenue(id: string): Promise<void>;

  // Vendor Availability Slots

  getVendorAvailabilitySlots(serviceId: string, date?: string): Promise<VendorAvailabilitySlot[]>;

  getVendorAvailabilitySlotsInRange(serviceId: string, startDate: string, endDate: string): Promise<VendorAvailabilitySlot[]>;

  getProviderAvailabilitySlots(providerId: string): Promise<VendorAvailabilitySlot[]>;

  getVendorAvailabilitySlot(id: string): Promise<VendorAvailabilitySlot | undefined>;

  createVendorAvailabilitySlot(slot: InsertVendorAvailabilitySlot): Promise<VendorAvailabilitySlot>;

  updateVendorAvailabilitySlot(id: string, updates: Partial<InsertVendorAvailabilitySlot>): Promise<VendorAvailabilitySlot | undefined>;

  deleteVendorAvailabilitySlot(id: string): Promise<void>;

  // V-26: `units` is the number of units of capacity this one line takes — NOT a party size and
  // not a night count. See the implementation for the refusal rule on a non-positive/non-integer.
  bookSlot(id: string, units: number): Promise<VendorAvailabilitySlot | undefined>;
  // C3: compensation release for a claimed slot (failed multi-item claim / future refund path).

  releaseSlot(id: string, units: number): Promise<void>;

  // Coordination States

  getCoordinationStates(userId: string): Promise<CoordinationState[]>;

  getCoordinationState(id: string): Promise<CoordinationState | undefined>;

  getCoordinationStatesByTripId(tripId: string): Promise<CoordinationState[]>;

  getActiveCoordinationState(userId: string, experienceType: string): Promise<CoordinationState | undefined>;

  createCoordinationState(state: InsertCoordinationState): Promise<CoordinationState>;

  updateCoordinationState(id: string, updates: Partial<InsertCoordinationState>): Promise<CoordinationState | undefined>;

  /** `expectedFromStatuses` is the §18b atomic conditional — SAME shape and SAME 4th position as
   *  `updateServiceBookingStatus`, delegated rather than re-invented (§18 rule 1). */
  updateCoordinationStatus(id: string, status: string, historyEntry?: any, expectedFromStatuses?: readonly string[]): Promise<CoordinationState | undefined>;

  deleteCoordinationState(id: string): Promise<void>;

  // Coordination Bookings

  getCoordinationBookings(coordinationId: string): Promise<CoordinationBooking[]>;

  getCoordinationBooking(id: string): Promise<CoordinationBooking | undefined>;

  createCoordinationBooking(booking: InsertCoordinationBooking): Promise<CoordinationBooking>;

  updateCoordinationBooking(id: string, updates: Partial<InsertCoordinationBooking>): Promise<CoordinationBooking | undefined>;

  confirmCoordinationBooking(id: string, bookingReference: string, confirmationDetails?: any): Promise<CoordinationBooking | undefined>;

  deleteCoordinationBooking(id: string): Promise<void>;

  // Expert Workspace

  isExpertAssignedToTrip(tripId: string, expertId: string): Promise<boolean>;

  isExpertAssignedToTripForWrite(tripId: string, expertId: string): Promise<boolean>;

  // Destination Calendar Events

  getDestinationEvents(country: string, city?: string, status?: string): Promise<DestinationEvent[]>;

  getApprovedDestinationEvents(country: string, city?: string): Promise<DestinationEvent[]>;

  getDestinationEventById(id: string): Promise<DestinationEvent | undefined>;

  getContributorDestinationEvents(contributorId: string): Promise<DestinationEvent[]>;

  getPendingDestinationEvents(): Promise<DestinationEvent[]>;

  createDestinationEvent(event: InsertDestinationEvent): Promise<DestinationEvent>;

  updateDestinationEvent(id: string, updates: Partial<InsertDestinationEvent>): Promise<DestinationEvent | undefined>;

  submitDestinationEvent(id: string): Promise<DestinationEvent | undefined>;

  approveDestinationEvent(id: string, reviewedBy: string): Promise<DestinationEvent | undefined>;

  rejectDestinationEvent(id: string, reviewedBy: string, reason: string): Promise<DestinationEvent | undefined>;

  deleteDestinationEvent(id: string): Promise<void>;
  
  // Destination Seasons

  getDestinationSeasons(country: string, city?: string): Promise<DestinationSeason[]>;

  createDestinationSeason(season: InsertDestinationSeason): Promise<DestinationSeason>;

  updateDestinationSeason(id: string, updates: Partial<InsertDestinationSeason>): Promise<DestinationSeason | undefined>;

  deleteDestinationSeason(id: string): Promise<void>;
  
  // Get unique countries with calendar data

  getCalendarCountries(): Promise<string[]>;

  // FX rates (migration 217) — DB-backed fallback for /api/exchange-rates.

  getLatestFxRates(): Promise<{ rates: Record<string, number>; updatedAt: Date | null } | null>;

  upsertFxRates(rates: Record<string, number>): Promise<number>;

  // Geocode fallbacks (migration 217) — admin-curated city-centre coordinates,
  // consulted only when the live geocode misses. Null when the city is unknown.

  getGeocodeFallback(cityName: string): Promise<{ lat: number; lng: number; formattedAddress: string } | null>;

  // Location Cache

  searchLocationCache(keyword: string, locationType?: string): Promise<LocationCache[]>;

  upsertLocationCache(location: InsertLocationCache): Promise<LocationCache>;

  getLocationByIataCode(iataCode: string, locationType?: string): Promise<LocationCache | undefined>;

  // Expert Templates

  getExpertTemplates(filters?: { expertId?: string; isPublished?: boolean; category?: string; destination?: string }): Promise<ExpertTemplate[]>;

  getExpertTemplate(id: string): Promise<ExpertTemplate | undefined>;

  createExpertTemplate(template: InsertExpertTemplate): Promise<ExpertTemplate>;

  updateExpertTemplate(id: string, updates: Partial<InsertExpertTemplate>): Promise<ExpertTemplate | undefined>;

  deleteExpertTemplate(id: string): Promise<void>;

  getSubmittedExpertTemplates(): Promise<ExpertTemplate[]>;

  submitExpertTemplate(id: string): Promise<ExpertTemplate | undefined>;

  approveExpertTemplate(id: string, reviewedBy: string): Promise<ExpertTemplate | undefined>;

  rejectExpertTemplate(id: string, reviewedBy: string, reason: string): Promise<ExpertTemplate | undefined>;

  incrementTemplateView(id: string): Promise<void>;
  
  // Template Purchases

  getTemplatePurchases(filters?: { buyerId?: string; expertId?: string }): Promise<TemplatePurchase[]>;

  getTemplatePurchase(id: string): Promise<TemplatePurchase | undefined>;

  createTemplatePurchase(purchase: InsertTemplatePurchase): Promise<TemplatePurchase>;

  hasUserPurchasedTemplate(userId: string, templateId: string): Promise<boolean>;
  
  // Template Reviews

  getTemplateReviews(templateId: string): Promise<TemplateReview[]>;

  createTemplateReview(review: InsertTemplateReview): Promise<TemplateReview>;
  
  // Expert Earnings

  getExpertEarnings(expertId: string): Promise<ExpertEarning[]>;

  getExpertEarningsSummary(expertId: string): Promise<{ total: number; pending: number; available: number; paidOut: number }>;

  createExpertEarning(earning: InsertExpertEarning): Promise<ExpertEarning>;

  insertExpertEarningOnce(earning: InsertExpertEarning): Promise<{ row: ExpertEarning; inserted: boolean }>;

  // Expert Payouts

  getExpertPayouts(expertId: string): Promise<ExpertPayout[]>;

  createExpertPayout(payout: InsertExpertPayout): Promise<ExpertPayout>;
  
  // Revenue Splits

  getRevenueSplits(): Promise<RevenueSplit[]>;

  getRevenueSplit(type: string): Promise<RevenueSplit | undefined>;
  
  // Expert Tips

  getExpertTips(expertId: string): Promise<ExpertTip[]>;

  createExpertTip(tip: InsertExpertTip): Promise<ExpertTip>;

  getTipsForExpert(expertId: string): Promise<{ tips: ExpertTip[]; totalAmount: number }>;
  
  // Expert Referrals

  getExpertReferrals(referrerId: string): Promise<ExpertReferral[]>;

  createExpertReferral(referral: InsertExpertReferral): Promise<ExpertReferral>;

  getReferralByCode(code: string): Promise<ExpertReferral | undefined>;

  updateReferralStatus(id: string, status: string, qualifiedAt?: Date): Promise<void>;
  
  // Affiliate Earnings

  getAffiliateEarnings(expertId: string): Promise<AffiliateEarning[]>;

  createAffiliateEarning(earning: InsertAffiliateEarning): Promise<AffiliateEarning>;

  getAffiliateEarningsSummary(expertId: string): Promise<{ total: number; pending: number; confirmed: number; paid: number }>;
  
  // Provider Earnings

  getProviderEarnings(providerId: string): Promise<ProviderEarning[]>;

  getProviderEarningsSummary(providerId: string): Promise<{ total: number; pending: number; available: number; paidOut: number }>;

  createProviderEarning(earning: InsertProviderEarning): Promise<ProviderEarning>;

  releaseMaturedEarnings(now?: Date): Promise<{ expert: number; provider: number }>;

  releaseEarningsForBooking(bookingId: string, now?: Date): Promise<number>;

  setBookingEarningsDispute(bookingId: string, open: boolean, now?: Date): Promise<number>;

  reverseEarningsForBooking(bookingId: string, now?: Date): Promise<{ reversed: number; skippedPaidOut: number }>;

  reversePlatformRevenueForBooking(bookingId: string, now?: Date, fraction?: number): Promise<number>;

  // Provider Payouts

  getProviderPayouts(providerId: string): Promise<ProviderPayout[]>;

  createProviderPayout(payout: InsertProviderPayout): Promise<ProviderPayout>;

  // Admin Payouts

  getAllExpertPayouts(status?: string): Promise<(ExpertPayout & { requesterName?: string; requesterEmail?: string })[]>;

  getAllProviderPayouts(status?: string): Promise<(ProviderPayout & { requesterName?: string; requesterEmail?: string })[]>;

  updateExpertPayoutStatus(id: string, status: string, notes?: string, transactionId?: string, options?: PayoutStatusUpdateOptions): Promise<ExpertPayout>;

  updateProviderPayoutStatus(id: string, status: string, notes?: string, payoutReference?: string, options?: PayoutStatusUpdateOptions): Promise<ProviderPayout>;

  claimExpertPayoutForProcessing(id: string): Promise<PayoutClaimResult<ExpertPayout>>;

  claimProviderPayoutForProcessing(id: string): Promise<PayoutClaimResult<ProviderPayout>>;

  claimExpertPayoutForStripeTransfer(id: string, recipientId: string): Promise<PayoutClaimResult<ExpertPayout>>;

  claimProviderPayoutForStripeTransfer(id: string, recipientId: string): Promise<PayoutClaimResult<ProviderPayout>>;

  recheckStripeTransferBeforeSend(
    id: string,
    earnerType: 'expert' | 'provider',
    recipientId: string,
  ): Promise<StripeTransferSendGate>;

  markEarningsPaidOutForPayout(
    earnerType: 'expert' | 'provider',
    earnerId: string,
    payoutId: string,
    amountDollars: number,

  ): Promise<{ flippedCount: number; flippedAmount: number; shortfall: number }>;

  // Stripe Connect

  updateUserStripeAccount(userId: string, stripeAccountId: string, status: string): Promise<void>;

  getUserStripeAccount(userId: string): Promise<{ stripeAccountId: string | null; stripeAccountStatus: string | null; canReceivePayments: boolean | null }>;

  // Platform Revenue

  hasPlatformRevenueForSource(sourceId: string): Promise<boolean>;

  recordPlatformRevenue(revenue: InsertPlatformRevenue): Promise<PlatformRevenue>;

  /** Idempotent insert: resolves to { row, inserted: true } on success, { row, inserted: false }
   *  when the DB unique constraint (migration 244 — paymentIntentId, or migration 203 —
   *  booking_commission mint) detected a duplicate and silently skipped the insert.
   *  Callers MUST skip dependent side-effects (earnings mints) when inserted === false. */
  insertPlatformRevenueOnce(revenue: InsertPlatformRevenue): Promise<{ row: PlatformRevenue; inserted: boolean }>;

  getPlatformRevenue(filters?: { startDate?: Date; endDate?: Date; sourceType?: string; status?: string }): Promise<PlatformRevenue[]>;

  getPlatformRevenueSummary(startDate?: Date, endDate?: Date): Promise<{
    totalGross: number;
    totalPlatformFee: number;
    totalNet: number;
    totalExpertEarnings: number;
    totalProviderEarnings: number;
    bySource: Record<string, number>;
    totalReversedGross: number;
    totalReversedFee: number;
    reversedBySource: Record<string, number>;

  }>;
  
  // Daily Revenue Summary

  getDailyRevenueSummary(date: string): Promise<DailyRevenueSummary | undefined>;

  updateDailyRevenueSummary(date: string, updates: Partial<InsertDailyRevenueSummary>): Promise<DailyRevenueSummary>;

  // Logistics - Temporal Anchors

  getTemporalAnchors(tripId: string): Promise<TemporalAnchor[]>;

  getTemporalAnchorById(id: string): Promise<TemporalAnchor | undefined>;

  createTemporalAnchor(anchor: InsertTemporalAnchor): Promise<TemporalAnchor>;

  updateTemporalAnchor(id: string, updates: Partial<InsertTemporalAnchor>): Promise<TemporalAnchor | undefined>;

  deleteTemporalAnchor(id: string): Promise<void>;

  // Logistics - Day Boundaries

  getDayBoundaries(tripId: string): Promise<DayBoundary[]>;

  createDayBoundary(boundary: InsertDayBoundary): Promise<DayBoundary>;

  // Logistics - Energy Tracking

  getEnergyTracking(tripId: string): Promise<EnergyTracking[]>;

  saveEnergyTracking(entry: InsertEnergyTracking): Promise<EnergyTracking>;

  // Provider Settings

  getProviderSettings(userId: string): Promise<any>;

  upsertProviderSettings(userId: string, settings: Partial<any>): Promise<any>;

  // Itinerary Items CRUD

  getItineraryItems(tripId: string): Promise<any[]>;

  createItineraryItem(item: any, opts?: { fromLocalInput?: boolean; coordSource?: GoogleCoordSource; contentLink?: { contentType: string; contentId: string } }): Promise<any>;
  createPendingBillboardGemItemIfAbsent(
    item: InsertItineraryItem & { tripId: string },
    gemId: string,
  ): Promise<{ item: ItineraryItem; created: boolean }>;

  updateItineraryItem(id: string, updates: any, opts?: { coordSource?: GoogleCoordSource }): Promise<any>;

  deleteItineraryItem(id: string): Promise<void>;

  // Expert Workspace Status

  getExpertAssignment(assignmentId: string): Promise<any>;

  updateExpertAssignmentWorkspaceStatus(assignmentId: string, workspaceStatus: string, expectedCurrentStatus?: string, actorId?: string): Promise<any>;

  // Expert/Provider Logistics

  getProviderAvailability(providerId: string): Promise<ProviderAvailabilitySchedule[]>;

  getProviderAvailabilityById(id: string): Promise<ProviderAvailabilitySchedule | undefined>;

  setProviderAvailability(schedule: InsertProviderAvailabilitySchedule): Promise<ProviderAvailabilitySchedule>;

  updateProviderAvailabilityRule(id: string, providerId: string, updates: Partial<InsertProviderAvailabilitySchedule>): Promise<ProviderAvailabilitySchedule | undefined>;

  deleteProviderAvailability(id: string): Promise<void>;

  getProviderBlackoutDates(providerId: string): Promise<ProviderBlackoutDate[]>;

  getProviderBlackoutDateById(id: string): Promise<ProviderBlackoutDate | undefined>;

  addProviderBlackoutDate(blackout: InsertProviderBlackoutDate): Promise<ProviderBlackoutDate>;
  // SECURITY (§13 cross-provider IDOR): `providerId` is a REQUIRED owner scope, enforced in
  // the WHERE clause. Returns true iff a row owned by that provider was deleted.

  deleteProviderBlackoutDate(id: string, providerId: string): Promise<boolean>;

  createTripExpertAdvisor(data: { tripId: string; localExpertId: string; message?: string; status?: TripAdvisorRowStatus }): Promise<any>;

  getBookingRequests(providerId: string): Promise<ProviderBookingRequest[]>;

  getBookingRequestsByTrip(tripId: string): Promise<ProviderBookingRequest[]>;

  createBookingRequest(request: InsertProviderBookingRequest): Promise<ProviderBookingRequest>;
  // SECURITY (§13 cross-provider IDOR): `providerId` is a REQUIRED owner scope, enforced in
  // the WHERE clause (mirrors `updateProviderAvailabilityRule`). Undefined when no row owned
  // by that provider matches.

  updateBookingRequest(id: string, providerId: string, updates: Partial<InsertProviderBookingRequest>): Promise<ProviderBookingRequest | undefined>;

  getVendorCoordination(tripId: string): Promise<ExpertVendorCoordination[]>;

  createVendorCoordination(vendor: InsertExpertVendorCoordination): Promise<ExpertVendorCoordination>;

  updateVendorCoordination(id: string, updates: Partial<InsertExpertVendorCoordination>): Promise<ExpertVendorCoordination | undefined>;

  deleteVendorCoordination(id: string): Promise<void>;
  // Grok Analytics

  createExpertMatchAnalytics(data: InsertExpertMatchAnalytics): Promise<ExpertMatchAnalytics>;

  getExpertMatchAnalytics(expertId: string): Promise<ExpertMatchAnalytics[]>;

  getExpertMatchTrends(expertId: string, days?: number): Promise<{ avgScore: number; matchCount: number; selectionRate: number }>;

  createDestinationSearchPattern(data: InsertDestinationSearchPattern): Promise<DestinationSearchPattern>;

  getDestinationSearchTrends(days?: number): Promise<Array<{ destination: string; searchCount: number; conversionRate: number }>>;

  createDestinationMetricsHistory(data: InsertDestinationMetricsHistory): Promise<DestinationMetricsHistory>;

  getDestinationMetricsHistory(destination: string, metricType: string, days?: number): Promise<DestinationMetricsHistory[]>;

  // Market insights (lane B2, ruling 84) — READ-ONLY rollups for the Catalog map overlay.

  getProviderMarketCities(userId: string): Promise<string[]>;

  getMarketNeighborhoods(cities: string[]): Promise<MarketNeighborhoodRow[]>;

  getCoverageTargetsForNeighborhoods(neighborhoodIds: string[]): Promise<MarketCoverageTargetRow[]>;

  getLocatedSupplyForCities(cities: string[]): Promise<MarketSupplyServiceRow[]>;

  getMarketDemandRows(cities: string[], neighborhoodTokens: string[], days: number): Promise<MarketDemandRow[]>;

  // Itinerary Changes (PlanCard change tracking)

  getItineraryChanges(tripId: string, limit?: number): Promise<ItineraryChange[]>;

  createItineraryChange(change: InsertItineraryChange): Promise<ItineraryChange>;

  deleteItineraryChange(id: string): Promise<void>;

  // Affiliate Booking Requests

  createAffiliateBookingRequest(data: InsertAffiliateBookingRequest): Promise<AffiliateBookingRequest>;

  // Ledger `2026-09-18-concierge-handoff`. §15: the statement is the guard —
  // `ON CONFLICT (service_booking_id, itinerary_item_id) DO NOTHING` against the migration-312
  // partial UNIQUE — so a retried hand-off for the same booking and the same plan item inserts
  // nothing a second time. Returns `undefined` when the conflict fired (the row already exists),
  // never throws. Only ever called with BOTH `itineraryItemId` and `serviceBookingId` set — the
  // legacy `createAffiliateBookingRequest` above stays the writer for every row born without them.
  createAffiliateBookingRequestIdempotent(
    data: InsertAffiliateBookingRequest & { itineraryItemId: string; serviceBookingId: string },
  ): Promise<AffiliateBookingRequest | undefined>;

  getAffiliateBookingRequestById(id: string): Promise<AffiliateBookingRequest | undefined>;

  getAffiliateBookingRequestsByUser(userId: string, tripId?: string): Promise<Omit<AffiliateBookingRequest, "affiliateUrl">[]>;

  // §16 (ledger `2026-09-05-affiliate-subid-live`): the agent's list no longer carries the partner
  // URL either. The booking agent opens it through the tracked-open route
  // (GET /api/affiliate-booking-requests/:id/open), which resolves it server-side and 302s — the
  // attributed URL never exists client-side. Same projection the traveler list already had.
  getAffiliateBookingRequestsByExpert(expertId: string, tripId?: string): Promise<Omit<AffiliateBookingRequest, "affiliateUrl">[]>;

  // THE ONE AUTHOR OF `affiliate_booking_requests.expert_id` (ledger
  // `2026-09-08-assignment-is-claimed`, executed by `2026-09-15-booking-agent-claim`). §15: the
  // statement IS the guard — `WHERE id = ? AND expert_id IS NULL` — so two concurrent claims
  // produce exactly ONE winner and the loser matches zero rows and gets `undefined`. A
  // check-then-update would be the bug. The actor is passed in by the route from the SESSION
  // (§14); this writer never sees a request body.
  claimAffiliateBookingRequest(id: string, expertUserId: string): Promise<AffiliateBookingRequest | undefined>;

  // `expertId` is DELIBERATELY ABSENT from this Pick and from confirm's below: the claim rail above
  // is the column's one author, and the PATCH rail no longer carries it (§18 rule 1 — a second
  // assignee author is how one rail starts handing out a row the other rail already gave away).
  // The implementations strip it as well, so an internal `as any` caller cannot reach it either.
  updateAffiliateBookingRequest(id: string, data: Partial<Pick<AffiliateBookingRequest, "status" | "expertNotes" | "confirmationRef" | "price" | "tripId">>): Promise<AffiliateBookingRequest | undefined>;
  // R4/F7 (§15): atomic pending→confirmed claim used by the confirm site so a duplicate/concurrent
  // confirm can't double-insert the affiliate earning it triggers. Returns undefined when the row
  // was already confirmed (lost the race) — caller must treat that as an idempotent no-op.

  recordAffiliateBookingPurchase(id: string, purchaseStatus: HumanPurchaseBookingAgentStatus, data: Partial<Pick<AffiliateBookingRequest, "expertNotes" | "confirmationRef" | "price" | "tripId">>): Promise<AffiliateBookingRequest | undefined>;
  // AI booking copilot verification leg (migration 170). Persists ONLY the verification jsonb
  // snapshot — never touches affiliateUrl or any other column. §16: the snapshot itself must never
  // carry the URL; that's enforced by the caller (booking-verification.service.ts) never putting it
  // in the object it hands here.

  setAffiliateBookingRequestVerification(id: string, verification: Record<string, unknown>): Promise<AffiliateBookingRequest | undefined>;

  // Affiliate Content Registry helpers

  registerAffiliateProduct(product: {
    id: string;
    name: string;
    description?: string | null;
    partnerId: string;
    externalId?: string | null;
    price?: string | null;
    isActive?: boolean | null;
    partnerName?: string;

  }): Promise<string>;

  getAffiliateProviders(): Promise<{ id: string; name: string; isActive: boolean; productCount: number }[]>;

  backfillAffiliateProviderMetadata(): Promise<{ updated: number }>;

  getContentRegistry(filters?: {
    status?: string;
    contentType?: string;
    ownerId?: string;
    flagged?: boolean;
    provider?: string;
    limit?: number;
    offset?: number;

  }): Promise<ContentRegistry[]>;

  // ── Identity verification (webhook callbacks) ─────────────────────────────

  updateFormIdentityVerification(formType: 'expert' | 'provider', userId: string, status: string, verifiedAt?: Date): Promise<void>;

  updateProviderBusinessVerificationByInquiry(inquiryId: string, status: string): Promise<void>;

  hasPaymentIntentRevenue(paymentIntentId: string): Promise<boolean>;

  // ── Booking status queries ─────────────────────────────────────────────────

  getBookingStatusForUser(bookingId: string, userId: string): Promise<{ status: string } | null>;

  getBulkBookingStatuses(bookingIds: string[], userId: string): Promise<Record<string, { status: string; confirmationCode: string | null }>>;

  // ── DMO Workspace ──────────────────────────────────────────────────────────

  getDmoRawContentById(id: string): Promise<any | null>;

  getDmoScrapeJobById(id: string): Promise<any | null>;

  // ── Cross-sell ─────────────────────────────────────────────────────────────

  recordCrossSellEvents(events: any[]): Promise<number>;

  getProviderServiceIdsForUser(userId: string): Promise<string[]>;

  // ── Payments / fee resolution ──────────────────────────────────────────────

  getServiceCategorySlugsByIds(ids: string[]): Promise<{ id: string; slug: string | null }[]>;

  getFeeBandByKey(bandKey: string): Promise<any | null>;
  // === Trip-level mutations ===

  setTripShareToken(tripId: string, token: string): Promise<Trip | undefined>;

  claimTrip(tripId: string, userId: string): Promise<Trip | undefined>;

  getTripEventType(tripId: string): Promise<string | null>;

  getTripExpertNotes(tripId: string): Promise<string>;
  // === Generated itinerary ===

  updateGeneratedItineraryData(id: string, itineraryData: any, status: string): Promise<GeneratedItinerary | undefined>;

  // === Itinerary comparison & variants ===

  getItineraryComparison(id: string): Promise<any | null>;

  getComparisonByTripAndUser(tripId: string, userId: string): Promise<any | null>;

  createItineraryComparison(data: any): Promise<any>;

  getAiVariantByComparison(comparisonId: string): Promise<any | null>;

  createItineraryVariant(data: { comparisonId: string; name: string; source: string; status: string }): Promise<any>;

  getItineraryVariantById(id: string): Promise<any | null>;

  getItineraryVariantItemsByVariantId(variantId: string): Promise<any[]>;

  getComparisonTripId(comparisonId: string): Promise<string | null>;
  // === Cart ===

  replaceUserCartWithVariantItems(userId: string, variantItems: Array<{ providerServiceId: string | null; dayNumber: number | null; timeSlot: string | null }>): Promise<number>;
  // === AI-generated itinerary ===

  // === Shared itinerary & maps export ===

  createSharedItinerary(data: any): Promise<void>;

  getSharedItineraryByToken(token: string): Promise<any | null>;

  getTransportLegsByVariantId(variantId: string): Promise<any[]>;

  getMapsExportCacheByVariantId(variantId: string): Promise<any | null>;

  updateMapsExportCache(variantId: string, updates: { kmlContent?: string; gpxContent?: string }): Promise<void>;
  // === Expert review ===

  updateSharedItineraryExpertReview(id: string, status: string, opts?: { notes?: string; diff?: any }): Promise<void>;

  saveExpertUpdatedItinerary(data: any): Promise<void>;
  // === Trip analytics ===

  upsertTripAnalytics(data: any): Promise<void>;
  // === Itinerary item lookup ===

  getItineraryItemByIdAndTrip(itemId: string, tripId: string): Promise<any | null>;
  // === Expert advisor assignment ===

  getTripExpertAdvisoryAssignment(tripId: string, expertId: string): Promise<any | null>;
  // === Optimization gate ===

  getRecentOptimizationRun(userId: string, cutoffDate: Date): Promise<{ id: string } | null>;

  getComparisonByOptimizationPaymentId(paymentId: string): Promise<{ id: string } | null>;

  sweepStaleGeneratingComparisons(staleBefore: Date): Promise<Array<{ id: string; userId: string }>>;

  getExperienceTypeSlugByExperienceId(experienceId: string): Promise<string | null>;

  getCartItemsWithServices(userId: string): Promise<Array<{ cartItem: any; service: any | null }>>;

  getActiveProviderServices(limit?: number): Promise<any[]>;

  getComparisonsByUserId(userId: string): Promise<any[]>;
  // === Share info ===

  getComparisonsByTripAndUser(tripId: string, userId: string): Promise<Array<{ id: string; selectedVariantId: string | null }>>;

  getVariantsByComparisonIds(comparisonIds: string[]): Promise<Array<{ id: string; comparisonId: string }>>;

  getSharedItinerariesByVariantIds(variantIds: string[], sharedByUserId: string): Promise<any[]>;
  // === Public share view ===

  incrementSharedItineraryViewCount(id: string, currentViewCount: number): Promise<void>;

  getUserPublicProfile(userId: string): Promise<{ id: string; firstName: string | null; lastName: string | null; profileImageUrl: string | null } | null>;
  // === Transport ===

  getSelectedVariantByTrip(tripId: string): Promise<{ selectedVariantId: string } | null>;

  getTransportLegById(legId: string): Promise<any | null>;

  getVariantWithComparisonOwner(variantId: string): Promise<{ comparisonId: string; userId: string } | null>;

  getSharedItineraryByTokenAndVariant(shareToken: string, variantId: string): Promise<any | null>;

  updateTransportLegMode(legId: string, data: { userSelectedMode: string; estimatedDurationMinutes: number; estimatedCostUsd: any; energyCost: number; distanceMeters?: number; distanceDisplay?: string; alternativeModes?: any[] }): Promise<void>;

  getUserTransportLegsWithJoin(userId: string): Promise<any[]>;

  getTransportLegByDayOrder(variantId: string, dayNumber: number, legOrder: number): Promise<any | null>;
  // === Optimizer scores ===

  getLatestComparisonByTripId(tripId: string): Promise<{ id: string } | null>;

  getLatestVariantByComparisonId(comparisonId: string): Promise<{ id: string } | null>;

  getVariantMetricsByKeys(variantId: string, keys: string[]): Promise<any[]>;

  getFirstVariantByComparisonId(comparisonId: string): Promise<any | null>;

  getOrderedVariantItemsByVariantId(variantId: string): Promise<any[]>;
  getVariantItemById(id: string): Promise<any | null>;

  getOrderedTransportLegsByVariantId(variantId: string): Promise<any[]>;

  getVariantMetricFirstByVariantId(variantId: string): Promise<any | null>;

  getVariantMetricsAllByVariantId(variantId: string): Promise<any[]>;

  getFullComparisonByTripId(tripId: string): Promise<any | null>;

  getBookingOptionsByVariantId(variantId: string): Promise<any[]>;

  getTransportBookingOptionById(optionId: string): Promise<any | null>;

  createAffiliateClick(data: any): Promise<void>;

  getBookingOptionsByLegId(legId: string): Promise<any[]>;

  getTopAiVariantByComparison(comparisonId: string): Promise<any | null>;

  deleteItineraryItemsByTrip(tripId: string): Promise<void>;

  deleteInPlanningItineraryItemsByTrip(tripId: string): Promise<{ deleted: number; preserved: number }>;

  updateComparisonOptimizedAt(comparisonId: string, variantId: string): Promise<void>;

  getItineraryComparisonByTripId(tripId: string): Promise<any | null>;

  getBookingOptionsByLegIds(legIds: string[]): Promise<any[]>;

  updateItineraryItemCoordinates(id: string, lat: string, lng: string): Promise<void>;

  updateTransportLegUserSelectedMode(legId: string, mode: string): Promise<void>;

  getVendorContractsByIds(ids: string[]): Promise<Array<{ id: string; vendorPhone: string | null }>>;

  // userId is REQUIRED — omitting it used to mean "every row" (same ledger row).
  getCustomVenuesPage(userId: string, tripId: string | undefined, experienceType: string | undefined, limit: number, offset: number): Promise<{ venues: CustomVenue[]; total: number }>;
}

// §19 layer 2 (ruling 46, same placement rationale as updateProviderService's approval-lifecycle
// and MI-1 strips): the identity/business-verification family on local_expert_forms /
// service_provider_forms is omitted at the schema layer (layer 1), but an internal caller that
// spreads a body with an `as any` cast (e.g. a test fixture, or a future call site) bypasses that
// type-level guard. Stripped here in STORAGE so every caller is covered, regardless of which of
// the two tables' object shape is passed in — a table missing one of these columns (e.g.
// local_expert_forms has no businessVerificationStatus) just drops nothing for that key. The sole
// sanctioned writers remain `updateFormIdentityVerification` and
// `updateProviderBusinessVerificationByInquiry` below, and the Stripe/Persona webhook — none of
// which route through this helper.
export function stripFormVerificationFields<T extends Record<string, unknown>>(form: T): T {
  const {
    identityVerificationSessionId: _ivsid,
    identityVerificationStatus: _ivs,
    identityVerifiedAt: _iva,
    businessVerificationStatus: _bvs,
    ...safe
  } = form as Record<string, unknown>;
  return safe as T;
}

// §PS18-completeness-guard layer 2 (2026-08-29-privileged-field-completeness): routingStatus /
// bookingId are the checkout-claim machine's own state (see the `insertItineraryItemSchema`
// comment in shared/schema.ts for the full finding) — omitted at the schema layer (layer 1), but
// the canonical `PATCH /api/trips/:tripId/itinerary-items/:itemId` route bypasses that schema
// entirely (a raw `req.body` destructure) and calls `updateItineraryItem` directly, so THIS strip
// is what actually protects that route. Extracted as a standalone pure function (matching
// `stripFormVerificationFields`'s placement) so it is unit-testable without a live DB.
//
// WIDENED 2026-09-15 (ruling, punchlist D-16 (b)/(c); ledger
// `2026-09-15-d16-plan-holds-venues-and-content`) TO MIGRATION 295's THREE COLUMNS, and the name
// is kept deliberately: this is the layer-2 strip for every SERVER-STAMPED `itinerary_items`
// column, of which the routing pair was simply the first. `customVenueId` / `contentType` /
// `contentId` are stamped from the CART ROW by `server/services/cart-projection.service.ts` and by
// nothing else — that module inserts directly (`tx.insert(itineraryItems)`) and never calls these
// two methods, so stripping here costs the one legitimate writer nothing while covering the raw
// `req.body` destructure on the canonical PATCH route, exactly as it already does for the pair
// above. §19: under a denylist a freshly added column is client-settable BY DEFAULT.
//
// WIDENED AGAIN 2026-09-15 (ruling, punchlist D-41; ledger `2026-09-15-d41-item-quantity`) TO
// MIGRATION 298's `quantity`. THERE IS ONE ADMISSION RULE FOR UNITS and it is D-14's: a traveler
// sets units on the CART LINE, where `shared/cart-quantity.ts` `archetypeAsks` decides whether
// that listing's archetype is even asked the question (a stay and a bundle are PINNED to one unit
// and a multi-unit body is refused 400, a seat-shaped service has the count DERIVED server-side
// from the party), and the plan item receives it by PROJECTION from the same one module. Letting
// the item PATCH set it would be a second admission rail for the same number that bypasses the
// archetype rule entirely — and `resolveItemBaseAmount` prices a line `rate × quantity`.
export function stripItineraryItemRoutingFields<T extends Record<string, unknown>>(item: T): T {
  const {
    routingStatus: _rs,
    bookingId: _bid,
    customVenueId: _cvid,
    contentType: _ct,
    contentId: _cid,
    quantity: _qty,
    // R-ah (migration 342): the lock is written only by the owner's lock rail and the Moment default.
    lockedAt: _locked,
    // FD-2 ruling 9 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): source_class is stamped by
    // the server at create (`stampItemSourceClass`) and is never client-settable.
    sourceClass: _sourceClass,
    // TC-3a (migration 368): a ride's exit pin is written only by the ride service, never by a generic write.
    exitLatitude: _exitLat,
    exitLongitude: _exitLng,
    // GC-1 (migration 387): the coordinate's source is stamped by the writer that knows it, through the item
    // rails' Google-only admission (`admitItemCoordSource`) or the geocode backfill — never a generic body.
    coordSource: _coordSource,
    // Migration 484: the planner run stamps where a stop came from; no generic write sets it.
    sourceKind: _sourceKind,
    sourceLabel: _sourceLabel,
    ...safe
  } = item as Record<string, unknown>;
  return safe as T;
}

/**
 * GC-1 (migration 387): a write that sets a coordinate also says where it came from. The stated source is a
 * Google value from the item rails' admission, or nothing — and nothing is stored as NULL, which reads as
 * Google. A write that does not touch the coordinate leaves the stored source alone.
 */
export function withItemCoordSource<T extends Record<string, unknown>>(item: T, coordSource: GoogleCoordSource | undefined): T {
  const touches = Object.prototype.hasOwnProperty.call(item, "latitude") || Object.prototype.hasOwnProperty.call(item, "longitude");
  if (!touches) return item;
  return { ...item, coordSource: coordSource ?? null } as T;
}

/** A second expert application for a user who already has one (board #1725). The routes map it to
 *  the same 400 they return for a sequential duplicate. */
export class ExpertApplicationExistsError extends Error {
  constructor(public readonly existingFormId: string) {
    super("You already have an application submitted");
    this.name = "ExpertApplicationExistsError";
  }
}

/**
 * Locked Decision 56 layer 2 (ledger `2026-09-25-price-basis`): `provider_services.price_basis` has
 * no DB CHECK (publish-trap posture), so the writer refuses a value outside `PRICE_BASIS_VALUES`
 * whatever the caller. `undefined` (key absent) and `null` (never stated) are both legal. Refused,
 * never coerced — a stored `per_head` would silently read as per booking (§13).
 */
function assertPriceBasisValue(value: unknown, writer: string): void {
  if (value === undefined || value === null) return;
  if (!isPriceBasis(value)) {
    throw new Error(`${writer}: priceBasis must be "per_person", "per_booking" or null, got ${JSON.stringify(value)}`);
  }
}

/** Row 280a. Thrown inside the invite lock when the conditional bind matches no row, so the
 *  trip insert rolls back and the caller returns the winner instead of a second trip. */
class InvitePlanBindLost extends Error {
  constructor() {
    super("invite plan bind lost");
    this.name = "InvitePlanBindLost";
  }
}

export type GuestPlanFromInviteResult =
  | { ok: true; created: boolean; tripId: string }
  | { ok: false; status: 404 | 403 | 409; reason: string };

/**
 * A `date` column as `YYYY-MM-DD`, or null. node-pg parses a date as a local-midnight Date
 * (`postgres-date`), so the calendar day is read back from that local date. No UTC shift and
 * no invented day.
 */
function calendarDay(value: unknown): string | null {
  if (typeof value === "string") {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1] : null;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return null;
}

/**
 * A trip row the zone fill can see. `destination` is the resolver's only input; `timezone`
 * null means the column was never captured.
 */
type TripZoneRow = {
  id: string;
  destination: string | null;
  timezone: string | null;
};

/**
 * Row 172a. Fill a null `trips.timezone` from the same launch-market resolver every mint uses
 * (`resolveTripTimezone`) and persist it. One UPDATE per resolved zone, guarded by
 * `timezone IS NULL`, so a stored zone is never overwritten and a second reader cannot clobber
 * the first. A destination outside the operating markets resolves to null: that stays null and
 * nothing is written. A list with nothing to fill runs no UPDATE.
 *
 * When the conditional UPDATE matches no row, the zone was written between the read and the
 * write. The fresh column is read back so the caller returns what was persisted.
 */
async function persistResolvedTripTimezones<T extends TripZoneRow>(rows: T[]): Promise<T[]> {
  const idsByZone = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.timezone != null) continue;
    const zone = resolveTripTimezone(row.destination);
    if (!zone) continue;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const ids = idsByZone.get(zone);
    if (ids) ids.push(row.id);
    else idsByZone.set(zone, [row.id]);
  }
  if (idsByZone.size === 0) return rows;

  const written = new Map<string, string>();
  for (const [zone, ids] of Array.from(idsByZone.entries())) {
    const updated = await db
      .update(trips)
      .set({ timezone: zone })
      .where(and(inArray(trips.id, ids), isNull(trips.timezone)))
      .returning({ id: trips.id });
    for (const row of updated) written.set(row.id, zone);
  }

  const missed = Array.from(seen).filter((id) => !written.has(id));
  if (missed.length > 0) {
    const fresh = await db
      .select({ id: trips.id, timezone: trips.timezone })
      .from(trips)
      .where(inArray(trips.id, missed));
    for (const row of fresh) {
      if (row.timezone != null) written.set(row.id, row.timezone);
    }
  }

  if (written.size === 0) return rows;
  return rows.map((row) => {
    const zone = written.get(row.id);
    if (zone == null || row.timezone != null) return row;
    return { ...row, timezone: zone };
  });
}

/** Row 172a. The single-row form of {@link persistResolvedTripTimezones}. */
export async function ensureTripTimezone<T extends TripZoneRow>(trip: T): Promise<T> {
  const [next] = await persistResolvedTripTimezones([trip]);
  return next ?? trip;
}

export class DatabaseStorage implements IStorage {
  // Trips
  async getTrips(userId?: string, status?: string): Promise<TripListItem[]> {
    if (!userId) return [];
    const conditions = [eq(trips.userId, userId)];
    if (status) {
      conditions.push(eq(trips.status, status));
    }
    const rows = await db
      .select({
        trip: trips,
        occasionLabel: occasions.label,
        occasionDate: occasions.occasionDate,
        occasionTemplateKey: occasions.templateKey,
      })
      .from(trips)
      .leftJoin(occasionDrafts, eq(occasionDrafts.tripId, trips.id))
      .leftJoin(occasions, eq(occasions.id, occasionDrafts.occasionId))
      .where(and(...conditions))
      // Cut-list #1 header fix v2 (the ONE active-plan rule, client/src/lib/active-plan.ts): the list
      // is ordered at its source — most recently updated first — so no reader taking "the first row"
      // inherits DB order. The picker's first fitting row was how TB1 preselected an older plan.
      .orderBy(desc(trips.updatedAt));

    // Batched latest-final lookup (Trip Card rebuild Phase 4, ledger 2026-08-31-stage-a-dashboard):
    // ONE grouped query for the whole list — never a per-row plancard fetch — so the My Plans tile
    // can flip between "Open slip" (pre-final) and "View Trip Card · Final · v{N}" (post-final).
    // A final EXISTS ⇔ MAX(version) is present; a reopened trip still has its versions, so it
    // still reads as having a final (finalVersion != null), matching the /trip/:id snapshot render.
    // Row 172a: null zones are filled from the market resolver and persisted, one UPDATE per
    // resolved zone. A list whose zones are already set, or that the resolver cannot place, does not write.
    const filledTrips = await persistResolvedTripTimezones(rows.map((r) => r.trip));

    const tripIds = Array.from(new Set(rows.map((r) => r.trip.id)));
    const finalVersionByTrip = new Map<string, number>();
    if (tripIds.length > 0) {
      const finalRows = await db
        .select({ tripId: tripFinals.tripId, latest: sql<number>`max(${tripFinals.version})` })
        .from(tripFinals)
        .where(inArray(tripFinals.tripId, tripIds))
        .groupBy(tripFinals.tripId);
      for (const fr of finalRows) {
        if (fr.latest != null) finalVersionByTrip.set(fr.tripId, Number(fr.latest));
      }
    }

    // Cut-list #1 slice A: ONE grouped count for the whole list — the same batched posture as the
    // final-version lookup above, never a per-row read. The header chip names this number; a list
    // without it left a signed-in traveler with a full plan being offered "Start a plan".
    const itemCountByTrip = new Map<string, number>();
    if (tripIds.length > 0) {
      const countRows = await db
        .select({ tripId: itineraryItems.tripId, count: sql<number>`count(*)` })
        .from(itineraryItems)
        .where(inArray(itineraryItems.tripId, tripIds))
        .groupBy(itineraryItems.tripId);
      for (const row of countRows) {
        if (row.tripId) itemCountByTrip.set(row.tripId, Number(row.count));
      }
    }

    return rows.map(({ occasionLabel, occasionDate, occasionTemplateKey }, index) => {
      const trip = filledTrips[index];
      return {
        ...trip,
        occasion: occasionDate && occasionTemplateKey
          ? {
              label: occasionLabel?.trim() || resolveOccasionTemplate(occasionTemplateKey).defaultLabel,
              date: occasionDate,
            }
          : null,
        finalVersion: finalVersionByTrip.get(trip.id) ?? null,
        itemCount: itemCountByTrip.get(trip.id) ?? 0,
      };
    });
  }

  async getTrip(id: string): Promise<Trip | undefined> {
    const [trip] = await db.select().from(trips).where(eq(trips.id, id));
    if (!trip) return trip;
    // Row 172a: a null zone is filled from the destination and persisted before the row is handed
    // to any reader. An already-set zone, and a destination the resolver cannot place, are unchanged.
    return ensureTripTimezone(trip);
  }

  async createTrip(trip: InsertTrip & { userId: string }, options?: TripMintOptions): Promise<Trip> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    // 2A.3 / R8: market_slug is SERVER-DERIVED from the destination at write time (never taken
    // from the client — insertTripSchema omits it). NULL when the destination resolves to none of
    // the 8 operating markets (R13 unmapped bucket, §13). originMarket rides through from the body
    // as ordinary owner-authored capture data.
    const marketSlug = resolveMarketSlug(trip.destination);
    // Ledger `2026-09-04-plan-mint` (CLAUDE.md entry 30): the plan's IANA timezone is derived from
    // the destination at write time by the SAME posture as market_slug directly above — server-
    // side, never off req.body (insertTripSchema omits it). A destination outside the operating
    // markets resolves to NULL, which stays NULL: "not captured" is the honest answer and every
    // reader (the .ics export above all) keeps its zone-free behaviour rather than guessing (§13).
    const timezone = resolveTripTimezone(trip.destination);
    // Migration 302 / ledger `2026-09-15-d22-dates-confirmed` (punchlist D-22). The mint site says
    // whether the traveler CHOSE this window; saying nothing makes no claim (see TripMintOptions).
    // Layer 2 of the §19 strip as well: `datesConfirmedAt` is `.omit()`ed from `insertTripSchema`,
    // and it is deleted off the incoming values here so an internal `as any` caller cannot slip
    // one past the type system either — the same two-layer placement §18 uses for a rate.
    const { datesConfirmedAt: _clientSuppliedDatesConfirmedAt, ...mintValues } = trip as InsertTrip &
      { userId: string; datesConfirmedAt?: unknown };
    const datesConfirmedAt = options?.datesChosenByTraveler ? new Date() : null;
    // TC-3b (ledger `2026-10-11-tc3b-ride-recommender`): the trip profile overlay has its own two writers
    // (trip-profile-overlay.service.ts); a mint body never carries one (§19 layer 2).
    if (mintValues.preferences && typeof mintValues.preferences === "object") {
      mintValues.preferences = stripClientProfileOverlay(mintValues.preferences as Record<string, unknown>);
    }
    const [newTrip] = await db
      .insert(trips)
      .values({ ...mintValues, marketSlug, timezone, datesConfirmedAt, trackingNumber })
      .returning();

    // Write the owner's trip_collaborators row in the same operation that creates the
    // trip — getTripRole(), the READ resolver, resolves access by assignment only (never
    // trips.userId), so without this row the trip's own creator is 403'd from
    // GET /api/trips/:id/plancard until the next startup backfill (server/seeds/trip-ownership.seed.ts)
    // happens to run. That seed remains as a defensive one-time repair for pre-existing
    // data, not the mechanism of record. ON CONFLICT DO NOTHING mirrors the seed's guard.
    if (newTrip.userId) {
      await db
        .insert(tripCollaborators)
        .values({ tripId: newTrip.id, userId: newTrip.userId, role: "owner" })
        .onConflictDoNothing();
    }

    // Auto-register in content tracking system. ANCILLARY, and therefore GUARDED (§15b: an
    // ancillary effect may not break the operation that authorizes it). The pen drain three lines
    // below already takes exactly this posture for this same mint (ledger `2026-09-04-plan-mint`
    // (b) — "it never throws and never fails the mint"); this call sat directly above that comment
    // without honouring it, so a content-registry failure destroyed a trip the traveler had
    // successfully created. A missing registry row is re-creatable; the trip is not.
    try {
      await this.registerContent({
        trackingNumber,
        contentType: 'trip',
        contentId: newTrip.id,
        ownerId: newTrip.userId || undefined,
        title: newTrip.title || 'Untitled Trip',
        status: newTrip.status === 'draft' ? 'draft' : 'published',
        metadata: { destination: newTrip.destination, eventType: newTrip.eventType },
      });
    } catch (err) {
      logger.error(
        { tripId: newTrip.id, trackingNumber, err },
        "[content-registry] trip registration failed — the trip is KEPT (§15b: an ancillary effect never fails the mint that authorizes it).",
      );
    }

    // Ledger `2026-09-04-plan-mint` (b): the plan now exists, so the pre-trip holding pen can be
    // promoted into real event rows. ONE implementation for every mint site; it never throws and
    // never fails the mint (a drain failure leaves the pen intact for the next one). Placed here
    // rather than at each caller because R-B routes all trip creation through this method.
    await drainPendingEventsIntoTrip({
      userId: newTrip.userId,
      tripId: newTrip.id,
      destination: newTrip.destination,
      startDate: typeof newTrip.startDate === "string" ? newTrip.startDate : null,
    });

    return newTrip;
  }

  async updateTrip(id: string, updates: Partial<InsertTrip>): Promise<Trip | undefined> {
    // 2A.3 / R8: keep market_slug consistent with the destination. When an edit changes the
    // destination, re-derive server-side (never client-set — insertTripSchema omits market_slug).
    // A destination that resolves to none of the 8 markets clears it back to NULL (R13/§13).
    // Ledger `2026-09-04-plan-mint`: the timezone rides the same derivation as market_slug — a
    // destination edit re-derives both, and a destination outside the operating markets clears the
    // zone back to NULL rather than leaving the previous city's zone attached to a new place.
    const derived: Partial<InsertTrip> & {
      marketSlug?: string | null;
      timezone?: string | null;
      datesConfirmedAt?: Date;
    } =
      updates.destination !== undefined
        ? {
            marketSlug: resolveMarketSlug(updates.destination),
            timezone: resolveTripTimezone(updates.destination),
          }
        : {};
    /**
     * THE RE-DATE STAMP (punchlist **R-4**, migration 302, ledger
     * `2026-09-15-d22-dates-confirmed`). An update that carries a start or an end date IS the
     * moment a traveler picks real dates — the moment R-4 recorded as missing from the platform
     * entirely. Stamping here rather than at the route is the same placement as `market_slug` and
     * `timezone` directly above: ONE writer, so every caller of `updateTrip` is covered and a
     * second re-date rail cannot forget it (§18 rule 1).
     *
     * SERVER-SIDE, NEVER CLIENT-CLAIMED (§19). `insertTripSchema` `.omit()`s `datesConfirmedAt`,
     * so `Partial<InsertTrip>` cannot carry it — and it is deleted off the incoming object below
     * anyway, because an `as any` caller is not stopped by a type. A client may change its dates;
     * it may never certify them.
     *
     * §13 — the stamp is NEVER cleared here. Clearing it would say "these dates went back to being
     * a placeholder", which nothing true could have happened to make so: once a traveler has
     * answered, a later answer is still an answer.
     */
    // Ledger `2026-10-09-s1-one-stay`: `stay_pick` has ONE writer (stay-pick.service.ts); stripped here too,
    // for the same `as any` reason as `datesConfirmedAt` (§19 layer 2).
    const { datesConfirmedAt: _clientSuppliedDatesConfirmedAt, stayPick: _clientSuppliedStayPick, ...safeUpdates } = updates as
      Partial<InsertTrip> & { datesConfirmedAt?: unknown; stayPick?: unknown };
    if (safeUpdates.startDate !== undefined || safeUpdates.endDate !== undefined) {
      derived.datesConfirmedAt = new Date();
    }
    // TC-3b (ledger `2026-10-11-tc3b-ride-recommender`): a `preferences` write keeps the STORED profile overlay
    // and drops any client-sent one — one SQL expression, no read-modify-write (§19 layer 2; §15).
    if (safeUpdates.preferences !== undefined) {
      const incoming = safeUpdates.preferences && typeof safeUpdates.preferences === "object" ? (safeUpdates.preferences as Record<string, unknown>) : {};
      (safeUpdates as any).preferences = preferencesKeepingStoredOverlay(incoming);
    }
    if (safeUpdates.startDate === undefined) {
      const [updatedTrip] = await db
        .update(trips)
        .set({ ...safeUpdates, ...derived, updatedAt: new Date() })
        .where(eq(trips.id, id))
        .returning();
      return updatedTrip;
    }
    /**
     * R-bg (work plan L1-4): a ready-made copy's anchors were re-based onto its PLACEHOLDER start
     * date at the clone (`buildClonedAnchor`). When that placeholder is first replaced by a real
     * start date, the anchors move by the same number of days, so a "day 2, 15:00" check-in lands on
     * the buyer's day 2. Only while the dates were still a placeholder (`dates_confirmed_at` NULL
     * before this write), only on a copy (`ready_made_purchases.clone_trip_id`), and only the anchors
     * the clone wrote (created_at = the copy's own): after the buyer has answered, or for an anchor the
     * buyer added themselves, the anchor is theirs and a re-date never moves it. Same transaction, with
     * the trip row locked, so a retried or concurrent re-date shifts once.
     */
    return await db.transaction(async (tx) => {
      const [before] = await tx
        .select({ startDate: trips.startDate, datesConfirmedAt: trips.datesConfirmedAt })
        .from(trips)
        .where(eq(trips.id, id))
        .for("update");
      const [updatedTrip] = await tx
        .update(trips)
        .set({ ...safeUpdates, ...derived, updatedAt: new Date() })
        .where(eq(trips.id, id))
        .returning();
      if (before && updatedTrip && before.datesConfirmedAt == null && before.startDate && updatedTrip.startDate) {
        const [copy] = await tx
          .select({ id: readyMadePurchases.id })
          .from(readyMadePurchases)
          .where(eq(readyMadePurchases.cloneTripId, id))
          .limit(1);
        if (copy) {
          // ONLY the template's anchors: the clone stamps each with the copy trip's own created_at
          // (`buildClonedAnchor`), so an anchor the buyer added — a real flight looked up before they
          // confirmed dates — is never moved. Compared to the millisecond, the precision a JS Date
          // carried when the clone wrote it.
          await tx.execute(sql`
            UPDATE temporal_anchors a
               SET anchor_datetime = a.anchor_datetime + make_interval(days => (${String(updatedTrip.startDate)}::date - ${String(before.startDate)}::date)),
                   updated_at = now()
              FROM trips t
             WHERE a.trip_id = ${id}
               AND t.id = a.trip_id
               AND date_trunc('milliseconds', a.created_at) = date_trunc('milliseconds', t.created_at)
          `);
        }
      }
      return updatedTrip;
    });
  }

  async deleteTrip(id: string): Promise<void> {
    await db.delete(trips).where(eq(trips.id, id));
  }

  // Itineraries
  async createGeneratedItinerary(itinerary: InsertGeneratedItinerary): Promise<GeneratedItinerary> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    const [newItinerary] = await db.insert(generatedItineraries).values({ ...itinerary, trackingNumber }).returning();
    
    // Auto-register in content tracking system — GUARDED for the same reason as the trip mint
    // above (§15b). The itinerary row is already committed by the time this runs, so throwing here
    // would surface a failure for work that actually succeeded.
    try {
      await this.registerContent({
        trackingNumber,
        contentType: 'itinerary',
        contentId: newItinerary.id,
        title: `Itinerary for Trip ${itinerary.tripId}`,
        status: newItinerary.status === 'pending' ? 'draft' : 'published',
        metadata: { tripId: itinerary.tripId },
      });
    } catch (err) {
      logger.error(
        { itineraryId: newItinerary.id, tripId: itinerary.tripId, trackingNumber, err },
        "[content-registry] itinerary registration failed — the itinerary is KEPT (§15b).",
      );
    }
    
    return newItinerary;
  }

  async getGeneratedItineraryByTripId(tripId: string): Promise<GeneratedItinerary | undefined> {
    const [itinerary] = await db.select().from(generatedItineraries).where(eq(generatedItineraries.tripId, tripId));
    return itinerary;
  }

  // Tourist Places
  async searchTouristPlaces(query: string): Promise<TouristPlaceResult[]> {
    // Basic search implementation
    return await db.select().from(touristPlaceResults).where(ilike(touristPlaceResults.place, `%${query}%`));
  }

  // Users
  async getUser(userId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    return user;
  }

  // Security & Audit Logging
  async logAccess(log: {
    actorId: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId?: string;
    targetUserId?: string;
    metadata?: any;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    try {
      await db.insert(accessAuditLogs).values({
        actorId: log.actorId,
        actorRole: log.actorRole,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        targetUserId: log.targetUserId,
        metadata: log.metadata || {},
        ipAddress: log.ipAddress,
        userAgent: log.userAgent,
      });
    } catch (error) {
      // Log to console but don't fail the request if audit logging fails
      console.error("Audit log error:", error);
    }
  }

  // Chats
  async getChats(userId: string): Promise<UserAndExpertChat[]> {
    // FABLE-REVIEW (W5-E mark-read lane): was `db.select().from(userAndExpertChats)` with NO
    // WHERE clause — every authenticated user's GET /api/chats returned EVERY message in the
    // entire system (every other user's private conversations, full content). §14-class gate
    // that was simply never written. Fixed to the sender-or-receiver scope the surrounding code
    // (and messages.service.ts's getConversationList) already assumes.
    return await db
      .select()
      .from(userAndExpertChats)
      .where(or(eq(userAndExpertChats.senderId, userId), eq(userAndExpertChats.receiverId, userId)));
  }

  async createChat(chat: any): Promise<UserAndExpertChat> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    // Sanitize user-authored message text on write. createChat is the shared write path for
    // POST /api/chats AND the /ws "chat" real-time handler, so guarding here closes stored-XSS
    // on both surfaces at once. Uses sanitizeText to match POST /api/messages (messages.service
    // path), keeping the two message write paths convergent rather than divergent.
    const sanitizedChat =
      typeof chat?.message === "string"
        ? { ...chat, message: sanitizeText(chat.message) ?? chat.message }
        : chat;

    // Block enforcement on the /api/chats + WebSocket write path (mirrors messages.service.ts
    // sendMessage). When a block row exists in either direction, silently drop the message
    // server-side (the WebSocket caller has no clean error-return channel; the REST caller
    // gets a 403 from the route that checks this flag). The check is a single indexed SELECT
    // so it's cheap even on hot paths.
    if (sanitizedChat.senderId && sanitizedChat.receiverId) {
      const { isBlockedBetween } = await import("./services/messages.service");
      const blocked = await isBlockedBetween(sanitizedChat.senderId, sanitizedChat.receiverId);
      if (blocked) {
        // Return a sentinel that callers can detect — do NOT insert a message row.
        throw Object.assign(new Error("blocked"), { code: "BLOCKED_USER" });
      }
    }

    const [newChat] = await db.insert(userAndExpertChats).values({ ...sanitizedChat, trackingNumber }).returning();

    // Auto-register chat in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'chat_message',
      contentId: newChat.id,
      ownerId: chat.senderId,
      title: `Chat message`,
      status: 'published',
      metadata: { senderId: chat.senderId, receiverId: chat.receiverId },
    });

    // The persisted row is the transaction boundary: schedule its recipient bell row and
    // activity-email follow-on only after the write, without putting realtime delivery here.
    const receiverId = newChat.receiverId;
    if (receiverId) {
      try {
        await dispatchMessagingEvent(
          "messaging.chat-follow-ons",
          "chat.created",
          { chatId: newChat.id, senderId: newChat.senderId, receiverId },
          { chatId: newChat.id, senderId: newChat.senderId, receiverId },
          async () => {
            try {
              await this.createNotification({
                userId: receiverId,
                type: 'message_received',
                title: 'New message',
                message: 'You have a new message',
                relatedId: newChat.id,
                relatedType: 'message',
                data: { clientId: newChat.senderId },
              } as any);
            } catch (err) {
              console.error('Failed to create message notification:', err);
            }
            // Ledger 2026-09-24-earner-email-notifications: the email twin of the notice above,
            // through the ONE sender (earner-only, consent-gated, one per sender per hour).
            const senderId = newChat.senderId;
            void import('./services/activity-email.service').then(async ({ sendActivityEmail, displayNameOf }) =>
              sendActivityEmail({
                recipientId: receiverId,
                kind: 'new_message',
                actorName: await displayNameOf(senderId),
                destination: 'messages',
                throttleKey: `${senderId}>${receiverId}`,
              }),
            );
          },
        );
      } catch (err) {
        // Follow-ons are best effort; the chat row has already been committed.
        console.error('Failed to create message notification:', err);
      }
    }

    return newChat;
  }

  // Help Guide Trips
  async getHelpGuideTrips(): Promise<HelpGuideTrip[]> {
    return await db.select().from(helpGuideTrips);
  }

  async getHelpGuideTrip(id: string): Promise<HelpGuideTrip | undefined> {
    const [trip] = await db.select().from(helpGuideTrips).where(eq(helpGuideTrips.id, id));
    return trip;
  }

  // Vendors
  //
  // Ledger `2026-09-05-vendors-read-scope`. The single `getVendors` that used to live here served
  // BOTH the public list route and the admin audit export, and its SELECT joined `users` — so the
  // creator's email address rode out on every row of a route with no session at all. The split
  // below is structural, not cosmetic: the reader the browse surface calls has no join to strip.
  //
  // NOTE the `category`/`city`/`createdById` filters are all still OPTIONAL here, and an omitted
  // filter still means "the whole directory". That is CORRECT for this table and is the difference
  // from `getCustomVenues*` (which now throws without an owner): a vendor row is a shared directory
  // listing every signed-in caller is entitled to browse, not a user-owned private row. What was
  // never correct was publishing the CREATOR alongside it.

  /** The browse projection: the vendor's own columns, no `users` join, no creator anything. */
  async getVendorsForDirectory(category?: string, city?: string, createdById?: string): Promise<Vendor[]> {
    const conditions = [
      category ? eq(vendors.category, category) : undefined,
      city ? eq(vendors.city, city) : undefined,
      createdById ? eq(vendors.createdById, createdById) : undefined,
    ].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
    return await db
      .select()
      .from(vendors)
      .where(conditions.length > 0 ? and(...conditions) : undefined);
  }

  /**
   * The creator-provenance projection: carries the creating account's id, email and name.
   *
   * ADMIN/AUDIT ONLY. Its two callers are the admin CSV export and the admin branch of
   * `GET /api/vendors`; both establish `isAdminRole(role)` from the DB first. Do not call this to
   * serve a browse surface — that is the defect this split exists to make un-writable.
   */
  async getVendorsWithCreator(category?: string, city?: string, createdById?: string): Promise<VendorWithCreator[]> {
    const conditions = [
      category ? eq(vendors.category, category) : undefined,
      city ? eq(vendors.city, city) : undefined,
      createdById ? eq(vendors.createdById, createdById) : undefined,
    ].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
    const rows = await db
      .select({
        vendor: vendors,
        creator: {
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
        },
      })
      .from(vendors)
      .leftJoin(users, eq(vendors.createdById, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined);
    const result = rows.map(({ vendor, creator }) => ({
      ...vendor,
      createdBy: creator?.id ? creator : null,
    }));
    return result;
  }

  async getVendor(id: string): Promise<Vendor | undefined> {
    const [vendor] = await db.select().from(vendors).where(eq(vendors.id, id));
    return vendor;
  }

  async createVendor(vendor: InsertVendor & { createdById: string }): Promise<Vendor> {
    const [newVendor] = await db.insert(vendors).values(vendor).returning();
    return newVendor;
  }

  // Local Expert Forms
  async getLocalExpertForm(userId: string): Promise<LocalExpertForm | undefined> {
    const [form] = await db.select().from(localExpertForms).where(eq(localExpertForms.userId, userId));
    return form;
  }

  async getLocalExpertForms(status?: string): Promise<LocalExpertForm[]> {
    if (status) {
      return await db.select().from(localExpertForms).where(eq(localExpertForms.status, status));
    }
    return await db.select().from(localExpertForms);
  }

  async createLocalExpertForm(form: InsertLocalExpertForm & { userId: string }): Promise<LocalExpertForm> {
    // §19 layer 2: strip the verification family before it ever reaches the insert — covers the
    // `as any` internal callers a type-level schema `.omit()` cannot reach.
    form = stripFormVerificationFields(form as Record<string, unknown>) as typeof form;
    // Same clamp as createServiceProviderForm: offering_type_key FKs into expert_offering_types
    // (migration 107); an unknown key from a stale /earn link must not fail the application.
    //
    // THE CLAMP IS VISIBLE, NEVER SILENT (ledger `2026-09-04-earn-planner-roles`, CLAUDE.md
    // Locked Decision 36). The NULL fallback stays — an applicant must not lose a signup because
    // a link went stale — but a refused key is now logged with the row it was refused on, and the
    // route derives an honest signal for the applicant by comparing what it sent against what
    // came back (`offeringKeyUnrecorded`). Before this, a refused key and "picked no offering"
    // were indistinguishable everywhere downstream, which is the §13 failure: an absent answer
    // and a REFUSED answer are different facts.
    const requestedOfferingTypeKey = form.offeringTypeKey ?? null;
    if (form.offeringTypeKey) {
      const [known] = await db.select({ k: expertOfferingTypes.offeringTypeKey })
        .from(expertOfferingTypes)
        .where(eq(expertOfferingTypes.offeringTypeKey, form.offeringTypeKey));
      if (!known) form = { ...form, offeringTypeKey: null };
    }
    // ONE APPLICATION PER USER, EVEN UNDER A RACE (board #1725). The routes refuse a second
    // application after reading `getLocalExpertForm`, but two simultaneous submits both read
    // "none" and both inserted — the table has no UNIQUE(user_id) (adding one needs a prod census
    // for existing duplicates first). A per-user transaction-scoped advisory lock serialises the
    // insert, and the existence check is repeated INSIDE it, so the second caller sees the first
    // row and is refused with ExpertApplicationExistsError. No schema change.
    const userId = form.userId;
    const newForm = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"local-expert-form:" + userId}))`);
      const [prior] = await tx.select({ id: localExpertForms.id })
        .from(localExpertForms)
        .where(eq(localExpertForms.userId, userId))
        .limit(1);
      if (prior) throw new ExpertApplicationExistsError(prior.id);
      const [row] = await tx.insert(localExpertForms).values(form).returning();
      return row;
    });
    if (requestedOfferingTypeKey && !newForm.offeringTypeKey) {
      logger.warn(
        { formId: newForm.id, rejectedOfferingTypeKey: requestedOfferingTypeKey, catalog: "expert_offering_types" },
        "[expert-application] offering_type_key clamped to NULL — the key is not in the expert catalog (migration 107 FK). The applicant is told; nothing else records their choice.",
      );
    }
    return newForm;
  }

  async updateLocalExpertForm(id: string, form: Partial<InsertLocalExpertForm> & { status?: string; rejectionMessage?: string | null }): Promise<LocalExpertForm | undefined> {
    // §19 layer 2: same strip as createLocalExpertForm — see stripFormVerificationFields.
    const safeForm = stripFormVerificationFields(form as Record<string, unknown>) as typeof form;
    const [updated] = await db.update(localExpertForms)
      .set(safeForm)
      .where(eq(localExpertForms.id, id))
      .returning();
    return updated;
  }

  async updateLocalExpertFormStatus(id: string, status: string, rejectionMessage?: string): Promise<(LocalExpertForm & FormStatusWriteResult) | undefined> {
    // The row is LOCKED while its prior status is read, so two concurrent saves of the same status
    // are serialized and exactly one of them reports that it ENTERED that status (board #905,
    // ledger `2026-09-23-phase2-messages`). Callers send the one-time approval/rejection messages
    // only on entry — a re-save must not re-send them.
    const updated = await db.transaction(async (tx) => {
      const [prior] = await tx.select({ status: localExpertForms.status })
        .from(localExpertForms)
        .where(eq(localExpertForms.id, id))
        .for("update");
      if (!prior) return undefined;
      const [row] = await tx.update(localExpertForms)
        .set({ status, rejectionMessage })
        .where(eq(localExpertForms.id, id))
        .returning();
      return row ? { ...row, priorStatus: prior.status ?? null } : undefined;
    });
    // expert_neighborhoods is NO LONGER written here (ruling 2026-08-29-neighborhood-claims;
    // Phase 0 D1 ratified). Approval used to name-match the free-text `neighborhoods` chips into
    // rows — platform assignment, not an expert's claim. Rows are now born only by claim
    // ratification (neighborhood-claims.service.ts ratifyClaim); the migration-272 trigger refuses
    // any other INSERT. The chips still land in local_expert_forms.neighborhoods for the admin view.
    if (updated && status === "approved") {
      // Auto-enroll the expert's city into the AI content pipeline. The pipeline only
      // generates content (gems/events/seasons) for cities present in travel_pulse_cities
      // (~21 seeded), so a new market with a vetted local expert would otherwise stay dark.
      // Supply-driven by design (Kyoto-wedge §12): enroll where we have real local depth,
      // NOT every browsed city. Best-effort — never blocks approval.
      if (updated.city && updated.country) {
        try {
          const enrolled = await this.ensureCityEnrolled(updated.city, updated.country);
          if (enrolled) {
            console.log(`[city-enroll] ${updated.city}, ${updated.country} enrolled into the content pipeline (expert approval)`);
          }
        } catch (err: any) {
          console.error(`[city-enroll] failed for ${updated.city}, ${updated.country}:`, err?.message || err);
        }
      }
    }
    return updated;
  }

  /**
   * Ensure a city exists in travel_pulse_cities. (Its AI enrichment — the daily
   * `updateCityWithAI` pass — was deleted by TravelPulse PR 1, ledger
   * `2026-09-29-travelpulse-hygiene`; a fresh row now stays un-enriched until a non-LLM writer exists.)
   * Idempotent (case-insensitive existence check plus DB conflict handling). Returns true
   * only when a NEW row was created.
   */
  async ensureCityEnrolled(cityName: string, country: string): Promise<boolean> {
    const name = cityName?.trim();
    const ctry = country?.trim();
    if (!name || !ctry) return false;
    const existing = await db
      .select({ id: travelPulseCities.id })
      .from(travelPulseCities)
      .where(and(ilike(travelPulseCities.cityName, name), ilike(travelPulseCities.country, ctry)))
      .limit(1);
    if (existing.length > 0) return false;
    const inserted = await db
      .insert(travelPulseCities)
      .values({ cityName: name, country: ctry })
      .onConflictDoNothing();
    return Boolean(inserted.rowCount);
  }

  async updateLocalExpertFormRejectionMessage(id: string, rejectionMessage: string): Promise<LocalExpertForm | undefined> {
    const [updated] = await db.update(localExpertForms)
      .set({ rejectionMessage })
      .where(eq(localExpertForms.id, id))
      .returning();
    return updated;
  }

  // Kyoto Knowledge-Bar scored expertise gate (migration 114): persist the AI-scored rubric result.
  // Advisory — decision support for the admin queue; does not change status/approval.
  async updateLocalExpertFormKnowledgeScore(id: string, knowledgeScore: unknown): Promise<void> {
    await db.update(localExpertForms)
      .set({ knowledgeScore: knowledgeScore as any, knowledgeScoredAt: new Date() })
      .where(eq(localExpertForms.id, id));
  }

  // Expert profile editor persistence: partial update of the public-facing display
  // fields on the expert's form row. Creates a minimal form row when the expert
  // (e.g. a travel_expert who never filled the application form) has none — the
  // local_expert public gate only applies to role='local_expert', so this cannot
  // surface an unapproved local expert.
  async updateLocalExpertFormProfileFields(
    userId: string,
    fields: Partial<Pick<InsertLocalExpertForm, "displayName" | "headline" | "city" | "country" | "languages" | "bio" | "firstName" | "lastName">>,
  ): Promise<void> {
    if (Object.keys(fields).length === 0) return;
    const existing = await this.getLocalExpertForm(userId);
    if (existing) {
      await db.update(localExpertForms)
        .set(fields)
        .where(eq(localExpertForms.userId, userId));
    } else {
      await db.insert(localExpertForms).values({ userId, ...fields });
    }
  }

  async updateLocalExpertFormNotesStyle(userId: string, notesStyle: string): Promise<void> {
    await db.update(localExpertForms)
      .set({ expertNotesStyle: notesStyle })
      .where(eq(localExpertForms.userId, userId));
  }

  async updateLocalExpertFormNeighborhoods(userId: string, neighborhoods: string[], localityProof: string): Promise<void> {
    await db.update(localExpertForms)
      .set({ neighborhoods, localityProof })
      .where(eq(localExpertForms.userId, userId));
  }

  async updateLocalExpertFormType(
    userId: string,
    expertType: string,
    audit?: { actorId: string; actorRole: string; oldRole: string | null; reason: string },
  ): Promise<void> {
    // ATOMIC: form-type update, role update, and audit insert commit or roll
    // back together — a role change without an audit record must never be possible.
    await db.transaction(async (tx) => {
      await tx.update(localExpertForms)
        .set({ expertType })
        .where(eq(localExpertForms.userId, userId));
      await tx.update(users)
        .set({ role: expertType })
        .where(eq(users.id, userId));
      if (audit) {
        await tx.insert(accessAuditLogs).values({
          actorId: audit.actorId,
          actorRole: audit.actorRole,
          action: "role_change",
          resourceType: "user",
          resourceId: userId,
          targetUserId: userId,
          metadata: {
            oldRole: audit.oldRole,
            newRole: expertType,
            reason: audit.reason,
          },
        } as any);
      }
    });
  }

  async updateProviderVerification(userId: string, updates: { providerVerificationStatus?: string; backgroundCheckConfirmed?: boolean }): Promise<void> {
    const patch: Record<string, any> = {};
    if (updates.providerVerificationStatus !== undefined) patch.providerVerificationStatus = updates.providerVerificationStatus;
    if (updates.backgroundCheckConfirmed !== undefined) patch.backgroundCheckConfirmed = updates.backgroundCheckConfirmed;
    if (Object.keys(patch).length === 0) return;
    await db.update(users).set(patch).where(eq(users.id, userId));
  }

  // Service Provider Forms
  async getServiceProviderForm(userId: string): Promise<ServiceProviderForm | undefined> {
    // Current applications win over retained rejected/deleted/deactivated history. Among
    // duplicate legacy current rows, keep the deterministic earliest row until migration 265
    // removes the extras. The predicate/order must stay aligned with the database guard and
    // persona seed so verification reads cannot drift between surfaces.
    const [form] = await db
      .select()
      .from(serviceProviderForms)
      .where(eq(serviceProviderForms.userId, userId))
      .orderBy(
        sql`CASE WHEN ${serviceProviderForms.status} IS NULL OR ${serviceProviderForms.status} NOT IN ('rejected', 'deleted', 'deactivated') THEN 0 ELSE 1 END`,
        asc(serviceProviderForms.createdAt),
        asc(serviceProviderForms.id),
      )
      .limit(1);
    return form;
  }

  async getServiceProviderForms(status?: string): Promise<ServiceProviderForm[]> {
    if (status) {
      return await db.select().from(serviceProviderForms).where(eq(serviceProviderForms.status, status));
    }
    return await db.select().from(serviceProviderForms);
  }

  async createServiceProviderForm(form: InsertServiceProviderForm & { userId: string }): Promise<ServiceProviderForm> {
    // §19 layer 2: strip the identity/business-verification family — see stripFormVerificationFields.
    form = stripFormVerificationFields(form as Record<string, unknown>) as typeof form;
    // offering_type_key is an FK into service_offering_types (migration 107). The value rides
    // in from the /earn card's URL param — clamp unknown/stale keys to null so a bad shared
    // link degrades to "no offering hint" instead of failing the whole signup on the FK.
    if (form.offeringTypeKey) {
      const [known] = await db.select({ k: serviceOfferingTypes.offeringTypeKey })
        .from(serviceOfferingTypes)
        .where(eq(serviceOfferingTypes.offeringTypeKey, form.offeringTypeKey));
      if (!known) form = { ...form, offeringTypeKey: null };
    }
    const [newForm] = await db.insert(serviceProviderForms).values(form).returning();
    return newForm;
  }

  async updateServiceProviderFormStatus(id: string, status: string, rejectionMessage?: string): Promise<(ServiceProviderForm & FormStatusWriteResult) | undefined> {
    // Same shape as updateLocalExpertFormStatus: the prior status is read under the row lock, so
    // the caller can tell a real transition from a re-save (board #905).
    return db.transaction(async (tx) => {
      const [prior] = await tx.select({ status: serviceProviderForms.status })
        .from(serviceProviderForms)
        .where(eq(serviceProviderForms.id, id))
        .for("update");
      if (!prior) return undefined;
      const [row] = await tx.update(serviceProviderForms)
        .set({ status, rejectionMessage })
        .where(eq(serviceProviderForms.id, id))
        .returning();
      return row ? { ...row, priorStatus: prior.status ?? null } : undefined;
    });
  }

  async updateServiceProviderFormRejectionMessage(id: string, rejectionMessage: string): Promise<ServiceProviderForm | undefined> {
    const [updated] = await db.update(serviceProviderForms)
      .set({ rejectionMessage })
      .where(eq(serviceProviderForms.id, id))
      .returning();
    return updated;
  }

  // Ruling 85: scope the write to the caller's OWN row by userId (never by a body-supplied id), so
  // one provider can never overwrite another's office location. `officeLocation` is already
  // validated to {address,lat,lng} | null by the route allowlist; NULL clears it (§13 — the honest
  // "not set" state, never a fabricated coordinate).
  async updateServiceProviderFormOfficeLocation(
    userId: string,
    officeLocation: { address: string | null; lat: number; lng: number } | null,
  ): Promise<ServiceProviderForm | undefined> {
    // Only mutate the canonical current row. Rejected/deleted/deactivated rows are retained as
    // review history and must not be rewritten by an account-level settings update.
    const existing = await this.getServiceProviderForm(userId);
    if (!existing) return undefined;
    const [updated] = await db.update(serviceProviderForms)
      .set({ officeLocation })
      .where(eq(serviceProviderForms.id, existing.id))
      .returning();
    return updated;
  }

  // Provider Services
  // ── Cover-image normalization ────────────────────────────────────────────────
  // Managed cover photos are stored as `covers:${key}` in serviceImage (same
  // opaque-reference pattern as `objstore:${key}` for deliverables; the bucket
  // is private — unauthenticated GCS GETs return 403). Every read that surfaces
  // a ProviderService to any caller must run this helper so every consumer
  // automatically receives a usable /api/services/:id/cover-image URL rather
  // than the raw opaque reference. Legacy external HTTP URLs pass through unchanged.
  // This is the single normalization point — never convert in individual routes.
  static normalizeServiceImage<T extends { id: string; serviceImage?: string | null }>(svc: T): T {
    // CS-1 item 1: a listing whose place is under a no_photos block shows no cover or gallery, on every read.
    const visible = hideBlockedListingImages(svc as any) as T;
    // P0-1: the prefix and the path are spelled ONCE, in shared/listing-cover.ts, because the
    // write-side guard has to recognise exactly what this projection produces.
    if (isManagedCoverRef(visible.serviceImage)) {
      return { ...visible, serviceImage: coverProxyPath(visible.id) };
    }
    return visible;
  }

  async getProviderServices(userId: string, filters?: { destination?: string; category?: string; activeOnly?: boolean }): Promise<ProviderService[]> {
    const conditions = [eq(providerServices.userId, userId)];
    if (filters?.activeOnly) {
      conditions.push(eq(providerServices.status, 'active'));
    }
    if (filters?.category) {
      conditions.push(ilike(providerServices.serviceType, `%${filters.category}%`));
    }
    if (filters?.destination) {
      const match = listingLocationMatches(filters.destination, providerServices.city, providerServices.location);
      if (match) conditions.push(match);
    }
    const rows = await db.select().from(providerServices)
      .where(and(...conditions))
      .orderBy(desc(providerServices.createdAt));
    return rows.map(DatabaseStorage.normalizeServiceImage);
  }

  async getAllProviderServices(): Promise<ProviderService[]> {
    const rows = await db.select().from(providerServices).where(eq(providerServices.status, 'active'));
    return rows.map(DatabaseStorage.normalizeServiceImage);
  }

  // Ruling 22: ordered route stops for a service, always position-ascending — the one read
  // path both the owner console and the public detail endpoint use.
  async getServiceRoutePoints(serviceId: string): Promise<ServiceRoutePoint[]> {
    return await db.select().from(serviceRoutePoints)
      .where(eq(serviceRoutePoints.serviceId, serviceId))
      .orderBy(serviceRoutePoints.position);
  }

  async getRoutePointsByServiceIds(serviceIds: string[]): Promise<ServiceRoutePoint[]> {
    if (serviceIds.length === 0) return [];
    return await db.select().from(serviceRoutePoints)
      .where(inArray(serviceRoutePoints.serviceId, serviceIds))
      .orderBy(serviceRoutePoints.serviceId, serviceRoutePoints.position);
  }

  // Ruling 22: replace-list write — the route editor submits the full ordered list and the
  // server derives 1-based positions from array order (never client-numbered). Atomic
  // delete+insert so a failed save can't leave a half-replaced route. lat/lng arrive already
  // validated (both-or-neither, range-checked) from the route's allowlist parse; NULL means
  // honestly unlocated (§13).
  async replaceServiceRoutePoints(
    serviceId: string,
    stops: Array<{ name: string; latitude: number | null; longitude: number | null }>,
  ): Promise<ServiceRoutePoint[]> {
    return await db.transaction(async (tx) => {
      // Serialize concurrent replaces on the same service: under READ COMMITTED two parallel
      // delete+insert transactions each miss the other's rows and collide on the (service_id,
      // position) UNIQUE. Locking the parent row first makes the second caller wait and then
      // replace cleanly (found by the pre-ship concurrency test — 5 parallel PUTs → 23505).
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(serviceRoutePoints).where(eq(serviceRoutePoints.serviceId, serviceId));
      if (stops.length === 0) return [];
      return await tx.insert(serviceRoutePoints).values(
        stops.map((stop, i) => ({
          serviceId,
          position: i + 1,
          name: stop.name,
          latitude: stop.latitude === null ? null : String(stop.latitude),
          longitude: stop.longitude === null ? null : String(stop.longitude),
        })),
      ).returning();
    });
  }

  async getServicePickupRoutePoints(serviceId: string): Promise<ServicePickupRoutePoint[]> {
    return await db.select().from(servicePickupRoutePoints)
      .where(eq(servicePickupRoutePoints.serviceId, serviceId))
      .orderBy(servicePickupRoutePoints.position);
  }

  async replaceServicePickupRoutePoints(
    serviceId: string,
    stops: Array<{ name: string; latitude: number | null; longitude: number | null }>,
  ): Promise<ServicePickupRoutePoint[]> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(servicePickupRoutePoints).where(eq(servicePickupRoutePoints.serviceId, serviceId));
      if (stops.length === 0) return [];
      return await tx.insert(servicePickupRoutePoints).values(
        stops.map((stop, i) => ({
          serviceId,
          position: i + 1,
          name: stop.name,
          latitude: stop.latitude === null ? null : String(stop.latitude),
          longitude: stop.longitude === null ? null : String(stop.longitude),
        })),
      ).returning();
    });
  }

  // ── B1 travel-surcharge ZONE tiers (docs/DECISIONS.md ruling 81) ────────────────────────────
  // Read path: the service's surcharge rings, smallest radius first (the resolver expects and
  // re-sorts either way, but returning ordered keeps the owner UI honest).
  async getServiceSurchargeTiers(serviceId: string): Promise<ServiceSurchargeTier[]> {
    return await db.select().from(serviceSurchargeTiers)
      .where(eq(serviceSurchargeTiers.serviceId, serviceId))
      .orderBy(serviceSurchargeTiers.position);
  }

  // Replace-list write (ruling 81; the route-points precedent). The owner submits the full ordered
  // list of rings and the server derives 1-based positions from array order (never client-numbered).
  // Atomic delete+insert under a parent-row lock so a failed save can't half-replace and two parallel
  // saves can't collide on the (service_id, position) UNIQUE. radius_km/fee arrive already validated
  // (both present, non-negative) from the route's allowlist parse.
  async getSurchargeTiersByServiceIds(serviceIds: string[]): Promise<ServiceSurchargeTier[]> {
    if (serviceIds.length === 0) return [];
    return await db.select().from(serviceSurchargeTiers)
      .where(inArray(serviceSurchargeTiers.serviceId, serviceIds))
      .orderBy(serviceSurchargeTiers.serviceId, serviceSurchargeTiers.position);
  }

  async replaceServiceSurchargeTiers(
    serviceId: string,
    tiers: Array<{ radiusKm: number; fee: number }>,
  ): Promise<ServiceSurchargeTier[]> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(serviceSurchargeTiers).where(eq(serviceSurchargeTiers.serviceId, serviceId));
      if (tiers.length === 0) return [];
      return await tx.insert(serviceSurchargeTiers).values(
        tiers.map((t, i) => ({
          serviceId,
          position: i + 1,
          radiusKm: String(t.radiusKm),
          fee: String(t.fee),
        })),
      ).returning();
    });
  }

  // ── S7 availability model (DECISIONS.md ledger 102, migration 210) ─────────────────────────
  // Three replace-list tables on the route-points/surcharge-tiers pattern: atomic delete+insert
  // under a parent-row lock so a failed save can't half-replace and two parallel saves can't
  // collide. UNLIKE route-points/surcharge-tiers these are natural-key UNIQUE (no `position`
  // column — a weekly grid and a set of date ranges/blackouts have no inherent order), so no
  // position is derived here; the caller-supplied array order becomes insertion order only.

  async getServiceAvailabilityPatterns(serviceId: string): Promise<ServiceAvailabilityPattern[]> {
    return await db.select().from(serviceAvailabilityPatterns)
      .where(eq(serviceAvailabilityPatterns.serviceId, serviceId))
      .orderBy(serviceAvailabilityPatterns.dayOfWeek, serviceAvailabilityPatterns.startTime);
  }

  async replaceServiceAvailabilityPatterns(
    serviceId: string,
    patterns: Array<{ dayOfWeek: number; startTime: string; endTime: string; capacity: number }>,
  ): Promise<ServiceAvailabilityPattern[]> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(serviceAvailabilityPatterns).where(eq(serviceAvailabilityPatterns.serviceId, serviceId));
      if (patterns.length === 0) return [];
      return await tx.insert(serviceAvailabilityPatterns).values(
        patterns.map((p) => ({
          serviceId,
          dayOfWeek: p.dayOfWeek,
          startTime: p.startTime,
          endTime: p.endTime,
          capacity: p.capacity,
        })),
      ).returning();
    });
  }

  async getServiceDateRanges(serviceId: string): Promise<ServiceDateRange[]> {
    return await db.select().from(serviceDateRanges)
      .where(eq(serviceDateRanges.serviceId, serviceId))
      .orderBy(serviceDateRanges.startDate);
  }

  async replaceServiceDateRanges(
    serviceId: string,
    ranges: Array<{ startDate: string; endDate: string; nightlyPrice: number | null; capacity: number }>,
  ): Promise<ServiceDateRange[]> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(serviceDateRanges).where(eq(serviceDateRanges.serviceId, serviceId));
      if (ranges.length === 0) return [];
      return await tx.insert(serviceDateRanges).values(
        ranges.map((r) => ({
          serviceId,
          startDate: r.startDate,
          endDate: r.endDate,
          nightlyPrice: r.nightlyPrice === null ? null : String(r.nightlyPrice),
          capacity: r.capacity,
        })),
      ).returning();
    });
  }

  async getServiceAvailabilityBlackouts(serviceId: string): Promise<ServiceAvailabilityBlackout[]> {
    return await db.select().from(serviceAvailabilityBlackouts)
      .where(eq(serviceAvailabilityBlackouts.serviceId, serviceId))
      .orderBy(serviceAvailabilityBlackouts.startDate);
  }

  async replaceServiceAvailabilityBlackouts(
    serviceId: string,
    blackouts: Array<{ startDate: string; endDate: string; reason: string | null }>,
  ): Promise<ServiceAvailabilityBlackout[]> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM provider_services WHERE id = ${serviceId} FOR UPDATE`);
      await tx.delete(serviceAvailabilityBlackouts).where(eq(serviceAvailabilityBlackouts.serviceId, serviceId));
      if (blackouts.length === 0) return [];
      return await tx.insert(serviceAvailabilityBlackouts).values(
        blackouts.map((b) => ({
          serviceId,
          startDate: b.startDate,
          endDate: b.endDate,
          reason: b.reason,
        })),
      ).returning();
    });
  }

  // ── D9 attestations (docs/DECISIONS.md ruling 62's D9 clause, executed by ruling 67) ───────
  // Read path: every affirmation on record for a service, oldest first. The APPLICABILITY of a
  // key is never stored — it is re-derived from the live row by
  // shared/service-attestations.ts on every read, so a listing that changes delivery method
  // does not carry a stale "applies to you" claim (§13).
  async getServiceAttestations(serviceId: string): Promise<ServiceAttestation[]> {
    return await db.select().from(serviceAttestations)
      .where(eq(serviceAttestations.serviceId, serviceId))
      .orderBy(serviceAttestations.affirmedAt);
  }

  // Write path: APPEND-ONLY affirmation record. `affirmedAt` and `affirmedBy` are stamped HERE,
  // server-side, from the session user the route resolved — a client-supplied timestamp or user
  // id never reaches a row (§14/§19), and there is no code path in this file that can update or
  // delete one. Idempotency is structural: ON CONFLICT DO NOTHING against the
  // (service_id, attestation_key) UNIQUE means a re-affirm keeps the FIRST affirmation's
  // timestamp rather than silently back-dating or re-dating the record. The keys arrive already
  // intersected with the SERVER-derived applicable set by the route; this layer is the strip
  // that covers every other caller (the §18 two-layer placement rationale).
  async affirmServiceAttestations(serviceId: string, keys: string[], affirmedBy: string): Promise<ServiceAttestation[]> {
    const unique = Array.from(new Set(keys));
    if (unique.length === 0) return await this.getServiceAttestations(serviceId);
    await db.insert(serviceAttestations)
      .values(unique.map((attestationKey) => ({
        serviceId,
        attestationKey,
        affirmedAt: new Date(),
        affirmedBy,
      })))
      .onConflictDoNothing({
        target: [serviceAttestations.serviceId, serviceAttestations.attestationKey],
      });
    return await this.getServiceAttestations(serviceId);
  }

  // ── Ruling 60 Phase B — provider CONTENT translation (service_translations) ─────────────────
  // Read one locale's row (owner console edit surface + traveler read both use it). Returns
  // undefined when the provider has never authored a translation for that locale — the caller
  // (traveler read) then serves the ORIGINAL with an honest "shown in English" label (§13),
  // never a silent or fabricated translation.
  async getServiceTranslation(serviceId: string, locale: string): Promise<ServiceTranslation | undefined> {
    const [row] = await db.select().from(serviceTranslations)
      .where(and(eq(serviceTranslations.serviceId, serviceId), eq(serviceTranslations.locale, locale)))
      .limit(1);
    return row;
  }

  // Every locale on record for a service (owner console: list what's translated / drafted).
  async getServiceTranslations(serviceId: string): Promise<ServiceTranslation[]> {
    return await db.select().from(serviceTranslations)
      .where(eq(serviceTranslations.serviceId, serviceId))
      .orderBy(serviceTranslations.locale);
  }

  // Replace-for-locale upsert (the route-points/dmo-extracted-places replace-list precedent,
  // applied per (service, locale)). `status`, `source` and `updatedBy` are stamped HERE from
  // arguments the route derived server-side — a client-supplied status/source/updatedBy/timestamp
  // never reaches a row (§14/§19; the strip lives at the storage layer too, so every caller is
  // covered — the §18 two-layer placement). `updatedAt` is set server-side on every write.
  async upsertServiceTranslation(input: {
    serviceId: string;
    locale: string;
    content: { serviceName: string | null; shortDescription: string | null; description: string | null; meetingPoint: string | null };
    status: "draft" | "approved";
    source: "human" | "ai_draft";
    updatedBy: string;
  }): Promise<ServiceTranslation> {
    const now = new Date();
    const [row] = await db.insert(serviceTranslations)
      .values({
        serviceId: input.serviceId,
        locale: input.locale,
        serviceName: input.content.serviceName,
        shortDescription: input.content.shortDescription,
        description: input.content.description,
        meetingPoint: input.content.meetingPoint,
        status: input.status,
        source: input.source,
        updatedBy: input.updatedBy,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [serviceTranslations.serviceId, serviceTranslations.locale],
        set: {
          serviceName: input.content.serviceName,
          shortDescription: input.content.shortDescription,
          description: input.content.description,
          meetingPoint: input.content.meetingPoint,
          status: input.status,
          source: input.source,
          updatedBy: input.updatedBy,
          updatedAt: now,
        },
      })
      .returning();
    return row;
  }

  // Provider approval of an existing (typically ai_draft) row: flips status→'approved',
  // source→'human' (the provider owns the reviewed text now), server-stamped updatedBy/updatedAt.
  // Content is untouched — approval is a review gate, not a rewrite. Returns undefined if no row
  // exists for that locale (nothing to approve).
  async approveServiceTranslation(serviceId: string, locale: string, updatedBy: string): Promise<ServiceTranslation | undefined> {
    const [row] = await db.update(serviceTranslations)
      .set({ status: "approved", source: "human", updatedBy, updatedAt: new Date() })
      .where(and(eq(serviceTranslations.serviceId, serviceId), eq(serviceTranslations.locale, locale)))
      .returning();
    return row;
  }

  async createProviderService(service: InsertProviderService & { userId: string; createdVia?: string; sourceRef?: string | null }): Promise<ProviderService> {
    // EX-2 layer 2 (docs/testing/EXPERT_UX_WALKTHROUGH.md): a NEGATIVE price never reaches a row —
    // the schema floor is layer 1, but this backstop lives here so every caller is covered (the
    // same placement rationale as the approval-lifecycle clamp below). Zero stays legal at the
    // storage layer: it is the price-not-set draft state; "no zero-price listing goes LIVE" is the
    // route-level publish gate.
    if (service.price != null && !(Number.isFinite(Number(service.price)) && Number(service.price) >= 0)) {
      throw new Error(`createProviderService: price must be a non-negative number, got "${service.price}"`);
    }
    // Locked Decision 56 layer 2: a price basis outside the app-enforced set never reaches a row
    // from any caller (the column has no DB CHECK — publish-trap posture). NULL/absent is legal.
    assertPriceBasisValue((service as any).priceBasis, "createProviderService");
    const trackingNumber = await this.generateTrackingNumber('TRV');
    // F2 born-state clamp (approval lifecycle D1a): a create can NEVER produce an approved listing.
    // `insertProviderServiceSchema` OMITS approvalStatus (§19). The create route re-admits only
    // `saveIntent: "draft"` (`shared/listing-save-intent.ts`) and passes `approvalStatus: "draft"`
    // here. An explicit 'draft' is honored. Everything else — including a client-sent
    // 'approved'/'rejected' that somehow arrived, or an omitted value — is forced to 'submitted'
    // (the review-queue entry state). Never trust the client for approval; approval only happens
    // via the admin queue (/api/admin/provider-services approve/reject).
    const bornApprovalStatus = (service as any).approvalStatus === 'draft' ? 'draft' : 'submitted';

    // §14 posture applied to catalog linkage (§17 offering-first provider create): a client-sent
    // serviceOfferingTypeId is a raw id, never verified server-side until now — clamp to null if it
    // doesn't resolve against the live catalog rather than trust it blind (the same defensive posture
    // as createServiceProviderForm's offeringTypeKey clamp, just by id instead of by key).
    let serviceOfferingTypeId = (service as any).serviceOfferingTypeId ?? null;
    if (serviceOfferingTypeId) {
      const [known] = await db.select({ id: serviceOfferingTypes.id })
        .from(serviceOfferingTypes)
        .where(eq(serviceOfferingTypes.id, serviceOfferingTypeId));
      if (!known) serviceOfferingTypeId = null;
    }

    // ── MI-1 layer 2: revenueShareRate is DERIVED, never accepted ────────────────────────────
    // `insertProviderServiceSchema` now omits it (layer 1), but the strip lives here too so every
    // caller is covered — the same reasoning as the approval-lifecycle strip in
    // updateProviderService below. The column previously took whatever the request body carried
    // and won as "the final override" over the fee_bands split at the real Stripe charge.
    const derivedShareRate = await this.deriveServiceRevenueShareRate(
      service.userId,
      (service as any).categoryId ?? null,
    );
    // Ruling 112 Q8 (§19): the edit-split rail's own state can never be born from a client body.
    // Creation provenance (2026-08-23-provenance-creation): created_via/source_ref are stamped
    // EXPLICITLY below (omitted from the insert schema — never client-set), defaulting to 'wizard'
    // (this is the ServiceForm's create path; other rails pass their own via the opts).
    // §PS18-completeness-guard (2026-08-29-privileged-field-completeness): submittedAt/reviewedAt/
    // reviewedBy/rejectionReason are the CREATE half of the same approval-lifecycle family as
    // approvalStatus (clamped explicitly below) — this table had NO strip for these four on
    // create at all (unlike updateProviderService, which already dropped them), so a client POST
    // could self-attribute a fabricated "reviewed by ___" / rejection reason onto their own
    // brand-new submitted listing. Stripped here so every caller is covered, same placement as
    // the revenueShareRate strip above.
    const {
      revenueShareRate: _clientRate, pendingChanges: _pcCreate, editReviewStatus: _ersCreate,
      createdVia: _cvOpt, sourceRef: _srOpt,
      submittedAt: _saCreate, reviewedAt: _raCreate, reviewedBy: _rbCreate, rejectionReason: _rrCreate,
      ...serviceWithoutRate
    } = service as Record<string, unknown>;

    const [newService] = await db.insert(providerServices)
      .values({
        ...(serviceWithoutRate as any),
        approvalStatus: bornApprovalStatus,
        serviceOfferingTypeId,
        trackingNumber,
        createdVia: (service.createdVia as string | undefined) ?? "wizard",
        sourceRef: (service.sourceRef as string | null | undefined) ?? null,
        // null ⇒ the resolver was unreachable; leave the column to its DB default rather than
        // invent a rate. `safeParseRate` at checkout then falls through to the live band anyway.
        ...(derivedShareRate === null ? {} : { revenueShareRate: String(derivedShareRate) }),
      })
      .returning();
    
    // Auto-register in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'service',
      contentId: newService.id,
      ownerId: newService.userId,
      title: newService.serviceName,
      status: newService.status === 'draft' ? 'draft' : 'published',
      metadata: { serviceType: newService.serviceType, categoryId: newService.categoryId, subcategoryId: newService.subcategoryId ?? null },
    });
    
    return newService;
  }

  /**
   * MI-1 (ruling 42): resolve a provider service's owner share from `fee_bands` — the ONLY source a
   * rate may come from (§8). Mirrors the /api/checkout per-item resolution exactly by delegating to
   * `resolveServiceOwnerShareRate`, which delegates to `resolveCommissionRates`; the owner's role is
   * read from the DB (never from the request) so a provider-owned listing lands on the provider band.
   * Returns null when the rate cannot be resolved — the caller then leaves the column untouched.
   */
  private async deriveServiceRevenueShareRate(
    ownerUserId: string | null | undefined,
    categoryId: string | null,
  ): Promise<number | null> {
    try {
      let ownerIsProvider = false;
      if (ownerUserId) {
        const [ownerRow] = await db
          .select({ role: users.role })
          .from(users)
          .where(eq(users.id, ownerUserId))
          .limit(1);
        ownerIsProvider = isProviderRole(ownerRow?.role);
      }
      // ── 1C retirement of the provider-lane snapshot (docs/DECISIONS.md ruling 71) ─────────────
      // Provider-lane rows no longer carry a STAMPED `revenueShareRate`. Their charge path now
      // resolves the D1 category band (ruling 69 D6 / ruling 71 Step 1), which OUTRANKS this
      // snapshot as a first operand — so stamping one only leaves a stale value that an admin band
      // edit can no longer move. Leave the column NULL (the caller omits it → the nullable column's
      // NULL default) and let `pickOwnerShareRate` resolve the band live at charge time. Expert-lane
      // rows keep their derived stamp below — no D1 provider band exists for them, so the snapshot is
      // still their legacy operand (and a NULL there would simply fall through to the same band).
      // This stops STAMPING a derived value only; the §18 input strip in createProviderService /
      // updateProviderService that REJECTS a client-sent value is untouched (§18 rule 3 — a field
      // with no consumer is still stripped). Existing non-NULL provider rows are NOT backfilled
      // (publish-trap posture); Step 1 already made them inert.
      if (ownerIsProvider) return null;
      let feeCategory: string | null = null;
      if (categoryId) {
        const rows = await this.getServiceCategorySlugsByIds([categoryId]);
        feeCategory = rows[0]?.slug ?? null;
      }
      return await resolveServiceOwnerShareRate({
        ownerUserId: ownerUserId ?? null,
        ownerIsProvider,
        feeCategory,
      });
    } catch (err) {
      console.warn("[storage] Failed to resolve service owner share rate — returning null:", err);
      return null;
    }
  }

  // ── Ruling 112 Q8 (CLAUDE.md §23) — the edit-split rail's writers ──────────────────────────
  // These are the ONLY writers of pending_changes/edit_review_status (the §19 strips above and
  // in createProviderService keep every client rail out). stage MERGES so a second identity edit
  // while one waits doesn't lose the first; apply/discard are atomic conditionals on
  // edit_review_status='pending' — a double admin click or an apply/discard race is exactly one
  // effect, the loser a no-op (§15 posture applied to a non-money transition).
  async stagePendingChanges(serviceId: string, patch: Record<string, unknown>): Promise<ProviderService | undefined> {
    const existing = await this.getProviderServiceById(serviceId);
    if (!existing) return undefined;
    const merged = { ...((existing as any).pendingChanges ?? {}), ...patch };
    const [row] = await db.update(providerServices)
      .set({ pendingChanges: merged, editReviewStatus: "pending", updatedAt: new Date() } as any)
      .where(eq(providerServices.id, serviceId))
      .returning();
    return row;
  }

  async applyPendingChanges(serviceId: string, adminId: string): Promise<ProviderService | undefined> {
    const existing = await this.getProviderServiceById(serviceId);
    const staged = (existing as any)?.pendingChanges as Record<string, unknown> | null | undefined;
    if (!existing || !staged || Object.keys(staged).length === 0) return undefined;
    // The staged patch was validated at stage time by the same insertProviderServiceSchema the
    // live PATCH uses; privileged keys can never be in it (the split only stages the identity
    // allowlist). Column changes + the clear land in ONE conditional update; the reserved
    // __routePoints key (a staged route-addition, Q8's "adding a route where there was none")
    // is applied through the route's ONE writer, replaceServiceRoutePoints — never a second
    // child-row write path (ruling 22 posture) — and only after the conditional update won.
    const { __routePoints: stagedRoute, ...columnPatch } = staged as Record<string, unknown>;
    const [row] = await db.update(providerServices)
      .set({
        ...(columnPatch as any),
        pendingChanges: null,
        editReviewStatus: null,
        reviewedAt: new Date(),
        reviewedBy: adminId,
        updatedAt: new Date(),
      } as any)
      .where(and(eq(providerServices.id, serviceId), eq(providerServices.editReviewStatus as any, "pending")))
      .returning();
    if (row && Array.isArray(stagedRoute) && stagedRoute.length > 0) {
      await this.replaceServiceRoutePoints(serviceId, stagedRoute as Array<{ name: string; latitude: number | null; longitude: number | null }>);
    }
    return row;
  }

  async discardPendingChanges(serviceId: string): Promise<ProviderService | undefined> {
    const [row] = await db.update(providerServices)
      .set({ pendingChanges: null, editReviewStatus: null, updatedAt: new Date() } as any)
      .where(and(eq(providerServices.id, serviceId), eq(providerServices.editReviewStatus as any, "pending")))
      .returning();
    return row;
  }

  async getEditReviewServiceListings(): Promise<(ProviderServiceListing & { editReview: true; pendingChanges: Record<string, unknown> })[]> {
    const rows = await db.select().from(providerServices)
      .where(eq(providerServices.editReviewStatus as any, "pending"))
      .orderBy(desc(providerServices.updatedAt));
    return rows.map((r) => ({
      ...this.mapProviderServiceToListing(r),
      editReview: true as const,
      pendingChanges: ((r as any).pendingChanges ?? {}) as Record<string, unknown>,
    }));
  }

  async updateProviderService(id: string, updates: Partial<InsertProviderService>): Promise<ProviderService | undefined> {
    // EX-2 layer 2, UPDATE half — same backstop as createProviderService: negative price never
    // reaches a row from any caller. Zero allowed (draft state); publish gating is the route's job.
    if (updates.price != null && !(Number.isFinite(Number(updates.price)) && Number(updates.price) >= 0)) {
      throw new Error(`updateProviderService: price must be a non-negative number, got "${updates.price}"`);
    }
    assertPriceBasisValue((updates as any).priceBasis, "updateProviderService");
    // ── D1a/F2: the approval lifecycle is NOT self-settable on the update path ──────────────
    // Found by the adversarial suite (scripts/journeys/adversarial-money-access.mjs, case C16b):
    // `PATCH /api/provider/services/:id` parses the body with `insertProviderServiceSchema
    // .partial()`, which INCLUDES `approvalStatus` — so an owner could PATCH
    // {approvalStatus:"approved"} on their own `submitted` listing and publish it to the public
    // marketplace, bypassing the admin queue entirely (verified live: row flipped, then surfaced
    // on the public detail endpoint). CLAUDE.md §1's F2 clamp covered only createProviderService
    // — the CREATE path — so this was the same mass-assign hole one door over.
    // Stripped here in STORAGE (not the route) so every caller is covered. The real admin
    // approve/reject path is unaffected: it uses its own dedicated `db.update(...).set({
    // approvalStatus })` writers below, never this generic updater.
    // MI-1 layer 2, UPDATE half (ruling 42). The audit found `revenueShareRate` stripped on NEITHER
    // the create-clamp nor the update-strip; the update path was the easier of the two to reach,
    // since `insertProviderServiceSchema.partial()` let a single-field PATCH set nothing but the
    // commission split on an already-approved listing. Stripped in STORAGE, not the route, so every
    // caller is covered — same placement rationale as the approval-lifecycle strip.
    // D8/ruling 66 layer 2 — `deliverableUploadedAt` is STRIP-AND-DERIVE, same §18 shape as the
    // two above. It is a MONEY-TIMER field (it is the clock the pdf auto-complete's undownloaded
    // arm measures from), so a client must never be able to set it: a backdated value would fire
    // the completion timer — and mint the held earning — on a booking whose deliverable never
    // existed. Stripped here in STORAGE so every caller is covered, and DERIVED below from the
    // one fact the server observes: the deliverable value actually changing.
    // Ruling 112 Q8 (§19 layer 2): pending_changes/edit_review_status are the edit-split rail's
    // own state — written only by the PATCH handler's field split and the admin apply/discard
    // writers, never by any generic caller. Stripped here so the internal `as any` callers a
    // type-level omit cannot reach are covered too.
    const {
      approvalStatus: _as, submittedAt: _sa, reviewedAt: _ra, reviewedBy: _rb,
      rejectionReason: _rr, userId: _uid, revenueShareRate: _rsr, deliverableUploadedAt: _dua,
      pendingChanges: _pc, editReviewStatus: _ers,
      // Slice 0 (migration 444): the staff approval stamp is written only by staff-signoff.service.
      staffApprovedAt: _sta, staffApprovedBy: _stb,
      ...safeUpdates
    } = updates as Record<string, unknown>;
    // P0-1 layer 2, the NEVER-CLOBBER guard, placed in STORAGE for the same reason as the strips
    // above: every caller is covered, including the internal `as any` ones. A `serviceImage` that
    // is the cover PROXY PATH is not a cover value at all (shared/listing-cover.ts) - it is what
    // the normalized read hands a client, so handing it back says "unchanged". Stored, it would
    // overwrite the `covers:<key>` reference with a string neither the proxy route nor any
    // renderer can resolve, orphaning the uploaded bytes and 404ing the listing's cover. The key
    // is DROPPED, so the stored value survives; a real URL is not this shape and still replaces it.
    if (
      Object.prototype.hasOwnProperty.call(safeUpdates, 'serviceImage') &&
      coverValueIsServerDerived((safeUpdates as Record<string, unknown>).serviceImage)
    ) {
      const named = coverProxyServiceId((safeUpdates as Record<string, unknown>).serviceImage);
      // Two different mistakes, said apart (CLAUDE.md 13): a form round trip, or a path naming
      // some OTHER listing. Both are refused; only the first is routine.
      console.warn(
        named === id
          ? `[P0-1] updateProviderService(${id}): dropped a serviceImage that was this listing's own cover proxy path - the stored cover is kept unchanged.`
          : `[P0-1] updateProviderService(${id}): dropped a serviceImage that was the cover proxy path of listing ${named} - a proxy path is never a storable cover value.`,
      );
      delete (safeUpdates as Record<string, unknown>).serviceImage;
    }
    let patch: Partial<InsertProviderService> = safeUpdates as Partial<InsertProviderService>;
    // Derive: stamp the delivery clock only when the deliverable value CHANGES to a non-empty
    // one. Re-saving the same value on an unrelated listing edit must not restamp (that would
    // silently push every open booking's undownloaded timer out); clearing it must not stamp.
    if (Object.prototype.hasOwnProperty.call(safeUpdates, 'serviceFile')) {
      const nextFile = String((safeUpdates as any).serviceFile ?? '').trim();
      if (nextFile) {
        const prior = await this.getProviderServiceById(id);
        if (String(prior?.serviceFile ?? '').trim() !== nextFile) {
          (patch as any).deliverableUploadedAt = new Date();
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'serviceOfferingTypeId') && (updates as any).serviceOfferingTypeId) {
      const [known] = await db.select({ id: serviceOfferingTypes.id })
        .from(serviceOfferingTypes)
        .where(eq(serviceOfferingTypes.id, (updates as any).serviceOfferingTypeId));
      if (!known) patch = { ...safeUpdates, serviceOfferingTypeId: null as any } as Partial<InsertProviderService>;
    }
    // A patch whose every key was stripped is a NO-OP, not an error. Drizzle's `.set({})` throws
    // "No values to set", which would surface as a 500 on a PATCH that legitimately contained
    // nothing but privileged fields — e.g. `{revenueShareRate}` alone, now that MI-1 strips it, or
    // `{approvalStatus}` alone, which had the same latent shape before this lane. Answer with the
    // unchanged row: the request asked for nothing the caller is allowed to change, and got it.
    if (Object.keys(patch as Record<string, unknown>).length === 0) {
      return await this.getProviderServiceById(id);
    }
    // Slice 0 (LD 23): an identity edit before the owner's sign-off clears the staff approval stamp — the approval was
    // of the row as it stood. A listing not waiting for sign-off is unaffected (the WHERE is the guard).
    const touchesIdentity = IDENTITY_EDIT_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(patch, k));
    if (touchesIdentity) {
      (patch as any).staffApprovedAt = sql`CASE WHEN ${providerServices.approvalStatus} = 'submitted' THEN NULL ELSE ${providerServices.staffApprovedAt} END`;
      (patch as any).staffApprovedBy = sql`CASE WHEN ${providerServices.approvalStatus} = 'submitted' THEN NULL ELSE ${providerServices.staffApprovedBy} END`;
    }
    const [updated] = await db.update(providerServices)
      .set(patch)
      .where(eq(providerServices.id, id))
      .returning();
    return updated;
  }

  async deleteProviderService(id: string): Promise<void> {
    // Financial-history guard: suspend instead of delete when bookings reference the row
    // (service_bookings.service_id is ON DELETE CASCADE — see service-delete-guard).
    await guardedDeleteProviderService(id);
  }

  async upsertProviderNeighborhoodCoverage(providerId: string, categoryKey: string, neighborhoodSlugs: string[]): Promise<void> {
    if (!categoryKey) return;
    await db.transaction(async (tx) => {
      await tx.delete(providerNeighborhoodCoverage).where(
        and(
          eq(providerNeighborhoodCoverage.providerId, providerId),
          eq(providerNeighborhoodCoverage.categoryKey, categoryKey)
        )
      );
      if (neighborhoodSlugs.length === 0) return;
      const resolved = await tx
        .select({ id: cityNeighborhoods.id, slug: cityNeighborhoods.slug })
        .from(cityNeighborhoods)
        .where(inArray(cityNeighborhoods.slug, neighborhoodSlugs));
      if (resolved.length === 0) return;
      const slugOrder = new Map(neighborhoodSlugs.map((s, i) => [s, i]));
      const sorted = resolved.sort((a, b) => (slugOrder.get(a.slug) ?? 99) - (slugOrder.get(b.slug) ?? 99));
      await tx.insert(providerNeighborhoodCoverage).values(
        sorted.map((n, idx) => ({
          providerId,
          neighborhoodId: n.id,
          categoryKey,
          isPrimary: idx === 0,
          sortOrder: idx,
        }))
      );
    });
  }

  // Service Categories
  async getServiceCategories(type?: string): Promise<ServiceCategory[]> {
    if (type) {
      return await db.select().from(serviceCategories).where(eq(serviceCategories.categoryType, type)).orderBy(serviceCategories.sortOrder);
    }
    return await db.select().from(serviceCategories).orderBy(serviceCategories.sortOrder);
  }

  async getServiceCategoryById(id: string): Promise<ServiceCategory | undefined> {
    const [category] = await db.select().from(serviceCategories).where(eq(serviceCategories.id, id));
    return category;
  }

  async getServiceCategoryBySlug(slug: string): Promise<ServiceCategory | undefined> {
    const [category] = await db.select().from(serviceCategories).where(eq(serviceCategories.slug, slug));
    return category;
  }

  async getCategoryFieldSchema(categoryKey: string): Promise<any[]> {
    const rows = await db.execute(
      sql`SELECT id, category_key, field_key, label, type, required, options, sort_order, default_price_type
          FROM category_field_schema
          WHERE category_key = ${categoryKey}
          ORDER BY sort_order ASC`
    );
    return (rows.rows ?? []).map((r: any) => ({
      id: r.id,
      categoryKey: r.category_key,
      fieldKey: r.field_key,
      label: r.label,
      type: r.type,
      required: r.required,
      options: r.options,
      sortOrder: r.sort_order,
      defaultPriceType: r.default_price_type ?? null,
    }));
  }

  async createServiceCategory(category: InsertServiceCategory): Promise<ServiceCategory> {
    const slug = category.slug || category.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const [newCategory] = await db.insert(serviceCategories).values({ ...category, slug }).returning();
    return newCategory;
  }

  async updateServiceCategory(id: string, updates: Partial<InsertServiceCategory>): Promise<ServiceCategory | undefined> {
    const [updated] = await db.update(serviceCategories)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(serviceCategories.id, id))
      .returning();
    return updated;
  }

  async deleteServiceCategory(id: string): Promise<void> {
    await db.delete(serviceCategories).where(eq(serviceCategories.id, id));
  }

  async getServiceSubcategories(categoryId: string): Promise<ServiceSubcategory[]> {
    return await db.select().from(serviceSubcategories)
      .where(eq(serviceSubcategories.categoryId, categoryId))
      .orderBy(serviceSubcategories.sortOrder);
  }

  async getAllServiceSubcategories(): Promise<ServiceSubcategory[]> {
    return await db.select().from(serviceSubcategories).orderBy(serviceSubcategories.sortOrder);
  }

  async createServiceSubcategory(subcategory: InsertServiceSubcategory): Promise<ServiceSubcategory> {
    const [newSubcategory] = await db.insert(serviceSubcategories).values(subcategory).returning();
    return newSubcategory;
  }

  async updateServiceSubcategory(id: string, updates: Partial<InsertServiceSubcategory>): Promise<ServiceSubcategory | undefined> {
    const [updated] = await db.update(serviceSubcategories)
      .set(updates)
      .where(eq(serviceSubcategories.id, id))
      .returning();
    return updated;
  }

  async deleteServiceSubcategory(id: string): Promise<void> {
    await db.delete(serviceSubcategories).where(eq(serviceSubcategories.id, id));
  }

  // FAQs
  async getFAQs(category?: string): Promise<FAQ[]> {
    if (category) {
      return await db.select().from(faqs).where(eq(faqs.category, category));
    }
    return await db.select().from(faqs);
  }

  async createFAQ(faq: InsertFAQ): Promise<FAQ> {
    const [newFAQ] = await db.insert(faqs).values(faq).returning();
    return newFAQ;
  }

  async updateFAQ(id: string, updates: Partial<InsertFAQ>): Promise<FAQ | undefined> {
    const [updated] = await db.update(faqs)
      .set(updates)
      .where(eq(faqs.id, id))
      .returning();
    return updated;
  }

  async deleteFAQ(id: string): Promise<void> {
    await db.delete(faqs).where(eq(faqs.id, id));
  }

  // Wallets
  async getWallet(userId: string): Promise<Wallet | undefined> {
    const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, userId));
    return wallet;
  }

  async getOrCreateWallet(userId: string): Promise<Wallet> {
    let wallet = await this.getWallet(userId);
    if (!wallet) {
      const [newWallet] = await db.insert(wallets).values({ userId, credits: 0 }).returning();
      wallet = newWallet;
    }
    return wallet;
  }

  async addCredits(userId: string, amount: number, description: string, referenceId?: string): Promise<CreditTransaction> {
    const wallet = await this.getOrCreateWallet(userId);
    
    await db.update(wallets)
      .set({ credits: (wallet.credits || 0) + amount, updatedAt: new Date() })
      .where(eq(wallets.id, wallet.id));
    
    const [transaction] = await db.insert(creditTransactions).values({
      walletId: wallet.id,
      amount,
      transactionType: "credit",
      description,
      referenceId
    }).returning();
    
    return transaction;
  }

  async deductCredits(userId: string, amount: number, description: string, referenceId?: string): Promise<CreditTransaction | null> {
    const wallet = await this.getOrCreateWallet(userId);
    
    if ((wallet.credits || 0) < amount) {
      return null;
    }
    
    await db.update(wallets)
      .set({ credits: (wallet.credits || 0) - amount, updatedAt: new Date() })
      .where(eq(wallets.id, wallet.id));
    
    const [transaction] = await db.insert(creditTransactions).values({
      walletId: wallet.id,
      amount,
      transactionType: "debit",
      description,
      referenceId
    }).returning();
    
    return transaction;
  }

  async getCreditTransactions(walletId: string): Promise<CreditTransaction[]> {
    return await db.select().from(creditTransactions).where(eq(creditTransactions.walletId, walletId));
  }

  // Service Templates
  async getServiceTemplates(categoryId?: string): Promise<ServiceTemplate[]> {
    if (categoryId) {
      return await db.select().from(serviceTemplates)
        .where(and(eq(serviceTemplates.categoryId, categoryId), eq(serviceTemplates.isActive, true)))
        .orderBy(serviceTemplates.sortOrder);
    }
    return await db.select().from(serviceTemplates).where(eq(serviceTemplates.isActive, true)).orderBy(serviceTemplates.sortOrder);
  }

  async getServiceTemplate(id: string): Promise<ServiceTemplate | undefined> {
    const [template] = await db.select().from(serviceTemplates).where(eq(serviceTemplates.id, id));
    return template;
  }

  async createServiceTemplate(template: InsertServiceTemplate): Promise<ServiceTemplate> {
    const [newTemplate] = await db.insert(serviceTemplates).values(template).returning();
    return newTemplate;
  }

  async updateServiceTemplate(id: string, updates: Partial<InsertServiceTemplate>): Promise<ServiceTemplate | undefined> {
    const [updated] = await db.update(serviceTemplates)
      .set(updates)
      .where(eq(serviceTemplates.id, id))
      .returning();
    return updated;
  }

  async deleteServiceTemplate(id: string): Promise<void> {
    await db.update(serviceTemplates).set({ isActive: false }).where(eq(serviceTemplates.id, id));
  }

  // Enhanced Provider Services
  async getProviderServiceById(id: string): Promise<ProviderService | undefined> {
    const [service] = await db.select().from(providerServices).where(eq(providerServices.id, id));
    return service ? DatabaseStorage.normalizeServiceImage(service) : undefined;
  }

  // Internal raw read — skips cover-image normalization so the upload handler and
  // proxy endpoint can see the opaque `covers:${key}` reference directly. Never use
  // this outside those two routes; all other callers should go through getProviderServiceById.
  async getProviderServiceByIdRaw(id: string): Promise<ProviderService | undefined> {
    const [service] = await db.select().from(providerServices).where(eq(providerServices.id, id));
    return service;
  }

  async getProviderServicesByStatus(userId: string, status?: string): Promise<ProviderService[]> {
    if (status) {
      const rows = await db.select().from(providerServices)
        .where(and(eq(providerServices.userId, userId), eq(providerServices.status, status)))
        .orderBy(desc(providerServices.createdAt));
      return rows.map(DatabaseStorage.normalizeServiceImage);
    }
    const rows = await db.select().from(providerServices)
      .where(eq(providerServices.userId, userId))
      .orderBy(desc(providerServices.createdAt));
    return rows.map(DatabaseStorage.normalizeServiceImage);
  }

  async getAllActiveServices(categoryId?: string, location?: string, serviceType?: string): Promise<ProviderService[]> {
    // F2 public read-gate: only approved listings surface to public browse (never a submitted/draft one).
    // CN-1c: an optional serviceType narrows that same gate. It does not change the bookings order below.
    let conditions = [
      eq(providerServices.status, "active"),
      eq(providerServices.approvalStatus, "approved"),
      // The concierge pool account's listings are never public (ledger `2026-10-06-pool-listings-not-public`).
      await notConciergePoolListingSql(providerServices.userId),
      // SH-1 item 12: a test account's listings are never public (server/services/test-account.ts).
      notTestOwnerListingSql(providerServices.userId),
      // A pending applicant's listing stays private even if the row is approved and active.
      publicListingOwnerSql(providerServices.userId),
      // TC-3 catalog rides surface only as rides, never in browse (ledger `2026-10-11-tc3-ride-seed`).
      notRideListingSql(providerServices.id),
    ];
    if (categoryId) {
      conditions.push(eq(providerServices.categoryId, categoryId));
    }
    if (location) {
      // #1385: whole-city match, never a substring (server/utils/location-filter-sql.ts).
      const match = listingLocationMatches(location, providerServices.city, providerServices.location);
      if (match) conditions.push(match);
    }
    if (serviceType) {
      conditions.push(eq(providerServices.serviceType, serviceType));
    }
    const rows = await db.select().from(providerServices)
      .where(and(...conditions))
      .orderBy(desc(providerServices.bookingsCount));
    // D3 leak-prevention: this function's one caller is GET /api/services (unauthenticated
    // public browse) — serviceFile is the pdf-delivery product itself and must never surface
    // pre-purchase. Redacted to null (not omitted) so the return type stays ProviderService[].
    // T-REP follow-up (§18): the same redaction the detail read applies — a rate-bearing field
    // is never expose-able on any public surface, and the approval workflow's bookkeeping
    // (reviewer, rejection reason, form status/timestamps, revenue counter) is not a public
    // fact about the listing. Every row here is already approved+active, so these carry no
    // traveler-relevant information.
    // S9 (ledger row 102): joinLink joins the same never-expose list — it is the provider's
    // OWN meeting link, revealed only to a CONFIRMED traveler + the owning provider (see
    // GET /api/service-bookings), never on a public pre-purchase browse.
    return rows.map((r) => DatabaseStorage.normalizeServiceImage({
      ...r,
      serviceFile: null,
      revenueShareRate: null,
      reviewedBy: null,
      rejectionReason: null,
      formStatus: null,
      submittedAt: null,
      reviewedAt: null,
      totalRevenue: null,
      joinLink: null,
    }));
  }

  async toggleServiceStatus(id: string, status: string): Promise<ProviderService | undefined> {
    const [updated] = await db.update(providerServices)
      .set({ status, updatedAt: new Date() })
      .where(eq(providerServices.id, id))
      .returning();
    return updated;
  }

  async duplicateService(id: string, userId: string): Promise<ProviderService | undefined> {
    const original = await this.getProviderServiceById(id);
    if (!original) return undefined;

    // T3-1: trackingNumber is UNIQUE — spreading the original row into the insert
    // without stripping it collides on every call (the insert always 500'd). Strip it
    // here and mint a fresh one below, same convention as every other create* path
    // (createTrip/createServiceBooking/etc. all call generateTrackingNumber('TRV')
    // rather than carry over an existing value).
    const { id: _, createdAt, updatedAt, bookingsCount, totalRevenue, averageRating, reviewCount, trackingNumber: _trackingNumber, ...serviceData } = original;
    const trackingNumber = await this.generateTrackingNumber('TRV');
    const [newService] = await db.insert(providerServices).values({
      ...serviceData,
      trackingNumber,
      serviceName: `${original.serviceName} (Copy)`,
      status: "draft",
      // F2: a duplicate must NOT inherit the original's approval_status — a copy of an approved
      // listing would otherwise be born-approved. Reset the whole review lineage to a fresh submitted state.
      approvalStatus: "submitted",
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: null,
      bookingsCount: 0,
      totalRevenue: "0",
      averageRating: null,
      reviewCount: 0,
      // Creation provenance (2026-08-23): a duplicate is a fresh owner authoring action — it must
      // NOT inherit the original's rail (spreading serviceData carried it over). sourceRef keeps the
      // lineage to the row it was copied from.
      createdVia: "wizard",
      sourceRef: `duplicate:${original.id}`,
    }).returning();
    // PB (§17 bundles, migration 151): a bundle's identity includes its components —
    // copying only the provider_services row would create a component-less bundle
    // (spreading serviceData already carries productShape onto the copy). Copy the
    // bundle_components rows too so the duplicate is a real, editable bundle.
    if (original.productShape === "bundle" && newService) {
      const components = await db
        .select()
        .from(bundleComponents)
        .where(eq(bundleComponents.bundleServiceId, original.id));
      if (components.length > 0) {
        await db.insert(bundleComponents).values(
          components.map((c) => ({
            bundleServiceId: newService.id,
            componentServiceId: c.componentServiceId,
            position: c.position,
          })),
        );
      }
    }
    return newService;
  }

  async incrementServiceBookings(id: string, _amount: number): Promise<void> {
    // Only increment bookingsCount here; totalRevenue is updated on booking completion.
    await db.update(providerServices)
      .set({ bookingsCount: sql`${providerServices.bookingsCount} + 1`, updatedAt: new Date() })
      .where(eq(providerServices.id, id));
  }

  // Service Bookings
  async getServiceBookings(filters: { providerId?: string; travelerId?: string; status?: string }): Promise<ServiceBooking[]> {
    let conditions: any[] = [];
    if (filters.providerId) conditions.push(eq(serviceBookings.providerId, filters.providerId));
    if (filters.travelerId) conditions.push(eq(serviceBookings.travelerId, filters.travelerId));
    if (filters.status) conditions.push(eq(serviceBookings.status, filters.status));
    
    if (conditions.length === 0) {
      return await db.select().from(serviceBookings).orderBy(desc(serviceBookings.createdAt));
    }
    return await db.select().from(serviceBookings).where(and(...conditions)).orderBy(desc(serviceBookings.createdAt));
  }

  async getServiceBooking(id: string): Promise<ServiceBooking | undefined> {
    const [booking] = await db.select().from(serviceBookings).where(eq(serviceBookings.id, id));
    return booking;
  }

  async createServiceBooking(booking: InsertServiceBooking): Promise<ServiceBooking> {
    // ── PS15 layer 2 (ruling 46): a booking is never BORN with a PaymentIntent ────────────────
    // `stripe_payment_intent_id` is a SERVER_VERIFIED_ACTORS-only field (ruling 41: the gate is the
    // PROVENANCE of the id, not the transport that carried it). Its sole production writer is
    // `stampAuthorization` (`checkout-claim.service.ts`), an atomic conditional UPDATE on the
    // provisional predicate that runs AFTER `paymentIntents.create` — and only ever on a row whose
    // §15b pre-flight `bookingDetails.stripeAttemptAt` marker was already written.
    //
    // Stripped in STORAGE, not only at the route, so every caller is covered — the same placement
    // rationale as the approval-lifecycle and MI-1 strips above. Layer 1 is the `.omit()` on
    // `insertServiceBookingSchema`; this layer also covers the two internal callers that pass
    // `as any` (`payments.routes.ts:926`, `routes.ts:1430`), which a type-level omit cannot reach.
    //
    // NOT a compatibility break: verified at 281d355c that no caller passes this field. A booking
    // that legitimately needs a PI gets it from the claim machine, one state transition later.
    // Lane 7 (ruling 72): the deposit/balance PI linkage columns join stripePaymentIntentId in the
    // §19a strip — they are written only by the shared promotion / balance-authorization paths.
    //
    // OC-B1 joins the same strip: `offeringContractSnapshot` is SERVER-COMPOSED at birth and is the
    // record of what the traveler committed under, so a caller-supplied one would be a forged set
    // of terms that OC-D1/D3 would later branch on. Layer 1 is the `.omit()` on
    // `insertServiceBookingSchema`; this covers the `as any` callers a type-level omit cannot reach.
    //
    // D-6 (ledger `2026-09-15-d24-d26-acceptance-columns`) joins the same strip: `acceptedAt`,
    // `deliveredAt` and `deliverableFile` decide when an artifact booking completes, how long the
    // traveler has to accept it, and which file they are served. A row born already claiming it was
    // delivered and accepted would look, to every later reader, exactly like one that was. Their
    // writers are the traveler-gated accept rail and the provider-gated deliver rail, both in
    // `server/services/booking-acceptance.service.ts` (plus `completeBooking`'s acceptance arm).
    const {
      stripePaymentIntentId: _clientSuppliedPi,
      stripeDepositIntentId: _clientSuppliedDepositPi,
      stripeBalanceIntentId: _clientSuppliedBalancePi,
      offeringContractSnapshot: _clientSuppliedContractSnapshot,
      acceptedAt: _clientSuppliedAcceptedAt,
      deliveredAt: _clientSuppliedDeliveredAt,
      deliverableFile: _clientSuppliedDeliverableFile,
      // D-7 (ledger `2026-09-15-d36-d39-completion-declared`) joins the strip: a row born already
      // carrying a declaration instant would be swept into the window's close and minted for work
      // nobody declared. Its one writer is the guarded `completion_declared` flip.
      completionDeclaredAt: _clientSuppliedCompletionDeclaredAt,
      payoutSnapshot: _clientSuppliedPayoutSnapshot,
      ...safeBooking
    } = booking as InsertServiceBooking & {
      stripePaymentIntentId?: unknown;
      stripeDepositIntentId?: unknown;
      stripeBalanceIntentId?: unknown;
      offeringContractSnapshot?: unknown;
      acceptedAt?: unknown;
      deliveredAt?: unknown;
      deliverableFile?: unknown;
      completionDeclaredAt?: unknown;
      payoutSnapshot?: unknown;
    };
    if (_clientSuppliedPi !== undefined && _clientSuppliedPi !== null) {
      // Ops-visible, never silent: reaching here means a caller tried to birth an authorized-looking
      // booking. Nothing downstream can distinguish that row from a real one after the fact, which
      // is exactly why the value is dropped here rather than recorded.
      console.error(
        '[PS15] createServiceBooking: DROPPED a caller-supplied stripePaymentIntentId — this field is ' +
        'written only by stampAuthorization (ruling 41/46). Caller must not set it.',
      );
    }
    const trackingNumber = await this.generateTrackingNumber('TRV');
    // OC-B1: composed BEFORE the insert and carried INTO it, so the row and the terms it was
    // committed under land in ONE write — never a second write that could disagree with the first
    // (§15). NULL when there is no `provider_services` listing to describe (a transport booking) or
    // when composition failed; NULL means NEVER SNAPSHOTTED, which is a fact (§13).
    const offeringContractSnapshot = await safeOfferingContractSnapshot({
      serviceId: (safeBooking as { serviceId?: string | null }).serviceId ?? null,
      ownerUserId: (safeBooking as { providerId?: string | null }).providerId ?? null,
    });
    // D-32/D-33 (ledger `2026-09-16-d32-d35-bundle-components`): THE CHECKOUT CLAIM'S COMPOSER births
    // the bundle's component rows in the SAME transaction as the booking row, from the purchase-time
    // `bookingDetails.bundleComponents` snapshot the checkout route composed server-side (id, name and
    // — D-33 — the catalog price at purchase, in cents). This writer is the §19d NAMED EXEMPTION: it
    // is the checkout claim's writer and legitimately composes that key, which is why the V-10 strip
    // lives on `createServiceBookingAtomic` (the client-facing birth rail) and not here — a body can
    // never reach this path with a snapshot of its own. One transaction, so a booking can never be
    // born with half its components; a non-bundle booking (no snapshot) is byte-identical to before.
    const bundleSnapshot = Array.isArray((safeBooking as { bookingDetails?: any }).bookingDetails?.bundleComponents)
      ? ((safeBooking as { bookingDetails?: any }).bookingDetails.bundleComponents as unknown[])
      : null;
    const newBooking = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(serviceBookings)
        .values({
          ...safeBooking,
          trackingNumber,
          ...(offeringContractSnapshot ? { offeringContractSnapshot } : {}),
        })
        .returning();
      if (bundleSnapshot && bundleSnapshot.length > 0) {
        // D-51 (ledger `2026-09-16-bundle-partial-settlement`): the allocation is derived from the
        // ROW's own pre-fee price as it was just written — never from the listing or the request.
        const totalCents = Math.round(parseFloat(String(row.totalAmount ?? "")) * 100);
        await bornBundleComponentRows(tx, row.id, bundleSnapshot, Number.isInteger(totalCents) ? totalCents : null);
      }
      return row;
    });
    
    // Auto-register in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'booking',
      contentId: newBooking.id,
      ownerId: newBooking.travelerId,
      title: `Booking ${trackingNumber}`,
      status: newBooking.status === 'pending' ? 'pending_review' : 'published',
      metadata: { serviceId: newBooking.serviceId, providerId: newBooking.providerId },
    });
    
    return newBooking;
  }

  /**
   * Atomically insert a booking row AND increment the service's bookings_count in a single
   * DB transaction.  If either step fails the whole transaction rolls back — no phantom booking
   * row is ever left committed without a matching 201 response.
   *
   * The PS15 PI-strip and content-registration side-effects mirror createServiceBooking:
   * - PI fields are stripped before the transaction so the predicate is never violated.
   * - registerContent is called AFTER the transaction commits (best-effort; failure there
   *   is logged but must not roll back the already-committed booking).
   *
   * B2-1: when `outer` is supplied the insert and the counter run on the CALLER's transaction and
   * the content registration is handed to the caller to run after ITS commit. See
   * `BookingBirthOuterTransaction` for why a nested `db.transaction` was not atomic at all.
   */
  async createServiceBookingAtomic(booking: InsertServiceBooking, outer?: BookingBirthOuterTransaction): Promise<ServiceBooking> {
    // ── PS15 layer 2 strip (same as createServiceBooking) ───────────────────
    // D-6 (ledger `2026-09-15-d24-d26-acceptance-columns`): the acceptance/delivery columns are
    // stripped on BOTH writers — unlike V-10's `booking_details` strip below, no server composer
    // passes them through this function, so there is no exemption to state here.
    const {
      stripePaymentIntentId: _pi,
      stripeDepositIntentId: _dpi,
      stripeBalanceIntentId: _bpi,
      offeringContractSnapshot: _contractSnapshot,
      acceptedAt: _acceptedAt,
      deliveredAt: _deliveredAt,
      deliverableFile: _deliverableFile,
      completionDeclaredAt: _completionDeclaredAt, // D-7 — same strip as createServiceBooking
      payoutSnapshot: _payoutSnapshot, // row 292a — same strip as createServiceBooking
      ...safeBooking
    } = booking as InsertServiceBooking & {
      stripePaymentIntentId?: unknown;
      stripeDepositIntentId?: unknown;
      stripeBalanceIntentId?: unknown;
      offeringContractSnapshot?: unknown;
      acceptedAt?: unknown;
      deliveredAt?: unknown;
      deliverableFile?: unknown;
      completionDeclaredAt?: unknown;
      payoutSnapshot?: unknown;
    };
    if (_pi !== undefined && _pi !== null) {
      console.error(
        '[PS15] createServiceBookingAtomic: DROPPED a caller-supplied stripePaymentIntentId — ' +
        'this field is written only by stampAuthorization (ruling 41/46).',
      );
    }

    // ── V-10 layer 2 (ledger `2026-09-12-booking-birth-holes`) ────────────────────────────────
    // The SERVER-AUTHORED keys inside `booking_details` / `booking_metadata` — chief among them
    // `travelerCharge`, the era discriminator the refund ceiling, the cancellation quote and the
    // checkout re-drive all branch on. Layer 1 is the strip on `createBookingRequestSchema`; this
    // layer covers every caller of THIS writer, including one that bypasses the schema with
    // `as any`.
    //
    // WHY HERE AND DELIBERATELY NOT IN `createServiceBooking` (the stated negative space):
    // `createServiceBooking` is the CHECKOUT CLAIM's own writer, and the claim COMPOSES
    // `travelerCharge` server-side and passes it through that function on every real purchase
    // (`payments.routes.ts`). A blind strip there would erase a genuine money fact from every
    // checkout row and silently re-read the whole platform as pre-A3 — so the strip is placed on
    // the writer the CLIENT-facing birth rail uses (`POST /api/bookings`, its only caller), and
    // the client body is stopped at layer 1 before it can reach the other one.
    const strippedDetails = stripServerAuthoredBookingDetails((safeBooking as any).bookingDetails);
    const strippedMetadata = stripServerAuthoredBookingDetails((safeBooking as any).bookingMetadata);
    const plantedKeys = [...strippedDetails.stripped, ...strippedMetadata.stripped];
    if (plantedKeys.length > 0) {
      // Ops-visible, never silent: reaching here means a caller tried to author a fact only the
      // server may state. The KEYS are logged, never their values.
      console.error(
        '[V-10] createServiceBookingAtomic: DROPPED caller-supplied server-authored booking-detail ' +
        `keys (${plantedKeys.join(', ')}) — these are written only by the checkout spine.`,
      );
    }
    // Assigned only where the caller actually supplied the field, so an absent jsonb stays absent
    // and the column keeps its own DB default (§13 — a strip must not turn "not given" into "{}").
    if ((safeBooking as any).bookingDetails !== undefined) {
      (safeBooking as any).bookingDetails = strippedDetails.value;
    }
    if ((safeBooking as any).bookingMetadata !== undefined) {
      (safeBooking as any).bookingMetadata = strippedMetadata.value;
    }

    const trackingNumber = await this.generateTrackingNumber('TRV');

    // OC-B1: composed OUTSIDE the transaction and carried into the same INSERT (see
    // createServiceBooking). Outside, because the reads it makes belong to no part of the atomic
    // insert-plus-counter guarantee and must not lengthen it.
    const offeringContractSnapshot = await safeOfferingContractSnapshot({
      serviceId: (safeBooking as { serviceId?: string | null }).serviceId ?? null,
      ownerUserId: (safeBooking as { providerId?: string | null }).providerId ?? null,
    });

    // ── Atomic: insert + counter in one transaction ──────────────────────────
    // If the counter UPDATE throws (e.g. the service row was deleted mid-flight) the
    // transaction rolls back and no booking row is committed, so the route returns 500
    // without having created a phantom booking that the user would then duplicate on retry.
    const mint = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
      const [row] = await tx
        .insert(serviceBookings)
        .values({
          ...safeBooking,
          trackingNumber,
          ...(offeringContractSnapshot ? { offeringContractSnapshot } : {}),
        })
        .returning();
      await tx
        .update(providerServices)
        .set({ bookingsCount: sql`${providerServices.bookingsCount} + 1`, updatedAt: new Date() })
        .where(eq(providerServices.id, safeBooking.serviceId as string));
      return row;
    };
    // B2-1: the SAME shape mintCompletionEarningsForBooking's outerTx takes. A caller's own
    // transaction is a WIDER guarantee than this writer's, not a weaker one: the insert and the
    // counter still commit or roll back together, and now they do so with the caller's own writes.
    const newBooking = outer ? await mint(outer.tx) : await db.transaction(mint);

    // ── Best-effort content registration (non-fatal after commit) ────────────
    const register = async () => {
      await this.registerContent({
        trackingNumber,
        contentType: 'booking',
        contentId: newBooking.id,
        ownerId: newBooking.travelerId,
        title: `Booking ${trackingNumber}`,
        status: newBooking.status === 'pending' ? 'pending_review' : 'published',
        metadata: { serviceId: newBooking.serviceId, providerId: newBooking.providerId },
      });
    };
    if (outer) {
      // Inside a caller's transaction there is no "after commit" HERE to run this at, and firing it
      // now would register a booking the caller may still roll back. The caller runs it.
      outer.afterCommit(register);
    } else {
      register().catch((err: unknown) =>
        console.error('[booking] registerContent failed after atomic create (non-fatal):', err),
      );
    }

    return newBooking;
  }

  async updateServiceBookingMetadata(id: string, metadata: Record<string, any>): Promise<ServiceBooking | undefined> {
    const prior = await this.getServiceBooking(id);
    if (!prior) return undefined;
    const merged = { ...(prior.bookingMetadata as Record<string, any> || {}), ...metadata };
    const [updated] = await db.update(serviceBookings)
      .set({ bookingMetadata: merged, updatedAt: new Date() })
      .where(eq(serviceBookings.id, id))
      .returning();
    return updated;
  }

  /**
   * This is NOT a second claim state machine. The claim machine (`checkout-claim.service.ts`) stays
   * the sole author of provisional-claim transitions; this parameter is how the OWNER rail refuses
   * to touch a row the claim machine owns. Why it had to exist: `PATCH /api/provider/bookings/
   * :id/status` checked the TARGET status and never the CURRENT one, so a provider clicking Accept
   * on a `payment_pending` / unstamped provisional claim (§15b — visible to them in Inbox and on
   * the calendar) flipped it to `confirmed`. After that flip BOTH recovery predicates match zero
   * rows — `voidClaim`'s `status='payment_pending' AND stripe_payment_intent_id IS NULL` and
   * `promotePaidCheckout`'s `status='payment_pending' AND stripe_payment_intent_id=<pi>` — so the
   * TTL sweep could never reclaim the slot and a genuinely-successful later payment could never
   * promote. The `vendor_availability_slots.booked_count` taken at claim time was destroyed for
   * good, with no code path to give it back.
   */
  async updateServiceBookingStatus(id: string, status: string, reason?: string, expectedFromStatuses?: readonly string[], notify?: BookingStatusNotification, payoutSnapshot?: Record<string, unknown> | null, inTransaction?: BookingStatusInTransaction): Promise<ServiceBooking | undefined> {
    const action = () =>
      this.updateServiceBookingStatusAction(id, status, reason, expectedFromStatuses, notify, payoutSnapshot, inTransaction);
    if (status === "confirmed" && notify?.type === "booking_confirmed") {
      return dispatchBookingEvent(
        "bookings.provider-acceptance-follow-on",
        "service_booking.provider_accepted",
        { bookingId: id, status, notification: notify },
        { bookingId: id, status, notificationType: notify.type },
        action,
      );
    }
    if (status === "cancelled" || status === "refunded") {
      return dispatchBookingEvent(
        "bookings.cancellation-follow-ons",
        `service_booking.${status}`,
        { bookingId: id, status, reason, notification: notify },
        { bookingId: id, status, notificationType: notify?.type ?? null },
        action,
      );
    }
    return action();
  }

  private async updateServiceBookingStatusAction(id: string, status: string, reason?: string, expectedFromStatuses?: readonly string[], notify?: BookingStatusNotification, payoutSnapshot?: Record<string, unknown> | null, inTransaction?: BookingStatusInTransaction): Promise<ServiceBooking | undefined> {
    // Read prior status before applying any update so side-effects are idempotent.
    const prior = await this.getServiceBooking(id);
    if (!prior) return undefined;
    const priorStatus = prior.status;

    const updates: any = { status, updatedAt: new Date() };
    if (status === "confirmed") {
      const confirmedAt = new Date();
      updates.confirmedAt = confirmedAt;
      // Row 292a: the payout snapshot rides THIS update, so a lost race (the WHERE
      // matches nothing) writes no snapshot. Absent for every other caller.
      if (payoutSnapshot && typeof payoutSnapshot === "object") {
        updates.payoutSnapshot = { ...payoutSnapshot, acceptedAt: confirmedAt.toISOString() };
      }
    }
    // V-24 (§18b; ledger `2026-09-15-v23-v25-from-state-guards`): `completed_at` is stamped ONCE —
    // on the FIRST completion — and a RE-completion leaves the original instant alone. This was an
    // unconditional `new Date()`, so the admin dispute-reject rail (completed → disputed →
    // re-completed) silently moved it forward, and TWO durable things anchor on that column: the
    // traveler's own dispute window (`server/routes/bookings.ts` reads `completedAt` +
    // `holdWindowDays('service_booking')`) and, through it, the earnings-release timing the escrow
    // spine lines up with it. Re-stamping restarted both — a rejected dispute handed the traveler a
    // fresh window to re-dispute in and pushed the earner's money further out. COALESCE in the SET
    // expression rather than a read-then-decide, so the single UPDATE stays the whole decision.
    if (status === "completed") updates.completedAt = sql`COALESCE(${serviceBookings.completedAt}, NOW())`;
    // D-36 (ledger `2026-09-15-d36-d39-completion-declared`): the declaration instant is stamped in
    // the SAME guarded UPDATE that moves the row to `completion_declared` — one statement, so a row
    // can never be declared without its instant (the window's close refuses such a row with
    // `no_declaration_timestamp`, §13). COALESCE for the same reason `completed_at` has it: the
    // first instant is the one the traveler was told, and nothing re-stamps it.
    if (status === "completion_declared") {
      updates.completionDeclaredAt = sql`COALESCE(${serviceBookings.completionDeclaredAt}, NOW())`;
    }
    if (status === "cancelled" || status === "refunded") {
      updates.cancelledAt = new Date();
      if (reason) updates.cancellationReason = reason;
    }

    const baseGuard = expectedFromStatuses && expectedFromStatuses.length > 0
      ? and(eq(serviceBookings.id, id), inArray(serviceBookings.status, expectedFromStatuses as string[]))
      : eq(serviceBookings.id, id);
    // #1288 (ledger `2026-09-24-out-of-band-refund-blocks-mint`): a booking stamped with a refund we
    // did not issue may not become `completed`/`partially_completed` — the two transitions that mint.
    // In the WHERE, not a pre-check, so a stamp committed while this flip waits on the row lock is
    // still seen (§15: the UPDATE is the guard). A refused flip returns undefined, like a lost race.
    // NO PAYMENT, NO EARNINGS (ledger `2026-09-28-no-payment-no-earnings`): the same two minting
    // transitions also require a payment ON RECORD — the `booking_details.paidCharge` stamp only a
    // paid flip writes (`paymentOnRecordSql`, the SQL form of the ONE `hasPaymentOnRecord`). This is
    // the guard that closes every earning path at once (auto-complete, the window close, the admin
    // dispute-reject, the traveler's accept, the bundle flip): a status is not a payment.
    const guard = status === "completed" || status === PARTIALLY_COMPLETED_STATUS
      ? and(
          baseGuard,
          sql`(COALESCE(${serviceBookings.bookingDetails}, '{}'::jsonb) -> ${OUT_OF_BAND_REFUND_KEY}::text) IS NULL`,
          paymentOnRecordSql(serviceBookings.bookingDetails),
        )
      : baseGuard;

    // ONE transaction for the status flip and every same-commit side-effect (ruling 80's
    // "flip-and-mint in one transaction" precedent, generalized): the completion earnings mint,
    // the QA-2 durable notification (dedupe_key, ON CONFLICT DO NOTHING — see BookingStatusNotification),
    // and — on the FIRST transition into cancelled/refunded — the slot release below (QA-2 Finding C).
    // A crash mid-transaction rolls everything back, so a retry re-attempts the whole set; nothing
    // here can land the status flip without its notification, or vice versa.
    let updated: ServiceBooking | undefined;
    updated = await db.transaction(async (tx) => {
      const [u] = await tx.update(serviceBookings)
        .set(updates)
        .where(guard)
        .returning();
      if (!u) return undefined;

      // CN-1d: a write that is PART of this transition (the concierge accept's advisor grant) runs
      // here, on this transaction. If it throws, the flip rolls back with it and the error reaches
      // the caller — the transition never commits without it.
      if (inTransaction) await inTransaction(tx, u);

      // A transition to "completed" is a MONEY event: the status flip and the earnings mint must
      // commit or roll back as ONE transaction (task 1091 review). If the mint fails, the booking
      // stays in its prior status, so the traveler endpoint's retry re-attempts the whole thing —
      // never a completed booking with no earnings. Mint is idempotent under conflict (partial
      // unique indexes + ON CONFLICT DO NOTHING), which also fixes the latent dispute-reject
      // double-mint (completed → disputed → re-completed).
      //
      // D-35 (ledger `2026-09-16-d32-d35-bundle-components`): `partially_completed` is ALSO a money
      // event — the ONE mint for a bundle that delivered in part, over REDUCED figures the mint itself
      // derives from the component rows (below). Same transaction, same idempotent indexes, same
      // "no flip without its mint" guarantee. `completed_at` is deliberately NOT stamped for it: the
      // row is not completed, and a reader that anchors on `completed_at` must not think it is.
      if (status === "completed" || status === PARTIALLY_COMPLETED_STATUS) {
        await this.mintCompletionEarningsForBooking(u, tx);
      }

      // QA-2 Finding C: a booking that carries a claimed vendor_availability_slots row (the
      // checkout spine's storage.bookSlot claim — request-rail bookings never carry a slotId, see
      // shared/schema.ts's createBookingRequestSchema note) gives its capacity back on the FIRST
      // transition into cancelled/refunded, exactly mirroring the sweep's voidClaim and
      // refundServiceBooking's releaseSlot — same floor-at-0 / re-open-if-under-capacity shape,
      // just inlined here so it commits atomically with the status flip instead of needing a
      // second reclaim rail (§18c: no second writer on the claim/slot machinery). A row already
      // past its first cancellation (priorStatus already cancelled/refunded) never re-releases —
      // same guard as the pre-existing bookingsCount decrement below.
      //
      // RELEASE-ALL-NIGHTS hotfix (§18b-class defect): `u.slotId` is only the FIRST night of a
      // multi-night stay. `deriveClaimedSlotIds` returns the whole per-night list when the
      // booking carries it (`bookingDetails.claimedSlotIds`) and falls back to the single
      // `slotId` otherwise — a pre-fix row releases exactly as it always did.
      const cancelStatuses = ["cancelled", "refunded"];
      const isFirstCancellation =
        cancelStatuses.includes(status) && !cancelStatuses.includes(priorStatus || "");
      const slotIdsToRelease = isFirstCancellation
        ? deriveClaimedSlotIds(u.bookingDetails as Record<string, unknown> | null, u.slotId)
        : [];
      // V-26 (ledger `2026-09-15-v26-slot-units`): give back the SAME number of units the claim
      // took, read from what the booking RECORDED (`claimedSlotUnits`) — never from the cart
      // line's priced quantity, and never a flat 1 now that a claim can be larger. A row with no
      // record releases 1, because the pre-V-26 writer took exactly 1 (§13).
      const slotUnitsToRelease = deriveClaimedSlotUnits(u.bookingDetails as Record<string, unknown> | null);
      if (slotIdsToRelease.length > 0) {
        await tx.execute(sql`
          UPDATE vendor_availability_slots
          SET booked_count = GREATEST(COALESCE(booked_count, 0) - ${slotUnitsToRelease}, 0),
              status = CASE
                WHEN status = 'fully_booked'
                     AND GREATEST(COALESCE(booked_count, 0) - ${slotUnitsToRelease}, 0) < COALESCE(capacity, 1)
                  THEN 'available'
                ELSE status
              END,
              updated_at = NOW()
          WHERE id IN (${sql.join(slotIdsToRelease.map((id) => sql`${id}`), sql`, `)})
        `);
      }

      // QA-2 Finding A: the durable in-app notification, same transaction as the flip above.
      // ON CONFLICT DO NOTHING against notifications.dedupe_key's partial UNIQUE index (migration
      // 209) — a retried/duplicated call for the SAME event (same dedupeKey) inserts zero extra
      // rows, so this is safe to call again after a crash or under a concurrent duplicate.
      if (notify) {
        await tx.insert(notifications).values({
          userId: notify.userId,
          type: notify.type,
          title: notify.title,
          message: notify.message,
          relatedId: id,
          relatedType: "booking",
          data: notify.data ?? null,
          dedupeKey: notify.dedupeKey,
        }).onConflictDoNothing({
          target: notifications.dedupeKey,
          where: sql`dedupe_key IS NOT NULL`,
        });
      }

      return u;
    });

    // 0 rows: either the id vanished, or (with a guard) a concurrent writer moved the row out of
    // every expected state first. Either way this caller lost — and critically, NONE of the
    // side-effects above ran, so a lost race mints no earnings, releases no slot and writes no
    // notification.
    if (!updated) return undefined;

    // Only decrement bookingsCount on the FIRST transition to cancelled/refunded. (Kept OUTSIDE
    // the transaction above, unchanged from before this lane — a display counter, not a money or
    // inventory invariant, so it does not need the same all-or-nothing guarantee as the slot
    // release/notification/mint.)
    const cancelStatuses = ["cancelled", "refunded"];
    const isFirstCancellation =
      cancelStatuses.includes(status) && !cancelStatuses.includes(priorStatus || '');
    if (isFirstCancellation && updated.serviceId) {
      await db.update(providerServices)
        .set({ bookingsCount: sql`GREATEST(${providerServices.bookingsCount} - 1, 0)` })
        .where(eq(providerServices.id, updated.serviceId));
    }

    return updated;
  }

  /**
   * CN-1f: the available-at for a concierge booking's earnings, or null for any other booking (the caller then keeps the
   * ordinary declaration anchor). A concierge booking with no trip, or a trip end that does not resolve, anchors on the
   * declaration and says so in one log line — never a NULL available_at.
   */
  private async conciergeEarningAvailableAt(booking: ServiceBooking, declaredAnchor: Date | undefined): Promise<Date | null> {
    if (!booking.serviceId) return null;
    const service = await this.getProviderServiceById(booking.serviceId);
    if (service?.serviceType !== "concierge") return null;
    let tripEnd: Date | null = null;
    if (booking.tripId) {
      const [trip] = await db
        .select({ endDate: trips.endDate, timezone: trips.timezone })
        .from(trips)
        .where(eq(trips.id, booking.tripId))
        .limit(1);
      if (trip) tripEnd = conciergeAccessUntil(trip.endDate as any, trip.timezone);
    }
    if (!tripEnd) {
      logger.warn(
        { bookingId: booking.id, tripId: booking.tripId ?? null },
        "[mintCompletionEarnings] concierge booking has no resolvable trip end — hold anchored on the completion declaration",
      );
    }
    return conciergeAvailableAt(tripEnd, declaredAnchor);
  }

  /**
   * Completion side-effects for a service booking, extracted from updateServiceBookingStatus and
   * made IDEMPOTENT (task 1091 review): each ledger effect is guarded by its own existence check,
   * so this is safe to call (a) on every completed transition, (b) again after a crash that left
   * a booking `completed` with some or all ledger rows missing (the scheduler's reconciliation
   * pass), and (c) on dispute-reject re-completion — none of which can double-mint.
   * Returns true if any effect was newly applied.
   */
  async mintCompletionEarningsForBooking(booking: ServiceBooking, outerTx?: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<boolean> {
    const { providerId, serviceId } = booking;
    if (!providerId || !serviceId) {
      console.error(`[mintCompletionEarnings] booking ${booking.id} missing providerId/serviceId — cannot mint`);
      return false;
    }
    // ED-1b (ledger `2026-10-16-ed1b-editorial-house-account`): the Traveloure Editorial house account
    // earns nothing — an earning minted to it would be a payable no one can draw.
    if (await isEditorialUserId(providerId)) {
      logger.warn({ bookingId: booking.id }, "[mintCompletionEarnings] provider is the editorial house account — refusing to mint");
      return false;
    }
    // #1288, second layer: the status writer already refuses to complete a stamped booking; this
    // covers the reconciliation caller, which mints for a row that is ALREADY completed.
    if (outOfBandRefundOf(booking.bookingDetails)) {
      console.error(`[mintCompletionEarnings] booking ${booking.id} carries a refund we did not issue — refusing to mint`);
      return false;
    }
    // NO PAYMENT, NO EARNINGS (ledger `2026-09-28-no-payment-no-earnings`), second layer: the status
    // writer refuses to complete an unpaid row; this covers the reconciliation caller, which mints
    // for a row ALREADY completed. The ONE predicate, never a second copy (§18 rule 1).
    if (!hasPaymentOnRecord(booking)) {
      logger.warn({ bookingId: booking.id, reason: NO_PAYMENT_ON_RECORD }, "[mintCompletionEarnings] no payment on record — refusing to mint");
      return false;
    }
    let grossAmount = parseFloat(booking.totalAmount || '0');
    let platformFee = parseFloat(booking.platformFee || '0');
    let providerEarningsAmount = parseFloat(booking.providerEarnings || '0');
    let mintBasis = '';
    // ── D-35 (ledger `2026-09-16-d32-d35-bundle-components`): ONE MINT OVER REDUCED FIGURES ──────
    // A `partially_completed` bundle mints exactly ONCE — this call, through migration 203's
    // one-row-per-booking indexes, never per component — over the row's own three figures scaled by
    // the share of the SNAPSHOTTED component prices that was delivered (`reducedBundleFigures`, the
    // ONE derivation in `shared/bundle-component-states.ts`; D-33's pro-rata clause). The rows are
    // read through the caller's transaction so the flip and the figures it mints are one unit.
    // A bundle whose reduction cannot be derived (a component with no snapshotted price, §13) THROWS
    // here — inside the flip's transaction — so the flip rolls back and the parent stays `confirmed`
    // for a human, rather than minting a guessed share or minting nothing behind a state that says
    // money moved. The settle path refuses the same case BEFORE flipping; this is the second layer.
    if (booking.status === PARTIALLY_COMPLETED_STATUS) {
      const rows = await readBundleComponentRows(outerTx ?? db, booking.id);
      const reduced = reducedBundleFigures({
        totalAmount: booking.totalAmount,
        platformFee: booking.platformFee,
        providerEarnings: booking.providerEarnings,
        components: rows.map((r) => ({
          componentServiceId: r.componentServiceId,
          status: r.status,
          snapshotPriceCents: r.snapshotPriceCents ?? null,
          // D-51 (ledger `2026-09-16-bundle-partial-settlement`): the ALLOCATION is read first — when
          // every row carries one and they sum to the price, the kept gross is Σ delivered allocations
          // exactly; a pre-307 row falls back to the D-35 snapshot pro-rata. The basis is NAMED below.
          allocationCents: r.allocationCents ?? null,
          // Locked Decision 50, second half (ledger `2026-09-16-bundle-component-traveler-cancel`): a
          // traveler-CANCELLED component's pinned policy outcome. The reduction refunds `allocation ×
          // percent` and keeps the remainder as delivered value; a cancelled row with no pin REFUSES.
          cancelRefundPercent: r.cancelRefundPercent ?? null,
        })),
      });
      if (!reduced.ok) {
        throw new Error(
          `[mintCompletionEarnings] booking ${booking.id} is partially_completed but its reduced figures ` +
          `cannot be derived (${reduced.reason}) — refusing to mint a guessed share`,
        );
      }
      grossAmount = parseFloat(reduced.grossAmount);
      platformFee = parseFloat(reduced.platformFee);
      providerEarningsAmount = parseFloat(reduced.providerEarnings);
      // The basis NAMES what it read (§13): which fact reduced it, and — when a traveler cancel left
      // the seller a policy remainder — how many cents of cancelled allocation were RETAINED and minted
      // as delivered value, so a ledger reader can tell a nonperformance deduction from a policy one.
      const retained =
        reduced.cancelledRetainedCents > 0
          ? `; ${reduced.cancelledComponentIds.length} traveler-cancelled component(s) retained ${reduced.cancelledRetainedCents} cents under the snapshotted cancellation policy`
          : "";
      mintBasis = ` (partially completed — ${reduced.undeliveredComponentIds.length} undelivered component(s) deducted; basis ${reduced.basis}${retained})`;
    }
    // ── Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`): THE EXPERT'S SHARE OF
    // THE BOOKING CONCIERGE FEE, re-split here rather than at capture (R6 posture, migration-142
    // precedent) — the fee is still collected 100% platform at capture (payments.routes.ts). The
    // share was computed at PURCHASE from the `expert_concierge_booking_expert_share` band and
    // snapshotted onto the row (`booking_details.travelerCharge.conciergeFeeExpertShare`) — it is
    // READ here and never re-resolved (LD 48's "no rate re-resolved at completion" posture). It is
    // folded into `providerEarningsAmount` / subtracted from `platformFee` BEFORE the transaction's
    // inserts below, so it rides the EXISTING `onConflictDoNothing` guard on those SAME rows — a
    // retry mints exactly ONE combined earning, never a second row. A booking with no such key
    // (every row before this lane) splits nothing — no backfill (§13).
    const conciergeExpertShareSnapshot = parseFloat(
      String((booking.bookingDetails as any)?.travelerCharge?.conciergeFeeExpertShare ?? '0'),
    );
    // Locked Decision 51 lane F (ledger `2026-09-18-platform-concierge-listing`, ruled choice (2)):
    // NO SPLIT for the platform-owned listing. This is the ONE skip check the ruling names — a
    // platform account is not a person the facilitation fee can be shared with, and minting a
    // "held expert earning" to an account with no Stripe Connect account (and that will never
    // have one) is a real payable nobody can ever draw, which is worse than not creating it
    // (§13: a stated absence beats an unreachable claim). Scoped ONLY to this concierge-fee
    // re-split — it does not touch `providerEarningsAmount`'s base figure above, which is the
    // ordinary earnings-mint mechanism every booking already goes through regardless of who owns
    // the listing.
    const isPlatformOwnedListing = await isPlatformConciergeUserId(providerId);
    if (isPlatformOwnedListing && Number.isFinite(conciergeExpertShareSnapshot) && conciergeExpertShareSnapshot > 0) {
      mintBasis += ` (concierge split skipped: listing owner is the platform Booking Concierge account — 100% stays platform revenue, Locked Decision 51 lane F)`;
    } else if (Number.isFinite(conciergeExpertShareSnapshot) && conciergeExpertShareSnapshot > 0) {
      // Never drives the platform's own take negative — a bundle's partial-completion reduction
      // (D-35, above) can shrink `platformFee` below the purchase-time concierge share; clamp
      // rather than mint a fee the row no longer carries.
      const share = Math.min(conciergeExpertShareSnapshot, platformFee);
      platformFee -= share;
      providerEarningsAmount += share;
      mintBasis += ` (concierge split: $${share.toFixed(2)} to provider)`;
    }
    // Earnings become available after the configurable hold period (config, `holdWindowDays`).
    //
    // D-37 (ledger `2026-09-15-d36-d39-completion-declared`): ANCHORED TO THE DECLARATION when the
    // seller declared (`completion_declared_at` set) — so the traveler's dispute window and the
    // earning's hold are ONE span served ONCE, and the seller's payout lands where today's
    // declare-and-mint landed, to within a scheduler pass. Anchoring to `now` here would serve the
    // window twice (declared + held) and quietly double every seller's wait — the money-timing
    // change D-37 named and rejected. A booking with NO declaration (a traveler's own confirm, an
    // artifact acceptance, a property checkout, an admin dispute-reject on an undeclared row) keeps
    // today's `now` anchor verbatim — `availableAtFor`'s existing `from` parameter, nothing new.
    const declaredAnchor = booking.completionDeclaredAt ? new Date(booking.completionDeclaredAt) : undefined;
    // CN-1f (ledger `2026-11-02-cn1f-concierge-payout-hold`): a CONCIERGE booking's earnings are held until the trip
    // ends — the later of the trip's end (trip zone) and the declaration, plus CONCIERGE_HOLD_DAYS (unset = the
    // bookings default). Every other booking keeps the declaration anchor exactly as above.
    const conciergeAvailable = await this.conciergeEarningAvailableAt(booking, declaredAnchor);
    const availableAt = conciergeAvailable ?? availableAtFor('service_booking', declaredAnchor); // escrow P2: per-surface clearance window (config)
    // RACE-PROOF + ATOMIC (task 1091 review): the DB is the guard, not a SELECT. Each ledger
    // effect is an INSERT ... ON CONFLICT DO NOTHING against migration 203's partial unique
    // indexes, so under concurrent callers (traveler confirm vs scheduler vs reconciliation)
    // exactly ONE caller wins each row. The whole mint — ledger rows PLUS their rollup
    // side-effects (service totalRevenue, daily revenue summary) — runs in ONE transaction:
    // a crash or failure mid-mint rolls everything back, so a retry re-attempts the full set and
    // rollups can never be permanently skipped behind an already-inserted ledger row. When an
    // outer transaction is supplied (the status-transition caller), the mint joins it so the
    // confirmed → completed flip and the money effects commit or roll back as ONE unit.
    const run = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    let applied = false;

    if (platformFee > 0) {
      const inserted = await tx.insert(platformRevenue).values({
        sourceType: 'booking_commission',
        sourceId: booking.id,
        trackingNumber: booking.trackingNumber || undefined,
        grossAmount: String(grossAmount),
        platformFee: String(platformFee),
        netAmount: String(platformFee * (1 - PROCESSING_FEE_RATE)),
        processingFees: String(platformFee * PROCESSING_FEE_RATE),
        providerId,
        providerEarnings: String(providerEarningsAmount),
        description: `Booking commission from ${booking.trackingNumber || booking.id}${mintBasis}`,
        status: 'recorded',
        transactionDate: new Date(),
      }).onConflictDoNothing({
        // gross_amount >= 0 scopes the guard to the ONE original mint row; negative compensation
        // rows from reversePlatformRevenueForBooking share source_type/source_id and stay free.
        target: [platformRevenue.sourceId],
        where: sql`source_type = 'booking_commission' and gross_amount >= 0`,
      }).returning({ id: platformRevenue.id });
      if (inserted.length > 0) {
        applied = true;
        // Daily summary rollup (matches recordPlatformRevenue's side-effect), only for the
        // winner, inside the SAME transaction, and as an ATOMIC upsert — concurrent mints for
        // different bookings on the same date each add their increment, never lost-update.
        const date = new Date().toISOString().split('T')[0];
        await tx.insert(dailyRevenueSummary).values({
          date,
          totalGross: String(grossAmount),
          totalPlatformFee: String(platformFee),
          totalNet: String(platformFee * (1 - PROCESSING_FEE_RATE)),
          transactionCount: 1,
        }).onConflictDoUpdate({
          target: dailyRevenueSummary.date,
          set: {
            totalGross: sql`${dailyRevenueSummary.totalGross} + excluded.total_gross`,
            totalPlatformFee: sql`${dailyRevenueSummary.totalPlatformFee} + excluded.total_platform_fee`,
            totalNet: sql`${dailyRevenueSummary.totalNet} + excluded.total_net`,
            transactionCount: sql`${dailyRevenueSummary.transactionCount} + 1`,
            updatedAt: new Date(),
          },
        });
      }
    }

    if (providerEarningsAmount > 0) {
      // M1-1: ONE EARNING, ONE LEDGER (AUDIT-BACKOFFICE-OPS.md batch M1).
      //
      // This block used to insert the SAME amount for the SAME user id into `provider_earnings`
      // and then, unconditionally, into `expert_earnings` as well, under the comment "provider may
      // be an expert". It was not a belt-and-braces write: both rows are real payables, both are
      // enumerated by the admin Owed list, and each one funds a payout whose reservation and
      // paid-out flips are single-table, so one completed booking could be drawn twice in full
      // with every guard passing. The ledger is now chosen by the owner's own stored role, through
      // the ONE rule in `shared/earner-ledger.ts` (section 18 rule 1; shared/roles.ts is the role
      // authority and is never restated here).
      //
      // A role that places the owner in NEITHER ledger (the platform Booking Concierge account, a
      // staff-owned or legacy row) mints to the PROVIDER ledger, because that is the table this
      // booking's own `provider_earnings` figure and the listing's `total_revenue` already belong
      // to, and it says so on the row and in a warning line. Refusing instead would roll back the
      // completion flip for a listing that is otherwise fine (section 13: an explicit, named
      // fallback, never a silent guess).
      //
      // The listing revenue rollup is NOT part of the ledger choice: it is a statistic about the
      // listing, so it is applied by whichever insert won.
      const owner = await readEarnerLedger(tx, providerId);
      const { ledger, placedByRole, basis: ledgerBasis } = mintLedgerForRole(owner.role);
      if (!placedByRole) {
        console.warn(
          `[mintCompletionEarnings] booking ${booking.id}: owner ${providerId} has role ` +
          `${owner.role ?? 'null'}, which places them in neither earnings ledger; minting to ` +
          `provider_earnings and saying so on the row`,
        );
      }

      const insertedId = ledger === 'expert'
        ? (await tx.insert(expertEarnings).values({
            expertId: providerId,
            type: 'consulting',
            amount: String(providerEarningsAmount),
            referenceId: booking.id,
            referenceType: 'service_booking',
            description: `Service booking earnings from ${booking.trackingNumber || booking.id}${mintBasis}${ledgerBasis}`,
            status: 'held', // escrow: born held; releasable when available_at clears (migration 112)
            availableAt,
          }).onConflictDoNothing({
            target: [expertEarnings.referenceId],
            where: sql`reference_type = 'service_booking' and amount >= 0`,
          }).returning({ id: expertEarnings.id }))
        : (await tx.insert(providerEarnings).values({
            providerId,
            type: 'service_booking',
            amount: String(providerEarningsAmount),
            sourceType: 'booking',
            sourceId: booking.id,
            trackingNumber: booking.trackingNumber || undefined,
            description: `Earnings from booking ${booking.trackingNumber || booking.id}${mintBasis}${ledgerBasis}`,
            status: 'held', // escrow: born held; releasable when available_at clears (migration 112)
            availableAt,
          }).onConflictDoNothing({
            target: [providerEarnings.sourceId],
            where: sql`source_type = 'booking' and amount >= 0`,
          }).returning({ id: providerEarnings.id }));

      if (insertedId.length > 0) {
        await tx.update(providerServices)
          .set({ totalRevenue: sql`${providerServices.totalRevenue} + ${providerEarningsAmount}` })
          .where(eq(providerServices.id, serviceId));
        applied = true;
      }
    }

    return applied;
    };
    return outerTx ? await run(outerTx) : await db.transaction(run);
  }

  // Service Reviews
  async getServiceReviews(serviceId: string): Promise<ServiceReview[]> {
    return await db.select().from(serviceReviews)
      .where(eq(serviceReviews.serviceId, serviceId))
      .orderBy(desc(serviceReviews.createdAt));
  }

  async getServiceReview(id: string): Promise<ServiceReview | undefined> {
    const [review] = await db.select().from(serviceReviews).where(eq(serviceReviews.id, id));
    return review;
  }

  async getReviewsByBookingId(bookingId: string): Promise<ServiceReview[]> {
    return await db.select().from(serviceReviews)
      .where(eq(serviceReviews.bookingId, bookingId));
  }

  async createServiceReview(review: InsertServiceReview): Promise<ServiceReview> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    const newReview = await createServiceReviewWithAggregate(review, trackingNumber);
    
    // Auto-register in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'review',
      contentId: newReview.id,
      ownerId: newReview.travelerId,
      title: `Review for Service ${review.serviceId}`,
      status: 'pending_review',
      metadata: { rating: newReview.rating, serviceId: newReview.serviceId, providerId: newReview.providerId },
    });
    
    return newReview;
  }

  async addReviewResponse(id: string, responseText: string): Promise<ServiceReview | undefined> {
    const [updated] = await db.update(serviceReviews)
      .set({ responseText, responseAt: new Date() })
      .where(eq(serviceReviews.id, id))
      .returning();
    return updated;
  }

  // Unified Discovery
  async unifiedSearch(filters: {
    query?: string;
    categoryId?: string;
    location?: string;
    minPrice?: number;
    maxPrice?: number;
    minRating?: number;
    sortBy?: "rating" | "price_low" | "price_high" | "reviews";
    limit?: number;
    offset?: number;
    themeIds?: string[];
    serviceType?: string;
  }): Promise<{ services: (ProviderService & { themeSlug: string | null; themeLabel: string | null })[]; total: number; suggestion: string | null }> {
    // F2 public read-gate: unified search is a public surface — approved listings only.
    // Search-quality task: ILIKE '%q%' replaced with Postgres full-text search (tsvector,
    // name setweight 'A' > description 'B') plus a pg_trgm trigram fallback that fires when
    // the tsquery matches nothing (typo tolerance). Backed by migration 219's GIN indexes.
    // Price/rating filters now run in SQL (decimal columns compare numerically), not Node.
    // The concierge pool account's listings are never public (ledger `2026-10-06-pool-listings-not-public`).
    const notPool = await notConciergePoolListingSql(providerServices.userId);
    // TC-3 catalog rides surface only as rides, never in search (ledger `2026-10-11-tc3-ride-seed`).
    // SH-1 item 12: a test account's listings are never public.
    const baseConditions = [eq(providerServices.status, "active"), eq(providerServices.approvalStatus, "approved"), notPool, notRideListingSql(providerServices.id), notTestOwnerListingSql(providerServices.userId), publicListingOwnerSql(providerServices.userId)];

    if (filters.categoryId) {
      baseConditions.push(eq(providerServices.categoryId, filters.categoryId));
    }
    if (filters.location) {
      // #1385: whole-city match, never a substring (server/utils/location-filter-sql.ts).
      const match = listingLocationMatches(filters.location, providerServices.city, providerServices.location);
      if (match) baseConditions.push(match);
    }
    if (filters.minPrice) {
      baseConditions.push(sqlOp`${providerServices.price} >= ${filters.minPrice}`);
    }
    if (filters.maxPrice) {
      baseConditions.push(sqlOp`${providerServices.price} <= ${filters.maxPrice}`);
    }
    if (filters.minRating) {
      baseConditions.push(sqlOp`COALESCE(${providerServices.averageRating}, 0) >= ${filters.minRating}`);
    }
    // An empty theme list is "no theme filter": untagged listings stay in the result.
    if (filters.themeIds && filters.themeIds.length > 0) {
      baseConditions.push(inArray(providerServices.themeId, filters.themeIds));
    }
    // CN-1c-UI: an optional serviceType narrows the same gate. It adds no sort key.
    if (filters.serviceType) {
      baseConditions.push(eq(providerServices.serviceType, filters.serviceType));
    }

    // Clamp to 200 so no single request can dump the entire table.
    const limit = Math.min(filters.limit || 20, 200);
    const offset = filters.offset || 0;

    // Weighted document: name ranks above description (setweight A vs B).
    const tsVector = sqlOp`(setweight(to_tsvector('english', coalesce(${providerServices.serviceName}, '')), 'A') || setweight(to_tsvector('english', coalesce(${providerServices.description}, '')), 'B'))`;

    // Sort expression shared by both search paths; relevance (when present) is prepended.
    const sortOrder = (relevance: ReturnType<typeof sqlOp> | null) => {
      const keys: any[] = [];
      if (relevance) keys.push(desc(relevance));
      switch (filters.sortBy) {
        case "rating": keys.push(sqlOp`COALESCE(${providerServices.averageRating}, 0) DESC`); break;
        case "price_low": keys.push(sqlOp`${providerServices.price} ASC NULLS LAST`); break;
        case "price_high": keys.push(sqlOp`${providerServices.price} DESC NULLS LAST`); break;
        case "reviews": keys.push(desc(providerServices.reviewCount)); break;
      }
      keys.push(desc(providerServices.bookingsCount));
      keys.push(asc(providerServices.id));
      return keys;
    };

    let pageServices: ProviderService[] = [];
    let total = 0;
    let suggestion: string | null = null;

    const runSearch = async (matchCondition: ReturnType<typeof sqlOp> | null, relevance: ReturnType<typeof sqlOp> | null) => {
      const where = matchCondition ? and(...baseConditions, matchCondition) : and(...baseConditions);
      const [{ value: cnt }] = await db.select({ value: count() }).from(providerServices).where(where);
      if (cnt === 0) return 0;
      const rawPage = await db.select().from(providerServices)
        .where(where)
        .orderBy(...sortOrder(relevance))
        .limit(limit)
        .offset(offset);
      pageServices = rawPage.map(DatabaseStorage.normalizeServiceImage);
      return cnt;
    };

    if (filters.query) {
      // Primary path: full-text search ranked by ts_rank.
      const tsQuery = sqlOp`websearch_to_tsquery('english', ${filters.query})`;
      total = await runSearch(
        sqlOp`${tsVector} @@ ${tsQuery}`,
        sqlOp`ts_rank(${tsVector}, ${tsQuery})`,
      );

      if (total === 0) {
        // Fuzzy fallback: trigram similarity against the name (typo tolerance —
        // "resturant", "kayacking"). word_similarity tolerates the query being a
        // fragment of a longer name.
        total = await runSearch(
          sqlOp`(word_similarity(${filters.query}, ${providerServices.serviceName}) > 0.35 OR similarity(${providerServices.serviceName}, ${filters.query}) > 0.3)`,
          sqlOp`GREATEST(word_similarity(${filters.query}, ${providerServices.serviceName}), similarity(${providerServices.serviceName}, ${filters.query}))`,
        );
      }

      if (total === 0) {
        // "Did you mean…?" — closest service name by trigram similarity, only when
        // it is plausibly close (threshold keeps garbage suggestions out).
        const [closest] = await db
          .select({
            name: providerServices.serviceName,
            sim: sqlOp<number>`similarity(${providerServices.serviceName}, ${filters.query})`,
          })
          .from(providerServices)
          .where(and(
            eq(providerServices.status, "active"),
            eq(providerServices.approvalStatus, "approved"),
            notPool,
            notRideListingSql(providerServices.id),
            sqlOp`similarity(${providerServices.serviceName}, ${filters.query}) > 0.2`,
          ))
          .orderBy(sqlOp`similarity(${providerServices.serviceName}, ${filters.query}) DESC`)
          .limit(1);
        suggestion = closest?.name ?? null;
      }
    } else {
      total = await runSearch(null, null);
    }

    // Packages RETIRED (ledger 2026-09-03-expert-templates-consumer-sunset): unified search
    // used to return matching `expert_templates` alongside services. That lane's detail page,
    // feed and purchase path are gone, so a search hit had nowhere to land — search never
    // returns a result a reader cannot open (§13). `ready_made_trips` is the surviving store
    // lane and has its own feed; it was never part of this query.

    // Enrich page results with real provider name, profile image, portfolio-wide avg rating,
    // and businessName from service_provider_forms as a secondary name fallback when the
    // users row has no firstName/lastName set.
    let enrichedServices: (ProviderService & { providerFirstName?: string | null; providerLastName?: string | null; providerImageUrl?: string | null; providerRating?: string | null; providerBusinessName?: string | null; providerHandle?: string | null; providerRole?: string | null })[] = pageServices;
    if (pageServices.length > 0) {
      const userIds = [...new Set(pageServices.map(s => s.userId))];
      const [userRows, ratingRows, formRows] = await Promise.all([
        db
          // handle: MP-2 storefront return path — nullable (migration 136); the client
          // renders no link when null (StorefrontLink rule 1: no dead /p/ links).
          // role: lets the client resolve a handle-less source link (2026-08-25-card-source-link)
          // — expert-family → /experts/:id, service_provider → their /providers card.
          .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, profileImageUrl: users.profileImageUrl, handle: users.handle, role: users.role })
          .from(users)
          .where(inArray(users.id, userIds)),
        db
          .select({
            userId: providerServices.userId,
            // Review-count-weighted average: sum(rating * reviews) / sum(reviews).
            // Only approved, active services count — unapproved listings must not
            // influence the public marketplace trust signal.
            // Returns NULL (-> null in JS) when no approved service has any reviews.
            avgRating: sqlOp<string | null>`
              CASE WHEN sum(${providerServices.reviewCount}) = 0 OR sum(${providerServices.reviewCount}) IS NULL
                   THEN NULL
                   ELSE sum(${providerServices.averageRating}::numeric * ${providerServices.reviewCount}::numeric)
                        / sum(${providerServices.reviewCount}::numeric)
              END`,
          })
          .from(providerServices)
          .where(and(
            inArray(providerServices.userId, userIds),
            eq(providerServices.status, "active"),
            eq(providerServices.approvalStatus, "approved"),
          ))
          .groupBy(providerServices.userId),
        db
          .select({ userId: serviceProviderForms.userId, businessName: serviceProviderForms.businessName, name: serviceProviderForms.name })
          .from(serviceProviderForms)
          .where(and(
            inArray(serviceProviderForms.userId, userIds),
            sqlOp`${serviceProviderForms.status} IS NULL OR ${serviceProviderForms.status} NOT IN ('rejected', 'deleted', 'deactivated')`,
          )),
      ]);
      const userMap = new Map(userRows.map(u => [u.id, u]));
      const ratingMap = new Map(ratingRows.map(r => [r.userId, r.avgRating]));
      const formMap = new Map(formRows.map(f => [f.userId, f]));
      enrichedServices = pageServices.map(s => {
        const u = userMap.get(s.userId);
        const avgRating = ratingMap.get(s.userId);
        const f = formMap.get(s.userId);
        // Secondary name fallback: prefer businessName, then the contact name from the form
        const providerBusinessName = f?.businessName || f?.name || null;
        return {
          ...s,
          providerFirstName: u?.firstName ?? null,
          providerLastName: u?.lastName ?? null,
          providerImageUrl: u?.profileImageUrl ?? null,
          providerRating: avgRating != null ? String(avgRating) : null,
          providerBusinessName,
          providerHandle: u?.handle ?? null,
          // Seller role for source-link resolution (2026-08-25-card-source-link);
          // classified client-side via @shared/roles isExpertRole/isProviderRole.
          providerRole: u?.role ?? null,
        };
      });
    }

    const themeIdsOnPage: string[] = [];
    const seenThemeIds = new Set<string>();
    for (const service of enrichedServices) {
      if (service.themeId && !seenThemeIds.has(service.themeId)) {
        seenThemeIds.add(service.themeId);
        themeIdsOnPage.push(service.themeId);
      }
    }
    const themeRows = themeIdsOnPage.length
      ? await db
          .select({ id: experienceThemes.id, slug: experienceThemes.slug, label: experienceThemes.label })
          .from(experienceThemes)
          .where(inArray(experienceThemes.id, themeIdsOnPage))
      : [];
    const themeById = new Map(themeRows.map((row) => [row.id, row]));

    return {
      // D3 leak-prevention: this function's one caller is GET /api/discover (unauthenticated
      // public search) — serviceFile is the pdf-delivery product itself and must never
      // surface pre-purchase. Redacted to null (not omitted) so the return type stays
      // ProviderService[].
      // S9 (ledger row 102) + Wave-3 integration: this site had never picked up T-REP's 8-field
      // strip (ledger row 101) — GET /api/discover was still carrying revenueShareRate and the
      // approval-workflow internals on the public wire, the same §18 read-leak class T-REP closed
      // on the detail and browse reads. Found by S9's strip audit, closed at integration (the
      // T-REP precedent: verified and fixed in the same landing). Redacted-to-null so the return
      // type is unchanged, exactly like getAllActiveServices.
      // themeSlug/themeLabel are null when the listing has no theme. The public payload never
      // says "Untagged" (that word is admin-only).
      services: enrichedServices.map((s) => {
        const theme = s.themeId ? themeById.get(s.themeId) : undefined;
        return {
          ...s,
          themeSlug: theme?.slug ?? null,
          themeLabel: theme?.label ?? null,
          serviceFile: null,
          joinLink: null,
          revenueShareRate: null,
          reviewedBy: null,
          rejectionReason: null,
          formStatus: null,
          submittedAt: null,
          reviewedAt: null,
          totalRevenue: null,
        };
      }),
      total,
      suggestion,
    };
  }

  // Cart Methods
  async getGuestCartItems(guestSessionId: string, experienceSlug?: string): Promise<any[]> {
    let whereCondition: any = eq(cartItems.guestSessionId, guestSessionId);
    if (experienceSlug) {
      whereCondition = and(eq(cartItems.guestSessionId, guestSessionId), eq(cartItems.experienceSlug, experienceSlug));
    }
    return this._enrichCartItems(whereCondition);
  }

  async getCartItems(userId: string, experienceSlug?: string): Promise<any[]> {
    let whereCondition: any = eq(cartItems.userId, userId);
    if (experienceSlug) {
      // Include unslugged items (Discover add-to-cart sets no experienceSlug) alongside the
      // experience's own items. A strict eq() filter made Discover-origin items vanish from the
      // cart whenever a lingering experience context set the filter — general-pool items belong
      // in every experience cart view until they're scoped to one.
      whereCondition = and(
        eq(cartItems.userId, userId),
        or(eq(cartItems.experienceSlug, experienceSlug), isNull(cartItems.experienceSlug)),
      );
    }
    return this._enrichCartItems(whereCondition);
  }

  async getCartItemById(id: string): Promise<any | undefined> {
    const [item] = await db.select().from(cartItems).where(eq(cartItems.id, id));
    return item;
  }

  private async _enrichCartItems(whereCondition: any): Promise<any[]> {
    const items = await db.select().from(cartItems).where(whereCondition);
    // Join with service details or custom venue details
    const enriched = await Promise.all(items.map(async (item) => {
      // Handle custom venues
      if (item.customVenueId) {
        const [venue] = await db.select().from(customVenues).where(eq(customVenues.id, item.customVenueId));
        if (venue) {
          return {
            ...item,
            isCustomVenue: true,
            service: {
              id: `custom-${venue.id}`,
              serviceName: "Venue Location",
              shortDescription: venue.name || venue.notes || "",
              price: venue.estimatedCost || "0",
              location: venue.address,
              providerName: "Custom Venue"
            },
            customVenue: venue
          };
        }
      }
      // Handle discover content items (gems, hotels, activities)
      if (item.contentId && item.contentType) {
        const meta = (item.contentMeta as Record<string, any>) || {};
        return {
          ...item,
          isContentItem: true,
          service: null,
          contentDisplay: {
            name: meta.name || item.contentId,
            imageUrl: meta.imageUrl || null,
            city: meta.city || null,
            description: meta.description || null,
            price: meta.price || null,
          },
        };
      }
      // Handle regular provider services
      if (item.serviceId) {
        const [service] = await db.select().from(providerServices).where(eq(providerServices.id, item.serviceId));
        let providerName = "Provider";
        if (service?.userId) {
          const [provider] = await db.select().from(users).where(eq(users.id, service.userId));
          if (provider) {
            providerName = [provider.firstName, provider.lastName].filter(Boolean).join(" ") || "Provider";
          }
        }
        let categorySlug: string | null = null;
        if (service?.categoryId) {
          const [cat] = await db.select({ slug: serviceCategories.slug }).from(serviceCategories).where(eq(serviceCategories.id, service.categoryId));
          categorySlug = cat?.slug ?? null;
        }
        // C3/FP-4 filed follow-up: expose the held slot's real date + times so the cart can show
        // "Time slot held at checkout: {date} {start}–{end}" instead of the date-only line (the
        // time-of-day lives only on vendor_availability_slots; rendering one without this join
        // would be fabrication). Null when the slot was deleted (FK SET NULL) — client falls back.
        let slot: { date: string; startTime: string | null; endTime: string | null } | null = null;
        if (item.slotId) {
          const [slotRow] = await db
            .select({
              date: vendorAvailabilitySlots.date,
              startTime: vendorAvailabilitySlots.startTime,
              endTime: vendorAvailabilitySlots.endTime,
            })
            .from(vendorAvailabilitySlots)
            .where(eq(vendorAvailabilitySlots.id, item.slotId));
          if (slotRow) slot = { date: String(slotRow.date), startTime: slotRow.startTime, endTime: slotRow.endTime };
        }
        // D3 leak-prevention: the cart is pre-purchase by definition (an item sitting in cart
        // has no confirmed booking yet) — serviceFile must never ride this read even though
        // it's the cart owner's own cart, or a buyer could add-to-cart, read the file URL, and
        // abandon the cart without ever paying.
        // S9 (ledger row 102): joinLink is the same shape of leak — a cart item has no
        // confirmed booking, so the provider's meeting link must not ride this read either.
        return {
          ...item,
          isCustomVenue: false,
          slot,
          service: service ? omitFields({ ...service, providerName, categorySlug }, ["serviceFile", "joinLink"] as const) : null,
        };
      }
      return { ...item, service: null };
    }));
    return enriched;
  }

  async addToCart(userId: string | null, item: { serviceId?: string; customVenueId?: string; contentType?: string; contentId?: string; contentMeta?: Record<string, any>; quantity?: number; partySize?: number | null; unitsPinnedToOne?: boolean; tripId?: string; scheduledDate?: Date; slotId?: string; notes?: string; experienceSlug?: string; guestSessionId?: string }): Promise<any> {
    if (!userId && !item.guestSessionId) {
      throw new Error("Either userId or guestSessionId is required");
    }
    if (!item.serviceId && !item.customVenueId && !item.contentId) {
      throw new Error("One of serviceId, customVenueId, or contentId is required");
    }

    // Build the owner match condition
    let ownerCondition: any;
    if (userId) {
      ownerCondition = eq(cartItems.userId, userId);
    } else {
      ownerCondition = eq(cartItems.guestSessionId, item.guestSessionId!);
    }

    // Build the item match condition (for deduplication)
    let itemCondition: any;
    if (item.customVenueId) {
      itemCondition = and(ownerCondition, eq(cartItems.customVenueId, item.customVenueId));
    } else if (item.serviceId) {
      itemCondition = and(ownerCondition, eq(cartItems.serviceId, item.serviceId));
    } else if (item.contentId) {
      itemCondition = and(ownerCondition, eq(cartItems.contentId, item.contentId));
    }

    if (item.experienceSlug && itemCondition) {
      itemCondition = and(itemCondition, eq(cartItems.experienceSlug, item.experienceSlug));
    }

    const [existing] = await db.select().from(cartItems).where(itemCondition);

    if (existing) {
      // §17 property rooms: contentMeta.checkIn signals a room-stay re-add — the traveler is
      // changing their dates on the SAME room, not adding another unit (quantity is meaningless
      // for a room). Replace the stay instead of incrementing quantity; every other item keeps
      // the additive-quantity behavior unchanged.
      const isRoomStayUpdate =
        item.contentMeta && typeof (item.contentMeta as Record<string, unknown>).checkIn === "string";
      // D-14 (ruling 2026-09-15, ledger `2026-09-15-d14-quantity-is-units`): an archetype that asks
      // NO unit count — a stay, a bundle, an artifact — is ONE unit however many times it is added.
      // The `+ 1` below is how a villa added twice came to be priced twice (`rate × quantity`), so a
      // pinned archetype's re-add SETS the count to one rather than incrementing it. The caller
      // decides which archetype that is through the ONE derivation (`@shared/cart-quantity`); this
      // writer never re-derives it (§18 rule 1). Every other listing keeps the additive behaviour.
      const [updated] = await db.update(cartItems)
        .set({
          quantity: item.unitsPinnedToOne
            ? 1
            : isRoomStayUpdate
              ? (existing.quantity || 1)
              : (existing.quantity || 1) + (item.quantity || 1),
          // The traveler's party answer rides a re-add only when they gave one — an absent key
          // never clears a saved count (§13, ruling 83's own posture).
          ...(item.partySize !== undefined ? { partySize: item.partySize } : {}),
          // C3: re-adding with a picked slot attaches (or replaces) the slot + its derived date.
          ...(item.slotId ? { slotId: item.slotId, scheduledDate: item.scheduledDate } : {}),
          ...(isRoomStayUpdate ? { contentMeta: item.contentMeta } : {}),
        })
        .where(eq(cartItems.id, existing.id))
        .returning();
      return updated;
    }

    const [newItem] = await db.insert(cartItems).values({
      userId: userId || null,
      guestSessionId: item.guestSessionId || null,
      serviceId: item.serviceId || null,
      customVenueId: item.customVenueId || null,
      contentType: item.contentType || null,
      contentId: item.contentId || null,
      contentMeta: item.contentMeta || {},
      experienceSlug: item.experienceSlug,
      quantity: item.quantity || 1,
      // D-14: written at birth when the add rail asked for it; `undefined` leaves the column NULL,
      // which is ruling 83's honest "the traveler never told us".
      ...(item.partySize !== undefined ? { partySize: item.partySize } : {}),
      tripId: item.tripId,
      scheduledDate: item.scheduledDate,
      slotId: item.slotId || null,
      notes: item.notes
    }).returning();
    return newItem;
  }

  async migrateGuestCart(guestSessionId: string, userId: string): Promise<{ migrated: number; deduplicated: number }> {
    const guestItems = await db.select().from(cartItems).where(eq(cartItems.guestSessionId, guestSessionId));
    if (guestItems.length === 0) return { migrated: 0, deduplicated: 0 };

    let migrated = 0;
    let deduplicated = 0;

    for (const guestItem of guestItems) {
      // Check if the authenticated cart already has this item
      let dupeCondition: any = eq(cartItems.userId, userId);
      if (guestItem.serviceId) {
        dupeCondition = and(dupeCondition, eq(cartItems.serviceId, guestItem.serviceId));
      } else if (guestItem.customVenueId) {
        dupeCondition = and(dupeCondition, eq(cartItems.customVenueId, guestItem.customVenueId));
      } else if (guestItem.contentId) {
        dupeCondition = and(dupeCondition, eq(cartItems.contentId, guestItem.contentId));
      } else {
        // No service, venue, or content item — just delete the orphan guest row
        await db.delete(cartItems).where(eq(cartItems.id, guestItem.id));
        continue;
      }
      if (guestItem.experienceSlug) {
        dupeCondition = and(dupeCondition, eq(cartItems.experienceSlug, guestItem.experienceSlug));
      }

      const [existing] = await db.select().from(cartItems).where(dupeCondition);
      if (existing) {
        // Deduplicate: remove guest row (user already has this item)
        await db.delete(cartItems).where(eq(cartItems.id, guestItem.id));
        deduplicated++;
      } else {
        // Migrate: assign to user
        await db.update(cartItems)
          .set({ userId, guestSessionId: null })
          .where(eq(cartItems.id, guestItem.id));
        migrated++;
      }
    }

    return { migrated, deduplicated };
  }

  async updateCartItem(id: string, updates: { quantity?: number; scheduledDate?: Date; notes?: string; pickupLocation?: unknown; partySize?: number | null }): Promise<any | undefined> {
    // Drizzle skips `undefined` keys, so an absent field is never touched; an explicit `null`
    // pickupLocation is a deliberate clear (§13 — the traveler removed their pickup ⇒ no surcharge).
    const [updated] = await db.update(cartItems)
      .set(updates as any)
      .where(eq(cartItems.id, id))
      .returning();
    return updated;
  }

  async removeFromCart(id: string): Promise<void> {
    await db.delete(cartItems).where(eq(cartItems.id, id));
  }

  async clearCart(userId: string, experienceSlug?: string): Promise<void> {
    if (experienceSlug) {
      await db.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.experienceSlug, experienceSlug)));
    } else {
      await db.delete(cartItems).where(eq(cartItems.userId, userId));
    }
  }

  /**
   * The clear AFTER A PAYMENT (ledger `2026-09-26-checkout-keeps-partner-lines`): every line of the
   * user's cart EXCEPT an unlinked partner content line — the SQL twin of `survivesCheckoutClear`
   * (`@shared/cart-content-line`). Refuses an empty owner, so it can never become a table-wide delete.
   */
  async clearCheckedOutCartLines(userId: string): Promise<void> {
    if (!userId) throw new Error("clearCheckedOutCartLines: owner required");
    await db.delete(cartItems).where(
      and(
        eq(cartItems.userId, userId),
        not(
          and(
            isNull(cartItems.serviceId),
            isNull(cartItems.customVenueId),
            isNull(cartItems.itineraryItemId),
            isNotNull(cartItems.contentType),
            isNotNull(cartItems.contentId),
          )!,
        ),
      ),
    );
  }

  // Contract Methods
  async getContract(id: string): Promise<any | undefined> {
    const [contract] = await db.select().from(userAndExpertContracts).where(eq(userAndExpertContracts.id, id));
    return contract;
  }

  /**
   * `travelerId` and `earnerId` are REQUIRED keys (migration 157), not optional extras — the
   * L28 pattern: put the principal in the signature so the compiler refuses a caller that
   * would mint another unattributable row. `earnerId` may be explicitly `null` (a service with
   * no owner on record — the same fallback branch checkout already handles for commission), but
   * it cannot be silently omitted. Every contract created without a principal is a row the read
   * gate can only ever show to an admin.
   */
  async createContract(contract: {
    title: string;
    tripTo: string;
    description: string;
    amount: string;
    attachment?: string;
    travelerId: string;
    earnerId: string | null;
  }): Promise<any> {
    const [newContract] = await db.insert(userAndExpertContracts).values({
      title: contract.title,
      tripTo: contract.tripTo,
      description: contract.description,
      amount: contract.amount,
      attachment: contract.attachment,
      travelerId: contract.travelerId,
      earnerId: contract.earnerId,
      status: "pending",
      isPaid: false
    }).returning();
    return newContract;
  }

  async updateContractStatus(id: string, status: string, paymentUrl?: string): Promise<any | undefined> {
    const [updated] = await db.update(userAndExpertContracts)
      .set({ 
        status, 
        paymentUrl: paymentUrl || undefined,
        isPaid: status === "paid" 
      })
      .where(eq(userAndExpertContracts.id, id))
      .returning();
    return updated;
  }

  // Notification Methods
  async getNotifications(userId: string, unreadOnly?: boolean): Promise<Notification[]> {
    if (unreadOnly) {
      return await db.select().from(notifications)
        .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))
        .orderBy(desc(notifications.createdAt));
    }
    return await db.select().from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt));
  }

  async getUnreadCount(userId: string): Promise<number> {
    const [result] = await db.select({ count: count() }).from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
    return result?.count || 0;
  }

  async createNotification(notification: InsertNotification): Promise<Notification> {
    const [newNotification] = await db.insert(notifications).values(notification).returning();
    // Locked Decision 53: the phone twin of the bell row — claimed once, consent-gated, never
    // throws (web-push.service.ts). The sweep covers any writer that does not come through here.
    if (newNotification?.id) {
      const id = newNotification.id;
      void dispatchMessagingEvent(
        "messaging.notification-create",
        "notification.created",
        { notificationId: id },
        { notificationId: id },
        async () => {
          const { dispatchPushForNotification } = await import("./services/web-push.service");
          await dispatchPushForNotification(id);
        },
      ).catch(() => undefined);
    }
    return newNotification;
  }

  // See the interface doc: the partial UNIQUE index IS the guard (§15 — the statement is the
  // guard, never a check-then-insert). `inserted` is what a caller gates a non-idempotent
  // sibling effect on, so a second pass can never send a second email.
  async createNotificationOnce(
    notification: InsertNotification & { dedupeKey: string },
  ): Promise<{ inserted: boolean }> {
    const rows = await db
      .insert(notifications)
      .values(notification)
      .onConflictDoNothing({
        target: notifications.dedupeKey,
        where: sql`dedupe_key IS NOT NULL`,
      })
      .returning({ id: notifications.id });
    // Locked Decision 53: push only the row this call actually inserted (a dedupe hit pushes nothing).
    if (rows[0]?.id) {
      const id = rows[0].id;
      void import("./services/web-push.service").then(({ dispatchPushForNotification }) => dispatchPushForNotification(id)).catch(() => undefined);
    }
    return { inserted: rows.length > 0 };
  }

  // See the interface doc. The statement IS the guard (§15): `notified_at IS NULL` means the first
  // writer wins and a later pass changes nothing and says so.
  async markReadyMadePurchaseNotified(purchaseId: string): Promise<{ stamped: boolean }> {
    const rows = await db
      .update(readyMadePurchases)
      .set({ notifiedAt: new Date() } as any)
      .where(and(eq(readyMadePurchases.id, purchaseId), isNull(readyMadePurchases.notifiedAt)))
      .returning({ id: readyMadePurchases.id });
    return { stamped: rows.length > 0 };
  }

  // Scoped to (id, userId) so a caller can only mutate their own notification — the WHERE is the
  // authorization (no read-then-check window, no cross-user write). Undefined = missing OR not
  // yours; callers return 404 for both so the id-space can't be probed.
  async markAsRead(id: string, userId: string): Promise<Notification | undefined> {
    const [updated] = await db.update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .returning();
    return updated;
  }

  async markAllAsRead(userId: string): Promise<void> {
    await db.update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, userId));
  }

  async deleteNotification(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .returning({ id: notifications.id });
    return deleted.length > 0;
  }

  // Experience Types Methods
  async getExperienceTypes(): Promise<ExperienceType[]> {
    return await db.select().from(experienceTypes)
      .where(eq(experienceTypes.isActive, true))
      .orderBy(experienceTypes.sortOrder);
  }

  async getExperienceType(id: string): Promise<ExperienceType | undefined> {
    const [result] = await db.select().from(experienceTypes).where(eq(experienceTypes.id, id));
    return result;
  }

  async getExperienceTypeBySlug(slug: string): Promise<ExperienceType | undefined> {
    const [result] = await db.select().from(experienceTypes).where(eq(experienceTypes.slug, slug));
    return result;
  }

  async getExperienceTemplateSteps(experienceTypeId: string): Promise<ExperienceTemplateStep[]> {
    return await db.select().from(experienceTemplateSteps)
      .where(eq(experienceTemplateSteps.experienceTypeId, experienceTypeId))
      .orderBy(experienceTemplateSteps.stepNumber);
  }

  // Experience Template Tabs & Filters Methods
  async getExperienceTemplateTabs(experienceTypeId: string): Promise<any[]> {
    const tabs = await db.select().from(experienceTemplateTabs)
      .where(and(
        eq(experienceTemplateTabs.experienceTypeId, experienceTypeId),
        eq(experienceTemplateTabs.isActive, true)
      ))
      .orderBy(experienceTemplateTabs.sortOrder);
    
    const tabsWithFilters = await Promise.all(tabs.map(async (tab) => {
      const filters = await this.getExperienceTemplateFilters(tab.id);
      return { ...tab, filters };
    }));
    
    return tabsWithFilters;
  }

  async getExperienceTemplateFilters(tabId: string): Promise<any[]> {
    const filters = await db.select().from(experienceTemplateFilters)
      .where(and(
        eq(experienceTemplateFilters.tabId, tabId),
        eq(experienceTemplateFilters.isActive, true)
      ))
      .orderBy(experienceTemplateFilters.sortOrder);
    
    const filtersWithOptions = await Promise.all(filters.map(async (filter) => {
      const options = await db.select().from(experienceTemplateFilterOptions)
        .where(and(
          eq(experienceTemplateFilterOptions.filterId, filter.id),
          eq(experienceTemplateFilterOptions.isActive, true)
        ))
        .orderBy(experienceTemplateFilterOptions.sortOrder);
      return { ...filter, options };
    }));
    
    return filtersWithOptions;
  }

  async getExperienceUniversalFilters(experienceTypeId: string): Promise<any[]> {
    const filters = await db.select().from(experienceUniversalFilters)
      .where(and(
        eq(experienceUniversalFilters.experienceTypeId, experienceTypeId),
        eq(experienceUniversalFilters.isActive, true)
      ))
      .orderBy(experienceUniversalFilters.sortOrder);
    
    const filtersWithOptions = await Promise.all(filters.map(async (filter) => {
      const options = await db.select().from(experienceUniversalFilterOptions)
        .where(and(
          eq(experienceUniversalFilterOptions.filterId, filter.id),
          eq(experienceUniversalFilterOptions.isActive, true)
        ))
        .orderBy(experienceUniversalFilterOptions.sortOrder);
      return { ...filter, options };
    }));
    
    return filtersWithOptions;
  }

  // User Experiences Methods
  /**
   * The caller's own experiences. ORDER IS CANONICAL AND SHARED WITH `getUserExperiencesByTrip`
   * (ledger `2026-09-04-event-order`; decision-maker ratified Sep 4 2026): `event_date ASC NULLS
   * LAST`, then `created_at ASC`.
   *
   * WHY IT CHANGED. This list is where the which-event picker gets a plan's events
   * (`/api/user-experiences` → `eventsForTrip`), while the slip's plancard DTO gets the same
   * events from `getUserExperiencesByTrip`. The two readers disagreed — this one was
   * `created_at DESC` — so the SAME events appeared in two different orders on two surfaces of the
   * same plan. `which-event.ts` rule 5 puts ordering deliberately in the server's hands precisely
   * so there is ONE authority for it; two server orderings is that rule defeated one layer down
   * (§18 rule 1). Chronological is the ratified answer: a plan reads forward in time, and undated
   * events sort last rather than jumping the queue on a NULL.
   *
   * This is a USER-scoped list, so it spans plans; the ordering is still well-defined because
   * `created_at ASC` breaks every tie a shared or absent `event_date` leaves.
   */
  async getUserExperiences(userId: string): Promise<UserExperience[]> {
    return await db.select().from(userExperiences)
      .where(eq(userExperiences.userId, userId))
      .orderBy(
        sql`${userExperiences.eventDate} ASC NULLS LAST`,
        // Ledger `2026-09-04-event-time-ui` (migration 282). WITHIN a day, a plan reads forward by
        // the clock — the ratified WhichEvent/TravelEvents artboards list the day's events in tee
        // order, not in the order somebody happened to tick them. NULLS LAST for the same reason
        // the date does it: an event with no time stated has not claimed a slot in the day's
        // sequence, so it sorts after the ones that have, rather than jumping the queue on a NULL.
        // It is a TIE-BREAK only — it can never reorder two different days — and `created_at ASC`
        // still settles two events on the same day at the same time.
        sql`${userExperiences.startTime} ASC NULLS LAST`,
        asc(userExperiences.createdAt),
      );
  }

  async getUserExperienceById(experienceId: string): Promise<UserExperience | null> {
    const [row] = await db.select().from(userExperiences)
      .where(eq(userExperiences.id, experienceId)).limit(1);
    return row ?? null;
  }

  /**
   * The EVENTS inside one plan (migration 277, ledger 2026-09-03-item-event-link). A plan is one
   * `trips` row and each event inside it is one `user_experiences` row bound by the pre-existing
   * nullable `trip_id` — there is no uniqueness on it, so many events per trip is the normal case
   * and this deliberately returns a LIST. AUTHORIZATION IS THE CALLER'S: this reads by trip alone,
   * exactly like `getItineraryItems`, and every caller gates the trip first.
   * Ordered by eventDate then createdAt, with undated events last — a plan whose events have no
   * dates yet still renders in a stable order rather than an arbitrary one.
   */
  async getUserExperiencesByTrip(tripId: string): Promise<UserExperience[]> {
    return await db.select().from(userExperiences)
      .where(eq(userExperiences.tripId, tripId))
      .orderBy(
        sql`${userExperiences.eventDate} ASC NULLS LAST`,
        // Ledger `2026-09-04-event-time-ui` (migration 282). WITHIN a day, a plan reads forward by
        // the clock — the ratified WhichEvent/TravelEvents artboards list the day's events in tee
        // order, not in the order somebody happened to tick them. NULLS LAST for the same reason
        // the date does it: an event with no time stated has not claimed a slot in the day's
        // sequence, so it sorts after the ones that have, rather than jumping the queue on a NULL.
        // It is a TIE-BREAK only — it can never reorder two different days — and `created_at ASC`
        // still settles two events on the same day at the same time.
        sql`${userExperiences.startTime} ASC NULLS LAST`,
        asc(userExperiences.createdAt),
      );
  }

  async getUserExperience(id: string): Promise<UserExperience | undefined> {
    const [result] = await db.select().from(userExperiences).where(eq(userExperiences.id, id));
    return result;
  }

  async createUserExperience(experience: InsertUserExperience & { userId: string }): Promise<UserExperience> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    const [newExperience] = await db.insert(userExperiences).values({ ...experience, trackingNumber }).returning();
    
    // Auto-register experience in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'experience',
      contentId: newExperience.id,
      ownerId: newExperience.userId,
      title: newExperience.title || 'Untitled Experience',
      status: 'draft',
      metadata: { location: newExperience.location },
    });
    
    return newExperience;
  }

  async updateUserExperience(id: string, updates: Partial<InsertUserExperience>): Promise<UserExperience | undefined> {
    const [updated] = await db.update(userExperiences)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(userExperiences.id, id))
      .returning();
    return updated;
  }

  async deleteUserExperience(id: string): Promise<void> {
    await db.delete(userExperiences).where(eq(userExperiences.id, id));
  }

  // User Experience Items Methods
  async getUserExperienceItems(userExperienceId: string): Promise<UserExperienceItem[]> {
    return await db.select().from(userExperienceItems)
      .where(eq(userExperienceItems.userExperienceId, userExperienceId))
      .orderBy(userExperienceItems.sortOrder);
  }

  async addUserExperienceItem(item: InsertUserExperienceItem): Promise<UserExperienceItem> {
    const [newItem] = await db.insert(userExperienceItems).values(item).returning();
    return newItem;
  }

  /**
   * Ownership predicate for a single `user_experience_items` row.
   *
   * The item table has NO `user_id` column — an item is owned through its parent
   * `user_experiences.user_id` — so the check is a subselect on the parent, applied INSIDE the
   * WHERE of the write itself. That placement is the point: it is the `markAsRead` /
   * `deleteNotification` shape (`and(eq(id), eq(userId))`), one derivative up. A read-then-write
   * pre-check in the route would be a TOCTOU and, worse, would leave this writer reachable
   * unowned by the next caller. A non-owner's UPDATE/DELETE matches zero rows.
   */
  private ownedExperienceItem(id: string, userId: string) {
    return and(
      eq(userExperienceItems.id, id),
      inArray(
        userExperienceItems.userExperienceId,
        db.select({ id: userExperiences.id })
          .from(userExperiences)
          .where(eq(userExperiences.userId, userId)),
      ),
    );
  }

  async updateUserExperienceItem(id: string, userId: string, updates: Partial<InsertUserExperienceItem>): Promise<UserExperienceItem | undefined> {
    const [updated] = await db.update(userExperienceItems)
      .set(updates)
      .where(this.ownedExperienceItem(id, userId))
      .returning();
    return updated;
  }

  async removeUserExperienceItem(id: string, userId: string): Promise<boolean> {
    const deleted = await db.delete(userExperienceItems)
      .where(this.ownedExperienceItem(id, userId))
      .returning({ id: userExperienceItems.id });
    return deleted.length > 0;
  }

  // Expert Experience Types Methods
  async getExpertExperienceTypes(expertId: string): Promise<ExpertExperienceType[]> {
    return await db.select().from(expertExperienceTypes)
      .where(eq(expertExperienceTypes.expertId, expertId));
  }

  async getExpertsByExperienceType(experienceTypeId: string): Promise<any[]> {
    const results = await db.select({
      expertExperienceType: expertExperienceTypes,
    }).from(expertExperienceTypes)
      .where(eq(expertExperienceTypes.experienceTypeId, experienceTypeId));
    return results;
  }

  async addExpertExperienceType(data: InsertExpertExperienceType): Promise<ExpertExperienceType> {
    const [result] = await db.insert(expertExperienceTypes).values(data).returning();
    return result;
  }

  async removeExpertExperienceType(id: string): Promise<void> {
    await db.delete(expertExperienceTypes).where(eq(expertExperienceTypes.id, id));
  }

  // Custom Venues
  //
  // OWNER IS REQUIRED (ledger `2026-09-05-custom-venues-owner-scope`). Both readers below used to
  // treat `userId` as one OPTIONAL filter among three, so omitting it produced a query with no
  // WHERE clause at all — every custom venue on the table, addresses included. The route that
  // omitted it was unauthenticated, so that branch was reachable by anyone. The route is fixed;
  // this is the second layer, so a FUTURE caller cannot list the whole table by omission.
  //
  // It THROWS rather than returning []: an absent owner here is a programming error at the call
  // site, and a silent empty list would look like "this user has no venues" — a claim the caller
  // never made (§13). Nothing legitimately needs a cross-user listing; an admin surface that ever
  // does must query deliberately under the §2 blanket guard, not by leaving an argument off.
  async getCustomVenues(userId: string, tripId?: string, experienceType?: string): Promise<CustomVenue[]> {
    if (!userId) throw new Error("getCustomVenues requires an owner userId");
    const conditions = [eq(customVenues.userId, userId)];
    if (tripId) conditions.push(eq(customVenues.tripId, tripId));
    if (experienceType) conditions.push(eq(customVenues.experienceType, experienceType));

    return await db.select().from(customVenues).where(and(...conditions)).orderBy(desc(customVenues.createdAt));
  }

  async getCustomVenue(id: string): Promise<CustomVenue | undefined> {
    const [venue] = await db.select().from(customVenues).where(eq(customVenues.id, id));
    return venue;
  }

  async createCustomVenue(venue: InsertCustomVenue & { userId: string }): Promise<CustomVenue> {
    const [created] = await db.insert(customVenues).values(venue).returning();
    return created;
  }

  async updateCustomVenue(id: string, updates: Partial<InsertCustomVenue>): Promise<CustomVenue | undefined> {
    const [updated] = await db.update(customVenues).set(updates).where(eq(customVenues.id, id)).returning();
    return updated;
  }

  async deleteCustomVenue(id: string): Promise<void> {
    await db.delete(customVenues).where(eq(customVenues.id, id));
  }

  // Vendor Availability Slots
  async getVendorAvailabilitySlots(serviceId: string, date?: string): Promise<VendorAvailabilitySlot[]> {
    const conditions = [eq(vendorAvailabilitySlots.serviceId, serviceId)];
    if (date) conditions.push(eq(vendorAvailabilitySlots.date, date));
    return await db.select().from(vendorAvailabilitySlots).where(and(...conditions)).orderBy(vendorAvailabilitySlots.date);
  }

  // C2: month-range read for the public per-service availability calendar.
  async getVendorAvailabilitySlotsInRange(serviceId: string, startDate: string, endDate: string): Promise<VendorAvailabilitySlot[]> {
    return await db.select().from(vendorAvailabilitySlots)
      .where(and(
        eq(vendorAvailabilitySlots.serviceId, serviceId),
        gte(vendorAvailabilitySlots.date, startDate),
        lte(vendorAvailabilitySlots.date, endDate),
      ))
      .orderBy(vendorAvailabilitySlots.date);
  }

  async getProviderAvailabilitySlots(providerId: string): Promise<VendorAvailabilitySlot[]> {
    return await db.select().from(vendorAvailabilitySlots)
      .where(eq(vendorAvailabilitySlots.providerId, providerId))
      .orderBy(vendorAvailabilitySlots.date);
  }

  async getVendorAvailabilitySlot(id: string): Promise<VendorAvailabilitySlot | undefined> {
    const [slot] = await db.select().from(vendorAvailabilitySlots).where(eq(vendorAvailabilitySlots.id, id));
    return slot;
  }

  async createVendorAvailabilitySlot(slot: InsertVendorAvailabilitySlot): Promise<VendorAvailabilitySlot> {
    const [created] = await db.insert(vendorAvailabilitySlots).values(slot).returning();
    return created;
  }

  async updateVendorAvailabilitySlot(id: string, updates: Partial<InsertVendorAvailabilitySlot>): Promise<VendorAvailabilitySlot | undefined> {
    const [updated] = await db.update(vendorAvailabilitySlots)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(vendorAvailabilitySlots.id, id))
      .returning();
    return updated;
  }

  async deleteVendorAvailabilitySlot(id: string): Promise<void> {
    await db.delete(vendorAvailabilitySlots).where(eq(vendorAvailabilitySlots.id, id));
  }

  // C3 (§15): ATOMIC capacity claim — the conditional UPDATE is the concurrency guard. The
  // previous implementation was a check-then-update TOCTOU (two concurrent bookings could both
  // read bookedCount=0 and both "claim" the last spot, overbooking past capacity); it also had
  // zero callers, so this rewrite regresses nothing. Returns undefined when the slot is missing,
  // blocked, in the past, or full — the caller's "this slot just booked" signal. Claim the slot
  // FIRST, then create bookings / call Stripe; release via releaseSlot on a downstream failure.
  //
  // V-26 (ledger `2026-09-15-v26-slot-units`): the claim carries the LINE'S OWN UNIT COUNT. This
  // used to add exactly 1 whatever the line held, and guarded `booked_count < capacity` — which
  // refuses only an ALREADY-FULL slot, never an over-subscribing line. D-14
  // (`2026-09-15-d14-quantity-is-units`) derives `quantity = party_size` server-side for the
  // seat-shaped `in_person`/`hybrid` archetype, so a listing that ASKS for seats was charging for
  // three and debiting the provider's calendar one — a durable, visible discrepancy on the row.
  //
  // THE ARITHMETIC AND THE GUARD ARE IN THE SAME SINGLE STATEMENT (§15/C3): `+ units` in the SET
  // and `+ units <= capacity` in the WHERE, so the row transition itself is what decides, and a
  // concurrent claimer cannot pass a check this one already invalidated. REFUSED, NEVER CLAMPED
  // (§13): a 2-unit line against 1 remaining seat gets `undefined` — the same "this slot just
  // booked" signal a full slot gives — rather than a silently reduced claim nobody asked for.
  async bookSlot(id: string, units: number): Promise<VendorAvailabilitySlot | undefined> {
    assertPositiveSlotUnits(units, "bookSlot");
    const result = await db.execute(sqlOp`
      UPDATE vendor_availability_slots
      SET booked_count = COALESCE(booked_count, 0) + ${units},
          status = CASE
            WHEN COALESCE(booked_count, 0) + ${units} >= COALESCE(capacity, 1) THEN 'fully_booked'
            ELSE status
          END,
          updated_at = NOW()
      WHERE id = ${id}
        AND status <> 'blocked'
        AND date >= CURRENT_DATE
        AND COALESCE(booked_count, 0) + ${units} <= COALESCE(capacity, 1)
      RETURNING *
    `);
    return (result.rows?.[0] as VendorAvailabilitySlot | undefined) ?? undefined;
  }

  // C3: compensation for a failed multi-slot claim (and the future refund-release path). Never
  // drops below zero; re-opens a fully_booked slot when capacity frees up (blocked stays blocked).
  //
  // V-26: gives back the SAME number of units the claim took. Widening the claim without widening
  // this would leak a slot's capacity permanently on every cancel/refund, which is why both halves
  // ship together. The caller decides `units` from what the booking RECORDED it claimed
  // (`deriveClaimedSlotUnits`), never from what the line was priced at — see that helper.
  async releaseSlot(id: string, units: number): Promise<void> {
    assertPositiveSlotUnits(units, "releaseSlot");
    await db.execute(sqlOp`
      UPDATE vendor_availability_slots
      SET booked_count = GREATEST(COALESCE(booked_count, 0) - ${units}, 0),
          status = CASE
            WHEN status = 'fully_booked' AND GREATEST(COALESCE(booked_count, 0) - ${units}, 0) < COALESCE(capacity, 1)
              THEN 'available'
            ELSE status
          END,
          updated_at = NOW()
      WHERE id = ${id}
    `);
  }

  // Coordination States
  async getCoordinationStates(userId: string): Promise<CoordinationState[]> {
    return await db.select().from(coordinationStates)
      .where(eq(coordinationStates.userId, userId))
      .orderBy(desc(coordinationStates.updatedAt));
  }

  async getCoordinationState(id: string): Promise<CoordinationState | undefined> {
    const [state] = await db.select().from(coordinationStates).where(eq(coordinationStates.id, id));
    return state;
  }

  async getCoordinationStatesByTripId(tripId: string): Promise<CoordinationState[]> {
    return await db.select().from(coordinationStates)
      .where(eq(coordinationStates.tripId, tripId))
      .orderBy(desc(coordinationStates.updatedAt));
  }

  async getActiveCoordinationState(userId: string, experienceType: string): Promise<CoordinationState | undefined> {
    const [state] = await db.select().from(coordinationStates)
      .where(and(
        eq(coordinationStates.userId, userId),
        eq(coordinationStates.experienceType, experienceType),
        or(
          eq(coordinationStates.status, "intake"),
          eq(coordinationStates.status, "expert_matching"),
          eq(coordinationStates.status, "vendor_discovery"),
          eq(coordinationStates.status, "itinerary_generation"),
          eq(coordinationStates.status, "optimization"),
          eq(coordinationStates.status, "booking_coordination")
        )
      ))
      .orderBy(desc(coordinationStates.updatedAt));
    return state;
  }

  async createCoordinationState(state: InsertCoordinationState): Promise<CoordinationState> {
    const stateWithHistory = {
      ...state,
      stateHistory: [{ status: "intake", timestamp: new Date().toISOString(), action: "created" }]
    };
    const [created] = await db.insert(coordinationStates).values(stateWithHistory).returning();
    return created;
  }

  async updateCoordinationState(id: string, updates: Partial<InsertCoordinationState>): Promise<CoordinationState | undefined> {
    const [updated] = await db.update(coordinationStates)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(coordinationStates.id, id))
      .returning();
    return updated;
  }

  /**
   * V-25(b) (§15/§18b; ledger `2026-09-15-v23-v25-from-state-guards`). THE TRANSITION IS THE GUARD.
   *
   * This writer was a SELECT, a JS append and an unconditional `UPDATE … WHERE id = ?`, with the
   * route's ordering check done against the row that SELECT returned. §15 names that shape by hand:
   * a check-then-update is the TOCTOU bug, not a guard. Two concurrent advances both read
   * `vendor_discovery`, both passed the forward check, and the later write won — and because the
   * history was read-modify-written, the LOSER'S TRANSITION WAS ERASED from the one record of who
   * advanced what, which is the worse half: the audit trail disagreed with the row silently.
   *
   * Three things changed and all three are load-bearing:
   *   1. `expectedFromStatuses` — the SAME parameter shape, in the SAME 4th position, as
   *      `updateServiceBookingStatus` (§18 rule 1: the guard is delegated, not re-invented). Absent
   *      ⇒ the previous unconditional behaviour verbatim, so no caller is changed by existing.
   *   2. The history append is ONE SQL expression inside the same UPDATE —
   *      `COALESCE(state_history,'[]'::jsonb) || <entry>::jsonb` — so the entry is appended to
   *      whatever the row holds AT WRITE TIME. A losing writer now appends nothing (its UPDATE
   *      matches no row); a winning writer can never clobber a concurrent append.
   *   3. `completed_at` is stamped only on the transition INTO completed
   *      (`COALESCE(completed_at, NOW())`), never re-stamped by a second `completed` write.
   *
   * §13 on the history entry: `status` and `timestamp` are written LAST, so the row's own record of
   * what happened is the SERVER's answer and never a value the caller put in `historyEntry` — an
   * audit trail whose subject the client can name is not an audit trail.
   *
   * NOT IN THIS WRITER: which transitions are LEGAL for which actor. That is the route's question,
   * and the traveler arm's ordering rule is owned by D-36..D-39 (punchlist D-39) — see the route.
   */
  async updateCoordinationStatus(id: string, status: string, historyEntry?: any, expectedFromStatuses?: readonly string[]): Promise<CoordinationState | undefined> {
    // The entry is wrapped in an ARRAY so the `||` is an array-to-array concat: `state_history` is
    // jsonb defaulting to `[]` at both the ORM and the DB (migration 000), and array || object also
    // appends, but array || array says what is meant and cannot be read as a merge.
    const entry = JSON.stringify([{ ...historyEntry, status, timestamp: new Date().toISOString() }]);

    const guard = expectedFromStatuses && expectedFromStatuses.length > 0
      ? and(eq(coordinationStates.id, id), inArray(coordinationStates.status, expectedFromStatuses as string[]))
      : eq(coordinationStates.id, id);

    const updateData: any = {
      status,
      stateHistory: sql`COALESCE(${coordinationStates.stateHistory}, '[]'::jsonb) || ${entry}::jsonb`,
      updatedAt: new Date(),
    };
    if (status === "completed") updateData.completedAt = sql`COALESCE(${coordinationStates.completedAt}, NOW())`;

    const [updated] = await db.update(coordinationStates)
      .set(updateData)
      .where(guard)
      .returning();
    // `undefined` now means EITHER no such row OR a lost race / wrong from-state. The route reads the
    // row for its own 404, so it can tell those apart; this writer deliberately does not guess.
    return updated;
  }

  async deleteCoordinationState(id: string): Promise<void> {
    await db.delete(coordinationStates).where(eq(coordinationStates.id, id));
  }

  // Coordination Bookings
  async getCoordinationBookings(coordinationId: string): Promise<CoordinationBooking[]> {
    return await db.select().from(coordinationBookings)
      .where(eq(coordinationBookings.coordinationId, coordinationId))
      .orderBy(coordinationBookings.scheduledDate);
  }

  async getCoordinationBooking(id: string): Promise<CoordinationBooking | undefined> {
    const [booking] = await db.select().from(coordinationBookings).where(eq(coordinationBookings.id, id));
    return booking;
  }

  async createCoordinationBooking(booking: InsertCoordinationBooking): Promise<CoordinationBooking> {
    const [created] = await db.insert(coordinationBookings).values(booking).returning();
    return created;
  }

  async updateCoordinationBooking(id: string, updates: Partial<InsertCoordinationBooking>): Promise<CoordinationBooking | undefined> {
    const [updated] = await db.update(coordinationBookings)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(coordinationBookings.id, id))
      .returning();
    return updated;
  }

  async confirmCoordinationBooking(id: string, bookingReference: string, confirmationDetails?: any): Promise<CoordinationBooking | undefined> {
    const [updated] = await db.update(coordinationBookings)
      .set({
        status: "confirmed",
        bookingReference,
        confirmationDetails: confirmationDetails || {},
        confirmedAt: new Date(),
        updatedAt: new Date()
      })
      .where(eq(coordinationBookings.id, id))
      .returning();
    return updated;
  }

  async deleteCoordinationBooking(id: string): Promise<void> {
    await db.delete(coordinationBookings).where(eq(coordinationBookings.id, id));
  }

  // Expert Service Categories & Offerings
  // expert_service_categories was NOT dropped by migration 013 (that migration says
  // "intentionally NOT dropped here") and migration 030 restores/seeds it (7 rows + FK).
  // It is the read-only ESO onboarding catalog (the signup category picker). The old
  // `return []` stub — written on the false "dropped by 013" premise — left
  // /api/expert-service-categories permanently EMPTY, so the expert service-listings and
  // travel-expert onboarding category pickers had no options. Now reads the live table.
  async getExpertServiceCategories(): Promise<any[]> {
    return await db.select().from(expertServiceCategories)
      .orderBy(expertServiceCategories.sortOrder);
  }

  async getActiveExpertOfferingTypes(): Promise<any[]> {
    return await db.select({
      id: expertOfferingTypes.id,
      offeringTypeKey: expertOfferingTypes.offeringTypeKey,
      serviceTier: expertOfferingTypes.serviceTier,
      displayName: expertOfferingTypes.displayName,
      tagline: expertOfferingTypes.tagline,
      deliveryFormats: expertOfferingTypes.deliveryFormats,
      isSurprising: expertOfferingTypes.isSurprising,
      sortOrder: expertOfferingTypes.sortOrder,
    })
    .from(expertOfferingTypes)
    .where(eq(expertOfferingTypes.isActive, true))
    .orderBy(expertOfferingTypes.sortOrder);
  }

  async getExpertServiceOfferings(categoryId?: string): Promise<any[]> {
    if (categoryId) {
      return await db.select().from(expertServiceOfferings)
        .where(eq(expertServiceOfferings.categoryId, categoryId))
        .orderBy(expertServiceOfferings.sortOrder);
    }
    return await db.select().from(expertServiceOfferings).orderBy(expertServiceOfferings.sortOrder);
  }

  // expert_selected_services was dropped by migration 013.
  // Services are now stored in provider_services (canonical table).
  async getExpertSelectedServices(expertId: string): Promise<any[]> {
    // OWNER view — returns the expert's own listings regardless of approval (their pipeline). NOT public.
    return await db.select().from(providerServices)
      .where(eq(providerServices.userId, expertId));
  }

  // F2 public read-gate variant: the approved+active subset of an expert's listings, for PUBLIC
  // surfaces (the /api/experts/:id/services profile page and the experts-browse card embed). Keeps
  // the owner view (above) ungated so an expert still sees their own submitted/draft listings.
  // D3 leak-prevention: every caller of this function is a public surface (verified — see the
  // two call sites), so serviceFile is stripped HERE rather than at each call site.
  // S9 (ledger row 102): joinLink joins the strip — an expert's public profile listing card is
  // a pre-purchase surface with no confirmed booking behind it.
  async getApprovedServicesForExpert(expertId: string): Promise<any[]> {
    const rows = await db.select().from(providerServices)
      .where(and(
        eq(providerServices.userId, expertId),
        eq(providerServices.approvalStatus, "approved"),
        eq(providerServices.status, "active"),
        publicListingOwnerSql(providerServices.userId),
      ));
    // `revenueShareRate` added by ledger `2026-09-05-experts-public-projection`. Both callers of
    // this method are PUBLIC and unauthenticated — `GET /api/experts/:id/services` and the
    // `selectedServices` embed on `getExpertsWithProfiles` — so the per-listing commission split
    // was world-readable. §18 forbids the column being client-SETTABLE and ruling 42 stripped it
    // from both write rails; publishing it on an anonymous read is the same column one direction
    // over. No client reads it (verified repo-wide: the only client references are
    // `pricing-fees.ts`/`pricing-fees-drawer.tsx` documenting its ABSENCE, plus the admin
    // services table, which reads its own admin endpoint).
    return rows.map((r) => toPublicListing(omitFields(r, ["serviceFile", "joinLink", "revenueShareRate"] as const))); // CP-1
  }

  async addExpertSelectedService(expertId: string, serviceOfferingId: string, customPrice?: string): Promise<any> {
    const [offering] = await db.select().from(expertServiceOfferings)
      .where(eq(expertServiceOfferings.id, serviceOfferingId));
    if (!offering) return null;
    // Provenance defect fix (ledger 2026-08-22-provenance-defects): this path previously raw-inserted
    // a born-'approved'/'active' row with a hardcoded revenueShareRate — bypassing the F2 born-submitted
    // clamp (migration 111), the §18 rate derivation, the tracking number, and the content registry.
    // Delegating to createProviderService restores all four; the listing now enters the review queue
    // like every other create. status:'active' is the owner-console visibility state — public reads
    // still gate on approval_status='approved' (F2 read-side gate).
    return await this.createProviderService({
      userId: expertId,
      serviceName: offering.name,
      description: offering.description ?? undefined,
      serviceType: 'planning',
      price: customPrice || offering.price || '0',
      priceType: 'fixed',
      deliveryMethod: 'async_messaging',
      status: 'active',
      createdVia: 'catalog',
      sourceRef: serviceOfferingId,
    } as any);
  }

  async removeExpertSelectedService(expertId: string, serviceOfferingId: string): Promise<void> {
    const [offering] = await db.select({ name: expertServiceOfferings.name })
      .from(expertServiceOfferings)
      .where(eq(expertServiceOfferings.id, serviceOfferingId));
    if (!offering) return;
    // Financial-history guard: this matches by owner+name, so resolve the concrete row ids
    // first, then run each through the guarded delete (suspend when bookings exist —
    // service_bookings.service_id is ON DELETE CASCADE).
    const rows = await db.select({ id: providerServices.id })
      .from(providerServices)
      .where(and(
        eq(providerServices.userId, expertId),
        eq(providerServices.serviceName, offering.name)
      ));
    for (const row of rows) {
      await guardedDeleteProviderService(row.id);
    }
  }

  // Expert Specializations
  async getExpertSpecializations(expertId: string): Promise<any[]> {
    return await db.select().from(expertSpecializations)
      .where(eq(expertSpecializations.expertId, expertId));
  }

  async addExpertSpecialization(expertId: string, specialization: string): Promise<any> {
    const [created] = await db.insert(expertSpecializations).values({
      expertId,
      specialization
    }).returning();
    return created;
  }

  async removeExpertSpecialization(expertId: string, specialization: string): Promise<void> {
    await db.delete(expertSpecializations)
      .where(and(
        eq(expertSpecializations.expertId, expertId),
        eq(expertSpecializations.specialization, specialization)
      ));
  }

  // Get experts with full profile (experience types, services, specializations)
  async getExpertsWithProfiles(experienceTypeId?: string): Promise<any[]> {
    // Get all users with any expert-like role
    const expertRoles = ["expert", "travel_expert", "local_expert", "event_planner", "executive_assistant"];
    // A stated order: without one Postgres returns heap order, which moves whenever a user row is
    // updated, and the feed (which leads with the first expert) swapped its experts between reloads.
    const experts = await db.select().from(users).where(inArray(users.role, expertRoles)).orderBy(asc(users.id));
    // One query for every expert's rating (board task #1665), rather than one per expert.
    const earnerRatings = await loadEarnerRatings(experts.map((expert) => expert.id));

    const expertsWithProfiles = await Promise.all(experts.map(async (expert) => {
      // Get expert's experience types
      const expTypes = await db.select({
        id: expertExperienceTypes.id,
        experienceTypeId: expertExperienceTypes.experienceTypeId,
        proficiencyLevel: expertExperienceTypes.proficiencyLevel,
        yearsExperience: expertExperienceTypes.yearsExperience,
        experienceType: experienceTypes
      })
      .from(expertExperienceTypes)
      .leftJoin(experienceTypes, eq(expertExperienceTypes.experienceTypeId, experienceTypes.id))
      .where(eq(expertExperienceTypes.expertId, expert.id));

      // Get expert's services
      const services = await this.getApprovedServicesForExpert(expert.id); // F2: public browse embed — approved only

      // Get expert's specializations
      const specializations = await this.getExpertSpecializations(expert.id);

      // Get expert's local expert form for additional info
      const form = await this.getLocalExpertForm(expert.id);

      // Expert-level rating: the ONE earner-rating rule (`earner-rating.service.ts`, board task
      // #1665) — the mean of every approved review row naming this expert, the same figure their
      // storefront shows. It used to be a review-count-weighted mean of the denormalized
      // provider_services.average_rating/review_count, which can be stale and which a paused
      // listing's reviews dropped out of, so /experts and /s/:handle could disagree. null → "New".
      const { averageRating: expertAverageRating, reviewCount: totalReviews } =
        earnerRatings.get(expert.id) ?? { averageRating: null, reviewCount: 0 };

      return {
        ...expert,
        experienceTypes: expTypes,
        selectedServices: services,
        specializations: specializations.map(s => s.specialization),
        expertForm: form,
        // Public display fields surfaced top-level from the expert's form (the
        // profile editor + cards read them off the expert object directly).
        displayName: form?.displayName ?? null,
        headline: form?.headline ?? null,
        city: form?.city ?? null,
        country: form?.country ?? null,
        languages: (form?.languages as string[] | null) ?? [],
        // Computed expert-level aggregate (overrides any column of the same name).
        averageRating: expertAverageRating,
        reviewCount: totalReviews,
      };
    }));

    // SECURITY GATE: local_expert role users MUST have an approved local_expert_forms row
    // to appear anywhere on the platform.  Users who somehow acquire role='local_expert'
    // without completing the approval flow (no form at all, or status='pending'/'rejected')
    // must be excluded from every public-facing expert surface.
    //
    // Other expert roles (travel_expert, event_planner, executive_assistant) have separate
    // onboarding paths and are not gated by local_expert_forms here.
    const approvedExperts = expertsWithProfiles.filter(expert => {
      if (expert.role === 'local_expert') {
        return expert.expertForm?.status === 'approved';
      }
      return true;
    });

    // Project down to the PUBLIC shape before returning to any API consumer (ledger
    // `2026-09-05-experts-public-projection`; §14's read clause + §19's allowlist posture).
    //
    // This used to be a three-name DENYLIST — `password`, `instagramAccessToken`,
    // `instagramUserId` deleted off the spread `users` row — over a thirty-six-column table
    // whose every other column therefore went out. All three callers of this method are
    // UNAUTHENTICATED public routes, so `email`, `notificationEmail`, `homeCity`, the four
    // `stripe*`/payout columns, `commissionOverrideExpertSharePercent` (a §18 rate),
    // `suspensionReason`, `preferences` and the rest were world-readable for every expert
    // account — as was the whole `local_expert_forms` row hanging off `expertForm`, `govId`
    // and `travelLicence` included.
    //
    // `toPublicExpert` is the ONE projector (§18 rule 1); the three routes apply it AGAIN as
    // the second layer, the placement §18 requires ("so every caller is covered"). It runs
    // AFTER the approval gate above deliberately — that gate reads the raw `expertForm.status`,
    // which is not a published field.
    //
    // Filter by experience type if provided
    if (experienceTypeId) {
      return toPublicExperts(
        approvedExperts.filter(expert =>
          expert.experienceTypes.some((et: any) => et.experienceTypeId === experienceTypeId)
        )
      );
    }

    return toPublicExperts(approvedExperts);
  }

  // Expert Custom Services
  // === Expert Custom Services ===
  //
  // Consolidated in migration 0007: these now read/write provider_services
  // filtered by approval_status. The legacy expert_custom_services table is
  // retained (parallel-run) until 0008 drops it. Shape is mapped back to
  // ProviderServiceListing so route consumers don't change.

  private mapProviderServiceToListing(ps: ProviderService): ProviderServiceListing {
    return {
      id: ps.id,
      expertId: ps.userId,
      title: ps.serviceName,
      description: ps.description ?? null,
      categoryName: null,
      existingCategoryId: null,
      price: ps.price as any,
      duration: ps.duration ?? null,
      deliverables: ps.deliverables as any,
      cancellationPolicy: ps.cancellationPolicy ?? null,
      leadTime: ps.leadTime ?? null,
      // CS-1 item 1: a blocked place's cover and gallery are hidden on this read too.
      imageUrl: hideBlockedListingImages(ps as any).serviceImage ?? null,
      galleryImages: hideBlockedListingImages(ps as any).galleryImages as any,
      experienceTypes: ps.experienceTypes as any,
      status: (ps.approvalStatus ?? "draft") as any,
      submittedAt: ps.submittedAt ?? null,
      reviewedAt: ps.reviewedAt ?? null,
      reviewedBy: ps.reviewedBy ?? null,
      rejectionReason: ps.rejectionReason ?? null,
      isActive: ps.status === "active",
      bookingsCount: ps.bookingsCount ?? 0,
      averageRating: ps.averageRating ?? "0",
      createdAt: ps.createdAt,
      updatedAt: ps.updatedAt,
    } as ProviderServiceListing;
  }

  async getProviderServiceListings(expertId: string): Promise<ProviderServiceListing[]> {
    const rows = await db.select().from(providerServices)
      .where(eq(providerServices.userId, expertId))
      .orderBy(desc(providerServices.createdAt));
    return rows.map(r => this.mapProviderServiceToListing(r));
  }

  async getProviderServiceListingById(id: string): Promise<ProviderServiceListing | undefined> {
    const [row] = await db.select().from(providerServices).where(eq(providerServices.id, id));
    return row ? this.mapProviderServiceToListing(row) : undefined;
  }

  async getProviderServiceListingsByStatus(status: string): Promise<ProviderServiceListing[]> {
    const rows = await db.select().from(providerServices)
      .where(eq(providerServices.approvalStatus, status))
      .orderBy(desc(providerServices.submittedAt));
    return rows.map(r => this.mapProviderServiceToListing(r));
  }

  async createProviderServiceListing(expertId: string, service: InsertProviderServiceListing): Promise<ProviderServiceListing> {
    // Single taxonomy: experts use service_categories directly (no mapping from expert_service_categories).
    // categoryId comes from the form as a service_categories.id, passed through as-is.
    const categoryId = (service as any).categoryId || null;

    const trackingNumber = await this.generateTrackingNumber('TRV');
    const [newRow] = await db.insert(providerServices).values({
      userId: expertId,
      serviceName: service.title,
      description: service.description ?? null,
      serviceType: "planning",
      categoryId,
      price: service.price as any,
      priceType: "fixed",
      duration: service.duration ?? null,
      deliveryMethod: "async_messaging",
      cancellationPolicy: (service as any).cancellationPolicy ?? null,
      leadTime: (service as any).leadTime ?? null,
      deliverables: (service as any).deliverables ?? [],
      experienceTypes: (service as any).experienceTypes ?? [],
      galleryImages: (service as any).galleryImages ?? [],
      serviceImage: (service as any).imageUrl ?? null,
      whatIncluded: (service as any).deliverables ?? [],
      approvalStatus: "draft",
      status: "draft",
      trackingNumber,
      createdVia: "listing", // Creation provenance (2026-08-23): the expert service-listings rail.
    }).returning();

    await this.registerContent({
      trackingNumber,
      contentType: 'service',
      contentId: newRow.id,
      ownerId: newRow.userId,
      title: newRow.serviceName,
      status: 'draft',
      metadata: { serviceType: newRow.serviceType, categoryId: newRow.categoryId, approvalStatus: 'draft' },
    });

    return this.mapProviderServiceToListing(newRow);
  }

  async updateProviderServiceListing(id: string, updates: Partial<InsertProviderServiceListing>): Promise<ProviderServiceListing | undefined> {
    const patch: any = { updatedAt: new Date() };
    if (updates.title !== undefined) patch.serviceName = updates.title;
    if (updates.description !== undefined) patch.description = updates.description;
    if (updates.price !== undefined) patch.price = updates.price;
    if (updates.duration !== undefined) patch.duration = updates.duration;
    if ((updates as any).deliverables !== undefined) {
      patch.deliverables = (updates as any).deliverables;
      patch.whatIncluded = (updates as any).deliverables;
    }
    if ((updates as any).cancellationPolicy !== undefined) patch.cancellationPolicy = (updates as any).cancellationPolicy;
    if ((updates as any).leadTime !== undefined) patch.leadTime = (updates as any).leadTime;
    // P0-1: the second door onto the same column. Same rule, same reason (shared/listing-cover.ts):
    // the proxy path is a derived read value, so a caller handing it back means "unchanged".
    if ((updates as any).imageUrl !== undefined && !coverValueIsServerDerived((updates as any).imageUrl)) {
      patch.serviceImage = (updates as any).imageUrl;
    } else if (coverValueIsServerDerived((updates as any).imageUrl)) {
      console.warn(`[P0-1] updateProviderServiceListing(${id}): dropped an imageUrl that was a cover proxy path - the stored cover is kept unchanged.`);
    }
    if ((updates as any).galleryImages !== undefined) patch.galleryImages = (updates as any).galleryImages;
    if ((updates as any).experienceTypes !== undefined) patch.experienceTypes = (updates as any).experienceTypes;

    const [row] = await db.update(providerServices)
      .set(patch)
      .where(eq(providerServices.id, id))
      .returning();
    return row ? this.mapProviderServiceToListing(row) : undefined;
  }

  async submitProviderServiceListing(id: string): Promise<ProviderServiceListing | undefined> {
    const [row] = await db.update(providerServices)
      .set({ approvalStatus: "submitted", submittedAt: new Date(), updatedAt: new Date() })
      .where(eq(providerServices.id, id))
      .returning();
    return row ? this.mapProviderServiceToListing(row) : undefined;
  }

  // `goLive` (QA_PUNCH_LIST.md P0 / DECISIONS.md ruling 53's amending ruling): admin approval
  // ALWAYS sets approvalStatus="approved" (preserves the admin's review work), but only sets
  // status="active" when the caller has already confirmed the LISTING OWNER satisfies the
  // publish-verification predicate (resolvePublishVerification — server/routes/admin.routes.ts
  // is the sole caller and resolves it against the owner, never the acting admin). Otherwise
  // the row lands approved + status="draft" — held, not publicly live, by construction:
  // approved+draft is distinguishable from approved+paused (the owner's own Pause toggle,
  // which this method never writes) so the auto-activation sweep can promote the former and
  // must never touch the latter.
  async approveProviderServiceListing(id: string, reviewedBy: string, goLive: boolean): Promise<ProviderServiceListing | undefined> {
    const [row] = await db.update(providerServices)
      .set({
        approvalStatus: "approved",
        status: goLive ? "active" : "draft",
        reviewedAt: new Date(),
        reviewedBy,
        rejectionReason: null,
        updatedAt: new Date(),
      })
      .where(eq(providerServices.id, id))
      .returning();
    return row ? this.mapProviderServiceToListing(row) : undefined;
  }

  async rejectProviderServiceListing(id: string, reviewedBy: string, reason: string): Promise<ProviderServiceListing | undefined> {
    const [row] = await db.update(providerServices)
      .set({
        approvalStatus: "rejected",
        reviewedAt: new Date(),
        reviewedBy,
        rejectionReason: reason,
        updatedAt: new Date(),
      })
      .where(eq(providerServices.id, id))
      .returning();
    return row ? this.mapProviderServiceToListing(row) : undefined;
  }

  async deleteProviderServiceListing(id: string): Promise<void> {
    // Financial-history guard: suspend instead of delete when bookings reference the row
    // (service_bookings.service_id is ON DELETE CASCADE — see service-delete-guard).
    await guardedDeleteProviderService(id);
  }

  async getApprovedProviderServiceListingsForExperts(expertIds: string[]): Promise<ProviderServiceListing[]> {
    if (expertIds.length === 0) return [];
    const rows = await db.select().from(providerServices)
      .where(and(
        eq(providerServices.approvalStatus, "approved"),
        eq(providerServices.status, "active"),
        inArray(providerServices.userId, expertIds),
      ));
    return rows.map(r => this.mapProviderServiceToListing(r));
  }

  // Destination Calendar Events
  async getDestinationEvents(country: string, city?: string, status?: string): Promise<DestinationEvent[]> {
    const conditions = [eq(destinationEvents.country, country)];
    if (city) conditions.push(eq(destinationEvents.city, city));
    if (status) conditions.push(eq(destinationEvents.status, status));
    return await db.select().from(destinationEvents).where(and(...conditions)).orderBy(destinationEvents.startMonth);
  }

  async getApprovedDestinationEvents(country: string, city?: string): Promise<DestinationEvent[]> {
    const conditions = [
      eq(destinationEvents.country, country),
      eq(destinationEvents.status, "approved")
    ];
    if (city) conditions.push(eq(destinationEvents.city, city));
    return await db.select().from(destinationEvents).where(and(...conditions)).orderBy(destinationEvents.startMonth);
  }

  async getDestinationEventById(id: string): Promise<DestinationEvent | undefined> {
    const [event] = await db.select().from(destinationEvents).where(eq(destinationEvents.id, id));
    return event;
  }

  async getContributorDestinationEvents(contributorId: string): Promise<DestinationEvent[]> {
    return await db.select().from(destinationEvents)
      .where(eq(destinationEvents.contributorId, contributorId))
      .orderBy(desc(destinationEvents.createdAt));
  }

  async getPendingDestinationEvents(): Promise<DestinationEvent[]> {
    return await db.select().from(destinationEvents)
      .where(eq(destinationEvents.status, "pending"))
      .orderBy(desc(destinationEvents.createdAt));
  }

  async createDestinationEvent(event: InsertDestinationEvent): Promise<DestinationEvent> {
    const [newEvent] = await db.insert(destinationEvents).values(event).returning();
    return newEvent;
  }

  async updateDestinationEvent(id: string, updates: Partial<InsertDestinationEvent>): Promise<DestinationEvent | undefined> {
    const [updated] = await db.update(destinationEvents)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(destinationEvents.id, id))
      .returning();
    return updated;
  }

  async submitDestinationEvent(id: string): Promise<DestinationEvent | undefined> {
    const [updated] = await db.update(destinationEvents)
      .set({ status: "pending", updatedAt: new Date() })
      .where(eq(destinationEvents.id, id))
      .returning();
    return updated;
  }

  async approveDestinationEvent(id: string, reviewedBy: string): Promise<DestinationEvent | undefined> {
    const [updated] = await db.update(destinationEvents)
      .set({ 
        status: "approved", 
        reviewedAt: new Date(), 
        reviewedBy, 
        rejectionReason: null,
        updatedAt: new Date() 
      })
      .where(eq(destinationEvents.id, id))
      .returning();
    return updated;
  }

  async rejectDestinationEvent(id: string, reviewedBy: string, reason: string): Promise<DestinationEvent | undefined> {
    const [updated] = await db.update(destinationEvents)
      .set({ 
        status: "rejected", 
        reviewedAt: new Date(), 
        reviewedBy, 
        rejectionReason: reason,
        updatedAt: new Date() 
      })
      .where(eq(destinationEvents.id, id))
      .returning();
    return updated;
  }

  async deleteDestinationEvent(id: string): Promise<void> {
    await db.delete(destinationEvents).where(eq(destinationEvents.id, id));
  }

  // Destination Seasons
  // ── FX rates & geocode fallbacks (migration 217) ────────────────────────────
  async getLatestFxRates(): Promise<{ rates: Record<string, number>; updatedAt: Date | null } | null> {
    const rows = await db.select().from(fxRates);
    if (rows.length === 0) return null;
    const rates: Record<string, number> = {};
    let updatedAt: Date | null = null;
    for (const row of rows) {
      rates[row.currencyCode] = row.rateToUsd;
      if (!updatedAt || row.updatedAt > updatedAt) updatedAt = row.updatedAt;
    }
    return { rates, updatedAt };
  }

  async upsertFxRates(rates: Record<string, number>): Promise<number> {
    let upserted = 0;
    for (const [code, rate] of Object.entries(rates)) {
      if (!Number.isFinite(rate) || rate <= 0) continue;
      await db
        .insert(fxRates)
        .values({ currencyCode: code, rateToUsd: rate, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: fxRates.currencyCode,
          set: { rateToUsd: rate, updatedAt: new Date() },
        });
      upserted++;
    }
    return upserted;
  }

  async getGeocodeFallback(cityName: string): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
    const slug = cityName.trim().toLowerCase();
    if (!slug) return null;
    const [row] = await db.select().from(geocodeFallbacks).where(eq(geocodeFallbacks.slug, slug)).limit(1);
    if (!row) return null;
    return { lat: row.lat, lng: row.lng, formattedAddress: row.formattedAddress };
  }

  async getDestinationSeasons(country: string, city?: string): Promise<DestinationSeason[]> {
    const conditions = [eq(destinationSeasons.country, country)];
    if (city) conditions.push(eq(destinationSeasons.city, city));
    return await db.select().from(destinationSeasons).where(and(...conditions)).orderBy(destinationSeasons.month);
  }

  async createDestinationSeason(season: InsertDestinationSeason): Promise<DestinationSeason> {
    const [newSeason] = await db.insert(destinationSeasons).values({ ...season, ...PUBLIC_REUSABLE_TAGS }).returning();
    return newSeason;
  }

  async updateDestinationSeason(id: string, updates: Partial<InsertDestinationSeason>): Promise<DestinationSeason | undefined> {
    const [updated] = await db.update(destinationSeasons)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(destinationSeasons.id, id))
      .returning();
    return updated;
  }

  async deleteDestinationSeason(id: string): Promise<void> {
    await db.delete(destinationSeasons).where(eq(destinationSeasons.id, id));
  }

  // Get unique countries with calendar data
  async getCalendarCountries(): Promise<string[]> {
    const events = await db.selectDistinct({ country: destinationEvents.country }).from(destinationEvents).where(eq(destinationEvents.status, "approved"));
    const seasons = await db.selectDistinct({ country: destinationSeasons.country }).from(destinationSeasons);
    const countries = new Set([...events.map(e => e.country), ...seasons.map(s => s.country)]);
    return Array.from(countries).sort();
  }

  // Location Cache
  async searchLocationCache(keyword: string, locationType?: string): Promise<LocationCache[]> {
    const now = new Date();
    const searchPattern = `%${keyword.toLowerCase()}%`;
    
    // Build conditions including expiration check at SQL level
    const conditions = [
      or(
        ilike(locationCache.name, searchPattern),
        ilike(locationCache.cityName, searchPattern),
        ilike(locationCache.iataCode, searchPattern),
        ilike(locationCache.detailedName, searchPattern)
      ),
      gt(locationCache.expiresAt, now) // SQL-level expiration filtering
    ];
    
    if (locationType) {
      conditions.push(eq(locationCache.locationType, locationType));
    }
    
    // Rank BEFORE the limit: with the seeded IATA dataset (flight-repoint, Aug 2026) a broad
    // substring like "san" matches far more than 20 rows — an unordered LIMIT would return an
    // arbitrary slice. Highest traveler_score (major airports) first, NULLS LAST for legacy rows.
    return await db.select()
      .from(locationCache)
      .where(and(...conditions))
      .orderBy(sql`${locationCache.travelerScore} DESC NULLS LAST`)
      .limit(20);
  }

  async upsertLocationCache(location: InsertLocationCache): Promise<LocationCache> {
    // Check if exists with same iataCode and locationType
    const existing = await db.select()
      .from(locationCache)
      .where(and(
        eq(locationCache.iataCode, location.iataCode),
        eq(locationCache.locationType, location.locationType)
      ))
      .limit(1);
    
    // Ensure expiresAt is set - default to 30 days if not provided
    const expiresAt = location.expiresAt || (() => {
      const date = new Date();
      date.setDate(date.getDate() + 30);
      return date;
    })();
    
    if (existing.length > 0) {
      // Update existing with refreshed expiration
      const [updated] = await db.update(locationCache)
        .set({ ...location, expiresAt, lastUpdated: new Date() })
        .where(eq(locationCache.id, existing[0].id))
        .returning();
      return updated;
    }
    
    // Insert new
    const [newLocation] = await db.insert(locationCache).values({ ...location, expiresAt }).returning();
    return newLocation;
  }

  async getLocationByIataCode(iataCode: string, locationType?: string): Promise<LocationCache | undefined> {
    const now = new Date();
    const conditions = [
      eq(locationCache.iataCode, iataCode),
      gt(locationCache.expiresAt, now) // Only return non-expired entries
    ];
    if (locationType) {
      conditions.push(eq(locationCache.locationType, locationType));
    }
    
    const [result] = await db.select()
      .from(locationCache)
      .where(and(...conditions))
      .limit(1);
    
    return result;
  }

  // Expert Templates
  async getExpertTemplates(filters?: { expertId?: string; isPublished?: boolean; approvalStatus?: string; category?: string; destination?: string }): Promise<ExpertTemplate[]> {
    const conditions = [];
    if (filters?.expertId) {
      conditions.push(eq(expertTemplates.expertId, filters.expertId));
    }
    if (filters?.isPublished !== undefined) {
      conditions.push(eq(expertTemplates.isPublished, filters.isPublished));
    }
    // Marketplace read-gate (D1a / §10 "safety before surfacing"): public surfaces pass
    // approvalStatus:'approved' so an unapproved (draft/submitted/rejected) template — even one the
    // expert has self-published — never leaks into the public feed. The owner console and admin
    // reads omit this filter intentionally (owner sees their own pipeline; admin sees the queue).
    if (filters?.approvalStatus) {
      conditions.push(eq(expertTemplates.approvalStatus, filters.approvalStatus));
    }
    if (filters?.category) {
      conditions.push(eq(expertTemplates.category, filters.category));
    }
    if (filters?.destination) {
      conditions.push(ilike(expertTemplates.destination, `%${filters.destination}%`));
    }
    
    // Quality ordering (packages-in-discovery): featured first, then proven sellers, then rating,
    // then recency — so the public feed and B4 surfaces lead with the strongest packages instead
    // of raw insertion order. Owner/admin reads share the ordering harmlessly.
    const ordering = [
      desc(expertTemplates.isFeatured),
      desc(expertTemplates.salesCount),
      desc(expertTemplates.averageRating),
      desc(expertTemplates.createdAt),
    ];
    if (conditions.length > 0) {
      return await db.select().from(expertTemplates).where(and(...conditions)).orderBy(...ordering);
    }
    return await db.select().from(expertTemplates).orderBy(...ordering);
  }

  async getExpertTemplate(id: string): Promise<ExpertTemplate | undefined> {
    const [template] = await db.select().from(expertTemplates).where(eq(expertTemplates.id, id));
    return template;
  }

  async createExpertTemplate(template: InsertExpertTemplate): Promise<ExpertTemplate> {
    const trackingNumber = await this.generateTrackingNumber('TRV');
    const [newTemplate] = await db.insert(expertTemplates).values({ ...template, trackingNumber }).returning();
    
    // Auto-register in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'template',
      contentId: newTemplate.id,
      ownerId: newTemplate.expertId,
      title: newTemplate.title,
      status: newTemplate.isPublished ? 'published' : 'draft',
      metadata: { destination: newTemplate.destination, category: newTemplate.category, price: newTemplate.price },
    });
    
    return newTemplate;
  }

  async updateExpertTemplate(id: string, updates: Partial<InsertExpertTemplate>): Promise<ExpertTemplate | undefined> {
    const [updated] = await db.update(expertTemplates)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(expertTemplates.id, id))
      .returning();
    return updated;
  }

  async deleteExpertTemplate(id: string): Promise<void> {
    await db.delete(expertTemplates).where(eq(expertTemplates.id, id));
  }

  // ── Approval workflow (marketplace activation, shared queue = Phase 4's queue) ──
  async getSubmittedExpertTemplates(): Promise<ExpertTemplate[]> {
    return await db.select().from(expertTemplates)
      .where(eq(expertTemplates.approvalStatus, "submitted"))
      .orderBy(desc(expertTemplates.submittedAt));
  }

  async submitExpertTemplate(id: string): Promise<ExpertTemplate | undefined> {
    const [row] = await db.update(expertTemplates)
      .set({ approvalStatus: "submitted", submittedAt: new Date(), updatedAt: new Date() })
      .where(eq(expertTemplates.id, id))
      .returning();
    return row;
  }

  async approveExpertTemplate(id: string, reviewedBy: string): Promise<ExpertTemplate | undefined> {
    const [row] = await db.update(expertTemplates)
      .set({ approvalStatus: "approved", reviewedAt: new Date(), reviewedBy, rejectionReason: null, updatedAt: new Date() })
      .where(eq(expertTemplates.id, id))
      .returning();
    return row;
  }

  async rejectExpertTemplate(id: string, reviewedBy: string, reason: string): Promise<ExpertTemplate | undefined> {
    const [row] = await db.update(expertTemplates)
      .set({ approvalStatus: "rejected", reviewedAt: new Date(), reviewedBy, rejectionReason: reason, updatedAt: new Date() })
      .where(eq(expertTemplates.id, id))
      .returning();
    return row;
  }

  async incrementTemplateView(id: string): Promise<void> {
    await db.update(expertTemplates)
      .set({ viewCount: sql`${expertTemplates.viewCount} + 1` })
      .where(eq(expertTemplates.id, id));
  }

  // Template Purchases
  async getTemplatePurchases(filters?: { buyerId?: string; expertId?: string }): Promise<TemplatePurchase[]> {
    const conditions = [];
    if (filters?.buyerId) {
      conditions.push(eq(templatePurchases.buyerId, filters.buyerId));
    }
    if (filters?.expertId) {
      conditions.push(eq(templatePurchases.expertId, filters.expertId));
    }
    
    if (conditions.length > 0) {
      return await db.select().from(templatePurchases).where(and(...conditions)).orderBy(desc(templatePurchases.purchasedAt));
    }
    return await db.select().from(templatePurchases).orderBy(desc(templatePurchases.purchasedAt));
  }

  async getTemplatePurchase(id: string): Promise<TemplatePurchase | undefined> {
    const [purchase] = await db.select().from(templatePurchases).where(eq(templatePurchases.id, id));
    return purchase;
  }

  async createTemplatePurchase(purchase: InsertTemplatePurchase): Promise<TemplatePurchase> {
    const [newPurchase] = await db.insert(templatePurchases).values(purchase).returning();
    
    // Update template sales count
    await db.update(expertTemplates)
      .set({ salesCount: sql`${expertTemplates.salesCount} + 1` })
      .where(eq(expertTemplates.id, purchase.templateId));
    
    // Record platform revenue for template sale
    const grossAmount = parseFloat(newPurchase.price || '0');
    const platformFee = parseFloat(newPurchase.platformFee || '0');
    const expertEarningsAmount = parseFloat(newPurchase.expertEarnings || '0');
    
    if (newPurchase.status === 'completed') {
      // Get template tracking number
      const [template] = await db.select({ trackingNumber: expertTemplates.trackingNumber })
        .from(expertTemplates)
        .where(eq(expertTemplates.id, purchase.templateId))
        .limit(1);
      
      // Record platform revenue if there's a platform fee
      if (platformFee > 0) {
        await this.recordPlatformRevenue({
          sourceType: 'template_commission',
          sourceId: newPurchase.id,
          trackingNumber: template?.trackingNumber || undefined,
          grossAmount: String(grossAmount),
          platformFee: String(platformFee),
          netAmount: String(platformFee * (1 - PROCESSING_FEE_RATE)),
          processingFees: String(platformFee * PROCESSING_FEE_RATE),
          expertId: newPurchase.expertId || undefined,
          expertEarnings: String(expertEarningsAmount),
          description: `Template sale commission`,
          status: 'recorded',
          transactionDate: new Date(),
        });
      }
      
      // Create expert earning record only if amount > 0
      if (newPurchase.expertId && expertEarningsAmount > 0) {
        await this.createExpertEarning({
          expertId: newPurchase.expertId,
          type: 'template_sale',
          amount: String(expertEarningsAmount),
          referenceId: newPurchase.id,
          referenceType: 'template_purchase',
          description: `Template sale earnings`,
          status: 'held', // escrow: born held (migration 112)
          availableAt: availableAtFor('template_sale'), // P2: real (gated on completed purchase) — clears after template window
        });
      }
    }
    
    return newPurchase;
  }

  async hasUserPurchasedTemplate(userId: string, templateId: string): Promise<boolean> {
    const [purchase] = await db.select()
      .from(templatePurchases)
      .where(and(
        eq(templatePurchases.buyerId, userId),
        eq(templatePurchases.templateId, templateId),
        eq(templatePurchases.status, 'completed')
      ))
      .limit(1);
    return !!purchase;
  }

  // Template Reviews
  async getTemplateReviews(templateId: string): Promise<TemplateReview[]> {
    return await db.select().from(templateReviews).where(eq(templateReviews.templateId, templateId)).orderBy(desc(templateReviews.createdAt));
  }

  async createTemplateReview(review: InsertTemplateReview): Promise<TemplateReview> {
    const [newReview] = await db.insert(templateReviews).values(review).returning();
    
    // Update template review count and average rating
    const allReviews = await this.getTemplateReviews(review.templateId);
    const avgRating = allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length;
    await db.update(expertTemplates)
      .set({ reviewCount: allReviews.length, averageRating: avgRating.toFixed(2) })
      .where(eq(expertTemplates.id, review.templateId));
    
    return newReview;
  }

  // Expert Earnings
  async getExpertEarnings(expertId: string): Promise<ExpertEarning[]> {
    return await db.select().from(expertEarnings).where(eq(expertEarnings.expertId, expertId)).orderBy(desc(expertEarnings.createdAt));
  }

  // Escrow earning summary (unified — migration 112 / docs/design/escrow-spine.md). ONE reducer for
  // both expert_earnings and provider_earnings. Vocabulary: held / releasable / paid_out / reversed.
  // Releasability is COMPUTED (Phase 1 has no release job yet): a 'releasable' row is payable; a 'held'
  // row is payable once its available_at clears AND it isn't disputed. This reproduces the old
  // status='available' && (available_at IS NULL|<=now) "ready" test exactly (the backfill mapped the old
  // ready rows to 'releasable' and gives new held rows an available_at). Keys {total,pending,available,
  // paidOut} are unchanged so callers don't break. 'reversed' is excluded from all buckets.
  private summarizeEscrowEarnings(
    earnings: Array<{ amount: string | null; status: string | null; availableAt: Date | null; disputeState?: string | null }>,
  ): { total: number; pending: number; available: number; paidOut: number } {
    const now = new Date();
    const amt = (e: { amount: string | null }) => parseFloat(e.amount || '0');
    const isReleasable = (e: { status: string | null; availableAt: Date | null; disputeState?: string | null }) =>
      e.status === 'releasable' ||
      (e.status === 'held' && e.availableAt !== null && new Date(e.availableAt) <= now && e.disputeState !== 'open');
    const live = earnings.filter(e => e.status !== 'reversed');
    return {
      total: live.reduce((sum, e) => sum + amt(e), 0),
      pending: live.filter(e => e.status !== 'paid_out' && !isReleasable(e)).reduce((sum, e) => sum + amt(e), 0),
      available: live.filter(isReleasable).reduce((sum, e) => sum + amt(e), 0),
      paidOut: live.filter(e => e.status === 'paid_out').reduce((sum, e) => sum + amt(e), 0),
    };
  }

  async getExpertEarningsSummary(expertId: string): Promise<{ total: number; pending: number; available: number; paidOut: number }> {
    return this.summarizeEscrowEarnings(await this.getExpertEarnings(expertId) as any);
  }

  async createExpertEarning(earning: InsertExpertEarning): Promise<ExpertEarning> {
    const [newEarning] = await db.insert(expertEarnings).values(earning).returning();
    return newEarning;
  }

  /**
   * The idempotent sibling of `createExpertEarning` — the `insertPlatformRevenueOnce` shape, one
   * table over (punchlist V-3b, ledger `2026-09-12-readymade-earning-retry`).
   *
   * §15: the STATEMENT is the guard. `ON CONFLICT DO NOTHING` lands against whichever partial
   * unique index covers the caller's identity (migration 203's `service_booking` mint guard;
   * migration 294's `ready_made_purchase` guard) — never a check-then-insert, which is the TOCTOU
   * bug this codebase has already paid for. A caller whose identity NO index covers gets the
   * plain-insert behaviour it always had, which is why `createExpertEarning` is untouched and
   * every one of its five existing callers keeps its exact behaviour.
   *
   * `inserted` is what a caller branches on when a dependent side-effect must happen once and only
   * once — the same signal `insertPlatformRevenueOnce` returns for exactly that reason.
   */
  async insertExpertEarningOnce(earning: InsertExpertEarning): Promise<{ row: ExpertEarning; inserted: boolean }> {
    const [newRow] = await db.insert(expertEarnings).values(earning).onConflictDoNothing().returning();
    if (newRow) return { row: newRow, inserted: true };

    // ON CONFLICT fired — return the canonical row that blocked us, found by the identity the
    // partial indexes are keyed on. Never invent one: a caller that cannot see the existing row
    // must hear about it (§13), which is what the throw below is.
    const [existing] = await db
      .select()
      .from(expertEarnings)
      .where(and(
        eq(expertEarnings.referenceId, earning.referenceId as string),
        eq(expertEarnings.referenceType, earning.referenceType as string),
      ))
      .limit(1);
    if (existing) return { row: existing, inserted: false };
    throw new Error("insertExpertEarningOnce: ON CONFLICT fired but no existing row found");
  }

  // Expert Payouts
  async getExpertPayouts(expertId: string): Promise<ExpertPayout[]> {
    return await db.select().from(expertPayouts).where(eq(expertPayouts.expertId, expertId)).orderBy(desc(expertPayouts.requestedAt));
  }

  async createExpertPayout(payout: InsertExpertPayout): Promise<ExpertPayout> {
    const [newPayout] = await db.insert(expertPayouts).values(payout).returning();
    return newPayout;
  }

  // Revenue Splits
  async getRevenueSplits(): Promise<RevenueSplit[]> {
    return await db.select().from(revenueSplits).where(eq(revenueSplits.isActive, true));
  }

  async getRevenueSplit(type: string): Promise<RevenueSplit | undefined> {
    const [split] = await db.select().from(revenueSplits)
      .where(and(eq(revenueSplits.type, type), eq(revenueSplits.isActive, true)));
    return split;
  }

  // Expert Tips
  async getExpertTips(expertId: string): Promise<ExpertTip[]> {
    return await db.select().from(expertTips)
      .where(eq(expertTips.expertId, expertId))
      .orderBy(desc(expertTips.createdAt));
  }

  async createExpertTip(tip: InsertExpertTip): Promise<ExpertTip> {
    // Resolve tip commission rates from booking_fee_configs (canonical source).
    // Falls back to hardcoded 25/75 if no "tip" row exists, but the startup seed
    // inserts a "tip" row with platform_fee=5 / expert_share=95 to match legacy behaviour. // fee-literal-ok: comment describing legacy seed, actual code uses resolveCommissionRates
    const { platformFeeRate } = await resolveCommissionRates({ category: 'tip' });
    const tipAmount = parseFloat(String(tip.amount));
    const platformFee = tipAmount * platformFeeRate;
    const expertAmount = tipAmount - platformFee;

    // Generate tracking number for content registry
    const trackingNumber = await this.generateTrackingNumber('TRV');

    const [newTip] = await db.insert(expertTips).values({
      ...tip,
      trackingNumber,
      platformFee: String(platformFee),
      expertAmount: String(expertAmount),
    }).returning();

    // Auto-register in content tracking system
    await this.registerContent({
      trackingNumber,
      contentType: 'tip',
      contentId: newTip.id,
      ownerId: tip.expertId,
      title: `Tip from traveler`,
      status: 'published',
    });

    // Create expert earning record only if amount > 0
    if (expertAmount > 0) {
      await this.createExpertEarning({
        expertId: tip.expertId,
        type: 'tip',
        amount: String(expertAmount),
        referenceId: newTip.id,
        referenceType: 'expert_tip',
        description: tip.message ? `Tip: ${tip.message.substring(0, 50)}` : 'Tip from traveler',
        status: 'held', // escrow: born held (migration 112)
        availableAt: availableAtFor('tip'), // P2: tip window (default 0 = immediate)
      });
    }

    // Record platform revenue from tip commission with tracking number
    if (platformFee > 0) {
      await this.recordPlatformRevenue({
        sourceType: 'tip_commission',
        sourceId: newTip.id,
        trackingNumber,
        grossAmount: String(tipAmount),
        platformFee: String(platformFee),
        netAmount: String(platformFee * (1 - PROCESSING_FEE_RATE)),
        processingFees: String(platformFee * PROCESSING_FEE_RATE),
        expertId: tip.expertId,
        expertEarnings: String(expertAmount),
        description: `Tip commission from ${tip.travelerId || 'traveler'}`,
        status: 'recorded',
        transactionDate: new Date(),
      });
    }

    return newTip;
  }

  async getTipsForExpert(expertId: string): Promise<{ tips: ExpertTip[]; totalAmount: number }> {
    const tips = await this.getExpertTips(expertId);
    const totalAmount = tips
      .filter(t => t.status === 'completed')
      .reduce((sum, t) => sum + parseFloat(t.expertAmount || '0'), 0);
    return { tips, totalAmount };
  }

  // Expert Referrals
  async getExpertReferrals(referrerId: string): Promise<ExpertReferral[]> {
    return await db.select().from(expertReferrals)
      .where(eq(expertReferrals.referrerId, referrerId))
      .orderBy(desc(expertReferrals.createdAt));
  }

  async createExpertReferral(referral: InsertExpertReferral): Promise<ExpertReferral> {
    const [newReferral] = await db.insert(expertReferrals).values(referral).returning();
    return newReferral;
  }

  async getReferralByCode(code: string): Promise<ExpertReferral | undefined> {
    const [referral] = await db.select().from(expertReferrals)
      .where(eq(expertReferrals.referralCode, code));
    return referral;
  }

  async updateReferralStatus(id: string, status: string, qualifiedAt?: Date): Promise<void> {
    await db.update(expertReferrals)
      .set({ status, qualifiedAt: qualifiedAt || new Date() })
      .where(eq(expertReferrals.id, id));

    // If status is qualified, create the referral bonus earning
    if (status === 'qualified') {
      const [referral] = await db.select().from(expertReferrals).where(eq(expertReferrals.id, id));
      if (referral) {
        await this.createExpertEarning({
          expertId: referral.referrerId,
          type: 'referral_bonus',
          amount: referral.bonusAmount || '50',
          referenceId: referral.id,
          referenceType: 'expert_referral',
          description: 'Referral bonus for new expert signup',
          status: 'held', // escrow: born held (migration 112)
          availableAt: availableAtFor('referral_bonus'), // P2: referral window (default 0 = immediate)
        });
      }
    }
  }

  // Affiliate Earnings
  async getAffiliateEarnings(expertId: string): Promise<AffiliateEarning[]> {
    return await db.select().from(affiliateEarnings)
      .where(eq(affiliateEarnings.expertId, expertId))
      .orderBy(desc(affiliateEarnings.createdAt));
  }

  async createAffiliateEarning(earning: InsertAffiliateEarning): Promise<AffiliateEarning> {
    const [newEarning] = await db.insert(affiliateEarnings).values(earning).returning();

    // Also create an expert earning record for the expert's share — only when there's a real
    // expert counterparty to credit (expert_earnings.expert_id is NOT NULL). R4/F7: the confirm
    // site can create an affiliate_earnings row with no expert assigned yet (an unclaimed
    // booking confirmed by an admin); skip the expert-earning side record rather than violating
    // the FK / crediting the wrong actor.
    if (earning.expertId) {
      await this.createExpertEarning({
        expertId: earning.expertId,
        type: 'affiliate_commission',
        amount: earning.expertShare,
        referenceId: newEarning.id,
        referenceType: 'affiliate_earning',
        description: `Affiliate commission from booking`,
        status: 'held', // escrow: born held (migration 112)
        availableAt: availableAtFor('affiliate_commission'), // P2: clears after affiliate window
      });
    }

    return newEarning;
  }

  async getAffiliateEarningsSummary(expertId: string): Promise<{ total: number; pending: number; confirmed: number; paid: number }> {
    const earnings = await this.getAffiliateEarnings(expertId);

    return {
      total: earnings.reduce((sum, e) => sum + parseFloat(e.expertShare || '0'), 0),
      pending: earnings.filter(e => e.status === 'pending').reduce((sum, e) => sum + parseFloat(e.expertShare || '0'), 0),
      confirmed: earnings.filter(e => e.status === 'confirmed').reduce((sum, e) => sum + parseFloat(e.expertShare || '0'), 0),
      paid: earnings.filter(e => e.status === 'paid').reduce((sum, e) => sum + parseFloat(e.expertShare || '0'), 0),
    };
  }

  // Platform-wide affiliate revenue (the PLATFORM's cut, not any one expert's). Affiliate commission
  // is earned on external partner networks so it never flows through platform_revenue / Stripe — this
  // sums affiliate_earnings.platform_share across ALL rows so the admin revenue dashboard can show
  // affiliate alongside booking/template/optimization revenue. Read-only aggregate; by status.
  async getPlatformAffiliateRevenueSummary(): Promise<{ total: number; pending: number; confirmed: number; paid: number }> {
    const rows = await db.select().from(affiliateEarnings);
    const sum = (list: typeof rows) => list.reduce((s, e) => s + parseFloat(e.platformShare || "0"), 0);
    return {
      total: sum(rows),
      pending: sum(rows.filter((e) => e.status === "pending")),
      confirmed: sum(rows.filter((e) => e.status === "confirmed")),
      paid: sum(rows.filter((e) => e.status === "paid")),
    };
  }

  // === Provider Earnings & Payouts ===

  async getProviderEarnings(providerId: string): Promise<ProviderEarning[]> {
    return await db.select().from(providerEarnings).where(eq(providerEarnings.providerId, providerId)).orderBy(desc(providerEarnings.createdAt));
  }

  async getProviderEarningsSummary(providerId: string): Promise<{ total: number; pending: number; available: number; paidOut: number }> {
    return this.summarizeEscrowEarnings(await this.getProviderEarnings(providerId) as any);
  }

  // MONEY_MAP F-4: the cart-confirm transaction in server/services/booking.service.ts (~:716,
  // inside the atomic db.transaction) deliberately bypasses this canonical writer with a raw
  // `INSERT INTO provider_earnings` for transactional atomicity (booking confirm + earnings write
  // + revenue write must commit/roll back together). When changing this writer's columns or
  // side-effects, also update that raw tx INSERT in booking.service.ts — MONEY_MAP F-4.
  async createProviderEarning(earning: InsertProviderEarning): Promise<ProviderEarning> {
    const [newEarning] = await db.insert(providerEarnings).values(earning).returning();
    return newEarning;
  }

  // Escrow release (spine Phase 2 / docs/design/escrow-spine.md): flip held → releasable once the
  // clearance window has passed and no dispute is open. Atomic conditional UPDATE (the WHERE is the
  // guard) on both ledgers; idempotent — a second run matches nothing. NULL availableAt is never
  // released here (stuck-held rows stay held until an explicit backfill decision — Phase 2b). The
  // dispute check uses IS DISTINCT FROM so a NULL dispute_state still releases.
  async releaseMaturedEarnings(now: Date = new Date()): Promise<{ expert: number; provider: number }> {
    const expertRows = await db.update(expertEarnings)
      .set({ status: 'releasable' })
      .where(and(
        eq(expertEarnings.status, 'held'),
        isNotNull(expertEarnings.availableAt),
        lte(expertEarnings.availableAt, now),
        sqlOp`${expertEarnings.disputeState} IS DISTINCT FROM 'open'`,
      ))
      .returning({ id: expertEarnings.id });
    const providerRows = await db.update(providerEarnings)
      .set({ status: 'releasable', updatedAt: now })
      .where(and(
        eq(providerEarnings.status, 'held'),
        isNotNull(providerEarnings.availableAt),
        lte(providerEarnings.availableAt, now),
        sqlOp`${providerEarnings.disputeState} IS DISTINCT FROM 'open'`,
      ))
      .returning({ id: providerEarnings.id });
    return { expert: expertRows.length, provider: providerRows.length };
  }

  // ── Escrow Phase 3: booking-linked traveler confirm / dispute (docs/design/escrow-spine.md) ──
  // Earnings link to a booking via provider_earnings.source_id and expert_earnings.reference_id.

  /** Traveler confirmed completion → early-release the booking's held, undisputed earnings. */
  async releaseEarningsForBooking(bookingId: string, now: Date = new Date()): Promise<number> {
    const prov = await db.update(providerEarnings)
      .set({ status: 'releasable', availableAt: now, updatedAt: now })
      .where(and(
        eq(providerEarnings.sourceId, bookingId),
        eq(providerEarnings.status, 'held'),
        sqlOp`${providerEarnings.disputeState} IS DISTINCT FROM 'open'`,
      ))
      .returning({ id: providerEarnings.id });
    const exp = await db.update(expertEarnings)
      .set({ status: 'releasable', availableAt: now })
      .where(and(
        eq(expertEarnings.referenceId, bookingId),
        eq(expertEarnings.status, 'held'),
        sqlOp`${expertEarnings.disputeState} IS DISTINCT FROM 'open'`,
      ))
      .returning({ id: expertEarnings.id });
    return prov.length + exp.length;
  }

  /**
   * Set/clear the dispute flag on a booking's unpaid earnings.
   * open=true: a dispute blocks release — pull any unpaid earning (held OR releasable) back to
   *   `held` + `dispute_state='open'`, so the summary's held+dispute exclusion keeps it out of the
   *   payable balance. (releasable rows are only dispute-checked once forced back to held; that's
   *   the "disputed ⟹ held" invariant.) paid_out earnings are NOT touched — post-payout claw-back
   *   is Phase 4, not the automated spine.
   * open=false: dispute rejected — clear the flag; the earning stays held and re-clears via the
   *   release job/summary once its availableAt passes (already past for a completed booking).
   */
  async setBookingEarningsDispute(bookingId: string, open: boolean, now: Date = new Date()): Promise<number> {
    if (open) {
      const prov = await db.update(providerEarnings)
        .set({ status: 'held', disputeState: 'open', updatedAt: now })
        .where(and(eq(providerEarnings.sourceId, bookingId), sqlOp`${providerEarnings.status} IN ('held','releasable')`))
        .returning({ id: providerEarnings.id });
      const exp = await db.update(expertEarnings)
        .set({ status: 'held', disputeState: 'open' })
        .where(and(eq(expertEarnings.referenceId, bookingId), sqlOp`${expertEarnings.status} IN ('held','releasable')`))
        .returning({ id: expertEarnings.id });
      return prov.length + exp.length;
    }
    const prov = await db.update(providerEarnings)
      .set({ disputeState: 'none', updatedAt: now })
      .where(and(eq(providerEarnings.sourceId, bookingId), eq(providerEarnings.disputeState, 'open')))
      .returning({ id: providerEarnings.id });
    const exp = await db.update(expertEarnings)
      .set({ disputeState: 'none' })
      .where(and(eq(expertEarnings.referenceId, bookingId), eq(expertEarnings.disputeState, 'open')))
      .returning({ id: expertEarnings.id });
    return prov.length + exp.length;
  }

  // ── Escrow Phase 4: reversal (refund / dispute upheld) — docs/design/escrow-spine.md ──
  //
  // Reversal is only ever applied to money still in escrow (held OR releasable). paid_out earnings
  // are NEVER auto-clawed-back (ratified: "reversal only while held/releasable") — a post-payout
  // reversal is a manual admin action. reverseEarningsForBooking counts any paid_out earning it had
  // to skip so the caller can surface "manual clawback needed" instead of silently under-reversing.

  /**
   * Reverse a booking's in-escrow earnings: flip held/releasable → 'reversed' on both ledgers.
   * Atomic conditional UPDATE (the WHERE is the guard) → idempotent: a second call flips nothing.
   * paid_out rows are counted (skippedPaidOut) but left untouched — no automated post-payout clawback.
   */
  async reverseEarningsForBooking(bookingId: string, now: Date = new Date()): Promise<{ reversed: number; skippedPaidOut: number }> {
    const prov = await db.update(providerEarnings)
      .set({ status: 'reversed', updatedAt: now })
      .where(and(eq(providerEarnings.sourceId, bookingId), sqlOp`${providerEarnings.status} IN ('held','releasable')`))
      .returning({ id: providerEarnings.id });
    const exp = await db.update(expertEarnings)
      .set({ status: 'reversed' })
      .where(and(eq(expertEarnings.referenceId, bookingId), sqlOp`${expertEarnings.status} IN ('held','releasable')`))
      .returning({ id: expertEarnings.id });
    const paidProv = await db.select({ id: providerEarnings.id })
      .from(providerEarnings)
      .where(and(eq(providerEarnings.sourceId, bookingId), eq(providerEarnings.status, 'paid_out')));
    const paidExp = await db.select({ id: expertEarnings.id })
      .from(expertEarnings)
      .where(and(eq(expertEarnings.referenceId, bookingId), eq(expertEarnings.status, 'paid_out')));
    return { reversed: prov.length + exp.length, skippedPaidOut: paidProv.length + paidExp.length };
  }

  /**
   * Reverse a booking's recognised platform revenue. platform_revenue totals sum every row
   * regardless of status, so a reversal is a compensating NEGATIVE entry (double-entry) — that also
   * flows through recordPlatformRevenue into the daily summary, keeping both nets correct without
   * touching any reader. The original row's status is flipped to 'reversed' as the idempotency guard:
   * an atomic claim (WHERE status <> 'reversed') means a second call finds nothing and inserts no
   * second compensating row. Returns the number of original rows reversed.
   */
  /**
   * `fraction` (default 1) scales the compensating negative rows for POLICY PARTIAL refunds
   * (cancellation-policy.service.ts): a 50% refund inserts -0.5× rows, so the summed net keeps
   * the RETAINED half recognised as platform revenue instead of zeroing the whole booking.
   * The original row's status flip remains the idempotency guard either way — a retry (at any
   * fraction) finds nothing to reverse and inserts no second compensating row.
   */
  async reversePlatformRevenueForBooking(bookingId: string, now: Date = new Date(), fraction: number = 1): Promise<number> {
    const f = Math.min(Math.max(fraction, 0), 1);
    const originals = await db.update(platformRevenue)
      .set({ status: 'reversed' })
      .where(and(eq(platformRevenue.sourceId, bookingId), sqlOp`${platformRevenue.status} <> 'reversed'`))
      .returning();
    for (const o of originals) {
      const neg = (v: string | null) => (-(Math.round(parseFloat(v || '0') * f * 100) / 100)).toFixed(2);
      await this.recordPlatformRevenue({
        sourceType: o.sourceType,
        sourceId: o.sourceId,
        trackingNumber: o.trackingNumber,
        grossAmount: neg(o.grossAmount),
        platformFee: neg(o.platformFee),
        netAmount: neg(o.netAmount),
        processingFees: neg(o.processingFees),
        currency: o.currency,
        expertId: o.expertId,
        expertEarnings: neg(o.expertEarnings),
        providerId: o.providerId,
        providerEarnings: neg(o.providerEarnings),
        description: `Reversal of platform revenue ${o.id} (booking ${bookingId})`,
        metadata: { reversalOf: o.id, reason: 'escrow_reversal' },
        status: 'reversed',
        transactionDate: now,
      } as any);
    }
    return originals.length;
  }

  async getProviderPayouts(providerId: string): Promise<ProviderPayout[]> {
    return await db.select().from(providerPayouts).where(eq(providerPayouts.providerId, providerId)).orderBy(desc(providerPayouts.requestedAt));
  }

  async createProviderPayout(payout: InsertProviderPayout): Promise<ProviderPayout> {
    const [newPayout] = await db.insert(providerPayouts).values(payout).returning();
    return newPayout;
  }

  // Admin Payouts
  // NOTE: `users` has no `name` column (only firstName/lastName — see shared/models/auth.ts).
  // Selecting `users.name` here previously handed drizzle's query builder an undefined
  // field config, which threw inside orderSelectedFields ("Cannot convert undefined or
  // null to object") and 500'd this endpoint on every call. Select the raw columns and
  // compose the display name in JS, matching the join-filter(Boolean) convention used
  // elsewhere in this file (e.g. getAllExpertPayouts' siblings around line 3859/4031).
  async getAllExpertPayouts(status?: string): Promise<(ExpertPayout & { requesterName?: string; requesterEmail?: string })[]> {
    const conditions = status ? [eq(expertPayouts.status, status)] : [];
    const payouts = await db.select({
      id: expertPayouts.id,
      expertId: expertPayouts.expertId,
      amount: expertPayouts.amount,
      currency: expertPayouts.currency,
      payoutMethod: expertPayouts.payoutMethod,
      status: expertPayouts.status,
      processedAt: expertPayouts.processedAt,
      failureReason: expertPayouts.failureReason,
      transactionId: expertPayouts.transactionId,
      metadata: expertPayouts.metadata,
      requestedAt: expertPayouts.requestedAt,
      requesterFirstName: users.firstName,
      requesterLastName: users.lastName,
      requesterEmail: users.email,
    }).from(expertPayouts)
      .leftJoin(users, eq(expertPayouts.expertId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(expertPayouts.requestedAt));
    return payouts.map(({ requesterFirstName, requesterLastName, ...rest }) => ({
      ...rest,
      requesterName: [requesterFirstName, requesterLastName].filter(Boolean).join(" ") || undefined,
    }));
  }

  async getAllProviderPayouts(status?: string): Promise<(ProviderPayout & { requesterName?: string; requesterEmail?: string })[]> {
    const conditions = status ? [eq(providerPayouts.status, status)] : [];
    const payouts = await db.select({
      id: providerPayouts.id,
      providerId: providerPayouts.providerId,
      amount: providerPayouts.amount,
      currency: providerPayouts.currency,
      payoutMethod: providerPayouts.payoutMethod,
      status: providerPayouts.status,
      payoutReference: providerPayouts.payoutReference,
      notes: providerPayouts.notes,
      requestedAt: providerPayouts.requestedAt,
      processedAt: providerPayouts.processedAt,
      completedAt: providerPayouts.completedAt,
      requesterFirstName: users.firstName,
      requesterLastName: users.lastName,
      requesterEmail: users.email,
    }).from(providerPayouts)
      .leftJoin(users, eq(providerPayouts.providerId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(providerPayouts.requestedAt));
    return payouts.map(({ requesterFirstName, requesterLastName, ...rest }) => ({
      ...rest,
      requesterName: [requesterFirstName, requesterLastName].filter(Boolean).join(" ") || undefined,
    }));
  }

  // Task #141 (MONEY_MAP escrow gap): nothing ever wrote `paid_out` — a completed payout left the
  // earner's `releasable` sum ("available") unchanged, so the same money could be paid out twice
  // (a second self-service request or a second admin payout). Flipping only happens on the
  // pending/processing → 'completed' TRANSITION below (§15 — the atomic conditional UPDATE is the
  // guard), so both call sites for a completed payout — PATCH /api/admin/payouts/:id (post-transfer)
  // and the transfer.created/transfer.paid webhook — share this one choke point and only the first
  // to actually flip the row runs the earnings flip; the other sees 0 rows updated and no-ops.
  // `onlyFrom` narrows the completed transition (external mark-paid: pending or approved).
  // The Stripe path omits it and still matches any non-completed row, including processing.
  async updateExpertPayoutStatus(id: string, status: string, notes?: string, transactionId?: string, options?: PayoutStatusUpdateOptions): Promise<ExpertPayout> {
    const updates: any = { status };
    if (status === 'completed' || status === 'failed') updates.processedAt = new Date();
    if (notes) updates.failureReason = notes;
    if (transactionId) updates.transactionId = transactionId;
    if (status === 'completed' && options?.payoutMethod !== undefined) {
      updates.payoutMethod = externalPayoutMethod(options.payoutMethod);
    }

    if (status === 'failed') {
      return db.transaction(async (tx) => {
        const [updated] = await tx.update(expertPayouts).set(updates)
          // A processing row may already have been sent to Stripe. Only a
          // pre-transfer request can be rejected and have its reservation freed.
          .where(and(eq(expertPayouts.id, id), sqlOp`${expertPayouts.status} IN ('pending','approved')`))
          .returning();
        if (updated) {
          await tx.update(expertEarnings).set({ payoutId: null })
            .where(and(eq(expertEarnings.payoutId, id), eq(expertEarnings.status, 'releasable')));
          return updated;
        }
        const [existing] = await tx.select().from(expertPayouts).where(eq(expertPayouts.id, id));
        return existing as ExpertPayout;
      });
    }
    if (status !== 'completed') {
      const [updated] = await db.update(expertPayouts).set(updates).where(eq(expertPayouts.id, id)).returning();
      return updated;
    }

    return db.transaction(async (tx) => {
      const [updated] = await tx.update(expertPayouts)
        .set(updates)
        .where(and(eq(expertPayouts.id, id), completedPayoutGuard(expertPayouts.status, options)))
        .returning();
      if (!updated) {
        // Already completed by the other call site / a retry — idempotent no-op, no re-flip.
        if (options?.applied) options.applied.current = false;
        const [existing] = await tx.select().from(expertPayouts).where(eq(expertPayouts.id, id));
        return existing as ExpertPayout;
      }
      if (options?.applied) options.applied.current = true;
      await this.markEarningsPaidOutForPayoutTx(tx, 'expert', updated.expertId, id, parseFloat(updated.amount));
      return updated;
    });
  }

  // Atomic claim before a Stripe transfer (money-safety idempotency): flip to 'processing' ONLY
  // if not already completed/processing. Returns undefined if another caller already claimed/
  // completed it — the transition IS the concurrency guard, so a double-invocation transfers once.
  /**
   * Claim and reserve the ledger rows in one transaction.  payoutId is a reservation while the
   * rows remain releasable (it is changed to paid_out only after Stripe succeeds).  This avoids
   * the aggregate-payout check-then-send race without adding a migration/column.
   */
  private async claimPayoutForProcessing(
    id: string,
    earnerType: 'expert' | 'provider',
    gate?: { recipientId: string },
  ): Promise<PayoutClaimResult<ExpertPayout | ProviderPayout>> {
    return db.transaction(async (tx) => {
      const payoutTable = earnerType === 'expert' ? expertPayouts : providerPayouts;
      if (gate) {
        // Payout row first, then the users row inside lockStripeTransferDecision.
        // PUT /api/me/payout-setup locks only users, so this order does not deadlock with it.
        const [locked] = earnerType === 'expert'
          ? await tx.select({ status: expertPayouts.status, ownerId: expertPayouts.expertId })
            .from(expertPayouts).where(eq(expertPayouts.id, id)).for('update')
          : await tx.select({ status: providerPayouts.status, ownerId: providerPayouts.providerId })
            .from(providerPayouts).where(eq(providerPayouts.id, id)).for('update');
        if (!locked || locked.ownerId !== gate.recipientId) return { reason: 'terminal' as const };
        if (locked.status === 'processing') return { reason: 'already_processing' as const };
        if (locked.status === 'completed' || locked.status === 'failed') return { reason: 'terminal' as const };
        const decision = await lockStripeTransferDecision(tx, gate.recipientId, earnerType);
        if (decision.action === 'block') {
          return { reason: 'payout_setup_blocked' as const, error: decision.error, message: decision.message };
        }
        if (await payoutEmailVerificationDenial(tx, gate.recipientId)) {
          return { reason: 'email_verification_required' as const };
        }
      }
      const [row] = await tx.update(payoutTable)
        .set({ status: 'processing', processedAt: new Date() })
        .where(and(eq(payoutTable.id, id), sqlOp`${payoutTable.status} NOT IN ('completed','processing','failed')`))
        .returning();
      if (!row) {
        const [existing] = await tx.select({ status: payoutTable.status }).from(payoutTable).where(eq(payoutTable.id, id));
        return { reason: existing?.status === 'processing' ? 'already_processing' as const : 'terminal' as const };
      }

      const amount = parseFloat(row.amount || '0');
      const earningsTable = earnerType === 'expert' ? expertEarnings : providerEarnings;
      const ownerColumn = earnerType === 'expert' ? expertEarnings.expertId : providerEarnings.providerId;
      const ownerId = earnerType === 'expert' ? (row as any).expertId : (row as any).providerId;
      // M1-2: the same booking is never reserved out of both ledgers. The in-ledger guard is the
      // atomic conditional UPDATE below; this is the CROSS-ledger half, for the rows the old
      // double-mint already wrote (server/services/earner-ledger.service.ts states why a
      // reservation counts as settled). A non-booking earning is never filtered.
      const candidates = await tx.select({
        id: earningsTable.id,
        amount: earningsTable.amount,
      }).from(earningsTable).where(and(
        eq(ownerColumn, ownerId),
        eq(earningsTable.status, 'releasable'),
        sqlOp`${earningsTable.disputeState} IS DISTINCT FROM 'open'`,
        isNull(earningsTable.payoutId),
        crossLedgerUnspentSql(earnerType, ownerId),
      )).orderBy(asc(earningsTable.createdAt));

      let running = 0;
      const ids: string[] = [];
      for (const candidate of candidates) {
        const value = parseFloat(candidate.amount || '0');
        if (running + value - amount > 0.01) break;
        ids.push(candidate.id);
        running += value;
        if (amount - running <= 0.01) break;
      }
      if (amount - running > 0.01) {
        // Throwing rolls back the processing transition, leaving the request pending.
        throw Object.assign(new Error('insufficient_releasable_earnings'), { payoutClaimReason: 'insufficient_releasable_earnings' });
      }
      if (ids.length) {
        const reservedRows = await tx.update(earningsTable).set({ payoutId: id })
          .where(and(inArray(earningsTable.id, ids), eq(earningsTable.status, 'releasable'), isNull(earningsTable.payoutId)))
          .returning({ id: earningsTable.id });
        if (reservedRows.length !== ids.length) {
          throw Object.assign(new Error('insufficient_releasable_earnings'), { payoutClaimReason: 'insufficient_releasable_earnings' });
        }
      }
      return { payout: row };
  }).catch((error: any): PayoutClaimResult<ExpertPayout | ProviderPayout> => {
      if (error?.payoutClaimReason) return { reason: error.payoutClaimReason };
      throw error;
    });
  }

  async claimExpertPayoutForProcessing(id: string): Promise<PayoutClaimResult<ExpertPayout>> {
    return this.claimPayoutForProcessing(id, 'expert') as Promise<PayoutClaimResult<ExpertPayout>>;
  }

  async claimProviderPayoutForProcessing(id: string): Promise<PayoutClaimResult<ProviderPayout>> {
    return this.claimPayoutForProcessing(id, 'provider') as Promise<PayoutClaimResult<ProviderPayout>>;
  }

  async claimExpertPayoutForStripeTransfer(id: string, recipientId: string): Promise<PayoutClaimResult<ExpertPayout>> {
    return this.claimPayoutForProcessing(id, 'expert', { recipientId }) as Promise<PayoutClaimResult<ExpertPayout>>;
  }

  async claimProviderPayoutForStripeTransfer(id: string, recipientId: string): Promise<PayoutClaimResult<ProviderPayout>> {
    return this.claimPayoutForProcessing(id, 'provider', { recipientId }) as Promise<PayoutClaimResult<ProviderPayout>>;
  }

  /**
   * Re-reads payout setup after the claim has committed. The payout row is locked
   * first and the users row second; both locks end when this transaction commits,
   * before any Stripe HTTP call. A method that is no longer a Stripe transfer
   * returns the unsent claim to pending and clears releasable reservations.
   */
  async recheckStripeTransferBeforeSend(
    id: string,
    earnerType: 'expert' | 'provider',
    recipientId: string,
  ): Promise<StripeTransferSendGate> {
    return db.transaction(async (tx) => {
      const payoutTable = earnerType === 'expert' ? expertPayouts : providerPayouts;
      const [locked] = earnerType === 'expert'
        ? await tx.select({
          status: expertPayouts.status,
          ownerId: expertPayouts.expertId,
          transferRef: expertPayouts.transactionId,
        }).from(expertPayouts).where(eq(expertPayouts.id, id)).for('update')
        : await tx.select({
          status: providerPayouts.status,
          ownerId: providerPayouts.providerId,
          transferRef: providerPayouts.payoutReference,
        }).from(providerPayouts).where(eq(providerPayouts.id, id)).for('update');
      if (!locked || locked.status !== 'processing' || locked.ownerId !== recipientId || locked.transferRef) {
        return { proceed: false, reason: 'not_processing' as const };
      }
      const releaseUnsentClaim = async () => {
        await tx.update(payoutTable)
          .set({ status: 'pending', processedAt: null })
          .where(and(eq(payoutTable.id, id), eq(payoutTable.status, 'processing')));
        const earningsTable = earnerType === 'expert' ? expertEarnings : providerEarnings;
        await tx.update(earningsTable)
          .set({ payoutId: null })
          .where(and(eq(earningsTable.payoutId, id), eq(earningsTable.status, 'releasable')));
      };
      const decision = await lockStripeTransferDecision(tx, recipientId, earnerType);
      if (decision.action === 'transfer') {
        if (!(await payoutEmailVerificationDenial(tx, recipientId))) return { proceed: true as const };
        await releaseUnsentClaim();
        return { proceed: false, code: 'email_verification_required' as const };
      }
      await releaseUnsentClaim();
      return { proceed: false, error: decision.error, message: decision.message };
    });
  }

  async updateProviderPayoutStatus(id: string, status: string, notes?: string, payoutReference?: string, options?: PayoutStatusUpdateOptions): Promise<ProviderPayout> {
    const updates: any = { status };
    if (status === 'processing') updates.processedAt = new Date();
    if (status === 'completed') updates.completedAt = new Date();
    if (notes) updates.notes = notes;
    if (payoutReference) updates.payoutReference = payoutReference;
    if (status === 'completed' && options?.payoutMethod !== undefined) {
      updates.payoutMethod = externalPayoutMethod(options.payoutMethod);
    }

    if (status === 'failed') {
      return db.transaction(async (tx) => {
        const [updated] = await tx.update(providerPayouts).set(updates)
          .where(and(eq(providerPayouts.id, id), sqlOp`${providerPayouts.status} IN ('pending','approved')`))
          .returning();
        if (updated) {
          await tx.update(providerEarnings).set({ payoutId: null })
            .where(and(eq(providerEarnings.payoutId, id), eq(providerEarnings.status, 'releasable')));
          return updated;
        }
        const [existing] = await tx.select().from(providerPayouts).where(eq(providerPayouts.id, id));
        return existing as ProviderPayout;
      });
    }
    if (status !== 'completed') {
      const [updated] = await db.update(providerPayouts).set(updates).where(eq(providerPayouts.id, id)).returning();
      return updated;
    }

    return db.transaction(async (tx) => {
      const [updated] = await tx.update(providerPayouts)
        .set(updates)
        .where(and(eq(providerPayouts.id, id), completedPayoutGuard(providerPayouts.status, options)))
        .returning();
      if (!updated) {
        if (options?.applied) options.applied.current = false;
        const [existing] = await tx.select().from(providerPayouts).where(eq(providerPayouts.id, id));
        return existing as ProviderPayout;
      }
      if (options?.applied) options.applied.current = true;
      await this.markEarningsPaidOutForPayoutTx(tx, 'provider', updated.providerId, id, parseFloat(updated.amount));
      return updated;
    });
  }

  /**
   * Never splits a row: a row is flipped only if doing so doesn't push the running total more than
   * $0.01 (rounding tolerance) past amountDollars; once one row would overshoot, it — and everything
   * after it (oldest-first) — stays releasable. If the releasable total is less than amountDollars
   * (e.g. a reversal/dispute/concurrent payout consumed rows since this payout was requested), flips
   * whatever exists and logs the shortfall loudly — never negative, never touches held/disputed rows.
   * The atomic re-check UPDATE (`AND status = 'releasable'`) is the concurrency guard (§15 pattern):
   * a row a concurrent caller already claimed loses the race cleanly instead of double-flipping.
   */
  async markEarningsPaidOutForPayout(
    earnerType: 'expert' | 'provider',
    earnerId: string,
    payoutId: string,
    amountDollars: number,
  ): Promise<{ flippedCount: number; flippedAmount: number; shortfall: number }> {
    return db.transaction((tx) => this.markEarningsPaidOutForPayoutTx(tx, earnerType, earnerId, payoutId, amountDollars));
  }

  private async markEarningsPaidOutForPayoutTx(
    tx: any,
    earnerType: 'expert' | 'provider',
    earnerId: string,
    payoutId: string,
    amountDollars: number,
  ): Promise<{ flippedCount: number; flippedAmount: number; shortfall: number }> {
    const TOLERANCE = 0.01;
    const now = new Date();

    // A processing claim reserves rows with payoutId while they remain releasable. Prefer those
    // rows exclusively; otherwise retain the legacy completion behavior for unreserved payouts.
    const linkedReservations = earnerType === 'expert'
      ? await tx.select({ id: expertEarnings.id }).from(expertEarnings)
          .where(and(eq(expertEarnings.expertId, earnerId), eq(expertEarnings.payoutId, payoutId)))
      : await tx.select({ id: providerEarnings.id }).from(providerEarnings)
          .where(and(eq(providerEarnings.providerId, earnerId), eq(providerEarnings.payoutId, payoutId)));
    const hasReservation = linkedReservations.length > 0;
    const reserved = earnerType === 'expert'
      ? await tx.select({ id: expertEarnings.id, amount: expertEarnings.amount })
          .from(expertEarnings)
          .where(and(eq(expertEarnings.expertId, earnerId), eq(expertEarnings.payoutId, payoutId),
            sqlOp`${expertEarnings.status} IN ('held','releasable')`))
          .orderBy(asc(expertEarnings.createdAt))
      : await tx.select({ id: providerEarnings.id, amount: providerEarnings.amount })
          .from(providerEarnings)
          .where(and(eq(providerEarnings.providerId, earnerId), eq(providerEarnings.payoutId, payoutId),
            sqlOp`${providerEarnings.status} IN ('held','releasable')`))
          .orderBy(asc(providerEarnings.createdAt));
    // M1-2: an unreserved legacy payout picks its own rows here, so the cross-ledger guard applies
    // to this walk too. A reserved payout came through the claim, which already applied it.
    const candidates = hasReservation ? reserved : (earnerType === 'expert'
      ? await tx.select({ id: expertEarnings.id, amount: expertEarnings.amount })
          .from(expertEarnings)
          .where(and(eq(expertEarnings.expertId, earnerId), eq(expertEarnings.status, 'releasable'), isNull(expertEarnings.payoutId),
            crossLedgerUnspentSql('expert', earnerId)))
          .orderBy(asc(expertEarnings.createdAt))
      : await tx.select({ id: providerEarnings.id, amount: providerEarnings.amount })
          .from(providerEarnings)
          .where(and(eq(providerEarnings.providerId, earnerId), eq(providerEarnings.status, 'releasable'), isNull(providerEarnings.payoutId),
            crossLedgerUnspentSql('provider', earnerId)))
          .orderBy(asc(providerEarnings.createdAt)));

    // If this payout has a reservation, never fall back to unrelated rows: a dispute may have
    // moved its reserved rows to held after Stripe was called. That is a shortfall/manual-review
    // condition, not permission to consume another booking's earnings.
    // Oldest-first greedy walk: include a row only while doing so stays within tolerance of the
    // payout amount. Never skip ahead / never split a row.
    let running = 0;
    const idsToFlip: string[] = [];
    for (const row of candidates as Array<{ id: string; amount: string | null }>) {
      const amt = parseFloat(row.amount || '0');
      if (running + amt - amountDollars > TOLERANCE) break;
      idsToFlip.push(row.id);
      running += amt;
      if (amountDollars - running <= TOLERANCE) break;
    }

    let flippedCount = 0;
    let flippedAmount = 0;
    if (idsToFlip.length > 0) {
      const flipped = earnerType === 'expert'
        ? await tx.update(expertEarnings)
            .set({ status: 'paid_out', paidOutAt: now, payoutId })
            .where(and(inArray(expertEarnings.id, idsToFlip), eq(expertEarnings.status, 'releasable'),
              hasReservation ? eq(expertEarnings.payoutId, payoutId) : isNull(expertEarnings.payoutId)))
            .returning({ id: expertEarnings.id, amount: expertEarnings.amount })
        : await tx.update(providerEarnings)
            .set({ status: 'paid_out', paidAt: now, payoutId, updatedAt: now })
            .where(and(inArray(providerEarnings.id, idsToFlip), eq(providerEarnings.status, 'releasable'),
              hasReservation ? eq(providerEarnings.payoutId, payoutId) : isNull(providerEarnings.payoutId)))
            .returning({ id: providerEarnings.id, amount: providerEarnings.amount });
      flippedCount = flipped.length;
      flippedAmount = flipped.reduce((sum: number, r: { amount: string | null }) => sum + parseFloat(r.amount || '0'), 0);
    }

    const shortfall = Math.max(0, amountDollars - flippedAmount);
    if (shortfall > TOLERANCE) {
      console.error(
        `[PAYOUT] ${earnerType} payout ${payoutId} (earner ${earnerId}): covered $${flippedAmount.toFixed(2)} of ` +
        `$${amountDollars.toFixed(2)} from releasable earnings — shortfall $${shortfall.toFixed(2)}. Releasable ` +
        `balance moved since this payout was requested/claimed (reversal, dispute, or a concurrent payout already ` +
        `consumed these rows). No row was split; held/disputed earnings were never touched.`
      );
    }

    return { flippedCount, flippedAmount, shortfall };
  }

  // Stripe Connect
  async updateUserStripeAccount(userId: string, stripeAccountId: string, status: string): Promise<void> {
    await db.update(users).set({
      stripeAccountId,
      stripeAccountStatus: status,
      canReceivePayments: status === 'active',
    } as any).where(eq(users.id, userId));
  }

  async getUserStripeAccount(userId: string): Promise<{ stripeAccountId: string | null; stripeAccountStatus: string | null; canReceivePayments: boolean | null }> {
    const [user] = await db.select({
      stripeAccountId: users.stripeAccountId,
      stripeAccountStatus: users.stripeAccountStatus,
      canReceivePayments: users.canReceivePayments,
    }).from(users).where(eq(users.id, userId));
    return user || { stripeAccountId: null, stripeAccountStatus: null, canReceivePayments: null };
  }

  // === Platform Revenue ===

  async hasPlatformRevenueForSource(sourceId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: platformRevenue.id })
      .from(platformRevenue)
      .where(eq(platformRevenue.sourceId, sourceId))
      .limit(1);
    return !!row;
  }

  // MONEY_MAP F-4: the cart-confirm transaction in server/services/booking.service.ts (~:735,
  // inside the atomic db.transaction) deliberately bypasses this canonical writer with a raw
  // `INSERT INTO platform_revenue` for transactional atomicity (see the pointer comment on
  // createProviderEarning above for why). NOTE: that raw tx INSERT does NOT call
  // updateDailyRevenueSummary below — a pre-existing divergence, out of scope for F-4. When
  // changing this writer's columns or side-effects, also update the raw tx INSERT in
  // booking.service.ts — MONEY_MAP F-4.
  //
  // Task 1573: delegates to insertPlatformRevenueOnce so all callers benefit from the
  // ON CONFLICT DO NOTHING guard (migration 244 — paymentIntentId index; migration 203 —
  // booking-mint index). Returns the canonical row whether inserted or pre-existing.
  async recordPlatformRevenue(revenue: InsertPlatformRevenue): Promise<PlatformRevenue> {
    const { row } = await this.insertPlatformRevenueOnce(revenue);
    return row;
  }

  async insertPlatformRevenueOnce(revenue: InsertPlatformRevenue): Promise<{ row: PlatformRevenue; inserted: boolean }> {
    const [newRow] = await db
      .insert(platformRevenue)
      .values(revenue)
      .onConflictDoNothing()
      .returning();

    if (newRow) {
      // Genuine insert — update the daily summary.
      const date = new Date(revenue.transactionDate || new Date()).toISOString().split('T')[0];
      await this.updateDailyRevenueSummary(date, {
        totalGross: String(parseFloat(revenue.grossAmount) || 0),
        totalPlatformFee: String(parseFloat(revenue.platformFee) || 0),
        totalNet: String(parseFloat(revenue.netAmount) || 0),
      });
      return { row: newRow, inserted: true };
    }

    // ON CONFLICT DO NOTHING fired — fetch the canonical row that blocked us.
    const piId: string | undefined = (revenue.metadata as Record<string, string> | undefined)?.paymentIntentId;
    if (piId) {
      const [existing] = await db
        .select()
        .from(platformRevenue)
        .where(sql`${platformRevenue.metadata}->>'paymentIntentId' = ${piId}`)
        .limit(1);
      if (existing) return { row: existing, inserted: false };
    }
    if (revenue.sourceId) {
      const [existing] = await db
        .select()
        .from(platformRevenue)
        .where(eq(platformRevenue.sourceId, revenue.sourceId))
        .limit(1);
      if (existing) return { row: existing, inserted: false };
    }
    throw new Error("insertPlatformRevenueOnce: ON CONFLICT fired but no existing row found");
  }

  async getPlatformRevenue(filters?: { startDate?: Date; endDate?: Date; sourceType?: string; status?: string }): Promise<PlatformRevenue[]> {
    let query = db.select().from(platformRevenue);
    
    const conditions = [];
    if (filters?.sourceType) {
      conditions.push(eq(platformRevenue.sourceType, filters.sourceType));
    }
    if (filters?.status) {
      conditions.push(eq(platformRevenue.status, filters.status));
    }
    if (filters?.startDate) {
      conditions.push(sql`${platformRevenue.transactionDate} >= ${filters.startDate}`);
    }
    if (filters?.endDate) {
      conditions.push(sql`${platformRevenue.transactionDate} <= ${filters.endDate}`);
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as any;
    }
    
    return await query.orderBy(desc(platformRevenue.transactionDate));
  }

  async getPlatformRevenueSummary(startDate?: Date, endDate?: Date): Promise<{
    totalGross: number;
    totalPlatformFee: number;
    totalNet: number;
    totalExpertEarnings: number;
    totalProviderEarnings: number;
    bySource: Record<string, number>;
    totalReversedGross: number;
    totalReversedFee: number;
    reversedBySource: Record<string, number>;
  }> {
    const revenues = await this.getPlatformRevenue({ startDate, endDate });
    
    const active = revenues.filter(r => r.status !== 'reversed');
    const reversed = revenues.filter(r => r.status === 'reversed');

    const bySource: Record<string, number> = {};
    for (const r of active) {
      const source = r.sourceType || 'other';
      bySource[source] = (bySource[source] || 0) + parseFloat(r.platformFee || '0');
    }

    const reversedBySource: Record<string, number> = {};
    for (const r of reversed) {
      const source = r.sourceType || 'other';
      reversedBySource[source] = (reversedBySource[source] || 0) + parseFloat(r.platformFee || '0');
    }
    
    return {
      totalGross: active.reduce((sum, r) => sum + parseFloat(r.grossAmount || '0'), 0),
      totalPlatformFee: active.reduce((sum, r) => sum + parseFloat(r.platformFee || '0'), 0),
      totalNet: active.reduce((sum, r) => sum + parseFloat(r.netAmount || '0'), 0),
      totalExpertEarnings: active.reduce((sum, r) => sum + parseFloat(r.expertEarnings || '0'), 0),
      totalProviderEarnings: active.reduce((sum, r) => sum + parseFloat(r.providerEarnings || '0'), 0),
      bySource,
      totalReversedGross: reversed.reduce((sum, r) => sum + parseFloat(r.grossAmount || '0'), 0),
      totalReversedFee: reversed.reduce((sum, r) => sum + parseFloat(r.platformFee || '0'), 0),
      reversedBySource,
    };
  }

  async getDailyRevenueSummary(date: string): Promise<DailyRevenueSummary | undefined> {
    const [summary] = await db.select().from(dailyRevenueSummary).where(eq(dailyRevenueSummary.date, date));
    return summary;
  }

  // ONE ATOMIC UPSERT — §15's own shape (ledger `2026-09-16-ci-main-red-repairs`, punchlist V-34).
  // This used to be SELECT-then-(UPDATE|INSERT): two writers landing on a date with no row yet both
  // read "absent", both INSERTed, and the loser died on `daily_revenue_summary_date_unique`. That is
  // the check-then-insert §15 names as the TOCTOU bug, not a guard. It bit in CI, where the three
  // revenue-dedup vitest suites run in parallel workers and each one's first genuine
  // `insertPlatformRevenueOnce` rolls TODAY's row up through here. The cart-confirm rollup in
  // `confirmCartBookingRevenue` (above) already used the INSERT … ON CONFLICT (date) DO UPDATE shape;
  // the two rollups are now one shape. The UNIQUE constraint the old code tripped over is the one
  // the upsert targets — no schema change. `COALESCE(total_*, 0)` because the columns are nullable
  // (default "0") and a NULL running sum would swallow every later increment; an increment the
  // caller omits inserts as 0 and therefore ADDS 0 — it never NULLs the sum (§13: an unstated
  // increment is zero, not unknown). Any OTHER column the caller passes keeps the pre-existing
  // overwrite semantics via `excluded.<col>`; `date`/`id`/`transactionCount`/timestamps are never
  // caller-settable here.
  async updateDailyRevenueSummary(date: string, updates: Partial<InsertDailyRevenueSummary>): Promise<DailyRevenueSummary> {
    const { totalGross, totalPlatformFee, totalNet, ...rest } = updates;
    const increment = (v: string | null | undefined) => String(parseFloat(v || '0') || 0);
    const columns = getTableColumns(dailyRevenueSummary) as Record<string, { name: string } | undefined>;
    const NEVER_CALLER_SET = new Set(['date', 'id', 'transactionCount', 'createdAt', 'updatedAt']);
    const passthroughSet: Record<string, unknown> = {};
    for (const key of Object.keys(rest)) {
      if (NEVER_CALLER_SET.has(key)) continue;
      const col = columns[key];
      if (!col) continue;
      passthroughSet[key] = sql.raw(`excluded.${col.name}`);
    }
    const [row] = await db.insert(dailyRevenueSummary)
      .values({
        date,
        ...rest,
        totalGross: increment(totalGross),
        totalPlatformFee: increment(totalPlatformFee),
        totalNet: increment(totalNet),
        transactionCount: 1,
      })
      .onConflictDoUpdate({
        target: dailyRevenueSummary.date,
        set: {
          ...passthroughSet,
          totalGross: sql`COALESCE(${dailyRevenueSummary.totalGross}, 0) + excluded.total_gross`,
          totalPlatformFee: sql`COALESCE(${dailyRevenueSummary.totalPlatformFee}, 0) + excluded.total_platform_fee`,
          totalNet: sql`COALESCE(${dailyRevenueSummary.totalNet}, 0) + excluded.total_net`,
          transactionCount: sql`COALESCE(${dailyRevenueSummary.transactionCount}, 0) + 1`,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  // === Content Tracking System ===

  // Generate unique tracking number (TRV-YYYYMM-XXXXX format)
  // Uses atomic upsert with retry for concurrent safety
  async generateTrackingNumber(prefix: string = 'TRV', maxRetries: number = 3): Promise<string> {
    const now = new Date();
    const yearMonth = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        // Try to insert or update atomically using raw SQL for true atomicity
        const result = await db.execute(sql`
          INSERT INTO tracking_sequences (id, prefix, year_month, last_number, updated_at)
          VALUES (gen_random_uuid(), ${prefix}, ${yearMonth}, 1, NOW())
          ON CONFLICT (prefix, year_month)
          DO UPDATE SET 
            last_number = tracking_sequences.last_number + 1,
            updated_at = NOW()
          RETURNING last_number
        `);

        const nextNumber = (result.rows[0] as any).last_number as number;
        return `${prefix}-${yearMonth}-${String(nextNumber).padStart(5, '0')}`;
      } catch (error: any) {
        // Retry on concurrent insert conflicts. Drizzle wraps the driver error, so the pg code is
        // on `.cause` — read both, or the retry silently never fires on a wrapped 23505.
        if (attempt < maxRetries - 1 && (error.code ?? error.cause?.code) === '23505') {
          continue;
        }
        throw error;
      }
    }

    throw new Error(`Failed to generate tracking number after ${maxRetries} attempts`);
  }

  // Generate invoice number (INV-YYYYMM-XXXXX format)
  async generateInvoiceNumber(): Promise<string> {
    return this.generateTrackingNumber('INV');
  }

  // Register new content in the tracking system
  async registerContent(data: InsertContentRegistry): Promise<ContentRegistry> {
    const trackingNumber = data.trackingNumber || await this.generateTrackingNumber();
    const [content] = await db.insert(contentRegistry).values({
      ...data,
      trackingNumber,
      publishedAt: data.status === 'published' ? new Date() : undefined,
    }).returning();

    // Create initial version record
    await this.createContentVersion({
      trackingNumber: content.trackingNumber,
      version: 1,
      changeType: 'created',
      changedBy: data.ownerId,
      newData: { title: data.title, description: data.description, status: data.status },
    });

    return content;
  }

  // Get content by tracking number
  async getContentByTrackingNumber(trackingNumber: string): Promise<ContentRegistry | null> {
    const [content] = await db.select().from(contentRegistry)
      .where(eq(contentRegistry.trackingNumber, trackingNumber));
    return content || null;
  }

  // Get content by content ID and type
  async getContentByContentId(contentId: string, contentType: string): Promise<ContentRegistry | null> {
    const [content] = await db.select().from(contentRegistry)
      .where(and(
        eq(contentRegistry.contentId, contentId),
        eq(contentRegistry.contentType, contentType as any)
      ));
    return content || null;
  }

  // Update content registry entry
  async updateContentRegistry(trackingNumber: string, updates: Partial<InsertContentRegistry>, changedBy?: string): Promise<ContentRegistry | null> {
    const existing = await this.getContentByTrackingNumber(trackingNumber);
    if (!existing) return null;

    const [updated] = await db.update(contentRegistry)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(contentRegistry.trackingNumber, trackingNumber))
      .returning();

    // Record version change
    await this.createContentVersion({
      trackingNumber,
      changeType: 'updated',
      changedBy,
      previousData: { status: existing.status, title: existing.title },
      newData: updates,
    });

    return updated;
  }

  // Flag content
  async flagContent(trackingNumber: string, flaggedBy: string, reason: string): Promise<ContentRegistry | null> {
    return this.updateContentRegistry(trackingNumber, {
      status: 'flagged',
      flaggedAt: new Date(),
      flaggedBy,
      flagReason: reason,
    } as any, flaggedBy);
  }

  // Moderate content
  async moderateContent(trackingNumber: string, moderatorId: string, action: 'approve' | 'suspend' | 'delete', notes?: string): Promise<ContentRegistry | null> {
    const statusMap = {
      approve: 'published',
      suspend: 'suspended',
      delete: 'deleted',
    };

    return this.updateContentRegistry(trackingNumber, {
      status: statusMap[action] as any,
      moderatorId,
      moderatorNotes: notes,
      moderatedAt: new Date(),
      flaggedAt: null as any,
      flagReason: null as any,
      flaggedBy: null as any,
    } as any, moderatorId);
  }

  // Get all content (with filters)
  async getContentRegistry(filters?: {
    status?: string;
    contentType?: string;
    ownerId?: string;
    flagged?: boolean;
    provider?: string;
    limit?: number;
    offset?: number;
  }): Promise<ContentRegistry[]> {
    const conditions: any[] = [];
    if (filters?.status) {
      conditions.push(eq(contentRegistry.status, filters.status as any));
    }
    if (filters?.contentType) {
      conditions.push(eq(contentRegistry.contentType, filters.contentType as any));
    }
    if (filters?.ownerId) {
      conditions.push(eq(contentRegistry.ownerId, filters.ownerId));
    }
    if (filters?.flagged) {
      conditions.push(eq(contentRegistry.status, 'flagged'));
    }
    if (filters?.provider) {
      conditions.push(
        sql`${contentRegistry.metadata}->>'provider' ILIKE ${'%' + filters.provider + '%'}`
      );
    }

    const baseQuery = conditions.length > 0
      ? db.select().from(contentRegistry).where(and(...conditions))
      : db.select().from(contentRegistry);

    const results = await baseQuery
      .orderBy(desc(contentRegistry.createdAt))
      .limit(filters?.limit || 50)
      .offset(filters?.offset || 0);

    return results;
  }

  // Get distinct provider names from affiliate_product registry entries
  async getAffiliateProviders(): Promise<{ id: string; name: string; isActive: boolean; productCount: number }[]> {
    const rows = await db.execute(sql`
      SELECT
        ap.id,
        ap.name,
        ap.is_active AS "isActive",
        COALESCE(cr.product_count, 0)::int AS "productCount"
      FROM affiliate_partners ap
      LEFT JOIN (
        SELECT metadata->>'partnerId' AS partner_id, COUNT(*) AS product_count
        FROM content_registry
        WHERE content_type = 'affiliate_product'
          AND metadata->>'partnerId' IS NOT NULL
        GROUP BY metadata->>'partnerId'
      ) cr ON cr.partner_id = ap.id
      ORDER BY ap.name
    `);
    return (rows.rows as any[]).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      isActive: r.isActive as boolean,
      productCount: Number(r.productCount),
    }));
  }

  async backfillAffiliateProviderMetadata(): Promise<{ updated: number }> {
    const result = await db.execute(sql`
      UPDATE content_registry cr
      SET metadata = jsonb_set(
        COALESCE(cr.metadata, '{}'::jsonb),
        '{provider}',
        to_jsonb(ap.name)
      ),
      updated_at = NOW()
      FROM affiliate_partners ap
      WHERE cr.content_type = 'affiliate_product'
        AND (cr.metadata->>'provider' IS NULL OR cr.metadata->>'provider' = '')
        AND cr.metadata->>'partnerId' IS NOT NULL
        AND ap.id = cr.metadata->>'partnerId'
    `);
    return { updated: result.rowCount ?? 0 };
  }

  // Register an affiliate product in the content tracking system
  async registerAffiliateProduct(product: {
    id: string;
    name: string;
    description?: string | null;
    partnerId: string;
    externalId?: string | null;
    price?: string | null;
    isActive?: boolean | null;
    partnerName?: string;
  }): Promise<string> {
    // Resolve partnerName from DB if not explicitly provided
    let resolvedPartnerName = product.partnerName;
    if (!resolvedPartnerName) {
      const partnerRow = await db.execute(sql`
        SELECT name FROM affiliate_partners WHERE id = ${product.partnerId} LIMIT 1
      `);
      resolvedPartnerName = (partnerRow.rows[0] as any)?.name as string | undefined;
    }

    // Check if already registered to avoid duplicates
    const existing = await this.getContentByContentId(product.id, 'affiliate_product');
    if (existing) {
      // Check if key fields changed and create a version if so
      const prevMeta = (existing.metadata as any) || {};
      const titleChanged = existing.title !== product.name;
      const priceChanged = prevMeta.price !== product.price;
      const statusChanged = prevMeta.isActive !== product.isActive;
      // Also update if provider was previously missing
      const providerMissing = !prevMeta.provider && resolvedPartnerName;

      if (titleChanged || priceChanged || statusChanged || providerMissing) {
        await db.update(contentRegistry)
          .set({
            title: product.name,
            description: product.description || existing.description,
            status: product.isActive === false ? 'archived' : 'published',
            metadata: {
              ...(existing.metadata as object || {}),
              price: product.price,
              isActive: product.isActive,
              provider: resolvedPartnerName,
              partnerId: product.partnerId,
              externalId: product.externalId,
            },
            updatedAt: new Date(),
          })
          .where(eq(contentRegistry.trackingNumber, existing.trackingNumber));

        await this.createContentVersion({
          trackingNumber: existing.trackingNumber,
          changeType: 'updated',
          previousData: { title: existing.title, price: prevMeta.price, isActive: prevMeta.isActive },
          newData: { title: product.name, price: product.price, isActive: product.isActive },
        });
      }
      return existing.trackingNumber;
    }

    const trackingNumber = await this.generateTrackingNumber('TRV');
    await this.registerContent({
      trackingNumber,
      contentType: 'affiliate_product',
      contentId: product.id,
      title: product.name,
      description: product.description || undefined,
      status: product.isActive === false ? 'archived' : 'published',
      metadata: {
        provider: resolvedPartnerName,
        partnerId: product.partnerId,
        externalId: product.externalId,
        price: product.price,
        isActive: product.isActive,
      },
    });

    // Write the tracking number back to affiliate_products
    await db.execute(sql`
      UPDATE affiliate_products SET tracking_number = ${trackingNumber} WHERE id = ${product.id}
    `);

    return trackingNumber;
  }

  // Get moderation queue (flagged content)
  async getModerationQueue(): Promise<ContentRegistry[]> {
    return this.getContentRegistry({ status: 'flagged' });
  }

  // Increment view count
  async incrementContentView(trackingNumber: string): Promise<void> {
    const content = await this.getContentByTrackingNumber(trackingNumber);
    if (content) {
      await db.update(contentRegistry)
        .set({
          viewCount: (content.viewCount || 0) + 1,
          lastViewedAt: new Date(),
        })
        .where(eq(contentRegistry.trackingNumber, trackingNumber));
    }
  }

  // === Content Invoices ===

  async createContentInvoice(data: InsertContentInvoice): Promise<ContentInvoice> {
    const invoiceNumber = data.invoiceNumber || await this.generateInvoiceNumber();
    const [invoice] = await db.insert(contentInvoices).values({
      ...data,
      invoiceNumber,
    }).returning();
    return invoice;
  }

  async getContentInvoice(invoiceNumber: string): Promise<ContentInvoice | null> {
    const [invoice] = await db.select().from(contentInvoices)
      .where(eq(contentInvoices.invoiceNumber, invoiceNumber));
    return invoice || null;
  }

  async getInvoicesByTrackingNumber(trackingNumber: string): Promise<ContentInvoice[]> {
    return await db.select().from(contentInvoices)
      .where(eq(contentInvoices.trackingNumber, trackingNumber))
      .orderBy(desc(contentInvoices.createdAt));
  }

  async getInvoicesByCustomer(customerId: string): Promise<ContentInvoice[]> {
    return await db.select().from(contentInvoices)
      .where(eq(contentInvoices.customerId, customerId))
      .orderBy(desc(contentInvoices.createdAt));
  }

  async updateInvoiceStatus(invoiceNumber: string, status: string, paymentReference?: string): Promise<ContentInvoice | null> {
    const updates: any = { status, updatedAt: new Date() };
    if (status === 'paid') {
      updates.paidAt = new Date();
    }
    if (paymentReference) {
      updates.paymentReference = paymentReference;
    }

    const [updated] = await db.update(contentInvoices)
      .set(updates)
      .where(eq(contentInvoices.invoiceNumber, invoiceNumber))
      .returning();
    return updated || null;
  }

  // === Content Versions ===

  async createContentVersion(data: InsertContentVersion): Promise<ContentVersion> {
    // Get the latest version number
    const versions = await db.select().from(contentVersions)
      .where(eq(contentVersions.trackingNumber, data.trackingNumber))
      .orderBy(desc(contentVersions.version))
      .limit(1);

    const nextVersion = versions.length > 0 ? (versions[0].version || 0) + 1 : 1;

    const [version] = await db.insert(contentVersions).values({
      ...data,
      version: nextVersion,
    }).returning();
    return version;
  }

  async getContentVersions(trackingNumber: string): Promise<ContentVersion[]> {
    return await db.select().from(contentVersions)
      .where(eq(contentVersions.trackingNumber, trackingNumber))
      .orderBy(desc(contentVersions.version));
  }

  // === Content Flags ===

  async createContentFlag(data: InsertContentFlag): Promise<ContentFlag> {
    return dispatchModerationEvent(
      "moderation.content-flag-created",
      "content_flag.created",
      data,
      { flagInput: data },
      async () => {
        const [flag] = await db.insert(contentFlags).values(data).returning();

        // Also update the content registry to mark as flagged
        await this.flagContent(data.trackingNumber, data.reporterId || 'system', data.description || data.flagType);

        return flag;
      },
    );
  }

  async getContentFlags(trackingNumber: string): Promise<ContentFlag[]> {
    return await db.select().from(contentFlags)
      .where(eq(contentFlags.trackingNumber, trackingNumber))
      .orderBy(desc(contentFlags.createdAt));
  }

  async getPendingFlags(): Promise<ContentFlag[]> {
    return await db.select().from(contentFlags)
      .where(eq(contentFlags.status, 'pending'))
      .orderBy(desc(contentFlags.createdAt));
  }

  async resolveFlag(flagId: string, resolvedBy: string, resolution: string): Promise<ContentFlag | null> {
    const [updated] = await db.update(contentFlags)
      .set({
        status: 'resolved',
        resolution,
        resolvedBy,
        resolvedAt: new Date(),
      })
      .where(eq(contentFlags.id, flagId))
      .returning();
    return updated || null;
  }

  // === Content Analytics ===

  async recordContentAnalytics(data: InsertContentAnalytics): Promise<ContentAnalytics> {
    const [analytics] = await db.insert(contentAnalytics).values(data).returning();
    return analytics;
  }

  async getContentAnalytics(trackingNumber: string, startDate?: Date, endDate?: Date): Promise<ContentAnalytics[]> {
    let query = db.select().from(contentAnalytics)
      .where(eq(contentAnalytics.trackingNumber, trackingNumber));

    return await query.orderBy(desc(contentAnalytics.date));
  }

  // Get content tracking summary for dashboard
  async getContentTrackingSummary(): Promise<{
    totalContent: number;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
    flaggedCount: number;
    recentContent: ContentRegistry[];
  }> {
    const allContent = await db.select().from(contentRegistry);

    const byStatus: Record<string, number> = {};
    const byType: Record<string, number> = {};

    allContent.forEach(c => {
      byStatus[c.status || 'unknown'] = (byStatus[c.status || 'unknown'] || 0) + 1;
      byType[c.contentType] = (byType[c.contentType] || 0) + 1;
    });

    const recentContent = await db.select().from(contentRegistry)
      .orderBy(desc(contentRegistry.createdAt))
      .limit(10);

    return {
      totalContent: allContent.length,
      byStatus,
      byType,
      flaggedCount: byStatus['flagged'] || 0,
      recentContent,
    };
  }

  // === Logistics: Temporal Anchors ===
  async getTemporalAnchors(tripId: string): Promise<TemporalAnchor[]> {
    return await db.select().from(temporalAnchors).where(eq(temporalAnchors.tripId, tripId));
  }

  // Resolve a single anchor by id (for ownership checks on PUT/DELETE /api/anchors/:id).
  // Returns the full row incl. tripId, or undefined when the id is unknown (route maps → 404).
  async getTemporalAnchorById(id: string): Promise<TemporalAnchor | undefined> {
    const [row] = await db.select().from(temporalAnchors).where(eq(temporalAnchors.id, id)).limit(1);
    return row;
  }

  async createTemporalAnchor(anchor: InsertTemporalAnchor): Promise<TemporalAnchor> {
    // Step 9b FU-9A-2 (ledger `2026-10-07-step9b-optimizer-and-rechecks`): a FLIGHT anchor's point is
    // derived from its IATA code here, so every caller is covered — never client-sent, never guessed.
    const point = flightAnchorPoint((anchor as any).anchorType, (anchor as any).location);
    const [created] = await db.insert(temporalAnchors).values({ ...anchor, ...(point ?? {}) } as any).returning();
    if (point?.latitude) enqueuePlanLegRecompute((created as any).tripId);
    return created;
  }

  async updateTemporalAnchor(id: string, updates: Partial<InsertTemporalAnchor>): Promise<TemporalAnchor | undefined> {
    // FU-9A-2: re-derive a flight anchor's point whenever its type, location or point is touched.
    let point: ReturnType<typeof flightAnchorPoint>;
    const u = updates as any;
    if ("anchorType" in u || "location" in u || "latitude" in u || "longitude" in u) {
      const [cur] = await db.select().from(temporalAnchors).where(eq(temporalAnchors.id, id)).limit(1);
      if (cur) point = flightAnchorPoint(u.anchorType ?? cur.anchorType, "location" in u ? u.location : cur.location);
    }
    const [updated] = await db.update(temporalAnchors).set({ ...updates, ...(point ?? {}), updatedAt: new Date() } as any).where(eq(temporalAnchors.id, id)).returning();
    if (updated && point !== undefined) enqueuePlanLegRecompute((updated as any).tripId);
    return updated;
  }

  async deleteTemporalAnchor(id: string): Promise<void> {
    const [gone] = await db.delete(temporalAnchors).where(eq(temporalAnchors.id, id)).returning({ tripId: temporalAnchors.tripId, anchorType: temporalAnchors.anchorType });
    // FU-9A-2: a removed flight takes its airport leg with it on the next recompute.
    if (gone && isFlightAnchorType(gone.anchorType)) enqueuePlanLegRecompute(gone.tripId);
  }

  // === Logistics: Day Boundaries ===
  async getDayBoundaries(tripId: string): Promise<DayBoundary[]> {
    return await db.select().from(dayBoundaries).where(eq(dayBoundaries.tripId, tripId));
  }

  async createDayBoundary(boundary: InsertDayBoundary): Promise<DayBoundary> {
    const [created] = await db.insert(dayBoundaries).values(boundary).returning();
    return created;
  }

  // === Logistics: Energy Tracking ===
  async getEnergyTracking(tripId: string): Promise<EnergyTracking[]> {
    return await db.select().from(energyTracking).where(eq(energyTracking.tripId, tripId));
  }

  async saveEnergyTracking(entry: InsertEnergyTracking): Promise<EnergyTracking> {
    const [saved] = await db.insert(energyTracking).values(entry).returning();
    return saved;
  }

  // === Expert/Provider Logistics ===

  async getProviderAvailability(providerId: string): Promise<ProviderAvailabilitySchedule[]> {
    return await db.select().from(providerAvailabilitySchedule)
      .where(eq(providerAvailabilitySchedule.providerId, providerId))
      .orderBy(providerAvailabilitySchedule.dayOfWeek);
  }

  async getProviderAvailabilityById(id: string): Promise<ProviderAvailabilitySchedule | undefined> {
    const [row] = await db.select().from(providerAvailabilitySchedule)
      .where(eq(providerAvailabilitySchedule.id, id));
    return row;
  }

  async setProviderAvailability(schedule: InsertProviderAvailabilitySchedule): Promise<ProviderAvailabilitySchedule> {
    const [created] = await db.insert(providerAvailabilitySchedule).values(schedule).returning();
    return created;
  }

  async updateProviderAvailabilityRule(id: string, providerId: string, updates: Partial<InsertProviderAvailabilitySchedule>): Promise<ProviderAvailabilitySchedule | undefined> {
    const [updated] = await db.update(providerAvailabilitySchedule)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(providerAvailabilitySchedule.id, id), eq(providerAvailabilitySchedule.providerId, providerId)))
      .returning();
    return updated;
  }

  async deleteProviderAvailability(id: string): Promise<void> {
    await db.delete(providerAvailabilitySchedule).where(eq(providerAvailabilitySchedule.id, id));
  }

  async getProviderBlackoutDates(providerId: string): Promise<ProviderBlackoutDate[]> {
    return await db.select().from(providerBlackoutDates)
      .where(eq(providerBlackoutDates.providerId, providerId))
      .orderBy(providerBlackoutDates.startDate);
  }

  async getProviderBlackoutDateById(id: string): Promise<ProviderBlackoutDate | undefined> {
    const [row] = await db.select().from(providerBlackoutDates)
      .where(eq(providerBlackoutDates.id, id));
    return row;
  }

  async addProviderBlackoutDate(blackout: InsertProviderBlackoutDate): Promise<ProviderBlackoutDate> {
    const [created] = await db.insert(providerBlackoutDates).values(blackout).returning();
    return created;
  }

  // SECURITY (§13 cross-provider IDOR): this used to filter on `id` ALONE, so the only thing
  // standing between provider-2 and provider-1's blackout row was a caller-side check that
  // DELETE /api/provider/blackout-dates/:id never made (it gated on the provider ROLE string
  // only — class B). The owner predicate now lives in the WHERE clause, so the guarantee is at
  // the data layer and cannot be lost by a future caller. `providerId` is REQUIRED (no default,
  // no nullable escape hatch); an admin override must resolve the row's real owner and pass it
  // explicitly. Mirrors `updateProviderAvailabilityRule`'s (id, providerId, …) shape.
  async deleteProviderBlackoutDate(id: string, providerId: string): Promise<boolean> {
    if (!id || !providerId) return false;
    const deleted = await db.delete(providerBlackoutDates)
      .where(and(eq(providerBlackoutDates.id, id), eq(providerBlackoutDates.providerId, providerId)))
      .returning({ id: providerBlackoutDates.id });
    return deleted.length > 0;
  }

  // Delegates to the CANONICAL advisor predicate (server/utils/trip-advisor.ts).
  // This method used to be STATUS-BLIND — it matched any trip_expert_advisors row, so a
  // *rejected* advisor still passed, and `authorizeTripLogistics` (which consumes this)
  // propagated that over-grant to every trip-logistics endpoint. L20 Part A.
  async isExpertAssignedToTrip(tripId: string, expertId: string): Promise<boolean> {
    return isTripAdvisor(tripId, expertId);
  }

  // WRITE-access variant — delegates to the CANONICAL write-access advisor predicate
  // (server/utils/trip-advisor.ts). 'pending' does NOT pass here (ruling, Aug 7 2026).
  async isExpertAssignedToTripForWrite(tripId: string, expertId: string): Promise<boolean> {
    return isTripAdvisorWithWriteAccess(tripId, expertId);
  }

  // ONE author (ledger `2026-09-04-advisor-row-one-author`, §18 rule 1). This used to be a bare
  // INSERT with no conflict handling at all, so a second call for the same (trip, expert) pair
  // threw 23505 — its one caller (the booking-accept bridge in `server/routes.ts`) guarded that
  // with a check-then-insert, the TOCTOU shape §15 names. It now delegates to the shared upsert:
  // the transition is the guard, and a status already at or above the requested one is preserved.
  // `status` is still accepted from the caller and still defaults to `pending`; a value outside the
  // §12 write vocabulary is a type error at every call site rather than a silent row.
  async createTripExpertAdvisor(data: { tripId: string; localExpertId: string; message?: string; status?: TripAdvisorRowStatus }): Promise<any> {
    const { row } = await upsertTripAdvisorRow({
      tripId: data.tripId,
      localExpertId: data.localExpertId,
      status: data.status ?? "pending",
      message: data.message ?? null,
    });
    return row;
  }

  async getBookingRequests(providerId: string): Promise<ProviderBookingRequest[]> {
    return await db.select().from(providerBookingRequests)
      .where(eq(providerBookingRequests.providerId, providerId))
      .orderBy(desc(providerBookingRequests.createdAt));
  }

  async getBookingRequestsByTrip(tripId: string): Promise<ProviderBookingRequest[]> {
    return await db.select().from(providerBookingRequests)
      .where(eq(providerBookingRequests.tripId, tripId))
      .orderBy(providerBookingRequests.requestedDate);
  }

  async createBookingRequest(request: InsertProviderBookingRequest): Promise<ProviderBookingRequest> {
    const [created] = await db.insert(providerBookingRequests).values(request).returning();
    return created;
  }

  // SECURITY (§13 cross-provider IDOR): this used to filter on `id` ALONE, and its only caller
  // (PUT /api/provider/booking-requests/:requestId/respond) gated on the provider ROLE string
  // only — so provider-2 could ACCEPT provider-1's booking request, i.e. take a real business
  // decision on another merchant's behalf. The owner predicate now lives in the WHERE clause so
  // the guarantee is at the data layer, not in the caller. `providerId` is REQUIRED; an admin
  // override must resolve the row's real owner and pass it explicitly.
  async updateBookingRequest(id: string, providerId: string, updates: Partial<InsertProviderBookingRequest>): Promise<ProviderBookingRequest | undefined> {
    if (!id || !providerId) return undefined;
    const [updated] = await db.update(providerBookingRequests)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(providerBookingRequests.id, id), eq(providerBookingRequests.providerId, providerId)))
      .returning();
    return updated;
  }

  async getVendorCoordination(tripId: string): Promise<ExpertVendorCoordination[]> {
    return await db.select().from(expertVendorCoordination)
      .where(eq(expertVendorCoordination.tripId, tripId))
      .orderBy(expertVendorCoordination.serviceDate);
  }

  async createVendorCoordination(vendor: InsertExpertVendorCoordination): Promise<ExpertVendorCoordination> {
    const [created] = await db.insert(expertVendorCoordination).values(vendor).returning();
    return created;
  }

  async updateVendorCoordination(id: string, updates: Partial<InsertExpertVendorCoordination>): Promise<ExpertVendorCoordination | undefined> {
    const [updated] = await db.update(expertVendorCoordination)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(expertVendorCoordination.id, id))
      .returning();
    return updated;
  }

  async deleteVendorCoordination(id: string): Promise<void> {
    await db.delete(expertVendorCoordination).where(eq(expertVendorCoordination.id, id));
  }

  // === Grok Analytics ===

  async createExpertMatchAnalytics(data: InsertExpertMatchAnalytics): Promise<ExpertMatchAnalytics> {
    const [created] = await db.insert(expertMatchAnalytics).values(data).returning();
    return created;
  }

  async getExpertMatchAnalytics(expertId: string): Promise<ExpertMatchAnalytics[]> {
    return await db.select().from(expertMatchAnalytics)
      .where(eq(expertMatchAnalytics.expertId, expertId))
      .orderBy(desc(expertMatchAnalytics.createdAt));
  }

  async getExpertMatchTrends(expertId: string, days: number = 30): Promise<{ avgScore: number; matchCount: number; selectionRate: number }> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const matches = await db.select().from(expertMatchAnalytics)
      .where(and(
        eq(expertMatchAnalytics.expertId, expertId),
        gte(expertMatchAnalytics.createdAt, cutoff)
      ));

    const matchCount = matches.length;
    const avgScore = matchCount > 0 ? matches.reduce((sum, m) => sum + m.matchScore, 0) / matchCount : 0;
    const selectionRate = matchCount > 0 ? matches.filter(m => m.expertSelected).length / matchCount : 0;
    return { avgScore: Math.round(avgScore), matchCount, selectionRate: Math.round(selectionRate * 100) / 100 };
  }

  async createDestinationSearchPattern(data: InsertDestinationSearchPattern): Promise<DestinationSearchPattern> {
    const [created] = await db.insert(destinationSearchPatterns).values(data).returning();
    return created;
  }

  async getDestinationSearchTrends(days: number = 7): Promise<Array<{ destination: string; searchCount: number; conversionRate: number }>> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const patterns = await db.select().from(destinationSearchPatterns)
      .where(gte(destinationSearchPatterns.createdAt, cutoff));

    const grouped = patterns.reduce((acc, p) => {
      const key = p.destination;
      if (!acc[key]) acc[key] = { searches: 0, conversions: 0 };
      acc[key].searches++;
      if (p.itemSelected) acc[key].conversions++;
      return acc;
    }, {} as Record<string, { searches: number; conversions: number }>);

    return Object.entries(grouped)
      .map(([destination, stats]) => ({
        destination,
        searchCount: stats.searches,
        conversionRate: stats.searches > 0 ? Math.round((stats.conversions / stats.searches) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.searchCount - a.searchCount);
  }

  // ── Market insights (lane B2, ruling 84) — READ-ONLY rollups feeding the pure resolvers in
  //    services/market-insights.service.ts. §13: real rows only; no fabrication anywhere here. ──────

  /**
   * The provider's own market scope = the DISTINCT non-empty cities their OWN services sit in
   * (provider_services.city). Defines which neighborhoods/targets/demand the overlay covers; it is
   * NOT the provider's private coverage (§ ruling 84 — market-wide supply is read separately below).
   */
  async getProviderMarketCities(userId: string): Promise<string[]> {
    const rows = await db
      .selectDistinct({ city: providerServices.city })
      .from(providerServices)
      .where(and(eq(providerServices.userId, userId), isNotNull(providerServices.city)));
    return rows
      .map((r) => (r.city ?? "").trim())
      .filter((c) => c.length > 0);
  }

  /** Neighborhoods (with REAL centroids) in the given market cities. */
  async getMarketNeighborhoods(cities: string[]): Promise<MarketNeighborhoodRow[]> {
    if (cities.length === 0) return [];
    const rows = await db
      .select({
        id: cityNeighborhoods.id,
        city: cityNeighborhoods.city,
        name: cityNeighborhoods.name,
        slug: cityNeighborhoods.slug,
        centroidLat: cityNeighborhoods.centroidLat,
        centroidLng: cityNeighborhoods.centroidLng,
        radiusKm: cityNeighborhoods.radiusKm,
      })
      .from(cityNeighborhoods)
      .where(inArray(cityNeighborhoods.city, cities));
    return rows;
  }

  /** Admin coverage targets for the given neighborhoods (§13 — an absent row is NO target). */
  async getCoverageTargetsForNeighborhoods(neighborhoodIds: string[]): Promise<MarketCoverageTargetRow[]> {
    if (neighborhoodIds.length === 0) return [];
    const rows = await db
      .select({
        neighborhoodId: neighborhoodCoverageTarget.neighborhoodId,
        categoryKey: neighborhoodCoverageTarget.categoryKey,
        targetCount: neighborhoodCoverageTarget.targetCount,
      })
      .from(neighborhoodCoverageTarget)
      .where(inArray(neighborhoodCoverageTarget.neighborhoodId, neighborhoodIds));
    return rows;
  }

  /**
   * Market-wide BOOKABLE supply = approved+active provider_services in the scoped cities, each with
   * its neighborhood slug, categoryKey (via service_categories) and confirmed pin (or nulls). The
   * pure resolver decides placement; UNPLACED rows are excluded there (§13).
   */
  async getLocatedSupplyForCities(cities: string[]): Promise<MarketSupplyServiceRow[]> {
    if (cities.length === 0) return [];
    const rows = await db
      .select({
        id: providerServices.id,
        neighborhood: providerServices.neighborhood,
        categoryKey: serviceCategories.categoryKey,
        latitude: providerServices.latitude,
        longitude: providerServices.longitude,
      })
      .from(providerServices)
      .leftJoin(serviceCategories, eq(providerServices.categoryId, serviceCategories.id))
      .where(
        and(
          inArray(providerServices.city, cities),
          eq(providerServices.approvalStatus, "approved"),
          eq(providerServices.status, "active"),
        ),
      );
    return rows;
  }

  /**
   * REAL search demand for the market, pre-aggregated by destination string. Two real sources,
   * summed by destination: per-event `search_analytics` (count(*) over the recent window) and the
   * aggregate `demand_signals.searchCount`. Scoped in SQL to rows that REFERENCE the market — a
   * destination that ILIKEs a scoped city OR exactly equals a scoped neighborhood name/slug — so an
   * unrelated market's demand never enters the bucketing. Estimated/TravelPulse tables are NOT read.
   */
  async getMarketDemandRows(cities: string[], neighborhoodTokens: string[], days: number): Promise<MarketDemandRow[]> {
    if (cities.length === 0) return [];
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    // OR of: destination ILIKE '%city%' (references the market) for each scoped city, plus an exact
    // (lowercased) match against each scoped neighborhood name/slug token (captures bare-neighborhood
    // searches that don't mention the city).
    const tokenSet = neighborhoodTokens.map((t) => t.trim().toLowerCase()).filter(Boolean);
    const cityLike = cities.map((c) => ilike(searchAnalytics.destination, `%${c}%`));
    const tokenMatch = tokenSet.map((t) => sqlOp`lower(${searchAnalytics.destination}) = ${t}`);
    const marketFilter = or(...cityLike, ...tokenMatch);

    const saRows = await db
      .select({ destination: searchAnalytics.destination, c: count() })
      .from(searchAnalytics)
      .where(and(gte(searchAnalytics.createdAt, cutoff), isNotNull(searchAnalytics.destination), marketFilter))
      .groupBy(searchAnalytics.destination);

    // demand_signals: aggregate real search volume keyed by destination (no per-event window — it is
    // already a rollup). Same market scoping.
    const dsCityLike = cities.map((c) => ilike(demandSignals.destination, `%${c}%`));
    const dsTokenMatch = tokenSet.map((t) => sqlOp`lower(${demandSignals.destination}) = ${t}`);
    const dsRows = await db
      .select({ destination: demandSignals.destination, searchCount: demandSignals.searchCount })
      .from(demandSignals)
      .where(or(...dsCityLike, ...dsTokenMatch));

    const totals = new Map<string, number>();
    for (const r of saRows) {
      if (!r.destination) continue;
      totals.set(r.destination, (totals.get(r.destination) ?? 0) + Number(r.c ?? 0));
    }
    for (const r of dsRows) {
      if (!r.destination) continue;
      totals.set(r.destination, (totals.get(r.destination) ?? 0) + Number(r.searchCount ?? 0));
    }
    return Array.from(totals.entries()).map(([destination, searchCount]) => ({ destination, searchCount }));
  }

  async createDestinationMetricsHistory(data: InsertDestinationMetricsHistory): Promise<DestinationMetricsHistory> {
    const [created] = await db.insert(destinationMetricsHistory).values(data).returning();
    return created;
  }

  async getDestinationMetricsHistory(destination: string, metricType: string, days: number = 30): Promise<DestinationMetricsHistory[]> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return await db.select().from(destinationMetricsHistory)
      .where(and(
        eq(destinationMetricsHistory.destination, destination),
        eq(destinationMetricsHistory.metricType, metricType),
        gte(destinationMetricsHistory.recordedAt, cutoff)
      ))
      .orderBy(desc(destinationMetricsHistory.recordedAt));
  }

  async getItineraryChanges(tripId: string, limit: number = 50): Promise<ItineraryChange[]> {
    return await db.select().from(itineraryChanges)
      .where(eq(itineraryChanges.tripId, tripId))
      .orderBy(desc(itineraryChanges.createdAt))
      .limit(limit);
  }

  async createItineraryChange(change: InsertItineraryChange): Promise<ItineraryChange> {
    const [created] = await db.insert(itineraryChanges).values(change).returning();
    return created;
  }

  async deleteItineraryChange(id: string): Promise<void> {
    await db.delete(itineraryChanges).where(eq(itineraryChanges.id, id));
  }

  // Provider Settings
  async getProviderSettings(userId: string): Promise<ProviderSettings | null> {
    const [row] = await db.select().from(providerSettings).where(eq(providerSettings.userId, userId));
    return row ?? null;
  }

  async upsertProviderSettings(userId: string, settings: Partial<InsertProviderSettings>): Promise<ProviderSettings> {
    const existing = await this.getProviderSettings(userId);
    if (existing) {
      const [updated] = await db.update(providerSettings)
        .set({ ...settings, updatedAt: new Date() })
        .where(eq(providerSettings.userId, userId))
        .returning();
      return updated;
    } else {
      const [created] = await db.insert(providerSettings)
        .values({ userId, ...settings })
        .returning();
      return created;
    }
  }

  // Itinerary Items CRUD
  async getItineraryItems(tripId: string): Promise<ItineraryItem[]> {
    return await db.select().from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      // Ties on day, sort order and start time keep the order the items were ADDED (`created_at` —
      // the product rule), and `id` is only the final total-order guarantee. Without these, tied
      // rows came back in whatever order Postgres last wrote them, so an UPDATE reordered them
      // (ledger `2026-10-07-item-order-tiebreak`).
      .orderBy(
        asc(itineraryItems.dayNumber),
        asc(itineraryItems.sortOrder),
        asc(itineraryItems.startTime),
        asc(itineraryItems.createdAt),
        asc(itineraryItems.id),
      );
  }

  // §PS18-completeness-guard layer 2 (2026-08-29-privileged-field-completeness): routingStatus /
  // bookingId are stripped here too — the schema omit (layer 1) is what protects the two
  // `insertItineraryItemSchema.safeParse(req.body)` create sites, but the canonical
  // `PATCH /api/trips/:tripId/itinerary-items/:itemId` route bypasses this schema entirely (a raw
  // `req.body` destructure) and calls `updateItineraryItem` directly, so THIS strip is the only
  // thing protecting that route. The sole legitimate writer of these two
  // (`server/services/item-routing.service.ts` / the validated transition endpoint in
  // `routing.routes.ts`) uses its own raw `db.update(itineraryItems)` calls and never calls either
  // of these two methods, so stripping here costs it nothing. `bookingStatus` is deliberately NOT
  // stripped — `content.routes.ts`'s affiliate-booking-confirm flow is a real, legitimate direct
  // caller that sets it at create time (see the schema comment).
  async createItineraryItem(
    item: InsertItineraryItem & { tripId: string },
    opts: { fromLocalInput?: boolean; coordSource?: GoogleCoordSource; contentLink?: { contentType: string; contentId: string } } = {},
  ): Promise<ItineraryItem> {
    const safeItem = withItemCoordSource(stampItemSourceClass(stripItineraryItemRoutingFields(item as Record<string, unknown>), opts), opts.coordSource);
    // CAP-2 (ledger `2026-11-05-cap2-plan-item-ref`): the content pair a PlanItemRef resolved to, stamped HERE after the
    // strip from the resolver's own answer — never from the body.
    if (opts.contentLink) {
      (safeItem as any).contentType = opts.contentLink.contentType;
      (safeItem as any).contentId = opts.contentLink.contentId;
    }
    // CAP-2 Phase 3 (FU-CAP2-2): the VD-1b Viator stamp is retired — no new item takes a Viator content pair.
    // A-11 (migration 436): one item per source content row on a plan. A second add of the same content answers the
    // item the plan already holds instead of failing on the unique index.
    const [created] = await db.insert(itineraryItems).values(safeItem as any).onConflictDoNothing().returning();
    if (!created && (safeItem as any).contentId) {
      const [held] = await db
        .select()
        .from(itineraryItems)
        .where(
          and(
            eq(itineraryItems.tripId, (safeItem as any).tripId),
            eq(itineraryItems.contentType, (safeItem as any).contentType),
            eq(itineraryItems.contentId, (safeItem as any).contentId),
          ),
        )
        .limit(1);
      if (held) return held;
    }
    enqueuePlanLegRecompute(created?.tripId); // step 9a ruling 10 (ledger 2026-10-07-step9a-routing-engine)
    return created;
  }

  async createPendingBillboardGemItemIfAbsent(
    item: InsertItineraryItem & { tripId: string },
    gemId: string,
  ): Promise<{ item: ItineraryItem; created: boolean }> {
    const marker = pendingPlanItemMarker(gemId);
    const safeItem = stampItemSourceClass(stripItineraryItemRoutingFields({
      ...item,
      notes: marker,
    } as Record<string, unknown>), { fromLocalInput: true });
    return db.transaction(async (tx) => {
      // Serialize retries for this exact trip/source pair. This avoids the GET-then-POST race
      // without changing the itinerary schema or affecting unrelated item writes.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"billboard-gem:" + item.tripId + ":" + gemId}))`,
      );
      const [existing] = await tx
        .select()
        .from(itineraryItems)
        .where(and(
          eq(itineraryItems.tripId, item.tripId),
          eq(itineraryItems.notes, marker),
        ))
        .limit(1);
      if (existing) return { item: existing, created: false };
      const [created] = await tx
        .insert(itineraryItems)
        .values(safeItem as any)
        .returning();
      return { item: created, created: true };
    });
  }

  async updateItineraryItem(
    id: string,
    updates: Partial<InsertItineraryItem>,
    opts: { coordSource?: GoogleCoordSource } = {},
  ): Promise<ItineraryItem | undefined> {
    const safeUpdates = withItemCoordSource(stripItineraryItemRoutingFields(updates as Record<string, unknown>), opts.coordSource);
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select({ tripId: itineraryItems.tripId }).from(itineraryItems).where(eq(itineraryItems.id, id));
      if (existing?.tripId) await lockTripRow(tx, existing.tripId);
      const [row] = await tx.update(itineraryItems)
        .set({ ...safeUpdates, updatedAt: new Date() })
        .where(eq(itineraryItems.id, id))
        .returning();
      return row;
    });
    enqueuePlanLegRecompute(updated?.tripId); // step 9a ruling 10 (ledger 2026-10-07-step9a-routing-engine)
    return updated;
  }

  // R15 (ledger 2026-08-17-partner-demand-r15-transition-log): this is the ONE genuine
  // single-item REMOVAL path — a traveler or expert takes an item off the plan and nothing
  // replaces it (the DELETE /api/trips/:tripId/itinerary-items/:itemId route). It writes an
  // append-only `item_removed` diary row in the SAME transaction as the delete (ruling 18 —
  // all-or-nothing pair), so the demand pipeline's removal clock can never miss a removal or
  // record one that rolled back. `opts.actorType`/`actorId` come from the route's authorization
  // (owner/author ⇒ "traveler", assigned expert ⇒ "expert"); callers that omit them (internal /
  // legacy) default to "traveler" with a null actorId — an honest "someone removed it" rather
  // than a guessed actor. Replace/regenerate deletes (AI rebuild, apply-to-trip) are NOT this
  // path and MUST NOT log `item_removed` (§13 — a plan rebuild is not a removal); they carry an
  // `item-removed:replace` annotation and are enforced apart by scripts/check-item-removed-logging.cjs.
  async deleteItineraryItem(
    id: string,
    opts?: { actorType?: TransitionActorType; actorId?: string | null },
  ): Promise<void> {
    // ITEM 3 (L13, CLAUDE.md §18 L4): `transport_legs.from_activity_id`/`to_activity_id` are plain
    // varchars with no FK (the columns serve two scopes — variant-snapshot and trip-live — so an
    // FK is deliberately not added here; app-level is the right layer per the lane brief). Deleting
    // an item without also deleting legs that reference it would silently orphan those legs.
    // Look up the item's tripId AND routingStatus FIRST (cheap single-row read): the tripId scopes
    // the leg cascade, and both feed the R15 diary row (fromStatus = the item's last known
    // routing_status). Only TRIP-scoped legs (variantId IS NULL, same tripId) referencing this
    // item as either endpoint are cascaded — variant-scoped legs are a frozen snapshot (§18) and
    // are NEVER touched here even if a variant leg happens to carry the same id string.
    const [item] = await db
      .select({ tripId: itineraryItems.tripId, routingStatus: itineraryItems.routingStatus })
      .from(itineraryItems)
      .where(eq(itineraryItems.id, id));

    await db.transaction(async (tx) => {
      if (item?.tripId) await lockTripRow(tx, item.tripId);
      // item-removed:logged — the delete and its `item_removed` diary row commit as one (ruling 18).
      await tx.delete(itineraryItems).where(eq(itineraryItems.id, id));

      if (item?.tripId) {
        const cascaded = await tx
          .delete(transportLegs)
          .where(
            and(
              eq(transportLegs.tripId, item.tripId),
              isNull(transportLegs.variantId),
              or(eq(transportLegs.fromActivityId, id), eq(transportLegs.toActivityId, id)),
            ),
          )
          .returning({ id: transportLegs.id });
        if (cascaded.length > 0) {
          console.log(
            `[ItineraryItems] cascade-deleted ${cascaded.length} trip-scoped transport leg(s) referencing deleted item ${id} (trip ${item.tripId})`,
          );
        }

        // TC-3a (migration 368): removing a ride restores exactly the legs it superseded — they were kept,
        // hidden, never deleted. Matched by the ride's id only, so a leg the engine superseded (P0 ruling 7,
        // ride link NULL) is never brought back.
        await tx
          .update(transportLegs)
          .set({ proposalStatus: "confirmed", supersededAt: null, supersededByItemId: null, updatedAt: new Date() })
          .where(and(eq(transportLegs.tripId, item.tripId), eq(transportLegs.supersededByItemId, id)));

        // R15: same-transaction removal signal. Skipped only when the item did not exist (no
        // tripId ⇒ nothing was removed ⇒ no phantom row, §13).
        await logItemTransition(tx, {
          tripId: item.tripId,
          itemId: id, // history outlives the item — item_id is nullable-no-FK by design
          eventType: "item_removed",
          fromStatus: item.routingStatus ?? null,
          toStatus: null, // removed = no next state
          actorType: opts?.actorType ?? "traveler",
          actorId: opts?.actorId ?? null,
        });
      }
    });
    enqueuePlanLegRecompute(item?.tripId); // step 9a ruling 10 (ledger 2026-10-07-step9a-routing-engine)
  }

  // Expert Workspace Status
  async getExpertAssignment(assignmentId: string): Promise<any> {
    const [row] = await db.select().from(tripExpertAdvisors)
      .where(eq(tripExpertAdvisors.id, assignmentId));
    return row ?? null;
  }

  // W3-B: `expectedCurrentStatus` re-asserts the pre-transition value in the WHERE clause (§15
  // atomic-conditional posture — mirrors the plan-review handler's `workspaceStatus='delivered'`
  // re-assert). The route's earlier JS-level `validTransitions` check is TOCTOU-vulnerable on its
  // own (two concurrent requests can both read the same starting status); the guard here is what
  // actually makes a duplicate/racing transition lose (0 rows updated -> caller 409s), which now
  // matters because a `delivered` transition also fires a customer email. Omitting the param keeps
  // the prior unconditional-update behavior for any other caller.
  // Task 1028 (Console Sigma ABSENCE fix): every workspaceStatus flip writes an append-only
  // item_transition_log row in the SAME transaction (rulings 12/18 — flip+log atomic pair inside
  // the helper's transaction). Trip-scoped grain per ruling 16: itemId NULL. `actorId` is the
  // session user performing the transition; pass it so disputes have an actor on record.
  async updateExpertAssignmentWorkspaceStatus(assignmentId: string, workspaceStatus: string, expectedCurrentStatus?: string, actorId?: string): Promise<any> {
    return db.transaction(async (tx) => {
      // Ledger `2026-09-25-p1-approve-and-quotes`: a RE-delivery (after the traveler asked for
      // changes) re-opens the review handshake — `plan_approval_status` goes from
      // 'changes_requested' back to NULL in the SAME statement, so the traveler's Approve banner
      // (it renders only while the status is NULL) comes back. An 'approved' plan is never
      // cleared here, and the traveler's note stays on the row as the record of what was asked.
      const reopensReview = workspaceStatus === "delivered";
      const [updated] = await tx.update(tripExpertAdvisors)
        .set({
          workspaceStatus,
          ...(reopensReview
            ? {
                planApprovalStatus: sql`CASE WHEN ${tripExpertAdvisors.planApprovalStatus} = 'changes_requested' THEN NULL ELSE ${tripExpertAdvisors.planApprovalStatus} END`,
              }
            : {}),
        })
        .where(
          expectedCurrentStatus !== undefined
            ? and(eq(tripExpertAdvisors.id, assignmentId), eq(tripExpertAdvisors.workspaceStatus, expectedCurrentStatus))
            : eq(tripExpertAdvisors.id, assignmentId)
        )
        .returning();
      if (updated) {
        await logItemTransition(tx, {
          tripId: updated.tripId,
          itemId: null, // trip-scoped event (ruling 16)
          eventType: "workspace_status_transition",
          fromStatus: expectedCurrentStatus ?? null,
          toStatus: workspaceStatus,
          actorType: "expert",
          actorId: actorId ?? null,
        });
      }
      return updated;
    });
  }

  // Atomically accept a pending advisory assignment (owner + pending guard in one UPDATE — §15).
  // Returns undefined if the row isn't the expert's or isn't pending → caller 409s, no double-accept.
  // EX-3: writes an append-only item_transition_log row in the SAME transaction as the flip
  // (rulings 12/18), mirroring task #1028's updateExpertAssignmentWorkspaceStatus above —
  // trip-scoped (itemId NULL, ruling 16), actorType "expert", actorId = the accepting expert
  // (the same `expertId` the atomic conditional itself is keyed on, never req.body — §14). The
  // atomic conditional (WHERE status='pending') is unchanged — the log write only follows a win.
  async acceptTripAssignment(assignmentId: string, expertId: string): Promise<any> {
    return db.transaction(async (tx) => {
      const [updated] = await tx.update(tripExpertAdvisors)
        .set({ status: "accepted" })
        .where(and(
          eq(tripExpertAdvisors.id, assignmentId),
          eq(tripExpertAdvisors.localExpertId, expertId),
          eq(tripExpertAdvisors.status, "pending"),
        ))
        .returning();
      if (updated) {
        await logItemTransition(tx, {
          tripId: updated.tripId,
          itemId: null, // trip-scoped event (ruling 16)
          eventType: "assignment_accepted",
          fromStatus: "pending",
          toStatus: "accepted",
          actorType: "expert",
          actorId: expertId,
        });
      }
      return updated;
    });
  }

  // ─── Content Placement Rules ─────────────────────────────────────────────

  async getContentPlacementRules(filters?: {
    cityName?: string;
    surface?: string;
    contentSource?: string;
    isActive?: boolean;
  }): Promise<ContentPlacementRule[]> {
    const conditions: any[] = [];
    if (filters?.cityName) conditions.push(ilike(contentPlacementRules.cityName, `%${filters.cityName}%`));
    if (filters?.surface) conditions.push(sql`${contentPlacementRules.surfaces} @> ${JSON.stringify([filters.surface])}::jsonb`);
    if (filters?.contentSource) conditions.push(eq(contentPlacementRules.contentSource, filters.contentSource));
    if (filters?.isActive !== undefined) conditions.push(eq(contentPlacementRules.isActive, filters.isActive));
    return db.select().from(contentPlacementRules)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(contentPlacementRules.createdAt));
  }

  async createContentPlacementRule(rule: InsertContentPlacementRule): Promise<ContentPlacementRule> {
    const [created] = await db.insert(contentPlacementRules).values(rule).returning();
    return created;
  }

  async updateContentPlacementRule(id: string, updates: Partial<InsertContentPlacementRule>): Promise<ContentPlacementRule | undefined> {
    const [updated] = await db.update(contentPlacementRules)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(contentPlacementRules.id, id))
      .returning();
    return updated;
  }

  async deleteContentPlacementRule(id: string): Promise<void> {
    await db.delete(contentPlacementRules).where(eq(contentPlacementRules.id, id));
  }

  async bulkUpsertContentPlacementRules(rules: InsertContentPlacementRule[]): Promise<number> {
    if (!rules.length) return 0;
    let upserted = 0;
    for (const rule of rules) {
      const existing = await db.select({ id: contentPlacementRules.id })
        .from(contentPlacementRules)
        .where(and(
          eq(contentPlacementRules.contentSource, rule.contentSource),
          eq(contentPlacementRules.sourceId, rule.sourceId),
          ilike(contentPlacementRules.cityName, rule.cityName),
        ))
        .limit(1);
      if (existing.length) {
        await db.update(contentPlacementRules)
          .set({ surfaces: rule.surfaces, updatedAt: new Date() })
          .where(eq(contentPlacementRules.id, existing[0].id));
      } else {
        await db.insert(contentPlacementRules).values(rule);
        upserted++;
      }
    }
    return upserted;
  }

  // Affiliate Booking Requests
  async createAffiliateBookingRequest(data: InsertAffiliateBookingRequest): Promise<AffiliateBookingRequest> {
    const [record] = await db.insert(affiliateBookingRequests).values(data).returning();
    return record;
  }

  // Ledger `2026-09-18-concierge-handoff`: see the interface doc comment. The `target` +
  // `where` pair must match the migration-312 partial UNIQUE index byte-for-byte, or Postgres
  // has no arbiter to conflict on and the insert raises instead of no-opping.
  async createAffiliateBookingRequestIdempotent(
    data: InsertAffiliateBookingRequest & { itineraryItemId: string; serviceBookingId: string },
  ): Promise<AffiliateBookingRequest | undefined> {
    const [record] = await db
      .insert(affiliateBookingRequests)
      .values(data)
      .onConflictDoNothing({
        target: [affiliateBookingRequests.serviceBookingId, affiliateBookingRequests.itineraryItemId],
        where: sql`service_booking_id IS NOT NULL AND itinerary_item_id IS NOT NULL`,
      })
      .returning();
    return record;
  }

  async getAffiliateBookingRequestById(id: string): Promise<AffiliateBookingRequest | undefined> {
    const [row] = await db
      .select()
      .from(affiliateBookingRequests)
      .where(eq(affiliateBookingRequests.id, id))
      .limit(1);
    return row;
  }

  async getAffiliateBookingRequestsByUser(userId: string, tripId?: string): Promise<Omit<AffiliateBookingRequest, "affiliateUrl">[]> {
    const conditions = [eq(affiliateBookingRequests.userId, userId)];
    if (tripId) conditions.push(eq(affiliateBookingRequests.tripId, tripId));
    const rows = await db
      .select()
      .from(affiliateBookingRequests)
      .where(and(...conditions))
      .orderBy(desc(affiliateBookingRequests.createdAt));
    return rows.map(({ affiliateUrl: _url, ...rest }) => rest);
  }

  // Ledger `2026-09-18-concierge-handoff`: `itineraryItemId`/`serviceBookingId` ride this full-row
  // select automatically (both new columns, no `affiliateUrl` change) — no query change needed.
  async getAffiliateBookingRequestsByExpert(expertId: string, tripId?: string): Promise<Omit<AffiliateBookingRequest, "affiliateUrl">[]> {
    const expertScope = or(
      eq(affiliateBookingRequests.expertId, expertId),
      sql`${affiliateBookingRequests.expertId} IS NULL`,
    )!;
    const rows = await db
      .select()
      .from(affiliateBookingRequests)
      .where(tripId
        ? and(expertScope, eq(affiliateBookingRequests.tripId, tripId))
        : expertScope)
      .orderBy(asc(affiliateBookingRequests.status), asc(affiliateBookingRequests.createdAt));
    // §16 (ledger `2026-09-05-affiliate-subid-live`): strip the partner URL here, beside the
    // traveler list's identical strip, so no caller of this reader can publish it by accident.
    // The agent reaches the link through the tracked-open route, which 302s server-side.
    return rows.map(({ affiliateUrl: _url, ...rest }) => rest);
  }

  /**
   * THE CLAIM — the ONE author of `affiliate_booking_requests.expert_id`
   * (ledger `2026-09-08-assignment-is-claimed`; executed by `2026-09-15-booking-agent-claim`).
   *
   * §15: `WHERE id = ? AND expert_id IS NULL` is the guard ITSELF, not a pre-check. Two agents
   * pressing Claim at the same instant issue two of these; the row is claimed by exactly one and
   * the other matches ZERO rows and gets `undefined`. The caller classifies that undefined by
   * re-reading — for the MESSAGE only, never for the decision.
   *
   * §14: `expertUserId` comes from the caller's SESSION. This writer takes no body and no query.
   * It writes NO status: a claim is an assignment fact, and `assigned` is a legacy status value no
   * ruled rail may write (LD 44 (e); it is not in `HUMAN_SETTABLE_BOOKING_AGENT_STATUSES`).
   */
  async claimAffiliateBookingRequest(
    id: string,
    expertUserId: string,
  ): Promise<AffiliateBookingRequest | undefined> {
    const [claimed] = await db
      .update(affiliateBookingRequests)
      .set({ expertId: expertUserId, updatedAt: new Date() })
      .where(and(eq(affiliateBookingRequests.id, id), isNull(affiliateBookingRequests.expertId)))
      .returning();
    return claimed;
  }

  async updateAffiliateBookingRequest(
    id: string,
    data: Partial<Pick<AffiliateBookingRequest, "status" | "expertNotes" | "confirmationRef" | "price" | "tripId">>,
  ): Promise<AffiliateBookingRequest | undefined> {
    // Layer 2 of the §18/§19 two-layer strip: the route's allowlist no longer admits `expertId`,
    // and this writer removes it again so an internal `as any` caller a type-level Pick cannot
    // reach is covered too. `claimAffiliateBookingRequest` is the column's one author.
    const { expertId: _assigneeIsClaimedNotPatched, ...safe } = data as Record<string, unknown>;
    const [updated] = await db
      .update(affiliateBookingRequests)
      .set({ ...(safe as typeof data), updatedAt: new Date() })
      .where(eq(affiliateBookingRequests.id, id))
      .returning();
    return updated;
  }

  /**
   * RECORD A HUMAN PURCHASE — punchlist D-10 (option A), ledger
   * `2026-09-15-d10-confirmed-needs-partner-evidence`. This REPLACES the old
   * `confirmAffiliateBookingRequest`, which wrote `status='confirmed'` on an agent's press.
   *
   * THE RULE IT EXECUTES: a human agent's press means a named actor ATTEMPTED A PURCHASE, which
   * LD 44 (e) calls `purchased_by_*`. It is NOT a confirmation — only PARTNER-ORIGINATED evidence
   * produces `confirmed` (`server/services/affiliate-booking-confirmation.service.ts`, the ONE
   * writer). The agent's typed `confirmationRef` rides along and stays visible; it is our record of
   * what they did, not the partner's word.
   *
   * §15/§18b: the transition IS the guard — a single
   * `UPDATE … WHERE id = ? AND status IN (<claimable from-list>)`, never a check-then-update. The
   * from-list is DERIVED in `shared/booking-agent-vocabulary.ts` and excludes `confirmed` (a human
   * press must never pull a row back off the partner's word) and every `purchased_by_*` (so a
   * double press matches ZERO rows and the confirm side-effects — the plan item and the
   * earning-ledger row — fire exactly once). A NULL status is treated as the birth value the column
   * defaults to, so a legacy row with no status is still claimable rather than silently stuck.
   *
   * Same layer-2 strip as the update path above: recording a purchase never reassigns the row.
   */
  async recordAffiliateBookingPurchase(
    id: string,
    purchaseStatus: HumanPurchaseBookingAgentStatus,
    data: Partial<Pick<AffiliateBookingRequest, "expertNotes" | "confirmationRef" | "price" | "tripId">>,
  ): Promise<AffiliateBookingRequest | undefined> {
    const { expertId: _assigneeIsClaimedNotPurchased, status: _statusIsTheParameter, ...safe } =
      data as Record<string, unknown>;
    const [updated] = await db
      .update(affiliateBookingRequests)
      .set({ ...(safe as typeof data), status: purchaseStatus, updatedAt: new Date() })
      .where(and(
        eq(affiliateBookingRequests.id, id),
        or(
          inArray(affiliateBookingRequests.status, [...PURCHASE_CLAIMABLE_FROM_STATUSES]),
          isNull(affiliateBookingRequests.status),
        )!,
      ))
      .returning();
    return updated;
  }

  async setAffiliateBookingRequestVerification(
    id: string,
    verification: Record<string, unknown>,
  ): Promise<AffiliateBookingRequest | undefined> {
    const [updated] = await db
      .update(affiliateBookingRequests)
      .set({ verification, updatedAt: new Date() })
      .where(eq(affiliateBookingRequests.id, id))
      .returning();
    return updated;
  }

  // ── Identity verification ─────────────────────────────────────────────────

  /**
   * L1-2 (AUDIT-BACKOFFICE-OPS.md batch L1): this was a bare `UPDATE ... WHERE user_id` with no
   * row-count check, so a call for an account holding no form row of that type wrote nothing and
   * told its caller nothing. The identity webhook then ACKed the delivery, and the person sat in
   * `processing` with no way out.
   *
   * It is now a thin DELEGATE to `writeIdentityStatus`, which reports how many rows it touched, so
   * there is ONE implementation of this write (section 18 rule 1) and a future caller cannot reach
   * the unchecked version. The signature is unchanged and it still returns void, because its
   * callers were written against that: a caller that needs the count calls the writer directly, as
   * the webhook and the re-check route both now do. It stays a sanctioned writer (see the
   * `stripFormVerificationFields` note above); what changed is what it is built on.
   */
  async updateFormIdentityVerification(
    formType: 'expert' | 'provider',
    userId: string,
    status: string,
    verifiedAt?: Date,
  ): Promise<void> {
    const written = await writeIdentityStatus({
      formType,
      userId,
      status: status as IdentityStatus,
      verifiedAt: verifiedAt ?? null,
    });
    if (written === 0) {
      // Not thrown: this signature promises nothing to its caller, and a throw here would change
      // the behaviour of every existing call site. Said out loud so it is never silent again.
      console.error(
        `[updateFormIdentityVerification] ${formType} form status write for user ${userId} matched ` +
        `ZERO rows; nothing recorded the status "${status}"`,
      );
    }
  }

  async updateProviderBusinessVerificationByInquiry(inquiryId: string, status: string): Promise<void> {
    await db
      .update(serviceProviderForms)
      .set({ businessVerificationStatus: status } as any)
      .where(eq((serviceProviderForms as any).personaInquiryId, inquiryId));
  }

  async hasPaymentIntentRevenue(paymentIntentId: string): Promise<boolean> {
    const rows = await db
      .select({ id: platformRevenue.id })
      .from(platformRevenue)
      .where(sql`${platformRevenue.metadata}->>'paymentIntentId' = ${paymentIntentId}`)
      .limit(1);
    return rows.length > 0;
  }

  // ── Booking status queries ─────────────────────────────────────────────────

  async getBookingStatusForUser(bookingId: string, userId: string): Promise<{ status: string } | null> {
    const result = await db.execute(
      sql`SELECT status FROM bookings WHERE id = ${bookingId} AND user_id = ${userId} LIMIT 1`
    );
    const row = result.rows?.[0] as any;
    return row ? { status: row.status } : null;
  }

  async getBulkBookingStatuses(
    bookingIds: string[],
    userId: string,
  ): Promise<Record<string, { status: string; confirmationCode: string | null }>> {
    const statuses: Record<string, { status: string; confirmationCode: string | null }> = {};
    for (const bookingId of bookingIds) {
      const result = await db.execute(
        sql`SELECT id, status, confirmation_code FROM bookings WHERE id = ${bookingId} AND user_id = ${userId} LIMIT 1`
      );
      const row = result.rows?.[0] as any;
      if (row) {
        statuses[row.id] = { status: row.status, confirmationCode: row.confirmation_code ?? null };
      }
    }
    return statuses;
  }

  // ── DMO Workspace ──────────────────────────────────────────────────────────

  async getDmoRawContentById(id: string): Promise<any | null> {
    const [item] = await db.select().from(dmoRawContent).where(eq(dmoRawContent.id, id)).limit(1);
    return item ?? null;
  }

  async getDmoScrapeJobById(id: string): Promise<any | null> {
    const [job] = await db.select().from(dmoScrapeJobs).where(eq(dmoScrapeJobs.id, id)).limit(1);
    return job ?? null;
  }

  // ── Cross-sell ─────────────────────────────────────────────────────────────

  async recordCrossSellEvents(events: any[]): Promise<number> {
    if (events.length === 0) return 0;
    await db.insert(crossSellEvents).values(events);
    return events.length;
  }

  async getProviderServiceIdsForUser(userId: string): Promise<string[]> {
    const rows = await db
      .select({ id: providerServices.id })
      .from(providerServices)
      .where(eq(providerServices.userId, userId));
    return rows.map(r => r.id);
  }

  // ── Payments / fee resolution ──────────────────────────────────────────────

  async getServiceCategorySlugsByIds(ids: string[]): Promise<{ id: string; slug: string | null }[]> {
    if (ids.length === 0) return [];
    return db.select({ id: serviceCategories.id, slug: serviceCategories.slug })
      .from(serviceCategories)
      .where(inArray(serviceCategories.id, ids));
  }

  async getFeeBandByKey(bandKey: string): Promise<any | null> {
    const result = await db.execute(sql`
      SELECT
        band_key,
        rate_type,
        CAST(default_rate AS FLOAT) AS default_rate,
        CAST(min_rate AS FLOAT) AS min_rate,
        CAST(max_rate AS FLOAT) AS max_rate,
        display_name,
        description
      FROM fee_bands
      WHERE band_key = ${bandKey} AND is_active = true
      LIMIT 1
    `);
    return result.rows?.[0] ?? null;
  }

  // === Trip-level mutations ===
  async setTripShareToken(tripId: string, token: string): Promise<Trip | undefined> {
    const [updated] = await db.update(trips).set({ shareToken: token }).where(eq(trips.id, tripId)).returning();
    return updated;
  }

  async claimTrip(tripId: string, userId: string): Promise<Trip | undefined> {
    const [updated] = await db.update(trips).set({ userId }).where(eq(trips.id, tripId)).returning();
    return updated;
  }

  async getTripEventType(tripId: string): Promise<string | null> {
    const [row] = await db.select({ eventType: trips.eventType }).from(trips).where(eq(trips.id, tripId)).limit(1);
    return row?.eventType ?? null;
  }

  async getTripExpertNotes(tripId: string): Promise<string> {
    const [row] = await db.select({ expertNotes: trips.expertNotes }).from(trips).where(eq(trips.id, tripId)).limit(1);
    return row?.expertNotes ?? "";
  }

  // === Generated itinerary ===
  async updateGeneratedItineraryData(id: string, itineraryData: any, status: string): Promise<GeneratedItinerary | undefined> {
    const [updated] = await db.update(generatedItineraries).set({ itineraryData, status }).where(eq(generatedItineraries.id, id)).returning();
    return updated;
  }

  // Phase 3b (drift-audit / ledger 2026-08-31-manifest-is-the-boundary): `replaceItineraryItems`
  // was deleted with its sole caller — the §9 mount-order-dead generate twin in trips.routes.ts
  // (always shadowed by the guarded inline handler in routes.ts). The guard made it safe (Phase 0);
  // Phase 3b makes it gone. The one live rebuild-delete site remaining is the Regenerate handler in
  // routes.ts + saveGeneratedItinerarySnapshot, both still carrying itineraryItemRebuildDeletable().

  // === Itinerary comparison & variants ===
  async getItineraryComparison(id: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryComparisons).where(eq(itineraryComparisons.id, id)).limit(1);
    return row ?? null;
  }

  async getComparisonByTripAndUser(tripId: string, userId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryComparisons).where(and(eq(itineraryComparisons.tripId, tripId), eq(itineraryComparisons.userId, userId)));
    return row ?? null;
  }

  async createItineraryComparison(data: any): Promise<any> {
    const [created] = await db.insert(itineraryComparisons).values(data).returning();
    return created;
  }

  async getAiVariantByComparison(comparisonId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryVariants).where(and(eq(itineraryVariants.comparisonId, comparisonId), eq(itineraryVariants.source, "ai")));
    return row ?? null;
  }

  async createItineraryVariant(data: { comparisonId: string; name: string; source: string; status: string }): Promise<any> {
    const [created] = await db.insert(itineraryVariants).values(data).returning();
    return created;
  }

  async getItineraryVariantById(id: string): Promise<any | null> {
    // FB-1 step 3: a held version (failed the plan check) is never returned to a caller that names it.
    const [row] = await db.select().from(itineraryVariants).where(and(eq(itineraryVariants.id, id), variantIsShownSql())).limit(1);
    return row ?? null;
  }

  async getItineraryVariantItemsByVariantId(variantId: string): Promise<any[]> {
    return await db.select().from(itineraryVariantItems).where(eq(itineraryVariantItems.variantId, variantId));
  }

  async getComparisonTripId(comparisonId: string): Promise<string | null> {
    const [row] = await db.select({ tripId: itineraryComparisons.tripId }).from(itineraryComparisons).where(eq(itineraryComparisons.id, comparisonId)).limit(1);
    return row?.tripId ?? null;
  }

  // === Cart ===
  async replaceUserCartWithVariantItems(userId: string, variantItems: Array<{ providerServiceId: string | null; dayNumber: number | null; timeSlot: string | null }>): Promise<number> {
    await db.delete(cartItems).where(eq(cartItems.userId, userId));
    let inserted = 0;
    for (const item of variantItems) {
      if (item.providerServiceId) {
        await db.insert(cartItems).values({
          userId,
          serviceId: item.providerServiceId,
          quantity: 1,
          notes: `Day ${item.dayNumber} - ${item.timeSlot}`,
        });
        inserted++;
      }
    }
    return inserted;
  }

  // === Shared itinerary & maps export ===
  async createSharedItinerary(data: any): Promise<void> {
    await db.insert(sharedItineraries).values(data);
  }

  async getSharedItineraryByToken(token: string): Promise<any | null> {
    const [row] = await db.select().from(sharedItineraries).where(eq(sharedItineraries.shareToken, token));
    return row ?? null;
  }

  async getTransportLegsByVariantId(variantId: string): Promise<any[]> {
    return await db.select().from(transportLegs).where(eq(transportLegs.variantId, variantId));
  }

  async getMapsExportCacheByVariantId(variantId: string): Promise<any | null> {
    const [row] = await db.select().from(mapsExportCache).where(eq(mapsExportCache.variantId, variantId));
    return row ?? null;
  }

  async updateMapsExportCache(variantId: string, updates: { kmlContent?: string; gpxContent?: string }): Promise<void> {
    await db.update(mapsExportCache).set(updates).where(eq(mapsExportCache.variantId, variantId));
  }

  // === Expert review ===
  async updateSharedItineraryExpertReview(id: string, status: string, opts?: { notes?: string; diff?: any }): Promise<void> {
    if (opts?.notes !== undefined && opts?.diff !== undefined) {
      await db.execute(
        sql`UPDATE shared_itineraries SET expert_status = ${status}, expert_notes = ${opts.notes}, expert_diff = ${JSON.stringify(opts.diff)}::jsonb, updated_at = NOW() WHERE id = ${id}`
      );
    } else if (opts?.diff !== undefined) {
      await db.execute(
        sql`UPDATE shared_itineraries SET expert_status = ${status}, expert_diff = ${JSON.stringify(opts.diff)}::jsonb, updated_at = NOW() WHERE id = ${id}`
      );
    } else {
      await db.execute(
        sql`UPDATE shared_itineraries SET expert_status = ${status}, updated_at = NOW() WHERE id = ${id}`
      );
    }
  }

  async saveExpertUpdatedItinerary(data: any): Promise<void> {
    await db.insert(expertUpdatedItineraries).values(data);
  }

  // === Trip analytics ===
  async upsertTripAnalytics(data: any): Promise<void> {
    const { tripId, ...rest } = data;
    await db.insert(tripAnalyticsEnhanced).values({ tripId, ...rest })
      .onConflictDoUpdate({
        target: [tripAnalyticsEnhanced.tripId],
        set: {
          partyComposition: rest.partyComposition,
          hasChildren: rest.hasChildren,
          lengthOfStay: rest.lengthOfStay,
          season: rest.season,
          priceSegment: rest.priceSegment,
          primaryActivity: rest.primaryActivity,
        },
      });
  }

  // === Itinerary item lookup ===
  async getItineraryItemByIdAndTrip(itemId: string, tripId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryItems)
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
      .limit(1);
    return row ?? null;
  }

  // === Expert advisor assignment ===
  async getTripExpertAdvisoryAssignment(tripId: string, expertId: string): Promise<any | null> {
    const [row] = await db.select().from(tripExpertAdvisors)
      .where(and(eq(tripExpertAdvisors.tripId, tripId), eq(tripExpertAdvisors.localExpertId, expertId)))
      .limit(1);
    return row ?? null;
  }

  // === Optimization gate ===
  async getRecentOptimizationRun(userId: string, cutoffDate: Date): Promise<{ id: string } | null> {
    const [row] = await db.select({ id: itineraryComparisons.id }).from(itineraryComparisons)
      .where(and(eq(itineraryComparisons.userId, userId), sqlOp`${itineraryComparisons.optimizedAt} >= ${cutoffDate.toISOString()}`))
      .limit(1);
    return row ?? null;
  }

  async getComparisonByOptimizationPaymentId(paymentId: string): Promise<{ id: string } | null> {
    const [row] = await db.select({ id: itineraryComparisons.id }).from(itineraryComparisons)
      .where(eq(itineraryComparisons.optimizationPaymentId, paymentId))
      .limit(1);
    return row ?? null;
  }

  /**
   * Stale-generating sweep (server-restart orphan): flips `itineraryComparisons` rows stuck at
   * status='generating' — because the in-memory background AI job that owned them died with a
   * server restart/crash — to status='failed'. §15 atomic conditional UPDATE: the WHERE clause
   * (status='generating' AND updatedAt < staleBefore) is itself the concurrency guard, so a
   * concurrent sweep tick or a still-alive job matches nothing extra; a second pass over the same
   * row is a no-op. The shared generation-outcome writer additionally checks the attempt
   * timestamp and commits its failure notice with the status. Late workers cannot overwrite
   * that terminal outcome; older workers cannot mutate a newer attempt.
   */
  async sweepStaleGeneratingComparisons(staleBefore: Date): Promise<Array<{ id: string; userId: string }>> {
    const { sweepTimedOutGenerations } = await import("./services/itinerary-generation-outcome.service");
    return sweepTimedOutGenerations(staleBefore);
  }

  async getExperienceTypeSlugByExperienceId(experienceId: string): Promise<string | null> {
    const [row] = await db.select({ slug: experienceTypes.slug })
      .from(userExperiences)
      .innerJoin(experienceTypes, eq(userExperiences.experienceTypeId, experienceTypes.id))
      .where(eq(userExperiences.id, experienceId))
      .limit(1);
    return row?.slug ?? null;
  }

  async getCartItemsWithServices(userId: string): Promise<Array<{ cartItem: any; service: any | null }>> {
    const rows = await db.select({ cartItem: cartItems, service: providerServices })
      .from(cartItems)
      .leftJoin(providerServices, eq(cartItems.serviceId, providerServices.id))
      .where(eq(cartItems.userId, userId));
    return rows.map(r => ({
      ...r,
      service: r.service ? DatabaseStorage.normalizeServiceImage(r.service) : null,
    }));
  }

  async getActiveProviderServices(limit = 100): Promise<any[]> {
    // F2 public read-gate: these listings are offered to users (trip-builder / discover feed) — approved only.
    const rows = await db.select().from(providerServices)
      .where(and(eq(providerServices.status, "active"), eq(providerServices.approvalStatus, "approved")))
      .limit(limit);
    return rows.map(DatabaseStorage.normalizeServiceImage);
  }

  async getComparisonsByUserId(userId: string): Promise<any[]> {
    return await db.select().from(itineraryComparisons)
      .where(eq(itineraryComparisons.userId, userId))
      .orderBy(itineraryComparisons.createdAt);
  }

  // === Share info ===
  async getComparisonsByTripAndUser(tripId: string, userId: string): Promise<Array<{ id: string; selectedVariantId: string | null }>> {
    return await db.select({ id: itineraryComparisons.id, selectedVariantId: itineraryComparisons.selectedVariantId })
      .from(itineraryComparisons)
      .where(and(eq(itineraryComparisons.tripId, tripId), eq(itineraryComparisons.userId, userId)));
  }

  async getVariantsByComparisonIds(comparisonIds: string[]): Promise<Array<{ id: string; comparisonId: string }>> {
    if (!comparisonIds.length) return [];
    return await db.select({ id: itineraryVariants.id, comparisonId: itineraryVariants.comparisonId })
      .from(itineraryVariants)
      .where(inArray(itineraryVariants.comparisonId, comparisonIds));
  }

  async getSharedItinerariesByVariantIds(variantIds: string[], sharedByUserId: string): Promise<any[]> {
    if (!variantIds.length) return [];
    return await db.select().from(sharedItineraries)
      .where(and(inArray(sharedItineraries.variantId, variantIds), eq(sharedItineraries.sharedByUserId, sharedByUserId)))
      .orderBy(sharedItineraries.createdAt);
  }

  // === Public share view ===
  async incrementSharedItineraryViewCount(id: string, currentViewCount: number): Promise<void> {
    await db.update(sharedItineraries)
      .set({ viewCount: (currentViewCount || 0) + 1, lastViewedAt: new Date() })
      .where(eq(sharedItineraries.id, id));
  }

  async getUserPublicProfile(userId: string): Promise<{ id: string; firstName: string | null; lastName: string | null; profileImageUrl: string | null } | null> {
    const [row] = await db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName, profileImageUrl: users.profileImageUrl })
      .from(users)
      .where(eq(users.id, userId));
    return row ?? null;
  }

  // === Transport ===
  async getSelectedVariantByTrip(tripId: string): Promise<{ selectedVariantId: string } | null> {
    const [row] = await db.select({ selectedVariantId: itineraryComparisons.selectedVariantId })
      .from(itineraryComparisons)
      .where(and(eq(itineraryComparisons.tripId, tripId), sqlOp`${itineraryComparisons.selectedVariantId} IS NOT NULL`))
      .orderBy(desc(itineraryComparisons.createdAt))
      .limit(1);
    return row?.selectedVariantId ? { selectedVariantId: row.selectedVariantId } : null;
  }

  async getTransportLegById(legId: string): Promise<any | null> {
    const [row] = await db.select().from(transportLegs).where(eq(transportLegs.id, legId));
    return row ?? null;
  }

  async getVariantWithComparisonOwner(variantId: string): Promise<{ comparisonId: string; userId: string } | null> {
    const [row] = await db.select({ comparisonId: itineraryVariants.comparisonId, userId: itineraryComparisons.userId })
      .from(itineraryVariants)
      .innerJoin(itineraryComparisons, eq(itineraryComparisons.id, itineraryVariants.comparisonId))
      .where(eq(itineraryVariants.id, variantId))
      .limit(1);
    return row ?? null;
  }

  async getSharedItineraryByTokenAndVariant(shareToken: string, variantId: string): Promise<any | null> {
    const [row] = await db.select()
      .from(sharedItineraries)
      .where(and(eq(sharedItineraries.shareToken, shareToken), eq(sharedItineraries.variantId, variantId)));
    return row ?? null;
  }

  async updateTransportLegMode(legId: string, data: { userSelectedMode: string; estimatedDurationMinutes: number; estimatedCostUsd: any; energyCost: number; distanceMeters?: number; distanceDisplay?: string; alternativeModes?: any[] }): Promise<void> {
    await db.update(transportLegs)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(transportLegs.id, legId));
  }

  async getUserTransportLegsWithJoin(userId: string): Promise<any[]> {
    return await db.select({
      id: transportLegs.id,
      variantId: transportLegs.variantId,
      legOrder: transportLegs.legOrder,
      fromName: transportLegs.fromName,
      toName: transportLegs.toName,
      userSelectedMode: transportLegs.userSelectedMode,
      recommendedMode: transportLegs.recommendedMode,
    })
      .from(transportLegs)
      .innerJoin(itineraryVariants, eq(itineraryVariants.id, transportLegs.variantId))
      .innerJoin(itineraryComparisons, eq(itineraryComparisons.id, itineraryVariants.comparisonId))
      .where(eq(itineraryComparisons.userId, userId));
  }

  async getTransportLegByDayOrder(variantId: string, dayNumber: number, legOrder: number): Promise<any | null> {
    const [row] = await db.select().from(transportLegs)
      .where(and(eq(transportLegs.variantId, variantId), eq(transportLegs.dayNumber, dayNumber), eq(transportLegs.legOrder, legOrder)));
    return row ?? null;
  }

  // === Optimizer scores ===
  async getLatestComparisonByTripId(tripId: string): Promise<{ id: string } | null> {
    const [row] = await db.select({ id: itineraryComparisons.id }).from(itineraryComparisons)
      .where(eq(itineraryComparisons.tripId, tripId))
      .orderBy(desc(itineraryComparisons.createdAt))
      .limit(1);
    return row ?? null;
  }

  async getLatestVariantByComparisonId(comparisonId: string): Promise<{ id: string } | null> {
    const [row] = await db.select({ id: itineraryVariants.id }).from(itineraryVariants)
      .where(and(eq(itineraryVariants.comparisonId, comparisonId), variantIsShownSql()))
      .orderBy(desc(itineraryVariants.createdAt))
      .limit(1);
    return row ?? null;
  }

  async getVariantMetricsByKeys(variantId: string, keys: string[]): Promise<any[]> {
    if (!keys.length) return [];
    return await db.select().from(itineraryVariantMetrics)
      .where(and(eq(itineraryVariantMetrics.variantId, variantId), inArray(itineraryVariantMetrics.metricKey, keys)));
  }

  async getFirstVariantByComparisonId(comparisonId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryVariants)
      .where(eq(itineraryVariants.comparisonId, comparisonId))
      .orderBy(asc(itineraryVariants.sortOrder))
      .limit(1);
    return row ?? null;
  }

  async getOrderedVariantItemsByVariantId(variantId: string): Promise<any[]> {
    return await db.select().from(itineraryVariantItems)
      .where(eq(itineraryVariantItems.variantId, variantId))
      .orderBy(asc(itineraryVariantItems.dayNumber), asc(itineraryVariantItems.sortOrder));
  }

  async getVariantItemById(id: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryVariantItems)
      .where(eq(itineraryVariantItems.id, id)).limit(1);
    return row ?? null;
  }

  async getOrderedTransportLegsByVariantId(variantId: string): Promise<any[]> {
    return await db.select().from(transportLegs)
      .where(eq(transportLegs.variantId, variantId))
      .orderBy(asc(transportLegs.dayNumber), asc(transportLegs.legOrder));
  }

  async getVariantMetricFirstByVariantId(variantId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryVariantMetrics)
      .where(eq(itineraryVariantMetrics.variantId, variantId))
      .limit(1);
    return row ?? null;
  }

  async getVariantMetricsAllByVariantId(variantId: string): Promise<any[]> {
    return await db.select().from(itineraryVariantMetrics)
      .where(eq(itineraryVariantMetrics.variantId, variantId));
  }

  async getFullComparisonByTripId(tripId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryComparisons)
      .where(eq(itineraryComparisons.tripId, tripId))
      .orderBy(desc(itineraryComparisons.createdAt))
      .limit(1);
    return row ?? null;
  }

  async getBookingOptionsByVariantId(variantId: string): Promise<any[]> {
    const rows = await db.select().from(transportBookingOptions)
      .where(eq(transportBookingOptions.variantId, variantId));
    return rows.map(scrubStoredTransportOption); // AF-1: no stored row leaves with the API token
  }

  async getTransportBookingOptionById(optionId: string): Promise<any | null> {
    const [row] = await db.select().from(transportBookingOptions)
      .where(eq(transportBookingOptions.id, optionId))
      .limit(1);
    return row ? scrubStoredTransportOption(row) : null; // AF-1
  }

  async createAffiliateClick(data: any): Promise<void> {
    await db.insert(affiliateClicks).values(data);
  }

  async getBookingOptionsByLegId(legId: string): Promise<any[]> {
    const rows = await db.select().from(transportBookingOptions)
      .where(eq(transportBookingOptions.transportLegId, legId))
      .orderBy(asc(transportBookingOptions.sortOrder));
    return rows.map(scrubStoredTransportOption); // AF-1
  }

  async getTopAiVariantByComparison(comparisonId: string): Promise<any | null> {
    const [row] = await db.select().from(itineraryVariants)
      .where(and(eq(itineraryVariants.comparisonId, comparisonId), eq(itineraryVariants.source, "ai_optimized"), variantIsShownSql()))
      .orderBy(desc(itineraryVariants.optimizationScore))
      .limit(1);
    return row ?? null;
  }

  async deleteItineraryItemsByTrip(tripId: string): Promise<void> {
    // item-removed:dead — no live caller (grep-verified Aug 17 2026); kept for its total-wipe
    // semantics should a future caller need it. If it is ever wired to a live removal path, it
    // must move to the `deleteItineraryItem` transactional+`item_removed` shape (R15).
    // rebuild-guard-exempt: dead — no live caller; a future caller wiring this to a rebuild path must
    // re-classify (AND itineraryItemRebuildDeletable() or a fresh exemption), not inherit this one.
    await db.delete(itineraryItems).where(eq(itineraryItems.tripId, tripId));
  }

  // Lane 5a Defect 2: the routing-status-aware sibling of the method above. `apply-to-trip`
  // replaces the plan, but a `with_expert` / `ready_for_checkout` / `purchased` item is NOT the
  // optimizer's to replace — a `purchased` row carries `booking_id` (migration 159), so wiping it
  // severs a real booking from its plan item. Only `in_planning` rows are replaceable.
  // D3 (LD 42, Sep 5 2026): and only in_planning rows that are NOT expert work — a row carrying
  // `expert_note` or `origin='expert'` is paid human work, spared by the ONE expert-work clause
  // (`itineraryItemNotMachineProtected` — expert work and, since R-ah, a lock), never a second predicate.
  // DELIBERATELY a NEW method: `deleteItineraryItemsByTrip` keeps its total-wipe semantics for its
  // own (currently zero other) callers — this does not change any existing behaviour.
  async deleteInPlanningItineraryItemsByTrip(tripId: string): Promise<{ deleted: number; preserved: number }> {
    // The routing-aware apply-to-trip replace (in_planning rows the optimizer is about to
    // re-insert). Its live sibling (plancard.routes.ts apply) already logs a trip-scoped
    // `variant_applied` event; this is a plan rebuild, not a removal, so no per-row
    // `item_removed` (§13, R15). D3 (LD 42): the D3 expert-work clause is ANDed into the WHERE.
    // rebuild-guard-exempt: in_planning-only AND not-expert-work — routed/booked rows preserved by construction (D-1), expert work by the D3 clause.
    // item-removed:replace — in_planning non-expert rows replaced by the incoming variant set.
    const deleted = await db
      .delete(itineraryItems)
      .where(and(
        eq(itineraryItems.tripId, tripId),
        eq(itineraryItems.routingStatus, "in_planning"),
        itineraryItemNotMachineProtected(),
      ))
      .returning({ id: itineraryItems.id });
    // Everything still on the trip after the delete is, by construction, a routed row we preserved.
    const [remaining] = await db
      .select({ n: count() })
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId));
    return { deleted: deleted.length, preserved: Number(remaining?.n ?? 0) };
  }


  async updateComparisonOptimizedAt(comparisonId: string, variantId: string): Promise<void> {
    await db.update(itineraryComparisons)
      .set({ optimizedAt: new Date(), selectedVariantId: variantId } as any)
      .where(eq(itineraryComparisons.id, comparisonId));
  }

  async getItineraryComparisonByTripId(tripId: string): Promise<any | null> {
    // Step 5 (ruling 5): the NEWEST comparison — a plan re-run keeps its older comparisons stored,
    // and an unordered read picked one of them arbitrarily.
    const [row] = await db.select().from(itineraryComparisons)
      .where(eq(itineraryComparisons.tripId, tripId))
      .orderBy(desc(itineraryComparisons.createdAt))
      .limit(1);
    return row ?? null;
  }

  async getBookingOptionsByLegIds(legIds: string[]): Promise<any[]> {
    if (!legIds.length) return [];
    const rows = await db.select().from(transportBookingOptions)
      .where(inArray(transportBookingOptions.transportLegId, legIds));
    return rows.map(scrubStoredTransportOption); // AF-1
  }

  // Plancard row-level vendor phone (§5 of the mobile-lens audit): bulk fetch just the
  // phone column for the vendor contracts an itinerary day's items reference, keyed by id.
  async getVendorContractsByIds(ids: string[]): Promise<Array<{ id: string; vendorPhone: string | null }>> {
    if (!ids.length) return [];
    return await db.select({ id: vendorContracts.id, vendorPhone: vendorContracts.vendorPhone })
      .from(vendorContracts)
      .where(inArray(vendorContracts.id, ids));
  }

  async updateItineraryItemCoordinates(id: string, lat: string, lng: string): Promise<void> {
    // GC-1: this is the Google Geocoding backfill's one writer (`resolveMissingItemCoordinates`).
    await db.update(itineraryItems)
      .set({ latitude: lat, longitude: lng, coordSource: "geocode_google" })
      .where(eq(itineraryItems.id, id));
  }

  async updateTransportLegUserSelectedMode(legId: string, mode: string): Promise<void> {
    await db.update(transportLegs)
      .set({ userSelectedMode: mode })
      .where(eq(transportLegs.id, legId));
  }

  // ─── Guest Invite System ──────────────────────────────────────────────────

  async getInviteByToken(token: string): Promise<{
    invite: EventInvite;
    experience: any;
    landingSource: { hostFirstName: string | null; tripMarketSlug: string | null; tripTimezone: string | null };
  } | null> {
    // experienceTypeName join (Guest-invite A2): the parent experience's type name
    // (e.g. "Wedding") rides along so the guest surface can stamp TripContext's
    // Event-class vocabulary. Guest-safe — exposure is still gated by
    // redactExperienceForGuest in guest-invites.ts.
    // Row 277 (ledger `2026-10-28-guest-landing-fields`): the organizer's FIRST NAME only, and the
    // trip's market key and zone, for the guest landing (buildGuestLanding). Nothing else is
    // selected from users or trips: no email, phone, last name, destination or budget.
    const [row] = await db.select({
      invite: eventInvites,
      experience: userExperiences,
      experienceTypeName: experienceTypes.name,
      hostFirstName: users.firstName,
      tripMarketSlug: trips.marketSlug,
      tripTimezone: trips.timezone,
    })
      .from(eventInvites)
      .leftJoin(userExperiences, eq(eventInvites.experienceId, userExperiences.id))
      .leftJoin(experienceTypes, eq(userExperiences.experienceTypeId, experienceTypes.id))
      .leftJoin(users, eq(eventInvites.organizerId, users.id))
      .leftJoin(trips, eq(userExperiences.tripId, trips.id))
      .where(eq(eventInvites.uniqueToken, token))
      .limit(1);
    if (!row) return null;
    return {
      invite: row.invite,
      experience: row.experience
        ? { ...row.experience, experienceTypeName: row.experienceTypeName }
        : row.experience,
      landingSource: {
        hostFirstName: row.hostFirstName ?? null,
        tripMarketSlug: row.tripMarketSlug ?? null,
        tripTimezone: row.tripTimezone ?? null,
      },
    };
  }

  async getInviteById(inviteId: string): Promise<EventInvite | null> {
    const [row] = await db.select().from(eventInvites).where(eq(eventInvites.id, inviteId)).limit(1);
    return row ?? null;
  }

  async getInvitesByExperience(experienceId: string): Promise<EventInvite[]> {
    return db.select().from(eventInvites)
      .where(eq(eventInvites.experienceId, experienceId))
      .orderBy(desc(eventInvites.createdAt));
  }

  async inviteTokenExists(token: string): Promise<boolean> {
    const [row] = await db.select({ id: eventInvites.id })
      .from(eventInvites).where(eq(eventInvites.uniqueToken, token)).limit(1);
    return !!row;
  }

  async createEventInvite(values: {
    experienceId: string;
    organizerId: string;
    guestEmail: string;
    guestName: string;
    guestPhone?: string;
    uniqueToken: string;
    // NO `inviteSentAt` (ledger 2026-09-04-invite-mailer). Creating a link is not sending it —
    // the column is written in exactly one place, `claimInviteSend`, and nowhere else.
  }): Promise<EventInvite> {
    const [row] = await db.insert(eventInvites).values(values).returning();
    return row;
  }

  async deleteEventInvite(inviteId: string): Promise<void> {
    await db.delete(eventInvites).where(eq(eventInvites.id, inviteId));
  }

  // ── Invite sending (ledger 2026-09-04-invite-mailer) ────────────────────────────────────────
  //
  // The four methods below are the DB half of the guest-invite send rail. The decision half —
  // who may send, whether the occasion is sendable, what the message says — lives in
  // server/services/guest-invite-send.service.ts; nothing here decides anything.

  /**
   * The single row the send rail needs about a plan's event, joined to its occasion type so the
   * `default_visibility` switch (migration 276) can be read SERVER-SIDE. The client already hides
   * the whole guest surface for a hidden occasion; this is the layer that makes that a rule rather
   * than a rendering choice.
   *
   * Returns null when the experience does not exist. `defaultVisibility` is null when the occasion
   * row has never been given a value — NOT SET, which the caller resolves explicitly.
   */
  async getExperienceSendContext(experienceId: string): Promise<{
    id: string;
    ownerId: string | null;
    title: string | null;
    location: string | null;
    eventDate: string | null;
    rsvpBy: string | null;
    tripTimezone: string | null;
    defaultVisibility: string | null;
  } | null> {
    const [row] = await db
      .select({
        id: userExperiences.id,
        ownerId: userExperiences.userId,
        title: userExperiences.title,
        location: userExperiences.location,
        eventDate: userExperiences.eventDate,
        rsvpBy: userExperiences.rsvpBy,
        tripTimezone: trips.timezone,
        defaultVisibility: experienceTypes.defaultVisibility,
      })
      .from(userExperiences)
      .leftJoin(experienceTypes, eq(userExperiences.experienceTypeId, experienceTypes.id))
      .leftJoin(trips, eq(userExperiences.tripId, trips.id))
      .where(eq(userExperiences.id, experienceId))
      .limit(1);
    return row ?? null;
  }

  /**
   * ATOMICALLY CLAIM one invite for sending (§15: the state transition IS the guard, never a
   * check-then-update). The UPDATE matches only when
   *
   *   · the row belongs to this experience AND to this organizer — the acting user comes from the
   *     session and is carried into the predicate, so a non-owner matches zero rows at the DB even
   *     if every layer above it were bypassed (§14); and
   *   · `invite_sent_at` is NULL (never sent) or older than `notSentSince` — the debounce window.
   *
   * A double click therefore claims ONCE: the second request's UPDATE matches no row and the
   * caller enqueues nothing. A deliberate re-send after the window is allowed and re-stamps.
   *
   * Returns the claimed row plus the `invite_sent_at` it REPLACED, so a caller that fails to reach
   * the outbox can put the old value back (see releaseInviteSendClaim). Null = not claimed.
   */
  async claimInviteSend(params: {
    inviteId: string;
    experienceId: string;
    organizerId: string;
    notSentSince: Date;
    claimedAt: Date;
  }): Promise<{ invite: EventInvite; previousSentAt: Date | null } | null> {
    return await db.transaction(async (tx) => {
      // SELECT ... FOR UPDATE takes the row lock FIRST, so a concurrent claimer blocks here and
      // only proceeds once this transaction has committed its new invite_sent_at — at which point
      // its own predicate below fails. The read is therefore not a check-then-update: the lock,
      // not the read, is what makes the pair atomic, and the UPDATE still carries the full
      // predicate so a caller that reaches it by any other path is still refused.
      const locked = await tx.execute(sql`
        SELECT invite_sent_at
        FROM   event_invites
        WHERE  id            = ${params.inviteId}
          AND  experience_id = ${params.experienceId}
          AND  organizer_id  = ${params.organizerId}
        FOR UPDATE
      `);
      const lockedRow = (locked.rows ?? [])[0] as { invite_sent_at: string | Date | null } | undefined;
      if (!lockedRow) return null; // no such row for this experience/organizer pair

      const raw = lockedRow.invite_sent_at;
      const previousSentAt = raw == null ? null : raw instanceof Date ? raw : new Date(raw);

      const updated = await tx.execute(sql`
        UPDATE event_invites
        SET    invite_sent_at = ${params.claimedAt},
               updated_at     = NOW()
        WHERE  id            = ${params.inviteId}
          AND  experience_id = ${params.experienceId}
          AND  organizer_id  = ${params.organizerId}
          AND  (invite_sent_at IS NULL OR invite_sent_at < ${params.notSentSince})
        RETURNING id
      `);
      if ((updated.rows ?? []).length === 0) return null;

      const [invite] = await tx.select().from(eventInvites).where(eq(eventInvites.id, params.inviteId)).limit(1);
      return invite ? { invite, previousSentAt } : null;
    });
  }

  /**
   * Put `invite_sent_at` back when the enqueue did NOT happen — conditional on the row still
   * carrying the exact timestamp this claim wrote, so a concurrent later send is never rolled
   * back over. `inviteSentAt` must be truthful: a stamp with no outbox row behind it is a claim
   * the platform cannot support (§13).
   */
  async releaseInviteSendClaim(inviteId: string, claimedAt: Date, previousSentAt: Date | null): Promise<void> {
    await db.execute(sql`
      UPDATE event_invites
      SET    invite_sent_at = ${previousSentAt},
             updated_at     = NOW()
      WHERE  id             = ${inviteId}
        AND  invite_sent_at = ${claimedAt}
    `);
  }

  /**
   * Append ONE `invite_send_log` row per enqueue attempt. This table is the record of what the
   * host actually sent; it had no reader and no writer before this lane.
   *
   * `status` records what the OUTBOX did — 'sent' means accepted for delivery, 'failed' means no
   * durable row was written. It never means delivered, opened or clicked: the schema's
   * `opened_at`/`clicked_at` columns stay NULL because nothing in this codebase observes those
   * events, and writing a guess into them would be inventing delivery status (§13).
   */
  async recordInviteSendLog(values: {
    inviteId: string;
    method: string;
    recipientAddress: string;
    status: string;
    errorMessage?: string | null;
    outboxId?: number | null;
  }): Promise<InviteSendLog> {
    // One log row per invite. The first enqueue inserts; a re-click updates that
    // row (recipient, attempt status, pointer) instead of appending another.
    return await db.transaction(async (tx) => {
      const found = await tx.execute(sql`
        SELECT id
        FROM invite_send_log
        WHERE invite_id = ${values.inviteId}
        ORDER BY sent_at DESC NULLS LAST, id DESC
        LIMIT 1
        FOR UPDATE
      `);
      const existingId = (found.rows?.[0] as { id?: string } | undefined)?.id;
      if (!existingId) {
        const [row] = await tx.insert(inviteSendLog).values({
          inviteId: values.inviteId,
          method: values.method,
          recipientAddress: values.recipientAddress,
          status: values.status,
          errorMessage: values.errorMessage ?? null,
          outboxId: values.outboxId ?? null,
        }).returning();
        return row;
      }
      const patch: {
        method: string;
        recipientAddress: string;
        status: string;
        errorMessage: string | null;
        sentAt: Date;
        outboxId?: number;
      } = {
        method: values.method,
        recipientAddress: values.recipientAddress,
        status: values.status,
        errorMessage: values.errorMessage ?? null,
        sentAt: new Date(),
      };
      if (values.outboxId != null) patch.outboxId = values.outboxId;
      const [row] = await tx.update(inviteSendLog).set(patch).where(eq(inviteSendLog.id, existingId)).returning();
      return row;
    });
  }

  /** The send history for every invite on one event, newest first — the host-facing read. */
  async getSendLogByExperience(experienceId: string): Promise<InviteSendLog[]> {
    return db
      .select({
        id: inviteSendLog.id,
        inviteId: inviteSendLog.inviteId,
        method: inviteSendLog.method,
        recipientAddress: inviteSendLog.recipientAddress,
        status: inviteSendLog.status,
        errorMessage: inviteSendLog.errorMessage,
        sentAt: inviteSendLog.sentAt,
        openedAt: inviteSendLog.openedAt,
        clickedAt: inviteSendLog.clickedAt,
        outboxId: inviteSendLog.outboxId,
      })
      .from(inviteSendLog)
      .innerJoin(eventInvites, eq(inviteSendLog.inviteId, eventInvites.id))
      .where(eq(eventInvites.experienceId, experienceId))
      .orderBy(desc(inviteSendLog.sentAt));
  }

  /** One template, self-scoped: a template is only readable by the user who authored it (§14). */
  async getInviteTemplateForUser(templateId: string, userId: string): Promise<InviteTemplate | null> {
    const [row] = await db.select().from(inviteTemplates)
      .where(and(eq(inviteTemplates.id, templateId), eq(inviteTemplates.userId, userId)))
      .limit(1);
    return row ?? null;
  }

  // Row 277: called by the POST /api/invites/:token/view beacon (the GET no longer writes). The
  // first-view timestamp is kept by COALESCE in the statement; returns whether a row was updated.
  async trackInviteView(token: string): Promise<boolean> {
    const rows = await db.update(eventInvites)
      .set({
        inviteViewedAt: sql`COALESCE(${eventInvites.inviteViewedAt}, now())`,
        lastViewedAt: new Date(),
        viewCount: sql`COALESCE(${eventInvites.viewCount}, 0) + 1`,
      })
      .where(eq(eventInvites.uniqueToken, token))
      .returning({ id: eventInvites.id });
    return rows.length > 0;
  }

  async updateInviteOrigin(token: string, values: {
    originCity: string;
    originState?: string;
    originCountry?: string;
    originLatitude?: string;
    originLongitude?: string;
  }): Promise<EventInvite | null> {
    const [row] = await db.update(eventInvites).set(values)
      .where(eq(eventInvites.uniqueToken, token)).returning();
    return row ?? null;
  }

  async updateInviteRsvp(token: string, values: {
    rsvpStatus: string;
    rsvpDate: Date;
    numberOfGuests: number;
    dietaryRestrictions: string[];
    /** Present only for "accepted"; absent leaves the column as it is (ledger `2026-10-29-rsvp-accommodation-by-answer`). */
    accommodationPreference?: string;
    transportationNeeded: boolean;
    specialRequests?: string;
    message?: string;
  }): Promise<EventInvite | null> {
    const [row] = await db.update(eventInvites).set(values)
      .where(eq(eventInvites.uniqueToken, token)).returning();
    return row ?? null;
  }

  /**
   * Row 280a — the one writer of `event_invites.plan_trip_id` and `plan_user_id`.
   *
   * A signed-in guest's "plan around the event". The invite row is locked, then the trip, the
   * one anchor item and the binding commit together. `storage.createTrip` cannot join that lock
   * (it writes on the pool connection), so this mint calls the same `resolveMarketSlug` /
   * `resolveTripTimezone` createTrip uses and writes the owner collaborator the same way. It does
   * not drain the pre-trip pen and does not register content: the plan's contents are the anchor
   * only. No Google lookup and no minute arithmetic.
   *
   * The anchor is a confirmed itinerary item. When the event has a start time, that wall-clock
   * string is copied unchanged and `isFlexible` is false. When it has none, the item is confirmed
   * and unscheduled. `userExperienceId` names the event the guest was invited to, which lives on
   * the host's plan: 280b reads `rsvp_by` through that reference. The generic item rails still
   * refuse a client-supplied cross-trip link.
   */
  async createGuestPlanFromInvite(params: { token: string; userId: string }): Promise<GuestPlanFromInviteResult> {
    try {
      return await db.transaction((tx) => this.insertGuestPlanFromInvite(tx, params));
    } catch (err) {
      if (!(err instanceof InvitePlanBindLost)) throw err;
      return this.existingGuestPlan(params.token, params.userId);
    }
  }

  private async existingGuestPlan(token: string, userId: string): Promise<GuestPlanFromInviteResult> {
    const [invite] = await db.select({
      planTripId: eventInvites.planTripId,
      planUserId: eventInvites.planUserId,
    }).from(eventInvites).where(eq(eventInvites.uniqueToken, token)).limit(1);
    if (!invite?.planTripId) return { ok: false, status: 409, reason: "invite_plan_other_user" };
    const [trip] = await db.select({ userId: trips.userId }).from(trips).where(eq(trips.id, invite.planTripId)).limit(1);
    if (invite.planUserId === userId && trip?.userId === userId) {
      return { ok: true, created: false, tripId: invite.planTripId };
    }
    return { ok: false, status: 409, reason: "invite_plan_other_user" };
  }

  private async insertGuestPlanFromInvite(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    params: { token: string; userId: string },
  ): Promise<GuestPlanFromInviteResult> {
    const locked = await tx.execute(sql`
      SELECT
        i.id,
        i.rsvp_status,
        i.plan_trip_id,
        i.plan_user_id,
        i.experience_id,
        e.title AS event_title,
        e.event_date,
        e.start_time,
        e.location,
        e.host_note,
        e.venue_address,
        e.rsvp_by,
        u.first_name AS host_first_name,
        t.market_slug AS trip_market_slug,
        t.timezone AS trip_timezone
      FROM event_invites i
      LEFT JOIN user_experiences e ON e.id = i.experience_id
      LEFT JOIN users u ON u.id = i.organizer_id
      LEFT JOIN trips t ON t.id = e.trip_id
      WHERE i.unique_token = ${params.token}
      FOR UPDATE OF i
    `);
    const row = (locked.rows ?? [])[0] as {
      id: string;
      rsvp_status: string | null;
      plan_trip_id: string | null;
      plan_user_id: string | null;
      experience_id: string | null;
      event_title: string | null;
      event_date: string | null;
      start_time: string | null;
      location: string | null;
      host_note: string | null;
      venue_address: string | null;
      rsvp_by: string | null;
      host_first_name: string | null;
      trip_market_slug: string | null;
      trip_timezone: string | null;
    } | undefined;
    if (!row) return { ok: false, status: 404, reason: "invite_not_found" };

    if (row.plan_trip_id) {
      const [bound] = await tx.select({ userId: trips.userId }).from(trips).where(eq(trips.id, row.plan_trip_id)).limit(1);
      if (row.plan_user_id === params.userId && bound?.userId === params.userId) {
        return { ok: true, created: false, tripId: row.plan_trip_id };
      }
      return { ok: false, status: 409, reason: "invite_plan_other_user" };
    }

    // Architect ruling 4: the button is for an accepted guest. Anything else is a named 403.
    if (row.rsvp_status !== "accepted") {
      return { ok: false, status: 403, reason: "invite_not_accepted" };
    }

    const marketSlugOnEvent = typeof row.trip_market_slug === "string" ? row.trip_market_slug : null;
    const market = OPERATING_MARKETS.find((m) => m.marketKey === marketSlugOnEvent);
    if (!market) return { ok: false, status: 409, reason: "event_market_unresolved" };

    const eventDate = calendarDay(row.event_date);
    if (!eventDate) return { ok: false, status: 409, reason: "event_date_missing" };

    // Destination is the market's city name, so the same resolvers createTrip uses stamp the
    // same market and zone. A city name that does not round-trip to the event's market is refused.
    const destination = market.cityName;
    const marketSlug = resolveMarketSlug(destination);
    const timezone = resolveTripTimezone(destination);
    if (marketSlug !== marketSlugOnEvent || !timezone) {
      return { ok: false, status: 409, reason: "event_market_unresolved" };
    }

    const landing = buildGuestLanding({
      title: row.event_title,
      eventDate,
      startTime: row.start_time,
      location: row.location,
      hostNote: row.host_note,
      rsvpBy: calendarDay(row.rsvp_by),
      venueAddress: row.venue_address,
      hostFirstName: row.host_first_name,
      marketSlug,
      tripTimezone: timezone,
      rsvpStatus: row.rsvp_status,
    });
    const title = landing.title ?? "My Trip";
    const trackingNumber = await this.generateTrackingNumber("TRV");
    const [created] = await tx.insert(trips).values({
      userId: params.userId,
      trackingNumber,
      title,
      destination,
      startDate: eventDate,
      endDate: eventDate,
      marketSlug,
      timezone,
      // The window is the event's date, pre-loaded because the columns are NOT NULL. The guest
      // did not pick it on a date control, so the mint makes no "dates chosen" claim.
      datesConfirmedAt: null,
    }).returning({ id: trips.id });

    await tx.insert(tripCollaborators).values({
      tripId: created.id,
      userId: params.userId,
      role: "owner",
    }).onConflictDoNothing();

    await tx.insert(itineraryItems).values({
      tripId: created.id,
      title,
      itemType: "activity",
      status: "confirmed",
      dayNumber: 1,
      scheduledDate: eventDate,
      // Fixed wall-clock when the event has one. Absent means unscheduled: no end, no duration.
      startTime: landing.startTime ?? null,
      endTime: null,
      durationMinutes: null,
      isFlexible: false,
      locationName: landing.venue ?? null,
      locationAddress: landing.venueAddress ?? null,
      userExperienceId: row.experience_id,
      origin: "traveler",
    });

    const bound = await tx.update(eventInvites).set({
      planTripId: created.id,
      planUserId: params.userId,
      updatedAt: new Date(),
    }).where(and(
      eq(eventInvites.id, row.id),
      isNull(eventInvites.planTripId),
    )).returning({ id: eventInvites.id });
    if (bound.length === 0) throw new InvitePlanBindLost();

    return { ok: true, created: true, tripId: created.id };
  }

  async createInviteTemplate(values: {
    userId: string;
    name: string;
    subject?: string;
    messageBody: string;
    eventType?: string;
  }): Promise<InviteTemplate> {
    const [row] = await db.insert(inviteTemplates).values(values).returning();
    return row;
  }

  async getInviteTemplatesByUser(userId: string): Promise<InviteTemplate[]> {
    return db.select().from(inviteTemplates)
      .where(eq(inviteTemplates.userId, userId))
      .orderBy(desc(inviteTemplates.createdAt));
  }

  // Owner is REQUIRED — see the note on `getCustomVenues` above. This is the reader the
  // unauthenticated list route called, and the `conditions.length > 0` ternary below is the exact
  // line that turned an omitted owner into "select every row".
  async getCustomVenuesPage(
    userId: string,
    tripId: string | undefined,
    experienceType: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ venues: CustomVenue[]; total: number }> {
    if (!userId) throw new Error("getCustomVenuesPage requires an owner userId");
    const conditions = [eq(customVenues.userId, userId)];
    if (tripId) conditions.push(eq(customVenues.tripId, tripId));
    if (experienceType) conditions.push(eq(customVenues.experienceType, experienceType));
    const whereClause = and(...conditions);

    const [agg] = await db.select({ total: count() }).from(customVenues).where(whereClause);
    const venues = await db
      .select()
      .from(customVenues)
      .where(whereClause)
      .orderBy(desc(customVenues.createdAt))
      .limit(limit)
      .offset(offset);
    return { venues, total: Number(agg?.total ?? 0) };
  }
}

export const storage = new DatabaseStorage();
