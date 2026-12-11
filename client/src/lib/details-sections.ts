/**
 * Board 5 (design pack 2026-12-09, approved Dec 9) — the Details views' content model, in ONE pure module.
 *
 * The board draws the same skeleton for all seven views: kind, title, fact chips, the action row, then sections
 * (Overview, Good to know, Location and getting there, Organizer or Provider, Tickets or Booking) plus the per-kind
 * sections (What's included, Meeting point, Day outline, Offerings, Why we suggest it).
 *
 * Every builder here is a §13 honest renderer: an absent field produces NO row, never "Unknown", never a placeholder
 * sentence. The three new logistics rows (transport, nearest station, from your last stop) have no stored data yet —
 * the strings file says so out loud — so these builders are the components' only brain and the tests drive every state
 * from fixtures.
 *
 * Strings are the approved N1-N52 set (WORDING-PROPOSALS.md, Dec 9). They live here as literals so no surface can
 * paraphrase them.
 */
import type { ReactNode } from "react";
import { paragraphs } from "./details";
import { petsWelcomeRow } from "@shared/ready-made-extras";

// ─── The model DetailsView draws ────────────────────────────────────────────────────────────────────

/** One "label / value" row: the board's Good to know, Location and Booking rows. */
export type DetailsRow = {
  /** N13-N20, N36, N44, N46, N48. */
  label: string;
  value: string;
  /** A second, smaller line under the value (a source, a provider's own words). */
  note?: string;
  /** Lets a surface (and a test) name the row it drew. */
  testId?: string;
  /** An in-app page the value opens (a venue's page). Absent: the value is plain text. */
  href?: string;
  /** One short in-app link under the value ("See what's on here"). */
  link?: { label: string; href: string; testId?: string };
};

/** One section. Every part is optional: a section with nothing in it is never passed. */
export type DetailsSection = {
  title: string;
  testId?: string;
  paragraphs?: string[];
  rows?: DetailsRow[];
  /** The board's dotted list (an event's Good to know lines). */
  bullets?: string[];
  /** Draw the bullets as a real list with disc markers (the ready-made page) instead of the board's middle dot. */
  bulletList?: boolean;
  /** Sentence lines in the flow, no dot (a service's What's included list, Dec 10). */
  lines?: string[];
  links?: { label: string; href: string; testId?: string }[];
  /** The small "Source: …" line the board draws under a section's facts (N26). */
  source?: string;
  /** A control that belongs to the section itself (an offering's own buy control). */
  footer?: ReactNode;
};

/** N1-N12: the approved section heads, once. */
export const DETAILS_SECTION_TITLES = {
  overview: "Overview",
  goodToKnow: "Good to know",
  location: "Location and getting there",
  organizer: "Organizer",
  provider: "Provider",
  tickets: "Tickets",
  booking: "Booking",
  whatsIncluded: "What's included",
  meetingPoint: "Meeting point",
  dayOutline: "Day outline",
  offerings: "Offerings",
  whyWeSuggestIt: "Why we suggest it",
} as const;

/** N13-N20 + N36, N44, N46, N48: the approved row labels, once. */
export const DETAILS_ROW_LABELS = {
  venue: "Venue",
  /** E9: the venue's own address, where the event row stores one. */
  address: "Address",
  area: "Area",
  hours: "Hours",
  admission: "Admission",
  goodFor: "Good for",
  price: "Price",
  checkIn: "Check-in",
  checkOut: "Check-out",
  transport: "Transport",
  nearestStation: "Nearest station",
  fromLastStop: "From your last stop",
  dayOneStartsNear: "Day 1 starts near",
} as const;

/** N21-N25, plus the two kind words the board already uses for its event and expert pages. */
export const DETAILS_KIND_LABELS = {
  event: "Event",
  place: "Place",
  service: "Service",
  stay: "Stay",
  /** Approved by the owner, Dec 10: the hotel-or-activity view's label for an activity, beside "Stay". */
  activity: "Activity",
  recommended: "Recommended",
  readyMade: "Ready-made",
  expert: "Local expert",
} as const;

export type DetailsKind = keyof typeof DETAILS_KIND_LABELS;

