/**
 * "Interested" on feed events and "Popular on your plans" (migration 488, board-interested-popular, rulings Q1 to Q10).
 *
 * PURE: no database, no network. The service reads rows and hands them here; every rule about what may be shown
 * lives in this one file.
 *
 * Rules that must not be weakened:
 *   - A total is shown only at the admin threshold or above. Below it the answer is null, never 0 and never rounded.
 *   - The viewer's own mark is always told to the viewer.
 *   - There is no friend list. "On your plans" means an ACCOUNT that shares a plan with the viewer. A name is a
 *     FIRST name, and only of a person who turned on "Show my interests to people on my plans". A person who did not
 *     is neither named nor counted, because a count of one on a two-person plan is a name.
 *   - A share-link guest has no account and can never appear.
 *   - No user id, last name or email leaves this module.
 */
import { z } from "zod";

/** Our own city events, and a partner's events. Places are not marked in v1 (ruling Q6). */
export const INTEREST_CONTENT_TYPES = ["city_event", "event"] as const;
export type InterestContentType = (typeof INTEREST_CONTENT_TYPES)[number];

/** `platform_settings` key for the count threshold, and what is used when no usable row exists (ruling Q2). */
export const INTEREST_MIN_COUNT_SETTING = "interest_min_count";
export const INTEREST_MIN_COUNT_DEFAULT = 5;
/** The key under `users.preferences.settings` (ruling Q4). Absent or anything but `true` is off. */
export const SHOW_INTERESTS_PREFERENCE = "showInterestsToPlans";
/** "Popular on your plans" needs this many opted-in people from the viewer's plans. */
export const POPULAR_ON_PLANS_MIN = 2;
/** "Popular with your group" needs this many hearts on the plan's most-liked stop. */
export const POPULAR_WITH_GROUP_MIN = 2;
export const INTEREST_SUMMARY_MAX_ITEMS = 60;

const contentIdSchema = z.string().trim().min(1).max(255).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

/** POST /api/interests. The owner is the session; the body names the event and nothing else. */
export const markInterestBodySchema = z
  .object({
    contentType: z.enum(INTEREST_CONTENT_TYPES),
    contentId: contentIdSchema,
    city: z.string().trim().max(100).nullish(),
  })
  .strict();
export type MarkInterestBody = z.infer<typeof markInterestBodySchema>;

export interface InterestRef {
  contentType: InterestContentType;
  contentId: string;
}

export function interestKey(ref: InterestRef): string {
  return `${ref.contentType}:${ref.contentId}`;
}

/**
 * The `items` query of the batched read: "city_event:gion-lantern,event:12345". Unknown kinds and malformed ids are
 * dropped, repeats are folded, and anything past the cap is cut. Null = nothing usable was asked.
 */
export function parseInterestItems(raw: unknown): InterestRef[] | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const seen = new Set<string>();
  const out: InterestRef[] = [];
  for (const part of raw.split(",")) {
    const at = part.indexOf(":");
    if (at <= 0) continue;
    const contentType = part.slice(0, at).trim();
    const id = contentIdSchema.safeParse(part.slice(at + 1));
    if (!(INTEREST_CONTENT_TYPES as readonly string[]).includes(contentType) || !id.success) continue;
    const ref = { contentType: contentType as InterestContentType, contentId: id.data };
    const key = interestKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
    if (out.length >= INTEREST_SUMMARY_MAX_ITEMS) break;
  }
  return out.length > 0 ? out : null;
}

/** The admin's threshold from its stored text. Anything that is not a whole number of 1 or more is the default. */
export function resolveInterestThreshold(stored: string | null | undefined): number {
  const text = String(stored ?? "").trim();
  if (!/^\d{1,6}$/.test(text)) return INTEREST_MIN_COUNT_DEFAULT;
  const n = Number(text);
  return n >= 1 ? n : INTEREST_MIN_COUNT_DEFAULT;
}

/** The total a card may show: the real count at the threshold or above, otherwise null. */
export function shownInterestTotal(count: number, threshold: number): number | null {
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 1) return null;
  return n >= threshold ? n : null;
}

/** Is the opt-in on? Reads `users.preferences` as stored; only a literal `true` counts. */
export function showsInterestsToPlans(preferences: unknown): boolean {
  if (!preferences || typeof preferences !== "object") return false;
  const settings = (preferences as Record<string, unknown>).settings;
  if (!settings || typeof settings !== "object") return false;
  return (settings as Record<string, unknown>)[SHOW_INTERESTS_PREFERENCE] === true;
}

/** One account that marked an event, as the service read it. Never sent to a client. */
export interface InterestedPerson {
  userId: string;
  firstName: string | null;
  /** The whole `users.preferences` value, or the opt-in already resolved. */
  optedIn: boolean;
}

