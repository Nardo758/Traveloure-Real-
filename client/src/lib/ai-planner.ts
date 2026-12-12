/**
 * The adaptive AI button and its pre-pay preview card: every word and every show/hide rule (Leon, Dec 11 2026; board
 * board-adaptive-ai-planner section 2). Pure. The numbers are the server's own, from
 * GET /api/trips/:tripId/ai-planner/preview; nothing is counted or priced here.
 *
 * Strings A1 to A27 are board text and stay UNAPPROVED until Leon approves them (WORDING-PROPOSALS.md).
 */
import type { AiPlannerPreview } from "@shared/ai-planner-preview";
import { formatMoneyCents } from "@/lib/optimization-preview";

export type { AiPlannerPreview };

export const AI_PLANNER_QUERY = "draft";

export const AI_PLANNER_COPY = {
  cardLabel: "What this run will do",
  kept: "Kept",
  added: "Added",
  checked: "Checked",
  nothingToKeep: "Nothing to keep yet.",
  travelTimes: "Travel times between stops.",
  hours: "Opening and closing times, where we have them.",
  sourcesLabel: "Where stops come from",
  sources: "Our catalog first, then sites we index, then Google. Each stop says which.",
  onePayment: "One payment for this run. You see every change and can undo it.",
  needsDates: "Add dates so we know how many days to build.",
  notNow: "Not now",
  tripPass: "Included with Trip Pass",
  tripPassLine: "Included with your Trip Pass. You see every change and can undo it.",
  freeRerun: "Free re-run",
  planAround: "Plan around",
  anArea: "An area",
  noArea: "No area",
  chipEvent: "Event",
  chipArea: "Area",
  chipStay: "Staying",
  whatChanged: "What changed",
  moved: "Moved",
  footer: "Booked and pinned stops did not move.",
  undo: "Undo",
  undone: "Run undone. Your plan is back as it was.",
  tagNew: "New",
  tagNotOnMap: "Not on the map",
  openSlot: "Open slot",
  working: "Working on your plan",
  runFailed: "The run did not finish. You have not been charged.",
  done: "Done",
  expert: "Get help from a local expert",
} as const;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The price as the button and the Pay action say it. Zero under a Trip Pass. Empty when the server sent no price. */
export function aiPlannerPriceLabel(preview: Pick<AiPlannerPreview, "price">): string {
  const basis = aiPlannerChargeBasis(preview);
  if (!basis || !preview.price) return "";
  if (basis === "trip_pass") return AI_PLANNER_COPY.tripPass;
  if (basis === "free_rerun") return AI_PLANNER_COPY.freeRerun;
  return formatMoneyCents(preview.price.chargeCents, preview.price.currency);
}

export type AiPlannerChargeBasis = "trip_pass" | "free_rerun" | "pay";

/**
 * What a run on this plan costs, as the server said it: covered by a Trip Pass, inside the free re-run window, or
 * the flat price. A covered run is never written as a zero amount. null: the server sent no price.
 */
export function aiPlannerChargeBasis(preview: Pick<AiPlannerPreview, "price" | "freeRerunUntil">, nowMs: number = Date.now()): AiPlannerChargeBasis | null {
  const p = preview.price;
  if (!p) return null;
  if (p.coveredByTripPass) return "trip_pass";
  const until = preview.freeRerunUntil ? Date.parse(preview.freeRerunUntil) : NaN;
  if (Number.isFinite(until) && until > nowMs) return "free_rerun";
  return "pay";
}

/** The line under the preview's rows: what is paid, and that every change can be undone. */
export function aiPlannerPaymentLine(preview: Pick<AiPlannerPreview, "price" | "freeRerunUntil">, nowMs: number = Date.now()): string {
  const basis = aiPlannerChargeBasis(preview, nowMs);
  if (basis === "trip_pass") return AI_PLANNER_COPY.tripPassLine;
  if (basis === "free_rerun") {
    const until = new Date(preview.freeRerunUntil as string);
    const at = until.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
    return `Free re-run until ${at}. You see every change and can undo it.`;
  }
  return AI_PLANNER_COPY.onePayment;
}

