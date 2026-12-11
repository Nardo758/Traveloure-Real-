/**
 * Venue "what's on" pages: the reads and the admin writes (board-venue-whats-on, approved Dec 11 2026; migration 487).
 *
 * The table is born empty and nothing here fills it from existing events (Q1): a venue exists only once a person
 * creates it through the admin routes. An event is tied to a venue by `city_events.venue_id`, written here and
 * nowhere else: by a person (link, unlink) or by the Q2 auto-link when a local expert's event is approved.
 * A cover comes from `place_photos` and hours from `place_facts` under the venue's `place_id`; neither is copied.
 * Every rule (slug, vague names, the 300 m match, outside the city, indexing, badges) is in shared/event-venues.ts.
 */
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { cityEvents, cityNeighborhoods, contentSources, eventVenues, placeFacts, type CityEvent, type EventVenue } from "@shared/schema";
import { isRenderableCityEvent, localDate, type CityEventCard } from "@shared/city-events";
import { isFactLive, isPublishable, publicFactAttribution } from "@shared/content-facts";
import {
  VENUES_ROW_MAX, VENUE_COPY, autoLinkVenue, isVagueVenueName, slugChangeRefused, uniqueVenueSlug, venueCanSave, venueCity,
  venueEventBadges, venueIndexable, venueNameKey, venueOutsideCity, venuePath, isReservedVenueSlug,
  type VenueCity, type VenueEventBadges, type VenueMatchCandidate,
} from "@shared/event-venues";
import { loadOutsideCityThresholdKm, placeCityEvent, sharedByCreditsFor, toCityEventCard } from "./city-events.service";
import { liveFactRow, notGoogleHoursRow, reviewedFactRow } from "./content-facts/place-facts.service";
import { placePhotosFor } from "./place-photos.service";

type Executor = Pick<typeof db, "select" | "update">;

export interface VenueCover { url: string; source: string; license: string | null; attribution: string | null }
export interface VenueHours { lines: string[]; checked: string; sourceName: string; sourceUrl: string }
export type VenueEventRow = CityEventCard & { badges: VenueEventBadges; sharedBy?: unknown };

export interface VenuePagePayload {
  venue: {
    name: string; city: string; cityKey: string; slug: string; path: string; neighbourhood: string | null;
    /** The area's own slug, for the link back to its part of the city page. */
    neighbourhoodSlug: string | null;
    address: string | null; lat: number | null; lng: number | null; officialUrl: string | null;
    placeId: string | null; canSave: boolean;
  };
  /** Q5: null when no licensed photo is stored. Never an event poster. */
  cover: VenueCover | null;
  /** Null = "Hours not checked yet". */
  hours: VenueHours | null;
  events: VenueEventRow[];
  upcomingCount: number;
  /** The local day the most recent past event ended, for the empty state. Null when there is none. */
  lastEventEndedOn: string | null;
  /** Q6. */
  indexable: boolean;
}

async function neighbourhoodOf(id: string | null): Promise<{ name: string; slug: string } | null> {
  if (!id) return null;
  const [row] = await db.select({ name: cityNeighborhoods.name, slug: cityNeighborhoods.slug }).from(cityNeighborhoods).where(eq(cityNeighborhoods.id, id)).limit(1);
  return row ?? null;
}

/** Q5: the first stored licensed photo of the venue's place. The photo reader already drops Google and uncredited rows. */
async function venueCover(placeId: string | null): Promise<VenueCover | null> {
  if (!placeId) return null;
  try {
    const [first] = await placePhotosFor(placeId, 1);
    return first ? { url: first.url, source: first.source, license: first.licence, attribution: first.attribution } : null;
  } catch {
    return null;
  }
}

/**
 * Checked hours for the venue's place: a live, person-reviewed, official fact that a public page may show and
 * credit. Google's hours are never read. Anything short of that is null, which the page shows as not checked yet.
 */
