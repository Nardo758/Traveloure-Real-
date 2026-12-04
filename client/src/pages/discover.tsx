import { announceTripAdd, runGuestAdd } from "@/lib/plan-add-runner";
import { savedRefKey as addRefKey } from "@/lib/saved-refs";
import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { needHelpBody } from "@/lib/discover-need-help";
import { readyMadeShelfState, READY_MADE_SHELF_COPY } from "@/lib/ready-made-shelf-state";
import { useQuery, useMutation } from "@tanstack/react-query";
import { GUEST_PLAN_COPY } from "@shared/guest-plan-copy";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { createComparison as createComparisonRequest } from "@/lib/create-comparison";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useLocationMismatchGate } from "@/hooks/use-location-mismatch-gate";
import { earnerProfilePath } from "@/lib/earner-address";
import { deliveryMethodLabel } from "@/lib/delivery-method-label";
import { offeringActionLabel, offeringActionIsMessageOnly, buildStorefrontActionHref } from "@/lib/storefront-offering-action";
import { useExpertAvailability } from "@/lib/expert-availability";
import { useAskExpert } from "@/lib/use-ask-expert";
import type { BuyAction } from "@shared/buy-action";
import { LocationMismatchDialog } from "@/components/location-mismatch-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link, useLocation, useSearch } from "wouter";
import {
  Search,
  MapPin,
  Star,
  Clock,
  DollarSign,
  Camera,
  Car,
  UtensilsCrossed,
  Baby,
  Compass,
  Briefcase,
  Wrench,
  Heart,
  Sparkles,
  Dog,
  PartyPopper,
  Laptop,
  Languages,
  Award,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShoppingCart,
  Plus,
  Check,
  Building2,
  Globe,
  BookOpen,
  Ticket,
  TrendingUp,
  Calendar,
  Users,
  ArrowRight,
  GitCompare,
  Zap,
  Trophy,
  CheckCircle,
  Mountain,
  Cake,
  Gem,
  Palmtree,
  ConciergeBell,
  Flower2,
  Music,
  Landmark,
  Umbrella,
  ShoppingBag,
  SlidersHorizontal,
} from "lucide-react";
import { isExpertRole, isProviderRole } from "@shared/roles";
import { useTripContext } from "@/lib/trip-context";
import { serviceDetailHref } from "@/lib/trip-target";
import { useAddPlanResolution } from "@/hooks/use-open-plans";
// The browse's OWN url contract, stated once and shared with every surface that links in (the
// slip's D6 role chips are the first — ledger `2026-09-06-role-chips-filter`, §18 rule 1). This
// page is the READER; a bare literal here is how a link and the page it points at drift apart.
import { SERVICES_BROWSE_CATEGORY_PARAM, SERVICES_BROWSE_THEME_PARAM } from "@/lib/services-browse";
import { DiscoverThemeFilter } from "@/components/discover-theme-filter";
import { ServiceTypeFilter } from "@/components/service-type-filter";
import { AskExpertButton } from "@/components/ask-expert-button";
import { SERVICE_TYPE_FILTER_PARAM, emptyConciergeLine, readFailureMessage, serviceTypeFromUrl } from "@/lib/service-type-filter";
import { SERVICES_PROVIDER_INVITE_CTA, SERVICES_PROVIDER_INVITE_LINE } from "@/lib/for-providers-copy";
import { parseDiscoverThemeParam } from "@shared/experience-themes";
// L11 (ledger `2026-09-07-discover-in-shell`): the plan chip + "For your plan" role chips. Both
// derivations already exist and are CALLED here, never re-implemented (§18 rule 1) —
// `planRoleChips` is `slipEventRoleChips` asked for a whole plan, and `roleLabel` is the ONE
// place a `service_categories.category_key` becomes words.
import { planRoleChips } from "@/lib/slip-event-roles";
import { roleLabel, type HireRoleCategory } from "@/lib/hire-from-slip";
import { useTrip } from "@/hooks/use-trips";
// Saved places, MOVED from Home by the same lane (Locked Decision 45 (8)) — same components, same
// reads, same empty-state behaviour; only their mount changed.
import { SavedTripsSection } from "@/components/dashboard/SavedTripsSection";
import { WishlistSection } from "@/components/dashboard/WishlistSection";
import { ADDED_TO_CART_TITLE, ADDED_TO_PLAN_TITLE, ADD_TO_PLAN_FAILED_TITLE } from "@/lib/plan-vocabulary";
import { PlanActions, usePlanActionsVisible } from "@/components/plan/PlanActions";
import { CardActions } from "@/components/plan/CardActions";
import { cardContentItem } from "@/lib/card-actions";
import { planActionFromBuyAction } from "@/lib/plan-actions";
import { refreshSavedRefs, savedRefKey } from "@/lib/saved-refs";
import { decideAddTarget, GUEST_CART_SAVED_NOTE, listingPlanItemBody } from "@/lib/add-target";
import { useSignupMode } from "@/lib/signup-mode";
import { guestSaveErrorMessage, guestSavedMessage, saveToGuestPlan } from "@/lib/waitlist-guest-plan";
import { PlanPickerDialog, useStartPlanThenAdd, type PickablePlan } from "@/components/plan-picker";
import { syncActiveTripToContext } from "@/lib/trip-selection";
import type { LucideIcon } from "lucide-react";
import {
  pageContainerClass,
  PageTitle,
  SectionTitle,
  HEADING_STYLE,
  PAGE_ACTION,
  PAGE_LINK,
} from "@/components/company/company-page";

// Geist Mono — labels & numbers per the earn grammar (2026-08-25-marketplace-earn-grammar).
// Applied inline the same way Fraunces is (runtime theme fonts, loaded in index.html).
const EARN_MONO = "'Geist Mono', ui-monospace, monospace";
/**
 * THE CURATED CHIP SHORTLIST on /services — a handful of disciplines, deliberately not the whole
 * taxonomy (the rail says so under itself). Hoisted out of the JSX so the same list can be read
 * BOTH to draw the chips and to decide whether the currently applied filter is already among them
 * (ledger `2026-09-06-role-chips-filter`) — two copies of "which chips are curated" is the drift
 * class §18 rule 1 names.
 */
const QUICK_CATEGORY_SLUGS = [
  "tours-experiences",
  "food-culinary",
  "photography-videography",
  "transportation-logistics",
  "health-wellness",
  "visa-assistance",
] as const;
const SERVICE_SORT_OPTIONS = [
  { value: "rating", label: "Rating" },
  { value: "reviews", label: "Most Reviews" },
  { value: "price_low", label: "Price: Low to High" },
  { value: "price_high", label: "Price: High to Low" },
] as const;
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { PlanEntryCta } from "@/components/planning/plan-entry-cta";
import { TravelPulseCard, TravelPulseTrendingData } from "@/components/travelpulse/TravelPulseCard";
import { CityGrid } from "@/components/travelpulse/CityGrid";
import { EventsCalendar } from "@/components/events/EventsCalendar";
import { TripQueueIndicator } from "@/components/TripQueueIndicator";
import { SEOHead } from "@/components/seo-head";
import { AIMatchedExpertsSection } from "@/components/ai-matched-experts-section";
import { CardGridSkeleton } from "@/components/ui/loading-skeleton";
import { planTypeLabel, planTypeDisplay } from "@shared/ready-made-plan-types";
import { trackSearchEvent } from "@/lib/analytics";
import { CuratedContentSection } from "@/components/curated-content-section";
import { UnifiedResultGrid, catalogItemToUnifiedResult } from "@/components/unified-result-card";
import type { CatalogItem } from "@/types/catalog";

// Ready-Made shelf DTO (GET /api/ready-made) — teaser fields only; the itinerary stays behind
// the purchase→clone gate.
type ReadyMadeShelfListing = {
  id: string;
  title: string;
  planType: string | null;
  planTypeCustom: string | null;
  market: string;
  durationDays: number;
  pricingMode: string;
  priceCents: number | null;
  heroImageUrl: string | null;
  authorName: string;
  /** source-link fallback (2026-08-25-card-source-link): a handle-less author (no /s/ page)
   *  links to their expert profile /experts/:id — never plain text. */
  authorId: string;
  authorHandle: string | null;
  /** Approval-time snapshot counts (jsonb); teaser display only, may be null (§13). */
  insideCounts: { days?: number; items?: number; byType?: Record<string, number> } | null;
  section: "trips_by_locals" | "advisor";
};

// Theme chip/shelf ICONS only — presentational metadata. Labels always come from the shared
// vocabulary (planTypeLabel/planTypeDisplay, shared/ready-made-plan-types.ts), never restated
// here, so a vocabulary change can't drift this file's text.
const READY_MADE_THEME_ICONS: Record<string, typeof Award> = {
  hiking_itinerary: Mountain,
  road_trip_itinerary: Car,
  city_itinerary: Building2,
  food_culture_itinerary: UtensilsCrossed,
  birthday_plan: Cake,
  wedding_plan: Heart,
  proposal_plan: Gem,
  corporate_retreat_plan: Briefcase,
  adventure_outdoors: Compass,
  romance_honeymoon: Heart,
  family_trip: Users,
  wellness_retreat: Flower2,
  photography_tour: Camera,
  nightlife_entertainment: Music,
  cultural_heritage: Landmark,
  beach_island: Umbrella,
  festival_seasonal: PartyPopper,
  shopping_style: ShoppingBag,
  custom: Sparkles,
};

/** Chip/shelf heading for a theme KEY (aggregate label — per-listing custom text stays on the
 *  card via planTypeDisplay). `custom` aggregates as "Custom themes"; untyped grandfathers as
 *  "More trips". */
function readyMadeThemeHeading(key: string): string {
  if (key === "custom") return "Custom themes";
  return planTypeLabel(key) ?? "More trips";
}

/**
 * Ready-Made shelf card, theme-first: the theme is the eyebrow (per-listing custom text via
 * planTypeDisplay), the author type is a badge. The author row lives OUTSIDE the detail-page
 * link so the storefront link is a real, un-nested anchor — StorefrontLink's Discover-card
 * constraint solved by structure. No handle → plain text, never a dead /s/ link (rule 1).
 */
