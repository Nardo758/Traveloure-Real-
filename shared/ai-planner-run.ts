/**
 * The adaptive AI planner's paid run: what it adds and moves, the before/after diff, the undo window and the charge
 * basis (Leon, Dec 11 2026; board board-adaptive-ai-planner D5 to D8, Q1 to Q4, Q8).
 *
 * Pure. No database, no network, no amount. The service (server/services/ai-planner-run.service.ts) reads the plan
 * and the candidates and writes what this module decides.
 *
 *   - Candidates are taken in one order: our catalog, then sites we index, then Google.
 *   - A Google stop goes in only with coordinates to pin on our own map (Q8); one without is skipped and named.
 *   - Build and fill only ADD, into open slots and meals. Only optimize MOVES. Nothing is ever removed.
 *   - A booked, pinned or expert stop never moves.
 *   - Undo is open for 10 seconds and returns no money (Q4); the 24 hour free re-run covers another run.
 */
import { stampItemSourceClass } from "./content-tiers";
import { wallClockMinutes } from "./leg-reachability";
import type { AiPlannerLevel, DaySlots, Daypart, Meal } from "./plan-state";
import {
  metresBetween,
  paidResultVerdict,
  stopSourceLabel,
  type LogisticsPoint,
  type StopFacts,
  type StopSourceKindValue,
} from "./stop-logistics";

export const AI_PLANNER_UNDO_SECONDS = 10;
/** The same 24 hours the optimizer's free re-run uses (server/services/optimizer-run-authorization.ts). */
export const AI_PLANNER_FREE_RERUN_MS = 24 * 60 * 60 * 1000;

/** `plan_proposals.status` values of a planner run. App-enforced, no CHECK. The Ask AI rails act only on their own. */
export const AI_PLANNER_RUN_PENDING = "run_pending";
export const AI_PLANNER_RUN_APPLIED = "run_applied";
export const AI_PLANNER_RUN_UNDONE = "run_undone";
export const AI_PLANNER_RUN_STATUSES = [AI_PLANNER_RUN_PENDING, AI_PLANNER_RUN_APPLIED, AI_PLANNER_RUN_UNDONE] as const;
export function isAiPlannerRunStatus(v: unknown): boolean {
  return typeof v === "string" && (AI_PLANNER_RUN_STATUSES as readonly string[]).includes(v);
}

export const AI_PLANNER_UNDO_EXPIRED_MESSAGE = "The 10 seconds to undo this run have passed. Your plan stays as it is now.";
export const AI_PLANNER_NOTHING_TO_DO_MESSAGE = "There is nothing to add or move on this plan right now. You have not been charged.";
export const AI_PLANNER_DATES_NEEDED_MESSAGE = "Add dates so we know how many days to build.";
export const AI_PLANNER_OWNER_ONLY_MESSAGE = "Only the plan's owner can run the AI planner.";
export const AI_PLANNER_AREA_NOT_IN_CITY_MESSAGE = "Pick a neighborhood in this plan's city.";

export interface PlannerCandidate {
  /** Stable within a run: the source row, e.g. `gem:<id>`. */
  key: string;
  title: string;
  kind: "stop" | "meal";
  point: LogisticsPoint | null;
  sourceKind: StopSourceKindValue;
  /** The indexed site's name, for `indexed`. */
  site?: string | null;
  hoursChecked?: boolean;
  locationName?: string | null;
  contentType?: string | null;
  contentId?: string | null;
  providerServiceId?: string | null;
}

export interface PlannedAddition {
  key: string;
  title: string;
  itemType: "activity" | "meal";
  dayNumber: number;
  startTime: string;
  slot: Daypart | Meal;
  point: LogisticsPoint | null;
  sourceKind: StopSourceKindValue;
  sourceLabel: string;
  hoursLabel: string | null;
  locationName: string | null;
  contentType: string | null;
  contentId: string | null;
  providerServiceId: string | null;
}

export interface PlannedMove {
  itemId: string;
  title: string;
  dayNumber: number;
  fromStartTime: string;
  toStartTime: string;
}

