/**
 * The R3 board's occasion layout. One config, keyed by the occasion picker group
 * (`OCCASION_GROUP_LABELS` / `planEyebrowLabel`). The page reads this instead of hard-coding a trip.
 *
 * ONLY the trip entry is filled. Every other group, and a plan whose group did not resolve, uses that
 * same entry, so a wedding or a proposal still draws the trip board. Later boards become entries here,
 * not a second page:
 *   · hosted_events — V16 wedding: `columns: "events"`, panels `checklist` and `budget`
 *   · moments — V17 proposal: `columns: "hours"`, the moment pinned, a backup spot
 *   · celebrations — V18: `columns: "single"` read in hours
 *   · group_travel — V18 getaway: `columns: "days"` plus who's going
 * Those entries stay absent until their copy is stamped. This file adds no traveler-facing sentence.
 */
import { occasionGroupForDefaultSlug } from "@shared/plan-dates";
import type { OccasionPickerGroup } from "@shared/experience-group";
import { SLIP_REFUSAL_MESSAGES } from "@/lib/trip-slip";
import { NEXT_QUESTION_COPY, type NextQuestionKey } from "@/lib/next-question";

export type R3ColumnModel = "days" | "events" | "hours" | "single";
export type R3ChipKey = "where" | "when" | "who" | "staying" | "pace";
export type R3NextKey = "where" | NextQuestionKey;
export type R3Panel = "map" | "checklist" | "budget" | "timeline" | "backup";
export type R3ViewId = "days-map" | "days" | "map" | "calendar";
export type R3FooterPart = "days" | "stops" | "ideas";

export interface R3OccasionLayout {
  /** The picker group this entry is for. Fallback callers still receive the trip entry. */
  group: OccasionPickerGroup;
  columns: R3ColumnModel;
  chips: readonly R3ChipKey[];
  /** First unanswered key is the strip's Next prompt. Copy is looked up, never stored here. */
  next: readonly R3NextKey[];
  panels: readonly R3Panel[];
  views: readonly { id: R3ViewId; label: string; testId: string }[];
  footer: readonly R3FooterPart[];
}

/** Labels already drawn on the trip board. */
export const R3_CHIP_LABEL: Readonly<Record<R3ChipKey, string>> = {
  where: "Where",
  when: "When",
  who: "Who",
  staying: "Staying",
  pace: "Pace",
};

/** The trip board, V23 / V1: day columns, the map, the four next questions, the three counts. */
export const TRIP_LAYOUT: R3OccasionLayout = {
  group: "trips",
  columns: "days",
  chips: ["where", "when", "who", "staying", "pace"],
  next: ["where", "dates", "party", "stay", "flight"],
  panels: ["map"],
  views: [
    { id: "days-map", label: "Days and map", testId: "r3-view-days-map" },
    { id: "days", label: "Days only", testId: "r3-view-days" },
    { id: "map", label: "Map only", testId: "r3-view-map" },
    { id: "calendar", label: "Calendar", testId: "r3-view-calendar" },
  ],
  footer: ["days", "stops", "ideas"],
};

const LAYOUTS: Partial<Record<OccasionPickerGroup, R3OccasionLayout>> = {
  trips: TRIP_LAYOUT,
};

/**
 * The layout for a picker group. A group with no entry yet, `plain_plan`, and null all use the trip
 * entry. That is the whole fallback: nothing else is drawn.
 */
export function occasionLayoutForGroup(
  group: OccasionPickerGroup | "plain_plan" | null | undefined,
): R3OccasionLayout {
  if (group && group !== "plain_plan" && LAYOUTS[group]) return LAYOUTS[group];
  return TRIP_LAYOUT;
}

/** The layout for a plan's occasion slug. A slug that is not a group's default still falls back to trip. */
export function occasionLayoutForSlug(slug: string | null | undefined): R3OccasionLayout {
  return occasionLayoutForGroup(occasionGroupForDefaultSlug(slug));
}

/**
 * The sentence after the strip's "Next:". `where` is the stamped destination refusal. The other four
 * are `NEXT_QUESTION_COPY` with the prefix the strip already paints removed.
 */
export function r3NextSentence(key: R3NextKey): string {
  if (key === "where") return SLIP_REFUSAL_MESSAGES.destination_missing;
  return NEXT_QUESTION_COPY[key].sentence.replace(/^Next:\s*/, "");
}

const FOOTER_WORD: Record<R3FooterPart, [string, string]> = {
  days: ["day", "days"],
  stops: ["stop", "stops"],
  ideas: ["idea", "ideas"],
};

/**
 * The footer counts, in the layout's order. A zero day count is omitted when asked (the pre-mint
 * board has no days yet); a saved plan passes every part through, including zero.
 */
export function r3LayoutFooter(
  layout: R3OccasionLayout,
  counts: Record<R3FooterPart, number>,
  opts?: { omitZeroDays?: boolean },
): string {
  const parts = layout.footer.filter((part) => !(opts?.omitZeroDays && part === "days" && counts.days === 0));
  return parts
    .map((part) => {
      const n = counts[part];
      return `${n} ${FOOTER_WORD[part][n === 1 ? 0 : 1]}`;
    })
    .join(" \u00b7 ");
}
