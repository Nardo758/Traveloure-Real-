/**
 * plan-dates.ts — WERE THIS PLAN'S DATES CHOSEN, OR FILLED IN FOR IT?
 *
 * Ledger `2026-09-15-d22-dates-confirmed` (punchlist **D-22** = yes, **R-4**); migration 302;
 * CLAUDE.md §13, §18 rule 1, Locked Decisions 30 and 45 (6). Pure: no drizzle, no fetch, no React,
 * no clock of its own.
 *
 * WHY THIS FILE EXISTS. `trips.start_date` / `trips.end_date` are NOT NULL, so every plan has a
 * window — and three mint paths fill one in because the columns demand it rather than because
 * anybody answered: the ready-made CLONE (`new Date()` + `duration_days - 1`), the two expert
 * AUTHORING builds (a synthetic window on a template that is not scheduled travel), and the cart /
 * experience mints that fall back to today. Migration 302 added the fact that tells those apart:
 * `trips.dates_confirmed_at`. This module is the ONE place that fact becomes a rendering decision.
 *
 * A SECOND COPY IS THE DRIFT §18 RULE 1 NAMES. "Are these dates real?" is asked by the slip header,
 * the My-plans row, the Trip Card, the `.ics` exporter, the Home time axis and the countdown. If
 * each answers it locally, they disagree the day the rule moves — and the failure mode is a surface
 * quietly re-certifying a window nobody picked. Every one of them calls in here.
 *
 * §13 — WHAT THE ABSENCE MEANS, AND WHAT IT DOES NOT.
 *   * NULL = **NOT CONFIRMED**, a finished answer: the plan HAS a window and nobody chose it.
 *   * NULL is **never** "this plan has no dates" — that is false, the columns are NOT NULL.
 *   * NULL **withholds** two claims rather than substituting anything: no pinned `.ics` DTSTART
 *     (the floating output Locked Decision 30 rules for a plan with no zone, for the same reason
 *     one derivative over — a pinned instant needs a real DAY as much as a real zone), and no
 *     countdown at all (Locked Decision 45 (6): no instant, no countdown).
 *   * A row that does not carry the field (an older payload, a caller that has not been widened)
 *     is `undefined`, which reads as NOT CONFIRMED here — the same direction as NULL, because the
 *     safe failure mode for a CLAIM is to withhold it.
 */
import { OCCASION_GROUP_DEFAULT_SLUG, OCCASION_GROUP_LABELS, type OccasionPickerGroup } from "./experience-group";

/**
 * What a reader hands in. Four shapes, and the fourth is the reason this is a union rather than a
 * timestamp: a SERVER reader holds `trips.dates_confirmed_at` itself (a `Date`, or an ISO string
 * off the wire, or `null`), while a CLIENT surface holds the plancard DTO's `trip.datesConfirmed`
 * — a BOOLEAN, which is this same predicate already run once on the server. Accepting both keeps
 * the answer in one place instead of making the client re-derive it or the server publish the
 * timestamp (when the dates were certified is nobody's business on a read surface).
 */
export type PlanDatesConfirmedAt = string | Date | boolean | null | undefined;

/**
 * THE PREDICATE. Were these dates chosen by the traveler?
 *
 * A present, parseable timestamp is the only "yes". An unparseable value answers NO rather than
 * throwing or trusting the mere presence of a string: a stamp we cannot read is a stamp we cannot
 * vouch for, and the column carries no DB CHECK (publish-trap posture), so a junk value is
 * reachable in principle.
 */
export function planDatesAreConfirmed(datesConfirmedAt: PlanDatesConfirmedAt): boolean {
  if (datesConfirmedAt == null) return false;
  // The server's own already-resolved answer, passed straight through — see the type's note.
  if (typeof datesConfirmedAt === "boolean") return datesConfirmedAt;
  if (datesConfirmedAt instanceof Date) return !Number.isNaN(datesConfirmedAt.getTime());
  const raw = String(datesConfirmedAt).trim();
  if (!raw) return false;
  return !Number.isNaN(new Date(raw).getTime());
}