// ─── Transport: three states, one row (N36-N43) ─────────────────────────────────────────────────────

/**
 * The three states the board rules. A provider has not answered ⇒ NO row at all: `not_stated` is a state a surface may
 * pass once the field exists, and it is never inferred from silence (a synthesized "Not stated" would be a claim).
 */
export type TransportState = "included" | "not_included" | "not_stated";

/** Where the traveler has to get to, which picks the approved sentence. */
export type TransportWhere = "meeting_point" | "venue" | "between_stops";

/** The fixed pickup list (ruling 3): hotel, station, meeting point, shuttle. */
export const TRANSPORT_PICKUP_TYPES = ["hotel", "station", "meeting_point", "shuttle"] as const;
export type TransportPickupType = (typeof TRANSPORT_PICKUP_TYPES)[number];

export type TransportInput = {
  state?: TransportState | string | null;
  /** The provider's own words after "Included." (N37). */
  detail?: string | null;
  where?: TransportWhere | null;
  pickupType?: TransportPickupType | string | null;
};

const TRANSPORT_STATES: readonly TransportState[] = ["included", "not_included", "not_stated"];

/** A stored three-state value, or null for anything this build does not know (never a guess). */
export function transportState(value: unknown): TransportState | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, TransportState> = {
    included: "included",
    pickup_included: "included",
    pickup_available: "included",
    not_included: "not_included",
    excluded: "not_included",
    meet_at_point: "not_included",
    not_stated: "not_stated",
    unknown: "not_stated",
  };
  const resolved = aliases[key] ?? null;
  return resolved && TRANSPORT_STATES.includes(resolved) ? resolved : null;
}

/** A pickup type from the fixed list, or null (ruling 3 keeps the list closed). */
export function transportPickupType(value: unknown): TransportPickupType | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (TRANSPORT_PICKUP_TYPES as readonly string[]).includes(key) ? (key as TransportPickupType) : null;
}

/**
 * The one Transport row. `null` when there is nothing stored — the row is then not drawn at all, which is the state
 * every surface is in today (no column holds this yet; the strings file names that gap).
 */
export function transportRow(input: TransportInput | null | undefined): DetailsRow | null {
  const state = transportState(input?.state);
  if (!state) return null;
  const where = input?.where ?? "meeting_point";
  const detail = (input?.detail ?? "").trim();

  // A ready-made's row is about the plan between its stops (Dec 10 2026): the state once, then the provider's note
  // only when it says more than the state does.
  if (where === "between_stops") {
    const word = state === "included" ? "Included" : state === "not_included" ? "Not included" : "Not stated";
    return row(DETAILS_ROW_LABELS.transport, word, transportNoteAddsSomething(detail) ? detail : undefined, "details-row-transport");
  }

  if (state === "included") {
    if (!detail) return row(DETAILS_ROW_LABELS.transport, "Included.", undefined, "details-row-transport");
    return row(DETAILS_ROW_LABELS.transport, `Included. ${detail}`, undefined, "details-row-transport");
  }

  if (state === "not_included") {
    if (where === "venue") return row(DETAILS_ROW_LABELS.transport, "Not included. Make your own way to the venue.", undefined, "details-row-transport");
    return row(DETAILS_ROW_LABELS.transport, "Not included. Make your own way to the meeting point.", undefined, "details-row-transport");
  }

  // not_stated
  if (where === "venue") return row(DETAILS_ROW_LABELS.transport, "Not stated. Check the official site.", undefined, "details-row-transport");
  return row(DETAILS_ROW_LABELS.transport, "Not stated. Ask the provider.", undefined, "details-row-transport");
}

/** False for an empty note and for one that only restates the state ("Included.", "Transport between stops is included."). */
export function transportNoteAddsSomething(note: string | null | undefined): boolean {
  const plain = (note ?? "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return false;
  return !/^(transport( between stops)? is )?(not )?(included|stated)$/.test(plain);
}

function row(label: string, value: string, note?: string, testId?: string): DetailsRow {
  return { label, value, ...(note ? { note } : {}), ...(testId ? { testId } : {}) };
}

// ─── Nearest station, from your last stop, Day 1 starts near (N44-N48) ──────────────────────────────

/** The Pets row for a ready-made: the expert's stored yes or no, or null when nobody answered. */
export function petsRow(value: unknown): DetailsRow | null {
  const r = petsWelcomeRow(value);
  return r ? row(r.label, r.value, r.note, "details-row-pets") : null;
}

/** A station name, trimmed, or null. */
function stationName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  return name || null;
}

