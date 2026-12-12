/**
 * Weekend digest (#7, board-weekend-digest, approved Dec 11 2026): the pure rules.
 *
 * One opt-in email a week, Thursday evening in the city's own time, listing events on that weekend in one city, with
 * the traveler's own plan when they have a live one there. This module is the ONE statement of: the preference shape,
 * the send window and week key, which events go in and in what order, the badges, the plan block, the variant, and
 * every string the email and its pages say. The server composer, the job, the routes and (part 2) the settings card
 * all read it; nothing here touches the database, the clock or the network. Callers pass `now`.
 *
 * Off for everyone until they turn it on: an absent preference key is "never asked", never "on".
 */
import { z } from "zod";
import { calendarDaysBetween } from "./city-events";
import { MARKET_TIMEZONES } from "./market-today";
import { OPERATING_MARKETS } from "./operating-markets";
import { addCalendarDays, calendarDayOf, isUsableTimeZone, zonedMinuteOfDay, zonedWallClockToInstant } from "./plan-timing";

export const WEEKEND_DIGEST_EMAIL_TYPE = "weekend_digest";
/** The key under `users.preferences`. */
export const WEEKEND_DIGEST_PREFERENCE_KEY = "weekendDigest";

/** Thursday, 6 PM in the city's time, with a catch-up window to 9 PM. After that the week is not sent late. */
export const DIGEST_SEND_WEEKDAY = 4;
export const DIGEST_SEND_HOUR = 18;
export const DIGEST_WINDOW_HOURS = 3;
/** Saturday noon in the city's time: a held or retried digest is not delivered after it. */
export const DIGEST_EXPIRY_TIME = "12:00";
export const DIGEST_MAX_EVENTS = 5;
export const DIGEST_MIN_EVENTS = 1;

export const DIGEST_VARIANTS = ["free", "plus"] as const;
export type DigestVariant = (typeof DIGEST_VARIANTS)[number];
export const DIGEST_SEND_STATUSES = ["claimed", "queued", "skipped"] as const;
export type DigestSendStatus = (typeof DIGEST_SEND_STATUSES)[number];
export const DIGEST_SKIP_REASONS = ["no_events", "footer_missing", "suppressed", "unverified_email", "no_address"] as const;
export type DigestSkipReason = (typeof DIGEST_SKIP_REASONS)[number];
export const DIGEST_OPT_IN_SOURCES = ["settings", "feed_prompt"] as const;
export type DigestOptInSource = (typeof DIGEST_OPT_IN_SOURCES)[number];

/** The cities a digest can be about: the ones we run and hold a time zone for. */
export function digestMarket(marketKey: string | null | undefined): { marketKey: string; cityName: string; timeZone: string } | null {
  const key = (marketKey ?? "").trim().toLowerCase();
  const m = OPERATING_MARKETS.find((x) => x.marketKey === key);
  const timeZone = m ? MARKET_TIMEZONES[m.marketKey] : undefined;
  if (!m || !isUsableTimeZone(timeZone)) return null;
  return { marketKey: m.marketKey, cityName: m.cityName, timeZone };
}

// ---- Preference ----

export interface WeekendDigestPreference {
  enabled: boolean;
  marketKey: string;
  /** When the person turned it on, and where. Kept when they later turn it off. */
  optedInAt: string | null;
  source: DigestOptInSource | null;
}

/** The body of PATCH /api/me/weekend-digest. Strict: an unknown key is refused. */
export const weekendDigestBodySchema = z
  .object({
    enabled: z.boolean(),
    marketKey: z.string().trim().min(1).max(64).optional(),
    source: z.enum(DIGEST_OPT_IN_SOURCES).optional(),
  })
  .strict();
export type WeekendDigestBody = z.infer<typeof weekendDigestBodySchema>;

/**
 * The saved preference out of a `users.preferences` value, or null when the key is absent or unreadable.
 * Null is "never asked". It is never read as on.
 */
export function readWeekendDigestPreference(preferences: unknown): WeekendDigestPreference | null {
  const raw = (preferences as Record<string, unknown> | null | undefined)?.[WEEKEND_DIGEST_PREFERENCE_KEY] as
    | Record<string, unknown>
    | null
    | undefined;
  if (!raw || typeof raw !== "object") return null;
  const market = digestMarket(typeof raw.marketKey === "string" ? raw.marketKey : null);
  if (!market) return null;
  const source = (DIGEST_OPT_IN_SOURCES as readonly string[]).includes(String(raw.source)) ? (raw.source as DigestOptInSource) : null;
  return {
    enabled: raw.enabled === true,
    marketKey: market.marketKey,
    optedInAt: typeof raw.optedInAt === "string" ? raw.optedInAt : null,
    source,
  };
}

