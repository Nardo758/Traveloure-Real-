/**
 * Commission Resolution Service — Master Integration Brief Phase 1.3.
 *
 * Single source of truth for all platform/expert fee splits.
 *
 * Resolution order (first match wins):
 *   Tier 1 — AI-sourced       → platform 1.00 (constant; per-source band not yet seeded)
 *   Tier 2 — Affiliate        → platform 0.70 / partner 0.30 (constant; per-partner bands seeded dormant)
 *   Tier 3 — Per-expert EXP-OVR → users.commission_override_platform_fee_percent, else the deprecated
 *            users.commission_override_expert_share_percent (override-wins; resolveCommissionOverride)
 *   Tier 3b — Expert rate cohort (FE-2) → users.rate_cohort's band, planning fees only, until the
 *            cohort's end date (shared/expert-rate-cohort.ts); else the ordinary band lookup below
 *   Tier 4 — Provider line item → policy-aware band (beta_flat OR tiered category band)
 *   Tier 5 — Expert / default  → fee_bands.expert_standard
 *   Tier 6 — Safety net        → constants EXPERT_SHARE_RATE / PLATFORM_FEE_RATE
 *
 * Key design points:
 * - Percent bands store the PLATFORM TAKE as a fraction (expert_standard=0.25
 *   means platform keeps 0.25, expert keeps 0.75). See migration 033 header.
 * - Provider routing: source='provider' OR legacy category='provider_commission_percent'
 *   reads platform_settings.active_provider_commission_policy:
 *     'beta_flat' → fee_bands.beta_flat (current FEE-2 behavior; 0.10 default)
 *     'tiered'    → service_categories.commission_band_key → fee_bands.<band>
 *                   (seeded dormant; flipping the setting activates them)
 * - Insurance fields load from platform_settings (FEE-2 Phase 2, migration 124 interim; see CLAUDE.md §6).
 * - per-service revenueShareRate on providerServices is applied AFTER this resolver
 *   returns (in payments.routes.ts), so it still wins as the final override.
 *
 * DO NOT add new hardcoded rate literals in other files — call resolveCommissionRates().
 */

import { resolveCommissionOverride } from "./commission-override";
import { resolveCohortBandRate } from "./expert-rate-cohort.service";
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { users } from "@shared/schema";
import { providerCommissionBandKey } from "@shared/fee-policy";
import {
  AFFILIATE_STANDARD_BAND,
  CONCIERGE_BOOKING_FEE_BAND_KEY,
  CONCIERGE_BOOKING_EXPERT_SHARE_BAND,
  BETA_FLAT_BAND,
  EXPERT_STANDARD_BAND,
  EXPERIENCE_CART_BAND_KEY,
  TIP_HANDLING_BAND,
  declaredFallbackValue,
} from "./fee-band-requirements";
export {
  CONCIERGE_BOOKING_FEE_BAND_KEY,
  CONCIERGE_BOOKING_EXPERT_SHARE_BAND,
  EXPERIENCE_CART_BAND_KEY,
  // Locked Decision 51: PURE (no db) — declared in fee-band-requirements.ts, which this module's
  // own header requires to stay import-free of `../db`, so the DB-free
  // traveler-charge-composition.test.ts can import it without needing DATABASE_URL. Re-exported
  // here so every existing money-surface caller keeps importing it from commission.ts.
  resolveConciergeBookingFee,
} from "./fee-band-requirements";

// 3.0.1b: Structural invariant — AI fulfillment has no expert counterparty, so the
// platform keeps the full per-task fee by definition. Not a safety-net fallback;
// this is an architectural truth.
export const AI_PLATFORM_FEE = 1.00; // fee-literal-ok: structural invariant documented at :33-35 — AI fulfilment has no expert counterparty, so this is an architectural truth, not a rate a band could vary

// fee-literal-ok (both): documented fallbacks used ONLY when the admin-editable `affiliate_standard`
// band (migration 143) is absent/inactive/non-percent — resolveCommissionRates Tier 2 reads the band
// FIRST and returns these only on that failure. Same §8 safe-failure posture as coordination_floor.
// The PLATFORM take is what `affiliate_standard.default_rate` expresses, so its documented
// fallback default is declared once beside that band in `fee-band-requirements.ts` and read
// here (ledger `2026-09-12-fee-band-admin-gaps`): /admin/fee-bands names this exact number
// when it tells an operator what deactivating the band would do (§18 rule 1). Value unchanged.
export const AFFILIATE_PLATFORM_FEE = declaredFallbackValue(AFFILIATE_STANDARD_BAND);
// The expert complement stays STATED rather than computed as `1 - AFFILIATE_PLATFORM_FEE`:
// that subtraction is 0.30000000000000004 in IEEE-754, and a rounding artefact is not a rate.
export const AFFILIATE_EXPERT_SHARE = 0.30; // fee-literal-ok: see the three-line note above

