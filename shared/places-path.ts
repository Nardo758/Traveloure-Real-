/**
 * C-4 / A-16 (ledger `2026-11-05-lane4-places`; rulings, Nov 5, 2026): `/places/{city}` is the ONE canonical page for a
 * city's reviewed places. `/places`, `/places?city=` and `/hidden-gems` all go to it; a city that is not an operating
 * market is not found. Pure: the server redirect, the SPA route and the sitemap read the same rule.
 *
 * C-5 (rulings and "Wording approved — Leon", Nov 5, 2026): the chip set, in order. "Off the Tourist Path" and
 * "Seasonal Events" are not chips (seasonal events belong with city events); "Local Picks" is gone.
 */
import { OPERATING_MARKETS, type OperatingMarket } from "./operating-markets";

/** The market a `/places/{city}` segment (or a `?city=` value) names: its key or its city name, any case. */
export function placesMarketFor(value: string | null | undefined): OperatingMarket | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  return (
    OPERATING_MARKETS.find(
      (m) => m.marketKey === v || m.cityName.toLowerCase() === v || `${m.cityName}, ${m.country}`.toLowerCase() === v,
    ) ?? null
  );
}

export function placesPath(marketKey: string): string {
  return `/places/${encodeURIComponent(marketKey)}`;
}

/**
 * Where `/places` (or `/hidden-gems`) with an optional `?city=` goes: the named market's page; a city that names no market
 * keeps its own (lower-cased) segment, which then answers not found; no city ⇒ the launch market's page.
 */
export function placesRedirectTarget(city: string | null | undefined, launchMarketKey: string | null | undefined): string {
  const named = (city ?? "").trim();
  if (named) {
    const m = placesMarketFor(named);
    return placesPath(m ? m.marketKey : named.toLowerCase());
  }
  const launch = placesMarketFor(launchMarketKey);
  return placesPath(launch ? launch.marketKey : OPERATING_MARKETS[0].marketKey);
}

/**
 * P4 (2026-12-05): the old `/places?city=x` hand-off, now to the city FEED. The named market resolves
 * to its key (any case / city name); a city that names no market keeps its own lower-cased segment;
 * no city ⇒ the caller's default city feed.
 */
export function placesFeedRedirectTarget(
  city: string | null | undefined,
  defaultCityPath: string,
): string {
  const named = (city ?? "").trim();
  if (!named) return defaultCityPath;
  const market = placesMarketFor(named);
  return `/discover/location/${encodeURIComponent(market ? market.marketKey : named.toLowerCase())}`;
}

/**
 * The /destinations city grid is gone (2026-12-11): the address now replaces to a city feed. `?city=` picks the named
 * city's feed (the old hand-off), every other query parameter is carried over, and no city means the caller's default
 * city feed. Pure: the SPA redirect and its test read the same rule.
 *
 * LEGACY-1's `?location=` and `?destination=` are read as aliases of `?city=`, and a "City, Country" value keeps its
 * country as `?country=`. The two lanes carried the same legacy address and this is the union of what each accepted.
 * A city-less address still answers the default city feed and never home: landing on a city feed is the whole point of
 * the retirement.
 */
const DESTINATIONS_CITY_PARAMS = ["city", "location", "destination"] as const;

export function destinationsRedirectTarget(search: string | null | undefined, defaultCityPath: string): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams((search ?? "").replace(/^\?/, ""));
  } catch {
    params = new URLSearchParams();
  }

  // The first alias that carries a value wins; the rest are dropped so they cannot reappear in the target.
  let named = "";
  for (const key of DESTINATIONS_CITY_PARAMS) {
    const value = (params.get(key) ?? "").trim();
    if (!named && value) named = value;
    params.delete(key);
  }

  // "Kyoto, Japan" names a city and a country. The country is not part of the feed path, so it rides as a parameter.
  const [cityPart, ...countryParts] = named.split(",");
  const country = countryParts.join(",").trim();
  if (country && !params.has("country")) params.set("country", country);

  const base = placesFeedRedirectTarget(cityPart.trim(), defaultCityPath);
  const qs = params.toString();
  return `${base}${qs ? `?${qs}` : ""}`;
}

/** C-5: the chips, in the approved order — category key → approved label. */
export const PLACES_CHIP_LABELS: ReadonlyArray<readonly [string, string]> = [
  ["hidden_viewpoints", "Viewpoints"],
  ["historic_gems", "Historic sites"],
  ["nature_escapes", "Nature"],
  ["local_markets", "Local Markets"],
  ["local_food_secrets", "Local Food"],
  ["street_art", "Street Art"],
  ["sunset_spots", "Sunset Spots"],
  ["secret_beaches", "Beaches"],
  ["cultural_experiences", "Cultural Experiences"],
  ["nightlife_secrets", "Nightlife"],
] as const;

/**
 * A-20: the chips a city shows — only categories that have at least one item there, in the approved order. A category
 * the chip set does not name is never a chip.
 */
export function placesChips(categoriesWithItems: Iterable<string>): Array<{ value: string; label: string }> {
  const have = new Set(categoriesWithItems);
  return PLACES_CHIP_LABELS.filter(([key]) => have.has(key)).map(([value, label]) => ({ value, label }));
}
