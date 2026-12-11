/**
 * Group date polls: locks, reads and writes (migration 486; rulings Q1 to Q10, Leon, Dec 11 2026).
 *
 * The poll belongs to the plan. Owner rails are owner-tier at the route; guest rails resolve the plan from the live
 * share link through `loadPublicShareContext`, so every refused link is the same 404 the share page gives.
 *
 * Every write runs inside one transaction that locks the poll row first. That serializes votes against the pick:
 * a vote can never land on a poll the owner has just closed, and two picks can never both win.
 *
 * Picking runs the plan's existing date change (the trip writer that stamps the dates as chosen, then the move of
 * dropped days' stops to Ideas) and closes the poll, under that lock. The change notice and the leg recompute
 * follow the commit. No guest IP, user agent or session id is stored, and a guest's edit key is stored only as
 * its hash.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  planDatePollOptions,
  planDatePollVoters,
  planDatePollVotes,
  planDatePolls,
  trips,
  userExperiences,
} from "@shared/schema";
import { mintPlanShareManageKey, planShareShowsGoing, sha256Hex } from "@shared/plan-share";
import { PLAN_SHARE_CONSENT_COPY_VERSION } from "@shared/plan-share-rsvp";
import {
  DATE_POLL_VOTER_CAP,
  datePollAddOptionRefusal,
  datePollBlockedSentence,
  datePollGuestView,
  datePollOwnerView,
  datePollPickConsequence,
  datePollRemoveOptionRefusal,
  datePollState,
  normalizeDatePollVoter,
  normalizeDatePollVotes,
  validateDatePollOptions,
  type CreateDatePollInput,
  type DatePollAnswer,
  type DatePollOptionInput,
  type DatePollOwnerView,
  type DatePollRows,
  type DatePollStop,
  type DatePollView,
  type DatePollVoteInput,
} from "@shared/date-poll";
import { loadPublicShareContext } from "./plan-share.service";
import { notifyPlanChangeMovedStops } from "./plan-change-notice.service";
import { enqueuePlanLegRecompute } from "./routing/plan-legs-queue";

export class DatePollRefusal extends Error {
  constructor(
    public status: number,
    public code: string,
    message = "Not found",
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function notFound(): DatePollRefusal {
  return new DatePollRefusal(404, "not_found", "Not found");
}

type Executor = typeof db | any;

async function loadRows(tx: Executor, pollId: string): Promise<DatePollRows | null> {
  const [poll] = await tx.select().from(planDatePolls).where(eq(planDatePolls.id, pollId)).limit(1);
  if (!poll) return null;
  const options = await tx
    .select()
    .from(planDatePollOptions)
    .where(eq(planDatePollOptions.pollId, pollId))
    .orderBy(asc(planDatePollOptions.position));
  const voters = await tx
    .select({ id: planDatePollVoters.id, name: planDatePollVoters.name })
    .from(planDatePollVoters)
    .where(eq(planDatePollVoters.pollId, pollId))
    .orderBy(asc(planDatePollVoters.createdAt));
  const votes = voters.length
    ? await tx
        .select({ voterId: planDatePollVotes.voterId, optionId: planDatePollVotes.optionId, answer: planDatePollVotes.answer })
        .from(planDatePollVotes)
        .where(inArray(planDatePollVotes.voterId, voters.map((v: { id: string }) => v.id)))
    : [];
  return { poll, options, voters, votes };
}

/** The plan's poll to show: the open one, else the most recently closed one. */
async function currentPollId(tx: Executor, tripId: string): Promise<string | null> {
  const [open] = await tx
    .select({ id: planDatePolls.id })
    .from(planDatePolls)
    .where(and(eq(planDatePolls.tripId, tripId), isNull(planDatePolls.closedAt)))
    .limit(1);
  if (open) return open.id;
  const [last] = await tx
    .select({ id: planDatePolls.id })
    .from(planDatePolls)
    .where(eq(planDatePolls.tripId, tripId))
    .orderBy(desc(planDatePolls.closedAt))
    .limit(1);
  return last?.id ?? null;
}

/** Lock the plan's OPEN poll for the rest of the transaction. No open poll is the one 404. */
async function lockOpenPoll(tx: Executor, tripId: string) {
  const [poll] = await tx
    .select()
    .from(planDatePolls)
    .where(and(eq(planDatePolls.tripId, tripId), isNull(planDatePolls.closedAt)))
    .for("update")
    .limit(1);
  if (!poll) throw notFound();
  return poll;
}

