/**
 * Local events posted by local experts (board-expert-local-events, strings E1 to E128; migration 485; rulings Q1 to
 * Q11, Dec 11 2026). Pure rules and copy: what may be sent, the automated checks a reviewer reads, the price line,
 * the derived status and the row a checked event becomes on the feed. No database and no network here.
 *
 * The rules that must not be weakened:
 *   - An event a reviewer has not approved is never in `city_events`. The feed reads only that table.
 *   - Price is free, paid or nothing. "By quote" is not a price kind: an event is not bookable through us.
 *   - Only `price_kind = 'free'` on an approved event counts as free. No price line is never free.
 *   - The pin is the expert's own placement on our OSM tiles. Nothing here reads a Google service.
 *   - `review_notes` is internal. `expertSubmissionView` is the one shape an expert reads, and it has no such key.
 */
import { z } from "zod";
import { OPERATING_MARKETS, type OperatingMarket } from "./operating-markets";
import { MARKET_TIMEZONES } from "./market-today";
import { deriveNights, haversineKm, isAllowedOwnOrCommonsPhoto, localDate, ticketUrlRefusal } from "./city-events";
import { zonedWallClockToInstant } from "./plan-timing";

/** Q8: an expert may send this many events in any seven days. */
export const EVENT_WEEKLY_CAP = 10;
/** Q8: an event may start at most this many months ahead. */
export const EVENT_HORIZON_MONTHS = 6;
export const EVENT_DESCRIPTION_MAX = 280;
/** A venue pin this close to another event's, on the same day, is flagged as a possible duplicate. */
export const EVENT_DUPLICATE_RADIUS_M = 150;
/** How far from the city's center a pin may sit when the outside-city setting is not set. */
export const EVENT_CITY_RADIUS_KM_DEFAULT = 60;

export const EVENT_SUBMISSION_STATUSES = ["in_review", "sent_back", "live", "withdrawn"] as const;
export type EventSubmissionStatus = (typeof EVENT_SUBMISSION_STATUSES)[number];
export const EVENT_EDIT_REVIEW_STATUSES = ["pending", "sent_back"] as const;
/** The whole set. There is no "by quote" kind and none may be added without a booking path. */
export const EVENT_PRICE_KINDS = ["free", "paid"] as const;
export type EventPriceKind = (typeof EVENT_PRICE_KINDS)[number];
/** Q5: link and note only in the first version. */
export const EVENT_VERIFY_KINDS = ["link", "note"] as const;
/** The `city_events.source` value an approved expert event carries; `source_id` is the submission's id. */
export const EXPERT_EVENT_SOURCE = "expert";

/** Q4: one currency per city, from the market's country. */
const CURRENCY_BY_COUNTRY: Readonly<Record<string, string>> = { JP: "JPY", IN: "INR", GB: "GBP", PT: "EUR", CO: "COP" };

export interface EventCity { name: string; marketKey: string; timeZone: string; currency: string; lat: number; lng: number }

/** The city an event may be posted in: an operating market with a zone and a currency. Anything else is null. */
export function eventCity(name: string | null | undefined): EventCity | null {
  const wanted = (name ?? "").trim().toLowerCase();
  if (!wanted) return null;
  const m: OperatingMarket | undefined = OPERATING_MARKETS.find((x) => x.cityName.toLowerCase() === wanted || x.marketKey === wanted);
  const timeZone = m ? MARKET_TIMEZONES[m.marketKey] : undefined;
  const currency = m ? CURRENCY_BY_COUNTRY[m.countryCode] : undefined;
  if (!m || !timeZone || !currency) return null;
  return { name: m.cityName, marketKey: m.marketKey, timeZone, currency, lat: m.lat, lng: m.lng };
}

/** Q1: the cities of the expert's approved applications that are cities we run. Deduplicated, in the given order. */
export function approvedEventCities(applicationCities: ReadonlyArray<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const c of applicationCities) {
    const city = eventCity(c);
    if (city && !out.includes(city.name)) out.push(city.name);
  }
  return out;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * What an expert may send, and nothing else: a strict pick-shaped body. The author, the status, the currency, the
 * review fields and the feed row are never read from a request.
 */
