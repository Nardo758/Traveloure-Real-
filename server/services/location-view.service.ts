/**
 * Location View aggregation orchestrator (v2 spec §3, §5, §10 — Phase 1b-3).
 *
 * Fans out, in parallel, to the three endpoints that already exist:
 *   - travelpulse/cities/:cityName            (hero + gems + happening-now)
 *   - travelpulse/ai-recommendations/...      (hotels + activities)
 *   - travelpulse/fever-events/:cityName      (events)
 *
 * Calls services directly (not via HTTP) to avoid serialization round-trips.
 * Each section returns a `{ data, error }` envelope so one failing source
 * never blanks the whole location view — the failure mode the spec exists
 * to avoid is the beautiful-empty-page.
 *
 * Also surfaces the seeded neighborhoods for the page (`city_neighborhoods`),
 * since the Phase 3 ecosystem-unit needs them alongside the rest.
 *
 * Phase 262: also returns DB-sourced hidden gems and active platform services.
 */

import { hideBlockedGemImage, hideBlockedListingImages, photoBlocks } from "./place-photo-blocks.service";
import { db } from "../db";
import { resolveCanonicalCity } from "../utils/canonical-city";
import { notConciergePoolListingSql } from "./expert-routability";
import { notTestOwnerListingSql } from "./test-account";
import { publicListingOwnerSql } from "./public-listing-owner";
import { notRideListingSql } from "./ride-listings";
import { cityNeighborhoods, travelPulseHiddenGems, providerServices, serviceProviderForms, serviceCategories, expertNeighborhoods, users, dmoRawContent, dmoExtractedPlaces, travelPulseCalendarEvents, feverEventCache, marketProfiles, areaCovers } from "@shared/schema";
import { eq, sql, and, or, isNull, ilike, inArray, notInArray, asc, desc, gte } from "drizzle-orm";
import { travelPulseService } from "./travelpulse.service";
import { feverService } from "./fever.service";
import { toPublicFeverEvents } from "./fever-public";
import { resolveBookability } from "@shared/bookability";
import { toGemTeaser } from "@shared/gem-teaser";
import { gemMapPoint } from "@shared/gem-map-point";
import { visibleGemCondition } from "./gem-visibility";
import type { GemCuratedBy } from "@shared/gem-curated-by";
import { buildTrendContext, normalizeInventoryClass, type InventoryClass } from "@shared/discover-stub";
import {
  DEFAULT_RESOLUTION_CLASS,
  isValidResolutionSubclass,
  RESOLUTION_CLASSES,
  type ResolutionClass,
  type ResolutionSubclass,
} from "@shared/trailhead-resolution";
import { sortByFeaturedAdjusted } from "./featured-sort";
import type { ListingServiceType } from "@shared/service-type-query";
import { logger } from "../infrastructure/logger";
import { marketIsOpen } from "@shared/ticker";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { placesMarketFor } from "@shared/places-path";
import { getLaunchMarketSlug, getLiveMarketSlugs } from "./platform-flags";
import { resolveMarketSlug } from "./trend-engine/operating-markets";
import { locationViewCacheable, marketCountryFor } from "./location-view-rules";
import { stripLegacyCrowdFields } from "@shared/public-crowd";
import { tileHookKey } from "@shared/tile-hook";
import { localDate } from "@shared/city-events";
import { loadApprovedTileHooks } from "./tile-hooks.service";
import { fallbackAreaFor } from "@shared/market-blueprint";
import { invalidateMarketTimeZoneCache } from "./market-timezone.service";
import { slugifyMarket } from "@shared/market-builder";
import { filterPastEventsForCity } from "./city-events.service";
import { getMarketByCityName, timezoneForMarket } from "./trend-engine/operating-markets";

/**
 * ── FP-1 / B4 (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1) ─────────────────────────────────
 * CITY SCOPING — prefer the STRUCTURED column, keep the old behavior as the fallback.
 *
 * This read used to be a single `ilike(location, '%<city>%')` over a free-text field the console
 * does not always collect. On one real Kyoto catalog that excluded 7 of 11 listings: two because
 * the provider typed neighbourhoods ("Arashiyama, Sagano, Kinkaku-ji") instead of the city name,
 * five because their `location` is the literal column default `'Unknown'`.
 *
 * The predicate now reads:
 *   city = '<city>'                       — the structured, server-derived column (utils/service-city.ts)
 *   OR (city IS NULL AND location ILIKE …) — grandfathering: rows predating the derivation
 *
 * Two properties this shape has and the old one did not:
 *  - A row whose `city` says OSAKA can no longer be dragged onto the Kyoto page by the word
 *    "Kyoto" appearing anywhere in its prose. Structured wins where it exists.
 *  - A row with NO city and NO matching prose stays honestly ABSENT rather than being guessed
 *    into some city (§13). It becomes visible by its owner naming a neighborhood, not by us
 *    inferring one.
 */
/**
 * 2026-08-27-neighbourhood-slug-match — gems/services store a free-text
 * `neighborhood` value; some rows use the seeded slug ("gion"), others the
 * display name ("Bandra", "Fort / Kala Ghoda"), and slugs themselves mix
 * hyphens and underscores ("kawaramachi-sanjo" vs "fushimi_inari"). A raw
 * equality join against `cityNeighborhoods.slug` silently drops any
 * mismatched row from that neighbourhood's gemCount/serviceCount/gems —
 * which then drops the neighbourhood out of the client feed entirely (its
 * section chrome disappears along with the content). Normalize BOTH sides
 * the same way before comparing so slug-vs-name and hyphen-vs-underscore
 * differences collapse to one key. This is a matching fix, not a
 * composition change — these rows were always meant to be members.
 */
