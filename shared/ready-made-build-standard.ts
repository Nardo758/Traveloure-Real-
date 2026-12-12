/**
 * THE READY-MADE BUILD STANDARD (board-ready-made-builder, round 2, part 8; Dec 11 2026).
 *
 * ONE pure function over the build, read by the author's meter, the submit gate and the admin approval:
 *   - 13 standard items: 3 that must be met to submit (not scored) and 10 that are scored;
 *   - a quality score out of 100: ten items, 10 points each, a "Check" counts 5;
 *   - the round 1 blocks: a stop off the map, a stop that starts after closing on every weekday, and a leg that
 *     can't be made in time. Missing opening hours only warns, and so does closing on some weekdays.
 *
 * Nothing here reads a database or the network. The server gathers the rows and calls `evaluateBuildStandard`.
 * A fact the build does not hold is never guessed: a day with no times is not judged for meals, a stop with no
 * stored hours can never trip the closing rule, and a price with too few plans to compare with counts as met.
 */
import { parseDayHours } from "./optimizer-lead";
import { unreachableStops, wallClockMinutes, departure, type ReachLeg } from "./leg-reachability";
import { isLodgingItem } from "./where-to-stay";
import { isMealOnYourOwn, stopNeedsMapPoint } from "./ready-made-stop-rules";
import { readyMadeCoverReady, READY_MADE_COVER_MISSING } from "./ready-made-listing-inputs";
import { readyMadeTransportAnswered, readGoodToKnow } from "./ready-made-extras";

/** The minimum score to submit when admin config holds none. */
export const READY_MADE_MIN_QUALITY_SCORE_DEFAULT = 70;
/** `platform_settings` key for the minimum score. */
export const READY_MADE_MIN_QUALITY_SCORE_SETTING = "ready_made_min_quality_score";
export const STANDARD_POINTS_MET = 10;
export const STANDARD_POINTS_CHECK = 5;
export const STANDARD_MAX_TIMED_STOPS_PER_DAY = 5;
export const STANDARD_MIN_ROOM_MINUTES = 15;
export const STANDARD_MIN_TIPS = 3;
/** Price sense is judged only with at least this many other approved plans in the city. */
export const PRICE_SENSE_MIN_COMPARABLES = 5;
/** "Well above" is more than this many times the typical price per day; "well below" is under its inverse. */
export const PRICE_SENSE_FACTOR = 2;

/** Admin config's stored value as a whole number from 0 to 100, else the default. Pure. */
export function parseMinQualityScore(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : READY_MADE_MIN_QUALITY_SCORE_DEFAULT;
}

export type StandardStatus = "met" | "missing" | "check";
export const STANDARD_STATUS_LABEL: Record<StandardStatus, string> = { met: "Met", missing: "Missing", check: "Check" };

export const STANDARD_MUST_KEYS = ["stop_location", "licensed_cover", "transport_answered"] as const;
export const STANDARD_SCORED_KEYS = [
  "start_end_point", "stops_per_day", "meals", "description", "length",
  "fixed_time", "where_to_stay", "tips", "season_note", "price_sense",
] as const;
export type StandardKey = (typeof STANDARD_MUST_KEYS)[number] | (typeof STANDARD_SCORED_KEYS)[number];

export const STANDARD_LABEL: Record<StandardKey, string> = {
  stop_location: "Stop location",
  licensed_cover: "Licensed cover",
  transport_answered: "Transport answered",
  start_end_point: "Start and end point per day",
  stops_per_day: "Stops per day, with room between",
  meals: "Meals",
  description: "Description",
  length: "Length",
  fixed_time: "Fixed time where needed",
  where_to_stay: "Where to stay",
  tips: "Tips",
  season_note: "Season or weather note",
  price_sense: "Price sense",
};

