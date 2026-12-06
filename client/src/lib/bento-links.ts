/**
 * Where a bento tile's Book action goes (batch 4).
 *
 * Book is UNCONDITIONAL on a tile: when the item carries its own booking link the action opens
 * that link; otherwise it opens the existing Booking Concierge rail with the item's own facts on
 * the query (`/services?serviceType=concierge`). That rail is the existing door — no new route is
 * minted here, and today it is a filtered listing, exactly like the event ticket button.
 */
import type { FeedItem } from "./feed-stream";

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? (value as Record<string, any>) : {};
}

const BOOKING_URL_FIELDS = [
  "ticketUrl",
  "bookingUrl",
  "bookingLink",
  "externalUrl",
  "platformBookingUrl",
] as const;

/** An absolute or in-app URL only: never a bare host, never an empty string. */
function usableUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (/^https?:\/\//i.test(url) || url.startsWith("/")) return url;
  return null;
}

/** The item's own booking link, when it has one. */
export function bentoBookingUrl(item: FeedItem | any): string | null {
  const data = record(item?.data);
  const candidate = record(data.candidate);
  for (const field of BOOKING_URL_FIELDS) {
    const url = usableUrl(data[field]) ?? usableUrl(candidate[field]);
    if (url) return url;
  }
  return null;
}

/** The Booking Concierge rail, carrying only what the tile actually knows about the item. */
export function bentoConciergeHref(input: {
  id?: string | null;
  title: string;
  city: string;
  area?: string | null;
  kind?: string | null;
}): string {
  const params = new URLSearchParams({
    serviceType: "concierge",
    item: input.title,
    itemCity: input.city,
  });
  if (input.area) params.set("itemArea", input.area);
  if (input.id) params.set("itemId", String(input.id));
  if (input.kind) params.set("itemKind", String(input.kind));
  return `/services?${params.toString()}`;
}
