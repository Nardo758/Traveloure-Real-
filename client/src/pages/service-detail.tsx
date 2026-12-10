import { CANCELLATION_TIER_LABELS } from "@shared/cancellation-schedule";
import { announceTripAdd, runGuestAdd } from "@/lib/plan-add-runner";
import { savedRefKey } from "@/lib/saved-refs";
import { GUEST_PLAN_COPY } from "@shared/guest-plan-copy";
import { useEffect, useRef, useState } from "react";
import { BUY_NOW_CART_PATH } from "@/lib/cart-intent";
import { CART_ADD_FAILED_SENTENCE } from "@/lib/cart-copy";
import { stopsPlaced } from "@/lib/itinerary-wording";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation, useSearch } from "wouter";
import { Layout } from "@/components/layout";
import { ServiceLocationMap, parseLatLng } from "@/components/service-location-map";
import { LocationMismatchDialog } from "@/components/location-mismatch-dialog";
import { useLocationMismatchGate } from "@/hooks/use-location-mismatch-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft,
  MapPin,
  Languages,
  Clock,
  Star,
  DollarSign,
  ShoppingCart,
  MessageSquare,
  CheckCircle,
  Loader2,
  User,
  Users,
  ShieldCheck,
  Flag,
  Calendar,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  Car,
  Handshake,
  Package,
  BedDouble,
  Info,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as DatePickerCalendar } from "@/components/ui/calendar";
import { format, addMonths, subMonths, subDays } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useRouteRefusalToast } from "@/components/plancard/use-route-refusal-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useLocale } from "@/hooks/use-locale";
import { useTranslation } from "react-i18next";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { useTripContext } from "@/lib/trip-context";
import { quoteRequestTripId } from "@/lib/trip-target";
import { useAddPlanResolution } from "@/hooks/use-open-plans";
import { addedTitle } from "@/lib/plan-vocabulary";
import { decideAddTarget } from "@/lib/add-target";
import { PlanPickerDialog, useStartPlanThenAdd, type PickablePlan } from "@/components/plan-picker";
import { syncActiveTripToContext } from "@/lib/trip-selection";
// Punchlist V-13 (ledger `2026-09-13-service-detail-buy-action`; ruling 9 / lane L23). This page
// used to AUTHOR its own three CTAs — "Book on Traveloure" / "Add to Cart" / "Contact Provider",
// the same three for every archetype — while `GET /api/services/:id` was already shipping the one
// resolver's answer as `buyAction`. It now renders that answer and authors no buy label at all;
// `addLabel` is deliberately no longer imported, because the ADD button's words are the
// descriptor's (§18 rule 1 — a second opinion about which verb to show is how the page came to
// offer purchases the server refuses). `addedTitle` stays: a toast is not a buy button.
import { serviceDetailBuyRender, serviceDetailTrustPanel, withoutBookingActions } from "@/lib/service-buy-action";
import { useBookingActionsShown, useSignupMode } from "@/lib/signup-mode";
import { useTrips } from "@/hooks/use-trips";
import { isActivePlan } from "@/lib/add-target";
import { ConciergeHireDialog, ConciergeListingDetails, type ConciergeTaskView } from "@/components/concierge-hire";
import {
  CONCIERGE_HIRE_COPY,
  firstNameOf,
  hireCartBody,
  hireEligiblePlan,
  noEligiblePlanLine,
  pickerDescriptionLine,
  serverMessageOf,
  type HirePlan,
} from "@/lib/concierge-hire-copy";
import { conciergePerTripPrice } from "@shared/cn1-copy";
import { BUY_NOW_CART_PATH as HIRE_CART_PATH } from "@/lib/cart-intent";
import type { BuyAction } from "@shared/buy-action";
import { trackEvent } from "@/lib/analytics";
// Ledger 2026-09-04-which-event-picker (migration 277; CLAUDE.md Locked Decision 29) — the
// "Which event?" question, asked between the add click and the write. Every decision it makes
// lives in the pure module; this page only supplies the plan's events and the subject card.
import { eventsForTrip, shouldAskWhichEvent, type PlanEventRow } from "@/lib/which-event";
import { WhichEventDialog } from "@/components/trip/which-event-dialog";
// Ledger 2026-08-28-single-planning-entry: mid-planning continues on the PLANNING surface
// (/plans/:tripId, the canonical slip). Used here so "Book on Traveloure" lands where the item
// actually IS once the add goes to the plan rail rather than the cart.
import { planningRouteForTrip } from "@/contexts/PlanningContext";
// T-REP (G5 #13): pure "Good to know" formatting/derivation helpers, unit-tested in
// client/src/lib/__tests__/service-good-to-know.test.ts.
import {
  formatHours,
  formatMinutes,
  formatPartySize,
  formatStartWindow,
  formatCheckInOut,
  hasAmenities,
  formatTransportProvision,
  formatSeating,
  resolveDepositPreview,
  hasDepositTerms,
  formatResponseWindow,
  formatWeeklyPattern,
} from "@/lib/service-good-to-know";
// Ledger 90 (FP-5, I3): the SAME rail the storefront's Message CTA uses. "Contact Provider" used
// to link to `/chat?provider=<userId>` — a param chat.tsx has never read — landing the traveler on
// a directory of four seeded experts with no composer and no sign of the person they were reading
// about. There is no separate traveler↔provider conversation system to point at: this IS the rail,
// and it works; the CTA was simply speaking a language the destination doesn't parse.
import { useAskExpert } from "@/lib/use-ask-expert";
// THE ONE price-unit derivation (§18 rule 1) — see the priceLabel comment below.
import { resolvePriceUnit, priceUnitWord } from "@/lib/price-unit";
import { serviceLocationLine, serviceRatingVisible } from "@/lib/service-card-facts";
import { TITLE_FONT } from "@/lib/title-font";
// S10 (Gate G4): the shared bundle-component summary shape + pure link/label helpers, so the
// available/unavailable rendering decision lives in exactly one place (unit-tested separately).
import {
  bundleComponentHref,
  bundleComponentMethodLabel,
  type BundleComponentSummary,
} from "@/lib/bundle-component-display";

interface PricingTier {
  label: string;
  price: number;
  description?: string;
}

interface Service {
  id: string;
  /**
   * No `userId`. CLAUDE.md Locked Decision 40 lane 2: `users.id` is INTERNAL, so the public
   * `GET /api/services/:id` payload stopped carrying the owner's. Both things this page used it
   * for are now addressed by the LISTING instead — the verification badge
   * (`GET /api/services/:id/provider-verification`) and the Contact CTA
   * (`POST /api/conversations/start` with `{ serviceId }`, lane 3) — and the server resolves the
   * owner itself in both. Do not re-add it.
   */
  serviceName: string;
  shortDescription: string;
  description: string;
  categoryId: string;
  /**
   * The listing's `service_categories.category_key`, resolved server-side on this read (ledger
   * `2026-09-04-which-event-hint`). `categoryId` above is a raw id and compares against nothing;
   * the KEY is the vocabulary `experience_types.roles_needed` is written in, which is what lets
   * the "Which event?" picker mark the events that ask for this discipline. `null` for a category
   * that predates the key column — then nothing is marked (§13).
   */
  categoryKey?: string | null;
  price: string;
  priceType: string | null;
  /** Locked Decision 56: `per_person` | `per_booking` | null (never stated — read as per booking). */
  priceBasis?: string | null;
  priceBasedOn: string | null;
  pricingTiers: PricingTier[] | null;
  location: string;
  averageRating: string;
  reviewCount: number;
  bookingsCount: number;
  status: string;
  deliveryMethod: string;
  deliveryTimeframe: string;
  meetingPoint: string | null;
  pickupAddress: string | null;
  transportProvided: string | null;
  whatIncluded: string[];
  requirements: string[];
  // Real cover-image field (provider_services.serviceImage). Nullable — the hero section
  // only renders when set; no placeholder/stock image is fabricated.
  serviceImage: string | null;
  // X1 (§13 hardcoded-copy arm): real per-offering cancellation policy. Both nullable —
  // NULL means the owner hasn't declared one; render nothing/an honest fallback, never
  // the old fabricated "free cancellation" claim.
  cancellationPolicyType: string | null;
  cancellationPolicy: string | null;
  // §17 bundles (migration 151): additive component list, present only when this service
  // is a bundle (productShape === 'bundle'). F2-gated server-side — only still-approved+
  // active components are ever included.
  bundleComponents?: BundleComponent[];
  // §17 Product Builder — PROPERTY rung (migration 153). productShape 'property' carries a
  // server-gated `rooms` list (approved+active children only); 'property_room' carries
  // `pricingUnit` ('per_night' — nights × price is the real charge, §14) and a gated `property`
  // back-link. Both additive; absent/null for every non-property service (every pre-153 row).
  productShape?: string | null;
  pricingUnit?: string | null;
  parentServiceId?: string | null;
  rooms?: RoomSummary[];
  property?: { id: string; serviceName: string } | null;
  // Vacation mode (link-landing polish, mockup §08 / CLAUDE.md §06b): the owner's
  // business-level away state, mirrored from the storefront payload's own `away` field
  // (server: GET /api/services/:id, content.routes.ts). Null when the owner isn't away —
  // listings stay visible either way, booking is disabled only while `away` is set.
  away?: { until: string; message: string | null } | null;
  // Ruling 60 Phase B — provider CONTENT translation. Present only when the active locale differs
  // from the listing's own source language (ruling 115: source_locale, NULL = en): status
  // 'approved' means the fields above are the provider's translated content; status 'fallback'
  // means no approved translation exists and the ORIGINAL is shown with an honest label keyed to
  // its actual source language (§13 — never a silent or machine translation). `shownInEnglish` is
  // the pre-115 flag, kept for back-compat (true only for an en-source fallback).
  translation?: {
    locale: string;
    status: "approved" | "fallback";
    source?: string;
    shownInEnglish: boolean;
    sourceLocale?: string;
  } | null;
  // Ruling 22: the location facts were ALREADY on the wire (the endpoint spreads the row);
  // this interface just stopped dropping them on the floor. Map renders only from a real
  // confirmed pin / located stops — no city-center fallback (§13).
  latitude?: string | number | null;
  longitude?: string | number | null;
  locationPrecision?: string | null;
  serviceRadius?: string | number | null;
  dropOffPoint?: string | null;
  routePoints?: ServiceRoutePointRow[];
  // D7 amendment (docs/DECISIONS.md ruling 62, migration 195): which coverage store the owner
  // declared — 'radius' | 'route' | null. NULL = never declared (every pre-195 listing), which
  // renders exactly as before. Both stores always hold their data; this only picks what shows.
  pickupCoverageMode?: string | null;
  // SS-6 (docs/DECISIONS.md ruling 69 disposition 9, migration 199): the language(s) the service
  // is DELIVERED in. Absent/null on every pre-199 listing and on every listing whose owner has
  // not said — which renders NOTHING at all, never a presumed "English" (§13).
  deliveryLanguages?: string[] | null;
  // T-REP (G5 #13): D7 logistics-capture columns (migration 195) were already riding the wire
  // (the endpoint spreads the whole row) but had no client type and no render — this lane's
  // whole mandate. leadTimeHours/earliestStartTime/latestStartTime/serviceTimezone are the THREE
  // fields `server/services/booking-eligibility.service.ts` already enforces at checkout
  // (ruling 83) — a traveler could be silently refused for a constraint the page never stated.
  // All nullable: NULL = the provider never declared it, render nothing (§13), never a guessed
  // default (leadTimeHours' DB default of 24 is a real stored value once read back, not invented
  // here).
  partySizeMin?: number | null;
  partySizeMax?: number | null;
  seating?: string | null; // 'private' | 'shared' | null (never answered ⇒ omitted, §13)
  leadTimeHours?: number | null;
  changeCutoffHours?: number | null;
  earliestStartTime?: string | null;
  latestStartTime?: string | null;
  serviceTimezone?: string | null;
  bufferMinutes?: number | null;
  durationMinutes?: number | null;
  // D7 capture-only (no server consumer yet, unlike the three eligibility gates above) — the
  // richer 4-value transport vocabulary (pickup_included/pickup_available/meet_at_point/
  // not_applicable) alongside the legacy yes/no/not_applicable `transportProvided` already
  // rendered in the Direct-Booking trust panel below.
  transportProvision?: string | null;
  // Deposits/partial payments (ruling 72, migration 200) — owner-authored LISTING config, not a
  // platform rate (§8/§18 do not apply; see shared/schema.ts's own comment on the column).
  depositEnabled?: boolean | null;
  depositType?: string | null;
  depositPercentage?: number | null;
  depositFlatAmount?: string | number | null;
  // Consultancy-style deliverable terms — present on any listing, most meaningful for pdf/call/
  // async delivery methods.
  revisionsIncluded?: number | null;
  includesExpertNotes?: boolean | null;
  // Photo gallery (distinct from the single serviceImage cover shown in the hero above).
  galleryImages?: string[] | null;
  // T-REP: provider-level coverage-area rows for THIS listing's category, joined server-side
  // (GET /api/services/:id) from `provider_neighborhood_coverage` — there is no bare
  // `neighborhoods` column on the row itself. Empty array = no declared coverage, never omitted
  // vs. absent-field ambiguity (§13): always an array, so "no neighborhoods" and "not asked yet"
  // read the same way here (there being no per-listing capture to distinguish them from).
  neighborhoods?: { slug: string; name: string }[];
  // Lane M3 (gap #13): the weekly repeat rule, newly carried by GET /api/services/:id. Absent
  // or empty ⇒ the listing declares no weekly rhythm and the row is omitted (§13).
  availabilityPatterns?: { dayOfWeek: number; startTime: string; endTime?: string | null }[];
  // Gap #13 (migration 228): the host's own words. Absent/blank ⇒ the row is omitted (§13).
  whatToBring?: string | null;
  accessNotes?: string | null;
  // S8 property builder (Gate G2, docs/briefs/WAVE3_SCHEMA_PROPOSALS.md, ledger row 102).
  // check-in/out and house rules are property-level ONLY (absolute inheritance — a room's own
  // detail read carries its property's values via the `property` field below, not its own).
  // amenities: NULL = never captured, [] = deliberately cleared — both render nothing (§13; see
  // hasAmenities in service-good-to-know.ts).
  checkInTime?: string | null;
  minStayNights?: number | null;
  checkOutTime?: string | null;
  houseRules?: string | null;
  amenities?: string[] | null;
  // S8/G2 privacy circle: present (true) only for productShape 'property'/'property_room' when
  // the pin on this response is the JITTERED approximate one, never the exact stored pin — the
  // client MUST label the circle as approximate whenever this is true (§13 honesty). Absent on
  // every other product shape and on a confirmed-booking reveal, where the pin is exact.
  locationApproximate?: true;
  // S9 (docs/DECISIONS.md ledger row 102, migration 212): async (async_messaging/voice_notes)
  // fields — public pre-purchase info, same §13 posture as the D7 block above. `joinLink` is
  // deliberately NOT declared here: it never rides this public read at all (see the strip
  // comment on GET /api/services/:id) — it only ever appears on the confirmed-booking surface.
  responseWindowHours?: number | null;
  scopeStatement?: string | null;
  /** CN-1d-UI: `provider_services.service_type` — `concierge` is hired for one trip. */
  serviceType?: string | null;
  /** CN-1d-UI: a concierge listing's tasks (public read, #1846). Absent on any other listing. */
  conciergeTasks?: ConciergeTaskView[];
  /**
   * THE BUY BUTTON AND THE LANDING RULE, RESOLVED SERVER-SIDE (ruling 9, lane L23; punchlist
   * V-13). `resolveBuyAction` is the SOLE author — a listing carries no CTA of its own — and
   * `GET /api/services/:id` composes it through `buildListingBuyAction` on every product-shape
   * branch (`server/routes/content.routes.ts`), reading the buyer off the SESSION (§14). The page
   * renders it and never re-derives which verb applies.
   *
   * Optional because a payload is allowed not to state it (the builder returns `BuyAction |
   * undefined`). §13: absent means NOT STATED, and `serviceDetailBuyRender` then offers no buy
   * control and says so — it never falls back to the fixed buttons this field replaced.
   */
  buyAction?: BuyAction | null;
}

// Ruling 22: ordered route stops (service_route_points child rows, migration 192).
interface ServiceRoutePointRow {
  id: string;
  position: number;
  name: string;
  latitude: string | null;
  longitude: string | null;
}

