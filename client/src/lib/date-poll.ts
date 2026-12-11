/**
 * Group date polls: the client's copy and small pure helpers (board-group-date-polls, strings P1 to P59,
 * approved Dec 11 2026; P30 as replaced by ruling Q3). The rules themselves live in @shared/date-poll;
 * nothing here decides who leads, what a guest may see or whether a pick is allowed.
 */
import {
  DATE_POLL_MAX_OPTIONS,
  DATE_POLL_MIN_OPTIONS,
  datePollOptionKey,
  type DatePollAnswer,
  type DatePollOptionInput,
  type DatePollOwnerOptionView,
  type DatePollOwnerView,
  type DatePollView,
} from "@shared/date-poll";

export const DATE_POLL_COPY = {
  entryLabel: "Not sure when?", // P1
  start: "Start a date poll", // P2
  intro: "Pick 2 to 6 options. Guests vote on your share link. They don't need an account.", // P3
  option: (n: number) => `Option ${n}`, // P4
  addOption: "Add an option", // P5
  remove: "Remove", // P6
  firstDay: "First day", // P7
  lastDay: "Last day", // P8
  date: "Date", // P9
  time: "Time (optional)", // P10
  days: (n: number) => `${n} ${n === 1 ? "day" : "days"}`, // P11
  deadline: "Voting closes (optional)", // P12
  noDeadline: "No deadline", // P13
  namesNote: "Guests see vote counts. They see first names only if \"Show who's coming to guests\" is on.", // P14
  startAndCopy: "Start poll and copy link", // P15
  needTwo: "Add at least 2 different options.", // P16
  sameOptions: "Two options are the same.", // P17
  bookedWarning: "This plan has a booked stop. Dates that move it can't be picked until you change the booking.", // P18
  started: "Poll started. Link copied.", // P19
  guestTitle: "When works for you?", // P20
  guestIntro: (owner: string, plan: string) => `${owner} is picking dates for ${plan}. Vote on each option.`, // P21
  closesOn: (date: string) => `Voting closes ${date}.`, // P22
  yes: "Yes", // P23
  maybe: "Maybe", // P24
  cant: "Can't", // P25
  nYes: (n: number) => `${n} yes`, // P26
  nMaybe: (n: number) => `${n} maybe`, // P27
  nCant: (n: number) => `${n} can't`, // P28
  yesNames: (names: readonly string[]) => `Yes: ${names.join(", ")}`, // P29
  emailNote: "Optional. We only use it to reach you about this plan.", // P30, as replaced by ruling Q3
  send: "Send my votes", // P31
  update: "Update my votes", // P32
  saved: "Your votes are saved. You can change them until voting closes.", // P33
  privacyNames: "Other guests see your first name next to the options you said yes to.", // P34
  privacyCounts: "Other guests see vote counts only. Your name is shown to the plan owner.", // P35
  needNameAndVote: "Add your name and vote on at least one option.", // P36
  votingClosed: (owner: string) => `Voting is closed. ${owner} is picking the dates.`, // P37
  leadingSoFar: "Most yes votes so far", // P38
  ownerTitle: "Date poll", // P39
  peopleVoted: (n: number) => `${n} ${n === 1 ? "person" : "people"} voted`, // P40
  leading: "Most yes votes", // P41
  tied: "Tied. Pick one.", // P42
  useDates: "Use these dates", // P43
  confirmTitle: (range: string) => `Set the plan to ${range} and close the poll?`, // P44
  movedToIdeas: (n: number) => `${n} ${n === 1 ? "stop" : "stops"} on days outside these dates ${n === 1 ? "moves" : "move"} to Ideas.`, // P45
  closeNoPick: "Close without picking", // P47
  noVotes: "No votes yet. Share the link to get replies.", // P49
  ownerCloses: (date: string) => `Voting closes ${date}`, // P50
  ownerClosed: (date: string) => `Voting closed ${date}`, // P50, after the deadline
  picked: "Dates picked", // P52
  pickedBy: (owner: string) => `The group voted and ${owner} picked these dates.`, // P54
  saidYes: (n: number, m: number) => `${n} of ${m} said yes to these dates.`, // P55
  closedNoPick: "Poll closed. No dates were picked.", // P56
  youVotedYes: "You voted yes to these dates.", // P57
  datesSet: (range: string) => `Dates set from the poll: ${range}.`, // P58
  entryNote: "Let the group vote on dates before you set them.", // P59
  // Reused as they are on the reply card and the share popover.
  yourName: "Your name",
  email: "Email (optional)",
  marketing: "Also send me trip ideas and news from Traveloure. You can unsubscribe at any time.",
  copyLink: "Copy link",
  linkCopied: "Link copied",
  cancel: "Cancel",
} as const;