/** The anchor the plan is built around: the strongest one the server listed. */
export function aiPlannerAnchorName(preview: Pick<AiPlannerPreview, "kept">): string {
  return String(preview.kept.anchors[0]?.label ?? "").trim();
}

/** The one adaptive button's words for the plan's state. null: no button (a bought ready-made plan). */
export function aiPlannerButtonLabel(preview: AiPlannerPreview): string | null {
  const anchor = aiPlannerAnchorName(preview);
  const action =
    preview.level === "build_from_scratch"
      ? "Build my plan"
      : preview.level === "build_around_anchor"
        ? anchor
          ? `Build around ${anchor}`
          : "Build my plan"
        : preview.level === "fill_gaps"
          ? "Fill the gaps"
          : preview.level === "optimize"
            ? "Optimize"
            : null;
  if (!action) return null;
  const price = aiPlannerPriceLabel(preview);
  return price ? `${action} · ${price}` : action;
}

/** The Pay action's words. The same price as the button. */
export function aiPlannerPayLabel(preview: AiPlannerPreview): string | null {
  const basis = aiPlannerChargeBasis(preview);
  if (!preview.level || !basis) return null;
  const verb = preview.level === "fill_gaps" ? "fill" : preview.level === "optimize" ? "optimize" : "build";
  // Nothing is paid under a Trip Pass or inside the free re-run, so the action does not say "Pay".
  if (basis !== "pay") return `${verb.charAt(0).toUpperCase()}${verb.slice(1)} now`;
  return `Pay ${aiPlannerPriceLabel(preview)} and ${verb}`;
}

export interface AiPlannerRow {
  key: "kept" | "added" | "checked" | "sources";
  label: string;
  lines: string[];
}

export interface AiPlannerCardModel {
  summary: string;
  rows: AiPlannerRow[];
  /** Days are needed to build or fill; a plan with no chosen dates cannot be paid for yet. */
  needsDates: boolean;
}

/** What the open preview card says, row by row. */
export function aiPlannerCardModel(preview: AiPlannerPreview, city: string | null | undefined): AiPlannerCardModel | null {
  if (!preview.level) return null;
  const c = AI_PLANNER_COPY;
  const anchor = aiPlannerAnchorName(preview);
  const place = String(city ?? "").split(",")[0].trim();
  const adds = preview.level !== "optimize";
  const needsDates = adds && !preview.datesChosen;
  const fixed = preview.kept.booked + preview.kept.locked + preview.kept.expert;
  const fixedLine = `${preview.kept.booked} booked and ${preview.kept.locked + preview.kept.expert} pinned stops stay where they are.`;

  const summary = needsDates
    ? c.needsDates
    : preview.level === "build_from_scratch"
      ? `Builds a first plan for your ${count(preview.dayCount, "day", "days")}${place ? ` in ${place}` : ""}: stops, meals and an order that works.`
      : preview.level === "build_around_anchor"
        ? `Builds your days around ${anchor}. ${anchor} stays where it is.`
        : preview.level === "fill_gaps"
          ? `Fills ${count(preview.add.openSlots, "open slot", "open slots")} and ${count(preview.add.openMeals, "meal", "meals")} around the stops you picked.`
          : `Checks the order, travel times and closing times of your ${count(preview.kept.stops, "stop", "stops")}.`;

  const kept: string[] =
    preview.level === "build_from_scratch"
      ? [c.nothingToKeep]
      : preview.level === "fill_gaps"
        ? [`Your ${count(preview.kept.stops, "stop stays on its day", "stops stay on their days")}.`, ...(fixed > 0 ? [fixedLine] : [])]
        : preview.level === "build_around_anchor" && fixed === 0 && anchor
          ? [`${anchor} stays where it is.`]
          : [fixedLine];

  const rows: AiPlannerRow[] = [{ key: "kept", label: c.kept, lines: kept }];
  if (adds) rows.push({ key: "added", label: c.added, lines: [`About ${count(preview.add.openSlots, "stop", "stops")} and ${count(preview.add.openMeals, "meal", "meals")}.`] });
  const clashes = preview.checked.hoursIssues;
  rows.push({
    key: "checked",
    label: c.checked,
    lines: [c.travelTimes, c.hours, ...(preview.level === "optimize" && clashes > 0 ? [`${count(clashes, "stop clashes", "stops clash")} with a closing time.`] : [])],
  });
  if (adds) rows.push({ key: "sources", label: c.sourcesLabel, lines: [c.sources] });
  return { summary, rows, needsDates };
}

