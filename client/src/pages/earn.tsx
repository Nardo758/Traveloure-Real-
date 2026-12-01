/**
 * /earn — Ways to Earn hub, role→offering layout
 * (earn-page role-to-offering redesign brief; supersedes the two-tab track
 * toggle while keeping the same data plumbing).
 *
 * Structure: hero → "Which of these is you?" role band (4 cards) → catalog of the selected role's full mapped offering list →
 * featured "you probably didn't know…" strip (is_surprising rows).
 *
 * The role→offering mapping lives in lib/earn-roles.ts (single source of
 * truth, partition-by-construction; see its completeness test). Roles are a
 * presentation layer over the two delivery tracks: in-person = provider
 * catalog by category, remote = expert catalog by service_tier — EXCEPT the
 * Event Planner card, which is fed by BOTH catalogs (ledger
 * `2026-09-04-earn-planner-roles`): the event VENDORS from the provider
 * catalog and the six event PLANNERS from the expert catalog, partitioned by
 * the explicit EVENT_PLANNER_OFFERING_KEYS list. The catalogs are still never
 * merged (§4) — a row carries which side it came from, because that decides
 * which door /start/events sends it through and because the two tables have
 * separate key namespaces (`proposal_planner` exists in both).
 *
 * The revenue-share line reads the rates the fee resolver applies today
 * (/api/fee-policies/keep-rates via `lib/fee-keep-copy.ts`, CP-2).
 * No hardcoded percentages.
 *
 * Editing an offering-type row (is_active, display_name, is_surprising…)
 * changes this page on next render — no deploy. Selecting any offering
 * routes into signup carrying ?offeringTypeKey=… (the one canonical param).
 */

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLaunchMarket, useSignupMode } from "@/lib/signup-mode";
import { earnKeepSentence, KEEP_RATES_ENDPOINT, type PublicKeepRates } from "@/lib/fee-keep-copy";
import { ReadyMadeCalculator } from "@/components/earn/ReadyMadeCalculator";
import { marketHasReadyMade, usableRate } from "@/lib/ready-made-calculator";
import { useSearch, useLocation, Link } from "wouter";
import { Layout } from "@/components/layout";
import { PageLayout, SectionTitle, PAGE_ACTION, PAGE_LINK } from "@/components/company/company-page";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { useAuth } from "@/hooks/use-auth";
import { LOCAL_EXPERT_APPLY_PATH } from "@shared/supply-entry";
import { EARN_ROUND2_COPY } from "@shared/earn-round2-copy";
import { EARN_FOR_PROVIDERS_LABEL } from "@/lib/for-providers-copy";
import { apiRequest } from "@/lib/queryClient";
import { Star, ArrowRight, AlertCircle, PackageOpen, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trackRecruitmentClick } from "@/lib/analytics";
import {
  EARN_ROLES,
  isAffiliateCategory,
  roleForProviderCategory,
  roleForExpertOffering,
  type EarnRole,
  type ExpertTier,
  type RoleKey,
} from "@/lib/earn-roles";

interface ServiceOfferingType {
  offering_type_key: string;
  category_key: string;
  display_name: string;
  tagline: string | null;
  is_surprising: boolean;
  market_scoped: string[] | null;
  sort_order: number;
}

interface ExpertOfferingType {
  offering_type_key: string;
  service_tier: ExpertTier;
  display_name: string;
  tagline: string | null;
  delivery_formats: string[];
  is_surprising: boolean;
  sort_order: number;
}

function TrackPill({ track }: { track: EarnRole["track"] }) {
  const isInPerson = track === "in-person";
  return (
    <span
      className={`text-[10px] font-medium px-2 py-0.5 rounded ${
        isInPerson ? "bg-[color:var(--earn-green-wash)] text-[color:var(--earn-green-ink)]" : "bg-[color:var(--earn-teal-wash)] text-[color:var(--earn-teal)]"
      }`}
    >
      {track}
    </span>
  );
}

