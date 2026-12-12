/**
 * A plan stop's LIVE source details (Leon, Dec 11 2026, superseding the Nov 27 stop-sheet cut): the cover photo and its
 * credit, the description, the duration, the price, whether pickup or transport is included, and our own Details page.
 *
 * Nothing here is copied onto the plan item. Each stop already names the row it came from (`provider_service_id`,
 * `affiliate_product_id`, or `content_type` + `content_id`); this module groups those references by kind, asks each
 * source table ONCE for all of its ids (`resolveStopSourceDetails`, no per-stop query), and builds one answer per stop.
 * A stop that names no row (typed by hand, an AI draft) gets no entry at all.
 *
 * PHOTOS ARE LICENSED ONLY. A photo is returned when it is ours (a listing's own cover) or when the row stores a
 * credit (a gem's `image_credit`; a city event's author AND licence). A partner image (Fever, hotel, activity,
 * affiliate product) carries no stored licence and is never returned. A Google-hosted image is never returned, and
 * neither is a banned one. External and partner URLs are never returned: the only link is our own Details path.
 *
 * Pure: no database import. The server's fetchers live in `server/services/stop-source-details.service.ts`.
 */
import { isBannedPhotoUrl } from "./banned-photos";

export const STOP_SOURCE_KINDS = ["listing", "affiliate_product", "gem", "event", "city_event", "hotel", "activity"] as const;
export type StopSourceKind = (typeof STOP_SOURCE_KINDS)[number];

/** What a plan item says about where it came from. */
export interface StopSourceRef {
  itemId: string;
  providerServiceId?: string | null;
  affiliateProductId?: string | null;
  contentType?: string | null;
  contentId?: string | null;
}

export interface StopSourcePhoto {
  url: string;
  /** "ours" needs no credit; every other source carries one. */
  source: string;
  author?: string;
  licence?: string;
  /** The photo's own page, for the author link. */
  sourceUrl?: string;
  licenceUrl?: string;
  /** A stored credit line still to be read by the client's one credit parser (a gem's `image_credit`). */
  credit?: string;
}

export type StopSourcePrice =
  | { kind: "quote" }
  | { kind: "amount"; amount: number; currency: string; from?: true }
  | { kind: "band"; label: string };

export interface StopSourceTransport {
  /** Only a stated answer: "not stated" is absent. */
  state?: "included" | "not_included";
  pickupType?: "hotel" | "station" | "meeting_point" | "shuttle";
  pickupPlace?: string;
  note?: string;
  meetingPoint?: string;
  dropOffPoint?: string;
}

export interface StopSourceDetails {
  kind: StopSourceKind;
  photo?: StopSourcePhoto;
  description?: string;
  durationMinutes?: number;
  /** A partner's own duration words, when it stores no minutes. */
  durationText?: string;
  price?: StopSourcePrice;
  transport?: StopSourceTransport;
  /** Our own Details page for this stop. Never an external or partner URL. */
  detailsPath?: string;
}

/** The rows the builder reads, one loosely typed row per id. Columns a database does not have are simply absent. */
export type SourceRow = Record<string, unknown>;
export type StopSourceRows = Record<StopSourceKind, Map<string, SourceRow>>;

/** One fetcher per kind: all of that kind's ids in, their rows out. */
export type StopSourceFetchers = Record<StopSourceKind, (ids: string[]) => Promise<Map<string, SourceRow>>>;

/** Which row a stop names, if any. A listing wins, then a partner product, then the content link. */
export function stopSourceKey(ref: StopSourceRef): { kind: StopSourceKind; id: string } | null {
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (s(ref.providerServiceId)) return { kind: "listing", id: s(ref.providerServiceId) };
  if (s(ref.affiliateProductId)) return { kind: "affiliate_product", id: s(ref.affiliateProductId) };
  const type = s(ref.contentType);
  const id = s(ref.contentId);
  if (!id) return null;
  if (type === "gem" || type === "event" || type === "city_event" || type === "hotel" || type === "activity") return { kind: type, id };
  return null;
}

const text = (v: unknown, max = 4000): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const positive = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

const GOOGLE_HOST = /(^|\.)(googleusercontent\.com|googleapis\.com|ggpht\.com|gstatic\.com|google\.com)$/i;

/** A URL we may hand to a browser as a photo: http(s) or our own path, never Google-hosted, never banned. */
export function usablePhotoUrl(raw: unknown): string | null {
  const url = text(raw, 2000);
  if (!url) return null;
  if (isBannedPhotoUrl(url)) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    host = u.hostname;
  } catch {
    return null;
  }
  return GOOGLE_HOST.test(host) ? null : url;
}

function listingPrice(row: SourceRow): StopSourcePrice {
  const amount = positive(row.price);
  // The site's own rule: a hidden price, a quote-only listing or no published price reads "By quote", never "$0".
  if (row.priceType === "custom_quote" || row.showPrice === false || amount == null) return { kind: "quote" };
  return { kind: "amount", amount, currency: "USD" };
}

function listingTransport(row: SourceRow): StopSourceTransport | undefined {
  const out: StopSourceTransport = {};
  // The stated answer (migration 482's column) wins where the database has it; otherwise the older three-value flag.
  const stated = text(row.transportState, 20);
  if (stated === "included" || stated === "not_included") out.state = stated;
  else if (!stated || stated === "not_stated") {
    if (row.transportProvided === "yes") out.state = "included";
    else if (row.transportProvided === "no") out.state = "not_included";
  }
  const type = text(row.transportPickupType, 20);
  if (type === "hotel" || type === "station" || type === "meeting_point" || type === "shuttle") out.pickupType = type;
  const place = text(row.transportPickupPlace, 300) || (row.pickupAvailable === true ? text(row.pickupAddress, 300) : "");
  if (place) out.pickupPlace = place;
  const note = text(row.transportNote, 500);
  if (note) out.note = note;
  const meeting = text(row.meetingPoint, 300);
  if (meeting) out.meetingPoint = meeting;
  const drop = text(row.dropOffPoint, 300);
  if (drop) out.dropOffPoint = drop;
  return Object.keys(out).length ? out : undefined;
}

