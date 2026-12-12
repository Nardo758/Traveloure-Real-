/**
 * TripPlan v1 — the ONE circulating plan interchange object.
 *
 * Governing contract: `docs/EXECUTION_MAP.md` §3 (ratified Jul 30, 2026; amendments are
 * decision-maker calls) + CLAUDE.md §18. The Trip Card is the final product; the plan must move
 * around the platform — expert → traveler, traveler surface → traveler surface, Trip Card → outward
 * channels — as ONE object in ONE format instead of the ~5 ad-hoc shapes that exist today
 * (`trips` + `itinerary_items`, `generated_itineraries` JSON, `itinerary_variants` + `transport_legs`,
 * the assembled plancard response, the ready-made snapshot).
 *
 * THREE RULES THIS FILE ENCODES
 *
 * 1. **Versioned envelope.** Every assembled/circulated/snapshotted plan carries
 *    `meta.tripPlanVersion` so a snapshot survives schema evolution.
 *
 * 2. **Circulate by REFERENCE.** What moves between surfaces is a `tripId` (authed surfaces) or a
 *    share token — never a copied JSON blob. Snapshots happen ONLY at money events (ready-made
 *    purchase, bundle booking). That is why there is no "copy" helper in this file.
 *
 * 3. **Channel = redaction level, applied by the assembler** (the §10 `redactTemplateContent`
 *    content-gate, generalized). See `RedactionLevel`.
 *
 * §13 (no fabrication): every optional field here is `T | null` on purpose. A missing vendor phone,
 * confirmation number, meeting point, expert note, transport leg or booking is emitted as `null` /
 * omitted — NEVER as a placeholder string. Producer adapters that structurally cannot supply a field
 * (e.g. `generated_itineraries` has no vendor linkage) expose that capability gap as `null`.
 *
 * §14: the assembler derives every field from server-side rows. Nothing here is client-supplied.
 *
 * NOTE ON LEGACY ALIASES: the live `GET /api/trips/:tripId/plancard` response (consumed by the
 * PlanCard family) predates this envelope and names some fields differently (`name`/`time`/`dayNum`/
 * `transports`). Per the L3a compatibility rule those names are KEPT and the §3 names are added
 * alongside as documented aliases, so ONE object satisfies both contracts. Fields marked
 * "LEGACY ALIAS" and "§3 NAME" are the same value.
 */

import type { BookingPath } from "./booking-path";
import type { ContentOrigin } from "./content-origin";
import type { RoutingStatus } from "./schema";

/** Bump only with a decision-maker-ratified envelope change; snapshots carry this number. */
export const TRIP_PLAN_VERSION = 1 as const;
export type TripPlanVersion = typeof TRIP_PLAN_VERSION;

/**
 * Channel → redaction level (§3 "Channel = redaction level, applied by the assembler").
 *
 *  • `full`    — owner / delivered traveler / assigned expert / admin. Everything.
 *  • `teaser`  — store lane (Ready Made Trip product page). Day + title ONLY, the exact §10
 *                `redactTemplateContent` posture: the itinerary body IS the paid product.
 *  • `preview` — Direct/OG link cards (WhatsApp, share links). Meta-only: title, dates, day count,
 *                hero, expert attribution. NO itinerary body at all.
 *  • `social`  — the §17 story/carousel pack. TYPE-DEFINED ONLY IN v1: there is no renderer and the
 *                assembler refuses this level rather than emit a half-built pack (§13).
 *
 * The redaction level is the CHANNEL contract, not an authorization check. Callers MUST still gate
 * access (route-level ownership/role checks); asking for `full` does not grant it.
 */
export type RedactionLevel = "full" | "teaser" | "preview" | "social";

/** Levels the v1 assembler can actually produce. `social` is type-only in v1. */
export type AssembledRedactionLevel = Exclude<RedactionLevel, "social">;

/**
 * Where an activity came from. Extends the central content-origin taxonomy
 * (`shared/content-origin.ts`) with the two plan-specific origins §3 names.
 *
 * v1 CAPABILITY GAP (honest, not fabricated): `itinerary_items` carries no affiliate-product link
 * and no DMO-lineage column, so the v1 assembler can only ever emit `expert` or `platform`.
 * `affiliate` / `sourced-derived` are reserved for when that lineage lands (the Add-panel source
 * pills already know it at write time) — the assembler never guesses them.
 */
export type TripPlanActivitySource = "platform" | "expert" | "sourced-derived" | "affiliate";

/**
 * Which data home a plan was assembled FROM (L3b′). Two producers exist today:
 *
 *  • `trip`    — `trips` + `itinerary_items` (+ the selected variant's legs). LIVE by reference:
 *                re-assembling always reflects the current trip.
 *  • `variant` — `itinerary_variants` + `itinerary_variant_items` + `transport_legs`. A SNAPSHOT:
 *                the adapter reads the variant's own rows and NEVER the live trip, so a shared
 *                variant keeps rendering exactly what was shared, forever. This is the whole point
 *                of keying share links on `variantId` (`shared_itineraries.variant_id`).
 *
 * `id` is the producer's own primary key (`trips.id` / `itinerary_variants.id`) — the reference that
 * circulates (§3 "circulate by REFERENCE").
 */
export type TripPlanSourceKind = "trip" | "variant";

export interface TripPlanSourceRef {
  kind: TripPlanSourceKind;
  id: string;
}

/** Expert attribution — "delivered by". Emitted only when a real expert row exists. */
export interface TripPlanExpertAttribution {
  expertId: string;
  name: string | null;
  avatar: string | null;
}

/**
 * The delivery handshake (migration 164; QA_PUNCH_LIST W2-A items 11+13). Read off the trip's
 * advisor row — `null` when the trip has no expert advisor at all (self-planned). `status` mirrors
 * `PLAN_APPROVAL_STATUSES` in shared/schema.ts (`null` = delivered-but-undecided, when
 * `workspaceStatus === "delivered"`).
 */
export interface TripPlanPlanApproval {
  workspaceStatus: string | null; // draft | in_review | delivered
  status: "approved" | "changes_requested" | null;
  approvedAt: string | null;
  reviewNote: string | null;
}