export interface PlannerRunPlan {
  level: AiPlannerLevel;
  additions: PlannedAddition[];
  moves: PlannedMove[];
  skipped: Array<{ title: string; sourceKind: StopSourceKindValue; reason: "no_coordinates" }>;
  /** Open slots and meals nothing was found for. */
  unfilled: number;
}

const SLOT_TIME: Record<Daypart | Meal, string> = { morning: "10:00", lunch: "12:30", afternoon: "14:30", dinner: "18:30", evening: "20:00" };
const SOURCE_ORDER: Record<StopSourceKindValue, number> = { catalog: 0, indexed: 1, google: 2 };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Catalog first, then indexed sites, then Google; inside a source, nearest the centre first. */
export function orderCandidates(candidates: readonly PlannerCandidate[], centre: LogisticsPoint | null): PlannerCandidate[] {
  const far = Number.MAX_SAFE_INTEGER;
  return candidates
    .map((c, i) => ({ c, i, d: centre && c.point ? metresBetween(centre, c.point) : far }))
    .sort((a, b) => SOURCE_ORDER[a.c.sourceKind] - SOURCE_ORDER[b.c.sourceKind] || a.d - b.d || a.i - b.i)
    .map((x) => x.c);
}

function toAddition(c: PlannerCandidate, dayNumber: number, slot: Daypart | Meal): PlannedAddition {
  return {
    key: c.key,
    title: c.title.trim(),
    itemType: c.kind === "meal" ? "meal" : "activity",
    dayNumber,
    startTime: SLOT_TIME[slot],
    slot,
    point: c.point,
    sourceKind: c.sourceKind,
    sourceLabel: stopSourceLabel(c.sourceKind, c.site),
    hoursLabel: paidResultVerdict({ sourceKind: c.sourceKind, point: c.point, hoursChecked: c.hoursChecked === true }).hoursLabel,
    locationName: c.locationName ?? null,
    contentType: c.contentType ?? null,
    contentId: c.contentId ?? null,
    providerServiceId: c.providerServiceId ?? null,
  };
}

/** Within a day, the stops no rule protects swap among their own start times so the day runs nearest to nearest. */
export function planOptimizeMoves(stops: readonly StopFacts[], centre: LogisticsPoint | null): PlannedMove[] {
  const moves: PlannedMove[] = [];
  const days = Array.from(new Set(stops.map((s) => s.dayNumber).filter((d): d is number => d != null))).sort((a, b) => a - b);
  for (const day of days) {
    const free = stops
      .filter((s) => s.dayNumber === day && s.kind === "stop" && !s.fixed && !s.isEvent && s.point && wallClockMinutes(s.startTime) != null && !s.endTime)
      .sort((a, b) => (wallClockMinutes(a.startTime) as number) - (wallClockMinutes(b.startTime) as number));
    if (free.length < 2) continue;
    const times = free.map((s) => s.startTime as string);
    const left = [...free];
    const order: StopFacts[] = [];
    let at = centre ?? (left[0].point as LogisticsPoint);
    if (!centre) order.push(left.shift() as StopFacts);
    while (left.length) {
      let best = 0;
      for (let i = 1; i < left.length; i++) if (metresBetween(at, left[i].point as LogisticsPoint) < metresBetween(at, left[best].point as LogisticsPoint)) best = i;
      const next = left.splice(best, 1)[0];
      order.push(next);
      at = next.point as LogisticsPoint;
    }
    order.forEach((s, i) => {
      if (s.startTime !== times[i]) moves.push({ itemId: s.id, title: s.title, dayNumber: day, fromStartTime: s.startTime as string, toStartTime: times[i] });
    });
  }
  return moves;
}

