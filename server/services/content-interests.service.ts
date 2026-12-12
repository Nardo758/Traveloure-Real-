/**
 * "Interested" on feed events (migration 488, board-interested-popular). The ONE writer and reader of
 * `content_interests`. What may be shown is decided by `shared/content-interests.ts`; this file only reads rows.
 *
 * It never writes `saved_items`, never calls a partner, and never returns a user id.
 */
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  cityEvents,
  contentInterests,
  feverEventCache,
  platformSettingsTable,
  tripCollaborators,
  tripParticipants,
  trips,
} from "@shared/schema";
import { users } from "@shared/models/auth";
import { savedCityKey } from "@shared/saved-items";
import {
  INTEREST_MIN_COUNT_SETTING,
  interestKey,
  resolveInterestThreshold,
  showsInterestsToPlans,
  summarizeInterest,
  type InterestRef,
  type InterestSummary,
  type InterestedPerson,
  type MarkInterestBody,
} from "@shared/content-interests";

/** The admin's threshold. A missing row, or a read that fails, is the default: never a lower bar. */
export async function getInterestThreshold(): Promise<number> {
  try {
    const [row] = await db
      .select({ value: platformSettingsTable.settingValue })
      .from(platformSettingsTable)
      .where(eq(platformSettingsTable.settingKey, INTEREST_MIN_COUNT_SETTING))
      .limit(1);
    return resolveInterestThreshold(row?.value);
  } catch {
    return resolveInterestThreshold(null);
  }
}

/** Is this an event we hold? Our own event that is not withdrawn, or a partner event in our local cache. */
export async function interestTargetExists(ref: InterestRef): Promise<boolean> {
  if (ref.contentType === "city_event") {
    const [row] = await db
      .select({ id: cityEvents.id })
      .from(cityEvents)
      .where(and(eq(cityEvents.sourceId, ref.contentId), isNull(cityEvents.withdrawnAt)))
      .limit(1);
    return !!row;
  }
  const [row] = await db
    .select({ id: feverEventCache.id })
    .from(feverEventCache)
    .where(eq(feverEventCache.eventId, ref.contentId))
    .limit(1);
  return !!row;
}

/**
 * Mark an event. One statement: the unique index is the guard, so a second press, a retry and two tabs at once all
 * leave exactly one row. `created` says whether THIS call made it.
 */
export async function markInterest(userId: string, body: MarkInterestBody): Promise<{ found: boolean; created: boolean }> {
  const ref = { contentType: body.contentType, contentId: body.contentId };
  if (!(await interestTargetExists(ref))) return { found: false, created: false };
  const made = await db
    .insert(contentInterests)
    .values({ userId, contentType: ref.contentType, contentId: ref.contentId, cityKey: savedCityKey(body.city) })
    .onConflictDoNothing({ target: [contentInterests.userId, contentInterests.contentType, contentInterests.contentId] })
    .returning({ id: contentInterests.id });
  return { found: true, created: made.length > 0 };
}

/** Take the mark back. Removing a mark that is not there is the same quiet answer. */
export async function unmarkInterest(userId: string, ref: InterestRef): Promise<{ removed: boolean }> {
  const gone = await db
    .delete(contentInterests)
    .where(and(eq(contentInterests.userId, userId), eq(contentInterests.contentType, ref.contentType), eq(contentInterests.contentId, ref.contentId)))
    .returning({ id: contentInterests.id });
  return { removed: gone.length > 0 };
}

/**
 * The accounts that share a plan with the viewer: on each plan the viewer owns, collaborates on (not as an expert)
 * or travels on, the plan's owner, its non-expert collaborators and its participants who have an account.
 * A share-link guest has no account and no row here, so can never be in this set.
 */
export async function coTravelerIdsFor(viewerId: string): Promise<Set<string>> {
  const [owned, collaborating, traveling] = await Promise.all([
    db.select({ id: trips.id }).from(trips).where(eq(trips.userId, viewerId)),
    db
      .select({ id: tripCollaborators.tripId })
      .from(tripCollaborators)
      .where(and(eq(tripCollaborators.userId, viewerId), sql`${tripCollaborators.role} <> 'expert'`)),
    db.select({ id: tripParticipants.tripId }).from(tripParticipants).where(eq(tripParticipants.userId, viewerId)),
  ]);
  const tripIds = Array.from(new Set([...owned, ...collaborating, ...traveling].map((r) => r.id)));
  const out = new Set<string>();
  if (tripIds.length === 0) return out;
  const [owners, collaborators, participants] = await Promise.all([
    db.select({ userId: trips.userId }).from(trips).where(inArray(trips.id, tripIds)),
    db
      .select({ userId: tripCollaborators.userId })
      .from(tripCollaborators)
      .where(and(inArray(tripCollaborators.tripId, tripIds), sql`${tripCollaborators.role} <> 'expert'`)),
    db.select({ userId: tripParticipants.userId }).from(tripParticipants).where(inArray(tripParticipants.tripId, tripIds)),
  ]);
  for (const row of [...owners, ...collaborators, ...participants]) {
    if (row.userId && row.userId !== viewerId) out.add(row.userId);
  }
  return out;
}

/** The batched read behind the feed: one answer per asked event, in the order asked. */
export async function summarizeInterests(refs: readonly InterestRef[], viewerId: string | null): Promise<InterestSummary[]> {
  if (refs.length === 0) return [];
  const threshold = await getInterestThreshold();
  const match = or(...refs.map((r) => and(eq(contentInterests.contentType, r.contentType), eq(contentInterests.contentId, r.contentId))));
  const counts = await db
    .select({ contentType: contentInterests.contentType, contentId: contentInterests.contentId, n: sql<number>`count(*)::int` })
    .from(contentInterests)
    .where(match)
    .groupBy(contentInterests.contentType, contentInterests.contentId);
  const countBy = new Map(counts.map((c) => [`${c.contentType}:${c.contentId}`, Number(c.n)]));

  const mine = new Set<string>();
  const peopleBy = new Map<string, InterestedPerson[]>();
  let coTravelers = new Set<string>();
  if (viewerId) {
    coTravelers = await coTravelerIdsFor(viewerId);
    const ids = [viewerId, ...Array.from(coTravelers)];
    // Only the viewer's own marks and those of people on the viewer's plans are read by name; everyone else is a count.
    const rows = await db
      .select({
        userId: contentInterests.userId,
        contentType: contentInterests.contentType,
        contentId: contentInterests.contentId,
        firstName: users.firstName,
        preferences: users.preferences,
      })
      .from(contentInterests)
      .innerJoin(users, eq(users.id, contentInterests.userId))
      .where(and(match, inArray(contentInterests.userId, ids)));
    for (const row of rows) {
      const key = `${row.contentType}:${row.contentId}`;
      if (row.userId === viewerId) {
        mine.add(key);
        continue;
      }
      const list = peopleBy.get(key) ?? [];
      list.push({ userId: row.userId, firstName: row.firstName ?? null, optedIn: showsInterestsToPlans(row.preferences) });
      peopleBy.set(key, list);
    }
  }
  return refs.map((ref) => {
    const key = interestKey(ref);
    return summarizeInterest({
      ref,
      count: countBy.get(key) ?? 0,
      threshold,
      viewerId,
      mine: mine.has(key),
      coTravelerIds: coTravelers,
      people: peopleBy.get(key) ?? [],
    });
  });
}
