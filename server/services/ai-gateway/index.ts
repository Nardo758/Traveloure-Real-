/**
 * Market Builder P2 - one provider-neutral gateway.
 *
 * Stage routing comes from ai_stage_models. Every provider call resolves its key through
 * `resolveProviderKey` (admin key first, then env). Prices come from ai_model_prices; a stage whose
 * model has no price row refuses to run under a cap. No prompt/response/key is written to the log.
 */
import crypto from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../../db";
import { aiCallLog, aiModelPrices, aiStageModels, platformSettingsTable } from "@shared/schema";
import { resolveProviderKey, type AiProvider } from "../ai-credentials.service";
import { trackAICost } from "../ai-cost-tracker";
import { classifyAiUpstreamError } from "../ai-upstream-errors";
import { sanitizeAiContentFailure } from "../../utils/ai-error-sanitizer";

export const AI_STAGES = ["research", "extract", "classify", "photo_rank", "hook_draft", "review"] as const;
export type AiStage = (typeof AI_STAGES)[number];

export type GatewayErrorCode = "not_configured" | "price_missing" | "budget_refused" | "provider_error" | "transport_refused";
export class AiGatewayError extends Error {
  readonly code: GatewayErrorCode;
  constructor(code: GatewayErrorCode) {
    super(code);
    this.name = "AiGatewayError";
    this.code = code;
  }
}

export interface StageRoute {
  stage: AiStage;
  provider: AiProvider;
  model: string;
  maxOutputTokens: number;
  temperature: number;
}

export interface GatewayUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface GatewayResult {
  text: string;
  model: string;
  provider: AiProvider;
  usage?: GatewayUsage;
  truncated: boolean;
  usageMissing: boolean;
  costUsd: number;
}

export interface GatewayRequest {
  stage: AiStage;
  system: string;
  user: string;
  buildId?: string | null;
  promptExtras?: string;
}

export type GatewayTransport = (input: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  temperature: number;
}) => Promise<{ text: string; model?: string; usage?: GatewayUsage; truncated?: boolean }>;

let testTransport: GatewayTransport | null = null;

/** TEST ONLY, refused in production like ai-task-model-client's seam. */
export function __setAiGatewayTransport(transport: GatewayTransport | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("[ai-gateway] the transport seam is test-only and is refused in production");
  }
  testTransport = transport;
}

export async function getStageRoute(stage: AiStage): Promise<StageRoute | null> {
  const [row] = await db.select().from(aiStageModels).where(eq(aiStageModels.stage, stage)).limit(1);
  if (!row) return null;
  return {
    stage: row.stage as AiStage,
    provider: row.provider as AiProvider,
    model: row.model,
    maxOutputTokens: row.maxOutputTokens,
    temperature: Number(row.temperature),
  };
}

export async function listStageRoutes(): Promise<StageRoute[]> {
  const rows = await db.select().from(aiStageModels);
  return AI_STAGES.flatMap((stage) => {
    const row = rows.find((r) => r.stage === stage);
    return row ? [{
      stage,
      provider: row.provider as AiProvider,
      model: row.model,
      maxOutputTokens: row.maxOutputTokens,
      temperature: Number(row.temperature),
    }] : [];
  });
}

export async function priceFor(provider: AiProvider, model: string): Promise<{ input: number; output: number; effectiveFrom: string } | null> {
  const [row] = await db
    .select()
    .from(aiModelPrices)
    .where(and(
      eq(aiModelPrices.provider, provider),
      eq(aiModelPrices.model, model),
      sql`${aiModelPrices.effectiveFrom} <= CURRENT_DATE`,
    ))
    .orderBy(desc(aiModelPrices.effectiveFrom))
    .limit(1);
  if (!row) return null;
  return {
    input: Number(row.inputUsdPerMtok),
    output: Number(row.outputUsdPerMtok),
    effectiveFrom: String(row.effectiveFrom),
  };
}

