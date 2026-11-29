/**
 * U10 / board V25 (Coding Bot ruling, Nov 29 2026): "Today" is the PLAN CITY's today, not the device's. A traveler in
 * New York looking at a Kyoto plan at 22:30 local is already on the next day in Tokyo, and the board marks THAT day.
 */

/** The zone a destination plans in, when we know the city. Unknown cities fall back to the device's zone. */
export function timeZoneForDestination(destination: string | null | undefined): string | null {
  const city = String(destination ?? "").toLowerCase();
  if (/kyoto|tokyo|osaka|nara|japan/.test(city)) return "Asia/Tokyo";
  if (/lisbon|porto|portugal/.test(city)) return "Europe/Lisbon";
  if (/cartagena|bogota|colombia/.test(city)) return "America/Bogota";
  return null;
}

/** The machine day ("YYYY-MM-DD") at `now` in `timeZone`, or the device's when no zone is known. */
export function machineDayIn(timeZone: string | null | undefined, now: Date = new Date()): string {
  if (!timeZone) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now)
    .reduce<Record<string, string>>((acc, p) => (p.type !== "literal" ? { ...acc, [p.type]: p.value } : acc), {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Which day of the plan is today, 1-based, or null when the plan is not on its dates. `startDate` is read as a date
 * string (never a parsed local Date), so the server's zone cannot shift it.
 */
export function planTodayDay(
  startDate: string | null | undefined,
  dayCount: number,
  timeZone: string | null | undefined,
  now: Date = new Date(),
): number | null {
  const iso = String(startDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const [ty, tm, td] = machineDayIn(timeZone, now).split("-").map(Number);
  const diff = Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86_400_000);
  return diff >= 0 && diff < dayCount ? diff + 1 : null;
}

/** The plan zone's clock as "HH:mm" - what "upcoming" must be measured against (never the device's clock). */
export function clockIn(timeZone: string | null | undefined, now: Date = new Date()): string {
  if (!timeZone) return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}
