/**
 * Market Builder P2 - one provider-neutral gateway.
 *
 * Stage routing comes from ai_stage_models. Every provider call resolves its key through
 * `resolveProviderKey` (admin key first, then env). Prices come from ai_model_prices; a stage whose
 * model has no price row refuses to run under a cap. No prompt/response/key is written to the log.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../../db";
import { aiCallLog, aiModelPrices, aiStageModels, marketBuilds, platformSettingsTable } from "@shared/schema";
import { resolveProviderKey, type AiProvider } from "../ai-credentials.service";
import { trackAICost } from "../ai-cost-tracker";
import { classifyAiUpstreamError } from "../ai-upstream-errors";
import { logger } from "../../infrastructure/logger";
import { blueprintPromptSlice } from "@shared/market-blueprint";
import { anthropicAdapter } from "./anthropic";
import { openaiCompatibleAdapter } from "./openai-compatible";

export const AI_STAGES = ["research", "extract", "classify", "photo_rank", "hook_draft", "review"] as const;
export type AiStage = (typeof AI_STAGES)[number];

export type GatewayErrorCode = "not_configured" | "price_missing" | "budget_refused" | "provider_error" | "transport_refused";
export class AiGatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly retryable?: boolean;
  readonly errorClass?: string | null;
  constructor(code: GatewayErrorCode, options: { retryable?: boolean; errorClass?: string | null } = {}) {
    super(code);
    this.name = "AiGatewayError";
    this.code = code;
    this.retryable = options.retryable;
    this.errorClass = options.errorClass ?? null;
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

export function isUuid(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function budgetState(buildId?: string | null): Promise<BudgetState> {
  const platformPerRun = await budgetSetting("market_builder_default_budget_usd", 25);
  const monthlyCapUsd = await budgetSetting("market_builder_monthly_budget_usd", 150);
  const [build] = isUuid(buildId)
    ? await db.select({ cap: marketBuilds.budgetUsdCap }).from(marketBuilds).where(eq(marketBuilds.id, buildId!)).limit(1)
    : [];
  const perRunCapUsd = build ? Number(build.cap) : platformPerRun;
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
      requestId: input.buildId ?? null,
      costUsd: input.costUsd,
      tokensIn: input.usage?.input_tokens ?? null,
      tokensOut: input.usage?.output_tokens ?? null,
    });
    if (input.buildId && isUuid(input.buildId)) {
      const [spent] = await db.select({ total: sql<string>`COALESCE(SUM(${aiCallLog.costUsd}), 0)` }).from(aiCallLog).where(eq(aiCallLog.buildId, input.buildId));
      await db.update(marketBuilds).set({ spentUsd: String(spent?.total ?? 0), updatedAt: new Date() }).where(eq(marketBuilds.id, input.buildId));
    }
  }
}

const realTransport: GatewayTransport = async (input) => {
  if (input.provider === "anthropic") {
    return anthropicAdapter(input);
  }
  return openaiCompatibleAdapter({
    provider: input.provider,
    apiKey: input.apiKey,
    model: input.model,
    system: input.system,
    user: input.user,
    maxOutputTokens: input.maxOutputTokens,
    temperature: input.temperature,
  });
};

export interface CallOptions {
  transport?: GatewayTransport;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Test seam for the bookkeeping write; production uses the real insert. */
  recordCall?: (input: Parameters<typeof recordCall>[0]) => Promise<void>;
  resolveKey?: typeof resolveProviderKey;
}

const RETRY_DELAYS_MS = [5_000, 20_000, 80_000, 300_000, 900_000]; // fee-literal-ok: retry backoff in milliseconds, not a fee
const MAX_RETRY_DELAY_MS = 900_000; // fee-literal-ok: retry backoff ceiling in milliseconds, not a fee

function retryAfterMsOf(err: any): number | null {
  const headers = err?.headers;
  const read = (name: string) => typeof headers?.get === "function" ? headers.get(name) : headers?.[name];
  const msRaw = read("retry-after-ms");
  if (msRaw !== undefined && msRaw !== null && msRaw !== "") {
    const ms = Number(msRaw);
    if (Number.isFinite(ms) && ms >= 0) return Math.min(ms, MAX_RETRY_DELAY_MS);
  }
  const raw = read("retry-after");
  if (raw === undefined || raw === null || raw === "") return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds * 1_000, MAX_RETRY_DELAY_MS);
}

