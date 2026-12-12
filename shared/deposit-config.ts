/**
 * WHEN A DEPOSIT CONFIG IS ACTUALLY A DEPOSIT (P0-10).
 *
 * `resolveDepositPlan` is right to return null for a config it cannot read: an unset type, a
 * percentage outside 1..100 or a flat amount of zero is not a deposit, and guessing one would be
 * inventing a charge (CLAUDE.md 13). The defect was one layer out, on the WRITE.
 *
 * "Take a deposit for this listing" is a checkbox; the type is a separate Select. A provider could
 * tick the box, leave the Select alone, press Save, and be told the listing was saved - because
 * `depositType: null` is admissible on the schema. The row then said deposits were ON while every
 * checkout collected the full price. Nothing was wrong at checkout; the listing had been allowed to
 * record an intention it could not carry out.
 *
 * So the coherence of the SET is checked where the set is written, and the surface reads the same
 * rule so it can say which answer is missing before the provider presses Save (CLAUDE.md 18 rule 1 -
 * a client that restates this would drift from the writer the day a type is added).
 */

export type DepositConfigProblem = "type_missing" | "percentage_missing" | "flat_missing";

export interface DepositConfigInput {
  depositEnabled?: boolean | null;
  depositType?: string | null;
  depositPercentage?: number | string | null;
  depositFlatAmount?: number | string | null;
}

/**
 * What is missing from an ENABLED deposit, or null when the config is one a checkout can read.
 *
 * A deposit that is OFF is always coherent: the other three fields mean nothing then, and this
 * never asks for them. The bounds are deliberately the SAME ones `resolveDepositPlan` applies, so
 * a config this accepts is one that rail can actually derive an amount from - a looser check here
 * would re-open the hole with extra steps.
 */
export function depositConfigProblem(config: DepositConfigInput | null | undefined): DepositConfigProblem | null {
  if (!config?.depositEnabled) return null;
  const type = config.depositType ?? null;
  if (type === "percentage") {
    const pct = Number(config.depositPercentage);
    return Number.isFinite(pct) && Number.isInteger(pct) && pct >= 1 && pct <= 100 ? null : "percentage_missing";
  }
  if (type === "flat") {
    const flat = Number(config.depositFlatAmount);
    return Number.isFinite(flat) && flat > 0 ? null : "flat_missing";
  }
  return "type_missing";
}

export function depositConfigComplete(config: DepositConfigInput | null | undefined): boolean {
  return depositConfigProblem(config) === null;
}

export const DEPOSIT_CONFIG_COPY: Record<DepositConfigProblem, string> = {
  type_missing: "Choose whether the deposit is a percentage or a flat amount, or turn the deposit off.",
  percentage_missing: "Enter the deposit percentage, from 1 to 100.",
  flat_missing: "Enter the deposit amount, above zero.",
};

/** The refusal code the write rails answer with, so a client can map it back to the sentence. */
export const DEPOSIT_CONFIG_REFUSAL = "deposit_config_incomplete";