async function planStops(tripId: string): Promise<DatePollStop[]> {
  const items = await storage.getItineraryItems(tripId);
  return items.map((item: any) => ({
    id: String(item.id),
    title: String(item.title ?? item.name ?? ""),
    dayNumber: item.dayNumber ?? null,
    booked: !!item.bookingId,
  }));
}

async function ownerViewFor(tx: Executor, tripId: string, pollId: string, now: Date): Promise<DatePollOwnerView> {
  const rows = await loadRows(tx, pollId);
  if (!rows) throw notFound();
  const [trip] = await tx.select().from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!trip) throw notFound();
  const stops = await planStops(tripId);
  return datePollOwnerView(rows, {
    now,
    consequenceFor: (option) => {
      const consequence = datePollPickConsequence({
        oldStart: trip.startDate as any,
        oldEnd: trip.endDate as any,
        datesConfirmed: trip.datesConfirmedAt != null,
        newStart: option.startDate,
        newEnd: option.endDate,
        stops,
      });
      const first = consequence.displaced[0];
      return {
        movedStops: consequence.movedStops.filter((stop) => !stop.booked).length,
        blocked: first
          ? { stopId: first.stop.id, title: first.stop.title, dateKey: first.dateKey, message: datePollBlockedSentence(first) }
          : null,
      };
    },
  });
}

export interface OwnerDatePollState {
  poll: DatePollOwnerView | null;
  /** P18: the plan holds a booked stop, so some dates may not be pickable. */
  hasBookedStop: boolean;
}

/** The owner's read: the open poll, else the last closed one, else null. */
export async function getOwnerDatePoll(tripId: string, now = new Date()): Promise<OwnerDatePollState> {
  const pollId = await currentPollId(db, tripId);
  const stops = await planStops(tripId);
  return {
    poll: pollId ? await ownerViewFor(db, tripId, pollId, now) : null,
    hasBookedStop: stops.some((stop) => stop.booked),
  };
}

/** Start a poll. One open poll per plan: a second start is a 409, and the partial unique index backs it. */
export async function createDatePoll(
  tripId: string,
  userId: string,
  input: CreateDatePollInput,
  now = new Date(),
): Promise<OwnerDatePollState> {
  const checked = validateDatePollOptions(input.options);
  if (!checked.ok) throw new DatePollRefusal(400, checked.code, "Invalid options", { index: checked.index });
  const closesAt = input.closesAt ? new Date(input.closesAt) : null;
  if (closesAt && closesAt.getTime() <= now.getTime()) {
    throw new DatePollRefusal(400, "deadline_passed", "The deadline is in the past.");
  }

  const pollId = await db.transaction(async (tx) => {
    const [trip] = await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    if (!trip) throw notFound();
    const [open] = await tx
      .select({ id: planDatePolls.id })
      .from(planDatePolls)
      .where(and(eq(planDatePolls.tripId, tripId), isNull(planDatePolls.closedAt)))
      .limit(1);
    if (open) throw new DatePollRefusal(409, "poll_open", "This plan already has an open date poll.");
    const [poll] = await tx
      .insert(planDatePolls)
      .values({ tripId, createdBy: userId, closesAt, createdAt: now })
      .returning({ id: planDatePolls.id });
    await tx.insert(planDatePollOptions).values(
      checked.options.map((option, i) => ({
        pollId: poll.id,
        position: i,
        startDate: option.startDate,
        endDate: option.endDate,
        startTime: option.startTime,
        createdAt: now,
      })),
    );
    return poll.id;
  });
  const stops = await planStops(tripId);
  return { poll: await ownerViewFor(db, tripId, pollId, now), hasBookedStop: stops.some((stop) => stop.booked) };
}

