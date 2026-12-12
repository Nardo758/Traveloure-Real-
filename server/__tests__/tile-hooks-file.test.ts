/**
 * H6 file guard: every approved Kyoto hook is <= 90 plain-ASCII characters and its subject key
 * resolves to a stored Kyoto tile (gem or city event). Date filters must not decide this: an event
 * that has just ended is still the tile the hook was written for.
 *
 * Read-only; no rows are written.
 *
 * Run: npx tsx --test --test-force-exit server/__tests__/tile-hooks-file.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { tileHookKey } from "@shared/tile-hook";
import { cityEvents, travelPulseHiddenGems } from "@shared/schema";
import { db } from "../db";

test("H6 every Kyoto hook is ASCII <=90 and resolves to a stored Kyoto tile", async () => {
  const file = resolve(process.cwd(), "server/data/tile-hooks.json");
  const rows = JSON.parse(readFileSync(file, "utf8")) as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(rows) && rows.length > 0, "the approved hook file has rows");

  const keys = new Set<string>();
  const gems = await db
    .select({ city: travelPulseHiddenGems.city, placeName: travelPulseHiddenGems.placeName })
    .from(travelPulseHiddenGems)
    .where(eq(travelPulseHiddenGems.city, "Kyoto"));
  for (const gem of gems) {
    const key = tileHookKey({ kind: "loose-gem", data: gem });
    if (key) keys.add(key);
  }
  const events = await db
    .select({ sourceId: cityEvents.sourceId })
    .from(cityEvents)
    .where(eq(cityEvents.city, "Kyoto"));
  for (const event of events) {
    const key = tileHookKey({ kind: "event", data: event });
    if (key) keys.add(key);
  }

  for (const row of rows) {
    const subjectKey = String(row.subjectKey ?? "");
    const hook = String(row.hook ?? "");
    assert.ok(subjectKey.length > 0, "subjectKey is present");
    assert.ok(hook.length > 0 && hook.length <= 90, `${subjectKey}: hook length`);
    assert.match(hook, /^[\x20-\x7E]+$/, `${subjectKey}: plain ASCII`);
    assert.equal(keys.has(subjectKey), true, `${subjectKey}: resolves to a stored Kyoto tile`);
  }
});
