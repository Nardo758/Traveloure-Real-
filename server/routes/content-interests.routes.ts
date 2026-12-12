/**
 * "Interested" on feed events (migration 488, board-interested-popular).
 *
 *   POST   /api/interests                               mark an event (signed in; the owner is the session)
 *   DELETE /api/interests/:contentType/:contentId       take the mark back (signed in)
 *   GET    /api/interests/summary?items=type:id,...     per event: total (null below the admin threshold), the
 *                                                       viewer's own mark, and for a signed-in viewer the opted-in
 *                                                       first names from their own plans. Public.
 *
 * The opt-in ("Show my interests to people on my plans") rides the existing PATCH /api/me/preferences
 * (`showInterestsToPlans`). The body is `.strict()`. No response carries a user id, a last name or an email, and
 * nothing here writes `saved_items` or calls a partner.
 */
import { Router } from "express";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { logger } from "../infrastructure/logger";
import { contentInterestMarkRateLimiter, contentInterestReadRateLimiter } from "../infrastructure/rate-limiter";
import { INTEREST_CONTENT_TYPES, markInterestBodySchema, parseInterestItems, type InterestContentType } from "@shared/content-interests";
import { markInterest, summarizeInterests, unmarkInterest } from "../services/content-interests.service";

const router = Router();

function noStore(res: any): void {
  res.setHeader("Cache-Control", "no-store");
}

router.post("/api/interests", isAuthenticated, contentInterestMarkRateLimiter, async (req: any, res) => {
  noStore(res);
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const parsed = markInterestBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: "Invalid request" });
    const result = await markInterest(userId, parsed.data);
    if (!result.found) return res.status(404).json({ message: "Not found" });
    // 201 the first time, 200 on a repeat: both leave exactly one mark.
    res.status(result.created ? 201 : 200).json({ interested: true });
  } catch (err) {
    logger.error({ err: (err as Error)?.message }, "[interests] mark failed");
    res.status(500).json({ message: "Something went wrong" });
  }
});

router.delete("/api/interests/:contentType/:contentId", isAuthenticated, contentInterestMarkRateLimiter, async (req: any, res) => {
  noStore(res);
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const refs = parseInterestItems(`${req.params.contentType}:${req.params.contentId}`);
    if (!refs || !(INTEREST_CONTENT_TYPES as readonly string[]).includes(req.params.contentType)) {
      return res.status(400).json({ message: "Invalid request" });
    }
    await unmarkInterest(userId, { contentType: req.params.contentType as InterestContentType, contentId: refs[0].contentId });
    res.json({ interested: false });
  } catch (err) {
    logger.error({ err: (err as Error)?.message }, "[interests] unmark failed");
    res.status(500).json({ message: "Something went wrong" });
  }
});

router.get("/api/interests/summary", contentInterestReadRateLimiter, async (req: any, res) => {
  noStore(res);
  try {
    const refs = parseInterestItems(req.query.items);
    if (!refs) return res.json({ items: [] });
    // The viewer is the session or nobody: no id is read from the query string.
    const viewerId = getUserId(req);
    res.json({ items: await summarizeInterests(refs, viewerId) });
  } catch (err) {
    logger.error({ err: (err as Error)?.message }, "[interests] summary failed");
    res.status(500).json({ message: "Something went wrong" });
  }
});

export default router;
