/**
 * The ONE writer of `plan_share_links` (migration 475, ledger `2026-12-08-plan-share-rsvp`).
 *
 * A link is 32 random bytes (base64url, 43 chars) stored PLAIN so the owner can copy it again
 * (Decision D4). At most ONE live row per plan, enforced by the `uq_plan_share_links_live_trip`
 * partial unique index; a reset revokes the live row and inserts a new one in ONE transaction
 * (the migration-388 pattern), so the old URL is dead the moment the reset commits.
 *
 * Effective expiry is READ-TIME (design section 3.3, `shared/plan-share.ts`): confirmed dates die at
 * 00:00 of the day after `end_date` in the plan's own zone; unconfirmed dates die 90 days after
 * `created_at`. No job and no stored expiry, so extending the trip extends the link.
 *
 * The token is a live read grant. It is never logged, never written to `funnel_events`, and only
 * reaches the owner in the state response. Refusals are the same 404 as a missing plan: a foreign
 * plan, a hidden occasion, a ready-made authoring trip and an unclaimed guest plan are indistinguishable.
 */
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import {
  experienceTypes,
  itineraryItems,
  planShareLinks,
  planShareRsvps,
  trips,
  userExperiences,
  users,
} from "@shared/schema";
import {
  isSharablePlan,
  mintPlanShareToken,
  planShareExpiresAt,
  planShareGoingNames,
  planShareShowsGoing,
  PLAN_SHARE_SHOW_GOING_KEY,
  planShareTokenLooksValid,
  type PublicPlanGroup,
  type PublicPlanShareEvent,
  type PublicPlanShareItem,
  type PublicPlanSharePayload,
} from "@shared/plan-share";
import { experienceGroupFor, type ExperienceGroup } from "@shared/experience-group";
import { localCountEntry, partitionShareStops } from "@shared/share-projection";
import { planDatesAreConfirmed } from "@shared/plan-dates";
import { parseActivityTimeToMinutes } from "../utils/itinerary-time";
import { readGuestDataRetentionDays } from "../jobs/guestDataRetention";
import { trackFunnelEvent } from "../utils/funnelTracker";

export class PlanShareRefusal extends Error {
  constructor(
    public status: number,
    public code: string,
    message = "Not found",
  ) {
    super(message);
  }
}

type TripRow = typeof trips.$inferSelect;
type LinkRow = typeof planShareLinks.$inferSelect;
/** A drizzle db handle or a transaction handle; both expose the query builders used here. */
type Executor = any;

export interface PlanShareLinkState {
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  rsvpClosed: boolean;
  /** Idea 17: the owner lets guests see first names of those going. Off unless turned on. */
  showGoing: boolean;
  /** The owner's public link. The token lives inside it; no separate token field is ever returned. */
  url: string | null;
}

function notFound(): PlanShareRefusal {
  return new PlanShareRefusal(404, "not_found", "Not found");
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The plan plus its occasion's visibility, in one read. Missing rows and refused plans are the same 404. */
async function loadShareableTrip(tx: Executor, tripId: string): Promise<{ trip: TripRow; hiddenOccasion: boolean }> {
  const [row] = await tx
    .select({ trip: trips, defaultVisibility: experienceTypes.defaultVisibility })
    .from(trips)
    .leftJoin(experienceTypes, eq(trips.occasionSlug, experienceTypes.slug))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!row) throw notFound();
  const hiddenOccasion = row.defaultVisibility === "hidden";
  if (!isSharablePlan({ userId: row.trip.userId, hiddenOccasion })) throw notFound();
  return { trip: row.trip, hiddenOccasion };
}

function expiryFor(trip: TripRow, link: LinkRow | null): Date | null {
  if (!link) return null;
  return planShareExpiresAt({
    createdAt: link.createdAt as any,
    endDate: trip.endDate as any,
    datesConfirmedAt: trip.datesConfirmedAt as any,
    timezone: trip.timezone,
  });
}

function isLiveAt(trip: TripRow, link: LinkRow | null, now: Date): link is LinkRow {
  if (!link || link.revokedAt) return false;
  const expiresAt = expiryFor(trip, link);
  // An unnameable expiry (junk dates) is not a live grant: fail closed rather than mint a dead URL.
  return !!expiresAt && expiresAt.getTime() > now.getTime();
}

export interface PublicShareContext {
  link: LinkRow;
  trip: TripRow;
  ownerFirstName: string | null;
  group: ExperienceGroup;
  eventIds: string[];
}

/**
 * Resolve a public token to the ONE context the public page and the RSVP rail share: the live link,
 * its trip, the occasion group, the owner's first name and the plan's event ids.
 *
 * Returns `null` for every refused kind: a malformed token, unknown, revoked, reset-away, expired,
 * hidden occasion, ready-made authoring trip and unclaimed guest plan. Callers turn `null` into the
 * one 404 body, so no caller can build a different existence answer.
 */