/** What one run does to the plan. */
export function planRun(input: {
  level: AiPlannerLevel;
  stops: readonly StopFacts[];
  days: readonly DaySlots[];
  centre: LogisticsPoint | null;
  candidates: readonly PlannerCandidate[];
}): PlannerRunPlan {
  if (input.level === "optimize") {
    return { level: input.level, additions: [], moves: planOptimizeMoves(input.stops, input.centre), skipped: [], unfilled: 0 };
  }
  const onPlan = new Set(input.stops.map((s) => norm(s.title)));
  const skipped: PlannerRunPlan["skipped"] = [];
  const pool: PlannerCandidate[] = [];
  const seen = new Set<string>();
  for (const c of orderCandidates(input.candidates, input.centre)) {
    const name = norm(c.title);
    if (!name || onPlan.has(name) || seen.has(name)) continue;
    seen.add(name);
    const verdict = paidResultVerdict({ sourceKind: c.sourceKind, point: c.point, hoursChecked: c.hoursChecked === true });
    if (!verdict.include) skipped.push({ title: c.title.trim(), sourceKind: c.sourceKind, reason: "no_coordinates" });
    else pool.push(c);
  }
  const take = (kind: "stop" | "meal") => {
    const i = pool.findIndex((c) => c.kind === kind);
    return i < 0 ? null : pool.splice(i, 1)[0];
  };
  const additions: PlannedAddition[] = [];
  let unfilled = 0;
  for (const day of input.days) {
    const slots: Array<Daypart | Meal> = [...day.openDayparts, ...day.openMeals];
    for (const slot of slots) {
      const c = take(slot === "lunch" || slot === "dinner" ? "meal" : "stop");
      if (c) additions.push(toAddition(c, day.dayNumber, slot));
      else unfilled += 1;
    }
  }
  additions.sort((a, b) => a.dayNumber - b.dayNumber || a.startTime.localeCompare(b.startTime));
  return { level: input.level, additions, moves: [], skipped, unfilled };
}

export interface PlannerDiff {
  added: Array<{ itemId: string; title: string; dayNumber: number; startTime: string; sourceKind: StopSourceKindValue; sourceLabel: string; hoursLabel: string | null; onMap: boolean }>;
  moved: Array<{ itemId: string; title: string; dayNumber: number; from: string; to: string }>;
  /** Always empty: a run never removes a stop. */
  removed: Array<{ itemId: string; title: string }>;
  kept: { count: number; itemIds: string[] };
  skipped: PlannerRunPlan["skipped"];
  unfilled: number;
}

export function plannerDiff(input: { plan: PlannerRunPlan; addedIds: readonly string[]; stopsBefore: readonly StopFacts[] }): PlannerDiff {
  const movedIds = new Set(input.plan.moves.map((m) => m.itemId));
  const keptIds = input.stopsBefore.filter((s) => s.dayNumber != null && !movedIds.has(s.id)).map((s) => s.id);
  return {
    added: input.plan.additions.map((a, i) => ({
      itemId: input.addedIds[i] ?? "",
      title: a.title,
      dayNumber: a.dayNumber,
      startTime: a.startTime,
      sourceKind: a.sourceKind,
      sourceLabel: a.sourceLabel,
      hoursLabel: a.hoursLabel,
      onMap: a.point != null,
    })),
    moved: input.plan.moves.map((m) => ({ itemId: m.itemId, title: m.title, dayNumber: m.dayNumber, from: m.fromStartTime, to: m.toStartTime })),
    removed: [],
    kept: { count: keptIds.length, itemIds: keptIds },
    skipped: input.plan.skipped,
    unfilled: input.plan.unfilled,
  };
}

export type PlannerRunBasis = "trip_pass" | "free_rerun" | "paid";

/**
 * Why a run may go ahead, in one order: a Trip Pass, then the 24 hour free re-run after a paid run, then a payment
 * that has succeeded. Otherwise it needs paying for. The price is not decided here.
 */
export function resolvePlannerRunBasis(input: {
  coveredByTripPass: boolean;
  lastPaidRunAt: Date | null;
  now: Date;
  paymentSucceeded: boolean;
}): { run: true; basis: PlannerRunBasis } | { run: false; reason: "payment_required" } {
  if (input.coveredByTripPass) return { run: true, basis: "trip_pass" };
  if (input.lastPaidRunAt && input.now.getTime() - input.lastPaidRunAt.getTime() < AI_PLANNER_FREE_RERUN_MS && input.now.getTime() >= input.lastPaidRunAt.getTime()) {
    return { run: true, basis: "free_rerun" };
  }
  if (input.paymentSucceeded) return { run: true, basis: "paid" };
  return { run: false, reason: "payment_required" };
}

