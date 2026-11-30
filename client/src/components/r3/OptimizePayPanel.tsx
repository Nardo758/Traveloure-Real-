/**
 * U8b / board V8a (Leon, Nov 28 2026): "Before you pay, on the plan page".
 *
 * The Optimize card's press opens this panel OVER the plan - a dialog at 1280, a bottom sheet at 390. It shows the same
 * findings the card shows and the server's fee, and its one press runs the SAME money path SlipRail runs:
 * requestOptimizationGate -> (StripeCheckout when a sheet is needed) -> confirmOptimizationPayment -> createComparison.
 * The amount, the timing and the payer are untouched.
 *
 * MONEY PATH - layout only. No new payment behaviour: this file adds no fetch of its own.
 *
 * The board's saved-card cell ("Pay <fee> with <card>" / "Use a different payment method") is NOT built: today's
 * gate returns only clientSecret / paymentIntentId / feeCents, so there is no card brand or last4 to draw. It is omitted
 * rather than invented, and named in the PR body.
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useLocation } from "wouter";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import StripeCheckout from "@/components/booking/StripeCheckout";
import { optimizeCheckoutHeading } from "@/lib/checkout-headings";
import { createComparison } from "@/lib/create-comparison";
import {
  cancelOptimizationPayment,
  confirmOptimizationPayment,
  requestOptimizationGate,
  type OptimizationPaymentSheet,
} from "@/lib/optimization-gate";
import { findingBadge, optimizeCtaLabel } from "@/components/plan/OptimizerLead";
import { OPTIMIZE_PAY_LINE } from "@/lib/optimize-pay-copy";
import type { OptimizationFeeQuote } from "@/lib/optimization-preview";
import type { Finding } from "@shared/optimizer-lead";
import { BOARD_BORDER, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_SLATE, BOARD_TEXT } from "@/components/r3/tokens";

/** DRAFT strings for Leon's stamp. */
export const PAY_PANEL_LABEL = "Before you pay";
export const PAY_PANEL_RUN = "This run";

export const PAY_PANEL_VERSIONS_BASE = "Three versions, real travel times";
/** The board's state strings. Each is drawn from a server field, cited in the PR body. */
export const PAY_PANEL_COVERED = "Included in your Trip Pass — nothing is charged.";
export const PAY_PANEL_PRICE_PENDING = "No amount is shown until the price has loaded. The button waits for it.";
export const PAY_PANEL_OFF = "Optimize is unavailable right now.";
export const PAY_PANEL_GENERATE = "Generate 3 versions";
export const PAY_PANEL_CONTINUE = "Continue";

export type PayState = "paid" | "covered" | "price_pending" | "disabled" | "fee_error";
/** The generic cell when the quote's re-read fails; the SAME string this surface already uses for a failed start. */
export const PAY_PANEL_ERROR = "Couldn't start optimization.";

export type PayPanelWindow = { startDate: string; endDate: string };

export type PayPanelTrip = {
  id: string;
  title?: string | null;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number | null;
};