/** Q5: add an option to the open poll, up to 6. */
export async function addDatePollOption(tripId: string, input: DatePollOptionInput, now = new Date()): Promise<DatePollOwnerView> {
  const pollId = await db.transaction(async (tx) => {
    const poll = await lockOpenPoll(tx, tripId);
    const existing = await tx.select().from(planDatePollOptions).where(eq(planDatePollOptions.pollId, poll.id));
    const refusal = datePollAddOptionRefusal(existing, input);
    if (refusal) {
      const conflict = refusal === "too_many_options" || refusal === "duplicate_option";
      throw new DatePollRefusal(conflict ? 409 : 400, refusal, "Invalid option");
    }
    const position = existing.reduce((max: number, option: { position: number }) => Math.max(max, option.position), -1) + 1;
    await tx.insert(planDatePollOptions).values({
      pollId: poll.id,
      position,
      startDate: input.startDate,
      endDate: input.endDate,
      startTime: input.startTime ?? null,
      createdAt: now,
    });
    return poll.id;
  });
  return ownerViewFor(db, tripId, pollId, now);
}

/** Q5: remove an option from the open poll only while it has no votes, and never below 2 options. */
export async function removeDatePollOption(tripId: string, optionId: string, now = new Date()): Promise<DatePollOwnerView> {
  const pollId = await db.transaction(async (tx) => {
    const poll = await lockOpenPoll(tx, tripId);
    const options = await tx
      .select({ id: planDatePollOptions.id })
      .from(planDatePollOptions)
      .where(eq(planDatePollOptions.pollId, poll.id));
    if (!options.some((option: { id: string }) => option.id === optionId)) throw notFound();
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(planDatePollVotes)
      .where(eq(planDatePollVotes.optionId, optionId));
    const refusal = datePollRemoveOptionRefusal({ optionCount: options.length, votesOnOption: Number(count?.n ?? 0) });
    if (refusal) {
      throw new DatePollRefusal(409, refusal, refusal === "option_has_votes" ? "This option has votes." : "A poll needs at least 2 options.");
    }
    await tx.delete(planDatePollOptions).where(eq(planDatePollOptions.id, optionId));
    return poll.id;
  });
  return ownerViewFor(db, tripId, pollId, now);
}

export interface PickDatePollResult {
  poll: DatePollOwnerView;
  startDate: string;
  endDate: string;
  movedStops: Array<{ id: string; title: string; dayNumber: number | null }>;
  /** Q1: the picked time, offered as the event's start time when the plan has exactly one event. Nothing is written. */
  eventTimeOffer: { experienceId: string; startTime: string } | null;
}

/**
 * "Use these dates". Under the poll's lock: refuse an option that would move a booked stop (naming it), run the
 * plan's date change, then close the poll with the pick recorded. A refusal or a failed date change rolls the
 * close back, so the poll stays open.
 */
export async function pickDatePollOption(tripId: string, optionId: string, now = new Date()): Promise<PickDatePollResult> {
  const result = await db.transaction(async (tx) => {
    const poll = await lockOpenPoll(tx, tripId);
    const [option] = await tx
      .select()
      .from(planDatePollOptions)
      .where(and(eq(planDatePollOptions.id, optionId), eq(planDatePollOptions.pollId, poll.id)))
      .limit(1);
    if (!option) throw notFound();
    const trip = await storage.getTrip(tripId);
    if (!trip) throw notFound();

    const startDate = String(option.startDate).slice(0, 10);
    const endDate = String(option.endDate).slice(0, 10);
    const consequence = datePollPickConsequence({
      oldStart: trip.startDate as any,
      oldEnd: trip.endDate as any,
      datesConfirmed: (trip as any).datesConfirmedAt != null,
      newStart: startDate,
      newEnd: endDate,
      stops: await planStops(tripId),
    });
    const blocked = consequence.displaced[0];
    if (blocked) {
      throw new DatePollRefusal(409, "booked_stop", datePollBlockedSentence(blocked), {
        blocked: consequence.displaced.map((d) => ({ id: d.stop.id, title: d.stop.title, dateKey: d.dateKey })),
      });
    }
    const movedStops = consequence.movedStops.map((stop) => ({ id: stop.id, title: stop.title, dayNumber: stop.dayNumber }));

    // The plan's existing date change, in its existing order: the trip's one writer (which stamps the dates as
    // chosen), then the move to Ideas. Nothing is deleted.
    await storage.updateTrip(tripId, { startDate, endDate } as any);
    for (const stop of movedStops) {
      await storage.updateItineraryItem(stop.id, { dayNumber: null } as any);
    }

    const closed = await tx
      .update(planDatePolls)
      .set({ closedAt: now, pickedOptionId: option.id })
      .where(and(eq(planDatePolls.id, poll.id), isNull(planDatePolls.closedAt)))
      .returning({ id: planDatePolls.id });
    if (closed.length === 0) throw notFound();
    return {
      pollId: poll.id,
      ownerId: (trip.userId ?? null) as string | null,
      startDate,
      endDate,
      movedStops,
      startTime: option.startTime ?? null,
    };
  });

  // Best effort, after the commit: neither may fail the pick.
  if (result.movedStops.length > 0) {
    await notifyPlanChangeMovedStops({ tripId, ownerId: result.ownerId as any, movedCount: result.movedStops.length }).catch(
      () => undefined,
    );
  }
  enqueuePlanLegRecompute(tripId);

  let eventTimeOffer: PickDatePollResult["eventTimeOffer"] = null;
  if (result.startTime) {
    const events = await db
      .select({ id: userExperiences.id })
      .from(userExperiences)
      .where(eq(userExperiences.tripId, tripId))
      .limit(2);
    if (events.length === 1) eventTimeOffer = { experienceId: events[0].id, startTime: String(result.startTime).slice(0, 5) };
  }
  return {
    poll: await ownerViewFor(db, tripId, result.pollId, now),
    startDate: result.startDate,
    endDate: result.endDate,
    movedStops: result.movedStops,
    eventTimeOffer,
  };
}

