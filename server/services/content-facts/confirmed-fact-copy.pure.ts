/**
 * Pure. Which stop facts ride with a bought ready-made, and the copy of one (Leon, Dec 11 2026).
 * Only a fact the expert confirmed is carried: origin `expert_nugget`, verified by a person, tagged, not superseded
 * and still live. The copy keeps the expert's dates (confirmed on, shown until) and names the row it came from.
 */
import crypto from "node:crypto";
import { isFactLive } from "@shared/content-facts";
import type { placeFacts } from "@shared/schema";

type FactRow = typeof placeFacts.$inferSelect;
type FactInsert = typeof placeFacts.$inferInsert;

export function carriesToBuyer(row: FactRow, now: Date = new Date()): boolean {
  return (
    row.origin === "expert_nugget" &&
    row.verifiedAt != null &&
    !!row.verifiedBy &&
    row.sourceClass != null &&
    !row.supersededBy &&
    isFactLive(row, now)
  );
}

export function buildCopiedConfirmedFact(row: FactRow, toTripId: string, toItemId: string): FactInsert {
  return {
    id: crypto.randomUUID(),
    placeRefKind: row.placeRefKind,
    placeRef: row.placeRef,
    placeLat: row.placeLat,
    placeLng: row.placeLng,
    market: row.market,
    need: row.need,
    factType: row.factType,
    value: { ...((row.value as Record<string, unknown>) ?? {}), copiedFromFactId: row.id },
    origin: row.origin,
    sourceId: null,
    sourceUrl: null,
    license: null,
    verifiedBy: row.verifiedBy,
    verifiedAt: row.verifiedAt,
    fetchedAt: row.fetchedAt,
    expiresAt: row.expiresAt,
    costCents: "0",
    planId: toTripId,
    itineraryItemId: toItemId,
    sourceClass: row.sourceClass,
    reuseClass: row.reuseClass,
    officialSourceFactId: row.officialSourceFactId,
  };
}

/** The copies for one purchase: every carried fact whose stop was copied, pointed at the buyer's stop. */
export function copiesForClone(rows: readonly FactRow[], toTripId: string, itemIdMap: ReadonlyMap<string, string>, now: Date = new Date()): FactInsert[] {
  const out: FactInsert[] = [];
  for (const r of rows) {
    if (!carriesToBuyer(r, now)) continue;
    const toItemId = r.itineraryItemId ? itemIdMap.get(r.itineraryItemId) : undefined;
    if (toItemId) out.push(buildCopiedConfirmedFact(r, toTripId, toItemId));
  }
  return out;
}
