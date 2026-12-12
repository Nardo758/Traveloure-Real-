import { MAX_PARTY_COUNT } from "./plan-vocabulary";
import { pgTable, text, varchar, timestamp, boolean, integer, jsonb, decimal, date, pgEnum, unique, uniqueIndex, index, doublePrecision, uuid, serial, bigserial, bigint, time, primaryKey, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { HANDLE_MAX_LENGTH } from "./handle";
import { relations, sql } from "drizzle-orm";
import { users } from "./models/auth";
import { withoutServerAuthoredBookingDetails } from "./booking-details-admission";
import { PLAN_PROPOSAL_STATUSES } from "./plan-proposals";
import { PRICE_BASIS_VALUES } from "./price-basis";
import { CANCELLATION_POLICY_TYPES, CANCELLATION_TIER_LABELS } from "./cancellation-schedule";
import { OPTIONAL_PHONE_ERROR, optionalPhoneError } from "./supply-registration";
import {
  EXPERT_ANSWER_MIN_CHARS,
  EXPERT_ANSWER_TARGET_CHARS,
  countExpertAnswerChars,
  expertAnswerMinimumLine,
  expertAnswerText,
} from "./expert-answer-length";
// LAZY, and deliberately so — the same circularity `shared/models/chat.ts` documents from the
// other side: this file re-exports that one (below), and that one imports `trips` from here.
// Drizzle's `.references()` takes a CALLBACK it evaluates when the relation is built, never at
// module-evaluation time, so both bindings are initialised by the time either is read. The
// `plan_proposals.conversation_id` FK must be declared HERE and not only in migration 299,
// because the publish-time drizzle push drops constraints the schema files do not declare (the
// deploy-push durability rule).
import { conversations } from "./models/chat";

// Re-export auth models. users.apple_sub (migration 424, held) is declared on
// the users table in models/auth.ts and reaches this module through the re-export.
export * from "./models/auth";
export * from "./models/chat";

// === Enums ===
// §13 (CLAUDE.md): DEAD FIELD — trips.status (below) is write-once at creation (born draft/
// planning depending on the create path) and no code path ever advances it to confirmed/
// completed/cancelled. DO NOT READ this column for trip phase/lifecycle — every renderer derives
// phase from startDate/endDate vs now instead (see client/src/pages/my-trips.tsx). DO NOT WRITE
// new transitions into it either — see docs/briefs/L3-trips-status-brief.md (Option B, ratified
// Jul 31, 2026) for the full record and the named future owner (the Phase 4 convert-to-ready-made
// brief) if a real trip lifecycle is ever needed.
export const tripStatusEnum = ["draft", "planning", "confirmed", "completed", "cancelled"] as const;
// `assigned` added by ledger `2026-09-04-golf-occasion-and-housekeeping` (side finding recorded in
// CLAUDE.md Locked Decision 32). It was ALREADY the live fourth state — written by
// `admin-query.service.ts::confirmLeadAssignmentTx` and the `admin.routes.ts` lead-confirm path,
// and gated on by BOTH allow-lists in `server/utils/trip-advisor.ts`
// (`TRIP_ADVISOR_ACCESS_STATUSES` and `TRIP_ADVISOR_WRITE_ACCESS_STATUSES`) — while this
// declaration, the only place the value set is written down, did not mention it. There is NO DB
// CHECK on `trip_expert_advisors.status` (verified against every migration), which is why the
// omission was silent: the column accepted the value and only a reader of this line was misled.
// Adding it changes no behaviour; it makes the declaration true. `rejected` remains declared with
// no writer and is explicitly DENIED by the predicate.
export const expertAdvisorStatusEnum = ["pending", "accepted", "assigned", "rejected"] as const;
export const itineraryStatusEnum = ["pending", "generated", "failed"] as const;
export const platformEnum = ["hotel", "car", "flight"] as const;
export const feedbackStatusEnum = ["pending", "accepted", "rejected"] as const;
export const eventTypeEnum = ["vacation", "wedding", "honeymoon", "proposal", "anniversary", "birthday", "corporate", "adventure", "cultural", "other"] as const;
export const vendorStatusEnum = ["active", "inactive", "pending_approval"] as const;
export const vendorAssignmentStatusEnum = ["pending", "confirmed", "completed", "cancelled"] as const;
export const applicationStatusEnum = ["pending", "approved", "rejected", "deleted"] as const;
export const serviceFormStatusEnum = ["pending", "approved", "rejected"] as const;

// Logistics enums
export const temporalAnchorTypeEnum = [
  "flight_arrival", "flight_departure", "hotel_checkin", "hotel_checkout",
  "pre_booked_tour", "ceremony_time", "rehearsal_time", "proposal_moment",
  "meeting_time", "hair_makeup_start", "reception_start", "photographer_arrival",
  "dinner_reservation", "custom"
] as const;
export const energyTypeEnum = ["physical", "mental", "social", "mixed"] as const;
export const peakTimingEnum = ["morning", "afternoon", "evening", "night", "flexible"] as const;
export const attendanceRequirementEnum = ["all", "subset", "optional"] as const;

// Per-item routing state (migration 159; Trip-Canon Lane 1 W1, docs/briefs/ROUTING_STATE_CONTRACT.md).
// Exclusive per item, mixed per trip. The canonical value set lives HERE, not in a DB CHECK — the
// column is a plain varchar (the pre-109 delivery-method posture) so the publish-time drizzle push
// has no CHECK to enforce against un-remapped rows. Transitions are contract-gated in code.
export const ROUTING_STATUSES = ["in_planning", "with_expert", "ready_for_checkout", "purchased"] as const;
export type RoutingStatus = (typeof ROUTING_STATUSES)[number];

// Plan-approval handshake on trip_expert_advisors (migration 164; QA_PUNCH_LIST W2-A, item 13
// ratified Aug 1 2026). NULL = no decision yet (the honest pre-feature/pre-delivery state). Same
// pre-109 posture as ROUTING_STATUSES above: plain varchar, canonical set lives HERE not in a DB
// CHECK, so the publish-time drizzle push has no CHECK to enforce against un-remapped rows.
export const PLAN_APPROVAL_STATUSES = ["approved", "changes_requested"] as const;
export type PlanApprovalStatus = (typeof PLAN_APPROVAL_STATUSES)[number];

// === Tables ===

export const touristPlacesSearches = pgTable("tourist_places_searches", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  search: text("search").notNull(),
});

export const touristPlaceResults = pgTable("tourist_place_results", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  searchId: varchar("search_id").notNull().references(() => touristPlacesSearches.id, { onDelete: "cascade" }),
  country: varchar("country", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  place: varchar("place", { length: 200 }).notNull(),
  description: text("description").notNull(),
  activities: jsonb("activities").notNull(),
  festivals: jsonb("festivals").notNull(),
  latitude: varchar("latitude", { length: 200 }),
  longitude: varchar("longitude", { length: 200 }),
  category: varchar("category", { length: 200 }).notNull(),
  bestMonths: varchar("best_months", { length: 100 }).notNull(),
  imageUrl: jsonb("image_url").default([]),
});

export const touristPlaceCategory = pgTable("tourist_place_category", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 100 }).unique().notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const trips = pgTable("trips", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  title: varchar("title", { length: 255 }).default("My Trip"),
  eventType: varchar("event_type", { length: 30 }).default("vacation"), // Enum: eventTypeEnum
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  destination: varchar("destination", { length: 255 }).notNull(),
  // §13: DEAD FIELD — write-once at creation, nothing ever advances it past its born draft/
  // planning value. DO NOT READ for trip phase (derive from startDate/endDate vs now instead —
  // see client/src/pages/my-trips.tsx); DO NOT add new writers. See tripStatusEnum above and
  // docs/briefs/L3-trips-status-brief.md (Option B, ratified Jul 31, 2026).
  status: varchar("status", { length: 20 }).default("draft").notNull(), // Enum: tripStatusEnum
  // Partner Demand Data lane 2A.3 / R8 (ledger 2026-08-17-partner-demand-phase0-rulings R8):
  // party-size DE-MASKING. These previously defaulted 1/2/0 at THREE layers (DB, ORM here, and
  // insertTripSchema's zod default), so a trip created without party-size info was indistinguishable
  // from a real party of 2 — the rollup could never tell "unknown" from "two adults" (§13). The
  // ORM defaults are dropped here, the DB defaults by migration 241, and the zod defaults become
  // `.optional()`; an unspecified party size is now honestly NULL. Existing readers already guard
  // (`?? 1` / `|| 1`); the demand rollup treats NULL as "not captured", never as a count.
  numberOfTravelers: integer("number_of_travelers"),
  adults: integer("adults"),
  kids: integer("kids"),
  budget: decimal("budget", { precision: 10, scale: 2 }),
  preferences: jsonb("preferences").default({}),
  // `eventDetails` (jsonb `event_details`) was RETIRED by migration 286 (ledger
  // `2026-09-04-retire-dead-plan-columns`): zero readers and zero writers anywhere in server/,
  // client/ or shared/, and since ruling 29 an event inside a plan is a `user_experiences` row,
  // not a blob on the trip. The declaration is removed in the SAME commit as the DROP — schema
  // and migration must agree, or the deploy push re-adds the column the migration just dropped.
  experienceType: varchar("experience_type", { length: 20 }),
  // momentKey (Landing v2.5, ruling 2026-09-01-moment-key): the FINE occasion identity when a
  // trip is born from a landing Moment CTA (proposal|golf|girls_trip|anniversary|honeymoon|
  // milestone_birthday|family_occasion). experienceType stays the coarse MACHINE key (pricing
  // tiers + PlanCard skins); momentKey never drives fees/templates — it is read by attribution
  // (the moment→trip→purchase funnel joins on it) AND the AI/expert plan prompt ("Occasion:
  // proposal"). Additive nullable, no CHECK (publish-trap posture, migration 270); declared here
  // per the deploy-push durability rule.
  momentKey: varchar("moment_key", { length: 30 }),
  travelers: integer("travelers"),
  specialRequests: text("special_requests"),
  // WRITTEN BY NOTHING (punchlist V-33, ledger `2026-09-15-v32-v33-leads-door-item-read-gate`).
  // No code path under `server/` — neither a drizzle `.set({ expertId … })` nor a raw `expert_id =`
  // — writes this column on `trips`; the only same-named writer is
  // `affiliate_booking_requests.expert_id` (`storage.claimAffiliateBookingRequest`), a different
  // table. A trip's assigned expert lives in `trip_expert_advisors`, whose ONE author is
  // `upsertTripAdvisorRow` (Locked Decision 32's CORRECTION paragraph) and whose §12 access
  // statuses `server/utils/trip-advisor.ts` owns. Two authorization gates used to grant on this
  // column and could therefore never grant at all — the trip GET (a refused read for a legitimately
  // assigned advisor, plus a §13 falsehood in the `[IDOR ATTEMPT]` log) and the generate-itinerary
  // stopgap; both now resolve the expert through `trip_expert_advisors` and neither mentions it.
  // The column is DECLARED and KEPT: dropping it is a schema change nobody has ratified. Do not
  // build a new grant, fallback or display on it without first giving it a writer and ratifying
  // that writer. It now has NO reader under `server/` at all: the last one — the dead fallback in
  // `trip-plan.service.ts::resolveDeliveredBy` — was DELETED by ledger
  // `2026-09-15-d36-d39-completion-declared` (§18c: no writer + a fallback that can never
  // resolve ⇒ delete, don't keep). `deliveredBy` resolves through `trip_expert_advisors` alone.
  expertId: varchar("expert_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  // PRIVATE Workstation build notes (PATCH /api/trips/:id/expert-notes) — never delivered to the
  // traveler. The traveler-facing trip-level note is expertTravelerNote below (§21) — never merge.
  expertNotes: text("expert_notes"),
  // Traveler-facing trip-level "Expert Notes" (§21, migration 187) — one delivery note shown at
  // the top of the delivered plan ("from your expert").
  expertTravelerNote: text("expert_traveler_note"),
  expertModifiedAt: timestamp("expert_modified_at"),
  // Master Integration Brief — Phase 3.
  // primaryExpertId: neighborhood-lead expert assigned to this trip. Distinct
  // from expertId (the generic handler). Set when the upsell engine routes a
  // trip to the lead of the trip's primary neighborhood.
  // neighborhoodIds: derived from itinerary items at write time; powers the
  // upsell engine's neighborhood-context branch (Phase 5).
  primaryExpertId: varchar("primary_expert_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  neighborhoodIds: text("neighborhood_ids").array(),
  bookingReference: varchar("booking_reference", { length: 50 }),
  isPublic: boolean("is_public").default(false),
  shareToken: varchar("share_token", { length: 64 }),
  // EA delegation: when an EA coordinates this trip on behalf of the client.
  // userId remains the traveler; managedByEaId is the EA running the show.
  managedByEaId: varchar("managed_by_ea_id").references(() => users.id, { onDelete: "set null" }),
  eaClientRelationshipId: varchar("ea_client_relationship_id"),
  // Ready-made authoring mode (migration 133): the expert who AUTHORS this trip as a speculative
  // ready-made listing. Authoring trips have userId = NULL (traveler-surface exclusion by
  // construction) + authorId = the expert. NULL for every normal traveler trip. Auth path:
  // assignment OR (authorId IS NOT NULL AND authorId === caller) — never via getTripRole.
  authorId: varchar("author_id").references(() => users.id, { onDelete: "set null" }),
  // Console Realign R-F (migration 173): NULL = never finalized (born state, no backfill). Set by
  // POST /api/trips/:tripId/finalize, cleared by POST /api/trips/:tripId/reopen. NOT a revival of
  // the dead `status` field above — a narrow rendering-handover signal consumed only by
  // shared/trip-primary-surface.ts's `tripCardIsPrimary` OR-branch, never a lifecycle/status value.
  finalizedAt: timestamp("finalized_at"),
  // Partner Demand Data lane 2A.3 / R8 (migration 241, additive-nullable, declared here per the
  // publish-trap rule; no DB CHECK — house posture). CAPTURE-FORWARD (R11): both are written at
  // trip creation going forward and NEVER backfilled from a guess.
  //   originMarket — the traveler's stated origin (free text as captured; normalization is a later
  //     concern). NULL = the flow did not ask / the traveler did not answer (§13), never a default.
  //   marketSlug — the DESTINATION resolved to one of the 8 operating-market slugs
  //     (server/services/trend-engine/operating-markets.ts marketKey) at write time, or NULL when
  //     the free-text destination resolves to none of them (R13's unmapped_destination bucket — an
  //     honest "outside the 8", never forced onto a market). The demand rollup derives market from
  //     THIS column, and item_transition_log rows derive theirs via trip_id → this column (R15/L6).
  originMarket: varchar("origin_market", { length: 100 }),
  marketSlug: varchar("market_slug", { length: 40 }),
  // The ONE IANA timezone this plan's WALL-CLOCK item times are read in (migration 279, ledger
  // `2026-09-04-plan-mint`, CLAUDE.md entry 30). Additive nullable, no DEFAULT and no DB CHECK
  // (publish-trap posture — the IANA value set is app-enforced); declared HERE per the deploy-push
  // durability rule, since an object schema.ts does not declare is dropped at publish and, the
  // migration already being stamped, never recreated.
  //
  // itineraryItems.startTime/endTime stay varchar wall-clock strings and are NEVER converted —
  // this column says what zone those strings MEAN. **NULL = NOT CAPTURED**, a finished answer:
  // the .ics exporter then keeps its pre-existing RFC 5545 FLOATING output and says why, rather
  // than substituting UTC, the server's zone, or the nearest-looking market (§13 — a wrong zone
  // is worse than an honest floating time because it looks authoritative).
  //
  // SERVER-DERIVED, never client-settable (§14 posture, same placement as marketSlug above):
  // insertTripSchema omits it and storage.createTrip/updateTrip derive it from `destination` via
  // server/services/trip-timezone.ts (a launch-market lookup over the existing 8-market config —
  // not a geocoder, no network call). Row 172a: a NULL on an existing row is filled on the next
  // getTrip/getTrips from that same resolver and persisted (`WHERE timezone IS NULL`, so a stored
  // zone is never overwritten). A destination the resolver cannot place stays NULL and is not written.
  timezone: varchar("timezone", { length: 64 }),
  // ── The two STEP-4 questions the occasion's own switches ask (migration 284, ledger
  // `2026-09-04-step4-variants-fields`, CLAUDE.md Locked Decision 38). Additive nullable, NO
  // DEFAULT and NO DB CHECK (publish-trap posture, same as `timezone` above); declared HERE per
  // the deploy-push durability rule, since an object schema.ts does not declare is dropped at
  // publish and, the migration already being stamped, never recreated.
  //
  // WHICH ONE IS ASKED IS THE ROW'S OWN ANSWER, not a class: the approver pair is offered when
  // `experience_types.vocabulary` resolves to "attendees" (corporate events, retreats) and the
  // note when `experience_types.default_guests` is TRUE (weddings, family occasions, parties) —
  // the two predicates live once, in `client/src/lib/plan-steps.ts`.
  //
  // NULL = THE QUESTION WAS NEVER ASKED, a finished answer (§13). A reader OMITS the row rather
  // than rendering "no budget approver" or "no accessibility needs" — claims only the traveler
  // can make, and ones the flow does not even put to an occasion whose switches send it down the
  // other branch.
  //
  // ADMISSION IS AN ALLOWLIST (§19): the pick-based `tripOccasionBody` on
  // `PATCH /api/trips/:tripId/occasion` (the rail `adults`/`kids` already ride) and, pre-trip, the
  // hand-written `tripContextSchema` on `PUT /api/trip-context`. `insertTripSchema` omits all
  // three below — under a denylist a freshly-added column is client-settable BY DEFAULT.
  budgetApproverName: varchar("budget_approver_name", { length: 120 }),
  budgetApproverEmail: varchar("budget_approver_email", { length: 255 }),
  // NOT `trip_participants.accessibility_needs`, and never merged with it: that column is one
  // PARTICIPANT's stated needs about themself — a different person's answer on a different
  // surface. This is the planner's free-text note about the party, given at plan time. Free text
  // rather than a checklist because no accessibility standard is claimed on anyone's behalf (the
  // posture Locked Decision 24 states for `provider_services.access_notes`).
  accessibilityNote: text("accessibility_note"),
  // Ledger `2026-10-08-e1-zero-questions` (R340's held shape, migration 358): the plan's PETS — a
  // kind and a count, both optional. NULL = never answered, never "no pet" (§13, R336). Service
  // animals are not pets and are never counted here (R340). Additive nullable, no DEFAULT, no CHECK
  // (the value set is app-enforced); written ONLY through `tripOccasionBody` (§19).
  petKind: varchar("pet_kind", { length: 60 }),
  petCount: integer("pet_count"),
  // Ledger `2026-10-09-s1-one-stay` (migration 359, approved Oct 9, 2026): S1 "one stay on the plan" — the ONE stay a
  // paid plan's routed scoring picked ({ hotelId, hotelKind, scoredCount, candidateCount, stopsHash,
  // computedAt, tier, changed }; shape and reader in `shared/stay-pick.ts`). NULL = never picked, never
  // "no stay fits" (§13). Written ONLY by `server/services/stay-pick.service.ts`; never client-settable.
  stayPick: jsonb("stay_pick"),
  // Migration 484 (adaptive AI planner, board D2): the AREA a plan is built around - a `city_neighborhoods.id`.
  // Additive nullable, no DEFAULT, no CHECK, no FK (a new column on an existing table); the app checks the row
  // exists and belongs to the plan's city when it sets it. NULL = no area anchor. SERVER-SET ONLY:
  // `insertTripSchema` omits it and no pick re-admits it.
  anchorNeighborhoodId: varchar("anchor_neighborhood_id"),
  // ── DID ANYBODY CHOOSE THESE DATES? (migration 302, ledger `2026-09-15-d22-dates-confirmed`,
  // punchlist D-22 = yes.) Additive nullable timestamp, NO DEFAULT and NO DB CHECK (the
  // publish-trap posture — migrations 181/195/273/275/276/277/279/280/281/282/284/287/295/297/301),
  // declared HERE per the deploy-push durability rule, and NO BACKFILL.
  //
  // WHY THE COLUMN EXISTS. `startDate`/`endDate` are NOT NULL, so every plan HAS a window — and
  // until now nothing said whether a traveler answered with it. The ready-made clone
  // (`ready-made-purchase.service.ts`) mints `new Date()` + `durationDays - 1` as a PLACEHOLDER and
  // says so only in a code comment; the expert authoring builds anchor the same synthetic window;
  // two cart mints fall back to today when the cart line carries no date. Every one of those
  // renders identically to a window the traveler picked — on the slip header, on My plans, on the
  // Trip Card, in the `.ics`, in the Home time axis. That is the §13 lie D-22 closes: the platform's
  // own guess presented as the traveler's answer.
  //
  // **NULL = NOT CONFIRMED, and it is a finished answer.** A reader renders the window as a
  // PLACEHOLDER and labels it so; the `.ics` makes no pinned DTSTART claim off it (it keeps the
  // floating output Locked Decision 30 rules for an unknown zone, for the same reason one
  // derivative over — here the DAY is the guess rather than the zone); and a COUNTDOWN is withheld
  // entirely (Locked Decision 45 (6): no instant at all). NULL is NEVER rendered as "no dates" —
  // the plan does have a window, nobody chose it.
  //
  // SERVER-DERIVED, NEVER CLIENT-SETTABLE (§19, the §14/§18 posture applied to a claim about the
  // traveler's own answer). `insertTripSchema` omits it below and no pick re-admits it; under an
  // `.omit()` DENYLIST a freshly-added column is client-settable BY DEFAULT, and a client that
  // could stamp this could certify its own guesses. It is written in exactly two places, both in
  // `server/storage.ts`: `createTrip`, when the caller states that the dates came from the
  // traveler, and `updateTrip`, which stamps `now()` whenever a start or end date is part of the
  // update — the re-date rail (punchlist R-4, the owner-gated `PATCH /api/trips/:id`).
  //
  // The reader-side derivation lives ONCE in `shared/plan-dates.ts` (§18 rule 1) — the predicate
  // and every label. Do not re-answer "are these dates real?" on a surface.
  datesConfirmedAt: timestamp("dates_confirmed_at"),
  // GATE-1B (migration 433, ledger `2026-11-04-gate1b-guest-plan`): a GUEST plan in waitlist mode. A guest row has
  // `user_id` NULL and `guest_session_hash` = SHA-256 hex of the browser's `X-Guest-Session` id (the raw id is never
  // stored). Sign-in claims it: `user_id` set, `guest_claimed_at` stamped, the hash cleared. Written ONLY by
  // `server/services/guest-plan.service.ts`; omitted from `insertTripSchema` (§19). Nullable, no default.
  guestSessionHash: varchar("guest_session_hash", { length: 64 }),
  guestClaimedAt: timestamp("guest_claimed_at"),
  // A-35 (migration 438, ledger `2026-11-05-lane3-occasion`): the plan's FINE occasion, an `experience_types` slug the
  // catalog resolved. NULL = no occasion was picked — never a default (A-8). Written by the occasion PATCH and the guest
  // plan create, both after resolving the slug; omitted from `insertTripSchema` (§19). Nullable, no default, no CHECK.
  occasionSlug: varchar("occasion_slug", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // GATE-1B (migration 433): the guest plan lookup and the retention pass's scan. Declared here so the deploy push
  // keeps them (publish-trap rule).
  index("trips_guest_session_hash_idx").on(table.guestSessionHash).where(sql`guest_session_hash IS NOT NULL`),
  index("trips_guest_retention_idx").on(table.updatedAt).where(sql`guest_session_hash IS NOT NULL AND guest_claimed_at IS NULL`),
  // Migration 435 (A-5, ledger 2026-11-05-lane1-guest-save-rail): at most one live guest plan per guest session.
  uniqueIndex("trips_guest_session_live_uidx").on(table.guestSessionHash).where(sql`guest_session_hash IS NOT NULL AND guest_claimed_at IS NULL`),
  // Migration 133: partial index used by ready-made trip authoring queries (author_id IS NOT NULL).
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("idx_trips_author_id").on(table.authorId).where(sql`author_id IS NOT NULL`),
  // 2A.3 (migration 241): the demand rollup groups trips by market_slug. Declared here so the
  // deploy push keeps it (publish-trap rule). Partial — NULL rows (R13 unmapped bucket) are
  // counted separately and don't need the index.
  index("idx_trips_market_slug").on(table.marketSlug).where(sql`market_slug IS NOT NULL`),
]);

// A plan's ORDERED STOPS — ledger `2026-09-04-stops-and-event-time`, CLAUDE.md Locked Decision 34
// (migration 281). Child rows of `trips` on the `service_route_points` pattern (ruling 22, itself
// the `dmo_extracted_places` pattern): ON DELETE CASCADE, composite UNIQUE on (trip_id, position),
// positions SERVER-DERIVED from array order by the ONE replace-list writer
// (`server/services/trip-destinations.service.ts`, reached by PUT /api/trips/:tripId/destinations)
// — never client-numbered.
//
// `trips.destination` STAYS and is NOT deprecated: it is the single string every existing reader
// uses, and it is the POSITION-0 MIRROR of this list. The mirror rule (position 0's `name` equals
// `trips.destination`) is enforced in that one writer, which writes it through `storage.updateTrip`
// so the market_slug/timezone derivations (ruling 30) re-run — deliberately NOT a trigger, which
// would be a second author of `trips.destination` (§18 rule 1) and could not re-derive anyway.
//
// POSITIONS ARE 0-BASED here, unlike `service_route_points`' 1-based pins, precisely BECAUSE of the
// mirror: position 0 IS the primary destination.
//
// lat/lng NULLABLE — a stop the traveler typed but never placed has no coordinates, stays visibly
// flagged as unlocated, and is NEVER guessed onto a map (§13: no city-center fallback, no
// geocode-on-read). NO rows at all = NOT CAPTURED: readers fall back to `trips.destination`
// explicitly and say so. No CHECK (publish-trap posture); shape is enforced by the route's
// pick-based allowlist (§19). Table + UNIQUE + index are declared HERE per the deploy-push
// durability rule — an object this file does not declare is dropped at publish and never recreated.
export const tripDestinations = pgTable("trip_destinations", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 0-based; position 0 mirrors trips.destination
  name: varchar("name", { length: 255 }).notNull(), // the place as the traveler typed/picked it
  city: varchar("city", { length: 255 }),
  country: varchar("country", { length: 255 }),
  lat: decimal("lat", { precision: 10, scale: 7 }),
  lng: decimal("lng", { precision: 10, scale: 7 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("trip_destinations_trip_position_unique").on(table.tripId, table.position),
  index("trip_destinations_trip_idx").on(table.tripId),
]);
export type TripDestination = typeof tripDestinations.$inferSelect;

/**
 * WHERE AN AI PROPOSAL LIVES BEFORE THE TRAVELER APPLIES IT (migration 299; decision-maker
 * ruling 2026-09-15, punchlist **D-19** = option (b); ledger `2026-09-15-d19-plan-proposals`).
 *
 * CLAUDE.md Locked Decision 45 (3): every Ask-AI answer is a PROPOSAL staged beside the plan, and
 * nothing changes until the traveler applies it. `trip_suggestions` (below) cannot carry one — its
 * `expert_id` is NOT NULL, its create route refuses anyone who is not an assigned expert, and its
 * approve path hardcodes `origin:'expert'`, which is the false attribution Locked Decision 42 D4
 * and D23 forbid by name. **That rail is untouched by this table**; an AI proposal never enters it
 * by sentinel author or otherwise.
 *
 * A LOG, NOT AN ORDERED LIST: no `position` column and no UNIQUE. The `dmo_extracted_places` /
 * `service_route_points` / `trip_destinations` pattern gives the CASCADE and the parent index;
 * their `UNIQUE (parent, "position")` belongs to replace-list surfaces whose order IS the content,
 * which this is not. Ordering is `createdAt`.
 *
 * `status` is app-enforced — `PLAN_PROPOSAL_STATUSES` in `shared/plan-proposals.ts`, stated once
 * (§18 rule 1) — with **NO DB CHECK** (publish-trap posture) and **NO DEFAULT**: a writer always
 * states it, because "proposed" is a claim about the row and not a filler.
 *
 * `conversationId` is ON DELETE SET NULL (never CASCADE): deleting a THREAD must not delete the
 * proposals it produced. NULL = this proposal names no thread, and a reader says so rather than
 * resolving it to the plan's nearest conversation (§13).
 *
 * `appliedItemIds` is the RECORD of what an apply created, for "see what changed" — Locked
 * Decision 42 **D18**: there is no undo, and no surface may offer one on the strength of it.
 *
 * `modelTier` is a COST RECORD ONLY (Locked Decision 41 (c)) — a spend choice, never a product
 * claim, so no surface describes a proposal by the engine that produced it.
 *
 * **NO payment, charge, claim or entitlement column.** The charge point is punchlist D-20/D-21
 * (flat vs tiered; what one "task" is) and it adds its own columns in its own migration. A column
 * no writer sets is the mass-assignment surface §19 exists to refuse.
 *
 * The table and its index are declared HERE as well as in migration 299 — the deploy-push
 * durability rule: an object this file does not declare is dropped at publish and never recreated.
 */
export const planProposals = pgTable("plan_proposals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  conversationId: integer("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  /** The traveler's own question, as they asked it. NULL = not recorded, never an invented prompt. */
  question: text("question"),
  /** The proposed change set — shape documented by `PlanProposalChangeSet` in shared/plan-proposals.ts. */
  proposal: jsonb("proposal"),
  /** proposed | applied | discarded | refunded — app-enforced, no CHECK, no default. See PLAN_PROPOSAL_STATUSES. */
  status: varchar("status", { length: 20 }).notNull(),
  modelTier: varchar("model_tier", { length: 40 }),
  createdAt: timestamp("created_at").defaultNow(),
  appliedAt: timestamp("applied_at"),
  discardedAt: timestamp("discarded_at"),
  appliedItemIds: text("applied_item_ids").array(),
  /**
   * ── THE CHARGE COLUMNS (migration 300, ledger `2026-09-15-d20-d21-proposal-charge`) ──
   *
   * Punchlist **D-20** = A (the apply is charged FLAT from `fee_bands`, band `concierge:ai_task`,
   * never a literal — §8) and **D-21** = A (ONE charge per DISTINCT PROPOSAL APPLIED, idempotent
   * on the proposal id). Migration 299 deliberately carried no payment column and named these two
   * rulings as the owners; this is them.
   *
   * `chargeClaimedAt` is the §15b PRE-FLIGHT MARKER — written by an atomic conditional BEFORE the
   * Stripe call, so two concurrent pays produce exactly one claim and a row carrying it is never
   * treated as provably un-attempted. NULL = no charge was ever attempted.
   */
  chargeClaimedAt: timestamp("charge_claimed_at"),
  /**
   * §19a: ONE WRITER — the apply charge path's own atomic conditional
   * (`WHERE id = ? AND stripe_payment_intent_id IS NULL`). It is absent from
   * `planProposalCreateSchema` (which is PICK-based, §19), so no request body can admit it and the
   * payment-identity pass in `scripts/check-money-endpoints.cjs` sees it omitted by construction.
   * NULL = no PaymentIntent was created, which is the permanent and CORRECT state of a
   * Trip-Pass-covered apply (Locked Decision 41 (a): a covered run takes no claim and spends no PI).
   */
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  /**
   * What was actually charged, SERVER-DERIVED from what Stripe reports the PaymentIntent took
   * (§14/§8) — written at APPLY, and (OPTION B, ledger `2026-09-16-l16-lane1-review-fixes`) at the
   * REFUND claim of a paid proposal the apply refused, so the refund amount is the row's own
   * recorded charge on every retry. NULL = nothing was charged — deliberately not `0`, which would
   * read as "we charged them nothing", a claim, where NULL reads as "no charge was made" (§13;
   * `fee_ledger`'s `amount <> 0` CHECK is the same rule).
   */
  chargedAmountCents: integer("charged_amount_cents"),
  /**
   * `trip_pass` | `paid` — app-enforced by `PLAN_PROPOSAL_CHARGE_BASES` (`shared/plan-proposals.ts`,
   * stated once — §18 rule 1), **NO DB CHECK** (publish-trap posture) and **NO DEFAULT** (a basis is
   * a claim about what happened, never a filler). NULL = never applied and never refunded (a
   * `refunded` row carries `paid` — the basis of the charge that was returned). A basis is never
   * written into the payment-identity column and a payment identity is never written here (§19a).
   */
  chargeBasis: varchar("charge_basis", { length: 20 }),
}, (table) => [
  index("plan_proposals_trip_idx").on(table.tripId),
]);
export type PlanProposal = typeof planProposals.$inferSelect;

/**
 * THE ONE ADMISSION SCHEMA for `plan_proposals`, and it is **pick-based** (§19).
 *
 * §19 states the class and the fix shape: a privileged column is client-settable BY DEFAULT under
 * a denylist (`.omit()`) schema, and nobody edits an omit list for a column that did not exist
 * when it was written. So there is deliberately **NO `insertPlanProposalSchema`** — no
 * `createInsertSchema(planProposals)` denylist exists anywhere for a body to be parsed against.
 *
 * THIS SCHEMA IS NOT A CLIENT BODY SCHEMA EITHER. In this lane the table has exactly one writer,
 * `createPlanProposal` in `server/services/plan-proposals.service.ts`, and **no route accepts a
 * proposal from a request body at all** — nothing produces one yet; the L16 drawer is the consumer
 * that follows. The pick exists so that when that lane wires a server-side producer, the set of
 * columns a writer may state is already NAMED, and the lifecycle columns below are unreachable by
 * construction rather than by somebody remembering to strip them.
 *
 * NOT PICKED, and each for its own reason:
 *   `id`, `createdAt`            — the database's to say.
 *   `appliedAt`, `appliedItemIds` — the RECORD an apply leaves (Locked Decision 42 D18). The apply
 *                                   is the CHARGE POINT and belongs to punchlist D-20/D-21; a
 *                                   writer that could stamp "applied" without going through it
 *                                   would be a second, uncharged apply rail.
 *   `discardedAt`                 — stamped only by `discardPlanProposal`'s atomic conditional
 *                                   (§15/§18b), never handed in by a caller.
 *   `chargeClaimedAt`,            — the CHARGE columns (migration 300, punchlist D-20/D-21). The
 *   `stripePaymentIntentId`,        claim is an atomic conditional taken by the pay rail; the
 *   `chargedAmountCents`,           PaymentIntent id is §19a (ONE writer, server-verified only);
 *   `chargeBasis`                   the amount is server-derived from the `concierge:ai_task` band
 *                                   (§8/§14); the basis is what the server decided, not what a
 *                                   caller asserted. Under a DENYLIST schema a freshly-added
 *                                   column is client-settable BY DEFAULT — the §19 class — so the
 *                                   fact that this schema is a PICK is what keeps all four
 *                                   unreachable without anyone editing a list.
 *
 * `status` IS picked and is REQUIRED — the column has no DEFAULT precisely so a writer states it
 * (see the table comment) — and its value set comes from `PLAN_PROPOSAL_STATUSES`
 * (`shared/plan-proposals.ts`), stated once and `.extend()`ed on here. A re-typed literal union at
 * the writer would be the drift class §18 rule 1 names.
 */
export const planProposalCreateSchema = createInsertSchema(planProposals)
  .pick({
    tripId: true,
    conversationId: true,
    question: true,
    proposal: true,
    status: true,
    modelTier: true,
  })
  .extend({
    tripId: z.string().min(1),
    status: z.enum(PLAN_PROPOSAL_STATUSES),
    conversationId: z.number().int().nullable().optional(),
    question: z.string().nullable().optional(),
    // The change set is stored as jsonb and typed by `PlanProposalChangeSet`; it is NOT re-parsed
    // here into a second, narrower authority on that shape (§18 rule 1). The column stays
    // permissive for the same reason it carries no CHECK.
    proposal: z.unknown().nullable().optional(),
    modelTier: z.string().max(40).nullable().optional(),
  })
  .strict();
export type PlanProposalCreate = z.infer<typeof planProposalCreateSchema>;

export const generatedItineraries = pgTable("generated_itineraries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  itineraryData: jsonb("itinerary_data").default({}),
  status: varchar("status", { length: 20 }).default("pending"), // Enum: itineraryStatusEnum
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const tripExpertAdvisors = pgTable("trip_expert_advisors", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  localExpertId: varchar("local_expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 20 }).default("pending"), // Enum: expertAdvisorStatusEnum
  workspaceStatus: varchar("workspace_status", { length: 20 }).default("draft"), // draft | in_review | delivered
  message: text("message"),
  expertResponse: text("expert_response"),
  assignedAt: timestamp("assigned_at").defaultNow(),
  // Plan-approval handshake (migration 164). NULL = no customer decision yet. Set only once the
  // advisor row is `delivered` (server-enforced at the decision endpoint, not here). See
  // PLAN_APPROVAL_STATUSES above for the canonical value set.
  planApprovalStatus: varchar("plan_approval_status", { length: 20 }),
  planApprovedAt: timestamp("plan_approved_at"),
  planReviewNote: text("plan_review_note"),
  // Migration 429. text, NO column DEFAULT, NO CHECK (publish-trap). The app
  // writes 'handoff' or 'concierge'. Existing rows are backfilled to 'handoff'
  // by the migration's UPDATE. NULL on a row the writer has not labeled yet is
  // not an expiry and is not a concierge engagement.
  source: text("source"),
  // NULL = no expiry. A concierge accept sets the first instant of the day
  // after the trip's last day, in the trip's zone. Access ends once now is
  // later than this instant.
  accessUntil: timestamp("access_until", { withTimezone: true }),
}, (table) => ({
  uniqueTripExpert: uniqueIndex("trip_expert_advisors_trip_expert_unique").on(table.tripId, table.localExpertId),
}));

export const tripSuggestions = pgTable("trip_suggestions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // activity | transport | venue | note
  dayNumber: integer("day_number"),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 2 }),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | approved | rejected
  rejectionNote: text("rejection_note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
  // Migration 321 (Locked Decision 52, option B — ledger `2026-09-24-suggestion-names-listing`): the
  // platform listing this suggestion proposes. Server-verified approved+active at create, never
  // client-trusted beyond that (§14). NULL = a free-text suggestion (§13); no backfill.
  providerServiceId: varchar("provider_service_id").references(() => providerServices.id, { onDelete: "set null" }),
});

export type TripSuggestion = typeof tripSuggestions.$inferSelect;
export type InsertTripSuggestion = typeof tripSuggestions.$inferInsert;

// === Per-item plan comments (migration 165, QA_PUNCH_LIST W3-C item 12) ===
// The communication half of the delivery loop: "can we do this earlier?" lives on the item,
// not in detached chat. Declared here (deploy-push durability rule) even though the FK targets
// (trips/itineraryItems/users) are declared elsewhere in this file — the `() => x.id` callback
// form Drizzle uses for references is resolved lazily, so declaration order doesn't matter.
export const tripItemComments = pgTable("trip_item_comments", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  itemId: varchar("item_id").notNull().references(() => itineraryItems.id, { onDelete: "cascade" }),
  authorId: varchar("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type TripItemComment = typeof tripItemComments.$inferSelect;
export type InsertTripItemComment = typeof tripItemComments.$inferInsert;

export const reviewRatings = pgTable("review_ratings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  localExpertId: varchar("local_expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reviewerId: varchar("reviewer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  review: text("review").notNull(),
  rating: integer("rating").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const expertUpdatedItineraries = pgTable("expert_updated_itineraries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  shareToken: varchar("share_token"),
  itineraryData: jsonb("itinerary_data").default({}),
  message: text("message"),
  status: varchar("status", { length: 20 }).default("pending"),
  createdById: varchar("created_by_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const touristPreferences = pgTable("tourist_preferences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  preferenceId: varchar("preference_id").notNull().references(() => touristPlaceResults.id, { onDelete: "cascade" }),
});

export const touristHelpMeGuideActivities = pgTable("tourist_help_me_guide_activities", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  location: text("location").notNull(),
  activity: text("activity").notNull(),
});

export const touristHelpMeGuideEvents = pgTable("tourist_help_me_guide_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  location: text("location").notNull(),
  event: jsonb("event").notNull(),
});

export const helpGuideTrips = pgTable("help_guide_trips", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  country: varchar("country", { length: 100 }).notNull(),
  state: varchar("state", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  highlights: text("highlights").notNull(),
  days: integer("days").notNull(),
  nights: integer("nights").notNull(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  oldPrice: decimal("old_price", { precision: 10, scale: 2 }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  inclusive: text("inclusive").notNull(),
  exclusive: text("exclusive").notNull(),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

// =============================================================
// EVENTS MODEL — Canonical Source of Truth
// See EVENTS_MODEL.md for the full ownership map.
//
// CANONICAL TABLE:  destination_events
//   • Single source of truth for user-facing event display
//   • All Events-view queries read exclusively from this table
//   • sourceType + sourceId columns prevent duplicate inserts
//
// INTEGRATION CACHES (write into destination_events):
//   • fever_event_cache      — Fever API (24 h TTL); write path via fever-cache.service.ts
//   • travel_pulse_calendar_events — AI impact intelligence; write path via travelpulse.service.ts
//
// CONTEXT-SPECIFIC (separate namespaces, NOT part of the event calendar):
//   • live_events                   — tourist search result cache
//   • tourist_help_me_guide_events  — Help Me Guide user flow
//   • ea_events                     — Executive Assistant module
// =============================================================

export const liveEvents = pgTable("live_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  searchId: varchar("search_id").notNull().references(() => touristPlacesSearches.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  startDate: varchar("start_date", { length: 100 }),
  address: text("address"),
  link: text("link"),
  imageUrl: text("image_url"),
});

export const tripSelectedPlaces = pgTable("trip_selected_places", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  placeId: varchar("place_id", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  address: varchar("address", { length: 255 }),
  rating: decimal("rating"),
  imageUrl: varchar("image_url", { length: 1000 }),
  websiteUrl: varchar("website_url", { length: 1000 }),
  metadata: jsonb("metadata").default({}),
});

export const tripSelectedHotels = pgTable("trip_selected_hotels", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  hotelId: varchar("hotel_id", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  address: varchar("address", { length: 255 }),
  rating: decimal("rating"),
  priceRange: varchar("price_range", { length: 50 }),
  imageUrl: varchar("image_url", { length: 1000 }),
  websiteUrl: varchar("website_url", { length: 1000 }),
  metadata: jsonb("metadata").default({}),
});

export const tripSelectedServices = pgTable("trip_selected_services", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  serviceId: varchar("service_id", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  serviceType: varchar("service_type", { length: 50 }).notNull(),
  priceRange: varchar("price_range", { length: 50 }),
  imageUrl: varchar("image_url", { length: 1000 }),
  websiteUrl: varchar("website_url", { length: 1000 }),
  metadata: jsonb("metadata").default({}),
});

export const tripOtherServices = pgTable("trip_other_services", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  otherService: jsonb("other_service").default({}),
});

export const tripSelectedFlights = pgTable("trip_selected_flights", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  flightId: varchar("flight_id", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  origin: varchar("origin", { length: 255 }),
  destination: varchar("destination", { length: 255 }),
  departureDate: date("departure_date"),
  returnDate: date("return_date"),
  priceRange: varchar("price_range", { length: 50 }),
  imageUrl: varchar("image_url", { length: 1000 }),
  websiteUrl: varchar("website_url", { length: 1000 }),
  metadata: jsonb("metadata").default({}),
});

export const affiliateTrips = pgTable("affiliate_trips", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  placeData: jsonb("place_data").default([]),
  hotelData: jsonb("hotel_data").default([]),
  serviceData: jsonb("service_data").default([]),
  createdAt: timestamp("created_at").defaultNow(),
});

export const affiliatePlatforms = pgTable("affiliate_platforms", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  title: varchar("title", { length: 100 }).notNull(),
  imageUrl: text("image_url").notNull(),
  platform: varchar("platform", { length: 10 }).notNull(), // Enum: platformEnum
  baseUrl: text("base_url").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Local Expert & Service Provider Applications ===

// Expert type enum for application forms
export const expertTypeEnum = ["travel_expert", "local_expert", "event_planner", "executive_assistant"] as const;

export const localExpertForms = pgTable("local_expert_forms", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // Expert Type (travel_expert, local_expert, event_planner, executive_assistant)
  expertType: varchar("expert_type", { length: 30 }).default("travel_expert"),
  // Basic Info
  firstName: varchar("first_name", { length: 100 }),
  lastName: varchar("last_name", { length: 100 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  country: varchar("country", { length: 100 }),
  city: varchar("city", { length: 100 }),
  // Public-facing display fields (migration 204) — edited from the expert profile editor.
  displayName: varchar("display_name", { length: 100 }),
  headline: varchar("headline", { length: 150 }),
  // Expertise
  destinations: jsonb("destinations").default([]),
  specialties: jsonb("specialties").default([]),
  languages: jsonb("languages").default([]),
  experienceTypes: jsonb("experience_types").default([]),
  specializations: jsonb("specializations").default([]),
  selectedServices: jsonb("selected_services").default([]),
  // Local Expert specific fields
  neighborhoods: jsonb("neighborhoods").default([]),
  localityProof: varchar("locality_proof", { length: 30 }),
  knowledgeProofAnswers: jsonb("knowledge_proof_answers").default([]),
  // Kyoto Knowledge-Bar scored expertise gate (migration 114): AI-scored rubric result over the
  // knowledge-proof answers ({ overall, verdict, perAnswer:[{dimensions, score, feedback}], market,
  // model }). ADVISORY in v1 — surfaced to admin as decision support, does not auto-gate approval.
  knowledgeScore: jsonb("knowledge_score"),
  knowledgeScoredAt: timestamp("knowledge_scored_at"),
  // Phase 0 D5 (ratified, amended): the onboarding "Show us your neighborhood" step is skippable
  // ONLY when the picker has no city_neighborhoods rows for the applicant's city. SERVER-STAMPED at
  // application submit when that is the case and the applicant holds no claim — so ops can backfill
  // the claim when that market's rows land. Never client-settable (omitted from the insert schema).
  noNeighborhoodsAvailableAt: timestamp("no_neighborhoods_available_at"),
  localSpecialties: jsonb("local_specialties").default([]),
  // Experience
  yearsOfExperience: varchar("years_of_experience", { length: 50 }),
  bio: text("bio"),
  portfolio: text("portfolio"),
  certifications: text("certifications"),
  // Availability
  availability: varchar("availability", { length: 50 }),
  responseTime: varchar("response_time", { length: 50 }),
  hourlyRate: varchar("hourly_rate", { length: 50 }), // money-derive-ok: a free-text DISPLAY string the applicant writes about themselves (seeded values look like "$80-150/hour"), not a fraction and not a platform take. No server code reads it into any fee, amount or payout decision — verified repo-wide (ruling 42 class sweep). Name-matched by the rate-bearing guard; adjudicated not-a-rate.
  // Legacy fields (keeping for compatibility)
  yearsInCity: integer("years_in_city").default(0),
  offerService: boolean("offer_service").default(false),
  govId: text("gov_id"),
  travelLicence: text("travel_licence"),
  instagramLink: text("instagram_link"),
  facebookLink: text("facebook_link"),
  linkedinLink: text("linkedin_link"),
  services: jsonb("services").default([]),
  serviceAvailability: integer("service_availability").default(15),
  priceExpectation: integer("price_expectation").default(0),
  shortBio: text("short_bio"),
  confirmAge: boolean("confirm_age").default(false),
  termsAndConditions: boolean("terms_and_conditions").default(false),
  partnership: boolean("partnership").default(false),
  // Influencer fields
  isInfluencer: boolean("is_influencer").default(false),
  socialFollowers: jsonb("social_followers").default({}), // {"instagram": 50000, "tiktok": 100000, "youtube": 25000}
  verifiedInfluencer: boolean("verified_influencer").default(false),
  influencerTier: varchar("influencer_tier", { length: 20 }), // nano, micro, mid, macro, mega
  expertNotesStyle: text("expert_notes_style"),
  referralCode: varchar("referral_code", { length: 50 }).unique(),
  tiktokLink: text("tiktok_link"),
  youtubeLink: text("youtube_link"),
  canBookOnBehalf: boolean("can_book_on_behalf").default(false),
  isPersonalAssistant: boolean("is_personal_assistant").default(false),
  paAccessGrantedAt: timestamp("pa_access_granted_at"),
  paAccessGrantedBy: varchar("pa_access_granted_by", { length: 255 }),
  bookingFeeType: varchar("booking_fee_type", { length: 20 }),
  bookingFeePercentage: decimal("booking_fee_percentage"),
  bookingFeeFixed: decimal("booking_fee_fixed"),
  bookingFeeHourly: decimal("booking_fee_hourly"),
  minBookingFee: decimal("min_booking_fee"),
  stripeAccountId: varchar("stripe_account_id", { length: 255 }),
  stripeAccountStatus: varchar("stripe_account_status", { length: 50 }),
  canReceivePayments: boolean("can_receive_payments").default(false),
  totalEarnings: decimal("total_earnings").default("0"),
  pendingPayout: decimal("pending_payout").default("0"),
  totalHandoffs: integer("total_handoffs").default(0),
  completedHandoffs: integer("completed_handoffs").default(0),
  totalBookingsAssisted: integer("total_bookings_assisted").default(0),
  handoffResponseTimeHours: integer("handoff_response_time_hours"),
  maxConcurrentHandoffs: integer("max_concurrent_handoffs").default(5),
  acceptsNewHandoffs: boolean("accepts_new_handoffs").default(true),
  feeSettings: jsonb("fee_settings").default({}),
  payoutSchedule: varchar("payout_schedule", { length: 20 }),
  identityVerificationSessionId: varchar("identity_verification_session_id", { length: 255 }),
  identityVerificationStatus: varchar("identity_verification_status", { length: 20 }).default("pending"),
  identityVerifiedAt: timestamp("identity_verified_at"),
  // Expert Connect status for payout setup (ledger 2026-10-23-payout-setup-server). The users row
  // also has stripe_account_id / stripe_account_status / can_receive_payments. Those users columns
  // are a duplicate for experts. Retiring them is a follow-up and is not done in that lane.
  stripeConnectStatus: varchar("stripe_connect_status", { length: 20 }).default("not_started"),
  status: varchar("status", { length: 20 }).default("pending"),
  rejectionMessage: text("rejection_message"),
  // Canonical offering-type selection carried from /earn (migration 107).
  // FK to expert_offering_types.offering_type_key — the expert catalog only;
  // the provider form references service_offering_types (parallel catalogs).
  offeringTypeKey: varchar("offering_type_key", { length: 100 }).references(() => expertOfferingTypes.offeringTypeKey, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  statusIdx: index("local_expert_forms_status_idx").on(table.status),
}));

// City-knowledge test (ledger 2026-10-21-city-knowledge-test, migration 403).
// The question bank in the repo stays unverified. Sign-off is this row's hash, not a code change.
// No DEFAULT and no CHECK: a missing status is unread, not a guessed "unverified".
export const cityKnowledgeBanks = pgTable("city_knowledge_banks", {
  cityKey: varchar("city_key", { length: 64 }).primaryKey(),
  verificationStatus: varchar("verification_status", { length: 32 }),
  signedOffHash: varchar("signed_off_hash", { length: 64 }),
  bankJson: jsonb("bank_json"),
  updatedAt: timestamp("updated_at"),
  updatedBy: varchar("updated_by"),
});

export const cityKnowledgeAttempts = pgTable("city_knowledge_attempts", {
  id: varchar("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: varchar("application_id").notNull().references(() => localExpertForms.id, { onDelete: "cascade" }),
  cityKey: varchar("city_key", { length: 64 }).notNull(),
  attemptNumber: integer("attempt_number").notNull(),
  status: varchar("status", { length: 32 }),
  outcome: varchar("outcome", { length: 32 }),
  drawSeed: varchar("draw_seed", { length: 64 }),
  itemIds: jsonb("item_ids"),
  sourceHashes: jsonb("source_hashes"),
  result: jsonb("result"),
  attentionFlag: boolean("attention_flag"),
  startedAt: timestamp("started_at"),
  partASubmittedAt: timestamp("part_a_submitted_at"),
  submittedAt: timestamp("submitted_at"),
  scoredAt: timestamp("scored_at"),
}, (table) => ({
  userCityIdx: index("city_knowledge_attempts_user_city_idx").on(table.userId, table.cityKey),
  applicationIdx: index("city_knowledge_attempts_application_idx").on(table.applicationId),
}));

export const cityKnowledgeRetakeGrants = pgTable("city_knowledge_retake_grants", {
  id: varchar("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: varchar("application_id").notNull().references(() => localExpertForms.id, { onDelete: "cascade" }),
  cityKey: varchar("city_key", { length: 64 }).notNull(),
  forAttemptNumber: integer("for_attempt_number").notNull(),
  grantedAt: timestamp("granted_at"),
  grantedBy: varchar("granted_by"),
}, (table) => ({
  slotIdx: uniqueIndex("city_knowledge_retake_grants_slot_idx").on(table.applicationId, table.cityKey, table.forAttemptNumber),
}));

export const serviceProviderForms = pgTable("service_provider_forms", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  businessName: text("business_name").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  website: text("website"),
  mobile: varchar("mobile", { length: 50 }).notNull(),
  whatsapp: varchar("whatsapp", { length: 50 }),
  country: varchar("country", { length: 100 }).notNull(),
  // Intake-fixes C4 (migration 261, ratified Aug 27 2026): the discrete city the provider
  // intake already collects (previously concatenated into `address` and lost). Nullable —
  // NULL renders as no location line on the storefront (§13), never a guessed city. Read by
  // resolveEarnerLocation's provider fallback (storefront.routes.ts).
  city: varchar("city", { length: 100 }),
  address: text("address").notNull(),
  bookingLink: text("booking_link"),
  gst: varchar("gst", { length: 100 }),
  instagramLink: text("instagram_link"),
  facebookLink: text("facebook_link"),
  linkedinLink: text("linkedin_link"),
  photo1: text("photo1"), // File URL
  photo2: text("photo2"),
  photo3: text("photo3"),
  photo4: text("photo4"),
  photo5: text("photo5"),
  businessType: varchar("business_type", { length: 100 }).notNull(),
  serviceOffers: jsonb("service_offers").default([]),
  description: text("description"),
  instantBooking: boolean("instant_booking").default(false),
  businessLogo: text("business_logo"), // File URL
  businessLicense: text("business_license"), // File URL
  businessGstTax: text("business_gst_tax"), // File URL
  termsAndConditions: boolean("terms_and_conditions").default(false),
  infoConfirmation: boolean("info_confirmation").default(false),
  contactRequest: boolean("contact_request").default(false),
  identityVerificationSessionId: varchar("identity_verification_session_id", { length: 255 }),
  identityVerificationStatus: varchar("identity_verification_status", { length: 20 }).default("pending"),
  identityVerifiedAt: timestamp("identity_verified_at"),
  businessVerificationStatus: varchar("business_verification_status", { length: 20 }).default("pending"),
  businessCountry: varchar("business_country", { length: 100 }),
  businessRegistrationNumber: varchar("business_registration_number", { length: 255 }),
  businessDocuments: jsonb("business_documents").default({}),
  personaInquiryId: varchar("persona_inquiry_id", { length: 255 }),
  status: varchar("status", { length: 20 }).default("pending"), // Enum: applicationStatusEnum
  rejectionMessage: text("rejection_message"),
  // Canonical offering-type selection carried from /earn (migration 107).
  // FK to service_offering_types.offering_type_key — the provider catalog only.
  offeringTypeKey: varchar("offering_type_key", { length: 100 }).references(() => serviceOfferingTypes.offeringTypeKey, { onDelete: "set null" }),
  // Applicant's self-attested insurance flag (migration 108). Three answers, and
  // they are not interchangeable (ledger `2026-10-21-supply-registration-fixes`):
  // NULL = not answered, true = they hold liability insurance, false = Not applicable.
  // false is a chosen answer, not a blank and not "no". The storefront still says
  // Insured only when this is true. The FEE-2 brief's admin-validated insurance_tier
  // evidence columns will sit beside it.
  hasInsurance: boolean("has_insurance"),
  // Licence and permit attestation (migration 402). The same three answers as
  // hasInsurance. Declared here so a deploy push cannot drop the column. This is
  // not info_confirmation, which defaults to false and means something else.
  hasLicense: boolean("has_license"),
  // Account-level office / place-of-business location (DECISIONS.md ruling 85, migration 207).
  // { address, lat, lng } — the provider's confirmed business location, captured via the SAME
  // confirm-gated LocationPointPicker the per-listing meeting pin uses (address typed OR pin
  // dropped; geocoded through the ONE server path POST /api/geocode; persisted ONLY on explicit
  // Confirm). PURPOSE: pre-fill a NEW listing's meeting pin so the provider does not re-place it
  // every time (still overridable/removable per listing). NULL = "office location not set" — the
  // honest §13 default; NEVER backfilled with a guessed/city-centre coordinate. This is provider-
  // owned CONFIG, not a money/identity/rate field (§14/§18/§19 do not apply — nothing derives a
  // charge from it); written owner-gated via PATCH /api/provider-application through a hand-written
  // zod ALLOWLIST (no new .omit() schema — #PS18 ratchet untouched). Additive-nullable jsonb,
  // declared here per the publish-trap rule (deploy-push would drop an undeclared column).
  officeLocation: jsonb("office_location"),
  // Migration 444 (slice 0, Addendum A v2): a staff approval that waits for the owner's sign-off. Nullable, no
  // DEFAULT/CHECK/FK. approval status columns are untouched; the owner's confirm runs the existing approve route.
  staffApprovedAt: timestamp("staff_approved_at"),
  staffApprovedBy: varchar("staff_approved_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  // Rejected/deleted/deactivated rows are retained as review/account history. The current
  // application is the only row that must be unique per provider; the migration creates the
  // same partial index after deterministically removing only duplicate current rows.
  uniqueIndex("service_provider_forms_one_current_per_user_uniq")
    .on(table.userId)
    .where(sql`${table.status} IS NULL OR ${table.status} NOT IN ('rejected', 'deleted', 'deactivated')`),
]);

// === Service Categories ===

export const categoryTypeEnum = ["service_provider", "local_expert", "hybrid"] as const;

export const serviceCategories = pgTable("service_categories", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 100 }).notNull().unique(),
  slug: varchar("slug", { length: 100 }).unique(),
  description: text("description"),
  icon: varchar("icon", { length: 10 }),
  imageUrl: text("image_url"),
  categoryType: varchar("category_type", { length: 20 }).default("service_provider"),
  verificationRequired: boolean("verification_required").default(true),
  requiredDocuments: jsonb("required_documents").default([]),
  customProfileFields: jsonb("custom_profile_fields").default([]),
  priceRange: jsonb("price_range").default({}),
  isActive: boolean("is_active").default(true),
  sortOrder: integer("sort_order").default(0),
  // Master Integration Brief — Phase 1: billing-aware attributes per SEED_DATA §2.
  // All nullable; populated by Phase 1.2 reconciliation pass (see audit doc).
  // categoryKey is the brief's stable join key — distinct from the legacy slug,
  // so existing FKs and string-literal references stay valid. Brief integrations
  // (service_offering_types, template_category_matrix, neighborhood_coverage_target,
  // fee resolver) join on categoryKey, never on the legacy slug.
  categoryKey: varchar("category_key", { length: 100 }),                    // brief's join key; unique when non-null
  sourceType: varchar("source_type", { length: 30 }),                       // 'platform_provider' | 'affiliate'
  launchTier: varchar("launch_tier", { length: 20 }),                       // 'core' | 'secondary' | 'segment'
  // money-derive-ok: this SELECTS a fee_bands row rather than carrying a rate, and its setter is
  // ADMIN by design — that is the fee-band admin surface, not a client path. All three parse sites
  // of insertServiceCategorySchema are admin-gated (admin.routes.ts under the blanket requireAdmin;
  // content.routes.ts:807 behind an explicit DB role check). Ruling 42's rule is that a rate-bearing
  // field is never CLIENT-settable; an authenticated admin editing bands is the intended path.
  // FILED (ruling-42 class sweep, #PS14 — NOT fixed here, it is fee taxonomy and owes a doc-first
  // decision per Coordination Prevention): the two admin setters DIVERGE. admin.routes.ts:2218-2245
  // rejects a commissionBandKey that matches no fee_bands row and refuses to clear it unless
  // platform_settings.default_commission_band_key is set and active; content.routes.ts:807 parses
  // the same schema on CREATE with no band validation at all, so a category can be born pointing at
  // a band that does not exist.
  commissionBandKey: varchar("commission_band_key", { length: 100 }),       // → fee_bands.bandKey (tiered policy only) — money-derive-ok: see the note above (admin-by-design setter)
  insuranceBand: integer("insurance_band"),                                 // 1 | 2 | 3 (platform_provider only)
  riskProfile: varchar("risk_profile", { length: 20 }),                     // 'low' | 'moderate' | 'high'
  requiresBackgroundCheck: boolean("requires_background_check").default(false),
  affiliatePartnerKey: varchar("affiliate_partner_key", { length: 50 }),    // populated only when sourceType='affiliate'
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Migration 032. Deploy-push rule (see `bookings`). Partial WHERE mirrored verbatim —
  // category_key is nullable for categories that predate the Phase-1 key column.
  categoryKeyIdx: uniqueIndex("idx_service_categories_category_key")
    .on(table.categoryKey)
    .where(sql`category_key IS NOT NULL`),
}));

export const serviceSubcategories = pgTable("service_subcategories", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  categoryId: varchar("category_id").notNull().references(() => serviceCategories.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  icon: varchar("icon", { length: 10 }),
  priceRange: jsonb("price_range").default({}),
  isActive: boolean("is_active").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Expert/Provider Services (Enhanced for Marketplace) ===

export const serviceTypeEnum = ["consultation", "planning", "action", "concierge", "experience", "specialty"] as const;
// D3a canonical set (structural brief Phase 1c): schema set + "hybrid".
// The column is varchar with no DB CHECK; this const is the single canonical
// vocabulary all writers must use. Legacy rows carry divergent values
// (video-call, document, in-person) until the Phase-1d approved remap runs.
export const deliveryMethodEnum = ["pdf", "video", "call", "in_person", "voice_notes", "async_messaging", "hybrid"] as const;
export const serviceStatusEnum = ["active", "paused", "draft"] as const;
// X1 (§13 hardcoded-copy arm) — structured cancellation-policy TYPE vocabulary. Column is varchar
// with no DB CHECK (migration 144: app-enforced, like deliveryMethodEnum pre-109); NULL = the owner
// hasn't declared a policy type (the honest state — never a fabricated blanket claim).
export const cancellationPolicyTypeEnum = CANCELLATION_POLICY_TYPES;
// Deposit CONFIG vocabulary (Lane 7, ruling 72). App-enforced (no DB CHECK): 'percentage' collects
// depositPercentage% of the line total now; 'flat' collects depositFlatAmount dollars now.
export const depositTypeEnum = ["percentage", "flat"] as const;
// The labels are GENERATED from the one schedule the server's refund math reads
// (shared/cancellation-schedule.ts) — never typed here, so a label cannot drift from the refund.
export const CANCELLATION_POLICY_TYPE_LABELS: Record<typeof cancellationPolicyTypeEnum[number], string> = CANCELLATION_TIER_LABELS;

// ── D7 service-logistics vocabularies (docs/DECISIONS.md ruling 62, migration 195) ───────────
// Both columns are varchar with NO DB CHECK — the migration-144 posture (app-enforced
// vocabulary, publish-trap avoidance). NULL is the honest "never captured" state on every
// pre-195 row; it is NEVER read as "not applicable".
//
// `transportProvision` is FINER-GRAINED than the pre-existing `transportProvided`
// (yes|no|not_applicable, migration 119, which DOES carry a DB CHECK). The two are deliberately
// NOT merged: widening 119's CHECK to a 4-value set is exactly the publish-time CHECK failure
// CLAUDE.md warns about, and the old column's answer ("do you drive them once you've met?") is a
// different question from this one ("how does the traveler get to the start?").
// Migration 482 (owner-approved Dec 10 2026): the transport line a bookable item and a ready-made state. No DB CHECK
// (publish-trap posture), so these two lists ARE the enforcement, read by both insert schemas below.
// transport_state NULL = not stated.
export const transportStateEnum = ["included", "not_included", "not_stated"] as const;
export type TransportStateValue = (typeof transportStateEnum)[number];
export const transportPickupTypeEnum = ["hotel", "station", "meeting_point", "shuttle"] as const;
export type TransportPickupTypeValue = (typeof transportPickupTypeEnum)[number];
/** The field-level checks for the 482 columns, stated once and spread into each table's insert schema. */
export const transportFieldChecks = {
  transportState: z.enum(transportStateEnum).nullable().optional(),
  transportPickupType: z.enum(transportPickupTypeEnum).nullable().optional(),
  transportNote: z.string().trim().max(280).nullable().optional(),
  transportPickupPlace: z.string().trim().max(200).nullable().optional(),
};
/** Migration 483 value sets (no DB CHECK exists; app code is the enforcement). */
// after_check (ready-made builder part 5): the edit went on sale under light review and waits for our after-check.
export const readyMadeEditReviewStatusEnum = ["pending", "rejected", "after_check"] as const;
export const readyMadePausedReasonEnum = ["recheck_unfixed", "reviewer"] as const;
export const readyMadeDisputeOutcomeEnum = ["upheld", "dismissed"] as const;
export const readyMadeDisputeOutcomeSchema = z.enum(readyMadeDisputeOutcomeEnum).nullable();
/** A ready-made's Good to know list: an array of short strings. NULL = none stated. */
export const readyMadeGoodToKnowSchema = z.array(z.string().trim().min(1).max(200)).max(12).nullable().optional();

export const transportProvisionEnum = [
  "pickup_included",   // the price includes collecting the traveler
  "pickup_available",  // pickup can be arranged (possibly for extra), but is not the default
  "meet_at_point",     // the traveler makes their own way to the meeting pin
  "not_applicable",    // remote/artifact delivery — no physical arrival at all
] as const;

// The ruling-62 AMENDMENT (decision-maker, verbatim intent: "ensure the service provider can set
// EITHER a pickup RADIUS or a pickup ROUTE"). This column records WHICH of two ALREADY-SHIPPED
// stores the provider means their pickup coverage to be read from:
//   radius → `provider_services.service_radius` (the display-only ring around the confirmed pin)
//   route  → `service_route_points` (ruling 22, migration 192 — ordered stops)
// NEVER-CLOBBER RULE (§13): declaring one mode does not delete, null, or overwrite the other
// mode's data. Both stores keep whatever they hold; only the RENDERING is switched, and the
// authoring UI states out loud that the other mode's saved data is still there.
export const pickupCoverageModeEnum = ["radius", "route"] as const;

// Per-listing booking affordance (Catalog+Distribute ruling 74/75, lane C3). The provider's own
// display choice for the traveler card's CTA — NOT a money/identity/rate field (§14/§18/§19 do not
// apply: nothing here multiplies a charge, selects a fee band, or identifies an actor), so it is an
// ordinary owner-authored listing pref that is legitimately client-settable, like `price`/
// `serviceRadius`. App-enforced vocabulary in insertProviderServiceSchema, NO DB CHECK (migration
// 144/195/202 publish-trap posture). NULL on the column = "unset" → the read-time default is DERIVED
// from the account's existing `service_provider_forms.instantBooking` (never duplicated here) via
// `resolveBookingMode` below.
export const bookingModeEnum = ["instant", "request", "hidden"] as const;
export type BookingMode = (typeof bookingModeEnum)[number];

// ── Travel surcharge — PROVIDER-CHOSEN MODE per listing (DECISIONS.md ruling 81, lane B1,
//    migration 205). A §14 MONEY lane: the mode + config are ordinary owner-authored LISTING config
//    (like `serviceRadius`/deposit config — client-settable, no fee_bands involvement, §8), but the
//    resulting CHARGE is SERVER-DERIVED at checkout from the mode + config + the traveler's CONFIRMED
//    pickup location, NEVER off req.body. NO DB CHECK on the mode column (the migration-144/195/202
//    publish-trap posture — the vocabulary is enforced by insertProviderServiceSchema's field-level
//    extend so it survives `.partial()`). The FOUR modes:
//   none    — DEFAULT (every pre-205 row; column DEFAULTs 'none'). No surcharge, ever. §13.
//   flat    — one flat fee when the pickup is OUTSIDE the coverage radius (binary in/out — honest
//             containment, NO computed distance shown). Config: `surchargeFlatAmount`.
//   zones   — provider-drawn base area + N ordered tiers (each a distance ring + a fee, child rows in
//             `service_surcharge_tiers`); the pickup maps to the SMALLEST ring that CONTAINS it (0 if
//             inside the base). Honest containment — no computed distance shown.
//   per_km  — provider rate × the STRAIGHT-LINE ("as-the-crow-flies, not driving") km from the pin.
//             Config: `surchargePerKm`. §13 — labeled straight-line, never a driving time/distance.
// NEVER-CLOBBER (ruling 62 posture): switching the mode changes only what applies/renders; the other
// modes' config (flat amount, per-km rate, tiers) is preserved, never nulled.
export const surchargeModeEnum = ["none", "flat", "zones", "per_km"] as const;
export type SurchargeMode = (typeof surchargeModeEnum)[number];

// The ONE place the null-default is resolved (ruling 75). Called SERVER-SIDE on every card read
// (the public storefront read and the owner Catalog read) so the traveler card always receives a
// CONCRETE booking mode: an explicit per-listing value wins; an unset (null) listing inherits the
// account flag — instant if the provider offers instant booking, request otherwise. `hidden` is only
// ever an explicit per-listing choice, never a derived default.
export function resolveBookingMode(
  stored: string | null | undefined,
  accountInstantBooking: boolean | null | undefined,
): BookingMode {
  if (isDeclaredBookingMode(stored)) return stored;
  return accountInstantBooking ? "instant" : "request";
}

/**
 * The membership test the resolver and its provenance sibling BOTH use, derived from
 * `bookingModeEnum` rather than restating its three literals (§18 rule 1 — the value set has one
 * home). `resolveBookingMode`'s OUTPUT is byte-for-byte what it always was; only the spelling of
 * the test moved, so the ONE derivation ruling 75 established is unchanged.
 */
function isDeclaredBookingMode(stored: string | null | undefined): stored is BookingMode {
  return !!stored && (bookingModeEnum as readonly string[]).includes(stored);
}

// ── WHERE THE MODE CAME FROM (lane OC-A0b, ledger `2026-09-11-booking-mode-provenance`) ──────
// `resolveBookingMode` always answers, which is right — `request` is the safe default (the
// traveler asks, the seller accepts, and no money moves without an acceptance), and it is what
// every live listing already resolves to. What the code could not say is WHICH OF THREE FACTS
// produced that answer, and they are different facts (§13):
//   listing_declared — the listing's own `booking_mode` column carried a value; the seller chose
//                      it for this listing.
//   account_declared — the column is unset and the OWNER'S `service_provider_forms.instant_booking`
//                      is a real boolean; the seller chose it once, for the account.
//   platform_default — the column is unset AND no account flag is known (no provider form row at
//                      all, or the flag itself is NULL). Nobody chose anything; the platform's
//                      safe default answered. Measured on PRODUCTION 2026-09-11: 64 of 67 active
//                      listings (ledger `2026-09-11-oc-a1-ratified`).
// It is an INTERNAL fact — an input to the offering-commerce contract (`commitmentMode` must
// distinguish seller-declared from platform-default from day one) and to the classification
// audit. It is deliberately NOT published on the buy-action payload, which is client-facing.
export const bookingModeProvenanceEnum = [
  "listing_declared",
  "account_declared",
  "platform_default",
] as const;
export type BookingModeProvenance = (typeof bookingModeProvenanceEnum)[number];

/**
 * The resolved mode PLUS where it came from. Delegates the mode to `resolveBookingMode` and never
 * re-decides it — a second resolution site is the derivation-drift class §18 rule 1 names.
 *
 * `accountInstantBooking` must be passed through UNCOERCED: `undefined`/`null` mean "no flag
 * known" and `false` means "the seller said no". All three resolve to `request`, so coercing the
 * first two to `false` changes no output — it destroys the only signal that says nobody answered.
 */
export function resolveBookingModeWithProvenance(
  stored: string | null | undefined,
  accountInstantBooking: boolean | null | undefined,
): { mode: BookingMode; provenance: BookingModeProvenance } {
  const mode = resolveBookingMode(stored, accountInstantBooking);
  if (isDeclaredBookingMode(stored)) return { mode, provenance: "listing_declared" };
  return {
    mode,
    provenance: accountInstantBooking === null || accountInstantBooking === undefined
      ? "platform_default"
      : "account_declared",
  };
}

/**
 * HAS A SELLER CHOSEN HOW THIS LISTING IS BOOKED? (ledger `2026-09-25-seller-booking-mode-prompt`)
 *
 * The seller booking-mode prompt asks every seller whose live listing resolves its mode by
 * default to pick Instant or Request, BEFORE checkout starts refusing request-mode lines (PR
 * #1101, held until enough listings are instant). Delegates to `resolveBookingModeWithProvenance`
 * and never re-decides the mode (§18 rule 1). Two provenances count as a choice:
 *   • `listing_declared` — the seller set this listing's own `booking_mode` (incl. `hidden`).
 *   • `account_declared` — the owner's account flag is a real boolean. TRUE is a choice of
 *     Instant; FALSE is a choice of Request (decision-maker ruled 2026-09-26, ledger
 *     `2026-09-26-instant-false-is-request`, overriding this function's first reading that a
 *     stored false was indistinguishable from "never asked").
 * Only `platform_default` — no provider form row, or a NULL flag — is undecided (§13: nobody
 * answered). Provenance itself is unchanged: this answers the prompt's narrower question, not
 * "where did the mode come from".
 */
export function isBookingModeChosen(
  stored: string | null | undefined,
  accountInstantBooking: boolean | null | undefined,
): boolean {
  const { provenance } = resolveBookingModeWithProvenance(stored, accountInstantBooking);
  return provenance !== "platform_default";
}

// Experience themes (migration 409, ledger `2026-10-23-experience-themes`).
// Admin-edited catalog. A listing's theme_id points here. NULL on the listing
// means untagged — no backfill. active NULL or true is listed; false is hidden.
// No DEFAULT, no CHECK. The unique slug index is declared so publish does not drop it.
export const experienceThemes = pgTable("experience_themes", {
  id: varchar("id").primaryKey(),
  slug: varchar("slug", { length: 80 }).notNull(),
  label: varchar("label", { length: 120 }).notNull(),
  sortOrder: integer("sort_order"),
  active: boolean("active"),
}, (table) => ({
  slugKey: uniqueIndex("experience_themes_slug_key").on(table.slug),
}));

export const providerServices = pgTable("provider_services", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  serviceName: varchar("service_name", { length: 255 }).notNull(),
  shortDescription: varchar("short_description", { length: 150 }),
  description: text("description"),
  // consultation, planning, action, concierge, experience, specialty.
  // concierge is a per-trip listing. Existing rows are not rewritten.
  serviceType: varchar("service_type", { length: 50 }).default("planning"),
  categoryId: varchar("category_id").references(() => serviceCategories.id, { onDelete: "set null" }),
  subcategoryId: varchar("subcategory_id").references(() => serviceSubcategories.id, { onDelete: "set null" }),

  // Pricing
  price: decimal("price", { precision: 10, scale: 2 }),
  priceType: varchar("price_type", { length: 20 }).default("fixed"), // fixed, variable, custom_quote, hourly, package_tiers, per_event, range, per_person
  priceBasedOn: varchar("price_based_on", { length: 100 }),
  // Structured pricing tiers: [{label, price, unit, description}] — used when priceType="package_tiers"
  pricingTiers: jsonb("pricing_tiers"),
  
  // Delivery
  deliveryMethod: varchar("delivery_method", { length: 50 }).default("pdf"), // canonical: deliveryMethodEnum — DB CHECK enforced since migration 109
  deliveryTimeframe: varchar("delivery_timeframe", { length: 100 }), // "24-48 hours", "same-day", etc.
  // SS-6 (docs/DECISIONS.md ruling 69 disposition 9, migration 199): the language(s) the service is
  // DELIVERED in — a purchasable attribute in the launch market, and a thing providers previously
  // could not state at all. Typed to match `local_expert_forms.languages` (jsonb string array)
  // rather than inventing a shape. DELIBERATELY no default: NULL = never captured (render NOTHING,
  // never a presumed "English" — §13), `[]` = deliberately cleared. This is NOT ruling 60's chrome
  // (A) or content (B) translation; it is the third question those two do not ask.
  deliveryLanguages: jsonb("delivery_languages").$type<string[]>(),
  revisionsIncluded: integer("revisions_included").default(0),
  includesExpertNotes: boolean("includes_expert_notes").default(false),
  
  // Capacity & Scheduling
  maxConcurrentBookings: integer("max_concurrent_bookings"),
  leadTimeHours: integer("lead_time_hours").default(24),
  location: varchar("location", { length: 255 }).default("Unknown"),
  availability: jsonb("availability").default([]),

  // Logistics
  meetingPoint: text("meeting_point"), // Where client meets provider (address / description)
  pickupAvailable: boolean("pickup_available").default(false), // Provider offers pickup
  pickupAddress: text("pickup_address"), // Starting pickup location
  serviceRadius: integer("service_radius"), // km radius provider covers
  // SS-4 (docs/DECISIONS.md ruling 69 disposition 9, migration 199): how far the provider travels
  // TO COLLECT a traveler — a genuinely different number from `serviceRadius` above ("how far I
  // travel to work"). Until this column existed, the wizard rendered BOTH labels and wrote BOTH
  // into `service_radius`, so typing one changed the other. NEVER-CLOBBER: `serviceRadius` keeps
  // its stored value with no backfill, and NULL here means "not set" — never 0, never a copy (§13).
  pickupRadiusKm: integer("pickup_radius_km"),
  // Does the provider transport the traveler during/from the meeting point?
  // 3-value so "not applicable" (remote/self-guided) is distinct from an explicit "no transport".
  // DB CHECK enforced in migration 119. Default not_applicable so grandfathered rows make no claim.
  transportProvided: varchar("transport_provided", { length: 20 }).default("not_applicable"), // yes, no, not_applicable
  // ══ Gap #13's last two rows (ledger 2026-08-16-bring-access, migration 228) ═══════════════════
  // The ratified mock's traveler read-out draws nine rows; seven had columns and render (lane M3).
  // These two did not exist anywhere, so the flow never asked and nothing could render them — the
  // INVERSE of the class T-REP audited (collected-and-never-read became drawn-and-never-collected).
  // Free text in the HOST'S OWN WORDS. `accessNotes` is deliberately NOT a checklist of certified
  // attributes and NOT the traveler-side `trip_participants.accessibility_needs`/`mobility_level`
  // (a different person's answer): no accessibility STANDARD is claimed on the host's behalf, which
  // the traveler surface states out loud. Additive-nullable, NO DB CHECK (migration-181/195
  // posture — publish-trap avoidance). NULL = never answered ⇒ the row is OMITTED everywhere (§13),
  // never rendered as "nothing to bring" or "no access notes", which are claims only a host can make.
  whatToBring: text("what_to_bring"),
  accessNotes: text("access_notes"),

  // Content logistics envelope (migration 166, QA_PUNCH_LIST item 20) — the one logistics field
  // with no prior home: meetingPoint/pickupAddress cover arrival, nothing structurally captured
  // departure. Additive nullable, no DB CHECK. NULL = never captured (§13, not "no drop-off").
  dropOffPoint: text("drop_off_point"),
  // Neighborhood tag (v2 spec §5.1) — soft reference into city_neighborhoods.slug.
  neighborhood: varchar("neighborhood", { length: 100 }),

  // ══ D7 service_logistics capture (docs/DECISIONS.md ruling 62, migration 195) ═══════════════
  // CAPTURE-ONLY by ruling: nothing here has a consumer yet (no transport resolver, no
  // fundamentals check, no pricing/matching read). Every column is additive-nullable with NO DB
  // CHECK — NULL means "the provider never told us", never a fabricated default (§13).
  //
  // AUDIT — what this block deliberately REUSES instead of duplicating (ruling 62 asked for a
  // field set; these members of it already exist on this table and are NOT re-added):
  //   lead-time hours          → `leadTimeHours` above (integer, default 24)
  //   pickup radius            → `serviceRadius` above (integer km; the amendment's radius arm)
  //   pickup route             → `service_route_points` (ruling 22, migration 192)
  //   meeting point / pickup / drop-off → `meetingPoint`, `pickupAvailable`, `pickupAddress`,
  //                              `dropOffPoint`
  //   concurrency cap          → `maxConcurrentBookings` above
  //   turnaround copy          → `deliveryTimeframe` above (free text; NOT a duration — see below)
  //   confirmed pin            → `latitude`/`longitude`/`locationPrecision` above
  //   per-group vs per-person  → `priceType` above already carries `per_person` alongside
  //                              `fixed`/`per_event` (per-group), so the group-handling flag
  //                              ruling 62 listed IS already expressible — no new column.
  //   cancellation refund tiers → `cancellationPolicyType` (a REFUND policy; distinct from the
  //                              reschedule window captured by `changeCutoffHours` below)
  transportProvision: varchar("transport_provision", { length: 30 }), // transportProvisionEnum
  // Migration 482: the traveler-facing transport line. Nullable, no DEFAULT, no CHECK, no backfill; values are
  // transportStateEnum / transportPickupTypeEnum, enforced in insertProviderServiceSchema. NULL = not stated.
  transportState: varchar("transport_state", { length: 20 }),
  transportPickupType: varchar("transport_pickup_type", { length: 20 }),
  transportNote: text("transport_note"),
  transportPickupPlace: text("transport_pickup_place"),
  pickupCoverageMode: varchar("pickup_coverage_mode", { length: 20 }), // pickupCoverageModeEnum
  // Temporal shape. `deliveryTimeframe` is free-text turnaround copy ("24-48 hours") and can't be
  // arithmetic'd, so a structured duration genuinely had no home on this table (the
  // `duration_minutes` that exists elsewhere is on `itinerary_items`, a different row entirely).
  durationMinutes: integer("duration_minutes"),
  bufferMinutes: integer("buffer_minutes"), // setup//teardown minutes to keep free around a booking
  earliestStartTime: varchar("earliest_start_time", { length: 5 }), // "HH:MM", local wall clock
  latestStartTime: varchar("latest_start_time", { length: 5 }),     // "HH:MM", local wall clock
  serviceTimezone: varchar("service_timezone", { length: 64 }),     // IANA id, e.g. "Asia/Tokyo"
  // Booking constraints.
  partySizeMin: integer("party_size_min"),
  partySizeMax: integer("party_size_max"),
  // Capacity-step "Seating" (migration 239). App-enforced 'private'|'shared' (no DB CHECK —
  // migration-181/195/228 posture, avoids the publish-time CHECK trap); NULL = never answered ⇒
  // OMITTED on the traveler surface (§13), never rendered as a guessed default. Owner-authored
  // descriptive content (no amount/identity/rate/grant), so §19's strip does not apply.
  seating: varchar("seating", { length: 16 }),
  changeCutoffHours: integer("change_cutoff_hours"), // reschedule window (NOT the refund policy)

  // ══ S9 session/async fields (docs/DECISIONS.md ledger row 102, migration 212) ════════════════
  // Ratifies docs/briefs/WAVE3_SCHEMA_PROPOSALS.md's S9 section (execution-map Wave 3, Gate G3).
  // Additive nullable, no DB CHECK (app-enforced shape floors in insertProviderServiceSchema,
  // the migration-195/181 posture). NULL = never captured (§13), never a default claim.
  //
  // `joinLink` is a SENSITIVE field — unlike the free-text logistics fields around it, it is NOT
  // safe to read on any public/pre-booking surface. It is the provider's OWN meeting link for a
  // scheduled remote session (call/video — shared/service-fundamentals.ts SESSION_END_METHODS)
  // and is stripped everywhere `serviceFile` (the D3 pdf-deliverable precedent) is stripped, then
  // revealed ONLY to the CONFIRMED traveler + the owning provider — mirroring the
  // `GET /api/service-bookings/:id/deliverable` gate (booking.travelerId === session user AND
  // booking.status === 'confirmed', never 'payment_pending', §15b). A PENDING advisor's read
  // grant (§12) does NOT extend to this field (ballot ruling, ledger row 102 S9).
  joinLink: text("join_link"),
  // `responseWindowHours`/`scopeStatement` are async (async_messaging/voice_notes) fields: the
  // promised response time and an SLA/promise statement distinct from `whatIncluded` (marketing
  // copy). Both are ordinary public pre-purchase info (like earliestStartTime/serviceTimezone
  // above) — DESCRIPTIVE ONLY. Neither feeds shared/service-fundamentals.ts's completionRuleFor
  // (unchanged — async_messaging/voice_notes already route to 'provider_declared') or
  // server/services/booking-completion.service.ts, which this lane does not touch.
  // A concierge listing reuses responseWindowHours for its own reply window. No second column.
  responseWindowHours: integer("response_window_hours"),
  scopeStatement: text("scope_statement"),

  // ══ Deposits / partial payments — CONFIG (Lane 7, docs/DECISIONS.md ruling 72, migration 200) ══
  // PROVIDER OPT-IN PER LISTING: no listing takes a deposit unless `depositEnabled` is on and a
  // percentage OR a flat amount is set. These are ordinary owner-authored LISTING facts, like
  // `price`/`serviceRadius` beside them — the provider's OWN business config on their OWN listing,
  // read server-side at checkout to derive the amount-due-now (§14). They are NOT a platform
  // fee/commission rate (§8/§18 do not apply: nothing here multiplies a platform take or selects a
  // fee band), and are named so the fee gate cannot misread them. All additive-nullable, app-layer
  // vocabulary in insertProviderServiceSchema, no DB CHECK (publish-trap posture).
  depositEnabled: boolean("deposit_enabled").default(false),
  depositType: varchar("deposit_type", { length: 20 }),          // depositTypeEnum: 'percentage' | 'flat'
  depositPercentage: integer("deposit_percentage"),               // e.g. 30 = collect 30% of the line total now
  depositFlatAmount: decimal("deposit_flat_amount", { precision: 10, scale: 2 }), // flat dollars collected now

  // ══ Per-listing card display options (Catalog+Distribute ruling 74/75, lane C3, migration 202) ══
  // The provider's own "Card shows" choices, rendered on the shared traveler OfferingCard in Catalog
  // Preview AND on the public storefront. DISPLAY PREFS, not §14/§18/§19 fields — no amount, identity
  // or rate — so they are legitimately client-settable (owner-gated on POST/PATCH like `price`) and
  // are NOT stripped. `showPrice` DEFAULTs true so every row is concrete without a backfill: false ⇒
  // the card hides the price and shows an honest "Enquire for pricing" affordance (allowed for ALL
  // services, ruling 74 res. A — never a blank or a fake "$0", §13). `bookingMode` is nullable (app-
  // enforced bookingModeEnum, NO DB CHECK — publish-trap posture): NULL = unset ⇒ resolved at read
  // time from the account `service_provider_forms.instantBooking` by `resolveBookingMode`.
  showPrice: boolean("show_price").default(true),
  bookingMode: varchar("booking_mode", { length: 20 }), // bookingModeEnum: 'instant' | 'request' | 'hidden'

  // Can this service serve as a day's fixed point? Mirrors the `itinerary_items`/`temporal_anchors`
  // anchor vocabulary. CAPTURE ONLY — no scheduler reads it yet.
  canAnchor: boolean("can_anchor"),

  // ══ Travel surcharge — CONFIG (ruling 81, lane B1, migration 205) — §14 money lane ══════════════
  // Provider-chosen `surchargeMode` (surchargeModeEnum none|flat|zones|per_km, app-enforced in
  // insertProviderServiceSchema, NO DB CHECK — publish-trap posture) + the config the chosen mode
  // needs. These are owner-authored LISTING config (no fee_bands, §8), NOT §18 rates: nothing here
  // multiplies a platform take or selects a fee band, so they are legitimately client-settable (like
  // `serviceRadius`/deposit config) and NOT stripped. But the resulting CHARGE is derived SERVER-SIDE
  // at checkout from these + the traveler's confirmed pickup (server/services/travel-surcharge.service.ts),
  // never from req.body (§14). NEVER-CLOBBER (ruling 62): switching the mode preserves the other
  // modes' config. All additive-nullable, no DB CHECK. Column named `surcharge_flat_amount`/
  // `surcharge_per_km` (not a bare `amount`/`rate`) so the fee gate cannot misread them — the same
  // naming care the deposit config uses. `surchargeMaxKm` doubles as BOOKING ELIGIBILITY: a confirmed
  // pickup beyond it cannot book (refused BEFORE any charge). Declared here per the publish-trap rule.
  surchargeMode: varchar("surcharge_mode", { length: 20 }).default("none"), // surchargeModeEnum
  surchargeFlatAmount: decimal("surcharge_flat_amount", { precision: 10, scale: 2 }), // flat mode: dollars added when pickup is outside the radius
  surchargePerKm: decimal("surcharge_per_km", { precision: 10, scale: 2 }),           // per_km mode: dollars per straight-line km from the pin
  surchargeMaxKm: integer("surcharge_max_km"),                                        // outer bound / booking-eligibility ceiling ("won't travel beyond X km")

  // Product Builder shape (§17, migrations 151+153) — NULL = single service (every pre-151
  // row), 'bundle' = a bundle row whose components live in bundle_components, 'property' = an
  // accommodation listing, 'property_room' = a bookable room-type child of a property.
  // Additive nullable, app-layer values, no DB CHECK (the migration-129 posture).
  productShape: varchar("product_shape", { length: 20 }),

  // Property rung (§17, migration 153). pricingUnit: NULL = flat price (every existing row),
  // 'per_night' = price is a nightly rate — charge = nights × rate, server-derived (§14).
  // 'per_trip' is the concierge listing unit (CN-1). The route refuses it unless the live
  // service type is concierge. No backfill, and checkout math is unchanged.
  // parentServiceId: room-child → parent property self-FK, ON DELETE RESTRICT (a property
  // can't be deleted while rooms exist — the bundle-components posture). Both additive
  // nullable, no DB CHECK.
  pricingUnit: varchar("pricing_unit", { length: 20 }),
  // Locked Decision 56 (ledger `2026-09-25-price-basis`, migration 325): is a place-anchored
  // listing's price PER PERSON (`per_person` — the cart's seat rule, units follow the party) or for
  // the WHOLE BOOKING (`per_booking`)? Additive nullable, NO DEFAULT, NO DB CHECK (publish-trap
  // posture), NO BACKFILL; the value set is app-enforced ONCE in `shared/price-basis.ts`.
  // **NULL = never stated ⇒ read as PER BOOKING** (`effectivePriceBasis`) — a fixed price is never
  // multiplied by a head-count nobody said it scaled with (§13). NEVER ADMITTED BY THE GENERIC BODY
  // (§19): `.omit()`'d from `insertProviderServiceSchema` below and re-admitted by the pick-based
  // `providerServicePriceBasisSchema`. A PRICING setting ⇒ a SAFE edit under §23 (applies live).
  priceBasis: varchar("price_basis", { length: 20 }),
  parentServiceId: varchar("parent_service_id").references((): AnyPgColumn => providerServices.id, { onDelete: "restrict" }),

  // S8 property builder (Gate G2, migration 211, docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger
  // row 102). check_in_time/check_out_time: "HH:MM" wall clock, same shape as
  // earliestStartTime/latestStartTime above. house_rules: property-level ONLY — a room never
  // carries its own (absolute inheritance, the same posture as the pin below: no per-room
  // override). amenities: string array, the deliveryLanguages precedent (§13) — NULL = never
  // captured (every pre-211 row), [] = deliberately cleared; the two states must not collapse.
  // All three ride the EXISTING POST/PATCH /api/provider/services + insertProviderServiceSchema
  // (not money/identity/rate fields, §14/§18/§19 do not apply) — no new endpoint. Additive
  // nullable, no DB CHECK (app-enforced HH:MM regex + amenities shape live on the zod schema
  // below, the migration-195/199 posture).
  checkInTime: varchar("check_in_time", { length: 5 }),
  checkOutTime: varchar("check_out_time", { length: 5 }),
  houseRules: text("house_rules"),
  amenities: jsonb("amenities").$type<string[]>(),
  // Ruling 112 Q6 (migration 214): minimum stay in nights, property/property_room by convention
  // (editor renders it only for property shapes; app-enforced ≥1, no DB CHECK). NULL = never
  // captured — never a guessed 1-night default (§13).
  minStayNights: integer("min_stay_nights"),

  // Ruling 115 (migration 216): the language the listing's ORIGINAL content is written in
  // ('en' | 'ja' — the shipped content locales, app-enforced, no DB CHECK). NULL = pre-216 row =
  // English (ruling 60's original assumption, so NULL→en is a fact, not a guess). Owner-declared
  // on the wizard ("I'm writing this in") — content metadata, not a §14/§18/§19 field. Drives
  // which locales are translation TARGETS and the truthful "shown in <language>" fallback label.
  sourceLocale: varchar("source_locale"),

  // Ruling 112 Q8 (migration 215, CLAUDE.md §23): the edit-split pending-changes rail. NEVER
  // client-settable (§19): .omit()'d from insertProviderServiceSchema below AND stripped in
  // storage.create/updateProviderService; written only by the PATCH handler's server-side field
  // split and the admin apply/discard writers. pending_changes holds the identity-field patch
  // awaiting review; edit_review_status is NULL | 'pending' (app-enforced, no CHECK).
  pendingChanges: jsonb("pending_changes").$type<Record<string, unknown>>(),
  editReviewStatus: varchar("edit_review_status"),

  // Logistics — pickup intent (migration 238). Provider's declared intent to collect travelers
  // and return them at the end. Additive boolean, default false. NULL-safe: false = not offered,
  // true = offered. No DB CHECK — additive-nullable posture (migration-195 convention).
  // Captured only; no transport resolver reads it yet.
  collectsAndDrops: boolean("collects_and_drops").default(false),

  // Content location normalization (Lane A Phase 1, migration 129) — additive nullable coordinate
  // columns. Backfilled from city_neighborhoods centroids where the neighborhood slug resolves;
  // NULL when unresolvable (NULL is the honest state — no city-center fallback). NOT read by the
  // coverage/upsell engine for pricing/matching. No DB CHECK (additive-nullable only).
  // location_precision intended values: 'neighborhood_centroid' | 'exact'.
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  city: varchar("city"),
  locationPrecision: varchar("location_precision"),

  // What's Included & Requirements
  whatIncluded: jsonb("what_included").default([]), // Array of strings: ["3 hours shooting", "50+ edited photos"]
  requirements: jsonb("requirements").default([]), // What provider needs from traveler
  faqs: jsonb("faqs").default([]), // [{question, answer}]
  
  // Media
  serviceImage: text("service_image"), // Cover image URL
  // D3 (docs/briefs/SERVICE_FUNDAMENTALS_DECISIONS.md): the artifact-delivery deliverable
  // (pdf listings only — shared/service-fundamentals.ts isArtifactDelivery). Owner-gated
  // write (same session/ownership check as serviceImage on POST/PATCH /api/provider/services
  // — not a privileged §14/§18/§19 field, so no allowlist/omit needed there). NEVER select
  // this column into a public/non-owner read — see the D3 leak-prevention audit; the one
  // sanctioned reveal is GET /api/service-bookings/:id/deliverable (server/routes.ts), gated
  // on a confirmed booking belonging to the session user.
  serviceFile: text("service_file"), // File URL
  // D8 artifact-timer delivery clock (ruling 63, executed by ruling 66; migration 196). Stamped
  // by the deliverable UPLOAD path only. `deliveredAt` for a pdf booking is
  // max(booking.confirmedAt, this) — the moment the entitlement first became satisfiable. NULL =
  // never recorded (every pre-196 row, and every legacy pasted-URL deliverable) ⇒ the
  // UNDOWNLOADED auto-complete arm is skipped with a stated reason, never guessed (§13). The
  // downloaded arm rides deliverable_downloads and is unaffected. Declared here per the
  // publish-trap rule — a column only in migration SQL is dropped by the deploy push.
  deliverableUploadedAt: timestamp("deliverable_uploaded_at"),
  // D-40 (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`; punchlist D-40 = option A,
  // hybrid sub-question = YES). A `hybrid` listing MAY DECLARE ONE ARTIFACT DELIVERABLE that takes
  // D-6 traveler acceptance on its own WHILE THE BOOKING KEEPS D-7 COMPLETION
  // (`docs/design/EXPERT_ACCEPTANCE_BRIEF.md` Part II §10). Free text naming that one artifact —
  // deliberately NOT a boolean, because a boolean beside a NULL is two ways to say nothing and a
  // reader then has to guess which was meant (the LD 31 empty-array reasoning).
  //
  // §13: NULL = NOT DECLARED ⇒ the hybrid booking is pure D-7 and NO acceptance affordance exists.
  // It is never rendered as "no artifact", which is a claim only the seller can make. Additive
  // nullable, NO DEFAULT and NO DB CHECK (publish-trap posture); declared here per the deploy-push
  // durability rule.
  //
  // GATES NOTHING ABOUT MONEY, and that is the ruling's load-bearing half: accepting or revising
  // the declared artifact records `service_bookings.accepted_at` and `booking_revision_requests`
  // rows and moves no completion, no mint and no payout timing. The booking keeps
  // `service_date_timer`.
  //
  // NEVER ADMITTED BY THE GENERIC BODY (§19): `.omit()`'d from `insertProviderServiceSchema` below
  // and re-admitted by the pick-based `providerServiceDeclaredArtifactSchema`, because under a
  // denylist a freshly-added column is client-settable BY DEFAULT. It is an IDENTITY edit under
  // CLAUDE.md §23 (`shared/edit-split.ts`) on an APPROVED listing — adding an acceptance obligation
  // changes what a buyer is committing to — and that split stays decided ONLY in the PATCH handler.
  declaredArtifactDeliverable: text("declared_artifact_deliverable"),
  
  // Status & Analytics
  status: varchar("status", { length: 20 }).default("active"), // active, paused, draft
  formStatus: varchar("form_status", { length: 50 }).default("pending"), // For approval workflow

  // Approval workflow (consolidated from expert_custom_services in 0007)
  approvalStatus: varchar("approval_status", { length: 20 }).default("submitted"), // draft, submitted, approved, rejected — F2: born submitted, never born-approved (migration 111)
  cancellationPolicy: text("cancellation_policy"), // free-text detail, e.g. "Full refund if cancelled 48h before"
  // X1 (migration 144): structured policy TYPE — cancellationPolicyTypeEnum. Additive nullable,
  // no DB CHECK (app-enforced vocabulary). NULL = not yet declared by the owner (honest default).
  cancellationPolicyType: varchar("cancellation_policy_type", { length: 30 }),
  leadTime: varchar("lead_time", { length: 50 }),
  deliverables: jsonb("deliverables").default([]),
  experienceTypes: jsonb("experience_types").default([]),
  galleryImages: jsonb("gallery_images").default([]),
  submittedAt: timestamp("submitted_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  rejectionReason: text("rejection_reason"),

  isFeatured: boolean("is_featured").default(false),
  bookingsCount: integer("bookings_count").default(0),
  totalRevenue: decimal("total_revenue", { precision: 10, scale: 2 }).default("0"),
  averageRating: decimal("average_rating", { precision: 3, scale: 2 }),
  reviewCount: integer("review_count").default(0),
  // D0 (fee-ledger lane, ruled 2026-08-06 — migration 178): `fee_bands` is authoritative, reached
  // through ONE resolver. This column stops being "the final override" it was at
  // payments.routes.ts:826/877/1090 — the mechanism behind audit C2/Q9, where a stale per-service
  // snapshot outranked band resolution so an admin band edit could not change what a service
  // charged (ruling 32's defeated proof).
  //
  // The hardcoded "0.75" DEFAULT is DELETED: it was a fee literal (ruling 32) that silently became
  // the charged rate whenever derivation was unavailable. NULL now means "no override — ask the
  // resolver", and migration 178 backfills every pre-existing row to NULL rather than freezing a
  // computed rate into it (a fresh snapshot would go stale on the next band edit, re-creating the
  // defect). Whether the column is retired outright or kept as a derived cache is Phase 1A's
  // remaining call; either way it is never the first operand again.
  revenueShareRate: decimal("revenue_share_rate", { precision: 4, scale: 2 }),

  // Content-affinity tags — canonical slugs indicating which traveller contexts
  // surface this service. e.g. ['hotel_arrival','photo_shoot'].
  // Empty array → system falls back to serviceType inference in content-matching.service.
  contentAffinityTags: text("content_affinity_tags").array().default([]),

  // Per-category dynamic attributes (jsonb, data-driven fields per category_field_schema)
  categoryAttributes: jsonb("category_attributes"),

  // GONE: `expertOfferingTypeId` (the migration-057 uuid FK) was DROPPED by migration 296, ledger
  // `2026-09-15-offering-key-id-drop` — lane 2 of the ruling lane 1 recorded as
  // `2026-09-12-offering-key-is-canonical`. `expertOfferingTypeKey` below names the SAME offering
  // and is CANONICAL, because the offering catalogs are read BY KEY. Do not re-add the uuid: a
  // second column for one fact is the derivation-drift class §18 rule 1 names, and a declaration
  // here is what the Replit deploy push acts on (an object this file declares is created, one it
  // does not is dropped — the deploy-push durability rule cuts both ways).
  // THE LISTING'S OWN EXPERT OFFERING, BY KEY (migration 292, ledger
  // `2026-09-12-listing-names-its-expert-offering`; punchlist D-13 answered, V-12 closed). The
  // THIRD FK of migration 107's shape — → `expert_offering_types.offering_type_key`, ON DELETE
  // SET NULL — so a LISTING says what it sells instead of the platform inferring it from the
  // owner's ACCOUNT role (which OC-A4 rightly refuses to do). `impactClassFor` reads the expert
  // catalog BY KEY and this is that key; it already rules the precedence (expert key first,
  // provider category second) and no second precedence rule exists anywhere.
  // NOT a merge of the two catalogs (§4) and not a new service table (the FAQ): a listing carries
  // an expert key or a `service_categories.category_key`, never a blended vocabulary.
  // IT IS THE KEY, NOT THE ID, AND THAT WAS THE POINT: the migration-057 uuid link that used to
  // sit above was one the offering CATALOGS cannot be read by, so it could never answer
  // `impactClassFor`. It is dropped (migration 296); this column is the listing's only statement
  // of what it sells.
  // Additive NULLABLE, NO DEFAULT and NO DB CHECK — THE FK IS THE VALUE-SET CONSTRAINT, which is
  // the publish-trap posture on purpose. NULL = the seller never said (§13): every reader falls
  // back to the category key explicitly and NEVER to a nearest-looking offering, and there is no
  // backfill.
  // NEVER ADMITTED BY THE GENERIC BODY (§19): `.omit()`'d from insertProviderServiceSchema below
  // and re-admitted by the pick-based `providerServiceExpertOfferingSchema`, because under a
  // denylist a freshly-added column is client-settable BY DEFAULT.
  // IT SAYS WHAT IS SOLD, NEVER WHO THE SELLER IS. It is not a credential and grants nothing:
  // Locked Decision 27's verification machinery (`expert_neighborhoods`, `verified_at`) is
  // untouched, and a listing keyed `wedding_planner` claims to sell wedding planning and claims
  // NO verified status. There is deliberately NO ROLE GATE on the write — any owner may name any
  // key the catalog carries, because filing a listing under its owner's role is the inference
  // OC-A4 refuses, and it cuts both ways.
  expertOfferingTypeKey: varchar("expert_offering_type_key", { length: 100 })
    .references(() => expertOfferingTypes.offeringTypeKey, { onDelete: "set null" }),
  // Migration 148 (§17): the provider-side offering linkage — which /earn service_offering_types
  // row this listing IS. Nullable; NULL = created before the offering-first form (identity never
  // captured) — never fabricate a backfill.
  serviceOfferingTypeId: uuid("service_offering_type_id"),

  // Creation provenance (ledger 2026-08-23-provenance-creation, migration 254). WHICH rail
  // created this row — the #1 gap the provenance audit named: a wizard-authored, template-seeded,
  // catalog-cloned, bundle/property/room, and legacy-consolidation row were byte-identical.
  // App-enforced vocabulary, NO DB CHECK (publish-trap rule; additive-nullable):
  //   'wizard' | 'catalog' | 'template' | 'bundle' | 'property' | 'property_room' | 'listing'
  //   | 'admin' | 'seed' | 'migration'. NULL = created before this column (never fabricate a
  // backfill — an honest unknown, §13). `source_ref` is the free-text origin id when one exists
  // (the offering/template id a clone came from, the seed name, the migration file).
  createdVia: varchar("created_via", { length: 24 }),
  sourceRef: varchar("source_ref", { length: 128 }),

  // Migration 409 (ledger `2026-10-23-experience-themes`). One catalog theme.
  // NULL = untagged (existing rows stay NULL; no backfill). ON DELETE SET NULL.
  // Omitted from insertProviderServiceSchema and re-admitted by admitListingTheme
  // (§19). An approved listing stages a change here (IDENTITY_EDIT_FIELDS).
  themeId: varchar("theme_id").references(() => experienceThemes.id, { onDelete: "set null" }),

  // Migration 444 (slice 0, Addendum A v2): a staff approval waiting for the owner's sign-off. Nullable, no
  // DEFAULT/CHECK/FK. approval_status stays `submitted` until the owner confirms through the approve route; an
  // identity edit before sign-off clears the stamp (LD 23). Server-stamped only — omitted from the insert schema.
  staffApprovedAt: timestamp("staff_approved_at"),
  staffApprovedBy: varchar("staff_approved_by"),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Migration 218 — provider-owned service lookups / browse predicate. Declared here per the
  // deploy-push durability rule (publish-time drizzle push drops undeclared indexes).
  psUserIdStatusIdx: index("idx_provider_services_user_id_status").on(table.userId, table.status),
  // Migration 219 — full-text search (weighted tsvector) + trigram similarity for search quality.
  // GIN indexes declared here so publish-time drizzle push does not plan a DROP.
  psFtsIdx: index("idx_provider_services_fts").using(
    "gin",
    sql`(setweight(to_tsvector('english', coalesce(service_name, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B'))`,
  ),
  psNameTrgmIdx: index("idx_provider_services_name_trgm").using(
    "gin",
    sql`service_name gin_trgm_ops`,
  ),
  psThemeIdIdx: index("idx_provider_services_theme_id").on(table.themeId),
}));

// Suggestions from "Other / suggest a theme" (migration 409). A row here is not a
// published theme. Accept may insert experience_themes; it does not set theme_id.
// status NULL = pending. No CHECK, no DEFAULT.
export const experienceThemeSuggestions = pgTable("experience_theme_suggestions", {
  id: varchar("id").primaryKey(),
  label: varchar("label", { length: 120 }).notNull(),
  serviceId: varchar("service_id").references(() => providerServices.id, { onDelete: "set null" }),
  suggestedBy: varchar("suggested_by").references(() => users.id, { onDelete: "set null" }),
  status: varchar("status", { length: 20 }),
  createdAt: timestamp("created_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
});

// Concierge task catalog (migration 426). Admin-edited. A listing picks rows
// in provider_service_concierge_tasks. id is the task key. active NULL or true
// is listed; false is hidden. No DEFAULT, no CHECK. Link-only is derived in
// shared/concierge-tasks.ts (stays and transport), not stored.
export const conciergeTaskKinds = pgTable("concierge_task_kinds", {
  id: varchar("id").primaryKey(),
  label: varchar("label", { length: 120 }).notNull(),
  domain: varchar("domain", { length: 40 }).notNull(),
  sortOrder: integer("sort_order"),
  active: boolean("active"),
});

// Tasks one concierge listing offers, each with an optional cap. NULL cap =
// no cap. ON DELETE CASCADE with the listing. The kind FK is RESTRICT.
// Unique (service_id, task_kind_id) and the service index are declared so
// publish does not drop them.
export const providerServiceConciergeTasks = pgTable("provider_service_concierge_tasks", {
  id: varchar("id").primaryKey(),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  taskKindId: varchar("task_kind_id").notNull().references(() => conciergeTaskKinds.id, { onDelete: "restrict" }),
  cap: integer("cap"),
}, (table) => ({
  serviceKindKey: uniqueIndex("provider_service_concierge_tasks_service_kind_key").on(table.serviceId, table.taskKindId),
  serviceIdx: index("idx_provider_service_concierge_tasks_service_id").on(table.serviceId),
}));

// CN-1e (migration 430): the concierge task log. A task belongs to one concierge engagement (a
// service_bookings row whose listing is service_type 'concierge'). State values live in
// shared/concierge-task-log.ts. No amount or payment column. No DEFAULT, no CHECK: the app sets
// ids and timestamps. Indexes declared so publish does not drop them.
export const conciergeTasks = pgTable("concierge_tasks", {
  id: varchar("id").primaryKey(),
  serviceBookingId: varchar("service_booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  taskKindId: varchar("task_kind_id").notNull().references(() => conciergeTaskKinds.id, { onDelete: "restrict" }),
  title: varchar("title", { length: 200 }).notNull(),
  note: text("note"),
  linkUrl: text("link_url"),
  state: varchar("state", { length: 20 }).notNull(),
  requestedBy: varchar("requested_by").notNull().references(() => users.id),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
  travelerOkAt: timestamp("traveler_ok_at", { withTimezone: true }),
  travelerOkBy: varchar("traveler_ok_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: varchar("resolved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, (table) => ({
  bookingCreatedIdx: index("idx_concierge_tasks_booking_created").on(table.serviceBookingId, table.createdAt),
  bookingKindStateIdx: index("idx_concierge_tasks_booking_kind_state").on(table.serviceBookingId, table.taskKindId, table.state),
}));
export type ConciergeTask = typeof conciergeTasks.$inferSelect;

// CN-1e (migration 430): one row per concierge task state change, written in the same
// transaction as the change. Append-only.
export const conciergeTaskEvents = pgTable("concierge_task_events", {
  id: varchar("id").primaryKey(),
  taskId: varchar("task_id").notNull().references(() => conciergeTasks.id, { onDelete: "cascade" }),
  serviceBookingId: varchar("service_booking_id").notNull(),
  fromState: varchar("from_state", { length: 20 }),
  toState: varchar("to_state", { length: 20 }).notNull(),
  actorType: varchar("actor_type", { length: 20 }).notNull(),
  actorId: varchar("actor_id"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, (table) => ({
  taskCreatedIdx: index("idx_concierge_task_events_task_created").on(table.taskId, table.createdAt),
}));
export type ConciergeTaskEvent = typeof conciergeTaskEvents.$inferSelect;

// === Bundle components (Product Builder §17, migration 151 — ratified join-table decision) ===
// A bundle IS a provider_services row (product_shape='bundle') so the F2 approval queue,
// storefront read-gates, and checkout rails work unchanged; this table links it to its
// component services. component FK is ON DELETE RESTRICT — a service inside a bundle cannot
// be deleted until removed from the bundle (silently vanishing components would change a
// sellable bundle's contents underneath the buyer).
export const bundleComponents = pgTable("bundle_components", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  bundleServiceId: varchar("bundle_service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  componentServiceId: varchar("component_service_id").notNull().references(() => providerServices.id, { onDelete: "restrict" }),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Category Field Schema (admin-configurable per-category dynamic fields) ===

export const categoryFieldSchema = pgTable("category_field_schema", {
  id: uuid("id").primaryKey().defaultRandom(),
  categoryKey: varchar("category_key", { length: 100 }).notNull(),
  fieldKey: varchar("field_key", { length: 100 }).notNull(),
  label: varchar("label", { length: 255 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(), // text | number | select | boolean | url | multiselect
  required: boolean("required").notNull().default(false),
  options: jsonb("options"), // string[] for select/multiselect
  sortOrder: integer("sort_order").notNull().default(0),
  // Category-level pricing hint — same value across all rows for a given category_key.
  // Values: hourly | package_tiers | per_event | fixed | range | per_person
  defaultPriceType: varchar("default_price_type", { length: 30 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqCategoryField: unique("category_field_schema_category_key_field_key_key").on(table.categoryKey, table.fieldKey),
}));

export const insertCategoryFieldSchemaSchema = createInsertSchema(categoryFieldSchema).omit({ id: true, createdAt: true });
export type CategoryFieldSchema = typeof categoryFieldSchema.$inferSelect;
export type InsertCategoryFieldSchema = z.infer<typeof insertCategoryFieldSchemaSchema>;

// === Service Templates (Pre-defined service templates experts can use) ===

export const serviceTemplates = pgTable("service_templates", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  categoryId: varchar("category_id").references(() => serviceCategories.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  shortDescription: varchar("short_description", { length: 150 }),
  description: text("description"),
  serviceType: varchar("service_type", { length: 50 }).default("planning"),
  suggestedPrice: decimal("suggested_price", { precision: 10, scale: 2 }),
  priceRange: jsonb("price_range").default([]), // [min, max]
  deliveryMethod: varchar("delivery_method", { length: 50 }),
  deliveryTimeframe: varchar("delivery_timeframe", { length: 100 }),
  whatIncluded: jsonb("what_included").default([]),
  requirements: jsonb("requirements").default([]),
  usageCount: integer("usage_count").default(0),
  averageRating: decimal("average_rating", { precision: 3, scale: 2 }),
  isActive: boolean("is_active").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Custom Venues (User-added locations) ===

export const customVenues = pgTable("custom_venues", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  experienceType: varchar("experience_type", { length: 50 }),
  name: varchar("name", { length: 255 }).notNull(),
  address: text("address"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  venueType: varchar("venue_type", { length: 50 }).default("custom"),
  notes: text("notes"),
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 2 }),
  imageUrl: text("image_url"),
  source: varchar("source", { length: 20 }).default("custom"),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Legacy Archives (generic durable archive for retired tables with real rows) ===
// Migration 168 (CLAUDE.md Coordination Prevention record): a generic archive for the class of
// problem "a table has zero code consumers but holds real user data, so it can't simply be
// dropped." Declared here per the deploy-push-durability rule -- an UNDECLARED archive table is
// itself the next drop target on a Replit publish, which would defeat the entire point of
// archiving into it. First tenant: `activity_bookings` (dropped by migration 168; its
// `activityBookings` declaration is now removed — step 2 of the two-deploy retirement).
// INCIDENT (Aug 1, 2026, recorded + CLOSED in CLAUDE.md): the archive ran against an
// already-empty table — a drizzle push executed while the declaration-removal (#386) was
// merged un-gated dropped the table before migration 168 could archive it. A live-Stripe
// check later showed the lost row was an UNPAID booking (no captured funds — the account's
// live history holds no such charge), so nothing of financial substance was lost. See the
// CLAUDE.md migration-168 entry for the sequencing lessons.
export const legacyArchives = pgTable("legacy_archives", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceTable: varchar("source_table").notNull(),
  archivedAt: timestamp("archived_at").defaultNow(),
  reason: text("reason"),
  rowData: jsonb("row_data").notNull(),
});

// === Service Bookings ===

export const serviceBookingStatusEnum = ["pending", "confirmed", "in_progress", "completed", "cancelled", "refunded"] as const;

export const serviceBookings = pgTable("service_bookings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  serviceId: varchar("service_id").references(() => providerServices.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").references(() => users.id, { onDelete: "cascade" }),
  providerId: varchar("provider_id").references(() => users.id, { onDelete: "cascade" }),
  contractId: varchar("contract_id").references(() => userAndExpertContracts.id, { onDelete: "set null" }),
  
  // Booking Details
  bookingDetails: jsonb("booking_details").default({}), // Trip dates, preferences, requirements
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  
  // Status & Payment
  status: varchar("status", { length: 30 }).default("pending"),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  platformFee: decimal("platform_fee", { precision: 10, scale: 2 }).default("0"),
  insuranceFee: decimal("insurance_fee", { precision: 10, scale: 2 }).default("0.00"),
  providerEarnings: decimal("provider_earnings", { precision: 10, scale: 2 }),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),

  // ══ Deposits / partial payments — BOOKING STATE (Lane 7, ruling 72, migration 200) ═══════════
  // Mirrors the legacy `bookings` deposit/balance shape additively on THIS (cart-rail) table. A
  // deposit-partial booking lands in status='deposit_paid' (a plain varchar value, no CHECK) —
  // distinguishable BY CONSTRUCTION from a full-paid `confirmed` (deposit_paid has an outstanding
  // balance) and from an unauthorized `payment_pending` claim (deposit_paid carries a stamped PI +
  // deposit_paid=true). `total_amount`/`platformFee`/`providerEarnings` stay the FULL values — the
  // deposit/balance split is the PAYMENT SCHEDULE, not a re-split of the charge, so completion (D8)
  // and earnings math read the full amounts unchanged.
  depositAmount: decimal("deposit_amount", { precision: 10, scale: 2 }),   // charged NOW at deposit checkout (§14 server-derived)
  depositPaid: boolean("deposit_paid").default(false),
  balanceAmount: decimal("balance_amount", { precision: 10, scale: 2 }),   // = (total_amount + platform_fee) − deposit; collected at the SECOND checkout
  balancePaid: boolean("balance_paid").default(false),
  balanceDueAt: timestamp("balance_due_at"),                                // cutoff, derived at checkout from the listing's service date / change window
  // §19a: PI linkage — written ONLY by the shared promotion / balance-authorization paths, never
  // born on the row. Stripped in insertServiceBookingSchema (.omit) and in createServiceBooking.
  stripeDepositIntentId: varchar("stripe_deposit_intent_id", { length: 255 }),
  stripeBalanceIntentId: varchar("stripe_balance_intent_id", { length: 255 }),

  // Visa / specialty service metadata collected during booking intake
  bookingMetadata: jsonb("booking_metadata").default({}),

  // OC-B1 (migration 291, ledger `2026-09-12-offering-contract-snapshot`)
  // THE TERMS THIS BOOKING WAS COMMITTED UNDER. The resolved `OfferingCommerceContract` — or the
  // machine-readable reason it could not be resolved — plus the listing facts that produced it and
  // the listing's cancellation policy type AT THAT MOMENT. Composed server-side at birth by
  // `server/services/offering-contract-snapshot.ts`; §19 — it is NOT in
  // `insertServiceBookingSchema` (below), so no request body can reach it, and nothing in it is
  // client-supplied.
  //
  // NULL = NEVER SNAPSHOTTED, and that is a fact rather than a gap (§13): every row committed
  // before this lane, and every row with no `provider_services` listing behind it (a transport
  // booking references `transport_booking_options`), carries NULL and is read the way it WAS
  // charged — through `travelerChargeForRow`'s own presence-discriminator.
  //
  // DECLARED HERE because the deploy push is authoritative over objects `shared/schema.ts` does not
  // carry; no DEFAULT and no CHECK (publish-trap posture — the vocabularies are app-enforced).
  // Nothing reads it to make a decision in this lane: B1 records, OC-B2 decides.
  offeringContractSnapshot: jsonb("offering_contract_snapshot"),

  // Row 292a (ledger `2026-10-29-provider-payout-block`, migration 416, HELD).
  // The provider-accept snapshot for a booking that had no purchase-time split.
  // Written only inside the same status UPDATE that accepts the booking. NULL = this
  // accept did not snapshot one (accepted before the column, or the purchase-time
  // split was already stored and was not recomputed). No DEFAULT, no CHECK.
  // Omitted from insertServiceBookingSchema and stripped in storage (§19).
  payoutSnapshot: jsonb("payout_snapshot"),

  // Attribution (S4): source vocabulary is direct | link | cross_sell, DERIVED SERVER-SIDE at
  // checkout (payments.routes.ts) — 'link' only when acquisitionRef resolves to a real
  // short_links.code (migration 139). App-enforced, no DB CHECK. acquisitionRef is a soft
  // reference (no FK) so deleting a link never breaks historical attribution.
  source: varchar("source", { length: 30 }).default("direct"),
  crossSellSourceContentId: varchar("cross_sell_source_content_id", { length: 255 }),
  acquisitionRef: varchar("acquisition_ref", { length: 12 }),
  // C3 (migration 145): the availability slot this booking claimed capacity on — stamped only
  // AFTER the atomic bookSlot claim succeeded at checkout. SET NULL on slot deletion; the
  // bookingDetails snapshot keeps the human-readable schedule regardless.
  slotId: varchar("slot_id").references(() => vendorAvailabilitySlots.id, { onDelete: "set null" }),

  // Idempotency: set by the client on checkout; checked server-side before insert.
  // Unique partial index (WHERE NOT NULL) prevents duplicate bookings on retries.
  // The index is DECLARED below — see the note on `sbIdempotencyKeyIdx`; leaving it in
  // migration SQL only is what made it non-durable across publishes.
  idempotencyKey: text("idempotency_key"),

  // Timestamps
  confirmedAt: timestamp("confirmed_at"),
  completedAt: timestamp("completed_at"),

  // ══ D-6 ACCEPTANCE (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`) ═══════════
  // D-24: WHEN THE TRAVELER ACCEPTED THE DELIVERED ARTIFACT. `completed_at` records the MONEY
  // event; this records the ANSWER that caused it. NULL = NEVER ACCEPTED, and every reader OMITS
  // the field rather than rendering "not accepted", which would be a claim about a booking whose
  // completion rule is not an artifact at all (§13).
  //
  // THE ACCEPTANCE DEADLINE IS DELIBERATELY NOT A COLUMN. It is DERIVED from `deliveredAt` plus
  // `acceptanceWindowDays()` (`server/config/completion-windows.config.ts`), the way
  // `resolveCompletionEligibility` already derives `eligibleAt`. A stored end date is a second
  // authority that disagrees with the config the moment the config moves, and it would have to be
  // re-stamped on every re-delivery.
  //
  // §19: `.omit()`'d from `insertServiceBookingSchema` and stripped again in storage. Its one
  // writer is the traveler-gated accept rail (`server/services/booking-acceptance.service.ts` and
  // `completeBooking`'s acceptance arm).
  acceptedAt: timestamp("accepted_at"),
  // D-26: THE PER-BOOKING DELIVERY INSTANT, moved by every re-delivery. The listing's
  // `provider_services.deliverable_uploaded_at` is the LISTING's clock — shared by every buyer —
  // and is the wrong anchor for one traveler's acceptance window; that mismatch is why D-26 exists.
  // NULL = NOTHING WAS DELIVERED ON THIS BOOKING ⇒ no acceptance clock starts and the reason is
  // stated, the way the existing `no_delivery_timestamp` skip already is. Never back-filled from
  // the listing's clock (§13).
  deliveredAt: timestamp("delivered_at"),
  // D-26: THE PER-BOOKING ARTIFACT POINTER. Same value shape as `provider_services.service_file`
  // (an `objstore:`-prefixed managed key, or a legacy pasted URL), so the existing serve rail
  // branches on the stored value exactly as it already does — NO second file store. NULL = no
  // per-booking artifact ⇒ the LISTING's file is the honest FALLBACK, and the serve rail says which
  // one it served. Without this column a revision delivered to one traveler would rewrite the file
  // every other buyer of the listing downloads.
  deliverableFile: text("deliverable_file"),

  // ══ D-7 DECLARED COMPLETION (migration 304, ledger `2026-09-15-d36-d39-completion-declared`) ═══
  // D-36: WHEN THE SELLER DECLARED THE WORK DONE. Under D-7 the seller DECLARES and the traveler
  // then has a stated window to dispute before anything mints; `completed_at` records the MONEY
  // event, which now happens at the window's CLOSE, so nothing on the row recorded the declaration
  // that opened it. This column is that declaration. It is stamped ONCE, inside the same guarded
  // UPDATE that moves `confirmed → completion_declared` (`storage.updateServiceBookingStatus`,
  // `COALESCE(existing, NOW())`), and by nothing else.
  //
  // THE DISPUTE DEADLINE IS DELIBERATELY NOT A COLUMN — the same answer D-24 gives one column up,
  // for the same reason. It is DERIVED from this instant plus `declaredCompletionWindowDays()`
  // (`server/config/completion-windows.config.ts`, a DELEGATION to `holdWindowDays('service_booking')`
  // — never a parallel constant) by the ONE helper in `shared/declared-completion-window.ts`.
  //
  // D-37: this instant is ALSO the anchor of the held earning's `availableAt` when the window's
  // close mints (`availableAtFor('service_booking', completionDeclaredAt)`), so the window is
  // served ONCE, not twice — a NULL anchor keeps today's `now` and today's payout timing.
  //
  // §13: NULL = NEVER DECLARED. Every reader OMITS the field rather than rendering "not declared"
  // on a booking whose rule is a timer or an acceptance. NO BACKFILL: a booking completed under the
  // immediate flip WAS completed. §19: `.omit()`'d from `insertServiceBookingSchema` and stripped
  // again in storage — a row born already declared would look, to the window's close, exactly
  // like one the seller declared.
  completionDeclaredAt: timestamp("completion_declared_at"),

  cancelledAt: timestamp("cancelled_at"),
  cancellationReason: text("cancellation_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // §15 CHECKOUT IDEMPOTENCY — the DB half of the guard, and the reason this declaration
  // exists at all.
  //
  // This index was created by migration 096 and re-asserted by 155, but declared ONLY in
  // migration SQL. Per the CLAUDE.md deploy-push note, publish runs an automatic drizzle-kit
  // push from THIS FILE and is authoritative over objects it does not find declared here —
  // proven by isolating a bare `DROP INDEX "sb_idempotency_key_idx"` in a push plan. That made
  // the index NON-DURABLE in the worst possible way: publish 1 drops it and the (first-time)
  // migration recreates it, but publish 2+ drops it while both migrations are already stamped,
  // so it is never recreated and is silently, permanently gone.
  //
  // It is load-bearing, not belt-and-braces. `/api/checkout` has a SELECT fast-path that two
  // concurrent same-key requests BOTH pass; this unique index is the only thing that makes the
  // loser's insert raise 23505 before any Stripe call. Measured: without it, 3 concurrent
  // same-key checkouts produced 3 REAL STRIPE CHARGES; with it, 1.
  //
  // Safe to declare (verified in BOTH environments before adding, because a UNIQUE the push
  // cannot satisfy fails the deploy and offers the destructive "copy dev over production"
  // option): zero duplicate non-NULL keys in prod or dev, and the live `indexdef` in both is
  // byte-identical to what this emits — same name, same UNIQUE, same partial predicate. Any
  // divergence in name or predicate would make the push DROP and CREATE it on every publish.
  sbIdempotencyKeyIdx: uniqueIndex("service_bookings_idempotency_key_idx")
    .on(table.idempotencyKey)
    .where(sql`${table.idempotencyKey} IS NOT NULL`),
  // Migration 217 — hot-query FK indexes. Declared here (deploy-push durability rule): the
  // publish-time drizzle push drops indexes that exist only in migration SQL. Composites lead
  // with the FK so they also serve bare traveler_id/provider_id lookups (leftmost prefix).
  sbServiceIdIdx: index("idx_service_bookings_service_id").on(table.serviceId),
  sbTravelerIdStatusIdx: index("idx_service_bookings_traveler_id_status").on(table.travelerId, table.status),
  sbProviderIdStatusIdx: index("idx_service_bookings_provider_id_status").on(table.providerId, table.status),
  sbTripIdIdx: index("idx_service_bookings_trip_id").on(table.tripId),
}));

// === Service Reviews ===

export const serviceReviews = pgTable("service_reviews", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  bookingId: varchar("booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(), // 1-5
  reviewText: text("review_text"),
  responseText: text("response_text"), // Provider response
  responseAt: timestamp("response_at"),
  // §06d (ratified Aug 9 2026): ONE public reply by the service owner; write-gated to the
  // listing's owner; rendered traveler-side beside the review; visible to admin
  // review-moderation.
  providerReply: text("provider_reply"),
  providerRepliedAt: timestamp("provider_replied_at"),
  isVerified: boolean("is_verified").default(false),
  // Moderation (REV-MOD)
  status: varchar("status", { length: 20 }).default("pending").notNull(), // pending | approved | flagged | removed
  flagReason: text("flag_reason"),
  moderatedBy: varchar("moderated_by", { length: 255 }),
  moderatedAt: timestamp("moderated_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Migration 217 — declared here per the deploy-push durability rule (see service_bookings note).
  srServiceIdStatusIdx: index("idx_service_reviews_service_id_status").on(table.serviceId, table.status),
  srProviderIdIdx: index("idx_service_reviews_provider_id").on(table.providerId),
}));

// === Review Moderation Logs ===
export const reviewModerationLogs = pgTable("review_moderation_logs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  reviewId: varchar("review_id").notNull().references(() => serviceReviews.id, { onDelete: "cascade" }),
  action: varchar("action", { length: 20 }).notNull(), // approve | flag | remove
  actorId: varchar("actor_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
});

// === FAQ ===

export const faqs = pgTable("faqs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  attachment: text("attachment"), // File URL
  category: varchar("category", { length: 100 }),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Wallets & Credits ===

export const wallets = pgTable("wallets", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  credits: integer("credits").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const creditTransactions = pgTable("credit_transactions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  walletId: varchar("wallet_id").notNull().references(() => wallets.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
  transactionType: varchar("transaction_type", { length: 20 }).notNull(), // "credit" or "debit"
  description: text("description"),
  referenceId: varchar("reference_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Vendors & Coordination ===

export const vendors = pgTable("vendors", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 255 }).notNull(),
  category: varchar("category", { length: 100 }).notNull(),
  description: text("description"),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  website: varchar("website", { length: 500 }),
  address: text("address"),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  rating: decimal("rating", { precision: 3, scale: 2 }),
  priceRange: varchar("price_range", { length: 50 }),
  imageUrl: varchar("image_url", { length: 1000 }),
  status: varchar("status", { length: 30 }).default("active"),
  metadata: jsonb("metadata").default({}),
  // Immutable server-authored creator provenance. Nullable because rows created before this
  // column was introduced have an honestly unknown origin; do not fabricate a backfill.
  createdById: varchar("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const vendorAssignments = pgTable("vendor_assignments", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  vendorId: varchar("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  serviceType: varchar("service_type", { length: 100 }).notNull(),
  status: varchar("status", { length: 30 }).default("pending"),
  notes: text("notes"),
  confirmedAt: timestamp("confirmed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// === Notifications ===

export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // booking_request, booking_confirmed, message_received, review_received, etc.
  title: varchar("title", { length: 255 }).notNull(),
  message: text("message").notNull(),
  relatedId: varchar("related_id", { length: 255 }), // ID of related entity (booking, message, etc.)
  relatedType: varchar("related_type", { length: 50 }), // booking, message, review, contract
  data: jsonb("data"), // Arbitrary payload e.g. { bookingId, serviceName, travelerName, amount }
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  // QA-2 (migration 209): nullable idempotency key for a notification event, shaped
  // `booking:<id>:<event>` (e.g. `booking:abc123:accepted`). NULL for every pre-209 row and every
  // caller that has not opted in (message/review/etc. notifications keep firing exactly as before).
  // A caller writing a durable, at-most-once notification (the booking-status canonical writer)
  // supplies this and relies on the partial UNIQUE index below + ON CONFLICT DO NOTHING so a
  // crash-retry of the SAME transition inserts zero duplicate rows. Declared here AND in migration
  // SQL (publish-trap rule — the migration-155/203 precedent).
  dedupeKey: varchar("dedupe_key", { length: 255 }),
  // Migration 322 (Locked Decision 53 — ledger `2026-09-24-web-push`): the at-most-once PHONE PUSH
  // claim, taken by an atomic conditional before the send (§15). NULL = never claimed; existing rows
  // stay NULL and are never pushed (the sweep only reads recent rows). Server-written only.
  pushClaimedAt: timestamp("push_claimed_at"),
}, (table) => ({
  // Migration 322: the push sweep's "recent, unclaimed" read.
  notificationsPushUnclaimedIdx: index("idx_notifications_push_unclaimed")
    .on(table.createdAt)
    .where(sql`push_claimed_at IS NULL`),
  // Migration 209 (QA-2): partial so legacy NULL rows (and any caller that never opts in) never
  // collide with each other — only two ACTUAL dedupe keys colliding is a conflict.
  dedupeKeyUniq: uniqueIndex("notifications_dedupe_key_uniq")
    .on(table.dedupeKey)
    .where(sql`${table.dedupeKey} IS NOT NULL`),
  // Migration 217 — user-scoped unread reads ordered by recency (deploy-push durability rule).
  notificationsUserReadCreatedIdx: index("idx_notifications_user_id_is_read_created_at").on(table.userId, table.isRead, table.createdAt),
}));

// === Phone push subscriptions (migration 322, Locked Decision 53 — ledger `2026-09-24-web-push`) ===
// One row per browser/device a signed-in person turned phone notifications on for. Written ONLY by
// the session-scoped subscribe rail (§14); `endpoint` is UNIQUE so a re-subscribe replaces its own
// row. A subscription the push service reports gone is deleted by the sender.
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: varchar("user_agent", { length: 300 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastSuccessAt: timestamp("last_success_at"),
  failureCount: integer("failure_count").notNull().default(0),
}, (table) => ({
  pushSubscriptionsEndpointUniq: uniqueIndex("push_subscriptions_endpoint_uniq").on(table.endpoint),
  pushSubscriptionsUserIdx: index("idx_push_subscriptions_user_id").on(table.userId),
}));

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

// === Contact Submissions (landing page / contact page) ===

export const contactSubmissions = pgTable("contact_submissions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 100 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 50 }),
  subject: varchar("subject", { length: 200 }).notNull(),
  message: text("message").notNull(),
  reason: varchar("reason", { length: 50 }), // general, support, partnership, press, feedback
  preferredContactMethod: varchar("preferred_contact_method", { length: 20 }), // email, phone
  source: varchar("source", { length: 50 }).default("contact_page"), // contact_page, landing, footer, etc.
  status: varchar("status", { length: 20 }).default("new"), // new, in_progress, resolved, archived
  assignedAdminId: varchar("assigned_admin_id").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at"),
  responseNotes: text("response_notes"),
  // Ops gap 7 (migration 404): when a submission first got a response. NULL = none recorded; no default.
  firstResponseAt: timestamp("first_response_at"),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertContactSubmissionSchema = createInsertSchema(contactSubmissions).omit({
  id: true,
  createdAt: true,
  resolvedAt: true,
  status: true,
  assignedAdminId: true,
  responseNotes: true,
  firstResponseAt: true,
});
export type ContactSubmission = typeof contactSubmissions.$inferSelect;
export type InsertContactSubmission = z.infer<typeof insertContactSubmissionSchema>;

// === Shopping Cart ===

export const cartItems = pgTable("cart_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
  guestSessionId: varchar("guest_session_id", { length: 64 }),
  serviceId: varchar("service_id").references(() => providerServices.id, { onDelete: "cascade" }),
  customVenueId: varchar("custom_venue_id").references(() => customVenues.id, { onDelete: "cascade" }),
  contentType: varchar("content_type", { length: 20 }),
  contentId: text("content_id"),
  contentMeta: jsonb("content_meta").default({}),
  experienceSlug: varchar("experience_slug", { length: 50 }),
  quantity: integer("quantity").default(1),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  scheduledDate: timestamp("scheduled_date"),
  // C3 (migration 145): the traveler's picked availability slot. Nullable — non-dated services
  // and content items carry no slot. The capacity CLAIM happens at checkout (atomic bookSlot),
  // never at add-to-cart, so an abandoned cart can't hold a slot hostage.
  slotId: varchar("slot_id").references(() => vendorAvailabilitySlots.id, { onDelete: "set null" }),
  // The PROJECTION SOURCE KEY (migration 160, Trip-Canon Lane 1 W2). NULL = this cart row is NOT
  // a projection — a legacy row, a guest add, or a direct add-to-cart. NON-NULL = this row is the
  // materialized projection of one `itinerary_items` row currently in `ready_for_checkout`, owned
  // exclusively by server/services/cart-projection.service.ts (the single writer). The sync module
  // never reads, writes, or deletes a NULL-keyed row, which is what keeps every pre-existing cart
  // consumer byte-identical. ON DELETE CASCADE (not SET NULL — contrast itinerary_items.booking_id):
  // the projection has no independent existence, and an orphan would be uncleanable yet chargeable.
  itineraryItemId: varchar("itinerary_item_id").references(() => itineraryItems.id, { onDelete: "cascade" }),
  notes: text("notes"),
  // Travel-surcharge TRIGGER (ruling 81, lane B1, migration 205). The traveler's CONFIRMED pickup
  // location for this cart line — { address, lat, lng } — captured/confirmed at booking (geocoded
  // client-side via POST /api/geocode, same confirm posture as the meeting pin). NULL = no pickup
  // given ⇒ NO surcharge (§13 — a surcharge is NEVER triggered by an invented/defaulted location).
  // Written owner-gated via PATCH /api/cart/:id; read SERVER-SIDE at checkout/preview to derive the
  // surcharge (§14 — the coords are the traveler's own booking input, like scheduledDate/notes; the
  // AMOUNT is derived server-side from them + the listing config, never off req.body). Additive-
  // nullable jsonb, declared here per the publish-trap rule.
  pickupLocation: jsonb("pickup_location"),
  // Booking-eligibility TRIGGER-INPUT (ruling 83, lane T2, migration 206). The traveler's CONFIRMED
  // party count for this cart line — the input the D7 party-size gate (party_size_min/max on
  // provider_services, migration 195) validates against BEFORE any slot claim or charge. NULL = no
  // party count given ⇒ NO party-size gate (§13 — never gate on a fabricated count; cart_items.quantity
  // is the price-multiplier "number of the service", NOT a party count, so it is deliberately not
  // reused here). Written owner-gated via PATCH /api/cart/:id, read SERVER-SIDE at checkout — a booking
  // input like scheduledDate, never a money field (no amount/rate is derived from it). Additive-nullable
  // integer, declared here per the publish-trap rule.
  partySize: integer("party_size"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Declared here, not only in migration 160: per the CLAUDE.md deploy-push rule the publish-time
  // drizzle push is authoritative over objects absent from THIS file and will DROP an index that
  // exists only in migration SQL — after which the stamped migration never recreates it. This is
  // the sync module's ONLY lookup key ("find the projection row for this item").
  cartItemsItineraryItemIdIdx: index("idx_cart_items_itinerary_item_id").on(table.itineraryItemId),
}));

// === AI Blueprints ===

export const aiBlueprints = pgTable("ai_blueprints", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  eventType: varchar("event_type", { length: 30 }).notNull(),
  destination: varchar("destination", { length: 255 }),
  blueprintData: jsonb("blueprint_data").default({}),
  status: varchar("status", { length: 30 }).default("generated"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userAndExpertContracts = pgTable("user_and_expert_contracts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  // Ownership (migration 157). Until this landed the table had NO principal at all, which is
  // why its two live readers could not be gated — there was nothing to filter on.
  // `earner_id`, not `expert_id`: the counterparty is the owner of the booked service, who may
  // be an `expert` OR a `service_provider`, so the table-name-matching `expert_id` would be
  // false for every provider-owned booking (the role-vocabulary-audit class of error).
  // Nullable by design — a row we cannot attribute stays NULL, and the read gate treats NULL
  // as admin-only rather than showing an unattributable financial artifact to a guessing caller.
  travelerId: varchar("traveler_id").references(() => users.id, { onDelete: "set null" }),
  earnerId: varchar("earner_id").references(() => users.id, { onDelete: "set null" }),
  title: varchar("title", { length: 255 }).notNull(),
  tripTo: varchar("trip_to", { length: 255 }).notNull(),
  description: text("description").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  status: varchar("status", { length: 20 }).default("pending"),
  isPaid: boolean("is_paid").default(false),
  paymentUrl: text("payment_url"),
  attachment: text("attachment"), // URL
  createdAt: timestamp("created_at").defaultNow(),
});

export const submitItineraryFeedbacks = pgTable("submit_itinerary_feedbacks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  contractId: varchar("contract_id").references(() => userAndExpertContracts.id, { onDelete: "cascade" }),
  attachment: text("attachment"), // URL
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  location: varchar("location", { length: 200 }).notNull(),
  status: varchar("status", { length: 10 }).default("pending"), // Enum: feedbackStatusEnum
  createdAt: timestamp("created_at").defaultNow(),
});

export const userAndExpertChats = pgTable("user_and_expert_chats", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  senderId: varchar("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  receiverId: varchar("receiver_id").references(() => users.id, { onDelete: "cascade" }),
  contractId: varchar("contract_id").references(() => userAndExpertContracts.id, { onDelete: "cascade" }),
  message: text("message"),
  attachment: text("attachment"), // URL
  itinerarySubmitId: varchar("itinerary_submit_id").references(() => submitItineraryFeedbacks.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
  readAt: timestamp("read_at"),
});

// WHAT A CONVERSATION IS ABOUT — ledger `2026-09-05-user-id-is-internal`, CLAUDE.md Locked
// Decision 40 (migration 287).
//
// A messaging thread carried no record of WHY it exists, so a storefront enquiry, a question about
// a listing and a thread about a paid booking were the same undifferentiated rows. Contact is now
// addressed by CONTEXT — a handle, a service or a booking — and the address that opened the channel
// is recorded here, which is what lets the platform see pre-service traffic apart from post-service
// traffic.
//
// `conversationId` is the INTERNAL pair id from `buildConversationId` (the two user ids sorted and
// joined), deliberately NOT the public HMAC id: the public id is a keyed projection that must stay
// recomputable from — and rotatable independently of — what is stored.
//
// `contextKind` is `storefront` | `service` | `booking` | `advisor`, APP-ENFORCED by the pick-based
// allowlist below and by CONVERSATION_CONTEXT_KINDS, with NO DB CHECK (the publish-trap posture,
// migrations 181/195/273/275/276/277/279/280/281/282/284).
//
// `advisor` was added by CLAUDE.md Locked Decision 42's D22 amendment (ledger
// `2026-09-05-slip-decisions-d18-d22`) — a PLAN-SCOPED thread between a traveler and the advisor on
// their own plan, whose `contextId` is the `trips.id`. It needed NO MIGRATION, which is the whole
// reason the column carries no CHECK: migration 287 said so in as many words, and D10 said a fourth
// kind would be "a code change and not a publish trap". This is that code change.
//
// NO ROWS = an OLDER thread with no recorded context, and readers say so (§13) — never a guessed
// `storefront`. There is no backfill. Written SERVER-SIDE ONLY (the start rail); no client body
// reaches this table, and the UNIQUE below makes the write idempotent by construction so the
// inserter needs no check-then-insert (§15 — the statement is the guard).
//
// Table + UNIQUE + index are declared HERE per the deploy-push durability rule: an object this file
// does not declare is dropped by the publish-time push and never recreated.
// Lane C ruling 7 (ledger `2026-09-27-blog-reactions-ask`) adds `blog_post` — "Ask the local" on a
// published expert post, `contextId` = the post's `blog_posts.id`. Same posture: a code change, no
// migration, no CHECK.
export const conversationContextKindEnum = ["storefront", "service", "booking", "advisor", "blog_post"] as const;
export type ConversationContextKind = (typeof conversationContextKindEnum)[number];

export const conversationContexts = pgTable("conversation_contexts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  conversationId: text("conversation_id").notNull(),
  contextKind: varchar("context_kind", { length: 20 }).notNull(),
  contextId: text("context_id").notNull(),
  // A user id — INTERNAL by this very ruling, which is why it sits on a row no client body can
  // write and no public payload returns.
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => [
  uniqueIndex("conversation_contexts_unique").on(table.conversationId, table.contextKind, table.contextId),
  index("conversation_contexts_target_idx").on(table.contextKind, table.contextId),
]);
export type ConversationContext = typeof conversationContexts.$inferSelect;

// ALLOWLIST, not a denylist (§19 / #PS18). This table is server-internal — the ONE writer is the
// start rail's context recorder — so the pick set is the whole row minus its server-generated
// parts. Written as a `.pick()` anyway because §19's point is structural: under an `.omit()` a
// column added to this table later would be settable by default the moment anyone ever parses this
// schema from a body, and "nobody parses it from a body today" is exactly the sentence that was
// true of `revenueShareRate`.
export const insertConversationContextSchema = createInsertSchema(conversationContexts).pick({
  conversationId: true,
  contextKind: true,
  contextId: true,
  createdBy: true,
});
export type InsertConversationContext = z.infer<typeof insertConversationContextSchema>;


// === AI Itinerary Optimization ===

// FB-1 step 3: `held` = a paid version that failed the plan check — stored with its findings, never shown or adopted
// (app-enforced value set; the column is text, so no migration).
export const itineraryVariantStatusEnum = ["pending", "generating", "generated", "failed", "selected", "held"] as const;
export const itineraryVariantSourceEnum = ["user", "ai_optimized"] as const;

export const itineraryComparisons = pgTable("itinerary_comparisons", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  userExperienceId: varchar("user_experience_id").references(() => userExperiences.id, { onDelete: "cascade" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }),
  destination: varchar("destination", { length: 255 }),
  startDate: date("start_date"),
  endDate: date("end_date"),
  budget: decimal("budget", { precision: 10, scale: 2 }),
  travelers: integer("travelers").default(1),
  experienceTypeSlug: varchar("experience_type_slug", { length: 50 }),
  status: varchar("status", { length: 30 }).default("pending"),
  selectedVariantId: varchar("selected_variant_id"),
  optimizedAt: timestamp("optimized_at"),
  optimizationPaymentId: varchar("optimization_payment_id", { length: 255 }),
  // WP-C follow-up (docs/briefs/TRIP_SEGMENTATION_DESIGN.md §5b Phase 1, migration 183):
  // recommendation-only output of `proposeSegmentation` (server/services/trip-segmentation.service.ts)
  // for this optimize run — strategy/rationale/segments/unplaced, shown to the traveler. NULL = no
  // recommendation computed (predates the engine's wiring, or the computation failed and was
  // logged-and-omitted per §15b — a segmentation failure must never fail the paid optimize). Never
  // read for a money/ownership decision; no materialization in this wave (no trip_segments, no
  // apply action). Sole writer: server/itinerary-optimizer.ts's generateOptimizedItineraries.
  segmentationProposal: jsonb("segmentation_proposal"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// === Optimization Fee Tiers ===
// CON-A.P2 (FEE-A): keyed by (complexity_tier, event_type). event_type IS NULL = tier-level
// default. Non-null event_type = admin override for that experience type (e.g. wedding $49.99). // fee-literal-ok: schema comment describing band name, fees resolve from config
// is_disabled = "$0=off" semantic per §4.8 — explicit disable, distinct from a $0 price.
export const optimizationFees = pgTable("optimization_fees", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  complexityTier: varchar("complexity_tier", { length: 20 }).notNull(), // simple | standard | complex
  eventType: varchar("event_type", { length: 50 }), // null = tier-level default; non-null = per-event-type override
  priceCents: integer("price_cents").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("USD"),
  isActive: boolean("is_active").notNull().default(true),
  isDisabled: boolean("is_disabled").notNull().default(false), // $0=off per §4.8
  updatedBy: varchar("updated_by", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertOptimizationFeeSchema = createInsertSchema(optimizationFees).omit({ id: true, createdAt: true, updatedAt: true });
export type OptimizationFee = typeof optimizationFees.$inferSelect;
export type InsertOptimizationFee = z.infer<typeof insertOptimizationFeeSchema>;

export const itineraryVariants = pgTable("itinerary_variants", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  comparisonId: varchar("comparison_id").notNull().references(() => itineraryComparisons.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  source: varchar("source", { length: 30 }).default("user"),
  status: varchar("status", { length: 30 }).default("pending"),
  totalCost: decimal("total_cost", { precision: 10, scale: 2 }),
  totalTravelTime: integer("total_travel_time"),
  averageRating: decimal("average_rating", { precision: 3, scale: 2 }),
  freeTimeMinutes: integer("free_time_minutes"),
  optimizationScore: integer("optimization_score"),
  aiReasoning: text("ai_reasoning"),
  sortOrder: integer("sort_order").default(0),
  // Anchor this variant was built around ("build around a location", ledger
  // 2026-08-23-optimizer-anchors; migration 257). Additive-nullable, no CHECK (publish-trap rule):
  // NULL on legacy rows and on a baseline with no traveler pin. AI-variant anchorType ∈
  // {hotel,neighborhood,activity} app-enforced. The baseline "Your Plan" row writes that
  // same kind for a catalog pin, and 'custom' only for a geocoded free-text pin
  // (ledger 2026-10-25-baseline-variant-anchor), and leaves all five null when the
  // traveler chose no pin — never the optimizer's auto anchor. No CHECK.
  // anchorMedianMeters is the phase-0 fit score (median metres to the trip's located stops) — a
  // real figure or NULL, never a fabricated 0 (§13).
  anchorType: varchar("anchor_type", { length: 20 }),
  anchorName: varchar("anchor_name", { length: 200 }),
  anchorLat: decimal("anchor_lat", { precision: 10, scale: 7 }),
  anchorLng: decimal("anchor_lng", { precision: 10, scale: 7 }),
  anchorMedianMeters: integer("anchor_median_meters"),
  // A9 (product map §N2; migration 336; ledger `2026-09-30-a9-run-records`): the optimizer run this
  // version belongs to. Nullable, NO DEFAULT, NO CHECK, NO INDEX, NO BACKFILL — NULL = a version from
  // before the run record existed (§13), never a guessed run. NO FK CONSTRAINT: the link is
  // app-enforced (the migration-336 rule — no FK added to an existing table).
  runId: varchar("run_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

/**
 * A9 — ONE ROW PER AUTHORIZED OPTIMIZER RUN, INSERT-ONLY (product map §N2/§N4; migration 336; ledger
 * `2026-09-30-a9-run-records`). The one writer is `server/services/optimizer-runs.service.ts`, which
 * exposes no UPDATE and no DELETE. A paid run is a money record that OUTLIVES its plan: `trip_id` and
 * `comparison_id` are ON DELETE SET NULL (R196 / `2026-09-28-part2-n4-runs-outlive-plan`). Every column
 * but the id is nullable with NO DB DEFAULT and NO CHECK (publish-trap posture); value sets
 * (`authorization_basis`) are app-enforced. The prompt TEXT is never stored — only its SHA-256.
 */
export const optimizerRuns = pgTable("optimizer_runs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  comparisonId: varchar("comparison_id").references(() => itineraryComparisons.id, { onDelete: "set null" }),
  authorizationBasis: varchar("authorization_basis", { length: 20 }),
  paymentIntentId: varchar("payment_intent_id", { length: 255 }),
  tollRunId: varchar("toll_run_id", { length: 64 }),
  inputSnapshot: jsonb("input_snapshot"),
  modelVersion: varchar("model_version", { length: 100 }),
  promptSha256: varchar("prompt_sha256", { length: 64 }),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at"),
});
export type OptimizerRun = typeof optimizerRuns.$inferSelect;

/**
 * A9 — what happened to a run, APPEND-ONLY child rows written by the rails at the moment each happens
 * (§N2): `adopted_whole` | `adopted_part` | `option_chosen` (`booking_created` is ruled but not yet
 * written — an item does not record which variant item it came from). No DEFAULT, no CHECK; `kind`
 * is app-enforced.
 */
export const optimizerRunOutcomes = pgTable("optimizer_run_outcomes", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  runId: varchar("run_id").references(() => optimizerRuns.id),
  kind: varchar("kind", { length: 30 }),
  variantId: varchar("variant_id"),
  variantItemIds: jsonb("variant_item_ids"),
  setId: varchar("set_id"),
  optionId: varchar("option_id"),
  bookingId: varchar("booking_id"),
  actorId: varchar("actor_id"),
  createdAt: timestamp("created_at"),
});
export type OptimizerRunOutcome = typeof optimizerRunOutcomes.$inferSelect;

export const itineraryVariantItems = pgTable("itinerary_variant_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  variantId: varchar("variant_id").notNull().references(() => itineraryVariants.id, { onDelete: "cascade" }),
  providerServiceId: varchar("provider_service_id").references(() => providerServices.id, { onDelete: "set null" }),
  dayNumber: integer("day_number").notNull(),
  timeSlot: varchar("time_slot", { length: 50 }),
  startTime: varchar("start_time", { length: 20 }),
  endTime: varchar("end_time", { length: 20 }),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  serviceType: varchar("service_type", { length: 50 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  rating: decimal("rating", { precision: 3, scale: 2 }),
  location: varchar("location", { length: 255 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  duration: integer("duration"),
  travelTimeFromPrevious: integer("travel_time_from_previous"),
  isReplacement: boolean("is_replacement").default(false),
  replacementReason: text("replacement_reason"),
  metadata: jsonb("metadata").default({}),
  sortOrder: integer("sort_order").default(0),
  // Migration 343 (step 5): the plan item this stop came from. NULL = no link (older run, or a stop
  // the version added). No DEFAULT/CHECK/index/FK.
  sourceItemId: varchar("source_item_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const itineraryVariantMetrics = pgTable("itinerary_variant_metrics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  variantId: varchar("variant_id").notNull().references(() => itineraryVariants.id, { onDelete: "cascade" }),
  metricKey: varchar("metric_key", { length: 50 }).notNull(),
  metricLabel: varchar("metric_label", { length: 100 }).notNull(),
  value: decimal("value", { precision: 10, scale: 2 }).notNull(),
  unit: varchar("unit", { length: 30 }),
  betterIsLower: boolean("better_is_lower").default(true),
  comparison: varchar("comparison", { length: 50 }),
  improvementPercentage: decimal("improvement_percentage", { precision: 5, scale: 2 }),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Experience Types & Templates ===

// DELETED (ledger `2026-09-03-occasion-vocabulary`): `experienceTypeSlugEnum`. It was declared here
// and referenced NOWHERE — not by a column, a CHECK, a route, a form or a test — so it enforced
// nothing while reading like the platform's occasion vocabulary, and its 21 values had already
// drifted from the 22 the seeder writes (it carried "romance" and "corporate", which no seeded row
// has, and lacked "bachelor-bachelorette" and "sports-event", which every seeded environment does).
// The ONE runtime vocabulary is the `experience_types` table below, read through
// GET /api/experience-types; the translations OUT of it live in `shared/occasions.ts`.

export const experienceTypes = pgTable("experience_types", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 100 }).notNull().unique(),
  slug: varchar("slug", { length: 50 }).notNull().unique(),
  description: text("description"),
  icon: varchar("icon", { length: 50 }), // Lucide icon name
  color: varchar("color", { length: 20 }), // Brand color for this experience
  imageUrl: text("image_url"),
  isActive: boolean("is_active").default(true),
  sortOrder: integer("sort_order").default(0),
  // Logistics Intelligence Fields
  paymentFlowType: varchar("payment_flow_type", { length: 50 }), // group_split, joint, single_payer, multi_stakeholder, individual_with_discount
  paymentComplexity: varchar("payment_complexity", { length: 20 }), // low, medium, high, very_high
  timingComplexity: varchar("timing_complexity", { length: 20 }), // low, medium, high, very_high, extreme
  contingencyLevel: varchar("contingency_level", { length: 20 }), // flexible, important, critical
  typicalGroupSizeMin: integer("typical_group_size_min"),
  typicalGroupSizeMax: integer("typical_group_size_max"),
  typicalDurationMinDays: integer("typical_duration_min_days"),
  typicalDurationMaxDays: integer("typical_duration_max_days"),
  // Hero card configuration — DB-driven (P462)
  headcountLabel: varchar("headcount_label", { length: 50 }),       // singular unit e.g. "guest" | "traveler" | "attendee"
  showOriginCity: varchar("show_origin_city", { length: 10 }).default("optional"), // "hide" | "optional" | "required"
  showKids: boolean("show_kids").default(true),
  locationLabel: varchar("location_label", { length: 100 }),
  heroImage: text("hero_image"),
  contextFields: jsonb("context_fields").default([]),
  // ── Occasion SWITCHES (migration 276, ledger `2026-09-03-occasion-switches`) ────────────────
  // An occasion is a ROW carrying defaults, not a class: stops, an internal schedule and a guest
  // list are three INDEPENDENT capabilities any occasion can need in any combination, which a
  // travel/event/couple class cannot express. Each column is a DEFAULT the traveler can flip from
  // inside the plan — never a lock.
  //
  // ALL NULLABLE, NO DEFAULT and NO DB CHECK, deliberately. The value sets in the comments are
  // APP-enforced (see `experienceTypeSwitchesSchema` below) because a CHECK over a column prod rows
  // can violate fails the Replit deploy push mid-push (CLAUDE.md publish-trap note; migrations
  // 181/195/273 precedent). **NULL means NOT SET** — a reader must fall back to the plain-trip
  // shape EXPLICITLY and say so (§13), never fabricate a `one`/`day`/`off` and present it as this
  // occasion's own answer.
  defaultStops: varchar("default_stops", { length: 10 }),        // "one" | "many" — step 2: one destination vs an ordered stop list
  defaultDuration: varchar("default_duration", { length: 10 }),  // "day" | "range" — step 3: a single date+time vs first/last day
  defaultSchedule: boolean("default_schedule"),                  // step 5 "What's happening" + the step-3 "main moment" anchor + slip grouping
  defaultGuests: boolean("default_guests"),                      // the Guests page, per-event columns, invites, "N attending"
  vocabulary: varchar("vocabulary", { length: 20 }),             // "travelers" | "guests" | "attendees" — step 4's noun, strip chip, slip panels
  defaultVisibility: varchar("default_visibility", { length: 10 }), // "shown" | "hidden" — hidden suppresses Guests/Share/invites (the proposal case)
  // ── Roles an occasion NEEDS (migration 280, ledger `2026-09-04-roles-needed`, CLAUDE.md 31) ──
  // A text[] of `service_categories.category_key` values — the disciplines this occasion typically
  // hires (a wedding: florist / photography / caterer / officiant). A POINTER INTO the existing
  // catalog, never a third vocabulary: the FAQ refuses a new service table and §4 refuses to merge
  // the two offering catalogs; a reference violates neither.
  //
  // Migration 034 is the SOLE authority on the legal values — the only assigner of `category_key`.
  // `scripts/check-roles-needed-reachability.cjs` fails CI on a seeded key 034 does not assign,
  // because an unreachable key renders a hire prompt that resolves to no provider (the same
  // dead-taxonomy-that-looks-live shape `check-category-reachability.cjs` exists for).
  //
  // NULLABLE, NO DEFAULT, NO DB CHECK — publish-trap posture; the set is app-enforced by
  // `experienceTypeRolesSchema` below. **NULL means NOT SET**: the reader OMITS the hire prompt and
  // says why (§13), never "this occasion needs nobody" — a claim only a planner can make. An EMPTY
  // array is deliberately NOT a second empty state.
  //
  // Deliberately NOT a seventh switch: the six above are booleans/enums a traveler flips inside the
  // plan; this is a catalog reference list, and blurring them would invite a CHECK over a text[].
  rolesNeeded: text("roles_needed").array(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const experienceTemplateSteps = pgTable("experience_template_steps", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  experienceTypeId: varchar("experience_type_id").notNull().references(() => experienceTypes.id, { onDelete: "cascade" }),
  stepNumber: integer("step_number").notNull(),
  name: varchar("name", { length: 100 }).notNull(), // "Venue", "Catering", "Photography"
  description: text("description"),
  icon: varchar("icon", { length: 50 }),
  serviceCategories: jsonb("service_categories").default([]), // Links to which service categories apply
  isRequired: boolean("is_required").default(false),
  fields: jsonb("fields").default([]), // Custom form fields for this step
  createdAt: timestamp("created_at").defaultNow(),
});

export const expertExperienceTypes = pgTable("expert_experience_types", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  experienceTypeId: varchar("experience_type_id").notNull().references(() => experienceTypes.id, { onDelete: "cascade" }),
  proficiencyLevel: varchar("proficiency_level", { length: 20 }).default("intermediate"), // beginner, intermediate, expert
  yearsExperience: integer("years_experience").default(0),
  portfolioUrl: text("portfolio_url"),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Expert Service Categories & Offerings (from backend seeder) ===

export const expertServiceCategories = pgTable("expert_service_categories", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 100 }).notNull().unique(),
  isDefault: boolean("is_default").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const expertServiceOfferings = pgTable("expert_service_offerings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  categoryId: varchar("category_id").notNull().references(() => expertServiceCategories.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  isDefault: boolean("is_default").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  // Migration 016: role-scoped templates
  // NULL = shown to all expert roles; array = scoped to listed role(s)
  targetRoles: text("target_roles").array(),
  // NOTE: expertId, externalId, status, submittedAt, reviewedAt, reviewedBy, rejectionReason,
  // duration, deliverables, cancellationPolicy, leadTime, imageUrl, galleryImages, experienceTypes,
  // isActive, categoryName, updatedAt were all dropped in migration 013.
  // All ESO rows are platform templates; expert-owned services live in provider_services.
});


// Expert specializations (Budget, Luxury, Adventure, etc.)
export const expertSpecializationEnum = [
  "budget_travel", "luxury_experiences", "adventure_outdoor", "cultural_immersion",
  "family_friendly", "solo_travel", "food_wine", "photography_tours",
  "honeymoon", "wellness_retreat", "group_travel", "backpacking"
] as const;

export const expertSpecializations = pgTable("expert_specializations", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  specialization: varchar("specialization", { length: 50 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Expert Custom Services ===
// DB table dropped in migration 013 (data migrated to provider_services in 012).
// pgTable definition removed — migration confirmed; Drizzle no longer needs the
// stub to avoid proposing DROP TABLE. Types/Zod schema kept below for storage adapter.

// === Influencer Referral Tracking ===
export const influencerReferralStatusEnum = ["pending", "converted", "paid", "expired"] as const;

export const influencerReferrals = pgTable("influencer_referrals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  influencerId: varchar("influencer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  referralCode: varchar("referral_code", { length: 50 }).notNull(),
  referredUserId: varchar("referred_user_id").references(() => users.id, { onDelete: "set null" }),
  bookingId: varchar("booking_id"), // Can reference contracts or bookings
  status: varchar("status", { length: 20 }).default("pending"), // pending, converted, paid, expired
  commissionRate: decimal("commission_rate", { precision: 5, scale: 2 }).default("10.00"), // Percentage
  commissionAmount: decimal("commission_amount", { precision: 10, scale: 2 }),
  bookingAmount: decimal("booking_amount", { precision: 10, scale: 2 }),
  paidAt: timestamp("paid_at"),
  expiresAt: timestamp("expires_at"),
  metadata: jsonb("metadata").default({}), // Additional tracking data
  createdAt: timestamp("created_at").defaultNow(),
});

// Influencer curated content/collections
export const influencerCuratedContent = pgTable("influencer_curated_content", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  influencerId: varchar("influencer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 100 }), // Food & Drink, Destinations, Tips, etc.
  contentType: varchar("content_type", { length: 50 }).default("guide"), // guide, collection, itinerary, tips
  platform: varchar("platform", { length: 50 }), // instagram, youtube, tiktok, blog
  externalUrl: text("external_url"), // Link to original content
  imageUrl: text("image_url"),
  destinations: jsonb("destinations").default([]), // Cities/countries featured
  experiences: jsonb("experiences").default([]), // Experience types covered
  tags: jsonb("tags").default([]),
  viewCount: integer("view_count").default(0),
  saveCount: integer("save_count").default(0),
  isFeatured: boolean("is_featured").default(false),
  isActive: boolean("is_active").default(true),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// TripContext server persistence (migration 130, Trip-Strip P2/E2; re-keyed by migration
// 161, Trip-Canon Lane 6): mirrors the client sessionStorage trip context for signed-in
// users. A `user_id`-only PK could hold only one row per user, so it could never let
// context follow a SPECIFIC trip once the Trip became the canonical planning container
// (Lane 1) — a user planning two trips at once had their context smeared across both.
// Re-keyed onto a surrogate `id` PK; `tripId` NULL = the legacy "no active trip" row
// (migration 130's original one-row-per-user meaning, preserved verbatim for every
// pre-migration row), non-NULL = a context scoped to that specific trip. The "one row per
// scope" invariant now lives in the two partial unique indexes below rather than the PK,
// because Postgres treats NULL as distinct in a unique index — a bare
// UNIQUE(userId, tripId) would let a user accumulate unlimited legacy rows.
export const tripContexts = pgTable("trip_contexts", {
  // DB-side default is LOAD-BEARING (the shortLinks / ai_cost_tracking posture, NOT the house
  // $defaultFn pattern): this table is written via raw db.execute(sql`…`) which never supplies
  // `id`, so the default must exist in the database itself — and it must be DECLARED here or the
  // deploy push treats it as drift and drops it (the sb_idempotency_key_idx lesson), after which
  // every trip-context PUT would violate NOT NULL.
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  context: jsonb("context").notNull().default({}),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // At most one legacy (tripId IS NULL) row per user — migration 130's original invariant.
  userLegacyUidx: uniqueIndex("trip_contexts_user_legacy_uidx")
    .on(table.userId)
    .where(sql`${table.tripId} IS NULL`),
  // At most one row per (userId, tripId) once trip-scoped.
  userTripUidx: uniqueIndex("trip_contexts_user_trip_uidx")
    .on(table.userId, table.tripId)
    .where(sql`${table.tripId} IS NOT NULL`),
  // Ownership checks / trip-scoped lookups filter by tripId alone.
  tripIdIdx: index("idx_trip_contexts_trip_id").on(table.tripId),
}));

export const userExperiences = pgTable("user_experiences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  experienceTypeId: varchar("experience_type_id").notNull().references(() => experienceTypes.id, { onDelete: "cascade" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  title: varchar("title", { length: 255 }),
  status: varchar("status", { length: 20 }).default("draft"), // draft, planning, confirmed, completed, cancelled
  eventDate: date("event_date"),
  // The EVENT'S OWN wall-clock start time, "HH:MM" (migration 282, ledger
  // `2026-09-04-stops-and-event-time`, CLAUDE.md Locked Decision 35). Stored exactly as entered and
  // NEVER converted — the same wall-clock posture `itinerary_items.start_time`/`end_time` take. The
  // zone it is READ IN is the plan's `trips.timezone` (migration 279, ruling 30); where that is
  // NULL the time is honestly zone-less and a reader keeps its zone-free behaviour rather than
  // substituting UTC or the server's zone (§13).
  //
  // NOT the plan's MAIN MOMENT: that stays a `temporal_anchors` row written by the plan modal's
  // existing path — one anchor for the whole plan. This is the start time of ONE event among the
  // several a plan can hold. Do not merge or re-point the two.
  //
  // NULL = NOT SET, and is never rendered as midnight or "all day" — both are claims nobody made.
  // No DEFAULT and no DB CHECK (publish-trap posture); the `^\d{2}:\d{2}$` format is app-enforced
  // by the pick-based allowlist `userExperienceBodySchema` shares between POST and PATCH (§19).
  startTime: varchar("start_time", { length: 5 }),
  location: varchar("location", { length: 255 }),
  // Row 277 (migration 413, ledger `2026-10-28-guest-landing-fields`): the guest invite landing's
  // host-authored fields. All nullable, no DEFAULT, no CHECK. NULL = not set, and a guest-facing
  // read OMITS the key; none is ever rendered as a default. Admitted only through the ONE
  // pick-based allowlist the POST and PATCH share (§19); shapes below, stated once.
  // The host's note to guests, shown before RSVP.
  hostNote: text("host_note"),
  // The street address. Released to a guest ONLY at rsvpStatus "accepted"
  // (server/services/guest-invite-landing.ts); `location` stays the venue name as typed.
  venueAddress: varchar("venue_address", { length: 255 }),
  // The RSVP-by date, "YYYY-MM-DD" like event_date.
  rsvpBy: date("rsvp_by"),
  // THE EVENT'S OWN BUDGET — the traveler's STATED PLANNING NUMBER, and nothing else
  // (ledger `2026-09-04-event-budget`; CLAUDE.md Locked Decision 29). The column is pre-existing;
  // that lane added no migration, only an admission shape and readers.
  //
  // IT IS NOT A PRICE, A CHARGE, A QUOTE OR A COMMITMENT. Nothing on the money path may read it:
  // it never reaches a Stripe call, a fee resolution, a payout, a booking amount or a §8 rate.
  // §14 says a money endpoint derives its amount from the SERVER's record and never from the
  // client — this value comes FROM the client by design, which is exactly why it must stay on the
  // planning side of that line. The per-event budget is the ONE budget unit, and a PLAN's total is
  // DERIVED from these rows at read time (`client/src/lib/plan-budget.ts`) — never stored, so no
  // second number can disagree with the rows it claims to sum (§18 rule 1).
  //
  // NULL = NOT STATED, and is NEVER rendered as 0 or "no budget" — both are claims the traveler
  // did not make (§13). A plan where no event states one shows NO total line at all.
  // No DEFAULT and no DB CHECK (publish-trap posture); the shape is app-enforced by
  // `userExperienceBudgetSchema` below, through the ONE pick-based allowlist the POST and the
  // PATCH share (§19).
  budget: decimal("budget", { precision: 10, scale: 2 }),
  guestCount: integer("guest_count"),
  preferences: jsonb("preferences").default({}), // Experience-specific preferences
  stepData: jsonb("step_data").default({}), // Data collected from each wizard step
  currentStep: integer("current_step").default(1),
  mapData: jsonb("map_data").default({}), // Location coordinates for map display
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const userExperienceItems = pgTable("user_experience_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userExperienceId: varchar("user_experience_id").notNull().references(() => userExperiences.id, { onDelete: "cascade" }),
  stepId: varchar("step_id").references(() => experienceTemplateSteps.id, { onDelete: "set null" }),
  providerServiceId: varchar("provider_service_id").references(() => providerServices.id, { onDelete: "set null" }),
  externalServiceData: jsonb("external_service_data").default({}), // For SERP API results
  isExternal: boolean("is_external").default(false), // True if from SERP API
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  price: decimal("price", { precision: 10, scale: 2 }),
  scheduledDate: timestamp("scheduled_date"),
  scheduledTime: varchar("scheduled_time", { length: 20 }),
  location: varchar("location", { length: 255 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  status: varchar("status", { length: 20 }).default("pending"), // pending, confirmed, completed, cancelled
  notes: text("notes"),
  metadata: jsonb("metadata").default({}),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// === Relations ===

export const tripsRelations = relations(trips, ({ one, many }) => ({
  user: one(users, { fields: [trips.userId], references: [users.id] }),
  generatedItinerary: one(generatedItineraries, { fields: [trips.id], references: [generatedItineraries.tripId] }),
  places: many(tripSelectedPlaces),
  hotels: many(tripSelectedHotels),
  services: many(tripSelectedServices),
  flights: many(tripSelectedFlights),
  otherServices: many(tripOtherServices),
  affiliateTrip: one(affiliateTrips, { fields: [trips.id], references: [affiliateTrips.tripId] }),
}));

export const generatedItinerariesRelations = relations(generatedItineraries, ({ one }) => ({
  trip: one(trips, { fields: [generatedItineraries.tripId], references: [trips.id] }),
}));

// === Schemas ===

// Enhanced trip schema with better validations (simpler version for compatibility)
export const insertTripSchema = createInsertSchema(trips).omit({
  id: true,
  userId: true,
  // GATE-1B (migration 433): guest ownership is server-written only (guest-plan.service.ts).
  guestSessionHash: true,
  guestClaimedAt: true,
  // A-35 (migration 438): server-written after the catalog resolves the slug; never a body field.
  occasionSlug: true,
  createdAt: true,
  updatedAt: true,
  // 2A.3 / R8: market_slug is SERVER-DERIVED from destination in storage.createTrip (never
  // client-settable — a false market_slug would misroute demand). originMarket is NOT omitted:
  // it is ordinary owner-authored capture data (no privilege), accepted from the body.
  marketSlug: true,
  // Ledger `2026-09-04-plan-mint`: same posture, one derivative over. The zone is a
  // RENDER-AFFECTING fact (it decides the instant every exported calendar event lands on), so it
  // is derived server-side from the destination in storage.createTrip/updateTrip and is never
  // read off req.body — a client-supplied zone would silently move every guest's calendar.
  timezone: true,
  // Ledger `2026-09-04-step4-variants-fields` (Locked Decision 38). These three are ordinary
  // owner-authored planning content — no amount, identity, rate or grant — so §14/§18 have nothing
  // to strip. They are named here for the OTHER §19 reason: this schema is an `.omit()` DENYLIST,
  // under which a freshly-added column is client-settable BY DEFAULT, and the ruling gives them
  // exactly ONE admission rail (the pick-based `tripOccasionBody` on
  // `PATCH /api/trips/:tripId/occasion` once a trip row exists; the hand-written
  // `tripContextSchema` allowlist before it does). Leaving them reachable through the mint body as
  // well would be a second author of the same answer — the drift class §18 rule 1 names, arrived
  // at by omission rather than by decision.
  budgetApproverName: true,
  budgetApproverEmail: true,
  accessibilityNote: true,
  // Ledger `2026-09-15-d22-dates-confirmed` (punchlist D-22). `dates_confirmed_at` is a CLAIM
  // ABOUT THE TRAVELER'S OWN ANSWER — "these dates were chosen, not guessed by us" — and §19 says
  // a privileged column is client-settable BY DEFAULT under an `.omit()` denylist like this one.
  // A client that could stamp it could certify the platform's own placeholder window as the
  // traveler's, which is exactly the §13 lie the column exists to close. No pick anywhere
  // re-admits it; `storage.createTrip` and `storage.updateTrip` are its only writers.
  datesConfirmedAt: true,
  // Ledger `2026-10-09-s1-one-stay`: the stay pick has ONE writer (`stay-pick.service.ts`) and no admission
  // rail at all — under this denylist a new column would otherwise be body-settable (§19).
  stayPick: true,
  // Migration 484: the area anchor is server-set; under this denylist a new column would otherwise be body-settable.
  anchorNeighborhoodId: true,
  // Ledger `2026-10-08-e1-zero-questions`: the pets pair has ONE admission rail, the pick-based
  // `tripOccasionBody`; under this denylist a new column would otherwise be body-settable (§19).
  petKind: true,
  petCount: true,
}).extend({
  title: z.string().min(1, "Title is required").max(255),
  destination: z.string().min(1, "Destination is required").max(255),
  // 2A.3 / R8 de-masking: party size is OPTIONAL, no fabricated default. A value, when present,
  // still validates (min bounds); when absent it stays undefined ⇒ NULL, an honest "not captured"
  // the demand rollup can distinguish from a real count (§13). The route no longer synthesizes
  // numberOfTravelers from adults+kids when nothing was provided.
  numberOfTravelers: z.coerce.number().int().min(1).max(MAX_PARTY_COUNT).optional(),
  adults: z.coerce.number().int().min(1).max(MAX_PARTY_COUNT).optional(),
  kids: z.coerce.number().int().min(0).max(MAX_PARTY_COUNT).optional(),
});

/**
 * ALLOWLIST (§19) for the two CLIENT trip rails — `POST /api/trips` and `PATCH /api/trips/:id`
 * (ledger `2026-09-24-trip-body-allowlist`).
 *
 * Both rails parsed `insertTripSchema` / `.partial()`, an `.omit()` DENYLIST, so every column
 * nobody had thought to omit was client-settable — among them `authorId` (which `isTripAuthor`
 * reads as an owner-tier grant), `managedByEaId` / `eaClientRelationshipId` (the executive-
 * assistant grant, Locked Decision 52 (C)), `shareToken`, `finalizedAt`, `status`, `isPublic`,
 * `trackingNumber` and the expert-authored fields. The PATCH rail admits a share-token GUEST, so a
 * holder of a trip's share link could name themselves its author. Only the planning answers a
 * traveler actually gives are admitted here; any other key is dropped, never trusted.
 * `insertTripSchema` / `InsertTrip` stay whole for SERVER composers (storage, the EA mint), which
 * is the §19d placement: strip on the client rail, keep the server composer.
 */
export const tripClientBodySchema = insertTripSchema.pick({
  title: true,
  destination: true,
  startDate: true,
  endDate: true,
  eventType: true,
  numberOfTravelers: true,
  adults: true,
  kids: true,
  travelers: true,
  budget: true,
  preferences: true,
  experienceType: true,
  momentKey: true,
  specialRequests: true,
  originMarket: true,
});

/**
 * Ledger `2026-10-08-e1-zero-questions` (decision-maker, Oct 8, 2026): the MINT body. The same
 * allowlist, with the dates OPTIONAL — a plan started from the Experiences page asks no When. A body
 * that states neither date gets the server's placeholder window (the mint day) and NO
 * `dates_confirmed_at` stamp; a body that states one date and not the other is refused, never
 * completed (§13).
 */
export const tripMintBodySchema = tripClientBodySchema
  .partial({ startDate: true, endDate: true })
  .refine((b) => !!b.startDate === !!b.endDate, { message: "Give both a start date and an end date, or neither", path: ["endDate"] });

/** The pets pair as `PATCH /api/trips/:tripId/occasion` admits it — stated once (§18 rule 1). */
export const tripPetKindSchema = z.string().trim().min(1).max(60).nullable().optional();
export const tripPetCountSchema = z.coerce.number().int().min(0).max(20).nullable().optional();

/**
 * ALLOWLIST (§19) for `POST /api/cart/convert-to-itinerary` — the rail that MOVES cart lines onto
 * a plan (ledger `2026-09-15-d16-plan-holds-venues-and-content`).
 *
 * The route used to destructure four names straight off `req.body`, which is the denylist shape
 * one step further out: there was no schema at all, so anything the handler later chose to read
 * was client-settable by construction. `.strict()` is deliberate and is the strongest form of
 * allowlist — an unknown key is a 400 the caller can SEE, rather than a field silently stripped,
 * so a client that starts sending a privileged name learns at once that this rail refuses it.
 *
 * It is pick-BASED on `insertTripSchema` for the two fields that are really `trips` columns, so
 * the destination and title SHAPES are stated in exactly one place (§18 rule 1). `newTripName` is
 * the wire name for `trips.title`; `destination` keeps its own. Neither is required HERE, because
 * the requirement is conditional — the mint branch refuses a missing destination itself (LD 42
 * D12: a mint may not invent one), while the `tripId` branch has no use for either.
 *
 * NOTHING ELSE IS ADMITTED. In particular the three migration-295 columns (`customVenueId`,
 * `contentType`, `contentId`) are stamped SERVER-SIDE from the cart row by the projection module
 * and appear in no request schema anywhere.
 */
export const convertCartToItinerarySchema = insertTripSchema
  .pick({ destination: true })
  .partial()
  .extend({
    tripId: z.string().min(1).optional(),
    newTripName: insertTripSchema.shape.title.optional(),
    cartItemIds: z
      .array(z.string().min(1))
      .min(1, "cartItemIds is required and must be a non-empty array")
      .max(200),
  })
  .strict();
export type ConvertCartToItinerary = z.infer<typeof convertCartToItinerarySchema>;

/**
 * THE FIELD AUTHORITY for migration 284's three step-4 columns (ledger
 * `2026-09-04-step4-variants-fields`, CLAUDE.md Locked Decision 38).
 *
 * The columns carry NO DB CHECK — the publish-trap posture — so these schemas ARE the only thing
 * standing between the wire and the row, and they are stated ONCE, here, rather than at each of
 * the two admission rails that need them (§18 rule 1: two copies drift the day one is loosened).
 * The rails `.extend()` these on:
 *
 *   - `tripOccasionBody` (`PATCH /api/trips/:tripId/occasion`, `server/routes/trips.routes.ts`) —
 *     pick-based, owner-gated, once a trip row exists;
 *   - `tripContextSchema` (`PUT /api/trip-context`, `server/routes/trip-context.routes.ts`) — the
 *     hand-written pre-trip pen allowlist, which `.strip()`s anything it does not name.
 *
 * `.nullable()` is load-bearing on all three: an explicit `null` is how a traveler CLEARS an
 * answer they gave. `.optional()` keeps an untouched field ABSENT, which on a PATCH means "not
 * mentioned" — a different answer from `null` meaning "cleared", and both different again from a
 * column that was never asked about (§13; the route builds its patch from the keys the body
 * actually carried, so an absent field never overwrites a real value with NULL).
 *
 * The email is validated with zod's `.email()` when non-null and is NOT lowercased, trimmed into
 * a different value, or resolved against `users` — it is a contact the planner typed for someone
 * who may have no account at all, and turning it into an identity lookup would make it a
 * different fact.
 *
 * The trims are the only normalization, and each is followed by a max that matches the column
 * width (or, for the TEXT note, the ratified 2000-character cap). A string that trims to EMPTY is
 * transformed to `null` — "" and NULL would otherwise be two spellings of the same non-answer,
 * and two ways to say nothing is how a reader ends up guessing which was meant (the same
 * reasoning Locked Decision 31 gives for refusing an empty array beside NULL).
 */
const blankToNull = (v: string | null | undefined) =>
  typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v;

export const tripBudgetApproverNameSchema = z
  .string()
  .max(120)
  .nullable()
  .optional()
  .transform(blankToNull);

export const tripBudgetApproverEmailSchema = z
  .union([z.string().trim().max(255).email(), z.literal(""), z.null()])
  .optional()
  .transform(blankToNull);

/** The ratified free-text cap. A note, not a checklist — no standard is claimed on anyone's behalf. */
export const TRIP_ACCESSIBILITY_NOTE_MAX = 2000;

export const tripAccessibilityNoteSchema = z
  .string()
  .max(TRIP_ACCESSIBILITY_NOTE_MAX)
  .nullable()
  .optional()
  .transform(blankToNull);

export const insertGeneratedItinerarySchema = createInsertSchema(generatedItineraries).omit({ id: true, createdAt: true, updatedAt: true });
export const insertReviewRatingSchema = createInsertSchema(reviewRatings).omit({ id: true, createdAt: true, updatedAt: true });
export const insertUserAndExpertChatSchema = createInsertSchema(userAndExpertChats)
  .omit({ id: true, createdAt: true })
  .extend({
    // Defensive invariant shared by every public chat write (/api/chats, /api/messages):
    // attachment URLs must be https — rejects javascript:, data:, file:, http: etc. Nothing
    // renders this field today, but stored URLs flow back out of the API.
    attachment: z
      .string()
      .url()
      .refine((value) => {
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      }, "Attachment must be an https:// URL")
      .nullish(),
  });
export const insertTouristPlaceResultSchema = createInsertSchema(touristPlaceResults).omit({ id: true });
export const insertHelpGuideTripSchema = createInsertSchema(helpGuideTrips).omit({ id: true, userId: true, createdAt: true });
// Creator provenance is derived from the authenticated session by POST /api/vendors and is
// deliberately absent from this request schema so a client cannot submit or override it.
export const insertVendorSchema = createInsertSchema(vendors).omit({
  id: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
});
export const insertVendorAssignmentSchema = createInsertSchema(vendorAssignments).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAiBlueprintSchema = createInsertSchema(aiBlueprints).omit({ id: true, createdAt: true });

// New schemas for Expert/Provider applications
export const insertLocalExpertFormSchema = createInsertSchema(localExpertForms).omit({
  id: true,
  userId: true,
  status: true,
  rejectionMessage: true,
  // Server-stamped at submit (Phase 0 D5 of the field-knowledge lane) — never from the body.
  noNeighborhoodsAvailableAt: true,
  createdAt: true,
  // Admin-managed influencer fields (set by backend after verification)
  verifiedInfluencer: true,
  influencerTier: true,
  referralCode: true,
  // MI-1 class sweep (provider money-hardening lane, ruling 42): the rate/fee-bearing and
  // payment-identity families on this table were mass-assignable — `insertLocalExpertFormSchema
  // .parse(req.body)` is spread verbatim into create/update at POST /api/expert-application and
  // POST /api/expert-forms (server/routes.ts), so any authenticated applicant could set their own
  // booking-fee rate, their Stripe Connect linkage, and their earnings/payout balances. No client
  // sends any of them and no server code reads them today (dormant), which is exactly why it had
  // not surfaced — the ruling is that a rate-bearing field is never client-settable on ANY schema,
  // consumer or not. These are server/admin-managed, same posture as the influencer block above.
  bookingFeeType: true,
  bookingFeePercentage: true,
  bookingFeeFixed: true,
  bookingFeeHourly: true,
  minBookingFee: true,
  feeSettings: true,
  stripeAccountId: true,
  stripeAccountStatus: true,
  stripeConnectStatus: true,
  canReceivePayments: true,
  totalEarnings: true,
  pendingPayout: true,
  payoutSchedule: true,
  // §19 class (ruling 46, same MI-1 sibling sweep as the block above): the identity-verification
  // family was likewise mass-assignable — `insertLocalExpertFormSchema.parse(req.body)` is spread
  // verbatim into create/update at POST /api/expert-application and POST /api/expert-forms, and
  // `resolvePublishVerification` treats `identityVerificationStatus === "verified"` as (half of) the
  // publish gate — so a crafted `{ identityVerificationStatus: "verified" }` body could self-verify
  // and bypass the wall. The two SANCTIONED writers are `storage.updateFormIdentityVerification`
  // (the dedicated setter) and the Stripe/Persona webhook (server/routes/webhooks.routes.ts) —
  // never this generic create/update path. Layer 2 (storage strip) covers `as any` callers a
  // type-level omit cannot reach.
  identityVerificationSessionId: true,
  identityVerificationStatus: true,
  identityVerifiedAt: true,
}).extend({
  // Role-vocabulary audit (Jul 27, 2026): expertType MUST be validated against the enum.
  // The admin approval path copies expertType into users.role verbatim, so an unvalidated
  // free string here was a privilege-escalation vector (submit expertType "admin", get
  // approved as an expert, become an admin) and how stray "service_provider" values
  // polluted local_expert_forms. The varchar column has no DB CHECK — this is the gate.
  expertType: z.enum(expertTypeEnum).optional(),
}).superRefine((data, ctx) => {
  // CC-5 (minimum-content gate): every field on this schema is independently optional, so an
  // empty `{}` body previously parsed clean and created a fully-valid PENDING application —
  // flooding the admin review queue with contentless rows. This closes that without rejecting
  // any real submission:
  //   - expertType is always required. The client (client/src/pages/travel-experts.tsx)
  //     always sends it — it defaults from the URL `type` param, itself defaulted to
  //     "travel_expert" — so no legitimate submission omits it.
  //   - Beyond that, SOME identifying content is required: either an expertise signal
  //     (destinations/specialties/experienceTypes, guaranteed non-empty by the default
  //     (travel_expert/event_planner/executive_assistant) flow's canProceed() step-2 gate;
  //     or localSpecialties, guaranteed non-empty by the local_expert flow's step-4 gate —
  //     the local_expert flow NEVER populates destinations/specialties/experienceTypes, so
  //     those three alone would wrongly reject every real local_expert submission) OR a
  //     filled-in city+country pair. city/country are intentionally NOT hard-required on
  //     their own: travel-experts.tsx's canProceed() never gates on either field for the
  //     default flow, and only gates on city (never country) for the local_expert flow, so
  //     requiring them unconditionally would reject real in-flight submissions. Existing
  //     regression fixtures (N11 in journey-suite-negatives.http.test.ts; K1 in
  //     console-sigma-kyoto-bench.http.test.ts) submit city+country with no expertise arrays
  //     and expect success — city+country-together is treated as an alternative satisfying
  //     condition, not an extra unconditional requirement.
  const isNonEmptyArr = (v: unknown) => Array.isArray(v) && v.length > 0;
  const isNonEmptyStr = (v: unknown) => typeof v === "string" && v.trim().length > 0;

  // S-08: phone is optional. A blank is stored as the absence of a number. A typed
  // value has to pass the same check the wizard uses.
  if (optionalPhoneError(data.phone)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["phone"],
      message: OPTIONAL_PHONE_ERROR,
    });
  }

  if (!isNonEmptyStr(data.expertType)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expertType"],
      message: "expertType is required",
    });
  }

  const hasExpertiseContent =
    isNonEmptyArr(data.destinations) ||
    isNonEmptyArr(data.specialties) ||
    isNonEmptyArr(data.experienceTypes) ||
    isNonEmptyArr(data.localSpecialties);
  const hasLocation = isNonEmptyStr(data.city) && isNonEmptyStr(data.country);

  if (!hasExpertiseContent && !hasLocation) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["destinations"],
      message:
        "Application must include at least one destination, specialty, experience type, or local specialty, or both a city and country",
    });
  }

  // Knowledge-proof length (Leon, Nov 11, 2026, 12:16 PM ET). The wizard counter and
  // this gate both call countExpertAnswerChars. A submitted local_expert answer under
  // the minimum is rejected with that count. An omitted or empty array is not a new
  // requirement: city+country fixtures (N11, K1) and the other expert tracks send no
  // essays and stay on the content gate above. The target is the counter's aim, not a cap.
  if (EXPERT_ANSWER_TARGET_CHARS <= EXPERT_ANSWER_MIN_CHARS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["knowledgeProofAnswers"],
      message: expertAnswerMinimumLine(0),
    });
  }
  if (data.expertType === "local_expert" && Array.isArray(data.knowledgeProofAnswers) && data.knowledgeProofAnswers.length > 0) {
    data.knowledgeProofAnswers.forEach((entry, index) => {
      const count = countExpertAnswerChars(expertAnswerText(entry));
      if (count < EXPERT_ANSWER_MIN_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["knowledgeProofAnswers", index, "answer"],
          message: expertAnswerMinimumLine(count),
        });
      }
    });
  }
});
// §19 class (ruling 46, MI-1 sibling sweep — same shape as insertLocalExpertFormSchema above):
// the identity- and business-verification family was mass-assignable on the create path (there is
// no general updateServiceProviderForm — provider updates use targeted setters, so the create
// route at POST /api/provider-application is the one reachable body-parse site).
// `resolvePublishVerification` treats these as (half of) the publish gate, so a crafted body could
// self-verify. Sole sanctioned writers: `storage.updateFormIdentityVerification` /
// `storage.updateProviderBusinessVerificationByInquiry`, and the Stripe/Persona webhook.
export const insertServiceProviderFormSchema = createInsertSchema(serviceProviderForms).omit({
  // Migration 444: server-stamped by a staff approval only.
  staffApprovedAt: true,
  staffApprovedBy: true,
  id: true,
  userId: true,
  status: true,
  rejectionMessage: true,
  createdAt: true,
  identityVerificationSessionId: true,
  identityVerificationStatus: true,
  identityVerifiedAt: true,
  businessVerificationStatus: true,
}).extend({
  // S-08: mobile stays NOT NULL on the table (a blank is an empty string, which
  // readers treat as not provided). A typed number uses the shared phone check.
  mobile: z.string().trim().max(50).refine((value) => optionalPhoneError(value) === null, {
    message: OPTIONAL_PHONE_ERROR,
  }),
  // S-19: true, false (Not applicable) and null (unanswered) are all admissible.
  // Omitting the key is the same as unanswered.
  hasInsurance: z.boolean().nullable().optional(),
  hasLicense: z.boolean().nullable().optional(),
});
export const insertServiceCategorySchema = createInsertSchema(serviceCategories).omit({ id: true, createdAt: true });
export const insertServiceSubcategorySchema = createInsertSchema(serviceSubcategories).omit({ id: true, createdAt: true });
// MI-1 (provider money-hardening lane, ruling 42): `revenueShareRate` is a COMMISSION SPLIT and is
// therefore NOT client-settable — this is layer 1 of the strip-and-clamp. It was previously exposed
// here, parsed straight off `req.body` by POST/PATCH /api/provider/services, spread into the row, and
// read at `payments.routes.ts` as "the final override (takes priority over config)" over the
// fee_bands-resolved split at the real Stripe charge — a client-supplied rate reaching a payment
// decision (§14 in substance, §8 in spirit). No UI ever sent it. Layer 2 is the storage-level
// derivation in `createProviderService`/`updateProviderService`, so every caller is covered.
// D8/ruling 66: `deliverableUploadedAt` joins the omit list (§18 layer 1). It is the clock the
// pdf auto-complete timer measures from — a client-settable, backdatable value would fire a
// completion event, and mint a held earning, on a booking whose deliverable never existed. The
// storage strip-and-derive in `updateProviderService` is layer 2, so every caller is covered.
// §PS18-completeness-guard layer 1 (2026-08-29-privileged-field-completeness): `approvalStatus`,
// `submittedAt`, `reviewedAt`, `reviewedBy`, `rejectionReason` are the F2/D1a approval-lifecycle
// family — the same class as `revenueShareRate`/`deliverableUploadedAt` above. `approvalStatus`
// already had a full layer-2 strip on BOTH create (`createProviderService`'s born-state clamp,
// case C16b's sibling) and update (`updateProviderService`'s `{approvalStatus: _as, ...}`
// destructure, C16b itself) — this closes the missing layer-1 half so every caller is covered,
// not just the two that currently exist. `submittedAt`/`reviewedAt`/`reviewedBy`/`rejectionReason`
// had NO strip on the CREATE path at all (`createProviderService` spread them through unstripped
// via `...serviceWithoutRate`) — a client POST could self-attribute a fabricated
// review/rejection on their own brand-new `submitted` listing (approvalStatus itself stays safely
// clamped, so this was a false-audit-trail write, not an approval bypass; the real admin
// approve/reject writers below unconditionally overwrite all four the moment a real review
// happens). Found by `scripts/check-privileged-field-completeness.cjs` (§19 "close the class").
export const insertProviderServiceSchema = createInsertSchema(providerServices).omit({ id: true, userId: true, formStatus: true, bookingsCount: true, totalRevenue: true, averageRating: true, reviewCount: true, createdAt: true, updatedAt: true, revenueShareRate: true, deliverableUploadedAt: true, declaredArtifactDeliverable: true, pendingChanges: true, editReviewStatus: true, createdVia: true, sourceRef: true, approvalStatus: true, submittedAt: true, reviewedAt: true, reviewedBy: true, rejectionReason: true, expertOfferingTypeKey: true, priceBasis: true, themeId: true, staffApprovedAt: true, staffApprovedBy: true }).extend({
  // service_type is varchar with no DB CHECK. This is the vocabulary check.
  // Field-level so it survives .partial() on PATCH. Null is left for the
  // route to treat as "not in this write" so an edit cannot clear a stored type.
  serviceType: z.enum(serviceTypeEnum).nullish(),
  // X1: app-enforced vocabulary (migration 144 has no DB CHECK) — reject anything outside the set here.
  cancellationPolicyType: z.enum(cancellationPolicyTypeEnum).nullable().optional(),
  // deliveryMethod vocabulary — UNLIKE the publish-trap fields below, a DB CHECK exists here
  // (migration 109), so a non-canonical value used to sail through zod and 500 on insert
  // (sweep F4: `deliveryMethod:'virtual'` → provider_services_delivery_method_check violation).
  // Field-level so it survives `.partial()` on the PATCH path, same as every vocabulary above.
  deliveryMethod: z.enum(deliveryMethodEnum).nullable().optional(),
  // EX-2 (expert walkthrough, docs/testing/EXPERT_UX_WALKTHROUGH.md): a NEGATIVE price is never
  // valid on any path — POST and PATCH /api/provider/services both parse this schema, and both
  // persisted price=-50 straight to a row (even at status=active/approval_status=submitted).
  // Field-level so it survives `.partial()` on the PATCH path. ZERO is deliberately allowed here:
  // a fresh ServiceForm draft legitimately sends "0" (price not set yet) — the "no zero-price
  // listing goes LIVE" half is the publish gate in the route handlers, beside the meeting-point
  // gate, where draft saves are exempt by the same rule.
  price: z.string().nullish().refine(
    (v) => v == null || (Number.isFinite(Number(v)) && Number(v) >= 0),
    { message: "Price must be a non-negative number" },
  ),
  // ── D7 (ruling 62, migration 195): app-enforced vocabularies + shape floors ─────────────────
  // No DB CHECK exists for any of these (publish-trap posture), so THIS is the enforcement.
  // Field-level so every refinement survives `.partial()` on the PATCH path — the update path is
  // checked as hard as the insert (§18 rule 2, applied by analogy to a non-privileged field).
  transportProvision: z.enum(transportProvisionEnum).nullable().optional(),
  // Migration 482: field-level, so the checks survive `.partial()` on the PATCH path.
  ...transportFieldChecks,
  pickupCoverageMode: z.enum(pickupCoverageModeEnum).nullable().optional(),
  durationMinutes: z.coerce.number().int().min(0).max(10080).nullable().optional(),
  bufferMinutes: z.coerce.number().int().min(0).max(1440).nullable().optional(),
  earliestStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)").nullable().optional(),
  latestStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)").nullable().optional(),
  serviceTimezone: z.string().trim().min(1).max(64).nullable().optional(),
  partySizeMin: z.coerce.number().int().min(0).max(10000).nullable().optional(),
  partySizeMax: z.coerce.number().int().min(0).max(10000).nullable().optional(),
  changeCutoffHours: z.coerce.number().int().min(0).max(8760).nullable().optional(),
  canAnchor: z.boolean().nullable().optional(),
  // ── S9 session/async fields (ledger row 102, migration 212) ────────────────────────────────
  // No DB CHECK exists for either (publish-trap posture), so THIS is the enforcement, and
  // field-level so both survive `.partial()` on the PATCH path (the update path is checked as
  // hard as the insert). Neither is a §14/§18/§19-privileged field — ordinary owner-authored
  // listing config, like the D7 block above — so they are NOT omitted.
  //
  // `joinLink` gets a BASIC URL-shape check only (https?://…), the same free-text-with-a-floor
  // posture as meetingPoint/pickupAddress elsewhere on this table — reject garbage, don't
  // over-constrain. The SENSITIVE half of this field (never reaching a public read; revealed only
  // to the confirmed traveler + owning provider) is enforced on the READ side (server/routes.ts,
  // server/routes/content.routes.ts, server/storage.ts), not here — this schema only governs the
  // WRITE shape.
  joinLink: z.string().trim().max(2048).nullable().optional().refine(
    (v) => v == null || v === "" || /^https?:\/\/.+/i.test(v),
    { message: "Join link must be a URL starting with http:// or https://" },
  ),
  responseWindowHours: z.coerce.number().int().min(1).max(8760).nullable().optional(),
  // Same free-text-with-a-floor posture as houseRules (S8, beside it on this table): an SLA/promise
  // statement is prose, not unbounded storage. Added at Wave-3 integration (the lane shipped the
  // column without a length ceiling).
  scopeStatement: z.string().max(10000).nullable().optional(),
  // ── SS-4 + SS-6 (ruling 69 disposition 9, migration 199) ────────────────────────────────────
  // Same treatment as the D7 block above and for the same reason: no DB CHECK exists (publish-trap
  // posture), so THIS is the enforcement, and field-level so it survives `.partial()` on PATCH.
  // Neither is privileged (§18 rule 3 does not apply — no amount, no identity, no rate), so they
  // are ordinary wizard fields, NOT omitted.
  pickupRadiusKm: z.coerce.number().int().min(0).max(10000).nullable().optional(),
  // Array of language NAMES, matching `local_expert_forms.languages`. `null` is preserved as
  // "never captured" and `[]` as "deliberately cleared" — the two must not collapse (§13).
  deliveryLanguages: z.array(z.string().trim().min(1).max(60)).max(20).nullable().optional(),
  // ── Deposits CONFIG (Lane 7, ruling 72) — owner listing config, NOT a §18 rate ──────────────
  // App-enforced vocabulary + shape floors (no DB CHECK, migration-200 posture); field-level so
  // each refinement survives `.partial()` on the PATCH path (the update path is checked as hard as
  // the insert). These are ordinary wizard fields (no amount/identity/rate reaching a MONEY
  // DECISION on the config write — the deposit is derived server-side at checkout from the
  // persisted row), so they are NOT omitted.
  depositEnabled: z.boolean().nullable().optional(),
  depositType: z.enum(depositTypeEnum).nullable().optional(),
  depositPercentage: z.coerce.number().int().min(1).max(100).nullable().optional(),
  depositFlatAmount: z.string().nullish().refine(
    (v) => v == null || (Number.isFinite(Number(v)) && Number(v) >= 0),
    { message: "Deposit amount must be a non-negative number" },
  ),
  // ── Card display options (ruling 74/75, migration 202) — app-enforced vocabulary, no DB CHECK ──
  // Field-level so the bookingMode enum survives `.partial()` on the PATCH path (the update path is
  // checked as hard as the insert). These are ordinary owner display prefs (no amount/identity/rate),
  // so — like the deposit CONFIG above — they are NOT omitted; the money guard's rate/identity
  // predicates do not match `showPrice`/`bookingMode`.
  showPrice: z.boolean().nullable().optional(),
  bookingMode: z.enum(bookingModeEnum).nullable().optional(),
  // ── Travel surcharge CONFIG (ruling 81, lane B1, migration 205) — owner listing config, NOT a §18 rate ──
  // App-enforced vocabulary + non-negative shape floors (no DB CHECK, migration-205 publish-trap
  // posture); field-level so each refinement survives `.partial()` on the PATCH path (the update path
  // is checked as hard as the insert). These set the LISTING config only — no amount/identity/rate
  // reaches a MONEY DECISION on this write (the surcharge is derived server-side at checkout from the
  // persisted row + the traveler's pickup) — so they are ordinary wizard fields, NOT omitted, exactly
  // like the deposit CONFIG above. The `surchargeFlatAmount`/`surchargePerKm` names are deliberately
  // not a bare `amount`/`rate` so the money gate does not misread them.
  surchargeMode: z.enum(surchargeModeEnum).nullable().optional(),
  surchargeFlatAmount: z.string().nullish().refine(
    (v) => v == null || (Number.isFinite(Number(v)) && Number(v) >= 0),
    { message: "Travel surcharge amount must be a non-negative number" },
  ),
  surchargePerKm: z.string().nullish().refine(
    (v) => v == null || (Number.isFinite(Number(v)) && Number(v) >= 0),
    { message: "Per-km surcharge rate must be a non-negative number" },
  ),
  surchargeMaxKm: z.coerce.number().int().min(0).max(100000).nullable().optional(),
  // ── S8 property builder (Gate G2, migration 211) ────────────────────────────────────────────
  // App-enforced vocabulary + shape floors (no DB CHECK, migration-211 publish-trap posture);
  // field-level so each refinement survives `.partial()` on the PATCH path (update checked as
  // hard as insert). Ordinary owner-authored listing facts — no amount/identity/rate reaches a
  // money decision — so NOT omitted, exactly like deliveryLanguages/cancellationPolicy beside them.
  checkInTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)").nullable().optional(),
  checkOutTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)").nullable().optional(),
  houseRules: z.string().max(10000).nullable().optional(),
  // `null` is preserved as "never captured" and `[]` as "deliberately cleared" — the two must
  // not collapse (§13), the same rule deliveryLanguages already states above.
  amenities: z.array(z.string().trim().min(1).max(60)).max(50).nullable().optional(),
  // Ruling 112 Q6 (migration 214): a declared minimum stay is at least one night; NULL stays
  // "never captured" (no guessed default, §13).
  minStayNights: z.coerce.number().int().min(1).max(365).nullable().optional(),
  // Ruling 115 (migration 216): app-enforced vocabulary — the shipped content locales only.
  // NULL stays "never declared" (= English, the pre-216 assumption).
  sourceLocale: z.enum(["en", "ja"]).nullable().optional(),
});
export const insertFaqSchema = createInsertSchema(faqs).omit({ id: true, createdAt: true });
export const insertWalletSchema = createInsertSchema(wallets).omit({ id: true, userId: true, createdAt: true, updatedAt: true });
export const insertCreditTransactionSchema = createInsertSchema(creditTransactions).omit({ id: true, createdAt: true });

// Service Templates, Bookings, Reviews schemas
export const insertServiceTemplateSchema = createInsertSchema(serviceTemplates).omit({ id: true, usageCount: true, averageRating: true, createdAt: true });
// travelerId and providerId are set server-side from auth context and service lookup.
//
// ── PS15 (ruling 46) — `stripePaymentIntentId` is a SERVER_VERIFIED_ACTORS-only field ─────────
// Ruling 41 states the invariant as PROVENANCE, not transport: a PaymentIntent id may resolve or
// stamp a booking only when the platform itself obtained it from Stripe as a verified actor, and
// "a CLIENT-supplied PaymentIntent id may never resolve or stamp anything." This schema was
// `.parse`d straight off `req.body` at POST /api/bookings and the result SPREAD into
// `createServiceBooking`, so a crafted request could BIRTH a booking already carrying its own PI —
// which ruling 41's clause forbids on the promotion side but had no counterpart on the birth side.
// A born-stamped row is not a promotion, so it never trips N17c; it is simply a row that looks
// authorized to every consumer that keys on this column (the sweep skips it, `promotePaidCheckout`
// matches it, the drift job trusts it as linkage).
//
// This is layer 1 of the strip. Safe to omit outright — verified at 281d355c that NO caller of
// `createServiceBooking` passes it: `payments.routes.ts:926` (checkout) and `routes.ts:1430` both
// omit it, and the column's SOLE production writer is `stampAuthorization`
// (`checkout-claim.service.ts:177`), an atomic conditional UPDATE that runs after the Stripe call.
// (The audit's PS15 note cautioned that this omit list is load-bearing for the `InsertServiceBooking`
// TYPE that checkout writes — true of `platformFee`/`insuranceFee`/`providerEarnings`/`status`,
// which checkout DOES pass, and NOT true of this field. Those are handled by the route-level
// allowlist at POST /api/bookings instead.) Layer 2 is the storage-level strip in
// `createServiceBooking`, so every caller is covered.
export const insertServiceBookingSchema = createInsertSchema(serviceBookings).omit({
  id: true,
  travelerId: true,  // Set server-side from authenticated user
  providerId: true,  // Set server-side from service lookup
  stripePaymentIntentId: true,  // PS15/ruling 46 — server-verified actors only, via stampAuthorization
  // Lane 7 (ruling 72): the deposit/balance PI linkage columns are the same class as
  // stripePaymentIntentId — written ONLY by the shared promotion / balance-authorization paths
  // (§19a), never born on the row. Stripped here (layer 1) and in createServiceBooking (layer 2).
  stripeDepositIntentId: true,
  stripeBalanceIntentId: true,
  // OC-B1: the offering-contract snapshot is SERVER-COMPOSED at birth and is the record of what
  // the traveler committed under. Under a denylist (`.omit()`) schema a freshly-added column is
  // client-settable BY DEFAULT (§19's standing class), so a crafted body could birth a row already
  // claiming an archetype, a charge mode and a completion rule nobody resolved — and every later
  // reader (OC-D1/D3) would branch on it. Named here (layer 1) and stamped in
  // `createServiceBooking`/`createServiceBookingAtomic` (layer 2, which also covers the internal
  // `as any` callers a type-level omit cannot reach).
  offeringContractSnapshot: true,
  // Row 292a: the provider-accept payout snapshot is written only by the provider status
  // flip. Under a denylist schema a new column is client-settable until it is named here.
  payoutSnapshot: true,
  // D-6 acceptance (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`). The same §19
  // class as the PI-linkage columns above: under a denylist schema a freshly-added column is
  // client-settable BY DEFAULT, and these three decide when an artifact booking completes, how long
  // the traveler has to accept it, and which file they are served. A crafted body could otherwise
  // birth a row already claiming it was delivered and accepted. Named here (layer 1) and stripped
  // again in `createServiceBooking`/`createServiceBookingAtomic` (layer 2, which also covers the
  // internal `as any` callers a type-level omit cannot reach).
  acceptedAt: true,
  deliveredAt: true,
  deliverableFile: true,
  // D-7 declared completion (migration 304, ledger `2026-09-15-d36-d39-completion-declared`): the
  // same class again. A row born already carrying a declaration instant would be swept into the
  // window's close and minted for work nobody declared. Layer 1 here; layer 2 in
  // `createServiceBooking`/`createServiceBookingAtomic`.
  completionDeclaredAt: true,
  confirmedAt: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true
});
// ── PS15 (ruling 46): POST /api/bookings admits an ALLOWLIST, not a denylist ────────────────────
// `POST /api/bookings` (server/routes.ts) used to `insertServiceBookingSchema.parse(req.body)` and
// SPREAD the result into `createServiceBooking`. That schema is `.omit()`-based — a DENYLIST — so
// every column its omit list did not happen to name was client-settable BY CONSTRUCTION:
// `stripePaymentIntentId` (ruling 41's immovable clause; now also stripped above and in storage),
// `platformFee`, `insuranceFee`, `providerEarnings`, `totalAmount`, `status`, `idempotencyKey`,
// `slotId`, `source`, `acquisitionRef`, `trackingNumber`, `crossSellSourceContentId`.
//
// A denylist schema fails OPEN: the day a privileged column is added to `service_bookings`, it is
// reachable from that body until someone remembers to omit it — and nobody edits an omit list for a
// column that did not exist when it was written. That is the standing class ruling 46 records, third
// instance (`revenueShareRate`, the MI-1 sweep's dormant fee/payout family, this). A pick-based
// schema fails CLOSED: a new column is unreachable until it is deliberately named here.
//
// NOT admitted, and why each one: `status` (this rail creates a booking REQUEST, born `pending` from
// the column default — it must never birth a `payment_pending` claim, §15b, a state that belongs to
// `checkout-claim.service.ts`); `idempotencyKey`/`slotId` (the checkout spine's own claim machinery,
// §15/§18c); the amount family and `stripePaymentIntentId` (§14 and rulings 41+46 — server-derived
// or server-written, never proposed by a caller).
//
// EXTEND DELIBERATELY. `booking-birth-provenance.db.test.ts` B6 asserts this exact key set, so
// widening it is a decision someone makes on purpose rather than a column that leaks in from
// elsewhere. (Note for the guard's negative space: `scripts/check-money-endpoints.cjs` detects
// body-parsed schemas by the `insert*Schema` NAME, so a derived schema like this one is outside its
// parse pass — B6 is what covers it.)
//
// ── V-10 (ledger `2026-09-12-booking-birth-holes`): THE ALLOWLIST STOPS AT THE COLUMN ──────────
// Two of the five keys admitted below are FREE-FORM jsonb, so the pick above says nothing about
// what is INSIDE them — and `booking_details.travelerCharge` is the ERA DISCRIMINATOR three money
// readers branch on (see `shared/booking-details-admission.ts` for the full statement). LAYER 1 of
// the strip is here, at the one place a request body becomes these two fields; layer 2 is in
// `storage.createServiceBookingAtomic`, this rail's writer.
//
// `.extend()` and not `.transform()`: the schema must stay a ZodObject so `.shape` remains
// readable (B6 pins the key set off it) and so the parsed output still spreads into
// `InsertServiceBooking`. The field schemas keep the column's own `unknown` shape — this is a
// STRIP, never a validation: an ordinary body is unchanged and no caller is rejected.
const clientSuppliedBookingJsonb = z
  .unknown()
  .optional()
  .transform((value) => (value === undefined ? value : withoutServerAuthoredBookingDetails(value)));

export const createBookingRequestSchema = insertServiceBookingSchema
  .pick({
    serviceId: true,
    tripId: true,
    contractId: true,
    bookingDetails: true,
    bookingMetadata: true,
  })
  .extend({
    bookingDetails: clientSuppliedBookingJsonb,
    bookingMetadata: clientSuppliedBookingJsonb,
  });

export const insertServiceReviewSchema = createInsertSchema(serviceReviews).omit({ id: true, responseText: true, responseAt: true, providerReply: true, providerRepliedAt: true, createdAt: true, status: true, flagReason: true, moderatedBy: true, moderatedAt: true }).extend({
  rating: z.number().int().min(1, "Rating must be at least 1 star").max(5, "Rating cannot exceed 5 stars"),
});
export const insertCartItemSchema = createInsertSchema(cartItems).omit({ id: true, userId: true, createdAt: true });
export const insertContractSchema = createInsertSchema(userAndExpertContracts).omit({ id: true, status: true, isPaid: true, paymentUrl: true, createdAt: true });
export const insertNotificationSchema = createInsertSchema(notifications).omit({ id: true, isRead: true, createdAt: true });

// === Types ===
export type Trip = typeof trips.$inferSelect;
export type InsertTrip = z.infer<typeof insertTripSchema>;
export type GeneratedItinerary = typeof generatedItineraries.$inferSelect;
export type InsertGeneratedItinerary = z.infer<typeof insertGeneratedItinerarySchema>;
export type ReviewRating = typeof reviewRatings.$inferSelect;
export type UserAndExpertChat = typeof userAndExpertChats.$inferSelect;
export type TouristPlaceResult = typeof touristPlaceResults.$inferSelect;
export type HelpGuideTrip = typeof helpGuideTrips.$inferSelect;
export type Vendor = typeof vendors.$inferSelect;
export type VendorCreator = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
};
export type VendorWithCreator = Vendor & {
  createdBy: VendorCreator | null;
};
/**
 * Ledger `2026-09-05-vendors-read-scope`. The ALLOWLIST of `vendors` columns `GET /api/vendors`
 * publishes to a non-admin caller — an allowlist, not a denylist, so a column added to the table
 * later is NOT published by default (§19's posture applied to a response projection).
 *
 * Two columns are deliberately absent and their absence is the point:
 *   • `createdById` — a platform USER id. Who typed a business into the directory is creator
 *     provenance, an admin-audit fact; a traveler browsing florists never needs it, and it is the
 *     bare form of the same identity the `users` JOIN exposed in full.
 *   • `metadata` — free-form jsonb whose contents nothing in this codebase constrains. An
 *     unbounded blob is not something a projection can vouch for.
 * The vendor's OWN `email`/`phone`/`address` stay: they are a business's published contact
 * details, which is what a vendor directory is for, and the route is authenticated.
 */
export const VENDOR_DIRECTORY_FIELDS = [
  "id",
  "name",
  "category",
  "description",
  "email",
  "phone",
  "website",
  "address",
  "city",
  "country",
  "rating",
  "priceRange",
  "imageUrl",
  "status",
  "createdAt",
  "updatedAt",
] as const;
/**
 * A row as `GET /api/vendors` returns it. `createdBy` is OPTIONAL and is PRESENT only on the
 * admin projection — it is not `null` for a non-admin, because `null` already means "this vendor
 * predates creator provenance" (§13: an undisclosed creator and an unknown one are different
 * facts, and rendering the first as the second is a claim nobody made).
 */
export type VendorDirectoryRow = Pick<Vendor, (typeof VENDOR_DIRECTORY_FIELDS)[number]> & {
  createdBy?: VendorCreator | null;
};

/**
 * Ledger `2026-09-05-experts-public-projection`. The ALLOWLIST of `users` columns the PUBLIC
 * expert surfaces publish — `GET /api/experts`, `GET /api/experts/counts` and
 * `GET /api/experts/:id`, all three unauthenticated. An allowlist, not a denylist, so a column
 * added to `users` later is NOT published by default (§19's posture applied to a response
 * projection, the same shape `VENDOR_DIRECTORY_FIELDS` above takes).
 *
 * WHAT THIS REPLACES. `storage.getExpertsWithProfiles` spread the ENTIRE `users` row into its
 * result and removed three names from it (`password`, `instagramAccessToken`, `instagramUserId`).
 * A three-name denylist over a thirty-six-column table published everything else: `email`,
 * `notificationEmail`, `homeCity`, `stripeCustomerId`, `stripeAccountId`, `stripeAccountStatus`,
 * `canReceivePayments`, `commissionOverrideExpertSharePercent` (a §18 RATE), `suspensionReason`,
 * `isDeleted`/`isSuspended` and their timestamps, `preferences`, `emailVerified`, `authProvider`,
 * the terms/privacy acceptance stamps and the vacation columns — for every expert-role account,
 * to anyone, with no session. That is the third instance of the read-projection class
 * (`2026-09-05-custom-venues-owner-scope`, `2026-09-05-vendors-read-scope`).
 *
 * `id` is kept deliberately, and it is the ONE entry here that is known-not-final. Locked Decision
 * 40 (`2026-09-05-user-id-is-internal`) rules `users.id` INTERNAL and an earner's public identity
 * the HANDLE; stripping it from public projections is that ruling's **lane 2**, which also brings
 * the guard that keeps it stripped. Removing it in THIS lane would break every expert card link
 * (`/experts/:id`) and the chat/hire handoffs that key on it, with no handle-based replacement
 * built — so it stays, named as lane 2's to remove, rather than being quietly treated as settled.
 *
 * LANE 2 LANDED AND THIS ENTRY SURVIVED IT, as a NAMED, PRINTED debt rather than a silent one.
 * Lane 2 removed the id from the storefront, the provider directory, the public service detail and
 * the public service browse, and added `scripts/check-public-user-id.cjs` to keep them removed.
 * This one entry is exempted there with `public-user-id-ok`, which means the guard PRINTS it on
 * every run, pass or fail. It cannot be removed until three id-addressed rails have handle-shaped
 * replacements, none of which is a projection change:
 *   • the HIRE rail — `POST /api/trips/:tripId/advisors` takes a client-supplied `localExpertId`
 *     and answers with `expertUserId` (`HireExpertDialog`);
 *   • `chat.tsx`'s counterpart-name resolution, which matches a thread's user id against this list;
 *   • the READY-MADE cross-sell on `/experts`, which joins `ready_made_trips.authorId` to this id
 *     (that feed's `authorId` carries the same exemption for the same reason).
 * And one product fact underneath all three: `/experts/:id` is today the ONLY public profile an
 * earner who has claimed NO handle has. Removing the id without giving those earners a handle would
 * not degrade honestly, it would delete them from the site.
 *
 * `preferences` is deliberately ABSENT even though the page this payload once fed (`expert-detail.tsx`,
 * deleted — ledger `2026-09-25-expert-detail-deleted`) read `expert.preferences.storefront.coverImageUrl`: the column is unbounded jsonb, so the projector
 * re-attaches that ONE key narrowed (see `server/utils/expert-read-scope.ts`) rather than
 * publishing the blob — the same thing `buildStorefront` already does for `/s/:handle`.
 */
export const EXPERT_PUBLIC_FIELDS = [
  "id", // public-user-id-ok: LD 40 lane-2 debt (see above) — hire rail, chat name resolution and the ready-made cross-sell are still id-addressed; a handle-less earner has no other public profile.
  "firstName",
  "lastName",
  "profileImageUrl",
  "role",
  "bio",
  "specialties",
  "handle",
  "createdAt",
] as const;

/**
 * Ledger `2026-09-05-experts-public-projection`. The ALLOWLIST of `local_expert_forms` columns the
 * same three public routes publish as the nested `expertForm` object.
 *
 * The full row went out with the users row. It carries the application's own intake PII (`email`,
 * `phone`), the applicant's IDENTITY DOCUMENTS (`govId`, `travelLicence` — file URLs), the whole
 * payout/fee family (`stripeAccountId`, `stripeAccountStatus`, `totalEarnings`, `pendingPayout`,
 * `feeSettings`, `payoutSchedule`, `bookingFeeType`/`bookingFeePercentage`/`bookingFeeFixed`/
 * `bookingFeeHourly`/`minBookingFee`), the admin-only review internals (`knowledgeScore`,
 * `knowledgeProofAnswers`, `rejectionMessage`, `identityVerificationSessionId`, `referralCode`,
 * `paAccessGrantedBy`) and the handoff counters. `EXPERT_APPLICATION_PUBLIC_FIELDS` in
 * `server/utils/data-sanitizer.ts` already names most of that family as admin/financial internals
 * for the applicant's OWN echo; none of it belongs on an anonymous browse response.
 *
 * This list is narrower than that one, because that echo goes back to the applicant and this goes
 * to the public: the intake identity fields (`email`, `phone`, `firstName`, `lastName`,
 * `offeringTypeKey`) and the lifecycle state (`status`, `createdAt`) are absent here. The gate that
 * needs `status` — "a `local_expert` without an approved form appears nowhere" — runs on the raw
 * row BEFORE this projection, so nothing depends on publishing it.
 *
 * Every name below is read by a shipped consumer: the two server-side browse filters
 * (`destinations`/`city`/`country`/`neighborhoods`), `expert-card`/`expert-match-card`/
 * `city-feed-card-expert`/`ExpertsScroll`/`chat`/`experts.tsx` and
 * `client/src/lib/expert-search.ts`.
 */
export const EXPERT_FORM_PUBLIC_FIELDS = [
  "expertType",
  "displayName",
  "headline",
  "city",
  "country",
  "destinations",
  "specialties",
  "languages",
  "experienceTypes",
  "specializations",
  "selectedServices",
  "neighborhoods",
  "localityProof",
  "localSpecialties",
  "yearsOfExperience",
  "bio",
  "certifications",
  "responseTime",
  // The "ID Verified" badge on /experts and /experts/:id. The STATUS string only — the
  // `identityVerificationSessionId` that produced it stays server-side.
  "identityVerificationStatus",
] as const;
export type InsertVendor = z.infer<typeof insertVendorSchema>;
export type VendorAssignment = typeof vendorAssignments.$inferSelect;
export type InsertVendorAssignment = z.infer<typeof insertVendorAssignmentSchema>;
export type AiBlueprint = typeof aiBlueprints.$inferSelect;
export type InsertAiBlueprint = z.infer<typeof insertAiBlueprintSchema>;

// New types for Expert/Provider applications
export type LocalExpertForm = typeof localExpertForms.$inferSelect;
export type InsertLocalExpertForm = z.infer<typeof insertLocalExpertFormSchema>;
export type ServiceProviderForm = typeof serviceProviderForms.$inferSelect;
export type InsertServiceProviderForm = z.infer<typeof insertServiceProviderFormSchema>;
export type ServiceCategory = typeof serviceCategories.$inferSelect;
export type InsertServiceCategory = z.infer<typeof insertServiceCategorySchema>;
export type ServiceSubcategory = typeof serviceSubcategories.$inferSelect;
export type InsertServiceSubcategory = z.infer<typeof insertServiceSubcategorySchema>;
export type ProviderService = typeof providerServices.$inferSelect;
export type InsertProviderService = z.infer<typeof insertProviderServiceSchema>;
/**
 * ALLOWLIST (§19 / the LD 29 `itineraryItemEventLinkSchema` shape, migration 292) — the ONLY way a
 * request body may reach `provider_services.expert_offering_type_key`, the listing's statement of
 * WHICH EXPERT OFFERING it is (ledger `2026-09-12-listing-names-its-expert-offering`).
 *
 * PICK-BASED ON PURPOSE. `insertProviderServiceSchema` is an `.omit()` denylist, and §19 is the
 * standing rule that a freshly-added column is client-settable BY DEFAULT under one — nobody edits
 * an omit list for a column that did not exist when it was written. So the column is omitted there
 * and re-admitted HERE, deliberately, by name, and a future privileged column on this table is
 * unreachable through this schema until someone picks it too.
 *
 * NULLABLE ON PURPOSE, and the two absent states are DIFFERENT and must stay so:
 *   · the key is ABSENT ⇒ the caller is not talking about the offering; leave the column alone.
 *   · the key is `null` ⇒ the seller is CLEARING it; the listing goes back to unclassified, which
 *     is an honest state and never a nearest-looking guess (§13).
 * That is why the rails read `"expertOfferingTypeKey" in body` and why this is `.nullish()`.
 *
 * ACCEPTING THE KEY IS NOT INVENTING ONE. The VALUE SET is the FK on the column — the catalog
 * table is the authority on which offerings exist, so no enum is restated here (a restated list is
 * the drift class §18 rule 1 names, and it would go stale the day a row is seeded). The rails ask
 * the catalog itself so a stale key is a sentence rather than a 500; see
 * `server/services/expert-offering-key.service.ts`.
 *
 * THERE IS NO ROLE GATE, deliberately: any owner may name any key the expert catalog carries.
 * Naming an offering type says WHAT IS SOLD, never WHO THE SELLER IS — it is not a credential and
 * grants nothing (LD 27's verification machinery is untouched).
 */
export const providerServiceExpertOfferingSchema = createInsertSchema(providerServices)
  .pick({ expertOfferingTypeKey: true })
  .partial()
  .extend({ expertOfferingTypeKey: z.string().min(1).max(100).nullish() });

/**
 * D-40 (§19): the ONE re-admission of `provider_services.declared_artifact_deliverable`. The
 * generic body schema `.omit()`s the column (see its declaration), so this pick is the only way a
 * request body can reach it — a denylist would have made a freshly-added column client-settable by
 * default. `.strict()` REFUSES an unknown key rather than silently stripping it (the
 * `replaceTripDestinations` posture, LD 34), and an explicit `null` is a CLEAR: withdrawing the
 * declaration is an honest state, and it is a different fact from an absent key, which means "this
 * write is not about the declared artifact" (the `itineraryItemEventLinkSchema` convention, LD 29).
 */
export const providerServiceDeclaredArtifactSchema = z
  .object({ declaredArtifactDeliverable: z.string().trim().min(1).max(200).nullable() })
  .strict();

/**
 * Locked Decision 56 (§19): the ONE re-admission of `provider_services.price_basis`. The generic
 * body schema `.omit()`s the column, so this `.strict()` pick is the only way a request body reaches
 * it. The value set is `PRICE_BASIS_VALUES` (`shared/price-basis.ts`) — stated there once — and an
 * explicit `null` returns the listing to "never stated" (read as per booking); an ABSENT key leaves
 * the column untouched.
 */
export const providerServicePriceBasisSchema = z
  .object({ priceBasis: z.enum(PRICE_BASIS_VALUES).nullable() })
  .strict();
export type BundleComponent = typeof bundleComponents.$inferSelect;
export type FAQ = typeof faqs.$inferSelect;
export type InsertFAQ = z.infer<typeof insertFaqSchema>;
export type Wallet = typeof wallets.$inferSelect;
export type InsertWallet = z.infer<typeof insertWalletSchema>;
export type CreditTransaction = typeof creditTransactions.$inferSelect;
export type InsertCreditTransaction = z.infer<typeof insertCreditTransactionSchema>;

// Service Templates, Bookings, Reviews types
export type ServiceTemplate = typeof serviceTemplates.$inferSelect;
export type InsertServiceTemplate = z.infer<typeof insertServiceTemplateSchema>;
export type ServiceBooking = typeof serviceBookings.$inferSelect;
export type InsertServiceBooking = z.infer<typeof insertServiceBookingSchema>;
export type CartItem = typeof cartItems.$inferSelect;
export type InsertCartItem = z.infer<typeof insertCartItemSchema>;
export type Contract = typeof userAndExpertContracts.$inferSelect;
export type InsertContract = z.infer<typeof insertContractSchema>;
export type ServiceReview = typeof serviceReviews.$inferSelect;
export type InsertServiceReview = z.infer<typeof insertServiceReviewSchema>;
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;

// Experience Types schemas and types
export const insertExperienceTypeSchema = createInsertSchema(experienceTypes).omit({ id: true, createdAt: true });
/**
 * The six occasion SWITCHES (migration 276, ledger `2026-09-03-occasion-switches`) as an
 * ALLOWLIST body schema — a `.pick()` of exactly those columns, never an `.omit()` of everything
 * else (§19: a privileged column is client-settable BY DEFAULT under a denylist, and nobody edits
 * an omit list for a column that did not exist when it was written). `.partial()` so a future
 * admin editor can send one switch without restating the other five.
 *
 * NO WRITER ROUTE EXISTS IN THIS LANE — the seeder
 * (`server/seeds/experience-template-tabs.seed.ts`) is the one author of these values today. This
 * schema is here so that when an admin editor is built it starts from the allowlist shape rather
 * than reaching for `insertExperienceTypeSchema.partial()`, which would expose the whole row.
 * The enums are the app-side enforcement of the value sets the DB deliberately does not CHECK.
 */
export const experienceTypeSwitchesSchema = createInsertSchema(experienceTypes)
  .pick({
    defaultStops: true,
    defaultDuration: true,
    defaultSchedule: true,
    defaultGuests: true,
    vocabulary: true,
    defaultVisibility: true,
  })
  .extend({
    defaultStops: z.enum(["one", "many"]).nullable(),
    defaultDuration: z.enum(["day", "range"]).nullable(),
    defaultSchedule: z.boolean().nullable(),
    defaultGuests: z.boolean().nullable(),
    vocabulary: z.enum(["travelers", "guests", "attendees"]).nullable(),
    defaultVisibility: z.enum(["shown", "hidden"]).nullable(),
  })
  .partial();
export type ExperienceTypeSwitches = z.infer<typeof experienceTypeSwitchesSchema>;

/**
 * The hireable role keys an occasion may name (migration 280, ledger `2026-09-04-roles-needed`,
 * CLAUDE.md Locked Decision 31; `dinner_host` added by migration 402). These are
 * `service_categories.category_key` values. The taxonomy registry is the authority that
 * defines them. This constant is a mirror for app-side validation, NOT a second source of truth:
 * `scripts/check-roles-needed-reachability.cjs` fails CI if the two ever disagree, so a key added
 * here without a category behind it cannot land.
 *
 * The four `aff_*` keys 034 also assigns are deliberately ABSENT: they are affiliate SOURCES, not
 * disciplines anyone hires. An occasion never "needs an aff_air_hotel".
 */
export const OCCASION_ROLE_KEYS = [
  "accessibility_specialist",
  "accommodation",
  "activity_provider",
  "av_tech",
  "caterer",
  "childcare_family",
  "concierge_vip",
  "dining_venue",
  // `dinner_host` — migration 402, ledger `2026-10-21-supply-registration-fixes`.
  "dinner_host",
  "entertainment",
  "event_coordinator",
  "florist",
  "hair_makeup",
  "officiant",
  "photography",
  "printing_materials",
  "private_chef",
  "private_transportation",
  "rentals",
  "tour_guide",
  // `venue` — the 21st discipline (migration 285, ledger `2026-09-04-venue-category`). Assigned by
  // a TAXONOMY-REGISTRY migration, not by 034: the authority for this list is the committed
  // registry in `scripts/lib/taxonomy-registry.cjs`, which both reachability guards and
  // `shared/__tests__/roles-needed.test.ts` R3 read.
  "venue",
  "videographer",
] as const;
export type OccasionRoleKey = (typeof OCCASION_ROLE_KEYS)[number];

/**
 * `experience_types.roles_needed` as an ALLOWLIST body schema — a `.pick()` of exactly that one
 * column, never an `.omit()` of everything else (§19: under a denylist a privileged column is
 * client-settable BY DEFAULT, and nobody edits an omit list for a column that did not exist when it
 * was written). Same posture as `experienceTypeSwitchesSchema` above.
 *
 * NO WRITER ROUTE EXISTS IN THIS LANE. The seeder
 * (`server/seeds/experience-template-tabs.seed.ts`) is the ONE author, writing by UPDATE keyed on
 * `slug` — a second author of this column is the derivation-drift class §18 rule 1 names. The enum
 * is the app-side enforcement of the value set the DB deliberately does not CHECK (a CHECK here is
 * the publish-time drizzle-push failure the Coordination Prevention rules warn about).
 *
 * `.nullable()` is load-bearing: NULL means NOT SET, and the reader omits the hire prompt for it
 * (§13). An empty array is deliberately not a second empty state.
 */
export const experienceTypeRolesSchema = createInsertSchema(experienceTypes)
  .pick({ rolesNeeded: true })
  .extend({
    rolesNeeded: z.array(z.enum(OCCASION_ROLE_KEYS)).nullable(),
  })
  .partial();
export type ExperienceTypeRoles = z.infer<typeof experienceTypeRolesSchema>;
export const insertExperienceTemplateStepSchema = createInsertSchema(experienceTemplateSteps).omit({ id: true, createdAt: true });
export const insertExpertExperienceTypeSchema = createInsertSchema(expertExperienceTypes).omit({ id: true, createdAt: true });
export const insertUserExperienceSchema = createInsertSchema(userExperiences).omit({ id: true, userId: true, createdAt: true, updatedAt: true });
/**
 * THE FORMAT AUTHORITY for `user_experiences.start_time` (migration 282, ledger
 * `2026-09-04-stops-and-event-time`, CLAUDE.md Locked Decision 35).
 *
 * The column carries NO DB CHECK — the publish-trap posture — so this regex IS the only thing
 * standing between the wire and the row, and it is stated ONCE, here, rather than at the route
 * (§18 rule 1: a second copy would drift the day one of them is loosened). The route's pick-based
 * allowlist `.extend()`s exactly this schema onto the field.
 *
 * IT IS A SHAPE CHECK ONLY: "HH:MM", two digits, a colon, two digits, stored verbatim and never
 * converted (the zone it is read in is the plan's `trips.timezone`, ruling 30). RANGE IS
 * DELIBERATELY NOT VALIDATED — "25:00" parses. Nothing reads or does arithmetic on this value yet,
 * and a range rule invented by an admission schema becomes a second authority the day a real time
 * model arrives; when a reader needs one, it belongs with that reader, stated once.
 *
 * `.nullable()` is load-bearing: an explicit `null` is how a traveler CLEARS a time they set.
 * `.optional()` keeps an untouched field absent, which under the PATCH's `.partial()` means "not
 * mentioned" — a different answer from `null` meaning "cleared" (§13, two states kept as two).
 */
export const userExperienceStartTimeSchema = z
  .string()
  .regex(/^\d{2}:\d{2}$/, 'startTime must be a wall-clock "HH:MM"')
  .nullable()
  .optional();

/**
 * Row 277 (migration 413, ledger `2026-10-28-guest-landing-fields`): THE SHAPE AUTHORITIES for the
 * three guest-landing columns, stated once (§18 rule 1). The route's pick-based allowlist
 * `.extend()`s exactly these. `.nullable()` clears a value; `.optional()` keeps an untouched field
 * absent (the PATCH's "not mentioned"). The 1000-character note cap is this lane's default, not a
 * ruling; the address cap is the column's own 255. rsvpBy is a shape check only ("YYYY-MM-DD"),
 * like startTime.
 */
export const userExperienceHostNoteSchema = z.string().max(1000).nullable().optional();
export const userExperienceVenueAddressSchema = z.string().max(255).nullable().optional();
export const userExperienceRsvpBySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'rsvpBy must be a date "YYYY-MM-DD"')
  .nullable()
  .optional();

/**
 * The column's own declared capacity, derived from its `decimal(precision, scale)` rather than
 * typed out as a magic number: 8 integer digits and 2 decimal places. A larger value would not be
 * rejected by anything until Postgres threw `numeric field overflow` behind a 500, so the cap is
 * stated where the shape is. It is the COLUMN's limit, not an invented business rule about how
 * large a traveler's budget may be.
 */
const USER_EXPERIENCE_BUDGET_MAX = 10 ** (10 - 2) - 0.01;

/**
 * THE SHAPE AUTHORITY for `user_experiences.budget` (ledger `2026-09-04-event-budget`; CLAUDE.md
 * Locked Decision 29). Stated ONCE, here, and `.extend()`ed onto the ONE pick-based allowlist the
 * POST and the PATCH share — a second copy at the route is the drift §18 rule 1 names.
 *
 * WHAT IT ADMITS, and why each choice is deliberate:
 *  - A NUMBER. `createInsertSchema` derives `z.string()` for a `decimal` column (drizzle reads and
 *    writes numerics as strings), which meant the pick accepted `"abc"` — a value the column
 *    cannot hold, refused only later by Postgres — while refusing the number a client naturally
 *    sends. This narrows the wire to a real number and converts to the DB's string HERE, in the
 *    one place that knows the column's scale.
 *  - `.nullable()` is load-bearing: an explicit `null` is how a traveler CLEARS a budget they
 *    stated. `.optional()` keeps an untouched field ABSENT, which under the PATCH's `.partial()`
 *    means "not mentioned" — a different answer from "cleared" (§13, two states kept as two).
 *  - NEGATIVES ARE REFUSED. This is a deliberate departure from the `startTime` precedent, which
 *    validates shape and not range: "25:00" is well-formed and merely meaningless, whereas a
 *    stated budget below zero is not a statement anyone can make, and unlike a clock it is SUMMED
 *    by a reader (`planBudgetTotal`), where a negative would silently cancel out another event's
 *    real number. The refusal lives at admission because that is the only place that can stop one
 *    being born; the reader deliberately does NOT filter, so it can never disagree with the rows
 *    it claims to total.
 *
 * IT IS NOT A MONEY FIELD IN THE §14 SENSE. A budget is the traveler's own planning statement, it
 * is read by no charge, fee, payout or rate path, and it must never become one.
 */
export const userExperienceBudgetSchema = z
  .number({ invalid_type_error: "budget must be a number, not a string" })
  .finite()
  .min(0, "budget cannot be negative")
  .max(USER_EXPERIENCE_BUDGET_MAX)
  .nullable()
  .optional()
  // To the DB's own representation, at the column's own scale. Done once, here, so no caller has
  // to know that a `decimal` column round-trips as a string.
  .transform((value) => (typeof value === "number" ? value.toFixed(2) : value));
export const insertUserExperienceItemSchema = createInsertSchema(userExperienceItems).omit({ id: true, createdAt: true });

export type ExperienceType = typeof experienceTypes.$inferSelect;
export type InsertExperienceType = z.infer<typeof insertExperienceTypeSchema>;
export type ExperienceTemplateStep = typeof experienceTemplateSteps.$inferSelect;
export type InsertExperienceTemplateStep = z.infer<typeof insertExperienceTemplateStepSchema>;
export type ExpertExperienceType = typeof expertExperienceTypes.$inferSelect;
export type InsertExpertExperienceType = z.infer<typeof insertExpertExperienceTypeSchema>;

// Expert Service Categories & Offerings schemas and types
export const insertExpertServiceCategorySchema = createInsertSchema(expertServiceCategories).omit({ id: true, createdAt: true });
export const insertExpertServiceOfferingSchema = createInsertSchema(expertServiceOfferings).omit({ id: true, createdAt: true });
export const insertExpertSpecializationSchema = createInsertSchema(expertSpecializations).omit({ id: true, createdAt: true });

export type ExpertServiceCategory = typeof expertServiceCategories.$inferSelect;
export type InsertExpertServiceCategory = z.infer<typeof insertExpertServiceCategorySchema>;
export type ExpertServiceOffering = typeof expertServiceOfferings.$inferSelect;
export type InsertExpertServiceOffering = z.infer<typeof insertExpertServiceOfferingSchema>;
export type ExpertSpecialization = typeof expertSpecializations.$inferSelect;
export type InsertExpertSpecialization = z.infer<typeof insertExpertSpecializationSchema>;

// Expert Custom Services schemas and types
// (table dropped in migration 013; type kept manually for storage adapter compatibility)
export const insertProviderServiceListingSchema = z.object({
  title: z.string(),
  description: z.string().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  existingCategoryId: z.string().nullable().optional(),
  price: z.string(),
  duration: z.string().nullable().optional(),
  deliverables: z.array(z.string()).optional(),
  cancellationPolicy: z.string().nullable().optional(),
  leadTime: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  galleryImages: z.array(z.string()).optional(),
  experienceTypes: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

export type ProviderServiceListing = {
  id: string;
  expertId: string;
  title: string;
  description: string | null;
  categoryName: string | null;
  existingCategoryId: string | null;
  price: string;
  duration: string | null;
  deliverables: unknown;
  cancellationPolicy: string | null;
  leadTime: string | null;
  imageUrl: string | null;
  galleryImages: unknown;
  experienceTypes: unknown;
  status: "draft" | "submitted" | "approved" | "rejected";
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  rejectionReason: string | null;
  isActive: boolean | null;
  bookingsCount: number | null;
  averageRating: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};
export type InsertProviderServiceListing = z.infer<typeof insertProviderServiceListingSchema>;

// Influencer schemas and types
export const insertInfluencerReferralSchema = createInsertSchema(influencerReferrals).omit({ id: true, createdAt: true });
export const insertInfluencerCuratedContentSchema = createInsertSchema(influencerCuratedContent).omit({ 
  id: true, 
  viewCount: true, 
  saveCount: true, 
  createdAt: true, 
  updatedAt: true 
});

export type InfluencerReferral = typeof influencerReferrals.$inferSelect;
export type InsertInfluencerReferral = z.infer<typeof insertInfluencerReferralSchema>;
export type InfluencerCuratedContent = typeof influencerCuratedContent.$inferSelect;
export type InsertInfluencerCuratedContent = z.infer<typeof insertInfluencerCuratedContentSchema>;

export type UserExperience = typeof userExperiences.$inferSelect;
export type InsertUserExperience = z.infer<typeof insertUserExperienceSchema>;
export type UserExperienceItem = typeof userExperienceItems.$inferSelect;
export type InsertUserExperienceItem = z.infer<typeof insertUserExperienceItemSchema>;

// AI Itinerary Optimization schemas and types
export const insertItineraryComparisonSchema = createInsertSchema(itineraryComparisons).omit({ id: true, createdAt: true, updatedAt: true });
export const insertItineraryVariantSchema = createInsertSchema(itineraryVariants).omit({ id: true, createdAt: true });
export const insertItineraryVariantItemSchema = createInsertSchema(itineraryVariantItems).omit({ id: true, createdAt: true });
export const insertItineraryVariantMetricSchema = createInsertSchema(itineraryVariantMetrics).omit({ id: true, createdAt: true });

export type ItineraryComparison = typeof itineraryComparisons.$inferSelect;
export type InsertItineraryComparison = z.infer<typeof insertItineraryComparisonSchema>;
export type ItineraryVariant = typeof itineraryVariants.$inferSelect;
export type InsertItineraryVariant = z.infer<typeof insertItineraryVariantSchema>;
export type ItineraryVariantItem = typeof itineraryVariantItems.$inferSelect;
export type InsertItineraryVariantItem = z.infer<typeof insertItineraryVariantItemSchema>;
export type ItineraryVariantMetric = typeof itineraryVariantMetrics.$inferSelect;
export type InsertItineraryVariantMetric = z.infer<typeof insertItineraryVariantMetricSchema>;

// Custom Venues schemas and types
// ALLOWLIST, not a denylist (§19 / #PS18 — the FIRST pick-based conversion of a body-reachable
// insert schema). The .omit() form left `userId` and `source` client-settable by default: the
// POST route never stamped an owner, so a caller could birth a venue owned by someone else (who
// then owns it for the PATCH/DELETE ownership checks), and PATCH's `.partial()` let an owner hand
// a venue to another account outright. §19's stated fix shape is exactly this — a new privileged
// column is unreachable until someone deliberately names it here.
//
// `userId` is stamped from the session; `source` is server-authored provenance (defaults 'custom').
// `tripId` IS pickable but the routes verify the caller owns that trip — the FK only requires the
// row to exist, not to be yours.
export const insertCustomVenueSchema = createInsertSchema(customVenues).pick({
  tripId: true,
  experienceType: true,
  name: true,
  address: true,
  latitude: true,
  longitude: true,
  venueType: true,
  notes: true,
  estimatedCost: true,
  imageUrl: true,
});
export type CustomVenue = typeof customVenues.$inferSelect;
export type InsertCustomVenue = z.infer<typeof insertCustomVenueSchema>;

// === DESTINATION CALENDAR SYSTEM ===

export const destinationEventTypeEnum = ["festival", "holiday", "weather", "season", "cultural", "sporting", "religious", "other"] as const;
export const destinationEventStatusEnum = ["draft", "pending", "approved", "rejected"] as const;
export const seasonRatingEnum = ["best", "good", "average", "avoid"] as const;

export const destinationEvents = pgTable("destination_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  country: varchar("country", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }),
  region: varchar("region", { length: 100 }),
  
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  
  eventType: varchar("event_type", { length: 30 }).default("other"),
  
  startMonth: integer("start_month"),
  endMonth: integer("end_month"),
  specificDate: date("specific_date"),
  isRecurring: boolean("is_recurring").default(true),
  year: integer("year"),
  
  seasonRating: varchar("season_rating", { length: 20 }),
  
  highlights: jsonb("highlights").default([]),
  tips: text("tips"),
  
  sourceType: varchar("source_type", { length: 20 }).default("manual"),
  sourceId: varchar("source_id", { length: 255 }),
  
  contributorId: varchar("contributor_id").references(() => users.id, { onDelete: "set null" }),
  status: varchar("status", { length: 20 }).default("pending"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at"),
  rejectionReason: text("rejection_reason"),
  
  metadata: jsonb("metadata").default({}),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const destinationSeasons = pgTable("destination_seasons", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  country: varchar("country", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }),
  
  month: integer("month").notNull(),
  rating: varchar("rating", { length: 20 }).notNull(),
  
  weatherDescription: text("weather_description"),
  averageTemp: text("average_temp"),
  rainfall: varchar("rainfall", { length: 50 }),
  
  crowdLevel: varchar("crowd_level", { length: 20 }),
  priceLevel: varchar("price_level", { length: 20 }),
  
  highlights: jsonb("highlights").default([]),
  
  sourceType: varchar("source_type", { length: 20 }).default("system"),
  
  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Destination Calendar schemas and types
export const insertDestinationEventSchema = createInsertSchema(destinationEvents).omit({ id: true, createdAt: true, updatedAt: true, reviewedAt: true });
export const insertDestinationSeasonSchema = createInsertSchema(destinationSeasons).omit({ id: true, createdAt: true, updatedAt: true, sourceClass: true, reuseClass: true });

export type DestinationEvent = typeof destinationEvents.$inferSelect;
export type InsertDestinationEvent = z.infer<typeof insertDestinationEventSchema>;
export type DestinationSeason = typeof destinationSeasons.$inferSelect;
export type InsertDestinationSeason = z.infer<typeof insertDestinationSeasonSchema>;

// === COORDINATION HUB: Vendor Availability System ===

export const vendorAvailabilityStatusEnum = ["available", "limited", "fully_booked", "blocked"] as const;

export const vendorAvailabilitySlots = pgTable("vendor_availability_slots", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),

  date: date("date").notNull(),
  startTime: varchar("start_time", { length: 10 }), // "09:00", "14:00"
  endTime: varchar("end_time", { length: 10 }),

  capacity: integer("capacity").default(1),
  bookedCount: integer("booked_count").default(0),
  status: varchar("status", { length: 20 }).default("available"),

  pricing: jsonb("pricing").default({}),
  discounts: jsonb("discounts").default([]),

  minimumNotice: varchar("minimum_notice", { length: 50 }).default("24 hours"),
  cancellationPolicy: varchar("cancellation_policy", { length: 100 }),
  specialRequirements: jsonb("special_requirements").default([]),

  confirmationMethod: varchar("confirmation_method", { length: 20 }).default("instant"),

  // S11 (migration 213, DECISIONS.md ledger row 107): app-enforced provenance vocabulary
  // ('pattern' | 'date_range' | NULL = manually created) — NO DB CHECK (migration-181/195
  // posture). Lets a materializer-authored row be told apart from a manually-created one before
  // a price-edit re-price or a future stale-slot cleanup pass ever touches it. Every pre-213 row
  // (including every pre-213 S7 pattern-materialized row — not backfilled, §13: an honest NULL
  // beats a guess) reads back NULL.
  materializedFrom: varchar("materialized_from", { length: 20 }),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // S7 (DECISIONS.md ledger 102, migration 210, S7-Q2): the availability materializer's
  // idempotency target — `db.insert(vendorAvailabilitySlots).values(rows).onConflictDoNothing({
  // target: [...] })` against this index is what lets re-materializing a pattern/blackout change
  // never duplicate a slot and never touch an existing row's capacity/booked_count/status (manual
  // edits and live bookings survive untouched). DELIBERATELY NOT PARTIAL (no WHERE clause), even
  // though start_time is nullable: a plain composite unique index already tolerates multiple NULL
  // start_times per (service_id, date) under standard SQL NULL semantics (NULL is never considered
  // equal to NULL), so no WHERE predicate is needed for correctness — and Drizzle's
  // `onConflictDoNothing({ target: [...] })` emits `ON CONFLICT (cols) DO NOTHING` with no WHERE,
  // which Postgres can only use to infer a MATCHING arbiter index; pointing it at a partial index
  // (tried during development) fails with "there is no unique or exclusion constraint matching the
  // ON CONFLICT specification" because the inference clause's predicate must match the index's
  // predicate verbatim. Declared here per the publish-trap rule (migration-155/sb_idempotency_key_idx
  // lesson: an index the code depends on, absent from schema.ts, is dropped by the Replit
  // deploy-push on the next publish once the migration is already stamped). Migration 210
  // defensively verifies no pre-existing duplicates and FAILS LOUDLY if any are found — see its
  // header and scripts/preflight-prod-unique-indexes.cjs for the required pre-publish check.
  uniqueIndex("vendor_availability_slots_service_date_start_unique")
    .on(table.serviceId, table.date, table.startTime),
]);

// === COORDINATION HUB: Itinerary Coordination State ===

export const coordinationStatusEnum = [
  "intake",
  "expert_matching", 
  "vendor_discovery",
  "itinerary_generation",
  "optimization",
  "booking_coordination",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled"
] as const;

export const coordinationStates = pgTable("coordination_states", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  experienceType: varchar("experience_type", { length: 50 }).notNull(),
  
  status: varchar("status", { length: 30 }).default("intake"),
  path: varchar("path", { length: 20 }).default("browse"),
  
  userRequest: jsonb("user_request").default({}),
  destination: varchar("destination", { length: 255 }),
  dates: jsonb("dates").default({}),
  travelers: jsonb("travelers").default({}),
  budget: jsonb("budget").default({}),
  preferences: jsonb("preferences").default({}),
  
  assignedExpertId: varchar("assigned_expert_id").references(() => users.id, { onDelete: "set null" }),
  expertRecommendations: jsonb("expert_recommendations").default({}),
  
  selectedVendors: jsonb("selected_vendors").default([]),
  customVenueIds: jsonb("custom_venue_ids").default([]),
  
  generatedItinerary: jsonb("generated_itinerary").default({}),
  optimizationScore: decimal("optimization_score", { precision: 5, scale: 2 }),
  aiInsights: jsonb("ai_insights").default({}),
  
  bookingStatuses: jsonb("booking_statuses").default([]),
  confirmations: jsonb("confirmations").default([]),
  
  timeline: jsonb("timeline").default([]),
  stateHistory: jsonb("state_history").default([]),
  
  totalEstimatedCost: decimal("total_estimated_cost", { precision: 10, scale: 2 }),
  totalConfirmedCost: decimal("total_confirmed_cost", { precision: 10, scale: 2 }),

  // Coordination FEE capture (CLAUDE.md §7 "Quote-only → CAPTURED", migration 125). 1:1 per
  // engagement. fee_amount_cents is the NET charged (after the paid-optimize credit); fee_credit_cents
  // is the applied credit. State machine has a DB CHECK (unpaid|pending|paid).
  feePaymentStatus: varchar("fee_payment_status", { length: 20 }).notNull().default("unpaid"),
  feePaymentIntentId: varchar("fee_payment_intent_id"),
  feeAmountCents: integer("fee_amount_cents"),
  feeCreditCents: integer("fee_credit_cents").notNull().default(0),
  feePaidAt: timestamp("fee_paid_at"),

  // Set to true when a refund is processed but no platform_revenue rows are found to reverse.
  // This is an admin-visible flag indicating a ledger inconsistency that needs manual review.
  revenueReversalMissing: boolean("revenue_reversal_missing").notNull().default(false),
  // #877 (migration 169): lets an admin mark the above ledger-gap warning reviewed instead of
  // it warning forever in the admin concierge panel. NULL = not yet reviewed (open warning).
  revenueReversalReviewedAt: timestamp("revenue_reversal_reviewed_at"),
  revenueReversalReviewedBy: varchar("revenue_reversal_reviewed_by").references(() => users.id, { onDelete: "set null" }),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  completedAt: timestamp("completed_at"),
});

// Paid-signal ledger (CLAUDE.md §7 "Paid-signal ledger", migration 125). One row per PAID
// Event-branch optimize fee, recorded by optimization-payments/confirm. Applied ONCE against a
// coordination fee: consumed_by_coordination_id (+ the atomic claim in the pay route) is what
// prevents double-credit. source_payment_intent_id is UNIQUE so the insert is idempotent.
export const coordinationFeeCredits = pgTable("coordination_fee_credits", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sourcePaymentIntentId: varchar("source_payment_intent_id").notNull().unique(),
  amountCents: integer("amount_cents").notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  eventType: varchar("event_type", { length: 50 }),
  consumedByCoordinationId: varchar("consumed_by_coordination_id").references(() => coordinationStates.id, { onDelete: "set null" }),
  consumedAt: timestamp("consumed_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  // Migrations 125 + 126: partial indexes for credit availability and event-scoped lookups.
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("idx_coord_fee_credits_available")
    .on(table.userId, table.createdAt.desc())
    .where(sql`consumed_by_coordination_id IS NULL`),
  index("idx_coord_fee_credits_event_scoped")
    .on(table.userId, table.eventType, table.createdAt)
    .where(sql`consumed_by_coordination_id IS NULL`),
]);

export const coordinationBookings = pgTable("coordination_bookings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  coordinationId: varchar("coordination_id").notNull().references(() => coordinationStates.id, { onDelete: "cascade" }),
  
  itemType: varchar("item_type", { length: 30 }).notNull(),
  itemId: varchar("item_id", { length: 255 }).notNull(),
  itemName: varchar("item_name", { length: 255 }).notNull(),
  
  vendorId: varchar("vendor_id").references(() => users.id, { onDelete: "set null" }),
  serviceId: varchar("service_id").references(() => providerServices.id, { onDelete: "set null" }),
  availabilitySlotId: varchar("availability_slot_id").references(() => vendorAvailabilitySlots.id, { onDelete: "set null" }),
  
  scheduledDate: date("scheduled_date"),
  scheduledTime: varchar("scheduled_time", { length: 10 }),
  duration: varchar("duration", { length: 50 }),
  
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 10 }).default("USD"),
  
  status: varchar("status", { length: 30 }).default("pending"),
  bookingReference: varchar("booking_reference", { length: 100 }),
  confirmationDetails: jsonb("confirmation_details").default({}),
  
  source: varchar("source", { length: 30 }).default("platform"),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  confirmedAt: timestamp("confirmed_at"),
});

// ============ API CACHE TABLES ============
// Cache tables for storing API data locally with location info for mapping

// Preference tags enum for filtering
export const preferenceTagsEnum = [
  "budget", "luxury", "family", "adventure", "business", "beach", "city", "nature",
  "culture_history", "food_dining", "nature_outdoors", "nightlife", "shopping",
  "wellness_spa", "art_museums", "romantic", "solo", "group"
] as const;

export const hotelCache = pgTable("hotel_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  hotelId: varchar("hotel_id", { length: 100 }).notNull(),
  cityCode: varchar("city_code", { length: 10 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  address: text("address"),
  // Enhanced location fields
  city: varchar("city", { length: 255 }),
  state: varchar("state", { length: 100 }),
  county: varchar("county", { length: 100 }),
  countryCode: varchar("country_code", { length: 10 }),
  countryName: varchar("country_name", { length: 100 }),
  postalCode: varchar("postal_code", { length: 20 }),
  // Provider and rating
  provider: varchar("provider", { length: 100 }).default("amadeus"),
  rating: varchar("rating", { length: 10 }),
  starRating: integer("star_rating"),
  reviewCount: integer("review_count").default(0),
  popularityScore: integer("popularity_score").default(0),
  // Preference tags for filtering
  preferenceTags: jsonb("preference_tags").default([]),
  // Existing fields
  amenities: jsonb("amenities").default([]),
  media: jsonb("media").default([]),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  // 365 (ledger 2026-10-10-s1-d1-liteapi): LiteAPI static content. Nullable, no DEFAULT/CHECK. Written only by
  // the nightly LiteAPI sync (server/services/liteapi-sync.service.ts); rates are never stored here.
  providerHotelId: varchar("provider_hotel_id", { length: 100 }),
  hotelTypeId: integer("hotel_type_id"),
  guestRating: decimal("guest_rating", { precision: 4, scale: 2 }),
  mainImageUrl: text("main_image_url"),
  fetchedAt: timestamp("fetched_at"),
  contentUpdatedAt: timestamp("content_updated_at"),
  // PARTNER-1 (migration 432, ledger `2026-11-03-gate1-partner1`): our own reviewed description — the only text a
  // traveler reads about this row, once editorial_reviewed_at is set. Nullable, no default; the supplier's text is never shown.
  editorialDescription: text("editorial_description"),
  editorialReviewedAt: timestamp("editorial_reviewed_at"),
}, (table) => ({
  // 365: empty at creation (provider_hotel_id is born NULL; NULLs never collide). The sync's upsert key.
  providerHotelUniq: uniqueIndex("uq_hotel_cache_provider_hotel").on(table.provider, table.providerHotelId),
}));

export const hotelOfferCache = pgTable("hotel_offer_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  hotelCacheId: varchar("hotel_cache_id").notNull().references(() => hotelCache.id, { onDelete: "cascade" }),
  offerId: varchar("offer_id", { length: 100 }).notNull(),
  checkInDate: date("check_in_date").notNull(),
  checkOutDate: date("check_out_date").notNull(),
  roomType: varchar("room_type", { length: 100 }),
  roomDescription: text("room_description"),
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 10 }).default("USD"),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const activityCache = pgTable("activity_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  productCode: varchar("product_code", { length: 100 }).notNull().unique(),
  destination: varchar("destination", { length: 255 }).notNull(),
  title: varchar("title", { length: 500 }).notNull(),
  description: text("description"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  meetingPoint: text("meeting_point"),
  // Enhanced location fields
  address: text("address"),
  city: varchar("city", { length: 255 }),
  state: varchar("state", { length: 100 }),
  county: varchar("county", { length: 100 }),
  countryCode: varchar("country_code", { length: 10 }),
  countryName: varchar("country_name", { length: 100 }),
  postalCode: varchar("postal_code", { length: 20 }),
  // Provider and categorization
  provider: varchar("provider", { length: 100 }).default("viator"),
  category: varchar("category", { length: 100 }),
  subcategory: varchar("subcategory", { length: 100 }),
  // Preference tags for filtering (budget, luxury, family, adventure, etc.)
  preferenceTags: jsonb("preference_tags").default([]),
  popularityScore: integer("popularity_score").default(0),
  // Existing fields
  durationMinutes: integer("duration_minutes"),
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 10 }).default("USD"),
  rating: decimal("rating", { precision: 3, scale: 2 }),
  reviewCount: integer("review_count").default(0),
  imageUrl: text("image_url"),
  flags: jsonb("flags").default([]),
  tags: jsonb("tags").default([]),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  // PARTNER-1 (migration 432, ledger `2026-11-03-gate1-partner1`): our own reviewed description — the only text a
  // traveler reads about this row, once editorial_reviewed_at is set. Nullable, no default; the supplier's text is never shown.
  editorialDescription: text("editorial_description"),
  editorialReviewedAt: timestamp("editorial_reviewed_at"),
});

// flight_cache RETIRED by migration 176 (writerless since the Amadeus drop, ruling 34;
// last route reader deleted in PR #425). Do not re-declare without a new ruling.

export const locationCache = pgTable("location_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  iataCode: varchar("iata_code", { length: 10 }).notNull(),
  locationType: varchar("location_type", { length: 20 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  detailedName: text("detailed_name"),
  cityName: varchar("city_name", { length: 255 }),
  cityCode: varchar("city_code", { length: 10 }),
  countryName: varchar("country_name", { length: 100 }),
  countryCode: varchar("country_code", { length: 10 }),
  regionCode: varchar("region_code", { length: 20 }),
  stateCode: varchar("state_code", { length: 20 }),
  latitude: text("latitude"),
  longitude: text("longitude"),
  timeZoneOffset: varchar("timezone_offset", { length: 10 }),
  travelerScore: integer("traveler_score"),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

// Optimizer activity geocoding cache (migration 267). Additive and declared here with the
// migration's exact unique-index name per the publish-trap rule. `status` is app-enforced
// (`success` | `miss`) with deliberately no DB CHECK.
export const optimizerGeocodeCache = pgTable("optimizer_geocode_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  provider: varchar("provider", { length: 32 }).notNull().default("google"),
  queryHash: varchar("query_hash", { length: 64 }).notNull(),
  normalizedQuery: text("normalized_query").notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  formattedAddress: text("formatted_address"),
  locationType: varchar("location_type", { length: 40 }),
  resultTypes: jsonb("result_types").notNull().default([]),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("optimizer_geocode_cache_provider_query_hash_uniq")
    .on(table.provider, table.queryHash),
]);

// ============ FEVER EVENT CACHE TABLE ============
// Caches Fever events from Impact.com to reduce API calls and improve performance

export const feverEventCache = pgTable("fever_event_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  // unique() removed from column — the migration-created index idx_fever_event_cache_event_id
  // is declared in the extras block below with its exact name; keeping column .unique() would
  // cause drizzle push to also create a second fever_event_cache_event_id_unique constraint.
  eventId: varchar("event_id", { length: 100 }).notNull(),
  title: varchar("title", { length: 500 }).notNull(),
  slug: varchar("slug", { length: 500 }),
  description: text("description"),
  shortDescription: text("short_description"),
  imageUrl: text("image_url"),
  thumbnailUrl: text("thumbnail_url"),
  category: varchar("category", { length: 100 }).notNull(),
  subcategory: varchar("subcategory", { length: 100 }),
  city: varchar("city", { length: 255 }).notNull(),
  cityCode: varchar("city_code", { length: 10 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  countryCode: varchar("country_code", { length: 10 }),
  venueName: varchar("venue_name", { length: 255 }),
  venueAddress: text("venue_address"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  sessions: jsonb("sessions").default([]),
  currency: varchar("currency", { length: 10 }).default("USD"),
  minPrice: decimal("min_price", { precision: 10, scale: 2 }),
  maxPrice: decimal("max_price", { precision: 10, scale: 2 }),
  priceRange: varchar("price_range", { length: 100 }),
  isFree: boolean("is_free").default(false),
  isSoldOut: boolean("is_sold_out").default(false),
  rating: decimal("rating", { precision: 3, scale: 2 }),
  reviewCount: integer("review_count").default(0),
  bookingUrl: text("booking_url").notNull(),
  affiliateUrl: text("affiliate_url"),
  tags: jsonb("tags").default([]),
  highlights: jsonb("highlights").default([]),
  provider: varchar("provider", { length: 100 }).default("fever"),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  // PARTNER-1 (migration 432, ledger `2026-11-03-gate1-partner1`): our own reviewed description — the only text a
  // traveler reads about this row, once editorial_reviewed_at is set. Nullable, no default; the supplier's text is never shown.
  editorialDescription: text("editorial_description"),
  editorialReviewedAt: timestamp("editorial_reviewed_at"),
}, (table) => [
  // Migration 221: unique index on event_id for cache-hit lookups.
  // The column.unique() was removed above — declaring here with the migration's exact index
  // name prevents drizzle push from dropping the live index and creating a differently-named one.
  uniqueIndex("idx_fever_event_cache_event_id").on(table.eventId),
]);

/**
 * Permanent Nominatim cache for a Fever address that arrived without coordinates
 * (ledger `2026-10-21-blog-checks-fever-area`, migration 401). A row is the answer, including a
 * miss (null lat/lng): it is not asked again. No DEFAULT, no CHECK, no expiry — a coordinate from
 * OpenStreetMap is stored with its attribution and kept. Server-written only; no insert schema.
 */
export const feverAddressGeocodes = pgTable("fever_address_geocodes", {
  addressKey: text("address_key").primaryKey(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  attribution: text("attribution"),
  lookedUpAt: timestamp("looked_up_at"),
});

/**
 * Boot seed stamps (ledger `2026-10-22-boot-seed-stamps`, migration 406). One row per key:
 * `boot` is the overall seed version; every other key is a seeder name. Written only after that
 * seeder (or the whole pass) succeeds. No DEFAULT, no CHECK. Server-written only; no insert schema.
 */
export const bootSeedStamps = pgTable("boot_seed_stamps", {
  stampKey: text("stamp_key").primaryKey(),
  inputHash: text("input_hash").notNull(),
  appliedAt: timestamp("applied_at").notNull(),
});

// ============ USER FILTER PREFERENCES TABLE ============
// Stores user's persistent filter and sorting preferences per item type

export const sortByOptionsEnum = ["price_low", "price_high", "rating", "popularity", "distance", "newest"] as const;
export const itemTypeEnum = ["hotel", "activity", "flight", "service", "all"] as const;

export const userFilterPreferences = pgTable("user_filter_preferences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  itemType: varchar("item_type", { length: 30 }).notNull(), // hotel, activity, flight, service, all
  // Price range filter
  priceMin: decimal("price_min", { precision: 10, scale: 2 }).default("0"),
  priceMax: decimal("price_max", { precision: 10, scale: 2 }).default("10000"),
  // Rating filter
  minRating: decimal("min_rating", { precision: 3, scale: 2 }).default("0"),
  // Sorting preference
  sortBy: varchar("sort_by", { length: 30 }).default("popularity"),
  // Selected preference tags (array of tags like budget, luxury, family, etc.)
  selectedTags: jsonb("selected_tags").default([]),
  // Text search query (optional persistent search term)
  searchQuery: text("search_query"),
  // Location filters
  county: varchar("county", { length: 100 }),
  state: varchar("state", { length: 100 }),
  countryCode: varchar("country_code", { length: 10 }),
  // Timestamps
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============ AMADEUS POI CACHE TABLE ============
export const poiCache = pgTable("poi_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  amadeusId: varchar("amadeus_id", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 500 }).notNull(),
  category: varchar("category", { length: 100 }).notNull(),
  rank: integer("rank").default(0),
  latitude: decimal("latitude", { precision: 10, scale: 7 }).notNull(),
  longitude: decimal("longitude", { precision: 10, scale: 7 }).notNull(),
  city: varchar("city", { length: 255 }),
  country: varchar("country", { length: 100 }),
  countryCode: varchar("country_code", { length: 10 }),
  tags: jsonb("tags").default([]),
  rawData: jsonb("raw_data").default({}),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

// transfer_cache and safety_cache RETIRED by migration 176 (Amadeus-era, writerless,
// no live reader — ruling 34). Do not re-declare without a new ruling.

export const restaurantCache = pgTable("restaurant_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  externalId: varchar("external_id", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  cuisine: varchar("cuisine", { length: 255 }),
  priceLevel: varchar("price_level", { length: 10 }),
  rating: varchar("rating", { length: 10 }),
  reviewCount: integer("review_count").default(0),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  city: varchar("city", { length: 255 }),
  bookingUrl: text("booking_url"),
  imageUrl: text("image_url"),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

// Cache schemas and types
export const insertHotelCacheSchema = createInsertSchema(hotelCache).omit({ id: true, lastUpdated: true });
export const insertHotelOfferCacheSchema = createInsertSchema(hotelOfferCache).omit({ id: true, lastUpdated: true });
export const insertActivityCacheSchema = createInsertSchema(activityCache).omit({ id: true, lastUpdated: true });
export const insertLocationCacheSchema = createInsertSchema(locationCache).omit({ id: true, lastUpdated: true });
export const insertFeverEventCacheSchema = createInsertSchema(feverEventCache).omit({ id: true, lastUpdated: true });
export const insertPoiCacheSchema = createInsertSchema(poiCache).omit({ id: true, lastUpdated: true });
export const insertUserFilterPreferencesSchema = createInsertSchema(userFilterPreferences).omit({ id: true, createdAt: true, updatedAt: true });

export type HotelCache = typeof hotelCache.$inferSelect;
export type InsertHotelCache = z.infer<typeof insertHotelCacheSchema>;
export type HotelOfferCache = typeof hotelOfferCache.$inferSelect;
export type InsertHotelOfferCache = z.infer<typeof insertHotelOfferCacheSchema>;
export type ActivityCache = typeof activityCache.$inferSelect;
export type InsertActivityCache = z.infer<typeof insertActivityCacheSchema>;
export type PoiCache = typeof poiCache.$inferSelect;
export type InsertPoiCache = z.infer<typeof insertPoiCacheSchema>;
export type LocationCache = typeof locationCache.$inferSelect;
export type InsertLocationCache = z.infer<typeof insertLocationCacheSchema>;
export type FeverEventCache = typeof feverEventCache.$inferSelect;
export type InsertFeverEventCache = z.infer<typeof insertFeverEventCacheSchema>;
export type UserFilterPreferences = typeof userFilterPreferences.$inferSelect;
export type InsertUserFilterPreferences = z.infer<typeof insertUserFilterPreferencesSchema>;

export const insertRestaurantCacheSchema = createInsertSchema(restaurantCache).omit({ id: true, lastUpdated: true });
export type RestaurantCache = typeof restaurantCache.$inferSelect;
export type InsertRestaurantCache = z.infer<typeof insertRestaurantCacheSchema>;

// Coordination Hub schemas and types
export const insertVendorAvailabilitySlotSchema = createInsertSchema(vendorAvailabilitySlots).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCoordinationStateSchema = createInsertSchema(coordinationStates).omit({ id: true, createdAt: true, updatedAt: true, completedAt: true });
export const insertCoordinationBookingSchema = createInsertSchema(coordinationBookings).omit({ id: true, createdAt: true, updatedAt: true, confirmedAt: true });
export const insertCoordinationFeeCreditSchema = createInsertSchema(coordinationFeeCredits).omit({ id: true, createdAt: true, consumedAt: true, consumedByCoordinationId: true });

export type VendorAvailabilitySlot = typeof vendorAvailabilitySlots.$inferSelect;
export type InsertVendorAvailabilitySlot = z.infer<typeof insertVendorAvailabilitySlotSchema>;
export type CoordinationState = typeof coordinationStates.$inferSelect;
export type InsertCoordinationState = z.infer<typeof insertCoordinationStateSchema>;
export type CoordinationBooking = typeof coordinationBookings.$inferSelect;
export type InsertCoordinationBooking = z.infer<typeof insertCoordinationBookingSchema>;
export type CoordinationFeeCredit = typeof coordinationFeeCredits.$inferSelect;
export type InsertCoordinationFeeCredit = z.infer<typeof insertCoordinationFeeCreditSchema>;

// === AI Integration Tables ===

export const aiTaskTypeEnum = [
  "expert_matching",
  "content_generation",
  "real_time_intelligence",
  "autonomous_itinerary",
  "itinerary_optimization",
  "transportation_analysis",
  "travel_recommendations",
  "chat",
  "image_analysis"
] as const;

export const aiProviderEnum = ["grok", "claude", "openai"] as const;

export const aiInteractions = pgTable("ai_interactions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  taskType: varchar("task_type", { length: 50 }).notNull(),
  provider: varchar("provider", { length: 20 }).notNull(),
  promptTokens: integer("prompt_tokens").default(0),
  completionTokens: integer("completion_tokens").default(0),
  totalTokens: integer("total_tokens").default(0),
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 6 }).default("0"),
  durationMs: integer("duration_ms").default(0),
  success: boolean("success").default(true),
  errorMessage: text("error_message"),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export const expertMatchScores = pgTable("expert_match_scores", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").references(() => users.id, { onDelete: "set null" }),
  overallScore: integer("overall_score").notNull(),
  destinationMatch: integer("destination_match").default(0),
  specialtyMatch: integer("specialty_match").default(0),
  experienceTypeMatch: integer("experience_type_match").default(0),
  budgetAlignment: integer("budget_alignment").default(0),
  availabilityScore: integer("availability_score").default(0),
  strengths: jsonb("strengths").default([]),
  reasoning: text("reasoning"),
  requestContext: jsonb("request_context").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
});

export const destinationIntelligence = pgTable("destination_intelligence", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }).notNull(),
  startDate: varchar("start_date", { length: 10 }), // YYYY-MM-DD format, optional for date-specific cache
  endDate: varchar("end_date", { length: 10 }),
  intelligenceData: jsonb("intelligence_data").default({}),
  events: jsonb("events").default([]),
  weatherForecast: jsonb("weather_forecast").default({}),
  safetyAlerts: jsonb("safety_alerts").default([]),
  trendingExperiences: jsonb("trending_experiences").default([]),
  deals: jsonb("deals").default([]),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const trendingExperiences = pgTable("trending_experiences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }),
  experienceName: varchar("experience_name", { length: 255 }).notNull(),
  experienceType: varchar("experience_type", { length: 50 }),
  reason: text("reason"),
  popularityScore: integer("popularity_score").default(0),
  source: varchar("source", { length: 50 }).default("grok"),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
});

export const aiGeneratedItineraries = pgTable("ai_generated_itineraries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  destination: varchar("destination", { length: 255 }).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  title: varchar("title", { length: 255 }),
  summary: text("summary"),
  totalEstimatedCost: decimal("total_estimated_cost", { precision: 10, scale: 2 }),
  itineraryData: jsonb("itinerary_data").default({}),
  accommodationSuggestions: jsonb("accommodation_suggestions").default([]),
  packingList: jsonb("packing_list").default([]),
  travelTips: jsonb("travel_tips").default([]),
  provider: varchar("provider", { length: 20 }).default("grok"),
  status: varchar("status", { length: 20 }).default("generated"),
  feedback: jsonb("feedback").default({}),
  // Migration 340 (ledger 2026-10-03-smoke5-fixes): the draft's Where-to-stay ranking, computed once
  // per draft and read back on reload (NULL = not computed yet), and its place-facts lookup progress
  // (NULL = no run recorded). Nullable, no default, no check.
  whereToStay: jsonb("where_to_stay"),
  factsLookup: jsonb("facts_lookup"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Expert AI Tasks - for task delegation to AI
export const expertAiTaskStatusEnum = ["pending", "in_progress", "completed", "rejected", "regenerating"] as const;
export const expertAiTaskTypeEnum = ["client_message", "vendor_research", "itinerary_update", "content_draft", "response_draft"] as const;

export const expertAiTasks = pgTable("expert_ai_tasks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  taskType: varchar("task_type", { length: 50 }).notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  clientName: varchar("client_name", { length: 255 }),
  taskDescription: text("task_description").notNull(),
  context: jsonb("context").default({}),
  aiResult: jsonb("ai_result").default({}),
  confidence: integer("confidence"),
  qualityScore: decimal("quality_score", { precision: 3, scale: 1 }),
  editedContent: text("edited_content"),
  wasEdited: boolean("was_edited").default(false),
  tokensUsed: integer("tokens_used").default(0),
  costEstimate: decimal("cost_estimate", { precision: 10, scale: 6 }).default("0"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// AI Integration schemas and types
export const insertAIInteractionSchema = createInsertSchema(aiInteractions).omit({ id: true, createdAt: true });
export const insertExpertAiTaskSchema = createInsertSchema(expertAiTasks).omit({ id: true, createdAt: true, updatedAt: true, completedAt: true });
export const insertExpertMatchScoreSchema = createInsertSchema(expertMatchScores).omit({ id: true, createdAt: true });
export const insertDestinationIntelligenceSchema = createInsertSchema(destinationIntelligence).omit({ id: true, lastUpdated: true });
export const insertTrendingExperienceSchema = createInsertSchema(trendingExperiences).omit({ id: true, createdAt: true });
export const insertAIGeneratedItinerarySchema = createInsertSchema(aiGeneratedItineraries).omit({ id: true, createdAt: true, updatedAt: true });

export type AIInteraction = typeof aiInteractions.$inferSelect;
export type InsertAIInteraction = z.infer<typeof insertAIInteractionSchema>;
export type ExpertMatchScore = typeof expertMatchScores.$inferSelect;
export type InsertExpertMatchScore = z.infer<typeof insertExpertMatchScoreSchema>;
export type DestinationIntelligence = typeof destinationIntelligence.$inferSelect;
export type InsertDestinationIntelligence = z.infer<typeof insertDestinationIntelligenceSchema>;
export type TrendingExperience = typeof trendingExperiences.$inferSelect;
export type InsertTrendingExperience = z.infer<typeof insertTrendingExperienceSchema>;
export type AIGeneratedItinerary = typeof aiGeneratedItineraries.$inferSelect;
export type InsertAIGeneratedItinerary = z.infer<typeof insertAIGeneratedItinerarySchema>;
export type ExpertAiTask = typeof expertAiTasks.$inferSelect;
export type InsertExpertAiTask = z.infer<typeof insertExpertAiTaskSchema>;

// ============================================
// TRAVELPULSE - Real-Time Collective Intelligence
// ============================================

// Enums for TravelPulse
export const travelPulseTrendStatusEnum = ["emerging", "viral", "mainstream", "declining"] as const;
export const travelPulseVerdictEnum = ["highly_recommended", "recommended", "mixed", "skip"] as const;
export const travelPulseCrowdLevelEnum = ["quiet", "moderate", "busy", "packed"] as const;

// Trending Destinations - Core table for trending places with full intelligence
export const travelPulseTrending = pgTable("travel_pulse_trending", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  destinationName: varchar("destination_name", { length: 255 }).notNull(),
  destinationType: varchar("destination_type", { length: 50 }), // restaurant, attraction, hotel, tour, etc.
  
  // Trending metrics
  trendScore: integer("trend_score").default(0), // 0-1000 velocity score
  growthPercent: integer("growth_percent").default(0), // % increase in mentions
  mentionCount: integer("mention_count").default(0),
  trendStatus: varchar("trend_status", { length: 20 }).default("emerging"),
  triggerEvent: text("trigger_event"), // What caused the trend (influencer, news, etc.)
  
  // LiveScore data
  liveScore: decimal("live_score", { precision: 3, scale: 2 }), // 1.00 to 5.00
  liveScoreChange: decimal("live_score_change", { precision: 3, scale: 2 }), // change from 24h ago
  sentimentScore: decimal("sentiment_score", { precision: 3, scale: 2 }), // -1.00 to +1.00
  sentimentTrend: varchar("sentiment_trend", { length: 10 }), // up, down, stable
  
  // Truth Check data
  worthItPercent: integer("worth_it_percent"), // 0-100
  mehPercent: integer("meh_percent"),
  avoidPercent: integer("avoid_percent"),
  overallVerdict: varchar("overall_verdict", { length: 20 }),
  realityScore: integer("reality_score"), // 1-10 (photo vs reality)
  
  // Insights
  topHighlights: jsonb("top_highlights").default([]), // ["amazing views", "worth the wait"]
  topWarnings: jsonb("top_warnings").default([]), // ["too crowded", "overpriced"]
  crowdsourcedTips: jsonb("crowdsourced_tips").default([]), // [{tip, mentionCount}]
  
  // Best times
  bestTimeToVisit: varchar("best_time_to_visit", { length: 100 }),
  worstTimeToVisit: varchar("worst_time_to_visit", { length: 100 }),
  crowdForecast: jsonb("crowd_forecast").default([]), // [{hour, level, percent}]
  
  // Metadata
  imageUrl: text("image_url"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  detectedAt: timestamp("detected_at").defaultNow(),
  lastUpdated: timestamp("last_updated").defaultNow(),
  expiresAt: timestamp("expires_at"),
});

// LiveScores - Real-time ratings for destinations/experiences
export const travelPulseLiveScores = pgTable("travel_pulse_live_scores", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  entityName: varchar("entity_name", { length: 255 }).notNull(),
  entityType: varchar("entity_type", { length: 50 }), // restaurant, hotel, attraction, tour
  city: varchar("city", { length: 100 }).notNull(),
  
  // Time window
  windowPeriod: varchar("window_period", { length: 20 }).default("24h"), // 24h, 7d, 30d
  
  // Metrics
  mentionCount: integer("mention_count").default(0),
  uniqueUsersCount: integer("unique_users_count").default(0),
  
  // Sentiment
  avgSentiment: decimal("avg_sentiment", { precision: 3, scale: 2 }), // -1.00 to +1.00
  positiveCount: integer("positive_count").default(0),
  neutralCount: integer("neutral_count").default(0),
  negativeCount: integer("negative_count").default(0),
  sentimentTrend: varchar("sentiment_trend", { length: 10 }), // up, down, stable
  
  // LiveScore
  liveScore: decimal("live_score", { precision: 3, scale: 2 }), // 1.00 to 5.00
  scoreChange24h: decimal("score_change_24h", { precision: 3, scale: 2 }),
  scoreChange7d: decimal("score_change_7d", { precision: 3, scale: 2 }),
  
  // Trending
  isTrending: boolean("is_trending").default(false),
  trendVelocity: integer("trend_velocity").default(0),
  
  // Keywords
  topPositiveKeywords: jsonb("top_positive_keywords").default([]),
  topNegativeKeywords: jsonb("top_negative_keywords").default([]),
  
  calculatedAt: timestamp("calculated_at").defaultNow(),
  validUntil: timestamp("valid_until"),
});

// Truth Checks - Cached "Is X worth it?" analysis
export const travelPulseTruthChecks = pgTable("travel_pulse_truth_checks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  queryText: text("query_text").notNull(),
  queryHash: varchar("query_hash", { length: 64 }).unique().notNull(),
  
  // Subject
  subjectName: varchar("subject_name", { length: 255 }),
  subjectType: varchar("subject_type", { length: 50 }), // place, experience, claim
  city: varchar("city", { length: 100 }),
  
  // Analysis
  postsAnalyzed: integer("posts_analyzed").default(0),
  analysisStartDate: date("analysis_start_date"),
  analysisEndDate: date("analysis_end_date"),
  
  // Results
  worthItPercent: integer("worth_it_percent"), // 0-100
  mehPercent: integer("meh_percent"),
  avoidPercent: integer("avoid_percent"),
  overallVerdict: varchar("overall_verdict", { length: 20 }),
  
  // Insights
  positiveMentions: jsonb("positive_mentions").default([]), // [{text, count}]
  negativeMentions: jsonb("negative_mentions").default([]),
  crowdsourcedTips: jsonb("crowdsourced_tips").default([]), // [{tip, mentions, context}]
  
  // Photo vs Reality
  realityScore: integer("reality_score"), // 1-10
  expectationGap: integer("expectation_gap"), // -5 to +5
  
  // Cache metadata
  hitCount: integer("hit_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
  lastAccessedAt: timestamp("last_accessed_at").defaultNow(),
});

// Crowd Forecasts - Predicted crowd levels by hour
export const travelPulseCrowdForecasts = pgTable("travel_pulse_crowd_forecasts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  placeName: varchar("place_name", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  
  // Forecast period
  forecastDate: date("forecast_date").notNull(),
  hourOfDay: integer("hour_of_day").notNull(), // 0-23
  
  // Prediction
  crowdLevelPercent: integer("crowd_level_percent"), // 0-100
  crowdLevelLabel: varchar("crowd_level_label", { length: 20 }), // quiet, moderate, busy, packed
  confidenceScore: decimal("confidence_score", { precision: 3, scale: 2 }), // 0.00 to 1.00
  
  // Context
  weatherForecast: varchar("weather_forecast", { length: 50 }),
  specialEvents: jsonb("special_events").default([]),
  
  // Recommendations
  isOptimalWindow: boolean("is_optimal_window").default(false),
  isAvoidWindow: boolean("is_avoid_window").default(false),
  
  generatedAt: timestamp("generated_at").defaultNow(),
});

// Calendar Events - Festivals, holidays, events affecting travel
export const travelPulseCalendarEvents = pgTable("travel_pulse_calendar_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eventName: varchar("event_name", { length: 255 }).notNull(),
  eventType: varchar("event_type", { length: 50 }), // festival, holiday, conference, sporting, cultural
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  region: varchar("region", { length: 100 }), // For multi-city events
  
  // Dates
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  
  // Impact
  crowdImpact: varchar("crowd_impact", { length: 20 }), // low, moderate, high, extreme
  priceImpact: varchar("price_impact", { length: 20 }), // lower, normal, higher, surge
  crowdImpactPercent: integer("crowd_impact_percent"), // Expected % increase
  
  // Details
  description: text("description"),
  affectedAreas: jsonb("affected_areas").default([]), // Specific neighborhoods/attractions affected
  tips: jsonb("tips").default([]), // Advice for travelers during this event
  
  // Metadata
  source: varchar("source", { length: 50 }),
  imageUrl: text("image_url"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// TravelPulse schemas and types
export const insertTravelPulseTrendingSchema = createInsertSchema(travelPulseTrending).omit({ id: true, detectedAt: true, lastUpdated: true });
export const insertTravelPulseLiveScoreSchema = createInsertSchema(travelPulseLiveScores).omit({ id: true, calculatedAt: true });
export const insertTravelPulseTruthCheckSchema = createInsertSchema(travelPulseTruthChecks).omit({ id: true, createdAt: true, lastAccessedAt: true });
export const insertTravelPulseCrowdForecastSchema = createInsertSchema(travelPulseCrowdForecasts).omit({ id: true, generatedAt: true });
export const insertTravelPulseCalendarEventSchema = createInsertSchema(travelPulseCalendarEvents).omit({ id: true, createdAt: true, updatedAt: true });

export type TravelPulseTrending = typeof travelPulseTrending.$inferSelect;
export type InsertTravelPulseTrending = z.infer<typeof insertTravelPulseTrendingSchema>;
export type TravelPulseLiveScore = typeof travelPulseLiveScores.$inferSelect;
export type InsertTravelPulseLiveScore = z.infer<typeof insertTravelPulseLiveScoreSchema>;
export type TravelPulseTruthCheck = typeof travelPulseTruthChecks.$inferSelect;
export type InsertTravelPulseTruthCheck = z.infer<typeof insertTravelPulseTruthCheckSchema>;
export type TravelPulseCrowdForecast = typeof travelPulseCrowdForecasts.$inferSelect;
export type InsertTravelPulseCrowdForecast = z.infer<typeof insertTravelPulseCrowdForecastSchema>;
export type TravelPulseCalendarEvent = typeof travelPulseCalendarEvents.$inferSelect;
export type InsertTravelPulseCalendarEvent = z.infer<typeof insertTravelPulseCalendarEventSchema>;

// ============================================
// TRAVELPULSE EXTENDED - Cities, Hidden Gems, Live Feed
// ============================================

// Vibe tags for cities
export const cityVibeTagsEnum = ["romantic", "adventure", "foodie", "nightlife", "cultural", "relaxation", "family", "budget", "luxury", "nature"] as const;

// City Pulse - Aggregated city-level intelligence
export const travelPulseCities = pgTable("travel_pulse_cities", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // City identification
  cityName: varchar("city_name", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  countryCode: varchar("country_code", { length: 3 }),
  region: varchar("region", { length: 100 }),
  timezone: varchar("timezone", { length: 50 }),
  
  // Coordinates for map
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  
  // Pulse metrics
  pulseScore: integer("pulse_score").default(0), // 0-100 overall activity score
  activeTravelers: integer("active_travelers").default(0), // Currently active travelers
  trendingScore: integer("trending_score").default(0), // How hot is it trending
  crowdLevel: varchar("crowd_level", { length: 20 }).default("moderate"), // quiet, moderate, busy, packed
  
  // Vibe and highlights
  vibeTags: jsonb("vibe_tags").default([]), // Array of vibe tags
  currentHighlight: text("current_highlight"), // e.g., "Cherry Blossom Season"
  highlightEmoji: varchar("highlight_emoji", { length: 10 }),
  
  // Weather and conditions
  currentWeather: jsonb("current_weather").default({}), // temp, conditions, etc.
  weatherScore: integer("weather_score").default(50), // 0-100 how good is weather for travel
  
  // Price trends
  avgHotelPrice: decimal("avg_hotel_price", { precision: 10, scale: 2 }),
  priceChange: decimal("price_change", { precision: 5, scale: 2 }), // % change from last week
  priceTrend: varchar("price_trend", { length: 20 }), // up, down, stable
  dealAlert: text("deal_alert"), // e.g., "Hotels dropped 30%!"
  
  // Stats
  totalTrendingSpots: integer("total_trending_spots").default(0),
  totalHiddenGems: integer("total_hidden_gems").default(0),
  totalAlerts: integer("total_alerts").default(0),
  
  // Images
  imageUrl: text("image_url"),
  thumbnailUrl: text("thumbnail_url"),
  
  // AI Intelligence Data
  aiGeneratedAt: timestamp("ai_generated_at"), // When AI last updated this city
  aiSourceModel: varchar("ai_source_model", { length: 50 }), // e.g., "grok-2-1212"
  
  // AI Seasonal Insights (for Calendar integration)
  aiBestTimeToVisit: text("ai_best_time_to_visit"), // e.g., "March-May for cherry blossoms"
  aiSeasonalHighlights: jsonb("ai_seasonal_highlights").default([]), // Monthly highlights
  aiUpcomingEvents: jsonb("ai_upcoming_events").default([]), // Next 30 days events
  
  // AI Travel Tips & Recommendations
  aiTravelTips: jsonb("ai_travel_tips").default([]), // Array of tips
  aiLocalInsights: text("ai_local_insights"), // Cultural nuances, local customs
  aiSafetyNotes: text("ai_safety_notes"), // Current safety considerations
  
  // AI Optimization Data (for itinerary optimization)
  aiOptimalDuration: varchar("ai_optimal_duration", { length: 50 }), // e.g., "3-5 days"
  aiBudgetEstimate: jsonb("ai_budget_estimate").default({}), // { low: 100, mid: 200, high: 400 }
  aiMustSeeAttractions: jsonb("ai_must_see_attractions").default([]), // Top attractions
  aiAvoidDates: jsonb("ai_avoid_dates").default([]), // Dates to avoid

  expiresAt: timestamp("expires_at"),
  aiRefreshErrorCount: integer("ai_refresh_error_count").default(0),
  lastRefreshStatus: varchar("last_refresh_status", { length: 20 }),

  // Timestamps
  lastUpdated: timestamp("last_updated").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Hidden Gems - Local favorites tourists haven't discovered
export const travelPulseHiddenGems = pgTable("travel_pulse_hidden_gems", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // Location
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  placeName: varchar("place_name", { length: 200 }).notNull(),
  placeType: varchar("place_type", { length: 50 }), // restaurant, cafe, attraction, etc.
  address: text("address"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  
  // Gem metrics
  localRating: decimal("local_rating", { precision: 3, scale: 2 }), // How locals rate it
  touristMentions: integer("tourist_mentions").default(0), // Low = more hidden
  localMentions: integer("local_mentions").default(0), // High = local favorite
  gemScore: integer("gem_score").default(0), // 0-100 how "hidden" and good it is
  
  // Discovery status
  discoveryStatus: varchar("discovery_status", { length: 20 }).default("hidden"), // hidden, emerging, discovered
  daysUntilMainstream: integer("days_until_mainstream"),
  
  // Details
  description: text("description"),
  whyLocalsLoveIt: text("why_locals_love_it"),
  bestFor: jsonb("best_for").default([]), // Array of use cases
  priceRange: varchar("price_range", { length: 10 }), // $, $$, $$$, $$$$
  
  // Media
  imageUrl: text("image_url"),
  
  // AI source tracking
  aiGenerated: boolean("ai_generated").default(false),
  aiGeneratedAt: timestamp("ai_generated_at"),
  
  // Neighborhood tag (v2 spec §5.1) — soft reference into city_neighborhoods.slug;
  // populated by backfill-gem-neighborhoods.ts or set directly on AI generation.
  neighborhood: varchar("neighborhood", { length: 100 }),

  // Expert curation link — when set, the gem was explicitly recommended or
  // curated by this expert. Soft FK into users.id (expert role). Populated
  // manually by admins or via the expert workspace "Recommend a gem" action.
  curatedByExpertId: varchar("curated_by_expert_id", { length: 255 }),

  // Optional landing Moment association. NULL means the media is not approved for any
  // specific Moment and therefore cannot replace a Moment's representative photo.
  momentKey: varchar("moment_key", { length: 30 }),

  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  authorLabel: varchar("author_label", { length: 120 }),
  verifiedBy: varchar("verified_by"),
  verifiedAt: timestamp("verified_at"),
  expiresAt: timestamp("expires_at"),
  // Kyoto feed cleanup (migration 400; ledger `2026-10-20-kyoto-feed-cleanup`).
  // Nullable, no DEFAULT, no CHECK, no index. hidden_at NULL = on the traveler feed;
  // a timestamp withdraws the card. hours, admission, source_url, image_credit and
  // fact_checked_on are the official fact line and photo credit. Server-stamped only —
  // omitted from the insert schema (§19). discovery_status is not this flag.
  hiddenAt: timestamp("hidden_at"),
  hours: text("hours"),
  admission: text("admission"),
  sourceUrl: text("source_url"),
  imageCredit: text("image_credit"),
  factCheckedOn: date("fact_checked_on"),
  // Set when description or why_locals_love_it still contains a banned phrase with no
  // approved swap (hidden gem(s), or geisha outside "geisha district"). The stored text
  // stays. NULL = the copy may be shown. Nullable, no DEFAULT, no CHECK, no index.
  descriptionHiddenAt: timestamp("description_hidden_at"),
  // Timestamps
  detectedAt: timestamp("detected_at").defaultNow(),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// === City Neighborhoods Lookup (v2 spec §5.1) ===
// Explicit, denormalized neighborhood tagging is preferred over pure proximity:
// stable, cheap to query, and lets the location-view ecosystem-unit roll up by name.
// This table provides centroids so gems (which have lat/lng) can auto-backfill,
// and powers the provider listing form's neighborhood picker per selected city.
/**
 * TRACK A STEP A2 — THE LAUNCH-CITY TRAVEL-TIME MATRIX (migration 331; ledger
 * `2026-09-29-a2-travel-time-matrix`; product map §M3/§M4). Declared here, index for index, because
 * an object `shared/schema.ts` does not declare is dropped by the deploy push and never recreated
 * (the migration is already stamped). No writer since 9b-b; migration 392 deleted its Google cells (LG-2).
 */
export const travelTimeMatrixRefreshes = pgTable("travel_time_matrix_refreshes", {
  id: varchar("id").primaryKey(),
  marketSlug: varchar("market_slug", { length: 40 }).notNull(),
  modes: text("modes").array().notNull(),
  centroidHash: varchar("centroid_hash", { length: 64 }).notNull(),
  centroidCount: integer("centroid_count").notNull(),
  // App-enforced: running | complete | failed | skipped. No CHECK (publish-trap posture).
  status: varchar("status", { length: 20 }).notNull(),
  elementsRequested: integer("elements_requested").notNull(),
  elementsReturned: integer("elements_returned"),
  // The unit prices the run was costed at, read from config at run time — never re-derived later.
  essentialsPricePer1000: decimal("essentials_price_per_1000", { precision: 10, scale: 4 }).notNull(),
  proPricePer1000: decimal("pro_price_per_1000", { precision: 10, scale: 4 }).notNull(),
  estimatedListCostUsd: decimal("estimated_list_cost_usd", { precision: 10, scale: 2 }).notNull(),
  error: text("error"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
}, (table) => ({
  marketStartedIdx: index("idx_travel_time_matrix_refreshes_market_started").on(table.marketSlug, table.startedAt),
}));

export const travelTimeMatrix = pgTable("travel_time_matrix", {
  id: varchar("id").primaryKey(),
  marketSlug: varchar("market_slug", { length: 40 }).notNull(),
  originSlug: varchar("origin_slug", { length: 100 }).notNull(),
  destSlug: varchar("dest_slug", { length: 100 }).notNull(),
  // App-enforced: walk | transit | drive (shared/travel-time.ts TRAVEL_MODES; drive only where matrixModesFor asks it). No CHECK.
  mode: varchar("mode", { length: 10 }).notNull(),
  // NULL = the Routes API returned no route for this pair and mode — never a guessed number (§13).
  durationSeconds: integer("duration_seconds"),
  distanceMeters: integer("distance_meters"),
  refreshId: varchar("refresh_id").references(() => travelTimeMatrixRefreshes.id, { onDelete: "set null" }),
  computedAt: timestamp("computed_at").notNull().defaultNow(),
}, (table) => ({
  pairModeUniq: uniqueIndex("travel_time_matrix_pair_mode_uniq").on(table.marketSlug, table.originSlug, table.destSlug, table.mode),
}));

export const cityNeighborhoods = pgTable("city_neighborhoods", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  name: varchar("name", { length: 100 }).notNull(),
  slug: varchar("slug", { length: 100 }).notNull(),

  // Centroid + radius for nearest-match backfill of items with lat/lng.
  centroidLat: decimal("centroid_lat", { precision: 10, scale: 7 }).notNull(),
  centroidLng: decimal("centroid_lng", { precision: 10, scale: 7 }).notNull(),
  radiusKm: decimal("radius_km", { precision: 5, scale: 2 }).default("1.50"),

  description: text("description"),
  isFeatured: boolean("is_featured").default(false),

  // Master Integration Brief — Phase 3 additions.
  // adjacentKeys: slugs of neighboring neighborhoods (proximity ranking signal
  // for the upsell engine). NULL = unknown / no graph yet (deferred per brief).
  // leadExpertTarget: per SEED_DATA §7 "featured-lead slot: 1". Admin can tune.
  adjacentKeys: text("adjacent_keys").array(),
  leadExpertTarget: integer("lead_expert_target").notNull().default(1),
  // Field-knowledge capture parameter (ruling 2026-08-29-evidence-is-the-test; companion §1 —
  // "set per neighborhood, default evening"; Phase 0 D8, migration 272). App-enforced vocabulary
  // = shared/neighborhood-claims.ts DAYPARTS; NULL = the default (evening). Admin-editable.
  defaultDaypart: varchar("default_daypart", { length: 20 }),

  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  authorLabel: varchar("author_label", { length: 120 }),
  authoredAt: timestamp("authored_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  uniqCitySlug: unique("city_neighborhoods_city_country_slug_uniq").on(table.city, table.country, table.slug),
}));

// A market's self-rendered geography layer (water/parks/roads polylines in lon/lat), DB-backed
// so the admin "Add market" flow is one action with no code commit per market (CLAUDE.md §20b,
// migration 186; decision-maker ratified Aug 9 2026). Written by the server-side Overpass
// extract (same length-ranked caps as scripts/generate-market-geography.ts); read DB-first with
// the committed KYOTO_GEOGRAPHY literal as server-side fallback. Absent row = the market
// honestly renders without a geography layer (§13 — never another city's shapes). ODbL: every
// render of this data carries "© OpenStreetMap contributors". Declared here per the
// publish-trap rule — an undeclared table would be dropped by the deploy push.
export const marketGeography = pgTable("market_geography", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  market: varchar("market", { length: 100 }).notNull().unique(), // slug, matches getMarketGeography contains-lookup
  displayName: varchar("display_name", { length: 100 }),
  country: varchar("country", { length: 100 }),
  bbox: jsonb("bbox").notNull(), // [west, south, east, north] lon/lat
  water: jsonb("water").notNull().default([]), // [[lon,lat],...][] polylines
  parks: jsonb("parks").notNull().default([]),
  roads: jsonb("roads").notNull().default([]),
  // Honesty metadata: {water:{kept,total},parks:{...},roads:{...}} — a capped extract must
  // never read as full OSM coverage (§13).
  wayCounts: jsonb("way_counts"),
  source: varchar("source", { length: 30 }).notNull().default("overpass"),
  extractedAt: timestamp("extracted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ─── Expert field knowledge — neighborhood claims (migration 272) ───────────────────────────
// Rulings 2026-08-29-neighborhood-claims / -evidence-is-the-test / -graded-unlocks,
// 2026-09-01-evidence-thresholds-config / -scorer-model / -access-claims-held; Phase 0 audit
// docs/audits/expert-field-knowledge-phase-0.md (D1–D8 ratified). Every table and index here is
// DECLARED (deploy-push durability rule); no DB CHECK anywhere (publish-trap posture) — every
// vocabulary is app-enforced from shared/neighborhood-claims.ts. Privileged columns (status,
// scorer_*, ratified_*, declined_*, consent_*, version) are written ONLY by
// server/services/neighborhood-claims.service.ts; the insert schemas below are PICK-based
// (allowlist, §19 / #PS18) so a new privileged column is unreachable until deliberately named.

// expertNeighborhoodClaims: ONE row per (expert, neighborhood). Resubmission edits the row in place
// and bumps `version`; the typed evidence rows carry `claim_version`, so a prior version's answers
// are versioned inventory, never deleted. `draft_capture` is the save-and-finish-later buffer —
// typed rows are materialized at SUBMIT from it, and admin reviews the typed rows, never the buffer.
export const expertNeighborhoodClaims = pgTable("expert_neighborhood_claims", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  neighborhoodId: varchar("neighborhood_id").notNull().references(() => cityNeighborhoods.id, { onDelete: "cascade" }),
  // draft | submitted | scored | verified | declined (CLAIM_STATUSES). Expert-facing = claimed|verified.
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  daypart: varchar("daypart", { length: 20 }).notNull().default("evening"),
  version: integer("version").notNull().default(1),
  draftCapture: jsonb("draft_capture"),
  consentAt: timestamp("consent_at"),
  consentVersion: varchar("consent_version", { length: 40 }),
  // §4 scorer contract, ADMIN-ONLY. scorer_failed: malformed scorer output leaves the claim
  // `submitted` with this flag raised, never silently zeroed (ruling 2026-09-01-scorer-model).
  scorerJson: jsonb("scorer_json"),
  scorerFailed: boolean("scorer_failed").notNull().default(false),
  scorerFailedReason: varchar("scorer_failed_reason", { length: 60 }),
  submittedAt: timestamp("submitted_at"),
  scoredAt: timestamp("scored_at"),
  ratifiedAt: timestamp("ratified_at"),
  ratifiedBy: varchar("ratified_by", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  declinedAt: timestamp("declined_at"),
  // The weakest dimension the admin picked (EVIDENCE_DIMENSIONS) — the §5 message is derived from
  // it; the number is never written into a message.
  declinedDimension: varchar("declined_dimension", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("expert_neighborhood_claims_expert_neighborhood_uniq").on(table.expertId, table.neighborhoodId),
  index("idx_expert_neighborhood_claims_status").on(table.status),
]);
export type ExpertNeighborhoodClaim = typeof expertNeighborhoodClaims.$inferSelect;
/** Client-reachable create body: the neighborhood only. Everything else is server-derived. */
export const insertExpertNeighborhoodClaimSchema = createInsertSchema(expertNeighborhoodClaims).pick({
  neighborhoodId: true,
});

// neighborhoodClaimTransitions: the claim's diary — mirrors item_transition_log (trip-scoped, so
// it cannot host these). APPEND-ONLY, written in the SAME transaction as every status flip by
// server/services/neighborhood-claim-transitions.service.ts (the one writer module).
export const neighborhoodClaimTransitions = pgTable("neighborhood_claim_transitions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  claimId: varchar("claim_id").notNull().references(() => expertNeighborhoodClaims.id, { onDelete: "cascade" }),
  claimVersion: integer("claim_version").notNull(),
  fromStatus: varchar("from_status", { length: 20 }),
  toStatus: varchar("to_status", { length: 20 }).notNull(),
  actorType: varchar("actor_type", { length: 20 }).notNull(), // expert | ops | scorer | admin | seed
  actorId: varchar("actor_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("nct_claim_created_idx").on(table.claimId, table.createdAt),
]);
export type NeighborhoodClaimTransition = typeof neighborhoodClaimTransitions.$inferSelect;

// miniSlipTemplates: the P2 composed {daypart} — MIRRORS the itinerary-item shape (name,
// duration_min, transition {mode, minutes} = travelFromPrevious's {mode, duration}) without a
// trip_id, so a later "drop this evening onto a slip" copies fields 1:1. First table of the
// template-fragment store (Phase 2 consumer).
export const miniSlipTemplates = pgTable("mini_slip_templates", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  claimId: varchar("claim_id").notNull().references(() => expertNeighborhoodClaims.id, { onDelete: "cascade" }),
  claimVersion: integer("claim_version").notNull(),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  neighborhoodId: varchar("neighborhood_id").notNull().references(() => cityNeighborhoods.id, { onDelete: "cascade" }),
  daypart: varchar("daypart", { length: 20 }).notNull(),
  // [{position, name, normalizedName, durationMin, transition:{mode,minutes}|null}] × 3
  items: jsonb("items").notNull(),
  orderReason: text("order_reason").notNull(),
  // [{kind: last_entry|reservation_window|closure_day|last_train, detail}] ≥ 1
  hardConstraints: jsonb("hard_constraints").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("mini_slip_templates_claim_version_uniq").on(table.claimId, table.claimVersion),
]);
export type MiniSlipTemplate = typeof miniSlipTemplates.$inferSelect;

// claimContingencies: the P3 answer — mirrors the items' backup-plan model (backupPlanId /
// weatherConditions.triggers) as one alternate keyed to the P2 template row.
export const claimContingencies = pgTable("claim_contingencies", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  miniSlipTemplateId: varchar("mini_slip_template_id").notNull().references(() => miniSlipTemplates.id, { onDelete: "cascade" }),
  claimId: varchar("claim_id").notNull().references(() => expertNeighborhoodClaims.id, { onDelete: "cascade" }),
  claimVersion: integer("claim_version").notNull(),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  trigger: varchar("trigger", { length: 20 }).notNull(), // rain | closed | child | late_start
  replacesPosition: integer("replaces_position"), // NULL = the whole outing changes
  alternate: jsonb("alternate").notNull(), // one P2-item-shaped object
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});
export type ClaimContingency = typeof claimContingencies.$inferSelect;

// accessClaims: the P4 answer — HELD (ruling 2026-09-01-access-claims-held): stored, never scored,
// never surfaced publicly, never counted toward an unlock until scout-check (Phase 4) or an
// explicit ops-verification lane exists. verification_status is 'held' until then.
export const accessClaims = pgTable("access_claims", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  claimId: varchar("claim_id").notNull().references(() => expertNeighborhoodClaims.id, { onDelete: "cascade" }),
  claimVersion: integer("claim_version").notNull(),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  venue: varchar("venue", { length: 255 }).notNull(),
  normalizedName: varchar("normalized_name", { length: 255 }),
  accessType: varchar("access_type", { length: 20 }).notNull(), // reservation | timing | introduction | entry
  relationshipBasis: text("relationship_basis"),
  verificationStatus: varchar("verification_status", { length: 20 }).notNull().default("held"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type AccessClaim = typeof accessClaims.$inferSelect;

// evidenceThresholds: the ONLY place a pass threshold lives (ruling
// 2026-09-01-evidence-thresholds-config; same invariant class as fee_bands, STRICTER: no code
// fallback — a missing row blocks the scorer AND Ratify with `thresholds_missing`). Keys =
// shared/neighborhood-claims.ts EVIDENCE_THRESHOLD_KEYS; seeded by migration 272 with the companion
// §3 values (ON CONFLICT DO NOTHING). Admin-editable via PATCH /api/admin/evidence-thresholds/:key
// (allowlist body: `value` only). No createInsertSchema — nothing client-reachable creates rows.
export const evidenceThresholds = pgTable("evidence_thresholds", {
  thresholdKey: varchar("threshold_key", { length: 60 }).primaryKey(),
  value: integer("value").notNull(),
  description: text("description"),
  updatedBy: varchar("updated_by", { length: 255 }),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type EvidenceThreshold = typeof evidenceThresholds.$inferSelect;

// ─── Phase 3 join + target tables ───────────────────────────────────────────
// expertNeighborhoods: expert ↔ neighborhood. Soft-exclusive "lead" enforced
// at DB level by a partial unique index (one is_lead=true per neighborhood).
//
// ONE WRITER (ruling 2026-08-29-neighborhood-claims; Phase 0 D1 ratified): rows are INSERTED only
// by claim ratification (neighborhood-claims.service.ts ratifyClaim), which sets the transaction-
// local `traveloure.expert_neighborhoods_writer = 'ratify'` that the migration-272 BEFORE INSERT
// trigger requires — any other INSERT raises. The former writers (the approval hook's free-text
// name match, the admin lead route's raw upsert, the demo seed's direct insert, and the exported
// insert schema) are retired. Legacy rows (claim_id IS NULL) are kept, never deleted; Phase 3
// gates the verification-dependent readers on verified_at IS NOT NULL, one commit each.
// `is_lead` stays an admin curation flag TOGGLED on an existing row (UPDATE only).
export const expertNeighborhoods = pgTable("expert_neighborhoods", {
  id: uuid("id").primaryKey().defaultRandom(),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  neighborhoodId: varchar("neighborhood_id").notNull().references(() => cityNeighborhoods.id, { onDelete: "cascade" }),
  isLead: boolean("is_lead").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  // Migration 272 — the ratified join. NULL claim_id / verified_at = a legacy (pre-ruling) row.
  claimId: varchar("claim_id").references(() => expertNeighborhoodClaims.id, { onDelete: "set null" }),
  verifiedAt: timestamp("verified_at"),
  ratifiedBy: varchar("ratified_by", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  uniqExpertNeighborhood: unique("expert_neighborhoods_expert_neighborhood_uniq").on(table.expertId, table.neighborhoodId),
  // Migration 041. Deploy-push rule (full rationale in the `bookings` block) — created only in
  // migration SQL, so every publish dropped it. The partial WHERE is what makes this express
  // "at most ONE lead expert per neighborhood" rather than "one row per neighborhood": without
  // it the index would forbid a second non-lead expert, which is the opposite of the intent.
  oneLeadPerNeighborhood: uniqueIndex("idx_expert_neighborhoods_one_lead_per")
    .on(table.neighborhoodId)
    .where(sql`is_lead = true`),
}));
export type ExpertNeighborhood = typeof expertNeighborhoods.$inferSelect;
// NOTE: there is deliberately NO insert schema for expert_neighborhoods (Phase 0 D1) — the table
// has one writer and it is not a request body.

// providerNeighborhoodCoverage: which providers serve which neighborhood × category.
// Powers the "category × neighborhood" upsell query (brief Phase 3 gate).
export const providerNeighborhoodCoverage = pgTable("provider_neighborhood_coverage", {
  id: uuid("id").primaryKey().defaultRandom(),
  providerId: varchar("provider_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  neighborhoodId: varchar("neighborhood_id").notNull().references(() => cityNeighborhoods.id, { onDelete: "cascade" }),
  // Soft FK into service_categories.category_key (the brief's join key).
  categoryKey: varchar("category_key", { length: 100 }).notNull(),
  isPrimary: boolean("is_primary").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  uniqProviderNeighborhoodCategory: unique("provider_neighborhood_coverage_uniq").on(table.providerId, table.neighborhoodId, table.categoryKey),
}));
export type ProviderNeighborhoodCoverage = typeof providerNeighborhoodCoverage.$inferSelect;
export const insertProviderNeighborhoodCoverageSchema = createInsertSchema(providerNeighborhoodCoverage).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertProviderNeighborhoodCoverage = z.infer<typeof insertProviderNeighborhoodCoverageSchema>;

// neighborhoodCoverageTarget: per (neighborhood, category) target count.
// Lead-expert target lives on cityNeighborhoods.leadExpertTarget — not here.
export const neighborhoodCoverageTarget = pgTable("neighborhood_coverage_target", {
  neighborhoodId: varchar("neighborhood_id").notNull().references(() => cityNeighborhoods.id, { onDelete: "cascade" }),
  categoryKey: varchar("category_key", { length: 100 }).notNull(),
  targetCount: integer("target_count").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  pk: primaryKey({ name: "neighborhood_coverage_target_pk", columns: [table.neighborhoodId, table.categoryKey] }),
}));
export type NeighborhoodCoverageTargetRow = typeof neighborhoodCoverageTarget.$inferSelect;
export const insertNeighborhoodCoverageTargetSchema = createInsertSchema(neighborhoodCoverageTarget).omit({ createdAt: true, updatedAt: true });
export type InsertNeighborhoodCoverageTargetRow = z.infer<typeof insertNeighborhoodCoverageTargetSchema>;

// Live Activity Feed - Real-time traveler activity
export const travelPulseLiveActivity = pgTable("travel_pulse_live_activity", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // Location
  city: varchar("city", { length: 100 }).notNull(),
  placeName: varchar("place_name", { length: 200 }),
  
  // Activity details
  activityType: varchar("activity_type", { length: 50 }).notNull(), // check_in, discovery, review, photo, booking
  activityText: text("activity_text").notNull(), // e.g., "discovered a hidden gem"
  activityEmoji: varchar("activity_emoji", { length: 10 }),
  
  // User (anonymized)
  userName: varchar("user_name", { length: 50 }), // First name only or pseudonym
  userAvatar: text("user_avatar"),
  
  // Engagement
  likesCount: integer("likes_count").default(0),
  
  // Timestamps
  occurredAt: timestamp("occurred_at").defaultNow(),
  expiresAt: timestamp("expires_at"), // Activity feed items expire
});

// User Discovery Scores - Gamification
export const travelPulseDiscoveryScores = pgTable("travel_pulse_discovery_scores", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 255 }).notNull(),
  
  // Scores
  totalDiscoveryScore: integer("total_discovery_score").default(0),
  hiddenGemsFound: integer("hidden_gems_found").default(0),
  emergingSpotsVisited: integer("emerging_spots_visited").default(0),
  tipsContributed: integer("tips_contributed").default(0),
  
  // Badges
  badges: jsonb("badges").default([]), // Array of badge objects
  
  // Rank
  rank: varchar("rank", { length: 50 }).default("Explorer"), // Explorer, Pathfinder, Pioneer, Legend
  
  // Timestamps
  lastActivityAt: timestamp("last_activity_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

// City Alerts - Safety, weather, events
export const travelPulseCityAlerts = pgTable("travel_pulse_city_alerts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  city: varchar("city", { length: 100 }).notNull(),
  alertType: varchar("alert_type", { length: 50 }).notNull(), // safety, weather, event, price, crowd
  severity: varchar("severity", { length: 20 }).default("info"), // info, warning, critical
  
  title: varchar("title", { length: 200 }).notNull(),
  message: text("message").notNull(),
  emoji: varchar("emoji", { length: 10 }),
  
  actionUrl: text("action_url"),
  actionText: varchar("action_text", { length: 50 }),
  
  isActive: boolean("is_active").default(true),
  startsAt: timestamp("starts_at"),
  endsAt: timestamp("ends_at"),
  
  createdAt: timestamp("created_at").defaultNow(),
});

// What's Happening Now - Live events in cities
export const travelPulseHappeningNow = pgTable("travel_pulse_happening_now", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  city: varchar("city", { length: 100 }).notNull(),
  eventType: varchar("event_type", { length: 50 }).notNull(), // popup, festival, market, performance, special
  
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  venue: varchar("venue", { length: 200 }),
  address: text("address"),
  
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at"),
  
  crowdLevel: varchar("crowd_level", { length: 20 }),
  entryFee: varchar("entry_fee", { length: 50 }),
  
  imageUrl: text("image_url"),
  sourceUrl: text("source_url"),
  
  isLive: boolean("is_live").default(false),
  detectedAt: timestamp("detected_at").defaultNow(),
  // Migration 400. Nullable, no DEFAULT, no CHECK, no index. NULL = on the feed.
  // A timestamp hides the row. The Sakura Light-Up title is hidden, not deleted.
  hiddenAt: timestamp("hidden_at"),
});

// Extended TravelPulse schemas and types
// City Media Cache - Aggregated photos and videos from multiple sources
export const cityMediaCache = pgTable("city_media_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // City reference
  cityId: varchar("city_id").references(() => travelPulseCities.id, { onDelete: "cascade" }),
  cityName: varchar("city_name", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  
  // Media source
  source: varchar("source", { length: 20 }).notNull(), // unsplash, pexels, google_places
  mediaType: varchar("media_type", { length: 20 }).notNull(), // photo, video
  
  // Media details
  url: text("url").notNull(),
  thumbnailUrl: text("thumbnail_url"),
  previewUrl: text("preview_url"), // For videos
  
  // Dimensions
  width: integer("width"),
  height: integer("height"),
  duration: integer("duration"), // For videos, in seconds
  
  // Context - what this media represents
  context: varchar("context", { length: 50 }), // hero, attraction, seasonal, general, hidden_gem
  contextQuery: text("context_query"), // Search query used to find this
  attractionName: varchar("attraction_name", { length: 200 }), // If linked to specific attraction
  
  // Attribution (required by APIs)
  photographerName: varchar("photographer_name", { length: 200 }),
  photographerUrl: text("photographer_url"),
  sourceName: varchar("source_name", { length: 100 }), // e.g., "Unsplash", "Pexels"
  sourceUrl: text("source_url"), // Link back to original
  license: varchar("license", { length: 50 }),
  downloadLocationUrl: text("download_location_url"), // For Unsplash API compliance - must trigger when photo is used
  
  // Google Places specific
  googlePlaceId: varchar("google_place_id", { length: 200 }),
  htmlAttributions: text("html_attributions").array(), // Required by Google - must display exactly as provided
  
  // Quality and ranking
  qualityScore: integer("quality_score").default(50), // 0-100 for sorting
  isPrimary: boolean("is_primary").default(false), // Is this the main image for this context
  
  // Cache management
  fetchedAt: timestamp("fetched_at").defaultNow(),
  expiresAt: timestamp("expires_at"), // When to refresh
  isActive: boolean("is_active").default(true),
});

export const insertTravelPulseCitySchema = createInsertSchema(travelPulseCities).omit({ id: true, lastUpdated: true, createdAt: true });
export const insertTravelPulseHiddenGemSchema = createInsertSchema(travelPulseHiddenGems).omit({ id: true, detectedAt: true, lastUpdated: true, sourceClass: true, reuseClass: true, authorLabel: true, verifiedBy: true, verifiedAt: true, expiresAt: true, hiddenAt: true, hours: true, admission: true, sourceUrl: true, imageCredit: true, factCheckedOn: true, descriptionHiddenAt: true });
export const insertTravelPulseLiveActivitySchema = createInsertSchema(travelPulseLiveActivity).omit({ id: true, occurredAt: true });
export const insertTravelPulseDiscoveryScoreSchema = createInsertSchema(travelPulseDiscoveryScores).omit({ id: true, lastActivityAt: true, createdAt: true });
export const insertTravelPulseCityAlertSchema = createInsertSchema(travelPulseCityAlerts).omit({ id: true, createdAt: true });
export const insertTravelPulseHappeningNowSchema = createInsertSchema(travelPulseHappeningNow).omit({ id: true, detectedAt: true, hiddenAt: true });
export const insertCityMediaCacheSchema = createInsertSchema(cityMediaCache).omit({ id: true, fetchedAt: true });

export type TravelPulseCity = typeof travelPulseCities.$inferSelect;
export type InsertTravelPulseCity = z.infer<typeof insertTravelPulseCitySchema>;
export type TravelPulseHiddenGem = typeof travelPulseHiddenGems.$inferSelect;
export type InsertTravelPulseHiddenGem = z.infer<typeof insertTravelPulseHiddenGemSchema>;
export type TravelPulseLiveActivity = typeof travelPulseLiveActivity.$inferSelect;
export type InsertTravelPulseLiveActivity = z.infer<typeof insertTravelPulseLiveActivitySchema>;
export type TravelPulseDiscoveryScore = typeof travelPulseDiscoveryScores.$inferSelect;
export type InsertTravelPulseDiscoveryScore = z.infer<typeof insertTravelPulseDiscoveryScoreSchema>;
export type TravelPulseCityAlert = typeof travelPulseCityAlerts.$inferSelect;
export type InsertTravelPulseCityAlert = z.infer<typeof insertTravelPulseCityAlertSchema>;
export type TravelPulseHappeningNow = typeof travelPulseHappeningNow.$inferSelect;
export type InsertTravelPulseHappeningNow = z.infer<typeof insertTravelPulseHappeningNowSchema>;
export type CityMediaCache = typeof cityMediaCache.$inferSelect;
export type InsertCityMediaCache = z.infer<typeof insertCityMediaCacheSchema>;

// === Experience Template Tabs & Filters System ===

export const experienceTemplateTabs = pgTable("experience_template_tabs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  experienceTypeId: varchar("experience_type_id").notNull().references(() => experienceTypes.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(), // "Destinations", "Accommodations"
  slug: varchar("slug", { length: 50 }).notNull(), // "destinations", "accommodations"
  description: text("description"), // Logistics role description
  icon: varchar("icon", { length: 50 }), // Lucide icon name
  sortOrder: integer("sort_order").default(0),
  isActive: boolean("is_active").default(true),
  tabType: varchar("tab_type", { length: 50 }).default("venue-search"), // "flights"|"hotels"|"venue-search"|"activity-search"|"transport"
  controlConfig: jsonb("control_config"), // filter control descriptors for flight/hotel tabs
  createdAt: timestamp("created_at").defaultNow(),
});

export const experienceTemplateFilters = pgTable("experience_template_filters", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tabId: varchar("tab_id").notNull().references(() => experienceTemplateTabs.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(), // "Distance from Origin", "Vibe"
  slug: varchar("slug", { length: 50 }).notNull(), // "distance", "vibe"
  description: text("description"),
  filterType: varchar("filter_type", { length: 30 }).default("multi_select"), // single_select, multi_select, range, toggle
  icon: varchar("icon", { length: 50 }),
  sortOrder: integer("sort_order").default(0),
  isRequired: boolean("is_required").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const experienceTemplateFilterOptions = pgTable("experience_template_filter_options", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  filterId: varchar("filter_id").notNull().references(() => experienceTemplateFilters.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 100 }).notNull(), // "Drivable", "Short Flight 0-3hrs"
  value: varchar("value", { length: 100 }).notNull(), // "drivable", "short_flight"
  description: text("description"),
  icon: varchar("icon", { length: 50 }),
  minValue: decimal("min_value", { precision: 10, scale: 2 }), // For range filters
  maxValue: decimal("max_value", { precision: 10, scale: 2 }), // For range filters
  sortOrder: integer("sort_order").default(0),
  isDefault: boolean("is_default").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// Universal filters that apply to all tabs within an experience type
export const experienceUniversalFilters = pgTable("experience_universal_filters", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  experienceTypeId: varchar("experience_type_id").notNull().references(() => experienceTypes.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  slug: varchar("slug", { length: 50 }).notNull(),
  description: text("description"),
  filterType: varchar("filter_type", { length: 30 }).default("multi_select"),
  icon: varchar("icon", { length: 50 }),
  sortOrder: integer("sort_order").default(0),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const experienceUniversalFilterOptions = pgTable("experience_universal_filter_options", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  filterId: varchar("filter_id").notNull().references(() => experienceUniversalFilters.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 100 }).notNull(),
  value: varchar("value", { length: 100 }).notNull(),
  description: text("description"),
  icon: varchar("icon", { length: 50 }),
  minValue: decimal("min_value", { precision: 10, scale: 2 }),
  maxValue: decimal("max_value", { precision: 10, scale: 2 }),
  sortOrder: integer("sort_order").default(0),
  isDefault: boolean("is_default").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertExperienceTemplateTabSchema = createInsertSchema(experienceTemplateTabs).omit({ id: true, createdAt: true });
export const insertExperienceTemplateFilterSchema = createInsertSchema(experienceTemplateFilters).omit({ id: true, createdAt: true });
export const insertExperienceTemplateFilterOptionSchema = createInsertSchema(experienceTemplateFilterOptions).omit({ id: true, createdAt: true });
export const insertExperienceUniversalFilterSchema = createInsertSchema(experienceUniversalFilters).omit({ id: true, createdAt: true });
export const insertExperienceUniversalFilterOptionSchema = createInsertSchema(experienceUniversalFilterOptions).omit({ id: true, createdAt: true });

export type ExperienceTemplateTab = typeof experienceTemplateTabs.$inferSelect;
export type InsertExperienceTemplateTab = z.infer<typeof insertExperienceTemplateTabSchema>;
export type ExperienceTemplateFilter = typeof experienceTemplateFilters.$inferSelect;
export type InsertExperienceTemplateFilter = z.infer<typeof insertExperienceTemplateFilterSchema>;
export type ExperienceTemplateFilterOption = typeof experienceTemplateFilterOptions.$inferSelect;
export type InsertExperienceTemplateFilterOption = z.infer<typeof insertExperienceTemplateFilterOptionSchema>;
export type ExperienceUniversalFilter = typeof experienceUniversalFilters.$inferSelect;
export type InsertExperienceUniversalFilter = z.infer<typeof insertExperienceUniversalFilterSchema>;
export type ExperienceUniversalFilterOption = typeof experienceUniversalFilterOptions.$inferSelect;
export type InsertExperienceUniversalFilterOption = z.infer<typeof insertExperienceUniversalFilterOptionSchema>;

// === Logistics Intelligence Layer ===

// Enums for logistics
// ── TRIP-PARTICIPANT ROLE VOCABULARY (ledger `2026-09-04-cost-split-phase-one`) ────────────────
// `trip_participants.role` is free-text `varchar(50)` with NO DB CHECK, and until this ruling its
// vocabulary lived ONLY in a trailing comment on the column — which is why the client and the
// server had no shared name for any of it and every surface re-typed the string. This const is
// that one name: both sides read it, neither re-spells it.
//
// `payer` is the value cost-split phase one adds: a `trip_participants` row whose `user_id` is the
// session user and whose `role` is exactly `payer` may settle a deposit-paid booking's OUTSTANDING
// BALANCE on that participant's trip (`server/services/balance-payer.service.ts`, the ONE
// authorization helper). It grants nothing else — not ownership of the booking, not a refund
// destination, not a read of anyone's PII.
//
// APP-ENFORCED, DB-PERMISSIVE, and deliberately NOT wired into a zod refinement on the insert
// schema: the column already holds free-text values written before this const existed, and
// constraining it here would reject rows the platform wrote itself (and, on a publish, is exactly
// the drizzle-push CHECK trap the Coordination Prevention rules warn about). The role is assigned
// by the TRIP OWNER through the existing owner-gated `PATCH /api/participants/:id` allowlist,
// which already `.pick()`s `role`.
export const tripParticipantRoleEnum = ["organizer", "co-organizer", "guest", "vendor_contact", "payer"] as const;
export type TripParticipantRole = (typeof tripParticipantRoleEnum)[number];
/**
 * The ONE spelling of the balance-paying collaborator role. Server authorization and any client
 * affordance read THIS — a second copy of the literal is the derivation-drift class §18 rule 1
 * names, on a string that decides who may move money.
 */
export const TRIP_PARTICIPANT_ROLE_PAYER: TripParticipantRole = "payer";

export const participantStatusEnum = ["invited", "pending", "confirmed", "declined", "maybe", "cancelled"] as const;
export const paymentStatusEnum = ["unpaid", "partial", "paid", "refunded", "overdue"] as const;
export const contractStatusEnum = ["draft", "sent", "negotiating", "signed", "active", "completed", "cancelled", "disputed"] as const;
export const transactionTypeEnum = ["deposit", "payment", "refund", "split_contribution", "expense", "fee", "tip"] as const;
export const itineraryItemTypeEnum = ["activity", "meal", "transport", "accommodation", "free_time", "meeting", "checkpoint"] as const;
export const itineraryItemStatusEnum = ["planned", "booked", "confirmed", "in_progress", "completed", "cancelled", "skipped"] as const;
export const alertSeverityEnum = ["info", "low", "medium", "high", "critical"] as const;

// Trip Participants - RSVP tracking and group coordination
export const tripParticipants = pgTable("trip_participants", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }), // null for non-registered guests
  
  // Basic info
  name: varchar("name", { length: 200 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  role: varchar("role", { length: 50 }).default("guest"), // organizer, co-organizer, guest, vendor_contact
  
  // RSVP tracking
  status: varchar("status", { length: 20 }).default("invited"), // participantStatusEnum
  invitedAt: timestamp("invited_at").defaultNow(),
  respondedAt: timestamp("responded_at"),
  rsvpNotes: text("rsvp_notes"),
  
  // Dietary and accessibility
  dietaryRestrictions: jsonb("dietary_restrictions").default([]), // ["vegetarian", "gluten-free", "nut-allergy"]
  accessibilityNeeds: jsonb("accessibility_needs").default([]), // ["wheelchair", "hearing-impaired"]
  specialRequests: text("special_requests"),
  
  // Payment tracking
  paymentStatus: varchar("payment_status", { length: 20 }).default("unpaid"), // paymentStatusEnum
  amountOwed: decimal("amount_owed", { precision: 10, scale: 2 }).default("0"),
  amountPaid: decimal("amount_paid", { precision: 10, scale: 2 }).default("0"),
  paymentMethod: varchar("payment_method", { length: 50 }), // venmo, paypal, bank_transfer, cash, card
  paymentNotes: text("payment_notes"),
  
  // Emergency contact for this participant
  emergencyContactName: varchar("emergency_contact_name", { length: 200 }),
  emergencyContactPhone: varchar("emergency_contact_phone", { length: 50 }),
  emergencyContactRelation: varchar("emergency_contact_relation", { length: 50 }),
  
  // Logistics - group coordination
  arrivalDatetime: timestamp("arrival_datetime"), // when this participant arrives
  departureDatetime: timestamp("departure_datetime"), // when this participant departs
  mobilityLevel: varchar("mobility_level", { length: 20 }).default("high"), // high, medium, low
  // Ledger `2026-09-04-retire-dead-plan-columns` proposed retiring these two as never set or read.
  // KEPT: they have a LIVE WRITER — `tripParticipantPatchSchema` (server/routes/content.routes.ts)
  // `.pick()`s both into the allowlisted body of the owner-gated `PATCH /api/participants/:id`,
  // which passes them straight to `coordinationService.updateParticipant`. The ruling's own
  // precondition ("verify zero readers/writers; if any exists, do not drop") therefore refuses
  // them. Retiring them is a separate lane that must retire the writer first.
  mandatoryEventIds: jsonb("mandatory_event_ids").default([]), // itinerary item IDs they MUST attend
  optionalEventIds: jsonb("optional_event_ids").default([]), // itinerary item IDs they CAN attend

  // Metadata
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Vendor Contracts - Contract tracking and payment schedules
export const vendorContracts = pgTable("vendor_contracts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  vendorId: varchar("vendor_id").references(() => vendors.id, { onDelete: "set null" }), // Link to existing vendor if applicable
  
  // Vendor info (stored in case vendor record changes/deleted)
  vendorName: varchar("vendor_name", { length: 255 }).notNull(),
  vendorCategory: varchar("vendor_category", { length: 100 }), // venue, catering, photography, entertainment, etc.
  vendorEmail: varchar("vendor_email", { length: 255 }),
  vendorPhone: varchar("vendor_phone", { length: 50 }),
  vendorAddress: text("vendor_address"),
  
  // Contract details
  contractStatus: varchar("contract_status", { length: 20 }).default("draft"), // contractStatusEnum
  contractNumber: varchar("contract_number", { length: 100 }),
  serviceDescription: text("service_description"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  
  // Financial
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).default("USD"),
  paidAmount: decimal("paid_amount", { precision: 10, scale: 2 }).default("0"),
  remainingBalance: decimal("remaining_balance", { precision: 10, scale: 2 }),
  
  // Payment schedule (array of payment milestones)
  paymentSchedule: jsonb("payment_schedule").default([]), // [{name, amount, dueDate, status, paidDate}]
  
  // Documents
  contractDocumentUrl: text("contract_document_url"),
  signedDocumentUrl: text("signed_document_url"),
  attachments: jsonb("attachments").default([]), // [{name, url, type}]
  
  // Terms
  cancellationPolicy: text("cancellation_policy"),
  specialTerms: text("special_terms"),
  notes: text("notes"),
  
  // Communication log
  communicationLog: jsonb("communication_log").default([]), // [{date, type, subject, summary, attachments}]
  lastContactDate: timestamp("last_contact_date"),
  nextFollowUpDate: timestamp("next_follow_up_date"),
  
  // Assignment to participant (if vendor is assigned to specific person)
  assignedToParticipantId: varchar("assigned_to_participant_id").references(() => tripParticipants.id, { onDelete: "set null" }),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Trip Transactions - Budget tracking and payment splitting
export const tripTransactions = pgTable("trip_transactions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  
  // Transaction type and status
  transactionType: varchar("transaction_type", { length: 30 }).notNull(), // transactionTypeEnum
  status: varchar("status", { length: 20 }).default("unpaid"), // paymentStatusEnum
  
  // Who paid / who owes
  paidByParticipantId: varchar("paid_by_participant_id").references(() => tripParticipants.id, { onDelete: "set null" }),
  paidToVendorContractId: varchar("paid_to_vendor_contract_id").references(() => vendorContracts.id, { onDelete: "set null" }),
  
  // For split payments - who this split is assigned to
  assignedToParticipantId: varchar("assigned_to_participant_id").references(() => tripParticipants.id, { onDelete: "set null" }),
  
  // Amount details
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).default("USD"),
  originalAmount: decimal("original_amount", { precision: 10, scale: 2 }), // If currency conversion applied
  originalCurrency: varchar("original_currency", { length: 3 }),
  exchangeRate: decimal("exchange_rate", { precision: 10, scale: 6 }),
  
  // Category for budgeting
  category: varchar("category", { length: 50 }), // accommodation, food, transport, activities, tips, fees, other
  subcategory: varchar("subcategory", { length: 50 }),
  description: text("description"),
  
  // Payment details
  paymentMethod: varchar("payment_method", { length: 50 }), // card, cash, venmo, paypal, bank_transfer
  paymentReference: varchar("payment_reference", { length: 255 }), // transaction ID, check number, etc.
  receiptUrl: text("receipt_url"),
  
  // Dates
  transactionDate: timestamp("transaction_date").defaultNow(),
  dueDate: timestamp("due_date"),
  paidDate: timestamp("paid_date"),
  
  // Tip calculation (for service transactions)
  tipAmount: decimal("tip_amount", { precision: 10, scale: 2 }),
  tipPercentage: decimal("tip_percentage", { precision: 5, scale: 2 }),
  
  // Split details
  splitMethod: varchar("split_method", { length: 20 }), // equal, percentage, custom
  splitDetails: jsonb("split_details").default([]), // [{participantId, amount, percentage, paid}]
  
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Itinerary Items - Scheduling and optimization
export const itineraryItems = pgTable("itinerary_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  
  // Basic info
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  itemType: varchar("item_type", { length: 30 }).default("activity"), // itineraryItemTypeEnum
  status: varchar("status", { length: 20 }).default("planned"), // itineraryItemStatusEnum
  
  // Timing. NULL = no day chosen (the R3 Ideas column). Migration 456 drops NOT NULL.
  // No CHECK and no index on this column. Omitting it or sending null is valid on the insert schema.
  dayNumber: integer("day_number"),
  startTime: varchar("start_time", { length: 10 }), // "09:00"
  endTime: varchar("end_time", { length: 10 }), // "11:00"
  durationMinutes: integer("duration_minutes"),
  isFlexible: boolean("is_flexible").default(false), // Can timing be adjusted?
  
  // Location
  locationName: varchar("location_name", { length: 255 }),
  locationAddress: text("location_address"),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  // GC-1 (migration 387; ledger `2026-10-17-gc1-google-coords`): where latitude/longitude came from. NULL = Google;
  // new writes stamp 'places' or 'geocode_google' (shared/item-coord-source.ts). Server-written only (§19): the
  // insert schema omits it and storage strips it; the item rails admit only the Google values.
  coordSource: text("coord_source"),
  // Migration 484 (adaptive AI planner, board D5): where a stop the AI planner added came from. `source_kind` is
  // 'catalog' | 'indexed' | 'google' (`STOP_SOURCE_KIND_VALUES`, shared/stop-logistics.ts; app-enforced, no
  // CHECK); `source_label` is the words shown beside it (`stopSourceLabel`), e.g. "Found on Google". Additive nullable, no DEFAULT,
  // no backfill. NULL kind = not added by the planner (or added before the column), never read as a source.
  // SERVER-STAMPED ONLY: `insertItineraryItemSchema` omits both and storage strips both from every generic write.
  sourceKind: varchar("source_kind", { length: 20 }),
  sourceLabel: varchar("source_label", { length: 120 }),
  googlePlaceId: varchar("google_place_id", { length: 255 }),
  
  // Travel to this item
  travelFromPrevious: jsonb("travel_from_previous").default({}), // {mode, duration, distance, instructions}
  
  // Booking info
  vendorContractId: varchar("vendor_contract_id").references(() => vendorContracts.id, { onDelete: "set null" }),
  // Link to a bookable platform service (provider_services) when an expert drops one onto the
  // itinerary from the Workstation service catalog. Nullable — free-text/place items have none.
  // ON DELETE SET NULL so removing the underlying service doesn't cascade-delete the plan item.
  providerServiceId: varchar("provider_service_id").references(() => providerServices.id, { onDelete: "set null" }),
  // Item 2 Phase 1 (ledger 2026-08-23-item2-grounding, migration 255): the DMO grounding link — set
  // when the build-time resolver matches a free-text AI item to a recognized DMO extracted place
  // (informational: a real pin + official/ticketing link, NOT platform-bookable — that stays
  // providerServiceId's job). Soft ref (no FK — dmo_extracted_places are replace-by-position child
  // rows that a re-extract can renumber; a hard FK would cascade-null on every refresh). Nullable;
  // NULL = not grounded to a DMO place. The matched place's real coords are copied onto this item's
  // latitude/longitude so it pins with no client change — never a guessed/city-center pin (§13/§22).
  dmoExtractedPlaceId: varchar("dmo_extracted_place_id"),
  // Item 2 Phase 2 (ledger 2026-08-23-item2-affiliate, migration 256): the affiliate grounding link
  // — set when the build-time resolver matches a free-text AI item to a bookable affiliate product
  // (rung 02: catalog → affiliate → DMO). A real FK (affiliate_products.id is a stable persisted
  // row, unlike the replace-by-position DMO rows) with ON DELETE SET NULL so retiring a product
  // doesn't cascade-delete the plan item. Nullable; NULL = not grounded to an affiliate product.
  // The item's booking CTA is server-derived from this at plancard-assembly time (§16 vault token),
  // never client-settable (§19 — omitted from the insert schema).
  affiliateProductId: varchar("affiliate_product_id").references(() => affiliateProducts.id, { onDelete: "set null" }),
  bookingReference: varchar("booking_reference", { length: 255 }),
  bookingStatus: varchar("booking_status", { length: 20 }), // not_required, pending, confirmed, cancelled
  // The item↔booking key (migration 159; master brief §5 item 2). Stamped by the checkout confirm
  // path atomically with `routingStatus → 'purchased'`, and the key the refund/cancel reversal
  // edge (`purchased → in_planning`) resolves through. Nullable — an item has no booking until
  // bought. ON DELETE SET NULL so removing a booking never cascade-deletes the plan item.
  bookingId: varchar("booking_id").references(() => serviceBookings.id, { onDelete: "set null" }),
  confirmationNumber: varchar("confirmation_number", { length: 255 }),
  
  // Cost
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 2 }),
  actualCost: decimal("actual_cost", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 3 }).default("USD"),
  costPerPerson: boolean("cost_per_person").default(false),
  
  // Energy level for optimization
  energyLevel: varchar("energy_level", { length: 20 }), // low, medium, high, very_high
  isOutdoor: boolean("is_outdoor").default(false),
  weatherDependent: boolean("weather_dependent").default(false),
  
  // Weather backup (self-reference stored as plain varchar to avoid circular dependency)
  backupPlanId: varchar("backup_plan_id", { length: 255 }), // References another itinerary item
  isBackupPlan: boolean("is_backup_plan").default(false),
  weatherConditions: jsonb("weather_conditions").default({}), // {requiredConditions, triggers}
  
  // Participants (subset of trip participants for this item)
  participantIds: jsonb("participant_ids").default([]), // IDs of participants attending
  minParticipants: integer("min_participants"),
  maxParticipants: integer("max_participants"),

  // Logistics - energy and scheduling
  energyCost: integer("energy_cost").default(20), // 0-100 scale (complements energyLevel varchar)
  energyType: varchar("energy_type", { length: 20 }), // physical, mental, social, mixed
  attendanceRequirement: varchar("attendance_requirement", { length: 20 }).default("optional"), // all, subset, optional
  conflictsWith: jsonb("conflicts_with").default([]), // itinerary item IDs that can't overlap
  peakTimingPreference: varchar("peak_timing_preference", { length: 20 }), // morning, afternoon, evening, night, flexible

  // Calendar date when this item is planned — carries the "Add to {date}" intent
  scheduledDate: date("scheduled_date"),

  // ── BOOKING INPUTS (migration 275, ledger 2026-09-03-slip-convergence) ──────────────────
  // The slip is stationary (SLIP_EXPERIENCE_DISPATCH.md §0): every surface is a VIEW of this
  // table and the cart is its `ready_for_checkout` projection. These three columns are what
  // let a plan item CARRY the booking inputs the marketplace surfaces collect, so those
  // surfaces can post here instead of writing a NULL-keyed cart row the projection is blind
  // to. Declared here (not only in the migration) per the CLAUDE.md deploy-push rule — an
  // object `schema.ts` does not declare is dropped by the publish push and never recreated.
  //
  // The traveler's picked availability slot. Mirrors `cart_items.slotId` (migration 145) and
  // means the same thing: an INTENT marker, NOT a capacity hold. The atomic capacity CLAIM
  // still happens exactly once, at checkout, via `storage.bookSlot` (§15) — never at add
  // time. ON DELETE SET NULL: deleting a slot must never cascade-delete a plan item.
  slotId: varchar("slot_id").references(() => vendorAvailabilitySlots.id, { onDelete: "set null" }),
  // The stay's night range for a `pricingUnit === 'per_night'` service (§17 PROPERTY rung).
  // These do NOT move the money path: `getRoomNights()` (server/routes/payments.routes.ts)
  // still reads `contentMeta.checkIn`/`checkOut` off the CART row. They are the upstream
  // SOURCE the projection copies from, which replaces a client-supplied value with a
  // server-derived one (§14 tightening). Ledger 107/108 (S11) chose contentMeta as "the
  // smallest existing carrier" for a cart-direct add; this extends that choice one hop
  // upstream rather than reversing it — contentMeta remains the carrier. `date` (calendar,
  // not timestamp) matches the `YYYY-MM-DD` shape getRoomNights parses. NULL = not a stay
  // (or the range was never given) — the honest absent state (§13), never a default.
  checkIn: date("check_in"),
  checkOut: date("check_out"),

  // ── THE EVENT THIS ITEM BELONGS TO (migration 277, ledger 2026-09-03-item-event-link) ──────
  // A plan is ONE `trips` row; an event inside that plan is ONE `user_experiences` row, already
  // bound to the trip by the pre-existing nullable `user_experiences.tripId` (no uniqueness —
  // many events per trip) and already carrying eventDate / location / budget / guestCount /
  // experienceTypeId. Invites already hang off an event (`event_invites.experienceId`) and a
  // temporal anchor already can (`temporal_anchors.userExperienceId`); this is the link the other
  // direction, from the ITEM to the event. No new event table exists or is wanted.
  //
  // NULLABLE BY DESIGN, and NULL is not "unknown": every plan has ONE IMPLICIT unnamed event and
  // NULL *is* that event, so an item always resolves to an event and no backfill is owed (§13).
  // ON DELETE SET NULL is the ratified behaviour, not a default: deleting an event must never
  // cascade-delete the items planned under it — they fall back to the implicit event and stay on
  // the traveler's slip (same posture as `bookingId` / `providerServiceId` / `slotId` above).
  //
  // §19 ADMISSION: OMITTED from `insertItineraryItemSchema` and re-admitted only through the
  // pick-based `itineraryItemEventLinkSchema` below, with the trip↔event pairing VERIFIED
  // server-side on both live write rails (§14 — the client's pairing is never trusted).
  // Declared HERE, not only in the migration, per the deploy-push durability rule.
  userExperienceId: varchar("user_experience_id").references(() => userExperiences.id, { onDelete: "set null" }),

  // ── THE TRAVELER'S OWN VENUE, AND THE DISCOVER CONTENT AN ITEM CAME FROM ──────────────────
  // (migration 295, ruling 2026-09-15 punchlist D-16 (b)/(c); ledger
  // `2026-09-15-d16-plan-holds-venues-and-content`.)
  //
  // LD 39: this table is the ONE store of a plan's contents and the cart is its
  // `ready_for_checkout` PROJECTION. Two kinds of cart line had no plan representation at all,
  // and both for the same reason — the line's own SUBJECT had no column here, so the round trip
  // back through `syncItemProjection` could not reproduce the traveler's row and the
  // materializer had to REFUSE the line (ledger `2026-09-13-guest-cart-becomes-plan`).
  //
  // `customVenueId` mirrors the long-standing `cart_items.customVenueId`: the venue the traveler
  // typed in themselves. ON DELETE SET NULL is the ruling, not a default (the `userExperienceId`
  // / `bookingId` / `providerServiceId` / `slotId` posture above): deleting a venue must never
  // cascade-delete the plan item planned around it — the item keeps the traveler's own title and
  // simply names no venue.
  //
  // `contentType`/`contentId` mirror `cart_items.contentType` (varchar(20)) and
  // `cart_items.contentId` (text) — a Discover gem / hotel / activity / event / neighborhood.
  // SOFT reference, deliberately NO FK, for the same reason `gemId` and `dmoExtractedPlaceId`
  // carry none: the content they name lives across several tables and there is no single referent
  // to point at. The value set is APP-enforced with NO DB CHECK (the publish-trap posture).
  //
  // §13: NULL = NO LINK — not "unknown" and not "none". An item that names neither is the
  // ordinary plan item every plan is already full of, and a reader renders nothing for a NULL.
  // No backfill exists or is owed: nothing on disk was ever asked these questions. These three
  // name no bookable thing, so `shared/item-kind.ts` rule 4 reads such an item as `recommended`
  // — a reference, with no price the platform could charge.
  //
  // §19 ADMISSION: all three are OMITTED from `insertItineraryItemSchema` and NO pick-based
  // schema re-admits them — unlike `userExperienceId` above there is nothing for a client to say
  // here. They are stamped SERVER-SIDE from the cart row by the ONE projection module
  // (`server/services/cart-projection.service.ts`). Under a denylist schema a freshly added
  // column is client-settable BY DEFAULT, which is the standing class §19 names.
  // Declared HERE, not only in the migration, per the deploy-push durability rule.
  customVenueId: varchar("custom_venue_id").references(() => customVenues.id, { onDelete: "set null" }),
  contentType: varchar("content_type", { length: 20 }),
  contentId: text("content_id"),

  // ── HOW MANY UNITS OF THE LISTING THIS ITEM IS (migration 298, ruling 2026-09-15 punchlist
  // D-41 = yes; ledger `2026-09-15-d41-item-quantity`).
  //
  // D-14 (ledger `2026-09-15-d14-quantity-is-units`) settled what the number MEANS:
  // `cart_items.quantity` is UNITS OF THE LISTING — the multiplier `resolveItemBaseAmount` reads
  // — and `cart_items.party_size` is THE PARTY, which is never a multiplier. LD 39 makes this
  // table the ONE store of a plan's contents and the cart its `ready_for_checkout` PROJECTION,
  // but the plan had nowhere to hold a count: `minParticipants`/`maxParticipants` above are the
  // item's own capacity BOUNDS (from templates), not what was bought. So `syncItemProjection`
  // wrote `quantity: 1` unconditionally and `materializeCartLinesAsItems` had to REFUSE a
  // multi-unit cart line rather than silently reduce what the traveler is charged (D-16 (a)).
  //
  // §13 — NULL = ONE UNIT. That is the item model's own historical shape and the only reading
  // that leaves every existing row saying exactly what it already said: never 0, never "unknown",
  // never a guessed count. NO BACKFILL — writing `1` everywhere would turn "never asked" into
  // "the traveler answered one", and the two would be indistinguishable afterwards.
  //
  // IT IS A UNIT COUNT, NOT A PARTY COUNT. A plan item carrying a party size is a SEPARATE
  // decision nobody has made; do not conflate them here (§18 rule 1 on the number's meaning).
  //
  // §19 ADMISSION: OMITTED from `insertItineraryItemSchema`, re-admitted by NO pick, and stripped
  // in storage by `stripItineraryItemRoutingFields`. THERE IS ONE ADMISSION RULE FOR UNITS and it
  // is D-14's: a traveler sets them on the CART LINE, where `shared/cart-quantity.ts`
  // `archetypeAsks` validates the question against the listing's archetype, and the plan item
  // receives the count by PROJECTION. An item-side editor would be a second admission rail for
  // the same number, bypassing that rule. Written server-side by the ONE projection module
  // (`server/services/cart-projection.service.ts`) and by nothing else.
  quantity: integer("quantity"),

  // Notes and attachments
  notes: text("notes"),
  privateNotes: text("private_notes"), // Organizer-only notes
  // Durable per-item expert note (migration 152, Workstation audit C-1) — the traveler-facing
  // tip PlanCard renders per activity. Distinct from notes (traveler's own) and privateNotes
  // (organizer-only): this is the EXPERT's voice on the item. Nullable; NULL = no note.
  expertNote: text("expert_note"),
  // Content logistics envelope (migration 166, QA_PUNCH_LIST item 20) — what the ADDING SOURCE
  // knew about transport at add-time, carried onto the plan item so it survives independent of
  // the source row (a partner-feed or DMO item has nothing else to carry it in). transportProvided
  // mirrors provider_services.transportProvided's app-layer vocabulary (yes|no|not_applicable,
  // no DB CHECK here — see migration 166 header). durationMinutes above already served the
  // "duration" leg of the envelope pre-166. Nullable; NULL = the source never captured that fact
  // (§13 — never fabricated, never defaulted to "not provided" at the DATA layer; the transport-gap
  // checker (21) is the layer that treats unknown as "not provided" for FLAGGING purposes only).
  transportProvided: varchar("transport_provided", { length: 20 }),
  pickupPoint: text("pickup_point"),
  dropOffPoint: text("drop_off_point"),
  attachments: jsonb("attachments").default([]), // [{name, url, type}]
  
  // Suggestion tracking
  suggestedBy: varchar("suggested_by", { length: 20 }), // 'ai', 'expert', 'user'

  // Provenance (migration 181, D2 ratified Aug 7 2026). App-enforced value set = 'ai' | 'traveler'
  // | 'expert' — deliberately NO DB CHECK (publish-time push trap, same posture as
  // `routingStatus`/`transportProvided` above). Nullable: NULL means either (a) a legacy row
  // born before this column existed, or (b) a truly-internal/dead write path this lane
  // deliberately left unstamped — both are ambiguous by construction and are treated as such
  // (see the regenerate-delete predicate below, which only trusts a NON-NULL origin). Server-
  // derived only (§14 posture) — every user-facing create route strips a client-supplied value
  // and re-stamps it from session/assignment state, never from `req.body`.
  origin: varchar("origin", { length: 20 }),

  // Gem link (migration 133, authoring brief §3a — design room only). Soft reference (no FK: two gem
  // tables exist — ai_discovered_gems + travel_pulse_hidden_gems; source disambiguation is future work).
  gemId: varchar("gem_id"),

  // Ordering
  sortOrder: integer("sort_order").default(0),

  // Per-item routing state (migration 159, Trip-Canon Lane 1 W1). Canonical value set =
  // ROUTING_STATUSES above; deliberately NO DB CHECK (see the migration header). The DEFAULT here
  // must stay byte-identical to the migration's explicit ALTER default — the Phase 1a gate proves
  // ORM default == DB default via information_schema, and a divergence would make the publish push
  // rewrite the column default on every deploy.
  routingStatus: varchar("routing_status", { length: 20 }).notNull().default("in_planning"),

  // Migration 342 (ledger `2026-10-03-item-locks`, ruling R-ah): when the item was locked ("Keep
  // this"). NULL = not locked. A locked item joins the ONE protected-item class — Regenerate,
  // Optimize and Build-around never move or remove it. No DEFAULT, no CHECK; written ONLY by the
  // owner's lock rail and the Moment default, and omitted from `insertItineraryItemSchema` (§19).
  lockedAt: timestamp("locked_at"),
  // TC-3a (migration 368; ledger `2026-10-11-tc3a-ride-item`): a RIDE item's exit pin — where the ride
  // leaves the traveler. The boarding pin is the item's own `latitude`/`longitude`; when an exit pin is
  // present the legs engine routes the FOLLOWING leg from it. Nullable, no DEFAULT/CHECK/index. Written
  // only by the ride service (`ride-item.service.ts`); omitted from the insert schema and stripped from
  // every generic write. NULL = not a ride, or a ride that ends where it starts.
  exitLatitude: decimal("exit_latitude", { precision: 10, scale: 7 }),
  exitLongitude: decimal("exit_longitude", { precision: 10, scale: 7 }),
  // Migration 343 (step 5): the optimizer run and version an ADOPTED day came from. Written only by
  // apply-days. NULL = not adopted from a version. No DEFAULT/CHECK/index/FK.
  sourceRunId: varchar("source_run_id"),
  sourceVariantId: varchar("source_variant_id"),

  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Declared here, not only in migration 159: per the CLAUDE.md deploy-push rule the publish-time
  // drizzle push is authoritative over objects it does not find in THIS file and will DROP an
  // index that exists only in migration SQL — after which the stamped migration never recreates
  // it. This index serves the refund/cancel reversal lookup (find the item for a booking).
  itineraryItemsBookingIdIdx: index("idx_itinerary_items_booking_id").on(table.bookingId),
  // Migration 217 — per-trip loads/deletes + routing predicates. Leading trip_id also serves
  // bare trip_id lookups (leftmost prefix), so no separate single-column index is needed.
  itineraryItemsTripRoutingIdx: index("idx_itinerary_items_trip_id_routing_status").on(table.tripId, table.routingStatus),
  // Migration 277 — "give me this event's items" (the slip's per-event grouping read) and the
  // ON DELETE SET NULL fan-out when an event row is removed. Declared here for the SAME reason as
  // the two above: the publish-time drizzle push DROPS an index this file does not declare, and
  // the stamped migration never recreates it.
  itineraryItemsUserExperienceIdx: index("idx_itinerary_items_user_experience_id").on(table.userExperienceId),
  // Migration 295 — "does anything on a plan still name this venue?" (the ON DELETE SET NULL
  // fan-out when a custom venue is removed). Declared here for the SAME reason as the three
  // above: the publish-time drizzle push DROPS an index this file does not declare, and the
  // stamped migration never recreates it. `contentId` gets NO index — it is a soft reference
  // nothing looks an item up by; the item is always reached through its trip.
  itineraryItemsCustomVenueIdx: index("idx_itinerary_items_custom_venue_id").on(table.customVenueId),
  // Migration 436 (A-11, ledger 2026-11-05-lane1-guest-save-rail): one item per source content row on a plan; a double
  // submit answers the existing row. Declared here so the deploy push keeps it (publish-trap rule).
  itineraryItemsTripContentUidx: uniqueIndex("itinerary_items_trip_content_uidx")
    .on(table.tripId, table.contentType, table.contentId)
    .where(sql`content_id IS NOT NULL`),
}));

// Temporal Anchors - Fixed time commitments that constrain all other scheduling
export const temporalAnchors = pgTable("temporal_anchors", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  userExperienceId: varchar("user_experience_id").references(() => userExperiences.id, { onDelete: "cascade" }),

  // Anchor details
  anchorType: varchar("anchor_type", { length: 50 }).notNull(), // temporalAnchorTypeEnum
  anchorDatetime: timestamp("anchor_datetime").notNull(),
  bufferBefore: integer("buffer_before").default(0), // minutes before anchor that must be kept free
  bufferAfter: integer("buffer_after").default(0), // minutes after anchor that must be kept free

  // Location
  location: varchar("location", { length: 255 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  radiusKm: integer("radius_km").default(5),

  // Constraints
  mustReturnToHotel: boolean("must_return_to_hotel").default(false),
  isImmovable: boolean("is_immovable").default(false),
  dependsOnItemIds: jsonb("depends_on_item_ids").default([]), // itinerary item IDs this anchor depends on

  description: varchar("description", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Day Boundaries - Per-day constraints like hotel relocations, end-of-day limits
export const dayBoundaries = pgTable("day_boundaries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),

  // End-of-day constraints
  endLocation: varchar("end_location", { length: 255 }),
  mustReturnToHotel: boolean("must_return_to_hotel").default(false),
  latestActivityEnd: varchar("latest_activity_end", { length: 10 }), // "22:00"
  reasonForConstraint: varchar("reason_for_constraint", { length: 500 }),

  // Relocation details
  relocationRequired: boolean("relocation_required").default(false),
  transitDurationMinutes: integer("transit_duration_minutes").default(0),
  earliestActivityStart: varchar("earliest_activity_start", { length: 10 }), // "13:00"
  nextDayHotelLocation: varchar("next_day_hotel_location", { length: 255 }),

  createdAt: timestamp("created_at").defaultNow(),
});

// Energy Tracking - Per-day energy budget to prevent burnout across multi-day trips
export const energyTracking = pgTable("energy_tracking", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),

  // Energy budget
  startingEnergy: integer("starting_energy").default(100), // 0-100 scale
  activityDepletion: integer("activity_depletion").default(0), // total energy used
  endingEnergy: integer("ending_energy").default(100), // remaining energy

  // Recovery
  recoveryNeeded: boolean("recovery_needed").default(false),
  recoveryReason: varchar("recovery_reason", { length: 500 }),
  energyBreakdown: jsonb("energy_breakdown").default([]), // [{itemId, energyCost, reason}]

  createdAt: timestamp("created_at").defaultNow(),
});

// Logistics Relations
export const temporalAnchorsRelations = relations(temporalAnchors, ({ one }) => ({
  trip: one(trips, { fields: [temporalAnchors.tripId], references: [trips.id] }),
  userExperience: one(userExperiences, { fields: [temporalAnchors.userExperienceId], references: [userExperiences.id] }),
}));

export const dayBoundariesRelations = relations(dayBoundaries, ({ one }) => ({
  trip: one(trips, { fields: [dayBoundaries.tripId], references: [trips.id] }),
}));

export const energyTrackingRelations = relations(energyTracking, ({ one }) => ({
  trip: one(trips, { fields: [energyTracking.tripId], references: [trips.id] }),
}));

// Emergency Contacts - Per-trip emergency information
export const tripEmergencyContacts = pgTable("trip_emergency_contacts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),

  // Contact type
  contactType: varchar("contact_type", { length: 50 }).notNull(), // local_expert, embassy, hospital, police, hotel, airline, insurance, custom
  
  // Contact details
  name: varchar("name", { length: 255 }).notNull(),
  organization: varchar("organization", { length: 255 }),
  phone: varchar("phone", { length: 100 }),
  alternatePhone: varchar("alternate_phone", { length: 100 }),
  email: varchar("email", { length: 255 }),
  address: text("address"),
  website: text("website"),
  
  // Location
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  
  // Availability
  available24Hours: boolean("available_24_hours").default(false),
  operatingHours: jsonb("operating_hours").default({}), // {mon: "9-5", tue: "9-5", ...}
  languages: jsonb("languages").default(["English"]),
  
  // Priority and notes
  priority: integer("priority").default(0), // Higher = more important
  notes: text("notes"),
  specialInstructions: text("special_instructions"),
  
  // Verification
  isVerified: boolean("is_verified").default(false),
  lastVerifiedAt: timestamp("last_verified_at"),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Trip Alerts - Active alerts for trips
export const tripAlerts = pgTable("trip_alerts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  
  // Alert details
  alertType: varchar("alert_type", { length: 50 }).notNull(), // weather, safety, health, travel_advisory, vendor, deadline, custom
  severity: varchar("severity", { length: 20 }).default("info"), // alertSeverityEnum
  title: varchar("title", { length: 255 }).notNull(),
  message: text("message").notNull(),
  
  // Source
  source: varchar("source", { length: 100 }), // weather_api, government_advisory, system, manual
  sourceUrl: text("source_url"),
  
  // Timing
  effectiveFrom: timestamp("effective_from"),
  effectiveUntil: timestamp("effective_until"),
  
  // Status
  isActive: boolean("is_active").default(true),
  isRead: boolean("is_read").default(false),
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedByUserId: varchar("acknowledged_by_user_id").references(() => users.id, { onDelete: "set null" }),
  
  // Actions
  suggestedActions: jsonb("suggested_actions").default([]), // [{action, url, priority}]
  actionTaken: text("action_taken"),
  
  // Affected items
  affectedItineraryItemIds: jsonb("affected_itinerary_item_ids").default([]),
  affectedVendorContractIds: jsonb("affected_vendor_contract_ids").default([]),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============ SPONTANEOUS ACTIVITIES & LIVE INTEL ENGINE ============

// Spontaneous opportunity types
export const spontaneousOpportunityTypeEnum = ["last_minute", "trending", "local_event", "flash_deal"] as const;
export const signalSourceEnum = ["provider_cache", "fever", "viator", "amadeus", "manual"] as const;

// Spontaneous Opportunities - Live opportunities for instant booking
export const spontaneousOpportunities = pgTable("spontaneous_opportunities", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // Location
  city: varchar("city", { length: 100 }).notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  
  // Type and source
  type: varchar("type", { length: 50 }).notNull(), // spontaneousOpportunityTypeEnum
  source: varchar("source", { length: 50 }).notNull(), // signalSourceEnum
  externalId: varchar("external_id", { length: 255 }), // ID from source provider
  
  // Content
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  imageUrl: text("image_url"),
  affiliateUrl: text("affiliate_url"),
  
  // Pricing
  originalPrice: decimal("original_price", { precision: 10, scale: 2 }),
  currentPrice: decimal("current_price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 3 }).default("USD"),
  discountPercent: integer("discount_percent"),
  
  // Timing
  startTime: timestamp("start_time"),
  endTime: timestamp("end_time"),
  expirationTime: timestamp("expiration_time"), // When this opportunity expires
  
  // Availability
  capacity: integer("capacity"),
  remainingSpots: integer("remaining_spots"),
  
  // Scoring
  urgencyScore: integer("urgency_score").default(0), // 0-100
  actionabilityScore: integer("actionability_score").default(0), // 0-100
  trendingScore: decimal("trending_score", { precision: 5, scale: 2 }).default("0.0"),
  
  // Category and tags
  category: varchar("category", { length: 100 }),
  tags: jsonb("tags").default([]),
  
  // Metadata
  metadata: jsonb("metadata").default({}),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Real-time Signals - Tracking trending and popularity signals
export const realtimeSignals = pgTable("realtime_signals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  
  // Source identification
  source: varchar("source", { length: 50 }).notNull(), // signalSourceEnum
  keyword: varchar("keyword", { length: 100 }).notNull(),
  location: varchar("location", { length: 100 }),
  
  // Signal strength metrics
  signalStrength: integer("signal_strength").notNull(), // 1-100
  volume: integer("volume"), // Number of mentions/bookings
  sentiment: decimal("sentiment", { precision: 3, scale: 2 }), // -1 to 1
  
  // Related opportunity
  opportunityId: varchar("opportunity_id").references(() => spontaneousOpportunities.id, { onDelete: "cascade" }),
  
  // Timing
  detectedAt: timestamp("detected_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
  
  // Metadata
  metadata: jsonb("metadata").default({}),
});

// User Spontaneity Preferences - Personalization settings
export const userSpontaneityPreferences = pgTable("user_spontaneity_preferences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  
  // Spontaneity level (0 = very planned, 100 = very spontaneous)
  spontaneityLevel: integer("spontaneity_level").default(50),
  
  // Location preferences
  notificationRadius: integer("notification_radius").default(10), // km
  preferredCities: jsonb("preferred_cities").default([]),
  
  // Content preferences
  preferredCategories: jsonb("preferred_categories").default([]),
  blacklistedTypes: jsonb("blacklisted_types").default([]),
  
  // Price sensitivity (0 = price conscious, 100 = price insensitive)
  priceSensitivity: integer("price_sensitivity").default(50),
  maxBudgetPerActivity: decimal("max_budget_per_activity", { precision: 10, scale: 2 }),
  
  // Time preferences
  timeWindows: jsonb("time_windows").default([
    { day: "weekend", hours: ["18:00", "22:00"] },
    { day: "weekday", hours: ["19:00", "23:00"] }
  ]),
  
  // Notification settings
  enableNotifications: boolean("enable_notifications").default(true),
  lastNotifiedAt: timestamp("last_notified_at"),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Insert schemas
export const insertTripParticipantSchema = createInsertSchema(tripParticipants).omit({ id: true, createdAt: true, updatedAt: true });
export const insertVendorContractSchema = createInsertSchema(vendorContracts).omit({ id: true, createdAt: true, updatedAt: true });
export const insertTripTransactionSchema = createInsertSchema(tripTransactions).omit({ id: true, createdAt: true, updatedAt: true });
// `origin` is OMITTED (D2/§14/§19 posture): it is a provenance column stamped server-side only —
// never client-settable via this schema. Every create route strips whatever the client sent and
// re-derives it explicitly (mirroring the pre-existing `suggestedBy` derivation).
// §PS18-completeness-guard (2026-08-29-privileged-field-completeness): `routingStatus` /
// `bookingId` are the checkout-claim machine's OWN state — the same shape as
// `service_bookings.stripePaymentIntentId` (§19a). `routingStatus` is atomically flipped to
// 'purchased' (with `bookingId` stamped alongside) ONLY by the checkout-confirm path
// (`server/services/item-routing.service.ts`, `server/routes/routing.routes.ts`'s validated
// transition endpoint), via raw `db.update(itineraryItems)` calls that never go through
// `storage.createItineraryItem`/`updateItineraryItem` at all — so omitting them here costs those
// legitimate writers nothing, and NEITHER has any legitimate direct caller among
// createItineraryItem's six call sites (verified by inspection). Found unstripped on BOTH create
// call sites (`insertItineraryItemSchema.safeParse({...req.body, tripId})` in trips.routes.ts and
// routes.ts) and — more importantly — on the canonical PATCH route
// (`PATCH /api/trips/:tripId/itinerary-items/:itemId`), which bypasses this schema entirely via a
// raw `req.body` destructure that stripped only id/tripId/createdAt/updatedAt/suggestedBy/origin.
// A traveler/expert with ordinary write access to their OWN trip could POST or PATCH an item with
// `routingStatus: "purchased"` and an ARBITRARY `bookingId` (no ownership check) — a fabricated
// "this was purchased" state with zero payment, and a booking-id link to a row they may not own.
// Layer 2 (storage.createItineraryItem / updateItineraryItem strip) is what actually closes the
// PATCH route, since it bypasses this schema — same "layer 2 covers the caller layer 1 can't
// reach" shape as `stripFormVerificationFields` (§19). `bookingStatus` (a looser, purely
// descriptive sibling column with a confirmed legitimate direct caller —
// `content.routes.ts`'s affiliate-booking-confirm flow sets it at create time — and no proven
// money-decision read) is DELIBERATELY left alone here; it is grandfathered in the completeness
// guard pending a separate, narrower investigation. Found by
// `scripts/check-privileged-field-completeness.cjs` (§19 "close the class").
// Ledger 2026-09-03-slip-convergence: the three migration-275 booking-input columns are
// OMITTED here and re-admitted only through the pick-based allowlist immediately below.
// This is the §19 posture applied to a NEW column rather than retro-fitted to an old one:
// under a denylist schema a freshly-added column is client-settable BY DEFAULT ("nobody
// edits an omit list for a column that did not exist when it was written"), and these three
// are read by the cart projection, which feeds the money path's `getRoomNights()`. Naming
// them in an allowlist makes the acceptance deliberate and keeps the generic body parse from
// being the thing that grants it. Nothing about the schema's overall denylist shape changes
// here — the layer-wide conversion is still #PS18 (scripts/check-omit-schema-ratchet.cjs).
// Ledger 2026-09-03-item-event-link (CLAUDE.md entry 29): migration 277's `userExperienceId` is
// OMITTED here for the SAME reason as the three migration-275 columns immediately above and
// re-admitted only through its own pick-based allowlist below. Under a denylist schema a freshly
// added column is client-settable BY DEFAULT — and this one names a row in ANOTHER table, so a
// generic body parse would let a client staple an item to an event on a trip they do not own. The
// allowlist makes the acceptance deliberate; the server then VERIFIES the trip↔event pairing (§14).
// Ledger `2026-09-15-d16-plan-holds-venues-and-content` (ruling 2026-09-15, punchlist D-16 (b)/(c),
// migration 295): `customVenueId` / `contentType` / `contentId` are OMITTED for the same reason as
// every column above — under a denylist schema a freshly added column is client-settable BY
// DEFAULT — and, unlike `userExperienceId`, they get NO pick-based re-admission at all. There is
// nothing here for a client to say: all three are stamped SERVER-SIDE from the cart row by the ONE
// projection module (`server/services/cart-projection.service.ts`), and `customVenueId` names a row
// in ANOTHER table whose owner the server verifies, which is exactly the §14 class a generic body
// parse would hand to the caller.
export const insertItineraryItemSchema = createInsertSchema(itineraryItems).omit({ id: true, createdAt: true, updatedAt: true, origin: true, dmoExtractedPlaceId: true, affiliateProductId: true, routingStatus: true, bookingId: true, slotId: true, checkIn: true, checkOut: true, userExperienceId: true, customVenueId: true, contentType: true, contentId: true, quantity: true, lockedAt: true, sourceRunId: true, sourceVariantId: true, sourceClass: true, exitLatitude: true, exitLongitude: true, coordSource: true, sourceKind: true, sourceLabel: true });

/**
 * ALLOWLIST (§19 / #PS18 shape) — the ONLY way a request body may reach the migration-275
 * booking-input columns. Pick-based on purpose: a future privileged column added to
 * `itinerary_items` is unreachable through this schema until someone deliberately names it.
 *
 * All three are the TRAVELER'S OWN booking input, the same class as `cart_items.scheduledDate`
 * / `slotId` / `pickupLocation` / `partySize` — a scope/intent, never an amount, a rate or a
 * payer identity (§14/§18). `slotId` is an intent marker only; the capacity claim stays the
 * atomic `storage.bookSlot` at checkout (§15). `checkIn`/`checkOut` are validated as calendar
 * dates here and re-validated by `getRoomNights()`'s own predicate before they can influence a
 * charge — the server derives the nightly rate from `vendor_availability_slots.pricing`
 * regardless of what the client sent.
 */
export const itineraryItemBookingInputsSchema = createInsertSchema(itineraryItems)
  .pick({ slotId: true, checkIn: true, checkOut: true })
  .partial()
  // drizzle-zod types a `date` column as a bare string; pin the calendar-date SHAPE here so a
  // malformed range is a 400 the traveler can see, not a Postgres error at insert — and so the
  // stored value can only ever be the `YYYY-MM-DD` form `getRoomNights()` parses.
  .extend({
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "checkIn must be YYYY-MM-DD").nullish(),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "checkOut must be YYYY-MM-DD").nullish(),
  });
/**
 * ALLOWLIST (§19 / #PS18 shape, migration 277) — the ONLY way a request body may reach
 * `itinerary_items.user_experience_id`, the item→EVENT link. Pick-based on purpose: a future
 * privileged column added to `itinerary_items` is unreachable through this schema until someone
 * deliberately names it.
 *
 * NULLABLE ON PURPOSE, and the two absent states are DIFFERENT and must stay so:
 *   · the key is ABSENT   ⇒ the caller is not talking about the event link; leave it alone.
 *   · the key is `null`   ⇒ move this item back to the plan's ONE implicit unnamed event.
 * That is why the route reads `"userExperienceId" in body`, and why this is `.nullish()` rather
 * than `.optional()`.
 *
 * ACCEPTING THE ID IS NOT TRUSTING IT. This schema proves only the SHAPE. The pairing — that the
 * `user_experiences` row exists AND its `tripId` is the route's `tripId` — is resolved against the
 * DB by `resolveItemEventLink` (server/services/item-event-link.service.ts) on every write rail,
 * because a client-supplied foreign key naming a row in another trip is exactly the §14 class.
 */
export const itineraryItemEventLinkSchema = createInsertSchema(itineraryItems)
  .pick({ userExperienceId: true })
  .partial()
  .extend({ userExperienceId: z.string().min(1).nullish() });

/**
 * ALLOWLIST (§19, ledger `2026-09-18-add-to-plan-lossless`, migration 256) — the ONLY way a
 * request body may reach `itinerary_items.affiliate_product_id`, on the exact
 * `itineraryItemEventLinkSchema` pattern immediately above. Pick-based on purpose: a future
 * privileged column added to `itinerary_items` is unreachable through this schema until someone
 * deliberately names it.
 *
 * ONE FIELD, OPTIONAL, NEVER NULLABLE. Discover's Add-to-plan is the only caller and it either
 * names the product it is adding or says nothing at all — there is no "clear this item's partner
 * link" affordance anywhere, so unlike the event link above this schema admits no explicit `null`.
 * Absent ⇒ the caller is not naming a partner product; leave the column alone (NULL, unchanged).
 *
 * ACCEPTING THE ID IS NOT TRUSTING IT. This schema proves only the SHAPE — a non-empty string. The
 * PAIRING — that the `affiliate_products` row exists AND is currently active — is resolved against
 * the DB by `resolveItemAffiliateLink` (server/services/item-affiliate-link.service.ts) on every
 * write rail, because a client-supplied foreign key naming an unknown or retired row is exactly the
 * §14 class `resolveItemEventLink` already closes for the event link.
 */
export const itineraryItemAffiliateLinkSchema = createInsertSchema(itineraryItems)
  .pick({ affiliateProductId: true })
  .partial()
  .extend({ affiliateProductId: z.string().min(1).optional() });

/**
 * ALLOWLIST (§19) — the ONLY way a request body may reach `POST /api/trips/:tripId/advisors`,
 * the slip's CHOOSE-an-expert rail (ledger `2026-09-04-hire-from-slip`, the missing piece named
 * by `2026-09-04-slip-precondition` (c)). Pick-based on purpose: `trip_expert_advisors` carries
 * `status`, `workspaceStatus`, `planApprovalStatus` and `expertResponse` — the expert's own
 * answer and the platform's lifecycle state — and under an `.omit()` denylist every one of those
 * would be client-settable BY DEFAULT, which is the standing class §19 names. Here the traveler
 * may state exactly two things: WHICH expert, and WHAT they want to say.
 *
 * `tripId` is deliberately NOT pickable: it comes from the ROUTE, which is what the ownership
 * check authorized (§14 — the acting user from the session, the record from the URL, never the
 * body).
 *
 * `userExperienceId` is EXTENDED IN, not picked: there is NO advisor→event column, and this lane
 * deliberately did not add one (a schema change needs the decision-maker first). The field names
 * the event the traveler pressed "Hire an expert" ON, is VERIFIED server-side against the trip by
 * the shared `resolveItemEventLink`, and is then used for exactly one thing — naming that event
 * in the human-readable note the expert reads. It is never persisted as a link, and no surface
 * may claim an expert is assigned to an event (§13).
 */
export const tripAdvisorHireSchema = createInsertSchema(tripExpertAdvisors)
  .pick({ localExpertId: true, message: true })
  .extend({
    /**
     * The chosen expert's USER id — the LEGACY address. `HireExpertDialog` sends it, and it is the
     * named Locked Decision 40 debt ("`POST /api/trips/:tripId/advisors` takes a client-supplied
     * `localExpertId`"). Kept working so no caller breaks; not to be adopted by a new one.
     */
    localExpertId: z.string().min(1).nullish(),
    /**
     * The chosen expert's storefront HANDLE — the Locked Decision 40 address, and the one a
     * storefront holds. Resolved to the account SERVER-SIDE by the same live-earner predicate the
     * contact rail uses (`resolveEarnerByHandle`), so a client never has to learn a `users.id` to
     * share its plan. The length bound is `HANDLE_MAX_LENGTH`, stated ONCE in `./handle` — a
     * restated literal here would drift from the regex that actually decides (§18 rule 1).
     */
    handle: z.string().trim().min(1).max(HANDLE_MAX_LENGTH).nullish(),
    message: z.string().max(2000).nullish(),
    userExperienceId: z.string().min(1).nullish(),
  })
  // EXACTLY ONE address (§19 — an allowlist names what may arrive, and "both" is not a request
  // this rail can honour honestly: it would have to guess which one the traveler meant).
  .refine(
    (body) => [body.localExpertId, body.handle].filter((v) => typeof v === "string" && v.trim().length > 0).length === 1,
    { message: "Choose one expert: send a handle or a localExpertId, not both and not neither." },
  );
export type TripAdvisorHire = z.infer<typeof tripAdvisorHireSchema>;

export const insertTripEmergencyContactSchema = createInsertSchema(tripEmergencyContacts).omit({ id: true, createdAt: true, updatedAt: true });
export const insertTripAlertSchema = createInsertSchema(tripAlerts).omit({ id: true, createdAt: true, updatedAt: true });

// Spontaneous Activity schemas
export const insertSpontaneousOpportunitySchema = createInsertSchema(spontaneousOpportunities).omit({ id: true, createdAt: true, updatedAt: true });
export const insertRealtimeSignalSchema = createInsertSchema(realtimeSignals).omit({ id: true });
export const insertUserSpontaneityPreferencesSchema = createInsertSchema(userSpontaneityPreferences).omit({ id: true, createdAt: true, updatedAt: true });

// Types
export type TripParticipant = typeof tripParticipants.$inferSelect;
export type InsertTripParticipant = z.infer<typeof insertTripParticipantSchema>;
export type VendorContract = typeof vendorContracts.$inferSelect;
export type InsertVendorContract = z.infer<typeof insertVendorContractSchema>;
export type TripTransaction = typeof tripTransactions.$inferSelect;
export type InsertTripTransaction = z.infer<typeof insertTripTransactionSchema>;
export type ItineraryItem = typeof itineraryItems.$inferSelect;
export type InsertItineraryItem = z.infer<typeof insertItineraryItemSchema>;
export type TripEmergencyContact = typeof tripEmergencyContacts.$inferSelect;
export type InsertTripEmergencyContact = z.infer<typeof insertTripEmergencyContactSchema>;
export type TripAlert = typeof tripAlerts.$inferSelect;
export type InsertTripAlert = z.infer<typeof insertTripAlertSchema>;

// Spontaneous Activity types
export type SpontaneousOpportunity = typeof spontaneousOpportunities.$inferSelect;
export type InsertSpontaneousOpportunity = z.infer<typeof insertSpontaneousOpportunitySchema>;
export type RealtimeSignal = typeof realtimeSignals.$inferSelect;
export type InsertRealtimeSignal = z.infer<typeof insertRealtimeSignalSchema>;
export type UserSpontaneityPreferences = typeof userSpontaneityPreferences.$inferSelect;
export type InsertUserSpontaneityPreferences = z.infer<typeof insertUserSpontaneityPreferencesSchema>;

// === SERP API Hybrid Data Tables ===

export const serpCache = pgTable("serp_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  cacheKey: varchar("cache_key", { length: 500 }).unique().notNull(),
  query: text("query").notNull(),
  location: varchar("location", { length: 200 }).notNull(),
  category: varchar("category", { length: 100 }),
  template: varchar("template", { length: 100 }),
  results: jsonb("results").notNull(),
  resultCount: integer("result_count").default(0),
  cachedAt: timestamp("cached_at").defaultNow().notNull(),
});

export const serpProviderTracking = pgTable("serp_provider_tracking", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serpProviderId: varchar("serp_provider_id", { length: 200 }).unique().notNull(),
  providerName: varchar("provider_name", { length: 300 }).notNull(),
  destination: varchar("destination", { length: 200 }),
  category: varchar("category", { length: 100 }),
  template: varchar("template", { length: 100 }),
  clickCount: integer("click_count").default(0),
  inquiryCount: integer("inquiry_count").default(0),
  priorityScore: varchar("priority_score", { length: 20 }).default("LOW"),
  lastClickedAt: timestamp("last_clicked_at"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const serpInquiries = pgTable("serp_inquiries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull(),
  serpProviderId: varchar("serp_provider_id", { length: 200 }).notNull(),
  providerName: varchar("provider_name", { length: 300 }).notNull(),
  providerEmail: varchar("provider_email", { length: 200 }),
  providerPhone: varchar("provider_phone", { length: 50 }),
  providerWebsite: text("provider_website"),
  message: text("message").notNull(),
  destination: varchar("destination", { length: 200 }),
  category: varchar("category", { length: 100 }),
  template: varchar("template", { length: 100 }),
  status: varchar("status", { length: 50 }).default("pending"),
  sentAt: timestamp("sent_at"),
  respondedAt: timestamp("responded_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// SERP Insert Schemas
export const insertSerpCacheSchema = createInsertSchema(serpCache).omit({ id: true, cachedAt: true });
export const insertSerpProviderTrackingSchema = createInsertSchema(serpProviderTracking).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSerpInquirySchema = createInsertSchema(serpInquiries).omit({ id: true, createdAt: true, updatedAt: true });

// SERP API Request Validation Schemas
export const serpTemplateSearchQuerySchema = z.object({
  serviceType: z.string().min(1, "serviceType is required"),
  destination: z.string().min(1, "destination is required"),
  template: z.string().optional().default("travel"),
  priceRange: z.string().optional(),
  style: z.string().optional(),
  groupSize: z.string().optional().transform(val => val ? parseInt(val, 10) : undefined)
});

export const serpTrackClickBodySchema = z.object({
  providerId: z.string().min(1, "providerId is required"),
  metadata: z.record(z.unknown()).optional().default({})
});

export const serpInquiryBodySchema = z.object({
  serpProviderId: z.string().min(1, "serpProviderId is required"),
  providerName: z.string().min(1, "providerName is required"),
  providerEmail: z.string().optional(),
  providerPhone: z.string().optional(),
  providerWebsite: z.string().optional(),
  message: z.string().min(1, "Message is required").min(10, "Message must be at least 10 characters"),
  destination: z.string().optional().default(""),
  category: z.string().optional().default(""),
  template: z.string().optional().default("")
});

const safeParseFloat = (val: string | undefined): number | undefined => {
  if (!val) return undefined;
  const parsed = parseFloat(val);
  return isNaN(parsed) ? undefined : parsed;
};

const safeParseInt = (val: string | undefined): number | undefined => {
  if (!val) return undefined;
  const parsed = parseInt(val, 10);
  return isNaN(parsed) ? undefined : parsed;
};

const catalogContentTypeEnum = z.enum([
  "activity", "event", "hotel", "flight", "poi", "transfer", "safety"
]);

export const hybridCatalogSearchQuerySchema = z.object({
  destination: z.string().optional(),
  query: z.string().optional(),
  priceMin: z.string().optional().transform(safeParseFloat),
  priceMax: z.string().optional().transform(safeParseFloat),
  rating: z.string().optional().transform(safeParseFloat),
  sortBy: z.enum(["popular", "price_low", "price_high", "rating"]).optional(),
  limit: z.string().optional().transform(safeParseInt),
  offset: z.string().optional().transform(safeParseInt),
  providers: z.string().optional().transform(val => val ? val.split(",") : undefined),
  type: z.string().optional().transform(val =>
    val ? val.split(",").flatMap(t => {
      const parsed = catalogContentTypeEnum.safeParse(t.trim());
      return parsed.success ? [parsed.data] : [];
    }) : undefined
  ),
  experienceTypeSlug: z.string().optional(),
  tabSlug: z.string().optional(),
  enableSerpFallback: z.string().optional().transform(val => val === "true"),
  templateSlug: z.string().optional(),
  minNativeResults: z.string().optional().transform(safeParseInt)
});

// SERP Result DTO for consistent typing
export const serpResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  rating: z.number().nullable(),
  reviewCount: z.number().nullable(),
  priceLevel: z.string().nullable(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  website: z.string().nullable(),
  imageUrl: z.string().nullable(),
  source: z.literal("serp"),
  isPartner: z.literal(false)
});

export type SerpResult = z.infer<typeof serpResultSchema>;

// SERP Types
export type SerpCacheEntry = typeof serpCache.$inferSelect;
export type InsertSerpCacheEntry = z.infer<typeof insertSerpCacheSchema>;
export type SerpProviderTracking = typeof serpProviderTracking.$inferSelect;
export type InsertSerpProviderTracking = z.infer<typeof insertSerpProviderTrackingSchema>;
export type SerpInquiry = typeof serpInquiries.$inferSelect;
export type InsertSerpInquiry = z.infer<typeof insertSerpInquirySchema>;

// === AI Discovery System ===

export const discoveryCategories = [
  "local_food_secrets",
  "hidden_viewpoints",
  "off_tourist_path",
  "seasonal_events",
  "cultural_experiences",
  "secret_beaches",
  "street_art",
  "local_markets",
  "sunset_spots",
  "historic_gems",
  "nature_escapes",
  "nightlife_secrets"
] as const;

export type DiscoveryCategory = typeof discoveryCategories[number];

export const aiDiscoveredGems = pgTable("ai_discovered_gems", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 200 }).notNull(),
  country: varchar("country", { length: 100 }),
  category: varchar("category", { length: 100 }).notNull(),
  name: varchar("name", { length: 300 }).notNull(),
  description: text("description").notNull(),
  whySpecial: text("why_special"),
  bestTimeToVisit: varchar("best_time_to_visit", { length: 200 }),
  insiderTip: text("insider_tip"),
  approximateLocation: varchar("approximate_location", { length: 300 }),
  coordinates: jsonb("coordinates").$type<{ lat: number; lng: number }>(),
  priceRange: varchar("price_range", { length: 50 }),
  difficultyLevel: varchar("difficulty_level", { length: 50 }),
  tags: jsonb("tags").$type<string[]>().default([]),
  imageUrl: text("image_url"),
  imageSearchTerms: jsonb("image_search_terms").$type<string[]>().default([]),
  relatedExperiences: jsonb("related_experiences").$type<string[]>().default([]),
  sourceModel: varchar("source_model", { length: 50 }).default("grok"),
  confidenceScore: decimal("confidence_score", { precision: 3, scale: 2 }),
  verifiedByUser: boolean("verified_by_user").default(false),
  verifiedByExpert: boolean("verified_by_expert").default(false),
  viewCount: integer("view_count").default(0),
  saveCount: integer("save_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  lastRefreshedAt: timestamp("last_refreshed_at"),
});

export const discoveryJobs = pgTable("discovery_jobs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 200 }).notNull(),
  categories: jsonb("categories").$type<DiscoveryCategory[]>().notNull(),
  status: varchar("status", { length: 50 }).default("pending"),
  gemsDiscovered: integer("gems_discovered").default(0),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  errorMessage: text("error_message"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userSavedGems = pgTable("user_saved_gems", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull(),
  gemId: varchar("gem_id").notNull().references(() => aiDiscoveredGems.id, { onDelete: "cascade" }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Insert schemas
export const insertAiDiscoveredGemSchema = createInsertSchema(aiDiscoveredGems).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true,
  viewCount: true,
  saveCount: true 
});

export const insertDiscoveryJobSchema = createInsertSchema(discoveryJobs).omit({
  id: true,
  createdAt: true,
  status: true,
  gemsDiscovered: true
});

export const insertUserSavedGemSchema = createInsertSchema(userSavedGems).omit({
  id: true,
  createdAt: true
});

// ==================== AFFILIATE WEB SCRAPING ====================

// Affiliate partner categories
export const affiliatePartnerCategories = [
  "tours_activities",
  "hotels_accommodation", 
  "transportation",
  "restaurants_dining",
  "events_tickets",
  "experiences",
  "travel_gear",
  "insurance",
  "other"
] as const;
export type AffiliatePartnerCategory = typeof affiliatePartnerCategories[number];

// Affiliate partners table - stores partner info and tracking codes
export const affiliatePartners = pgTable("affiliate_partners", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 200 }).notNull(),
  websiteUrl: varchar("website_url", { length: 500 }).notNull(),
  category: varchar("category", { length: 100 }).notNull(),
  affiliateTrackingId: varchar("affiliate_tracking_id", { length: 200 }),
  affiliateLinkTemplate: varchar("affiliate_link_template", { length: 1000 }),
  description: text("description"),
  logoUrl: varchar("logo_url", { length: 500 }),
  commissionRate: decimal("commission_rate", { precision: 5, scale: 2 }),
  scrapeConfig: jsonb("scrape_config").$type<{
    productListUrl?: string;
    productSelector?: string;
    paginationType?: "page" | "scroll" | "loadMore";
    maxPages?: number;
    scrapeInterval?: number;
  }>(),
  isActive: boolean("is_active").default(true),
  lastScrapedAt: timestamp("last_scraped_at"),
  // Source tracking: "manual" (admin-created / scraper) or "partnerize" (synced from Partnerize network).
  source: varchar("source", { length: 30 }).default("manual"),
  externalCampaignId: varchar("external_campaign_id", { length: 100 }), // uniquely indexed below
  lastSyncedAt: timestamp("last_synced_at"),
  // Partner-level admin approval (D1a): affiliate content is admin-gated ONCE at the partner level —
  // every product inherits its partner's approval. Born 'submitted' (never self-approved); an admin
  // approves/rejects via /api/admin/affiliate/partners/:id/approve|reject. Public reads gate on
  // 'approved' (migration 121); admin reads are ungated. Existing active partners grandfathered
  // 'approved' (no outage). draft/submitted/approved/rejected — DB CHECK in migration 121.
  approvalStatus: varchar("approval_status", { length: 20 }).default("submitted"),
  // Migration 334 (ledger `2026-09-30-affiliate-extract-compliant`): the per-partner terms gate on
  // page extraction. NULL = never answered ⇒ NOT permitted; extraction runs only on an explicit TRUE
  // with `termsCheckedAt` set (`pageExtractAllowed`, shared/affiliate-extract.ts). Written ONLY by
  // the admin page-extract rail — stripped from the general partner create/update paths. No default,
  // no CHECK.
  pageExtractPermitted: boolean("page_extract_permitted"),
  termsCheckedAt: timestamp("terms_checked_at"),
  submittedAt: timestamp("submitted_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  rejectionReason: text("rejection_reason"),
  // Migration 376 (TC-2 Phase 1 decision 1, ledger `2026-10-12-tc2-affiliate-legs`): the partner's licence,
  // the attribution shown beside its option, and whether it may appear publicly. Nullable, no
  // DEFAULT/CHECK/index/FK. A partner missing licence or attribution does not render (`affiliatePartnerRefusal`).
  license: varchar("license", { length: 40 }),
  attribution: varchar("attribution", { length: 300 }),
  publicOk: boolean("public_ok"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Migration 103. Declared per the deploy-push rule (full rationale in the `bookings` block):
  // created only in migration SQL, so every publish dropped it and the stamped migration never
  // recreated it. Partial WHERE mirrored verbatim — nullable for manually-added partners.
  externalCampaignIdIdx: uniqueIndex("affiliate_partners_external_campaign_id_idx")
    .on(table.externalCampaignId)
    .where(sql`external_campaign_id IS NOT NULL`),
}));

// Affiliate products table - stores scraped product data
export const affiliateProducts = pgTable("affiliate_products", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  partnerId: varchar("partner_id").notNull().references(() => affiliatePartners.id, { onDelete: "cascade" }),
  externalId: varchar("external_id", { length: 200 }),
  trackingNumber: varchar("tracking_number", { length: 25 }),
  name: varchar("name", { length: 500 }).notNull(),
  description: text("description"),
  shortDescription: varchar("short_description", { length: 500 }),
  category: varchar("category", { length: 100 }),
  subCategory: varchar("sub_category", { length: 100 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 10 }).default("USD"),
  originalPrice: decimal("original_price", { precision: 10, scale: 2 }),
  discountPercent: integer("discount_percent"),
  imageUrl: varchar("image_url", { length: 1000 }),
  imageUrls: jsonb("image_urls").$type<string[]>().default([]),
  productUrl: varchar("product_url", { length: 1000 }).notNull(),
  affiliateUrl: varchar("affiliate_url", { length: 1500 }),
  location: varchar("location", { length: 300 }),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  coordinates: jsonb("coordinates").$type<{ lat: number; lng: number }>(),
  rating: decimal("rating", { precision: 3, scale: 2 }),
  reviewCount: integer("review_count"),
  duration: varchar("duration", { length: 100 }),
  highlights: jsonb("highlights").$type<string[]>().default([]),
  includes: jsonb("includes").$type<string[]>().default([]),
  tags: jsonb("tags").$type<string[]>().default([]),
  availability: varchar("availability", { length: 200 }), // legacy free-text
  // Remediation P1 (migration 131) — normalized availability + CTA booking classifier.
  // All NULLABLE, no DB CHECK (values validated at zod/ORM layer → no publish-time drizzle-push trap).
  availabilityStatus: varchar("availability_status", { length: 20 }), // available|seasonal|limited|sold_out; null=unknown (§13)
  availableFrom: date("available_from"),
  availableTo: date("available_to"),
  // CTA classifier (P4): in_platform_bookable → add-to-cart · affiliate_bookable → agent rail ·
  // informational → tracked "View". NULL → resolver treats affiliate content as affiliate_bookable.
  bookingType: varchar("booking_type", { length: 24 }),
  bookingInfo: text("booking_info"),
  metadata: jsonb("metadata"),
  isActive: boolean("is_active").default(true),
  lastScrapedAt: timestamp("last_scraped_at"),
  // Migration 334 (ledger `2026-09-30-affiliate-extract-compliant`): which writer produced the row —
  // AFFILIATE_PRODUCT_SOURCES in shared/affiliate-extract.ts, app-enforced, no CHECK, no default.
  // Stamped on INSERT by every writer. NULL = written before 334; not backfilled (§13).
  source: varchar("source", { length: 30 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  // PARTNER-1 (migration 432, ledger `2026-11-03-gate1-partner1`): our own reviewed description — the only text a
  // traveler reads about this row, once editorial_reviewed_at is set. Nullable, no default; the supplier's text is never shown.
  editorialDescription: text("editorial_description"),
  editorialReviewedAt: timestamp("editorial_reviewed_at"),
});

// Affiliate scrape jobs table - tracks scraping operations
export const affiliateScrapeJobs = pgTable("affiliate_scrape_jobs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  partnerId: varchar("partner_id").notNull().references(() => affiliatePartners.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 50 }).default("pending"),
  productsFound: integer("products_found").default(0),
  productsUpdated: integer("products_updated").default(0),
  productsNew: integer("products_new").default(0),
  pagesScraped: integer("pages_scraped").default(0),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  errorMessage: text("error_message"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Affiliate click tracking table - for commission tracking
export const affiliateClicks = pgTable("affiliate_clicks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  productId: varchar("product_id").references(() => affiliateProducts.id, { onDelete: "set null" }),
  partnerId: varchar("partner_id").references(() => affiliatePartners.id, { onDelete: "set null" }),
  userId: varchar("user_id"),
  tripId: varchar("trip_id"),
  itineraryItemId: varchar("itinerary_item_id"),
  referrer: varchar("referrer", { length: 500 }),
  userAgent: varchar("user_agent", { length: 500 }),
  ipAddress: varchar("ip_address", { length: 50 }),
  initiatedBy: varchar("initiated_by", { length: 20 }).default("user"), // user | ai_agent | expert
  agentType: varchar("agent_type", { length: 20 }), // grok | claude | system | null
  sessionId: varchar("session_id", { length: 255 }), // AI planning session trace ID
  clickedAt: timestamp("clicked_at").defaultNow(),
  // Migration 085: content attribution fields — which item surface the click originated from.
  sourceImpressionId: varchar("source_impression_id"), // FK to content_impressions.id (not enforced — opportunistic)
  clickContentType: text("click_content_type"),   // gem | expert | provider_service | ...
  clickContentId: text("click_content_id"),
  // Migration 288, ledger `2026-09-05-affiliate-subid-live` (MONEY_MAP F-5 live): the
  // `affiliate_booking_requests` row this outbound click was recorded for — the same id the
  // partner's attribution parameter carries (`buildAttributedAffiliateUrl`). Additive NULLABLE,
  // NO CHECK (publish-trap posture). NULL = this click was not an agent-booking open (the
  // content-hub / iVisa / product-feed trackers), which is a finished answer, never a missing one.
  bookingRequestId: varchar("booking_request_id")
    .references(() => affiliateBookingRequests.id, { onDelete: "set null" }),
}, (table) => [
  // Migration 085: partial indexes for affiliate attribution queries.
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("idx_affiliate_clicks_content")
    .on(table.clickContentType, table.clickContentId)
    .where(sql`click_content_type IS NOT NULL`),
  index("idx_affiliate_clicks_product")
    .on(table.productId)
    .where(sql`product_id IS NOT NULL`),
  index("idx_affiliate_clicks_user")
    .on(table.userId)
    .where(sql`user_id IS NOT NULL`),
]);

// Insert schemas for affiliate tables
export const insertAffiliatePartnerSchema = createInsertSchema(affiliatePartners).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastScrapedAt: true,
  // §19: the page-extract terms gate has ONE writer (the admin page-extract rail).
  pageExtractPermitted: true,
  termsCheckedAt: true,
});

export const insertAffiliateProductSchema = createInsertSchema(affiliateProducts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastScrapedAt: true,
  // §19: provenance is stamped by the writer that produced the row, never taken from a body.
  source: true,
});

export const insertAffiliateScrapeJobSchema = createInsertSchema(affiliateScrapeJobs).omit({
  id: true,
  createdAt: true,
  status: true,
  productsFound: true,
  productsUpdated: true,
  productsNew: true,
  pagesScraped: true,
});

export const insertAffiliateClickSchema = createInsertSchema(affiliateClicks).omit({
  id: true,
  clickedAt: true,
});

// Types
export type AiDiscoveredGem = typeof aiDiscoveredGems.$inferSelect;
export type InsertAiDiscoveredGem = z.infer<typeof insertAiDiscoveredGemSchema>;
export type DiscoveryJob = typeof discoveryJobs.$inferSelect;
export type InsertDiscoveryJob = z.infer<typeof insertDiscoveryJobSchema>;
export type UserSavedGem = typeof userSavedGems.$inferSelect;
export type InsertUserSavedGem = z.infer<typeof insertUserSavedGemSchema>;

// Affiliate types
export type AffiliatePartner = typeof affiliatePartners.$inferSelect;
export type InsertAffiliatePartner = z.infer<typeof insertAffiliatePartnerSchema>;
export type AffiliateProduct = typeof affiliateProducts.$inferSelect;
export type InsertAffiliateProduct = z.infer<typeof insertAffiliateProductSchema>;
export type AffiliateScrapeJob = typeof affiliateScrapeJobs.$inferSelect;
export type InsertAffiliateScrapeJob = z.infer<typeof insertAffiliateScrapeJobSchema>;
export type AffiliateClick = typeof affiliateClicks.$inferSelect;
export type InsertAffiliateClick = z.infer<typeof insertAffiliateClickSchema>;

// === Expert Income Streams ===

// Expert templates - itineraries that experts sell
export const expertTemplates = pgTable("expert_templates", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  shortDescription: varchar("short_description", { length: 500 }),
  destination: varchar("destination", { length: 255 }).notNull(),
  duration: integer("duration").notNull(), // days
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("USD"),
  category: varchar("category", { length: 100 }), // adventure, luxury, budget, family, etc.
  coverImage: varchar("cover_image", { length: 1000 }),
  images: jsonb("images").$type<string[]>().default([]),
  itineraryData: jsonb("itinerary_data").$type<{
    days: Array<{
      day: number;
      title: string;
      activities: Array<{
        time?: string;
        title: string;
        description: string;
        location?: string;
        tips?: string;
      }>;
    }>;
    highlights?: string[];
    includes?: string[];
    excludes?: string[];
    packingList?: string[];
    budgetBreakdown?: Record<string, number>;
  }>(),
  tags: jsonb("tags").$type<string[]>().default([]),
  highlights: jsonb("highlights").$type<string[]>().default([]),
  isPublished: boolean("is_published").default(false),
  isFeatured: boolean("is_featured").default(false),
  salesCount: integer("sales_count").default(0),
  viewCount: integer("view_count").default(0),
  averageRating: decimal("average_rating", { precision: 3, scale: 2 }),
  reviewCount: integer("review_count").default(0),
  // Approval workflow (marketplace activation, migration 110) — mirrors provider_services.
  // Purchasable only when approval_status = 'approved' AND isPublished = true.
  approvalStatus: varchar("approval_status", { length: 20 }).default("draft"), // draft, submitted, approved, rejected
  submittedAt: timestamp("submitted_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, () => ({
  // Migration 219 — full-text search on title+destination+description. GIN index declared here
  // per the deploy-push durability rule (publish-time drizzle push drops undeclared indexes).
  etFtsIdx: index("idx_expert_templates_fts").using(
    "gin",
    sql`(setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(destination, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B'))`,
  ),
}));

// Template purchases - tracks when users buy templates
export const templatePurchases = pgTable("template_purchases", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  templateId: varchar("template_id").notNull().references(() => expertTemplates.id, { onDelete: "cascade" }),
  buyerId: varchar("buyer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("USD"),
  platformFee: decimal("platform_fee", { precision: 10, scale: 2 }).notNull(), // Traveloure's cut
  expertEarnings: decimal("expert_earnings", { precision: 10, scale: 2 }).notNull(),
  status: varchar("status", { length: 50 }).default("pending_payment"), // pending_payment, completed, refunded (migration 110 CHECK) — never born 'completed'
  purchasedAt: timestamp("purchased_at").defaultNow(),
  refundedAt: timestamp("refunded_at"),
});

// Template reviews - reviews for purchased templates
export const templateReviews = pgTable("template_reviews", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  templateId: varchar("template_id").notNull().references(() => expertTemplates.id, { onDelete: "cascade" }),
  purchaseId: varchar("purchase_id").notNull().references(() => templatePurchases.id, { onDelete: "cascade" }),
  reviewerId: varchar("reviewer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(), // 1-5
  review: text("review"),
  helpfulCount: integer("helpful_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Expert earnings ledger - tracks all expert income
export const expertEarnings = pgTable("expert_earnings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // template_sale, affiliate_commission, consulting, tip
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("USD"),
  referenceId: varchar("reference_id"), // template_purchase_id, affiliate_click_id, etc.
  referenceType: varchar("reference_type", { length: 50 }),
  description: text("description"),
  status: varchar("status", { length: 50 }).default("held"), // escrow: held, releasable, paid_out, reversed (migration 112)
  disputeState: varchar("dispute_state", { length: 20 }).default("none"), // none, open (blocks release; admin-resolved) — escrow spine
  availableAt: timestamp("available_at"), // clearance deadline: held → releasable when now >= available_at (Phase 2 job)
  paidOutAt: timestamp("paid_out_at"),
  payoutId: varchar("payout_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Migration 203 (task 1091): completion-mint race guard — see provider_earnings twin.
  bookingMintUniq: uniqueIndex("expert_earnings_booking_mint_uniq")
    .on(table.referenceId)
    .where(sql`reference_type = 'service_booking' AND amount >= 0`),
  // Migration 294 (punchlist V-3b, ledger `2026-09-12-readymade-earning-retry`): the SAME guard,
  // one reference_type over. The ready-made author credit was a plain INSERT reached only by the
  // winner of the atomic `paid → cloned` claim — safe under concurrency, unreachable after a
  // crash, so a process dying between the claim and the insert left a DELIVERED purchase with no
  // author earning and no retry. The fulfilment now ENSURES this row on an already-`cloned`
  // purchase (§15c: the money leg only; the clone itself stays strictly once-only), and this index
  // is what makes that retry safe — a re-run can never double-credit.
  // PARTIAL is load-bearing: `expert_earnings` is written by five other rails (tip, referral
  // bonus, affiliate commission, expert review fee, recordRevenueEvent) and several legitimately
  // repeat a `reference_id`; scoping to this rail's own reference_type leaves them untouched.
  // `amount >= 0` exactly as 203 — a negative clawback row sharing the identity stays insertable.
  readyMadeSaleUniq: uniqueIndex("expert_earnings_ready_made_sale_uniq")
    .on(table.referenceId)
    .where(sql`reference_type = 'ready_made_purchase' AND amount >= 0`),
}));

// Expert payouts - tracks payout requests
export const expertPayouts = pgTable("expert_payouts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("USD"),
  payoutMethod: varchar("payout_method", { length: 50 }), // bank_transfer, paypal, stripe
  status: varchar("status", { length: 50 }).default("pending"), // pending, processing, completed, failed
  processedAt: timestamp("processed_at"),
  failureReason: text("failure_reason"),
  transactionId: varchar("transaction_id", { length: 255 }),
  metadata: jsonb("metadata"),
  requestedAt: timestamp("requested_at").defaultNow(),
});

// Insert schemas for expert income tables
export const insertExpertTemplateSchema = createInsertSchema(expertTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  salesCount: true,
  viewCount: true,
  reviewCount: true,
});

export const insertTemplatePurchaseSchema = createInsertSchema(templatePurchases).omit({
  id: true,
  purchasedAt: true,
  refundedAt: true,
});

export const insertTemplateReviewSchema = createInsertSchema(templateReviews).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  helpfulCount: true,
});

export const insertExpertEarningsSchema = createInsertSchema(expertEarnings).omit({
  id: true,
  createdAt: true,
});

export const insertExpertPayoutSchema = createInsertSchema(expertPayouts).omit({
  id: true,
  requestedAt: true,
  processedAt: true,
});

// Types for expert income tables
export type ExpertTemplate = typeof expertTemplates.$inferSelect;
export type InsertExpertTemplate = z.infer<typeof insertExpertTemplateSchema>;
export type TemplatePurchase = typeof templatePurchases.$inferSelect;
export type InsertTemplatePurchase = z.infer<typeof insertTemplatePurchaseSchema>;
export type TemplateReview = typeof templateReviews.$inferSelect;
export type InsertTemplateReview = z.infer<typeof insertTemplateReviewSchema>;
export type ExpertEarning = typeof expertEarnings.$inferSelect;
export type InsertExpertEarning = z.infer<typeof insertExpertEarningsSchema>;
export type ExpertPayout = typeof expertPayouts.$inferSelect;
export type InsertExpertPayout = z.infer<typeof insertExpertPayoutSchema>;

// ============================================
// REVENUE SPLITS & INCOME STREAMS
// ============================================

// Revenue split configuration - defines how revenue is split between platform, providers, and experts
export const revenueSplitTypes = ["service_booking", "template_sale", "affiliate_commission", "tip", "referral_bonus"] as const;
export type RevenueSplitType = typeof revenueSplitTypes[number];

export const revenueSplits = pgTable("revenue_splits", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  type: varchar("type", { length: 50 }).notNull(), // service_booking, template_sale, affiliate_commission, tip, referral_bonus
  platformPercentage: decimal("platform_percentage", { precision: 5, scale: 2 }).notNull().default("15.00"), // Platform's cut
  expertPercentage: decimal("expert_percentage", { precision: 5, scale: 2 }).notNull().default("85.00"), // Expert's cut
  providerPercentage: decimal("provider_percentage", { precision: 5, scale: 2 }).default("0.00"), // Provider's cut (for affiliate bookings)
  description: text("description"),
  isActive: boolean("is_active").default(true),
  effectiveFrom: timestamp("effective_from").defaultNow(),
  effectiveUntil: timestamp("effective_until"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Expert tips - travelers can tip experts after service
export const expertTips = pgTable("expert_tips", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).unique(),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  bookingId: varchar("booking_id").references(() => serviceBookings.id, { onDelete: "set null" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("USD"),
  message: text("message"), // Optional thank you message
  isAnonymous: boolean("is_anonymous").default(false),
  platformFee: decimal("platform_fee", { precision: 10, scale: 2 }).default("0.00"),
  expertAmount: decimal("expert_amount", { precision: 10, scale: 2 }), // Amount after platform fee
  status: varchar("status", { length: 20 }).default("pending"), // pending, completed, refunded
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Expert referrals - track expert-to-expert referrals
export const expertReferrals = pgTable("expert_referrals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  referrerId: varchar("referrer_id").notNull().references(() => users.id, { onDelete: "cascade" }), // Expert who referred
  referredId: varchar("referred_id").notNull().references(() => users.id, { onDelete: "cascade" }), // New expert who signed up
  referralCode: varchar("referral_code", { length: 50 }),
  status: varchar("status", { length: 20 }).default("pending"), // pending, qualified, paid
  bonusAmount: decimal("bonus_amount", { precision: 10, scale: 2 }).default("50.00"), // Referral bonus
  qualifiedAt: timestamp("qualified_at"), // When referral completed qualification (e.g., first booking)
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Affiliate earnings breakdown - detailed tracking for affiliate commissions
export const affiliateEarnings = pgTable("affiliate_earnings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clickId: varchar("click_id").references(() => affiliateClicks.id, { onDelete: "set null" }),
  partnerId: varchar("partner_id").references(() => affiliatePartners.id, { onDelete: "set null" }),
  expertId: varchar("expert_id").references(() => users.id, { onDelete: "cascade" }),
  bookingAmount: decimal("booking_amount", { precision: 10, scale: 2 }).notNull(), // Total booking value
  commissionRate: decimal("commission_rate", { precision: 5, scale: 2 }).notNull(), // Partner's commission %
  totalCommission: decimal("total_commission", { precision: 10, scale: 2 }).notNull(), // Total commission earned
  platformShare: decimal("platform_share", { precision: 10, scale: 2 }).notNull(), // Platform's cut
  expertShare: decimal("expert_share", { precision: 10, scale: 2 }).notNull(), // Expert's cut
  providerShare: decimal("provider_share", { precision: 10, scale: 2 }).default("0.00"), // Provider's cut if applicable
  currency: varchar("currency", { length: 10 }).default("USD"),
  status: varchar("status", { length: 20 }).default("pending"), // pending, confirmed, paid
  partnerReferenceId: varchar("partner_reference_id", { length: 255 }), // Partner's own booking/transaction ID
  reconciliationStatus: varchar("reconciliation_status", { length: 20 }).default("unmatched"), // unmatched | matched | disputed | written_off
  reconciledAt: timestamp("reconciled_at"),
  reconciliationNotes: text("reconciliation_notes"),
  externalReportData: jsonb("external_report_data"), // Raw line from partner report
  // Migration 288, ledger `2026-09-05-affiliate-subid-live`. The reconciliation matcher LINKS an
  // adopted commission to the booking request its sub_id names, and to that request's trip — so a
  // partner-reported commission is answerable to a plan, not only to a jsonb blob. Both additive
  // NULLABLE with NO CHECK (publish-trap posture). Written ONLY by
  // `affiliate-reconciliation.service.ts` on an EXACT token match (detection, §17 — never a guess,
  // never an amount change). NULL = this earning was never matched by token, a finished answer.
  bookingRequestId: varchar("booking_request_id")
    .references(() => affiliateBookingRequests.id, { onDelete: "set null" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  contentTrackingNumber: varchar("content_tracking_number", { length: 25 }), // Links to content_registry
  confirmedAt: timestamp("confirmed_at"),
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Insert schemas for income stream tables
export const insertRevenueSplitSchema = createInsertSchema(revenueSplits).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertExpertTipSchema = createInsertSchema(expertTips).omit({
  id: true,
  platformFee: true,
  expertAmount: true,
  status: true,
  createdAt: true,
});

export const insertExpertReferralSchema = createInsertSchema(expertReferrals).omit({
  id: true,
  status: true,
  qualifiedAt: true,
  paidAt: true,
  createdAt: true,
});

export const insertAffiliateEarningSchema = createInsertSchema(affiliateEarnings).omit({
  id: true,
  status: true,
  confirmedAt: true,
  paidAt: true,
  createdAt: true,
});

// Types for income stream tables
export type RevenueSplit = typeof revenueSplits.$inferSelect;
export type InsertRevenueSplit = z.infer<typeof insertRevenueSplitSchema>;
export type ExpertTip = typeof expertTips.$inferSelect;
export type InsertExpertTip = z.infer<typeof insertExpertTipSchema>;
export type ExpertReferral = typeof expertReferrals.$inferSelect;
export type InsertExpertReferral = z.infer<typeof insertExpertReferralSchema>;
export type AffiliateEarning = typeof affiliateEarnings.$inferSelect;
export type InsertAffiliateEarning = z.infer<typeof insertAffiliateEarningSchema>;

// === Provider Earnings & Payouts ===

// Provider earnings ledger - tracks all provider income
export const providerEarnings = pgTable("provider_earnings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // service_booking, refund, adjustment
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).default("USD"),
  sourceType: varchar("source_type", { length: 50 }), // booking, refund
  sourceId: varchar("source_id"), // Reference to booking or other source
  trackingNumber: varchar("tracking_number", { length: 20 }), // Link to content registry
  description: text("description"),
  status: varchar("status", { length: 20 }).default("held"), // escrow: held, releasable, paid_out, reversed (migration 112)
  disputeState: varchar("dispute_state", { length: 20 }).default("none"), // none, open (blocks release; admin-resolved) — escrow spine
  availableAt: timestamp("available_at"), // clearance deadline: held → releasable when now >= available_at (Phase 2 job)
  paidAt: timestamp("paid_at"),
  payoutId: varchar("payout_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Migration 203 (task 1091): the completion mint's race guard — one booking-mint row per
  // booking; the mint INSERTs with ON CONFLICT DO NOTHING against this index. Declared here
  // AND in migration SQL (publish-trap rule).
  // amount >= 0: only the one original positive completion-mint row is unique; negative
  // compensation/clawback rows sharing the same source identity stay insertable.
  bookingMintUniq: uniqueIndex("provider_earnings_booking_mint_uniq")
    .on(table.sourceId)
    .where(sql`source_type = 'booking' AND amount >= 0`),
}));

// Provider payouts - tracks payout requests
export const providerPayouts = pgTable("provider_payouts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).default("USD"),
  payoutMethod: varchar("payout_method", { length: 50 }), // bank_transfer, paypal, stripe
  status: varchar("status", { length: 20 }).default("pending"), // pending, processing, completed, failed
  payoutReference: varchar("payout_reference", { length: 100 }), // External reference
  notes: text("notes"),
  requestedAt: timestamp("requested_at").defaultNow(),
  processedAt: timestamp("processed_at"),
  completedAt: timestamp("completed_at"),
});

export const insertProviderEarningSchema = createInsertSchema(providerEarnings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertProviderPayoutSchema = createInsertSchema(providerPayouts).omit({
  id: true,
  requestedAt: true,
});

export type ProviderEarning = typeof providerEarnings.$inferSelect;
export type InsertProviderEarning = z.infer<typeof insertProviderEarningSchema>;
export type ProviderPayout = typeof providerPayouts.$inferSelect;
export type InsertProviderPayout = z.infer<typeof insertProviderPayoutSchema>;

// === Platform Settings (key-value config store) ===
// NOTE: This table exists in production with 13 rows of live configuration
// (commission rate ranges, feature flags, support_email, timezone, etc.).
// platformSettings (key/value shape) — removed. The live table uses setting_key/setting_value
// columns (see platformSettingsTable below). commission.ts reads via raw SQL; no ORM access.

// === Platform Revenue Tracking ===

// Revenue source types for platform earnings
export const revenueSourceTypes = ["booking_commission", "template_commission", "affiliate_commission", "tip_commission", "subscription", "advertising", "premium_listing", "other"] as const;
export type RevenueSourceType = typeof revenueSourceTypes[number];

// Platform revenue - consolidated platform earnings linked to content tracking
export const platformRevenue = pgTable("platform_revenue", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sourceType: varchar("source_type", { length: 50 }).notNull(), // booking_commission, template_commission, etc.
  sourceId: varchar("source_id"), // Reference to booking, template purchase, etc.
  trackingNumber: varchar("tracking_number", { length: 20 }), // Link to content registry
  
  // Revenue amounts
  grossAmount: decimal("gross_amount", { precision: 10, scale: 2 }).notNull(), // Total transaction value
  platformFee: decimal("platform_fee", { precision: 10, scale: 2 }).notNull(), // Platform's cut
  netAmount: decimal("net_amount", { precision: 10, scale: 2 }).notNull(), // Amount after processing fees
  processingFees: decimal("processing_fees", { precision: 10, scale: 2 }).default("0"), // Payment processor fees
  
  currency: varchar("currency", { length: 3 }).default("USD"),
  
  // Stakeholder breakdown
  expertId: varchar("expert_id").references(() => users.id, { onDelete: "set null" }),
  expertEarnings: decimal("expert_earnings", { precision: 10, scale: 2 }).default("0"),
  providerId: varchar("provider_id").references(() => users.id, { onDelete: "set null" }),
  providerEarnings: decimal("provider_earnings", { precision: 10, scale: 2 }).default("0"),
  
  // Metadata
  description: text("description"),
  metadata: jsonb("metadata").default({}),
  
  // Status and timing
  status: varchar("status", { length: 20 }).default("recorded"), // recorded, reconciled, disputed
  transactionDate: timestamp("transaction_date").defaultNow(),
  reconciliationDate: timestamp("reconciliation_date"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Migration 203 (task 1091): completion-mint race guard — see provider_earnings twin.
  // gross_amount >= 0: only the original completion-mint row is unique; negative reversal
  // compensation rows (reversePlatformRevenueForBooking) share the same identity and stay free.
  bookingMintUniq: uniqueIndex("platform_revenue_booking_mint_uniq")
    .on(table.sourceId)
    .where(sql`source_type = 'booking_commission' AND gross_amount >= 0`),
  // Migration 244 (task 1573): webhook concurrency guard — prevents two copies of the same
  // Stripe payment_intent.succeeded event from writing duplicate revenue rows when they arrive
  // ~150 ms apart (both pass the read-then-write hasPaymentIntentRevenue check before either
  // commits). The expression index on the JSONB field is partial so only PI-keyed rows are
  // constrained; affiliate, manual-credit, and reversal rows are unaffected.
  paymentIntentUniq: uniqueIndex("platform_revenue_payment_intent_uniq")
    .on(sql`(metadata->>'paymentIntentId')`)
    .where(sql`metadata->>'paymentIntentId' IS NOT NULL AND metadata->>'paymentIntentId' <> ''`),
}));

// Daily revenue summary for dashboard analytics
export const dailyRevenueSummary = pgTable("daily_revenue_summary", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  date: date("date").notNull().unique(),
  
  // Platform totals
  totalGross: decimal("total_gross", { precision: 12, scale: 2 }).default("0"),
  totalPlatformFee: decimal("total_platform_fee", { precision: 12, scale: 2 }).default("0"),
  totalProcessingFees: decimal("total_processing_fees", { precision: 12, scale: 2 }).default("0"),
  totalNet: decimal("total_net", { precision: 12, scale: 2 }).default("0"),
  
  // Breakdown by source
  bookingRevenue: decimal("booking_revenue", { precision: 12, scale: 2 }).default("0"),
  templateRevenue: decimal("template_revenue", { precision: 12, scale: 2 }).default("0"),
  affiliateRevenue: decimal("affiliate_revenue", { precision: 12, scale: 2 }).default("0"),
  tipRevenue: decimal("tip_revenue", { precision: 12, scale: 2 }).default("0"),
  otherRevenue: decimal("other_revenue", { precision: 12, scale: 2 }).default("0"),
  
  // Stakeholder payouts
  totalExpertEarnings: decimal("total_expert_earnings", { precision: 12, scale: 2 }).default("0"),
  totalProviderEarnings: decimal("total_provider_earnings", { precision: 12, scale: 2 }).default("0"),
  
  // Transaction counts
  transactionCount: integer("transaction_count").default(0),
  bookingCount: integer("booking_count").default(0),
  templateSalesCount: integer("template_sales_count").default(0),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertPlatformRevenueSchema = createInsertSchema(platformRevenue).omit({
  id: true,
  createdAt: true,
});

export const insertDailyRevenueSummarySchema = createInsertSchema(dailyRevenueSummary).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type PlatformRevenue = typeof platformRevenue.$inferSelect;
export type InsertPlatformRevenue = z.infer<typeof insertPlatformRevenueSchema>;
export type DailyRevenueSummary = typeof dailyRevenueSummary.$inferSelect;
export type InsertDailyRevenueSummary = z.infer<typeof insertDailyRevenueSummarySchema>;

// === Security & Audit Logging ===

export const accessAuditLogs = pgTable("access_audit_logs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  actorId: varchar("actor_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  actorRole: varchar("actor_role", { length: 30 }).notNull(),
  action: varchar("action", { length: 50 }).notNull(), // view_profile, view_booking, access_chat, etc.
  resourceType: varchar("resource_type", { length: 50 }).notNull(), // user, booking, chat, etc.
  resourceId: varchar("resource_id"), // ID of the accessed resource
  targetUserId: varchar("target_user_id").references(() => users.id, { onDelete: "set null" }), // Whose data was accessed
  metadata: jsonb("metadata").default({}), // Additional context
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAccessAuditLogSchema = createInsertSchema(accessAuditLogs).omit({
  id: true,
  createdAt: true,
});

export type AccessAuditLog = typeof accessAuditLogs.$inferSelect;
export type InsertAccessAuditLog = z.infer<typeof insertAccessAuditLogSchema>;

// === Content Tracking System ===

// Content types enum for the registry
export const contentTypeEnum = pgEnum("content_type", [
  "trip",
  "itinerary",
  "service",
  "review",
  "chat_message",
  "expert_profile",
  "provider_profile",
  "template",
  "booking",
  "vendor",
  "experience",
  "custom_venue",
  "contract",
  "media",
  "tip",
  "affiliate_product",
  "dmo_content",
  "other"
]);

// Content status enum
export const contentStatusEnum = pgEnum("content_status", [
  "draft",
  "pending_review",
  "published",
  "flagged",
  "under_review",
  "suspended",
  "archived",
  "deleted"
]);

// Content Registry - Central tracking of all platform content
export const contentRegistry = pgTable("content_registry", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number", { length: 20 }).notNull().unique(), // TRV-YYYYMM-XXXXX format
  contentType: contentTypeEnum("content_type").notNull(),
  contentId: varchar("content_id").notNull(), // ID in the source table
  ownerId: varchar("owner_id").references(() => users.id, { onDelete: "set null" }),
  status: contentStatusEnum("status").default("published"),
  title: text("title"), // Summary/title for quick reference
  description: text("description"), // Brief description
  metadata: jsonb("metadata").default({}), // Flexible metadata storage
  viewCount: integer("view_count").default(0),
  engagementScore: integer("engagement_score").default(0),
  lastViewedAt: timestamp("last_viewed_at"),
  publishedAt: timestamp("published_at"),
  flaggedAt: timestamp("flagged_at"),
  flagReason: text("flag_reason"),
  flaggedBy: varchar("flagged_by").references(() => users.id, { onDelete: "set null" }),
  moderatorId: varchar("moderator_id").references(() => users.id, { onDelete: "set null" }),
  moderatorNotes: text("moderator_notes"),
  moderatedAt: timestamp("moderated_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Content Invoices - Links content to billing/invoices
export const contentInvoices = pgTable("content_invoices", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  invoiceNumber: varchar("invoice_number", { length: 20 }).notNull().unique(), // INV-YYYYMM-XXXXX format
  trackingNumber: varchar("tracking_number").notNull().references(() => contentRegistry.trackingNumber, { onDelete: "cascade" }),
  customerId: varchar("customer_id").references(() => users.id, { onDelete: "set null" }),
  providerId: varchar("provider_id").references(() => users.id, { onDelete: "set null" }),
  invoiceType: varchar("invoice_type", { length: 30 }).notNull(), // booking, service, template_purchase, subscription, etc.
  amount: integer("amount").notNull(), // Amount in cents
  currency: varchar("currency", { length: 3 }).default("USD"),
  status: varchar("status", { length: 20 }).default("pending"), // pending, paid, cancelled, refunded
  taxAmount: integer("tax_amount").default(0),
  discountAmount: integer("discount_amount").default(0),
  totalAmount: integer("total_amount").notNull(),
  paymentMethod: varchar("payment_method", { length: 30 }),
  paymentReference: varchar("payment_reference"),
  notes: text("notes"),
  dueDate: timestamp("due_date"),
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Content Version History - Track changes to content
export const contentVersions = pgTable("content_versions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number").notNull().references(() => contentRegistry.trackingNumber, { onDelete: "cascade" }),
  version: integer("version").notNull().default(1),
  changeType: varchar("change_type", { length: 20 }).notNull(), // created, updated, status_change, moderation
  changedBy: varchar("changed_by").references(() => users.id, { onDelete: "set null" }),
  previousData: jsonb("previous_data"), // Snapshot of previous state
  newData: jsonb("new_data"), // Snapshot of new state
  changeReason: text("change_reason"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Content Flags - Reports/flags on content
export const contentFlags = pgTable("content_flags", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number").notNull().references(() => contentRegistry.trackingNumber, { onDelete: "cascade" }),
  reporterId: varchar("reporter_id").references(() => users.id, { onDelete: "set null" }),
  flagType: varchar("flag_type", { length: 30 }).notNull(), // inappropriate, spam, misleading, copyright, safety, other
  severity: varchar("severity", { length: 10 }).default("medium"), // low, medium, high, critical
  description: text("description"),
  evidence: jsonb("evidence").default([]), // Screenshots, links, etc.
  status: varchar("status", { length: 20 }).default("pending"), // pending, investigating, resolved, dismissed
  resolution: text("resolution"),
  resolvedBy: varchar("resolved_by").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Content Analytics - Aggregate performance metrics
export const contentAnalytics = pgTable("content_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trackingNumber: varchar("tracking_number").notNull().references(() => contentRegistry.trackingNumber, { onDelete: "cascade" }),
  date: timestamp("date").notNull(), // Date for daily aggregation
  views: integer("views").default(0),
  uniqueViews: integer("unique_views").default(0),
  clicks: integer("clicks").default(0),
  shares: integer("shares").default(0),
  bookmarks: integer("bookmarks").default(0),
  conversions: integer("conversions").default(0), // E.g., bookings made
  revenue: integer("revenue").default(0), // Revenue generated in cents
  avgTimeSpent: integer("avg_time_spent").default(0), // Seconds
  bounceRate: integer("bounce_rate").default(0), // Percentage * 100
  createdAt: timestamp("created_at").defaultNow(),
});

// Content Impressions - one row per card scrolled into view on the feed
// (analytics-only, fire-and-forget writes; written by POST /api/tracking/impression).
// Table created by migration 082, completed by migration 116 (session_id NOT NULL +
// unique dedup index on (session_id, content_type, content_id)).
export const contentImpressions = pgTable("content_impressions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  contentType: varchar("content_type", { length: 50 }).notNull(), // gem | expert | provider_service | affiliate_product | event | ...
  contentId: varchar("content_id", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }),
  cardPosition: integer("card_position"), // slot position in the feed/grid (1-indexed)
  sessionId: varchar("session_id", { length: 255 }).notNull(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }), // opportunistic — feed is public
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  // Partial indexes for feed analytics queries (user and city breakdowns).
  // Declared here — drizzle push drops indexes absent from this file on publish.
  //
  // NOTE: uq_ci_session_content and content_impressions_session_dedup (both UNIQUE on
  // (session_id, content_type, content_id)) are intentionally NOT declared here.
  // Migration 116 creates uq_ci_session_content inside a guard that degrades to a plain
  // (non-unique) index when duplicate rows already exist, so on such a database the live
  // index is not unique and declaring it UNIQUE would make drizzle push fail. Both
  // content_impressions unique indexes are analytics-only (no money semantics) and are
  // documented as intentionally unmanaged in scripts/preflight-prod-unique-indexes.cjs.
  index("idx_ci_city").on(table.city, table.createdAt.desc()).where(sql`city IS NOT NULL`),
  index("idx_ci_user").on(table.userId, table.createdAt.desc()).where(sql`user_id IS NOT NULL`),
  index("idx_ci_dedup_user_session")
    .on(table.contentType, table.contentId, table.userId, table.sessionId)
    .where(sql`user_id IS NOT NULL AND session_id IS NOT NULL`),
]);

// AI Usage Logs - Track API calls and costs for all AI providers
export const aiUsageLogs = pgTable("ai_usage_logs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  provider: varchar("provider", { length: 20 }).notNull(), // grok, anthropic, openai
  model: varchar("model", { length: 50 }).notNull(), // grok-2, claude-3-sonnet, etc.
  operation: varchar("operation", { length: 50 }).notNull(), // city_intelligence, expert_match, chat, etc.
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  totalTokens: integer("total_tokens").notNull().default(0),
  estimatedCostCents: integer("estimated_cost_cents").notNull().default(0), // Cost in cents for precision
  inputCostPerMillion: integer("input_cost_per_million").default(0), // Rate used in cents
  outputCostPerMillion: integer("output_cost_per_million").default(0), // Rate used in cents
  responseTimeMs: integer("response_time_ms").default(0),
  success: boolean("success").default(true),
  errorMessage: text("error_message"),
  metadata: jsonb("metadata").default({}), // Additional context (city, request type, etc.)
  createdAt: timestamp("created_at").defaultNow(),
});

// External API Usage Logs - Track API calls and costs for non-AI providers (Amadeus, etc.)
export const apiUsageLogs = pgTable("api_usage_logs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  provider: varchar("provider", { length: 30 }).notNull(), // amadeus, viator, fever, serp, etc.
  endpoint: varchar("endpoint", { length: 100 }).notNull(), // flight_search, hotel_search, poi, etc.
  operation: varchar("operation", { length: 50 }).notNull(), // search, get, list, etc.
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  requestCount: integer("request_count").notNull().default(1), // Number of API calls (usually 1)
  estimatedCostCents: integer("estimated_cost_cents").notNull().default(0), // Cost in cents
  costPerCallCents: integer("cost_per_call_cents").default(0), // Rate used in cents (e.g., 0.3 cents = $0.003)
  responseTimeMs: integer("response_time_ms").default(0),
  success: boolean("success").default(true),
  errorMessage: text("error_message"),
  resultCount: integer("result_count").default(0), // Number of results returned
  metadata: jsonb("metadata").default({}), // Additional context (city, search params, etc.)
  createdAt: timestamp("created_at").defaultNow(),
});

// Tracking number sequences for generating unique IDs
export const trackingSequences = pgTable("tracking_sequences", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  prefix: varchar("prefix", { length: 10 }).notNull(), // TRV, INV, etc.
  yearMonth: varchar("year_month", { length: 6 }).notNull(), // YYYYMM
  lastNumber: integer("last_number").default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  prefixYearMonthUnique: unique().on(table.prefix, table.yearMonth),
}));

// Schema exports
export const insertContentRegistrySchema = createInsertSchema(contentRegistry).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertContentInvoiceSchema = createInsertSchema(contentInvoices).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertContentVersionSchema = createInsertSchema(contentVersions).omit({
  id: true,
  createdAt: true,
});

export const insertContentFlagSchema = createInsertSchema(contentFlags).omit({
  id: true,
  createdAt: true,
});

export const insertContentAnalyticsSchema = createInsertSchema(contentAnalytics).omit({
  id: true,
  createdAt: true,
});

export const insertContentImpressionSchema = createInsertSchema(contentImpressions).omit({
  id: true,
  createdAt: true,
});

// AI Usage schema exports
export const insertAiUsageLogSchema = createInsertSchema(aiUsageLogs).omit({
  id: true,
  createdAt: true,
});

// Type exports
export type ContentRegistry = typeof contentRegistry.$inferSelect;
export type InsertContentRegistry = z.infer<typeof insertContentRegistrySchema>;
export type ContentInvoice = typeof contentInvoices.$inferSelect;
export type InsertContentInvoice = z.infer<typeof insertContentInvoiceSchema>;
export type ContentVersion = typeof contentVersions.$inferSelect;
export type InsertContentVersion = z.infer<typeof insertContentVersionSchema>;
export type ContentFlag = typeof contentFlags.$inferSelect;
export type InsertContentFlag = z.infer<typeof insertContentFlagSchema>;
export type ContentAnalytics = typeof contentAnalytics.$inferSelect;
export type InsertContentAnalytics = z.infer<typeof insertContentAnalyticsSchema>;
export type ContentImpression = typeof contentImpressions.$inferSelect;
export type InsertContentImpression = z.infer<typeof insertContentImpressionSchema>;
export type TrackingSequence = typeof trackingSequences.$inferSelect;
export type AiUsageLog = typeof aiUsageLogs.$inferSelect;
export type InsertAiUsageLog = z.infer<typeof insertAiUsageLogSchema>;

// === Service Recommendation Engine ===
// Powered by TravelPulse trend analysis for users, experts, and providers

export const recommendationTypeEnum = ["user", "expert", "provider"] as const;
export const recommendationStatusEnum = ["active", "dismissed", "converted", "expired"] as const;
export const demandLevelEnum = ["low", "moderate", "high", "very_high", "trending"] as const;

// Service demand signals derived from TravelPulse trends
export const serviceDemandSignals = pgTable("service_demand_signals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  serviceType: varchar("service_type", { length: 100 }).notNull(), // e.g., "food_tour", "airport_transfer", "photography"
  categorySlug: varchar("category_slug", { length: 100 }), // Links to expert/provider categories
  demandLevel: varchar("demand_level", { length: 20 }).notNull().$type<typeof demandLevelEnum[number]>(),
  demandScore: integer("demand_score").notNull().default(0), // 0-1000
  trendDirection: varchar("trend_direction", { length: 10 }).$type<"up" | "down" | "stable">().default("stable"),
  trendVelocity: integer("trend_velocity").default(0), // Rate of change
  searchVolume: integer("search_volume").default(0), // Estimated searches
  supplyGap: integer("supply_gap").default(0), // Demand - Supply score
  averagePrice: decimal("average_price", { precision: 10, scale: 2 }),
  priceTrend: varchar("price_trend", { length: 10 }).$type<"rising" | "falling" | "stable">(),
  seasonalPeak: jsonb("seasonal_peak").default([]), // Months with peak demand
  triggerEvents: jsonb("trigger_events").default([]), // Events driving demand
  relatedTrends: jsonb("related_trends").default([]), // Related TravelPulse trends
  dataSource: varchar("data_source", { length: 50 }).default("travelpulse"), // travelpulse, user_behavior, booking_data
  confidenceScore: integer("confidence_score").default(80), // 0-100
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Recommendations generated for users, experts, and providers
export const serviceRecommendations = pgTable("service_recommendations", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  targetType: varchar("target_type", { length: 20 }).notNull().$type<typeof recommendationTypeEnum[number]>(),
  targetId: varchar("target_id"), // userId, expertId, or providerId (null for general recommendations)
  demandSignalId: varchar("demand_signal_id").references(() => serviceDemandSignals.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  serviceType: varchar("service_type", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  opportunityScore: integer("opportunity_score").notNull().default(0), // 0-100
  potentialRevenue: decimal("potential_revenue", { precision: 10, scale: 2 }), // Estimated revenue
  competitionLevel: varchar("competition_level", { length: 20 }).$type<"low" | "medium" | "high">(),
  actionItems: jsonb("action_items").default([]), // Steps to capitalize
  supportingData: jsonb("supporting_data").default({}), // TravelPulse data supporting the recommendation
  status: varchar("status", { length: 20 }).notNull().default("active").$type<typeof recommendationStatusEnum[number]>(),
  dismissedAt: timestamp("dismissed_at"),
  convertedAt: timestamp("converted_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Track which recommendations were acted upon (for ML improvement)
export const recommendationConversions = pgTable("recommendation_conversions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  recommendationId: varchar("recommendation_id").notNull().references(() => serviceRecommendations.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  conversionType: varchar("conversion_type", { length: 50 }).notNull(), // service_created, booking_made, template_used
  resultId: varchar("result_id"), // ID of the created service/booking
  revenueGenerated: decimal("revenue_generated", { precision: 10, scale: 2 }),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

// Service gap analysis - what's missing in a market
export const serviceGapAnalysis = pgTable("service_gap_analysis", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  serviceType: varchar("service_type", { length: 100 }).notNull(),
  currentSupplyCount: integer("current_supply_count").default(0), // Number of providers offering this
  estimatedDemand: integer("estimated_demand").default(0), // Based on TravelPulse
  gapScore: integer("gap_score").notNull().default(0), // 0-100, higher = bigger gap
  priceRangeGap: jsonb("price_range_gap").default({}), // { budget: 0, midrange: 50, luxury: 80 }
  qualityGap: integer("quality_gap").default(0), // Average rating vs benchmark
  availabilityGap: integer("availability_gap").default(0), // Booking availability issues
  languageGaps: jsonb("language_gaps").default([]), // Languages not well served
  specializationGaps: jsonb("specialization_gaps").default([]), // Niches not covered
  competitorAnalysis: jsonb("competitor_analysis").default({}),
  opportunityDescription: text("opportunity_description"),
  recommendedActions: jsonb("recommended_actions").default([]),
  lastAnalyzedAt: timestamp("last_analyzed_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Seasonal opportunity calendar for proactive recommendations
export const seasonalOpportunities = pgTable("seasonal_opportunities", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  month: integer("month").notNull(), // 1-12
  serviceType: varchar("service_type", { length: 100 }).notNull(),
  opportunityType: varchar("opportunity_type", { length: 50 }).notNull(), // peak_demand, event_driven, weather_optimal
  eventName: varchar("event_name", { length: 255 }), // If event-driven
  demandMultiplier: decimal("demand_multiplier", { precision: 4, scale: 2 }).default("1.0"), // 1.5x, 2x demand
  pricingOpportunity: varchar("pricing_opportunity", { length: 20 }).$type<"premium" | "normal" | "discount">(),
  leadTimeWeeks: integer("lead_time_weeks").default(4), // How early to prepare
  preparationTips: jsonb("preparation_tips").default([]),
  historicalPerformance: jsonb("historical_performance").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Indexes for efficient queries
// CREATE INDEX idx_demand_signals_city ON service_demand_signals(city);
// CREATE INDEX idx_demand_signals_type ON service_demand_signals(service_type);
// CREATE INDEX idx_recommendations_target ON service_recommendations(target_type, target_id);
// CREATE INDEX idx_gap_analysis_city ON service_gap_analysis(city);

// Service Recommendation Engine schemas and types
export const insertServiceDemandSignalSchema = createInsertSchema(serviceDemandSignals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertServiceRecommendationSchema = createInsertSchema(serviceRecommendations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertRecommendationConversionSchema = createInsertSchema(recommendationConversions).omit({
  id: true,
  createdAt: true,
});

export const insertServiceGapAnalysisSchema = createInsertSchema(serviceGapAnalysis).omit({
  id: true,
  createdAt: true,
  lastAnalyzedAt: true,
});

export const insertSeasonalOpportunitySchema = createInsertSchema(seasonalOpportunities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type ServiceDemandSignal = typeof serviceDemandSignals.$inferSelect;
export type InsertServiceDemandSignal = z.infer<typeof insertServiceDemandSignalSchema>;
export type ServiceRecommendation = typeof serviceRecommendations.$inferSelect;
export type InsertServiceRecommendation = z.infer<typeof insertServiceRecommendationSchema>;
export type RecommendationConversion = typeof recommendationConversions.$inferSelect;
export type InsertRecommendationConversion = z.infer<typeof insertRecommendationConversionSchema>;
export type ServiceGapAnalysis = typeof serviceGapAnalysis.$inferSelect;
export type InsertServiceGapAnalysis = z.infer<typeof insertServiceGapAnalysisSchema>;
export type SeasonalOpportunity = typeof seasonalOpportunities.$inferSelect;
export type InsertSeasonalOpportunity = z.infer<typeof insertSeasonalOpportunitySchema>;

// Logistics schemas
export const insertTemporalAnchorSchema = createInsertSchema(temporalAnchors).omit({ id: true, createdAt: true, updatedAt: true });
export const insertDayBoundarySchema = createInsertSchema(dayBoundaries).omit({ id: true, createdAt: true });
export const insertEnergyTrackingSchema = createInsertSchema(energyTracking).omit({ id: true, createdAt: true });

export type TemporalAnchor = typeof temporalAnchors.$inferSelect;
export type InsertTemporalAnchor = z.infer<typeof insertTemporalAnchorSchema>;
export type DayBoundary = typeof dayBoundaries.$inferSelect;
export type InsertDayBoundary = z.infer<typeof insertDayBoundarySchema>;
export type EnergyTracking = typeof energyTracking.$inferSelect;
export type InsertEnergyTracking = z.infer<typeof insertEnergyTrackingSchema>;

// === Expert/Provider Logistics Integration ===

export const providerAvailabilitySchedule = pgTable("provider_availability_schedule", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  dayOfWeek: integer("day_of_week").notNull(),
  startTime: varchar("start_time", { length: 10 }).notNull(),
  endTime: varchar("end_time", { length: 10 }).notNull(),
  isAvailable: boolean("is_available").default(true),
  preferredSlots: jsonb("preferred_slots").default([]).$type<{
    label: string;
    startTime: string;
    endTime: string;
    isPreferred: boolean;
    reason: string;
  }[]>(),
  pricingModifier: integer("pricing_modifier").default(0),
  pricingReason: varchar("pricing_reason", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const providerBlackoutDates = pgTable("provider_blackout_dates", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: varchar("reason", { length: 500 }),
  isRecurring: boolean("is_recurring").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const providerBookingRequests = pgTable("provider_booking_requests", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").references(() => users.id, { onDelete: "set null" }),
  serviceType: varchar("service_type", { length: 100 }).notNull(),
  serviceDescription: text("service_description"),
  requestedDate: date("requested_date").notNull(),
  requestedStartTime: varchar("requested_start_time", { length: 10 }).notNull(),
  requestedEndTime: varchar("requested_end_time", { length: 10 }).notNull(),
  price: decimal("price", { precision: 10, scale: 2 }),
  clientContext: jsonb("client_context").default({}).$type<{
    tripDay: number;
    energyLevel: string;
    priorActivity: string | null;
    nextActivity: string | null;
    clientAvailableFrom: string;
    clientAvailableUntil: string;
    dietaryRestrictions: string[];
    mobilityLevel: string;
    specialNotes: string;
  }>(),
  anchorConstraints: jsonb("anchor_constraints").default([]).$type<{
    anchorType: string;
    time: string;
    constraint: string;
  }[]>(),
  expertNotes: text("expert_notes"),
  status: varchar("status", { length: 30 }).default("pending"),
  counterOffer: jsonb("counter_offer").default(null).$type<{
    newStartTime: string;
    newEndTime: string;
    newPrice: number;
    reason: string;
  } | null>(),
  providerResponse: text("provider_response"),
  respondedAt: timestamp("responded_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const expertVendorCoordination = pgTable("expert_vendor_coordination", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  vendorName: varchar("vendor_name", { length: 255 }).notNull(),
  vendorCategory: varchar("vendor_category", { length: 100 }).notNull(),
  vendorEmail: varchar("vendor_email", { length: 255 }),
  vendorPhone: varchar("vendor_phone", { length: 50 }),
  providerId: varchar("provider_id").references(() => users.id, { onDelete: "set null" }),
  setupTime: varchar("setup_time", { length: 10 }),
  arrivalTime: varchar("arrival_time", { length: 10 }),
  startTime: varchar("start_time", { length: 10 }),
  endTime: varchar("end_time", { length: 10 }),
  serviceDate: date("service_date"),
  status: varchar("status", { length: 30 }).default("pending"),
  contractStatus: varchar("contract_status", { length: 30 }).default("none"),
  depositAmount: decimal("deposit_amount", { precision: 10, scale: 2 }),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }),
  primaryAnchorId: varchar("primary_anchor_id"),
  anchorConstraintNote: text("anchor_constraint_note"),
  notes: text("notes"),
  lastContactedAt: timestamp("last_contacted_at"),
  confirmedAt: timestamp("confirmed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertProviderAvailabilityScheduleSchema = createInsertSchema(providerAvailabilitySchedule).omit({ id: true, createdAt: true, updatedAt: true });
export const insertProviderBlackoutDateSchema = createInsertSchema(providerBlackoutDates).omit({ id: true, createdAt: true });
export const insertProviderBookingRequestSchema = createInsertSchema(providerBookingRequests).omit({ id: true, createdAt: true, updatedAt: true });
export const insertExpertVendorCoordinationSchema = createInsertSchema(expertVendorCoordination).omit({ id: true, createdAt: true, updatedAt: true });

export type ProviderAvailabilitySchedule = typeof providerAvailabilitySchedule.$inferSelect;
export type InsertProviderAvailabilitySchedule = z.infer<typeof insertProviderAvailabilityScheduleSchema>;
export type ProviderBlackoutDate = typeof providerBlackoutDates.$inferSelect;
export type InsertProviderBlackoutDate = z.infer<typeof insertProviderBlackoutDateSchema>;
export type ProviderBookingRequest = typeof providerBookingRequests.$inferSelect;
export type InsertProviderBookingRequest = z.infer<typeof insertProviderBookingRequestSchema>;
export type ExpertVendorCoordination = typeof expertVendorCoordination.$inferSelect;
export type InsertExpertVendorCoordination = z.infer<typeof insertExpertVendorCoordinationSchema>;

// === GROK ANALYTICS & TREND STORAGE TABLES ===

export const expertMatchAnalytics = pgTable("expert_match_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").references(() => users.id, { onDelete: "set null" }),
  matchScore: integer("match_score").notNull(),
  breakdown: jsonb("breakdown").default({}),
  reasoning: text("reasoning"),
  travelerDestination: varchar("traveler_destination", { length: 255 }),
  travelerBudget: decimal("traveler_budget", { precision: 10, scale: 2 }),
  travelerInterests: jsonb("traveler_interests").default([]),
  travelerGroupSize: integer("traveler_group_size"),
  expertSelected: boolean("expert_selected").default(false),
  bookingCompleted: boolean("booking_completed").default(false),
  feedback: jsonb("feedback").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export const destinationSearchPatterns = pgTable("destination_search_patterns", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  searchQuery: varchar("search_query", { length: 500 }),
  searchType: varchar("search_type", { length: 50 }).notNull(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  resultsViewed: integer("results_viewed").default(0),
  itemsClicked: integer("items_clicked").default(0),
  itemSelected: boolean("item_selected").default(false),
  bookingValue: decimal("booking_value", { precision: 10, scale: 2 }),
  dwellTimeSeconds: integer("dwell_time_seconds").default(0),
  date: date("date").notNull(),
  hour: integer("hour"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const destinationMetricsHistory = pgTable("destination_metrics_history", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  metricType: varchar("metric_type", { length: 50 }).notNull(),
  metricValue: decimal("metric_value", { precision: 10, scale: 2 }).notNull(),
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
});

export const insertExpertMatchAnalyticsSchema = createInsertSchema(expertMatchAnalytics).omit({ id: true, createdAt: true });
export const insertDestinationSearchPatternSchema = createInsertSchema(destinationSearchPatterns).omit({ id: true, createdAt: true });
export const insertDestinationMetricsHistorySchema = createInsertSchema(destinationMetricsHistory).omit({ id: true });

export type ExpertMatchAnalytics = typeof expertMatchAnalytics.$inferSelect;
export type InsertExpertMatchAnalytics = z.infer<typeof insertExpertMatchAnalyticsSchema>;
export type DestinationSearchPattern = typeof destinationSearchPatterns.$inferSelect;
export type InsertDestinationSearchPattern = z.infer<typeof insertDestinationSearchPatternSchema>;
export type DestinationMetricsHistory = typeof destinationMetricsHistory.$inferSelect;
export type InsertDestinationMetricsHistory = z.infer<typeof insertDestinationMetricsHistorySchema>;

// === Shareable Itinerary Card System ===

export const transportLegs = pgTable("transport_legs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  // SCOPE (migration 154, §18 L4): a leg is EITHER variant-scoped (the legacy AI-optimizer home)
  // OR trip-scoped (expert-built Workstation trips). Both columns are nullable and the
  // exactly-one-of rule is enforced in the app layer (server/services/trip-transport-legs.service.ts)
  // — deliberately NOT a cross-column DB CHECK, which is the shape that fails Replit's
  // publish-time drizzle-push.
  variantId: varchar("variant_id").references(() => itineraryVariants.id, { onDelete: "cascade" }),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),
  legOrder: integer("leg_order").notNull(),
  fromActivityId: varchar("from_activity_id"),
  fromName: text("from_name").notNull(),
  fromLat: doublePrecision("from_lat").notNull(),
  fromLng: doublePrecision("from_lng").notNull(),
  toActivityId: varchar("to_activity_id"),
  toName: text("to_name").notNull(),
  toLat: doublePrecision("to_lat").notNull(),
  toLng: doublePrecision("to_lng").notNull(),
  distanceMeters: integer("distance_meters").notNull(),
  distanceDisplay: text("distance_display").notNull(),
  recommendedMode: text("recommended_mode").notNull(),
  userSelectedMode: text("user_selected_mode"),
  estimatedDurationMinutes: integer("estimated_duration_minutes").notNull(),
  estimatedCostUsd: doublePrecision("estimated_cost_usd"),
  alternativeModes: jsonb("alternative_modes").$type<{
    mode: string;
    durationMinutes: number;
    costUsd: number | null;
    energyCost: number;
    reason: string;
  }[]>(),
  energyCost: integer("energy_cost").default(0),
  linkedProductId: varchar("linked_product_id"),
  linkedProductUrl: text("linked_product_url"),
  calculatedAt: timestamp("calculated_at").defaultNow(),
  destinationProfile: text("destination_profile"),
  // Expert-stated arrangement facts for a chauffeured leg (migration 154). Only ever what the
  // expert actually wrote (§13); pickupTime is a DISPLAY STRING in v1 — no tz math, never derived
  // from an activity start time. NOT a booking record: booked-ride state still derives from
  // transport_booking_options.
  pickupPoint: text("pickup_point"),
  pickupTime: text("pickup_time"),
  // Proposal lifecycle for trip-scoped legs: 'proposed' (engine-computed, expert-only) →
  // 'confirmed' (expert-confirmed; the ONLY state traveler surfaces render). NULL = legacy
  // variant leg, grandfathered. DB CHECK (migration 154) allows NULL.
  proposalStatus: varchar("proposal_status", { length: 20 }),
  // Migration 348 (work plan L1-1). All nullable, no DEFAULT/CHECK/index/FK, no backfill.
  // R-ay: the author's tip, plain text <=140 chars (app-enforced); written only by the trip author or a
  // write-status advisor; cloned with the leg; never rewritten by the engine. NULL = no tip.
  authorTip: text("author_tip"),
  // R-az: "via host pickup" — a provider_services id (no FK). Admitted only for a pickup-capable
  // listing the provider has confirmed (`legPickupRefusal`). NULL = no host pickup.
  pickupProviderServiceId: varchar("pickup_provider_service_id"),
  // R-bf: stamped when the author / a write-status advisor confirms the leg. NULL = never checked.
  checkedBy: varchar("checked_by"),
  checkedAt: timestamp("checked_at"),
  // R-ba: `author_pick` | `rerouted_for_stay` on a buyer's copy (writers: L1-3/L1-4). NULL = not a copy.
  origin: varchar("origin", { length: 30 }),
  // R-bb: `ok` | `changed` | `broken` from the re-check job (writer: L1-5). NULL = never re-checked.
  legCheckStatus: varchar("leg_check_status", { length: 20 }),
  legCheckedAt: timestamp("leg_checked_at"),
  // Migration 350 (ledger `2026-10-04-leg-google-coords`; LD 57 extends to transport_legs): `google` when
  // a from/to point on this leg came from a Google Places location fact, and that fact's fetch time.
  // Writer: the stay re-route. NULL = no Google coordinate recorded on the leg.
  coordSource: varchar("coord_source", { length: 20 }),
  coordFetchedAt: timestamp("coord_fetched_at"),
  // TC-3a (migration 368): a SUPERSEDED leg — kept, hidden, never deleted. Set with `proposal_status` NULL
  // (which every trip reader already skips). `superseded_by_item_id` names the ride item that replaced it,
  // so removing the ride restores exactly the legs it superseded; NULL there with `superseded_at` set =
  // superseded by the engine's re-route of a legacy leg (P0 ruling 7) — never restored. Nullable, no
  // DEFAULT/CHECK/index/FK.
  supersededAt: timestamp("superseded_at"),
  supersededByItemId: varchar("superseded_by_item_id"),
  // Migration 357 (ledger `2026-10-07-step9a-routing-engine`, step 9a ruling 3): the routing source that
  // computed this leg — `google_routes` | `osrm` | `stub`. NULL = not a routing-engine leg. A traveler sees an
  // engine leg only on a plan that passes `planGetsRoutedLegs`; a confirmed leg for the pair wins.
  source: varchar("source", { length: 30 }),
  // Migration 386 (ledger `2026-10-16-9b-b-legs-off-google`; 9b spec ED2): the departure this leg was routed for,
  // plan-timezone wall-clock "HH:MM", verbatim. One writer, the routing engine. NULL = not recorded. Nullable, no
  // DEFAULT/CHECK/index/FK.
  routedDepartureLocal: text("routed_departure_local"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const sharedItineraries = pgTable("shared_itineraries", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  shareToken: varchar("share_token").notNull().unique(),
  variantId: varchar("variant_id").notNull().references(() => itineraryVariants.id, { onDelete: "cascade" }),
  sharedByUserId: varchar("shared_by_user_id").notNull().references(() => users.id),
  sharedWithUserId: varchar("shared_with_user_id").references(() => users.id),
  permissions: varchar("permissions", { length: 20 }).notNull().default("view"),
  expertStatus: varchar("expert_status", { length: 30 }).default("pending"),
  expertNotes: text("expert_notes"),
  expertDiff: jsonb("expert_diff").$type<{
    activityDiffs: Record<string, { name?: string; startTime?: string; note?: string; originalName: string; originalStartTime?: string }>;
    transportDiffs: Record<string, { originalMode: string; newMode: string; legOrder: number }>;
    submittedAt: string;
  }>(),
  transportPreferences: jsonb("transport_preferences").$type<{
    defaultMode: string;
    avoidModes: string[];
    prioritize: "time" | "cost" | "comfort" | "scenic";
    maxWalkMinutes: number;
    accessibility: boolean;
  }>(),
  viewCount: integer("view_count").default(0),
  lastViewedAt: timestamp("last_viewed_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const mapsExportCache = pgTable("maps_export_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  variantId: varchar("variant_id").notNull().references(() => itineraryVariants.id, { onDelete: "cascade" }),
  kmlContent: text("kml_content"),
  gpxContent: text("gpx_content"),
  geoJsonContent: jsonb("geo_json_content"),
  googleMapsUrls: jsonb("google_maps_urls").$type<Record<number, string>>(),
  appleMapsUrls: jsonb("apple_maps_urls").$type<Record<number, string>>(),
  appleMapsWebUrls: jsonb("apple_maps_web_urls").$type<Record<number, string>>(),
  generatedAt: timestamp("generated_at").defaultNow(),
  transportLegsHash: text("transport_legs_hash"),
});

// Transport Booking Options (choices for booking a specific leg or multi-day pass)
export const transportBookingOptions = pgTable("transport_booking_options", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),

  // Which transport leg (or trip for multi-day pass)
  transportLegId: varchar("transport_leg_id").references(() => transportLegs.id, { onDelete: "cascade" }),
  variantId: varchar("variant_id").references(() => itineraryVariants.id, { onDelete: "cascade" }),

  // Booking channel and source
  bookingType: text("booking_type").notNull(), // "platform", "affiliate", "deep_link", "info_only"
  source: text("source").notNull(), // "traveloure", "12go", "viator", "uber", "walking", etc.

  // Display information
  title: text("title").notNull(),
  description: text("description"),
  modeType: text("mode_type").notNull(),
  iconType: text("icon_type"),

  // Pricing
  priceDisplay: text("price_display"),
  priceCentsLow: integer("price_cents_low"),
  priceCentsHigh: integer("price_cents_high"),
  pricePerPerson: boolean("price_per_person").default(false),
  currency: text("currency").default("USD"),

  // Timing
  estimatedMinutes: integer("estimated_minutes"),
  estimatedMinutesHigh: integer("estimated_minutes_high"),

  // Provider and external links
  providerId: integer("provider_id"),
  externalUrl: text("external_url"),
  affiliateCode: text("affiliate_code"),
  deepLinkScheme: text("deep_link_scheme"),

  // Booking and pass metadata
  bookingStatus: text("booking_status").default("available"), // "available", "booked", "confirmed", "cancelled"
  confirmationRef: text("confirmation_ref"),
  bookingId: integer("booking_id"),
  isMultiDayPass: boolean("is_multi_day_pass").default(false),
  passValidDays: integer("pass_valid_days"),
  savingsVsIndividual: integer("savings_vs_individual_cents"),

  // Rating and reviews (for providers)
  rating: doublePrecision("rating"),
  reviewCount: integer("review_count"),

  // Sorting and recommendation
  sortOrder: integer("sort_order").default(0),
  isRecommended: boolean("is_recommended").default(false),

  // Partnerize sourcing: flags offers that came from a synced Partnerize
  // campaign (affiliate_partners.source = 'partnerize') so surfaces can show
  // the "book with an expert" CTA alongside the direct link.
  isPartnerizeSourced: boolean("is_partnerize_sourced").default(false),
  partnerizePartnerId: varchar("partnerize_partner_id"),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTransportLegSchema = createInsertSchema(transportLegs).omit({ id: true, createdAt: true, updatedAt: true, source: true, routedDepartureLocal: true });
export const insertTransportBookingOptionSchema = createInsertSchema(transportBookingOptions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSharedItinerarySchema = createInsertSchema(sharedItineraries).omit({ id: true, createdAt: true, updatedAt: true });
export const insertMapsExportCacheSchema = createInsertSchema(mapsExportCache).omit({ id: true });

export type TransportLeg = typeof transportLegs.$inferSelect;
export type InsertTransportLeg = z.infer<typeof insertTransportLegSchema>;
export type TransportBookingOption = typeof transportBookingOptions.$inferSelect;
export type InsertTransportBookingOption = z.infer<typeof insertTransportBookingOptionSchema>;
export type SharedItinerary = typeof sharedItineraries.$inferSelect;
export type InsertSharedItinerary = z.infer<typeof insertSharedItinerarySchema>;
export type MapsExportCache = typeof mapsExportCache.$inferSelect;
export type InsertMapsExportCache = z.infer<typeof insertMapsExportCacheSchema>;

// === Trip Collaborators ===

export const tripCollaborators = pgTable("trip_collaborators", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: varchar("role", { length: 20 }).notNull().$type<"owner" | "expert" | "friend">(),
  invitedBy: varchar("invited_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqueTripUser: unique("trip_collaborators_trip_user_unique").on(table.tripId, table.userId),
}));

export const insertTripCollaboratorSchema = createInsertSchema(tripCollaborators).omit({ id: true, createdAt: true });
export type TripCollaborator = typeof tripCollaborators.$inferSelect;
export type InsertTripCollaborator = z.infer<typeof insertTripCollaboratorSchema>;

export const itineraryChanges = pgTable("itinerary_changes", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  activityId: varchar("activity_id"),
  who: varchar("who", { length: 255 }).notNull(),
  action: text("action").notNull(),
  changeType: varchar("change_type", { length: 20 }).notNull(), // edit, suggest, ai, confirm, reorder, add, remove
  role: varchar("role", { length: 20 }).notNull(), // owner, expert, friend, ai
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

// ── Item transition log — the slip's diary (Lane S, migration 171) ─────────────────────────────
// APPEND-ONLY: no app code may UPDATE or DELETE rows here (unlike `itinerary_changes`, which is a
// traveler display feed with a DELETE endpoint — ruling 11 keeps the two separate: one truth per
// event type). Every `itinerary_items.routing_status` transition writes a row in the SAME
// transaction as the flip (ruling 18); trip-scoped events (`variant_applied`) carry itemId NULL
// (ruling 16). `item_id` deliberately has NO FK — a deleted item's history must survive it (the
// same posture as itinerary_changes.activityId). Version = count of rows per trip, display-only —
// never a stored column. NO DB CHECK on the vocab columns (the migration-159 posture): canonical
// sets live here in code. This insert path is the future subscription hook for the expert
// PULL→PUSH notification lane — do not build notifications on it yet.
export const itemTransitionLog = pgTable(
  "item_transition_log",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    itemId: varchar("item_id"), // NULL = trip-scoped event (ruling 16); no FK — history outlives the item
    eventType: varchar("event_type", { length: 30 }).notNull().default("status_transition"), // status_transition | variant_applied | plan_finalized | plan_reopened (R-F) | workspace_status_transition (task 1028)
    fromStatus: varchar("from_status", { length: 20 }), // NULL for non-status events
    toStatus: varchar("to_status", { length: 20 }),
    actorType: varchar("actor_type", { length: 20 }).notNull(), // traveler | expert | checkout | refund | optimizer | system
    actorId: varchar("actor_id"), // session user when there is one; NULL for system/checkout/refund actors
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    // The diary read (newest-first per trip) + the version count both ride this index.
    // Declared here, not only in migration 171 — the deploy push drops undeclared indexes.
    index("itl_trip_created_idx").on(table.tripId, table.createdAt),
  ],
);

export type ItemTransitionLogEntry = typeof itemTransitionLog.$inferSelect;
export type InsertItemTransitionLogEntry = typeof itemTransitionLog.$inferInsert;

// NOTE (W5-D cleanup, Aug 1, 2026): the `activity_comments` table + its schema were retired here —
// zero client callers of GET/POST /api/activities/:activityId/comments or DELETE /api/comments/:id
// ever existed. Per-item comments now live on `trip_item_comments` (migration 165). See migration
// 167_drop_activity_comments.sql for the DROP TABLE rationale.

export const insertItineraryChangeSchema = createInsertSchema(itineraryChanges).omit({ id: true, createdAt: true });

export type ItineraryChange = typeof itineraryChanges.$inferSelect;
export type InsertItineraryChange = z.infer<typeof insertItineraryChangeSchema>;

// ============================================
// DATA MONETIZATION & ANALYTICS INFRASTRUCTURE
// ============================================

// Search Analytics - Track what travelers are looking for
export const searchAnalytics = pgTable("search_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: varchar("session_id", { length: 100 }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  searchType: varchar("search_type", { length: 50 }).notNull(), // destination, expert, service, hotel, flight, activity
  query: text("query"),
  destination: varchar("destination", { length: 255 }),
  originCountry: varchar("origin_country", { length: 100 }),
  originCity: varchar("origin_city", { length: 100 }),
  travelDates: jsonb("travel_dates"), // {startDate, endDate}
  travelers: integer("travelers"),
  budget: varchar("budget", { length: 50 }),
  filters: jsonb("filters"), // Applied filters
  resultsCount: integer("results_count"),
  clickedResults: jsonb("clicked_results"), // Array of clicked result IDs
  convertedToBooking: boolean("converted_to_booking").default(false),
  deviceType: varchar("device_type", { length: 20 }), // mobile, desktop, tablet
  userAgent: text("user_agent"),
  ipCountry: varchar("ip_country", { length: 100 }),
  ipCity: varchar("ip_city", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Page View Analytics - Track user journeys
export const pageViewAnalytics = pgTable("page_view_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: varchar("session_id", { length: 100 }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  pagePath: varchar("page_path", { length: 500 }).notNull(),
  pageType: varchar("page_type", { length: 50 }), // home, search, expert, destination, booking, checkout
  referrer: text("referrer"),
  utmSource: varchar("utm_source", { length: 100 }),
  utmMedium: varchar("utm_medium", { length: 100 }),
  utmCampaign: varchar("utm_campaign", { length: 100 }),
  timeOnPage: integer("time_on_page"), // seconds
  scrollDepth: integer("scroll_depth"), // percentage
  deviceType: varchar("device_type", { length: 20 }),
  ipCountry: varchar("ip_country", { length: 100 }),
  ipCity: varchar("ip_city", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Booking Funnel Analytics - Conversion tracking
export const bookingFunnelAnalytics = pgTable("booking_funnel_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: varchar("session_id", { length: 100 }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  funnelStage: varchar("funnel_stage", { length: 50 }).notNull(), // search, view, cart, checkout, payment, complete, abandoned
  serviceType: varchar("service_type", { length: 50 }), // expert, provider, hotel, flight, activity
  serviceId: varchar("service_id"),
  providerId: varchar("provider_id"),
  destination: varchar("destination", { length: 255 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 3 }).default("USD"),
  abandonReason: varchar("abandon_reason", { length: 100 }),
  ipCountry: varchar("ip_country", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Destination Demand Signals - What people want but can't find
export const demandSignals = pgTable("demand_signals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }).notNull(),
  country: varchar("country", { length: 100 }),
  serviceType: varchar("service_type", { length: 50 }), // expert, photographer, tour_guide, hotel, etc.
  searchCount: integer("search_count").default(0),
  noResultsCount: integer("no_results_count").default(0), // Searches with zero results
  avgBudget: decimal("avg_budget", { precision: 10, scale: 2 }),
  peakMonth: varchar("peak_month", { length: 20 }),
  travelersProfile: jsonb("travelers_profile"), // {solo: 10, couples: 20, families: 15}
  originCountries: jsonb("origin_countries"), // {USA: 50, UK: 30, Germany: 20}
  lastUpdated: timestamp("last_updated").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Traveler-submitted service requests — an explicit "I want a service that doesn't
// exist yet" capture (distinct from the machine-generated serviceDemandSignals /
// aggregate demandSignals). A traveler describes what they're looking for; admins
// triage the queue; the request carries a status so it can be marked fulfilled.
// travelerId is set server-side from the session (§14). Migration 123.
export const serviceRequests = pgTable("service_requests", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  travelerId: varchar("traveler_id").references(() => users.id, { onDelete: "set null" }),
  city: varchar("city", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  serviceType: varchar("service_type", { length: 100 }), // free-text category hint (optional)
  description: text("description").notNull(),
  budget: decimal("budget", { precision: 10, scale: 2 }), // optional traveler budget, dollars
  // open → the request is live in the admin queue; fulfilled → a matching service now exists;
  // closed → dismissed/won't-build. DB CHECK enforces this set (new table, no legacy rows).
  status: varchar("status", { length: 20 }).notNull().default("open"),
  adminNotes: text("admin_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertServiceRequestSchema = createInsertSchema(serviceRequests).omit({
  id: true, travelerId: true, status: true, adminNotes: true, createdAt: true, updatedAt: true,
}).extend({
  // `description` is a TEXT column, so drizzle-zod imposes no length cap by default —
  // bound it so an authenticated user can't POST a multi-MB body into the admin queue.
  description: z.string().min(5).max(5000),
});
export type InsertServiceRequest = z.infer<typeof insertServiceRequestSchema>;
export type ServiceRequest = typeof serviceRequests.$inferSelect;

// Provider Performance Metrics - For selling insights to providers
export const providerPerformanceMetrics = pgTable("provider_performance_metrics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  providerId: varchar("provider_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  period: varchar("period", { length: 20 }).notNull(), // daily, weekly, monthly
  periodStart: timestamp("period_start").notNull(),
  impressions: integer("impressions").default(0),
  profileViews: integer("profile_views").default(0),
  searchAppearances: integer("search_appearances").default(0),
  inquiries: integer("inquiries").default(0),
  bookings: integer("bookings").default(0),
  revenue: decimal("revenue", { precision: 10, scale: 2 }).default("0"),
  avgResponseTime: integer("avg_response_time"), // minutes
  conversionRate: decimal("conversion_rate", { precision: 5, scale: 2 }),
  competitorRank: integer("competitor_rank"),
  priceCompetitiveness: varchar("price_competitiveness", { length: 20 }), // below_avg, avg, above_avg
  createdAt: timestamp("created_at").defaultNow(),
});

// Market Intelligence - Aggregated insights for selling to tourism boards
export const marketIntelligence = pgTable("market_intelligence", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  reportType: varchar("report_type", { length: 50 }).notNull(), // destination, country, service_type, seasonal
  targetEntity: varchar("target_entity", { length: 255 }).notNull(), // Country name, destination, etc.
  period: varchar("period", { length: 20 }).notNull(),
  periodStart: timestamp("period_start").notNull(),
  metrics: jsonb("metrics").notNull(), // Flexible metrics storage
  insights: jsonb("insights"), // AI-generated insights
  recommendations: jsonb("recommendations"),
  dataQuality: varchar("data_quality", { length: 20 }).default("high"), // high, medium, low
  createdAt: timestamp("created_at").defaultNow(),
});

// Pricing Intelligence - Track market pricing
export const pricingIntelligence = pgTable("pricing_intelligence", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceType: varchar("service_type", { length: 50 }).notNull(),
  destination: varchar("destination", { length: 255 }),
  country: varchar("country", { length: 100 }),
  avgPrice: decimal("avg_price", { precision: 10, scale: 2 }),
  minPrice: decimal("min_price", { precision: 10, scale: 2 }),
  maxPrice: decimal("max_price", { precision: 10, scale: 2 }),
  medianPrice: decimal("median_price", { precision: 10, scale: 2 }),
  priceRange: varchar("price_range", { length: 50 }), // budget, mid-range, luxury
  sampleSize: integer("sample_size"),
  period: varchar("period", { length: 20 }),
  periodStart: timestamp("period_start"),
  createdAt: timestamp("created_at").defaultNow(),
});


// Activity & Service Booking Analytics
export const activityBookingAnalytics = pgTable("activity_booking_analytics", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: varchar("session_id", { length: 100 }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  
  // Activity/Service Details
  activityType: varchar("activity_type", { length: 100 }).notNull(), // photography, tour, wedding_planning, adventure, culinary, wellness, etc.
  activityCategory: varchar("activity_category", { length: 100 }), // outdoor, cultural, romantic, family, luxury, budget
  serviceName: varchar("service_name", { length: 255 }),
  providerId: varchar("provider_id"),
  providerType: varchar("provider_type", { length: 50 }), // expert, service_provider
  
  // Location Data
  destination: varchar("destination", { length: 255 }),
  country: varchar("country", { length: 100 }),
  city: varchar("city", { length: 100 }),
  
  // Booking Details
  bookingStatus: varchar("booking_status", { length: 50 }), // viewed, inquired, booked, completed, cancelled
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: varchar("currency", { length: 3 }).default("USD"),
  groupSize: integer("group_size"),
  
  // Traveler Profile
  tripType: varchar("trip_type", { length: 50 }), // vacation, honeymoon, wedding, business, adventure, family
  travelerOriginCountry: varchar("traveler_origin_country", { length: 100 }),
  
  // Timing
  bookingLeadDays: integer("booking_lead_days"), // Days between booking and activity
  activityDate: timestamp("activity_date"),
  
  // Device & Source
  deviceType: varchar("device_type", { length: 20 }),
  referralSource: varchar("referral_source", { length: 100 }),
  
  createdAt: timestamp("created_at").defaultNow(),
});

// Activity Demand Trends - Aggregated insights
export const activityDemandTrends = pgTable("activity_demand_trends", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  activityType: varchar("activity_type", { length: 100 }).notNull(),
  destination: varchar("destination", { length: 255 }),
  country: varchar("country", { length: 100 }),
  period: varchar("period", { length: 20 }).notNull(), // daily, weekly, monthly
  periodStart: timestamp("period_start").notNull(),
  
  // Metrics
  searchCount: integer("search_count").default(0),
  viewCount: integer("view_count").default(0),
  inquiryCount: integer("inquiry_count").default(0),
  bookingCount: integer("booking_count").default(0),
  totalRevenue: decimal("total_revenue", { precision: 12, scale: 2 }).default("0"),
  avgPrice: decimal("avg_price", { precision: 10, scale: 2 }),
  avgGroupSize: decimal("avg_group_size", { precision: 5, scale: 1 }),
  
  // Traveler Demographics
  topOriginCountries: jsonb("top_origin_countries"), // [{country: "USA", count: 50}, ...]
  tripTypeBreakdown: jsonb("trip_type_breakdown"), // {honeymoon: 30, vacation: 50, ...}
  
  // Conversion
  conversionRate: decimal("conversion_rate", { precision: 5, scale: 2 }),
  
  createdAt: timestamp("created_at").defaultNow(),
});


// Enhanced Location & Trip Analytics (for tourism board sales)
export const tripAnalyticsEnhanced = pgTable("trip_analytics_enhanced", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  
  // Destination Details
  destinationCountry: varchar("destination_country", { length: 100 }),
  destinationRegion: varchar("destination_region", { length: 100 }), // e.g., "Tuscany", "Provence", "Bali"
  destinationCity: varchar("destination_city", { length: 100 }),
  destinationType: varchar("destination_type", { length: 50 }), // beach, city, mountain, countryside, island
  
  // Source Market (Where traveler is FROM)
  originCountry: varchar("origin_country", { length: 100 }),
  originRegion: varchar("origin_region", { length: 100 }),
  originCity: varchar("origin_city", { length: 100 }),
  
  // Trip Timing
  bookingDate: timestamp("booking_date"),
  tripStartDate: timestamp("trip_start_date"),
  tripEndDate: timestamp("trip_end_date"),
  leadTimeDays: integer("lead_time_days"), // Days between booking and trip
  lengthOfStay: integer("length_of_stay"), // Nights
  season: varchar("season", { length: 20 }), // spring, summer, fall, winter
  
  // Traveler Profile
  partySize: integer("party_size"),
  partyComposition: varchar("party_composition", { length: 50 }), // solo, couple, family, group, business
  hasChildren: boolean("has_children"),
  tripPurpose: varchar("trip_purpose", { length: 50 }), // leisure, business, wedding, honeymoon, anniversary
  
  // Spending
  totalBudget: decimal("total_budget", { precision: 12, scale: 2 }),
  currency: varchar("currency", { length: 3 }).default("USD"),
  accommodationBudget: decimal("accommodation_budget", { precision: 10, scale: 2 }),
  activitiesBudget: decimal("activities_budget", { precision: 10, scale: 2 }),
  diningBudget: decimal("dining_budget", { precision: 10, scale: 2 }),
  transportBudget: decimal("transport_budget", { precision: 10, scale: 2 }),
  spendPerDay: decimal("spend_per_day", { precision: 10, scale: 2 }),
  priceSegment: varchar("price_segment", { length: 20 }), // budget, mid-range, luxury, ultra-luxury
  
  // Activities Booked
  activitiesBooked: jsonb("activities_booked"), // [{type: "photography", price: 500}, ...]
  primaryActivity: varchar("primary_activity", { length: 100 }),
  
  // Accommodation
  accommodationType: varchar("accommodation_type", { length: 50 }), // hotel, resort, villa, airbnb, hostel
  starRating: integer("star_rating"),
  
  // Booking Channel
  bookingChannel: varchar("booking_channel", { length: 50 }), // direct, platform, agent
  deviceUsed: varchar("device_used", { length: 20 }),
  
  // Competitor Data
  otherDestinationsConsidered: jsonb("other_destinations_considered"), // ["Barcelona", "Rome", "Lisbon"]
  
  createdAt: timestamp("created_at").defaultNow(),
});

// Destination Comparison Reports (sell to competing destinations)
export const destinationBenchmarks = pgTable("destination_benchmarks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  destination: varchar("destination", { length: 255 }).notNull(),
  country: varchar("country", { length: 100 }),
  period: varchar("period", { length: 20 }).notNull(),
  periodStart: timestamp("period_start").notNull(),
  
  // Volume Metrics
  searchVolume: integer("search_volume"),
  bookingVolume: integer("booking_volume"),
  marketShare: decimal("market_share", { precision: 5, scale: 2 }), // % of total bookings
  
  // Source Markets
  topSourceCountries: jsonb("top_source_countries"), // [{country: "USA", share: 25}, ...]
  
  // Spending
  avgTripSpend: decimal("avg_trip_spend", { precision: 10, scale: 2 }),
  avgDailySpend: decimal("avg_daily_spend", { precision: 10, scale: 2 }),
  revenueEstimate: decimal("revenue_estimate", { precision: 14, scale: 2 }),
  
  // Trip Characteristics
  avgLengthOfStay: decimal("avg_length_of_stay", { precision: 5, scale: 1 }),
  avgLeadTime: decimal("avg_lead_time", { precision: 5, scale: 1 }),
  avgPartySize: decimal("avg_party_size", { precision: 5, scale: 1 }),
  
  // Seasonality
  peakMonths: jsonb("peak_months"), // ["June", "July", "August"]
  seasonalityIndex: jsonb("seasonality_index"), // {jan: 0.5, feb: 0.6, ...}
  
  // Activity Mix
  topActivities: jsonb("top_activities"), // [{activity: "photography", share: 15}, ...]
  
  // Competitor Comparison
  similarDestinations: jsonb("similar_destinations"), // ["Barcelona", "Lisbon"]
  competitorComparison: jsonb("competitor_comparison"), // vs similar destinations
  
  // Sentiment
  avgRating: decimal("avg_rating", { precision: 3, scale: 2 }),
  sentimentScore: decimal("sentiment_score", { precision: 3, scale: 2 }),
  
  createdAt: timestamp("created_at").defaultNow(),
});

export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: varchar("user_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  tripId: varchar("trip_id", { length: 255 }).references(() => trips.id, { onDelete: "set null" }),
  tripItemId: uuid("trip_item_id"),
  providerId: varchar("provider_id", { length: 255 }),
  expertId: varchar("expert_id", { length: 255 }),
  bookingType: varchar("booking_type", { length: 20 }),
  status: varchar("status", { length: 50 }).default("pending"),
  title: varchar("title", { length: 255 }),
  bookingDate: date("booking_date"),
  bookingTime: time("booking_time"),
  travelers: integer("travelers"),
  serviceAmount: decimal("service_amount"),
  platformFee: decimal("platform_fee"),
  expertFee: decimal("expert_fee"),
  totalAmount: decimal("total_amount"),
  providerPayout: decimal("provider_payout"),
  paymentMethod: varchar("payment_method", { length: 20 }),
  depositAmount: decimal("deposit_amount"),
  depositPaid: boolean("deposit_paid").default(false),
  balanceAmount: decimal("balance_amount"),
  balancePaid: boolean("balance_paid").default(false),
  balanceDueDate: date("balance_due_date"),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  stripeDepositIntentId: varchar("stripe_deposit_intent_id", { length: 255 }),
  stripeBalanceIntentId: varchar("stripe_balance_intent_id", { length: 255 }),
  paymentStatus: varchar("payment_status", { length: 50 }),
  // Chargeback / dispute tracking (set by charge.dispute.created webhook)
  disputeId: text("dispute_id"),
  disputeReason: text("dispute_reason"),
  // Idempotency: set by the client on checkout; checked server-side before insert.
  idempotencyKey: text("idempotency_key"),
  confirmationCode: varchar("confirmation_code", { length: 50 }),
  confirmedAt: timestamp("confirmed_at"),
  cancelledAt: timestamp("cancelled_at"),
  cancellationReason: text("cancellation_reason"),
  cancelledBy: varchar("cancelled_by", { length: 20 }),
  refundAmount: decimal("refund_amount"),
  refundStatus: varchar("refund_status", { length: 50 }),
  refundedAt: timestamp("refunded_at"),
  specialRequests: text("special_requests"),
  metadata: jsonb("metadata").default({}),
  bookingMetadata: jsonb("booking_metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  createdAtIdx: index("bookings_created_at_idx").on(table.createdAt),

  // ── Declared here per the CLAUDE.md deploy-push rule ──────────────────────────────────
  // The publish-time drizzle push is AUTHORITATIVE over objects absent from this file and
  // will DROP an index that exists only in migration SQL — after which the stamped migration
  // never recreates it. All three below were created by registered migrations and declared
  // nowhere, so each publish silently removed them.
  //
  // This rail is NOT dead: §15c records the legacy `bookings` table as still live behind
  // /booking-demo and POST /api/bookings/process-cart.
  //
  // Partial WHERE clauses are mirrored from the migrations verbatim. They are load-bearing:
  // every one of these columns is nullable on legacy rows, and a FULL unique index would
  // collapse all those NULLs into a single conflicting value set and fail the publish.

  // Migration 096. The SAME guard it creates on `service_bookings` (declared at
  // sb_idempotency_key_idx above) — only that half was ever declared, so the cart rail kept
  // its protection across publishes and this rail lost it. Absence of this index was measured
  // to turn 3 concurrent same-key checkouts into 3 REAL Stripe charges.
  idempotencyKeyIdx: uniqueIndex("bookings_idempotency_key_idx")
    .on(table.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),

  // Migration 053. One booking per PaymentIntent — the DB-level backstop behind §15's
  // promotion conditionals.
  stripePaymentIntentIdUnique: uniqueIndex("bookings_stripe_payment_intent_id_unique")
    .on(table.stripePaymentIntentId)
    .where(sql`stripe_payment_intent_id IS NOT NULL`),

  // Migration 099. One expert cannot be double-booked into the same date+time slot.
  expertSlotUnique: uniqueIndex("bookings_expert_slot_unique_idx")
    .on(table.expertId, table.bookingDate, table.bookingTime)
    .where(sql`expert_id IS NOT NULL AND booking_date IS NOT NULL AND booking_time IS NOT NULL`),

  // Migration 098: partial index for dispute lookups (only rows with an active dispute).
  // Declared here — drizzle push drops indexes absent from this file on publish.
  disputeIdIdx: index("bookings_dispute_id_idx")
    .on(table.disputeId)
    .where(sql`dispute_id IS NOT NULL`),
}));

export const platformFees = pgTable("platform_fees", {
  id: uuid("id").primaryKey().defaultRandom(),
  feeType: varchar("fee_type", { length: 20 }),
  category: varchar("category", { length: 50 }),
  providerId: varchar("provider_id", { length: 255 }),
  feeTypeMethod: varchar("fee_type_method", { length: 20 }),
  feePercentage: decimal("fee_percentage"),
  feeFixedAmount: decimal("fee_fixed_amount"),
  minFee: decimal("min_fee"),
  maxFee: decimal("max_fee"),
  isActive: boolean("is_active").default(true),
  priority: integer("priority").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const paymentIntents = pgTable("payment_intents", {
  id: serial("id").primaryKey(),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  userId: varchar("user_id", { length: 255 }),
  amount: decimal("amount"),
  currency: varchar("currency", { length: 10 }).default("usd"),
  status: varchar("status", { length: 50 }),
  isDeposit: boolean("is_deposit").default(false),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Refund audit log (migration 156). MUST stay byte-for-byte equivalent to
// server/migrations/156_refunds_audit_table.sql — the deploy runs an automatic drizzle-kit
// push from this file, so any disagreement makes the push ALTER the table under a live
// money path. Written by exactly two sites in server/services/stripe-payment.service.ts:
//   handleRefund()          — the `charge.refunded` webhook: charge id + PI + amount +
//                             currency + status ('completed'); no booking_id / refund id / reason.
//   refundServiceBooking()  — the escrow refund terminal (§14 server-derived amount, §15 atomic
//                             status claim + deterministic Stripe idempotencyKey): booking_id +
//                             refund id + PI + amount + currency + Stripe status + reason.
// Nothing reads this table yet (the admin "Refunds" tab reads reversed platform_revenue rows) —
// it is an append-only audit log, so every column a writer omits is nullable.
// `status` is deliberately NULLABLE with NO CHECK: refundServiceBooking stores Stripe's
// refund.status, an external value typed `string | null` — a CHECK/NOT NULL here would
// reproduce the exact bug 156 fixes (money refunded in Stripe, audit insert throws).
export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  // ON DELETE SET NULL, never CASCADE: a financial audit row must outlive its booking.
  bookingId: varchar("booking_id").references(() => serviceBookings.id, { onDelete: "set null" }),
  stripeRefundId: varchar("stripe_refund_id", { length: 255 }),
  stripeChargeId: varchar("stripe_charge_id", { length: 255 }),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  // DOLLARS — same precision/scale as service_bookings.total_amount, the value it reverses.
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("usd"),
  status: varchar("status", { length: 50 }),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  bookingIdx: index("idx_refunds_booking_id").on(table.bookingId),
  paymentIntentIdx: index("idx_refunds_payment_intent").on(table.stripePaymentIntentId),
}));

// ══ RECONCILIATION DETECTION (migration 177, reconciliation-detection lane) ═════════════════
//
// The daily Stripe-vs-DB drift job's ops-visible output. Recovery on the money path is
// three-layered (ruling 38's TTL sweep, ruling 39's webhook + client-confirm promotion) but
// DETECTION used to be one-eyed — `server/jobs/stripeReconciliation.ts` scanned only the legacy
// `bookings` table, so cart checkout (the primary checkout) never appeared in a drift report.
//
// Declared HERE, not only in migration 177: the deploy push is authoritative over tables AND
// indexes it does not find in this file and will drop them, after which the stamped migration
// never recreates them (CLAUDE.md deploy-push rule, both variants).

/** One row per reconciliation pass — written for EVERY pass, including a clean one. A zero-
 *  exception run and a job that never ran must not look the same from the admin surface. */
export const reconciliationRuns = pgTable(
  "reconciliation_runs",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
    /** scheduled | manual | test — `trigger` is a reserved word, hence the column name. */
    triggeredBy: varchar("triggered_by", { length: 20 }).notNull().default("scheduled"),
    /** running | completed | skipped | failed */
    status: varchar("status", { length: 20 }).notNull().default("running"),
    windowStart: timestamp("window_start"),
    scannedPaymentIntents: integer("scanned_payment_intents").notNull().default(0),
    scannedCharges: integer("scanned_charges").notNull().default(0),
    scannedRefunds: integer("scanned_refunds").notNull().default(0),
    scannedCartBookings: integer("scanned_cart_bookings").notNull().default(0),
    scannedLegacyBookings: integer("scanned_legacy_bookings").notNull().default(0),
    /**
     * The READY-MADE rail's two per-pass tallies (D-42, migration 301, ledger
     * `2026-09-15-d42-reconciliation-tallies`): purchase rows examined, and DELIVERED-but-
     * unannounced purchases handed back to the ONE shared sender (D-18). Written on EVERY pass —
     * completed, skipped and failed — by the same `closeRun` UPDATE that sets the five columns
     * above (§17 rule 2; §18 rule 1 — one run-row writer).
     *
     * NULLABLE with NO DEFAULT, unlike the five above, and that difference is the ruling: every
     * row written before migration 301 came from a job that did not count these things at all, so
     * **NULL = NOT TALLIED**. A `DEFAULT 0` would rewrite those rows into "this pass examined zero
     * ready-made purchases" — a claim nobody has (§13). A genuine 0 (a quiet window) is a
     * different fact and is stored as 0. Readers omit the figure on NULL; they never render it
     * as zero.
     */
    checkedReadyMadePurchases: integer("checked_ready_made_purchases"),
    readyMadeAnnounceHandOffs: integer("ready_made_announce_hand_offs"),
    // Ledger `2026-09-21-membership-reconciliation`, migration 318. The MEMBERSHIP rail's per-pass
    // tally, on the `checked_ready_made_purchases` precedent (D-42, migration 301) and for the same
    // §17 rule 2 reason: every per-rail tally a pass computes is written onto the run row, or a
    // scheduled pass leaves no durable record of that rail's work.
    //
    // NULLABLE with NO DEFAULT, deliberately. NULL means THIS PASS NEVER TALLIED THIS RAIL — which
    // is the only honest reading for every run that predates the migration. A `0` default would
    // claim those passes examined zero subscriptions, a different and false statement (§13).
    checkedSubscriptions: integer("checked_subscriptions"),
    /** Every drift found this pass, including ones already on record from an earlier pass. */
    exceptionsDetected: integer("exceptions_detected").notNull().default(0),
    /** Rows this pass actually inserted (detected minus already-recorded). */
    exceptionsNew: integer("exceptions_new").notNull().default(0),
    /** The ONE narrow repair this job may perform — PI-succeeded / row-still-provisional handed
     *  to the EXISTING shared promotion (`promotePaidCheckout`, actor `reconciliation`). */
    promoted: integer("promoted").notNull().default(0),
    note: text("note"),
  },
  (table) => ({
    startedIdx: index("recon_runs_started_idx").on(table.startedAt),
  }),
);

/**
 * The canonical drift vocabulary MOVED to `shared/reconciliation-kinds.ts` (punchlist V-28,
 * ledger `2026-09-15-v27-v28-privacy-kind-labels`), where the list is declared TOGETHER with the
 * human label for each kind — the admin surface renders from it, and a label map maintained apart
 * from the list is the derivation-drift class §18 rule 1 names. It moved rather than being copied:
 * this is a RE-EXPORT, so it is still ONE list and every existing importer (the job, its tests) is
 * untouched. The module imports nothing, so a client page can read it without pulling the ORM
 * schema into the browser bundle. No DB CHECK over the column (migration-159/171 posture).
 */
export {
  RECONCILIATION_EXCEPTION_KINDS,
  RECONCILIATION_KIND_LABELS,
  reconciliationKindLabel,
  isKnownReconciliationKind,
} from "./reconciliation-kinds";
export type { ReconciliationExceptionKind } from "./reconciliation-kinds";

/** One row per DISTINCT drift fact. APPEND-ONLY: no app code carries an UPDATE or DELETE path
 *  (item_transition_log / ruling 11 posture). Re-detection on a later pass is absorbed by the
 *  UNIQUE `dedupeKey` (`ON CONFLICT DO NOTHING`), so a month-long drift is ONE row, while the
 *  run rows keep recording that it is still being seen. */
export const reconciliationExceptions = pgTable(
  "reconciliation_exceptions",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    runId: varchar("run_id").notNull().references(() => reconciliationRuns.id, { onDelete: "cascade" }),
    detectedAt: timestamp("detected_at").defaultNow().notNull(),
    /** cart (service_bookings) | legacy (bookings) | ready_made (ready_made_purchases) */
    rail: varchar("rail", { length: 20 }).notNull(),
    kind: varchar("kind", { length: 60 }).notNull(),
    /** critical | warning */
    severity: varchar("severity", { length: 20 }).notNull().default("critical"),
    dedupeKey: text("dedupe_key").notNull(),
    /** Soft reference, NO FK — the job must be able to name a booking id that does not exist
     *  (that is one of the drift cases), and an audit row outlives the row it indicts. */
    bookingId: varchar("booking_id"),
    paymentIntentId: varchar("payment_intent_id", { length: 255 }),
    chargeId: varchar("charge_id", { length: 255 }),
    /** DOLLARS — same precision/scale as service_bookings.total_amount. */
    expectedAmount: decimal("expected_amount", { precision: 10, scale: 2 }),
    actualAmount: decimal("actual_amount", { precision: 10, scale: 2 }),
    currency: varchar("currency", { length: 10 }),
    details: jsonb("details").notNull().default({}),
  },
  (table) => ({
    dedupeIdx: uniqueIndex("recon_exc_dedupe_idx").on(table.dedupeKey),
    detectedIdx: index("recon_exc_detected_idx").on(table.detectedAt),
    runIdx: index("recon_exc_run_idx").on(table.runId),
  }),
);

export type ReconciliationRun = typeof reconciliationRuns.$inferSelect;
export type ReconciliationException = typeof reconciliationExceptions.$inferSelect;

/**
 * RECONCILIATION EXCEPTION SUPPRESSIONS (migration 453) — an operator's adjudication of a drift fact
 * as a known test item. The fact itself stays append-only; this row only keeps it out of the digest
 * until it is undone. ONE row per exception (unique index).
 */
export const reconciliationExceptionSuppressions = pgTable(
  "reconciliation_exception_suppressions",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    exceptionId: varchar("exception_id")
      .notNull()
      .references(() => reconciliationExceptions.id, { onDelete: "cascade" }),
    dedupeKey: text("dedupe_key").notNull(),
    reason: text("reason").notNull().default("known_test"),
    note: text("note"),
    /** The admin who adjudicated it; SET NULL keeps the audit row when the account is removed. */
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    dedupeIdx: uniqueIndex("recon_exc_supp_dedupe_idx").on(table.dedupeKey),
    exceptionIdx: uniqueIndex("recon_exc_supp_exception_idx").on(table.exceptionId),
  }),
);

export type ReconciliationExceptionSuppression = typeof reconciliationExceptionSuppressions.$inferSelect;

/**
 * FEE LEDGER (migration 179, fee-ledger lane) — the append-only fee EVENT log.
 *
 * Audit C1: fee capture was a scalar column in a two-sided fee model. `payments.routes.ts:307` adds
 * a computed fee to the traveler total and `:878-879` deducts the same rate from the provider base,
 * while `:961-964` records ONE side in `service_bookings.platform_fee` — so on an $80 booking the
 * platform retained $40 and recorded $20, and ~15 independent aggregations all under-reported by
 * half. This table records each side as its own event.
 *
 * A fee EVENT log, NOT a general ledger — no double-entry, no chart of accounts. The per-booking
 * invariant (`traveler_paid - provider_credited = SUM(amount)`) supplies the integrity.
 *
 * APPEND-ONLY: application code carries no UPDATE and no DELETE against this table, including to
 * correct a bad row — a correction is a `reversal` row linked by `reversesLedgerId` plus a new row.
 *
 * MUST stay equivalent to server/migrations/179_fee_ledger.sql: the deploy runs an automatic
 * drizzle-kit push from this file and is authoritative over tables AND indexes it does not find
 * declared here; 179 is stamped after its first run, so a dropped object would never be recreated.
 */
export const FEE_LEDGER_TYPES = [
  "traveler_service_fee",
  "provider_commission_full",
  "provider_commission_rails",
  "expert_commission",
  "ai_concierge_fee",
  "affiliate_margin",
  "credit_applied",
  // Ruling 2026-09-02-traveler-fee-applies-everywhere: the negative leg of a Trip-Pass/rails
  // traveler-fee waiver (paired with a +traveler_service_fee row, netting to $0 under the
  // amount<>0 CHECK). Distinct from credit_applied — a waiver is not a balance credit. Kept
  // equivalent to server/migrations/274_fee_ledger_fee_waiver_type.sql's CHECK list.
  "fee_waiver",
  "reversal",
] as const;
export type FeeLedgerType = (typeof FEE_LEDGER_TYPES)[number];

/** Which layer decided the rate. `band_id` is null for every value except "band" (Phase 0 §1a). */
export const FEE_RATE_SOURCES = ["band", "entity_override", "rails", "code_fallback", "flat"] as const;
export type FeeRateSource = (typeof FEE_RATE_SOURCES)[number];

export const feeLedger = pgTable(
  "fee_ledger",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    /** service_booking | booking (legacy rail) | ready_made_purchase | template_purchase | coordination | tip | affiliate */
    sourceType: varchar("source_type", { length: 40 }).notNull(),
    sourceId: varchar("source_id").notNull(),
    /** Denormalized for the per-booking invariant; NULL for non-booking events. */
    bookingId: varchar("booking_id"),
    feeType: varchar("fee_type", { length: 40 }).notNull().$type<FeeLedgerType>(),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("usd"),
    borneBy: varchar("borne_by", { length: 12 }).notNull(),
    /** NULLABLE BY DESIGN — an entity-override or fallback rate has no band that explains it. */
    bandId: uuid("band_id").references(() => feeBands.id),
    rateAsResolved: decimal("rate_as_resolved", { precision: 10, scale: 4 }),
    rateSource: varchar("rate_source", { length: 20 }).notNull().$type<FeeRateSource>(),
    /** True when fee_bands.max_amount clamped the amount (D1's $25 traveler-fee cap). */
    capApplied: boolean("cap_applied").notNull().default(false),
    /** platform | rails — on this table attribution is a FEE INPUT, not an analytics dimension. */
    sourceAttribution: varchar("source_attribution", { length: 12 }).notNull().default("platform"),
    acquisitionRef: varchar("acquisition_ref", { length: 32 }),
    stripePaymentRef: varchar("stripe_payment_ref", { length: 255 }),
    stripeTransferRef: varchar("stripe_transfer_ref", { length: 255 }),
    stripeRefundRef: varchar("stripe_refund_ref", { length: 255 }),
    reversesLedgerId: varchar("reverses_ledger_id"),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    description: text("description"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
  },
  (table) => ({
    idempotencyKeyIdx: uniqueIndex("fee_ledger_idempotency_key_idx").on(table.idempotencyKey),
    // Migration 179: partial indexes — WHERE predicates mirror the migration verbatim.
    // Declared here — drizzle push drops indexes absent from this file on publish.
    bookingIdx: index("fee_ledger_booking_idx").on(table.bookingId).where(sql`booking_id IS NOT NULL`),
    sourceIdx: index("fee_ledger_source_idx").on(table.sourceType, table.sourceId),
    paymentRefIdx: index("fee_ledger_payment_ref_idx").on(table.stripePaymentRef).where(sql`stripe_payment_ref IS NOT NULL`),
    reversesIdx: index("fee_ledger_reverses_idx").on(table.reversesLedgerId).where(sql`reverses_ledger_id IS NOT NULL`),
  }),
);
export type FeeLedgerRow = typeof feeLedger.$inferSelect;
export type InsertFeeLedgerRow = typeof feeLedger.$inferInsert;

// AI cost tracking (migration 025b). MUST stay byte-for-byte equivalent to
// server/migrations/025b_ai_cost_tracking.sql — the deploy runs an automatic drizzle-kit push
// from this file, and the push is authoritative over BOTH tables and indexes it does not find
// declared here (proven Jul 30, 2026: the push emitted a bare `DROP INDEX` for the undeclared
// sb_idempotency_key_idx). 025b is already stamped, so a publish that drops this table would
// mean runMigrations() NEVER recreates it → permanent silent loss of AI-cost observability.
// Written (raw SQL) by server/services/ai-cost-tracker.ts, called from claude.service.ts,
// itinerary-optimizer.ts, the chat routes and the content/experts/trips routers; read by
// lead-routing.service.ts for the admin dead-end-lead cost breakdown.
// Exact-match notes — these are the DDL, not preferences:
//   • id: DB-side DEFAULT gen_random_uuid() is REQUIRED (the writer never supplies id), hence
//     uuid().primaryKey().defaultRandom() — NOT the house varchar().$defaultFn(crypto.randomUUID)
//     pattern, which is client-side and emits no DB default.
//   • userId is uuid with NO foreign key, matching the DDL. users.id is varchar in this codebase,
//     so a .references() here would make the push try to create a constraint that cannot exist.
//   • cost is NUMERIC(10, 6) — six decimal places (per-request AI cost in USD), not the usual (10, 2).
//   • both indexes carry their exact existing names and DESC direction on created_at.
//     `.nullsFirst()` is LOAD-BEARING, do not "simplify" it away: Postgres defaults DESC to
//     NULLS FIRST, but drizzle's bare `.desc()` emits `DESC NULLS LAST` — proven to make the
//     push plan `DROP INDEX` + `CREATE INDEX` for BOTH indexes on every single publish.
//     With `.desc().nullsFirst()` the push plan contains zero ai_cost_tracking statements.
export const aiCostTracking = pgTable("ai_cost_tracking", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceType: varchar("source_type", { length: 50 }).notNull(),
  modelUsed: varchar("model_used", { length: 100 }),
  requestId: varchar("request_id", { length: 255 }),
  userId: uuid("user_id"),
  // Migration 310 (ledger `2026-09-17-ai-cost-actor-id`). THE ATTRIBUTION COLUMN, and it is a STRING
  // because `users.id` is a varchar while `user_id` above is a uuid — so an account whose id is not
  // uuid-shaped could not be recorded at all: the INSERT raised 22P02 and `trackAICost` swallowed it,
  // losing the WHOLE cost row silently. `actor_id` is written whenever an actor is known; `user_id`
  // keeps its type and is written only when the id parses as a uuid (one writer,
  // `server/services/ai-cost-tracker.ts`). Additive, NULLABLE, NO DEFAULT, NO CHECK, NO INDEX, NO
  // BACKFILL. §13: NULL = a pre-310 row (readers fall back to `user_id::text` through the ONE
  // expression `aiCostActorMatchesSql`) or no known actor — never read as "nobody". The rejected
  // alternative, `ALTER COLUMN user_id TYPE varchar`, is a §20 publish-time DECLINE prompt.
  actorId: varchar("actor_id", { length: 255 }),
  cost: decimal("cost", { precision: 10, scale: 6 }).notNull(),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  sourceTypeCreatedIdx: index("idx_ai_cost_tracking_source_type_created")
    .on(table.sourceType, table.createdAt.desc().nullsFirst()),
  userIdCreatedIdx: index("idx_ai_cost_tracking_user_id_created")
    .on(table.userId, table.createdAt.desc().nullsFirst()),
}));

// DEPRECATED: 2026-06-27
// Renamed to _deprecated_expert_city_queues
// Scheduled DROP: after 2026-09-01
// Migration file: server/migrations/
//   scheduled_drop_deprecated_city_queues.sql
// DO NOT add new references to this table.
export const expertCityQueues = pgTable("expert_city_queues", {
  id: uuid("id").primaryKey().defaultRandom(),
  city: text("city"),
  expertIds: jsonb("expert_ids").$type<string[]>().default([]),
  activeRequests: integer("active_requests").default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const expertRequests = pgTable("expert_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id"),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  variantId: text("variant_id"),
  comparisonId: text("comparison_id"),
  destinationCity: text("destination_city"),
  requestType: text("request_type"),
  expertFee: decimal("expert_fee"),
  status: text("status").default("pending"),
  assignedExpertId: text("assigned_expert_id"),
  queuePosition: integer("queue_position"),
  notes: text("notes"),
  optimizationContext: jsonb("optimization_context"),
  createdAt: timestamp("created_at").defaultNow(),
  assignedAt: timestamp("assigned_at"),
  completedAt: timestamp("completed_at"),
  fallbackMessage: text("fallback_message"),
  // Step 7b (R323, migration 354): the handoff's lifecycle on its ONE row. Nullable, no DEFAULT /
  // CHECK / index / FK; NULL = not happened / not a handoff row (§13). Server-written only.
  handoffKind: varchar("handoff_kind", { length: 20 }),
  scopeItemIds: jsonb("scope_item_ids"),
  feeCents: integer("fee_cents"),
  travelerFeeCents: integer("traveler_fee_cents"),
  paymentIntentId: varchar("payment_intent_id"),
  authorizedAt: timestamp("authorized_at"),
  acceptedAt: timestamp("accepted_at"),
  capturedAt: timestamp("captured_at"),
  fallbackOfferedAt: timestamp("fallback_offered_at"),
  releasedAt: timestamp("released_at"),
  withdrawnAt: timestamp("withdrawn_at"),
  withdrawalFeeCents: integer("withdrawal_fee_cents"),
  refundId: varchar("refund_id"),
  deliveredAt: timestamp("delivered_at"),
  changeRounds: integer("change_rounds"),
  approvedAt: timestamp("approved_at"),
  approvedBy: varchar("approved_by", { length: 20 }),
  onTripSupportOfferedAt: timestamp("on_trip_support_offered_at"),
  onTripSupportAcceptedAt: timestamp("on_trip_support_accepted_at"),
  onTripSupportPaymentIntentId: varchar("on_trip_support_payment_intent_id"),
  sourcePurchaseId: varchar("source_purchase_id"),
}, (table) => ({
  destinationIdx: index("expert_requests_destination_idx").on(table.destinationCity),
  statusIdx: index("expert_requests_status_idx").on(table.status),
}));

// === Concierge Requests (CON-A.P3 / N5) ===
// Intent log for the pay-per-use Concierge layer. Persists every concierge request
// — including guest previews — for funnel metrics and resume-after-abandonment.
// userId is nullable so the guest hook (D6) is captured the same way as authed flows.
// chosenTier is null until the user picks a delivery tier (Phase 5 router writes it).
export const conciergeRequestStatuses = ["draft", "quoted", "selected", "paid", "delivered", "abandoned"] as const;
export type ConciergeRequestStatus = (typeof conciergeRequestStatuses)[number];

export const conciergeTiers = ["ai", "expert", "full"] as const;
export type ConciergeTier = (typeof conciergeTiers)[number];

export const conciergeRequests = pgTable("concierge_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id"), // nullable: guests can submit intent before sign-up
  intent: text("intent").notNull(),
  eventType: text("event_type"),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  cartId: text("cart_id"),
  chosenTier: text("chosen_tier"), // ai | expert | full — null until the user picks
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertConciergeRequestSchema = createInsertSchema(conciergeRequests).omit({ id: true, createdAt: true });
export type ConciergeRequest = typeof conciergeRequests.$inferSelect;
export type InsertConciergeRequest = z.infer<typeof insertConciergeRequestSchema>;

// === Event Packages (CON-A.P8 / N6) ===
// Full / Done-for-You catalog. Admin-curated listings the Concierge surface
// presents as "quote on request" for high-stakes events (weddings, proposals,
// corporate, etc.). Phase A is catalog-only; the transactional flow (quote
// → approve → PI → workspace + provider bundle) is Phase C / C1.
export const eventPackageStatuses = ["active", "paused", "archived"] as const;
export type EventPackageStatus = (typeof eventPackageStatuses)[number];

export const eventPackages = pgTable("event_packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventType: text("event_type").notNull(),
  market: text("market").notNull(), // city / region name (matched ilike against destination)
  title: text("title").notNull(),
  description: text("description"),
  priceFromCents: integer("price_from_cents"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // Migration 019 / baseline: partial indexes for active-package queries.
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("event_packages_event_type_idx").on(table.eventType).where(sql`status = 'active'`),
  index("event_packages_market_idx").on(table.market).where(sql`status = 'active'`),
]);

export const insertEventPackageSchema = createInsertSchema(eventPackages).omit({ id: true, createdAt: true, updatedAt: true });
export type EventPackage = typeof eventPackages.$inferSelect;
export type InsertEventPackage = z.infer<typeof insertEventPackageSchema>;

// === Event Coordination Profiles (Phase 4 / CON-A.P4) ===
// Config-driven event-type profiles. One row per event type (wedding, proposal,
// birthday, corporate, etc.). The generic event-coordination.service.ts reads the
// profile for the event type and builds the timeline, vendor matrix, and sequencing
// from these data rows — no per-event-type code paths.
export const eventCoordinationProfiles = pgTable("event_coordination_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventType: text("event_type").notNull().unique(), // wedding, proposal, birthday, corporate
  anchorType: text("anchor_type").notNull(), // ceremony_time, proposal_moment, keynote_time, etc.
  // vendorMatrix: JSON of { category: string, required: boolean, priority: "critical"|"high"|"medium"|"low" }
  vendorMatrix: jsonb("vendor_matrix").$type<Array<{
    category: string;
    required: boolean;
    priority: "critical" | "high" | "medium" | "low";
    label: string;
    blocks: string[]; // which timeline blocks this vendor covers
  }>>().default([]),
  // sequencingRuleset: JSON of timeline blocks with offsets from anchor (in minutes)
  sequencingRuleset: jsonb("sequencing_ruleset").$type<Array<{
    key: string;
    label: string;
    offset: number; // minutes from anchor (negative = before)
    duration: number; // minutes
    isLocked: boolean; // immovable anchor
  }>>().default([]),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEventCoordinationProfileSchema = createInsertSchema(eventCoordinationProfiles).omit({ id: true, createdAt: true, updatedAt: true });
export type EventCoordinationProfile = typeof eventCoordinationProfiles.$inferSelect;
export type InsertEventCoordinationProfile = z.infer<typeof insertEventCoordinationProfileSchema>;

export const savedTrips = pgTable("saved_trips", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id"),
  variantId: text("variant_id"),
  comparisonId: text("comparison_id"),
  notes: text("notes"),
  savedAt: timestamp("saved_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
  priceSnapshot: decimal("price_snapshot"),
  remindersSent: integer("reminders_sent").default(0),
  status: text("status").default("active"),
});


export const tripItems = pgTable("trip_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  tripId: varchar("trip_id", { length: 255 }).notNull().references(() => trips.id, { onDelete: "cascade" }),
  itemType: varchar("item_type", { length: 20 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  date: date("date").notNull(),
  time: time("time"),
  duration: varchar("duration", { length: 50 }),
  dayNumber: integer("day_number"),
  orderInDay: integer("order_in_day").default(0),
  price: decimal("price").notNull().default("0"),
  isPriceEstimated: boolean("is_price_estimated").default(true),
  currency: varchar("currency", { length: 3 }).default("USD"),
  locationName: varchar("location_name", { length: 255 }),
  latitude: decimal("latitude"),
  longitude: decimal("longitude"),
  address: text("address"),
  providerId: varchar("provider_id", { length: 255 }),
  bookingType: varchar("booking_type", { length: 20 }),
  externalUrl: text("external_url"),
  affiliatePartner: varchar("affiliate_partner", { length: 50 }),
  bookingStatus: varchar("booking_status", { length: 20 }).default("not_booked"),
  confirmationCode: varchar("confirmation_code", { length: 100 }),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const bookingRequests = pgTable("booking_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: varchar("user_id", { length: 255 }).notNull(),
  tripItemId: uuid("trip_item_id"),
  providerId: varchar("provider_id", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("pending_provider"),
  requestedDate: date("requested_date").notNull(),
  requestedTime: time("requested_time"),
  travelers: integer("travelers").notNull(),
  specialRequests: text("special_requests"),
  providerResponse: text("provider_response"),
  respondedAt: timestamp("responded_at"),
  responseExpiresAt: timestamp("response_expires_at"),
  counterDate: date("counter_date"),
  counterTime: time("counter_time"),
  counterPrice: decimal("counter_price"),
  counterMessage: text("counter_message"),
  bookingId: uuid("booking_id"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// DROPPED — Partner Demand 2C (ledger 2026-08-17-partner-demand-2c-sunset, migration 242). The
// `provider_availability` table was a confirmed ORPHAN: 0 rows in prod (R7 Q4), NO insert path
// anywhere in the repo, and no readers — declared availability lives in
// `provider_availability_schedule` + `provider_blackout_dates`, bookable truth in
// `vendor_availability_slots`. Its one live writer (a no-op UPDATE on the booking-confirm path)
// was removed first. The declaration is deleted here so the deploy push does not recreate the
// table after migration 242 drops it (publish-trap rule). Do NOT confuse with the LIVE
// `providerAvailabilitySchedule` (a different table) or the React `ProviderAvailability` page.

export const expertHandoffs = pgTable("expert_handoffs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tripId: varchar("trip_id", { length: 255 }).notNull(),
  expertId: varchar("expert_id", { length: 255 }).notNull(),
  userId: varchar("user_id", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("pending"),
  originalItinerary: jsonb("original_itinerary").notNull(),
  modifiedItinerary: jsonb("modified_itinerary"),
  expertNotes: text("expert_notes"),
  userFeedback: text("user_feedback"),
  canBookOnBehalf: boolean("can_book_on_behalf").default(false),
  bookingsMade: jsonb("bookings_made").default([]),
  expertFee: decimal("expert_fee"),
  feePaid: boolean("fee_paid").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  acceptedAt: timestamp("accepted_at"),
  completedAt: timestamp("completed_at"),
  userApprovedAt: timestamp("user_approved_at"),
});

export const providerPricing = pgTable("provider_pricing", {
  id: uuid("id").primaryKey().defaultRandom(),
  providerId: varchar("provider_id", { length: 255 }).notNull(),
  serviceId: uuid("service_id"),
  pricingType: varchar("pricing_type", { length: 20 }).notNull(),
  basePrice: decimal("base_price"),
  currency: varchar("currency", { length: 3 }).default("USD"),
  seasonalPricing: jsonb("seasonal_pricing"),
  dateOverrides: jsonb("date_overrides"),
  requiresQuote: boolean("requires_quote").default(false),
  estimatedRangeMin: decimal("estimated_range_min"),
  estimatedRangeMax: decimal("estimated_range_max"),
  perPerson: boolean("per_person").default(false),
  groupDiscounts: jsonb("group_discounts"),
  requiresDeposit: boolean("requires_deposit").default(false),
  depositType: varchar("deposit_type", { length: 20 }),
  depositAmount: decimal("deposit_amount"),
  depositPercentage: integer("deposit_percentage"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const sharedTrips = pgTable("shared_trips", {
  id: uuid("id").primaryKey().defaultRandom(),
  variantId: text("variant_id"),
  comparisonId: text("comparison_id"),
  sharedBy: text("shared_by"),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  shareToken: text("share_token").notNull(),
  views: integer("views").default(0),
  bookings: integer("bookings").default(0),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const travelpayoutsCache = pgTable("travelpayouts_cache", {
  id: uuid("id").primaryKey().defaultRandom(),
  brand: varchar("brand", { length: 100 }).notNull(),
  cacheKey: varchar("cache_key", { length: 500 }).notNull().unique(),
  data: jsonb("data").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  // refreshedAt is stamped on every upsert (onConflictDoUpdate) by shared-cache.service.ts.
  // It reflects the true last-refresh time, unlike createdAt which is immutable after first insert.
  // No default: pre-migration rows carry NULL, surfaced as "unknown" by the status endpoint.
  refreshedAt: timestamp("refreshed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertTravelpayoutsCacheSchema = createInsertSchema(travelpayoutsCache).omit({ id: true, createdAt: true });
export type InsertTravelpayoutsCache = z.infer<typeof insertTravelpayoutsCacheSchema>;
export type TravelpayoutsCache = typeof travelpayoutsCache.$inferSelect;

export const sharedTripViews = pgTable("shared_trip_views", {
  id: uuid("id").primaryKey().defaultRandom(),
  sharedTripId: uuid("shared_trip_id"),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  viewerIp: text("viewer_ip"),
  viewerCountry: text("viewer_country"),
  viewedAt: timestamp("viewed_at").defaultNow(),
});

export const reminderEmails = pgTable("reminder_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  savedTripId: uuid("saved_trip_id").notNull(),
  sentAt: timestamp("sent_at").defaultNow(),
  reminderType: text("reminder_type").notNull(),
  status: text("status").notNull().default("sent"),
});

export const leadRoutingLogs = pgTable("lead_routing_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tripId: uuid("trip_id"),
  userId: varchar("user_id", { length: 255 }),
  destination: varchar("destination", { length: 255 }),
  topic: varchar("topic", { length: 255 }),
  assignedExpertId: varchar("assigned_expert_id", { length: 255 }),
  topScore: integer("top_score"),
  scoresJson: jsonb("scores_json"),
  overriddenBy: varchar("overridden_by", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  tripIdIdx: index("lead_routing_logs_trip_id_idx").on(table.tripId),
}));

export const bookingFeeConfigs = pgTable("booking_fee_configs", {
  id: uuid("id").primaryKey().defaultRandom(),
  category: varchar("category", { length: 50 }).notNull().unique(),
  platformFeePercent: decimal("platform_fee_percent", { precision: 5, scale: 2 }).default("12.00"),
  expertSharePercent: decimal("expert_share_percent", { precision: 5, scale: 2 }).default("75.00"),
  aiKeeps100: boolean("ai_keeps_100").default(true),
  minFee: decimal("min_fee", { precision: 10, scale: 2 }),
  maxFee: decimal("max_fee", { precision: 10, scale: 2 }),
  isActive: boolean("is_active").default(true),
  // Insurance tier (FEE-2 Phase 2)
  insuranceEnabled: boolean("insurance_enabled").default(false),
  insuranceRatePercent: decimal("insurance_rate_percent", { precision: 5, scale: 2 }).default("0.00"),
  insuranceAppliesTo: jsonb("insurance_applies_to").default([]),
  updatedBy: varchar("updated_by", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type BookingFeeConfig = typeof bookingFeeConfigs.$inferSelect;
export const insertBookingFeeConfigSchema = createInsertSchema(bookingFeeConfigs).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertBookingFeeConfig = z.infer<typeof insertBookingFeeConfigSchema>;

// ─── Master Integration Brief — Phase 1 (taxonomy + fee_bands) ───────────────
// fee_bands: single source of truth for rates. Replaces booking_fee_configs.
// Percent bands store decimals (0.25 = 25 %). Flat bands store USD (49.99 = $49.99). // fee-literal-ok: schema comment describing format, fees resolve from config
export const feeBands = pgTable("fee_bands", {
  id: uuid("id").primaryKey().defaultRandom(),
  bandKey: varchar("band_key", { length: 100 }).notNull().unique(),
  rateType: varchar("rate_type", { length: 10 }).notNull(), // 'percent' | 'flat' | 'flat_cents' | 'count' | 'rule'
  defaultRate: decimal("default_rate", { precision: 10, scale: 4 }).notNull(),
  minRate: decimal("min_rate", { precision: 10, scale: 4 }),
  maxRate: decimal("max_rate", { precision: 10, scale: 4 }),
  // Per-booking DOLLAR ceiling on the resolved amount (NULL = uncapped). Distinct from maxRate,
  // which bounds the RATE. D1 (fee-ledger lane, migration 178): the traveler service fee is
  // "0.07, capped at $25.00 per booking (cap enforced at resolution ... not in code)", so the cap
  // is band data, not a constant. Declared here because migration 178 creates it and the resolver
  // depends on it — an undeclared column is dropped by the Autoscale deploy-push (CLAUDE.md).
  maxAmount: decimal("max_amount", { precision: 10, scale: 2 }),
  displayName: text("display_name"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  updatedBy: varchar("updated_by", { length: 255 }),
  asOfDate: date("as_of_date"),
  reviewDate: date("review_date"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // Migration 031: partial index for active-band lookups.
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("idx_fee_bands_active").on(table.isActive).where(sql`is_active = true`),
]);
export type FeeBand = typeof feeBands.$inferSelect;
export const insertFeeBandSchema = createInsertSchema(feeBands).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertFeeBand = z.infer<typeof insertFeeBandSchema>;

// ─── Plan pricing ledger ─────────────────────────────────────────────────────
// Every purchasable plan is a row. `priceCents` is authoritative for plan
// pricing; interval='trip' denotes a per-trip entitlement rather than a
// recurring subscription.
export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: varchar("key", { length: 64 }).notNull().unique(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  interval: varchar("interval", { length: 20 }).notNull(),
  // Ledger `2026-09-21-plan-stripe-price-ids`, migration 317. The Stripe Price the checkout rail
  // subscribes a member to. TWO columns, one per Stripe MODE, because a price id is mode-scoped:
  // a `price_…` created in test mode does not exist in live mode and vice versa. One column would
  // mean a database restored from production into dev carries a LIVE price id that the dev
  // (sk_test_) key cannot use — and the reverse in the other direction.
  //
  // `price_cents` above stays the DISPLAYED amount and is NOT replaced: it is what `/pricing`
  // renders, it exists for all three plans including `trip_pass` (which is charged by
  // PaymentIntent, not by a subscription), and nothing here is a fee or a rate (§8 untouched).
  // Stripe remains the authority on what is actually charged for a subscription.
  //
  // Additive, NULLABLE, NO DEFAULT and NO CHECK (the publish-trap posture — migrations
  // 181/195/…/315). NULL = NO PRICE CONFIGURED FOR THAT MODE, which the resolver reports by name
  // and never papers over: a plan that cannot be subscribed to must say so rather than fall back
  // to the other mode's id (§13).
  stripePriceIdTest: varchar("stripe_price_id_test", { length: 255 }),
  stripePriceIdLive: varchar("stripe_price_id_live", { length: 255 }),
  allowances: jsonb("allowances").notNull().default({}),
  active: boolean("active").notNull().default(true),
  effectiveFrom: date("effective_from").notNull(),
  betaFreeUntil: date("beta_free_until"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export type Plan = typeof plans.$inferSelect;
// #PS18 (ruling 46, §19): new insert schemas must be .pick()-based allowlists,
// never .omit()-based denylists — the omit-schema-ratchet guard fails any net-new
// denylist call site. This lists every client-writable column explicitly.
export const insertPlanSchema = createInsertSchema(plans).pick({
  key: true,
  name: true,
  priceCents: true,
  interval: true,
  allowances: true,
  active: true,
  effectiveFrom: true,
  betaFreeUntil: true,
});
export type InsertPlan = z.infer<typeof insertPlanSchema>;

// ─── Plan memberships (the one user-level entitlement record) ────────────────
// Introduced by the Plus-occasions lane (ledger 2026-08-27-plus-is-delivery, migration 260)
// as the minimal contract the delivery gate needs. It is the SINGLE entitlement table for the
// recurring/annual plans — plan_key 'plus_annual' | 'pro_monthly' (the same row serves Pro's
// beta-free grant via source='beta'). Trip Pass stays PER-TRIP and is deliberately NOT here.
//   · THIS lane READS it: isActivePlus(userId) = a row with status='active' AND
//     current_period_end > now() (see server/services/plan-membership.service.ts).
//   · The separate Plus-checkout lane later WRITES source='stripe' rows from the Stripe
//     subscription webhook — it POPULATES this table, it does not redefine it.
//   · Proof / manual grants are source='manual'; Pro beta grants source='beta'.
// No UNIQUE(user, plan): a user accrues history (lapsed → re-subscribed) as separate rows, and
// isActivePlus matches ANY live row. No DB CHECK on status/plan_key/source — validated app-side
// (migration-181/195 publish-trap posture). Declared here per the publish-trap rule.
export const planMemberships = pgTable("plan_memberships", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  planKey: varchar("plan_key", { length: 64 }).notNull(), // 'plus_annual' | 'pro_monthly'
  status: varchar("status", { length: 20 }).notNull().default("active"), // 'active' | 'lapsed' | 'cancelled'
  currentPeriodStart: timestamp("current_period_start"),
  currentPeriodEnd: timestamp("current_period_end"),
  source: varchar("source", { length: 20 }).notNull().default("manual"), // 'stripe' | 'manual' | 'beta'
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("plan_memberships_user_idx").on(table.userId),
  index("plan_memberships_user_plan_idx").on(table.userId, table.planKey),
  // Ledger `2026-09-21-membership-writer`, migration 316. THE IDEMPOTENCY KEY of the ONE
  // membership writer: Stripe redelivers webhooks, and without a unique constraint a redelivery
  // would insert a SECOND row for the same subscription, after which `getActiveMembership`'s
  // "most-recent period wins" would silently pick between duplicates. §15 requires the STATEMENT
  // to be the guard, so the writer is an `INSERT … ON CONFLICT (stripe_subscription_id) DO
  // UPDATE` and this index is what makes that conflict target exist.
  //
  // PARTIAL (`WHERE stripe_subscription_id IS NOT NULL`) because `source` may be 'manual' or
  // 'beta' — a hand-granted membership carries no subscription id, and several of those must be
  // able to coexist. A plain UNIQUE would collapse every non-Stripe grant into one row.
  //
  // DECLARED HERE, not only in the migration: an index `shared/schema.ts` does not declare is
  // DROPPED by the Replit deploy push and never recreated, because the migration is already
  // stamped (CLAUDE.md's publish-trap rule, and the `sb_idempotency_key_idx` incident it cites).
  // Same posture as `trip_entitlements`' two partial uniques.
  uniqueIndex("plan_memberships_stripe_subscription_uniq")
    .on(table.stripeSubscriptionId)
    .where(sql`stripe_subscription_id IS NOT NULL`),
]);
export type PlanMembership = typeof planMemberships.$inferSelect;

// ─── Trip entitlements (the one PER-TRIP entitlement record) ─────────────────
// Ruling 2026-08-29-trip-pass, migration 262. Trip Pass is per-trip: for its ONE trip it
// grants up to TRIP_PASS_RUNS_PER_TRIP optimizer runs (R-ac, default 5) + unlimited AI Concierge
// tasks (charge suppression), one expert
// revision (snapshot-recorded, unenforced until the expert-flow lane), and the traveler
// service-fee waiver (the rails-waiver mechanism, basis 'trip_pass'). It NEVER discounts
// commissions and it is deliberately NOT plan_memberships (user-level, Plus/Pro).
//   · allowances_snapshot is FROZEN at purchase from the plans row — later price/allowance
//     changes never alter a sold pass.
//   · ONE active pass per trip (partial unique index below); a second purchase is rejected
//     BEFORE any PaymentIntent.
//   · source_payment_id is PAYMENT IDENTITY (§19a): written ONLY by the server-side grant
//     path from a Stripe-verified PaymentIntent. There is deliberately NO createInsertSchema
//     for this table — nothing here is ever parsed off a request body (#PS18 posture).
//   · source (ledger 2026-08-29-trip-pass-provenance, migration 264) records PROVENANCE —
//     'stripe' | 'manual' | 'beta', mirroring plan_memberships.source. No DB CHECK
//     (publish-trap rule); the vocabulary is enforced by grantTripPass, service-layer.
//     The manual/beta path is now a first-class §19a-sanctioned writer: grantTripPass
//     requires a real source_payment_id for 'stripe' and requires source_payment_id be
//     NULL for 'manual'/'beta' — a manual grant never carries a fabricated payment id.
// Both partial unique indexes are DECLARED here (deploy-push durability rule) and must stay
// byte-identical to migration 262's CREATE INDEX statements.
export const tripEntitlements = pgTable("trip_entitlements", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  planKey: varchar("plan_key", { length: 64 }).notNull(), // 'trip_pass'
  status: varchar("status", { length: 20 }).notNull().default("active"), // 'active' | 'revoked'
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  sourcePaymentId: varchar("source_payment_id", { length: 255 }),
  source: varchar("source", { length: 20 }).notNull().default("stripe"), // 'stripe' | 'manual' | 'beta' | 'qa' (admin zero-charge QA issue, ledger 2026-10-08-qa-trip-pass-issue)
  allowancesSnapshot: jsonb("allowances_snapshot").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("trip_entitlements_active_trip_uniq")
    .on(table.tripId)
    .where(sql`${table.status} = 'active'`),
  uniqueIndex("trip_entitlements_source_payment_uniq")
    .on(table.sourcePaymentId)
    .where(sql`${table.sourcePaymentId} IS NOT NULL`),
]);
export type TripEntitlement = typeof tripEntitlements.$inferSelect;

// ─── Trip finals — the versioned, immutable plan snapshot ("Make final") ─────
// Trip Card rebuild Phase 1 (ledger 2026-08-31-two-surfaces-one-handoff, migration 269). One row
// per FINAL cut of a trip's plan: `version` monotonically increases per trip, `snapshot` freezes
// the plan (trip-level fields + the ordered itinerary items) as it stood at Finalize, and
// `content_hash` is the plan FINGERPRINT that drives the idempotent re-final rule — re-finalizing an
// unchanged plan writes NO new version (the loser is a no-op), a changed plan writes version N+1.
// The fingerprint deliberately EXCLUDES live booking status (routing_status / booking_id /
// booking_status / actual_cost / confirmation / references), so buying a stop after Finalize is not
// a plan edit and never forks a spurious version — the card renders the frozen snapshot joined to
// LIVE booking rows (Phase 2), never a stale money blob (drift-audit row 6). Additive, no DB CHECK
// (publish-trap posture); server-authored ONLY — there is deliberately NO createInsertSchema on this
// table (§19: nothing client-reachable), the `finalizeTrip` service is its sole writer. `snapshot`
// is append-only history and is never mutated after insert. ON DELETE CASCADE with the trip;
// `finalized_by` is ON DELETE SET NULL so a deleted actor never destroys the historical final.
// UNIQUE (trip_id, version) is DECLARED here (not only in the migration) so the deploy push keeps it
// — the concurrency guard for version numbering under a race (§15).
export const tripFinals = pgTable("trip_finals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  contentHash: varchar("content_hash", { length: 64 }).notNull(),
  finalizedBy: varchar("finalized_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("trip_finals_trip_version_uniq").on(table.tripId, table.version),
  index("trip_finals_trip_idx").on(table.tripId),
]);
export type TripFinal = typeof tripFinals.$inferSelect;

// ─── Plus occasions (the member's recurring/one-off personal dates) ──────────
// Ledger 2026-08-27-plus-is-delivery, migration 260. For each ACTIVE occasion whose date is
// within the 14-day lead window, the occasion-drafts scheduler builds ONE AI-Concierge draft
// slip from the member's home city and notifies them. template_key selects the occasion
// template (date_night | birthday | proposal | celebration | …); recurrence drives the next
// cycle. No DB CHECK on template_key/recurrence — validated app-side (publish-trap posture).
export const occasions = pgTable("occasions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  templateKey: varchar("template_key", { length: 64 }).notNull(),
  occasionDate: date("occasion_date").notNull(),
  recurrence: varchar("recurrence", { length: 20 }).notNull().default("none"), // 'none'|'annual'|'biweekly'
  label: varchar("label", { length: 200 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("occasions_user_idx").on(table.userId),
  index("occasions_active_date_idx").on(table.active, table.occasionDate),
]);
export type Occasion = typeof occasions.$inferSelect;
// #PS18 (§19): new insert schemas are .pick()-based allowlists. user_id is NOT picked — it is
// stamped server-side from the session (§14 identity), never trusted from the body.
export const insertOccasionSchema = createInsertSchema(occasions).pick({
  templateKey: true,
  occasionDate: true,
  recurrence: true,
  label: true,
  active: true,
});
export type InsertOccasion = z.infer<typeof insertOccasionSchema>;

// ─── Occasion drafts (the idempotency ledger) ────────────────────────────────
// One row per occasion per generated cycle — the ledger that makes the scheduler idempotent so
// a re-run, an hourly pass, or a double-fire (external endpoint + in-process timer) produces
// exactly ONE draft. It follows the §15 CLAIM → generate → PROMOTE spine:
//   · claim: INSERT ... ON CONFLICT (occasion_id, cycle_key) DO NOTHING RETURNING — only the
//     winner generates; a loser skips. claimed_at is the lease stamp.
//   · promote: generated_at + trip_id are stamped ONLY after the trip is written, via an atomic
//     conditional (WHERE generated_at IS NULL). A stale claim (crashed before generating) is
//     reclaimed after a TTL, never rolled back (§15b).
// The dedupe key is (occasion_id, cycle_key). cycle_key is the concrete target occurrence date
// (YYYY-MM-DD), so it is unique per cycle for ANY recurrence (annual/biweekly/none) — a bare
// year cannot express a biweekly cycle. occasion_year is retained as a report/convenience field.
// Never client-reachable (server-only inserts) → no createInsertSchema here.
export const occasionDrafts = pgTable("occasion_drafts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  occasionId: varchar("occasion_id").notNull().references(() => occasions.id, { onDelete: "cascade" }),
  cycleKey: varchar("cycle_key", { length: 32 }).notNull(),
  occasionYear: integer("occasion_year").notNull(),
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  claimedAt: timestamp("claimed_at").defaultNow(), // §15 claim/lease time
  generatedAt: timestamp("generated_at"), // set only after the trip is written (promotion)
  notifiedAt: timestamp("notified_at"), // set only after the reminder email is enqueued
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("occasion_drafts_occasion_cycle_unique").on(table.occasionId, table.cycleKey),
  index("occasion_drafts_occasion_idx").on(table.occasionId),
]);
export type OccasionDraft = typeof occasionDrafts.$inferSelect;

// platform_settings: key/value rows for cross-cutting flags.
// First user: active_provider_commission_policy = 'beta_flat' | 'tiered'.
export const platformSettingsTable = pgTable("platform_settings", {
  settingKey: varchar("setting_key", { length: 100 }).primaryKey(),
  settingValue: text("setting_value").notNull(),
  description: text("description"),
  updatedBy: varchar("updated_by", { length: 255 }),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type PlatformSetting = typeof platformSettingsTable.$inferSelect;
export const insertPlatformSettingSchema = createInsertSchema(platformSettingsTable).omit({ updatedAt: true });
export type InsertPlatformSetting = z.infer<typeof insertPlatformSettingSchema>;

// template_category_matrix per SEED_DATA §3.
// (templateKey, categoryKey) composite PK; strength = 'REQ' | 'REC' | 'OPT'.
export const templateCategoryMatrix = pgTable("template_category_matrix", {
  templateKey: varchar("template_key", { length: 50 }).notNull(),
  categoryKey: varchar("category_key", { length: 100 }).notNull(),
  strength: varchar("strength", { length: 3 }).notNull(), // 'REQ' | 'REC' | 'OPT'
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  pk: primaryKey({ name: "template_category_matrix_pk", columns: [table.templateKey, table.categoryKey] }),
}));
export type TemplateCategoryMatrixRow = typeof templateCategoryMatrix.$inferSelect;
export const insertTemplateCategoryMatrixSchema = createInsertSchema(templateCategoryMatrix).omit({ createdAt: true });
export type InsertTemplateCategoryMatrixRow = z.infer<typeof insertTemplateCategoryMatrixSchema>;

// ─── Master Integration Brief — Phase 2 (offering types catalogs) ────────────
// Three "expert offering" concepts coexist in this codebase. Their roles:
//   expertOfferingTypes      = THE TYPE CATALOG (read-only vocabulary, this Phase 2 addition).
//                              Feeds /earn, ask-an-expert picker, expert profiles.
//   expertSelectedServices   = THE EXPERT'S CHOSEN INSTANCES (their selected templates).
//   expertServiceOfferings   = LEGACY template catalog (kept around for back-compat,
//                              not a write target per CLAUDE.md / migration 013).
// Forward direction (NOT Phase 2 scope): eventually expertSelectedServices should
// reference expertOfferingTypes so this catalog becomes the selection vocabulary.
//
// serviceOfferingTypes is the provider-side equivalent — the read-only catalog
// of named offerings (Airport Driver, Tea Ceremony Host, …) keyed to
// service_categories.category_key. Does NOT write bookings (canonical = provider_services).

export const serviceOfferingTypes = pgTable("service_offering_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  offeringTypeKey: varchar("offering_type_key", { length: 100 }).notNull().unique(),
  // Soft reference to service_categories.category_key (enforced by Phase 2 completeness gate).
  categoryKey: varchar("category_key", { length: 100 }).notNull(),
  displayName: text("display_name").notNull(),
  tagline: text("tagline"),
  isSurprising: boolean("is_surprising").notNull().default(false),
  // Array of market slugs (e.g. ['kyoto', 'edinburgh']). NULL = universal.
  marketScoped: text("market_scoped").array(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type ServiceOfferingType = typeof serviceOfferingTypes.$inferSelect;
export const insertServiceOfferingTypeSchema = createInsertSchema(serviceOfferingTypes).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertServiceOfferingType = z.infer<typeof insertServiceOfferingTypeSchema>;

export const expertOfferingTypes = pgTable("expert_offering_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  offeringTypeKey: varchar("offering_type_key", { length: 100 }).notNull().unique(),
  // Enum: advisory | planning | coordination | live_support | specialized (CHECK at DB level).
  serviceTier: varchar("service_tier", { length: 20 }).notNull(),
  displayName: text("display_name").notNull(),
  tagline: text("tagline"),
  // Array: chat | written | video | live_text | done_for_you (CHECK at DB level via gate).
  deliveryFormats: text("delivery_formats").array().notNull().default([]),
  isSurprising: boolean("is_surprising").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type ExpertOfferingType = typeof expertOfferingTypes.$inferSelect;
export const insertExpertOfferingTypeSchema = createInsertSchema(expertOfferingTypes).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertExpertOfferingType = z.infer<typeof insertExpertOfferingTypeSchema>;

// ─── Master Integration Brief — Phase 5 (Upsell engine) ──────────────────────
// upsell_slot_config: per-surface admin-tunable knobs. The dominance contract
// (relevance can never be overridden by revenue across a band) is enforced
// in upsell-engine.service.ts via min(revenueWeight, revenueCap) ≤ bandWidth.
// upsell_impressions: attribution log used to tune weights empirically.
export const upsellSlotConfig = pgTable("upsell_slot_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  surface: varchar("surface", { length: 50 }).notNull().unique(),
  maxItems: integer("max_items").notNull().default(3),
  revenueWeight: decimal("revenue_weight", { precision: 5, scale: 4 }).notNull().default("0.15"),
  revenueCap: decimal("revenue_cap", { precision: 5, scale: 4 }).notNull().default("0.15"),
  frequencyCapHours: integer("frequency_cap_hours").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  updatedBy: varchar("updated_by", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type UpsellSlotConfig = typeof upsellSlotConfig.$inferSelect;
export const insertUpsellSlotConfigSchema = createInsertSchema(upsellSlotConfig).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertUpsellSlotConfig = z.infer<typeof insertUpsellSlotConfigSchema>;

export const upsellImpressions = pgTable("upsell_impressions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tripId: varchar("trip_id", { length: 255 }),
  guestSessionId: varchar("guest_session_id", { length: 255 }),
  userId: varchar("user_id", { length: 255 }),
  surface: varchar("surface", { length: 50 }).notNull(),
  offeringId: varchar("offering_id", { length: 255 }).notNull(),
  categoryKey: varchar("category_key", { length: 100 }),
  sourceType: varchar("source_type", { length: 30 }),
  relevanceScore: decimal("relevance_score", { precision: 6, scale: 4 }),
  revenueScore: decimal("revenue_score", { precision: 6, scale: 4 }),
  finalScore: decimal("final_score", { precision: 6, scale: 4 }),
  rankPosition: integer("rank_position"),
  shownAt: timestamp("shown_at").notNull().defaultNow(),
  clicked: boolean("clicked").notNull().default(false),
  clickedAt: timestamp("clicked_at"),
  added: boolean("added").notNull().default(false),
  addedAt: timestamp("added_at"),
  booked: boolean("booked").notNull().default(false),
  bookedAt: timestamp("booked_at"),
});
export type UpsellImpression = typeof upsellImpressions.$inferSelect;
export const insertUpsellImpressionSchema = createInsertSchema(upsellImpressions).omit({ id: true, shownAt: true });
export type InsertUpsellImpression = z.infer<typeof insertUpsellImpressionSchema>;

// landing_moment_events (Landing v2.5, ruling 2026-09-01-landing-moments): attribution for the
// Moments section — mirrors upsell_impressions' session posture (guest_session_id + nullable
// user_id, NO PII beyond that token). One row per impression (slide ≥2s visible) or click
// (tab|dot|cta). The moment→trip→purchase funnel joins on moment_key (= trips.moment_key).
// Server-authored via an ALLOWLIST body schema at the route (§19), never createInsertSchema off
// the body. Declared here per the deploy-push durability rule (migration 270).
export const landingMomentEvents = pgTable("landing_moment_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  momentKey: varchar("moment_key", { length: 30 }).notNull(),
  kind: varchar("kind", { length: 20 }).notNull(), // impression | tab | dot | cta
  position: integer("position"),
  guestSessionId: varchar("guest_session_id", { length: 255 }),
  userId: varchar("user_id", { length: 255 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  momentKindIdx: index("idx_landing_moment_events_moment_kind").on(table.momentKey, table.kind),
  createdAtIdx: index("idx_landing_moment_events_created_at").on(table.createdAt),
}));
export type LandingMomentEvent = typeof landingMomentEvents.$inferSelect;

// job_heartbeats (internal-jobs-hardening, L6; migration 273): the "did this scheduled job actually
// run?" record. One row per internal job name, upserted by `runJob` when a pass really SUCCEEDED —
// never on an overlap/cap skip, so a job stuck in permanent overlap goes stale and says so.
//
// WHAT IT MEASURES: the LAST CRON-DRIVEN SUCCESS, not "job health" in general. The upsert lives in
// the /internal endpoint wrapper, so the in-process defense-in-depth timers never touch it — which
// is the point (it detects a dead cron channel even while a warm timer masks the symptom), and is
// why every surface that renders it must say "last cron-driven success". See the upsert site in
// server/services/job-heartbeats.service.ts for the full note.
//
// `last_result` holds an ALLOWLIST summary (booleans + numeric leaves + the bounded `reason` enum),
// never the raw result: the same rule the public CI log follows one layer out, for the same reason
// — reconciliation and earnings results are money-shaped. Declared here (table AND index) per the
// deploy-push durability rule; no CHECK (publish-trap posture).
export const jobHeartbeats = pgTable("job_heartbeats", {
  jobName: varchar("job_name", { length: 80 }).primaryKey(),
  lastSuccessAt: timestamp("last_success_at").notNull(),
  lastResult: jsonb("last_result"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  lastSuccessAtIdx: index("idx_job_heartbeats_last_success_at").on(table.lastSuccessAt),
}));
export type JobHeartbeat = typeof jobHeartbeats.$inferSelect;

// Phase 5.4 (step 6) — expert endorsements. Two scopes:
//   scope='trip'         → expert curates for a specific trip
//   scope='neighborhood' → lead endorses for a neighborhood (compounds across trips)
// XOR enforced at the DB via CHECK constraint (migration 050). Endorsements
// feed the relevance term only — never revenue — so the lead's pick can't
// be bought. See upsell-engine.service.ts.computeRelevance and the
// "endorsement raises relevance, not revenue" gate test.
export const upsellExpertEndorsements = pgTable("upsell_expert_endorsements", {
  id: uuid("id").primaryKey().defaultRandom(),
  expertId: varchar("expert_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "cascade" }),
  scope: varchar("scope", { length: 20 }).notNull(),    // 'trip' | 'neighborhood'
  tripId: varchar("trip_id", { length: 255 }),
  neighborhoodId: varchar("neighborhood_id"),
  offeringId: varchar("offering_id", { length: 255 }).notNull(),
  categoryKey: varchar("category_key", { length: 100 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type UpsellExpertEndorsement = typeof upsellExpertEndorsements.$inferSelect;
export const insertUpsellExpertEndorsementSchema = createInsertSchema(upsellExpertEndorsements).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertUpsellExpertEndorsement = z.infer<typeof insertUpsellExpertEndorsementSchema>;

// === Provider Settings ===
export const providerSettings = pgTable("provider_settings", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  instantBooking: boolean("instant_booking").default(false),
  autoResponse: boolean("auto_response").default(true),
  minimumLeadTimeDays: integer("minimum_lead_time_days").default(7),
  targetResponseTimeHours: integer("target_response_time_hours").default(2),
  payoutFrequency: varchar("payout_frequency", { length: 20 }).default("monthly"), // weekly | biweekly | monthly
  minimumPayoutAmount: decimal("minimum_payout_amount", { precision: 10, scale: 2 }).default("100"),
  notificationsJson: jsonb("notifications_json").default({
    newBookings: true,
    bookingUpdates: true,
    messages: true,
    reviews: true,
    payouts: true,
    marketing: false,
  }),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertProviderSettingsSchema = createInsertSchema(providerSettings).omit({ id: true, updatedAt: true });
export type ProviderSettings = typeof providerSettings.$inferSelect;
export type InsertProviderSettings = z.infer<typeof insertProviderSettingsSchema>;

// === EA Client Relationships (Delegation System) ===

export const eaClientRelationships = pgTable("ea_client_relationships", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientUserId: varchar("client_user_id").references(() => users.id, { onDelete: "set null" }),
  clientEmail: varchar("client_email", { length: 255 }),
  displayName: varchar("display_name", { length: 100 }),
  notes: text("notes"),
  billingName: varchar("billing_name", { length: 255 }),
  billingEmail: varchar("billing_email", { length: 255 }),
  billingAddress: text("billing_address"),
  paymentNotes: text("payment_notes"),
  preferredCurrency: varchar("preferred_currency", { length: 10 }).default("USD"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEaClientRelationshipSchema = createInsertSchema(eaClientRelationships).omit({ id: true, createdAt: true, updatedAt: true });
export type EaClientRelationship = typeof eaClientRelationships.$inferSelect;
export type InsertEaClientRelationship = z.infer<typeof insertEaClientRelationshipSchema>;

// === EA Executive Management ===

export const eaExecutives = pgTable("ea_executives", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 150 }).notNull(),
  title: varchar("title", { length: 150 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  status: varchar("status", { length: 20 }).default("active"),
  preferences: jsonb("preferences").default({}),
  family: jsonb("family").default({}),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEaExecutiveSchema = createInsertSchema(eaExecutives).omit({ id: true, createdAt: true, updatedAt: true });
export type EaExecutive = typeof eaExecutives.$inferSelect;
export type InsertEaExecutive = z.infer<typeof insertEaExecutiveSchema>;

// === EA Event Coordination ===

export const eaEvents = pgTable("ea_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  executiveId: varchar("executive_id").references(() => eaExecutives.id, { onDelete: "set null" }),
  executiveName: varchar("executive_name", { length: 150 }),
  title: varchar("title", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).default("meeting"),
  date: timestamp("date"),
  venue: varchar("venue", { length: 255 }),
  guests: integer("guests").default(0),
  status: varchar("status", { length: 30 }).default("pending"),
  notes: text("notes"),
  giftNeeded: boolean("gift_needed").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEaEventSchema = createInsertSchema(eaEvents).omit({ id: true, createdAt: true, updatedAt: true });
export type EaEvent = typeof eaEvents.$inferSelect;
export type InsertEaEvent = z.infer<typeof insertEaEventSchema>;

// === EA Travel Arrangements ===

export const eaTravelArrangements = pgTable("ea_travel_arrangements", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  executiveId: varchar("executive_id").references(() => eaExecutives.id, { onDelete: "set null" }),
  executiveName: varchar("executive_name", { length: 150 }),
  title: varchar("title", { length: 255 }).notNull(),
  destination: varchar("destination", { length: 255 }),
  startDate: date("start_date"),
  endDate: date("end_date"),
  status: varchar("status", { length: 30 }).default("planning"),
  segments: jsonb("segments").default([]),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEaTravelArrangementSchema = createInsertSchema(eaTravelArrangements).omit({ id: true, createdAt: true, updatedAt: true });
export type EaTravelArrangement = typeof eaTravelArrangements.$inferSelect;
export type InsertEaTravelArrangement = z.infer<typeof insertEaTravelArrangementSchema>;

// === EA Gift Tracking ===

export const eaGifts = pgTable("ea_gifts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  executiveId: varchar("executive_id").references(() => eaExecutives.id, { onDelete: "set null" }),
  executiveName: varchar("executive_name", { length: 150 }),
  occasion: varchar("occasion", { length: 150 }).notNull(),
  occasionDate: date("occasion_date"),
  recipient: varchar("recipient", { length: 150 }),
  gift: varchar("gift", { length: 255 }),
  amount: decimal("amount", { precision: 10, scale: 2 }),
  status: varchar("status", { length: 30 }).default("pending"),
  rating: integer("rating"),
  giftNeeded: boolean("gift_needed").default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEaGiftSchema = createInsertSchema(eaGifts).omit({ id: true, createdAt: true });
export type EaGift = typeof eaGifts.$inferSelect;
export type InsertEaGift = z.infer<typeof insertEaGiftSchema>;

// === EA Saved Venues ===

export const eaSavedVenues = pgTable("ea_saved_venues", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).default("Restaurant"),
  location: varchar("location", { length: 255 }),
  rating: decimal("rating", { precision: 3, scale: 1 }),
  priceRange: varchar("price_range", { length: 10 }),
  notes: text("notes"),
  favorite: boolean("favorite").default(false),
  usedBy: text("used_by").array().default([]),
  lastUsed: date("last_used"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEaSavedVenueSchema = createInsertSchema(eaSavedVenues).omit({ id: true, createdAt: true });
export type EaSavedVenue = typeof eaSavedVenues.$inferSelect;
export type InsertEaSavedVenue = z.infer<typeof insertEaSavedVenueSchema>;

// === EA Communications Log ===

export const eaCommunications = pgTable("ea_communications", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  executiveId: varchar("executive_id").references(() => eaExecutives.id, { onDelete: "set null" }),
  executiveName: varchar("executive_name", { length: 150 }),
  type: varchar("type", { length: 20 }).default("email"),
  subject: varchar("subject", { length: 255 }).notNull(),
  recipient: varchar("recipient", { length: 255 }),
  status: varchar("status", { length: 30 }).default("sent"),
  body: text("body"),
  sentAt: timestamp("sent_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEaCommunicationSchema = createInsertSchema(eaCommunications).omit({ id: true, createdAt: true });
export type EaCommunication = typeof eaCommunications.$inferSelect;
export type InsertEaCommunication = z.infer<typeof insertEaCommunicationSchema>;

// === EA AI Tasks ===

export const eaAiTasks = pgTable("ea_ai_tasks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eaUserId: varchar("ea_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 100 }).notNull(),
  executiveName: varchar("executive_name", { length: 150 }),
  task: text("task").notNull(),
  status: varchar("status", { length: 20 }).default("pending"),
  confidence: integer("confidence").default(90),
  draft: text("draft"),
  options: jsonb("options").default([]),
  approvedAt: timestamp("approved_at"),
  rejectedAt: timestamp("rejected_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEaAiTaskSchema = createInsertSchema(eaAiTasks).omit({ id: true, createdAt: true, updatedAt: true });
export type EaAiTask = typeof eaAiTasks.$inferSelect;
export type InsertEaAiTask = z.infer<typeof insertEaAiTaskSchema>;

// === Local Expert Knowledge Nuggets ===

export const knowledgeNuggetTypeEnum = ["tip", "warning", "recommendation", "cultural-note", "hidden-cost"] as const;
export const knowledgeSeasonEnum = ["year-round", "spring", "summer", "fall", "winter"] as const;

export const localKnowledgeNuggets = pgTable("local_knowledge_nuggets", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertUserId: varchar("expert_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  nuggetType: varchar("nugget_type", { length: 30 }).notNull().default("tip"), // knowledgeNuggetTypeEnum
  city: varchar("city", { length: 150 }).notNull(),
  linkedPoi: varchar("linked_poi", { length: 255 }),
  linkedNeighbourhood: varchar("linked_neighbourhood", { length: 255 }),
  insight: text("insight").notNull(),
  targetAudience: text("target_audience"),
  notFor: text("not_for"),
  seasonality: jsonb("seasonality").default([]), // array of knowledgeSeasonEnum

  // ── Gem-promotion candidate path (2026-08-29-replit-gem-audit ruling 4; migration 262) ──
  // A nugget PROPOSED as a hidden gem enters the admin review + scoring queue.
  // Vocabulary is the §10 shared-queue set, app-enforced (NULL = never proposed;
  // 'submitted' | 'approved' | 'rejected') — no DB CHECK (migration-181 publish-trap
  // posture). PRIVILEGED FIELDS (§19): none of these are client-settable — they are
  // omitted from insertLocalKnowledgeNuggetSchema, stripped in createLocalKnowledgeNugget,
  // absent from the PATCH allowlist, and written ONLY by the propose/approve/reject
  // handlers' atomic conditional updates. Provenance: on approval the born gem's
  // curated_by_expert_id = this row's expert_user_id — carried through the rail,
  // never typed in (ruling 1: no fabricated attribution).
  promotionStatus: varchar("promotion_status", { length: 20 }),
  promotionSubmittedAt: timestamp("promotion_submitted_at"),
  promotionReviewedBy: varchar("promotion_reviewed_by", { length: 255 }),
  promotionReviewedAt: timestamp("promotion_reviewed_at"),
  promotionReviewNote: text("promotion_review_note"),
  promotedGemId: varchar("promoted_gem_id"),

  // ── Field-knowledge P1 depth (migration 272; Phase 0 D2 ratified with rider) ──
  // A nugget IS the P1 "place" row (this table is the gem-candidate host — companion §1 "writes
  // gem_candidates + depth note"), so a ratified P1 enters the propose → approve → birth-gem rail
  // above with no new consumer code. `insight` = do_this, `linked_poi` = name, `expert_user_id` =
  // curated-by. All additive-nullable, no CHECK. claim_id/claim_version/web_gap* are SERVER-ONLY
  // (written by the claim service at submit and by the Phase-2 scorer) — absent from the pick-based
  // insert schema below and stripped in createLocalKnowledgeNugget (§18 two-layer posture).
  claimId: varchar("claim_id").references(() => expertNeighborhoodClaims.id, { onDelete: "set null" }),
  claimVersion: integer("claim_version"),
  neighborhoodId: varchar("neighborhood_id").references(() => cityNeighborhoods.id, { onDelete: "set null" }),
  placeCategory: varchar("place_category", { length: 50 }),
  whenJson: jsonb("when_json"), // {hours, days, season} — structured; the scorer flags unparseable_when
  watchOut: text("watch_out"),
  priceBand: varchar("price_band", { length: 10 }),
  expertConfidence: varchar("expert_confidence", { length: 20 }),
  normalizedName: varchar("normalized_name", { length: 255 }), // Phase-4 independence join key
  webGap: varchar("web_gap", { length: 10 }), // found | partial | absent (ruling 2026-09-01-web-gap-check)
  webGapUrl: text("web_gap_url"),
  webGapCheckedAt: timestamp("web_gap_checked_at"),

  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  verifiedAt: timestamp("verified_at"),
  expiresAt: timestamp("expires_at"),
  officialSourceFactId: varchar("official_source_fact_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_local_knowledge_nuggets_claim").on(table.claimId),
]);

// PICK-based (allowlist) — Phase 0 D2 rider: the migration-272 columns must be unreachable by
// construction, and a `.omit()` list is exactly the shape nobody edits for a column that did not
// exist when it was written (§19). The pick set is the Content Studio composer's fields plus
// expertUserId, which the route spreads in from the SESSION before parsing (never from the body).
export const insertLocalKnowledgeNuggetSchema = createInsertSchema(localKnowledgeNuggets).pick({
  expertUserId: true,
  nuggetType: true,
  city: true,
  linkedPoi: true,
  linkedNeighbourhood: true,
  insight: true,
  targetAudience: true,
  notFor: true,
  seasonality: true,
});
export type LocalKnowledgeNugget = typeof localKnowledgeNuggets.$inferSelect;
export type InsertLocalKnowledgeNugget = z.infer<typeof insertLocalKnowledgeNuggetSchema>;

// nuggetPhotos — PORTED from #698 / migration 271 (ledger 2026-09-02-field-knowledge-v2-canonical):
// 2-4 photos per nugget for a Moments slideshow. Child-row pattern (dmo_extracted_places /
// service_route_points, §20/§22): ON DELETE CASCADE, UNIQUE (nugget_id, position). Photos arrive via
// the ruling-58 objstore rail ONLY (platform-served URLs, never hotlinks) — feeds the
// 2026-09-01-photo-tiers stock-photo replacement path, the Moments gate, and Phase-4 scout reports.
// Upload endpoint is Phase 2.
//
// LOAD-BEARING CONSENT INVARIANT (decision-maker ratified in #698, carried into v2): no
// public/non-owner consumer may EVER read a photo off this table unless the parent claim recorded
// consent — unless it can prove "we asked". The join path is
//   nugget_photos -> local_knowledge_nuggets.claim_id -> expert_neighborhood_claims.consent_at
// gated on `consent_at IS NOT NULL`. A photo on a nugget whose claim_id is NULL has NO consent
// anchor and must never be surfaced. In v2 this is CODE, not a comment: listConsentedNuggetPhotos
// (server/services/neighborhood-claims.service.ts) is the one read path and carries the join;
// submitClaim stamps consent_at in the same UPDATE that flips the claim to submitted, and every P1
// nugget it births carries claim_id. No createInsertSchema — nothing client-reachable creates rows.
export const nuggetPhotos = pgTable("nugget_photos", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  nuggetId: varchar("nugget_id").notNull().references(() => localKnowledgeNuggets.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  photoUrl: varchar("photo_url", { length: 500 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("nugget_photos_nugget_position_uniq").on(table.nuggetId, table.position),
]);
export type NuggetPhoto = typeof nuggetPhotos.$inferSelect;

// ─── Content Placement Rules ──────────────────────────────────────────────────
// Explicit mapping: content item → cities → surfaces → pulse threshold.
// Created manually by admins or auto-generated by the TravelPulse indexer.

export const contentPlacementRules = pgTable("content_placement_rules", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  contentSource: varchar("content_source", { length: 30 }).notNull(), // 'affiliate_product' | 'content_registry'
  sourceId: varchar("source_id", { length: 255 }).notNull(),           // ID in source table
  contentLabel: varchar("content_label", { length: 500 }),             // Display name for UI
  cityName: varchar("city_name", { length: 100 }).notNull(),
  country: varchar("country", { length: 100 }),
  surfaces: jsonb("surfaces").default([]).$type<string[]>(),           // Array of SurfaceSlug
  minPulseScore: integer("min_pulse_score").default(0),                // City pulse score threshold
  isPinned: boolean("is_pinned").default(false),                       // Ignore pulse threshold
  isAutoTagged: boolean("is_auto_tagged").default(false),              // Created by auto-indexer
  isActive: boolean("is_active").default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContentPlacementRuleSchema = createInsertSchema(contentPlacementRules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type ContentPlacementRule = typeof contentPlacementRules.$inferSelect;
export type InsertContentPlacementRule = z.infer<typeof insertContentPlacementRuleSchema>;

// === Visa Requirements Cache ===

export const visaRequirementsCache = pgTable("visa_requirements_cache", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  passportCountry: varchar("passport_country", { length: 100 }).notNull(),
  destinationCountry: varchar("destination_country", { length: 100 }).notNull(),
  visaRequired: boolean("visa_required").notNull(),
  visaTypes: jsonb("visa_types").default([]),
  requiredDocuments: jsonb("required_documents").default([]),
  processingTime: varchar("processing_time", { length: 200 }),
  feeRange: varchar("fee_range", { length: 200 }),
  disclaimer: text("disclaimer"),
  cachedAt: timestamp("cached_at").defaultNow().notNull(),
});

export const insertVisaRequirementsCacheSchema = createInsertSchema(visaRequirementsCache).omit({ id: true, cachedAt: true });
export type VisaRequirementsCache = typeof visaRequirementsCache.$inferSelect;
export type InsertVisaRequirementsCache = z.infer<typeof insertVisaRequirementsCacheSchema>;

export const insertCityNeighborhoodSchema = createInsertSchema(cityNeighborhoods).omit({ id: true, createdAt: true, updatedAt: true, sourceClass: true, reuseClass: true, authorLabel: true, authoredAt: true });
export type CityNeighborhood = typeof cityNeighborhoods.$inferSelect;
export type InsertCityNeighborhood = z.infer<typeof insertCityNeighborhoodSchema>;

// === Affiliate Booking Requests ===
// Partner/affiliate bookings routed through experts — users never leave the site.

export const affiliateBookingRequests = pgTable("affiliate_booking_requests", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => users.id),
  expertId: varchar("expert_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
  // Nullable link to the canonical Trip. Trip-scoped surfaces set it when creating the
  // request; discover/non-trip surfaces omit it. Legacy expert confirmation can still attach
  // an unlinked request after its cross-trip authorization guard passes. See migration 060.
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  itemName: varchar("item_name", { length: 255 }).notNull(),
  itemDescription: text("item_description"),
  partnerName: varchar("partner_name", { length: 100 }).notNull(),
  partnerCategory: varchar("partner_category", { length: 50 }),
  affiliateUrl: text("affiliate_url").notNull(),
  travelDate: date("travel_date"),
  travelers: integer("travelers").default(1),
  userNotes: text("user_notes"),
  expertNotes: text("expert_notes"),
  confirmationRef: varchar("confirmation_ref", { length: 255 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  status: varchar("status", { length: 30 }).default("pending"),
  // Migration 170 — AI booking copilot verification leg. Additive nullable jsonb snapshot written
  // by server/services/booking-verification.service.ts (Tavily-extract + LLM-extract, key-gated,
  // §13 never-fabricates). NEVER holds the affiliateUrl (§16 — enforced in the service layer).
  verification: jsonb("verification"),
  // Migration 312 (ledger `2026-09-18-concierge-handoff`) — THE HAND-OFF LINK. Set only on a row
  // born from checkout of a Booking Concierge line: `itineraryItemId` is the plan's partner item
  // (affiliateProductId set, providerServiceId NULL) this request is booking; `serviceBookingId`
  // is the concierge purchase whose promotion created it. Both nullable, ON DELETE SET NULL — a
  // deleted plan item or booking must never delete the booking-agent's record of having been
  // asked. NULL on both = a traveler-initiated or pre-hand-off row; never backfilled (§13). The
  // pair is the exactly-once guard for a retried promotion (see the partial UNIQUE below — §15,
  // the statement is the guard).
  itineraryItemId: varchar("itinerary_item_id").references(() => itineraryItems.id, { onDelete: "set null" }),
  serviceBookingId: varchar("service_booking_id").references(() => serviceBookings.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // Baseline migration: partial index for expert-scoped affiliate booking lookups.
  // Declared here — drizzle push drops indexes absent from this file on publish.
  index("idx_abr_expert_id").on(table.expertId).where(sql`expert_id IS NOT NULL`),
  // Migration 312 — hot lookup for the hand-off's own booking, and the exactly-once guard: a
  // retried promotion for the SAME booking and the SAME plan item inserts nothing a second time.
  // Partial so legacy rows (both columns NULL) never collide with each other.
  index("idx_abr_service_booking_id").on(table.serviceBookingId).where(sql`service_booking_id IS NOT NULL`),
  uniqueIndex("uq_abr_booking_item")
    .on(table.serviceBookingId, table.itineraryItemId)
    .where(sql`service_booking_id IS NOT NULL AND itinerary_item_id IS NOT NULL`),
]);

export const insertAffiliateBookingRequestSchema = createInsertSchema(affiliateBookingRequests).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAffiliateBookingRequest = z.infer<typeof insertAffiliateBookingRequestSchema>;
export type AffiliateBookingRequest = typeof affiliateBookingRequests.$inferSelect;

// === Saved Items (Wishlist) ===
// Single-user wishlist: saves gems, hotels, activities without requiring an active trip.

export const savedItems = pgTable("saved_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  contentType: varchar("content_type", { length: 50 }).notNull(), // gem | hotel | activity | service | event (app-enforced, no CHECK)
  contentId: varchar("content_id", { length: 255 }).notNull(),
  contentName: varchar("content_name", { length: 255 }).notNull(),
  contentImage: text("content_image"),
  city: varchar("city", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqueUserItem: unique("saved_items_user_content_unique").on(table.userId, table.contentType, table.contentId),
}));

export const insertSavedItemSchema = createInsertSchema(savedItems).omit({ id: true, createdAt: true });
export type SavedItem = typeof savedItems.$inferSelect;
export type InsertSavedItem = z.infer<typeof insertSavedItemSchema>;

// Board #329, ledger `2026-09-24-saved-places-plan-and-share` (migration 324): a read-only share
// link for ONE city's saved places. Stores no place — the public read takes the owner's CURRENT
// saved places for `city_key` (the shelf's own normalisation), so a removed place leaves the link
// and a revoked row ends it. Written only by `server/services/saved-place-shares.service.ts`; no
// client body reaches it (§19 — no insert schema is exported). Both indexes declared here
// (deploy-push rule).
export const savedPlaceShares = pgTable("saved_place_shares", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  cityKey: varchar("city_key", { length: 100 }).notNull(),
  cityLabel: varchar("city_label", { length: 100 }).notNull(),
  token: varchar("token", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
}, (table) => [
  uniqueIndex("saved_place_shares_token_uniq").on(table.token),
  uniqueIndex("saved_place_shares_one_active_uniq")
    .on(table.userId, table.cityKey)
    .where(sql`${table.revokedAt} IS NULL`),
]);
export type SavedPlaceShare = typeof savedPlaceShares.$inferSelect;

// === City events (landing "Coming up in our cities" + /events "Coming up") ===
// Ledger `2026-09-28-city-events`, migration 330. Additive; NO CHECK (value sets in
// shared/city-events.ts), NO DB default on id. Rows are never deleted: a withdrawn event gets
// `withdrawn_at`. `neighbourhood_id` and `nights` are DERIVED by the seeder (nearest same-city
// neighbourhood with coordinates, else NULL; local calendar nights) and never client-settable.
// Table and the (source, source_id) unique index are declared here in the same commit
// (deploy-push rule).
export const cityEvents = pgTable("city_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  source: varchar("source", { length: 20 }).notNull(),
  sourceId: varchar("source_id", { length: 200 }).notNull(),
  series: varchar("series", { length: 200 }),
  title: varchar("title", { length: 300 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  venue: varchar("venue", { length: 300 }).notNull(),
  venueLat: doublePrecision("venue_lat"),
  venueLng: doublePrecision("venue_lng"),
  neighbourhoodId: varchar("neighbourhood_id").references(() => cityNeighborhoods.id, { onDelete: "set null" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  nights: integer("nights").notNull(),
  ticketUrl: text("ticket_url"),
  /** Migration 474: the organiser's official page, separate from a real ticket link. Nullable, no default/CHECK. */
  officialUrl: text("official_url"),
  billedArtists: text("billed_artists"),
  blurb: text("blurb"),
  /** R975 (migration 458): the card line, <=90 characters; NULL means draw no line. */
  cardLine: text("card_line"),
  imagePath: text("image_path"),
  // Migration 458: photo credit fields. All NULLABLE, no DEFAULT, no CHECK, no index.
  imageAuthor: text("image_author"),
  imageAuthorUrl: text("image_author_url"),
  imageLicense: text("image_license"),
  imageSource: text("image_source"),
  imageDownloadLocation: text("image_download_location"),
  // Migration 481 (owner-approved Dec 10 2026): the cover credit's two LINKS — the file page and the licence deed.
  // NULLABLE, no DEFAULT, no CHECK (publish-trap posture); no backfill.
  imageSourceUrl: text("image_source_url"),
  imageLicenceUrl: text("image_licence_url"),
  // Migration 335 (ledger `2026-09-30-city-events-vertical-series`). Both NULLABLE, no default, no
  // CHECK, no index. `vertical` ∈ CITY_EVENT_VERTICALS (shared/city-events.ts, app-enforced); NULL =
  // not stated. `series_key` groups one recurring series across years and cities (distinct from the
  // display name in `series`); NULL = not part of a stated series.
  vertical: varchar("vertical", { length: 20 }),
  seriesKey: text("series_key"),
  // Migration 337 (ledger `2026-10-01-city-events-nine-seed`). NULLABLE, no default, no CHECK, no
  // index. TRUE = the organiser published the time of day `starts_at` carries; NULL and FALSE both
  // mean date only, and the card omits its start time (§13 — never "00:00").
  startTimeKnown: boolean("start_time_known"),
  // Migration 356 (ledger `2026-10-05-event-real-city`, R338). NULLABLE, no default, no CHECK, no
  // index, no backfill. The town the venue is really in when it is not the market city ("Osaka" for
  // a Kyoto-market show at Kyocera Dome). NULL = NOT KNOWN, never "same as the market" (§13).
  venueLocality: varchar("venue_locality", { length: 100 }),
  // Migration 485 (local events from local experts). All NULLABLE, no DEFAULT, no CHECK, no index, no backfill.
  // `venue_address`: NULL = not stated. `price_kind` is free | paid (shared/expert-local-events.ts, app-enforced);
  // NULL = draw no price line, and it is never read as free. `price_cents` and `price_currency` only with paid.
  venueAddress: text("venue_address"),
  priceKind: varchar("price_kind", { length: 10 }),
  priceCents: integer("price_cents"),
  priceCurrency: varchar("price_currency", { length: 3 }),
  // Migration 487 (venue pages): the `event_venues` row this event is held at. Nullable, no DEFAULT/CHECK/index/FK:
  // NULL = no venue page and no link, as before. Written only by the server (the approve auto-link and the admin
  // link routes); a value naming no live venue draws no link.
  venueId: varchar("venue_id", { length: 64 }),
  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  withdrawnAt: timestamp("withdrawn_at"),
}, (table) => [
  uniqueIndex("city_events_source_uniq").on(table.source, table.sourceId),
  index("city_events_starts_at_idx").on(table.startsAt),
]);
export type CityEvent = typeof cityEvents.$inferSelect;
export type InsertCityEvent = typeof cityEvents.$inferInsert;

// Migration 485: an event a local expert posted, and its review. A row here is NEVER read by the feed; approval
// copies the checked version into `city_events` (source 'expert', source_id = this row's id), which is what the
// feed reads. While an edit to a live event waits, this row holds the edit and the `city_events` row stays as
// approved. `status` is in_review | sent_back | live | withdrawn and `edit_review_status` is NULL | pending |
// sent_back (shared/expert-local-events.ts, app-enforced, no CHECK). "Ended" is derived, never stored.
// `review_notes` is internal and is never in an expert or public read. No insert schema is exported: every
// write goes through the pick-based body schema in shared/expert-local-events.ts.
export const expertEventSubmissions = pgTable("expert_event_submissions", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  authorId: varchar("author_id").notNull().references(() => users.id),
  status: varchar("status", { length: 20 }).notNull(),
  editReviewStatus: varchar("edit_review_status", { length: 20 }),
  title: varchar("title", { length: 300 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  neighbourhoodId: varchar("neighbourhood_id").references(() => cityNeighborhoods.id, { onDelete: "set null" }),
  venue: varchar("venue", { length: 300 }).notNull(),
  venueAddress: text("venue_address"),
  venueLat: doublePrecision("venue_lat"),
  venueLng: doublePrecision("venue_lng"),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  startTimeKnown: boolean("start_time_known"),
  priceKind: varchar("price_kind", { length: 10 }),
  priceCents: integer("price_cents"),
  priceCurrency: varchar("price_currency", { length: 3 }),
  description: text("description"),
  imagePath: text("image_path"),
  imageAuthor: text("image_author"),
  imageLicense: text("image_license"),
  imageSource: text("image_source"),
  imageSourceUrl: text("image_source_url"),
  verifyKind: varchar("verify_kind", { length: 20 }),
  verifyUrl: text("verify_url"),
  verifyNote: text("verify_note"),
  reviewNotes: text("review_notes"),
  teamMessage: text("team_message"),
  reviewerConfirmedAt: timestamp("reviewer_confirmed_at"),
  submittedAt: timestamp("submitted_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by"),
  cityEventId: varchar("city_event_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("expert_event_submissions_author_idx").on(table.authorId),
  index("expert_event_submissions_status_idx").on(table.status),
]);
export type ExpertEventSubmission = typeof expertEventSubmissions.$inferSelect;

/**
 * Migration 487 (board-venue-whats-on, approved Dec 11 2026): one row per venue that has a "what's on" page at
 * /venues/<city_key>/<slug>. Born empty; rows are written only by the admin venue routes. No photo or hours columns:
 * a cover is read from `place_photos` and hours from `place_facts` under `place_id`, so a place is never copied.
 * `status` is live | hidden (shared/event-venues.ts, app-enforced, no CHECK). A live venue's slug never changes.
 */
export const eventVenues = pgTable("event_venues", {
  id: varchar("id", { length: 64 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  cityKey: varchar("city_key", { length: 64 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull(),
  name: varchar("name", { length: 300 }).notNull(),
  nameKey: varchar("name_key", { length: 300 }).notNull(),
  neighbourhoodId: varchar("neighbourhood_id").references(() => cityNeighborhoods.id, { onDelete: "set null" }),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  coordSource: varchar("coord_source", { length: 20 }),
  osmType: varchar("osm_type", { length: 16 }),
  osmId: bigint("osm_id", { mode: "number" }),
  placeId: varchar("place_id", { length: 255 }),
  officialUrl: text("official_url"),
  status: varchar("status", { length: 20 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("event_venues_city_slug_uniq").on(table.cityKey, table.slug),
  index("event_venues_city_name_key_idx").on(table.cityKey, table.nameKey),
]);
export type EventVenue = typeof eventVenues.$inferSelect;

/**
 * Migration 489: the weekend digest send ledger. One row per account per week (the Friday of the weekend in the city's
 * calendar), claimed BEFORE anything is composed, so a retry or a second server sends nothing more. `variant` is
 * free | plus and `status` is claimed | queued | skipped (shared/weekend-digest.ts, app-enforced, no CHECK).
 * `featured_ref` is the Plus day trip, null for the free digest. The subscription itself is not here: it is
 * `users.preferences.weekendDigest`.
 */
export const weekendDigestSends = pgTable("weekend_digest_sends", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  marketKey: varchar("market_key", { length: 64 }).notNull(),
  weekKey: varchar("week_key", { length: 10 }).notNull(),
  variant: varchar("variant", { length: 16 }).notNull(),
  featuredRef: varchar("featured_ref", { length: 64 }),
  status: varchar("status", { length: 16 }).notNull(),
  skipReason: varchar("skip_reason", { length: 64 }),
  eventCount: integer("event_count"),
  outboxId: bigint("outbox_id", { mode: "number" }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  queuedAt: timestamp("queued_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("weekend_digest_sends_user_week_uniq").on(table.userId, table.weekKey),
  index("weekend_digest_sends_market_week_idx").on(table.marketKey, table.weekKey),
]);
export type WeekendDigestSend = typeof weekendDigestSends.$inferSelect;

/**
 * P0-11 (migration 491, approved Dec 12 2026): the Content Studio's content library.
 *
 * DECLARED HERE because the deploy push drops any object `shared/schema.ts` does not declare, and
 * the stamped migration never recreates it (the `sb_idempotency_key_idx` lesson in CLAUDE.md).
 * Both indexes are declared for the same reason.
 *
 * The value sets are APP-enforced with NO DB CHECK (the publish-trap posture), so a new content
 * type is a code change and not a failed publish. There is deliberately NO view or like counter:
 * nothing measures them, and a column reading 0 would claim nothing was viewed rather than that
 * nothing was counted (CLAUDE.md 13) - the Studio's stat cards say "Not measured" instead.
 */
export const expertContentItems = pgTable("expert_content_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertUserId: varchar("expert_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** One of EXPERT_CONTENT_TYPES (shared/expert-content.ts). App-enforced, no CHECK. */
  contentType: varchar("content_type", { length: 40 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  /** Free text as the expert typed it. No city is derived from it in this lane. */
  destination: varchar("destination", { length: 255 }),
  coverImageUrl: text("cover_image_url"),
  /** The expert's own tags, as given. No taxonomy is implied and none is enforced. */
  tags: jsonb("tags"),
  instagramCaption: text("instagram_caption"),
  instagramHashtags: text("instagram_hashtags"),
  /** draft | scheduled | published. App-enforced, no CHECK, no DEFAULT: a row says what it is. */
  status: varchar("status", { length: 16 }).notNull(),
  /** When the expert asked for it to go out. NULL = not scheduled, which is not "now". */
  scheduledFor: timestamp("scheduled_for"),
  /** Stamped only when something was published. NULL = never published. */
  publishedAt: timestamp("published_at"),
  /** The Instagram post this became, where the existing publish rail returned one. */
  instagramPostId: varchar("instagram_post_id", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_expert_content_items_expert").on(table.expertUserId),
  index("idx_expert_content_items_expert_status").on(table.expertUserId, table.status),
]);
export type ExpertContentItem = typeof expertContentItems.$inferSelect;

// H2 (2026-12-05): one authored, approved hook line per tile subject. Keys are stable names/source
// ids (shared/tile-hook.ts), never row ids; the row is the hook's own table, never a gem/event column.
export const tileHooks = pgTable("tile_hooks", {
  subjectKey: text("subject_key").primaryKey(),
  hook: text("hook").notNull(),
  status: text("status").notNull(),
  source: text("source").notNull(),
  approvedBy: text("approved_by"),
  approvedOn: date("approved_on"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("tile_hooks_hook_len", sql`char_length(${table.hook}) <= 90`),
  check("tile_hooks_status_check", sql`${table.status} IN ('draft', 'approved')`),
  check("tile_hooks_source_check", sql`${table.source} IN ('staff', 'expert', 'market_builder')`),
  check(
    "tile_hooks_approved_fields_check",
    sql`${table.status} <> 'approved' OR (${table.approvedBy} IS NOT NULL AND ${table.approvedOn} IS NOT NULL)`,
  ),
]);
export type TileHook = typeof tileHooks.$inferSelect;
export type InsertTileHook = typeof tileHooks.$inferInsert;

// Market Builder P1 (migration 462): one encrypted provider credential per provider. Material is
// AES-256-GCM ciphertext + 12-byte IV + tag; superseded/revoked rows have all three wiped. The
// partial unique index is what guarantees exactly one active row per provider.
export const aiProviderCredentials = pgTable("ai_provider_credentials", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  ciphertext: text("ciphertext"),
  iv: text("iv"),
  tag: text("tag"),
  last4: varchar("last4", { length: 4 }).notNull(),
  masterKeyVersion: integer("master_key_version").notNull().default(1),
  status: text("status").notNull().default("active"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  supersededAt: timestamp("superseded_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
  lastTestOk: boolean("last_test_ok"),
  lastTestError: text("last_test_error"),
}, (table) => [
  check("ai_provider_credentials_provider_check", sql`${table.provider} IN ('anthropic', 'openai', 'deepseek', 'xai')`),
  check("ai_provider_credentials_status_check", sql`${table.status} IN ('active', 'superseded', 'revoked')`),
  check(
    "ai_provider_credentials_active_material_check",
    sql`${table.status} <> 'active' OR (${table.ciphertext} IS NOT NULL AND ${table.iv} IS NOT NULL AND ${table.tag} IS NOT NULL)`,
  ),
  uniqueIndex("ai_provider_credentials_one_active")
    .on(table.provider)
    .where(sql`${table.status} = 'active'`),
]);
export type AiProviderCredential = typeof aiProviderCredentials.$inferSelect;
export type InsertAiProviderCredential = typeof aiProviderCredentials.$inferInsert;

// Market Builder P2 (migrations 463/464): stage routing, owner-entered prices, prompt-free call log.
export const aiStageModels = pgTable("ai_stage_models", {
  stage: text("stage").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  maxOutputTokens: integer("max_output_tokens").notNull().default(4096),
  temperature: decimal("temperature", { precision: 3, scale: 2 }).notNull().default("0.20"),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("ai_stage_models_stage_check", sql`${table.stage} IN ('research', 'extract', 'classify', 'photo_rank', 'hook_draft', 'review')`),
  check("ai_stage_models_provider_check", sql`${table.provider} IN ('anthropic', 'openai', 'deepseek', 'xai')`),
]);
export type AiStageModel = typeof aiStageModels.$inferSelect;

export const aiModelPrices = pgTable("ai_model_prices", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  inputUsdPerMtok: decimal("input_usd_per_mtok", { precision: 12, scale: 6 }).notNull(),
  outputUsdPerMtok: decimal("output_usd_per_mtok", { precision: 12, scale: 6 }).notNull(),
  effectiveFrom: date("effective_from").notNull().default(sql`CURRENT_DATE`),
  enteredBy: text("entered_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("ai_model_prices_provider_check", sql`${table.provider} IN ('anthropic', 'openai', 'deepseek', 'xai')`),
  check("ai_model_prices_amounts_check", sql`${table.inputUsdPerMtok} >= 0 AND ${table.outputUsdPerMtok} >= 0`),
  uniqueIndex("ai_model_prices_provider_model_effective").on(table.provider, table.model, table.effectiveFrom),
]);
export type AiModelPrice = typeof aiModelPrices.$inferSelect;

export const aiCallLog = pgTable("ai_call_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  buildId: text("build_id"),
  stage: text("stage").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  costUsd: decimal("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  usageMissing: boolean("usage_missing").notNull().default(false),
  ok: boolean("ok").notNull(),
  errorClass: text("error_class"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ai_call_log_build_created_idx").on(table.buildId, table.createdAt),
  index("ai_call_log_created_idx").on(table.createdAt),
]);
export type AiCallLog = typeof aiCallLog.$inferSelect;

// Market Builder P3 (migrations 465/466): per-market timezone/fallback and per-area covers.
export const marketProfiles = pgTable("market_profiles", {
  marketSlug: text("market_slug").primaryKey(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  timeZone: text("time_zone").notNull(),
  fallbackAreaLabel: text("fallback_area_label"),
  description: text("description"),
  status: text("status").notNull().default("building"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("market_profiles_status_check", sql`${table.status} IN ('building', 'preview', 'live', 'held')`),
]);
export type MarketProfile = typeof marketProfiles.$inferSelect;

export const areaCovers = pgTable("area_covers", {
  id: uuid("id").primaryKey().defaultRandom(),
  city: text("city").notNull(),
  areaSlug: text("area_slug").notNull(),
  url: text("url").notNull(),
  author: text("author").notNull(),
  authorUrl: text("author_url").notNull(),
  sourceUrl: text("source_url").notNull(),
  licence: text("licence").notNull(),
  licenceUrl: text("licence_url").notNull(),
  creditAuthor: text("credit_author").notNull(),
  creditPrefix: text("credit_prefix").notNull(),
  creditSeparator: text("credit_separator").notNull(),
  creditLicence: text("credit_licence"),
  creditSuffix: text("credit_suffix").notNull(),
  unsplashDownloadLocation: text("unsplash_download_location"),
  approvedBy: text("approved_by"),
  approvedOn: date("approved_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("area_covers_city_area_slug").on(table.city, table.areaSlug),
]);
export type AreaCover = typeof areaCovers.$inferSelect;

// Market Builder P4 (migration 469).
export const marketBuilds = pgTable("market_builds", {
  id: uuid("id").primaryKey().defaultRandom(),
  marketSlug: text("market_slug").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  timeZone: text("time_zone").notNull(),
  blueprintVersion: text("blueprint_version").notNull(),
  blueprintHash: text("blueprint_hash").notNull(),
  budgetUsdCap: decimal("budget_usd_cap", { precision: 12, scale: 2 }).notNull().default("25"),
  spentUsd: decimal("spent_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  status: text("status").notNull().default("queued"),
  currentStage: text("current_stage"),
  startedBy: text("started_by"),
  cancelledBy: text("cancelled_by"),
  lastErrorClass: text("last_error_class"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [
  check("market_builds_status_check", sql`${table.status} IN ('queued', 'running', 'paused_budget', 'paused_error', 'awaiting_gate', 'done', 'cancelled', 'failed')`),
  check("market_builds_budget_check", sql`${table.budgetUsdCap} > 0`),
  check("market_builds_spent_check", sql`${table.spentUsd} >= 0`),
  uniqueIndex("market_builds_one_active_market")
    .on(table.marketSlug)
    .where(sql`${table.status} IN ('queued', 'running', 'paused_budget', 'paused_error', 'awaiting_gate')`),
]);
export type MarketBuild = typeof marketBuilds.$inferSelect;

export const marketBuildSteps = pgTable("market_build_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  buildId: uuid("build_id").notNull().references(() => marketBuilds.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  chunkKey: text("chunk_key").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  retryAfter: timestamp("retry_after", { withTimezone: true }),
  lastErrorClass: text("last_error_class"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("market_build_steps_status_check", sql`${table.status} IN ('pending', 'running', 'done', 'failed', 'dead')`),
  check("market_build_steps_attempts_check", sql`${table.attempts} >= 0`),
  uniqueIndex("market_build_steps_build_stage_chunk").on(table.buildId, table.stage, table.chunkKey),
  index("market_build_steps_claim_idx").on(table.status, table.retryAfter, table.leaseUntil),
  index("market_build_steps_build_idx").on(table.buildId, table.status),
]);
export type MarketBuildStep = typeof marketBuildSteps.$inferSelect;

export const marketBuildArtifacts = pgTable("market_build_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  buildId: uuid("build_id").notNull().references(() => marketBuilds.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  chunkKey: text("chunk_key").notNull(),
  subjectKey: text("subject_key").notNull().default(""),
  data: jsonb("data").notNull().default(sql`'{}'::jsonb`),
  authoredBy: text("authored_by").notNull(),
  kind: text("kind").notNull().default("generic"),
  status: text("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  supersedesId: uuid("supersedes_id").references((): any => marketBuildArtifacts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("market_build_artifacts_build_idx").on(table.buildId, table.stage),
  uniqueIndex("market_build_artifacts_subject_version_key").on(table.buildId, table.stage, table.chunkKey, table.subjectKey, table.version),
  check("market_build_artifacts_status_check", sql`${table.status} IN ('draft', 'accepted', 'rejected', 'superseded')`),
]);
export type MarketBuildArtifact = typeof marketBuildArtifacts.$inferSelect;

export const contentFieldProvenance = pgTable("content_field_provenance", {
  id: uuid("id").primaryKey().defaultRandom(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  fieldName: text("field_name").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id"),
  sourceUrl: text("source_url"),
  licence: text("licence"),
  licenceUrl: text("licence_url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  quote: text("quote"),
  authoredBy: text("authored_by"),
  approvedBy: text("approved_by"),
  approvedOn: date("approved_on"),
  buildId: uuid("build_id"),
  status: text("status").notNull().default("current"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("content_field_provenance_source_type_check", sql`${table.sourceType} IN ('traveloure', 'official', 'open_data', 'partner', 'lookup')`),
  check("content_field_provenance_status_check", sql`${table.status} IN ('current', 'superseded', 'legacy_unknown')`),
  check("content_field_provenance_lookup_pointer_only", sql`${table.sourceType} <> 'lookup' OR (${table.quote} IS NULL AND ${table.licence} IS NULL AND ${table.licenceUrl} IS NULL AND ${table.authoredBy} IS NULL)`),
  uniqueIndex("content_field_provenance_current_key").on(table.entityType, table.entityId, table.fieldName).where(sql`${table.status} = 'current'`),
  index("content_field_provenance_build_idx").on(table.buildId),
]);
export type ContentFieldProvenance = typeof contentFieldProvenance.$inferSelect;

export const marketBuildGates = pgTable("market_build_gates", {
  id: uuid("id").primaryKey().defaultRandom(),
  buildId: uuid("build_id").notNull().references(() => marketBuilds.id, { onDelete: "cascade" }),
  gate: text("gate").notNull(),
  status: text("status").notNull().default("pending"),
  snapshotHash: text("snapshot_hash"),
  checks: jsonb("checks").notNull().default(sql`'[]'::jsonb`),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("market_build_gates_build_gate").on(table.buildId, table.gate),
  check("market_build_gates_status_check", sql`${table.status} IN ('pending', 'approved', 'changes_requested')`),
]);
export type MarketBuildGate = typeof marketBuildGates.$inferSelect;





// === Cross-Sell Conversion Tracking ===

export const crossSellEvents = pgTable("cross_sell_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  eventType: varchar("event_type", { length: 20 }).notNull(), // impression | click | conversion
  sourceContentType: varchar("source_content_type", { length: 50 }).notNull(), // hotel | activity | gem | service | etc.
  sourceContentId: varchar("source_content_id", { length: 255 }).notNull(),
  sourceContentName: varchar("source_content_name", { length: 255 }),
  targetServiceId: varchar("target_service_id", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }),
  neighborhood: varchar("neighborhood", { length: 100 }),
  userId: varchar("user_id", { length: 255 }), // nullable — anonymous events allowed
  sessionId: varchar("session_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCrossSellEventSchema = createInsertSchema(crossSellEvents).omit({ id: true, createdAt: true });
export type CrossSellEvent = typeof crossSellEvents.$inferSelect;
export type InsertCrossSellEvent = z.infer<typeof insertCrossSellEventSchema>;

// === DMO Content Layer (AI Scraping + Expert Workspace) ===
// See research/traveloure_dmo_implementation_map.md for architecture.
// All DMO content routes to Expert Workspace first. Nothing reaches Discover without expert review.

export const dmoSourceTypeEnum = ["api", "partner_portal", "scraped", "manual_curation", "unverified"] as const;
export const dmoSourceConfidenceEnum = ["official_api", "partner_pack", "scraped", "manual", "quarantined"] as const;
export const dmoContentTypeEnum = ["destination", "attraction", "venue", "event", "restaurant", "itinerary", "photo", "statistic", "transport", "other"] as const;
export const dmoContentStatusEnum = ["pending_ingest", "ingested", "pending_expert_review", "expert_enriched", "published", "rejected", "quarantined"] as const;
export const dmoLicenseTypeEnum = ["cc", "partner_rights_cleared", "restricted", "unknown", "public_domain"] as const;
export const scrapeJobStatusEnum = ["queued", "running", "completed", "failed", "cancelled"] as const;
export const gapSeverityEnum = ["low", "medium", "high", "critical"] as const;

export const dmoSources = pgTable("dmo_sources", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 255 }).notNull(),
  domain: varchar("domain", { length: 255 }).notNull(),
  sourceType: varchar("source_type", { length: 30 }).notNull().default("scraped"), // Enum: dmoSourceTypeEnum
  market: varchar("market", { length: 100 }).notNull(), // e.g., "thailand", "japan", "uk"
  marketRegion: varchar("market_region", { length: 100 }).notNull(), // "apac", "europe", "americas", "mea"
  apiEndpoint: text("api_endpoint"),
  apiDocsUrl: text("api_docs_url"),
  partnerPortalUrl: text("partner_portal_url"),
  scrapeConfig: jsonb("scrape_config").default({}), // { rate_limit, paths, selectors, respect_robots_txt }
  confidence: varchar("confidence", { length: 30 }).notNull().default("scraped"), // Enum: dmoSourceConfidenceEnum
  attributionRequired: boolean("attribution_required").default(false),
  attributionText: text("attribution_text"),
  isActive: boolean("is_active").default(true),
  lastIngestedAt: timestamp("last_ingested_at"),
  totalRecords: integer("total_records").default(0),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  uniqueDomainMarket: unique("dmo_sources_domain_market_unique").on(table.domain, table.market),
}));

export const dmoRawContent = pgTable("dmo_raw_content", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sourceId: varchar("source_id").notNull().references(() => dmoSources.id, { onDelete: "cascade" }),
  externalId: varchar("external_id", { length: 255 }), // ID from the source API/system
  contentType: varchar("content_type", { length: 30 }).notNull().default("attraction"), // Enum: dmoContentTypeEnum
  status: varchar("status", { length: 30 }).notNull().default("pending_expert_review"), // Enum: dmoContentStatusEnum
  
  // Identity & Location
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }),
  description: text("description"),
  shortDescription: text("short_description"),
  country: varchar("country", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  neighborhood: varchar("neighborhood", { length: 100 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  address: text("address"),
  
  // Content Payload
  rawData: jsonb("raw_data").notNull().default({}), // Original source payload, unmodified
  extractedData: jsonb("extracted_data").default({}), // AI-extracted structured fields (venue_name, capacity, pricing, etc.)
  normalizedData: jsonb("normalized_data").default({}), // Post-normalization (Traveloure schema)
  
  // Media
  images: jsonb("images").default([]), // Array of { url, alt, license, attribution, source_page }
  primaryImageUrl: text("primary_image_url"),
  
  // Metadata
  tags: jsonb("tags").default([]), // Array of strings: ["wedding_venue", "temple", "beach", "unesco"]
  categories: jsonb("categories").default([]), // Taxonomy from source
  eventTypes: jsonb("event_types").default([]), // ["wedding", "birthday", "corporate", "proposal"]
  
  // Source Provenance
  sourceUrl: text("source_url").notNull(),
  sourcePageTitle: text("source_page_title"),
  scrapedAt: timestamp("scraped_at").defaultNow().notNull(),
  scrapedBy: varchar("scraped_by", { length: 255 }), // Job ID or user ID
  license: varchar("license", { length: 30 }).default("unknown"), // Enum: dmoLicenseTypeEnum
  
  // Confidence & Quality
  confidenceScore: decimal("confidence_score", { precision: 3, scale: 2 }).default("0.5"), // 0.0–1.0
  dataQualityFlags: jsonb("data_quality_flags").default([]), // ["missing_pricing", "outdated_hours", "partial_translation"]
  
  // Expert Review Fields
  expertReviewedAt: timestamp("expert_reviewed_at"),
  expertReviewedBy: varchar("expert_reviewed_by").references(() => users.id, { onDelete: "set null" }),
  expertNotes: text("expert_notes"),
  expertModifiedData: jsonb("expert_modified_data").default({}), // Expert overrides
  
  // Visibility Flags (CRITICAL: Expert Workspace gate)
  // Born FALSE — scraped/DMO content is admin-intake-gated: an admin must approve raw content into the
  // expert library before an expert can see it (ratified "B"). Admin approve flips this true; existing
  // pre-gate rows are grandfathered true (no backfill), the F2 pattern.
  expertWorkspaceVisible: boolean("expert_workspace_visible").default(false).notNull(),
  discoverPageVisible: boolean("discover_page_visible").default(false).notNull(),
  // Operation Trailhead LANE T4 (R-T1-e): inventory class of the stub the traveler read-path renders.
  // Scraped/DMO content is 'external' — a facts-and-links stub, NEVER a bookable platform service.
  // The enum admits 'provider'|'affiliate' so a later resolution-waterfall (T3) can re-class a stub
  // in place without a schema change. App-enforced (shared/discover-stub.ts INVENTORY_CLASSES), NO DB
  // CHECK — the migration-181/195/228 posture, chosen to avoid the Replit publish-time CHECK trap.
  // Lives on the PARENT (not dmo_extracted_places): the discover filter already gates on
  // discover_page_visible / status / country / city here, so the class reads off the same row with no
  // extra join, and one value governs the whole guide stub and all its child places (a place can never
  // carry a different inventory class than the guide it was extracted from). Mirrors
  // provider_services.sourceType living on the sellable row, not a child. Declared here per the
  // publish-trap rule. Migration 246 backfills every existing row to 'external'.
  inventoryClass: varchar("inventory_class", { length: 20 }).default("external").notNull(),
  // Operation Trailhead LANE T3 (R-T3-a/-b/-c) — the RESOLUTION WATERFALL's stored state on the stub.
  // Distinct from inventory_class: inventory_class is the T4 born-class of the read-path stub (always
  // 'external' for scraped content); these four are written by the T3 resolution PASS when it finds a
  // confident booking-path match. A pass may UPGRADE the rung (external → affiliate → provider) but
  // never downgrade without an append-only resolution_events audit row (R-T3-c). All app-enforced, NO
  // DB CHECK (migration-181/195/228 posture), declared here per the publish-trap rule. Migration 247
  // adds them; the born state is external/NULL (defaultResolutionState()).
  //   • resolution_class    — top-level class, reuses shared/discover-stub INVENTORY_CLASSES verbatim
  //                           (external|provider|affiliate). Default 'external' = unresolved floor.
  //   • resolution_subclass — affiliate_direct|affiliate_ota (the R-T3-a direct-vs-OTA split); NULL for
  //                           provider/external. A SEPARATE field, never encoded into the ref pointer.
  //   • resolution_ref      — the POINTER the resolved rung dereferences: provider_services.id for a
  //                           provider match, a program+product ref for an affiliate match, or the
  //                           source URL for an external reference. NULL until resolved.
  //   • match_confidence    — 0.00–1.00 name/geo/category composite (R-T3-b); NULL for the floor.
  //   • resolved_at         — when the current class was stamped; NULL until the first pass touches it.
  resolutionClass: varchar("resolution_class", { length: 20 }).default("external").notNull(),
  resolutionSubclass: varchar("resolution_subclass", { length: 20 }),
  resolutionRef: text("resolution_ref"),
  matchConfidence: decimal("match_confidence", { precision: 3, scale: 2 }),
  resolvedAt: timestamp("resolved_at"),
  publishedAt: timestamp("published_at"),
  publishedBy: varchar("published_by").references(() => users.id, { onDelete: "set null" }),
  
  // AI Enrichment
  embeddingVector: jsonb("embedding_vector"), // For semantic search / matching
  aiSummary: text("ai_summary"), // LLM-generated summary for expert preview
  aiSuggestedTags: jsonb("ai_suggested_tags").default([]),
  
  // Search & Indexing
  searchVector: text("search_vector"), // tsvector or simple concatenated text for search
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  sourceUrlUnique: unique("dmo_raw_content_source_url_unique").on(table.sourceUrl, table.sourceId),
  marketIdx: uniqueIndex("dmo_raw_content_market_idx").on(table.country, table.city, table.contentType),
  statusIdx: uniqueIndex("dmo_raw_content_status_idx").on(table.status, table.expertWorkspaceVisible),
}));

// Places extracted from a DMO guide, promoted from the extracted_data.places JSON blob to
// first-class child rows (CLAUDE.md §20a, migration 185; decision-maker ratified Aug 9 2026).
// Source of truth for the Research Reader's harvest panel: re-extract replaces by position but
// preserves expert-added ticketing_url by normalized_name match. The parent's extracted_data
// blob is backfilled-from and thereafter historical (never read). Declared here per the
// publish-trap rule — an undeclared table would be dropped by the deploy push.
export const dmoExtractedPlaces = pgTable("dmo_extracted_places", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  dmoContentId: varchar("dmo_content_id").notNull().references(() => dmoRawContent.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 1-based article order (the reader's numbered dots)
  name: varchar("name", { length: 255 }).notNull(),
  normalizedName: varchar("normalized_name", { length: 255 }).notNull(), // lower(trim(name)) — merge/dedupe key
  // Best-effort geocode at extraction time; NULL = honestly coordinate-less (§13 — no city-center fallback).
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  inLibraryId: varchar("in_library_id"), // soft ref → dmo_raw_content.id (same-city library match; no FK — advisory only)
  ticketingUrl: text("ticketing_url"), // expert-added https:// reference link — survives re-extract
  // Open-data enrichment envelope (migration 188): {officialUrl, openingHours, heritage,
  // wikidataId, osmId, source, fetchedAt} from explicitly-licensed sources (Wikidata CC0,
  // OSM ODbL). Facts only, never prose (§13); NULL = not enriched. Never overwrites the
  // expert-curated ticketingUrl above.
  enrichment: jsonb("enrichment"),
  source: varchar("source", { length: 30 }).notNull().default("stored_text"), // 'stored_text' | 'live_fetch' (app-enforced, no CHECK)
  extractedAt: timestamp("extracted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  contentPositionUnique: unique("dmo_extracted_places_content_position_unique").on(table.dmoContentId, table.position),
  contentIdx: index("dmo_extracted_places_content_idx").on(table.dmoContentId),
  normalizedNameIdx: index("dmo_extracted_places_normalized_name_idx").on(table.normalizedName),
}));

// Sweep/ingest run ledger — the admin "Content Ops" page (CLAUDE.md §17 lesson applied by
// analogy, decision-maker ratified Aug 10 2026; migration 191). Every YouTube ingestion call
// (server/services/youtube-ingestion.service.ts) and every warmup-sweep boot pass
// (server/jobs/dmoExtractionWarmup.ts) writes ONE append-only row here, success or not — silence
// must be distinguishable from "never ran" (§17 rule 2, by analogy). `counts` carries the full
// stats object each caller already produces verbatim rather than forcing a shared column set
// neither caller naturally has (youtube_ingest: scanned/upserted/skippedShape/skippedShort/
// skippedDuplicate/error; warmup_sweep: scanned/extracted/emptied/failed/skippedCap/
// stoppedNoApiKey/durationMs). No UPDATE/DELETE path. Additive, idempotent, no CHECK. Declared
// here per the publish-trap rule.
export const dmoExtractionRuns = pgTable("dmo_extraction_runs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  kind: varchar("kind", { length: 40 }).notNull(), // 'youtube_ingest' | 'warmup_sweep' (app-enforced, no CHECK — §13 growth room)
  counts: jsonb("counts").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  kindCreatedIdx: index("dmo_extraction_runs_kind_created_idx").on(table.kind, table.createdAt),
}));

// Operation Trailhead LANE T3 (R-T3-c) — APPEND-ONLY resolution audit log ("why does this stub link
// where it links"). The diary pattern's 3rd use (after item_transition_log and reconciliation_events):
// no app code may UPDATE or DELETE a row here. Every class change the resolution PASS applies to a
// stub writes ONE row in the same operation as the flip. An UPGRADE (external → affiliate → provider)
// is the expected event; a DOWNGRADE is written too (event_type='downgrade') so a rung that regressed
// is never silent — R-T3-c forbids a silent downgrade, not a logged one. `stub_id` deliberately has
// NO FK — a stub's resolution history must survive the stub (the item_transition_log posture). Classes
// are stored as the FULLY-QUALIFIED rung (external|affiliate_ota|affiliate_direct|provider) so a
// within-affiliate move (ota → direct) is exact in the log, which the top-level class alone would
// hide. `pass_id` groups every row a single pass wrote (a run identifier). NO DB CHECK on the vocab
// columns (migration-181/195/228 posture). Declared here per the publish-trap rule.
export const resolutionEvents = pgTable("resolution_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  stubId: varchar("stub_id").notNull(), // dmo_raw_content.id — NO FK (history outlives the stub)
  eventType: varchar("event_type", { length: 20 }).notNull().default("upgrade"), // upgrade | downgrade | initial (app-enforced)
  fromClass: varchar("from_class", { length: 20 }), // qualified rung before; NULL for the first (initial) resolution
  toClass: varchar("to_class", { length: 20 }).notNull(), // qualified rung after
  ref: text("ref"), // the resolution_ref stamped (provider service id | program+product ref | source URL)
  confidence: decimal("confidence", { precision: 3, scale: 2 }), // match_confidence at the time; NULL for external floor
  passId: varchar("pass_id", { length: 64 }).notNull(), // groups all rows one pass wrote
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  // The per-stub history read (newest-first) and the per-pass audit read both ride these.
  // Declared here, not only in migration 247 — the deploy push drops undeclared indexes.
  stubCreatedIdx: index("resolution_events_stub_created_idx").on(table.stubId, table.createdAt),
  passIdx: index("resolution_events_pass_idx").on(table.passId),
}));

export type ResolutionEvent = typeof resolutionEvents.$inferSelect;
export type InsertResolutionEvent = typeof resolutionEvents.$inferInsert;

export const expertDmoCollections = pgTable("expert_dmo_collections", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(), // e.g., "My Phuket Wedding Venues"
  description: text("description"),
  market: varchar("market", { length: 100 }).notNull(),
  contentTypeFilter: varchar("content_type_filter", { length: 30 }), // Optional: only attractions, only venues, etc.
  tagFilter: jsonb("tag_filter").default([]),
  isPublic: boolean("is_public").default(false), // Can other experts see this collection?
  isDefault: boolean("is_default").default(false), // System-created default collections per market
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const expertDmoCollectionItems = pgTable("expert_dmo_collection_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  collectionId: varchar("collection_id").notNull().references(() => expertDmoCollections.id, { onDelete: "cascade" }),
  rawContentId: varchar("raw_content_id").notNull().references(() => dmoRawContent.id, { onDelete: "cascade" }),
  expertNotes: text("expert_notes"),
  expertRating: integer("expert_rating"), // 1-5, expert's private rating
  customTags: jsonb("custom_tags").default([]),
  addedAt: timestamp("added_at").defaultNow(),
}, (table) => ({
  uniqueCollectionItem: unique("expert_dmo_collection_items_unique").on(table.collectionId, table.rawContentId),
}));

export const expertDmoEdits = pgTable("expert_dmo_edits", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  rawContentId: varchar("raw_content_id").notNull().references(() => dmoRawContent.id, { onDelete: "cascade" }),
  expertId: varchar("expert_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  
  // Editable fields
  editedName: varchar("edited_name", { length: 255 }),
  editedDescription: text("edited_description"),
  editedShortDescription: text("edited_short_description"),
  editedImages: jsonb("edited_images").default([]), // Expert-curated image set
  addedImages: jsonb("added_images").default([]), // Expert-uploaded photos
  editedTags: jsonb("edited_tags").default([]),
  editedCategories: jsonb("edited_categories").default([]),
  editedEventTypes: jsonb("edited_event_types").default([]),
  editedPricing: jsonb("edited_pricing").default({}), // { currency, range_min, range_max, basis, notes }
  editedCapacity: jsonb("edited_capacity").default({}), // { min, max, unit }
  editedHours: jsonb("edited_hours").default({}), // { monday: "9-17", ... }
  editedAddress: text("edited_address"),
  editedLatitude: decimal("edited_latitude", { precision: 10, scale: 7 }),
  editedLongitude: decimal("edited_longitude", { precision: 10, scale: 7 }),
  
  // Vendor links (expert connects DMO content to bookable vendors)
  vendorLinks: jsonb("vendor_links").default([]), // [{ vendor_id, service_type, notes }]
  
  // Status
  editStatus: varchar("edit_status", { length: 20 }).default("draft").notNull(), // draft | submitted | approved | rejected
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at"),
  rejectionReason: text("rejection_reason"),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const contentGapAlerts = pgTable("content_gap_alerts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  market: varchar("market", { length: 100 }).notNull(),
  city: varchar("city", { length: 100 }),
  contentType: varchar("content_type", { length: 30 }).notNull(), // Enum: dmoContentTypeEnum
  severity: varchar("severity", { length: 20 }).notNull().default("medium"), // Enum: gapSeverityEnum
  
  // Gap Description
  gapDescription: text("gap_description").notNull(), // e.g., "Only 3 wedding venues in Cartagena vs. 50 in Phuket"
  missingCount: integer("missing_count"), // Estimated number of missing items
  existingCount: integer("existing_count"), // What we have
  benchmarkMarket: varchar("benchmark_market", { length: 100 }), // Compare against this market
  
  // AI-Generated Suggestion
  aiSuggestedSources: jsonb("ai_suggested_sources").default([]), // [{ source_name, url, scrape_strategy }]
  aiGeneratedDraft: jsonb("ai_generated_draft").default({}), // AI-generated content to seed expert curation
  
  // Resolution
  assignedExpertId: varchar("assigned_expert_id").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at"),
  resolutionNotes: text("resolution_notes"),
  
  // Metadata
  isAutoGenerated: boolean("is_auto_generated").default(true),
  generatedBy: varchar("generated_by", { length: 255 }), // Job ID or AI model name
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const dmoScrapeJobs = pgTable("dmo_scrape_jobs", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sourceId: varchar("source_id").references(() => dmoSources.id, { onDelete: "set null" }),
  jobType: varchar("job_type", { length: 30 }).notNull().default("search_extract"), // search_extract | crawl | batch_scrape | manual_import
  market: varchar("market", { length: 100 }).notNull(),
  
  // Query / Target
  query: text("query"), // For search-based jobs
  targetUrls: jsonb("target_urls").default([]), // For batch scrape
  startUrl: text("start_url"), // For crawl jobs
  includePaths: jsonb("include_paths").default([]), // ["/wedding", "/weddings", "/bodas"]
  excludePaths: jsonb("exclude_paths").default([]),
  maxDepth: integer("max_depth").default(2),
  
  // Status
  status: varchar("status", { length: 20 }).notNull().default("queued"), // Enum: scrapeJobStatusEnum
  totalUrls: integer("total_urls").default(0),
  processedUrls: integer("processed_urls").default(0),
  failedUrls: integer("failed_urls").default(0),
  recordsCreated: integer("records_created").default(0),
  recordsUpdated: integer("records_updated").default(0),
  
  // Error Tracking
  errorMessage: text("error_message"),
  errorDetails: jsonb("error_details").default({}),
  
  // Tool Used
  toolUsed: varchar("tool_used", { length: 30 }).default("firecrawl"), // firecrawl | tavily | brave | smartvel_api | atdw_api | manual
  toolJobId: varchar("tool_job_id", { length: 255 }), // External job ID from Firecrawl/Tavily/etc.
  
  // Scheduling
  scheduledAt: timestamp("scheduled_at"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  
  // Cost Tracking
  creditsConsumed: integer("credits_consumed").default(0),
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 4 }),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/**
 * Optimizer gap-fill ledger (migration 182, OPTIMIZER_SOURCING_BUILD_SPEC WP-B).
 *
 * `content_gap_alerts` above answers "how much DMO content do we hold per editorial type vs. a
 * target" (an UPDATE-in-place gauge, Kyoto-only, reconciled by `analyzeKyotoContentGaps`). This
 * table answers a different, narrower question the sourcing rule needs: "every time the OPTIMIZER
 * could not place a platform (`provider_services`) match and fell back to external content, what
 * city/category/kind did it need, and what filled it (or didn't)?" — real-time optimizer demand,
 * not a periodic editorial sweep, and not scoped to one market. The existing shape cannot carry
 * this: no tripId, no itemKind (service|transport|content), no source discriminator matching
 * tavily/google/grok/unfilled, and its per-(market,city,contentType) row is reconciled/UPDATEd in
 * place rather than appended.
 *
 * APPEND-ONLY (§17 posture): one row per external-fill event, no UPDATE/DELETE path in app code.
 * "Dedupe by counts, not UPDATE-in-place of facts" is implemented at READ time — the admin summary
 * GROUPs BY (city, category) and COUNTs rows in a window — rather than by mutating a bucket row, so
 * a persistent gap reads as rising demand volume without any fact ever being rewritten.
 *
 * NO DB CHECK on item_kind/source (migration-159/171/177 posture): canonical vocabulary lives in
 * TS (`OPTIMIZER_GAP_ITEM_KINDS` / `OPTIMIZER_GAP_SOURCES` below) — a brand-new all-default-free
 * table has no legacy rows, so a CHECK here would buy nothing and only add a publish-push remap
 * trap risk if the vocabulary ever grows. `tripId` is a SOFT reference, deliberately no FK: a
 * demand-ledger row is a fact about what the optimizer needed, and must outlive the trip it was
 * observed on (the `reconciliationExceptions.bookingId` precedent, one section up). Table + both
 * indexes are declared here in shared/schema.ts in the same commit as the migration (CLAUDE.md
 * deploy-push durability rule) and its insert schema is `.pick()`-based (§19) so a future column
 * added to this table is unreachable from a client body until deliberately named.
 */
export const optimizerGapFills = pgTable(
  "optimizer_gap_fills",
  {
    id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    occurredAt: timestamp("occurred_at").defaultNow().notNull(),
    city: varchar("city", { length: 100 }).notNull(),
    /** dataType/category — e.g. "activity", "dining", "lodging", "transport", "photography". */
    category: varchar("category", { length: 100 }).notNull(),
    /** service | transport | content — app-enforced, see OPTIMIZER_GAP_ITEM_KINDS. */
    itemKind: varchar("item_kind", { length: 20 }).notNull(),
    /** tavily | google | grok | unfilled — app-enforced, see OPTIMIZER_GAP_SOURCES. */
    source: varchar("source", { length: 20 }).notNull(),
    /** Soft reference, NO FK (see rationale above). */
    tripId: varchar("trip_id"),
    details: jsonb("details").notNull().default({}),
  },
  (table) => ({
    cityCategoryIdx: index("optimizer_gap_fills_city_category_idx").on(table.city, table.category),
    occurredAtIdx: index("optimizer_gap_fills_occurred_at_idx").on(table.occurredAt),
  }),
);

/** Canonical item-kind vocabulary — app-enforced, no DB CHECK (see table comment). */
export const OPTIMIZER_GAP_ITEM_KINDS = ["service", "transport", "content"] as const;
export type OptimizerGapItemKind = (typeof OPTIMIZER_GAP_ITEM_KINDS)[number];

/** Canonical fill-source vocabulary — app-enforced, no DB CHECK (see table comment). 'unfilled'
 *  is the honest default when no tracked pipeline (Tavily/Google/Grok) actually produced the item
 *  — e.g. the optimizer's own LLM knowledge filled it, or nothing did. */
export const OPTIMIZER_GAP_SOURCES = ["tavily", "google", "grok", "unfilled"] as const;
export type OptimizerGapSource = (typeof OPTIMIZER_GAP_SOURCES)[number];

// === Zod Schemas & Types for DMO Tables ===

export const insertDmoSourceSchema = createInsertSchema(dmoSources).omit({ id: true, createdAt: true, updatedAt: true, lastIngestedAt: true, totalRecords: true });
export type DmoSource = typeof dmoSources.$inferSelect;
export type InsertDmoSource = z.infer<typeof insertDmoSourceSchema>;

export const insertDmoRawContentSchema = createInsertSchema(dmoRawContent).omit({ id: true, createdAt: true, updatedAt: true, scrapedAt: true, expertReviewedAt: true, publishedAt: true, embeddingVector: true, aiSummary: true, aiSuggestedTags: true });
export type DmoRawContent = typeof dmoRawContent.$inferSelect;
export type InsertDmoRawContent = z.infer<typeof insertDmoRawContentSchema>;

export const insertExpertDmoCollectionSchema = createInsertSchema(expertDmoCollections).omit({ id: true, createdAt: true, updatedAt: true });
export type ExpertDmoCollection = typeof expertDmoCollections.$inferSelect;
export type InsertExpertDmoCollection = z.infer<typeof insertExpertDmoCollectionSchema>;

export const insertExpertDmoCollectionItemSchema = createInsertSchema(expertDmoCollectionItems).omit({ id: true, addedAt: true });
export type ExpertDmoCollectionItem = typeof expertDmoCollectionItems.$inferSelect;
export type InsertExpertDmoCollectionItem = z.infer<typeof insertExpertDmoCollectionItemSchema>;

export const insertExpertDmoEditSchema = createInsertSchema(expertDmoEdits).omit({ id: true, createdAt: true, updatedAt: true, reviewedAt: true });
export type ExpertDmoEdit = typeof expertDmoEdits.$inferSelect;
export type InsertExpertDmoEdit = z.infer<typeof insertExpertDmoEditSchema>;

export const insertContentGapAlertSchema = createInsertSchema(contentGapAlerts).omit({ id: true, createdAt: true, updatedAt: true, resolvedAt: true });
export type ContentGapAlert = typeof contentGapAlerts.$inferSelect;
export type InsertContentGapAlert = z.infer<typeof insertContentGapAlertSchema>;

export const insertDmoScrapeJobSchema = createInsertSchema(dmoScrapeJobs).omit({ id: true, createdAt: true, updatedAt: true, startedAt: true, completedAt: true, scheduledAt: true });
export type DmoScrapeJob = typeof dmoScrapeJobs.$inferSelect;
export type InsertDmoScrapeJob = z.infer<typeof insertDmoScrapeJobSchema>;

// ALLOWLIST (§19/#PS18 target shape, ratchet-exempt): the ledger writer only ever needs these six
// fields — id/occurredAt are server-derived — so a future column added to optimizer_gap_fills is
// unreachable until deliberately picked here.
export const insertOptimizerGapFillSchema = createInsertSchema(optimizerGapFills).pick({
  city: true,
  category: true,
  itemKind: true,
  source: true,
  tripId: true,
  details: true,
});
export type OptimizerGapFill = typeof optimizerGapFills.$inferSelect;
export type InsertOptimizerGapFill = z.infer<typeof insertOptimizerGapFillSchema>;

// === DMO Relations ===

export const dmoSourcesRelations = relations(dmoSources, ({ many }) => ({
  rawContent: many(dmoRawContent),
  scrapeJobs: many(dmoScrapeJobs),
}));

export const dmoRawContentRelations = relations(dmoRawContent, ({ one, many }) => ({
  source: one(dmoSources, { fields: [dmoRawContent.sourceId], references: [dmoSources.id] }),
  expertReviewer: one(users, { fields: [dmoRawContent.expertReviewedBy], references: [users.id] }),
  publisher: one(users, { fields: [dmoRawContent.publishedBy], references: [users.id] }),
  collectionItems: many(expertDmoCollectionItems),
  expertEdits: many(expertDmoEdits),
}));

export const expertDmoCollectionsRelations = relations(expertDmoCollections, ({ one, many }) => ({
  expert: one(users, { fields: [expertDmoCollections.expertId], references: [users.id] }),
  items: many(expertDmoCollectionItems),
}));

export const expertDmoCollectionItemsRelations = relations(expertDmoCollectionItems, ({ one }) => ({
  collection: one(expertDmoCollections, { fields: [expertDmoCollectionItems.collectionId], references: [expertDmoCollections.id] }),
  rawContent: one(dmoRawContent, { fields: [expertDmoCollectionItems.rawContentId], references: [dmoRawContent.id] }),
}));

export const expertDmoEditsRelations = relations(expertDmoEdits, ({ one }) => ({
  rawContent: one(dmoRawContent, { fields: [expertDmoEdits.rawContentId], references: [dmoRawContent.id] }),
  expert: one(users, { fields: [expertDmoEdits.expertId], references: [users.id] }),
  reviewer: one(users, { fields: [expertDmoEdits.reviewedBy], references: [users.id] }),
}));

export const contentGapAlertsRelations = relations(contentGapAlerts, ({ one }) => ({
  assignedExpert: one(users, { fields: [contentGapAlerts.assignedExpertId], references: [users.id] }),
}));

export const dmoScrapeJobsRelations = relations(dmoScrapeJobs, ({ one }) => ({
  source: one(dmoSources, { fields: [dmoScrapeJobs.sourceId], references: [dmoSources.id] }),
}));

// ─── Funnel Events (ADR-004) ────────────────────────────────────────────────
// Append-only audit log spanning the full traveler funnel T0→T7.
// Fire-and-forget — never await these writes on the request critical path.
// userId nullable for T0 events that fire before account creation.
export const funnelEvents = pgTable("funnel_events", {
  id:         uuid("id").primaryKey().defaultRandom(),
  sessionId:  varchar("session_id", { length: 128 }),
  userId:     varchar("user_id"),   // varchar to match users.id PK type; no FK — rows survive deletion
  tripId:     varchar("trip_id"),   // varchar to match trips.id PK type; no FK — rows survive deletion
  eventType:  varchar("event_type", { length: 64 }).notNull(),
  stage:      varchar("stage", { length: 4 }).notNull(),   // T0 – T7
  properties: jsonb("properties"),
  createdAt:  timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  // Ledger `2026-09-27-migration-indexes-declared` (R175): the five indexes migration 089 creates,
  // DECLARED here so the deploy push stops dropping them (a stamped 089 never recreates them), and
  // re-created by migration 328. Byte-equivalent to 089: `created_at DESC` is Postgres' DESC NULLS
  // FIRST, so `.desc().nullsFirst()` is load-bearing — drizzle's bare `.desc()` emits NULLS LAST
  // and would make the push plan DROP + CREATE on every publish (the ai_cost_tracking lesson).
  userIdx:      index("funnel_events_user_idx").on(table.userId),
  typeIdx:      index("funnel_events_type_idx").on(table.eventType),
  stageIdx:     index("funnel_events_stage_idx").on(table.stage),
  createdIdx:   index("funnel_events_created_idx").on(table.createdAt.desc().nullsFirst()),
  stageTimeIdx: index("funnel_events_stage_time_idx").on(table.stage, table.createdAt.desc().nullsFirst()),
}));

// Migration 349 (work plan L1-13; R-bj). An expert's answer to an "Ask a local about this" question
// (a `funnel_events` `expert_interest` row carrying `properties.itemId`). PK only; every column
// nullable with no DEFAULT/CHECK/index/FK. ONE writer, `answerInboxQuestion`
// (server/services/expert-inbox-questions.service.ts), which also enforces one answer per question.
// `status` is app-enforced: 'answered' is the only value written.
// Step 7b (R323, migration 354): one row per expert change to a traveler's plan. Nothing reaches the
// plan until the traveler accepts. New table, PK only (the new-table rule); vocabularies in
// shared/handoff.ts. Written only by server/services/expert-suggestions.service.ts.
export const expertSuggestions = pgTable("expert_suggestions", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id"),
  itemId: varchar("item_id"),
  requestId: varchar("request_id"),
  expertId: varchar("expert_id"),
  kind: varchar("kind", { length: 20 }),
  payload: jsonb("payload"),
  status: varchar("status", { length: 20 }),
  createdAt: timestamp("created_at"),
  resolvedAt: timestamp("resolved_at"),
});
export type ExpertSuggestion = typeof expertSuggestions.$inferSelect;

export const expertQuestionAnswers = pgTable("expert_question_answers", {
  id: varchar("id").primaryKey(),
  questionEventId: varchar("question_event_id"),
  tripId: varchar("trip_id"),
  itemId: varchar("item_id"),
  expertId: varchar("expert_id"),
  answer: text("answer"),
  status: varchar("status", { length: 20 }),
  createdAt: timestamp("created_at"),
});

export const insertFunnelEventSchema = createInsertSchema(funnelEvents).omit({ id: true, createdAt: true });
export type InsertFunnelEvent = z.infer<typeof insertFunnelEventSchema>;
export type FunnelEvent = typeof funnelEvents.$inferSelect;

// === Admin Notifications ===
// Created whenever a lead cannot be routed (no approved experts or zero score).
// Gives admins a push-style signal to handle dead-end leads manually.
export const adminNotifications = pgTable("admin_notifications", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(),
  message: text("message").notNull(),
  tripId: text("trip_id"),
  destination: text("destination"),
  reason: text("reason"),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
});

export const insertAdminNotificationSchema = createInsertSchema(adminNotifications).omit({ id: true, createdAt: true });
export type InsertAdminNotification = z.infer<typeof insertAdminNotificationSchema>;
export type AdminNotification = typeof adminNotifications.$inferSelect;

// === Webhook Events ===
// Durable log of every Stripe webhook received.
// Used for deduplication (stripe_event_id UNIQUE), manual reconciliation,
// and the daily admin gap-check comparing local log vs Stripe's event API.
export const webhookEvents = pgTable("webhook_events", {
  id:            uuid("id").primaryKey().defaultRandom(),
  stripeEventId: text("stripe_event_id").notNull().unique(),
  eventType:     text("event_type").notNull(),
  processed:     boolean("processed").notNull().default(false),
  processedAt:   timestamp("processed_at"),
  rawPayload:    jsonb("raw_payload").notNull(),
  error:         text("error"),
  createdAt:     timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_webhook_events_unprocessed")
    .on(table.createdAt.desc().nullsFirst())
    .where(sql`processed = false`),
  index("idx_webhook_events_created_at")
    .on(table.createdAt.desc().nullsFirst()),
]);

// Platform-account dispute and bank-payout events have their own consumer
// lifecycle: the Connect handler may receive the same Stripe event ID and
// must not suppress independent platform work via webhook_events.processed.
export const platformWebhookConsumers = pgTable("platform_webhook_consumers", {
  stripeEventId: text("stripe_event_id").notNull(),
  consumer: text("consumer").notNull(),
  eventType: text("event_type").notNull(),
  rawPayload: jsonb("raw_payload").notNull(),
  completedAt: timestamp("completed_at"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Row 98 (migration 418, HELD): when the claim was last taken. NULL = claimed before the column existed.
  claimedAt: timestamp("claimed_at"),
}, (table) => [primaryKey({ columns: [table.stripeEventId, table.consumer] })]);

// The terminal outcome is shared by both verified webhook consumers so a
// late created/updated event cannot reopen a dispute after it closes.
export const stripeDisputeLifecycle = pgTable("stripe_dispute_lifecycle", {
  disputeId: text("dispute_id").primaryKey(),
  terminalOutcome: text("terminal_outcome"),
  bookingStatus: jsonb("booking_status").notNull().default({}),
  closedAt: timestamp("closed_at"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertWebhookEventSchema = createInsertSchema(webhookEvents).omit({ id: true, createdAt: true });
export type InsertWebhookEvent = z.infer<typeof insertWebhookEventSchema>;
export type WebhookEvent = typeof webhookEvents.$inferSelect;

// === QA Run Snapshots ===
// Stores each nightly (or manual) QA run for diff reporting and dashboard badge.
export const qaRunSnapshots = pgTable("qa_run_snapshots", {
  id:           uuid("id").primaryKey().defaultRandom(),
  ranAt:        timestamp("ran_at").notNull().defaultNow(),
  triggeredBy:  text("triggered_by").notNull().default("scheduled"),
  results:      jsonb("results").$type<Record<string, { pass: boolean; detail: string }>>().notNull().default({}),
  passCount:    integer("pass_count").notNull().default(0),
  failCount:    integer("fail_count").notNull().default(0),
  partialCount: integer("partial_count").notNull().default(0),
  totalCount:   integer("total_count").notNull().default(0),
});

/**
 * QA CHECKLIST PROGRESS (migration 454) — per-admin checklist state, replacing the browser copy.
 */
export const qaChecklistProgress = pgTable("qa_checklist_progress", {
  adminUserId: varchar("admin_user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  statuses: jsonb("statuses").notNull().default({}),
  notes: jsonb("notes").notNull().default({}),
  tester: text("tester"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type QaChecklistProgress = typeof qaChecklistProgress.$inferSelect;

export const insertQaRunSnapshotSchema = createInsertSchema(qaRunSnapshots).omit({ id: true });
export type InsertQaRunSnapshot = z.infer<typeof insertQaRunSnapshotSchema>;
export type QaRunSnapshot = typeof qaRunSnapshots.$inferSelect;

// === Ready-Made Trips (Trips by Locals) — migration 133, spec v3 ===
// The cloneable-trip product: a listing pointing at a REAL author-owned trip (trips.authorId set,
// trips.userId NULL) that clones into the buyer's editable PlanCard on purchase. Distinct from
// expert_templates (the view-only "Guides" lane). Born 'draft'; admin approval only (D1a).

export const readyMadeTrips = pgTable("ready_made_trips", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  authorId: varchar("author_id").notNull().references(() => users.id),
  sourceTripId: varchar("source_trip_id").notNull().references(() => trips.id),
  market: varchar("market", { length: 100 }).notNull(), // launch: Kyoto only (§12)
  title: varchar("title", { length: 200 }).notNull(),
  // Nullable by design: no hero is valid (D1). A present hero is an own upload, a credited
  // official-source photo, or licensed Wikimedia Commons; photoUrl + credit live in heroImageMeta.
  heroImageUrl: text("hero_image_url"),
  heroImageMeta: jsonb("hero_image_meta"), // { unsplashId, photographer, profileUrl, downloadLocation }
  // Migration 481 (owner-approved Dec 10 2026): the hero's separate credit fields, so it draws the shared credit line.
  // heroImageMeta keeps the Unsplash download_location the publish step calls; its photographer/profileUrl are
  // superseded for display. NULLABLE, no DEFAULT, no CHECK (publish-trap posture); no backfill.
  heroImageAuthor: text("hero_image_author"),
  heroImageAuthorUrl: text("hero_image_author_url"),
  heroImageLicence: text("hero_image_licence"),
  heroImageLicenceUrl: text("hero_image_licence_url"),
  heroImageSource: text("hero_image_source"),
  heroImageSourceUrl: text("hero_image_source_url"),
  // Migration 482 (Dec 10 2026: a ready-made comes complete). Nullable, no DEFAULT, no CHECK, no backfill; values are
  // transportStateEnum / transportPickupTypeEnum and readyMadeGoodToKnowSchema, enforced in insertReadyMadeTripSchema.
  transportState: varchar("transport_state", { length: 20 }),
  transportPickupType: varchar("transport_pickup_type", { length: 20 }),
  transportNote: text("transport_note"),
  transportPickupPlace: text("transport_pickup_place"),
  goodToKnow: jsonb("good_to_know"), // array of short strings
  // Migration 483 (owner-approved Dec 11 2026, local use). Nullable, no DEFAULT, no CHECK, no index, no FK, no backfill.
  // Nothing writes these yet. Value sets: readyMadeEditReviewStatusEnum, readyMadePausedReasonEnum (below).
  // The frozen copy buyers get while an edit is in review: an authoring trips row made at approval. NULL = approved
  // before this column, and buyers get the author's own build.
  liveTripId: varchar("live_trip_id"),
  pendingChanges: jsonb("pending_changes"), // listing fields edited while live, held until approved
  editReviewStatus: varchar("edit_review_status", { length: 20 }), // pending | rejected; NULL = no edit in review
  editSubmittedAt: timestamp("edit_submitted_at"),
  reviewNotes: text("review_notes"), // internal reviewer notes, never sent to the expert
  recheckWarnedAt: timestamp("recheck_warned_at"), // the monthly check found a problem
  pausedAt: timestamp("paused_at"), // NULL = not paused
  pausedReason: varchar("paused_reason", { length: 40 }), // recheck_unfixed | reviewer
  recheckFailedAt: timestamp("recheck_failed_at"), // kept after un-pause
  petsWelcome: boolean("pets_welcome"), // NULL = not stated, never "no"
  durationDays: integer("duration_days").notNull(),
  // "Type of Plan" — the headline of the store's quality structure (migration 134). NULL only in
  // draft; the submit gate requires it. Vocabulary: shared/ready-made-plan-types.ts (code-validated,
  // no DB CHECK, so the editorial list can grow without a schema migration).
  planType: varchar("plan_type", { length: 60 }),
  // Free-text theme label for planType='custom' only (migration 184, decision-maker approved Aug 9
  // 2026 — shared/ready-made-plan-types.ts's "custom" vocabulary entry). NULL for every non-custom
  // key; server validation (server/routes/ready-made.routes.ts) requires 3..80 trimmed chars
  // whenever planType==='custom' and clears/nulls this column on any save that picks a non-custom
  // key, so free text never leaks into the validated planType column and the closed taxonomy can't
  // sprawl (see the module header on shared/ready-made-plan-types.ts).
  planTypeCustom: varchar("plan_type_custom", { length: 80 }),
  bestSeason: varchar("best_season", { length: 60 }),
  pricingMode: varchar("pricing_mode", { length: 20 }).notNull().default("fixed"), // CHECK fixed|per_traveler
  priceCents: integer("price_cents"), // display/charge base; USD-only v1; resolved with fee band
  feeBandKey: varchar("fee_band_key", { length: 100 }).notNull().default("ready_made_trip"),
  status: varchar("status", { length: 20 }).notNull().default("draft"), // CHECK draft|submitted|approved|rejected|withdrawn (migration 163)
  badge: varchar("badge", { length: 30 }),
  insideCounts: jsonb("inside_counts"), // snapshot derived ONLY at the approved transition
  buildReview: jsonb("build_review"),   // Phase 2.5 advisory verdict (score + findings), admin-queue visible
  rejectionReason: text("rejection_reason"),
  submittedAt: timestamp("submitted_at"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  lastVerifiedAt: timestamp("last_verified_at"),
  active: boolean("active").notNull().default(true),
  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  // Migration 133. Deploy-push rule (see `bookings`). No WHERE in the migration — one
  // ready-made listing per source trip, unconditionally.
  sourceTripIdx: uniqueIndex("idx_rmt_source_trip").on(table.sourceTripId),
}));

export const readyMadePurchases = pgTable("ready_made_purchases", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  buyerId: varchar("buyer_id").notNull().references(() => users.id),
  readyMadeTripId: varchar("ready_made_trip_id").notNull().references(() => readyMadeTrips.id),
  pricePaidCents: integer("price_paid_cents").notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  // Idempotency anchor (§15): unique — a webhook/confirm retry can never double-clone.
  stripePaymentIntentId: varchar("stripe_payment_intent_id").notNull().unique(),
  attributionRef: varchar("attribution_ref", { length: 64 }), // share-link first-touch (map §4)
  cloneTripId: varchar("clone_trip_id").references(() => trips.id, { onDelete: "set null" }), // migration 135
  // Row is inserted only AFTER capture, so born-'paid' is correct (unlike the template pre-payment row).
  status: varchar("status", { length: 20 }).notNull().default("paid"), // CHECK paid|cloned|refunded|revoked
  purchasedAt: timestamp("purchased_at").notNull().defaultNow(),
  // Concierge revision entitlement (ledger 2026-08-22-concierge-revision, migration 252).
  // Every ready-made purchase includes ONE asynchronous REVISION from the selling expert — and that
  // is the whole entitlement (ruling 2026-09-15, punchlist D-2, ledger
  // `2026-09-15-d2-one-revision-not-a-consultation`). There is NO consultation column here and none
  // is added: the platform could never schedule, track or deliver one, so no surface promises one.
  // App-enforced vocabulary, NO DB CHECK (publish-trap rule; same posture as `status` above):
  // NULL = available (never requested), 'requested' = buyer asked, 'in_progress' = expert working,
  // 'delivered' = revision approved. Additive-nullable → behavior-neutral on apply.
  revisionStatus: varchar("revision_status", { length: 20 }),
  revisionRequestNote: text("revision_request_note"),
  revisionRequestedAt: timestamp("revision_requested_at"),
  // Concierge dispute (ledger 2026-08-22-concierge-p3, migration 253). The buyer's "something
  // wrong" recourse after self-serve refund removal — a concern reviewed by an admin, never an
  // automatic refund. App-enforced vocabulary, NO DB CHECK (publish-trap rule): NULL = none,
  // 'open' = awaiting admin, 'resolved_refunded' | 'resolved_dismissed' = terminal. Transitions
  // are server-owned atomic conditionals (§15 shape); resolver identity is KEPT (provenance
  // audit: review identity must be superseded, never erased). Additive-nullable.
  disputeStatus: varchar("dispute_status", { length: 24 }),
  disputeReason: text("dispute_reason"),
  disputedAt: timestamp("disputed_at"),
  disputeResolvedAt: timestamp("dispute_resolved_at"),
  disputeResolvedBy: varchar("dispute_resolved_by").references(() => users.id, { onDelete: "set null" }),
  // Migration 483: how an admin resolved the concern. upheld | dismissed (readyMadeDisputeOutcomeEnum). NULL = no
  // concern, or one not yet resolved; rows resolved before this column stay NULL. Nullable, no DEFAULT, no CHECK.
  disputeOutcome: varchar("dispute_outcome", { length: 20 }),
  // ── THE BUYER WAS TOLD (migration 297, ruling 2026-09-15 punchlist D-18 = option A; ledger
  // `2026-09-15-d18-announced-marker`). Additive nullable, NO DEFAULT, NO CHECK (publish-trap
  // posture). Declared HERE, not only in the migration, per the deploy-push durability rule.
  //
  // WHAT IT RECORDS: that the buyer's delivery announcement EXISTS — the bell row that ledger
  // `2026-09-14-readymade-notifications` landed, and the email gated on it. That lane made the send
  // exactly-once (the atomic `paid → cloned` claim, plus `notifications.dedupe_key`) and stated
  // its own LIVENESS gap out loud: a process dying between the claim and the send left a
  // DELIVERED purchase announced to nobody, with nothing recording the fact and nothing able to
  // retry it. This column is that record.
  //
  // §13: NULL = NO RECORD OF AN ANNOUNCEMENT, and there is NO BACKFILL — nothing on disk says
  // when a buyer was told, so a stamped default would claim a fact nobody has.
  //
  // ONE WRITER (§18 rule 1): `notifyBuyerOfReadyMadeDelivery` — the ONE shared sender — stamps it
  // through an atomic conditional (`storage.markReadyMadePurchaseNotified`, `WHERE notified_at IS
  // NULL`) once it knows the notification row exists. §17's drift job DETECTS a `cloned` row with
  // a NULL marker past the announce grace and hands it BACK to that same notifier (recovery
  // arriving late, the §17 narrow exception); the job never writes this column itself.
  //
  // §19: OMITTED from `insertReadyMadePurchaseSchema` and re-admitted by no pick — there is
  // nothing here for a client to say, and a client that could stamp it could silence its own
  // undelivered-purchase finding.
  notifiedAt: timestamp("notified_at"),
}, (table) => ({
  // Migration 133. Deploy-push rule (see `bookings`). Partial WHERE mirrored verbatim: a buyer
  // may hold only ONE live purchase of a listing, but refunded/revoked rows must be allowed to
  // accumulate — a full unique index would block re-purchase after a refund.
  buyerTripActiveIdx: uniqueIndex("idx_rmp_buyer_trip_active")
    .on(table.buyerId, table.readyMadeTripId)
    .where(sql`status IN ('paid','cloned')`),
}));

export const boards = pgTable("boards", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  ownerId: varchar("owner_id").references(() => users.id, { onDelete: "cascade" }), // null = editorial (platform)
  boardType: varchar("board_type", { length: 20 }).notNull(), // CHECK wishlist|storefront|editorial (v1 writes storefront|editorial only; ♡ uses saved_items)
  title: varchar("title", { length: 200 }).notNull(),
  slug: varchar("slug", { length: 200 }).unique(), // editorial boards route /collections/:slug
  market: varchar("market", { length: 100 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const boardItems = pgTable("board_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  boardId: varchar("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  readyMadeTripId: varchar("ready_made_trip_id").notNull().references(() => readyMadeTrips.id, { onDelete: "cascade" }),
  position: integer("position"),
  addedAt: timestamp("added_at").notNull().defaultNow(),
}, (table) => ({
  boardTripUnique: unique("board_items_board_trip_unique").on(table.boardId, table.readyMadeTripId),
}));

export const insertReadyMadeTripSchema = createInsertSchema(readyMadeTrips).omit({ id: true, createdAt: true, updatedAt: true, sourceClass: true, reuseClass: true }).extend({
  // Migration 482: no DB CHECK exists, so this is the enforcement.
  ...transportFieldChecks,
  goodToKnow: readyMadeGoodToKnowSchema,
  // Migration 483: no DB CHECK exists, so this is the enforcement.
  editReviewStatus: z.enum(readyMadeEditReviewStatusEnum).nullable().optional(),
  pausedReason: z.enum(readyMadePausedReasonEnum).nullable().optional(),
});
export type ReadyMadeTrip = typeof readyMadeTrips.$inferSelect;
export type InsertReadyMadeTrip = z.infer<typeof insertReadyMadeTripSchema>;
export const insertReadyMadePurchaseSchema = createInsertSchema(readyMadePurchases).omit({
  id: true,
  purchasedAt: true,
  // Revision entitlement is never set at purchase creation — it is driven only by the
  // request-revision / deliver endpoints (targeted UPDATEs), never mass-assigned (§19 posture).
  revisionStatus: true,
  revisionRequestNote: true,
  revisionRequestedAt: true,
  // Dispute state is server-owned (concern endpoint + admin resolve only) — same §19 posture.
  disputeStatus: true,
  disputeReason: true,
  disputedAt: true,
  disputeResolvedAt: true,
  disputeResolvedBy: true,
  disputeOutcome: true,
  // Migration 297 / D-18: the announcement marker is stamped by the ONE shared notifier after a
  // send, and by nothing else — same §19 posture as the two families above.
  notifiedAt: true,
});
export type ReadyMadePurchase = typeof readyMadePurchases.$inferSelect;
export type InsertReadyMadePurchase = z.infer<typeof insertReadyMadePurchaseSchema>;
export type Board = typeof boards.$inferSelect;
export type BoardItem = typeof boardItems.$inferSelect;

// short_links — backoffice S3 short-link + click store (migration 139). NO CHECK on target_type —
// vocabulary ('storefront'|'service'|'ready_made') is app-enforced (short-links.routes.ts) — 'template'
// retired with the expert-template lane (ledger 2026-09-03-expert-templates-consumer-sunset); legacy rows keep it,
// same posture as users.handle (migration 136): a CHECK over an app-layer vocabulary is the
// publish-time push trap. target_id is nullable (storefront links carry no target_id — the owner's
// handle is resolved at redirect time, never baked into the row).
// `frame` (migration 193, D4 — docs/briefs/SERVICE_FUNDAMENTALS_DECISIONS.md, decision-maker
// ratified Aug 10 2026): additive nullable varchar, same NO-CHECK posture as target_type — the
// closed allowlist (`shared/share-frames.ts` SHARE_FRAMES) is app-enforced at the create route.
// NULL = an untagged/generic link, the historical shape; every pre-193 row and every caller that
// omits frame keeps working exactly as before. Frame participates in the create-path dedupe
// identity (owner + targetType + targetId + frame) so each frame mints its OWN code.
export const shortLinks = pgTable("short_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: varchar("code", { length: 12 }).notNull().unique(),
  ownerUserId: varchar("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  targetType: varchar("target_type", { length: 30 }).notNull(),
  targetId: varchar("target_id"),
  frame: varchar("frame", { length: 20 }),
  clicks: integer("clicks").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  // D6 rails attribution (migration 198, ruling 61). NULL = never expires — every link shared
  // before this column existed behaves identically. Read by the rails MONEY decision only
  // (rails-attribution.service.ts): past-dated ⇒ the ref no longer selects the rails band lane.
  // The /r/:code redirect and the S4 analytics attribution deliberately ignore it — a click that
  // really happened stays a true analytics fact whatever the fee lane says (§13).
  expiresAt: timestamp("expires_at"),
}, (table) => [
  index("idx_short_links_owner_user_id").on(table.ownerUserId),
]);

// §18 rule 3 ("a field with no consumer is still stripped") + ruling 66's money-timer precedent:
// `expiresAt` GATES a fee lane (an unexpired link selects the rails band, an expired one does not),
// so it is omitted here as well as being absent from the route's hand-written body schema. This
// schema is parsed off no request body today; that is exactly why it must not become the way in.
export const insertShortLinkSchema = createInsertSchema(shortLinks).omit({ id: true, clicks: true, createdAt: true, expiresAt: true });
export type ShortLink = typeof shortLinks.$inferSelect;
export type InsertShortLink = z.infer<typeof insertShortLinkSchema>;

// === Provider Back-Office Wave — migration 189 (decision-maker approved Aug 9 2026) ===
// Two new tables, neither wired to enforcement yet — the feature builds that read/write these
// beyond the create path land separately. Vacation mode itself lives on `users`
// (shared/models/auth.ts: vacationUntil/vacationMessage), not here.

// offering_type_requests — provider "I don't see my offering" requests. status is app-enforced
// (pending|approved|rejected), no DB CHECK (house posture). Consumed by the admin categories page.
export const offeringTypeRequests = pgTable("offering_type_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  requestedName: varchar("requested_name", { length: 120 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 30 }).notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("offering_type_requests_status_idx").on(table.status),
]);

// ALLOWLIST (§19/#PS18 target shape, ratchet-exempt — new schemas must be .pick()-based per
// scripts/check-omit-schema-ratchet.cjs): a request only ever needs to carry the requester's own
// text; id/userId/status/timestamps are all server-derived (userId from the session, status
// defaults 'pending', the rest by the DB).
export const insertOfferingTypeRequestSchema = createInsertSchema(offeringTypeRequests).pick({
  requestedName: true,
  description: true,
});
export type OfferingTypeRequest = typeof offeringTypeRequests.$inferSelect;
export type InsertOfferingTypeRequest = z.infer<typeof insertOfferingTypeRequestSchema>;

/** App-enforced offering_type_requests.status vocabulary — no DB CHECK (house posture). */
export const OFFERING_TYPE_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type OfferingTypeRequestStatus = (typeof OFFERING_TYPE_REQUEST_STATUSES)[number];

// demand_signal_events — append-only §13 event log. Every trending/demand surface must read
// ONLY these logged events; writers land in the feature builds that produce each signal kind,
// not here. kind is app-enforced (stay_anchor_miss|places_fallthrough|no_stay_flag|
// search_unfilled), no DB CHECK — same posture as optimizer_gap_fills (migration 182).
export const demandSignalEvents = pgTable("demand_signal_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  kind: varchar("kind", { length: 40 }).notNull(),
  market: varchar("market", { length: 100 }),
  category: varchar("category", { length: 60 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  context: jsonb("context"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("demand_signal_events_kind_created_idx").on(table.kind, table.createdAt),
  index("demand_signal_events_market_idx").on(table.market),
]);

// ALLOWLIST (§19/#PS18 target shape, ratchet-exempt — see optimizer_gap_fills precedent): id/
// createdAt are server-derived; every other column is writer-supplied signal data.
export const insertDemandSignalEventSchema = createInsertSchema(demandSignalEvents).pick({
  kind: true,
  market: true,
  category: true,
  latitude: true,
  longitude: true,
  context: true,
});
export type DemandSignalEvent = typeof demandSignalEvents.$inferSelect;
export type InsertDemandSignalEvent = z.infer<typeof insertDemandSignalEventSchema>;

/** App-enforced demand_signal_events.kind vocabulary — no DB CHECK (house posture). */
export const DEMAND_SIGNAL_EVENT_KINDS = [
  "stay_anchor_miss",
  "places_fallthrough",
  "no_stay_flag",
  "search_unfilled",
  // Partner Demand Data lane 2A.5 (ledger 2026-08-17-partner-demand-phase2-rulings, Market
  // Research spec of record): the two Market Research interaction signals — a map layer toggled
  // on/off (`layer_toggled`) and a research "where does demand want to go" circle tapped
  // (`research_circle_tapped`). REGISTERED ONLY — no UI writes them yet (the Market Research page
  // is Phase 3 ground-truth, not built in Phase 2). Reserving the vocabulary now keeps the write
  // sites, when they land, from inventing an unregistered kind. Both remain advisory
  // fire-and-forget (`logDemandSignal`), never same-transaction — that guarantee is
  // item_transition_log's (R10/R15), never blended here.
  "layer_toggled",
  "research_circle_tapped",
] as const;
export type DemandSignalEventKind = (typeof DEMAND_SIGNAL_EVENT_KINDS)[number];

// Partner Demand 2B skeleton rollup (ledger 2026-08-18-partner-demand-2b, migration 243). The L6
// single-computation home for every demand figure: one row per (market_slug, date, metric,
// partner_id?, service_id?). `value` is jsonb so a scalar (unmet_demand_slip) and a structured
// funnel (slip_funnel) share one shape; `source_row_count` is the N behind the figure (feeds the
// read-path floor gate AND the show-the-N honesty furniture). Declared here per the publish-trap
// rule. Admin/internal only — never partner-facing except through the floor-enforced read endpoint.
// The nightly job is REPLACE-BY-DATE (delete a market-local date's rows, insert fresh) so recompute
// is idempotent without depending on NULL-in-unique semantics.
export const UNMAPPED_MARKET_SLUG = "__unmapped__" as const; // the R13 bucket's reserved slug value
// unmet_demand_stay (R19, ledger 2026-08-18-partner-demand-phase3) — property-shaped demand, kept
// strictly separate from the service-shaped slip; app-enforced (metric column has NO DB CHECK).
export const DEMAND_ROLLUP_METRICS = ["unmet_demand_slip", "slip_funnel", "unmet_demand_stay"] as const;
export type DemandRollupMetric = (typeof DEMAND_ROLLUP_METRICS)[number];

export const partnerDemandRollup = pgTable("partner_demand_rollup", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  marketSlug: varchar("market_slug", { length: 40 }).notNull(), // real slug or UNMAPPED_MARKET_SLUG
  date: date("date").notNull(),                                 // MARKET-LOCAL date (not UTC)
  metric: varchar("metric", { length: 40 }).notNull(),          // DEMAND_ROLLUP_METRICS
  partnerId: varchar("partner_id"),                             // nullable — market-level rows: NULL
  serviceId: varchar("service_id"),                             // nullable — per-service rows only
  value: jsonb("value").notNull(),                              // metric payload (scalar or funnel)
  sourceRowCount: integer("source_row_count").notNull(),        // the N (floor gate + show-the-N)
  computedAt: timestamp("computed_at").notNull().defaultNow(),
}, (t) => [
  // Hygiene unique on the full scope key. NULL partner/service are distinct in a plain unique, but
  // the replace-by-date job deletes a date's rows before inserting, so market-level dupes never form.
  uniqueIndex("pdr_scope_unique").on(t.marketSlug, t.date, t.metric, t.partnerId, t.serviceId),
  index("pdr_market_date_idx").on(t.marketSlug, t.date),
]);
export const insertPartnerDemandRollupSchema = createInsertSchema(partnerDemandRollup).pick({
  marketSlug: true,
  date: true,
  metric: true,
  partnerId: true,
  serviceId: true,
  value: true,
  sourceRowCount: true,
});
export type PartnerDemandRollup = typeof partnerDemandRollup.$inferSelect;
export type InsertPartnerDemandRollup = z.infer<typeof insertPartnerDemandRollupSchema>;

// demand_onepager_approvals — R32 (ledger 2026-08-20-partner-demand-onepager-lifecycle; migration 245).
// The Phase 4 admin control persists ONLY the approval DECISION — the draft/approved PDF is regenerated
// deterministically on demand (generateOnepagerDraft), so no PDF blob is stored. A row EXISTS iff the
// market's one-pager is APPROVED. Approval is KEPT only while (a) `templateVersion` matches the current
// ONEPAGER_TEMPLATE_VERSION and (b) the market still clears the public floor for the approved variant;
// the re-validation job WITHDRAWS (deletes) a row that fails either, honestly ending the artifact. §19
// posture: no createInsertSchema (writes are a hand-written allowlist in the service). Declared here per
// the publish-trap rule (additive, no DB CHECK — variant app-enforced, migration-181/195 posture).
export const demandOnepagerApprovals = pgTable("demand_onepager_approvals", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  marketSlug: varchar("market_slug", { length: 40 }).notNull().unique(),
  variant: varchar("variant", { length: 20 }).notNull(), // approved variant: property-led | service-led
  approvedBy: varchar("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at").notNull().defaultNow(),
  templateVersion: integer("template_version").notNull(), // ONEPAGER_TEMPLATE_VERSION at approval time
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type DemandOnepagerApproval = typeof demandOnepagerApprovals.$inferSelect;

// Ordered route stops for a provider service — CLAUDE.md ruling 22 (decision-maker ratified
// Aug 10, 2026; migration 192). dmo_extracted_places pattern: child rows, CASCADE, composite
// UNIQUE on (service_id, position). lat/lng nullable — an unlocated stop stays visibly flagged
// in lists and is NEVER guessed onto the map (§13; no city-center fallback). Positions are
// server-derived from array order on the replace-list write (PUT
// /api/provider/services/:id/route-points) — never client-numbered. Declared here per the
// publish-trap rule (table + UNIQUE + index must survive the deploy push).
export const serviceRoutePoints = pgTable("service_route_points", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 1-based stop order (the numbered pins)
  name: varchar("name", { length: 255 }).notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  // TC-3 seed (migration 369): the OpenStreetMap node the coordinates were read from. Nullable; NULL = not
  // from an OSM node (an owner's own placement). Where set, "© OpenStreetMap contributors" applies.
  osmNodeId: bigint("osm_node_id", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_route_points_service_position_unique").on(table.serviceId, table.position),
  index("service_route_points_service_idx").on(table.serviceId),
]);
export type ServiceRoutePoint = typeof serviceRoutePoints.$inferSelect;

/**
 * TC-3a (migration 368; ledger `2026-10-11-tc3a-ride-item`): the facts a TRANSPORT catalog row carries that
 * `provider_services` has no column for — one row per service (UNIQUE), FK CASCADE. A service is a ride in
 * the catalog exactly when it has a row here. `official_source` is REQUIRED (FD-3's admission rule: nothing
 * seeds without the official page it was read from); every other fact is NULL until an official read
 * confirms it, and NULL is never rendered as "no rule". Pins live in `service_route_points` (first =
 * boarding, last = exit). Born empty; table and index declared here per the deploy-push durability rule.
 */
export const serviceTransportFacts = pgTable("service_transport_facts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  weatherRule: text("weather_rule"),
  weatherFallbackMode: varchar("weather_fallback_mode", { length: 20 }),
  luggageRule: text("luggage_rule"),
  passValidity: text("pass_validity"),
  paymentConstraints: text("payment_constraints"),
  officialLink: text("official_link"),
  officialSource: text("official_source").notNull(),
  verifiedAt: timestamp("verified_at"),
  bookingWindowDays: integer("booking_window_days"),
  osmAttribution: boolean("osm_attribution"),
  // TC-3 seed (migration 369; ledger `2026-10-11-tc3-ride-seed`): `fact_sources` maps every seeded field
  // (a column name, or `notes.<key>`) to { url, quote } from the official read — no entry, no value.
  // `notes` holds the facts no column carries (fares in yen, calendar caveat, duration conflict, child
  // height, pairing note …). Both nullable, no DEFAULT; NULL = nothing seeded.
  factSources: jsonb("fact_sources"),
  notes: jsonb("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("service_transport_facts_service_id_uniq").on(table.serviceId),
]);
export type ServiceTransportFacts = typeof serviceTransportFacts.$inferSelect;

/**
 * D-25 (migration 303, ledger `2026-09-15-d24-d26-acceptance-columns`; punchlist D-25 = option A).
 * ONE ROW PER REVISION A TRAVELER ASKED FOR, on the `service_route_points` / `dmo_extracted_places`
 * child-row pattern: FK -> `service_bookings(id)` ON DELETE CASCADE, UNIQUE (booking_id,
 * "position"), an index on the parent. Table, UNIQUE and index are all declared HERE per the
 * deploy-push durability rule (an object this file does not declare is dropped at publish and never
 * recreated, because the migration is already stamped).
 *
 * WHY A TABLE AND NOT A COUNTER. A `revisions_used` integer answers *how many* and nothing else: it
 * cannot carry the traveler's WORDS — which are the evidence an admin review needs — and it cannot
 * say when a revision was asked for or when it was answered. The COUNT is DERIVED from these rows
 * and never stored beside them (§18 rule 1), and the ALLOWANCE is the listing's own
 * `provider_services.revisions_included`, READ on every decision and never copied onto the booking
 * (§19 — a copied allowance is a second authority a client could have influenced at birth).
 *
 * THERE IS DELIBERATELY NO `revision_status` MIRROR of the ready-made shape. Ready-made needs one
 * because its entitlement is exactly one and lives on the purchase row; here the allowance is N and
 * these rows say the same thing more precisely.
 *
 * §13: `resolvedAt` NULL = STILL OPEN — the seller has not re-delivered. A resolved row is never
 * deleted and the position is never reused, because the history IS the evidence.
 */
export const bookingRevisionRequests = pgTable("booking_revision_requests", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  bookingId: varchar("booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 1-based, derived server-side from the existing rows
  note: text("note"),
  requestedAt: timestamp("requested_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("booking_revision_requests_booking_position_unique").on(table.bookingId, table.position),
  index("booking_revision_requests_booking_idx").on(table.bookingId),
]);
export type BookingRevisionRequest = typeof bookingRevisionRequests.$inferSelect;

/**
 * D-32 (migration 306, ledger `2026-09-16-d32-d35-bundle-components`; punchlist D-32 = option A).
 * ONE ROW PER COMPONENT OF A PURCHASED BUNDLE, on the `booking_revision_requests` / `service_route_points`
 * child-row pattern: FK -> `service_bookings(id)` ON DELETE CASCADE, UNIQUE (booking_id,
 * component_service_id), an index on the parent. Table, UNIQUE and index are all declared HERE per the
 * deploy-push durability rule (an object this file does not declare is dropped at publish and never
 * recreated, because the migration is already stamped).
 *
 * WHY A TABLE AND NOT THE EXISTING JSONB. Per-component COMPLETION already lived on
 * `booking_details.componentCompletions` (a `{componentId: ISO}` map). It cannot carry FAILED, and —
 * the load-bearing half — a jsonb key cannot be the target of an atomic conditional the way a row
 * can, so every §15 claim the partial-completion state machine needs would be a read-modify-write
 * on the whole document. A row is claimed with `UPDATE … WHERE status = 'pending'`; the statement is
 * the guard (§15/§18b).
 *
 * BORN AT CHECKOUT, by the checkout claim's composer (`storage.createServiceBooking`, from the
 * purchase-time `bundleComponents` snapshot, inside the birth transaction) and by nothing else — the
 * §19d "server composer keeps a named exemption" posture: the client-facing birth rail strips the
 * snapshot key (`shared/booking-details-admission.ts`) so no body can plant components or prices.
 * `snapshot_price_cents` is D-33's price — SERVER-DERIVED from the catalog at checkout (§14), never
 * from a body, and never re-read from the listing later (a seller repricing must not move a refund).
 *
 * `status` is app-enforced with NO DB CHECK (`shared/bundle-component-states.ts`,
 * `BUNDLE_COMPONENT_STATUS`), the publish-trap posture. `delivered_at`, `accepted_at`, `cancelled_at`,
 * `refunded_at`, `refund_amount_cents` and `stripe_refund_id` are the D-32 ruling's columns for the
 * per-component acceptance (D-6/D-7, inherited) and the component REFUND (brief lane 4); they have
 * NO WRITER in this lane and every reader OMITS them when NULL (§13).
 *
 * NO BACKFILL. A booking born before this table has no rows; its `componentCompletions` jsonb stays
 * the legacy source of record, read as such and NAMED as such (`componentStateSource:
 * "legacy_jsonb"`), and it can never become `partially_completed` — that state needs a price.
 *
 * `component_service_id` deliberately carries NO FK to `provider_services`: the row is a SNAPSHOT of
 * what was bought (the ready-made posture), and a component the seller later deletes must not take
 * the traveler's record of it away.
 */
export const bookingComponentStates = pgTable("booking_component_states", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  bookingId: varchar("booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  componentServiceId: varchar("component_service_id").notNull(),
  position: integer("position"), // the snapshot's order, 0-based; NULL = not recorded
  serviceName: text("service_name"), // the component's name AS BOUGHT (the snapshot's), for §13-honest naming
  status: varchar("status", { length: 20 }).notNull(), // app-enforced; the composer writes `pending`
  snapshotPriceCents: integer("snapshot_price_cents"), // D-33; NULL = not captured, never 0
  // D-51 (ledger `2026-09-16-bundle-partial-settlement`; migration 307): the CONTRACT fact beside the
  // catalog fact — this component's pro-rata share of `service_bookings.total_amount`, largest-remainder
  // rounded so the bundle's allocations sum EXACTLY to the pre-fee price. Written once at birth; NULL =
  // not captured (pre-307 rows, unpriced snapshots) and blocks partial settlement (§13).
  allocationCents: integer("allocation_cents"),
  deliveredAt: timestamp("delivered_at"),
  acceptedAt: timestamp("accepted_at"),
  completedAt: timestamp("completed_at"),
  failedAt: timestamp("failed_at"),
  failureReason: text("failure_reason"),
  cancelledAt: timestamp("cancelled_at"),
  // Locked Decision 50, second half (ledger `2026-09-16-bundle-component-traveler-cancel`; migration
  // 309): the refund percent the SNAPSHOTTED cancellation policy
  // (`service_bookings.offering_contract_snapshot.policy.cancellationPolicyType`, the BUNDLE listing's
  // tier at purchase) yielded against the booking's scheduled start at the instant the traveler
  // cancelled this component. Pinned in the SAME atomic UPDATE as the `pending → cancelled` flip, so a
  // cancelled row can never lack it; the reduced mint and the settlement READ it and never re-resolve,
  // so a later reschedule, policy edit or clock moves nothing. The refunded cents are DERIVED from it
  // and `allocation_cents` (`cancelledComponentRefundCents`) — a percent cannot disagree with the
  // allocation it applies to. NULL = never traveler-cancelled under this rail; a `cancelled` row with
  // NULL here is REFUSED by the settlement (`cancel_terms_missing`, §13), never settled under a guess.
  cancelRefundPercent: integer("cancel_refund_percent"),
  // The traveler's own words, verbatim from the `.strict()` body. NULL = none given (§13). The
  // seller's `failure_reason` is a different person's statement; the two are never merged.
  cancelReason: text("cancel_reason"),
  refundedAt: timestamp("refunded_at"),
  refundAmountCents: integer("refund_amount_cents"),
  stripeRefundId: varchar("stripe_refund_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("booking_component_states_booking_component_unique").on(table.bookingId, table.componentServiceId),
  index("booking_component_states_booking_idx").on(table.bookingId),
]);
export type BookingComponentState = typeof bookingComponentStates.$inferSelect;
// There is deliberately NO `createInsertSchema(bookingComponentStates)` — under a denylist schema every
// column is client-settable by default (§19), and this table has NO client writer at all: the composer,
// the two owner-rail transitions and the traveler's component-cancel transition write it server-side.
// The rails' bodies are explicit `.strict()` picks in `server/routes.ts` that admit a component ID
// (or take it from the path) and a reason, and never a status, a price, a percent or a timestamp.

/**
 * D-51 (ledger `2026-09-16-bundle-partial-settlement`; migration 307): A PARTIALLY FULFILLED BUNDLE
 * SETTLES ONCE BY ITS PURCHASE-TIME COMPONENT ALLOCATION. One row per booking — UNIQUE (booking_id) IS
 * the §15 claim (`INSERT … ON CONFLICT DO NOTHING`), `settled_at IS NULL` is the claimed-but-unpromoted
 * state the nightly TTL sweep reclaims (§15b), and the promote is `UPDATE … WHERE settled_at IS NULL`,
 * driven by the settlement itself and by the `charge.refunded` webhook (one promotion, two callers).
 * The four amounts are pinned at claim — BEFORE Stripe is called — and never rewritten, which is what
 * makes the amount-scoped idempotency key `bundle-settle-<bookingId>` unambiguous by construction.
 * `component_outcomes` is the immutable per-component outcome set the ruling names. The parent booking
 * STAYS `partially_completed`; the whole-row `refunded` state is never used for a partial.
 *
 * DECLARED HERE (table + UNIQUE) because the deploy push is authoritative over objects this file does
 * not carry. NO DB CHECK and NO DEFAULT on any decision-bearing column (publish-trap posture). FK ON
 * DELETE CASCADE on the `booking_component_states` pattern; the money audit that outlives the booking
 * is the `refunds` row (ON DELETE SET NULL), which the shared refund issuer writes for this refund too.
 * There is deliberately NO `createInsertSchema(bundlePartialSettlements)` — no client writer exists;
 * the settlement service is the ONE author and every amount it writes is server-derived (§14/§19).
 */
export const bundlePartialSettlements = pgTable("bundle_partial_settlements", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  bookingId: varchar("booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  /** Σ allocation_cents of the DELIVERED components — what the sale settled at. */
  settledAmountCents: integer("settled_amount_cents").notNull(),
  /** The Stripe refund total: undelivered allocation + the same share of every traveler-paid fee. */
  travelerRefundCents: integer("traveler_refund_cents").notNull(),
  /** The D-35 reduced `provider_earnings` the mint recorded, in cents. */
  sellerEarningCents: integer("seller_earning_cents").notNull(),
  /** The D-35 reduced `platform_fee` the mint recorded, in cents. */
  platformRevenueCents: integer("platform_revenue_cents").notNull(),
  componentOutcomes: jsonb("component_outcomes").notNull(),
  stripeRefundId: varchar("stripe_refund_id", { length: 255 }),
  claimedAt: timestamp("claimed_at").notNull(),
  settledAt: timestamp("settled_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("bundle_partial_settlements_booking_unique").on(table.bookingId),
]);
export type BundlePartialSettlement = typeof bundlePartialSettlements.$inferSelect;

/**
 * D-28 (ledger `2026-09-15-d28-d31-service-quotes`; migration 305): A CUSTOM QUOTE IS A CHILD ROW
 * WITH AN EXPIRY. One row per OFFER between a traveler and a listing, on the `service_route_points`
 * / `booking_revision_requests` pattern — FK -> `provider_services` ON DELETE CASCADE, UNIQUE
 * (service_id, traveler_id, "position"). A re-quote is a NEW row with `supersededBy` stamped on the
 * old; a row is never edited in place, so the record of what was offered and when it died survives.
 *
 * DECLARED HERE (table + UNIQUE + both indexes) because the deploy push is authoritative over
 * objects this file does not carry. NO DB CHECK and NO DEFAULT on any decision-bearing column
 * (publish-trap posture): the status vocabulary and the lifecycle reading live in
 * `shared/service-quotes.ts`. There is deliberately NO `createInsertSchema(serviceQuotes)` — under
 * a denylist every privileged column here (`amountCents`, `expiresAt`, `acceptedAt`,
 * `supersededBy`, `bookingId`, `status`, `position`) would be client-settable by default (§19);
 * the server writes them by explicit column and the two admissible bodies are the `.strict()`
 * picks in that module.
 *
 * §13: `amountCents` NULL = NOT YET QUOTED, never $0.00. `expiresAt` NULL on a `requested` row =
 * no offer yet, never "no deadline". `expired` is DERIVED (`status = 'quoted' AND expiresAt <= now`)
 * and never stored. `bookingId` NULL on an `accepted` row is the narrow window between the claim
 * and the stamp inside one transaction, or the failure the accept rail records — never a
 * booking that was silently not minted.
 */
export const serviceQuotes = pgTable("service_quotes", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  travelerId: varchar("traveler_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 1-based per (listing, traveler), derived server-side
  status: varchar("status", { length: 20 }).notNull(), // app-enforced: shared/service-quotes.ts
  amountCents: integer("amount_cents"),                 // provider-entered, integer-exact; NULL while requested
  currency: varchar("currency", { length: 3 }),         // USD until a currency decision exists
  requestNote: text("request_note"),                    // the traveler's words at request
  note: text("note"),                                   // the provider's words on the offer
  quotedBy: varchar("quoted_by").references(() => users.id, { onDelete: "set null" }),
  quotedAt: timestamp("quoted_at"),
  expiresAt: timestamp("expires_at"),                   // part of the accept claim's WHERE clause (§15)
  acceptedAt: timestamp("accepted_at"),                 // written only by the atomic accept claim
  declinedAt: timestamp("declined_at"),
  withdrawnAt: timestamp("withdrawn_at"),
  supersededBy: varchar("superseded_by").references((): AnyPgColumn => serviceQuotes.id, { onDelete: "set null" }),
  bookingId: varchar("booking_id").references(() => serviceBookings.id, { onDelete: "set null" }),
  // Ledger `2026-09-19-quote-plan-link` (migration 314): the plan the traveler was asking from,
  // when they asked from one. Server-verified at request time (verifyTripOwnership) — never
  // client-trusted beyond that. NULL = not asked from a plan (§13); no backfill; every reader
  // keeps today's behaviour for NULL.
  tripId: varchar("trip_id").references(() => trips.id, { onDelete: "set null" }),
  // Ledger `2026-09-19-quote-plan-link` (migration 314): the plan's OWN item for this listing,
  // when one already existed at request time. Requires tripId. Server-verified (the item must
  // belong to tripId AND reference this provider_services row). NULL = no existing plan item
  // named; no backfill.
  itineraryItemId: varchar("itinerary_item_id").references(() => itineraryItems.id, { onDelete: "set null" }),
  // Ledger 2026-10-02-beta-rollout-fees (migration 338). The owner's share of the quoted
  // amount, pinned when the quote is issued. NULL = issued before this column; accept
  // resolves the live band. No default, no check, no backfill. Omitted from the public view.
  ownerShareRate: decimal("owner_share_rate", { precision: 7, scale: 6 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_quotes_service_traveler_position_unique").on(table.serviceId, table.travelerId, table.position),
  index("service_quotes_service_idx").on(table.serviceId),
  index("service_quotes_traveler_idx").on(table.travelerId),
  index("idx_service_quotes_trip_id").on(table.tripId).where(sql`trip_id IS NOT NULL`),
]);
export type ServiceQuote = typeof serviceQuotes.$inferSelect;

/**
 * D-25 (§19): the ONE body a traveler's revision request may carry — exactly one field, and
 * `.strict()` REFUSES an unknown key rather than silently stripping it. There is deliberately no
 * `revisionsUsed`, no `position`, no `bookingId` and no status: the position is derived server-side
 * from the existing rows, the allowance is read LIVE off `provider_services.revisions_included`, and
 * the status flip is the transaction's own atomic conditional. A pick over the insert schema would
 * have admitted `bookingId` and `position`, which is exactly the mass-assignment shape §19 exists to
 * refuse — so this is hand-written and names only the traveler's own words.
 */
export const bookingRevisionNoteSchema = z
  .object({ note: z.string().trim().max(2000).nullish() })
  .strict();

// Ordered collection points for a provider service. These are NOT the places the experience
// visits (serviceRoutePoints); they describe a provider's pickup route only.
export const servicePickupRoutePoints = pgTable("service_pickup_route_points", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_pickup_route_points_service_position_unique").on(table.serviceId, table.position),
  index("service_pickup_route_points_service_idx").on(table.serviceId),
]);
export type ServicePickupRoutePoint = typeof servicePickupRoutePoints.$inferSelect;

// Travel-surcharge ZONE tiers for a provider service — DECISIONS.md ruling 81 (lane B1, migration
// 205). The `zones` mode's ordered surcharge rings, on the service_route_points/service_attestations
// child-row pattern: ON DELETE CASCADE, composite UNIQUE (service_id, position). Positions are
// server-derived from array order on the owner-gated replace-list write (PUT
// /api/provider/services/:id/surcharge-tiers) — never client-numbered. Each row is a ring: any
// pickup within `radiusKm` of the confirmed pin (and outside every smaller ring) incurs `fee`. The
// resolver picks the SMALLEST containing ring (§13 honest containment — no computed distance shown).
// `radiusKm`/`fee` are owner LISTING config (not §18 rates), but the CHARGE is derived server-side at
// checkout. Declared here per the publish-trap rule (table + UNIQUE + index must survive the deploy
// push). NO createInsertSchema: the write body is a hand-written zod ALLOWLIST in the route (§19).
export const serviceSurchargeTiers = pgTable("service_surcharge_tiers", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // 1-based ring order (smallest ⇒ largest radius)
  radiusKm: decimal("radius_km", { precision: 10, scale: 3 }).notNull(), // outer radius of this ring, km from the pin
  fee: decimal("fee", { precision: 10, scale: 2 }).notNull(),            // surcharge dollars for a pickup landing in this ring
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_surcharge_tiers_service_position_unique").on(table.serviceId, table.position),
  index("service_surcharge_tiers_service_idx").on(table.serviceId),
]);
export type ServiceSurchargeTier = typeof serviceSurchargeTiers.$inferSelect;

// S7 availability model — DECISIONS.md ledger row 102 (Wave 3 schema ballot, ratified as
// recommended, decision-maker Aug 13, 2026; docs/briefs/WAVE3_SCHEMA_PROPOSALS.md; migration 210).
// Three additive child tables. Patterns/blackouts are AUTHORING data, not the §15 claim surface —
// server/services/availability-materializer.service.ts expands a pattern minus blackouts into
// ordinary vendorAvailabilitySlots rows for a rolling window, so storage.bookSlot/releaseSlot/the
// sweep need ZERO changes. service_date_ranges is property/room authoring only this wave; S11 owns
// the range-claim machinery (checkout, §15 claim/promote/void).
//
// Weekly repeat rule ("every Tuesday 09:00-11:00, capacity 4"). Natural-key UNIQUE (service_id,
// day_of_week, start_time, end_time) — a weekly grid has no sequence, only distinct slots, so this
// deliberately does NOT follow the position-ordered service_route_points/service_surcharge_tiers
// shape (the ballot's own note). day_of_week 0=Sun..6=Sat, app-enforced range, NO DB CHECK (the
// migration-181/195 posture). Owner-gated replace-list write: PUT
// /api/provider/services/:id/availability-patterns, hand-written ALLOWLIST body (§19 — no
// createInsertSchema).
export const serviceAvailabilityPatterns = pgTable("service_availability_patterns", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  dayOfWeek: integer("day_of_week").notNull(), // 0=Sun..6=Sat, app-enforced, NO DB CHECK
  startTime: varchar("start_time", { length: 5 }).notNull(), // "HH:MM", matches earliestStartTime's shape
  endTime: varchar("end_time", { length: 5 }).notNull(),
  capacity: integer("capacity").default(1),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_availability_patterns_unique").on(table.serviceId, table.dayOfWeek, table.startTime, table.endTime),
  index("service_availability_patterns_service_idx").on(table.serviceId),
]);
export type ServiceAvailabilityPattern = typeof serviceAvailabilityPatterns.$inferSelect;

// Property/room date-range availability, per-night price (S11's future checkout input). S7-Q4
// (ratified): nightlyPrice is provider-authored config like `price` — NULL = inherit
// provider_services.price — but §14 stays in force: S11 must server-derive the stay charge from
// THIS row, never req.body. capacity = units (rooms) available across the range. Owner-gated
// replace-list write: PUT /api/provider/services/:id/date-ranges — the route validates
// productShape is 'property'/'property_room' server-side before accepting a write. Natural-key
// UNIQUE (service_id, start_date, end_date), NO DB CHECK.
export const serviceDateRanges = pgTable("service_date_ranges", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  nightlyPrice: decimal("nightly_price", { precision: 10, scale: 2 }), // NULL = inherit provider_services.price
  capacity: integer("capacity").default(1),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_date_ranges_unique").on(table.serviceId, table.startDate, table.endDate),
  index("service_date_ranges_service_idx").on(table.serviceId),
]);
export type ServiceDateRange = typeof serviceDateRanges.$inferSelect;

// Blackouts apply to EITHER shape (scheduled-slot services or property date-ranges). S7-Q3
// (ratified): a blackout blocks FUTURE materialization/manual creation only — it NEVER cancels an
// existing slot or booking (auto-cancelling a paid booking is a §15 violation waiting to happen).
// Owner-gated replace-list write: PUT /api/provider/services/:id/blackouts. Natural-key UNIQUE
// (service_id, start_date, end_date), NO DB CHECK.
export const serviceAvailabilityBlackouts = pgTable("service_availability_blackouts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: varchar("reason", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("service_availability_blackouts_unique").on(table.serviceId, table.startDate, table.endDate),
  index("service_availability_blackouts_service_idx").on(table.serviceId),
]);
export type ServiceAvailabilityBlackout = typeof serviceAvailabilityBlackouts.$inferSelect;

// D9 onboarding attestations — docs/DECISIONS.md ruling 62's D9 clause, executed by ruling 67
// (migration 197). Child rows of provider_services on the service_route_points pattern: ON DELETE
// CASCADE, composite UNIQUE (service_id, attestation_key). That UNIQUE is the idempotency
// mechanism, not a nicety — the write path is INSERT … ON CONFLICT DO NOTHING, so re-affirming
// keeps the FIRST affirmation's timestamp and never mints a second row.
//
// `attestationKey` carries NO DB CHECK: the vocabulary lives in shared/service-attestations.ts and
// is app-enforced (the migration-144/195 posture — a CHECK over an app vocabulary is the
// publish-time deploy-push failure CLAUDE.md warns about). `affirmedBy` is the SESSION user,
// stamped server-side (§14 — never from req.body), ON DELETE SET NULL because deleting an account
// must not erase the historical fact that the attestation was made.
//
// Deliberately NO createInsertSchema: the write body is a hand-written zod ALLOWLIST in
// server/routes/service-attestations.routes.ts (§19/#PS18 — a denylist schema over a table whose
// every non-key column is server-stamped would be exactly the mass-assignment shape ruling 46
// named). Declared here per the publish-trap rule.
export const serviceAttestations = pgTable("service_attestations", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  attestationKey: varchar("attestation_key", { length: 64 }).notNull(),
  affirmedAt: timestamp("affirmed_at").notNull().defaultNow(),
  affirmedBy: varchar("affirmed_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("service_attestations_service_key_unique").on(table.serviceId, table.attestationKey),
  index("service_attestations_service_idx").on(table.serviceId),
]);
export type ServiceAttestation = typeof serviceAttestations.$inferSelect;

// Ruling 60 Phase B — provider CONTENT translation (docs/DECISIONS.md ruling 60 / ruling 73;
// QA_PUNCH_LIST I18N-4; migration 201). Child rows of provider_services on the
// service_route_points / service_attestations pattern: ON DELETE CASCADE, composite UNIQUE
// (service_id, locale). ONE row per (service, locale) — the write path is a replace-for-locale
// upsert (INSERT … ON CONFLICT (service_id, locale) DO UPDATE), the dmo_extracted_places /
// route-points replace-list precedent applied per-locale.
//
// Only genuine free-text CONTENT columns are translatable — the exact set ruling 60 names
// ("listing names/descriptions/meeting-point text"): serviceName, shortDescription, description,
// meetingPoint. NO enums/prices/IDs live here (§14 — identity/amount/rate never travel through a
// translation row). Each is nullable so a provider may translate a subset; the traveler read
// falls each untranslated field back to the original.
//
// `status` ('draft' | 'approved') and `source` ('human' | 'ai_draft') carry NO DB CHECK — the
// vocabulary is app-enforced (the migration-144/195 posture; a CHECK over an app vocabulary is
// the publish-time deploy-push failure CLAUDE.md warns about). `source='ai_draft'` labels a
// machine draft BY CONSTRUCTION — §13's honesty rule for CONTENT: a draft is NEVER shown to a
// traveler, and an AI draft is ALWAYS labeled as machine-generated for the reviewing provider.
// `updatedBy` is the SESSION user, stamped server-side (§14 — never from req.body), ON DELETE
// SET NULL so deleting an account keeps the historical row.
//
// Deliberately NO createInsertSchema: the write body is a hand-written zod ALLOWLIST in
// server/routes.ts (§19/#PS18 — a denylist schema over a table whose status/source/updatedBy are
// all server-stamped would be exactly the mass-assignment shape ruling 46 named, and would grow
// the omit-ratchet baseline for nothing). Declared here per the publish-trap rule.
export const serviceTranslations = pgTable("service_translations", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  locale: varchar("locale", { length: 8 }).notNull(),
  serviceName: varchar("service_name", { length: 255 }),
  shortDescription: varchar("short_description", { length: 150 }),
  description: text("description"),
  meetingPoint: text("meeting_point"),
  status: varchar("status", { length: 20 }).notNull().default("draft"),   // 'draft' | 'approved'
  source: varchar("source", { length: 20 }).notNull().default("human"),   // 'human' | 'ai_draft'
  updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("service_translations_service_locale_unique").on(table.serviceId, table.locale),
  index("service_translations_service_idx").on(table.serviceId),
]);
export type ServiceTranslation = typeof serviceTranslations.$inferSelect;

// R4/R5 (docs/DECISIONS.md ruling 58; migration 194): append-only download log for the D3
// deliverable rail. One row per SUCCESSFUL fetch of GET /api/service-bookings/:id/deliverable —
// the download signal D8's proposed "auto-complete after N days undownloaded" needs and does not
// yet have (P2, QA_PUNCH_LIST.md); this table only LOGS, it implements no completion/auto-complete
// behavior (D8 is unruled). `protected` distinguishes a proxied `objstore:` stream (true) from a
// legacy pasted-URL reveal (false) — the same discriminator the endpoint response carries.
// Additive, no CHECK (publish-trap avoidance). Declared here per the publish-trap rule (table +
// index must survive the deploy push).
export const deliverableDownloads = pgTable("deliverable_downloads", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  bookingId: varchar("booking_id").notNull().references(() => serviceBookings.id, { onDelete: "cascade" }),
  serviceId: varchar("service_id").notNull().references(() => providerServices.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  protected: boolean("protected").notNull().default(false),
  downloadedAt: timestamp("downloaded_at").defaultNow().notNull(),
}, (table) => [
  index("deliverable_downloads_booking_idx").on(table.bookingId),
  index("deliverable_downloads_service_idx").on(table.serviceId),
]);
export type DeliverableDownload = typeof deliverableDownloads.$inferSelect;

// Task: DB-backed fallbacks for FX rates and geocode coordinates (migration 217).
// fx_rates: one row per currency, rate expressed as units-per-USD. Refreshed daily by
// server/services/fx-rate-refresh.service.ts (Frankfurter API); seeded by migration 217 so a
// fresh deploy is never rate-less. The /api/exchange-rates fallback path reads these rows —
// the old hardcoded literal is gone; if this table is empty AND the live fetch failed, the
// endpoint returns an honest 503, never silently-stale baked-in numbers.
export const fxRates = pgTable("fx_rates", {
  currencyCode: varchar("currency_code", { length: 8 }).primaryKey(),
  rateToUsd: doublePrecision("rate_to_usd").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type FxRate = typeof fxRates.$inferSelect;

// geocode_fallbacks: admin-curated city-centre coordinates used ONLY when the live Google
// geocode misses. Seeded by migration 217 with the former hardcoded FALLBACK_COORDINATES set;
// admins add/update rows via SQL (no deploy needed). A miss here too returns an honest
// null/404 — never a guessed coordinate (§13 posture: curated data is not fabrication).
export const geocodeFallbacks = pgTable("geocode_fallbacks", {
  slug: varchar("slug", { length: 120 }).primaryKey(), // normalized lowercase city key
  cityName: varchar("city_name", { length: 120 }).notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  formattedAddress: varchar("formatted_address", { length: 255 }).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type GeocodeFallback = typeof geocodeFallbacks.$inferSelect;

// ─── Message safety: blocking and abuse reporting (migration 228) ─────────────
//
// userBlocks: bidirectional block. When a block row exists for (blockerId, blockedId),
// the message write paths (messages.service.ts sendMessage + storage.ts createChat)
// refuse to deliver in either direction — both parties are fenced from messaging each
// other. Unique index on (blocker_id, blocked_id) prevents duplicate rows. ON DELETE
// CASCADE so account deletion removes orphan rows.
//
// messageReports: append-only abuse-report log. One reporter can file more than one
// report on the same target over time (no unique constraint), but the UI only sends one
// at a time. `reportType` is either "message" (a specific userAndExpertChats row, with
// `messageId` populated) or "user" (the sender/profile, messageId null). `reason` is
// admin-facing category (spam, harassment, inappropriate, other); `details` is optional
// freetext. `status` starts pending and is set to reviewed/actioned/dismissed by an
// admin. No DB CHECK on status/reason/reportType — app-enforced vocabulary, same
// migration-144/195 posture. ON DELETE SET NULL on messageId so a deleted message
// doesn't cascade-delete its report record from the moderation queue.
export const userBlocks = pgTable("user_blocks", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  blockerId: varchar("blocker_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: varchar("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  unique("user_blocks_pair_unique").on(table.blockerId, table.blockedId),
  index("user_blocks_blocker_idx").on(table.blockerId),
  index("user_blocks_blocked_idx").on(table.blockedId),
]);
export type UserBlock = typeof userBlocks.$inferSelect;
export type InsertUserBlock = typeof userBlocks.$inferInsert;

export const messageReports = pgTable("message_reports", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  reporterId: varchar("reporter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reportedUserId: varchar("reported_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // nullable: a user-level report has no specific message
  messageId: varchar("message_id").references(() => userAndExpertChats.id, { onDelete: "set null" }),
  reportType: varchar("report_type", { length: 20 }).notNull().default("message"), // "message" | "user"
  reason: varchar("reason", { length: 50 }).notNull(), // "spam" | "harassment" | "inappropriate" | "other"
  details: text("details"),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // "pending" | "reviewed" | "actioned" | "dismissed"
  adminNote: text("admin_note"),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("message_reports_reporter_idx").on(table.reporterId),
  index("message_reports_reported_idx").on(table.reportedUserId),
  index("message_reports_status_idx").on(table.status),
]);
export type MessageReport = typeof messageReports.$inferSelect;
export type InsertMessageReport = typeof messageReports.$inferInsert;

// =============================================================================
// TREND + CROWD ENGINE — Phase 1 (schema + config, no ingestion yet)
// =============================================================================

// trend_entities — resolution layer mapping internal PKs to external source IDs.
// internal_id is a polymorphic reference to the PK of the entity's own table
// (city_neighborhoods.id for entity_type='neighborhood', etc.); no DB FK by design.
// UNIQUE(entity_type, internal_id) is the dedup guard.
export const trendEntities = pgTable("trend_entities", {
  id:               varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  entityType:       varchar("entity_type", { length: 30 }).notNull(), // market|neighborhood|gem|place_type|offering_type
  internalId:       text("internal_id").notNull(),
  wikidataQid:      text("wikidata_qid"),
  googlePlaceId:    text("google_place_id"),
  wikipediaTitle:   text("wikipedia_title"),
  besttimeVenueId:  text("besttime_venue_id"),       // v1.1: crowd anchor mapping per L12
  xHandleOrQuery:   text("x_handle_or_query"),       // X/Twitter resolution key (Phase 2 adapter)
  createdAt:        timestamp("created_at").defaultNow().notNull(),
  updatedAt:        timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  unique("trend_entities_type_internal_unique").on(table.entityType, table.internalId),
  index("trend_entities_entity_type_idx").on(table.entityType),
  index("trend_entities_internal_id_idx").on(table.internalId),
]);
export type TrendEntity = typeof trendEntities.$inferSelect;
export type InsertTrendEntity = typeof trendEntities.$inferInsert;

// trend_signals — append-only event log.
// NEVER UPDATE. NEVER DELETE. Adapters insert; resolver reads.
// resale_class: first_party | licensed_no_resale | open_license — NOT NULL, NO DEFAULT.
// Each adapter must declare its class explicitly from trend_source_config.
// surface_origin: set when signal originates from a trend/crowd surface (excluded from scoring per L8).
export const trendSignals = pgTable("trend_signals", {
  id:             varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  trendEntityId:  text("trend_entity_id").notNull().references(() => trendEntities.id, { onDelete: "cascade" }),
  source:         text("source").notNull(),           // references trend_source_config.source
  metric:         varchar("metric", { length: 60 }).notNull(),
  value:          decimal("value").notNull(),
  observedAt:     timestamp("observed_at").notNull(),
  ingestedAt:     timestamp("ingested_at").defaultNow().notNull(),
  resaleClass:    varchar("resale_class", { length: 30 }).notNull(), // NO DEFAULT — adapter declares explicitly
  surfaceOrigin:  text("surface_origin"),             // non-null → excluded from scoring (L8)
  preLaunch:      boolean("pre_launch").notNull().default(false), // R8: true = before public launch, excluded from calibration fits
  rawRef:         jsonb("raw_ref"),
}, (table) => [
  index("trend_signals_entity_idx").on(table.trendEntityId),
  index("trend_signals_source_idx").on(table.source),
  index("trend_signals_observed_at_idx").on(table.observedAt),
  index("trend_signals_entity_metric_idx").on(table.trendEntityId, table.metric, table.observedAt),
]);
export type TrendSignal = typeof trendSignals.$inferSelect;
export type InsertTrendSignal = typeof trendSignals.$inferInsert;

// trend_source_config — admin-editable, one row per source, no deploy needed.
// monthly_cost_ceiling: ingestion halts and alerts when cumulative cost hits ceiling (L5).
// resale_class NOT NULL, NO DEFAULT — each source row must declare explicitly.
export const trendSourceConfig = pgTable("trend_source_config", {
  source:               text("source").primaryKey(),
  enabled:              boolean("enabled").notNull().default(false),
  decayHalfLifeDays:    decimal("decay_half_life_days", { precision: 6, scale: 2 }),
  weight:               decimal("weight", { precision: 6, scale: 4 }),
  monthlyCostCeiling:   decimal("monthly_cost_ceiling", { precision: 10, scale: 2 }),
  resaleClass:          varchar("resale_class", { length: 30 }).notNull(), // NO DEFAULT — each row explicit
  notes:                text("notes"),
  // Phase 2.1 — health status written by cost-enforcement.ts (ceiling halt)
  // Phase 2 corrective 2 — last-run tracking written by ingestion-runner.ts
  healthStatus:           varchar("health_status", { length: 30 }).notNull().default("healthy"),
  haltedAt:               timestamp("halted_at"),
  haltedReason:           text("halted_reason"),
  // Last-run tracking (Item C, corrective dispatch 2)
  lastRunAt:              timestamp("last_run_at"),
  lastRunStatus:          varchar("last_run_status", { length: 20 }),   // 'success' | 'failure'
  lastRunError:           text("last_run_error"),
  lastRunInsertedRows:    integer("last_run_inserted_rows"),
  consecutiveFailures:    integer("consecutive_failures").notNull().default(0),
  createdAt:              timestamp("created_at").defaultNow().notNull(),
  updatedAt:              timestamp("updated_at").defaultNow().notNull(),
});
export type TrendSourceConfig = typeof trendSourceConfig.$inferSelect;
export type InsertTrendSourceConfig = typeof trendSourceConfig.$inferInsert;

// market_season_calendars — static seed per L3.
// start_month_day / end_month_day = 'MM-DD'; wraps year-end when end < start.
// weather_anomaly_adjust: STUB column — no logic reads it in v1 (L3 deferred).
export const marketSeasonCalendars = pgTable("market_season_calendars", {
  id:                       varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  marketKey:                varchar("market_key", { length: 40 }).notNull(),
  seasonKey:                varchar("season_key", { length: 40 }).notNull(),
  displayName:              varchar("display_name", { length: 100 }).notNull(),
  startMonthDay:            varchar("start_month_day", { length: 5 }).notNull(),  // 'MM-DD'
  endMonthDay:              varchar("end_month_day", { length: 5 }).notNull(),    // 'MM-DD'
  expectedDemandMultiplier: decimal("expected_demand_multiplier", { precision: 5, scale: 3 }).notNull(),
  weatherAnomalyAdjust:     decimal("weather_anomaly_adjust", { precision: 5, scale: 3 }), // STUB — v1 scorer never reads this
}, (table) => [
  unique("market_season_calendars_market_season_unique").on(table.marketKey, table.seasonKey),
  index("market_season_calendars_market_idx").on(table.marketKey),
]);
export type MarketSeasonCalendar = typeof marketSeasonCalendars.$inferSelect;
export type InsertMarketSeasonCalendar = typeof marketSeasonCalendars.$inferInsert;

// crowd_band_config — per-entity-type band cutoffs, admin-editable (v1.1).
// lower_bound_vs_baseline: entity's own-baseline multiple at which this band begins.
// Four bands: low | moderate | high | peak.
// Cutoffs are relative to each entity's own 90-day trailing baseline (L2/L9).
export const crowdBandConfig = pgTable("crowd_band_config", {
  entityType:             varchar("entity_type", { length: 30 }).notNull(),
  band:                   varchar("band", { length: 10 }).notNull(), // low|moderate|high|peak
  lowerBoundVsBaseline:   decimal("lower_bound_vs_baseline", { precision: 6, scale: 3 }).notNull(),
}, (table) => [
  unique("crowd_band_config_type_band_unique").on(table.entityType, table.band),
]);
export type CrowdBandConfig = typeof crowdBandConfig.$inferSelect;
export type InsertCrowdBandConfig = typeof crowdBandConfig.$inferInsert;

// ─── Email Outbox ─────────────────────────────────────────────────────────────
// Durable store for transactional emails. Failed rows are retried by the
// email-outbox scheduler with exponential backoff (max 5 attempts). Dead rows
// are surfaced on the admin dashboard. See migration 240_email_outbox.sql.
export const emailOutbox = pgTable("email_outbox", {
  id:           bigserial("id", { mode: "number" }).primaryKey(),
  emailType:    varchar("email_type", { length: 64 }).notNull().default("generic"),
  toEmail:      text("to_email").notNull(),
  subject:      text("subject").notNull(),
  html:         text("html").notNull(),
  textBody:     text("text_body"),
  fromAddress:  text("from_address"),
  replyTo:      text("reply_to"),
  // pending | processing | sent | failed | dead | cancelled | held
  // `held` is app-only: EMAIL_SENDS_ENABLED refused the send. No DB CHECK, so
  // the vocabulary extends without a migration (240_email_outbox.sql).
  status:       varchar("status", { length: 16 }).notNull().default("pending"),
  attemptCount: integer("attempt_count").notNull().default(0),
  maxAttempts:  integer("max_attempts").notNull().default(5),
  lastError:    text("last_error"),
  resendId:     text("resend_id"),
  retryAfter:   timestamp("retry_after", { withTimezone: true }),
  sentAt:       timestamp("sent_at", { withTimezone: true }),
  // Z-03. Set at enqueue. NULL = no stated window, including every row that
  // existed before migration 411. No default and no backfill (411_email_outbox_expires_at.sql).
  expiresAt:    timestamp("expires_at", { withTimezone: true }),
  metadata:     jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
  createdAt:    timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt:    timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export type EmailOutbox = typeof emailOutbox.$inferSelect;
export type InsertEmailOutbox = typeof emailOutbox.$inferInsert;

// Z-21 (migration 423, held). 421 is PR #1804. 422 is PR #1803. One row per normalized address and reason.
// reason is app-enforced (hard_bounce, complaint). No DEFAULT, no CHECK, no backfill.
// The unique index is the webhook retry guard. Declared here so publish does not drop it.
export const emailSuppressions = pgTable("email_suppressions", {
  id: varchar("id").primaryKey(),
  email: varchar("email").notNull(),
  reason: varchar("reason").notNull(),
  providerEventId: varchar("provider_event_id"),
  providerEmailId: varchar("provider_email_id"),
  recordedAt: timestamp("recorded_at"),
  createdAt: timestamp("created_at"),
}, (table) => ({
  emailReasonUniq: uniqueIndex("uq_email_suppressions_email_reason").on(table.email, table.reason),
}));
export type EmailSuppression = typeof emailSuppressions.$inferSelect;

// trend_scores — materialized resolver output. One row per entity. Rewritten each scoring run.
// crowd_band null = entity is below confidence floor (L9) — must not appear on any surface.
// contributing_sources: jsonb array of source keys that fed this score.
// scoring_run_id: for reproducibility; identical inputs must reproduce identical outputs (Phase 4 gate).
export const trendScores = pgTable("trend_scores", {
  trendEntityId:        text("trend_entity_id").primaryKey().references(() => trendEntities.id, { onDelete: "cascade" }),
  trendScore:           decimal("trend_score", { precision: 6, scale: 3 }),
  trendConfidence:      decimal("trend_confidence", { precision: 5, scale: 4 }),
  crowdBand:            text("crowd_band"),           // low|moderate|high|peak — null = below floor
  crowdConfidence:      decimal("crowd_confidence", { precision: 5, scale: 4 }),
  contributingSources:  jsonb("contributing_sources").notNull().default(sql`'[]'::jsonb`),
  whyText:              text("why_text"),
  crowdWhy:             text("crowd_why"),
  seasonalExpected:     decimal("seasonal_expected", { precision: 6, scale: 3 }),
  computedAt:           timestamp("computed_at").defaultNow().notNull(),
  scoringRunId:         text("scoring_run_id").notNull(),
}, (table) => [
  index("trend_scores_computed_at_idx").on(table.computedAt),
  index("trend_scores_run_idx").on(table.scoringRunId),
]);

// ── Expert-signed blog (Lane C; ledger `2026-09-27-blog-lifecycle`; migration 329; Locked Decision 57) ──
// Value sets live ONCE in shared/blog.ts and are app-enforced (no DB CHECK, no DEFAULT on status —
// publish-trap posture). `content_sha256` is the server-computed hash of title + summary + body +
// sources; a signature is valid only while `signed_content_sha256` equals it, so ANY later edit voids
// it. NULL byline = platform-authored (TravelPulse weekly only). Rows are withdrawn, never deleted.
export const blogPosts = pgTable("blog_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: varchar("slug", { length: 160 }).notNull(),
  contentType: varchar("content_type", { length: 40 }).notNull(),
  authorship: varchar("authorship", { length: 20 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  marketSlug: varchar("market_slug", { length: 40 }),
  occasionSlug: varchar("occasion_slug", { length: 80 }),
  // Migration 335 (ledger `2026-09-30-city-events-vertical-series`): the city event an event-guide
  // post is ABOUT, so the post page can render its "Start this plan" door from the LIVE event row.
  // NULLABLE, no FK, no default, no index: the link is APP-ENFORCED — the post read joins by id and
  // renders no door when the event is gone. Written only by the server-side generators, never by a
  // request body.
  cityEventId: varchar("city_event_id"),
  title: varchar("title", { length: 200 }).notNull(),
  summary: text("summary"),
  body: text("body").notNull(),
  contentSha256: varchar("content_sha256", { length: 64 }).notNull(),
  bylineExpertId: varchar("byline_expert_id").references(() => users.id, { onDelete: "set null" }),
  signedBy: varchar("signed_by").references(() => users.id, { onDelete: "set null" }),
  signedAt: timestamp("signed_at"),
  signedContentSha256: varchar("signed_content_sha256", { length: 64 }),
  consentAt: timestamp("consent_at"),
  publishedBy: varchar("published_by").references(() => users.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at"),
  withdrawnBy: varchar("withdrawn_by").references(() => users.id, { onDelete: "set null" }),
  withdrawnAt: timestamp("withdrawn_at"),
  withdrawReason: varchar("withdraw_reason", { length: 200 }),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("blog_posts_slug_uq").on(table.slug),
  index("blog_posts_status_published_idx").on(table.status, table.publishedAt),
  index("blog_posts_byline_idx").on(table.bylineExpertId),
]);

export const blogPostSources = pgTable("blog_post_sources", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postId: varchar("post_id").notNull().references(() => blogPosts.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  url: text("url").notNull(),
  title: varchar("title", { length: 300 }),
  publisher: varchar("publisher", { length: 200 }),
  quote: text("quote"),
  retrievedAt: timestamp("retrieved_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("blog_post_sources_post_position_uq").on(table.postId, table.position),
]);

export const blogPostReactions = pgTable("blog_post_reactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postId: varchar("post_id").notNull().references(() => blogPosts.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 20 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("blog_post_reactions_post_user_kind_uq").on(table.postId, table.userId, table.kind),
  index("blog_post_reactions_post_idx").on(table.postId),
]);

export type BlogPost = typeof blogPosts.$inferSelect;
export type BlogPostSource = typeof blogPostSources.$inferSelect;

/**
 * TRACK A STEP A3 — PLAN OPTION SETS (migration 332; ledger `2026-09-29-a3-option-sets`; product map
 * §E2 approved R124, §M1/§M7–M9 ratified). Declared index for index (the deploy-push durability
 * rule). ONE writer: `server/services/plan-option-sets.service.ts`. An option is a CANDIDATE, never
 * plan content — only the chosen option becomes an `itinerary_items` row (LD 39), so every existing
 * reader of `itinerary_items` is untouched by construction. Value sets are app-enforced
 * (`shared/plan-options.ts`); no CHECK anywhere (publish-trap posture).
 */
export const planOptionSets = pgTable("plan_option_sets", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  itineraryItemId: varchar("itinerary_item_id").references(() => itineraryItems.id, { onDelete: "set null" }),
  userExperienceId: varchar("user_experience_id").references(() => userExperiences.id, { onDelete: "set null" }),
  // NULL = not placed. Never defaulted to 1 (audit G17).
  dayNumber: integer("day_number"),
  categoryKey: varchar("category_key", { length: 64 }),
  label: varchar("label", { length: 120 }),
  status: varchar("status", { length: 20 }).notNull(),
  // Part 4 §3.2's owed marker: primary | secondary | NULL (not an anchor). One primary per
  // (trip, stop) is enforced in the service's transaction, never by an index.
  anchorRole: varchar("anchor_role", { length: 20 }),
  stopPosition: integer("stop_position"),
  chosenOptionId: varchar("chosen_option_id"),
  chosenAt: timestamp("chosen_at"),
  chosenBy: varchar("chosen_by"),
  // Part 4 §3.5's owed field: choose | version_whole | version_stop.
  chosenVia: varchar("chosen_via", { length: 20 }),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  tripIdx: index("idx_plan_option_sets_trip").on(table.tripId),
  openItemUniq: uniqueIndex("plan_option_sets_open_item_uniq").on(table.itineraryItemId).where(sql`status = 'open'`),
}));

export const planOptions = pgTable("plan_options", {
  id: varchar("id").primaryKey(),
  setId: varchar("set_id").notNull().references(() => planOptionSets.id, { onDelete: "cascade" }),
  // Server-derived, 1..3 (cap app-enforced).
  position: integer("position").notNull(),
  // incumbent | listing | affiliate | saved_place | custom | engine
  sourceKind: varchar("source_kind", { length: 20 }).notNull(),
  providerServiceId: varchar("provider_service_id").references(() => providerServices.id, { onDelete: "set null" }),
  affiliateProductId: varchar("affiliate_product_id").references(() => affiliateProducts.id, { onDelete: "set null" }),
  hotelCacheId: varchar("hotel_cache_id").references(() => hotelCache.id, { onDelete: "set null" }),
  // Server-copied from the source row; typed only for `custom`.
  title: varchar("title", { length: 255 }).notNull(),
  locationName: varchar("location_name", { length: 255 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  // exact | neighborhood_centroid | NULL (unlocated — never guessed onto a map).
  locationPrecision: varchar("location_precision", { length: 30 }),
  // Display only, server-derived at add (§14). Never charged. NULL = not stated, never "$0".
  priceSnapshot: decimal("price_snapshot", { precision: 10, scale: 2 }),
  addedByUserId: varchar("added_by_user_id"),
  addedByRole: varchar("added_by_role", { length: 20 }),
  expertRecommendation: text("expert_recommendation"),
  expertRecommendedBy: varchar("expert_recommended_by"),
  sourceImpressionId: varchar("source_impression_id"),
  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  setPositionUniq: uniqueIndex("plan_options_set_position_uniq").on(table.setId, table.position),
}));

export type PlanOptionSet = typeof planOptionSets.$inferSelect;
export type PlanOption = typeof planOptions.$inferSelect;

// ── Content facts (migration 333; ledger `2026-09-29-a5-draft-open-set`; content sourcing brief) ──
// Two tables born empty. Value sets (needs, fact types, origins, license classes, adapters) are
// APP-enforced and stated ONCE in `shared/content-facts.ts`; NO CHECK. No seed: a source is added by
// an admin through a surface, never by a deploy.
export const contentSources = pgTable("content_sources", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  homepage: text("homepage"),
  // NULL = global.
  market: varchar("market", { length: 64 }),
  adapter: varchar("adapter", { length: 30 }).notNull(),
  covers: text("covers").array().notNull(),
  // Mandatory: coverage gaps are data (brief §5).
  doesNotCover: text("does_not_cover").array().notNull(),
  licenseClass: varchar("license_class", { length: 20 }).notNull(),
  termsUrl: text("terms_url"),
  termsCheckedAt: timestamp("terms_checked_at"),
  termsCheckedBy: varchar("terms_checked_by").references(() => users.id, { onDelete: "set null" }),
  robotsOk: boolean("robots_ok"),
  refreshIntervalDays: integer("refresh_interval_days"),
  costCeilingCentsPerDay: integer("cost_ceiling_cents_per_day"),
  // No default: the writer states it; never active without a terms check (`canActivateSource`).
  active: boolean("active").notNull(),
  addedBy: varchar("added_by").references(() => users.id, { onDelete: "set null" }),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Migration 341 (ruling R-p, ledger 2026-10-03-official-facts-public-ok). TRUE = an OFFICIAL
  // source's hours/closure/ticketing/transit/event facts may appear on public pages with
  // attribution. NULL = never answered, FALSE = answered no; both keep its facts plan-only. ONE
  // writer (setContentSourcePublicOk), never a general edit. No DEFAULT/CHECK/index/FK.
  publicOk: boolean("public_ok"),
  publicOkCheckedAt: timestamp("public_ok_checked_at"),
  publicOkCheckedBy: varchar("public_ok_checked_by"),
  // Migration 395 (CS-1 item 1, ledger 2026-10-18-cs1-source-signoff). The sign-off and what the site's terms allow.
  // Value sets in shared/source-signoff.ts (no CHECK); NULL signoff_status reads as pending. ONE writer:
  // server/services/content-sources.service.ts. No DEFAULT/CHECK/index/FK.
  signoffStatus: varchar("signoff_status", { length: 16 }),
  signoffBy: varchar("signoff_by"),
  signoffAt: timestamp("signoff_at"),
  termsClass: varchar("terms_class", { length: 24 }),
  automatedAccessAllowed: boolean("automated_access_allowed"),
  creditText: text("credit_text"),
}, (table) => ({
  marketIdx: index("idx_content_sources_market").on(table.market),
}));

// Migration 395 (CS-1 item 1): per-place no_photos. Born empty; rows entered by the approver in admin, never deleted.
// Two keys: the Google place id, or the normalised place name + city (server/services/place-photo-blocks.service.ts).
export const placePhotoBlocks = pgTable("place_photo_blocks", {
  id: varchar("id").primaryKey(),
  placeId: varchar("place_id", { length: 255 }),
  placeNameNormalised: varchar("place_name_normalised", { length: 300 }),
  city: varchar("city", { length: 150 }),
  reason: text("reason").notNull(),
  setBy: varchar("set_by").notNull(),
  setAt: timestamp("set_at").notNull(),
}, (table) => ({
  placeIdx: index("idx_place_photo_blocks_place_id").on(table.placeId),
}));
export type PlacePhotoBlock = typeof placePhotoBlocks.$inferSelect;

// Insert-only; a superseded fact points at its successor. `isPublishable` (shared/content-facts.ts)
// is the ONE predicate for whether a row may reach a public surface.
export const placeFacts = pgTable("place_facts", {
  id: varchar("id").primaryKey(),
  placeRefKind: varchar("place_ref_kind", { length: 20 }).notNull(),
  placeRef: varchar("place_ref", { length: 300 }).notNull(),
  placeLat: decimal("place_lat", { precision: 10, scale: 7 }),
  placeLng: decimal("place_lng", { precision: 10, scale: 7 }),
  market: varchar("market", { length: 64 }),
  need: varchar("need", { length: 40 }).notNull(),
  factType: varchar("fact_type", { length: 30 }).notNull(),
  value: jsonb("value").notNull(),
  origin: varchar("origin", { length: 30 }).notNull(),
  // NULL for platform origins, and for the Places spine until the A6 registry holds it.
  sourceId: varchar("source_id", { length: 64 }).references(() => contentSources.id, { onDelete: "set null" }),
  sourceUrl: text("source_url"),
  license: varchar("license", { length: 20 }),
  fetchedAt: timestamp("fetched_at").notNull(),
  // TTL by fact type (config); a Places fact never past 30 days.
  expiresAt: timestamp("expires_at"),
  verifiedBy: varchar("verified_by").references(() => users.id, { onDelete: "set null" }),
  verifiedAt: timestamp("verified_at"),
  costCents: decimal("cost_cents", { precision: 10, scale: 3 }),
  planId: varchar("plan_id").references(() => trips.id, { onDelete: "set null" }),
  itineraryItemId: varchar("itinerary_item_id").references(() => itineraryItems.id, { onDelete: "set null" }),
  supersededBy: varchar("superseded_by"),
  // FD-2 (migration 361; ledger `2026-10-09-fd2-content-tier-tags`): content-tier tags. Nullable, no
  // DEFAULT/CHECK/index; value sets in shared/content-tiers.ts. NULL source_class = UNTAGGED (never reaches a draft).
  // Server-stamped only — omitted from the insert schema (§19).
  sourceClass: varchar("source_class", { length: 16 }),
  reuseClass: varchar("reuse_class", { length: 24 }),
  authorLabel: varchar("author_label", { length: 120 }),
  officialSourceFactId: varchar("official_source_fact_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  refIdx: index("idx_place_facts_ref").on(table.placeRefKind, table.placeRef),
  planIdx: index("idx_place_facts_plan").on(table.planId),
  itemIdx: index("idx_place_facts_item").on(table.itineraryItemId),
}));

export type ContentSource = typeof contentSources.$inferSelect;
export type PlaceFact = typeof placeFacts.$inferSelect;

// Migration 378 (BOT-1 Phase 1; ledger `2026-10-15-bot1-phase1`): the bot channel. Value sets in
// shared/bot-proposals.ts; NO CHECK and NO DEFAULT on status. A bot is not a users row; only its token's SHA-256 is
// stored. Pending proposals live here and nowhere else — approval writes the fact through `recordFacts`.
export const botAccounts = pgTable("bot_accounts", {
  id: varchar("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  scopes: text("scopes").array().notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at"),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  tokenHashUniq: uniqueIndex("uq_bot_accounts_token_hash").on(table.tokenHash),
}));
export type BotAccount = typeof botAccounts.$inferSelect;

export const botProposals = pgTable("bot_proposals", {
  id: varchar("id").primaryKey(),
  botId: varchar("bot_id").notNull().references(() => botAccounts.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 40 }).notNull(),
  placeRefKind: varchar("place_ref_kind", { length: 20 }).notNull(),
  placeRef: varchar("place_ref", { length: 300 }).notNull(),
  market: varchar("market", { length: 64 }),
  value: jsonb("value").notNull(),
  sourceId: varchar("source_id", { length: 64 }).references(() => contentSources.id, { onDelete: "set null" }),
  sourceUrl: text("source_url").notNull(),
  quote: text("quote").notNull(),
  checkedAt: timestamp("checked_at").notNull(),
  dedupeHash: varchar("dedupe_hash", { length: 64 }).notNull(),
  status: varchar("status", { length: 16 }).notNull(),
  reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at"),
  rejectReason: text("reject_reason"),
  // Migration 380: the fact this proposal's approval wrote; a deleted fact clears it, never the proposal.
  factId: varchar("fact_id").references(() => placeFacts.id, { onDelete: "set null" }),
  // Migration 444 (slice 0): the moderator a draft is assigned to; written by owner / platform_admin / an in-scope
  // regional manager, audited. A deleted user clears it.
  assignedTo: varchar("assigned_to").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  dedupeUniq: uniqueIndex("uq_bot_proposals_dedupe").on(table.dedupeHash),
  statusIdx: index("idx_bot_proposals_status").on(table.status),
  botIdx: index("idx_bot_proposals_bot").on(table.botId),
}));
export type BotProposal = typeof botProposals.$inferSelect;

// Migration 444 (slice 0, Addendum A v2; Phase 0 F1): one row per bot key call — reads, proposals and flags alike.
// A sibling of access_audit_logs because that table's actor_id must be a users row and a bot is not one. Written by
// ONE recordBotAudit, never failing the bot's request; pruned after platform_settings.bot_audit_retention_days.
export const botAuditLogs = pgTable("bot_audit_logs", {
  id: varchar("id").primaryKey(),
  botId: varchar("bot_id").notNull().references(() => botAccounts.id, { onDelete: "cascade" }),
  action: varchar("action", { length: 30 }).notNull(),
  resourceType: varchar("resource_type", { length: 50 }),
  resourceId: varchar("resource_id", { length: 300 }),
  method: varchar("method", { length: 10 }).notNull(),
  path: text("path").notNull(),
  scope: varchar("scope", { length: 40 }),
  statusCode: integer("status_code"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  botCreatedIdx: index("idx_bot_audit_logs_bot_created").on(table.botId, table.createdAt),
  createdIdx: index("idx_bot_audit_logs_created").on(table.createdAt),
}));
export type BotAuditLog = typeof botAuditLogs.$inferSelect;

// Migration 444 (slice 0, Addendum A v2): the markets a regional manager or moderator may act in. Writer: owner
// only, audited. An empty scope acts on nothing. The partial UNIQUE keeps one live grant per user and market.
export const staffMarketAssignments = pgTable("staff_market_assignments", {
  id: varchar("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  marketSlug: varchar("market_slug", { length: 64 }).notNull(),
  grantedBy: varchar("granted_by").references(() => users.id, { onDelete: "set null" }),
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
  revokedBy: varchar("revoked_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => ({
  activeUniq: uniqueIndex("uq_staff_market_assignments_active").on(table.userId, table.marketSlug).where(sql`revoked_at IS NULL`),
  userIdx: index("idx_staff_market_assignments_user").on(table.userId),
}));
export type StaffMarketAssignment = typeof staffMarketAssignments.$inferSelect;

// Migration 345 (ledger 2026-10-04-feedback-phase-a): feedback captured at the moments it means
// something, as registry codes (shared/feedback.ts) plus one free-text field. One row per plan per
// moment per user (app-enforced, see feedback.service). created_at is set by the app. No DEFAULT,
// CHECK, index or FK. Never read by a public surface.
export const feedbackEvents = pgTable("feedback_events", {
  id: varchar("id").primaryKey(),
  planId: varchar("plan_id"),
  userId: varchar("user_id"),
  surface: text("surface"),
  moment: text("moment"),
  code: text("code"),
  text: text("text"),
  groupKey: text("group_key"),
  city: text("city"),
  buildSha: text("build_sha"),
  createdAt: timestamp("created_at"),
});
export type FeedbackEvent = typeof feedbackEvents.$inferSelect;
// Migration 346 (step 6, R-aq): a photo is a fact — origin, licence and attribution with the image
// reference. Only `ours` and `wikimedia` are stored; a Google Place Photo is live-only, never a row.
// created_at set by the app (no DEFAULT). No CHECK, no index, no FK. One reader/writer:
// server/services/place-photos.service.ts.
export const placePhotos = pgTable("place_photos", {
  id: varchar("id").primaryKey(),
  placeId: varchar("place_id").notNull(),
  source: text("source").notNull(),
  urlOrAsset: text("url_or_asset"),
  licence: text("licence"),
  attribution: text("attribution"),
  checkedAt: timestamp("checked_at"),
  createdAt: timestamp("created_at"),
  /**
   * V31 (Leon, Nov 27 2026): the photo's place in its item's gallery - 0 is the cover, NULL is "unordered" and sorts
   * last. Read `ORDER BY position NULLS LAST, created_at DESC`, at most 8 per item. Migration 348; no item-type column.
   */
  position: integer("position"),
  /**
   * Migration 481 (card photos, owner-approved Dec 10 2026): the credit's LINKS and the approval pair, so a gem photo
   * draws the same credit line with the same links as an event photo. `attribution` stays the author display. All
   * NULLABLE, no DEFAULT, no CHECK (publish-trap posture); no backfill.
   */
  authorUrl: text("author_url"),
  sourceUrl: text("source_url"),
  licenceUrl: text("licence_url"),
  downloadLocation: text("download_location"),
  width: integer("width"),
  height: integer("height"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});
export type PlacePhoto = typeof placePhotos.$inferSelect;

// ─── Migration 481 (card photos, gallery and storage; owner-approved Dec 10 2026 for local use) ────────────────
// The storage half of the photo flow in deepseek-rebuild-pack/design-pack-2026-12-09 (board 4, ruling (i)): ONE review
// queue for every kind, a photo list for city events and for experts, and the item-level "no licensed photo" verdict.
// Every table here is BORN EMPTY — the migration writes no rows and there is no backfill. The value sets (item kinds,
// sources, matches, flags, statuses) are checked in the database because these tables are new and empty; the columns
// added to EXISTING tables carry no CHECK (publish-trap posture).

/** The five kinds that may receive a researched photo (board 4 (d)); never a service, an expert or a partner stay. */
export const PHOTO_PROPOSAL_ITEM_KINDS = ["city_event", "partner_event_venue", "gem", "area_cover", "ready_made"] as const;
/** What a photo may show (board 4 (e)). */
export const PHOTO_PROPOSAL_MATCHES = ["place", "venue", "same_event_earlier_year"] as const;
/** The reviewer's flags (board 4 (f)); a flag never blocks. */
export const PHOTO_PROPOSAL_FLAGS = ["people_in_frame", "possible_artwork_or_logo", "used_on_another_item"] as const;

export const photoProposals = pgTable("photo_proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemKind: text("item_kind").notNull(),
  itemId: text("item_id").notNull(),
  /** Display snapshot taken when the proposal is written, so the gate can name the item without a join per kind. */
  itemLabel: text("item_label").notNull(),
  /** 0 is the cover, 1 and 2 the allowed extras: at most THREE per item (board 4 (g)). */
  position: integer("position").notNull(),
  imageUrl: text("image_url").notNull(),
  width: integer("width"),
  height: integer("height"),
  source: text("source").notNull(),
  sourceUrl: text("source_url").notNull(),
  author: text("author").notNull(),
  authorUrl: text("author_url"),
  licence: text("licence").notNull(),
  licenceUrl: text("licence_url"),
  /** Unsplash only; their API asks for the download trigger when a photo is put to use. */
  downloadLocation: text("download_location"),
  /** The one-line subject note the reviewer reads (S12). */
  shows: text("shows").notNull(),
  match: text("match").notNull(),
  flags: text("flags").array().notNull().default(sql`'{}'::text[]`),
  status: text("status").notNull().default("proposed"),
  rejectReason: text("reject_reason"),
  proposedByRunId: uuid("proposed_by_run_id").references(() => marketBuilds.id, { onDelete: "set null" }),
  proposedStage: text("proposed_stage"),
  proposedAt: timestamp("proposed_at", { withTimezone: true }).notNull().defaultNow(),
  /** The admin who approved it. Never written by the agent (§13). */
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** Set when the publish step copied the row into the item's own table, so a re-run cannot double-copy. */
  publishedAt: timestamp("published_at", { withTimezone: true }),
}, (table) => [
  check("photo_proposals_item_kind_check", sql`${table.itemKind} IN ('city_event', 'partner_event_venue', 'gem', 'area_cover', 'ready_made')`),
  check("photo_proposals_position_check", sql`${table.position} BETWEEN 0 AND 2`),
  check("photo_proposals_width_check", sql`${table.width} IS NULL OR ${table.width} > 0`),
  check("photo_proposals_height_check", sql`${table.height} IS NULL OR ${table.height} > 0`),
  check("photo_proposals_source_check", sql`${table.source} IN ('wikimedia', 'unsplash')`),
  check("photo_proposals_match_check", sql`${table.match} IN ('place', 'venue', 'same_event_earlier_year')`),
  check("photo_proposals_flags_check", sql`${table.flags} <@ ARRAY['people_in_frame', 'possible_artwork_or_logo', 'used_on_another_item']::text[]`),
  check("photo_proposals_status_check", sql`${table.status} IN ('proposed', 'approved', 'rejected')`),
  check("photo_proposals_partner_event_venue_only", sql`${table.itemKind} <> 'partner_event_venue' OR ${table.match} = 'venue'`),
  check("photo_proposals_unsplash_download_location", sql`${table.source} <> 'unsplash' OR ${table.downloadLocation} IS NOT NULL`),
  check("photo_proposals_approved_names_approver", sql`${table.status} <> 'approved' OR (${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`),
  check("photo_proposals_rejected_names_reason", sql`${table.status} <> 'rejected' OR ${table.rejectReason} IS NOT NULL`),
  check("photo_proposals_proposed_is_unapproved", sql`${table.status} <> 'proposed' OR (${table.approvedBy} IS NULL AND ${table.approvedAt} IS NULL)`),
  index("photo_proposals_pending_idx").on(table.status).where(sql`${table.status} = 'proposed'`),
  index("photo_proposals_item_idx").on(table.itemKind, table.itemId, table.position),
  // AT MOST THREE LIVE PHOTOS PER ITEM: a rejected row keeps its position and frees the slot.
  uniqueIndex("photo_proposals_item_slot_uniq").on(table.itemKind, table.itemId, table.position).where(sql`${table.status} IN ('proposed', 'approved')`),
  // THE SAME FILE MAY NOT BE ON, OR PROPOSED FOR, TWO ITEMS.
  uniqueIndex("photo_proposals_file_uniq").on(table.source, table.sourceUrl).where(sql`${table.status} <> 'rejected'`),
  index("photo_proposals_run_idx").on(table.proposedByRunId),
]);
export type PhotoProposal = typeof photoProposals.$inferSelect;

/** A city event's extra photos, shaped like `place_photos`. The event's own image stays the cover. */
export const cityEventPhotos = pgTable("city_event_photos", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: varchar("event_id").notNull().references(() => cityEvents.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  imageUrl: text("image_url").notNull(),
  source: text("source").notNull(),
  sourceUrl: text("source_url"),
  author: text("author"),
  authorUrl: text("author_url"),
  licence: text("licence"),
  licenceUrl: text("licence_url"),
  downloadLocation: text("download_location"),
  width: integer("width"),
  height: integer("height"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("city_event_photos_position_check", sql`${table.position} BETWEEN 0 AND 7`),
  check("city_event_photos_source_check", sql`${table.source} IN ('ours', 'wikimedia', 'unsplash')`),
  check("city_event_photos_width_check", sql`${table.width} IS NULL OR ${table.width} > 0`),
  check("city_event_photos_height_check", sql`${table.height} IS NULL OR ${table.height} > 0`),
  unique("city_event_photos_event_position_uniq").on(table.eventId, table.position),
]);
export type CityEventPhoto = typeof cityEventPhotos.$inferSelect;

/** An expert's own photos. NO credit columns: they are the expert's uploads, not a sourced photo (board 4 (d)). */
export const expertPhotos = pgTable("expert_photos", {
  id: uuid("id").primaryKey().defaultRandom(),
  expertUserId: varchar("expert_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  /** The object key inside the ONE private bucket (`expert/<userId>/<32hex>.<ext>`), never a full URL. */
  imageKey: text("image_key").notNull(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  moderatedAt: timestamp("moderated_at", { withTimezone: true }),
}, (table) => [
  check("expert_photos_position_check", sql`${table.position} BETWEEN 0 AND 7`),
  unique("expert_photos_expert_position_uniq").on(table.expertUserId, table.position),
]);
export type ExpertPhoto = typeof expertPhotos.$inferSelect;

/**
 * The two verdicts that are NOT a photo row: "searched, nothing licensed found" (S25/S9) and "not searched" (a run
 * that ran short of budget). The gate needs them apart, and neither is a proposal.
 */
export const photoSourceOutcomes = pgTable("photo_source_outcomes", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemKind: text("item_kind").notNull(),
  itemId: text("item_id").notNull(),
  runId: uuid("run_id").references(() => marketBuilds.id, { onDelete: "cascade" }),
  outcome: text("outcome").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("photo_source_outcomes_item_kind_check", sql`${table.itemKind} IN ('city_event', 'partner_event_venue', 'gem', 'area_cover', 'ready_made')`),
  check("photo_source_outcomes_outcome_check", sql`${table.outcome} IN ('no_licensed_photo_found', 'not_searched')`),
  unique("photo_source_outcomes_run_item_uniq").on(table.runId, table.itemKind, table.itemId),
  index("photo_source_outcomes_item_idx").on(table.itemKind, table.itemId),
  index("photo_source_outcomes_run_idx").on(table.runId, table.outcome),
]);
export type PhotoSourceOutcome = typeof photoSourceOutcomes.$inferSelect;

// Migration 344 (step 5, R-ac): one row per FREE day re-time on the versions board. created_at is set
// by the app (no DEFAULT). No CHECK, no index, no FK. Read and written only by version-board.service.
export const planDayRetimes = pgTable("plan_day_retimes", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id").notNull(),
  runId: varchar("run_id"),
  variantId: varchar("variant_id"),
  day: integer("day").notNull(),
  userId: varchar("user_id").notNull(),
  createdAt: timestamp("created_at").notNull(),
});
export type PlanDayRetime = typeof planDayRetimes.$inferSelect;

// D3 (migration 412, HELD; ledger `2026-10-25-d3-restore-day`): one row per day an apply-days
// call replaces, written in that same transaction. A dry run writes nothing. Retention: expires_at
// is applied_at plus 14 days; only the newest snapshot per day is live (a newer apply sets
// superseded_at on the older); expired rows are purged lazily at the next apply on that trip.
// No new job. No CHECK. The index is DESC NULLS FIRST — PostgreSQL's default for DESC, and what
// migration 412 creates — so a publish push does not drop and recreate it. Declared here so the
// publish push keeps the table and the index (deploy-push durability). 411 is PR #1696
// (email_outbox expires_at); this table is 412.
export const planDayRestoreSnapshots = pgTable("plan_day_restore_snapshots", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  applyId: varchar("apply_id").notNull(),
  dayNumber: integer("day_number").notNull(),
  runId: varchar("run_id"),
  variantId: varchar("variant_id"),
  appliedBy: varchar("applied_by").notNull(),
  appliedAt: timestamp("applied_at").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  beforeItems: jsonb("before_items").notNull(),
  beforeComments: jsonb("before_comments").notNull().default(sql`'[]'::jsonb`),
  insertedItemIds: jsonb("inserted_item_ids").notNull().default(sql`'[]'::jsonb`),
  afterSignature: text("after_signature").notNull(),
  restoredAt: timestamp("restored_at"),
  restoredBy: varchar("restored_by"),
  supersededAt: timestamp("superseded_at"),
}, (table) => ({
  tripDayIdx: index("plan_day_restore_snapshots_trip_day_idx").on(table.tripId, table.dayNumber, table.appliedAt.desc().nullsFirst()),
}));
export type PlanDayRestoreSnapshot = typeof planDayRestoreSnapshots.$inferSelect;

// FD-1 (migration 363; ledger `2026-10-09-fd1-free-draft-cap`): one row per counted FREE draft. Born empty;
// NO FK to trips (deleting a plan never refunds a draft). `rail` / `status` are app-enforced in
// shared/free-draft-cap.ts (no CHECK). ONE writer: server/services/free-draft-cap.service.ts. No insert
// schema exists — nothing client-facing writes this table (§19). Indexes declared here (deploy-push rule).
export const freeDraftRuns = pgTable("free_draft_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  guestKey: varchar("guest_key"),
  tripId: varchar("trip_id"),
  rail: varchar("rail", { length: 32 }),
  status: varchar("status", { length: 16 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userCreatedIdx: index("idx_free_draft_runs_user_created").on(table.userId, table.createdAt),
  guestCreatedIdx: index("idx_free_draft_runs_guest_created").on(table.guestKey, table.createdAt),
  tripUniq: uniqueIndex("uq_free_draft_runs_trip").on(table.tripId).where(sql`status <> 'released'`),
}));
export type FreeDraftRun = typeof freeDraftRuns.$inferSelect;

// PF-1 (migration 373; ledger `2026-10-11-pf1-lookup-outcomes`): one row per (plan item, Places lookup run) — what
// the lookup did with the item. Ids only, no title or query text. NO FK (the evidence outlives the plan), NO
// CHECK/DEFAULT on outcome (value set ONCE in shared/place-lookup-outcomes.ts). ONE writer:
// server/services/content-facts/lookup-outcomes.service.ts. Retention: config window, pruned by facts-recheck.
export const placeLookupOutcomes = pgTable("place_lookup_outcomes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  runId: varchar("run_id").notNull(),
  runStartedAt: timestamp("run_started_at").notNull(),
  tripId: varchar("trip_id").notNull(),
  itineraryItemId: varchar("itinerary_item_id").notNull(),
  runTrigger: varchar("run_trigger", { length: 32 }),
  dayNumber: integer("day_number"),
  outcome: varchar("outcome", { length: 16 }).notNull(),
  reason: varchar("reason", { length: 64 }),
  placeId: varchar("place_id", { length: 255 }),
  cache: varchar("cache", { length: 8 }),
  costCents: integer("cost_cents"),
  latencyMs: integer("latency_ms"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  tripRunIdx: index("idx_place_lookup_outcomes_trip_run").on(table.tripId, table.runStartedAt),
  createdIdx: index("idx_place_lookup_outcomes_created").on(table.createdAt),
}));
export type PlaceLookupOutcomeRecord = typeof placeLookupOutcomes.$inferSelect;

// S1-d-3a (migration 371; ledger `2026-10-10-s1-d3a-liteapi-booking`): one row per LiteAPI prebook. Nuitée is
// merchant of record (the Payment SDK takes the card), so no PaymentIntent and no platform_revenue row hang
// off this. NO FK (a paid booking outlives the plan it came from), NO DEFAULT/CHECK on status (value set ONCE
// in shared/liteapi-booking.ts). ONE writer: server/services/liteapi-booking.service.ts.
export const liteapiBookings = pgTable("liteapi_bookings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tripId: varchar("trip_id").notNull(),
  itineraryItemId: varchar("itinerary_item_id").notNull(),
  userId: varchar("user_id").notNull(),
  hotelCacheId: varchar("hotel_cache_id"),
  providerHotelId: varchar("provider_hotel_id", { length: 64 }).notNull(),
  env: varchar("env", { length: 16 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  offerId: text("offer_id").notNull(),
  prebookId: varchar("prebook_id", { length: 128 }).notNull(),
  transactionId: varchar("transaction_id", { length: 128 }).notNull(),
  liteapiBookingId: varchar("liteapi_booking_id", { length: 128 }),
  hotelConfirmationCode: varchar("hotel_confirmation_code", { length: 128 }),
  checkin: date("checkin").notNull(),
  checkout: date("checkout").notNull(),
  adults: integer("adults").notNull(),
  amountCents: integer("amount_cents").notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  commissionCents: integer("commission_cents"),
  processingFeeCents: integer("processing_fee_cents"),
  cancellationPolicy: jsonb("cancellation_policy"),
  // Migration 379 (ledger `2026-10-15-liteapi-cancel-with-charges`): `cancellation_fee`, `refund_amount` and
  // `currency` exactly as a cancel's 200 returned them. NULL = not cancelled through LiteAPI. Written only by
  // `cancelStay`. Traveler refund maths is a pending founder call; nothing reads these for money yet.
  cancelAmounts: jsonb("cancel_amounts"),
  failureReason: text("failure_reason"),
  claimedAt: timestamp("claimed_at"),
  bookedAt: timestamp("booked_at"),
  cancellingAt: timestamp("cancelling_at"),
  cancelledAt: timestamp("cancelled_at"),
  lastSyncedAt: timestamp("last_synced_at"),
  lastSyncStatus: varchar("last_sync_status", { length: 32 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  prebookUniq: uniqueIndex("uq_liteapi_bookings_prebook").on(table.prebookId),
  // Migration 377: one HOLDING booking per item — the live set plus `needs_review` (LITEAPI_ITEM_HOLDING_STATUSES).
  holdingItemUniq: uniqueIndex("uq_liteapi_bookings_holding_item").on(table.itineraryItemId).where(sql`status IN ('booking', 'confirmed', 'cancelling', 'needs_review')`),
  statusIdx: index("idx_liteapi_bookings_status").on(table.status),
}));
export type LiteapiBooking = typeof liteapiBookings.$inferSelect;

// TC-3b (ledger `2026-10-11-tc3b-ride-recommender`; migration 370, HELD): the ride recommender's acceptance
// log — `offered` / `accepted` / `skipped` once per trip × corridor × ride service (the UNIQUE index is the
// dedupe). Born empty. NO FK (the log outlives the plan, item or listing), NO DEFAULT/CHECK on `event` (value
// set ONCE in shared/transport-option-events.ts). ONE writer: server/services/transport-option-events.service.ts.
export const transportOptionEvents = pgTable("transport_option_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tripId: varchar("trip_id").notNull(),
  corridorKey: varchar("corridor_key", { length: 160 }).notNull(),
  serviceId: varchar("service_id").notNull(),
  event: varchar("event", { length: 16 }).notNull(),
  dayNumber: integer("day_number"),
  legId: varchar("leg_id"),
  occasion: varchar("occasion", { length: 50 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  onceUniq: uniqueIndex("uq_transport_option_events_once").on(table.tripId, table.corridorKey, table.serviceId, table.event),
  serviceIdx: index("idx_transport_option_events_service").on(table.serviceId, table.event),
}));
export type TransportOptionEvent = typeof transportOptionEvents.$inferSelect;

// LW-1a (migration 381, HELD; ledger `2026-10-15-lw1a-launch-waitlist`): the launch-market waitlist. One row per
// (email, market) — the UNIQUE index makes a repeat sign-up an update, never a duplicate. Born empty. NO DEFAULT,
// CHECK or FK; every column but the key nullable — the ONE writer (server/services/launch-waitlist.service.ts)
// supplies id and timestamps. `consent_at` is an opt-in, not a gate: NULL = never ticked, and nothing is ever
// emailed to a NULL. `referrer_user_id` / `short_link_code` come only from a server-resolved short_links row.
// `role`/`trip_type`/`service_type`/`source` value sets are app-enforced once in shared/launch-waitlist.ts; the
// traveler and provider halves are NULL on the other role's rows. No insert schema — no request body reaches it (§19).
// LW-1f (migration 384, ledger `2026-10-16-lw1f-kyoto-ticker`): the launch-market ticker's lines, edited in
// /admin/ticker. No DEFAULT, CHECK, FK or index; every column but the key nullable. Rules are app-enforced once in
// shared/ticker.ts; the ONE writer is server/services/ticker.service.ts.
export const tickerItems = pgTable("ticker_items", {
  id: varchar("id").primaryKey(),
  text: text("text"),
  href: text("href"),
  marketSlug: varchar("market_slug", { length: 64 }),
  sortOrder: integer("sort_order"),
  active: boolean("active"),
  startsAt: timestamp("starts_at"),
  endsAt: timestamp("ends_at"),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at"),
});

// §8 phone delivery (migration 388, ledger `2026-10-17-phone-delivery-calendar`): a trip owner's calendar links. Only
// the token's SHA-256 is stored; a reset revokes the live row and inserts a new one. No DEFAULT, CHECK or FK; the ONE
// writer is server/services/phone-delivery.service.ts. The UNIQUE hash index is declared here so the deploy keeps it.
export const calendarFeeds = pgTable("calendar_feeds", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id"),
  userId: varchar("user_id"),
  tokenSha256: varchar("token_sha256", { length: 64 }),
  createdAt: timestamp("created_at"),
  revokedAt: timestamp("revoked_at"),
  lastFetchedAt: timestamp("last_fetched_at"),
}, (table) => ({
  tokenUniq: uniqueIndex("uq_calendar_feeds_token_sha256").on(table.tokenSha256),
  tripUserIdx: index("idx_calendar_feeds_trip_user").on(table.tripId, table.userId),
}));

// §8 phone delivery (migration 388): every opt-in / opt-out, per channel per trip, with its time. Append-only.
export const phoneDeliveryChoices = pgTable("phone_delivery_choices", {
  id: varchar("id").primaryKey(),
  tripId: varchar("trip_id"),
  userId: varchar("user_id"),
  channel: varchar("channel", { length: 32 }),
  choice: varchar("choice", { length: 16 }),
  createdAt: timestamp("created_at"),
}, (table) => ({
  tripIdx: index("idx_phone_delivery_choices_trip").on(table.tripId, table.userId, table.channel),
}));

// LG-1 (migration 389; ledger `2026-10-17-lg1-osm-place-coords`): routing coordinates that did not come from Google,
// keyed by the Google place id. ODbL: OSM points live in their OWN table, apart from place_facts and itinerary_items,
// each credited "© OpenStreetMap contributors". ONE writer each (server/services/routing/open-place-coords.service.ts).
// LG-1 re-key (migration 390): no longer written or read — its rows naming an OSM element were copied into
// `open_place_coords`. Kept (declared) so the deploy push never drops it.
export const osmPlaceCoords = pgTable("osm_place_coords", {
  placeId: varchar("place_id", { length: 255 }).primaryKey(),
  lat: decimal("lat", { precision: 10, scale: 7 }),
  lng: decimal("lng", { precision: 10, scale: 7 }),
  osmType: varchar("osm_type", { length: 16 }),
  osmId: bigint("osm_id", { mode: "number" }),
  osmName: text("osm_name"),
  matchedBy: varchar("matched_by", { length: 32 }),
  attribution: text("attribution"),
  matchedAt: timestamp("matched_at"),
});

// An admin-entered coordinate, read from the place's official site (LG-1 interim for curated stops).
export const adminPlaceCoords = pgTable("admin_place_coords", {
  placeId: varchar("place_id", { length: 255 }).primaryKey(),
  lat: decimal("lat", { precision: 10, scale: 7 }),
  lng: decimal("lng", { precision: 10, scale: 7 }),
  sourceUrl: text("source_url"),
  enteredBy: varchar("entered_by"),
  enteredAt: timestamp("entered_at"),
  note: text("note"),
});

// LG-1 re-key (migration 390; ledger `2026-10-18-lg1-open-coords-rekey`): an open place keyed by its OWN source's id
// ('osm:<type>/<id>', later 'wikidata:<Qid>'); the Google place id is a nullable attribute. Credited per row.
export const openPlaceCoords = pgTable("open_place_coords", {
  id: varchar("id", { length: 64 }).primaryKey(),
  source: varchar("source", { length: 16 }),
  osmType: varchar("osm_type", { length: 16 }),
  osmId: bigint("osm_id", { mode: "number" }),
  wikidataQid: varchar("wikidata_qid", { length: 32 }),
  lat: decimal("lat", { precision: 10, scale: 7 }),
  lng: decimal("lng", { precision: 10, scale: 7 }),
  name: text("name"),
  googlePlaceId: varchar("google_place_id", { length: 255 }),
  matchedBy: varchar("matched_by", { length: 32 }),
  attribution: text("attribution"),
  matchedAt: timestamp("matched_at"),
  // migration 396 (LG-2 Ask 7): a hand-picked point a person entered (source 'admin') — who, when it was checked, what
  // the point is (entrance | centroid | station | path_start) and the reviewer's note. NULL on a batch match.
  enteredBy: varchar("entered_by", { length: 255 }),
  checkedAt: timestamp("checked_at"),
  pointBasis: varchar("point_basis", { length: 32 }),
  note: text("note"),
});

// Which open place a plan item is (one per item). Both FKs ON DELETE CASCADE (migration 390).
export const itineraryItemOpenCoords = pgTable("itinerary_item_open_coords", {
  itemId: varchar("item_id").primaryKey().references(() => itineraryItems.id, { onDelete: "cascade" }),
  openCoordId: varchar("open_coord_id", { length: 64 }).references(() => openPlaceCoords.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 16 }),
  matchedAt: timestamp("matched_at"),
});

// Item → open place links pulled out of routing for a person to check (migration 391, LG-2 Ask 1). The open place
// itself is never moved. No FK: the pulled link no longer exists. Restoring puts the link back once.
export const itineraryItemOpenCoordsReview = pgTable("itinerary_item_open_coords_review", {
  id: varchar("id", { length: 64 }).primaryKey(),
  itemId: varchar("item_id"),
  openCoordId: varchar("open_coord_id", { length: 64 }),
  osmType: varchar("osm_type", { length: 16 }),
  osmId: bigint("osm_id", { mode: "number" }),
  displayName: text("display_name"),
  itemLat: decimal("item_lat", { precision: 10, scale: 7 }),
  itemLng: decimal("item_lng", { precision: 10, scale: 7 }),
  distanceM: integer("distance_m"),
  reason: varchar("reason", { length: 32 }),
  linkSource: varchar("link_source", { length: 16 }),
  linkMatchedAt: timestamp("link_matched_at"),
  removedAt: timestamp("removed_at"),
  removedBy: varchar("removed_by", { length: 255 }),
  restoredAt: timestamp("restored_at"),
  restoredBy: varchar("restored_by", { length: 255 }),
});

export const launchWaitlist = pgTable("launch_waitlist", {
  id: varchar("id").primaryKey(),
  email: varchar("email", { length: 255 }),
  marketSlug: varchar("market_slug", { length: 64 }),
  role: varchar("role", { length: 16 }),
  source: varchar("source", { length: 200 }),
  tripType: varchar("trip_type", { length: 32 }),
  roughMonth: varchar("rough_month", { length: 7 }),
  worry: text("worry"),
  contactName: varchar("contact_name", { length: 120 }),
  businessName: varchar("business_name", { length: 160 }),
  serviceType: varchar("service_type", { length: 64 }),
  website: varchar("website", { length: 500 }),
  area: varchar("area", { length: 120 }),
  languages: text("languages").array(),
  referrerUserId: varchar("referrer_user_id"),
  shortLinkCode: varchar("short_link_code", { length: 12 }),
  consentAt: timestamp("consent_at"),
  consentTextVersion: varchar("consent_text_version", { length: 40 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
  unsubscribedAt: timestamp("unsubscribed_at"),
}, (table) => ({
  emailMarketRoleUniq: uniqueIndex("uq_launch_waitlist_email_market_role").on(table.email, table.marketSlug, table.role),
  marketCreatedIdx: index("idx_launch_waitlist_market_created").on(table.marketSlug, table.createdAt),
  marketRoleIdx: index("idx_launch_waitlist_market_role").on(table.marketSlug, table.role),
}));
export type LaunchWaitlistRow = typeof launchWaitlist.$inferSelect;

// LW-1a (migration 381, HELD): the exact consent wording a person ticked, versioned. A row is never edited — new
// wording is a new (consent_key, version). Born empty; no DEFAULT/CHECK/FK.
export const consentTexts = pgTable("consent_texts", {
  id: varchar("id").primaryKey(),
  consentKey: varchar("consent_key", { length: 64 }),
  version: varchar("version", { length: 40 }),
  body: text("body"),
  createdAt: timestamp("created_at"),
}, (table) => ({
  keyVersionUniq: uniqueIndex("uq_consent_texts_key_version").on(table.consentKey, table.version),
}));
export type ConsentText = typeof consentTexts.$inferSelect;

// 291a (migration 415, HELD): one consent row per (waitlist row, consent key). market_slug is copied
// from the waitlist row. launch_waitlist is not altered — its market_slug already exists (381).
// No IP and no user-agent. Unique (waitlist_id, consent_key) is born with the empty table.
// ON DELETE CASCADE so the admin hard-delete of a waitlist row removes its consent rows with it.
export const consentRecords = pgTable("consent_records", {
  id: varchar("id").primaryKey(),
  waitlistId: varchar("waitlist_id").notNull().references(() => launchWaitlist.id, { onDelete: "cascade" }),
  marketSlug: varchar("market_slug", { length: 64 }),
  consentKey: varchar("consent_key", { length: 64 }).notNull(),
  consentTextVersion: varchar("consent_text_version", { length: 40 }),
  consentedAt: timestamp("consented_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at"),
}, (table) => ({
  waitlistKeyUniq: uniqueIndex("uq_consent_records_waitlist_key").on(table.waitlistId, table.consentKey),
}));
export type ConsentRecord = typeof consentRecords.$inferSelect;

// Row 303a (migration 422, HELD until the owner approves the SQL on the PR; 421 is PR #1804;
// ledger `2026-10-31-row303a-tile-detail-panel`): facts and photos for the discover tile
// detail panel. Additive. No CHECK. No DEFAULT on reviewed_at or photo_rights_ticked:
// NULL means not reviewed, and NULL means the photo-rights tick is unset. Declared here
// so a publish push does not drop the tables or the indexes.
// Row 306 (migration 428, HELD): the selection profile's rows — the action and four coarse fields only
// (shared/selection-profile.ts). No place name, coordinate, trip id, or religion/health field. Declared here so a
// publish push does not drop the table or its index.
export const selectionEvents = pgTable("selection_events", {
  id: varchar("id", { length: 64 }).primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  action: varchar("action", { length: 20 }).notNull(),
  stopType: varchar("stop_type", { length: 20 }),
  neighbourhood: varchar("neighbourhood", { length: 120 }),
  timeOfDay: varchar("time_of_day", { length: 12 }),
  priceBand: varchar("price_band", { length: 12 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userCreatedIdx: index("idx_selection_events_user_created").on(table.userId, table.createdAt),
}));
export type SelectionEvent = typeof selectionEvents.$inferSelect;

export const discoverTilePanelFacts = pgTable("discover_tile_panel_facts", {
  id: varchar("id", { length: 64 }).primaryKey(),
  tileId: varchar("tile_id", { length: 200 }).notNull(),
  subjectKind: varchar("subject_kind", { length: 16 }).notNull(),
  section: varchar("section", { length: 24 }).notNull(),
  value: text("value").notNull(),
  source: text("source"),
  sourceUrl: text("source_url"),
  checkedOn: date("checked_on"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  attribution: text("attribution"),
}, (table) => ({
  tileIdIdx: index("idx_discover_tile_panel_facts_tile_id").on(table.tileId),
}));
export type DiscoverTilePanelFact = typeof discoverTilePanelFacts.$inferSelect;

export const discoverTilePanelPhotos = pgTable("discover_tile_panel_photos", {
  id: varchar("id", { length: 64 }).primaryKey(),
  tileId: varchar("tile_id", { length: 200 }).notNull(),
  subjectKind: varchar("subject_kind", { length: 16 }).notNull(),
  imageUrl: text("image_url").notNull(),
  credit: text("credit"),
  sourceUrl: text("source_url"),
  licenseUrl: text("license_url"),
  photoRightsTicked: boolean("photo_rights_ticked"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  attribution: text("attribution"),
  position: integer("position").notNull(),
}, (table) => ({
  tilePositionUniq: uniqueIndex("uq_discover_tile_panel_photos_tile_position").on(table.tileId, table.position),
}));
export type DiscoverTilePanelPhoto = typeof discoverTilePanelPhotos.$inferSelect;

/**
 * A traveler's checklist for one plan (PR C, ledger `2026-12-03-r3-occasion-layouts-pr-c`).
 * `dueAt` is a calendar DATE; `completedAt` null = open. `position` is the owner's order.
 * Starts empty; no seeder or occasion template writes this table (D2).
 */
export const planChecklistItems = pgTable("plan_checklist_items", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueAt: date("due_at"),
  completedAt: timestamp("completed_at"),
  position: integer("position").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  tripPositionIdx: index("plan_checklist_items_trip_position_idx").on(table.tripId, table.position),
}));
export type PlanChecklistItem = typeof planChecklistItems.$inferSelect;
export type InsertPlanChecklistItem = typeof planChecklistItems.$inferInsert;

/**
 * Shareable plan link (migration 475, ledger `2026-12-08-plan-share-rsvp`). ONE live link per plan: the
 * `uq_plan_share_links_live_trip` partial unique index enforces it in the DB, and a reset revokes the live row and
 * inserts a new one in one transaction. `token` is the URL secret (32 random bytes, base64url), kept readable so the
 * owner can copy it again (Decision D4); only friends' keys are hashed. Expiry is computed at read time from the
 * plan's dates, never stored. Additive, no CHECK; the value sets live in shared/plan-share.ts.
 */
export const planShareLinks = pgTable("plan_share_links", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  token: varchar("token", { length: 64 }).notNull(),
  rsvpClosedAt: timestamp("rsvp_closed_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  tokenUniq: uniqueIndex("uq_plan_share_links_token").on(table.token),
  liveTripUniq: uniqueIndex("uq_plan_share_links_live_trip").on(table.tripId).where(sql`revoked_at IS NULL`),
  tripIdx: index("idx_plan_share_links_trip").on(table.tripId, table.createdAt),
}));
export type PlanShareLink = typeof planShareLinks.$inferSelect;
export type InsertPlanShareLink = typeof planShareLinks.$inferInsert;

/**
 * One friend's reply to the whole plan (migration 475). It belongs to the PLAN (`trip_id`), not the link, so a reset
 * keeps replies. `manage_token_sha256` is the friend's own edit/remove key, stored only as its hash; the raw key is
 * returned once. No IP, user agent or session id is stored. `status` in ('going','maybe','declined') is
 * app-enforced by shared/plan-share.ts, not a DB CHECK.
 */
export const planShareRsvps = pgTable("plan_share_rsvps", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  linkId: varchar("link_id").references(() => planShareLinks.id, { onDelete: "set null" }),
  name: varchar("name", { length: 80 }).notNull(),
  email: varchar("email", { length: 255 }),
  status: varchar("status", { length: 16 }).notNull(),
  partySize: integer("party_size").notNull().default(1),
  dietaryNotes: varchar("dietary_notes", { length: 500 }),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  marketingOptInAt: timestamp("marketing_opt_in_at"),
  consentCopyVersion: varchar("consent_copy_version", { length: 16 }),
  manageTokenSha256: varchar("manage_token_sha256", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  manageUniq: uniqueIndex("uq_plan_share_rsvps_manage").on(table.manageTokenSha256),
  tripIdx: index("idx_plan_share_rsvps_trip").on(table.tripId, table.createdAt),
}));
export type PlanShareRsvp = typeof planShareRsvps.$inferSelect;
export type InsertPlanShareRsvp = typeof planShareRsvps.$inferInsert;

/** The same friend's answer to ONE event of the plan; absence of a row means no answer for that event (migration 475). */
export const planShareRsvpEvents = pgTable("plan_share_rsvp_events", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  rsvpId: varchar("rsvp_id").notNull().references(() => planShareRsvps.id, { onDelete: "cascade" }),
  experienceId: varchar("experience_id").notNull().references(() => userExperiences.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 16 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  rsvpExperienceUniq: uniqueIndex("uq_plan_share_rsvp_events_rsvp_experience").on(table.rsvpId, table.experienceId),
  experienceIdx: index("idx_plan_share_rsvp_events_experience").on(table.experienceId),
}));
export type PlanShareRsvpEvent = typeof planShareRsvpEvents.$inferSelect;
export type InsertPlanShareRsvpEvent = typeof planShareRsvpEvents.$inferInsert;

/**
 * An anonymous "I'd like this" on one plan item (migration 475, group-trip plans). The voter is only the SHA-256 of a
 * random key the friend's browser holds: no name, email, IP or RSVP link. ONE heart per voter per item.
 */
export const planShareHearts = pgTable("plan_share_hearts", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  itemId: varchar("item_id").notNull().references(() => itineraryItems.id, { onDelete: "cascade" }),
  voterSha256: varchar("voter_sha256", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  itemVoterUniq: uniqueIndex("uq_plan_share_hearts_item_voter").on(table.itemId, table.voterSha256),
  tripIdx: index("idx_plan_share_hearts_trip").on(table.tripId, table.itemId),
}));
export type PlanShareHeart = typeof planShareHearts.$inferSelect;
export type InsertPlanShareHeart = typeof planShareHearts.$inferInsert;

/**
 * Group date poll on a shared plan (migration 486, board-group-date-polls). The poll belongs to the PLAN, not the
 * share link, so a link reset keeps it. ONE open poll per plan: the partial unique index enforces it. Open or
 * closed is `closed_at`; "voting closed" is `closes_at` compared at read time; counts and the leading option are
 * computed on read. No CHECK: the value sets live in shared/date-poll.ts.
 */
export const planDatePolls = pgTable("plan_date_polls", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tripId: varchar("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  closesAt: timestamp("closes_at"),
  closedAt: timestamp("closed_at"),
  /** The owner's pick. NULL = none (open, or closed without a pick). App-enforced link to an option row. */
  pickedOptionId: varchar("picked_option_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  openTripUniq: uniqueIndex("uq_plan_date_polls_open_trip").on(table.tripId).where(sql`closed_at IS NULL`),
  tripIdx: index("idx_plan_date_polls_trip").on(table.tripId, table.createdAt),
}));
export type PlanDatePoll = typeof planDatePolls.$inferSelect;

/** 2 to 6 options in the owner's order. A one-day occasion has start_date = end_date. `start_time` is "HH:MM" wall clock. */
export const planDatePollOptions = pgTable("plan_date_poll_options", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  pollId: varchar("poll_id").notNull().references(() => planDatePolls.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  startTime: varchar("start_time", { length: 5 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  positionUniq: uniqueIndex("uq_plan_date_poll_options_position").on(table.pollId, table.position),
}));
export type PlanDatePollOption = typeof planDatePollOptions.$inferSelect;

/**
 * One guest on one poll. Same privacy shape as `plan_share_rsvps`: no IP, user agent or session id, and the guest's
 * edit key is stored only as its hash.
 */
export const planDatePollVoters = pgTable("plan_date_poll_voters", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  pollId: varchar("poll_id").notNull().references(() => planDatePolls.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  email: varchar("email", { length: 255 }),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  marketingOptInAt: timestamp("marketing_opt_in_at"),
  consentCopyVersion: varchar("consent_copy_version", { length: 16 }),
  manageTokenSha256: varchar("manage_token_sha256", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  manageUniq: uniqueIndex("uq_plan_date_poll_voters_manage").on(table.manageTokenSha256),
  pollIdx: index("idx_plan_date_poll_voters_poll").on(table.pollId, table.createdAt),
}));
export type PlanDatePollVoter = typeof planDatePollVoters.$inferSelect;

/** One answer per guest per option (`yes` | `maybe` | `no`, app-enforced). No row = no answer for that option. */
export const planDatePollVotes = pgTable("plan_date_poll_votes", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  voterId: varchar("voter_id").notNull().references(() => planDatePollVoters.id, { onDelete: "cascade" }),
  optionId: varchar("option_id").notNull().references(() => planDatePollOptions.id, { onDelete: "cascade" }),
  answer: varchar("answer", { length: 8 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  voterOptionUniq: uniqueIndex("uq_plan_date_poll_votes_voter_option").on(table.voterId, table.optionId),
  optionIdx: index("idx_plan_date_poll_votes_option").on(table.optionId),
}));
export type PlanDatePollVote = typeof planDatePollVotes.$inferSelect;

/**
 * One person's "I'm interested" in one feed event (migration 488, board-interested-popular). `content_type` is
 * 'city_event' (our own) or 'event' (a partner's); the set lives in shared/content-interests.ts, not a DB CHECK.
 * A row is deleted when the mark is taken back. Written only by `server/services/content-interests.service.ts`:
 * the owner is the session and no insert schema is exported, so no client body reaches it. Both indexes are declared
 * here (deploy-push rule).
 */
export const contentInterests = pgTable("content_interests", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  contentType: varchar("content_type", { length: 20 }).notNull(),
  contentId: varchar("content_id", { length: 255 }).notNull(),
  cityKey: varchar("city_key", { length: 100 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userContentUniq: uniqueIndex("uq_content_interests_user_content").on(table.userId, table.contentType, table.contentId),
  contentIdx: index("idx_content_interests_content").on(table.contentType, table.contentId),
}));
export type ContentInterest = typeof contentInterests.$inferSelect;