export const eventSubmissionBodySchema = z.object({
  title: text(300),
  city: text(100),
  neighbourhoodId: z.string().trim().min(1).max(100).nullish(),
  venue: text(300),
  venueAddress: optionalText(500),
  venueLat: z.number().min(-90).max(90).nullish(),
  venueLng: z.number().min(-180).max(180).nullish(),
  startsOn: z.string().regex(DAY).nullish(),
  startTime: z.string().regex(CLOCK).nullish(),
  endsOn: z.string().regex(DAY).nullish(),
  endTime: z.string().regex(CLOCK).nullish(),
  priceKind: z.enum(EVENT_PRICE_KINDS).nullish(),
  /** The entry price in whole units of the city's currency. Read only with `priceKind: "paid"`. */
  priceAmount: z.number().int().positive().max(100_000_000).nullish(),
  description: optionalText(EVENT_DESCRIPTION_MAX),
  imagePath: optionalText(2000),
  imageAuthor: optionalText(200),
  imageLicense: optionalText(200),
  imageSource: optionalText(200),
  verifyKind: z.enum(EVENT_VERIFY_KINDS).nullish(),
  verifyUrl: optionalText(2000),
  verifyNote: optionalText(2000),
}).strict();
export type EventSubmissionBody = z.infer<typeof eventSubmissionBodySchema>;

export const EVENT_COPY = {
  /** E3 */ statusNote: "Our team checks every event before it shows on the feed. You can follow it under My submitted events.",
  /** E6 */ cityHint: "You can post in the cities you are approved for.",
  /** E33 */ addLicense: "Add the license.",
  /** E36 */ addPhotographer: "Add the photographer.",
  /** E37 */ addSource: "Add the source.",
  /** E52 */ addTitle: "Add the event title.",
  /** E53 */ addVenue: "Add the venue.",
  /** E54 */ addStart: "Add the start date.",
  /** E55 */ startPast: "The start date is in the past.",
  /** E56 */ endBeforeStart: "The end is before the start.",
  /** E57 */ dropPin: "Drop the pin on the venue.",
  /** E58 */ addVerify: "Add one way for us to verify this.",
  /** E59 */ resellerLink: "That link is a ticket reseller or partner site. Use the organizer's own page.",
  /** E60 */ sent: "Sent. Our team will check it.",
  /** E62 */ inReview: "In review",
  /** E67 */ live: "Live on feed",
  /** E70 */ sentBack: "Sent back",
  /** E73 */ ended: "Ended",
  /** E81 */ withdrawn: "Withdrawn",
  /** E75 */ editWaiting: "Your edit is with our team. The checked version stays on the feed until we approve it.",
  /** E119 */ approveNeeds: "Approve needs the tick above and no Missing check. Send back needs a message.",
  /** E120 */ approved: "Approved. It is on the feed.",
  /** E121 */ sentBackDone: "Sent back to the expert.",
  /** E122 */ changed: "This event changed while you were reviewing it. Reload and review it again.",
  // New strings, UNAPPROVED (logged in WORDING-PROPOSALS under EXPERT-LOCAL-EVENTS-1).
  cityNotYours: "You can post only in the cities you are approved for.",
  weeklyCap: `You can send ${EVENT_WEEKLY_CAP} events in a week. Try again in a few days.`,
  tooFarAhead: `An event can start up to ${EVENT_HORIZON_MONTHS} months from today.`,
  addPrice: "Add the price per person.",
  badLink: "That link does not look right. Use a full web address.",
  badPhotoLink: "That photo link does not look right. Use a full web address.",
  endedLocked: "This event is over and can no longer be changed.",
  notApproved: "Posting events is open to approved local experts.",
} as const;

export interface EventIssue { field: string; message: string }

export interface NormalizedEvent {
  title: string; city: string; neighbourhoodId: string | null; venue: string; venueAddress: string | null;
  venueLat: number; venueLng: number; startsAt: Date; endsAt: Date | null; startTimeKnown: boolean;
  priceKind: EventPriceKind | null; priceCents: number | null; priceCurrency: string | null; description: string | null;
  imagePath: string | null; imageAuthor: string | null; imageLicense: string | null; imageSource: string | null;
  verifyKind: (typeof EVENT_VERIFY_KINDS)[number]; verifyUrl: string | null; verifyNote: string | null;
}

const clean = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s ? s : null;
};
const isWebAddress = (v: string): boolean => {
  try { return ["https:", "http:"].includes(new URL(v).protocol); } catch { return false; }
};

/** The last instant an event may start: the same calendar day, EVENT_HORIZON_MONTHS on, end of that day. */
export function eventHorizon(now: Date): Date {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() + EVENT_HORIZON_MONTHS);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

