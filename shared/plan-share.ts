/**
 * Shareable plan link: the PURE half (ledger `2026-12-08-plan-share-rsvp`, migration 475).
 *
 * No DB, no env, no network. This module owns the status vocabulary, the read-time expiry rule, the
 * owner-of-the-link test (Decision D11), the token/key helpers, the public-payload allowlist types and
 * the list of field names a public payload must never carry.
 *
 * The FOUR tables live in `shared/schema.ts`; the migration is byte-for-byte the SQL Leon approved in
 * section 4 of `deepseek-rebuild-pack/plan-share/DESIGN-PLAN-SHARE.md`.
 */
import crypto from "node:crypto";
import { planDatesAreConfirmed } from "./plan-dates";
import { LOCAL_FIELD_NAMES } from "./share-projection";

/** The three answers a friend can give, to the whole plan or to one event. App-enforced (no DB CHECK). */
export const PLAN_SHARE_STATUSES = ["going", "maybe", "declined"] as const;
export type PlanShareStatus = (typeof PLAN_SHARE_STATUSES)[number];

/** Decision D15: per-plan reply cap and per-voter heart cap, both app-enforced. */
export const PLAN_SHARE_RSVP_CAP = 500;
export const PLAN_SHARE_HEART_CAP = 60;

/** A link on a plan with unconfirmed dates dies this many days after it was minted (matches the old rail). */
export const PLAN_SHARE_LINK_TTL_DAYS = 90;

/** 32 random bytes, base64url: 43 characters, the one shape the URL secret and the friend keys share. */
export const PLAN_SHARE_TOKEN_BYTES = 32;
export const PLAN_SHARE_TOKEN_LENGTH = 43;

/** Mint the URL secret. 32 random bytes, base64url (43 chars). Stored plain: the owner may copy it again (D4). */
export function mintPlanShareToken(): string {
  return crypto.randomBytes(PLAN_SHARE_TOKEN_BYTES).toString("base64url");
}

/**
 * Mint a friend-held secret (the manage key, or a heart voter key). The raw value is shown once; only
 * its SHA-256 is stored. Same 32 random bytes and encoding as the link token.
 */
export function mintPlanShareManageKey(): string {
  return crypto.randomBytes(PLAN_SHARE_TOKEN_BYTES).toString("base64url");
}

/** The only hash a friend-held secret is allowed to have on a table. */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/** Is this the exact shape `mintPlanShareToken` / `mintPlanShareManageKey` produces? */
export function planShareTokenLooksValid(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The UTC instant matching a wall-clock midnight in an IANA zone. Uses `Intl` only (no dependency, no
 * env). An unknown/invalid zone falls back to UTC, the same fallback every other plan-time reader uses.
 */
function zonedMidnightUtc(year: number, monthIndex: number, day: number, timeZone: string): Date {
  const wall = Date.UTC(year, monthIndex, day, 0, 0, 0, 0);
  // An unusable zone is not an error here: fall back to UTC, the same fallback the plan-time readers use.
  let zone = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    zone = "UTC";
  }
  const offsetAt = (instant: number): number => {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts = dtf.formatToParts(new Date(instant));
    const get = (type: string): number => {
      const found = parts.find((p) => p.type === type);
      return found ? Number(found.value) : 0;
    };
    // `24` is how some engines render midnight; it is the same instant as 00 of the next day.
    const hour = get("hour") % 24;
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
    return asUtc - instant;
  };
  let instant = wall;
  // Two passes settle a DST transition at the boundary.
  for (let i = 0; i < 2; i += 1) instant = wall - offsetAt(instant);
  return new Date(instant);
}

export interface PlanShareExpiryInput {
  /** `trips.created_at`: the fallback clock when the plan's dates are not confirmed. */
  createdAt: Date | string | null | undefined;
  /** `trips.end_date` (a calendar DATE, `YYYY-MM-DD`): the last day the plan is on. */
  endDate: string | null | undefined;
  /** `trips.dates_confirmed_at`: NULL means the window is a placeholder nobody chose. */
  datesConfirmedAt: Date | string | boolean | null | undefined;
  /** `trips.timezone`; absent or invalid falls back to UTC. */
  timezone?: string | null;
}

