/**
 * Local events posted by local experts (migration 485; rules in `shared/expert-local-events.ts`). This file reads and
 * writes the rows; every decision about what is allowed is the shared module's.
 *
 * The two tables: `expert_event_submissions` is what the expert posted and its review, and the feed never reads it.
 * `city_events` is what the feed reads; `approveSubmission` is the ONE place a submission becomes a row there
 * (source 'expert', source_id = the submission's id). While an edit to a live event waits, the submission row holds
 * the edit and the feed row stays as approved.
 */
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { cityEvents, cityNeighborhoods, expertEventSubmissions, localExpertForms, users, type ExpertEventSubmission } from "@shared/schema";
import {
  approvedEventCities, eventAutomatedChecks, eventAwaitsReview, eventCity, EXPERT_EVENT_SOURCE, statusAfterEdit, toCityEventValues,
  type DuplicateCandidate, type EventCheckLine, type NormalizedEvent, type SharedByCredit,
} from "@shared/expert-local-events";
import { loadPartnerHosts } from "./partner-hosts.service";
import { loadOutsideCityThresholdKm } from "./city-events.service";

const DAY_MS = 86_400_000;

/** Q1: the cities of this expert's APPROVED applications that are cities we run. Empty = may not post. */
export async function loadApprovedEventCities(userId: string): Promise<string[]> {
  const rows = await db
    .select({ city: localExpertForms.city })
    .from(localExpertForms)
    .where(and(eq(localExpertForms.userId, userId), eq(localExpertForms.status, "approved")));
  return approvedEventCities(rows.map((r) => r.city));
}

/** Q8: how many events this expert sent in the last seven days. A withdrawn one still counts: it was sent. */
export async function countSentThisWeek(userId: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(expertEventSubmissions)
    .where(and(eq(expertEventSubmissions.authorId, userId), gte(expertEventSubmissions.createdAt, new Date(now.getTime() - 7 * DAY_MS))));
  return row?.n ?? 0;
}

/** A neighborhood id is kept only when it is a row of the event's own city; anything else is dropped, never guessed. */
async function neighbourhoodInCity(id: string | null, city: string): Promise<string | null> {
  if (!id) return null;
  const [row] = await db
    .select({ id: cityNeighborhoods.id })
    .from(cityNeighborhoods)
    .where(and(eq(cityNeighborhoods.id, id), sql`lower(${cityNeighborhoods.city}) = lower(${city})`))
    .limit(1);
  return row?.id ?? null;
}

function eventColumns(event: NormalizedEvent, neighbourhoodId: string | null) {
  return {
    title: event.title, city: event.city, neighbourhoodId, venue: event.venue, venueAddress: event.venueAddress,
    venueLat: event.venueLat, venueLng: event.venueLng, startsAt: event.startsAt, endsAt: event.endsAt, startTimeKnown: event.startTimeKnown,
    priceKind: event.priceKind, priceCents: event.priceCents, priceCurrency: event.priceCurrency, description: event.description,
    imagePath: event.imagePath, imageAuthor: event.imageAuthor, imageLicense: event.imageLicense, imageSource: event.imageSource,
    verifyKind: event.verifyKind, verifyUrl: event.verifyUrl, verifyNote: event.verifyNote,
  };
}

/** A new event, born in review. The author is the caller's session user; nothing here is read from a request. */
export async function createSubmission(authorId: string, event: NormalizedEvent, now: Date): Promise<ExpertEventSubmission> {
  const neighbourhoodId = await neighbourhoodInCity(event.neighbourhoodId, event.city);
  const [row] = await db
    .insert(expertEventSubmissions)
    .values({ authorId, status: "in_review", submittedAt: now, ...eventColumns(event, neighbourhoodId) })
    .returning();
  return row;
}

export async function listMySubmissions(authorId: string): Promise<ExpertEventSubmission[]> {
  return db.select().from(expertEventSubmissions).where(eq(expertEventSubmissions.authorId, authorId)).orderBy(desc(expertEventSubmissions.createdAt));
}

