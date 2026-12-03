/**
 * OPTIMIZER BASELINE — the Trip is the optimizer's input, not the cart.
 *
 * Trip-Canon Lane 5b (the re-point), decision-maker RATIFIED Jul 31, 2026.
 * Governing docs: docs/briefs/L5-optimizer-repoint-brief.md,
 * docs/briefs/ROUTING_STATE_CONTRACT.md (§2 "Optimizer" row — amended by this lane),
 * docs/planning/TRIP_CANON_MASTER_BRIEF.md §3 (the L5b registry row).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RATIFIED READ-SET (contract §2 "Optimizer (Lane 5b)")
 * ─────────────────────────────────────────────────────────────────────────────
 *   in_planning         → OPTIMIZABLE   (baseline item; the AI may move/replace it)
 *   ready_for_checkout  → OPTIMIZABLE   (the traveler routed it to checkout but has not paid;
 *                                        it is still plan, so it is still the optimizer's to plan)
 *   purchased           → CONSTRAINT ONLY. A paid 2pm tour is a fixed point in the day. An
 *                         optimizer that cannot SEE it proposes plans that collide with booked
 *                         reality — a paid product contradicting a paid booking. So it rides the
 *                         SAME primitive the logistics family uses for temporal anchors: injected
 *                         into the prompt as an immovable commitment, never emitted as a variant
 *                         item, never re-planned, never deleted at apply.
 *   EXPERT WORK         → CONSTRAINT ONLY, THE SAME CLASS (CLAUDE.md Locked Decision 42 D3,
 *                         ratified Sep 5 2026). A row carrying `expert_note` (ruling 21) or
 *                         `origin='expert'` (ruling 12) is PAID HUMAN WORK sitting in a row a
 *                         machine may rewrite — "expert work is protected where money is
 *                         protected". Whatever its routing status, it is read as a fixed
 *                         commitment: injected as a constraint, NEVER emitted as a suggestion,
 *                         never re-planned, never deleted at apply. The class test is the ONE
 *                         row-level predicate `itineraryItemIsExpertWork`
 *                         (shared/itinerary-item-expert.ts) — never a second, parallel
 *                         "is this expert work?" expression written beside it (D3, §18 rule 1).
 *   with_expert         → NEVER read. Expert-owned and still fluid: not a constraint, not an input.
 *
 * This module is the SINGLE place that read-set is expressed. Both optimizer entry points
 * (`POST /api/itinerary-comparisons` and `POST …/:id/generate`) call it, so the two can never
 * drift apart the way the pay gate did (§9 twin lesson, Lane 5a).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS STRICTLY RICHER THAN THE CART READ IT REPLACES
 * ─────────────────────────────────────────────────────────────────────────────
 * The cart read (`cart_items ⋈ provider_services`) FABRICATED `dayNumber`
 * (`floor(index/3)+1`), FABRICATED `timeSlot` (a 3-way rotation) and hardcoded every duration to
 * 120 minutes — and it SILENTLY DROPPED every free-text/external item, because a cart row with no
 * `serviceId` joined to nothing and had no columns of its own to read. The trip row carries all
 * four as real columns. Including free-text items is a deliberate improvement, not a side effect:
 * they are part of the plan, so an optimizer that never saw them was optimizing a subset.
 */
