/**
 * Venue "what's on" pages: the pure rules (board-venue-whats-on, approved Dec 11 2026; migration 487).
 *
 * A venue is one `event_venues` row with a page at /venues/<city_key>/<slug>. This file holds every rule both the
 * server and the client read: how a name becomes a key and a slug, which names are too vague to be a venue, when an
 * event is tied to a venue without a person (Q2), when a point is outside the city (Q9), when the page may be
 * indexed (Q6), and the Tonight / This weekend / Free badges. No database, no network.
 */
import { z } from "zod";
import { calendarDaysBetween, haversineKm, localDate } from "./city-events";
import { eventCity } from "./expert-local-events";

/** Q2: an event is tied to a venue automatically only when its point is within this distance of the venue's. */
export const VENUE_AUTO_LINK_RADIUS_M = 300;
/** Q9: a venue further than this from the city center is outside the city, unless the admin setting says otherwise. */
export const VENUE_CITY_RADIUS_KM_DEFAULT = 60;
export const VENUE_SLUG_MAX = 120;
/** The "Venues with upcoming events" row holds at most this many (board, view 2). */
export const VENUES_ROW_MAX = 6;

export const EVENT_VENUE_STATUSES = ["live", "hidden"] as const;
export type EventVenueStatus = (typeof EVENT_VENUE_STATUSES)[number];
/** Where a venue's point may come from. Never a Google coordinate. */
export const VENUE_COORD_SOURCES = ["osm", "admin", "expert_pin"] as const;

// ── name key and slug ────────────────────────────────────────────────────────────────

const plain = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * The matching key of a venue name: lower case, accents and punctuation removed, spaces collapsed, a leading "the"
 * dropped. "The Minamiza Theatre" and "minamiza  theatre." share one key. Empty when nothing is left.
 */
