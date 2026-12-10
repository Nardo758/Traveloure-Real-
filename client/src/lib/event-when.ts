/**
 * The one event date line for bento tiles and Details. Dates are local calendar dates in the
 * event city's own zone; an ongoing run says so, and a future multi-day run is a range.
 */
const CITY_TIME_ZONE: Readonly<Record<string, string>> = {
  kyoto: "Asia/Tokyo",
};

export function eventCityTimeZone(city: string | null | undefined, timeZone?: string | null): string {
  if (timeZone) return timeZone;
  return CITY_TIME_ZONE[String(city ?? "").trim().toLowerCase()] ?? "UTC";
}

function dateParts(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

function dateIso(value: string): string | null {
  const p = dateParts(value);
  return p ? `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}` : null;
}

/** Today's calendar date in the event city's zone, as YYYY-MM-DD. */
export function todayInCity(now: Date, city: string | null | undefined, timeZone?: string | null): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: eventCityTimeZone(city, timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function monthDay(value: string): string {
  const p = dateParts(value)!;
  return new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function weekdayMonthDay(value: string): string {
  const p = dateParts(value)!;
  return new Date(Date.UTC(p.y, p.m - 1, p.d, 12)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function eventWhenText(input: {
  firstDate: string | null | undefined;
  lastDate?: string | null;
  city?: string | null;
  timeZone?: string | null;
  now?: Date;
}): string | null {
  const first = input.firstDate ? dateIso(input.firstDate) : null;
  if (!first) return null;
  const last = input.lastDate ? dateIso(input.lastDate) ?? first : first;
  const today = todayInCity(input.now ?? new Date(), input.city, input.timeZone);
  if (last < today) return weekdayMonthDay(first);
  if (first <= today) {
    return last === today ? "Last day today" : `Now until ${monthDay(last)}`;
  }
  return first === last ? weekdayMonthDay(first) : `${monthDay(first)} - ${monthDay(last)}`;
}

/** "10:40 pm" from a stored "HH:MM" wall-clock time; null when it is not one (never a guessed time). */
function clockTime(value: string | null | undefined): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const suffix = hours >= 12 ? "pm" : "am";
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  return `${twelve}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/**
 * The date CHIP the Details modal draws (Dec 10, fix 11): the weekday and the day, then the start time when the event
 * states one — "Thu, Dec 31 · from 10:40 pm". A multi-day run keeps its range and appends the time the same way. Null
 * when the event states no date at all, so the caller falls back to its own line and nothing is invented.
 */
export function eventDateChip(firstDate: string | null | undefined, startTime: string | null | undefined): string | null {
  const first = firstDate ? dateIso(firstDate) : null;
  if (!first) return null;
  const day = weekdayMonthDay(first);
  const time = clockTime(startTime);
  return time ? `${day} · from ${time}` : day;
}