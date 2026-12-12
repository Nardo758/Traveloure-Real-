/**
 * Bento event dates (design pass 2026-12-04).
 *
 * The feed must not show an event that has already happened. A city event's day is a calendar
 * date, not an instant, so it is compared as a `YYYY-MM-DD` string against TODAY in
 * America/New_York — the traveler-facing day this page is reviewed in — never against UTC.
 *
 * Nothing is guessed: a row with no readable date is kept (the feed has always shown it, and a
 * missing date is not evidence that it is past).
 */

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

function dateField(row: any): unknown {
  return row?.date ?? row?.firstDate ?? row?.startDate ?? row?.data?.date ?? row?.data?.firstDate;
}

/** The row's calendar day as `YYYY-MM-DD`, or null when it carries no readable date. */
export function bentoEventDateIso(row: any): string | null {
  const match = DATE_PREFIX.exec(String(dateField(row) ?? "").trim());
  return match ? match[1] : null;
}

/** Today's calendar day in America/New_York as `YYYY-MM-DD`. */
export function bentoTodayNewYork(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** True only when the row has a date AND that day is before today. */
export function isPastBentoEvent(row: any, todayIso: string = bentoTodayNewYork()): boolean {
  const date = bentoEventDateIso(row);
  return date !== null && date < todayIso;
}

/** Drop past events from a bento feed source (raw city-event rows or event feed items). */
export function withoutPastBentoEvents<T>(rows: readonly T[], todayIso: string = bentoTodayNewYork()): T[] {
  return rows.filter((row) => !isPastBentoEvent(row, todayIso));
}
