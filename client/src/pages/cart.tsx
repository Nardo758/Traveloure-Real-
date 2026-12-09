import { helpArticlePath } from "@shared/help-article-slugs";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { OPTIMIZE_RERUN_RULE } from "@/lib/optimization-preview";
import { OPTIMIZE_UNAVAILABLE, optimizeUnavailable } from "@/lib/optimize-pay-copy";
import { canRemoveBeforePayment, readCartIntentParam, resolveCartIntent } from "@/lib/cart-intent";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { refreshPlanLists } from "@/lib/plan-lists";
import { createComparison as createComparisonRequest } from "@/lib/create-comparison";
import { bookingConfirmationPath } from "@/lib/booking-confirmation";
import { requestOptimizationGate, confirmOptimizationPayment } from "@/lib/optimization-gate";
import { useAuth } from "@/hooks/use-auth";
import { STANDALONE_PAGE_FRAME, StandalonePageTitle } from "@/components/standalone-page-frame";
import { getGuestSessionId } from "@/lib/guest-session";
import {
  MAX_CART_QUANTITY_DIGITS,
  MIN_CART_QUANTITY,
  clampCartQuantity,
  commitCartQuantity,
  parseCartQuantityInput,
} from "@/lib/cart-quantity";
import {
  paymentStepTotal,
  travelerFeePreviewAddend,
  travelerFeePreviewDisplay,
  type TravelerFeePreviewBlock,
  type TravelerFeePreviewDisplay,
} from "@/lib/traveler-fee-preview";
import { clearCheckoutKey, readOrMintCheckoutKey } from "@/lib/checkout-idempotency";
import { EmailVerificationRefusal, isEmailVerificationRefusal } from "@/components/auth/EmailVerificationRefusal";
import { getTripContext, updateTripContext, switchTripContext, useTripContext, type TripContext } from "@/lib/trip-context";
import { Link, useLocation, useSearch } from "wouter";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { usePlanning } from "@/contexts/PlanningContext";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { 
  ShoppingCart, 
  Trash2, 
  Plus, 
  Minus, 
  CreditCard, 
  ArrowLeft, 
  Calendar, 
  MapPin,
  Wand2,
  Sparkles,
  Clock,
  DollarSign,
  CheckCircle,
  Loader2,
  AlertTriangle,
  Lock,
  TrendingDown,
  Zap,
  RefreshCw,
  Route,
  Globe,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { parseTripDate } from "@/lib/calendar-date";
import { serviceLocationLine } from "@/lib/service-card-facts";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { BOOKING_CHECKOUT_HEADING, optimizeCheckoutHeading } from "@/lib/checkout-headings";
import StripeCheckout from "@/components/booking/StripeCheckout";
import { UpsellSlot, UpsellErrorBoundary } from "@/components/UpsellSlot";
import { getAcquisitionRef } from "@/lib/acquisition";
import { useSavedPayment, formatCardLabel } from "@/hooks/use-saved-payment";
import {
  ON_SESSION_CLICK_NOTE,
  SAVED_APPLE_PAY_CLICK_NOTE,
  savedMethodConfirmsOnClick,
  type SavedPaymentMethod,
} from "@shared/saved-payment-method";
import { trackEvent } from "@/lib/analytics";
import { itemKindChipFor } from "@shared/item-kind";
import { isContentCartLine } from "@shared/cart-content-line";
// D-14 (ruling 2026-09-15, ledger `2026-09-15-d14-quantity-is-units`): which count control this
// line draws — units, seats, or none — is the SERVER'S OWN derivation, read here rather than
// restated. A second copy of "does a stay have a quantity?" is the drift class §18 rule 1 names.
import { archetypeAsks, cartCountLabel, cartLineUnitCount, cartUnitLabel } from "@shared/cart-quantity";
import { useExpertAvailability } from "@/lib/expert-availability";
import { DatesGate, type PlanWindow } from "@/components/plan/SlipAnchorPanels";
import { cartOptimizeDatesConfirmed } from "@/lib/cart-dates-gate";
import {
  REQUEST_ONLY_LINE_SENTENCE,
  isRequestOnlyReason,
  requestOnlyListingHref,
  type RequestOnlyReason,
} from "@/lib/request-only-line";
import { GUEST_SESSION_STORAGE_KEY } from "@/lib/guest-session-key";

const SUPPORTED_CURRENCIES = [
  { code: "USD", label: "USD – US Dollar" },
  { code: "EUR", label: "EUR – Euro" },
  { code: "GBP", label: "GBP – British Pound" },
  { code: "JPY", label: "JPY – Japanese Yen" },
  { code: "AUD", label: "AUD – Australian Dollar" },
  { code: "SGD", label: "SGD – Singapore Dollar" },
];

interface CartItem {
  id: string;
  serviceId: string | null;
  /** Set when the line is the `ready_for_checkout` projection of a plan item (LD 39). */
  itineraryItemId?: string | null;
  contentType: string | null;
  contentId: string | null;
  contentMeta: Record<string, any> | null;
  isContentItem?: boolean;
  contentDisplay?: {
    name: string;
    imageUrl: string | null;
    city: string | null;
    description: string | null;
    price: string | null;
  } | null;
  quantity: number;
  // D-14 / ruling 83: the traveler's own head-count for this line. NULL = never answered — the
  // control renders EMPTY and the D7 gate does not apply; it is never shown as 0 or 1 (§13).
  partySize?: number | null;
  scheduledDate: string | null;
  slotId?: string | null;
  // Slot detail joined server-side (_enrichCartItems) — real times, never fabricated client-side.
  slot?: { date: string; startTime: string | null; endTime: string | null } | null;
  notes: string | null;
  // B1 (ruling 81): the traveler's confirmed pickup for this line — the travel-surcharge trigger.
  pickupLocation?: { address: string | null; lat: number; lng: number } | null;
  service: {
    id: string;
    serviceName: string;
    price: string;
    location: string | null;
    shortDescription: string | null;
    userId: string;
    serviceType: string | null;
    providerName: string | null;
    // §17 property rooms (migration 153): 'per_night' marks a room-stay item —
    // charge is nights × price, never quantity × price. NULL/undefined = flat price.
    pricingUnit?: string | null;
    // D-14 archetype facts, read by `archetypeAsks`. Both already ride this payload (the cart
    // read serves the listing row minus serviceFile/joinLink) — nothing new is published.
    productShape?: string | null;
    deliveryMethod?: string | null;
    // Locked Decision 56 (migration 325): per person vs per booking. Rides the same listing row.
    priceBasis?: string | null;
    priceType?: string | null;
    // B1 (ruling 81): the listing's surcharge mode — non-'none' means this line prompts for a
    // pickup location so a travel surcharge can be applied honestly.
    surchargeMode?: string | null;
  } | null;
}

interface CartData {
  items: CartItem[];
  subtotal: string;
  platformFee: string;
  conciergeFee: string;
  // B1 (ruling 81): the server-derived travel surcharge for the cart, disclosed as its own line.
  travelSurcharge?: string;
  total: string;
  itemCount: number;
  // Ledger `2026-09-25-checkout-request-mode`: lines whose listing the SELLER must accept first
  // (request mode, hidden, or a custom quote). Present only when there are some; these lines are
  // NOT in `subtotal`/`total`, and checkout refuses them.
  requestOnlyItemIds?: string[];
  requestOnlyReasons?: Record<string, RequestOnlyReason>;
  // R144 (ledger `2026-09-27-service-fee-before-checkout`): the traveler service fee, resolved
  // server-side through the charge's own resolver and shown BEFORE checkout. Omitted when the server
  // has no answer — never read as $0.
  travelerFeePreview?: TravelerFeePreviewBlock;
  /** Payable total: `total` plus the previewed service fee. Omitted when the fee cannot be known. */
  amountDue?: string;
}

/**
 * ONE mapping from a server cart line to the free `POST /api/optimization-preview` item (RC-9 — the
 * nudge and the preview used to each concatenate a separate sessionStorage list). A content line
 * names its own kind; it carries no platform price, so it contributes none (§14 — never a
 * client-stated figure). The plan's `itinerary_item` projection is not a service kind, so it keeps
 * the default every priceless line always had.
 */
function previewItemForCartLine(item: CartItem) {
  const contentKind =
    isContentCartLine(item) && item.contentType && item.contentType !== "itinerary_item" ? item.contentType : null;
  return {
    serviceType: contentKind ?? item.service?.serviceType ?? "sightseeing",
    price: parseFloat(item.service?.price || "0"),
    duration: 90,
    dayNumber: 1,
  };
}

/**
 * RC-9: what the cart says about its content lines, ONCE for both mounts. Replaces "N external
 * bookings will need to be completed on the provider's website" — which sent the traveler off-site
 * (§16) and was not what happens. What is true (§13): checkout skips a line with no listing
 * (`if (!item.service) continue;`), so these are not in the total and are not paid for here. A
 * completed checkout KEEPS them (ledger `2026-09-26-checkout-keeps-partner-lines`): only the lines
 * that were checked out are cleared, so the notice no longer warns that they will be lost.
 */
function partnerLinesNotice(n: number): string {
  const lines = n === 1 ? "1 item in your cart isn't" : `${n} items in your cart aren't`;
  return `${lines} a platform booking, so ${n === 1 ? "it isn't" : "they aren't"} in this total or paid for here. ${n === 1 ? "It stays" : "They stay"} in your cart after checkout — add ${n === 1 ? "it" : "them"} to a plan when you're ready to book.`;
}

interface Recommendation {
  type: string;
  title: string;
  description: string;
  impact: string;
  potentialSavings: number | null;
}

interface ScheduleItem {
  time: string;
  activity: string;
  location: string;
  notes: string;
}

interface OptimizationResult {
  overallScore: number;
  summary: string;
  recommendations: Recommendation[];
  optimizedSchedule: ScheduleItem[];
  estimatedTotal: {
    original: number;
    optimized: number;
    savings: number;
  };
  warnings: string[];
}

type FlowStep = "cart" | "optimize" | "itinerary" | "payment";

interface OptimizationPreview {
  estimatedSavingsPct: number;
  estimatedCostDelta: number;
  estimatedScheduleTighteningPct: number;
  currentScore: number;
  complexityTier: "simple" | "standard" | "complex";
  feeCents: number;
  currency: string;
  freeRerun: boolean;
  /** Set when the fee row is `is_disabled`. `feeCents` is then 0 — that is not a free run. */
  aiDisabled?: boolean;
  metrics: {
    balanceScore: number;
    wellnessScore: number;
    paceScore: number;
    diversityScore: number;
  };
}

interface OptimizationPaymentState {
  clientSecret: string;
  paymentIntentId: string;
  feeCents: number;
  currency: string;
}

// L1: mirrors the server's getRoomNights (server/routes/payments.routes.ts) — a §17
// property-room item carries its stay in contentMeta.{checkIn,checkOut} (the pricing
// unit that gates it is item.service.pricingUnit === "per_night"). Client-side display
// only; the server independently re-derives and re-validates this at checkout (§14).
function getRoomStay(item: CartItem): { checkIn: string; checkOut: string; nights: number } | null {
  if (item.service?.pricingUnit !== "per_night") return null;
  const meta = (item.contentMeta ?? {}) as Record<string, unknown>;
  const checkIn = typeof meta.checkIn === "string" ? meta.checkIn : null;
  const checkOut = typeof meta.checkOut === "string" ? meta.checkOut : null;
  if (!checkIn || !checkOut || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return null;
  if (checkOut <= checkIn) return null;
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  if (!Number.isFinite(nights) || nights < 1) return null;
  return { checkIn, checkOut, nights };
}

function checkoutAnalyticsData(items: CartItem[]) {
  const itemCount = items.reduce((total, item) => total + item.quantity, 0);
  const hasRoomStay = items.some((item) => item.service?.pricingUnit === "per_night");
  const hasOtherItem = items.some((item) => item.service?.pricingUnit !== "per_night");
  return {
    item_count: itemCount,
    has_scheduled_item: items.some((item) => Boolean(item.scheduledDate || getRoomStay(item))),
    booking_type: hasRoomStay && hasOtherItem ? "mixed" : hasRoomStay ? "room_stay" : "service",
  };
}

/**
 * ── THE QUANTITY IS TYPEABLE AS WELL AS STEPPABLE (ledger `2026-09-05-dead-surfaces-and-cart-qty`) ──
 *
 * ONE STATE, TWO CONTROLS (§18 rule 1). The − / + buttons and the box between them write the SAME
 * quantity through the SAME `updateItemMutation` this component is handed; there is no second
 * write path and no local copy of the cart. `client/src/lib/cart-quantity.ts` is the ONE
 * normaliser both controls go through, so they cannot drift into two different floors or ceilings.
 *
 * THE BOX MAY BE EMPTY WHILE TYPING AND STILL NEVER WRITES AN EMPTY (§13). A cleared box is a
 * DRAFT — the traveler is mid-edit — not a statement that the line has no quantity, so committing
 * an empty box reverts to the quantity the line already has instead of inventing a 0 or a 1. The
 * server row stays the source of truth: it flows back into the box whenever the traveler is not
 * editing, and their keystrokes are never overwritten while they are.
 *
 * NO PRICE, FEE OR TOTAL IS TOUCHED HERE (§14) — those stay server-derived, exactly as before.
 */
/**
 * D-14 (ruling 2026-09-15): THIS IS THE LINE'S ONE COUNT CONTROL, AND WHAT IT COUNTS IS THE
 * ARCHETYPE'S ANSWER, NOT THIS COMPONENT'S. On an ordinary listing it counts UNITS and writes
 * `quantity`; on a seat-shaped place service it counts SEATS and writes `party_size`, from which
 * the SERVER derives the unit count (`@shared/cart-quantity`). The control is the same control —
 * same testids, same normaliser — because it is the same question wearing the archetype's noun.
 */
function CartQuantityStepper({
  item,
  pending,
  value,
  countLabel,
  onCommit,
}: {
  item: CartItem;
  pending: boolean;
  /** The number this control shows. Defaults to the line's unit count. */
  value?: number | null;
  /** The noun the control is counting, for its accessible labels. */
  countLabel: string;
  onCommit: (count: number) => void;
}) {
  const current = clampCartQuantity((value ?? item.quantity) || MIN_CART_QUANTITY);
  const [draft, setDraft] = useState<string>(String(current));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(String(current));
  }, [current, editing]);

  const commit = () => {
    setEditing(false);
    const next = commitCartQuantity(draft, current);
    setDraft(String(next));
    if (next !== current) onCommit(next);
  };

  return (
    <div className="flex items-center gap-2 mt-2">
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        aria-label={`Decrease ${countLabel.toLowerCase()}`}
        onClick={() => onCommit(clampCartQuantity(current - 1))}
        disabled={current <= MIN_CART_QUANTITY || pending}
        data-testid={`button-decrease-${item.id}`}
      >
        <Minus className="w-3 h-3" />
      </Button>
      {/* The wrapper keeps the `text-quantity-*` testid the read-only span used to carry. */}
      <span className="inline-flex w-10" data-testid={`text-quantity-${item.id}`}>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          maxLength={MAX_CART_QUANTITY_DIGITS}
          aria-label={countLabel}
          value={draft}
          disabled={pending}
          className="w-full min-w-0 rounded-md border border-input bg-transparent px-1 py-1 text-center text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          onFocus={(e) => {
            setEditing(true);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setEditing(true);
            setDraft(parseCartQuantityInput(e.target.value));
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
              setDraft(String(current));
            }
          }}
          data-testid={`cart-qty-input-${item.id}`}
        />
      </span>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        aria-label={`Increase ${countLabel.toLowerCase()}`}
        onClick={() => onCommit(clampCartQuantity(current + 1))}
        disabled={pending}
        data-testid={`button-increase-${item.id}`}
      >
        <Plus className="w-3 h-3" />
      </Button>
    </div>
  );
}

/**
 * D-14: THE PARTY QUESTION, for the archetypes that ask it INSTEAD of a unit count — a stay and a
 * bundle, each of which is ONE booking however many people are on it.
 *
 * IT MAY BE EMPTY, AND EMPTY IS AN ANSWER (§13, ruling 83). `cart_items.party_size` is NULL until
 * the traveler tells us, and NULL means the D7 party-size gate does not apply — so the field is
 * blank rather than pre-filled with 1 or 2, and clearing it writes an explicit `null` rather than
 * a number nobody stated. No price, fee or total is touched here: a party count is never a
 * multiplier (§14), which is exactly what separates it from the stepper above.
 */
