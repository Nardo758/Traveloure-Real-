/**
 * Which earnings ledger an earner's money belongs in. The ONE rule (section 18 rule 1).
 *
 * There are two ledgers, `provider_earnings` and `expert_earnings`, and a person's earnings belong
 * in exactly one of them: the one their stored role names. Before this module nothing stated that,
 * and the completion mint wrote the same dollar into BOTH tables for the same user id, with the
 * comment "provider may be an expert" as its whole reasoning. The role vocabulary is the authority
 * (shared/roles.ts), which is why this delegates to it and restates no role list: the same file
 * records that a hand-written role list once sent every provider-owned booking through the expert
 * commission split.
 *
 * A ROLE THIS CANNOT PLACE RETURNS null, AND null IS AN ANSWER, NOT A DEFAULT (section 13). A
 * listing can be owned by an account that is not an earner at all (the platform Booking Concierge
 * account, a staff-owned or legacy row), and a caller must decide what to do about that in the
 * open and say so, rather than receive a guessed ledger from here.
 */
import { isExpertRole, isProviderRole } from "./roles";

export type EarnerLedger = "expert" | "provider";

/**
 * The ledger a stored `users.role` earns into, or null when the role is not an earner role.
 * Provider is tested first only because the two sets are disjoint and the order cannot matter;
 * it is not a precedence rule.
 */
export function earnerLedgerForRole(role: string | null | undefined): EarnerLedger | null {
  if (isProviderRole(role)) return "provider";
  if (isExpertRole(role)) return "expert";
  return null;
}

/**
 * True when a caller named a ledger the recipient's own role does not place them in. An
 * unplaceable role (null above) is NOT a mismatch: it is an unknown, and refusing it here would
 * read as "this person earns in the other ledger", which is not what was found.
 */
export function earnerLedgerMismatch(role: string | null | undefined, named: EarnerLedger): boolean {
  const actual = earnerLedgerForRole(role);
  return actual !== null && actual !== named;
}

export interface MintLedgerChoice {
  /** The one ledger the completion mint writes to. Never both. */
  ledger: EarnerLedger;
  /** False when the role placed the owner in neither ledger and the fallback below was taken. */
  placedByRole: boolean;
  /** Appended to the minted row's description when the fallback was taken; empty otherwise. */
  basis: string;
}

/**
 * The completion mint's ledger decision, as a pure rule so it can be proven without a database.
 *
 * An unplaceable role falls back to the PROVIDER ledger and says so on the row. That table is
 * where this booking's own `provider_earnings` figure and the listing's `total_revenue` already
 * live, so it is the one place the money is already described. The fallback is named on the row
 * rather than guessed silently, and it is deliberately not a refusal: refusing would roll back the
 * booking's completion flip over a listing that is otherwise fine.
 */
export function mintLedgerForRole(role: string | null | undefined): MintLedgerChoice {
  const placed = earnerLedgerForRole(role);
  if (placed !== null) return { ledger: placed, placedByRole: true, basis: "" };
  return { ledger: "provider", placedByRole: false, basis: EARNER_LEDGER_COPY.unplaceableMintBasis };
}

export const EARNER_LEDGER_COPY = {
  /** A payout asked for in the wrong ledger. Names both sides, because an admin can act on that. */
  mismatch: "This account earns in the other ledger, so a payout cannot be created in the one named.",
  /** The recipient has no earner role at all. */
  notAnEarner: "This account has no earner role, so it has no earnings ledger.",
  /** Stamped on a minted row whose owner's role could not place it. Never silent. */
  unplaceableMintBasis: " (ledger not placed by role: minted to the provider ledger, which carries this booking's own provider earnings figure and listing revenue)",
} as const;