export interface TripPlanDates {
  start: string | null;
  end: string | null;
}

/**
 * Envelope header. Safe at EVERY redaction level — it holds no itinerary body, no vendor contact,
 * no confirmation number. `teaser` and `preview` carry it whole.
 */
export interface TripPlanMeta {
  tripPlanVersion: TripPlanVersion;
  /**
   * Which data home this plan came from (L3b′). Always present — a circulated plan must be able to
   * say what it is a plan OF, independently of whether a `trips` row backs it.
   */
  sourceRef: TripPlanSourceRef;
  /**
   * The `trips` row this plan belongs to, when one does.
   *
   * NULLABLE (widened by L3b′): a **variant-produced** plan may have no trip at all —
   * `itinerary_comparisons.trip_id` is nullable, so an optimizer comparison created straight off a
   * `user_experiences` flow (never applied to a trip) has none. `null` is the honest value; the plan
   * is still fully identified by `meta.sourceRef`. Trip-produced plans always carry it.
   */
  tripId: string | null;
  title: string | null;
  /**
   * Plan-level description (`itinerary_variants.description` on the variant producer). Null when the
   * producer has none — never a generated blurb (§13).
   */
  description: string | null;
  destination: string | null;
  dates: TripPlanDates;
  status: string | null;
  /** Central taxonomy (`contentOriginFor`) — a trip is platform-originated content. */
  origin: ContentOrigin;
  /** Null when no expert is attached to the trip (self-planned). Never invented. */
  deliveredBy: TripPlanExpertAttribution | null;
  /**
   * The delivery handshake (migration 164). Null when the trip has no expert advisor row at all
   * — the Trip Card's "Approve plan / Request changes" banner reads this, never a client guess.
   */
  planApproval: TripPlanPlanApproval | null;
  /** Real day count from the assembled day list — the link-card / store "N days". */
  dayCount: number;
  /**
   * v1 CAPABILITY GAP: `trips` has no hero-image column, so this is always `null` today. The field
   * exists because §3's `preview` contract names a hero; it is emitted null rather than filled with
   * a stock image (§13).
   */
  heroImageUrl: string | null;
}

/**
 * A REAL `service_bookings` row on this trip (Trip-Canon Lane 1, W4 — "purchases reach the plan").
 *
 * Emitted at the `full` level ONLY: `teaser` (store) and `preview` (link card) return before the
 * assembler ever reads bookings, so no redaction branch is needed — a purchase is owner-and-expert
 * information and never rides a public channel.
 *
 * Every field is read straight off the booking row (§13 — no derived "probably booked" state):
 * an item is booked when `itinerary_items.booking_id` points at one of these, and nothing else.
 */
export interface TripPlanBooking {
  /** `service_bookings.id`. */
  id: string;
  /** `service_bookings.service_id` — NULL for transport-commerce bookings (CLAUDE.md exception). */
  serviceId: string | null;
  /** RAW booking status (`payment_pending` | `confirmed` | `completed` | `refunded` | …). */
  status: string | null;
  /** `provider_services.service_name` when the booking links one; null otherwise. Never a guess. */
  serviceName: string | null;
  /** RAW `service_bookings.total_amount` as stored (decimal string). */
  totalAmount: string | null;
  /**
   * R163 (ledger `2026-09-27-dashboard-refund-reads-refunded`). PRESENT ONLY WHEN TRUE: a refund
   * our code did not issue (the Stripe dashboard) covered this booking's WHOLE share, by the
   * server's refund reconciliation rule. `status` is left as the row holds it; a label reads
   * `itemBookingLabelStatus` (shared/booking-visibility.ts), which reads this as `refunded`. A
   * partial dashboard refund never sets it.
   */
  refundedOutOfBand?: true;
}

export interface TripPlanActivityChange {
  who: string;
  what: string;
  when: string;
}

/**
 * One `item_transition_log` row — the slip's diary (Lane S §3; Slip dispatch §4 Spec A
 * `<TransitionLogFooter>`). READ-ONLY pass-through of the append-only log: the assembler never
 * writes the log, and nothing here is derived or invented (§13 — history starts when the log
 * starts; a trip predating the log honestly has none).
 */
export interface TripPlanTransition {
  id: string;
  /** NULL = trip-scoped event (`variant_applied`, `plan_finalized`, `plan_reopened`, ruling 16). */
  itemId: string | null;
  /** `status_transition` | `variant_applied` | `plan_finalized` | `plan_reopened` (R-F). */
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  /** traveler | expert | checkout | refund | optimizer | system. */
  actorType: string;
  createdAt: string;
}

/**
 * Row 242 (ledger `2026-10-30-row242-cost-source`). Where a slip activity's `cost` came from.
 * First match wins; no match means the key is absent. `ai` only when `origin` is exactly `"ai"`.
 */
export type CostSource = "booking" | "traveler" | "service_link" | "expert" | "ai";

export interface TripPlanActivity {
  id: string;

  /** §3 NAME. Same value as `name`. */
  title: string;
  /** LEGACY ALIAS of `title` (PlanCardActivity.name). */
  name: string;

  /** §3 NAME. `null` when the item has no start time. */
  startTime: string | null;
  /** §3 NAME. `null` when the item has no end time (most rows). */
  endTime: string | null;
  /** LEGACY ALIAS of `startTime`, empty-string when absent (PlanCardActivity.time). */
  time: string;

  /**
   * NULLABLE (widened by L3b′): the variant producer passes `itinerary_variant_items.location`
   * through RAW so "no location recorded" stays `null` instead of becoming an empty string. The trip
   * producer still normalizes to `""`, as before — its output is unchanged.
   */
  location: string | null;
  lat: number | null;
  lng: number | null;

  /** Provider-canonical Maps link derived from `itinerary_items.googlePlaceId`; null without one. */
  mapsUrl: string | null;
  /** From the linked `provider_services.meeting_point`; null for free-text/place items. */
  meetingPoint: string | null;
  /** `itinerary_items.confirmationNumber` (falls back to bookingReference); null until a real booking. */
  confirmationNumber: string | null;
  /** `vendor_contracts.vendor_phone` via `itinerary_items.vendorContractId`; null without a contract. */
  vendorPhone: string | null;
  /** Expert's voice on the item: `expert_note`, migration 152, and nothing else. */
  expertNote: string | null;

