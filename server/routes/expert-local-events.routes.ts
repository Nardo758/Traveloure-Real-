/**
 * Local events posted by local experts: the expert's own routes and our team's verification routes (migration 485;
 * board-expert-local-events). Rules live in `shared/expert-local-events.ts`, rows in the service.
 *
 * Every route derives the acting user from the session. The expert routes answer one 404 for "no such event" and
 * "not yours". The admin routes sit under /api/admin (the blanket admin guard) and check the admin role again.
 * No expert route ever returns `review_notes`: expert reads go through `expertSubmissionView`.
 */
import { Router } from "express";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { isAdminRole } from "@shared/roles";
import { getFullAdminUser, recordAdminAudit } from "../services/admin-query.service";
import { loadPartnerHosts } from "../services/partner-hosts.service";
import {
  admitEventSubmission, eventApproveBodySchema, eventAwaitsReview, eventChecksBlock, eventCity, EVENT_COPY, eventIsOpen,
  eventReviewNotesBodySchema, eventSendBackBodySchema, eventSubmissionBodySchema, EVENT_WEEKLY_CAP, expertSubmissionView,
} from "@shared/expert-local-events";
import {
  approveSubmission, countSentThisWeek, createSubmission, listMySubmissions, listVerificationQueue, loadApprovedEventCities,
  loadMySubmission, loadReviewCard, loadSubmission, saveReviewNotes, saveSubmissionEdit, sendBackSubmission, submissionChecks,
  takeOffFeed, withdrawSubmission,
} from "../services/expert-local-events.service";

const router = Router();

const badBody = (res: any, error: any) =>
  res.status(400).json({ message: "Check the form and try again.", issues: error.issues.map((i: any) => ({ field: String(i.path[0] ?? "form"), message: i.message })) });

/** GET /api/expert/local-events/cities: where this expert may post, with each city's currency (Q1, Q4). */
router.get("/api/expert/local-events/cities", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const cities = await loadApprovedEventCities(userId);
    res.json({
      cities: cities.map((name) => ({ name, currency: eventCity(name)?.currency ?? null, timeZone: eventCity(name)?.timeZone ?? null })),
      weeklyCap: EVENT_WEEKLY_CAP,
      sentThisWeek: await countSentThisWeek(userId, new Date()),
    });
  } catch (err) {
    console.error("[local-events] cities failed:", err);
    res.status(500).json({ message: "Failed to load your cities" });
  }
});

/** GET /api/expert/local-events: "My submitted events". The owner is the session, never a query value. */
router.get("/api/expert/local-events", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const now = new Date();
    res.json({ events: (await listMySubmissions(userId)).map((row) => expertSubmissionView(row, now)) });
  } catch (err) {
    console.error("[local-events] list failed:", err);
    res.status(500).json({ message: "Failed to load your events" });
  }
});

/**
 * POST /api/expert/local-events: post an event. It is born in review and is not on the feed. The body is the strict
 * pick in the shared module; the author, the status and the currency are the server's.
 */
router.post("/api/expert/local-events", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const approvedCities = await loadApprovedEventCities(userId);
    if (approvedCities.length === 0) return res.status(403).json({ message: EVENT_COPY.notApproved });
    const parsed = eventSubmissionBodySchema.safeParse(req.body);
    if (!parsed.success) return badBody(res, parsed.error);
    const now = new Date();
    const [partnerHosts, sentThisWeek] = await Promise.all([loadPartnerHosts(), countSentThisWeek(userId, now)]);
    const admitted = admitEventSubmission(parsed.data, { approvedCities, partnerHosts, sentThisWeek, isNew: true, now });
    if (!admitted.ok) {
      const capped = admitted.issues.some((i) => i.message === EVENT_COPY.weeklyCap);
      return res.status(capped ? 429 : 400).json({ message: admitted.issues[0].message, issues: admitted.issues });
    }
    const row = await createSubmission(userId, admitted.event, now);
    res.status(201).json({ event: expertSubmissionView(row, now), message: EVENT_COPY.sent });
  } catch (err) {
    console.error("[local-events] create failed:", err);
    res.status(500).json({ message: "Failed to send the event" });
  }
});

/**
 * PATCH /api/expert/local-events/:id: edit. An event not yet live goes back into review. A LIVE event stays on the
 * feed as approved; the edit waits for our team and the feed row is not written here.
 */
router.patch("/api/expert/local-events/:id", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const row = await loadMySubmission(req.params.id, userId);
    if (!row) return res.status(404).json({ message: "Event not found" });
    const now = new Date();
    if (!eventIsOpen(row, now)) return res.status(409).json({ message: EVENT_COPY.endedLocked });
    const parsed = eventSubmissionBodySchema.safeParse(req.body);
    if (!parsed.success) return badBody(res, parsed.error);
    const [approvedCities, partnerHosts] = await Promise.all([loadApprovedEventCities(userId), loadPartnerHosts()]);
    const admitted = admitEventSubmission(parsed.data, { approvedCities, partnerHosts, sentThisWeek: 0, isNew: false, now });
    if (!admitted.ok) return res.status(400).json({ message: admitted.issues[0].message, issues: admitted.issues });
    const updated = await saveSubmissionEdit(row, admitted.event, now);
    if (!updated) return res.status(409).json({ message: "This event changed. Reload and try again." });
    res.json({ event: expertSubmissionView(updated, now), message: updated.status === "live" ? EVENT_COPY.editWaiting : EVENT_COPY.sent });
  } catch (err) {
    console.error("[local-events] edit failed:", err);
    res.status(500).json({ message: "Failed to save the event" });
  }
});

