import { helpArticlePath } from "@shared/help-article-slugs";
import { hasPaymentOnRecord } from "@shared/payment-on-record";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "wouter";
import { DashboardLayout } from "@/components/dashboard-layout";
import { STANDALONE_PAGE_FRAME, StandalonePageTitle } from "@/components/standalone-page-frame";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { 
  Calendar, 
  Clock, 
  DollarSign, 
  FileText, 
  MessageSquare,
  CheckCircle2,
  XCircle,
  Loader2,
  Package,
  Star,
  Plane,
  FileCheck,
  Search,
  ThumbsUp,
  ThumbsDown,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  ListChecks,
  Copy,
  Check,
  MapPin,
  BookOpen,
  Video,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { format } from "date-fns";
import { formatPlanBookingWindow, parseTripDate } from "@/lib/calendar-date";
import { bookingConfirmedOrLater } from "@/lib/item-booking-state";
import { useToast } from "@/hooks/use-toast";
import { useAskExpert } from "@/lib/use-ask-expert";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { apiRefusalMessage } from "@/lib/api-refusal";
import { BOOKING_CHECKOUT_HEADING } from "@/lib/checkout-headings";
import { useBookingActionsShown } from "@/lib/signup-mode";
import StripeCheckout from "@/components/booking/StripeCheckout";
import { bookingDisplayStatus } from "@/lib/booking-display-status";
import { refundedBadgeLabel, refundSummaryLine, type RefundSummary } from "@shared/booking-refund-record";
import { expiredBookingNextStep } from "@/lib/expired-booking";
import { isBookingCancellable } from "@shared/booking-cancellation"; // §18 rule 1 — the cancel route's OWN from-state list, never a second copy
// Ledger `2026-09-17-surfaces-acceptance-completion` (LD 46 / LD 47). The acceptance and
// declared-window read-out and its four controls. `/api/my-bookings` now carries the SERVER's own
// `acceptance` / `completionDeclaration` answers on each row, so nothing on this page derives a
// window, a deadline or a revision allowance.
import { BookingAcceptancePanel } from "@/components/bookings/BookingAcceptancePanel";
import { CancelBookingDialog } from "@/components/booking/CancelBookingDialog";
// ledger `2026-09-17-surfaces-quotes-settlement`: the two surfaces LD 48/49/50 shipped their
// rails without. The quotes panel reads `/api/me/quotes` and calls the existing accept/decline
// rails; the components panel reads the one new read and calls the existing traveler-cancel rail.
import { TravelerQuotesPanel } from "@/components/quotes/TravelerQuotesPanel";
import { myBookingsDefaultTab, myBookingsShowsEmptyState } from "@/lib/my-bookings-view";
import { BundleComponentsPanel } from "@/components/bookings/BundleComponentsPanel";
import { QaSessionPanel } from "@/components/live/QaSessionPanel";
import { ConciergeTaskLogButton } from "@/components/concierge-task-log";
import { isConfirmedConciergeBooking } from "@/lib/concierge-task-copy";
import { firstNameOf } from "@/lib/concierge-hire-copy";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { formatStartWindow, formatHours, formatMinutes, formatTransportProvision } from "@/lib/service-good-to-know";
import {
  groupBookingsByPlan,
  planGroupLabel,
  outstandingBalance,
  type BookingPlanRef,
  type PlanBookingGroup,
} from "@/lib/bookings-by-plan";
import { COMPANY_CONTACT_EMAIL } from "@/lib/company-facts";

interface VisaBookingMetadata {
  passportNationality?: string;
  destinationCountry?: string;
  travelStartDate?: string;
  travelEndDate?: string;
  visaType?: string;
  specialCircumstances?: string;
  visaApplicationStatus?: "pending" | "submitted" | "in_review" | "approved" | "rejected";
  visaStatusNotes?: string;
  visaStatusUpdatedAt?: string;
  documentChecklist?: Array<{ label: string; checked: boolean }>;
}

// L12 (ledger 2026-09-07-bookings-by-plan): the three server-PROJECTED references the row now
// carries — allowlists derived from the drizzle tables in server/utils/booking-read-scope.ts, never
// hand-copied literals. Each is nullable because the underlying row can genuinely be gone (§13):
// the surface renders what it has and says the rest is unavailable, never a placeholder name.
interface BookingServiceRef {
  id: string;
  serviceName?: string | null;
  serviceType?: string | null;
  deliveryMethod?: string | null;
  location?: string | null;
}
interface BookingProviderRef {
  displayName?: string | null;
  handle?: string | null;
  profileImageUrl?: string | null;
}

interface Booking {
  id: string;
  serviceId: string;
  providerId: string;
  contractId: string | null;
  tripId: string | null;
  service?: BookingServiceRef | null;
  provider?: BookingProviderRef | null;
  trip?: BookingPlanRef | null;
  balanceAmount?: string | null;
  balancePaid?: boolean | null;
  balanceDueAt?: string | null;
  bookingDetails: {
    scheduledDate?: string;
    notes?: string;
    quantity?: number;
    itineraryItemId?: string;
  };
  bookingMetadata?: VisaBookingMetadata;
  status: string;
  totalAmount: string;
  /** Dollars Stripe took, when a paid stamp exists. Absent on an unpaid row. */
  amountCharged?: string;
  platformFee: string;
  providerEarnings: string;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  confirmationCode: string | null;
  /** R163: the server's answer — a Stripe-dashboard refund covered this booking's whole share.
   *  Present only when true; `status` stays the row's own. */
  refundedOutOfBand?: true;
  /** R163 amendment: what went back, stated by the SERVER (omitted when nothing was refunded). */
  refundSummary?: RefundSummary;
  hasReview?: boolean;
}

const statusConfig: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: any }> = {
  pending: { label: "Pending", variant: "secondary", icon: Clock },
  // L3: real server-written statuses (checkout creates a booking here BEFORE the Stripe
  // charge settles — payments.routes.ts) and the payment_intent.payment_failed webhook
  // recovery path (webhooks.routes.ts). Both were previously unmapped and silently
  // rendered as "Pending".
  payment_pending: { label: "Payment pending", variant: "secondary", icon: Clock },
  failed: { label: "Payment failed", variant: "destructive", icon: XCircle },
  confirmed: { label: "Confirmed", variant: "default", icon: CheckCircle2 },
  in_progress: { label: "In Progress", variant: "default", icon: Loader2 },
  completed: { label: "Completed", variant: "default", icon: CheckCircle2 },
  disputed: { label: "Disputed", variant: "destructive", icon: AlertTriangle },
  cancelled: { label: "Canceled", variant: "destructive", icon: XCircle },
  refunded: { label: "Refunded", variant: "outline", icon: DollarSign },
  // R165 (G3): two statuses the server writes that rendered as raw words and sat in no tab.
  // `expired` — a checkout that was never paid and was released (R164); `dispute_lost` — the bank
  // decided a chargeback for the traveler, so the money went back to them (decision-maker's wording).
  expired: { label: "Not completed", variant: "outline", icon: XCircle },
  dispute_lost: { label: "Dispute closed – refunded to you", variant: "outline", icon: DollarSign },
};

// L3: a status the server writes that isn't (yet) in statusConfig above must never
// silently masquerade as "Pending" (the old `statusConfig[x] || statusConfig.pending`
// fallback) — render the raw value honestly instead of guessing at a known bucket.
function getStatusDisplay(status: string): { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: any } {
  const known = statusConfig[status];
  if (known) return known;
  const label = status
    ? status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : "Unknown";
  return { label, variant: "outline", icon: AlertCircle };
}

/** R163: the badge, the tabs and the card's actions all read ONE status (`bookingDisplayStatus`). */
const displayStatusOf = bookingDisplayStatus;

