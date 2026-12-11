/**
 * Venue "what's on" page: the approved copy (board-venue-whats-on, V1 to V26) and the pure helpers the page, the
 * entry points and their tests read. No fetch, no hooks.
 */
import type { CityEventCard } from "@shared/city-events";
import type { VenueEventBadges } from "@shared/event-venues";
import type { SaveItemBody } from "@shared/saved-items";
import type { DetailsPhoto } from "@/lib/details";

export interface VenuePageData {
  venue: {
    name: string; city: string; cityKey: string; slug: string; path: string; neighbourhood: string | null;
    neighbourhoodSlug?: string | null;
    address: string | null; lat: number | null; lng: number | null; officialUrl: string | null;
    placeId: string | null; canSave: boolean;
  };
  cover: { url: string; source: string; license: string | null; attribution: string | null } | null;
  hours: { lines: string[]; checked: string; sourceName: string; sourceUrl: string } | null;
  events: Array<CityEventCard & { badges: VenueEventBadges }>;
  upcomingCount: number;
  lastEventEndedOn: string | null;
  indexable: boolean;
}

export interface VenueRowEntry { name: string; cityKey: string; slug: string; path: string; neighbourhood: string | null; upcomingCount: number }

export const VENUE_PAGE_COPY = {
  /** V1 */ kind: "Venue",
  /** V3 */ save: "Save",
  /** V4 */ share: "Share",
  /** V5 */ whatsOnAt: (venue: string) => `What's on at ${venue}`,
  /** V6 */ upcoming: (n: number) => `${n} upcoming`,
  /** V7 */ tonight: "Tonight",
  /** V8 */ free: "Free",
  /** V9 */ details: "Details",
  /** V11 */ thisWeekend: "This weekend",
  /** V12 */ address: "Address",
  /** V13 */ hours: "Hours",
  /** V14 */ checkedOn: (date: string) => `Checked ${date} on the official site`,
  /** V15 */ officialSite: "Official site",
  /** V16 */ hoursNotChecked: "Hours not checked yet",
  /** V17 */ nothingListed: (venue: string) => `Nothing is listed at ${venue} right now.`,
  /** V18 */ lastEnded: (date: string) => `The last event here ended ${date}.`,
  /** V19, V20 */ seeWhatsOnIn: (place: string) => `See what's on in ${place}`,
  /** V21 */ notOnMap: "This venue is not on the map yet.",
  /** V22 */ notFound: "We could not find that venue.",
  /** V23 */ seeWhatsOnHere: "See what's on here",
  /** V24 as ruled (Q7) */ venuesRowTitle: "Venues with upcoming events",
  osmCredit: "© OpenStreetMap contributors",
  // Not on the board: the two states a page needs while it reads. Logged in WORDING-PROPOSALS as UNAPPROVED.
  loading: "Loading the venue",
  readFailed: "This venue could not be read right now. Try again in a moment.",
} as const;

/**
 * Q6, stated once: a venue page may be indexed only when it was read and has at least one upcoming event. Loading,
 * failed, unknown and empty pages are all noindex.
 */
export function venuePageNoindex(page: Pick<VenuePageData, "indexable" | "upcomingCount"> | null | undefined): boolean {
  return !(page && page.indexable === true && page.upcomingCount >= 1);
}

/** V2: "Gion, Kyoto", or the city alone when no neighborhood is stored. */
export function venueWhereLine(v: { neighbourhood: string | null; city: string }): string {
  const hood = (v.neighbourhood ?? "").trim();
  return hood ? `${hood}, ${v.city}` : v.city;
}

/** V25, V26. */
export function upcomingEventsLabel(n: number): string {
  return n === 1 ? "1 upcoming event" : `${n} upcoming events`;
}

const utcDate = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "Nov 21, 2026" from a stored local day. Null when the day cannot be read. */
export function venueLongDate(iso: string | null | undefined): string | null {
  const d = utcDate(iso ?? "");
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;
}

