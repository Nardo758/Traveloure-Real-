/**
 * Capture-only page (ledger `2026-11-29-momentum-commons`, Claude review 2).
 *
 * The rail can only ever draw the eight OPERATING MARKET cities (`marketKeyForCityName`), so Barcelona, Paris, Lisbon,
 * Tokyo and Dubai can never appear on a rail tile — which is why the review asked for these tiles directly. This page
 * renders one tile per city straight from `shared/city-photos.ts`, so the crop and the no-photo state can be captured
 * and asserted. It is UNLINKED from the app (no nav entry, no card points here) and it is exempt from nothing: it
 * renders its tiles in every build, because the app-routes gate requires every declared route to draw content.
 */
import { SEOHead } from "@/components/seo-head";
import { CityCard } from "@/components/travelpulse/CityCard";
import { cityPhotoCredit, cityPhotoFor, citySlug } from "@shared/city-photos";

/** The cities this lane changed, in the review's order. */
const CITIES: Array<[string, string]> = [
  ["Bali", "Indonesia"], ["Bangkok", "Thailand"], ["Barcelona", "Spain"], ["Cartagena", "Colombia"],
  ["Cape Town", "South Africa"], ["Edinburgh", "United Kingdom"], ["Goa", "India"], ["Jaipur", "India"],
  ["Lisbon", "Portugal"], ["London", "United Kingdom"], ["Marrakech", "Morocco"], ["Mumbai", "India"],
  ["New York", "USA"], ["Kyoto", "Japan"], ["Porto", "Portugal"], ["Paris", "France"],
  ["Rome", "Italy"], ["Sydney", "Australia"], ["Bogotá", "Colombia"], ["Tokyo", "Japan"], ["Dubai", "United Arab Emirates"],
];

export default function CaptureMomentumTiles() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      {/* Unlinked capture page: it must never be indexed. */}
      <SEOHead title="Momentum tiles — capture" noindex />
      <h1 className="mb-4 text-lg font-semibold">Momentum tiles — capture only</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CITIES.map(([cityName, country]) => {
          const photo = cityPhotoFor(cityName);
          const slug = citySlug(cityName);
          return (
            <div key={cityName} data-testid={`capture-tile-${slug}`}>
              <CityCard
                variant="pulse"
                density="compact"
                compactPhotoSize="large"
                cityName={cityName}
                country={country}
                imageUrl={photo?.url ?? null}
                photoCredit={photo ? cityPhotoCredit(photo) : null}
                photoCreditHref={photo?.sourcePage ?? null}
                score={null}
                crowdLevel={null}
                primaryLabel="View"
                testId={`city-compact-${slug}`}
              />
            </div>
          );
        })}
        <div data-testid="capture-tile-no-photo">
          <CityCard
            variant="pulse"
            density="compact"
            compactPhotoSize="large"
            cityName="Test City"
            country="No-photo state"
            imageUrl={null}
            photoCredit={null}
            photoCreditHref={null}
            score={null}
            crowdLevel={null}
            primaryLabel="View"
            testId="city-compact-test-city"
          />
        </div>
      </div>
    </div>
  );
}
