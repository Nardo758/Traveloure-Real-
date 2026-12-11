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
  expert: "Get help from a local expert",
} as const;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The price as the button and the Pay action say it. Zero under a Trip Pass. Empty when the server sent no price. */
export function aiPlannerPriceLabel(preview: Pick<AiPlannerPreview, "price">): string {
  const p = preview.price;
  if (!p) return "";
  return formatMoneyCents(p.coveredByTripPass ? 0 : p.chargeCents, p.currency);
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
  const price = aiPlannerPriceLabel(preview);
  if (!preview.level || !price) return null;
  const verb = preview.level === "fill_gaps" ? "fill" : preview.level === "optimize" ? "optimize" : "build";
  return `Pay ${price} and ${verb}`;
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