// S10 (Gate G4): matches the server's per-component shape (server/routes/content.routes.ts,
// GET /api/services/:id bundle branch) — see client/src/lib/bundle-component-display.ts for the
// shared type and the pure link/label helpers this page renders through.
type BundleComponent = BundleComponentSummary;

interface RoomSummary {
  id: string;
  serviceName: string;
  shortDescription: string | null;
  price: string | number;
  categoryAttributes?: { units?: number } | null;
}

// X1: display labels for cancellationPolicyType — GENERATED from shared/cancellation-schedule.ts,
// the one table the server's refund math reads (a small pure module, so no schema import here).
const CANCELLATION_POLICY_TYPE_LABELS: Record<string, string> = CANCELLATION_TIER_LABELS;

// In-person delivery methods that have a physical meeting point.
const IN_PERSON_METHODS = new Set(["in_person", "hybrid"]);

interface Review {
  id: string;
  bookingId: string;
  serviceId: string;
  providerId: string;
  travelerId: string;
  rating: number;
  reviewText: string | null;
  responseText: string | null;
  responseAt: string | null;
  // §06d: the provider's ONE public reply (migration 190) — distinct from the legacy
  // responseText/responseAt above. GET /api/services/:id/reviews returns the full
  // service_reviews row (storage.getServiceReviews does an unfiltered `db.select()`), so these
  // two fields already ride along with no server-side change needed for this read.
  providerReply: string | null;
  providerRepliedAt: string | null;
  isVerified: boolean;
  status: string;
  createdAt: string;
}

interface ProviderVerification {
  identityVerified: boolean;
  businessVerified: boolean;
  // A6: storefront handle (migration 136, users.handle) — null when the owner hasn't
  // claimed one yet. Backs the breadcrumb's "/s/:handle" link only when non-null.
  handle: string | null;
  // Ledger 90 (FP-5, I3): the owner's public display name, needed by "Contact Provider" to open
  // a real chat thread (chat.tsx's `?name=` fallback — `/api/experts/:id` is expert-family only).
  displayName?: string | null;
}

// C2: public read-only availability calendar. Server (GET /api/services/:id/availability)
// reads the C0-canonical vendor_availability_slots table and F2-gates on approved+active —
// same posture as the service detail read itself. No booking-slot selection is wired here
// (that is C3's cart/checkout concern); this is purely informational.
interface AvailabilityDay {
  id: string; // C3: slot id — carried into add-to-cart so checkout can claim the slot atomically
  date: string;
  startTime: string | null;
  endTime: string | null;
  remaining: number;
  status: string;
}

interface AvailabilityResponse {
  month: string;
  days: AvailabilityDay[];
}

// S11 (DECISIONS.md ledger row 107): the REDACTED per-night stay calendar — never bookedCount/
// capacity/providerId, mirroring the T-REP read-strip precedent. `nightlyRate` is null when the
// provider hasn't set a per-range override for that night (§14 inherit case — checkout falls
// back to the listing's own `price`, exactly as this estimate does below).
interface StayAvailabilityNight {
  date: string;
  available: boolean;
  nightlyRate: number | null;
}
interface StayAvailabilityResponse {
  checkIn: string;
  checkOut: string;
  nights: StayAvailabilityNight[];
}

/**
 * The variables both plan-writing mutations on this page take.
 *
 * `userExperienceId` is DELIBERATELY three-state (ledger 2026-09-04-which-event-picker;
 * migration 277). The server's resolver reads absent / null / a value as three different
 * instructions, so this type keeps them distinguishable all the way to the request body:
 *   · the key omitted ⇒ the "Which event?" question was never asked (the plan has fewer than two
 *     events, so there is nothing to choose) — the link is left alone;
 *   · `null` ⇒ the traveler chose the plan's ONE implicit unnamed event. A real answer, sent as a
 *     real value, never as an omission;
 *   · an id ⇒ that event, which the server re-reads and refuses unless it sits on THIS trip.
 */
interface AddVars {
  proceed: boolean;
  userExperienceId?: string | null;
  /** The plan this click was aimed at. Absent means the guest-cart write. */
  tripId?: string;
}

/** The migration-277 body fragment for a set of add vars — present only when an answer exists. */
function eventLinkBody(vars: AddVars): { userExperienceId?: string | null } {
  return "userExperienceId" in vars ? { userExperienceId: vars.userExperienceId ?? null } : {};
}

