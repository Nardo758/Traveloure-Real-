/**
 * Market Builder P2 gateway proofs. Stub transport only; no provider call is made.
 * Local DB; stage rows are the migration 463 seeds; price rows are test-only and cleaned.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { aiCallLog, aiModelPrices, aiStageModels, aiCostTracking } from "@shared/schema";
import { isOwnerRole } from "@shared/roles";
import { staffMayPassBlanketGuard } from "@shared/staff-permissions";
import {
  __setAiGatewayTransport,
  AiGatewayError,
  budgetState,
  callStage,
  getStageRoute,
  listStageRoutes,
  priceFor,
  type GatewayTransport,
} from "../services/ai-gateway";

const MASTER = Buffer.alloc(32, 9).toString("base64");
const OWNER = "test-owner-id";
const TEST_EFFECTIVE = "2000-01-01";
const TEST_MODEL = "deepseek-chat";
const TEST_BUILD = `test-p2-${Date.now()}`;
let priceIds: string[] = [];

async function cleanupCalls() {
  await db.delete(aiCallLog).where(eq(aiCallLog.buildId, TEST_BUILD));
}

before(async () => {
  process.env.AI_KEYS_MASTER_KEY = MASTER;
  process.env.DEEPSEEK_API_KEY = "sk-test-FAKE-p2-deepseek-9Z9Z";
  process.env.ANTHROPIC_API_KEY = "sk-test-FAKE-p2-anthropic-9Z9Z";
  process.env.XAI_API_KEY = "sk-test-FAKE-p2-xai-9Z9Z";
  if (!(await priceFor("deepseek", "deepseek-chat"))) {
    const [row] = await db.insert(aiModelPrices).values({
      provider: "deepseek", model: "deepseek-chat", inputUsdPerMtok: "0.10", outputUsdPerMtok: "0.20",
      effectiveFrom: TEST_EFFECTIVE, enteredBy: OWNER,
    }).returning({ id: aiModelPrices.id });
    priceIds.push(row.id);
  }
});

after(async () => {
  __setAiGatewayTransport(null);
  await cleanupCalls();
  await db.delete(aiCostTracking).where(eq(aiCostTracking.requestId, TEST_BUILD));
  await db.delete(aiCallLog).where(eq(aiCallLog.buildId, "test-p2-monthly"));
  if (priceIds.length > 0) await db.delete(aiModelPrices).where(inArray(aiModelPrices.id, priceIds));
});

test("1 seeded routes match the six defaults; an unknown stage is not_configured", async () => {
  const routes = await listStageRoutes();
  assert.deepEqual(routes.map((r) => [r.stage, r.provider, r.model, r.maxOutputTokens, r.temperature]), [
    ["research", "xai", "grok-4", 4096, 0.2],
    ["extract", "deepseek", "deepseek-chat", 4096, 0.2],
    ["classify", "deepseek", "deepseek-chat", 4096, 0.2],
    ["photo_rank", "deepseek", "deepseek-chat", 4096, 0.2],
    ["hook_draft", "anthropic", "claude-sonnet-4-5", 4096, 0.7],
    ["review", "deepseek", "deepseek-chat", 4096, 0],
  ]);
  assert.equal((await getStageRoute("not-a-stage" as any)), null);
  await assert.rejects(() => callStage({ stage: "not-a-stage" as any, system: "s", user: "u" }), (e: any) => e instanceof AiGatewayError && e.code === "not_configured");
});

test("2 a stage with no price row refuses; a priced stage can run", async () => {
  await cleanupCalls();
  // Isolate from any real deepseek-chat row: snapshot, remove, restore in finally.
  const real = await db.select().from(aiModelPrices).where(and(eq(aiModelPrices.provider, "deepseek"), eq(aiModelPrices.model, TEST_MODEL)));
  try {
    await db.delete(aiModelPrices).where(and(eq(aiModelPrices.provider, "deepseek"), eq(aiModelPrices.model, TEST_MODEL)));
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD }), (e: any) => e.code === "price_missing");
    const [inserted] = await db.insert(aiModelPrices).values({
      provider: "deepseek", model: TEST_MODEL, inputUsdPerMtok: "0.10", outputUsdPerMtok: "0.20",
      effectiveFrom: TEST_EFFECTIVE, enteredBy: OWNER,
    }).returning({ id: aiModelPrices.id });
    priceIds.push(inserted.id);
    const price = await priceFor("deepseek", TEST_MODEL);
    assert.equal(price?.input, 0.1);
    assert.equal(price?.output, 0.2);
  } finally {
    await db.delete(aiModelPrices).where(and(eq(aiModelPrices.provider, "deepseek"), eq(aiModelPrices.model, TEST_MODEL)));
    if (real.length > 0) await db.insert(aiModelPrices).values(real);
  }
});

test("3 stub usage passes through; missing usage invents no token counts and marks usage_missing", async () => {
  await cleanupCalls();
  let calls = 0;
  const transport: GatewayTransport = async () => {
    calls += 1;
    return calls === 1 ? { text: "one", usage: { input_tokens: 10, output_tokens: 5 } } : { text: "two" };
  };
  __setAiGatewayTransport(transport);
  const first = await callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD });
  assert.equal(first.usage?.input_tokens, 10);
  assert.equal(first.usageMissing, false);
  const second = await callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD });
  assert.equal(second.usage, undefined);
  assert.equal(second.usageMissing, true);
  const rows = await db.select().from(aiCallLog).where(eq(aiCallLog.buildId, TEST_BUILD)).orderBy(aiCallLog.createdAt);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].inputTokens, 10);
  assert.equal(rows[1].inputTokens, null);
  assert.equal(rows[1].usageMissing, true);
  assert.equal(JSON.stringify(rows).includes("prompt"), false);
});

test("4 budget: over per-run cap refuses with no transport call; under cap records spend", async () => {
  await cleanupCalls();
  await db.insert(aiCallLog).values({
    buildId: TEST_BUILD, stage: "review", provider: "deepseek", model: TEST_MODEL,
    costUsd: "25", usageMissing: false, ok: true,
  });
  let called = false;
  __setAiGatewayTransport(async () => { called = true; return { text: "should not" }; });
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD }), (e: any) => e.code === "budget_refused");
  assert.equal(called, false);
  await db.delete(aiCallLog).where(eq(aiCallLog.buildId, TEST_BUILD));

  const beforeState = await budgetState(TEST_BUILD);
  __setAiGatewayTransport(async () => ({ text: "ok", usage: { input_tokens: 100, output_tokens: 50 } }));
  const result = await callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD });
  const afterState = await budgetState(TEST_BUILD);
  assert.equal(Math.round((afterState.runSpentUsd - beforeState.runSpentUsd) * 1e6) / 1e6, Math.round(result.costUsd * 1e6) / 1e6);
  const price = await priceFor("deepseek", TEST_MODEL);
  assert.ok(price);
  assert.equal(
    Math.round(result.costUsd * 1e9) / 1e9,
    Math.round((((100 * price!.input) + (50 * price!.output)) / 1e6) * 1e9) / 1e9,
  );

  try {
    await db.insert(aiCallLog).values({
      buildId: "test-p2-monthly", stage: "review", provider: "deepseek", model: TEST_MODEL,
      costUsd: "150", usageMissing: false, ok: true,
    });
    called = false;
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD }), (e: any) => e.code === "budget_refused");
    assert.equal(called, false);
  } finally {
    await db.delete(aiCallLog).where(eq(aiCallLog.buildId, "test-p2-monthly"));
  }
});

test("5 retry: 429 then success makes two calls; 401 is one call and non-retryable", async () => {
  await cleanupCalls();
  let calls = 0;
  __setAiGatewayTransport(async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error("rate"), { status: 429, error: { type: "rate_limited" } });
    return { text: "ok", usage: { input_tokens: 1, output_tokens: 1 } };
  });
  await callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD }, { sleep: async () => {} });
  assert.equal(calls, 2);

  calls = 0;
  __setAiGatewayTransport(async () => {
    calls += 1;
    throw Object.assign(new Error("auth"), { status: 401, error: { type: "authentication" } });
  });
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD }, { sleep: async () => {} }), (e: any) => e.code === "provider_error");
  assert.equal(calls, 1);
  const failed = await db.select().from(aiCallLog).where(and(eq(aiCallLog.buildId, TEST_BUILD), eq(aiCallLog.ok, false)));
  assert.equal(failed.length, 1);
  assert.equal(failed[0].costUsd, "0.000000");
  assert.equal(failed[0].usageMissing, false);
});

test("6 every ok call writes exactly one ai_cost_tracking market_builder row", async () => {
  await cleanupCalls();
  await db.delete(aiCostTracking).where(eq(aiCostTracking.requestId, TEST_BUILD));
  const beforeCount = await db.select({ n: sql<number>`count(*)::int` }).from(aiCostTracking).where(eq(aiCostTracking.sourceType, "market_builder"));
  __setAiGatewayTransport(async () => ({ text: "ok", usage: { input_tokens: 20, output_tokens: 10 } }));
  await callStage({ stage: "review", system: "s", user: "u", buildId: TEST_BUILD });
  const afterCount = await db.select({ n: sql<number>`count(*)::int` }).from(aiCostTracking).where(eq(aiCostTracking.sourceType, "market_builder"));
  assert.equal(afterCount[0].n, beforeCount[0].n + 1);
  const mine = await db.select().from(aiCostTracking).where(eq(aiCostTracking.requestId, TEST_BUILD));
  assert.equal(mine.length, 1);
  await db.delete(aiCostTracking).where(eq(aiCostTracking.requestId, TEST_BUILD));
});

test("7 ai_call_log carries no prompt or response text", async () => {
  const canarySystem = "CANARY_SYSTEM_7F3A";
  const canaryUser = "CANARY_USER_7F3A";
  const canaryReply = "CANARY_REPLY_7F3A";
  const canaryBuild = "test-p2-canary";
  __setAiGatewayTransport(async () => ({ text: canaryReply, usage: { input_tokens: 1, output_tokens: 1 } }));
  await callStage({ stage: "review", system: canarySystem, user: canaryUser, buildId: canaryBuild });
  const rows = await db.select().from(aiCallLog).where(eq(aiCallLog.buildId, canaryBuild));
  const text = JSON.stringify(rows);
  assert.equal(text.includes(canarySystem), false);
  assert.equal(text.includes(canaryUser), false);
  assert.equal(text.includes(canaryReply), false);
  const costs = await db.select().from(aiCostTracking).where(eq(aiCostTracking.requestId, canaryBuild));
  assert.equal(costs.length, 1);
  assert.equal(JSON.stringify(costs).includes(canarySystem), false);
  await db.delete(aiCallLog).where(eq(aiCallLog.buildId, canaryBuild));
  await db.delete(aiCostTracking).where(eq(aiCostTracking.requestId, canaryBuild));
  const cols: any = await db.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_call_log'`);
  const names = (cols.rows ?? cols).map((r: any) => String(r.column_name)).sort();
  assert.deepEqual(names, ["build_id", "cost_usd", "created_at", "error_class", "id", "input_tokens", "model", "ok", "output_tokens", "provider", "stage", "usage_missing"]);
});

test("8 non-owner cannot PUT stage routing; owner pattern passes", () => {
  assert.equal(isOwnerRole("platform_admin"), false);
  assert.equal(staffMayPassBlanketGuard("platform_admin", "PUT", "/api/admin/ai-models/review"), false);
  assert.equal(staffMayPassBlanketGuard("owner", "PUT", "/api/admin/ai-models/review"), true);
  assert.equal(staffMayPassBlanketGuard("platform_admin", "PUT", "/api/admin/ai-model-prices"), false);
});

test("9 production refuses the transport seam", () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.throws(() => __setAiGatewayTransport(async () => ({ text: "x" })), /test-only/);
  } finally {
    process.env.NODE_ENV = prior;
  }
});
