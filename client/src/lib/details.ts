import { isBannedPhotoUrl } from "@shared/banned-photos";

/**
 * V31 - one Details view for every content type. These are the rules the board draws; the component reads only from here
 * so the surfaces cannot drift.
 *
 * Photos: D1's rule holds for every row - our own or the host's, an official source WITH its credit, or Wikimedia under
 * CC/public domain. No stock, no Google Place photos. A credit needs BOTH an author and a licence (Leon, Nov 27 2026):
 * "Photo: Wikimedia Commons" alone is uncredited, and an uncredited photo is not shown at all.
 * Text: a description is drawn paragraph by paragraph; there is no "No description available" anywhere.
 */
export type DetailsPhoto = {
  url: string;
  author?: string | null;
  source?: string | null;
  licence?: string | null;
  /** The photo/file page the author links to (P5-7a), when the credit stores one. */
  sourceUrl?: string | null;
  /** The licence page the licence name links to (P5-7a). */
  licenceUrl?: string | null;
  /** An exact stored display line (one credit is stored in the "Photo: … via …" form); it wins. */
  display?: string | null;
  checkedAt?: string | Date | null;
  creditRequired?: boolean;
};

export type DetailsFact = { label: string; value: string; source: string };

/** Q2 (2026-12-05): the `/api/place-photos` row names the credit `attribution`; DetailsPhoto says `author`. */
export type PlacePhotoRow = {
  url: string;
  author?: string | null;
  attribution?: string | null;
  source?: string | null;
  licence?: string | null;
  sourceUrl?: string | null;
  /** An exact stored display line, when a row carries one; it wins, as on every other photo. */
  display?: string | null;
  checkedAt?: string | Date | null;
  creditRequired?: boolean;
};

/** Map ONE place-photos row to the Details gallery shape. An explicit `author` wins; nothing is invented. */
export function placePhotoToDetails(photo: PlacePhotoRow): DetailsPhoto {
  // P5-4 (2026-12-05): the place-photos attribution may arrive already labelled "Photo: …"; strip that
  // label so the credit line cannot read "Photo: Photo: …". Only the attribution is touched.
  const attribution = (photo.attribution ?? "").replace(/^Photo:\s*/i, "").trim();
  return {
    url: photo.url,
    author: photo.author ?? (attribution || null),
    source: photo.source ?? null,
    licence: photo.licence ?? null,
    sourceUrl: photo.sourceUrl ?? null,
    licenceUrl: licenceUrlFor(photo.licence),
    checkedAt: photo.checkedAt ?? null,
    ...(typeof photo.display === "string" && photo.display.trim() ? { display: photo.display.trim() } : {}),
    ...(photo.creditRequired === undefined ? {} : { creditRequired: photo.creditRequired }),
  };
}

/** P5-7a: the licence page for the licence names we store, or null (no link when no URL is known). */
const LICENCE_URLS: Record<string, string> = {
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
  "CC BY-SA 2.5": "https://creativecommons.org/licenses/by-sa/2.5/",
  "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
  "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
  "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
  CC0: "https://creativecommons.org/publicdomain/zero/1.0/",
  "Public Domain Mark": "https://creativecommons.org/publicdomain/mark/1.0/",
  "Unsplash License": "https://unsplash.com/license",
};

export function licenceUrlFor(licence: string | null | undefined): string | null {
  const key = (licence ?? "").trim();
  return key ? (LICENCE_URLS[key] ?? null) : null;
}

export type DetailsActionKey = "add" | "ask" | "book" | "tickets" | "plan" | "save" | "share" | "officialSite";

/** The one Book look in Details: navy outline for no own link, teal fill for an own link. */
export const DETAILS_BOOK_CLASS =
  "inline-flex h-11 items-center whitespace-nowrap rounded-lg border border-[color:var(--earn-navy)] bg-white px-4 text-[13px] font-semibold text-[color:var(--earn-navy)] md:h-9";