/**
 * Stripe processing / gateway fee deducted from every platform-fee receipt.
 *
 * fee-literal-debt:#PS2 (provider money-hardening lane, ruling 42 — audit MI-2). Unlike every other
 * constant in this block this one is NOT a fallback behind a band: there is no `fee_bands` row for
 * it, so it is a margin rate on the platform-fee receipt that no admin can edit without a deploy.
 * It is live on the provider completion money path — `storage.updateServiceBookingStatus` computes
 * `netAmount`/`processingFees` on the `platform_revenue` row minted by the completion flip — plus
 * revenue-tracking, ready-made-purchase and booking services. Moving it into `fee_bands` owes
 * ruling 32's two proofs (an admin band edit changes the resolved value; a missing band fails
 * loudly) and is therefore a change with its own migration, not an annotation. Surfaced (finally)
 * by this lane's fee-gate predicate fix — the gate was blind to SCREAMING_SNAKE for its whole life.
 */
export const PROCESSING_FEE_RATE = 0.03; // fee-literal-debt:#PS2

// 3.0.1b / ruling 25: Exported field defaults — NOT resolver safety-nets. Used in route
// files when a provider service's revenueShareRate is unset. The resolver path never
// falls back to these; it throws on missing config. Per DECISIONS.md ruling 25 the
// 75/25 safety net lives in fee_bands: the `expert_standard` default row (seeded in
// migration 033, guaranteed by the idempotent re-seed in 174) is the single source of
// truth for this split. These constants survive ONLY as the documented last-resort
// data-model defaults and must mirror that seeded default row.
export const EXPERT_SHARE_RATE = 0.75; // fee-literal-ok: documented last-resort data-model default mirroring the fee_bands expert_standard seed (ruling 25); fee_bands-everywhere migration in flight
export const PLATFORM_FEE_RATE = 0.25; // fee-literal-ok: documented last-resort data-model default mirroring the fee_bands expert_standard seed (ruling 25); fee_bands-everywhere migration in flight

/**
 * Ruling 25 / Task follow-through: the runtime home of the 75/25 safety net is the
 * `expert_standard` fee band (platform-take fraction), not the constants above.
 * Call sites that previously used EXPERT_SHARE_RATE / PLATFORM_FEE_RATE as runtime
 * fallbacks (e.g. when a provider service's revenueShareRate is unset) must call
 * this instead, so an admin edit to the band takes effect without a deploy.
 *
 * Reads through a short in-process TTL cache — these are hot display/derivation
 * paths and the band changes rarely. The constants remain ONLY as the last-resort
 * fallback when the band is missing/inactive/non-percent (mirrors the seeded row).
 */
const EXPERT_SPLIT_CACHE_TTL_MS = 60_000;
let expertSplitCache: { rates: { expertShareRate: number; platformFeeRate: number }; expiresAt: number } | null = null;

export async function getExpertSplitRates(): Promise<{ expertShareRate: number; platformFeeRate: number }> {
  const now = Date.now();
  if (expertSplitCache && expertSplitCache.expiresAt > now) return expertSplitCache.rates;

  const band = await getBand(EXPERT_STANDARD_BAND);
  // 0 is a REAL band rate now (ledger 2026-11-30-zero-platform-commission: providers and experts
  // pay 0% while the beta runs). The guard used to be `band.rate > 0`, so a 0% band silently fell
  // back to the 75/25 constants and every reader of this function — /earn's keep-rate, the expert
  // commission display, Ready-Made's fallback — kept advertising a 25% take the money path no
  // longer charged. Excluding the exact upper bound (1) stays: a 100% band is not a split.
  const rates =
    band && band.rateType === "percent" && band.rate >= 0 && band.rate < 1
      ? { expertShareRate: 1 - band.rate, platformFeeRate: band.rate }
      : { expertShareRate: EXPERT_SHARE_RATE, platformFeeRate: PLATFORM_FEE_RATE }; // fee-literal-ok: documented last-resort default mirroring the seeded row

  expertSplitCache = { rates, expiresAt: now + EXPERT_SPLIT_CACHE_TTL_MS };
  return rates;
}

/** Test/admin hook: drop the cached expert split so the next read hits the band. */
export function clearExpertSplitCache(): void {
  expertSplitCache = null;
}

