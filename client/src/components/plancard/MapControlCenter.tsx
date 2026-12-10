/**
 * `MapControlCenter` — THE map (surface step 5; spec v1.2 §2.3; rulings R-b, R-d; ledger
 * `2026-10-04-surface-step5-map-versions`). One component, two LAYERS, versions as a toggle, two
 * RENDERERS:
 *
 *   · PLAN LAYER: the selected day's stops numbered in day order (located stops only — an area stop
 *     is listed under "Not on the map yet", never guessed onto the map), no lines between them and
 *     no minutes (row PS-1, GC-1/B8 — legs are read in Getting around and the leg rows), the anchor
 *     marker always visible, neighbourhoods named as labelled pins while the AnchorPanel is open. Day chips above; a
 *     bottom sheet of the day's stops below, selection synced both ways.
 *   · BROWSE LAYER (toggle): listings and partner places around the plan with their own coordinates,
 *     as hollow teal markers; a card with "Add" writes `itinerary_items` (LD 39). Hosts have no
 *     coordinates, so they are a list in the sheet, never pins. "Find a host" opens this layer
 *     filtered to the item's category.
 *   · VERSIONS: with a run, a Draft / A / B / C toggle redraws the day — moved stops gold, dropped
 *     ones ghosted, the anchor moving with the version. A day matched by name says so.
 *   · RENDERERS (ruling 9): Google when a key is present and the script loads; Leaflet/OSM otherwise
 *     — automatic, once per page load, with "Map by OpenStreetMap". Both draw the SAME scene
 *     (`buildMapScene` → `sceneMarkers`), so they never disagree.
 *
 * This component owns the data; the renderers only draw. It fabricates no coordinate (§13).
 */
import { planSaveRefusalMessage } from "@/lib/plan-save-refusal";
import { refreshSavedRefs, savedRefKey, useRefSavedState } from "@/lib/saved-refs";
import { WAITLIST_COPY } from "@/lib/waitlist-copy";
import { nextTabKey } from "@/lib/roving-tabs";
import { readSlipTokensMode, slipTokensAttr } from "@/lib/slip-tokens-mode";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Layers, MapPin, MessageSquare, Plus } from "lucide-react";
import { BreakableText } from "@/components/BreakableText";
import { SiApple, SiGoogle } from "react-icons/si";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { type PlanCardActivity, type PlanCardDay } from "./plancard-types";
import { openDayInMaps, addDayToCalendar } from "./day-map-actions";
import {
  anchorIsGoogleDerived,
  buildMapScene,
  leafletMountPoints,
  sceneFirstPoint,
  type BrowsePlace,
  type MapAnchor,
  type MapArea,
  type MapVersion,
} from "@/lib/map-scene";
import { MAP_FALLBACK_NOTICE, useMapRenderer } from "@/lib/map-renderer";
import { everyLocatedPointNonGoogle } from "@shared/item-coord-source";
import {
  addedItemFor,
  cityContentPlaces,
  visibleBrowseTabs,
  applyBudget,
  browseAddBody,
  browseTabForCategory,
  hostRows,
  listingPlaces,
  partnerPlaces,
  placesInTab,
  searchPlaces,
  PARTNER_COMMISSION_NOTE,
  PARTNER_PRICE_LINK_LABEL,
  BROWSE_EMPTY_COPY,
  browseTabEmptyShown,
  partnerCommissionShown,
  VIATOR_ATTRIBUTION_LINE,
  VIATOR_LINK_LABEL,
  VIATOR_LIVE_HEADING,
  viatorLiveCards,
  type ViatorLiveResponse,
  type BrowseTabKey,
} from "@/lib/browse-supply";
import { SceneMapGoogle } from "./map/SceneMapGoogle";
import { SceneMapLeaflet } from "./map/SceneMapLeaflet";
import { usePlanRowLook } from "@/components/plan/row-look";
import { AddChecksNotice, type AddedStop } from "./AddChecksNotice";
import { MAP_COMPARE_LINK_LABEL, mapDayChipLabel, mapMovedLine, mapSheetTitle } from "@/lib/map-days";
import { Link } from "wouter";
import { MAPS_BROWSER_KEY } from "@/lib/maps-browser-key";
import { useSignupMode } from "@/lib/signup-mode";
import { useTripCapabilities, type TripCapabilities } from "@/lib/trip-capabilities";
import { AddToPlanButton } from "@/components/plan/AddToPlanButton";
import { buttonVariants } from "@/components/ui/button";
import { ADD_COPY } from "@/lib/add-to-plan";
import { announceTripAdd, emitPlanAddFeedback } from "@/lib/plan-add-runner";
import { gemCategory } from "@/lib/feed-stream";

const MAPS_API_KEY = MAPS_BROWSER_KEY;

/**
 * ONE located-pin predicate (§18 rule 1) — the pin layer, the view bar's count and the slip's
 * located/unlocated split all read it. A stop with no coordinates is simply not mapped (§13).
 */
export function isLocated(a: Pick<PlanCardActivity, "lat" | "lng">): boolean {
  return typeof a.lat === "number" && typeof a.lng === "number" && Number.isFinite(a.lat) && Number.isFinite(a.lng);
}

/** "X of Y located" for a day — reads the SAME predicate the pin layer reads. Null for no stops. */
/** GC-1: what the map says when the fallback shows the day as a list. */
// PLAN-2 W7 (Wording approved — Leon, Nov 6, 2026).
export const MAP_FALLBACK_LIST_NOTICE = "This day's stops can't be drawn on this map, so they're listed.";