  /** Derived from the RAW `itinerary_items.status === 'completed'` — no dedicated column exists. */
  visited: boolean;
  source: TripPlanActivitySource;

  // ── OPTIONAL producer-native fields (L3b′, additive) ──────────────────────────────────────
  // Emitted only by producers whose rows actually carry them, so a producer that does not is
  // byte-identical to before this addition (an absent key, not a null one).
  /** Free-text activity description (`itinerary_variant_items.description`). */
  description?: string | null;
  /**
   * Planned duration in minutes (`itinerary_variant_items.duration`, and `itinerary_items.duration_minutes`
   * on the trip producer since the planning board's overlap check needs the whole window, not the start
   * minute). NULL = not stated, and a reader may not claim an overlap past the start.
   */
  durationMinutes?: number | null;
  /**
   * The stop's own stored length (`itinerary_items.duration_minutes`). Its own key: `durationMinutes` above feeds the
   * schedule and closing checks, which this read does not change.
   */
  stopLengthMinutes?: number;
  /** The stop's own stored pickup and drop-off points (`itinerary_items.pickup_point` / `drop_off_point`). */
  pickupPoint?: string;
  dropOffPoint?: string;
  /**
   * The producer's RAW category string (`itinerary_variant_items.service_type` /
   * `itinerary_items.item_type`), unmapped. `type` above is the MAPPED display value; this is the
   * source vocabulary, for consumers that need to re-map it themselves.
   */
  category?: string | null;

  /**
   * ADDITIVE (Lane 1 W4 / H2) — the REAL booking this plan item was bought through, resolved by
   * `itinerary_items.booking_id` (migration 159). PRESENT ONLY WHEN THE ITEM IS REALLY BOOKED, so a
   * producer/level that carries no bookings is byte-identical to before this field existed (an
   * absent key, not a null one). The variant snapshot producer never emits it — nothing is booked
   * on a proposal.
   *
   * PRESENCE IS THE BOOKED STATE. There is no separate boolean to disagree with it, and it is never
   * inferred from `routing_status` alone: an item reads as bought only when a booking row backs it.
   *
   * R145 (ledger `2026-09-27-refunded-item-status`): a booking in a CLOSED status
   * (`CLOSED_BOOKING_STATUSES` — `cancelled` / `refunded`, shared/booking-visibility.ts) is NOT
   * attached here, because every surface reads this key's presence as "Booked". The refund path keeps
   * `itinerary_items.booking_id` on the row as honest history, so the ended booking is disclosed in
   * `endedBooking` below instead — never dropped (§13).
   */
  booking?: TripPlanBooking;

  /**
   * ADDITIVE (R145, ledger `2026-09-27-refunded-item-status`) — the booking this item WAS bought
   * through when that booking has since CLOSED (`cancelled` or `refunded`, the ONE list
   * `CLOSED_BOOKING_STATUSES`). PRESENT ONLY WHEN SUCH A ROW BACKS THE ITEM, and mutually exclusive
   * with `booking`: an item carries at most one of the two. It exists so a surface can say what
   * happened ("Refunded" / "Cancelled") rather than either "Booked" (false) or nothing (hides it).
   * It is never the booked state and never a basis for the item-kind `included` rule.
   *
   * R154 (ledger `2026-09-27-booking-status-vocabulary`): WIDENED, not joined by a new key. It now
   * carries ANY linked booking that does not count as booked under the ONE shared vocabulary
   * (`ITEM_BOOKING_STATUS_VOCABULARY`, shared/booking-visibility.ts) — `payment_pending`, `failed`
   * and `expired` as well as `cancelled` / `refunded`. `disputed` is the one it deliberately does
   * NOT carry: a disputed booking is real and paid, so it stays `booking` and the client reads its
   * status to say "Under review", never "Booked".
   */
  endedBooking?: TripPlanBooking;

  /**
   * R157 (ledger `2026-09-27-retry-failed-payment`). PRESENT ONLY on an item whose linked booking
   * FAILED payment (the row offering "Try again"). `true` ⇒ the listing can be checked out, so the
   * retry re-projects the item and opens checkout; `false` ⇒ the listing publishes no price or the
   * seller must accept first, so no cart line can exist and the action reads "Back to plan" instead.
   * Server-derived by the cart projection's own predicate; absent everywhere else (§13).
   */
  retryOpensCheckout?: boolean;

  /**
   * ADDITIVE (Trip-Canon Lane 1, Phase 1d / W7) — `itinerary_items.routing_status` (migration 159:
   * `in_planning | with_expert | ready_for_checkout | purchased`, ROUTING_STATE_CONTRACT §1). PRESENT
   * ONLY on the TRIP producer (the variant snapshot has no such column — a proposal is not routable,
   * ROUTING_STATE_CONTRACT §2 "Logistics family" / capability-gap posture), so an absent key means
   * "this item is not on the routing state machine," never "in_planning" by default-guessing (§13).
   * READ-ONLY here: this assembler never writes it — the routing.routes.ts transition endpoint and the
   * checkout/refund paths are the sole writers (contract §2). The Trip Card (W7) reads this to render
   * the per-item badge and to decide which routing actions to offer the owner.
   */
  routingStatus?: RoutingStatus;

  /**
   * BP-1 (ledger `2026-10-12-bp1-booking-path`) — how this item is booked, from the ONE pure resolver
   * (`@shared/booking-path`): `platform | affiliate | concierge | none`. PRESENT ONLY on the trip producer when it
   * was resolved; absent means "not resolved", never `none`. A Trip Card render reads the final's frozen value.
   */
  bookingPath?: BookingPath;