async function venueHours(placeId: string | null, timeZone: string, now: Date): Promise<VenueHours | null> {
  if (!placeId) return null;
  try {
    const rows = await db
      .select({
        value: placeFacts.value, origin: placeFacts.origin, license: placeFacts.license, factType: placeFacts.factType,
        verifiedAt: placeFacts.verifiedAt, verifiedBy: placeFacts.verifiedBy, expiresAt: placeFacts.expiresAt, fetchedAt: placeFacts.fetchedAt,
        supersededBy: placeFacts.supersededBy, sourceUrl: placeFacts.sourceUrl, sourceName: contentSources.name,
        sourceLicenseClass: contentSources.licenseClass, sourcePublicOk: contentSources.publicOk,
      })
      .from(placeFacts)
      .leftJoin(contentSources, eq(placeFacts.sourceId, contentSources.id))
      .where(and(
        eq(placeFacts.placeRefKind, "place_id"),
        eq(placeFacts.placeRef, placeId),
        eq(placeFacts.factType, "hours"),
        ne(placeFacts.origin, "places_api"),
        notGoogleHoursRow(),
        liveFactRow(now),
        reviewedFactRow(),
      ));
    const newestFirst = [...rows].sort((a, b) => new Date(b.fetchedAt).getTime() - new Date(a.fetchedAt).getTime());
    for (const r of newestFirst) {
      const fact = r as any;
      if (!isPublishable(fact) || !isFactLive(fact, now)) continue;
      const credit = publicFactAttribution(fact, timeZone);
      const lines = Array.isArray((r.value as any)?.weekdayDescriptions)
        ? ((r.value as any).weekdayDescriptions as unknown[]).map(String).map((x) => x.trim()).filter(Boolean)
        : [];
      if (!credit || lines.length === 0) continue;
      return { lines, checked: credit.checked, sourceName: credit.sourceName, sourceUrl: credit.sourceUrl };
    }
    return null;
  } catch {
    return null;
  }
}

/** The events tied to these venues that are not withdrawn and can be drawn. */
async function eventsOfVenues(venueIds: string[]): Promise<CityEvent[]> {
  if (venueIds.length === 0) return [];
  const rows = await db
    .select()
    .from(cityEvents)
    .where(and(inArray(cityEvents.venueId, venueIds), isNull(cityEvents.withdrawnAt)))
    .orderBy(asc(cityEvents.startsAt));
  return rows.filter((r) => isRenderableCityEvent(r));
}

/** GET /api/venues/:city/:slug. Null = no such live venue (one answer for unknown, hidden and outside our cities). */
export async function loadVenuePage(cityParam: string, slug: string, now: Date = new Date()): Promise<VenuePagePayload | null> {
  const city = venueCity(cityParam);
  if (!city) return null;
  const [venue] = await db
    .select()
    .from(eventVenues)
    .where(and(eq(eventVenues.cityKey, city.cityKey), eq(eventVenues.slug, slug), eq(eventVenues.status, "live")))
    .limit(1);
  if (!venue) return null;
  const today = localDate(now, city.timeZone);
  const area = await neighbourhoodOf(venue.neighbourhoodId);
  const hood = area?.name ?? null;
  const rows = await eventsOfVenues([venue.id]);
  const credits = await sharedByCreditsFor(rows);
  const cards = rows.map((r) => toCityEventCard(r, hood, now, null, city.timeZone));
  const upcoming: VenueEventRow[] = cards
    .filter((c) => c.lastDate >= today)
    .map((c) => {
      const sharedBy = c.sourceId ? credits.get(c.sourceId) : undefined;
      return { ...c, badges: venueEventBadges(c, today), ...(sharedBy ? { sharedBy } : {}) };
    });
  const past = cards.filter((c) => c.lastDate < today).map((c) => c.lastDate).sort();
  const [cover, hours] = await Promise.all([venueCover(venue.placeId), venueHours(venue.placeId, city.timeZone, now)]);
  const located = venue.lat != null && venue.lng != null;
  return {
    venue: {
      name: venue.name, city: venue.city, cityKey: venue.cityKey, slug: venue.slug, path: venuePath(venue.cityKey, venue.slug),
      neighbourhood: hood, neighbourhoodSlug: area?.slug ?? null, address: venue.address ?? null,
      lat: located ? venue.lat : null, lng: located ? venue.lng : null,
      officialUrl: venue.officialUrl ?? null, placeId: venue.placeId ?? null, canSave: venueCanSave(venue),
    },
    cover,
    hours,
    events: upcoming,
    upcomingCount: upcoming.length,
    lastEventEndedOn: past.length > 0 ? past[past.length - 1] : null,
    indexable: venueIndexable(upcoming.length),
  };
}

export interface VenueRowEntry { name: string; cityKey: string; slug: string; path: string; neighbourhood: string | null; upcomingCount: number }

/**
 * GET /api/venues/:city/upcoming. Live venues in the city with at least one upcoming event, most upcoming first,
 * then by name, at most six. `neighbourhood` (a name) narrows it to one area. An unknown city gives an empty list.
 */
