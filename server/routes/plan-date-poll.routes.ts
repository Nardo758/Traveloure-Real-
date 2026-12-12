/**
 * Group date polls (migration 486, board-group-date-polls).
 *
 * OWNER rails, each `isAuthenticated` then owner-tier BEFORE any row read; a foreign plan is the same 404 as a
 * missing one, and the acting user is always the session:
 *   GET    /api/trips/:tripId/date-poll                      results, with first names
 *   POST   /api/trips/:tripId/date-poll                      start a poll (one open poll per plan)
 *   POST   /api/trips/:tripId/date-poll/options              add an option, up to 6
 *   DELETE /api/trips/:tripId/date-poll/options/:optionId    remove an option that has no votes
 *   POST   /api/trips/:tripId/date-poll/pick                 "Use these dates": set the dates and close the poll
 *   POST   /api/trips/:tripId/date-poll/close                close without picking
 *
 * GUEST rails on the plan's share link; a refused link is the share page's one 404:
 *   GET    /api/plan-share/:token/date-poll                  counts, and Yes first names only when the owner allows
 *   POST   /api/plan-share/:token/date-poll/votes            first vote; returns the edit key ONCE
 *   PUT    /api/plan-share/:token/date-poll/votes            change votes; the key rides in X-Plan-Share-Manage
 *
 * Every body is `.strict()`. Every response is no-store, and no handler logs a token, a key or a body.
 */
import { Router } from "express";
import { z } from "zod";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { authorizeTripOwnerTier } from "../utils/trip-logistics-auth";
import { logger } from "../infrastructure/logger";
import {
  planDatePollMineRateLimiter,
  planDatePollVoteIpRateLimiter,
  planDatePollVoteRateLimiter,
  planShareProbeRateLimiter,
  planShareReadRateLimiter,
} from "../infrastructure/rate-limiter";
import { createDatePollSchema, datePollOptionSchema, datePollVoteSchema, pickDatePollOptionSchema } from "@shared/date-poll";
import {
  DatePollRefusal,
  addDatePollOption,
  closeDatePoll,
  createDatePoll,
  createDatePollVote,
  getGuestDatePoll,
  getOwnerDatePoll,
  pickDatePollOption,
  removeDatePollOption,
  updateDatePollVote,
} from "../services/plan-date-poll.service";

const router = Router();

function noStore(res: any): void {
  res.setHeader("Cache-Control", "no-store");
}

function publicHeaders(res: any): void {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
}

function refuse(res: any, err: unknown, what: string) {
  if (err instanceof DatePollRefusal) {
    if (err.status === 404) return res.status(404).json({ error: "Not found" });
    return res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
  }
  // Never the message: a constraint error can echo a value.
  logger.error(`[date-poll] ${what} failed: ${(err as any)?.code ?? "unknown"}`);
  return res.status(500).json({ error: "Something went wrong. Please try again." });
}

function manageKey(req: any): string {
  const raw = typeof req.get === "function" ? req.get("X-Plan-Share-Manage") : undefined;
  return typeof raw === "string" ? raw.trim() : "";
}

/** The owner tier, before any row read. Every refusal but 401 is the same 404 body. */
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

const emptyBody = z.object({}).strict();

router.get("/api/trips/:tripId/date-poll", isAuthenticated, async (req, res) => {
  noStore(res);
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json(await getOwnerDatePoll(String(req.params.tripId)));
  } catch (err) {
    refuse(res, err, "owner-read");
  }
});

router.post("/api/trips/:tripId/date-poll", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = createDatePollSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.status(201).json(await createDatePoll(String(req.params.tripId), userId, parsed.data));
  } catch (err) {
    refuse(res, err, "create");
  }
});

router.post("/api/trips/:tripId/date-poll/options", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = datePollOptionSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.status(201).json({ poll: await addDatePollOption(String(req.params.tripId), parsed.data) });
  } catch (err) {
    refuse(res, err, "option-add");
  }
});

router.delete("/api/trips/:tripId/date-poll/options/:optionId", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = emptyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json({ poll: await removeDatePollOption(String(req.params.tripId), String(req.params.optionId)) });
  } catch (err) {
    refuse(res, err, "option-remove");
  }
});

router.post("/api/trips/:tripId/date-poll/pick", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = pickDatePollOptionSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json(await pickDatePollOption(String(req.params.tripId), parsed.data.optionId));
  } catch (err) {
    refuse(res, err, "pick");
  }
});

router.post("/api/trips/:tripId/date-poll/close", isAuthenticated, async (req, res) => {
  noStore(res);
  const parsed = emptyBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  const userId = await ownerTier(req, res);
  if (!userId) return;
  try {
    res.json({ poll: await closeDatePoll(String(req.params.tripId)) });
  } catch (err) {
    refuse(res, err, "close");
  }
});

router.get("/api/plan-share/:token/date-poll", planShareProbeRateLimiter, planShareReadRateLimiter, async (req, res) => {
  publicHeaders(res);
  try {
    const state = await getGuestDatePoll(String(req.params.token), manageKey(req));
    if (!state) return res.status(404).json({ error: "Not found" });
    return res.json(state);
  } catch (err) {
    refuse(res, err, "guest-read");
  }
});

router.post(
  "/api/plan-share/:token/date-poll/votes",
  planDatePollVoteIpRateLimiter,
  planDatePollVoteRateLimiter,
  async (req, res) => {
    publicHeaders(res);
    const parsed = datePollVoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
    try {
      return res.status(201).json(await createDatePollVote(String(req.params.token), parsed.data));
    } catch (err) {
      refuse(res, err, "vote-create");
    }
  },
);

router.put("/api/plan-share/:token/date-poll/votes", planDatePollMineRateLimiter, async (req, res) => {
  publicHeaders(res);
  const parsed = datePollVoteSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid body" });
  try {
    return res.json(await updateDatePollVote(String(req.params.token), manageKey(req), parsed.data));
  } catch (err) {
    refuse(res, err, "vote-update");
  }
});

export default router;
