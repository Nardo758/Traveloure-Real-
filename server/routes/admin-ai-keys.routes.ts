/**
 * Market Builder P1: owner-only provider credential routes. All keys are write-only; GET returns
 * status/last4 only. Request bodies are never logged (logger ignores this path as well).
 */
import { Router } from "express";
import { z } from "zod";
import { isOwnerRole } from "@shared/roles";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { recordAdminAudit } from "../services/admin-query.service";
import {
  MasterKeyUnavailableError,
  isAiProvider,
  listKeyStatus,
  markTestResult,
  masterKeyConfigured,
  masterKeyVersion,
  resolveProviderKey,
  revokeKey,
  setKey,
  testProviderConnection,
} from "../services/ai-credentials.service";

const router = Router();

function actorRole(req: any): string {
  return req.staffActor?.role ?? "unknown";
}

function ownerOnly(req: any, res: any, next: any) {
  if (!isOwnerRole(req.staffActor?.role)) {
    return res.status(403).json({ error: "Owner access required", code: "owner_only" });
  }
  return next();
}

async function audit(req: any, action: string, resourceId: string, provider: string, metadata: Record<string, unknown> = {}) {
  await recordAdminAudit({
    actorId: getUserId(req)!,
    actorRole: actorRole(req),
    action,
    resourceType: "ai_provider_credential",
    resourceId,
    metadata: { provider, masterKeyVersion: masterKeyVersion(), ...metadata },
    ipAddress: req.ip ?? null,
    userAgent: req.get?.("user-agent") ?? null,
  });
}

router.get("/api/admin/ai-keys", isAuthenticated, ownerOnly, async (_req, res) => {
  try {
    res.json(await listKeyStatus());
  } catch {
    res.status(500).json({ error: "Could not read key status" });
  }
});

const keyBody = z.object({ apiKey: z.string().min(8).max(4096) }).strict();

export async function putProviderKeyHandler(req: any, res: any) {
  const provider = String(req.params.provider);
  if (!isAiProvider(provider)) return res.status(400).json({ error: "Unknown provider" });
  const parsed = keyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "A key is required" });
  if (!masterKeyConfigured()) {
    return res.status(503).json({ error: "Admin-managed keys are disabled until AI_KEYS_MASTER_KEY is configured", code: "master_key_missing" });
  }
  try {
    const before = await listKeyStatus();
    const action = before.providers.find((p) => p.provider === provider)?.source === "admin" ? "ai_key.rotate" : "ai_key.set";
    const result = await setKey(provider, parsed.data.apiKey, getUserId(req) ?? null);
    await audit(req, action, provider, provider);
    res.json({ ok: true, provider, last4: result.last4, masterKeyVersion: result.masterKeyVersion });
  } catch (err) {
    if (err instanceof MasterKeyUnavailableError) {
      return res.status(503).json({ error: "Admin-managed keys are disabled until AI_KEYS_MASTER_KEY is configured", code: "master_key_missing" });
    }
    res.status(500).json({ error: "ai_key_failed" });
  }
}

router.put("/api/admin/ai-keys/:provider", isAuthenticated, ownerOnly, putProviderKeyHandler);

export async function postTestProviderHandler(
  req: any,
  res: any,
  resolve: typeof resolveProviderKey = resolveProviderKey,
) {
  const provider = String(req.params.provider);
  if (!isAiProvider(provider)) return res.status(400).json({ error: "Unknown provider" });
  try {
    const provided = typeof req.body?.apiKey === "string" && req.body.apiKey.length > 0 ? req.body.apiKey : null;
    const resolved = provided ? { key: provided, source: "admin" as const } : await resolve(provider);
    if (!resolved) return res.status(400).json({ error: "No key is configured for this provider" });
    const result = await testProviderConnection(provider, resolved.key);
    if (!provided) await markTestResult(provider, result.ok, result.ok ? null : result.errorClass);
    await audit(req, "ai_key.test", provider, provider, { ok: result.ok, errorClass: result.errorClass });
    res.json({ provider, ok: result.ok, errorClass: result.errorClass, message: result.message });
  } catch {
    res.status(500).json({ error: "ai_key_failed" });
  }
}

router.post("/api/admin/ai-keys/:provider/test", isAuthenticated, ownerOnly, (req, res) => postTestProviderHandler(req, res));

export async function deleteProviderKeyHandler(req: any, res: any) {
  const provider = String(req.params.provider);
  if (!isAiProvider(provider)) return res.status(400).json({ error: "Unknown provider" });
  try {
    const revoked = await revokeKey(provider);
    if (!revoked) return res.status(404).json({ error: "No active key for this provider" });
    await audit(req, "ai_key.revoke", provider, provider);
    res.json({ ok: true, provider });
  } catch {
    res.status(500).json({ error: "ai_key_failed" });
  }
}

router.delete("/api/admin/ai-keys/:provider", isAuthenticated, ownerOnly, deleteProviderKeyHandler);

export default router;