/** Who sees the button: the owner, outside waitlist mode, on a plan that is not a bought ready-made. */
export function aiPlannerShown(input: { isOwner: boolean; waitlist: boolean; readyMade: boolean; preview: AiPlannerPreview | null | undefined }): boolean {
  return input.isOwner && !input.waitlist && !input.readyMade && !!input.preview && !!input.preview.level;
}

/** `?draft=ai` used to start the free draft. It now opens the preview card and starts nothing. */
export function asksToOpenAiPlanner(search: string): boolean {
  try {
    return new URLSearchParams(search).get(AI_PLANNER_QUERY) === "ai";
  } catch {
    return false;
  }
}

// ---- The run's result: what changed, and the 10 second Undo ----

export interface AiPlannerRunResult {
  runId: string;
  level: string;
  basis: "trip_pass" | "free_rerun" | "paid";
  chargedCents: number;
  diff: {
    added: Array<{ itemId: string; title: string; dayNumber: number; startTime: string; sourceKind: string; sourceLabel: string; hoursLabel: string | null; onMap: boolean }>;
    moved: Array<{ itemId: string; title: string; dayNumber: number; from: string; to: string }>;
    removed: Array<{ itemId: string; title: string }>;
    kept: { count: number; itemIds: string[] };
    skipped: Array<{ title: string; sourceKind: string; reason: string }>;
    unfilled: number;
  };
  undo: { runId: string; expiresAt: string; seconds: number };
}

/** "14:30" as "2:30 PM". Anything else is returned as it came. */
export function clockLabel(hhmm: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ""));
  if (!m) return String(hhmm ?? "");
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Whole seconds left to undo. 0 once the window has closed. */
export function undoSecondsLeft(expiresAt: string | null | undefined, nowMs: number): number {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, Math.ceil((end - nowMs) / 1000));
}

export interface UndoBar {
  /** The Undo action is drawn and can be pressed. */
  canUndo: boolean;
  secondsLeft: number;
  /** "Undo \u00B7 8s" while open; null once the window has closed or the run was undone. */
  label: string | null;
}

export function undoBar(input: { expiresAt: string | null | undefined; nowMs: number; undone: boolean; undoing: boolean }): UndoBar {
  const secondsLeft = input.undone ? 0 : undoSecondsLeft(input.expiresAt, input.nowMs);
  const open = secondsLeft > 0 && !input.undone;
  return { canUndo: open && !input.undoing, secondsLeft, label: open ? `${AI_PLANNER_COPY.undo} \u00B7 ${secondsLeft}s` : null };
}

export interface WhatChangedRow {
  key: string;
  title: string;
  detail: string;
  tags: string[];
}

export interface WhatChangedModel {
  line: string;
  added: WhatChangedRow[];
  moved: WhatChangedRow[];
  kept: string | null;
  footer: string;
}

/** The review panel after a run: one change line, then Added, Moved and Kept. */
export function whatChangedModel(result: AiPlannerRunResult): WhatChangedModel {
  const { added, moved, kept } = result.diff;
  const line =
    result.level === "fill_gaps"
      ? `${count(added.length, "gap", "gaps")} filled. Your stops did not move.`
      : `Your plan is built. ${count(added.length, "stop", "stops")} added, ${moved.length} moved.`;
  return {
    line,
    added: added.map((a) => ({
      key: a.itemId || `${a.dayNumber}:${a.startTime}:${a.title}`,
      title: a.title,
      detail: [`Day ${a.dayNumber}`, clockLabel(a.startTime), a.sourceLabel, a.hoursLabel].filter(Boolean).join(" \u00B7 "),
      tags: [AI_PLANNER_COPY.tagNew, ...(a.onMap ? [] : [AI_PLANNER_COPY.tagNotOnMap])],
    })),
    moved: moved.map((m) => ({ key: m.itemId, title: m.title, detail: `Day ${m.dayNumber} \u00B7 ${clockLabel(m.from)} to ${clockLabel(m.to)}`, tags: [] })),
    kept: kept.count > 0 ? `Your ${count(kept.count, "stop stays on its day", "stops stay on their days")}.` : null,
    footer: AI_PLANNER_COPY.footer,
  };
}

