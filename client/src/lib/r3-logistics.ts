/**
 * The planning board's read of the shared stop-facts contract (shared/stop-logistics.ts): too tight, leg status,
 * hours and party, from the stops and legs the plan read already sent. Pure; it changes no stored leg.
 *
 * Nothing here is drawn yet beyond the "Pickup included" leg line: the board's "too tight" wording (P4) is not approved.
 */
import {
  planLogistics,
  resolveStopFacts,
  type ChainedLeg,
  type PlanLogistics,
  type PlanParty,
  type StopFacts,
  type StoredLeg,
} from "@shared/stop-logistics";

export interface BoardColumn {
  day: number;
  dateKey?: string | null;
  stops: readonly any[];
}

/** One board stop as the contract reads it. The day and date come from the column it sits in. */
export function r3StopFacts(stop: any, col: Pick<BoardColumn, "day" | "dateKey">, placeFacts?: readonly any[]): StopFacts {
  const hours = (placeFacts ?? []).find((f) => f?.factType === "hours" && Array.isArray(f?.value?.weekdayDescriptions));
  return resolveStopFacts({
    item: {
      id: String(stop?.id ?? ""),
      title: stop?.name ?? stop?.title ?? "",
      dayNumber: col.day >= 1 ? col.day : null,
      startTime: stop?.startTime ?? stop?.time ?? null,
      endTime: stop?.endTime ?? null,
      durationMinutes: stop?.durationMinutes ?? null,
      itemType: stop?.itemType ?? stop?.type ?? null,
      latitude: stop?.lat ?? stop?.latitude ?? null,
      longitude: stop?.lng ?? stop?.longitude ?? null,
      coordSource: stop?.coordSource ?? null,
      bookingId: stop?.booking?.id ?? stop?.bookingId ?? null,
      routingStatus: stop?.routingStatus ?? null,
      locked: stop?.locked === true,
      origin: stop?.origin ?? null,
      contentType: stop?.contentType ?? null,
    },
    dateIso: /^\d{4}-\d{2}-\d{2}$/.test(String(col.dateKey ?? "")) ? String(col.dateKey) : null,
    source: stop?.sourceDetails ?? null,
    weekdayDescriptions: hours?.value?.weekdayDescriptions ?? null,
  });
}

function storedLegs(legs: readonly any[]): StoredLeg[] {
  return legs
    .filter((l) => l?.fromActivityId && l?.toActivityId)
    .map((l) => {
      const n = Number(l.durationMinutes ?? l.estimatedDurationMinutes);
      return { fromId: String(l.fromActivityId), toId: String(l.toActivityId), minutes: Number.isFinite(n) && n > 0 ? n : null, routed: l.routed === true };
    });
}

/** The whole board through the contract: chained legs, too-tight pairs, hours and party findings. */
export function r3BoardLogistics(input: {
  columns: readonly BoardColumn[];
  legs: readonly any[];
  party: PlanParty;
  placeFacts?: Record<string, readonly any[] | undefined>;
}): PlanLogistics {
  const stops = input.columns.flatMap((col) => col.stops.map((s) => r3StopFacts(s, col, input.placeFacts?.[String(s?.id ?? "")])));
  return planLogistics({ stops, legs: storedLegs(input.legs), party: input.party });
}

/** A leg's status as a row can say it. */
export function r3LegStatus(leg: ChainedLeg): "pickup_included" | "timed" | "not_checked" {
  return leg.kind === "pickup_included" ? "pickup_included" : leg.kind === "travel" ? "timed" : "not_checked";
}
