/**
 * Market Builder P4 durable queue. One claim statement under a global advisory xact lock; a step
 * lease is 10 minutes. At most one running step per build, and at most one running AI stage
 * system-wide (the stage `noop` is the only registered non-AI stage).
 */
import { and, asc, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  marketBuildArtifacts,
  marketBuildGates,
  marketBuildSteps,
  marketBuilds,
  marketProfiles,
  aiCallLog,
  type MarketBuild,
  type MarketBuildStep,
} from "@shared/schema";
import {
  ACTIVE_BUILD_STATUSES,
  MARKET_BUILD_DEFAULT_BUDGET_USD,
  MARKET_BUILD_MAX_ATTEMPTS,
  MARKET_BUILD_STEP_LEASE_MS,
  slugifyMarket,
} from "@shared/market-builder";
export { slugifyMarket } from "@shared/market-builder";
import { withAdvisoryXactLock } from "../../utils/advisory-lock";
import { MARKET_BLUEPRINT_VERSION, marketBlueprintHash } from "@shared/market-blueprint";
import { getStage } from "./stages";
import { insertArtifact } from "./artifact-store";
import { invalidateMarketViewCaches } from "../location-view.service";

const CLAIM_LOCK = "traveloure:market-builder:claim";
const AI_STAGES = new Set(["extract", "research", "classify", "photo_rank", "hook_draft", "review"]);

export function isAiStage(stage: string): boolean {
  return AI_STAGES.has(stage);
}


export async function defaultBudgetCap(): Promise<number> {
  const [row] = await db.execute(sql`SELECT setting_value FROM platform_settings WHERE setting_key = 'market_builder_default_budget_usd' LIMIT 1`)
    .then((r: any) => (r.rows ?? r));
  const n = Number((row as any)?.setting_value);
  return Number.isFinite(n) && n > 0 ? n : MARKET_BUILD_DEFAULT_BUDGET_USD;
}

export async function claimNextStep(now: Date = new Date(), buildId?: string): Promise<MarketBuildStep | null> {
  return withAdvisoryXactLock(CLAIM_LOCK, async () => {
    const lease = new Date(now.getTime() + MARKET_BUILD_STEP_LEASE_MS);
    const exhausted = await db.update(marketBuildSteps)
      .set({ status: "dead", leaseUntil: null, updatedAt: now })
      .where(and(
        buildId ? eq(marketBuildSteps.buildId, buildId) : undefined,
        gte(marketBuildSteps.attempts, MARKET_BUILD_MAX_ATTEMPTS),
        or(
          inArray(marketBuildSteps.status, ["pending", "failed"]),
          and(eq(marketBuildSteps.status, "running"), lt(marketBuildSteps.leaseUntil, now)),
        ),
      ))
      .returning({ buildId: marketBuildSteps.buildId });
    if (exhausted.length > 0) {
      await db.update(marketBuilds).set({ status: "paused_error", lastErrorClass: "attempts_exhausted", updatedAt: now })
        .where(and(inArray(marketBuilds.id, exhausted.map((row) => row.buildId)), inArray(marketBuilds.status, ["queued", "running"])));
    }
    await db.update(marketBuildSteps)
      .set({ status: "failed", retryAfter: new Date(0), leaseUntil: null, updatedAt: now })
      .where(and(buildId ? eq(marketBuildSteps.buildId, buildId) : undefined, eq(marketBuildSteps.status, "running"), lt(marketBuildSteps.leaseUntil, now)));
    const result: any = await db.execute(sql`
      WITH candidate AS (
        SELECT s.id
        FROM market_build_steps s
        JOIN market_builds b ON b.id = s.build_id
        WHERE b.status IN ('queued', 'running')
          ${buildId ? sql`AND s.build_id = ${buildId}` : sql``}
          AND (
            (s.status IN ('pending', 'failed') AND (s.retry_after IS NULL OR s.retry_after <= ${now}))
            OR (s.status = 'running' AND s.lease_until IS NOT NULL AND s.lease_until < ${now})
          )
          AND NOT EXISTS (
            SELECT 1 FROM market_build_steps running
            WHERE running.build_id = s.build_id AND running.status = 'running'
              AND running.lease_until > ${now} AND running.id <> s.id
          )
          AND (
            s.stage = 'noop'
            OR NOT EXISTS (
              SELECT 1 FROM market_build_steps ai
              JOIN market_builds ab ON ab.id = ai.build_id
              WHERE ai.status = 'running' AND ai.lease_until > ${now}
                AND ai.stage IN ('extract', 'research', 'classify', 'photo_rank', 'hook_draft', 'review')
                AND ab.id <> b.id
            )
          )
        ORDER BY s.created_at ASC
        LIMIT 1
        FOR UPDATE OF s SKIP LOCKED
      )
      UPDATE market_build_steps s
      SET status = 'running', attempts = s.attempts + 1, lease_until = ${lease}, updated_at = ${now}
      FROM candidate c
      WHERE s.id = c.id
      RETURNING s.*
    `);
    const rows: any[] = Array.isArray(result) ? result : (result.rows ?? []);
    const row = rows[0];
    if (!row) return null;
    return {
      ...row,
      buildId: row.buildId ?? row.build_id,
      chunkKey: row.chunkKey ?? row.chunk_key,
      leaseUntil: row.leaseUntil ?? row.lease_until,
      retryAfter: row.retryAfter ?? row.retry_after,
      lastErrorClass: row.lastErrorClass ?? row.last_error_class,
      createdAt: row.createdAt ?? row.created_at,
      updatedAt: row.updatedAt ?? row.updated_at,
    } as MarketBuildStep;
  });
}

