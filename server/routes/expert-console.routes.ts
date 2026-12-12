/**
 * expert-console.routes.ts — MOUNTED home for expert-console endpoints that were dark.
 *
 * Sidebar-audit repair (ratified 2026-07-25): three families lived only in the
 * imported-but-unmounted `experts.routes.ts`, so their live client consumers hit the Vite
 * catch-all (200-HTML — the §9 trap):
 *   • /api/expert/knowledge-nuggets CRUD — Content Studio's library could never save or load
 *   • /api/expert/service-templates — the Services page's template rail rendered nothing
 *   • /api/expert/role (GET + PATCH)  — the Services page's role callout + role switcher
 *
 * Ported VERBATIM per the §9 playbook (port, mount, delete the dark twin — no logic changes),
 * matching the booking-actions.ts precedent for the workspace family. All handlers are
 * session-scoped (§14: acting user from the session, never the body) and were already
 * owner-gated where they mutate.
 */
import { Router } from "express";
import { getUserId } from "../utils/auth";
import { sanitizeStringFields } from "../utils/text-sanitizer";
import { z } from "zod";
import { db } from "../db";
import { storage } from "../storage";
import { isAuthenticated } from "../replit_integrations/auth";
import { desc, asc, eq, or, isNull, sql, and, gte, ne, inArray } from "drizzle-orm";
import { localExpertForms, expertServiceOfferings, coordinationStates, insertLocalKnowledgeNuggetSchema, users, vendorAvailabilitySlots, providerServices, serviceReviews, expertTypeEnum } from "@shared/schema";
import type { ShareFrame } from "@shared/share-frames";
import {
  getLocalKnowledgeNuggets,
  createLocalKnowledgeNugget,
  getLocalKnowledgeNuggetById,
  updateLocalKnowledgeNugget,
  deleteLocalKnowledgeNugget,
} from "../services/experts-query.service";
import { proposeNuggetAsGem } from "../services/gem-promotion.service";
import { expertTrackSwitchRequiresReview } from "../services/role-transition";
import { deriveSlotEndTime } from "@shared/slot-end-time";
import { isAdminRole } from "@shared/roles";
// P0-11: the Content Studio's content library - its value sets, its pick-based bodies and its one
// schedule rule (shared/expert-content.ts), and its owner-scoped store.
import {
  EXPERT_CONTENT_COPY,
  EXPERT_CONTENT_REFUSAL,
  expertContentBodySchema,
  expertContentPatchSchema,
  expertContentScheduleProblem,
  expertContentStatusSchema,
} from "@shared/expert-content";
import {
  createExpertContentItem,
  deleteExpertContentItem,
  getExpertContentItem,
  listExpertContent,
  setExpertContentStatus,
  updateExpertContentItem,
} from "../services/expert-content.service";

const router = Router();

const ROLE_LABELS: Record<string, string> = {
  local_expert: "Local Expert",
  travel_expert: "Trip Planner",
  event_planner: "Event Planner",
  executive_assistant: "Executive Assistant",
};

function sessionUserId(req: any): string {
  return getUserId(req)!;
}

// ─── Expert role ─────────────────────────────────────────────────────────────

// GET /api/expert/role — the expert's role type + label + application status.
router.get("/api/expert/role", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const formRow = await db
      .select({ expertType: localExpertForms.expertType, status: localExpertForms.status })
      .from(localExpertForms)
      .where(eq(localExpertForms.userId, userId))
      .then((r) => r[0]);

    const expertRole = formRow?.expertType ?? null;
    res.json({
      role: expertRole,
      roleLabel: expertRole ? (ROLE_LABELS[expertRole] ?? expertRole) : null,
      applicationStatus: formRow?.status ?? null,
    });
  } catch (err) {
    console.error("Error fetching expert role:", err);
    res.status(500).json({ message: "Failed to fetch expert role" });
  }
});

