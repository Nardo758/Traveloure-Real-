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
 * The digest's real filter: suppressions are keyed on `dedupe_key`, the identity the scan's exception
 * objects actually carry (`ReconciliationException.dedupeKey`, no id). Real drift has no matching key
 * and still alerts on every pass.
 */
export function filterUnsuppressedByKeys<T extends { dedupeKey?: unknown }>(
  rows: readonly T[],
  suppressedKeys: Iterable<string>,
): T[] {
  const suppressed = new Set(suppressedKeys);
  return rows.filter((row) => !suppressed.has(String(row.dedupeKey ?? "")));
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

/**
 * The write paths behind the admin routes, in ONE place so the routes and the DB test run the same
 * code: a suppression is keyed on the exception's dedupe_key and the audit row names the actor.
 */
import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { reconciliationExceptionSuppressions, reconciliationExceptions } from "@shared/schema";

export async function suppressExceptionForAdmin(input: {
  exceptionId: string;
  actorUserId: string;
  reason?: string | null;
  note?: string | null;
}): Promise<{ ok: true; suppression: unknown } | { ok: false; status: number; message: string }> {
  const rows = await db
    .select({ id: reconciliationExceptions.id, dedupeKey: reconciliationExceptions.dedupeKey })
    .from(reconciliationExceptions)
    .where(eq(reconciliationExceptions.id, input.exceptionId))
    .limit(1);
  const exception = rows[0];
  if (!exception) return { ok: false, status: 404, message: "Exception not found" };
  const inserted = await db
    .insert(reconciliationExceptionSuppressions)
    .values({
      exceptionId: exception.id,
      dedupeKey: exception.dedupeKey,
      reason: input.reason?.trim() || "known_test",
      note: input.note?.trim() || null,
      actorUserId: input.actorUserId,
    })
    .onConflictDoNothing({ target: reconciliationExceptionSuppressions.dedupeKey })
    .returning();
  return { ok: true, suppression: inserted[0] ?? null };
}

/** UNDO: deletes the suppression row for the exception's dedupe_key ONLY; the fact is untouched. */
export async function undoSuppressionForAdmin(input: {
  exceptionId: string;
}): Promise<{ ok: true; deleted: unknown } | { ok: false; status: number; message: string }> {
  const rows = await db
    .select({ dedupeKey: reconciliationExceptions.dedupeKey })
    .from(reconciliationExceptions)
    .where(eq(reconciliationExceptions.id, input.exceptionId))
    .limit(1);
  const exception = rows[0];
  if (!exception) return { ok: false, status: 404, message: "Exception not found" };
  const deleted = await db
    .delete(reconciliationExceptionSuppressions)
    .where(eq(reconciliationExceptionSuppressions.dedupeKey, exception.dedupeKey))
    .returning();
  if (deleted.length === 0) return { ok: false, status: 404, message: "No suppression to undo" };
  return { ok: true, deleted: deleted[0] };
}

/** The digest's suppression keys for a pass. */
export async function suppressedDedupeKeys(keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await db
    .select({ dedupeKey: reconciliationExceptionSuppressions.dedupeKey })
    .from(reconciliationExceptionSuppressions)
    .where(inArray(reconciliationExceptionSuppressions.dedupeKey, [...keys]));
  return rows.map((r) => r.dedupeKey);
}
