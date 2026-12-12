/**
 * Group date polls on a shared plan: the PURE half (migration 486, board-group-date-polls; rulings Q1 to Q10,
 * Leon, Dec 11 2026). No DB, no env, no network.
 *
 * This module owns the strict request shapes and the rules every rail shares: which options are legal, how votes
 * are counted, which option leads, what a guest may see, and whether picking an option would move a booked stop.
 * The HTTP layer owns status codes; the service owns locks and writes.
 */
import { z } from "zod";
import { dateKeyOf, datesShrinkConsequence, planDayLabel, planDays, type DateLike } from "./dates-shrink";
import { planShareFirstName } from "./plan-share";

export const DATE_POLL_MIN_OPTIONS = 2;
export const DATE_POLL_MAX_OPTIONS = 6;
/** Q9: the most guests one poll takes. */
export const DATE_POLL_VOTER_CAP = 200;
/** An option is a window of days, never a season. */
export const DATE_POLL_MAX_OPTION_DAYS = 60;

export const DATE_POLL_ANSWERS = ["yes", "maybe", "no"] as const;
export type DatePollAnswer = (typeof DATE_POLL_ANSWERS)[number];

/* ---------------------------------------------------------------------------------------------------------
 * Request shapes. Every object is `.strict()`: an unknown key is a 400, never silently stripped.
 * ------------------------------------------------------------------------------------------------------- */

const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeString = z.string().regex(/^\d{2}:\d{2}$/);

export const datePollOptionSchema = z
  .object({
    startDate: dayString,
    endDate: dayString,
    startTime: timeString.nullable().optional(),
  })
  .strict();
export type DatePollOptionInput = z.infer<typeof datePollOptionSchema>;

export const createDatePollSchema = z
  .object({
    options: z.array(datePollOptionSchema).min(1).max(12),
    /** Optional deadline, an ISO instant. */
    closesAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();
export type CreateDatePollInput = z.infer<typeof createDatePollSchema>;

export const pickDatePollOptionSchema = z.object({ optionId: z.string().trim().min(1).max(255) }).strict();

const optionalEmail = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email().max(255).optional(),
);

export const datePollVoteSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: optionalEmail,
    marketingOptIn: z.boolean().optional().default(false),
    votes: z
      .array(z.object({ optionId: z.string().trim().min(1).max(255), answer: z.enum(DATE_POLL_ANSWERS) }).strict())
      .min(1)
      .max(DATE_POLL_MAX_OPTIONS),
  })
  .strict();
export type DatePollVoteInput = z.infer<typeof datePollVoteSchema>;

/* ---------------------------------------------------------------------------------------------------------
 * Options
 * ------------------------------------------------------------------------------------------------------- */

export interface DatePollOption {
  startDate: string;
  endDate: string;
  startTime: string | null;
}

export type DatePollOptionRefusal =
  | "too_few_options"
  | "too_many_options"
  | "bad_date"
  | "reversed_dates"
  | "too_long"
  | "bad_time"
  | "duplicate_option";