/**
 * The one admission rule for a new event and for an edit. `approvedCities` are the expert's own (Q1); `partnerHosts`
 * is the registry's list, passed in; `sentThisWeek` is how many the expert sent in the last seven days and is read
 * only for a NEW event (`isNew`). Returns every problem at once, each with the field it belongs to.
 */
export function admitEventSubmission(body: EventSubmissionBody, ctx: {
  approvedCities: readonly string[]; partnerHosts: readonly string[]; sentThisWeek: number; isNew: boolean; now: Date;
}): { ok: true; event: NormalizedEvent } | { ok: false; issues: EventIssue[] } {
  const issues: EventIssue[] = [];
  const city = eventCity(body.city);
  if (!city || !ctx.approvedCities.some((c) => c.toLowerCase() === city.name.toLowerCase())) {
    return { ok: false, issues: [{ field: "city", message: EVENT_COPY.cityNotYours }] };
  }
  if (ctx.isNew && ctx.sentThisWeek >= EVENT_WEEKLY_CAP) return { ok: false, issues: [{ field: "form", message: EVENT_COPY.weeklyCap }] };

  if (body.venueLat == null || body.venueLng == null) issues.push({ field: "pin", message: EVENT_COPY.dropPin });

  let startsAt: Date | null = null;
  let endsAt: Date | null = null;
  if (!body.startsOn) issues.push({ field: "startsOn", message: EVENT_COPY.addStart });
  else {
    // No announced time is stored as the start of that day and flagged date-only; it is never shown as 00:00.
    startsAt = zonedWallClockToInstant(body.startsOn, body.startTime ?? "00:00", city.timeZone);
    const today = localDate(ctx.now, city.timeZone);
    if (!startsAt) issues.push({ field: "startsOn", message: EVENT_COPY.addStart });
    else if (body.startsOn < today || (body.startTime && startsAt.getTime() < ctx.now.getTime())) issues.push({ field: "startsOn", message: EVENT_COPY.startPast });
    else if (startsAt.getTime() > eventHorizon(ctx.now).getTime()) issues.push({ field: "startsOn", message: EVENT_COPY.tooFarAhead });
    if (startsAt && (body.endsOn || body.endTime)) {
      // An end day with no time runs to the end of that day; an end time with no day is on the start day.
      endsAt = zonedWallClockToInstant(body.endsOn ?? body.startsOn, body.endTime ?? "23:59", city.timeZone);
      if (!endsAt || endsAt.getTime() < startsAt.getTime()) issues.push({ field: "endsOn", message: EVENT_COPY.endBeforeStart });
    }
  }

  const priceKind = body.priceKind ?? null;
  if (priceKind === "paid" && !body.priceAmount) issues.push({ field: "priceAmount", message: EVENT_COPY.addPrice });

  const imagePath = clean(body.imagePath);
  if (imagePath && !isWebAddress(imagePath)) issues.push({ field: "imagePath", message: EVENT_COPY.badPhotoLink });

  const verifyUrl = clean(body.verifyUrl);
  const verifyNote = clean(body.verifyNote);
  const verifyKind = body.verifyKind ?? null;
  if (!verifyKind || (verifyKind === "link" && !verifyUrl) || (verifyKind === "note" && !verifyNote)) {
    issues.push({ field: "verify", message: EVENT_COPY.addVerify });
  } else if (verifyKind === "link" && verifyUrl) {
    const refusal = ticketUrlRefusal(verifyUrl, ctx.partnerHosts);
    if (refusal === "bad_ticket_url") issues.push({ field: "verifyUrl", message: EVENT_COPY.badLink });
    else if (refusal) issues.push({ field: "verifyUrl", message: EVENT_COPY.resellerLink });
  }

  if (issues.length > 0 || !startsAt || !verifyKind || body.venueLat == null || body.venueLng == null) return { ok: false, issues };
  return {
    ok: true,
    event: {
      title: body.title, city: city.name, neighbourhoodId: clean(body.neighbourhoodId), venue: body.venue,
      venueAddress: clean(body.venueAddress), venueLat: body.venueLat, venueLng: body.venueLng,
      startsAt, endsAt, startTimeKnown: !!body.startTime,
      priceKind,
      // The currency is the city's (Q4), never the request's. Stored in hundredths so one column fits every currency.
      priceCents: priceKind === "paid" ? (body.priceAmount as number) * 100 : null,
      priceCurrency: priceKind === "paid" ? city.currency : null,
      description: clean(body.description),
      imagePath, imageAuthor: clean(body.imageAuthor), imageLicense: clean(body.imageLicense), imageSource: clean(body.imageSource),
      verifyKind, verifyUrl: verifyKind === "link" ? verifyUrl : null, verifyNote,
    },
  };
}