// PATCH /api/expert/role — approved experts may switch role; Local Expert requires admin review.
router.patch("/api/expert/role", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);

    // Verify caller is an approved expert — non-experts cannot self-promote.
    const form = await storage.getLocalExpertForm(userId);
    if (!form) {
      return res.status(403).json({ message: "No expert application found" });
    }
    if (form.status !== "approved") {
      return res.status(403).json({ message: "Only approved experts can change their role" });
    }

    const { expertType } = req.body;
    // Canonical expert-type vocabulary (shared/schema.ts) — this endpoint writes users.role
    // via updateLocalExpertFormType, so the valid set must never drift from the enum.
    const validTypes: readonly string[] = expertTypeEnum;
    if (!expertType || !validTypes.includes(expertType)) {
      return res.status(400).json({ message: "Invalid expert type" });
    }

    // EVERY expert track switch goes through admin review (ledger `2026-09-04-earn-role-safety`,
    // decision-maker ratified Sep 4 2026). This endpoint writes `users.role` — each expert type is
    // a separately vetted track, and `executive_assistant` additionally grants the /ea/* console —
    // so self-service promotion between tracks was an unreviewed privilege change. Only
    // `local_expert` was gated before; the gate now covers all of `expertTypeEnum`, expressed
    // through the SAME mechanism that branch already used (403 + `requiresReview: true`, which the
    // client renders as the review notice) rather than a second review rail.
    // Re-saving the CURRENT type stays a no-op pass-through, so the audit write below still runs
    // on the one path that changes nothing — it is not a track switch and needs no review.
    if (expertTrackSwitchRequiresReview(form.expertType, expertType)) {
      return res.status(403).json({
        message:
          `Switching to ${ROLE_LABELS[expertType] ?? expertType} is submitted for admin review. ` +
          "Each expert track is vetted separately, so the change is not applied immediately. " +
          "Please contact support to have your application re-evaluated for this track.",
        requiresReview: true,
      });
    }

    // Capture current role before the update so the audit record is complete.
    const [currentUser] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
    const oldRole = currentUser?.role ?? null;

    // ATOMIC: the storage method wraps form-type update, role update, and
    // audit insert in one transaction — if the audit insert fails, the role
    // switch rolls back too (a role change without a record must never happen).
    await storage.updateLocalExpertFormType(userId, expertType, {
      actorId: userId,
      actorRole: oldRole ?? "expert",
      oldRole,
      reason: "expert_self_switch",
    });

    res.json({ success: true, expertType });
  } catch (err) {
    console.error("Error updating expert role:", err);
    res.status(500).json({ message: "Failed to update role" });
  }
});

// ─── ESO service-template catalog (read-only onboarding catalog, §"Service Model") ──────────

router.get("/api/expert/service-templates", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);

    const formRow = await db
      .select({ expertType: localExpertForms.expertType, status: localExpertForms.status })
      .from(localExpertForms)
      .where(eq(localExpertForms.userId, userId))
      .then((r) => r[0]);

    const expertRole = formRow?.expertType ?? null;

    if (!formRow) {
      return res.json({ requiresApplication: true, applicationRejected: false, pendingApproval: false, templates: [] });
    }
    if (formRow.status === "rejected") {
      return res.json({ requiresApplication: false, applicationRejected: true, pendingApproval: false, templates: [] });
    }
    if (formRow.status !== "approved") {
      return res.json({ requiresApplication: false, applicationRejected: false, pendingApproval: true, templates: [] });
    }

    // expertId/isActive columns dropped in migration 013; all ESO rows are platform templates —
    // filter by targetRoles only.
    const rows = await db
      .select()
      .from(expertServiceOfferings)
      .where(
        or(
          isNull(expertServiceOfferings.targetRoles),
          expertRole ? sql`${expertRole} = ANY(${expertServiceOfferings.targetRoles})` : sql`false`,
        ),
      )
      .orderBy(expertServiceOfferings.sortOrder);

    const templates = rows.map((o) => {
      const isRoleSpecific = Array.isArray(o.targetRoles) && o.targetRoles.length > 0;
      return {
        id: o.id,
        title: o.name,
        description: o.description,
        categoryId: null,
        serviceType: null,
        deliveryMethod: null,
        deliveryTimeframe: null,
        suggestedPrice: o.price,
        requirements: null,
        whatIncluded: null,
        isActive: o.isDefault ?? true,
        sortOrder: o.sortOrder,
        createdAt: o.createdAt,
        targetRoles: o.targetRoles ?? [],
        roleBadge: isRoleSpecific && expertRole ? (ROLE_LABELS[expertRole] ?? expertRole) : null,
      };
    });

    res.json({ requiresApplication: false, applicationRejected: false, templates });
  } catch (err) {
    console.error("Error fetching expert service templates:", err);
    res.status(500).json({ message: "Failed to fetch service templates" });
  }
});

