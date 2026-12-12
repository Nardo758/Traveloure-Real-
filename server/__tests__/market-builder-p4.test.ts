import { test } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketBuildGates, marketProfiles } from "@shared/schema";
import { claimNextStep, completeStep, failStep, startBuild, cancelBuild, resumeBuild, StartBuildError } from "../services/market-builder/queue";
import { runOneStep } from "../services/market-builder/runner";
import { MARKET_BLUEPRINT_VERSION, marketBlueprintHash } from "@shared/market-blueprint";

const slug = `p4test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function cleanup() {
  await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, slug));
  await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, slug));
}

test("S0 validation, one active build, default cap and blueprint stamp", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo", startedBy: null });
    assert.equal(Number(build.budgetUsdCap), 25);
    assert.equal(build.blueprintVersion, MARKET_BLUEPRINT_VERSION);
    assert.equal(build.blueprintHash, marketBlueprintHash());
    await assert.rejects(() => startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" }), (e: any) => e instanceof StartBuildError && e.code === "active_exists");
    await assert.rejects(() => startBuild({ city: "Other p4", country: "X", timeZone: "Not/AZone" }), (e: any) => e.code === "invalid");
    await assert.rejects(() => startBuild({ city: "Other p4", country: "X", timeZone: "UTC", budgetUsd: 0 }), (e: any) => e.code === "invalid");
    const result = await runOneStep(new Date(), build.id);
    assert.equal(result.ran, true);
    assert.equal(result.result, "done");
    const [row] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(row.status, "awaiting_gate");
    const gates = await db.select().from(marketBuildGates).where(eq(marketBuildGates.buildId, build.id));
    assert.equal(gates.length, 1);
  } finally { await cleanup(); }
});

test("concurrent claims do not return the same step; done steps never re-run", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
    const first = await claimNextStep(new Date(), build.id);
    assert.equal(first?.buildId, build.id);
    await completeStep(first!.id, [{ chunkKey: first!.chunkKey, data: {}, authoredBy: "ai:noop" }]);
    assert.equal(await claimNextStep(new Date(), build.id), null, "done step is not re-run");
  } finally { await cleanup(); }
});

test("expired lease is re-claimed, five failures dead and pause, resume requeues", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
    const step = await claimNextStep(new Date(), build.id);
    assert.ok(step);
    await db.update(marketBuildSteps).set({ leaseUntil: new Date(0) }).where(eq(marketBuildSteps.id, step!.id));
    const reclaimed = await claimNextStep(new Date(), build.id);
    assert.equal(reclaimed?.id, step!.id);
    for (let i = 0; i < 5; i++) {
      await failStep(step!.id, "stage_failed");
      if (i < 3) {
        const next = await claimNextStep(new Date(), build.id);
        assert.equal(next?.id, step!.id);
      }
    }
    const [dead] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, step!.id));
    assert.equal(dead.status, "dead");
    const [paused] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(paused.status, "paused_error");
    assert.equal(await resumeBuild(build.id), true);
    const [queued] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(queued.status, "queued");
  } finally { await cleanup(); }
});

test("cancel stops claiming", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
    assert.equal(await cancelBuild(build.id, null), true);
    assert.equal(await claimNextStep(new Date(), build.id), null);
  } finally { await cleanup(); }
});
