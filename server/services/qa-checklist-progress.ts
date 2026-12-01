/**
 * QA checklist progress, saved on the SERVER (migration 454).
 *
 * The checklist used to live only in localStorage (`traveloure_qa_checklist_v2`), so a cleared profile
 * or another machine lost the run and two admins could not see the same progress. These helpers are the
 * ONLY read/write path the admin endpoints use.
 */
import { eq } from "drizzle-orm";
import { db } from "../db";
import { qaChecklistProgress } from "@shared/schema";

export interface QaProgressInput {
  statuses?: Record<string, unknown>;
  notes?: Record<string, unknown>;
  tester?: string | null;
  startedAt?: string | Date | null;
}

export async function readQaProgress(adminUserId: string) {
  const rows = await db
    .select()
    .from(qaChecklistProgress)
    .where(eq(qaChecklistProgress.adminUserId, adminUserId))
    .limit(1);
  return rows[0] ?? null;
}

export async function saveQaProgress(adminUserId: string, input: QaProgressInput) {
  const startedAt =
    input.startedAt === null || input.startedAt === undefined
      ? null
      : input.startedAt instanceof Date
        ? input.startedAt
        : new Date(input.startedAt);
  const values = {
    adminUserId,
    statuses: input.statuses ?? {},
    notes: input.notes ?? {},
    tester: input.tester ?? null,
    startedAt,
    updatedAt: new Date(),
  };
  const rows = await db
    .insert(qaChecklistProgress)
    .values(values as any)
    .onConflictDoUpdate({
      target: qaChecklistProgress.adminUserId,
      set: {
        statuses: values.statuses,
        notes: values.notes,
        tester: values.tester,
        startedAt: values.startedAt,
        updatedAt: values.updatedAt,
      },
    })
    .returning();
  return rows[0];
}

export async function clearQaProgress(adminUserId: string) {
  await db.delete(qaChecklistProgress).where(eq(qaChecklistProgress.adminUserId, adminUserId));
}

/** The IDs of checks the LAST run failed, read from `qa_run_snapshots.results`. */
export function failingCheckIds(results: unknown): string[] {
  if (!results || typeof results !== "object") return [];
  return Object.entries(results as Record<string, any>)
    .filter(([, v]) => v && typeof v === "object" && v.pass === false)
    .map(([id]) => id)
    .sort();
}

/** One-time import rule: only when the server has no row for this admin and the browser has one. */
export function shouldImportLocalStorage(serverRow: unknown, hasLocal: boolean): boolean {
  return !serverRow && hasLocal;
}