type PriceFields = { priceKind?: string | null; priceCents?: number | null; priceCurrency?: string | null };

/** "Free", "From JPY 1,500" (Q4), or null for no price line. An unknown kind draws nothing. */
export function eventPriceLine(e: PriceFields): string | null {
  if (e.priceKind === "free") return "Free";
  if (e.priceKind === "paid" && e.priceCents && e.priceCents > 0 && e.priceCurrency) {
    const amount = e.priceCents / 100;
    return `From ${e.priceCurrency} ${amount.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 })}`;
  }
  return null;
}
/** The Free filter's one test: the stored kind, and nothing inferred from a missing price. */
export function eventIsFree(e: PriceFields): boolean {
  return e.priceKind === "free";
}

type CoverFields = { imagePath?: string | null; imageAuthor?: string | null; imageLicense?: string | null; imageSource?: string | null };
/** A cover is shown only with a photographer, a license and a source (E35), from a host event cards may draw. */
export function eventCoverState(e: CoverFields): "none" | "no_credit" | "host_not_shown" | "ok" {
  if (!clean(e.imagePath)) return "none";
  if (!clean(e.imageAuthor) || !clean(e.imageLicense) || !clean(e.imageSource)) return "no_credit";
  return isAllowedOwnOrCommonsPhoto(e.imagePath) ? "ok" : "host_not_shown";
}

