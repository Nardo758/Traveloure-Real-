/**
 * R3 planning surface - the switch and the plan reads, as small pure pieces.
 *
 * THE SURFACE IS THE PAGE (Leon, Dec 2 2026). A traveler plan page and the account shell render the R3 planning
 * surface and the V24 top bar directly. Nothing reads `R3_SURFACE` or `GET /api/public/r3-surface` to decide that.
 * `?surface=legacy` is the explicit opt-out back to the old Trip Slip and sidebar. Any other `surface` value stays
 * on that old chrome too. `/` and `/my-trips` are a routing decision (`r3-home.ts`), not this chrome rule.
 */
import { calendarDateToIso } from "@/lib/calendar-date";
import { daysMapStops } from "@/lib/days-map";
import { buildMapScene } from "@/lib/map-scene";

/**
 * Is this a traveler PLAN page — exactly one segment after `/plans/`, excluding the list pages `past` and `new`
 * and every sub-route (`/plans/:id/guests`, `compare`, `stay-booked`)?
 */
export function isPlanPagePath(path: string | null | undefined): boolean {
  if (!path) return false;
  const match = /^\/plans\/([^/]+)\/?$/.exec(path.split("?")[0].split("#")[0]);
  if (!match) return false;
  const segment = match[1];
  return segment !== "past" && segment !== "new";
}

/**
 * The account shell (Leon, Dec 2 2026): these traveler pages take the R3 top bar, with no sidebar.
 * `/my-trips` is absent on purpose — that URL redirects home (`r3-home.ts`) rather than growing a bar.
 */
export const R3_ACCOUNT_SHELL_PATHS = [
  "/bookings",
  "/my-bookings",
  "/inbox",
  "/profile",
  "/settings",
  "/settings/payment-methods",
  "/plans/past",
] as const;

/** Pathname only, no query, no trailing slash (except `/`). */
export function r3Pathname(path: string | null | undefined): string {
  if (!path) return "";
  const bare = path.split("?")[0].split("#")[0];
  if (bare.length > 1 && bare.endsWith("/")) return bare.slice(0, -1);
  return bare;
}

export function isR3AccountShellPath(path: string | null | undefined): boolean {
  return (R3_ACCOUNT_SHELL_PATHS as readonly string[]).includes(r3Pathname(path));
}

/** A plan page or an account-shell page: the omitted `surface` parameter is the R3 surface. */
export function r3DefaultsOn(path: string | null | undefined): boolean {
  return isPlanPagePath(path) || isR3AccountShellPath(path);
}

/** The `surface` query value, or null when the parameter is absent. */
export function r3SurfaceParam(search: string): string | null {
  const q = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(q).get("surface");
}

/**
 * The rule (Leon, Dec 2 2026).
 *   · a defaulting path: no `surface` ⇒ R3; `surface=r3` ⇒ R3; `surface=legacy` ⇒ old chrome; anything else ⇒ old chrome.
 *   · every other route: only `?surface=r3` is R3, and with no path the answer is false.
 */
export function r3SurfaceOn(search: string, path?: string): boolean {
  const surface = r3SurfaceParam(search);
  if (surface === "legacy") return false;
  if (surface !== null && surface !== "r3") return false;
  if (r3DefaultsOn(path)) return true;
  return surface === "r3";
}

/** What the console shell mounts. The answer is synchronous, so there is no pending chrome. */
export type R3ShellChrome = "r3" | "legacy";

export function r3ShellChrome(state: boolean): R3ShellChrome {
  return state ? "r3" : "legacy";
}

/**
 * The surface for this page, decided from the URL alone. It is never pending: the page does not wait on a flag
 * read, so the R3 bar cannot flash in ahead of an answer that then says no.
 */
export function useR3SurfaceState(search: string, path?: string): boolean {
  return r3SurfaceOn(search, path);
}

/** The boolean form. Same answer as `useR3SurfaceState` — the decision is synchronous. */
export function useR3SurfaceOn(search: string, path?: string): boolean {
  return r3SurfaceOn(search, path);
}

/**
 * The plan's stops, read the way `SlipView` reads them (`client/src/components/plancard/SlipView.tsx:1767`):
 * `data.days[].activities`. NOT `data.items` / `data.activities` - the day rows are the authority for what is on a day,
 * and the board's footer counts, stay check and flight check all read this one list.
 */
export function r3Stops(data: any): any[] {
  const days = Array.isArray(data?.days) ? data.days : [];
  return days.flatMap((d: any) => (Array.isArray(d?.activities) ? d.activities : [])).filter((a: any) => !isStayItem(a));
}