/** A whole, non-negative walk time, or null (half a pair is never rendered). */
function walkMinutes(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const minutes = Math.round(value);
  return minutes >= 0 ? minutes : null;
}

/** N45: "{station}, {n} min walk". */
export function stationWalkLine(station: string, minutes: number): string {
  return `${station}, ${minutes} min walk`;
}

/** N44 + N45. No station ⇒ no row; a station with no walk time is NOT read as "0 min". */
export function nearestStationRow(input: { station?: string | null; walkMinutes?: number | null } | null | undefined): DetailsRow | null {
  const station = stationName(input?.station);
  const minutes = walkMinutes(input?.walkMinutes);
  if (!station || minutes === null) return null;
  return row(DETAILS_ROW_LABELS.nearestStation, stationWalkLine(station, minutes), undefined, "details-row-nearest-station");
}

/** N46 + N47: only when the item is in the plan AND a stop comes before it. */
export function fromLastStopRow(input: { minutes?: number | null; stop?: string | null } | null | undefined): DetailsRow | null {
  const minutes = walkMinutes(input?.minutes);
  const stop = stationName(input?.stop);
  if (minutes === null || !stop) return null;
  return row(DETAILS_ROW_LABELS.fromLastStop, `${minutes} min from ${stop}`, undefined, "details-row-from-last-stop");
}

/** N48 + N45: a ready-made shows where Day 1 starts instead of one nearest station. */
export function dayOneStartsNearRow(input: { station?: string | null; walkMinutes?: number | null } | null | undefined): DetailsRow | null {
  const station = stationName(input?.station);
  const minutes = walkMinutes(input?.walkMinutes);
  if (!station || minutes === null) return null;
  return row(DETAILS_ROW_LABELS.dayOneStartsNear, stationWalkLine(station, minutes), undefined, "details-row-day1-starts-near");
}

// ─── Source line, partner lines (N26, N31-N34) ──────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** N26: "Source: {source}, checked {month year}". No source ⇒ no line. */
export function sourceLine(source: string | null | undefined, checkedAt: Date | string | null | undefined): string | null {
  const name = (source ?? "").trim();
  if (!name) return null;
  const month = monthYear(checkedAt);
  return month ? `Source: ${name}, checked ${month}` : `Source: ${name}`;
}

