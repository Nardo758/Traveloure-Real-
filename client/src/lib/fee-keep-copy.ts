/**
 * The "keep N%" copy on /earn (CP-2, ledger `2026-10-16-cp2-public-copy`) and the
 * /become-provider review line (S-21, ledger `2026-10-21-supply-registration-fixes`).
 *
 * The numbers are the platform rates the fee resolver applies today, served by
 * `GET /api/fee-policies/keep-rates` (`server/services/earn-keep-rates.service.ts`); the earner
 * keeps the rest. A rate that is absent, not a number, or outside 0–1 gives NO sentence for its
 * half (§13), never a typed fallback (§8).
 *
 * The cohort clause ("Beta cohort rate. Rates are set per band and shown before you accept any job." — A-30, which
 * replaced Part F3's "locked when you join" claim) rides the expert half only when the server says the expert rate IS a
 * cohort's (`expertCohort`, FE-2 ruling 6).
 *
 * A 0% take has its own wording (Leon, Nov 30 2026 — ledger `2026-11-30-zero-platform-commission`). The
 * computed shape stays available for any future non-zero rate, but "Providers keep 100% (0%)." reads as
 * though the earner pays something, so at 0 the helpers return `BETA_KEEP_SENTENCE`: the earners keep
 * their whole price, and the 7% is the TRAVELER's, capped at $25.
 */
export const KEEP_RATES_ENDPOINT = "/api/fee-policies/keep-rates";

/**
 * The approved beta wording. Used wherever the keep share is 100%, in place of the computed
 * "keep 100% (0%)" shape.
 *
 * fee-literal-ok: this is approved COPY, not a rate anything computes with — the amount charged
 * still comes from `fee_bands` (`traveler_service_fee`, 7% with its `max_amount` cap); the sentence
 * only states them, and the 0% it describes is what `default_rate = 0` resolves to.
 */
export const BETA_KEEP_SENTENCE =
  "You keep 100% of your price during beta. Travelers pay a 7% service fee, capped at $25.";

export interface PublicKeepRates {
  expertPlatformRate?: number | null;
  providerPlatformRate?: number | null;
  expertCohort?: { label?: string | null; noticeDays?: number | null } | null;
  /** LW-1g: the platform take on a Ready-Made Trip sale (the `ready_made_trip` band, as charged). */
  readyMadePlatformRate?: number | null;
  readyMadeExampleEnabled?: boolean;
}

/** The platform take as a whole percent, or null when there is no usable rate. */
export function platformTakePercent(rate: number | string | null | undefined): number | null {
  if (rate === null || rate === undefined || rate === "") return null;
  const value = Number(rate);
  if (!Number.isFinite(value) || value < 0 || value >= 1) return null;
  return Math.round(value * 100);
}

/** "Providers keep 90% (10%)." — the /earn half, or null. 0% uses the approved beta sentence. */
export function providerKeepLine(rates: PublicKeepRates | null | undefined): string | null {
  const take = platformTakePercent(rates?.providerPlatformRate);
  if (take === null) return null;
  return take === 0 ? BETA_KEEP_SENTENCE : `Providers keep ${100 - take}% (${take}%).`;
}

/**
 * The WAITLIST provider column (REVIEW 1, Nov 30 2026). Same numbers as `providerKeepLine`, but a
 * 100% take keeps the payout fact the line carried before the beta wording: "Paid through Stripe."
 * It is TRUE at any take — payouts run through Stripe Connect, not out of the platform fee — and the
 * waitlist column is the one place the earners are asked to sign up, so the rail is worth naming.
 * `/earn` does NOT use this: it already states the payout rail in its own sentence below the fold.
 */
export function waitlistProviderKeepLine(rates: PublicKeepRates | null | undefined): string | null {
  const take = platformTakePercent(rates?.providerPlatformRate);
  if (take === null) return null;
  return take === 0 ? `${BETA_KEEP_SENTENCE} Paid through Stripe.` : `Providers keep ${100 - take}% (${take}%).`;
}

/**
 * The /become-provider review step (S-21). X is the share the earner keeps, from the
 * same provider rate. A rate that cannot be read returns null so the line is omitted
 * rather than filled with a typed number. At 0% the approved beta sentence replaces the
 * computed "You keep 100% of each booking".
 */
export function providerReviewKeepLine(rates: PublicKeepRates | null | undefined): string | null {
  const take = platformTakePercent(rates?.providerPlatformRate);
  if (take === null) return null;
  return take === 0 ? BETA_KEEP_SENTENCE : `You keep ${100 - take}% of each booking`;
}

/**
 * The cohort clause for a cohort rate, or null when the rate is not a cohort's. A-30 (ledger `2026-11-05-lane5-copy`;
 * "Wording approved — Leon", Nov 5, 2026): no lock is claimed — nothing locks a rate — so the clause says how rates
 * are set: "Beta cohort rate. Rates are set per band and shown before you accept any job."
 */
export function expertCohortClause(rates: PublicKeepRates | null | undefined): string | null {
  const label = rates?.expertCohort?.label?.trim();
  if (!label) return null;
  return `${label.charAt(0).toUpperCase()}${label.slice(1)} cohort rate. Rates are set per band and shown before you accept any job`;
}

/**
 * "Experts and planners keep 85% of your planning fee. Beta cohort rate. Rates are set per band and shown before you
 * accept any job." — the clause only for a cohort rate — or null.
 */
export function expertKeepLine(rates: PublicKeepRates | null | undefined): string | null {
  const take = platformTakePercent(rates?.expertPlatformRate);
  if (take === null) return null;
  // 0%: the approved beta sentence, with no cohort clause — "you keep 100%" is the whole answer.
  if (take === 0) return BETA_KEEP_SENTENCE;
  const clause = expertCohortClause(rates);
  return clause === null
    ? `Experts and planners keep ${100 - take}% of your planning fee.`
    : `Experts and planners keep ${100 - take}% of your planning fee. ${clause}.`;
}

/**
 * The /earn revenue-share line; each half is left out when its rate gave no answer. At 0% both
 * halves answer with the SAME approved sentence, so it is said once rather than twice.
 */
export function earnKeepSentence(rates: PublicKeepRates | null | undefined): string | null {
  // No `new Set(...)` here: spreading a Set needs `--downlevelIteration`, which this tsconfig does
  // not set (it is one of the new `error TS` lines the typecheck gate counts against its ceiling).
  const halves = [expertKeepLine(rates), providerKeepLine(rates)].filter((p): p is string => p !== null);
  const parts = halves.length === 2 && halves[0] === halves[1] ? [halves[0]] : halves;
  return parts.length === 0 ? null : parts.join(" ");
}
