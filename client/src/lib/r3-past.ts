/**
 * U11 / boards V33 and V25 panel 3 — the PAST side of a plan, as pure pieces.
 *
 * THE ONE RULE (V33, approved 28 Nov 2026): "A plan is past the day after its end date, in the plan city's time
 * zone; nothing is stored." So "past" is DERIVED here from the plan's own confirmed end date and zone — never a
 * `trips.status` value (dead field) and never a column that could disagree with the clock.
 *
 * "A plan with no dates never becomes past": a placeholder window (`dates_confirmed_at` NULL — a ready-made clone,
 * a plan started without When) has dates only because the columns are NOT NULL. The ONE predicate for that is
 * `planDatesAreConfirmed` (@shared/plan-dates), and it runs first, before any date comparison.
 *
 * REVIEWS: one review per completed booking, service reviews only (V33). The app already owns that rule on the
 * server (`POST /api/services/:serviceId/reviews`, which refuses anything but the traveler's own COMPLETED booking
 * and returns REVIEW_ALREADY_EXISTS on a second one), so this module does not restate it — it only reads the
 * traveler's own booking list (`GET /api/my-bookings`, which carries `hasReview`) into rows a surface can draw.
 */
import { planDatesAreConfirmed, type PlanDatesConfirmedAt } from "@shared/plan-dates";
import { machineDayIn, timeZoneForDestination } from "@/lib/r3-today";

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The fields a plan row needs to answer "is it past, and when was it". A `TripListItem` fits this. */
export interface PastPlanFacts {
  id: string;
  title?: string | null;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  /** `trips.dates_confirmed_at` on the list DTO, `trip.datesConfirmed` (boolean) on the plancard DTO. */
  datesConfirmedAt?: PlanDatesConfirmedAt;
  /** The plancard DTO's boolean form of the same fact; either one is read by the ONE shared predicate. */
  datesConfirmed?: boolean;
  /** `trips.timezone` — the server-resolved IANA zone; falls back to the destination's city zone. */
  timezone?: string | null;
  itemCount?: number | null;
  finalVersion?: number | null;
}

/** The zone a plan's days are read in: its stored zone first, then the destination's known city zone. */
export function r3PlanZone(plan: Pick<PastPlanFacts, "timezone" | "destination"> | null | undefined): string | null {
  const stored = typeof plan?.timezone === "string" && plan.timezone.trim() ? plan.timezone.trim() : null;
  return stored ?? timeZoneForDestination(plan?.destination ?? null);
}

