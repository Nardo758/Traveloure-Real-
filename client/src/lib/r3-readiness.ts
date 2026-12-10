/**
 * R3 planning board - what is still open before Finalize, and each stop's booking state. PURE.
 *
 * Strings P1, P2, P3, P5, P6, P8 and P11: "Wording approved - Leon" (Dec 10, 2026). P4 ("too tight") waits for the
 * transport legs; P12 ("Nearby") waits for area data. Neither is drawn.
 *
 * The line informs. It never blocks, disables or reorders anything.
 */
import { r3FixedStopNote, type R3FixedTime } from "@/lib/r3-occasion-columns";
import { r3StopIsBookable } from "@/lib/r3-no-dates";
import { stopStateFor, type QuoteForState, type StopState } from "@/lib/r3-stop-state";

export const READINESS_COPY = {
  label: "Before you finalize",
  toBook: (n: number) => `${n} to book`,
  noTime: (n: number) => `${n} without a time`,
  overlapping: (n: number) => `${n} overlapping`,
  ready: "Ready to finalize.",
  toBookPill: "To book",
  moveToDay: "Move to a day",
} as const;

/** The existing three tags, plus the two the board did not say before. `none` is counted and never drawn. */
export type BookingState = StopState | "to_book" | "none";

/** A stop the traveler can book: a platform service, or a partner stop carrying its opaque booking token. */
export function r3StopNeedsBooking(stop: any): boolean {
  return r3StopIsBookable(stop) || !!stop?.affiliateBooking?.bookingToken;
}

/**
 * Booked wins, then the traveler's live quote (the existing tags), then "to book" for a bookable stop, else "none".
 * Anyone who is not the owner has no quotes to read: they see "booked" and nothing else.
 */
export function bookingStateFor(
  stop: any,
  quotes: readonly QuoteForState[] | undefined,
  viewer: { owner: boolean },
): BookingState | null {
  if (!viewer.owner) return stop?.booking ? "booked" : null;
  const existing = stopStateFor(stop, quotes);
  if (existing) return existing;
  return r3StopNeedsBooking(stop) ? "to_book" : "none";
}

export interface ReadinessColumn {
  day: number;
  dateKey?: string | null;
  stops: readonly any[];
}

export interface ReadinessCount {
  count: number;
  /** The first stop the count means, in day order, and its day: where the chip jumps to. */
  firstId: string | null;
  firstDay: number | null;
}

export interface Readiness {
  /** null while the owner's quotes are still loading: the chip is left out, never guessed. */
  toBook: ReadinessCount | null;
  noTime: ReadinessCount;
  overlapping: ReadinessCount;
  /** Every count is known and zero. */
  ready: boolean;
}

function hasTime(stop: any): boolean {
  return /^\d{1,2}:\d{2}/.test(String(stop?.startTime ?? stop?.time ?? "").trim());
}

/** Counts over the stops that sit in a day. Ideas have no day by design and are never counted. */
export function r3Readiness(input: {
  columns: readonly ReadinessColumn[];
  quotes: readonly QuoteForState[] | undefined;
  quotesReady: boolean;
  fixedTimes: readonly R3FixedTime[] | null | undefined;
  hiddenIds?: ReadonlySet<string>;
}): Readiness {
  const empty = (): ReadinessCount => ({ count: 0, firstId: null, firstDay: null });
  const toBook = empty();
  const noTime = empty();
  const overlapping = empty();
  const bump = (c: ReadinessCount, stop: any, day: number) => {
    c.count += 1;
    if (c.firstId === null) {
      c.firstId = stop?.id != null ? String(stop.id) : null;
      c.firstDay = day;
    }
  };
  for (const col of input.columns) {
    for (const stop of col.stops) {
      if (input.hiddenIds?.has(String(stop?.id ?? ""))) continue;
      if (bookingStateFor(stop, input.quotes, { owner: true }) === "to_book") bump(toBook, stop, col.day);
      if (!hasTime(stop)) bump(noTime, stop, col.day);
      if (r3FixedStopNote(stop, input.fixedTimes, col.dateKey ?? null)) bump(overlapping, stop, col.day);
    }
  }
  return {
    toBook: input.quotesReady ? toBook : null,
    noTime,
    overlapping,
    ready: input.quotesReady && toBook.count === 0 && noTime.count === 0 && overlapping.count === 0,
  };
}

/** The line draws for the person who can edit, on a dated, unfinalized plan that has at least one stop in a day. */
export function r3ReadinessShown(input: { canEdit: boolean; datesConfirmed: boolean; stopCount: number }): boolean {
  return input.canEdit && input.datesConfirmed && input.stopCount > 0;
}

/**
 * Finalize belongs to the owner. Nobody else is shown the button; a finalized plan, a plan with no dates or a call in
 * flight draws it off.
 */
export function r3FinalizeGate(input: { owner: boolean; finalized: boolean; noDates: boolean; pending: boolean }): {
  shown: boolean;
  disabled: boolean;
} {
  return { shown: input.owner, disabled: input.finalized || input.noDates || input.pending };
}

/**
 * The DELETE sent when the page closes with a removal still waiting on its Undo. It carries the same headers every
 * other write carries, and `keepalive` so the browser finishes it after the page is gone.
 */
export function stopRemovalCloseRequest(
  tripId: string,
  stopId: string,
  headers: Record<string, string>,
): { url: string; init: { method: "DELETE"; credentials: "include"; keepalive: true; headers: Record<string, string> } } {
  return {
    url: `/api/trips/${tripId}/itinerary-items/${stopId}`,
    init: { method: "DELETE", credentials: "include", keepalive: true, headers },
  };
}

/**
 * What the board's Move sends through `useMoveStop`. A stop keeps its time unless the sheet picked one; with no day
 * chosen there is nothing to send.
 */
export function boardMoveVariables(stop: any): { itemId: string; dayNumber: number; startTime?: string } | null {
  const day = stop?.dayNumber;
  if (stop?.id == null || typeof day !== "number" || !Number.isFinite(day) || day < 1) return null;
  const picked = typeof stop?.pickedStartTime === "string" && stop.pickedStartTime ? stop.pickedStartTime : null;
  return { itemId: String(stop.id), dayNumber: day, ...(picked ? { startTime: picked } : {}) };
}
