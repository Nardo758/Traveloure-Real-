/**
 * Stripe reconciliation drift-alert suppression (migration 453).
 *
 * A suppression is an OPERATOR ADJUDICATION, never a fact change: `reconciliation_exceptions` stays
 * append-only and this module only decides what the daily admin digest is allowed to say.
 *
 *   - a suppressed row is skipped in the digest payload;
 *   - if nothing unsuppressed is left, NO notification is written at all;
 *   - real lingering drift still alerts on every pass (its row has no suppression).
 */
/** The fields the digest payload names; the job's own exception shape satisfies it structurally. */
export interface DigestExceptionLike {
  [key: string]: unknown;
  kind?: unknown;
  rail?: unknown;
  bookingId?: unknown;
  paymentIntentId?: unknown;
  chargeId?: unknown;
  actualAmount?: unknown;
}

/** The exceptions the digest may speak about: everything except the operator-suppressed ones. */
export function filterUnsuppressed<T extends { [key: string]: unknown }>(rows: readonly T[], suppressedIds: Iterable<string>): T[] {
  const suppressed = new Set(suppressedIds);
  return rows.filter((row) => !suppressed.has(String((row as any).id)));
}

/**
 * The digest's message + payload, or NULL when every exception is suppressed.
 * Pure: the job feeds it the rows and its own newCount.
 */
export function reconciliationDigest(
  rows: readonly DigestExceptionLike[],
  newCount: number,
): { message: string; reason: string } | null {
  if (rows.length === 0) return null;
  return {
    message:
      `${rows.length} payment/booking drift exception(s) detected (${newCount} newly recorded) — ` +
      `see GET /api/admin/reconciliation/exceptions`,
    reason: JSON.stringify(
      rows.map((e) => ({
        type: e.kind,
        rail: e.rail,
        bookingId: e.bookingId ?? undefined,
        paymentIntentId: e.paymentIntentId ?? undefined,
        chargeId: e.chargeId ?? undefined,
        amount: e.actualAmount ?? undefined,
      })),
    ),
  };
}