/**
 * MAY A READER PIN AN INSTANT TO THIS PLAN? — the one question the `.ics` exporter and every
 * countdown ask, and they ask it together because they need BOTH halves of the same fact:
 *
 *   * a usable zone (Locked Decision 30 — otherwise the wall clock has no instant), and
 *   * a day somebody actually chose (this ruling — otherwise the instant is pinned to a guess).
 *
 * BOTH ARGUMENTS ARE ALREADY-RESOLVED ANSWERS, deliberately. Neither half is re-implemented here:
 * the zone answer comes from `isUsableTimeZone` (`shared/plan-timing.ts`) and the date answer from
 * `planDatesAreConfirmed` above (or, on a client surface, from the plancard DTO's own
 * `trip.datesConfirmed`, which is that same predicate run once on the server). This function owns
 * only the CONJUNCTION — that a pinned instant needs both — which is the part that was previously
 * written out at each caller.
 */
export function planInstantIsClaimable(
  hasUsableTimezone: boolean,
  datesAreConfirmed: boolean,
): boolean {
  return hasUsableTimezone && datesAreConfirmed;
}

/** The short chip a surface renders beside an unconfirmed window. */
export const PLAN_DATES_PLACEHOLDER_CHIP = "placeholder dates";

/** The sentence that explains the chip. Said once, so every surface explains it the same way. */
export const PLAN_DATES_PLACEHOLDER_NOTE =
  "These dates are a placeholder — nobody has chosen them yet.";

/** The owner-only call to action that opens the re-date rail (punchlist R-4). */
export const PLAN_DATES_SET_CTA = "Set your dates";

export interface PlanDatesLabel {
  /** true when the traveler chose this window; false when it is the platform's placeholder. */
  confirmed: boolean;
  /**
   * The chip to render beside the window, or null when there is nothing to add. A CONFIRMED plan
   * gets NO chip: "confirmed dates" is a label nobody needs, and the unmarked case must stay the
   * quiet one.
   */
  chip: string | null;
  /** The explanatory sentence (tooltip / helper line), or null for a confirmed plan. */
  note: string | null;
  /**
   * The call to action, or null. Present ONLY for the OWNER of an unconfirmed plan — Locked
   * Decision 42 D16 puts the plan's edit controls on the owner's slip and nobody else's, and an
   * advisor pressing "Set your dates" would be choosing the traveler's dates for them.
   */
  cta: string | null;
}

/**
 * THE LABEL DERIVATION — the whole of what a surface renders about the *status* of a window.
 *
 * It deliberately does NOT format the dates themselves: `MMM d – MMM d, yyyy` is presentation and
 * already lives at each surface, and pulling it in here would make this module a date formatter
 * with a locale question attached. What it owns is the part that is a RULE.
 */
export function planDatesLabel(
  datesConfirmedAt: PlanDatesConfirmedAt,
  isOwner: boolean = false,
): PlanDatesLabel {
  if (planDatesAreConfirmed(datesConfirmedAt)) {
    return { confirmed: true, chip: null, note: null, cta: null };
  }
  return {
    confirmed: false,
    chip: PLAN_DATES_PLACEHOLDER_CHIP,
    note: PLAN_DATES_PLACEHOLDER_NOTE,
    cta: isOwner ? PLAN_DATES_SET_CTA : null,
  };
}

/**
 * HOW LONG IS THIS PLAN, IN WORDS (B5, production smoke test Sep 30, 2026 — ledger
 * `2026-09-30-b5-dates-days-and-nights`). A window's two dates are both DAYS of the plan: Nov 11 to
 * Nov 15 is five days and four nights. The AI form divided the difference and called the NIGHTS
 * "days" ("4 days" for a four-night stay). ONE derivation, calendar dates only (never a clock, so a
 * zone cannot move it): both counts, said together, because each is the number someone is looking
 * for — a traveler counts days, a hotel counts nights (§18 rule 1).
 *
 * §13: an unparseable or inverted window says NOTHING (null) — never "0 days".
 */
export function planSpanLabel(startDate: string | null | undefined, endDate: string | null | undefined): string | null {
  const nights = planNightCount(startDate, endDate);
  if (nights === null) return null;
  const dayWord = planDayCountLabel(startDate, endDate) as string;
  return nights === 0 ? dayWord : `${dayWord} · ${nights} ${nights === 1 ? "night" : "nights"}`;
}