  /**
   * ADDITIVE (migration 277, ledger `2026-09-03-item-event-link`) — `itinerary_items.user_experience_id`,
   * the EVENT inside the plan this item is scheduled under. PRESENT ONLY when the item really
   * carries a link, so an unlinked item — which is every item on a single-event plan — is
   * byte-identical to before this field existed (an absent key, not a null one), the same
   * present-only-when-real posture as `booking` and `affiliateBooking` above.
   *
   * AN ABSENT KEY MEANS THE PLAN'S ONE IMPLICIT UNNAMED EVENT, never "unknown" (§13): NULL in the
   * column IS that event. Resolve the id against the plancard payload's `events` array. The
   * variant snapshot producer never emits it — a proposal has no events.
   *
   * READ-ONLY here: this assembler never writes the column. Its sole write rails are the two
   * verified ones (POST/PATCH on the trip's itinerary items) — CLAUDE.md entry 29.
   */
  userExperienceId?: string;

  /**
   * Row 280c (ledger `2026-10-30-row280c-slip-rsvp-by`): the event's RSVP-by day ("YYYY-MM-DD"), on the guest's
   * invite anchor item ONLY, read through its `userExperienceId` reference. Absent when the event states none,
   * and on every other item (§13).
   */
  rsvpBy?: string;

  /**
   * ADDITIVE (migration 181, ledger `2026-09-06-item-origin-chip`) — `itinerary_items.origin`, the
   * item's PROVENANCE: who put it on the plan. App-enforced value set `ai | traveler | expert`
   * (CLAUDE.md Locked Decision 12), stamped SERVER-SIDE at create from the actor's role and
   * client-settable nowhere — `insertItineraryItemSchema` omits it and the PATCH rail strips it,
   * so this is a READ-ONLY pass-through and this assembler is not one of its writers.
   *
   * PRESENT ONLY WHEN THE ROW REALLY CARRIES ONE, the same posture as `booking`,
   * `userExperienceId` and `affiliateBooking` above: an unstamped item is byte-identical to before
   * this field existed (an absent key, not a null one). An ABSENT key means NOT RECORDED — every
   * row that predates migration 181, plus any write path D2 deliberately left unstamped — and is
   * NEVER read as "the traveler added it" (§13). The consumer draws no chip at all.
   *
   * TYPED AS `string`, NOT A UNION, ON PURPOSE: the column is a nullable `varchar(20)` with NO DB
   * CHECK (the publish-trap posture), so the database can hold a value outside the three and a
   * union here would be a claim the schema does not enforce. The client's ONE mapping
   * (`client/src/lib/item-origin.ts`) narrows it and treats anything else as absent.
   *
   * FULL LEVEL ONLY. The `teaser` and `preview` channels return before any activity is built, so
   * provenance never reaches a public share/link card — it rides exactly the owner / assigned
   * advisor / author gate the plancard route already applies.
   */
  origin?: string;

  /**
   * R-w (ledger `2026-10-03-rw-ai-place-text`): PRESENT ONLY WHEN TRUE — an AI-drafted item with no
   * venue of its own (`isSupplySlot`, `@shared/ai-place-text`). Derived per read, never stored.
   */
  supplySlot?: true;
  /**
   * ST-1 (ledger `2026-10-12-st1-stop-time-edit`): a catalog RIDE (TC-3a) — its listing has a
   * `service_transport_facts` row. Its time is the operator's departure, so the slip offers no time edit.
   * Present only when true.
   */
  ride?: true;

  /**
   * ADDITIVE (ruling 2026-09-15, punchlist D-4; ledger `2026-09-15-d4-item-kind-contract`) — the
   * two LINK columns the item-kind derivation reads: `itinerary_items.provider_service_id` (the
   * bookable platform listing) and `itinerary_items.affiliate_product_id` (the partner grounding).
   * Together with `booking` above they are the whole input to `itemKind()` (shared/item-kind.ts),
   * which is what lets every surface say whether an item is included / book separately / a partner
   * booking / a recommendation WITHOUT a stored label that could drift from what checkout does.
   *
   * PRESENT ONLY WHEN THE ROW REALLY NAMES ONE — the same posture as `booking`, `origin` and
   * `affiliateBooking`, so an item that names neither is byte-identical to before these existed
   * (an absent key, not a null one). An ABSENT key is read as "this row names none", which is the
   * honest answer and the weaker claim; nothing infers a link (§13).
   *
   * READ-ONLY PASS-THROUGH, and neither is an address or a secret. `providerServiceId` is the id
   * `GET /api/services/:id` already serves publicly; `affiliateProductId` is the id the plancard
   * already publishes inside `affiliateBooking.productId` for agent-bookable items and the id the
   * booking-agent rail already takes from the client (§16 protects the partner URL, which is never
   * emitted here and is not emitted by this addition either).
   *
   * FULL LEVEL ONLY — teaser/preview return long before an activity is built.
   */
  providerServiceId?: string;
  affiliateProductId?: string;
  /** R4-5: the content row a saved gem / event / city event names (present only when set). */
  contentType?: string;
  contentId?: string;

  // ── Existing plancard contract fields (kept — live consumers read them) ────────────────
  /** Display type, via the plancard `mapItemType` mapping. */
  type: string;
  /** Display status, via the plancard `mapItemStatus` mapping (NOT the raw row status). */
  status: string;
  cost: number;
  /**
   * Row 242 (ledger `2026-10-30-row242-cost-source`). Where `cost` came from:
   * `booking`, then `traveler`, then `service_link`, then `expert`, then `ai`
   * (`ai` only when `origin` is exactly `"ai"`). PRESENT ONLY WHEN A SIGNAL MATCHES —
   * an absent key is not an authorship claim for a row with no signal (§13).
   * LABEL ONLY: `cost` (`estimated_cost`) stays the carrier of the amount; nothing
   * here reads a listing price. Derived per read, never stored. Full level only —
   * teaser, preview and the variant snapshot do not emit it.
   */
  costSource?: CostSource;
  /**
   * Row 242. The row's currency code, present only when it is not USD. No conversion.
   * A null or empty currency is read as USD (the column default) and the key is omitted.
   */
  costCurrency?: string;
  /**
   * Row 242. PRESENT ONLY WHEN `cost_per_person` is true — the same shape as `supplySlot`.
   * Flag only; it does not change `cost`.
   */
  costPerPerson?: true;
  comments: number;
  suggestedBy: string | null;
  changes: TripPlanActivityChange[];