/** The author's own row, or nothing. "No such event" and "not yours" are the same answer. */
export async function loadMySubmission(id: string, authorId: string): Promise<ExpertEventSubmission | null> {
  const [row] = await db
    .select()
    .from(expertEventSubmissions)
    .where(and(eq(expertEventSubmissions.id, id), eq(expertEventSubmissions.authorId, authorId)))
    .limit(1);
  return row ?? null;
}

/**
 * Save an edit. ONE conditional statement on the status the caller read, so a row withdrawn or approved meanwhile
 * matches nothing. A live event stays live and its feed row is NOT written here: the edit waits for a reviewer.
 */
export async function saveSubmissionEdit(row: ExpertEventSubmission, event: NormalizedEvent, now: Date): Promise<ExpertEventSubmission | null> {
  const neighbourhoodId = await neighbourhoodInCity(event.neighbourhoodId, event.city);
  const [updated] = await db
    .update(expertEventSubmissions)
    .set({ ...eventColumns(event, neighbourhoodId), ...statusAfterEdit(row.status), submittedAt: now, updatedAt: now })
    .where(and(
      eq(expertEventSubmissions.id, row.id),
      eq(expertEventSubmissions.authorId, row.authorId),
      eq(expertEventSubmissions.status, row.status),
      ne(expertEventSubmissions.status, "withdrawn"),
    ))
    .returning();
  return updated ?? null;
}

/** Take the feed row for a submission off the feed. Idempotent: an already withdrawn row matches nothing. */
async function withdrawFeedRow(tx: any, submissionId: string, now: Date) {
  await tx
    .update(cityEvents)
    .set({ withdrawnAt: now })
    .where(and(eq(cityEvents.source, EXPERT_EVENT_SOURCE), eq(cityEvents.sourceId, submissionId), isNull(cityEvents.withdrawnAt)));
}

/** The expert withdraws: the row is marked and its feed row, if any, comes off the feed in the same transaction. */
export async function withdrawSubmission(row: ExpertEventSubmission, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(expertEventSubmissions)
      .set({ status: "withdrawn", editReviewStatus: null, updatedAt: now })
      .where(and(eq(expertEventSubmissions.id, row.id), eq(expertEventSubmissions.authorId, row.authorId), ne(expertEventSubmissions.status, "withdrawn")))
      .returning({ id: expertEventSubmissions.id });
    if (!updated) return false;
    await withdrawFeedRow(tx, row.id, now);
    return true;
  });
}

// ── our team ───────────────────────────────────────────────────────────────────────────────────────────────────────
const authorName = (u: { firstName: string | null; lastName: string | null } | undefined) =>
  [u?.firstName, u?.lastName].map((s) => (s ?? "").trim()).filter(Boolean).join(" ") || "A local expert";

/** Everything waiting on our team: first reviews, and edits to live events. Oldest first. */
export async function listVerificationQueue() {
  const rows = await db
    .select({ sub: expertEventSubmissions, firstName: users.firstName, lastName: users.lastName })
    .from(expertEventSubmissions)
    .leftJoin(users, eq(users.id, expertEventSubmissions.authorId))
    .where(or(
      eq(expertEventSubmissions.status, "in_review"),
      and(eq(expertEventSubmissions.status, "live"), eq(expertEventSubmissions.editReviewStatus, "pending")),
    ))
    .orderBy(expertEventSubmissions.submittedAt);
  return rows.map((r) => ({ ...r.sub, authorName: authorName(r), isLiveEdit: r.sub.status === "live" }));
}

export async function loadSubmission(id: string): Promise<ExpertEventSubmission | null> {
  const [row] = await db.select().from(expertEventSubmissions).where(eq(expertEventSubmissions.id, id)).limit(1);
  return row ?? null;
}