/** Calendar days of a `YYYY-MM-DD…` value since the epoch, or null when it is not one. */
function calendarDayIndex(v: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((v ?? "").trim());
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? t / 86_400_000 : null;
}

/** Nights in the window (end − start, calendar dates), or null for an unparseable or inverted one. */
function planNightCount(startDate: string | null | undefined, endDate: string | null | undefined): number | null {
  const s = calendarDayIndex(startDate);
  const e = calendarDayIndex(endDate);
  if (s === null || e === null || e < s) return null;
  return e - s;
}

/**
 * QA round 3 major 8 (Leon, Nov 11, 2026): the day numbers a plan page draws. On a plan whose dates are CONFIRMED,
 * every day of `start_date..end_date` is drawn — empty days included — 1-based from `start_date`; an item's own day
 * fills it. `start_date`/`end_date` are calendar DATE columns already in the plan's zone, so the window is counted in
 * calendar days and no instant or zone conversion is involved. An item on a day outside the window keeps its day (an
 * item is never hidden by this rule). An unconfirmed plan is unchanged: the days its items occupy (a placeholder
 * window is not a range — LD 30 / 42 D12). Pure; ascending.
 */
export function planDayNumbers(
  itemDayNumbers: Array<number | null | undefined>,
  plan: { startDate: unknown; endDate: unknown; datesConfirmed: boolean },
): number[] {
  const days = new Set<number>();
  for (const d of itemDayNumbers) if (typeof d === "number" && Number.isFinite(d)) days.add(d);
  if (plan.datesConfirmed) {
    const asDay = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);
    const nights = planNightCount(asDay(plan.startDate), asDay(plan.endDate));
    if (nights !== null) for (let n = 1; n <= nights + 1; n++) days.add(n);
  }
  return Array.from(days).sort((a, b) => a - b);
}

/**
 * The plancard producer's day/idea split (`assembleTripPlan` builds each day's activities from
 * `days[].items` and `ideas` from the rest). A null day is an Idea and is never placed on a day.
 * Pure. `planDayNumbers` is the day list, so a confirmed window still draws its empty days.
 */
export function partitionPlanItems<T extends { dayNumber?: number | null }>(
  items: readonly T[],
  plan: { startDate: unknown; endDate: unknown; datesConfirmed: boolean },
): { days: Array<{ dayNumber: number; items: T[] }>; ideas: T[] } {
  const dayNumbers = planDayNumbers(items.map((item) => item.dayNumber), plan);
  return {
    days: dayNumbers.map((dayNumber) => ({
      dayNumber,
      items: items.filter((item) => item.dayNumber === dayNumber),
    })),
    ideas: items.filter((item) => item.dayNumber == null),
  };
}

/**
 * DATED ITEMS ONLY. An undated item is an Idea: it is not on day 0, not a stand-in for Day 1, and every
 * per-day / sequencing / routing / schedule consumer must leave it out. A type predicate (not a cast) so
 * those consumers receive `dayNumber: number` honestly (§13: an absence is an answer, never invented).
 */
export function datedItems<T extends { dayNumber?: number | null }>(
  items: readonly T[],
): Array<T & { dayNumber: number }> {
  return items.filter((i): i is T & { dayNumber: number } => typeof i.dayNumber === "number");
}

/**
 * THE `GET /api/trips/:id/itinerary-items` CONTRACT: dated items grouped by day, ascending, plus the
 * undated Ideas separately — so an Idea is never dropped from the response. Order is stable within a
 * day and across `ideas` (input order). Pure.
 */
export function groupItemsByDay<T extends { dayNumber?: number | null }>(
  items: readonly T[],
): { days: Array<{ dayNumber: number; items: T[] }>; ideas: T[] } {
  const dayNumbers = Array.from(new Set(datedItems(items).map((i) => i.dayNumber))).sort((a, b) => a - b);
  return {
    days: dayNumbers.map((dayNumber) => ({ dayNumber, items: items.filter((i) => i.dayNumber === dayNumber) })),
    ideas: items.filter((i) => typeof i.dayNumber !== "number"),
  };
}

