/**
 * What a ready-made states beyond its stops (Dec 10 2026: a ready-made comes complete): the transport line and the
 * Good to know list from the migration 482 columns, the day outline, and the hero photo's credit.
 *
 * Pure readers, one home, used by the public detail read and the bought plan's read. Every reader answers null for
 * a value nobody stated, so the surface hides the row; nothing here invents an answer.
 */
import { transportPickupTypeEnum, transportStateEnum } from "./schema";

export type ReadyMadeTransport = {
  state: (typeof transportStateEnum)[number];
  pickupType: (typeof transportPickupTypeEnum)[number] | null;
  note: string | null;
  pickupPlace: string | null;
};

export type ReadyMadeHeroCredit = {
  author: string | null;
  authorUrl: string | null;
  licence: string | null;
  licenceUrl: string | null;
  source: string | null;
  sourceUrl: string | null;
};

export type ReadyMadeDayOutlineRow = { dayNumber: number; title: string };

function text(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  return s || null;
}

/** The stored transport line, or null when no state is stored or the stored value is outside the set. */
/** R59 (UNAPPROVED): the one answer every Optimize rail gives for a bought ready-made plan. */
export const READY_MADE_OPTIMIZE_REFUSAL = "Optimize isn't available on a ready-made plan. It comes complete.";
export const READY_MADE_OPTIMIZE_REFUSAL_CODE = "ready_made_complete";
/** Pure. What an Optimize rail answers (status 409) for a bought ready-made; null for any other plan. */
export function readyMadeOptimizeRefusalBody(isBoughtReadyMade: boolean): { code: string; error: string; message: string } | null {
  if (!isBoughtReadyMade) return null;
  return { code: READY_MADE_OPTIMIZE_REFUSAL_CODE, error: READY_MADE_OPTIMIZE_REFUSAL, message: READY_MADE_OPTIMIZE_REFUSAL };
}

export function readReadyMadeTransport(row: {
  transportState?: unknown;
  transportPickupType?: unknown;
  transportNote?: unknown;
  transportPickupPlace?: unknown;
} | null | undefined): ReadyMadeTransport | null {
  const state = text(row?.transportState);
  if (!state || !(transportStateEnum as readonly string[]).includes(state)) return null;
  const pickup = text(row?.transportPickupType);
  return {
    state: state as ReadyMadeTransport["state"],
    pickupType: pickup && (transportPickupTypeEnum as readonly string[]).includes(pickup) ? (pickup as ReadyMadeTransport["pickupType"]) : null,
    note: text(row?.transportNote),
    pickupPlace: text(row?.transportPickupPlace),
  };
}

/**
 * The ONE rule for "transport answered" on a ready-made (Leon, Dec 11 2026): the expert said Included or Not included.
 * "Not stated", an empty value and an unknown value all count as not answered. The readiness list, the publish gate
 * and the admin screen read this and nothing else.
 */
export function readyMadeTransportAnswered(row: { transportState?: unknown } | null | undefined): boolean {
  const state = text(row?.transportState);
  return state === "included" || state === "not_included";
}

/** R72 (UNAPPROVED): the fix line shown while transport is not answered. */
export const READY_MADE_TRANSPORT_UNANSWERED = "Say whether transport between stops is included.";

/** The readiness line for an unanswered transport question, or null when it is answered. */
export function readyMadeTransportLine(row: { transportState?: unknown } | null | undefined): { requirement: "transport"; message: string } | null {
  return readyMadeTransportAnswered(row) ? null : { requirement: "transport", message: READY_MADE_TRANSPORT_UNANSWERED };
}

/** The stored Good to know list as trimmed strings, or null when there is none. */
export function readGoodToKnow(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out = value.map(text).filter((s): s is string => s !== null);
  return out.length ? out : null;
}

/** The six stored hero credit fields, or null when the photo names no author and no source. */
export function readHeroCredit(row: {
  heroImageAuthor?: unknown;
  heroImageAuthorUrl?: unknown;
  heroImageLicence?: unknown;
  heroImageLicenceUrl?: unknown;
  heroImageSource?: unknown;
  heroImageSourceUrl?: unknown;
} | null | undefined): ReadyMadeHeroCredit | null {
  const credit: ReadyMadeHeroCredit = {
    author: text(row?.heroImageAuthor),
    authorUrl: text(row?.heroImageAuthorUrl),
    licence: text(row?.heroImageLicence),
    licenceUrl: text(row?.heroImageLicenceUrl),
    source: text(row?.heroImageSource),
    sourceUrl: text(row?.heroImageSourceUrl),
  };
  return credit.author || credit.source ? credit : null;
}

/** "Photo: {author}, {licence}, via {source}" from the stored fields; parts nobody stored are left out. */
export function heroCreditLine(credit: ReadyMadeHeroCredit | null | undefined): string | null {
  if (!credit) return null;
  const parts = [credit.author, credit.licence, credit.source ? `via ${credit.source}` : null].filter(Boolean);
  return parts.length ? `Photo: ${parts.join(", ")}` : null;
}

/**
 * The day outline from the store lane's day-and-title read: one row per day that has a title. A day with no title is
 * left out, never labelled.
 */
export function readDayOutline(days: readonly { dayNumber?: unknown; title?: unknown }[] | null | undefined): ReadyMadeDayOutlineRow[] {
  const out: ReadyMadeDayOutlineRow[] = [];
  for (const day of days ?? []) {
    const n = typeof day?.dayNumber === "number" && Number.isInteger(day.dayNumber) && day.dayNumber >= 1 ? day.dayNumber : null;
    const title = text(day?.title);
    if (n !== null && title) out.push({ dayNumber: n, title });
  }
  return out.sort((a, b) => a.dayNumber - b.dayNumber);
}

/**
 * Pets welcome (migration 483, `ready_made_trips.pets_welcome`): the expert's own yes or no. NULL = not stated, and
 * nothing is then shown. Service animals are not pets and are never read from this answer.
 */
export function readPetsWelcome(value: unknown): boolean | null {
  return value === true ? true : value === false ? false : null;
}
export const PETS_ROW_LABEL = "Pets";
export const PETS_WELCOME_YES = "Pets welcome";
export const PETS_WELCOME_NO = "No pets";
export const PETS_STATEMENT_NOTE = "Stated by the expert who built this plan. Service animals are not pets.";
/** The buyer's row for the stored answer, or null when nobody answered. */
export function petsWelcomeRow(value: unknown): { label: string; value: string; note: string } | null {
  const v = readPetsWelcome(value);
  return v === null ? null : { label: PETS_ROW_LABEL, value: v ? PETS_WELCOME_YES : PETS_WELCOME_NO, note: PETS_STATEMENT_NOTE };
}

/** A stop's length in words: "45 min", "1 hr", "1 hr 30 min". Null for a missing or zero length. */
export function stopLengthLabel(minutes: unknown): string | null {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return null;
  const whole = Math.round(minutes);
  const h = Math.floor(whole / 60);
  const m = whole % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