export async function listVenuesWithUpcoming(cityParam: string, opts: { neighbourhood?: string | null } = {}, now: Date = new Date()): Promise<VenueRowEntry[]> {
  const city = venueCity(cityParam);
  if (!city) return [];
  const venues = await db.select().from(eventVenues).where(and(eq(eventVenues.cityKey, city.cityKey), eq(eventVenues.status, "live")));
  if (venues.length === 0) return [];
  const hoodIds = Array.from(new Set(venues.map((v) => v.neighbourhoodId).filter((x): x is string => !!x)));
  const hoods = new Map<string, string>();
  if (hoodIds.length > 0) {
    const rows = await db.select({ id: cityNeighborhoods.id, name: cityNeighborhoods.name }).from(cityNeighborhoods).where(inArray(cityNeighborhoods.id, hoodIds));
    for (const h of rows) hoods.set(h.id, h.name);
  }
  const today = localDate(now, city.timeZone);
  const counts = new Map<string, number>();
  for (const r of await eventsOfVenues(venues.map((v) => v.id))) {
    const last = localDate(new Date(r.endsAt ?? r.startsAt), city.timeZone);
    if (last >= today && r.venueId) counts.set(r.venueId, (counts.get(r.venueId) ?? 0) + 1);
  }
  const wanted = venueNameKey(opts.neighbourhood ?? "");
  return venues
    .map((v) => ({ v, hood: v.neighbourhoodId ? hoods.get(v.neighbourhoodId) ?? null : null, n: counts.get(v.id) ?? 0 }))
    .filter((x) => x.n >= 1 && (!wanted || venueNameKey(x.hood ?? "") === wanted))
    .sort((a, b) => b.n - a.n || a.v.name.localeCompare(b.v.name))
    .slice(0, VENUES_ROW_MAX)
    .map(({ v, hood, n }) => ({ name: v.name, cityKey: v.cityKey, slug: v.slug, path: venuePath(v.cityKey, v.slug), neighbourhood: hood, upcomingCount: n }));
}

// ── Q2: the auto-link ───────────────────────────────────────────────────────────────

/**
 * Q2. Ties one event to a live venue when the shared matcher says so, and returns the venue id. It only ever fills
 * an empty `venue_id` (one conditional statement), so a person's own link or unlink-then-relink is never replaced.
 * No match, or any failure, leaves the event as it is and returns null: it must never fail an approval.
 */
export async function autoLinkEventVenue(cityEventId: string, tx: Executor = db): Promise<string | null> {
  try {
    const [event] = await tx.select().from(cityEvents).where(eq(cityEvents.id, cityEventId)).limit(1);
    if (!event || event.venueId) return null;
    const city = venueCity(event.city);
    if (!city) return null;
    const outside = placeCityEvent(event, await loadOutsideCityThresholdKm()).outsideCity;
    const candidates = await tx
      .select({ id: eventVenues.id, cityKey: eventVenues.cityKey, nameKey: eventVenues.nameKey, lat: eventVenues.lat, lng: eventVenues.lng, status: eventVenues.status })
      .from(eventVenues)
      .where(and(eq(eventVenues.cityKey, city.cityKey), eq(eventVenues.status, "live"), eq(eventVenues.nameKey, venueNameKey(event.venue))));
    const match = autoLinkVenue(
      { city: event.city, venue: event.venue, venueLat: event.venueLat, venueLng: event.venueLng, outsideCity: outside },
      candidates as VenueMatchCandidate[],
    );
    if (!match) return null;
    const [linked] = await tx
      .update(cityEvents)
      .set({ venueId: match.id })
      .where(and(eq(cityEvents.id, cityEventId), isNull(cityEvents.venueId)))
      .returning({ id: cityEvents.id });
    return linked ? match.id : null;
  } catch (err) {
    console.error("[venues] auto-link failed:", err);
    return null;
  }
}

// ── admin ───────────────────────────────────────────────────────────────────────────

export type VenueWriteResult = { ok: true; venue: EventVenue } | { ok: false; status: 400 | 404 | 409; message: string };
const refuse = (status: 400 | 404 | 409, message: string): VenueWriteResult => ({ ok: false, status, message });

export interface VenueFields {
  name?: string; slug?: string; neighbourhoodId?: string | null; address?: string | null; lat?: number | null; lng?: number | null;
  coordSource?: string | null; placeId?: string | null; officialUrl?: string | null; status?: "live" | "hidden";
}

const clean = (v: string | null | undefined): string | null => (v == null ? null : v.trim() || null);

/** A point is both numbers or neither, and inside the city (Q9). Returns the refusal, or null when it is fine. */
async function pointRefusal(lat: number | null | undefined, lng: number | null | undefined, city: VenueCity): Promise<string | null> {
  if ((lat == null) !== (lng == null)) return VENUE_COPY.halfPoint;
  if (lat == null || lng == null) return null;
  return venueOutsideCity({ lat, lng }, city, await loadOutsideCityThresholdKm()) ? VENUE_COPY.outsideCity : null;
}

