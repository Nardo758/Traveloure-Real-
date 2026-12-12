/**
 * The cross-ledger spend guard, and the one read that places an earner.
 *
 * `shared/earner-ledger.ts` holds the pure rule. This holds the two things that need the database:
 * reading a recipient's stored role, and the SQL predicate that keeps one booking from being paid
 * out of both ledgers.
 *
 * WHY THE PREDICATE EXISTS AT ALL. Every reservation and paid-out flip is already a single-table
 * atomic conditional UPDATE, so within one ledger a row is claimed once. What was unguarded was
 * ACROSS the two: the completion mint wrote one booking's earning into both tables, so the same
 * dollar could be reserved in one and paid out of the other, each flip passing its own guard. The
 * mint no longer does that, but the rows it already wrote are still there, and nothing in this
 * lane rewrites history (no database write outside the request that asks for it). So the payout
 * path refuses to pay an earning whose twin in the other ledger is already spoken for.
 *
 * SETTLED means paid out, or reserved to a payout (`payout_id IS NOT NULL`). A reservation is a
 * claim on money that a Stripe call may already be relying on, so it counts: this is the same
 * reasoning the in-ledger claim uses when it treats a reserved row as unavailable.
 *
 * NEGATIVE SPACE (section 18d): it joins a booking's two rows by the booking id that the mint
 * writes into `provider_earnings.source_id` and `expert_earnings.reference_id`. An earning of
 * another kind (a ready-made author credit, an affiliate commission, a tip, an adjustment) has no
 * twin by construction and is never filtered. It does not repair the duplicate rows already in the
 * tables; it stops them being spent twice, and a payout that falls short because of one is reported
 * as a shortfall by the caller rather than quietly topped up from another booking.
 */
import { sql } from "drizzle-orm";
import { expertEarnings, providerEarnings, users } from "@shared/schema";
import { earnerLedgerForRole, type EarnerLedger } from "@shared/earner-ledger";

/** The booking-mint identity in each ledger, stated once so the two halves below cannot drift. */
const BOOKING_SOURCE_TYPE = "booking";
const BOOKING_REFERENCE_TYPE = "service_booking";

/**
 * A predicate for the candidate query of `ledger`: true for an earning whose same-booking twin in
 * the OTHER ledger is not already settled. A row that is not a booking mint passes unconditionally.
 */
export function crossLedgerUnspentSql(ledger: EarnerLedger, ownerId: string) {
  if (ledger === "provider") {
    return sql`(
      ${providerEarnings.sourceType} is distinct from ${BOOKING_SOURCE_TYPE}
      or ${providerEarnings.sourceId} is null
      or not exists (
        select 1 from ${expertEarnings}
        where ${expertEarnings.expertId} = ${ownerId}
          and ${expertEarnings.referenceType} = ${BOOKING_REFERENCE_TYPE}
          and ${expertEarnings.referenceId} = ${providerEarnings.sourceId}
          and (${expertEarnings.status} = 'paid_out' or ${expertEarnings.payoutId} is not null)
      )
    )`;
  }
  return sql`(
    ${expertEarnings.referenceType} is distinct from ${BOOKING_REFERENCE_TYPE}
    or ${expertEarnings.referenceId} is null
    or not exists (
      select 1 from ${providerEarnings}
      where ${providerEarnings.providerId} = ${ownerId}
        and ${providerEarnings.sourceType} = ${BOOKING_SOURCE_TYPE}
        and ${providerEarnings.sourceId} = ${expertEarnings.referenceId}
        and (${providerEarnings.status} = 'paid_out' or ${providerEarnings.payoutId} is not null)
    )
  )`;
}

/**
 * The ledger a user earns into, read from their stored role. `null` means the role places them in
 * neither, which is a finding and not a default (see shared/earner-ledger.ts).
 *
 * `reader` is the executor to read through, so a caller already inside a transaction reads its own
 * uncommitted view rather than opening a second connection mid-flip.
 */
export async function readEarnerLedger(
  reader: { select: any },
  userId: string,
): Promise<{ role: string | null; ledger: EarnerLedger | null }> {
  const [row] = await reader
    .select({ role: users.role })
    .from(users)
    .where(sql`${users.id} = ${userId}`)
    .limit(1);
  const role = (row?.role as string | null | undefined) ?? null;
  return { role, ledger: earnerLedgerForRole(role) };
}
