import { test } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketProfiles } from "@shared/schema";
import { startBuild, claimNextStep, cancelBuild, StartBuildError } from "../services/market-builder/queue";
import { registerTestStage } from "../services/market-builder/stages";

const base = `p4test-c1-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

async function setup(slug: string, chunks: string[] = ["c1"]) {
  const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
  await db.delete(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
  await db.insert(marketBuildSteps).values(chunks.map((chunkKey) => ({ buildId: build.id, stage: "extract", chunkKey, status: "pending" })));
  return build;
}

test("F10 C1 one AI step system-wide and one per build", async () => {
  registerTestStage({ stage: "extract", plan: async () => [], run: async () => [] });
  const a = await setup(`${base}-a`);
  const b = await setup(`${base}-b`);
  try {
    const first = await claimNextStep(new Date(), a.id);
    assert.ok(first);
    assert.equal(first!.buildId, a.id);
    assert.equal(await claimNextStep(new Date(), b.id), null, "another build's AI step must not run");
  } finally {
    await cancelBuild(a.id, null); await cancelBuild(b.id, null);
    await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, `${base}-a`));
    await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, `${base}-b`));
  }
});

test("F10 C1 second step of one build waits; C3 seeded profile unchanged, new city, zone mismatch", async () => {
  const city = `${base}-c`;
  const build = await setup(city, ["c1", "c2"]);
  try {
    const first = await claimNextStep(new Date(), build.id);
    assert.ok(first?.buildId === build.id);
    assert.equal(await claimNextStep(new Date(), build.id), null, "second step of a running build must not run");
  } finally { await cancelBuild(build.id, null); await db.delete(marketBuilds).where(eq(marketBuilds.id, build.id)); }

  const [seedBefore] = await db.select().from(marketProfiles).where(eq(marketProfiles.marketSlug, "goa"));
  const seeded = await startBuild({ city: "Goa", country: "India", timeZone: "Asia/Kolkata" });
  try {
    const [seedAfter] = await db.select().from(marketProfiles).where(eq(marketProfiles.marketSlug, "goa"));
    assert.deepEqual(seedAfter, seedBefore);
  } finally { await cancelBuild(seeded.id, null); await db.delete(marketBuilds).where(eq(marketBuilds.id, seeded.id)); }

  const newCity = `${base}-new`;
  const nb = await startBuild({ city: newCity, country: "Testland", timeZone: "Asia/Tokyo" });
  try {
    const [profile] = await db.select().from(marketProfiles).where(eq(marketProfiles.marketSlug, newCity));
    assert.equal(profile.status, "building");
    await assert.rejects(() => startBuild({ city: newCity, country: "Testland", timeZone: "America/New_York" }), (e: any) => e instanceof StartBuildError && e.code === "zone_mismatch");
  } finally {
    await cancelBuild(nb.id, null);
    await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, newCity));
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, newCity));
  }
});