async function hoodInCity(id: string | null | undefined, city: VenueCity): Promise<{ ok: boolean; name: string | null }> {
  if (!id) return { ok: true, name: null };
  const [row] = await db.select({ name: cityNeighborhoods.name, city: cityNeighborhoods.city }).from(cityNeighborhoods).where(eq(cityNeighborhoods.id, id)).limit(1);
  return { ok: !!row && row.city.trim().toLowerCase() === city.name.toLowerCase(), name: row?.name ?? null };
}

async function slugsInCity(cityKey: string, exceptId?: string): Promise<Set<string>> {
  const rows = await db.select({ id: eventVenues.id, slug: eventVenues.slug }).from(eventVenues).where(eq(eventVenues.cityKey, cityKey));
  return new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.slug));
}

const isUniqueViolation = (err: unknown): boolean => (err as any)?.code === "23505" || (err as any)?.cause?.code === "23505";

/** POST /api/admin/venues. Born live unless the body says hidden. */
export async function createVenue(input: VenueFields & { city: string; name: string }, now: Date = new Date()): Promise<VenueWriteResult> {
  const city = venueCity(input.city);
  if (!city) return refuse(400, VENUE_COPY.cityNotRun);
  const hood = await hoodInCity(input.neighbourhoodId, city);
  if (!hood.ok) return refuse(400, VENUE_COPY.areaOtherCity);
  if (isVagueVenueName(input.name, { city: city.name, neighbourhood: hood.name })) return refuse(400, VENUE_COPY.vagueName);
  const point = await pointRefusal(input.lat, input.lng, city);
  if (point) return refuse(400, point);
  const taken = await slugsInCity(city.cityKey);
  const slug = input.slug ?? uniqueVenueSlug(input.name, taken, hood.name);
  if (!slug || isReservedVenueSlug(slug)) return refuse(400, VENUE_COPY.noSlug);
  if (taken.has(slug)) return refuse(409, VENUE_COPY.slugTaken);
  try {
    const [venue] = await db
      .insert(eventVenues)
      .values({
        cityKey: city.cityKey, city: city.name, slug, name: input.name.trim(), nameKey: venueNameKey(input.name),
        neighbourhoodId: input.neighbourhoodId ?? null, address: clean(input.address),
        lat: input.lat ?? null, lng: input.lng ?? null,
        coordSource: input.lat != null ? input.coordSource ?? "admin" : null,
        placeId: clean(input.placeId), officialUrl: clean(input.officialUrl),
        status: input.status ?? "live", createdAt: now, updatedAt: now,
      })
      .returning();
    return { ok: true, venue };
  } catch (err) {
    if (isUniqueViolation(err)) return refuse(409, VENUE_COPY.slugTaken);
    throw err;
  }
}

/**
 * PATCH /api/admin/venues/:id. Q8: a live venue's slug is refused if the body asks for another one, and the
 * statement that writes a slug carries `status <> 'live'`, so the rule holds against a concurrent go-live too.
 * The city never changes. A renamed venue keeps its slug.
 */