// ---- Source badge on a stop ----

const BADGE_KINDS = ["catalog", "indexed", "google"];

/** The small badge on a stop the planner added: the server's own label. null: the planner did not add it. */
export function stopSourceBadge(stop: { sourceKind?: string | null; sourceLabel?: string | null } | null | undefined): string | null {
  const kind = stop?.sourceKind;
  if (!kind || !BADGE_KINDS.includes(kind)) return null;
  const label = String(stop?.sourceLabel ?? "").trim();
  return label || null;
}

// ---- Slot-aware add ----

export type AddSlot = "morning" | "lunch" | "afternoon" | "dinner" | "evening";

/** A whole hour inside each slot: the add picker offers whole hours. */
const SLOT_HOUR: Record<AddSlot, string> = { morning: "10:00", lunch: "12:00", afternoon: "14:00", dinner: "18:00", evening: "20:00" };
const SLOT_NAME: Record<AddSlot, string> = { morning: "Morning", lunch: "Add lunch", afternoon: "Afternoon", dinner: "Add dinner", evening: "Evening" };
const SLOT_ORDER: AddSlot[] = ["morning", "lunch", "afternoon", "dinner", "evening"];

export interface SlotChip {
  slot: AddSlot;
  label: string;
  meal: boolean;
}

/** A day's open slots, in the order of the day. None when the server sent none for that day. */
export function daySlotChips(slots: AiPlannerPreview["slots"] | null | undefined, dayNumber: number): SlotChip[] {
  const day = (slots ?? []).find((d) => d.dayNumber === dayNumber);
  if (!day) return [];
  const open = new Set<string>([...day.openDayparts, ...day.openMeals]);
  return SLOT_ORDER.filter((s) => open.has(s)).map((s) => ({ slot: s, label: SLOT_NAME[s], meal: s === "lunch" || s === "dinner" }));
}

/** What the add picker is told when a slot is pressed: the day, the slot's hour, and that a meal is a meal. */
export function slotAddTarget(dayNumber: number, dayLabel: string, slot: AddSlot): { dayNumber: number; label: string; startTime: string; itemType?: "meal" } {
  const part = slot === "lunch" || slot === "dinner" ? slot : slot;
  return { dayNumber, label: `${dayLabel} ${part}`, startTime: SLOT_HOUR[slot], ...(slot === "lunch" || slot === "dinner" ? { itemType: "meal" as const } : {}) };
}

// ---- Anchor framing ----

export interface AnchorChip {
  kind: string;
  chip: string;
  label: string;
}

/** What the plan is built around, as chips: an event, where they stay, an area. */
export function anchorChips(preview: Pick<AiPlannerPreview, "kept">): AnchorChip[] {
  const c = AI_PLANNER_COPY;
  return preview.kept.anchors
    .filter((a) => a.kind === "event" || a.kind === "stay" || a.kind === "area")
    .map((a) => ({ kind: a.kind, chip: a.kind === "event" ? c.chipEvent : a.kind === "area" ? c.chipArea : c.chipStay, label: a.label }));
}

// ---- The occasion header's button ----

/**
 * Whether the occasion header's button is the adaptive AI button. True wherever the adaptive preview exists for this
 * viewer (the owner, off a waitlist, not a bought ready-made plan); otherwise the header keeps the older pay panel.
 */
export function headerUsesAdaptiveRun(input: { occasionMode: boolean; plannerShown: boolean; hasPreview: boolean }): boolean {
  return input.occasionMode && input.plannerShown && input.hasPreview;
}

// ---- The legacy Optimize card ----

/**
 * When the older Optimize card is drawn on the planning surface. Never on a bought ready-made plan, which shows no
 * AI planner and no Optimize action at all.
 */
export function legacyOptimizeShown(input: { readyMade: boolean; plannerLoading: boolean; plannerShown: boolean }): boolean {
  if (input.readyMade) return false;
  if (input.plannerLoading) return false;
  // Where the adaptive button is drawn it is the only Optimize: a full plan runs through it too.
  return !input.plannerShown;
}

