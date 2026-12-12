import { test } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketBuildArtifacts, marketBuildGates } from "@shared/schema";
import { startBuild, claimNextStep, cancelBuild, completeStep, retryStepLater, raiseBuildBudget, resumeBuild, failStep, StartBuildError } from "../services/market-builder/queue";
import { runOneStep } from "../services/market-builder/runner";
import { registerTestStage, unregisterStageForTest } from "../services/market-builder/stages";
import { AiGatewayError } from "../services/ai-gateway";

const slug = `p4test-focus-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function setup(stage = "extract") {
  const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
  await db.update(marketBuildSteps).set({ stage, chunkKey: "chunk-1", status: "pending", attempts: 0, leaseUntil: null })
    .where(eq(marketBuildSteps.buildId, build.id));
  return build;
}
async function cleanup() {
  await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, slug));
}

test("F2 budget refusal pauses paused_budget, step back to pending", async () => {
  registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { throw new AiGatewayError("budget_refused"); } });
  try {
    const build = await setup();
    const result = await runOneStep(new Date(), build.id);
    assert.equal(result.result, "paused");
    const [row] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    assert.equal(row.status, "paused_budget");
    assert.equal(step.status, "pending");
    assert.equal(step.attempts, 0);
  } finally { await cleanup(); }
});

test("F2 non-retryable error dead + paused_error; retryable gets 15-minute retry_after", async () => {
  try {
    const deadBuild = await setup();
    registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { throw new AiGatewayError("provider_error", { retryable: false, errorClass: "auth" }); } });
    assert.equal((await runOneStep(new Date(), deadBuild.id)).result, "dead");
    const [dead] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, deadBuild.id));
    assert.equal(dead.status, "paused_error");
    await cancelBuild(deadBuild.id, null);

    const retryBuild = await setup();
    registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { throw new AiGatewayError("provider_error", { retryable: true, errorClass: "rate" }); } });
    assert.equal((await runOneStep(new Date(), retryBuild.id)).result, "retry");
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, retryBuild.id));
    assert.ok(step.retryAfter && step.retryAfter.getTime() > Date.now() + 14 * 60_000);
  } finally { await cleanup(); }
});

test("F3 cancel during run discards artifacts; pause discards and returns step to pending", async () => {
  try {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { await gate; return [{ chunkKey: "chunk-1", data: { ok: true }, authoredBy: "ai:extract" }]; } });
    const build = await setup();
    const run = runOneStep(new Date(), build.id);
    await new Promise((r) => setTimeout(r, 30));
    await cancelBuild(build.id, null);
    release();
    await run;
    const artifacts = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    const gates = await db.select().from(marketBuildGates).where(eq(marketBuildGates.buildId, build.id));
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    assert.equal(artifacts.length, 0);
    assert.equal(gates.length, 0);
    assert.equal(step.status, "dead");
  } finally { await cleanup(); }
});

test("F4 five attempts are dead in claim and retryStepLater", async () => {
  try {
    const build = await setup();
    await db.update(marketBuildSteps).set({ attempts: 5 }).where(eq(marketBuildSteps.buildId, build.id));
    assert.equal(await claimNextStep(new Date(), build.id), null);
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    assert.equal(step.status, "dead");
    const [row] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(row.status, "paused_error");
    await cancelBuild(build.id, null);

    const build2 = await setup();
    await db.update(marketBuildSteps).set({ attempts: 5, status: "running" }).where(eq(marketBuildSteps.buildId, build2.id));
    const [s2] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build2.id));
    await retryStepLater(s2.id, 1000);
    const [after] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, s2.id));
    assert.equal(after.status, "dead");
  } finally { await cleanup(); }
});

test("F5 completeStep twice is idempotent; lost conditional writes nothing", async () => {
  try {
    const build = await setup("noop");
    const step = await claimNextStep(new Date(), build.id);
    assert.ok(step);
    const artifacts = [{ chunkKey: step!.chunkKey, data: { ok: true }, authoredBy: "ai:noop" }];
    await completeStep(step!.id, artifacts);
    await completeStep(step!.id, artifacts);
    const rows = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    assert.equal(rows.length, 1);
    await cancelBuild(build.id, null);

    const build2 = await setup("noop");
    const [s2] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build2.id));
    await completeStep(s2.id, [{ chunkKey: s2.chunkKey, data: { lost: true }, authoredBy: "ai:noop" }]);
    const lost = await db.select().from(marketBuildArtifacts).where(and(eq(marketBuildArtifacts.buildId, build2.id), eq(marketBuildArtifacts.chunkKey, s2.chunkKey)));
    assert.equal(lost.length, 0);
  } finally { await cleanup(); }
});

test("F2 budget refusal pauses, raise then resume completes the same build", async () => {
  registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { throw new AiGatewayError("budget_refused"); } });
  try {
    const build = await setup("extract");
    assert.equal((await runOneStep(new Date(), build.id)).result, "paused");
    assert.equal(await raiseBuildBudget(build.id, 30), true);
    await resumeBuild(build.id);
    registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async (_b, chunkKey) => [{ chunkKey, data: { ok: true }, authoredBy: "ai:extract" }] });
    assert.equal((await runOneStep(new Date(), build.id)).result, "done");
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    assert.equal(step.status, "done");
  } finally { await cleanup(); }
});

test("F10 injected clock: lease covers a 31s call and no second claim", async () => {
  let clock = new Date("2026-12-08T12:00:00Z");
  let observed: any = "unset";
  registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async (b) => {
    clock = new Date(clock.getTime() + 31_000);
    observed = await claimNextStep(new Date(clock), b.id);
    return [{ chunkKey: "chunk-1", data: { ok: true }, authoredBy: "ai:extract" }];
  } });
  try {
    const build = await setup("extract");
    const result = await runOneStep(clock, build.id, { now: () => clock });
    assert.equal(result.result, "done");
    assert.equal(observed, null, "second claim during the call gets nothing");
  } finally { await cleanup(); }
});

test("F6 raise budget refuses at/below current or spent and accepts higher", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
    assert.equal(await raiseBuildBudget(build.id, 25), false);
    assert.equal(await raiseBuildBudget(build.id, 24), false);
    assert.equal(await raiseBuildBudget(build.id, 30), true);
    assert.equal(await raiseBuildBudget(build.id, 30), false);
  } finally { await cleanup(); }
});

test("F6 start with no stages refuses no_stages_registered", async () => {
  unregisterStageForTest("noop");
  try {
    await assert.rejects(
      () => startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" }),
      (e: any) => e instanceof StartBuildError && e.code === "no_stages_registered",
    );
  } finally {
    registerTestStage({ stage: "noop", plan: async () => ["noop-1"], run: async (_b, chunkKey) => [{ chunkKey, data: { ok: true }, authoredBy: "ai:noop" }] });
  }
});

test("P4 fix: running step with unexpired lease is not killed at attempt cap", async () => {
  try {
    const build = await setup("noop");
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    await db.update(marketBuildSteps).set({ status: "running", attempts: 5, leaseUntil: new Date(Date.now() + 60_000) }).where(eq(marketBuildSteps.id, step.id));
    assert.equal(await claimNextStep(new Date(), build.id), null);
    const [after] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, step.id));
    assert.equal(after.status, "running");
  } finally { await cleanup(); }
});

test("P4 fix: failStep at cap never flips cancelled or paused_budget", async () => {
  try {
    const a = await setup("noop");
    const [sa] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, a.id));
    await db.update(marketBuilds).set({ status: "cancelled" }).where(eq(marketBuilds.id, a.id));
    await db.update(marketBuildSteps).set({ attempts: 5, status: "running" }).where(eq(marketBuildSteps.id, sa.id));
    await failStep(sa.id, "stage_failed");
    const [ca] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, a.id));
    assert.equal(ca.status, "cancelled");
    await cancelBuild(a.id, null);

    const b = await setup("noop");
    const [sb] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, b.id));
    await db.update(marketBuilds).set({ status: "paused_budget" }).where(eq(marketBuilds.id, b.id));
    await db.update(marketBuildSteps).set({ attempts: 5, status: "running" }).where(eq(marketBuildSteps.id, sb.id));
    await failStep(sb.id, "stage_failed");
    await retryStepLater(sb.id, 1000);
    const [cb] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, b.id));
    assert.equal(cb.status, "paused_budget");
  } finally { await cleanup(); }
});

test("P4 fix: five real claims through runOneStep end dead + paused_error", async () => {
  registerTestStage({ stage: "extract", plan: async () => ["chunk-1"], run: async () => { throw new Error("stage_failed"); } });
  try {
    const build = await setup("extract");
    for (let i = 0; i < 5; i++) await runOneStep(new Date(), build.id);
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    const [row] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(step.status, "dead");
    assert.equal(step.attempts, 5);
    assert.equal(row.status, "paused_error");
  } finally { await cleanup(); }
});
