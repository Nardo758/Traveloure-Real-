import { useState, useEffect, useMemo } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ExpertLayout } from "@/components/expert/expert-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader, EmptyState, StatusBadge } from "@/components/backoffice/primitives";
import { SellerQuotesPanel } from "@/components/quotes/SellerQuotesPanel";
import { HANDOFF_KIND_LABEL } from "@shared/handoff";
// QA-1 (ledger 90 follow-up): this page had its own hand-written History predicate
// (`status === "confirmed" || status === "completed"`), never the shared module Inbox/Today/
// Customers/Money all consume — the same "sixth answer" ledger 90 closed elsewhere. Consuming
// the shared predicate here closes the parity gap rather than adding a second, hand-kept copy.
import { isEarningBooking, isHistoryBooking } from "@shared/booking-visibility";
import { isEarningBookingRow } from "@shared/payment-on-record";
import {
  Inbox as InboxIcon,
  CalendarDays,
  MapPin,
  ExternalLink,
  User,
  Star,
  ShieldAlert,
  ClipboardCheck,
  Send,
  Loader2,
  Plane,
  FileCheck,
  Search,
  ThumbsUp,
  ThumbsDown,
  Plus,
  X,
  ListChecks,
  DollarSign,
  Clock,
  CheckCircle,
  MessageSquare,
  Lightbulb,
  ConciergeBell,
  HelpCircle,
} from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { parseApiErrorMessage } from "@/lib/api-error";
import {
  answerRefusal,
  questionContext,
  questionText,
  questionsTabLabel,
  type InboxQuestion,
} from "@/lib/inbox-questions";
import { readBookingRequestClaim } from "@/lib/booking-agent-claim";
// Ledger `2026-09-20-handoff-born-received`: a pooled row can now be born `received` (the ruled
// value) as well as the legacy `pending` — this reader is the ONE place that already maps both to
// the same reading (§18 rule 1), so the queue's rank and its action controls read through it
// rather than restating a second `=== "pending"` literal.
import { readBookingAgentStatus } from "@/lib/booking-agent-status";
import { VerifyRequestButton } from "@/components/booking-agent/VerifyRequestButton";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useConversationThreads } from "@/hooks/use-conversation-threads";
import { threadChatPath } from "@/lib/earner-address";
// LD 47 (ledger `2026-09-17-surfaces-acceptance-completion`): the seller's declared-completion
// control and read-out. `/api/expert/bookings` carries the SERVER's own `completionDeclaration`,
// so the traveler's review window is never counted out on this page.
import { SellerCompletionPanel } from "@/components/bookings/SellerCompletionPanel";
import { BundleComponentsPanel } from "@/components/bookings/BundleComponentsPanel";
import { QaSessionPanel } from "@/components/live/QaSessionPanel";
import { ConciergeTaskLogButton } from "@/components/concierge-task-log";
import { isConfirmedConciergeBooking } from "@/lib/concierge-task-copy";
import { firstNameOf } from "@/lib/concierge-hire-copy";
// B1-1: the one rule for whether Accept can succeed, read off the server's own paymentOnRecord.
import { BOOKING_ACCEPT_COPY, acceptIsOfferable } from "@shared/booking-accept";

// ─── Shared shapes ──────────────────────────────────────────────────────────

// Visa metadata rides service_bookings.booking_metadata (lifted with the visa-status
// management from the retired /expert/bookings page — Console IA C5).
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

// Shape per GET /api/expert/bookings (audit B-6): traveler is a nested sanitized object
// (displayName), and there is no `date` field — createdAt is the request timestamp.
interface InboxBooking {
  id: string;
  traveler?: { displayName?: string | null } | null;
  createdAt?: string;
  status: string;
  tripId?: string;
  totalAmount?: string | number | null;
  platformFee?: string | number | null;
  providerEarnings?: string | number | null;
  notes?: string;
  bookingMetadata?: VisaBookingMetadata;
  [key: string]: any;
}

interface AssignedTrip {
  trip_id: string;
  assignment_id: string;
  trip_title: string;
  destination: string;
  start_date: string;
  end_date: string;
  traveler_name: string;
  traveler_user_id?: string;
  status: "pending" | "accepted";
  assigned_at?: string;
  suggestion_count?: number;
  // Concierge revision (ledger 2026-08-22-concierge-revision-p2): present only when this
  // assignment is a ready-made revision request — the buyer's note rides on the advisor row.
  revision_status?: string | null;
  revision_request_note?: string | null;
}

const formatDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

// ─── Queue · Section 1: Bookings needing a response ─────────────────────────

