/**
 * FinalizeBookingModal — "You're set — how do you want to book it?"
 *
 * Ratified mock: "Adopt the Optimization" → the Finalize modal
 * (artifact b39eedaa, thread c26f29e3). Opens AFTER a traveler adopts/finalizes their
 * optimized plan (SlipView `SlipActions`, on finalize success). It is a CHOOSER that hands
 * the finalized plan to one of three rails that already exist — no new backend:
 *
 *   • I book them myself → bulk-route un-booked in_planning PLATFORM items to checkout, land on /cart (PS-5).
 *   • Booking agent    → POST /api/affiliate-booking-requests per partner-bookable stop, by
 *                        opaque bookingToken only (§16 — the affiliate URL never leaves the
 *                        server). Available only when the plan has partner-bookable stops.
 *   • Travel expert    → the ONE handoff chooser (R323, step 7b) with the unbooked stops ticked; the
 *                        request, its fee and its hold are the chooser's, never this modal's.
 *
 * Guarantees drawn in the mock and enforced here: choosing a person gives them ACCESS to the
 * finalized plan (R-C / the stationary-slip erratum — the slip never moves and nothing is copied;
 * the expert lane's request → assignment pipeline IS the advisor-access grant,
 * `confirmLeadAssignmentTx` → `trip_expert_advisors`), NOTHING is charged until a booking is
 * confirmed, and NO price is ever sent from the client (§14 — every amount is server-derived).
 * No figure is invented (§13): counts shown come from the plan's own items. The former
 * "Finalize without booking?" pre-gate is folded in here (adopt-finalize-conform row 13): when
 * staged-but-unbooked items exist, this chooser says so inline — finalize stays one press.
 */
import { BUY_NOW_CART_PATH } from "@/lib/cart-intent";
import { openHandoffChooser } from "@/lib/handoff-client";
import { useState } from "react";
import { useLocation } from "wouter";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PaymentBand } from "@/components/r3/PaymentBand";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useBookingActionsShown } from "@/lib/signup-mode";
import { WAITLIST_COPY } from "@/lib/waitlist-copy";
import {
  runBulkRouteToCheckout,
  splitBulkCheckoutByPath,
} from "@/lib/slip-plan-actions";
import type { PlanCardActivity } from "./plancard-types";
import { useRouteRefusalToast } from "./use-route-refusal-toast";
import { ShoppingCart, UserCheck, Handshake, Check } from "lucide-react";
import { useExpertAvailability } from "@/lib/expert-availability";

type FinalizeTrip = { id: string; destination: string | null; travelers: number | null };
type Lane = "myself" | "agent" | "expert";

/**
 * Row 194 (R2 ruling, Nov 1, 2026): the chooser keeps "I book them myself" and "Travel expert"; the Booking
 * agent lane is hidden (not rendered) while row 298 is parked. Its submit path is kept for when 298 unparks.
 * The legacy Concierge lane is removed (CN-1g-UI).
 */
export const FINALIZE_AGENT_LANE_SHOWN = false;

/**
 * Row PS-5 (ledger `2026-11-02-ps5-finalize-chooser-link-only-expert-plans`): the finished state's way back into
 * this chooser, and the note listing the stops the traveler books themselves (they are never routed to checkout).
 */
export const FINALIZE_COPY = {
  changeBooking: "Change how you book",
  selfBookNote: "You book these yourself:",
} as const;

/** Partner-bookable stops carry an opaque §16 bookingToken on `affiliateBooking` (never a URL). */
function affiliateStops(activities: PlanCardActivity[]) {
  return activities.filter((a) => !!a.affiliateBooking?.bookingToken);
}

