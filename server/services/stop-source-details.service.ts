/**
 * The database half of a plan stop's live source details (`@shared/stop-source-details`): one fetcher per source table,
 * each ONE `IN (...)` query for all of that kind's ids. The plan read calls `loadStopSourceDetails` once for the whole
 * plan, so the number of queries depends on how many KINDS the plan uses (at most seven), never on how many stops.
 *
 * It never fails the plan read: any error costs the details, and the stops render as they did before.
 *
 * Migration 482's four transport columns on `provider_services` are not on every database (and not in this branch's
 * schema), so they are read only when `information_schema` says they exist.
 */
import { inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../infrastructure/logger";
import { activityCache, affiliateProducts, cityEvents, feverEventCache, hotelCache, providerServices, travelPulseHiddenGems } from "@shared/schema";
import { resolveStopSourceDetails, type SourceRow, type StopSourceDetails, type StopSourceFetchers, type StopSourceRef } from "@shared/stop-source-details";
import { blockFor, photoBlocks } from "./place-photo-blocks.service";
import { affiliateProductNotPausedWhere } from "./partner-pause.service";

const byId = <T extends Record<string, unknown>>(rows: T[], key: keyof T): Map<string, SourceRow> => {
  const out = new Map<string, SourceRow>();
  for (const row of rows) out.set(String(row[key]), row as SourceRow);
  return out;
};

const TRANSPORT_482 = ["transport_state", "transport_pickup_type", "transport_note", "transport_pickup_place"] as const;
let transportColumns: { names: Set<string>; at: number } | null = null;

/** Which of migration 482's columns this database has. Asked at most once every ten minutes. */
async function transport482Columns(): Promise<Set<string>> {
  if (transportColumns && Date.now() - transportColumns.at < 600_000) return transportColumns.names;
  const res: any = await db.execute(sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'provider_services'
      AND column_name IN ('transport_state', 'transport_pickup_type', 'transport_note', 'transport_pickup_place')`);
  const names = new Set<string>(((res?.rows ?? res ?? []) as any[]).map((r) => String(r.column_name)));
  transportColumns = { names, at: Date.now() };
  return names;
}

async function listingTransport482(ids: string[]): Promise<Map<string, SourceRow>> {
  const have = await transport482Columns();
  if (TRANSPORT_482.some((c) => !have.has(c))) return new Map();
  const res: any = await db.execute(sql`
    SELECT id, transport_state, transport_pickup_type, transport_note, transport_pickup_place
    FROM provider_services WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  const out = new Map<string, SourceRow>();
  for (const r of ((res?.rows ?? res ?? []) as any[])) {
    out.set(String(r.id), {
      transportState: r.transport_state,
      transportPickupType: r.transport_pickup_type,
      transportNote: r.transport_note,
      transportPickupPlace: r.transport_pickup_place,
    });
  }
  return out;
}

export const stopSourceFetchers: StopSourceFetchers = {
  async listing(ids) {
    const rows = await db
      .select({
        id: providerServices.id,
        status: providerServices.status,
        approvalStatus: providerServices.approvalStatus,
        serviceName: providerServices.serviceName,
        serviceImage: providerServices.serviceImage,
        description: providerServices.description,
        shortDescription: providerServices.shortDescription,
        durationMinutes: providerServices.durationMinutes,
        price: providerServices.price,
        priceType: providerServices.priceType,
        showPrice: providerServices.showPrice,
        transportProvided: providerServices.transportProvided,
        pickupAvailable: providerServices.pickupAvailable,
        pickupAddress: providerServices.pickupAddress,
        meetingPoint: providerServices.meetingPoint,
        dropOffPoint: providerServices.dropOffPoint,
      })
      .from(providerServices)
      .where(inArray(providerServices.id, ids));
    const out = byId(rows, "id");
    // The stated transport answer, where this database has the columns. A failed read leaves the older fields.
    const stated = await listingTransport482(ids).catch(() => new Map<string, SourceRow>());
    stated.forEach((extra, id) => {
      const row = out.get(id);
      if (row) Object.assign(row, extra);
    });
    return out;
  },
  async affiliate_product(ids) {
    const rows = await db
      .select({
        id: affiliateProducts.id,
        // A paused partner's product reads as inactive: no details for it.
        isActive: sql<boolean>`(${affiliateProducts.isActive} IS NOT FALSE AND ${affiliateProductNotPausedWhere()})`,
        editorialDescription: affiliateProducts.editorialDescription,
        duration: affiliateProducts.duration,
        price: affiliateProducts.price,
        currency: affiliateProducts.currency,
      })
      .from(affiliateProducts)
      .where(inArray(affiliateProducts.id, ids));
    return byId(rows, "id");
  },
  async gem(ids) {
    const rows = await db
      .select({
        id: travelPulseHiddenGems.id,
        placeName: travelPulseHiddenGems.placeName,
        city: travelPulseHiddenGems.city,
        hiddenAt: travelPulseHiddenGems.hiddenAt,
        description: travelPulseHiddenGems.description,
        descriptionHiddenAt: travelPulseHiddenGems.descriptionHiddenAt,
        priceRange: travelPulseHiddenGems.priceRange,
        imageUrl: travelPulseHiddenGems.imageUrl,
        imageCredit: travelPulseHiddenGems.imageCredit,
      })
      .from(travelPulseHiddenGems)
      .where(inArray(travelPulseHiddenGems.id, ids));
    return byId(rows, "id");
  },
  async event(ids) {
    const rows = await db
      .select({
        eventId: feverEventCache.eventId,
        editorialDescription: feverEventCache.editorialDescription,
        minPrice: feverEventCache.minPrice,
        maxPrice: feverEventCache.maxPrice,
        currency: feverEventCache.currency,
      })
      .from(feverEventCache)
      .where(inArray(feverEventCache.eventId, ids));
    return byId(rows, "eventId");
  },
  async city_event(ids) {
    const rows = await db
      .select({
        sourceId: cityEvents.sourceId,
        title: cityEvents.title,
        city: cityEvents.city,
        withdrawnAt: cityEvents.withdrawnAt,
        imagePath: cityEvents.imagePath,
        imageAuthor: cityEvents.imageAuthor,
        imageAuthorUrl: cityEvents.imageAuthorUrl,
        imageLicense: cityEvents.imageLicense,
        imageSource: cityEvents.imageSource,
      })
      .from(cityEvents)
      .where(inArray(cityEvents.sourceId, ids));
    // Two sources sharing one source_id is not a row we can name (the save resolver's own rule): no details for it.
    const seen = new Map<string, number>();
    for (const r of rows) seen.set(r.sourceId, (seen.get(r.sourceId) ?? 0) + 1);
    return byId(rows.filter((r) => seen.get(r.sourceId) === 1), "sourceId");
  },
  async hotel(ids) {
    const rows = await db
      .select({ id: hotelCache.id, editorialDescription: hotelCache.editorialDescription })
      .from(hotelCache)
      .where(inArray(hotelCache.id, ids));
    return byId(rows, "id");
  },
  async activity(ids) {
    const rows = await db
      .select({
        id: activityCache.id,
        editorialDescription: activityCache.editorialDescription,
        durationMinutes: activityCache.durationMinutes,
        price: activityCache.price,
        currency: activityCache.currency,
      })
      .from(activityCache)
      .where(inArray(activityCache.id, ids));
    return byId(rows, "id");
  },
};

/**
 * Every stop's source details for one plan, keyed by item id. A stop with no source row has no key.
 * A place under a no-photos block keeps its details and loses its photo.
 */
export async function loadStopSourceDetails(
  items: ReadonlyArray<{ id: string; title?: string | null; providerServiceId?: string | null; affiliateProductId?: string | null; contentType?: string | null; contentId?: string | null }>,
  ctx: { city?: string | null } = {},
): Promise<Record<string, StopSourceDetails>> {
  try {
    const refs: StopSourceRef[] = items.map((i) => ({
      itemId: i.id,
      providerServiceId: i.providerServiceId ?? null,
      affiliateProductId: i.affiliateProductId ?? null,
      contentType: i.contentType ?? null,
      contentId: i.contentId ?? null,
    }));
    const details = await resolveStopSourceDetails(refs, stopSourceFetchers);
    const withPhoto = items.filter((i) => details[i.id]?.photo && details[i.id].photo!.source !== "ours");
    if (withPhoto.length) {
      // An unreadable block list hides every third-party photo rather than guessing that none is blocked.
      const blocks = await photoBlocks().catch(() => null);
      for (const i of withPhoto) {
        const city = (ctx.city ?? "").split(",")[0].trim() || null;
        if (!blocks || blockFor(blocks, { names: [i.title ?? null], city })) delete details[i.id].photo;
      }
    }
    return details;
  } catch (err: any) {
    logger.warn({ err: err?.message }, "stop source details: lookup failed (the plan renders without them)");
    return {};
  }
}
