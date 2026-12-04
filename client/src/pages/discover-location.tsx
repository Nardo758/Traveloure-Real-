import { useDebouncedValue, DISCOVER_THEME_DEBOUNCE_MS } from "@/hooks/use-debounced-value";
import { SPINE_CHIPS, effectiveSpineFilter, shownSpineChips } from "@/lib/spine-chips";
import { DISCOVER_HEADLINE_COPY } from "@shared/copy-2026-10-31";
import { neighbourhoodHomeKey } from "@/lib/wanted-slot-link";
import { heroEyebrowFragments } from "@/lib/hero-eyebrow";
import { formatTripDates } from "@/lib/trip-dates";
import { isKyotoCity, KYOTO_CITY_DESCRIPTION } from "@/lib/g02-g06-copy";
import { SEOHead } from "@/components/seo-head";
import { SEASONAL_WRITER_LIVE } from "@/lib/season-line";
import { PRICE_OPTIONS, extractTilePrice, priceMatches } from "@/lib/tile-price";
import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { useParams, useSearch, useLocation, Link } from "wouter";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { useMarketStatusSettings } from "@/lib/signup-mode";
import { ClosedMarketCityView } from "@/components/waitlist/WaitlistMarkets";
import { ServiceTypeFilter } from "@/components/service-type-filter";
import { SERVICE_TYPE_FILTER_PARAM, emptyServiceTypeLine, readFailureMessage, serviceTypeFromUrl, withServiceType } from "@/lib/service-type-filter";
import { trackCityView } from "@/hooks/use-recently-viewed";
import { useQuery } from "@tanstack/react-query";
import { NAV_LEAF_ICONS } from "@/components/layout";
// L1 / LD 45 (7): the page's chrome is the console shell for a signed-in
// traveler, the public Layout for a guest ÃƒÂ¢Ã¢â€šÂ¬â€ one chooser, never per-page.
import { BrowseShell } from "@/components/browse-shell";
import { buildServicesBrowseHref, SERVICES_BROWSE_THEME_PARAM } from "@/lib/services-browse";
import { DiscoverThemeFilter } from "@/components/discover-theme-filter";
import { parseDiscoverThemeParam } from "@shared/experience-themes";
import { AddToExperienceDialog } from "@/components/add-to-experience-dialog";
import { useBrowseSaveToPlan } from "@/lib/browse-save";
import { CatalogueSearchResults } from "@/components/catalogue-search-results";
import { CATALOGUE_SEARCH_COPY } from "@shared/catalogue-search";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Globe, Palmtree, Search, MapPin, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTripContext } from "@/lib/trip-context";
import { browseDatesFromPen } from "@/lib/plan-entry";
import { exactOperatingMarket } from "@/lib/experiences-entry";
import { marketToday } from "@shared/market-today";
import { cn } from "@/lib/utils";
import { CityFeedCardGem, CityFeedCardEvent, CityFeedCardSupply, CityFeedCardVendorService } from "@/components/city-feed-card";
import { CityFeedCardExternalStub } from "@/components/city-feed-card-external-stub";
import { CityFeedCardExpert } from "@/components/city-feed-card-expert";
import { CityFeedCardRecommendation } from "@/components/city-feed-card-recommendation";
import { ExpertCard } from "@/components/expert-card";
import { FeedReadyMadeCard } from "@/components/feed/ready-made-card";
import { SharedGemDetails } from "@/components/details/SharedGemDetails";
import { TileDetailPanel } from "@/components/feed/tile-detail-panel";
import { collectTileActions, opensTileDetail, tileDisplayName, tileOpensDetailPanel, type TilePanelAction } from "@/lib/tile-detail";
import {
  buildFeedStream,
  filterFeedStream,
  neighbourhoodIsUnstocked,
  neighbourhoodSectionNeedsWantedTile,
  withoutUnstockedNeighbourhoods,
  type FeedItem,
} from "@/lib/feed-stream";
import { appendCityWideReadyMadeFill } from "@/lib/feed-composition";
import { buildBentoTiles } from "@/lib/bento-spans";
import {
  resolveBentoCompactActionState,
  type BentoCompactActionState,
} from "@/lib/bento-action-state";
import { useExpertAvailability } from "@/lib/expert-availability";
import { useAskExpert } from "@/lib/use-ask-expert";
import {
  composeDiscoverFeed,
  defaultIsRelated,
  DEFAULT_FEED_COMPOSITION_CONFIG,
  type FeedCompositionConfig,
} from "@/lib/feed-composition";
import { useUpsellSlot } from "@/components/UpsellSlot";
import { EMPTY_STATE_COPY } from "@/lib/empty-state-copy";

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Types ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

interface SectionResult<T> {
  data: T | null;
  error: string | null;
}

interface LocationViewPayload {
  city: string;
  country: string | null;
  generatedAt: string;
  hero: SectionResult<any>;
  recommendations: SectionResult<any>;
  enriched?: SectionResult<any>;
  events: SectionResult<any>;
  neighborhoods: SectionResult<any[]>;
  gems: SectionResult<any[]>;
  services?: SectionResult<any[]>;
  // Trailhead T4.3: published scraped/DMO stubs for this market + render-time trend headline.
  externalStubs?: SectionResult<{ trendContext: string | null; stubs: any[] }>;
  /** CITY-1: the operating market, and whether it is open (the marquee or live). Closed ÃƒÂ¢Ã¢â‚¬Â¡â€™ the reduced page. */
  market?: string | null;
  marketOpen?: boolean;
}



// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Teal gradient hero ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Earn-grammar header tokens (per-page pattern) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { BentoTile as BentoFeedTile, type TileView } from "@/components/bento/BentoTile";
import { BentoAnchor } from "@/components/bento/BentoAnchor";
import { BentoWideTile } from "@/components/bento/BentoWideTile";
const EARN_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

// Marketplace rail ÃƒÂ¢Ã¢â€šÂ¬â€ Destinations (travelpulse) is the current surface here.
const MARKETPLACE_RAIL: { key: string; label: string; url: string }[] = [
  { key: "travelpulse", label: "Destinations", url: "/destinations" },
  { key: "packages", label: "Ready-Made", url: "/ready-made" },
  { key: "events", label: "Events", url: "/events" },
  { key: "services", label: "Services", url: "/services" },
];

