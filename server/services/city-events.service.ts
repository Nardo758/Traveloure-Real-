/**
 * city-events.service.ts — the ONE writer and the ONE reader of `city_events` (ledger
 * `2026-09-28-city-events`, migration 330).
 *
 * Writer: `seedCityEvents` INSERTS, keyed on (source, source_id) with ON CONFLICT DO
 * NOTHING — an existing row is never overwritten, never deleted. ONE ruled exception (decision-maker,
 * Sep 30, 2026): on an existing `source = 'manual'` row the seeder may FILL `vertical` and
 * `series_key` where the stored value is NULL — those two fields only, never a stated value
 * replaced, nothing else ever rewritten. It derives `nights` and
 * `neighbourhood_id` itself; a seed entry cannot type them. An entry is refused (logged, not
 * inserted) when its city is not an operating market, it has no venue or start, or its ticket
 * link points at a partner's domain — the registry's hosts, read by the SAME `loadPartnerHosts`
 * the blog's source admission reads (ledger `2026-09-28-landing-doors`).
 *
 * Reader: `listUpcomingCityEvents` returns renderable events starting in the next
 * CITY_EVENTS_WINDOW_DAYS, soonest first, with every display value derived here from the row
 * (countdown, local first/last date) so the page types nothing.
 */
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { loadApprovedTileHooks } from "./tile-hooks.service";
import { getLaunchMarketSlug } from "./platform-flags";
import { resolveLaunchMarket } from "@shared/ticker";
import { marketToday } from "@shared/market-today";
import { marketTimeZoneFor } from "./market-timezone.service";
import { cityEvents, cityNeighborhoods, eventVenues, type InsertCityEvent, type CityEvent } from "@shared/schema";
import { eventVenueLink, type EventVenueLink } from "@shared/event-venues";
import {
  CITY_EVENTS_WINDOW_DAYS,
  daysUntil,
  deriveNights,
  ticketUrlRefusal,
  isRenderableCityEvent,
  localDate,
  localTime,
  nearestNeighbourhoodId,
  type CityEventCard,
  type CityEventsPayload,
  type CityEventSource,
  type NeighbourhoodCandidate,
  isCityEventVertical,
  CITY_EVENT_SERIES_KEY_RE,
  EVENT_OUTSIDE_CITY_THRESHOLD_SETTING,
  eventPlacement,
  parseOutsideCityThresholdKm,
} from "@shared/city-events";
import { getMarketByCityName, timezoneForMarket } from "./trend-engine/operating-markets";
import { logger } from "../infrastructure/logger";
import { loadPartnerHosts } from "./partner-hosts.service";
import { eventIsFree, eventPriceLine, EXPERT_EVENT_SOURCE } from "@shared/expert-local-events";
import { NOMINATIM_MIN_INTERVAL_MS, resolveVenueFromOsm, venueIsLookupable, type VenueCoordinate, type VenueQuery } from "./venue-geocode.service";

/** What a seed entry may state. Derived columns (nights, neighbourhood) are not accepted. */
export interface CityEventSeedEntry {
  source: CityEventSource;
  sourceId: string;
  series?: string | null;
  /** Migration 335: one of CITY_EVENT_VERTICALS; omitted = not stated. */
  vertical?: string | null;
  /** Migration 335: lower-case kebab key grouping one recurring series across years and cities. */
  seriesKey?: string | null;
  title: string;
  /** An operating market's city name, e.g. "Kyoto". */
  city: string;
  venue: string;
  venueLat?: number | null;
  venueLng?: number | null;
  /**
   * Where the venue is, when it differs from `city` (Suzuka, Portimão). With no coordinates stated,
   * the seeder asks OpenStreetMap for "venue, locality, country". Stored as `venue_locality` at insert
   * (migration 356, ledger `2026-10-05-event-real-city`); omitted = NOT KNOWN, never "same as the
   * market" (§13).
   */
  venueLocality?: string | null;
  /**
   * ISO 8601 with offset, e.g. "2026-11-20T19:00:00+09:00". For a date-only event, local midnight of
   * the first day — and leave `startTimeKnown` unset, so no "00:00" is ever shown (migration 337).
   */
  startsAt: string;
  /** TRUE only when the organiser published the time of day. Unset = date only. */
  startTimeKnown?: boolean;
  endsAt?: string | null;
  ticketUrl?: string | null;
  /** Migration 474: the organiser's official page, kept apart from a real ticket link. */
  officialUrl?: string | null;
  billedArtists?: string | null;
  blurb?: string | null;
  imagePath?: string | null;
  /**
   * Ticket sales have closed (or the card must not offer Plan around it). The insert stamps
   * `withdrawn_at`. An existing row is left to the migration that withdraws it: this seeder is
   * insert-only (ledger `2026-10-20-kyoto-feed-cleanup`).
   */
  withdrawn?: boolean;
}

