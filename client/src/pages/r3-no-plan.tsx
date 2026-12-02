/**
 * R3 U5 - the no-plan landing (board V24 panel 4; V22's phone bar for the 390 shape).
 *
 * Signed-in travellers with no live plan land here from `/`. Guests and other roles keep today's home.
 * `?surface=legacy` keeps today's home too. The pop-up stays closed until Start a plan is tapped.
 *
 * Cities come from the admin market list (falling back to LAUNCH_MARKETS); a closed market appears only when that answer
 * names it. Strings are DRAFT for Leon.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Redirect } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BOARD_BORDER, BOARD_CTA, BOARD_INK, BOARD_LINE, BOARD_TEXT, BOARD_FILL } from "@/components/r3/tokens";
import { R3TopBar } from "@/components/r3/TopBar";
import { LAUNCH_MARKETS } from "@shared/launch-markets";
import { launchCityName, marketStatus } from "@shared/ticker";
import { useAuth } from "@/hooks/use-auth";
import { useMarketStatusSettings } from "@/lib/signup-mode";
import { r3SurfaceParam } from "@/lib/r3-surface";
import { r3HomeDecision, type R3HomePlan } from "@/lib/r3-home";
import { usePlanningOptional } from "@/contexts/PlanningContext";
import { planEntryHref } from "@/lib/plan-entry";
import { waitlistMarketPath } from "@/lib/waitlist-markets";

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

export function R3NoPlanPage() {
  const { settings } = useMarketStatusSettings();
  // A tap opens the pop-up explicitly, through the app's own door.
  const planning = usePlanningOptional();
  const [chosen, setChosen] = useState<string | null>(null);

  // Open cities first, in the admin's order, then the closed ones (beta before dated), as the board draws them.
  const { open, closed } = useMemo(() => {
    const admin = settings.live.filter((slug) => marketStatus(slug, settings) === "live");
    const closedSlugs = [...settings.beta, ...Object.keys(settings.dates)]
      .filter((slug) => marketStatus(slug, settings) !== "live")
      .filter((slug, i, all) => all.indexOf(slug) === i);
    const fallback = admin.length + closedSlugs.length === 0 ? LAUNCH_MARKETS.map((c) => String(c).toLowerCase()) : [];
    return { open: admin.length ? admin : fallback, closed: closedSlugs };
  }, [settings]);

  const all = [...open, ...closed];
  const openNames = open.map((c) => launchCityName(c)).filter(Boolean);
  const openLine = openNames.length ? `Now open in ${openNames.join(", ")}.` : "";
  const firstStep = planEntryHref("around");
  const chosenSlug = chosen && closed.includes(chosen) ? chosen : null;
  const chosenOpening = chosenSlug ? openingLine(settings.dates[chosenSlug]) : null;

  const openPopUp = () => (planning ? planning.open({ newPlan: true }) : window.location.assign(firstStep));

  return (
    <div className="min-h-screen" data-testid="r3-no-plan-page">
      <R3TopBar tripId={null} plan={null} plans={[]} />
      <main className="mx-auto max-w-[760px] px-4 py-8" data-testid="r3-no-plan">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: BOARD_TEXT }} data-testid="r3-no-plan-eyebrow">
          Start a plan
        </p>
        <h1 className="mt-2 text-[28px] font-bold" style={{ color: BOARD_INK }} data-testid="r3-no-plan-title">
          Where are you going?
        </h1>

        <div className="mt-4 flex flex-wrap gap-2" data-testid="r3-no-plan-cities">
          {all.map((slug) => {
            const isOpen = open.includes(slug);
            const selected = slug === chosenSlug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => (isOpen ? openPopUp() : setChosen((c) => (c === slug ? null : slug)))}
                aria-pressed={isOpen ? undefined : selected}
                className="flex min-h-11 items-center rounded-full border px-4 text-[13px] font-medium"
                style={
                  isOpen || selected
                    ? { borderColor: BOARD_BORDER, backgroundColor: BOARD_FILL, color: BOARD_TEXT }
                    : { borderColor: BOARD_LINE, color: BOARD_INK }
                }
                data-testid="r3-no-plan-city"
                data-city={slug}
                data-open={isOpen ? "true" : "false"}
                data-selected={selected ? "true" : "false"}
              >
                {launchCityName(slug)}
              </button>
            );
          })}
        </div>

        {chosenSlug ? (
          <div className="mt-4 space-y-2" data-testid="r3-no-plan-waitlist" data-city={chosenSlug}>
            {chosenOpening ? (
              <p className="text-[12px] text-muted-foreground" data-testid="r3-no-plan-opening">{`Opening ${chosenOpening}`}</p>
            ) : null}
            <Link
              href={waitlistMarketPath(chosenSlug)}
              className="inline-flex min-h-11 items-center rounded-lg px-4 text-[13px] font-semibold text-white"
              style={{ backgroundColor: BOARD_CTA }}
              data-testid="r3-no-plan-waitlist-cta"
              data-city={chosenSlug}
            >
              {`Join the ${launchCityName(chosenSlug)} waitlist`}
            </Link>
          </div>
        ) : null}

        {openLine ? (
          <p className="mt-3 text-[13px] text-muted-foreground" data-testid="r3-no-plan-open-line">{openLine}</p>
        ) : null}

        <button
          type="button"
          onClick={openPopUp}
          className="mt-5 inline-block rounded-lg px-5 py-3 text-[14px] font-semibold text-white"
          style={{ backgroundColor: BOARD_CTA }}
          data-testid="r3-no-plan-start"
        >
          Start a plan
        </button>

      </main>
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

  const decision = r3HomeDecision({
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
