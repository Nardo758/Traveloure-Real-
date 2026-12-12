/**
 * TripPlan assembler — the ONE server-side home of the circulating plan object, with one adapter per
 * PRODUCER (§3 "producers normalize INTO TripPlan"):
 *
 *   • `assembleTripPlan(tripId, level)`            — `trips` + `itinerary_items` (+ the selected
 *     variant's legs, + the trip's own expert-CONFIRMED `transport_legs` (§18 L4), + the
 *     `generated_itineraries` JSON fallback). LIVE by reference. Consumed by
 *     `GET /api/trips/:tripId/plancard` (L3a).
 *   • `assembleTripPlanFromVariant(variantId, …)`  — `itinerary_variants` +
 *     `itinerary_variant_items` + `transport_legs`. A SNAPSHOT: it never reads the live trip.
 *     Consumed by the itinerary-share / OG family, which is keyed on `shared_itineraries.variantId`
 *     (L3b′).
 *
 * Governing contract: `docs/EXECUTION_MAP.md` §3 + CLAUDE.md §18. This service formalizes the
 * assembly that previously lived inline in `GET /api/trips/:tripId/plancard` and in the
 * itinerary-share handlers. Both producers emit the same envelope, so a renderer written against
 * TripPlan renders either home; shared internals (leg builder, booking resolution, day labels) exist
 * ONCE so the two cannot drift.
 *
 * ── WHAT THIS SERVICE DOES NOT DO: AUTHORIZATION ──────────────────────────────────────────────
 * The redaction level is the CHANNEL contract, not an auth check. Callers MUST gate access
 * themselves (the plancard route's `getTripRole` / assigned-expert / author checks are unchanged and
 * remain authoritative). Passing `'full'` does not grant `full` — it only says "this surface renders
 * the full body". Never call with `'full'` from an unauthenticated surface.
 *
 * ── INVARIANTS ────────────────────────────────────────────────────────────────────────────────
 * §18 L4 — a trip-scoped transport leg reaches this object ONLY in `proposal_status='confirmed'`.
 *        Engine `proposed` legs are never read here, so no traveler surface can render a machine
 *        proposal (the D1a born-approved lesson). Variant-scoped legs are unaffected.
 * §13 — never fabricate. Absent vendor phone / confirmation number / meeting point / expert note /
 *        transport leg / booking stays `null` (or the array stays empty). The
 *        `generated_itineraries` adapter has no vendor linkage at all, so it emits those fields
 *        `null` and says so in comments — a capability gap, not a placeholder.
 * §14 — every value is derived from server-side rows. This service takes no request body and no
 *        client-supplied amount or identity.
 * §16 — a leg NEVER carries an affiliate/deep-link URL. Chauffeured-but-unbooked legs are marked
 *        `bookVia: 'agent-rail'` so the CTA routes through the in-platform booking-agent rail.
 */

import { isMealOnYourOwn } from "@shared/ready-made-stop-rules";
import { occasionLabelForPlan } from "./occasion-label.service";
import { resolvePlanBookingPaths, readFrozenBookingPaths } from "./booking-path.service";
import type { BookingPath } from "@shared/booking-path";
import { legIsRouted, routedFactsOf, selectPlanLegs } from "./routing/plan-legs";
import { legOptionsChecked, routedLegOptions } from "@shared/leg-options";
import { tripGetsRoutedLegs } from "./routing/plan-routed-legs.service";
import { readFinalAirportLeg, readFinalCardMeta } from "@shared/trip-card-final";
import { projectOnTripMap, type OnTripMap } from "@shared/on-trip-map";
import { chosenStayItemId } from "./stay-reroute.service";
import { coordinatesStillPending, geocodeQuery, hasItemLocation, isAreaLevelGeocode } from "./coordinate-backfill.pure";
import { isAreaOnlyLocation, rowCoordinatesTrusted } from "@shared/ai-place-text";
import { isSupplySlot } from "@shared/ai-place-text";
import { db } from "../db";
import { storage } from "../storage";
import { providerServices, serviceBookings, tripExpertAdvisors, tripTransactions } from "@shared/schema";
import { rideServiceIdsAmong } from "./ride-listings";
import { loadStopSourceDetails } from "./stop-source-details.service";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { contentOriginFor } from "@shared/content-origin";
import { plancardPartyCount } from "@shared/plan-vocabulary";
import { partitionPlanItems, planDatesAreConfirmed } from "@shared/plan-dates";
import { itemBookingLabelStatus, itemBookingStatusEntry } from "@shared/booking-visibility";
import { deriveCostFlags, deriveCostSource } from "./cost-source";
import { outOfBandFullyRefundedBookingIds } from "./out-of-band-refund.service";
import {
  TRIP_PLAN_VERSION,
  isChauffeuredMode,
  planComparisonRef,
  type AssembledRedactionLevel,
  type FullTripPlan,
  type PreviewTripPlan,
  type RedactionLevel,
  type TeaserTripPlan,
  type TripPlanActivity,
  type TripPlanActivitySource,
  type TripPlanBooking,
  type TripPlanBudget,
  type TripPlanBudgetCategory,
  type TripPlanChange,
  type TripPlanDay,
  type TripPlanExpertAttribution,
  type TripPlanFor,
  type TripPlanLeg,
  type TripPlanMeta,
  type TripPlanMetrics,
  type TripPlanPlanApproval,
  type TripPlanTransition,
  type VariantFullTripPlan,
} from "@shared/trip-plan";
import { geocodeAddress } from "../utils/geocode";
import { getTripTransportLegs } from "./trip-transport-legs.service";
import { checkoutProjectionRefusals } from "./buy-action-payload";
import { getRecentTripTransitions, getTripTransitionCount } from "./item-transition-log.service";
import { getLatestTripFinal, planContentHash } from "./trip-finalize.service";
import { isoTimestamp } from "@shared/iso-timestamp";
import { deliveredExpertNote } from "@shared/delivered-expert-note";

/**
 * Phase 2 snapshot-only render (ledger 2026-08-31-two-surfaces-one-handoff): overlay the LIVE
 * booking status of each snapshot item onto the FROZEN plan. The final freezes WHAT the plan is
 * (which stops, in what order, with what content); it must NEVER freeze booking status — a stop
 * bought after Finalize must read as booked. So the render items are the snapshot's, but each one's
 * live booking fields (`routingStatus` / `bookingId` / `bookingStatus` / confirmation / reference)
 * are taken from the CURRENT `itinerary_items` row of the same id when it still exists. A snapshot
 * item whose live row was deleted since Finalize keeps its frozen fields (it has no live booking to
 * show). The plan-defining fields (title, day, time, location, cost, notes) always stay frozen.
 */
function overlayLiveBookingStatus(snapshotItems: any[], liveItems: any[]): any[] {
  const liveById = new Map<string, any>(liveItems.map((i) => [i.id, i]));
  return snapshotItems.map((si) => {
    const live = liveById.get(si.id);
    if (!live) return si;
    return {
      ...si,
      routingStatus: live.routingStatus,
      bookingId: live.bookingId ?? null,
      bookingStatus: live.bookingStatus ?? si.bookingStatus ?? null,
      confirmationNumber: live.confirmationNumber ?? si.confirmationNumber ?? null,
      bookingReference: live.bookingReference ?? si.bookingReference ?? null,
      status: live.status ?? si.status,
    };
  });
}

/** Raised when a level is requested that v1 cannot honestly produce (`social`). */
export class TripPlanLevelUnsupportedError extends Error {
  constructor(level: string) {
    super(
      `TripPlan redaction level '${level}' is not implemented in v1 — it is type-defined only ` +
        `(docs/EXECUTION_MAP.md §3). Refusing rather than emitting a partial pack (§13).`,
    );
    this.name = "TripPlanLevelUnsupportedError";
  }
}

/** Raised when the trip row does not exist. Callers map this to their own 404. */
export class TripPlanNotFoundError extends Error {
  constructor(tripId: string) {
    super(`Trip ${tripId} not found`);
    this.name = "TripPlanNotFoundError";
  }
}

export interface AssembleTripPlanOptions {
  /**
   * The viewer, used ONLY for the legacy `plancard.tripRole` fallback (owner-vs-expert display).
   * Not an authorization input — see the header note.
   */
  viewerId?: string | null;
  /** Role already resolved by the caller's gate; passed through so auth is not duplicated here. */
  tripRole?: string | null;
  /**
   * WHICH PLAN RENDERS once a final exists (ledger `2026-09-26-slip-renders-live`; audit
   * `docs/planning/trip-slip-ui-audit.md` G3). **LIVE IS THE DEFAULT**: a caller that says nothing
   * gets the live `itinerary_items`, so no planning surface can be handed a frozen plan by omission
   * (a reopened plan's adds and edits must be visible where they are made). `"final"` is asked for
   * EXPLICITLY by the Trip Card alone, and renders the latest `trip_finals` snapshot with live
   * booking status overlaid. `finalVersion` is emitted either way.
   */
  render?: "final" | "live";
  /**
   * Row 185 J5. The on-trip map's clock. The plancard route does not pass this — a client
   * clock, and a device position, are never inputs. Tests inject it.
   */
  now?: Date;
}

// ── Display mappings (moved verbatim from plancard.routes.ts — the existing contract) ──────────

const ITEM_TYPE_MAP: Record<string, string> = {
  activity: "attraction",
  dining: "dining",
  attraction: "attraction",
  shopping: "shopping",
  transport: "transport",
  accommodation: "accommodation",
  meal: "dining",
  // The ready-made builder's "Meal on your own": a meal, with no map location (the row also carries `mealOnYourOwn`).
  meal_on_own: "dining",
  sightseeing: "attraction",
  entertainment: "attraction",
  spa: "attraction",
  tour: "attraction",
};

export function mapItemType(itemType: string | null): string {
  return ITEM_TYPE_MAP[itemType || "activity"] || "attraction";
}

const ITEM_STATUS_MAP: Record<string, string> = {
  planned: "confirmed",
  confirmed: "confirmed",
  pending: "pending",
  suggested: "suggested",
  cancelled: "pending",
};

export function mapItemStatus(status: string | null): string {
  return ITEM_STATUS_MAP[status || "planned"] || "pending";
}

export function generateDayLabel(types: string[], items: any[]): string {
  if (items.length === 0) return "Free Day";
  const firstItem = items[0]?.title || "";
  const lastItem = items[items.length - 1]?.title || "";
  if (items.length <= 2) return firstItem;
  return `${firstItem} & more`;
}

export function formatTimeAgo(date: Date | string | null): string {
  if (!date) return "recently";
  const now = new Date();
  const diff = now.getTime() - new Date(date).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}

function toNum(raw: Record<string, string>, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const v = raw[k];
    if (v != null) {
      const n = parseFloat(v);
      if (!isNaN(n)) return n;
    }
  }
  return undefined;
}

