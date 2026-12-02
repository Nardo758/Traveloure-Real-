/**
 * /plans/:tripId — the Slip's canonical address (SLIP_EXPERIENCE_DISPATCH §4, Spec A + the
 * message→slip deep-link contract). A thin page: it fetches the SAME plancard DTO the
 * PlanCard family reads (auth is server-side on the route — the URL grants nothing) and
 * renders the canonical `SlipView` from the plancard family. `?item=<itemId>` scrolls to and
 * briefly highlights that item row on mount.
 */
import { Loader2 } from "lucide-react";
import { useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { SlipView, type SlipData } from "@/components/plancard/SlipView";
import { R3PlanningSurface } from "@/pages/r3/PlanningSurface";
import { PastPlanCard } from "@/components/r3/PastPlanCard";
import { r3PlanIsPast } from "@/lib/r3-past";
import { useR3SurfaceState } from "@/lib/r3-surface";
import { useSlipLegs } from "@/components/plan/useSlipLegs";
import { ConciergeCard } from "@/components/marketplace/concierge-card";
import { PLAN_LOAD_RATE_LIMITED, planLoadErrorKind, plancardRefetchInterval } from "@/lib/plancard-refetch";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/lib/use-document-title";
import { planViewFromUrl, resolvePlanView } from "@shared/plan-view";
import { ME_PREFERENCES_QUERY_KEY, rememberedPlanView } from "@/lib/plan-view-preference";

export default function SlipViewPage() {
  const { tripId } = useParams<{ tripId: string }>();
  const searchStr = useSearch();
  // R3 (Leon, Dec 1 2026): a traveler plan page DEFAULTS to the R3 surface when the runtime flag is on. `?surface=legacy`
  // is the one opt-out; with the flag off the old page renders. `null` = the one flag read has not answered yet.
  const r3State = useR3SurfaceState(searchStr, `/plans/${tripId ?? ""}`);
  const highlightItemId = new URLSearchParams(searchStr).get("item");
  // The opening planner (`resolvePlanView`, slip-first ledger `2026-11-07-slip-first-landing`): the URL's `?view=`, else
  // the traveler's remembered view (server-side), else Days.
  const urlView = planViewFromUrl(searchStr);
  const prefsQ = useQuery<unknown>({ queryKey: ME_PREFERENCES_QUERY_KEY, staleTime: 60_000, retry: false, enabled: !urlView });

  const { data, isLoading, error, refetch, isFetching } = useQuery<SlipData>({
    // The plancard is LIVE by default (ledger `2026-09-26-slip-renders-live`); only the Trip Card asks
    // for its frozen final (`{ surface: "card" }`), under its own cache key.
    queryKey: [`/api/trips/${tripId}/plancard`],
    enabled: !!tripId,
    staleTime: 30000,
    // Smoke 5 item 5: re-read while the server says item pins are still pending (`plancard-refetch`).
    refetchInterval: (query) =>
      plancardRefetchInterval(query.state.data as { coordinatesPending?: boolean; factsPendingItemIds?: string[] } | undefined),
  });
  // Step 9a (ledger `2026-10-07-step9a-routing-engine`): routed legs between the slip's rows; step 9c
  // (`2026-10-07-step9c-leg-options`) — a routed leg opens its LegSheet, mounted once below.
  const renderLegBetween = useSlipLegs(data as any, tripId);
  // N-5 (round 2): the tab names this plan, never the page before it.
  useDocumentTitle(data?.trip?.title ?? null);
  const openingView = resolvePlanView({
    url: urlView,
    remembered: rememberedPlanView(prefsQ.data),
  });
  const initialView = openingView === "map" ? ("map" as const) : ("list" as const);
  // The remembered view is read before the plan opens, so it never flashes the other planner (a failed read ⇒ Days).
  const viewReady = !!urlView || !prefsQ.isLoading;

  // PENDING (bare plan page): keep this page's own Loader and never flash the old SlipView while the flag read is in
  // flight — the destination is decided, only the answer is missing.
  if (r3State === null) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // R3 FIRST: before the loading guard, the rate-limit return and the load-error return, so the surface is
  // reachable even while the old page would still be spinning.
  if (r3State && data) {
    // U11 (V33): a past plan is the past Trip Card, not the days board. The rule is the plan city's day after the
    // end date; `r3PlanIsPast` owns it (and refuses to call an undated plan past).
    if (r3PlanIsPast(data.trip as any)) {
      return <PastPlanCard data={data} tripId={tripId!} />;
    }
    return <R3PlanningSurface data={data} tripId={tripId!} />;
  }

  if (isLoading || !viewReady) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Smoke 7: a plan already on screen stays on screen when a re-read fails; and a rate limit says
  // so, with a retry — it is never shown as "may not exist" (`planLoadErrorKind`).
  if (!data) {
    if (error && planLoadErrorKind(error) === "rate_limited") {
      return (
        <div className="max-w-2xl mx-auto p-6 text-center" data-testid="slip-load-rate-limited">
          <h2 className="text-xl font-semibold text-foreground">{PLAN_LOAD_RATE_LIMITED}</h2>
          <Button className="mt-3" onClick={() => void refetch()} disabled={isFetching} data-testid="slip-load-retry">
            Try again
          </Button>
        </div>
      );
    }
    return (
      <div className="max-w-2xl mx-auto p-6 text-center" data-testid="slip-load-unavailable">
        <h2 className="text-xl font-semibold text-foreground">Couldn't load this plan</h2>
        <p className="text-sm text-muted-foreground mt-1">
          It may not exist, or you may not have access to it.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4">
      {/* Concierge support — renders only when this trip is a ready-made clone the caller owns
          (ledger 2026-08-22-concierge-revision). Self-gating: null on any other trip. */}
      <ConciergeCard tripId={tripId!} />
      {/* TRIP PASS MOVED INTO THE RAIL (ledger `2026-09-05-slip-rail-regroup`). The card itself is
          unchanged and still the ONE purchase rail — it is now a row of the Build card, beside the
          AI action it covers, rather than a floating card above the plan. Concierge stays here:
          it is self-gating (null on any trip that is not a ready-made clone the caller owns) and
          is a support statement, not a build action. */}
      <SlipView tripId={tripId!} data={data} highlightItemId={highlightItemId} initialView={initialView} renderLegBetween={renderLegBetween} />
      {renderLegBetween.sheet}
    </div>
  );
}