import { and, asc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { db } from "../db";
import { itineraryItems, providerServices } from "@shared/schema";
import { itineraryItemIsExpertWork } from "@shared/itinerary-item-expert";
import { itineraryItemIsMachineProtected } from "@shared/itinerary-item-lock";
import { rowCoordinatesTrusted } from "@shared/ai-place-text";
import { factPointsForTrip, factsForTrip } from "./content-facts/place-facts.service";
import type { FixedCommitment, ItineraryItem as OptimizerBaselineItem } from "../itinerary-optimizer";

export type { OptimizerBaselineItem };

/** The two states the optimizer may re-plan. */
const OPTIMIZABLE_STATUSES = ["in_planning", "ready_for_checkout"] as const;
/** Read, but only ever as an immovable constraint. */
const CONSTRAINT_STATUS = "purchased";

export interface TripOptimizerInputs {
  /** `in_planning` + `ready_for_checkout`, in plan order (day, then sortOrder). */
  baselineItems: OptimizerBaselineItem[];
  /** `purchased` + D3 expert work — prompt constraints only; never emitted, never re-planned. */
  fixedCommitments: FixedCommitment[];
  /** Honest counts for logging/diagnostics (§13 — reported, never inferred). `purchased` counts
   *  ONLY purchased rows; D3 expert-work constraints carry their own count, so the two classes
   *  a fixedCommitment can belong to are never conflated. */
  counts: { optimizable: number; purchased: number; expertProtected: number };
}

/**
 * itinerary_items.itemType → optimizer serviceType.
 *
 * These are TWO DIFFERENT VOCABULARIES and this is a deliberate map, not a rename. The target
 * vocabulary is load-bearing in three places, each checked per row below:
 *   (1) `COMMODITY_TYPES` in itinerary-optimizer.ts — an EXACT-match set that makes an item
 *       ineligible for marquee "protected item" status (a hotel must always be replaceable).
 *   (2) `mapServiceTypeToCategory` in smart-sequencing.service.ts — SUBSTRING matching that drives
 *       the metrics buckets (active / relaxation / travel / dining minutes, diversity, intensity).
 *   (3) the apply-to-trip ROUND TRIP: `plancard.routes.ts` writes `itemType: item.serviceType`
 *       back onto the trip item, so whatever we emit here can come back as an itemType later.
 *
 * | itemType        | → serviceType   | (1) commodity? | (2) metrics category      | (3) round-trips |
 * |-----------------|-----------------|----------------|---------------------------|-----------------|
 * | activity        | `activity`      | no (marquee-eligible: a $500 private activity SHOULD be protected) | `sightseeing` (the mapper's documented default) | ✓ |
 * | meal            | `meal`          | no             | `dining_light` (via `includes('meal')`) | ✓ |
 * | transport       | `transport`     | YES            | `transport`               | ✓ |
 * | accommodation   | `accommodation` | YES            | `accommodation`² (relaxation-bucket, own cost category) | ✓ |
 * | free_time       | `free_time`     | no             | `free_time`² (excluded from every time bucket — widens the derived free-time gap instead of being miscounted as active) | ✓ |
 * | meeting         | `meeting`       | no             | `sightseeing`¹            | ✓ |
 * | checkpoint      | `checkpoint`    | no             | `sightseeing`¹            | ✓ |
 *
 * ¹ `mapServiceTypeToCategory` still has no `meeting` bucket — that string matches no rule and
 *   falls to its `sightseeing` default. That is PRE-EXISTING behaviour of the metrics mapper (the
 *   cart read fed it raw `provider_services.serviceType`, which has the same hole), and inventing a
 *   category here to paper over it would be a fabrication. Recorded, not silently "fixed".
 * ² FIX 4b (W1c polish) closed the `accommodation`/`free_time` half of this hole — the mapper now
 *   recognizes both (mapping honestly from the same existing `itineraryItemTypeEnum` vocabulary,
 *   no new item type), so they no longer silently inherit `sightseeing`'s active-time miscount.
 *   `meeting` is unchanged/still open.
 *
 * The map lands on identity for all seven values — but only AFTER checking each one against those
 * three consumers, and the two that matter (`transport`, `accommodation`) are exactly the members
 * of `COMMODITY_TYPES` they need to be. Choosing a different string for `activity` (e.g. the
 * mapper's `sightseeing` default) would have produced identical metrics but CORRUPTED the round
 * trip, writing a non-enum `itemType` back onto the trip.
 */
const ITEM_TYPE_TO_SERVICE_TYPE: Record<string, string> = {
  activity: "activity",
  meal: "meal",
  transport: "transport",
  accommodation: "accommodation",
  free_time: "free_time",
  meeting: "meeting",
  checkpoint: "checkpoint",
};

/**
 * `itemType` is NOT guaranteed to hold an `itineraryItemTypeEnum` value: apply-to-trip writes the
 * optimizer's own `serviceType` into it, so a previously-optimized trip carries round-trip residue
 * like `sightseeing` / `transportation` / `photography`. An unmapped value is therefore already in
 * the TARGET vocabulary — passing it through preserves fidelity; forcing it to `activity` would
 * throw away a real signal (e.g. it would un-commodity a `transportation` item and make it
 * marquee-protectable).
 */
function mapItemTypeToServiceType(itemType: string | null | undefined): string {
  const raw = (itemType ?? "").trim();
  if (!raw) return "activity"; // the column's own default; never `undefined`-by-accident
  return ITEM_TYPE_TO_SERVICE_TYPE[raw] ?? raw;
}

/**
 * Real `startTime` → time slot. The cart read had no start time at all and rotated
 * morning/afternoon/evening by array index; here the rotation is only the FALLBACK, used when the
 * item genuinely has no start time (§13 — a derived value where one exists, an honest placeholder
 * where none does).
 */
const TIME_SLOT_ROTATION = ["morning", "afternoon", "evening"] as const;

function deriveTimeSlot(startTime: string | null | undefined, index: number): string {
  const match = /^(\d{1,2}):(\d{2})/.exec((startTime ?? "").trim());
  if (match) {
    const hour = Number(match[1]);
    if (Number.isFinite(hour) && hour >= 0 && hour <= 23) {
      if (hour < 12) return "morning";
      if (hour < 17) return "afternoon";
      return "evening";
    }
  }
  return TIME_SLOT_ROTATION[index % TIME_SLOT_ROTATION.length];
}

/** decimal columns arrive as strings; a non-numeric/absent value is honestly `undefined`. */
function toNumber(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined;
  const n = typeof value === "number" ? value : parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
}

/** A real lat/lng pair or nothing — a half coordinate is no point (§13). */
function toPoint(lat: string | number | null | undefined, lng: string | number | null | undefined): { lat: number; lng: number } | null {
  const a = toNumber(lat);
  const b = toNumber(lng);
  return a != null && b != null ? { lat: a, lng: b } : null;
}

/**
 * Load the optimizer's inputs from a trip. The caller is responsible for authorizing the trip
 * FIRST (`authorizeTripLogistics`) — this function performs no authorization and must never be
 * called with an unauthorized tripId.
 */
export async function loadTripOptimizerInputs(tripId: string): Promise<TripOptimizerInputs> {
  const rows = await db
    .select({ item: itineraryItems, service: providerServices })
    .from(itineraryItems)
    // The join exists for two fields only: the REAL catalog `serviceType` and the REAL
    // `averageRating`. Both are honest-or-absent — there is no `?? 4.5` anywhere in this file.
    .leftJoin(providerServices, eq(itineraryItems.providerServiceId, providerServices.id))
    .where(
      and(
        eq(itineraryItems.tripId, tripId),
        // `with_expert` is absent from this list BY CONTRACT, not by accident.
        inArray(itineraryItems.routingStatus, [...OPTIMIZABLE_STATUSES, CONSTRAINT_STATUS]),
      ),
    )
    .orderBy(asc(itineraryItems.dayNumber), asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt));

  const baselineItems: OptimizerBaselineItem[] = [];
  const fixedCommitments: FixedCommitment[] = [];
  let expertProtected = 0;

  // V-1: a stop is located the way the slip locates it — its own row point only when
  // `rowCoordinatesTrusted` (an AI stop whose location is only an area carries a ward/city centroid,
  // never a place), then the linked listing's point (our own durable data, authoritative for a
  // linked stop), then Google's cached `location` fact. The fact point is read only when some stop
  // has no durable point, and rides on `placesPoint` — in memory for the run, never saved (LD 57).
  const durablePoint = (item: (typeof rows)[number]["item"], service: (typeof rows)[number]["service"]) =>
    (rowCoordinatesTrusted(item) ? toPoint(item.latitude, item.longitude) : null) ??
    toPoint(service?.latitude ?? null, service?.longitude ?? null);
  const needsFacts = rows.some(({ item, service }) => !durablePoint(item, service));
  const factPoints = needsFacts
    ? await factPointsForTrip(tripId).catch((err) => {
        console.warn("[optimizer-baseline] place-fact points unavailable (non-critical):", (err as Error).message);
        return new Map<string, { lat: number; lng: number }>();
      })
    : new Map<string, { lat: number; lng: number }>();
  // V-1b (ledger `2026-10-12-v1b-google-version-legs`): a Google point carries the fact's fetch time,
  // so a version leg ending at it is stamped `coord_source='google'` like a plan leg (R311). Found the
  // way the plan-leg engine finds it: the unexpired Places `location` fact whose value IS the point.
  const factViews = factPoints.size > 0 ? await factsForTrip(tripId).catch(() => ({} as Record<string, any[]>)) : {};
  const fetchedAtFor = (itemId: string, p: { lat: number; lng: number }): Date | null => {
    const g = ((factViews as Record<string, any[]>)[itemId] ?? []).find(
      (f: any) => !f.stale && f.factType === "location" && f.origin === "places_api" && Number(f.value?.lat) === p.lat && Number(f.value?.lng) === p.lng,
    );
    const at = g?.checkedAt ? new Date(g.checkedAt) : null;
    return at && Number.isFinite(at.getTime()) ? at : null;
  };

  for (const { item, service } of rows) {
    // Idea (day_number NULL): not on a day — the baseline and its schedule arithmetic are day-keyed.
    if (typeof item.dayNumber !== "number") continue;
    // D3: expert work joins the constraint class WHATEVER its routing status — an in_planning
    // row carrying an expert's note, or authored by the expert, is paid human work the optimizer
    // may see (as a fixed point) but never move, replace, or drop.
    // R-ah (ledger `2026-10-03-item-locks`): a LOCKED row joins the same constraint class — the
    // optimizer sees it as a fixed point and its output leaves it in place.
    if (item.routingStatus === CONSTRAINT_STATUS || itineraryItemIsMachineProtected(item)) {
      if (itineraryItemIsExpertWork(item) && item.routingStatus !== CONSTRAINT_STATUS) {
        expertProtected++;
      }
      fixedCommitments.push({
        id: item.id,
        name: item.title,
        dayNumber: item.dayNumber,
        startTime: item.startTime ?? undefined,
        location: item.locationName ?? undefined,
        providerServiceId: item.providerServiceId ?? undefined,
      });
      continue;
    }

    const index = baselineItems.length;
    baselineItems.push({
      id: item.id,
      // Step 5 (migration 343): this baseline stop IS this plan item.
      planItemId: item.id,
      // The catalog link the whole Lane 5a thread exists to preserve — carried straight through to
      // the baseline variant insert. NULL/undefined for a free-text item, never a guess (§13).
      providerServiceId: item.providerServiceId ?? undefined,
      name: item.title,
      description: item.description ?? undefined,
      // A catalog-linked item keeps the catalog's own richer serviceType — byte-identical to the
      // value the cart read produced for the same service. Only free-text items (which the cart
      // read dropped entirely) fall back to the itemType map above.
      serviceType: service?.serviceType ?? mapItemTypeToServiceType(item.itemType),
      price: toNumber(item.estimatedCost),
      // §13: the service's REAL aggregate or nothing. A free-text item has no rating source.
      rating: service?.averageRating ? toNumber(service.averageRating) : undefined,
      location: item.locationName ?? undefined,
      // Real coordinates only (ledger 2026-08-22-optimizer-catalog-honesty): the item's own TRUSTED
      // pin, else the linked catalog row's (migration-129 real columns). Both are durable sources and
      // flow onto the baseline variant items so `calculateTransportLegs` can run. An unlocated stop
      // stays undefined here — never geocoded or guessed (§13).
      ...(() => {
        const durable = durablePoint(item, service);
        if (durable) return { latitude: durable.lat, longitude: durable.lng };
        const fact = factPoints.get(item.id);
        return fact ? { placesPoint: fact, placesFetchedAt: fetchedAtFor(item.id, fact) } : {};
      })(),
      // Missing stays missing. The optimizer may research an explicit duration, but this adapter
      // never fabricates one merely to make schedule arithmetic convenient.
      duration: item.durationMinutes ?? undefined,
      // REAL day number — a dated row's own day. An Idea (day_number NULL) never reaches here (skipped above).
      dayNumber: item.dayNumber,
      startTime: item.startTime ?? undefined,
      endTime: item.endTime ?? undefined,
      timeSlot: deriveTimeSlot(item.startTime, index),
      // Drop policy a (Lane 6 residue): an in-checkout item is schedule-movable but never
      // droppable — the generator rejects any variant that omits it (fail-closed, ruling 15).
      mustRetain: item.routingStatus === "ready_for_checkout",
    });
  }

  return {
    baselineItems,
    fixedCommitments,
    counts: { optimizable: baselineItems.length, purchased: fixedCommitments.length - expertProtected, expertProtected },
  };
}

