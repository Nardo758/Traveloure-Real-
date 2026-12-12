/**
 * L2-1 (AUDIT-BACKOFFICE-OPS.md batch L2): SUSPENSION STOPPED THE PERSON, NOT THEIR INVENTORY.
 *
 * Suspension was already a real lockout for the account itself: every login path refuses with 403,
 * `isAuthenticated` re-reads the column on every request so a live session dies on the next one,
 * and the admin blanket guard logs the session out. All of that is proven end to end by
 * `server/__tests__/user-suspension.db.test.ts`.
 *
 * What none of it touched was the suspended earner's LISTINGS. `isSuspended` appeared zero times in
 * the checkout claim, in search, in the expert listing, in payout routability and in the public
 * listing and availability readers, so a suspended earner's services stayed discoverable and
 * bookable, travelers were charged for them, and the earnings accrued to an account that could not
 * sign in to deliver the work. The person was locked out; their shopfront was not.
 *
 * This module is the ONE answer to "may this account still trade" (section 18 rule 1), in the two
 * shapes the call sites need: a SQL fragment for the read paths that filter in the database, and a
 * value test for the handful of places holding a loaded row. It deliberately mirrors
 * `testAccountSql` and `seedEmailSql` in expert-routability.ts, which are the same idea for a
 * different exclusion.
 *
 * STATED SCOPE, because the line matters. This is about taking NEW work: appearing on a public
 * surface, being claimed at checkout, being routed a lead, being paid out. It says nothing about
 * bookings a suspended earner already holds, and nothing here cancels or refunds one. Deciding
 * what happens to work in flight when an account is suspended is a separate ruling nobody has
 * made, and a predicate that quietly voided live bookings would be making it.
 *
 * `is_suspended` is `NOT NULL DEFAULT false` (shared/models/auth.ts), so there is no third state to
 * reason about and no COALESCE here is load-bearing; it is written anyway so a row read through a
 * LEFT JOIN that found no user cannot read as "not suspended" by accident.
 */
import { sql, type SQL } from "drizzle-orm";

/** TRUE when the account behind this owner column may still take new work. */
export function notSuspendedOwnerSql(ownerUserIdColumn: SQL | { getSQL(): SQL }): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM users su
     WHERE su.id = ${ownerUserIdColumn}
       AND COALESCE(su.is_suspended, false) = true
  )`;
}

/**
 * The same test against an aliased `users` row already in the caller's query, for a selector that
 * has joined the table itself (the expert scorer's `u`). Takes the alias as a fragment so the
 * caller names it, rather than this module guessing it.
 */
export function notSuspendedSql(suspendedColumn: SQL | { getSQL(): SQL }): SQL {
  return sql`COALESCE(${suspendedColumn}, false) = false`;
}

/** The value form, for a caller holding a loaded user row. */
export function accountIsSuspended(user: { isSuspended?: boolean | null } | null | undefined): boolean {
  return user?.isSuspended === true;
}

/**
 * Thrown by the checkout claim when the listing's owner is suspended. Its own error type rather
 * than the away error's, because the two are different facts and the traveler is told different
 * things: away is temporary and dated, suspension is neither, and saying "away until" about a
 * suspended account would be inventing a return date (section 13).
 */
export class ProviderSuspendedError extends Error {
  constructor() {
    super("This listing is not available for booking right now.");
    this.name = "ProviderSuspendedError";
  }
}

export const ACCOUNT_STANDING_COPY = {
  /** Said to a TRAVELER. It never discloses that the owner's account was suspended: that is the
   *  owner's business, and a traveler cannot act on it. */
  listingUnavailable: "This listing is not available for booking right now.",
} as const;
