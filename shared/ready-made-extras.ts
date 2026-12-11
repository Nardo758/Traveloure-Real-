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

/** A stop's length in words: "45 min", "1 hr", "1 hr 30 min". Null for a missing or zero length. */
export function stopLengthLabel(minutes: unknown): string | null {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return null;
  const whole = Math.round(minutes);
  const h = Math.floor(whole / 60);
  const m = whole % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