function dayDateLabel(startDate: Date, dayNum: number): string {
  const dayDate = new Date(startDate);
  dayDate.setDate(dayDate.getDate() + dayNum - 1);
  return dayDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * Machine `YYYY-MM-DD` for day N counted from a plan start date. Null without a start date — no
 * date is ever guessed (§13). Same arithmetic the itinerary-share family has always used.
 */
function dayDateIso(startDate: Date | null, dayNum: number): string | null {
  if (!startDate) return null;
  const d = new Date(startDate);
  d.setDate(d.getDate() + dayNum - 1);
  return d.toISOString().split("T")[0];
}

/**
 * The primary booking option per transport leg — shared by both producers (the booking rows hang off
 * `transport_legs.id`, so they are the LEG's own data in either data home). Drives the badge display,
 * the §3 `booked` block and the §16 `bookVia` marker.
 */
interface LegBookingInfo {
  bookingSource: "platform" | "affiliate";
  partnerName: string | null;
  isBooked: boolean;
  confirmationRef: string | null;
}

async function resolveLegBookings(legs: any[]): Promise<Record<string, LegBookingInfo>> {
  const map: Record<string, LegBookingInfo> = {};
  if (legs.length === 0) return map;
  const legIds = legs.map((l: any) => l.id).filter(Boolean);
  if (legIds.length === 0) return map;

  const bookingOpts = await storage.getBookingOptionsByLegIds(legIds);
  for (const opt of bookingOpts) {
    if (!opt.transportLegId) continue;
    if (map[opt.transportLegId]) continue;
    map[opt.transportLegId] = {
      bookingSource: opt.bookingType === "platform" ? "platform" : "affiliate",
      partnerName: opt.source !== "traveloure" ? opt.source : null,
      // A REAL booking only — "available" is not booked (§13).
      isBooked: opt.bookingStatus === "booked" || opt.bookingStatus === "confirmed",
      confirmationRef: opt.confirmationRef ?? null,
    };
  }
  return map;
}

/**
 * ONE leg builder for both producers — `transport_legs` rows are literally the same table on the trip
 * and variant paths, so there is no second mapping to drift. Producer-specific extras (the raw
 * `distanceMeters`/`energyCost`/nullable `alternativeModes` the variant snapshot passes through) are
 * spread on by the caller so this core's output stays byte-identical for the trip producer.
 *
 * §16: never carries `linked_product_url` or any other affiliate/deep-link URL — a chauffeured leg
 * that is not really booked is marked `bookVia: 'agent-rail'` and the URL stays server-side.
 */
function buildTripPlanLegCore(leg: any, booking?: LegBookingInfo | null): TripPlanLeg {
  const mode = leg.userSelectedMode || leg.recommendedMode || "walk";
  const isBooked = !!booking?.isBooked;
  // §18 L4: a TRIP-scoped leg the expert CONFIRMED is settled even when they kept the engine's
  // recommended mode (confirming never required touching `userSelectedMode`) — so it must not
  // render as an open "AI suggested" proposal on the traveler's plan. `proposalStatus` is NULL on
  // every legacy variant leg, so this is a no-op for the variant producer.
  const settled = !!leg.userSelectedMode || leg.proposalStatus === "confirmed";
  return {
    id: leg.id,
    dayNumber: leg.dayNumber,
    fromActivityId: leg.fromActivityId ?? null,
    toActivityId: leg.toActivityId ?? null,
    mode,
    durationMin: leg.estimatedDurationMinutes || 0,
    distance: leg.distanceDisplay ?? null,
    // Real booking data only — `booked` still means a REAL booked/confirmed booking option. The
    // expert's stated arrangement (migration 154) refines the pickup fields when they wrote one;
    // absent that, the leg's own origin name and a null time, never a guess (§13).
    booked: isBooked
      ? {
          pickupPoint: leg.pickupPoint ?? leg.fromName ?? null,
          pickupTime: leg.pickupTime ?? null,
          rideRef: booking?.confirmationRef ?? null,
        }
      : null,
    // §16: a chauffeured ride that is not really booked must be booked through the in-platform
    // booking-agent rail. No affiliate/deep-link URL is ever carried on this object.
    bookVia: !isBooked && isChauffeuredMode(mode) ? "agent-rail" : null,

    // legacy plancard contract
    from: leg.fromActivityId || "",
    to: leg.toActivityId || "",
    fromName: leg.fromName,
    toName: leg.toName,
    duration: leg.estimatedDurationMinutes || 0,
    cost: leg.estimatedCostUsd || 0,
    line: null,
    status: settled ? "confirmed" : "suggested",
    suggestedBy: settled ? null : "ai",
    bookingSource: booking?.bookingSource ?? null,
    partnerName: booking?.partnerName ?? null,
    legOrder: leg.legOrder,
    recommendedMode: leg.recommendedMode,
    userSelectedMode: leg.userSelectedMode ?? null,
    alternativeModes: leg.alternativeModes ?? [],
    fromLat: leg.fromLat,
    fromLng: leg.fromLng,
    toLat: leg.toLat,
    toLng: leg.toLng,
    distanceDisplay: leg.distanceDisplay,
    estimatedDurationMinutes: leg.estimatedDurationMinutes,
    estimatedCostUsd: leg.estimatedCostUsd ?? null,

    // ADDITIVE, PRESENT-ONLY-WHEN-REAL (§13): the expert's stated pickup arrangement. A leg with
    // neither field written — which is EVERY legacy variant leg — carries neither key, so existing
    // producers' output is unchanged key-for-key.
    ...(leg.pickupPoint || leg.pickupTime
      ? { pickupPoint: leg.pickupPoint ?? null, pickupTime: leg.pickupTime ?? null }
      : {}),
    // Step 9a (ledger `2026-10-07-step9a-routing-engine`): present only on an engine leg.
    ...(routedFactsOf(leg) ? { routed: routedFactsOf(leg)! } : {}),
    // LG-1 item 4 (LD 65; ledger `2026-10-17-lg1-leg-options-provenance`): the same provenance at the top of the leg,
    // so every surface that projects legs (share, Trip Card) can keep it with two named keys. Engine legs only.
    ...(routedFactsOf(leg) ? { source: routedFactsOf(leg)!.provenance.source, checkedAt: routedFactsOf(leg)!.provenance.checkedAt } : {}),
    // Step 9c (ledger `2026-10-07-step9c-leg-options`): an engine leg's mode options, current first.
    ...(routedFactsOf(leg) && routedLegOptions(leg) ? { routedOptions: routedLegOptions(leg)! } : {}),
    ...(routedFactsOf(leg) && legOptionsChecked(leg.alternativeModes) ? { routedOptionsChecked: true as const } : {}),
  };
}

/**
 * Resolve-on-write: populate latitude/longitude for itinerary items that lack them, once, via the
 * single server geocode path, and persist back to the row so subsequent reads use the stored value.
 * Bounded per request so a cold trip can't stall the response; safe to fail (the map simply omits a
 * pin without coordinates). The PlanCard client never geocodes — pins read these columns.
 *
 * Only runs for levels that actually emit coordinates (`full`); `teaser`/`preview` carry no pins,
 * so they must not trigger geocode spend or writes.
 *
 * Exported (WORKSTATION_LOCATION_MAP_SPEC Part A item 5 — "one resolver, not three"): the
 * Workstation's own item list (`GET /api/trips/:tripId/itinerary-items`, server/routes.ts) reuses
 * this SAME function rather than re-implementing a second backfill, so an item added without
 * coordinates (e.g. a DMO pick whose source row carries none) gets pinned on the expert's own
 * canvas map exactly as it already does on the traveler-facing PlanCard.
 */
export async function resolveMissingItemCoordinates(
  items: Array<{ id: string; title?: string | null; origin?: string | null; latitude: any; longitude: any; locationName: any; locationAddress: any }>,
  destination: string | null | undefined,
): Promise<boolean> {
  const MAX_PER_REQUEST = 12;
  let resolved = 0;
  const attempted = new Set<string>();
  for (const item of items) {
    if (resolved >= MAX_PER_REQUEST) break;
    if (item.latitude != null && item.longitude != null) continue;
    // §13: an item with NO location of its own must never geocode to the bare city centre and
    // persist that as if it were the item's location. Require at least one item-level component
    // (locationName OR locationAddress) before geocoding at all; `destination` is only a
    // disambiguation SUFFIX on top of a real item-level address, never the sole address. An item
    // with no location stays un-pinned — the honest state.
    if (!hasItemLocation(item)) continue;
    // Ledger `2026-10-03-no-ward-pins` (smoke 7): an AI row whose only location is an AREA never
    // gets a row coordinate — its pin, if any, is Google's location fact (LD 57), read at the DTO.
    // P0-b item 4 (ledger `2026-10-11-p0b-routing-follow-ups`): it is never geocoded, so it counts as
    // tried — otherwise `coordinatesPending` stays true forever for a row nothing will ever resolve.
    if (!rowCoordinatesTrusted(item)) attempted.add(item.id);
    if (!rowCoordinatesTrusted(item)) continue;
    // Ledger `2026-10-03-no-ward-pins`: an area-only location is led by the item's title, and a
    // result Google marks as an AREA is refused — never a ward or city centroid as the stop's pin.
    const address = geocodeQuery(item, destination, isAreaOnlyLocation);
    if (!address) continue;
    attempted.add(item.id);
    try {
      const geo = await geocodeAddress(address);
      if (!geo || isAreaLevelGeocode(geo)) continue;
      const lat = geo.lat.toString();
      const lng = geo.lng.toString();
      await storage.updateItineraryItemCoordinates(item.id, lat, lng);
      // Reflect in the in-memory row so this same response carries the pin.
      item.latitude = lat;
      item.longitude = lng;
      resolved++;
    } catch {
      // best-effort; leave this item un-pinned
    }
  }
  return coordinatesStillPending(items, attempted);
}

/**
 * Activity origin (§3 `source`). HONEST derivation only:
 *   • `expert`   — the expert authored/suggested the item (`suggested_by = 'expert'`).
 *   • `platform` — everything else (traveler-added, AI-optimizer-added, or a linked platform
 *                  `provider_services` row). Trips are platform-origin content in the central
 *                  taxonomy.
 * `affiliate` / `sourced-derived` are NOT derivable in v1 — `itinerary_items` carries no affiliate
 * product link and no DMO lineage column — so they are never emitted (§13).
 */
function activitySource(item: { suggestedBy?: string | null }): TripPlanActivitySource {
  return (item.suggestedBy || "").toLowerCase() === "expert" ? "expert" : "platform";
}

/** Provider-canonical Maps link. Derived from a REAL `googlePlaceId`; null without one. */
function placeMapsUrl(googlePlaceId: string | null | undefined): string | null {
  if (!googlePlaceId) return null;
  return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(googlePlaceId)}`;
}

/**
 * Expert attribution for `meta.deliveredBy`: the accepted advisory assignment (the expert who is
 * actually working the trip). Returns null when no real user row backs it — never a name
 * placeholder (§13).
 *
 * The `trips.expertId` FALLBACK IS GONE (ledger `2026-09-15-d36-d39-completion-declared`, §18c
 * housekeeping). Punchlist V-33 established that NO code path under `server/` writes that column,
 * so a fallback onto it could never resolve — it was dead code wearing the shape of a second
 * attribution source. `trip_expert_advisors` (one author, `upsertTripAdvisorRow`) is the only
 * place a trip's expert lives; the column itself stays declared in `shared/schema.ts`, unread.
 */
export async function resolveDeliveredBy(tripId: string): Promise<TripPlanExpertAttribution | null> {
  const advisorRows = await db
    .select({ localExpertId: tripExpertAdvisors.localExpertId })
    .from(tripExpertAdvisors)
    .where(and(eq(tripExpertAdvisors.tripId, tripId), eq(tripExpertAdvisors.status, "accepted")))
    .orderBy(desc(tripExpertAdvisors.assignedAt))
    .limit(1);

  const expertId = advisorRows.length > 0 ? advisorRows[0].localExpertId : null;
  if (!expertId) return null;

  const expert = await storage.getUser(expertId);
  if (!expert) return null;
  // B3 ruling 1 (read): a seed-sourced or not-approved expert is never named on a plan — the
  // advisor list drops the same accounts (`publicExpertSql`, one predicate).
  const form = await db.execute(sql`SELECT status FROM local_expert_forms WHERE user_id = ${expertId} LIMIT 1`);
  const { isPublicExpertAccount } = await import("./expert-routability");
  if (!isPublicExpertAccount({ applicationStatus: (form.rows?.[0] as any)?.status ?? null, email: expert.email, isTest: expert.isTest ?? null })) return null;

  const name = [expert.firstName, expert.lastName].filter(Boolean).join(" ").trim();
  return {
    expertId,
    name: name.length > 0 ? name : null,
    avatar: expert.profileImageUrl ?? null,
  };
}

/**
 * The delivery handshake (migration 164, QA_PUNCH_LIST W2-A items 11+13). Reads the same
 * accepted-advisor row `resolveDeliveredBy` prefers (most recently assigned, `status='accepted'`)
 * — one advisor row per (trip, expert) by the `uniqueTripExpert` index, so this is unambiguous
 * for the common single-advisor case. `null` when the trip has no accepted advisor at all
 * (self-planned or still-pending) — the Trip Card banner must never guess a handshake state that
 * doesn't exist.
 */
async function resolvePlanApproval(tripId: string): Promise<TripPlanPlanApproval | null> {
  const [row] = await db
    .select({
      workspaceStatus: tripExpertAdvisors.workspaceStatus,
      planApprovalStatus: tripExpertAdvisors.planApprovalStatus,
      planApprovedAt: tripExpertAdvisors.planApprovedAt,
      planReviewNote: tripExpertAdvisors.planReviewNote,
    })
    .from(tripExpertAdvisors)
    .where(and(eq(tripExpertAdvisors.tripId, tripId), eq(tripExpertAdvisors.status, "accepted")))
    .orderBy(desc(tripExpertAdvisors.assignedAt))
    .limit(1);

  if (!row) return null;
  return {
    workspaceStatus: row.workspaceStatus ?? null,
    status: (row.planApprovalStatus as "approved" | "changes_requested" | null) ?? null,
    approvedAt: isoTimestamp(row.planApprovedAt),
    reviewNote: row.planReviewNote ?? null,
  };
}

/**
 * Budget (§3). `planned` is the trip's own budget column; `spentBreakdown` is REAL paid
 * `trip_transactions` grouped by category. No transactions ⇒ empty array (never a projected or
 * estimated spend — §13). Single platform currency today (CLAUDE.md §10 Currency); multi-currency
 * is Stage-2 and deliberately not modelled here.
 */
async function resolveBudget(
  tripId: string,
  rawBudget: string | number | null | undefined,
): Promise<TripPlanBudget | null> {
  const planned = rawBudget != null ? parseFloat(String(rawBudget)) : null;

  const rows = await db
    .select({
      category: tripTransactions.category,
      total: sql<string>`SUM(${tripTransactions.amount})`,
    })
    .from(tripTransactions)
    .where(and(eq(tripTransactions.tripId, tripId), eq(tripTransactions.status, "paid")))
    .groupBy(tripTransactions.category);

  const spentBreakdown: TripPlanBudgetCategory[] = rows
    .map((r) => ({
      category: r.category ?? "other",
      amount: parseFloat(String(r.total ?? "0")),
    }))
    .filter((c) => !isNaN(c.amount));

  if ((planned == null || isNaN(planned)) && spentBreakdown.length === 0) return null;
  return {
    currency: "USD",
    planned: planned != null && !isNaN(planned) ? planned : null,
    spentBreakdown,
  };
}

/**
 * Every REAL `service_bookings` row on this trip (Lane 1 W4 / H2 — "purchases reach the plan").
 *
 * Read ONCE per assembly and used twice: to attach `activity.booking` where an item's
 * `booking_id` points at one, and to emit the whole list as `plan.bookings` so a booking with no
 * linked item still renders (a booking made before the migration-159 key existed, or bought
 * outside the plan). `service_name` is joined off `provider_services` — LEFT, because a
 * transport-commerce booking legitimately carries a NULL `service_id` (CLAUDE.md "Service Model"
 * exception) and must still appear rather than be silently dropped.
 *
 * §13: nothing here is derived or inferred — an absent booking is an absent key, never a
 * "probably booked" flag. §14: no request input reaches this query; it is keyed on the tripId the
 * caller already authorized.
 */
async function resolveTripBookings(tripId: string): Promise<TripPlanBooking[]> {
  const rows = await db
    .select({
      id: serviceBookings.id,
      serviceId: serviceBookings.serviceId,
      status: serviceBookings.status,
      totalAmount: serviceBookings.totalAmount,
      serviceName: providerServices.serviceName,
    })
    .from(serviceBookings)
    .leftJoin(providerServices, eq(serviceBookings.serviceId, providerServices.id))
    .where(eq(serviceBookings.tripId, tripId))
    .orderBy(desc(serviceBookings.createdAt));

  // R163 (ledger `2026-09-27-dashboard-refund-reads-refunded`): a refund issued from the Stripe
  // dashboard changes no status; the ONE refund reconciliation rule decides whether it covered the
  // booking's whole share, and only then does the DTO carry `refundedOutOfBand` (§13 — present only
  // when true; `status` is left exactly as the row holds it).
  const refundedOutOfBand = await outOfBandFullyRefundedBookingIds(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    serviceId: r.serviceId ?? null,
    status: r.status ?? null,
    serviceName: r.serviceName ?? null,
    totalAmount: r.totalAmount != null ? String(r.totalAmount) : null,
    ...(refundedOutOfBand.has(r.id) ? { refundedOutOfBand: true as const } : {}),
  }));
}

/**
 * R145 (ledger `2026-09-27-refunded-item-status`) — the ONE place an item's linked booking is
 * turned into its booked-or-not presentation (§18 rule 1). A booking that COUNTS AS BOOKED is
 * `booking` (the booked state every surface reads); any other is `endedBooking`, so the item says
 * what happened instead of reading "Booked". No booking ⇒ neither key. Read-side only: no row is
 * written and no money path moves.
 *
 * R154 (ledger `2026-09-27-booking-status-vocabulary`): "counts as booked" is no longer "not CLOSED"
 * but the ONE shared vocabulary `itemBookingStatusEntry` (shared/booking-visibility.ts). So
 * `payment_pending`, `failed` and `expired` ride `endedBooking` beside `cancelled` / `refunded` —
 * the key now means "a linked booking that is not the booked state", and NO new DTO key was added —
 * while `disputed` stays `booking` (it is a real, paid booking) and the client reads its status to
 * say "Under review", never "Booked".
 */
export function linkedBookingFields(
  b: TripPlanBooking | undefined,
): { booking?: TripPlanBooking; endedBooking?: TripPlanBooking } {
  if (!b) return {};
  // R163: the status a label reads — a dashboard refund that covered the whole share reads `refunded`.
  return itemBookingStatusEntry(itemBookingLabelStatus(b)).countsAsBooked ? { booking: b } : { endedBooking: b };
}

/** Meeting points for items linked to a platform service. Bulk-read once per assembly. */
/**
 * Row 280c: the RSVP-by day for the trip's invite anchor item. The anchor is the item on this trip whose
 * user_experience is the event of an invite bound to this trip (`event_invites.plan_trip_id`); the first such
 * item by creation when there are several. Absent when the event has no rsvp_by. A failed read returns an
 * empty map and never fails the plan read (§15b).
 */
async function resolveInviteAnchorRsvpBy(tripId: string): Promise<Map<string, string>> {
  try {
    const result = await db.execute(sql`
      SELECT DISTINCT ON (ii.user_experience_id)
             ii.id AS item_id, to_char(e.rsvp_by, 'YYYY-MM-DD') AS rsvp_by
        FROM event_invites i
        JOIN user_experiences e ON e.id = i.experience_id
        JOIN itinerary_items ii ON ii.trip_id = i.plan_trip_id AND ii.user_experience_id = i.experience_id
       WHERE i.plan_trip_id = ${tripId}
       ORDER BY ii.user_experience_id, ii.created_at ASC NULLS LAST, ii.id ASC
    `);
    const out = new Map<string, string>();
    for (const row of result.rows as Array<{ item_id: string; rsvp_by: string | null }>) {
      if (row.rsvp_by) out.set(row.item_id, row.rsvp_by);
    }
    return out;
  } catch (err) {
    console.warn("[trip-plan] invite anchor rsvp_by read failed (non-fatal):", (err as any)?.message);
    return new Map();
  }
}

async function resolveMeetingPoints(serviceIds: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  if (serviceIds.length === 0) return out;
  const rows = await db
    .select({ id: providerServices.id, meetingPoint: providerServices.meetingPoint })
    .from(providerServices)
    .where(inArray(providerServices.id, serviceIds));
  for (const row of rows) out[row.id] = row.meetingPoint ?? null;
  return out;
}

// ── The assembler ─────────────────────────────────────────────────────────────────────────────

export async function assembleTripPlan(
  tripId: string,
  level: "full",
  options?: AssembleTripPlanOptions,
): Promise<FullTripPlan>;
export async function assembleTripPlan(
  tripId: string,
  level: "teaser",
  options?: AssembleTripPlanOptions,
): Promise<TeaserTripPlan>;
export async function assembleTripPlan(
  tripId: string,
  level: "preview",
  options?: AssembleTripPlanOptions,
): Promise<PreviewTripPlan>;
export async function assembleTripPlan<L extends AssembledRedactionLevel>(
  tripId: string,
  level: L,
  options?: AssembleTripPlanOptions,
): Promise<TripPlanFor<L>>;
export async function assembleTripPlan(
  tripId: string,
  level: RedactionLevel,
  options: AssembleTripPlanOptions = {},
): Promise<FullTripPlan | TeaserTripPlan | PreviewTripPlan> {
  if (level === "social") throw new TripPlanLevelUnsupportedError(level);

  const trip = await storage.getTrip(tripId);
  if (!trip) throw new TripPlanNotFoundError(tripId);

  const startDate = trip.startDate ? new Date(trip.startDate) : new Date();
  // R5-5 (round 5, ledger `2026-11-09-round5-fixes`; LD 30): a day has a calendar date only once the plan's dates are
  // confirmed. Until then its days are "Day 1", "Day 2"… — a placeholder window is never a date (`date` "" and
  // `dateIso` null, the same shape a plan with no start date already has).
  const dayDateStart: Date | null = planDatesAreConfirmed((trip as any).datesConfirmedAt) ? startDate : null;
  const deliveredBy = await resolveDeliveredBy(tripId);
  const planApproval = await resolvePlanApproval(tripId);

  const baseMeta = (dayCount: number): TripPlanMeta => ({
    tripPlanVersion: TRIP_PLAN_VERSION,
    // LIVE-by-reference producer: re-assembling always reflects the current trip (contrast the
    // variant adapter below, which is a snapshot).
    sourceRef: { kind: "trip", id: trip.id },
    tripId: trip.id,
    title: trip.title ?? null,
    // CAPABILITY GAP (§13): `trips` has no description column, so this producer has none to give.
    description: null,
    destination: trip.destination ?? null,
    dates: {
      start: trip.startDate != null ? String(trip.startDate) : null,
      end: trip.endDate != null ? String(trip.endDate) : null,
    },
    status: trip.status ?? null,
    // Single source of truth for origin — a trip is platform-originated content.
    origin: contentOriginFor("trip"),
    deliveredBy,
    planApproval,
    dayCount,
    // No trip-level hero-image column exists; emitted null rather than invented (§13).
    heroImageUrl: null,
  });

  // ── preview: meta ONLY. No itinerary body of any kind, so nothing below is read. ──────────
  if (level === "preview") {
    const dayCount = await countTripDays(tripId);
    return { redactionLevel: "preview", meta: baseMeta(dayCount) };
  }

  let items = await storage.getItineraryItems(tripId);

  // ── teaser: day + title ONLY (the §10 redactTemplateContent posture). ─────────────────────
  // Items are read solely to derive the day list + day headline; NO activity is emitted.
  if (level === "teaser") {
    const dayNumbers = Array.from(
      new Set(items.map((i) => i.dayNumber).filter((d): d is number => typeof d === "number")),
    ).sort((a, b) => a - b);
    let days = dayNumbers.map((dayNum) => {
      const dayItems = items.filter((i) => i.dayNumber === dayNum);
      const types = dayItems.map((i) => i.itemType || "activity");
      return { dayNumber: dayNum, title: generateDayLabel(types, dayItems) };
    });

    if (days.length === 0 && items.length === 0) {
      // generated_itineraries adapter (no structured rows yet) — same day+title redaction.
      // An idea-only plan (every day_number NULL) is not empty: it must not grow generated days.
      const genItinerary = await storage.getGeneratedItineraryByTripId(tripId);
      const genDays = ((genItinerary?.itineraryData as any)?.days ?? []) as any[];
      days = genDays.map((d: any, idx: number) => ({
        dayNumber: d?.day || idx + 1,
        title: d?.title ?? d?.theme ?? null,
      }));
    }

    return { redactionLevel: "teaser", meta: baseMeta(days.length), days };
  }

  // ── full ──────────────────────────────────────────────────────────────────────────────────

  // ── Phase 2 snapshot-only render (ledger 2026-08-31-two-surfaces-one-handoff) ──────────────
  // When the trip has a latest final, the Trip Card renders that FROZEN plan (the final's items) —
  // whether the trip is currently finalized OR reopened — with LIVE booking status overlaid per
  // item (overlayLiveBookingStatus). `finalizedAt` drives only the client chip (Final · vN vs
  // "being revised"), never which version renders. `finalVersion` is emitted on the plancard below.
  //
  // NOT-FINAL is INTERIM behavior (decision-maker correction, 2026-08-31): a trip with NO final
  // still renders its live plan here today, but the ruled end state is that the Trip Card does NOT
  // exist before Make final — `/trip/:id` with no final must render the honest notice ("Not final
  // yet — your plan is on the slip" + one action to /plans/:tripId), NOT a live planning render.
  // That flip lands in PHASE 3 with the trip-details bolt-on deletion pass (stripping the planning
  // tools first, then leaving the notice-only page) — it is deliberately NOT done here to avoid a
  // half-stripped page. Do not treat this live-render branch as final behavior.
  const latestFinal = await getLatestTripFinal(tripId);
  // R321 S11-1: does the WORKING plan differ from the latest final? The SAME fingerprint finalize
  // compares (planContentHash, §18 rule 1), over the live rows before any snapshot overlay. Null
  // when there is no final — there is nothing to be out of date against (§13).
  const finalOutOfDate = latestFinal ? planContentHash(trip as any, items as any[]) !== latestFinal.contentHash : null;
  // R3-23: the plan header's occasion label — the catalog name for `trips.occasion_slug`.
  const occasionLabel = await occasionLabelForPlan((trip as any).occasionSlug ?? null).catch(() => null);
  // PS-4 (a), ledger `2026-11-02-ps4-entry-carry-forward`: was this plan drafted from a member's saved occasion?
  // Read only while its dates are unconfirmed — that is the one case the slip asks "Keep {date}?". Present only
  // when true (§13); a failed read says nothing.
  let fromOccasionDraft = false;
  if (!planDatesAreConfirmed((trip as any).datesConfirmedAt)) {
    try {
      const r = await db.execute(sql`SELECT 1 FROM occasion_drafts WHERE trip_id = ${tripId} LIMIT 1`);
      fromOccasionDraft = (r.rows?.length ?? 0) > 0;
    } catch {
      fromOccasionDraft = false;
    }
  }
  // Only an explicit `render: "final"` (the Trip Card) gets the snapshot; the default is live.
  const renderingSnapshot = latestFinal != null && options.render === "final";
  if (renderingSnapshot) {
    items = overlayLiveBookingStatus(((latestFinal!.snapshot as any)?.items ?? []) as any[], items);
  }

  // Resolve-on-write: fill + persist any missing pin coordinates via the single server geocode
  // path, so the client never geocodes. Skipped when rendering a snapshot — the frozen items
  // already carry the coordinates resolved at Finalize, and a snapshot render must not write live
  // rows.
  // Smoke 5 item 5: whether the backfill's per-request cap left locatable items for a later read.
  const coordinatesPending = !renderingSnapshot ? await resolveMissingItemCoordinates(items as any, trip.destination) : false;

  const comparison = await storage.getItineraryComparisonByTripId(tripId);

  let variantMetrics: any[] = [];

  if (comparison) {
    const variantId = comparison.selectedVariantId;
    let variant;
    if (variantId) {
      variant = await storage.getItineraryVariantById(variantId);
    }
    if (!variant) {
      variant = await storage.getFirstVariantByComparisonId(comparison.id);
    }
    if (variant) {
      // P0-b item 3 (ledger `2026-10-11-p0b-routing-follow-ups`): a version's legs are NOT the plan's legs
      // and no longer reach the plan payload — the plan shows its own trip-scoped legs only. The engine
      // still seeds its memo from the run's version legs on apply (`computePlanLegs`), untouched here.
      variantMetrics = await storage.getVariantMetricsAllByVariantId(variant.id);
    }
  }

  // ── §18 L4: trip-scoped legs ──────────────────────────────────────────────────────────────
  // The Workstation's `proposed` legs are machine output the expert has not approved and never reach
  // a traveler (the D1a born-approved lesson applied to machine transport); the editor reads them
  // through its own endpoint.
  // Step 9a rulings 3 and 5 (ledger `2026-10-07-step9a-routing-engine`): ONE read rule, `selectPlanLegs`,
  // over the plan's `planGetsRoutedLegs` answer. Confirmed legs always (and they win per pair); engine
  // legs only on a qualifying plan; the Workstation's other proposals never; variant legs hidden on a
  // free plan (not deleted). The proposal read below feeds that rule and nothing else.
  const legSelection = selectPlanLegs({
    qualifies: await tripGetsRoutedLegs(tripId),
    tripLegs: await getTripTransportLegs(tripId, { includeProposed: true }),
    // P0-b item 3: no version legs are offered to the read rule, so none can reach the payload.
    variantLegs: [],
  });
  const tripLegs = legSelection.tripLegs;

  // transportLegId → primary booking option (badge display + the §3 `booked` block). Booking rows
  // hang off `transport_legs.id`, so trip-scoped legs resolve through the same shared helper.
  const legBookingMap = await resolveLegBookings([...tripLegs]);

  const changes = await storage.getItineraryChanges(tripId, 20);
  // W5-D cleanup (Aug 1, 2026): `activity_comments` (the source of a per-activity comment
  // COUNT) is retired — zero client renderer ever read `TripPlanActivity.comments` (the
  // other producers of a PlanCardActivity, e.g. client/src/pages/itinerary.tsx, always
  // hardcoded it to 0 too). The field stays in the shared type/contract (other live fields
  // in the same block are read), just permanently 0 now, matching every other producer.

  // Mobile-lens audit §5: surface real vendor phone (vendor_contracts) + confirmation number
  // (itinerary_items, already stored) on the activity row. Bulk-fetch once per assembly; render
  // only when present (§13 — no placeholders for items with neither).
  const vendorContractIds = Array.from(
    new Set(items.map((i) => (i as any).vendorContractId).filter((id): id is string => !!id)),
  );
  const vendorContractRows = vendorContractIds.length
    ? await storage.getVendorContractsByIds(vendorContractIds)
    : [];
  const vendorPhoneById: Record<string, string | null> = {};
  for (const vc of vendorContractRows) vendorPhoneById[vc.id] = vc.vendorPhone ?? null;

  // Dec 11 2026: each stop's live source details (cover photo and credit, description, duration, price, transport,
  // our Details path), resolved for the whole plan in one batched lookup. Never copied onto the item; never fails the read.
  const sourceDetailsByItemId = await loadStopSourceDetails(items as any, { city: trip.destination });

  // §3 `meetingPoint`: real value from the linked platform service; null for free-text items.
  const meetingPointByServiceId = await resolveMeetingPoints(
    Array.from(
      new Set(items.map((i) => (i as any).providerServiceId).filter((id): id is string => !!id)),
    ),
  );

  // Item 2 Phase 2 (ledger 2026-08-23-item2-affiliate): for items grounded to a bookable affiliate
  // product, resolve the "Book via your Traveloure agent" CTA server-side (§16). One prefetch of the
  // products, then ONE vault batch-mint of opaque bookingTokens — the affiliate URL is read only to
  // mint the token and never emitted. Only `affiliate_bookable` rows get a CTA (Q3 — the classifier
  // drives it); an in_platform_bookable / unclassified grounded item keeps its pin but carries no
  // agent CTA. Best-effort: a failure here degrades to no-CTA, never blocks plan assembly.
  const affiliateBookingByItemId = new Map<string, {
    productId: string; bookingToken: string; bookingType: string;
    partnerName: string | null; title: string | null; price: number | null;
  }>();
  try {
    const affiliateItemIds = Array.from(
      new Set(items.map((i) => (i as any).affiliateProductId).filter((id): id is string => !!id)),
    );
    if (affiliateItemIds.length > 0) {
      const { getAffiliateProductsByIds } = await import("./affiliate-grounding.service");
      const { mintBookingTokens } = await import("./affiliate-url-vault.service");
      const products = await getAffiliateProductsByIds(affiliateItemIds);
      // Gather the eligible (agent-bookable + has-url) items in a stable order, mint one token batch.
      const eligible: Array<{ itemId: string; p: NonNullable<ReturnType<typeof products.get>> }> = [];
      for (const it of items) {
        const pid = (it as any).affiliateProductId as string | null;
        if (!pid) continue;
        const p = products.get(pid);
        if (p && p.bookingType === "affiliate_bookable" && p.affiliateUrl) {
          eligible.push({ itemId: it.id, p });
        }
      }
      if (eligible.length > 0) {
        const tokens = await mintBookingTokens(
          eligible.map((e) => ({ url: e.p.affiliateUrl as string, name: e.p.name, provider: e.p.partnerName })),
        );
        eligible.forEach((e, idx) => {
          affiliateBookingByItemId.set(e.itemId, {
            productId: e.p.id,
            bookingToken: tokens[idx],
            bookingType: e.p.bookingType as string,
            partnerName: e.p.partnerName,
            title: e.p.name,
            price: e.p.price != null ? parseFloat(e.p.price) : null,
          });
        });
      }
    }
  } catch (err) {
    console.warn("[trip-plan] affiliate booking resolve failed (non-fatal):", (err as any)?.message);
  }

  // ── W4 (H2): the trip's REAL bookings. `full` only — `teaser`/`preview` returned above, so a
  // store or link-card channel never sees a purchase. The endpoint that asks for `full` is already
  // owner/expert/author/admin-gated (this service authorizes nothing — see the header note).
  const tripBookings = await resolveTripBookings(tripId);
  const bookingById = new Map<string, TripPlanBooking>(tripBookings.map((b) => [b.id, b]));

  // R157 (ledger `2026-09-27-retry-failed-payment`): for an item whose linked booking FAILED payment,
  // can "Try again" actually open a checkout that holds it? Not when the listing publishes no price or
  // the seller must accept first — the cart projection holds no line for those. Answered by the SAME
  // predicate the projection refuses on (`checkoutProjectionRefusals`, §18 rule 1), read only for the
  // few rows that offer the retry. Absent for every other item (§13: present-only-when-real).
  const retryItems = items.filter(
    (i: any) =>
      i.bookingId && itemBookingStatusEntry(itemBookingLabelStatus(bookingById.get(i.bookingId))).action === "retry_checkout",
  );
  const retryListingIds = Array.from(
    new Set(retryItems.map((i: any) => i.providerServiceId).filter((id: unknown): id is string => typeof id === "string")),
  );
  let retryRefusedListingIds = new Set<string>();
  if (retryListingIds.length > 0) {
    const listingRows = await db
      .select({
        id: providerServices.id,
        userId: providerServices.userId,
        price: providerServices.price,
        priceType: providerServices.priceType,
        bookingMode: providerServices.bookingMode,
      })
      .from(providerServices)
      .where(inArray(providerServices.id, retryListingIds));
    retryRefusedListingIds = new Set((await checkoutProjectionRefusals(listingRows)).keys());
  }
  const retryItemIds = new Set(retryItems.map((i: any) => i.id as string));

  // Row 280c (ledger `2026-10-30-row280c-slip-rsvp-by`): the guest's invite anchor item carries its event's
  // RSVP-by day, read through the anchor's user_experience reference (no trip-level key dates).
  const inviteAnchorRsvpBy = await resolveInviteAnchorRsvpBy(tripId);

  // QA round 3 major 8 (Leon, Nov 11, 2026): a plan with CONFIRMED dates draws every day of its window, empty days
  // included; an unconfirmed plan draws the days its items occupy, as before. A null day is an Idea
  // (`partitionPlanItems`) and is never one of those days.
  const partitioned = partitionPlanItems(items, {
    startDate: trip.startDate,
    endDate: trip.endDate,
    datesConfirmed: planDatesAreConfirmed((trip as any).datesConfirmedAt),
  });

  const buildLeg = (leg: any): TripPlanLeg => buildTripPlanLegCore(leg, legBookingMap[leg.id]);

  // ST-1: which items are catalog rides (the ride service's own test — a `service_transport_facts` row).
  const rideServiceIds = await rideServiceIdsAmong(items.map((i: any) => i.providerServiceId).filter((id: unknown): id is string => typeof id === "string"));

  // BP-1 (ledger `2026-10-12-bp1-booking-path`): how each item is booked — the ONE pure resolver over facts
  // resolved once for the whole plan (`resolvePlanBookingPaths`). A snapshot render reads the final's FROZEN map;
  // a past day is `none` either way. A failed read emits no path (§13: absent, never guessed) and never fails the
  // plan read (§15b).
  const bookingPaths = await resolvePlanBookingPaths(trip as any, items as any[], {
    frozen: renderingSnapshot ? readFrozenBookingPaths(latestFinal!.snapshot) : null,
  }).catch((err) => {
    console.warn("[trip-plan] booking path resolve failed (non-fatal):", (err as any)?.message);
    return new Map<string, BookingPath>();
  });

  const buildActivity = (item: any): TripPlanActivity => {
    const title = item.title;
    const startTime = item.startTime || null;
    // Row 242: one local, so the booked-or-not split and the price label read the same object.
    // `!!linked.booking` is the live booking (counts as booked). An ended booking is `endedBooking`.
    const linked = linkedBookingFields(item.bookingId ? bookingById.get(item.bookingId) : undefined);
    const costSource = deriveCostSource(item, !!linked.booking);
    return {
      id: item.id,
      title,
      name: title,
      startTime,
      endTime: item.endTime || null,
      time: item.startTime || "",
      location: item.locationName || item.locationAddress || "",
      // Emitted as lat/lng to match the PlanCardActivity client contract so pins read coordinates
      // directly (no client-side geocoding).
      // Ledger `2026-10-03-no-ward-pins` (smoke 7): an AI row whose only location is an AREA has no
      // trusted row coordinate (a legacy ward centroid is never a pin); its pin, if any, is
      // Google's location fact, applied behind the plancard gate (`applyGooglePins`).
      lat: item.latitude && rowCoordinatesTrusted(item as any) ? parseFloat(item.latitude.toString()) : null,
      lng: item.longitude && rowCoordinatesTrusted(item as any) ? parseFloat(item.longitude.toString()) : null,
      // GC-1 (migration 387): where the row's own point came from — present only when stamped and the row's
      // point is the one shown. Absent = Google (NULL), and so is a pin applied from a Places fact (`pinSource`).
      ...((item as any).coordSource && item.latitude && item.longitude && rowCoordinatesTrusted(item as any)
        ? { coordSource: String((item as any).coordSource) }
        : {}),
      // Migration 484: where a stop the AI planner added came from. Present only when the server stamped it.
      ...((item as any).sourceKind ? { sourceKind: String((item as any).sourceKind), ...((item as any).sourceLabel ? { sourceLabel: String((item as any).sourceLabel) } : {}) } : {}),
      mapsUrl: placeMapsUrl(item.googlePlaceId),
      meetingPoint: item.providerServiceId
        ? (meetingPointByServiceId[item.providerServiceId] ?? null)
        : null,
      // §5: real data only — null when the item has no vendor contract / no confirmation yet,
      // never a placeholder string.
      confirmationNumber: item.confirmationNumber || item.bookingReference || null,
      vendorPhone: item.vendorContractId ? (vendorPhoneById[item.vendorContractId] ?? null) : null,
      // expertNote is the expert_note column only (migration 152); the app's own `notes` text is never delivered as an expert's voice (row 259, Architect ruling Oct 27, 2026)
      expertNote: deliveredExpertNote(item),
      // No dedicated column: derived from the RAW row status (the display status is mapped below).
      visited: item.status === "completed",
      source: activitySource(item),

      type: mapItemType(item.itemType),
      // Present only when set: a meal on your own has no map location by design, so no leg is asked of it.
      ...(isMealOnYourOwn(item) ? { mealOnYourOwn: true } : {}),
      status: mapItemStatus(item.status),
      cost: parseFloat(item.estimatedCost?.toString() || "0"),
      comments: 0,
      suggestedBy: item.suggestedBy || null,
      changes: changes
        .filter((c) => c.activityId === item.id)
        .slice(0, 1)
        .map((c) => ({ who: c.who, what: c.action, when: formatTimeAgo(c.createdAt) })),

      // W4 (H2): the booked state, and ONLY when a real, still-live booking row backs it.
      // `booking_id` (migration 159) is stamped by checkout atomically with the `→ purchased`
      // flip; the refund path reverts the flip but deliberately KEEPS `booking_id` as history.
      // R145 (ledger `2026-09-27-refunded-item-status`): a CLOSED booking (`cancelled` /
      // `refunded`) is therefore disclosed as `endedBooking`, never as `booking` — every surface
      // reads `booking`'s presence as "Booked". Present-only-when-real: an unbooked item carries
      // neither key, so every pre-existing consumer of this activity shape is untouched (§13).
      ...linked,
      ...(retryItemIds.has(item.id)
        ? { retryOpensCheckout: !(item.providerServiceId && retryRefusedListingIds.has(item.providerServiceId)) }
        : {}),

      // Phase 1d (W7): the item's own routing state, straight off the row — this producer is the
      // ONLY one with the column (the variant snapshot adapter below never sets this key). READ-only
      // pass-through; nothing here writes routing_status (contract §2).
      routingStatus: item.routingStatus,

      // The row's own length, straight through: the board's overlap check needs the whole window, not
      // just the start minute. NULL stays NULL (a duration nobody stated is not a number to invent).
      durationMinutes: item.durationMinutes ?? null,

      // BP-1: present only when resolved (§13).
      ...(bookingPaths.has(item.id) ? { bookingPath: bookingPaths.get(item.id)! } : {}),

      // Dec 10 2026 (a bought ready-made has every feature of the trip card): the stop's own stored description,
      // length, pickup point and drop-off point. Present only when the row holds them.
      ...(typeof item.description === "string" && item.description.trim() ? { description: item.description.trim() } : {}),
      ...(typeof item.durationMinutes === "number" && item.durationMinutes > 0 ? { stopLengthMinutes: item.durationMinutes } : {}),
      ...(typeof (item as any).pickupPoint === "string" && (item as any).pickupPoint.trim() ? { pickupPoint: (item as any).pickupPoint.trim() } : {}),
      ...(typeof (item as any).dropOffPoint === "string" && (item as any).dropOffPoint.trim() ? { dropOffPoint: (item as any).dropOffPoint.trim() } : {}),

      // Migration 277 (ledger 2026-09-03-item-event-link): the EVENT this item is scheduled
      // under. PRESENT ONLY when the row really carries a link, so an unlinked item — every item
      // on a single-event plan — serializes exactly as it did before this field existed (§13,
      // and the same present-only-when-real posture as `booking` directly above). An absent key
      // means the plan's ONE implicit unnamed event, never "unknown". READ-ONLY pass-through:
      // nothing here writes the column (the two verified write rails are its sole authors).
      ...((item as any).userExperienceId
        ? { userExperienceId: (item as any).userExperienceId as string }
        : {}),
      // Row 280c: present only on the trip's invite anchor item, and only when its event states an RSVP-by day.
      ...(inviteAnchorRsvpBy.has(item.id) ? { rsvpBy: inviteAnchorRsvpBy.get(item.id)! } : {}),

      // Migration 181 (ledger `2026-09-06-item-origin-chip`, CLAUDE.md Locked Decision 12): the
      // item's PROVENANCE — who put it on the plan. PRESENT ONLY when the row really carries one,
      // the same present-only-when-real posture as `booking` and `userExperienceId` above, so an
      // unstamped row (every item predating the column) serializes exactly as it did before this
      // field existed. §13: an ABSENT key means NOT RECORDED and is never read as "the traveler
      // added it" — the client draws no chip rather than guessing an author.
      //
      // READ-ONLY PASS-THROUGH. `origin` is stamped server-side at CREATE from the acting user's
      // role and is client-settable nowhere (`insertItineraryItemSchema` omits it; the canonical
      // PATCH rail strips it out of its raw destructure). Nothing here writes it, and exposing it
      // adds no write rail: it is a non-money, non-identity fact about the caller's OWN plan,
      // riding the `full` level only — teaser/preview return long before this builder runs.
      ...((item as any).origin ? { origin: (item as any).origin as string } : {}),
      // R-ah (migration 342): the item is LOCKED ("Keep this") — present only when true, so the
      // lock survives a reload and the row can offer "Unlock".
      ...((item as any).lockedAt ? { locked: true as const } : {}),
      // ST-1 (ledger `2026-10-12-st1-stop-time-edit`): a catalog ride's time is the operator's departure.
      ...(item.providerServiceId && rideServiceIds.has(item.providerServiceId) ? { ride: true as const } : {}),
      // R-w (ledger `2026-10-03-rw-ai-place-text`): a venue-less AI item is a SUPPLY SLOT — derived
      // from the row by the ONE predicate (`isSupplySlot`), present only when true, full level only.
      ...(isSupplySlot(item as any) ? { supplySlot: true as const } : {}),
      // Row 242: price provenance and flags. Present only when real — no null, no default.
      // Label only: `cost` above stays the amount. This live builder is the only emitter.
      ...(costSource ? { costSource } : {}),
      ...deriveCostFlags(item),

      // D-4 (ruling 2026-09-15; ledger `2026-09-15-d4-item-kind-contract`): the two LINK columns
      // the item-kind derivation reads. PRESENT ONLY WHEN THE ROW REALLY NAMES ONE — the same
      // present-only-when-real posture as `booking`, `userExperienceId`, `origin` and
      // `affiliateBooking` around them — so an item that names neither serializes exactly as it
      // did before these keys existed (§13: an absent key means "names none", never a guess).
      //
      // READ-ONLY PASS-THROUGH. Nothing here writes either column: `providerServiceId` is written
      // by the item write rails and `affiliateProductId` by the build-time grounding resolver
      // (client-settable nowhere — `insertItineraryItemSchema` omits it, §19). Exposing them adds
      // no write rail and no address: the service id is the one `GET /api/services/:id` already
      // serves publicly, and the affiliate product id is already published inside
      // `affiliateBooking.productId` above for agent-bookable items. The affiliate URL is still
      // never emitted (§16) — only the opaque minted token is, exactly as before.
      ...((item as any).providerServiceId
        ? { providerServiceId: (item as any).providerServiceId as string }
        : {}),
      ...((item as any).affiliateProductId
        ? { affiliateProductId: (item as any).affiliateProductId as string }
        : {}),
      // R4-5 (round 4): the content row a saved gem / event / city event names (server-stamped by the resolver, read-only
      // here), so the map's Browse rail can say "Saved to plan" for it. Present only when set.
      ...((item as any).contentType && (item as any).contentId
        ? { contentType: (item as any).contentType as string, contentId: (item as any).contentId as string }
        : {}),
      // Present only for a stop that names a source row we show.
      ...(sourceDetailsByItemId[item.id] ? { sourceDetails: sourceDetailsByItemId[item.id] } : {}),

      // Item 2 Phase 2: the affiliate agent-booking CTA — PRESENT ONLY when the item was grounded
      // to an affiliate_bookable product and a token was minted above (§16/§13, present-only-when-
      // real like `booking`, so every non-affiliate item is byte-identical to before).
      ...(affiliateBookingByItemId.has(item.id)
        ? { affiliateBooking: affiliateBookingByItemId.get(item.id)! }
        : {}),
    };
  };

  let days: TripPlanDay[] = partitioned.days.map(({ dayNumber: dayNum, items: dayItems }) => {
    // P0-b item 3: the day's legs are the plan's own trip-scoped legs (already ordered by legOrder);
    // version legs are never mixed in.
    const dayLegs = [...tripLegs.filter((l: any) => l.dayNumber === dayNum)];
    const types = dayItems.map((i) => i.itemType || "activity");
    return {
      dayNumber: dayNum,
      dayNum,
      date: dayDateStart ? dayDateLabel(dayDateStart, dayNum) : "",
      // The MACHINE date beside the display one (ledger `2026-09-04-reaudit-fixes`, re-audit A17).
      // The slip's day heading names the weekday, and a weekday can only be derived from a real
      // calendar date — parsing the localised `date` string back into one would be a second, and
      // fragile, authority for the same fact (§18 rule 1). `dayDateIso` returns null with no start
      // date and never guesses, so a plan that does not know its dates keeps its ordinal heading.
      dateIso: dayDateIso(dayDateStart, dayNum),
      label: generateDayLabel(types, dayItems),
      activities: dayItems.map(buildActivity),
      transports: dayLegs.map(buildLeg),
    };
  });

  const rawMetrics: Record<string, string> = {};
  for (const m of variantMetrics) {
    // L6 fix: `itinerary_variant_metrics`'s value column is `value` (shared/schema.ts:1136), not
    // `metricValue` — that field doesn't exist on the row, so every entry was `undefined` and
    // `metrics` silently serialized as `{}` on the live endpoint. Read the real column.
    rawMetrics[m.metricKey] = m.value;
  }

  const metricsMap: TripPlanMetrics = {
    traveloureScore: toNum(rawMetrics, "traveloureScore", "traveloure_score"),
    optimizationScore: toNum(rawMetrics, "optimizationScore", "optimization_score"),
    totalCost: toNum(rawMetrics, "totalCost", "total_cost"),
    perPersonCost: toNum(rawMetrics, "perPersonCost", "per_person_cost"),
    savings: toNum(rawMetrics, "savings"),
    savingsPercent: toNum(rawMetrics, "savingsPercent", "savings_percent"),
    wellnessMinutes: toNum(rawMetrics, "wellnessMinutes", "wellness_minutes"),
    travelDistanceMinutes: toNum(rawMetrics, "travelDistanceMinutes", "travel_distance_minutes"),
    starRatingDelta: toNum(rawMetrics, "starRatingDelta", "star_rating_delta"),
  };

  // Producer adapter: with no structured itinerary items, fall back to the generated_itineraries
  // JSON. CAPABILITY GAP (§13, honest): that shape has NO vendor linkage and no expert-note column,
  // so vendorPhone / confirmationNumber / meetingPoint / expertNote are null for every item — the
  // adapter says so rather than inventing them.
  let fallbackActivityCount = items.length;
  let fallbackDays = days.length;
  if (items.length === 0) {
    const genItinerary = await storage.getGeneratedItineraryByTripId(tripId);
    if (genItinerary?.itineraryData) {
      const data = genItinerary.itineraryData as { days?: Array<any> };
      const genDays = data.days ?? [];
      fallbackDays = genDays.length || fallbackDays;
      fallbackActivityCount = genDays.reduce(
        (s: number, d: any) => s + (d.activities?.length ?? 0),
        0,
      );
      days = genDays.map((d: any, idx: number) => {
        const dayNum: number = d.day || idx + 1;
        const acts: any[] = d.activities || [];
        const types: string[] = acts.map((a: any) => a.category || a.type || "activity");
        return {
          dayNumber: dayNum,
          dayNum,
          date: dayDateStart ? dayDateLabel(dayDateStart, dayNum) : "",
          // Same machine date as the structured branch above (re-audit A17), so the two producers
          // cannot give the same plan two different day headings.
          dateIso: dayDateIso(dayDateStart, dayNum),
          label: generateDayLabel(types, []),
          activities: acts.map((a: any, ai: number) => {
            const title = a.name || a.title || "";
            return {
              id: a.id || `gen-${dayNum}-${ai}`,
              title,
              name: title,
              startTime: a.time || null,
              endTime: a.endTime || null,
              time: a.time || "",
              location: a.location || a.venue || "",
              type: a.category || a.type || "activity",
              status: a.status || "planned",
              cost: parseFloat(a.estimatedCost?.toString() || a.cost?.toString() || "0"),
              lat: a.lat ?? a.latitude ?? null,
              lng: a.lng ?? a.longitude ?? null,
              // Not available on this producer — null, never fabricated.
              mapsUrl: null,
              meetingPoint: null,
              confirmationNumber: null,
              vendorPhone: null,
              expertNote: null,
              visited: a.status === "completed",
              source: "platform" as TripPlanActivitySource,
              comments: 0,
              suggestedBy: null,
              changes: [],
            };
          }),
          transports: (d.transportLegs || []).map((l: any, li: number) => {
            const mode = l.userSelectedMode || l.recommendedMode || l.mode || "walk";
            return {
              id: l.id || `tleg-${dayNum}-${li}`,
              dayNumber: dayNum,
              fromActivityId: l.fromActivityId ?? null,
              toActivityId: l.toActivityId ?? null,
              mode,
              durationMin: l.estimatedDurationMinutes || l.duration || 0,
              distance: l.distanceDisplay ?? null,
              // This producer carries no booking rows at all — never a fabricated booking.
              booked: null,
              bookVia: isChauffeuredMode(mode) ? ("agent-rail" as const) : null,

              from: l.fromName || l.from || "",
              to: l.toName || l.to || "",
              fromName: l.fromName || l.from || "",
              toName: l.toName || l.to || "",
              duration: l.estimatedDurationMinutes || l.duration || 0,
              cost: l.estimatedCostUsd || l.cost || 0,
              line: null,
              status: "suggested",
              suggestedBy: "ai",
              bookingSource: "platform" as const,
              partnerName: null,
              legOrder: l.legOrder ?? li,
              recommendedMode: l.recommendedMode || l.mode || "walk",
              userSelectedMode: l.userSelectedMode ?? null,
              alternativeModes: l.alternativeModes ?? [],
              fromLat: l.fromLat ?? null,
              fromLng: l.fromLng ?? null,
              toLat: l.toLat ?? null,
              toLng: l.toLng ?? null,
              distanceDisplay: l.distanceDisplay ?? "",
              estimatedDurationMinutes: l.estimatedDurationMinutes ?? l.duration ?? 0,
              estimatedCostUsd: l.estimatedCostUsd ?? l.cost ?? null,
            };
          }),
        };
      });
    }
  }

  // optimizationDelta — Lane S ruling 11 moved the apply event to `item_transition_log`, so new
  // applies no longer write the `itinerary_changes` optimize entry this used to read. The delta
  // now derives from the SELECTED variant's own metrics rows (kept through apply BY DESIGN —
  // ruling 14's discard spares the selected variant + metrics precisely for post-apply readers
  // like this one). The historical changelog entry remains the fallback for pre-Lane-S trips.
  const optimizeEntry = changes.find((c) => c.role === "ai" && c.changeType === "optimize");
  const legacyDelta = optimizeEntry?.metadata
    ? ((optimizeEntry.metadata as any).delta ?? null)
    : null;
  let optimizationDelta = legacyDelta;
  if (!optimizationDelta && comparison?.optimizedAt && variantMetrics.length > 0) {
    const metricNumbers: Record<string, number> = {};
    for (const m of variantMetrics) {
      const v = parseFloat(m.value?.toString() ?? "");
      if (!isNaN(v)) metricNumbers[m.metricKey] = v;
    }
    optimizationDelta = {
      savings: metricNumbers["savings"] ?? null,
      savingsPercent: metricNumbers["savings_percent"] ?? null,
      starRatingDelta: metricNumbers["star_rating_delta"] ?? null,
      travelDistanceMinutes: metricNumbers["travel_distance_minutes"] ?? null,
      optimizationScore: null,
    };
  }
  const lastOptimizedAt = comparison?.optimizedAt ?? null;

  // Lane S §3: the slip's identity + version. Version = diary row count (display-only, never a
  // stored column); pre-existing trips honestly count from zero — history starts when the log
  // starts (§13, no synthetic backfill). trackingNumber may still be NULL on pre-Lane-S rows
  // (no backfill was ratified) — null is the honest value, render nothing (Spec A global rules).
  const planVersion = await getTripTransitionCount(tripId);

  // Slip dispatch §4 (Spec A `<TransitionLogFooter>`): the last 20 diary rows, newest first.
  // FULL level only — this branch is already past the teaser/preview early-returns, so the
  // owner's diary can never ride a public channel; the share surfaces (variant adapter /
  // share delta) never receive this field at all. READ-only: the log module is append-only.
  const recentTransitions: TripPlanTransition[] = (await getRecentTripTransitions(tripId, 20)).map(
    (t) => ({
      id: t.id,
      itemId: t.itemId ?? null,
      eventType: t.eventType,
      fromStatus: t.fromStatus ?? null,
      toStatus: t.toStatus ?? null,
      actorType: t.actorType,
      // R321 S11-12: ISO 8601; a diary row always carries its created_at.
      createdAt: isoTimestamp(t.createdAt) ?? String(t.createdAt),
    }),
  );

  const changeLog: TripPlanChange[] = changes.slice(0, 10).map((c) => ({
    id: c.id,
    who: c.who,
    what: c.action,
    when: formatTimeAgo(c.createdAt),
    type: c.changeType,
    role: c.role,
  }));

  // The same fact `plancard.tripRole` already publishes. The plancard route passes `getTripRole`
  // (an "owner" collaborator row) or, when that is null, this falls back to the trip's own user.
  // Flight data is the owner's only (`@shared/airport-leg`) — omitted for every other viewer.
  const tripRole = options.tripRole ?? (trip.userId === options.viewerId ? "owner" : "expert");
  const viewerIsOwner = tripRole === "owner";
  // Read off the final already loaded. No new query, no recompute. Null omits the key.
  const finalAirportLeg =
    renderingSnapshot && viewerIsOwner && latestFinal ? readFinalAirportLeg(latestFinal.snapshot) : null;

  // Row 185 J5. The Trip Card's one map projection, from the items and legs this read already
  // loaded plus the chosen-stay id (the stay reader's own query — not a second item read, and
  // not Places / geocode / a device position). The live slip does not ask for it.
  const onTripMap: OnTripMap | null =
    options.render === "final"
      ? projectOnTripMap({
          now: options.now ?? new Date(),
          timezone: (trip as any).timezone ?? null,
          startDate: (trip as any).startDate ?? null,
          chosenStayItemId: await chosenStayItemId(tripId),
          items: items.map((item: any) => ({
            id: item.id,
            status: item.status ?? null,
            itemType: item.itemType ?? null,
            dayNumber: item.dayNumber ?? null,
            startTime: item.startTime ?? null,
            endTime: item.endTime ?? null,
            durationMinutes: item.durationMinutes ?? null,
            sortOrder: item.sortOrder ?? null,
            latitude: item.latitude ?? null,
            longitude: item.longitude ?? null,
            coordSource: item.coordSource ?? null,
          })),
          legs: tripLegs.map((leg: any) => ({
            id: leg.id,
            dayNumber: leg.dayNumber ?? null,
            fromActivityId: leg.fromActivityId ?? null,
            toActivityId: leg.toActivityId ?? null,
            estimatedDurationMinutes: leg.estimatedDurationMinutes ?? null,
            recommendedMode: leg.recommendedMode ?? null,
            userSelectedMode: leg.userSelectedMode ?? null,
            authorTip: leg.authorTip ?? null,
            routed: legIsRouted(leg),
          })),
        })
      : null;

  // Transport totals count every leg really on the plan — its own trip-scoped legs (P0-b item 3).
  const activeLegs = [...tripLegs];
  const budget = await resolveBudget(tripId, trip.budget);

  const legs: TripPlanLeg[] = [];
  for (const day of days) legs.push(...day.transports);

  // The same partition the days were built from. A null day is an Idea, never copied onto a day.
  const ideas = partitioned.ideas.map((item) => buildActivity(item));

  return {
    redactionLevel: "full",
    meta: baseMeta(fallbackDays || days.length),
    days,
    ideas,
    legs,
    // Trip-level expert note ("Note from your expert"). Sourced from trips.expert_traveler_note —
    // the TRAVELER-FACING field (§21, migration 187). NEVER trips.expertNotes: that column is the
    // Workstation's PRIVATE build notes, and sourcing it here was the §21 leak this line fixes.
    tripNote: (trip as any).expertTravelerNote ?? null,
    budget,
    changeLogRef: { tripId: trip.id, endpoint: `/api/trips/${trip.id}/changes` },
    // W4 (H2): every real booking on this trip, including ones no plan item points at — the whole
    // point of the list (see TripPlanBooking / FullTripPlan.bookings). Empty array when the trip
    // has none, never omitted here, so a consumer can distinguish "no purchases" from "this
    // producer does not report purchases" (the variant snapshot omits the key entirely).
    bookings: tripBookings,
    // Spec A: the slip's diary (owner surface only — see the field's contract in trip-plan.ts).
    recentTransitions,
    // Smoke 5 item 5 — present only when TRUE: this read's coordinate backfill stopped at its cap
    // with items it never tried, so a re-read will pin more of them. Absent ⇒ nothing is pending.
    ...(coordinatesPending ? { coordinatesPending: true as const } : {}),
    plancard: {
      tripRole,
      trip: {
        id: trip.id,
        title: trip.title ?? null,
        destination: trip.destination ?? null,
        status: trip.status ?? null,
        eventType: trip.eventType ?? null,
        startDate: trip.startDate as any,
        endDate: trip.endDate as any,
        /**
         * QA F4 — THE ANSWER OUTRANKS THE DERIVATION OF IT. This read used to be
         * `trip.numberOfTravelers || 1`, so a plan holding `adults = 2, kids = NULL,
         * number_of_travelers = NULL` (any row minted before ledger
         * `2026-09-05-slip-events-first-render` D3 taught both write rails to derive the total)
         * rendered "1 traveler" on the slip header while the Trip Strip chip and step 4 both said
         * "2". `plancardPartyCount` is the ladder, stated once in `shared/plan-vocabulary.ts`:
         * the stated pair through the ONE `partyTotal` (§18 rule 1), then the stored total.
         * RC-12 (ledger `2026-09-25-rc12-party-size`): a fully uncaptured party is `null`, no
         * longer the held `1` — the slip asks the owner "Who's coming?" instead of printing a
         * party of one nobody stated (§13).
         */
        travelers: plancardPartyCount(trip.adults, trip.kids, trip.numberOfTravelers),
        // Ledger `2026-10-08-e1-zero-questions`: the slip's inline "Who's coming?" panel shows the plan's
        // own answers — the party pair and the pets pair (R340). PRESENT ONLY WHEN SET (§13): an unanswered
        // question rides as an absent key, never as 0 or "no pet".
        ...(trip.adults != null ? { adults: trip.adults } : {}),
        ...(trip.kids != null ? { kids: trip.kids } : {}),
        ...((trip as any).petKind != null ? { petKind: String((trip as any).petKind) } : {}),
        ...((trip as any).petCount != null ? { petCount: Number((trip as any).petCount) } : {}),
        budget: trip.budget ? `$${parseFloat(trip.budget.toString()).toLocaleString()}` : null,
        // Lane S §3: slip identity (existing TRV- scheme, ruling 10) + version (= diary row
        // count). Additive — existing consumers ignore unknown keys.
        trackingNumber: (trip as any).trackingNumber ?? null,
        planVersion,
        // R-F (migration 173): additive — null on every trip until Finalize is pressed. The
        // client derives Trip Card primacy from this + startDate/endDate via
        // shared/trip-primary-surface.ts, never from `status`.
        finalizedAt: isoTimestamp((trip as any).finalizedAt),
        // Phase 2 (ledger 2026-08-31-two-surfaces-one-handoff): the version of the trip_finals
        // snapshot this card is rendering — null when the trip has no final (the not-final state).
        // The client shows "Final · vN" when finalizedAt is set, and "Plan being revised on the
        // slip" when a final exists (finalVersion != null) but finalizedAt is null (reopened) — it
        // never loses the card mid-revision. Which version renders is finalVersion; whether the
        // card is dressed final is finalizedAt (§: two independent signals).
        finalVersion: latestFinal?.version ?? null,
        finalOutOfDate,
        // §21 (migration 187): the traveler-facing trip-level Expert Note. PlanCard renders it as
        // "From your expert". The PRIVATE trips.expertNotes must never appear on this object.
        expertTravelerNote: (trip as any).expertTravelerNote ?? null,
        // Locked Decision 30 (migration 279) — the plan's ONE IANA zone, SERVER-DERIVED at mint
        // from `trips.destination` and never client-settable. It rides so a surface can say which
        // zone the plan's wall-clock times are read in (S7, ledger `2026-09-06-slip-small-additions`).
        //
        // §13 — SPREAD, NOT ASSIGNED: the key is ABSENT when the trip has no zone rather than
        // becoming a `null` a reader has to interpret, which is the same treatment
        // `planComparisonRef` gives the comparison id below. NULL means NOT CAPTURED (a
        // destination outside the eight launch markets), and Locked Decision 30 is explicit that a
        // reader must then say NOTHING about the zone — never UTC, never the server's zone, never
        // the nearest guess, because a wrong zone is worse than an honest silence.
        ...((trip as any).timezone ? { timezone: String((trip as any).timezone) } : {}),
        // Migration 302 (ledger `2026-09-15-d22-dates-confirmed`, punchlist D-22) — DID ANYBODY
        // CHOOSE `startDate`/`endDate` above? `trips.start_date` is NOT NULL, so this DTO has
        // always carried a window, and a ready-made clone's `new Date()` placeholder, an authoring
        // build's synthetic anchor and a cart mint's today-fallback all rode it looking exactly
        // like a window the traveler picked. This is the one fact that tells them apart.
        //
        // §13 — ASSIGNED, NOT SPREAD, and deliberately the other way round from `timezone` above.
        // An absent zone means "say nothing about the zone", so omitting the key is the honest
        // shape there. This one is a BOOLEAN CLAIM whose FALSE value is the load-bearing half: a
        // reader must be able to tell "these dates are a placeholder" from "this payload predates
        // the field", and an omitted key collapses those two into one. It is BOOLEAN, never the
        // timestamp: when the dates were certified is nobody's business on a read surface, and
        // publishing it would invite a second reader to re-answer the question (§18 rule 1).
        // `planDatesAreConfirmed` is that one answer.
        datesConfirmed: planDatesAreConfirmed((trip as any).datesConfirmedAt),
        // R3-23: the ONE occasion label, from `occasion_slug` (null stays null, A-8).
        occasionLabel,
        // R5-3 (option b): the slug itself, so the eyebrow can tell a group's default occasion from a specific one.
        occasionSlug: (trip as any).occasionSlug ?? null,
        ...(fromOccasionDraft ? { fromOccasionDraft: true } : {}),
      },
      changeLog,
      metrics: metricsMap,
      optimizationDelta,
      lastOptimizedAt,
      // LD 41: the board this optimization came from, so the slip can link back to it. Same
      // `comparison` row `lastOptimizedAt` is read off — no second query — and the key is
      // OMITTED when there is no comparison, never null-filled (§13; `planComparisonRef` is the
      // one place that decision is made).
      ...planComparisonRef(comparison),
      // Step 6: the card meta the frozen final carries (per-day source run/version, "built from",
      // stored photos) — the Trip Card read only; omitted on the live render and for a pre-step-6
      // snapshot (§13).
      ...(renderingSnapshot && readFinalCardMeta(latestFinal!.snapshot) ? { finalCard: readFinalCardMeta(latestFinal!.snapshot)! } : {}),
      ...(finalAirportLeg ? { finalAirportLeg } : {}),
      ...(onTripMap ? { onTripMap } : {}),
      stats: {
        totalDays: fallbackDays || days.length,
        totalActivities: fallbackActivityCount,
        totalLegs: activeLegs.length,
        totalTransitMinutes: activeLegs.reduce(
          (s, l) => s + (l.estimatedDurationMinutes || 0),
          0,
        ),
        confirmedActivities: items.filter(
          (i) => i.status === "confirmed" || i.status === "planned",
        ).length,
        pendingExpertChanges: changes.filter(
          (c) => c.role === "expert" && c.changeType === "suggest",
        ).length,
      },
    },
  };
}

// ── Producer adapter 2: the VARIANT snapshot (L3b′) ───────────────────────────────────────────
//
// Data home: `itinerary_variants` + `itinerary_variant_items` + `transport_legs` (+ the variant's
// `itinerary_comparisons` parent for destination/dates/budget/tripId). This is the home the
// itinerary-share / OG family serves — `shared_itineraries.variant_id` — which is a DIFFERENT home
// from `assembleTripPlan`'s `trips` + `itinerary_items`.
//
// ── THE SEMANTIC RULE (the whole point of this adapter) ───────────────────────────────────────
// It reads the VARIANT'S OWN ROWS and NEVER the live trip. A share link keyed on `variantId` keeps
// rendering exactly the plan that was shared, forever — even after the traveler edits (or deletes
// items from) the trip the variant was applied to. Anything that lives only on the live trip
// (itinerary items, trip transactions, the change log, expert notes, completion state) is therefore
// NOT read here; where the envelope has a field for it, the field is null/empty and says why (§13).
//
// ── CAPABILITY GAPS, stated once (§13 — null, never fabricated) ───────────────────────────────
//  • vendorPhone / confirmationNumber — `itinerary_variant_items` has no vendorContractId and no
//    confirmation column. A variant is a PROPOSAL; nothing is booked on it.
//  • expertNote / tripNote — no expert-note column. (`shared_itineraries.expertNotes` is
//    SHARE-scoped private review commentary, gated per-share by the route; it is deliberately kept
//    out of the plan object so it can never ride a plan to a surface that has not gated it.)
//  • mapsUrl — no `google_place_id` on variant items.
//  • meetingPoint — a variant item's `provider_service_id` points at a LIVE `provider_services` row;
//    reading it would break the snapshot rule above, so it is not read.
//  • visited — no completion column on a snapshot.
//  • deliveredBy — a variant carries no expert attribution. (`shared_itineraries.sharedByUserId` is
//    the TRAVELER who shared it, not an expert — emitting them as "delivered by" would misattribute.)
//  • budget.spentBreakdown — real spend is trip-scoped live state (`trip_transactions`); not read.

/** Raised when the variant row does not exist. Callers map this to their own 404. */
export class TripPlanVariantNotFoundError extends Error {
  constructor(variantId: string) {
    super(`Itinerary variant ${variantId} not found`);
    this.name = "TripPlanVariantNotFoundError";
  }
}

export interface AssembleVariantTripPlanOptions {
  /**
   * Reserved. The variant adapter needs no viewer input: it authorizes nothing (the share-token gate
   * is the caller's, as with the trip producer) and its output does not vary by viewer.
   */
  viewerId?: string | null;
}

export async function assembleTripPlanFromVariant(
  variantId: string,
  level: "full",
  options?: AssembleVariantTripPlanOptions,
): Promise<VariantFullTripPlan>;
export async function assembleTripPlanFromVariant(
  variantId: string,
  level: "teaser",
  options?: AssembleVariantTripPlanOptions,
): Promise<TeaserTripPlan>;
export async function assembleTripPlanFromVariant(
  variantId: string,
  level: "preview",
  options?: AssembleVariantTripPlanOptions,
): Promise<PreviewTripPlan>;
export async function assembleTripPlanFromVariant(
  variantId: string,
  level: RedactionLevel,
  _options: AssembleVariantTripPlanOptions = {},
): Promise<VariantFullTripPlan | TeaserTripPlan | PreviewTripPlan> {
  if (level === "social") throw new TripPlanLevelUnsupportedError(level);

  const variant = await storage.getItineraryVariantById(variantId);
  if (!variant) throw new TripPlanVariantNotFoundError(variantId);

  // The comparison is the variant's own parent row (NOT the live trip): it carries the snapshot's
  // destination, date range, budget and — nullably — the trip it was applied to.
  const comparison = await storage.getItineraryComparison(variant.comparisonId);
  const startDate = comparison?.startDate ? new Date(comparison.startDate) : null;

  const baseMeta = (dayCount: number): TripPlanMeta => ({
    tripPlanVersion: TRIP_PLAN_VERSION,
    sourceRef: { kind: "variant", id: variant.id },
    // Nullable by design — an optimizer comparison need never have been applied to a trip.
    tripId: comparison?.tripId ?? null,
    title: variant.name ?? null,
    description: variant.description ?? null,
    destination: comparison?.destination ?? null,
    dates: {
      start: comparison?.startDate != null ? String(comparison.startDate) : null,
      end: comparison?.endDate != null ? String(comparison.endDate) : null,
    },
    // The VARIANT's own status (pending/selected/…), not a trip status.
    status: variant.status ?? null,
    // A generated itinerary variant is platform-originated content, same as a trip.
    origin: contentOriginFor("itinerary_variant"),
    // See the capability-gap note above: never the sharer.
    deliveredBy: null,
    // A variant snapshot has no `trip_expert_advisors` row of its own — never fabricated.
    planApproval: null,
    dayCount,
    // No hero-image column on a variant; emitted null rather than invented (§13).
    heroImageUrl: null,
  });

  // ── preview: meta ONLY. Reads the item rows solely to COUNT days (a real figure meta emits);
  //    no activity, leg, booking or comparison-budget work happens. ──────────────────────────────
  if (level === "preview") {
    const items = await storage.getItineraryVariantItemsByVariantId(variantId);
    const dayCount = Array.from(new Set(items.map((i: any) => i.dayNumber))).length;
    return { redactionLevel: "preview", meta: baseMeta(dayCount) };
  }

  const items = await storage.getItineraryVariantItemsByVariantId(variantId);

  // ── teaser: day + title ONLY (the §10 redactTemplateContent posture). Items are read solely to
  //    derive the day list + headline; NO activity is emitted, and legs are never loaded. ─────────
  if (level === "teaser") {
    const dayNumbers = Array.from(new Set(items.map((i: any) => i.dayNumber))).sort(
      (a: number, b: number) => a - b,
    );
    const days = dayNumbers.map((dayNum: number) => {
      const dayItems = items
        .filter((i: any) => i.dayNumber === dayNum)
        .sort((a: any, b: any) => (a.sortOrder || 0) - (b.sortOrder || 0));
      // `generateDayLabel` reads `.title`; variant items name the column `name`.
      const titled = dayItems.map((i: any) => ({ title: i.name }));
      return {
        dayNumber: dayNum,
        title: generateDayLabel(
          dayItems.map((i: any) => i.serviceType || "activity"),
          titled,
        ),
      };
    });
    return { redactionLevel: "teaser", meta: baseMeta(days.length), days };
  }

  // ── full ──────────────────────────────────────────────────────────────────────────────────
  // Ordered by (dayNumber, legOrder) so both the flat `legs` list and each day's `transports` are
  // deterministic.
  const legRows = await storage.getOrderedTransportLegsByVariantId(variantId);
  const legBookingMap = await resolveLegBookings(legRows);

  /** Shared core + the raw snapshot columns the variant home carries (see TripPlanLeg docs). */
  const buildLeg = (leg: any): TripPlanLeg => ({
    ...buildTripPlanLegCore(leg, legBookingMap[leg.id]),
    distanceMeters: leg.distanceMeters ?? null,
    energyCost: leg.energyCost ?? null,
    // RAW: preserves NULL (never computed) vs [] (computed none) — see TripPlanLeg.alternativeModes.
    alternativeModes: leg.alternativeModes ?? null,
  });

  const buildActivity = (item: any): TripPlanActivity => {
    const title = item.name;
    return {
      id: item.id,
      title,
      name: title,
      startTime: item.startTime || null,
      endTime: item.endTime || null,
      time: item.startTime || "",
      // RAW: null stays null (the row genuinely has no location) — see TripPlanActivity.location.
      location: item.location ?? null,
      lat: item.latitude ? parseFloat(item.latitude.toString()) : null,
      lng: item.longitude ? parseFloat(item.longitude.toString()) : null,
      // Capability gaps — see the block comment above this adapter. Never placeholders.
      mapsUrl: null,
      meetingPoint: null,
      confirmationNumber: null,
      vendorPhone: null,
      expertNote: null,
      visited: false,
      // Variant items are optimizer output; the platform authored them.
      source: "platform",

      type: mapItemType(item.serviceType),
      // A variant item is a PROPOSAL — the snapshot has no status column, so no "confirmed" claim is
      // made (§13). `mapItemStatus(null)` would say "confirmed", which would be a fabrication here.
      status: "suggested",
      cost: item.price ? parseFloat(item.price.toString()) : 0,
      // Comments and the change log are trip-scoped live state; a snapshot has neither.
      comments: 0,
      suggestedBy: null,
      changes: [],

      // Producer-native extras this home really does carry.
      description: item.description ?? null,
      durationMinutes: item.duration ?? null,
      category: item.serviceType ?? null,
    };
  };

  const dayNumbers = Array.from(new Set(items.map((i: any) => i.dayNumber))).sort(
    (a: number, b: number) => a - b,
  );

  const days: TripPlanDay[] = dayNumbers.map((dayNum: number) => {
    const dayItems = items
      .filter((i: any) => i.dayNumber === dayNum)
      .sort((a: any, b: any) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const dayLegs = legRows.filter((l: any) => l.dayNumber === dayNum);
    return {
      dayNumber: dayNum,
      dayNum,
      // Empty when the snapshot has no start date — never today's date (§13).
      date: startDate ? dayDateLabel(startDate, dayNum) : "",
      dateIso: dayDateIso(startDate, dayNum),
      label: generateDayLabel(
        dayItems.map((i: any) => i.serviceType || "activity"),
        dayItems.map((i: any) => ({ title: i.name })),
      ),
      activities: dayItems.map(buildActivity),
      transports: dayLegs.map(buildLeg),
    };
  });

  // EVERY leg of the snapshot, not just the day-placed ones: a leg whose day carries no items is
  // still part of the plan's transport totals (and dropping it would change what the share surface
  // has always reported). No "dismissed" filter either — that is a live-trip display rule; a
  // snapshot renders what was shared.
  const legs: TripPlanLeg[] = legRows.map(buildLeg);

  const plannedBudget = comparison?.budget != null ? parseFloat(String(comparison.budget)) : null;

  return {
    redactionLevel: "full",
    meta: baseMeta(days.length),
    days,
    legs,
    // No expert-note column on a variant (and share-scoped notes stay out of the plan — see above).
    tripNote: null,
    budget:
      plannedBudget != null && !isNaN(plannedBudget)
        ? // `spentBreakdown` stays empty: real spend is trip-scoped live state, deliberately not
          // read by a snapshot producer. Empty is honest; it is never an estimate (§13).
          { currency: "USD", planned: plannedBudget, spentBreakdown: [] }
        : null,
    // Only when a trip actually backs this variant — otherwise there is no log to point at.
    changeLogRef: comparison?.tripId
      ? { tripId: comparison.tripId, endpoint: `/api/trips/${comparison.tripId}/changes` }
      : null,
    // RAW pass-through of the variant's own optimizer figures (see TripPlanSourceFigures).
    sourceFigures: {
      totalCost: variant.totalCost ?? null,
      optimizationScore: variant.optimizationScore ?? null,
    },
  };
}

/**
 * Day count for `preview` without assembling any body. Prefers the real structured rows; falls back
 * to the generated_itineraries day list. Zero when the trip has neither (honest — no date-range
 * guess is made server-side).
 */
async function countTripDays(tripId: string): Promise<number> {
  const items = await storage.getItineraryItems(tripId);
  if (items.length > 0) {
    return Array.from(new Set(items.map((i) => i.dayNumber).filter((d): d is number => typeof d === "number"))).length;
  }
  const genItinerary = await storage.getGeneratedItineraryByTripId(tripId);
  const genDays = ((genItinerary?.itineraryData as any)?.days ?? []) as any[];
  return genDays.length;
}
