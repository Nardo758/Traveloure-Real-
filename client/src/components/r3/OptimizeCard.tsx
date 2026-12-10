/**
 * R3 U2 - the Optimize card's body (board V1: "WHAT OPTIMIZE FOUND IN YOUR PLAN").
 *
 * Reads the SAME data the old page's lead reads - `useOptimizerLeadData` (findings + the server's fee quote) and the
 * app's own `optimizeCtaLabel` / `findingBadge` - so no number or finding is invented here, and no fee literal exists in
 * this file. Board look only: purple-tinted card, findings bullets, the sentence, then the two buttons.
 *
 * Every string below is a DRAFT for Leon: the sentence and the expert button.
 */
import { useRef, useState } from "react";
import { Link } from "wouter";
import { OptimizePayPanel, PAY_PANEL_OFF, type PayPanelTrip, type PayPanelWindow, type PayState } from "@/components/r3/OptimizePayPanel";
import { DatesGate } from "@/components/plan/SlipAnchorPanels";
import { slipOptimizeDisabledReason } from "@/lib/slip-plan-actions";
import { useOptimizerLeadData } from "@/components/plan/use-optimizer-lead-data";
import { useSignupMode } from "@/lib/signup-mode";
import { findingBadge, optimizeCtaLabel } from "@/components/plan/OptimizerLead";
import { BOARD_BORDER, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_SLATE, BOARD_TEXT } from "@/components/r3/tokens";

const OPTIMIZE_SENTENCE =
  "Optimize fills these, checks real travel times and builds three versions to compare. Your pinned stops stay where they are.";
const EXPERT_CTA = "Get help from a local expert";
/** U2 (Leon, Nov 23 2026): with nothing to report, the card keeps both buttons and says what Optimize does. DRAFT. */
const OPTIMIZE_EMPTY_LINE =
  "Optimize checks real travel times and builds three versions to compare. Your pinned stops stay where they are.";

export function OptimizeCard({
  trip,
  optimizableCount,
  enabled,
  isOwner,
  builtAroundName = null,
  fixedTimes = [],
  onOpenReservation,
}: {
  trip: PayPanelTrip & { datesConfirmed?: boolean };
  /** The rail's own count, so its refusal line is the one the card shows. */
  optimizableCount: number;
  enabled: boolean;
  isOwner: boolean;
  builtAroundName?: string | null;
  fixedTimes?: readonly import("@/lib/r3-occasion-columns").R3FixedTime[];
  onOpenReservation?: () => void;
}) {
  const tripId = trip.id;
  const [panelOpen, setPanelOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [confirmedWindow, setConfirmedWindow] = useState<PayPanelWindow | null>(null);
  const [feeError, setFeeError] = useState(false);
  // REVIEW 1.4: every open tags its re-read; a late answer from an earlier open is ignored.
  const openSeq = useRef(0);
  // The SAME refusal the rail runs, from the SAME function: nothing to optimize, no destination, no dates.
  const optimizeDisabledReason = slipOptimizeDisabledReason({
    optimizableCount,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
  });
  // V22 note 6 (Leon, Nov 24 2026): the whole card is hidden for anyone who is not the owner, and in waitlist mode.
  // The mode is the ONE the app already reads for priced controls (`useSignupMode`, `lib/signup-mode.ts`).
  const { mode } = useSignupMode();
  const waitlist = mode === "waitlist";
  const { findings, fee, feeFetching, refetchFee } = useOptimizerLeadData(tripId, enabled && isOwner && !waitlist);
  // The board's cells, each off a server field: feeCents/aiDisabled/coveredByTripPass/freeRetimesPerVersion
  // (server/routes/optimization.routes.ts:249-258). `unverified email` is NOT a field and NOT a gate kind, so it is not drawn.
  const payState: PayState = feeError
    ? "fee_error"
    : feeFetching
    ? "price_pending"
    :
    !fee
      ? "price_pending"
      : fee.aiDisabled
        ? "disabled"
        : fee.coveredByTripPass
          ? "covered"
          : "paid";
  const shown = (findings ?? []).slice(0, 3);
  if (!isOwner || waitlist) return null;

  return (
    <>
    <section
      className="mt-4 rounded-xl border p-4"
      style={{ backgroundColor: BOARD_FILL, borderColor: BOARD_BORDER }}
      data-testid="r3-optimize-card"
    >
      {shown.length ? (
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }}>
          What Optimize found in your plan
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-1">
          {shown.length ? (
            <ul className="list-disc space-y-1 pl-4" data-testid="r3-optimize-findings">
              {shown.map((f, i) => {
                const { badge, rest } = findingBadge(f);
                return (
                  <li key={i} className="text-[13px] leading-snug" style={{ color: BOARD_INK }} data-testid="r3-optimize-finding">
                    {badge ? <span className="font-semibold">{badge} </span> : null}
                    {rest}
                  </li>
                );
              })}
            </ul>
          ) : null}
          <p className="mt-2 text-[12px]" style={{ color: BOARD_SLATE }} data-testid="r3-optimize-sentence">
            {shown.length ? OPTIMIZE_SENTENCE : OPTIMIZE_EMPTY_LINE}
          </p>
        </div>
        <div className="flex w-full shrink-0 flex-col items-stretch gap-2 md:w-auto md:flex-row md:items-center">
          {payState === "disabled" ? (
            // Board V8a: switched off draws the line and NO control - nothing to press, so no panel.
            <p className="text-[13px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-optimize-off">
              {PAY_PANEL_OFF}
            </p>
          ) : (
            <DatesGate trip={trip} action="Optimize" testId="r3-optimize-dates-gate">
              {(guard) => (
                <button
                  type="button"
                  onClick={() => {
                    if (payBusy || optimizeDisabledReason) return;
                    guard((dates) => {
                      setConfirmedWindow(dates);
                      const seq = ++openSeq.current;
                      setFeeError(false);
                      void refetchFee().then((ok) => {
                        if (openSeq.current === seq) setFeeError(!ok);
                      });
                      setPanelOpen(true);
                    });
                  }}
                  disabled={payBusy || !!optimizeDisabledReason}
                  title={optimizeDisabledReason ?? undefined}
                  className="h-11 w-full rounded-lg px-4 text-center text-[13px] font-semibold leading-[44px] text-white disabled:opacity-60 md:w-auto"
                  style={{ backgroundColor: BOARD_CTA }}
                  data-testid="r3-optimize-cta"
                  aria-disabled={payBusy || !!optimizeDisabledReason}
                >
                  {feeFetching || feeError ? "Optimize" : optimizeCtaLabel(fee)}
                </button>
              )}
            </DatesGate>
          )}
          <Link
            href="/experts"
            className="h-11 w-full rounded-lg border bg-card px-4 text-center text-[13px] font-medium leading-[44px] md:w-auto"
            style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
            data-testid="r3-optimize-expert"
          >
            {EXPERT_CTA}
          </Link>
        </div>
      </div>
    </section>
    <OptimizePayPanel
      open={panelOpen}
      onClose={() => {
        setPanelOpen(false);
        setPayBusy(false);
      }}
      trip={trip}
      window={confirmedWindow}
      findings={findings}
      fee={fee}
      state={payState}
      onBusyChange={setPayBusy}
      builtAroundName={builtAroundName}
      fixedTimes={fixedTimes}
      onOpenReservation={onOpenReservation}
    />
    </>
  );
}
