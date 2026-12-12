/**
 * "Interested" on event cards: the client's pure half (board-interested-popular, rulings Q1 to Q10).
 *
 * What may be shown is decided by the server and `@shared/content-interests`; this file only turns one answer
 * into the lines a card draws, names the event a feed item stands for, and keeps the one-mark sign-in record.
 * No React, no network.
 */
import {
  INTEREST_COPY,
  interestKey,
  interestedCountLabel,
  onYourPlansLine,
  type InterestRef,
  type InterestSummary,
} from "@shared/content-interests";

export const INTEREST_UI_COPY = {
  /** I1 */ interested: INTEREST_COPY.interested,
  /** I3 */ mine: INTEREST_COPY.mine,
  /** I6 */ marked: "Marked as interested.",
  /** I7 */ addToCityPlan: (city: string) => `Add to your ${city} plan`,
  /** I8 */ privacy: "We count how many people are interested. We never show who, unless they chose to show people on their plans.",
  /** I9 */ signInTitle: "Sign in to mark this",
  /** I10 */ signInBody: "We will bring you back to this card and mark it for you.",
  /** I11 */ signIn: "Sign in",
  /** I12 */ notNow: "Not now",
  /** I13 */ undo: "Undo",
  /** I14 */ popularOnPlans: INTEREST_COPY.popularOnPlans,
  /** I18 */ popularWithGroup: INTEREST_COPY.popularWithGroup,
  /** I21 */ settingsTitle: "Who sees what you're interested in",
  /** I22 */ settingsSwitch: "Show my interests to people on my plans",
  /** I23 */ settingsHelp: "People who share a plan with you see your first name on events you mark. Off unless you turn it on.",
  /** I26, reworded for the one switch that remains after ruling Q5 (UNAPPROVED). */
  settingsFooter: "Turning it off takes effect right away.",
  /** I28 */ unmarked: "No longer marked.",
  /** I29 */ failed: "That didn't save. Try again.",
  /** I30 */ unmarkLabel: "Not interested anymore",
  /** UNAPPROVED: shown when the switch itself fails to save. */
  settingsFailed: "That didn't save. Try again.",
} as const;

/** Where the switch lives; the event details line links here (ruling Q8). */
export const INTEREST_SETTINGS_HREF = "/settings#interests";
export const INTEREST_SETTINGS_ANCHOR = "interests";

const ID_OK = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,254}$/;

function cleanId(value: unknown): string | null {
  const id = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return ID_OK.test(id) ? id : null;
}

/**
 * The event a feed tile stands for. Only an event has one: a place, a stay, a package or an expert answers null,
 * so no heart and no count is ever drawn on them (ruling Q6).
 */
export function interestRefForFeedItem(item: any, kind: string): InterestRef | null {
  if (kind !== "event") return null;
  const data = item?.data ?? item ?? {};
  const own = data.provider === "city_events" || data.planKind === "city_event";
  const id = own ? cleanId(data.sourceId) ?? cleanId(item?.id ?? data.id) : cleanId(data.eventId) ?? cleanId(item?.id ?? data.id);
  if (!id) return null;
  return { contentType: own ? "city_event" : "event", contentId: id };
}

/** The same answer for a search result row, read from the add payload the row already carries. */
export function interestRefForAddPayload(payload: { type?: unknown; sourceContentId?: unknown } | null | undefined): InterestRef | null {
  if (!payload || (payload.type !== "city_event" && payload.type !== "event")) return null;
  const id = cleanId(payload.sourceContentId);
  return id ? { contentType: payload.type, contentId: id } : null;
}

/** The event an open Details sheet stands for. */
export function interestRefForEvent(event: { sourceId?: unknown; id?: unknown; partner?: unknown } | null | undefined): InterestRef | null {
  if (!event) return null;
  if (event.partner === true) {
    const id = cleanId(event.id);
    return id ? { contentType: "event", contentId: id } : null;
  }
  const id = cleanId(event.sourceId);
  return id ? { contentType: "city_event", contentId: id } : null;
}

/** What is known before the server answers, and signed out with no marks: nothing to show. */
export function emptyInterestSummary(ref: InterestRef): InterestSummary {
  return { contentType: ref.contentType, contentId: ref.contentId, total: null, mine: false, onYourPlans: null };
}