export type CityEventRefusal =
  | "unknown_city"
  | "missing_venue"
  | "bad_start"
  | "bad_end"
  | "affiliate_ticket_url"
  | "resale_ticket_url"
  | "empty_source_id"
  | "unknown_vertical"
  | "bad_series_key";

/**
 * Pure: turn a seed entry into the row to insert, or name why it is refused. The neighbourhood
 * candidates and the partner hosts are passed in so this stays testable without a database.
 */
export function buildCityEventRow(
  entry: CityEventSeedEntry,
  neighbourhoods: readonly NeighbourhoodCandidate[],
  partnerHosts: readonly string[],
  // SH-1 item 4: the admin's outside-the-city distance (`loadOutsideCityThresholdKm`); null = unset.
  thresholdKm: number | null = null,
  timeZone?: string | null,
): { row: InsertCityEvent } | { refused: CityEventRefusal } {
  if (!entry.sourceId || !entry.sourceId.trim()) return { refused: "empty_source_id" };
  const market = getMarketByCityName(entry.city.trim());
  if (!market) return { refused: "unknown_city" };
  if (!entry.venue || !entry.venue.trim()) return { refused: "missing_venue" };
  const startsAt = new Date(entry.startsAt);
  if (!entry.startsAt || Number.isNaN(startsAt.getTime())) return { refused: "bad_start" };
  let endsAt: Date | null = null;
  if (entry.endsAt) {
    endsAt = new Date(entry.endsAt);
    if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() < startsAt.getTime()) return { refused: "bad_end" };
  }
  const vertical = entry.vertical?.trim() || null;
  if (vertical !== null && !isCityEventVertical(vertical)) return { refused: "unknown_vertical" };
  const seriesKey = entry.seriesKey?.trim() || null;
  if (seriesKey !== null && !CITY_EVENT_SERIES_KEY_RE.test(seriesKey)) return { refused: "bad_series_key" };
  if (entry.ticketUrl) {
    // A malformed link keeps its historical reason, affiliate_ticket_url; a resale host is named.
    const why = ticketUrlRefusal(entry.ticketUrl, partnerHosts);
    if (why === "resale_ticket_url") return { refused: "resale_ticket_url" };
    if (why) return { refused: "affiliate_ticket_url" };
  }

  const tz = timeZone ?? timezoneForMarket(market.marketKey);
  const lat = entry.venueLat ?? null;
  const lng = entry.venueLng ?? null;
  return {
    row: {
      source: entry.source,
      sourceId: entry.sourceId.trim(),
      series: entry.series?.trim() || null,
      vertical,
      seriesKey,
      startTimeKnown: entry.startTimeKnown === true ? true : null,
      // Migration 356 (ledger `2026-10-05-event-real-city`): what the entry states, for any source.
      // Never derived from `city`: an entry that names no locality stores NULL, "not known".
      venueLocality: entry.venueLocality?.trim() || null,
      title: entry.title.trim(),
      city: market.cityName,
      venue: entry.venue.trim(),
      venueLat: lat,
      venueLng: lng,
      // SH-1 item 4: an event outside the market city gets no market-city neighbourhood — never the nearest one.
      neighbourhoodId: placeCityEvent({ city: market.cityName, venueLocality: entry.venueLocality?.trim() || null, venueLat: lat, venueLng: lng }, thresholdKm)
        .outsideCity
        ? null
        : nearestNeighbourhoodId({ city: market.cityName, lat, lng }, neighbourhoods),
      startsAt,
      endsAt,
      nights: deriveNights(startsAt, endsAt, tz),
      ticketUrl: entry.ticketUrl?.trim() || null,
      officialUrl: entry.officialUrl?.trim() || null,
      billedArtists: entry.billedArtists?.trim() || null,
      blurb: entry.blurb?.trim() || null,
      imagePath: entry.imagePath?.trim() || null,
      // FD-2 (ledger `2026-10-09-fd2-content-tier-tags`): a public event, link-only (rulings 1/2) — the
      // same pair migration 362 backfills, so the free draft keeps its events list.
      sourceClass: "public",
      reuseClass: "link_only",
      ...(entry.withdrawn ? { withdrawnAt: new Date() } : {}),
    },
  };
}