// L3: the three status tabs (Pending/Active/Completed) must partition every real
// status the same way getStatusDisplay's badges do, so "All (N)" always equals the
// sum of the tabs — an unmapped-but-real status previously counted in "All" while
// matching none of the tab filters (visible nowhere but the All list).
function safeFormat(value: string | Date | null | undefined, pattern: string): string | null {
  if (value == null || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return format(d, pattern);
  } catch {
    return null;
  }
}

const PENDING_STATUSES = ["pending", "payment_pending"];
const ACTIVE_STATUSES = ["confirmed", "in_progress"];
const COMPLETED_STATUSES = ["completed", "disputed", "cancelled", "refunded", "failed", "expired", "dispute_lost"];

const VISA_STATUS_STEPS: Array<{
  key: VisaBookingMetadata["visaApplicationStatus"];
  label: string;
  description: string;
  icon: any;
  color: string;
}> = [
  { key: "pending", label: "Pending", description: "Your application is being reviewed by the expert", icon: Clock, color: "text-yellow-500" },
  { key: "submitted", label: "Submitted", description: "Documents submitted to the embassy", icon: FileCheck, color: "text-blue-500" },
  { key: "in_review", label: "Under Review", description: "Embassy is processing your application", icon: Search, color: "text-purple-500" },
  { key: "approved", label: "Approved", description: "Your visa has been approved!", icon: ThumbsUp, color: "text-green-600" },
  { key: "rejected", label: "Rejected", description: "Visa application was not approved", icon: ThumbsDown, color: "text-red-500" },
];

function isVisaBooking(booking: Booking): boolean {
  const meta = booking.bookingMetadata;
  return !!(meta && (meta.passportNationality || meta.destinationCountry || meta.visaType || meta.visaApplicationStatus));
}

