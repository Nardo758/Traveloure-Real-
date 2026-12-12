/**
 * The ready-made builder's stop rules (Leon, Dec 11 2026). Pure, no I/O.
 *
 * A stop's start, length and end are one fact stored three ways (start_time, duration_minutes, end_time).
 * `syncStopTimes` is the form's rule: change any one and the other two follow. `resolveStopTimes` is the
 * server's: a save keeps the three consistent and refuses a set that disagrees.
 *
 * "Meal on your own" is a stop with no map location. It is stored as the item type below (the column has no
 * CHECK), names the meal gap on its day, and is never asked for a map point.
 */
import { stopLengthLabel } from "./ready-made-extras";

export const MEAL_ON_YOUR_OWN_TYPE = "meal_on_own";
export const MEAL_ON_YOUR_OWN_LABEL = "Meal on your own";

export const STOP_TIMES_DISAGREE = "Starts, Time here and Ends don't agree. Change one and the other two follow.";
export const STOP_TIMES_SAME_DAY = "A stop has to end after it starts, on the same day.";
export const STOP_TIME_SHAPE = "Use a 24-hour time, like 09:00.";
export const STOP_LENGTH_SHAPE = "Time here is a length, like 45 min or 1 hr 30 min.";
export const STOP_DESCRIPTION_MAX_CHARS = 600;
export const STOP_POINT_MAX_CHARS = 200;

const DAY_MINUTES = 24 * 60;

export function isMealOnYourOwn(item: { itemType?: unknown } | null | undefined): boolean {
  return item?.itemType === MEAL_ON_YOUR_OWN_TYPE;
}

/** Does this stop need a point on the map? A meal on your own does not. */
export function stopNeedsMapPoint(item: { itemType?: unknown } | null | undefined): boolean {
  return !isMealOnYourOwn(item);
}

/** True when the day's stops include a meal on your own, so the day's meal gap is named. */
export function dayNamesMealGap(stops: ReadonlyArray<{ itemType?: unknown }> | null | undefined): boolean {
  return (stops ?? []).some(isMealOnYourOwn);
}

/** The location fields a meal on your own never carries. */
export const MEAL_ON_YOUR_OWN_CLEARED_FIELDS = [
  "locationName", "locationAddress", "latitude", "longitude", "googlePlaceId",
] as const;

/** "09:00" to 540. Null for anything that is not a 24-hour HH:MM time. */
export function clockToMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 540 to "09:00". Null outside one day. */
export function minutesToClock(minutes: unknown): string | null {
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 0 || minutes >= DAY_MINUTES) return null;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * A typed length to minutes: "90", "45 min", "1 hr", "1 hr 30 min", "1h 30m", "1:30", "1.5 hr".
 * Null for anything else, for zero, and for a day or more.
 */
export function parseStopLength(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) && value > 0 && value < DAY_MINUTES ? value : null;
  if (typeof value !== "string") return null;
  const s = value.trim().toLowerCase();
  if (!s) return null;
  let total: number | null = null;
  const colon = /^(\d{1,2}):(\d{2})$/.exec(s);
  const plain = /^(\d{1,4})$/.exec(s);
  const words = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d{1,4})\s*(?:m|min|mins|minute|minutes))?$/.exec(s);
  if (colon) total = Number(colon[1]) * 60 + Number(colon[2]);
  else if (plain) total = Number(plain[1]);
  else if (words && (words[1] !== undefined || words[2] !== undefined)) {
    total = Math.round((words[1] !== undefined ? Number(words[1]) * 60 : 0) + (words[2] !== undefined ? Number(words[2]) : 0));
  }
  return total !== null && Number.isInteger(total) && total > 0 && total < DAY_MINUTES ? total : null;
}

/** The length as the form shows it: "1 hr 30 min". Empty for no length. */
export function stopLengthText(minutes: number | null | undefined): string {
  return stopLengthLabel(minutes ?? null) ?? "";
}

export type StopTimes = { start: number | null; length: number | null; end: number | null };
export type StopTimeField = "start" | "length" | "end";

/**
 * The form's rule. The field the author changed keeps its value; the other two follow.
 *   start changed:  the length is kept and the end moves; with no length, the length follows the end.
 *   length changed: the start is kept and the end moves; with no start, the start follows the end.
 *   end changed:    the start is kept and the length follows; with no start, the start follows the length.
 * A value that would run past midnight, or end at or before the start, is left empty, never guessed.
 */
export function syncStopTimes(current: StopTimes, changed: StopTimeField, value: number | null): StopTimes {
  const next: StopTimes = { ...current, [changed]: value };
  const inDay = (n: number) => n >= 0 && n < DAY_MINUTES;
  const endFrom = (start: number, length: number) => (inDay(start + length) ? start + length : null);
  const lengthFrom = (start: number, end: number) => (end > start ? end - start : null);
  const startFrom = (end: number, length: number) => (inDay(end - length) ? end - length : null);
  if (value === null) return next;
  if (changed === "start") {
    if (next.length !== null) next.end = endFrom(value, next.length);
    else if (next.end !== null) next.length = lengthFrom(value, next.end);
  } else if (changed === "length") {
    if (next.start !== null) next.end = endFrom(next.start, value);
    else if (next.end !== null) next.start = startFrom(next.end, value);
  } else {
    if (next.start !== null) next.length = lengthFrom(next.start, value);
    else if (next.length !== null) next.start = startFrom(value, next.length);
  }
  return next;
}

/** Do the three agree? A set with fewer than three values has nothing to disagree about. */
export function stopTimesAgree(t: StopTimes): boolean {
  if (t.start === null || t.length === null || t.end === null) return true;
  return t.start + t.length === t.end;
}