/** Other events that day's check compares against: the feed's own rows and other events waiting on us. */
async function duplicateCandidates(row: ExpertEventSubmission): Promise<DuplicateCandidate[]> {
  const from = new Date(new Date(row.startsAt).getTime() - 2 * DAY_MS);
  const to = new Date(new Date(row.startsAt).getTime() + 2 * DAY_MS);
  const near = (col: any) => and(gte(col, from), sql`${col} <= ${to}`);
  const [live, waiting] = await Promise.all([
    db.select().from(cityEvents).where(and(
      sql`lower(${cityEvents.city}) = lower(${row.city})`, isNull(cityEvents.withdrawnAt), near(cityEvents.startsAt),
      // The event's own feed row is not its duplicate.
      sql`NOT (${cityEvents.source} = ${EXPERT_EVENT_SOURCE} AND ${cityEvents.sourceId} = ${row.id})`,
    )),
    db.select().from(expertEventSubmissions).where(and(
      sql`lower(${expertEventSubmissions.city}) = lower(${row.city})`, eq(expertEventSubmissions.status, "in_review"),
      ne(expertEventSubmissions.id, row.id), near(expertEventSubmissions.startsAt),
    )),
  ]);
  return [...live, ...waiting].map((c) => ({ id: c.id, title: c.title, city: c.city, startsAt: new Date(c.startsAt), venueLat: c.venueLat, venueLng: c.venueLng }));
}

/** The reviewer's automated checks for one row, read fresh. No link is opened and no outside service is called. */
export async function submissionChecks(row: ExpertEventSubmission, now: Date): Promise<EventCheckLine[]> {
  const [partnerHosts, candidates, cityRadiusKm] = await Promise.all([loadPartnerHosts(), duplicateCandidates(row), loadOutsideCityThresholdKm()]);
  return eventAutomatedChecks({ ...row, startsAt: new Date(row.startsAt), endsAt: row.endsAt ? new Date(row.endsAt) : null }, { now, partnerHosts, candidates, cityRadiusKm });
}

/** The card a reviewer reads. Reviewer notes are on it; it is an admin read and is never sent to an expert. */
export async function loadReviewCard(id: string, now: Date) {
  const row = await loadSubmission(id);
  if (!row) return null;
  const [[author], checks, [live]] = await Promise.all([
    db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, row.authorId)).limit(1),
    submissionChecks(row, now),
    db.select().from(cityEvents).where(and(eq(cityEvents.source, EXPERT_EVENT_SOURCE), eq(cityEvents.sourceId, row.id))).limit(1),
  ]);
  const zone = eventCity(row.city)?.timeZone ?? "UTC";
  const next = toCityEventValues(row as Record<string, any>, zone) as Record<string, any>;
  // What an edit would change on the feed, by field name. Empty for a first review.
  const changed = live && row.status === "live"
    ? Object.keys(next).filter((k) => !["source", "sourceId", "sourceClass", "reuseClass"].includes(k) && String((live as any)[k] ?? "") !== String(next[k] ?? "") &&
        !(next[k] instanceof Date && (live as any)[k] && new Date((live as any)[k]).getTime() === next[k].getTime()))
    : [];
  return { submission: row, authorName: authorName(author), awaitsReview: eventAwaitsReview(row), isLiveEdit: row.status === "live", checks, changed, timeZone: zone };
}

/**
 * APPROVE. One transaction: the submission is claimed by a conditional statement on the exact version the reviewer
 * read (`updated_at`), then the checked version is written to `city_events`. An edit saved meanwhile matches nothing
 * and nothing reaches the feed. For an edit to a live event the same feed row is updated in place, so the event keeps
 * its address. Q6: the row is tagged public. The caller has already run the checks and required the reviewer's tick.
 */
export async function approveSubmission(row: ExpertEventSubmission, reviewerId: string, reviewNotes: string | undefined, now: Date): Promise<{ cityEventId: string } | null> {
  const zone = eventCity(row.city)?.timeZone;
  if (!zone) return null;
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(expertEventSubmissions)
      .set({
        status: "live", editReviewStatus: null, teamMessage: null, reviewedAt: now, reviewedBy: reviewerId, reviewerConfirmedAt: now, updatedAt: now,
        ...(reviewNotes !== undefined ? { reviewNotes } : {}),
      })
      .where(and(
        eq(expertEventSubmissions.id, row.id),
        row.status === "live"
          ? and(eq(expertEventSubmissions.status, "live"), eq(expertEventSubmissions.editReviewStatus, "pending"))
          : eq(expertEventSubmissions.status, "in_review"),
        sql`${expertEventSubmissions.updatedAt} IS NOT DISTINCT FROM ${row.updatedAt}`,
      ))
      .returning({ id: expertEventSubmissions.id });
    if (!claimed) return null;
    const values = toCityEventValues(row as Record<string, any>, zone);
    const { source, sourceId, ...rest } = values;
    const [feed] = await tx
      .insert(cityEvents)
      .values(values as any)
      .onConflictDoUpdate({ target: [cityEvents.source, cityEvents.sourceId], set: { ...rest, withdrawnAt: null } as any })
      .returning({ id: cityEvents.id });
    await tx.update(expertEventSubmissions).set({ cityEventId: feed.id }).where(eq(expertEventSubmissions.id, row.id));
    return { cityEventId: feed.id };
  }).then(async (result) => {
    // Migration 487, Q2: tie the approved event to a live venue when the city, the cleaned name and a point within
    // 300 m all match. After the approval has committed, fills an empty venue only, and never fails the approval.
    if (result) {
      const { autoLinkEventVenue } = await import("./event-venues.service");
      await autoLinkEventVenue(result.cityEventId);
    }
    return result;
  });
}