export function normalizeNeighborhoodKey(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function cityScopePredicate(cityName: string) {
  return or(
    eq(providerServices.city, cityName),
    and(isNull(providerServices.city), ilike(providerServices.location, `%${cityName}%`)),
  );
}

/** Resolved gem attribution — the expert behind `curated_by_expert_id`, or null.
 *  Canonical shape lives in @shared/gem-curated-by; re-exported for server callers. */
export type { GemCuratedBy };

/**
 * FU-R3-1 (ledger `2026-11-05-fu-r3-places-gems`): THE traveler gem read for a city — the city page's gem section and
 * `/places/{city}` both call this, so the two pages list the same gems. `travel_pulse_hidden_gems` for the city, kept
 * only while not withdrawn (`visibleGemCondition`, `hidden_at IS NULL`), DESC by gemScore (fixed Aug 29 2026 — was
 * ascending). CS-1 item 1: no image of a place under a no_photos block. Attribution (ruling 1), then the ruled TEASER
 * projection (ruling 3) — deep fields never leave the server. Bookability is DERIVED (never stored) by the one resolver.
 * `ai_discovered_gems` is never read by a public page (CMS-1).
 */
/**
 * FU-R3-1: `/places/{city}`'s read. The same market rule as the city page (CITY-1: a market that is not open lists no
 * gems), then the same `listTravelerCityGems`. Null = the segment names no operating market (the page answers not found).
 */
export async function listPlacesForMarket(segment: string): Promise<{ city: string; open: boolean; gems: Awaited<ReturnType<typeof listTravelerCityGems>> } | null> {
  const m = placesMarketFor(segment);
  if (!m) return null;
  const [launch, live] = await Promise.all([getLaunchMarketSlug(), getLiveMarketSlugs()]);
  if (!marketIsOpen(m.marketKey, { launch, live, beta: [], dates: {} })) return { city: m.cityName, open: false, gems: [] };
  return { city: m.cityName, open: true, gems: await listTravelerCityGems(m.cityName) };
}

export async function listTravelerCityGems(cityName: string) {
  const rows = await db
    .select()
    .from(travelPulseHiddenGems)
    .where(and(eq(travelPulseHiddenGems.city, cityName), visibleGemCondition()))
    .orderBy(desc(travelPulseHiddenGems.gemScore));
  const blocks = await photoBlocks();
  const attributed = await attachGemAttribution(rows.map((g) => hideBlockedGemImage(g, blocks)));
  const byId = new Map(rows.map((row) => [String(row.id), row]));
  // Owner ruling, Dec 10 2026: a gem's Details draws the same pins-only map an event does, so the LIST carries the
  // point beside the teaser. The ruled teaser projection is untouched (its key set stays exactly GEM_TEASER_KEYS); a row
  // with a blank or unusable pair simply has no point and its Details draws no map block.
  return attributed.map((gem) => {
    const teaser = toGemTeaser(gem);
    return { ...teaser, ...(gemMapPoint(byId.get(String(gem.id))) ?? {}), bookability: resolveBookability(teaser) };
  });
}

/**
 * Gem attribution (2026-08-29 Replit-audit ruling 1): reuse the EXISTING
 * `travel_pulse_hidden_gems.curated_by_expert_id` column — never fabricate a
 * byline. A gem gets `curatedBy` ONLY when its curator id resolves to a real
 * user row (soft FK, so a dangling id yields null, not a guessed name — §13).
 * One bulk users lookup for the whole gem set; no N+1.
 */
export async function attachGemAttribution<T extends { curatedByExpertId?: string | null }>(
  rows: T[],
): Promise<Array<T & { curatedBy: GemCuratedBy | null }>> {
  const curatorIds = Array.from(
    new Set(rows.map((r) => r.curatedByExpertId).filter((id): id is string => !!id)),
  );
  const curatorById = new Map<string, GemCuratedBy>();
  if (curatorIds.length > 0) {
    const curatorRows = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        profileImageUrl: users.profileImageUrl,
      })
      .from(users)
      .where(inArray(users.id, curatorIds));
    for (const row of curatorRows) curatorById.set(row.id, row);
  }
  return rows.map((row) => ({
    ...row,
    curatedBy: (row.curatedByExpertId && curatorById.get(row.curatedByExpertId)) || null,
  }));
}

export interface SectionResult<T> {
  data: T | null;
  error: string | null;
}

export interface NeighborhoodLocalExpert {
  id: string;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
}

export interface Neighborhood {
  id: string;
  city: string;
  country: string;
  name: string;
  slug: string;
  centroidLat: string;
  centroidLng: string;
  radiusKm: string | null;
  description: string | null;
  isFeatured: boolean | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  gemCount: number;
  serviceCount: number;
  /** Top gems (up to 6) pre-fetched for the city feed bento grid. */
  gems: any[];
  /** One local expert covering this neighborhood (expert_neighborhoods, deterministic pick), or null. */
  localExpert: NeighborhoodLocalExpert | null;
}

/** The city's own calendar day: profile zone first, static market zone, then UTC. */
export function cityTodayIso(
  profileTimeZone: string | null | undefined,
  marketKey: string | null | undefined,
  now: Date = new Date(),
): string {
  return localDate(now, profileTimeZone || timezoneForMarket(marketKey));
}

export interface LocationViewPayload {
  city: string;
  country: string | null;
  generatedAt: string;
  hero: SectionResult<any>;
  recommendations: SectionResult<any>;
  events: SectionResult<any>;
  neighborhoods: SectionResult<Neighborhood[]>;
  /** All hidden gems for the city from the DB (all placeTypes, all neighborhoods). */
  gems: SectionResult<any[]>;
  /** Active provider services for the city from the DB. */
  services: SectionResult<any[]>;
  /**
   * Operation Trailhead T4.3 — PUBLISHED scraped/DMO stubs for this market.
   * External inventory (facts-and-links, NEVER a bookable platform service): the client
   * renders these with a DISTINCT card treatment so a traveler can never mistake one for a
   * bookable listing. `trendContext` is the T4.4 render-time headline (never stored on a row).
   */
  externalStubs: SectionResult<ExternalStubsSection>;
  /**
   * CITY-1 (ledger `2026-11-04-city1-marquee-defaults`): the operating market this city belongs to, or null.
   * `marketOpen:false` = an operating market that is neither the marquee nor live: the payload is REDUCED to the city
   * header — every feed section is empty — and the page shows the status, the waitlist and the apply links only.
   */
  market: string | null;
  marketOpen: boolean;
  cityTimeZone?: string;
  fallbackArea?: { name: string; slug: string; tagline: string };
  areaCovers?: Record<string, any>;
}