/** "Close without picking": one atomic conditional, so a second press and a concurrent pick are both no-ops. */
export async function closeDatePoll(tripId: string, now = new Date()): Promise<DatePollOwnerView> {
  const closed = await db
    .update(planDatePolls)
    .set({ closedAt: now })
    .where(and(eq(planDatePolls.tripId, tripId), isNull(planDatePolls.closedAt)))
    .returning({ id: planDatePolls.id });
  if (closed.length === 0) throw notFound();
  return ownerViewFor(db, tripId, closed[0].id, now);
}

/* ---------------------------------------------------------------------------------------------------------
 * Guests
 * ------------------------------------------------------------------------------------------------------- */

export interface GuestDatePollMine {
  name: string;
  email: string | null;
  marketingOptIn: boolean;
  votes: Array<{ optionId: string; answer: DatePollAnswer }>;
}

export interface GuestDatePollState {
  poll: DatePollView | null;
  /** The guest's own answers, when their browser sent its edit key for THIS poll. */
  mine?: GuestDatePollMine;
}

async function mineFor(tx: Executor, pollId: string, manageKey: string): Promise<{ voterId: string; mine: GuestDatePollMine } | null> {
  if (typeof manageKey !== "string" || manageKey.trim() === "") return null;
  const [voter] = await tx
    .select()
    .from(planDatePollVoters)
    .where(and(eq(planDatePollVoters.manageTokenSha256, sha256Hex(manageKey)), eq(planDatePollVoters.pollId, pollId)))
    .limit(1);
  if (!voter) return null;
  const votes = await tx
    .select({ optionId: planDatePollVotes.optionId, answer: planDatePollVotes.answer })
    .from(planDatePollVotes)
    .where(eq(planDatePollVotes.voterId, voter.id));
  return {
    voterId: voter.id,
    mine: {
      name: voter.name,
      email: voter.email ?? null,
      marketingOptIn: voter.marketingOptIn === true,
      votes: votes.map((vote: { optionId: string; answer: string }) => ({
        optionId: vote.optionId,
        answer: vote.answer as DatePollAnswer,
      })),
    },
  };
}

/** The share link's read. A refused link is null (the route's one 404); a plan with no poll is `{ poll: null }`. */
export async function getGuestDatePoll(token: string, manageKey: string, now = new Date()): Promise<GuestDatePollState | null> {
  const context = await loadPublicShareContext(token, now);
  if (!context) return null;
  const pollId = await currentPollId(db, context.trip.id);
  if (!pollId) return { poll: null };
  const rows = await loadRows(db, pollId);
  if (!rows) return { poll: null };
  const state: GuestDatePollState = {
    poll: datePollGuestView(rows, { showNames: planShareShowsGoing(context.trip.preferences), now }),
  };
  const mine = await mineFor(db, pollId, manageKey);
  if (mine) state.mine = mine.mine;
  return state;
}