/**
 * Task #1036 / ruling 32 — expert-share fraction for a revenue-splits display row.
 * SURFACE: the expert revenue-optimization earnings breakdown (display/analytics,
 * not charge-time math). When the revenue_splits row exists its percentage wins;
 * when it is missing the share resolves from the fee_bands `expert_standard` band
 * via getExpertSplitRates() — never a hardcoded '75'. An admin band edit therefore
 * drives the displayed breakdown (DB-backed test in
 * server/__tests__/booking-fee-bootstrap-and-split-fallback.db.test.ts).
 */
export async function resolveExpertSharePct(
  split: { expertPercentage?: string | null } | undefined,
): Promise<number> {
  // Strict validity (ruling 32 — invalid config must band-back, never leak through):
  // the WHOLE string must parse (Number, not parseFloat — "75junk" is invalid) to a
  // finite share in (0, 100]. "0" is treated as absent, preserving the endpoint's
  // pre-#1036 `|| '75'` semantics where a zero/empty percentage fell through.
  const raw = split?.expertPercentage?.trim();
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 100) return parsed / 100;
  const { expertShareRate } = await getExpertSplitRates();
  return expertShareRate;
}

/**
 * Map a `service_categories.slug` to the fee category `booking_fee_configs` / `fee_bands` key on.
 * Moved here verbatim from `payments.routes.ts` so every caller that PRICES A BOOKING asks the SAME
 * question (§18 rule 1). `resolveServiceOwnerShareRate` itself is left unmapped on purpose: its
 * listing-save caller stamps `revenueShareRate`, and a stamped snapshot outranks a later band edit
 * on the legacy lane, so mapping there would freeze every expert listing at today's rate. Idempotent on its own output ("activities" → "activities",
 * "default" → "default"), so a caller that already normalized can pass its value through safely.
 * A raw slug such as `events-celebrations` names no band: handed to `resolveCommissionRates`
 * unmapped it throws, and every caller that swallowed that throw minted a zero platform fee.
 */
export function serviceCategorySlugToFeeCategory(slug: string | null | undefined): string {
  if (!slug) return "default";
  if (/transport|logistics|shuttle|transfer/.test(slug)) return "transportation";
  if (/lodg|accommodation|hotel|hostel|resort/.test(slug)) return "accommodation";
  if (/dining|food|culinary|restaurant/.test(slug)) return "dining";
  if (/tour|experience|activit|adventure|outdoor/.test(slug)) return "activities";
  if (/flight|air|airline/.test(slug)) return "flights";
  if (/car.?rental|rental|vehicle/.test(slug)) return "car_rental";
  if (/insurance|safety|security/.test(slug)) return "insurance";
  return "default";
}

/**
 * MI-1 (provider money-hardening lane, ruling 42) — server derivation of a provider service's
 * `revenueShareRate`, so that column can never again carry a client-supplied number.
 *
 * This is deliberately ONE call into the existing `resolveCommissionRates` resolver with the SAME
 * option shape the real charge uses (`payments.routes.ts` /api/checkout per-item block: provider-role
 * owners route through `{source:"provider", providerId}`, everyone else through
 * `{category, expertId}`) — NOT a second rate implementation. The single divergence risk this class
 * has is two authors resolving rates two ways; there is one resolver and this defers to it.
 *
 * Returns the EXPERT/OWNER share as a fraction in [0,1]. Never throws — a resolution failure yields
 * `null` and the caller leaves the column alone rather than guessing a rate (§8: a fee's safe
 * failure mode is the documented fallback, never an invented number).
 */
export async function resolveServiceOwnerShareRate(opts: {
  ownerUserId?: string | null;
  ownerIsProvider: boolean;
  feeCategory?: string | null;
}): Promise<number | null> {
  try {
    const rates = await resolveCommissionRates(
      opts.ownerIsProvider
        ? { source: "provider", providerId: opts.ownerUserId ?? null }
        : { category: opts.feeCategory ?? "default", expertId: opts.ownerUserId ?? null },
    );
    const n = rates.expertShareRate;
    return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
  } catch (err) {
    console.warn("[commission] Failed to load expert share rate — returning null:", err);
    return null;
  }
}

/**
 * Phase 3.1 — Booking Concierge facilitation fee.
 * `expert_concierge_booking` is a FLAT fee-AMOUNT band (dollars, not a split
 * fraction). `booking_concierge` is the concern key that routes to it. The fee
 * AMOUNT is read from this band (Phase 3.4); the 75/25 split is applied
 * separately via the expert band — a flat band is never built into a split. */
export const CONCIERGE_BOOKING_CONCERN = "booking_concierge";