async function loadNeighbourhoodCandidates(): Promise<NeighbourhoodCandidate[]> {
  const rows = await db
    .select({
      id: cityNeighborhoods.id,
      city: cityNeighborhoods.city,
      lat: cityNeighborhoods.centroidLat,
      lng: cityNeighborhoods.centroidLng,
    })
    .from(cityNeighborhoods);
  return rows.map((r) => ({
    id: r.id,
    city: r.city,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
  }));
}

/**
 * Insert-only seeder. Returns what it did; never throws for a refused entry.
 *
 * VENUE COORDINATES (ledger `2026-10-01-city-events-nine-seed`): an entry that states none is looked up
 * in OpenStreetMap — ONLY when its row does not exist yet, so a boot never re-asks for a seeded event —
 * one request per venue, spaced per Nominatim's policy. No match ⇒ the row is inserted with NULL
 * coordinates and named in `unlocated` (never a guessed point). OSM UNREACHABLE ⇒ the row is NOT
 * inserted this run and is named in `deferred`: a seeded row is never looked up again, so a network
 * blip must not become a permanent "not found". BOUNDED (decision-maker, Oct 1, 2026): at most ONE
 * lookup per entry in the list passed (the seed list), per run — a deferred row is retried by the
 * NEXT boot's single pass, never by a loop here.
 */
