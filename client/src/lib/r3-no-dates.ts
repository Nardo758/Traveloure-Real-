/**
 * U12 / board V34 - "a plan with no dates yet", as pure pieces.
 *
 * "No dates" is NOT "no start_date": `trips.start_date`/`end_date` are NOT NULL, so a plan whose dates nobody chose
 * (a bought ready-made clone, an Experiences-page start) carries the server's PLACEHOLDER window. The ONE fact that
 * says whether a window is real is `dates_confirmed_at` (`@shared/plan-dates`), which the plancard ships as the
 * boolean `trip.datesConfirmed`. This module reads that predicate once for the R3 surface; it never re-answers it.
 *
 * The board's rules, as data: a plan with no dates draws "Day 1..N" instead of calendar days, never Today or NEXT,
 * hides Optimize, shows Book/Finalize off with one line each, and asks for dates on every visit ("Skip for now"
 * stores nothing - it only closes the sheet).
 */
import { planDatesAreConfirmed, type PlanDatesConfirmedAt } from "@shared/plan-dates";
import { dayFromNumber, dayNumber } from "@/lib/plan-dates-range";

/** The plancard DTO's `trip.datesConfirmed` (or a raw stamp). One predicate, one answer. */
export function r3DatesConfirmed(datesConfirmed: PlanDatesConfirmedAt): boolean {
  return planDatesAreConfirmed(datesConfirmed);
}

/** "3 days" / "1 day" - the board's own count word. */
export function r3DayCountLabel(dayCount: number): string {
  const n = Number.isFinite(dayCount) ? Math.max(0, Math.trunc(dayCount)) : 0;
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/**
 * The sub-line under the title (V34 panel 1). A ready-made clone says what it is and how long; any other undated
 * plan says the one fact. A dated plan says nothing here (the WHEN chip carries the dates).
 */
export function r3NoDatesSubline(input: { readyMade: boolean; dayCount: number }): string {
  const count = r3DayCountLabel(input.dayCount);
  return input.readyMade ? `Ready-Made \u00b7 ${count} \u00b7 No dates yet` : "No dates yet";
}

/** V34's strip sentence, without the "Next:" prefix the strip already draws. */
export const R3_NO_DATES_SENTENCE = "When are you going? Your days stay in this order and take real dates.";
export const R3_NO_DATES_ACTION = "Add dates";
export const R3_NO_DATES_SKIP = "Skip for now";

/** "Pick the first day. This trip is 3 days." - the sheet's line (V34 panel 3). */
export function r3AddDatesIntro(dayCount: number): string {
  return `Pick the first day. This trip is ${r3DayCountLabel(dayCount)}.`;
}

/**
 * Picking the first day selects the trip's length (V34): the end date is start + (days - 1), so a 3-day trip picked
 * on 8 Dec ends 10 Dec. Calendar-day arithmetic in UTC, the same day maths every date surface uses.
 */
export function r3EndDateFor(start: string | null | undefined, dayCount: number): string | null {
  const first = dayNumber(start);
  if (first == null) return null;
  const days = Number.isFinite(dayCount) ? Math.max(1, Math.trunc(dayCount)) : 1;
  return dayFromNumber(first + days - 1);
}

/** A stop can be booked only when it names a real service; the no-dates state draws its Book off for those. */
export function r3StopIsBookable(stop: any): boolean {
  return !!(stop?.providerServiceId || stop?.serviceId);
}
