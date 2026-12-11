/**
 * Idea 15 (approved Dec 10): one booking count per plan, for the list of plans.
 *
 * The PURE half. A stop is "to book" by the same rule the board's readiness line uses
 * (`client/src/lib/r3-readiness.ts` bookingStateFor): it is bookable (a platform service, or a partner
 * product the agent can book), it has no booking that counts as booked, and the traveler has no live
 * quote on it. Ideas (no day) and the stay are never counted.
 */
import { itemBookingStatusEntry } from "./booking-visibility";
import { quoteLifecycle } from "./service-quotes";

export interface ToBookItem {
  id: string;
  dayNumber: number | null | undefined;
  itemType: string | null | undefined;
  providerServiceId: string | null | undefined;
  /** True only when the item's partner product is one the agent can book and it has a link. */
  partnerBookable: boolean;
  /** The linked booking's status, when the item has a linked booking. */
  bookingStatus: string | null | undefined;
}

export interface ToBookQuote {
  itineraryItemId: string | null | undefined;
  status: string | null | undefined;
  expiresAt: Date | string | null | undefined;
}

export interface PlanToBook {
  /** Stops in a day that can be booked at all. */
  bookable: number;
  /** Of those, the ones still to book. */
  toBook: number;
}

export function planToBook(items: readonly ToBookItem[], quotes: readonly ToBookQuote[], now: Date = new Date()): PlanToBook {
  const live = new Set<string>();
  for (const q of quotes) {
    if (!q?.itineraryItemId) continue;
    const lifecycle = quoteLifecycle({ status: q.status, expiresAt: q.expiresAt }, now);
    if (lifecycle === "requested" || lifecycle === "quoted") live.add(String(q.itineraryItemId));
  }
  let bookable = 0;
  let toBook = 0;
  for (const item of items) {
    if (item.dayNumber == null) continue;
    if (item.itemType === "accommodation") continue;
    if (!item.providerServiceId && !item.partnerBookable) continue;
    bookable += 1;
    if (item.bookingStatus && itemBookingStatusEntry(item.bookingStatus).countsAsBooked) continue;
    if (live.has(String(item.id))) continue;
    toBook += 1;
  }
  return { bookable, toBook };
}

/** The list row's words: "{n} to book", "All booked" when every bookable stop is booked, nothing otherwise. */
export function planToBookLabel(counts: PlanToBook | null | undefined): string | null {
  if (!counts) return null;
  if (counts.toBook > 0) return `${counts.toBook} to book`;
  if (counts.bookable > 0) return "All booked";
  return null;
}