/**
 * The optimizer's service catalog — the ONE query both optimizer entry points use
 * (ledger 2026-08-22-optimizer-catalog-honesty; L6 — never re-implemented per surface).
 *
 * Two rules, both defects in the previous inline pulls (found by the Aug 22 optimizer audit):
 *  - `approval_status = 'approved'` — the optimizer feeds traveler-facing variants and upsells,
 *    so it is a public read and gates on approval like every other public `provider_services`
 *    surface (F2 read-side gate). The old pulls filtered `status='active'` only, so a
 *    born-`submitted` listing could be offered to the AI and reach a traveler.
 *  - destination scoping — the old pulls took an arbitrary, unordered 100 rows across ALL
 *    markets, so a Kyoto trip could be offered mostly (or only) other cities' inventory. The
 *    filter matches the upsell query's existing precedent (`location ILIKE city|destination`).
 *    Zero matches ⇒ the AI is offered NO catalog rows and may only propose free-text activities
 *    (`providerServiceId` NULL) — honest emptiness, never another city's services (§13).
 */
export async function loadOptimizerCatalog(destination: string | null | undefined) {
  return db
    .select()
    .from(providerServices)
    .where(optimizerCatalogLivenessWhere(destination))
    .limit(100);
}

/**
 * THE ONE LIVENESS PREDICATE for a catalog listing the optimizer or an AI proposal may name
 * (ledger `2026-09-16-l16-lane1-review-fixes`; §18 rule 1).
 *
 * "Active AND approved AND scoped to this destination" was spelled once, inline, in
 * `loadOptimizerCatalog` above. The AI-proposal apply then re-validated a NAMED listing by
 * set-membership in that reader's result — which is `.limit(100)` with no `ORDER BY`, so on a
 * destination carrying more than 100 live listings a perfectly live one could fall outside the page
 * and be refused as `listing_unavailable`: a false claim (§13) on a PAID rail. The fix is to check a
 * named listing BY ID under the SAME predicate, and the only way two callers can share a predicate
 * without drifting is for it to be written down ONCE. `loadOptimizerCatalog` pages over it;
 * `proposal-charge.service.ts` ANDs it with `inArray(id, …)` and no page. Nothing about the
 * optimizer's own reader — its page, its lack of order, its unscoped no-destination arm — changed.
 *
 * A comparison with no destination (nullable column) gets the unscoped active+approved set — there
 * is no city to scope to, and inventing one would be a guess (§13).
 */
export function optimizerCatalogLivenessWhere(destination: string | null | undefined): SQL {
  const city = destination?.split(",")[0]?.trim() ?? "";
  const locationScope =
    city.length > 0
      ? or(
          ilike(providerServices.location, `%${city}%`),
          ilike(providerServices.location, `%${destination}%`),
        )
      : undefined;
  // `and()` with at least one clause is never undefined; the two status clauses are unconditional.
  return and(
    eq(providerServices.status, "active"),
    eq(providerServices.approvalStatus, "approved"),
    ...(locationScope ? [locationScope] : []),
  ) as SQL;
}