export function OptimizePayPanel({
  open,
  onClose,
  trip,
  window: confirmedWindow,
  findings,
  fee,
  state,
  onBusyChange,
}: {
  open: boolean;
  onClose: () => void;
  trip: PayPanelTrip;
  findings: Finding[] | null | undefined;
  fee: OptimizationFeeQuote | null;
  /** Which cell the press shows (see PayState); `unverified email` is a gate outcome, never drawn. */
  state: PayState;
  window?: PayPanelWindow | null;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [, setLocation] = useLocation();
  const [busy, setBusy] = useState(false);
  const [paySheet, setPaySheet] = useState<OptimizationPaymentSheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setWorking = (next: boolean) => {
    setBusy(next);
    onBusyChange?.(next);
  };

  async function runComparison(optimizationPaymentId?: string) {
    const comparison = await createComparison({
      title: trip.title || undefined,
      destination: trip.destination || "",
      startDate: confirmedWindow?.startDate ?? String(trip.startDate ?? "").slice(0, 10),
      endDate: confirmedWindow?.endDate ?? String(trip.endDate ?? "").slice(0, 10),
      ...(trip.travelers ? { travelers: trip.travelers } : {}),
      tripId: trip.id,
      ...(optimizationPaymentId ? { optimizationPaymentId } : {}),
    });
    onClose();
    setLocation(`/itinerary-comparison/${comparison.id}`);
  }

  async function onSheetSuccess(paymentIntentId: string) {
    setPaySheet(null);
    try {
      await confirmOptimizationPayment(paymentIntentId);
      await runComparison(paymentIntentId);
    } catch (err: any) {
      setError(err?.message || "Your payment is recorded - try Optimize again (free re-run).");
    } finally {
      setWorking(false);
    }
  }

  function cancelSheet() {
    const open = paySheet;
    setPaySheet(null);
    if (open?.paymentIntentId) void cancelOptimizationPayment(open.paymentIntentId);
    setWorking(false);
  }

  /** ONE press = ONE gate request. The guard is state, not a timer, so a second press cannot slip through. */
  async function start() {
    if (busy) return;
    setWorking(true);
    setError(null);
    try {
      const outcome = await requestOptimizationGate({
        tripId: trip.id,
        destination: trip.destination || undefined,
      });
      if (outcome.kind === "payment_sheet") {
        // the charge is still in flight: BOTH controls stay off until it lands or is cancelled
        setPaySheet(outcome.payment);
        return;
      }
      if (outcome.kind === "paid") {
        await onSheetSuccess(outcome.paymentIntentId);
        return;
      }
      if (outcome.kind === "free_rerun" || outcome.kind === "covered_by_pass") {
        await runComparison();
        setWorking(false);
        return;
      }
      if (outcome.kind === "unavailable") {
        setError("Optimize is unavailable right now.");
        setWorking(false);
        return;
      }
      if (outcome.kind === "no_saved_card") {
        setError("Add a payment method in Settings, then try again.");
        setWorking(false);
        return;
      }
      if (outcome.kind === "refused") {
        setError("This plan has no items the optimizer can work with.");
        setWorking(false);
        return;
      }
      setError("This plan can't be optimized right now.");
      setWorking(false);
    } catch (err: any) {
      setError(err?.message || "Couldn't start optimization.");
      setWorking(false);
    }
  }

  const shown = (findings ?? []).slice(0, 3);
  const amountLabel = optimizeCtaLabel(fee).replace(/^Optimize\s*\u00b7\s*/, "");
  // RULING (Nov 29 2026): freeRetimesPerVersion counts free re-times AFTER a run - it never means a free run. It is
  // drawn as a clause of the versions line and hidden when zero.
  // REVIEW 1: while the quote is pending or its re-read failed, NOTHING is drawn from the old quote.
  const quoteKnown = state === "paid" || state === "covered";
  const freeRetimes = quoteKnown ? fee?.freeRetimesPerVersion ?? 0 : 0;
  const versionsLine = freeRetimes > 0
    ? `${PAY_PANEL_VERSIONS_BASE}, ${freeRetimes} free re-time${freeRetimes === 1 ? "" : "s"} for 24 hours`
    : PAY_PANEL_VERSIONS_BASE;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[1px] md:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={PAY_PANEL_LABEL}
          data-testid="r3-pay-panel"
          onClick={() => {
            if (!busy) onClose();
          }}
        >
          <div
            className="w-full rounded-t-2xl border p-4 md:max-w-[520px] md:rounded-2xl"
            style={{ backgroundColor: BOARD_FILL, borderColor: BOARD_LINE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="sr-only" />
              <button
                type="button"
                onClick={() => {
                  if (!busy) onClose();
                }}
                className="rounded p-1 text-[12px]"
                style={{ color: BOARD_SLATE }}
                data-testid="r3-pay-close"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }} data-testid="r3-pay-label">
              {PAY_PANEL_LABEL}
            </p>
            <h2 className="mt-1 text-[18px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-pay-heading">
              What Optimize found in your plan
            </h2>
            {shown.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-4" data-testid="r3-pay-findings">
                {shown.map((f: any, i) => {
                  const { badge, rest } = findingBadge(f);
                  return (
                    <li key={i} className="text-[13px] leading-snug" style={{ color: BOARD_INK }}>
                      {badge ? <span className="font-semibold">{badge} </span> : null}
                      {rest}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="mt-3 rounded-xl border p-3" style={{ borderColor: BOARD_BORDER, backgroundColor: BOARD_FILL }}>
              <p className="text-[13px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-pay-run">
                {state === "disabled" || state === "price_pending" || state === "covered" || state === "fee_error"
                  ? PAY_PANEL_RUN
                  : `${PAY_PANEL_RUN} \u00b7 ${amountLabel}`}
              </p>
              {quoteKnown ? (
                <p className="mt-1 text-[12px]" style={{ color: BOARD_SLATE }} data-testid="r3-pay-versions">
                  {versionsLine}
                </p>
              ) : null}
              {state !== "disabled" ? (
                <button
                  type="button"
                  onClick={start}
                  disabled={busy || state === "price_pending" || state === "fee_error"}
                  className="mt-3 h-11 w-full rounded-lg text-[13px] font-semibold text-white disabled:opacity-60"
                  style={{ backgroundColor: BOARD_CTA }}
                  data-testid="r3-pay-start"
                  aria-disabled={busy || state === "price_pending"}
                >
                  {busy ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      {state === "paid" ? optimizeCtaLabel(fee) : state === "price_pending" ? PAY_PANEL_CONTINUE : PAY_PANEL_GENERATE}
                    </span>
                  ) : state === "paid" ? (
                    optimizeCtaLabel(fee)
                  ) : state === "price_pending" || state === "fee_error" ? (
                    PAY_PANEL_CONTINUE
                  ) : (
                    PAY_PANEL_GENERATE
                  )}
                </button>
              ) : null}
              <p className="mt-2 text-center text-[11px]" style={{ color: BOARD_SLATE }} data-testid="r3-pay-note">
                {state === "paid"
                  ? OPTIMIZE_PAY_LINE
                  : state === "covered"
                    ? PAY_PANEL_COVERED
                      : state === "price_pending"
                        ? PAY_PANEL_PRICE_PENDING
                        : state === "fee_error"
                          ? PAY_PANEL_ERROR
                          : PAY_PANEL_OFF}
              </p>
              {error ? (
                <p className="mt-2 text-center text-[11px]" style={{ color: BOARD_INK }} data-testid="r3-pay-error">
                  {error}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* The SAME StripeCheckout the rail mounts; the amount comes from the server-created PaymentIntent. */}
      <Dialog
        open={!!paySheet}
        onOpenChange={(next) => {
          if (!next) cancelSheet();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="sr-only">{optimizeCheckoutHeading(trip.title || trip.destination)}</DialogTitle>
          </DialogHeader>
          {paySheet ? (
            <StripeCheckout
              heading={optimizeCheckoutHeading(trip.title || trip.destination)}
              paymentIntent={{
                clientSecret: paySheet.clientSecret,
                paymentIntentId: paySheet.paymentIntentId,
                amount: paySheet.feeCents,
              }}
              bookingIds={[]}
              onSuccess={onSheetSuccess}
              onError={(err) => setError(err)}
              onCancel={cancelSheet}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
