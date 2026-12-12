/**
 * The CLEAN TILE FRONT (design pass 2026-12-05).
 *
 * One place that answers, per feed item: its badge, its one-line hook, its ONE meta line, whether a
 * price pill draws, which qualifying marks stay on the photo, and whether the partner-commission
 * note belongs under the action block. The richer fields (hours, admission, credit, checked date,
 * "good for" when it is not the hook) do not appear here — they open in Details.
 *
 * Existing data only, first match wins, no composition beyond the rules in the dispatch.
 */
import { compactDuration, compactSource, gemCuratorShortName, gemTypeMeta, servicePriceDisplay } from "@/components/city-feed-card";
import { isReferencePhoto } from "@/lib/photo-provenance";
import { PARTNER_COMMISSION_NOTE, partnerCommissionShown } from "@/lib/browse-supply";
import { composeGemFactLine } from "@shared/gem-fact-line";
import type { DetailsFact } from "./details";
import type { FeedItem } from "./feed-stream";
import { eventWhenText } from "./event-when";
import { eventVenuePage } from "./venue-page";

/** One meta fragment: text, plus a link only where the source is a real storefront. */
export interface BentoMetaPart {
  text: string;
  href?: string | null;
  /** Draw the link underlined, so it reads as a link beside plain text (a venue name with a page). */
  underline?: boolean;
}

export interface BentoFront {
  badge: string;
  hook: string | null;
  meta: BentoMetaPart[];
  price: string | null;
  /** The tier-1 reference-photo chip (ledger 2026-09-01-photo-tiers). */
  referencePhoto: boolean;
  /** The service's Featured badge. */
  featured: boolean;
  /** The partner-commission note, under the action block of an event. */
  commissionNote: string | null;
  /** E125: the local expert who shared an event, linked to their storefront when they have one. */
  sharedBy?: BentoMetaPart | null;
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? (value as Record<string, any>) : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && !!v.trim()).map((v) => v.trim()) : [];
}

/** Text up to and including the first ".", "!" or "?" followed by a space or the end; else the whole string. */
export function bentoFirstSentence(value: unknown): string | null {
  const body = text(value);
  if (!body) return null;
  const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(body);
  return (match ? match[0] : body).trim();
}

function eventPriceFragment(data: Record<string, any>): string | null {
  if (data.isFree === true) return "Free";
  // A local expert's event: the server's own price line ("From JPY 1,500").
  const line = text(data.priceLine);
  if (line) return line;
  const range = text(data.priceRange);
  if (range) return range;
  const min = Number(data.minPrice);
  if (Number.isFinite(min) && min > 0) return `From $${min}`;
  return null;
}

/** A1: places return their old five-label vocabulary through gemTypeMeta; other kinds keep pass 1. */
export function bentoBadge(item: FeedItem): string {
  const kind = item.kind;
  const data = record(item.data);
  if (kind === "loose-gem") return gemTypeMeta(data.placeType).label;
  if (kind === "event") return "EVENT";
  if (kind === "package") return "READY-MADE";
  const category = text(data.category);
  return category ? category.toUpperCase() : "DO";
}

/** G2: the generic "Do"/"DO" badge says nothing specific, so the tile does not draw it. */
export function bentoBadgeIsGeneric(label: string | null | undefined): boolean {
  const value = (label ?? "").trim();
  return value === "Do" || value === "DO";
}

