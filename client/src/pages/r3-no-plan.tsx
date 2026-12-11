/**
 * The no-plan page (board-landing-v2, approved Dec 10 2026): "Plan a trip" on the full planning surface.
 *
 * Signed-in travelers with no live plan land here from `/`. Guests and other roles keep today's home.
 * `?surface=legacy` keeps today's home too. The pop-up stays closed until Start a plan is tapped.
 *
 * Cities come from the admin market list (falling back to LAUNCH_MARKETS); a closed market appears only when that
 * answer names it. Every control on the page does something: the three view pills, the city chips and the city pins.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Redirect, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { R3NoPlanView } from "@/components/r3/NoPlanView";
import { useMinWidth } from "@/hooks/use-min-width";
import { noPlanCities, type NoPlanCity, type NoPlanPhoneTab, type NoPlanViewId } from "@/lib/r3-landing";
import { R3TopBar } from "@/components/r3/TopBar";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { LAUNCH_MARKETS } from "@shared/launch-markets";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { launchCityName, marketStatus } from "@shared/ticker";
import { useAuth } from "@/hooks/use-auth";
import { useMarketStatusSettings } from "@/lib/signup-mode";
import { r3SurfaceParam } from "@/lib/r3-surface";
import { r3EmptyCityChoice, r3HomeDecision, type R3HomePlan } from "@/lib/r3-home";
import { usePlanningOptional } from "@/contexts/PlanningContext";
import { apiRequest } from "@/lib/queryClient";
import { planTitle } from "@/lib/trip-slip";
import { LAST_OPENED_PLAN_KEY } from "@/lib/traveler-home";

// The map library loads only when the map is on screen.
const CityPinsMap = lazy(() => import("@/components/r3/CityPinsMap"));

/** "Opening March 2027": the admin value verbatim when it is text, else a plain "Month YYYY" for an ISO date. */
export function openingLine(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v);
  if (!m) return v;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}


/** The city line a mint stores. An unknown slug mints nothing. */
function destinationFor(slug: string): { city: string; destination: string } | null {
  const market = OPERATING_MARKETS.find((m) => m.marketKey === slug);
  const city = market?.cityName ?? launchCityName(slug);
  if (!city) return null;
  return { city, destination: market ? `${market.cityName}, ${market.country}` : city };
}

/**
 * The no-plan page. Nothing here writes a trip until an open city is tapped (its chip or its pin); a waitlist
 * city opens its waitlist step and writes nothing.
 */
export function R3NoPlanPage() {
  const { settings } = useMarketStatusSettings();
  const [, setLocation] = useLocation();
  const cache = useQueryClient();
  const desktop = useMinWidth(1024);
  const [view, setView] = useState<NoPlanViewId>("days-map");
  const [tab, setTab] = useState<NoPlanPhoneTab>("days");
  const [chosen, setChosen] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [mintError, setMintError] = useState(false);
  const mintedId = useRef<string | null>(null);

  const cities = useMemo(() => {
    const admin = settings.live.filter((slug) => marketStatus(slug, settings) === "live");
    const closedSlugs = [...settings.beta, ...Object.keys(settings.dates)]
      .filter((slug) => marketStatus(slug, settings) !== "live")
      .filter((slug, i, all) => all.indexOf(slug) === i);
    const fallback = admin.length + closedSlugs.length === 0 ? LAUNCH_MARKETS.map((c) => String(c).toLowerCase()) : [];
    return noPlanCities(admin.length ? admin : fallback, closedSlugs);
  }, [settings]);

  const chosenSlug = chosen && cities.some((c) => c.slug === chosen && !c.open) ? chosen : null;
  const chosenOpening = chosenSlug ? openingLine(settings.dates[chosenSlug]) : null;

  const mintOpenCity = async (slug: string) => {
    if (minting || r3EmptyCityChoice(true) !== "mint") return;
    const place = destinationFor(slug);
    if (!place) return;
    setMinting(true);
    setMintError(false);
    try {
      let id = mintedId.current;
      if (!id) {
        const res = await apiRequest("POST", "/api/trips", {
          destination: place.destination,
          title: planTitle({ city: place.city }),
        });
        const trip = (await res.json()) as { id?: string };
        if (!trip.id) throw new Error("no id");
        id = trip.id;
        mintedId.current = id;
      }
      void cache.invalidateQueries({ queryKey: ["/api/trips"] });
      setLocation(`/plans/${id}`);
    } catch {
      setMintError(true);
      setMinting(false);
    }
  };

  const pick = (city: NoPlanCity) => {
    if (r3EmptyCityChoice(city.open) !== "mint") {
      setChosen((c) => (c === city.slug ? null : city.slug));
      return;
    }
    void mintOpenCity(city.slug);
  };

  return (
    <div className="min-h-screen" data-testid="r3-no-plan-page">
      <R3TopBar tripId={null} plan={null} plans={[]} />
      <PaymentMethodSetupGate placement="band" tone="planner" />
      <R3NoPlanView
        cities={cities}
        desktop={desktop}
        view={view}
        onView={setView}
        tab={tab}
        onTab={setTab}
        selectedSlug={chosenSlug}
        opening={chosenOpening}
        minting={minting}
        mintError={mintError}
        onPick={pick}
        map={
          <Suspense fallback={<div className="h-full w-full" aria-hidden="true" />}>
            <CityPinsMap cities={cities} selectedSlug={chosenSlug} onPick={pick} />
          </Suspense>
        }
      />
    </div>
  );
}