export async function extendStepLease(stepId: string, now: Date = new Date()): Promise<void> {
  await db.update(marketBuildSteps)
    .set({ leaseUntil: new Date(now.getTime() + MARKET_BUILD_STEP_LEASE_MS), updatedAt: now })
    .where(and(eq(marketBuildSteps.id, stepId), eq(marketBuildSteps.status, "running")));
}

export async function completeStep(stepId: string, artifacts: Array<{ chunkKey: string; subjectKey?: string; data: Record<string, unknown>; authoredBy: string }>): Promise<void> {
  await db.transaction(async (tx) => {
    const [step] = await tx.update(marketBuildSteps)
      .set({ status: "done", leaseUntil: null, retryAfter: null, updatedAt: new Date() })
      .where(and(eq(marketBuildSteps.id, stepId), eq(marketBuildSteps.status, "running")))
      .returning();
    if (!step) return;
    for (const artifact of artifacts) {
      // One step may write several artifacts only if each has a distinct chunk_key for
      // (build, stage, version); see the P5 design note in REPORT-P4-FINISH.md.
      await insertArtifact(tx, {
        buildId: step.buildId,
        stage: step.stage,
        chunkKey: artifact.chunkKey,
        subjectKey: artifact.subjectKey ?? "",
        data: artifact.data,
        authoredBy: artifact.authoredBy,
      });
    }
    const remaining = await tx.select({ id: marketBuildSteps.id }).from(marketBuildSteps)
      .where(and(eq(marketBuildSteps.buildId, step.buildId), inArray(marketBuildSteps.status, ["pending", "running", "failed"])));
    if (remaining.length === 0) {
      const changed = await tx.update(marketBuilds).set({ status: "awaiting_gate", currentStage: step.stage, updatedAt: new Date() })
        .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])))
        .returning({ id: marketBuilds.id });
      if (changed.length > 0) await tx.insert(marketBuildGates).values({ buildId: step.buildId, gate: "G4" }).onConflictDoNothing();
    }
  });
}

export async function failStep(stepId: string, errorClass: string, retryAfter?: Date): Promise<"retry" | "dead"> {
  const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, stepId)).limit(1);
  if (!step) return "retry";
  if (step.attempts >= MARKET_BUILD_MAX_ATTEMPTS) {
    await db.update(marketBuildSteps)
      .set({ status: "dead", lastErrorClass: errorClass, leaseUntil: null, updatedAt: new Date() })
      .where(eq(marketBuildSteps.id, stepId));
    await db.update(marketBuilds)
      .set({ status: "paused_error", lastErrorClass: errorClass, updatedAt: new Date() })
      .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
    return "dead";
  }
  await db.update(marketBuildSteps)
    .set({ status: "failed", lastErrorClass: errorClass, retryAfter: retryAfter ?? new Date(0), leaseUntil: null, updatedAt: new Date() })
    .where(eq(marketBuildSteps.id, stepId));
  await db.update(marketBuilds).set({ status: "running", lastErrorClass: errorClass, updatedAt: new Date() })
    .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
  return "retry";
}

