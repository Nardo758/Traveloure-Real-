/**
 * Shrinking a plan's dates: which days leave, which stops move to Ideas, and which stop blocks the change.
 *
 * ONE implementation, read by the dates sheet (the consequence step), by the PATCH that performs the move, and by
 * the change line's Undo. A second copy of this arithmetic is the derivation-drift class §18 rule 1 names: the sheet
 * and the writer must agree about the same stop on the same day, or the sheet promises a move that never happens.
 *
 * Calendar days are compared as their YYYY-MM-DD prefix, never through a Date, so no timezone can shift the verdict
 * (the same posture as `tripDateRangeRefusal`). A day's number is `startDate + (n - 1)`.
 *
 * Nothing here deletes a stop: a stop on a removed day keeps its row and loses its day (Ideas).
 */
export type DateLike = string | Date | null | undefined;

export interface PlanDay {
  day: number;
  dateKey: string;
}

export interface ShrinkStop {
  id: string;
  title: string;
  /** 1-based day number; 0 or null means the stop already sits in Ideas. */
  dayNumber: number | null;
  /** A live booking row backs it: a removed day must then refuse the change. */
  booked: boolean;
}

export interface ShrinkConsequence {
  /** The days that leave the window, each with the stops that sit on it (empty days are listed too). */
  removedDays: Array<{ day: number; dateKey: string; stops: ShrinkStop[] }>;
  /** Every stop that moves to Ideas, in day order. */
  movedStops: ShrinkStop[];
  /** The stops that refuse the change, each with the day it would leave. */
  blocked: Array<{ stop: ShrinkStop; day: number; dateKey: string }>;
}

const DAY_MS = 86_400_000;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** The YYYY-MM-DD prefix of a stored date or Date, or null when there is no usable one. */
export function dateKeyOf(value: DateLike): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    const iso = value.toISOString().slice(0, 10);
    return Number.isNaN(value.getTime()) ? null : iso;
  }
  const key = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

function msOf(key: string): number {
  return Date.parse(`${key}T00:00:00Z`);
}

function keyOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Every day of a window, numbered from 1. A reversed or unusable window is empty, never negative. */
export function planDays(startDate: DateLike, endDate: DateLike): PlanDay[] {
  const start = dateKeyOf(startDate);
  const end = dateKeyOf(endDate);
  if (!start || !end) return [];
  const from = msOf(start);
  const to = msOf(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const out: PlanDay[] = [];
  for (let ms = from, day = 1; ms <= to; ms += DAY_MS, day += 1) out.push({ day, dateKey: keyOf(ms) });
  return out;
}

/** The day's own heading, in the board's grammar: `Thu · 2 Apr`. */
export function planDayLabel(dateKey: string): string {
  const ms = msOf(dateKey);
  if (!Number.isFinite(ms)) return dateKey;
  const d = new Date(ms);
  return `${WEEKDAY[d.getUTCDay()]} \u00B7 ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
}

/**
 * What a date change costs. `oldStart/oldEnd` is the plan as stored; `newStart/newEnd` is the window the traveler is
 * saving.
 *
 * THE COUNT IS THE RULE, NOT THE CALENDAR DATES (board-planning-facts): a shift of the same length keeps every
 * stop's day number, so no stop moves; a longer window adds empty days; only a SHORTER window removes days, and
 * those are the old days past the new length. Comparing dates instead would move a stop on a same-length shift,
 * which the design explicitly says does not happen.
 */
export function datesShrinkConsequence(input: {
  oldStart: DateLike;
  oldEnd: DateLike;
  newStart: DateLike;
  newEnd: DateLike;
  stops: readonly ShrinkStop[];
}): ShrinkConsequence {
  const newDays = planDays(input.newStart, input.newEnd);
  const oldDays = planDays(input.oldStart, input.oldEnd);
  if (oldDays.length === 0) return { removedDays: [], movedStops: [], blocked: [] };

  // A stop's day number is the same in both windows; only the days past the NEW length leave.
  const byDay = new Map<number, ShrinkStop[]>();
  for (const stop of input.stops ?? []) {
    const day = Number(stop?.dayNumber);
    if (!Number.isInteger(day) || day < 1) continue;
    const list = byDay.get(day) ?? [];
    list.push(stop);
    byDay.set(day, list);
  }

  const removedDays: ShrinkConsequence["removedDays"] = [];
  const movedStops: ShrinkStop[] = [];
  const blocked: ShrinkConsequence["blocked"] = [];
  for (const day of oldDays.slice(newDays.length)) {
    const stops = (byDay.get(day.day) ?? []).slice();
    removedDays.push({ day: day.day, dateKey: day.dateKey, stops });
    for (const stop of stops) {
      movedStops.push(stop);
      if (stop.booked) blocked.push({ stop, day: day.day, dateKey: day.dateKey });
    }
  }
  return { removedDays, movedStops, blocked };
}

/** A stop's day survives a shift of the same length, so the sheet can say so instead of listing moves. */
export function datesKeepDays(input: { oldStart: DateLike; oldEnd: DateLike; newStart: DateLike; newEnd: DateLike }): boolean {
  return datesShrinkConsequence({ ...input, stops: [] }).removedDays.length === 0;
}

/** F9, per removed day: the day, and how many stops it takes to Ideas. One stop takes `moves`, not `move`. */
export function removedDaySentence(day: { dateKey: string; stops: readonly ShrinkStop[] }): string {
  const n = day.stops.length;
  const noun = n === 1 ? "stop" : "stops";
  return `${planDayLabel(day.dateKey)} is no longer in your trip. Its ${n} ${noun} ${n === 1 ? "moves" : "move"} to Ideas.`;
}

/** F11: the booked stop that refuses the change, with the day it would leave. */
export function blockedChangeSentence(blocked: { stop: ShrinkStop; dateKey: string }): string {
  return `${blocked.stop.title} is booked on ${planDayLabel(blocked.dateKey)}. Change the booking before you change these dates.`;
}

/** F13: the change line's sentence. */
export function movedToIdeasSentence(count: number): string {
  const noun = count === 1 ? "stop" : "stops";
  return `You changed your dates. ${count} ${noun} moved to Ideas.`;
}

/** The Undo body: put every moved stop back on the day it came from. */
export function restoreStopsBody(moved: readonly { id: string; dayNumber: number | null }[]): Array<{ id: string; dayNumber: number }> {
  return moved
    .filter((s) => Number.isInteger(Number(s.dayNumber)) && Number(s.dayNumber) >= 1)
    .map((s) => ({ id: String(s.id), dayNumber: Number(s.dayNumber) }));
}