function compact(d: StopSourceDetails): StopSourceDetails {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) if (v !== undefined && v !== null && v !== "") out[k] = v;
  return out as unknown as StopSourceDetails;
}

/** One stop's details from its source row. Null when the row is not one we show (unapproved, withdrawn, hidden). */
export function buildOne(kind: StopSourceKind, id: string, row: SourceRow): StopSourceDetails | null {
  switch (kind) {
    case "listing": {
      if (row.status !== "active" || row.approvalStatus !== "approved") return null;
      const url = usablePhotoUrl(row.serviceImage);
      return compact({
        kind,
        photo: url ? { url, source: "ours" } : undefined,
        description: text(row.description) || text(row.shortDescription) || undefined,
        durationMinutes: positive(row.durationMinutes) ?? undefined,
        price: listingPrice(row),
        transport: listingTransport(row),
        detailsPath: `/services/${encodeURIComponent(id)}`,
      });
    }
    case "gem": {
      if (row.hiddenAt != null) return null;
      const url = usablePhotoUrl(row.imageUrl);
      const credit = text(row.imageCredit, 1000);
      const city = text(row.city, 120);
      const band = text(row.priceRange, 10);
      return compact({
        kind,
        // A gem's photo is shown only with its stored credit.
        photo: url && credit ? { url, source: "wikimedia", credit } : undefined,
        description: row.descriptionHiddenAt == null ? text(row.description) || undefined : undefined,
        price: band ? { kind: "band", label: band } : undefined,
        detailsPath: city ? `/discover/location/${encodeURIComponent(city)}?gem=${encodeURIComponent(id)}` : undefined,
      });
    }
    case "city_event": {
      if (row.withdrawnAt != null) return null;
      const url = usablePhotoUrl(row.imagePath);
      const author = text(row.imageAuthor, 200);
      const licence = text(row.imageLicense, 100);
      const ours = text(row.imageSource, 100).toLowerCase() === "ours";
      const photo: StopSourcePhoto | undefined = !url
        ? undefined
        : ours
          ? { url, source: "ours" }
          : author && licence
            ? { url, source: text(row.imageSource, 100) || "credited", author, licence, ...(text(row.imageAuthorUrl, 1000) ? { sourceUrl: text(row.imageAuthorUrl, 1000) } : {}) }
            : undefined;
      return compact({ kind, photo, detailsPath: `/events/${encodeURIComponent(id)}` });
    }
    case "event": {
      // A partner event: our own reviewed description only; its image carries no stored licence.
      const min = positive(row.minPrice);
      const max = positive(row.maxPrice);
      return compact({
        kind,
        description: text(row.editorialDescription) || undefined,
        price: min != null ? { kind: "amount", amount: min, currency: text(row.currency, 10) || "USD", ...(max != null && max > min ? { from: true as const } : {}) } : undefined,
      });
    }
    case "hotel":
      // Rates are never stored, so a stay has no price here.
      return compact({ kind, description: text(row.editorialDescription) || undefined });
    case "activity": {
      const amount = positive(row.price);
      return compact({
        kind,
        description: text(row.editorialDescription) || undefined,
        durationMinutes: positive(row.durationMinutes) ?? undefined,
        price: amount != null ? { kind: "amount", amount, currency: text(row.currency, 10) || "USD" } : undefined,
      });
    }
    case "affiliate_product": {
      if (row.isActive === false) return null;
      const amount = positive(row.price);
      return compact({
        kind,
        description: text(row.editorialDescription) || undefined,
        durationText: text(row.duration, 100) || undefined,
        price: amount != null ? { kind: "amount", amount, currency: text(row.currency, 10) || "USD" } : undefined,
      });
    }
  }
}

/** The ids each kind is asked for, de-duplicated. */
export function groupStopSourceIds(refs: readonly StopSourceRef[]): Record<StopSourceKind, string[]> {
  const sets = Object.fromEntries(STOP_SOURCE_KINDS.map((k) => [k, new Set<string>()])) as Record<StopSourceKind, Set<string>>;
  for (const ref of refs) {
    const key = stopSourceKey(ref);
    if (key) sets[key.kind].add(key.id);
  }
  return Object.fromEntries(STOP_SOURCE_KINDS.map((k) => [k, Array.from(sets[k])])) as Record<StopSourceKind, string[]>;
}

/**
 * THE BATCHED LOOKUP. Each kind's fetcher is called at most once, with every id of that kind; a kind no stop names is
 * not asked at all. A fetcher that throws costs only that kind's stops (they simply have no details), never the read.
 */
export async function resolveStopSourceDetails(
  refs: readonly StopSourceRef[],
  fetchers: StopSourceFetchers,
): Promise<Record<string, StopSourceDetails>> {
  const ids = groupStopSourceIds(refs);
  const rows = {} as StopSourceRows;
  await Promise.all(
    STOP_SOURCE_KINDS.map(async (kind) => {
      rows[kind] = ids[kind].length ? await fetchers[kind](ids[kind]).catch(() => new Map<string, SourceRow>()) : new Map();
    }),
  );
  const out: Record<string, StopSourceDetails> = {};
  for (const ref of refs) {
    const key = stopSourceKey(ref);
    if (!key) continue;
    const row = rows[key.kind].get(key.id);
    if (!row) continue;
    const details = buildOne(key.kind, key.id, row);
    if (details) out[ref.itemId] = details;
  }
  return out;
}
