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
 * The board's saved-card cell ("Pay <fee> with <card>" / "Use a different card") is built here (ledger
 * `2026-11-30-optimize-one-tap`): the default vaulted card is read from FP-1's `/api/me/payment-methods` through the
 * shared `useSavedPayment` hook, the press sends `useSavedCard: true` to the SAME gate, and a decline, a 3DS step or a
 * vanished card all keep the panel usable. The amount still comes from the server's quote and the charge from
 * `POST /api/optimization-payments` — this file makes no money decision.
 */
import { useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Loader2, Lock } from "lucide-react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { savedMethodConfirmsOnClick, ON_SESSION_CLICK_NOTE, SAVED_APPLE_PAY_CLICK_NOTE } from "@shared/saved-payment-method";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import StripeCheckout from "@/components/booking/StripeCheckout";
import { formatCardLabel, useSavedPayment } from "@/hooks/use-saved-payment";
import { optimizeCheckoutHeading } from "@/lib/checkout-headings";
import { createComparison } from "@/lib/create-comparison";
import {
  cancelOptimizationPayment,
  confirmOptimizationPayment,
  requestOptimizationGate,
  type OptimizationPaymentSheet,
} from "@/lib/optimization-gate";
import { optimizePayCell, oneTapCtaLabel, SAVED_CARD_LABEL, USE_DIFFERENT_CARD } from "@/lib/optimize-one-tap";
import { findingBadge, optimizeCtaLabel } from "@/components/plan/OptimizerLead";
import { OPTIMIZE_PAY_LINE } from "@/lib/optimize-pay-copy";
import type { OptimizationFeeQuote } from "@/lib/optimization-preview";
import type { Finding } from "@shared/optimizer-lead";
import type { R3FixedTime } from "@/lib/r3-occasion-columns";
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