// ─── Catalog: earner slot CRUD (Backoffice B3) ──────────────────────────────────────────────
//
// vendor_availability_slots is the canonical dated-slot table (columns confirmed against
// shared/schema.ts:1650 — id, serviceId, providerId, date, startTime, endTime, capacity,
// bookedCount, status, pricing, discounts, minimumNotice, cancellationPolicy,
// specialRequirements, confirmationMethod, createdAt, updatedAt). The C1 read above and SH3's
// posting-opportunities read already consumed this table, and the public
// GET /api/services/:id/availability (content.routes.ts) reads it too — but until now there
// was NO write path anywhere, so an earner could never actually publish a slot. These three
// endpoints close that gap. §14: acting user always from the session, never the body; the
// owning service is always re-resolved server-side and ownership-checked — a serviceId/slotId
// from the URL is never trusted to belong to the caller. §14 mass-assign posture: the create
// body is a zod allow-list of exactly {date, startTime, capacity} — never raw req.body.

const slotDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createSlotSchema = z.object({
  date: z
    .string()
    .regex(slotDateRegex, "date must be YYYY-MM-DD")
    .refine((d) => d >= new Date().toISOString().slice(0, 10), "date must be today or in the future"),
  startTime: z.string().max(10).optional(),
  capacity: z.number().int().min(1).max(100).optional(),
});

// Resolves a provider_services row and confirms the session user owns it — the shared
// ownership gate for all three slot endpoints below.
async function requireOwnedService(userId: string, serviceId: string) {
  const service = await storage.getProviderServiceById(serviceId);
  if (!service || service.userId !== userId) return null;
  return service;
}

// GET /api/me/services/:serviceId/slots — list upcoming slots for one of MY services.
router.get("/api/me/services/:serviceId/slots", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const service = await requireOwnedService(userId, req.params.serviceId);
    if (!service) return res.status(404).json({ message: "Service not found" });

    const todayStr = new Date().toISOString().slice(0, 10);
    const slots = await db
      .select()
      .from(vendorAvailabilitySlots)
      .where(and(eq(vendorAvailabilitySlots.serviceId, service.id), gte(vendorAvailabilitySlots.date, todayStr)))
      .orderBy(asc(vendorAvailabilitySlots.date));
    res.json(slots);
  } catch (err) {
    console.error("[Catalog Slots] list error:", err);
    res.status(500).json({ message: "Failed to fetch slots" });
  }
});

// POST /api/me/services/:serviceId/slots — create a slot on one of MY services.
router.post("/api/me/services/:serviceId/slots", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const service = await requireOwnedService(userId, req.params.serviceId);
    if (!service) return res.status(404).json({ message: "Service not found" });

    const parsed = createSlotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid slot data", errors: parsed.error.flatten() });
    }
    const { date, startTime, capacity } = parsed.data;

    // bookedCount/status are never client-settable — they start at the table defaults
    // (bookedCount 0, status "available"); a slot is never born already booked.
    const [slot] = await db
      .insert(vendorAvailabilitySlots)
      .values({
        serviceId: service.id,
        providerId: userId,
        date,
        ...(startTime ? { startTime } : {}),
        // EX-1: end = start + the listing's own duration, or NULL — never a guessed default.
        endTime: deriveSlotEndTime(startTime, service.durationMinutes),
        ...(capacity != null ? { capacity } : {}),
      })
      .returning();
    res.status(201).json(slot);
  } catch (err) {
    console.error("[Catalog Slots] create error:", err);
    res.status(500).json({ message: "Failed to create slot" });
  }
});

// DELETE /api/me/slots/:slotId — remove a slot of mine, unless it already has real bookings.
router.delete("/api/me/slots/:slotId", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);

    // Join slot → service so ownership is proven in one query (no id is trusted from the URL).
    const [row] = await db
      .select({
        bookedCount: vendorAvailabilitySlots.bookedCount,
        serviceOwnerId: providerServices.userId,
      })
      .from(vendorAvailabilitySlots)
      .innerJoin(providerServices, eq(vendorAvailabilitySlots.serviceId, providerServices.id))
      .where(eq(vendorAvailabilitySlots.id, req.params.slotId));

    if (!row || row.serviceOwnerId !== userId) {
      return res.status(404).json({ message: "Slot not found" });
    }
    // A booked slot represents real traveler bookings — never silently destroy it.
    if ((row.bookedCount ?? 0) > 0) {
      return res.status(409).json({ message: "This slot has bookings — cancel the bookings first." });
    }

    // §15 posture: the delete itself is the guard — a checkout claiming this slot between the
    // check above and this statement bumps bookedCount, so the conditional delete matches 0
    // rows instead of destroying a just-booked slot (check-then-delete alone is the TOCTOU bug).
    const deleted = await db
      .delete(vendorAvailabilitySlots)
      .where(and(
        eq(vendorAvailabilitySlots.id, req.params.slotId),
        // bookedCount is nullable (schema default 0, no NOT NULL) — NULL means never booked.
        or(eq(vendorAvailabilitySlots.bookedCount, 0), isNull(vendorAvailabilitySlots.bookedCount)),
      ))
      .returning({ id: vendorAvailabilitySlots.id });
    if (deleted.length === 0) {
      return res.status(409).json({ message: "This slot has bookings — cancel the bookings first." });
    }
    res.json({ success: true });
  } catch (err) {
    console.error("[Catalog Slots] delete error:", err);
    res.status(500).json({ message: "Failed to delete slot" });
  }
});

