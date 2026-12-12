import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketProfiles } from "@shared/schema";
import { startBuild, claimNextStep, cancelBuild } from "../services/market-builder/queue";

const base = `p4test-conc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

test("F10 real concurrent claims return distinct steps", async () => {
  const cities = [1, 2, 3].map((n) => `${base}-${n}`);
  try {
    const builds = await Promise.all(cities.map((city) => startBuild({ city, country: "Testland", timeZone: "Asia/Tokyo" })));
    const steps = await Promise.all(builds.map((build) => claimNextStep(new Date(), build.id)));
    const ids = steps.filter(Boolean).map((s) => s!.id);
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    for (const build of builds) await cancelBuild(build.id, null);
  } finally {
    for (const city of cities) {
      await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, city));
      await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, city));
    }
  }
});

test("F10 builder directory imports callStage only through the wrapper", () => {
  const dir = "server/services/market-builder";
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".ts")) continue;
    const text = fs.readFileSync(`${dir}/${file}`, "utf8");
    if (file === "runner.ts") continue;
    assert.equal(/from ["']\.\.\/ai-gateway["']/.test(text), false, file);
  }
});