function ReadyMadeThemeCard({ listing: l }: { listing: ReadyMadeShelfListing }) {
  const [, navigateTo] = useLocation();
  const price = l.priceCents === null ? null : l.priceCents / 100;
  const itemCount = l.insideCounts?.items ?? null;
  const roleLabel = l.section === "trips_by_locals" ? "Local Expert" : "Trip Planner";
  // Card-source-link (2026-08-25-card-source-link): the author ALWAYS links to its source —
  // claimed handle → /s/:handle, else the author's expert profile. Never plain text.
  // ONE decision about how a row addresses an earner (Locked Decision 40 lane 3, §18 rule 1).
  const sourceHref = earnerProfilePath({ handle: l.authorHandle, id: l.authorId }) ?? "/experts";
  const sourceLabel = l.authorHandle ? `@${l.authorHandle}` : l.authorName;

  return (
    <div
      className="h-full flex flex-col bg-[var(--earn-card)] border border-[color:var(--earn-border)] rounded-2xl overflow-hidden shadow-card hover:shadow-card-hover transition-shadow"
      data-testid={`rm-shelf-card-${l.id}`}
    >
      {/* Photo — real cover or an honest flat token placeholder (§13); opens the detail page. */}
      <Link href={`/ready-made/${l.id}`} className="block cursor-pointer">
        <div className="relative h-[140px] bg-[color:var(--earn-chip)]">
          {l.heroImageUrl && (
            <img src={l.heroImageUrl} alt={l.title} className="w-full h-full object-cover" />
          )}
          {/* E2 (cosmetic-public-surfaces dispatch): `bg-[var(--earn-ink)]` with a /70 opacity modifier compiled to no
              CSS rule at all — verified in the built bundle. The dispatch's suggested
              `bg-[color:var(--earn-ink)]` form with the same /70 modifier was tried next and ALSO produced no rule (verified
              the same way, on this codebase's existing `bg-[color:var(--x)]/NN` usages
              elsewhere — none of them emit an opacity-bearing rule either: `--earn-ink` is a
              bare hex literal, not the space-separated RGB channel triple Tailwind's opacity
              modifier needs to build `rgb(var(--x) / <alpha>)`). Writing the `color-mix()` as a
              literal arbitrary value sidesteps the modifier machinery entirely and DOES compile
              (confirmed in the built bundle). Same fix at the other card's copy below. */}
          <span
            className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[9.5px] uppercase tracking-wide bg-[color-mix(in_srgb,var(--earn-ink)_70%,transparent)] text-white"
            style={{ fontFamily: EARN_MONO }}
          >
            {l.market}
          </span>
          {/* No zero, no placeholder where the source has no value (footer-pages ruling, Sep 28,
              2026): the price badge renders only for a finite price above 0, else it is omitted.
              The "Pricing pending" button below still says why the listing cannot be bought. */}
          {price !== null && Number.isFinite(price) && price > 0 && (
            <span
              className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[12px] font-semibold bg-[var(--earn-card)] text-[color:var(--earn-ink)] border border-[color:var(--earn-border)]"
              style={{ fontFamily: EARN_MONO }}
            >
              {`$${price.toFixed(0)}`}
              {l.pricingMode === "per_traveler" ? "/traveler" : ""}
            </span>
          )}
        </div>
      </Link>

      {/* Body */}
      <div className="p-3.5 flex-1 flex flex-col">
        <span
          className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-coral-ink)]"
          style={{ fontFamily: EARN_MONO }}
        >
          {planTypeDisplay(l.planType, l.planTypeCustom)}
        </span>
        <Link
          href={`/ready-made/${l.id}`}
          className="text-[15px] font-semibold text-[color:var(--earn-ink)] leading-snug line-clamp-1 mt-0.5 hover:underline"
        >
          {l.title}
        </Link>
        <div className="text-[12px] text-[color:var(--earn-muted)] mt-1 truncate">
          {l.market} · {l.durationDays} days · by{" "}
          <Link
            href={sourceHref}
            className="text-[color:var(--earn-teal-ink)] hover:underline"
            data-testid={`link-rm-author-${l.id}`}
          >
            {sourceLabel}
          </Link>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-2.5">
          <span
            className="px-2 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wide bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
            style={{ fontFamily: EARN_MONO }}
          >
            {roleLabel}
          </span>
          {itemCount != null && (
            <span
              className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-[var(--earn-chip)] text-[color:var(--earn-muted)]"
              style={{ fontFamily: EARN_MONO }}
            >
              {itemCount} items
            </span>
          )}
        </div>

        {/* D-3 (decision-maker ruling 2026-09-15, option A; ledger
            `2026-09-15-d3-readymade-separate-checkout`). THIS CARD PUTS THE PRICE BADGE AND THE
            "N items" CHIP ON THE SAME TILE, which reads as "N items for $X". It is not: a
            ready-made purchase is its own PaymentIntent against `ready_made_trips`, and the
            bookable services inside the plan are reservations bought separately through the cart at
            their own listing price — the two are never mixed in one checkout. One line, in the
            card's voice, so the store never implies otherwise (§13). */}
        <p
          className="text-[10.5px] text-[color:var(--earn-muted)] leading-snug mt-2"
          data-testid={`rm-shelf-separate-${l.id}`}
        >
          Price is for the plan. Anything it recommends is booked separately, at its own price.
        </p>

        {/* Get this trip — teal full-width. Disabled with a reason ONLY when price is null
            (2026-08-25 submit/approve gate now prevents priceless new listings). */}
        <div className="mt-auto pt-3">
          <Button
            size="sm"
            disabled={price === null}
            title={price === null ? "Pricing is finalized at approval" : undefined}
            className="w-full bg-[var(--earn-teal)] hover:bg-[var(--earn-teal)] text-white border border-[var(--earn-teal)] disabled:opacity-60"
            onClick={() => navigateTo(`/ready-made/${l.id}`)}
          >
            {price === null ? "Pricing pending" : "Get this trip"}
          </Button>
        </div>
      </div>
    </div>
  );
}

type ServiceCategory = {
  id: string;
  name: string;
  slug: string;
  description: string;
  categoryType: string;
  priceRange: { min: number; max: number } | null;
  categoryKey?: string | null;   // brief's join key; already returned by /api/service-categories (full select)
};

type Service = {
  id: string;
  userId: string;
  serviceName: string;
  shortDescription: string;
  description: string;
  categoryId: string;
  price: string;
  location: string;
  averageRating: string;
  reviewCount: number;
  themeSlug?: string | null;
  themeLabel?: string | null;
  status: string;
  deliveryMethod: string;
  deliveryTimeframe: string;
  revisionsIncluded?: number;
  includesExpertNotes?: boolean;
  providerFirstName?: string | null;
  providerLastName?: string | null;
  providerImageUrl?: string | null;
  providerRating?: string | null;
  providerBusinessName?: string | null;
  /** MP-2 storefront return path — null when the owner has no claimed handle (no /s/ page). */
  providerHandle?: string | null;
  /** Seller role (source-link resolution, 2026-08-25-card-source-link): expert-family → /experts/:id,
   *  service_provider → their /providers card, when there is no claimed handle. */
  providerRole?: string | null;
  /**
   * The ONE resolved buy action (ruling 9; ledger `2026-09-25-provider-action-buttons`), shipped by
   * `/api/discover`. The card's primary button is worded FROM it and never re-derives anything.
   */
  buyAction?: BuyAction;
};

type DiscoverResult = {
  services: Service[];
  total: number;
  // `packagesTotal` retired with the expert-template lane — ledger
  // 2026-09-03-expert-templates-consumer-sunset; unifiedSearch no longer returns it.
  suggestion?: string | null;
};

interface CartData {
  items: any[];
  itemCount: number;
  subtotal: string;
  total: string;
}

const categoryIcons: Record<string, React.ElementType> = {
  "photography-videography": Camera,
  "transportation-logistics": Car,
  "food-culinary": UtensilsCrossed,
  "childcare-family": Baby,
  "tours-experiences": Compass,
  "personal-assistance": Briefcase,
  "taskrabbit-services": Wrench,
  "health-wellness": Heart,
  "beauty-styling": Sparkles,
  "pets-animals": Dog,
  "events-celebrations": PartyPopper,
  "technology-connectivity": Laptop,
  "language-translation": Languages,
  "specialty-services": Award,
  "custom-other": HelpCircle,
  "visa-assistance": Globe,
};

const tripCategories = [
  { id: "all", label: "All", icon: Globe },
  { id: "adventure", label: "Adventure", icon: TrendingUp },
  { id: "cultural", label: "Cultural", icon: BookOpen },
  { id: "relaxation", label: "Relaxation", icon: Heart },
  { id: "romantic", label: "Romantic", icon: Heart },
  { id: "family", label: "Family", icon: Users },
];


