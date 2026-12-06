/** Server-side market timezone: market_profiles first, static map second, UTC last. 60s cache. */
import { eq } from "drizzle-orm";
import { localDate } from "@shared/city-events";
import { MARKET_TIMEZONES } from "@shared/market-today";
import { db } from "../db";
import { marketProfiles } from "@shared/schema";

const cache = new Map<string, { zone: string; expiresAt: number }>();
const TTL_MS = 60_000;

export function invalidateMarketTimeZoneCache(marketKey?: string | null): void {
  if (!marketKey) cache.clear();
  else cache.delete(marketKey.trim().toLowerCase());
}

export async function marketTimeZoneFor(marketKey: string | null | undefined, now: number = Date.now()): Promise<string> {
  const key = (marketKey ?? "").trim().toLowerCase();
  if (!key) return "UTC";
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.zone;
  const [profile] = await db.select({ zone: marketProfiles.timeZone }).from(marketProfiles)
    .where(eq(marketProfiles.marketSlug, key)).limit(1);
  const zone = profile?.zone ?? MARKET_TIMEZONES[key] ?? "UTC";
  cache.set(key, { zone, expiresAt: now + TTL_MS });
  return zone;
}

export async function marketTodayFor(marketKey: string | null | undefined, now: Date = new Date()): Promise<string> {
  return localDate(now, await marketTimeZoneFor(marketKey, now.getTime()));
}