/**
 * SEND BACK with a message to the expert. A first review goes to `sent_back`. An edit to a live event keeps the event
 * live and marks only the edit; the feed row is not touched.
 */
export async function sendBackSubmission(row: ExpertEventSubmission, reviewerId: string, message: string, reviewNotes: string | undefined, now: Date): Promise<boolean> {
  const liveEdit = row.status === "live";
  const [updated] = await db
    .update(expertEventSubmissions)
    .set({
      ...(liveEdit ? { editReviewStatus: "sent_back" } : { status: "sent_back" }),
      teamMessage: message, reviewedAt: now, reviewedBy: reviewerId, updatedAt: now,
      ...(reviewNotes !== undefined ? { reviewNotes } : {}),
    })
    .where(and(
      eq(expertEventSubmissions.id, row.id),
      liveEdit
        ? and(eq(expertEventSubmissions.status, "live"), eq(expertEventSubmissions.editReviewStatus, "pending"))
        : eq(expertEventSubmissions.status, "in_review"),
    ))
    .returning({ id: expertEventSubmissions.id });
  return !!updated;
}

/** Reviewer notes have their own save. They are internal and are in no expert or public read. */
export async function saveReviewNotes(id: string, reviewNotes: string): Promise<boolean> {
  const [updated] = await db.update(expertEventSubmissions).set({ reviewNotes }).where(eq(expertEventSubmissions.id, id)).returning({ id: expertEventSubmissions.id });
  return !!updated;
}

/** Our team takes a live event off the feed. The submission is marked withdrawn in the same transaction. */
export async function takeOffFeed(id: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(expertEventSubmissions)
      .set({ status: "withdrawn", editReviewStatus: null, updatedAt: now })
      .where(and(eq(expertEventSubmissions.id, id), eq(expertEventSubmissions.status, "live")))
      .returning({ id: expertEventSubmissions.id });
    if (!updated) return false;
    await withdrawFeedRow(tx, id, now);
    return true;
  });
}

// ── the public credit ──────────────────────────────────────────────────────────────────────────────────────────────
/**
 * "Shared by {name}, local expert" for feed rows whose source is 'expert', keyed by the row's public `source_id`.
 * It returns a display name and a storefront handle and nothing else: no user id leaves this function. A row with no
 * expert behind it gets no entry, and a failed read gives an empty map (the event still renders, without a credit).
 */
export async function loadSharedByCredits(rows: ReadonlyArray<{ source: string; sourceId: string }>): Promise<Map<string, SharedByCredit>> {
  const ids = Array.from(new Set(rows.filter((r) => r.source === EXPERT_EVENT_SOURCE).map((r) => r.sourceId)));
  const out = new Map<string, SharedByCredit>();
  if (ids.length === 0) return out;
  try {
    const found = await db
      .select({ id: expertEventSubmissions.id, firstName: users.firstName, lastName: users.lastName, handle: users.handle })
      .from(expertEventSubmissions)
      .innerJoin(users, eq(users.id, expertEventSubmissions.authorId))
      .where(inArray(expertEventSubmissions.id, ids));
    for (const f of found) {
      const name = [f.firstName, f.lastName].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
      if (name) out.set(f.id, { name, handle: f.handle ?? null });
    }
  } catch {
    return new Map();
  }
  return out;
}