/** True while the 10 seconds after a run are still open. */
export function undoWindowOpen(appliedAt: Date | null | undefined, now: Date): boolean {
  if (!appliedAt) return false;
  const age = now.getTime() - appliedAt.getTime();
  return age >= 0 && age <= AI_PLANNER_UNDO_SECONDS * 1000;
}

/** What a run remembers so it can be undone: the ids it added and the times it moved stops from. */
export interface PlannerRunRecord {
  planner: true;
  level: AiPlannerLevel;
  state: string;
  basis: PlannerRunBasis;
  diff: PlannerDiff;
  snapshot: { moved: Array<{ itemId: string; startTime: string }> };
}

// ---- Sources, asked in order ----

export interface CandidateSources {
  catalog: (destination: string) => Promise<PlannerCandidate[]>;
  indexed: (destination: string) => Promise<PlannerCandidate[]>;
  google: (destination: string, need: { stops: number; meals: number }) => Promise<PlannerCandidate[]>;
}

/**
 * The plan of one run, with sources asked in order. Google is asked only for the gaps our catalog and the sites
 * we index left open, and never for an optimize run. A source that fails is reported and treated as empty.
 */
export async function planRunFromSources(
  input: { level: AiPlannerLevel; destination: string; stops: readonly StopFacts[]; days: readonly DaySlots[]; centre: LogisticsPoint | null },
  sources: CandidateSources,
  onSourceError: (source: StopSourceKindValue, err: unknown) => void = () => {},
): Promise<PlannerRunPlan> {
  if (input.level === "optimize") return planRun({ ...input, candidates: [] });
  const safe = (name: StopSourceKindValue, f: () => Promise<PlannerCandidate[]>) =>
    f().catch((err) => {
      onSourceError(name, err);
      return [] as PlannerCandidate[];
    });
  const own = [...(await safe("catalog", () => sources.catalog(input.destination))), ...(await safe("indexed", () => sources.indexed(input.destination)))];
  const first = planRun({ ...input, candidates: own });
  if (first.unfilled === 0) return first;
  const filled = new Set(first.additions.map((a) => `${a.dayNumber}:${a.slot}`));
  let stops = 0;
  let meals = 0;
  for (const d of input.days) {
    for (const s of d.openDayparts) if (!filled.has(`${d.dayNumber}:${s}`)) stops += 1;
    for (const m of d.openMeals) if (!filled.has(`${d.dayNumber}:${m}`)) meals += 1;
  }
  const google = await safe("google", () => sources.google(input.destination, { stops, meals }));
  return google.length ? planRun({ ...input, candidates: [...own, ...google] }) : first;
}

// ---- The item row ----

/**
 * The item row for one stop the run adds. `sourceKind` and `sourceLabel` are set here; no body schema admits
 * them and storage strips them from every generic write.
 */
export function additionRow(tripId: string, a: PlannedAddition, sortOrder: number): Record<string, unknown> {
  return {
    ...stampItemSourceClass({
      tripId,
      title: a.title.slice(0, 255),
      itemType: a.itemType,
      dayNumber: a.dayNumber,
      startTime: a.startTime,
      locationName: a.locationName ? a.locationName.slice(0, 255) : null,
      latitude: a.point ? String(a.point.lat) : null,
      longitude: a.point ? String(a.point.lng) : null,
      // A Google result's point is Google's, and says so. Our own sources do not record where a point came from.
      coordSource: a.point && a.sourceKind === "google" ? "places" : null,
      providerServiceId: a.providerServiceId,
      sortOrder,
      origin: "ai" as const,
    } as any),
    sourceKind: a.sourceKind,
    sourceLabel: a.sourceLabel.slice(0, 120),
  };
}

// ---- The area anchor ----

export const planCityOf = (destination: string | null | undefined) => String(destination ?? "").split(",")[0].trim();

/** True when a neighborhood row's city is the plan's city. Names are compared; nothing is guessed. */
export function neighborhoodInPlanCity(neighborhoodCity: string | null | undefined, destination: string | null | undefined): boolean {
  const a = String(neighborhoodCity ?? "").trim().toLowerCase();
  const b = planCityOf(destination).toLowerCase();
  return a.length > 0 && a === b;
}
