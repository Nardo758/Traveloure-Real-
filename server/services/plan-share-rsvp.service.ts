/**
 * Plan-share RSVP writer (ledger `2026-12-08-plan-share-rsvp`, Batch 2 items B1/B2).
 *
 * The public rail is anonymous by design: a friend proves nothing and gets a random manage key back
 * ONCE. Only the key's SHA-256 is stored, and the friend's remove/edit key keeps working after the
 * owner turns the link off (design 3.1/3.2). No IP, user agent or session id is stored anywhere.
 *
 * The owner list is owner-tier only, and its delete rails write an audit row with a COUNT only.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { planShareLinks, planShareRsvpEvents, planShareRsvps, trips } from "@shared/schema";
import {
  PLAN_SHARE_RSVP_CAP,
  mintPlanShareManageKey,
  sha256Hex,
  type PlanShareStatus,
} from "@shared/plan-share";
import {
  PLAN_SHARE_CONSENT_COPY_VERSION,
  applyPlanShareRsvpRules,
  type CreatePlanShareRsvpInput,
  type NormalizedPlanShareRsvp,
} from "@shared/plan-share-rsvp";
import { loadPublicShareContext } from "./plan-share.service";
import { writeEraseAudit } from "../jobs/guestDataRetention";

export class PlanShareRsvpRefusal extends Error {
  constructor(
    public status: number,
    public code: string,
    message = "Not found",
  ) {
    super(message);
  }
}

function notFound(): PlanShareRsvpRefusal {
  return new PlanShareRsvpRefusal(404, "not_found", "Not found");
}

export interface PlanShareRsvpSummary {
  going: number;
  maybe: number;
  declined: number;
  /** Sum of `party_size` for the `going` replies. */
  goingHeadcount: number;
  /** Sum of `party_size` for `going` and `maybe` replies (the owner list's second figure). */
  goingAndMaybeHeadcount: number;
}

export interface PlanShareRsvpMine {
  name: string;
  email: string | null;
  status: PlanShareStatus;
  partySize: number;
  dietaryNotes: string | null;
  marketingOptIn: boolean;
  eventAnswers: Array<{ experienceId: string; status: PlanShareStatus }>;
}

export interface PlanShareOwnerRsvp extends PlanShareRsvpMine {
  id: string;
  createdAt: string | null;
}

export interface PlanShareOwnerRsvpList {
  replies: PlanShareOwnerRsvp[];
  summary: PlanShareRsvpSummary;
  /** Batch 3 fills this; it stays an empty map so the client can read one shape. */
  heartCounts: Record<string, number>;
}

function summaryFromRows(rows: Array<{ status: string; partySize: number | string | null }>): PlanShareRsvpSummary {
  let going = 0;
  let maybe = 0;
  let declined = 0;
  let goingHeadcount = 0;
  let goingAndMaybeHeadcount = 0;
  for (const row of rows) {
    const size = Number(row.partySize) || 1;
    if (row.status === "going") {
      going += 1;
      goingHeadcount += size;
      goingAndMaybeHeadcount += size;
    } else if (row.status === "maybe") {
      maybe += 1;
      goingAndMaybeHeadcount += size;
    } else if (row.status === "declined") {
      declined += 1;
    }
  }
  return { going, maybe, declined, goingHeadcount, goingAndMaybeHeadcount };
}

export async function planShareRsvpSummary(tripId: string): Promise<PlanShareRsvpSummary> {
  const rows = await db
    .select({ status: planShareRsvps.status, partySize: planShareRsvps.partySize })
    .from(planShareRsvps)
    .where(eq(planShareRsvps.tripId, tripId));
  return summaryFromRows(rows);
}

async function eventAnswersFor(rsvpId: string): Promise<Array<{ experienceId: string; status: PlanShareStatus }>> {
  const rows = await db
    .select({ experienceId: planShareRsvpEvents.experienceId, status: planShareRsvpEvents.status })
    .from(planShareRsvpEvents)
    .where(eq(planShareRsvpEvents.rsvpId, rsvpId));
  return rows.map((row) => ({ experienceId: row.experienceId, status: row.status as PlanShareStatus }));
}

function mineFromRow(row: typeof planShareRsvps.$inferSelect, eventAnswers: Array<{ experienceId: string; status: PlanShareStatus }>): PlanShareRsvpMine {
  return {
    name: row.name,
    email: row.email ?? null,
    status: row.status as PlanShareStatus,
    partySize: Number(row.partySize ?? 1),
    dietaryNotes: row.dietaryNotes ?? null,
    marketingOptIn: row.marketingOptIn === true,
    eventAnswers,
  };
}

async function replaceEventAnswers(
  tx: any,
  rsvpId: string,
  answers: Array<{ experienceId: string; status: PlanShareStatus }>,
): Promise<void> {
  await tx.delete(planShareRsvpEvents).where(eq(planShareRsvpEvents.rsvpId, rsvpId));
  if (answers.length === 0) return;
  await tx.insert(planShareRsvpEvents).values(
    answers.map((answer) => ({
      rsvpId,
      experienceId: answer.experienceId,
      status: answer.status,
      createdAt: sql`NOW()` as any,
      updatedAt: sql`NOW()` as any,
    })),
  );
}