function monthYear(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // UTC: a fact checked at 00:00Z reads the same month on every server and in every test.
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** N31: "Offered by {partner}". */
export function offeredByLine(partner: string | null | undefined): string | null {
  const name = (partner ?? "").trim();
  return name ? `Offered by ${name}` : null;
}

/** N32: "Price from {partner}". */
export function priceFromLine(partner: string | null | undefined): string | null {
  const name = (partner ?? "").trim();
  return name ? `Price from ${name}` : null;
}

/** N33: "Price and availability are shown by {partner} when you book." */
export function priceAndAvailabilityLine(partner: string | null | undefined): string | null {
  const name = (partner ?? "").trim();
  return name ? `Price and availability are shown by ${name} when you book.` : null;
}

/** N34: "Built by {name}, local expert". */
export function builtByLine(name: string | null | undefined): string | null {
  const who = (name ?? "").trim();
  return who ? `Built by ${who}, local expert` : null;
}

// ─── Shared row helpers ─────────────────────────────────────────────────────────────────────────────

/** A row that only exists when the value does. Used for Venue / Area / Hours / Admission / Price / Check-in-out. */
export function textRow(label: string, value: string | null | undefined, testId?: string): DetailsRow | null {
  const text = (value ?? "").trim();
  return text ? row(label, text, undefined, testId) : null;
}

/** Drop the nulls and the sections that lost every part. */
export function compactSections(sections: readonly (DetailsSection | null | undefined)[]): DetailsSection[] {
  const out: DetailsSection[] = [];
  for (const section of sections) {
    if (!section) continue;
    const hasBody =
      (section.paragraphs?.length ?? 0) > 0 ||
      (section.rows?.length ?? 0) > 0 ||
      (section.bullets?.length ?? 0) > 0 ||
      (section.lines?.length ?? 0) > 0 ||
      (section.links?.length ?? 0) > 0 ||
      Boolean(section.source) ||
      section.footer != null;
    if (hasBody) out.push(section);
  }
  return out;
}

/** Drop the nulls from a row list (the builders above return `DetailsRow | null`). */
export function rows(list: readonly (DetailsRow | null | undefined)[]): DetailsRow[] {
  return list.filter((r): r is DetailsRow => r != null);
}

// ─── Per-kind content, board 5 A-G ──────────────────────────────────────────────────────────────────

export type DetailsContent = {
  kind: string;
  chips: string[];
  sections: DetailsSection[];
};

/** A chips list with the absent parts dropped and no empty pill left behind. */
export function chips(list: readonly (string | null | undefined)[]): string[] {
  return list.map((c) => (c ?? "").trim()).filter((c) => c.length > 0);
}

/** Board 5 A. Only what the event record actually carries. */
export function eventDetailsContent(input: {
  when?: string | null;
  venue?: string | null;
  area?: string | null;
  priceNote?: string | null;
  overview?: string | null;
  transport?: TransportInput | null;
  bullets?: readonly string[] | null;
  station?: { station?: string | null; walkMinutes?: number | null } | null;
  lastStop?: { minutes?: number | null; stop?: string | null } | null;
  organizerName?: string | null;
  officialUrl?: string | null;
  ticketUrl?: string | null;
  /** The venue address a local expert gave for an event they shared. */
  address?: string | null;
  /** E125: the local expert who shared the event. `href` is their storefront, or null when they have none. */
  sharedBy?: { line: string; href: string | null } | null;
  /** Migration 487: the venue's "what's on" page, only when the event is tied to a live venue. */
  venuePagePath?: string | null;
}): DetailsContent {
  const venuePath = typeof input.venuePagePath === "string" && input.venuePagePath.startsWith("/venues/") ? input.venuePagePath : null;
  const venueRow = textRow(DETAILS_ROW_LABELS.venue, input.venue, "details-row-venue");
  if (venueRow && venuePath) {
    venueRow.href = venuePath;
    venueRow.link = { label: "See what's on here", href: venuePath, testId: "details-link-venue-page" };
  }
  const overview = (input.overview ?? "").trim();
  const sharedBy = input.sharedBy && input.sharedBy.line.trim() ? input.sharedBy : null;
  const officialUrl = (input.officialUrl ?? "").trim() || null;
  const ticketUrl = (input.ticketUrl ?? "").trim() || null;
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.overview, testId: "section-overview", paragraphs: paragraphs(overview) },
    {
      title: DETAILS_SECTION_TITLES.goodToKnow,
      testId: "section-good-to-know",
      rows: rows([transportRow(input.transport ?? null)]),
      bullets: (input.bullets ?? []).map((b) => b.trim()).filter(Boolean),
    },
    {
      title: DETAILS_SECTION_TITLES.location,
      testId: "section-location",
      rows: rows([
        venueRow,
        textRow(DETAILS_ROW_LABELS.address, input.address, "details-row-address"),
        textRow(DETAILS_ROW_LABELS.area, input.area, "details-row-area"),
        nearestStationRow(input.station ?? null),
        fromLastStopRow(input.lastStop ?? null),
      ]),
    },
    {
      title: DETAILS_SECTION_TITLES.organizer,
      testId: "section-organizer",
      // An event a local expert shared names them here (E125), linked to their storefront when they have one, and
      // its checked link reads "Organizer's page" (E128). No review date is shown.
      paragraphs: [(input.organizerName ?? "").trim(), sharedBy && !sharedBy.href ? sharedBy.line : ""].filter(Boolean),
      links: [
        ...(sharedBy && sharedBy.href ? [{ label: sharedBy.line, href: sharedBy.href, testId: "details-link-shared-by" }] : []),
        ...(officialUrl ? [{ label: sharedBy ? "Organizer's page" : "Official site", href: officialUrl, testId: "details-link-official-site" }] : []),
      ],
    },
    {
      title: DETAILS_SECTION_TITLES.tickets,
      testId: "section-tickets",
      // N27 is the honest line when no ticket link is stored; a stored link is drawn as the section's own link.
      links: ticketUrl ? [{ label: "Get tickets", href: ticketUrl, testId: "details-link-tickets" }] : [],
      paragraphs: ticketUrl ? [] : ["No ticket is listed for this event."],
    },
  ]);
  return {
    kind: DETAILS_KIND_LABELS.event,
    chips: chips([input.when, input.venue, input.area, input.priceNote]),
    sections,
  };
}