  /**
   * Item 2 Phase 2 (ledger 2026-08-23-item2-affiliate) — present ONLY when the item was grounded
   * to an `affiliate_bookable` affiliate product AND a fresh opaque bookingToken was minted for it
   * at assembly time (§16 — the affiliate URL is never emitted; the token round-trips through the
   * booking-agent rail server-side). Absent on every other item, so a producer/level that grounds
   * nothing is byte-identical to before this field existed (§13). The client PlanCardActivity
   * declares the same shape.
   */
  affiliateBooking?: {
    productId: string;
    bookingToken: string;
    bookingType: string;
    partnerName?: string | null;
    title?: string | null;
    price?: number | null;
  };
}

/** Real booking data for a chauffeured leg. Emitted only when a booked/confirmed option exists. */
export interface TripPlanLegBooking {
  /**
   * The leg's real origin point: the expert-written `transport_legs.pickup_point` when they stated
   * one (§18 L4), else the leg's own origin name. Never invented.
   */
  pickupPoint: string | null;
  /**
   * The expert-written `transport_legs.pickup_time` (a DISPLAY STRING — no tz math), or `null`.
   * `transport_booking_options` still has no pickup-time column, so a booked leg whose expert never
   * stated a time stays `null`. §13 — a pickup time is never invented from the activity's start time.
   */
  pickupTime: string | null;
  /** `transport_booking_options.confirmationRef`. */
  rideRef: string | null;
}

export interface TripPlanLegAlternativeMode {
  mode: string;
  durationMinutes: number;
  costUsd: number | null;
  energyCost?: number;
  reason?: string;
}

export interface TripPlanLeg {
  id: string;
  dayNumber: number;

  fromActivityId: string | null;
  toActivityId: string | null;
  mode: string;
  /** §3 NAME. Same value as `duration`. */
  durationMin: number;
  /** §3 NAME — human display distance (`transport_legs.distanceDisplay`). */
  distance: string | null;

  /** Present ONLY with a real booked/confirmed booking option (§13). */
  booked: TripPlanLegBooking | null;
  /**
   * §16 marker: a chauffeured mode that is recommended but NOT booked must be booked through the
   * in-platform booking-agent rail. `'agent-rail'` or null — this object NEVER carries an affiliate
   * URL, by design (the URL stays server-side).
   */
  bookVia: "agent-rail" | null;

  // ── Existing plancard contract fields (kept — live consumers read them) ────────────────
  /** LEGACY ALIAS of `fromActivityId` ("" when absent) (PlanCardTransport.from). */
  from: string;
  /** LEGACY ALIAS of `toActivityId` ("" when absent) (PlanCardTransport.to). */
  to: string;
  fromName: string;
  toName: string;
  /** LEGACY ALIAS of `durationMin`. */
  duration: number;
  cost: number;
  line: string | null;
  status: string;
  suggestedBy: string | null;
  bookingSource: "platform" | "affiliate" | null;
  partnerName: string | null;
  legOrder: number;
  recommendedMode: string;
  userSelectedMode: string | null;
  /**
   * NULLABLE (widened by L3b′): the variant producer passes `transport_legs.alternative_modes`
   * through RAW, preserving the honest difference between NULL (the optimizer never computed
   * alternatives for this leg) and `[]` (it computed none). The trip producer normalizes to `[]`, as
   * before — its output is unchanged.
   */
  alternativeModes: TripPlanLegAlternativeMode[] | null;
  fromLat: number | null;
  fromLng: number | null;
  toLat: number | null;
  toLng: number | null;
  /** LEGACY ALIAS of `distance`. */
  distanceDisplay: string;
  estimatedDurationMinutes: number;
  estimatedCostUsd: number | null;

  // ── OPTIONAL producer-native fields (L3b′, additive — absent, not null, on producers that
  //    do not emit them) ────────────────────────────────────────────────────────────────────────
  /** Machine distance (`transport_legs.distance_meters`); `distance`/`distanceDisplay` is the label. */
  distanceMeters?: number | null;
  /** Optimizer energy cost for the chosen mode (`transport_legs.energy_cost`). */
  energyCost?: number | null;
  /**
   * §18 L4 (migration 154) — the expert's stated pickup arrangement for a chauffeured leg. PRESENT
   * ONLY when the expert actually wrote one of the two fields, so a leg with no arrangement (every
   * legacy variant leg) carries neither key rather than a pair of nulls. These are arrangement
   * facts, NOT a booking record: `booked` still reflects real `transport_booking_options` state.
   */
  pickupPoint?: string | null;
  /** Display string (no timezone math in v1) — see `pickupPoint`. */
  pickupTime?: string | null;
  /**
   * Step 9a (ledger `2026-10-07-step9a-routing-engine`; spec §3 LegRow, L6) — PRESENT ONLY on a leg the
   * routing engine computed (`transport_legs.source` set), on a plan that passes `planGetsRoutedLegs`.
   * The line name and the fare exactly as the source gave them (fare in its own currency, never
   * converted); provenance names the source and when it answered. In-plan only (R-h).
   */
  routed?: TripPlanLegRouted;
  /**
   * Step 9c (ledger `2026-10-07-step9c-leg-options`) — present only on a routing-engine leg: its mode
   * options, current first (≤3, D2). `routedOptionsChecked` = they were already asked, so a tap makes no
   * call (D1). Minutes and fares in-plan only (R-h).
   */
  routedOptions?: import("./leg-options").LegOptionView[];
  routedOptionsChecked?: true;
  /**
   * LG-1 item 4 (LD 65): `routed.provenance` at the top of the leg — the source that answered (`osrm`, `stub`) and
   * when (ISO). Present only on an engine leg, exactly when `routed` is.
   */
  source?: string;
  checkedAt?: string;
}

export interface TripPlanLegRouted {
  line: string | null;
  fare: { amount: number; currency: string } | null;
  provenance: { source: string; checkedAt: string };
  /** P0 ruling 2: present only on a drive the engine fell back to because transit had no route. */
  transitUnavailable?: true;
  /** P0-b item 8: present only on a drive standing in for transit the routing API cannot answer (Kyoto). */
  transitApiUncovered?: true;
}