/** A readable "YYYY-MM-DD" from a stored date/timestamp, or null. Date-only reads NEVER go through a local Date. */
function isoDay(raw: string | null | undefined): string | null {
  const day = String(raw ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/**
 * THE RULE: past exactly when the plan city's today is AFTER the confirmed end date. On the end date itself the
 * plan is still on its trip (the board's own boundary), and a plan with no dates is never past.
 */
export function r3PlanIsPast(
  plan: Pick<PastPlanFacts, "endDate" | "timezone" | "destination" | "datesConfirmedAt" | "datesConfirmed"> | null | undefined,
  now: Date = new Date(),
): boolean {
  const confirmed = planDatesAreConfirmed(plan?.datesConfirmedAt ?? plan?.datesConfirmed);
  if (!confirmed) return false;
  const end = isoDay(plan?.endDate);
  if (!end) return false;
  return machineDayIn(r3PlanZone(plan ?? null), now) > end;
}

/** The past plans, newest first (end date descending; ties keep the list's own order). */
export function r3PastPlans<T extends PastPlanFacts>(plans: readonly T[] | null | undefined, now: Date = new Date()): T[] {
  return (plans ?? [])
    .filter((p) => r3PlanIsPast(p, now))
    .slice()
    .sort((a, b) => String(b.endDate ?? "").slice(0, 10).localeCompare(String(a.endDate ?? "").slice(0, 10)));
}

/** "8 \u2013 10 Dec 2026", "28 Nov \u2013 2 Dec 2026", or "" when either date is unreadable. */
export function r3PastDatesLine(start?: string | null, end?: string | null): string {
  const s = isoDay(start);
  const e = isoDay(end);
  if (!s || !e) return "";
  const a = new Date(`${s}T00:00:00`);
  const b = new Date(`${e}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "";
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()} \u2013 ${b.getDate()} ${MONTH[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} ${MONTH[a.getMonth()]} \u2013 ${b.getDate()} ${MONTH[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `${a.getDate()} ${MONTH[a.getMonth()]} ${a.getFullYear()} \u2013 ${b.getDate()} ${MONTH[b.getMonth()]} ${b.getFullYear()}`;
}

/** The minimum of a traveler's own booking row (`GET /api/my-bookings`) this module reads. */
export interface MyBookingLike {
  id: string;
  tripId?: string | null;
  status?: string | null;
  hasReview?: boolean;
  serviceId?: string | null;
  service?: { id?: string | null; serviceName?: string | null } | null;
}

export interface ReviewTarget {
  bookingId: string;
  serviceId: string;
  serviceName: string;
  reviewed: boolean;
}

/**
 * The review rows for one plan: a booking is reviewable only when it is COMPLETED and names a service (a transport
 * booking has no `service_id`, and the review route is a service route). Reviewed rows stay in the list — the board
 * draws "Review sent \u2713" rather than removing the row — and the caller filters when it needs only what is owed.
 */
export function r3ReviewTargets(bookings: readonly MyBookingLike[] | null | undefined, tripId: string): ReviewTarget[] {
  return (bookings ?? [])
    .filter((b) => b.tripId === tripId && b.status === "completed")
    .map((b) => {
      const serviceId = b.serviceId ?? b.service?.id ?? null;
      if (!serviceId) return null;
      return {
        bookingId: b.id,
        serviceId,
        serviceName: String(b.service?.serviceName ?? "").trim() || "Your booking",
        reviewed: b.hasReview === true,
      } satisfies ReviewTarget;
    })
    .filter((t): t is ReviewTarget => t !== null);
}

/** How many of this plan's completed bookings have no review yet. */
export function r3ReviewsToWrite(bookings: readonly MyBookingLike[] | null | undefined, tripId: string): number {
  return r3ReviewTargets(bookings, tripId).filter((t) => !t.reviewed).length;
}

/** The list row: the plan plus its open review count, so the page never re-derives per row. */
export interface PastPlanRow<T extends PastPlanFacts = PastPlanFacts> {
  plan: T;
  reviewsToWrite: number;
}

export function r3PastPlanRows<T extends PastPlanFacts>(
  plans: readonly T[] | null | undefined,
  bookings: readonly MyBookingLike[] | null | undefined,
  now: Date = new Date(),
): Array<PastPlanRow<T>> {
  return r3PastPlans(plans, now).map((plan) => ({ plan, reviewsToWrite: r3ReviewsToWrite(bookings, plan.id) }));
}

/** "1 plan" / "3 plans" for the list's own count line. */
export function r3PlanCountLabel(n: number): string {
  return n === 1 ? "1 plan" : `${n} plans`;
}

/** "1 review to write" / "2 reviews to write" for a row's pill. */
export function r3ReviewCountLabel(n: number): string {
  return n === 1 ? "1 review to write" : `${n} reviews to write`;
}

/** "1 booking" / "3 bookings" for the Receipts card. */
export function r3BookingCountLabel(n: number): string {
  return n === 1 ? "1 booking" : `${n} bookings`;
}

/** "Trip Card \u00b7 final v1 \u00b7 Past" — the board's eyebrow, only where a final actually exists (\u00a713). */
export function r3PastEyebrow(finalVersion?: number | null): string {
  return finalVersion != null && Number.isInteger(finalVersion) && finalVersion >= 1
    ? `Trip Card \u00b7 final v${finalVersion} \u00b7 Past`
    : "Trip Card \u00b7 Past";
}
