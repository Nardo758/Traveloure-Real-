/**
 * THE CONTENT STUDIO'S CONTENT LIBRARY: its one writer and its one reader (P0-11, migration 491).
 *
 * Every function here is OWNER-SCOPED by construction: the expert's id is a required parameter and
 * it is in the WHERE clause of every read and every write, so a row is never reachable by id alone
 * (CLAUDE.md 14, as it applies to reads - an owner comes from the session, never from a body or a
 * query string). There is no route and no caller that can ask for someone else's item.
 *
 * The status transition and the delete are ATOMIC CONDITIONALS with the owner inside the statement,
 * not a read-then-write: a check-then-update is the TOCTOU shape CLAUDE.md 15 refuses, and the one
 * extra round trip buys nothing.
 */
import { and, desc, eq } from "drizzle-orm";

import { expertContentItems, type ExpertContentItem } from "@shared/schema";
import type { ExpertContentStatus } from "@shared/expert-content";

import { db } from "../db";

/** The author's own library, newest first. Never another author's. */
export async function listExpertContent(expertUserId: string): Promise<ExpertContentItem[]> {
  return db
    .select()
    .from(expertContentItems)
    .where(eq(expertContentItems.expertUserId, expertUserId))
    .orderBy(desc(expertContentItems.updatedAt));
}

/** One item, or undefined when it does not exist OR is not this author's - deliberately the same
 *  answer, so the rail cannot be used to probe which ids exist (the LD 40 posture). */
export async function getExpertContentItem(id: string, expertUserId: string): Promise<ExpertContentItem | undefined> {
  const [row] = await db
    .select()
    .from(expertContentItems)
    .where(and(eq(expertContentItems.id, id), eq(expertContentItems.expertUserId, expertUserId)));
  return row;
}

export interface ExpertContentValues {
  contentType: string;
  title: string;
  description?: string | null;
  destination?: string | null;
  coverImageUrl?: string | null;
  tags?: string[] | null;
  instagramCaption?: string | null;
  instagramHashtags?: string | null;
  status: ExpertContentStatus;
  scheduledFor?: Date | null;
}

/**
 * `published_at` is stamped by the SERVER, from the status it is writing, and never from a body.
 *
 * It is stamped once: an item that was already published keeps its first instant through later
 * edits, because "when this went out" is a fact about the past and a re-save is not a re-publish.
 */
function publishedStamp(status: ExpertContentStatus, existing: Date | null | undefined, now: Date): Date | null {
  if (status !== "published") return existing ?? null;
  return existing ?? now;
}

export async function createExpertContentItem(
  expertUserId: string,
  values: ExpertContentValues,
  now = new Date(),
): Promise<ExpertContentItem> {
  const [row] = await db
    .insert(expertContentItems)
    .values({
      expertUserId,
      contentType: values.contentType,
      title: values.title,
      description: values.description ?? null,
      destination: values.destination ?? null,
      coverImageUrl: values.coverImageUrl ?? null,
      tags: values.tags ?? null,
      instagramCaption: values.instagramCaption ?? null,
      instagramHashtags: values.instagramHashtags ?? null,
      status: values.status,
      scheduledFor: values.scheduledFor ?? null,
      publishedAt: publishedStamp(values.status, null, now),
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return row;
}

/**
 * Apply an author's edit. Returns undefined when the row is absent or not theirs.
 *
 * Only the keys the caller actually supplied are written, so an edit that touches the title does
 * not blank the caption (CLAUDE.md 13 - a strip must not turn "not given" into "cleared").
 */
export async function updateExpertContentItem(
  id: string,
  expertUserId: string,
  values: Partial<ExpertContentValues>,
  now = new Date(),
): Promise<ExpertContentItem | undefined> {
  const existing = await getExpertContentItem(id, expertUserId);
  if (!existing) return undefined;

  const patch: Record<string, unknown> = { updatedAt: now };
  for (const key of ["contentType", "title", "description", "destination", "coverImageUrl", "tags", "instagramCaption", "instagramHashtags", "scheduledFor"] as const) {
    if (Object.prototype.hasOwnProperty.call(values, key)) patch[key] = values[key] ?? null;
  }
  if (values.status !== undefined) {
    patch.status = values.status;
    patch.publishedAt = publishedStamp(values.status, existing.publishedAt, now);
  }

  const [row] = await db
    .update(expertContentItems)
    .set(patch)
    .where(and(eq(expertContentItems.id, id), eq(expertContentItems.expertUserId, expertUserId)))
    .returning();
  return row;
}

/** The inline status change, as ONE atomic conditional with the owner in the statement. */
export async function setExpertContentStatus(
  id: string,
  expertUserId: string,
  status: ExpertContentStatus,
  now = new Date(),
): Promise<ExpertContentItem | undefined> {
  const existing = await getExpertContentItem(id, expertUserId);
  if (!existing) return undefined;
  const [row] = await db
    .update(expertContentItems)
    .set({ status, publishedAt: publishedStamp(status, existing.publishedAt, now), updatedAt: now })
    .where(and(eq(expertContentItems.id, id), eq(expertContentItems.expertUserId, expertUserId)))
    .returning();
  return row;
}

/** True when a row of this author's was deleted. False means absent or not theirs. */
export async function deleteExpertContentItem(id: string, expertUserId: string): Promise<boolean> {
  const rows = await db
    .delete(expertContentItems)
    .where(and(eq(expertContentItems.id, id), eq(expertContentItems.expertUserId, expertUserId)))
    .returning({ id: expertContentItems.id });
  return rows.length > 0;
}