/** A2: one short hook, from the fields the kind actually carries. */
export function isRawFactLine(value: string | null | undefined): boolean {
  const body = text(value);
  if (!body) return false;
  if (/https?:\/\//i.test(body) || /\bsource\s*:/i.test(body)) return true;
  const cues = [/[¥$]\s?\d/, /\b\d{1,2}[:.]\d{2}\b/, /\badmission\b/i, /\bhours?\b/i, /\bopen(?:s|ing)?\b/i];
  return cues.filter((re) => re.test(body)).length >= 2;
}

export function bentoHook(item: FeedItem): string | null {
  const data = record(item.data);
  // H4: the approved, authored line is the hook; the old first-match chain is the fallback.
  const authored = text(data.hook);
  if (authored) return authored;
  let fallback: string | null = null;
  switch (item.kind) {
    case "loose-gem": {
      const bestFor = list(data.bestFor);
      fallback = bestFor.length > 0 ? `Good for ${bestFor[0]}` : bentoFirstSentence(data.whyLocalsLoveIt || data.description);
      break;
    }
    case "event":
      fallback = bentoFirstSentence(data.description);
      break;
    case "vendor-service":
    case "supply-hotel":
    case "supply-activity":
      fallback = text(data.tagline) || text(data.shortDescription) || bentoFirstSentence(data.description);
      break;
    case "package":
      fallback = text(data.subtitle) || text(data.summary) || bentoFirstSentence(data.description);
      break;
    case "expert":
    case "lead-expert":
      fallback = text(data.headline) || bentoFirstSentence(data.bio);
      break;
    case "recommendation": {
      // The engine candidate may sit under `candidate`; its tagline is the card's old one-liner.
      const src = record(data.candidate && typeof data.candidate === "object" ? data.candidate : data);
      fallback = bentoFirstSentence(src.tagline) || bentoFirstSentence(src.reason);
      break;
    }
    default:
      fallback = null;
  }
  // A fallback that reads like a raw facts line (hours, prices, a source URL) is not copy.
  return isRawFactLine(fallback) ? null : fallback;
}

/** E125: "Shared by {name}, local expert" for an event a local expert posted. Name and handle only. */
export function bentoSharedBy(item: FeedItem): BentoMetaPart | null {
  if (item.kind !== "event") return null;
  const credit = record(record(item.data).sharedBy);
  const name = text(credit.name);
  if (!name) return null;
  const handle = text(credit.handle);
  return { text: `Shared by ${name}, local expert`, href: handle ? `/s/${encodeURIComponent(handle)}` : null };
}

/** A3: exactly one meta line, or none. */
export function bentoMeta(item: FeedItem, city?: string | null, timeZone?: string | null): BentoMetaPart[] {
  const data = record(item.data);
  switch (item.kind) {
    case "loose-gem": {
      const curator = gemCuratorShortName(data);
      return curator ? [{ text: `curated by ${curator}` }] : [];
    }
    case "event": {
      const parts: BentoMetaPart[] = [];
      const when = eventWhenText({
        firstDate: data.date ?? data.firstDate,
        lastDate: data.lastDate ?? data.endDate ?? data.date ?? data.firstDate,
        city: city ?? data.city ?? data.eventCity,
        timeZone,
      });
      if (when) parts.push({ text: when });
      const venue = text(data.venueName);
      // Migration 487: the venue name opens its page only when the feed says the event is tied to a live venue.
      const venuePath = eventVenuePage(data)?.path ?? null;
      if (venue) parts.push(venuePath ? { text: venue, href: venuePath, underline: true } : { text: venue });
      else {
        const price = eventPriceFragment(data);
        if (price) parts.push({ text: price });
      }
      return parts;
    }
    case "vendor-service":
    case "supply-hotel":
    case "supply-activity": {
      const parts: BentoMetaPart[] = [];
      const duration = compactDuration(data.durationMinutes);
      if (duration) parts.push({ text: duration });
      const source = compactSource(data);
      if (source) parts.push({ text: source.label, href: source.href });
      return parts;
    }
    case "package": {
      const days = Number(data.durationDays ?? data.days ?? data.nights);
      return Number.isFinite(days) && days > 0 ? [{ text: `${days} days` }] : [];
    }
    case "expert":
    case "lead-expert": {
      const count = Number(data.reviewCount ?? data.reviewsCount);
      const rating = Number(data.averageRating ?? data.rating);
      return Number.isFinite(count) && count > 0 && Number.isFinite(rating)
        ? [{ text: `\u2605 ${rating} (${count})` }]
        : [];
    }
    default:
      return [];
  }
}

/** A4: the price pill. D2: any real price on the item, in the existing chip format. */
export function bentoPrice(item: FeedItem): string | null {
  const data = record(item.data);
  // A local expert's event carries a ready price line in the city's currency; it is shown as written.
  if (item.kind === "event" && text(data.priceLine)) return text(data.priceLine);
  if (item.kind === "vendor-service" || item.kind === "package") {
    const servicePrice = servicePriceDisplay(data.price);
    if (servicePrice) return servicePrice;
  }
  const numeric = Number(data.price ?? data.ticketPrice ?? data.minPrice);
  if (Number.isFinite(numeric) && numeric > 0) return servicePriceDisplay(numeric);
  // Places carry admission prose and events may carry a range; take the first real money token,
  // never invent one and never show the whole sentence in a chip.
  const value = firstText(data.admission ?? data.priceRange ?? data.ticketPriceRange);
  const match = /([$€£¥])\s?(\d[\d,]*(?:\.\d+)?)/.exec(value);
  return match ? `${match[1]}${match[2]}` : null;
}

function firstText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** A5: the marks that qualify what the front shows, and nothing else. */
export function bentoFront(item: FeedItem, opts: { shownPhotoUrl?: string | null; purchasesAllowed?: boolean; city?: string | null; timeZone?: string | null } = {}): BentoFront {
  const data = record(item.data);
  const shownPhotoUrl = opts.shownPhotoUrl ?? null;
  return {
    badge: bentoBadge(item),
    hook: bentoHook(item),
    meta: bentoMeta(item, opts.city, opts.timeZone),
    price: bentoPrice(item),
    sharedBy: bentoSharedBy(item),
    referencePhoto: Boolean(shownPhotoUrl && isReferencePhoto({ url: shownPhotoUrl })),
    featured: item.kind === "vendor-service" && data.isFeatured === true,
    commissionNote:
      item.kind === "event" && partnerCommissionShown(Boolean(text(data.bookingToken)), opts.purchasesAllowed === true)
        ? PARTNER_COMMISSION_NOTE
        : null,
  };
}

/** B5: the gem's Hours / Admission / Good for rows. A row is omitted when its value is empty. */
export function gemDetailsFacts(gem: any): DetailsFact[] {
  const data = record(gem);
  const line = composeGemFactLine({
    hours: data.hours,
    admission: data.admission,
    sourceUrl: data.sourceUrl,
    factCheckedOn: data.factCheckedOn,
  });
  let host = "";
  try {
    host = data.sourceUrl ? new URL(String(data.sourceUrl)).host : "";
  } catch {
    host = "";
  }
  const source = [host, line?.checkedLabel ? `Checked ${line.checkedLabel}` : ""].filter(Boolean).join(" \u00B7 ");
  const facts: DetailsFact[] = [];
  if (text(data.hours)) facts.push({ label: "Hours", value: String(data.hours).trim(), source });
  if (text(data.admission)) facts.push({ label: "Admission", value: String(data.admission).trim(), source });
  const best = list(data.bestFor);
  if (best.length > 0) facts.push({ label: "Good for", value: best.join(", "), source: "" });
  return facts;
}

/** B5: the service's Duration / Price / Featured rows. */
export function serviceDetailsFacts(service: any): DetailsFact[] {
  const data = record(service);
  const facts: DetailsFact[] = [];
  const duration = compactDuration(data.durationMinutes);
  if (duration) facts.push({ label: "Duration", value: duration, source: "" });
  const price = servicePriceDisplay(data.price);
  if (price) facts.push({ label: "Price", value: price, source: "" });
  if (data.isFeatured === true) facts.push({ label: "Featured", value: "Yes", source: "" });
  return facts;
}