// POST /api/me/services/:serviceId/slots/range — bulk-create date-only night slots across a
// range (§17 Product Builder, PROPERTY rung — the room night-availability setup flow; also
// usable by any other dated service that wants to publish a whole range at once). Idempotent:
// dates already published in the range are left untouched, never duplicated or overwritten —
// a re-run only fills the gaps. Capped at 366 nights per call (a ceiling, not a real stay).
const slotRangeSchema = z.object({
  startDate: z
    .string()
    .regex(slotDateRegex, "startDate must be YYYY-MM-DD")
    .refine((d) => d >= new Date().toISOString().slice(0, 10), "startDate must be today or in the future"),
  endDate: z.string().regex(slotDateRegex, "endDate must be YYYY-MM-DD"),
  capacity: z.number().int().min(1).max(100).optional(),
});

router.post("/api/me/services/:serviceId/slots/range", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const service = await requireOwnedService(userId, req.params.serviceId);
    if (!service) return res.status(404).json({ message: "Service not found" });

    const parsed = slotRangeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid range", errors: parsed.error.flatten() });
    }
    const { startDate, endDate, capacity } = parsed.data;
    if (endDate <= startDate) {
      return res.status(400).json({ message: "endDate must be after startDate" });
    }

    const dates: string[] = [];
    let cursor = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${endDate}T00:00:00Z`);
    while (cursor <= end) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor = new Date(cursor.getTime() + 86400000);
    }
    if (dates.length > 366) {
      return res.status(400).json({ message: "A single range can cover at most 366 nights" });
    }

    // Idempotent: only insert dates NOT already published for this service.
    const existing = await db
      .select({ date: vendorAvailabilitySlots.date })
      .from(vendorAvailabilitySlots)
      .where(and(eq(vendorAvailabilitySlots.serviceId, service.id), inArray(vendorAvailabilitySlots.date, dates)));
    const existingDates = new Set(existing.map((r) => String(r.date)));
    const toCreate = dates.filter((d) => !existingDates.has(d));

    // bookedCount/status are never client-settable — a slot is never born already booked.
    const created = toCreate.length
      ? await db
          .insert(vendorAvailabilitySlots)
          .values(
            toCreate.map((date) => ({
              serviceId: service.id,
              providerId: userId,
              date,
              // EX-1: a range slot carries no start time, so the derivation answers NULL — it is
              // called anyway so both slot rails state their end time through the ONE rule.
              endTime: deriveSlotEndTime(null, service.durationMinutes),
              ...(capacity != null ? { capacity } : {}),
            })),
          )
          .returning()
      : [];

    res.status(201).json({ created: created.length, skipped: dates.length - created.length, slots: created });
  } catch (err) {
    console.error("[Catalog Slots] range create error:", err);
    res.status(500).json({ message: "Failed to create slot range" });
  }
});

// ─── Next availability (Backoffice C1) ──────────────────────────────────────────────────────
//
// `vendor_availability_slots` is the CANONICAL table for concrete, dated bookable slots
// (roadmap ⛭ decision 3 — `provider_availability` was deprecated/dead and is now DROPPED,
// Partner Demand 2C / migration 242).
// One grouped query — MIN(date) over future, not-fully-booked slots, GROUP BY serviceId —
// scoped to the caller's OWN provider_services ids (never trusts ids from the client), so
// this never N+1s regardless of how many offerings the My Offerings table renders.

router.get("/api/me/next-availability", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const ownServices = await storage.getProviderServicesByStatus(userId);
    const serviceIds = ownServices.map((s) => s.id);

    if (serviceIds.length === 0) {
      return res.json({});
    }

    const todayStr = new Date().toISOString().slice(0, 10);

    const rows = await db
      .select({
        serviceId: vendorAvailabilitySlots.serviceId,
        nextDate: sql<string>`MIN(${vendorAvailabilitySlots.date})`.as("next_date"),
      })
      .from(vendorAvailabilitySlots)
      .where(
        and(
          inArray(vendorAvailabilitySlots.serviceId, serviceIds),
          gte(vendorAvailabilitySlots.date, todayStr),
          ne(vendorAvailabilitySlots.status, "fully_booked"),
          sql`(${vendorAvailabilitySlots.capacity} IS NULL OR ${vendorAvailabilitySlots.bookedCount} < ${vendorAvailabilitySlots.capacity})`,
        ),
      )
      .groupBy(vendorAvailabilitySlots.serviceId);

    const next: Record<string, string> = {};
    for (const row of rows) {
      next[row.serviceId] = row.nextDate;
    }
    res.json(next);
  } catch (err) {
    console.error("[Next Availability] error:", err);
    res.status(500).json({ message: "Failed to fetch next availability" });
  }
});

// ─── Posting opportunities (Wave SH, task SH3) ──────────────────────────────────────────────
//
// Feeds the Share & Promote page's "reasons to post today" strip. §13: every card must be
// backed by a REAL row — no fabricated prompts. Three candidate sources were ground-truthed:
//   • new_review  — service_reviews rows (rating>=4, REV-MOD status='approved') on the caller's
//     OWN approved+active provider_services (the same F2/share-image gate share-images.routes.ts
//     enforces — a submitted/draft/paused listing's share-image 404s, so surfacing it here would
//     be a dead preview, per the SH2 header comment).
//   • open_slots  — vendor_availability_slots grouped rows on the same approved+active services,
//     the C1 next-availability aggregate above extended with a real remaining-capacity sum.
//   • seasonal    — seasonal_opportunities (migration 068) has readers (recommendation.service.ts,
//     content-matching.service.ts) but NO writer/seeder anywhere in the codebase and 0 rows in the
//     dev DB — there is no real data to back a seasonal card. Deliberately OMITTED rather than
//     fabricated; the `kind` union below only carries 'new_review' | 'open_slots' until a real
//     seasonal writer exists.
router.get("/api/me/posting-opportunities", isAuthenticated, async (req, res) => {
  try {
    const userId = sessionUserId(req);
    const ownServices = await storage.getProviderServicesByStatus(userId);
    // Only offerings that are actually shareable right now (mirrors share-promote.tsx's own
    // picker filter + the share-image F2 gate) — no dead-preview opportunity cards.
    const shareable = ownServices.filter((s) => s.approvalStatus === "approved" && s.status === "active");
    const serviceIds = shareable.map((s) => s.id);
    const nameById = new Map(shareable.map((s) => [s.id, s.serviceName]));

    if (serviceIds.length === 0) {
      return res.json({ opportunities: [] });
    }

    const reviewRows = await db
      .select({
        id: serviceReviews.id,
        rating: serviceReviews.rating,
        reviewText: serviceReviews.reviewText,
        serviceId: serviceReviews.serviceId,
        createdAt: serviceReviews.createdAt,
        // Audit B-3: consumers need to know whether the earner already replied — the Inbox
        // "awaiting a reply" queue filters on this (share-prompt consumers ignore it, so the
        // share semantics are unchanged). Without it, a replied review re-appeared forever.
        responseText: serviceReviews.responseText,
      })
      .from(serviceReviews)
      .where(
        and(
          inArray(serviceReviews.serviceId, serviceIds),
          gte(serviceReviews.rating, 4),
          eq(serviceReviews.status, "approved"),
        ),
      )
      .orderBy(desc(serviceReviews.createdAt))
      .limit(3);

    const todayStr = new Date().toISOString().slice(0, 10);
    const slotRows = await db
      .select({
        serviceId: vendorAvailabilitySlots.serviceId,
        nextDate: sql<string>`MIN(${vendorAvailabilitySlots.date})`.as("next_date"),
        openSpots: sql<number>`SUM(GREATEST(${vendorAvailabilitySlots.capacity} - ${vendorAvailabilitySlots.bookedCount}, 0))`.as("open_spots"),
      })
      .from(vendorAvailabilitySlots)
      .where(
        and(
          inArray(vendorAvailabilitySlots.serviceId, serviceIds),
          gte(vendorAvailabilitySlots.date, todayStr),
          ne(vendorAvailabilitySlots.status, "fully_booked"),
          sql`(${vendorAvailabilitySlots.capacity} IS NULL OR ${vendorAvailabilitySlots.bookedCount} < ${vendorAvailabilitySlots.capacity})`,
        ),
      )
      .groupBy(vendorAvailabilitySlots.serviceId)
      .orderBy(asc(sql`MIN(${vendorAvailabilitySlots.date})`))
      .limit(3);

    // D4 — opportunity->frame suggestion (docs/briefs/SERVICE_FUNDAMENTALS_DECISIONS.md,
    // decision-maker ratified Aug 10 2026). Deterministic, kind-based, no AI, no guessing:
    //   - a review-based opportunity always maps to the dedicated "review" share frame —
    //     there is no fresher/better frame for "someone just said this about your service".
    //   - an open-slot opportunity maps to "route" ONLY when the service actually HAS route
    //     stops (ruling 22(d): the route frame's own share-image endpoint 404s otherwise, an
    //     honest absence, never a fabricated route card — §13), else falls back to "feed".
    //     This reuses share-images.routes.ts's OWN source of truth for route offerability
    //     (storage.getServiceRoutePoints) rather than re-deriving the rule a second way.
    // An opportunity kind with no honest mapping gets no suggestion (undefined), never a
    // default frame guessed onto it.
    const slotServiceIds = Array.from(new Set(slotRows.map((s) => s.serviceId)));
    const routeStopCounts = new Map(
      await Promise.all(
        slotServiceIds.map(async (id): Promise<[string, number]> => {
          const points = await storage.getServiceRoutePoints(id);
          return [id, points.length];
        }),
      ),
    );

    const opportunities = [
      ...reviewRows.map((r) => {
        const text = (r.reviewText ?? "").trim();
        const clamped = text.length > 140 ? `${text.slice(0, 140)}…` : text;
        return {
          kind: "new_review" as const,
          reviewId: r.id,
          rating: r.rating,
          text: clamped,
          serviceId: r.serviceId,
          serviceName: nameById.get(r.serviceId) ?? "your service",
          createdAt: r.createdAt,
          // Audit B-3: lets the Inbox awaiting-reply queue clear once a reply exists.
          responded: !!(r.responseText && r.responseText.trim()),
          suggestedFrame: "review" as ShareFrame,
        };
      }),
      ...slotRows.map((s) => {
        const hasRouteStops = (routeStopCounts.get(s.serviceId) ?? 0) > 0;
        return {
          kind: "open_slots" as const,
          serviceId: s.serviceId,
          serviceName: nameById.get(s.serviceId) ?? "your service",
          nextDate: s.nextDate,
          openSpots: Number(s.openSpots) || 0,
          suggestedFrame: (hasRouteStops ? "route" : "feed") as ShareFrame,
        };
      }),
    ];

    res.json({ opportunities });
  } catch (err) {
    console.error("[Posting Opportunities] error:", err);
    res.status(500).json({ message: "Failed to fetch posting opportunities" });
  }
});

// ─── Coordination engagements (factory wire A — lane-A intake) ──────────────────────────────
//
// Phase 1c gave admins POST /api/admin/coordination-states/:id/assign-coordinator, which sets
// `assigned_expert_id` — but nothing ever LISTED an expert's engagements, so the assignment
// dead-ended until the expert stumbled onto the trip (verified: no query on assignedExpertId
// existed). This is the expert-side intake: engagements assigned to the session user (§14 —
// never an id from the query string), newest first. Trip-linked engagements carry the tripId
// the client needs to open the workspace's Event Coord tab.

router.get("/api/expert/coordination-engagements", isAuthenticated, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const rows = await db
      .select({
        id: coordinationStates.id,
        tripId: coordinationStates.tripId,
        experienceType: coordinationStates.experienceType,
        status: coordinationStates.status,
        destination: coordinationStates.destination,
        dates: coordinationStates.dates,
        feePaymentStatus: coordinationStates.feePaymentStatus,
        createdAt: coordinationStates.createdAt,
      })
      .from(coordinationStates)
      .where(eq(coordinationStates.assignedExpertId, expertId))
      .orderBy(desc(coordinationStates.createdAt));
    res.json({ engagements: rows });
  } catch (err) {
    console.error("[Coordination Engagements] list error:", err);
    res.status(500).json({ message: "Failed to fetch coordination engagements" });
  }
});

// ─── Local-expert knowledge nuggets (Content Studio's library) ──────────────────────────────

// Write access (POST/PATCH/DELETE) is local_expert-or-admin only; reads are expert-level
// (gated by the EXPERT_SELF_SERVICE_PREFIXES isExpert backstop in routes.ts).
async function requireLocalExpertOrAdmin(req: any, res: any, next: any) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ message: "Authentication required" });
  try {
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
    if (!row) return res.status(401).json({ message: "Authentication required" });
    if (row.role !== "local_expert" && !isAdminRole(row.role)) {
      return res.status(403).json({ message: "Local Expert access required" });
    }
    next();
  } catch (err) {
    console.error("[Knowledge Nuggets] role check error:", err);
    return res.status(500).json({ message: "Authorization check failed" });
  }
}

router.get("/api/expert/knowledge-nuggets", isAuthenticated, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    res.json(await getLocalKnowledgeNuggets(expertId));
  } catch (err) {
    console.error("[Knowledge Nuggets] list error:", err);
    res.status(500).json({ message: "Failed to fetch knowledge nuggets" });
  }
});

router.post("/api/expert/knowledge-nuggets", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const parsed = insertLocalKnowledgeNuggetSchema.safeParse({ ...req.body, expertUserId: expertId });
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    }
    const sanitized = sanitizeStringFields(parsed.data);
    res.status(201).json(await createLocalKnowledgeNugget(sanitized));
  } catch (err) {
    console.error("[Knowledge Nuggets] create error:", err);
    res.status(500).json({ message: "Failed to create knowledge nugget" });
  }
});

router.patch("/api/expert/knowledge-nuggets/:id", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const { id } = req.params;
    const existing = await getLocalKnowledgeNuggetById(id, expertId);
    if (!existing) return res.status(404).json({ message: "Nugget not found" });
    const allowed = ["nuggetType", "city", "linkedPoi", "linkedNeighbourhood", "insight", "targetAudience", "notFor", "seasonality"] as const;
    const updates: Record<string, any> = {};
    for (const key of allowed) {
      if (key in req.body) updates[key] = req.body[key];
    }
    updates.updatedAt = new Date();
    res.json(await updateLocalKnowledgeNugget(id, sanitizeStringFields(updates)));
  } catch (err) {
    console.error("[Knowledge Nuggets] update error:", err);
    res.status(500).json({ message: "Failed to update knowledge nugget" });
  }
});

// Propose an owned nugget as a hidden-gem candidate (2026-08-29-replit-gem-audit
// ruling 4). Enters the ADMIN review + scoring queue — the expert can only
// submit; status/score/gem birth are admin-side. No body is read (§19 — the
// promotion cluster is never client-settable); ownership + transition are one
// atomic conditional UPDATE in proposeNuggetAsGem.
router.post("/api/expert/knowledge-nuggets/:id/propose-gem", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const { id } = req.params;
    const row = await proposeNuggetAsGem(id, expertId);
    if (!row) {
      const existing = await getLocalKnowledgeNuggetById(id, expertId);
      if (!existing) return res.status(404).json({ message: "Nugget not found" });
      // Row exists and is owned — the conditional lost on status.
      return res.status(409).json({
        message:
          existing.promotionStatus === "approved"
            ? "This nugget was already approved as a gem"
            : "This nugget is already in review",
        promotionStatus: existing.promotionStatus,
      });
    }
    res.json(row);
  } catch (err) {
    console.error("[Knowledge Nuggets] propose-gem error:", err);
    res.status(500).json({ message: "Failed to propose nugget as gem" });
  }
});

router.delete("/api/expert/knowledge-nuggets/:id", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const { id } = req.params;
    const existing = await getLocalKnowledgeNuggetById(id, expertId);
    if (!existing) return res.status(404).json({ message: "Nugget not found" });
    await deleteLocalKnowledgeNugget(id);
    res.json({ success: true });
  } catch (err) {
    console.error("[Knowledge Nuggets] delete error:", err);
    res.status(500).json({ message: "Failed to delete knowledge nugget" });
  }
});

// Neighborhood claims (expert field knowledge v2) live in server/routes/neighborhood-claims.routes.ts —
// the #698 v1 routes that sat here were retired when #699 became canonical (ledger
// 2026-09-02-field-knowledge-v2-canonical).

// ── Content Studio's content library (P0-11, migration 491) ─────────────────────────────────────
// The other half of this page. Nuggets above already persisted; the content library had no table
// and no endpoint, so the form said "Nothing was saved" and the list was empty. These five rails
// are its CRUD, beside the nugget rails, on the SAME role gate and the SAME owner posture.
//
// Every one is owner-scoped in the SERVICE (expert-content.service.ts), with the expert's id in the
// WHERE clause, so nothing here can reach another author's row. Absent and not-yours are ONE 404
// (the LD 40 posture), so the rails cannot be used to probe which ids exist.

/** The shared schedule rule, applied to the MERGED row on a patch so a partial edit is judged whole. */
function refuseIncoherentSchedule(
  res: Parameters<typeof router.get>[1] extends never ? never : any,
  merged: { status?: string | null; scheduledFor?: string | Date | null },
): boolean {
  const problem = expertContentScheduleProblem(merged, new Date());
  if (!problem) return false;
  res.status(400).json({ message: EXPERT_CONTENT_COPY[problem], code: EXPERT_CONTENT_REFUSAL, reason: problem });
  return true;
}

router.get("/api/expert/content-items", isAuthenticated, async (req, res) => {
  try {
    res.json(await listExpertContent(sessionUserId(req)));
  } catch (err) {
    console.error("[Content Studio] list error:", err);
    res.status(500).json({ message: "Failed to fetch content" });
  }
});

router.post("/api/expert/content-items", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    // §19: a pick-based body. `expertUserId`, `publishedAt` and `instagramPostId` are not in it.
    const parsed = expertContentBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid content", errors: parsed.error.flatten() });
    }
    if (refuseIncoherentSchedule(res, parsed.data)) return;
    const values = sanitizeStringFields({ ...parsed.data }) as typeof parsed.data;
    res.status(201).json(
      await createExpertContentItem(expertId, {
        ...values,
        // "" is how the form clears a field; it lands as the same honest NULL as never-set.
        coverImageUrl: values.coverImageUrl ? values.coverImageUrl : null,
        scheduledFor: values.scheduledFor ? new Date(values.scheduledFor) : null,
      }),
    );
  } catch (err) {
    console.error("[Content Studio] create error:", err);
    res.status(500).json({ message: "Failed to save content" });
  }
});

router.patch("/api/expert/content-items/:id", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const parsed = expertContentPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid content", errors: parsed.error.flatten() });
    }
    const existing = await getExpertContentItem(req.params.id, expertId);
    if (!existing) return res.status(404).json({ message: "Content not found" });
    // The patch over the stored row: an edit that touches the title says nothing about the schedule.
    if (
      refuseIncoherentSchedule(res, {
        status: parsed.data.status ?? existing.status,
        scheduledFor: Object.prototype.hasOwnProperty.call(parsed.data, "scheduledFor")
          ? parsed.data.scheduledFor
          : existing.scheduledFor,
      })
    ) {
      return;
    }
    const values = sanitizeStringFields({ ...parsed.data }) as typeof parsed.data;
    const patch: Record<string, unknown> = { ...values };
    if (Object.prototype.hasOwnProperty.call(values, "coverImageUrl")) {
      patch.coverImageUrl = values.coverImageUrl ? values.coverImageUrl : null;
    }
    if (Object.prototype.hasOwnProperty.call(values, "scheduledFor")) {
      patch.scheduledFor = values.scheduledFor ? new Date(values.scheduledFor) : null;
    }
    const row = await updateExpertContentItem(req.params.id, expertId, patch);
    if (!row) return res.status(404).json({ message: "Content not found" });
    res.json(row);
  } catch (err) {
    console.error("[Content Studio] update error:", err);
    res.status(500).json({ message: "Failed to update content" });
  }
});

router.patch("/api/expert/content-items/:id/status", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const expertId = sessionUserId(req);
    const parsed = expertContentStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid status", errors: parsed.error.flatten() });
    }
    const existing = await getExpertContentItem(req.params.id, expertId);
    if (!existing) return res.status(404).json({ message: "Content not found" });
    // Moving to `scheduled` from a list control cannot supply an instant, so the row must already
    // carry one; otherwise it would record an intention nothing can act on.
    if (refuseIncoherentSchedule(res, { status: parsed.data.status, scheduledFor: existing.scheduledFor })) return;
    const row = await setExpertContentStatus(req.params.id, expertId, parsed.data.status);
    if (!row) return res.status(404).json({ message: "Content not found" });
    res.json(row);
  } catch (err) {
    console.error("[Content Studio] status error:", err);
    res.status(500).json({ message: "Failed to update status" });
  }
});

router.delete("/api/expert/content-items/:id", isAuthenticated, requireLocalExpertOrAdmin, async (req, res) => {
  try {
    const deleted = await deleteExpertContentItem(req.params.id, sessionUserId(req));
    if (!deleted) return res.status(404).json({ message: "Content not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("[Content Studio] delete error:", err);
    res.status(500).json({ message: "Failed to delete content" });
  }
});

export default router;
