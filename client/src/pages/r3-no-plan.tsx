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
import { Link, Redirect, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { BOARD_BORDER, BOARD_COLUMN, BOARD_CTA, BOARD_INK, BOARD_LINE, BOARD_TEXT, BOARD_FILL } from "@/components/r3/tokens";
import { R3TopBar } from "@/components/r3/TopBar";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { LAUNCH_MARKETS } from "@shared/launch-markets";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { launchCityName, marketStatus } from "@shared/ticker";
import { useAuth } from "@/hooks/use-auth";
import { useMarketStatusSettings } from "@/lib/signup-mode";
import { r3SurfaceParam } from "@/lib/r3-surface";
import { r3EmptyCityChoice, r3HomeDecision, type R3HomePlan } from "@/lib/r3-home";
import { occasionLayoutForGroup, r3LayoutFooter, r3NextSentence } from "@/lib/r3-occasion-layout";
import { emptyIdeaItemBody, emptyIdeaStep } from "@/lib/r3-empty-idea";
import { usePlanningOptional } from "@/contexts/PlanningContext";
import { apiRequest } from "@/lib/queryClient";
import { planTitle, SLIP_REFUSAL_MESSAGES } from "@/lib/trip-slip";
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

const PILL = { borderColor: "var(--r3-board-line)", color: "var(--r3-board-ink)" } as const;
const PILL_ON = { borderColor: "var(--r3-board-border)", backgroundColor: "var(--r3-board-fill)", color: "var(--r3-board-text)" } as const;

/** The city line a mint stores. An unknown slug mints nothing. */
function destinationFor(slug: string): { city: string; destination: string } | null {
  const market = OPERATING_MARKETS.find((m) => m.marketKey === slug);
  const city = market?.cityName ?? launchCityName(slug);
  if (!city) return null;
  return { city, destination: market ? `${market.cityName}, ${market.country}` : city };
}

/**
 * The empty plan, drawn in the R3 frame (V23) under the V24 bar. Nothing here writes a trip.
 * An open city is the action that mints one; a closed city opens its waitlist.
 */
export function R3NoPlanPage() {
  const { settings } = useMarketStatusSettings();
  const [, setLocation] = useLocation();
  const cache = useQueryClient();
  const [chosen, setChosen] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [mintError, setMintError] = useState(false);
  const [composing, setComposing] = useState(false);
  const [ideaTitle, setIdeaTitle] = useState("");
  const [ideaCity, setIdeaCity] = useState<string | null>(null);
  const ideaRef = useRef<HTMLInputElement>(null);
  const mintedId = useRef<string | null>(null);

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
  const chosenSlug = chosen && closed.includes(chosen) ? chosen : null;
  const chosenOpening = chosenSlug ? openingLine(settings.dates[chosenSlug]) : null;
  // No occasion yet: the trip layout, which is also what every other group uses until it has an entry.
  const layout = occasionLayoutForGroup(null);
  const wherePrompt = layout.next[0] === "where" ? r3NextSentence("where") : "";

  useEffect(() => {
    if (composing) ideaRef.current?.focus();
  }, [composing]);

  const mintOpenCity = async (slug: string, idea?: string) => {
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
      const title = idea?.trim();
      if (title) {
        await apiRequest("POST", `/api/trips/${id}/itinerary-items`, emptyIdeaItemBody(title));
      }
      void cache.invalidateQueries({ queryKey: ["/api/trips"] });
      setLocation(`/plans/${id}`);
    } catch {
      setMintError(true);
      setMinting(false);
    }
  };

  const commitIdea = () => {
    const step = emptyIdeaStep({ title: ideaTitle, citySlug: ideaCity, cityOpen: !!ideaCity && open.includes(ideaCity) });
    if (step.step === "save") void mintOpenCity(step.citySlug, step.title);
  };

  return (
    <div className="min-h-screen" data-testid="r3-no-plan-page">
      <R3TopBar tripId={null} plan={null} plans={[]} />
      <PaymentMethodSetupGate placement="band" tone="planner" />
      <div className="mx-auto max-w-[1152px] px-4 py-6 pb-24" data-testid="r3-surface" data-r3-part="empty">
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }} data-testid="r3-eyebrow">
              YOUR PLAN · TRIP
            </p>
            <h1 className="mt-1 text-[34px] font-bold leading-[1.1] text-foreground" data-testid="r3-title">
              Your plan
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {layout.views.map((view, i) => (
              <button
                key={view.id}
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex h-11 items-center rounded-full border px-3 text-[13px] font-medium opacity-50 cursor-not-allowed"
                style={i === 0 ? PILL_ON : PILL}
                data-testid={view.testId}
                data-active={i === 0 ? "true" : "false"}
              >
                {view.label}
              </button>
            ))}
            <button type="button" disabled aria-disabled="true" className="inline-flex h-11 items-center rounded-lg border px-3 text-[13px] font-medium opacity-50 cursor-not-allowed" style={PILL} data-testid="r3-share">Share</button>
            <button type="button" disabled aria-disabled="true" className="inline-flex h-11 w-11 items-center justify-center rounded-lg border text-[16px] opacity-50 cursor-not-allowed" style={PILL} data-testid="r3-menu" aria-hidden="true">⋯</button>
          </div>
        </header>

        <section className="mt-5 rounded-xl border border-border bg-card p-4" data-testid="r3-strip">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground" data-testid="r3-strip-title">What you've told us</p>
          <div className="my-3 border-t border-border" />
          <p className="text-[13px] text-foreground" data-testid="r3-question" data-question="where">
            <span className="font-semibold">Next:</span> {wherePrompt}
          </p>
          <div
            className="mt-3 flex flex-wrap gap-2"
            data-testid="r3-no-plan-cities"
            data-idea-prompt={composing && !ideaCity ? "city" : undefined}
          >
            {all.map((slug) => {
              const isOpen = open.includes(slug);
              const selected = slug === chosenSlug || slug === ideaCity;
              return (
                <button
                  key={slug}
                  type="button"
                  disabled={minting && isOpen}
                  onClick={() => {
                    if (r3EmptyCityChoice(isOpen) !== "mint") {
                      setChosen((c) => (c === slug ? null : slug));
                      return;
                    }
                    if (composing) {
                      setIdeaCity(slug);
                      const step = emptyIdeaStep({ title: ideaTitle, citySlug: slug, cityOpen: true });
                      if (step.step === "save") void mintOpenCity(slug, step.title);
                      return;
                    }
                    void mintOpenCity(slug);
                  }}
                  aria-pressed={isOpen ? undefined : selected}
                  className="flex min-h-11 items-center rounded-full border px-4 text-[13px] font-medium disabled:opacity-60"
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
            <div className="mt-3 space-y-2" data-testid="r3-no-plan-waitlist" data-city={chosenSlug}>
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
          {mintError ? (
            <p className="mt-2 text-[13px] text-muted-foreground" data-testid="r3-empty-mint-error">{SLIP_REFUSAL_MESSAGES.mint_failed}</p>
          ) : null}
        </section>

        <section className="mt-4 flex items-start gap-3" data-testid="r3-days" data-day-count={0} data-stop-count={0}>
          {layout.columns === "days" ? (
          <div className="flex items-start gap-3">
            <section className="w-[180px] shrink-0 rounded-xl border p-3" style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_COLUMN }} data-testid="r3-ideas-column">
              <header className="flex items-baseline justify-between gap-1">
                <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-ideas-title">Ideas</p>
                <span className="text-[11px] text-muted-foreground" data-testid="r3-ideas-count">0 · no day yet</span>
              </header>
              {composing ? (
                <input
                  ref={ideaRef}
                  value={ideaTitle}
                  onChange={(e) => setIdeaTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitIdea();
                    }
                  }}
                  aria-label="Ideas"
                  data-testid="r3-idea-name"
                  data-idea-prompt={ideaCity && !ideaTitle.trim() ? "name" : undefined}
                  className="mt-2 w-full rounded-lg border bg-card px-2 py-1.5 text-[13px] text-foreground"
                  style={{ borderColor: BOARD_LINE }}
                />
              ) : null}
              <button
                type="button"
                disabled={minting}
                onClick={() => {
                  if (!composing) {
                    setComposing(true);
                    return;
                  }
                  commitIdea();
                }}
                className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-1.5 text-[12px] text-muted-foreground disabled:opacity-60"
                style={{ borderColor: BOARD_LINE }}
                data-testid="r3-ideas-add"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </section>
          </div>
          ) : null}
          {layout.panels.includes("map") ? (
          <div className="min-w-0 flex-1" data-testid="r3-map">
            <div className="mb-2 flex items-center gap-1.5" data-testid="r3-map-chips">
              <span className="inline-flex min-h-11 items-center rounded-full border px-3 text-[12px] font-medium" style={PILL_ON} data-testid="r3-map-chip-all">All days</span>
              <span className="ml-auto inline-flex min-h-11 items-center rounded-full border px-3 text-[12px] font-medium" style={PILL} data-testid="r3-map-browse">Browse nearby</span>
            </div>
            <div className="flex min-h-[280px] items-center justify-center rounded-xl" style={{ backgroundColor: BOARD_COLUMN }} data-testid="r3-map-canvas-wrap">
              <p className="text-[13px] text-muted-foreground" data-testid="r3-map-empty">Nothing added yet</p>
            </div>
          </div>
          ) : null}
        </section>

        <footer className="mt-6 flex items-center justify-between rounded-xl border border-border bg-card p-4" data-testid="r3-footer">
          <span className="block text-[13px] text-muted-foreground" data-testid="r3-footer-counts">{r3LayoutFooter(layout, { days: 0, stops: 0, ideas: 0 }, { omitZeroDays: true })}</span>
          <button type="button" disabled className="shrink-0 rounded-lg px-4 text-[13px] font-semibold text-white opacity-50" style={{ backgroundColor: BOARD_INK, height: 44 }} data-testid="r3-finalize">
            Finalize plan
          </button>
        </footer>
      </div>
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