/** Board 5 B. A gem is a place: no address, no map, no map link (the Aug 29 ruling stands). */
export function gemDetailsContent(input: {
  area?: string | null;
  /** The short "good for" the CHIP carries (board 5 B: "Good for a quiet morning"). */
  goodFor?: string | null;
  /** The fuller list the Good to know ROW carries. Absent ⇒ the row shows the chip's words. */
  goodForRow?: string | null;
  /** The curator the CHIP names ("curated by Mika"); there is no separate line (Dec 10, fix 7). */
  curatedBy?: string | null;
  overview?: string | null;
  source?: { name?: string | null; checkedAt?: Date | string | null } | null;
  /** A shipped fact source note, used verbatim as the ONE line when no named source exists. */
  sourceNote?: string | null;
  hours?: string | null;
  admission?: string | null;
  transport?: TransportInput | null;
  station?: { station?: string | null; walkMinutes?: number | null } | null;
  lastStop?: { minutes?: number | null; stop?: string | null } | null;
  bookable?: boolean;
}): DetailsContent {
  const overview = (input.overview ?? "").trim();
  // N26, once, at the foot of Good to know (Dec 10, fix 6): one line, no per-row notes.
  // ONE line under the facts (fix 6): the approved N26 form when a named source is stored, else the shipped note.
  const source = (input.source ? sourceLine(input.source.name, input.source.checkedAt) : null) ?? ((input.sourceNote ?? "").trim() || null);
  const facts = rows([
    textRow(DETAILS_ROW_LABELS.hours, input.hours, "details-row-hours"),
    textRow(DETAILS_ROW_LABELS.admission, input.admission, "details-row-admission"),
    textRow(DETAILS_ROW_LABELS.goodFor, input.goodForRow ?? input.goodFor, "details-row-good-for"),
  ]);
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.overview, testId: "section-overview", paragraphs: paragraphs(overview) },
    {
      title: DETAILS_SECTION_TITLES.goodToKnow,
      testId: "section-good-to-know",
      rows: rows([transportRow(input.transport ?? null), ...facts]),
      ...(source ? { source } : {}),
    },
    {
      title: DETAILS_SECTION_TITLES.location,
      testId: "section-location",
      rows: rows([
        textRow(DETAILS_ROW_LABELS.area, input.area, "details-row-area"),
        nearestStationRow(input.station ?? null),
        fromLastStopRow(input.lastStop ?? null),
      ]),
    },
    {
      title: DETAILS_SECTION_TITLES.booking,
      testId: "section-booking",
      // N28 is a claim ("no booking is needed"), so it needs the stored answer — `false`. Unknown draws nothing.
      paragraphs: input.bookable === false ? ["No booking is needed to visit."] : [],
    },
  ]);
  const goodForChip = (input.goodFor ?? "").trim() ? `Good for ${(input.goodFor ?? "").trim().toLowerCase()}` : null;
  const curatedChip = (input.curatedBy ?? "").trim() ? `curated by ${(input.curatedBy ?? "").trim()}` : null;
  return {
    kind: DETAILS_KIND_LABELS.place,
    chips: chips([input.area, goodForChip, curatedChip]),
    sections,
  };
}