export async function loadPublicShareContext(
  token: string,
  now = new Date(),
): Promise<PublicShareContext | null> {
  if (!planShareTokenLooksValid(token)) return null;
  const [link] = await db.select().from(planShareLinks).where(eq(planShareLinks.token, token)).limit(1);
  if (!link || link.revokedAt || !link.tripId) return null;

  const [row] = await db
    .select({
      trip: trips,
      ownerFirstName: users.firstName,
      occasionSlug: experienceTypes.slug,
      defaultVisibility: experienceTypes.defaultVisibility,
      defaultDuration: experienceTypes.defaultDuration,
      defaultGuests: experienceTypes.defaultGuests,
      defaultStops: experienceTypes.defaultStops,
      rolesNeeded: experienceTypes.rolesNeeded,
    })
    .from(trips)
    .leftJoin(users, eq(trips.userId, users.id))
    .leftJoin(experienceTypes, eq(trips.occasionSlug, experienceTypes.slug))
    .where(eq(trips.id, link.tripId))
    .limit(1);
  if (!row) return null;

  const hiddenOccasion = row.defaultVisibility === "hidden";
  if (!isSharablePlan({ userId: row.trip.userId, hiddenOccasion })) return null;

  const expiresAt = planShareExpiresAt({
    createdAt: link.createdAt as any,
    endDate: row.trip.endDate as any,
    datesConfirmedAt: row.trip.datesConfirmedAt as any,
    timezone: row.trip.timezone,
  });
  if (!expiresAt || expiresAt.getTime() <= now.getTime()) return null;

  const group = experienceGroupFor(
    {
      slug: row.occasionSlug,
      defaultDuration: row.defaultDuration,
      defaultGuests: row.defaultGuests,
      defaultStops: row.defaultStops,
      rolesNeeded: row.rolesNeeded,
    },
    row.trip.eventType,
  );
  const eventRows = await db
    .select({ id: userExperiences.id })
    .from(userExperiences)
    .where(eq(userExperiences.tripId, row.trip.id));

  return {
    link,
    trip: row.trip,
    ownerFirstName: row.ownerFirstName ?? null,
    group,
    eventIds: eventRows.map((event) => event.id),
  };
}

function stateFor(trip: TripRow, link: LinkRow | null, now: Date): PlanShareLinkState {
  const active = isLiveAt(trip, link, now);
  const expiresAt = expiryFor(trip, link);
  return {
    active,
    createdAt: iso(link?.createdAt),
    expiresAt: iso(expiresAt),
    rsvpClosed: !!link?.rsvpClosedAt,
    showGoing: planShareShowsGoing(trip.preferences),
    url: active && link ? `/plan-share/${link.token}` : null,
  };
}

async function liveLink(tx: Executor, tripId: string): Promise<LinkRow | null> {
  const [row] = await tx
    .select()
    .from(planShareLinks)
    .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)))
    .orderBy(desc(planShareLinks.createdAt))
    .limit(1);
  return row ?? null;
}

async function revokeLive(tx: Executor, tripId: string): Promise<number> {
  const revoked = await tx
    .update(planShareLinks)
    .set({ revokedAt: sql`NOW()` as any })
    .where(and(eq(planShareLinks.tripId, tripId), isNull(planShareLinks.revokedAt)))
    .returning({ id: planShareLinks.id });
  return revoked.length;
}

async function insertLink(tx: Executor, tripId: string, userId: string, now: Date): Promise<LinkRow> {
  const [row] = await tx
    .insert(planShareLinks)
    .values({
      tripId,
      createdBy: userId,
      token: mintPlanShareToken(),
      createdAt: now,
    })
    .returning();
  return row;
}

/** The owner's current state. Never a separate token; the URL carries it, owner only. */
export async function getLinkState(tripId: string, _userId: string, now = new Date()): Promise<PlanShareLinkState> {
  const { trip } = await loadShareableTrip(db, tripId);
  return stateFor(trip, await liveLink(db, tripId), now);
}

/**
 * Turn the link on. Idempotent: a live, unexpired link is returned unchanged (201 only when a new row
 * is minted). An expired live row is revoked first, so the partial unique index never sees two live rows.
 */
