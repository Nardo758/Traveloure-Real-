/**
 * Place photos (R-aq; step 6 — ledger `2026-10-04-step6-trip-card`). The I/O behind the pure order in
 * `@shared/place-photos`: our listing image → Wikimedia Commons (cached in `place_photos`, migration
 * 346) → none. This file is the ONE reader/writer of `place_photos`.
 *
 * GOOGLE IS HARD-BLOCKED (Leon, Dec 9 2026): no Google Place Photo `photoUri` may reach a response or
 * the DB, whatever `PLACE_PHOTOS_DAILY_CAP` / `PLACE_FACTS_PLACES_ENABLED` / key flags say. The
 * resolver's Google hooks return null/false and any legacy `google_live` row is ignored on read.
 */
import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { apiUsageLogs, placePhotos } from "@shared/schema";
import {
  photoCacheKey,
  resolvePlacePhoto,
  type CommonsCandidate,
  type PhotoPlace,
  type PhotoResolveDeps,
  type PhotoView,
} from "@shared/place-photos";
import { PLACE_PHOTO_ENDPOINT } from "./place-photos-google";
import { blockFor, photoBlocks } from "./place-photo-blocks.service";
import {
  WIKIMEDIA_USER_AGENT,
  placePhotosCostCents,
  placePhotosRecheckDays,
  placePhotosWikimediaEnabled,
} from "../config/place-photos.config";
import { photoRowCredited } from "./place-photos-credit";

type Fetch = typeof fetch;