export interface TripPlanDay {
  /** §3 NAME. Same value as `dayNum`. */
  dayNumber: number;
  /** LEGACY ALIAS of `dayNumber` (PlanCardDay.dayNum). */
  dayNum: number;
  /** Formatted day label ("Mon, Oct 6") — the existing plancard contract. */
  date: string;
  /**
   * OPTIONAL (L3b′, additive): the same day as a machine `YYYY-MM-DD` string, for consumers that
   * need to compute rather than display (`date` above is locale-formatted). `null` when the producer
   * has no start date to count from — never a guessed date (§13). Absent on producers that do not
   * emit it, so their output is unchanged.
   */
  dateIso?: string | null;
  /** Derived day headline; the `teaser` level's `title`. */
  label: string;
  activities: TripPlanActivity[];
  /**
   * OPTIONAL (FD-1, ledger `2026-10-09-fd1-free-draft-cap`): on a FREE plan, the COUNT of local picks and local
   * notes the paid tier would add around this day. Counts only. ABSENT when not computed or zero (§13).
   */
  localTeaser?: { localPicks: number; localNotes: number };
  /**
   * OPTIONAL (FD-3, ledger `2026-10-10-fd3-feasibility`): what the day's feasibility checks could read — stops
   * whose hours / last entry are known, rides whose last departure is stored. Counts only; the words are
   * `feasibilityLine` (shared/plan-feasibility.ts). ABSENT when not computed.
   */
  feasibility?: import("./plan-feasibility").DayFeasibility;
  /**
   * OPTIONAL (TC-3b, ledger `2026-10-11-tc3b-ride-recommender`): on a FREE plan, for its owner, how many of the
   * day's stop-to-stop corridors a catalog ride could replace. A count only. ABSENT when not computed or zero (§13).
   */
  rideTeaser?: { rides: number };
  /**
   * OPTIONAL (TC-3b): on a PAID plan, for its owner, at most three "a better way there" ride swaps over the day's
   * routed legs, best first (shared/ride-recommender.ts). ABSENT when there are none.
   */
  rideSuggestions?: Array<Omit<import("./ride-recommender").RideSuggestion, "score">>;
  /** LEGACY placement of this day's legs; the same objects also appear in `TripPlan.legs`. */
  transports: TripPlanLeg[];
}

export interface TripPlanBudgetCategory {
  category: string;
  amount: number;
}

export interface TripPlanBudget {
  /** Single platform currency today (see CLAUDE.md §10 "Currency"); multi-currency is Stage-2. */
  currency: string;
  /** `trips.budget` — the planned total. Null when the trip has no budget set. */
  planned: number | null;
  /** Real PAID `trip_transactions` grouped by category. Empty array when nothing is recorded. */
  spentBreakdown: TripPlanBudgetCategory[];
}

/**
 * §3: the change log is tripId-scoped and heavy, so the envelope carries a REFERENCE, not the rows.
 * (The plancard extras block below still carries the 10 most recent entries for the existing
 * consumers — that is the legacy contract, not the envelope.)
 */
export interface TripPlanChangeLogRef {
  tripId: string;
  endpoint: string;
}

export interface TripPlanChange {
  id: string;
  who: string;
  what: string;
  when: string;
  type: string;
  role: string;
}

export interface TripPlanMetrics {
  traveloureScore?: number;
  optimizationScore?: number;
  totalCost?: number;
  perPersonCost?: number;
  savings?: number;
  savingsPercent?: number;
  wellnessMinutes?: number;
  travelDistanceMinutes?: number;
  starRatingDelta?: number;
}

export interface TripPlanStats {
  totalDays: number;
  totalActivities: number;
  totalLegs: number;
  totalTransitMinutes: number;
  confirmedActivities: number;
  pendingExpertChanges: number;
}

/**
 * The pre-existing `GET /api/trips/:tripId/plancard` response blocks that are NOT part of the §3
 * envelope. They are produced by the same assembler so the route stays a thin caller and no live
 * consumer breaks. New consumers should read the envelope (`meta`/`days`/`legs`/…), not this block.
 */