export const DETAILS_BOOK_LIVE_CLASS =
  "inline-flex h-11 items-center whitespace-nowrap rounded-lg bg-[var(--earn-teal)] px-4 text-[13px] font-semibold text-white md:h-9";

/** V27's action order, once. A surface passes only the actions its type actually has. */
export const DETAILS_ACTION_ORDER: DetailsActionKey[] = ["add", "ask", "book", "tickets", "plan", "save", "share", "officialSite"];

export const DETAILS_MAX_PHOTOS = 8;

const looksLikeUrl = (value: string) => /^https?:\/\//i.test(value.trim()) || /https?:\/\//i.test(value);

/** A credit is an author AND a licence; ours needs neither. A raw URL is never a credit. */
export function isPhotoUsable(photo: DetailsPhoto | null | undefined): boolean {
  if (!photo?.url) return false;
  if (isBannedPhotoUrl(photo.url)) return false;
  if (photo.creditRequired === false) return true;
  const author = (photo.author ?? "").trim();
  const licence = (photo.licence ?? "").trim();
  if (!author || !licence) return false;
  if (looksLikeUrl(author) || looksLikeUrl(licence)) return false;
  return true;
}

/** The gallery the view may draw: usable rows only, cover first, capped at eight. */
export function usablePhotos(photos: readonly DetailsPhoto[] | null | undefined): DetailsPhoto[] {
  return (photos ?? []).filter(isPhotoUsable).slice(0, DETAILS_MAX_PHOTOS);
}

export type DescriptionState = "full" | "short" | "none";

/** D1's bands, still the rule for a PLACE description (a gem's teaser is shown as written). */
export function descriptionState(text: string | null | undefined): DescriptionState {
  const body = (text ?? "").trim();
  if (body.length >= 240) return "full";
  if (body.length >= 120) return "short";
  return "none";
}

/** One <p> per paragraph, never a single blob. Blank runs collapse; nothing is invented. */
export function paragraphs(text: string | null | undefined): string[] {
  return (text ?? "")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** "1 of 5" - the counter under the phone gallery. */
export function photoCounter(index: number, total: number): string {
  return `${index + 1} of ${total}`;
}

/**
 * The credit line, one format per source (board 1's table, restated on board 5 and again on the Dec 10 modals board).
 *
 *   Commons   "Photo: {author} / {licence}, via Wikimedia Commons"   — exact, no checked-date suffix
 *   Unsplash  "Photo by {name} on Unsplash"                          — exact
 *   partner   "Image: {partner}"                                     — the caller passes it as `display`
 *   anything else  the older generic form, kept for rows that store neither source
 *
 * A stored `display` line always wins, and the checked date rides only with the generic form: the two approved sourced
 * forms are the words a traveler reads, and they do not grow a suffix.
 */
export function photoCreditLine(photo: DetailsPhoto | null | undefined): string {
  if (!photo) return "";
  // A stored credit may already be the full display line ("Photo: … via …"); it is shown as stored.
  const display = (photo.display ?? "").trim();
  if (display) return display;
  const author = cleanCreditPart(photo.author);
  const source = cleanCreditPart(photo.source);
  const licence = cleanCreditPart(photo.licence);
  const sourceUrl = (photo.sourceUrl ?? "").trim();
  if ((/wikimedia|commons/i.test(source) || /wikimedia|commons/i.test(sourceUrl)) && author && licence) {
    return `Photo: ${author} / ${licence}, via Wikimedia Commons`;
  }
  if ((/unsplash/i.test(source) || /unsplash/i.test(sourceUrl)) && author) {
    return `Photo by ${author} on Unsplash`;
  }
  const byline = [author, source].filter(Boolean).join(" / ");
  const parts = [byline, licence].filter(Boolean);
  const checked = photo.checkedAt ? formatChecked(photo.checkedAt) : "";
  if (checked) parts.push(`checked ${checked}`);
  // A source that is NOT Wikimedia Commons / Unsplash is named as it stands, with no Commons suffix (owner ruling,
  // Dec 10 2026): a fixture row says "test fixture" and nothing more.
  return parts.length ? `Photo: ${parts.join(" \u00b7 ")}` : "";
}

function cleanCreditPart(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text || looksLikeUrl(text)) return "";
  return text;
}

