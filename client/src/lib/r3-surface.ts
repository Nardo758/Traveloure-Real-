/**
 * R3 planning surface - the switch and the plan reads, as small pure pieces.
 *
 * RUNTIME, not build-time (Leon, Nov 22 2026): the server reads `R3_SURFACE=1` from its own env and answers
 * `GET /api/public/r3-surface` with `{ on: boolean }`. Production has no `R3_SURFACE`, so the flag is false and
 * `?surface=r3` alone changes nothing.
 *
 * PLAN PAGES DEFAULT TO R3 (Leon, Dec 1 2026 — supersedes the Nov 23 "no request without the parameter" rule for
 * traveler plan pages only): with the runtime flag on, a bare `/plans/:tripId` renders the R3 surface; `?surface=legacy`
 * is the one opt-out, and any other `surface` value stays on the old slip. Non-plan routes still require `?surface=r3`,
 * so the console header on `/my-trips` and friends is never replaced just because the flag is on.
 */
import { useEffect, useState } from "react";
import { daysMapStops } from "@/lib/days-map";
import { buildMapScene } from "@/lib/map-scene";

/**
 * Is this a traveler PLAN page — exactly one segment after `/plans/`, excluding the list pages `past` and `new`
 * and every sub-route (`/plans/:id/guests`, `compare`, `stay-booked`)?
 */
export function isPlanPagePath(path: string | null | undefined): boolean {
  if (!path) return false;
  const match = /^\/plans\/([^/]+)\/?$/.exec(path);
  if (!match) return false;
  const segment = match[1];
  return segment !== "past" && segment !== "new";
}

/**
 * The rule (Leon, Dec 1 2026):
 *   · flag off ⇒ old slip, whatever the URL says (fail-closed).
 *   · plan page + flag on: no `surface` ⇒ R3; `surface=r3` ⇒ R3; `surface=legacy` ⇒ old slip; anything else ⇒ old slip.
 *   · every non-plan route keeps the old rule: only `?surface=r3` is R3, and with no path the answer is false.
 */
export function r3SurfaceOn(search: string, flag: boolean, path?: string): boolean {
  if (flag !== true) return false;
  const q = search.startsWith("?") ? search.slice(1) : search;
  const surface = new URLSearchParams(q).get("surface");
  if (isPlanPagePath(path)) {
    if (surface === null) return true;
    if (surface === "r3") return true;
    // `legacy` is the only explicit opt-out; any other value also stays on the old slip.
    return false;
  }
  return surface === "r3";
}

let cached: Promise<boolean> | null = null;

/** One read per page load; any failure is a NO (fail closed - never switch a surface on because a fetch broke). */
export function readR3SurfaceFlag(): Promise<boolean> {
  if (!cached) {
    cached = fetch("/api/public/r3-surface", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { on: false }))
      .then((j: any) => j?.on === true)
      .catch(() => false);
  }
  return cached;
}

/**
 * The surface state for this page: `null` while the flag read is pending, then `true`/`false`.
 *
 * A bare plan page MUST ask the server (that is the new default), and so does any URL carrying `surface=r3`. Every
 * other URL — including `surface=legacy` — answers false without a request, so the old pages keep their exact timing.
 */
export function useR3SurfaceState(search: string, path?: string): boolean | null {
  const q = search.startsWith("?") ? search.slice(1) : search;
  const surface = new URLSearchParams(q).get("surface");
  const planPage = isPlanPagePath(path);
  // `surface=r3` needs the flag on every route; a plan page with no parameter needs it too (the new default).
  const asks = surface === "r3" || (planPage && surface === null);
  const [state, setState] = useState<boolean | null>(asks ? null : false);
  useEffect(() => {
    if (!asks) {
      setState(false);
      return;
    }
    let live = true;
    setState(null);
    readR3SurfaceFlag().then((flag) => {
      if (live) setState(r3SurfaceOn(search, flag, path));
    });
    return () => {
      live = false;
    };
  }, [asks, search, path]);
  return state;
}

/**
 * The boolean form for callers that only need the answer: false until the one read answers. Bare plan pages now ask
 * the server (see `useR3SurfaceState`); every other URL that does not ask for `?surface=r3` makes NO request.
 */
export function useR3SurfaceOn(search: string, path?: string): boolean {
  return useR3SurfaceState(search, path) === true;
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
export function r3Columns(data: any): Array<{ day: number; label: string; shortLabel: string; stops: any[] }> {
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
    return { day, label, shortLabel, stops: (Array.isArray(d?.activities) ? d.activities : []).filter((a: any) => !isStayItem(a)) };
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

/** "Tue 8 \u2013 Thu 10 Dec" from a plan's own dates; "" when it has none (the bar then says "No dates yet"). */
/**
 * R3 ENTRY ROUTING (Row 20). When the runtime flag is on, a traveler's plan entry links land on the R3
 * surface; when it is off, every URL stays byte-identical to what it was before R3 existed.
 *
 * Narrow on purpose: only a PLAN page (`/plans/...`) gains the parameter. Other routes keep their URL,
 * and an existing `surface` value is never overwritten.
 */
export function r3EntryUrl(href: string, flag: boolean): string {
  if (flag !== true) return href;
  let url: URL;
  try {
    url = new URL(href, "http://r3.local");
  } catch {
    return href;
  }
  if (!url.pathname.startsWith("/plans/")) return href;
  if (url.searchParams.get("surface") === "r3") return href;
  url.searchParams.set("surface", "r3");
  return /^https?:/.test(href) ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The entry href after the ONE cached, fail-closed flag read. `read` is injectable so both states are
 * testable without a browser or a network.
 */
export async function r3EntryHref(
  href: string,
  read: () => Promise<boolean> = readR3SurfaceFlag,
): Promise<string> {
  try {
    return r3EntryUrl(href, await read());
  } catch {
    return href;
  }
}

/** A plan link that upgrades to `?surface=r3` once the cached flag read answers (plain until then). */
export function useR3EntryHref(href: string): string {
  const [resolved, setResolved] = useState(href);
  useEffect(() => {
    let live = true;
    void r3EntryHref(href).then((next) => {
      if (live) setResolved(next);
    });
    return () => {
      live = false;
    };
  }, [href]);
  return resolved;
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
