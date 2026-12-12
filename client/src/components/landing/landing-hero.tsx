/**
 * landing-hero.tsx — HERO v2 (landing-build lane, Phase 2 commit 1).
 * Visual of record: docs/design/landing-earn-mock.html "HERO v2"; behavior contract:
 * docs/design/LANDING_SPEC.md.
 *
 * Billboard (task-billboard-slot-types): three server-dispatched slots can render an expert listing,
 * a hidden gem, or a bookable listing. Each missing slot independently remains its credited curated
 * tile. The old overrides prop remains supported for consumers without a dispatch response.
 *
 * Override (follow-up 4, ledger `2026-09-28-billboard-override-listing`): when a real expert passes
 * the byline gate for a tile's market (GET /api/landing/billboard-experts, decided server-side), THAT
 * tile renders the expert's live listing instead — title, own lines, price as the storefront card
 * shows it, photo — with "Plan with @handle" and "View listing". Per market and per tile; a tile
 * without a qualifying expert stays curated. The live payload (GET /api/landing/hero) feeds only
 * the ticker line and the Wanted strip.
 *
 * "Where do you want to begin?" pills: the nav's BROWSE and FIND HELP sections (the same eight
 * destinations the removed entry tiles carried), read from nav-config, never retyped.
 *
 * Typed search: REMOVED by H1 (ledger `2026-10-08-h1-home-copy`) with its dev note and its curated
 * titles — search moves to the nav in its own lane. LANDING_SPEC.md §Typed-search titles is
 * historical.
 *
 * "Start a plan" calls the SAME handler the old hero used — the onPlanTrip prop opens the ONE
 * planning entry (`usePlanning().open`).
 */
import { LIVE_MARKETS_ROUTE } from "@shared/live-markets";
import { HERO_PILL_COPY, heroMarketPill } from "@shared/ticker";
import { statusSettingsFrom } from "@/lib/waitlist-markets";
import { PLAN_START_HREF, planStartClick } from "@/lib/plan-entry";
import { Fragment, useState, type ReactNode } from "react";
import { PlanActions } from "@/components/plan/PlanActions";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useBookingActionsShown, useDefaultCityPath } from "@/lib/signup-mode";
import { Sparkles } from "lucide-react";
import { useRotation } from "@/hooks/use-rotation";
import { getCityDiscoverHref } from "@/lib/city-discover-route";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { navEntryHref, navGroupsConfig, type NavLeafConfig } from "@/lib/nav-config";
import type { LandingHeroPayload } from "@shared/landing-hero";
import {
  BILLBOARD_TILES,
  billboardLabel,
  resolveBillboardCredit,
  type BillboardCredit,
  type BillboardTile,
  type PhotoAttribution,
} from "@shared/landing-billboard";
import type { PlanningSource } from "@/contexts/PlanningContext";
import type {
  BillboardMarketSelection,
  BillboardOverride,
  BillboardSlotThree,
  BillboardSlotTwo,
} from "@shared/landing-billboard-override";
import { derivePreviewPrice } from "@/lib/catalog-preview-presentation";
import { earnerProfilePath } from "@/lib/earner-address";
import { buildBillboardGemPlanningSource } from "@/lib/billboard-gem-planning";
// The ONE credit record for the repo's landing photos — never retyped into the tiles.
import LANDING_PHOTO_ATTRIBUTION from "../../../public/images/landing/ATTRIBUTION.json";
import { useExpertAvailability } from "@/lib/expert-availability";

import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
const EARN_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

type LandingHeroData = LandingHeroPayload;

/**
 * "Where do you want to begin?" — two rows of pills under the hero buttons (landing reorder,
 * ledger `2026-09-28-landing-reorder`). They replace the former eight-tile EntryStrips section
 * and DERIVE from the same navGroupsConfig BROWSE / FIND HELP sections the navbar reads, so the
 * pill set is the old tile set by construction and a route rename can never strand one (§18
 * rule 1). Labels use the nav's own i18n keys.
 */
export function heroBeginRows(): Array<{ key: "browse" | "findHelp"; items: NavLeafConfig[] }> {
  const section = (title: string) => {
    for (const group of navGroupsConfig) {
      for (const s of group.sections ?? []) if (s.title.toUpperCase() === title) return s.items;
    }
    return [];
  };
  return [
    { key: "browse", items: section("BROWSE") },
    { key: "findHelp", items: section("FIND HELP") },
  ];
}

