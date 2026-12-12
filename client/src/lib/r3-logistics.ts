/**
 * The planning board's read of the shared stop-facts contract (shared/stop-logistics.ts): too tight, leg status,
 * hours and party, from the stops and legs the plan read already sent. Pure; it changes no stored leg.
 *
 * `r3LegRows` is what the day view draws between stops and what the column cards read their too-tight note from.
 */
import {
  estimateTravel,
  gettingThereLegLine,
  tooTightNote,
  type GettingThere,
  type LegLineText,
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
    bookable: !!(stop?.providerServiceId || stop?.serviceId || stop?.affiliateBooking?.bookingToken || stop?.affiliateProductId),
    dateIso: /^\d{4}-\d{2}-\d{2}$/.test(String(col.dateKey ?? "")) ? String(col.dateKey) : null,
    source: stop?.sourceDetails ?? null,
    weekdayDescriptions: hours?.value?.weekdayDescriptions ?? null,
  });
}

function storedLegs(legs: readonly any[]): StoredLeg[] {
  return legs
    .filter((l) => l?.fromActivityId && l?.toActivityId)
    .map((l) => {
      // The plan read sends `durationMin`; older shapes sent the other two.
      const n = Number(l.durationMin ?? l.durationMinutes ?? l.estimatedDurationMinutes);
      return { fromId: String(l.fromActivityId), toId: String(l.toActivityId), minutes: Number.isFinite(n) && n > 0 ? n : null, routed: l.routed === true || (!!l.routed && typeof l.routed === "object"), mode: l.mode ?? null };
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
  // A pair with no stored leg is timed from our own coordinates (straight line, shown as "est."); never Google.
  return planLogistics({ stops, legs: storedLegs(input.legs), party: input.party, estimate: estimateTravel });
}

/** A leg's status as a row can say it. */
export function r3LegStatus(leg: ChainedLeg): "pickup_included" | "timed" | "not_checked" {
  return leg.kind === "pickup_included" ? "pickup_included" : leg.kind === "travel" ? "timed" : "not_checked";
}

/** One leg as the board draws it, keyed by the stop it arrives at. */
export interface R3LegRow {
  fromId: string;
  toId: string;
  day: number;
  gettingThere: GettingThere;
  line: LegLineText;
  /** N52 when the gap before this stop is shorter than the travel into it; null otherwise. */
  tight: string | null;
  /** The gap could not be checked: the leg has no time, or a stop has none. */
  unverified: boolean;
}

/** Every leg on the board, by the id of the stop it arrives at. The plan's own legs are `days[].transports`. */
export function r3LegRows(data: any, columns: readonly BoardColumn[]): Map<string, R3LegRow> {
  const legs = (Array.isArray(data?.days) ? data.days : []).flatMap((d: any) => (Array.isArray(d?.transports) ? d.transports : []));
  const board = r3BoardLogistics({ columns: columns.filter((c) => c.day >= 1), legs, party: { adults: null, kids: null, petCount: null } });
  const names = new Map<string, string>();
  for (const col of columns) for (const s of col.stops) names.set(String(s?.id ?? ""), String(s?.name ?? s?.title ?? ""));
  const tight = new Map(board.tight.map((t) => [t.toId, t] as const));
  const unverified = new Set(board.unverified.filter((u) => u.reason === "no_leg_time").map((u) => u.toId));
  const out = new Map<string, R3LegRow>();
  for (const leg of board.legs) {
    const t = tight.get(leg.toId);
    out.set(leg.toId, {
      fromId: leg.fromId,
      toId: leg.toId,
      day: leg.dayNumber,
      gettingThere: leg.gettingThere,
      line: gettingThereLegLine(leg.gettingThere),
      // A pickup counts no travel, so a clash there is an overlap, which has its own note.
      tight: t && t.legMinutes > 0 ? tooTightNote(names.get(leg.fromId) || "the last stop", t.legMinutes) : null,
      unverified: unverified.has(leg.toId),
    });
  }
  return out;
}