/** True only for a saved, explicit yes for a city we run. */
export function weekendDigestIsOn(preferences: unknown): boolean {
  return readWeekendDigestPreference(preferences)?.enabled === true;
}

export type DigestPreferenceRefusal = "unverified_email" | "unknown_city" | "city_required";

/**
 * The next saved preference for a PATCH body, or the reason it is refused. Turning the digest ON needs a verified
 * email address and a city we run (the body's, else the saved one). Turning it off needs nothing and keeps the city
 * and the opt-in record. Pure: the caller passes `now`.
 */
export function nextWeekendDigestPreference(input: {
  current: unknown;
  body: WeekendDigestBody;
  emailVerified: boolean;
  now: Date;
}): { ok: true; preference: WeekendDigestPreference } | { ok: false; reason: DigestPreferenceRefusal } {
  const saved = readWeekendDigestPreference(input.current);
  if (input.body.marketKey !== undefined && !digestMarket(input.body.marketKey)) return { ok: false, reason: "unknown_city" };
  const market = digestMarket(input.body.marketKey ?? saved?.marketKey ?? null);
  if (!input.body.enabled) {
    if (!market) return { ok: false, reason: "city_required" };
    return { ok: true, preference: { enabled: false, marketKey: market.marketKey, optedInAt: saved?.optedInAt ?? null, source: saved?.source ?? null } };
  }
  if (!market) return { ok: false, reason: "city_required" };
  if (!input.emailVerified) return { ok: false, reason: "unverified_email" };
  const alreadyOn = saved?.enabled === true;
  return {
    ok: true,
    preference: {
      enabled: true,
      marketKey: market.marketKey,
      optedInAt: alreadyOn && saved?.optedInAt ? saved.optedInAt : input.now.toISOString(),
      source: alreadyOn && saved?.source ? saved.source : input.body.source ?? "settings",
    },
  };
}

// ---- The send window and the week ----

export interface DigestWindow {
  /** The Thursday the digest goes out, as a local date in the city. */
  sendDate: string;
  /** The Friday of the weekend: the ledger's week key. */
  weekKey: string;
  weekendStart: string;
  weekendEnd: string;
  /** Saturday noon in the city, as an instant. */
  expiresAt: Date;
}

function localWeekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The weekend a Thursday send date is about: Friday to Sunday, keyed on the Friday. */
export function digestWeekFor(sendDate: string, timeZone: string): DigestWindow {
  const friday = addCalendarDays(sendDate, 1)!;
  const saturday = addCalendarDays(sendDate, 2)!;
  const sunday = addCalendarDays(sendDate, 3)!;
  const expiresAt = zonedWallClockToInstant(saturday, DIGEST_EXPIRY_TIME, timeZone)!;
  return { sendDate, weekKey: friday, weekendStart: friday, weekendEnd: sunday, expiresAt };
}

/**
 * The window when `now` is inside the city's send window (Thursday 6 PM up to 9 PM local), else null.
 * A missed hour catches up inside the window; after it closes the week is not sent.
 */
export function digestWindowAt(now: Date, timeZone: string): DigestWindow | null {
  if (!isUsableTimeZone(timeZone)) return null;
  const today = calendarDayOf(now, timeZone);
  if (localWeekday(today) !== DIGEST_SEND_WEEKDAY) return null;
  const minute = zonedMinuteOfDay(now, timeZone);
  if (minute < DIGEST_SEND_HOUR * 60 || minute >= (DIGEST_SEND_HOUR + DIGEST_WINDOW_HOURS) * 60) return null;
  return digestWeekFor(today, timeZone);
}

/** The next Thursday a digest can go out, as a local date: today when it is Thursday and the window has not closed. */
export function nextDigestSendDate(now: Date, timeZone: string): string | null {
  if (!isUsableTimeZone(timeZone)) return null;
  const today = calendarDayOf(now, timeZone);
  let ahead = (DIGEST_SEND_WEEKDAY - localWeekday(today) + 7) % 7;
  if (ahead === 0 && zonedMinuteOfDay(now, timeZone) >= (DIGEST_SEND_HOUR + DIGEST_WINDOW_HOURS) * 60) ahead = 7;
  return addCalendarDays(today, ahead);
}

// ---- Events ----

/** What the digest needs of an event. A subset of the public event card, so the reader passes cards straight in. */
export interface DigestEventInput {
  sourceId?: string | null;
  title: string;
  venue?: string | null;
  neighbourhood?: string | null;
  firstDate: string;
  lastDate: string;
  startTime?: string | null;
  startsAt?: string | null;
  imagePath?: string | null;
  imageAuthor?: string | null;
  imageLicense?: string | null;
  priceLine?: string | null;
  isFree?: boolean | null;
  outsideCity?: boolean | null;
  sharedBy?: { name: string; handle?: string | null } | null;
}

export interface DigestEventBadges { tonight: boolean; thisWeekend: boolean; free: boolean; expert: boolean }