export async function seedCityEvents(
  entries: readonly CityEventSeedEntry[],
  deps: {
    partnerHosts?: () => Promise<string[]>;
    resolveVenue?: (q: VenueQuery) => Promise<VenueCoordinate | null | "unreachable">;
    sleep?: (ms: number) => Promise<void>;
    /** false ⇒ no network lookup at all (the boot call, ledger `2026-10-18-boot-removals`). */
    venueLookup?: boolean;
  } = {},
): Promise<{
  inserted: number;
  skipped: number;
  filled: number;
  renamed: number;
  refused: Array<{ sourceId: string; reason: CityEventRefusal }>;
  located: Array<{ sourceId: string; matchedName: string }>;
  unlocated: string[];
  deferred: string[];
  nominatim: "ok" | "blocked" | "untested";
}> {
  const refused: Array<{ sourceId: string; reason: CityEventRefusal }> = [];
  const located: Array<{ sourceId: string; matchedName: string }> = [];
  const unlocated: string[] = [];
  const deferred: string[] = [];
  let nominatim: "ok" | "blocked" | "untested" = "untested";
  if (entries.length === 0) return { inserted: 0, skipped: 0, filled: 0, renamed: 0, refused, located, unlocated, deferred, nominatim };
  const candidates = await loadNeighbourhoodCandidates();
  const partnerHosts = await (deps.partnerHosts ?? loadPartnerHosts)();
  const thresholdKm = await loadOutsideCityThresholdKm();
  // CITY_EVENTS_VENUE_LOOKUP=0 turns the network lookup off (tests, an offline boot): rows then land
  // unlocated and are flagged, exactly as a no-match does.
  const lookupOn = deps.venueLookup !== false && process.env.CITY_EVENTS_VENUE_LOOKUP !== "0";
  // `venueLookup: false` overrides any resolver: the boot call makes no request at all.
  const resolveVenue =
    deps.venueLookup === false
      ? async () => null
      : deps.resolveVenue ?? (lookupOn ? (q: VenueQuery) => resolveVenueFromOsm(q) : async () => null);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lookups = 0;
  let inserted = 0;
  let skipped = 0;
  let filled = 0;
  let renamed = 0;
  for (const entry of entries) {
    const entryZone = await marketTimeZoneFor(getMarketByCityName(entry.city.trim())?.marketKey);
    let built = buildCityEventRow(entry, candidates, partnerHosts, thresholdKm, entryZone);
    if ("refused" in built) {
      refused.push({ sourceId: entry.sourceId, reason: built.refused });
      logger.warn({ sourceId: entry.sourceId, reason: built.refused }, "[city-events] seed entry refused");
      continue;
    }
    const exists = await db
      .select({ id: cityEvents.id, venue: cityEvents.venue, venueLat: cityEvents.venueLat })
      .from(cityEvents)
      .where(and(eq(cityEvents.source, built.row.source), eq(cityEvents.sourceId, built.row.sourceId)));
    const handTyped = entry.venueLat != null && entry.venueLng != null;
    const lookUp = async () => {
      const market = getMarketByCityName(entry.city.trim());
      if (lookups > 0) await sleep(NOMINATIM_MIN_INTERVAL_MS);
      lookups += 1;
      const hit = await resolveVenue({ venue: entry.venue.trim(), locality: entry.venueLocality?.trim() || market?.cityName || null, country: market?.country ?? null });
      if (lookupOn && venueIsLookupable(entry.venue) && nominatim !== "blocked") nominatim = hit === "unreachable" ? "blocked" : "ok";
      return hit;
    };
    // The ONE re-lookup (decision-maker, Oct 2, 2026): an existing MANUAL row that is still UNLOCATED and
    // whose seed entry now names a different venue takes the corrected venue and ONE fresh lookup this
    // boot. A located row is never touched, and once the venue is written the strings agree, so the
    // next boot asks nothing — bounded by construction. Unreachable leaves the row as it was, so the
    // next boot retries, the same posture as a deferred insert.
    const stored = exists[0];
    if (stored && built.row.source === "manual" && stored.venueLat == null && !handTyped && stored.venue !== built.row.venue) {
      // No lookup allowed (the boot call): the rename waits for a run that may look the venue up.
      if (deps.venueLookup === false) {
        deferred.push(entry.sourceId);
        skipped += 1;
        continue;
      }
      const hit = await lookUp();
      if (hit === "unreachable") {
        deferred.push(entry.sourceId);
        logger.warn({ sourceId: entry.sourceId, venue: entry.venue }, "[city-events] venue re-lookup unreachable; rename deferred to the next run");
        skipped += 1;
        continue;
      }
      const relocated = hit
        ? buildCityEventRow({ ...entry, venueLat: hit.lat, venueLng: hit.lng }, candidates, partnerHosts, thresholdKm, entryZone)
        : built;
      const next = "row" in relocated ? relocated.row : built.row;
      const changed = await db
        .update(cityEvents)
        .set({ venue: next.venue, venueLat: next.venueLat, venueLng: next.venueLng, neighbourhoodId: next.neighbourhoodId })
        .where(and(eq(cityEvents.source, "manual"), eq(cityEvents.sourceId, next.sourceId), isNull(cityEvents.venueLat)))
        .returning({ id: cityEvents.id });
      if (changed.length > 0) {
        renamed += 1;
        if (hit) located.push({ sourceId: entry.sourceId, matchedName: hit.matchedName });
        else {
          unlocated.push(entry.sourceId);
          logger.warn({ sourceId: entry.sourceId, venue: entry.venue }, "[city-events] renamed venue not located; coordinates left empty");
        }
      }
      skipped += 1;
      if (await fillManualTypingIfNull(built.row)) filled += 1;
      continue;
    }
    if (exists.length === 0 && !handTyped) {
      // No lookup allowed (the boot call): defer, exactly as an unreachable OpenStreetMap does — a row is
      // never inserted unlocated just because this run may not ask (the Oct 1, 2026 ruling).
      if (deps.venueLookup === false) {
        deferred.push(entry.sourceId);
        continue;
      }
      const hit = await lookUp();
      if (hit === "unreachable") {
        deferred.push(entry.sourceId);
        logger.warn({ sourceId: entry.sourceId, venue: entry.venue }, "[city-events] venue lookup unreachable; row deferred to the next run");
        continue;
      }
      if (hit) {
        const rebuilt = buildCityEventRow({ ...entry, venueLat: hit.lat, venueLng: hit.lng }, candidates, partnerHosts, thresholdKm, entryZone);
        if ("row" in rebuilt) built = rebuilt;
        located.push({ sourceId: entry.sourceId, matchedName: hit.matchedName });
      } else {
        unlocated.push(entry.sourceId);
        logger.warn({ sourceId: entry.sourceId, venue: entry.venue }, "[city-events] venue not located; coordinates left empty");
      }
    }
    const result = await db.insert(cityEvents).values(built.row).onConflictDoNothing().returning({ id: cityEvents.id });
    if (result.length > 0) {
      inserted += 1;
      continue;
    }
    skipped += 1;
    if (await fillManualTypingIfNull(built.row)) filled += 1;
    if (await moveOfficialUrlIfSet(built.row)) filled += 1;
  }
  return { inserted, skipped, filled, renamed, refused, located, unlocated, deferred, nominatim };
}