/** Ruling 25 follow-through (migration 174): the EXPERIENCE_CART typed-breakdown
 *  rate resolves from this admin-editable percent band (platform-take fraction).
 *  SCOPE: this band backs the DIAGNOSTIC/DISPLAY calculator surface
 *  (calculateCommission). The actual cart charge + fee-preview paths resolve
 *  per-item rates via resolveCommissionRates() — per the R3/F6 note in
 *  payments.routes.ts, the old 0.30 literal matched no actual charged rate. */
export interface CommissionRates {
  expertShareRate: number;
  platformFeeRate: number;
  /** FEE-2 Phase 2: insurance tier fields from booking_fee_configs (out of 1.3 scope) */
  insuranceEnabled: boolean;
  insuranceRatePercent: number;
  insuranceAppliesTo: string[];
}

export function calcInsuranceFee(
  grossAmount: number,
  rates: CommissionRates,
  bookingType?: string | null,
): number {
  if (!rates.insuranceEnabled || rates.insuranceRatePercent <= 0) return 0;
  if (rates.insuranceAppliesTo.length > 0) {
    if (!bookingType || !rates.insuranceAppliesTo.includes(bookingType)) return 0;
  }
  return Math.round(grossAmount * (rates.insuranceRatePercent / 100) * 100) / 100;
}

export interface FeeBreakdown {
  gross: number;
  basePlatformFee: number;
  insuranceFee: number;
  totalPlatformFee: number;
  expertShare: number;
}

export function buildFeeBreakdown(
  grossAmount: number,
  rates: CommissionRates,
  bookingType?: string | null,
): FeeBreakdown {
  const basePlatformFee = Math.round(grossAmount * rates.platformFeeRate * 100) / 100;
  const insuranceFee = calcInsuranceFee(grossAmount, rates, bookingType);
  const totalPlatformFee = basePlatformFee + insuranceFee;
  const expertShare = Math.round((grossAmount - totalPlatformFee) * 100) / 100;
  return { gross: grossAmount, basePlatformFee, insuranceFee, totalPlatformFee, expertShare };
}

export interface ResolveOptions {
  category?: string | null;
  source?: "ai" | "affiliate" | "expert" | "provider" | null;
  revenueType?: string | null;
  /** EXP-OVR.P2: when provided, the resolver checks for a per-expert override
   *  before falling back to the band lookup. */
  expertId?: string | null;
  /** The provider's userId on a provider-source line.
   *
   *  IT SELECTS NO BAND. This once fed an early-adopter gate that chose `beta_flat`
   *  for providers registered before `early_adopter_cutoff_date`; ruling 49
   *  (migration 178) deactivated that band and moved the founding-provider promise to
   *  a premium-band grant through the entity-override mechanism, after which the gate
   *  had no caller and its branch was argument-identical to its else. Both were
   *  deleted (ledger `2026-09-23-early-adopter-gate-was-already-dead`).
   *
   *  The field is KEPT because it is part of the option shape the real charge path
   *  passes (`payments.routes.ts` /api/checkout, via `resolveServiceOwnerShareRate`)
   *  and it names WHO the provider line belongs to. Removing it is a caller-signature
   *  change, not a cleanup, and it is not done here. Do not build a new band selection
   *  on it without ratifying that selection first. */
  providerId?: string | null;
}

const noInsurance = { insuranceEnabled: false, insuranceRatePercent: 0, insuranceAppliesTo: [] as string[] };

// ─── Pure helpers (no I/O — testable in isolation) ───────────────────────────

/**
 * Decide which fee_bands.band_key to look up for a given resolver call.
 * Pure function — no DB. Phase 1.3 neutrality proof tests this directly.
 *
 *   source='provider' OR legacy category='provider_commission_percent' →
 *     'beta_flat' (when policy='beta_flat') or 'tiered' fallback.
 *   category='tip' → 'tip_handling' (Phase 1.5; preserves legacy 5 % platform take).
 *   Other named category → direct band lookup by the category name
 *     (Phase 1.5 enumeration migration 046 seeds a preserving band for every
 *     active booking_fee_configs row, so admin per-category overrides flow
 *     through without per-category code changes).
 *   No category / category='default' → 'expert_standard' (the canonical default).
 */