function CartPartyField({
  item,
  pending,
  onCommit,
}: {
  item: CartItem;
  pending: boolean;
  onCommit: (partySize: number | null) => void;
}) {
  const stored = typeof item.partySize === "number" && item.partySize > 0 ? String(item.partySize) : "";
  const [draft, setDraft] = useState<string>(stored);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(stored);
  }, [stored, editing]);

  const commit = () => {
    setEditing(false);
    const digits = draft.replace(/[^0-9]/g, "");
    const next = digits === "" ? null : clampCartQuantity(Number(digits));
    setDraft(next === null ? "" : String(next));
    if (String(next ?? "") !== stored) onCommit(next);
  };

  return (
    <div className="flex items-center justify-end gap-2 mt-2">
      <label className="text-xs text-muted-foreground" htmlFor={`cart-party-input-${item.id}`}>
        Guests
      </label>
      <input
        id={`cart-party-input-${item.id}`}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={MAX_CART_QUANTITY_DIGITS}
        aria-label="Guests"
        placeholder="—"
        value={draft}
        disabled={pending}
        className="w-14 rounded-md border border-input bg-transparent px-1 py-1 text-center text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
        onFocus={(e) => {
          setEditing(true);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setEditing(true);
          setDraft(e.target.value.replace(/[^0-9]/g, ""));
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
            setDraft(stored);
          }
        }}
        data-testid={`cart-party-input-${item.id}`}
      />
    </div>
  );
}

/**
 * B1 (ruling 81): the traveler's pickup-location capture for a travel-surcharge listing. The traveler
 * types an address, we GEOCODE it via the existing POST /api/geocode (the same rail the map uses),
 * they CONFIRM the resolved point, and it is PATCHed onto the cart row (cart_items.pickup_location).
 * The surcharge AMOUNT is NEVER computed here — the server derives it at checkout/preview from these
 * confirmed coords + the listing config (§14). No pickup ⇒ no surcharge (§13). Only rendered for a
 * surcharge-enabled listing.
 */
function PickupLocationField({ item }: { item: CartItem }) {
  const { toast } = useToast();
  const [address, setAddress] = useState(item.pickupLocation?.address ?? "");
  const [geocoding, setGeocoding] = useState(false);

  const savePickup = useMutation({
    mutationFn: async (pickupLocation: { address: string | null; lat: number; lng: number } | null) => {
      return apiRequest("PATCH", `/api/cart/${item.id}`, { pickupLocation });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/cart"] }),
  });

  const confirmAddress = async () => {
    if (!address.trim()) return;
    setGeocoding(true);
    try {
      const res = await apiRequest("POST", "/api/geocode", { address: address.trim() });
      const data = await res.json();
      const lat = typeof data?.lat === "number" ? data.lat : parseFloat(String(data?.lat ?? data?.latitude));
      const lng = typeof data?.lng === "number" ? data.lng : parseFloat(String(data?.lng ?? data?.longitude));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        toast({ title: "Couldn't find that address", description: "Try a more specific address.", variant: "destructive" });
        return;
      }
      // We confirm the traveler-typed address to real coordinates — a real location, never a guess (§13).
      savePickup.mutate({ address: address.trim(), lat, lng });
    } catch {
      toast({ title: "Couldn't look up that address", description: "Please try again.", variant: "destructive" });
    } finally {
      setGeocoding(false);
    }
  };

  const confirmed = !!item.pickupLocation;
  return (
    <div className="mt-3 rounded-md border bg-muted/30 px-3 py-2.5" data-testid={`pickup-field-${item.id}`}>
      <p className="text-xs font-medium flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5" />
        Pickup location
      </p>
      <p className="text-[11px] text-muted-foreground mt-0.5">
        This provider may add a travel fee for a distant pickup. Tell us where to collect you — we'll
        show any surcharge before you pay. Leave blank for no pickup.
      </p>
      <div className="flex items-center gap-2 mt-2">
        <Input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Enter a pickup address"
          className="h-8 text-sm"
          data-testid={`input-pickup-address-${item.id}`}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={confirmAddress}
          disabled={geocoding || savePickup.isPending || !address.trim()}
          data-testid={`button-confirm-pickup-${item.id}`}
        >
          {geocoding || savePickup.isPending ? "…" : "Confirm"}
        </Button>
        {confirmed && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => { setAddress(""); savePickup.mutate(null); }}
            data-testid={`button-clear-pickup-${item.id}`}
          >
            Clear
          </Button>
        )}
      </div>
      {confirmed && (
        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1.5" data-testid={`text-pickup-confirmed-${item.id}`}>
          Pickup confirmed{item.pickupLocation?.address ? `: ${item.pickupLocation.address}` : ""}.
        </p>
      )}
    </div>
  );
}

/**
 * THE CLIENT POLLING FALLBACK for a cart checkout (task #213, legacy-reconciliation lane).
 *
 * The Stripe webhook (`payment_intent.succeeded`) is the authoritative confirmation path, but it
 * is asynchronous and is not delivered at all in local dev. This flow previously had NO client
 * fallback whatsoever: `StripeCheckout` took `bookingIds` and never used them, so the traveler's
 * browser observed a successful payment and told the server nothing. Both endpoints below now
 * cover cart bookings (they used to query the legacy `bookings` table with `service_bookings`
 * ids and match nothing) and BOTH are idempotent server-side — the atomic conditional in the
 * shared promotion is the guard, so a webhook that lands mid-poll simply wins and every call
 * here becomes a no-op. Never a double flip, and never a reason to block the traveler.
 */
async function confirmCheckoutPayment(
  bookingIds: string[],
  paymentIntentId: string,
  attempts = 4,
  delayMs = 1200,
): Promise<void> {
  if (bookingIds.length === 0) return;
  for (let i = 0; i < attempts; i++) {
    await new Promise((r) => setTimeout(r, delayMs));
    try {
      const res = await fetch("/api/bookings/bulk-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ bookingIds }),
      });
      if (res.ok && (await res.json()).allConfirmed) return; // the webhook got there first
    } catch {
      /* transient — keep polling, then fall through to the explicit confirm */
    }
  }
  await Promise.all(
    bookingIds.map((bookingId) =>
      fetch("/api/bookings/confirm-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ bookingId, paymentIntentId }),
      }).catch(() => undefined),
    ),
  );
}

/**
 * R144: the traveler service fee line on the pre-checkout summaries. Draws nothing when the rule
 * says so (§13); a covered fee is struck through and named as covered, never shown as "$0".
 */
function TravelerFeePreviewRow({
  display,
  formatPrice,
  testId,
}: {
  display: TravelerFeePreviewDisplay | null;
  formatPrice: (usd: number) => string;
  testId: string;
}) {
  if (!display) return null;
  return (
    <div className="flex justify-between gap-2" data-testid={testId}>
      <span className="text-muted-foreground">
        {display.label}
        <span className="block text-[11px] text-muted-foreground/80">
          {display.note}{" "}
          <Link href={helpArticlePath("trip-pass-and-fees")} className="underline underline-offset-2" data-testid={`${testId}-help`}>
            About this fee
          </Link>
        </span>
      </span>
      {display.kind === "charged" ? (
        <span data-testid={`${testId}-amount`}>{formatPrice(display.amount)}</span>
      ) : (
        <span className="line-through text-muted-foreground" data-testid={`${testId}-covered`}>
          {formatPrice(display.wouldHaveBeen)}
        </span>
      )}
    </div>
  );
}