async function budgetSetting(key: string, fallback: number): Promise<number> {
  const [row] = await db.select().from(platformSettingsTable).where(eq(platformSettingsTable.settingKey, key)).limit(1);
  const n = row ? Number(row.settingValue) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export interface BudgetState {
  perRunCapUsd: number;
  monthlyCapUsd: number;
  runSpentUsd: number;
  monthSpentUsd: number;
}

export async function budgetState(buildId?: string | null): Promise<BudgetState> {
  const perRunCapUsd = await budgetSetting("market_builder_default_budget_usd", 25);
  const monthlyCapUsd = await budgetSetting("market_builder_monthly_budget_usd", 150);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [runRow] = buildId
    ? await db.select({ spent: sql<string>`COALESCE(SUM(${aiCallLog.costUsd}), 0)` }).from(aiCallLog).where(eq(aiCallLog.buildId, buildId))
    : [{ spent: "0" }];
  const [monthRow] = await db.select({ spent: sql<string>`COALESCE(SUM(${aiCallLog.costUsd}), 0)` }).from(aiCallLog).where(gte(aiCallLog.createdAt, monthStart));
  return {
    perRunCapUsd,
    monthlyCapUsd,
    runSpentUsd: Number(runRow?.spent ?? 0),
    monthSpentUsd: Number(monthRow?.spent ?? 0),
  };
}

export function estimateCostUsd(system: string, user: string, maxOutputTokens: number, price: { input: number; output: number }): number {
  const inputTokens = Math.ceil((system.length + user.length) / 4);
  return (inputTokens / 1_000_000) * price.input + (maxOutputTokens / 1_000_000) * price.output;
}

export async function checkBudget(buildId: string | null | undefined, estimateUsd: number): Promise<BudgetState> {
  const state = await budgetState(buildId);
  if (state.runSpentUsd + estimateUsd > state.perRunCapUsd || state.monthSpentUsd + estimateUsd > state.monthlyCapUsd) {
    throw new AiGatewayError("budget_refused");
  }
  return state;
}

async function recordCall(input: {
  buildId?: string | null;
  stage: AiStage;
  provider: AiProvider;
  model: string;
  usage?: GatewayUsage;
  costUsd: number;
  usageMissing: boolean;
  ok: boolean;
  errorClass?: string | null;
}): Promise<void> {
  await db.insert(aiCallLog).values({
    buildId: input.buildId ?? null,
    stage: input.stage,
    provider: input.provider,
    model: input.model,
    inputTokens: input.usage?.input_tokens ?? null,
    outputTokens: input.usage?.output_tokens ?? null,
    costUsd: String(input.costUsd),
    usageMissing: input.usageMissing,
    ok: input.ok,
    errorClass: input.errorClass ?? null,
  });
  if (input.ok) {
    await trackAICost({
      sourceType: "market_builder",
      modelUsed: input.model,
      costUsd: input.costUsd,
      tokensIn: input.usage?.input_tokens ?? null,
      tokensOut: input.usage?.output_tokens ?? null,
    });
  }
}

const RETRY_DELAYS_MS = [5_000, 20_000, 80_000, 300_000, 900_000];

const realTransport: GatewayTransport = async (input) => {
  if (input.provider === "anthropic") {
    const client = new Anthropic({ apiKey: input.apiKey });
    const response = await client.messages.create({
      model: input.model,
      max_tokens: input.maxOutputTokens,
      temperature: input.temperature,
      system: input.system,
      messages: [{ role: "user", content: input.user }],
    });
    const block = response.content.find((b) => b.type === "text");
    return {
      text: block && block.type === "text" ? block.text : "",
      model: response.model,
      usage: response.usage ? { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } : undefined,
      truncated: response.stop_reason === "max_tokens",
    };
  }
  const baseURL = input.provider === "openai"
    ? "https://api.openai.com/v1"
    : input.provider === "deepseek"
      ? "https://api.deepseek.com"
      : "https://api.x.ai/v1";
  const client = new OpenAI({ apiKey: input.apiKey, baseURL });
  const response = await client.chat.completions.create({
    model: input.model,
    max_tokens: input.maxOutputTokens,
    temperature: input.temperature,
    messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
  });
  const text = response.choices?.[0]?.message?.content ?? "";
  return {
    text,
    model: response.model,
    usage: response.usage
      ? { input_tokens: response.usage.prompt_tokens, output_tokens: response.usage.completion_tokens }
      : undefined,
    truncated: response.choices?.[0]?.finish_reason === "length",
  };
};

export interface CallOptions {
  transport?: GatewayTransport;
  sleep?: (ms: number) => Promise<void>;
}

export async function callStage(request: GatewayRequest, options: CallOptions = {}): Promise<GatewayResult> {
  const route = await getStageRoute(request.stage);
  if (!route) throw new AiGatewayError("not_configured");
  const resolved = await resolveProviderKey(route.provider);
  if (!resolved) throw new AiGatewayError("not_configured");
  const price = await priceFor(route.provider, route.model);
  if (!price) throw new AiGatewayError("price_missing");
  const system = request.promptExtras ? `${request.system}\n\n${request.promptExtras}` : request.system;
  const estimate = estimateCostUsd(system, request.user, route.maxOutputTokens, price);
  await checkBudget(request.buildId, estimate);
  if (process.env.NODE_ENV === "production" && options.transport) throw new AiGatewayError("transport_refused");
  const transport = options.transport ?? testTransport ?? realTransport;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let lastClass: string | null = null;
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await transport({
        provider: route.provider,
        apiKey: resolved.key,
        model: route.model,
        system,
        user: request.user,
        maxOutputTokens: route.maxOutputTokens,
        temperature: route.temperature,
      });
      const usage = response.usage;
      const usageMissing = !usage;
      const cost = usage
        ? (usage.input_tokens / 1_000_000) * price.input + (usage.output_tokens / 1_000_000) * price.output
        : estimate;
      await recordCall({
        buildId: request.buildId,
        stage: request.stage,
        provider: route.provider,
        model: response.model ?? route.model,
        usage,
        costUsd: cost,
        usageMissing,
        ok: true,
      });
      return {
        text: response.text,
        model: response.model ?? route.model,
        provider: route.provider,
        ...(usage ? { usage } : {}),
        truncated: Boolean(response.truncated),
        usageMissing,
        costUsd: cost,
      };
    } catch (err) {
      const classified = classifyAiUpstreamError(err);
      lastClass = classified?.errorType ?? "transport";
      const retryable = classified?.errorClass === "retryable";
      if (!retryable || attempt === RETRY_DELAYS_MS.length - 1) {
        await recordCall({
          buildId: request.buildId,
          stage: request.stage,
          provider: route.provider,
          model: route.model,
          costUsd: 0,
          usageMissing: true,
          ok: false,
          errorClass: lastClass,
        });
        throw new AiGatewayError("provider_error");
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  throw new AiGatewayError("provider_error");
}