/**
 * Design section 3.3, computed at READ time (never stored):
 *   - dates confirmed: the link dies at 00:00 of the day AFTER `endDate` in the plan's own zone, so
 *     extending the trip extends the link with no job to run;
 *   - dates not confirmed: the link dies 90 days after `createdAt` (the old rail's window).
 * Returns `null` when the input cannot name an instant: callers treat that as "not shareable" rather
 * than inventing one.
 */
export function planShareExpiresAt(input: PlanShareExpiryInput): Date | null {
  if (!input) return null;
  if (planDatesAreConfirmed(input.datesConfirmedAt)) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input.endDate ?? "").trim());
    if (!match) return null;
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    const day = Number(match[3]);
    const probe = new Date(Date.UTC(year, monthIndex, day));
    if (Number.isNaN(probe.getTime()) || probe.getUTCMonth() !== monthIndex || probe.getUTCDate() !== day) {
      return null;
    }
    return zonedMidnightUtc(year, monthIndex, day + 1, String(input.timezone ?? "").trim() || "UTC");
  }
  const created = input.createdAt == null ? null : new Date(input.createdAt as any);
  if (!created || Number.isNaN(created.getTime())) return null;
  return new Date(created.getTime() + PLAN_SHARE_LINK_TTL_DAYS * MS_PER_DAY);
}

/**
 * Decision D11: the OWNER of the plan, and only a plan with an owner, can mint a link.
 * A ready-made authoring trip (`userId` NULL) and an unclaimed guest plan (`userId` NULL) are not
 * shareable; a guest plan becomes shareable after the traveler claims it, because claiming sets `userId`.
 * A hidden-visibility occasion is refused too, the same way its guest surfaces are.
 */
export function isSharablePlan(plan: { userId?: string | null; hiddenOccasion?: boolean | null } | null | undefined): boolean {
  if (!plan) return false;
  if (typeof plan.userId !== "string" || plan.userId.trim() === "") return false;
  if (plan.hiddenOccasion === true) return false;
  return true;
}

/**
 * The sentence a day carries for the stops it does not show. The count is above zero when this is
 * called. ONE stop is singular, everything else is plural, so the page can never render "1 stops".
 */
export function planSharePrivateStopsLine(n: number): string {
  const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return count === 1 ? "1 stop is private and not shown." : `${count} stops are private and not shown.`;
}

/**
 * Field names the public payload must never carry (design section 6). The leak test collects every
 * key that carries a value (`collectKeysWithValues`) and asserts none of these is present. This is a
 * KEY list: values are checked separately against the plan/owner/token they came from.
 */
export const FORBIDDEN_PUBLIC_KEYS = [
  // money and quotes
  "estimatedCost",
  "actualCost",
  "costPerPerson",
  "totalCost",
  "perPerson",
  "budget",
  "price",
  "ticketPrice",
  "quote",
  "quoteAmount",
  "fee",
  "feeAmount",
  // booking identity
  "bookingReference",
  "confirmationNumber",
  "bookingStatus",
  "trackingNumber",
  // the plan's handles and the owner's identity
  "tripId",
  "trips",
  "userId",
  "ownerId",
  "email",
  "ownerEmail",
  "lastName",
  "ownerLastName",
  "phone",
  "phoneNumber",
  // expert/local-only text (the LOCAL_FIELD_NAMES spread below also carries expertNotes and expertTravelerNote)
  "advisorNotes",
  // places and coordinates
  "locationAddress",
  "venueAddress",
  "venue_address",
  "latitude",
  "longitude",
  "lat",
  "lng",
  // other people and private plan surfaces
  "participantIds",
  "rsvps",
  "rsvpName",
  "guestName",
  "dietaryNotes",
  "manageToken",
  "manageKey",
  "manageTokenSha256",
  "voterSha256",
  "voterKey",
  "checklist",
  "preferences",
  "specialRequests",
  // the share secret and content-class internals
  "token",
  "shareToken",
  "sourceClass",
  "source_class",
  ...LOCAL_FIELD_NAMES,
] as const;