export function venueNameKey(name: string | null | undefined): string {
  const words = plain(name ?? "")
    .replace(/[‘’'`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f\uff00-\uff0f]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length > 1 && words[0] === "the") words.shift();
  return words.join(" ");
}

/** The address segment of a name: its key with hyphens. Null when the name leaves no letters or digits in Latin script. */
export function venueSlug(name: string | null | undefined): string | null {
  const slug = venueNameKey(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, VENUE_SLUG_MAX)
    .replace(/-+$/g, "");
  return slug || null;
}

export const VENUE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Slugs the API's own addresses use (/api/venues/:city/upcoming), so no venue may take them. */
export const RESERVED_VENUE_SLUGS: readonly string[] = ["upcoming"];
export function isReservedVenueSlug(slug: string): boolean {
  return RESERVED_VENUE_SLUGS.includes(slug);
}

/**
 * A free slug for a new venue: the name's own, then with the neighborhood added, then with a number. `taken` are the
 * slugs already used in that city. Null when the name gives no slug at all.
 */
export function uniqueVenueSlug(name: string, taken: ReadonlySet<string> | readonly string[], neighbourhood?: string | null): string | null {
  const used = taken instanceof Set ? taken : new Set(taken as readonly string[]);
  const base = venueSlug(name);
  if (!base) return null;
  if (!used.has(base) && !isReservedVenueSlug(base)) return base;
  const area = venueSlug(neighbourhood ?? "");
  if (area && !base.endsWith(`-${area}`)) {
    const withArea = `${base}-${area}`.slice(0, VENUE_SLUG_MAX);
    if (!used.has(withArea)) return withArea;
  }
  for (let n = 2; n < 1000; n += 1) {
    const numbered = `${base}-${n}`;
    if (!used.has(numbered)) return numbered;
  }
  return null;
}

/**
 * Q8: a live venue's slug never changes. A hidden venue that has never been live may still be given another one.
 * `requested` undefined means the request did not ask to change it.
 */
export function slugChangeRefused(current: { slug: string; status: string }, requested: string | null | undefined): boolean {
  if (requested == null) return false;
  return current.status === "live" && requested !== current.slug;
}

// ── vague venues ──────────────────────────────────────────────────────────────────────

/** Names that describe an area or say nothing, so they can never be one venue's page. Compared by name key. */
export const VAGUE_VENUE_KEYS: readonly string[] = [
  "old town", "old city", "city center", "city centre", "town center", "town centre", "downtown", "centro", "centro historico",
  "historic center", "historic centre", "multiple venues", "various venues", "various locations", "multiple locations",
  "several venues", "citywide", "city wide", "across the city", "around the city", "all over the city", "online", "virtual",
  "to be announced", "to be confirmed", "tba", "tbc", "tbd", "venue to be announced", "venue tba", "location tba",
  "secret location", "secret venue", "various", "everywhere", "streets", "the streets", "outdoors", "city streets",
];

/**
 * True when a name cannot be a venue: empty, vague by the list above, or just the city or its neighborhood
 * ("Kyoto", "Gion").
 */
export function isVagueVenueName(name: string | null | undefined, ctx: { city?: string | null; neighbourhood?: string | null } = {}): boolean {
  const key = venueNameKey(name);
  if (!key || key.length < 2) return true;
  if (VAGUE_VENUE_KEYS.includes(key)) return true;
  if (ctx.city && key === venueNameKey(ctx.city)) return true;
  if (ctx.neighbourhood && key === venueNameKey(ctx.neighbourhood)) return true;
  return false;
}

// ── inside the city (Q9) ──────────────────────────────────────────────────────────────

export interface VenueCity { name: string; cityKey: string; timeZone: string; lat: number; lng: number }

/** The city a venue page may be in: a city we run. Anything else is null. */
export function venueCity(nameOrKey: string | null | undefined): VenueCity | null {
  const c = eventCity(nameOrKey);
  return c ? { name: c.name, cityKey: c.marketKey, timeZone: c.timeZone, lat: c.lat, lng: c.lng } : null;
}

/**
 * Q9: true when a point is outside the city. `thresholdKm` is the admin's outside-the-city distance when it is set
 * (the same setting events use), otherwise the default above.
 */
export function venueOutsideCity(point: { lat: number; lng: number }, city: Pick<VenueCity, "lat" | "lng">, thresholdKm?: number | null): boolean {
  return haversineKm(point.lat, point.lng, city.lat, city.lng) > (thresholdKm ?? VENUE_CITY_RADIUS_KM_DEFAULT);
}

// ── the auto-link matcher (Q2) ────────────────────────────────────────────────────────

export interface VenueMatchCandidate { id: string; cityKey: string; nameKey: string; lat: number | null; lng: number | null; status: string }
export interface VenueMatchEvent { city: string; venue: string; venueLat: number | null | undefined; venueLng: number | null | undefined; outsideCity?: boolean }

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return haversineKm(a.lat, a.lng, b.lat, b.lng) * 1000;
}

/**
 * Q2: the live venue an event is tied to without a person, or null. All of these must hold: the event is in a city
 * we run and inside it, its venue name is not vague, a LIVE venue in that city has the same name key, both have a
 * point, and the points are at most 300 m apart. Two venues passing: the nearer one. Anything short of that is left
 * for a person.
 */
export function autoLinkVenue(event: VenueMatchEvent, venues: readonly VenueMatchCandidate[]): VenueMatchCandidate | null {
  const city = venueCity(event.city);
  if (!city || event.outsideCity === true) return null;
  if (event.venueLat == null || event.venueLng == null || !Number.isFinite(event.venueLat) || !Number.isFinite(event.venueLng)) return null;
  if (isVagueVenueName(event.venue, { city: city.name })) return null;
  const key = venueNameKey(event.venue);
  const at = { lat: event.venueLat, lng: event.venueLng };
  let best: { venue: VenueMatchCandidate; meters: number } | null = null;
  for (const v of venues) {
    if (v.status !== "live" || v.cityKey !== city.cityKey || v.nameKey !== key) continue;
    if (v.lat == null || v.lng == null) continue;
    const meters = metersBetween(at, { lat: v.lat, lng: v.lng });
    if (meters > VENUE_AUTO_LINK_RADIUS_M) continue;
    if (!best || meters < best.meters) best = { venue: v, meters };
  }
  return best ? best.venue : null;
}

// ── the page ──────────────────────────────────────────────────────────────────────────

/** Q6: a venue page may be indexed only while it has at least one upcoming event. */
export function venueIndexable(upcomingCount: number): boolean {
  return Number.isFinite(upcomingCount) && upcomingCount >= 1;
}

/** The page address. */
export function venuePath(cityKey: string, slug: string): string {
  return `/venues/${encodeURIComponent(cityKey)}/${encodeURIComponent(slug)}`;
}

/** Q4: Save is offered only for a venue tied to a place we already hold. */
export function venueCanSave(v: { placeId?: string | null }): boolean {
  return typeof v.placeId === "string" && v.placeId.trim().length > 0;
}

/** The coming Saturday and Sunday as local dates; on a Sunday, that Sunday alone (the planning rule's own shape). */
export function weekendOf(today: string): { start: string; end: string } {
  const d = new Date(`${today}T00:00:00.000Z`);
  const dow = d.getUTCDay();
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (dow === 0) return { start: today, end: today };
  const sat = new Date(d.getTime() + (6 - dow) * 86_400_000);
  return { start: iso(sat), end: iso(new Date(sat.getTime() + 86_400_000)) };
}

export interface VenueEventBadges { tonight: boolean; thisWeekend: boolean; free: boolean }

/**
 * The three badges of one event row, from the event's own stored dates and price, read in the city's time.
 * Tonight: today is one of its days. This weekend: one of its days is the coming Saturday or Sunday. Free: stored as
 * Free, and never inferred from a missing price.
 */
export function venueEventBadges(e: { firstDate: string; lastDate: string; isFree?: boolean | null }, today: string): VenueEventBadges {
  const last = e.lastDate && e.lastDate >= e.firstDate ? e.lastDate : e.firstDate;
  const weekend = weekendOf(today);
  return {
    tonight: e.firstDate <= today && today <= last,
    thisWeekend: e.firstDate <= weekend.end && last >= weekend.start,
    free: e.isFree === true,
  };
}

/** An event is upcoming until its last day in the city's time has passed. */
export function venueEventIsUpcoming(e: { startsAt: Date | string; endsAt?: Date | string | null }, now: Date, timeZone: string): boolean {
  const end = new Date(e.endsAt ?? e.startsAt);
  if (Number.isNaN(end.getTime())) return false;
  return calendarDaysBetween(localDate(now, timeZone), localDate(end, timeZone)) >= 0;
}

/** What an event card says about its venue page: the name, the slug and the address. Nothing else. */
export interface EventVenueLink { name: string; cityKey: string; slug: string; path: string }
export function eventVenueLink(v: { name: string; cityKey: string; slug: string; status: string } | null | undefined): EventVenueLink | null {
  if (!v || v.status !== "live") return null;
  return { name: v.name, cityKey: v.cityKey, slug: v.slug, path: venuePath(v.cityKey, v.slug) };
}

// ── the admin bodies: strict, pick-shaped ─────────────────────────────────────────────

const optionalText = (max: number) => z.string().trim().max(max).nullish();
const webAddress = z.string().trim().max(2000).refine((v) => { try { return ["https:", "http:"].includes(new URL(v).protocol); } catch { return false; } }, "Use a full web address.");

/** Create: the city, the name and what is known about the place. The slug may be given; otherwise it is made. */
export const venueCreateBodySchema = z.object({
  city: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(300),
  slug: z.string().trim().regex(VENUE_SLUG_RE).max(VENUE_SLUG_MAX).optional(),
  neighbourhoodId: z.string().trim().min(1).max(100).nullish(),
  address: optionalText(500),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  coordSource: z.enum(VENUE_COORD_SOURCES).nullish(),
  placeId: optionalText(255),
  officialUrl: webAddress.nullish(),
  status: z.enum(EVENT_VENUE_STATUSES).optional(),
}).strict();

/** Update: any of the same, except the city. A slug is accepted here only to be compared (Q8). */
export const venueUpdateBodySchema = venueCreateBodySchema.omit({ city: true }).partial().strict();
export const venueLinkBodySchema = z.object({ venueId: z.string().trim().min(1).max(64) }).strict();

export const VENUE_COPY = {
  /** V22 */ notFound: "We could not find that venue.",
  // New refusals for the admin routes, UNAPPROVED (logged in WORDING-PROPOSALS under VENUE-WHATS-ON-1).
  cityNotRun: "Venue pages are open only in the cities we run.",
  vagueName: "That name is an area or a placeholder, not one venue.",
  noSlug: "That name gives no page address. Enter one using letters, digits and hyphens.",
  slugTaken: "Another venue in this city already uses that page address.",
  slugFixed: "A live venue's page address cannot change.",
  outsideCity: "That point is outside the city. Venue pages are for venues inside it.",
  halfPoint: "A point needs both a latitude and a longitude.",
  areaOtherCity: "That neighborhood is not in this city.",
  eventNotFound: "We could not find that event.",
  eventOtherCity: "That event is in another city.",
  eventOutsideCity: "That event is held outside the city, so it has no venue page.",
} as const;