function toTitleCase(str: string): string {
  return str
    .split(/[\s-]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function HeroBand({
  city,
  heroData,
  country,
  scheduledDate,
  onDismissDate,
}: {
  city: string;
  /** Kept so the call site can still pass the hero envelope. The seasonal city fields are not read. */
  heroData?: unknown;
  country: string | null;
  scheduledDate: string | null;
  onDismissDate: () => void;
}) {
  void heroData;
  const displayCity = toTitleCase(city);
  // SH-1 item 2: the eyebrow carries no TREND score (and no CROWD fragment until one is computed).
  const crowdLevel: string | null = null;

  const parsedDate = scheduledDate ? new Date(scheduledDate + "T12:00:00") : null;
  const monthIndex = parsedDate ? parsedDate.getMonth() : null;
  const monthName = monthIndex !== null ? MONTH_NAMES[monthIndex] : null;
  const dayOfMonth = parsedDate ? parsedDate.getDate() : null;

  // SH-1 item 8: the header is the city name only. The season line stays behind SEASONAL_WRITER_LIVE,
  // which stays off (R-07): traveler payloads no longer carry a seasonal city line to print.
  const seasonLine = !SEASONAL_WRITER_LIVE
    ? null
    : null;
  // G-06: Kyoto's own description. Other cities keep the season line (null until a writer exists).
  const subLine: string | null = isKyotoCity(city) ? KYOTO_CITY_DESCRIPTION : seasonLine;

  const datePillLabel = parsedDate ? `Planning ${monthName} ${dayOfMonth}` : null;

  const eyebrowFragments = heroEyebrowFragments(country);

  const Tile = NAV_LEAF_ICONS["Destinations"] ?? Palmtree;

  return (
    <section
      className="border-b border-[color:var(--earn-border)] bg-[var(--earn-card)] py-[26px]"
      data-testid="section-hero"
    >
      <div className="container mx-auto max-w-6xl px-4">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="flex items-start gap-3 text-left">
            <span className="w-[42px] h-[42px] rounded-xl bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)] grid place-items-center shrink-0">
              <Tile className="w-[22px] h-[22px]" />
            </span>
            <div>
              {/* Coral-ink TEXT eyebrow ÃƒÂ¢Ã¢â€šÂ¬â€ the mock's treatment (Phase 2d reversal:
                  the coral-only rule governs BUTTONS; text eyebrows stay coral). */}
              <div
                className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-coral-ink)] mb-1"
                style={{ fontFamily: EARN_MONO }}
              >
                {eyebrowFragments.map((frag, i) => (
                  <span key={i}>
                    {i > 0 && " Ãƒâ€šÂ· "}
                    {frag}
                  </span>
                ))}
              </div>
              <h1
                style={{ fontFamily: FRAUNCES }}
                className="text-[30px] font-semibold text-[color:var(--earn-navy)] leading-tight"
              >
                <span data-testid="text-city-name">{displayCity}</span>
              </h1>
              {subLine && (
                <p className="text-sm text-[color:var(--earn-muted)] mt-1 max-w-[60ch]" data-testid="text-hero-subline">
                  {subLine}
                </p>
              )}
              {datePillLabel && (
                <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-0.5 rounded-full text-[12px] bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]">
                  ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÂ¢Ã¢â€šÂ¬Â¦ {datePillLabel}
                  <a
                    href="/events"
                    className="ml-1 underline underline-offset-2 opacity-80 hover:opacity-100 transition-opacity"
                    data-testid="link-change-date"
                  >
                    Change date
                  </a>
                  <button
                    onClick={onDismissDate}
                    className="ml-1 opacity-50 hover:opacity-100 transition-opacity"
                    data-testid="button-dismiss-date"
                    aria-label="Clear date"
                  >
                    ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÆ’â€¦ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÆ’Â¢ÃƒÂ¢Ã¢â‚¬Å¡Â¬Ãƒâ€šÂ¢
                  </button>
                </div>
              )}
            </div>
          </div>
          <nav className="md:text-right" aria-label="Marketplace surfaces">
            <p
              className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-muted)] mb-2"
              style={{ fontFamily: EARN_MONO }}
            >
              Marketplace
            </p>
            <div className="flex flex-wrap md:justify-end gap-1.5" style={{ fontFamily: EARN_MONO }}>
              {MARKETPLACE_RAIL.map(({ key, label, url }) => {
                const active = key === "travelpulse";
                return (
                  <Link
                    key={key}
                    href={url}
                    className={cn(
                      "text-[12px] font-medium px-2.5 py-1 rounded-md transition-colors",
                      active
                        ? "bg-[var(--earn-navy)] text-white font-semibold"
                        : "text-[color:var(--earn-muted)] hover:text-[color:var(--earn-ink)] hover:bg-[var(--earn-chip)]",
                    )}
                    aria-current={active ? "page" : undefined}
                    data-testid={`marketplace-route-${key}`}
                  >
                    {label}
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </div>
    </section>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Filters popover (price + sort ONLY ÃƒÂ¢Ã¢â€šÂ¬â€ Phase 2c) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

const SORT_OPTIONS: { id: string; label: string }[] = [
  { id: "recommended", label: "For your days" },
  { id: "price_asc", label: "Price: low to high" },
  { id: "price_desc", label: "Price: high to low" },
];

/**
 * The Filters popover now holds ONLY price and sort (Phase 2c) ÃƒÂ¢Ã¢â€šÂ¬â€ the gem-type
 * spine chips moved out to the always-visible `spine-filter-bar` rail.
 */
function FiltersPopover({
  price,
  onPrice,
  sort,
  onSort,
}: {
  price: string;
  onPrice: (id: string) => void;
  sort: string;
  onSort: (id: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-10 whitespace-nowrap"
          data-testid="button-filters"
        >
          <SlidersHorizontal className="w-4 h-4 mr-1.5" />
          Filters +
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(20rem,calc(100vw-2rem))] space-y-3"
        data-testid="popover-filters"
      >
        <div>
          <p className="font-medium text-sm mb-2">Price</p>
          <div className="flex flex-wrap gap-2">
            {PRICE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => onPrice(opt.id)}
                className={cn(
                  "px-3 py-1 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap border",
                  price === opt.id
                    ? "border-transparent font-semibold bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
                    : "bg-[var(--earn-card)] border-[color:var(--earn-border)] text-[color:var(--earn-muted)] hover:bg-[var(--earn-chip)]",
                )}
                data-testid={`price-option-${opt.id}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="font-medium text-sm mb-2">Sort</p>
          <div className="flex flex-col gap-1">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => onSort(opt.id)}
                className={cn(
                  "px-2.5 py-1.5 rounded-md text-[12.5px] text-left transition-colors",
                  sort === opt.id
                    ? "font-semibold bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
                    : "text-[color:var(--earn-muted)] hover:bg-[var(--earn-chip)]",
                )}
                data-testid={`sort-option-${opt.id}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Spine filter chips (rendered inside FiltersPopover above) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬


/**
 * Does one tile match a spine chip? DELEGATES to the canonical
 * `filterFeedStream` predicate (feed-stream.ts) on a single-item stream so the
 * category mapping (incl. the FP-1/B4b accommodation-shape rule) is never
 * re-implemented here ÃƒÂ¢Ã¢â€šÂ¬â€ restating it would be Ãƒâ€šÂ§18-rule-1 derivation drift.
 * `lead-expert` is the same person as an expert, so it tests as one.
 */
function chipMatches(item: FeedItem, chipId: string): boolean {
  if (chipId === "all") return true;
  const probe: FeedItem = item.kind === "lead-expert" ? { ...item, kind: "expert" } : item;
  return filterFeedStream([probe], chipId).length > 0;
}

/** Stable price sort over a tagged run ÃƒÂ¢Ã¢â€šÂ¬â€ priced tiles ordered, unpriced keep stream order after them. */
function sortTaggedRunByPrice<T extends { item: FeedItem }>(run: T[], dir: "asc" | "desc"): T[] {
  return run
    .map((entry, i) => ({ entry, i, p: extractTilePrice(entry.item) }))
    .sort((a, b) => {
      if (a.p === null && b.p === null) return a.i - b.i;
      if (a.p === null) return 1;
      if (b.p === null) return -1;
      const d = dir === "asc" ? a.p - b.p : b.p - a.p;
      return d !== 0 ? d : a.i - b.i;
    })
    .map((x) => x.entry);
}

/**
 * The always-visible spine chip rail (Phase 2c ÃƒÂ¢Ã¢â€šÂ¬â€ moved out of the Filters
 * popover). Earn-tokened: teal fill on the active chip, a mono live-stock count
 * badge per chip (Ãƒâ€šÂ§13: the badge renders only when the count is > 0 ÃƒÂ¢Ã¢â€šÂ¬â€ an absent
 * badge is honest zero, never a fabricated number). "All gems" is the default.
 */
function SpineChipRail({
  active,
  counts,
  onSelect,
}: {
  active: string;
  counts: Record<string, number>;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-testid="spine-filter-bar">
      {shownSpineChips(counts).map((chip) => {
        const count = counts[chip.id] ?? 0;
        const isActive = active === chip.id;
        return (
          <button
            key={chip.id}
            onClick={() => onSelect(chip.id)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap border",
              isActive
                ? "border-transparent font-semibold bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
                : "bg-[var(--earn-card)] border-[color:var(--earn-border)] text-[color:var(--earn-muted)] hover:bg-[var(--earn-chip)]",
            )}
            data-testid={`spine-chip-${chip.id}`}
          >
            {chip.label}
            {count > 0 && (
              <span
                className={cn(
                  "inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10.5px] font-semibold leading-none",
                  isActive
                    ? "bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
                    : "bg-[var(--earn-chip)] text-[color:var(--earn-muted)]",
                )}
                style={{ fontFamily: EARN_MONO }}
                data-testid={`spine-chip-count-${chip.id}`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Injected cards ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
// The former inline LeadExpertCard / WantedSlotCard / EarnCard / PackageCard /
// RecommendationCard have been converged onto the card family + feed/* panels
// (city-feed bento, Phase 2): recommendation ÃƒÂ¢Ã¢â‚¬Â â€™ CityFeedCardRecommendation,
// package ÃƒÂ¢Ã¢â‚¬Â â€™ FeedReadyMadeCard, lead-expert ÃƒÂ¢Ã¢â‚¬Â â€™ ExpertCard variant="anchor". (QA3 ruling 2:
// wanted-slot and earn are off this page; their components are kept, unmounted.) BentoTile below
// dispatches to them; the anchor treatment is chosen by the bento renderer.
// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Filler card (non-neighborhood) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

interface RecLabels {
  recommendedLabel: string;
  affiliateLabel: string;
}

/**
 * Renders ONE bento tile. Dispatches by feed kind onto the converged card
 * family + feed/* panels. `isAnchor` renders the lead treatment for the tile
 * that heads a neighbourhood bento (an expert ÃƒÂ¢Ã¢â‚¬Â â€™ the dark-gradient ExpertCard
 * anchor; anything else ÃƒÂ¢Ã¢â‚¬Â â€™ its normal family card, span-emphasised by the grid).
 */
function BentoTile({
  item,
  city,
  scheduledDate,
  onAdd,
  isAnchor,
  isMarquee,
  cardPosition,
  onBookRec,
  recLabels,
}: {
  item: FeedItem;
  city: string;
  scheduledDate: string | null;
  onAdd: (item: any) => void;
  isAnchor?: boolean;
  isMarquee?: boolean;
  cardPosition?: number;
  onBookRec?: (c: { offeringId: string; categoryKey: string }) => void;
  recLabels?: RecLabels;
}) {
  // Every compact tile passes through this resolver before it reaches a card.
  // Card components receive the semantic state rather than inferring colors
  // from their own position in the grid.
  const compactActionState = resolveBentoCompactActionState(item);

  // Anchor expert ÃƒÂ¢Ã¢â‚¬Â â€™ the dark-gradient ExpertCard anchor treatment (col-span-2
  // row-span-2 lead of the neighbourhood bento) ÃƒÂ¢Ã¢â€šÂ¬â€ unchanged geometry, full
  // density. Every OTHER bento tile renders its family card at compact density
  // (2026-08-26-bento-compact-density).
  if (isAnchor && (item.kind === "lead-expert" || item.kind === "expert")) {
    return <ExpertCard expert={item.data} variant="anchor" />;
  }

  switch (item.kind) {
    case "loose-gem":
      return (
        <CityFeedCardGem
          gem={item.data}
          city={city}
          scheduledDate={scheduledDate}
          onAdd={onAdd}
          layout="column"
          isMarquee={isMarquee}
          cardPosition={cardPosition}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    case "expert":
    case "lead-expert":
      return (
        <CityFeedCardExpert
          expert={item.data}
          city={city}
          cardPosition={cardPosition}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    case "event":
      return (
        <CityFeedCardEvent
          event={item.data}
          city={city}
          scheduledDate={scheduledDate}
          onAdd={onAdd}
          cardPosition={cardPosition}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    case "supply-hotel":
    case "supply-activity":
      return (
        <CityFeedCardSupply
          item={item.data}
          kind={item.kind}
          city={city}
          scheduledDate={scheduledDate}
          onAdd={onAdd}
          cardPosition={cardPosition}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    case "vendor-service":
      return (
        <CityFeedCardVendorService
          service={item.data}
          city={city}
          cardPosition={cardPosition}
          scheduledDate={scheduledDate}
          onAdd={onAdd}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    case "recommendation":
      return (
        <CityFeedCardRecommendation
          candidate={item.data.candidate}
          city={city}
          position={item.data.recIndex}
          scheduledDate={scheduledDate}
          onAdd={onAdd}
          onBook={onBookRec ? (c) => onBookRec(c) : undefined}
          recommendedLabel={recLabels?.recommendedLabel}
          affiliateLabel={recLabels?.affiliateLabel}
          layout={isMarquee ? "row" : "column"}
          cardPosition={cardPosition}
          density="compact"
          compactActionState={compactActionState}
        />
      );
    // RULING (Leon, Nov 12 2026): ALL FOUR recruit cards are off the traveler feed, the stocked
    // "Wanted" hero included. `bento-spans` no longer mints it and nothing composes a wanted slot,
    // so neither case is reachable here any more. The two components are KEPT, unmounted, for an
    // /earn lane; the `/earn` card is gone for the same reason.
    case "package":
      return (
        <FeedReadyMadeCard
          template={item.data}
          layout={isMarquee ? "row" : "column"}
          density="compact"
          embedded
        />
      );
    case "external-stub":
      return <CityFeedCardExternalStub stub={item.data} city={city} density="compact" />;
    default:
      return null;
  }
}

/** The kinds a bento tile can actually render ÃƒÂ¢Ã¢â€šÂ¬â€ grid math must only see these (F1: no empty cells). */
const FILLER_KINDS = new Set<FeedItem["kind"]>([
  "loose-gem",
  "expert",
  "event",
  "supply-hotel",
  "supply-activity",
  "vendor-service",
  "recommendation",
  "wanted-slot",
  "lead-expert",
  "earn-card",
  "package",
  "external-stub",
]);

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Bento span algorithm ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

// Which desktop col-span class a tile carries (the desktop min-width variant = the
// 4-col bento). These MUST be complete literal strings ÃƒÂ¢Ã¢â€šÂ¬â€ Tailwind's JIT scans source text and
// cannot see a class assembled from a template literal (a `${BP}:col-span-2`
// build produced the right DOM attribute but NO generated CSS, collapsing the
// anchor to one column). The pixel value is a CSS breakpoint, not a fee.
const COL_SPAN_CLASS: Record<number, string> = {
  1: "",
  2: "min-[900px]:col-span-2", // fee-literal-ok: Tailwind responsive breakpoint, not a fee
  3: "min-[900px]:col-span-3", // fee-literal-ok: Tailwind responsive breakpoint, not a fee
  4: "min-[900px]:col-span-4", // fee-literal-ok: Tailwind responsive breakpoint, not a fee
};

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Tile detail panel (row 303b) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

interface OpenTileDetail {
  item: FeedItem;
  actions: TilePanelAction[];
  returnFocusTo: HTMLElement;
}

/**
 * Opening a tile opens the detail panel: a click on the tile body, or Enter on the tile. The tile's
 * own controls (its action button, a save toggle, a credit link) keep their own click. Only tiles
 * with no body-click detail path of their own get these handlers (`tileOpensDetailPanel`); every
 * other tile keeps its existing body click, untouched.
 */
function tileDetailHandlers(item: FeedItem, open: (o: OpenTileDetail) => void) {
  const openFrom = (tile: HTMLElement) => {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const returnFocusTo = active instanceof HTMLElement && tile.contains(active) ? active : tile;
    open({ item, actions: collectTileActions(tile), returnFocusTo });
  };
  return {
    onClickCapture: (e: ReactMouseEvent<HTMLDivElement>) => {
      if (!opensTileDetail(e.target as Element, e.currentTarget)) return;
      e.preventDefault();
      e.stopPropagation();
      openFrom(e.currentTarget);
    },
    onKeyDownCapture: (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (!opensTileDetail(e.target as Element, e.currentTarget)) return;
      e.preventDefault();
      e.stopPropagation();
      openFrom(e.currentTarget);
    },
  };
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Neighbourhood bento group ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

/**
 * One bento group: the coral eyebrow / editorial Fraunces heading / "See all"
 * link (when the group belongs to a neighbourhood), then the bento grid
 * (four columns on desktop, two on tablet, one on mobile).
 * Membership and order come straight from the composed stream ÃƒÂ¢Ã¢â€šÂ¬â€ the
 * grid only assigns spans and floats the anchor.
 */
function BentoGroup({
  taggedRun,
  neighbourhood,
  city,
  scheduledDate,
  floatAnchor = true,
  showExpertAnchor = true,
  seeAllHref,
  onSeeAll,
  onAdd,
  onBookRec,
  recLabels,
}: {
  taggedRun: { item: FeedItem; order: number }[];
  neighbourhood: any | null;
  city: string;
  scheduledDate: string | null;
  floatAnchor?: boolean;
  /** R972: the local-expert banner heads the city feed once, not every neighbourhood. */
  showExpertAnchor?: boolean;
  /** Real URL for the See-all link (middle-click / gate-friendly); onSeeAll does the SPA nav. */
  seeAllHref?: (slug: string) => string;
  onSeeAll?: (slug: string) => void;
  onAdd: (item: any) => void;
  onBookRec?: (c: { offeringId: string; categoryKey: string }) => void;
  recLabels?: RecLabels;
}) {
  const [detail, setDetail] = useState<OpenTileDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const runItems = taggedRun.map((entry) => entry.item);
  // Unstocked neighbourhood: heading plus one Wanted tile. Filler that is not
  // a gem, service, expert or ready-made does not share this section ÃƒÂ¢Ã¢â€šÂ¬â€ the
  // stream places those with the stocked neighbourhoods.
  const needsWanted = neighbourhoodSectionNeedsWantedTile(neighbourhood, runItems);
  // QA3 ruling 2 (c): an unstocked neighbourhood is no longer a section at all ÃƒÂ¢Ã¢â€šÂ¬â€ no heading, no
  // Wanted tile. Dropped HERE and not only at stream placement, because a FILTERED view passes the
  // stream through unfiltered and would otherwise re-home one.
  if (neighbourhood && neighbourhoodIsUnstocked(neighbourhood)) return null;
  // An unstocked neighbourhood shows only its Wanted hero. Every other section,
  // including the city-feed intro, floats expert ÃƒÂ¢Ã¢â‚¬Â â€™ ready-made ÃƒÂ¢Ã¢â‚¬Â â€™ Wanted.
  // R972: recruit/partner tiles stay off the traveler feed, and the expert banner is once per city.
  const liveRun = taggedRun.filter((entry) => {
    if (entry.item.kind === "external-stub" || entry.item.kind === "recommendation") return false;
    if (!showExpertAnchor && (entry.item.kind === "lead-expert" || entry.item.kind === "expert")) return false;
    return true;
  });
  const placed = buildBentoTiles(
    needsWanted ? [] : liveRun,
    needsWanted || floatAnchor,
    neighbourhood,
    city,
  );
  if (placed.length === 0) return null;

  const nbName: string | null = neighbourhood
    ? (neighbourhood.name ?? neighbourhood.neighborhood_name ?? neighbourhood.neighborhoodName ?? null)
    : null;
  const nbSlug: string | null = neighbourhood
    ? String(neighbourhood.slug ?? neighbourhood.id ?? nbName ?? "")
    : null;
  // Phase 2c: the bento section is the ONE rendering per neighbourhood, so the
  // legacy header card's tagline (description) joins the heading fallback chain.
  const rawHeading: string | null = neighbourhood
    ? (neighbourhood.editorialTitle ?? neighbourhood.headline ?? neighbourhood.tagline ?? neighbourhood.description ?? nbName ?? null)
    : null;
  // R972: no debug/placeholder note ever reaches a section intro; fall back to the area name.
  const heading =
    rawHeading && !/(ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÆ’â€¦Ãƒâ€šÂ¡Ãƒâ€šÂ |placeholder|SEED_DATA|confirm centroid)/i.test(rawHeading) ? rawHeading : nbName;

  return (
    <section
      id={nbSlug ? `bento-nb-${nbSlug}` : undefined}
      data-testid={nbSlug ? `bento-section-${nbSlug}` : "bento-intro"}
      data-bento-neighbourhood={nbSlug ?? ""}
    >
      {neighbourhood && nbName && (
        <div className="mb-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div
              className="text-[10.5px] font-semibold uppercase tracking-[0.12em]"
              style={{ color: "var(--earn-coral-ink)", fontFamily: EARN_MONO }}
              data-testid={`bento-eyebrow-${nbSlug}`}
            >
              {nbName.toUpperCase()} Ãƒâ€šÂ· {placed.length}
            </div>
            <h3
              className="text-[22px] font-semibold leading-tight"
              style={{ color: "var(--earn-navy)", fontFamily: FRAUNCES }}
              data-testid={`bento-heading-${nbSlug}`}
            >
              {heading ?? nbName}
            </h3>
          </div>
          {/* See-all FILTERS the feed to this section (2026-08-26-see-all-is-filter):
              it sets ?neighborhood=<slug> on the SAME route (no new route/query key).
              A real href backs middle-click + the hardcoded-links gate; onClick does
              the SPA nav so browser-back clears the filter. */}
          {nbSlug && (
            <a
              href={seeAllHref ? seeAllHref(nbSlug) : `/discover/location/${encodeURIComponent(city)}`}
              onClick={(e) => {
                if (onSeeAll) {
                  e.preventDefault();
                  onSeeAll(nbSlug);
                }
              }}
              className="shrink-0 whitespace-nowrap text-[12px] font-semibold hover:underline"
              style={{ color: "var(--earn-navy)" }}
              data-testid={`bento-see-all-${nbSlug}`}
            >
              See all in {nbName} ÃƒÂ¢Ã¢â‚¬Â â€™
            </a>
          )}
        </div>
      )}

      {/* Ãƒâ€šÂ§3: rows follow their content. The prior minmax(172px,auto) track
          originated in ace946d9 and can crop an action row once a compact card
          grows. Only the tall lead-expert anchor spans two content-sized rows. */}
      <div
        className="grid grid-flow-row-dense grid-cols-1 min-[560px]:grid-cols-2 min-[1000px]:grid-cols-4 min-[1000px]:auto-rows-[minmax(0,auto)] gap-[14px]"
        data-testid={nbSlug ? `bento-grid-${nbSlug}` : "bento-grid-intro"}
      >
        {(() => {
          const anchor = placed.find((t) => t.isAnchor) ?? null;
          const rest = placed.filter((t) => t !== anchor);
          const ordered = anchor ? [anchor, ...rest] : rest;
          return ordered.map((tile) => {
            const d: any = tile.item.data ?? {};
            const title = d.placeName || d.title || d.name || d.serviceName || "Untitled";
            const imageUrl = d.imageUrl || d.imagePath || d.coverImageUrl || null;
            const kind = tile.item.kind;
            const chip =
              kind === "event" ? "EVENT" :
              kind === "package" ? "READY-MADE" :
              kind === "vendor-service" ? "SERVICE" :
              kind === "expert" || kind === "lead-expert" ? "LOCAL EXPERT" :
              /tea|food|eat|restaurant|cafe/i.test(title) ? "EAT" :
              /walk|tour|guide/i.test(title) ? "GUIDED WALK" :
              d.category === "photography" ? "PHOTOGRAPHY" : "DO";
            const price = d.priceRange || d.price || d.fromPrice || null;
            const meta =
              kind === "event" ? (d.date || d.venueName || "") :
              kind === "package" ? `Built by @${d.handle || "local"} Â· ${d.nights ?? 1} nights` :
              d.duration || d.sourceName || d.area || "";
            if (tile.isAnchor && (kind === "lead-expert" || kind === "expert")) {
              return <div key={tile.item.id} className="contents"><BentoAnchor area={nbName ?? city} expert={d as any} /></div>;
            }
            if (tile.isAnchor && kind === "package") {
              return <div key={tile.item.id} className="contents"><BentoAnchor area={nbName ?? city} packageItem={{ ...d, imageUrl }} /></div>;
            }
            if (kind === "package") {
              return (
                <div key={tile.item.id} className="contents">
                  <BentoWideTile
                    title={title}
                    imageUrl={imageUrl}
                    eyebrow={d.occasion || d.category || "READY-MADE"}
                    meta={`Built by @${d.handle || "local"} Â· ${d.nights ?? 1} nights in ${nbName ?? city}`}
                    price={price ? String(price) : null}
                    onGet={() => onAdd?.(d)}
                  />
                </div>
              );
            }
            const view: TileView = {
              kind,
              title,
              imageUrl,
              chip,
              price: price ? String(price) : null,
              meta,
              primaryLabel: kind === "event" ? "Get tickets" : d.bookable ? "Book now" : "Ask an expert",
              onPrimary: () => onAdd?.(d),
              onAdd: () => onAdd?.(d),
              partner: d.partnerName ?? null,
            };
            return <div key={tile.item.id} className="contents"><BentoFeedTile view={view} /></div>;
          });
        })()}
      </div>
      <TileDetailPanel
        open={detailOpen}
        onOpenChange={setDetailOpen}
        tileId={detail?.item.id ?? null}
        title={detail ? tileDisplayName(detail.item.data) : null}
        actions={detail?.actions ?? []}
        returnFocusTo={detail?.returnFocusTo ?? null}
      />
    </section>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Bento feed renderer ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

/** A neighbourhood's nested gems as loose-gem tiles ÃƒÂ¢Ã¢â€šÂ¬â€ the bento section is the
 *  ONE rendering per neighbourhood (Phase 2c), so its child gems join the run.
 *  Same top-4 exposure the legacy "IN {nb}" list had. */
/** R4-10: the visible text a search matches on one tile's record. */
export function searchHaystack(d: any): string {
  const r = d ?? {};
  return [
    r.title, r.name, r.placeName, r.displayName, r.tagline, r.headline, r.description, r.category, r.categoryKey, r.placeType,
    r.candidate?.displayName, r.candidate?.tagline, r.offeringLabel, r.neighborhoodName, r.serviceName, r.venueName,
  ]
    .filter((v) => typeof v === "string" && v)
    .join(" ")
    .toLowerCase();
}

/**
 * R4-10 (round 4): the city page's search narrow, pure. Empty needle ÃƒÂ¢Ã¢â‚¬Â¡â€™ the items unchanged. A neighbourhood section
 * is matched by its own name, else narrowed to the nested gems / ready-made that match (dropped when none do).
 */
export function filterFeedBySearch(items: FeedItem[], searchNeedle: string): FeedItem[] {
  return searchNeedle
    ? items.flatMap((it): FeedItem[] => {
        if (it.kind === "city-separator") return [it];
        if (it.kind === "neighborhood") {
          const d: any = it.data ?? {};
          if (String(d.name ?? "").toLowerCase().includes(searchNeedle)) return [it];
          const gems = ((d.gems ?? []) as any[]).filter((g) => searchHaystack(g).includes(searchNeedle));
          const pkgs = ((d.packages ?? []) as any[]).filter((p) => searchHaystack(p).includes(searchNeedle));
          const ready = d.readyMade ?? d.ready_made ?? d.readyMadeTrip ?? d.ready_made_trip ?? null;
          const readyHit = ready && typeof ready === "object" && searchHaystack(ready).includes(searchNeedle);
          if (gems.length === 0 && pkgs.length === 0 && !readyHit) return [];
          return [{ ...it, data: { ...d, gems, packages: pkgs, readyMade: readyHit ? ready : undefined, ready_made: undefined, readyMadeTrip: undefined, ready_made_trip: undefined } }];
        }
        return searchHaystack(it.data).includes(searchNeedle) ? [it] : [];
      })
    : items;
}

function nestedGemItems(neighbourhood: any): FeedItem[] {
  return ((neighbourhood?.gems ?? []) as any[])
    .slice(0, 4)
    .map((g) => ({ kind: "loose-gem" as FeedItem["kind"], id: `gem-${g.id}`, data: g }));
}

/** A ready-made on the neighbourhood record. Absent means the section has none. */
function nestedReadyMadeItems(neighbourhood: any): FeedItem[] {
  const listed = Array.isArray(neighbourhood?.packages) ? neighbourhood.packages : [];
  const ready =
    neighbourhood?.readyMade ??
    neighbourhood?.ready_made ??
    neighbourhood?.readyMadeTrip ??
    neighbourhood?.ready_made_trip ??
    listed[0];
  if (!ready || typeof ready !== "object" || ready.id == null) return [];
  return [{ kind: "package", id: `package-${ready.id}`, data: ready }];
}

/**
 * Blended-feed renderer (city-feed bento, Phase 2; single-rendering + chip
 * filtering in Phase 2c).
 *
 * Walks the ALREADY-COMPOSED stream in order ÃƒÂ¢Ã¢â€šÂ¬â€ it NEVER re-orders or drops on
 * the default view. A neighbourhood marker OPENS its bento section: the
 * neighbourhood's own nested gems become the run's leading tiles (the legacy
 * NeighborhoodContainer + "IN {nb}" list are gone ÃƒÂ¢Ã¢â€šÂ¬â€ the bento is the only
 * rendering), followed by the marker's trailing filler run in stream order.
 * A run before the first neighbourhood is the intro bento (no heading);
 * city-separators are preserved.
 *
 * Chip / price filtering happens HERE, per section, AFTER order tagging: a
 * spine chip filters every bento to that kind and a neighbourhood with no
 * matches drops out entirely. An explicit price sort reorders tiles within
 * each section (the one user-commanded reorder; the composed stream itself is
 * never re-ranked).
 */
function FeedRenderer({
  items,
  city,
  cityWideReadyMade,
  scheduledDate,
  activeFilter = "all",
  priceFilter = "any",
  sortMode = "recommended",
  neighbourhoodFilter = null,
  onNeighbourhoodFilter,
  neighbourhoodHref,
  onAdd,
  onBookRec,
  recLabels,
}: {
  items: FeedItem[];
  city: string;
  cityWideReadyMade?: any | null;
  scheduledDate: string | null;
  activeFilter?: string;
  priceFilter?: string;
  sortMode?: string;
  /** Active `?neighborhood=<slug>` filter (2026-08-26-see-all-is-filter), or null. */
  neighbourhoodFilter?: string | null;
  onNeighbourhoodFilter?: (slug: string | null) => void;
  neighbourhoodHref?: (slug: string | null) => string;
  onAdd: (item: any) => void;
  onBookRec?: (c: { offeringId: string; categoryKey: string }) => void;
  recLabels?: RecLabels;
}) {
  // F1: grid math must only see renderable items ÃƒÂ¢Ã¢â€šÂ¬â€ an unrenderable kind would
  // occupy a bento cell and render as an empty hole. Neighborhoods and
  // city-separators are section-level kinds, so they stay.
  const renderableItems = items.filter(
    (item) =>
      item.kind === "neighborhood" ||
      item.kind === "city-separator" ||
      FILLER_KINDS.has(item.kind),
  );

  if (renderableItems.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center" data-testid="feed-empty">
        {EMPTY_STATE_COPY.feedEmpty(toTitleCase(city))}
      </p>
    );
  }

  type GroupSection = { type: "group"; items: FeedItem[]; neighbourhood: any | null };
  type SepSection = { type: "city-separator"; item: FeedItem };
  type Section = GroupSection | SepSection;

  const sections: Section[] = [];
  let currentGroup: FeedItem[] = [];
  let currentNeighbourhood: any | null = null;

  const flushGroup = () => {
    if (currentGroup.length > 0 || currentNeighbourhood) {
      sections.push({ type: "group", items: [...currentGroup], neighbourhood: currentNeighbourhood });
    }
    currentGroup = [];
    currentNeighbourhood = null;
  };

  for (const item of renderableItems) {
    if (item.kind === "neighborhood") {
      flushGroup();
      currentNeighbourhood = item.data;
      // The neighbourhood's own gems lead its bento run (single rendering).
      // A ready-made carried on the neighbourhood record joins that run; the
      // hero rule floats it when no eligible expert is in the section.
      currentGroup.push(...nestedGemItems(item.data), ...nestedReadyMadeItems(item.data));
    } else if (item.kind === "city-separator") {
      flushGroup();
      sections.push({ type: "city-separator", item });
    } else {
      currentGroup.push(item);
    }
  }
  flushGroup();

  // Phase 2d: a wanted slot NAMES a specific neighbourhood ÃƒÂ¢Ã¢â€šÂ¬â€ re-home it to that
  // neighbourhood's own section. Composition places injected panels by cadence,
  // blind to sections, which is how "Local guide wanted in Gion" landed inside
  // Arashiyama's bento. A recruitment panel is not organic ranking, so moving
  // it to the section it names is a correctness fix, not a re-rank; a slot
  // naming no rendered section stays where it fell.
  const sectionKey = (nb: any): string | null => neighbourhoodHomeKey(nb);
  const groupByKey = new Map<string, GroupSection>();
  for (const s of sections) {
    if (s.type === "group" && s.neighbourhood) {
      const k = sectionKey(s.neighbourhood);
      if (k && !groupByKey.has(k)) groupByKey.set(k, s);
    }
  }
  for (const s of sections) {
    if (s.type !== "group") continue;
    const keep: FeedItem[] = [];
    for (const it of s.items) {
      const slotNb = it.kind === "wanted-slot" ? String((it.data as any)?.neighborhoodId ?? "") : "";
      const home = slotNb ? groupByKey.get(slotNb) : undefined;
      if (home && home !== s) home.items.push(it);
      else keep.push(it);
    }
    s.items = keep;
  }

  // The sanctioned membership addition: use the already-fetched public city
  // query to append one city-wide Ready-Made tile to the first eligible
  // neighbourhood. This runs before order tagging so the added tile receives
  // the next order number; all composed items retain their original sequence.
  appendCityWideReadyMadeFill(sections, cityWideReadyMade, toTitleCase(city));

  // Tag stream orders FIRST (the order-preservation proof), then filter per
  // section ÃƒÂ¢Ã¢â€šÂ¬â€ a filtered-out tile leaves a gap in the order sequence, never a
  // reorder. Empty sections drop out (the chip's drop-out rule).
  const renderedSections = sections
    .map((section) => {
      if (section.type !== "group") return section;
      let tagged = section.items.map((item, order) => ({ item, order }));
      if (activeFilter !== "all") tagged = tagged.filter((t) => chipMatches(t.item, activeFilter));
      if (priceFilter !== "any") tagged = tagged.filter((t) => priceMatches(t.item, priceFilter));
      if (sortMode === "price_asc") tagged = sortTaggedRunByPrice(tagged, "asc");
      if (sortMode === "price_desc") tagged = sortTaggedRunByPrice(tagged, "desc");
      return { ...section, taggedRun: tagged } as GroupSection & { taggedRun: { item: FeedItem; order: number }[] };
    })
    .filter((s) => {
      if (s.type !== "group") return true;
      const run = (s as GroupSection & { taggedRun: { item: FeedItem }[] }).taggedRun;
      if (run.length > 0) return true;
      // Chip and price filters drop a section with nothing left. On the full
      // feed an unstocked neighbourhood still renders: heading + one Wanted tile.
      if (activeFilter !== "all" || priceFilter !== "any") return false;
      return neighbourhoodSectionNeedsWantedTile(s.neighbourhood, run.map((entry) => entry.item));
    });

  // Mono jump list ÃƒÂ¢Ã¢â€šÂ¬â€ the neighbourhoods that render under the gem/price filters
  // (drop-out aware), computed BEFORE the neighbourhood-only narrowing so a
  // filtered view can still list ÃƒÂ¢Ã¢â€šÂ¬â€ and switch between ÃƒÂ¢Ã¢â€šÂ¬â€ every neighbourhood.
  const jumpTargets = renderedSections
    .filter((s): s is GroupSection & { taggedRun: any[] } => s.type === "group" && !!s.neighbourhood)
    .map((s) => ({
      slug: String(s.neighbourhood.slug ?? s.neighbourhood.id ?? ""),
      name: (s.neighbourhood.name ?? s.neighbourhood.neighborhood_name ?? s.neighbourhood.neighborhoodName ?? "") as string,
    }))
    .filter((t) => t.slug && t.name);

  // See-all-as-filter: when ?neighborhood=<slug> is set, render ONLY that
  // section (and no separators). Gem/price filters still apply within it; the
  // jump list stays visible so `All neighbourhoods` restores.
  const nbFilterActive = !!neighbourhoodFilter && jumpTargets.some((t) => t.slug === neighbourhoodFilter);
  const displaySections = nbFilterActive
    ? renderedSections.filter(
        (s) => s.type === "group" && sectionKey(s.neighbourhood) === neighbourhoodFilter,
      )
    : renderedSections;

  const anyGroupRendered = displaySections.some((s) => s.type === "group");

  const jumpNav = jumpTargets.length > 0 && (
    <nav
      className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]"
      style={{ fontFamily: EARN_MONO, color: "var(--earn-muted)" }}
      aria-label="Jump to neighborhood"
      data-testid="neighbourhood-jump-list"
      data-nb-filter={neighbourhoodFilter ?? ""}
    >
      {nbFilterActive && (
        <span className="inline-flex items-center gap-1.5">
          <a
            href={neighbourhoodHref ? neighbourhoodHref(null) : `/discover/location/${encodeURIComponent(city)}`}
            onClick={(e) => {
              if (onNeighbourhoodFilter) {
                e.preventDefault();
                onNeighbourhoodFilter(null);
              }
            }}
            className="font-semibold hover:underline hover:text-[color:var(--earn-ink)]"
            data-testid="jump-all-neighbourhoods"
          >
            All neighborhoods
          </a>
          <span aria-hidden>Ãƒâ€šÂ·</span>
        </span>
      )}
      {jumpTargets.map((t, i) => {
        const isActive = neighbourhoodFilter === t.slug;
        // Under a filter each item is itself a filter link (switch sections);
        // with no filter it is an in-page anchor scroll (Phase 2d behaviour).
        return (
          <span key={t.slug} className="inline-flex items-center gap-1.5">
            {i > 0 && <span aria-hidden>Ãƒâ€šÂ·</span>}
            {nbFilterActive ? (
              <a
                href={neighbourhoodHref ? neighbourhoodHref(t.slug) : `#bento-nb-${t.slug}`}
                onClick={(e) => {
                  if (onNeighbourhoodFilter) {
                    e.preventDefault();
                    onNeighbourhoodFilter(t.slug);
                  }
                }}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "hover:underline hover:text-[color:var(--earn-ink)]",
                  isActive && "font-semibold text-[color:var(--earn-teal-ink)]",
                )}
                data-testid={`jump-${t.slug}`}
                data-active={isActive ? "true" : "false"}
              >
                {t.name}
              </a>
            ) : (
              <a
                href={`#bento-nb-${t.slug}`}
                className="hover:underline hover:text-[color:var(--earn-ink)]"
                data-testid={`jump-${t.slug}`}
                data-active="false"
              >
                {t.name}
              </a>
            )}
          </span>
        );
      })}
    </nav>
  );

  if (!anyGroupRendered) {
    return (
      <div data-testid="city-feed">
        {jumpNav}
        <p className="text-sm text-muted-foreground py-8 text-center" data-testid="feed-empty-filtered">
          {nbFilterActive
            ? `No ${activeFilter === "all" ? "" : activeFilter.replace("_", " ") + " "}matches in this neighborhood.`
            : `No ${activeFilter.replace("_", " ")} found in ${toTitleCase(city)}.`}
        </p>
      </div>
    );
  }

  return (
    // The jump list sits tight above the first section (the first eyebrow lands
    // within ~one search-row height of the chip rail ÃƒÂ¢Ã¢â€šÂ¬â€ Phase 2d); sections keep
    // their own rhythm in the inner wrapper.
    <div data-testid="city-feed">
      {jumpNav}
      <div className="space-y-6">
      {displaySections.map((section, si) => {
        if (section.type === "city-separator") {
          return (
            <div
              key={section.item.id}
              className="flex items-center gap-3 py-2"
              data-testid={`separator-${section.item.id}`}
            >
              <div className="flex-1 h-px bg-border" />
              <span className="text-xs text-muted-foreground whitespace-nowrap px-2">
                More in {section.item.data.cityName}
              </span>
              <div className="flex-1 h-px bg-border" />
            </div>
          );
        }

        return (
          <BentoGroup
            key={`group-${si}`}
            taggedRun={(section as any).taggedRun}
            neighbourhood={section.neighbourhood}
            city={city}
            scheduledDate={scheduledDate}
            floatAnchor={sortMode === "recommended"}
            showExpertAnchor={Boolean(section.neighbourhood)}
            seeAllHref={neighbourhoodHref ? (slug) => neighbourhoodHref(slug) : undefined}
            onSeeAll={onNeighbourhoodFilter ? (slug) => onNeighbourhoodFilter(slug) : undefined}
            onAdd={onAdd}
            onBookRec={onBookRec}
            recLabels={recLabels}
          />
        );
      })}
      </div>
    </div>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Date highlight strip ("pulled to top") ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

/** An add-on whose link opens the expert directory is an expert call-to-action (SH-1 item 11). */
function isExpertDirectoryHref(href: string | null | undefined): boolean {
  return /^\/(local-)?experts(\/|\?|$)/.test(href ?? "");
}

function DateHighlightStrip({
  scheduledDate,
  city: _city,
  onAdd: _onAdd,
}: {
  scheduledDate: string;
  /** The page's city ÃƒÂ¢Ã¢â€šÂ¬â€ kept for the mount. No seasonal city field is read. */
  city: string;
  onAdd?: (item: any) => void;
}) {
  void _city;
  void _onAdd;
  const parsedDate = new Date(scheduledDate + "T12:00:00");
  const monthIndex = parsedDate.getMonth();
  const monthName = MONTH_NAMES[monthIndex];
  const dayOfMonth = parsedDate.getDate();
  const label = `On ${monthName} ${dayOfMonth} ÃƒÂ¢Ã¢â€šÂ¬â€ pulled to the top`;

  // R-07: the traveler payload has no seasonal title, so this strip does not invent one.
  // It stays mounted only behind SEASONAL_WRITER_LIVE.
  return (
    <div data-testid="date-highlight-strip">
      <div className="text-[11px] text-muted-foreground mb-2 px-0.5">{label}</div>
    </div>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Trip-level complements strip ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

interface AddOn {
  icon: string;
  label: string;
  badge: string;
  /** Absent when the add-on books through the agent rail (Ãƒâ€šÂ§16) instead of linking out. */
  href?: string;
  variant: "platform" | "affiliate";
  isExternal?: boolean;
  partner?: string;
}

function trackAddonClick(partner: string, city: string) {
  fetch("/api/affiliates/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ partner, destination: city }),
  }).catch(() => {});
}

function buildAddOns(city: string): AddOn[] {
  const citySlug = encodeURIComponent(city.toLowerCase().replace(/\s+/g, "-"));
  const cityParam = encodeURIComponent(city);

  return [
    {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€šÂ±",
      label: "eSIM for travel",
      badge: "via Airalo",
      href: `https://www.airalo.com/?utm_source=traveloure&utm_medium=addon_strip&utm_campaign=${citySlug}`,
      variant: "affiliate",
      isExternal: true,
      partner: "airalo",
    },
    {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÆ’Â¢ÃƒÂ¢Ã¢â‚¬Å¡Â¬Ãƒâ€šÂºÃƒâ€šÂ¡",
      label: "Travel insurance",
      badge: "via SafetyWing",
      href: `https://safetywing.com/nomad-insurance?referenceID=travelpayouts&utm_source=traveloure&utm_medium=addon_strip&utm_campaign=${citySlug}`,
      variant: "affiliate",
      isExternal: true,
      partner: "safetywing",
    },
    {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸Ãƒâ€šÂ§Ãƒâ€šÂ³",
      label: "Luggage storage",
      badge: "via Bounce",
      href: `https://usebounce.com/city/${citySlug}?utm_source=traveloure&utm_medium=addon_strip`,
      variant: "affiliate",
      isExternal: true,
      partner: "bounce",
    },
  ];
}

function buildContentAddOn(highlight: string | null | undefined, city: string): AddOn | null {
  if (!highlight) return null;
  const h = highlight.toLowerCase();
  const cityParam = encodeURIComponent(city);

  if (h.includes("blossom") || h.includes("sakura") || h.includes("cherry")) {
    return {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“ÃƒÆ’Ã¢â‚¬Â¹Ãƒâ€¦â€œ",
      label: "Kimono rental",
      badge: "ÃƒÂ¢Ã¢â‚¬Â â€˜ for blossom season",
      href: `/experiences?city=${cityParam}&q=kimono+rental`,
      variant: "platform",
      partner: "platform-kimono",
    };
  }
  if (h.includes("snow") || h.includes("winter") || h.includes("ski")) {
    return {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÆ’â€¦Ãƒâ€šÂ½Ãƒâ€šÂ¿",
      label: "Winter gear rental",
      badge: "ÃƒÂ¢Ã¢â‚¬Â â€˜ for winter",
      href: `/experiences?city=${cityParam}&q=winter+gear+rental`,
      variant: "platform",
      partner: "platform-winter-gear",
    };
  }
  if (h.includes("festival") || h.includes("matsuri") || h.includes("carnival")) {
    return {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸ÃƒÆ’â€¦Ãƒâ€šÂ½ÃƒÆ’Â¢ÃƒÂ¢Ã¢â‚¬Å¡Â¬Ãƒâ€šÂ¹",
      label: "Festival guide",
      badge: "ÃƒÂ¢Ã¢â‚¬Â â€˜ for festival season",
      href: `/experts?city=${cityParam}&specialty=festivals`,
      variant: "platform",
      partner: "platform-festival",
    };
  }
  if (h.includes("autumn") || h.includes("fall") || h.includes("foliage")) {
    return {
      icon: "ÃƒÆ’Ã†â€™Ãƒâ€šÂ°ÃƒÆ’â€¦Ãƒâ€šÂ¸Ãƒâ€šÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â‚¬Å¡Â¬Ãƒâ€¦Â¡",
      label: "Foliage photography tour",
      badge: "ÃƒÂ¢Ã¢â‚¬Â â€˜ peak autumn color",
      href: `/experiences?city=${cityParam}&q=foliage+photography+tour`,
      variant: "platform",
      partner: "platform-foliage",
    };
  }
  return null;
}

function TripComplementsStrip({
  city,
  highlight,
}: {
  city: string;
  highlight?: string | null;
}) {
  const staticAddOns = buildAddOns(city);
  // SH-1 item 11: the "Festival guide" add-on sends the traveler to the expert directory, so it
  // draws only when this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city });
  const contentAddOnCandidate = buildContentAddOn(highlight, city);
  const contentAddOn =
    contentAddOnCandidate && isExpertDirectoryHref(contentAddOnCandidate.href) && !expertAvailable
      ? null
      : contentAddOnCandidate;
  const addOns: AddOn[] = contentAddOn ? [contentAddOn, ...staticAddOns] : staticAddOns;

  return (
    <div data-testid="trip-complements-strip">
      <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-widest mb-2.5 px-0.5">
        COMPLETE YOUR {city.toUpperCase()} TRIP Ãƒâ€šÂ· complements any itinerary
      </div>
      <div className="flex gap-2.5 flex-wrap">
        {/* SH-1 item 10: no "Airport transfer Ãƒâ€šÂ· Book via agent" card ÃƒÂ¢Ã¢â€šÂ¬â€ nothing in this strip can reach the
            booking-agent rail. */}
        {addOns.map((addon) => (
            <a
              key={addon.label}
              href={addon.href}
              target={addon.isExternal ? "_blank" : undefined}
              rel={addon.isExternal ? "noopener noreferrer" : undefined}
              onClick={() => addon.partner && trackAddonClick(addon.partner, city)}
              className="flex-1 min-w-[150px] bg-card border border-border rounded-xl p-3 hover:shadow-sm transition-shadow"
              data-testid={`addon-${addon.label.toLowerCase().replace(/\s+/g, "-")}`}
            >
              <AddOnFace addon={addon} />
            </a>
        ))}
      </div>
    </div>
  );
}

function AddOnFace({ addon }: { addon: AddOn }) {
  return (
    <>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-xl">{addon.icon}</span>
        <span className="font-semibold text-[13px]">{addon.label}</span>
      </div>
      <span
        className={cn(
          "text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide",
          addon.variant === "platform"
            ? "bg-teal-50 text-teal-700"
            : "bg-blue-50 text-blue-700",
        )}
      >
        {addon.badge}
      </span>
    </>
  );
}

// ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Page ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬

export default function DiscoverLocationPage() {
  const params = useParams<{ city: string }>();
  const searchString = useSearch();
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(searchString);
  const country = searchParams.get("country");
  // A shared ?gem=<id> link: the page (not the card list) owns it, so an off-list gem still opens its Details view.
  const sharedGemId = searchParams.get("gem");
  const closeSharedGem = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("gem");
    navigate(`${url.pathname}${url.search}`, { replace: true });
  };
  const scheduledDate = searchParams.get("date");
  const cityRaw = params?.city ?? "";
  const city = decodeURIComponent(cityRaw);
  const displayCity = toTitleCase(city);

  // Trip context feeds the read-only "where" field (city + trip dates); the
  // "where" field never WRITES the trip ÃƒÂ¢Ã¢â€šÂ¬â€ browse is fixed to the route's city.
  const [tripCtx] = useTripContext();

  useEffect(() => {
    if (city) trackCityView(city, toTitleCase(city));
  }, [city]);

  const handleDismissDate = () => {
    const next = new URLSearchParams(searchString);
    next.delete("date");
    const qs = next.toString();
    navigate(`/discover/location/${cityRaw}${qs ? `?${qs}` : ""}`);
  };

  // See-all-as-filter (2026-08-26-see-all-is-filter): the active neighbourhood
  // lives in the URL (?neighborhood=<slug>), NOT a new route ÃƒÂ¢Ã¢â€šÂ¬â€ so it survives a
  // reload and browser-back clears it. `buildNeighbourhoodHref` preserves every
  // other param (date/country); `setNeighbourhoodFilter` navigates to it.
  const neighbourhoodFilter = searchParams.get("neighborhood");
  const themeParsed = parseDiscoverThemeParam(searchParams.get(SERVICES_BROWSE_THEME_PARAM) ?? undefined);
  const selectedThemeSlugs = themeParsed.ok ? themeParsed.slugs : [];
  // CN-1c-UI: the listing-type filter lives in the URL (?serviceType=) and is sent to the location read as it is.
  const serviceType = serviceTypeFromUrl(searchParams);
  const setServiceType = (next: string) => {
    const qs = withServiceType(new URLSearchParams(searchString), next).toString();
    navigate(`/discover/location/${cityRaw}${qs ? `?${qs}` : ""}`);
  };
  const setThemeSlugs = (next: string[]) => {
    const params = new URLSearchParams(searchString);
    if (next.length > 0) params.set(SERVICES_BROWSE_THEME_PARAM, next.join(","));
    else params.delete(SERVICES_BROWSE_THEME_PARAM);
    const qs = params.toString();
    navigate(`/discover/location/${cityRaw}${qs ? `?${qs}` : ""}`);
  };
  const buildNeighbourhoodHref = (slug: string | null): string => {
    const next = new URLSearchParams(searchString);
    if (slug) next.set("neighborhood", slug);
    else next.delete("neighborhood");
    const qs = next.toString();
    return `/discover/location/${cityRaw}${qs ? `?${qs}` : ""}`;
  };
  const setNeighbourhoodFilter = (slug: string | null) => {
    navigate(buildNeighbourhoodHref(slug));
  };

  const [activeFilter, setActiveFilter] = useState("all");
  // Popover filters (Phase 2c): price band + sort. Defaults are pass-throughs.
  const [priceFilter, setPriceFilter] = useState("any");
  const [sortMode, setSortMode] = useState("recommended");
  // Free-text "what" search ÃƒÂ¢Ã¢â€šÂ¬â€ a light, client-side narrow of the page (never a
  // trip write, never a new query param). Empty query = byte-identical to before.
  // R4-9 (round 4): `/search?q=ÃƒÂ¢Ã¢â€šÂ¬Â¦` lands here with its query ÃƒÂ¢Ã¢â€šÂ¬â€ the box starts with it.
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("q")?.slice(0, 120) ?? "" : "";
    } catch {
      return "";
    }
  });

  const [addToExperienceOpen, setAddToExperienceOpen] = useState(false);
  const [addToExperienceItem, setAddToExperienceItem] = useState<any>(null);

  // GATE-1 (ledger `2026-11-03-gate1-partner1`): waitlist + signed out ÃƒÂ¢Ã¢â‚¬Â¡â€™ "Save to plan" ÃƒÂ¢Ã¢â€šÂ¬â€ a toast, never the dialog.
  const browseSave = useBrowseSaveToPlan();
  const handleAdd =
    browseSave.wrapAdd((item: any) => {
      setAddToExperienceItem(item);
      setAddToExperienceOpen(true);
    }) ?? (() => {});

  // Feed-composition knobs ÃƒÂ¢Ã¢â€šÂ¬â€ admin rows (platform_settings), code defaults.
  const { data: feedConfigData } = useQuery<FeedCompositionConfig>({
    queryKey: ["/api/feed-composition-config"],
    queryFn: async () => {
      const res = await fetch("/api/feed-composition-config");
      if (!res.ok) return DEFAULT_FEED_COMPOSITION_CONFIG;
      return res.json();
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  const feedConfig = feedConfigData ?? DEFAULT_FEED_COMPOSITION_CONFIG;

  // QA round 3 ruling 2: the recruitment cards are off the traveler feed, so the offering-type read
  // that only labelled them ("Local guide wanted in {nb}") has no reader and is gone with them. A
  // query nobody reads is the Ãƒâ€šÂ§18c shape.

  const { settings: marketStatusSettings } = useMarketStatusSettings();
  const { data, isLoading, error } = useQuery<LocationViewPayload>({
    queryKey: ["/api/discover/location", city, country, serviceType],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (country) qs.set("country", country);
      if (serviceType) qs.set(SERVICE_TYPE_FILTER_PARAM, serviceType);
      const res = await fetch(
        `/api/discover/location/${encodeURIComponent(city)}${qs.toString() ? `?${qs.toString()}` : ""}`,
      );
      if (!res.ok) throw new Error(await readFailureMessage(res, `Location view fetch failed: ${res.status}`));
      return res.json();
    },
    enabled: !!city,
  });

  const heroCountry = country ?? data?.country ?? null;


  // Experts for this city
  const { data: expertsData } = useQuery<any[]>({
    queryKey: ["/api/experts", { location: city }],
    queryFn: async () => {
      const res = await fetch(`/api/experts?location=${encodeURIComponent(city)}`);
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!city,
    staleTime: 10 * 60 * 1000,
  });

  // The city feed's package lane (`expert_templates`) RETIRED ÃƒÂ¢Ã¢â€šÂ¬â€ ledger
  // 2026-09-03-expert-templates-consumer-sunset. Nothing fetches that product any more, so
  // the `package` tile has no source and the city-wide ready-made fill has nothing to add.
  // An empty aisle is honest (Ãƒâ€šÂ§13); a tile linking to a route that no longer exists is not.
  // Wiring the surviving `ready_made_trips` store lane into this feed is its own change.


  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Derived feed data ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  const neighborhoods = data?.neighborhoods?.data ?? [];
  const allGems = data?.gems?.data ?? [];
  const experts = expertsData ?? [];
  const events = data?.events?.data?.events ?? [];
  const supplyHotels = data?.recommendations?.data?.hotels ?? [];
  const supplyActivities = data?.recommendations?.data?.activities ?? [];
  const platformServices = data?.services?.data ?? [];
  const { data: experienceThemeCatalog } = useQuery<{ themes: { id: string; slug: string; label: string }[] }>({
    queryKey: ["/api/experience-themes"],
    staleTime: 5 * 60_000,
  });
  // TB2.6: the chips are instant (URL state); the REQUEST keys on the slugs settled 300 ms after the last press.
  const settledThemeParam = useDebouncedValue(selectedThemeSlugs.join(","), DISCOVER_THEME_DEBOUNCE_MS);
  const { data: themedDiscover, isError: themedDiscoverError, error: themedDiscoverQueryError } = useQuery<{ services: any[] }>({
    queryKey: ["/api/discover", "location-theme", city, settledThemeParam, serviceType],
    enabled: settledThemeParam.length > 0 && !!city,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("location", city);
      params.set(SERVICES_BROWSE_THEME_PARAM, settledThemeParam);
      if (serviceType) params.set(SERVICE_TYPE_FILTER_PARAM, serviceType);
      params.set("limit", "50");
      const res = await fetch(`/api/discover?${params.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message || "Failed to fetch");
      }
      return res.json();
    },
  });
  // No theme selected: the location payload, which includes listings with no theme.
  // A selected theme asks /api/discover so the filter is server-side and the location cache stays untouched.
  const servicesForFeed = selectedThemeSlugs.length > 0 ? (themedDiscover?.services ?? []) : platformServices;
  // Trailhead T4.3: published external stubs + the render-time trend headline.
  const externalTrendContext = data?.externalStubs?.data?.trendContext ?? null;
  const externalStubs = data?.externalStubs?.data?.stubs ?? [];

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Engine recommendations (discover_location / discover_date surface) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // expertEndorsedKeys passes local expert IDs so the server boosts offerings
  // endorsed by those experts ÃƒÂ¢Ã¢â€šÂ¬â€ the authoritative endorsement signal driving
  // both the slot ranking and the lead-expert pick. Candidates arrive in the
  // engine's ranked order; this page renders them natively, it does not rank.
  //
  // D1 (date mode): when the traveler arrived with a ?date=, the slot switches
  // to the discover_date surface (POST /api/upsell/discover-date), where
  // dateRange is a HARD availability filter, not a ranking weight ÃƒÂ¢Ã¢â€šÂ¬â€ offerings
  // whose category needs date-specific inventory with none on the requested
  // date are dropped server-side. Contract (discoverDateBodySchema):
  // { city: string (required, market scope), dateRange: { start: ISO, end?: ISO }
  //   (required), cartItems?, userProfile?, expertEndorsedKeys?, tripId?, ÃƒÂ¢Ã¢â€šÂ¬Â¦ } ÃƒÂ¢Ã¢â€šÂ¬â€
  // city-scoped, NOT neighborhoodId-scoped like discover_location. The response
  // is the same ranked-candidates shape, so rendering below is unchanged.
  // Without a date, the neighborhood-focused discover_location call is
  // exactly as before.
  const upsellSurface = scheduledDate ? ("discover_date" as const) : ("discover_location" as const);
  const expertEndorsedKeys = experts.map((e: any) => String(e.id ?? e.userId ?? e.user_id)).filter(Boolean);
  const discoverySlotResult = useUpsellSlot(upsellSurface, {
    contextPayload: scheduledDate
      ? {
          city,
          dateRange: { start: scheduledDate },
          expertEndorsedKeys,
        }
      : {
          ...(neighborhoods[0]?.id
            ? { neighborhoodId: String(neighborhoods[0].id) }
            : { neighborhoodId: city.toLowerCase().replace(/\s+/g, "-") }),
          expertEndorsedKeys,
        },
    enabled: !!data,
  });

  const handleBookRecommendation = (c: { offeringId: string; categoryKey: string }) => {
    discoverySlotResult.logClick(c.offeringId);
    // Carry the FEED's city into the services surface as `location` (the param the
    // /services page filters on). Without it, Book-now dropped which city the traveler was
    // browsing and landed on an un-scoped catalog.
    //
    // Built by the ONE `/services` URL builder (lane L22, ledger `2026-09-07-doors-pass-tripid`;
    // Ãƒâ€šÂ§18 rule 1) ÃƒÂ¢Ã¢â€šÂ¬â€ this was the last surface hand-assembling that query string beside the two
    // names `services-browse.ts` already owned.
    //
    // Ãƒâ€šÂ§13 ÃƒÂ¢Ã¢â€šÂ¬â€ IT PASSES NO `tripId`, DELIBERATELY. This page is a city feed and holds no plan: it
    // never reads one off the URL and never resolves one. Passing an inferred "probably active"
    // plan here would file an add against a plan the traveler did not choose on this screen.
    navigate(
      buildServicesBrowseHref({
        categoryKey: c.categoryKey,
        location: city,
      }),
    );
  };

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Injected-element payloads for the composition layer ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // Lead expert: derived from the top slot candidate's categoryKey ÃƒÂ¢Ã¢â€šÂ¬â€ the
  // server ranked the offering endorsed by local experts, so the expert whose
  // specialties overlap the top offering is the authoritative neighbourhood
  // lead. Falls back to the first expert when no overlap is found.
  const leadExpert = experts.length > 0
    ? (() => {
        const topCategoryKey = discoverySlotResult.candidates[0]?.categoryKey ?? "";
        return (topCategoryKey
          ? (experts.find((e: any) =>
              (e.specialties as string[] | undefined)?.some(
                (s) => s.toLowerCase().replace(/\s+/g, "_") === topCategoryKey
              )
            ) ?? experts[0])
          : experts[0]) as any;
      })()
    : null;

  // Exclude the lead-expert from the filler pool to avoid the same person
  // appearing twice (once as kind="expert", once as kind="lead-expert").
  const feedExperts = leadExpert
    ? experts.filter((e: any) => {
        const eId = String(e.id ?? e.userId ?? e.user_id ?? "");
        const lId = String((leadExpert as any).id ?? (leadExpert as any).userId ?? (leadExpert as any).user_id ?? "__none__");
        return eId !== lId;
      })
    : experts;

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Spine chip live-stock counts (Ãƒâ€šÂ§13: real counts from the loaded data) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // Counted over the DELIBERATE-SEARCH stream (full experts, uncapped services ÃƒÂ¢Ã¢â€šÂ¬â€
  // exactly what selecting the chip shows) with each neighbourhood's nested gems
  // expanded to their bento exposure. Zero renders NO badge, never a fabricated
  // number.
  const chipCounts: Record<string, number> = (() => {
    if (!data) return {};
    const searchStream = buildFeedStream(
      neighborhoods, allGems, experts, events, supplyHotels, supplyActivities, servicesForFeed,
      undefined,
      Number.POSITIVE_INFINITY,
    );
    const countable: FeedItem[] = searchStream.flatMap((it) => {
      if (it.kind === "neighborhood")
        return ((it.data?.gems ?? []) as any[])
          .slice(0, 4)
          .map((g) => ({ kind: "loose-gem" as FeedItem["kind"], id: `gem-${g.id}`, data: g }));
      if (it.kind === "city-separator") return [];
      return [it];
    });
    return Object.fromEntries(
      SPINE_CHIPS.map((c) => [
        c.id,
        c.id === "all" ? countable.length : countable.filter((it) => chipMatches(it, c.id)).length,
      ]),
    );
  })();

  // TB2.7: the chip counts are derived BEFORE the feed so the active chip can be reconciled against the chips the
  // rail draws ÃƒÂ¢Ã¢â€šÂ¬â€ a hidden (zero) chip never filters the feed.
  const spineFilter = effectiveSpineFilter(activeFilter, chipCounts);

  // FP-1 / B4 (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1): the mixed "all" feed keeps its
  // 4-service balance cap; a spine chip is a deliberate search and must show EVERY matching
  // approved listing, not a sample of four (that cap is why a whole approved Kyoto catalog was
  // invisible on Kyoto's own page even once it reached the payload). The same deliberate-search
  // posture applies to experts under the Experts chip: the full list, not the lead-excluded
  // filler slice (there is no separate lead-expert injection to dedupe against off "all").
  const feedItems: FeedItem[] = data
    ? buildFeedStream(
        neighborhoods, allGems,
        spineFilter === "all" ? feedExperts : experts,
        events, supplyHotels, supplyActivities, servicesForFeed,
        undefined,
        spineFilter === "all" ? undefined : Number.POSITIVE_INFINITY,
      )
    : [];

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ QA round 3 ruling 2: no recruit cards on the traveler feed ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // The wanted/recruitment slots (one recruitment tile per uncovered offering), the single `/earn`
  // card near position 9, the unstocked-neighbourhood "Wanted" hero and the empty-market expert
  // recruitment section are all gone from this page. The COMPONENTS are kept by the ruling
  // (`components/feed/wanted-slot-card.tsx`, `earn-card.tsx`, `neighbourhood-wanted-card.tsx`), for
  // an /earn lane to mount or delete ÃƒÂ¢Ã¢â€šÂ¬â€ nothing on this page renders them any more, so the two reads
  // that only fed them (`/api/offering-types/experts`, `/api/services/demand`) are gone as well: a
  // query with no reader is the Ãƒâ€šÂ§18c shape. NOTE: the retired copy is deliberately not quoted here
  // ÃƒÂ¢Ã¢â€šÂ¬â€ the source pins assert it is absent from this file, comments included.

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ One interleaved stream ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // The composition layer PLACES the injected elements into the organic
  // stream (admin-configured cadence/cap/spacing); it consumes the engine's
  // ranked order as-is and never re-ranks. Filtered views are deliberate
  // searches ÃƒÂ¢Ã¢â€šÂ¬â€ they show organic results only, but keep the neighbourhood
  // STRUCTURE: the stream passes through untouched and the bento renderer
  // filters each section per-tile (chipMatches), dropping neighbourhoods with
  // no matches (Phase 2c ÃƒÂ¢Ã¢â€šÂ¬â€ no more dissolved flat grid).
  //
  // Unstocked neighbourhoods are already in `feedItems`, in neighbourhood
  // order, and they took no filler slot. Composition runs on the stocked
  // stream only, so the lead expert, recommendation cadence and wanted-slot
  // spacing stay where they were. The markers are restored after the earn
  // card and external stubs (below), which keeps those injections on the
  // stocked index too.
  const composedItems =
    spineFilter === "all"
      ? composeDiscoverFeed(
          withoutUnstockedNeighbourhoods(feedItems),
          discoverySlotResult.candidates,
          [], // QA3 ruling 2: no wanted/recruitment slots on the traveler feed
          leadExpert,
          feedConfig,
          defaultIsRelated,
        )
      : feedItems;

  // The expert-package retag (a `sourceType: "expert_package"` recommendation joined back to
  // the fetched package row and re-emitted as a `package` tile) RETIRED with the lane ÃƒÂ¢Ã¢â€šÂ¬â€
  // ledger 2026-09-03-expert-templates-consumer-sunset. The server no longer gathers those
  // candidates either (upsell-query.service.ts), so there is nothing to re-tag.
  const cityWideReadyMade = null;
  const retagged: FeedItem[] = composedItems as FeedItem[];
  // Trailhead T4.3: published external stubs as distinct, non-bookable feed items.
  const externalStubItems: FeedItem[] = (externalStubs as any[]).map((s) => ({
    kind: "external-stub" as FeedItem["kind"],
    id: `external-stub-${s.id}`,
    data: s,
  }));

  // QA3 ruling 2: the `/earn` card that used to sit near position 9 is gone from the traveler feed.
  // External stubs are woven in AFTER it (append ÃƒÂ¢Ã¢â€šÂ¬â€ they never displace a native card or the rec
  // cadence). Distinct card treatment (CityFeedCardExternalStub) keeps them visibly separate from
  // bookable listings.
  const filteredItems: FeedItem[] = (() => {
    if (spineFilter !== "all") return retagged;
    const out = [...retagged];
    if (externalStubItems.length > 0) {
      out.splice(Math.min(12, out.length), 0, ...externalStubItems);
    }
    // QA3 ruling 2 (c): an unstocked neighbourhood is no longer re-homed into its own "Wanted"
    // section ÃƒÂ¢Ã¢â€šÂ¬â€ the section is dropped whole (no heading, no tile), so `withoutUnstockedÃƒÂ¢Ã¢â€šÂ¬Â¦` above
    // is the last word on them and nothing is spliced back in.
    return out;
  })();

  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Header: read-only "where" value (city + trip dates) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // A pen with no plan contributes no dates. A started plan shows from the market's today on.
  const whereValue = (() => {
    const market = exactOperatingMarket(displayCity);
    const dates = browseDatesFromPen(tripCtx, marketToday(market?.marketKey ?? null));
    const range = dates ? formatTripDates(dates.startDate, dates.endDate ?? undefined) : null;
    return range ? `${displayCity} Ãƒâ€šÂ· ${range}` : displayCity;
  })();


  // ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Header: light client-side narrow from the "what" search ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
  // Empty query is a pure passthrough (behaviour unchanged). A non-empty query
  // keeps structural items (neighbourhood sections + separators) and narrows the
  // free-standing content cards by visible text. Never reorders, never mutates.
  const searchNeedle = searchQuery.trim().toLowerCase();
  // R4-10 (round 4): a neighbourhood section is filtered too ÃƒÂ¢Ã¢â€šÂ¬â€ its nested gems and ready-made are matched against the
  // query (they are the section's tiles), and a section with no match drops out unless its own name matches. Before,
  // every neighbourhood passed untouched, so "temple" and "tea" showed the same bento runs.
  const visibleItems: FeedItem[] = filterFeedBySearch(filteredItems, searchNeedle);

  if (!city) {
    return (
      <BrowseShell>
        <div className="container mx-auto px-4 py-12 max-w-3xl">
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>No city specified.</AlertDescription>
          </Alert>
        </div>
      </BrowseShell>
    );
  }

  // CITY-1: one branch ÃƒÂ¢Ã¢â€šÂ¬â€ a closed operating market renders the reduced page, never the feed.
  if (data && data.marketOpen === false && data.market) {
    const closedCity = OPERATING_MARKETS.find((m) => m.marketKey === data.market)?.cityName ?? data.city;
    return (
      <BrowseShell>
        <ClosedMarketCityView market={data.market} cityName={closedCity} settings={marketStatusSettings} />
      </BrowseShell>
    );
  }

  return (
    <BrowseShell>
      {sharedGemId ? (
        <SharedGemDetails city={city} gemId={sharedGemId} onClose={closeSharedGem} onAdd={handleAdd} />
      ) : null}
      {isKyotoCity(city) ? (
        <SEOHead
          title={displayCity}
          description={KYOTO_CITY_DESCRIPTION}
          url={`/discover/location/${encodeURIComponent(city)}`}
        />
      ) : null}
      {/* ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Band (earn-grammar header + Marketplace rail) ÃƒÂ¢Ã¢â€šÂ¬â€ FULL-BLEED ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
          The band section carries its own inner `container max-w-6xl`, so it
          lives OUTSIDE the narrower body wrapper below and spans the viewport
          edge-to-edge, matching /destinations (ruling #3, 2026-08-26). */}
      {data && (
        <HeroBand
          city={city}
          heroData={data.hero?.data}
          country={heroCountry}
          scheduledDate={scheduledDate}
          onDismissDate={handleDismissDate}
        />
      )}

      {/* Phase 2d: no ÃƒÂ¢Ã¢â‚¬Â Â Back ÃƒÂ¢Ã¢â€šÂ¬â€ the Marketplace rail and browser back cover it;
          no stats row ÃƒÂ¢Ã¢â€šÂ¬â€ crowd level lives in the band eyebrow and the counts on
          the chips. The feed starts right under the search row + chip rail. */}
      <div className="container mx-auto px-4 py-6 max-w-5xl">
        {/* Loading state */}
        {isLoading && (
          <div className="space-y-4">
            <Skeleton className="h-[96px] w-full rounded-xl" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-28 rounded-xl" />
              <Skeleton className="h-9 w-24 rounded-xl" />
              <Skeleton className="h-9 w-20 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="col-span-2 h-28 rounded-xl" />
              <Skeleton className="h-44 rounded-xl" />
              <Skeleton className="h-44 rounded-xl" />
            </div>
          </div>
        )}

        {error && serviceType ? (
          // CN-1c-UI: a refused type keeps the filter on screen with the server's message, so it can be cleared.
          <ServiceTypeFilter value={serviceType} onChange={setServiceType} error={(error as Error).message} />
        ) : error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {(error as Error).message ?? "Failed to load location view."}
            </AlertDescription>
          </Alert>
        ) : null}

        {data && (
          <div className="space-y-4">
            {/* ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ "Pulled to top" date section (date mode only) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ */}
            {/* SH-1 item 8: the date strip reads the same unwritten seasonal fields ÃƒÂ¢Ã¢â€šÂ¬â€ off until a writer exists. */}
            {SEASONAL_WRITER_LIVE && scheduledDate && (
              <DateHighlightStrip
                scheduledDate={scheduledDate}
                city={city}
                onAdd={handleAdd}
              />
            )}

            {/* ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Two-field search + Filters popover ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ */}
            <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_auto] gap-2 max-w-4xl">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[color:var(--earn-muted)]" />
                <Input
                  placeholder={CATALOGUE_SEARCH_COPY.placeholder(displayCity)}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-10"
                  data-testid="input-search"
                />
              </div>
              <div className="relative">
                <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[color:var(--earn-muted)]" />
                <Input
                  readOnly
                  value={whereValue}
                  aria-label="Where you are browsing"
                  className="pl-9 h-10"
                  data-testid="input-location"
                />
              </div>
              <FiltersPopover
                price={priceFilter}
                onPrice={setPriceFilter}
                sort={sortMode}
                onSort={setSortMode}
              />
            </div>

            {/* Row 305 (CS-3 brief 8, D): the same box searches the catalogue ÃƒÂ¢Ã¢â€šÂ¬â€ one action per result. */}
            <CatalogueSearchResults city={displayCity} query={searchQuery} onAdd={handleAdd} />

            {/* ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Spine chip rail (Phase 2c ÃƒÂ¢Ã¢â€šÂ¬â€ the visible gem-type filter) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ */}
            <SpineChipRail active={spineFilter} counts={chipCounts} onSelect={setActiveFilter} />

            <ServiceTypeFilter value={serviceType} onChange={setServiceType} />
            {/* TB2.7: any selected type with no listings here says so (the concierge line, generalised). */}
            {serviceType !== "" && servicesForFeed.length === 0 && !(selectedThemeSlugs.length > 0 && !themedDiscover) && emptyServiceTypeLine(serviceType, displayCity) && (
              <p className="text-sm text-muted-foreground -mt-2 mb-4" data-testid={serviceType === "concierge" ? "text-concierge-empty" : `text-service-type-empty-${serviceType}`}>
                {emptyServiceTypeLine(serviceType, displayCity)}
              </p>
            )}

            <DiscoverThemeFilter
              themes={experienceThemeCatalog?.themes ?? []}
              selected={selectedThemeSlugs}
              onChange={setThemeSlugs}
            />
            {( !themeParsed.ok || themedDiscoverError) && (
              <p className="text-sm text-destructive mb-3" data-testid="text-theme-filter-error">
                {themedDiscoverQueryError instanceof Error ? themedDiscoverQueryError.message : "Unknown theme."}
              </p>
            )}

            {/* Lead expert, wanted slots, and engine recommendations are no
                longer stacked blocks here ÃƒÂ¢Ã¢â€šÂ¬â€ the feed-composition layer
                interleaves them into the organic stream below.
                QA3 ruling 2 (d): the empty-market expert recruitment card is gone too
                (retired copy is not quoted here: the source pin asserts its absence).
                A city with no experts and no neighbourhoods now shows the page's own
                non-recruitment empty state (the feed's honest "nothing here yet" read);
                no replacement string was introduced. */}

            {/* Trailhead T4.4: the headline over published external content now reads
                "Discover ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬Ãƒâ€šÂ¹MarketÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬Ãƒâ€šÂº" (approved copy, ledger 2026-10-31-four-copy-strings). It names the
                market and makes no trend claim. Shown under the same condition as before: a server
                trend line exists and published external stubs exist. */}
            {externalTrendContext && externalStubs.length > 0 && (
              <div
                data-testid="external-trend-context"
                className="mb-3 flex items-center gap-2 text-xs font-medium text-muted-foreground"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{DISCOVER_HEADLINE_COPY.forMarket(displayCity)}</span>
              </div>
            )}

            {/* ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ Blended bento feed (one interleaved stream) ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬ÃƒÆ’Ã†â€™Ãƒâ€šÂ¢ÃƒÂ¢Ã¢â€šÂ¬ÂÃƒÆ’Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÂ¬
                The bento is the ONLY rendering under every chip (Phase 2c):
                a chip filters each neighbourhood's bento to that kind and
                empty neighbourhoods drop out ÃƒÂ¢Ã¢â€šÂ¬â€ no dissolved flat grid. */}
            <FeedRenderer
              items={visibleItems}
              city={city}
              cityWideReadyMade={cityWideReadyMade}
              scheduledDate={scheduledDate}
              activeFilter={spineFilter}
              priceFilter={priceFilter}
              sortMode={sortMode}
              neighbourhoodFilter={neighbourhoodFilter}
              onNeighbourhoodFilter={setNeighbourhoodFilter}
              neighbourhoodHref={buildNeighbourhoodHref}
              onAdd={handleAdd}
              onBookRec={handleBookRecommendation}
              recLabels={{
                recommendedLabel: feedConfig.recommendedLabel,
                affiliateLabel: feedConfig.affiliateLabel,
              }}
            />
            {spineFilter === "all" && !neighbourhoodFilter && (
              <TripComplementsStrip city={city} highlight={null} />
            )}

          </div>
        )}

        {/* Add-to-experience dialog */}
        <AddToExperienceDialog
          item={addToExperienceItem}
          open={addToExperienceOpen}
          onOpenChange={setAddToExperienceOpen}
        />
      </div>
    </BrowseShell>
  );
}