export function decideBandKey(
  opts: { source?: string | null; category?: string | null; categoryCommissionBand?: string | null },
  policy: string,
  defaultBandKey: string,
): string {
  // Phase 1.5 semantic mappings (override the generic direct-lookup fallback):
  if (opts.category === "tip") return TIP_HANDLING_BAND;

  // Phase 3.1: the Booking Concierge concern routes to its dedicated FLAT
  // fee-amount band — a named mapping so it never silently falls through to the
  // category-name lookup / expert_standard (the tip-category lesson). NOTE: this
  // band is the fee AMOUNT, not a split; resolveCommissionRates guards on
  // rate_type so a flat band is never misread as a platform-take fraction.
  if (opts.category === CONCIERGE_BOOKING_CONCERN) return CONCIERGE_BOOKING_FEE_BAND_KEY;

  const isProviderLine =
    opts.source === "provider" || opts.category === "provider_commission_percent";

  if (isProviderLine) {
    // Ledger 2026-10-02-beta-rollout-fees amends ruling 49 for the beta period: a beta_flat
    // policy (and a missing policy) names the beta_flat band even when the category carries
    // a tier key and even when the default band is expert_standard. Tiered still uses the
    // category key, then the configured default. An unknown policy names a key getBand will
    // miss so the resolver throws instead of charging expert_standard.
    return providerCommissionBandKey({
      policy,
      categoryBandKey: opts.categoryCommissionBand,
      defaultBandKey,
      betaBandKey: BETA_FLAT_BAND,
    });
  }

  // Phase 1.5 enumeration: if the caller passed a specific category that's
  // not a known semantic mapping, try a direct lookup by the category name.
  // Migration 046 seeds preserving bands for every active booking_fee_configs
  // row so admin per-category overrides (including ones we haven't enumerated
  // by hand) flow through. If the band is missing, the resolver's safety net
  // falls back to expert_standard / constants — preserving today's behavior.
  if (opts.category && opts.category !== "default") {
    return opts.category;
  }

  return "expert_standard";
}

/**
 * Convert a fee_bands.default_rate (percent band = platform take) into
 * CommissionRates. Pure function.
 */
export function buildRatesFromBand(bandRate: number, insurance = noInsurance): CommissionRates {
  return {
    expertShareRate: 1 - bandRate,
    platformFeeRate: bandRate,
    ...insurance,
  };
}

/** /api/booking-fee-config response shape (consumed by the itinerary Booking Summary). */
export interface BookingFeeConfigResponse {
  platform_fee_percent: number;
  expert_share_percent: number;
  ai_keeps_100: boolean;
  min_fee: number | null;
  max_fee: number | null;
}

/**
 * Map resolved CommissionRates → the /api/booking-fee-config response shape.
 * This is the SINGLE place the display-facing fee config is derived from the
 * canonical resolver, so the itinerary fee DISPLAY and the checkout CHARGE
 * cannot diverge in source or conversion. Pure function.
 */
export function feeConfigFromRates(rates: CommissionRates): BookingFeeConfigResponse {
  const pct = (n: number) => Math.round(n * 100 * 100) / 100; // fraction → percent, 2dp
  return {
    platform_fee_percent: pct(rates.platformFeeRate),
    expert_share_percent: pct(rates.expertShareRate),
    ai_keeps_100: true,
    min_fee: null,
    max_fee: null,
  };
}

// ─── DB lookup helpers (I/O — wrapped in try/catch for resilience) ───────────

/**
 * Read an active band's numeric `default_rate` AND its `rate_type`. The split
 * resolver must know the type: a 'percent' band's rate is a platform-take
 * fraction (splittable); a 'flat' band's rate is a dollar AMOUNT and must never
 * be built into a split. Single query — no extra round-trip on the hot path.
 */
export async function getBand(bandKey: string): Promise<{ rate: number; rateType: string } | null> {
  try {
    const result = await db.execute(sql`
      SELECT CAST(default_rate AS FLOAT) AS rate, rate_type
      FROM fee_bands
      WHERE band_key = ${bandKey} AND is_active = true
      LIMIT 1
    `);
    const row = result.rows?.[0] as { rate: number | null; rate_type: string | null } | undefined;
    if (!row || row.rate === null) return null;
    return { rate: row.rate, rateType: row.rate_type ?? "percent" };
  } catch (err) {
    console.warn("[commission] Failed to load commission override — returning null:", err);
    return null;
  }
}

/**
 * 3.0.1b: Returns the Booking Concierge facilitation fee RATE (fraction).
 * Reads fee_bands.expert_concierge_booking.default_rate (rate_type='percent').
 * Migration 066 converted this from a flat $9.99 placeholder to a 5 % rate // fee-literal-ok: historical comment, fee resolves from config
 * (0.05), so callers must multiply by the item price: fee = itemPrice * rate.
 * The 75/25 expert/platform split rides expert_standard separately.
 * Returns 0 on DB error or if the band is missing/inactive — safe fallback.
 * Use in cart-preview contexts where a graceful zero is acceptable.
 */
