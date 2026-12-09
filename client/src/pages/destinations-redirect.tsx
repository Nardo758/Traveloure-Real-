import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";

/**
 * LEGACY-1 (Leon): destination cards are retired. A traveler who reaches the old
 * `/destinations` URL lands on the city's destination page when the URL names a city, and at
 * home when it does not. `/discover/location/:city` is the one destination page and is not
 * redirected.
 */
export default function DestinationsRedirect() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const raw = (params.get("location") ?? params.get("city") ?? params.get("destination") ?? "").trim();
  const [cityPart, ...countryParts] = raw.split(",");
  const city = cityPart.trim();
  const country = countryParts.join(",").trim();
  const target = city
    ? `/discover/location/${encodeURIComponent(city)}${country ? `?country=${encodeURIComponent(country)}` : ""}`
    : "/";

  useEffect(() => {
    navigate(target, { replace: true });
  }, [navigate, target]);

  return null;
}