function VisaStatusTimeline({ metadata, bookingId }: { metadata: VisaBookingMetadata; bookingId: string }) {
  const { toast } = useToast();
  const currentStatus = metadata.visaApplicationStatus || "pending";
  const isRejected = currentStatus === "rejected";

  const stepsToShow = isRejected
    ? VISA_STATUS_STEPS.filter(s => s.key !== "approved")
    : VISA_STATUS_STEPS.filter(s => s.key !== "rejected");

  const currentIdx = stepsToShow.findIndex(s => s.key === currentStatus);

  const checklist = metadata.documentChecklist || [];

  const checklistMutation = useMutation({
    mutationFn: (updatedChecklist: Array<{ label: string; checked: boolean }>) =>
      apiRequest("PATCH", `/api/service-bookings/${bookingId}/document-checklist`, {
        documentChecklist: updatedChecklist,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
    },
    onError: () => {
      toast({ title: "Error", description: "Could not save checklist progress.", variant: "destructive" });
    },
  });

  const handleToggleItem = (idx: number, checked: boolean) => {
    const updated = checklist.map((item, i) =>
      i === idx ? { ...item, checked } : item
    );
    checklistMutation.mutate(updated);
  };

  return (
    <div className="mt-4 border rounded-lg p-4 bg-muted/30" data-testid="visa-status-timeline">
      <div className="flex items-center gap-2 mb-3">
        <Plane className="w-4 h-4 text-primary" />
        <span className="text-sm font-semibold">Visa Application Status</span>
        {metadata.visaStatusUpdatedAt && (
          <span className="text-xs text-muted-foreground ml-auto">
            {safeFormat(metadata.visaStatusUpdatedAt, "MMM d, yyyy")
              ? `Updated ${safeFormat(metadata.visaStatusUpdatedAt, "MMM d, yyyy")}`
              : "Updated"}
          </span>
        )}
      </div>

      {(metadata.passportNationality || metadata.destinationCountry) && (
        <div className="text-xs text-muted-foreground mb-3 flex gap-3">
          {metadata.passportNationality && <span>Passport: <strong>{metadata.passportNationality}</strong></span>}
          {metadata.destinationCountry && <span>Destination: <strong>{metadata.destinationCountry}</strong></span>}
          {metadata.visaType && <span>Type: <strong className="capitalize">{metadata.visaType}</strong></span>}
        </div>
      )}

      <div className="relative">
        <div className="flex items-start gap-0" data-testid="visa-steps">
          {stepsToShow.map((step, idx) => {
            const isPast = idx < currentIdx;
            const isCurrent = idx === currentIdx;
            const StepIcon = step.icon;
            return (
              <div key={step.key} className="flex-1 flex flex-col items-center relative" data-testid={`visa-step-${step.key}`}>
                {idx < stepsToShow.length - 1 && (
                  <div
                    className={`absolute top-4 left-1/2 w-full h-0.5 ${isPast || isCurrent ? "bg-primary" : "bg-muted-foreground/20"}`}
                    style={{ left: "50%", width: "100%" }}
                  />
                )}
                <div
                  className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors ${
                    isCurrent
                      ? isRejected
                        ? "border-red-500 bg-red-50 text-red-500"
                        : "border-primary bg-primary text-white"
                      : isPast
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-muted-foreground/30 bg-background text-muted-foreground/40"
                  }`}
                >
                  <StepIcon className="w-4 h-4" />
                </div>
                <span
                  className={`mt-1 text-xs text-center font-medium leading-tight ${
                    isCurrent ? (isRejected ? "text-red-500" : "text-primary") : isPast ? "text-foreground" : "text-muted-foreground/50"
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {metadata.visaStatusNotes && (
        <div className="mt-3 flex gap-2 p-2 rounded bg-background border text-xs" data-testid="visa-status-notes">
          <AlertCircle className="w-3 h-3 mt-0.5 flex-shrink-0 text-muted-foreground" />
          <span className="text-muted-foreground">{metadata.visaStatusNotes}</span>
        </div>
      )}

      <p className="text-xs text-muted-foreground mt-2 text-center">
        {stepsToShow.find(s => s.key === currentStatus)?.description}
      </p>

      {checklist.length > 0 && (
        <div className="mt-4 border-t pt-3" data-testid="document-checklist">
          <div className="flex items-center gap-1.5 mb-2">
            <ListChecks className="w-3.5 h-3.5 text-primary" />
            <span className="text-xs font-semibold">Required Documents</span>
            <span className="text-xs text-muted-foreground ml-auto">
              {checklist.filter(d => d.checked).length}/{checklist.length} ready
            </span>
          </div>
          <ul className="space-y-1.5" data-testid="document-checklist-items">
            {checklist.map((item, idx) => (
              <li key={idx} className="flex items-center gap-2" data-testid={`checklist-item-${idx}`}>
                <Checkbox
                  id={`doc-item-${bookingId}-${idx}`}
                  checked={item.checked}
                  onCheckedChange={(checked) => handleToggleItem(idx, Boolean(checked))}
                  disabled={checklistMutation.isPending}
                  data-testid={`checkbox-doc-item-${idx}`}
                />
                <label
                  htmlFor={`doc-item-${bookingId}-${idx}`}
                  className={`text-xs cursor-pointer select-none ${item.checked ? "line-through text-muted-foreground" : "text-foreground"}`}
                  data-testid={`label-doc-item-${idx}`}
                >
                  {item.label}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// The purchased expert-package (expert_templates) delivery card RETIRED — ledger
// 2026-09-03-expert-templates-consumer-sunset. Nothing was ever purchased through that lane,
// and its detail page is gone. The Trips tab now carries `ready_made_trips` purchases only.

export default function MyBookingsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { openSignInModal } = useSignInModal();
  const { toast } = useToast();
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);

  const { data: bookings, isLoading } = useQuery<Booking[]>({
    queryKey: ["/api/my-bookings"],
    enabled: !!user,
  });

  // Ready-made STORE purchases (cloneable trips). Ledger 2026-08-22-concierge-p3: the self-serve
  // refund is retired — the row carries the concierge facts (revisionStatus / disputeStatus) and
  // the recourse is "Something wrong?" → a concern for admin review, never a client-side refund.
  const { data: rmPurchasesData } = useQuery<{ purchases: Array<{
    id: string; status: string; pricePaidCents: number; purchasedAt: string | null;
    cloneTripId: string | null; title: string; market: string; heroImageUrl: string | null;
    revisionStatus: string | null; disputeStatus: string | null;
  }> }>({ queryKey: ["/api/ready-made/purchases/mine"], enabled: !!user });
  const rmPurchases = rmPurchasesData?.purchases ?? [];

  // The SAME query key TravelerQuotesPanel reads, so this is one request and one cache entry.
  // Only the count is read here: a quote keeps the tab block (and its Quotes tab) on screen.
  const { data: quotesData, isLoading: quotesLoading } = useQuery<{ quotes: unknown[] }>({
    queryKey: ["/api/me/quotes"],
    enabled: !!user,
  });
  const viewCounts = {
    bookingCount: bookings?.length ?? 0,
    purchaseCount: rmPurchases.length,
    quoteCount: quotesData?.quotes?.length ?? 0,
  };

  const [concernFor, setConcernFor] = useState<{ id: string; title: string } | null>(null);
  const [concernReason, setConcernReason] = useState("");
  const rmConcern = useMutation({
    mutationFn: async ({ purchaseId, reason }: { purchaseId: string; reason: string }) => {
      const res = await apiRequest("POST", `/api/ready-made/purchases/${purchaseId}/concern`, { reason });
      return res.json();
    },
    onSuccess: () => {
      setConcernFor(null);
      setConcernReason("");
      toast({
        title: "Concern submitted",
        description: "Our team reviews concierge concerns within 2 business days. Most are resolved with a revision from your expert.",
      });
    },
    onError: (e: Error) => toast({ title: "Couldn't submit concern", description: e.message, variant: "destructive" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["/api/ready-made/purchases/mine"] }),
  });

  if (authLoading) {
    return (
      <DashboardLayout>
        <div className={STANDALONE_PAGE_FRAME}>
          <Skeleton className="h-10 w-48 mb-6" />
          <Skeleton className="h-64 w-full" />
        </div>
      </DashboardLayout>
    );
  }

  if (!user) {
    return (
      <DashboardLayout>
        <div className={`${STANDALONE_PAGE_FRAME} text-center`}>
          <Package className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
          <StandalonePageTitle className="mb-2">Bookings and receipts</StandalonePageTitle>
          <p className="text-muted-foreground mb-6">Please sign in to view your bookings</p>
          <Button onClick={() => openSignInModal()} data-testid="button-sign-in">Sign In</Button>
        </div>
      </DashboardLayout>
    );
  }

  const pendingBookings = bookings?.filter(b => PENDING_STATUSES.includes(displayStatusOf(b))) || [];
  const activeBookings = bookings?.filter(b => ACTIVE_STATUSES.includes(displayStatusOf(b))) || [];
  // L3: everything not caught by Pending/Active lands here — including any real-but-
  // not-yet-enumerated status (a resolved/terminal default) rather than falling through
  // every tab filter while still counting toward "All". The exact "All (2) / Pending (0)"
  // divergence this fix closes.
  const completedBookings = bookings?.filter(
    b => !PENDING_STATUSES.includes(displayStatusOf(b)) && !ACTIVE_STATUSES.includes(displayStatusOf(b))
  ) || [];

  const openReviewDialog = (booking: Booking) => {
    setSelectedBooking(booking);
    setReviewDialogOpen(true);
  };

  return (
    <DashboardLayout>
      <div className={STANDALONE_PAGE_FRAME}>
        <StandalonePageTitle className="mb-6" testId="text-page-title">Bookings and receipts</StandalonePageTitle>

        {isLoading || quotesLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : myBookingsShowsEmptyState(viewCounts) ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Package className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
              <h2 className="text-xl font-semibold mb-2">No bookings yet</h2>
              <p className="text-muted-foreground mb-6">Browse our services and make your first booking</p>
              <Button asChild data-testid="button-browse-services">
                <Link href="/services">Browse Services</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Tabs
            defaultValue={myBookingsDefaultTab(viewCounts)}
            className="space-y-4"
          >
            <TabsList data-testid="tabs-booking-status">
              <TabsTrigger value="all" data-testid="tab-all">
                All ({bookings?.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="pending" data-testid="tab-pending">
                Pending ({pendingBookings.length})
              </TabsTrigger>
              <TabsTrigger value="active" data-testid="tab-active">
                Active ({activeBookings.length})
              </TabsTrigger>
              <TabsTrigger value="completed" data-testid="tab-completed">
                Completed ({completedBookings.length})
              </TabsTrigger>
              {rmPurchases.length > 0 && (
                <TabsTrigger value="packages" data-testid="tab-packages">
                  Trips ({rmPurchases.length})
                </TabsTrigger>
              )}
              {/* A QUOTE IS NOT A BOOKING, so it is not counted into the status tabs above: a
                  requested or quoted row mints nothing and charges nothing (LD 49). It gets its
                  own tab rather than a number folded into "Pending", which would claim a booking
                  exists (§13). */}
              <TabsTrigger value="quotes" data-testid="tab-quotes">
                Quotes
              </TabsTrigger>
            </TabsList>

            {/* L12 (ledger 2026-09-07-bookings-by-plan): every list is GROUPED BY PLAN. The
                ready-made purchases ride the "All" grouping only — they are purchases, not
                bookings, so they belong to no booking-status tab. */}
            <TabsContent value="all" className="space-y-4">
              <BookingGroups bookings={bookings ?? []} purchases={rmPurchases} onReview={openReviewDialog} />
            </TabsContent>

            <TabsContent value="pending" className="space-y-4">
              {pendingBookings.length === 0 ? (
                <EmptyState message="No pending bookings" />
              ) : (
                <BookingGroups bookings={pendingBookings} purchases={[]} onReview={openReviewDialog} />
              )}
            </TabsContent>

            <TabsContent value="active" className="space-y-4">
              {activeBookings.length === 0 ? (
                <EmptyState message="No active bookings" />
              ) : (
                <BookingGroups bookings={activeBookings} purchases={[]} onReview={openReviewDialog} />
              )}
            </TabsContent>

            <TabsContent value="completed" className="space-y-4">
              {completedBookings.length === 0 ? (
                <EmptyState message="No completed bookings" />
              ) : (
                <BookingGroups bookings={completedBookings} purchases={[]} onReview={openReviewDialog} />
              )}
            </TabsContent>

            {/* Purchased Ready Made Trips — the store lane's delivery surface */}
            <TabsContent value="quotes" className="space-y-4">
              {/* The deposit-vs-full line on an ACCEPTED quote is read off the MINTED BOOKING the
                  server wrote — this page already holds those rows, so nothing is re-derived and a
                  booking it has not loaded yields no line at all rather than a guess (§13). */}
              <TravelerQuotesPanel
                bookingsById={Object.fromEntries((bookings ?? []).map((b) => [b.id, b]))}
              />
            </TabsContent>

            <TabsContent value="packages" className="space-y-4">
              {/* Ready-made STORE purchases — clone access + the concierge recourse ladder
                  (ledger 2026-08-22-concierge-p3): revision status is the primary affordance;
                  "Something wrong?" opens a concern for admin review — never a self-serve refund. */}
              {rmPurchases.length > 0 && (
                <div className="space-y-3 mb-6" data-testid="rm-purchases">
                  <h3 className="font-semibold">Ready Made Trips you bought</h3>
                  {rmPurchases.map((p) => (
                    <div key={p.id} className="border border-border rounded-xl p-3" data-testid={`rm-purchase-${p.id}`}>
                      <div className="flex items-center gap-3">
                        {p.heroImageUrl && <img src={p.heroImageUrl} alt="" className="w-16 h-12 object-cover rounded-lg flex-shrink-0" />}
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{p.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {p.market} · ${(p.pricePaidCents / 100).toFixed(2)} ·{" "}
                            {p.status === "refunded" ? "Refunded" : p.status === "revoked" ? "Revoked" : "Purchased"}
                          </div>
                        </div>
                        {(p.status === "paid" || p.status === "cloned") && (
                          <Badge variant="outline" className="flex-shrink-0 text-primary border-primary/40" data-testid={`badge-revision-${p.id}`}>
                            {p.revisionStatus === "delivered" ? "Revision delivered"
                              : p.revisionStatus ? "Revision in progress"
                              : "1 revision available"}
                          </Badge>
                        )}
                        {p.cloneTripId && p.status !== "refunded" && (
                          <Button size="sm" variant="outline" asChild data-testid={`button-open-clone-${p.id}`}>
                            <Link href={`/plans/${p.cloneTripId}`}>Open my trip</Link>
                          </Button>
                        )}
                        {/* Lane C (ledger 2026-09-03-slip-convergence) — "the digital clone AND a
                            physical copy": the buyer gets both from the same row here. Renders the
                            clone's canonical itinerary_items, so it stays in step with every edit
                            the buyer makes afterwards. */}
                        {p.cloneTripId && p.status !== "refunded" && (
                          <Button size="sm" variant="outline" asChild data-testid={`button-clone-pdf-${p.id}`}>
                            <a href={`/api/trips/${p.cloneTripId}/pdf`} download>Download PDF</a>
                          </Button>
                        )}
                      </div>
                      {(p.status === "paid" || p.status === "cloned") && (
                        <div className="flex items-center justify-between mt-2 pt-2 border-t border-dashed border-border">
                          <span className="text-xs text-muted-foreground">
                            Need a change?{" "}
                            {p.cloneTripId ? (
                              <Link href={`/plans/${p.cloneTripId}`} className="text-primary font-medium hover:underline">
                                Request your revision →
                              </Link>
                            ) : (
                              <span>Your included revision is on your Trip Slip.</span>
                            )}
                          </span>
                          {p.disputeStatus === "open" ? (
                            <span className="text-xs text-muted-foreground" data-testid={`text-concern-open-${p.id}`}>
                              Concern under review
                            </span>
                          ) : p.disputeStatus ? (
                            <span className="text-xs text-muted-foreground">Concern reviewed</span>
                          ) : (
                            <button
                              type="button"
                              className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                              onClick={() => setConcernFor({ id: p.id, title: p.title })}
                              data-testid={`button-concern-${p.id}`}
                            >
                              Something wrong?
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {rmPurchases.length === 0 && <EmptyState message="No purchased trips yet" />}
            </TabsContent>
          </Tabs>
        )}
      </div>

      <ReviewDialog
        open={reviewDialogOpen}
        onOpenChange={setReviewDialogOpen}
        booking={selectedBooking}
      />

      {/* Concierge concern (ledger 2026-08-22-concierge-p3): honest copy — a concern is reviewed
          by our team; it never promises a refund. Revision-first: the primary alternative is the
          included revision the buyer may not have used yet. */}
      <Dialog open={!!concernFor} onOpenChange={(open) => { if (!open) setConcernFor(null); }}>
        <DialogContent data-testid="dialog-rm-concern">
          <DialogHeader>
            <DialogTitle>Tell us what went wrong</DialogTitle>
            <DialogDescription>
              We'll review your concern about <span className="font-medium text-foreground">{concernFor?.title}</span>.
              Our team reviews concierge concerns within 2 business days. Most are resolved with a
              revision from your expert — submitting this doesn't guarantee a refund.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={concernReason}
            onChange={(e) => setConcernReason(e.target.value)}
            placeholder="Describe the issue (e.g. my expert hasn't responded to my revision request)…"
            rows={4}
            maxLength={2000}
            data-testid="textarea-rm-concern"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConcernFor(null)} data-testid="button-rm-concern-cancel">
              Cancel
            </Button>
            <Button
              onClick={() => concernFor && rmConcern.mutate({ purchaseId: concernFor.id, reason: concernReason.trim() })}
              disabled={rmConcern.isPending || concernReason.trim().length === 0}
              data-testid="button-rm-concern-submit"
            >
              {rmConcern.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Submit concern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}

interface RmPurchaseRow {
  id: string;
  title: string;
  cloneTripId: string | null;
}

/**
 * L12 (ledger 2026-09-07-bookings-by-plan) — the plan grouping. The grouping decision itself is
 * `groupBookingsByPlan` (client/src/lib/bookings-by-plan.ts, unit-pinned); this renders it.
 *
 * §13: the unlinked group is NAMED ("Not linked to a plan"), never silently merged into a nearby
 * plan; a plan with no dates shows no dates; and a ready-made purchase whose plan carries no
 * bookings is reported as living on the Trips tab rather than being drawn as a plan header built
 * out of an id.
 */
function BookingGroups({
  bookings,
  purchases,
  onReview,
}: {
  bookings: Booking[];
  purchases: RmPurchaseRow[];
  onReview: (booking: Booking) => void;
}) {
  const { groups, unattachedPurchases } = groupBookingsByPlan(bookings, purchases);

  return (
    <div className="space-y-6" data-testid="booking-plan-groups">
      {groups.map((group: PlanBookingGroup<Booking, RmPurchaseRow>) => {
        const plan = group.plan;
        const dates =
          plan?.startDate && plan?.endDate
            ? formatPlanBookingWindow(plan.startDate, plan.endDate)
            : null;
        return (
          <section key={group.key} className="space-y-3" data-testid={`plan-group-${group.key}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <h3 className="font-semibold truncate" data-testid={`plan-group-title-${group.key}`}>
                  {planGroupLabel(plan)}
                </h3>
                {/* §13: no dates rendered when the plan has none — never a guessed window. */}
                {dates && <p className="text-xs text-muted-foreground">{dates}</p>}
              </div>
              {plan && (
                <Button variant="outline" size="sm" asChild data-testid={`button-open-plan-${plan.id}`}>
                  <Link href={`/plans/${plan.id}`}>Open plan</Link>
                </Button>
              )}
            </div>

            {/* F10's cross-link: a ready-made plan bought for THIS plan, named here beside the
                bookings that share it. */}
            {group.purchases.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-2 text-xs text-muted-foreground border border-dashed border-border rounded-lg px-3 py-2"
                data-testid={`plan-group-purchase-${p.id}`}
              >
                <BookOpen className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">Ready-made plan: {p.title}</span>
              </div>
            ))}

            {group.bookings.map((booking) => (
              <BookingCard key={booking.id} booking={booking} onReview={onReview} />
            ))}
          </section>
        );
      })}

      {unattachedPurchases.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="unattached-purchases-note">
          {unattachedPurchases.length === 1
            ? "1 ready-made plan you bought isn't shown here — it's on the Trips tab."
            : `${unattachedPurchases.length} ready-made plans you bought aren't shown here — they're on the Trips tab.`}
        </p>
      )}
    </div>
  );
}

function ConfirmationCodeBadge({ code, bookingId }: { code: string; bookingId: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-300"
      data-testid={`confirmation-code-${bookingId}`}
    >
      <FileCheck className="w-3 h-3 flex-shrink-0" />
      <span className="text-xs font-mono font-semibold tracking-wide">{code}</span>
      <button
        type="button"
        onClick={handleCopy}
        className="ml-0.5 p-0.5 rounded hover:bg-green-200 dark:hover:bg-green-800 transition-colors"
        title="Copy confirmation code"
        data-testid={`button-copy-code-${bookingId}`}
      >
        {copied ? (
          <Check className="w-3 h-3 text-green-600 dark:text-green-400" />
        ) : (
          <Copy className="w-3 h-3 text-green-600 dark:text-green-400" />
        )}
      </button>
    </div>
  );
}

function BookingCard({ booking, onReview }: { booking: Booking; onReview: (booking: Booking) => void }) {
  const { toast } = useToast();
  const waitlist = !useBookingActionsShown();
  // CLAUDE.md Locked Decision 40 (lane 3): a BOOKING is one of the three addresses. `/api/my-bookings`
  // reads `service_bookings`, so `booking.id` is exactly the id the start rail resolves — it looks
  // the booking up, confirms the caller is on it, and answers with the OTHER party. No provider
  // user id is read here any more.
  const askExpert = useAskExpert();
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [resumePi, setResumePi] = useState<{
    clientSecret: string;
    paymentIntentId: string;
    amount: number;
    bookingIds: string[];
  } | null>(null);
  // R163: every action on this card is gated on the SAME status the badge reads. A booking whose
  // share a Stripe-dashboard refund covered reads `refunded`, so it offers no Cancel, Dispute,
  // Confirm or Review — exactly what a `refunded` row offers today. The server refuses the same
  // cancel and dispute on its own (409 `refunded_out_of_band`); this only stops drawing the button.
  const actionStatus = displayStatusOf(booking);
  const status = getStatusDisplay(actionStatus);
  const StatusIcon = status.icon;
  const canReview = actionStatus === "completed" && !booking.hasReview;
  // Escrow Phase 3: once the provider marks the booking completed, the traveler can either confirm
  // completion (early-releases the provider's held earnings) or dispute (blocks release for admin
  // review). Both act on this service booking by id.
  // Task 1091: the traveler's confirmation is now the production completion path — on a paid
  // `confirmed` booking it drives confirmed → completed (minting the provider's held earnings)
  // and then early-releases them. `completed` (auto-completed or admin-set) keeps the original
  // confirm/dispute behavior. For `confirmed` the actions only appear once the service has
  // plausibly been delivered (scheduled day over, else 24h past acceptance) — the server
  // enforces the same gate (slot-aware) authoritatively.
  const scheduledDay = parseTripDate(booking.bookingDetails?.scheduledDate);
  const deliveryRefMs = scheduledDay
    ? scheduledDay.getTime()
    : new Date(booking.confirmedAt ?? booking.createdAt).getTime();
  const confirmedAndDelivered = actionStatus === "confirmed" && Date.now() >= deliveryRefMs + 24 * 60 * 60 * 1000;
  // Ledger `2026-09-28-no-payment-no-earnings`: the paid predicate governs MONEY — a booking with no
  // payment on record offers no Confirm or Dispute, since there is nothing to release or contest (the
  // server refuses both on its own). It does NOT govern Cancel: a real unpaid request (an expert
  // booking awaiting acceptance) must stay cancellable, so Cancel keys on status alone.
  const paymentOnRecord = hasPaymentOnRecord(booking);
  const canConfirmOrDispute = paymentOnRecord && (actionStatus === "completed" || confirmedAndDelivered);
  // The SAME list `POST /api/bookings/:id/cancel` accepts a booking in, and the SAME list its
  // §18b atomic conditional guards on — so this button can never be offered for a state the
  // server refuses (§18 rule 1).
  const canCancel = isBookingCancellable(actionStatus);
  const isDisputed = actionStatus === "disputed";
  const showVisaTimeline = isVisaBooking(booking) && booking.bookingMetadata;
  const isConfirmedOrBeyond = ["confirmed", "in_progress", "completed"].includes(actionStatus);
  // L12: the provider's public name, as projected by the server. A blank display name means the
  // account row is gone (§13) — the card says so rather than rendering an empty "with ".
  const providerName = booking.provider?.displayName?.trim() || null;
  // L12: an outstanding balance is NOTED here and PAID on the slip (LD 42 D9). One derivation
  // (`outstandingBalance`), no amount computed on this surface, and no copy of who-may-pay —
  // `POST /api/bookings/:id/pay-balance` and `canPayBalance` remain the authorities (§14/§18).
  const balanceDue = outstandingBalance(booking);

  const confirmMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/bookings/${booking.id}/confirm-completion`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
      toast({ title: "Thanks for confirming", description: "We've released the booking to your provider." });
    },
    onError: () => {
      toast({ title: "Could not confirm", description: "Please try again or contact support.", variant: "destructive" });
    },
  });

  // D3 (docs/briefs/SERVICE_FUNDAMENTALS_DECISIONS.md): the pdf-delivery post-purchase
  // deliverable. The server (GET /api/service-bookings/:id/deliverable) is the sole authority
  // on whether this booking qualifies — confirmed status, the traveler's own booking, an
  // artifact-delivery service, and a real uploaded file — this client only ever renders what
  // the server granted, never re-derives eligibility. A 404 (not artifact delivery, no file
  // yet, or not confirmed) is the common, expected case for most bookings, so it's swallowed
  // quietly rather than surfaced as an error.
  // Deliverables-surfacing lane (ledger 2026-08-23-deliverables-surfacing): probe the side-effect-
  // free META endpoint, NOT the byte-streaming GET. The old query hit the streaming GET and did
  // `res.json()` on it — for a protected (objstore) PDF that returned raw bytes, so `.json()` threw,
  // the catch returned null, and the download button NEVER rendered for the protected path (only the
  // legacy pasted-URL shape ever showed a button). The meta probe also writes NO download-log row, so
  // merely opening this page no longer arms the artifact_timer completion clock (that now fires only
  // on a real download click below). The server stays the sole authority on eligibility.
  const { data: deliverable } = useQuery<{
    available: boolean; protected?: boolean; fileUrl?: string; deliveryMethod?: string; code?: string;
  } | null>({
    queryKey: [`/api/service-bookings/${booking.id}/deliverable/meta`],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", `/api/service-bookings/${booking.id}/deliverable/meta`);
        return await res.json();
      } catch {
        return null;
      }
    },
    enabled: actionStatus === "confirmed",
    staleTime: 5 * 60 * 1000,
  });

  // The real download runs on the user's CLICK: fetch the streaming GET (which logs the download —
  // now a true download record), then hand the browser a blob URL. Legacy pasted URLs open directly.
  const [downloadingDeliverable, setDownloadingDeliverable] = useState(false);
  const downloadDeliverable = async () => {
    if (downloadingDeliverable) return;
    setDownloadingDeliverable(true);
    try {
      const res = await apiRequest("GET", `/api/service-bookings/${booking.id}/deliverable`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      // Revoke after the tab has had time to load the blob.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      toast({ title: "Couldn't open your deliverable", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setDownloadingDeliverable(false);
    }
  };

  // S9 (docs/DECISIONS.md ledger row 102): the session join link — same reveal posture as the
  // deliverable above (confirmed bookings only), but riding the EXISTING GET /api/service-bookings
  // list read rather than a new by-id endpoint (the ballot's REC). The server already decides,
  // per row, whether THIS booking qualifies (travelerId === session user, status === 'confirmed',
  // deliveryMethod in SESSION_END_METHODS) — this client only ever renders what the server
  // included, never re-derives eligibility. Sharing the '/api/service-bookings' query key means
  // every BookingCard on this page reads one cached fetch, not one request per card.
  const { data: bookingsWithLinks } = useQuery<any[]>({
    queryKey: ["/api/service-bookings"],
    enabled: actionStatus === "confirmed",
    staleTime: 60 * 1000,
  });
  const bookingService = bookingsWithLinks?.find((b) => b.id === booking.id)?.service ?? null;
  const joinLink = bookingService?.joinLink ?? null;

  // Deliverables-surfacing lane (ledger 2026-08-23-deliverables-surfacing): the operational
  // "Good to know" facts, surfaced AFTER purchase (they previously rendered only on the pre-purchase
  // /services/:id page — the buyer lost them the moment they paid). This is a purposeful
  // post-purchase SUBSET — meeting point, getting there, what to bring, access, start window,
  // changes-until — the facts a buyer needs to actually attend, composed from the SAME
  // `service-good-to-know` formatters the traveler page uses (§18 — wording source of truth, never
  // re-implemented). §13: a fact the provider never answered is OMITTED, never defaulted into a
  // claim. Read live from the enriched booking's service; operational facts are better shown current
  // than snapshotted (a moved meeting point should update) — the per-booking snapshot the audit
  // filed governs price/deliverable, not these.
  const goodToKnow: { key: string; label: string; value: string }[] = [];
  if (bookingService && actionStatus === "confirmed") {
    const push = (key: string, label: string, value: string | null | undefined) => {
      if (value) goodToKnow.push({ key, label, value });
    };
    push("meeting", "Meeting point", bookingService.meetingPoint);
    push("transport", "Getting there", formatTransportProvision(bookingService.transportProvision));
    push(
      "startwindow",
      "Start window",
      formatStartWindow(bookingService.earliestStartTime, bookingService.latestStartTime, bookingService.serviceTimezone),
    );
    push(
      "changes",
      "Changes until",
      typeof bookingService.changeCutoffHours === "number" && bookingService.changeCutoffHours > 0
        ? `Changes accepted up to ${formatHours(bookingService.changeCutoffHours)} before the start`
        : null,
    );
    push(
      "duration",
      "Duration",
      typeof bookingService.durationMinutes === "number" && bookingService.durationMinutes > 0
        ? formatMinutes(bookingService.durationMinutes)
        : null,
    );
    push("bring", "What to bring", bookingService.whatToBring);
    push("access", "Access", bookingService.accessNotes);
  }

  const disputeMutation = useMutation({
    mutationFn: (reason: string) => apiRequest("POST", `/api/bookings/${booking.id}/dispute`, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
      setDisputeOpen(false);
      setDisputeReason("");
      toast({ title: "Dispute submitted", description: "Our team will review it and follow up with you." });
    },
    onError: (err: any) => {
      // The server rejects a dispute raised after the clearance window closes
      // (escrow decision 3 — dispute only during the ~7-day window). Surface the
      // real reason rather than a generic retry prompt.
      const msg = String(err?.message ?? "");
      if (msg.includes("dispute_window_closed")) {
        setDisputeOpen(false);
        toast({
          title: "Dispute window has closed",
          description: "The review window for this booking has passed, so it can no longer be disputed. Contact support if you need help.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Could not submit dispute", description: "Please try again or contact support.", variant: "destructive" });
    },
  });

  return (
    <Card data-testid={`card-booking-${booking.id}`}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex-1 min-w-0">
            {/* L12 (ledger 2026-09-07-bookings-by-plan): the row NAMES what was bought and who
                delivers it, from the server's allowlist projection. §13 — a service or provider
                row that no longer exists is said out loud, never filled with a placeholder name
                and never silently blank. */}
            <div className="mb-1" data-testid={`booking-identity-${booking.id}`}>
              <p className="font-semibold text-foreground truncate" data-testid={`text-service-name-${booking.id}`}>
                {booking.service?.serviceName?.trim() || "This service is no longer listed"}
              </p>
              <p className="text-xs text-muted-foreground truncate" data-testid={`text-provider-${booking.id}`}>
                {providerName ? (
                  <>
                    with{" "}
                    {/* LD 40: an earner is addressed by HANDLE where they have claimed one; no bare
                        users.id is published on this row, so a handle-less provider is named
                        without a link rather than linked by id. */}
                    {booking.provider?.handle ? (
                      <Link href={`/s/${booking.provider.handle}`} className="hover:underline">
                        {providerName}
                      </Link>
                    ) : (
                      providerName
                    )}
                  </>
                ) : (
                  "Provider details unavailable"
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <Badge variant={status.variant} data-testid={`badge-status-${booking.id}`}>
                <StatusIcon className="w-3 h-3 mr-1" />
                {actionStatus === "refunded" ? refundedBadgeLabel(status.label, booking.refundSummary) : status.label}
              </Badge>
              {showVisaTimeline && (
                <Badge variant="outline" className="text-primary border-primary/30" data-testid={`badge-visa-${booking.id}`}>
                  <Plane className="w-3 h-3 mr-1" />
                  Visa Application
                </Badge>
              )}
              {booking.hasReview && (
                <Badge variant="outline" data-testid={`badge-reviewed-${booking.id}`}>
                  <Star className="w-3 h-3 mr-1 fill-current" />
                  Reviewed
                </Badge>
              )}
              {/* Row PS-6: "Booked on" only once the booking is confirmed or later; a pending booking shows its status
                  word (the same rule as the slip's booked tick, `bookingConfirmedOrLater`). */}
              <span className="text-sm text-muted-foreground" data-testid={`text-booked-on-${booking.id}`}>
                {bookingConfirmedOrLater(actionStatus)
                  ? safeFormat(booking.createdAt, "MMM d, yyyy")
                    ? `Booked on ${safeFormat(booking.createdAt, "MMM d, yyyy")}`
                    : "Booked"
                  : status.label}
              </span>
            </div>

            {isConfirmedOrBeyond && (
              <div className="mb-2">
                {booking.confirmationCode ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground">Confirmation:</span>
                    <ConfirmationCodeBadge code={booking.confirmationCode} bookingId={booking.id} />
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground" data-testid={`no-code-${booking.id}`}>
                    Confirmation code not yet available.{" "}
                    <a href={`mailto:${COMPANY_CONTACT_EMAIL}`} className="underline hover:text-foreground transition-colors">
                      Contact support
                    </a>{" "}
                    if you need help.
                  </p>
                )}
              </div>
            )}
            
            {deliverable?.available && (
              <div className="mb-2 flex items-center gap-2 flex-wrap" data-testid={`deliverable-${booking.id}`}>
                {deliverable.protected ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={downloadDeliverable}
                    disabled={downloadingDeliverable}
                    data-testid={`button-download-deliverable-${booking.id}`}
                  >
                    {downloadingDeliverable ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <FileText className="w-4 h-4 mr-1" />}
                    Your deliverable
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" asChild data-testid={`button-download-deliverable-${booking.id}`}>
                    <a href={deliverable.fileUrl} target="_blank" rel="noopener noreferrer">
                      <FileText className="w-4 h-4 mr-1" />
                      Your deliverable
                    </a>
                  </Button>
                )}
              </div>
            )}
            {deliverable?.code === "NO_DELIVERABLE_UPLOADED" && (
              <div className="mb-2 text-xs text-muted-foreground" data-testid={`deliverable-pending-${booking.id}`}>
                Your expert hasn't uploaded your deliverable yet — you'll be able to download it here once they do.
              </div>
            )}

            {/* LD 46 / LD 47 (ledger `2026-09-17-surfaces-acceptance-completion`). Every row on this
                list is the SESSION USER'S OWN booking (`/api/my-bookings` is travelerId-scoped), so
                the audience is `owner` by construction — the panel takes it explicitly all the same,
                because the same component renders on surfaces where it is not. §13: the panel draws
                NOTHING for a booking whose listing takes no acceptance and was never declared. */}
            <BookingAcceptancePanel
              booking={{ ...booking, status: actionStatus } as any}
              audience="owner"
              invalidateKeys={[["/api/my-bookings"], [`/api/service-bookings/${booking.id}/deliverable/meta`]]}
            />

            {/* S9 (docs/DECISIONS.md ledger row 102): the session join link — server-revealed
                only for a confirmed call/video booking (see the useQuery above). Never rendered
                for any other status or delivery method; an absent joinLink here means either the
                booking doesn't qualify or the provider hasn't set one yet — both render as
                nothing (§13), never a placeholder link. */}
            {joinLink && (
              <div className="mb-2 flex items-center gap-2 flex-wrap" data-testid={`join-link-${booking.id}`}>
                <Button variant="outline" size="sm" asChild data-testid={`button-join-session-${booking.id}`}>
                  <a href={joinLink} target="_blank" rel="noopener noreferrer">
                    <Video className="w-4 h-4 mr-1" />
                    Join session
                  </a>
                </Button>
              </div>
            )}

            {goodToKnow.length > 0 && (
              <div className="mb-2 rounded-lg border border-border p-3" data-testid={`good-to-know-${booking.id}`}>
                <div className="text-xs font-semibold text-foreground mb-1.5">Good to know</div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                  {goodToKnow.map((f) => (
                    <div key={f.key} className="text-xs" data-testid={`gtk-${f.key}-${booking.id}`}>
                      <dt className="text-muted-foreground inline">{f.label}: </dt>
                      <dd className="text-foreground inline">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {balanceDue !== null && (
              <div
                className="mb-2 flex items-center gap-2 flex-wrap rounded-lg border border-border px-3 py-2 text-xs"
                data-testid={`balance-due-${booking.id}`}
              >
                <DollarSign className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" />
                <span className="text-foreground">
                  Balance of ${balanceDue.toFixed(2)} outstanding
                  {/* §13: a missing due date is omitted, never rendered as "due now". */}
                  {booking.balanceDueAt && safeFormat(booking.balanceDueAt, "MMM d, yyyy")
                    ? ` — due ${safeFormat(booking.balanceDueAt, "MMM d, yyyy")}`
                    : ""}
                </span>
                {booking.trip ? (
                  <Link
                    href={`/plans/${booking.trip.id}`}
                    className="text-primary font-medium hover:underline"
                    data-testid={`link-pay-balance-${booking.id}`}
                  >
                    Pay it on your plan →
                  </Link>
                ) : null}
              </div>
            )}

            <div className="text-sm text-muted-foreground space-y-1">
              {scheduledDay && (
                <div className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  Scheduled: {format(scheduledDay, "PPP")}
                </div>
              )}
              {booking.bookingDetails?.notes && (
                <p className="line-clamp-2">
                  Notes: {booking.bookingDetails.notes}
                </p>
              )}
            </div>

            {booking.status === "cancelled" && booking.cancellationReason && (
              <div
                className="mt-3 flex gap-2 p-3 rounded-lg bg-destructive/5 border border-destructive/20 text-sm"
                data-testid={`decline-reason-${booking.id}`}
              >
                <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-destructive" />
                <div>
                  <span className="font-medium text-destructive">Decline reason: </span>
                  <span className="text-foreground">{booking.cancellationReason}</span>
                </div>
              </div>
            )}

            {showVisaTimeline && booking.bookingMetadata && (
              <VisaStatusTimeline metadata={booking.bookingMetadata} bookingId={booking.id} />
            )}

            {/* LD 48/50: a purchased BUNDLE's parts, their outcomes and what settled. The panel
                draws NOTHING for a booking that has no component rows, so it is mounted
                unconditionally rather than behind a client-side "is this a bundle?" guess — the
                server's own read is the authority on that (§18 rule 1). */}
            <BundleComponentsPanel bookingId={booking.id} audience="traveler" />
            {/* LD 54: a Q&A Session's Start / countdown / chat. Draws nothing unless the server says this booking is one. */}
            <QaSessionPanel bookingId={booking.id} />
            {/* CN-1e-UI: the task log for a confirmed concierge hire. */}
            {isConfirmedConciergeBooking(booking) && (
              <div className="mt-2">
                <ConciergeTaskLogButton
                  bookingId={booking.id}
                  tripId={booking.tripId}
                  viewer="traveler"
                  expertFirstName={firstNameOf(booking.provider?.displayName ?? null) ?? ""}
                  listingServiceId={booking.service?.id ?? booking.serviceId}
                />
              </div>
            )}
          </div>
          
          <div className="text-right">
            <p className="font-bold text-lg" data-testid={`text-amount-${booking.id}`}>
              ${((booking.amountCharged != null && Number.isFinite(parseFloat(booking.amountCharged))
                ? parseFloat(booking.amountCharged)
                : parseFloat(booking.totalAmount)) || 0).toFixed(2)}
            </p>
            {booking.amountCharged &&
              booking.amountCharged !== parseFloat(booking.totalAmount || "0").toFixed(2) && (
              <p className="text-xs text-muted-foreground" data-testid={`text-amount-paid-${booking.id}`}>
                Paid, including fees
              </p>
            )}
            {refundSummaryLine(booking.refundSummary) && (
              // R163 amendment: the server's own sentence about what went back — "$40.00 of $80.00
              // refunded", or a shared-payment refund that is never attributed to this one booking.
              <p className="text-xs text-muted-foreground mt-1" data-testid={`text-refund-summary-${booking.id}`}>
                {refundSummaryLine(booking.refundSummary)}
              </p>
            )}
            <div className="flex gap-2 mt-2 flex-wrap justify-end">
              {actionStatus === "payment_pending" && !waitlist && (
                <Button
                  size="sm"
                  onClick={async () => {
                    setResumeOpen(true);
                    setResumeError(null);
                    setResumePi(null);
                    setResuming(true);
                    try {
                      const res = await apiRequest("POST", `/api/bookings/${booking.id}/resume-payment`, {});
                      const data = await res.json();
                      if (!data.paymentIntent?.clientSecret) {
                        setResumeError("This payment cannot be resumed. Start checkout again from your cart.");
                        return;
                      }
                      setResumePi({
                        clientSecret: data.paymentIntent.clientSecret,
                        paymentIntentId: data.paymentIntent.paymentIntentId,
                        amount: data.paymentIntent.amount,
                        bookingIds: Array.isArray(data.bookingIds) ? data.bookingIds : [booking.id],
                      });
                    } catch (err) {
                      setResumeError(apiRefusalMessage(err, "This payment cannot be resumed."));
                    } finally {
                      setResuming(false);
                    }
                  }}
                  data-testid={`button-complete-payment-${booking.id}`}
                >
                  Complete payment
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-300 text-red-700 hover:bg-red-50"
                  onClick={() => setCancelOpen(true)}
                  data-testid={`button-cancel-booking-${booking.id}`}
                >
                  <XCircle className="w-4 h-4 mr-1" />
                  Cancel booking
                </Button>
              )}
              {canConfirmOrDispute && (
                <>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => confirmMutation.mutate()}
                    disabled={confirmMutation.isPending}
                    data-testid={`button-confirm-completion-${booking.id}`}
                  >
                    <ShieldCheck className="w-4 h-4 mr-1" />
                    Confirm completion
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-red-300 text-red-700 hover:bg-red-50"
                    onClick={() => setDisputeOpen(true)}
                    disabled={disputeMutation.isPending}
                    data-testid={`button-dispute-${booking.id}`}
                  >
                    <AlertTriangle className="w-4 h-4 mr-1" />
                    Dispute
                  </Button>
                </>
              )}
              {isDisputed && (
                <span className="text-xs text-red-700 font-medium self-center" data-testid={`text-dispute-under-review-${booking.id}`}>
                  Dispute under review{" "}
                  <a
                    href={helpArticlePath("disputes-and-under-review")}
                    className="font-normal underline underline-offset-2"
                    data-testid={`link-dispute-help-${booking.id}`}
                  >
                    What this means
                  </a>
                </span>
              )}
              {canReview && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => onReview(booking)}
                  data-testid={`button-review-${booking.id}`}
                >
                  <Star className="w-4 h-4 mr-1" />
                  Review
                </Button>
              )}
              {(() => {
                // R164/R165 follow-up: an expired row says what happened next and where to go —
                // never a dead row (the checkout was released; the item went back to the plan).
                const next = expiredBookingNextStep({ ...booking, status: actionStatus });
                return next ? (
                  <>
                    <span className="text-xs text-muted-foreground self-center" data-testid={`text-expired-next-${booking.id}`}>
                      {next.line}
                    </span>
                    <Button variant="default" size="sm" asChild data-testid={`button-expired-next-${booking.id}`}>
                      <Link href={next.href}>{next.cta}</Link>
                    </Button>
                  </>
                ) : null;
              })()}
              {booking.tripId && actionStatus !== "expired" && (
                <Button variant="outline" size="sm" asChild data-testid={`button-view-itinerary-${booking.id}`}>
                  <Link href={`/my-itinerary/${booking.tripId}`}>
                    <Package className="w-4 h-4 mr-1" />
                    View Itinerary
                  </Link>
                </Button>
              )}
              {booking.contractId && (
                <Button variant="outline" size="sm" asChild data-testid={`button-view-contract-${booking.id}`}>
                  <Link href={`/contracts/${booking.contractId}`}>
                    <FileText className="w-4 h-4 mr-1" />
                    Contract
                  </Link>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                data-testid={`button-message-${booking.id}`}
                onClick={() => askExpert({ bookingId: booking.id })}
              >
                <MessageSquare className="w-4 h-4 mr-1" />
                Message
              </Button>
            </div>
          </div>
        </div>
      </CardContent>

      {/* The ONE traveler cancellation dialog (ledger `2026-09-14-transport-card-cancel`). Its
          preview query, its refund wording and its toast moved into the shared component so the
          transport card reuses them instead of authoring a second copy (§18 rule 1). Every
          testid and every word is unchanged. */}
      <CancelBookingDialog
        bookingId={booking.id}
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        onCancelled={() => queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] })}
      />

      <Dialog open={disputeOpen} onOpenChange={setDisputeOpen}>
        <DialogContent data-testid={`dialog-dispute-${booking.id}`}>
          <DialogHeader>
            <DialogTitle>Dispute this booking</DialogTitle>
            <DialogDescription>
              Tell us what went wrong. Submitting a dispute pauses the payout to your provider while our
              team reviews it — you don't need to contact your bank.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={disputeReason}
            onChange={(e) => setDisputeReason(e.target.value)}
            placeholder="Describe the issue (e.g. the service wasn't delivered as booked)…"
            rows={4}
            data-testid={`textarea-dispute-reason-${booking.id}`}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisputeOpen(false)} data-testid={`button-dispute-cancel-${booking.id}`}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => disputeMutation.mutate(disputeReason.trim())}
              disabled={disputeMutation.isPending || disputeReason.trim().length === 0}
              data-testid={`button-dispute-submit-${booking.id}`}
            >
              Submit dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={resumeOpen}
        onOpenChange={(open) => {
          setResumeOpen(open);
          if (!open) {
            setResumePi(null);
            setResumeError(null);
          }
        }}
      >
        <DialogContent
          className="sm:max-w-md max-h-[min(90dvh,800px)] overflow-y-auto"
          data-testid={`dialog-complete-payment-${booking.id}`}
        >
          <DialogHeader>
            <DialogTitle>Complete payment</DialogTitle>
            <DialogDescription>
              This booking is waiting for payment. The amount below is the one already reserved for it.
            </DialogDescription>
          </DialogHeader>
          {resuming && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading payment…
            </div>
          )}
          {resumeError && (
            <p className="text-sm text-red-700" data-testid={`text-resume-error-${booking.id}`}>
              {resumeError}
            </p>
          )}
          {resumePi && (
            <StripeCheckout
              heading={BOOKING_CHECKOUT_HEADING}
              paymentIntent={resumePi}
              bookingIds={resumePi.bookingIds}
              onSuccess={async (paymentIntentId) => {
                try {
                  await apiRequest("POST", "/api/bookings/confirm-payment", {
                    bookingId: booking.id,
                    paymentIntentId,
                  });
                  queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
                  setResumeOpen(false);
                  toast({ title: "Payment received", description: "This booking is paid." });
                } catch (err) {
                  setResumeError(
                    apiRefusalMessage(
                      err,
                      "Payment went through, but we could not confirm it yet. Refresh this page in a moment.",
                    ),
                  );
                }
              }}
              onError={(message) => setResumeError(message)}
              onCancel={() => setResumeOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ReviewDialog({ 
  open, 
  onOpenChange, 
  booking 
}: { 
  open: boolean; 
  onOpenChange: (open: boolean) => void; 
  booking: Booking | null;
}) {
  const { toast } = useToast();
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [hoveredRating, setHoveredRating] = useState(0);

  const mutation = useMutation({
    mutationFn: async (data: { rating: number; reviewText: string }) => {
      return apiRequest("POST", `/api/services/${booking?.serviceId}/reviews`, {
        bookingId: booking?.id,
        rating: data.rating,
        reviewText: data.reviewText,
      });
    },
    onSuccess: () => {
      toast({ title: "Review submitted", description: "Thank you for your feedback!" });
      queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
      onOpenChange(false);
      setRating(5);
      setReviewText("");
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to submit review", variant: "destructive" });
    },
  });

  const handleSubmit = () => {
    if (rating < 1 || rating > 5) {
      toast({ title: "Invalid rating", description: "Please select a rating", variant: "destructive" });
      return;
    }
    mutation.mutate({ rating, reviewText });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle data-testid="text-review-dialog-title">Leave a Review</DialogTitle>
          <DialogDescription>
            Share your experience with this service
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div>
            <Label className="mb-2 block">Rating</Label>
            <div className="flex gap-1" data-testid="input-rating-stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoveredRating(star)}
                  onMouseLeave={() => setHoveredRating(0)}
                  className="p-1 transition-transform hover:scale-110"
                  data-testid={`button-star-${star}`}
                >
                  <Star 
                    className={`w-8 h-8 ${
                      star <= (hoveredRating || rating) 
                        ? "fill-yellow-400 text-yellow-400" 
                        : "text-muted-foreground"
                    }`} 
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label htmlFor="reviewText" className="mb-2 block">Your Review (optional)</Label>
            <Textarea
              id="reviewText"
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder="Tell others about your experience..."
              rows={4}
              data-testid="input-review-text"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button 
            variant="outline" 
            onClick={() => onOpenChange(false)}
            data-testid="button-cancel-review"
          >
            Cancel
          </Button>
          <Button 
            onClick={handleSubmit} 
            disabled={mutation.isPending}
            data-testid="button-submit-review"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Submitting...
              </>
            ) : (
              "Submit Review"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="py-8 text-center text-muted-foreground">
        {message}
      </CardContent>
    </Card>
  );
}