/**
 * The ONE rewrite the seeder may make (decision-maker, Sep 30, 2026): an existing MANUAL row gets
 * `vertical` / `series_key` where it stores NULL and the entry states a value. COALESCE keeps a
 * stated value, so a later seed never re-types an event; every other column is untouched. Returns
 * whether a row changed.
 */
async function fillManualTypingIfNull(row: InsertCityEvent): Promise<boolean> {
  if (row.source !== "manual") return false;
  const vertical = row.vertical ?? null;
  const seriesKey = row.seriesKey ?? null;
  if (vertical === null && seriesKey === null) return false;
  const nullFillable = [
    vertical !== null ? isNull(cityEvents.vertical) : undefined,
    seriesKey !== null ? isNull(cityEvents.seriesKey) : undefined,
  ].filter(Boolean);
  const updated = await db
    .update(cityEvents)
    .set({
      vertical: sql`COALESCE(${cityEvents.vertical}, ${vertical})`,
      seriesKey: sql`COALESCE(${cityEvents.seriesKey}, ${seriesKey})`,
    })
    .where(and(eq(cityEvents.source, "manual"), eq(cityEvents.sourceId, row.sourceId), sql`(${sql.join(nullFillable as any[], sql` OR `)})`))
    .returning({ id: cityEvents.id });
  return updated.length > 0;
}

async function moveOfficialUrlIfSet(row: InsertCityEvent): Promise<boolean> {
  if (row.source !== "manual" || !row.officialUrl) return false;
  const updated = await db
    .update(cityEvents)
    .set({ officialUrl: row.officialUrl, ticketUrl: null })
    .where(and(eq(cityEvents.source, "manual"), eq(cityEvents.sourceId, row.sourceId)))
    .returning({ id: cityEvents.id });
  return updated.length > 0;
}

/** Pure: shape one row into the card the page renders. */
/**
 * SH-1 item 4 (ledger `2026-10-19-sh1-venue-city`): the admin's outside-the-city distance in km, or null while it is
 * unset (then an event is in its venue's city). Read once per request; an unreadable setting reads as unset.
 */
export async function loadOutsideCityThresholdKm(): Promise<number | null> {
  try {
    const r = await db.execute(sql`SELECT setting_value FROM platform_settings WHERE setting_key = ${EVENT_OUTSIDE_CITY_THRESHOLD_SETTING} LIMIT 1`);
    return parseOutsideCityThresholdKm(((r as any).rows?.[0]?.setting_value as string | undefined) ?? null);
  } catch {
    return null;
  }
}

/** The ONE placement of a row (`eventPlacement`), against its market's centre and the admin's distance. */
export function placeCityEvent(row: Pick<CityEvent, "city" | "venueLocality" | "venueLat" | "venueLng">, thresholdKm: number | null) {
  const market = getMarketByCityName(row.city);
  return eventPlacement({
    city: row.city,
    venueLocality: row.venueLocality ?? null,
    venueLat: row.venueLat ?? null,
    venueLng: row.venueLng ?? null,
    centre: market ? { lat: market.lat, lng: market.lng } : null,
    thresholdKm,
  });
}