export async function getConciergeBookingRate(): Promise<number> {
  try {
    const result = await db.execute(sql`
      SELECT CAST(default_rate AS FLOAT) AS rate
      FROM fee_bands
      WHERE band_key = ${CONCIERGE_BOOKING_FEE_BAND_KEY}
        AND rate_type = 'percent'
        AND is_active = true
      LIMIT 1
    `);
    const row = result.rows?.[0] as { rate: number | null } | undefined;
    return Number(row?.rate ?? 0);
  } catch (err) {
    console.warn("[commission] Failed to load concierge booking rate — returning 0:", err);
    return 0;
  }
}

/**
 * 3.0.1b (strict): Same as getConciergeBookingRate but THROWS if the
 * band is missing, inactive, or has a zero/null rate.
 *
 * Returns the facilitation fee RATE (fraction, e.g. 0.05 = 5 %). Callers
 * must multiply by the item price: fee = itemPrice * rate.
 *
 * Call this at checkout when the cart contains booking_concierge items — a
 * misconfigured prod DB (e.g. migration 066 not yet applied) must fail loudly
 * rather than silently charging $0 for the facilitation fee.
 *
 * On a fresh prod DB, run `npm run migrate:bootstrap` then `npm start` to
 * apply migrations 064–066 (expert_concierge_booking band + percent conversion).
 */
export async function requireConciergeBookingRate(): Promise<number> {
  const result = await db.execute(sql`
    SELECT CAST(default_rate AS FLOAT) AS rate
    FROM fee_bands
      WHERE band_key = ${CONCIERGE_BOOKING_FEE_BAND_KEY}
      AND rate_type = 'percent'
      AND is_active = true
    LIMIT 1
  `);
  const row = result.rows?.[0] as { rate: number | null } | undefined;
  const rate = Number(row?.rate ?? 0);
  if (!row || rate <= 0) {
    throw new Error(
      "Booking Concierge fee band not configured — " +
      "expert_concierge_booking must be active with rate_type='percent' and default_rate > 0. " +
      "Run `npm run migrate:bootstrap` then `npm start` to apply migrations 064–066.",
    );
  }
  return rate;
}

/**
 * Locked Decision 51 (ledger `2026-09-18-concierge-fee-cap-split`, migration 311): the per-booking
 * DOLLAR ceiling the admin panel already edits on `expert_concierge_booking.max_amount` — until
 * this lane nothing applied it. Null means the band carries no cap today (a real, admin-settable
 * state up to the moment `max_amount` is required — see `requiresMaxAmount` on this band's
 * manifest entry, which refuses CLEARING the cap once set, not the absence of one it was never
 * given). Never throws: a cap-read failure must not break a caller that only needs the RATE
 * (`getConciergeBookingRate` / `requireConciergeBookingRate` already fail loud on their own terms).
 */
export async function getConciergeBookingCap(): Promise<number | null> {
  try {
    const result = await db.execute(sql`
      SELECT CAST(max_amount AS FLOAT) AS max_amount
      FROM fee_bands
      WHERE band_key = ${CONCIERGE_BOOKING_FEE_BAND_KEY}
        AND is_active = true
      LIMIT 1
    `);
    const row = result.rows?.[0] as { max_amount: number | null } | undefined;
    return row?.max_amount == null ? null : Number(row.max_amount);
  } catch (err) {
    console.warn("[commission] Failed to load concierge booking cap — returning null (uncapped):", err);
    return null;
  }
}

/**
 * Locked Decision 51: the EXPERT'S SHARE of the Booking Concierge facilitation fee, minted at
 * completion (R6 posture, migration-142 precedent — `expert_review_expert_share`). Admin-editable
 * via `expert_concierge_booking_expert_share`; falls back to the documented default (0.75) when
 * the band is absent, inactive, non-percent or non-positive — a fee's safe failure mode, never a
 * blocked mint. PURE INPUTS: no expertId/listing parameter — this is the SAME platform-set rate
 * for every booking, never a per-expert override.
 */
export async function resolveConciergeExpertShareRate(): Promise<number> {
  const band = await getBand(CONCIERGE_BOOKING_EXPERT_SHARE_BAND);
  if (!band || band.rateType !== "percent" || !(band.rate > 0)) {
    return declaredFallbackValue(CONCIERGE_BOOKING_EXPERT_SHARE_BAND);
  }
  return band.rate;
}

/**
 * Ruling 25 (migration 174): EXPERIENCE_CART platform-take rate from fee_bands.
 * THROWS if the `experience_cart_checkout` band is missing/inactive/non-percent —
 * same fail-loud posture as requireConciergeBookingRate: a misconfigured DB must
 * surface immediately rather than silently displaying the wrong rate.
 * Callers pass the result to calculateCommission(..., { experienceCartRate }).
 */
