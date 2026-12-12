/**
 * B3: ONE canonical city-feed URL. `/discover/location/:city` is canonical; `/discover/:city` and
 * `/city/:slug` are legacy forms that redirect to it with the query string intact.
 */
export const CITY_FEED_BASE = "/discover/location";

export function cityFeedHref(city: string): string {
  return `${CITY_FEED_BASE}/${encodeURIComponent(city)}`;
}

/** The canonical target for a legacy city segment, preserving a query string (without `?`). */
export function cityFeedRedirectTarget(city: string, search = ""): string {
  const qs = search.replace(/^\?/, "");
  return `${cityFeedHref(city)}${qs ? `?${qs}` : ""}`;
}