export interface OnYourPlans {
  /** Opted-in people from the viewer's plans who marked this event. */
  count: number;
  /** Their first names, in a stable order. A person with no first name on file is counted and not named. */
  firstNames: string[];
  /** True at 2 or more: the "Popular on your plans" tag. */
  popular: boolean;
}

function firstNameOnly(value: string | null | undefined): string | null {
  // A first-name field can hold a full name; only its first word is ever shown.
  const word = String(value ?? "").trim().split(/\s+/)[0] ?? "";
  if (!word || word.includes("@")) return null;
  return word.slice(0, 40);
}

/**
 * Who, among the people who marked an event, the viewer may be told about.
 * `coTravelerIds` are the accounts that share a plan with the viewer (the service works that out from
 * `trip_collaborators`, `trip_participants.user_id` and the plan's owner). Null = none qualify, so nothing is drawn.
 */
export function onYourPlans(
  viewerId: string | null,
  coTravelerIds: ReadonlySet<string>,
  people: readonly InterestedPerson[],
): OnYourPlans | null {
  if (!viewerId) return null;
  const seen = new Set<string>();
  const shown = people.filter((p) => {
    if (p.userId === viewerId || !coTravelerIds.has(p.userId) || p.optedIn !== true || seen.has(p.userId)) return false;
    seen.add(p.userId);
    return true;
  });
  if (shown.length === 0) return null;
  const firstNames = shown
    .map((p) => firstNameOnly(p.firstName))
    .filter((n): n is string => n !== null)
    .sort((a, b) => a.localeCompare(b));
  return { count: shown.length, firstNames, popular: shown.length >= POPULAR_ON_PLANS_MIN };
}

export interface InterestSummary {
  contentType: InterestContentType;
  contentId: string;
  /** Null below the threshold. */
  total: number | null;
  /** The viewer's own mark. Always false signed out. */
  mine: boolean;
  /** Null signed out, and null when no opted-in person on the viewer's plans marked it. */
  onYourPlans: OnYourPlans | null;
}

/** The one shape the batched read returns for one event. */
export function summarizeInterest(input: {
  ref: InterestRef;
  count: number;
  threshold: number;
  viewerId: string | null;
  mine: boolean;
  coTravelerIds: ReadonlySet<string>;
  people: readonly InterestedPerson[];
}): InterestSummary {
  return {
    contentType: input.ref.contentType,
    contentId: input.ref.contentId,
    total: shownInterestTotal(input.count, input.threshold),
    mine: input.viewerId ? input.mine === true : false,
    onYourPlans: onYourPlans(input.viewerId, input.coTravelerIds, input.people),
  };
}

/* ---- Approved wording (board-interested-popular) ---------------------------------------------------------- */

/** I2 */
export function interestedCountLabel(total: number | null): string | null {
  return total === null ? null : `${total} interested`;
}

/** I16, I27, I15. Null when nobody may be named. */
export function onYourPlansLine(info: OnYourPlans | null): string | null {
  if (!info || info.count < 1 || info.firstNames.length === 0) return null;
  const name = info.firstNames[0];
  const others = info.count - 1;
  if (others === 0) return `${name} from your plans is interested`;
  if (others === 1) return `${name} and 1 other on your plans are interested`;
  return `${name} and ${others} others on your plans are interested`;
}

export const INTEREST_COPY = {
  /** I1 */ interested: "Interested",
  /** I3 */ mine: "You're interested",
  /** I14 */ popularOnPlans: "Popular on your plans",
  /** I18 */ popularWithGroup: "Popular with your group",
} as const;

/* ---- Occasion board: "Popular with your group" ------------------------------------------------------------- */

/**
 * I19 / I20. The share link's hearts had no words of their own before this board, so these are the board's.
 * Null for no hearts: a stop nobody liked says nothing.
 */
export function guestsWouldLikeLabel(hearts: number): string | null {
  const n = Math.floor(Number(hearts));
  if (!Number.isFinite(n) || n < 1) return null;
  return n === 1 ? "1 guest would like this" : `${n} guests would like this`;
}

/**
 * Which stops carry "Popular with your group": the stop with the most anonymous hearts, when it has at least 2.
 * Stops tied for the most all carry it. Hearts have no name behind them, so nothing here can name a guest, and
 * RSVP answers are never an input.
 */
export function popularWithGroupItemIds(heartCounts: Readonly<Record<string, number>> | null | undefined): string[] {
  const entries = Object.entries(heartCounts ?? {}).filter(([, n]) => Number.isFinite(n) && n >= POPULAR_WITH_GROUP_MIN);
  if (entries.length === 0) return [];
  const most = Math.max(...entries.map(([, n]) => n));
  return entries.filter(([, n]) => n === most).map(([id]) => id).sort();
}