// Exported for the CAP-2 Phase 3 render proof (cap2-phase3.test.tsx P7).
export function ServiceCard({
  service,
  category,
  onAddToCart,
  isAddingToCart,
  isAdded,
  targetTripId,
}: {
  service: Service;
  category?: ServiceCategory;
  onAddToCart?: (serviceId: string) => void;
  isAddingToCart?: boolean;
  isAdded?: boolean;
  /** A direct add target (URL `?tripId=`), forwarded into the
      detail link. A tab plan is not stamped here — that would skip the picker. */
  targetTripId?: string;
}) {
  const [, navigateTo] = useLocation();
  const askExpert = useAskExpert();
  // SH-1 item 11 (Q11.2 — expert CTAs only): "Ask an expert" draws only while the listing's city has
  // an expert to ask (the raw location — never the "Remote" display fallback below). Message on a
  // message-only listing is gated the same way only when the listing is an EXPERT's; a provider's
  // listing keeps its Message (the role comes from the /api/discover row, server-derived).
  const expertAvailable = useExpertAvailability({ city: service.location });
  const messageAvailable = !isExpertRole(service.providerRole) || expertAvailable;
  // ONE resolver, ONE href builder (client/src/lib/trip-target.ts) — the detail page reads the
  // same `?tripId=` back off the URL. With no target trip this is the pre-existing plain link.
  const detailHref = serviceDetailHref(service.id, targetTripId);
  // Provider action buttons (ledger `2026-09-25-provider-action-buttons`): the primary button
  // used to read "Book now" for EVERY listing. It is now worded from the server-resolved action
  // through the SAME mapper the storefront card uses (§18 rule 1), and lands on the detail page
  // with the matching intent — `#dates` for a stay (the date-range picker), `#book` / `#quote`
  // otherwise. `null` = the resolver offers no booking verb: Message only, no buy, no add.
  const actionLabel = offeringActionLabel(service.buyAction);
  // Row P-1c: in waitlist mode the book becomes "Save to plan" and runs the add path; the separate add button is
  // then not drawn, so the card has one action.
  // Lane 2 (A-3 / A-28): the shared rule. In waitlist mode with no add path there is no booking action at all (hidden,
  // never relabelled).
  const messageOnly = offeringActionIsMessageOnly(service.buyAction);
  // CAP-2 Phase 3: the card's save / book / hire are PlanActions. The server buy action picks the Book variant
  // (book → "Book", request → "Request to book", quote → "Request a quote") or the Hire output.
  const planAction = planActionFromBuyAction(service.buyAction ?? null);
  const serviceActionClass = "bg-[var(--earn-teal)] hover:bg-[var(--earn-teal)] text-white border border-[var(--earn-teal)]";
  // PLAN-2 lane 1 (A-3): a waitlist guest's "Save to plan" is a real guest-plan write through CAP-2,
  // never a localStorage cart add. The ref names the listing row; the resolver reads its name and point.
  const { toast } = useToast();
  const { user } = useAuth();
  const { mode: signupMode } = useSignupMode();
  const guestWaitlist = signupMode === "waitlist" && !user;
  const [guestSaving, setGuestSaving] = useState(false);
  const saveForGuest = async () => {
    const city = (service.location ?? "").trim();
    if (!city || city === "Unknown" || guestSaving) {
      // No city to start the plan in — say nothing was saved rather than claim one.
      toast({ variant: "destructive", title: GUEST_PLAN_COPY.saveFailed });
      return;
    }
    setGuestSaving(true);
    try {
      // Cut-list #1 slice C: the one add runner — "Added to Day {n}." with Undo / Change day, or Retry.
      const ref = { kind: "listing" as const, source_id: String(service.id), city };
      await runGuestAdd({ key: addRefKey(ref), ref, city: city, chosenDate: null });
    } finally {
      setGuestSaving(false);
    }
  };
  const actionsProps = {
    site: "discoverService" as const,
    city: service.location ?? null,
    save: onAddToCart && !messageOnly
      ? {
          placeable: true,
          savedKey: guestWaitlist ? null : savedRefKey({ kind: "listing", source_id: String(service.id) }),
          saved: guestWaitlist ? false : isAdded,
          onClick: () => (guestWaitlist ? void saveForGuest() : onAddToCart(service.id)),
          disabled: guestSaving || isAddingToCart || isAdded,
          testId: `button-add-to-cart-${service.id}`,
          className: cn(buttonVariants({ size: "sm", variant: "outline" }), "border-[var(--earn-navy)] text-[var(--earn-navy)] hover:bg-[var(--earn-chip)]", isAdded && "opacity-90"),
        }
      : null,
    book: !messageOnly && planAction?.output === "book"
      ? { variant: planAction.variant, onClick: () => navigateTo(actionHref), testId: `button-service-action-${service.id}`, className: cn(buttonVariants({ size: "sm" }), serviceActionClass) }
      : null,
    hire: !messageOnly && planAction?.output === "hire"
      ? { onClick: () => navigateTo(actionHref), testId: `button-service-action-${service.id}`, className: cn(buttonVariants({ size: "sm" }), serviceActionClass) }
      : null,
  };
  const actionsVisible = usePlanActionsVisible(actionsProps);
  const actionHref = actionLabel ? buildStorefrontActionHref(detailHref, actionLabel, null) : detailHref;
  const rating = parseFloat(service.averageRating || "0") || 0;
  // No zero where the source has no value (footer-pages ruling, Sep 28, 2026): a missing or
  // non-positive price is NOT rendered as "$0" — the price cell is omitted instead.
  const priceValue = service.price != null && service.price !== "" ? parseFloat(service.price) : NaN;
  const price = Number.isFinite(priceValue) && priceValue > 0 ? priceValue : null;
  const reviewCount = service.reviewCount || 0;
  const location = service.location || "Remote";
  // E1 (cosmetic-public-surfaces dispatch): a seed row with no category fell through to the raw
  // `deliveryMethodEnum` token ("in_person", "pdf") as the visible "service type" text. Humanize
  // it through the one shared mapper rather than printing the wire value; an unrecognized method
  // still falls back to "Service" — never a guessed category (§13). No data backfill.
  const serviceType = category?.name || deliveryMethodLabel(service.deliveryMethod) || "Service";

  // Real provider display name / initials from API data — never fabricated (§13).
  const providerName =
    [service.providerFirstName, service.providerLastName].filter(Boolean).join(" ") ||
    service.providerBusinessName ||
    "Provider";
  const providerInitials = (
    [service.providerFirstName?.[0], service.providerLastName?.[0]].filter(Boolean).join("") ||
    service.providerBusinessName?.[0] ||
    "P"
  ).toUpperCase();

  // Card-family source row (2026-08-25-card-source-link): claimed handle → /s/:handle;
  // expert without handle → /experts/:id; provider without handle → their /providers card.
  // Role comes from the /api/discover row (server-derived from users.role). Never a dead link:
  // when neither a handle nor a resolvable role is present, the name renders as plain text.
  // LD 40 lane 2: still id-addressed — the handle-first half is the shared decision, but the
  // fallback here forks on ROLE (an expert gets a profile, a provider gets the directory), which
  // `earnerProfilePath` deliberately does not know about. `service.userId` is the field lane 2
  // removes from this payload; when it goes, the expert branch becomes handle-or-nothing.
  const sourceHref = service.providerHandle
    ? earnerProfilePath({ handle: service.providerHandle })
    : isExpertRole(service.providerRole)
      ? `/experts/${service.userId}`
      : isProviderRole(service.providerRole)
        ? `/providers`
        : null;

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="group h-full">
      <div
        className="h-full flex flex-col bg-[var(--earn-card)] border border-[color:var(--earn-border)] rounded-2xl overflow-hidden shadow-card hover:shadow-card-hover transition-shadow"
        data-testid={`card-service-${service.id}`}
      >
        {/* No photo band (ledger `2026-11-30-listing-no-photo`): `/api/discover` sends no image field for a service, so
            there is no photo to draw and the 140px placeholder band was an empty frame. The type chip and the rating /
            "New" badge sit in a SLIM ROW above the title instead, and the title carries the link to the detail page. */}
        <div className="flex items-center justify-between gap-2 px-3.5 pt-3">
          <span
            className="px-2 py-0.5 rounded-md text-[9.5px] uppercase tracking-wide bg-[color-mix(in_srgb,var(--earn-ink)_70%,transparent)] text-white"
            style={{ fontFamily: EARN_MONO }}
            data-testid={`chip-service-type-${service.id}`}
          >
            {serviceType}
          </span>
          <span
            className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--earn-card)] text-[color:var(--earn-ink)] border border-[color:var(--earn-border)]"
            style={{ fontFamily: EARN_MONO }}
            data-testid={`badge-service-rating-${service.id}`}
          >
            {reviewCount > 0 ? `★ ${rating.toFixed(1)}` : "New"}
          </span>
        </div>

        {/* Body */}
        <div className="p-3.5 flex-1 flex flex-col">
                    {/* Fraunces draws the lowercase macron vowels detached (a glyph defect: the latin-ext face does contain
              U+016B, verified with fontTools, and loading it changes nothing). "Fraunces Macron" in index.css claims only
              ā ē ī ō ū so those letters come from a face that draws them attached; see lib/title-font.ts. */}
          <h4
            className="text-[15px] font-semibold leading-snug line-clamp-1"
            style={HEADING_STYLE}
            data-testid={`text-service-name-${service.id}`}
          >
            <Link href={detailHref} data-testid={`link-service-${service.id}`} className="hover:underline">
              {service.serviceName}
            </Link>
          </h4>
          {service.themeLabel ? (
            <p className="text-[12px] text-[color:var(--earn-muted)] mt-0.5" data-testid={`text-service-theme-${service.id}`}>
              {service.themeLabel}
            </p>
          ) : null}
          <div className="flex items-center gap-1.5 text-[12px] text-[color:var(--earn-muted)] mt-1 flex-wrap">
            {service.deliveryTimeframe && (
              <>
                <Clock className="w-3 h-3 shrink-0" />
                <span>{service.deliveryTimeframe}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <MapPin className="w-3 h-3 shrink-0" />
            <span data-testid={`text-location-${service.id}`}>{location}</span>
          </div>

          {/* Facts row — 3 cols, mono (card family). */}
          <div
            className="grid grid-cols-3 gap-2 border-t border-[color:var(--earn-border)] mt-3 pt-2.5"
            style={{ fontFamily: EARN_MONO }}
          >
            {price !== null && (
              <div>
                <div className="text-[13px] font-semibold text-[color:var(--earn-ink)]">${price.toFixed(0)}</div>
                <div className="text-[10px] text-[color:var(--earn-muted)]">per service</div>
              </div>
            )}
            <div>
              <div className="text-[13px] font-semibold text-[color:var(--earn-ink)]">
                {reviewCount > 0 ? rating.toFixed(1) : "New"}
              </div>
              <div className="text-[10px] text-[color:var(--earn-muted)]">guest rating</div>
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[color:var(--earn-ink)] truncate">{serviceType}</div>
              <div className="text-[10px] text-[color:var(--earn-muted)]">service type</div>
            </div>
          </div>

          {/* Source row — every card points back to its source (2026-08-25-card-source-link). */}
          <div className="flex items-center gap-2 mt-2.5 text-[12px] min-w-0">
            <span
              className="w-6 h-6 rounded-full bg-[var(--earn-chip)] text-[color:var(--earn-muted)] grid place-items-center text-[10px] font-semibold shrink-0"
              style={{ fontFamily: EARN_MONO }}
            >
              {providerInitials}
            </span>
            {service.providerHandle ? (
              <Link
                href={sourceHref!}
                className="text-[color:var(--earn-teal-ink)] hover:underline truncate"
                data-testid={`link-provider-storefront-${service.id}`}
              >
                More from <span data-testid={`text-provider-name-${service.id}`}>@{service.providerHandle}</span>
              </Link>
            ) : sourceHref ? (
              <Link
                href={sourceHref}
                className="text-[color:var(--earn-teal-ink)] hover:underline truncate"
                data-testid={`link-provider-storefront-${service.id}`}
              >
                More from <span data-testid={`text-provider-name-${service.id}`}>{providerName}</span>
              </Link>
            ) : (
              <span className="text-[color:var(--earn-muted)] truncate" data-testid={`text-provider-name-${service.id}`}>
                {providerName}
              </span>
            )}
          </div>

          {/* Action row — platform state. provider_services are always Traveloure-bookable; the
              affiliate ("Book on {Partner}") and not-bookable states of the card family live on the
              partner-activities / viewpoint cards, not on a provider service. */}
          <div className="border-t border-dashed border-[color:var(--earn-border-dash)] mt-3 pt-2.5">
            <div
              className="text-[9.5px] uppercase tracking-wider text-[color:var(--earn-teal-ink)] mb-1.5"
              style={{ fontFamily: EARN_MONO }}
            >
              {messageOnly ? "Not open for booking" : actionsVisible.book || actionsVisible.hire ? "Book on Traveloure" : null}
            </div>
            {/* F1 (Leon, Nov 19): the row is the action engine's answer for this listing - Book or Hire, Add,
                "Ask an expert" (the chooser), Details - in its order. Message is the listing owner's own
                thread and stays the card's. */}
            <div className="grid grid-cols-2 gap-2">
              {messageOnly && messageAvailable ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-[var(--earn-border)] text-[color:var(--earn-ink)]"
                  onClick={() =>
                    askExpert({
                      serviceId: service.id,
                      subject: service.serviceName,
                      returnTo: detailHref,
                      fallbackName: providerName,
                    })
                  }
                  data-testid={`button-service-message-${service.id}`}
                >
                  Message
                </Button>
              ) : null}
              <CardActions
                item={cardContentItem({
                  type: "listing",
                  id: service.id,
                  title: service.serviceName,
                  city: service.location,
                  placeable: !!actionsProps.save,
                  bookable: !!(actionsProps.book || actionsProps.hire),
                  hasExpert: expertAvailable,
                  detailHref,
                })}
                book={<PlanActions {...actionsProps} save={null} order={["book", "hire"]} />}
                add={<PlanActions {...actionsProps} book={null} hire={null} order={["save"]} />}
                ask={{
                  testId: `button-service-ask-${service.id}`,
                  subject: service.serviceName,
                  returnTo: detailHref,
                  className: cn(buttonVariants({ size: "sm", variant: "outline" }), "border-[var(--earn-border)] text-[color:var(--earn-ink)]"),
                }}
                details={{
                  testId: `button-service-details-${service.id}`,
                  className: cn(buttonVariants({ size: "sm", variant: "outline" }), "border-[var(--earn-border)] text-[color:var(--earn-ink)]"),
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Marketplace un-group (decision-maker ratified Aug 23, ledger
 * 2026-08-23-marketplace-ungroup): each Marketplace surface is its OWN page —
 * /destinations, /ready-made, /events, /services — reached straight from the nav
 * dropdown, with NO tab bar (the grouped header is gone). `surface` is REQUIRED
 * and pins this component to one surface: the masthead titles itself for that
 * surface and only the matching TabsContent renders. The legacy tabbed shell and
 * ?tab= switching were removed (2026-08-25-discover-shell-removed); /discover is a
 * redirect-only route that maps old ?tab= links onto the surface routes.
 */
export type MarketplaceSurface = "travelpulse" | "packages" | "events" | "services";

// Each surface masthead is the earn-grammar band (2026-08-25-marketplace-earn-grammar):
// a lucide glyph in a teal-wash tile + a Fraunces title + a muted one-line sub, with the
// four-link Marketplace rail. `icon` is the masthead glyph per 2026-08-25-nav-icons
// (Destinations Palmtree · Ready-Made Gem · Events Ticket · Services ConciergeBell — never a
// generic Compass/Store/MapPin/Calendar). NOTE: Lane 2 unifies these into the single
// NAV_LEAF_ICONS source object (layout.tsx); until then this local map carries the same map.
const SURFACE_META: Record<MarketplaceSurface, { icon: LucideIcon; title: string; subtitle: string; url: string; seoTitle: string }> = {
  travelpulse: {
    icon: Palmtree,
    title: "Destinations",
    subtitle: "Explore destinations and cities.",
    url: "/destinations",
    seoTitle: "Destinations — Cities & Travel Intel",
  },
  packages: {
    icon: Gem,
    title: "Ready-Made Trips",
    subtitle: "Itineraries built by local experts.",
    url: "/ready-made",
    seoTitle: "Ready-Made Trips — Expert-Built, Ready to Buy",
  },
  events: {
    icon: Ticket,
    title: "Events",
    subtitle: "Upcoming events & activities around the world.",
    url: "/events",
    seoTitle: "Events — Festivals & Travel Calendar",
  },
  services: {
    icon: ConciergeBell,
    title: "Services",
    subtitle: "Book local expertise for the part of your trip that deserves to feel effortless.",
    url: "/services",
    seoTitle: "Services — Tours, Photography, Transport & More",
  },
};

// The four Marketplace surfaces in rail order (Destinations · Ready-Made · Events · Services).
// A plain link list, current one filled navy — not a tab with state (2026-08-25-surface-rail;
// 2026-08-23-marketplace-ungroup still holds).
const MARKETPLACE_RAIL: { key: MarketplaceSurface; label: string }[] = [
  { key: "travelpulse", label: "Destinations" },
  { key: "packages", label: "Ready-Made" },
  { key: "events", label: "Events" },
  { key: "services", label: "Services" },
];

function TwoFieldSearch({
  query,
  onQueryChange,
  location,
  onLocationChange,
  trailing,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  location: string;
  onLocationChange: (value: string) => void;
  trailing?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 }}
      className={cn(
        "mt-4 grid grid-cols-1 gap-2",
        // Inner control caps (not a page width — the page uses the shared content width).
        trailing ? "sm:grid-cols-[1.4fr_1fr_auto] max-w-[56rem]" : "sm:grid-cols-[1.4fr_1fr] max-w-reading",
      )}
    >
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="What do you need help with?"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="pl-9 h-10 text-foreground"
          data-testid="input-search"
        />
      </div>
      <div className="relative">
        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Where are you going?"
          value={location}
          onChange={(e) => onLocationChange(e.target.value)}
          className="pl-9 h-10 text-foreground"
          data-testid="input-location"
        />
      </div>
      {trailing}
    </motion.div>
  );
}

function ServiceFiltersPopover({
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  minRating,
  onMinRatingChange,
  sortBy,
  onSortByChange,
  hasActiveFilters,
  onClear,
}: {
  minPrice: number;
  onMinPriceChange: (value: number) => void;
  maxPrice: number;
  onMaxPriceChange: (value: number) => void;
  minRating: number;
  onMinRatingChange: (value: number) => void;
  sortBy: string;
  onSortByChange: (value: string) => void;
  hasActiveFilters: boolean;
  onClear: () => void;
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
        className="w-[min(20rem,calc(100vw-2rem))] space-y-4"
        data-testid="popover-filters"
      >
        <div>
          <p className="font-medium text-sm">Refine services</p>
          <p className="text-xs text-muted-foreground mt-1">
            Narrow the list without changing your search.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            placeholder="Min $"
            value={minPrice || ""}
            onChange={(e) => onMinPriceChange(Number(e.target.value) || 0)}
            data-testid="input-min-price"
          />
          <Input
            type="number"
            placeholder="Max $"
            value={maxPrice || ""}
            onChange={(e) => onMaxPriceChange(Number(e.target.value) || 0)}
            data-testid="input-max-price"
          />
        </div>
        <Select value={String(minRating)} onValueChange={(v) => onMinRatingChange(parseFloat(v))}>
          <SelectTrigger data-testid="select-rating">
            <SelectValue placeholder="Any rating" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">Any rating</SelectItem>
            <SelectItem value="3">3.0+ ★</SelectItem>
            <SelectItem value="4">4.0+ ★</SelectItem>
            <SelectItem value="4.5">4.5+ ★</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={onSortByChange}>
          <SelectTrigger data-testid="select-sort">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            {SERVICE_SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex justify-end border-t pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={!hasActiveFilters}
            data-testid="button-clear-filters"
          >
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * PLAN CONTEXT ON THE BROWSE (lane L11, ledger `2026-09-07-discover-in-shell`; CLAUDE.md Locked
 * Decision 45 (7), Locked Decision 42 D6, Locked Decision 31, Locked Decision 39).
 *
 * A `?tripId=` on the URL says this browse is FOR THAT PLAN — every Add to plan writes to it
 * (`POST /api/trips/:tripId/itinerary-items`, the Locked Decision 39 rail) rather than to the
 * trip-less guest cart. Until this lane nothing on the page SAID so, so a traveler who arrived
 * from a slip could not tell which plan they were filling. This strip names it, and offers the
 * disciplines the plan's own occasions ask for.
 *
 * WHERE EVERY PART COMES FROM — nothing here is a second copy (§18 rule 1):
 *  · the PLAN — `useTrip`, the same reader every plan surface uses; no second fetch shape.
 *  · the ROLE KEYS and their HREFS — `planRoleChips`, which delegates to `slipEventRoleChips`,
 *    the ONE derivation of D6's event-level role question and of the browse link it opens.
 *  · the LABEL for a key — `roleLabel`, the ONE place a `category_key` becomes words, shared with
 *    the slip's chips and the expert picker's.
 *  · the EVENTS — `GET /api/user-experiences`, which already carries `rolesNeeded` per occasion
 *    (ledger `2026-09-04-which-event-hint`), filtered to THIS plan. The client resolves no roles
 *    of its own from a destination, a title or an occasion slug.
 *
 * §13 — THE ABSENCES ARE ANSWERS, AND NONE OF THEM IS FILLED IN:
 *  · no `tripId` ⇒ this renders NOTHING. An ordinary browse is not "a plan you have not chosen".
 *  · a plan still loading, or one the viewer may not read (`useTrip` answers null on a 404) ⇒
 *    NOTHING. A chip naming a plan we could not read would be a claim about someone else's plan.
 *  · `rolesNeeded` NULL / absent / `[]` / all-blank ⇒ the role row DRAWS NOTHING AT ALL — never
 *    "this occasion needs nobody", which Locked Decision 31 forbids by name, and never a heading
 *    with no chips under it.
 *  · a chip names a DISCIPLINE and makes NO SUPPLY CLAIM: whether anyone is listed in that
 *    category in this market is the browse's own answer on the other side of the link.
 *
 * It GRANTS NOTHING. The `tripId` is a handoff the add path already carries, and every gate on the
 * write rail is unchanged — a plan the caller may not write to is refused there exactly as today.
 */
function PlanBrowseContext({ tripId }: { tripId: string }) {
  const { data: trip } = useTrip(tripId);
  const { data: allUserExperiences } = useQuery<
    { tripId?: string | null; rolesNeeded?: string[] | null }[]
  >({
    queryKey: ["/api/user-experiences"],
    enabled: !!tripId,
    staleTime: 30_000,
  });
  const chips = useMemo(
    () => planRoleChips((allUserExperiences ?? []).filter((e) => e?.tripId === tripId), tripId),
    [allUserExperiences, tripId],
  );
  // Fetched only when there is something to label — the slip's own chips share this cache entry.
  const { data: categories } = useQuery<HireRoleCategory[]>({
    queryKey: ["/api/service-categories"],
    enabled: chips.length > 0,
    staleTime: 10 * 60_000,
  });

  // §13: the plan has not resolved (loading, or not readable — `useTrip` answers null on a 404).
  // Say nothing rather than name a plan we could not read, and never stand the URL's own
  // `?location=` in for the row as if it were the plan's answer.
  if (!trip) return null;
  const planName = (trip.title || "").trim() || trip.destination;

  return (
    <div
      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[color:var(--earn-border)] bg-[var(--earn-chip)] px-3 py-2"
      data-testid="discover-plan-context"
    >
      <span
        className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-muted)]"
        style={{ fontFamily: EARN_MONO }}
      >
        Adding to
      </span>
      <Link
        href={`/plans/${tripId}`}
        className="text-[13px] font-semibold text-[color:var(--earn-navy)] hover:underline"
        data-testid="discover-plan-chip"
      >
        {planName}
      </Link>
      {/* §13: NULL / absent / empty `roles_needed` ⇒ nothing at all from here down. */}
      {chips.length > 0 && (
        <span className="flex flex-wrap items-center gap-1.5" data-testid="discover-plan-roles">
          <span
            className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-muted)]"
            style={{ fontFamily: EARN_MONO }}
          >
            For your plan
          </span>
          {chips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.href}
              className="inline-flex items-center rounded-md border border-[color:var(--earn-border)] bg-[var(--earn-card)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--earn-ink)] hover:bg-[var(--earn-chip)]"
              data-testid={`discover-plan-role-${chip.key}`}
            >
              {roleLabel(chip.key, categories)}
            </Link>
          ))}
        </span>
      )}
    </div>
  );
}