function payClock(hour: string): string {
  const h = Number(hour.slice(0, 2));
  return new Date(Date.UTC(2026, 0, 1, h)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" });
}

function payDay(dayKey: string): string {
  const date = parseISO(dayKey);
  return Number.isNaN(date.getTime()) ? dayKey : format(date, "EEE d MMM");
}

export function OptimizePayPanel({
  open,
  onClose,
  trip,
  window: confirmedWindow,
  findings,
  fee,
  state,
  onBusyChange,
  builtAroundName = null,
  fixedTimes = [],
  onOpenReservation,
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
  /** Owner only: the built-around name, the fixed times Optimize keeps, and the sheet opener. */
  builtAroundName?: string | null;
  fixedTimes?: readonly R3FixedTime[];
  onOpenReservation?: () => void;
}) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [paySheet, setPaySheet] = useState<OptimizationPaymentSheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  // FP-1/FP-2's one read of the vaulted cards. Only while the panel is open (the endpoint 401s guests, and a plan
  // page does not need this on mount). `hasDefault` is a default the TRAVELER marked — never "the newest card".
  const saved = useSavedPayment(open);
  const cardConfirmsOnClick = saved.defaultCard ? savedMethodConfirmsOnClick(saved.defaultCard) : false;
  const cell = optimizePayCell({
    priced: state === "paid",
    hasSavedCard: saved.hasDefault,
    confirmsOnClick: cardConfirmsOnClick,
  });
  const cardLabel = formatCardLabel(saved.defaultCard);
  const oneTapLabel = cell === "one_tap" ? oneTapCtaLabel(fee) : null;

  // ONE press = ONE gate request. A ref, not just the `busy` state: a ref flips synchronously, so a second press
  // dispatched before React re-renders the disabled button is refused too. The server's deterministic idempotency
  // key is the second layer (a replay cannot double-charge).
  const inFlight = useRef(false);
  const setWorking = (next: boolean) => {
    inFlight.current = next;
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
    void queryClient.invalidateQueries({ queryKey: [`/api/trips/${trip.id}/versions`] });
    void queryClient.invalidateQueries({ queryKey: [`/api/trips/${trip.id}/plancard`] });
    setLocation(`/plans/${trip.id}?versions=1&building=1`);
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

  /**
   * ONE press = ONE gate request (the `busy` guard is state, not a timer, so a second tap cannot slip through; the
   * server's deterministic idempotency key backs it up). `useSavedCard` is the ONLY difference between the one-tap
   * press and the sheet press: the amount, the gate and the confirm call are identical.
   */
  async function requestPay(useSavedCard: boolean) {
    if (inFlight.current) return;
    setWorking(true);
    setError(null);
    try {
      const outcome = await requestOptimizationGate({
        tripId: trip.id,
        destination: trip.destination || undefined,
        ...(useSavedCard ? { useSavedCard: true } : {}),
      });
      if (outcome.kind === "payment_sheet") {
        // the charge is still in flight (fresh card, or the bank's 3DS step): BOTH controls stay off until it lands
        setPaySheet(outcome.payment);
        return;
      }
      if (outcome.kind === "paid") {
        await onSheetSuccess(outcome.paymentIntentId);
        return;
      }
      if (outcome.kind === "card_declined") {
        // The card on file failed. Say so here and leave the press usable — never "add a payment method".
        setError(outcome.message);
        setWorking(false);
        return;
      }
      // No usable saved method after all (it was removed in another tab): fall back to the sheet path, once.
      if (outcome.kind === "no_saved_card" && useSavedCard) {
        setWorking(false);
        await requestPay(false);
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

  const start = () => requestPay(false);
  const paySaved = () => requestPay(true);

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
            className="max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:max-h-[90dvh] md:max-w-[480px] md:rounded-2xl"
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
            {onOpenReservation ? (
              <div className="mt-2 flex items-center justify-between gap-3" data-testid="r3-pay-built-around">
                <button
                  type="button"
                  className="min-w-0 truncate text-left text-[13px] text-muted-foreground underline-offset-2 hover:underline"
                  onClick={onOpenReservation}
                  data-testid="r3-pay-built-around-open"
                >
                  {builtAroundName ? `Built around ${builtAroundName}` : "Build around a location"}
                </button>
                {builtAroundName ? (
                  <button
                    type="button"
                    className="shrink-0 text-[13px] font-medium underline-offset-2 hover:underline"
                    style={{ color: BOARD_INK }}
                    onClick={onOpenReservation}
                    data-testid="r3-pay-built-around-change"
                  >
                    Change
                  </button>
                ) : null}
              </div>
            ) : null}
            {fixedTimes.length ? (
              <ul className="mt-2 space-y-1" data-testid="r3-pay-fixed-times">
                {fixedTimes.map((f) => (
                  <li key={f.anchorId} className="flex items-center gap-1.5 text-[13px]" style={{ color: BOARD_INK }}>
                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">{payDay(f.dayKey)}, {payClock(f.hour)}</span>
                    <span className="min-w-0 truncate">{f.label}</span>
                  </li>
                ))}
              </ul>
            ) : null}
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
              {oneTapLabel ? (
                <p className="mt-2 text-[12px]" style={{ color: BOARD_SLATE }} data-testid="r3-pay-saved-card">
                  {SAVED_CARD_LABEL} <span className="font-semibold" style={{ color: BOARD_INK }}>{cardLabel}</span>
                </p>
              ) : null}
              {state !== "disabled" ? (
                <button
                  type="button"
                  onClick={oneTapLabel ? paySaved : start}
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
                  ) : oneTapLabel ? (
                    oneTapLabel
                  ) : state === "paid" ? (
                    optimizeCtaLabel(fee)
                  ) : state === "price_pending" || state === "fee_error" ? (
                    PAY_PANEL_CONTINUE
                  ) : (
                    PAY_PANEL_GENERATE
                  )}
                </button>
              ) : null}
              {oneTapLabel ? (
                <button
                  type="button"
                  onClick={start}
                  disabled={busy}
                  className="mt-2 h-8 w-full rounded-md text-[12px] underline underline-offset-2 disabled:opacity-60"
                  style={{ color: BOARD_SLATE }}
                  data-testid="r3-pay-use-different"
                >
                  {USE_DIFFERENT_CARD}
                </button>
              ) : null}
              <p className="mt-2 text-center text-[11px]" style={{ color: BOARD_SLATE }} data-testid="r3-pay-note">
                {oneTapLabel
                  ? ON_SESSION_CLICK_NOTE
                  : state === "paid"
                    ? OPTIMIZE_PAY_LINE
                    : state === "covered"
                      ? PAY_PANEL_COVERED
                      : state === "price_pending"
                        ? PAY_PANEL_PRICE_PENDING
                        : state === "fee_error"
                          ? PAY_PANEL_ERROR
                          : PAY_PANEL_OFF}
              </p>
              {!oneTapLabel && state === "paid" && saved.hasDefault && !cardConfirmsOnClick ? (
                <p className="mt-1 text-center text-[11px]" style={{ color: BOARD_SLATE }} data-testid="r3-pay-saved-apple-pay">
                  {SAVED_APPLE_PAY_CLICK_NOTE}
                </p>
              ) : null}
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
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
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
              onError={(err) => {
                // A decline (or a failed confirm) inside the sheet says so, and the panel's press is left USABLE —
                // a stuck spinner after a decline is the broken state this cell exists to avoid.
                setError(err);
                setWorking(false);
              }}
              onCancel={cancelSheet}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