export default function ServiceDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { openSignInModal } = useSignInModal();
  const { toast } = useToast();
  const { locale } = useLocale();
  const { t } = useTranslation("common");
  // Ledger 90 (FP-5, I3) — see the import note. `useAskExpert` already gates on auth (opening the
  // sign-in modal with a returnTo instead of bouncing to "/") and forwards the display-name
  // fallback chat.tsx needs for a provider-role target.
  const askExpert = useAskExpert();

  const { data: service, isLoading: serviceLoading, isError: serviceError } = useQuery<Service>({
    // Ruling 60 Phase B: the active chrome locale (Phase A resolution) rides the read as
    // ?locale=, and is part of the query key so switching language refetches the content.
    queryKey: ["/api/services", id, locale],
    queryFn: async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("Request timed out")), 10_000);
      try {
        const res = await fetch(`/api/services/${id}?locale=${encodeURIComponent(locale)}`, { credentials: "include", signal: controller.signal });
        if (res.status === 404) return null as unknown as Service;
        if (!res.ok) throw new Error(`Failed to load service: ${res.status}`);
        return res.json() as Promise<Service>;
      } finally {
        clearTimeout(timer);
      }
    },
    enabled: !!id,
    retry: false,
  });

  const { data: reviews, isLoading: reviewsLoading } = useQuery<Review[]>({
    queryKey: ["/api/services", id, "reviews"],
    enabled: !!id,
  });

  const { data: providerVerification } = useQuery<ProviderVerification>({
    // LD 40 lane 2: addressed by the LISTING, not by the owner's user id. The server resolves
    // the approved listing's owner and applies the same F2 read-gate the detail read applies.
    queryKey: ["/api/services", id, "provider-verification"],
    enabled: !!id,
  });

  // ── CN-1d-UI: "Hire for this trip" (a concierge listing only) ─────────────────────────────────────
  // A hire is charged at checkout and refunded in full on decline or timeout (LD 49 as amended, #1852).
  // It needs a plan whose dates the traveler chose; it goes into the cart for THAT plan (POST /api/cart
  // with its tripId — the cart path, never the plan-item path) and on to the payment step.
  const { data: myTrips } = useTrips();
  const [hirePickOpen, setHirePickOpen] = useState(false);
  const [hireTrip, setHireTrip] = useState<(HirePlan & { id: string }) | null>(null);
  const [hireError, setHireError] = useState<string | null>(null);
  const hireMutation = useMutation({
    mutationFn: async (tripId: string) =>
      apiRequest("POST", "/api/cart", hireCartBody(id ?? "", tripId)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      setHireTrip(null);
      navigate(HIRE_CART_PATH);
    },
    onError: (err: unknown) => setHireError(serverMessageOf(err)),
  });

  // The same-owner package cross-sell (`expert_templates`) RETIRED — ledger
  // 2026-09-03-expert-templates-consumer-sunset. The seller's other offerings are still
  // reachable through the storefront return path below.

  // A storefront card's "Book a session" carries the month of the EARLIEST slot it already knows
  // about (ledger `2026-09-25-storefront-booking-actions`, v2 fix) — read once on mount so the
  // calendar opens on that month rather than the current one (found in the v1 mockup: a card
  // promising "Next available: Oct 2" landed on a September calendar reading "No availability
  // published yet"). No new server read: the month rides the existing `?month=` param the link
  // already builds from the storefront's own `nextAvailable.date`.
  const monthParamRef = useRef<string | null>(
    (() => {
      const raw = new URLSearchParams(window.location.search).get("month");
      return raw && /^\d{4}-\d{2}$/.test(raw) ? raw : null;
    })(),
  );
  // C2: read-only availability calendar, month-scoped.
  const [availabilityMonth, setAvailabilityMonth] = useState(
    () => monthParamRef.current ?? format(new Date(), "yyyy-MM"),
  );
  const { data: availability, isLoading: availabilityLoading } = useQuery<AvailabilityResponse>({
    queryKey: ["/api/services", id, "availability", availabilityMonth],
    queryFn: async () => {
      const res = await fetch(`/api/services/${id}/availability?month=${availabilityMonth}`, {
        credentials: "include",
      });
      if (!res.ok) return { month: availabilityMonth, days: [] };
      return res.json() as Promise<AvailabilityResponse>;
    },
    enabled: !!id,
  });
  // §13: the linked month is only a HINT — a slot can vanish between the storefront's read and
  // this page's. If the month the URL named turns out to hold nothing, fall back to today's
  // month rather than stranding the traveler on a confirmed-empty calendar; a REAL empty month
  // the traveler navigated to themselves is untouched (the ref is cleared after the one retry).
  useEffect(() => {
    if (!monthParamRef.current) return;
    if (availabilityLoading || !availability) return;
    if (availability.month !== monthParamRef.current) return;
    const linkedMonthEmpty = availability.days.length === 0;
    monthParamRef.current = null;
    if (linkedMonthEmpty) {
      const currentMonth = format(new Date(), "yyyy-MM");
      if (currentMonth !== availabilityMonth) setAvailabilityMonth(currentMonth);
    }
  }, [availability, availabilityLoading, availabilityMonth]);
  const todayIso = format(new Date(), "yyyy-MM-dd");
  const upcomingAvailability = (availability?.days || [])
    .filter((d) => d.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date));

  const [, navigate] = useLocation();
  // TRIP HANDOFF (F-2). The slip's "Browse services for this trip" CTA scopes the marketplace to
  // ONE trip (`/services?tripId=`); the grid forwards that id into this page's URL. Resolved through
  // the SAME module the grid uses — client/src/lib/trip-target.ts — so the two surfaces cannot
  // drift apart on which trip an add is for (§18 rule 1). Used ONLY to scope the plan item; it is
  // never an amount, a rate or a payer identity (§14/§18/§19), and the server re-checks ownership
  // of the trip it names.
  const searchString = useSearch();
  const [tripCtx] = useTripContext();
  // Ledger `2026-10-20-add-plan-open-plans`. `?tripId=` wins. Otherwise exactly one open
  // plan adds straight to it, and two or more always ask. The tab pen is not a target.
  // A listing is not an event, so the picker checks a row on city only.
  const { resolution } = useAddPlanResolution(searchString, {
    city: service?.location,
    isEvent: false,
  });
  const [chosenTripId, setChosenTripId] = useState<string | null>(null);
  const directTripId = resolution.status === "direct" ? resolution.tripId : "";
  const targetTripId = directTripId || chosenTripId || "";
  // A quote names a plan only when this page was opened from one (`?tripId=`).
  // Ambient TripContext is not that choice (roles-dev QA M8).
  const quoteTripId = quoteRequestTripId(searchString);
  const { showRefusal } = useRouteRefusalToast(targetTripId);

  // ── "WHICH EVENT?" (ledger 2026-09-04-which-event-picker; migration 277) ─────────────────
  // A plan is ONE `trips` row and an event inside it is ONE `user_experiences` row bound by
  // `trip_id` (Locked Decision 29). The events come off the SAME `/api/user-experiences` query
  // key the Trip Strip and the slip's guest-list surface already use — a cache read, not a second
  // rail — and are narrowed to this plan by `eventsForTrip`, the ONE definition of "the events of
  // this plan" (§18 rule 1). NO new endpoint and no new DTO field: the write rides the existing
  // POST /api/trips/:tripId/itinerary-items allowlist, whose trip↔event pairing the server
  // re-reads for itself (`resolveItemEventLink`) — nothing here re-implements that check.
  const { data: userExperiences } = useQuery<PlanEventRow[]>({
    queryKey: ["/api/user-experiences"],
    enabled: !!targetTripId && !!user,
    staleTime: 30_000,
  });
  const planEvents = eventsForTrip(userExperiences, targetTripId);
  // The add that is waiting on an answer. `null` = no question pending. `kind` says which of the
  // page's two plan writes (a service, or a room's night range) the answer belongs to.
  const [pendingAdd, setPendingAdd] = useState<{ kind: "service" | "room"; proceed: boolean; tripId: string } | null>(null);
  // Lane 2 (A-3 / A-28): the shared rule, read with the page's other hooks (before any early return).
  const bookingShown = useBookingActionsShown();
  const { mode: signupMode } = useSignupMode();
  // RC-2 (ledger 2026-09-24-rc2-add-to-plan): a signed-in member with no single target is asked
  // WHICH plan (or to start one) — never handed a trip-less cart row. A picked plan is bound as the
  // current plan, and the add then re-enters `beginAdd` once `targetTripId` IS that plan, so the
  // location check and "Which event?" run against it exactly as for any other add (one door).
  // The chosen id is cleared when the add finishes or is cancelled, so the next click with two
  // or more open plans asks again.
  const [pickForAdd, setPickForAdd] = useState<{ kind: "service" | "room"; proceed: boolean } | null>(null);
  const [resumeAdd, setResumeAdd] = useState<{ kind: "service" | "room"; proceed: boolean; tripId: string } | null>(null);
  const [heldAdd, setHeldAdd] = useState<{ kind: "service" | "room"; proceed: boolean } | null>(null);
  // F3: a waitlist guest's add is in flight (declared here, above the loading returns; used by `addForGuest`).
  const [guestAdding, setGuestAdding] = useState(false);
  const startPlanThenAdd = useStartPlanThenAdd();
  // `beginAdd` is declared below the page's loading returns, so the effect reaches it by ref.
  const beginAddRef = useRef<((kind: "service" | "room", proceed: boolean) => void) | null>(null);
  useEffect(() => {
    if (resumeAdd && targetTripId === resumeAdd.tripId) {
      const { kind, proceed } = resumeAdd;
      setResumeAdd(null);
      beginAddRef.current?.(kind, proceed);
    }
  }, [resumeAdd, targetTripId]);
  // The open-plan list has not answered yet. Hold the click; do not open the picker and do
  // not use the tab plan. When the list answers, the same door runs.
  useEffect(() => {
    if (!heldAdd || resolution.status === "pending") return;
    const next = heldAdd;
    setHeldAdd(null);
    beginAddRef.current?.(next.kind, next.proceed);
  }, [heldAdd, resolution.status]);
  // LOCATION MISMATCH (ledger 2026-09-04-location-mismatch). ONE gate for every add on this page:
  // the four buttons below (Book now / Add, and the room rung's twins) are four confirm points for
  // the SAME add, so they share one reader rather than each carrying a copy of the decision
  // (§18 rule 1). Advisory only — it never blocks, never writes, and nothing is persisted.
  const mismatchGate = useLocationMismatchGate(targetTripId);
  // Native "Book on Traveloure": capture a preferred date/time and carry it into the
  // cart (cart_items.scheduled_date → checkout bookingDetails). Optional — non-dated
  // services (e.g. a PDF deliverable) can book without it. This closes the gap where
  // Add-to-Cart wrote no date; the whole flow reuses the audited /api/cart + /api/checkout
  // rail (server-derived amount, idempotent), so there is no money-path change here.
  const [bookingDate, setBookingDate] = useState("");
  const [bookingTime, setBookingTime] = useState("");
  const todayStr = format(new Date(), "yyyy-MM-dd");
  // C3: picked availability slot (from the Availability card). When set, it rides add-to-cart
  // as slotId — the server derives the schedule from the slot and checkout claims it atomically.
  const [selectedSlot, setSelectedSlot] = useState<AvailabilityDay | null>(null);

  // ── SLIP CONVERGENCE (ledger 2026-09-03-slip-convergence) ────────────────────────────────
  // The slip is stationary and every surface is a VIEW of `itinerary_items`
  // (docs/briefs/SLIP_EXPERIENCE_DISPATCH.md §0); the cart is specifically the
  // `ready_for_checkout` projection. This page used to write STRAIGHT to /api/cart, minting a
  // row with `itinerary_item_id IS NULL` — a row `syncItemProjection` is permanently blind to —
  // so a service booked here never appeared on the traveler's own plan. With a resolved target
  // trip the add now lands on the PLAN via the same rail the /services grid uses
  // (`POST /api/trips/:tripId/itinerary-items`, client/src/pages/discover.tsx), carrying the
  // booking inputs on the migration-275 columns; the cart row is then REBUILT by the projection
  // when the traveler routes the item to checkout. A genuinely trip-less/guest click keeps the
  // cart path below, unchanged — the sanctioned fallback until G2 (ledger row 5).
  // Not a money change: `estimatedCost` is display only, and the charge is still derived
  // server-side from the listing/slot rows (§14).
  // Ledger 2026-09-24-cart-two-paths: Book is the PURCHASE path. A trip-less add is already a cart
  // line; a plan add lands `in_planning`, so it is routed to `ready_for_checkout` through the ONE
  // routing rail (the same call the Finalize chooser makes) — the cart line is then the item's
  // projection (LD 39), so the purchase still shows on the plan. Either way the traveler lands on
  // the payment step, never on the optimize flow. If the routing is refused the item is still on
  // the plan, and the traveler is sent there and told, rather than to a cart without it (§13).
  // `tripId` is the id the click captured. A later clear of the picked plan cannot retarget this.
  const completeBuyNow = async (created: Response | undefined, tripId: string) => {
    const planRoute = tripId ? planningRouteForTrip(tripId, tripCtx.endDate) : "/cart";
    if (!tripId) {
      navigate(BUY_NOW_CART_PATH);
      return;
    }
    let item: { id?: string } | undefined;
    try {
      item = (await created?.json()) as { id?: string } | undefined;
    } catch (err) {
      showRefusal(err, "Couldn't open checkout", "The item could not be read after it was added.");
      return;
    }
    if (!item?.id) {
      showRefusal(new Error("The item was added without an id."), "Couldn't open checkout", "The item was added without an id.");
      return;
    }
    // The routing write is retried ONCE for the item that already exists. A retry must never
    // create a second plan item; it only asks the projection to run again.
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const routed = await apiRequest("POST", `/api/trips/${tripId}/items/${item.id}/route`, {
          to: "ready_for_checkout",
        });
        const body = (await routed.json().catch(() => null)) as { projection?: { action?: string } } | null;
        // The transition never fails on a projection error (routing.routes.ts safeSync) — so a cart
        // line that was not written is caught here, not assumed.
        if (body?.projection?.action === "error") throw new Error("The item was on the plan, but its cart line was not written.");
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        navigate(BUY_NOW_CART_PATH);
        return;
      } catch (err) {
        lastError = err;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    // The real refusal is surfaced. The item is already on the plan; the traveler is told checkout
    // did not open and why, rather than being sent to a cart that holds nothing to pay.
    const message = lastError instanceof Error ? lastError.message : String(lastError ?? "Routing failed.");
    showRefusal(lastError, "Couldn't open checkout", `${CART_ADD_FAILED_SENTENCE} ${message}`.trim());
    navigate(planRoute);
  };

  // D-30 (ledger `2026-09-15-d28-d31-service-quotes`): the request store. The traveler prices
  // nothing and names nothing but the listing in the path (§14/§19). The server hands back the
  // open quote when one already exists (`created: false`), so a second press is not a second
  // request.
  // Ledger `2026-09-19-quote-plan-link`: `tripId` rides along only when the URL names a plan
  // (`quoteRequestTripId`). Ambient TripContext is not a plan this page was opened from.
  // The server re-verifies ownership of whatever trip it names (§14); this is a courtesy
  // carry, not a grant. No `itineraryItemId`: this page loads no per-trip item list to resolve one
  // from.
  const requestQuoteMutation = useMutation<{ created: boolean }>({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/services/${id}/quote-requests`, {
        ...(quoteTripId ? { tripId: quoteTripId } : {}),
      });
      return (await res.json()) as { created: boolean };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/quotes"] });
    },
  });

  // The plan-item body this page's SERVICE add sends — ONE builder shared by the add below and by
  // "Start a new plan" (RC-2), so both land the same row, slot and date included.
  const servicePlanItemBody = (_vars: AddVars): Record<string, unknown> => ({
    title: service?.serviceName ?? "Service",
    description: service?.description || service?.shortDescription || undefined,
    itemType: "activity",
    providerServiceId: id,
    estimatedCost: service?.price ? String(service.price) : undefined,
    // FP-1/B3: the stored 'Unknown' default is ABSENCE, not a place — never plant it as a
    // location on the plan (§13). Same filter the page's own location chip uses.
    locationName:
      service?.location && service.location.trim() !== "Unknown" ? service.location : undefined,
    // No "Add to Day {n}". A slot date rides scheduledDate; the row itself is an Idea.
    dayNumber: null,
    // A plan item's `scheduledDate` is a calendar DATE (the cart row's is a timestamp) —
    // the slot's own date wins over a hand-typed one, and the time rides `startTime`.
    ...(selectedSlot?.date
      ? { scheduledDate: selectedSlot.date, ...(selectedSlot.startTime ? { startTime: selectedSlot.startTime } : {}) }
      : bookingDate
        ? { scheduledDate: bookingDate, ...(bookingTime ? { startTime: bookingTime } : {}) }
        : {}),
    // Migration-275 allowlist field: an INTENT marker. The capacity claim is still the
    // atomic `storage.bookSlot` at checkout (§15), never at add time.
    ...(selectedSlot ? { slotId: selectedSlot.id } : {}),
    // Migration-277 allowlist field, ledger 2026-09-04-which-event-picker. ABSENT and NULL
    // are two different instructions to `resolveItemEventLink`: an omitted key means "the
    // question was never asked, do not touch the link", while an explicit `null` means the
    // traveler CHOSE the plan's one implicit unnamed event. So the key rides only when an
    // answer exists, and a chosen `null` is sent as a real value (Locked Decision 29).
    ...eventLinkBody(_vars),
  });

  const addToCartMutation = useMutation({
    mutationFn: async (_vars: AddVars) => {
      const tripId = _vars.tripId ?? "";
      if (tripId) {
        return apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, servicePlanItemBody(_vars));
      }
      const scheduledDate = bookingDate
        ? new Date(`${bookingDate}T${bookingTime || "09:00"}:00`).toISOString()
        : undefined;
      return apiRequest("POST", "/api/cart", {
        serviceId: id,
        quantity: 1,
        scheduledDate,
        ...(selectedSlot ? { slotId: selectedSlot.id } : {}),
      });
    },
    onSuccess: (_data, vars) => {
      const tripId = vars.tripId ?? "";
      if (!tripId) {
        trackEvent("service_added_to_cart", {
          surface: "service_detail",
          item_type: "service",
          has_scheduled_date: Boolean(selectedSlot?.date || bookingDate),
        });
      }
      if (tripId) {
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      if (vars.proceed) {
        void completeBuyNow(_data as Response | undefined, tripId);
      } else {
        const when = selectedSlot
          ? `Slot held at checkout: ${format(new Date(`${selectedSlot.date}T00:00:00`), "MMM d, yyyy")}${selectedSlot.startTime ? ` at ${selectedSlot.startTime}` : ""}`
          : bookingDate
            ? `Scheduled for ${format(new Date(`${bookingDate}T00:00:00`), "MMM d, yyyy")}${bookingTime ? ` at ${bookingTime}` : ""}`
            : "";
        // QA round 4 R4-3: an add to a plan says it with the one add toast (8 s, Undo · Change day · View plan); the
        // cart add, and a plan answer with no item (an advisor's suggestion), keep this page's own sentence.
        const fallback = () =>
          toast({
            title: addedTitle(!!tripId),
            description: tripId
              ? `${when ? `${when} · ` : ""}Find it on your plan — check out when you're ready.`
              : when || "Service has been added to your cart",
          });
        const res = _data as Response | undefined;
        if (tripId && res) {
          res.clone().json().then(
            (row: any) => (row?.id ? announceTripAdd(tripId, row) : fallback()),
            () => fallback(),
          );
        } else fallback();
      }
    },
    onError: (_err, vars) => {
      toast({
        title: "Error",
        description: vars.tripId ? "Failed to add to your plan" : "Failed to add to cart",
        variant: "destructive",
      });
    },
    onSettled: () => setChosenTripId(null),
  });

  // §17 Product Builder — PROPERTY rung: a room ('property_room' + pricingUnit='per_night')
  // books a NIGHT RANGE, not a single slot — a wholly different booking widget from the
  // single-day availability calendar above. Charge = nights × the stored rate, §14
  // server-derived at checkout; this UI only picks dates and does a real (non-authoritative)
  // pre-check against the room's published night slots so the traveler isn't surprised.
  const isRoom = service?.pricingUnit === "per_night";
  const todayIsoForRoom = format(new Date(), "yyyy-MM-dd");
  const [roomCheckIn, setRoomCheckIn] = useState("");
  const [roomCheckOut, setRoomCheckOut] = useState("");
  const roomNights =
    roomCheckIn && roomCheckOut && roomCheckOut > roomCheckIn
      ? Math.round(
          (new Date(`${roomCheckOut}T00:00:00Z`).getTime() - new Date(`${roomCheckIn}T00:00:00Z`).getTime()) /
            86400000,
        )
      : 0;
  const roomNightDates =
    roomNights > 0
      ? Array.from({ length: roomNights }, (_, i) => {
          const d = new Date(`${roomCheckIn}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + i);
          return d.toISOString().slice(0, 10);
        })
      : [];
  // Distinct calendar months the picked range touches — fetched via the SAME public
  // month-availability endpoint the single-day calendar above uses (C2, F2-gated).
  const roomMonths = roomNights > 0 ? Array.from(new Set(roomNightDates.map((d) => d.slice(0, 7)))) : [];
  const { data: roomAvailabilityDays, isLoading: roomAvailabilityLoading } = useQuery<AvailabilityDay[]>({
    queryKey: ["/api/services", id, "room-nights", roomMonths.join(",")],
    queryFn: async () => {
      const perMonth = await Promise.all(
        roomMonths.map(async (m) => {
          const res = await fetch(`/api/services/${id}/availability?month=${m}`, { credentials: "include" });
          if (!res.ok) return [] as AvailabilityDay[];
          const data = (await res.json()) as AvailabilityResponse;
          return data.days || [];
        }),
      );
      return perMonth.flat();
    },
    enabled: isRoom && roomMonths.length > 0,
  });
  const roomUnavailableDates = roomNightDates.filter((date) => {
    const day = roomAvailabilityDays?.find((d) => d.date === date);
    return !day || day.remaining <= 0;
  });
  const roomStayReady = roomNights > 0 && roomNights <= 30;
  const roomStayAvailable = roomStayReady && !roomAvailabilityLoading && roomUnavailableDates.length === 0;

  // S11 (§14, ledger row 107): the REAL per-night rate for the picked range, from the redacted
  // stay-availability endpoint — replaces the pre-S11 flat `priceNum × nights` estimate below
  // with each night's own materialized rate (falling back to the listing price per night when a
  // night has no override, the exact §14 inherit rule `resolveStayNightlyRates` applies
  // server-side at quote/charge). Purely a DISPLAY estimate — checkout re-derives the real charge
  // server-side regardless; this only keeps what the traveler sees from disagreeing with it.
  const { data: stayRates, isLoading: stayRatesLoading } = useQuery<StayAvailabilityResponse>({
    queryKey: ["/api/services", id, "stay-availability", roomCheckIn, roomCheckOut],
    queryFn: async () => {
      const res = await fetch(
        `/api/services/${id}/stay-availability?checkIn=${roomCheckIn}&checkOut=${roomCheckOut}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error("Failed to fetch stay rates");
      return res.json() as Promise<StayAvailabilityResponse>;
    },
    enabled: isRoom && roomNights > 0 && roomNights <= 30,
  });
  // roomEstimatedTotal/roomHasMixedRates (needs `priceNum`, declared further below with the rest
  // of the price-display derivations) are computed just after that declaration.

  // D2 (UX audit Jul 29): plain two-input date entry gave no visibility into which nights
  // are actually open — the traveler could only find out after picking (roomUnavailableDates
  // above, still the authoritative pre-cart check). This adds a real calendar view, fed by
  // the SAME public C2 availability read, that grays out/disables nights with no remaining
  // capacity BEFORE the traveler picks — no fabricated availability (§13), a date is only
  // selectable when a real slot with remaining > 0 exists for it.
  const [roomCalendarCursor, setRoomCalendarCursor] = useState<Date>(() => new Date());
  const roomCalendarMonthKeys = isRoom
    ? [format(roomCalendarCursor, "yyyy-MM"), format(addMonths(roomCalendarCursor, 1), "yyyy-MM")]
    : [];
  const { data: roomCalendarDays, isLoading: roomCalendarLoading } = useQuery<AvailabilityDay[]>({
    queryKey: ["/api/services", id, "room-calendar", roomCalendarMonthKeys.join(",")],
    queryFn: async () => {
      const perMonth = await Promise.all(
        roomCalendarMonthKeys.map(async (m) => {
          const res = await fetch(`/api/services/${id}/availability?month=${m}`, { credentials: "include" });
          if (!res.ok) return [] as AvailabilityDay[];
          const data = (await res.json()) as AvailabilityResponse;
          return data.days || [];
        }),
      );
      return perMonth.flat();
    },
    enabled: isRoom,
  });
  const roomAvailableNightSet = new Set(
    (roomCalendarDays || []).filter((d) => d.remaining > 0).map((d) => d.date),
  );
  // Check-in: the picked date itself is the first night — must have real remaining capacity.
  const isRoomCheckInDisabled = (date: Date) => {
    const iso = format(date, "yyyy-MM-dd");
    return iso < todayIsoForRoom || !roomAvailableNightSet.has(iso);
  };
  // Check-out: not itself a night (the traveler departs that morning) — gate on the night
  // immediately before it (the last night of the stay) actually being open. The full-range
  // check (every night in between) still runs post-pick via roomUnavailableDates above.
  const isRoomCheckOutDisabled = (date: Date) => {
    const iso = format(date, "yyyy-MM-dd");
    if (!roomCheckIn || iso <= roomCheckIn) return true;
    const priorNight = format(subDays(date, 1), "yyyy-MM-dd");
    return !roomAvailableNightSet.has(priorNight);
  };
  const [roomCheckInOpen, setRoomCheckInOpen] = useState(false);
  const [roomCheckOutOpen, setRoomCheckOutOpen] = useState(false);

  // The ROOM add's plan-item body — shared with "Start a new plan" (RC-2) for the same reason.
  const roomPlanItemBody = (_vars: AddVars): Record<string, unknown> => ({
    title: service?.serviceName ?? "Stay",
    description: service?.description || service?.shortDescription || undefined,
    itemType: "accommodation",
    providerServiceId: id,
    locationName:
      service?.location && service.location.trim() !== "Unknown" ? service.location : undefined,
    // Check-in rides scheduledDate / checkIn. No plan day was chosen, so the stay is an Idea.
    dayNumber: null,
    // The stay starts on check-in night; the range itself rides the migration-275 columns.
    scheduledDate: roomCheckIn,
    checkIn: roomCheckIn,
    checkOut: roomCheckOut,
    // DELIBERATELY no `estimatedCost`: a stay's cost is nights × EACH night's own
    // materialized rate (S11), which only `resolveStayNightlyRates` knows. Restating that
    // arithmetic here would be a second derivation of the same number (§18 rule 1) and
    // would read as a claim the moment rates are mixed — an absent estimate is the honest
    // state (§13). The traveler still sees the real total at checkout, server-derived.
    // Same migration-277 allowlist field, same absent-vs-null distinction as the add above.
    ...eventLinkBody(_vars),
  });

  const addRoomToCartMutation = useMutation({
    mutationFn: async (_vars: AddVars) => {
      const tripId = _vars.tripId ?? "";
      if (tripId) {
        // Same convergence as the service add above. `itemType: "accommodation"` is a real value
        // in `itineraryItemTypeEnum` — the stay renders AS a stay on the plan and feeds the
        // anchor logic, rather than passing as a generic activity.
        return apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, roomPlanItemBody(_vars));
      }
      return apiRequest("POST", "/api/cart", {
        serviceId: id,
        checkIn: roomCheckIn,
        checkOut: roomCheckOut,
      });
    },
    onSuccess: (_data, vars) => {
      const tripId = vars.tripId ?? "";
      if (!tripId) {
        trackEvent("service_added_to_cart", {
          surface: "service_detail",
          item_type: "room",
          has_scheduled_date: Boolean(roomCheckIn && roomCheckOut),
        });
      }
      if (tripId) {
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      if (vars.proceed) {
        void completeBuyNow(_data as Response | undefined, tripId);
      } else {
        const nights = `${roomNights} night${roomNights === 1 ? "" : "s"} — ${format(new Date(`${roomCheckIn}T00:00:00`), "MMM d")} to ${format(new Date(`${roomCheckOut}T00:00:00`), "MMM d, yyyy")}`;
        // QA round 4 R4-3: an add to a plan says it with the one add toast (8 s, Undo · Change day · View plan); the
        // cart add, and a plan answer with no item (an advisor's suggestion), keep this page's own sentence.
        const fallback = () =>
          toast({
            title: addedTitle(!!tripId),
            description: tripId
              ? `${nights} · Find it on your plan — check out when you're ready.`
              : nights,
          });
        const res = _data as Response | undefined;
        if (tripId && res) {
          res.clone().json().then(
            (row: any) => (row?.id ? announceTripAdd(tripId, row) : fallback()),
            () => fallback(),
          );
        } else fallback();
      }
    },
    onSettled: () => setChosenTripId(null),
    onError: () => {
      toast({
        title: "Error",
        description: "Couldn't add this stay to your cart. The dates may no longer be available.",
        variant: "destructive",
      });
    },
  });

  /**
   * THE ONE DOOR both add buttons go through (ledger 2026-09-04-which-event-picker).
   *
   * Ask "Which event?" only when there is a real choice to make — `shouldAskWhichEvent` is the
   * single home of that rule (zero or one event ⇒ no question; the mock's own footnote). When the
   * question is skipped, the write carries NO `userExperienceId` key at all, which is how the
   * server is told the link was never in play; it is not a silent "no event".
   *
   * Nothing here decides WHICH event anything belongs to. The picker may now MARK the events
   * whose occasion asks for this listing's discipline (ledger `2026-09-04-which-event-hint`), but
   * that mark is drawn from the server's own `roles_needed` list and chooses nothing: the row is
   * still un-selected until the traveler clicks it.
   */
  // A storefront card's "Book a session" / "Request a session" / "Request a quote" button lands
  // here with `#book` or `#quote` (ledger `2026-09-25-storefront-booking-actions`, item 4). This
  // is scroll-and-focus ONLY — it renders none of the buy controls and decides none of them; it
  // focuses whichever the resolver already rendered (`button-book-now` or
  // `button-request-to-book`), and does nothing when neither exists (§13 — no control to focus is
  // not an error to surface, the panel itself is still in view from the scroll). Declared ABOVE
  // the loading/error early returns below (Rules of Hooks — a hook after a conditional return is
  // called on some renders and not others), and guarded on `service` being loaded internally.
  useEffect(() => {
    if (!service) return;
    const hash = window.location.hash;
    // `#dates` (ledger `2026-09-25-provider-action-buttons`): a stay card's "Check dates" lands
    // on the date-range picker — a ROOM's own check-in control, or a PROPERTY's room list, whose
    // rooms each carry that picker. Scroll-and-focus only, like `#book` below.
    if (hash === "#dates") {
      const stay =
        document.querySelector<HTMLElement>('[data-testid="card-room-stay"]') ??
        document.querySelector<HTMLElement>('[data-testid="card-property-rooms"]') ??
        document.getElementById("book");
      if (!stay) return;
      stay.scrollIntoView({ behavior: "smooth", block: "center" });
      document.querySelector<HTMLButtonElement>('[data-testid="button-room-checkin"]')?.focus();
      return;
    }
    if (hash !== "#book" && hash !== "#quote") return;
    const panel = document.getElementById("book");
    if (!panel) return;
    panel.scrollIntoView({ behavior: "smooth", block: "center" });
    const target = document.querySelector<HTMLButtonElement>(
      '[data-testid="button-book-now"], [data-testid="button-request-to-book"]',
    );
    target?.focus();
  }, [service?.id]);

  if (serviceLoading) {
    return (
      <Layout>
        <div className="container py-8 max-w-6xl mx-auto">
          <Skeleton className="h-8 w-48 mb-6" />
          <Skeleton className="h-64 w-full mb-6" />
          <Skeleton className="h-32 w-full" />
        </div>
      </Layout>
    );
  }

  if (serviceError || !service) {
    return (
      <Layout>
        <div className="container py-8 max-w-6xl mx-auto text-center">
          <h1 className="text-2xl font-bold mb-2">Service Not Found</h1>
          <p className="text-muted-foreground mb-6">The service you're looking for doesn't exist</p>
          <Button asChild data-testid="button-back-discover">
            <Link href="/services">Browse Services</Link>
          </Button>
        </div>
      </Layout>
    );
  }

  const rating = parseFloat(service.averageRating || "0") || 0;
  // FP-1 / B3: the stored 'Unknown' default is ABSENCE, not a place — treat it as empty here so
  // the location chip below simply does not render (§13). Same filter as cart.tsx / routes.ts.
  const displayLocation = serviceLocationLine(service.location);
  const ratingVisible = serviceRatingVisible(service.reviewCount, service.averageRating);
  const priceNum = parseFloat(service.price || "0") || 0;
  const fmtPrice = (n: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: n % 1 === 0 ? 0 : 2,
    }).format(n);
  // S11 (§14, ledger row 107): the estimate shown BEFORE add-to-cart — each picked night's own
  // materialized rate when the stay-availability fetch has resolved, falling back to the flat
  // `priceNum` per night otherwise (byte-identical to the pre-S11 display). Purely cosmetic:
  // checkout re-derives the authoritative charge server-side via the SAME resolver regardless.
  const roomEstimatedTotal = (() => {
    if (!stayRates || roomNightDates.length === 0) return priceNum * roomNights;
    const byDate = new Map(stayRates.nights.map((n) => [n.date, n.nightlyRate]));
    return roomNightDates.reduce((sum, d) => sum + (byDate.get(d) ?? priceNum), 0);
  })();
  const roomHasMixedRates =
    !!stayRates &&
    new Set(roomNightDates.map((d) => stayRates.nights.find((n) => n.date === d)?.nightlyRate ?? priceNum)).size > 1;
  const hasTiers = Array.isArray(service.pricingTiers) && service.pricingTiers.length > 0;
  // D5 (UX audit Jul 29) gave `per_night` its own branch because it fell through to the generic
  // "per service" sub-label. Production QA (2026-09-13) found the SAME fall-through swallowing
  // `per_person` — the Napa Valley Wine Experience, $195, labelled "per service" — which is the
  // one-branch-at-a-time repair this chain invites. Both labels now read the ONE price-unit
  // derivation (`@/lib/price-unit`, §18 rule 1, ledger `2026-09-14-price-unit-one-derivation`),
  // shared with the Catalog preview, the storefront row and the Distribute roster.
  //
  // `priceUnit` is the full answer (pricingUnit before priceType). `priceTypeUnit` reads the
  // SAME derivation with `pricingUnit` withheld, and exists only to preserve this chain's
  // pre-existing fall-through exactly: the night branch is gated on a positive price, and a
  // per_night row with no price used to fall into the priceType branches below it.
  //
  // §13: `package_tiers` and `variable` name a pricing MODEL and no unit, so the derivation
  // returns null for them and they keep their own copy here; a null unit with no positive price
  // still ends at "contact the provider for pricing" — never a fabricated unit. The two NEW
  // cases (person, group) are gated on `priceNum > 0` for that reason.
  // Locked Decision 56: a listing whose `price_basis` is `per_person` reads "per person" through
  // the SAME derivation; per booking (or never stated) adds nothing — the ordinary price reading.
  const priceUnit = resolvePriceUnit({ priceType: service.priceType, pricingUnit: service.pricingUnit, priceBasis: service.priceBasis });
  const priceTypeUnit = resolvePriceUnit({ priceType: service.priceType, priceBasis: service.priceBasis });
  // CN-1d-UI: a concierge listing priced per trip reads CN-1's approved "{price} per trip".
  const conciergePerTrip = service.serviceType === "concierge" && service.pricingUnit === "per_trip" && priceNum > 0;
  const priceLabel = conciergePerTrip
    ? conciergePerTripPrice(fmtPrice(priceNum))
    : priceNum <= 0
    ? "Custom quote"
    : priceUnit
    ? `${fmtPrice(priceNum)} / ${priceUnitWord(priceUnit)}`
    : service.priceType === "package_tiers"
    ? `from ${fmtPrice(priceNum)}`
    : service.priceType === "variable"
    ? `From ${fmtPrice(priceNum)}`
    : fmtPrice(priceNum);
  const priceSubLabel = conciergePerTrip
    ? ""
    : priceUnit === "night" && priceNum > 0
    ? "per night"
    : priceTypeUnit === "hour"
    ? "billed by the hour"
    : service.priceType === "package_tiers"
    ? "see tiers below"
    : priceTypeUnit === "event"
    ? "flat rate per event"
    : priceTypeUnit === "person" && priceNum > 0
    ? "per person"
    : priceTypeUnit === "group" && priceNum > 0
    ? "per group"
    : service.priceType === "variable"
    ? "starting price"
    : priceNum > 0
    ? "per service"
    : "contact the provider for pricing";

  // The dialog echoes the listing with the category/price line this page ALREADY renders
  // (`priceLabel`, above) — no second price derivation, no fee literal (§8/§18 rule 1). The
  // location is handed over RAW: the "Unknown" sentinel is the reader's to recognise, not the
  // caller's to pre-filter.
  const guardServiceAdd = (add: () => void) =>
    mismatchGate.guardAdd(
      { location: service.location, name: service.serviceName || "Service", meta: priceLabel },
      add,
    );

  // F3 (Leon, Nov 19): a waitlist guest's add on this page is a real guest-plan write through the one add
  // runner - the same write the /services card makes for the same listing - never a sign-in wall. The ref names
  // the listing row; the resolver reads its name and point.
  const addForGuest = async () => {
    const city = (service.location ?? "").trim();
    if (!city || city === "Unknown" || guestAdding) {
      // No city to start the plan in: say nothing was saved rather than claim one.
      if (!guestAdding) toast({ variant: "destructive", title: GUEST_PLAN_COPY.saveFailed });
      return;
    }
    setGuestAdding(true);
    try {
      const ref = { kind: "listing" as const, source_id: String(service.id), city };
      await runGuestAdd({ key: savedRefKey(ref), ref, city, chosenDate: null });
    } finally {
      setGuestAdding(false);
    }
  };

  /**
   * THE ONE DOOR for both of this page's plan writes (the service add, and the room rung's night
   * range). Two lanes landed a guard on these same four buttons — the location-mismatch confirm
   * (ledger `2026-09-04-location-mismatch`) and this picker (`2026-09-04-which-event-picker`) —
   * so they are COMPOSED here rather than each wrapping the buttons separately, which is how a
   * later edit ends up applying one and dropping the other (§18 rule 1).
   *
   * Order is deliberate and reads as two different questions:
   *   1. `guardServiceAdd` — SHOULD this be added at all? The listing is not in a city the plan
   *      names. Advisory: it never blocks, and when there is nothing to say it calls straight
   *      through.
   *   2. `shouldAskWhichEvent` — WHERE does it go? Asked only when there is a real choice (zero
   *      or one event ⇒ no question). Skipping it sends NO `userExperienceId` key at all, which
   *      is how the server is told the link was never in play — not a silent "no event".
   *
   * Nothing here decides WHICH event anything belongs to. The picker MARKS the events whose
   * occasion names this listing's `category_key` in its own `roles_needed` (ledger
   * `2026-09-04-which-event-hint`) — read from the server, decided in the pure module — and a
   * mark is not a choice: nothing is pre-selected and the confirm stays disabled until the
   * traveler picks a row. Anything the data cannot support is still simply not said (§13).
   *
   * Defined below `guardServiceAdd` because that reader needs `service`/`priceLabel`, which only
   * exist past the loading/error returns above.
   */
  const beginAdd = (kind: "service" | "room", proceed: boolean) => {
    if (!user) {
      // The plain add of the listing itself. A room, or an add that proceeds to checkout, keeps the sign-in door.
      if (signupMode === "waitlist" && kind === "service" && !proceed) void addForGuest();
      else openSignInModal();
      return;
    }
    // The open-plan list has not answered. Hold the click; the effect above re-enters this door.
    if (resolution.status === "pending" && !chosenTripId) {
      setHeldAdd({ kind, proceed });
      return;
    }
    // Signed in with no single target ⇒ ask which plan (RC-2). The pure decision is shared with
    // the Discover grid; auth has answered here (a user row exists), so it is never "wait".
    if (decideAddTarget({ targetTripId, signedIn: true, authLoading: false }) === "pick") {
      setPickForAdd({ kind, proceed });
      return;
    }
    const tripId = targetTripId;
    guardServiceAdd(() => {
      if (tripId && shouldAskWhichEvent(planEvents)) {
        setPendingAdd({ kind, proceed, tripId });
        return;
      }
      if (kind === "room") addRoomToCartMutation.mutate({ proceed, tripId });
      else addToCartMutation.mutate({ proceed, tripId });
    });
  };

  beginAddRef.current = beginAdd;

  const pickPlanForAdd = (plan: PickablePlan) => {
    const pending = pickForAdd;
    setPickForAdd(null);
    if (!pending) return;
    syncActiveTripToContext(plan);
    setResumeAdd({ ...pending, tripId: plan.id });
  };

  // "Start a new plan": the item rides the SAME body builder the add uses, and lands once the
  // finish has made the plan. A "Book now" intent becomes an add — the new plan's slip is where
  // it is checked out, and nothing is charged from here.
  const startNewPlanForAdd = () => {
    const pending = pickForAdd;
    setPickForAdd(null);
    if (!pending) return;
    startPlanThenAdd(pending.kind === "room" ? roomPlanItemBody({ proceed: false }) : servicePlanItemBody({ proceed: false }));
  };

  /** The picker's answer — an event id, or an EXPLICIT null for the implicit unnamed event. */
  const confirmPendingAdd = (userExperienceId: string | null) => {
    if (!pendingAdd) return;
    const { kind, proceed, tripId } = pendingAdd;
    if (kind === "room") addRoomToCartMutation.mutate({ proceed, userExperienceId, tripId });
    else addToCartMutation.mutate({ proceed, userExperienceId, tripId });
    setPendingAdd(null);
  };

  // Direct-Booking trust panel (mockup "custody-label"): every line is gated on a real
  // field — identity/business verification (public-verification), meeting point, and
  // transportProvided. A line whose backing field is absent is simply not rendered.
  const hasMeetingPoint = IN_PERSON_METHODS.has(service.deliveryMethod) && !!service.meetingPoint;
  const hasPickupAddress = IN_PERSON_METHODS.has(service.deliveryMethod) && !!service.pickupAddress;
  const hasTransportSignal = service.transportProvided === "yes" || service.transportProvided === "no";
  const hasAnyTrustLine =
    hasMeetingPoint ||
    hasPickupAddress ||
    hasTransportSignal;

  // T-REP (G5 #13) "Good to know" logistics — each line gated on its own real field, omitted
  // (never defaulted) when absent (§13). The formatting/derivation itself lives in the pure,
  // unit-tested `@/lib/service-good-to-know` module; this page only decides WHETHER to render.
  const partySizeText = formatPartySize(service.partySizeMin, service.partySizeMax);
  const seatingText = formatSeating(service.seating);
  const hasLeadTime = typeof service.leadTimeHours === "number" && service.leadTimeHours > 0;
  const hasChangeCutoff = typeof service.changeCutoffHours === "number" && service.changeCutoffHours > 0;
  const startWindowText = formatStartWindow(service.earliestStartTime, service.latestStartTime, service.serviceTimezone);
  // Lane M3: the weekly rhythm a provider authored on the availability grid — until this lane it
  // was owner-gated on both read and write, so no traveler could see it (gap #13).
  const weeklyPatternText = formatWeeklyPattern(service.availabilityPatterns, service.serviceTimezone);
  // Gap #13's last two rows. Blank is "never answered", not "nothing needed" — omitted, never
  // rendered as a claim the host did not make.
  const whatToBringText = (service.whatToBring ?? "").trim() || null;
  const accessNotesText = (service.accessNotes ?? "").trim() || null;
  const hasBuffer = typeof service.bufferMinutes === "number" && service.bufferMinutes > 0;
  const hasDurationMinutes = typeof service.durationMinutes === "number" && service.durationMinutes > 0;
  const hasNeighborhoods = Array.isArray(service.neighborhoods) && service.neighborhoods.length > 0;
  const transportProvisionText = formatTransportProvision(service.transportProvision);
  // Deposit terms are owner listing config, not a platform rate (§8/§18 do not apply — see
  // shared/schema.ts). The dollar preview mirrors resolveDepositPlan's own formula
  // (percentage-of-price or flat) for display only; checkout re-derives the real charge
  // server-side from the confirmed line total (§14) — this is not a second source of truth.
  const hasDeposit = hasDepositTerms(service);
  const depositPreview = resolveDepositPreview(service, fmtPrice, priceNum);
  const hasRevisions = typeof service.revisionsIncluded === "number" && service.revisionsIncluded > 0;
  // S8 (Gate G2): property check-in/out + house rules + amenities — same gate-on-a-real-field
  // posture as every other Good-to-know line above.
  const checkInOutText = formatCheckInOut(service.checkInTime, service.checkOutTime);
  const hasHouseRules = !!service.houseRules && service.houseRules.trim().length > 0;
  const showAmenities = hasAmenities(service.amenities);
  // S9 (docs/DECISIONS.md ledger row 102): response window / scope statement are PUBLIC
  // pre-purchase info for the two async methods (async_messaging/voice_notes) — absent ⇒
  // omitted (§13), never a guessed "we'll get back to you soon". joinLink is deliberately NOT
  // rendered here: it only ever exists on the CONFIRMED-booking surface (server-side reveal),
  // never on this public pre-purchase read at all.
  // A concierge listing states its reply window in CN-1's own line (below the price), not twice.
  const responseWindowText = service.serviceType === "concierge" ? null : formatResponseWindow(service.responseWindowHours);
  const scopeStatementText = (service.scopeStatement ?? "").trim() || null;
  const hasGoodToKnow =
    !!partySizeText || !!seatingText || (bookingShown && hasLeadTime) || hasChangeCutoff || !!startWindowText || !!weeklyPatternText || hasBuffer ||
    !!whatToBringText || !!accessNotesText ||
    hasDurationMinutes || hasNeighborhoods || !!transportProvisionText || hasDeposit ||
    !!checkInOutText || hasHouseRules || showAmenities ||
    !!responseWindowText || !!scopeStatementText;

  // Vacation mode (mockup §08/§06b): the listing stays visible while the owner is away —
  // only new-booking CTAs are disabled. Existing confirmed bookings are untouched (this is
  // a business-level flag, never a provider_services status change — CLAUDE.md §06b).
  const isAway = !!service.away;
  const awayTitle = service.away
    ? `This provider is away until ${format(new Date(service.away.until), "MMM d, yyyy")}`
    : undefined;

  // ── THE BUY CONTROLS (punchlist V-13; ruling 9 / lane L23) ────────────────────────────────
  // `buyAction` arrives RESOLVED on the payload — primary, any secondary, the ask steps, the
  // landing store and any refusal reason — and this page renders it. It decides nothing: which
  // verb applies is `resolveBuyAction`'s answer, taken server-side with the buyer read off the
  // SESSION (§14), and the mapping from a resolved kind onto this page's concrete controls lives
  // in the pure, unit-pinned `@/lib/service-buy-action`.
  //
  // THE LANDING IS OBEYED, NOT PRINTED. Row 11 lands on `booking_request`, which is why the
  // request control is NOT an add — it opens the provider conversation rail and writes nothing.
  // Rows 12/13 land on `checkout`, and this page's Book control does NOT go to a Stripe sheet:
  // it writes the plan/cart row and sends the traveler to the slip, where the item is routed to
  // checkout (LD 39 — the cart is the `ready_for_checkout` projection of the plan store). So the
  // landing is read for behaviour and deliberately never rendered as prose; printing "goes to
  // checkout" would be a §13 claim this page does not keep.
  //
  // VACATION MODE IS STILL THE PAGE'S OWN FACT. `buildListingBuyActions` is called with
  // `isLive: true` for every approved+active listing, so the descriptor cannot say "this provider
  // is away" — the `isAway` disabling below stays exactly as it was, on top of the descriptor.
  // Lane 2 (A-3 / A-28): in waitlist mode no book, request or hire control is drawn (`withoutBookingActions`).
  const buy = bookingShown ? serviceDetailBuyRender(service.buyAction) : withoutBookingActions(serviceDetailBuyRender(service.buyAction));
  // CN-1d-UI: the hire's facts. The name is the owner's first name off the listing-addressed verification
  // read; a plan qualifies only with chosen dates (`hireEligiblePlan`) and while it is not past.
  const isConcierge = service.serviceType === "concierge";
  const hireName = firstNameOf(providerVerification?.displayName);
  const hirePlans = (myTrips ?? []).filter((t: any) => isActivePlan(t, new Date()) && hireEligiblePlan(t));
  const hireNoPlan = !!user && Array.isArray(myTrips) && hirePlans.length === 0;
  const beginHire = () => {
    if (!user) {
      openSignInModal();
      return;
    }
    if (hireNoPlan || !hireName) return;
    setHireError(null);
    setHirePickOpen(true);
  };
  // THE TRUST PANEL'S PAYMENT CLAIM IS THE DESCRIPTOR'S TOO (ledger
  // `2026-09-14-direct-booking-panel-conditioned`, punchlist V-20). Until this lane the panel
  // below asserted "Payment is processed securely through Traveloure" on every listing, including
  // the request listings whose own note two lines above says nothing is charged. The heading and
  // the claim are decided ONCE, in `@/lib/service-buy-action`, off `buy.platformCharge` — the
  // descriptor's `landing.store === "checkout"` — so this page holds neither the condition nor the
  // copy and cannot drift back into promising a charge the resolver never routes.
  const trustPanel = serviceDetailTrustPanel(buy);
  // Which of the page's two plan writes an add control drives, and what blocks it. Unchanged
  // behaviour, lifted out of the old room/service button ternary so the descriptor — not the
  // product shape — decides WHICH controls exist, while the shape still decides what they write.
  const addKind: "service" | "room" = isRoom ? "room" : "service";
  const addPending = isRoom ? addRoomToCartMutation.isPending : addToCartMutation.isPending;
  const addBlocked = isAway || addPending || (isRoom && !roomStayAvailable);

  return (
    <Layout>
      <div className="min-h-screen bg-[var(--earn-ground)] pb-16" style={{ fontFamily: '"Inter", system-ui, sans-serif' }}>
        <div className="max-w-[1180px] mx-auto px-6 py-2">
          {/* Breadcrumb — continuity mock's crumb row. Two distinct elements carry the two
              pre-existing testids: an icon "back" affordance (button-back) and the text "Home"
              crumb (breadcrumb-home) — both still land on /discover, as before. */}
          <nav
            className="flex items-center flex-wrap gap-[7px] pt-5 pb-5 text-[color:var(--earn-muted)] text-[12px]"
            aria-label="Breadcrumb"
          >
            <Link
              href="/discover"
              aria-label="Back to services"
              data-testid="button-back"
              className="inline-flex items-center justify-center w-7 h-7 rounded-[8px] border border-[color:var(--earn-border)] bg-white text-[color:var(--earn-muted)] hover:text-[color:var(--earn-coral-ink)] hover:border-[color:var(--earn-coral-border)] transition-colors mr-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link href="/discover" className="hover:text-[color:var(--earn-coral-ink)] transition-colors" data-testid="breadcrumb-home">
              Home
            </Link>
            {providerVerification?.handle && (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  href={`/s/${providerVerification.handle}`}
                  className="hover:text-[color:var(--earn-coral-ink)] transition-colors"
                  data-testid="breadcrumb-storefront"
                >
                  @{providerVerification.handle}
                </Link>
              </>
            )}
            <span aria-hidden="true">/</span>
            <strong className="min-w-0 max-w-full break-words [overflow-wrap:anywhere] text-[color:var(--earn-navy)] font-semibold" data-testid="breadcrumb-service-name">
              {service.serviceName}
            </strong>
          </nav>

          {/* Hero — two-panel: real cover image, or an honest abstract placeholder when none
              exists (§13 — never a stock/fabricated photo), beside the title/kicker/badges/meta
              note. Mirrors the ratified continuity mock's hero anatomy. */}
          {/* No-photo listing (ledger `2026-11-30-listing-no-photo`): with no cover image the gradient panel was an empty
              half of the hero. Drop it whole and let the title block span the full width — the panel is the PHOTO's
              half, not a decoration. */}
          <section
            className={`grid ${service.serviceImage ? "lg:grid-cols-[minmax(0,1.32fr)_minmax(275px,0.68fr)]" : "grid-cols-1"} min-h-[220px] lg:min-h-[292px] border border-[color:var(--earn-border)] rounded-2xl overflow-hidden bg-[var(--earn-teal-wash)] shadow-[0_10px_28px_rgba(25,55,82,0.05)]`}
            aria-label="Service overview"
            data-testid="service-hero"
          >
            {service.serviceImage ? (
              <div className="relative bg-[var(--earn-teal-wash)]" data-testid="img-hero">
                <img
                  src={service.serviceImage}
                  alt={service.serviceName}
                  className="w-full h-full min-h-[220px] max-h-[420px] object-cover"
                />
              </div>
            ) : null}
            <div className={`flex flex-col justify-center px-6 py-7 lg:px-8 bg-[var(--earn-gold-wash)] ${service.serviceImage ? "border-t lg:border-t-0 lg:border-l" : ""} border-black/[0.08]`}>
              {(service.deliveryMethod || displayLocation) && (
                <span className="text-[color:var(--earn-coral-ink)] text-[10px] font-bold tracking-[0.1em] uppercase mb-2.5">
                  {[service.deliveryMethod?.replace(/_/g, " "), displayLocation].filter(Boolean).join(" · ")}
                </span>
              )}
              <h1
                className="break-words [overflow-wrap:anywhere] text-[color:var(--earn-navy)] font-semibold text-[26px] lg:text-[38px] leading-[1.06] tracking-[-0.04em]"
                style={{ fontFamily: TITLE_FONT }}
                data-testid="text-service-name"
              >
                {service.serviceName}
              </h1>
              {service.translation?.status === "fallback" && (
                <Badge
                  variant="outline"
                  className="mt-2 text-xs font-normal w-fit"
                  title={t(
                    (service.translation.sourceLocale ?? "en") === "ja"
                      ? "contentTranslation.shownInJapaneseHint"
                      : "contentTranslation.shownInEnglishHint",
                  )}
                  data-testid="badge-shown-in-english"
                >
                  <Languages className="w-3 h-3 mr-1" />
                  {t(
                    (service.translation.sourceLocale ?? "en") === "ja"
                      ? "contentTranslation.shownInJapanese"
                      : "contentTranslation.shownInEnglish",
                  )}
                </Badge>
              )}
              {service.shortDescription && (
                <p className="mt-3.5 text-[color:var(--earn-muted)] text-[13px] leading-[1.5]">{service.shortDescription}</p>
              )}
              <div className="flex items-center gap-[13px] flex-wrap mt-3.5 text-[color:var(--earn-muted)] text-[12px]">
                {displayLocation && (
                  <span className="inline-flex items-center gap-[5px]" data-testid="text-location">
                    <MapPin className="w-3.5 h-3.5" /> {displayLocation}
                  </span>
                )}
                {ratingVisible ? (
                  <span className="inline-flex items-center gap-[5px] text-[color:var(--earn-gold-ink)] font-bold" data-testid="text-rating">
                    <Star className="w-3.5 h-3.5" fill="currentColor" />
                    {`${rating.toFixed(1)} (${service.reviewCount} reviews)`}
                  </span>
                ) : null}
              </div>
              {service.away && (
                <span
                  className="inline-flex items-center gap-1.5 mt-3 w-fit rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 text-[11px] font-medium"
                  data-testid="badge-service-away"
                >
                  Away — back {format(new Date(service.away.until), "MMM d")}
                </span>
              )}
              {isRoom && service.property && (
                <Link
                  href={`/services/${service.property.id}`}
                  className="inline-flex items-center gap-1 text-[12px] text-[color:var(--earn-teal-ink)] hover:underline mt-3 w-fit font-medium"
                  data-testid="link-room-property"
                >
                  <BedDouble className="w-3.5 h-3.5" />
                  Part of {service.property.serviceName}
                </Link>
              )}
            </div>
          </section>

          {/* Gallery — every collected photo beyond the cover, distinct from the hero above.
              No lightbox/carousel — a plain thumbnail strip (unchanged scope from before). */}
          {Array.isArray(service.galleryImages) && service.galleryImages.length > 0 && (
            <div className="mt-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2" data-testid="section-gallery">
              {service.galleryImages.map((url, idx) => (
                <div
                  key={idx}
                  className="rounded-[10px] overflow-hidden border border-[color:var(--earn-border)] aspect-square"
                  data-testid={`img-gallery-${idx}`}
                >
                  <img src={url} alt={`${service.serviceName} photo ${idx + 1}`} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}

          {/* Two-column continuity layout: flexible content column + a fixed-width sticky
              booking sidebar — the continuity design's booking hierarchy. Link-landing polish
              (mockup §08) keeps the booking panel first on narrow/mobile viewports via `order`. */}
          <div className="grid lg:grid-cols-[minmax(0,1fr)_355px] gap-6 mt-6 items-start">
            <div className="order-2 lg:order-1 grid gap-4">
              <DetailCard>
                <SectionHeading>About this service</SectionHeading>
                <p className="text-[color:var(--earn-ink)] text-[13px] leading-[1.65] max-w-[680px]" data-testid="text-description">
                  {service.description || service.shortDescription || "No description available"}
                </p>
                {(service.deliveryTimeframe ||
                  service.deliveryMethod ||
                  (Array.isArray(service.deliveryLanguages) && service.deliveryLanguages.length > 0)) && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-[10px] mt-5">
                    {service.deliveryTimeframe && <Fact label="duration" value={service.deliveryTimeframe} />}
                    {service.deliveryMethod && (
                      <Fact label="delivery" value={service.deliveryMethod.replace(/_/g, " ")} />
                    )}
                    {Array.isArray(service.deliveryLanguages) && service.deliveryLanguages.length > 0 && (
                      <Fact
                        label="languages"
                        value={service.deliveryLanguages.join(", ")}
                        testId="text-delivery-languages"
                      />
                    )}
                  </div>
                )}
              </DetailCard>

              {/* T-REP (G5 #13): "Good to know" — every logistics line is gated on a real field;
                  an absent value omits the row rather than guessing (§13). */}
              {hasGoodToKnow && (
                <DetailCard data-testid="card-good-to-know">
                  <SectionHeading>Good to know</SectionHeading>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-[22px] gap-y-[14px] list-none p-0 m-0">
                    {partySizeText && (
                      <GoodToKnowRow icon={Users} testId="text-party-size">
                        Party size: {partySizeText}
                      </GoodToKnowRow>
                    )}
                    {seatingText && (
                      <GoodToKnowRow icon={Users} testId="text-seating">
                        Seating: {seatingText}
                      </GoodToKnowRow>
                    )}
                    {weeklyPatternText && (
                      <GoodToKnowRow icon={Calendar} testId="text-weekly-pattern">
                        Runs {weeklyPatternText}
                      </GoodToKnowRow>
                    )}
                    {startWindowText && (
                      <GoodToKnowRow icon={Calendar} testId="text-start-window">
                        {startWindowText}
                      </GoodToKnowRow>
                    )}
                    {bookingShown && hasLeadTime && (
                      <GoodToKnowRow icon={Clock} testId="text-lead-time">
                        Book at least {formatHours(service.leadTimeHours!)} ahead
                      </GoodToKnowRow>
                    )}
                    {hasChangeCutoff && (
                      <GoodToKnowRow icon={Clock} testId="text-change-cutoff">
                        Changes accepted up to {formatHours(service.changeCutoffHours!)} before the start
                      </GoodToKnowRow>
                    )}
                    {hasDurationMinutes && (
                      <GoodToKnowRow icon={Clock} testId="text-duration-minutes">
                        Duration: {formatMinutes(service.durationMinutes!)}
                      </GoodToKnowRow>
                    )}
                    {hasBuffer && (
                      <GoodToKnowRow icon={Clock} testId="text-buffer-minutes">
                        {formatMinutes(service.bufferMinutes!)} kept free around each booking
                      </GoodToKnowRow>
                    )}
                    {whatToBringText && (
                      <GoodToKnowRow icon={Users} testId="text-what-to-bring">
                        Bring: {whatToBringText}
                      </GoodToKnowRow>
                    )}
                    {accessNotesText && (
                      <GoodToKnowRow icon={Info} testId="text-access-notes">
                        Access: {accessNotesText}
                        <span className="block text-[11px] text-[color:var(--earn-muted)] mt-0.5">
                          Shown in the host&apos;s own words. No accessibility standard is claimed on their behalf.
                        </span>
                      </GoodToKnowRow>
                    )}
                    {transportProvisionText && (
                      <GoodToKnowRow icon={Car} testId="text-transport-provision">
                        {transportProvisionText}
                      </GoodToKnowRow>
                    )}
                    {hasNeighborhoods && (
                      <GoodToKnowRow icon={MapPin} testId="text-neighborhoods">
                        Serves: {service.neighborhoods!.map((n) => n.name).join(", ")}
                      </GoodToKnowRow>
                    )}
                    {hasDeposit && (
                      <GoodToKnowRow icon={DollarSign} testId="text-deposit-terms">
                        {depositPreview ?? "Deposit required — details at checkout"}
                      </GoodToKnowRow>
                    )}
                    {checkInOutText && (
                      <GoodToKnowRow icon={Clock} testId="text-check-in-out">
                        {checkInOutText}
                      </GoodToKnowRow>
                    )}
                    {typeof service.minStayNights === "number" && service.minStayNights >= 1 && (
                      <GoodToKnowRow icon={Clock} testId="text-min-stay">
                        Minimum stay: {service.minStayNights} night{service.minStayNights === 1 ? "" : "s"}
                      </GoodToKnowRow>
                    )}
                    {responseWindowText && (
                      <GoodToKnowRow icon={MessageSquare} testId="text-response-window">
                        {responseWindowText}
                      </GoodToKnowRow>
                    )}
                    {scopeStatementText && (
                      <GoodToKnowRow icon={MessageSquare} testId="text-scope-statement">
                        {scopeStatementText}
                      </GoodToKnowRow>
                    )}
                  </ul>
                  {hasHouseRules && (
                    <div className="mt-4 pt-4 border-t border-[color:var(--earn-border)]" data-testid="text-house-rules">
                      <p className="text-[12.5px] font-semibold text-[color:var(--earn-navy)] mb-1">House rules</p>
                      <p className="text-[12.5px] text-[color:var(--earn-muted)] whitespace-pre-line leading-[1.5]">{service.houseRules}</p>
                    </div>
                  )}
                  {showAmenities && (
                    <div className="mt-4 pt-4 border-t border-[color:var(--earn-border)]" data-testid="list-amenities">
                      <p className="text-[12.5px] font-semibold text-[color:var(--earn-navy)] mb-2">Amenities</p>
                      <div className="flex flex-wrap gap-1.5">
                        {service.amenities!.map((a) => (
                          <span
                            key={a}
                            className="inline-flex items-center rounded-full bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)] text-[11px] font-medium px-2.5 py-1"
                            data-testid={`badge-amenity-${a}`}
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </DetailCard>
              )}

              {/* Ruling 22(c): Location & route — renders ONLY when the service has real
                  location facts. Map draws located stops only; the connector is stop order, not
                  travel routing — the map component itself says so. */}
              {(() => {
                const servicePin = parseLatLng(service.latitude, service.longitude);
                const coverageMode = service.pickupCoverageMode ?? null;
                const routeStops = coverageMode === "radius" ? [] : (service.routePoints ?? []);
                const rawRadiusKm = Number(service.serviceRadius);
                const radiusKm = coverageMode === "route" ? NaN : rawRadiusKm;
                if (!servicePin && routeStops.length === 0) return null;
                const locatedStops = routeStops.filter((s) => parseLatLng(s.latitude, s.longitude) !== null);
                const isApproximate = service.locationApproximate === true;
                return (
                  <DetailCard data-testid="card-location-route">
                    <div className="flex items-center gap-2 flex-wrap">
                      <SectionHeading>Location &amp; route</SectionHeading>
                      {isApproximate && (
                        <span
                          className="text-[10px] font-normal border border-[color:var(--earn-border)] rounded-full px-2 py-0.5 text-[color:var(--earn-muted)] -mt-3"
                          data-testid="badge-approximate-location"
                        >
                          Approximate area
                        </span>
                      )}
                    </div>
                    {isApproximate && (
                      <p className="text-[11px] text-[color:var(--earn-muted)] mb-3" data-testid="text-approximate-location-note">
                        The exact address is shared after booking. This circle shows the general neighborhood only.
                      </p>
                    )}
                    <div className="rounded-[10px] overflow-hidden border border-[color:var(--earn-border)]">
                      <ServiceLocationMap
                        pin={servicePin}
                        pinLabel={isApproximate ? "Approximate area" : (service.meetingPoint || service.serviceName)}
                        radiusKm={isApproximate ? 0.5 : (Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : null)}
                        stops={routeStops.map((s) => {
                          const p = parseLatLng(s.latitude, s.longitude);
                          return { id: s.id, position: s.position, name: s.name, lat: p?.lat ?? null, lng: p?.lng ?? null };
                        })}
                        height={280}
                        testIdPrefix="service-detail-map"
                      />
                    </div>
                    {routeStops.length > 0 && (
                      <div className="mt-4">
                        <p className="text-[12.5px] font-semibold text-[color:var(--earn-navy)] mb-2" data-testid="text-route-summary">
                          Route — {stopsPlaced(locatedStops.length, routeStops.length)}
                        </p>
                        <ol className="space-y-[7px]">
                          {routeStops
                            .slice()
                            .sort((a, b) => a.position - b.position)
                            .map((s) => (
                              <li
                                key={s.id}
                                className="flex items-center gap-2 text-[12.5px]"
                                data-testid={`route-stop-${s.position}`}
                              >
                                <span className="w-5 h-5 rounded-full bg-[var(--earn-coral-ink)] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                  {s.position}
                                </span>
                                <span className="text-[color:var(--earn-muted)]">{s.name}</span>
                                {parseLatLng(s.latitude, s.longitude) === null && (
                                  <span className="text-[10px] border border-[color:var(--earn-border)] rounded-full px-1.5 py-0.5 text-[color:var(--earn-muted)]">
                                    not on map
                                  </span>
                                )}
                              </li>
                            ))}
                        </ol>
                      </div>
                    )}
                    {(service.meetingPoint || service.pickupAddress || service.dropOffPoint) && (
                      <div className="mt-4 space-y-1 text-[12px] text-[color:var(--earn-muted)]">
                        {service.meetingPoint && (
                          <p data-testid="text-map-meeting-point">
                            <span className="font-semibold text-[color:var(--earn-navy)]">Meet:</span> {service.meetingPoint}
                          </p>
                        )}
                        {service.pickupAddress && (
                          <p data-testid="text-map-pickup">
                            <span className="font-semibold text-[color:var(--earn-navy)]">Pickup:</span> {service.pickupAddress}
                          </p>
                        )}
                        {service.dropOffPoint && (
                          <p data-testid="text-map-dropoff">
                            <span className="font-semibold text-[color:var(--earn-navy)]">Drop-off:</span> {service.dropOffPoint}
                          </p>
                        )}
                      </div>
                    )}
                  </DetailCard>
                );
              })()}

              {hasTiers && (
                <DetailCard data-testid="card-pricing-tiers">
                  <SectionHeading>Pricing Tiers</SectionHeading>
                  <div className="divide-y divide-[color:var(--earn-border)]">
                    {service.pricingTiers!.map((tier, idx) => (
                      <div
                        key={idx}
                        className="py-3 flex items-start justify-between gap-4"
                        data-testid={`pricing-tier-${idx}`}
                      >
                        <div className="flex-1">
                          <p className="font-medium text-[color:var(--earn-navy)] text-[13px]">{tier.label}</p>
                          {tier.description && <p className="text-[12px] text-[color:var(--earn-muted)] mt-0.5">{tier.description}</p>}
                        </div>
                        <p className="font-semibold text-[16px] text-[color:var(--earn-navy)] shrink-0">
                          {fmtPrice(Number(tier.price))}
                        </p>
                      </div>
                    ))}
                  </div>
                </DetailCard>
              )}

              {((service.whatIncluded && service.whatIncluded.length > 0) || hasRevisions || service.includesExpertNotes) && (
                <DetailCard>
                  <SectionHeading>What&apos;s Included</SectionHeading>
                  <ul className="space-y-2">
                    {service.whatIncluded?.map((item, index) => (
                      <li key={index} className="flex items-start gap-2 text-[12.5px] text-[color:var(--earn-ink)]">
                        <CheckCircle className="w-4 h-4 text-[color:var(--earn-coral-ink)] mt-0.5 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                    {hasRevisions && (
                      <li className="flex items-start gap-2 text-[12.5px] text-[color:var(--earn-ink)]" data-testid="text-revisions-included">
                        <CheckCircle className="w-4 h-4 text-[color:var(--earn-coral-ink)] mt-0.5 shrink-0" />
                        <span>
                          {service.revisionsIncluded} revision{service.revisionsIncluded === 1 ? "" : "s"} included
                        </span>
                      </li>
                    )}
                    {service.includesExpertNotes && (
                      <li
                        className="flex items-start gap-2 text-[12.5px] text-[color:var(--earn-ink)]"
                        data-testid="text-includes-expert-notes"
                      >
                        <CheckCircle className="w-4 h-4 text-[color:var(--earn-coral-ink)] mt-0.5 shrink-0" />
                        <span>Includes personalized expert notes</span>
                      </li>
                    )}
                  </ul>
                </DetailCard>
              )}

              {/* S10 (Gate G4): components of this bundle. */}
              {Array.isArray(service.bundleComponents) && service.bundleComponents.length > 0 && (
                <DetailCard data-testid="card-bundle-components">
                  <div className="flex items-center gap-2">
                    <Package className="w-5 h-5 text-[color:var(--earn-teal-ink)]" />
                    <SectionHeading>What&apos;s inside this bundle</SectionHeading>
                  </div>
                  <p className="text-[11px] text-[color:var(--earn-muted)] mb-3">
                    This is one bundle price — it&apos;s not a sum of these components&apos; individual prices.
                  </p>
                  <div className="divide-y divide-[color:var(--earn-border)]">
                    {service.bundleComponents.map((component, index) => {
                      const href = bundleComponentHref(component);
                      const methodLabel = bundleComponentMethodLabel(component);
                      const key = component.available ? component.id : `unavailable-${index}`;
                      const body = (
                        <div className="flex items-start gap-3 py-3">
                          {component.available && component.serviceImage && (
                            <img
                              src={component.serviceImage}
                              alt=""
                              className="w-14 h-14 rounded-[8px] object-cover shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p
                                className={`font-medium text-[13px] ${component.available ? "text-[color:var(--earn-navy)]" : "text-[color:var(--earn-muted)]"}`}
                              >
                                {component.serviceName}
                              </p>
                              {methodLabel && (
                                <span className="text-[10px] border border-[color:var(--earn-border)] rounded-full px-2 py-0.5 text-[color:var(--earn-muted)] capitalize">
                                  {methodLabel}
                                </span>
                              )}
                            </div>
                            {component.available && component.shortDescription && (
                              <p className="text-[12px] text-[color:var(--earn-muted)] mt-0.5">{component.shortDescription}</p>
                            )}
                            {!component.available && (
                              <p className="text-[12px] text-[color:var(--earn-muted)] mt-0.5">Currently unavailable</p>
                            )}
                          </div>
                        </div>
                      );
                      return href ? (
                        <Link
                          key={key}
                          href={href}
                          data-testid={`bundle-component-${component.available ? component.id : index}`}
                          className="block hover:bg-[var(--earn-ground)] rounded-md px-2 -mx-2 transition-colors"
                        >
                          {body}
                        </Link>
                      ) : (
                        <div key={key} data-testid={`bundle-component-unavailable-${index}`} className="px-2 -mx-2">
                          {body}
                        </div>
                      );
                    })}
                  </div>
                </DetailCard>
              )}

              {/* §17 Product Builder — PROPERTY rung: this property's room types. */}
              {service.productShape === "property" && Array.isArray(service.rooms) && service.rooms.length > 0 && (
                <DetailCard data-testid="card-property-rooms">
                  <div className="flex items-center gap-2">
                    <BedDouble className="w-5 h-5 text-[color:var(--earn-teal-ink)]" />
                    <SectionHeading>Rooms</SectionHeading>
                  </div>
                  <div className="divide-y divide-[color:var(--earn-border)]">
                    {service.rooms.map((room) => (
                      <Link
                        key={room.id}
                        href={`/services/${room.id}`}
                        data-testid={`property-room-${room.id}`}
                        className="flex items-center justify-between gap-3 py-3 hover:bg-[var(--earn-ground)] rounded-md px-2 -mx-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[13px] text-[color:var(--earn-navy)] truncate">{room.serviceName}</p>
                          {room.shortDescription && (
                            <p className="text-[12px] text-[color:var(--earn-muted)] mt-0.5 truncate">{room.shortDescription}</p>
                          )}
                        </div>
                        <p className="font-semibold shrink-0 whitespace-nowrap text-[13px] text-[color:var(--earn-navy)]">
                          From {fmtPrice(Number(room.price))}{" "}
                          <span className="font-normal text-[color:var(--earn-muted)] text-[11px]">/ night</span>
                        </p>
                      </Link>
                    ))}
                  </div>
                </DetailCard>
              )}

              {/* MP-2 return path — "show me everything this seller offers".
                  The handle comes only from public verification; an unclaimed seller
                  gets no dead or guessed storefront link. */}
              {providerVerification?.handle && (
                <DetailCard data-testid="link-service-storefront-card" className="py-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p
                        className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--earn-coral-ink)]"
                        style={{ fontFamily: "Geist Mono, ui-monospace, monospace" }}
                      >
                        More from this seller
                      </p>
                      <p className="mt-1 text-[13px] leading-snug text-[color:var(--earn-muted)]">
                        See the other services and trip plans from @{providerVerification.handle}.
                      </p>
                    </div>
                    <Link
                      href={`/s/${providerVerification.handle}`}
                      className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--earn-navy)] px-4 py-2 text-[12px] font-bold text-white transition-colors hover:bg-[var(--earn-teal-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--earn-teal-ink)] focus-visible:ring-offset-2"
                      data-testid="link-service-storefront"
                    >
                      Open storefront
                    </Link>
                  </div>
                </DetailCard>
              )}

              <DetailCard>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <SectionHeading>Reviews</SectionHeading>
                  {ratingVisible && (
                    <div className="flex items-center gap-1 text-[13px] font-normal text-[color:var(--earn-gold-ink)] -mt-3">
                      <Star className="w-4 h-4" fill="currentColor" />
                      <span>{rating.toFixed(1)}</span>
                      <span className="text-[color:var(--earn-muted)]">({service.reviewCount})</span>
                    </div>
                  )}
                </div>
                {reviewsLoading ? (
                  <div className="space-y-4">
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-20 w-full" />
                  </div>
                ) : !reviews || reviews.length === 0 ? (
                  <p className="text-[color:var(--earn-muted)] text-[13px] text-center py-8">
                    No reviews yet. Be the first to review this service!
                  </p>
                ) : (
                  <div className="grid gap-4">
                    {reviews.map((review) => (
                      <ReviewCard key={review.id} review={review} serviceId={id!} />
                    ))}
                  </div>
                )}
              </DetailCard>
            </div>

            {/* Book Now panel — the continuity design's booking hierarchy: price, CTAs, the
                Direct-Booking trust panel, the availability/slot picker, cancellation policy,
                and the fee disclosure — all in one sticky sidebar column.
                `id="book"` is the landing target for a storefront card's "Book a session" /
                "Request a session" / "Request a quote" button (ledger
                `2026-09-25-storefront-booking-actions`, item 4) — both `#book` and `#quote`
                point here, since it is the one panel that holds whichever buy control the
                resolver actually rendered; the scroll-and-focus effect below decides which
                control to focus, never which one to render (that stays the resolver's). */}
            <div className="order-1 lg:order-2" id="book">
              <DetailCard className="lg:sticky lg:top-4">
                {/* F-2 trip handoff. The slip's CTA promised "for this trip"; say plainly what
                    that means HERE, at the booking CTAs, rather than letting the traveler find out
                    on the cart. Deliberately claims only what the code does: the cart row is scoped
                    to this trip (cart_items.trip_id) and the booking is logged onto it at checkout
                    (service_bookings.trip_id = the cart row's trip). It does NOT claim the service
                    appears on the plan's day list before checkout — it doesn't (§13). */}
                {quoteTripId && (
                  <div
                    className="mb-[17px] rounded-[8px] border border-[color:var(--earn-border)] bg-[var(--earn-chip)] px-3 py-2.5 text-[11.5px] leading-snug text-[color:var(--earn-ink)]"
                    data-testid="banner-trip-handoff"
                  >
                    <span className="font-semibold">Booking for your trip.</span> This goes into your
                    cart scoped to the trip you came from, and the booking is logged onto that trip
                    when you check out.{" "}
                    <Link
                      href={`/plans/${quoteTripId}`}
                      className="underline font-medium"
                      data-testid="link-back-to-plan"
                    >
                      Back to your plan
                    </Link>
                  </div>
                )}
                <div className="flex items-baseline gap-[7px] flex-wrap border-b border-[color:var(--earn-border)] pb-[17px]">
                  <strong
                    className="text-[color:var(--earn-navy)] text-[30px] leading-none"
                    style={{ fontFamily: TITLE_FONT }}
                    data-testid="text-price"
                  >
                    {priceLabel}
                  </strong>
                  <span className="text-[color:var(--earn-muted)] text-[11px]">{priceSubLabel}</span>
                  {(service.bookingsCount ?? 0) > 0 && (
                    <span
                      className="w-full text-[color:var(--earn-muted)] text-[10px] flex items-center gap-1"
                      data-testid="text-bookings-count"
                    >
                      <Users className="w-3 h-3" />
                      {service.bookingsCount} booking{service.bookingsCount !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>

                {/* ── THE BUY CONTROLS ARE THE RESOLVER'S, NOT THIS PAGE'S ────────────────────
                    Punchlist V-13 (ledger `2026-09-13-service-detail-buy-action`; ruling 9). Until
                    this lane these three buttons were FIXED: every archetype got "Book on
                    Traveloure", "Add to Cart" and "Contact Provider" whatever the listing was, so a
                    custom-quote listing with a NULL price was invited to press a Book the server
                    refuses, and an `instant` listing with no published calendar was offered a Book
                    that row 11 rules a REQUEST. Each control below now renders ONLY when the
                    shipped descriptor names its kind, and its words are the descriptor's label. The
                    page keeps no verb of its own. */}
                {isConcierge && (
                  <div className="pt-[17px]">
                    <ConciergeListingDetails
                      tasks={service.conciergeTasks}
                      responseWindowHours={service.responseWindowHours}
                      expertName={hireName}
                    />
                  </div>
                )}
                <div className="grid gap-2 py-[17px]">
                  {buy.hire && (
                    // CN-1d-UI: the one primary control keeps the `button-book-now` test id in every mode.
                    // With no plan that has chosen dates it stays visible and does nothing, and says why (H1).
                    <>
                      <Button
                        className="w-full min-h-[42px] rounded-[8px] bg-[var(--earn-coral-ink)] hover:bg-[var(--earn-coral-ink)]/90 border border-[color:var(--earn-coral-ink)] text-white font-bold text-[12px] shadow-[0_5px_13px_rgba(243,77,110,0.2)]"
                        onClick={beginHire}
                        disabled={isAway || hireMutation.isPending || (!!user && !hireName)}
                        aria-disabled={hireNoPlan || undefined}
                        title={awayTitle}
                        data-testid="button-book-now"
                      >
                        {buy.hire.label}
                      </Button>
                      {hireNoPlan && hireName && (
                        <p className="text-[11px] leading-[1.5] text-[color:var(--earn-muted)]" data-testid="text-concierge-no-eligible-plan">
                          {noEligiblePlanLine(hireName)}
                        </p>
                      )}
                    </>
                  )}
                  {buy.book && (
                    <Button
                      className="w-full min-h-[42px] rounded-[8px] bg-[var(--earn-coral-ink)] hover:bg-[var(--earn-coral-ink)]/90 border border-[color:var(--earn-coral-ink)] text-white font-bold text-[12px] shadow-[0_5px_13px_rgba(243,77,110,0.2)]"
                      onClick={() => beginAdd(addKind, true)}
                      disabled={addBlocked}
                      title={awayTitle}
                      data-testid="button-book-now"
                    >
                      {addPending ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Booking...
                        </>
                      ) : (
                        <>
                          <BookOpen className="w-4 h-4 mr-2" />
                          {buy.book.label}
                        </>
                      )}
                    </Button>
                  )}

                  {buy.request && (
                    // Row 11's landing is `booking_request` — and as of ledger
                    // `2026-09-15-d28-d31-service-quotes` (punchlist D-30) that store EXISTS: a
                    // `service_quotes` row in `requested` state, created by
                    // `POST /api/services/:id/quote-requests`, which mints NO booking, NO cart line
                    // and NO charge. The provider answers it with an amount and an expiry; only the
                    // traveler's later ACCEPT mints a booking, priced off the quote (§14). The words
                    // still live in the LD 40 conversation the page opens with `{ serviceId }`,
                    // beside the record — so a signed-in traveler's press does BOTH, and the
                    // sentence below says exactly what is created and what is not (§13). A
                    // signed-out press goes through `askExpert`'s own sign-in gate and creates
                    // nothing until they are back.
                    <Button
                      className="w-full min-h-[42px] rounded-[8px] bg-[var(--earn-coral-ink)] hover:bg-[var(--earn-coral-ink)]/90 border border-[color:var(--earn-coral-ink)] text-white font-bold text-[12px] shadow-[0_5px_13px_rgba(243,77,110,0.2)]"
                      onClick={() => {
                        if (user) {
                          requestQuoteMutation.mutate(undefined, {
                            onSuccess: (r) =>
                              toast({
                                title: r.created ? "Quote requested" : "Quote request already open",
                                description:
                                  "The provider will answer with a price and how long it stands. Nothing is booked or charged until you accept.",
                              }),
                            onError: (err: unknown) =>
                              toast({
                                title: "Quote request not recorded",
                                description: err instanceof Error ? err.message : "The request could not be saved.",
                                variant: "destructive",
                              }),
                          });
                        }
                        askExpert({
                          serviceId: service.id,
                          subject: service.serviceName,
                          returnTo: `/services/${service.id}`,
                          fallbackName: providerVerification?.displayName ?? null,
                        });
                      }}
                      disabled={isAway || requestQuoteMutation.isPending}
                      title={awayTitle}
                      data-testid="button-request-to-book"
                    >
                      <MessageSquare className="w-4 h-4 mr-2" />
                      {buy.request.label}
                    </Button>
                  )}

                  {buy.add && (
                    <Button
                      variant="outline"
                      className="w-full min-h-[42px] rounded-[8px] bg-[var(--earn-navy)] hover:bg-[var(--earn-navy)]/90 border border-[color:var(--earn-navy)] text-white font-bold text-[12px]"
                      onClick={() => beginAdd(addKind, false)}
                      disabled={addBlocked}
                      title={awayTitle}
                      data-testid="button-add-to-cart"
                    >
                      <ShoppingCart className="w-4 h-4 mr-2" />
                      {/* The label is the descriptor's. `addLabel(!!targetTripId)` used to author
                          it here; ruling 9 makes the resolver the one author, and it already knows
                          the buyer's principal — a guest's add still lands in the guest cart, the
                          sanctioned fallback until G2 (LD 39, where the cart IS the plan store's
                          `ready_for_checkout` projection). */}
                      {buy.add.label}
                    </Button>
                  )}

                  {/* §13 — A REFUSAL IS A SENTENCE, NEVER A GREYED-OUT BUTTON. The text is the
                      page's wording of the resolver's OWN `refusal.reason`, keyed on that union so
                      a rename fails to compile rather than leaving stale copy behind. */}
                  {buy.refusal && (
                    <p
                      className="text-[11px] leading-[1.5] text-[color:var(--earn-muted)] rounded-[8px] border border-[color:var(--earn-border)] bg-[var(--earn-chip)] px-3 py-2.5"
                      data-testid="text-buy-refusal"
                    >
                      {buy.refusal}
                    </p>
                  )}

                  {/* What a request actually does here, said out loud rather than implied by the
                      verb. Rendered only beside the request control it describes. */}
                  {buy.request && (
                    <p
                      className="text-[11px] leading-[1.5] text-[color:var(--earn-muted)]"
                      data-testid="text-buy-request-note"
                    >
                      A request creates a quote request on this listing — the provider answers with
                      a price and how long it stands — and opens a message with them about dates.
                      Nothing is booked and nothing is charged until you accept a quote.
                    </p>
                  )}

                  {/* The descriptor's `ask` steps — but only the ones this page actually performs.
                      `which_plan` and `party` have no surface here and are declared as such in
                      `@/lib/service-buy-action`, so they are never printed as a question the
                      traveler will be asked (§13). */}
                  {!buy.noBuyControl && buy.asks.length > 0 && (
                    <p
                      className="text-[11px] leading-[1.5] text-[color:var(--earn-muted)]"
                      data-testid="text-buy-ask"
                    >
                      Before this is booked: {buy.asks.map((a) => a.label).join(" · ")}
                    </p>
                  )}

                  {/* CONTACT IS NOT A BUY BUTTON, so ruling 9 does not author it and V-13 did not
                      move it. It is the LD 40 contact rail — `{ serviceId }` as the address, the
                      recipient resolved server-side — and it renders unconditionally, as it always
                      has. Where the descriptor names `message` in either slot (rows 1, 10 and the
                      §13 fallback row 14), `buy.namesMessage` is true and THIS control is that
                      rendering; a second message button beside it would be two affordances for one
                      rail. Its label stays the page's, because a contact label is not a buy label. */}
                  <Button
                    variant="ghost"
                    className="w-full min-h-[42px] rounded-[8px] border border-[color:var(--earn-border)] bg-white hover:bg-[var(--earn-ground)] text-[color:var(--earn-navy)] font-bold text-[12px]"
                    disabled={!providerVerification?.displayName}
                    onClick={() =>
                      askExpert({
                        // Locked Decision 40 (lane 3): the LISTING is the address. The server
                        // resolves the approved listing's owner itself — this CTA no longer reads
                        // `service.userId`, which lane 2 removed from the public payload.
                        serviceId: service.id,
                        subject: service.serviceName,
                        returnTo: `/services/${service.id}`,
                        fallbackName: providerVerification?.displayName ?? null,
                      })
                    }
                    data-testid="button-contact-provider"
                  >
                    <MessageSquare className="w-4 h-4 mr-2" />
                    Contact Provider
                  </Button>
                </div>

                {/* Trust panel — the payment claim is CONDITIONED on the resolved buy action.
                    The verification lines below it are true of any listing, so the panel itself
                    survives a request listing that has one; what does NOT survive is the claim.
                    With no claim and no line there is nothing left to say, so the panel is omitted
                    entirely rather than drawn as an empty box (§13). The testid stays on the
                    container so the panel is still addressable wherever it renders. */}
                {(trustPanel.claim || hasAnyTrustLine) && (
                <div className="p-[14px] rounded-[10px] bg-[var(--earn-chip)] text-left" data-testid="section-direct-booking">
                  <div className="flex items-center gap-[7px] text-[13px] font-semibold text-[color:var(--earn-navy)]">
                    {buy.platformCharge ? (
                      <Handshake className="w-4 h-4 text-[color:var(--earn-teal-ink)]" />
                    ) : (
                      <Info className="w-4 h-4 text-[color:var(--earn-teal-ink)]" />
                    )}
                    {trustPanel.heading}
                  </div>
                  {trustPanel.claim && (
                    <p
                      className="text-[11px] text-[color:var(--earn-muted)] leading-[1.45] mt-2"
                      data-testid="text-direct-booking-claim"
                    >
                      {trustPanel.claim}
                    </p>
                  )}
                  {hasAnyTrustLine && (
                    <ul className="grid gap-2 mt-[11px]">
                      {hasMeetingPoint && (
                        <li
                          className="flex items-start gap-[7px] text-[10px] text-[color:var(--earn-ink)]"
                          data-testid="trust-line-meeting-point"
                        >
                          <MapPin className="w-[13px] h-[13px] text-[color:var(--earn-teal-ink)] shrink-0 mt-0.5" />
                          <span>Meets at: {service.meetingPoint}</span>
                        </li>
                      )}
                      {hasPickupAddress && (
                        <li className="flex items-start gap-[7px] text-[10px] text-[color:var(--earn-ink)]" data-testid="trust-line-pickup">
                          <MapPin className="w-[13px] h-[13px] text-[color:var(--earn-teal-ink)] shrink-0 mt-0.5" />
                          <span>Pickup: {service.pickupAddress}</span>
                        </li>
                      )}
                      {hasTransportSignal && (
                        <li className="flex items-center gap-[7px] text-[10px] text-[color:var(--earn-ink)]" data-testid="trust-line-transport">
                          <Car className="w-[13px] h-[13px] text-[color:var(--earn-teal-ink)] shrink-0" />
                          {service.transportProvided === "yes"
                            ? "Transport provided by the host"
                            : "Transport not provided — arrange your own"}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
                )}

                <Separator className="my-4 bg-[var(--earn-border)]" />

                {/* Lane 2 (A-3 / A-28): no availability picker, cancellation terms or fee line in waitlist mode. */}
                {bookingShown && (<>
                {isRoom ? (
                  /* §17 Product Builder — PROPERTY rung: a room books a NIGHT RANGE. */
                  <div className="mb-1" data-testid="card-room-stay">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[color:var(--earn-navy)] mb-2">
                      <BedDouble className="w-4 h-4 text-[color:var(--earn-teal-ink)]" />
                      Pick your dates
                    </div>
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <div>
                        <label className="text-[11px] text-[color:var(--earn-muted)]" id="label-room-checkin">
                          Check-in
                        </label>
                        <Popover open={roomCheckInOpen} onOpenChange={setRoomCheckInOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              aria-labelledby="label-room-checkin"
                              className="w-full justify-start font-normal text-[12.5px] h-10 border-[color:var(--earn-border)] rounded-[7px]"
                              data-testid="button-room-checkin"
                            >
                              <Calendar className="w-3.5 h-3.5 mr-1.5 text-[color:var(--earn-muted)]" />
                              {roomCheckIn ? format(new Date(`${roomCheckIn}T00:00:00`), "MMM d, yyyy") : "Select date"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <DatePickerCalendar
                              mode="single"
                              month={roomCalendarCursor}
                              onMonthChange={setRoomCalendarCursor}
                              selected={roomCheckIn ? new Date(`${roomCheckIn}T00:00:00`) : undefined}
                              onSelect={(date) => {
                                if (!date) return;
                                const iso = format(date, "yyyy-MM-dd");
                                setRoomCheckIn(iso);
                                if (roomCheckOut && roomCheckOut <= iso) setRoomCheckOut("");
                                setRoomCheckInOpen(false);
                              }}
                              disabled={isRoomCheckInDisabled}
                              data-testid="calendar-room-checkin"
                            />
                            <p className="px-3 pb-3 text-[11px] text-[color:var(--earn-muted)] border-t border-[color:var(--earn-border)] pt-2">
                              Grayed-out nights are already booked or not yet published.
                            </p>
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div>
                        <label className="text-[11px] text-[color:var(--earn-muted)]" id="label-room-checkout">
                          Check-out
                        </label>
                        <Popover open={roomCheckOutOpen} onOpenChange={setRoomCheckOutOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              aria-labelledby="label-room-checkout"
                              disabled={!roomCheckIn}
                              className="w-full justify-start font-normal text-[12.5px] h-10 border-[color:var(--earn-border)] rounded-[7px] disabled:opacity-50"
                              data-testid="button-room-checkout"
                            >
                              <Calendar className="w-3.5 h-3.5 mr-1.5 text-[color:var(--earn-muted)]" />
                              {roomCheckOut ? format(new Date(`${roomCheckOut}T00:00:00`), "MMM d, yyyy") : "Select date"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <DatePickerCalendar
                              mode="single"
                              month={roomCalendarCursor}
                              onMonthChange={setRoomCalendarCursor}
                              selected={roomCheckOut ? new Date(`${roomCheckOut}T00:00:00`) : undefined}
                              onSelect={(date) => {
                                if (!date) return;
                                setRoomCheckOut(format(date, "yyyy-MM-dd"));
                                setRoomCheckOutOpen(false);
                              }}
                              disabled={isRoomCheckOutDisabled}
                              data-testid="calendar-room-checkout"
                            />
                            <p className="px-3 pb-3 text-[11px] text-[color:var(--earn-muted)] border-t border-[color:var(--earn-border)] pt-2">
                              Grayed-out dates would include a night that&apos;s already booked.
                            </p>
                          </PopoverContent>
                        </Popover>
                      </div>
                    </div>
                    {roomCalendarLoading && (
                      <p className="text-[11px] text-[color:var(--earn-muted)] mb-1">Loading real availability…</p>
                    )}
                    {roomNights > 0 && (
                      <p className="text-[13px] text-[color:var(--earn-ink)]" data-testid="text-room-nights">
                        {roomNights} night{roomNights === 1 ? "" : "s"} · {fmtPrice(roomEstimatedTotal)}{" "}
                        {stayRatesLoading ? "(estimating…)" : "estimated total"}
                        {roomHasMixedRates && <span className="text-[color:var(--earn-muted)]"> (rates vary by night)</span>}
                      </p>
                    )}
                    {roomNights > 30 && (
                      <p className="text-[11px] text-red-600 mt-1" data-testid="text-room-too-long">
                        Stays longer than 30 nights aren&apos;t supported yet.
                      </p>
                    )}
                    {roomStayReady && roomAvailabilityLoading && <Skeleton className="h-4 w-40 mt-1" />}
                    {roomStayReady && !roomAvailabilityLoading && roomUnavailableDates.length > 0 && (
                      <p className="text-[11px] text-red-600 mt-1" data-testid="text-room-unavailable">
                        Not available for {roomUnavailableDates.length} of your selected night
                        {roomUnavailableDates.length === 1 ? "" : "s"}. Try different dates.
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    {/* C2/C3: read-only availability calendar with slot selection. */}
                    <div className="mb-4" data-testid="card-availability">
                      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                        <div className="flex items-center gap-2 text-[13px] font-semibold text-[color:var(--earn-navy)]">
                          <CalendarCheck className="w-4 h-4 text-[color:var(--earn-teal-ink)]" />
                          Availability
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 border border-[color:var(--earn-border)] rounded-[6px] text-[color:var(--earn-muted)] hover:text-[color:var(--earn-coral-ink)]"
                            onClick={() =>
                              setAvailabilityMonth((m) => format(subMonths(new Date(`${m}-01T00:00:00`), 1), "yyyy-MM"))
                            }
                            data-testid="button-availability-prev-month"
                            aria-label="Previous month"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </Button>
                          <span
                            className="text-[11px] font-bold text-[color:var(--earn-navy)] w-24 text-center"
                            data-testid="text-availability-month"
                          >
                            {format(new Date(`${availabilityMonth}-01T00:00:00`), "MMMM yyyy")}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 border border-[color:var(--earn-border)] rounded-[6px] text-[color:var(--earn-muted)] hover:text-[color:var(--earn-coral-ink)]"
                            onClick={() =>
                              setAvailabilityMonth((m) => format(addMonths(new Date(`${m}-01T00:00:00`), 1), "yyyy-MM"))
                            }
                            data-testid="button-availability-next-month"
                            aria-label="Next month"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>

                      {availabilityLoading ? (
                        <Skeleton className="h-16 w-full" />
                      ) : upcomingAvailability.length > 0 ? (
                        <div className="grid gap-[7px] max-h-56 overflow-y-auto">
                          {upcomingAvailability.map((day) => {
                            const fullyBooked = day.status === "fully_booked" || day.remaining <= 0;
                            const isSelected = selectedSlot?.id === day.id;
                            return (
                              <button
                                type="button"
                                key={`${day.date}-${day.startTime}`}
                                disabled={fullyBooked}
                                onClick={() => setSelectedSlot(isSelected ? null : day)}
                                className={`flex w-full items-center justify-between gap-2 rounded-[8px] border px-[10px] py-[10px] text-[11px] text-left transition-colors ${
                                  fullyBooked
                                    ? "opacity-60 cursor-not-allowed border-[color:var(--earn-border)] bg-[var(--earn-chip)]"
                                    : isSelected
                                      ? "border-[color:var(--earn-coral-ink)] bg-[var(--earn-coral-bg)]"
                                      : "border-[color:var(--earn-border)] hover:border-[color:var(--earn-coral-border)]"
                                }`}
                                data-testid={`availability-day-${day.date}`}
                              >
                                <span className="font-semibold text-[color:var(--earn-navy)]">
                                  {format(new Date(`${day.date}T00:00:00`), "EEE, MMM d")}
                                  {day.startTime && (
                                    <span className="text-[color:var(--earn-muted)] font-normal ml-1.5">
                                      {day.startTime}
                                      {day.endTime ? `–${day.endTime}` : ""}
                                    </span>
                                  )}
                                </span>
                                <span className="flex items-center gap-1.5">
                                  {isSelected && (
                                    <span
                                      className="text-[9px] px-1.5 py-0 rounded-full bg-[var(--earn-coral-ink)] text-white font-bold"
                                      data-testid={`badge-slot-selected-${day.date}`}
                                    >
                                      Selected
                                    </span>
                                  )}
                                  <span
                                    className={`text-[9px] px-1.5 py-0 rounded-full font-bold ${
                                      fullyBooked ? "border border-[color:var(--earn-border)] text-[color:var(--earn-muted)]" : "bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)]"
                                    }`}
                                  >
                                    {fullyBooked ? "Fully booked" : `${day.remaining} spot${day.remaining === 1 ? "" : "s"} open`}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[color:var(--earn-muted)] text-[11px]" data-testid="text-no-availability">
                          No availability published yet for this month. Contact the provider to check dates.
                        </p>
                      )}
                    </div>

                    {/* Preferred date/time — optional fallback. */}
                    <div className="grid grid-cols-2 gap-2 mb-1">
                      <div className="col-span-2 flex items-center gap-[6px] text-[11px] font-bold text-[color:var(--earn-navy)]">
                        <Calendar className="w-3.5 h-3.5 text-[color:var(--earn-teal-ink)]" />
                        Or request a date &amp; time <span className="font-normal text-[color:var(--earn-muted)]">(optional)</span>
                      </div>
                      <input
                        type="date"
                        min={todayStr}
                        value={bookingDate}
                        onChange={(e) => setBookingDate(e.target.value)}
                        className="rounded-[7px] border border-[color:var(--earn-border)] bg-white px-[8px] py-[8px] text-[10px] text-[color:var(--earn-navy)]"
                        data-testid="input-booking-date"
                        aria-label="Preferred date"
                      />
                      <input
                        type="time"
                        value={bookingTime}
                        onChange={(e) => setBookingTime(e.target.value)}
                        disabled={!bookingDate}
                        className="rounded-[7px] border border-[color:var(--earn-border)] bg-white px-[8px] py-[8px] text-[10px] text-[color:var(--earn-navy)] disabled:bg-[var(--earn-chip)] disabled:cursor-not-allowed"
                        data-testid="input-booking-time"
                        aria-label="Preferred time"
                      />
                    </div>
                  </>
                )}

                {/* X1 (§13 hardcoded-copy arm): real per-offering cancellation policy. */}
                <div className="mt-4 pt-4 border-t border-[color:var(--earn-border)] space-y-1.5" data-testid="section-cancellation-policy">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[color:var(--earn-navy)]">
                    <ShieldCheck className="w-4 h-4 text-[color:var(--earn-teal-ink)]" />
                    Cancellation policy
                  </div>
                  {service.cancellationPolicyType ? (
                    <p className="text-[11px] text-[color:var(--earn-muted)]" data-testid="text-cancellation-policy-type">
                      {CANCELLATION_POLICY_TYPE_LABELS[service.cancellationPolicyType] ?? service.cancellationPolicyType}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[color:var(--earn-muted)]" data-testid="text-cancellation-policy-unset">
                      Contact the provider about cancellations before booking.
                    </p>
                  )}
                  {service.cancellationPolicy && (
                    <p className="text-[10px] text-[color:var(--earn-muted)]" data-testid="text-cancellation-policy-detail">
                      {service.cancellationPolicy}
                    </p>
                  )}
                </div>

                </>)}
              </DetailCard>
            </div>
          </div>
        </div>
      </div>

      {/* "WHICH EVENT?" (ledger 2026-09-04-which-event-picker; migration 277). Mounted only while
          an add is actually waiting on an answer, and only ever reached through `beginAdd`, which
          is where the "is there a real choice here" rule lives. The subject line reuses THIS
          page's own already-vetted strings — `priceLabel`, and the location with the stored
          'Unknown' default filtered out exactly as the add itself filters it (FP-1/B3) — so the
          card cannot print something the page has judged unsafe to show. No category chip: this
          page has only `categoryId`, a raw id, and a listing's category NAME is not on the wire
          here — an id rendered as a chip would be worse than the honest omission (§13).

          `serviceCategoryKey` is the listing's `category_key` exactly as the server sent it
          (ledger `2026-09-04-which-event-hint`) — handed over raw and never composed here. It is
          the picker's ONLY input for the role hint; whether any event actually wants it is
          answered against each event row's own `rolesNeeded`, inside the pure module. Absent on a
          listing whose category predates the key column, and then no row is marked. */}
      {isConcierge && hireName && (
        <>
          <PlanPickerDialog
            open={hirePickOpen}
            onOpenChange={setHirePickOpen}
            itemName={service.serviceName}
            description={pickerDescriptionLine(service.serviceName)}
            mode={{
              planFilter: (plan) => hireEligiblePlan(plan as HirePlan),
              hideStartNew: true,
              emptyNote: noEligiblePlanLine(hireName),
              confirmLabel: CONCIERGE_HIRE_COPY.cta,
            }}
            onPick={(plan) => {
              setHirePickOpen(false);
              setHireError(null);
              setHireTrip(plan as HirePlan & { id: string });
            }}
            onStartNew={() => undefined}
          />
          <ConciergeHireDialog
            open={hireTrip !== null}
            onOpenChange={(next) => {
              if (!next) {
                setHireTrip(null);
                setHireError(null);
              }
            }}
            expertName={hireName}
            tripEndDate={hireTrip?.endDate ?? null}
            pending={hireMutation.isPending}
            error={hireError}
            onConfirm={() => {
              if (hireTrip && !hireMutation.isPending) hireMutation.mutate(hireTrip.id);
            }}
          />
        </>
      )}
      <PlanPickerDialog
        open={pickForAdd !== null}
        onOpenChange={(next) => { if (!next) setPickForAdd(null); }}
        itemName={service.serviceName}
        item={{ city: service.location, isEvent: false }}
        onPick={pickPlanForAdd}
        onStartNew={startNewPlanForAdd}
      />
      <WhichEventDialog
        open={!!pendingAdd}
        onOpenChange={(next) => {
          if (!next) {
            setPendingAdd(null);
            setChosenTripId(null);
          }
        }}
        subject={{
          title: service.serviceName,
          meta: [
            service.location && service.location.trim() !== "Unknown" ? service.location : null,
            priceLabel,
          ]
            .filter(Boolean)
            .join(" · "),
        }}
        events={planEvents}
        serviceCategoryKey={service.categoryKey ?? null}
        submitting={addToCartMutation.isPending || addRoomToCartMutation.isPending}
        onConfirm={confirmPendingAdd}
        onCancel={() => {
          setPendingAdd(null);
          setChosenTripId(null);
        }}
      />
      <LocationMismatchDialog
        alert={mismatchGate.alert}
        listingName={mismatchGate.listing?.name ?? ""}
        listingMeta={mismatchGate.listing?.meta ?? null}
        onAddAnyway={mismatchGate.confirm}
        onAddAsStop={mismatchGate.addAsStop}
        onCancel={() => {
          setChosenTripId(null);
          setResumeAdd(null);
          mismatchGate.cancel();
        }}
      />
    </Layout>
  );
}

function ReviewCard({ review, serviceId }: { review: Review; serviceId: string }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState("");

  const flagMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/reviews/${review.id}/flag`, { reason: flagReason || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/services", serviceId, "reviews"] });
      toast({ title: "Review reported", description: "Thank you. A moderator will review your report." });
      setFlagOpen(false);
      setFlagReason("");
    },
    onError: () => toast({ title: "Failed to report review", variant: "destructive" }),
  });

  if (review.status === "removed") {
    return (
      <div
        className="border-b border-[color:var(--earn-border)] last:border-0 pb-4 last:pb-0 text-[12.5px] text-[color:var(--earn-muted)] italic"
        data-testid={`card-review-${review.id}`}
      >
        This review has been removed by a moderator.
      </div>
    );
  }

  return (
    <>
      <div className="border-b border-[color:var(--earn-border)] last:border-0 pb-4 last:pb-0" data-testid={`card-review-${review.id}`}>
        <div className="flex items-start gap-3">
          <div className="flex items-center justify-center w-[34px] h-[34px] rounded-full bg-[var(--earn-teal-wash)] text-[color:var(--earn-teal-ink)] shrink-0">
            <User className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <div className="flex items-center gap-0.5 text-[color:var(--earn-gold-ink)]">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star key={star} className="w-3.5 h-3.5" fill={star <= review.rating ? "currentColor" : "none"} stroke="currentColor" />
                ))}
              </div>
            </div>
            <p className="text-[11px] text-[color:var(--earn-muted)] mb-1">{format(new Date(review.createdAt), "MMM d, yyyy")}</p>
            {review.reviewText && (
              <p className="text-[12.5px] text-[color:var(--earn-ink)] leading-[1.5]" data-testid={`text-review-${review.id}`}>
                {review.reviewText}
              </p>
            )}
            {review.responseText && (
              <div className="mt-3 pl-4 border-l-2 border-[color:var(--earn-teal-ink)]/20">
                <p className="text-[11px] text-[color:var(--earn-muted)] mb-1">Provider Response:</p>
                <p className="text-[12.5px] text-[color:var(--earn-ink)]" data-testid={`text-response-${review.id}`}>
                  {review.responseText}
                </p>
              </div>
            )}
            {review.providerReply && (
              <div className="mt-3 rounded-[8px] bg-[var(--earn-chip)] px-3 py-2" data-testid={`block-provider-reply-${review.id}`}>
                <p className="text-[10px] font-semibold text-[color:var(--earn-navy)] mb-1">Response from the provider</p>
                <p className="text-[12px] text-[color:var(--earn-muted)] leading-[1.45]" data-testid={`text-provider-reply-${review.id}`}>
                  {review.providerReply}
                </p>
              </div>
            )}
          </div>
          {user && review.travelerId !== user.id && (
            <button
              onClick={() => setFlagOpen(true)}
              className="text-[color:var(--earn-muted)] hover:text-red-600 transition-colors p-1 rounded"
              title="Report this review"
              data-testid={`button-flag-review-${review.id}`}
            >
              <Flag className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <Dialog open={flagOpen} onOpenChange={setFlagOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report this review</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Let us know why this review is inappropriate. Our moderation team will review it.
          </p>
          <Textarea
            placeholder="Describe the issue (optional)"
            value={flagReason}
            onChange={e => setFlagReason(e.target.value)}
            className="h-24"
            data-testid="input-flag-reason"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlagOpen(false)}>Cancel</Button>
            <Button
              onClick={() => flagMutation.mutate()}
              disabled={flagMutation.isPending}
              data-testid="button-submit-flag"
            >
              {flagMutation.isPending ? "Submitting…" : "Submit Report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── Page-local presentation helpers (earn grammar, docs/design/service-detail-continuity/) ──
// Re-tokened to the --earn-* palette (2026-08-25-marketplace-earn-grammar): navy → --earn-navy,
// coral → --earn-coral-ink, teal → --earn-teal-ink, gold → --earn-gold-ink, borders → --earn-border,
// on the --earn-ground ground; Fraunces editorial headings + Inter body (SPEC §1). The Aug-24
// continuity skeleton (crumb → split hero → panels → sticky buy) is unchanged — this is a palette +
// body-font transcription of it, page-scoped as Tailwind arbitrary values (rows 110–111 pattern).
function DetailCard({
  children,
  className = "",
  "data-testid": dataTestId,
}: {
  children: React.ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <section
      className={`border border-[color:var(--earn-border)] rounded-[13px] bg-white p-[22px] shadow-[0_4px_18px_rgba(25,55,82,0.025)] ${className}`}
      data-testid={dataTestId}
    >
      {children}
    </section>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="text-[20px] leading-[1.15] font-semibold text-[color:var(--earn-navy)] tracking-[-0.03em] mb-[13px]"
      style={{ fontFamily: TITLE_FONT }}
    >
      {children}
    </h2>
  );
}

function GoodToKnowRow({
  icon: Icon,
  children,
  testId,
}: {
  icon: typeof Users;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <li className="flex items-start gap-[9px] text-[color:var(--earn-ink)] text-[12.5px] leading-[1.4]" data-testid={testId}>
      <Icon className="w-4 h-4 text-[color:var(--earn-teal-ink)] shrink-0 mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

function Fact({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="border-t border-[color:var(--earn-border)] pt-[9px]" data-testid={testId}>
      <strong className="block mb-[3px] text-[color:var(--earn-navy)] text-[13px] font-semibold capitalize">{value}</strong>
      <span className="text-[color:var(--earn-muted)] text-[11px]">{label}</span>
    </div>
  );
}
