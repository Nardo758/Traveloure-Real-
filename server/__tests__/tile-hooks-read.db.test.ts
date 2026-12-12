/**
 * H3 read path: approved hooks reach the feed item's data.hook; drafts do not; an unrelated key does
 * not; and the whole feed build runs exactly ONE hook query.
 *
 * Disposable database only. Every row this file writes is deleted in `finally`.
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/tile-hooks-read.db.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inArray } from "drizzle-orm";
import { db } from "../db";
import { cityEvents, tileHooks } from "@shared/schema";
import { invalidateLocationViewCache, locationViewService } from "../services/location-view.service";
import { loadApprovedTileHooks, tileHookQueryStats } from "../services/tile-hooks.service";

const TEST_HOOK = "TEST HOOK - not for display";
const APPROVED_ID = "test-hook-read-approved";
const DRAFT_ID = "test-hook-read-draft";
const UNRELATED_KEY = "event:test-hook-read-unrelated";

const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
function assertDisposableDb() {
  if (process.env.JOURNEY_DB_WRITES_OK === "1") return;
  const host = new URL(process.env.DATABASE_URL ?? "postgres://x@invalid/x").hostname.toLowerCase();
  if (!DISPOSABLE_HOSTS.has(host)) throw new Error(`refusing to write to non-disposable database host ${host}`);
}

async function insertEvent(sourceId: string) {
  const start = new Date(Date.now() + 10 * 86_400_000);
  const end = new Date(start.getTime() + 3_600_000);
  await db.insert(cityEvents).values({
    id: `test-hook-ev-${sourceId}`,
    source: "manual",
    sourceId,
    title: "Test hook event",
    city: "Kyoto",
    venue: "Test venue",
    startsAt: start,
    endsAt: end,
    nights: 1,
    blurb: "A disposable event for the tile-hook read path.",
  });
}

async function cleanup() {
  await db.delete(tileHooks).where(inArray(tileHooks.subjectKey, [`event:${APPROVED_ID}`, `event:${DRAFT_ID}`, UNRELATED_KEY]));
  await db.delete(cityEvents).where(inArray(cityEvents.sourceId, [APPROVED_ID, DRAFT_ID]));
}

describe("H3 tile hooks read path", () => {
  it("approved reaches data.hook, draft does not, and one hook query runs", async () => {
    assertDisposableDb();
    await cleanup();
    try {
      await insertEvent(APPROVED_ID);
      await insertEvent(DRAFT_ID);
      await db.insert(tileHooks).values([
        {
          subjectKey: `event:${APPROVED_ID}`,
          hook: TEST_HOOK,
          status: "approved",
          source: "staff",
          approvedBy: "Test",
          approvedOn: "2026-12-05",
        },
        {
          subjectKey: `event:${DRAFT_ID}`,
          hook: TEST_HOOK,
          status: "draft",
          source: "staff",
        },
        {
          subjectKey: UNRELATED_KEY,
          hook: TEST_HOOK,
          status: "approved",
          source: "staff",
          approvedBy: "Test",
          approvedOn: "2026-12-05",
        },
      ]);

      invalidateLocationViewCache("Kyoto");
      tileHookQueryStats.queries = 0;
      const view = await locationViewService.getLocationView("Kyoto", "Japan", {});
      const events: any[] = view.events?.data?.events ?? [];
      const approved = events.find((e) => e.sourceId === APPROVED_ID);
      const draft = events.find((e) => e.sourceId === DRAFT_ID);
      assert.ok(approved, "the approved test event is in the feed");
      assert.equal(approved.hook, TEST_HOOK, "the approved row reaches data.hook");
      assert.ok(draft, "the draft test event is in the feed");
      assert.equal(draft.hook, undefined, "a draft row is never returned");
      assert.equal(events.some((e) => e.hook === TEST_HOOK && e.sourceId !== APPROVED_ID), false, "the unrelated key sets no hook");
      assert.equal(tileHookQueryStats.queries, 1, "exactly one batched hook query per feed build");

      // The loader itself returns only approved rows and only the requested keys.
      const loaded = await loadApprovedTileHooks([`event:${APPROVED_ID}`, `event:${DRAFT_ID}`, UNRELATED_KEY]);
      assert.equal(loaded.get(`event:${APPROVED_ID}`), TEST_HOOK);
      assert.equal(loaded.has(`event:${DRAFT_ID}`), false);
      assert.equal(loaded.get(UNRELATED_KEY), TEST_HOOK);
    } finally {
      await cleanup();
    }
  });
});