function BookingsSection() {
  const { toast } = useToast();
  const [declineDialog, setDeclineDialog] = useState<{ open: boolean; bookingId: string | null; reason: string }>({
    open: false,
    bookingId: null,
    reason: "",
  });

  const { data: bookings, isLoading } = useQuery<InboxBooking[]>({
    queryKey: ["/api/expert/bookings"],
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: string; reason?: string }) =>
      apiRequest("PATCH", `/api/expert/bookings/${id}/status`, { status, ...(reason ? { reason } : {}) }),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/expert/bookings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/provider/bookings"] });
      toast({
        title: variables.status === "confirmed" ? "Booking accepted" : "Booking declined",
        description:
          variables.status === "confirmed"
            ? "The booking has been confirmed."
            : "The booking has been declined.",
      });
    },
    onError: (err: any) => {
      // B1-1: the server's own refusal, in its own words. This used to collapse every failure into
      // "Please try again", which for an unpaid request was advice that could never work.
      toast({
        title: "Action failed",
        description: parseApiErrorMessage(err, BOOKING_ACCEPT_COPY.updateFailed),
        variant: "destructive",
      });
    },
  });

  const openDeclineDialog = (bookingId: string) => {
    setDeclineDialog({ open: true, bookingId, reason: "" });
  };

  const closeDeclineDialog = () => {
    setDeclineDialog({ open: false, bookingId: null, reason: "" });
  };

  const confirmDecline = () => {
    if (!declineDialog.bookingId) return;
    statusMutation.mutate({
      id: declineDialog.bookingId,
      status: "cancelled",
      reason: declineDialog.reason.trim() || undefined,
    });
    closeDeclineDialog();
  };

  const pending = (bookings ?? []).filter((b) => b.status === "pending");

  return (
    <>
      <section data-testid="section-inbox-bookings">
        <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
          Bookings needing a response {pending.length > 0 && `(${pending.length})`}
        </h2>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
          </div>
        ) : pending.length === 0 ? (
          <EmptyState icon={CalendarDays} title="No bookings waiting" body="New booking requests will show up here." testId="empty-inbox-bookings" />
        ) : (
          <div className="space-y-2">
            {pending.map((booking) => (
              <Card key={booking.id} className="border border-console-light" data-testid={`inbox-booking-${booking.id}`}>
                <CardContent className="p-4 flex items-start justify-between gap-4 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-medium text-console-darkest flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-console-mid" />
                        {booking.traveler?.displayName || "Traveler"}
                      </span>
                      <StatusBadge status={booking.status} />
                    </div>
                    {booking.createdAt && (
                      <p className="text-xs text-console-mid">
                        Requested {new Date(booking.createdAt).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2 flex-shrink-0">
                    {/* B1-1: Accept is offered only when the server would accept it. An unpaid
                        request says so instead of rendering a button whose 409 read "try again". */}
                    {acceptIsOfferable(booking) ? (
                      <Button
                        size="sm"
                        className="bg-green-600 hover:bg-green-700 text-white"
                        disabled={statusMutation.isPending}
                        onClick={() => statusMutation.mutate({ id: booking.id, status: "confirmed" })}
                        data-testid={`button-accept-booking-${booking.id}`}
                      >
                        Accept
                      </Button>
                    ) : (
                      <span
                        className="text-xs text-console-mid self-center max-w-[22ch]"
                        title={BOOKING_ACCEPT_COPY.awaitingPaymentHint}
                        data-testid={`text-awaiting-payment-${booking.id}`}
                      >
                        {BOOKING_ACCEPT_COPY.awaitingPayment}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 border-red-300 hover:bg-red-50"
                      disabled={statusMutation.isPending}
                      onClick={() => openDeclineDialog(booking.id)}
                      data-testid={`button-decline-booking-${booking.id}`}
                    >
                      Decline
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Decline confirmation dialog — prevents accidental cancellations */}
      <Dialog open={declineDialog.open} onOpenChange={(open) => { if (!open) closeDeclineDialog(); }}>
        <DialogContent className="max-w-md" data-testid="dialog-decline-booking">
          <DialogHeader>
            <DialogTitle>Decline this booking?</DialogTitle>
            <DialogDescription>
              The traveler will be notified. You can optionally include a short reason — it helps them understand what happened and find a better fit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="decline-reason-inbox">Reason (optional)</Label>
            <Textarea
              id="decline-reason-inbox"
              value={declineDialog.reason}
              onChange={(e) => setDeclineDialog((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="e.g. I'm fully booked for those dates, or this trip is outside my area of expertise."
              rows={3}
              maxLength={500}
              data-testid="input-decline-reason"
            />
            {declineDialog.reason.length > 0 && (
              <p className="text-xs text-muted-foreground text-right">{declineDialog.reason.length}/500</p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeDeclineDialog} data-testid="button-cancel-decline">
              Keep booking
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDecline}
              disabled={statusMutation.isPending}
              data-testid="button-confirm-decline"
            >
              {statusMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Declining...
                </>
              ) : (
                "Decline booking"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Queue · Section 6: Disputed bookings (read-only) — shares the same query ───

function DisputedBookingsSection() {
  const { data: bookings, isLoading } = useQuery<InboxBooking[]>({
    queryKey: ["/api/expert/bookings"],
  });
  const disputed = (bookings ?? []).filter((b) => b.status === "disputed");

  return (
    <section data-testid="section-inbox-disputes">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Disputed bookings {disputed.length > 0 && `(${disputed.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-16 rounded-lg" />
      ) : disputed.length === 0 ? (
        <EmptyState icon={ShieldAlert} title="No disputes" body="Disputed bookings will appear here." testId="empty-inbox-disputes" />
      ) : (
        <div className="space-y-2">
          {disputed.map((booking) => (
            <Card key={booking.id} className="border border-amber-200 bg-amber-50/50" data-testid={`inbox-dispute-${booking.id}`}>
              <CardContent className="p-4 flex items-start gap-3">
                <ShieldAlert className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-console-darkest">
                    {booking.traveler?.displayName || "A traveler"} disputed this booking
                  </p>
                  <p className="text-xs text-console-mid mt-0.5">
                    The platform team is reviewing it; related earnings stay held until it resolves.
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Queue · Section 2: Assignment invites ──────────────────────────────────

// ─── Queue · Handoffs to accept (R323, step 7b; surface spec §12 step 2, R-n) ───────────────────
// Routing PROPOSES; the expert ACCEPTS here. Accepting captures the traveler's held fee (R-q) and
// opens the plan in suggestion mode — every change the expert makes is a suggestion the traveler
// accepts or declines. Declining sends the ask back to the admin queue.
interface InboxHandoff {
  id: string;
  tripId: string;
  kind: "polish" | "book" | "plan_all";
  status: string;
  scopeItemIds: string[];
  feeCents: number | null;
  prepaid: boolean;
  acceptedAt?: string | null;
  deliveredAt?: string | null;
}

// ─── HO-1 (ledger `2026-11-03-ho1-expert-deliver-controls`): an ACCEPTED handoff stays on the expert's
// screen until it is delivered or given up. Deliver only changes status — the expert is paid at the
// traveler's Approve (handoff.service.ts), never here — and a server refusal is shown in its own words.
// Wording approved — Leon (Nov 6, 2026).
export const HANDOFF_WORKING_COPY = {
  heading: "In progress",
  openPlan: "Open the plan",
  cannotDo: "Can't do this",
  deliver: "Deliver",
  offerOnTripSupport: "Offer on-trip support",
  deliveredWaiting: "Delivered · waiting for the traveler",
  why: "Why?",
  reasonWithdrew: "I'm withdrawing",
  reasonUnbookable: "It can't be booked",
  confirm: "Confirm",
  deliveredTitle: "Delivered",
  deliveredBody: "The traveler can approve it or ask for changes.",
  refusedTitle: "Not yet",
  recordedTitle: "Recorded",
  recordedBody: "The traveler has been told and their fee is being returned.",
} as const;

export type CannotDoReason = "withdrew" | "unbookable";

/** The reasons an expert may give. "It can't be booked" only applies where the handoff books something. */
export function cannotDoReasons(kind: InboxHandoff["kind"]): CannotDoReason[] {
  return kind === "book" || kind === "plan_all" ? ["withdrew", "unbookable"] : ["withdrew"];
}

export type HandoffActionResult = { ok: boolean; title: string; description?: string };

/**
 * Post Deliver or Can't do this, and say what happened. The list and the assigned trips are refetched
 * either way. A refusal's sentence is the server's own `message`, never a paraphrase.
 */
export async function runHandoffWorkAction(
  id: string,
  action: { type: "deliver"; offerOnTripSupport: boolean } | { type: "cannot-book"; reason: CannotDoReason },
  deps: { request: typeof apiRequest; invalidate: (key: string) => void },
): Promise<HandoffActionResult> {
  const copy = HANDOFF_WORKING_COPY;
  let result: HandoffActionResult;
  try {
    if (action.type === "deliver") {
      await deps.request("POST", `/api/handoffs/${id}/deliver`, { offerOnTripSupport: action.offerOnTripSupport });
      result = { ok: true, title: copy.deliveredTitle, description: copy.deliveredBody };
    } else {
      await deps.request("POST", `/api/handoffs/${id}/cannot-book`, { reason: action.reason });
      result = { ok: true, title: copy.recordedTitle, description: copy.recordedBody };
    }
  } catch (err) {
    const status = err instanceof Error ? Number(err.message.match(/^(\d+):/)?.[1]) : NaN;
    const message = parseApiErrorMessage(err, "");
    result = status === 409
      ? { ok: false, title: copy.refusedTitle, description: message || undefined }
      : { ok: false, title: "That didn't go through", description: message || undefined };
  }
  deps.invalidate("/api/expert/handoffs");
  deps.invalidate("/api/expert/assigned-trips");
  return result;
}

function scopeLine(h: InboxHandoff): string {
  return h.kind === "plan_all" ? "The whole plan" : `${h.scopeItemIds.length} stop${h.scopeItemIds.length === 1 ? "" : "s"}`;
}

export function WorkingHandoffCard(props: {
  handoff: InboxHandoff;
  pending: boolean;
  offerOnTripSupport: boolean;
  onOfferChange: (v: boolean) => void;
  confirming: boolean;
  reason: CannotDoReason | null;
  onReasonChange: (r: CannotDoReason) => void;
  onCannotDo: () => void;
  onConfirm: () => void;
  onDeliver: () => void;
}) {
  const { handoff: h } = props;
  const copy = HANDOFF_WORKING_COPY;
  const reasonLabel: Record<CannotDoReason, string> = { withdrew: copy.reasonWithdrew, unbookable: copy.reasonUnbookable };
  return (
    <Card className="border border-console-light" data-testid={`inbox-working-${h.id}`}>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="font-medium text-console-darkest">{HANDOFF_KIND_LABEL[h.kind] ?? h.kind}</p>
            <p className="text-xs text-console-mid">{scopeLine(h)}</p>
            {h.status === "delivered" && (
              <p className="text-xs text-console-mid mt-1" data-testid={`text-handoff-delivered-${h.id}`}>{copy.deliveredWaiting}</p>
            )}
          </div>
          <div className="flex flex-col items-end gap-2">
            {h.status === "accepted" && (
              <label className="flex items-center gap-2 text-sm text-console-darkest" data-testid={`label-handoff-support-${h.id}`}>
                <input
                  type="checkbox"
                  checked={props.offerOnTripSupport}
                  disabled={props.pending}
                  onChange={(e) => props.onOfferChange(e.target.checked)}
                  data-testid={`checkbox-handoff-support-${h.id}`}
                />
                {copy.offerOnTripSupport}
              </label>
            )}
            <div className="flex gap-2 flex-wrap">
              <Button size="sm" variant="outline" asChild data-testid={`button-handoff-open-${h.id}`}>
                <Link href={`/expert/workspace/${h.tripId}`}>{copy.openPlan}</Link>
              </Button>
              {h.status === "accepted" && (
                <>
                  <Button size="sm" variant="ghost" disabled={props.pending} onClick={props.onCannotDo} data-testid={`button-handoff-cannot-${h.id}`}>
                    {copy.cannotDo}
                  </Button>
                  <Button size="sm" disabled={props.pending} onClick={props.onDeliver} data-testid={`button-handoff-deliver-${h.id}`}>
                    {copy.deliver}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
        {h.status === "accepted" && props.confirming && (
          <fieldset className="space-y-2 border-t border-console-light pt-3" data-testid={`form-handoff-cannot-${h.id}`}>
            <legend className="text-sm font-medium text-console-darkest">{copy.why}</legend>
            {cannotDoReasons(h.kind).map((r) => (
              <label key={r} className="flex items-center gap-2 text-sm text-console-darkest">
                <input
                  type="radio"
                  name={`handoff-cannot-${h.id}`}
                  value={r}
                  checked={props.reason === r}
                  onChange={() => props.onReasonChange(r)}
                  data-testid={`radio-handoff-cannot-${r}-${h.id}`}
                />
                {reasonLabel[r]}
              </label>
            ))}
            <Button size="sm" variant="outline" disabled={props.pending || !props.reason} onClick={props.onConfirm} data-testid={`button-handoff-cannot-confirm-${h.id}`}>
              {copy.confirm}
            </Button>
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}

function WorkingHandoffs({ working }: { working: InboxHandoff[] }) {
  const { toast } = useToast();
  const [offer, setOffer] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [reason, setReason] = useState<CannotDoReason | null>(null);
  const act = useMutation({
    mutationFn: (v: { id: string; action: Parameters<typeof runHandoffWorkAction>[1] }) =>
      runHandoffWorkAction(v.id, v.action, { request: apiRequest, invalidate: (key) => queryClient.invalidateQueries({ queryKey: [key] }) }),
    onSuccess: (r) => {
      toast({ title: r.title, description: r.description, variant: r.ok ? undefined : "destructive" });
      if (r.ok) {
        setConfirming(null);
        setReason(null);
      }
    },
  });
  if (working.length === 0) return null;
  return (
    <section data-testid="section-inbox-handoffs-working" className="mt-4">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">{HANDOFF_WORKING_COPY.heading}</h2>
      <div className="space-y-2">
        {working.map((h) => (
          <WorkingHandoffCard
            key={h.id}
            handoff={h}
            pending={act.isPending}
            offerOnTripSupport={offer[h.id] ?? false}
            onOfferChange={(v) => setOffer((o) => ({ ...o, [h.id]: v }))}
            confirming={confirming === h.id}
            reason={confirming === h.id ? reason : null}
            onReasonChange={setReason}
            onCannotDo={() => {
              setConfirming(h.id);
              setReason(null);
            }}
            onConfirm={() => reason && act.mutate({ id: h.id, action: { type: "cannot-book", reason } })}
            onDeliver={() => act.mutate({ id: h.id, action: { type: "deliver", offerOnTripSupport: offer[h.id] ?? false } })}
          />
        ))}
      </div>
    </section>
  );
}

export function HandoffsSection() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{ proposed: InboxHandoff[]; working: InboxHandoff[] }>({ queryKey: ["/api/expert/handoffs"] });
  const answer = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "accept" | "decline" }) => {
      const res = await apiRequest("POST", `/api/handoffs/${id}/${decision}`, {});
      return res.json();
    },
    onSuccess: (_d, v) => {
      queryClient.invalidateQueries({ queryKey: ["/api/expert/handoffs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/expert/assigned-trips"] });
      toast({ title: v.decision === "accept" ? "Accepted" : "Declined", description: v.decision === "accept" ? "Open the plan in your workspace — your changes go to the traveler as suggestions." : "We'll find another local." });
    },
    onError: (err: any) => toast({ title: "That didn't go through", description: err.message, variant: "destructive" }),
  });
  const proposed = data?.proposed ?? [];
  const working = data?.working ?? [];
  return (
    <>
    <section data-testid="section-inbox-handoffs">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Handoffs to accept {proposed.length > 0 && `(${proposed.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : proposed.length === 0 ? (
        <EmptyState icon={MapPin} title="No handoffs waiting" body="When a traveler asks for a local and you're the match, it appears here." testId="empty-inbox-handoffs" />
      ) : (
        <div className="space-y-2">
          {proposed.map((h) => (
            <Card key={h.id} className="border border-console-light" data-testid={`inbox-handoff-${h.id}`}>
              <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-medium text-console-darkest">{HANDOFF_KIND_LABEL[h.kind] ?? h.kind}</p>
                  <p className="text-xs text-console-mid">
                    {scopeLine(h)}
                    {h.prepaid ? " · included revision" : h.feeCents ? ` · fee $${(h.feeCents / 100).toFixed(2)}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" asChild data-testid={`button-handoff-view-${h.id}`}>
                    <Link href={`/expert/workspace/${h.tripId}`}>Read the plan</Link>
                  </Button>
                  <Button size="sm" variant="ghost" disabled={answer.isPending} onClick={() => answer.mutate({ id: h.id, decision: "decline" })} data-testid={`button-handoff-decline-${h.id}`}>
                    Decline
                  </Button>
                  <Button size="sm" disabled={answer.isPending} onClick={() => answer.mutate({ id: h.id, decision: "accept" })} data-testid={`button-handoff-accept-${h.id}`}>
                    Accept
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
    <WorkingHandoffs working={working} />
    </>
  );
}

function AssignmentInvitesSection() {
  const { toast } = useToast();
  const { data: assignedTrips, isLoading } = useQuery<AssignedTrip[]>({
    queryKey: ["/api/expert/assigned-trips"],
  });

  const acceptMutation = useMutation({
    mutationFn: async (assignmentId: string) => {
      const res = await apiRequest("POST", `/api/expert/assignments/${assignmentId}/accept`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/expert/assigned-trips"] });
      toast({ title: "Trip accepted", description: "You can now open it in the workspace." });
    },
    onError: (err: any) => {
      toast({ title: "Could not accept trip", description: err.message, variant: "destructive" });
    },
  });

  // R323: a pending row that is a HANDOFF's proposal is answered in "Handoffs to accept" above.
  const { data: handoffData } = useQuery<{ proposed: InboxHandoff[] }>({ queryKey: ["/api/expert/handoffs"] });
  const handoffTrips = new Set((handoffData?.proposed ?? []).map((h) => h.tripId));
  const pending = (assignedTrips ?? []).filter((t) => t.status === "pending" && !handoffTrips.has(t.trip_id));

  return (
    <section data-testid="section-inbox-assignments">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Assignment invites {pending.length > 0 && `(${pending.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : pending.length === 0 ? (
        <EmptyState icon={MapPin} title="No pending invites" body="Trips travelers assign to you will appear here." testId="empty-inbox-assignments" />
      ) : (
        <div className="space-y-2">
          {pending.map((trip) => (
            <Card key={trip.trip_id} className="border border-console-light" data-testid={`inbox-assignment-${trip.trip_id}`}>
              <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-medium text-console-darkest truncate">{trip.trip_title || trip.destination}</p>
                  <p className="text-xs text-console-mid">
                    {trip.destination} · {formatDate(trip.start_date)} – {formatDate(trip.end_date)} · {trip.traveler_name}
                  </p>
                </div>
                <Button
                  size="sm"
                  className="flex-shrink-0"
                  onClick={() => acceptMutation.mutate(trip.assignment_id)}
                  disabled={acceptMutation.isPending}
                  data-testid={`button-accept-assignment-${trip.trip_id}`}
                >
                  Accept
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Queue · Section 3: Coordination engagements ────────────────────────────

interface CoordinationEngagement {
  id: string;
  tripId: string | null;
  experienceType: string;
  status: string | null;
  destination: string | null;
  dates: Record<string, unknown> | null;
  feePaymentStatus: string | null;
  createdAt: string | null;
}

function CoordinationEngagementsSection() {
  const { data, isLoading } = useQuery<{ engagements: CoordinationEngagement[] }>({
    queryKey: ["/api/expert/coordination-engagements"],
  });
  const engagements = data?.engagements ?? [];

  return (
    <section data-testid="section-inbox-coordination">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Coordination engagements {engagements.length > 0 && `(${engagements.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : engagements.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="No coordination engagements" body="Events assigned to you for coordination will appear here." testId="empty-inbox-coordination" />
      ) : (
        <div className="space-y-2">
          {engagements.map((e) => (
            <Card key={e.id} className="border border-console-light" data-testid={`inbox-engagement-${e.id}`}>
              <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-medium text-console-darkest capitalize">{e.experienceType} coordination</span>
                    <StatusBadge status={e.status ?? "intake"} />
                    {e.feePaymentStatus === "paid" && (
                      <Badge className="text-[10px] bg-green-100 text-green-700 hover:bg-green-100">Fee paid</Badge>
                    )}
                  </div>
                  <p className="text-xs text-console-mid">{e.destination ?? "Destination TBC"}</p>
                </div>
                {e.tripId ? (
                  <Button size="sm" variant="outline" className="gap-1.5 flex-shrink-0" asChild data-testid={`button-open-engagement-${e.id}`}>
                    <Link href={`/expert/workspace/${e.tripId}`}>
                      <ExternalLink className="w-3.5 h-3.5" /> Open workspace
                    </Link>
                  </Button>
                ) : (
                  <Badge variant="outline" className="flex-shrink-0 text-[10px]">Awaiting trip setup</Badge>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Queue · Section 4: Agent-booking requests ──────────────────────────────

interface AffiliateBookingRequest {
  id: string;
  expertId: string | null;
  tripId: string | null;
  // Ledger `2026-09-18-concierge-handoff`: only present on a row born from a concierge hand-off.
  itineraryItemId?: string | null;
  serviceBookingId?: string | null;
  itemName: string;
  partnerName: string;
  partnerCategory?: string | null;
  travelDate?: string | null;
  travelers?: number | null;
  userNotes?: string | null;
  expertNotes?: string | null;
  confirmationRef?: string | null;
  price?: string | number | null;
  status: string;
  createdAt: string;
  // The AI booking copilot's verification leg rides this full-row select automatically
  // (ledger `2026-09-20-concierge-plan-read` gives it a control on THIS queue too).
  verification?: unknown;
}

function AgentBookingRequestsSection() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [confirmRefById, setConfirmRefById] = useState<Record<string, string>>({});

  const { data: requests, isLoading } = useQuery<AffiliateBookingRequest[]>({
    queryKey: ["/api/affiliate-booking-requests/expert"],
  });

  // THE CLAIM (ledger `2026-09-08-assignment-is-claimed`, executed by
  // `2026-09-15-booking-agent-claim`). This used to PATCH `{ expertId: "self" }` through the
  // generic update rail — an identity on the wire, and a plain UPDATE, so two agents pressing
  // Claim at the same moment both "won" and the second silently took the row from the first. It
  // now posts to the ONE claim rail, which takes NO body, derives the claimant from the session
  // (§14) and writes through a single atomic conditional (§15). A 409 means someone else got
  // there first — it is surfaced as that, and the list is refetched so the row stops offering a
  // control the server will refuse.
  const claimMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/affiliate-booking-requests/${id}/claim`);
      return res.json();
    },
    onSuccess: (data: { alreadyYours?: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/affiliate-booking-requests/expert"] });
      toast({ title: data?.alreadyYours ? "Already yours" : "Request claimed" });
    },
    onError: (err: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/affiliate-booking-requests/expert"] });
      toast({ title: "Could not claim request", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, any> }) => {
      const res = await apiRequest("PATCH", `/api/affiliate-booking-requests/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/affiliate-booking-requests/expert"] });
      toast({ title: "Request updated" });
    },
    onError: (err: any) => {
      toast({ title: "Could not update request", description: err.message, variant: "destructive" });
    },
  });

  const sorted = [...(requests ?? [])].sort((a, b) => {
    // `received` (ruled) and legacy `pending` are the SAME actionable stage today — neither the
    // researching nor the ready_to_buy transition is built yet — so both rank first through the
    // ONE reader rather than a second literal (§18 rule 1).
    const rank = (r: AffiliateBookingRequest) => (readBookingAgentStatus(r).stage === "received" ? 0 : 1);
    return rank(a) - rank(b);
  });

  return (
    <section data-testid="section-inbox-agent-bookings">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Agent-booking requests {sorted.length > 0 && `(${sorted.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : sorted.length === 0 ? (
        <EmptyState icon={ExternalLink} title="No booking requests" body="Off-site bookings travelers ask you to facilitate will appear here." testId="empty-inbox-agent-bookings" />
      ) : (
        <div className="space-y-2">
          {sorted.map((r) => {
            // §13: ONE reading of "is this claimed, and may the viewer be told it is theirs"
            // (`client/src/lib/booking-agent-claim.ts`). An unclaimed row is never rendered as
            // someone's, and a row whose holder is unknown to this reader is "Claimed", never
            // "Claimed by you".
            const claim = readBookingRequestClaim(r, user?.id);
            return (
              <Card key={r.id} className="border border-console-light" data-testid={`inbox-agent-booking-${r.id}`}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-medium text-console-darkest truncate">{r.itemName}</p>
                      <p className="text-xs text-console-mid">
                        {r.partnerName}
                        {r.travelDate ? ` · ${r.travelDate}` : ""}
                        {r.travelers ? ` · ${r.travelers} traveler${r.travelers > 1 ? "s" : ""}` : ""}
                      </p>
                      {/* Ledger `2026-09-18-concierge-handoff`: only present when the server
                          actually links this request to a trip — never guessed or restated. */}
                      {r.tripId && (
                        <Link
                          href={`/plans/${r.tripId}`}
                          className="text-xs text-console-mid underline underline-offset-2"
                          data-testid={`link-inbox-agent-booking-plan-${r.id}`}
                        >
                          from plan
                        </Link>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <StatusBadge status={r.status} />
                      <Badge variant="outline" className="text-[10px]" data-testid={`badge-claim-${r.id}`}>
                        {claim.label}
                      </Badge>
                    </div>
                  </div>
                  {claim.canClaim ? (
                    <Button
                      size="sm"
                      onClick={() => claimMutation.mutate(r.id)}
                      disabled={claimMutation.isPending}
                      data-testid={`button-claim-${r.id}`}
                    >
                      Claim
                    </Button>
                  ) : readBookingAgentStatus(r).stage === "received" ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* AI booking-copilot verification leg — mounted only on requests the
                          viewer has CLAIMED (ledger `2026-09-20-concierge-plan-read`; the route's
                          own authorization is unchanged — expert/admin, no per-row ownership
                          check — this is a render choice, not a widened grant). ONE
                          implementation shared with the Workstation (§18 rule 1). */}
                      {claim.state === "claimed_by_you" && (
                        <VerifyRequestButton
                          requestId={r.id}
                          hasVerification={!!r.verification}
                          invalidateQueryKeys={[["/api/affiliate-booking-requests/expert"]]}
                        />
                      )}
                      <Input
                        placeholder="Partner reference (optional)"
                        className="h-8 text-sm max-w-xs"
                        value={confirmRefById[r.id] ?? ""}
                        onChange={(e) => setConfirmRefById((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        data-testid={`input-confirmation-ref-${r.id}`}
                      />
                      {/* D-10 (ledger `2026-09-15-d10-confirmed-needs-partner-evidence`): the
                          agent records a PURCHASE, never a confirmation. `confirmed` left the
                          human-settable allowlist — only the partner's own reported conversion
                          writes it — so this press sends `purchased_by_human` and carries the
                          reference the agent holds. The traveler then reads "awaiting the
                          partner's confirmation". */}
                      <Button
                        size="sm"
                        className="bg-green-600 hover:bg-green-700 text-white"
                        onClick={() =>
                          updateMutation.mutate({
                            id: r.id,
                            data: {
                              status: "purchased_by_human",
                              ...(confirmRefById[r.id]?.trim() ? { confirmationRef: confirmRefById[r.id].trim() } : {}),
                            },
                          })
                        }
                        disabled={updateMutation.isPending}
                        data-testid={`button-confirm-agent-booking-${r.id}`}
                      >
                        Record purchase
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600 border-red-300 hover:bg-red-50"
                        onClick={() => updateMutation.mutate({ id: r.id, data: { status: "failed" } })}
                        disabled={updateMutation.isPending}
                        data-testid={`button-fail-agent-booking-${r.id}`}
                      >
                        Mark failed
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ─── Queue · Section 5: Reviews awaiting a reply ────────────────────────────

interface PostingOpportunity {
  kind: "new_review" | "open_slots";
  reviewId?: string;
  rating?: number;
  text?: string;
  serviceId?: string;
  serviceName?: string;
  createdAt?: string;
}

function ReviewReplyRow({ item }: { item: PostingOpportunity }) {
  const { toast } = useToast();
  const [responseText, setResponseText] = useState("");

  const replyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/expert/reviews/${item.reviewId}/respond`, { responseText });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/posting-opportunities"] });
      toast({ title: "Reply sent" });
      setResponseText("");
    },
    onError: (err: any) => {
      toast({ title: "Could not send reply", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card className="border border-console-light" data-testid={`inbox-review-${item.reviewId}`}>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="font-medium text-console-darkest truncate">{item.serviceName}</p>
            {item.rating != null && (
              <p className="text-xs text-console-mid flex items-center gap-1">
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {item.rating} / 5
              </p>
            )}
          </div>
        </div>
        {item.text && <p className="text-sm text-console-mid italic">"{item.text}"</p>}
        <div className="flex items-center gap-2">
          <Textarea
            placeholder="Write a reply…"
            className="text-sm min-h-[36px]"
            rows={1}
            value={responseText}
            onChange={(e) => setResponseText(e.target.value)}
            data-testid={`input-review-reply-${item.reviewId}`}
          />
          <Button
            size="sm"
            className="flex-shrink-0 gap-1.5"
            onClick={() => replyMutation.mutate()}
            disabled={replyMutation.isPending || !responseText.trim()}
            data-testid={`button-reply-review-${item.reviewId}`}
          >
            {replyMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Reply
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ReviewRepliesSection() {
  const { data, isLoading } = useQuery<{ opportunities: PostingOpportunity[] }>({
    queryKey: ["/api/me/posting-opportunities"],
  });
  // Audit B-3: filter to reviews WITHOUT a reply — the endpoint now emits `responded`,
  // so a replied review clears from this queue on refetch instead of reappearing forever.
  const reviews = (data?.opportunities ?? []).filter(
    (o) => o.kind === "new_review" && !(o as any).responded,
  );

  return (
    <section data-testid="section-inbox-reviews">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Reviews awaiting a reply {reviews.length > 0 && `(${reviews.length})`}
      </h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : reviews.length === 0 ? (
        <EmptyState icon={Star} title="No new reviews" body="Recent reviews on your approved, active offerings will appear here." testId="empty-inbox-reviews" />
      ) : (
        <div className="space-y-2">
          {reviews.map((item) => (
            <ReviewReplyRow key={item.reviewId} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}

// ─── History tab: booking record + visa management + trip-plan snapshot ─────
// Lifted from the retired /expert/bookings page (Console IA C5). Endpoints unchanged:
// GET /api/expert/bookings, PATCH /api/service-bookings/:id/visa-status,
// GET /api/expert/bookings/:id/plan-snapshot.

interface PlanSnapshot {
  trip: {
    id: string;
    title?: string | null;
    destination?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    numberOfTravelers?: number | null;
    eventType?: string | null;
  };
  itineraryItems: Array<{
    title?: string | null;
    description?: string | null;
    dayNumber?: number | null;
    itemType?: string | null;
    scheduledDate?: string | null;
  }>;
  // Lane 1 W6: the server no longer reads the traveler's CART here — it returns THIS trip's own
  // plan items in `in_planning`/`with_expert` (ROUTING_STATE_CONTRACT §2: the expert workspace is
  // NEVER shown purchase intent, and never the traveler's other trips). Same field shape, honest
  // name, plus the routing state.
  planItems: Array<{
    name: string;
    type: string;
    price?: string | number | null;
    quantity: number;
    city?: string | null;
    scheduledDate?: string | null;
    routingStatus?: string;
  }>;
}

/** Sprint 2.1 expert plan handoff: the traveler's trip + cart snapshot for a
 *  booking that carries a tripId. Server-gated to the booking's own expert. */
function TripPlanDialog({
  bookingId,
  travelerName,
  onOpenChange,
}: {
  bookingId: string | null;
  travelerName?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: snapshot, isLoading, isError } = useQuery<PlanSnapshot>({
    queryKey: ["/api/expert/bookings", bookingId, "plan-snapshot"],
    queryFn: async () => {
      const res = await fetch(`/api/expert/bookings/${bookingId}/plan-snapshot`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load plan");
      return res.json();
    },
    enabled: !!bookingId,
  });

  return (
    <Dialog open={!!bookingId} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" data-testid="dialog-trip-plan">
        <DialogHeader>
          <DialogTitle>{travelerName ? `${travelerName}'s trip plan` : "Traveler's trip plan"}</DialogTitle>
          <DialogDescription>
            The plan this traveler shared when requesting your help.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : isError || !snapshot ? (
          <p className="text-sm text-console-mid py-4">Could not load the trip plan.</p>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-console-light p-3">
              <p className="font-semibold text-console-darkest" data-testid="text-plan-trip-title">
                {snapshot.trip.title || "Untitled trip"}
              </p>
              <p className="text-sm text-console-mid mt-0.5">
                {[
                  snapshot.trip.destination,
                  snapshot.trip.startDate && snapshot.trip.endDate
                    ? `${snapshot.trip.startDate} → ${snapshot.trip.endDate}`
                    : snapshot.trip.startDate,
                  snapshot.trip.numberOfTravelers ? `${snapshot.trip.numberOfTravelers} travelers` : null,
                  snapshot.trip.eventType && snapshot.trip.eventType !== "trip" ? snapshot.trip.eventType : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>

            {snapshot.planItems.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-console-mid mb-2">
                  Their plan ({snapshot.planItems.length})
                </p>
                <div className="space-y-1.5">
                  {snapshot.planItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-md border border-console-light px-3 py-2 text-sm"
                      data-testid={`plan-plan-item-${idx}`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-console-darkest truncate">{item.name}</p>
                        <p className="text-xs text-console-mid">
                          {[item.type !== "service" ? item.type : null, item.city].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {item.price != null && (
                        <span className="text-sm font-semibold text-console-darkest shrink-0">
                          ${Number(item.price).toFixed(0)}
                          {item.quantity > 1 ? ` ×${item.quantity}` : ""}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {snapshot.itineraryItems.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-console-mid mb-2">
                  Itinerary so far ({snapshot.itineraryItems.length})
                </p>
                <div className="space-y-1.5">
                  {snapshot.itineraryItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-console-light px-3 py-2 text-sm"
                      data-testid={`plan-itinerary-item-${idx}`}
                    >
                      <p className="font-medium text-console-darkest">
                        {item.dayNumber ? `Day ${item.dayNumber} — ` : ""}
                        {item.title || "Item"}
                      </p>
                      {item.description && (
                        <p className="text-xs text-console-mid line-clamp-2">{item.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {snapshot.planItems.length === 0 && snapshot.itineraryItems.length === 0 && (
              <p className="text-sm text-console-mid py-2">
                The trip has no items yet — the traveler is starting from scratch.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const VISA_STATUS_OPTIONS: Array<{ value: VisaBookingMetadata["visaApplicationStatus"]; label: string; icon: any; color: string }> = [
  { value: "pending", label: "Pending", icon: Clock, color: "text-yellow-600" },
  { value: "submitted", label: "Submitted to Embassy", icon: FileCheck, color: "text-blue-600" },
  { value: "in_review", label: "Under Embassy Review", icon: Search, color: "text-purple-600" },
  { value: "approved", label: "Approved", icon: ThumbsUp, color: "text-green-600" },
  { value: "rejected", label: "Rejected", icon: ThumbsDown, color: "text-red-600" },
];

function isVisaBooking(booking: InboxBooking): boolean {
  const meta = booking.bookingMetadata;
  return !!(meta && (meta.passportNationality || meta.destinationCountry || meta.visaType || meta.visaApplicationStatus));
}

function VisaStatusBadge({ status }: { status: VisaBookingMetadata["visaApplicationStatus"] }) {
  const option = VISA_STATUS_OPTIONS.find(o => o.value === status);
  if (!option) return null;
  const Icon = option.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${option.color}`}>
      <Icon className="w-3 h-3" />
      {option.label}
    </span>
  );
}

function VisaStatusDialog({
  open,
  onOpenChange,
  booking,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: InboxBooking | null;
}) {
  const { toast } = useToast();
  const [selectedStatus, setSelectedStatus] = useState<string>("pending");
  const [notes, setNotes] = useState("");
  const [documentItems, setDocumentItems] = useState<string[]>([]);
  const [newDocItem, setNewDocItem] = useState("");

  useEffect(() => {
    if (open && booking) {
      setSelectedStatus(booking.bookingMetadata?.visaApplicationStatus || "pending");
      setNotes(booking.bookingMetadata?.visaStatusNotes || "");
      setDocumentItems(
        (booking.bookingMetadata?.documentChecklist || []).map((d) => d.label)
      );
      setNewDocItem("");
    }
  }, [open, booking]);

  const mutation = useMutation({
    mutationFn: ({
      id,
      visaApplicationStatus,
      notes,
      documentChecklist,
    }: {
      id: string;
      visaApplicationStatus: string;
      notes: string;
      documentChecklist: Array<{ label: string; checked: boolean }>;
    }) =>
      apiRequest("PATCH", `/api/service-bookings/${id}/visa-status`, {
        visaApplicationStatus,
        notes,
        documentChecklist,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/expert/bookings"] });
      toast({ title: "Visa status updated", description: "The traveler will see the updated status." });
      onOpenChange(false);
    },
    onError: () => {
      toast({ title: "Update failed", description: "Could not update visa status. Please try again.", variant: "destructive" });
    },
  });

  const handleAddDocItem = () => {
    const trimmed = newDocItem.trim();
    if (!trimmed) return;
    setDocumentItems((prev) => [...prev, trimmed]);
    setNewDocItem("");
  };

  const handleRemoveDocItem = (idx: number) => {
    setDocumentItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = () => {
    if (!booking) return;
    const existingChecklist = booking.bookingMetadata?.documentChecklist || [];
    const documentChecklist = documentItems.map((label) => {
      const existing = existingChecklist.find((d) => d.label === label);
      return { label, checked: existing?.checked ?? false };
    });
    mutation.mutate({ id: booking.id, visaApplicationStatus: selectedStatus, notes, documentChecklist });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle data-testid="text-visa-dialog-title">Update Visa Application Status</DialogTitle>
          <DialogDescription>
            {booking?.bookingMetadata?.passportNationality && booking?.bookingMetadata?.destinationCountry
              ? `${booking.bookingMetadata.passportNationality} → ${booking.bookingMetadata.destinationCountry} (${booking.bookingMetadata.visaType || "visa"})`
              : "Update the applicant's visa progress"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label className="mb-2 block">Application Status</Label>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger data-testid="select-visa-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VISA_STATUS_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <SelectItem key={opt.value} value={opt.value!} data-testid={`option-visa-status-${opt.value}`}>
                      <span className={`flex items-center gap-2 ${opt.color}`}>
                        <Icon className="w-4 h-4" />
                        {opt.label}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="visa-notes" className="mb-2 block">Notes for traveler (optional)</Label>
            <Textarea
              id="visa-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Your appointment is on June 15th at 9am. Please bring all original documents."
              rows={3}
              data-testid="input-visa-notes"
            />
          </div>

          <div>
            <Label className="mb-2 flex items-center gap-1.5 block">
              <ListChecks className="w-4 h-4" />
              Required Documents Checklist
            </Label>
            <p className="text-xs text-muted-foreground mb-2">
              Add documents the traveler must gather. They can check them off as they prepare.
            </p>
            {documentItems.length > 0 && (
              <ul className="mb-2 space-y-1" data-testid="document-checklist-items">
                {documentItems.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-center gap-2 text-sm bg-muted/40 rounded px-2 py-1"
                    data-testid={`checklist-item-${idx}`}
                  >
                    <span className="flex-1">{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDocItem(idx)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      data-testid={`button-remove-doc-item-${idx}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Input
                value={newDocItem}
                onChange={(e) => setNewDocItem(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddDocItem(); } }}
                placeholder="e.g. 2 passport-size photos"
                className="text-sm"
                data-testid="input-new-doc-item"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddDocItem}
                disabled={!newDocItem.trim()}
                data-testid="button-add-doc-item"
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-visa-update">
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={mutation.isPending} data-testid="button-save-visa-status">
            {mutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              "Save Status"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistorySection() {
  const { user } = useAuth();
  const [visaDialogOpen, setVisaDialogOpen] = useState(false);
  const [selectedVisaBooking, setSelectedVisaBooking] = useState<InboxBooking | null>(null);
  const [planBooking, setPlanBooking] = useState<InboxBooking | null>(null);

  const { data: bookings, isLoading } = useQuery<InboxBooking[]>({
    queryKey: ["/api/expert/bookings"],
  });

  const all = bookings ?? [];
  // The Queue tab owns pending (actionable) bookings; History is the record — the shared
  // HISTORY predicate (RECORD ∪ CLOSED): confirmed/deposit_paid/in_progress/completed PLUS
  // declined/cancelled/refunded outcomes, so a decline leaves a visible trace here too
  // (QA-1 — the provider Inbox had the identical gap, closed the same way).
  const history = all.filter((b) => isHistoryBooking(b.status));
  const visaCases = all.filter(isVisaBooking).length;

  const openVisaDialog = (booking: InboxBooking) => {
    setSelectedVisaBooking(booking);
    setVisaDialogOpen(true);
  };

  return (
    <div className="space-y-6" data-testid="section-inbox-history">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-3 bg-console-hover rounded-lg text-center" data-testid="stat-total">
          <p className="text-2xl font-bold text-console-darkest">{all.length}</p>
          <p className="text-sm text-console-mid">Total</p>
        </div>
        <div className="p-3 bg-console-hover rounded-lg text-center" data-testid="stat-pending">
          <p className="text-2xl font-bold text-amber-600">
            {all.filter((b) => b.status === "pending").length}
          </p>
          <p className="text-sm text-console-mid">Pending</p>
        </div>
        <div className="p-3 bg-console-hover rounded-lg text-center" data-testid="stat-confirmed">
          <p className="text-2xl font-bold text-green-600">
            {all.filter((b) => b.status === "confirmed").length}
          </p>
          <p className="text-sm text-console-mid">Confirmed</p>
        </div>
        <div className="p-3 bg-console-hover rounded-lg text-center" data-testid="stat-completed">
          <p className="text-2xl font-bold text-blue-600">
            {all.filter((b) => b.status === "completed").length}
          </p>
          <p className="text-sm text-console-mid">Completed</p>
        </div>
      </div>
      {visaCases > 0 && (
        <div className="p-3 bg-console-hover rounded-lg text-center border border-console-light" data-testid="stat-visa-cases">
          <p className="text-2xl font-bold text-console-darkest">{visaCases}</p>
          <p className="text-sm text-console-mid flex items-center justify-center gap-1">
            <Plane className="w-3 h-3" /> Visa Cases
          </p>
        </div>
      )}

      <section>
        <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
          Booking record {history.length > 0 && `(${history.length})`}
        </h2>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No booking history yet"
            body="Bookings you accept, decline or complete show up here."
            testId="empty-inbox-history"
          />
        ) : (
          <div className="space-y-2">
            {history.map((booking) => {
              const isVisa = isVisaBooking(booking);
              return (
                <Card key={booking.id} className="border border-console-light" data-testid={`inbox-history-${booking.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="font-medium text-console-darkest flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-console-mid" />
                            {booking.traveler?.displayName || "Traveler"}
                          </span>
                          <StatusBadge status={booking.status} />
                          {isVisa && (
                            <Badge variant="outline" className="text-xs">
                              <Plane className="w-3 h-3 mr-1" /> Visa Application
                            </Badge>
                          )}
                        </div>
                        {booking.createdAt && (
                          <p className="text-xs text-console-mid">
                            Requested {new Date(booking.createdAt).toLocaleDateString()}
                          </p>
                        )}
                        {isVisa && booking.bookingMetadata && (
                          <div className="mt-2 text-xs text-console-mid space-y-0.5">
                            {booking.bookingMetadata.passportNationality && (
                              <span className="mr-3">Passport: <strong>{booking.bookingMetadata.passportNationality}</strong></span>
                            )}
                            {booking.bookingMetadata.destinationCountry && (
                              <span className="mr-3">Destination: <strong>{booking.bookingMetadata.destinationCountry}</strong></span>
                            )}
                            {booking.bookingMetadata.visaApplicationStatus && (
                              <span className="block mt-1">
                                Visa status: <VisaStatusBadge status={booking.bookingMetadata.visaApplicationStatus} />
                              </span>
                            )}
                          </div>
                        )}
                        {/* FU-R167-1: the traveler's note lives in `bookingDetails.notes` (there is no `notes`
                            column), so the old top-level read never drew anything. */}
                        {booking.bookingDetails?.notes && (
                          <p className="text-sm text-console-mid mt-2 italic">Note: {String(booking.bookingDetails.notes)}</p>
                        )}
                        {/* LD 47: declare complete where the from-state allows, then the window's
                            own read-out. §13 — draws NOTHING in any other state, never "not
                            declared", and never the word "completed" before the window closes. */}
                        <div className="mt-2">
                          <SellerCompletionPanel
                            booking={booking as any}
                            audience="seller"
                            role="expert"
                            invalidateKeys={[["/api/expert/bookings"]]}
                          />
                        </div>
                        {/* LD 48/50 (ledger `2026-09-17-surfaces-quotes-settlement`): a purchased
                            BUNDLE's parts, with the seller's "will not be delivered" calling the
                            EXISTING `/api/expert/bookings/:id/component-failed` rail. The panel
                            draws nothing for a booking with no component rows, so no client-side
                            "is this a bundle?" guess is made here. It lived only on the retired
                            /expert/bookings page, whose route had long since redirected here, so
                            no expert could reach it (the provider Inbox has always mounted it). */}
                        <BundleComponentsPanel bookingId={booking.id} audience="seller" sellerRail="expert" />
                        {/* LD 54: a Q&A Session's Start / countdown / chat. Draws nothing unless the
                            server says this booking is one. */}
                        <QaSessionPanel bookingId={booking.id} />
                        {(() => {
                          // Two-sided fee disclosure (fields ride the booking payload —
                          // sanitizeBookingForExpert keeps totalAmount/platformFee/providerEarnings).
                          const total = booking.totalAmount != null ? Number(booking.totalAmount) : null;
                          const fee = booking.platformFee != null ? Number(booking.platformFee) : null;
                          const payout = booking.providerEarnings != null
                            ? Number(booking.providerEarnings)
                            : (total != null ? total - (fee ?? 0) : null);
                          if (payout == null && total == null) return null;
                          // QA-1: History now includes declined/cancelled/refunded rows, which
                          // still carry their originally-quoted totalAmount/providerEarnings —
                          // gate on isEarningBookingRow so a closed row — or one with no payment on
                          // record (ledger `2026-09-28-no-payment-no-earnings`) — never reads as payable
                          // (the FP-5 idiom: disclosed via the status badge, never banked).
                          if (!isEarningBookingRow(booking)) {
                            return (
                              <div
                                className="mt-3 rounded-md bg-console-hover border border-console-light px-3 py-2 text-xs text-console-mid"
                                data-testid={`booking-no-payout-${booking.id}`}
                              >
                                {isEarningBooking(booking.status)
                                  ? "No payout — this booking has no payment on record."
                                  : `No payout — this booking was ${booking.status === "refunded" ? "refunded" : "cancelled"}.`}
                              </div>
                            );
                          }
                          return (
                            <div
                              className="mt-3 rounded-md bg-green-50 border border-green-200 px-3 py-2"
                              data-testid={`booking-payout-${booking.id}`}
                            >
                              {payout != null && (
                                <div className="flex items-center gap-1.5 text-sm font-semibold text-green-800">
                                  <DollarSign className="w-4 h-4" />
                                  You earn ${payout.toFixed(2)}
                                </div>
                              )}
                              {total != null && (
                                <p className="text-xs text-green-700 mt-0.5">
                                  Booking total ${total.toFixed(2)}
                                  {fee != null && <> · platform fee ${fee.toFixed(2)}</>}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex flex-col gap-2 flex-shrink-0">
                        {isVisa && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openVisaDialog(booking)}
                            data-testid={`button-update-visa-status-${booking.id}`}
                          >
                            <Plane className="w-3 h-3 mr-1" />
                            Visa Status
                          </Button>
                        )}
                        {booking.tripId && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPlanBooking(booking)}
                            data-testid={`button-view-trip-plan-${booking.id}`}
                          >
                            <ListChecks className="w-3 h-3 mr-1" />
                            Trip Plan
                          </Button>
                        )}
                        {/* CN-1e-UI: the task log for a confirmed concierge hire (GET /api/expert/bookings carries service). */}
                        {isConfirmedConciergeBooking(booking) && (
                          <ConciergeTaskLogButton
                            bookingId={booking.id}
                            tripId={booking.tripId ?? null}
                            viewer="expert"
                            expertFirstName={firstNameOf(user?.firstName ?? null) ?? ""}
                            listingServiceId={booking.service?.id ?? booking.serviceId ?? null}
                          />
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <VisaStatusDialog
        open={visaDialogOpen}
        onOpenChange={setVisaDialogOpen}
        booking={selectedVisaBooking}
      />
      <TripPlanDialog
        bookingId={planBooking?.id ?? null}
        travelerName={planBooking?.traveler?.displayName ?? undefined}
        onOpenChange={(open) => { if (!open) setPlanBooking(null); }}
      />
    </div>
  );
}

// ─── Assignments tab: the assigned-trips list ───────────────────────────────
// Lifted from the retired /expert/assigned-trips page (Console IA C5), minus the Suggest
// flow (now on the Workstation Distribute→Client card) and the by-client grouping
// (lives on /expert/customers).

function AssignmentsSection() {
  const { toast } = useToast();
  const { data: assignedTrips, isLoading } = useQuery<AssignedTrip[]>({
    queryKey: ["/api/expert/assigned-trips"],
    staleTime: 30000,
  });

  const acceptMutation = useMutation({
    mutationFn: async (assignmentId: string) => {
      const res = await apiRequest("POST", `/api/expert/assignments/${assignmentId}/accept`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/expert/assigned-trips"] });
      toast({ title: "Trip accepted", description: "You can now open it in the workspace." });
    },
    onError: (err: any) => {
      toast({ title: "Could not accept trip", description: err.message, variant: "destructive" });
    },
  });

  return (
    <section data-testid="section-inbox-assigned-trips">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">
        Assigned trips {(assignedTrips?.length ?? 0) > 0 && `(${assignedTrips!.length})`}
      </h2>
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
        </div>
      ) : !assignedTrips || assignedTrips.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="No assigned trips"
          body="When travelers assign you to their trip, they'll appear here."
          testId="empty-inbox-assigned-trips"
        />
      ) : (
        <div className="space-y-2" data-testid="assigned-trips-list">
          {assignedTrips.map((trip) => (
            <Card key={trip.trip_id} className="border border-console-light" data-testid={`assigned-trip-card-${trip.trip_id}`}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <h3 className="font-semibold text-console-darkest truncate">
                        {trip.trip_title || trip.destination}
                      </h3>
                      <Badge
                        variant={trip.status === "accepted" ? "default" : "secondary"}
                        className="text-[10px]"
                      >
                        {trip.status === "accepted" ? "Active" : "Pending"}
                      </Badge>
                      {(trip.suggestion_count ?? 0) > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 flex items-center gap-1">
                          <Lightbulb className="w-2.5 h-2.5" />
                          {trip.suggestion_count} sent
                        </span>
                      )}
                      {/* Concierge revision flag (ledger 2026-08-22-concierge-revision-p2): this
                          assignment is a paid ready-made revision — the buyer's note shows below. */}
                      {trip.revision_status && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary flex items-center gap-1"
                          data-testid={`badge-revision-request-${trip.trip_id}`}
                        >
                          <ConciergeBell className="w-2.5 h-2.5" />
                          Revision requested
                        </span>
                      )}
                    </div>
                    {trip.revision_status && trip.revision_request_note && (
                      <div
                        className="mt-2 mb-1 rounded-md border-l-2 border-primary/50 bg-primary/5 px-3 py-2 text-sm text-console-darkest"
                        data-testid={`text-revision-note-${trip.trip_id}`}
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">What they asked for</span>
                        <p className="mt-0.5 whitespace-pre-wrap">{trip.revision_request_note}</p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3 text-sm text-console-mid">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {trip.destination}
                      </span>
                      <span className="flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5" />
                        {formatDate(trip.start_date)} – {formatDate(trip.end_date)}
                      </span>
                      {trip.traveler_name && (
                        <span className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5" />
                          {trip.traveler_name}
                        </span>
                      )}
                      {trip.assigned_at && (
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          Assigned {formatDate(trip.assigned_at)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {trip.status === "pending" && (
                      <Button
                        size="sm"
                        className="gap-1.5"
                        onClick={() => acceptMutation.mutate(trip.assignment_id)}
                        disabled={acceptMutation.isPending}
                        data-testid={`button-accept-${trip.trip_id}`}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Accept
                      </Button>
                    )}
                    {trip.status === "accepted" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        asChild
                        data-testid={`button-open-workspace-${trip.trip_id}`}
                      >
                        <Link href={`/expert/workspace/${trip.trip_id}`}>
                          <ExternalLink className="w-3.5 h-3.5" />
                          Workspace
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Messages tab: recent-threads queue (C5 — /chat stays the thread home) ──

// The thread list is the shared `useConversationThreads` (the `/api/chats` rows grouped once,
// joined with each thread's opaque id from `/api/messages`); this queue never writes.

function MessageThreadsSection() {
  // The SHARED thread list (ledger `2026-09-25-ld40-lane2-inboxes`) — the same grouping the
  // traveler inbox and /chat read, carrying each thread's opaque conversation id. This inbox used
  // to group `/api/chats` itself, which is why its links could only name a user id.
  const { threads: allThreads, isLoading } = useConversationThreads();
  const threads = useMemo(() => allThreads.slice(0, 8), [allThreads]);
  // Same client-side join chat.tsx uses: assigned trips carry traveler_user_id +
  // traveler_name, which is the only name source available for a chat counterpart.
  const { data: assignedTrips } = useQuery<AssignedTrip[]>({
    queryKey: ["/api/expert/assigned-trips"],
  });

  const nameFor = (counterpartId: string) =>
    (assignedTrips ?? []).find((t) => t.traveler_user_id === counterpartId)?.traveler_name || null;

  return (
    <section data-testid="section-inbox-messages">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide">
          Recent conversations {threads.length > 0 && `(${threads.length})`}
        </h2>
        <Button size="sm" variant="ghost" className="gap-1.5" asChild data-testid="button-open-messages">
          <Link href="/chat">
            <MessageSquare className="w-3.5 h-3.5" /> Open Messages
          </Link>
        </Button>
      </div>
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
        </div>
      ) : threads.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No conversations yet"
          body="Messages travelers send you land in Messages."
          cta={
            <Button size="sm" variant="outline" asChild data-testid="button-empty-open-messages">
              <Link href="/chat">Open Messages</Link>
            </Button>
          }
          testId="empty-inbox-messages"
        />
      ) : (
        <div className="space-y-2">
          {threads.map((thread) => {
            const name = nameFor(thread.counterpartId) || thread.displayName;
            return (
              <Link key={thread.counterpartId} href={threadChatPath(thread, "clientId")}>
                <Card
                  className="border border-console-light hover-elevate cursor-pointer"
                  data-testid={`inbox-thread-${thread.counterpartId}`}
                >
                  <CardContent className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-console-darkest truncate flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-console-mid flex-shrink-0" />
                        {name || "Traveler"}
                      </p>
                      {thread.lastMessage && (
                        <p className="text-xs text-console-mid truncate mt-0.5">{thread.lastMessage}</p>
                      )}
                    </div>
                    <span className="text-xs text-console-mid flex-shrink-0">
                      {thread.lastMessageAt ? new Date(thread.lastMessageAt).toLocaleDateString() : ""}
                    </span>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ─── Questions tab: Ask-a-local questions (L2-9, R-bj, spec v1.3.5 §1) ─────
// GET /api/expert/inbox/questions (R309) decides which questions this expert may see; the answer
// lands on the traveler's own thread for that stop. No traveler identity is shown — none is sent.

const INBOX_QUESTIONS_KEY = ["/api/expert/inbox/questions"];

function QuestionRow({ q }: { q: InboxQuestion }) {
  const { toast } = useToast();
  const [answer, setAnswer] = useState("");
  const asked = questionText(q);

  const answerMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/inbox/questions/${encodeURIComponent(q.id)}/answer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ answer }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new Error(answerRefusal(res.status, body)), { status: res.status });
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: INBOX_QUESTIONS_KEY });
      toast({ title: "Answer sent", description: "The traveler sees it on that stop in their plan." });
      setAnswer("");
    },
    onError: (err: Error & { status?: number }) => {
      // Answered elsewhere or no longer open: the row is stale, so refresh the list either way.
      if (err.status === 409 || err.status === 404) queryClient.invalidateQueries({ queryKey: INBOX_QUESTIONS_KEY });
      toast({ title: "Answer not sent", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card className="border border-console-light" data-testid={`inbox-question-${q.id}`}>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-console-mid" data-testid={`text-question-context-${q.id}`}>{questionContext(q)}</p>
          <div className="flex items-center gap-2">
            {q.fromYourReadyMadeTrip && (
              <Badge variant="outline" className="text-[10px]" data-testid={`badge-question-ready-made-${q.id}`}>From your Ready Made Trip</Badge>
            )}
            <span className="text-[11px] text-console-mid">{new Date(q.askedAt).toLocaleDateString()}</span>
          </div>
        </div>
        <p
          className={asked.written ? "text-sm text-console-darkest" : "text-sm text-console-mid italic"}
          data-testid={`text-question-${q.id}`}
        >
          {asked.written ? `"${asked.text}"` : asked.text}
        </p>
        <div className="flex items-start gap-2">
          <Textarea
            placeholder="Write your answer…"
            className="text-sm min-h-[36px]"
            rows={2}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            data-testid={`input-question-answer-${q.id}`}
          />
          <Button
            size="sm"
            className="flex-shrink-0 gap-1.5"
            onClick={() => answerMutation.mutate()}
            disabled={answerMutation.isPending || !answer.trim()}
            data-testid={`button-answer-question-${q.id}`}
          >
            {answerMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Answer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function QuestionsSection() {
  const { data, isLoading, isError } = useQuery<{ questions: InboxQuestion[] }>({ queryKey: INBOX_QUESTIONS_KEY });
  const questions = data?.questions ?? [];
  return (
    <section data-testid="section-inbox-questions">
      <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide mb-2">Questions from travelers</h2>
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : isError ? (
        <p className="text-sm text-console-mid" data-testid="text-inbox-questions-error">Couldn't load questions. Try again in a moment.</p>
      ) : questions.length === 0 ? (
        <EmptyState
          icon={HelpCircle}
          title="No questions yet."
          body="When a traveler asks a local about a stop in your market — or on a copy of your Ready Made Trip — it appears here."
          testId="empty-inbox-questions"
        />
      ) : (
        <div className="space-y-2">
          {questions.map((q) => <QuestionRow key={q.id} q={q} />)}
        </div>
      )}
    </section>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────

const INBOX_TABS = ["queue", "assignments", "history", "messages", "questions"];

export default function ExpertInbox() {
  // ?tab= deep-link (the console convention — analytics.tsx pattern). The retired
  // /expert/bookings and /expert/assigned-trips redirects land on history/assignments.
  const search = useSearch();
  const tabParam = new URLSearchParams(search).get("tab") ?? "queue";
  const initialTab = INBOX_TABS.includes(tabParam) ? tabParam : "queue";
  // L2-9: the same query the Questions tab reads, so its label can carry a count (never "(0)").
  const { data: questionData } = useQuery<{ questions: InboxQuestion[] }>({ queryKey: INBOX_QUESTIONS_KEY });
  const questionCount = questionData?.questions.length;

  return (
    <ExpertLayout title="Inbox">
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <PageHeader
          title="Inbox"
          subtitle="Everything that needs your response"
          icon={InboxIcon}
          testId="text-inbox-title"
        />

        <Tabs defaultValue={initialTab} className="space-y-6">
          <TabsList>
            <TabsTrigger value="queue" data-testid="tab-inbox-queue">Queue</TabsTrigger>
            <TabsTrigger value="assignments" data-testid="tab-inbox-assigned-trips">Assigned Trips</TabsTrigger>
            <TabsTrigger value="history" data-testid="tab-inbox-history">History</TabsTrigger>
            <TabsTrigger value="messages" data-testid="tab-inbox-messages">Messages</TabsTrigger>
            <TabsTrigger value="questions" data-testid="tab-inbox-questions">{questionsTabLabel(questionCount)}</TabsTrigger>
          </TabsList>

          <TabsContent value="queue" className="space-y-8">
            <section className="space-y-3" data-testid="section-inbox-quotes">
              <h2 className="text-sm font-semibold text-console-mid uppercase tracking-wide">Quote requests</h2>
              <SellerQuotesPanel />
            </section>
            <BookingsSection />
            <HandoffsSection />
            <AssignmentInvitesSection />
            <CoordinationEngagementsSection />
            <AgentBookingRequestsSection />
            <ReviewRepliesSection />
            <DisputedBookingsSection />
          </TabsContent>

          <TabsContent value="assignments">
            <AssignmentsSection />
          </TabsContent>

          <TabsContent value="history">
            <HistorySection />
          </TabsContent>

          <TabsContent value="messages">
            <MessageThreadsSection />
          </TabsContent>

          <TabsContent value="questions">
            <QuestionsSection />
          </TabsContent>
        </Tabs>
      </div>
    </ExpertLayout>
  );
}
