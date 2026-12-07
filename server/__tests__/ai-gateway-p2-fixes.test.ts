/**
 * P2 review-fix proofs: bookkeeping failures, retry/jitter, key failures, handler guards and HTTP
 * guards. No real provider call is made.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { aiCallLog, aiCostTracking, aiModelPrices, aiStageModels, users } from "@shared/schema";
import { callStage, AiGatewayError, isUuid, priceFor } from "../services/ai-gateway";
import { blueprintPromptSlice } from "@shared/market-blueprint";
import { putStageHandler, putPriceHandler, ownerOnly } from "../routes/admin-ai-models.routes";

const MASTER = Buffer.alloc(32, 9).toString("base64");
const TEST_EFFECTIVE = new Date().toISOString().slice(0, 10);
const TEST_MODEL = "deepseek-chat";
const BASE = "http://localhost:5055";
const builds: string[] = [];
let priceId: string | null = null;

function buildId(): string {
  const id = `test-p2-fix-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  builds.push(id);
  return id;
}

async function cleanup() {
  if (builds.length > 0) {
    await db.delete(aiCallLog).where(inArray(aiCallLog.buildId, builds));
    await db.delete(aiCostTracking).where(inArray(aiCostTracking.requestId, builds));
  }
  if (priceId) {
    await db.delete(aiModelPrices).where(eq(aiModelPrices.id, priceId));
    priceId = null;
  }
  await db.delete(aiModelPrices).where(and(eq(aiModelPrices.provider, "deepseek"), eq(aiModelPrices.model, "p2-handler-test")));
}

before(async () => {
  process.env.AI_KEYS_MASTER_KEY = MASTER;
  process.env.DEEPSEEK_API_KEY = "sk-test-FAKE-p2-fixes-9Z9Z";
  process.env.ANTHROPIC_API_KEY = "sk-test-FAKE-p2-fixes-9Z9Z";
  const existing = await priceFor("deepseek", TEST_MODEL);
  if (!existing) {
    const [row] = await db.insert(aiModelPrices).values({
      provider: "deepseek", model: TEST_MODEL, inputUsdPerMtok: "0.10", outputUsdPerMtok: "0.20",
      effectiveFrom: TEST_EFFECTIVE, enteredBy: "test-owner-id",
    }).returning({ id: aiModelPrices.id });
    priceId = row.id;
  }
});

after(async () => {
  await cleanup();
});

test("bookkeeping failure after a successful call returns the result and calls the provider once", async () => {
  const id = buildId();
  let providerCalls = 0;
  const result = await callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    transport: async () => { providerCalls += 1; return { text: "ok" }; },
    recordCall: async () => { throw new Error("log failed"); },
  });
  assert.equal(result.text, "ok");
  assert.equal(providerCalls, 1);
});

test("five 503s make five calls and four jittered sleeps then provider_error", async () => {
  const id = buildId();
  let calls = 0;
  const sleeps: number[] = [];
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    transport: async () => {
      calls += 1;
      throw Object.assign(new Error("server"), { status: 503, error: { type: "server_error" } });
    },
    sleep: async (ms) => { sleeps.push(ms); },
    random: () => 1,
  }), (e: any) => e instanceof AiGatewayError && e.code === "provider_error");
  assert.equal(calls, 5);
  assert.deepEqual(sleeps, [5_000, 20_000, 80_000, 300_000]);
});

test("full jitter uses random and honours retry-after", async () => {
  const id = buildId();
  const sleeps: number[] = [];
  let calls = 0;
  await callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    transport: async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error("rate"), {
          status: 429,
          error: { type: "rate_limited" },
          headers: { get: (name: string) => name === "retry-after" ? "60" : null },
        });
      }
      return { text: "ok" };
    },
    sleep: async (ms) => { sleeps.push(ms); },
    random: () => 0,
  });
  assert.equal(sleeps[0], 60_000);

  sleeps.length = 0;
  calls = 0;
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    transport: async () => {
      calls += 1;
      throw Object.assign(new Error("server"), { status: 503, error: { type: "server_error" } });
    },
    sleep: async (ms) => { sleeps.push(ms); },
    random: () => 0.5,
  }));
  assert.deepEqual(sleeps, [2_500, 10_000, 40_000, 150_000]);
});

test("resolveProviderKey throwing becomes not_configured with no cause text; no key does too", async () => {
  const id = buildId();
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    resolveKey: async () => { throw new Error("master key material leaked in message"); },
  }), (e: any) => e instanceof AiGatewayError && e.code === "not_configured" && e.message === "not_configured");
  let called = false;
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    resolveKey: async () => null,
    transport: async () => { called = true; return { text: "x" }; },
  }), (e: any) => e.code === "not_configured");
  assert.equal(called, false);
});

test("options.transport in production is refused and writes no call log", async () => {
  const id = buildId();
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
      transport: async () => ({ text: "must not" }),
    }), (e: any) => e.code === "transport_refused");
  } finally {
    process.env.NODE_ENV = prior;
  }
  const rows = await db.select().from(aiCallLog).where(eq(aiCallLog.buildId, id));
  assert.equal(rows.length, 0);
});

test("blueprint slice is always injected; promptExtras comes after it", async () => {
  const slice = blueprintPromptSlice("review");
  assert.ok(slice.length > 0);
  const systems: string[] = [];
  const transport = async (input: any) => { systems.push(input.system); return { text: "ok", usage: { input_tokens: 1, output_tokens: 1 } }; };
  await callStage({ stage: "review", system: "BASE", user: "u", buildId: buildId() }, { transport });
  await callStage({ stage: "review", system: "BASE", user: "u", buildId: buildId(), promptExtras: "EXTRAS" }, { transport });
  assert.ok(systems[0].includes(slice));
  assert.ok(systems[1].includes(slice));
  assert.ok(systems[1].indexOf(slice) < systems[1].indexOf("EXTRAS"));
});

test("all three test-only options are refused in production", async () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: buildId() }, { transport: async () => ({ text: "x" }) }), (e: any) => e.code === "transport_refused");
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: buildId() }, { recordCall: async () => {} }), (e: any) => e.code === "transport_refused");
    await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: buildId() }, { resolveKey: async () => ({ key: "x", source: "environment" }) }), (e: any) => e.code === "transport_refused");
  } finally {
    process.env.NODE_ENV = prior;
  }
});

test("retry-after over 15 minutes is capped; failed call writes no cost row", async () => {
  const id = buildId();
  const sleeps: number[] = [];
  let calls = 0;
  await callStage({ stage: "review", system: "s", user: "u", buildId: id }, {
    transport: async () => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error("rate"), { status: 429, error: { type: "rate_limited" }, headers: { get: (name: string) => name === "retry-after" ? "3600" : null } });
      return { text: "ok", usage: { input_tokens: 1, output_tokens: 1 } };
    },
    sleep: async (ms) => { sleeps.push(ms); },
    random: () => 0,
  });
  assert.equal(sleeps[0], 900_000);

  const failedBuild = buildId();
  await assert.rejects(() => callStage({ stage: "review", system: "s", user: "u", buildId: failedBuild }, {
    transport: async () => { throw Object.assign(new Error("auth"), { status: 401, error: { type: "authentication" } }); },
  }));
  const costs = await db.select().from(aiCostTracking).where(eq(aiCostTracking.requestId, failedBuild));
  assert.equal(costs.length, 0);
  await db.delete(aiCallLog).where(eq(aiCallLog.buildId, failedBuild));
});

test("handler guards: platform_admin 403, owner 200, unauth 401", async () => {
  const platformRes: any = { statusCode: 0, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; return this; } };
  ownerOnly({ staffActor: { role: "platform_admin" } }, platformRes, () => {});
  assert.equal(platformRes.statusCode, 403);

  const ownerRow = (await db.select({ id: users.id }).from(users).where(eq(users.email, "qa-owner@traveloure-qa.test")).limit(1))[0];
  assert.ok(ownerRow?.id, "qa owner exists");
  const [beforeReview] = await db.select().from(aiStageModels).where(eq(aiStageModels.stage, "review")).limit(1);
  const stageRes: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; return this; } };
  try {
    await putStageHandler({ params: { stage: "review" }, body: { provider: "deepseek", model: "deepseek-chat", maxOutputTokens: 4096, temperature: 0 }, user: { id: ownerRow.id }, staffActor: { role: "owner" }, get: () => null }, stageRes);
    assert.equal(stageRes.statusCode, 200);
  } finally {
    if (beforeReview) {
      await db.update(aiStageModels).set({
        provider: beforeReview.provider,
        model: beforeReview.model,
        maxOutputTokens: beforeReview.maxOutputTokens,
        temperature: beforeReview.temperature,
        updatedBy: beforeReview.updatedBy,
        updatedAt: beforeReview.updatedAt,
      }).where(eq(aiStageModels.stage, "review"));
    }
  }

  const priceRes: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; return this; } };
  await putPriceHandler({ params: {}, body: { provider: "deepseek", model: "p2-handler-test", inputUsdPerMtok: 1, outputUsdPerMtok: 2, effectiveFrom: "2098-01-01" }, user: { id: ownerRow.id }, staffActor: { role: "owner" }, get: () => null }, priceRes);
  assert.equal(priceRes.statusCode, 200);

  const load = (file: string) => {
    const t = fs.readFileSync(file, "utf8");
    return { email: /^email=(.+)$/m.exec(t)?.[1]?.trim() ?? "", password: /^password=(.+)$/m.exec(t)?.[1]?.trim() ?? "" };
  };
  const login = async (email: string, password: string) => {
    const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(r.status, 200);
    return (r.headers.get("set-cookie") ?? "").split(";")[0];
  };
  const owner = load("deepseek-rebuild-pack/local-owner-login.txt");
  const platform = load("deepseek-rebuild-pack/local-platform-admin-login.txt");
  const ownerCookie = await login(owner.email, owner.password);
  const platformCookie = await login(platform.email, platform.password);
  const put = await fetch(`${BASE}/api/admin/ai-models/review`, { method: "PUT", headers: { "content-type": "application/json", cookie: platformCookie }, body: JSON.stringify({ provider: "deepseek", model: "deepseek-chat", maxOutputTokens: 4096, temperature: 0 }) });
  assert.equal(put.status, 403);
  assert.equal((await fetch(`${BASE}/api/admin/ai-models`, { headers: { cookie: platformCookie } })).status, 200);
  assert.equal((await fetch(`${BASE}/api/admin/ai-models`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/admin/ai-models`, { headers: { cookie: ownerCookie } })).status, 200);
});

test("ai_call_log schema has no prompt/response text column", async () => {
  const rows: any = await db.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_call_log'`);
  const names = (rows.rows ?? rows).map((r: any) => String(r.column_name)).sort();
  assert.deepEqual(names, ["build_id", "cost_usd", "created_at", "error_class", "id", "input_tokens", "model", "ok", "output_tokens", "provider", "stage", "usage_missing"]);
});

test("isUuid accepts any canonical version and rejects non-ids", () => {
  assert.equal(isUuid("550e8400-e29b-41d4-a716-446655440000"), true);
  assert.equal(isUuid("01890f47-7c00-7abc-8def-0123456789ab"), true);
  assert.equal(isUuid("550E8400-E29B-41D4-A716-446655440000"), true);
  assert.equal(isUuid("00000000-0000-0000-0000-000000000000"), true);
  assert.equal(isUuid("test-p2-monthly"), false);
  assert.equal(isUuid(""), false);
  assert.equal(isUuid("550e8400-e29b-41d4-a716-446655440000x"), false);
  assert.equal(isUuid(123 as any), false);
});
