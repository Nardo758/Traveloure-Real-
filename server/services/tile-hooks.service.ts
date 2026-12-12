import { readFile } from "node:fs/promises";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { tileHooks } from "@shared/schema";
import { tileHookProblem } from "@shared/tile-hook";
import { resolveRepoFile } from "../seeds/lib/boot-seed-stamp";
import { logger } from "../infrastructure/logger";

/** H3 diagnostic: one increment per feed hook query, so a test can prove the batched single query. */
export const tileHookQueryStats = { queries: 0 };

/** One batched read of the approved hooks for these keys. Drafts and unrelated keys never come back. */
export async function loadApprovedTileHooks(keys: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0)));
  if (unique.length === 0) return new Map();
  tileHookQueryStats.queries += 1;
  const result: any = await db.execute(
    sql`SELECT subject_key, hook FROM tile_hooks WHERE status = 'approved' AND subject_key = ANY(${sql.param(unique)}::text[])`,
  );
  const rows: any[] = Array.isArray(result) ? result : (result?.rows ?? []);
  return new Map(rows.map((row) => [String(row.subject_key), String(row.hook)]));
}

export type TileHookFileRow = {
  subjectKey: string;
  hook: string;
  source: "staff" | "expert";
  approvedBy: string;
  approvedOn: string;
};

export type TileHookSeedResult = { written: number; skipped: number; deleted: number };

type TileHookLogger = {
  info: (...args: any[]) => void;
  warn: (...args: any[]) => void;
  error: (...args: any[]) => void;
};

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * H5: load the committed hook file. A valid row is upserted as approved; an invalid row is skipped
 * and logged (never thrown). A staff row whose key is no longer in the file is deleted; an expert
 * row is never deleted by the file. Running it twice changes nothing.
 */
export async function seedTileHooksFromFile(
  filePath?: string,
  log: TileHookLogger = logger,
): Promise<TileHookSeedResult> {
  const path = filePath ?? resolveRepoFile("server/data/tile-hooks.json") ?? "server/data/tile-hooks.json";
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err: any) {
    // A missing/unreadable file is not a reason to delete anything or stop boot.
    log.error({ err: err?.message ?? String(err), path }, "[tile-hooks] file read failed; leaving rows unchanged");
    return { written: 0, skipped: 0, deleted: 0 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    log.error({ err: err?.message ?? String(err), path }, "[tile-hooks] file is not JSON; leaving rows unchanged");
    return { written: 0, skipped: 0, deleted: 0 };
  }
  if (!Array.isArray(parsed)) {
    log.error({ path }, "[tile-hooks] file is not an array; leaving rows unchanged");
    return { written: 0, skipped: 0, deleted: 0 };
  }

  const valid: TileHookFileRow[] = [];
  let skipped = 0;
  for (const entry of parsed) {
    const row = (entry ?? {}) as Partial<Record<keyof TileHookFileRow, unknown>>;
    const subjectKey = typeof row.subjectKey === "string" ? row.subjectKey.trim() : "";
    const source = row.source === "staff" || row.source === "expert" ? row.source : null;
    const approvedBy = typeof row.approvedBy === "string" ? row.approvedBy.trim() : "";
    const approvedOn = typeof row.approvedOn === "string" ? row.approvedOn.trim() : "";
    const hook = typeof row.hook === "string" ? row.hook : "";
    const reason =
      (!subjectKey && "missing subjectKey") ||
      (!source && "source must be staff or expert") ||
      (!approvedBy && "missing approvedBy") ||
      (!validDate(approvedOn) && "approvedOn must be a real YYYY-MM-DD date") ||
      tileHookProblem(hook);
    if (reason) {
      skipped += 1;
      log.warn({ subjectKey: subjectKey || "(missing)", reason }, "[tile-hooks] row skipped");
      continue;
    }
    valid.push({ subjectKey, hook, source: source as "staff" | "expert", approvedBy, approvedOn });
  }

  const existingRows = valid.length > 0
    ? await db.select({ subjectKey: tileHooks.subjectKey, source: tileHooks.source }).from(tileHooks)
      .where(inArray(tileHooks.subjectKey, valid.map((row) => row.subjectKey)))
    : [];
  const builderKeys = new Set(existingRows.filter((row) => row.source === "market_builder").map((row) => row.subjectKey));
  for (const row of valid) {
    if (builderKeys.has(row.subjectKey)) {
      log.warn({ subjectKey: row.subjectKey }, "[tile-hooks] file key skipped: market_builder row wins");
      continue;
    }
    await db
      .insert(tileHooks)
      .values({
        subjectKey: row.subjectKey,
        hook: row.hook,
        status: "approved",
        source: row.source,
        approvedBy: row.approvedBy,
        approvedOn: row.approvedOn,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: tileHooks.subjectKey,
        set: {
          hook: row.hook,
          status: "approved",
          source: row.source,
          approvedBy: row.approvedBy,
          approvedOn: row.approvedOn,
          updatedAt: new Date(),
        },
        // A second run of an unchanged file must not touch updated_at (or anything else).
        setWhere: sql`${tileHooks.source} IN ('staff', 'expert')
          AND (${tileHooks.hook} IS DISTINCT FROM excluded.hook
          OR ${tileHooks.status} IS DISTINCT FROM excluded.status
          OR ${tileHooks.source} IS DISTINCT FROM excluded.source
          OR ${tileHooks.approvedBy} IS DISTINCT FROM excluded.approved_by
          OR ${tileHooks.approvedOn} IS DISTINCT FROM excluded.approved_on)`,
      });
  }

  const keys = valid.map((row) => row.subjectKey);
  const deletedRows = keys.length > 0
    ? await db
        .delete(tileHooks)
        .where(sql`${tileHooks.source} = 'staff' AND NOT (${tileHooks.subjectKey} = ANY(${sql.param(keys)}::text[]))`)
        .returning({ subjectKey: tileHooks.subjectKey })
    : await db.delete(tileHooks).where(eq(tileHooks.source, "staff")).returning({ subjectKey: tileHooks.subjectKey });

  return { written: valid.length, skipped, deleted: deletedRows.length };
}
