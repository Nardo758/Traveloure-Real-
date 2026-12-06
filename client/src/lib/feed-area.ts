/**
 * The ONE rule for which area section a feed card belongs to: its own stored area value.
 * Placement, anchor slots, tile counts and stream order never decide a section.
 */
export const FALLBACK_AREA = { name: "Kyoto", slug: "more-in-kyoto", tagline: "More in Kyoto" } as const;

/** A city's own fallback, from the payload when present, else the city name. */
export function fallbackAreaFor(
  city: string,
  payload?: { fallbackArea?: { name: string; slug: string; tagline: string } | null } | null,
): { name: string; slug: string; tagline: string } {
  if (payload?.fallbackArea) return payload.fallbackArea;
  const name = city.trim() || "Kyoto";
  const slug = `more-in-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
  return { name, slug, tagline: `More in ${name}` };
}

/** Slug/name/hyphen variants collapse to one key. Empty means "no area value". */
export function normalizeAreaKey(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A card's own area: the neighborhood/neighbourhood field first, then the event's areaName,
 * then an explicit area/areaSlug. No city-wide fallback to a neighbouring section.
 */
export function feedItemAreaKey(item: any): string | null {
  const data = item?.data ?? {};
  const values = [
    data.neighborhood,
    data.neighbourhood,
    data.areaName,
    data.area,
    data.areaSlug,
    data.neighborhoodSlug,
    data.neighbourhoodSlug,
  ];
  for (const value of values) {
    if (Array.isArray(value)) continue;
    const key = normalizeAreaKey(value);
    if (key) return key;
  }
  return null;
}

/** The pure grouping used by the regression test; no layout, anchor or tile count participates. */
export function groupFeedItemsByArea(
  items: readonly any[],
  allowedKeys?: ReadonlySet<string>,
  fallbackSlug: string = FALLBACK_AREA.slug,
): Map<string, any[]> {
  const fallbackKey = normalizeAreaKey(fallbackSlug);
  const groups = new Map<string, any[]>();
  for (const item of items) {
    const ownKey = feedItemAreaKey(item);
    const key = ownKey && (!allowedKeys || allowedKeys.has(ownKey)) ? ownKey : fallbackKey;
    const bucket = groups.get(key) ?? [];
    bucket.push(item);
    groups.set(key, bucket);
  }
  return groups;
}
