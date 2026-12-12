/**
 * H5 loader: a valid row upserts, a 91-character row is skipped and logged, a second run is a no-op,
 * a removed staff row is deleted, and an expert row is left alone.
 *
 * Disposable database only. Rows this file writes are deleted in `finally`.
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/tile-hooks-loader.db.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { tileHooks } from "@shared/schema";
import { seedTileHooksFromFile, type TileHookSeedResult } from "../services/tile-hooks.service";

const TEST_HOOK = "TEST HOOK - not for display";
const VALID_KEY = "service:test-hook-loader";
const LONG_KEY = "service:test-hook-loader-long";
const EXPERT_KEY = "service:test-hook-loader-expert";
const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);

function assertDisposableDb() {
  if (process.env.JOURNEY_DB_WRITES_OK === "1") return;
  const host = new URL(process.env.DATABASE_URL ?? "postgres://x@invalid/x").hostname.toLowerCase();
  if (!DISPOSABLE_HOSTS.has(host)) throw new Error(`refusing to write to non-disposable database host ${host}`);
}

function writeFile(rows: unknown[]): string {
  const file = path.join(os.tmpdir(), `tile-hooks-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(rows), "utf8");
  return file;
}

async function cleanup() {
  await db.delete(tileHooks).where(inArray(tileHooks.subjectKey, [VALID_KEY, LONG_KEY, EXPERT_KEY]));
}

test("H5 loader validates, upserts, is idempotent, deletes removed staff, keeps expert", async () => {
  assertDisposableDb();
  const warnings: any[] = [];
  const log = {
    info() {},
    warn(payload: any, message: string) {
      warnings.push({ payload, message });
    },
    error() {},
  };
  const longHook = `${TEST_HOOK}${"x".repeat(91 - TEST_HOOK.length)}`;
  assert.equal(longHook.length, 91);
  const files: string[] = [];
  try {
    await cleanup();
    const first = writeFile([
      { subjectKey: VALID_KEY, hook: TEST_HOOK, source: "staff", approvedBy: "Test", approvedOn: "2026-12-05" },
      { subjectKey: LONG_KEY, hook: longHook, source: "staff", approvedBy: "Test", approvedOn: "2026-12-05" },
    ]);
    files.push(first);
    const result: TileHookSeedResult = await seedTileHooksFromFile(first, log);
    assert.equal(result.written, 1);
    assert.equal(result.skipped, 1);
    const valid = (await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, VALID_KEY)))[0];
    assert.equal(valid?.hook, TEST_HOOK);
    assert.equal(valid?.status, "approved");
    assert.equal(warnings.some((w) => w.payload.subjectKey === LONG_KEY), true, "the skipped row names its key");
    assert.equal((await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, LONG_KEY))).length, 0);

    const updatedAt = valid.updatedAt.getTime();
    const second = await seedTileHooksFromFile(first, log);
    assert.equal(second.written, 1);
    const afterSecond = (await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, VALID_KEY)))[0];
    assert.equal(afterSecond.updatedAt.getTime(), updatedAt, "a second run changes nothing");

    await db.insert(tileHooks).values({
      subjectKey: EXPERT_KEY,
      hook: TEST_HOOK,
      status: "approved",
      source: "expert",
      approvedBy: "Test expert",
      approvedOn: "2026-12-05",
    });
    const empty = writeFile([]);
    files.push(empty);
    const removed = await seedTileHooksFromFile(empty, log);
    assert.equal(removed.deleted >= 1, true, "the removed staff row is deleted");
    assert.equal((await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, VALID_KEY))).length, 0);
    assert.equal((await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, EXPERT_KEY))).length, 1, "the expert row stays");
  } finally {
    await cleanup();
    for (const file of files) fs.rmSync(file, { force: true });
  }
});