export function toCityEventCard(row: CityEvent, neighbourhood: string | null, now: Date, thresholdKm: number | null = null, timeZone?: string | null): CityEventCard {
  const market = getMarketByCityName(row.city);
  const tz = timeZone ?? timezoneForMarket(market?.marketKey);
  const startsAt = new Date(row.startsAt);
  const endsAt = row.endsAt ? new Date(row.endsAt) : null;
  const firstDate = localDate(startsAt, tz);
  const placement = placeCityEvent(row, thresholdKm);
  return {
    id: row.id,
    series: row.series,
    title: row.title,
    city: row.city,
    marketKey: market?.marketKey ?? null,
    // SH-1 item 4: an event outside the market city has no market-city neighbourhood, whatever the row still holds —
    // never a nearest-neighbourhood guess.
    neighbourhood: placement.outsideCity ? null : neighbourhood,
    outsideCity: placement.outsideCity,
    venueCity: placement.venueCity,
    venue: row.venue,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt ? endsAt.toISOString() : null,
    nights: row.nights,
    daysUntil: daysUntil(startsAt, now, tz),
    firstDate,
    lastDate: endsAt && row.nights > 1 ? localDate(endsAt, tz) : firstDate,
    // Migration 337: only a published time is shown; NULL/FALSE = date only, never "00:00" (§13).
    startTime: row.startTimeKnown === true ? localTime(startsAt, tz) : null,
    // Migration 335: NULL = not stated, never guessed from a title.
    vertical: isCityEventVertical(row.vertical) ? row.vertical : null,
    // Migration 356: NULL = not known, never "same as the market" (§13).
    venueLocality: row.venueLocality ?? null,
    // SH-1 item 5: sibling rows on one key are one series of shows (`seriesShowDates`).
    seriesKey: row.seriesKey ?? null,
    // SH-1 Launch Q14.3: the event's public address (the event page reads it); the plan mint names the event by it.
    sourceId: row.sourceId,
    ticketUrl: row.ticketUrl,
    officialUrl: row.officialUrl,
    blurb: row.blurb,
    cardLine: row.cardLine ?? null,
    imagePath: row.imagePath,
    imageAuthor: row.imageAuthor ?? null,
    imageAuthorUrl: row.imageAuthorUrl ?? null,
    imageLicense: row.imageLicense ?? null,
    imageSource: row.imageSource ?? null,
    imageDownloadLocation: row.imageDownloadLocation ?? null,
    // Migration 485: the address and the price as stored. No price line is null, and is never read as free.
    venueAddress: row.venueAddress ?? null,
    priceKind: row.priceKind === "free" || row.priceKind === "paid" ? row.priceKind : null,
    priceLine: eventPriceLine(row),
    isFree: eventIsFree(row),
  };
}

/**
 * The "Shared by {name}, local expert" credit for the expert-posted rows among `rows`, keyed by public source id.
 * Loaded lazily so this module does not import the events service at load time. A failed read gives no credits.
 */
export async function sharedByCreditsFor(rows: ReadonlyArray<Pick<CityEvent, "source" | "sourceId">>) {
  if (!rows.some((r) => r.source === EXPERT_EVENT_SOURCE)) return new Map<string, { name: string; handle: string | null }>();
  const { loadSharedByCredits } = await import("./expert-local-events.service");
  return loadSharedByCredits(rows);
}

/**
 * Renderable events through the window: every event whose last local day is today or later in its own market (an
 * event already under way is listed — round 2 ruling, Nov 4, 2026), the marquee market's events first, then by start;
 * the limit is applied after that order, so the marquee is never cut by a busier market.
 */
/**
 * Migration 487: the venue page of each event tied to a LIVE venue, keyed by public source id. Name, city key, slug
 * and address only. An event with no venue, or tied to a hidden one, is absent and looks as it did before.
 * A failed read gives no links.
 */
export async function venuePagesFor(rows: ReadonlyArray<Pick<CityEvent, "sourceId" | "venueId">>): Promise<Map<string, EventVenueLink>> {
  const out = new Map<string, EventVenueLink>();
  const ids = Array.from(new Set(rows.map((r) => r.venueId).filter((x): x is string => !!x)));
  if (ids.length === 0) return out;
  try {
    const venues = await db
      .select({ id: eventVenues.id, name: eventVenues.name, cityKey: eventVenues.cityKey, slug: eventVenues.slug, status: eventVenues.status })
      .from(eventVenues)
      .where(inArray(eventVenues.id, ids));
    const byId = new Map(venues.map((v) => [v.id, eventVenueLink(v)]));
    for (const r of rows) {
      const link = r.venueId ? byId.get(r.venueId) : null;
      if (link && r.sourceId) out.set(r.sourceId, link);
    }
  } catch (err) {
    console.error("[city-events] venue pages read failed:", err);
  }
  return out;
}