const lastDay = (e: { firstDate: string; lastDate: string }) => (e.lastDate && e.lastDate >= e.firstDate ? e.lastDate : e.firstDate);

/** On the send evening: one of its days is the send date, and a one-day event with a known start has not started before 6 PM. */
export function digestEventIsTonight(e: DigestEventInput, w: DigestWindow): boolean {
  if (!(e.firstDate <= w.sendDate && w.sendDate <= lastDay(e))) return false;
  if (lastDay(e) !== e.firstDate || !e.startTime) return true;
  const [h, m] = e.startTime.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m >= DIGEST_SEND_HOUR * 60 : true;
}

export function digestEventBadges(e: DigestEventInput, w: DigestWindow): DigestEventBadges {
  return {
    tonight: digestEventIsTonight(e, w),
    thisWeekend: e.firstDate <= w.weekendEnd && lastDay(e) >= w.weekendStart,
    // Free only when stored as free. A missing price is never read as free.
    free: e.isFree === true,
    expert: !!e.sharedBy && typeof e.sharedBy.name === "string" && e.sharedBy.name.trim().length > 0,
  };
}

/**
 * The digest's events, in order (ruling Q4, Dec 11 2026): verified local expert events first, then tonight first,
 * then by start. Only events in the city itself, with a public page, that are on the send evening or between Friday
 * and Sunday. At most five.
 */