export function FinalizeBookingModal({
  open,
  onOpenChange,
  trip,
  activities,
  stopName,
  onPick,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  trip: FinalizeTrip;
  activities: PlanCardActivity[];
  /** The one stop this chooser was opened for (the board's Book link). Absent means the whole plan. */
  stopName?: string | null;
  /**
   * Idea 12 (approved Dec 10): called with the chosen path BEFORE this chooser routes anything. The board uses it
   * to finalize the plan at the choice, so opening and closing the chooser stamps nothing. Absent for callers that
   * already finalized (the slip's own flow).
   */
  onPick?: (lane: Lane) => Promise<void>;
}) {
  const { toast } = useToast();
  const { showBulkResult } = useRouteRefusalToast(trip.id);
  // Row P-7: the "Travel expert" lane is absent (never greyed) when no expert is live in the city.
  const expertsAvailable = useExpertAvailability({ city: trip.destination });
  // Row P-1c: in waitlist mode both lanes collapse to one "Save to plan" card that returns to the slip — no prices.
  const waitlist = !useBookingActionsShown();
  const [, setLocation] = useLocation();
  const [lane, setLane] = useState<Lane>("myself");
  const [submitting, setSubmitting] = useState(false);

  const bookableStops = affiliateStops(activities);
  const agentAvailable = bookableStops.length > 0;
  // Row PS-5: only platform items go to checkout; the rest are listed as the traveler's own to book.
  const { platform: platformItems, selfBook: selfBookItems } = splitBulkCheckoutByPath(activities as any[]);
  const checkoutCount = platformItems.length;
  // Folded pre-gate (adopt-finalize-conform row 13): the old separate "Finalize without booking?"
  // dialog's fact, stated inline here instead. Same predicate SlipView's gate used — items staged
  // to checkout but not yet booked. §13: rendered only when the count is real and non-zero.
  const stagedUnbookedCount = activities.filter((a) => a.routingStatus === "ready_for_checkout").length;

  async function handleContinue() {
    if (submitting) return;
    setSubmitting(true);
    try {
      // Idea 12: the plan is stamped only now, with the path the traveler picked. A board that finalizes on the
      // choice passes `onPick`; a caller that already finalized (the slip's own flow) passes nothing.
      if (onPick) await onPick(lane);
      if (lane === "myself") {
        const result = await runBulkRouteToCheckout({
          items: platformItems,
          postRoute: (itemId) =>
            apiRequest("POST", `/api/trips/${trip.id}/items/${itemId}/route`, { to: "ready_for_checkout" }),
          invalidate: () => {
            queryClient.invalidateQueries({ queryKey: [`/api/trips/${trip.id}/plancard`] });
            queryClient.invalidateQueries({ queryKey: ["/api/cart"] });
          },
        });
        onOpenChange(false);
        // Ledger `2026-09-26-finalized-checkout-messages`: the server's named refusals read as
        // themselves, with "Reopen plan" when an item is not in the finalized version.
        showBulkResult(result);
        // Ledger 2026-09-24-cart-two-paths: a finalized plan is done PLANNING — land on the
        // payment step (a buying cart), not the optimize-first cart view. Nothing staged ⇒ stay
        // here with the message rather than land on a cart that holds none of it.
        // Row PS-5: nothing platform-bookable ⇒ no cart; the modal closes back to the slip.
        if (result.succeeded > 0) setLocation(BUY_NOW_CART_PATH);
      } else if (lane === "agent") {
        // §16: one request per partner stop, by opaque bookingToken — never a URL, never a price.
        let ok = 0;
        const failed: string[] = [];
        for (const stop of bookableStops) {
          try {
            await apiRequest("POST", "/api/affiliate-booking-requests", {
              tripId: trip.id,
              itemName: stop.name,
              partnerName: stop.affiliateBooking?.partnerName ?? null,
              partnerCategory: null,
              bookingToken: stop.affiliateBooking?.bookingToken ?? undefined,
              // RC-12: only a party the traveler stated is sent. With none, the field is left
              // off and the booking request records its own default, never the plan's answer.
              ...(trip.travelers ? { travelers: trip.travelers } : {}),
            });
            ok += 1;
          } catch {
            failed.push(stop.name);
          }
        }
        onOpenChange(false);
        toast({
          title: ok > 0 ? "Handed to a booking agent" : "Couldn't hand it off",
          description:
            (ok > 0
              ? `${ok} stop${ok === 1 ? "" : "s"} sent to a booking agent. Nothing is charged until a booking is confirmed.`
              : "Please try again.") + (failed.length ? ` (${failed.length} couldn't be sent.)` : ""),
          variant: ok > 0 ? undefined : "destructive",
        });
      } else if (lane === "expert") {
        // R323 (step 7b): the expert lane is the ONE handoff door — "Book these for me", every
        // stop not yet booked ticked. The chooser quotes, holds and sends; this modal sends nothing.
        onOpenChange(false);
        // BP-1: an item whose path is `none` (a past day, an area, nothing bookable) is never ticked.
        // Row PS-5 (CN-1: experts plan; local concierges execute bookings): the expert lane opens the chooser on
        // "Polish my plan" — never `book`. "Book these for me" stays inside the chooser while handoff_booking is on.
        openHandoffChooser({ kind: "polish", itemIds: activities.filter((i) => !i.booking?.id && (i as any).bookingPath !== "none").map((i) => i.id) });
      }
    } catch (err: any) {
      toast({ variant: "destructive", title: "Something went wrong", description: err?.message || "Please try again" });
    } finally {
      setSubmitting(false);
    }
  }

  type LaneOption = { id: Lane; label: string; blurb: string; icon: typeof UserCheck; disabled?: boolean; disabledNote?: string };
  const expertLane: LaneOption = { id: "expert", label: "Travel expert", blurb: "Reviews and refines — you book at checkout", icon: UserCheck };
  const people: LaneOption[] = [
    // Row 194 (R2): the Booking agent lane is not rendered while row 298 is parked (`FINALIZE_AGENT_LANE_SHOWN`).
    ...(FINALIZE_AGENT_LANE_SHOWN
      ? [
          {
            id: "agent" as Lane,
            label: "Booking agent",
            blurb: agentAvailable ? "Books it as-is" : "No partner-bookable stops in this plan",
            icon: Handshake,
            disabled: !agentAvailable,
          },
        ]
      : []),
    ...(expertsAvailable ? [expertLane] : []),
  ];

  // PLAN-2 lane 1 / D4: Finalize is HIDDEN, never greyed, in waitlist mode. There is no final version to
  // choose how to book (W8: a waitlist Trip Card cannot exist), so the chooser and its single
  // "Save to plan" press — which wrote nothing and claimed a save — are gone. Entry points are hidden too
  // (SlipRail's finish rail).
  if (waitlist) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="finalize-modal">
        <DialogHeader>
          {/* REVIEW FIX: one stop reads as itself; the plan-wide chooser keeps its ratified heading. UNAPPROVED wording. */}
          <DialogTitle>{stopName ? `How do you want to book ${stopName}?` : "You're set — how do you want to book it?"}</DialogTitle>
          <DialogDescription>
            Your finalized plan is locked in. Choose how the bookings get made — do it yourself, or hand it to
            someone. Either way your plan stays yours.
          </DialogDescription>
        </DialogHeader>
        {/* board-landing (2): the payment band lives in the step that takes money, not at the top of the plan page. */}
        <PaymentBand tripId={trip.id} />

        <div className="space-y-3">
          {/* I book them myself */}
          <button
            type="button"
            onClick={() => setLane("myself")}
            aria-pressed={lane === "myself"}
            data-testid="finalize-option-myself"
            className={`w-full text-left rounded-lg border p-3 transition-colors ${
              lane === "myself" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
            }`}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-primary">
                {lane === "myself" && <Check className="h-3.5 w-3.5 text-primary" />}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium">
                  <ShoppingCart className="h-4 w-4 text-muted-foreground" /> I book them myself
                </div>
                <p className="text-sm text-muted-foreground">
                  Book each stop in-platform at your own pace — add to cart and check out when ready. Nothing handed off.
                  {checkoutCount > 0 && (
                    <span className="block text-[12px]">
                      {checkoutCount} stop{checkoutCount === 1 ? "" : "s"} ready to send to your cart.
                    </span>
                  )}
                </p>
              </div>
            </div>
          </button>

          {/* PLAN-2 lane 1: the divider announces a person lane; with none it is hidden rather than left
              hanging over nothing. */}
          {people.length > 0 ? (
            <div className="flex items-center gap-2 text-[12px] uppercase tracking-wide text-muted-foreground">
              <span className="h-px flex-1 bg-border" /> or have someone book it for you <span className="h-px flex-1 bg-border" />
            </div>
          ) : null}

          {people.map((p) => {
            const Icon = p.icon;
            const active = lane === p.id;
            return (
              <button
                key={p.id}
                type="button"
                disabled={p.disabled}
                onClick={() => !p.disabled && setLane(p.id)}
                aria-pressed={active}
                data-testid={`finalize-option-${p.id}`}
                className={`w-full text-left rounded-lg border p-3 transition-colors ${
                  active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                } ${p.disabled ? "cursor-not-allowed opacity-50" : ""}`}
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-primary">
                    {active && <Check className="h-3.5 w-3.5 text-primary" />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      <Icon className="h-4 w-4 text-muted-foreground" /> {p.label}
                    </div>
                    <p className="text-sm text-muted-foreground">{p.blurb}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Row PS-5: the stops not on the platform are the traveler's own to book — listed, never routed. */}
        {selfBookItems.length > 0 && (
          <p className="text-[12px] text-muted-foreground" data-testid="finalize-self-book-note">
            {FINALIZE_COPY.selfBookNote} {selfBookItems.map((i: any) => i.name).filter(Boolean).join(", ")}
          </p>
        )}
        {stagedUnbookedCount > 0 && (
          <p className="text-[12px] text-muted-foreground" data-testid="finalize-staged-unbooked-note">
            {stagedUnbookedCount} stop{stagedUnbookedCount === 1 ? " is" : "s are"} in your cart but not booked yet —
            finalizing doesn't book {stagedUnbookedCount === 1 ? "it" : "them"}; you can book any time.
          </p>
        )}
        <p className="text-[12px] text-muted-foreground">
          Choosing a person gives them access to your finalized plan — you keep ownership. Platform bookings are
          paid by you at checkout; nothing is charged until you confirm a booking.
        </p>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting} data-testid="finalize-back">
            Back
          </Button>
          <Button onClick={handleContinue} disabled={submitting} data-testid="finalize-continue">
            {submitting ? "Working…" : "Continue"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