// ── the possible-duplicate flag ────────────────────────────────────────────────────────────────────────────────────
export interface DuplicateCandidate { id: string; title: string; city: string; startsAt: Date; venueLat: number | null; venueLng: number | null }
const words = (s: string) => new Set(s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
/** Similar titles: the same words, or most of the shorter title's words inside the other. */
export function titlesAreSimilar(a: string, b: string): boolean {
  const x = words(a); const y = words(b);
  if (x.size === 0 || y.size === 0) return false;
  let shared = 0;
  x.forEach((w) => { if (y.has(w)) shared += 1; });
  return shared / Math.min(x.size, y.size) >= 0.6;
}
/**
 * Same city, same local day, and a similar title or a pin within EVENT_DUPLICATE_RADIUS_M. It flags and never
 * blocks. `candidates` are other events already on the feed or waiting; the event itself is left out by id.
 */
export function findPossibleDuplicate(
  e: { id?: string | null; title: string; city: string; startsAt: Date; venueLat: number | null; venueLng: number | null },
  candidates: readonly DuplicateCandidate[],
  timeZone: string,
): { candidate: DuplicateCandidate; distanceM: number | null } | null {
  const day = localDate(e.startsAt, timeZone);
  for (const c of candidates) {
    if (c.id === e.id || c.city.toLowerCase() !== e.city.toLowerCase() || localDate(c.startsAt, timeZone) !== day) continue;
    const located = e.venueLat != null && e.venueLng != null && c.venueLat != null && c.venueLng != null;
    const distanceM = located ? Math.round(haversineKm(e.venueLat as number, e.venueLng as number, c.venueLat as number, c.venueLng as number) * 1000) : null;
    if (titlesAreSimilar(e.title, c.title) || (distanceM != null && distanceM <= EVENT_DUPLICATE_RADIUS_M)) return { candidate: c, distanceM };
  }
  return null;
}

// ── the reviewer's automated checks ────────────────────────────────────────────────────────────────────────────────
export type EventCheckState = "met" | "missing" | "check";
export interface EventCheckLine { key: "date" | "place" | "cover" | "link" | "duplicate"; state: EventCheckState; message: string }
const shortDate = (d: Date, timeZone: string) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
const distanceLabel = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

/**
 * The five lines a reviewer reads (E99 to E112). "Missing" blocks Approve: date, place and link. "Check" does not:
 * cover and duplicate. Nothing here opens the link or calls any service; a person does the verifying.
 */
export function eventAutomatedChecks(
  e: CoverFields & { id?: string | null; title: string; city: string; startsAt: Date; endsAt: Date | null; venueLat: number | null; venueLng: number | null; verifyKind?: string | null; verifyUrl?: string | null },
  ctx: { now: Date; partnerHosts: readonly string[]; candidates: readonly DuplicateCandidate[]; cityRadiusKm?: number | null },
): EventCheckLine[] {
  const city = eventCity(e.city);
  const lines: EventCheckLine[] = [];
  const over = (e.endsAt ?? e.startsAt).getTime() < ctx.now.getTime();
  const ordered = !e.endsAt || e.endsAt.getTime() >= e.startsAt.getTime();
  lines.push(over ? { key: "date", state: "missing", message: "Date. The start is in the past." }
    : !ordered ? { key: "date", state: "missing", message: "Date. The end is before the start." }
    : { key: "date", state: "met", message: "Date. Starts in the future and ends after it starts." });

  if (e.venueLat == null || e.venueLng == null || !city) lines.push({ key: "place", state: "missing", message: "Place. No pin." });
  else {
    const km = haversineKm(e.venueLat, e.venueLng, city.lat, city.lng);
    const limit = ctx.cityRadiusKm ?? EVENT_CITY_RADIUS_KM_DEFAULT;
    lines.push(km > limit
      ? { key: "place", state: "missing", message: `Place. The pin is ${distanceLabel(Math.round((km - limit) * 1000))} outside ${city.name}.` }
      : { key: "place", state: "met", message: `Place. The pin is on the map and inside ${city.name}.` });
  }

  const cover = eventCoverState(e);
  lines.push(cover === "no_credit" ? { key: "cover", state: "check", message: "Cover. A credit is missing, so the event goes live without its photo." }
    : cover === "host_not_shown" ? { key: "cover", state: "check", message: "Cover. We cannot show photos from this site, so the event goes live without its photo." }
    : cover === "none" ? { key: "cover", state: "met", message: "Cover. No photo was added." }
    : { key: "cover", state: "met", message: "Cover. Photographer, license and source are filled." });

  if (e.verifyKind === "link" && e.verifyUrl) {
    lines.push(ticketUrlRefusal(e.verifyUrl, ctx.partnerHosts)
      ? { key: "link", state: "missing", message: "Link. This is a partner or ticket reseller site." }
      : { key: "link", state: "met", message: "Link. Not a partner or ticket reseller site." });
  } else lines.push({ key: "link", state: "met", message: "Link. None sent; the expert left a note." });

  const dup = city ? findPossibleDuplicate(e, ctx.candidates, city.timeZone) : null;
  lines.push(dup
    ? { key: "duplicate", state: "check", message: `Possible duplicate: ${dup.candidate.title}, ${shortDate(dup.candidate.startsAt, city!.timeZone)}${dup.distanceM != null ? `, ${distanceLabel(dup.distanceM)} away` : ""}.` }
    : { key: "duplicate", state: "met", message: "Duplicate. No similar event that day." });
  return lines;
}
export function eventChecksBlock(lines: readonly EventCheckLine[]): boolean {
  return lines.some((l) => l.state === "missing");
}

// ── status ─────────────────────────────────────────────────────────────────────────────────────────────────────────
type StatusFields = { status: string; editReviewStatus?: string | null; startsAt: Date | string; endsAt?: Date | string | null };
export function eventHasEnded(e: Pick<StatusFields, "startsAt" | "endsAt">, now: Date): boolean {
  return new Date(e.endsAt ?? e.startsAt).getTime() < now.getTime();
}
/** The pill an expert sees. "Ended" is derived from the end time and is never stored. */
export function eventDisplayStatus(e: StatusFields, now: Date): "withdrawn" | "ended" | "sent_back" | "in_review" | "live" {
  if (e.status === "withdrawn") return "withdrawn";
  if (eventHasEnded(e, now)) return "ended";
  if (e.status === "live") return "live";
  return e.status === "sent_back" ? "sent_back" : "in_review";
}
/** An edit or a withdrawal is open until the event ends or is withdrawn. */
export function eventIsOpen(e: StatusFields, now: Date): boolean {
  return e.status !== "withdrawn" && !eventHasEnded(e, now);
}
/** In our queue: a first review, or an edit to a live event. */
export function eventAwaitsReview(e: Pick<StatusFields, "status" | "editReviewStatus">): boolean {
  return e.status === "in_review" || (e.status === "live" && e.editReviewStatus === "pending");
}

/**
 * Where a saved edit leaves the row. An event not yet live goes (back) into review. A live event stays live, the
 * edit waits (`pending`), and the feed row is not touched until a reviewer approves the edit.
 */
export function statusAfterEdit(status: string): { status: EventSubmissionStatus; editReviewStatus: "pending" | null } {
  return status === "live" ? { status: "live", editReviewStatus: "pending" } : { status: "in_review", editReviewStatus: null };
}

/** The one shape an expert reads. It is built key by key, so a column added later is not sent by default. */
export function expertSubmissionView(row: Record<string, any>, now: Date) {
  const sentBack = row.status === "sent_back" || row.editReviewStatus === "sent_back";
  return {
    id: row.id, status: row.status, editReviewStatus: row.editReviewStatus ?? null, displayStatus: eventDisplayStatus(row as StatusFields, now),
    title: row.title, city: row.city, neighbourhoodId: row.neighbourhoodId ?? null, venue: row.venue, venueAddress: row.venueAddress ?? null,
    venueLat: row.venueLat ?? null, venueLng: row.venueLng ?? null,
    startsAt: row.startsAt, endsAt: row.endsAt ?? null, startTimeKnown: row.startTimeKnown === true,
    priceKind: row.priceKind ?? null, priceCents: row.priceCents ?? null, priceCurrency: row.priceCurrency ?? null, priceLine: eventPriceLine(row),
    description: row.description ?? null,
    imagePath: row.imagePath ?? null, imageAuthor: row.imageAuthor ?? null, imageLicense: row.imageLicense ?? null, imageSource: row.imageSource ?? null,
    verifyKind: row.verifyKind ?? null, verifyUrl: row.verifyUrl ?? null, verifyNote: row.verifyNote ?? null,
    // Our message is shown only while something is sent back; an old message does not linger after a resend.
    teamMessage: sentBack ? (row.teamMessage ?? null) : null,
    editWaiting: row.status === "live" && row.editReviewStatus === "pending",
    canEdit: eventIsOpen(row as StatusFields, now), canWithdraw: eventIsOpen(row as StatusFields, now),
    submittedAt: row.submittedAt ?? null, reviewedAt: row.reviewedAt ?? null,
  };
}

/**
 * The feed row a checked event becomes. Q6: tagged public like every other city event. The cover is copied only when
 * it may be shown; otherwise the event goes live without it. The reviewer's notes, our message and the expert's
 * verification note are not on this row at all.
 */
export function toCityEventValues(sub: Record<string, any>, timeZone: string) {
  const cover = eventCoverState(sub) === "ok";
  const startsAt = new Date(sub.startsAt);
  const endsAt = sub.endsAt ? new Date(sub.endsAt) : null;
  return {
    source: EXPERT_EVENT_SOURCE,
    sourceId: sub.id as string,
    title: sub.title as string,
    city: sub.city as string,
    venue: sub.venue as string,
    venueAddress: (sub.venueAddress ?? null) as string | null,
    venueLat: (sub.venueLat ?? null) as number | null,
    venueLng: (sub.venueLng ?? null) as number | null,
    neighbourhoodId: (sub.neighbourhoodId ?? null) as string | null,
    startsAt,
    endsAt,
    nights: deriveNights(startsAt, endsAt, timeZone),
    startTimeKnown: sub.startTimeKnown === true,
    blurb: (sub.description ?? null) as string | null,
    // The organizer's page, which a reviewer has now checked. A note leaves no link.
    officialUrl: sub.verifyKind === "link" ? ((sub.verifyUrl ?? null) as string | null) : null,
    imagePath: cover ? (sub.imagePath as string) : null,
    imageAuthor: cover ? (sub.imageAuthor as string) : null,
    imageLicense: cover ? (sub.imageLicense as string) : null,
    imageSource: cover ? (sub.imageSource as string) : null,
    priceKind: (sub.priceKind ?? null) as string | null,
    priceCents: sub.priceKind === "paid" ? ((sub.priceCents ?? null) as number | null) : null,
    priceCurrency: sub.priceKind === "paid" ? ((sub.priceCurrency ?? null) as string | null) : null,
    sourceClass: "public",
    reuseClass: "link_only",
  };
}

/** The public credit: a display name and a storefront handle. Never a user id. */
export interface SharedByCredit { name: string; handle: string | null }
/** E125 */
export function sharedByLine(credit: SharedByCredit): string {
  return `Shared by ${credit.name}, local expert`;
}

// ── admin bodies ───────────────────────────────────────────────────────────────────────────────────────────────────
export const eventReviewNotesBodySchema = z.object({ reviewNotes: z.string().max(4000) }).strict();
/** Approve needs the reviewer's own tick (E116). */
export const eventApproveBodySchema = z.object({ confirmed: z.literal(true), reviewNotes: z.string().max(4000).optional() }).strict();
/** Send back needs a message to the expert (E115). */
export const eventSendBackBodySchema = z.object({ message: z.string().trim().min(1).max(2000), reviewNotes: z.string().max(4000).optional() }).strict();