/**
 * THE DAY COUNT ALONE — "5 days" for Nov 11–15 (smoke test 4, B5, ledger
 * `2026-10-02-smoke4-draft-fixes`). The slip header printed the range and a separator with an empty
 * slot after it; it now prints this. Same calendar-date rule as `planSpanLabel` (§18 rule 1), and
 * §13 the same way: an unparseable or inverted window says nothing (null), never "0 days".
 */
export function planDayCountLabel(startDate: string | null | undefined, endDate: string | null | undefined): string | null {
  const nights = planNightCount(startDate, endDate);
  if (nights === null) return null;
  const days = nights + 1;
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * Lane E1 (ledger `2026-10-08-e1-zero-questions`): the line an action that needs real dates says when
 * the plan has none — Draft it with AI, Optimize, Trip Pass and a leg's travel options. The dates panel
 * opens INLINE beside the action; once the dates are saved the action continues (never a modal detour).
 */
export function planDatesGateLine(action: string): string {
  return `${action} needs your dates. Set them here and we'll carry on.`;
}

/** The question the slip asks about the party until it is answered (Lane E1; RC-12's ask, inline). */
export const PLAN_PARTY_ASK = "Who's coming?";

/**
 * The slip's eyebrow (R5-3 as amended, decision-maker option (b), Nov 9, 2026; ledger `2026-11-09-r5-3-group-eyebrow`):
 *   · the plan's stored occasion is its GROUP's default (the trips chip stores `travel`) ⇒ that group's label;
 *   · any other occasion ⇒ that occasion's name alone ("Proposal");
 *   · no occasion ⇒ "Your plan".
 * Existing labels only — `OCCASION_GROUP_LABELS`, the catalog name — no new string. Stated limit: an occasion picked
 * under "More specific" that happens to be a group default (e.g. "Travel") reads as its group, because the two are
 * stored the same way. `datesConfirmed` is ignored (R5-3); the phase badge still needs confirmed dates (`phaseShown`).
 */
export function planEyebrowLabel(input: {
  datesConfirmed?: boolean | null | undefined;
  occasionName?: string | null;
  occasionSlug?: string | null;
}): string {
  const group = occasionGroupForDefaultSlug(input.occasionSlug);
  if (group) return OCCASION_GROUP_LABELS[group];
  const occ = typeof input.occasionName === "string" ? input.occasionName.trim() : "";
  return occ || "Your plan";
}

/** The picker group whose DEFAULT occasion is this slug, or null (one slug per group). */
export function occasionGroupForDefaultSlug(slug: string | null | undefined): OccasionPickerGroup | null {
  const s = typeof slug === "string" ? slug.trim() : "";
  if (!s) return null;
  for (const g of Object.keys(OCCASION_GROUP_DEFAULT_SLUG) as OccasionPickerGroup[]) {
    if (OCCASION_GROUP_DEFAULT_SLUG[g] === s) return g;
  }
  return null;
}

/** R4-3: any "Upcoming" / days-away / phase claim needs confirmed dates (LD 30 — a placeholder window is no date). */
export function phaseShown(datesConfirmed: boolean | null | undefined): boolean {
  return datesConfirmed === true;
}

/**
 * An event's days as the save rails read them: its start day and, when the row states one, its end day (`YYYY-MM-DD`,
 * a longer string is read for its first ten characters). A bare string is a start with no end.
 */
export type EventDays = { start: string | null | undefined; end?: string | null | undefined };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

/** The event's first and last day; an absent, malformed or earlier-than-start end reads as the start (one day). */
function eventSpan(event: string | EventDays | null | undefined): { start: string; end: string; hasEnd: boolean } | null {
  const e: EventDays = typeof event === "string" || event == null ? { start: event ?? null } : event;
  if (!e.start || !ISO_DAY.test(e.start)) return null;
  const start = e.start.slice(0, 10);
  const end = e.end && ISO_DAY.test(e.end) && e.end.slice(0, 10) >= start ? e.end.slice(0, 10) : null;
  return { start, end: end ?? start, hasEnd: end != null };
}

function planSpan(plan: { startDate: unknown; endDate: unknown }): { start: string; end: string } | null {
  const start = String(plan.startDate ?? "").slice(0, 10);
  const end = String(plan.endDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  return { start, end };
}

/**
 * R4b-1 (round 4b, Nov 6, 2026), amended QA round 3 major 1 (Leon, Nov 11, 2026 — "any overlap, first overlapping
 * day"): an event that shares NO day with a plan's CONFIRMED dates cannot be placed on it — every save rail refuses it
 * as `event_outside_dates`. An event with a start AND an end is inside when any of its days is inside the window; an
 * event with no end keeps the start-only rule. A plan whose dates are not confirmed accepts it, and the event sets its
 * own day (R3-17). Pure.
 */
export function eventOutsideConfirmedDates(
  event: string | EventDays | null | undefined,
  plan: { startDate: unknown; endDate: unknown; datesConfirmed: boolean },
): boolean {
  if (!plan.datesConfirmed) return false;
  const ev = eventSpan(event);
  const win = planSpan(plan);
  if (!ev || !win) return false;
  return ev.end < win.start || ev.start > win.end;
}

/**
 * R3-17, amended QA round 3 major 1 — where an event lands on a plan, read beside the refusal above so the two cannot
 * disagree. Returns the item's `scheduled_date` and that day's number inside the plan's window (null when the window
 * does not hold it — the item stores no day). No event day ⇒ null (no day is invented).
 *   confirmed plan, multi-day event that starts before the window and overlaps it ⇒ the FIRST overlapping day (day 1)
 *   otherwise ⇒ the event's own start day (an unconfirmed plan always keeps the event on its own start)
 */
export function eventPlanPlacement(
  event: string | EventDays | null | undefined,
  plan: { startDate: unknown; endDate: unknown; datesConfirmed: boolean },
): { scheduledDate: string; dayNumber: number | null } | null {
  const ev = eventSpan(event);
  if (!ev) return null;
  const win = planSpan(plan);
  if (!win) return { scheduledDate: ev.start, dayNumber: null };
  const day =
    plan.datesConfirmed && ev.hasEnd && ev.start < win.start && ev.end >= win.start ? win.start : ev.start;
  if (day < win.start || day > win.end) return { scheduledDate: day, dayNumber: null };
  const n = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${win.start}T00:00:00Z`)) / 86_400_000) + 1;
  return { scheduledDate: day, dayNumber: n };
}

/**
 * The day an add stores. An event day inside the plan, or an explicit "Add to Day {n}",
 * is that day. Neither is null: the row is an Idea, and Day 1 is not filled in.
 */
export function storedAddDayNumber(
  eventDay: number | null | undefined,
  chosenDay: number | null | undefined,
): number | null {
  if (typeof eventDay === "number" && Number.isInteger(eventDay) && eventDay >= 1) return eventDay;
  if (typeof chosenDay === "number" && Number.isInteger(chosenDay) && chosenDay >= 1) return chosenDay;
  return null;
}

/**
 * QA round 4 R4-9: a stop's chosen day is past the plan's last day. Both add rails still refuse it as `unplaceable`
 * (decision 4) and name it with this `reason`, so the client can say which day was wrong.
 */
export const DAY_PAST_PLAN_END_REASON = "day_past_plan_end" as const;

/** R4-9: the refusal's toast. Wording approved — Leon (t2011u). */
export const DAY_PAST_PLAN_END_MESSAGE = "That day is past your plan's last day.";

/** Pure: is this chosen day past the plan's last day? Both rails ask it the same way. */
export function dayPastPlanEnd(dayNumber: unknown, planDays: number | null | undefined): boolean {
  return typeof dayNumber === "number" && planDays != null && Number.isFinite(planDays) && dayNumber > planDays;
}

/** R4b-1: the refusal's toast. Wording approved — Leon (Nov 6, 2026). `day` is `YYYY-MM-DD`. */
export function eventOutsideDatesMessage(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  const label = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
    : day;
  return `That event is on ${label}, outside your plan's dates.`;
}
