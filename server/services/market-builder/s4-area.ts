/** P5 S4: deterministic area assignment; classify proposals never auto-assign. */
export interface GeoPoint { lat: number | null; lng: number | null }
export interface Centroid { slug: string; lat: number; lng: number; radiusKm: number }

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (v: number) => (v * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

export function assignArea(point: GeoPoint, centroids: readonly Centroid[], citySlug: string, method: "source" | "geocode" = "source"): { areaSlug: string; areaMethod: "source" | "geocode" | "fallback"; areaDistanceM: number | null; match: "matched" | "ambiguous" | "unmatched" } {
  if (point.lat == null || point.lng == null) return { areaSlug: `more-in-${citySlug}`, areaMethod: "fallback", areaDistanceM: null, match: "unmatched" };
  const ranked = centroids.map((c) => ({ c, d: distanceMeters({ lat: point.lat!, lng: point.lng! }, c) })).sort((a, b) => a.d - b.d);
  if (ranked.length === 0) return { areaSlug: `more-in-${citySlug}`, areaMethod: "fallback", areaDistanceM: null, match: "unmatched" };
  const best = ranked[0];
  const tied = ranked.filter((r) => Math.abs(r.d - best.d) < 1);
  if (tied.length > 1) return { areaSlug: `more-in-${citySlug}`, areaMethod: "fallback", areaDistanceM: best.d, match: "ambiguous" };
  if (best.d > best.c.radiusKm * 1000) return { areaSlug: `more-in-${citySlug}`, areaMethod: "fallback", areaDistanceM: best.d, match: "unmatched" };
  return { areaSlug: best.c.slug, areaMethod: method, areaDistanceM: best.d, match: "matched" };
}