function formatChecked(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // UTC so a date checked at 00:00Z reads the same date on every server and in every test.
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "TYPE · NEIGHBOURHOOD, CITY" - missing parts drop, separators never dangle. */
export function detailsPlaceLine(
  type?: string | null,
  neighbourhood?: string | null,
  city?: string | null,
): string {
  const kind = (type ?? "").trim();
  // P3 (2026-12-05): the place line reads "Do · Arashiyama · Kyoto" — one dot separator throughout.
  const area = [(neighbourhood ?? "").trim(), (city ?? "").trim()].filter(Boolean).join(" \u00b7 ");
  return [kind, area].filter(Boolean).join(" \u00b7 ");
}

/** The one byline an expert-authored item may carry; nothing is invented when the server sends none. */
export function authoredByLine(
  author: { name?: string | null; city?: string | null } | null | undefined,
  reviewedAt?: string | Date | null,
): string {
  const name = (author?.name ?? "").trim();
  if (!name) return "";
  const city = (author?.city ?? "").trim();
  const reviewed = reviewedAt ? formatChecked(reviewedAt) : "";
  const who = city ? `Written by ${name}, ${city} local expert` : `Written by ${name}`;
  return reviewed ? `${who} \u00b7 reviewed ${reviewed}` : who;
}

/** The actions in V27's order, filtered to the ones this item has a control for. */
export function orderedActions(available: readonly DetailsActionKey[]): DetailsActionKey[] {
  return DETAILS_ACTION_ORDER.filter((key) => available.includes(key));
}

/** At 390 the first two actions stay pinned and the rest live under the "..." menu. */
export function splitPinnedActions(actions: readonly DetailsActionKey[]): {
  pinned: DetailsActionKey[];
  more: DetailsActionKey[];
} {
  return { pinned: actions.slice(0, 2), more: actions.slice(2) };
}

/** The 1280 gallery: one large photo, two thumbnails, then a "+N" tile for the rest. */
export function galleryTiles(photos: readonly DetailsPhoto[]): {
  hero: DetailsPhoto | null;
  thumbs: DetailsPhoto[];
  more: number;
} {
  const list = photos.slice(0, DETAILS_MAX_PHOTOS);
  return { hero: list[0] ?? null, thumbs: list.slice(1, 3), more: Math.max(0, list.length - 3) };
}

/** "Name. Source: https://… License: https://…" - the stored credit's stamped shape. Null when it is not one. */
function parseStampedCredit(raw: string | null | undefined): { name: string; url: string; licenseUrl?: string } | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  const source = /\bSource:\s*(https:\/\/\S+)/i.exec(text)?.[1] ?? /(https:\/\/\S+)/.exec(text)?.[1] ?? null;
  if (!source) return null;
  const license = /\bLicense:\s*(https:\/\/\S+)/i.exec(text)?.[1];
  const name = text.replace(/\s*\bSource:[\s\S]*$/i, "").replace(/[.\s]+$/, "").trim() || text;
  return { name, url: source, ...(license ? { licenseUrl: license } : {}) };
}

/** A stored credit string's stamped shape, with human labels instead of the URLs it carries. */
export type ParsedCredit = {
  author: string;
  source: string;
  licence: string;
  sourceUrl: string;
  licenceUrl?: string;
  display?: string;
};

const SOURCE_LABELS: Array<[RegExp, string]> = [
  [/commons\.wikimedia\.org|wikimedia\.org/i, "Wikimedia Commons"],
  [/unsplash\.com/i, "Unsplash"],
  [/pexels\.com/i, "Pexels"],
];

