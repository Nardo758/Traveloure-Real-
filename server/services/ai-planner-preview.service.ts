/**
 * The adaptive AI planner's free pre-pay preview (Leon, Dec 11 2026; board D1, D3, D8, D10).
 *
 * A read. No model call, no paid lookup, no Stripe object, no write. It says which of the five plan states the plan
 * is in, what a run would keep, what it would add and check, where added stops come from, and the one flat price.
 * A bought ready-made plan is refused (409 at the route).
 *
 * The price has ONE home: the `concierge:ai_task` flat band on the admin fees screen, read through the existing
 * fail-loud resolver. It is the same at every level and 0 under a Trip Pass. No amount is written in this file.
 */
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "../db";
import { cityNeighborhoods, itineraryItems, planProposals, transportLegs, trips } from "@shared/schema";
import { AI_PLANNER_FREE_RERUN_MS, AI_PLANNER_RUN_APPLIED, AI_PLANNER_RUN_UNDONE } from "@shared/ai-planner-run";
import { buildAiPlannerPreview, resolveAiPlannerPrice, type AiPlannerPreview } from "@shared/ai-planner-preview";
import type { StoredLeg } from "@shared/getting-there";
import { logger } from "../infrastructure/logger";

type FactLike = { factType: string; value?: any };

export type AiPlannerPreviewResult = { ok: true; preview: AiPlannerPreview } | { ok: false; reason: "not_found" | "ready_made" };

/** Reads the plan and builds its preview. The route has already decided the caller may see it. */
export type AiPlannerContext =
  | ({ ok: true; trip: typeof trips.$inferSelect; items: Array<typeof itineraryItems.$inferSelect> } & ReturnType<typeof buildAiPlannerPreview>)
  | { ok: false; reason: "not_found" | "ready_made" };

/** The neighborhood a plan is built around, read from the plan's own column. A row that is gone reads as none. */
async function loadAreaAnchor(neighborhoodId: string | null | undefined) {
  if (!neighborhoodId) return null;
  const [n] = await db
    .select({ name: cityNeighborhoods.name, lat: cityNeighborhoods.centroidLat, lng: cityNeighborhoods.centroidLng })
    .from(cityNeighborhoods)
    .where(eq(cityNeighborhoods.id, neighborhoodId))
    .limit(1);
  if (!n) return null;
  const lat = Number(n.lat);
  const lng = Number(n.lng);
  return { label: n.name, point: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null };
}

export async function loadAiPlannerPreview(tripId: string): Promise<AiPlannerPreviewResult> {
  const ctx = await loadAiPlannerContext(tripId);
  if (!ctx.ok) return ctx;
  const areaId = (ctx.trip as any).anchorNeighborhoodId as string | null | undefined;
  const area = ctx.anchors.find((a) => a.kind === "area");
  // The free re-run is said only when it is what the run would use: not under a Trip Pass.
  const paidAt = ctx.preview.price && !ctx.preview.price.coveredByTripPass ? await lastPaidRunAt(tripId).catch(() => null) : null;
  const until = paidAt ? new Date(paidAt.getTime() + AI_PLANNER_FREE_RERUN_MS) : null;
  return {
    ok: true,
    preview: {
      ...ctx.preview,
      slots: ctx.state.days,
      areaAnchor: areaId && area ? { id: areaId, label: area.label } : null,
      freeRerunUntil: until && until.getTime() > Date.now() ? until.toISOString() : null,
    },
  };
}

/** When this plan last had a PAID run applied. An undone run still counts: undo returns no money. */
export async function lastPaidRunAt(tripId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: planProposals.appliedAt })
    .from(planProposals)
    .where(and(eq(planProposals.tripId, tripId), inArray(planProposals.status, [AI_PLANNER_RUN_APPLIED, AI_PLANNER_RUN_UNDONE]), eq(planProposals.chargeBasis, "paid"), isNotNull(planProposals.appliedAt)))
    .orderBy(desc(planProposals.appliedAt))
    .limit(1);
  return row?.at ?? null;
}

/** Everything the preview and the paid run read about a plan, read once and the same way for both. */
export async function loadAiPlannerContext(tripId: string): Promise<AiPlannerContext> {
  const [trip] = await db.select().from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!trip) return { ok: false, reason: "not_found" };
  const { readyMadeProvenanceForTrip } = await import("./ready-made-provenance.service");
  if (await readyMadeProvenanceForTrip(tripId)) return { ok: false, reason: "ready_made" };

  const [items, legRows] = await Promise.all([
    db.select().from(itineraryItems).where(eq(itineraryItems.tripId, tripId)),
    db
      .select({ fromId: transportLegs.fromActivityId, toId: transportLegs.toActivityId, minutes: transportLegs.estimatedDurationMinutes, source: transportLegs.source })
      .from(transportLegs)
      .where(and(eq(transportLegs.tripId, tripId), isNull(transportLegs.variantId), isNull(transportLegs.supersededAt))),
  ]);
  const { factsForTrip } = await import("./content-facts/place-facts.service");
  const { loadStopSourceDetails } = await import("./stop-source-details.service");
  const { resolveAiTaskChargeCents } = await import("./proposal-charge.service");
  const { coversAction } = await import("./trip-entitlement.service");
  const [area, facts, sourceDetails, price] = await Promise.all([
    loadAreaAnchor((trip as any).anchorNeighborhoodId),
    factsForTrip(tripId).catch((err) => {
      logger.warn({ err, tripId }, "[ai-planner-preview] stored facts not read; hours count as not checked");
      return {} as Record<string, FactLike[]>;
    }),
    loadStopSourceDetails(items as any, { city: trip.destination }),
    resolveAiPlannerPrice(tripId, { flatCents: resolveAiTaskChargeCents, coveredByTripPass: (id) => coversAction(id, "ai_task") }).catch((err) => {
      logger.error({ err, tripId }, "[ai-planner-preview] the flat price could not be read; the preview carries none");
      return null;
    }),
  ]);
  const legs: StoredLeg[] = legRows
    .filter((l) => l.fromId && l.toId)
    .map((l) => ({ fromId: l.fromId as string, toId: l.toId as string, minutes: l.minutes ?? null, routed: l.source != null && l.source !== "straight_line_est" }));
  const built = buildAiPlannerPreview({
    trip: trip as any,
    items,
    legs,
    facts: facts as any,
    sourceDetails,
    area,
    boughtReadyMade: false,
    price,
  });
  return { ok: true, trip, items, ...built };
}