/** GC-1: the day's stops in order — names and times only, no point, line or minute. */
export function MapFallbackList({ tripId, activities }: { tripId: string; activities: readonly PlanCardActivity[] }) {
  return (
    <div className="h-full overflow-y-auto bg-card px-4 py-3" data-testid={`map-fallback-list-${tripId}`}>
      <p className="mb-2 text-xs text-muted-foreground">{MAP_FALLBACK_LIST_NOTICE}</p>
      {activities.length ? (
        <ol className="space-y-1 text-sm">
          {activities.map((a, i) => (
            <li key={a.id} data-testid={`map-fallback-list-item-${a.id}`}>
              {i + 1}. <BreakableText text={a.name} />
              {a.time ? <span className="text-muted-foreground"> · {a.time}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

export function locatedCountLabel(activities: readonly PlanCardActivity[] | undefined): string | null {
  const total = activities?.length ?? 0;
  if (total === 0) return null;
  const located = activities!.filter(isLocated).length;
  return `${located} of ${total} located`;
}

/**
 * PLAN-1 Phase 1 (ledger `2026-11-06-plan1-one-planner`; rulings 1 and 5): ONE map planner, two modes. A caller says
 * which it is — `mode.kind` — and the inputs that mode has; nothing of the other mode can be passed.
 *   · `guest`: the guest page (`/plans/new`). Browse is always on, the centre comes from the caller (the guest cannot
 *     geocode), and Save to plan hands the place back to the page's guest rail (`onSave`).
 *   · `owner`: every signed-in surface (the slip's map view, the Trip Card, the versions board, the Workstation, the
 *     itinerary view). The plan's own inputs — anchor, areas, versions, candidates — and the owner slots the slip's map
 *     band carries (ruling 5: Quick draft and the Trip Card banner; share and the expert door ride the header).
 */
export type MapPlannerMode =
  | {
      kind: "guest";
      center: { lat: number; lng: number } | null;
      /** The page's save (the guest rail): the place, and the day chip shown when it was pressed. */
      onSave: (place: BrowsePlace, dayNumber: number | null) => void;
      /**
       * GATE-1B (ledger `2026-11-04-gate1b-guest-plan`): a waitlist guest WITH a server-side plan — the day chips and
       * the plan's stops show. Absent ⇒ a plan-less guest map (Browse only).
       */
      withPlan?: boolean;
    }
  | {
      kind: "owner";
      /** False ⇒ a surface that shows a plan without changing it: no Browse layer and no Add. */
      canEdit: boolean;
      /** The plan's capabilities (CAP-1), when the caller already read them. Absent ⇒ the map reads them itself. */
      capabilities?: TripCapabilities;
      /** §21: the TRAVELER-FACING trip-level note (`trips.expert_traveler_note`). */
      expertTravelerNote?: string | null;
      /** The plan's anchor (stay / reservation / venue) — always drawn when located. */
      anchor?: MapAnchor | null;
      /** Neighbourhood centroids; named as labelled pins (never a shape) while `showAreas`. */
      areas?: MapArea[] | null;
      showAreas?: boolean;
      /** A run's versions: the Draft / A / B / C toggle. */
      versions?: MapVersion[] | null;
      /** Controlled version toggle ("draft" or a version key) — the board keeps the map on its column. */
      versionKey?: string;
      onVersionChange?: (key: string) => void;
      /** Held-batch-1 item 9: the run's versions board ("Compare →"). Absent ⇒ no link (§13). */
      compareHref?: string | null;
      /**
       * R322 (step 7a, R-bh): the Workstation's open Add-panel drawer — its own already-filtered, already-located
       * results, drawn as hollow browse markers with the SAME "Save to plan" card; the add is the drawer's handler.
       */
      candidates?: { sourceLabel: string | null; items: ReadonlyArray<{ id: string; title: string; lat: number; lng: number; price?: string | null }> } | null;
      onAddCandidate?: (id: string, dayNumber: number) => void;
      /**
       * Ruling 5: what owners have, drawn as the slip's map band above the map (its existing grid — no new layout).
       * Quick draft (`SlipDraftAiRow`, empty plan only) and the Trip Card banner (`FinishCard`).
       */
      slots?: { quickDraft?: ReactNode; tripCardBanner?: ReactNode } | null;
    };

export interface MapControlCenterProps {
  tripId: string;
  tripDestination: string;
  days: PlanCardDay[];
  /** Items with no day (the plan's `ideas`). Counted as already added, and not labeled "On day". */
  ideas?: ReadonlyArray<{ id?: string; providerServiceId?: string | null; affiliateProductId?: string | null; contentType?: string | null; contentId?: string | null }> | null;
  selectedDay: number;
  onSelectDay: (i: number) => void;
  compact?: boolean;
  /** Controlled Browse layer (e.g. "Find a host" opens it filtered to a category). */
  browse?: { open: boolean; categoryKey: string | null } | null;
  onBrowseChange?: (next: { open: boolean; categoryKey: string | null }) => void;
  /**
   * Step 8b-2 (ledger `2026-10-06-step8b2-map-layout`): the slip's map layout. `split` puts the map on the left and a
   * rail on the right that FOLLOWS THE SHOWN LAYER. Every other mount keeps `stacked`.
   */
  layout?: "stacked" | "split";
  /** The empty "Your plan" line (ruling 2): the slip's own reason text, shown while nothing is located. */
  planEmptyNote?: string | null;
  /** PLAN-1: guest or owner, with that mode's inputs. */
  mode: MapPlannerMode;
  /** V35 panel: the panel owns the day tabs and version chip, so the map toolbar is hidden. */
  hideToolbar?: boolean;
  /** V35 panel: pins only, no sequence lines. */
  hideConnectors?: boolean;
  /** V35 panel: the map sits above the cards, shorter than the slip's canvas. */
  mapHeightClass?: string;
  /** V35 panel: only located stops are numbered; an unlocated stop is listed under Not on the map yet. */
  listLocatedOnly?: boolean;
}

export function MapControlCenter({
  tripId,
  tripDestination,
  days,
  ideas = null,
  selectedDay,
  onSelectDay,
  compact = false,
  browse: browseControlled = null,
  onBrowseChange,
  layout = "stacked",
  planEmptyNote = null,
  mode,
  hideToolbar = false,
  hideConnectors = false,
  mapHeightClass,
  listLocatedOnly = false,
}: MapControlCenterProps) {
  // PLAN-1: the mode's inputs, under the names the map has always read.
  const owner = mode.kind === "owner" ? mode : null;
  const readOnly = owner ? !owner.canEdit : false;
  const expertTravelerNote = owner?.expertTravelerNote;
  const anchor = owner?.anchor ?? null;
  const areas = owner?.areas ?? null;
  const showAreas = owner?.showAreas ?? false;
  const versions = owner?.versions ?? null;
  const versionKeyControlled = owner?.versionKey;
  const onVersionChange = owner?.onVersionChange;
  const compareHref = owner?.compareHref ?? null;
  const candidates = owner?.candidates ?? null;
  const onAddCandidate = owner?.onAddCandidate;
  const slots = owner?.slots ?? null;
  // The guest's save is handed the day chip shown when it was pressed (`dayNumber`, read below at press time).
  const guest =
    mode.kind === "guest"
      ? { center: mode.center, withPlan: mode.withPlan, onAdd: (place: BrowsePlace) => mode.onSave(place, dayNumber) }
      : null;
  const { toast } = useToast();
  const [planLayer, setPlanLayer] = useState(true);
  const [browseLocal, setBrowseLocal] = useState<{ open: boolean; categoryKey: string | null }>({ open: false, categoryKey: null });
  const browseState = browseControlled ?? browseLocal;
  const setBrowse = (next: { open: boolean; categoryKey: string | null }) => {
    setBrowseLocal(next);
    onBrowseChange?.(next);
  };
  const browseOn = !readOnly && (guest ? true : browseState.open);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedBrowseId, setSelectedBrowseId] = useState<string | null>(null);
  const [versionKeyLocal, setVersionKeyLocal] = useState<string>("draft");
  const versionKey = versionKeyControlled ?? versionKeyLocal;
  const setVersionKey = (k: string) => {
    setVersionKeyLocal(k);
    onVersionChange?.(k);
  };
  const { renderer, onGoogleLoad, onGoogleError } = useMapRenderer(MAPS_API_KEY.length > 0);

  const day = days[selectedDay];
  const dayNumber = day?.dayNum ?? null;
  const version = versions?.find((v) => v.key === versionKey) ?? null;
  const city = (tripDestination ?? "").split(",")[0].trim();

  // ── Browse supply (the EXISTING public reads; only while the layer is on) ───────────────────
  const { data: categories } = useQuery<Array<{ id: string; categoryKey?: string | null }>>({
    queryKey: ["/api/service-categories"],
    enabled: browseOn,
    staleTime: 5 * 60_000,
  });
  // Step 8b-2: the tabs filter listings by their resolved category KEY, so the city's listings are read
  // once and every tab (and "Find a host"'s one key) narrows them here — never a guessed category.
  const categoryKeyById = useMemo(
    () => new Map((categories ?? []).filter((c) => !!c.categoryKey).map((c) => [String(c.id), String(c.categoryKey)])),
    [categories],
  );
  const listingsUrl = `/api/services?location=${encodeURIComponent(city)}`;
  const { data: listings } = useQuery<any[]>({ queryKey: [listingsUrl], enabled: browseOn && !!city });
  // GATE-1B (ruling 2): the city page's own gems and reviewed events are a tab source too — the same public payload
  // the city page reads (moderated gems; events only with our reviewed editorial text).
  const { data: cityPayload } = useQuery<any>({
    queryKey: ["/api/discover/location", city, "map-browse"],
    enabled: browseOn && !!city,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/discover/location/${encodeURIComponent(city)}`);
      if (!res.ok) throw new Error("Failed to fetch city content");
      return res.json();
    },
  });
  const cityPlaces = useMemo(() => cityContentPlaces(cityPayload, gemCategory), [cityPayload]);
  const partnerUrl = `/api/affiliate/products?city=${encodeURIComponent(city)}&limit=100`;
  const { data: partner } = useQuery<{ products?: any[] }>({ queryKey: [partnerUrl], enabled: browseOn && !!city });
  const { data: experts } = useQuery<any[]>({
    queryKey: ["/api/experts", { location: city }],
    enabled: browseOn && !!city,
    queryFn: async () => {
      const res = await fetch(`/api/experts?location=${encodeURIComponent(city)}`);
      if (!res.ok) throw new Error("Failed to fetch experts");
      return res.json();
    },
  });
  const candidatePlaces: BrowsePlace[] = useMemo(
    () =>
      !readOnly && onAddCandidate && candidates
        ? candidates.items.map((c) => ({ id: c.id, kind: "candidate" as const, name: c.title, lat: c.lat, lng: c.lng, category: candidates.sourceLabel, priceLabel: c.price ?? null }))
        : [],
    [readOnly, onAddCandidate, candidates],
  );
  const candidatesOn = candidatePlaces.length > 0;
  // Step 8b-2: tabs (ruling 8), search and Budget (ruling 10) over the SAME three reads.
  const [tab, setTab] = useState<BrowseTabKey>(() => browseTabForCategory(browseState.categoryKey));
  useEffect(() => {
    if (browseState.categoryKey) setTab(browseTabForCategory(browseState.categoryKey));
  }, [browseState.categoryKey]);
  const [search, setSearch] = useState("");
  const [budgetText, setBudgetText] = useState("");
  // GATE-1B (ruling 2): the Budget filter is a priced control, so it is drawn only where purchases are on sale — the
  // public mode for a guest, the plan's capabilities for a member. Unknown ⇒ hidden (fail closed).
  const { mode: signupMode } = useSignupMode();
  // PLAN-1: an owner caller that already read the plan's capabilities passes them; otherwise the map reads them here.
  const capsRead = useTripCapabilities(guest || owner?.capabilities ? null : tripId, !guest && !owner?.capabilities && browseOn);
  const caps = owner?.capabilities ?? capsRead.data;
  const budgetShown = guest ? signupMode === "open" : caps?.signup.mode === "open";
  const budgetMax = !budgetShown || budgetText.trim() === "" ? null : Number(budgetText);
  const allSupply = useMemo(
    () => (browseOn ? [...listingPlaces(listings, categoryKeyById), ...partnerPlaces(partner?.products), ...cityPlaces] : []),
    [browseOn, listings, categoryKeyById, partner, cityPlaces],
  );
  const suppliesLoaded = listings !== undefined && partner !== undefined && cityPayload !== undefined;
  // Ruling 2: a tab with nothing in it is not drawn. The shown tab follows to the first one that has places.
  const shownTabs = useMemo(() => visibleBrowseTabs(allSupply, suppliesLoaded), [allSupply, suppliesLoaded]);
  useEffect(() => {
    if (!browseState.categoryKey && shownTabs.length > 0 && !shownTabs.some((t) => t.key === tab)) setTab(shownTabs[0].key);
  }, [shownTabs, tab, browseState.categoryKey]);
  const supply = useMemo(() => {
    if (!browseOn) return { shown: [] as BrowsePlace[], byQuote: 0, noUsdPrice: 0 };
    return applyBudget(searchPlaces(placesInTab(allSupply, tab, browseState.categoryKey), search), budgetMax);
  }, [browseOn, allSupply, tab, browseState.categoryKey, search, budgetMax]);
  const browsePlaces: BrowsePlace[] = useMemo(() => [...candidatePlaces, ...supply.shown], [candidatePlaces, supply.shown]);
  // GATE-1 (ledger `2026-11-03-gate1-partner1`): the commission line only where purchases are on sale. A plan reads its
  // capabilities (CAP-1); the guest map has no plan, so it reads the public mode — and a guest in waitlist mode saves.
  const purchasesAllowed = guest ? signupMode === "open" : caps?.signup.purchasesAllowed === true;
  const guestSavesToPlan = !!guest && signupMode === "waitlist";
  const browseEmpty = browseTabEmptyShown({
    browseOn,
    loaded: suppliesLoaded,
    count: browsePlaces.length,
    city,
  });
  // What this plan already holds, by the listing / partner id each item names ("On day N · Remove").
  const planItems = useMemo(
    () => [
      ...days.flatMap((d) =>
        (d.activities ?? []).map((a) => ({
          id: a.id,
          providerServiceId: a.providerServiceId ?? null,
          affiliateProductId: a.affiliateProductId ?? null,
          contentType: (a as any).contentType ?? null,
          contentId: (a as any).contentId ?? null,
          dayNum: d.dayNum as number | null,
        })),
      ),
      ...(ideas ?? []).map((a) => ({
        id: String(a.id ?? ""),
        providerServiceId: a.providerServiceId ?? null,
        affiliateProductId: a.affiliateProductId ?? null,
        contentType: a.contentType ?? null,
        contentId: a.contentId ?? null,
        dayNum: null as number | null,
      })),
    ],
    [days, ideas],
  );
  const hosts = browseOn ? hostRows(experts).slice(0, 8) : [];
  const selectedBrowse = browsePlaces.find((b) => `${b.kind}:${b.id}` === selectedBrowseId) ?? null;

  // AP-1 (ledger `2026-10-13-ap1-save-then-warn`): the stop the map just saved and what its checks found.
  const [checked, setChecked] = useState<(AddedStop & { title: string }) | null>(null);
  const add = useMutation({
    mutationFn: async (place: BrowsePlace) =>
      (await apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, { ...browseAddBody(place, dayNumber, tripDestination), addChecks: true })).json(),
    onSuccess: (out: any, place) => {
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      // R322: the Workstation reads the trip's item list directly; keep it in step with the add.
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
      // R4b-3: "Saved to plan" reads the plan's items on the server.
      void refreshSavedRefs(queryClient);
      const savedDay = typeof out?.dayNumber === "number" ? out.dayNumber : (typeof dayNumber === "number" ? dayNumber : null);
      const title = savedDay != null ? `Added ${place.name} to day ${savedDay}` : ADD_COPY.added;
      // The inline notice keeps what still needs checking (hours, a time) beside the plan.
      if (out?.id && out?.addChecks) setChecked({ itemId: out.id, checks: out.addChecks, title });
      // Cut-list #1 slice C: every add gets the one add toast — "Added to Day {n}." or "Added ✓" when the row has no day.
      announceTripAdd(tripId, { id: out?.id ?? null, dayNumber: savedDay });
    },
    onError: (e: any, place) => {
      const refusal = planSaveRefusalMessage(e);
      // Slice C: a refusal says why; any other failure is the recovery toast with Retry.
      if (refusal) toast({ variant: "destructive", title: refusal });
      else emitPlanAddFeedback({ kind: "failed", message: "Couldn't add that", retry: () => add.mutate(place) });
    },
  });
  // "On day N · Remove": the EXISTING item DELETE route — the one remove rail (LD 39).
  const remove = useMutation({
    mutationFn: async (itemId: string) => (await apiRequest("DELETE", `/api/trips/${tripId}/itinerary-items/${itemId}`)).json(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Couldn't remove that", description: e?.message }),
  });

  // ── The scene ────────────────────────────────────────────────────────────────────────────────
  const planStops = (day?.activities ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    time: a.time ?? null,
    lat: a.lat ?? null,
    lng: a.lng ?? null,
    coordSource: (a as any).coordSource ?? null,
    expertNote: a.expertNote ?? null,
    supplySlot: !!(a as any).supplySlot,
  }));
  const scene = buildMapScene({
    dayNumber,
    planStops,
    version,
    planAnchor: anchor,
    areas,
    showAreas,
    browse: browsePlaces,
    layers: { plan: planLayer, browse: browseOn || candidatesOn },
    showConnectors: !hideConnectors,
  });
  const dayDiff = version && dayNumber != null ? version.days.find((d) => d.dayNumber === dayNumber) ?? null : null;

  // Row PS-1 (GC-1, B8): the map draws no leg lines and no minute labels; legs are read in Getting around and the leg rows.

  // GC-1 (ledger `2026-10-17-gc1-google-coords`; R-d as amended): the Leaflet fallback is not a Google map, so
  // it draws a day only when every located stop's point is non-Google. NULL is Google, and no writer stamps a
  // non-Google point yet, so today the fallback shows the day as a list.
  // Rows 196/197/218: the anchor counts too — a located anchor whose point is Google (or unknown) keeps the
  // Leaflet day a list, just like a Google stop.
  const leafletMapAllowed = everyLocatedPointNonGoogle(
    leafletMountPoints(
      (day?.activities ?? []).map((a) => ({ located: isLocated(a), coordSource: a.coordSource })),
      scene.anchor,
    ),
  );

  // The initial center: the first pin, else the anchor, else the server-geocoded destination. No
  // honest center ⇒ no canvas (never Null Island, §13).
  // On Leaflet a Google-derived anchor is never the center (`sceneFirstPoint`).
  const firstPoint = sceneFirstPoint(scene, renderer);
  const { data: geocoded, isLoading: geocoding } = useQuery<{ lat?: number; lng?: number }>({
    queryKey: ["/api/geocode", tripDestination],
    queryFn: () => fetch(`/api/geocode?address=${encodeURIComponent(tripDestination)}`).then((r) => r.json()),
    // Step 8d: never for a guest — the route is session-gated (a Maps-cost guard); the guest's centre
    // is handed in.
    enabled: !guest && !!tripDestination && !firstPoint,
    staleTime: Infinity,
  });
  const center = firstPoint
    ? { lat: firstPoint.lat, lng: firstPoint.lng }
    : guest
      ? guest.center
      : geocoded?.lat != null && geocoded?.lng != null
      ? { lat: geocoded.lat, lng: geocoded.lng }
      : null;

  useEffect(() => {
    setSelectedId(null);
  }, [selectedDay, versionKey]);

  // The Map board's look (slip conformance; ledger `2026-10-08-slip-map-board`) — the slip provides
  // it; the Workstation, the Trip Card, the guest map, the versions board and the itinerary view read
  // the default and render exactly as before.
  const board = usePlanRowLook() === "board";
  if (!day) return null;
  const movedCount = scene.list.filter((st) => st.state === "moved").length;
  const listedStops = listLocatedOnly ? scene.list.filter((s) => s.located) : scene.list;
  const versionLabel = versionKey === "draft" ? "Draft" : versions?.find((v) => v.key === versionKey)?.label ? `Version ${versions!.find((v) => v.key === versionKey)!.label}` : null;

  const canvasHeight = mapHeightClass ?? (compact ? "h-[360px]" : "h-[420px]");
  const split = layout === "split";
  // Item 13: in the split layout the rail FOLLOWS THE SHOWN LAYER — Browse while it is on, the day's
  // "Your plan" stops otherwise. The stacked layout keeps both, exactly as before.
  const showPlanRail = !guest && (!split || !browseOn);
  // PLAN-1 ruling 5: the owner's map band (Quick draft, the Trip Card banner), in the slip's existing grid.
  const band =
    slots && (slots.quickDraft || slots.tripCardBanner) ? (
      <div className="grid gap-3 sm:grid-cols-2" data-testid="map-band">
        {slots.quickDraft ? (
          <div className="rounded-lg border border-border p-2" data-testid="map-band-ai">
            {slots.quickDraft}
          </div>
        ) : null}
        {slots.tripCardBanner ?? null}
      </div>
    ) : null;
  return (
    <>
    {band}
    <div
      data-testid={`map-control-center-${tripId}`}
      data-map-renderer={renderer}
      data-map-layout={layout}
      // UI-7 (Phase 0 §4.1; Leon's explicit naming): the map is the THIRD planner container, so its
      // root carries the same token attribute the slip and the Trip Card carry — and the
      // `slip-surface` hook the canvas block is scoped to (`.slip-surface[data-slip-tokens="canvas"]`).
      // Nothing else in this file changes: the board's layout, its controls and its testids are the
      // ones that were here.
      {...slipTokensAttr(readSlipTokensMode())}
      // FU-8D-4 (ledger `2026-10-07-map-dialog-isolation`): `isolate` gives the map its own stacking
      // context. Leaflet's panes and controls carry z-indexes in the hundreds; without it they draw
      // above any dialog opened over the map and take its clicks. Every mount inherits this.
      // Cut-list #3 (Leon, Nov 10, 2026): on the GUEST page at phone width the list (sheet) draws first and the map
      // below it — a visitor sees the suggestions before an empty canvas. From `lg` the split grid is unchanged.
      className={`slip-surface ${split ? `isolate ${guest ? "flex flex-col " : ""}lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start` : "isolate"}`}
      data-list-first={split && guest ? "phone" : undefined}
    >
      <div className={`min-w-0${split && guest ? " order-2 lg:order-none" : ""}`} data-testid={`map-main-${tripId}`}>
      {checked && (
        <div className="px-3">
          <AddChecksNotice
            tripId={tripId}
            added={checked}
            title={checked.title}
            onDismiss={() => setChecked(null)}
            onSettled={() => {
              void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
              void queryClient.invalidateQueries({ queryKey: ["/api/optimization-preview", { tripId }] });
            }}
            testId={`map-add-checks-${tripId}`}
          />
        </div>
      )}
      {/* ── Day chips · version toggle · layers ─────────────────────────────────────────────── */}
      <div className={hideToolbar ? "hidden" : "flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border"} data-testid={`map-toolbar-${tripId}`}>
        <div className="flex flex-wrap gap-1" data-testid={`map-day-selector-${tripId}`}>
          {/* Step 8d: a guest has no plan, so no days (the board's `showDayChips: member`). */}
          {guest && !guest.withPlan ? null : days.map((d, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onSelectDay(i)}
              aria-pressed={selectedDay === i}
              className={
                board
                  ? `h-9 rounded-full border px-4 text-sm font-semibold ${selectedDay === i ? "border-[color:var(--slip-navy)] bg-[color:var(--slip-navy)] text-white" : "border-[color:var(--slip-line)] bg-[color:var(--slip-card)] text-[color:var(--slip-navy)]"}`
                  : `px-3 py-1 rounded-full text-xs font-semibold border ${selectedDay === i ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground"}`
              }
              data-testid={`map-day-btn-${d.dayNum}-${tripId}`}
            >
              {board ? mapDayChipLabel(d, selectedDay === i) : `Day ${d.dayNum}`}
            </button>
          ))}
        </div>
        {versions?.length ? (
          <div className={board ? "flex items-center gap-1 rounded-full bg-[color:var(--slip-wash)] p-[3px]" : "flex gap-1 rounded-full border border-border p-0.5"} role="group" aria-label="Version" data-testid={`map-version-toggle-${tripId}`}>
            {board ? <span className="px-2 text-xs text-[color:var(--slip-muted)]">Showing</span> : null}
            {[{ key: "draft", label: "Draft" }, ...versions.map((v) => ({ key: v.key, label: v.label }))].map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={versionKey === v.key}
                onClick={() => setVersionKey(v.key)}
                className={
                  board
                    ? `h-8 rounded-full px-3 text-[13px] font-semibold ${versionKey === v.key ? "bg-[color:var(--slip-card)] text-[color:var(--slip-ink)] shadow-sm" : "text-[color:var(--slip-muted)]"}`
                    : `px-2.5 py-0.5 rounded-full text-xs font-semibold ${versionKey === v.key ? "bg-foreground text-background" : "text-muted-foreground"}`
                }
                data-testid={`map-version-${v.key === "draft" ? "draft" : v.label}`}
              >
                {v.label}
              </button>
            ))}
          </div>
        ) : null}
        {board && versions?.length && mapMovedLine(movedCount) ? (
          <span className="text-xs font-medium text-[color:var(--slip-gold-ink)]" data-testid="map-moved-line">
            {mapMovedLine(movedCount)}
          </span>
        ) : null}
        {guest ? null : (
        <div className="ml-auto flex items-center gap-1" data-testid={`layer-controls-${tripId}`}>
          <Layers className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={planLayer}
            onClick={() => setPlanLayer((v) => !v)}
            className={`px-2.5 py-0.5 rounded-full text-xs border ${planLayer ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
            data-testid={`map-layer-plan-${tripId}`}
          >
            Your plan
          </button>
          {!readOnly ? (
            <button
              type="button"
              aria-pressed={browseOn}
              onClick={() => setBrowse({ open: !browseOn, categoryKey: browseOn ? null : browseState.categoryKey })}
              className={`px-2.5 py-0.5 rounded-full text-xs border ${browseOn ? "border-teal-600 text-teal-700" : "border-border text-muted-foreground"}`}
              data-testid={`map-layer-browse-${tripId}`}
            >
              Browse
            </button>
          ) : null}
        </div>
        )}
      </div>
      {dayDiff?.matchedByName ? (
        <p className="px-3 py-1 text-[11px] text-muted-foreground" data-testid="map-version-matched-by-name">
          Matched by name — this day's stops are paired by their names, not their ids.
        </p>
      ) : null}

      {/* ── The canvas ──────────────────────────────────────────────────────────────────────── */}
      <div className={`relative overflow-hidden ${canvasHeight}`} data-testid={`map-area-${tripId}`}>
        {center ? (
          renderer === "google" ? (
            <SceneMapGoogle
              apiKey={MAPS_API_KEY}
              onLoad={onGoogleLoad}
              onError={onGoogleError}
              scene={scene}
              center={center}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onSelectBrowse={(id) => setSelectedBrowseId(browsePlaces.find((b) => b.id === id) ? `${browsePlaces.find((b) => b.id === id)!.kind}:${id}` : null)}
            />
          ) : leafletMapAllowed ? (
            <SceneMapLeaflet
              scene={scene}
              center={center}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onSelectBrowse={(id) => setSelectedBrowseId(browsePlaces.find((b) => b.id === id) ? `${browsePlaces.find((b) => b.id === id)!.kind}:${id}` : null)}
            />
          ) : (
            <MapFallbackList tripId={tripId} activities={day?.activities ?? []} />
          )
        ) : (
          <div className="h-full bg-muted flex items-center justify-center px-4 text-center">
            <p className="text-muted-foreground text-sm" data-testid={`map-no-center-${tripId}`}>
              {geocoding ? `Locating ${tripDestination}…` : "No mapped stops for this day yet"}
            </p>
          </div>
        )}
        {renderer === "leaflet" && center && leafletMapAllowed ? (
          <p className="absolute bottom-1 left-1 z-[500] rounded bg-card/90 px-1.5 py-0.5 text-[10px] text-muted-foreground" data-testid="map-fallback-notice">
            {MAP_FALLBACK_NOTICE}
          </p>
        ) : null}
      </div>
      {/* The Map board's legend — only the marks this map actually draws. */}
      {board && !guest ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs text-[color:var(--slip-muted)]" data-testid="map-legend">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[color:var(--slip-navy)] text-[9px] font-bold text-white">1</span>
            stop, in order
          </span>
          {movedCount > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full bg-[color:var(--slip-gold)]" />
              moved in this version
            </span>
          ) : null}
          {scene.anchor && renderer === "leaflet" && anchorIsGoogleDerived(scene.anchor) ? (
            // GC-1: Leaflet draws no Google-derived anchor — it is named here only, with no mark.
            <span className="inline-flex items-center gap-1.5" data-testid="map-legend-anchor-name">
              {scene.anchor.name}
            </span>
          ) : scene.anchor ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-[color:var(--slip-teal)]" />
              where you stay
            </span>
          ) : null}
        </div>
      ) : null}

      </div>

      {/* ── The bottom sheet: the day's stops, selection synced both ways ─────────────────────── */}
      <div
        className={`border-t border-border px-3 py-2 space-y-2${split ? " lg:border-t-0 lg:border-l" : ""}${split && guest ? " order-1 lg:order-none border-t-0 border-b lg:border-b-0" : ""}`}
        data-testid={`map-sheet-${tripId}`}
        data-rail-layer={split ? (browseOn ? "browse" : "plan") : undefined}
      >
        {showPlanRail ? (
        <>
        {split ? (
          board ? (
            <div className="flex items-baseline justify-between gap-2">
              <p className="slip-display text-lg font-semibold text-[color:var(--slip-ink)]" data-testid="map-your-plan-title">
                {mapSheetTitle({ dayNum: dayNumber, dateIso: (day as any)?.dateIso ?? null, versionLabel: versions?.length ? versionLabel : null })}
              </p>
              {/* Held-batch-1 item 9: the board's "Compare →" — the run's versions board, only when a run exists. */}
              {versions?.length && compareHref ? (
                <Link href={compareHref} className="text-sm font-semibold text-[color:var(--slip-navy)] underline-offset-2 hover:underline" data-testid="map-compare-link">
                  {MAP_COMPARE_LINK_LABEL}
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" data-testid="map-your-plan-title">
              Your plan · Day {dayNumber}
            </p>
          )
        ) : null}
        {split && planEmptyNote ? (
          <p className="text-xs text-muted-foreground" data-testid="map-your-plan-empty">
            {planEmptyNote}
          </p>
        ) : null}
        <ol className="space-y-1">
          {listedStops.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setSelectedId(s.located ? s.id : null)}
                aria-selected={selectedId === s.id}
                className={
                  board
                    ? `flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left text-[15px] ${selectedId === s.id ? "bg-[color:var(--slip-wash)]" : "hover:bg-[color:var(--slip-ground)]"}`
                    : `flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm ${selectedId === s.id ? "bg-muted" : "hover:bg-muted/50"}`
                }
                data-testid={`map-sheet-stop-${s.id}`}
                data-pin-state={s.state}
              >
                <span
                  className={
                    board
                      ? `inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.state === "moved" ? "bg-[color:var(--slip-gold)] text-[color:var(--slip-ink)]" : "bg-[color:var(--slip-navy)] text-white"}`
                      : "inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[10px] font-bold text-background"
                  }
                >
                  {s.n}
                </span>
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.state === "moved" ? <span className="text-[10px] font-semibold text-amber-700">moved</span> : null}
                {s.state === "added" ? <span className="text-[10px] font-semibold text-teal-700">new</span> : null}
                {s.time ? <span className="text-xs text-muted-foreground tabular-nums">{s.time}</span> : null}
              </button>
            </li>
          ))}
        </ol>
        {dayDiff?.dropped.length ? (
          <p className="text-xs text-muted-foreground" data-testid="map-sheet-dropped">
            Dropped in this version: {dayDiff.dropped.map((id) => planStops.find((p) => p.id === id)?.name).filter(Boolean).join(", ")}
          </p>
        ) : null}
        {scene.notOnMap.length ? (
          <div data-testid="map-not-on-map">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Not on the map yet</p>
            <ul className="text-xs text-muted-foreground">
              {scene.notOnMap.map((s) => (
                <li key={s.id} data-testid={`map-not-on-map-${s.id}`}>
                  {s.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        </>
        ) : null}

        {/* ── Browse: the selected place's card, the places, and hosts (never pins) ─────────── */}
        {browseOn || candidatesOn ? (
          <div className="space-y-2 border-t border-border pt-2" data-testid="map-browse-panel">
            {browseOn ? (
              <div className="space-y-2" data-testid="map-browse-controls">
                {/* GATE-1B (ruling 2): real <button>s carrying role="tab" inside a tablist, each controlling the one
                    tabpanel below; a tab with nothing in it is not drawn. */}
                {/* A-24: arrow keys, Home and End move between the tabs (the roving tabIndex keeps one in the tab order). */}
                <div
                  className="flex flex-wrap gap-1"
                  role="tablist"
                  aria-label="Browse"
                  data-testid="map-browse-tabs"
                  onKeyDown={(e) => {
                    const next = nextTabKey(shownTabs.map((x) => x.key), tab, e.key);
                    if (!next) return;
                    e.preventDefault();
                    setTab(next);
                    if (browseState.categoryKey) setBrowse({ open: true, categoryKey: null });
                    document.getElementById(`map-browse-tab-${next}`)?.focus();
                  }}
                >
                  {shownTabs.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      id={`map-browse-tab-${t.key}`}
                      aria-controls="map-browse-tabpanel"
                      tabIndex={tab === t.key ? 0 : -1}
                      aria-selected={tab === t.key}
                      onClick={() => {
                        setTab(t.key);
                        if (browseState.categoryKey) setBrowse({ open: true, categoryKey: null });
                      }}
                      className={`px-2.5 py-0.5 rounded-full text-xs border ${tab === t.key ? "border-teal-600 text-teal-700" : "border-border text-muted-foreground"}`}
                      data-testid={`map-browse-tab-${t.key}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search"
                    aria-label="Search places"
                    className="min-w-0 flex-1 rounded-md border border-border bg-card px-2 py-1 text-xs"
                    data-testid="map-browse-search"
                  />
                  {budgetShown ? (
                  <label className="flex items-center gap-1 text-xs text-muted-foreground">
                    Budget up to $
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={budgetText}
                      onChange={(e) => setBudgetText(e.target.value)}
                      aria-label="Budget, US dollars"
                      className="w-20 rounded-md border border-border bg-card px-2 py-1 text-xs"
                      data-testid="map-browse-budget"
                    />
                  </label>
                  ) : null}
                </div>
                {budgetMax != null && (supply.byQuote > 0 || supply.noUsdPrice > 0) ? (
                  <p className="text-[11px] text-muted-foreground" data-testid="map-browse-budget-left-out">
                    {[
                      supply.byQuote > 0 ? `+ ${supply.byQuote} by quote` : null,
                      supply.noUsdPrice > 0 ? `+ ${supply.noUsdPrice} without a shown US-dollar price` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>
            ) : null}
            {browseState.categoryKey ? (
              <p className="text-xs text-muted-foreground" data-testid="map-browse-filter">
                Showing {browseState.categoryKey.replace(/_/g, " ")} ·{" "}
                <button type="button" className="underline" onClick={() => setBrowse({ open: true, categoryKey: null })} data-testid="map-browse-clear-filter">
                  show everything
                </button>
              </p>
            ) : null}
            {selectedBrowse ? (
              <div className="rounded-md border border-teal-600/40 p-2 space-y-1" data-testid="map-browse-card">
                <p className="text-sm font-semibold">{selectedBrowse.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[
                    selectedBrowse.kind === "listing"
                      ? "Traveloure listing"
                      : selectedBrowse.kind === "partner"
                        ? "Partner place"
                        : null,
                    selectedBrowse.category,
                    selectedBrowse.priceLabel,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {selectedBrowse.kind === "partner" ? <PartnerPriceLink productId={selectedBrowse.id} purchasesAllowed={purchasesAllowed} /> : null}
                {(() => {
                  // Cut-list #1 slice C: the one add button on every branch ("Add to plan" / "Add to Day {n}", spinner,
                  // "Added ✓").
                  const addCls = buttonVariants({ size: "sm" });
                  const browseKey = savedRefKey({ kind: selectedBrowse.kind === "partner" ? "affiliate_product" : selectedBrowse.kind, source_id: selectedBrowse.id });
                  if (guestSavesToPlan) {
                    // GATE-1: in waitlist mode the guest's add writes to the guest plan — no sign-in hand-off.
                    return (
                      <GuestBrowseAdd testId="map-browse-add" className={addCls} savedKey={browseKey} dayNumber={dayNumber} onAdd={() => guest!.onAdd(selectedBrowse)} />
                    );
                  }
                  if (guest) {
                    // Step 8d: the guest's one add is handed back — the page carries it through sign-in.
                    return (
                      <AddToPlanButton testId="map-browse-add" className={addCls} icon={<Plus className="mr-1 h-3.5 w-3.5" />} onClick={() => guest.onAdd(selectedBrowse)} />
                    );
                  }
                  const added = addedItemFor(selectedBrowse, planItems);
                  if (added) {
                    return (
                      <p className="flex items-center gap-2 text-xs" data-testid="map-browse-added">
                        <span>{added.dayNum != null ? `${ADD_COPY.added} · On day ${added.dayNum}` : ADD_COPY.added}</span>·
                        <button
                          type="button"
                          className="underline"
                          onClick={() => remove.mutate(added.itemId)}
                          disabled={remove.isPending}
                          data-testid="map-browse-remove"
                        >
                          Remove
                        </button>
                      </p>
                    );
                  }
                  return (
                    <AddToPlanButton
                      testId="map-browse-add"
                      className={addCls}
                      icon={<Plus className="mr-1 h-3.5 w-3.5" />}
                      // The item lands on the day the map is showing. No day shown ⇒ "Add to plan" and an Idea.
                      dayNumber={dayNumber}
                      pending={add.isPending}
                      onClick={() => {
                        if (selectedBrowse.kind === "candidate") {
                          onAddCandidate?.(selectedBrowse.id, dayNumber ?? 1);
                          setSelectedBrowseId(null);
                        } else add.mutate(selectedBrowse);
                      }}
                    />
                  );
                })()}
              </div>
            ) : null}
            <div
              role={browseOn ? "tabpanel" : undefined}
              id={browseOn ? "map-browse-tabpanel" : undefined}
              aria-labelledby={browseOn && shownTabs.some((t) => t.key === tab) ? `map-browse-tab-${tab}` : undefined}
              data-testid="map-browse-tabpanel"
            >
            {browseEmpty ? (
              <p className="px-2 py-1 text-xs text-muted-foreground" data-testid="map-browse-empty">
                {BROWSE_EMPTY_COPY.tab(city)}
              </p>
            ) : null}
            <ul className="max-h-48 space-y-0.5 overflow-y-auto">
              {browsePlaces.map((b) => (
                <li key={`${b.kind}:${b.id}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded px-2 py-0.5 text-left text-xs hover:bg-muted/50"
                    onClick={() => setSelectedBrowseId(`${b.kind}:${b.id}`)}
                    data-testid={`map-browse-row-${b.kind}-${b.id}`}
                  >
                    <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-teal-500" aria-hidden="true" />
                    <span className="flex-1 truncate">{b.name}</span>
                    {b.lat == null && b.located !== true ? <span className="text-[10px] text-muted-foreground">not on the map</span> : null}
                  </button>
                </li>
              ))}
            </ul>
            </div>
            {browseOn && !guest && tab === "activities" && city ? <ViatorLiveRow city={city} tripId={tripId} dayNumber={dayNumber ?? 1} purchasesAllowed={purchasesAllowed} /> : null}
            {browseOn && hosts.length ? (
              <div data-testid="map-browse-hosts">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Local hosts</p>
                <ul className="text-xs">
                  {hosts.map((h) => (
                    <li key={h.id} data-testid={`map-browse-host-${h.id}`}>
                      <a className="underline" href={h.handle ? `/s/${h.handle}` : `/experts/${h.id}`}>
                        {h.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {!compact && !guest ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => openDayInMaps(day, tripDestination, "google")} data-testid={`map-btn-google-${tripId}`}>
              <SiGoogle className="w-3 h-3" /> Google Maps
            </Button>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => openDayInMaps(day, tripDestination, "apple")} data-testid={`map-btn-apple-${tripId}`}>
              <SiApple className="w-3 h-3" /> Apple Maps
            </Button>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => addDayToCalendar(day, tripDestination)} data-testid={`map-btn-calendar-${tripId}`}>
              Add to Calendar
            </Button>
          </div>
        ) : null}
        {expertTravelerNote?.trim() ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3" data-testid={`expert-notes-panel-${tripId}`}>
            <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <MessageSquare className="w-3.5 h-3.5" /> Expert Notes
            </div>
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/80" data-testid={`expert-notes-panel-body-${tripId}`}>
              {expertTravelerNote}
            </p>
          </div>
        ) : null}
        {!center && !geocoding ? <MapPin className="hidden" aria-hidden="true" /> : null}
      </div>
    </div>
    </>
  );
}

/**
 * PX-1 (ruling 3): a partner place shows no stored price. "See current price" opens the partner's own
 * page through the TRACKED redirect (`POST /api/content/affiliate-redirect` — it records the click and
 * resolves the link server-side, §16), and the commission is said out loud beside it.
 */
function PartnerPriceLink({ productId, purchasesAllowed }: { productId: string; purchasesAllowed: boolean }) {
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setFailed(false);
    try {
      const res = await apiRequest("POST", "/api/content/affiliate-redirect", { itemId: productId, itemType: "affiliate" });
      const data = (await res.json()) as { url?: string };
      if (data?.url) window.open(data.url, "_blank", "noopener,noreferrer");
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="space-y-0.5" data-testid="map-browse-partner-price">
      <button type="button" className="text-xs font-medium underline" onClick={open} data-testid="map-browse-partner-price-link">
        {PARTNER_PRICE_LINK_LABEL}
      </button>
      {partnerCommissionShown(true, purchasesAllowed) ? (
        <p className="text-[11px] text-muted-foreground" data-testid="map-browse-partner-commission">{PARTNER_COMMISSION_NOTE}</p>
      ) : null}
      {failed ? <p className="text-[11px] text-destructive">Couldn't open the partner's page. Try again in a moment.</p> : null}
    </div>
  );
}

/**
 * VD-1 (ledger `2026-10-18-viator-direct-live`): Viator activities for the plan's city, read LIVE from the
 * Partner API at request time and never stored. Each card names Viator, states its price as of this read,
 * and opens Viator's own product page (the API's link, with a campaign value); the open is recorded
 * (§16). No review text is shown. Renders nothing when the search is off or the city is not served.
 */
function ViatorLiveRow({ city, tripId, purchasesAllowed }: { city: string; tripId: string; dayNumber: number; purchasesAllowed: boolean }) {
  const url = `/api/viator/live/products?destination=${encodeURIComponent(city)}&surface=browse&limit=10`;
  const { data } = useQuery<ViatorLiveResponse>({ queryKey: [url], staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  const rows = viatorLiveCards(data);
  // CAP-2 Phase 2 (ruling, Nov 5, 2026): a Viator result is not a PlanItemRef — there is no row of ours to re-read — so
  // it offers no "Save to plan". Its partner link ("View on Viator") is the more-info action; booking it is PlanActions'
  // (Phase 3, open mode only).
  if (!rows.length) return null;
  const record = (productCode: string) => {
    apiRequest("POST", "/api/viator/live/click", { productCode, tripId, surface: "browse" }).catch(() => {});
  };
  return (
    <div data-testid="map-browse-viator-live">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{VIATOR_LIVE_HEADING}</p>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md border border-border p-2 text-xs" data-testid={`map-browse-viator-${r.productCode}`}>
            <p className="font-medium">{r.title}</p>
            {r.priceLine ? <p className="text-muted-foreground" data-testid="map-browse-viator-price">{r.priceLine}</p> : null}
            {r.ratingLine ? <p className="text-muted-foreground">{r.ratingLine}</p> : null}
            <p className="text-[11px] text-muted-foreground" data-testid="map-browse-viator-attribution">{VIATOR_ATTRIBUTION_LINE}</p>
            {r.url ? (
              <a
                href={r.url}
                target="_blank"
                rel="sponsored noopener noreferrer"
                className="font-medium underline"
                onClick={() => record(r.productCode)}
                data-testid="map-browse-viator-link"
              >
                {VIATOR_LINK_LABEL}
              </a>
            ) : null}
            {partnerCommissionShown(!!r.url, purchasesAllowed) ? (
              <p className="text-[11px] text-muted-foreground" data-testid="map-browse-viator-commission">{PARTNER_COMMISSION_NOTE}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}


/**
 * Cut-list #1 slice C: the guest's browse add on the map — the one add button, reading "Added ✓" (inert) once the
 * guest plan's items hold this place (R4b-3, read from the server).
 */
function GuestBrowseAdd({
  testId,
  className,
  savedKey,
  dayNumber,
  onAdd,
}: {
  testId: string;
  className: string;
  savedKey: string | null;
  /** The day chip the add is saved to. Null ⇒ "Add to plan" and the row is an Idea. */
  dayNumber: number | null;
  onAdd: () => void;
}) {
  const { saved, inert } = useRefSavedState(savedKey);
  return <AddToPlanButton testId={testId} className={className} pendingKey={savedKey} added={saved} addedInert={inert} dayNumber={dayNumber} onClick={onAdd} />;
}
