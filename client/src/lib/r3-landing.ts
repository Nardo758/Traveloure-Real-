/**
 * The plan landing's rules (board-landing and board-landing-v2, approved Dec 10 2026). Pure: no React, no storage
 * reads of its own, no network.
 *
 *  - On the trip's dates the page is for the day in hand: no facts, no "Next:", no readiness, no first-stop line;
 *    today's column is first and the days already past go last.
 *  - The first-stop line is shown until the plan's first stop, and never again after it.
 *  - The no-plan page is the full planning surface: three live view pills, one "Day 1" card asking "Where to?",
 *    and a map with one pin per city. An open city is a solid chip and a filled pin; a waitlist city is a dashed
 *    chip and a hollow pin.
 */
import { R3_LANDING_COPY } from "./r3-facts";
import { OPERATING_MARKETS } from "@shared/operating-markets";

// ---- On the trip's dates ----

/** The order the day columns are drawn in. Off the trip's dates it is the plan's own order. */
export function activeDayOrder(days: readonly number[], todayDay: number | null | undefined): number[] {
  if (todayDay == null || !days.includes(todayDay)) return [...days];
  return [todayDay, ...days.filter((d) => d > todayDay), ...days.filter((d) => d < todayDay)];
}

/** `activeDayOrder` over rows that carry their day number. */
export function orderDayColumns<T extends { day: number }>(columns: readonly T[], todayDay: number | null | undefined): T[] {
  const byDay = new Map(columns.map((c) => [c.day, c] as const));
  return activeDayOrder(columns.map((c) => c.day), todayDay).map((d) => byDay.get(d)!);
}

/** L6: "Day 2 of 3". Null off the trip's dates. */
export function dayOfTotalLine(todayDay: number | null | undefined, total: number): string | null {
  if (todayDay == null || total < 1 || todayDay < 1 || todayDay > total) return null;
  return `Day ${todayDay} of ${total}`;
}

/** The planning prompts (facts, "Next:", readiness, the first-stop line) are for planning; on the dates they go. */
export function planningPromptsShown(todayDay: number | null | undefined): boolean {
  return todayDay == null;
}

// ---- The first-stop line ----

/** Where "this plan has had a stop" is kept, per plan, in the browser. */
export function firstStopSeenKey(tripId: string): string {
  return `traveloure.firstStopSeen.${tripId}`;
}

/**
 * Whether the first-stop line is drawn. It goes with the first stop and stays gone if that stop is later removed
 * (`everHadStop`), and it is never drawn on the trip's dates or on an occasion layout.
 */
export function firstStopLineShown(input: { stopCount: number; everHadStop: boolean; todayDay: number | null | undefined; occasionMode: boolean }): boolean {
  if (input.occasionMode) return false;
  if (!planningPromptsShown(input.todayDay)) return false;
  return input.stopCount === 0 && !input.everHadStop;
}

// ---- The no-plan page ----

export type NoPlanViewId = "days-map" | "days" | "map";
export type NoPlanPhoneTab = "days" | "map";

/** What a view draws. Every pill draws something: none is switched off. */
export interface NoPlanParts {
  /** The "Day 1" card: "Where to?", its one line and the city chips. */
  card: boolean;
  map: boolean;
  /** The city chips under the map, where the card is not on screen. */
  chipsUnderMap: boolean;
}

/** Desktop: the three pills. */
export function noPlanParts(view: NoPlanViewId): NoPlanParts {
  if (view === "days") return { card: true, map: false, chipsUnderMap: false };
  if (view === "map") return { card: false, map: true, chipsUnderMap: true };
  return { card: true, map: true, chipsUnderMap: false };
}

/** 390: the two existing tabs. */
export function noPlanPhoneParts(tab: NoPlanPhoneTab): NoPlanParts {
  return tab === "map" ? { card: false, map: true, chipsUnderMap: true } : { card: true, map: false, chipsUnderMap: false };
}

export interface NoPlanCity {
  slug: string;
  name: string;
  /** Open: tapping it starts a plan. Not open: it is a waitlist city and tapping it writes nothing. */
  open: boolean;
  /** Our own city coordinates. Null when we hold none: the city keeps its chip and gets no pin. */
  point: { lat: number; lng: number } | null;
}

/** The cities the page lists, open ones first, each once. A slug we do not know is left out. */
export function noPlanCities(open: readonly string[], waitlist: readonly string[]): NoPlanCity[] {
  const seen = new Set<string>();
  const out: NoPlanCity[] = [];
  for (const [slugs, isOpen] of [[open, true], [waitlist, false]] as const) {
    for (const raw of slugs) {
      const slug = String(raw).toLowerCase();
      if (seen.has(slug)) continue;
      const market = OPERATING_MARKETS.find((m) => m.marketKey === slug);
      if (!market) continue;
      seen.add(slug);
      const located = Number.isFinite(market.lat) && Number.isFinite(market.lng);
      out.push({ slug, name: market.cityName, open: isOpen, point: located ? { lat: market.lat, lng: market.lng } : null });
    }
  }
  return out;
}

/** How a city chip is drawn: solid for open, dashed with the "Waitlist" tag for a waitlist city. */
export function cityChipStyle(city: Pick<NoPlanCity, "open">): { dashed: boolean; tag: boolean } {
  return { dashed: !city.open, tag: !city.open };
}

/** How a city pin is drawn: filled for open, hollow for a waitlist city. */
export function cityPinStyle(city: Pick<NoPlanCity, "open">): { hollow: boolean } {
  return { hollow: !city.open };
}

/** The pins the map draws: only cities we hold coordinates for. */
export function noPlanPins(cities: readonly NoPlanCity[]): Array<NoPlanCity & { point: { lat: number; lng: number } }> {
  return cities.filter((c): c is NoPlanCity & { point: { lat: number; lng: number } } => c.point != null);
}

/** The map's caption. The empty-state line shows only while the map draws no pin at all. */
export const MAP_PINS_CAPTION = "Pins only. Numbers follow the days, left to right.";
export function mapCaptionFor(locatedPins: number): string {
  return locatedPins > 0 ? MAP_PINS_CAPTION : R3_LANDING_COPY.pinsAppear;
}
