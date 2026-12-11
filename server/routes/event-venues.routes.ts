/**
 * Venue "what's on" pages: the routes (board-venue-whats-on, approved Dec 11 2026; migration 487).
 *
 *   public   GET    /api/venues/:city/upcoming          the "Venues with upcoming events" row
 *            GET    /api/venues/:city/:slug             one venue page
 *   our team GET    /api/admin/venues                   every venue, live and hidden
 *            POST   /api/admin/venues                   create a venue
 *            PATCH  /api/admin/venues/:id               edit a venue (a live slug never changes)
 *            PUT    /api/admin/city-events/:id/venue    tie an event to a venue
 *            DELETE /api/admin/city-events/:id/venue    untie it
 *
 * The public reads carry no account data. The admin routes sit under the blanket /api/admin guard and check the
 * role again here. Bodies are strict and pick-shaped (shared/event-venues.ts).
 */
import { Router } from "express";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { isAdminRole } from "@shared/roles";
import { getFullAdminUser, recordAdminAudit } from "../services/admin-query.service";
import { VENUE_COPY, VENUE_SLUG_RE, venueCreateBodySchema, venueLinkBodySchema, venueUpdateBodySchema } from "@shared/event-venues";
import {
  createVenue, linkEventToVenue, listVenuesForAdmin, listVenuesWithUpcoming, loadVenuePage, unlinkEventVenue, updateVenue,
} from "../services/event-venues.service";

const router = Router();

const badBody = (res: any, error: any) =>
  res.status(400).json({ message: "Check the form and try again.", issues: error.issues.map((i: any) => ({ field: String(i.path[0] ?? "form"), message: i.message })) });

// ── public ───────────────────────────────────────────────────────────────────────────

/** Registered before the page route: "upcoming" is a reserved slug, so the two never collide. */
router.get("/api/venues/:city/upcoming", async (req, res) => {
  try {
    const neighbourhood = typeof req.query.neighborhood === "string" ? req.query.neighborhood.slice(0, 100) : null;
    res.json({ venues: await listVenuesWithUpcoming(req.params.city, { neighbourhood }) });
  } catch (err) {
    console.error("[venues] row failed:", err);
    res.status(500).json({ message: "Failed to load venues" });
  }
});

/** One answer, 404, for an unknown slug, a hidden venue and a city we do not run. */
router.get("/api/venues/:city/:slug", async (req, res) => {
  try {
    const slug = String(req.params.slug);
    const page = VENUE_SLUG_RE.test(slug) ? await loadVenuePage(req.params.city, slug) : null;
    if (!page) return res.status(404).json({ message: VENUE_COPY.notFound });
    res.json(page);
  } catch (err) {
    console.error("[venues] page failed:", err);
    res.status(500).json({ message: "Failed to load the venue" });
  }
});

// ── our team ─────────────────────────────────────────────────────────────────────────

async function requireVenueAdmin(req: any, res: any) {
  const user = await getFullAdminUser(getUserId(req)!);
  if (!user || !isAdminRole(user.role)) {
    res.status(403).json({ message: "Admin access required" });
    return null;
  }
  return user;
}
const audit = (req: any, user: any, action: string, resourceType: string, resourceId: string, metadata: Record<string, unknown> = {}) =>
  recordAdminAudit({
    actorId: user.id, actorRole: user.role as string, action, resourceType, resourceId, metadata,
    ipAddress: req.ip ?? null, userAgent: req.get("user-agent") ?? null,
  });

router.get("/api/admin/venues", isAuthenticated, async (req, res) => {
  const user = await requireVenueAdmin(req, res);
  if (!user) return;
  try {
    res.json({ venues: await listVenuesForAdmin(typeof req.query.city === "string" ? req.query.city : null) });
  } catch (err) {
    console.error("[venues] admin list failed:", err);
    res.status(500).json({ message: "Failed to load venues" });
  }
});

router.post("/api/admin/venues", isAuthenticated, async (req, res) => {
  const user = await requireVenueAdmin(req, res);
  if (!user) return;
  try {
    const parsed = venueCreateBodySchema.safeParse(req.body);
    if (!parsed.success) return badBody(res, parsed.error);
    const result = await createVenue(parsed.data);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    await audit(req, user, "venue_create", "event_venue", result.venue.id, { cityKey: result.venue.cityKey, slug: result.venue.slug });
    res.status(201).json({ venue: result.venue });
  } catch (err) {
    console.error("[venues] create failed:", err);
    res.status(500).json({ message: "Failed to create the venue" });
  }
});

router.patch("/api/admin/venues/:id", isAuthenticated, async (req, res) => {
  const user = await requireVenueAdmin(req, res);
  if (!user) return;
  try {
    const parsed = venueUpdateBodySchema.safeParse(req.body);
    if (!parsed.success) return badBody(res, parsed.error);
    const result = await updateVenue(req.params.id, parsed.data);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    await audit(req, user, "venue_update", "event_venue", result.venue.id, { fields: Object.keys(parsed.data) });
    res.json({ venue: result.venue });
  } catch (err) {
    console.error("[venues] update failed:", err);
    res.status(500).json({ message: "Failed to save the venue" });
  }
});

router.put("/api/admin/city-events/:id/venue", isAuthenticated, async (req, res) => {
  const user = await requireVenueAdmin(req, res);
  if (!user) return;
  try {
    const parsed = venueLinkBodySchema.safeParse(req.body);
    if (!parsed.success) return badBody(res, parsed.error);
    const result = await linkEventToVenue(req.params.id, parsed.data.venueId);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    await audit(req, user, "city_event_venue_link", "city_event", result.eventId, { venueId: result.venueId });
    res.json(result);
  } catch (err) {
    console.error("[venues] link failed:", err);
    res.status(500).json({ message: "Failed to link the event" });
  }
});

router.delete("/api/admin/city-events/:id/venue", isAuthenticated, async (req, res) => {
  const user = await requireVenueAdmin(req, res);
  if (!user) return;
  try {
    const result = await unlinkEventVenue(req.params.id);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    await audit(req, user, "city_event_venue_unlink", "city_event", result.eventId);
    res.json(result);
  } catch (err) {
    console.error("[venues] unlink failed:", err);
    res.status(500).json({ message: "Failed to unlink the event" });
  }
});

export default router;