/** The value shapes the public payload is built from. Owner first name only; venue name but no street address. */
export const PUBLIC_PLAN_GROUPS = ["trips", "group_travel", "hosted_events", "celebrations", "moments"] as const;
export type PublicPlanGroup = (typeof PUBLIC_PLAN_GROUPS)[number];

export interface PublicPlanShareItem {
  id: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  /** The item's own kind (an itinerary item `type`, or `event` for a linked event row). */
  kind: string | null;
  /** A neighbourhood/area label only when the existing placement helper places the stop; never guessed. */
  area?: string;
  /** The plan event an item belongs to, when it is linked. */
  eventId?: string;
  /** True when a server-resolved ticket click-out exists. The URL itself never reaches the payload. */
  ticket?: boolean;
  /** Hearts on group-trip plans only (Batch 3); a count, never a voter. */
  heartCount?: number;
  hearted?: boolean;
}

export interface PublicPlanShareDay {
  dayNumber: number;
  /** "Day 2" is always shown; a calendar date only when the plan's dates are confirmed. */
  label: string;
  date?: string;
  items: PublicPlanShareItem[];
  /** Stops that are not public and are COUNTED, never named (FD-4). Present only when above zero. */
  localCount?: number;
}

export interface PublicPlanShareEvent {
  id: string;
  title: string;
  date: string | null;
  startTime: string | null;
  /** The venue's NAME only. The street address is withheld (D12). */
  venueName: string | null;
}

export interface PublicPlanSharePayload {
  plan: {
    title: string;
    destinationCity: string | null;
    startDate?: string;
    endDate?: string;
    datesConfirmed: boolean;
    group: PublicPlanGroup;
  };
  /** `users.first_name` only; never the last name, email or id. */
  ownerFirstName: string | null;
  events: PublicPlanShareEvent[];
  days: PublicPlanShareDay[];
  rsvpSummary: { going: number; maybe: number; declined: number };
  rsvpOpen: boolean;
  heartsEnabled: boolean;
  /** The admin's `guest_data_retention_days`, only when set. */
  retentionDays?: number;
  /**
   * Idea 17: first names of the friends who answered Going, in reply order. PRESENT ONLY when the owner
   * turned it on. Never a last name, an email, or anyone who answered maybe or declined.
   */
  going?: string[];
  /** The viewer's own hearted item ids when a voter key was sent (Batch 3). */
  viewerHeartedItemIds?: string[];
}

/** Idea 17: the owner's switch lives on `trips.preferences` under this server-owned key. Absent means off. */
export const PLAN_SHARE_SHOW_GOING_KEY = "shareShowsGoing" as const;

/** Off unless the stored value is exactly `true`. */
export function planShareShowsGoing(preferences: unknown): boolean {
  return !!preferences && typeof preferences === "object" && (preferences as Record<string, unknown>)[PLAN_SHARE_SHOW_GOING_KEY] === true;
}

/** The most names the public page lists. */
export const PLAN_SHARE_GOING_NAMES_CAP = 60;

/**
 * The first name out of what a friend typed: the first word, and nothing when that word looks like an
 * email address. The rest of the name never leaves the server.
 */
export function planShareFirstName(name: unknown): string | null {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || first.includes("@")) return null;
  return first.slice(0, 40);
}

/** First names of the Going replies only, in the order given, capped. */
export function planShareGoingNames(replies: ReadonlyArray<{ name: unknown; status: unknown }>): string[] {
  const out: string[] = [];
  for (const reply of replies) {
    if (reply?.status !== "going") continue;
    const first = planShareFirstName(reply.name);
    if (first) out.push(first);
    if (out.length >= PLAN_SHARE_GOING_NAMES_CAP) break;
  }
  return out;
}
