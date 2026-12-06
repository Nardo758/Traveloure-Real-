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