export default function CartPage() {
  const { user, isLoading: authLoading, updatePreferredCurrency } = useAuth();
  const { openSignInModal } = useSignInModal();
  // FP-2: one-click "pay with saved card" for the optimization fee.
  const savedPayment = useSavedPayment(!!user);
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const [flowStep, setFlowStep] = useState<FlowStep>("cart");
  // Stable for this set of cart lines, including across a reload, so a declined card retries
  // the SAME claim instead of minting another payment-pending booking. Cleared only once paid.
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState<string | null>(null);
  const [verificationRefusal, setVerificationRefusal] = useState(false);
  const [optimizationResult, setOptimizationResult] = useState<OptimizationResult | null>(null);
  const [experienceSlug, setExperienceSlug] = useState<string | null>(null);

  // Optimization preview + payment state (G3 + G4)
  const [previewLoading, setPreviewLoading] = useState(false);
  const [optimizationPreview, setOptimizationPreview] = useState<OptimizationPreview | null>(null);
  const [optimizationPayment, setOptimizationPayment] = useState<OptimizationPaymentState | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  // FP-2: one-click charge in flight (separate from paymentLoading, which covers the sheet setup path).
  const [oneClickLoading, setOneClickLoading] = useState(false);
  // Funnel PR2: quiet preview fetched on the CART step so the optimization's real
  // value (savings %, plan score) is visible before the user reaches the optimize
  // step. Same free endpoint the optimize step uses; the nudge renders only when
  // the preview finds room to improve — real metrics only, never invented (§13).
  const [cartNudge, setCartNudge] = useState<OptimizationPreview | null>(null);
  // Funnel PR2: explicit "What are you planning?" — replaces the silent "general"
  // context fallback. Drives the REAL fee tier (complexityTier) + preview metrics.
  const [tripEventType, setTripEventType] = useState<string>("");

  // G6: Trip auto-creation state
  const [resolvingTrip, setResolvingTrip] = useState(false);
  const [resolvedTrip, setResolvedTrip] = useState<{ id: string; title: string; destination: string; startDate: string; endDate: string; numberOfTravelers: number; datesConfirmedAt?: string | null } | null>(null);
  const [tripTitle, setTripTitle] = useState("");
  const [tripDestination, setTripDestination] = useState("");
  // SH-1 item 11: the "Work with a Trip Planner" card draws only when the server says there is an
  // expert to ask — for the plan's destination when it has one, else for any live market (the link
  // then names no city).
  const tripPlannerAvailable = useExpertAvailability(tripDestination ? { city: tripDestination } : "any");
  // Trip-date range — edited in the always-visible header at the top of the cart (not a step/modal).
  // Seeded from the experience context so an experience-template flow's up-front dates carry over.
  // Live trip context (P2): dates derive from the shared TripContext hook so an
  // edit anywhere (the plan modal, another surface) reflects here immediately.
  const [liveTripCtx] = useTripContext();
  const tripStartDate = liveTripCtx.startDate || "";
  const tripEndDate = liveTripCtx.endDate || "";
  // Ledger `2026-09-04-one-modal-many-doors`: the cart header's "Edit trip" is a DOOR of the one
  // planning modal, opened through the one opener — not a second dialog this page mounts itself.
  const { open: openPlanModal } = usePlanning();
  const [tripTravelers, setTripTravelers] = useState(() => {
    const t = getTripContext().travelers;
    return t && t > 0 ? t : 2;
  });

  // Guest cart pending items (stored when unauthenticated users click add-to-cart)
  const [guestPendingIds, setGuestPendingIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("traveloure_guest_cart_pending") || "[]");
    } catch { return []; }
  });
  const [migrationDone, setMigrationDone] = useState(false);
  const migrationStartedRef = useRef(false);

  // Initialize guest session ID on first visit (ensures localStorage entry exists)
  useEffect(() => {
    getGuestSessionId();
  }, []);

  // Migrate guest cart items to DB after sign-in.
  // Only clears IDs that successfully POST; keeps failed ones for retry and surfaces an error.
  // migrationStartedRef prevents re-entry; migrationDone flips only after all POSTs settle
  // so "Prepare Trip" cannot fire against a not-yet-migrated cart.
  useEffect(() => {
    if (authLoading || !user || guestPendingIds.length === 0 || migrationStartedRef.current) return;
    migrationStartedRef.current = true;
    Promise.all(
      guestPendingIds.map(async (serviceId) => {
        try {
          await apiRequest("POST", "/api/cart", { serviceId, quantity: 1 });
          return { serviceId, ok: true };
        } catch (err) {
          console.error("[Cart] Failed to migrate guest cart item:", serviceId, err);
          return { serviceId, ok: false };
        }
      })
    ).then((results) => {
      const failedIds = results.filter((r) => !r.ok).map((r) => r.serviceId);
      if (failedIds.length > 0) {
        localStorage.setItem("traveloure_guest_cart_pending", JSON.stringify(failedIds));
        setGuestPendingIds(failedIds);
      } else {
        localStorage.removeItem("traveloure_guest_cart_pending");
        setGuestPendingIds([]);
      }
      if (results.some((r) => r.ok)) {
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      }
      setMigrationDone(true);
    });
  }, [user, authLoading, guestPendingIds]);

  // Load experience context on mount.
  // Only apply an experienceSlug filter when the context has an explicit slug —
  // i.e. the user arrived via an experience-template flow. In all other cases
  // (direct /cart visit, general browsing) we leave experienceSlug null so the
  // API returns every item for the user rather than a narrow slug-filtered subset.
  // Previously this effect set a synthetic fallback like "general" or
  // "travel_paris" which caused the server to exclude items stored under real
  // experience slugs, making the cart appear empty even though the TripStrip
  // (which fetches without a slug) correctly showed a non-zero count.
  // #1188: read the slug from the LIVE trip context, not a one-time snapshot at mount. On a hard
  // refresh the page mounts before sign-in has bound the member's own context, so the snapshot
  // read the guest entry, found no slug, and never loaded the events and transfers held under it —
  // they looked gone after every refresh. Re-running when the live value arrives restores them.
  const liveExperienceSlug = liveTripCtx.experienceSlug;
  useEffect(() => {
    if (liveExperienceSlug) {
      setExperienceSlug(liveExperienceSlug);
    }
    // No slug → experienceSlug stays null → fetches all items unfiltered.
  }, [liveExperienceSlug]);

  // Header title + the optimize/payment/comparison request assembly's `comparisonContext.destination`
  // BOTH derive from this ONE live selector (liveTripCtx, the useTripContext() hook above) — never a
  // separate frozen-at-mount snapshot. A one-time useState+effect here previously froze this value at
  // page load, so it could silently disagree with `ctx.tripId` (read fresh via getTripContext() at
  // request time) once the trip context changed later on the same page visit — "two reads that can
  // disagree" on which trip is active. Deriving it every render from the same hook the rest of the
  // page's live trip state (tripStartDate/tripEndDate above) already uses closes that gap.
  const experienceTitle = liveTripCtx.title || liveTripCtx.experienceType || null;

  // RC-9 (ledger 2026-09-26-rc9-external-cart-lines): the `externalCart_<slug>` sessionStorage
  // side-cart is GONE. Partner picks are server cart rows (content lines) and arrive on the ONE
  // `GET /api/cart` read below with every other line; nothing here reads or writes that key, and
  // whatever an old tab left under it is not migrated (it was never durable).

  // Check for step query param and stored optimization preview on mount
  // CON-A.P1: experience-template now hands off an OptimizationPreview (free heuristic).
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const step = params.get("step");

    if (step === "optimize" || step === "payment") {
      const stored = sessionStorage.getItem("optimizationPreview");
      if (stored) {
        try {
          const preview: OptimizationPreview = JSON.parse(stored);
          setOptimizationPreview(preview);
          sessionStorage.removeItem("optimizationPreview");
          setFlowStep(step as FlowStep);
        } catch (e) {
          console.error("Failed to parse stored optimization preview");
          setFlowStep("cart");
          toast({
            variant: "destructive",
            title: "Unable to load optimization preview",
            description: "Please generate itinerary again",
          });
        }
      } else {
        setFlowStep("cart");
        toast({
          title: "Optimization required",
          description: "Please click 'Generate Itinerary' to see your optimized plan"
        });
      }
    }
  }, [searchString, toast]);

  const [checkoutPaymentIntent, setCheckoutPaymentIntent] = useState<{
    clientSecret: string;
    paymentIntentId: string;
    amount: number;
  } | null>(null);
  const [checkoutBookingIds, setCheckoutBookingIds] = useState<string[]>([]);
  const checkoutStartedRef = useRef(false);
  const paymentCompletedRef = useRef(false);
  const bookingCompletedRef = useRef(false);
  const checkoutAnalyticsRef = useRef({ item_count: 0, has_scheduled_item: false, booking_type: "service" });
  // FP-4: once /api/checkout succeeds it clears the cart server-side (bookings are
  // created payment_pending before the Stripe charge), so the live cart query goes
  // empty right under the payment step. Snapshot the real checkout response here so
  // the Order Review + fee breakdown the traveler sees while entering card details
  // reflects what they're actually about to pay — not an empty cart or the pre-checkout
  // (concierge-fee-less) estimate. Server-derived fields only, no invented numbers (§13/§14).
  const [checkoutOrderSnapshot, setCheckoutOrderSnapshot] = useState<{
    items: CartItem[];
    subtotal: string;
    platformFee: string;
    conciergeFee: string;
    travelSurcharge: string;
    // Ledger 2026-09-08-cart-fee-line: the ruled traveler service fee that actually rode this
    // charge (0 per covered line), disclosed by /api/checkout so the shown lines add up to the
    // amount Stripe took. Older responses omit it — read as absent, never as zero-of-record.
    travelerFee?: string;
    total: string;
  } | null>(null);
  // FP-4: C3 slot-conflict — which cart item(s) (by serviceId) the last checkout
  // attempt flagged as slot_unavailable, so the traveler sees WHICH item to fix
  // instead of just a toast that vanishes.
  const [flaggedSlotItemIds, setFlaggedSlotItemIds] = useState<Set<string>>(new Set());

  // ── Start Planning flow ──────────────────────────────────────────────────
  const [showPlanningDialog, setShowPlanningDialog] = useState(false);
  const [planningTripMode, setPlanningTripMode] = useState<"existing" | "new">("existing");
  const [planningTripId, setPlanningTripId] = useState<string>("");
  const [newTripName, setNewTripName] = useState("");
  const [newTripDestination, setNewTripDestination] = useState("");
  const [selectedPlanItemIds, setSelectedPlanItemIds] = useState<Set<string>>(new Set());
  const [displayCurrency, setDisplayCurrency] = useState<string>(
    () => user?.preferredCurrency || localStorage.getItem("traveloure_currency") || "USD"
  );

  // Sync displayCurrency from user profile when it loads (overrides localStorage if user has a preference)
  useEffect(() => {
    if (user?.preferredCurrency && user.preferredCurrency !== displayCurrency) {
      setDisplayCurrency(user.preferredCurrency);
    }
  }, [user?.preferredCurrency]);

  // Single source of truth (§13): this is the SAME unfiltered GET /api/cart query,
  // under the identical react-query key, that TripStrip's cart chip reads — so "Your
  // Cart" can never show fewer items/less money than the chip that links here.
  //
  // Previously this fetched `/api/cart?experience=${experienceSlug}`, server-side
  // filtered to items tagged with the CURRENT TripContext.experienceSlug (+ unslugged
  // items). TripContext.experienceSlug is sticky (sessionStorage, mirrored to the
  // server via trip-context.ts) and drifts independently of what's actually in the
  // cart: browsing a second, unrelated experience template after adding real items
  // updates the context's slug without touching those items' stored slug, so the
  // filtered fetch silently excluded them — "Your cart is empty" here while the chip
  // (which always reads the full, unfiltered cart) correctly showed a nonzero count
  // and total. Root-caused + reproduced against a real cart (see the trip-strip
  // divergence writeup); the matching server-side defect — unslugged adds were being
  // stamped with the literal string "general" instead of left NULL, defeating
  // storage.getCartItems()'s own "unslugged items belong in every experience view"
  // fallback — is fixed in routes.ts POST /api/cart. Fixing the query here is the
  // durable half: it can't diverge from the chip regardless of what any experience
  // slug (past, present, or a poisoned trip_contexts row) says.
  const { data: cart, isLoading } = useQuery<CartData>({
    queryKey: ["/api/cart"],
    queryFn: async () => {
      const guestId = localStorage.getItem(GUEST_SESSION_STORAGE_KEY);
      const headers: Record<string, string> = {};
      if (guestId) headers["X-Guest-Session"] = guestId;
      const res = await fetch("/api/cart", { credentials: "include", headers });
      if (!res.ok) throw new Error("Failed to fetch cart");
      return res.json();
    },
    enabled: !authLoading,
  });

  const checkoutLineIds = (cart?.items ?? []).filter((item) => !!item.service).map((item) => item.id);
  const checkoutLineKey = checkoutLineIds.slice().sort().join(",");
  useEffect(() => {
    if (isLoading) return;
    setCheckoutIdempotencyKey((prev) =>
      readOrMintCheckoutKey(typeof sessionStorage === "undefined" ? null : sessionStorage, checkoutLineIds, prev),
    );
  }, [isLoading, checkoutLineKey]);

  // L1: when the trip-level date range isn't set yet, a room-stay item's own dates
  // are real trip dates too — falling back to them keeps the "Add your travel dates"
  // banner/nudge from claiming no dates exist when one is plainly visible in the cart.
  const roomStayFallbackDates = (() => {
    if (tripStartDate && tripEndDate) return null;
    const stays = (cart?.items || [])
      .map((item) => getRoomStay(item))
      .filter((s): s is { checkIn: string; checkOut: string; nights: number } => !!s);
    if (stays.length === 0) return null;
    const checkIns = stays.map((s) => s.checkIn).sort();
    const checkOuts = stays.map((s) => s.checkOut).sort();
    return { start: checkIns[0], end: checkOuts[checkOuts.length - 1] };
  })();
  const effectiveTripStartDate = tripStartDate || roomStayFallbackDates?.start || "";
  const effectiveTripEndDate = tripEndDate || roomStayFallbackDates?.end || "";

  const { data: userTrips = [] } = useQuery<any[]>({
    queryKey: ["/api/trips"],
    enabled: !!user && showPlanningDialog,
  });

  const { data: exchangeRatesData } = useQuery<{ base: string; rates: Record<string, number>; cachedAt: number }>({
    queryKey: ["/api/exchange-rates"],
    staleTime: 60 * 60 * 1000,
  });

  // B2 one-click: does this traveler have a vaulted card? Drives (a) `useSavedCard` on the
  // checkout POST and (b) honest button copy — the button that CHARGES must say so. The endpoint
  // degrades to { available:false, methods:[] } on any failure, so absence of data simply means
  // the normal two-step flow; one-click is only ever an upgrade, never a gate.
  const { data: savedMethodsData } = useQuery<{
    available: boolean;
    defaultPaymentMethodId: string | null;
    methods: SavedPaymentMethod[];
  }>({
    queryKey: ["/api/me/payment-methods"],
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });
  const savedMethods = savedMethodsData?.available ? savedMethodsData.methods : [];
  const [payWithNewCard, setPayWithNewCard] = useState(false);
  const [chosenCardId, setChosenCardId] = useState<string | null>(null);
  // One-click charges a card the traveler chose: their default, or one they picked in the
  // list below. The newest vaulted card is not a stand-in for a missing default.
  const selectedSavedCard = payWithNewCard
    ? null
    : savedMethods.find((m) => m.id === (chosenCardId ?? savedMethodsData?.defaultPaymentMethodId)) ?? null;
  const clickChargesSaved = !!selectedSavedCard && savedMethodConfirmsOnClick(selectedSavedCard);

  const convertToItineraryMutation = useMutation({
    mutationFn: async (payload: {
      tripId?: string;
      newTripName?: string;
      destination?: string;
      cartItemIds: string[];
    }) => {
      const res = await apiRequest("POST", "/api/cart/convert-to-itinerary", payload);
      return res.json();
    },
    onSuccess: (data: { tripId: string; convertedCount: number }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      // RC-7: the conversion may have created a plan — every loaded plan list must see it.
      void refreshPlanLists(queryClient);
      toast({
        title: `${data.convertedCount} item${data.convertedCount !== 1 ? "s" : ""} added to your trip!`,
        description: "View and arrange them in your trip itinerary.",
      });
      setShowPlanningDialog(false);
      setLocation(`/plans/${data.tripId}`);
    },
    onError: () => {
      toast({ variant: "destructive", title: "Failed to add items to trip" });
    },
  });

  // Ledger 2026-09-24-cart-two-paths: BUYING or PLANNING, decided once (cart-intent.ts). A Book
  // button lands here with `?intent=buy` and goes straight to the payment step, where every line
  // is listed and removable until payment starts (option A: the whole cart is checked out).
  const urlCartIntent = readCartIntentParam(searchString);
  const cartIntent = resolveCartIntent({ urlIntent: urlCartIntent, items: cart?.items ?? [] });
  const buyNowAppliedRef = useRef(false);
  useEffect(() => {
    if (urlCartIntent !== "buy" || buyNowAppliedRef.current) return;
    if (isLoading || (cart?.items?.length || 0) === 0) return;
    buyNowAppliedRef.current = true;
    setFlowStep((step) => (step === "cart" ? "payment" : step));
  }, [urlCartIntent, isLoading, cart?.items?.length]);
  const orderLinesRemovable = canRemoveBeforePayment({
    paymentStarted: !!checkoutPaymentIntent,
    orderSnapshotted: !!checkoutOrderSnapshot,
  });

  // Redirect payment step to cart if no platform items exist (a cart of only partner/content lines
  // has nothing checkout can charge — it skips every line with no listing).
  // But skip this check if we already have a payment intent (post-checkout state)
  // RC-9: partner lines are server rows now, so "no platform items" is "no line with a listing",
  // not "an empty cart"; and the words no longer send the traveler off-site (§16).
  const platformLineCount = (cart?.items || []).filter((i) => !isContentCartLine(i) || !!i.service).length;
  useEffect(() => {
    if (flowStep === "payment" && !isLoading && platformLineCount === 0 && !checkoutPaymentIntent) {
      setFlowStep("cart");
      toast({
        title: "Nothing to pay for here",
        description: "Partner items aren't platform bookings — add them to a plan. Checkout needs at least one platform service."
      });
    }
  }, [flowStep, platformLineCount, isLoading, toast, checkoutPaymentIntent]);

  // D-14: ONE line-update mutation, two fields. Which of `quantity` / `partySize` a line's control
  // writes is decided by `archetypeAsks` at the render below — never by a second mutation.
  const updateItemMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { quantity?: number; partySize?: number | null } }) => {
      return apiRequest("PATCH", `/api/cart/${id}`, patch);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Failed to update item" });
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/cart/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      toast({ title: "Item removed from cart" });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Failed to remove item" });
    },
  });

  // "Frequently booked together" in-place add: the upsell slot resolves each
  // candidate to a concrete approved listing server-side; adding it is the same
  // POST /api/cart { serviceId } as any service add — the server derives the
  // price from the catalog, never from this client (§14).
  const [addingUpsellId, setAddingUpsellId] = useState<string | null>(null);
  const addUpsellMutation = useMutation({
    mutationFn: async (c: { offeringId: string; bookable?: { serviceId: string } | null }) => {
      if (!c.bookable?.serviceId) throw new Error("No bookable service");
      setAddingUpsellId(c.offeringId);
      return apiRequest("POST", "/api/cart", { serviceId: c.bookable.serviceId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      toast({ title: "Added to your cart" });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Could not add item", description: "Please try again." });
    },
    onSettled: () => setAddingUpsellId(null),
  });

  const checkoutMutation = useMutation({
    onMutate: () => {
      // A fresh attempt supersedes any earlier slot flag — if the same item fails
      // again the error handler below re-flags it.
      setFlaggedSlotItemIds(new Set());
    },
    mutationFn: async () => {
      if ((cart?.items?.length || 0) === 0) {
        throw new Error("No platform items to checkout");
      }
      if (!checkoutIdempotencyKey) {
        throw new Error("Checkout is still preparing");
      }
      const res = await apiRequest("POST", "/api/checkout", {
        currency: displayCurrency,
        idempotencyKey: checkoutIdempotencyKey,
        // B2: ask for the off-session confirm only when a vaulted card is known to exist. The
        // server re-verifies independently (a stale/false claim here degrades to the interactive
        // sheet, never an error) and derives every amount from the claimed rows (§14).
        ...(clickChargesSaved && selectedSavedCard
          ? { useSavedCard: true, savedPaymentMethodId: selectedSavedCard.id }
          : {}),
        // S4: raw captured short-link code; the SERVER derives the attribution source
        // (direct | link | cross_sell) — the client never asserts it.
        ...(getAcquisitionRef() ? { ref: getAcquisitionRef() } : {}),
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      setVerificationRefusal(false);
      // Merge resolution (FP-4 × Replit TripStrip fix): the snapshot below MUST read the live
      // cart items BEFORE any invalidation empties them (FP-4), so the Replit branch's
      // top-of-function invalidation is dropped; its base-key ['/api/cart'] pattern (so the
      // TripStrip count updates — slug-scoped keys missed it) is applied to the invalidations
      // at the END of this handler instead. Both intents preserved.
      // Ruling 38 (truthfulness): a 2xx from /api/checkout is NOT by itself a booking.
      // `{duplicate:true}` with no paymentIntent means the server found a prior claim it could
      // not hand a payment sheet for — the old code fell into the `else` below and told the
      // traveler "Booking created!" then redirected to /bookings, which is how a checkout that
      // never obtained a PaymentIntent was reported as a success. Never again: no success copy
      // and no redirect unless there is something real behind it.
      if (!data.paymentIntent && data.duplicate) {
        setFlowStep("cart");
        toast({
          variant: "destructive",
          title: "Checkout couldn't be resumed",
          description:
            data.note ||
            "We couldn't reopen the payment for this checkout. Nothing has been charged — please refresh and try again.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        return;
      }
      const analyticsData = checkoutAnalyticsData(cart?.items || []);
      if (!checkoutStartedRef.current && (data.paymentIntent || (data.oneClick && data.status === "succeeded"))) {
        checkoutStartedRef.current = true;
        checkoutAnalyticsRef.current = analyticsData;
        trackEvent("checkout_started", {
          item_count: analyticsData.item_count,
          has_scheduled_item: analyticsData.has_scheduled_item,
        });
      }
      // B2 one-click: the off-session confirm already SUCCEEDED server-side — there is no
      // payment step left, and the clientSecret must NOT be confirmed again. Same polling
      // fallback as the interactive path (idempotent; the server promoted inline as actor
      // "checkout", so this converges instantly), then straight to the traveler's bookings.
      // ONE click total: the button below was the entire checkout.
      if (data.oneClick && data.status === "succeeded") {
        if (!paymentCompletedRef.current) {
          paymentCompletedRef.current = true;
          trackEvent("payment_completed", {
            flow: "cart_checkout",
            payment_method_type: "saved_card",
          });
        }
        if (!bookingCompletedRef.current) {
          bookingCompletedRef.current = true;
          trackEvent("booking_completed", {
            booking_type: analyticsData.booking_type,
            payment_required: true,
          });
        }
        const paidIds = data.bookings?.map((b: any) => b.booking?.id || b.id).filter(Boolean) || [];
        clearCheckoutKey(typeof sessionStorage === "undefined" ? null : sessionStorage, checkoutLineIds);
        confirmCheckoutPayment(
          paidIds,
          data.paymentIntent?.paymentIntentId,
        ).catch(() => {});
        toast({
          title: "Booked & paid",
          description: formatCardLabel(selectedSavedCard)
            ? `Charged to ${formatCardLabel(selectedSavedCard)}.`
            : "Charged to your saved payment method.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
        // #533: land on the confirmation page, which shows each booking's reference and status.
        setLocation(bookingConfirmationPath(data.bookings?.map((b: any) => b.booking?.id || b.id).filter(Boolean) || []));
        return;
      }
      // B2: `oneClick && requiresAction` (declined / bank demands 3DS) deliberately falls
      // through to the branch below — the returned clientSecret opens the normal payment sheet.
      if (data.paymentIntent) {
        // FP-4: snapshot the real, server-derived breakdown (incl. conciergeFee, which
        // the live GET /api/cart never computes) BEFORE invalidating — the cart is about
        // to lose its checked-out lines (checkout already cleared them server-side), but the payment step
        // still needs to show the traveler exactly what they're paying for.
        const piDollars =
          data.paymentIntent?.amount != null ? (Number(data.paymentIntent.amount) / 100).toFixed(2) : undefined;
        setCheckoutOrderSnapshot({
          items: cart?.items || [],
          subtotal: data.subtotal ?? cart?.subtotal ?? "0",
          platformFee: data.platformFee ?? "0",
          conciergeFee: data.conciergeFee ?? cart?.conciergeFee ?? "0",
          travelSurcharge: data.travelSurcharge ?? cart?.travelSurcharge ?? "0",
          travelerFee: data.travelerFee,
          total: data.total ?? piDollars ?? cart?.amountDue ?? cart?.total ?? "0",
        });
        setCheckoutPaymentIntent(data.paymentIntent);
        setCheckoutBookingIds(data.bookings?.map((b: any) => b.booking?.id || b.id).filter(Boolean) || []);
        setFlowStep("payment");
      } else {
        toast({ title: "Booking created!", description: "Your services have been booked." });
        setLocation("/bookings");
      }
      queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
      queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
    },
    onError: (error: any) => {
      const msg = String(error?.message ?? "");
      if (isEmailVerificationRefusal(error)) {
        setVerificationRefusal(true);
        setFlowStep("cart");
        return;
      }
      if (msg === "No platform items to checkout") {
        toast({ variant: "destructive", title: "No bookable items", description: "External bookings must be completed on provider websites." });
        return;
      }
      // L1b: the server's error body is JSON shaped `{ error, message, serviceId? }` inside
      // a `"<status>: <bodyText>"` message (see queryClient.ts throwIfResNotOk) — parse it so
      // the toast can carry the server's own, specific explanation instead of hiding it.
      let parsedBody: any = null;
      try {
        const jsonStart = msg.indexOf(": ");
        parsedBody = JSON.parse(jsonStart >= 0 ? msg.slice(jsonStart + 2) : msg);
      } catch { /* not JSON (network error, etc.) — falls through to the generic message below */ }

      const errorCode = parsedBody?.error as string | undefined;
      // Ruling 38: the payment provider could not be reached, or the claim expired before
      // payment started. In BOTH cases the server committed nothing — the cart is intact and a
      // retry is the correct next action, so say exactly that instead of the old generic
      // "Your payment could not be processed" (which was written for a charge that failed).
      if (errorCode === "payment_unavailable" || errorCode === "checkout_claim_expired") {
        setFlowStep("cart");
        toast({
          variant: "destructive",
          title: errorCode === "payment_unavailable" ? "Payment provider unavailable" : "Checkout expired",
          description:
            parsedBody?.message ||
            "Nothing was charged and nothing was booked. Your cart is intact — please try again.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        return;
      }
      if (isRequestOnlyReason(errorCode)) {
        // Ledger 2026-09-25-checkout-request-mode: a line the seller must accept first. Nothing was
        // claimed or charged; the refreshed cart names the line with a link to its listing.
        setFlowStep("cart");
        toast({
          variant: "destructive",
          title: "One item is booked by request",
          description:
            parsedBody?.message || REQUEST_ONLY_LINE_SENTENCE[errorCode],
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        return;
      }
      if (errorCode === "checkout_key_spent") {
        setFlowStep("cart");
        toast({
          variant: "destructive",
          title: "Start a new checkout",
          description:
            parsedBody?.message ||
            "This checkout has already been completed or has expired. Please start a new one.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        return;
      }
      if (errorCode === "slot_unavailable" || errorCode === "nights_unavailable") {
        // C3/§17: a picked availability slot or room-night filled between add-to-cart and
        // checkout — nothing was charged and no booking was created. Flag the specific item
        // (when the server told us which one) so the traveler sees WHICH item to fix instead
        // of just a toast that disappears.
        if (typeof parsedBody?.serviceId === "string") {
          setFlaggedSlotItemIds((prev) => new Set(prev).add(parsedBody.serviceId));
        }
        setFlowStep("cart");
        toast({
          variant: "destructive",
          title: errorCode === "nights_unavailable" ? "Those dates just booked" : "That time slot just booked",
          description: parsedBody?.message
            || "One of your items is no longer available for the dates/time you picked. Please pick another, or remove it.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
        return;
      }

      toast({
        variant: "destructive",
        title: "Checkout failed",
        description: parsedBody?.message || parsedBody?.detail
          || "Your payment could not be processed. You have not been charged — please try again.",
      });
    },
  });

  // RC-9: the subtotal is the SERVER's alone. A partner (content) line is on the server cart but
  // carries no price the platform can charge, so it adds nothing here — which is why the partner
  // notice below says those lines are not in this total (§13), rather than a client-stated figure
  // being summed in beside the server's.
  const platformSubtotal = parseFloat(cart?.subtotal || "0");
  const combinedSubtotal = platformSubtotal;
  // `cart.platformFee` is DELIBERATELY NOT read here (ledger 2026-09-08-cart-fee-line): it is the
  // provider's withheld commission, still returned by the server as disclosure of what the PROVIDER
  // pays, and it is neither a line on the buyer's summary nor a term of their total.
  const conciergeFee = parseFloat(cart?.conciergeFee || "0");
  // B1 (ruling 81): the server-derived travel surcharge for this cart (0 unless a surcharge listing
  // has a confirmed pickup outside its coverage). Shown as its own line; part of the total.
  const travelSurcharge = parseFloat(cart?.travelSurcharge || "0");
  // Ledger 2026-09-08-cart-fee-line (docs/ROADMAP.md §A A3): the traveler pays the price, the
  // concierge fee where it applies and real surcharges — the provider's commission (`platformFee`)
  // is a DEDUCTION FROM THE PAYOUT and is never a line added to the buyer, so it is neither shown
  // nor summed here. The server composes the same three terms (`composeTravelerCharge`), so this
  // figure and the charge cannot disagree.
  const combinedTotal = combinedSubtotal + conciergeFee + travelSurcharge;
  const totalItemCount = cart?.itemCount || 0;

  const exchangeRates = exchangeRatesData?.rates ?? {};
  const formatPrice = (usdAmount: number): string => {
    if (displayCurrency === "USD") return `$${usdAmount.toFixed(2)}`;
    const rate = exchangeRates[displayCurrency];
    if (!rate) return `$${usdAmount.toFixed(2)}`;
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: displayCurrency,
      maximumFractionDigits: displayCurrency === "JPY" ? 0 : 2,
      minimumFractionDigits: displayCurrency === "JPY" ? 0 : 2,
    }).format(usdAmount * rate);
  };

  // R144 (ledger `2026-09-27-service-fee-before-checkout`): the traveler service fee BEFORE checkout.
  // The amount is the server's; the ONE wording/omission rule decides whether a line is drawn.
  const travelerFeeDisplay = travelerFeePreviewDisplay(cart?.travelerFeePreview, formatPrice);
  const travelerFeeAddend = travelerFeePreviewAddend(travelerFeeDisplay);
  // The server's payable total when it could compose one; otherwise the same lines summed here.
  const payableTotal =
    cart?.amountDue != null && Number.isFinite(parseFloat(cart.amountDue))
      ? parseFloat(cart.amountDue)
      : combinedTotal + travelerFeeAddend;

  const handleCurrencyChange = (code: string) => {
    setDisplayCurrency(code);
    localStorage.setItem("traveloure_currency", code);
    if (user && updatePreferredCurrency) {
      updatePreferredCurrency(code);
    }
  };

  // Content items (Discover saves) — eligible for "Start planning"
  // Require both contentId AND contentType to be non-empty; do NOT use
  // contentMeta alone since addToCart always writes {} for all cart items.
  // RC-9: ONE predicate for "is this a content line" (`@shared/cart-content-line`), shared with the
  // server's admission and the experience template (§18 rule 1). These lines are also exactly the
  // rows checkout skips (`if (!item.service) continue;`), so the partner notice counts them.
  const contentItems = (cart?.items || []).filter(isContentCartLine);

  // Fix #970: the convert-to-trip control used to gate on `contentItems` alone (Discover
  // saves), so a cart holding ONLY a platform-service row (serviceId, no contentId/contentType)
  // had no "Start Planning" / "Add to Trip Itinerary" control at all — even though
  // POST /api/cart/convert-to-itinerary (W3) already converts service rows and preserves
  // providerServiceId on the created itinerary item. planCandidateItems mirrors that server
  // gate exactly (content OR a real service), so the control renders whenever the cart has
  // ANY convertible item.
  const planCandidateItems = (cart?.items || []).filter(
    (item) => isContentCartLine(item) || !!item.serviceId
  );

  const openPlanningDialog = () => {
    if (!user) { openSignInModal(); return; }
    setSelectedPlanItemIds(new Set(planCandidateItems.map((i) => i.id)));
    setPlanningTripMode("existing");
    setPlanningTripId("");
    setNewTripName("");
    // §13: `provider_services.location` defaults to the literal "Unknown" — that is the
    // absence of a location, not a place name, so it must never be used as a destination fallback.
    const firstServiceLocation = planCandidateItems.find((i) => i.serviceId)?.service?.location;
    setNewTripDestination(
      (contentItems[0]?.contentMeta as any)?.city ||
      (contentItems[0]?.contentMeta as any)?.location ||
      (firstServiceLocation && firstServiceLocation !== "Unknown" ? firstServiceLocation : "") ||
      ""
    );
    setShowPlanningDialog(true);
  };

  const handleConvertToItinerary = () => {
    const cartItemIds = Array.from(selectedPlanItemIds);
    if (cartItemIds.length === 0) {
      toast({ variant: "destructive", title: "Select at least one item" });
      return;
    }
    if (planningTripMode === "existing") {
      if (!planningTripId) {
        toast({ variant: "destructive", title: "Please select a trip" });
        return;
      }
      convertToItineraryMutation.mutate({ tripId: planningTripId, cartItemIds });
    } else {
      if (!newTripName.trim()) {
        toast({ variant: "destructive", title: "Please enter a trip name" });
        return;
      }
      // LD 42 D12 — A MINT MAY NOT INVENT A DESTINATION (ledger
      // `2026-09-15-d16-plan-holds-venues-and-content`). This field used to be optional and the
      // server wrote the literal "To be determined" in its place, which is a manufactured answer to
      // the one question `trips.destination` exists to record — and the fact the plan's market and
      // timezone are both derived from. The traveler is ASKED; the server refuses without it too,
      // so this check is the message, not the gate.
      if (!newTripDestination.trim()) {
        toast({ variant: "destructive", title: "Please enter a destination" });
        return;
      }
      convertToItineraryMutation.mutate({
        newTripName: newTripName.trim(),
        destination: newTripDestination.trim(),
        cartItemIds,
      });
    }
  };

  const [creatingComparison, setCreatingComparison] = useState(false);

  // Funnel PR2: best-effort nudge preview on the cart step (no toasts, no step
  // change — silently absent on failure). Re-runs when the cart contents change.
  useEffect(() => {
    if (flowStep !== "cart") return;
    const platformItems = cart?.items || [];
    if (platformItems.length === 0) {
      setCartNudge(null);
      return;
    }
    const ctxForEvent = getTripContext();
    const eventType: string | undefined = ctxForEvent.experienceType || ctxForEvent.eventType;
    const items = platformItems.map(previewItemForCartLine);
    let cancelled = false;
    fetch("/api/optimization-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ items, eventType }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => { if (!cancelled) setCartNudge(p); })
      .catch(() => { /* nudge is best-effort */ });
    return () => { cancelled = true; };
  }, [flowStep, cart?.items?.length]);

  // ── G4: Call heuristic preview before full optimization ──────────────────
  const fetchPreview = async () => {
    if (previewLoading) return;
    if (isLoading) {
      toast({ title: "Loading cart...", description: "Please wait a moment" });
      return;
    }
    const platformItems = cart?.items || [];
    if (platformItems.length === 0) {
      toast({ variant: "destructive", title: "Cart is empty", description: "Add items to your cart first" });
      return;
    }

    const ctxForEvent = getTripContext();
    const eventType: string | undefined = ctxForEvent.experienceType || ctxForEvent.eventType;

    const items = platformItems.map(previewItemForCartLine);

    setPreviewLoading(true);
    try {
      const res = await fetch("/api/optimization-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ items, eventType }),
      });
      if (!res.ok) throw new Error("Preview failed");
      const preview: OptimizationPreview = await res.json();
      setOptimizationPreview(preview);
      setOptimizationPayment(null);
      setFlowStep("optimize");
    } catch (err: any) {
      toast({ variant: "destructive", title: "Could not load preview", description: err.message });
    } finally {
      setPreviewLoading(false);
    }
  };

  // ── G6: Resolve (or auto-create) a trip before entering the optimize gate ─
  // The heavy lifting; runs once a trip date is known (already set, or just collected via the modal).
  const proceedOptimize = async (effStart: string, effEnd: string) => {
    setResolvingTrip(true);
    try {
      const ctxAtResolve = getTripContext();
      const ctxExperienceSlug = ctxAtResolve.experienceSlug || undefined;
      const ctxUserExperienceId = ctxAtResolve.userExperienceId || ctxAtResolve.id || undefined;
      const ctxDestination = ctxAtResolve.destination || ctxAtResolve.city || undefined;
      const ctxTripId = ctxAtResolve.tripId || undefined;

      const res = await fetch("/api/cart/resolve-trip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          experienceSlug: ctxExperienceSlug,
          userExperienceId: ctxUserExperienceId,
          tripId: ctxTripId,
          startDate: effStart || undefined,
          endDate: effEnd || undefined,
          destination: ctxDestination,
          travelers: ctxAtResolve.travelers || undefined,
          // RC-9: no `externalItems` descriptor list any more — partner picks are server content
          // lines, which this rail reads itself and turns into plan items through the ONE
          // projection (`materializeCartLinesAsItems`, LD 39).
        }),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error((e as any).message || "Could not prepare trip"); }
      const data = await res.json();
      const trip = data.trip;
      // RC-7: resolve-trip may have CREATED the plan it returns; refresh every loaded plan list.
      void refreshPlanLists(queryClient);

      setResolvedTrip(trip);
      setTripTitle(trip.title || "");
      setTripDestination(trip.destination || "");
      // The user's explicitly-set header dates WIN over a reused trip's stored dates — a returning
      // trip must not silently clobber a fresh edit. Fall back to the trip's dates only when the
      // header had none (defensive: handleOptimizeClick already requires them).
      setTripTravelers(trip.numberOfTravelers || 2);
      // Prefill "What are you planning?" from an existing template context
      // (wedding/proposal template flows keep their type); default "trip".
      {
        const ctx = getTripContext();
        setTripEventType(ctx.experienceType || ctx.eventType || "trip");
      }

      // Persist the resolved tripId — and the identity-coupled display fields it's
      // now bound to — into the context in ONE atomic switchTripContext call.
      // Money-adjacent invariant: this is the write that re-keys the context to
      // whichever trip resolve-trip actually returned, so `tripId` and the
      // destination/title shown on screen can never disagree afterward. A plain
      // merge (updateTripContext) here would only touch tripId/dates/travelers,
      // silently leaving destination/title/experienceType at whatever the LIVE
      // context held by the time this `await` resolved — which is not necessarily
      // `ctxAtResolve` (the snapshot that was actually sent to and used by
      // resolve-trip) if another write raced in during the network round-trip.
      // Pinning every identity field to `ctxAtResolve`/`trip` here closes that gap.
      // The user's explicit header dates WIN over a reused trip's stored dates;
      // fall back to the trip's dates only when none were set (dates derive from
      // the context hook, so this single write updates the header display too).
      switchTripContext({
        tripId: trip.id,
        destination: trip.destination || ctxAtResolve.destination,
        title: trip.title || ctxAtResolve.title,
        startDate: effStart || trip.startDate || undefined,
        endDate: effEnd || trip.endDate || undefined,
        travelers: trip.numberOfTravelers || ctxAtResolve.travelers || undefined,
        experienceType: ctxAtResolve.experienceType,
      });

      // Trip Details step removed (Trip-Strip P3): the strip + the plan modal own
      // trip state, so Continue goes straight into the optimization preview.
      await fetchPreview();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Trip preparation failed", description: err.message });
    } finally {
      setResolvingTrip(false);
    }
  };

  const handleOptimizeClick = async () => {
    if (!user) {
      openSignInModal();
      return;
    }
    if (previewLoading || resolvingTrip) return;
    if (isLoading) {
      toast({ title: "Loading cart...", description: "Please wait a moment" });
      return;
    }
    const platformItems = cart?.items || [];
    if (platformItems.length === 0) {
      toast({ variant: "destructive", title: "Cart is empty", description: "Add items to your cart first" });
      return;
    }

    // Every trip needs dates before it can be prepared. Dates live in the always-visible trip-date
    // header at the top of the cart (not a step, not a modal) — if unset, nudge the user there.
    // L1: fall back to a room-stay item's own dates first — the item already carries real
    // dates, so re-asking for them here would be the same "UI lies about state" bug.
    const effStart = effectiveTripStartDate;
    const effEnd = effectiveTripEndDate;
    if (!effStart || !effEnd) {
      openPlanModal();
      toast({ title: "Add your travel dates", description: "Set your trip dates to continue." });
      return;
    }
    if (new Date(effEnd) < new Date(effStart)) {
      toast({ variant: "destructive", title: "Invalid dates", description: "End date can't be before the start date." });
      return;
    }
    await proceedOptimize(effStart, effEnd);
  };

  // Fix #971: shared refusal handling for `POST /api/optimization-payments` — that endpoint now
  // runs the SAME `trip_empty_convert_cart` pre-flight `createComparison`'s
  // `POST /api/itinerary-comparisons` call already handled below (server/routes/optimization.routes.ts),
  // so a signed-in user with an empty trip and a full cart is refused BEFORE any Stripe call
  // instead of paying first and only finding out when the comparison is created. Both entry
  // points into that endpoint (the payment-sheet flow and the one-click saved-card flow) route
  // through this so the same guidance dialog opens either way. Returns true when the response
  // WAS this refusal — the caller stops there, having already surfaced the dialog.
  const handleOptimizationPaymentRefusal = (status: number, body: any): boolean => {
    if (status === 409 && body?.error === "trip_empty_convert_cart") {
      toast({
        title: "Add your cart to the trip first",
        description: "These items aren't on your trip yet, so there's nothing for the optimizer to work with.",
      });
      setShowPlanningDialog(true);
      return true;
    }
    return false;
  };

  // ── G3: Create Stripe PaymentIntent for the optimization fee ─────────────
  // Lane A (A1): the request/branching sequence lives in the SHARED optimization-gate
  // module now (client/src/lib/optimization-gate.ts) — one implementation for cart and
  // the slip's "Optimize this plan". This function keeps only cart-specific UI wiring.
  const requestOptimizationPayment = async () => {
    if (!user) {
      openSignInModal();
      return;
    }
    if (!optimizationPreview || optimizeUnavailable(optimizationPreview)) return;
    setPaymentLoading(true);
    try {
      // Send DB identifiers so the server derives the tier server-side
      const ctxAtPayment = getTripContext();
      const tripId: string | undefined = ctxAtPayment.tripId;
      const userExperienceId: string | undefined = ctxAtPayment.userExperienceId || ctxAtPayment.id;

      const outcome = await requestOptimizationGate({
        tripId,
        userExperienceId,
        destination: experienceTitle,
      });
      if (outcome.kind === "unavailable") {
        toast({ title: OPTIMIZE_UNAVAILABLE });
        return;
      }
      if (outcome.kind === "refused") {
        handleOptimizationPaymentRefusal(outcome.status, outcome.body);
        return;
      }
      if (outcome.kind === "free_rerun" || outcome.kind === "covered_by_pass") {
        // Skip payment for 24h free re-run
        await createComparison();
        return;
      }
      if (outcome.kind === "payment_sheet") {
        setOptimizationPayment(outcome.payment);
      }
    } catch (err: any) {
      toast({ variant: "destructive", title: "Payment setup failed", description: err.message });
    } finally {
      // Runs on every path out of this function — success, the refusal `return`, and the
      // catch — so "Setting up…" never hangs regardless of which of those fires.
      setPaymentLoading(false);
    }
  };

  // FP-2: one-click — charge the saved default card off-session, no payment sheet.
  // Tri-state per FP-1's contract: succeeded (skip straight to /confirm), requiresAction
  // (fall back to the sheet with the returned clientSecret), or the endpoint's normal
  // freeRerun short-circuit (identical to the sheet path).
  const payWithSavedCard = async () => {
    if (!user) {
      openSignInModal();
      return;
    }
    if (!optimizationPreview || optimizeUnavailable(optimizationPreview)) return;
    setOneClickLoading(true);
    try {
      const ctxAtPayment = getTripContext();
      const tripId: string | undefined = ctxAtPayment.tripId;
      const userExperienceId: string | undefined = ctxAtPayment.userExperienceId || ctxAtPayment.id;

      const outcome = await requestOptimizationGate({
        tripId,
        userExperienceId,
        destination: experienceTitle,
        useSavedCard: true,
      });
      if (outcome.kind === "unavailable") {
        toast({ title: OPTIMIZE_UNAVAILABLE });
        return;
      }
      if (outcome.kind === "refused") {
        handleOptimizationPaymentRefusal(outcome.status, outcome.body);
        return;
      }
      if (outcome.kind === "free_rerun" || outcome.kind === "covered_by_pass") {
        await createComparison();
        return;
      }
      if (outcome.kind === "paid") {
        toast({ title: "Payment successful", description: "Building your optimized itinerary..." });
        await handleOptimizationPaymentSuccess(outcome.paymentIntentId);
        return;
      }
      if (outcome.kind === "payment_sheet") {
        // Bank demands 3DS — fall back to the interactive sheet for this one charge.
        setOptimizationPayment(outcome.payment);
        return;
      }
      // No saved method after all (shouldn't happen if hasDefault was true) — fall back to the sheet.
      await requestOptimizationPayment();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Payment failed", description: err.message });
    } finally {
      setOneClickLoading(false);
    }
  };

  // Audit A3 (ledger `2026-10-25-cart-dates-gate`): a paid Optimize tap does not start while the plan's dates
  // are unconfirmed. With no resolved trip (the ?step= landing) the tap re-runs the entry, which resolves the
  // trip; no payment request is made. After the dates are saved, the cart's own copies agree, then the tap runs.
  const guardedPay = (guard: (run: (dates: PlanWindow) => void) => void, run: () => void) => {
    if (!resolvedTrip?.id) {
      void handleOptimizeClick();
      return;
    }
    guard((dates) => {
      updateTripContext({ startDate: dates.startDate, endDate: dates.endDate });
      setResolvedTrip((t) => (t ? { ...t, startDate: dates.startDate, endDate: dates.endDate, datesConfirmedAt: new Date().toISOString() } : t));
      run();
    });
  };

  // Called after optimization payment succeeds
  const handleOptimizationPaymentSuccess = async (paymentIntentId: string) => {
    await confirmOptimizationPayment(paymentIntentId);
    await createComparison(paymentIntentId);
  };

  const createComparison = async (optimizationPaymentId?: string) => {
    // Prevent double-clicks
    if (creatingComparison) return;
    
    const platformItems = cart?.items || [];
    // Wait for data to be ready
    if (isLoading) {
      toast({ title: "Loading cart...", description: "Please wait a moment" });
      return;
    }
    if (platformItems.length === 0) {
      toast({ variant: "destructive", title: "Cart is empty", description: "Add items to your cart first" });
      return;
    }
    setCreatingComparison(true);

    const experienceContext: TripContext | undefined = getTripContext();

    // Build baseline items from the server cart lines. RC-9: a partner pick is a content line on
    // this same read (there is no sessionStorage list to append), so it is described from its own
    // display envelope — never with a client-stated price (it has none; §14).
    const contentCity = (item: CartItem): string | null =>
      item.contentDisplay?.city || ((item.contentMeta as { city?: string } | null)?.city ?? null);
    const baselineItems = platformItems.map((item) =>
      isContentCartLine(item) && !item.service
        ? {
            name: item.contentDisplay?.name || (item.contentMeta as { name?: string } | null)?.name || item.contentId || "Item",
            category: item.contentType || "activity",
            price: "0",
            provider: "Partner",
            location: contentCity(item) || "",
            description: item.contentDisplay?.description || "",
          }
        : {
            name: item.service?.serviceName || "Service",
            category: item.service?.serviceType || "service",
            price: item.service?.price || "0",
            provider: item.service?.providerName || "Provider",
            location: item.service?.location || "",
            description: item.service?.shortDescription || "",
          },
    );

    // Derive destination from available data — the trip context, a listing's own location, then
    // a partner line's stated city. Nothing is guessed from a name (§13).
    const getComparisonDestination = () => {
      if (experienceContext?.destination) return experienceContext.destination;
      if (platformItems[0]?.service?.location) return platformItems[0].service.location;
      for (const item of platformItems) {
        if (!isContentCartLine(item)) continue;
        const city = contentCity(item);
        if (city) return city;
      }
      return null;
    };

    // §13 honest-or-absent (mirrors discover.tsx's createComparison): don't invent
    // "Your destination" — if nothing real resolves, block with a toast instead.
    const knownDestination = getComparisonDestination();
    if (!knownDestination) {
      toast({
        title: "Tell us where you're headed",
        description: "Add an item with a location, or start from a trip with a destination, so we know where to plan for.",
      });
      setCreatingComparison(false);
      return;
    }

    try {
      const comparison = await createComparisonRequest({
        title: experienceContext?.title || "My Trip",
        destination: knownDestination,
        startDate: experienceContext?.startDate || new Date().toISOString().split('T')[0],
        endDate: experienceContext?.endDate || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        budget: String(combinedTotal),
        // Real traveler count when known; otherwise omitted — server defaults to 1 (§13, no invented "2").
        ...(typeof experienceContext?.travelers === "number" ? { travelers: experienceContext.travelers } : {}),
        baselineItems,
        tripId: experienceContext?.tripId,
        userExperienceId: experienceContext?.userExperienceId || experienceContext?.id,
        optimizationPaymentId,
      });

      // The comparison opens on its review surface. For a plan-backed comparison that is the
      // plan's Versions board, which applies nothing (smoke 10, `2026-10-04-smoke10-fixes`); the
      // `?autoApply=1` this used to append was read by nothing and is gone (ledger
      // `2026-10-10-ss2d-pins`).
      setLocation(`/itinerary-comparison/${comparison.id}`);
    } catch (error: any) {
      // Lane 5b: the optimizer reads the TRIP now, so a full cart against an empty trip is a
      // specific, fixable state rather than a generic failure. The server names it; we open the
      // existing "add these to a trip" dialog instead of dead-ending on a red toast.
      // (Matching on the message body follows the `dispute_window_closed` precedent in
      // my-bookings.tsx — apiRequest throws `"<status>: <body>"`.)
      const msg = typeof error?.message === "string" ? error.message : "";
      if (msg.includes("trip_empty_convert_cart")) {
        toast({
          title: "Add your cart to the trip first",
          description: "These items aren't on your trip yet, so there's nothing for the optimizer to work with.",
        });
        setShowPlanningDialog(true);
        return;
      }
      console.error("Failed to create comparison:", error);
      toast({
        variant: "destructive",
        title: "Failed to generate itinerary",
        description: error?.message || "Please try again"
      });
    } finally {
      setCreatingComparison(false);
    }
  };

  const proceedToPayment = () => {
    setFlowStep("payment");
  };

  if (authLoading) {
    return (
      <div className={STANDALONE_PAGE_FRAME}>
        <Skeleton className="h-10 w-48 mb-6" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <>
    <div className={STANDALONE_PAGE_FRAME}>
        {/* Flow Steps Indicator — visited/reachable steps are clickable so the
            stepper doubles as navigation; steps the user hasn't unlocked yet
            stay muted and inert (you can't jump to Optimize before Trip
            details, or to Itinerary before an optimization exists). */}
        {(() => {
          const steps: Array<{ key: FlowStep; label: string; icon: ReactNode; reachable: boolean }> = [
            { key: "cart", label: "Cart", icon: <ShoppingCart className="w-4 h-4" />, reachable: true },
            { key: "optimize", label: "Optimize", icon: <Lock className="w-4 h-4" />, reachable: !!optimizationPreview },
            { key: "itinerary", label: "Itinerary", icon: <Sparkles className="w-4 h-4" />, reachable: !!optimizationResult },
            { key: "payment", label: "Payment", icon: <CreditCard className="w-4 h-4" />, reachable: (cart?.items?.length || 0) > 0 || !!checkoutPaymentIntent },
          ];
          return (
            <div className="flex items-center justify-center gap-2 mb-8 flex-wrap">
              {steps.map((s, i) => (
                <div key={s.key} className="flex items-center gap-2">
                  {i > 0 && <div className="w-8 h-px bg-border" />}
                  <button
                    type="button"
                    onClick={() => { if (s.reachable && s.key !== flowStep) setFlowStep(s.key); }}
                    disabled={!s.reachable}
                    className={`flex items-center gap-2 px-4 py-2 rounded-full transition-colors ${
                      flowStep === s.key
                        ? "bg-primary text-white"
                        : s.reachable
                          ? "bg-muted hover:bg-primary/15 hover:text-primary cursor-pointer"
                          : "bg-muted/60 text-muted-foreground/60 cursor-default"
                    }`}
                    data-testid={`step-pill-${s.key}`}
                  >
                    {s.icon}
                    <span className="text-sm font-medium">{s.label}</span>
                  </button>
                </div>
              ))}
            </div>
          );
        })()}

        <div className="flex items-center gap-4 mb-6">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-1.5 px-3"
            onClick={() => {
              if (flowStep === "cart") {
                window.history.back();
              } else if (flowStep === "optimize") {
                setFlowStep("cart");
                setOptimizationPreview(null);
                setOptimizationPayment(null);
              } else if (flowStep === "itinerary") {
                setFlowStep("cart");
              } else {
                // Payment: return to where the user actually came from — an
                // optimized itinerary if one exists, otherwise straight back to
                // the cart (the "Proceed to Payment" skip path). Previously this
                // always went to the Itinerary step, which is empty when the
                // user never optimized.
                setFlowStep(optimizationResult ? "itinerary" : "cart");
              }
            }}
            data-testid="button-back"
          >
            <ArrowLeft className="w-4 h-4" />
            {flowStep === "cart" ? "Back" :
              flowStep === "optimize" ? "Cart" :
              flowStep === "itinerary" ? "Cart" :
              optimizationResult ? "Itinerary" : "Cart"}
          </Button>
          <div className="flex flex-col">
            <StandalonePageTitle testId="text-page-title">
              {flowStep === "cart" && "Your cart"}
              {flowStep === "optimize" && "Unlock Full Optimization"}
              {flowStep === "itinerary" && "Your Optimized Itinerary"}
              {flowStep === "payment" && "Complete Payment"}
            </StandalonePageTitle>
            {flowStep === "cart" && (
              <span className="text-sm text-muted-foreground" data-testid="text-experience-context">
                {experienceTitle || "General"}
              </span>
            )}
          </div>
          {totalItemCount > 0 && flowStep === "cart" && (
            <Badge variant="secondary" data-testid="badge-item-count">{totalItemCount} items</Badge>
          )}
        </div>

        {/* Trip-date header — read-only summary of the strip-owned trip dates (P3b).
            Edits go through the one plan modal; the dates derive live from TripContext. */}
        {flowStep === "cart" && totalItemCount > 0 && (
          <div
            className="flex items-center gap-3 px-4 py-3 mb-4 rounded-lg border border-border bg-card"
            data-testid="header-trip-dates"
          >
            <Calendar className="w-4 h-4 text-primary shrink-0" />
            <span
              className={`text-sm flex-1 ${effectiveTripStartDate && effectiveTripEndDate ? "font-medium" : "text-muted-foreground"}`}
              data-testid="text-header-trip-dates"
            >
              {effectiveTripStartDate && effectiveTripEndDate
                ? `${format(parseISO(effectiveTripStartDate), "MMM d")} → ${format(parseISO(effectiveTripEndDate), "MMM d")}${
                    !tripStartDate || !tripEndDate ? " (from your room dates)" : ""
                  }`
                : "Add your travel dates"}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => openPlanModal()}
              data-testid="button-edit-trip"
            >
              Edit trip
            </Button>
          </div>
        )}

        {/* Guest nudge — only shown when unauthenticated and there are items. `totalItemCount`
            alone under-counts here: it's server-cart-derived (cart?.itemCount) plus external
            items, and never includes `guestPendingIds` — the localStorage-only items a genuine
            signed-out click writes via discover.tsx's saveToGuestCart (never POSTed to
            /api/cart, so they never reach cart?.itemCount). The empty-cart branch below and the
            "Generate itinerary" disabled-check already OR in guestPendingIds.length for the same
            reason; this banner — the one surface whose whole job is nudging a guest with a
            browser-local cart to sign in — had not, so it never fired for a real guest-cart-only
            visitor (2026-08-29 persona-nightly run #6, journey-guest.spec.ts step 5). */}
        {!user && !authLoading && (totalItemCount > 0 || guestPendingIds.length > 0) && flowStep === "cart" && (
          <div className="flex items-center gap-3 px-4 py-3 mb-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800" data-testid="banner-guest-nudge">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            {/* Ledger `2026-09-13-guest-cart-becomes-plan` (punchlist D-15): the affordance now
                says what signing in actually DOES. A guest is not missing optimization — a guest
                is missing a PLAN, and on sign-in the cart's lines become that plan's items
                (`POST /api/cart/resolve-trip` materializes them through the LD 39 projection
                module), which is what makes Optimize meaningful at all. The sign-in gate is
                checked BEFORE anything is minted (LD 42 D5) — this button opens the modal and
                creates nothing. §13: it promises a plan, which is what happens, and never
                promises an optimized one, which is a paid run the traveler has not asked for. */}
            <p className="text-sm text-amber-800 dark:text-amber-200 flex-1">
              Your cart is saved in this browser only.{" "}
              <button
                type="button"
                className="font-semibold underline hover:no-underline"
                onClick={() => openSignInModal()}
                data-testid="button-sign-in-nudge"
              >
                Sign in to keep it and turn it into a plan
              </button>
            </p>
          </div>
        )}

        {/* Guest nudge — empty cart prompt for unauthenticated users without items. Mirrors the
            banner-guest-nudge fix above: a guest with only localStorage guestPendingIds is not
            empty either, so it must be excluded here too or both banners would render at once. */}
        {!user && !authLoading && totalItemCount === 0 && guestPendingIds.length === 0 && flowStep === "cart" && !isLoading && !optimizationResult && (
          <div className="flex items-center gap-3 px-4 py-3 mb-4 rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950/20 dark:border-blue-800" data-testid="banner-guest-empty-nudge">
            <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0" />
            <p className="text-sm text-blue-800 dark:text-blue-200 flex-1">
              Build your plan first — no account needed.{" "}
              <button
                type="button"
                className="font-semibold underline hover:no-underline"
                onClick={() => openSignInModal()}
                data-testid="button-sign-in-empty"
              >
                Sign in to book
              </button>
            </p>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (cart?.items?.length || 0) === 0 && guestPendingIds.length === 0 && flowStep === "cart" && !optimizationResult ? (
          <Card>
            <CardContent className="py-12 text-center">
              <ShoppingCart className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
              <h2 className="text-xl font-semibold mb-2">Your cart is empty</h2>
              <p className="text-muted-foreground mb-6">Browse our services and add something you like</p>
              <Button asChild data-testid="button-browse-services">
                <Link href="/services">Browse Services</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Step 1: Cart View */}
            {flowStep === "cart" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2 space-y-4">
                  {/* Funnel PR2: optimization nudge — REAL preview metrics only (§13);
                      hidden when the preview finds no room to improve, or when the
                      fee row is disabled (`aiDisabled` — feeCents 0 is not a free run). */}
                  {cartIntent === "plan" && cartNudge && !optimizationResult &&
                    !optimizeUnavailable(cartNudge) &&
                    (cartNudge.estimatedSavingsPct > 0 || cartNudge.estimatedScheduleTighteningPct > 0) &&
                    (cartNudge.feeCents > 0 || cartNudge.freeRerun) && (
                    <button
                      type="button"
                      onClick={handleOptimizeClick}
                      disabled={resolvingTrip || previewLoading}
                      className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-left text-sm hover:bg-primary/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF385C]"
                      data-testid="cart-optimize-nudge"
                    >
                      <Sparkles className="w-4 h-4 text-primary flex-shrink-0" />
                      <span className="font-medium">
                        Preview: up to {cartNudge.estimatedSavingsPct}% savings
                        {cartNudge.estimatedCostDelta < 0 && (
                          <> (~{formatPrice(Math.abs(cartNudge.estimatedCostDelta))} less)</>
                        )}
                      </span>
                      {/* D5 (UX audit Jul 29): "Plan score" shown with no explanation of what
                          it measures — a real title tooltip closes that (display text only,
                          the underlying field name is unchanged). */}
                      <span
                        className="text-muted-foreground"
                        title="Plan score: how tightly scheduled and cost-efficient your current cart is, out of 100. Lower scores mean more room for the optimizer to improve it."
                      >
                        Plan score {cartNudge.currentScore}/100
                      </span>
                      <span className="ml-auto font-semibold text-primary whitespace-nowrap">
                        {cartNudge.freeRerun ? "Optimize free →" : `Optimize · ${formatPrice(cartNudge.feeCents / 100)} →`}
                      </span>
                    </button>
                  )}
                  {(cart?.items || []).map((item) => {
                    const isContent = isContentCartLine(item);
                    const contentDisplay = item.contentDisplay ?? (item.contentMeta ? {
                      name: (item.contentMeta as any).name || item.contentId || "Item",
                      imageUrl: (item.contentMeta as any).imageUrl || null,
                      city: (item.contentMeta as any).city || null,
                      description: (item.contentMeta as any).description || null,
                      price: (item.contentMeta as any).price || null,
                    } : null);

                    // Fix 2 (journey UI fixes): the backend deliberately marks a plan item routed
                    // through to checkout with contentType:"itinerary_item" (cart-projection.service.ts
                    // — EXTERNAL_PROJECTION_CONTENT_TYPE) whenever it has no providerServiceId. That's
                    // correct server-side; the bug was this component rendering it with the generic
                    // Discover badge/copy, which is simply false for something that came from the
                    // traveler's own trip plan, not a Discover save.
                    const isTripRoutedItem = item.contentType === "itinerary_item";
                    const contentTypeLabel = isTripRoutedItem ? "From your trip" : item.contentType === "gem" ? "Local Pick" : item.contentType === "hotel" ? "Hotel" : item.contentType === "activity" ? "Activity" : item.contentType === "event" ? "Event" : "Discover Item";

                    if (isContent && contentDisplay) {
                      return (
                        <Card key={item.id} data-testid={`cart-item-${item.id}`} className="border-primary/20">
                          <CardContent className="p-4">
                            <div className="flex gap-4">
                              {contentDisplay.imageUrl && (
                                <div className="w-16 h-16 rounded-lg overflow-hidden flex-shrink-0 bg-muted">
                                  <img src={contentDisplay.imageUrl} alt={contentDisplay.name} className="w-full h-full object-cover" />
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="font-semibold truncate" data-testid={`text-service-name-${item.id}`}>
                                    {contentDisplay.name}
                                  </h3>
                                  <Badge variant="outline" className="text-xs border-primary/40 text-primary flex-shrink-0">
                                    {contentTypeLabel}
                                  </Badge>
                                  {/* D-4: the item's KIND, from the ONE derivation (@shared/item-kind)
                                      every surface calls. A projected plan item names no service by
                                      construction in this branch, and the partner grounding rides the
                                      projection's display envelope, so `recommended` and `external`
                                      are told apart from the row's own facts rather than guessed. */}
                                  {isTripRoutedItem && (
                                    <Badge
                                      variant="outline"
                                      className="text-xs flex-shrink-0 text-muted-foreground"
                                      title={itemKindChipFor({
                                        providerServiceId: item.serviceId ?? null,
                                        affiliateProductId:
                                          ((item.contentMeta ?? {}) as any).affiliateProductId ?? null,
                                      }).blurb}
                                      data-testid={`badge-kind-${item.id}`}
                                    >
                                      {itemKindChipFor({
                                        providerServiceId: item.serviceId ?? null,
                                        affiliateProductId:
                                          ((item.contentMeta ?? {}) as any).affiliateProductId ?? null,
                                      }).label}
                                    </Badge>
                                  )}
                                </div>
                                {contentDisplay.description && (
                                  <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                                    {contentDisplay.description}
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-3 mt-1 text-sm text-muted-foreground">
                                  {contentDisplay.city && (
                                    <span className="flex items-center gap-1">
                                      <MapPin className="w-3 h-3" />
                                      {contentDisplay.city}
                                    </span>
                                  )}
                                  {/* D-4 (ruling 2026-09-15; ledger `2026-09-15-d4-item-kind-contract`):
                                      a TRIP-ROUTED line that names no `provider_services` row is a
                                      `recommended` or `external` item, and checkout skips it —
                                      `if (!item.service) continue;` in BOTH the subtotal and the
                                      booking-creation loops. A number printed beside it is a price
                                      nobody can charge, i.e. a claim (§13), so it is not printed:
                                      the KIND is shown instead, and the honest line below already
                                      says the row is not in this total. The number is hidden by the
                                      reader, never deleted from the row. A Discover-saved content
                                      line is a DIFFERENT shape (it still resolves at checkout) and
                                      keeps its price exactly as before. */}
                                  {contentDisplay.price && !isTripRoutedItem && (
                                    <span className="flex items-center gap-1 font-medium text-foreground">
                                      {contentDisplay.price}
                                    </span>
                                  )}
                                </div>
                                {/* Fix 3 (journey UI fixes): ground-truthed against /api/checkout
                                    (payments.routes.ts) — every content-type cart row (isContentItem,
                                    including this itinerary_item projection) is enriched with
                                    `service: null` (storage._enrichCartItems) and checkout's subtotal
                                    loop + booking-creation loop both `if (!item.service) continue;` —
                                    so this price is genuinely never added to the subtotal/total and no
                                    booking is created for it. "Will be resolved at checkout" was false
                                    for a trip-routed item (nothing resolves it); label it honestly. */}
                                <p className="text-xs text-muted-foreground mt-1">
                                  {isTripRoutedItem
                                    ? "Routed from your trip plan — shown for reference only, not included in this checkout total"
                                    : "Partner item — not a platform booking, so not included in this checkout total"}
                                </p>
                              </div>
                            </div>
                            <div className="flex justify-end mt-3">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive"
                                onClick={() => removeItemMutation.mutate(item.id)}
                                disabled={removeItemMutation.isPending}
                                data-testid={`button-remove-${item.id}`}
                              >
                                <Trash2 className="w-4 h-4 mr-1" />
                                Remove
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      );
                    }

                    const slotFlagged = !!(item.serviceId && flaggedSlotItemIds.has(item.serviceId));
                    // Ledger 2026-09-25-checkout-request-mode: the server's own reason, or nothing.
                    const requestOnlyReason = cart?.requestOnlyReasons?.[item.id];
                    // L1: a §17 property-room item is priced nights × rate, never
                    // quantity × price — mirror the server's own math (payments.routes.ts
                    // getRoomNights) so the display can never diverge from the charge.
                    const roomStay = getRoomStay(item);
                    const roomRate = parseFloat(item.service?.price || "0");
                    const roomTotal = roomStay ? roomRate * roomStay.nights : null;
                    // D-14: the line's own archetype answer — which count control to draw, and the
                    // honest unit noun where it draws none.
                    const lineAsks = archetypeAsks(item.service);
                    const lineUnitLabel = cartUnitLabel(lineAsks.rule) ?? "1";

                    return (
                    <Card key={item.id} data-testid={`cart-item-${item.id}`} className={slotFlagged ? "border-destructive/60" : undefined}>
                      <CardContent className="p-4">
                        {slotFlagged && (
                          <div
                            className="mb-3 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            data-testid={`banner-slot-unavailable-${item.id}`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>
                              This time slot was just booked by someone else. Pick a new time from the service page, or remove this item below.
                            </span>
                          </div>
                        )}
                        {isRequestOnlyReason(requestOnlyReason) && (
                          <div
                            className="mb-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                            data-testid={`banner-request-only-${item.id}`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>
                              {REQUEST_ONLY_LINE_SENTENCE[requestOnlyReason]}{" "}
                              {requestOnlyReason === "listing_requires_request" && item.serviceId && (
                                <Link
                                  href={requestOnlyListingHref(item.serviceId)}
                                  className="font-medium underline"
                                  data-testid={`link-request-listing-${item.id}`}
                                >
                                  Go to the listing
                                </Link>
                              )}
                            </span>
                          </div>
                        )}
                        <div className="flex gap-4">
                          <div className="flex-1">
                            <h3 className="font-semibold" data-testid={`text-service-name-${item.id}`}>
                              {item.service?.serviceName || "Unknown Service"}
                            </h3>
                            {item.service?.shortDescription && (
                              <p className="text-sm text-muted-foreground mt-1">
                                {item.service.shortDescription}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-3 mt-2 text-sm text-muted-foreground">
                              {serviceLocationLine(item.service?.location) && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3" />
                                  {serviceLocationLine(item.service?.location)}
                                </span>
                              )}
                              {roomStay ? (
                                <span className="flex items-center gap-1 font-medium text-foreground" data-testid={`text-room-dates-${item.id}`}>
                                  <Calendar className="w-3 h-3" />
                                  {format(parseISO(roomStay.checkIn), "MMM d")} → {format(parseISO(roomStay.checkOut), "MMM d")}
                                </span>
                              ) : parseTripDate(item.scheduledDate) ? (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  {format(parseTripDate(item.scheduledDate)!, "PPP")}
                                </span>
                              ) : null}
                            </div>
                            {roomStay ? (
                              <p className="text-sm text-muted-foreground mt-1.5" data-testid={`text-room-nights-${item.id}`}>
                                {roomStay.nights} night{roomStay.nights !== 1 ? "s" : ""} × {formatPrice(roomRate)} = {formatPrice(roomTotal || 0)}
                              </p>
                            ) : item.slotId && item.scheduledDate && (
                              <div
                                className="flex items-center gap-1 mt-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                                data-testid={`text-slot-held-${item.id}`}
                              >
                                <Lock className="w-3 h-3" />
                                Time slot held at checkout:{" "}
                                {item.slot?.date
                                  ? format(new Date(`${item.slot.date}T00:00:00`), "PPP")
                                  : format(parseTripDate(item.scheduledDate) ?? new Date(item.scheduledDate), "PPP")}
                                {item.slot?.startTime && (
                                  <span>
                                    {" · "}{item.slot.startTime}
                                    {item.slot.endTime ? `–${item.slot.endTime}` : ""}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-lg" data-testid={`text-price-${item.id}`}>
                              {formatPrice(roomStay ? (roomTotal || 0) : parseFloat(item.service?.price || "0"))}
                            </p>
                            {/* Locked Decision 56: a per-person place service says so; a per-booking
                                price (or one never stated) is the ordinary reading and says nothing. */}
                            {lineAsks.rule === "seats" && (
                              <p className="text-xs text-muted-foreground" data-testid={`text-price-basis-${item.id}`}>
                                per person
                              </p>
                            )}
                            {/* ── D-14 (ruling 2026-09-15): THE ARCHETYPE CHOOSES THE CONTROL ──────────
                                Which question this line asks is the ONE server-side derivation, read
                                here and never restated: a stay or a bundle is ONE unit whose GUESTS
                                vary; a scheduled place service is sold by the SEAT (so its seat count
                                IS its unit count, derived server-side); an artifact or async listing
                                is delivered once and asks neither. The previous test on `roomStay`
                                caught only the per-night case, so a bundle still drew a unit stepper
                                that multiplied its price. */}
                            {lineAsks.asksUnits ? (
                              <CartQuantityStepper
                                item={item}
                                pending={updateItemMutation.isPending}
                                value={lineAsks.unitsFollowParty ? (item.partySize ?? item.quantity) : item.quantity}
                                countLabel={cartCountLabel(lineAsks)}
                                onCommit={(count) =>
                                  updateItemMutation.mutate({
                                    id: item.id,
                                    patch: lineAsks.unitsFollowParty ? { partySize: count } : { quantity: count },
                                  })
                                }
                              />
                            ) : (
                              // No unit control at all — the honest count instead, from the same
                              // module, so the label and the rule cannot disagree.
                              <p className="text-xs text-muted-foreground mt-2" data-testid={`text-room-unit-${item.id}`}>
                                {lineUnitLabel}
                              </p>
                            )}
                            {lineAsks.asksParty && !lineAsks.unitsFollowParty && (
                              <CartPartyField
                                item={item}
                                pending={updateItemMutation.isPending}
                                onCommit={(partySize) => updateItemMutation.mutate({ id: item.id, patch: { partySize } })}
                              />
                            )}
                          </div>
                        </div>
                        {item.service?.surchargeMode && item.service.surchargeMode !== "none" && (
                          <PickupLocationField item={item} />
                        )}
                        <div className="flex justify-end mt-3">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            onClick={() => removeItemMutation.mutate(item.id)}
                            disabled={removeItemMutation.isPending}
                            data-testid={`button-remove-${item.id}`}
                          >
                            <Trash2 className="w-4 h-4 mr-1" />
                            Remove
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                    );
                  })}
                  
                  {/* Guest pending items — saved in localStorage before sign-in */}
                  {!user && guestPendingIds.map((serviceId) => (
                    <Card key={serviceId} data-testid={`cart-item-${serviceId}`} className="border-primary/20">
                      <CardContent className="p-4">
                        <div className="flex items-center gap-3">
                          <ShoppingCart className="w-8 h-8 text-muted-foreground shrink-0" />
                          <div className="flex-1">
                            <p className="font-semibold text-sm">Saved service</p>
                            <p className="text-xs text-muted-foreground mt-0.5">Sign in to view details and checkout</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            onClick={() => {
                              const updated = guestPendingIds.filter((id) => id !== serviceId);
                              localStorage.setItem("traveloure_guest_cart_pending", JSON.stringify(updated));
                              setGuestPendingIds(updated);
                            }}
                            data-testid={`button-remove-pending-${serviceId}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>

                <div className="lg:col-span-1 space-y-4">
                  <Card className="sticky top-4">
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle>Order Summary</CardTitle>
                        <Select value={displayCurrency} onValueChange={handleCurrencyChange}>
                          <SelectTrigger className="w-28 h-7 text-xs gap-1" data-testid="select-display-currency">
                            <Globe className="w-3 h-3 shrink-0" />
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {SUPPORTED_CURRENCIES.map(c => (
                              <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span data-testid="text-subtotal">{formatPrice(combinedSubtotal)}</span>
                      </div>
                      {conciergeFee > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Destination Concierge booking fee
                            <span className="block text-[11px] text-muted-foreground/80">powered by local experts</span>
                          </span>
                          <span data-testid="text-concierge-fee">{formatPrice(conciergeFee)}</span>
                        </div>
                      )}
                      {travelSurcharge > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Travel surcharge</span>
                          <span data-testid="text-travel-surcharge">{formatPrice(travelSurcharge)}</span>
                        </div>
                      )}
                      <TravelerFeePreviewRow display={travelerFeeDisplay} formatPrice={formatPrice} testId="text-traveler-fee-preview" />
                      <Separator />
                      <div className="flex justify-between font-bold text-lg">
                        <span>{travelerFeeDisplay?.kind === "charged" ? "Estimated total" : "Total"}</span>
                        <span data-testid="text-total">{formatPrice(payableTotal)}</span>
                      </div>
                      {displayCurrency !== "USD" && (
                        <p className="text-xs text-muted-foreground" data-testid="text-currency-disclaimer">
                          Prices shown and charged in {displayCurrency}.
                        </p>
                      )}
                    </CardContent>
                    {/* Cart cross-sell upsell slot */}
                    <div className="px-6 pb-0">
                      <UpsellSlot
                        surface="cart"
                        onAddBookable={(c) => addUpsellMutation.mutate(c)}
                        addingOfferingId={addingUpsellId}
                        contextPayload={user ? {
                          cartItems: (cart?.items ?? []).map((item: any) => ({
                            offeringId: item.serviceId ?? item.contentId ?? item.offeringId ?? String(item.id ?? ""),
                            categoryKey: item.category ?? item.itemType ?? item.contentType ?? "general",
                          })).filter((ci: any) => ci.offeringId),
                          userProfile: {
                            mobilityLevel: (user as any).mobility_level ?? (user as any).mobilityLevel ?? undefined,
                            budgetTier: (user as any).budget_tier ?? (user as any).budgetTier ?? undefined,
                            partySize: (user as any).default_party_size ?? (user as any).partySize ?? undefined,
                            interests: Array.isArray((user as any).interests) ? (user as any).interests : undefined,
                          },
                        } : undefined}
                      />
                    </div>
                    <CardFooter className="flex flex-col gap-3">
                      {planCandidateItems.length > 0 && (
                        <div
                          className={`w-full p-3 rounded-lg bg-gradient-to-r from-emerald-500/10 to-teal-500/10 border border-emerald-500/20 ${
                            cartIntent === "buy" ? "order-last" : ""
                          }`}
                        >
                          <div className="flex items-start gap-2 mb-2">
                            <Route className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                            <div>
                              <h4 className="text-sm font-medium">Add to Trip Itinerary</h4>
                              <p className="text-xs text-muted-foreground mt-1">
                                Add your {planCandidateItems.length} saved item{planCandidateItems.length !== 1 ? "s" : ""} directly to a trip itinerary.
                              </p>
                            </div>
                          </div>
                          <Button
                            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                            size="sm"
                            onClick={openPlanningDialog}
                            data-testid="button-start-planning"
                          >
                            <Route className="w-4 h-4 mr-2" />
                            Add to itinerary
                          </Button>
                        </div>
                      )}
                      {/* Cart-step primary: an honest step-forward CTA. The itinerary
                          cannot be generated from here — it needs confirmed trip
                          details and the optimize step first — so the "Generate
                          Itinerary" label lives on the step where generation
                          actually fires, not in the cart. */}
                      {/* Ledger 2026-09-24-cart-two-paths: a BUYING cart puts checkout first and
                          offers planning after it; a PLANNING cart keeps optimize first. Both
                          controls render either way — only their order and weight change. */}
                      <div
                        className={`w-full p-3 rounded-lg border ${
                          cartIntent === "buy"
                            ? "order-last border-border"
                            : "bg-gradient-to-r from-[#FF385C]/10 to-purple-500/10 border-primary/20"
                        }`}
                        data-testid={`cart-optimize-card-${cartIntent}`}
                      >
                        <div className="flex items-start gap-2 mb-2">
                          <Sparkles className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                          <div>
                            <h4 className="text-sm font-medium">
                              {cartIntent === "buy" ? "Planning a trip around these?" : <>Plan &amp; optimize this trip</>}
                            </h4>
                            <p className="text-xs text-muted-foreground mt-1">
                              {cartIntent === "buy"
                                ? "Optional: Optimize lays these out as days with alternatives. You don't need it to buy."
                                : "Next: Optimize lays your selections out as days with alternatives. Trip details live in the strip above — edit anytime."}
                            </p>
                          </div>
                        </div>
                        <Button
                          className={cartIntent === "buy" ? "w-full" : "w-full bg-primary hover:bg-primary/90"}
                          variant={cartIntent === "buy" ? "outline" : "default"}
                          size={cartIntent === "buy" ? "default" : "lg"}
                          onClick={handleOptimizeClick}
                          disabled={
                            previewLoading ||
                            resolvingTrip ||
                            (migrationStartedRef.current && !migrationDone) ||
                            ((cart?.items?.length || 0) === 0 && guestPendingIds.length === 0)
                          }
                          data-testid="button-generate-itinerary-comparison"
                        >
                          {(previewLoading || resolvingTrip) ? (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          ) : (
                            <MapPin className="w-4 h-4 mr-2" />
                          )}
                          {resolvingTrip
                            ? "Preparing trip..."
                            : previewLoading
                              ? "Analyzing your cart..."
                              : cartIntent === "buy"
                                ? "Plan & optimize instead"
                                : "Continue — Optimize"}
                        </Button>
                      </div>
                      {(cart?.items?.length || 0) > 0 && (
                        <>
                        {verificationRefusal && <EmailVerificationRefusal className="mb-3" />}
                        <div className={`w-full flex flex-col gap-3 ${cartIntent === "buy" ? "order-first" : ""}`}>
                          {cartIntent === "plan" && <Separator />}
                          <Button
                            variant={cartIntent === "buy" ? "default" : "outline"}
                            className={cartIntent === "buy" ? "w-full bg-primary hover:bg-primary/90" : "w-full border-2"}
                            size="lg"
                            onClick={() => setFlowStep("payment")}
                            data-testid="button-skip-to-payment"
                          >
                            <CreditCard className="w-5 h-5 mr-2" />
                            {cartIntent === "buy" ? "Checkout" : "Proceed to Payment"}
                          </Button>
                        </div>
                        </>
                      )}
                    </CardFooter>
                  </Card>
                </div>
              </div>
            )}

            {/* Step 1.5: Optimization Preview + Payment Gate */}
            {flowStep === "optimize" && optimizationPreview && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2 space-y-6">
                  {/* Preview estimate card */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-primary" />
                        Optimization Preview
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-muted-foreground">
                        We looked at your {cart?.items?.length || 0} items and found room to tighten the days. 
                        Unlock the full optimizer to get your personalised plan.
                      </p>

                      {/* Current score */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-medium">Current efficiency score</span>
                          <span className="text-sm font-bold text-primary">{optimizationPreview.currentScore}/100</span>
                        </div>
                        <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary transition-all"
                            style={{ width: `${optimizationPreview.currentScore}%` }}
                          />
                        </div>
                      </div>

                      {/* Estimate highlights */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {optimizationPreview.estimatedSavingsPct > 0 && (
                          <div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 p-3 text-center">
                            <TrendingDown className="w-5 h-5 text-green-600 mx-auto mb-1" />
                            <p className="text-xl font-bold text-green-700 dark:text-green-300">
                              ~{optimizationPreview.estimatedSavingsPct}%
                            </p>
                            <p className="text-xs text-muted-foreground">Potential savings</p>
                            {optimizationPreview.estimatedCostDelta < 0 && (
                              <p className="text-xs text-green-600 font-medium mt-0.5">
                                ~{formatPrice(Math.abs(optimizationPreview.estimatedCostDelta))} less
                              </p>
                            )}
                          </div>
                        )}
                        {optimizationPreview.estimatedScheduleTighteningPct > 0 && (
                          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 p-3 text-center">
                            <Clock className="w-5 h-5 text-blue-600 mx-auto mb-1" />
                            <p className="text-xl font-bold text-blue-700 dark:text-blue-300">
                              ~{optimizationPreview.estimatedScheduleTighteningPct}%
                            </p>
                            <p className="text-xs text-muted-foreground">Schedule improvement</p>
                          </div>
                        )}
                        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 p-3 text-center">
                          <Zap className="w-5 h-5 text-amber-600 mx-auto mb-1" />
                          <p className="text-sm font-bold text-amber-700 dark:text-amber-300 capitalize">
                            {optimizationPreview.complexityTier}
                          </p>
                          <p className="text-xs text-muted-foreground">Trip complexity</p>
                        </div>
                      </div>

                      {/* Score breakdown */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Score breakdown</p>
                        {(["balanceScore", "wellnessScore", "paceScore", "diversityScore"] as const).map(key => {
                          const labels: Record<string, string> = {
                            balanceScore: "Balance",
                            wellnessScore: "Wellness",
                            paceScore: "Pace",
                            diversityScore: "Diversity",
                          };
                          const val = optimizationPreview.metrics[key];
                          return (
                            <div key={key} className="flex items-center gap-3">
                              <span className="text-xs w-20 text-muted-foreground">{labels[key]}</span>
                              <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-primary/70 rounded-full"
                                  style={{ width: `${val}%` }}
                                />
                              </div>
                              <span className="text-xs w-8 text-right text-muted-foreground">{val}</span>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>

                  {/* Payment gate — show Stripe Elements after user clicks "Unlock" */}
                  {optimizationPayment && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <Lock className="w-5 h-5 text-primary" />
                          Pay Optimization Fee
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <StripeCheckout
                          heading={optimizeCheckoutHeading()}
                          paymentIntent={{
                            clientSecret: optimizationPayment.clientSecret,
                            paymentIntentId: optimizationPayment.paymentIntentId,
                            amount: optimizationPayment.feeCents,
                          }}
                          bookingIds={[]}
                          onSuccess={handleOptimizationPaymentSuccess}
                          onError={(err) => toast({ variant: "destructive", title: "Payment failed", description: err })}
                          onCancel={() => setOptimizationPayment(null)}
                        />
                      </CardContent>
                    </Card>
                  )}
                </div>

                {/* Sidebar CTA */}
                <div className="lg:col-span-1">
                  <Card className="sticky top-4">
                    <CardHeader>
                      <CardTitle className="text-base">Optimize</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <ul className="space-y-2 text-sm text-muted-foreground">
                        <li className="flex items-start gap-2">
                          <CheckCircle className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                          Days ordered for the shortest distance between stops
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                          3 alternative itinerary variants to compare
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                          Cost & wellness scoring for each variant
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                          {OPTIMIZE_RERUN_RULE}
                        </li>
                      </ul>

                      <Separator />

                      {optimizeUnavailable(optimizationPreview) ? (
                        <p className="text-sm text-foreground" data-testid="optimize-unavailable">
                          {OPTIMIZE_UNAVAILABLE}
                        </p>
                      ) : optimizationPreview.freeRerun ? (
                        <div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 p-3">
                          <div className="flex items-center gap-2 text-green-700 dark:text-green-300">
                            <RefreshCw className="w-4 h-4" />
                            <span className="text-sm font-semibold">Free re-run active!</span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">
                            You optimized recently — this run is on us.
                          </p>
                        </div>
                      ) : (
                        <div className="text-center">
                          <p className="text-2xl font-bold text-foreground">
                            {formatPrice(optimizationPreview.feeCents / 100)}
                          </p>
                          <p className="text-xs text-muted-foreground">one-time fee{displayCurrency !== "USD" ? ` · charged in ${displayCurrency}` : ""}</p>
                        </div>
                      )}

                      {/* FP-2: one-click when a default saved card exists and this isn't the
                          free re-run (nothing to charge there). Audit A3: every pay control is behind the dates gate. */}
                      <DatesGate
                        trip={{
                          id: resolvedTrip?.id ?? "",
                          startDate: effectiveTripStartDate,
                          endDate: effectiveTripEndDate,
                          datesConfirmed: cartOptimizeDatesConfirmed(resolvedTrip, getTripContext().tripId),
                        }}
                        action="Optimize"
                        testId="cart-optimize-dates-gate"
                      >
                      {(guard) => (
                      <>
                      {optimizeUnavailable(optimizationPreview) ? null : !optimizationPayment && !optimizationPreview.freeRerun && savedPayment.hasDefault && savedMethodConfirmsOnClick(savedPayment.defaultCard) ? (
                        <div className="space-y-2">
                          <Button
                            className="w-full bg-primary hover:bg-primary/90"
                            size="lg"
                            onClick={() => guardedPay(guard, () => void payWithSavedCard())}
                            disabled={oneClickLoading || paymentLoading || creatingComparison}
                            data-testid="button-pay-saved-card-optimization"
                          >
                            {oneClickLoading || creatingComparison ? (
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            ) : (
                              <Lock className="w-4 h-4 mr-2" />
                            )}
                            {creatingComparison
                              ? "Building..."
                              : oneClickLoading
                                ? "Charging..."
                                : `Pay ${formatPrice(optimizationPreview.feeCents / 100)} with ${formatCardLabel(savedPayment.defaultCard)}`}
                          </Button>
                          <button
                            type="button"
                            className="w-full text-center text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                            onClick={() => guardedPay(guard, () => void requestOptimizationPayment())}
                            disabled={oneClickLoading || paymentLoading || creatingComparison}
                            data-testid="button-use-different-card-optimization"
                          >
                            Use a different payment method
                          </button>
                          <p className="text-xs text-muted-foreground text-center">{ON_SESSION_CLICK_NOTE}</p>
                        </div>
                      ) : !optimizationPayment && (
                        <>
                        {savedPayment.defaultCard && !savedMethodConfirmsOnClick(savedPayment.defaultCard) ? (
                          <p className="text-xs text-muted-foreground text-center">{SAVED_APPLE_PAY_CLICK_NOTE}</p>
                        ) : null}
                        <Button
                          className="w-full bg-primary hover:bg-primary/90"
                          size="lg"
                          onClick={() => guardedPay(guard, () => void requestOptimizationPayment())}
                          disabled={paymentLoading || creatingComparison}
                          data-testid="button-unlock-optimization"
                        >
                          {paymentLoading || creatingComparison ? (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          ) : (
                            <Lock className="w-4 h-4 mr-2" />
                          )}
                          {optimizationPreview.freeRerun
                            ? (creatingComparison ? "Building..." : "Run Full Optimization")
                            : (paymentLoading ? "Setting up..." : "Unlock Full Optimization")
                          }
                        </Button>
                        </>
                      )}
                      </>
                      )}
                      </DatesGate>
                    </CardContent>
                  </Card>

                  {tripPlannerAvailable && (
                    <Card className="border border-border">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shrink-0">
                            <Zap className="w-4 h-4 text-white" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-foreground">Work with a Trip Planner</p>
                            <p className="text-xs text-muted-foreground">Let an expert handle every detail</p>
                          </div>
                        </div>
                        {/* Funnel PR2: carry the plan's context to the expert page — the
                            old bare link dropped the cart entirely (funnel audit). The
                            experts page consumes ?destination= (filters + search);
                            tripId rides along for the future full plan-handoff rail
                            (filed follow-up: expert sees the cart snapshot). */}
                        <Link href={`/experts?role=travel_expert${tripDestination ? '&destination=' + encodeURIComponent(tripDestination) : ''}${resolvedTrip?.id ? '&tripId=' + resolvedTrip.id : ''}`}>
                          <Button variant="outline" size="sm" className="w-full border-emerald-500 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30" data-testid="button-find-trip-planner">
                            Find a Trip Planner <ArrowLeft className="w-3.5 h-3.5 ml-1.5 rotate-180" />
                          </Button>
                        </Link>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            )}

            {/* Step 2: Itinerary & Optimized Plans */}
            {flowStep === "itinerary" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2 space-y-6">
                  {/* Optimization Score */}
                  {optimizationResult && (
                    <>
                      <Card>
                        <CardHeader>
                          <CardTitle className="flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-primary" />
                            Optimization Score
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="flex items-center gap-4">
                            <div className="text-4xl font-bold text-primary">
                              {optimizationResult.overallScore}%
                            </div>
                            <div className="flex-1">
                              <div className="h-3 bg-muted rounded-full overflow-hidden">
                                <div 
                                  className="h-full bg-primary transition-all"
                                  style={{ width: `${optimizationResult.overallScore}%` }}
                                />
                              </div>
                            </div>
                          </div>
                          {optimizationResult.summary && (
                            <p className="mt-4 text-muted-foreground">{optimizationResult.summary}</p>
                          )}
                          {optimizationResult.estimatedTotal.savings > 0 && (
                            <div className="mt-4 flex items-center gap-2 text-green-600 dark:text-green-400">
                              <DollarSign className="w-4 h-4" />
                              <span>Potential savings: ${optimizationResult.estimatedTotal.savings}</span>
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      {/* Recommendations */}
                      {optimizationResult.recommendations.length > 0 && (
                        <Card>
                          <CardHeader>
                            <CardTitle>Suggestions</CardTitle>
                          </CardHeader>
                          <CardContent>
                            <ul className="space-y-3">
                              {optimizationResult.recommendations.map((rec, i) => (
                                <li key={i} className="flex items-start gap-3">
                                  <CheckCircle className="w-5 h-5 text-green-500 flex-shrink-0 mt-0.5" />
                                  <div>
                                    <div className="font-medium">{rec.title}</div>
                                    <div className="text-sm text-muted-foreground">{rec.description}</div>
                                    {rec.potentialSavings && rec.potentialSavings > 0 && (
                                      <span className="text-xs text-green-600">Save ${rec.potentialSavings}</span>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </CardContent>
                        </Card>
                      )}

                      {/* Optimized Schedule */}
                      {optimizationResult.optimizedSchedule.length > 0 && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                              <Clock className="w-5 h-5" />
                              Optimized Schedule
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-4">
                              {optimizationResult.optimizedSchedule.map((item, i) => (
                                <div key={i} className="flex items-start gap-4 p-3 bg-muted/50 rounded-lg">
                                  <div className="text-sm font-medium text-muted-foreground w-16">
                                    {item.time}
                                  </div>
                                  <div className="flex-1">
                                    <div className="font-medium">{item.activity}</div>
                                    <div className="text-sm text-muted-foreground">{item.location}</div>
                                    {item.notes && <div className="text-xs text-muted-foreground mt-1">{item.notes}</div>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </CardContent>
                        </Card>
                      )}
                    </>
                  )}
                </div>

                <div className="lg:col-span-1">
                  <Card className="sticky top-4">
                    <CardHeader>
                      <CardTitle>Ready to Book?</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span>{formatPrice(combinedSubtotal)}</span>
                      </div>
                      {conciergeFee > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Destination Concierge booking fee
                            <span className="block text-[11px] text-muted-foreground/80">powered by local experts</span>
                          </span>
                          <span>{formatPrice(conciergeFee)}</span>
                        </div>
                      )}
                      <TravelerFeePreviewRow display={travelerFeeDisplay} formatPrice={formatPrice} testId="text-traveler-fee-preview-review" />
                      <Separator />
                      <div className="flex justify-between font-bold text-lg">
                        <span>{cart?.amountDue != null ? "Total" : travelerFeeDisplay?.kind === "charged" ? "Estimated total" : "Total"}</span>
                        <span data-testid="text-total-review">{formatPrice(payableTotal)}</span>
                      </div>
                    </CardContent>
                    <CardFooter className="flex-col gap-3">
                      {contentItems.length > 0 && (
                        <div className="w-full p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg" data-testid="notice-partner-lines">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                            <div className="text-sm text-amber-700 dark:text-amber-300">
                              {partnerLinesNotice(contentItems.length)}
                            </div>
                          </div>
                        </div>
                      )}
                      {(cart?.items?.length || 0) > 0 ? (
                        <Button
                          className="w-full bg-primary hover:bg-primary/90"
                          size="lg"
                          onClick={proceedToPayment}
                          data-testid="button-proceed-payment"
                        >
                          <CreditCard className="w-4 h-4 mr-2" />
                          Proceed to Payment
                        </Button>
                      ) : (
                        <div className="w-full text-center text-muted-foreground text-sm">
                          External bookings must be completed on provider websites
                        </div>
                      )}
                      {optimizationResult?.warnings && optimizationResult.warnings.length > 0 && (
                        <div className="w-full p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                            <div className="text-sm text-amber-700 dark:text-amber-300">
                              {optimizationResult.warnings[0]}
                            </div>
                          </div>
                        </div>
                      )}
                    </CardFooter>
                  </Card>
                </div>
              </div>
            )}

            {/* Step 3: Payment */}
            {flowStep === "payment" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2 space-y-6">
                  {/* Checkout add-ons — error-bounded so slot failure never blocks payment */}
                  <UpsellErrorBoundary fallback={null}>
                    <UpsellSlot
                      surface="checkout"
                      maxItems={2}
                      heading="Add to your booking"
                    />
                  </UpsellErrorBoundary>
                  {checkoutPaymentIntent ? (
                    <Card>
                      <CardHeader>
                        <CardTitle>Secure Payment</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <StripeCheckout
                          heading={BOOKING_CHECKOUT_HEADING}
                          paymentIntent={checkoutPaymentIntent}
                          bookingIds={checkoutBookingIds}
                          onSuccess={async (paymentIntentId) => {
                            clearCheckoutKey(
                              typeof sessionStorage === "undefined" ? null : sessionStorage,
                              checkoutLineIds,
                            );
                            // #213 (legacy-reconciliation lane): the CLIENT POLLING FALLBACK, which
                            // this flow never had. The webhook is the authoritative confirmation, but
                            // it is asynchronous (and undelivered in local dev), so poll bulk-status
                            // for it and, if it hasn't landed, drive the same shared promotion through
                            // confirm-payment. Both are idempotent — the server's atomic conditional
                            // is the guard, so a webhook arriving mid-poll simply wins and this
                            // becomes a no-op. Best-effort: never block the traveler's confirmation
                            // screen on it (the booking is already paid; the webhook will catch up).
                            await confirmCheckoutPayment(checkoutBookingIds, paymentIntentId).catch(() => {});
                            if (!paymentCompletedRef.current) {
                              paymentCompletedRef.current = true;
                              trackEvent("payment_completed", {
                                flow: "cart_checkout",
                                payment_method_type: "card",
                              });
                            }
                            if (!bookingCompletedRef.current) {
                              bookingCompletedRef.current = true;
                              trackEvent("booking_completed", {
                                booking_type: checkoutAnalyticsRef.current.booking_type,
                                payment_required: true,
                              });
                            }
                            queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
                            toast({ title: "Payment successful!" });
                            // #533: the confirmation page shows each booking's reference and whether
                            // it is confirmed or still waiting on the provider — the toast no longer
                            // claims "confirmed" for a request-to-book listing.
                            setLocation(bookingConfirmationPath(checkoutBookingIds));
                          }}
                          onError={(error) => {
                            // The form itself says whether this attempt is closed (a real decline)
                            // or still open (an incomplete card field) — the toast only names the error.
                            toast({ variant: "destructive", title: "Payment didn't go through", description: error });
                          }}
                          onCancel={() => {
                            // FP-4: this used to jump to the "itinerary" step, which is only ever
                            // populated by a full-optimization run this flow doesn't produce — landing
                            // there showed an empty page with no way back to the pending payment.
                            // The booking was already created payment_pending server-side before this
                            // Stripe step; staying here (same clientSecret) lets the traveler retry
                            // immediately instead of losing track of it.
                            toast({
                              title: "Payment not completed",
                              description: "Your booking is saved and pending payment. Retry above, or finish it later from My Bookings.",
                            });
                          }}
                        />
                      </CardContent>
                    </Card>
                  ) : (
                    <Card>
                      <CardHeader>
                        <CardTitle>Payment Method</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="border rounded-lg p-4 flex items-center gap-4 bg-muted/30">
                          <CreditCard className="w-8 h-8 text-muted-foreground" />
                          <div className="flex-1">
                            <div className="font-medium">Credit / Debit Card</div>
                            <div className="text-sm text-muted-foreground">Secure payment via Stripe</div>
                          </div>
                          <Badge variant="secondary">Selected</Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Your payment information is processed securely. Card details are stored by Stripe, not on Traveloure.
                        </p>
                      </CardContent>
                    </Card>
                  )}

                  <Card>
                    <CardHeader>
                      <CardTitle>Order Review</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {orderLinesRemovable && (cart?.items?.length || 0) > 1 && (
                        <p className="text-sm text-muted-foreground mb-3" data-testid="text-order-review-whole-cart">
                          Everything below is checked out together. Remove anything you don't want to buy now.
                        </p>
                      )}
                      <div className="space-y-3">
                        {(checkoutOrderSnapshot ? checkoutOrderSnapshot.items : (cart?.items || [])).map((item) => {
                          // L1: same nights × rate math as the cart step — the Order Review
                          // must not repeat the quantity-based lie for a room stay.
                          const roomStay = getRoomStay(item);
                          const rate = parseFloat(item.service?.price || "0");
                          // Locked Decision 56: the units the CHARGE multiplies by — the ONE shared reading
                          // (`cartLineUnitCount`), so a per-booking line never displays a stale seat count.
                          const lineTotal = roomStay ? rate * roomStay.nights : rate * cartLineUnitCount(item.service, item.quantity);
                          return (
                            <div key={item.id} className="flex justify-between items-center py-2 border-b last:border-0">
                              <div>
                                <div className="font-medium">
                                  {item.service?.serviceName ??
                                    item.contentDisplay?.name ??
                                    (item.contentMeta as { name?: string } | null)?.name ??
                                    "Item"}
                                </div>
                                <div className="text-sm text-muted-foreground">
                                  {roomStay
                                    ? `${format(parseISO(roomStay.checkIn), "MMM d")} → ${format(parseISO(roomStay.checkOut), "MMM d")} · ${roomStay.nights} night${roomStay.nights !== 1 ? "s" : ""}`
                                    : `Qty: ${cartLineUnitCount(item.service, item.quantity)}`}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="font-medium">
                                  {/* RC-9 / §13: a line with no listing is skipped by checkout —
                                      it is not charged, so it is never shown as $0.00. */}
                                  {item.service ? formatPrice(lineTotal) : (
                                    <span className="text-xs font-normal text-muted-foreground">Not in this payment</span>
                                  )}
                                </div>
                                {orderLinesRemovable && !checkoutMutation.isPending && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-destructive"
                                    onClick={() => removeItemMutation.mutate(item.id)}
                                    disabled={removeItemMutation.isPending}
                                    aria-label={`Remove ${item.service?.serviceName ?? "item"}`}
                                    data-testid={`button-remove-review-${item.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="lg:col-span-1">
                  <Card className="sticky top-4">
                    <CardHeader>
                      <CardTitle>Complete Booking</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {/* FP-4: once checkout has run, these figures come straight from that
                          response — the exact amount Stripe is charging above — instead of the
                          live cart query (already emptied server-side) or the pre-checkout
                          estimate (which never includes the Booking Concierge fee; see filed gap). */}
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span data-testid="text-subtotal-payment">
                          {formatPrice(checkoutOrderSnapshot ? parseFloat(checkoutOrderSnapshot.subtotal) : combinedSubtotal)}
                        </span>
                      </div>
                      {(checkoutOrderSnapshot ? parseFloat(checkoutOrderSnapshot.conciergeFee) : conciergeFee) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Destination Concierge booking fee
                            <span className="block text-[11px] text-muted-foreground/80">powered by local experts</span>
                          </span>
                          <span data-testid="text-concierge-fee-payment">
                            {formatPrice(checkoutOrderSnapshot ? parseFloat(checkoutOrderSnapshot.conciergeFee) : conciergeFee)}
                          </span>
                        </div>
                      )}
                      {(checkoutOrderSnapshot ? parseFloat(checkoutOrderSnapshot.travelSurcharge) : travelSurcharge) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Travel surcharge</span>
                          <span data-testid="text-travel-surcharge-payment">
                            {formatPrice(checkoutOrderSnapshot ? parseFloat(checkoutOrderSnapshot.travelSurcharge) : travelSurcharge)}
                          </span>
                        </div>
                      )}
                      {/* Before the PaymentIntent exists, the fee is the cart preview. After checkout,
                          it is the amount that rode the charge. A covered fee draws nothing here. */}
                      {checkoutOrderSnapshot?.travelerFee != null ? (
                        parseFloat(checkoutOrderSnapshot.travelerFee) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Service fee</span>
                            <span data-testid="text-traveler-fee-payment">
                              {formatPrice(parseFloat(checkoutOrderSnapshot.travelerFee))}
                            </span>
                          </div>
                        )
                      ) : (
                        <TravelerFeePreviewRow display={travelerFeeDisplay} formatPrice={formatPrice} testId="text-traveler-fee-payment" />
                      )}
                      <Separator />
                      <div className="flex justify-between font-bold text-lg">
                        <span>Total</span>
                        <span data-testid="text-total-payment">
                          {formatPrice(paymentStepTotal({
                            paymentIntentAmountCents: checkoutPaymentIntent?.amount,
                            snapshotTotal: checkoutOrderSnapshot?.total,
                            amountDue: cart?.amountDue,
                            fallback: payableTotal,
                          }))}
                        </span>
                      </div>
                    </CardContent>
                    <CardFooter className="flex-col gap-3">
                      {contentItems.length > 0 && (
                        <div className="w-full p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg" data-testid="notice-partner-lines">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                            <div className="text-sm text-amber-700 dark:text-amber-300">
                              {partnerLinesNotice(contentItems.length)}
                            </div>
                          </div>
                        </div>
                      )}
                      {!checkoutPaymentIntent && (cart?.items?.length || 0) > 0 ? (
                        <>
                        {verificationRefusal && <EmailVerificationRefusal className="mb-3" />}
                        <Button
                          className="w-full bg-primary hover:bg-primary/90"
                          size="lg"
                          onClick={() => checkoutMutation.mutate()}
                          disabled={checkoutMutation.isPending || !checkoutIdempotencyKey}
                          data-testid="button-complete-booking"
                        >
                          {checkoutMutation.isPending ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Processing...
                            </>
                          ) : clickChargesSaved && selectedSavedCard ? (
                            <>
                              <CheckCircle className="w-4 h-4 mr-2" />
                              {`Book & Pay — ${formatCardLabel(selectedSavedCard)}`}
                            </>
                          ) : (
                            <>
                              <CheckCircle className="w-4 h-4 mr-2" />
                              Complete Booking
                            </>
                          )}
                        </Button>
                        {savedMethods.length > 0 && (
                          <div className="w-full space-y-2" data-testid="saved-card-picker">
                            {!payWithNewCard && (
                              <Select
                                value={selectedSavedCard?.id}
                                onValueChange={(id) => {
                                  setPayWithNewCard(false);
                                  setChosenCardId(id);
                                }}
                              >
                                <SelectTrigger className="w-full" data-testid="select-saved-card">
                                  <SelectValue placeholder="Choose a saved payment method" />
                                </SelectTrigger>
                                <SelectContent>
                                  {savedMethods.map((method) => (
                                    <SelectItem key={method.id} value={method.id}>
                                      {formatCardLabel(method)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <button
                                type="button"
                                className="text-primary underline-offset-2 hover:underline"
                                onClick={() => setPayWithNewCard((current) => !current)}
                                data-testid="button-use-different-card"
                              >
                                {payWithNewCard ? "Use a saved payment method" : "Use a different payment method"}
                              </button>
                              <Link href="/profile#payment-methods" className="text-muted-foreground underline-offset-2 hover:underline">
                                Manage saved payment methods
                              </Link>
                            </div>
                          </div>
                        )}
                        {clickChargesSaved ? (
                          <p className="text-xs text-muted-foreground text-center w-full">
                            {ON_SESSION_CLICK_NOTE}
                          </p>
                        ) : selectedSavedCard ? (
                          <p className="text-xs text-muted-foreground text-center w-full">
                            {SAVED_APPLE_PAY_CLICK_NOTE}
                          </p>
                        ) : null}
                        </>
                      ) : !checkoutPaymentIntent ? (
                        <div className="w-full text-center text-muted-foreground text-sm">
                          External bookings must be completed on provider websites
                        </div>
                      ) : null}
                    </CardFooter>
                  </Card>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Start Planning Dialog ─────────────────────────────────────────── */}
      <Dialog open={showPlanningDialog} onOpenChange={setShowPlanningDialog}>
        <DialogContent className="max-w-lg" data-testid="dialog-start-planning">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Route className="w-5 h-5 text-emerald-600" />
              Add to Trip Itinerary
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Item selection */}
            <div>
              <Label className="text-sm font-medium mb-2 block">
                Select items to add ({selectedPlanItemIds.size} selected)
              </Label>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {planCandidateItems.map((item) => {
                  const meta = item.contentMeta as any || {};
                  const isContent = isContentCartLine(item);
                  // Fix #970: a platform-service row has no contentMeta — its honest name/
                  // location/price come from the joined `service` (never invented; §13's
                  // "Unknown" location literal is filtered out, matching the rest of this file).
                  const name = isContent
                    ? (meta.name || item.contentId || "Discover item")
                    : (item.service?.serviceName || "Platform service");
                  const city = isContent
                    ? (meta.city || meta.location || null)
                    : (item.service?.location && item.service.location !== "Unknown" ? item.service.location : null);
                  const price = isContent ? null : item.service?.price;
                  const checked = selectedPlanItemIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className="flex items-center gap-3 p-2 rounded-lg border cursor-pointer hover:bg-muted/50 transition-colors"
                      data-testid={`label-plan-item-${item.id}`}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) => {
                          setSelectedPlanItemIds((prev) => {
                            const next = new Set(prev);
                            if (v) next.add(item.id); else next.delete(item.id);
                            return next;
                          });
                        }}
                        data-testid={`checkbox-plan-item-${item.id}`}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{name}</p>
                        {city && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <MapPin className="w-3 h-3" />{city}
                          </p>
                        )}
                      </div>
                      {price && parseFloat(String(price)) > 0 && (
                        <span className="text-xs text-muted-foreground shrink-0" data-testid={`text-plan-item-price-${item.id}`}>
                          {formatPrice(parseFloat(String(price)))}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            <Separator />

            {/* Trip selection */}
            <div>
              <Label className="text-sm font-medium mb-2 block">Add to which trip?</Label>
              <div className="flex gap-2 mb-3">
                <Button
                  size="sm"
                  variant={planningTripMode === "existing" ? "default" : "outline"}
                  onClick={() => setPlanningTripMode("existing")}
                  data-testid="button-mode-existing"
                >
                  Existing trip
                </Button>
                <Button
                  size="sm"
                  variant={planningTripMode === "new" ? "default" : "outline"}
                  onClick={() => setPlanningTripMode("new")}
                  data-testid="button-mode-new"
                >
                  Create new trip
                </Button>
              </div>

              {planningTripMode === "existing" ? (
                userTrips.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No trips yet.{" "}
                    <button
                      type="button"
                      className="underline text-foreground"
                      onClick={() => setPlanningTripMode("new")}
                    >
                      Create one instead
                    </button>
                  </p>
                ) : (
                  <Select value={planningTripId} onValueChange={setPlanningTripId}>
                    <SelectTrigger data-testid="select-trip">
                      <SelectValue placeholder="Select a trip…" />
                    </SelectTrigger>
                    <SelectContent>
                      {userTrips.map((trip: any) => (
                        <SelectItem key={trip.id} value={trip.id}>
                          {trip.title || "Untitled trip"} — {trip.destination}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )
              ) : (
                <div className="space-y-3">
                  <div>
                    <Label htmlFor="new-trip-name" className="text-xs text-muted-foreground mb-1 block">
                      Trip name *
                    </Label>
                    <Input
                      id="new-trip-name"
                      placeholder="e.g. Tokyo Adventure"
                      value={newTripName}
                      onChange={(e) => setNewTripName(e.target.value)}
                      data-testid="input-new-trip-name"
                    />
                  </div>
                  <div>
                    <Label htmlFor="new-trip-destination" className="text-xs text-muted-foreground mb-1 block">
                      Destination *
                    </Label>
                    <Input
                      id="new-trip-destination"
                      placeholder="e.g. Tokyo, Japan"
                      value={newTripDestination}
                      onChange={(e) => setNewTripDestination(e.target.value)}
                      data-testid="input-new-trip-destination"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowPlanningDialog(false)}
              data-testid="button-cancel-planning"
            >
              Cancel
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={handleConvertToItinerary}
              disabled={convertToItineraryMutation.isPending || selectedPlanItemIds.size === 0}
              data-testid="button-confirm-planning"
            >
              {convertToItineraryMutation.isPending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <CheckCircle className="w-4 h-4 mr-2" />
              )}
              {convertToItineraryMutation.isPending ? "Adding…" : `Add ${selectedPlanItemIds.size} item${selectedPlanItemIds.size !== 1 ? "s" : ""} to trip`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </>
  );
}