function HeroBeginPills() {
  const { t } = useTranslation("nav");
  // The Destinations pill opens the default city feed, as the nav's own entry does.
  const defaultCityPath = useDefaultCityPath();
  const rows = heroBeginRows().filter((row) => row.items.length > 0);
  if (rows.length === 0) return null;
  const marker = { browse: t("hero.beginBrowse", "Browse"), findHelp: t("hero.beginFindHelp", "Find help") };
  return (
    <div className="mt-6" data-testid="hero-begin">
      <p className="mb-2.5 text-[17px] font-semibold" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>
        {t("hero.beginPrompt", "Where do you want to begin?")}
      </p>
      <div className="flex flex-col gap-2">
        {rows.map((row) => (
          <div key={row.key} className="flex flex-col gap-1.5 sm:flex-row sm:items-start" data-testid={`hero-begin-${row.key}`}>
            <span
              className="w-[76px] shrink-0 text-[10px] font-medium uppercase tracking-[0.12em] sm:pt-[9px]"
              style={{ fontFamily: EARN_MONO, color: "var(--earn-muted)" }}
            >
              {marker[row.key]}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {row.items.map((item) => (
                <Link
                  key={item.href}
                  href={navEntryHref(item.href, item.defaultCity, defaultCityPath)}
                  className="inline-flex min-h-[32px] items-center rounded-full border bg-white px-3 text-[12px] hover:border-[color:var(--earn-teal)] hover:text-[color:var(--earn-teal-ink)]"
                  style={{ fontFamily: EARN_MONO, borderColor: "var(--earn-border)", color: "var(--earn-ink)" }}
                  data-testid={`hero-pill-${item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                >
                  {item.i18nKey ? t(item.i18nKey, item.name) : item.name}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The billboard (landing reorder, ledger `2026-09-28-landing-reorder`, item 5): the curated tiles
 * of shared/landing-billboard.ts whose photo credit resolves from ATTRIBUTION.json. A tile whose
 * photo has no entry is not rendered (§13: never an uncredited photo).
 */
export function resolveBillboardTiles(
  attributions: readonly PhotoAttribution[] = LANDING_PHOTO_ATTRIBUTION as PhotoAttribution[],
): Array<BillboardTile & { credit: BillboardCredit }> {
  return BILLBOARD_TILES.flatMap((tile) => {
    const credit = resolveBillboardCredit(tile.imagePath, attributions);
    return credit ? [{ ...tile, credit }] : [];
  });
}

/** The PlanningSource a curated tile's occasion-specific action opens: the tile's occasion and market. */
export function billboardPlanSource(tile: BillboardTile): PlanningSource | null {
  const market = OPERATING_MARKETS.find((m) => m.marketKey === tile.marketKey);
  if (!market) return null;
  return { door: "billboard", experienceSlug: tile.occasionSlug, city: market.cityName, country: market.country };
}

/**
 * "Plan with <handle>" on an overridden tile (follow-up 4, ledger
 * `2026-09-28-billboard-override-listing`): a NEW plan with the tile's occasion and market pre-set,
 * finished as "plan with a local" and returned to that expert (Locked Decision 42 D5/D15) — the
 * slip is minted, then the traveler lands on the expert's storefront carrying `?tripId=`, where
 * the one storefront request rail assigns the expert (Locked Decision 32(b), `ensureTripAdvisorRow`).
 * The landing writes no advisor row itself: a door grants nothing. Door `billboard` (follow-up 1).
 */
export function billboardOverridePlanSource(tile: BillboardTile, override: BillboardOverride): PlanningSource | null {
  const base = billboardPlanSource(tile);
  if (!base) return null;
  return { ...base, branch: "local", returnTo: { kind: "expert", handle: override.handle } };
}

function TilePhoto({ src, onFail }: { src: string; onFail: () => void }) {
  return (
    <img
      key={src}
      src={src}
      alt=""
      aria-hidden="true"
      className="absolute inset-0 h-full w-full object-cover"
      loading="eager"
      onError={onFail}
    />
  );
}

function TileShade() {
  return (
    <div
      className="absolute inset-0"
      style={{ background: "linear-gradient(180deg,rgba(13,33,55,.15) 0%,rgba(13,33,55,.9) 100%)" }}
      aria-hidden="true"
    />
  );
}

function TileCredit({ tileKey, credit }: { tileKey: string; credit: BillboardCredit }) {
  return (
    <a
      href={credit.source}
      target="_blank"
      rel="noopener noreferrer"
      className="relative z-10 mt-2 text-[9.5px] opacity-75 hover:underline"
      style={{ fontFamily: EARN_MONO }}
      data-testid={`hero-billboard-credit-${tileKey}`}
    >
      Photo: {credit.creator} · {credit.site}
    </a>
  );
}

function RepresentativePhotoLabel({ cityName, besideBadge = false }: { cityName: string; besideBadge?: boolean }) {
  return (
    <span
      // Beside a top-right badge the label wraps short of it (at 390 px they collided).
      className={`absolute left-2.5 top-2.5 z-10 rounded-[6px] bg-black/45 px-[7px] py-[3px] text-[9px] font-medium uppercase tracking-[0.1em] ${besideBadge ? "max-w-[calc(100%-5rem)]" : ""}`}
      style={{ fontFamily: EARN_MONO }}
    >
      {billboardLabel(cityName)}
    </span>
  );
}

const TILE_FRAME = "relative flex flex-col justify-end overflow-hidden rounded-[14px] p-3 text-white";
const TILE_GROUND = { background: "var(--landing-tile-ground)" };

/**
 * The three slot labels and the card actions, through i18n (en + ja, `nav` namespace, hero.billboard.*).
 * Labels render upper-case in the mono eyebrow; the English defaults are the screenshot's words.
 */
function useBillboardCopy() {
  const { t } = useTranslation("nav");
  // COPY-1 row 6a (ledger `2026-11-04-copy1-exp-qa-swaps`): in waitlist mode the third slot promises no booking —
  // it carries no label (the slot keeps its place). The mode reads fail-closed (anything but "open" is waitlist).
  const bookingShown = useBookingActionsShown();
  return {
    slotLabels: [
      t("hero.billboard.slotLocalExpert", "Local expert").toUpperCase(),
      // SH-1 item 1: slot 2 carries no "hidden gem" claim — its eyebrow is the market's city (`slotLabel`).
      null,
      bookingShown ? t("hero.billboard.slotBookOnTraveloure", "Book on Traveloure").toUpperCase() : null,
    ] as const,
    startThisPlan: t("hero.startAPlan", "Start a plan"),
    // The handle is substituted here as well, so the label is right before i18n initialises.
    planWith: (handle: string) =>
      String(t("hero.billboard.planWith", { handle, defaultValue: "Plan with @{{handle}}" })).replace("{{handle}}", handle),
    viewListing: t("hero.billboard.viewListing", "View listing"),
    planAroundGem: t("hero.billboard.planAroundGem", "Plan around this gem"),
  };
}

/** Slot 1's eyebrow names its market: "LOCAL EXPERT · KYOTO". */
function localExpertLabel(copy: ReturnType<typeof useBillboardCopy>, cityName: string): string {
  return `${copy.slotLabels[0]} · ${cityName.toUpperCase()}`;
}

/** One visual frame for real and curated slots. Source-specific cards only supply truthful content. */
function BillboardCardFrame({
  tileKey, large, photo, representativeCity, badge, label, headline, actions, credit, titleTestId, override, dispatchSlot,
}: {
  tileKey: string;
  large: boolean;
  photo?: ReactNode;
  representativeCity?: string;
  badge?: ReactNode;
  /** Null ⇒ the slot shows no label; its line keeps its height so the layout holds. */
  label: string | null;
  headline: string;
  actions: ReactNode;
  credit?: ReactNode;
  titleTestId?: string;
  override?: string;
  dispatchSlot?: string;
}) {
  return (
    <div
      className={`${TILE_FRAME} pt-10 ${large ? "row-span-2 min-h-[330px]" : "min-h-[220px]"}`}
      style={TILE_GROUND}
      data-testid={`hero-billboard-${tileKey}`}
      data-override={override}
      data-dispatch-slot={dispatchSlot}
    >
      {photo}
      <TileShade />
      {representativeCity && <RepresentativePhotoLabel cityName={representativeCity} besideBadge={!!badge} />}
      {badge}
      <span className="relative z-10 mb-1 text-[9px] font-medium uppercase tracking-[0.1em] opacity-85" style={{ fontFamily: EARN_MONO }} data-testid={`hero-billboard-label-${tileKey}`} aria-hidden={label === null ? true : undefined}>
        {label ?? "\u00a0"}
      </span>
      <b className={`relative z-10 font-semibold leading-tight ${large ? "text-[20px]" : "text-[15px]"}`} style={{ fontFamily: FRAUNCES }} data-testid={titleTestId}>
        {headline}
      </b>
      <div className="relative z-10 mt-2 flex flex-wrap items-center gap-2">{actions}</div>
      {credit}
    </div>
  );
}

/** A CURATED tile — placeholder copy and a credited repo photo; names no expert and no price. */
function CuratedTileCard({
  tile,
  large,
  slotIndex,
  onStartPlan,
}: {
  tile: BillboardTile & { credit: BillboardCredit };
  large: boolean;
  slotIndex: number;
  onStartPlan: (source: PlanningSource) => void;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const market = OPERATING_MARKETS.find((m) => m.marketKey === tile.marketKey);
  const copy = useBillboardCopy();
  if (!market) return null;
  if (slotIndex < 0 || slotIndex > 2) throw new Error(`Unknown billboard slot ${slotIndex}`);
  const slotLabel = slotIndex === 1 ? market.cityName.toUpperCase() : copy.slotLabels[slotIndex as 0 | 2];
  return (
    <BillboardCardFrame
      tileKey={tile.key}
      large={large}
      photo={!photoFailed && <TilePhoto src={tile.imagePath} onFail={() => setPhotoFailed(true)} />}
      representativeCity={!photoFailed ? market.cityName : undefined}
      label={slotIndex === 0 ? localExpertLabel(copy, market.cityName) : slotLabel}
      headline={tile.headline}
      credit={!photoFailed && <TileCredit tileKey={tile.key} credit={tile.credit} />}
      actions={
        <Link href={PLAN_START_HREF}
          onClick={planStartClick(() => {
            const source = billboardPlanSource(tile);
            if (source) onStartPlan(source);
          })}
          className="inline-flex min-h-[36px] items-center rounded-[7px] px-2.5 text-[12px] font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          style={{ background: "var(--coral-fill)" }}
          data-testid={`hero-billboard-start-${tile.key}`}
        >
          {copy.startThisPlan}
        </Link>
      }
    />
  );
}

/**
 * An OVERRIDDEN tile — a byline-gated expert's LIVE LISTING (follow-up 4). Every value is the
 * listing's own: its title, its lines, and the price as the storefront card shows it
 * (`derivePreviewPrice`, the storefront's own derivation — never typed here; hidden when the
 * listing hides it). The listing's photo carries no third-party credit because it is the owner's
 * own; with no listing photo, or when it fails to load, the tile keeps its market's repo photo and
 * that photo's credit.
 */
function OverrideTileCard({
  tile,
  large,
  override,
  onStartPlan,
}: {
  tile: BillboardTile & { credit: BillboardCredit };
  large: boolean;
  override: BillboardOverride;
  onStartPlan: (source: PlanningSource) => void;
}) {
  const copy = useBillboardCopy();
  const [listingPhotoFailed, setListingPhotoFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const market = OPERATING_MARKETS.find((m) => m.marketKey === tile.marketKey);
  if (!market) return null;
  const { listing } = override;
  const usesListingPhoto = !!listing.imageUrl && !listingPhotoFailed;
  const price = derivePreviewPrice(listing);
  const storefront = earnerProfilePath({ handle: override.handle });
  return (
    <BillboardCardFrame
      tileKey={tile.key}
      large={large}
      override="listing"
      photo={usesListingPhoto ? (
        <TilePhoto src={listing.imageUrl!} onFail={() => setListingPhotoFailed(true)} />
      ) : (
        !fallbackFailed && <TilePhoto src={tile.imagePath} onFail={() => setFallbackFailed(true)} />
      )}
      representativeCity={!usesListingPhoto && !fallbackFailed ? market.cityName : undefined}
      label={localExpertLabel(copy, market.cityName)}
      headline={listing.title}
      titleTestId={`hero-billboard-listing-title-${tile.key}`}
      credit={!usesListingPhoto && !fallbackFailed && <TileCredit tileKey={tile.key} credit={tile.credit} />}
      actions={<>
        <Link href={PLAN_START_HREF}
          onClick={planStartClick(() => {
            const source = billboardOverridePlanSource(tile, override);
            if (source) onStartPlan(source);
          })}
          className="inline-flex min-h-[36px] items-center rounded-[7px] px-2.5 text-[12px] font-semibold text-white"
          style={{ background: "var(--coral-fill)" }}
          data-testid={`hero-billboard-plan-with-${tile.key}`}
        >
          {copy.planWith(override.handle)}
          {!price.hidden && (
            <span data-testid={`hero-billboard-price-${tile.key}`}>
              {" · "}{price.text}{price.unit ? ` ${price.unit}` : ""}
            </span>
          )}
        </Link>
        {storefront && (
          <Link
            href={storefront}
            className="inline-flex min-h-[36px] items-center rounded-[7px] border border-white/70 bg-black/20 px-2.5 text-[12px] font-semibold text-white"
            data-testid={`hero-billboard-view-listing-${tile.key}`}
          >
            {copy.viewListing}
          </Link>
        )}
      </>}
    />
  );
}

function billboardMarketSource(marketKey: string, pendingGem?: BillboardSlotTwo["gem"]): PlanningSource | null {
  const market = OPERATING_MARKETS.find((m) => m.marketKey === marketKey);
  if (!market) return null;
  if (pendingGem) {
    return {
      ...buildBillboardGemPlanningSource({ id: pendingGem.id, title: pendingGem.name, city: market.cityName }),
      door: "billboard",
      country: market.country,
    };
  }
  return { door: "billboard", city: market.cityName, country: market.country };
}

/** A byline-gated gem: its own score and only an image carrying its own attribution. */
function GemTileCard({
  tile,
  large,
  slot,
  onStartPlan,
}: {
  tile: BillboardTile & { credit: BillboardCredit };
  large: boolean;
  slot: BillboardSlotTwo;
  onStartPlan: (source: PlanningSource) => void;
}) {
  const copy = useBillboardCopy();
  const [gemPhotoFailed, setGemPhotoFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const market = OPERATING_MARKETS.find((m) => m.marketKey === slot.marketKey);
  if (!market) return null;
  const usesGemPhoto = !!slot.gem.image && !gemPhotoFailed;
  return (
    <BillboardCardFrame
      tileKey={tile.key}
      large={large}
      dispatchSlot="2"
      photo={usesGemPhoto ? (
        <TilePhoto src={slot.gem.image!.url} onFail={() => setGemPhotoFailed(true)} />
      ) : (
        !fallbackFailed && <TilePhoto src={tile.imagePath} onFail={() => setFallbackFailed(true)} />
      )}
      representativeCity={!usesGemPhoto && !fallbackFailed ? market.cityName : undefined}
      label={market.cityName.toUpperCase()}
      headline={slot.gem.name}
      actions={<Link href={PLAN_START_HREF}
        onClick={planStartClick(() => {
          const source = billboardMarketSource(slot.marketKey, slot.gem);
          if (source) onStartPlan(source);
        })}
        className="relative z-10 mt-2 inline-flex min-h-[36px] items-center self-start rounded-[7px] px-2.5 text-[12px] font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        style={{ background: "var(--coral-fill)" }}
        data-testid={`hero-billboard-plan-gem-${tile.key}`}
      >
        {copy.planAroundGem}
      </Link>}
      credit={usesGemPhoto ? (
        <span className="relative z-10 mt-2 text-[9.5px] opacity-75" style={{ fontFamily: EARN_MONO }}>
          Photo: {slot.gem.image!.attribution}
        </span>
      ) : (
        !fallbackFailed && <TileCredit tileKey={tile.key} credit={tile.credit} />
      )}
    />
  );
}

/** A directly bookable listing: its own listing data and price, never legacy expert overrides. */
function BookableTileCard({
  tile,
  large,
  slot,
}: {
  tile: BillboardTile & { credit: BillboardCredit };
  large: boolean;
  slot: BillboardSlotThree;
}) {
  const copy = useBillboardCopy();
  // Lane 2 (A-3): in waitlist mode the tile draws no Book link and no price (the copy that supports a booking).
  const bookingShown = useBookingActionsShown();
  const [listingPhotoFailed, setListingPhotoFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const market = OPERATING_MARKETS.find((m) => m.marketKey === slot.marketKey);
  if (!market) return null;
  const usesListingPhoto = !!slot.listing.imageUrl && !listingPhotoFailed;
  const price = bookingShown ? derivePreviewPrice(slot.listing) : null;
  return (
    <BillboardCardFrame
      tileKey={tile.key}
      large={large}
      dispatchSlot="3"
      photo={usesListingPhoto ? (
        <TilePhoto src={slot.listing.imageUrl!} onFail={() => setListingPhotoFailed(true)} />
      ) : (
        !fallbackFailed && <TilePhoto src={tile.imagePath} onFail={() => setFallbackFailed(true)} />
      )}
      representativeCity={!usesListingPhoto && !fallbackFailed ? market.cityName : undefined}
      badge={price && !price.hidden && (
        <span
          className="absolute right-2.5 top-2.5 z-10 rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-[color:var(--landing-photo-badge-ink)]"
          data-testid={`hero-billboard-price-${tile.key}`}
        >
          {price.text}{price.unit ? ` ${price.unit}` : ""}
        </span>
      )}
      label={copy.slotLabels[2]}
      headline={slot.listing.title}
      actions={
        // CAP-2 Phase 3: PlanActions' Book (open mode only). The listing's booking mode is decided on its detail page,
        // so the words are "Check availability".
        <PlanActions
          site="landingHero"
          city={market.cityName}
          book={{
            variant: "availability",
            href: `/services/${encodeURIComponent(slot.listing.id)}`,
            className: "relative z-10 mt-2 inline-flex min-h-[36px] items-center self-start rounded-[7px] px-2.5 text-[12px] font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
            style: { background: "var(--coral-fill)" },
            testId: `hero-billboard-book-${tile.key}`,
          }}
        />
      }
      credit={!usesListingPhoto && !fallbackFailed && <TileCredit tileKey={tile.key} credit={tile.credit} />}
    />
  );
}

export function LandingHero({
  onPlanTrip,
  onStartPlan,
}: {
  onPlanTrip: () => void;
  onStartPlan: (source: PlanningSource) => void;
}) {
  const { data: hero } = useQuery<LandingHeroData>({ queryKey: ["/api/landing/hero"] });
  const { data: override } = useQuery<{ overrides: BillboardOverride[]; marketSelection?: BillboardMarketSelection }>({
    queryKey: ["/api/landing/billboard-experts"],
  });
  return (
    <LandingHeroContent
      hero={hero ?? null}
      onPlanTrip={onPlanTrip}
      onStartPlan={onStartPlan}
      overrides={override?.overrides ?? []}
      marketSelection={override?.marketSelection}
    />
  );
}

export function LandingHeroContent({
  hero,
  onPlanTrip,
  onStartPlan = () => {},
  overrides = [],
  marketSelection,
}: {
  hero: LandingHeroData | null;
  onPlanTrip: () => void;
  onStartPlan?: (source: PlanningSource) => void;
  overrides?: readonly BillboardOverride[];
  marketSelection?: BillboardMarketSelection;
}) {
  const { t } = useTranslation("nav");
  // SH-1 item 11 (Q11.3): "Browse local experts" names no city, so it draws only when any live
  // market has an expert to ask.
  const anyExpertAvailable = useExpertAvailability("any");
  const wantedSlots = hero?.wanted ?? [];
  const [wantedFocused, setWantedFocused] = useState(false);
  const [wantedHovered, setWantedHovered] = useState(false);
  const wantedIndex = useRotation(Math.max(wantedSlots.length, 1), {
    paused: wantedSlots.length <= 1 || wantedFocused || wantedHovered,
  });
  const wanted = wantedSlots[wantedIndex] ?? null;

  // WAIT-1: the marquee market and its status come from settings (`launch_market_slug`, the live and beta lists),
  // never a hard-coded city. Until the answer arrives the pill and the ticker draw nothing (§13).
  const { data: liveMarkets } = useQuery<unknown>({ queryKey: [LIVE_MARKETS_ROUTE], retry: false });
  const marketSettings = statusSettingsFrom(liveMarkets);
  const heroPill = heroMarketPill(marketSettings);
  const defaultCityPath = useDefaultCityPath();
  const marketNames = OPERATING_MARKETS.filter((m) => m.marketKey === marketSettings.launch);
  const tiles = resolveBillboardTiles();

  // K-7: the ticker names the city; no crowd claim.
  const tickerParts = hero?.city ? [hero.city] : [];

  return (
    <section
      className="w-full px-4"
      style={{ background: "var(--earn-ground)" }}
      data-testid="landing-hero"
    >
      <div
        className="mx-auto grid max-w-[1180px] items-center gap-10 py-12 lg:grid-cols-2"
        style={{ paddingBottom: 34 }}
      >
        {/* Left: pitch + CTAs. H1 (ledger `2026-10-08-h1-home-copy`): the typed search and its dev
            note are gone — search moves to the nav in its own lane. */}
        <div>
          {heroPill && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em]"
              style={{
                fontFamily: EARN_MONO,
                color: "var(--earn-teal-ink)",
                background: "var(--earn-teal-wash)",
                borderColor: "color-mix(in srgb, var(--earn-teal) 35%, transparent)",
              }}
              data-testid="hero-beta-pill"
            >
              <i className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--earn-green)" }} />
              {heroPill}
            </span>
          )}
          {heroPill && (
            <Link
              href={defaultCityPath}
              className="ml-2 text-[12px] underline"
              style={{ color: "var(--earn-teal-ink)" }}
              data-testid="link-hero-all-markets"
            >
              {HERO_PILL_COPY.elsewhere}
            </Link>
          )}
          <h1
            className="mt-3 text-[40px] font-semibold leading-[1.03] tracking-[-0.015em] sm:text-[54px]"
            style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}
          >
            {t("hero.headline", "Any experience. Anywhere. Planned like a local.")}
          </h1>
          <p className="mb-[18px] mt-3 max-w-[500px] text-[17px]" style={{ color: "color-mix(in srgb, var(--earn-ink) 85%, var(--earn-ground))" }}>
            {t(
              "hero.subhead",
              "Tell us the occasion and the city. We build the plan around it.",
            )}
          </p>


          <div className="flex gap-2.5">
            {/* Coral 1 of 3 (ruled): the primary Plan-my-trip CTA. Same handler as ever. */}
            <Link href={PLAN_START_HREF}
              onClick={planStartClick(onPlanTrip)}
              className="inline-flex items-center gap-2 rounded-[10px] px-[18px] py-3 text-[14px] font-semibold text-white"
              style={{ background: "var(--coral-fill)" }}
              data-testid="button-plan-trip"
            >
              <Sparkles className="h-4 w-4" />
              {t("hero.startAPlan", "Start a plan")}
            </Link>
            {anyExpertAvailable && (
              <Link
                href="/experts"
                className="inline-flex items-center rounded-[10px] border px-[18px] py-3 text-[14px] font-semibold"
                style={{ borderColor: "var(--earn-border)", color: "var(--earn-ink)", background: "var(--earn-card)" }}
                data-testid="button-browse-experts"
              >
                Browse local experts
              </Link>
            )}
          </div>

          <HeroBeginPills />
        </div>

        {/* Right: live ticker + stable bento. Missing live legs become honest representative cards. */}
        <div>
          {tickerParts.length > 0 && (
            <div
              className="mb-2.5 flex items-center gap-2.5 text-[10.5px] font-medium uppercase tracking-[0.14em]"
              style={{ fontFamily: EARN_MONO, color: "var(--earn-teal-ink)" }}
              data-testid="hero-ticker"
            >
              <i
                className="h-[7px] w-[7px] rounded-full"
                style={{ background: "var(--earn-green)", boxShadow: "0 0 0 4px rgba(93,202,165,.18)" }}
              />
              {tickerParts.join(" · ")}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5" data-testid="hero-bento">
            {tiles.map((tile, i) => {
              const selectedMarket = marketSelection?.market;
              const marketKey = selectedMarket?.key;
              const dispatched = marketKey
                ? marketSelection?.slots.find((slot) => slot.slot === i + 1 && slot.marketKey === marketKey)
                : undefined;
              if (marketSelection !== undefined && selectedMarket && dispatched && tile.marketKey === dispatched.marketKey) {
                if (dispatched.slot === 1) {
                  return (
                    <OverrideTileCard
                      key={tile.key}
                      tile={tile}
                      large={i === 0}
                      override={dispatched.override}
                      onStartPlan={onStartPlan}
                    />
                  );
                }
                if (dispatched.slot === 2) {
                  return <GemTileCard key={tile.key} tile={tile} large={i === 0} slot={dispatched} onStartPlan={onStartPlan} />;
                }
                return <BookableTileCard key={tile.key} tile={tile} large={i === 0} slot={dispatched} />;
              }
              // The endpoint's dispatch is authoritative, including an empty market selection:
              // legacy overrides must not leak into its unfilled slots.
              const taken = marketSelection === undefined
                ? overrides.find((o) => o.tileKey === tile.key && o.marketKey === tile.marketKey)
                : undefined;
              return taken ? (
                <OverrideTileCard key={tile.key} tile={tile} large={i === 0} override={taken} onStartPlan={onStartPlan} />
              ) : (
                <CuratedTileCard key={tile.key} tile={tile} large={i === 0} slotIndex={i} onStartPlan={onStartPlan} />
              );
            })}

            {wanted && (
              <div
                className="col-span-2 flex items-center justify-between gap-3 rounded-[14px] border border-dashed px-3.5 py-2.5"
                style={{
                  background: "var(--earn-ground)",
                  borderColor: "var(--earn-border-dash)",
                  color: "var(--earn-ink)",
                }}
                data-testid="hero-tile-wanted"
                onMouseEnter={() => setWantedHovered(true)}
                onMouseLeave={() => setWantedHovered(false)}
                onFocusCapture={() => setWantedFocused(true)}
                onBlurCapture={() => setWantedFocused(false)}
              >
                <span className="flex flex-col">
                  <span
                    className="text-[9px] font-medium uppercase tracking-[0.1em]"
                    style={{ fontFamily: EARN_MONO, color: "var(--earn-gold-ink)" }}
                  >
                    Wanted in {wanted.city}
                  </span>
                  <b className="text-[13px]">{wanted.title}</b>
                </span>
                <Link
                  href="/earn"
                  className="whitespace-nowrap rounded-[7px] border px-[9px] py-[5px] text-[12px] font-semibold"
                  style={{
                    color: "var(--earn-gold-ink)",
                    borderColor: "color-mix(in srgb, var(--earn-gold) 40%, transparent)",
                    background: "var(--earn-gold-wash)",
                  }}
                  data-testid="hero-wanted-cta"
                >
                  Ways to earn
                </Link>
              </div>
            )}
          </div>

          <div
            className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[10.5px]"
            style={{ fontFamily: EARN_MONO, color: "var(--earn-muted)" }}
          >
            {hero?.city ? <span>{`live from the ${hero.city} feed`}</span> : null}
            <span
              className="flex items-center gap-1 whitespace-nowrap uppercase tracking-[0.14em]"
              data-testid="hero-market-ticker"
            >
              {marketNames.map((market, index) => (
                <Fragment key={market.marketKey}>
                  {index > 0 && (
                    <span className="text-[color:var(--earn-muted)]" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <Link
                    href={getCityDiscoverHref(market.cityName)}
                    className="rounded-sm text-[color:var(--earn-muted)] hover:text-[color:var(--earn-teal-ink)] hover:underline focus:text-[color:var(--earn-teal-ink)] focus-visible:text-[color:var(--earn-teal-ink)] focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--earn-teal)]"
                    aria-label={market.cityName}
                    data-testid={`hero-market-link-${market.marketKey}`}
                  >
                    {market.cityName}
                  </Link>
                </Fragment>
              ))}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
