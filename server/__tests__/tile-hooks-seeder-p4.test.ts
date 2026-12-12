import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { tileHooks } from "@shared/schema";
import { seedTileHooksFromFile } from "../services/tile-hooks.service";

test("F9 seeder is idempotent and never overwrites a market_builder row", async () => {
  const file = JSON.parse(fs.readFileSync("server/data/tile-hooks.json", "utf8"));
  const key = file[0].subjectKey;
  await seedTileHooksFromFile(undefined, { info: () => {}, error: () => {}, warn: () => {} } as any);
  const [snapshot] = await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, key));
  assert.ok(snapshot, "seeded row exists");
  const staffBefore = (await db.select().from(tileHooks)).filter((r) => r.source === "staff").length;
  const warnings: any[] = [];
  const log = { info: () => {}, error: () => {}, warn: (obj: any) => warnings.push(obj) };
  try {
    await db.update(tileHooks).set({ source: "market_builder", hook: "P4TEST marker hook" }).where(eq(tileHooks.subjectKey, key));
    await seedTileHooksFromFile(undefined, log as any);
    const [after] = await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, key));
    assert.equal(after.source, "market_builder");
    assert.equal(after.hook, "P4TEST marker hook");
    assert.ok(warnings.some((w) => w.subjectKey === key));
  } finally {
    await db.update(tileHooks).set({
      hook: snapshot.hook, source: snapshot.source, status: snapshot.status,
      approvedBy: snapshot.approvedBy, approvedOn: snapshot.approvedOn, updatedAt: snapshot.updatedAt,
    }).where(eq(tileHooks.subjectKey, key));
    await seedTileHooksFromFile(undefined, log as any);
  }
  const staffAfter = (await db.select().from(tileHooks)).filter((r) => r.source === "staff").length;
  assert.equal(staffAfter, staffBefore);
  const [beforeSecond] = await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, key));
  await seedTileHooksFromFile(undefined, log as any);
  const [afterSecond] = await db.select().from(tileHooks).where(eq(tileHooks.subjectKey, key));
  assert.equal(afterSecond.updatedAt.getTime(), beforeSecond.updatedAt.getTime(), "second run touches no staff row");
});
