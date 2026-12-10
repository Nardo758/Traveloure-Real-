/**
 * A gem's map point (owner ruling, Dec 10 2026: a gem gets the same pins-only map an event does, with no address and no
 * map link).
 *
 * The public teaser projection deliberately carries NO coordinates (`shared/gem-teaser.ts` ruling 3, which also ships
 * `located` as "whether the gem has a point, never the point"). The gem LIST therefore appends the point itself, beside
 * the derived `bookability`, and only when the row holds a usable pair:
 *
 *   blank or missing  -> no point (the gem's Details draws no map block)
 *   out of range      -> no point (never a guess)
 *   (0, 0)            -> no point (an unset pair, not the Atlantic)
 *
 * Numbers come off `decimal` columns, which arrive as strings, so both shapes are read. The teaser's key set is NOT
 * touched: this is a field the list read adds, not a widening of the ruled projection.
 */

export type GemMapPoint = { lat: number; lng: number };

/** The row's point, or null. Never a fabricated coordinate. */
export function gemMapPoint(row: {
  latitude?: unknown;
  longitude?: unknown;
} | null | undefined): GemMapPoint | null {
  if (!row) return null;
  const toNumber = (value: unknown): number | null => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  };
  const lat = toNumber(row.latitude);
  const lng = toNumber(row.longitude);
  if (lat === null || lng === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}