/**
 * The home gate. A signed-in traveler (`role === "user"`) lands on their live plan, or on the no-plan page when
 * nothing live remains (U11: past plans do not count). Guests, other roles, and `?surface=legacy` keep today's
 * home. A plans-read error falls through to that home as well. Nothing reads a runtime surface flag.
 */
export function R3NoPlanSwitch({ children }: { children: ReactNode }) {
  // The real URL, read synchronously. (The router's hooks answered without the query string in this position.)
  const { search: liveSearch, pathname: livePath } = typeof window === "undefined"
    ? { search: "", pathname: "/" }
    : window.location;
  const onHome = livePath === "/" || livePath === "";
  const surface = r3SurfaceParam(liveSearch);
  const legacyOptOut = onHome && surface !== null && surface !== "r3";
  const { user, isLoading: authLoading } = useAuth();

  const traveler = !!user && user.role === "user";
  // The plans read only runs for a signed-in traveler: a guest never triggers GET /api/trips (no 401 in the log).
  const { data: plans, isLoading: plansLoading, isError: plansError } = useQuery<R3HomePlan[]>({
    queryKey: ["/api/trips"],
    enabled: onHome && !legacyOptOut && !authLoading && traveler,
  });

  let lastOpenedId: string | null = null;
  try {
    lastOpenedId = typeof window === "undefined" ? null : window.localStorage.getItem(LAST_OPENED_PLAN_KEY);
  } catch {
    // Blocked storage: the soonest live plan still answers.
  }
  const decision = r3HomeDecision({
    lastOpenedId,
    onHome,
    legacyOptOut,
    authLoading,
    signedIn: !!user,
    role: user?.role ?? null,
    plans,
    plansLoading,
    plansError,
  });

  const show =
    decision.kind === "plan" ? "plan"
    : decision.kind === "no-plan" ? "landing"
    : decision.kind === "pending" ? `wait:${decision.reason}`
    : decision.reason === "guest" ? "home:guest"
    : decision.reason === "plans-error" ? "home:plans-error"
    : decision.reason === "other-role" ? "home:other-role"
    : decision.reason === "legacy-opt-out" ? "home:legacy"
    : "home";

  const marker = <span hidden data-testid="r3-no-plan-gate" data-decision={show} data-show={show} />;

  const planning = usePlanningOptional();
  // Hold the auto-open while the home is still deciding and while the no-plan page is up. A guest and another
  // role never set it, so their pop-up opens exactly as today.
  const holding = decision.kind === "pending" || decision.kind === "no-plan";
  useEffect(() => {
    if (!planning) return;
    planning.setHoldAutoOpen(holding);
  }, [planning, holding]);

  if (decision.kind === "legacy" && (decision.reason === "off-home" || decision.reason === "legacy-opt-out")) {
    return <>{children}</>;
  }
  if (decision.kind === "no-plan") {
    return (
      <>
        {marker}
        <R3NoPlanPage />
      </>
    );
  }
  if (decision.kind === "plan") {
    return <Redirect to={`/plans/${decision.tripId}`} replace />;
  }
  if (decision.kind === "pending") {
    return (
      <>
        {marker}
        <div className="min-h-screen" data-testid="r3-shell-pending" />
      </>
    );
  }
  return <>{marker}{children}</>;
}