export interface TripPlanPlancardExtras {
  tripRole: string;
  trip: {
    id: string;
    title: string | null;
    destination: string | null;
    status: string | null;
    eventType: string | null;
    startDate: string | null;
    endDate: string | null;
    /** The stated party (the pair, else the stored total). `null` = nobody has said — RC-12,
     *  ledger `2026-09-25-rc12-party-size`; never rendered as a party of one (§13). */
    travelers: number | null;
    /** Pre-formatted display string, e.g. "$4,500" — the existing contract. */
    budget: string | null;
    /** Lane S §3 (ruling 10): the slip's identity — the existing TRV- scheme. NULL on
     *  pre-Lane-S rows (no backfill was ratified); render nothing for NULL, never invent. */
    trackingNumber?: string | null;
    /** Lane S §3: version = `item_transition_log` row count for this trip. Display-only,
     *  computed per read — never a stored column. 0 for trips predating the log (honest). */
    planVersion?: number;
    /** R-F (migration 173): set once by POST .../finalize, cleared by POST .../reopen. NULL =
     *  never finalized (the born state — no backfill). Feeds `tripCardIsPrimary`
     *  (shared/trip-primary-surface.ts) alongside the date-derived arms; never a status field. */
    finalizedAt?: string | null;
    /** Phase 2 (ledger 2026-08-31-two-surfaces-one-handoff): the trip_finals version this card is
     *  rendering — NULL when the trip has no final (the not-final state). `finalizedAt` says whether
     *  the card is dressed final; `finalVersion` says which frozen version it renders. When a final
     *  exists but `finalizedAt` is NULL the trip is being revised on the slip and the card still
     *  renders this version. */
    finalVersion?: number | null;
    /** R321 S11-1: the working plan differs from the latest final (the same fingerprint finalize
     *  compares). NULL when there is no final — nothing to be out of date against (§13). */
    finalOutOfDate?: boolean | null;
    /** §21 (migration 187): the traveler-facing trip-level Expert Note, emitted by the assembler
     *  and rendered by PlanCard as "From your expert". The PRIVATE trips.expertNotes never appears
     *  here. Absent/undefined on a pre-migration response → renders nothing (§13). */
    expertTravelerNote?: string | null;
    /**
     * D-22 (migration 302, ledger `2026-09-15-d22-dates-confirmed`) — DID ANYBODY CHOOSE THIS
     * PLAN'S WINDOW? `trips.start_date`/`end_date` are NOT NULL, so `startDate`/`endDate` above
     * have always rendered — including for a ready-made clone, whose window is the fulfilment
     * job's `new Date()` + `duration_days - 1`, and for an expert authoring build's synthetic
     * anchor. This is the one fact that tells a chosen window from a filled-in one.
     *
     * ALWAYS PRESENT AND BOOLEAN, deliberately the opposite shape from `timezone` above. An absent
     * zone means "say nothing about the zone", so omitting that key is the honest shape; here the
     * FALSE value is the load-bearing half, and an omitted key would collapse "these dates are a
     * placeholder" into "this payload predates the field". `undefined` therefore reads as the
     * pre-field case and changes nothing.
     *
     * BOOLEAN, never the timestamp: WHEN the dates were certified is nobody's business on a read
     * surface, and publishing it would invite a second reader to re-answer what
     * `planDatesAreConfirmed` (`shared/plan-dates.ts`) answers once (§18 rule 1).
     */
    datesConfirmed?: boolean;
    /** R3-23: the plan's occasion label — the catalog name for `trips.occasion_slug`; null = no occasion (A-8). */
    occasionLabel?: string | null;
    /** R5-3 (option b): the plan's stored occasion slug (`trips.occasion_slug`); null when none (A-8). */
    occasionSlug?: string | null;
  };
  changeLog: TripPlanChange[];
  metrics: TripPlanMetrics;
  optimizationDelta: unknown;
  lastOptimizedAt: Date | string | null;
  /**
   * LD 41 (ledger `2026-09-05-comparison-map-baseline-compare`) — the `itinerary_comparisons` row
   * this trip's optimization came from, so the slip can link BACK to the review board (which stays
   * revisitable: adopt-finalize-conform D-4 removed the losing-variant discard).
   *
   * PRESENT ONLY WHEN A COMPARISON EXISTS. The key is OMITTED — never null-filled — for a trip
   * that was never optimized, so a reader cannot mistake "there is no board" for "the board has no
   * id" (§13). Sourced from the SAME comparison row `lastOptimizedAt` is read off; no second
   * query, and no client-side lookup of the user's comparisons.
   */
  lastComparisonId?: string;
  /** Step 6: the frozen final's card meta (`@shared/trip-card-final`) — the card render only. */
  finalCard?: import("./trip-card-final").FinalCardMeta;
  /**
   * Row 185 J6: the frozen flight anchors and airport-leg fact (`readFinalAirportLeg`).
   * The Trip Card's final render, and only for the trip owner. Omitted on the live render,
   * for a final that predates the keys, when the read is absent, and for every other viewer.
   * Flight data — never on a public page (`@shared/airport-leg`).
   */
  finalAirportLeg?: import("./trip-card-final").FinalAirportLeg;
  /**
   * Row 185 J5. The Trip Card's on-trip map (`projectOnTripMap`): today's confirmed stops
   * from stored non-Google coordinates, the chosen stay anchor, and the current leg's leave-by.
   * Present only on the card render (`render: "final"`). No sentences.
   */
  onTripMap?: import("./on-trip-map").OnTripMap;
  stats: TripPlanStats;
}

/**
 * Producer-native plan-level figures, passed through **RAW** — the same LEGACY ALIAS precedent as
 * `name`/`time`/`dayNum` above. `itinerary_variants.total_cost` is a SQL decimal, so the row value
 * is a string like `"1240.50"`; parsing it to a number would silently change every pre-envelope
 * consumer's rendering (`"$1240.50"` → `"$1240.5"`). New consumers should parse defensively.
 * Absent on producers that have no plan-level figures.
 */
export interface TripPlanSourceFigures {
  /** RAW as stored (decimal string on `itinerary_variants`). */
  totalCost: string | number | null;
  optimizationScore: number | null;
}

/** `full` — owner / delivered traveler / assigned expert / admin. */
export interface FullTripPlan {
  redactionLevel: "full";
  meta: TripPlanMeta;
  days: TripPlanDay[];
  /**
   * Items whose `day_number` is NULL. The R3 Ideas column reads this list (`r3Ideas`).
   * Empty when every item sits on a day. The variant snapshot producer omits it.
   */
  ideas?: TripPlanActivity[];
  /**
   * Flat leg list (§3). The trip producer emits exactly the legs placed on `days[].transports`; the
   * variant producer emits EVERY leg row of the snapshot (a leg whose day carries no items is still
   * part of the plan's transport totals), so `legs` is a superset of the day-placed legs there.
   */
  legs: TripPlanLeg[];
  /** Trip-level expert note (`trips.expertNotes`); null when the expert wrote none. */
  tripNote: string | null;
  budget: TripPlanBudget | null;
  /**
   * NULLABLE (widened by L3b′): the change log is tripId-scoped, so a variant-produced plan with no
   * linked trip (`itinerary_comparisons.trip_id` null) has no log to point at. Null rather than a
   * reference to an endpoint that cannot answer.
   */
  changeLogRef: TripPlanChangeLogRef | null;
  /** OPTIONAL (L3b′, additive) — see `TripPlanSourceFigures`. */
  sourceFigures?: TripPlanSourceFigures | null;
  /**
   * ADDITIVE (Lane 1 W4 / H2) — EVERY real `service_bookings` row on this trip, whether or not a
   * plan item points at it. The per-item `activity.booking` covers items that ARE linked; this list
   * is why the field exists at all: a booking made before the item↔booking key existed, or bought
   * outside the plan entirely, would otherwise be invisible on the Trip Card — which is H2 itself
   * ("purchases never reach the plan"). Emitted only by the TRIP producer at `full`; absent
   * elsewhere, so every pre-existing consumer is unaffected.
   */
  bookings?: TripPlanBooking[];
  /**
   * ADDITIVE (Slip dispatch §4, Spec A) — the last 20 `item_transition_log` rows for this trip,
   * newest first (the slip's diary footer). Emitted by the TRIP producer at `full` ONLY: this is
   * the OWNER'S diary — `teaser`/`preview` never carry it, and the share view (which strips the
   * transition-log footer per the dispatch's share delta) must not render it. Absent key (not
   * null) on producers/levels that don't emit it, so pre-existing consumers are unaffected.
   */
  recentTransitions?: TripPlanTransition[];
  /**
   * Smoke 5 item 5 (ledger `2026-10-03-smoke5-fixes`) — present only when TRUE: this read's
   * coordinate backfill stopped at its per-request cap with locatable items it never tried.
   */
  coordinatesPending?: true;
  plancard: TripPlanPlancardExtras;
}

