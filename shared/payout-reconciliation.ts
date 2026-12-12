/**
 * M2-2 (AUDIT-BACKOFFICE-OPS.md batch M2): what a stuck payout MEANS, as a pure rule.
 *
 * `server/jobs/stripeReconciliation.ts` owns the reads; this owns the verdict. It is pure so the
 * whole matrix (transfer present, transfer absent, amounts agreeing, amounts disagreeing) can be
 * proven with no database, no Stripe key and no network, which is the same reason the optimizer's
 * run authorization and the mint's ledger choice are pure rules in their own modules.
 *
 * DETECT, DON'T REPAIR. Nothing here returns an instruction to write anything. The verdict carries
 * the kind, the severity, the dedupe identity and the evidence an operator needs to finish the
 * payout by hand through the existing mark-paid path. Completing a confirmed transfer
 * automatically is a money write, and the reconciliation job's own ruling forbids it without
 * ratification.
 */
import type { ReconciliationExceptionKind } from "./reconciliation-kinds";

/** A payout younger than this has simply not settled yet, and is not drift. */
export const STUCK_PAYOUT_HOURS = 2;

/**
 * Cents either side of which a transfer and its payout row are treated as the same money.
 *
 * Stated and compared in the SMALLEST CURRENCY UNIT, not in dollars. The first draft of this rule
 * compared `transfer.amount / 100` against the dollar figure with a 0.01 tolerance, and a transfer
 * exactly one cent out fell on the wrong side of it: `120.01 - 120` is not 0.01 in binary floating
 * point. Integer cents have no such edge, and the money path already has three rounding idioms
 * (M4-3) without this adding a fourth.
 */
export const PAYOUT_AMOUNT_TOLERANCE_CENTS = 1;

export interface StuckPayoutRow {
  payoutId: string;
  /** Which ledger the payout belongs to, so one id space cannot shadow the other. */
  ledger: "expert" | "provider";
  ownerId: string;
  /** Dollars, as the payout row stores them. */
  amountDollars: number;
  /** The transfer reference already on the row, if any. */
  transferRefOnRow?: string | null;
  /** When the payout entered processing, for the operator reading the row. */
  parkedSince?: string | Date | null;
}

export interface StuckPayoutTransfer {
  id: string;
  /** The smallest currency unit, as Stripe reports it. */
  amount: number;
  currency?: string | null;
}

export interface StuckPayoutVerdict {
  kind: ReconciliationExceptionKind;
  severity: "critical" | "warning";
  dedupeKey: string;
  expectedAmount: number;
  actualAmount: number | null;
  currency: string | null;
  amountsAgree: boolean | null;
  details: Record<string, unknown>;
}

/**
 * Whether a transfer's amount and a payout row's amount are the same money. Stripe reports the
 * smallest currency unit; the payout row is in dollars. Both are brought to integer cents before
 * they are compared, for the reason stated on the tolerance above.
 */
export function transferAmountAgrees(transferAmountMinor: number, payoutAmountDollars: number): boolean {
  const rowCents = Math.round(payoutAmountDollars * 100);
  return Math.abs(Math.round(transferAmountMinor) - rowCents) <= PAYOUT_AMOUNT_TOLERANCE_CENTS;
}

/** True when a payout that entered processing at `parkedAt` is stale enough to be drift. */
export function payoutIsStuck(parkedAt: Date | null | undefined, now: Date): boolean {
  // No timestamp at all is INCLUDED, not skipped: a payout processing with no stamp is itself a
  // thing to look at, and skipping it would hide the least explicable case (section 13).
  if (!parkedAt) return true;
  return now.getTime() - parkedAt.getTime() >= STUCK_PAYOUT_HOURS * 60 * 60 * 1000;
}

/**
 * The verdict on one stuck payout. `transfer` is the Stripe transfer whose `metadata.payoutId`
 * names this payout, or null when the scanned window held none.
 */
export function classifyStuckPayout(
  row: StuckPayoutRow,
  transfer: StuckPayoutTransfer | null,
): StuckPayoutVerdict {
  const parkedSince =
    row.parkedSince instanceof Date ? row.parkedSince.toISOString() : row.parkedSince ?? null;
  const shared = {
    payoutId: row.payoutId,
    ledger: row.ledger,
    ownerId: row.ownerId,
    transferRefOnRow: row.transferRefOnRow ?? null,
    parkedSince,
  };

  if (transfer) {
    const amountsAgree = transferAmountAgrees(transfer.amount, row.amountDollars);
    return {
      kind: "payout_processing_transfer_found",
      // Real money left the platform and no row says so.
      severity: "critical",
      dedupeKey: `payout:payout_processing_transfer_found:${row.ledger}:${row.payoutId}`,
      expectedAmount: row.amountDollars,
      actualAmount: transfer.amount / 100,
      currency: transfer.currency ?? null,
      amountsAgree,
      details: {
        ...shared,
        transferId: transfer.id,
        amountsAgree,
        explanation:
          "Stripe holds a transfer for this payout and the payout row is still processing, so the " +
          "money left the platform and the database never recorded it. The earnings this payout " +
          "reserved are still reserved and the earner has not been told. Finish it through the " +
          "existing mark-paid path using the transfer id recorded here; the job moves no money." +
          (amountsAgree
            ? ""
            : " The transfer amount and the payout amount DISAGREE - read both before acting."),
      },
    };
  }

  return {
    kind: "payout_processing_no_transfer",
    // Nothing was taken from anyone; the honest repair is a money write the job does not make.
    severity: "warning",
    dedupeKey: `payout:payout_processing_no_transfer:${row.ledger}:${row.payoutId}`,
    expectedAmount: row.amountDollars,
    actualAmount: null,
    currency: null,
    amountsAgree: null,
    details: {
      ...shared,
      explanation:
        "This payout has been processing past the staleness window and NO transfer in the scanned " +
        "window carries its id, so on the evidence available the money did not move. Its reserved " +
        "earnings are unavailable to any other payout while the reservation stands, so the earner " +
        "cannot be paid at all. Returning the claim to pending and releasing the reservation is a " +
        "money-state write the job does not make.",
    },
  };
}