/** Saved ideas: the plan's ideas list when the DTO carries one, else none (never a made-up number). */
export function r3IdeaCount(data: any): number {
  const ideas = (data as any)?.ideas;
  return Array.isArray(ideas) ? ideas.length : 0;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * A stay is the map's RING, not a card (board V1: "5 stops" with the inn as the ring). So the day columns, the footer's
 * stop count and the map's total all leave the lodging item out; it draws once, as the anchor.
 */
export function isStayItem(item: any): boolean {
  // The plan's stay is identified by `item_type = "accommodation"` (`server/services/stay-reroute.service.ts:103-115`,
  // and the plan option set's `categoryKey: "accommodation"`). The plancard sends that same value on a day stop's `type`
  // (`add-checks.service.ts:81`), so this is the ONE string a stay arrives with. No pattern-matching: an unseen value is
  // a stop, not a ring.
  return item?.type === "accommodation" || item?.itemType === "accommodation";
}
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One column per day, in the plan's own order, each holding the stops the day rows name for it. */
export function r3Columns(data: any): Array<{
  day: number;
  label: string;
  shortLabel: string;
  dateKey: string;
  busyBus: { reason: string; cityName: string } | null;
  stops: any[];
}> {
  const days = Array.isArray(data?.days) ? data.days : [];
  // U12 (V34): a plan with NO confirmed dates gets "Day 1..N", never calendar days. The row still carries the
  // server's PLACEHOLDER window (the columns are NOT NULL), so the placeholder must not be read as a date here.
  // Absent `datesConfirmed` (an older payload) keeps the pre-U12 behaviour.
  const datesReal = (data as any)?.trip?.datesConfirmed !== false;
  return days.map((d: any, i: number) => {
    const day = Number(d?.dayNumber ?? i + 1);
    const raw = d?.date ?? d?.dayDate ?? null;
    // A day row need not carry its own date: the plan's start date plus the day's offset is the same answer, and the
    // board's heading is the DATE, never "Day N" (Leon, Nov 23 2026).
    const start = (data as any)?.trip?.startDate;
    let date = datesReal && typeof raw === "string" && raw ? new Date(`${raw.slice(0, 10)}T00:00:00`) : null;
    // A day row may carry a date we cannot parse (or none at all): both are "no date", never a "Day N" heading.
    if (date && Number.isNaN(date.getTime())) date = null;
    if (!date && datesReal && typeof start === "string" && start) {
      const base = new Date(`${start.slice(0, 10)}T00:00:00`);
      if (!Number.isNaN(base.getTime())) {
        base.setDate(base.getDate() + (day - 1));
        date = base;
      }
    }
    const label = date && !Number.isNaN(date.getTime())
      ? `${WEEKDAY[date.getDay()]} \u00b7 ${date.getDate()} ${MONTH[date.getMonth()]}`
      : `Day ${day}`;
    // The phone strip uses the board's short form: weekday + day number, no month ("Tue 8").
    const shortLabel = date && !Number.isNaN(date.getTime()) ? `${WEEKDAY[date.getDay()]} ${date.getDate()}` : `Day ${day}`;
    return {
      day,
      label,
      shortLabel,
      dateKey: date && !Number.isNaN(date.getTime()) ? calendarDateToIso(date) : "",
      busyBus: d?.busyBus?.reason && d?.busyBus?.cityName ? d.busyBus : null,
      stops: (Array.isArray(d?.activities) ? d.activities : []).filter((a: any) => !isStayItem(a)),
    };
  });
}

/** The ideas column: what the plan holds outside every day. */
export function r3Ideas(data: any): any[] {
  const ideas = (data as any)?.ideas;
  if (Array.isArray(ideas)) return ideas;
  return [];
}

/**
 * The sidebar's starting state (Leon, Nov 23 2026): COLLAPSED on an R3 plan page, EXPANDED on every other page. A stored
 * choice for this traveler wins over both, so a manual toggle survives a reload. Pure, so the rule is testable without
 * a browser or a provider.
 */
export function sidebarStartsCollapsed(input: { r3Page: boolean; stored: boolean | null }): boolean {
  if (typeof input.stored === "boolean") return input.stored;
  return input.r3Page;
}

/** Per-traveler key, so two accounts on one browser do not share a sidebar state. */
export function sidebarStorageKey(userId: string | number | null | undefined): string {
  return `dsh.sidebar.collapsed.${userId ?? "anon"}`;
}

/**
 * "N of M stops on the map" (Leon, Nov 23 2026): N comes from the SAME predicate the map panel draws by - the scene's
 * own `located` flag (`DaysMapPanel.tsx:63`) - so the line can never claim more pins than the canvas shows. A stop with
 * no coordinates is counted in M and not in N.
 */
export function r3MapCounts(data: any): { located: number; total: number } {
  const days = Array.isArray(data?.days) ? data.days : [];
  const total = days.reduce((n: number, d: any) => n + (Array.isArray(d?.activities) ? d.activities.filter((a: any) => !isStayItem(a)).length : 0), 0);
  if (total === 0) return { located: 0, total: 0 };
  const scene = buildMapScene({
    dayNumber: null,
    planStops: daysMapStops(days as any, "all"),
    planAnchor: null,
    layers: { plan: true, nearby: false, ideas: false },
  } as any);
  // The scene also lists the STAY (it draws as the ring), so the pins are counted against the plan's stop ids - never
  // against everything the canvas holds, or the line reads "7 of 6".
  const stopIds = new Set(days.flatMap((d: any) => (Array.isArray(d?.activities) ? d.activities : [])).filter((a: any) => !isStayItem(a)).map((a: any) => String(a.id)));
  const located = scene.list.filter((s: any) => s.located && stopIds.has(String(s.id))).length;
  return { located, total };
}

/**
 * Plan entry links stay as written. A bare `/plans/:id` is already the R3 surface, so nothing appends
 * `?surface=r3` and nothing reads a runtime flag.
 */
export function r3EntryUrl(href: string): string {
  return href;
}

/** The entry href, unchanged. No flag read. */
export async function r3EntryHref(href: string): Promise<string> {
  return href;
}

/** A plan link, already on the default surface. */
export function useR3EntryHref(href: string): string {
  return href;
}

export function r3WhenLine(start?: string | null, end?: string | null): string {
  const W = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const a = start ? new Date(`${String(start).slice(0, 10)}T00:00:00`) : null;
  const b = end ? new Date(`${String(end).slice(0, 10)}T00:00:00`) : null;
  if (!a || Number.isNaN(a.getTime())) return "";
  const left = `${W[a.getDay()]} ${a.getDate()}`;
  if (!b || Number.isNaN(b.getTime())) return left;
  return `${left} \u2013 ${W[b.getDay()]} ${b.getDate()} ${M[b.getMonth()]}`;
}