export async function enableLink(
  tripId: string,
  userId: string,
  now = new Date(),
): Promise<{ state: PlanShareLinkState; created: boolean }> {
  const result = await db.transaction(async (tx) => {
    // Serialize two enablers on the same plan; the partial unique index is the second guard.
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip: shareable } = await loadShareableTrip(tx, tripId);
    const live = await liveLink(tx, tripId);
    if (isLiveAt(shareable, live, now)) return { state: stateFor(shareable, live, now), created: false };
    if (live) await revokeLive(tx, tripId);
    const created = await insertLink(tx, tripId, userId, now);
    return { state: stateFor(shareable, created, now), created: true };
  });
  if (result.created) {
    // The plan id only. The token is a live read grant and is NEVER written to funnel_events.
    await trackFunnelEvent({
      userId,
      tripId,
      eventType: "plan_share_link_enabled",
      funnelStage: "T7",
      eventData: { planId: tripId },
    });
  }
  return result;
}

/** Revoke the live link and mint a new one in ONE transaction. The old URL is 404 as soon as this commits. */
export async function resetLink(tripId: string, userId: string, now = new Date()): Promise<{ state: PlanShareLinkState }> {
  const state = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip } = await loadShareableTrip(tx, tripId);
    await revokeLive(tx, tripId);
    const created = await insertLink(tx, tripId, userId, now);
    return stateFor(trip, created, now);
  });
  return { state };
}

/** Turn the link off. Idempotent: nothing live means nothing changes and the old URL stays dead. */
export async function disableLink(tripId: string, _userId: string): Promise<{ revoked: boolean }> {
  const revoked = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    await loadShareableTrip(tx, tripId);
    return (await revokeLive(tx, tripId)) > 0;
  });
  return { revoked };
}

/** Close or reopen replies on the live link. Mutates `rsvp_closed_at` on the same row; no new link is minted. */
export async function setRsvpClosed(
  tripId: string,
  _userId: string,
  closed: boolean,
  now = new Date(),
): Promise<{ state: PlanShareLinkState }> {
  const state = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip } = await loadShareableTrip(tx, tripId);
    const live = await liveLink(tx, tripId);
    if (!live || !isLiveAt(trip, live, now)) throw notFound();
    const [updated] = await tx
      .update(planShareLinks)
      .set({ rsvpClosedAt: closed ? (sql`NOW()` as any) : null })
      .where(eq(planShareLinks.id, live.id))
      .returning();
    return stateFor(trip, updated, now);
  });
  return { state };
}

/**
 * Idea 17: the owner's switch. Off by default; stored on the plan (not the link), so a reset keeps the
 * choice. Needs a live link, like the replies switch. Turning it off removes the key.
 */
export async function setShowGoing(
  tripId: string,
  _userId: string,
  on: boolean,
  now = new Date(),
): Promise<{ state: PlanShareLinkState }> {
  const state = await db.transaction(async (tx) => {
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for("update");
    const { trip } = await loadShareableTrip(tx, tripId);
    const live = await liveLink(tx, tripId);
    if (!live || !isLiveAt(trip, live, now)) throw notFound();
    const [updated] = await tx
      .update(trips)
      .set({
        preferences: on
          ? sql`jsonb_set(COALESCE(${trips.preferences}, '{}'::jsonb), ${`{${PLAN_SHARE_SHOW_GOING_KEY}}`}::text[], 'true'::jsonb)`
          : sql`COALESCE(${trips.preferences}, '{}'::jsonb) - ${PLAN_SHARE_SHOW_GOING_KEY}::text`,
      } as any)
      .where(eq(trips.id, tripId))
      .returning();
    return stateFor(updated as TripRow, live, now);
  });
  return { state };
}

