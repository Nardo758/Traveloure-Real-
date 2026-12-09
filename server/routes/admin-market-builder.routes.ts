import { Router } from "express";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { recordAdminAudit } from "../services/admin-query.service";
import { ownerOnly } from "./admin-ai-models.routes";
import { cancelBuild, getBuild, listBuilds, raiseBuildBudget, resumeBuild, startBuild, StartBuildError } from "../services/market-builder/queue";
import { decideGate, GateError } from "../services/market-builder/gates";

const router = Router();

export async function listHandler(_req: any, res: any) {
  try { res.json({ builds: await listBuilds() }); } catch { res.status(500).json({ error: "Could not read builds" }); }
}
export async function getHandler(req: any, res: any) {
  try { const row = await getBuild(req.params.id); return row ? res.json(row) : res.status(404).json({ error: "Not found" }); }
  catch { return res.status(500).json({ error: "Could not read build" }); }
}
export async function startHandler(req: any, res: any) {
  try {
    const body = z.object({ city: z.string().trim().min(1), country: z.string().trim().min(1), timeZone: z.string().trim().min(1), budgetUsd: z.number().positive().optional() }).strict().parse(req.body);
    const build = await startBuild({ ...body, startedBy: getUserId(req) ?? null });
    await recordAdminAudit({ actorId: getUserId(req) as string, actorRole: req.staffActor?.role ?? "admin", action: "market_builder.start", resourceType: "market_build", resourceId: build.id, metadata: { city: build.city, timeZone: build.timeZone, budgetUsdCap: build.budgetUsdCap } });
    res.status(201).json({ build });
  } catch (err: any) {
    if (err instanceof StartBuildError) return res.status(400).json({ error: err.code });
    if (err?.name === "ZodError") return res.status(400).json({ error: "invalid" });
    return res.status(500).json({ error: "Could not start build" });
  }
}
async function mutation(req: any, res: any, fn: (id: string) => Promise<boolean>, action: string, body?: any) {
  try {
    const before = await getBuild(req.params.id);
    const ok = await fn(req.params.id);
    if (!ok) return res.status(409).json({ error: "not_allowed" });
    await recordAdminAudit({ actorId: getUserId(req) as string, actorRole: req.staffActor?.role ?? "admin", action, resourceType: "market_build", resourceId: req.params.id, metadata: { ...(body ?? {}), previousStatus: before?.build.status ?? null, previousBudgetUsdCap: before?.build.budgetUsdCap ?? null } });
    return res.json({ ok: true });
  } catch { return res.status(500).json({ error: "Could not update build" }); }
}
router.get("/api/admin/market-builder", isAuthenticated, listHandler);
export const cancelHandler = (req: any, res: any) => mutation(req, res, (id) => cancelBuild(id, getUserId(req)), "market_builder.cancel");
export const resumeHandler = (req: any, res: any) => mutation(req, res, resumeBuild, "market_builder.resume");
export const raiseBudgetHandler = (req: any, res: any) => {
  const cap = Number(req.body?.budgetUsdCap);
  if (!(cap > 0)) return res.status(400).json({ error: "invalid_budget" });
  return mutation(req, res, (id) => raiseBuildBudget(id, cap), "market_builder.raise_budget", { budgetUsdCap: cap });
};
router.post("/api/admin/market-builder", isAuthenticated, startHandler);
router.get("/api/admin/market-builder/:id", isAuthenticated, getHandler);
router.post("/api/admin/market-builder/:id/cancel", isAuthenticated, ownerOnly, cancelHandler);
router.post("/api/admin/market-builder/:id/resume", isAuthenticated, ownerOnly, resumeHandler);
router.post("/api/admin/market-builder/:id/raise-budget", isAuthenticated, ownerOnly, raiseBudgetHandler);
export const gateHandler = async (req: any, res: any) => {
  try {
    const decision = req.body?.decision;
    if (decision !== "approved" && decision !== "changes_requested") return res.status(400).json({ error: "invalid_decision" });
    await decideGate(req.params.id, req.params.gate, decision, getUserId(req) as string);
    await recordAdminAudit({ actorId: getUserId(req) as string, actorRole: req.staffActor?.role ?? "owner", action: "market_builder.gate", resourceType: "market_build", resourceId: req.params.id, metadata: { gate: req.params.gate, decision } });
    return res.json({ ok: true });
  } catch (err: any) {
    if (err instanceof GateError) return res.status(err.code === "not_found" ? 404 : 409).json({ error: err.code });
    return res.status(500).json({ error: "Could not decide gate" });
  }
};
router.post("/api/admin/market-builder/:id/gates/:gate", isAuthenticated, ownerOnly, gateHandler);

export default router;