/** "Sat, Dec 13". */
export function venueShortDate(iso: string): string | null {
  const d = utcDate(iso);
  return d ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : null;
}

/** "18:00" to "6:00 pm". Null for anything that is not a stored HH:MM. */
export function venueClock(hhmm: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23 || Number(m[2]) > 59) return null;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

/** The two tiles of the date block: "Dec" and "11". */
export function venueDateTile(firstDate: string): { month: string; day: string } | null {
  const d = utcDate(firstDate);
  if (!d) return null;
  return { month: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), day: String(d.getUTCDate()) };
}

/**
 * One event's line under its title: the day ("Tonight" for a one-day event on today), the start time only when one
 * was announced, and the event's own price line. A missing time or price is left out, never filled in.
 */
export function venueEventLine(e: { firstDate: string; lastDate: string; startTime?: string | null; priceLine?: string | null; badges: VenueEventBadges }): string {
  const oneDay = !e.lastDate || e.lastDate === e.firstDate;
  const first = venueShortDate(e.firstDate);
  const day = oneDay
    ? e.badges.tonight ? VENUE_PAGE_COPY.tonight : first
    : [first, venueShortDate(e.lastDate)].filter(Boolean).join(" to ");
  const time = venueClock(e.startTime);
  const when = [day, time].filter(Boolean).join(", ");
  const price = (e.priceLine ?? "").trim();
  // The Free badge already says it; the line does not repeat it.
  return [when, price && price !== VENUE_PAGE_COPY.free ? price : ""].filter(Boolean).join(" · ");
}

/** V14 from the server's "checked <date>" stamp. */
export function venueHoursCheckedLine(checked: string): string {
  return VENUE_PAGE_COPY.checkedOn(checked.replace(/^checked\s+/i, "").trim());
}

/** Q5: the cover as a credited photo, or null. Never an event's poster. */
export function venueCoverPhoto(cover: VenuePageData["cover"]): DetailsPhoto | null {
  if (!cover || !/^(https?:\/\/|\/)/i.test(cover.url)) return null;
  return { url: cover.url, author: cover.attribution, licence: cover.license, source: cover.source === "ours" ? null : cover.source, creditRequired: cover.source !== "ours" };
}

/** Q4: what Save stores, only for a venue tied to a place we already hold. Null draws no Save. */
export function venueSaveItem(v: VenuePageData["venue"], cover: VenuePageData["cover"]): SaveItemBody | null {
  const placeId = (v.placeId ?? "").trim();
  if (!v.canSave || !placeId) return null;
  return { contentType: "gem", contentId: placeId, contentName: v.name, contentImage: cover?.url ?? null, city: v.city };
}

/** The empty state's two ways back: the neighborhood (only when one is stored) and the city. */
export function venueBackLinks(v: { neighbourhood: string | null; neighbourhoodSlug?: string | null; city: string }): Array<{ label: string; href: string; testId: string }> {
  const cityHref = `/discover/location/${encodeURIComponent(v.city)}`;
  const hood = (v.neighbourhood ?? "").trim();
  const slug = (v.neighbourhoodSlug ?? "").trim();
  return [
    // The city page filters by ?neighborhood=<slug>, so the area link needs the stored slug as well as the name.
    ...(hood && slug ? [{ label: VENUE_PAGE_COPY.seeWhatsOnIn(hood), href: `${cityHref}?neighborhood=${encodeURIComponent(slug)}`, testId: "venue-back-neighborhood" }] : []),
    { label: VENUE_PAGE_COPY.seeWhatsOnIn(v.city), href: cityHref, testId: "venue-back-city" },
  ];
}

/** The venue page of an event, read off whatever shape carries it. Only an in-app /venues path is accepted. */
export function eventVenuePage(data: unknown): { name: string; path: string } | null {
  const v = (data as any)?.venuePage;
  if (!v || typeof v.path !== "string" || !v.path.startsWith("/venues/")) return null;
  return { name: typeof v.name === "string" ? v.name : "", path: v.path };
}
