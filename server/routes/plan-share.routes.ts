/**
 * Shareable plan link: OWNER rails (design section 5.1, ledger `2026-12-08-plan-share-rsvp`).
 *
 *   GET    /api/trips/:tripId/share-link          state: active, createdAt, expiresAt, rsvpClosed, url
 *   POST   /api/trips/:tripId/share-link          turn on; idempotent (201 only when a new row is minted)
 *   POST   /api/trips/:tripId/share-link/reset    revoke the live link and mint a new one in one transaction
 *   DELETE /api/trips/:tripId/share-link          turn off (revoke); idempotent
 *   PATCH  /api/trips/:tripId/share-link          `{ rsvpClosed: boolean }`, `.strict()`
 *
 * Every route is `isAuthenticated`, then `authorizeTripOwnerTier` BEFORE any row read, and the acting
 * user is always the session (section 14). A foreign plan answers the SAME 404 as a missing plan: the
 * owner-tier helper's 403 is deliberately flattened, so the rail never confirms a plan exists.
 * Every response is no-store, and no handler logs a token.
 */
import { Router } from "express";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { authorizeTripOwnerTier } from "../utils/trip-logistics-auth";
import { logger } from "../infrastructure/logger";
import { planShareProbeRateLimiter, planShareReadRateLimiter } from "../infrastructure/rate-limiter";
import {
  PlanShareRefusal,
  buildPublicPlanSharePayload,
  disableLink,
  enableLink,
  getLinkState,
  resetLink,
  setRsvpClosed,
} from "../services/plan-share.service";

const router = Router();

function noStore(res: any): void {
  res.setHeader("Cache-Control", "no-store");
}

function refuse(res: any, err: unknown, what: string) {
  if (err instanceof PlanShareRefusal) {
    return res.status(err.status).json({ error: err.status === 404 ? "Not found" : err.message });
  }
  // Never the message: a constraint error can echo a value (and the body may carry a token).
  logger.error(`[plan-share] ${what} failed: ${(err as any)?.code ?? "unknown"}`);
  return res.status(500).json({ error: "Something went wrong. Please try again." });
}

/**
 * The owner tier, before any row read. 401 stays 401 for an unauthenticated caller; every other
 * refusal (including a plan that does not exist) becomes the same 404 body.
 */
async function ownerTier(req: any, res: any): Promise<string | null> {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Not authenticated" });
    return null;
  }
  const gate = await authorizeTripOwnerTier(String(req.params.tripId), userId, `${req.method} ${req.path}`);
  if (gate) {
    res.status(gate.status === 401 ? 401 : 404).json({ error: gate.status === 401 ? "Not authenticated" : "Not found" });
    return null;
  }
  return userId;
}

/** Enable, reset and delete carry no body, but a body with an unknown key is still refused (`.strict()`). */
const emptyBody = z.object({}).strict();
const rsvpClosedBody = z.object({ rsvpClosed: z.boolean() }).strict();

router.get("/api/trips/:tripId/share-link", isAuthenticated, async (req, res) => {
  noStore(res);
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json(await getLinkState(String(req.params.tripId), userId));
  } catch (err) {
    refuse(res, err, "state");
  }
});

router.post("/api/trips/:tripId/share-link", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = emptyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    const { state, created } = await enableLink(String(req.params.tripId), userId);
    res.status(created ? 201 : 200).json(state);
  } catch (err) {
    refuse(res, err, "enable");
  }
});

router.post("/api/trips/:tripId/share-link/reset", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = emptyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    const { state } = await resetLink(String(req.params.tripId), userId);
    res.status(201).json(state);
  } catch (err) {
    refuse(res, err, "reset");
  }
});

router.delete("/api/trips/:tripId/share-link", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = emptyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json(await disableLink(String(req.params.tripId), userId));
  } catch (err) {
    refuse(res, err, "disable");
  }
});

router.patch("/api/trips/:tripId/share-link", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = rsvpClosedBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    const { state } = await setRsvpClosed(String(req.params.tripId), userId, parsed.data.rsvpClosed);
    res.json(state);
  } catch (err) {
    refuse(res, err, "rsvp-closed");
  }
});

/**
 * The PUBLIC plan page, `/plan-share/:token` (design 5.2). It is the SPA shell, so this handler only
 * sets the three privacy headers and falls through to the app's SPA catch-all: server/static.ts
 * (`mountSpaFallback`, and its boot-window twin) in production, server/vite.ts (`app.use("*")`) in
 * dev. Mounted inside registerRoutes, before both, so the headers are on the document itself.
 */
router.get("/plan-share/:token", (_req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

function publicHeaders(res: any): void {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
}

/**
 * `GET /api/plan-share/:token` - the read-only public payload (design section 6). The two limiters
 * run first: an IP-only probe cap against token guessing, then the IP+token read cap. Both log a
 * redacted path, so the token is never written.
 *
 * Unknown, off, reset-away, expired, hidden occasion, ready-made authoring trip and unclaimed guest
 * plan are ONE answer: `404 {"error":"Not found"}`, the same status and body, with no existence oracle.
 */
router.get("/api/plan-share/:token", planShareProbeRateLimiter, planShareReadRateLimiter, async (req, res) => {
  publicHeaders(res);
  try {
    const payload = await buildPublicPlanSharePayload(String(req.params.token));
    if (!payload) return res.status(404).json({ error: "Not found" });
    return res.json(payload);
  } catch (err) {
    logger.error(`[plan-share] public read failed: ${(err as any)?.code ?? "unknown"}`);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

export default router;