/** CITY-1: the reduced payload for an operating market that is not open (no gems, events, listings or stubs). */
export function closedMarketLocationView(market: string, cityName: string, country: string | null): LocationViewPayload {
  const empty = <T,>(data: T): SectionResult<T> => ({ data, error: null });
  return {
    city: cityName,
    country,
    generatedAt: new Date().toISOString(),
    hero: empty(null),
    recommendations: empty([]),
    events: empty({ events: [], total: 0, page: 1, totalPages: 0, city: null }),
    neighborhoods: empty([]),
    gems: empty([]),
    services: empty([]),
    externalStubs: empty({ trendContext: null, stubs: [] }),
    market,
    marketOpen: false,
  };
}

/** One published external stub (a DMO guide) + its located child places. */
export interface ExternalStub {
  id: string;
  inventoryClass: InventoryClass;   // 'external' — carried so the client card treatment is honest
  // Trailhead T3 — the resolution PASS's stored class drives the CTA the card renders (T3.4). Until a
  // pass runs, every stub is 'external' and the card behaves exactly as under T4 (inert mechanism).
  //   provider  → internal listing CTA (NO outbound); resolutionRef = provider_services.id
  //   affiliate → monetized partner CTA via the agent/short-link rail; resolutionRef = program+product ref
  //   external  → source-link CTA (the T4.3 behavior)
  resolutionClass: ResolutionClass;
  resolutionSubclass: ResolutionSubclass | null;
  resolutionRef: string | null;
  name: string;
  city: string;
  country: string;
  neighborhood: string | null;
  contentType: string;              // the stub's category grain
  shortDescription: string | null;  // facts only — never scraped prose as editorial voice
  primaryImageUrl: string | null;
  /** The source link the click-out CTA rides (tracked via the affiliate_clicks rail). */
  sourceUrl: string;
  sourcePageTitle: string | null;
  license: string | null;           // ODbL/attribution obligation travels with the card
  /** Located child places only (unlocated stay honestly off the map). */
  places: Array<{ id: string; name: string; position: number; latitude: string | null; longitude: string | null }>;
  placeCount: number;
}

export interface ExternalStubsSection {
  /** Honest ceiling copy: "‹Market› is trending · ‹Event› approaching", or null. Render-time only. */
  trendContext: string | null;
  stubs: ExternalStub[];
}

export interface LocationViewOptions {
  /** ISO month 1-12; defaults to current month for the events window. */
  month?: number;
  /** ISO year; defaults to current year. */
  year?: number;
  /** Cap on recommendations + events lists. */
  limit?: number;
  /** ISO date string (YYYY-MM-DD) for date-aware planning mode. Passed through to payload; no behavior change yet. */
  date?: string;
  /** CN-1c. When set, the services section is that listing type only. */
  serviceType?: ListingServiceType;
}

const SECTION_TIMEOUT_MS = 12_000;

/**
 * R2-2: the partner (Fever) event read gets its own, much shorter budget. It is an EXTERNAL call on
 * the request path, and the section already has its own events in hand before it starts; giving it
 * the section's full 12s meant one slow partner hop deleted the city's own rows from the page.
 */
const PARTNER_EVENTS_TIMEOUT_MS = 3_000;