/** A real calendar day: `2027-02-30` parses as a shape and is refused here. */
function realDay(value: string): boolean {
  const key = dateKeyOf(value);
  if (!key || key !== value) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function realTime(value: string): boolean {
  const [h, m] = value.split(":").map(Number);
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/** Two options are the same when their days and time are the same. */
export function datePollOptionKey(option: { startDate: unknown; endDate: unknown; startTime?: unknown }): string {
  const time = typeof option.startTime === "string" && option.startTime ? option.startTime.slice(0, 5) : "";
  return `${dateKeyOf(option.startDate as DateLike) ?? ""}|${dateKeyOf(option.endDate as DateLike) ?? ""}|${time}`;
}

/** One option on its own: real days, not reversed, a real time. */
export function datePollOptionRefusal(option: DatePollOptionInput): DatePollOptionRefusal | null {
  if (!realDay(option.startDate) || !realDay(option.endDate)) return "bad_date";
  if (option.endDate < option.startDate) return "reversed_dates";
  if (planDays(option.startDate, option.endDate).length > DATE_POLL_MAX_OPTION_DAYS) return "too_long";
  if (option.startTime != null && !realTime(option.startTime)) return "bad_time";
  return null;
}

export type DatePollOptionsResult =
  | { ok: true; options: DatePollOption[] }
  | { ok: false; code: DatePollOptionRefusal; index: number | null };

/** The whole list a poll starts with: 2 to 6 options, each legal, no two the same. */
export function validateDatePollOptions(input: readonly DatePollOptionInput[]): DatePollOptionsResult {
  if (input.length < DATE_POLL_MIN_OPTIONS) return { ok: false, code: "too_few_options", index: null };
  if (input.length > DATE_POLL_MAX_OPTIONS) return { ok: false, code: "too_many_options", index: null };
  const seen = new Set<string>();
  const options: DatePollOption[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const refusal = datePollOptionRefusal(input[i]);
    if (refusal) return { ok: false, code: refusal, index: i };
    const key = datePollOptionKey(input[i]);
    if (seen.has(key)) return { ok: false, code: "duplicate_option", index: i };
    seen.add(key);
    options.push({ startDate: input[i].startDate, endDate: input[i].endDate, startTime: input[i].startTime ?? null });
  }
  return { ok: true, options };
}

/** Q5: the owner may add an option while there are fewer than 6 and it is not already there. */
export function datePollAddOptionRefusal(
  existing: ReadonlyArray<{ startDate: unknown; endDate: unknown; startTime?: unknown }>,
  added: DatePollOptionInput,
): DatePollOptionRefusal | null {
  if (existing.length >= DATE_POLL_MAX_OPTIONS) return "too_many_options";
  const refusal = datePollOptionRefusal(added);
  if (refusal) return refusal;
  const key = datePollOptionKey(added);
  return existing.some((option) => datePollOptionKey(option) === key) ? "duplicate_option" : null;
}

/** Q5: an option leaves only while nobody has voted on it, and a poll never drops below 2 options. */
export function datePollRemoveOptionRefusal(input: { optionCount: number; votesOnOption: number }): "option_has_votes" | "too_few_options" | null {
  if (input.votesOnOption > 0) return "option_has_votes";
  if (input.optionCount <= DATE_POLL_MIN_OPTIONS) return "too_few_options";
  return null;
}

/* ---------------------------------------------------------------------------------------------------------
 * Counting and the leading option
 * ------------------------------------------------------------------------------------------------------- */

export interface DatePollTally {
  optionId: string;
  yes: number;
  maybe: number;
  no: number;
}

/** One answer per guest per option; an answer for an option the poll does not have is not counted. */
export function tallyDatePoll(
  optionIds: readonly string[],
  votes: ReadonlyArray<{ optionId: string; answer: string }>,
): DatePollTally[] {
  const byOption = new Map<string, DatePollTally>(optionIds.map((id) => [id, { optionId: id, yes: 0, maybe: 0, no: 0 }]));
  for (const vote of votes) {
    const tally = byOption.get(vote.optionId);
    if (!tally) continue;
    if (vote.answer === "yes") tally.yes += 1;
    else if (vote.answer === "maybe") tally.maybe += 1;
    else if (vote.answer === "no") tally.no += 1;
  }
  return optionIds.map((id) => byOption.get(id)!);
}

export type DatePollLeader =
  | { kind: "none" }
  | { kind: "leader"; optionId: string }
  | { kind: "tied"; optionIds: string[] };

/**
 * Most Yes votes; a tie on Yes goes to more Maybe; still tied is a tie the owner breaks ("Tied. Pick one.").
 * No Yes vote anywhere is no leader at all: an option nobody said yes to is never labeled "Most yes votes".
 */
export function datePollLeader(tallies: readonly DatePollTally[]): DatePollLeader {
  const mostYes = Math.max(0, ...tallies.map((t) => t.yes));
  if (mostYes === 0) return { kind: "none" };
  const onYes = tallies.filter((t) => t.yes === mostYes);
  const mostMaybe = Math.max(...onYes.map((t) => t.maybe));
  const top = onYes.filter((t) => t.maybe === mostMaybe);
  return top.length === 1 ? { kind: "leader", optionId: top[0].optionId } : { kind: "tied", optionIds: top.map((t) => t.optionId) };
}

/* ---------------------------------------------------------------------------------------------------------
 * State
 * ------------------------------------------------------------------------------------------------------- */

export type DatePollState = "open" | "voting_closed" | "closed";

function msOf(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

/** `closed` once the owner picked or closed it; `voting_closed` once the deadline passed; else `open`. */
export function datePollState(poll: { closedAt?: Date | string | null; closesAt?: Date | string | null }, now: Date): DatePollState {
  if (poll.closedAt != null) return "closed";
  const deadline = msOf(poll.closesAt);
  return deadline != null && deadline <= now.getTime() ? "voting_closed" : "open";
}

/* ---------------------------------------------------------------------------------------------------------
 * Guests: a normalized voter, and what a guest may see
 * ------------------------------------------------------------------------------------------------------- */

/** The opt-in is stored true only with an email, exactly as on a reply. */
export function normalizeDatePollVoter(input: { name: string; email?: string | null; marketingOptIn?: boolean }): {
  name: string;
  email: string | null;
  marketingOptIn: boolean;
} {
  const email = typeof input.email === "string" && input.email.trim() !== "" ? input.email.trim() : null;
  return { name: input.name.trim(), email, marketingOptIn: email !== null && input.marketingOptIn === true };
}

/** The last answer per option wins; an option the poll does not have refuses the whole body. */
export function normalizeDatePollVotes(
  optionIds: readonly string[],
  votes: ReadonlyArray<{ optionId: string; answer: DatePollAnswer }>,
): { ok: true; votes: Array<{ optionId: string; answer: DatePollAnswer }> } | { ok: false; code: "unknown_option" } {
  const known = new Set(optionIds);
  const byOption = new Map<string, DatePollAnswer>();
  for (const vote of votes) {
    if (!known.has(vote.optionId)) return { ok: false, code: "unknown_option" };
    byOption.set(vote.optionId, vote.answer);
  }
  return { ok: true, votes: Array.from(byOption, ([optionId, answer]) => ({ optionId, answer })) };
}

export interface DatePollRows {
  poll: { id: string; closesAt?: Date | string | null; closedAt?: Date | string | null; pickedOptionId?: string | null };
  options: ReadonlyArray<{ id: string; position: number; startDate: unknown; endDate: unknown; startTime?: string | null }>;
  voters: ReadonlyArray<{ id: string; name: string }>;
  votes: ReadonlyArray<{ voterId: string; optionId: string; answer: string }>;
}

export interface DatePollOptionView {
  id: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  yes: number;
  maybe: number;
  no: number;
  /** First names of Yes voters. Present for a guest ONLY when the owner's "who's coming" switch is on. */
  yesNames?: string[];
}

export interface DatePollView {
  id: string;
  state: DatePollState;
  closesAt: string | null;
  voterCount: number;
  options: DatePollOptionView[];
  leader: DatePollLeader;
  /** The owner's pick on a closed poll; null when it closed with no pick, or is not closed. */
  picked: { optionId: string; startDate: string; endDate: string; startTime: string | null; yes: number } | null;
}

function iso(value: Date | string | null | undefined): string | null {
  const ms = msOf(value);
  return ms == null ? null : new Date(ms).toISOString();
}

function firstNames(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    const first = planShareFirstName(name);
    if (first) out.push(first);
  }
  return out;
}

function sortedOptions(rows: DatePollRows) {
  return rows.options.slice().sort((a, b) => a.position - b.position);
}

/**
 * What a GUEST may see (Q4): counts always; first names of Yes voters only when `showNames` is true; never a
 * Maybe or Can't name, never an email, a last name, a voter id or an edit key. Built from scratch, field by field,
 * so a column added to a row later is not published by default.
 */
export function datePollGuestView(rows: DatePollRows, opts: { showNames: boolean; now: Date }): DatePollView {
  const options = sortedOptions(rows);
  const tallies = tallyDatePoll(options.map((o) => o.id), rows.votes);
  const nameOf = new Map(rows.voters.map((voter) => [voter.id, voter.name]));
  const views: DatePollOptionView[] = options.map((option, i) => {
    const view: DatePollOptionView = {
      id: option.id,
      startDate: dateKeyOf(option.startDate as DateLike) ?? "",
      endDate: dateKeyOf(option.endDate as DateLike) ?? "",
      startTime: option.startTime ? String(option.startTime).slice(0, 5) : null,
      yes: tallies[i].yes,
      maybe: tallies[i].maybe,
      no: tallies[i].no,
    };
    if (opts.showNames) {
      view.yesNames = firstNames(
        rows.votes.filter((vote) => vote.optionId === option.id && vote.answer === "yes").map((vote) => nameOf.get(vote.voterId) ?? ""),
      );
    }
    return view;
  });
  const state = datePollState(rows.poll, opts.now);
  const pickedView = state === "closed" && rows.poll.pickedOptionId ? views.find((v) => v.id === rows.poll.pickedOptionId) : undefined;
  return {
    id: rows.poll.id,
    state,
    closesAt: iso(rows.poll.closesAt),
    voterCount: rows.voters.length,
    options: views,
    leader: datePollLeader(tallies),
    picked: pickedView
      ? { optionId: pickedView.id, startDate: pickedView.startDate, endDate: pickedView.endDate, startTime: pickedView.startTime, yes: pickedView.yes }
      : null,
  };
}

export interface DatePollOwnerOptionView extends DatePollOptionView {
  yesNames: string[];
  maybeNames: string[];
  noNames: string[];
  /** How many unbooked stops would move to Ideas if this option is picked. */
  movedStops: number;
  /** The booked stop that refuses this option, or null. */
  blocked: { stopId: string; title: string; dateKey: string; message: string } | null;
}

export interface DatePollOwnerView extends Omit<DatePollView, "options"> {
  options: DatePollOwnerOptionView[];
}

/** The OWNER's read: first names under every answer, never an email. Consequences are passed in per option. */
export function datePollOwnerView(
  rows: DatePollRows,
  opts: { now: Date; consequenceFor: (option: { startDate: string; endDate: string }) => { movedStops: number; blocked: DatePollOwnerOptionView["blocked"] } },
): DatePollOwnerView {
  const guest = datePollGuestView(rows, { showNames: true, now: opts.now });
  const nameOf = new Map(rows.voters.map((voter) => [voter.id, voter.name]));
  const namesFor = (optionId: string, answer: DatePollAnswer) =>
    firstNames(rows.votes.filter((vote) => vote.optionId === optionId && vote.answer === answer).map((vote) => nameOf.get(vote.voterId) ?? ""));
  return {
    ...guest,
    options: guest.options.map((option) => ({
      ...option,
      yesNames: option.yesNames ?? [],
      maybeNames: namesFor(option.id, "maybe"),
      noNames: namesFor(option.id, "no"),
      ...opts.consequenceFor(option),
    })),
  };
}

/* ---------------------------------------------------------------------------------------------------------
 * Picking: would these dates move a booked stop?
 * ------------------------------------------------------------------------------------------------------- */

export interface DatePollStop {
  id: string;
  title: string;
  dayNumber: number | null;
  booked: boolean;
}

export interface DisplacedStop {
  stop: DatePollStop;
  /** The day the stop is booked for today. */
  dateKey: string;
}

/**
 * Q7: an option is refused when it would move a booked stop off its date. A booked stop keeps its day NUMBER on a
 * date change, so its date moves whenever the plan's first day moves, and it leaves the plan when its day is
 * dropped. On a plan whose dates were never chosen the stored window is a placeholder, so only a dropped day
 * counts there (the existing date-change rule).
 */
export function datePollDisplacedStops(input: {
  oldStart: DateLike;
  oldEnd: DateLike;
  datesConfirmed: boolean;
  newStart: DateLike;
  newEnd: DateLike;
  stops: readonly DatePollStop[];
}): DisplacedStop[] {
  const oldDays = planDays(input.oldStart, input.oldEnd);
  const newDays = planDays(input.newStart, input.newEnd);
  const out: DisplacedStop[] = [];
  for (const stop of input.stops) {
    if (!stop.booked) continue;
    const day = Number(stop.dayNumber);
    if (!Number.isInteger(day) || day < 1) continue;
    const was = oldDays[day - 1]?.dateKey;
    if (!was) continue;
    const next = newDays[day - 1]?.dateKey ?? null;
    if (next === null || (input.datesConfirmed && next !== was)) out.push({ stop, dateKey: was });
  }
  return out;
}

/** P46: the booked stop that refuses the pick, with the day it is booked for. */
export function datePollBlockedSentence(displaced: DisplacedStop): string {
  return `${displaced.stop.title} is booked for ${planDayLabel(displaced.dateKey)}. Change the booking before you pick these dates.`;
}

/** What picking one option does to the plan's stops: who moves to Ideas, and which booked stop refuses it. */
export function datePollPickConsequence(input: {
  oldStart: DateLike;
  oldEnd: DateLike;
  datesConfirmed: boolean;
  newStart: DateLike;
  newEnd: DateLike;
  stops: readonly DatePollStop[];
}): { movedStops: DatePollStop[]; displaced: DisplacedStop[] } {
  const shrink = datesShrinkConsequence({ ...input, stops: input.stops });
  return { movedStops: shrink.movedStops as DatePollStop[], displaced: datePollDisplacedStops(input) };
}