/** What a met item says. */
export const STANDARD_MET_LINE: Record<StandardKey, string> = {
  stop_location: "Every stop is on the map.",
  licensed_cover: "The cover has its credit.",
  transport_answered: "Transport between stops is answered.",
  start_end_point: "Each day starts and ends at a stop on the map.",
  stops_per_day: "Each day has room between its stops.",
  meals: "Every day names its meals.",
  description: "Every stop has a description.",
  length: "Every stop has a length.",
  fixed_time: "Every timed entry has a fixed time.",
  where_to_stay: "Every night has a place to stay.",
  tips: "Good to know has at least 3 tips.",
  season_note: "Best season is set.",
  price_sense: "The price is in line with similar plans.",
};
export const PRICE_SENSE_NOT_JUDGED = "Too few similar plans to compare with yet.";
export const STANDARD_TRANSPORT_LINE = "Say whether transport between stops is included.";

/** Where a line's link takes the author. `field` names a listing panel field; the ids name a stop, a leg or a day. */
export type StandardField = "cover" | "transport" | "tips" | "season" | "price";
export interface StandardLine {
  requirement: string;
  message: string;
  /** The link's words ("Set its location", "Open day 2"). */
  action?: string;
  field?: StandardField;
  dayNumber?: number;
  itemId?: string;
  fromItemId?: string;
  toItemId?: string;
  legId?: string;
}

export interface StandardItem {
  key: StandardKey;
  label: string;
  scored: boolean;
  status: StandardStatus;
  /** 0, 5 or 10 for a scored item; always 0 for an item that must be met. */
  points: number;
  /** The fix lines; empty when met. */
  lines: StandardLine[];
  /** The one sentence shown when met. */
  metLine: string;
}

export interface BuildStandardStop {
  id: string;
  title: string;
  dayNumber: number | null;
  itemType?: string | null;
  latitude?: unknown;
  longitude?: unknown;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
  description?: string | null;
  bookingId?: string | null;
}

export interface BuildStandardInput {
  listing: {
    durationDays: number;
    market?: string | null;
    priceCents?: number | null;
    bestSeason?: string | null;
    goodToKnow?: unknown;
    transportState?: unknown;
    heroImageUrl?: string | null;
    heroImageAuthor?: string | null;
    heroImageLicence?: string | null;
    heroImageSource?: string | null;
  };
  /** The build's stops in plan order. */
  stops: readonly BuildStandardStop[];
  /** The build's own legs with their minutes. */
  legs: readonly ReachLeg[];
  /** Stop id → stored official or person-checked weekly hours lines. A stop absent from the map has none. */
  hoursByStop?: ReadonlyMap<string, readonly string[]>;
  /** Stops with a stored timed-entry fact. */
  timedEntryStopIds?: ReadonlySet<string>;
  /** Price per day, in cents, of the other approved plans in the same city. */
  comparablePerDayCents?: readonly number[];
  /** The minimum score to submit, from admin config. */
  minimumScore?: number;
}