async function insertReply(
  tx: any,
  values: {
    tripId: string;
    linkId: string;
    input: CreatePlanShareRsvpInput;
    normalized: NormalizedPlanShareRsvp;
    manageKey: string;
    now: Date;
  },
): Promise<string> {
  const [row] = await tx
    .insert(planShareRsvps)
    .values({
      tripId: values.tripId,
      linkId: values.linkId,
      name: values.input.name.trim(),
      email: values.normalized.email,
      status: values.input.status,
      partySize: values.input.partySize ?? 1,
      dietaryNotes: values.normalized.dietaryNotes,
      marketingOptIn: values.normalized.marketingOptIn,
      marketingOptInAt: values.normalized.marketingOptIn ? values.now : null,
      consentCopyVersion: PLAN_SHARE_CONSENT_COPY_VERSION,
      manageTokenSha256: sha256Hex(values.manageKey),
      createdAt: values.now,
      updatedAt: values.now,
    })
    .returning({ id: planShareRsvps.id });
  await replaceEventAnswers(tx, row.id, values.normalized.eventAnswers);
  return row.id;
}

/**
 * Create one friend's reply. The link must be live and replies open; the plan-wide cap is checked
 * under a lock so two simultaneous replies cannot both pass the 500th slot.
 */
export async function createPlanShareRsvp(
  token: string,
  input: CreatePlanShareRsvpInput,
  now = new Date(),
): Promise<{ manageKey: string; summary: PlanShareRsvpSummary }> {
  const context = await loadPublicShareContext(token, now);
  if (!context) throw notFound();
  if (context.link.rsvpClosedAt) throw new PlanShareRsvpRefusal(409, "rsvp_closed", "Replies are closed.");
  const publicGroup = context.group === "plain_plan" ? "trips" : context.group;
  const rules = applyPlanShareRsvpRules({
    group: publicGroup,
    planEventIds: context.eventIds,
    email: input.email,
    marketingOptIn: input.marketingOptIn,
    dietaryNotes: input.dietaryNotes,
    eventAnswers: input.eventAnswers,
  });
  if (!rules.ok) {
    throw new PlanShareRsvpRefusal(400, rules.code, rules.code === "foreign_experience" ? "Unknown event" : "Event answers are not allowed here");
  }

  const manageKey = mintPlanShareManageKey();
  await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, context.trip.id)).for("update");
    const countRows = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(planShareRsvps)
      .where(eq(planShareRsvps.tripId, context.trip.id));
    if (Number(countRows[0]?.n ?? 0) >= PLAN_SHARE_RSVP_CAP) {
      throw new PlanShareRsvpRefusal(409, "rsvp_cap", "This plan has reached its reply limit.");
    }
    await insertReply(tx, {
      tripId: context.trip.id,
      linkId: context.link.id,
      input,
      normalized: rules.value,
      manageKey,
      now,
    });
  });

  return { manageKey, summary: await planShareRsvpSummary(context.trip.id) };
}

/** The friend's own reply, read by the manage key in the header. Wrong/missing key is the same 404. */
export async function getMyPlanShareRsvp(manageKey: string): Promise<PlanShareRsvpMine> {
  if (typeof manageKey !== "string" || manageKey.trim() === "") throw notFound();
  const [row] = await db
    .select()
    .from(planShareRsvps)
    .where(eq(planShareRsvps.manageTokenSha256, sha256Hex(manageKey)))
    .limit(1);
  if (!row) throw notFound();
  return mineFromRow(row, await eventAnswersFor(row.id));
}

/**
 * Edit the friend's own reply. Needs a live link with replies open, exactly as create does; the
 * remove rail deliberately does not, so a friend can always take their data back.
 */