export async function listUpcomingCityEvents(now: Date = new Date(), limit = 24): Promise<CityEventsPayload> {
  const end = new Date(now.getTime() + CITY_EVENTS_WINDOW_DAYS * 86_400_000);
  // A coarse SQL bound (a day of slack for every time zone); the exact "ends today or later" test is per market below.
  const since = new Date(now.getTime() - 86_400_000);
  const rows = await db
    .select()
    .from(cityEvents)
    .where(
      and(
        sql`COALESCE(${cityEvents.endsAt}, ${cityEvents.startsAt}) >= ${since}`,
        lte(cityEvents.startsAt, end),
        isNull(cityEvents.withdrawnAt),
      ),
    )
    .orderBy(asc(cityEvents.startsAt));
  const renderable = rows.filter((r) => isRenderableCityEvent(r));
  const thresholdKm = await loadOutsideCityThresholdKm();
  const hoodIds = Array.from(new Set(renderable.map((r) => r.neighbourhoodId).filter((x): x is string => !!x)));
  const names = new Map<string, string>();
  if (hoodIds.length > 0) {
    const hoods = await db.select({ id: cityNeighborhoods.id, name: cityNeighborhoods.name }).from(cityNeighborhoods);
    for (const h of hoods) if (hoodIds.includes(h.id)) names.set(h.id, h.name);
  }
  // E-7 (ruling, Nov 5, 2026): the ONE resolver, with the marquee fallback — the order (and so the 24-card slice) is
  // the one the strip and the picker read, even when the setting is unset.
  const marquee = resolveLaunchMarket([await getLaunchMarketSlug()], { fallbackToMarquee: true })?.slug ?? null;
  const marketCards = renderable.map((r) => toCityEventCard(r, r.neighbourhoodId ? names.get(r.neighbourhoodId) ?? null : null, now, thresholdKm));
  const keys = Array.from(new Set(marketCards.map((c) => c.marketKey).filter((k): k is string => !!k)));
  const zones = new Map(await Promise.all(keys.map(async (k) => [k, await marketTimeZoneFor(k)] as const)));
  const cards = orderUpcomingCards(marketCards, marquee, now, zones);
  const shown = cards.slice(0, limit);
  const hookKeys = shown.map((c) => `event:${c.sourceId}`).filter((k) => k !== "event:undefined");
  const hooks = hookKeys.length > 0 ? await loadApprovedTileHooks(Array.from(new Set(hookKeys))) : new Map<string, string>();
  const credits = await sharedByCreditsFor(renderable);
  const venuePages = await venuePagesFor(renderable);
  const withHooks = shown.map((c) => {
    const hook = c.sourceId ? hooks.get(`event:${c.sourceId}`) : undefined;
    const sharedBy = c.sourceId ? credits.get(c.sourceId) : undefined;
    const venuePage = c.sourceId ? venuePages.get(c.sourceId) : undefined;
    return { ...c, ...(hook ? { hook } : {}), ...(sharedBy ? { sharedBy } : {}), ...(venuePage ? { venuePage } : {}) };
  });
  return { windowDays: CITY_EVENTS_WINDOW_DAYS, total: cards.length, events: withHooks };
}

/** Pure: keep cards whose last local day is today or later in their market; marquee first, then by start. */
export function orderUpcomingCards<T extends { marketKey: string | null; firstDate: string; lastDate: string; startsAt?: string }>(
  cards: readonly T[],
  marquee: string | null,
  now: Date,
  zones?: ReadonlyMap<string, string>,
): T[] {
  const live = cards.filter((c) => {
    const zone = c.marketKey ? zones?.get(c.marketKey) : undefined;
    const today = zone ? localDate(now, zone) : marketToday(c.marketKey, now);
    return c.lastDate >= today;
  });
  const rank = (c: T) => (marquee && c.marketKey === marquee ? 0 : 1);
  return live
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .map((x) => x.c);
}

export function filterPastEventsForCity<T extends { lastDate?: string | null; endDate?: string | null; date?: string | null }>(
  events: readonly T[],
  todayIso: string,
): T[] {
  return events.filter((event) => {
    const last = event.lastDate ?? event.endDate ?? event.date;
    return !last || last >= todayIso;
  });
}

