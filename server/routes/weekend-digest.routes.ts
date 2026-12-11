/**
 * Weekend digest (#7, board-weekend-digest, approved Dec 11 2026; migration 489): the routes.
 *
 *   signed in  GET   /api/me/weekend-digest              the session account's setting
 *              PATCH /api/me/weekend-digest              turn it on or off, pick the city
 *   public     GET   /api/weekend-digest/unsubscribe     what the unsubscribe page shows (changes nothing)
 *              POST  /api/weekend-digest/unsubscribe     stop the digest (the page's button, or a mail app's
 *                                                        one-click post)
 *
 * The signed-in routes act on the session account only; no account id is read from the body or the address.
 * The public routes are addressed by a signed token that can stop the digest and never start it. They answer with a
 * masked address and no account id. Bodies are strict.
 */
import { Router } from "express";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { strictRateLimiter } from "../infrastructure/rate-limiter";
import { logger } from "../infrastructure/logger";
import { WEEKEND_DIGEST_COPY, weekendDigestBodySchema } from "@shared/weekend-digest";
import { getWeekendDigestState, readDigestUnsubscribe, saveWeekendDigest, unsubscribeDigestByToken } from "../services/weekend-digest.service";

const router = Router();

const REFUSALS: Record<string, { status: number; message: string }> = {
  unverified_email: { status: 409, message: WEEKEND_DIGEST_COPY.verifyFirst },
  unknown_city: { status: 400, message: "Pick a city from the list." },
  city_required: { status: 400, message: "Pick a city from the list." },
  not_found: { status: 404, message: "Not found" },
};

router.get("/api/me/weekend-digest", isAuthenticated, async (req, res, next) => {
  try {
    const state = await getWeekendDigestState(getUserId(req)!);
    if (!state) return res.status(404).json({ message: "Not found" });
    res.set("Cache-Control", "no-store").json(state);
  } catch (error) {
    next(error);
  }
});

router.patch("/api/me/weekend-digest", isAuthenticated, async (req, res, next) => {
  const parsed = weekendDigestBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: "Send enabled, and a city from the list." });
  try {
    const result = await saveWeekendDigest(getUserId(req)!, parsed.data);
    if (!result.ok) {
      const refusal = REFUSALS[result.reason] ?? REFUSALS.city_required;
      return res.status(refusal.status).json({ message: refusal.message, reason: result.reason });
    }
    res.set("Cache-Control", "no-store").json(result.state);
  } catch (error) {
    next(error);
  }
});

const unsubscribeBodySchema = z.object({ token: z.string().min(1).max(600) }).strict();

router.get("/api/weekend-digest/unsubscribe", strictRateLimiter, async (req, res) => {
  try {
    const view = await readDigestUnsubscribe(typeof req.query.token === "string" ? req.query.token : "");
    if (view.status === "invalid") return res.status(400).json({ status: "invalid" });
    res.set("Cache-Control", "no-store").json(view);
  } catch (err: any) {
    logger.error(`[weekend-digest] unsubscribe read failed: ${err?.code ?? "unknown"}`);
    res.status(500).json({ status: "invalid" });
  }
});

router.post("/api/weekend-digest/unsubscribe", strictRateLimiter, async (req, res) => {
  // A mail app's one-click post carries the token in the address; the page's button sends it in the body.
  const fromQuery = typeof req.query.token === "string" ? req.query.token : "";
  const parsed = fromQuery ? { success: true as const, data: { token: fromQuery } } : unsubscribeBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ status: "invalid" });
  try {
    const view = await unsubscribeDigestByToken(parsed.data.token);
    if (view.status === "invalid") return res.status(400).json({ status: "invalid" });
    res.set("Cache-Control", "no-store").json(view);
  } catch (err: any) {
    logger.error(`[weekend-digest] unsubscribe failed: ${err?.code ?? "unknown"}`);
    res.status(500).json({ status: "invalid" });
  }
});

export default router;