/** Board 5 C. */
export function serviceDetailsContent(input: {
  duration?: string | null;
  area?: string | null;
  priceNote?: string | null;
  overview?: string | null;
  transport?: TransportInput | null;
  included?: readonly string[] | null;
  meetingPoint?: string | null;
  station?: { station?: string | null; walkMinutes?: number | null } | null;
  addressAfterBooking?: boolean;
  providerName?: string | null;
  price?: string | null;
  priceConfirmedBeforePay?: boolean;
}): DetailsContent {
  const overview = (input.overview ?? "").trim();
  const included = (input.included ?? []).map((i) => i.trim()).filter(Boolean);
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.overview, testId: "section-overview", paragraphs: paragraphs(overview) },
    {
      title: DETAILS_SECTION_TITLES.whatsIncluded,
      testId: "section-whats-included",
      rows: rows([transportRow(input.transport ?? null)]),
      // Claude's check, fix 9 (Dec 10 2026): dot bullets, exactly like an event's Good to know.
      bullets: included,
    },
    {
      title: DETAILS_SECTION_TITLES.meetingPoint,
      testId: "section-meeting-point",
      rows: rows([
        textRow(DETAILS_ROW_LABELS.area, input.area, "details-row-area"),
        nearestStationRow(input.station ?? null),
      ]),
      lines: input.addressAfterBooking ? ["The exact address is sent after you book."] : [],
    },
    {
      title: DETAILS_SECTION_TITLES.provider,
      testId: "section-provider",
      paragraphs: [(input.providerName ?? "").trim()].filter(Boolean),
    },
    {
      title: DETAILS_SECTION_TITLES.booking,
      testId: "section-booking",
      rows: rows([textRow(DETAILS_ROW_LABELS.price, input.price, "details-row-price")]),
      lines: input.priceConfirmedBeforePay ? ["The provider confirms a price before you pay."] : [],
    },
  ]);
  return {
    kind: DETAILS_KIND_LABELS.service,
    chips: chips([input.duration, input.area, input.priceNote]),
    sections,
  };
}

/** Board 5 D. A hotel or an activity from a partner feed. */
export function supplyDetailsContent(input: {
  isHotel?: boolean;
  area?: string | null;
  pricePartner?: string | null;
  overview?: string | null;
  transport?: TransportInput | null;
  checkIn?: string | null;
  checkOut?: string | null;
  station?: { station?: string | null; walkMinutes?: number | null } | null;
  partnerName?: string | null;
}): DetailsContent {
  const overview = (input.overview ?? "").trim();
  const partner = (input.partnerName ?? "").trim() || null;
  const offeredBy = offeredByLine(partner);
  const bookingLine = priceAndAvailabilityLine(partner);
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.overview, testId: "section-overview", paragraphs: paragraphs(overview) },
    {
      title: DETAILS_SECTION_TITLES.goodToKnow,
      testId: "section-good-to-know",
      rows: rows([
        transportRow(input.transport ?? null),
        textRow(DETAILS_ROW_LABELS.checkIn, input.checkIn, "details-row-check-in"),
        textRow(DETAILS_ROW_LABELS.checkOut, input.checkOut, "details-row-check-out"),
      ]),
    },
    {
      title: DETAILS_SECTION_TITLES.location,
      testId: "section-location",
      rows: rows([
        textRow(DETAILS_ROW_LABELS.area, input.area, "details-row-area"),
        nearestStationRow(input.station ?? null),
      ]),
    },
    {
      title: DETAILS_SECTION_TITLES.provider,
      testId: "section-provider",
      paragraphs: offeredBy ? [offeredBy] : [],
    },
    {
      title: DETAILS_SECTION_TITLES.booking,
      testId: "section-booking",
      paragraphs: bookingLine ? [bookingLine] : [],
    },
  ]);
  return {
    kind: input.isHotel === false ? DETAILS_KIND_LABELS.activity : DETAILS_KIND_LABELS.stay,
    chips: chips([input.area, priceFromLine(partner)]),
    sections,
  };
}

