import { useDebouncedValue, DISCOVER_THEME_DEBOUNCE_MS } from "@/hooks/use-debounced-value";
import { SPINE_CHIPS, effectiveSpineFilter, shownSpineChips } from "@/lib/spine-chips";
import { EMPTY_PLAIN_FILTERS, removePlainChip, setPlainCategory, type AreaFilter, type PlainFilters, type Relaxation } from "@shared/plain-language-search";
import { PLS_COPY, buildPlainItems, feedStarters, plainSearchShown, type PlainFeedItem } from "@/lib/plain-search";
import { PlainActiveBar, PlainQuickFilters, PlainResults, PlainSearchBox, usePlainSearch } from "@/components/plain-search/PlainSearch";
import { DISCOVER_HEADLINE_COPY } from "@shared/copy-2026-10-31";
import { neighbourhoodHomeKey } from "@/lib/wanted-slot-link";
import { FALLBACK_AREA, fallbackAreaFor, feedItemAreaKey, normalizeAreaKey } from "@/lib/feed-area";
import { heroEyebrowFragments } from "@/lib/hero-eyebrow";
import { formatTripDates } from "@/lib/trip-dates";
import { isKyotoCity, KYOTO_CITY_DESCRIPTION } from "@/lib/g02-g06-copy";
import { SEOHead } from "@/components/seo-head";
import { SEASONAL_WRITER_LIVE } from "@/lib/season-line";
import { PRICE_OPTIONS, extractTilePrice, priceMatches } from "@/lib/tile-price";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useParams, useSearch, useLocation, Link } from "wouter";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { useDefaultCityPath, useMarketStatusSettings } from "@/lib/signup-mode";
import { ClosedMarketCityView } from "@/components/waitlist/WaitlistMarkets";
import { ServiceTypeFilter } from "@/components/service-type-filter";
import { SERVICE_TYPE_FILTER_PARAM, emptyServiceTypeLine, readFailureMessage, serviceTypeFromUrl, withServiceType } from "@/lib/service-type-filter";
import { trackCityView } from "@/hooks/use-recently-viewed";
import { useQuery } from "@tanstack/react-query";
import { NAV_LEAF_ICONS } from "@/components/layout";
// L1 / LD 45 (7): the page's chrome is the console shell for a signed-in
// traveler, the public Layout for a guest — one chooser, never per-page.
import { CityFeedShell } from "@/components/city-feed-shell";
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
import { SharedGemDetails } from "@/components/details/SharedGemDetails";
import { BentoDetails } from "@/components/bento/BentoDetails";
import { earnerProfilePath } from "@/lib/earner-address";
import {
  buildFeedStream,
  filterFeedStream,
  neighbourhoodSectionNeedsWantedTile,
  withoutUnstockedNeighbourhoods,
  type FeedItem,
} from "@/lib/feed-stream";
import { appendCityWideReadyMadeFill } from "@/lib/feed-composition";
import {
  resolveBentoCompactActionState,
  type BentoCompactActionState,
} from "@/lib/bento-action-state";
import { cityFeedGate } from "@/lib/market-gate";
import { realRecommendationCandidates } from "@/lib/recommendation-products";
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

// ─── Types ───────────────────────────────────────────────────────────────────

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
  /** CITY-1: the operating market, and whether it is open (the marquee or live). Closed ⇒ the reduced page. */
  market?: string | null;
  marketOpen?: boolean;
  cityTimeZone?: string;
  fallbackArea?: { name: string; slug: string; tagline: string };
  areaCovers?: Record<string, any>;
}



// ─── Teal gradient hero ───────────────────────────────────────────────────────

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// ─── Earn-grammar header tokens (per-page pattern) ─────────────────────────────
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { BentoArea } from "@/components/bento/BentoArea";
import { BentoCardActions, addPayloadForItem } from "@/components/bento/BentoCardActions";
import { EventInterest } from "@/components/interests/InterestSignal";
import { interestRefForAddPayload, interestRefForFeedItem } from "@/lib/content-interests";
import { bentoDisplayTitle } from "@/lib/bento-photos";
import { layoutBento } from "@/lib/bento-spans";
import { oneExpertPerSection, prepareBentoGroup, stableExpertOrder, type BentoGroupModel } from "@/lib/bento-group-prep";
import { bentoPhotoKey, bentoPhotoUrl, dedupeBentoPhotos } from "@/lib/bento-photos";
import { VenuesWithEventsRow } from "@/components/venues/VenuesWithEventsRow";
import { WeekendDigestPrompt } from "@/components/weekend-digest/WeekendDigestPrompt";
const EARN_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