/** Budget refusal: undo the claim attempt, return the step to pending, pause the build. */
export async function pauseForBudget(stepId: string): Promise<void> {
  const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, stepId)).limit(1);
  if (!step) return;
  await db.transaction(async (tx) => {
    await tx.update(marketBuildSteps)
      .set({ status: "pending", attempts: sql`GREATEST(${marketBuildSteps.attempts} - 1, 0)`, leaseUntil: null, retryAfter: null, updatedAt: new Date() })
      .where(and(eq(marketBuildSteps.id, stepId), eq(marketBuildSteps.status, "running")));
    await tx.update(marketBuilds)
      .set({ status: "paused_budget", updatedAt: new Date() })
      .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
  });
}

/** Non-retryable failure: dead at once, pause the build. */
export async function deadStep(stepId: string, errorClass: string): Promise<void> {
  const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, stepId)).limit(1);
  if (!step) return;
  await db.transaction(async (tx) => {
    await tx.update(marketBuildSteps).set({ status: "dead", lastErrorClass: errorClass, leaseUntil: null, updatedAt: new Date() }).where(eq(marketBuildSteps.id, stepId));
    await tx.update(marketBuilds).set({ status: "paused_error", lastErrorClass: errorClass, updatedAt: new Date() })
      .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
  });
}

export async function retryStepLater(stepId: string, delayMs: number, errorClass = "retry_later"): Promise<void> {
  const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, stepId)).limit(1);
  if (!step) return;
  if (step.attempts >= MARKET_BUILD_MAX_ATTEMPTS) {
    await deadStep(stepId, errorClass);
    return;
  }
  await db.update(marketBuildSteps)
    .set({ status: "failed", lastErrorClass: errorClass, retryAfter: new Date(Date.now() + Math.max(0, delayMs)), leaseUntil: null, updatedAt: new Date() })
    .where(eq(marketBuildSteps.id, stepId));
  await db.update(marketBuilds).set({ status: "running", lastErrorClass: null, updatedAt: new Date() })
    .where(and(eq(marketBuilds.id, step.buildId), inArray(marketBuilds.status, ["queued", "running"])));
}

export interface StartBuildInput {
  city: string;
  country: string;
  timeZone: string;
  budgetUsd?: number;
  startedBy: string | null;
}

export class StartBuildError extends Error {
  constructor(public code: "invalid" | "zone_mismatch" | "active_exists" | "profile_conflict" | "no_stages_registered") {
    super(code);
    this.name = "StartBuildError";
  }
}

function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export async function startBuild(input: StartBuildInput): Promise<MarketBuild> {
  const city = input.city.trim();
  const country = input.country.trim();
  const timeZone = input.timeZone.trim();
  if (!city || !country || !validZone(timeZone)) throw new StartBuildError("invalid");
  const budget = input.budgetUsd ?? (await defaultBudgetCap());
  if (!(budget > 0)) throw new StartBuildError("invalid");
  const slug = slugifyMarket(city);
  const [profile] = await db.select().from(marketProfiles).where(eq(marketProfiles.marketSlug, slug)).limit(1);
  if (profile && profile.timeZone !== timeZone) throw new StartBuildError("zone_mismatch");
  if (!getStage("noop")) throw new StartBuildError("no_stages_registered");

  try {
    const build = await db.transaction(async (tx) => {
      if (!profile) {
        await tx.insert(marketProfiles).values({
          marketSlug: slug,
          city,
          country,
          timeZone,
          status: "building",
          createdBy: input.startedBy,
        });
      }
      const [active] = await tx.select({ id: marketBuilds.id }).from(marketBuilds)
        .where(and(eq(marketBuilds.marketSlug, slug), inArray(marketBuilds.status, [...ACTIVE_BUILD_STATUSES])))
        .limit(1);
      if (active) throw new StartBuildError("active_exists");
      const [build] = await tx.insert(marketBuilds).values({
        marketSlug: slug,
        city,
        country,
        timeZone,
        blueprintVersion: MARKET_BLUEPRINT_VERSION,
        blueprintHash: marketBlueprintHash(),
        budgetUsdCap: String(budget),
        status: "queued",
        startedBy: input.startedBy,
        startedAt: new Date(),
      }).returning();
      const stage = getStage("noop")!;
      const chunks = await stage.plan(build);
      if (chunks.length > 0) {
        await tx.insert(marketBuildSteps).values(chunks.map((chunkKey) => ({
          buildId: build.id,
          stage: "noop",
          chunkKey,
          status: "pending",
        })));
      }
      return build;
    });
    invalidateMarketViewCaches(city);
    return build;
  } catch (err: any) {
    if (err instanceof StartBuildError) throw err;
    if (String(err?.code) === "23505" || /unique/i.test(String(err?.message))) throw new StartBuildError("active_exists");
    throw err;
  }
}