/** Board 5 E. Not bookable here, so there is no Transport row at all. */
export function recommendationDetailsContent(input: {
  area?: string | null;
  goodFor?: string | null;
  reasons?: readonly string[] | null;
  station?: { station?: string | null; walkMinutes?: number | null } | null;
  lastStop?: { minutes?: number | null; stop?: string | null } | null;
}): DetailsContent {
  const reasons = (input.reasons ?? []).map((r) => r.trim()).filter(Boolean);
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.whyWeSuggestIt, testId: "section-why", bullets: reasons },
    {
      title: DETAILS_SECTION_TITLES.location,
      testId: "section-location",
      rows: rows([
        textRow(DETAILS_ROW_LABELS.area, input.area, "details-row-area"),
        nearestStationRow(input.station ?? null),
        fromLastStopRow(input.lastStop ?? null),
      ]),
    },
  ]);
  return { kind: DETAILS_KIND_LABELS.recommended, chips: chips([input.area, input.goodFor]), sections };
}

/** Board 5 F. A plan package: Day outline, then Good to know about the plan as a whole. */
export function readyMadeDetailsContent(input: {
  duration?: string | null;
  city?: string | null;
  priceNote?: string | null;
  overview?: string | null;
  days?: readonly { label: string; value: string }[] | null;
  transport?: TransportInput | null;
  dayOneStarts?: { station?: string | null; walkMinutes?: number | null } | null;
  bullets?: readonly string[] | null;
  /** The expert's stored pets answer; null or absent draws no row. */
  petsWelcome?: boolean | null;
  authorName?: string | null;
  price?: string | null;
  /** What the price buys, drawn in the Booking section under Price (the live page's own lines). */
  bookingNotes?: ReactNode;
}): DetailsContent {
  const overview = (input.overview ?? "").trim();
  const days = (input.days ?? [])
    .map((d) => ({ label: (d.label ?? "").trim(), value: (d.value ?? "").trim() }))
    .filter((d) => d.label && d.value)
    .map((d) => row(d.label, d.value, undefined, "details-row-day"));
  const builtBy = builtByLine(input.authorName);
  const sections = compactSections([
    { title: DETAILS_SECTION_TITLES.overview, testId: "section-overview", paragraphs: paragraphs(overview) },
    { title: DETAILS_SECTION_TITLES.dayOutline, testId: "section-day-outline", rows: days },
    {
      title: DETAILS_SECTION_TITLES.goodToKnow,
      testId: "section-good-to-know",
      rows: rows([transportRow(input.transport ?? null), dayOneStartsNearRow(input.dayOneStarts ?? null), petsRow(input.petsWelcome)]),
      bullets: (input.bullets ?? []).map((b) => b.trim()).filter(Boolean),
      bulletList: true,
    },
    {
      title: DETAILS_SECTION_TITLES.provider,
      testId: "section-provider",
      paragraphs: builtBy ? [builtBy] : [],
    },
    {
      title: DETAILS_SECTION_TITLES.booking,
      testId: "section-booking",
      rows: rows([textRow(DETAILS_ROW_LABELS.price, input.price, "details-row-price")]),
      ...(input.bookingNotes ? { footer: input.bookingNotes } : {}),
    },
  ]);
  return {
    kind: DETAILS_KIND_LABELS.readyMade,
    chips: chips([input.duration, input.city, input.priceNote]),
    sections,
  };
}

/** Board 5 G. A person, not an item: About and Offerings, and ONE Hire button. */
export function expertProfileContent(input: {
  city?: string | null;
  languages?: readonly string[] | null;
  about?: string | null;
  offerings?: readonly { name: string; price?: string | null }[] | null;
  offeringNote?: string | null;
}): DetailsContent {
  const about = (input.about ?? "").trim();
  const offerings = (input.offerings ?? [])
    .map((o) => ({ name: (o.name ?? "").trim(), price: (o.price ?? "").trim() }))
    .filter((o) => o.name)
    .map((o) => row(o.name, o.price || "By quote", undefined, "details-row-offering"));
  const languages = (input.languages ?? []).map((l) => l.trim()).filter(Boolean).join(", ");
  const sections = compactSections([
    { title: "About", testId: "section-about", paragraphs: about ? [about] : [] },
    {
      title: DETAILS_SECTION_TITLES.offerings,
      testId: "section-offerings",
      rows: offerings,
    },
  ]);
  return { kind: DETAILS_KIND_LABELS.expert, chips: chips([input.city, languages]), sections };
}

/** "Hire {first name}", the one label an expert's Hire control uses (approved Dec 8). */
export function hireLabel(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first ? `Hire ${first}` : "Hire this expert";
}
