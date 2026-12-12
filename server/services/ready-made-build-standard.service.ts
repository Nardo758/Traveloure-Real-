/**
 * The server's reads for the ready-made build standard (`@shared/ready-made-build-standard`). The rule itself is the
 * shared pure function; this file only gathers what it reads: the stored hours and timed-entry facts of the build's
 * stops, the prices of the other approved plans in the city, and the minimum score from admin config.
 *
 * Each read that fails is logged and treated as "nothing stored": a stop with no stored hours can never trip the
 * closing rule, and a price with nothing to compare with is not judged. A failed read never invents a block.
 */
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { readyMadeTrips } from "@shared/schema";
import {
  evaluateBuildStandard,
  parseMinQualityScore,
  READY_MADE_MIN_QUALITY_SCORE_SETTING,
  type BuildStandardInput,
  type BuildStandardResult,
  type BuildStandardStop,
} from "@shared/ready-made-build-standard";
import type { ReachLeg } from "@shared/leg-reachability";

/** The minimum quality score to submit: admin config (`platform_settings`), else the default. */
export async function getReadyMadeMinQualityScore(): Promise<number> {
  try {
    const r = await db.execute(sql`SELECT setting_value FROM platform_settings WHERE setting_key = ${READY_MADE_MIN_QUALITY_SCORE_SETTING} LIMIT 1`);
    return parseMinQualityScore((r.rows?.[0] as any)?.setting_value ?? null);
  } catch (err) {
    console.error(`[ready-made] read failed for ${READY_MADE_MIN_QUALITY_SCORE_SETTING}, using the default:`, err);
    return parseMinQualityScore(null);
  }
}

/** Stored official or person-checked weekly hours, and timed-entry facts, for the build's stops. Never Google's. */
async function standardFacts(tripId: string, market: string | null): Promise<Pick<BuildStandardInput, "hoursByStop" | "timedEntryStopIds">> {
  try {
    const { feasibilityFactsForTrip } = await import("./content-facts/place-facts.service");
    const facts = await feasibilityFactsForTrip(tripId, market);
    const hoursByStop = new Map<string, readonly string[]>();
    facts.hours.forEach((list, itemId) => {
      // Year-round facts only: a build has no dates, so a seasonal fact cannot be placed on a day.
      const fact = list.find((h) => !!h.sourceKind && !h.season);
      if (fact) hoursByStop.set(itemId, fact.weekdayDescriptions);
    });
    return { hoursByStop, timedEntryStopIds: new Set(Array.from(facts.timedEntry.keys())) };
  } catch (err) {
    console.error("[ready-made] build standard: stored facts read failed, treating as none:", err);
    return { hoursByStop: new Map(), timedEntryStopIds: new Set() };
  }
}

/** Price per day, in cents, of the other approved, active plans in the same city. */
async function comparablePerDayCents(listingId: string | null, market: string | null): Promise<number[]> {
  if (!market) return [];
  try {
    const rows = await db
      .select({ priceCents: readyMadeTrips.priceCents, durationDays: readyMadeTrips.durationDays })
      .from(readyMadeTrips)
      .where(and(
        eq(readyMadeTrips.market, market),
        eq(readyMadeTrips.status, "approved"),
        eq(readyMadeTrips.active, true),
        isNotNull(readyMadeTrips.priceCents),
        ...(listingId ? [ne(readyMadeTrips.id, listingId)] : []),
      ));
    return (Array.isArray(rows) ? rows : [])
      .filter((r: any) => Number(r?.priceCents) > 0 && Number(r?.durationDays) >= 1)
      .map((r: any) => Number(r.priceCents) / Number(r.durationDays));
  } catch (err) {
    console.error("[ready-made] build standard: comparable prices read failed, price sense not judged:", err);
    return [];
  }
}

export async function loadBuildStandard(
  listing: BuildStandardInput["listing"] & { id?: string | null; sourceTripId: string },
  stops: readonly BuildStandardStop[],
  legs: readonly ReachLeg[],
): Promise<BuildStandardResult> {
  const [facts, comparable, minimumScore] = await Promise.all([
    standardFacts(listing.sourceTripId, listing.market ?? null),
    comparablePerDayCents(listing.id ?? null, listing.market ?? null),
    getReadyMadeMinQualityScore(),
  ]);
  return evaluateBuildStandard({ listing, stops, legs, ...facts, comparablePerDayCents: comparable, minimumScore });
}
