/**
 * An unaccepted booking past its window declines through the existing owner-decline path. A
 * captured charge is refunded with that path's existing keys. The traveler notice is the decline
 * path's existing booking_cancelled notification. No new copy, and no second refund rail.
 *
 * TWO ARMS, TWO WINDOWS, AND THEY ARE INDEPENDENT ON PURPOSE:
 *
 *   1. THE CONCIERGE ARM. The window is the env var and nothing else (CN-1 OPEN call E is Leon's):
 *      unset, empty, 0 or not a positive number DISABLES that arm. There is no default in code,
 *      because R766/R791/R796 rule that there is not one.
 *
 *   2. B1-2, THE PAID NON-CONCIERGE ARM (Leon's ruling, Dec 12 2026): 48 HOURS. Batch 7 found that
 *      these had no clock at all - money captured, nobody answered, nothing noticed - and counted
 *      them without declining any, because the window was a money decision nobody had taken. It is
 *      taken now, so this arm DECLINES, and its window is a ruled constant
 *      (`shared/unanswered-accept.ts`) rather than an env var. It runs whether or not the concierge
 *      arm is configured: a ruling does not wait on an unrelated env var.
 *
 * The one runner is POST /internal/jobs/concierge-accept-timeout (JOB_CADENCE,
 * hourly). There is no in-process timer.
 *
 * NOT A FINDING, recorded so it is not "fixed" later: batch 7's audit read the legacy
 * `booking-expiry-scheduler` as misdirected for querying `bookings`. It is not. That sweep OWNS the legacy
 * table's rows, and the canonical `service_bookings` claims have their own TTL sweep. Both are left alone.
 */
import { sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { logger } from "../infrastructure/logger";
import { applyOwnerDecline } from "./booking-owner-decline.service";
// B1-2: Leon's 48-hour window and its pure predicate.
import {
  UNANSWERED_ACCEPT_COPY,
  isUnansweredPaidBooking,
  unansweredPaidAcceptHours,
  unansweredPaidCutoff,
  unansweredWaitHours,
} from "@shared/unanswered-accept";
// The one definition of a payment on record.
import { hasPaymentOnRecord } from "@shared/payment-on-record";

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
  /** B1-2: paid `pending` bookings OUTSIDE the concierge lane found past the 48-hour window. */
  unansweredPaidNonConcierge?: number;
  /** How many of those this pass actually declined and refunded. */
  unansweredDeclined?: number;
  /** How long the oldest of them had been waiting, or null when there were none. Never 0 for none. */
  oldestUnansweredHours?: number | null;
}> {
  const hours = conciergeAcceptHours(env);
  if (hours === null) {
    // The CONCIERGE arm is off. B1-2's arm is not: its window is a ruling, not this env var.
    logger.info("[concierge-accept-timeout] CONCIERGE_ACCEPT_HOURS is not set to a positive number; concierge arm disabled, nothing declined there");
    const unanswered = await runUnansweredPaidDeclines(now, env);
    return { scanned: 0, declined: 0, errors: 0, disabled: true, ...unanswered };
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

  // B1-2: the paid non-concierge arm, declining on Leon's 48-hour window.
  const unanswered = await runUnansweredPaidDeclines(now, env);

  return {
    scanned: (found.rows ?? []).length,
    declined,
    errors,
    ...unanswered,
  };
}

/**
 * B1-2: decline and refund paid `pending` bookings outside the concierge lane past 48 hours.
 *
 * Selection is BOUNDED (the same LIMIT shape as the concierge scan) and the predicate is applied
 * AGAIN per row against the freshly read booking, because the row may have been answered between
 * the scan and the decline - the SQL narrows, the predicate decides
 * (`shared/unanswered-accept.ts`, which the tests exercise directly).
 *
 * The decline is `applyOwnerDecline`, the EXISTING path: its refund keys, its Stripe handling and
 * its `booking_cancelled` traveler notification. This arm adds no refund code of its own.
 *
 * Never throws: a failure here is logged and the pass reports it, because the concierge arm's
 * declines are already committed by the time this runs.
 */
async function runUnansweredPaidDeclines(
  now: Date,
  env: NodeJS.ProcessEnv,
): Promise<{ unansweredPaidNonConcierge: number; unansweredDeclined: number; oldestUnansweredHours: number | null }> {
  const hours = unansweredPaidAcceptHours(env as { UNANSWERED_PAID_ACCEPT_HOURS?: string });
  const cut = unansweredPaidCutoff(now, hours);
  let found: { id: string; created_at: string | Date }[] = [];
  try {
    const stalled = await db.execute(sql`
      SELECT sb.id, sb.created_at, ps.service_type
      FROM service_bookings sb
      JOIN provider_services ps ON ps.id = sb.service_id
      WHERE COALESCE(ps.service_type, '') <> 'concierge'
        AND sb.status = 'pending'
        AND sb.created_at < ${cut}
        AND sb.booking_details -> 'paidCharge' IS NOT NULL
      ORDER BY sb.created_at ASC
      LIMIT 200
    `);
    found = (stalled.rows ?? []) as { id: string; created_at: string | Date }[];
  } catch (err) {
    logger.error({ err }, "[concierge-accept-timeout] unanswered-paid scan failed (non-fatal)");
    return { unansweredPaidNonConcierge: 0, unansweredDeclined: 0, oldestUnansweredHours: null };
  }

  const oldestUnansweredHours = found.length > 0 ? unansweredWaitHours(found[0].created_at, now) : null;
  let unansweredDeclined = 0;
  for (const row of found) {
    try {
      const booking = await storage.getServiceBooking(row.id);
      if (!booking) continue;
      const serviceType = booking.serviceId
        ? (await storage.getProviderServiceById(booking.serviceId))?.serviceType ?? null
        : null;
      // The second layer: the row as it stands now, through the pure rule.
      const eligible = isUnansweredPaidBooking(
        {
          status: booking.status,
          serviceType,
          // `booking_details` is an untyped jsonb on the row; `hasPaymentOnRecord` is the ONE
          // definition of a payment on record and reads the `paidCharge` stamp off it.
          hasPaidCharge: hasPaymentOnRecord(booking.bookingDetails as Parameters<typeof hasPaymentOnRecord>[0]),
          createdAt: booking.createdAt,
        },
        now,
        hours,
      );
      if (!eligible) continue;
      const outcome = await applyOwnerDecline({
        booking,
        bookingId: booking.id,
        reason: null,
        actorUserId: booking.providerId ?? "",
        role: "provider",
      });
      if (outcome.status === 200) {
        unansweredDeclined += 1;
        logger.warn(
          { bookingId: booking.id, waitedHours: unansweredWaitHours(booking.createdAt, now), windowHours: hours },
          `[concierge-accept-timeout] ${UNANSWERED_ACCEPT_COPY.declined}`,
        );
      } else {
        logger.error({ bookingId: booking.id, status: outcome.status }, "[concierge-accept-timeout] unanswered-paid decline refused");
      }
    } catch (err) {
      logger.error({ err, bookingId: row.id }, "[concierge-accept-timeout] unanswered-paid decline failed");
    }
  }

  return { unansweredPaidNonConcierge: found.length, unansweredDeclined, oldestUnansweredHours };
}