/**
 * The `full` plan as produced by the VARIANT adapter (`assembleTripPlanFromVariant`).
 *
 * It is the same §3 envelope, minus the `plancard` block — and that is deliberate, not a gap: the
 * `plancard` extras are the pre-envelope `/api/trips/:tripId/plancard` route contract (explicitly
 * "NOT part of the §3 envelope" above), and a variant snapshot has no trip role, no change log and
 * no `trips` row to fill them with. §13 says omit what you cannot honestly supply rather than invent
 * a `tripRole` or an empty `trip` block. Every §3 field — `meta`/`days`/`legs`/`tripNote`/`budget`/
 * `changeLogRef` — is present, so a consumer written against the envelope renders both producers.
 */
export type VariantFullTripPlan = Omit<FullTripPlan, "plancard">;

/** A `teaser` day: day + title ONLY — the §10 `redactTemplateContent` shape. */
export interface TeaserTripPlanDay {
  dayNumber: number;
  title: string | null;
}

/**
 * `teaser` — the store lane. Day + title only: NO activities array, no legs, no vendor contact,
 * no confirmation numbers, no notes, no budget. The itinerary body is the paid product.
 */
export interface TeaserTripPlan {
  redactionLevel: "teaser";
  meta: TripPlanMeta;
  days: TeaserTripPlanDay[];
}

/** `preview` — Direct/OG link cards. Meta only: NO itinerary body of any kind. */
export interface PreviewTripPlan {
  redactionLevel: "preview";
  meta: TripPlanMeta;
}

/**
 * `social` — the §17 story/carousel pack. TYPE-DEFINED ONLY in v1 (no renderer, no assembler
 * branch). Declared so the L3 payload/renderer split has a named target; the assembler refuses the
 * level rather than emit a partial pack (§13).
 */
export interface SocialTripPlan {
  redactionLevel: "social";
  meta: TripPlanMeta;
  /** Reserved for the §17 story/carousel slots — real content only, never placeholder slides. */
  slides: never[];
}

export type AnyTripPlan = FullTripPlan | TeaserTripPlan | PreviewTripPlan | SocialTripPlan;

/** Maps a redaction level to the plan shape the assembler returns for it. */
export type TripPlanFor<L extends AssembledRedactionLevel> = L extends "full"
  ? FullTripPlan
  : L extends "teaser"
    ? TeaserTripPlan
    : PreviewTripPlan;

/** Type guard — the only way to read the itinerary body off an assembled plan. */
/**
 * LD 41: the plancard's link back to the review board, as a SPREADABLE fragment.
 *
 * A comparison with an id yields `{ lastComparisonId }`; anything else — no comparison row, a row
 * with no id — yields `{}`, so the key is ABSENT rather than null. Pure, and the ONE place the
 * decision is made: a second `comparison?.id ?? null` at a call site would put a fake id-shaped
 * hole on the wire the day the row is missing (§13, §18 rule 1).
 */
export function planComparisonRef(
  comparison: { id?: string | null } | null | undefined,
): { lastComparisonId?: string } {
  const id = comparison?.id;
  return typeof id === "string" && id.length > 0 ? { lastComparisonId: id } : {};
}

export function isFullTripPlan(plan: AnyTripPlan): plan is FullTripPlan {
  return plan.redactionLevel === "full";
}

/**
 * Chauffeured modes — a ride someone else drives. §18's mode-aware primary action and the §16
 * `bookVia` marker both key off this set: a chauffeured leg that is not really booked must route
 * through the booking-agent rail, never a raw affiliate deep link.
 */
export const CHAUFFEURED_MODES: readonly string[] = [
  "taxi",
  "rideshare",
  "private_driver",
  "car_service",
  "chauffeur",
];

export function isChauffeuredMode(mode: string | null | undefined): boolean {
  return !!mode && CHAUFFEURED_MODES.includes(mode.toLowerCase());
}

/** R-ay: an author's tip is at most this many characters (app-enforced; no DB CHECK). Read by the
 *  leg PATCH schema and by the Workstation's `LegRow` counter (R322) — one number (§18 rule 1). */
export const AUTHOR_TIP_MAX_CHARS = 140;

/**
 * The mode picker's option set for ONE leg (moved here from the Workstation, work plan L1-10, so the
 * Workstation picker and `GET /api/trips/:tripId/transport-legs/review` read ONE rule — §18 rule 1).
 * It unions the leg's own engine recommendation and alternatives (valid against the server's
 * SELECTABLE_TRANSPORT_MODES, derived from the same destination-profile data) with the chauffeured
 * modes, plus the leg's current pick, sorted. Never a hand-typed full vocabulary.
 */
export function legModeOptions(leg: {
  recommendedMode: string;
  alternativeModes?: ReadonlyArray<{ mode: string }> | null;
  userSelectedMode?: string | null;
}): string[] {
  const set = new Set<string>();
  set.add(leg.recommendedMode);
  (leg.alternativeModes ?? []).forEach((a) => set.add(a.mode));
  CHAUFFEURED_MODES.forEach((m) => set.add(m));
  if (leg.userSelectedMode) set.add(leg.userSelectedMode);
  return Array.from(set).sort();
}