export async function requireExperienceCartRate(): Promise<number> {
  const band = await getBand(EXPERIENCE_CART_BAND_KEY);
  if (!band || band.rateType !== "percent" || band.rate <= 0) {
    throw new Error(
      "Experience cart fee band not configured — " +
      `${EXPERIENCE_CART_BAND_KEY} must be active with rate_type='percent' and default_rate > 0. ` +
      "Run migrations to apply 174_seed_experience_cart_band.sql.",
    );
  }
  return band.rate;
}

async function getSetting(key: string): Promise<string | null> {
  try {
    const result = await db.execute(sql`
      SELECT setting_value FROM platform_settings
      WHERE setting_key = ${key}
      LIMIT 1
    `);
    const row = result.rows?.[0] as { setting_value: string | null } | undefined;
    return row?.setting_value ?? null;
  } catch (err) {
    console.warn("[commission] Failed to load commission setting — returning null:", err);
    return null;
  }
}

/**
 * FEE-2 Phase 2: insurance config relocated from booking_fee_configs to platform_settings
 * (migration 124). booking_fee_configs is retained for its other 7 readers (transport
 * commission, startup seed, tip commission, etc.); only this read path was migrated.
 *
 * Reads three keys: insurance_enabled, insurance_rate_percent, insurance_applies_to.
 * Falls back to noInsurance if the keys are absent or unreadable — identical to the
 * old reader's behaviour when no active booking_fee_configs row existed for a category.
 *
 * INTERIM: platform_settings is the interim home. When FEE-2 Phase 1 ships the
 * admin-validated insurance_tier, update this function and write the boolean-vs-tier
 * precedence rule in CLAUDE.md §6 before both coexist.
 *
 * Category param retained for API compatibility; global settings apply to all categories.
 */
async function resolveInsuranceFromCategory(_category?: string | null) {
  try {
    const result = await db.execute(sql`
      SELECT setting_key, setting_value
      FROM platform_settings
      WHERE setting_key IN ('insurance_enabled', 'insurance_rate_percent', 'insurance_applies_to')
    `);
    if (!result.rows || result.rows.length === 0) return noInsurance;
    const map: Record<string, string> = {};
    for (const row of result.rows as any[]) {
      map[row.setting_key] = row.setting_value;
    }
    const enabled = map["insurance_enabled"] === "true";
    if (!enabled) return noInsurance;
    const rate = parseFloat(map["insurance_rate_percent"] ?? "0");
    let appliesTo: string[] = [];
    try { appliesTo = JSON.parse(map["insurance_applies_to"] ?? "[]"); } catch { /* keep [] */ }
    if (!Array.isArray(appliesTo)) appliesTo = [];
    return {
      insuranceEnabled: true,
      insuranceRatePercent: isFinite(rate) ? rate : 0,
      insuranceAppliesTo: appliesTo,
    };
  } catch (err) {
    console.warn("[commission] Failed to load insurance configuration — returning no-insurance defaults:", err);
    return noInsurance;
  }
}

/**
 * Resolve commission rates for a transaction.
 * Accepts a bare category string (backward-compatible) or a ResolveOptions object.
 *
 * expertShareRate + platformFeeRate always sum to 1.
 */
/**
 * FE-2 ruling 4: a rate cohort applies to an expert's PLANNING fees. A provider line, a tip and the
 * flat Booking Concierge fee are not planning fees, so the cohort never prices them.
 */
export function cohortAppliesToLine(opts: { source?: string | null; category?: string | null }): boolean {
  if (opts.source === "provider" || opts.source === "ai" || opts.source === "affiliate") return false;
  if (opts.category === "provider_commission_percent") return false;
  if (opts.category === "tip" || opts.category === CONCIERGE_BOOKING_CONCERN) return false;
  return true;
}

