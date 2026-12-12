/** P5 S1: pure area artifact construction from OSM geography and the centroid matcher. */
export interface AreaPoint { entityId: string; lat: number | null; lng: number | null }
export interface AreaCentroid { slug: string; osmNodeId: string; lat: number; lng: number; radiusKm?: number }
export interface AreaArtifact { kind: "area"; data: Record<string, unknown> }

export const AREA_STAGE = "area";

/** Classify every point against the nearest centroid using the caller's distance matcher. */
export function buildAreaArtifacts(
  points: readonly AreaPoint[],
  centroids: readonly AreaCentroid[],
  distanceKm: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number,
): AreaArtifact[] {
  return points.map((point) => {
    if (point.lat == null || point.lng == null || centroids.length === 0) {
      return { kind: "area", data: { entityId: point.entityId, match: "unmatched", areaSlug: null, osmNodeId: null, provenance: [] } };
    }
    const ranked = centroids
      .map((c) => ({ c, d: distanceKm({ lat: point.lat!, lng: point.lng! }, { lat: c.lat, lng: c.lng }) }))
      .sort((a, b) => a.d - b.d);
    const best = ranked[0];
    const tied = ranked.filter((r) => Math.abs(r.d - best.d) < 0.001);
    const area = tied.length > 1 ? null : best.c;
    return {
      kind: "area",
      data: {
        entityId: point.entityId,
        match: area ? "matched" : "ambiguous",
        areaSlug: area?.slug ?? null,
        osmNodeId: area?.osmNodeId ?? null,
        lat: area?.lat ?? null,
        lng: area?.lng ?? null,
        radiusKm: area?.radiusKm ?? 1.5,
        provenance: area ? [{ sourceType: "open_data", sourceId: area.osmNodeId, licence: "ODbL", licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/" }] : [],
      },
    };
  });
}