/** POST /api/expert/local-events/:id/withdraw: off the feed at once. The body is not read. */
router.post("/api/expert/local-events/:id/withdraw", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const row = await loadMySubmission(req.params.id, userId);
    if (!row) return res.status(404).json({ message: "Event not found" });
    if (!(await withdrawSubmission(row, new Date()))) return res.status(409).json({ message: "This event is already withdrawn" });
    res.json({ success: true });
  } catch (err) {
    console.error("[local-events] withdraw failed:", err);
    res.status(500).json({ message: "Failed to withdraw the event" });
  }
});

// ── our team ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function requireEventAdmin(req: any, res: any) {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    res.status(403).json({ message: "Admin access required" });
    return null;
  }
  return user;
}
const audit = (req: any, user: any, action: string, resourceId: string, metadata: Record<string, unknown> = {}) =>
  recordAdminAudit({
    actorId: user.id, actorRole: user.role as string, action, resourceType: "expert_event_submission", resourceId, metadata,
    ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
  });

/** GET /api/admin/local-events/queue: first reviews and edits to live events, oldest first. */
router.get("/api/admin/local-events/queue", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    res.json({ events: await listVerificationQueue() });
  } catch (err) {
    console.error("[local-events] queue failed:", err);
    res.status(500).json({ message: "Failed to load the queue" });
  }
});

/** GET /api/admin/local-events/:id: one card, with the automated checks read fresh and the reviewer notes. */
router.get("/api/admin/local-events/:id", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    const card = await loadReviewCard(req.params.id, new Date());
    if (!card) return res.status(404).json({ message: "Event not found" });
    res.json(card);
  } catch (err) {
    console.error("[local-events] review card failed:", err);
    res.status(500).json({ message: "Failed to load the event" });
  }
});

/** PUT /api/admin/local-events/:id/review-notes: internal notes, saved on their own. */
router.put("/api/admin/local-events/:id/review-notes", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    const parsed = eventReviewNotesBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Notes are text, up to 4,000 characters." });
    if (!(await saveReviewNotes(req.params.id, parsed.data.reviewNotes))) return res.status(404).json({ message: "Event not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("[local-events] notes failed:", err);
    res.status(500).json({ message: "Failed to save the notes" });
  }
});

/**
 * POST /api/admin/local-events/:id/approve: needs the reviewer's own tick in the body and no "Missing" check. The
 * checks are run again here, not taken from the page. The checked version is then copied to the feed.
 */
router.post("/api/admin/local-events/:id/approve", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    const parsed = eventApproveBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: EVENT_COPY.approveNeeds });
    const row = await loadSubmission(req.params.id);
    if (!row) return res.status(404).json({ message: "Event not found" });
    if (!eventAwaitsReview(row)) return res.status(409).json({ message: "This event is not awaiting review" });
    const now = new Date();
    const checks = await submissionChecks(row, now);
    if (eventChecksBlock(checks)) return res.status(400).json({ message: EVENT_COPY.approveNeeds, checks });
    const result = await approveSubmission(row, user.id, parsed.data.reviewNotes, now);
    if (!result) return res.status(409).json({ message: EVENT_COPY.changed });
    await audit(req, user, row.status === "live" ? "local_event_edit_approve" : "local_event_approve", row.id, { cityEventId: result.cityEventId });
    res.json({ success: true, message: EVENT_COPY.approved });
  } catch (err) {
    console.error("[local-events] approve failed:", err);
    res.status(500).json({ message: "Failed to approve the event" });
  }
});

/** POST /api/admin/local-events/:id/send-back: needs a message to the expert. The feed is not touched. */
router.post("/api/admin/local-events/:id/send-back", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    const parsed = eventSendBackBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: EVENT_COPY.approveNeeds });
    const row = await loadSubmission(req.params.id);
    if (!row) return res.status(404).json({ message: "Event not found" });
    if (!(await sendBackSubmission(row, user.id, parsed.data.message, parsed.data.reviewNotes, new Date()))) {
      return res.status(409).json({ message: "This event is not awaiting review" });
    }
    await audit(req, user, row.status === "live" ? "local_event_edit_send_back" : "local_event_send_back", row.id);
    res.json({ success: true, message: EVENT_COPY.sentBackDone });
  } catch (err) {
    console.error("[local-events] send back failed:", err);
    res.status(500).json({ message: "Failed to send the event back" });
  }
});

/** POST /api/admin/local-events/:id/take-off-feed: our team removes a live event. The body is not read. */
router.post("/api/admin/local-events/:id/take-off-feed", isAuthenticated, async (req, res) => {
  const user = await requireEventAdmin(req, res);
  if (!user) return;
  try {
    if (!(await takeOffFeed(req.params.id, new Date()))) return res.status(409).json({ message: "This event is not on the feed" });
    await audit(req, user, "local_event_take_off_feed", req.params.id);
    res.json({ success: true });
  } catch (err) {
    console.error("[local-events] take off feed failed:", err);
    res.status(500).json({ message: "Failed to take the event off the feed" });
  }
});

export default router;