export async function resolveCommissionRates(
  categoryOrOptions?: string | null | ResolveOptions,
): Promise<CommissionRates> {
  let category: string | null | undefined;
  let source: ResolveOptions["source"];
  let revenueType: string | null | undefined;
  let expertId: string | null | undefined;

  if (typeof categoryOrOptions === "object" && categoryOrOptions !== null) {
    category = categoryOrOptions.category;
    source = categoryOrOptions.source;
    revenueType = categoryOrOptions.revenueType;
    expertId = categoryOrOptions.expertId;
    // `categoryOrOptions.providerId` is deliberately NOT read: it selects no band
    // (see its doc on ResolveOptions). Destructuring it into an unused local would
    // read as a live input.
  } else {
    category = categoryOrOptions;
  }

  // Tier 1 — AI-sourced (constant; no band seeded yet)
  if (source === "ai") {
    return { expertShareRate: 0, platformFeeRate: AI_PLATFORM_FEE, ...noInsurance };
  }

  // Tier 2 — Affiliate: admin-editable band (migration 143), falls back to the code constants
  // when the band is absent/inactive/non-percent (the coordination-floor safe-failure posture, §8).
  // (Per-partner affiliate:<partner> bands remain a separate, still-dormant Phase-2 concern — that's
  // the partner's own commission %, not this internal platform/expert split.)
  if (source === "affiliate" || revenueType === "affiliate_commission") {
    const band = await getBand(AFFILIATE_STANDARD_BAND);
    if (band && band.rateType === "percent") {
      return buildRatesFromBand(band.rate, noInsurance);
    }
    return {
      expertShareRate: AFFILIATE_EXPERT_SHARE, // fee-literal-ok: documented fallback when the band is absent/inactive
      platformFeeRate: AFFILIATE_PLATFORM_FEE, // fee-literal-ok: documented fallback when the band is absent/inactive
      ...noInsurance,
    };
  }

  // Tier 3 — Per-expert override (EXP-OVR). Override always wins. FE-1 (a): the platform-fee column
  // wins over the deprecated expert-share column — the ONE rule is `resolveCommissionOverride`.
  if (expertId) {
    try {
      const [row] = await db
        .select({
          platformFee: users.commissionOverridePlatformFeePercent,
          expertShare: users.commissionOverrideExpertSharePercent,
          rateCohort: users.rateCohort,
        })
        .from(users)
        .where(eq(users.id, expertId))
        .limit(1);
      const override = resolveCommissionOverride(
        row ? { platformFeePercent: row.platformFee, expertSharePercent: row.expertShare } : null,
      );
      if (override) {
        const insuranceFields = await resolveInsuranceFromCategory(category);
        return {
          expertShareRate: override.earnerShareRate,
          platformFeeRate: override.platformRate,
          ...insuranceFields,
        };
      }
      // Tier 3b — FE-2 rate cohort (ledger 2026-10-16-fe2-beta-cohort). An expert in a cohort pays
      // the cohort's band on planning fees (ruling 4): not on a provider line, a tip or the flat
      // Booking Concierge fee, and Ready-Made sales never reach this resolver. A cohort past its
      // end date, or whose band is unusable, gives null and the ordinary band lookup below applies.
      if (row?.rateCohort && cohortAppliesToLine({ source, category })) {
        const cohortBand = await resolveCohortBandRate(row.rateCohort);
        if (cohortBand) {
          const insuranceFields = await resolveInsuranceFromCategory(category);
          return buildRatesFromBand(cohortBand.rate, insuranceFields);
        }
      }
    } catch {
      // fall through to band lookup
    }
  }

  // Tier 4 / 5 — fee_bands band lookup.
  // A missing policy is the beta period. default_commission_band_key is the tiered path's
  // last stop only; under beta_flat, decideBandKey ignores it and names the beta band.
  const policy = (await getSetting("active_provider_commission_policy")) ?? "beta_flat";
  const defaultBandKey = (await getSetting("default_commission_band_key")) ?? "expert_standard";

  // Provider lines follow providerCommissionBandKey (ledger 2026-10-02-beta-rollout-fees).
  // The authoritative charge path is resolveProviderRate, which reads the same policy.
  // This legacy helper stays for callers that have not moved onto that resolver.
  const bandKey = decideBandKey(
    { source, category, categoryCommissionBand: null /* tiered lookup wires in 1C */ },
    policy,
    defaultBandKey,
  );

  const band = await getBand(bandKey);
  // Only a PERCENT band expresses a splittable platform-take fraction. A FLAT
  // fee-amount band (e.g. expert_concierge_booking) stores DOLLARS, not
  // a fraction — it is the fee AMOUNT and must never be built into a split here.
  // If the resolved band is flat (or missing), fall through to the split
  // backstop; the Booking Concierge fee's 75/25 split rides expert_standard,
  // applied separately in Phase 3.4.
  if (band !== null && band.rateType === "percent") {
    const insuranceFields = await resolveInsuranceFromCategory(category);
    return buildRatesFromBand(band.rate, insuranceFields);
  }

  // Fail loud — a missing or flat band means the DB is misconfigured.
  // A silent fallback to expert_standard would bill at the wrong rate (75/25)
  // for any category whose band is absent, masking the misconfiguration in
  // production. An explicit throw surfaces the problem immediately so it can
  // be fixed (apply migration 087 or whichever migration seeds the missing band)
  // rather than silently charging the wrong commission.
  throw new Error(
    `commission band missing: bandKey=${bandKey}, source=${source || "null"}, ` +
    `category=${category || "null"}. Ensure migrations are applied and the band is active.`,
  );
}
