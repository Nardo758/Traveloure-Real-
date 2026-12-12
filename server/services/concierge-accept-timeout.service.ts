/**
 * An unaccepted concierge booking past CONCIERGE_ACCEPT_HOURS declines through the
 * existing owner-decline path. A captured charge is refunded with that path's
 * existing keys. The traveler notice is the decline path's existing
 * booking_cancelled notification. No new copy.
 *
 * The window is the env var and nothing else (CN-1 OPEN call E is Leon's): unset,
 * empty, 0 or not a positive number DISABLES the job. A pass then declines
 * nothing and logs one line. There is no default in code.
 *
 * The one runner is POST /internal/jobs/concierge-accept-timeout (JOB_CADENCE,
 * hourly). There is no in-process timer.
 */
import { sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { logger } from "../infrastructure/logger";
import { applyOwnerDecline } from "./booking-owner-decline.service";

/** The accept window in hours, or null when the job is disabled (unset, empty, 0 or invalid). */
export function conciergeAcceptHours(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.CONCIERGE_ACCEPT_HOURS;
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export async function runConciergeAcceptTimeout(
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<{
  scanned: number;
  declined: number;
  errors: number;
  disabled?: true;
  /**
   * B1-2: paid `pending` bookings OUTSIDE the concierge lane that are past the same window. The
   * platform had no count of these at all. Reported, never declined by this job: see the comment
   * at the count itself for why that decision is not this job's to take.
   */
  unansweredPaidNonConcierge?: number;
  /** How long the oldest of them has been waiting, or null when there are none. Never 0 for none. */
  oldestUnansweredHours?: number | null;
}> {
  const hours = conciergeAcceptHours(env);
  if (hours === null) {
    logger.info("[concierge-accept-timeout] CONCIERGE_ACCEPT_HOURS is not set to a positive number; job disabled, nothing declined");
    return { scanned: 0, declined: 0, errors: 0, disabled: true };
  }
  const cut = new Date(now.getTime() - hours * 3_600_000);
  const found = await db.execute(sql`
    SELECT sb.id
    FROM service_bookings sb
    JOIN provider_services ps ON ps.id = sb.service_id
    WHERE ps.service_type = 'concierge'
      AND sb.status = 'pending'
      AND sb.created_at < ${cut}
    ORDER BY sb.created_at ASC
    LIMIT 200
  `);
  let declined = 0;
  let errors = 0;
  for (const raw of (found.rows ?? []) as { id: string }[]) {
    try {
      const booking = await storage.getServiceBooking(raw.id);
      if (!booking || booking.status !== "pending") continue;
      const outcome = await applyOwnerDecline({
        booking,
        bookingId: booking.id,
        reason: null,
        actorUserId: booking.providerId ?? "",
        role: "provider",
      });
      if (outcome.status === 200) declined += 1;
      else errors += 1;
    } catch (err) {
      errors += 1;
      logger.error({ err, bookingId: raw.id }, "[concierge-accept-timeout] decline failed");
    }
  }

  // B1-2 (AUDIT-BACKOFFICE-OPS.md batch B1): THE SAME CLOCK, FOR EVERY OTHER PAID BOOKING, COUNTED
  // AND NOT ACTED ON.
  //
  // The scan above is scoped to `service_type = 'concierge'`, so a paid `pending` booking of any
  // other kind has no clock at all: the traveler's money is captured, the earner never answered,
  // and nothing on the platform notices. The audit also read the legacy `booking-expiry` sweep as
  // misdirected for querying `bookings`; it is not. That sweep OWNS the legacy table's rows
  // (CLAUDE.md section 17: a rail that stops taking new rows still owns every row it already
  // wrote), and the canonical table's `payment_pending` claims have their own TTL sweep
  // (`checkout-sweep`). The hole is narrower and more specific than it looked: PAID, PENDING, NOT
  // CONCIERGE.
  //
  // IT IS COUNTED HERE AND DECLINED NOWHERE, deliberately. Auto-declining a paid booking refunds a
  // captured charge, and the shape of that for non-concierge work is a money ruling the
  // decision-maker has not made: R766, R791 and R796 settle the concierge window in detail, down to
  // there being no code default for it, and widening an auto-refund to every booking kind off the
  // back of those rulings would be taking a decision in their name. So this pass says how much
  // money is sitting still and for how long, and leaves the decision where it belongs.
  //
  // The count rides the window that is already set, so it reports nothing until an operator has
  // chosen one, and it never queries unboundedly: same LIMIT shape as the scan above.
  let unansweredPaidNonConcierge = 0;
  let oldestUnansweredHours: number | null = null;
  try {
    const stalled = await db.execute(sql`
      SELECT sb.id, sb.created_at
      FROM service_bookings sb
      JOIN provider_services ps ON ps.id = sb.service_id
      WHERE COALESCE(ps.service_type, '') <> 'concierge'
        AND sb.status = 'pending'
        AND sb.created_at < ${cut}
        AND sb.booking_details -> 'paidCharge' IS NOT NULL
      ORDER BY sb.created_at ASC
      LIMIT 200
    `);
    const rows = (stalled.rows ?? []) as { id: string; created_at: string | Date }[];
    unansweredPaidNonConcierge = rows.length;
    if (rows.length > 0) {
      const oldest = new Date(rows[0].created_at);
      if (!Number.isNaN(oldest.getTime())) {
        oldestUnansweredHours = Math.floor((now.getTime() - oldest.getTime()) / 3_600_000);
      }
      logger.warn(
        {
          unansweredPaidNonConcierge,
          oldestUnansweredHours,
          windowHours: hours,
          sample: rows.slice(0, 10).map((r) => r.id),
        },
        "[concierge-accept-timeout] paid pending bookings outside the concierge lane have no auto-decline clock; " +
        "their money is captured and nobody has answered. Counted, not declined: the window for them is a money ruling.",
      );
    }
  } catch (err) {
    // Never fails the pass: the declines above are the job's work, and this is a report.
    logger.error({ err }, "[concierge-accept-timeout] unanswered-paid count failed (non-fatal)");
  }

  return {
    scanned: (found.rows ?? []).length,
    declined,
    errors,
    unansweredPaidNonConcierge,
    oldestUnansweredHours,
  };
}