export interface InterestLines {
  mine: boolean;
  /** "128 interested", or null below the threshold. */
  count: string | null;
  /** "Maya and 2 others on your plans are interested", or null. */
  names: string | null;
  /** The "Popular on your plans" tag. */
  popular: boolean;
}

/** One answer, as the lines a card draws. A missing answer draws nothing but the heart. */
export function interestLines(summary: InterestSummary | null | undefined): InterestLines {
  if (!summary) return { mine: false, count: null, names: null, popular: false };
  return {
    mine: summary.mine === true,
    count: interestedCountLabel(typeof summary.total === "number" ? summary.total : null),
    names: onYourPlansLine(summary.onYourPlans),
    popular: summary.onYourPlans?.popular === true,
  };
}

/** The answer the card shows the instant the heart is pressed. The total is the server's and is not guessed. */
export function withMine(summary: InterestSummary | null | undefined, ref: InterestRef, mine: boolean): InterestSummary {
  return { ...(summary ?? emptyInterestSummary(ref)), mine };
}

/** Does the traveler already have a plan in this city? Read from the plan list the app already holds. */
export function hasPlanInCity(city: string | null | undefined, plans: ReadonlyArray<{ destination?: string | null }> | null | undefined): boolean {
  const want = String(city ?? "").split(",")[0].trim().toLowerCase();
  if (!want) return false;
  return (plans ?? []).some((p) => String(p?.destination ?? "").split(",")[0].trim().toLowerCase() === want);
}

/** Is the stored opt-in on? Anything but a literal true is off. */
export function interestsShownToPlans(preferences: unknown): boolean {
  return !!preferences && typeof preferences === "object" && (preferences as Record<string, unknown>).showInterestsToPlans === true;
}

/* ---- The one mark carried across sign-in ------------------------------------------------------------------ */

export const PENDING_INTEREST_KEY = "traveloure_pending_interest";
export const PENDING_INTEREST_TTL_MS = 60 * 60 * 1000;

export interface PendingInterest {
  contentType: InterestRef["contentType"];
  contentId: string;
  city: string | null;
  expiresAt: number;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(given?: Store | null): Store | null {
  if (given) return given;
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Remember the one event a signed-out traveler tried to mark. */
export function writePendingInterest(ref: InterestRef, city: string | null, now: number = Date.now(), given?: Store | null): void {
  try {
    const record: PendingInterest = { contentType: ref.contentType, contentId: ref.contentId, city: city ?? null, expiresAt: now + PENDING_INTEREST_TTL_MS };
    store(given)?.setItem(PENDING_INTEREST_KEY, JSON.stringify(record));
  } catch {
    /* no store: the traveler presses the heart again after sign-in */
  }
}

/**
 * Take the record if it names THIS event. It is cleared as it is read, so a mark is replayed once; a record for
 * another card is left for that card, and an expired or unreadable one is dropped.
 */
export function takePendingInterest(ref: InterestRef, now: number = Date.now(), given?: Store | null): PendingInterest | null {
  const s = store(given);
  if (!s) return null;
  try {
    const raw = s.getItem(PENDING_INTEREST_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw) as PendingInterest;
    const valid = rec && (rec.contentType === "city_event" || rec.contentType === "event") && ID_OK.test(String(rec.contentId)) && Number(rec.expiresAt) > now;
    if (!valid) {
      s.removeItem(PENDING_INTEREST_KEY);
      return null;
    }
    if (interestKey(rec) !== interestKey(ref)) return null;
    s.removeItem(PENDING_INTEREST_KEY);
    return rec;
  } catch {
    return null;
  }
}

export function clearPendingInterest(given?: Store | null): void {
  try {
    store(given)?.removeItem(PENDING_INTEREST_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** The DOM id a card carries, so the return from sign-in can scroll to it. */
export function interestAnchorId(ref: InterestRef): string {
  return `interest-${ref.contentType}-${ref.contentId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/** The batched read's query string for a set of events. */
export function interestSummaryPath(refs: readonly InterestRef[]): string {
  return `/api/interests/summary?items=${encodeURIComponent(refs.map(interestKey).join(","))}`;
}
