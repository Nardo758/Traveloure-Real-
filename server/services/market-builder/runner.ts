/**
 * Market Builder P4 runner: claim one durable step, run its registered stage outside the claim
 * transaction, then complete or release it. No gate verdicts are decided here.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { marketBuildSteps, marketBuilds } from "@shared/schema";
import { MARKET_BUILD_INLINE_SLEEP_MAX_MS } from "@shared/market-builder";
import { callStage, AiGatewayError, type CallOptions } from "../ai-gateway";
import { claimNextStep, completeStep, deadStep, extendStepLease, failStep, pauseForBudget, retryStepLater } from "./queue";
import { logger } from "../../infrastructure/logger";
import { getStage } from "./stages";
import "./stages-market";
import { defaultStageAdapters } from "./default-adapters";
import type { StageAdapters } from "./stages";

export class RetryLaterError extends Error {
  constructor(public delayMs: number) {
    super("retry_later");
    this.name = "RetryLaterError";
  }
}

export async function runOneStep(now: Date = new Date(), buildId?: string, deps: { now?: () => Date; gateway?: typeof callStage; adapters?: Partial<StageAdapters> } = {}): Promise<{ ran: boolean; stepId?: string; result?: "done" | "retry" | "dead" | "paused" }> {
  const clockNow = deps.now ? deps.now() : now;
  const step = await claimNextStep(clockNow, buildId);
  if (!step) return { ran: false };
  await db.update(marketBuilds).set({ status: "running", currentStage: step.stage, updatedAt: clockNow })
    .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
  await extendStepLease(step.id, clockNow);
  const handler = getStage(step.stage);
  if (!handler) {
    const result = await failStep(step.id, "stage_unregistered");
    return { ran: true, stepId: step.id, result };
  }
  try {
    const [build] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, step.buildId)).limit(1);
    if (!build) throw new Error("build_missing");
    const adapters: StageAdapters = {
      geo: { ...defaultStageAdapters.geo, ...(deps.adapters?.geo ?? {}) },
      research: { ...defaultStageAdapters.research, ...(deps.adapters?.research ?? {}) },
      fetch: { ...defaultStageAdapters.fetch, ...(deps.adapters?.fetch ?? {}) },
      extract: { ...defaultStageAdapters.extract, ...(deps.adapters?.extract ?? {}) },
      photo: { ...defaultStageAdapters.photo, ...(deps.adapters?.photo ?? {}) },
    };
    const artifacts = await handler.run(build, step.chunkKey, { stepId: step.id, now: deps.now ?? (() => new Date()), gateway: deps.gateway ?? callStage, adapters });
    const [fresh] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, step.buildId)).limit(1);
    if (fresh && fresh.status === "cancelled") {
      await db.update(marketBuildSteps).set({ status: "dead", leaseUntil: null, updatedAt: new Date() }).where(eq(marketBuildSteps.id, step.id));
      return { ran: true, stepId: step.id, result: "dead" };
    }
    if (fresh && (fresh.status === "paused_budget" || fresh.status === "paused_error")) {
      await db.update(marketBuildSteps)
        .set({ status: "pending", attempts: sql`GREATEST(${marketBuildSteps.attempts} - 1, 0)`, leaseUntil: null, updatedAt: new Date() })
        .where(eq(marketBuildSteps.id, step.id));
      return { ran: true, stepId: step.id, result: "retry" };
    }
    await completeStep(step.id, artifacts);
    return { ran: true, stepId: step.id, result: "done" };
  } catch (err: any) {
    if (err instanceof RetryLaterError) {
      await retryStepLater(step.id, err.delayMs);
      return { ran: true, stepId: step.id, result: "retry" };
    }
    if (err instanceof AiGatewayError) {
      if (err.code === "budget_refused") {
        await pauseForBudget(step.id);
        return { ran: true, stepId: step.id, result: "paused" };
      }
      if (err.code === "provider_error" && err.retryable === true) {
        await retryStepLater(step.id, 15 * 60_000, err.errorClass ?? "provider_error");
        return { ran: true, stepId: step.id, result: "retry" };
      }
      await deadStep(step.id, err.errorClass ?? err.code);
      return { ran: true, stepId: step.id, result: "dead" };
    }
    const result = await failStep(step.id, err?.code ?? "stage_failed");
    logger.error({ err: err?.message, code: err?.code, stepId: step.id, stage: step.stage }, "[market-builder] step failed");
    return { ran: true, stepId: step.id, result };
  }
}

/** The only AI call seam for builder stages. Always requires a buildId. */
export async function callBuilderStage(
  build: { id: string },
  stepId: string,
  request: Parameters<typeof callStage>[0],
  options: CallOptions = {},
): Promise<Awaited<ReturnType<typeof callStage>>> {
  await extendStepLease(stepId);
  return callStage({ ...request, buildId: build.id }, {
    ...options,
    sleep: async (ms) => {
      if (ms > MARKET_BUILD_INLINE_SLEEP_MAX_MS) throw new RetryLaterError(ms);
      if (options.sleep) await options.sleep(ms);
      else await new Promise((resolve) => setTimeout(resolve, ms));
    },
  });
}

/** Mark a step's last error without consuming an attempt (used by an outer runner). */
export async function noteStepError(stepId: string, errorClass: string): Promise<void> {
  await db.update(marketBuildSteps).set({ lastErrorClass: errorClass, updatedAt: new Date() }).where(eq(marketBuildSteps.id, stepId));
}