/** Commons files near the point (geosearch, file namespace) with their licence metadata. */
export async function commonsNear(p: PhotoPlace, fetchImpl: Fetch = fetch): Promise<CommonsCandidate[] | null> {
  if (p.lat == null || p.lng == null) return null;
  const url =
    "https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2" +
    `&generator=geosearch&ggscoord=${p.lat}%7C${p.lng}&ggsradius=250&ggslimit=20&ggsnamespace=6` +
    "&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiurlwidth=800";
  const res = await fetchImpl(url, { headers: { "User-Agent": WIKIMEDIA_USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  const body: any = await res.json();
  const pages: any[] = Array.isArray(body?.query?.pages) ? body.query.pages : [];
  return pages
    .map((pg): CommonsCandidate | null => {
      const ii = Array.isArray(pg?.imageinfo) ? pg.imageinfo[0] : null;
      if (!ii) return null;
      const meta = ii.extmetadata ?? {};
      return {
        title: String(pg.title ?? ""),
        url: String(ii.thumburl ?? ii.url ?? ""),
        descriptionUrl: ii.descriptionurl ?? null,
        licence: meta?.LicenseShortName?.value ?? null,
        artist: meta?.Artist?.value ?? null,
        distanceM: Array.isArray(pg.coordinates) && pg.coordinates[0]?.dist != null ? Number(pg.coordinates[0].dist) : null,
      };
    })
    .filter((c): c is CommonsCandidate => !!c && !!c.url);
}

/** The cost row for one Place Photo request — the flight/Places pattern (one source for spend and cap). */
export async function logPlacePhotoUsage(r: { success: boolean; ms: number }): Promise<void> {
  try {
    await db.insert(apiUsageLogs).values({
      provider: "google_places",
      endpoint: PLACE_PHOTO_ENDPOINT,
      operation: "get",
      requestCount: 1,
      estimatedCostCents: Math.round(placePhotosCostCents()),
      costPerCallCents: Math.round(placePhotosCostCents()),
      responseTimeMs: r.ms,
      success: r.success,
      resultCount: r.success ? 1 : 0,
      metadata: {},
    } as any);
  } catch (err: any) {
    console.error("[place-photos] cost row not written:", err?.message ?? err);
  }
}

export const defaultPhotoDeps: PhotoResolveDeps = {
  async cacheGet(key) {
    // V31: cover first (position 0), then the numbered rows, then the unordered ones; at most 8 per item.
    const [row] = await db
      .select()
      .from(placePhotos)
      .where(eq(placePhotos.placeId, key))
      .orderBy(sql`${placePhotos.position} ASC NULLS LAST`, sql`${placePhotos.createdAt} DESC NULLS LAST`)
      .limit(1);
    if (!row) return undefined;
    // A legacy Google row can never be served, even if one exists in the table.
    if (row.source === "google_live") return null;
    const fresh = row.checkedAt && Date.now() - row.checkedAt.getTime() < placePhotosRecheckDays() * 86400_000;
    if (!fresh) return undefined;
    if (!row.urlOrAsset) return null;
    return {
      source: row.source === "ours" ? "ours" : "wikimedia",
      url: row.urlOrAsset,
      licence: row.licence,
      attribution: row.attribution ?? "Wikimedia Commons",
      sourceUrl: null,
    };
  },
  async cacheSet(key, photo) {
    // A Google photo is never stored (R-aq): only a Commons answer — or a remembered miss — is.
    if (photo && photo.source === "google_live") return;
    const now = new Date();
    await db.insert(placePhotos).values({
      id: crypto.randomUUID(),
      placeId: key,
      source: "wikimedia",
      urlOrAsset: photo?.url ?? null,
      licence: photo?.licence ?? null,
      attribution: photo?.attribution ?? null,
      checkedAt: now,
      createdAt: now,
    });
  },
  commons: (p) => commonsNear(p),
  /** Hard block: no Google Place Photo can be resolved, whatever the flags say. */
  googleLive: async () => null,
  googleAllowed: async () => false,
  wikimediaEnabled: placePhotosWikimediaEnabled,
};

/** The same order as the cover read, up to V31's cap of 8. One item at a time; no item-type column (Step 0 ruling 3). */
export const PLACE_PHOTOS_MAX = 8;



export async function placePhotosFor(
  key: string,
  limit: number = PLACE_PHOTOS_MAX,
): Promise<
  Array<{ url: string; source: string; licence: string | null; attribution: string | null; checkedAt: Date | null }>
> {
  const rows = await db
    .select()
    .from(placePhotos)
    .where(eq(placePhotos.placeId, key))
    .orderBy(sql`${placePhotos.position} ASC NULLS LAST`, sql`${placePhotos.createdAt} DESC NULLS LAST`)
    .limit(Math.max(1, Math.min(PLACE_PHOTOS_MAX, limit)));
  return rows
    .filter((row) => !!row.urlOrAsset)
    // Hard block: Google photos are never returned, even from a legacy row.
    .filter((row) => row.source !== "google_live")
    // D1's rule, tightened by Leon (Nov 27 2026): a credit needs an AUTHOR **and** a LICENCE, so a third-party row
    // carrying only one of them is dropped rather than rendered as "Photo: Wikimedia Commons".
    .filter((row) => row.source === "ours" || photoRowCredited(row))
    .map((row) => ({
      url: row.urlOrAsset as string,
      source: row.source,
      licence: row.licence,
      attribution: row.attribution,
      checkedAt: row.checkedAt,
    }));
}

export { photoCacheKey };

/** Resolve photos for several places at once (sequential — Commons asks for politeness). */
export async function photosFor(places: Array<{ id: string } & PhotoPlace>, deps: PhotoResolveDeps = defaultPhotoDeps): Promise<Record<string, PhotoView | null>> {
  const out: Record<string, PhotoView | null> = {};
  // CS-1 item 1: a place under a no_photos block shows no photo at all — not ours, not Commons, not Google — and
  // nothing is resolved (or cached) for it. A block list that cannot be read hides nothing it does not know about;
  // the read fails rather than guessing (§13).
  const blocks = await photoBlocks();
  for (const p of places) {
    const blocked = blockFor(blocks, { placeIds: [p.placeId, p.itemPlaceId], names: [p.name, ...(p.otherNames ?? [])], city: p.city ?? null });
    out[p.id] = blocked ? null : await resolvePlacePhoto(p, deps);
  }
  return out;
}
