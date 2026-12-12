/**
 * cities-rail.tsx — "Cities with momentum this month" (landing-build Phase 2.6).
 * Visual of record: docs/design/landing-earn-mock.html "TRENDING: photo tiles".
 *
 * Ranked by the live trend resolver (GET /api/travelpulse/cities — already sorted, the 8
 * operating markets). Four tiles show at a time via `CityCard density="compact"` (the
 * shared card — Lane-3's filed compact gap, landed additively); the SHARED useRotation
 * hook advances the window every 8s (pause on hover/focus, frozen under
 * prefers-reduced-motion) so the hottest-first ordering rotates through all eight. The
 * mono ticker above reads the SAME rows.
 *
 * SH-1 items 1 and 3 (ledger `2026-10-19-sh1-banned-copy`): no trend score anywhere on the rail, and only LIVE cities
 * (`beta_market_slugs`, via `GET /api/public/live-markets`) — the whole rail is hidden until more than one city is
 * live (`liveRailCities`). Today Kyoto alone is live, so it is hidden.
 */
import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CityCard } from "@/components/travelpulse/CityCard";
import { useRotation } from "@/hooks/use-rotation";
import { getCityDiscoverHref } from "@/lib/city-discover-route";
import { SectionHeader, OpenSection } from "./section-header";
import { LIVE_MARKETS_ROUTE, liveRailCities } from "@shared/live-markets";
import { isAllowedMomentumPhoto } from "@shared/city-events";
import { useDefaultCityPath } from "@/lib/signup-mode";

const EARN_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

interface PulseCity {
  cityName: string;
  country: string;
  trendingScore?: number | null;
  /** TravelPulse PR 2: the resolver's crowd band (low|moderate|high|peak), or null = no label. */
  crowdBand?: string | null;
  imageUrl?: string | null;
  /** "Author / Wikimedia Commons, Licence" from `shared/city-photos.ts`, or null when the city has no photo. */
  photoCredit?: string | null;
  photoSourcePage?: string | null;
}

const VISIBLE = 4;

export function CitiesRail() {
  const [, navigate] = useLocation();
  const [hovered, setHovered] = useState(false);
  // The city grid is gone: the link opens the default city feed.
  const defaultCityPath = useDefaultCityPath();
  const { data } = useQuery<{ cities: PulseCity[] }>({
    queryKey: ["/api/travelpulse/cities"],
  });
  const { data: live } = useQuery<{ marketKeys: string[] }>({ queryKey: [LIVE_MARKETS_ROUTE] });
  const cities = liveRailCities(data?.cities ?? [], live?.marketKeys);
  const offset = useRotation(cities.length, { paused: hovered });

  // DS2: a rail with no allowed photo would be heading-only (or four empty tiles). Hide it whole.
  if (cities.length === 0 || !cities.some((c) => isAllowedMomentumPhoto(c.imageUrl))) return null;
  const windowed = Array.from(
    { length: Math.min(VISIBLE, cities.length) },
    (_, i) => cities[(offset + i) % cities.length],
  );

  return (
    <OpenSection testId="section-cities-rail">
      <SectionHeader
        eyebrow="TravelPulse · updated daily"
        title="Cities with momentum this month"
        link={{ label: "All destinations →", href: defaultCityPath, testId: "link-all-destinations" }}
      />
      {/* D1 (cosmetic-public-surfaces dispatch): this row printed ALL of `cities` (up to the
          full 8 operating markets) as one unbroken `whitespace-nowrap` line with
          `overflow-hidden` and no scroll and no animation — 3 of 8 labels hard-clipped at
          1440px, 7 of 8 at 390px. `overflow-x-auto` (the same treatment already used for the
          mobile tab strip elsewhere, `experience-template.tsx`) makes the strip honestly
          scrollable instead of silently truncating; `scrollbar-hide` (existing utility,
          `client/src/index.css`) keeps the ticker's visual register — content still reachable
          via touch/trackpad/keyboard scroll, no bar drawn over it. */}
      <div
        className="mb-3 flex items-center gap-7 overflow-x-auto scrollbar-hide whitespace-nowrap text-[10.5px] font-medium uppercase tracking-[0.14em]"
        style={{ fontFamily: EARN_MONO, color: "var(--earn-teal-ink)" }}
        data-testid="cities-ticker"
      >
        <i
          className="h-[7px] w-[7px] shrink-0 rounded-full"
          style={{ background: "var(--earn-green)", boxShadow: "0 0 0 4px rgba(93,202,165,.18)" }}
        />
        {cities.map((c) => (
          <span key={c.cityName}>
            {/* K-7: no crowd claim — the city name alone. */}
            {c.cityName}
          </span>
        ))}
      </div>
      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        data-testid="cities-rail"
      >
        {windowed.map((c) => (
          <div key={c.cityName}>
            <CityCard
              variant="pulse"
              density="compact"
              compactPhotoSize="large"
              cityName={c.cityName}
              country={c.country}
              imageUrl={isAllowedMomentumPhoto(c.imageUrl) ? (c.imageUrl ?? null) : null}
              photoCredit={c.photoCredit ?? null}
              photoCreditHref={c.photoSourcePage ?? null}
              score={null}
              crowdLevel={c.crowdBand ?? null}
              primaryLabel="View"
              onCardClick={() => navigate(getCityDiscoverHref(c.cityName))}
              testId={`city-compact-${c.cityName.toLowerCase()}`}
            />
          </div>
        ))}
      </div>
    </OpenSection>
  );
}
