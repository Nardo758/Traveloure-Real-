/**
 * Market Builder P2: stage routing and owner-entered model prices.
 * Reads are admin; writes are owner-only. No provider call is made from these routes.
 */
import { Router } from "express";
import { z } from "zod";
import { isOwnerRole } from "@shared/roles";
import { and, desc, eq } from "drizzle-orm";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { recordAdminAudit } from "../services/admin-query.service";
import { db } from "../db";
import { aiModelPrices, aiStageModels } from "@shared/schema";
import { AI_STAGES, budgetState, listStageRoutes } from "../services/ai-gateway";
import { listKeyStatus } from "../services/ai-credentials.service";

const router = Router();

export function ownerOnly(req: any, res: any, next: any) {
  if (!isOwnerRole(req.staffActor?.role)) return res.status(403).json({ error: "Owner access required" });
  return next();
}

router.get("/api/admin/ai-models", isAuthenticated, async (_req, res) => {
  try {
    const [stages, prices, budget, keys] = await Promise.all([
      listStageRoutes(),
      db.select().from(aiModelPrices).orderBy(desc(aiModelPrices.effectiveFrom)),
      budgetState(),
      listKeyStatus(),
    ]);
    const providersWithKey = Array.from(new Set(keys.providers.filter((p) => p.source !== "none").map((p) => p.provider)));
    res.json({ stages, prices, budget, providersWithKey });
  } catch {
    res.status(500).json({ error: "Could not read model routing" });
  }
});

const stageBody = z.object({
  provider: z.enum(["anthropic", "openai", "deepseek", "xai"]),
  model: z.string().trim().min(1).max(200),
  maxOutputTokens: z.number().int().min(1).max(100_000),
  temperature: z.number().min(0).max(2),
}).strict();

export async function putStageHandler(req: any, res: any) {
  const stage = String(req.params.stage);
  if (!(AI_STAGES as readonly string[]).includes(stage)) return res.status(400).json({ error: "Unknown stage" });
  const parsed = stageBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid stage route" });
  if (parsed.data.provider === "anthropic" && parsed.data.temperature > 1) {
    return res.status(400).json({ error: "Anthropic temperature must be at most 1" });
  }
  try {
    const [previous] = await db.select().from(aiStageModels).where(eq(aiStageModels.stage, stage)).limit(1);
    await db.insert(aiStageModels).values({
      stage,
      provider: parsed.data.provider,
      model: parsed.data.model,
      maxOutputTokens: parsed.data.maxOutputTokens,
      temperature: String(parsed.data.temperature),
      updatedBy: getUserId(req) ?? null,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: aiStageModels.stage,
      set: {
        provider: parsed.data.provider,
        model: parsed.data.model,
        maxOutputTokens: parsed.data.maxOutputTokens,
        temperature: String(parsed.data.temperature),
        updatedBy: getUserId(req) ?? null,
        updatedAt: new Date(),
      },
    });
    await recordAdminAudit({
      actorId: getUserId(req)!,
      actorRole: req.staffActor?.role ?? "owner",
      action: "ai_model.stage_set",
      resourceType: "ai_stage_model",
      resourceId: stage,
      metadata: {
        provider: parsed.data.provider,
        model: parsed.data.model,
        maxOutputTokens: parsed.data.maxOutputTokens,
        temperature: parsed.data.temperature,
        previous: previous ? {
          provider: previous.provider,
          model: previous.model,
          maxOutputTokens: previous.maxOutputTokens,
          temperature: Number(previous.temperature),
        } : null,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get?.("user-agent") ?? null,
    });
    res.json({ ok: true, stage });
  } catch {
    res.status(500).json({ error: "Could not save the stage route" });
  }
}

router.put("/api/admin/ai-models/:stage", isAuthenticated, ownerOnly, putStageHandler);

router.get("/api/admin/ai-model-prices", isAuthenticated, async (_req, res) => {
  try {
    res.json({ prices: await db.select().from(aiModelPrices).orderBy(desc(aiModelPrices.effectiveFrom)) });
  } catch {
    res.status(500).json({ error: "Could not read prices" });
  }
});

const priceBody = z.object({
  provider: z.enum(["anthropic", "openai", "deepseek", "xai"]),
  model: z.string().trim().min(1).max(200),
  inputUsdPerMtok: z.number().positive(),
  outputUsdPerMtok: z.number().positive(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict();

export async function putPriceHandler(req: any, res: any) {
  const parsed = priceBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid price" });
  try {
    const [previous] = await db.select().from(aiModelPrices).where(and(
      eq(aiModelPrices.provider, parsed.data.provider),
      eq(aiModelPrices.model, parsed.data.model),
      eq(aiModelPrices.effectiveFrom, parsed.data.effectiveFrom),
    )).limit(1);
    await db.insert(aiModelPrices).values({
      provider: parsed.data.provider,
      model: parsed.data.model,
      inputUsdPerMtok: String(parsed.data.inputUsdPerMtok),
      outputUsdPerMtok: String(parsed.data.outputUsdPerMtok),
      effectiveFrom: parsed.data.effectiveFrom,
      enteredBy: getUserId(req) ?? null,
    }).onConflictDoUpdate({
      target: [aiModelPrices.provider, aiModelPrices.model, aiModelPrices.effectiveFrom],
      set: {
        inputUsdPerMtok: String(parsed.data.inputUsdPerMtok),
        outputUsdPerMtok: String(parsed.data.outputUsdPerMtok),
        enteredBy: getUserId(req) ?? null,
      },
    });
    await recordAdminAudit({
      actorId: getUserId(req)!,
      actorRole: req.staffActor?.role ?? "owner",
      action: "ai_model.price_set",
      resourceType: "ai_model_price",
      resourceId: `${parsed.data.provider}:${parsed.data.model}:${parsed.data.effectiveFrom}`,
      metadata: {
        provider: parsed.data.provider,
        model: parsed.data.model,
        effectiveFrom: parsed.data.effectiveFrom,
        inputUsdPerMtok: parsed.data.inputUsdPerMtok,
        outputUsdPerMtok: parsed.data.outputUsdPerMtok,
        previous: previous ? {
          inputUsdPerMtok: Number(previous.inputUsdPerMtok),
          outputUsdPerMtok: Number(previous.outputUsdPerMtok),
        } : null,
      },
      ipAddress: req.ip ?? null,
      userAgent: req.get?.("user-agent") ?? null,
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Could not save the price" });
  }
}

router.put("/api/admin/ai-model-prices", isAuthenticated, ownerOnly, putPriceHandler);

export default router;
