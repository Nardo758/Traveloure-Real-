/**
 * The R3 board's occasion layout. One config, keyed by the occasion picker group
 * (`OCCASION_GROUP_LABELS` / `planEyebrowLabel`). The page reads this instead of hard-coding a trip.
 *
 * ── WHICH KEY, AND WHY IT IS NOT THE SLUG (ledger `2026-12-02-r3-occasion-layouts-shell`) ──────
 * The PAGE resolves the plan's occasion ROW (`useOccasionSwitches` → `resolveOccasionForPlan`), hands
 * that row to `experienceGroupFor`, and asks this module for the group's entry. It does NOT call
 * `occasionLayoutForSlug`, because that helper can only see a group's DEFAULT slug
 * (`occasionGroupForDefaultSlug`: `travel` / `date-night` / `birthday` / `wedding` / `retreats`).
 * Leon ruled the layout applies to the WHOLE resolved picker group: a `proposal` plan is a
 * `moments` plan and draws V17, even though `proposal` is not the moments default.
 *
 * `occasionLayoutForGroup` is that key. A group with no entry, `plain_plan`, and null all use the
 * trip entry — that is the whole fallback, and it is unchanged for trips. `occasionLayoutForSlug`
 * survives only for callers/tests that hold a slug; the page must not use it as the source of truth.
 *
 * V16 (hosted events), V17 (moments), V18 celebration (single) and V18 group getaway (days + who)
 * carry their column model, stamped eyebrow and tool-chip order. V16/V17/V18 celebration draw the
 * traveler Checklist (PR C), and V16 also draws read-only Budget by event (PR B); vendor gaps,
 * backup, rain, surprise and interest remain later. The page still draws no fact strip, view pills,
 * Next prompts, map or footer counts on these boards.
 */
import { occasionGroupForDefaultSlug } from "@shared/plan-dates";
import type { OccasionPickerGroup } from "@shared/experience-group";
import type { ToolKey } from "@shared/group-manifest";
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
  /**
   * The stamped board eyebrow, verbatim (`Your plan · Hosted event`). The page UPPERCASES it in the
   * R3 frame, exactly as it already does for trips. The trip entry leaves it empty: the trip's own
   * label still comes from `planEyebrowLabel`, never from here.
   */
  eyebrow: string;
  /**
   * The board's tool-chip row, in board order, using `shared/group-manifest` keys. This is NOT
   * `chips` (the fact strip); the trip entry leaves it empty and keeps `chips` unchanged.
   */
  tools: readonly ToolKey[];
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
  eyebrow: "",
  tools: [],
  chips: ["where", "when", "who", "staying", "pace"],
  next: ["where", "dates", "party", "stay", "flight"],
  panels: ["map"],
  views: [
    { id: "days-map", label: "Days and map", testId: "r3-view-days-map" },
    { id: "days", label: "Days only", testId: "r3-view-days" },
    { id: "map", label: "Map only", testId: "r3-view-map" },
    // board-landing-v2: the Calendar pill is DROPPED. With no dates it has nothing to draw, and with dates the day
    // columns already are the calendar; if it returns it needs its own design and must draw in every state.
  ],
  footer: ["days", "stops", "ideas"],
};

/**
 * V16 hosted event: event columns, the wedding board's tool order, the Checklist rail above the
 * read-only Budget by event rail. `arrivals_split_groups` is deliberately absent (the board omits
 * "Arrivals & split groups").
 */
const HOSTED_EVENT_LAYOUT: R3OccasionLayout = {
  group: "hosted_events",
  columns: "events",
  eyebrow: "Your plan · Hosted event",
  tools: ["the_venue", "run_of_show", "guest_invites", "vendor_contracts", "budget", "checklist"],
  chips: [],
  next: [],
  panels: ["checklist", "budget"],
  views: [],
  footer: [],
};

/**
 * V17 moment: one hour list. `getting_home` is deliberately absent: the 9 Nov ruling keeps it
 * coming-soon and drawing nothing until it is actually built, even though the V17 board draws the
 * chip. The chip is a leg line in the hour list when the plan has that leg — never a tool chip.
 */
const MOMENT_LAYOUT: R3OccasionLayout = {
  group: "moments",
  columns: "hours",
  eyebrow: "Your plan · One evening",
  tools: ["the_reservation", "timing_check", "budget", "checklist"],
  chips: [],
  next: [],
  panels: ["checklist"],
  views: [],
  footer: [],
};

/** V18 celebration: one column, read in hours. No lodging / stay / pace / flight chrome. */
const CELEBRATION_LAYOUT: R3OccasionLayout = {
  group: "celebrations",
  columns: "single",
  eyebrow: "Your plan · Celebration",
  tools: ["the_venue", "guests", "vendors", "budget", "checklist"],
  chips: [],
  next: [],
  panels: ["checklist"],
  views: [],
  footer: [],
};

/**
 * V18 group getaway: day columns like a trip, plus the who-is-going badge on a stop. Split
 * activities and Who pays what are chips that open nothing — held for the group package (R860).
 * The Dec 7 ruling adds the same Checklist tool and rail the hosted-event board uses.
 */
const GROUP_TRAVEL_LAYOUT: R3OccasionLayout = {
  group: "group_travel",
  columns: "days",
  eyebrow: "Your plan · Group getaway",
  tools: ["getting_there", "shared_lodging", "whos_coming", "split_activities", "who_pays_what", "checklist"],
  chips: [],
  next: [],
  panels: ["checklist"],
  views: [],
  footer: [],
};

const LAYOUTS: Partial<Record<OccasionPickerGroup, R3OccasionLayout>> = {
  trips: TRIP_LAYOUT,
  hosted_events: HOSTED_EVENT_LAYOUT,
  moments: MOMENT_LAYOUT,
  celebrations: CELEBRATION_LAYOUT,
  group_travel: GROUP_TRAVEL_LAYOUT,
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

/**
 * The layout for a plan's occasion slug. Kept for tests and callers that only hold a slug.
 *
 * THE PAGE MUST NOT USE THIS as the source of truth (ledger `2026-12-02-r3-occasion-layouts-shell`):
 * it resolves a slug to a group's DEFAULT only, so a `proposal` would fall back to trips after the
 * moments entry shipped. The page hands a resolved occasion ROW to `experienceGroupFor` and calls
 * `occasionLayoutForGroup` instead.
 */
export function occasionLayoutForSlug(slug: string | null | undefined): R3OccasionLayout {
  return occasionLayoutForGroup(occasionGroupForDefaultSlug(slug));
}

/** A non-trip entry: the page draws its own chrome and suppresses the trip strip/footer/views. */
export function isOccasionLayout(layout: R3OccasionLayout): boolean {
  return layout.group !== "trips";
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