function RoleCard({
  role,
  active,
  chips,
  onSelect,
}: {
  role: EarnRole;
  active: boolean;
  chips: string[];
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left bg-white rounded-xl p-4 transition-colors ${
        active ? "border-2 border-[color:var(--earn-teal)]" : "border border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)]"
      }`}
      data-testid={`earn-role-${role.key}`}
      aria-pressed={active}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm font-semibold text-[color:var(--earn-navy)]">{role.label}</span>
        <TrackPill track={role.track} />
      </div>
      <p className="text-xs text-[color:var(--earn-muted)] leading-snug mb-2">{role.blurb}</p>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {chips.map((c) => (
          <span key={c} className="text-[11px] text-[color:var(--earn-muted)] bg-[color:var(--earn-chip)] px-2 py-0.5 rounded-md">
            {c}
          </span>
        ))}
      </div>
    </button>
  );
}

function OfferingRow({
  name,
  tagline,
  testId,
  onClick,
}: {
  name: string;
  tagline: string | null;
  testId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center justify-between gap-3 w-full text-left bg-white border border-[color:var(--earn-border)] rounded-lg px-3.5 py-2.5 transition-colors hover:border-[color:var(--earn-teal)]"
      data-testid={testId}
    >
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[color:var(--earn-ink)]">{name}</div>
        {tagline && <div className="text-xs text-[color:var(--earn-muted)] mt-0.5">{tagline}</div>}
      </div>
      <span className="text-xs font-medium text-[color:var(--earn-teal-ink)] whitespace-nowrap group-hover:translate-x-0.5 transition-transform">
        I do this →
      </span>
    </button>
  );
}

export default function EarnPage() {
  const searchString = useSearch();
  const [, navigate] = useLocation();
  const { openSignInModal } = useSignInModal();
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  // ── Gap 14 (ledger `2026-09-04-earn-contained-fixes`): "Don't see your trade?" ──────────
  // The catalog is finite and admin-edited, and a person whose trade is not on it had nowhere
  // to say so — they either picked a wrong-but-close row or left. The queue for exactly this
  // already exists (`offering_type_requests`, migration 189, surfaced on /admin/categories and
  // /admin/content-ops), and the provider wizard already files into it. This is the SAME rail —
  // `POST /api/me/offering-requests`, no new route, no new table — reached one step earlier,
  // before signup rather than mid-listing.
  //
  // AUTH: the endpoint is under `/api/me` and is `isAuthenticated`. /earn is a PUBLIC
  // pre-signup surface, so a guest is routed through the existing sign-in modal with a
  // `returnTo` back here — never allowed to type a request that would 401 on submit (§13: we
  // ask before the work, not after it).
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestName, setRequestName] = useState("");
  const [requestDescription, setRequestDescription] = useState("");
  const [requestSubmitted, setRequestSubmitted] = useState<string | null>(null);

  const offeringRequestMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/me/offering-requests", {
        requestedName: requestName.trim(),
        description: requestDescription.trim() || undefined,
      }),
    onSuccess: () => {
      setRequestSubmitted(requestName.trim());
      setRequestOpen(false);
      setRequestName("");
      setRequestDescription("");
    },
  });

  // S-10: the Local Expert card can have an empty catalog, so "I do this" never renders.
  // This button is the role's own application, with or without a published offering.
  // Signed out, the existing sign-in modal returns to that application (#1601).
  const applyAsLocalExpert = () => {
    if (authLoading) return;
    if (!isAuthenticated) {
      openSignInModal({
        intent: "supply",
        returnTo: LOCAL_EXPERT_APPLY_PATH,
        title: "Sign in to apply as a Local Expert",
        description: "Create an account or sign in, and you'll come back to the Local Expert application.",
      });
      return;
    }
    navigate(LOCAL_EXPERT_APPLY_PATH);
  };

  const openOfferingRequest = () => {
    if (!isAuthenticated) {
      openSignInModal({
        title: "Sign in to tell us about your trade",
        description: "We route these to the team that adds new offering types — we just need to know who to follow up with.",
        returnTo: window.location.pathname + window.location.search,
      });
      return;
    }
    setRequestSubmitted(null);
    setRequestOpen(true);
  };

  // URL is the single source of truth for the selected role (deep-linkable).
  // Legacy ?track= deep links map onto the role layer.
  const params = new URLSearchParams(searchString);
  const roleParam = params.get("role") ?? (params.get("track") === "expert" ? "trip_planner" : params.get("track") === "provider" ? "service_provider" : null);
  const activeKey: RoleKey = (EARN_ROLES.some((r) => r.key === roleParam)
    ? roleParam
    : "service_provider") as RoleKey;
  const activeRole = EARN_ROLES.find((r) => r.key === activeKey)!;

  const setRole = (key: RoleKey) => navigate(`/earn?role=${key}`, { replace: true });

  // A deep link names a track (`/earn?role=…`, the footer's four links): bring that card into
  // view once on arrival. On a phone the four cards stack, so the 3rd and 4th sit below the fold
  // and the page used to open with the selected track out of sight (footer-pages audit). Only
  // when the URL named a role, and only if the card is not already fully visible.
  const scrolledForRole = useRef(false);
  useEffect(() => {
    if (!roleParam || scrolledForRole.current) return;
    scrolledForRole.current = true;
    const el = document.querySelector<HTMLElement>(`[data-testid="earn-role-${activeKey}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top >= 0 && r.bottom <= window.innerHeight) return;
    el.scrollIntoView({ block: "center" });
  }, [roleParam, activeKey]);

  // ── Data: the two offering catalogs ──────────────────────────────────────
  const { data: providerOfferings, isLoading: loadingProv, error: errProv, refetch: refetchProv } = useQuery<ServiceOfferingType[]>({
    queryKey: ["/api/offering-types/services"],
    staleTime: 5 * 60_000,
  });
  const { data: expertOfferings, isLoading: loadingExp, error: errExp, refetch: refetchExp } = useQuery<ExpertOfferingType[]>({
    queryKey: ["/api/offering-types/experts"],
    staleTime: 5 * 60_000,
  });
  // ── Revenue share: the resolver's own rates, never a typed number (§8, CP-2) ─────
  const { data: keepRates } = useQuery<PublicKeepRates>({ queryKey: [KEEP_RATES_ENDPOINT], staleTime: 60_000 });
  const keepSentence = earnKeepSentence(keepRates);
  // LW-1g: the Ready-Made calculator shows only with a usable rate from the fee resolver AND Ready-Made Trips on
  // sale in the launch market ("hide it in markets without Ready-Made Trips"). Either answer missing ⇒ hidden.
  const readyMadeRate = usableRate(keepRates?.readyMadePlatformRate);
  const signupMode = useSignupMode().data;
  const launchMarket = useLaunchMarket();
  const { data: readyMadeFeed } = useQuery<{ listings: { market?: string | null }[] }>({ queryKey: ["/api/ready-made"], staleTime: 60_000 });
  const showReadyMadeCalculator =
    readyMadeRate !== null &&
    marketHasReadyMade(readyMadeFeed?.listings, signupMode?.launchMarketSlug);

  // ── Role → offerings (partition functions from the config module) ────────
  // Both catalogs are asked for every card and the partition functions decide.
  // For three of the four cards exactly one side answers; for Event Planner
  // both do, which is the whole point of that card. `catalog` rides along
  // because the two tables have SEPARATE key namespaces — `proposal_planner`
  // is a row in each — so it is what keeps React keys and test ids unique.
  const offeringsForRole = (
    key: RoleKey
  ): { key: string; catalog: "provider" | "expert"; name: string; tagline: string | null }[] => [
    ...(providerOfferings ?? [])
      .filter((o) => !isAffiliateCategory(o.category_key) && roleForProviderCategory(o.category_key) === key)
      .map((o) => ({ key: o.offering_type_key, catalog: "provider" as const, name: o.display_name, tagline: o.tagline })),
    ...(expertOfferings ?? [])
      .filter((o) => roleForExpertOffering(o.service_tier, o.offering_type_key) === key)
      .map((o) => ({ key: o.offering_type_key, catalog: "expert" as const, name: o.display_name, tagline: o.tagline })),
  ];

  // Every Event Planner row — vendor or planner — still lands on the /start/events
  // fork, which asks which side of the event you are on and FORWARDS the offering
  // params to the door you pick. That is why the key may be shared between the two
  // catalogs: each door resolves it against its own table.
  const handleSelect = (role: EarnRole, offeringKey: string, displayName: string) => {
    // #323: every offering pick on /earn is a recruitment click, recorded before the navigation.
    trackRecruitmentClick({ source: "earn_offering", target: `${role.key}:${offeringKey}` });
    const sep = role.signupPath.includes("?") ? "&" : "?";
    navigate(
      `${role.signupPath}${sep}offeringTypeKey=${encodeURIComponent(offeringKey)}&offeringName=${encodeURIComponent(displayName)}`
    );
  };

  // Featured strip: surprising rows from both catalogs, clickable into the
  // owning role's signup.
  const surprising: { key: string; catalog: "provider" | "expert"; name: string; role: EarnRole }[] = [
    ...(providerOfferings ?? [])
      .filter((o) => o.is_surprising && !isAffiliateCategory(o.category_key))
      .map((o) => ({
        key: o.offering_type_key,
        catalog: "provider" as const,
        name: o.display_name,
        role: EARN_ROLES.find((r) => r.key === roleForProviderCategory(o.category_key))!,
      })),
    ...(expertOfferings ?? [])
      .filter((o) => o.is_surprising)
      .map((o) => ({
        key: o.offering_type_key,
        catalog: "expert" as const,
        name: o.display_name,
        role: EARN_ROLES.find((r) => r.key === roleForExpertOffering(o.service_tier, o.offering_type_key))!,
      })),
  ];

  // Event Planner reads BOTH catalogs, so it is loading while either is and broken
  // if either is — showing half a card as if it were the whole list would be the
  // dishonest failure mode (§13).
  const spansBothCatalogs = activeKey === "event_planner";
  const catalogLoading = spansBothCatalogs
    ? loadingProv || loadingExp
    : activeRole.track === "in-person"
    ? loadingProv
    : loadingExp;
  const catalogError = spansBothCatalogs
    ? errProv ?? errExp
    : activeRole.track === "in-person"
    ? errProv
    : errExp;
  const catalogRefetch = spansBothCatalogs
    ? () => {
        void refetchProv();
        void refetchExp();
      }
    : activeRole.track === "in-person"
    ? refetchProv
    : refetchExp;
  const catalog = offeringsForRole(activeKey);

  return (
    <Layout>
      <PageLayout
        // CITY-1: the marquee market's name from settings, never a typed city (empty until it is known).
        title={launchMarket ? `Get paid for what you already know about ${launchMarket.cityName}` : ""}
        titleTestId="earn-hero-title"
        testId="earn-hero"
        lead={
          <>
            <p className="text-muted-foreground">
              Pick the role that sounds like you — see exactly what you'd offer and what you keep.
            </p>
            <p className="mt-3 text-[14px]">
              <span className="text-muted-foreground">Already a partner?</span>{" "}
              <button
                type="button"
                onClick={() => openSignInModal()}
                className={PAGE_LINK}
                data-testid="earn-signin"
              >
                Sign in →
              </button>
            </p>
          </>
        }
      >
        {/* ── Role band: "Which of these is you?" ──────────────────────── */}
        <section>
          <div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3">
              <SectionTitle className="w-full sm:w-auto">Which of these is you?</SectionTitle>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[color:var(--earn-muted)]">
                <span className="w-2 h-2 rounded-sm bg-[color:var(--earn-green)]" /> in-person
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[color:var(--earn-muted)]">
                <span className="w-2 h-2 rounded-sm bg-[color:var(--earn-teal)]" /> remote
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5" data-testid="earn-role-band">
              {EARN_ROLES.map((role) => (
                <RoleCard
                  key={role.key}
                  role={role}
                  active={role.key === activeKey}
                  chips={offeringsForRole(role.key).slice(0, 3).map((o) => o.name)}
                  onSelect={() => setRole(role.key)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* ── Catalog: the selected role's full mapped offering list ───── */}
        <section className="rounded-xl border bg-card p-5 sm:p-6">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <SectionTitle testId="earn-catalog-title">
                {activeRole.label} · all services
              </SectionTitle>
              {/* The provider role's own door (ledger `2026-12-01-for-providers-landing`): /earn lists what a role
                  CAN sell; /for-providers is where a provider sees the page those services live on. The two surfaces
                  must never contradict each other, so the link is the only claim here — no fee words, no numbers.
                  DRAFT label, listed in the PR body for Leon's stamp. */}
              {activeKey === "service_provider" && (
                <Link href="/for-providers" className={`${PAGE_LINK} text-sm`} data-testid="earn-for-providers">
                  {EARN_FOR_PROVIDERS_LABEL}
                </Link>
              )}
              {activeKey === "local_expert" && (
                <Button
                  type="button"
                  onClick={applyAsLocalExpert}
                  disabled={authLoading}
                  className={PAGE_ACTION.primary}
                  data-testid="earn-apply-local-expert"
                >
                  {/* TB4.12 (round 2): Wording approved — Leon (Nov 10, 2026, 12:34 PM ET). Replaces "Apply as a
                      Local Expert" on this button only; the sign-in prompt's words are unchanged. */}
                  {EARN_ROUND2_COPY.localExpertsApplyNow}
                </Button>
              )}
            </div>
            {catalogLoading ? (
              <p className="text-sm text-[color:var(--earn-muted)]">Loading offerings…</p>
            ) : catalogError ? (
              <div
                className="flex flex-col items-center gap-3 py-8 px-5 bg-[color:var(--earn-coral-bg)] border border-[color:var(--earn-coral-border)] rounded-xl text-center"
                data-testid="earn-catalog-error"
              >
                <AlertCircle className="w-7 h-7 text-[color:var(--earn-coral-ink)]" />
                <div>
                  <p className="text-sm font-semibold text-destructive">Couldn't load offerings</p>
                  <p className="text-xs text-destructive/80 mt-0.5">There was a problem fetching the catalog. Please try again.</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => catalogRefetch()}
                  className={PAGE_ACTION.secondary}
                  data-testid="earn-catalog-retry"
                >
                  Retry
                </Button>
              </div>
            ) : catalog.length === 0 ? (
              <div
                className="flex flex-col items-center gap-2 py-8 px-5 bg-white border border-dashed border-[color:var(--earn-border-dash)] rounded-xl text-center"
                data-testid="earn-catalog-empty"
              >
                <PackageOpen className="w-7 h-7 text-[color:var(--earn-faint)]" />
                <p className="text-sm text-[color:var(--earn-muted)]">No offerings published yet.</p>
              </div>
            ) : (
              <div className="grid gap-2" data-testid="earn-catalog">
                {catalog.map((o) => (
                  <OfferingRow
                    key={`${o.catalog}:${o.key}`}
                    name={o.name}
                    tagline={o.tagline}
                    testId={`earn-offering-${o.catalog}-${o.key}`}
                    onClick={() => handleSelect(activeRole, o.key, o.name)}
                  />
                ))}
              </div>
            )}

            {/* Gap 14: the catalog is finite. Say so, and give the person whose trade is not on
                it somewhere to go — the EXISTING offering-request queue. Rendered whatever the
                catalog's state is: "not listed" is exactly as true when the list failed to load
                or is empty as when it loaded fine. */}
            <div className="mt-3" data-testid="earn-trade-request">
              {requestSubmitted ? (
                <p
                  className="inline-flex items-start gap-1.5 text-xs text-[color:var(--earn-teal-ink)]"
                  data-testid="earn-trade-request-done"
                >
                  <Check className="w-3.5 h-3.5 mt-[1px] flex-shrink-0" />
                  <span>
                    Thanks — we've logged <span className="font-medium">{requestSubmitted}</span>. We review these
                    by hand and will follow up by email. We can't promise a date.
                  </span>
                </p>
              ) : requestOpen ? (
                <form
                  className="rounded-lg border border-[color:var(--earn-border)] bg-white p-3.5 max-w-md"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!requestName.trim()) return;
                    offeringRequestMutation.mutate();
                  }}
                  data-testid="earn-trade-request-form"
                >
                  <Label htmlFor="earn-request-name" className="text-[13px] font-medium text-[color:var(--earn-ink)]">
                    What do you do?
                  </Label>
                  <Input
                    id="earn-request-name"
                    value={requestName}
                    onChange={(e) => setRequestName(e.target.value)}
                    placeholder="e.g. Kimono dressing, Sound bath facilitator"
                    maxLength={120}
                    className="mt-1.5"
                    data-testid="earn-trade-request-name"
                  />
                  <Label htmlFor="earn-request-desc" className="mt-3 block text-[13px] font-medium text-[color:var(--earn-ink)]">
                    Anything else? (optional)
                  </Label>
                  <Textarea
                    id="earn-request-desc"
                    value={requestDescription}
                    onChange={(e) => setRequestDescription(e.target.value)}
                    placeholder="Who it's for, how you deliver it, what travelers ask you for."
                    rows={3}
                    className="mt-1.5"
                    data-testid="earn-trade-request-description"
                  />
                  {offeringRequestMutation.isError && (
                    <p className="mt-2 text-xs text-destructive" data-testid="earn-trade-request-error">
                      We couldn't send that. Please try again.
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!requestName.trim() || offeringRequestMutation.isPending}
                      className={PAGE_ACTION.primary}
                      data-testid="earn-trade-request-submit"
                    >
                      {offeringRequestMutation.isPending ? "Sending…" : "Send"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setRequestOpen(false)}
                      data-testid="earn-trade-request-cancel"
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={openOfferingRequest}
                  className={`${PAGE_LINK} text-xs`}
                  data-testid="earn-trade-request-open"
                >
                  Don't see your trade? Tell us →
                </button>
              )}
            </div>
          </div>
        </section>

        {keepSentence && (
          <p className="text-[14px] text-foreground" data-testid="earn-keep-sentence">
            {keepSentence}
          </p>
        )}
        {/* TB4.13 (round 2): how a partner is paid, said once on the earn page beside what they keep. Wording approved —
            Leon (Nov 10, 2026, 12:34 PM ET). A statement of the rail only — no rate, no amount (§8). */}
        <p className="text-[14px] text-[color:var(--earn-muted)]" data-testid="earn-payout-sentence">
          {EARN_ROUND2_COPY.payoutSentence}
        </p>

        {showReadyMadeCalculator && readyMadeRate !== null && (
          <ReadyMadeCalculator rate={readyMadeRate} showExample={keepRates?.readyMadeExampleEnabled === true} />
        )}

        {/* ── Featured strip: is_surprising rows ───────────────────────── */}
        {surprising.length > 0 && (
          <div>
            <div
              className="flex items-center gap-1.5 text-[13px] font-medium text-[color:var(--earn-ink)] mb-2.5"
              data-testid="earn-surprising-label"
            >
              <Star className="w-4 h-4 text-[color:var(--earn-gold)]" />
              <span>You probably didn't know you could get paid to…</span>
            </div>
            <div className="flex flex-wrap gap-2" data-testid="earn-surprising-row">
              {surprising.map((s) => (
                <button
                  key={`${s.catalog}:${s.key}`}
                  type="button"
                  onClick={() => handleSelect(s.role, s.key, s.name)}
                  className="text-xs text-[color:var(--earn-teal)] bg-[color:var(--earn-teal-wash)] px-2.5 py-1 rounded-md hover:bg-[color:var(--earn-teal-wash)] hover:opacity-80 transition-colors inline-flex items-center gap-1"
                  data-testid={`earn-surprising-${s.catalog}-${s.key}`}
                >
                  {s.name}
                  <ArrowRight className="w-3 h-3" />
                </button>
              ))}
            </div>
          </div>
        )}
      </PageLayout>
    </Layout>
  );
}