export async function listBuilds(): Promise<MarketBuild[]> {
  return db.select().from(marketBuilds).orderBy(desc(marketBuilds.createdAt));
}

export async function getBuild(id: string): Promise<{
  build: MarketBuild;
  steps: MarketBuildStep[];
  artifacts: any[];
  gates: any[];
} | null> {
  const [build] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, id)).limit(1);
  if (!build) return null;
  const [steps, artifacts, gates] = await Promise.all([
    db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, id)).orderBy(asc(marketBuildSteps.createdAt)),
    db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, id)),
    db.select().from(marketBuildGates).where(eq(marketBuildGates.buildId, id)),
  ]);
  return { build, steps, artifacts, gates };
}

export async function cancelBuild(id: string, actorId: string | null): Promise<boolean> {
  const rows = await db.update(marketBuilds)
    .set({ status: "cancelled", cancelledBy: actorId, updatedAt: new Date(), finishedAt: new Date() })
    .where(and(eq(marketBuilds.id, id), inArray(marketBuilds.status, [...ACTIVE_BUILD_STATUSES])))
    .returning({ id: marketBuilds.id });
  if (rows.length === 0) return false;
  await db.update(marketBuildSteps).set({ status: "dead", leaseUntil: null, updatedAt: new Date() })
    .where(and(eq(marketBuildSteps.buildId, id), inArray(marketBuildSteps.status, ["pending", "running", "failed"])));
  return true;
}

export async function resumeBuild(id: string): Promise<boolean> {
  const [build] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, id)).limit(1);
  if (!build || !["paused_budget", "paused_error"].includes(build.status)) return false;
  await db.transaction(async (tx) => {
    await tx.update(marketBuildSteps)
      .set({ status: "pending", attempts: 0, leaseUntil: null, retryAfter: null, lastErrorClass: null, updatedAt: new Date() })
      .where(and(eq(marketBuildSteps.buildId, id), inArray(marketBuildSteps.status, ["failed", "dead"])));
    await tx.update(marketBuilds).set({ status: "queued", lastErrorClass: null, updatedAt: new Date() }).where(eq(marketBuilds.id, id));
  });
  return true;
}

export async function raiseBuildBudget(id: string, capUsd: number): Promise<boolean> {
  const [build] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, id)).limit(1);
  if (!build) return false;
  const [spent] = await db.select({ total: sql<string>`COALESCE(SUM(${aiCallLog.costUsd}), 0)` }).from(aiCallLog).where(eq(aiCallLog.buildId, id));
  const spentUsd = Number(spent?.total ?? 0);
  await db.update(marketBuilds).set({ spentUsd: String(spentUsd), updatedAt: new Date() }).where(eq(marketBuilds.id, id));
  if (!(capUsd > 0) || capUsd <= spentUsd || capUsd <= Number(build.budgetUsdCap)) return false;
  await db.update(marketBuilds).set({ budgetUsdCap: String(capUsd), updatedAt: new Date() }).where(eq(marketBuilds.id, id));
  return true;
}