export default function DiscoverPage({ surface }: { surface: MarketplaceSurface }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user, isLoading: authLoading } = useAuth();
  // Parse URL params for expert handoff context (useSearch makes this reactive to navigation)
  const searchString = useSearch();
  const urlParams = new URLSearchParams(searchString);
  const showExperts = urlParams.get("showExperts") === "true";
  const expertHandoffDestination = urlParams.get("destination") || "";
  const expertHandoffExperienceType = urlParams.get("experienceType") || "";
  const expertHandoffTripId = urlParams.get("tripId") || "";
  // SH-1 item 11: the "Experts for {city}" section (its Connect, Browse All and View All CTAs, and
  // the AI-matched cards inside it) draws only when that city has an expert to ask.
  // Get tickets (Leon, Dec 3 2026): the event card carries its own facts in the query.
  const eventTitle = (urlParams.get("event") || "").trim();
  const eventCity = (urlParams.get("eventCity") || "").trim();
  const eventDate = urlParams.get("eventDate") || "";
  const eventEndDate = urlParams.get("eventEndDate") || "";
  const eventVenue = urlParams.get("eventVenue") || "";
  const eventDay = (value: string) => {
    const d = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };
  const eventYear = (value: string) => {
    const d = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { year: "numeric", timeZone: "UTC" });
  };
  const ticketDates =
    eventDate && eventEndDate && eventEndDate !== eventDate
      ? eventYear(eventDate) === eventYear(eventEndDate)
        ? `${eventDay(eventDate)} – ${eventDay(eventEndDate)}, ${eventYear(eventEndDate)}`
        : `${eventDay(eventDate)}, ${eventYear(eventDate)} – ${eventDay(eventEndDate)}, ${eventYear(eventEndDate)}`
      : eventDate
        ? `${eventDay(eventDate)}, ${eventYear(eventDate)}`
        : "";
  const ticketsFor = eventTitle
    ? { title: eventTitle, city: eventCity, dates: ticketDates, venue: eventVenue }
    : null;
  const handoffExpertsAvailable = useExpertAvailability({ city: expertHandoffDestination });
  // SH-1 item 11 (Q11.3): the page-foot "Talk to an Expert" names no city.
  const anyExpertAvailable = useExpertAvailability("any");
  const [tripCtx] = useTripContext();
  const tripDestination = (tripCtx?.destination || tripCtx?.city || "").toString();
  
  // Ref for experts section to scroll to
  const expertsSectionRef = useRef<HTMLDivElement>(null);

  // Search and filter state
  const initialQuery = urlParams.get("q") || "";
  // THE LOCATION FILTER READS THE PLAN, NEVER THE PEN, ON A TRIP-SCOPED BROWSE
  // (lane L18, ledger `2026-09-07-client-pen-scope`; LD 42 **D13**).
  //
  // A `?tripId=` says this browse is FOR THAT PLAN, and the door that opened it passes the plan's
  // own destination as `?location=` (`slipBrowseServicesHref`). The client pen may describe a
  // DIFFERENT plan — before this lane it could even describe a guest session in the same tab — so
  // falling back to it here would filter a trip-scoped browse to somebody else's city while the
  // screen says "for this trip".
  //
  // §13: with a `tripId` and no `location`, the filter is left EMPTY rather than guessed. An
  // unfiltered browse is honest; a wrong city that looks authoritative is not. The pen fallback
  // survives untouched for an ordinary, plan-less visit to `/services`, which is what it is for.
  const initialLocation =
    urlParams.get("location") ||
    eventCity ||
    expertHandoffDestination ||
    (expertHandoffTripId ? "" : tripDestination);
  const readNumberParam = (name: string) => {
    const value = Number(urlParams.get(name));
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const initialPage = Math.max(0, (Number.parseInt(urlParams.get("page") || "1", 10) || 1) - 1);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [locationFilter, setLocationFilter] = useState(initialLocation);
  const [selectedCategory, setSelectedCategory] = useState(urlParams.get("categoryId") || "all");
  const [sortBy, setSortBy] = useState(urlParams.get("sortBy") || "rating");
  const [minPrice, setMinPrice] = useState(readNumberParam("minPrice"));
  const [maxPrice, setMaxPrice] = useState(readNumberParam("maxPrice"));
  const [minRating, setMinRating] = useState(readNumberParam("minRating"));
  const [page, setPage] = useState(initialPage);
  const initialThemes = parseDiscoverThemeParam(urlParams.get(SERVICES_BROWSE_THEME_PARAM) ?? undefined);
  const [selectedThemes, setSelectedThemes] = useState<string[]>(initialThemes.ok ? initialThemes.slugs : []);
  const [themeParamError, setThemeParamError] = useState(!initialThemes.ok);
  // CN-1c-UI: the listing-type filter. "" = no filter (no param sent); the server refuses an unknown value.
  const [serviceType, setServiceType] = useState(() => serviceTypeFromUrl(urlParams) || (eventTitle ? "concierge" : ""));
  const hasMountedSearch = useRef(false);
  const hasMountedThemes = useRef(false);
  const limit = 12;

  // Trip packages state
  const [favorites, setFavorites] = useState<number[]>([]);

  // Cart state
  const [addedServices, setAddedServices] = useState<Set<string>>(new Set());
  const [addingToCartId, setAddingToCartId] = useState<string | null>(null);
  const [creatingComparison, setCreatingComparison] = useState(false);
  
  // Surface pages are PINNED by their route. The legacy tabbed Discover shell —
  // ?tab= switching, the TabsList, and the `articles` tab — was removed
  // (2026-08-25-discover-shell-removed). `surface` is required, so the active
  // surface IS `surface`. urlCity still seeds CityGrid on /destinations.
  const urlCity = urlParams.get("city") || "";
  const activeTab = surface;

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      if (hasMountedSearch.current) setPage(0);
      else hasMountedSearch.current = true;
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Keep the full discovery state addressable so refreshes, shares, and a
  // browser-back return from a detail page restore the same result set.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const setOrDelete = (name: string, value: string, omit = false) => {
      if (!value || omit) params.delete(name);
      else params.set(name, value);
    };
    setOrDelete("q", debouncedQuery);
    setOrDelete("location", locationFilter);
    setOrDelete("categoryId", selectedCategory, selectedCategory === "all");
    setOrDelete("minPrice", String(minPrice), minPrice <= 0);
    setOrDelete("maxPrice", String(maxPrice), maxPrice <= 0);
    setOrDelete("minRating", String(minRating), minRating <= 0);
    setOrDelete("sortBy", sortBy, sortBy === "rating");
    setOrDelete("page", String(page + 1), page === 0);
    setOrDelete(SERVICES_BROWSE_THEME_PARAM, selectedThemes.join(","));
    setOrDelete(SERVICE_TYPE_FILTER_PARAM, serviceType);
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [debouncedQuery, locationFilter, selectedCategory, minPrice, maxPrice, minRating, sortBy, page, selectedThemes, serviceType]);

  useEffect(() => {
    if (!hasMountedThemes.current) {
      hasMountedThemes.current = true;
      return;
    }
    setPage(0);
  }, [selectedThemes]);

  // Preserve the project's existing tourism-analytics pipeline. Replit-hosted
  // custom events are additive and use trackEvent at confirmed outcome points.
  useEffect(() => {
    if (locationFilter && locationFilter.length >= 2) {
      trackSearchEvent({
        destination: locationFilter,
        searchContext: "discover",
      });
    }
  }, [locationFilter]);

  // Data queries
  const { data: categories } = useQuery<ServiceCategory[]>({
    queryKey: ["/api/service-categories"],
  });

  // Category deep-link (issue #51; ledger `2026-09-06-role-chips-filter`):
  // ?categoryKey=<service_categories.category_key> preselects the matching category. Resolved to
  // the row id via the already-loaded categories array — the one source; no per-surface
  // categoryKey→id map, which would be a second taxonomy beside the registry's.
  //
  // THE PARAM NAME IS THE SHARED CONSTANT, NOT A LITERAL. Every surface that links in builds the
  // href from `services-browse.ts` and this page reads it with the same name, so the two ends of
  // one contract cannot drift (§18 rule 1). They already had: the slip's D6 role chips named the
  // param a constant on the LINK side while this reader spelled it out again.
  const upsellCategoryKey = urlParams.get(SERVICES_BROWSE_CATEGORY_PARAM);
  const deepLinkCategory = useMemo(
    () =>
      upsellCategoryKey && categories?.length
        ? (categories.find((c) => c.categoryKey === upsellCategoryKey) ?? null)
        : null,
    [upsellCategoryKey, categories],
  );
  // §13 — A KEY THE CATALOG DOES NOT CARRY IS SAID OUT LOUD, NEVER SWALLOWED. Silently rendering
  // the full browse for an unresolvable key is the failure nobody notices: the page looks
  // perfectly normal and the traveler believes they are looking at that discipline. `categories`
  // still loading is NOT this state — an unanswered fetch is not "no such category".
  const deepLinkUnmatched = !!upsellCategoryKey && !!categories?.length && !deepLinkCategory;
  useEffect(() => {
    if (deepLinkCategory) setSelectedCategory(deepLinkCategory.id);
  }, [deepLinkCategory]);

  // THE CHIPS THE RAIL DRAWS: the curated shortlist, PLUS the applied filter when the shortlist
  // does not carry it. §13 — without that addition a deep link to a discipline outside the six
  // (a florist, an officiant) filtered the results while the rail highlighted "All", so the page
  // stated the opposite of what it was showing. The extra chip is not a new taxonomy: it is the
  // row already selected, drawn so the traveler can see it and press it off.
  const quickCategories = useMemo(() => {
    if (!categories?.length) return [] as ServiceCategory[];
    const shortlist = QUICK_CATEGORY_SLUGS.map((slug) =>
      categories.find((c) => c.slug === slug),
    ).filter((c): c is ServiceCategory => !!c);
    const applied =
      selectedCategory !== "all" ? categories.find((c) => c.id === selectedCategory) : undefined;
    return applied && !shortlist.some((c) => c.id === applied.id)
      ? [...shortlist, applied]
      : shortlist;
  }, [categories, selectedCategory]);

  const { data: experienceThemeCatalog } = useQuery<{ themes: { id: string; slug: string; label: string }[] }>({
    queryKey: ["/api/experience-themes"],
    staleTime: 5 * 60_000,
  });

  const { data: result, isLoading: servicesLoading, isError: servicesError, error: servicesQueryError } = useQuery<DiscoverResult>({
    queryKey: [
      "/api/discover",
      debouncedQuery,
      selectedCategory,
      locationFilter,
      minPrice,
      maxPrice,
      minRating,
      sortBy,
      page,
      selectedThemes.join(","),
      serviceType,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (selectedCategory && selectedCategory !== "all") params.set("categoryId", selectedCategory);
      if (locationFilter) params.set("location", locationFilter);
      if (minPrice > 0) params.set("minPrice", String(minPrice));
      if (maxPrice > 0) params.set("maxPrice", String(maxPrice));
      if (minRating > 0) params.set("minRating", String(minRating));
      if (sortBy) params.set("sortBy", sortBy);
      if (selectedThemes.length > 0) params.set(SERVICES_BROWSE_THEME_PARAM, selectedThemes.join(","));
      if (serviceType) params.set(SERVICE_TYPE_FILTER_PARAM, serviceType);
      params.set("limit", String(limit));
      params.set("offset", String(page * limit));
      
      const res = await fetch(`/api/discover?${params.toString()}`);
      if (!res.ok) {
        throw new Error(await readFailureMessage(res, "Failed to fetch"));
      }
      return res.json();
    },
  });

  const { data: cart } = useQuery<CartData>({
    queryKey: ["/api/cart"],
    enabled: !!user,
  });

  // Expert Templates Query
  // Phase-4 shelf: approved cloneable store listings (server-gated teaser feed).
  // Theme-first redesign (ledger 2026-08-22-ready-made-themes): the shelf organizes around the
  // listing's declared theme (plan_type — required at submit, closed vocabulary); the author
  // type demotes to a card badge. This unfiltered feed stays mounted as the source of the chip
  // rail's REAL per-theme counts.
  const {
    data: readyMadeShelfData,
    isLoading: readyMadeShelfLoading,
    isError: readyMadeShelfError,
  } = useQuery<{ listings: ReadyMadeShelfListing[] }>({
    queryKey: ["/api/ready-made"],
    staleTime: 60_000,
  });
  const readyMadeShelf = readyMadeShelfData?.listings;
  // GATE-1: the shelf's loading / error / empty branches (`readyMadeShelfState`, the one rule).
  const readyMadeState = readyMadeShelfState({
    isLoading: readyMadeShelfLoading,
    isError: readyMadeShelfError,
    listings: readyMadeShelfData ? readyMadeShelf ?? [] : undefined,
  });

  // One theme selected → the server-validated filter. Vocabulary keys ride ?planType=; an
  // expert-minted theme (ledger 2026-08-22-expert-minted-themes) rides ?customLabel= — the
  // author's own label is the category, matched against stored data server-side. While the
  // filtered fetch loads, the client-side subset of the already-fetched feed renders instantly —
  // same rows by construction (same read-gate, same predicate), so there is no flash of wrong
  // content. Group-key shapes: "all" | <vocab key> | "custom:<normalized label>" | "custom"
  // (label-less custom rows) | "__untyped__".
  const [selectedTheme, setSelectedTheme] = useState<string>("all");
  const selectedCustomLabel = selectedTheme.startsWith("custom:")
    ? selectedTheme.slice("custom:".length)
    : null;
  const readyMadeThemeUrl = selectedCustomLabel
    ? `/api/ready-made?customLabel=${encodeURIComponent(selectedCustomLabel)}`
    : `/api/ready-made?planType=${encodeURIComponent(selectedTheme)}`;
  const { data: readyMadeThemeData } = useQuery<{ listings: ReadyMadeShelfListing[] }>({
    queryKey: [readyMadeThemeUrl],
    // The plain "custom" group (label-less rows) filters client-side only: ?planType=custom
    // would also return every LABELED custom listing — a different set than the shelf shows.
    enabled: selectedTheme !== "all" && selectedTheme !== "custom",
    staleTime: 60_000,
  });

  // Themes present in the live feed, in feed order (badge-first, then approval recency), with
  // real counts — chips render only for themes that actually have stock (§13: no empty aisles,
  // never the full 20-key vocabulary as decoration). Expert-minted themes are FIRST-CLASS:
  // each distinct custom label is its own group (key "custom:<normalized>", display label =
  // the author's casing at first occurrence) — an expert who types a new theme has created a
  // browsable category, not a card in a generic bucket. Label-less custom rows keep the plain
  // "custom" group; untyped grandfathers group under a chip-less trailing shelf.
  const readyMadeThemes = useMemo(() => {
    const order: string[] = [];
    const byTheme = new Map<string, ReadyMadeShelfListing[]>();
    const customLabels = new Map<string, string>();
    for (const l of readyMadeShelf ?? []) {
      let key: string;
      if (l.planType === "custom") {
        const label = (l.planTypeCustom ?? "").trim();
        if (label) {
          key = `custom:${label.toLowerCase()}`;
          if (!customLabels.has(key)) customLabels.set(key, label);
        } else {
          key = "custom";
        }
      } else {
        key = l.planType ?? "__untyped__";
      }
      if (!byTheme.has(key)) {
        byTheme.set(key, []);
        order.push(key);
      }
      byTheme.get(key)!.push(l);
    }
    return { order, byTheme, customLabels };
  }, [readyMadeShelf]);

  // One display-name resolution for group keys, vocab and expert-minted alike.
  const themeHeadingFor = (key: string): string =>
    readyMadeThemes.customLabels.get(key) ?? readyMadeThemeHeading(key);

  // TravelPulse city data is consumed directly by the <CityGrid> component in the
  // travelpulse tab — no mapping needed here.
  
  // Experts query for handoff - fetch experts filtered by destination/experience type
  const expertsApiUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (expertHandoffDestination) params.set("location", expertHandoffDestination);
    if (expertHandoffExperienceType) params.set("experienceType", expertHandoffExperienceType);
    const queryStr = params.toString();
    return queryStr ? `/api/experts?${queryStr}` : "/api/experts";
  }, [expertHandoffDestination, expertHandoffExperienceType]);
  
  const { data: matchedExperts = [], isLoading: expertsLoading } = useQuery<any[]>({
    queryKey: [expertsApiUrl],
    enabled: showExperts,
  });

  // Partner catalog activities — fetched when the user has narrowed to a location.
  // Results are shown below the native service grid so real prices (e.g. "$89") are
  // visible instead of tier symbols; uses catalogItemToUnifiedResult + UnifiedResultGrid.
  const { data: catalogActivityData, isLoading: catalogActivitiesLoading } = useQuery<{ items: CatalogItem[]; total: number }>({
    queryKey: ["/api/catalog/activities-gyg", locationFilter],
    enabled: !!locationFilter && activeTab === "services",
    queryFn: async () => {
      const params = new URLSearchParams({ destination: locationFilter, limit: "8" });
      const res = await fetch(`/api/catalog/activities-gyg?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Catalog fetch failed");
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const catalogActivities = (catalogActivityData?.items ?? []).map(catalogItemToUnifiedResult);
  
  // Auto-scroll to the experts section when the URL asks for it (showExperts=true)
  useEffect(() => {
    if (showExperts && expertsSectionRef.current) {
      setTimeout(() => {
        expertsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 500);
    }
  }, [showExperts]);

  const getCategoryById = (id: string) => categories?.find((c) => c.id === id);

  // AI Recommendations panel removed (funnel PR1) — the AI sell lives in the cart's
  // paid-optimization step now. Its server endpoint (POST /api/discover/recommendations)
  // was removed too (roadmap 3.4, consumer-less; restore from git history if revived).

  // Guest cart fallback — used ONLY when auth has resolved to no user (LD 39's sanctioned guest
  // fallback). The words say where the item is and what it takes to plan it (RC-2, §13): it is in
  // the CART, not on a plan, until the guest signs in and starts one.
  const saveToGuestCart = (serviceId: string) => {
    const GUEST_CART_KEY = "traveloure_guest_cart_pending";
    try {
      const existing: string[] = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || "[]");
      if (!existing.includes(serviceId)) {
        localStorage.setItem(GUEST_CART_KEY, JSON.stringify([...existing, serviceId]));
      }
    } catch { /* ignore */ }
    toast({ title: ADDED_TO_CART_TITLE, description: GUEST_CART_SAVED_NOTE });
  };

  // RC-2 (ledger 2026-09-24-rc2-add-to-plan): the signed-in trip-less `POST /api/cart` add that
  // lived here is DELETED (§18c) — a member with no plan in hand is now asked which plan (or to
  // start one), and a guest keeps the client-local guest cart above. Nothing on this grid writes a
  // trip-less server cart row any more.

  // Ledger `2026-10-20-add-plan-open-plans`. `?tripId=` wins. Otherwise any open plan list
  // asks — one plan too (R4b-2: the picker never auto-selects). The tab pen (`tripCtx`) is not a target.
  // The write is still POST /api/trips/:tripId/itinerary-items. Not a money endpoint.
  const { resolution } = useAddPlanResolution(searchString);
  const [chosenTripId, setChosenTripId] = useState<string | null>(null);
  const directTripId = resolution.status === "direct" ? resolution.tripId : "";
  const targetTripId = directTripId || chosenTripId || "";

  const addToTripMutation = useMutation({
    mutationFn: async ({ serviceId, tripId }: { serviceId: string; tripId: string }) => {
      setAddingToCartId(serviceId);
      const svc = result?.services?.find((s) => s.id === serviceId);
      // The ONE listing→item body (`listingPlanItemBody`), shared with "Start a new plan", so both
      // ways onto a plan land the same row. The id rides the variables so a later clear of the
      // picked plan cannot retarget this request.
      return apiRequest(
        "POST",
        `/api/trips/${tripId}/itinerary-items`,
        listingPlanItemBody(svc ?? { id: serviceId }),
      );
    },
    onSuccess: async (res, { serviceId, tripId }) => {
      setAddedServices((prev) => new Set(prev).add(serviceId));
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      // R4b-3: "Added ✓" reads the plan's items on the server.
      void refreshSavedRefs(queryClient);
      // Cut-list #1 slice C: the one add toast — "Added to Day {n}." with Undo and Change day.
      const row = res ? await (res as Response).json().catch(() => null) : null;
      if (row?.id) announceTripAdd(tripId, row);
      else toast({ title: ADDED_TO_PLAN_TITLE, description: "Find it on your plan." });
      setAddingToCartId(null);
    },
    onError: (error: any) => {
      console.error("[AddToTrip] addToTripMutation failed:", error);
      toast({ variant: "destructive", title: ADD_TO_PLAN_FAILED_TITLE, description: error?.message });
      setAddingToCartId(null);
    },
    onSettled: () => setChosenTripId(null),
  });

  // LOCATION MISMATCH (ledger 2026-09-04-location-mismatch). `handleAddToCart` is the ONE place an
  // add is confirmed on this grid — every card's button lands here — so the gate wraps it once.
  // The SAME reader runs on the listing page (client/src/pages/service-detail.tsx); a second copy
  // of the decision at the second surface is the derivation-drift class §18 rule 1 names.
  const mismatchGate = useLocationMismatchGate(targetTripId);

  const handleAddToCart = (serviceId: string) => {
    const svc = result?.services?.find((s) => s.id === serviceId);
    // Meta is the category name this grid ALREADY shows on the card (`serviceType`); no price is
    // restated here, because restating it would be a second derivation of the card's own display
    // value (§18 rule 1) — and §13 says an absent meta line is honest, a placeholder is not.
    mismatchGate.guardAdd(
      {
        // RAW: the "Unknown" sentinel is the reader's to recognise, not the caller's to pre-filter.
        location: svc?.location,
        name: svc?.serviceName || "Service",
        meta: getCategoryById(svc?.categoryId ?? "")?.name ?? null,
      },
      () => runAddToCart(serviceId),
    );
  };

  // RC-2 (ledger 2026-09-24-rc2-add-to-plan). Where an add lands is ONE pure decision
  // (`decideAddTarget`): a plan in hand ⇒ that plan; a signed-in member with none ⇒ the plan
  // picker; a definitive guest ⇒ the guest cart; auth still unanswered ⇒ the click is HELD until it
  // answers, never guessed either way (the cold-load race that once dropped members' selections
  // into localStorage, Stage-1 journey-1A).
  // Pending (the open-plan list has not answered) is the same hold as auth: do not open the
  // picker and do not use the tab plan.
  const addTarget =
    resolution.status === "pending" && !chosenTripId
      ? "wait"
      : decideAddTarget({ targetTripId, signedIn: !!user, authLoading });
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [heldUntilAuth, setHeldUntilAuth] = useState<string | null>(null);
  // A picked plan is bound as the CURRENT plan first; the add then re-enters `handleAddToCart`
  // once `targetTripId` has become that plan, so the ordinary rail — location check included —
  // runs against it. No second add path.
  const [resumeAdd, setResumeAdd] = useState<{ serviceId: string; tripId: string } | null>(null);
  const startPlanThenAdd = useStartPlanThenAdd();

  useEffect(() => {
    if (resumeAdd && targetTripId === resumeAdd.tripId) {
      const { serviceId } = resumeAdd;
      setResumeAdd(null);
      handleAddToCart(serviceId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeAdd, targetTripId]);

  useEffect(() => {
    if (!heldUntilAuth || addTarget === "wait") return;
    const serviceId = heldUntilAuth;
    setHeldUntilAuth(null);
    runAddToCart(serviceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldUntilAuth, addTarget]);

  const runAddToCart = (serviceId: string) => {
    switch (addTarget) {
      case "plan":
        if (targetTripId) addToTripMutation.mutate({ serviceId, tripId: targetTripId });
        return;
      case "pick":
        setPickFor(serviceId);
        return;
      case "guest_cart":
        saveToGuestCart(serviceId);
        return;
      case "wait":
        setHeldUntilAuth(serviceId);
        return;
    }
  };

  const pickPlanForAdd = (plan: PickablePlan) => {
    const serviceId = pickFor;
    setPickFor(null);
    if (!serviceId) return;
    syncActiveTripToContext(plan);
    setChosenTripId(plan.id);
    setResumeAdd({ serviceId, tripId: plan.id });
  };

  const startNewPlanForAdd = () => {
    const serviceId = pickFor;
    setPickFor(null);
    if (!serviceId) return;
    const svc = result?.services?.find((s) => s.id === serviceId);
    startPlanThenAdd(listingPlanItemBody(svc ?? { id: serviceId }));
  };

  const createComparison = async () => {
    if (!cart || cart.items.length === 0) {
      toast({ variant: "destructive", title: "Cart is empty", description: "Add some services first" });
      return;
    }
    if (!user) {
      toast({ title: "Please sign in", description: "Sign in to compare plans" });
      return;
    }
    // §13 honest-or-absent: this page has no destination the user actually told us — no
    // traveler-count picker either. Prefer a real destination (the cart's own service location,
    // then whatever the user typed into the location filter); if neither exists, don't invent
    // "Paris, France" — block with a toast instead of silently fabricating a destination.
    const knownDestination = cart.items[0]?.service?.location || locationFilter.trim();
    if (!knownDestination) {
      toast({
        title: "Tell us where you're headed",
        description: "Search or filter by a destination first so we know where to plan for.",
      });
      return;
    }

    setCreatingComparison(true);

    const cartItems = cart.items.map((item: any) => ({
      name: item.service?.serviceName || "Service",
      category: item.service?.category || "service",
      price: item.service?.price || "0",
      provider: item.service?.providerName || "Provider",
      location: item.service?.location || ""
    }));

    try {
      // NOTE (payload-preservation): the pre-existing call here never sent `baselineItems` in the
      // POST body (unlike the other three sites) — only sessionStorage carried the cart snapshot,
      // for the comparison page's retry path. Preserved exactly; not a candidate fix for this lane.
      const comparison = await createComparisonRequest({
        title: "My Trip",
        destination: knownDestination,
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        budget: cart.total,
      });

      sessionStorage.setItem(`comparison_baseline_${comparison.id}`, JSON.stringify(cartItems));
      setLocation(`/itinerary-comparison/${comparison.id}`);
    } catch (error: any) {
      toast({ 
        variant: "destructive", 
        title: "Failed to create comparison",
        description: error?.message || "Please try again"
      });
    } finally {
      setCreatingComparison(false);
    }
  };

  const clearFilters = () => {
    setSelectedCategory("all");
    setMinPrice(0);
    setMaxPrice(0);
    setMinRating(0);
    setLocationFilter("");
    setPage(0);
  };

  const hasActiveFilters = 
    selectedCategory !== "all" || 
    minPrice > 0 || 
    maxPrice > 0 || 
    minRating > 0 ||
    locationFilter !== "";
  const sortLabel = SERVICE_SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? "Rating";

  const totalPages = result ? Math.ceil(result.total / limit) : 0;

  const toggleFavorite = (id: number) => {
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]
    );
  };

  return (
    <>
      <SEOHead
        title={SURFACE_META[surface].seoTitle}
        description="Browse expert services, curated trip packages, and compare options for your days. Find travel planners, venues, and unique experiences."
        keywords={["discover travel", "travel services", "trip packages", "vacation planning", "experience marketplace"]}
        url={SURFACE_META[surface].url}
      />
      <div className="min-h-screen bg-background">

        {/* Hero — UNIFIED header band, shared pattern with /experts: navy title +
            one-line muted subtitle, then the page's control row beneath. py-5 =
            compacted. Change the pattern in BOTH places or not at all — /experts
            carries the identical band. */}
        {/* The legacy tabbed Discover shell was removed (2026-08-25-discover-shell-removed):
            no TabsList, no tab triggers, no ?tab= switching. `surface` is required and
            pins the page to one surface; the Tabs root remains only so Radix mounts the
            matching TabsContent (context, not layout). */}
        <Tabs value={activeTab} className="w-full">
        <section className="bg-[var(--earn-card)] border-b border-[color:var(--earn-border)] py-5">
          {/* The page uses the shared content width (company-page.tsx) — masthead, banners,
              results and CTA bands all sit on the same token, so nothing sets its own width. */}
          <div className={pageContainerClass("content")}>
            {/* Surface masthead = the ratified Ready-Made-by-Theme band: a Fraunces
                serif title with a leading emoji + a muted one-line sub, left-aligned,
                content immediately below. The search bar renders ONLY on Services (the
                surface whose query it feeds). Fraunces is applied inline (loaded in
                index.html) because --font-serif is a runtime theme token, not a static
                one. Phase 2 replaces the emoji + this band with the earn-grammar
                masthead tile + four-link rail. */}
            {/* Band: teal-wash tile + Fraunces title + sub on the left; MARKETPLACE eyebrow +
                four-link rail on the right (2026-08-25-surface-rail). The rail renders on every
                Marketplace surface; the current one is filled navy. */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col md:flex-row md:items-start md:justify-between gap-4"
            >
              <div className="flex items-start gap-3 text-left">
                <span className="w-[42px] h-[42px] rounded-xl bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)] grid place-items-center shrink-0">
                  {(() => {
                    const SurfaceIcon = SURFACE_META[surface].icon;
                    return <SurfaceIcon className="w-[22px] h-[22px]" />;
                  })()}
                </span>
                <div>
                  <PageTitle>
                    <span data-testid="text-page-title">{SURFACE_META[surface].title}</span>
                  </PageTitle>
                  <p className="text-sm text-[color:var(--earn-muted)] mt-1 max-w-[60ch]">
                    {SURFACE_META[surface].subtitle}
                  </p>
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
                  {MARKETPLACE_RAIL.map(({ key, label }) => {
                    const active = key === surface;
                    return (
                      <Link
                        key={key}
                        href={SURFACE_META[key].url}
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
                {/* Plan entry (ledger `2026-09-04-entry-unification`). ONE component across all
                    six commerce routes; this file alone serves four of them (/destinations,
                    /ready-made, /events, /services). `urlCity` is the ?city= deep-link state this
                    page already reads — passed when present, and NOTHING passed when absent (§13),
                    never a placeholder city to make the modal look better informed. */}
                <div className="mt-3 flex md:justify-end">
                  <PlanEntryCta
                    source={urlCity ? { door: "marketplace", city: urlCity } : { door: "marketplace" }}
                    testId="button-plan-entry-marketplace"
                  />
                </div>
              </nav>
            </motion.div>
            {ticketsFor && surface === "services" ? (
              <div
                className="mb-4 rounded-xl border px-4 py-3"
                style={{ borderColor: "var(--earn-border)", background: "var(--earn-card)" }}
                data-testid="tickets-for-banner"
              >
                <p className="text-[13px] font-semibold text-[var(--earn-navy)]">
                  Getting tickets for {ticketsFor.title}
                </p>
                <p className="mt-0.5 text-[12px] text-[var(--earn-muted)]" data-testid="tickets-for-context">
                  {[ticketsFor.dates, ticketsFor.venue, ticketsFor.city].filter(Boolean).join(" · ")}
                </p>
              </div>
            ) : null}
            {/* L11: which plan this browse is filling, and the roles its occasions ask for.
                Renders NOTHING without a `?tripId=` — an ordinary browse is not a plan (§13). */}
            {expertHandoffTripId && <PlanBrowseContext tripId={expertHandoffTripId} />}
             {/* Two-field search (2026-08-25-two-field-search): "what" filters the results, "where"
                 is the location filter (pre-filled from the trip's destination above). Services adds
                 its legacy price/rating/sort controls through Filters +. Events has no search. */}
             {surface !== "events" && (
               <TwoFieldSearch
                 query={searchQuery}
                 onQueryChange={setSearchQuery}
                 location={locationFilter}
                 onLocationChange={setLocationFilter}
                 trailing={
                   surface === "services" ? (
                     <ServiceFiltersPopover
                       minPrice={minPrice}
                       onMinPriceChange={setMinPrice}
                       maxPrice={maxPrice}
                       onMaxPriceChange={setMaxPrice}
                       minRating={minRating}
                       onMinRatingChange={setMinRating}
                       sortBy={sortBy}
                       onSortByChange={setSortBy}
                       hasActiveFilters={hasActiveFilters}
                       onClear={clearFilters}
                     />
                   ) : undefined
                 }
               />
             )}
          </div>
        </section>

        {/* Matched Experts Section — shown when the URL carries showExperts=true */}
        {showExperts && handoffExpertsAvailable && (
          <section ref={expertsSectionRef} className="py-8 bg-muted/30">
            <div className={pageContainerClass("content")}>
              <div className="flex items-center gap-3 mb-6">
                <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <Users className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <SectionTitle testId="text-matched-experts-title">
                    Experts for {expertHandoffDestination}
                  </SectionTitle>
                  <p className="text-sm text-muted-foreground">
                    Local experts who can help refine your itinerary and add bookable services
                  </p>
                </div>
              </div>

              {/* AI-Matched Experts — surfaced via ExpertMatchCard */}
              <div className="mb-6">
                <AIMatchedExpertsSection
                  destination={expertHandoffDestination}
                  experienceType={expertHandoffExperienceType || undefined}
                  tripId={expertHandoffTripId || undefined}
                  userId={user?.id}
                  isVisible={showExperts}
                />
              </div>
              
              {expertsLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3].map((i) => (
                    <Card key={i} className="overflow-hidden">
                      <CardContent className="p-4">
                        <div className="flex items-center gap-3">
                          <Skeleton className="h-12 w-12 rounded-full" />
                          <div className="flex-1">
                            <Skeleton className="h-4 w-32 mb-2" />
                            <Skeleton className="h-3 w-24" />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : matchedExperts.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matchedExperts.slice(0, 6).map((expert: any) => (
                    <Card key={expert.id} className="overflow-hidden hover-elevate transition-all">
                      <CardContent className="p-4">
                        <div className="flex items-start gap-3">
                          <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                            {expert.profileImageUrl ? (
                              <img
                                src={expert.profileImageUrl}
                                alt={expert.firstName || expert.username}
                                className="h-12 w-12 rounded-full object-cover"
                              />
                            ) : (
                              <Users className="h-6 w-6 text-primary" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h3 className="font-medium truncate" style={HEADING_STYLE}>
                              {expert.firstName} {expert.lastName || ""}
                            </h3>
                            <p className="text-sm text-muted-foreground truncate">
                              {expert.expertSpecialty || "Local Expert"}
                            </p>
                            {expert.expertLocations && (
                              <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                                <MapPin className="h-3 w-3" />
                                <span className="truncate">{expert.expertLocations}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-3">
                          {expert.averageRating && (
                            <Badge variant="secondary" className="text-xs">
                              <Star className="h-3 w-3 mr-1" />
                              {parseFloat(expert.averageRating).toFixed(1)}
                            </Badge>
                          )}
                          {expert.isExpert && (
                            <Badge variant="outline" className="text-xs">Expert</Badge>
                          )}
                        </div>
                        <Button
                          className="w-full mt-3"
                          size="sm"
                          onClick={() => {
                            const params = new URLSearchParams();
                            if (expertHandoffTripId) params.set("tripId", expertHandoffTripId);
                            // Locked Decision 40 (lane 3): handle-keyed when the row carries one;
                            // the id route only while it does not.
                            setLocation(
                              `${earnerProfilePath(expert) ?? "/experts"}?${params.toString()}`,
                            );
                          }}
                          data-testid={`button-connect-expert-${expert.id}`}
                        >
                          Connect
                        </Button>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <Card>
                  <CardContent className="p-6 text-center">
                    <Users className="h-12 w-12 mx-auto mb-3 text-muted-foreground" />
                    <h3 className="font-medium mb-1" style={HEADING_STYLE}>No experts found for this location</h3>
                    <p className="text-sm text-muted-foreground mb-4">
                      Try browsing all experts or adjusting your destination
                    </p>
                    <Button className={PAGE_ACTION.primary} onClick={() => setLocation("/experts")} data-testid="button-browse-all-experts">
                      Browse All Experts
                    </Button>
                  </CardContent>
                </Card>
              )}
              
              {matchedExperts.length > 6 && (
                <div className="text-center mt-6">
                  <Link href={`/experts?destination=${encodeURIComponent(expertHandoffDestination)}`}>
                    <Button variant="outline" className={PAGE_ACTION.secondary} data-testid="button-view-all-experts">
                      View All {matchedExperts.length} Experts
                      <ArrowRight className="h-4 w-4 ml-2" />
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Main Content */}
        <section className="py-12">
          <div className={pageContainerClass("content")}>
            {/* Tab bar moved INTO the hero band (funnel PR1) — TabsContents below stay
                inside the same Tabs root, which now opens above the hero. */}

              {/* Browse Services Tab */}
              <TabsContent value="services">

                <DiscoverThemeFilter
                  themes={experienceThemeCatalog?.themes ?? []}
                  selected={selectedThemes}
                  onChange={(next) => {
                    setThemeParamError(false);
                    setSelectedThemes(next);
                  }}
                />
                <ServiceTypeFilter
                  value={serviceType}
                  onChange={(next) => {
                    setServiceType(next);
                    setPage(0);
                  }}
                  error={servicesError && serviceType && servicesQueryError instanceof Error ? servicesQueryError.message : null}
                />
                {(themeParamError || (servicesError && selectedThemes.length > 0)) && (
                  <p className="text-sm text-destructive mb-3" data-testid="text-theme-filter-error">
                    {servicesQueryError instanceof Error ? servicesQueryError.message : "Unknown theme."}
                  </p>
                )}

                {/* Category chips — earn grammar (2026-08-25-card-family), active = teal fill.
                    §13: real per-category live-stock counts need a server count endpoint (filed
                    FOLLOWUP); until it lands these are a curated quick-filter shortlist, never a
                    fabricated count. */}
                {categories && categories.length > 0 && (
                  <>
                    <div className="flex flex-wrap gap-2 mb-2">
                      <button
                        key="all"
                        type="button"
                        onClick={() => setSelectedCategory("all")}
                        data-testid="button-quick-cat-all"
                        aria-pressed={selectedCategory === "all"}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors",
                          selectedCategory === "all"
                            ? "bg-[var(--earn-teal)] text-white border-[var(--earn-teal)]"
                            : "bg-[var(--earn-chip)] text-[color:var(--earn-ink)] border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)]",
                        )}
                      >
                        All
                      </button>
                      {quickCategories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategory(cat.id)}
                          data-testid={`button-quick-cat-${cat.slug}`}
                          aria-pressed={selectedCategory === cat.id}
                          className={cn(
                            "px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors",
                            selectedCategory === cat.id
                              ? "bg-[var(--earn-teal)] text-white border-[var(--earn-teal)]"
                              : "bg-[var(--earn-chip)] text-[color:var(--earn-ink)] border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)]",
                          )}
                        >
                          {cat.name}
                        </button>
                      ))}
                    </div>
                    {/* §13 — a deep link naming a category this catalog does not carry is stated,
                        not swallowed. Without this the page renders an ordinary full browse and
                        the traveler believes they are looking at that discipline. */}
                    {deepLinkUnmatched && (
                      <p
                        className="text-[11.5px] text-[color:var(--earn-coral-ink)] mb-2"
                        style={{ fontFamily: EARN_MONO }}
                        data-testid="text-quick-cat-unmatched"
                      >
                        Showing every service — this catalog has no “{upsellCategoryKey}” category to filter by.
                      </p>
                    )}
                    <p className="text-[11.5px] text-[color:var(--earn-muted)] mb-6" style={{ fontFamily: EARN_MONO }}>
                      Quick category filters for this destination — a curated shortlist, not the full taxonomy.
                    </p>
                  </>
                )}

                {/* Curated Content Hub — shows affiliate + platform-curated items matching destination */}
                {locationFilter && (
                  <CuratedContentSection
                    destination={locationFilter}
                    surface="travelpulse-discover"
                    label="Curated Experiences"
                    className="mb-6"
                  />
                )}


                <div>
                    {/* Services Grid */}
                    {servicesLoading ? (
                      <CardGridSkeleton count={8} />
                    ) : result?.services && result.services.length > 0 ? (
                      <>
                        {/* Section head (earn grammar): coral eyebrow with the server's real
                            count + an editorial Fraunces heading + a real match line (§13). */}
                        <div className="flex items-end justify-between gap-3 flex-wrap mb-4">
                          <div>
                            <p
                              className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--earn-coral-ink)]"
                              style={{ fontFamily: EARN_MONO }}
                              data-testid="text-services-eyebrow"
                            >
                              {selectedCategory === "all"
                                ? "All services"
                                : (categories?.find((c: any) => c.id === selectedCategory)?.name ?? "Services")}
                              {typeof result?.total === "number" ? ` · ${result.total}` : ""}
                            </p>
                            <h3 className="text-[22px] font-semibold leading-tight" style={HEADING_STYLE}>
                              Good hands, exactly where you need them
                            </h3>
                          </div>
                          <span className="text-[11.5px] text-[color:var(--earn-muted)]" style={{ fontFamily: EARN_MONO }}>
                            {/* No zero where the source has no value: the match count renders only
                                for a finite total above 0; the sort label always renders. */}
                            {typeof result?.total === "number" && Number.isFinite(result.total) && result.total > 0
                              ? `${result.total} ${result.total === 1 ? "match" : "matches"} · `
                              : ""}
                            {sortLabel}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                          {result.services.map((service) => (
                            <ServiceCard
                              key={service.id}
                              service={service}
                              category={getCategoryById(service.categoryId)}
                              onAddToCart={handleAddToCart}
                              isAddingToCart={addingToCartId === service.id}
                              isAdded={addedServices.has(service.id)}
                              targetTripId={directTripId}
                            />
                          ))}
                        </div>

                        {/* Pagination */}
                        {totalPages > 1 && (
                          <div className="flex items-center justify-center gap-2 mt-8">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={page === 0}
                              onClick={() => setPage(p => p - 1)}
                              data-testid="button-prev-page"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </Button>
                            <span className="text-sm text-muted-foreground">
                              Page {page + 1} of {totalPages}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={page >= totalPages - 1}
                              onClick={() => setPage(p => p + 1)}
                              data-testid="button-next-page"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </Button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-center py-16" data-testid="services-no-results">
                        <Building2 className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
                        <h3 className="text-lg font-semibold mb-2" style={HEADING_STYLE}>No services found</h3>
                        {result?.suggestion ? (
                          <p className="text-muted-foreground mb-4" data-testid="text-search-suggestion">
                            Did you mean{" "}
                            <button
                              type="button"
                              className={PAGE_LINK}
                              onClick={() => {
                                setSearchQuery(result.suggestion!);
                                setPage(0);
                              }}
                              data-testid="button-search-suggestion"
                            >
                              {result.suggestion}
                            </button>
                            ?
                          </p>
                        ) : serviceType === "concierge" && locationFilter ? (
                          <>
                            <p className="text-muted-foreground mb-4" data-testid="text-concierge-empty">
                              {emptyConciergeLine(locationFilter)}
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <AskExpertButton
                                testId="tickets-empty-ask"
                                city={locationFilter}
                                subject={ticketsFor?.title ?? null}
                                className="inline-flex h-9 items-center rounded-lg border px-4 text-[13px] font-semibold"
                              />
                              <Link
                                href={`/services?location=${encodeURIComponent(locationFilter)}`}
                                className="inline-flex h-9 items-center rounded-lg border px-4 text-[13px] font-semibold"
                                data-testid="tickets-browse-all"
                              >
                                Browse all {locationFilter} services
                              </Link>
                            </div>
                          </>
                        ) : (
                          <p className="text-muted-foreground mb-4">
                            Try adjusting your search or filters
                          </p>
                        )}
                        {/* DRAFT (ledger `2026-12-01-for-providers-landing`): zero listings is the honest moment to
                            tell a provider the page exists — but ONLY on an empty catalog the traveler did not narrow
                            themselves. A mistyped search, an active filter, or a chosen SERVICE TYPE also renders "no
                            services", and pitching a provider page there would answer a question they did not ask.
                            The condition reuses the page's own `hasActiveFilters` derivation (never a second copy of
                            it), the live search box, and `serviceType` — kept at this call site, NOT folded into
                            `hasActiveFilters`, because that predicate also drives Clear-filters. City-agnostic and
                            fee-free by construction — the strings live in `lib/for-providers-copy.ts`, where the unit
                            test pins those rules. */}
                        {!hasActiveFilters && !searchQuery.trim() && !serviceType ? (
                          <div
                            className="mx-auto mt-4 max-w-md border-t pt-4"
                            style={{ borderColor: "var(--earn-border)" }}
                            data-testid="services-provider-invite"
                          >
                            <p className="text-sm text-muted-foreground mb-2" data-testid="services-provider-invite-line">
                              {SERVICES_PROVIDER_INVITE_LINE}
                            </p>
                            <Link href="/for-providers" className={PAGE_LINK} data-testid="services-for-providers-link">
                              {SERVICES_PROVIDER_INVITE_CTA}
                            </Link>
                          </div>
                        ) : null}
                      </div>
                    )}

                  {/* Partner catalog activities — only shown when a location is filtered.
                      Uses UnifiedResultGrid + catalogItemToUnifiedResult so real numeric
                      prices (e.g. "$89") are displayed instead of tier symbols. */}
                  {locationFilter && (catalogActivitiesLoading || catalogActivities.length > 0) && (
                    <div className="mt-10" data-testid="section-partner-activities">
                      <div className="flex items-center gap-2 mb-4">
                        <Ticket className="h-4 w-4 text-primary" />
                        <SectionTitle>
                          Activities in {locationFilter}
                        </SectionTitle>
                        <Badge className="text-xs bg-[color:var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)] hover:bg-[color:var(--earn-teal-wash)]">
                          via Partners
                        </Badge>
                      </div>
                      <UnifiedResultGrid
                        results={catalogActivities}
                        destination={locationFilter}
                        isLoading={catalogActivitiesLoading}
                        showInquiryButton={false}
                      />
                    </div>
                  )}
                </div>
              </TabsContent>

              {/* Trip Packages Tab */}
              <TabsContent value="packages">
                {/* D3 (lane nav-storefront): the tab's content is width-aligned to the hero
                    band — both now sit on the page's shared content width (company-page.tsx),
                    so this wrapper sets no width of its own. */}
                <div>
                {/* Cloneable trips shelf (Phase 4): approved store listings from GET /api/ready-made,
                    sectioned by author type per the ratified store model. Surfaced now that the buy
                    loop (purchase→clone→refund) is closed end-to-end (§10 B4). Hidden entirely when
                    the shelf is empty — never an empty aisle.
                     D3 naming: ready_made_trips = "Ready-Made Trips" (the purchasable ready-made
                     products); the author-type sections become subheadings under that one banner. */}
                {readyMadeState === "loading" ? (
                  <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="ready-made-loading" aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-48 rounded-xl bg-muted animate-pulse" />
                    ))}
                  </div>
                ) : readyMadeState === "error" ? (
                  <p className="mb-10 text-sm text-muted-foreground" data-testid="ready-made-error">
                    {READY_MADE_SHELF_COPY.error}
                  </p>
                ) : readyMadeState === "empty" ? (
                  <p className="mb-10 text-sm text-muted-foreground" data-testid="ready-made-empty">
                    {READY_MADE_SHELF_COPY.empty}
                  </p>
                ) : null}
                {readyMadeShelf && readyMadeShelf.length > 0 && (
                  <div className="mb-10">
                    {/* Theme chip rail (ledger 2026-08-22-ready-made-themes): only themes with
                        live stock render, with real counts — never the full 20-key vocabulary
                        as empty aisles (§13). Order follows the feed (badge-first, recency). */}
                    <div className="flex flex-wrap gap-2 mb-2" data-testid="rail-ready-made-themes">
                      <button
                        type="button"
                        onClick={() => setSelectedTheme("all")}
                        data-testid="button-theme-chip-all"
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors",
                          selectedTheme === "all"
                            ? "bg-[var(--earn-teal)] text-white border-[var(--earn-teal)]"
                            : "bg-[var(--earn-chip)] text-[color:var(--earn-ink)] border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)]",
                        )}
                      >
                        All experiences
                      </button>
                      {readyMadeThemes.order
                        .filter((key) => key !== "__untyped__")
                        .map((key) => {
                          // Expert-minted groups ("custom:<label>") slugify their testid since
                          // author labels aren't DOM-safe.
                          const isMinted = key.startsWith("custom:");
                          const testKey = isMinted
                            ? `custom-${key.slice(7).replace(/[^a-z0-9]+/g, "-")}`
                            : key;
                          const count = readyMadeThemes.byTheme.get(key)?.length;
                          const active = selectedTheme === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setSelectedTheme(key)}
                              data-testid={`button-theme-chip-${testKey}`}
                              className={cn(
                                "px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors inline-flex items-center gap-1.5",
                                active
                                  ? "bg-[var(--earn-teal)] text-white border-[var(--earn-teal)]"
                                  : "bg-[var(--earn-chip)] text-[color:var(--earn-ink)] border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)]",
                              )}
                            >
                              {themeHeadingFor(key)}
                              {/* No zero where the source has no value: the count renders only
                                  when it is a finite number above 0. */}
                              {typeof count === "number" && Number.isFinite(count) && count > 0 && (
                                <span className="text-[11px] font-semibold" style={{ fontFamily: EARN_MONO }}>{count}</span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                    <p className="text-[11.5px] text-[color:var(--earn-muted)] mb-6" style={{ fontFamily: EARN_MONO }}>
                      Chips render only for themes with at least one live listing. Counts are real, never the full taxonomy.
                    </p>

                    {selectedTheme === "all" ? (
                      // Theme shelves — the experience is the organizing idea; author type is a
                      // badge on the card (the old "Trips by Locals"/"Trips by Trip Planners"
                      // sections demoted, not lost).
                      readyMadeThemes.order.map((key) => {
                        const rows = readyMadeThemes.byTheme.get(key) ?? [];
                        if (rows.length === 0) return null;
                        const sectionKey = key.startsWith("custom:")
                          ? `custom-${key.slice(7).replace(/[^a-z0-9]+/g, "-")}`
                          : key;
                        return (
                          <div key={key} className="mb-8" data-testid={`section-theme-${sectionKey}`}>
                            <div className="flex items-baseline gap-3 mb-3">
                              <h3 className="text-lg font-semibold" style={HEADING_STYLE}>{themeHeadingFor(key)}</h3>
                              {rows.length > 3 && (
                                <button
                                  type="button"
                                  className={`ml-auto text-sm ${PAGE_LINK}`}
                                  onClick={() => setSelectedTheme(key)}
                                  data-testid={`button-theme-see-all-${sectionKey}`}
                                >
                                  See all {rows.length} →
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              {rows.slice(0, 3).map((l) => (
                                <ReadyMadeThemeCard key={l.id} listing={l} />
                              ))}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      (() => {
                        // Server-filtered rows once loaded; the client-side subset of the same
                        // gated feed renders instantly meanwhile (same predicate by construction).
                        // Expert-minted keys match on the normalized author label; the plain
                        // "custom" group (label-less rows) is client-side only by design.
                        const filteredRows =
                          readyMadeThemeData?.listings ??
                          (readyMadeShelf ?? []).filter((l) =>
                            selectedCustomLabel !== null
                              ? l.planType === "custom" &&
                                (l.planTypeCustom ?? "").trim().toLowerCase() === selectedCustomLabel
                              : selectedTheme === "custom"
                                ? l.planType === "custom" && !(l.planTypeCustom ?? "").trim()
                                : l.planType === selectedTheme,
                          );
                        return (
                          <>
                            <div
                              className="flex items-center gap-3 flex-wrap rounded-lg border border-[color:var(--earn-coral-border)] bg-[color:var(--earn-coral-bg)] px-4 py-2.5 mb-4 text-sm"
                              data-testid="bar-theme-filter"
                            >
                              <span>
                                Showing <strong>{filteredRows.length}</strong>{" "}
                                {themeHeadingFor(selectedTheme)} trip{filteredRows.length === 1 ? "" : "s"}
                              </span>
                              <button
                                type="button"
                                className={`ml-auto ${PAGE_LINK}`}
                                onClick={() => setSelectedTheme("all")}
                                data-testid="button-theme-clear"
                              >
                                Show all experiences
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              {filteredRows.map((l) => (
                                <ReadyMadeThemeCard key={l.id} listing={l} />
                              ))}
                            </div>
                          </>
                        );
                      })()
                    )}
                  </div>
                )}

                </div>

              </TabsContent>


              {/* Events Tab — the year ahead, "What's on" and "Where to go" (ledger
                  `2026-10-06-events-calendar`). Replaces GlobalCalendar and the "Coming up" block. */}
              <TabsContent value="events">
                <EventsCalendar />
              </TabsContent>

              {/* TravelPulse Tab */}
              <TabsContent value="travelpulse">
                {/* On the /destinations SURFACE the masthead is the page header, so
                    suppress CityGrid's own "Cities" header (no stacked dup). */}
                <CityGrid selectedCityName={urlCity} hideHeader={!!surface} />
                {/* SAVED PLACES MOVED HERE FROM HOME (lane L11, ledger
                    `2026-09-07-discover-in-shell`; CLAUDE.md Locked Decision 45 (8) — Home owns
                    the TIME AXIS and nothing else). Both components are MOVED, not rewritten:
                    same reads (`/api/saved-items`, `/api/saved-trips`), same mutations, same
                    markup. Saved places belong beside browse, which is where they are picked up
                    and where they are used again. §13: each renders NOTHING while loading and
                    NOTHING when the list is empty — that behaviour is theirs and is untouched, so
                    an empty shelf is never drawn as "you have saved nothing". */}
                <div className="mt-8">
                  <SavedTripsSection />
                  <WishlistSection />
                </div>
              </TabsContent>
          </div>
        </section>
        </Tabs>

        {/* Still Undecided CTA */}
        <section className="py-16 bg-card border-t">
          <div className={`${pageContainerClass("reading")} text-center`}>
            <SectionTitle className="mb-4">
              Need Help Deciding?
            </SectionTitle>
            {/* Row 45: the body names experts only when the "Talk to an Expert" button below is shown. */}
            <p className="text-lg text-muted-foreground mb-8" data-testid="text-need-help-body">
              {needHelpBody(anyExpertAvailable)}
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              {anyExpertAvailable && (
                <Link href="/experts">
                  <Button className={PAGE_ACTION.primary} data-testid="button-talk-to-expert">
                    Talk to an Expert
                  </Button>
                </Link>
              )}
              <Link href="/experiences">
                <Button variant="outline" className={PAGE_ACTION.secondary} data-testid="button-plan-experience-cta">
                  Plan Your Experience
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* Earn on Traveloure — the Apply-to-Earn funnel, always rendered below the
            surface content. Role-gated: experts see "create a template", everyone
            else sees "become an expert". */}
        <section className="py-16 border-t">
          <div className={`${pageContainerClass("reading")} text-center`}>
            <SectionTitle className="mb-4">
              Share your local expertise — get paid
            </SectionTitle>
            <p className="text-lg text-muted-foreground mb-8">
              Local experts publish ready-made itinerary packages and offer services to
              travelers on Traveloure. Turn what you know into income.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              {["expert", "travel_expert", "local_expert"].includes(user?.role ?? "") ? (
                <Link href="/expert/workspace">
                  <Button className={PAGE_ACTION.primary} data-testid="button-create-first-template">
                    Build a store trip in the Workstation
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </Link>
              ) : (
                <Link href="/expert-status">
                  <Button variant="outline" className={PAGE_ACTION.secondary} data-testid="button-become-expert-hero">
                    Become an expert
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>
      <TripQueueIndicator />
      <PlanPickerDialog
        open={pickFor !== null}
        onOpenChange={(o) => {
          if (!o) setPickFor(null);
        }}
        itemName={result?.services?.find((s) => s.id === pickFor)?.serviceName ?? null}
        item={{ city: result?.services?.find((s) => s.id === pickFor)?.location, isEvent: false }}
        onPick={pickPlanForAdd}
        onStartNew={startNewPlanForAdd}
      />
      <LocationMismatchDialog
        alert={mismatchGate.alert}
        listingName={mismatchGate.listing?.name ?? ""}
        listingMeta={mismatchGate.listing?.meta ?? null}
        onAddAnyway={mismatchGate.confirm}
        onAddAsStop={mismatchGate.addAsStop}
        onCancel={() => {
          setChosenTripId(null);
          mismatchGate.cancel();
        }}
      />
    </>
  );
}
