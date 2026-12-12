/**
 * THE 48-HOUR CLOCK ON A PAID BOOKING NOBODY ANSWERED (B1-2; Leon's ruling, Dec 12 2026).
 *
 * A paid, `pending` booking outside the concierge lane had NO clock at all: the traveler's money
 * was captured, the earner never answered, and nothing on the platform noticed. Batch 7 counted
 * them and declined none, because the window is a money decision - auto-declining a paid booking
 * refunds a captured charge, and R766/R791/R796 settle the CONCIERGE window in detail, down to
 * there being no code default for it. Widening that to every booking kind would have been taking a
 * decision in their name.
 *
 * Leon has now made it: 48 HOURS. So this window is a RULED value, not an invented default, which
 * is why it is written down here with the ruling beside it rather than left to an env var the way
 * `CONCIERGE_ACCEPT_HOURS` is. The env var below is an operations override, not the authority.
 *
 * The refund and the traveler notice are the EXISTING owner-decline path's
 * (`applyOwnerDecline`) - the same keys, the same `booking_cancelled` notification, no new copy
 * and no second refund rail (CLAUDE.md 18 rule 1).
 */

/** Leon's ruled window, in hours. A paid pending non-concierge booking older than this declines. */
export const UNANSWERED_PAID_ACCEPT_HOURS = 48;

/**
 * The window in force: the ruling, or an operations override.
 *
 * An override that is not a positive number is IGNORED in favour of the ruling, never treated as
 * zero and never as "disabled": a malformed env var must not silently switch off a clock the
 * decision-maker ruled on, and it must not decline everything either.
 */
export function unansweredPaidAcceptHours(env: { UNANSWERED_PAID_ACCEPT_HOURS?: string } = {}): number {
  const raw = env.UNANSWERED_PAID_ACCEPT_HOURS;
  if (raw == null || raw.trim() === "") return UNANSWERED_PAID_ACCEPT_HOURS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return UNANSWERED_PAID_ACCEPT_HOURS;
  return n;
}

/** The instant a booking must have been created BEFORE to be past the window. */
export function unansweredPaidCutoff(now: Date, hours = UNANSWERED_PAID_ACCEPT_HOURS): Date {
  return new Date(now.getTime() - hours * 3_600_000);
}

export interface UnansweredCandidate {
  status?: string | null;
  /** `provider_services.service_type`. The concierge lane has its own window and is excluded. */
  serviceType?: string | null;
  /** Whether `booking_details.paidCharge` is present: the one definition of a payment on record. */
  hasPaidCharge?: boolean | null;
  createdAt?: Date | string | null;
}

/**
 * Is this booking one the 48-hour clock declines?
 *
 * All four facts have to hold, and each absence is a reason NOT to act:
 *   * `pending` - any other status has been answered, or is already terminal.
 *   * NOT concierge - that lane has its own ruled window and its own job arm.
 *   * a payment on record - an UNPAID pending request has no captured money to return, so there is
 *     nothing for this clock to protect and declining it would just delete someone's request.
 *   * created strictly BEFORE the cutoff - at exactly the window it is untouched, because "48
 *     hours" is the point at which it becomes eligible, not a boundary to round across.
 *
 * An unreadable `createdAt` is never past the window: a booking whose age cannot be established is
 * not auto-declined on a guess (CLAUDE.md 13).
 */
export function isUnansweredPaidBooking(
  booking: UnansweredCandidate | null | undefined,
  now: Date,
  hours = UNANSWERED_PAID_ACCEPT_HOURS,
): boolean {
  if (!booking) return false;
  if (booking.status !== "pending") return false;
  if ((booking.serviceType ?? "") === "concierge") return false;
  if (!booking.hasPaidCharge) return false;
  if (!booking.createdAt) return false;
  const created = booking.createdAt instanceof Date ? booking.createdAt : new Date(booking.createdAt);
  if (Number.isNaN(created.getTime())) return false;
  return created.getTime() < unansweredPaidCutoff(now, hours).getTime();
}

/** How long a booking has been waiting, in whole hours. Null when its age cannot be read. */
export function unansweredWaitHours(createdAt: Date | string | null | undefined, now: Date): number | null {
  if (!createdAt) return null;
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return Math.floor((now.getTime() - created.getTime()) / 3_600_000);
}

export const UNANSWERED_ACCEPT_COPY = {
  /** The job's own log line. The traveler's notice is the decline path's existing one. */
  declined: "declined after 48 hours with no answer from the earner",
} as const;