/** `YYYY-MM-DD` plus N days, in UTC (a calendar date has no zone; never re-read it in the server's). */
function addDays(isoDay: string, days: number): string {
  return new Date(Date.parse(`${isoDay}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The PUBLIC read (design section 6). Built FIELD BY FIELD from an allowlist, never `SELECT *`:
 * plan title, destination city, dates only when confirmed, the group, the owner's FIRST name,
 * events (title, date, time, venue NAME), the days' PUBLIC items, and a per-day count of the
 * stops it does not name (FD-4). No price, no address, no owner identity beyond the first name,
 * no trip id and no token ever enters this object.
 *
 * Every refusal is `null`: unknown, revoked, reset-away, expired, hidden occasion, ready-made
 * authoring trip and unclaimed guest plan. The route turns `null` into the one 404 body.
 */
export async function buildPublicPlanSharePayload(
  token: string,
  now = new Date(),
): Promise<PublicPlanSharePayload | null> {
  const context = await loadPublicShareContext(token, now);
  if (!context) return null;
  const { link, trip, ownerFirstName, group } = context;

  const itemRows = await db
    .select({
      id: itineraryItems.id,
      title: itineraryItems.title,
      itemType: itineraryItems.itemType,
      dayNumber: itineraryItems.dayNumber,
      startTime: itineraryItems.startTime,
      endTime: itineraryItems.endTime,
      locationName: itineraryItems.locationName,
      sourceClass: itineraryItems.sourceClass,
      eventId: itineraryItems.userExperienceId,
      sortOrder: itineraryItems.sortOrder,
    })
    .from(itineraryItems)
    .where(and(eq(itineraryItems.tripId, trip.id), isNotNull(itineraryItems.dayNumber)));

  const publicIds = new Set(itemRows.filter((item) => item.sourceClass === "public").map((item) => item.id));
  const byDay = new Map<number, typeof itemRows>();
  for (const item of itemRows) {
    const day = Number(item.dayNumber);
    if (!Number.isInteger(day) || day < 1) continue;
    const list = byDay.get(day) ?? [];
    list.push(item);
    byDay.set(day, list);
  }

  const confirmed = planDatesAreConfirmed(trip.datesConfirmedAt as any);
  const startDate = confirmed ? String(trip.startDate ?? "").slice(0, 10) : "";
  const days = Array.from(byDay.entries())
    .sort(([a], [b]) => a - b)
    .map(([dayNumber, dayItems]) => {
      const ordered = [...dayItems].sort((a, b) => {
        const ta = parseActivityTimeToMinutes(a.startTime);
        const tb = parseActivityTimeToMinutes(b.startTime);
        if (ta !== tb) return ta - tb;
        return Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0);
      });
      const { shown, hidden } = partitionShareStops(ordered, (id) => publicIds.has(id));
      const items: PublicPlanShareItem[] = shown.map((item) => ({
        id: item.id,
        title: item.title,
        startTime: item.startTime ?? null,
        endTime: item.endTime ?? null,
        locationName: item.locationName ?? null,
        kind: item.itemType ?? null,
        ...(item.eventId ? { eventId: item.eventId } : {}),
      }));
      return {
        dayNumber,
        label: `Day ${dayNumber}`,
        ...(confirmed && startDate ? { date: addDays(startDate, dayNumber - 1) } : {}),
        items,
        ...localCountEntry(hidden),
      };
    });

  const eventRows = await db
    .select({
      id: userExperiences.id,
      title: userExperiences.title,
      eventDate: userExperiences.eventDate,
      startTime: userExperiences.startTime,
      location: userExperiences.location,
      status: userExperiences.status,
    })
    .from(userExperiences)
    .where(eq(userExperiences.tripId, trip.id));
  const events: PublicPlanShareEvent[] = eventRows
    .filter((event) => event.status !== "cancelled" && !!event.title)
    .map((event) => ({
      id: event.id,
      title: String(event.title),
      date: event.eventDate ? String(event.eventDate).slice(0, 10) : null,
      startTime: event.startTime ?? null,
      // The venue NAME only. `venueAddress` is withheld (Decision D12).
      venueName: event.location ?? null,
    }));

  const statusRows = await db
    .select({ status: planShareRsvps.status, n: sql<number>`count(*)::int` })
    .from(planShareRsvps)
    .where(eq(planShareRsvps.tripId, trip.id))
    .groupBy(planShareRsvps.status);
  const countFor = (status: string): number =>
    Number((statusRows.find((row) => row.status === status)?.n as number | undefined) ?? 0);

  // Idea 17: first names of the Going replies, only when the owner turned it on.
  const goingNames = planShareShowsGoing(trip.preferences)
    ? planShareGoingNames(
        await db
          .select({ name: planShareRsvps.name, status: planShareRsvps.status })
          .from(planShareRsvps)
          .where(and(eq(planShareRsvps.tripId, trip.id), eq(planShareRsvps.status, "going")))
          .orderBy(planShareRsvps.createdAt),
      )
    : null;

  const publicGroup: PublicPlanGroup = group === "plain_plan" ? "trips" : group;
  const retentionDays = await readGuestDataRetentionDays();

  return {
    plan: {
      title: String(trip.title ?? "Your plan"),
      destinationCity: String(trip.destination ?? "").split(",")[0].trim() || null,
      ...(confirmed && startDate ? { startDate, endDate: String(trip.endDate ?? "").slice(0, 10) } : {}),
      datesConfirmed: confirmed,
      group: publicGroup,
    },
    ownerFirstName,
    events,
    days,
    rsvpSummary: {
      going: countFor("going"),
      maybe: countFor("maybe"),
      declined: countFor("declined"),
    },
    ...(goingNames ? { going: goingNames } : {}),
    rsvpOpen: !link.rsvpClosedAt,
    // The heart rail ships in Batch 3. Until then the public page says nothing can be liked.
    heartsEnabled: false,
    ...(retentionDays != null ? { retentionDays } : {}),
  };
}