export async function callStage(request: GatewayRequest, options: CallOptions = {}): Promise<GatewayResult> {
  if (process.env.NODE_ENV === "production" && options.transport) throw new AiGatewayError("transport_refused");
  if (process.env.NODE_ENV === "production" && options.recordCall) throw new AiGatewayError("transport_refused");
  if (process.env.NODE_ENV === "production" && options.resolveKey) throw new AiGatewayError("transport_refused");
  const route = await getStageRoute(request.stage);
  if (!route) throw new AiGatewayError("not_configured");
  let resolved: Awaited<ReturnType<typeof resolveProviderKey>>;
  try {
    resolved = await (options.resolveKey ?? resolveProviderKey)(route.provider);
  } catch {
    throw new AiGatewayError("not_configured");
  }
  if (!resolved) throw new AiGatewayError("not_configured");
  const price = await priceFor(route.provider, route.model);
  if (!price) throw new AiGatewayError("price_missing");
  const stageSlice = blueprintPromptSlice(request.stage);
  const systemText = [request.system, stageSlice, request.promptExtras ?? ""].filter((part) => part.length > 0).join("\n\n");
  const estimate = estimateCostUsd(systemText, request.user, route.maxOutputTokens, price);
  await checkBudget(request.buildId, estimate);
  const transport = options.transport ?? testTransport ?? realTransport;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const random = options.random ?? Math.random;
  const writeCall = options.recordCall ?? recordCall;

  let response: Awaited<ReturnType<GatewayTransport>> | null = null;
  let lastClass: string | null = null;
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
    try {
      response = await transport({
        provider: route.provider,
        apiKey: resolved.key,
        model: route.model,
        system: systemText,
        user: request.user,
        maxOutputTokens: route.maxOutputTokens,
        temperature: route.temperature,
      });
      break;
    } catch (err) {
      const classified = classifyAiUpstreamError(err);
      lastClass = classified?.errorType ?? "transport";
      const retryable = classified?.errorClass === "retryable";
      if (!retryable || attempt === RETRY_DELAYS_MS.length - 1) {
        try {
          await writeCall({
            buildId: request.buildId,
            stage: request.stage,
            provider: route.provider,
            model: route.model,
            costUsd: 0,
            usageMissing: false,
            ok: false,
            errorClass: lastClass,
          });
        } catch {
          logger.error({ stage: request.stage, provider: route.provider, model: route.model }, "[ai-gateway] failed-call log insert failed");
        }
        throw new AiGatewayError("provider_error", { retryable, errorClass: lastClass });
      }
      const base = RETRY_DELAYS_MS[attempt];
      const jittered = Math.floor(random() * base);
      const retryAfter = retryAfterMsOf(err);
      await sleep(Math.min(MAX_RETRY_DELAY_MS, Math.max(jittered, retryAfter ?? 0)));
    }
  }
  if (!response) throw new AiGatewayError("provider_error", { retryable: true, errorClass: lastClass });

  const usage = response.usage;
  const usageMissing = !usage;
  const cost = usage
    ? (usage.input_tokens / 1_000_000) * price.input + (usage.output_tokens / 1_000_000) * price.output
    : estimate;
  try {
    await writeCall({
      buildId: request.buildId,
      stage: request.stage,
      provider: route.provider,
      model: response.model ?? route.model,
      usage,
      costUsd: cost,
      usageMissing,
      ok: true,
    });
  } catch {
    // A successful provider call is never re-called or turned into a failure because bookkeeping
    // failed. The log line carries no prompt, response, key or provider message.
    logger.error(
      { stage: request.stage, provider: route.provider, model: response.model ?? route.model, costUsd: cost },
      "[ai-gateway] call log insert failed after a successful provider call",
    );
  }
  return {
    text: response.text,
    model: response.model ?? route.model,
    provider: route.provider,
    ...(usage ? { usage } : {}),
    truncated: Boolean(response.truncated),
    usageMissing,
    costUsd: cost,
  };
}