const LICENCE_LABELS: Array<[RegExp, string]> = [
  [/\/licenses\/by-sa\/4\.0/i, "CC BY-SA 4.0"],
  [/\/licenses\/by-sa\/3\.0/i, "CC BY-SA 3.0"],
  [/\/licenses\/by-sa\/2\.5/i, "CC BY-SA 2.5"],
  [/\/licenses\/by-sa\/2\.0/i, "CC BY-SA 2.0"],
  [/\/licenses\/by\/4\.0/i, "CC BY 4.0"],
  [/\/licenses\/by\/3\.0/i, "CC BY 3.0"],
  [/\/licenses\/by\/2\.5/i, "CC BY 2.5"],
  [/\/licenses\/by\/2\.0/i, "CC BY 2.0"],
  [/publicdomain\/zero/i, "CC0"],
  [/publicdomain\/mark|\/mark\/1\.0/i, "Public Domain Mark"],
];

function sourceLabel(url: string | null | undefined): string {
  const value = url ?? "";
  for (const [pattern, label] of SOURCE_LABELS) if (pattern.test(value)) return label;
  return "";
}

function licenceLabel(url: string | null | undefined): string {
  const value = url ?? "";
  for (const [pattern, label] of LICENCE_LABELS) if (pattern.test(value)) return label;
  return "";
}

/**
 * The stamped credit, parsed: `{author, source, licence}` from a stored string, or null when the string is not the
 * stamped shape (no author, no known licence, no source). Raw URLs are never returned.
 */
export function parseStoredCredit(raw: string | null | undefined): ParsedCredit | null {
  const stamped = parseStampedCredit(raw);
  if (!stamped) return null;
  // One row (Pontocho, Leon 2026-12-05) stores its credit as the exact display line, led by "Photo:".
  // Keep that line for the view; parse the author from the words after the prefix.
  const display = /^Photo:\s*/i.test(stamped.name) ? stamped.name.trim() : undefined;
  const name = stamped.name.replace(/^Photo:\s*/i, "").trim();
  // The stored name can already carry "/ Source, Licence": the author stops at the first " / ".
  const author = name.split(" / ")[0].trim();
  const source = sourceLabel(stamped.url);
  const licenceUrl = (stamped as { licenseUrl?: string }).licenseUrl;
  const licence = licenceLabel(licenceUrl);
  if (!author || !source || !licence || looksLikeUrl(author)) return null;
  return { author, source, licence, sourceUrl: stamped.url, ...(licenceUrl ? { licenceUrl } : {}), ...(display ? { display } : {}) };
}

/** V31 panel 3: the host's FULL description first; the short one only when the full is empty. */
export function serviceDescription(service: { description?: string | null; shortDescription?: string | null } | null | undefined): string | null {
  const full = (service?.description ?? "").trim();
  if (full) return full;
  const short = (service?.shortDescription ?? "").trim();
  return short || null;
}

/** "Hosted by {name}" - absent when the listing carries no provider name (nothing is invented). */
export function hostLine(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  return n ? `Hosted by ${n}` : "";
}

/**
 * V31 review 6: the transport row. `pickup_included` / `meet_at_point` come through the shipped formatter; the address
 * line is the pickup address (or the meeting point when that is where they collect). `not_applicable`, empty and null
 * all draw NO row - never "Unknown".
 */
export function transportFact(
  service:
    | {
        transportProvision?: string | null;
        pickupAddress?: string | null;
        meetingPoint?: string | null;
        meetingPointName?: string | null;
      }
    | null
    | undefined,
  format: (value: string | null | undefined) => string | null,
): { value: string; note: string } | null {
  const value = format(service?.transportProvision ?? null);
  if (!value) return null;
  const note = (service?.pickupAddress ?? "").trim() || (service?.meetingPoint ?? "").trim() || (service?.meetingPointName ?? "").trim();
  return { value, note };
}