export async function updateMyPlanShareRsvp(
  manageKey: string,
  input: CreatePlanShareRsvpInput,
  now = new Date(),
): Promise<{ summary: PlanShareRsvpSummary }> {
  if (typeof manageKey !== "string" || manageKey.trim() === "") throw notFound();
  const [existing] = await db
    .select()
    .from(planShareRsvps)
    .where(eq(planShareRsvps.manageTokenSha256, sha256Hex(manageKey)))
    .limit(1);
  if (!existing) throw notFound();

  const [link] = await db
    .select()
    .from(planShareLinks)
    .where(and(eq(planShareLinks.id, existing.linkId ?? ""), isNull(planShareLinks.revokedAt)))
    .limit(1);
  if (!link) throw notFound();
  const context = await loadPublicShareContext(link.token, now);
  if (!context) throw notFound();
  if (context.link.rsvpClosedAt) throw new PlanShareRsvpRefusal(409, "rsvp_closed", "Replies are closed.");

  const publicGroup = context.group === "plain_plan" ? "trips" : context.group;
  const rules = applyPlanShareRsvpRules({
    group: publicGroup,
    planEventIds: context.eventIds,
    email: input.email,
    marketingOptIn: input.marketingOptIn,
    dietaryNotes: input.dietaryNotes,
    eventAnswers: input.eventAnswers,
  });
  if (!rules.ok) {
    throw new PlanShareRsvpRefusal(400, rules.code, rules.code === "foreign_experience" ? "Unknown event" : "Event answers are not allowed here");
  }

  await db.transaction(async (tx) => {
    await tx.select({ id: planShareRsvps.id }).from(planShareRsvps).where(eq(planShareRsvps.id, existing.id)).for("update");
    await tx
      .update(planShareRsvps)
      .set({
        name: input.name.trim(),
        email: rules.value.email,
        status: input.status,
        partySize: input.partySize ?? 1,
        dietaryNotes: rules.value.dietaryNotes,
        marketingOptIn: rules.value.marketingOptIn,
        marketingOptInAt: rules.value.marketingOptIn ? existing.marketingOptInAt ?? (sql`NOW()` as any) : null,
        consentCopyVersion: PLAN_SHARE_CONSENT_COPY_VERSION,
        updatedAt: sql`NOW()` as any,
      })
      .where(eq(planShareRsvps.id, existing.id));
    await replaceEventAnswers(tx, existing.id, rules.value.eventAnswers);
  });

  return { summary: await planShareRsvpSummary(existing.tripId) };
}

/** Remove the friend's own reply. Works even when the link is off or expired (design 3.1). */
export async function deleteMyPlanShareRsvp(manageKey: string): Promise<{ deleted: boolean }> {
  if (typeof manageKey !== "string" || manageKey.trim() === "") throw notFound();
  const deleted = await db
    .delete(planShareRsvps)
    .where(eq(planShareRsvps.manageTokenSha256, sha256Hex(manageKey)))
    .returning({ id: planShareRsvps.id });
  if (deleted.length === 0) throw notFound();
  return { deleted: true };
}

/** The owner's list: every reply and its event answers. PII, hence owner-tier only at the route. */
export async function listPlanShareRsvps(tripId: string): Promise<PlanShareOwnerRsvpList> {
  const rows = await db
    .select()
    .from(planShareRsvps)
    .where(eq(planShareRsvps.tripId, tripId))
    .orderBy(planShareRsvps.createdAt);
  const replies: PlanShareOwnerRsvp[] = [];
  for (const row of rows) {
    replies.push({
      id: row.id,
      ...mineFromRow(row, await eventAnswersFor(row.id)),
      createdAt: row.createdAt ? new Date(row.createdAt as any).toISOString() : null,
    });
  }
  return {
    replies,
    summary: summaryFromRows(rows),
    heartCounts: {},
  };
}

/** Delete one reply, scoped to the plan. A foreign id is the same 404 as a missing one. */
export async function deletePlanShareRsvp(
  tripId: string,
  rsvpId: string,
  actorId: string,
): Promise<{ deleted: boolean }> {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(planShareRsvps)
      .where(and(eq(planShareRsvps.id, rsvpId), eq(planShareRsvps.tripId, tripId)))
      .returning({ id: planShareRsvps.id });
    if (deleted.length === 0) throw notFound();
    await writeEraseAudit(tx, {
      actorId,
      actorRole: "owner",
      resourceType: "plan_share_rsvp",
      resourceId: rsvpId,
      count: 1,
      cause: "host_delete",
    });
    return { deleted: true };
  });
}

/** Delete every reply for the plan, with a count-only audit row. */
export async function deleteAllPlanShareRsvps(tripId: string, actorId: string): Promise<{ deleted: number }> {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(planShareRsvps)
      .where(eq(planShareRsvps.tripId, tripId))
      .returning({ id: planShareRsvps.id });
    if (deleted.length > 0) {
      await writeEraseAudit(tx, {
        actorId,
        actorRole: "owner",
        resourceType: "plan_share_rsvps",
        resourceId: tripId,
        count: deleted.length,
        cause: "host_delete",
      });
    }
    return { deleted: deleted.length };
  });
}

/** Roster input for item B3: one row per link reply, with its per-event answers. */
export async function loadPlanShareRsvpsForRoster(tripId: string): Promise<Array<{
  id: string;
  name: string;
  email: string | null;
  status: string;
  partySize: number;
  dietaryNotes: string | null;
  eventAnswers: Array<{ experienceId: string; status: string }>;
}>> {
  const rows = await db
    .select()
    .from(planShareRsvps)
    .where(eq(planShareRsvps.tripId, tripId))
    .orderBy(planShareRsvps.createdAt);
  const out = [];
  for (const row of rows) {
    out.push({
      id: row.id,
      name: row.name,
      email: row.email ?? null,
      status: row.status,
      partySize: Number(row.partySize ?? 1),
      dietaryNotes: row.dietaryNotes ?? null,
      eventAnswers: await eventAnswersFor(row.id),
    });
  }
  return out;
}