export async function updateVenue(id: string, input: VenueFields, now: Date = new Date()): Promise<VenueWriteResult> {
  const [current] = await db.select().from(eventVenues).where(eq(eventVenues.id, id)).limit(1);
  if (!current) return refuse(404, VENUE_COPY.notFound);
  const city = venueCity(current.cityKey);
  if (!city) return refuse(400, VENUE_COPY.cityNotRun);
  if (slugChangeRefused(current, input.slug)) return refuse(409, VENUE_COPY.slugFixed);
  const hoodId = input.neighbourhoodId !== undefined ? input.neighbourhoodId : current.neighbourhoodId;
  const hood = await hoodInCity(hoodId, city);
  if (input.neighbourhoodId !== undefined && !hood.ok) return refuse(400, VENUE_COPY.areaOtherCity);
  if (input.name !== undefined && isVagueVenueName(input.name, { city: city.name, neighbourhood: hood.name })) return refuse(400, VENUE_COPY.vagueName);
  const touchesPoint = input.lat !== undefined || input.lng !== undefined;
  const lat = input.lat !== undefined ? input.lat : current.lat;
  const lng = input.lng !== undefined ? input.lng : current.lng;
  if (touchesPoint) {
    const point = await pointRefusal(lat, lng, city);
    if (point) return refuse(400, point);
  }
  const changesSlug = input.slug !== undefined && input.slug !== current.slug;
  if (changesSlug) {
    if (isReservedVenueSlug(input.slug!)) return refuse(400, VENUE_COPY.noSlug);
    if ((await slugsInCity(city.cityKey, id)).has(input.slug!)) return refuse(409, VENUE_COPY.slugTaken);
  }
  const set: Record<string, unknown> = { updatedAt: now };
  if (input.name !== undefined) { set.name = input.name.trim(); set.nameKey = venueNameKey(input.name); }
  if (input.neighbourhoodId !== undefined) set.neighbourhoodId = input.neighbourhoodId ?? null;
  if (input.address !== undefined) set.address = clean(input.address);
  if (touchesPoint) {
    set.lat = lat ?? null; set.lng = lng ?? null;
    set.coordSource = lat != null ? input.coordSource ?? "admin" : null;
  } else if (input.coordSource !== undefined && current.lat != null) set.coordSource = input.coordSource;
  if (input.placeId !== undefined) set.placeId = clean(input.placeId);
  if (input.officialUrl !== undefined) set.officialUrl = clean(input.officialUrl);
  if (input.status !== undefined) set.status = input.status;
  if (changesSlug) set.slug = input.slug;
  try {
    const [venue] = await db
      .update(eventVenues)
      .set(set as any)
      .where(changesSlug ? and(eq(eventVenues.id, id), ne(eventVenues.status, "live")) : eq(eventVenues.id, id))
      .returning();
    if (!venue) return refuse(409, VENUE_COPY.slugFixed);
    return { ok: true, venue };
  } catch (err) {
    if (isUniqueViolation(err)) return refuse(409, VENUE_COPY.slugTaken);
    throw err;
  }
}

/** GET /api/admin/venues. Every venue, live and hidden, with how many events are tied to it. */
export async function listVenuesForAdmin(cityParam?: string | null): Promise<Array<EventVenue & { path: string; linkedEvents: number }>> {
  const city = cityParam ? venueCity(cityParam) : null;
  if (cityParam && !city) return [];
  const venues = await db.select().from(eventVenues).where(city ? eq(eventVenues.cityKey, city.cityKey) : sql`true`).orderBy(asc(eventVenues.city), asc(eventVenues.name));
  if (venues.length === 0) return [];
  const counts = await db
    .select({ venueId: cityEvents.venueId, n: sql<number>`count(*)::int` })
    .from(cityEvents)
    .where(inArray(cityEvents.venueId, venues.map((v) => v.id)))
    .groupBy(cityEvents.venueId);
  const byId = new Map(counts.map((c) => [c.venueId, c.n]));
  return venues.map((v) => ({ ...v, path: venuePath(v.cityKey, v.slug), linkedEvents: byId.get(v.id) ?? 0 }));
}

export type EventLinkResult = { ok: true; eventId: string; venueId: string | null } | { ok: false; status: 400 | 404; message: string };

/**
 * PUT /api/admin/city-events/:id/venue. A person ties an event to a venue. The name and the 300 m rule are the
 * auto-link's, not a person's, so they are not applied here; the city and outside-the-city rules always are (Q9).
 */
export async function linkEventToVenue(cityEventId: string, venueId: string): Promise<EventLinkResult> {
  const [event] = await db.select().from(cityEvents).where(eq(cityEvents.id, cityEventId)).limit(1);
  if (!event) return { ok: false, status: 404, message: VENUE_COPY.eventNotFound };
  const [venue] = await db.select().from(eventVenues).where(eq(eventVenues.id, venueId)).limit(1);
  if (!venue) return { ok: false, status: 404, message: VENUE_COPY.notFound };
  if (venueCity(event.city)?.cityKey !== venue.cityKey) return { ok: false, status: 400, message: VENUE_COPY.eventOtherCity };
  if (placeCityEvent(event, await loadOutsideCityThresholdKm()).outsideCity) return { ok: false, status: 400, message: VENUE_COPY.eventOutsideCity };
  await db.update(cityEvents).set({ venueId: venue.id }).where(eq(cityEvents.id, cityEventId));
  return { ok: true, eventId: cityEventId, venueId: venue.id };
}

/** DELETE /api/admin/city-events/:id/venue. The event goes back to having no venue page. Idempotent. */
export async function unlinkEventVenue(cityEventId: string): Promise<EventLinkResult> {
  const [row] = await db.update(cityEvents).set({ venueId: null }).where(eq(cityEvents.id, cityEventId)).returning({ id: cityEvents.id });
  if (!row) return { ok: false, status: 404, message: VENUE_COPY.eventNotFound };
  return { ok: true, eventId: cityEventId, venueId: null };
}