async function replaceVotes(
  tx: Executor,
  voterId: string,
  votes: Array<{ optionId: string; answer: DatePollAnswer }>,
  now: Date,
): Promise<void> {
  await tx.delete(planDatePollVotes).where(eq(planDatePollVotes.voterId, voterId));
  await tx
    .insert(planDatePollVotes)
    .values(votes.map((vote) => ({ voterId, optionId: vote.optionId, answer: vote.answer, createdAt: now, updatedAt: now })));
}

/**
 * A guest's first vote. Returns the raw edit key ONCE. The cap is checked under the poll's lock, so two
 * simultaneous votes cannot both take the last place.
 */
export async function createDatePollVote(
  token: string,
  input: DatePollVoteInput,
  now = new Date(),
): Promise<GuestDatePollState & { manageKey: string }> {
  const context = await loadPublicShareContext(token, now);
  if (!context) throw notFound();
  const voter = normalizeDatePollVoter(input);
  const manageKey = mintPlanShareManageKey();
  await db.transaction(async (tx) => {
    const poll = await lockOpenPoll(tx, context.trip.id);
    if (datePollState(poll, now) !== "open") throw new DatePollRefusal(409, "voting_closed", "Voting is closed.");
    const options = await tx
      .select({ id: planDatePollOptions.id })
      .from(planDatePollOptions)
      .where(eq(planDatePollOptions.pollId, poll.id));
    const votes = normalizeDatePollVotes(options.map((o: { id: string }) => o.id), input.votes);
    if (!votes.ok) throw new DatePollRefusal(400, votes.code, "Unknown option");
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(planDatePollVoters)
      .where(eq(planDatePollVoters.pollId, poll.id));
    if (Number(count?.n ?? 0) >= DATE_POLL_VOTER_CAP) {
      throw new DatePollRefusal(409, "voter_cap", "This poll has reached its vote limit.");
    }
    const [row] = await tx
      .insert(planDatePollVoters)
      .values({
        pollId: poll.id,
        name: voter.name,
        email: voter.email,
        marketingOptIn: voter.marketingOptIn,
        marketingOptInAt: voter.marketingOptIn ? now : null,
        consentCopyVersion: PLAN_SHARE_CONSENT_COPY_VERSION,
        manageTokenSha256: sha256Hex(manageKey),
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: planDatePollVoters.id });
    await replaceVotes(tx, row.id, votes.votes, now);
  });
  const state = await getGuestDatePoll(token, manageKey, now);
  if (!state) throw notFound();
  return { ...state, manageKey };
}

/** A guest changes their own votes with their edit key, until voting closes. A wrong or missing key is the 404. */
export async function updateDatePollVote(
  token: string,
  manageKey: string,
  input: DatePollVoteInput,
  now = new Date(),
): Promise<GuestDatePollState> {
  const context = await loadPublicShareContext(token, now);
  if (!context) throw notFound();
  const voter = normalizeDatePollVoter(input);
  await db.transaction(async (tx) => {
    const poll = await lockOpenPoll(tx, context.trip.id);
    const existing = await mineFor(tx, poll.id, manageKey);
    if (!existing) throw notFound();
    if (datePollState(poll, now) !== "open") throw new DatePollRefusal(409, "voting_closed", "Voting is closed.");
    const options = await tx
      .select({ id: planDatePollOptions.id })
      .from(planDatePollOptions)
      .where(eq(planDatePollOptions.pollId, poll.id));
    const votes = normalizeDatePollVotes(options.map((o: { id: string }) => o.id), input.votes);
    if (!votes.ok) throw new DatePollRefusal(400, votes.code, "Unknown option");
    await tx
      .update(planDatePollVoters)
      .set({
        name: voter.name,
        email: voter.email,
        marketingOptIn: voter.marketingOptIn,
        marketingOptInAt: voter.marketingOptIn ? sql`COALESCE(${planDatePollVoters.marketingOptInAt}, NOW())` : null,
        consentCopyVersion: PLAN_SHARE_CONSENT_COPY_VERSION,
        updatedAt: now,
      } as any)
      .where(eq(planDatePollVoters.id, existing.voterId));
    await replaceVotes(tx, existing.voterId, votes.votes, now);
  });
  const state = await getGuestDatePoll(token, manageKey, now);
  if (!state) throw notFound();
  return state;
}
