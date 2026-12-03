/**
 * Traveler checklist rows for one plan (PR C, ledger `2026-12-03-r3-occasion-layouts-pr-c`).
 * One table, no default rows (D2). Authorization lives at the route (owner tier); this service
 * only scopes every statement by `tripId` so a mismatched item id can never be read or written.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { planChecklistItems, type PlanChecklistItem } from "@shared/schema";

export interface PlanChecklistItemJson {
  id: string;
  tripId: string;
  title: string;
  dueAt: string | null;
  completedAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

function toJson(row: PlanChecklistItem): PlanChecklistItemJson {
  return {
    id: row.id,
    tripId: row.tripId,
    title: row.title,
    dueAt: row.dueAt ?? null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listChecklistItems(tripId: string): Promise<PlanChecklistItemJson[]> {
  const rows = await db
    .select()
    .from(planChecklistItems)
    .where(eq(planChecklistItems.tripId, tripId))
    .orderBy(asc(planChecklistItems.position), asc(planChecklistItems.createdAt));
  return rows.map(toJson);
}

export async function createChecklistItem(
  tripId: string,
  title: string,
  dueAt: string | null,
): Promise<PlanChecklistItemJson> {
  const [next] = await db
    .select({ max: sql<number>`coalesce(max(${planChecklistItems.position}), 0)::int` })
    .from(planChecklistItems)
    .where(eq(planChecklistItems.tripId, tripId));
  const [row] = await db
    .insert(planChecklistItems)
    .values({ tripId, title, dueAt, position: Number(next?.max ?? 0) + 1 })
    .returning();
  return toJson(row);
}

export async function updateChecklistItem(
  tripId: string,
  itemId: string,
  patch: { title?: string; dueAt?: string | null; completed?: boolean },
): Promise<PlanChecklistItemJson | null> {
  const [existing] = await db
    .select()
    .from(planChecklistItems)
    .where(and(eq(planChecklistItems.id, itemId), eq(planChecklistItems.tripId, tripId)))
    .limit(1);
  if (!existing) return null;

  const values: Partial<typeof planChecklistItems.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) values.title = patch.title;
  if (patch.dueAt !== undefined) values.dueAt = patch.dueAt;
  if (patch.completed !== undefined) {
    values.completedAt = patch.completed ? existing.completedAt ?? new Date() : null;
  }

  const [row] = await db
    .update(planChecklistItems)
    .set(values)
    .where(and(eq(planChecklistItems.id, itemId), eq(planChecklistItems.tripId, tripId)))
    .returning();
  return row ? toJson(row) : null;
}

export async function deleteChecklistItem(tripId: string, itemId: string): Promise<boolean> {
  const rows = await db
    .delete(planChecklistItems)
    .where(and(eq(planChecklistItems.id, itemId), eq(planChecklistItems.tripId, tripId)))
    .returning({ id: planChecklistItems.id });
  return rows.length > 0;
}
