import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { cityEvents, tileHooks } from "@shared/schema";
import { listUpcomingCityEvents } from "../services/city-events.service";

test("an approved event hook reaches the upcoming payload; a draft does not", async () => {
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const sourceId = `evt-${run}`;
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 10);
  start.setUTCHours(10, 0, 0, 0);
  try {
    await db.insert(cityEvents).values({
      source: "manual",
      sourceId,
      title: `Hook test ${run}`,
      city: "Kyoto",
      venue: "Test Hall",
      startsAt: start,
      nights: 1,
    });
    await db.insert(tileHooks).values({
      subjectKey: `event:${sourceId}`,
      hook: "Approved hook reaches the strip.",
      status: "approved",
      source: "staff",
      approvedBy: "test-owner",
      approvedOn: "2026-12-08",
    });
    const payload = await listUpcomingCityEvents(new Date());
    const row = payload.events.find((e) => e.sourceId === sourceId);
    assert.equal(row?.hook, "Approved hook reaches the strip.");

    await db.update(tileHooks).set({ status: "draft", approvedBy: null, approvedOn: null }).where(eq(tileHooks.subjectKey, `event:${sourceId}`));
    const again = await listUpcomingCityEvents(new Date());
    const draftRow = again.events.find((e) => e.sourceId === sourceId);
    assert.equal(draftRow?.hook, undefined);
  } finally {
    await db.delete(tileHooks).where(eq(tileHooks.subjectKey, `event:${sourceId}`));
    await db.delete(cityEvents).where(eq(cityEvents.sourceId, sourceId));
  }
});