type TimePatch = { startTime?: unknown; durationMinutes?: unknown; endTime?: unknown };
export type ResolvedStopTimes =
  | { ok: true; values: { startTime?: string | null; durationMinutes?: number | null; endTime?: string | null } }
  | { ok: false; message: string };

/**
 * The server's rule for a stop save. `patch` holds only what the request sent; `stored` is the row (null on create).
 *   - a patch that names none of the three changes nothing;
 *   - a sent value must be a real time or length, or null to clear it;
 *   - all three sent: they must agree, or the save is refused;
 *   - one or two sent: the ones not sent follow (the same rule as the form), so the row stays consistent;
 *   - a stop ends after it starts, on the same day.
 */
export function resolveStopTimes(patch: TimePatch, stored: TimePatch | null | undefined): ResolvedStopTimes {
  const sent = {
    start: patch.startTime !== undefined,
    length: patch.durationMinutes !== undefined,
    end: patch.endTime !== undefined,
  };
  if (!sent.start && !sent.length && !sent.end) return { ok: true, values: {} };

  const readClock = (v: unknown): number | null | "bad" => {
    if (v === null || v === "") return null;
    const n = clockToMinutes(v);
    return n === null ? "bad" : n;
  };
  const readLength = (v: unknown): number | null | "bad" => {
    if (v === null || v === "") return null;
    const n = typeof v === "number" ? parseStopLength(v) : null;
    return n === null ? "bad" : n;
  };
  const storedLength = typeof stored?.durationMinutes === "number" && stored.durationMinutes > 0 ? Math.round(stored.durationMinutes) : null;

  const start = sent.start ? readClock(patch.startTime) : clockToMinutes(stored?.startTime);
  const length = sent.length ? readLength(patch.durationMinutes) : storedLength;
  const end = sent.end ? readClock(patch.endTime) : clockToMinutes(stored?.endTime);
  if (start === "bad" || end === "bad") return { ok: false, message: STOP_TIME_SHAPE };
  if (length === "bad") return { ok: false, message: STOP_LENGTH_SHAPE };

  let t: StopTimes = { start, length, end };
  const sentCount = Number(sent.start) + Number(sent.length) + Number(sent.end);
  if (sentCount === 3) {
    if (!stopTimesAgree(t)) return { ok: false, message: STOP_TIMES_DISAGREE };
  } else {
    // The fields not sent follow. Derive in the form's order: the end first, then the length, then the start.
    if (!sent.end && t.start !== null && t.length !== null) t = { ...t, end: t.start + t.length };
    else if (!sent.length && t.start !== null && t.end !== null) t = { ...t, length: t.end - t.start };
    else if (!sent.start && t.length !== null && t.end !== null) t = { ...t, start: t.end - t.length };
    if (!stopTimesAgree(t)) return { ok: false, message: STOP_TIMES_DISAGREE };
  }
  if (t.length !== null && t.length <= 0) return { ok: false, message: STOP_TIMES_SAME_DAY };
  if (t.start !== null && (t.start < 0 || t.start >= DAY_MINUTES)) return { ok: false, message: STOP_TIMES_SAME_DAY };
  if (t.end !== null && (t.end <= 0 || t.end >= DAY_MINUTES)) return { ok: false, message: STOP_TIMES_SAME_DAY };
  if (t.start !== null && t.end !== null && t.end <= t.start) return { ok: false, message: STOP_TIMES_SAME_DAY };

  return {
    ok: true,
    values: {
      startTime: t.start === null ? null : minutesToClock(t.start),
      durationMinutes: t.length,
      endTime: t.end === null ? null : minutesToClock(t.end),
    },
  };
}

/**
 * The stop save's rules for an authored build, as one step: times kept consistent, and a meal on your own
 * stripped of any map location. Returns the fields to write over the request's own, or the refusal.
 */
export function applyAuthoredStopRules(
  body: Record<string, unknown>,
  stored: Record<string, unknown> | null,
): { ok: true; set: Record<string, unknown> } | { ok: false; message: string } {
  const set: Record<string, unknown> = {};
  const times = resolveStopTimes(body, stored);
  if (!times.ok) return times;
  Object.assign(set, times.values);
  const type = body.itemType !== undefined ? body.itemType : stored?.itemType;
  if (type === MEAL_ON_YOUR_OWN_TYPE) {
    for (const key of MEAL_ON_YOUR_OWN_CLEARED_FIELDS) set[key] = null;
  }
  for (const key of ["description"] as const) {
    const v = body[key];
    if (typeof v === "string" && v.trim().length > STOP_DESCRIPTION_MAX_CHARS) {
      return { ok: false, message: `Keep the description to ${STOP_DESCRIPTION_MAX_CHARS} characters.` };
    }
  }
  for (const key of ["pickupPoint", "dropOffPoint"] as const) {
    const v = body[key];
    if (typeof v === "string") {
      if (v.trim().length > STOP_POINT_MAX_CHARS) return { ok: false, message: `Keep each pickup and drop-off point to ${STOP_POINT_MAX_CHARS} characters.` };
      set[key] = v.trim() || null;
    }
  }
  return { ok: true, set };
}

/** The last day can be removed only when it is empty and it is not the only day. */
export function canRemoveLastDay(dayCount: number, stopCountOnLastDay: number): boolean {
  return dayCount > 1 && stopCountOnLastDay === 0;
}

export const READY_MADE_MAX_DAYS = 30;

/** Why a new day count is refused, or null. `usedDays` are the day numbers that hold a stop. */
export function dayCountRefusal(nextCount: number, usedDays: ReadonlyArray<number | null | undefined>): string | null {
  const highest = Math.max(0, ...usedDays.filter((d): d is number => typeof d === "number"));
  if (nextCount < highest) return `Day ${highest} still has stops. Move or remove them before you remove the day.`;
  return null;
}