export interface BuildStandardResult {
  /** The three items that must be met, then the ten scored items: 13 in all. */
  items: StandardItem[];
  metCount: number;
  itemCount: number;
  score: number;
  maxScore: number;
  minimumScore: number;
  scoreMet: boolean;
  /** Lines that stop a submit and an approval. */
  blocks: StandardLine[];
  /** Lines worth checking that never stop a submit. */
  warnings: StandardLine[];
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function onMap(s: BuildStandardStop): boolean {
  const la = Number(s.latitude);
  const ln = Number(s.longitude);
  return s.latitude != null && s.longitude != null && s.latitude !== "" && s.longitude !== "" && Number.isFinite(la) && Number.isFinite(ln) && !(la === 0 && ln === 0);
}
function isStay(s: BuildStandardStop): boolean {
  const t = String(s.itemType ?? "").toLowerCase();
  return t === "hotel" || t === "lodging" || t === "stay" || isLodgingItem({ type: s.itemType ?? null, title: s.title });
}
function isMealStop(s: BuildStandardStop): boolean {
  const t = String(s.itemType ?? "").toLowerCase();
  return isMealOnYourOwn(s) || t === "dining" || t === "restaurant" || t === "food" || t === "meal";
}
function clock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function list(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
function endMinute(s: BuildStandardStop): number | null {
  const d = departure(s as any);
  return d && d.basis !== "start_only" ? d.at : null;
}

/** The day's meal windows, in minutes after midnight. A meal stop that starts inside a window names that meal. */
export const MEAL_WINDOWS = [
  { meal: "lunch", from: 11 * 60, to: 14 * 60 + 30, needFrom: 12 * 60, needTo: 13 * 60 + 30 },
  { meal: "dinner", from: 17 * 60 + 30, to: 21 * 60, needFrom: 18 * 60 + 30, needTo: 19 * 60 + 30 },
] as const;

/**
 * One stop against its stored weekly hours: the weekdays it starts at or after closing. Pure.
 * A weekday whose line is missing, unreadable, "Closed" or "Open 24 hours" is not counted either way, so a stop
 * with no readable day can never trip the rule.
 */
export function afterClosingDays(startMin: number, descriptions: readonly string[]): { late: number[]; readable: number; closesAt: number | null } {
  const late: number[] = [];
  let readable = 0;
  let closesAt: number | null = null;
  for (let wd = 0; wd < 7; wd++) {
    const h = parseDayHours(descriptions, wd);
    if (!h || h.kind !== "ranges") continue;
    readable += 1;
    const lastClose = Math.max(...h.ranges.map(([, e]) => e));
    if (startMin >= lastClose) {
      late.push(wd);
      closesAt = closesAt === null ? lastClose : Math.min(closesAt, lastClose);
    }
  }
  return { late, readable, closesAt };
}

/** The price sense reading: null when it is not judged. Pure. */
export function priceSense(priceCents: number | null | undefined, durationDays: number, comparablePerDayCents: readonly number[] | undefined): "above" | "below" | "in_line" | null {
  const others = (comparablePerDayCents ?? []).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (typeof priceCents !== "number" || priceCents <= 0 || durationDays < 1 || others.length < PRICE_SENSE_MIN_COMPARABLES) return null;
  const mid = others.length % 2 ? others[(others.length - 1) / 2] : (others[others.length / 2 - 1] + others[others.length / 2]) / 2;
  const perDay = priceCents / durationDays;
  if (perDay > mid * PRICE_SENSE_FACTOR) return "above";
  if (perDay < mid / PRICE_SENSE_FACTOR) return "below";
  return "in_line";
}

export function evaluateBuildStandard(input: BuildStandardInput): BuildStandardResult {
  const days = Math.max(1, Math.floor(Number(input.listing.durationDays) || 1));
  const stops = input.stops.filter((s) => typeof s.dayNumber === "number" && s.dayNumber >= 1);
  const byDay = new Map<number, BuildStandardStop[]>();
  for (const s of stops) byDay.set(s.dayNumber!, [...(byDay.get(s.dayNumber!) ?? []), s]);
  const dayNumbers = Array.from({ length: days }, (_, i) => i + 1);
  const blocks: StandardLine[] = [];
  const warnings: StandardLine[] = [];
  const lines: Record<StandardKey, StandardLine[]> = Object.fromEntries([...STANDARD_MUST_KEYS, ...STANDARD_SCORED_KEYS].map((k) => [k, []])) as any;
  const checkOnly = new Set<StandardKey>();

  // Must be met: stop location. A meal on your own has no map location by design.
  for (const s of stops) {
    if (!stopNeedsMapPoint(s) || onMap(s)) continue;
    lines.stop_location.push({ requirement: "stop_location", message: `${s.title} is not on the map.`, action: "Set its location", dayNumber: s.dayNumber!, itemId: s.id });
  }
  // Must be met: licensed cover, transport answered. The ONE rule each, shared with the listing panel.
  if (!readyMadeCoverReady(input.listing)) {
    lines.licensed_cover.push({ requirement: "hero", message: READY_MADE_COVER_MISSING, action: "Choose a cover photo", field: "cover" });
  }
  if (!readyMadeTransportAnswered(input.listing)) {
    lines.transport_answered.push({ requirement: "transport", message: STANDARD_TRANSPORT_LINE, action: "Go to transport", field: "transport" });
  }

  // Round 1 blocks beyond the three above: after closing on every weekday, and a leg that can't be made in time.
  for (const s of stops) {
    const start = wallClockMinutes(s.startTime);
    const hours = input.hoursByStop?.get(s.id);
    if (!stopNeedsMapPoint(s) || isStay(s)) continue;
    if (!hours || hours.length === 0) {
      if (onMap(s)) warnings.push({ requirement: "hours", message: `${s.title} has no opening hours checked. You can still submit.`, dayNumber: s.dayNumber!, itemId: s.id });
      continue;
    }
    if (start === null) continue;
    const r = afterClosingDays(start, hours);
    if (r.late.length === 0 || r.closesAt === null) continue;
    if (r.readable === 7 && r.late.length === 7) {
      blocks.push({ requirement: "after_closing", message: `${s.title} starts at ${clock(start)}, after it closes at ${clock(r.closesAt)}.`, action: "Change the time", dayNumber: s.dayNumber!, itemId: s.id });
    } else {
      warnings.push({
        requirement: "after_closing_some_days",
        message: `${s.title} starts at ${clock(start)}, after it closes on ${list(r.late.map((d) => WEEKDAY_NAMES[d]))}. Buyers traveling on those days will miss it.`,
        dayNumber: s.dayNumber!,
        itemId: s.id,
      });
    }
  }
  const reach = unreachableStops(stops as any, input.legs).unreachable;
  for (const u of reach) {
    const gap = Math.max(0, u.gapMinutes);
    blocks.push({
      requirement: "reachability",
      message: `You can't get from ${u.fromTitle} to ${u.toTitle} in time. The leg takes ${u.legMinutes} min and there are ${gap} min between them.`,
      action: "Open the leg",
      dayNumber: u.dayNumber,
      fromItemId: u.fromItemId,
      toItemId: u.toItemId,
      legId: u.legId,
    });
  }

  // Scored 1: start and end point per day.
  for (const d of dayNumbers) {
    const mapStops = (byDay.get(d) ?? []).filter(stopNeedsMapPoint);
    if (mapStops.length === 0) continue; // an empty day is the gate's own "no items" block
    if (!onMap(mapStops[0])) lines.start_end_point.push({ requirement: "start_point", message: `Day ${d} has no start point. Put its first stop on the map.`, action: `Open day ${d}`, dayNumber: d, itemId: mapStops[0].id });
    const last = mapStops[mapStops.length - 1];
    if (!onMap(last)) lines.start_end_point.push({ requirement: "end_point", message: `Day ${d} has no end point. Put its last stop on the map.`, action: `Open day ${d}`, dayNumber: d, itemId: last.id });
  }

  // Scored 2: at most 5 timed stops per day, with at least 15 min between them after travel. A Check, never Missing.
  const legMinutes = new Map<string, number>();
  for (const leg of input.legs) {
    const m = Number(leg.estimatedDurationMinutes);
    if (leg.fromActivityId && leg.toActivityId && Number.isFinite(m) && m > 0) legMinutes.set(`${leg.fromActivityId}>${leg.toActivityId}`, m);
  }
  for (const d of dayNumbers) {
    const dayStops = byDay.get(d) ?? [];
    const timed = dayStops.filter((s) => wallClockMinutes(s.startTime) !== null && !isMealOnYourOwn(s));
    if (timed.length > STANDARD_MAX_TIMED_STOPS_PER_DAY) {
      lines.stops_per_day.push({ requirement: "stops_per_day", message: `Day ${d} has ${timed.length} timed stops. Keep it to ${STANDARD_MAX_TIMED_STOPS_PER_DAY} so there is room between them.`, action: `Open day ${d}`, dayNumber: d });
    }
    for (let i = 0; i < dayStops.length - 1; i++) {
      const a = dayStops[i];
      const b = dayStops[i + 1];
      const leave = endMinute(a);
      const arrive = wallClockMinutes(b.startTime);
      if (leave === null || arrive === null) continue;
      const room = arrive - leave - (legMinutes.get(`${a.id}>${b.id}`) ?? 0);
      // A leg that can't be made at all is the reachability block above, not a second line here.
      if (room >= 0 && room < STANDARD_MIN_ROOM_MINUTES) {
        lines.stops_per_day.push({ requirement: "room_between", message: `Day ${d} has less than ${STANDARD_MIN_ROOM_MINUTES} min between ${a.title} and ${b.title} after travel.`, action: `Open day ${d}`, dayNumber: d, fromItemId: a.id, toItemId: b.id });
      }
    }
  }
  checkOnly.add("stops_per_day");

  // Scored 3: meals. A day is asked for a meal only when its timed stops run through that meal's hours.
  for (const d of dayNumbers) {
    const dayStops = byDay.get(d) ?? [];
    const starts = dayStops.map((s) => wallClockMinutes(s.startTime)).filter((m): m is number => m !== null);
    if (starts.length === 0) continue; // no times: not judged
    const first = Math.min(...starts);
    const last = Math.max(...dayStops.map((s) => endMinute(s) ?? wallClockMinutes(s.startTime) ?? -1));
    const meals = dayStops.filter(isMealStop);
    const untimedMeals = meals.filter((s) => wallClockMinutes(s.startTime) === null).length;
    let spare = untimedMeals;
    for (const w of MEAL_WINDOWS) {
      if (!(first <= w.needFrom && last >= w.needTo)) continue;
      const named = meals.some((s) => { const m = wallClockMinutes(s.startTime); return m !== null && m >= w.from && m <= w.to; });
      if (named) continue;
      if (spare > 0) { spare -= 1; continue; }
      lines.meals.push({ requirement: "meals", message: `Day ${d} has no ${w.meal}. Add a meal stop or mark it as on your own.`, action: `Open day ${d}`, dayNumber: d });
    }
  }

  // Scored 4 and 5: every stop has a description and a length. A meal on your own needs neither.
  for (const s of stops) {
    if (isMealOnYourOwn(s)) continue;
    if (!String(s.description ?? "").trim()) lines.description.push({ requirement: "description", message: `${s.title} has no description.`, action: "Open the stop", dayNumber: s.dayNumber!, itemId: s.id });
    const hasLength = (typeof s.durationMinutes === "number" && s.durationMinutes > 0) || (wallClockMinutes(s.startTime) !== null && wallClockMinutes(s.endTime) !== null);
    if (!hasLength && !isStay(s)) lines.length.push({ requirement: "length", message: `${s.title} has no length.`, action: "Open the stop", dayNumber: s.dayNumber!, itemId: s.id });
  }

  // Scored 6: a stop with a stored timed-entry fact, or a booked slot, needs a start time.
  for (const s of stops) {
    const timedEntry = input.timedEntryStopIds?.has(s.id) || !!s.bookingId;
    if (timedEntry && wallClockMinutes(s.startTime) === null) {
      lines.fixed_time.push({ requirement: "fixed_time", message: `${s.title} needs a fixed time. It takes timed entry.`, action: "Open the stop", dayNumber: s.dayNumber!, itemId: s.id });
    }
  }

  // Scored 7: a stay stop on the day of every night. A one-day plan has no night.
  for (let night = 1; night < days; night++) {
    if ((byDay.get(night) ?? []).some(isStay)) continue;
    lines.where_to_stay.push({ requirement: "where_to_stay", message: `Night ${night} has no place to stay. Add a stay or name the area.`, action: `Open day ${night}`, dayNumber: night });
  }

  // Scored 8 and 9: tips and the season note.
  const tips = readGoodToKnow(input.listing.goodToKnow)?.length ?? 0;
  if (tips < STANDARD_MIN_TIPS) lines.tips.push({ requirement: "tips", message: `Add at least ${STANDARD_MIN_TIPS} tips. You have ${tips}.`, action: "Go to Good to know", field: "tips" });
  if (!String(input.listing.bestSeason ?? "").trim()) lines.season_note.push({ requirement: "season_note", message: "Add a season or weather note.", action: "Go to best season", field: "season" });

  // Scored 10: price sense. A Check, never Missing; not judged with too few plans to compare with.
  const sense = priceSense(input.listing.priceCents, days, input.comparablePerDayCents);
  if (sense === "above" || sense === "below") {
    const where = String(input.listing.market ?? "").trim();
    lines.price_sense.push({
      requirement: "price_sense",
      message: `The price is well ${sense} similar ${days}-day plans${where ? ` in ${where}` : ""}. Check it.`,
      action: "Go to price",
      field: "price",
    });
  }
  checkOnly.add("price_sense");

  const item = (key: StandardKey, scored: boolean): StandardItem => {
    const own = lines[key];
    const status: StandardStatus = own.length === 0 ? "met" : scored && checkOnly.has(key) ? "check" : "missing";
    const points = !scored ? 0 : status === "met" ? STANDARD_POINTS_MET : status === "check" ? STANDARD_POINTS_CHECK : 0;
    const metLine = key === "price_sense" && sense === null ? PRICE_SENSE_NOT_JUDGED : STANDARD_MET_LINE[key];
    return { key, label: STANDARD_LABEL[key], scored, status, points, lines: own, metLine };
  };
  const items = [...STANDARD_MUST_KEYS.map((k) => item(k, false)), ...STANDARD_SCORED_KEYS.map((k) => item(k, true))];
  const score = items.reduce((n, i) => n + i.points, 0);
  const minimumScore = parseMinQualityScore(input.minimumScore);
  // The must-be-met items block with their own lines, ahead of the round 1 blocks.
  const mustBlocks = items.filter((i) => !i.scored).flatMap((i) => i.lines);
  return {
    items,
    metCount: items.filter((i) => i.status === "met").length,
    itemCount: items.length,
    score,
    maxScore: STANDARD_SCORED_KEYS.length * STANDARD_POINTS_MET,
    minimumScore,
    scoreMet: score >= minimumScore,
    blocks: [...mustBlocks, ...blocks],
    warnings,
  };
}

/** The gate's line when the score is under the minimum, or null. One spelling for submit, approval and the meter. */
export function scoreShortfallLine(result: Pick<BuildStandardResult, "score" | "minimumScore" | "scoreMet">): StandardLine | null {
  return result.scoreMet ? null : { requirement: "quality_score", message: `Quality score ${result.score} of 100. You need ${result.minimumScore} to submit.` };
}

export const STANDARD_COPY = {
  title: "Build standard",
  mustHeading: "Must be met to submit",
  scoredHeading: "Counted in the quality score",
  scoreTitle: "Quality score",
  scoreRule: "Ten items, 10 points each. A \"Check\" counts 5. Items that must be met are not scored.",
  ready: "Ready to publish",
  fixHeading: "Fix before you submit",
  worthChecking: "Worth checking",
  allClear: "Everything checks out. You can submit.",
  sameCheck: "The same check runs when our team approves the listing.",
} as const;
export function scoreOutOf(score: number): string { return `${score} of 100`; }
export function scoreNeeded(minimum: number): string { return `You need ${minimum} to submit.`; }
export function standardMetSummary(met: number, total: number): string { return `${met} of ${total} standard items met.`; }
