/**
 * The adaptive AI planner's plan state, its open slots and its one flat price (Leon, Dec 11 2026; board
 * board-adaptive-ai-planner, D1, D3, D4, D8).
 *
 * Pure. ONE rule answers "what would the planner do on this plan"; the button, the preview and the charge read it.
 *   empty      no stops in a day and nothing to build around   -> build from scratch
 *   anchored   something to build around and no other stops    -> build around the anchor
 *   partial    stops, and at least one open slot or meal       -> fill the gaps
 *   full       stops, and nothing open                         -> optimize
 *   ready_made a bought ready-made plan                        -> the planner is not offered
 * The price is the same at every level (Q1) and is 0 when a Trip Pass covers the plan (Q3). No amount lives here.
 */
import { wallClockMinutes } from "./leg-reachability";
import type { PlanAnchor, StopFacts } from "./stop-logistics";

export const PLAN_STATES = ["empty", "anchored", "partial", "full", "ready_made"] as const;
export type PlanState = (typeof PLAN_STATES)[number];

export const AI_PLANNER_LEVELS = ["build_from_scratch", "build_around_anchor", "fill_gaps", "optimize"] as const;
export type AiPlannerLevel = (typeof AI_PLANNER_LEVELS)[number];

const LEVEL_FOR: Record<PlanState, AiPlannerLevel | null> = {
  empty: "build_from_scratch",
  anchored: "build_around_anchor",
  partial: "fill_gaps",
  full: "optimize",
  ready_made: null,
};

export function levelForState(state: PlanState): AiPlannerLevel | null {
  return LEVEL_FOR[state];
}

export const DAYPARTS = ["morning", "afternoon", "evening"] as const;
export type Daypart = (typeof DAYPARTS)[number];
export const MEALS = ["lunch", "dinner"] as const;
export type Meal = (typeof MEALS)[number];

const NOON = 12 * 60;
const EVENING = 17 * 60;

export function daypartOf(minutes: number): Daypart {
  return minutes < NOON ? "morning" : minutes < EVENING ? "afternoon" : "evening";
}

/** Lunch is a meal starting 11:00 to 15:00, dinner one starting 17:00 to 22:00. */
export function mealOf(minutes: number): Meal | null {
  if (minutes >= 11 * 60 && minutes < 15 * 60) return "lunch";
  if (minutes >= 17 * 60 && minutes < 22 * 60) return "dinner";
  return null;
}

export interface DaySlots {
  dayNumber: number;
  openDayparts: Daypart[];
  openMeals: Meal[];
}

/**
 * A day's open slots, from its stops' times (D4). A meal fills its meal and not a daypart. A stop with no time
 * fills the first slot still open, since it will take one of them. Stays and transport fill nothing.
 */
export function daySlots(stops: readonly StopFacts[], dayNumber: number): DaySlots {
  const parts = new Set<Daypart>();
  const meals = new Set<Meal>();
  let untimedStops = 0;
  let untimedMeals = 0;
  for (const s of stops) {
    if (s.dayNumber !== dayNumber || s.kind === "stay" || s.kind === "transport") continue;
    const at = wallClockMinutes(s.startTime);
    if (s.kind === "meal") {
      const m = at == null ? null : mealOf(at);
      if (m) meals.add(m);
      else untimedMeals += 1;
    } else if (at == null) untimedStops += 1;
    else parts.add(daypartOf(at));
  }
  const openDayparts = DAYPARTS.filter((p) => !parts.has(p)).slice(untimedStops);
  const openMeals = MEALS.filter((m) => !meals.has(m)).slice(untimedMeals);
  return { dayNumber, openDayparts, openMeals };
}

export interface PlanStateResult {
  state: PlanState;
  level: AiPlannerLevel | null;
  dayCount: number;
  days: DaySlots[];
  openSlots: number;
  openMeals: number;
  /** Stops in a day. Ideas have no day and are not counted. */
  stopCount: number;
  anchorCount: number;
}

export function classifyPlanState(input: {
  boughtReadyMade: boolean;
  /** The plan's number of days, when its dates say. Otherwise the highest day a stop sits in, and at least 1. */
  dayCount: number | null;
  stops: readonly StopFacts[];
  anchors: readonly PlanAnchor[];
}): PlanStateResult {
  const inDays = input.stops.filter((s) => s.dayNumber != null && s.kind !== "stay" && s.kind !== "transport");
  const highest = inDays.reduce((n, s) => Math.max(n, s.dayNumber as number), 0);
  const dayCount = Math.max(1, Math.min(60, Math.max(Number.isInteger(input.dayCount) ? (input.dayCount as number) : 0, highest)));
  const days = Array.from({ length: dayCount }, (_, i) => daySlots(input.stops, i + 1));
  const openSlots = days.reduce((n, d) => n + d.openDayparts.length, 0);
  const openMeals = days.reduce((n, d) => n + d.openMeals.length, 0);
  const anchorStops = new Set(input.anchors.map((a) => a.stopId).filter(Boolean) as string[]);
  const otherStops = inDays.filter((s) => !anchorStops.has(s.id)).length;
  const state: PlanState = input.boughtReadyMade
    ? "ready_made"
    : otherStops === 0
      ? input.anchors.length === 0
        ? "empty"
        : "anchored"
      : openSlots + openMeals > 0
        ? "partial"
        : "full";
  return { state, level: levelForState(state), dayCount, days, openSlots, openMeals, stopCount: inDays.length, anchorCount: input.anchors.length };
}

export interface AiPlannerPrice {
  /** The flat price from the admin fee config, in cents. The same at every level. */
  priceCents: number;
  /** What this plan is charged: the price, or 0 under a Trip Pass. */
  chargeCents: number;
  coveredByTripPass: boolean;
  currency: "USD";
}

export function aiPlannerPrice(input: { flatCents: number; coveredByTripPass: boolean }): AiPlannerPrice {
  if (!Number.isInteger(input.flatCents) || input.flatCents <= 0) throw new Error("ai planner price: the flat fee must be a positive whole number of cents");
  return { priceCents: input.flatCents, chargeCents: input.coveredByTripPass ? 0 : input.flatCents, coveredByTripPass: input.coveredByTripPass, currency: "USD" };
}