// Marketplace rail — Destinations (travelpulse) is the current surface here.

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

  // D1/D3: the Marketplace rail's Destinations tab lands on the default city feed. The city grid is gone, so the
  // header's small link opens the default city feed too.
  const defaultCityPath = useDefaultCityPath();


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
              {/* Coral-ink TEXT eyebrow — the mock's treatment (Phase 2d reversal:
                  the coral-only rule governs BUTTONS; text eyebrows stay coral). */}
              <div
                className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-coral-ink)] mb-1"
                style={{ fontFamily: EARN_MONO }}
              >
                {eyebrowFragments.map((frag, i) => (
                  <span key={i}>
                    {i > 0 && " \u00B7 "}
                    {frag}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1
                  style={{ fontFamily: FRAUNCES }}
                  className="text-[30px] font-semibold text-[color:var(--earn-navy)] leading-tight"
                >
                  <span data-testid="text-city-name">{displayCity}</span>
                </h1>
                {/* The city grid is gone: the link opens the default city feed, and is not drawn on that feed itself. */}
                {defaultCityPath.toLowerCase() !== `/discover/location/${city}`.toLowerCase() ? (
                  <Link
                    href={defaultCityPath}
                    className="text-[12.5px] font-semibold hover:underline"
                    style={{ color: "var(--coral-text)" }}
                    data-testid="link-all-destinations-feed"
                  >
                    All destinations {"\u2192"}
                  </Link>
                ) : null}
              </div>
              {subLine && (
                <p className="text-sm text-[color:var(--earn-muted)] mt-1 max-w-[60ch]" data-testid="text-hero-subline">
                  {subLine}
                </p>
              )}
              {datePillLabel && (
                <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-0.5 rounded-full text-[12px] bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]">
                  📅 {datePillLabel}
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
                    ✕
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Filters popover (price + sort ONLY — Phase 2c) ───────────────────────────

const SORT_OPTIONS: { id: string; label: string }[] = [
  { id: "recommended", label: "For your days" },
  { id: "price_asc", label: "Price: low to high" },
  { id: "price_desc", label: "Price: high to low" },
];

/**
 * The Filters + panel (batch 4). It is CLOSED by default and holds every filter that used to sit
 * in the page body: the listing type (All listings / Trip planning / Local concierge), the theme
 * chips, then price and sort. The gem/kind chips stay outside, on the always-visible rail.
 */
function FiltersPopover({
  price,
  onPrice,
  sort,
  onSort,
  children,
}: {
  price: string;
  onPrice: (id: string) => void;
  sort: string;
  onSort: (id: string) => void;
  children?: ReactNode;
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
        className="max-h-[min(80vh,44rem)] w-[min(24rem,calc(100vw-2rem))] space-y-4 overflow-y-auto"
        data-testid="popover-filters"
      >
        {children}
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

// ─── Spine filter chips (rendered inside FiltersPopover above) ────────────────


/**
 * Does one tile match a spine chip? DELEGATES to the canonical
 * `filterFeedStream` predicate (feed-stream.ts) on a single-item stream so the
 * category mapping (incl. the FP-1/B4b accommodation-shape rule) is never
 * re-implemented here — restating it would be §18-rule-1 derivation drift.
 * `lead-expert` is the same person as an expert, so it tests as one.
 */
function chipMatches(item: FeedItem, chipId: string): boolean {
  if (chipId === "all") return true;
  const probe: FeedItem = item.kind === "lead-expert" ? { ...item, kind: "expert" } : item;
  return filterFeedStream([probe], chipId).length > 0;
}

/** Stable price sort over a tagged run — priced tiles ordered, unpriced keep stream order after them. */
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
 * The always-visible spine chip rail (Phase 2c — moved out of the Filters
 * popover). Earn-tokened: teal fill on the active chip, a mono live-stock count
 * badge per chip (§13: the badge renders only when the count is > 0 — an absent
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
    <div
      className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      data-testid="spine-filter-bar"
    >
      {shownSpineChips(counts).map((chip) => {
        const count = counts[chip.id] ?? 0;
        const isActive = active === chip.id;
        return (
          <button
            key={chip.id}
            onClick={() => onSelect(chip.id)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap border min-h-[44px] sm:min-h-0",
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

// ─── Injected cards ─────────────────────────────────────────────────────────
// RecommendationCard have been converged onto the card family + feed/* panels
// wanted-slot and earn are off this page; their components are kept, unmounted.) BentoTile below
// dispatches to them; the anchor treatment is chosen by the bento renderer.
// ─── Filler card (non-neighborhood) ──────────────────────────────────────────

interface RecLabels {
  recommendedLabel: string;
  affiliateLabel: string;
}

/**
 * Renders ONE bento tile. Dispatches by feed kind onto the converged card
 * family + feed/* panels. `isAnchor` renders the lead treatment for the tile
 * anchor; anything else → its normal family card, span-emphasised by the grid).
 */
const FILLER_KINDS = new Set<FeedItem["kind"]>(["loose-gem","expert","event","supply-hotel","supply-activity","vendor-service","recommendation","wanted-slot","lead-expert","earn-card","package","external-stub"]);

function BentoGroup({
  model,
  photoFor,
  city,
  scheduledDate,
  seeAllHref,
  onSeeAll,
  onAdd,
  cityTimeZone,
  areaCovers,
}: {
  /** The prepared, packed area (built by `prepareBentoGroup` + `layoutBento` above). */
  model: BentoGroupModel;
  /** Page-level photo answer: deduped across EVERY area, first tile to claim a URL keeps it. */
  photoFor: (item: FeedItem) => string | null;
  city: string;
  scheduledDate?: string | null;
  /** Real URL for the See-all link (middle-click / gate-friendly); onSeeAll does the SPA nav. */
  seeAllHref?: (slug: string) => string;
  onSeeAll?: (slug: string) => void;
  onAdd: (item: any) => void;
  cityTimeZone?: string | null;
  areaCovers?: Record<string, any> | null;
}) {
  const [, navigate] = useLocation();
  const [detailsItem, setDetailsItem] = useState<FeedItem | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // B6: closing the sheet returns focus to the control that opened it.
  const detailsReturnFocus = useRef<HTMLElement | null>(null);
  const closeDetails = () => {
    setDetailsOpen(false);
    const target = detailsReturnFocus.current;
    window.setTimeout(() => target?.focus?.(), 0);
  };
  const { areaName, areaTitle, areaSlug, placements } = model;

  // B1: Details routes by kind. A package and an expert are real pages; an external stub opens
  // its source (its old card had no detail view); everything else opens the ONE Details view.
  const openDetails = (item: FeedItem) => {
    const data: any = item?.data ?? {};
    if (item.kind === "package") {
      navigate(`/ready-made/${data.id ?? String(item.id).replace(/^package-/, "")}`);
      return;
    }
    if (item.kind === "expert" || item.kind === "lead-expert") {
      navigate(earnerProfilePath(data) ?? "/experts");
      return;
    }
    if (item.kind === "external-stub") {
      const source = typeof data.sourceUrl === "string" ? data.sourceUrl : null;
      if (source) window.open(source, "_blank", "noopener,noreferrer");
      return;
    }
    // Everything else (gem, event, service, supply, recommendation) opens the ONE sheet:
    // BentoDetails routes each kind, and a recommendation keeps its own why-dialog.
    detailsReturnFocus.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetailsItem(item);
    setDetailsOpen(true);
  };

  const actionsFor = (item: any, kind: string) => (
    <BentoCardActions
      item={item}
      kind={kind}
      city={city}
      areaName={areaName}
      onAdd={onAdd}
      onDetails={openDetails}
    />
  );
  // Events only: a place, a stay or an expert has no interest ref, so nothing is drawn on its tile.
  const signalFor = (item: any, kind: string) => {
    const eventRef = interestRefForFeedItem(item, kind);
    if (!eventRef) return null;
    const feedCity = city || areaName;
    return (
      <EventInterest
        eventRef={eventRef}
        city={toTitleCase(feedCity)}
        onAddToPlan={onAdd ? () => onAdd(addPayloadForItem(item, bentoDisplayTitle(item), feedCity, true)) : undefined}
      />
    );
  };
  return (
    <>
      <BentoArea
        area={areaName}
        slug={areaSlug}
        title={areaTitle}
        count={placements.filter((p) => p.container !== "A").length}
        placements={placements}
        actionsFor={actionsFor}
        signalFor={signalFor}
        photoFor={photoFor}
        city={city}
        cityTimeZone={cityTimeZone}
        areaCovers={areaCovers}
        onOpen={openDetails}
        seeAllHref={areaSlug && seeAllHref ? seeAllHref(areaSlug) : undefined}
        onSeeAll={areaSlug && onSeeAll ? () => onSeeAll(areaSlug) : undefined}
      />
      <BentoDetails
        item={detailsItem}
        open={detailsOpen}
        onClose={closeDetails}
        city={city}
        area={areaName}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
      />
    </>
  );
}

// ─── Bento feed renderer ──────────────────────────────────────────────────────

/** A neighbourhood's nested gems as loose-gem tiles — the bento section is the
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
 * R4-10 (round 4): the city page's search narrow, pure. Empty needle ⇒ the items unchanged. A neighbourhood section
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
 * Walks the ALREADY-COMPOSED stream in order — it NEVER re-orders or drops on
 * the default view. A neighbourhood marker OPENS its bento section: the
 * neighbourhood's own nested gems become the run's leading tiles (the legacy
 * NeighborhoodContainer + "IN {nb}" list are gone — the bento is the only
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
  fallbackArea = FALLBACK_AREA,
  cityTimeZone,
  areaCovers,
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
  fallbackArea?: { name: string; slug: string; tagline: string };
  cityTimeZone?: string | null;
  areaCovers?: Record<string, any> | null;
}) {
  // F1: grid math must only see renderable items — an unrenderable kind would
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
  const streamItems: FeedItem[] = [];
  const areaGroups = new Map<string, GroupSection>();
  const addGroup = (neighbourhood: any): GroupSection => {
    const section: GroupSection = { type: "group", items: [], neighbourhood };
    sections.push(section);
    const key = normalizeAreaKey(neighbourhoodHomeKey(neighbourhood));
    if (key && !areaGroups.has(key)) areaGroups.set(key, section);
    return section;
  };
  const fallback: GroupSection = {
    type: "group",
    items: [],
    neighbourhood: { ...fallbackArea, id: fallbackArea.slug },
  };

  for (const item of renderableItems) {
    if (item.kind === "neighborhood") {
      const section = addGroup(item.data);
      // The neighbourhood's own gems lead its bento run (single rendering).
      // A ready-made carried on the neighbourhood record joins that run; the
      // hero rule floats it when no eligible expert is in the section.
      section.items.push(...nestedGemItems(item.data), ...nestedReadyMadeItems(item.data));
    } else if (item.kind === "city-separator") {
      sections.push({ type: "city-separator", item });
    } else {
      streamItems.push(item);
    }
  }

  // A card's section is its OWN stored area, never the stream position before the next marker.
  // No area value -> the named fallback, never a neighbouring area. This is deliberately decided
  // before prepareBentoGroup/layoutBento, so an anchor slot can never re-home a card.
  for (const item of streamItems) {
    const key = feedItemAreaKey(item);
    const target = (key ? areaGroups.get(key) : undefined) ?? fallback;
    target.items.push(item);
  }
  if (fallback.items.length > 0) sections.push(fallback);

  // Phase 2d: a wanted slot NAMES a specific neighbourhood — re-home it to that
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
  // section — a filtered-out tile leaves a gap in the order sequence, never a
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

  // The neighbourhoods that render under the gem/price filters (drop-out aware), computed BEFORE
  // the neighbourhood-only narrowing so a filtered view can still list every neighbourhood.
  const jumpTargets = renderedSections
    .filter((s): s is GroupSection & { taggedRun: any[] } => s.type === "group" && !!s.neighbourhood)
    .map((s) => ({
      slug: String(s.neighbourhood.slug ?? s.neighbourhood.id ?? ""),
      name: (s.neighbourhood.name ?? s.neighbourhood.neighborhood_name ?? s.neighbourhood.neighborhoodName ?? "") as string,
    }))
    .filter((t) => t.slug && t.name);

  // See-all-as-filter: when ?neighborhood=<slug> is set, render ONLY that
  // section (and no separators). Gem/price filters still apply within it; the
  // area chips stay visible so the whole city is one tap away.
  const nbFilterActive = !!neighbourhoodFilter && jumpTargets.some((t) => t.slug === neighbourhoodFilter);
  const displaySections = nbFilterActive
    ? renderedSections.filter(
        (s) => s.type === "group" && sectionKey(s.neighbourhood) === neighbourhoodFilter,
      )
    : renderedSections;

  const anyGroupRendered = displaySections.some((s) => s.type === "group");

  // ── Prepare + pack EVERY area before rendering any of them ────────────────
  // The photo dedupe below has to see the whole page, not one section at a time, so the model
  // (tiles + layoutBento placements) is built once here and handed to the renderer.
  const floatAnchor = sortMode === "recommended";
  const prepared = renderedSections.map((s) =>
    s.type === "group" ? prepareBentoGroup((s as any).taggedRun ?? [], s.neighbourhood, city, floatAnchor) : null,
  );
  // One expert per section, decided over the WHOLE page before any section is packed, so an area
  // filter shows the same expert in a section as the unfiltered page does. The Experts chip is a
  // deliberate search for experts and keeps every one of them.
  const spread = activeFilter === "experts" ? prepared : oneExpertPerSection(prepared);
  const allModels: (BentoGroupModel | null)[] = spread.map((prep) =>
    prep ? { ...prep, placements: layoutBento(prep.layoutItems, new Set<string>()) } : null,
  );
  const displayModels = displaySections.map((s) => allModels[renderedSections.indexOf(s)] ?? null);

  // No photo may appear twice on the page: first tile to claim a URL keeps it, later tiles fall
  // back to the navy title panel. The order is the page's own render order.
  const photoEntries: { key: string; url: string | null }[] = [];
  for (const model of displayModels) {
    if (!model) continue;
    for (const placement of model.placements) {
      if (!placement.item) continue;
      photoEntries.push({ key: bentoPhotoKey(model.areaSlug, placement.item), url: bentoPhotoUrl(placement.item) });
    }
  }
  const photoByKey = dedupeBentoPhotos(photoEntries);

  // ── Area chip row: "All {City} {n}", then one chip per area with its count ──
  const areaChips = allModels.flatMap((model) =>
    model ? [{ slug: model.areaSlug, name: model.areaName, count: model.placements.filter((p) => p.container !== "A").length }] : [],
  );
  const areaTotal = areaChips.reduce((sum, chip) => sum + chip.count, 0);
  const chipBase =
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap min-h-[44px] sm:min-h-0";
  const chipIdle = "bg-[var(--earn-card)] border-[color:var(--earn-border)] text-[color:var(--earn-muted)] hover:bg-[var(--earn-chip)]";
  const chipActive = "border-transparent font-semibold bg-[var(--earn-teal)] text-white";
  const areaChipRow = areaChips.length > 0 && (
    <nav
      className="mb-6 -mx-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      aria-label="Jump to area"
      data-testid="neighbourhood-jump-list"
      data-nb-filter={neighbourhoodFilter ?? ""}
    >
      <a
        href={neighbourhoodHref ? neighbourhoodHref(null) : "#city-feed"}
        onClick={(e) => {
          if (!onNeighbourhoodFilter) return;
          e.preventDefault();
          onNeighbourhoodFilter(null);
        }}
        className={cn(chipBase, nbFilterActive ? chipIdle : chipActive)}
        data-testid="jump-all-neighbourhoods"
        data-active={nbFilterActive ? "false" : "true"}
      >
        All {toTitleCase(city)}
        <span
          className={cn(
            "inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-semibold leading-none",
            nbFilterActive ? "bg-black/5" : "bg-white/25",
          )}
          style={{ fontFamily: EARN_MONO }}
        >
          {areaTotal}
        </span>
      </a>
      {areaChips.map((chip) => {
        const isActive = neighbourhoodFilter === chip.slug;
        const switchesFilter = nbFilterActive && !!onNeighbourhoodFilter;
        return (
          <a
            key={chip.slug}
            href={`#bento-nb-${chip.slug}`}
            onClick={(e) => {
              if (!switchesFilter) return;
              e.preventDefault();
              onNeighbourhoodFilter?.(chip.slug);
            }}
            className={cn(chipBase, isActive ? chipActive : chipIdle)}
            aria-current={isActive ? "true" : undefined}
            data-testid={`jump-${chip.slug}`}
            data-active={isActive ? "true" : "false"}
          >
            {chip.name}
            <span
              className={cn(
                "inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-semibold leading-none",
                isActive ? "bg-white/25" : "bg-black/5",
              )}
              style={{ fontFamily: EARN_MONO }}
            >
              {chip.count}
            </span>
          </a>
        );
      })}
    </nav>
  );

  if (!anyGroupRendered) {
    return (
      <div data-testid="city-feed">
        {areaChipRow}
        <p className="text-sm text-muted-foreground py-8 text-center" data-testid="feed-empty-filtered">
          {nbFilterActive
            ? `No ${activeFilter === "all" ? "" : activeFilter.replace("_", " ") + " "}matches in this neighborhood.`
            : `No ${activeFilter.replace("_", " ")} found in ${toTitleCase(city)}.`}
        </p>
      </div>
    );
  }

  return (
    <div data-testid="city-feed">
      {areaChipRow}
      <div className="space-y-5">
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

          const model = displayModels[si];
          if (!model) return null;
          return (
            <BentoGroup
              key={`group-${si}`}
              model={model}
              photoFor={(item: FeedItem) => photoByKey.get(bentoPhotoKey(model.areaSlug, item)) ?? null}
              city={city}
              scheduledDate={scheduledDate}
              seeAllHref={neighbourhoodHref ? (slug) => neighbourhoodHref(slug) : undefined}
              onSeeAll={onNeighbourhoodFilter ? (slug) => onNeighbourhoodFilter(slug) : undefined}
              onAdd={onAdd}
              cityTimeZone={cityTimeZone}
              areaCovers={areaCovers}
            />
          );
        })}
      </div>
    </div>
  );
}

// ─── Date highlight strip ("pulled to top") ───────────────────────────────────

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
  /** The page's city — kept for the mount. No seasonal city field is read. */
  city: string;
  onAdd?: (item: any) => void;
}) {
  void _city;
  void _onAdd;
  const parsedDate = new Date(scheduledDate + "T12:00:00");
  const monthIndex = parsedDate.getMonth();
  const monthName = MONTH_NAMES[monthIndex];
  const dayOfMonth = parsedDate.getDate();
  const label = `On ${monthName} ${dayOfMonth} — pulled to the top`;

  // R-07: the traveler payload has no seasonal title, so this strip does not invent one.
  // It stays mounted only behind SEASONAL_WRITER_LIVE.
  return (
    <div data-testid="date-highlight-strip">
      <div className="text-[11px] text-muted-foreground mb-2 px-0.5">{label}</div>
    </div>
  );
}

// ─── Trip-level complements strip ─────────────────────────────────────────────

interface AddOn {
  icon: string;
  label: string;
  badge: string;
  /** Absent when the add-on books through the agent rail (§16) instead of linking out. */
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
      icon: "📱",
      label: "eSIM for travel",
      badge: "via Airalo",
      href: `https://www.airalo.com/?utm_source=traveloure&utm_medium=addon_strip&utm_campaign=${citySlug}`,
      variant: "affiliate",
      isExternal: true,
      partner: "airalo",
    },
    {
      icon: "🛡",
      label: "Travel insurance",
      badge: "via SafetyWing",
      href: `https://safetywing.com/nomad-insurance?referenceID=travelpayouts&utm_source=traveloure&utm_medium=addon_strip&utm_campaign=${citySlug}`,
      variant: "affiliate",
      isExternal: true,
      partner: "safetywing",
    },
    {
      icon: "🧳",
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
      icon: "👘",
      label: "Kimono rental",
      badge: "↑ for blossom season",
      href: `/experiences?city=${cityParam}&q=kimono+rental`,
      variant: "platform",
      partner: "platform-kimono",
    };
  }
  if (h.includes("snow") || h.includes("winter") || h.includes("ski")) {
    return {
      icon: "🎿",
      label: "Winter gear rental",
      badge: "↑ for winter",
      href: `/experiences?city=${cityParam}&q=winter+gear+rental`,
      variant: "platform",
      partner: "platform-winter-gear",
    };
  }
  if (h.includes("festival") || h.includes("matsuri") || h.includes("carnival")) {
    return {
      icon: "🎋",
      label: "Festival guide",
      badge: "↑ for festival season",
      href: `/experts?city=${cityParam}&specialty=festivals`,
      variant: "platform",
      partner: "platform-festival",
    };
  }
  if (h.includes("autumn") || h.includes("fall") || h.includes("foliage")) {
    return {
      icon: "🍂",
      label: "Foliage photography tour",
      badge: "↑ peak autumn color",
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
        COMPLETE YOUR {city.toUpperCase()} TRIP · complements any itinerary
      </div>
      <div className="flex gap-2.5 flex-wrap">
        {/* SH-1 item 10: no "Airport transfer · Book via agent" card — nothing in this strip can reach the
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

// ─── Page ─────────────────────────────────────────────────────────────────────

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
  // "where" field never WRITES the trip — browse is fixed to the route's city.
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
  // lives in the URL (?neighborhood=<slug>), NOT a new route — so it survives a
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

  const [activeFilter, setActiveFilterOnly] = useState("all");
  // Plain-language search: ONE filter state. The category pill is `plain.category`, mirrored into the page's
  // `activeFilter` by the two setters below and by nothing else, so a search chip and a pill cannot disagree.
  const [plain, setPlainOnly] = useState<PlainFilters>(EMPTY_PLAIN_FILTERS);
  const [plainTyped, setPlainTyped] = useState<string | null>(null);
  const [plainRestoreArea, setPlainRestoreArea] = useState<AreaFilter | null>(null);
  // The clock a search is read against, taken when the page opens (the city's zone turns it into city time).
  const [plainNow] = useState(() => new Date());
  const setPlain = (next: PlainFilters, dropped?: Relaxation) => {
    setPlainRestoreArea(dropped?.kind === "area" ? plain.area : null);
    setPlainOnly(next);
    setActiveFilterOnly(next.category?.id ?? "all");
  };
  const setActiveFilter = (id: string) => {
    const chip = SPINE_CHIPS.find((c) => c.id === id);
    setPlainRestoreArea(null);
    setPlainOnly((current) => setPlainCategory(current, id === "all" || !chip ? null : { id: chip.id, label: chip.label }));
    setActiveFilterOnly(id);
  };
  // Popover filters (Phase 2c): price band + sort. Defaults are pass-throughs.
  const [priceFilter, setPriceFilter] = useState("any");
  const [sortMode, setSortMode] = useState("recommended");
  // Free-text "what" search — a light, client-side narrow of the page (never a
  // trip write, never a new query param). Empty query = byte-identical to before.
  // R4-9 (round 4): `/search?q=…` lands here with its query — the box starts with it.
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("q")?.slice(0, 120) ?? "" : "";
    } catch {
      return "";
    }
  });

  const [addToExperienceOpen, setAddToExperienceOpen] = useState(false);
  const [addToExperienceItem, setAddToExperienceItem] = useState<any>(null);

  // GATE-1 (ledger `2026-11-03-gate1-partner1`): waitlist + signed out ⇒ "Save to plan" — a toast, never the dialog.
  const browseSave = useBrowseSaveToPlan();
  const handleAdd =
    browseSave.wrapAdd((item: any) => {
      setAddToExperienceItem(item);
      setAddToExperienceOpen(true);
    }) ?? (() => {});

  // Feed-composition knobs — admin rows (platform_settings), code defaults.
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
  // query nobody reads is the §18c shape.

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

  // The city feed's package lane (`expert_templates`) RETIRED — ledger
  // 2026-09-03-expert-templates-consumer-sunset. Nothing fetches that product any more, so
  // the `package` tile has no source and the city-wide ready-made fill has nothing to add.
  // An empty aisle is honest (§13); a tile linking to a route that no longer exists is not.
  // Wiring the surviving `ready_made_trips` store lane into this feed is its own change.


  // ── Derived feed data ───────────────────────────────────────────────────
  const neighborhoods = data?.neighborhoods?.data ?? [];
  const allGems = data?.gems?.data ?? [];
  // One stated order, so the lead and the filler expert are the same people on every load
  // whatever order the list arrives in.
  const experts = useMemo(() => stableExpertOrder(expertsData ?? []), [expertsData]);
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

  // ── Engine recommendations (discover_location / discover_date surface) ──
  // expertEndorsedKeys passes local expert IDs so the server boosts offerings
  // endorsed by those experts — the authoritative endorsement signal driving
  // both the slot ranking and the lead-expert pick. Candidates arrive in the
  // engine's ranked order; this page renders them natively, it does not rank.
  //
  // D1 (date mode): when the traveler arrived with a ?date=, the slot switches
  // to the discover_date surface (POST /api/upsell/discover-date), where
  // dateRange is a HARD availability filter, not a ranking weight — offerings
  // whose category needs date-specific inventory with none on the requested
  // date are dropped server-side. Contract (discoverDateBodySchema):
  // { city: string (required, market scope), dateRange: { start: ISO, end?: ISO }
  //   (required), cartItems?, userProfile?, expertEndorsedKeys?, tripId?, … } —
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
    // §18 rule 1) — this was the last surface hand-assembling that query string beside the two
    // names `services-browse.ts` already owned.
    //
    // §13 — IT PASSES NO `tripId`, DELIBERATELY. This page is a city feed and holds no plan: it
    // never reads one off the URL and never resolves one. Passing an inferred "probably active"
    // plan here would file an add against a plan the traveler did not choose on this screen.
    navigate(
      buildServicesBrowseHref({
        categoryKey: c.categoryKey,
        location: city,
      }),
    );
  };

  // ── Injected-element payloads for the composition layer ────────────────
  // Lead expert: derived from the top slot candidate's categoryKey — the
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

  // ── Spine chip live-stock counts (§13: real counts from the loaded data) ──
  // Counted over the DELIBERATE-SEARCH stream (full experts, uncapped services —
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
  // rail draws — a hidden (zero) chip never filters the feed.
  const spineFilter = effectiveSpineFilter(activeFilter, chipCounts);

  // Plain-language search reads the same feed payload the page already holds: no second fetch, no model call.
  const plainTimeZone = typeof data?.cityTimeZone === "string" && data.cityTimeZone ? data.cityTimeZone : null;
  const plainSource = useMemo(
    () => buildPlainItems({ neighborhoods, gems: allGems, events, services: platformServices }, displayCity),
    // The four lists come off `data`; `displayCity` names the payloads' city.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, displayCity],
  );
  const plainParseContext = useMemo(() => ({ areas: plainSource.areas, timeZoneKnown: plainTimeZone !== null }), [plainSource, plainTimeZone]);
  const plainState = usePlainSearch(plainSource.items, plain, plainTimeZone, displayCity, plainNow);
  const plainShown = plainSearchShown(plain);
  const addPlainItem = (item: PlainFeedItem) => handleAdd({ ...item.addPayload, scheduledDate });

  // FP-1 / B4 (docs/testing/PROVIDER_BATCH_EXERCISE.md, P1): the mixed "all" feed keeps its
  // 4-service balance cap; a spine chip is a deliberate search and must show EVERY matching
  // approved listing, not a sample of four (that cap is why a whole approved Kyoto catalog was
  // invisible on Kyoto's own page even once it reached the payload). The same deliberate-search
  // posture applies to experts under the Experts chip: the full list, not the lead-excluded
  // filler slice (there is no separate lead-expert injection to dedupe against off "all").
  const feedItems: FeedItem[] = data
    ? buildFeedStream(
        neighborhoods, allGems,
        spineFilter === "all" ? feedExperts.slice(0, 1) : experts,
        events, supplyHotels, supplyActivities, servicesForFeed,
        undefined,
        spineFilter === "all" ? undefined : Number.POSITIVE_INFINITY,
      )
    : [];

  // ── QA round 3 ruling 2: no recruit cards on the traveler feed ──────────
  // The wanted/recruitment slots (one recruitment tile per uncovered offering), the single `/earn`
  // card near position 9, the unstocked-neighbourhood "Wanted" hero and the empty-market expert
  // recruitment section are all gone from this page. The COMPONENTS are kept by the ruling
  // (`components/feed/wanted-slot-card.tsx`, `earn-card.tsx`, `neighbourhood-wanted-card.tsx`), for
  // an /earn lane to mount or delete — nothing on this page renders them any more, so the two reads
  // that only fed them (`/api/offering-types/experts`, `/api/services/demand`) are gone as well: a
  // query with no reader is the §18c shape. NOTE: the retired copy is deliberately not quoted here
  // — the source pins assert it is absent from this file, comments included.

  // ── One interleaved stream ──────────────────────────────────────────────
  // The composition layer PLACES the injected elements into the organic
  // stream (admin-configured cadence/cap/spacing); it consumes the engine's
  // ranked order as-is and never re-ranks. Filtered views are deliberate
  // searches — they show organic results only, but keep the neighbourhood
  // STRUCTURE: the stream passes through untouched and the bento renderer
  // filters each section per-tile (chipMatches), dropping neighbourhoods with
  // no matches (Phase 2c — no more dissolved flat grid).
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
          // P5-7b: a category candidate with no real product/offer/link in this city is not a tile.
          realRecommendationCandidates(discoverySlotResult.candidates),
          [], // QA3 ruling 2: no wanted/recruitment slots on the traveler feed
          leadExpert,
          feedConfig,
          defaultIsRelated,
        )
      : feedItems;

  // The expert-package retag (a `sourceType: "expert_package"` recommendation joined back to
  // the fetched package row and re-emitted as a `package` tile) RETIRED with the lane —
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
  // External stubs are woven in AFTER it (append — they never displace a native card or the rec
  // bookable listings.
  const filteredItems: FeedItem[] = (() => {
    if (spineFilter !== "all") return retagged;
    const out = [...retagged];
    if (externalStubItems.length > 0) {
      out.splice(Math.min(12, out.length), 0, ...externalStubItems);
    }
    // QA3 ruling 2 (c): an unstocked neighbourhood is no longer re-homed into its own "Wanted"
    // section — the section is dropped whole (no heading, no tile), so `withoutUnstocked…` above
    // is the last word on them and nothing is spliced back in.
    return out;
  })();

  // ── Header: read-only "where" value (city + trip dates) ─────────────────
  // A pen with no plan contributes no dates. A started plan shows from the market's today on.
  const whereValue = (() => {
    const market = exactOperatingMarket(displayCity);
    const dates = browseDatesFromPen(tripCtx, marketToday(market?.marketKey ?? null));
    const range = dates ? formatTripDates(dates.startDate, dates.endDate ?? undefined) : null;
    return range ? `${displayCity} · ${range}` : displayCity;
  })();


  // ── Header: light client-side narrow from the "what" search ─────────────
  // Empty query is a pure passthrough (behaviour unchanged). A non-empty query
  // keeps structural items (neighbourhood sections + separators) and narrows the
  // free-standing content cards by visible text. Never reorders, never mutates.
  const searchNeedle = searchQuery.trim().toLowerCase();
  // R4-10 (round 4): a neighbourhood section is filtered too — its nested gems and ready-made are matched against the
  // query (they are the section's tiles), and a section with no match drops out unless its own name matches. Before,
  // every neighbourhood passed untouched, so "temple" and "tea" showed the same bento runs.
  const visibleItems: FeedItem[] = filterFeedBySearch(filteredItems, searchNeedle);

  if (!city) {
    return (
      <CityFeedShell>
        <div className="container mx-auto px-4 py-12 max-w-3xl">
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>No city specified.</AlertDescription>
          </Alert>
        </div>
      </CityFeedShell>
    );
  }

  // CITY-1 / H: one branch — a closed operating market renders the reduced page, never the feed.
  // `cityFeedGate` is the ONE decision: a waitlist city draws ONLY the waitlist state (no tiles, no
  // Details, no events); a city outside the operating markets keeps its own behaviour.
  if (data && cityFeedGate(data) === "waitlist" && data.market) {
    const closedCity = OPERATING_MARKETS.find((m) => m.marketKey === data.market)?.cityName ?? data.city;
    return (
      <CityFeedShell>
        <ClosedMarketCityView market={data.market} cityName={closedCity} settings={marketStatusSettings} />
      </CityFeedShell>
    );
  }

  return (
    <CityFeedShell>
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
      {/* ── Band (earn-grammar header + Marketplace rail) — FULL-BLEED ─────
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

      {/* Phase 2d: no ← Back — the Marketplace rail and browser back cover it;
          no stats row — crowd level lives in the band eyebrow and the counts on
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

        {error ? (
          // CN-1c-UI: a refused type keeps its message on screen; the filter itself is in Filters +.
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {(error as Error).message ?? "Failed to load location view."}
            </AlertDescription>
          </Alert>
        ) : null}

        {data && (
          <div className="space-y-4">
            {/* ── "Pulled to top" date section (date mode only) ─────── */}
            {/* SH-1 item 8: the date strip reads the same unwritten seasonal fields — off until a writer exists. */}
            {SEASONAL_WRITER_LIVE && scheduledDate && (
              <DateHighlightStrip
                scheduledDate={scheduledDate}
                city={city}
                onAdd={handleAdd}
              />
            )}

            {/* Plain-language search (board-plain-language-search): the box sits above the quick filters. */}
            <div className="max-w-4xl space-y-2" data-testid="pls-feed">
              <PlainSearchBox
                placeholder={PLS_COPY.placeholder(displayCity)}
                starters={feedStarters(city)}
                parseContext={plainParseContext}
                showStarters={!plainShown}
                onSearch={(next, typed) => {
                  setPlainTyped(typed);
                  setPlain(next);
                }}
              />
              <PlainActiveBar
                filters={plain}
                count={plainShown ? plainState.results.length : null}
                timeLines={plainState.timeLines}
                onRemove={(id) => setPlain(removePlainChip(plain, id))}
                onClear={() => {
                  setPlainTyped(null);
                  setPlain(EMPTY_PLAIN_FILTERS);
                }}
              />
            </div>

            {/* ── Two-field search + Filters popover ────────────────── */}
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
              >
                {/* Batch 4: both filters live ONLY here, inside Filters +, closed by default. */}
                <div>
                  <p className="font-medium text-sm mb-2">Listing type</p>
                  <ServiceTypeFilter
                    value={serviceType}
                    onChange={setServiceType}
                    error={error && serviceType ? (error as Error).message : null}
                  />
                </div>
                <div>
                  <DiscoverThemeFilter
                    themes={experienceThemeCatalog?.themes ?? []}
                    selected={selectedThemeSlugs}
                    onChange={setThemeSlugs}
                  />
                  {(!themeParsed.ok || themedDiscoverError) && (
                    <p className="text-sm text-destructive" data-testid="text-theme-filter-error">
                      {themedDiscoverQueryError instanceof Error ? themedDiscoverQueryError.message : "Unknown theme."}
                    </p>
                  )}
                </div>
              </FiltersPopover>
            </div>

            {/* Row 305 (CS-3 brief 8, D): the same box searches the catalogue — one action per result. */}
            <CatalogueSearchResults city={displayCity} query={searchQuery} onAdd={handleAdd} />

            {/* ── Spine chip rail (Phase 2c — the visible gem-type filter) ── */}
            <PlainQuickFilters filters={plain} onChange={(next) => setPlain(next)} timeZoneKnown={plainTimeZone !== null} />
            <SpineChipRail active={spineFilter} counts={chipCounts} onSelect={setActiveFilter} />

            {/* TB2.7: any selected type with no listings here says so (the concierge line, generalised). */}
            {serviceType !== "" && servicesForFeed.length === 0 && !(selectedThemeSlugs.length > 0 && !themedDiscover) && emptyServiceTypeLine(serviceType, displayCity) && (
              <p className="text-sm text-muted-foreground -mt-2 mb-4" data-testid={serviceType === "concierge" ? "text-concierge-empty" : `text-service-type-empty-${serviceType}`}>
                {emptyServiceTypeLine(serviceType, displayCity)}
              </p>
            )}

            {/* Lead expert, wanted slots, and engine recommendations are no
                longer stacked blocks here — the feed-composition layer
                interleaves them into the organic stream below.
                QA3 ruling 2 (d): the empty-market expert recruitment card is gone too
                (retired copy is not quoted here: the source pin asserts its absence).
                A city with no experts and no neighbourhoods now shows the page's own
                non-recruitment empty state (the feed's honest "nothing here yet" read);
                no replacement string was introduced. */}

            {/* Trailhead T4.4: the headline over published external content now reads
                "Discover ‹Market›" (approved copy, ledger 2026-10-31-four-copy-strings). It names the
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

            {/* ── Blended bento feed (one interleaved stream) ─────────
                The bento is the ONLY rendering under every chip (Phase 2c):
                a chip filters each neighbourhood's bento to that kind and
                empty neighbourhoods drop out — no dissolved flat grid. */}
            {/* Migration 487: venues in this city (or the chosen area) with at least one upcoming event. Draws nothing
                when there are none. */}
            {/* #7: the weekend digest prompt. Draws nothing unless the traveler is signed in, verified, has it off
                and has not dismissed it for this city. */}
            {/* Both are browse-feed furniture, so they step aside for a plain-language search exactly as
                TripComplementsStrip below already does. #5 replaces the feed; it does not sit under these rows. */}
            {spineFilter === "all" && !plainShown && <WeekendDigestPrompt city={city} />}
            {spineFilter === "all" && !plainShown && (
              <VenuesWithEventsRow city={city} neighborhood={neighbourhoodFilter} />
            )}
            {plainShown ? (
              <PlainResults
                filters={plain}
                state={plainState}
                city={displayCity}
                typed={plainTyped}
                restoreArea={plainRestoreArea}
                onFilters={setPlain}
                onRestoreArea={() => {
                  if (plainRestoreArea) setPlain({ ...plain, area: plainRestoreArea });
                }}
                onAdd={addPlainItem}
                extraFor={(item) => {
                  const eventRef = interestRefForAddPayload(item.addPayload);
                  return eventRef ? <EventInterest eventRef={eventRef} city={displayCity} variant="row" /> : null;
                }}
              />
            ) : (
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
              fallbackArea={fallbackAreaFor(city, data)}
              cityTimeZone={data?.cityTimeZone}
              areaCovers={data?.areaCovers}
              recLabels={{
                recommendedLabel: feedConfig.recommendedLabel,
                affiliateLabel: feedConfig.affiliateLabel,
              }}
            />
            )}
            {spineFilter === "all" && !neighbourhoodFilter && !plainShown && (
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
    </CityFeedShell>
  );
}
