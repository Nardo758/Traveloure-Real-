/**
 * Idea 15: the booking count on each row of the plan list. One batch read for all of the caller's
 * plans; the rule itself is `planToBook` (shared/plan-to-book.ts). A failed read leaves the key off
 * the row, so the list shows nothing rather than a guessed number.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { itineraryItems, serviceBookings, serviceQuotes } from "@shared/schema";
import { planToBook, type PlanToBook, type ToBookItem, type ToBookQuote } from "@shared/plan-to-book";
import { logger } from "../infrastructure";

export async function toBookCountsForTrips(tripIds: readonly string[]): Promise<Map<string, PlanToBook>> {
  const out = new Map<string, PlanToBook>();
  const ids = Array.from(new Set(tripIds.filter(Boolean)));
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      id: itineraryItems.id,
      tripId: itineraryItems.tripId,
      dayNumber: itineraryItems.dayNumber,
      itemType: itineraryItems.itemType,
      providerServiceId: itineraryItems.providerServiceId,
      affiliateProductId: itineraryItems.affiliateProductId,
      bookingId: itineraryItems.bookingId,
    })
    .from(itineraryItems)
    .where(and(inArray(itineraryItems.tripId, ids), isNotNull(itineraryItems.dayNumber)));
  if (rows.length === 0) {
    for (const id of ids) out.set(id, { bookable: 0, toBook: 0 });
    return out;
  }
  const bookingIds = Array.from(new Set(rows.map((r) => r.bookingId).filter((v): v is string => !!v)));
  const productIds = Array.from(new Set(rows.map((r) => r.affiliateProductId).filter((v): v is string => !!v)));
  const itemIds = rows.map((r) => r.id);
  const [bookings, products, quotes] = await Promise.all([
    bookingIds.length
      ? db.select({ id: serviceBookings.id, status: serviceBookings.status }).from(serviceBookings).where(inArray(serviceBookings.id, bookingIds))
      : Promise.resolve([] as Array<{ id: string; status: string | null }>),
    productIds.length
      ? import("./affiliate-grounding.service").then((m) => m.getAffiliateProductsByIds(productIds))
      : Promise.resolve(new Map<string, any>()),
    db
      .select({ itineraryItemId: serviceQuotes.itineraryItemId, status: serviceQuotes.status, expiresAt: serviceQuotes.expiresAt })
      .from(serviceQuotes)
      .where(inArray(serviceQuotes.itineraryItemId, itemIds)),
  ]);
  const statusById = new Map(bookings.map((b) => [b.id, b.status]));
  const byTrip = new Map<string, ToBookItem[]>();
  for (const r of rows) {
    const product = r.affiliateProductId ? products.get(r.affiliateProductId) : null;
    const list = byTrip.get(r.tripId) ?? [];
    list.push({
      id: r.id,
      dayNumber: r.dayNumber,
      itemType: r.itemType,
      providerServiceId: r.providerServiceId,
      partnerBookable: !!(product && product.bookingType === "affiliate_bookable" && product.affiliateUrl),
      bookingStatus: r.bookingId ? statusById.get(r.bookingId) ?? null : null,
    });
    byTrip.set(r.tripId, list);
  }
  const itemIdSet = (list: ToBookItem[]) => new Set(list.map((i) => i.id));
  for (const id of ids) {
    const list = byTrip.get(id) ?? [];
    const mine = itemIdSet(list);
    out.set(id, planToBook(list, (quotes as ToBookQuote[]).filter((q) => q.itineraryItemId && mine.has(String(q.itineraryItemId)))));
  }
  return out;
}

/** `/api/trips` rows with `toBook` added. The key is left off every row when the read fails. */
export async function withToBookCounts<T extends { id: string }>(rows: T[]): Promise<Array<T & { toBook?: PlanToBook }>> {
  try {
    const counts = await toBookCountsForTrips(rows.map((r) => r.id));
    return rows.map((r) => (counts.has(r.id) ? { ...r, toBook: counts.get(r.id)! } : r));
  } catch (err) {
    logger.warn(`[plan-to-book] counts unavailable: ${(err as any)?.code ?? (err as Error)?.name ?? "unknown"}`);
    return rows;
  }
}