// R2-2's two rules live in a DB-FREE module: this file's graph opens the database, and a no-DB pin
// lane that imported it died on "DATABASE_URL must be set". See `location-view-rules.ts`.

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`[location-view] ${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

async function settle<T>(
  label: string,
  promise: Promise<T>,
): Promise<SectionResult<T>> {
  try {
    const data = await withTimeout(promise, SECTION_TIMEOUT_MS, label);
    return { data, error: null };
  } catch (err: any) {
    console.error(`[location-view] ${label} section failed:`, err?.message ?? err);
    return { data: null, error: err?.message ?? "Unknown error" };
  }
}

function deriveEventWindow(opts: LocationViewOptions): { startDate: string; endDate: string } {
  const now = new Date();
  const year = opts.year ?? now.getFullYear();
  const month = opts.month ?? now.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const endDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { startDate, endDate };
}

interface CacheEntry {
  payload: LocationViewPayload;
  expiresAt: number;
}

const locationViewCache = new Map<string, CacheEntry>();

/**
 * Drop cached city payloads for one city. A listing that just left the
 * approved-and-active gate (Row 307: a serviceType change returns it to review)
 * must not keep showing on /city/:slug for the rest of this cache window.
 * Keys are `v5|<city>:<country>`, and a later type filter may append more
 * after the country. The city is the segment before the first colon.
 */
export function invalidateLocationViewCache(cityName: string | null | undefined): void {
  const city = (cityName ?? "").trim().toLowerCase();
  if (!city) return;
  const drop: string[] = [];
  locationViewCache.forEach((_entry, key) => {
    if (!key.startsWith("v5|")) return;
    const rest = key.slice(3);
    const sep = rest.indexOf(":");
    const cachedCity = (sep === -1 ? rest : rest.slice(0, sep)).trim().toLowerCase();
    if (cachedCity === city) drop.push(key);
  });
  for (const key of drop) locationViewCache.delete(key);
}

/** One invalidation point for market profile and cover writes. */
export function invalidateMarketViewCaches(cityName: string | null | undefined): void {
  invalidateLocationViewCache(cityName);
  invalidateMarketTimeZoneCache(slugifyMarket(cityName ?? ""));
}

class LocationViewService {
  async getLocationView(
    cityName: string,
    country: string | null,
    opts: LocationViewOptions = {},
  ): Promise<LocationViewPayload> {
    // Case-insensitive city match: normalize the incoming name to its canonical
    // stored casing FIRST, so a mis-cased URL (/kyoto) resolves the same non-empty
    // feed as /Kyoto. The marketplace reads below use case-sensitive `eq()` against
    // the title-case canonical ("Kyoto"); without this, `kyoto` returned an HTTP-200
    // but partially-EMPTY feed (neighborhoods/gems/services all []). An unknown city
    // is left unchanged ⇒ honestly empty (§13). Done before the cache key so all
    // casings of one city share a cache entry.
    cityName = (await resolveCanonicalCity(cityName)) ?? cityName;

    // CITY-1: an operating market that is not open gets the reduced payload, never its feed. Read before the cache,
    // so a market an admin opens shows its feed on the next read (the reduced payload is not cached).
    const market = resolveMarketSlug(cityName);
    if (market) {
      const [launch, live] = await Promise.all([getLaunchMarketSlug(), getLiveMarketSlugs()]);
      if (!marketIsOpen(market, { launch, live, beta: [], dates: {} })) {
        const m = OPERATING_MARKETS.find((x) => x.marketKey === market)!;
        return closedMarketLocationView(market, m.cityName, country ?? m.country);
      }
    }

    // v4: payload shape change — neighborhoods now carry localExpert (Feed v2 F8).
    // v5: payload shape change — adds externalStubs (Trailhead T4.3 published scraped stubs).
    // A serviceType read uses its own entry. The unfiltered key stays v5|city:country.
    const cacheKey = opts.serviceType
      ? `v5|${cityName}:${country ?? ""}|serviceType:${opts.serviceType}`
      : `v5|${cityName}:${country ?? ""}`;
    const cached = locationViewCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }

    const limit = opts.limit ?? 20;
    const { startDate, endDate } = deriveEventWindow(opts);

    // Hero / pulse / happening (drives neighborhood lookup country fallback too)
    const heroPromise = travelPulseService.getCityIntelligence(cityName);

    // AI recommendations — needs country. If caller didn't pass one, we try to
    // pull it off the hero result before firing the call. That's a small
    // sequential chain inside the otherwise-parallel fan-out.
    const recommendationsPromise = (async () => {
      let countryForCall = country;
      if (!countryForCall) {
        try {
          const hero = await heroPromise;
          countryForCall = (hero as any)?.country ?? null;
        } catch {
          // hero failure already surfaces via the hero envelope; skip recs.
        }
      }
      if (!countryForCall) {
        // R2-2: derive it from the MARKET before giving up. `?country` is an optimisation, not a
        // requirement — an operating market already knows its own country, so a caller that omits
        // the param (the Kyoto page does) must not lose the whole recommendations section.
        countryForCall = marketCountryFor(cityName);
      }
      if (!countryForCall) {
        throw new Error("country unknown — pass ?country= to fetch AI recommendations");
      }
      const { aiRecommendationEngineService } = await import("./recommendation.service");
      return aiRecommendationEngineService.getAIEnhancedRecommendations(
        { cityName, country: countryForCall },
        limit,
      );
    })();
    // A handler attached at CREATION (ledger `2026-10-08-location-view-recs-rejection`). This
    // promise can reject at once (a city with no known country) while the fan-out below is still
    // awaiting other work, and `settle()` attaches its handler only later — so Node reported the
    // rejection as unhandled and charged it to whatever ran then (PL3, red on main). The original
    // promise is unchanged: `settle()` still receives the rejection and the page renders the
    // section's honest error exactly as before. This handler only says it out loud, never silently.
    recommendationsPromise.catch((err: any) => {
      logger.warn({ city: cityName, reason: err?.message ?? String(err) }, "recommendations prefetch failed");
    });

    // Events — R4-1 (round 4): the city's own `city_events` rows ALWAYS (no partner key, no live call), then the partner's
    // (Fever) events ONLY when the row is in `fever_event_cache` once this request's cache write has settled: the save
    // resolver reads that cache, so a card the rail cannot resolve is never rendered (production answered
    // `400 unknown_source` for a listed, uncached event). A failed partner read leaves the city events standing.
    const eventsPromise = (async () => {
      const { listCityEventsForLocation } = await import("./city-events.service");
      const own = await listCityEventsForLocation(cityName).catch((err: any) => {
        logger.warn({ city: cityName, reason: err?.message ?? String(err) }, "[city-events] location list failed");
        return [] as Array<Record<string, unknown>>;
      });
      let partner: Awaited<ReturnType<typeof toPublicFeverEvents>> = [];
      try {
        // R2-2: the partner read gets its OWN short budget. It used to ride the section's full 12s,
        // so a slow Fever response took the CITY'S OWN events down with it — `own` was already in
        // hand, but the section rejected at the timeout and the page rendered an empty list. A
        // partner timeout now costs only the partner half, which is the documented posture ("a
        // failed partner read leaves the city events standing").
        const result = await withTimeout(
          feverService.searchEvents({
            city: cityName,
            startDate,
            endDate,
            limit,
            sortBy: "date",
          }),
          PARTNER_EVENTS_TIMEOUT_MS,
          "fever events",
        );
        if (result && result.events.length > 0) {
          // R3-17: the listed events are cached by their own id. Awaited now, so the filter below sees this write.
          await feverService.cacheListedEvents(cityName, result.events).catch((err: any) => {
            logger.warn({ city: cityName, reason: err?.message ?? String(err) }, "[fever] listed-event cache write failed");
          });
          const ids = result.events.map((e) => String(e.id));
          const cached = new Set(
            (await db.select({ id: feverEventCache.eventId }).from(feverEventCache).where(inArray(feverEventCache.eventId, ids))).map((r) => r.id),
          );
          const resolvable = result.events.filter((e) => cached.has(String(e.id)));
          // SH-1 Q7.4: the destination page never carries a Fever amount or partner URL.
          partner = await toPublicFeverEvents(resolvable);
        }
      } catch (err: any) {
        logger.warn({ city: cityName, reason: err?.message ?? String(err) }, "[fever] location events omitted");
      }
      const events = [...own, ...partner];
      return { events, total: events.length, page: 1, totalPages: events.length ? 1 : 0, city: cityName };
    })();

    // Neighborhoods for this city — annotated with gem + service counts + top gems[]
    // Uses aggregate queries + one bulk gem fetch instead of N+1 round-trips.
    const neighborhoodsPromise = (async () => {
      const neighborhoods = await db
        .select()
        .from(cityNeighborhoods)
        .where(eq(cityNeighborhoods.city, cityName))
        .orderBy(cityNeighborhoods.name);

      const [gemRows, svcRows, allCityGems] = await Promise.all([
        db
          .select({
            neighborhood: travelPulseHiddenGems.neighborhood,
            count: sql<number>`cast(count(*) as int)`,
          })
          .from(travelPulseHiddenGems)
          .where(and(eq(travelPulseHiddenGems.city, cityName), visibleGemCondition()))
          .groupBy(travelPulseHiddenGems.neighborhood),
        db
          .select({
            neighborhood: providerServices.neighborhood,
            count: sql<number>`cast(count(*) as int)`,
          })
          .from(providerServices)
          .where(
            and(
              eq(providerServices.status, "active"),
              publicListingOwnerSql(providerServices.userId),
              // FP-1 / B4: same structured-first scoping as the services query below.
              cityScopePredicate(cityName),
            ),
          )
          .groupBy(providerServices.neighborhood),
        // Fetch all gems for this city in one query — used to populate gems[] per neighborhood.
        // DESC by gemScore (fixed Aug 29 2026): this was ascending, so the per-neighborhood
        // `.slice(0, 6)` below kept each neighborhood's six WORST gems — every sibling gem
        // query (travelpulse.service getHiddenGems, /api/cities/gems) sorts DESC.
        db
          .select()
          .from(travelPulseHiddenGems)
          .where(and(eq(travelPulseHiddenGems.city, cityName), visibleGemCondition()))
          .orderBy(desc(travelPulseHiddenGems.gemScore))
          // CS-1 item 1: no image of a place under a no_photos block.
          .then(async (rows) => { const blocks = await photoBlocks(); return rows.map((g) => hideBlockedGemImage(g, blocks)); }),
      ]);

      // Keyed by normalizeNeighborhoodKey(...) — see 2026-08-27-neighbourhood-slug-match
      // above — so a row's raw neighborhood value can be the slug OR the display
      // name (and either hyphen or underscore word-separators) and still match.
      const gemCountMap = new Map<string, number>();
      for (const row of gemRows) {
        if (row.neighborhood) {
          const key = normalizeNeighborhoodKey(row.neighborhood);
          gemCountMap.set(key, (gemCountMap.get(key) ?? 0) + row.count);
        }
      }

      const svcCountMap = new Map<string, number>();
      for (const row of svcRows) {
        if (row.neighborhood) {
          const key = normalizeNeighborhoodKey(row.neighborhood);
          svcCountMap.set(key, (svcCountMap.get(key) ?? 0) + row.count);
        }
      }

      // Group gems by normalized neighborhood key for the gems[] embed.
      // Attribution attached first so nested gems[] carry curatedBy (ruling 1),
      // then each row is projected to the ruled TEASER set (ruling 3) — the
      // deep fields (address, mention ratios, mainstream forecast, discovery
      // status) never leave the server on this surface.
      const attributedCityGems = (await attachGemAttribution(allCityGems)).map(toGemTeaser);
      const gemsBySlug = new Map<string, any[]>();
      for (const gem of attributedCityGems) {
        if (gem.neighborhood) {
          const key = normalizeNeighborhoodKey(gem.neighborhood);
          if (!gemsBySlug.has(key)) gemsBySlug.set(key, []);
          gemsBySlug.get(key)!.push(gem);
        }
      }

      // Local expert per neighborhood (Feed v2 F8): one deterministic pick from
      // expert_neighborhoods (lead first, then earliest created). One row query for the
      // whole neighborhood set — no N+1. The `packagesCount` enrichment (approved+published
      // `expert_templates`) is RETIRED with that lane
      // (ledger 2026-09-03-expert-templates-consumer-sunset) — it counted a product with no
      // detail page or purchase path left, which is the §13 unbacked-claim class.
      const neighborhoodIds = neighborhoods.map((n) => n.id);
      const localExpertByNeighborhood = new Map<string, { expertId: string; firstName: string | null; lastName: string | null; profileImageUrl: string | null }>();
      if (neighborhoodIds.length > 0) {
        const expertRows = await db
          .select({
            neighborhoodId: expertNeighborhoods.neighborhoodId,
            expertId: expertNeighborhoods.expertId,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImageUrl: users.profileImageUrl,
          })
          .from(expertNeighborhoods)
          .innerJoin(users, eq(users.id, expertNeighborhoods.expertId))
          .where(inArray(expertNeighborhoods.neighborhoodId, neighborhoodIds))
          .orderBy(sql`${expertNeighborhoods.isLead} DESC`, asc(expertNeighborhoods.createdAt), asc(expertNeighborhoods.id));
        // B3 ruling 4: a neighbourhood's named local is a recommendation — ROUTABLE experts only
        // (the predicate every routing selector reads); a seed or Pending account is never named.
        for (const row of await routableNeighborhoodExpertRows(expertRows)) {
          if (!localExpertByNeighborhood.has(row.neighborhoodId)) {
            localExpertByNeighborhood.set(row.neighborhoodId, row);
          }
        }
      }

      return neighborhoods.map((n) => {
        const expertRow = localExpertByNeighborhood.get(n.id) ?? null;
        const nKey = normalizeNeighborhoodKey(n.slug);
        return {
          ...n,
          gemCount: gemCountMap.get(nKey) ?? 0,
          serviceCount: svcCountMap.get(nKey) ?? 0,
          // bookability is DERIVED (never stored) via the single shared resolver.
          gems: (gemsBySlug.get(nKey) ?? [])
            .slice(0, 6)
            .map((gem) => ({ ...gem, bookability: resolveBookability(gem) })),
          localExpert: expertRow
            ? {
                id: expertRow.expertId,
                firstName: expertRow.firstName,
                lastName: expertRow.lastName,
                profileImageUrl: expertRow.profileImageUrl,
              }
            : null,
        };
      });
    })();

    // DB hidden gems for the city — the ONE traveler gem read, shared with /places/{city} (FU-R3-1).
    const gemsPromise = listTravelerCityGems(cityName);

    // Active platform services for this city — joined with vendor form + category
    // so the frontend card can show website link and category label without extra queries.
    const servicesPromise = db
      .select({
        id: providerServices.id,
        userId: providerServices.userId,
        serviceName: providerServices.serviceName,
        shortDescription: providerServices.shortDescription,
        description: providerServices.description,
        serviceType: providerServices.serviceType,
        categoryId: providerServices.categoryId,
        price: providerServices.price,
        priceType: providerServices.priceType,
        deliveryMethod: providerServices.deliveryMethod,
        // FP-1 / B4b: `productShape` is what lets the city feed route an accommodation listing
        // into the STAY spine (a 2-room machiya with 60 published nights used to sit in this very
        // payload while the Stay tab reported "No stay found in Kyoto"); `city` is the structured
        // value the scoping above now prefers, exposed so a client can tell derived from
        // grandfathered.
        productShape: providerServices.productShape,
        city: providerServices.city,
        neighborhood: providerServices.neighborhood,
        serviceImage: providerServices.serviceImage,
        location: providerServices.location,
        isFeatured: providerServices.isFeatured,
        contentAffinityTags: providerServices.contentAffinityTags,
        approvalStatus: providerServices.approvalStatus,
        averageRating: providerServices.averageRating,
        reviewCount: providerServices.reviewCount,
        bookingsCount: providerServices.bookingsCount,
        whatIncluded: providerServices.whatIncluded,
        // Vendor identity fields from joined tables
        vendorWebsite: serviceProviderForms.website,
        vendorBookingLink: serviceProviderForms.bookingLink,
        vendorBusinessName: serviceProviderForms.businessName,
        vendorPhoto: serviceProviderForms.photo1,
        categoryName: serviceCategories.name,
        categorySlug: serviceCategories.slug,
      })
      .from(providerServices)
      .leftJoin(
        serviceProviderForms,
        and(
          eq(serviceProviderForms.userId, providerServices.userId),
          or(
            isNull(serviceProviderForms.status),
            notInArray(serviceProviderForms.status, ["rejected", "deleted", "deactivated"]),
          ),
        ),
      )
      .leftJoin(serviceCategories, eq(serviceCategories.id, providerServices.categoryId))
      .where(
        and(
          eq(providerServices.status, "active"),
          // F2 READ-GATE (CLAUDE.md §1 / D1a). GET /api/discover/location/:city is a
          // PUBLIC, unauthenticated, `Cache-Control: public` route, so it is exactly the
          // kind of surface the F2 sweep gated: offerings are born `submitted`, and
          // without this predicate a listing that no admin has approved surfaced on the
          // public city page. `status='active'` is the OWNER's on/off switch — it is NOT
          // an approval, and was never a substitute for one.
          eq(providerServices.approvalStatus, "approved"),
          // The concierge pool account's listings are never public (ledger `2026-10-06-pool-listings-not-public`).
          await notConciergePoolListingSql(providerServices.userId),
          // SH-1 item 12: a test account's listings are never public.
          notTestOwnerListingSql(providerServices.userId),
          publicListingOwnerSql(providerServices.userId),
          // TC-3 catalog rides are not city-page listings (ledger `2026-10-11-tc3-ride-seed`).
          notRideListingSql(providerServices.id),
          // CN-1c: optional listing type. The approved and active predicates above still apply.
          // The featured-adjusted order below is unchanged.
          ...(opts.serviceType ? [eq(providerServices.serviceType, opts.serviceType)] : []),
          // FP-1 / B4: structured `city` first, free-text `location` only as the grandfathering
          // fallback for rows that predate the server-side derivation (see cityScopePredicate).
          cityScopePredicate(cityName),
        ),
      )
      // CURATION ORDER. This replaced `.orderBy(providerServices.isFeatured)`, which was
      // an INVERTED sort: Postgres orders booleans ASC by default and false < true, so
      // every admin-featured service sank to the BOTTOM of the city page — the exact
      // opposite of the intent.
      //
      // The fix is not `desc(isFeatured)` either. That is the naive ranking the
      // featured-sort guardrail exists to prevent ("never bury a better native result"):
      // it would let a mediocre featured listing outrank a genuinely well-reviewed one.
      // Instead featuring is a BOUNDED BOOST over a real quality score.
      //
      // Quality is honest or absent (§13): it is derived only from real aggregates
      // (averageRating over reviewCount, both real columns maintained from real reviews),
      // and a service with NO reviews scores `null` = UNMEASURED, never a stand-in number.
      // Unmeasured items still take the featured boost — see featuredAdjustedScore, where
      // the quality FLOOR deliberately does not apply to them.
      .then((rows) =>
        sortByFeaturedAdjusted(
          [...rows],
          (r) => {
            const count = Number(r.reviewCount ?? 0);
            if (count <= 0) return null; // unmeasured — no reviews, so no quality claim
            const rating = Number(r.averageRating ?? 0);
            if (!Number.isFinite(rating) || rating <= 0) return null;
            return (rating / 5) * 100; // 0–5 stars → 0–100, the primitive's scale
          },
        ),
      )
      // CS-1 item 1: no cover photo of a place under a no_photos block.
      .then((rows) => rows.map((r) => hideBlockedListingImages(r as any) as typeof r));

    // ── Trailhead T4.3 — PUBLISHED external stubs for this market ──────────────────────────────
    // The traveler storefront for scraped content. Reads dmo_raw_content gated on the SAME
    // published + not-rejected predicate the admin flip writes (T4.2), scoped to the city, and
    // joins its child dmo_extracted_places. The class ('external') travels with each stub so the
    // client renders a DISTINCT, non-bookable card. T4.4 trend lens is joined at RENDER only
    // (buildTrendContext) — no trend value is written to any content row.
    const externalStubsPromise = (async (): Promise<ExternalStubsSection> => {
      // Gate mirrors shared/discover-stub.ts passesDiscoverFilter: published + not rejected/quarantined.
      const stubRows = await db
        .select({
          id: dmoRawContent.id,
          inventoryClass: dmoRawContent.inventoryClass,
          resolutionClass: dmoRawContent.resolutionClass,
          resolutionSubclass: dmoRawContent.resolutionSubclass,
          resolutionRef: dmoRawContent.resolutionRef,
          name: dmoRawContent.name,
          city: dmoRawContent.city,
          country: dmoRawContent.country,
          neighborhood: dmoRawContent.neighborhood,
          contentType: dmoRawContent.contentType,
          shortDescription: dmoRawContent.shortDescription,
          primaryImageUrl: dmoRawContent.primaryImageUrl,
          sourceUrl: dmoRawContent.sourceUrl,
          sourcePageTitle: dmoRawContent.sourcePageTitle,
          license: dmoRawContent.license,
        })
        .from(dmoRawContent)
        .where(
          and(
            eq(dmoRawContent.discoverPageVisible, true),
            ilike(dmoRawContent.city, cityName),
            sql`${dmoRawContent.status} NOT IN ('rejected', 'quarantined')`,
          ),
        )
        .orderBy(dmoRawContent.contentType, dmoRawContent.name)
        .limit(24);

      // Child places for the fetched stubs — located ones only reach the map (§13: an unlocated
      // place is never guessed onto coordinates). We keep all for the count, flag located client-side.
      const placesByStub = new Map<string, ExternalStub["places"]>();
      if (stubRows.length > 0) {
        const placeRows = await db
          .select({
            id: dmoExtractedPlaces.id,
            dmoContentId: dmoExtractedPlaces.dmoContentId,
            name: dmoExtractedPlaces.name,
            position: dmoExtractedPlaces.position,
            latitude: dmoExtractedPlaces.latitude,
            longitude: dmoExtractedPlaces.longitude,
          })
          .from(dmoExtractedPlaces)
          .where(inArray(dmoExtractedPlaces.dmoContentId, stubRows.map((s) => s.id)))
          .orderBy(dmoExtractedPlaces.position);
        for (const p of placeRows) {
          if (!placesByStub.has(p.dmoContentId)) placesByStub.set(p.dmoContentId, []);
          placesByStub.get(p.dmoContentId)!.push({ id: p.id, name: p.name, position: p.position, latitude: p.latitude, longitude: p.longitude });
        }
      }

      // T4.4 trend lens — computed at render, discarded after. marketTrending = the city cleared
      // the market-grain resolver's confidence floor (present in getTrendingCities with a positive
      // trendingScore); imminentEventName = nearest forward calendar event within the window.
      let trendContext: string | null = null;
      if (stubRows.length > 0) {
        try {
          const now = new Date();
          const horizon = new Date(now);
          horizon.setDate(horizon.getDate() + 45);
          const todayIso = now.toISOString().split("T")[0];
          const horizonIso = horizon.toISOString().split("T")[0];
          const [trendingCities, calEvents] = await Promise.all([
            travelPulseService.getTrendingCities(8).catch(() => []),
            // Direct DB read (no live-API fallback on the cached render path) — nearest forward event.
            db
              .select({ eventName: travelPulseCalendarEvents.eventName, startDate: travelPulseCalendarEvents.startDate })
              .from(travelPulseCalendarEvents)
              .where(
                and(
                  eq(travelPulseCalendarEvents.city, cityName.toLowerCase()),
                  gte(travelPulseCalendarEvents.startDate, todayIso),
                  sql`${travelPulseCalendarEvents.startDate} <= ${horizonIso}`,
                ),
              )
              .orderBy(asc(travelPulseCalendarEvents.startDate))
              .limit(1)
              .catch(() => [] as Array<{ eventName: string; startDate: string }>),
          ]);
          const marketTrending = (trendingCities ?? []).some(
            (c: any) => typeof c?.cityName === "string" && c.cityName.toLowerCase() === cityName.toLowerCase() && Number(c?.trendingScore ?? 0) > 0,
          );
          const nearest = (calEvents ?? [])[0];
          trendContext = buildTrendContext({
            marketTrending,
            marketName: cityName,
            imminentEventName: nearest?.eventName ?? null,
          });
        } catch {
          trendContext = null; // trend lens is best-effort; its absence never blanks the stubs
        }
      }

      const stubs: ExternalStub[] = stubRows.map((s) => {
        const places = placesByStub.get(s.id) ?? [];
        // Normalize the stored resolution class to the closed vocabulary; an unknown value falls back
        // to the external floor (§13 — never render a partner/internal CTA off an unrecognized class).
        const resolutionClass: ResolutionClass = (RESOLUTION_CLASSES as readonly string[]).includes(s.resolutionClass)
          ? (s.resolutionClass as ResolutionClass)
          : DEFAULT_RESOLUTION_CLASS;
        const resolutionSubclass: ResolutionSubclass | null = isValidResolutionSubclass(s.resolutionSubclass)
          ? s.resolutionSubclass
          : null;
        return {
          id: s.id,
          inventoryClass: normalizeInventoryClass(s.inventoryClass),
          resolutionClass,
          resolutionSubclass,
          // A ref only travels for a real resolution; the external floor keeps null (its source URL is
          // sourceUrl below). A provider/affiliate ref reaching the client is a pointer, never a URL.
          resolutionRef: resolutionClass === "external" ? null : s.resolutionRef ?? null,
          name: s.name,
          city: s.city,
          country: s.country,
          neighborhood: s.neighborhood,
          contentType: s.contentType,
          shortDescription: s.shortDescription,
          primaryImageUrl: s.primaryImageUrl,
          sourceUrl: s.sourceUrl,
          sourcePageTitle: s.sourcePageTitle,
          license: s.license,
          places,
          placeCount: places.length,
        };
      });

      return { trendContext, stubs };
    })();

    const [hero, recommendations, events, neighborhoods, gems, services, externalStubs] = await Promise.all([
      settle("hero", heroPromise),
      settle("recommendations", recommendationsPromise),
      settle("events", eventsPromise),
      settle("neighborhoods", neighborhoodsPromise),
      settle("gems", gemsPromise),
      settle("services", servicesPromise),
      settle("externalStubs", externalStubsPromise),
    ]);

    // Legacy crowd/pulse claims never leave a public route (ledger `2026-09-29-travelpulse-hygiene`).
    // R2-2 made the recommendations section ANSWER again, and the recommendation engine's payload
    // carries `seasonalInsight.crowdLevel` — a legacy claim that had only ever been invisible because
    // the section was empty. `travelpulse-public-crowd.db.test.ts` T1 caught it on the first run.
    // Stripped before the cache write, so a cached copy is clean too.
    const payload: LocationViewPayload = stripLegacyCrowdFields({
      city: cityName,
      country: country ?? (hero.data as any)?.country ?? null,
      generatedAt: new Date().toISOString(),
      hero,
      recommendations,
      events,
      neighborhoods,
      gems,
      services,
      externalStubs,
      market,
      marketOpen: true,
    });

    // P3: the market's own timezone, fallback label and area covers. A profile is authoritative;
    // the static operating-market zone remains the fallback for a city not yet profiled.
    const [profile] = await db
      .select()
      .from(marketProfiles)
      .where(sql`lower(${marketProfiles.city}) = lower(${cityName})`)
      .limit(1);
    const covers = await db.select().from(areaCovers).where(eq(areaCovers.city, cityName));
    const cityZone = profile?.timeZone ?? timezoneForMarket(market ?? getMarketByCityName(cityName)?.marketKey);
    payload.cityTimeZone = cityZone;
    payload.fallbackArea = fallbackAreaFor(cityName, profile?.fallbackAreaLabel);
    const visibleCovers = profile?.status === "live"
      ? covers
      : covers.filter((cover) => cover.approvedBy !== null && cover.approvedOn !== null);
    payload.areaCovers = Object.fromEntries(visibleCovers.map((cover) => [cover.areaSlug, {
      slug: cover.areaSlug,
      url: cover.url,
      author: cover.author,
      authorUrl: cover.authorUrl,
      sourceUrl: cover.sourceUrl,
      licence: cover.licence,
      licenceUrl: cover.licenceUrl,
      creditAuthor: cover.creditAuthor,
      creditPrefix: cover.creditPrefix,
      creditSeparator: cover.creditSeparator,
      creditLicence: cover.creditLicence,
      creditSuffix: cover.creditSuffix,
      ...(cover.unsplashDownloadLocation ? { unsplashDownloadLocation: cover.unsplashDownloadLocation } : {}),
    }]));

    // D5 (2026-12-05): the feed itself drops events whose last day is before the city's today.
    // The city's own events already pass this in city-events.service; this covers the partner half
    // and keeps the rule server-side for every event item. America/New_York is not used for Kyoto.
    if (Array.isArray(payload.events?.data?.events)) {
      const todayIso = cityTodayIso(profile?.timeZone, market ?? getMarketByCityName(cityName)?.marketKey);
      payload.events.data.events = filterPastEventsForCity(payload.events.data.events, todayIso);
    }

    // H3 (2026-12-05): ONE batched read of approved hooks after every tile item is assembled.
    // Drafts are filtered in SQL; an item with no row keeps no hook property. A closed market
    // returned above, so it never reaches this query. The feed's gem sections render the NESTED
    // gems on each neighbourhood, so those copies get the same hook as the top-level list.
    const nestedHookItems: Array<{ kind: string; item: any }> = [];
    if (Array.isArray(payload.neighborhoods?.data)) {
      for (const hood of payload.neighborhoods.data as any[]) {
        if (Array.isArray(hood?.gems)) nestedHookItems.push(...hood.gems.map((item: any) => ({ kind: "loose-gem", item })));
        if (Array.isArray(hood?.services)) nestedHookItems.push(...hood.services.map((item: any) => ({ kind: "vendor-service", item })));
        if (Array.isArray(hood?.events)) nestedHookItems.push(...hood.events.map((item: any) => ({ kind: "event", item })));
      }
    }
    const hookItems: Array<{ kind: string; item: any }> = [
      ...(Array.isArray(payload.gems?.data) ? payload.gems.data.map((item: any) => ({ kind: "loose-gem", item })) : []),
      ...(Array.isArray(payload.services?.data) ? payload.services.data.map((item: any) => ({ kind: "vendor-service", item })) : []),
      ...(Array.isArray(payload.events?.data?.events) ? payload.events.data.events.map((item: any) => ({ kind: "event", item })) : []),
      ...nestedHookItems,
    ];
    const hookKeys = Array.from(new Set(hookItems.map(({ kind, item }) => tileHookKey({ kind, data: item })).filter((key): key is string => Boolean(key))));
    if (hookKeys.length > 0) {
      const hooks = await loadApprovedTileHooks(hookKeys);
      for (const { kind, item } of hookItems) {
        const key = tileHookKey({ kind, data: item });
        const hook = key ? hooks.get(key) : undefined;
        if (hook) item.hook = hook;
      }
    }

    // R2-2: a payload that carries a section error is NOT cached — the timed-out (empty) events list
    // the probe saw re-served at 0.2s was exactly this write. A clean payload caches as before.
    if (locationViewCacheable(payload)) {
      locationViewCache.set(cacheKey, { payload, expiresAt: Date.now() + 5 * 60 * 1000 });
    }

    return payload;
  }
}

export const locationViewService = new LocationViewService();

/** B3 ruling 4: the neighbourhood expert rows a traveler may be shown — routable experts only, order kept. */
export async function routableNeighborhoodExpertRows<T extends { expertId: string }>(rows: readonly T[]): Promise<T[]> {
  const { routableUserIds } = await import("./expert-routability");
  const ok = await routableUserIds(Array.from(new Set(rows.map((r) => r.expertId))));
  return rows.filter((r) => ok.has(r.expertId));
}