export function selectDigestEvents<T extends DigestEventInput>(events: readonly T[], w: DigestWindow): T[] {
  const seen = new Set<string>();
  const eligible = events.filter((e) => {
    const id = (e.sourceId ?? "").trim();
    if (!id || seen.has(id) || e.outsideCity === true) return false;
    const b = digestEventBadges(e, w);
    if (!b.tonight && !b.thisWeekend) return false;
    seen.add(id);
    return true;
  });
  const startKey = (e: T) => `${e.firstDate < w.sendDate ? w.sendDate : e.firstDate}T${e.startTime ?? "99:99"}|${e.startsAt ?? ""}|${e.title}`;
  const rank = (e: T) => {
    const b = digestEventBadges(e, w);
    return `${b.expert ? 0 : 1}${b.tonight ? 0 : 1}${startKey(e)}`;
  };
  return eligible
    .map((e) => ({ e, k: rank(e) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, DIGEST_MAX_EVENTS)
    .map((x) => x.e);
}

/** Zero-event skip: fewer than one event means no email. */
export function digestHasEnoughEvents(count: number): boolean {
  return count >= DIGEST_MIN_EVENTS;
}

// ---- The plan block ----

export interface DigestPlanInput {
  id: string;
  title: string | null;
  destination: string | null;
  marketSlug: string | null;
  startDate: string | Date | null;
  endDate: string | Date | null;
  datesConfirmedAt: string | Date | null;
  timezone: string | null;
  /** Plan items that can be booked and are not booked yet. */
  toBook: number;
}

export interface DigestPlanBlock {
  tripId: string;
  title: string;
  /** Whole days to the first day; null once the trip has started. */
  daysToGo: number | null;
  onNow: boolean;
  /** Absent when nothing is left to book: the stat is left out, never shown as 0. */
  toBook?: number;
}

const dayOf = (v: string | Date | null): string | null => {
  if (!v) return null;
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/**
 * The account's own plan for the digest city, or null. A plan counts only when it is in this city, its dates were
 * chosen (never a placeholder window) and its last day has not passed. With several, the one that starts first.
 */
export function digestPlanBlock(plans: readonly DigestPlanInput[], marketKey: string, now: Date, cityTimeZone: string): DigestPlanBlock | null {
  const live = plans
    .map((p) => {
      const start = dayOf(p.startDate);
      const end = dayOf(p.endDate) ?? start;
      const today = calendarDayOf(now, isUsableTimeZone(p.timezone) ? p.timezone : cityTimeZone);
      return { p, start, end, today };
    })
    .filter((x) => x.p.marketSlug === marketKey && x.p.datesConfirmedAt != null && x.start != null && x.end != null && x.end >= x.today)
    .sort((a, b) => (a.start! < b.start! ? -1 : a.start! > b.start! ? 1 : a.p.id < b.p.id ? -1 : 1));
  const first = live[0];
  if (!first) return null;
  const days = calendarDaysBetween(first.today, first.start!);
  const title = (first.p.title ?? "").trim() || (first.p.destination ?? "").trim();
  if (!title) return null;
  return {
    tripId: first.p.id,
    title,
    daysToGo: days > 0 ? days : null,
    onNow: days <= 0,
    ...(first.p.toBook > 0 ? { toBook: first.p.toBook } : {}),
  };
}

// ---- Variant ----

/**
 * Which digest an account gets. #7 ships the free digest only: this always answers "free". The Plus build changes
 * this one function to read the membership record; the ledger and the composer already carry the variant.
 */
export function digestVariantFor(_account: { userId: string }): DigestVariant {
  return "free";
}

// ---- Words ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Fri, Dec 11" from a local date. */
export function digestShortDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`;
}

/** "5:30 PM" from "17:30"; null when the time is not known. Never midnight for a missing time. */
export function digestClock(time: string | null | undefined): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec((time ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const DOT = " \u00B7 ";
const eventsWord = (n: number) => `${n} ${n === 1 ? "event" : "events"}`;

/** The strings of the weekend digest (D1 to D51 on the board). */
export const WEEKEND_DIGEST_COPY = {
  subject: (city: string, n: number) => `This weekend in ${city}: ${eventsWord(n)}`,
  preview: (titles: readonly string[]) =>
    titles.length >= 2 ? `${titles[0]}, ${titles[1]} and more.` : titles.length === 1 ? `${titles[0]}.` : "",
  eyebrow: "Weekend digest",
  heading: (city: string) => `This weekend in ${city}`,
  range: (start: string, end: string, n: number) => `${digestShortDate(start)} to ${digestShortDate(end)}${DOT}${eventsWord(n)}`,
  seeEvent: "See event",
  tonight: "Tonight",
  thisWeekend: "This weekend",
  free: "Free",
  fromExpert: "From a local expert",
  expertCredit: (name: string) => `Verified event from local expert ${name}`,
  seeEverything: (city: string) => `See everything on in ${city}`,
  planEyebrow: "Your upcoming plan",
  daysToGo: (n: number) => (n === 1 ? "day to go" : "days to go"),
  stillToBook: "still to book",
  openPlan: "Open your plan",
  tripOnNow: "Your trip is on now",
  reason: (city: string) => `You get this email because you turned on the weekend digest for ${city}.`,
  unsubscribe: "Unsubscribe",
  preferences: "Email preferences",
  photoNote: "Event photos are credited on each photo.",
  // Settings card and feed prompt (part 2 renders these).
  cardTitle: "Weekend digest",
  cardBody: "One email a week with events on this weekend in your city, and your plan if you have one there.",
  cardSwitch: "Send me the weekend digest",
  cardSwitchHelp: "Off until you turn it on. You can stop it at any time.",
  cityLabel: "City",
  cityHelp: "Starts on the city of your active plan, or the city you last looked at.",
  whenLabel: "When",
  whenHelp: (city: string) => `Weekly before the weekend, Thursday evening in ${city} time.`,
  sentToLabel: "Sent to",
  skipNote: "We skip a week when nothing is on. Booking and security emails are not affected by this setting.",
  saved: (date: string) => `Saved. Your first digest goes out on ${date}.`,
  verifyFirst: "Verify your email address to turn this on.",
  promptTitle: (city: string) => `Get ${city} weekend events by email`,
  promptBody: "One email on Thursday evening. Stop any time.",
  promptYes: "Send me the digest",
  promptNo: "Not now",
  promptDone: "You are in. Change the city or stop the digest in settings.",
  // Unsubscribe page.
  stopTitle: "Stop the weekend digest?",
  stopBody: (city: string, maskedEmail: string) => `You will get no more weekend digest emails for ${city} at ${maskedEmail}.`,
  stopButton: "Unsubscribe",
  stopNote: "Booking and security emails will still reach you.",
  doneTitle: "You are unsubscribed",
  doneBody: "We will not send the weekend digest to this address again unless you turn it back on.",
  turnBackOn: "Turn it back on",
  goToCity: (city: string) => `Go to ${city}`,
  badLinkTitle: "This link does not work",
  badLinkBody: "Sign in and open settings to change your emails.",
  signIn: "Sign in",
  alreadyTitle: "You are already unsubscribed",
  alreadyBody: "Nothing more to do.",
} as const;

/** "l***@example.com": the first letter, then the domain. Never the whole address on a signed-out page. */
export function maskEmail(email: string | null | undefined): string {
  const value = (email ?? "").trim();
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return "";
  return `${value[0]}***${value.slice(at)}`;
}

/** The one line under an event title: day, time, place, price. Parts that are not known are left out. */
export function digestEventLine(e: DigestEventInput, w: DigestWindow): string {
  const day = e.firstDate < w.sendDate ? w.sendDate : e.firstDate;
  const where = (e.venue ?? "").trim() || (e.neighbourhood ?? "").trim();
  const price = e.isFree === true ? null : (e.priceLine ?? "").trim() || null;
  return [digestShortDate(day), digestClock(e.startTime), where || null, price].filter((x): x is string => !!x).join(DOT);
}

/** The outbox dedupe key: the second layer under the ledger's unique index. */
export function digestDedupeKey(userId: string, weekKey: string): string {
  return `weekend-digest:${userId}:${weekKey}`;
}
