/**
 * How the planning board words a stop's live source details (`@shared/stop-source-details`, carried on the plan read
 * as `stop.sourceDetails`). Pure: the row thumbnail, the stop sheet and the lightbox all read these, so the words and
 * the "is this photo usable" answer have one home.
 *
 * Leon, Dec 11 2026: the stop sheet shows our own Details link, the price, the hours and whether pickup or transport
 * is included. External and partner links stay off; none is carried on the plan read at all.
 */
import type { StopSourceDetails, StopSourcePrice, StopSourceTransport } from "@shared/stop-source-details";
import { isPhotoUsable, licenceUrlFor, type DetailsPhoto } from "@/lib/details";
import { compactCredit } from "@/lib/gem-photo-credit";
import { offeringPriceLabel } from "@/lib/expert-door";
import { formatMinutes } from "@/lib/service-good-to-know";

/** Every word the stop sheet adds. New ones are in WORDING-PROPOSALS.md as UNAPPROVED. */
export const STOP_SOURCE_COPY = {
  hoursLabel: "Hours",
  hoursNotChecked: "Hours not checked yet",
  priceLabel: "Price",
  transportLabel: "Pickup and transport",
  durationLabel: "Duration",
  aboutLabel: "About",
  viewDetails: "View details",
  viewPhoto: "View photo",
  closePhoto: "Close",
  transportIncluded: "Transport included",
  transportNotIncluded: "Transport not included",
} as const;

const PICKUP_TYPE: Record<NonNullable<StopSourceTransport["pickupType"]>, string> = {
  hotel: "Hotel pickup",
  station: "Station pickup",
  meeting_point: "Meeting point",
  shuttle: "Shuttle",
};

export function stopSourceOf(stop: any): StopSourceDetails | null {
  const d = stop?.sourceDetails;
  return d && typeof d === "object" && typeof d.kind === "string" ? (d as StopSourceDetails) : null;
}

/**
 * The stop's cover as the Details credit line reads it, or null. Licensed only: ours, or a photo whose stored credit
 * yields an author AND a licence. A gem's credit string is read by the one parser the gem card uses.
 */
export function stopCoverPhoto(stop: any): DetailsPhoto | null {
  const p = stopSourceOf(stop)?.photo;
  if (!p?.url) return null;
  let photo: DetailsPhoto;
  if (p.source === "ours") photo = { url: p.url, source: "ours", creditRequired: false };
  else if (p.credit) {
    const c = compactCredit(p.credit);
    if (!c) return null;
    photo = { url: p.url, author: c.who, licence: c.licence, sourceUrl: c.sourceUrl, licenceUrl: c.licenceUrl };
  } else {
    photo = { url: p.url, author: p.author ?? null, licence: p.licence ?? null, sourceUrl: p.sourceUrl ?? null, licenceUrl: p.licenceUrl ?? licenceUrlFor(p.licence) };
  }
  return isPhotoUsable(photo) ? photo : null;
}

function money(amount: number, currency: string): string {
  if (currency === "USD") return offeringPriceLabel(String(amount), true);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${Math.round(amount).toLocaleString("en-US")} ${currency}`;
  }
}

/** "$80", "From $80", "By quote", "$$", or "" when the source states no price. */
export function stopPriceLabel(price: StopSourcePrice | null | undefined): string {
  if (!price) return "";
  if (price.kind === "quote") return "By quote";
  if (price.kind === "band") return price.label;
  const label = money(price.amount, price.currency);
  return price.from ? `From ${label}` : label;
}

/** The pickup and transport lines, most general first. Empty when the listing states nothing. */
export function stopTransportLines(t: StopSourceTransport | null | undefined): string[] {
  if (!t) return [];
  const out: string[] = [];
  if (t.state === "included") out.push(STOP_SOURCE_COPY.transportIncluded);
  if (t.state === "not_included") out.push(STOP_SOURCE_COPY.transportNotIncluded);
  if (t.pickupType && t.pickupPlace) out.push(`${PICKUP_TYPE[t.pickupType]}: ${t.pickupPlace}`);
  else if (t.pickupType) out.push(PICKUP_TYPE[t.pickupType]);
  else if (t.pickupPlace) out.push(`Pickup: ${t.pickupPlace}`);
  // The meeting point is said once: not again when the pickup line already names the same place.
  if (t.meetingPoint && t.meetingPoint !== t.pickupPlace) out.push(`Meet at: ${t.meetingPoint}`);
  if (t.dropOffPoint) out.push(`Drop-off: ${t.dropOffPoint}`);
  if (t.note) out.push(t.note);
  return out;
}

export function stopDurationLabel(d: StopSourceDetails | null | undefined): string {
  if (!d) return "";
  if (typeof d.durationMinutes === "number" && d.durationMinutes > 0) return formatMinutes(Math.round(d.durationMinutes));
  return (d.durationText ?? "").trim();
}

/** Our own Details page for the stop, or null. Only a same-site path is ever returned. */
export function stopDetailsPath(stop: any): string | null {
  const path = stopSourceOf(stop)?.detailsPath;
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? path : null;
}

/** True when the stored facts carry no hours line, so the sheet says "Hours not checked yet". */
export function hoursNotChecked(factLines: ReadonlyArray<{ label: string }>): boolean {
  return !factLines.some((f) => f.label === STOP_SOURCE_COPY.hoursLabel);
}