/**
 * R4-1 (round 4; CAP-2 follow-up): one market's upcoming city events in the shape the city page's Events cards read
 * (the public Fever event shape, plus `planKind: "city_event"` and the row's `sourceId`, which the card saves as a
 * `city_event` PlanItemRef — the resolver re-reads the row). Rendered ALWAYS: no partner key, no live call. Same window
 * and renderability rule as the upcoming strip (`listUpcomingCityEvents`); soonest first; a withdrawn row is not listed.
 */
export async function listCityEventsForLocation(
  cityName: string,
  now: Date = new Date(),
  limit = 24,
): Promise<Array<Record<string, unknown>>> {
  const market = getMarketByCityName(cityName);
  if (!market) return [];
  const end = new Date(now.getTime() + CITY_EVENTS_WINDOW_DAYS * 86_400_000);
  const since = new Date(now.getTime() - 86_400_000);
  const rows = await db
    .select()
    .from(cityEvents)
    .where(
      and(
        sql`lower(${cityEvents.city}) = lower(${market.cityName})`,
        sql`COALESCE(${cityEvents.endsAt}, ${cityEvents.startsAt}) >= ${since}`,
        lte(cityEvents.startsAt, end),
        isNull(cityEvents.withdrawnAt),
      ),
    )
    .orderBy(asc(cityEvents.startsAt));
  const zone = await marketTimeZoneFor(market.marketKey);
  const today = localDate(now, zone);
  const hoodIds = Array.from(new Set(rows.map((r) => r.neighbourhoodId).filter((x): x is string => !!x)));
  const hoodNames = new Map<string, string>();
  if (hoodIds.length > 0) {
    const hoods = await db.select({ id: cityNeighborhoods.id, name: cityNeighborhoods.name }).from(cityNeighborhoods);
    for (const h of hoods) if (hoodIds.includes(h.id)) hoodNames.set(h.id, h.name);
  }
  const credits = await sharedByCreditsFor(rows);
  const venuePages = await venuePagesFor(rows);
  return rows
    .filter((r) => isRenderableCityEvent(r))
    .map((r) => ({ c: toCityEventCard(r, r.neighbourhoodId ? hoodNames.get(r.neighbourhoodId) ?? null : null, now, null, zone), located: r.venueLat != null && r.venueLng != null, lat: r.venueLat, lng: r.venueLng }))
    .filter(({ c }) => c.lastDate >= today)
    .slice(0, limit)
    .map(({ c, located, lat, lng }) => ({
      id: `ce-${c.sourceId}`,
      planKind: "city_event",
      sourceId: c.sourceId,
      title: c.title,
      description: c.blurb ?? null,
      imageUrl: c.imagePath ?? null,
      // Q1 (2026-12-05): the location feed must carry the photo's credit fields, or the event's
      // Details sheet cannot draw the same credit line a gem's does. `/api/city-events/:sourceId`
      // already answers these through `toCityEventCard`; this is the feed's copy.
      imageAuthor: c.imageAuthor ?? null,
      imageAuthorUrl: c.imageAuthorUrl ?? null,
      imageLicense: c.imageLicense ?? null,
      imageSource: c.imageSource ?? null,
      category: c.vertical ?? null,
      subcategory: null,
      venueName: c.venue ?? null,
      areaName: c.neighbourhood ?? null,
      osmCredit: null,
      date: c.firstDate,
      endDate: c.lastDate !== c.firstDate ? c.lastDate : null,
      startTime: c.startTime,
      isSoldOut: false,
      located,
      // Cut-list #3 (Leon, Nov 10, 2026): a LOCATED event's venue point rides the public payload so the guest map can
      // pin it; an unlocated one carries null, never a guessed point (§13). Gems stay A-33: boolean only.
      latitude: located ? String(lat) : null,
      longitude: located ? String(lng) : null,
      provider: "city_events",
      priceSource: null,
      partnerName: null,
      // Migration 485. `isFree` is true only for a stored free price, so the Free filter matches nothing else.
      // A paid amount rides as a ready line in the city's own currency and is never sent as a dollar `minPrice`.
      venueAddress: c.venueAddress ?? null,
      isFree: c.isFree === true,
      priceLine: c.priceLine ?? null,
      // A local expert's event: display name and storefront handle only.
      sharedBy: (c.sourceId && credits.get(c.sourceId)) || null,
      // Migration 487: the venue's page when the event is tied to a live venue; null draws the plain venue name.
      venuePage: (c.sourceId && venuePages.get(c.sourceId)) || null,
    }));
}
