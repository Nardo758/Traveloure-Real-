/**
 * The Details map block (owner ruling, Dec 10 2026). ONE thing: turn the coordinates a view ALREADY holds into a
 * `MapScene` the shared renderer can draw. Pure, no network, no geocoding, no fabrication.
 *
 * A pin is only ever a stored point:
 *   event      `city_events.venue_lat` / `venue_lng`
 *   service    `provider_services.latitude` / `longitude` (a blurred `locationApproximate` row is NOT a point)
 *   stay/act   the partner feed row's own latitude/longitude
 *   gem        the place row's coordinates, when it carries any
 * When a record holds none, this module returns null and the view draws NO map block at all: never an empty frame,
 * never a city-centre fallback.
 *
 * Two pins ONLY when the caller knows the item sits in the plan behind an earlier, located stop: the earlier stop is
 * pin 1 and the item is pin 2, in plan order. Pins only - the renderer draws no line, and this scene carries no
 * connector.
 */
import type { MapScene } from "./map-scene";

export type DetailsMapPoint = { id: string; name: string; lat: number; lng: number };

/** A finite, in-range coordinate or null. Strings from decimal columns are accepted, blanks are not. */
export function asCoord(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const toNumber = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).trim());
    return Number.isFinite(n) ? n : null;
  };
  const nLat = toNumber(lat);
  const nLng = toNumber(lng);
  if (nLat === null || nLng === null) return null;
  if (Math.abs(nLat) > 90 || Math.abs(nLng) > 180) return null;
  // (0,0) is the Atlantic, and in practice it is an unset pair rather than a place we hold.
  if (nLat === 0 && nLng === 0) return null;
  return { lat: nLat, lng: nLng };
}

/** The coordinate field names the app already stores, in the order a record is read. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["venueLat", "venueLng"],
  ["lat", "lng"],
  ["latitude", "longitude"],
  ["locationLat", "locationLng"],
  ["itemLat", "itemLng"],
  ["placeLat", "placeLng"],
];

/**
 * The item's own point, read off the record the view already has, or null. A row whose location is deliberately
 * approximate (`locationApproximate`) or that carries no pair yields null: a blurred point is not a location.
 */
export function detailsMapPoint(
  record: Record<string, unknown> | null | undefined,
  id: string,
  name: string,
): DetailsMapPoint | null {
  if (!record) return null;
  if (record.locationApproximate === true) return null;
  for (const [latKey, lngKey] of PAIRS) {
    const point = asCoord(record[latKey], record[lngKey]);
    if (point) return { id, name, ...point };
  }
  // A nested shape (a stored `location` / `coordinates` object) is read the same way, never assumed.
  for (const nestedKey of ["location", "coordinates", "geo"]) {
    const nested = record[nestedKey];
    if (nested && typeof nested === "object") {
      const point = asCoord((nested as Record<string, unknown>).lat, (nested as Record<string, unknown>).lng);
      if (point) return { id, name, ...point };
    }
  }
  return null;
}

/**
 * The plan's earlier located stop for this item: the item itself is matched by id against the plan's stop ids, and the
 * NEAREST PRECEDING located stop becomes pin 1. Null when the item is not in the plan, is the first located stop, or
 * nothing before it is located.
 */
export function earlierPlanStop(
  stops: ReadonlyArray<{ id: string; name: string; lat: unknown; lng: unknown }> | null | undefined,
  itemId: string,
): DetailsMapPoint | null {
  if (!stops || stops.length === 0) return null;
  const index = stops.findIndex((s) => String(s.id) === String(itemId));
  if (index <= 0) return null;
  for (let i = index - 1; i >= 0; i--) {
    const stop = stops[i];
    const point = asCoord(stop.lat, stop.lng);
    if (point) return { id: String(stop.id), name: String(stop.name ?? ""), ...point };
  }
  return null;
}

/** The previous stop's NAME as the view draws it in "From your last stop", or null when the row does not show. */
export function lastStopNameOf(record: Record<string, unknown> | null | undefined): string | null {
  if (!record) return null;
  for (const key of ["lastStopName", "lastStop"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/**
 * The earlier stop the map may pin, resolved from what the view ALREADY holds: the row's own "From your last stop" name,
 * matched against the plan's stops. This is the missing link that made the row show while only one pin drew — the row
 * carries a NAME and MINUTES, never a coordinate.
 *
 *   · the named stop is in the plan and located -> pin 1 (the item is pin 2)
 *   · the named stop is in the plan but unlocated -> null: one pin, never a guess
 *   · the name is not in the plan at all -> fall back to the nearest preceding located stop for the item, if any
 *   · no name and no plan -> null
 */
export function earlierStopFromRow(
  record: Record<string, unknown> | null | undefined,
  planStops: ReadonlyArray<{ id: string; name: string; lat: unknown; lng: unknown }> | null | undefined,
  itemId: string,
): DetailsMapPoint | null {
  if (!planStops || planStops.length === 0) return null;
  const name = lastStopNameOf(record);
  if (name) {
    const key = name.toLowerCase();
    const match = planStops.find((s) => String(s.name ?? "").trim().toLowerCase() === key);
    if (match) {
      const point = asCoord(match.lat, match.lng);
      return point ? { id: String(match.id), name: String(match.name ?? name), ...point } : null;
    }
  }
  return earlierPlanStop(planStops, itemId);
}


/**
 * The scene, or null when there is nothing to draw. No connector and no anchor: a Details map is pins only, and a
 * single pin is pin 1 (the board's hotel block), while two pins read 1 then 2 in plan order.
 */
export function detailsMapScene(input: {
  item: DetailsMapPoint | null;
  earlierStop?: DetailsMapPoint | null;
}): MapScene | null {
  const { item, earlierStop } = input;
  if (!item) return null;
  const pins = earlierStop
    ? [
        { id: earlierStop.id, n: 1, name: earlierStop.name || "Earlier stop", lat: earlierStop.lat, lng: earlierStop.lng, time: null, state: "plan" as const },
        { id: item.id, n: 2, name: item.name || "This stop", lat: item.lat, lng: item.lng, time: null, state: "plan" as const },
      ]
    : [{ id: item.id, n: 1, name: item.name || "This stop", lat: item.lat, lng: item.lng, time: null, state: "plan" as const }];
  return {
    pins,
    connector: [],
    anchor: null,
    areas: [],
    browse: [],
    list: pins.map((p) => ({ id: p.id, n: p.n, name: p.name, time: null, located: true, state: p.state })),
    notOnMap: [],
  };
}