/** Lines the approved board draws without a number, plus the lines this build adds. All UNAPPROVED. */
export const DATE_POLL_DRAFT_COPY = {
  guestsSeePicked: "Guests see the picked dates on the share link.",
  planUnchanged: "The plan below is unchanged.",
  maybeNames: (names: readonly string[]) => `Maybe: ${names.join(", ")}`,
  cantNames: (names: readonly string[]) => `Can't: ${names.join(", ")}`,
  ownerFallback: "The plan owner",
  eventTimeOffer: (time: string) => `Set the event to start at ${time}?`,
  eventTimeApply: "Set start time",
  eventTimeDone: (time: string) => `Start time set to ${time}.`,
  failed: "Something went wrong. Please try again.",
  tooMany: "Too many tries. Wait a few minutes and try again.",
  full: "This poll has reached its vote limit.",
  alreadyOpen: "This plan already has an open date poll.",
  deadlinePast: "Pick a deadline that is still ahead.",
  badDates: "Check the dates on each option.",
} as const;

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function parts(day: string): { weekday: string; date: number; month: string; year: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day ?? ""));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  return { weekday: WEEKDAY[d.getUTCDay()], date: d.getUTCDate(), month: MONTH[d.getUTCMonth()], year: d.getUTCFullYear() };
}

/** `Fri 9 Apr`. A calendar day has no zone, so it is never read through the browser's. */
export function pollDayLabel(day: string): string {
  const p = parts(day);
  return p ? `${p.weekday} ${p.date} ${p.month}` : String(day ?? "");
}

/**
 * One option as the board writes it: `Fri 9 to Mon 12 Apr` for a range in one month, `Fri 30 Apr to Mon 3 May`
 * across months, `Fri 9 Apr` for one day, with ` \u00B7 19:00` when the option has a time.
 */
export function pollOptionLabel(option: { startDate: string; endDate: string; startTime?: string | null }): string {
  const a = parts(option.startDate);
  const b = parts(option.endDate);
  let label: string;
  if (!a || !b) label = `${option.startDate} to ${option.endDate}`;
  else if (option.startDate === option.endDate) label = `${a.weekday} ${a.date} ${a.month}`;
  else if (a.month === b.month && a.year === b.year) label = `${a.weekday} ${a.date} to ${b.weekday} ${b.date} ${b.month}`;
  else label = `${a.weekday} ${a.date} ${a.month} to ${b.weekday} ${b.date} ${b.month}`;
  const time = option.startTime ? String(option.startTime).slice(0, 5) : "";
  return time ? `${label} \u00B7 ${time}` : label;
}

