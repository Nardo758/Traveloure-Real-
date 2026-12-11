/**
 * Pricing display bundle (Phase 1 of the /pricing rebuild lane).
 *
 * GET /api/pricing — the only client read the future /pricing page needs.
 * Every value is resolved live from `plans` / `fee_bands` / `optimization_fees`;
 * nothing here is a price literal. A missing/inactive/mismatched-type required
 * row fails loudly (500) rather than serving a fabricated price.
 *
 * See docs/superpowers/specs/2026-08-26-pricing-bundle-design.md for the
 * approved contract and docs/design/PRICING_AND_FEATURE_MAP.md for the ledger.
 */
import { Router } from "express";
import { tripPassRunsPerTrip } from "../config/trip-pass-runs.config";
import { requirePlan, PLAN_KEYS } from "../services/plans.service";
import {
  requireBand,
  requireFlatCentsBand,
  requireBandType,
  requireCountBand,
  readBand,
  CONCIERGE_AI_TASK_BAND,
  CONCIERGE_DONE_FOR_YOU_DEPOSIT_BAND,
  PROVIDER_LIMITED_BAND,
  PROVIDER_MODERATE_BAND,
  TRAVELER_SERVICE_FEE_BAND,
  PROVIDER_PRO_BAND_STEP,
  PROVIDER_RAILS_BAND,
} from "../services/fee-resolution.service";
import {
  CONCIERGE_BOOKING_FEE_BAND_KEY,
  CONCIERGE_BOOKING_EXPERT_SHARE_BAND,
  declaredFallbackValue,
} from "../services/fee-band-requirements";
import { getOptimizeRunFee } from "../services/optimization-fee.service";
import { isPlusSalesEnabled } from "../config/plus-sales";

const router = Router();

// The approved one-step Pro rate ladder (limited → moderate). Narrative-named
// per the ratified pricing map; the live band keys are unchanged.
const PRO_RATE_STANDARD_BAND = PROVIDER_LIMITED_BAND;
const PRO_RATE_STEPPED_BAND = PROVIDER_MODERATE_BAND;

/** Exported directly so tests can invoke it without standing up the full app/auth stack. */
export const getPricingHandler = async (_req: any, res: any) => {
  try {
    const [tripPass, plusAnnual, proMonthly] = await Promise.all([
      requirePlan(PLAN_KEYS.TRIP_PASS),
      requirePlan(PLAN_KEYS.PLUS_ANNUAL),
      requirePlan(PLAN_KEYS.PRO_MONTHLY),
    ]);

    const [
      travelerServiceFeeBand,
      aiTaskBand,
      doneForYouDepositBand,
      proRateStandardBand,
      proRateSteppedBand,
      railsBand,
      proBandStepBand,
      optimizerRun,
      conciergeBookingBand,
      conciergeExpertShareBand,
    ] = await Promise.all([
      requireBand(TRAVELER_SERVICE_FEE_BAND),
      requireFlatCentsBand(CONCIERGE_AI_TASK_BAND),
      requireBandType(CONCIERGE_DONE_FOR_YOU_DEPOSIT_BAND, "percent"),
      requireBand(PRO_RATE_STANDARD_BAND),
      requireBand(PRO_RATE_STEPPED_BAND),
      requireBand(PROVIDER_RAILS_BAND),
      requireCountBand(PROVIDER_PRO_BAND_STEP),
      getOptimizeRunFee(null, "simple"),
      // Locked Decision 51: fail-loud like every other required band above — the cap is now
      // REQUIRED (`requiresMaxAmount`), so a missing/uncapped row here means the same
      // misconfiguration the checkout charge loop would also refuse.
      requireBand(CONCIERGE_BOOKING_FEE_BAND_KEY),
      // Fallback-backed (R6 posture): a missing/inactive/wrong-typed row is a real admin state,
      // not a misconfiguration — the pricing page shows the SAME documented default the
      // completion mint would split at.
      readBand(CONCIERGE_BOOKING_EXPERT_SHARE_BAND),
    ]);

    if (travelerServiceFeeBand.maxAmount === null) {
      throw new Error("traveler_service_fee band is missing its max_amount cap");
    }
    if (conciergeBookingBand.maxAmount === null) {
      throw new Error("expert_concierge_booking band is missing its max_amount cap");
    }
    const conciergeExpertShareRate =
      conciergeExpertShareBand && conciergeExpertShareBand.rateType === "percent" && conciergeExpertShareBand.rate > 0
        ? conciergeExpertShareBand.rate
        : declaredFallbackValue(CONCIERGE_BOOKING_EXPERT_SHARE_BAND);

    const bundle = {
      serviceFeePct: round1(travelerServiceFeeBand.rate * 100),
      serviceFeeCapCents: Math.round(travelerServiceFeeBand.maxAmount * 100),
      optimizerRunDisplay: {
        priceCents: optimizerRun.priceCents,
        currency: optimizerRun.currency,
        complexityTier: "simple" as const,
      },
      aiTaskCents: aiTaskBand.rate,
      tripPass: {
        key: "trip_pass" as const,
        name: tripPass.name,
        priceCents: tripPass.priceCents,
        interval: "trip" as const,
        // R-ac (ledger `2026-10-08-trip-pass-five-runs`): the runs one pass covers, from the SAME
        // config the entitlement enforces — /pricing interpolates it, never a literal.
        runsPerTrip: tripPassRunsPerTrip(),
      },
      plusAnnual: {
        key: "plus_annual" as const,
        name: plusAnnual.name,
        priceCents: plusAnnual.priceCents,
        interval: "year" as const,
      },
      proMonthly: {
        key: "pro_monthly" as const,
        name: proMonthly.name,
        priceCents: proMonthly.priceCents,
        interval: "month" as const,
        betaFreeUntil: proMonthly.betaFreeUntil ?? null,
      },
      doneForYouDepositPct: round1(doneForYouDepositBand.rate * 100),
      proRateStandard: round1(proRateStandardBand.rate * 100),
      proRateStepped: round1(proRateSteppedBand.rate * 100),
      railsRate: round1(railsBand.rate * 100),
      proBandStep: proBandStepBand.rate,
      // Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`): the Booking Concierge
      // fee's rate, dollar cap and expert/platform split — all THREE platform-set bands, never
      // expert-settable, resolved live so a rate/cap edit is visible here without a deploy.
      conciergeBooking: {
        percent: round1(conciergeBookingBand.rate * 100),
        capDollars: conciergeBookingBand.maxAmount,
        expertSharePercent: round1(conciergeExpertShareRate * 100),
      },
      // Plus-occasions lane (ledger 2026-08-27-plus-is-delivery): the sales gate. While false
      // (default), the /pricing + landing "Join Plus" CTAs show coming-soon / route to a waitlist
      // instead of checkout. Public read (this bundle is unauthenticated).
      plusSalesEnabled: isPlusSalesEnabled(),
    };

    res.json(bundle);
  } catch (err: any) {
    console.error("[pricing] failed to resolve pricing display bundle:", err?.message);
    res.status(500).json({ message: "Pricing configuration is unavailable" });
  }
};

/** Round to at most one decimal place — fractional bands (e.g. 7.5%) must render cleanly. */
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

router.get("/api/pricing", getPricingHandler);

export default router;