/** How many days an option covers; 0 when either end is unusable or the range is reversed. */
export function pollOptionDays(option: { startDate: string; endDate: string }): number {
  const a = Date.parse(`${option.startDate}T00:00:00Z`);
  const b = Date.parse(`${option.endDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** The deadline as a day, in the reader's own zone: it is an instant, unlike an option's days. */
export function pollDeadlineLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`;
}

/** A deadline day picked in the form closes voting at the end of that day, in the owner's zone. */
export function pollDeadlineIso(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function pollCountsLine(option: { yes: number; maybe: number; no: number }): string {
  return `${DATE_POLL_COPY.nYes(option.yes)} \u00B7 ${DATE_POLL_COPY.nMaybe(option.maybe)} \u00B7 ${DATE_POLL_COPY.nCant(option.no)}`;
}

/** The label on one option, or null. A guest never sees "Tied. Pick one."; that is the owner's line. */
export function pollLeaderTag(poll: Pick<DatePollView, "leader">, optionId: string, audience: "guest" | "owner"): string | null {
  if (poll.leader.kind !== "leader" || poll.leader.optionId !== optionId) return null;
  return audience === "owner" ? DATE_POLL_COPY.leading : DATE_POLL_COPY.leadingSoFar;
}

/* ---------------------------------------------------------------------------------------------------------
 * Owner: the start form
 * ------------------------------------------------------------------------------------------------------- */

export interface PollDraftOption {
  startDate: string;
  endDate: string;
  startTime: string;
}

export const EMPTY_POLL_DRAFT_OPTION: PollDraftOption = { startDate: "", endDate: "", startTime: "" };

/** A row is filled when it has its days. On a one-day occasion the last day is the first day. */
export function pollDraftToOptions(rows: readonly PollDraftOption[], oneDay: boolean): DatePollOptionInput[] {
  const out: DatePollOptionInput[] = [];
  for (const row of rows) {
    const startDate = row.startDate;
    const endDate = oneDay ? row.startDate : row.endDate;
    if (!startDate || !endDate) continue;
    out.push({ startDate, endDate, startTime: oneDay && row.startTime ? row.startTime : null });
  }
  return out;
}

/** What stops the start button, in the board's words; null when the form can be sent. */
export function pollDraftProblem(rows: readonly PollDraftOption[], oneDay: boolean): string | null {
  const options = pollDraftToOptions(rows, oneDay);
  const keys = options.map((o) => datePollOptionKey(o));
  if (new Set(keys).size !== keys.length) return DATE_POLL_COPY.sameOptions;
  if (options.length < DATE_POLL_MIN_OPTIONS) return DATE_POLL_COPY.needTwo;
  if (options.some((o) => o.endDate < o.startDate)) return DATE_POLL_DRAFT_COPY.badDates;
  return null;
}

export function pollCanAddRow(count: number): boolean {
  return count < DATE_POLL_MAX_OPTIONS;
}

/** The owner's sentence for a refusal code from the server. */
export function pollOwnerError(code: unknown): string {
  switch (code) {
    case "duplicate_option":
      return DATE_POLL_COPY.sameOptions;
    case "too_few_options":
      return DATE_POLL_COPY.needTwo;
    case "poll_open":
      return DATE_POLL_DRAFT_COPY.alreadyOpen;
    case "deadline_passed":
      return DATE_POLL_DRAFT_COPY.deadlinePast;
    case "bad_date":
    case "reversed_dates":
    case "too_long":
    case "bad_time":
      return DATE_POLL_DRAFT_COPY.badDates;
    default:
      return DATE_POLL_DRAFT_COPY.failed;
  }
}

/* ---------------------------------------------------------------------------------------------------------
 * Owner: results
 * ------------------------------------------------------------------------------------------------------- */

/** An option can be removed while nobody has voted on it and the poll keeps at least 2 options. */
export function pollOptionRemovable(poll: Pick<DatePollOwnerView, "options" | "state">, option: DatePollOwnerOptionView): boolean {
  return poll.state !== "closed" && poll.options.length > DATE_POLL_MIN_OPTIONS && option.yes + option.maybe + option.no === 0;
}

/** "Use these dates" is off, with the server's own sentence naming the stop, when the option moves a booked stop. */
export function pollPickState(poll: Pick<DatePollOwnerView, "state">, option: Pick<DatePollOwnerOptionView, "blocked">): {
  disabled: boolean;
  reason: string | null;
} {
  if (poll.state === "closed") return { disabled: true, reason: null };
  return option.blocked ? { disabled: true, reason: option.blocked.message } : { disabled: false, reason: null };
}

/* ---------------------------------------------------------------------------------------------------------
 * Guest: votes and the edit key
 * ------------------------------------------------------------------------------------------------------- */

export type PollVoteDraft = Record<string, DatePollAnswer>;

export const POLL_VOTE_BUTTONS: ReadonlyArray<{ answer: DatePollAnswer; label: string }> = [
  { answer: "yes", label: DATE_POLL_COPY.yes },
  { answer: "maybe", label: DATE_POLL_COPY.maybe },
  { answer: "no", label: DATE_POLL_COPY.cant },
];

/** Only answers for options the poll still has are sent. */
export function pollVoteBody(input: { name: string; email: string; marketing: boolean; draft: PollVoteDraft; optionIds: readonly string[] }) {
  const email = input.email.trim();
  return {
    name: input.name.trim(),
    ...(email ? { email, marketingOptIn: input.marketing } : {}),
    votes: input.optionIds.filter((id) => input.draft[id]).map((id) => ({ optionId: id, answer: input.draft[id] })),
  };
}

export function pollVoteProblem(input: { name: string; draft: PollVoteDraft; optionIds: readonly string[] }): string | null {
  const answered = input.optionIds.some((id) => input.draft[id]);
  return input.name.trim() && answered ? null : DATE_POLL_COPY.needNameAndVote;
}

export function pollVoteDraftFrom(votes: ReadonlyArray<{ optionId: string; answer: DatePollAnswer }> | undefined): PollVoteDraft {
  const draft: PollVoteDraft = {};
  for (const vote of votes ?? []) draft[vote.optionId] = vote.answer;
  return draft;
}

/** The guest's edit key lives in their browser, in a bucket named by the poll. */
export function pollManageStorageKey(pollId: string): string {
  return `date-poll-manage:${pollId}`;
}

export function pollGuestError(status: number, code: unknown): string {
  if (status === 429) return DATE_POLL_DRAFT_COPY.tooMany;
  if (code === "voter_cap") return DATE_POLL_DRAFT_COPY.full;
  return DATE_POLL_DRAFT_COPY.failed;
}

/** P57: the guest said yes to the option the owner picked. */
export function pollVotedYesToPick(poll: Pick<DatePollView, "picked">, mine: { votes: ReadonlyArray<{ optionId: string; answer: string }> } | undefined): boolean {
  return !!poll.picked && !!mine && mine.votes.some((v) => v.optionId === poll.picked!.optionId && v.answer === "yes");
}

/* ---------------------------------------------------------------------------------------------------------
 * Guest: the load and send flow, with the fetch and the storage passed in so a test can drive it
 * ------------------------------------------------------------------------------------------------------- */

export interface GuestPollMine {
  name: string;
  email: string | null;
  marketingOptIn: boolean;
  votes: Array<{ optionId: string; answer: DatePollAnswer }>;
}

export interface GuestPollState {
  poll: DatePollView | null;
  mine?: GuestPollMine;
}

export interface PollKeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type PollFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; credentials?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<any>;
}>;

export const POLL_MANAGE_HEADER = "X-Plan-Share-Manage";

function storedKey(store: PollKeyStore | null, pollId: string): string | null {
  try {
    return store?.getItem(pollManageStorageKey(pollId)) ?? null;
  } catch {
    return null;
  }
}

function storeKey(store: PollKeyStore | null, pollId: string, key: string | null): void {
  try {
    if (key) store?.setItem(pollManageStorageKey(pollId), key);
    else store?.removeItem(pollManageStorageKey(pollId));
  } catch {
    /* A browser with storage off still votes; it just cannot change the vote later. */
  }
}

async function readGuestPoll(doFetch: PollFetch, token: string, key: string | null): Promise<GuestPollState | null> {
  const res = await doFetch(`/api/plan-share/${encodeURIComponent(token)}/date-poll`, {
    headers: key ? { [POLL_MANAGE_HEADER]: key } : {},
    credentials: "same-origin",
  });
  if (!res.ok) return null;
  return (await res.json()) as GuestPollState;
}

/**
 * The poll and, when this browser holds an edit key for it, the browser's own votes. A key that no longer
 * names a vote on this poll is dropped, so the browser starts again with a first vote.
 */
export async function loadGuestPoll(input: { token: string; fetch: PollFetch; store: PollKeyStore | null }): Promise<{
  state: GuestPollState;
  key: string | null;
} | null> {
  const first = await readGuestPoll(input.fetch, input.token, null);
  if (!first) return null;
  if (!first.poll) return { state: first, key: null };
  const stored = storedKey(input.store, first.poll.id);
  if (!stored) return { state: first, key: null };
  const withKey = await readGuestPoll(input.fetch, input.token, stored);
  if (withKey?.mine) return { state: withKey, key: stored };
  storeKey(input.store, first.poll.id, null);
  return { state: first, key: null };
}

export type SendGuestVotesResult =
  | { kind: "saved"; state: GuestPollState; key: string | null }
  | { kind: "closed"; state: GuestPollState | null }
  | { kind: "error"; message: string };

/** The first send is a POST and keeps the key the server returns once; every later send is a PUT with that key. */
export async function sendGuestVotes(input: {
  token: string;
  pollId: string;
  key: string | null;
  body: ReturnType<typeof pollVoteBody>;
  fetch: PollFetch;
  store: PollKeyStore | null;
}): Promise<SendGuestVotesResult> {
  let res: Awaited<ReturnType<PollFetch>>;
  try {
    res = await input.fetch(`/api/plan-share/${encodeURIComponent(input.token)}/date-poll/votes`, {
      method: input.key ? "PUT" : "POST",
      headers: { "Content-Type": "application/json", ...(input.key ? { [POLL_MANAGE_HEADER]: input.key } : {}) },
      credentials: "same-origin",
      body: JSON.stringify(input.body),
    });
  } catch {
    return { kind: "error", message: DATE_POLL_DRAFT_COPY.failed };
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (payload?.error === "voting_closed") {
      // Voting ended while the form was open: the caller shows the closed state, not an error.
      return { kind: "closed", state: await readGuestPoll(input.fetch, input.token, input.key).catch(() => null) };
    }
    return { kind: "error", message: pollGuestError(res.status, payload?.error) };
  }
  let key = input.key;
  if (!key && typeof payload?.manageKey === "string") {
    key = payload.manageKey;
    storeKey(input.store, input.pollId, key);
  }
  return { kind: "saved", state: { poll: payload.poll ?? null, mine: payload.mine }, key };
}
