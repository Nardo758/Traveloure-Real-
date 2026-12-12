/**
 * The adaptive AI planner's pre-pay preview, built from facts already read (Leon, Dec 11 2026; board D1, D3, D8).
 * Pure: no database, no network, no amount. The loader is server/services/ai-planner-preview.service.ts.
 */
import { lastAdmissionForDate, parseClosedDates, closedOnDate, parseTimedEntryRequired } from "./feasibility-facts";
import {
  planAnchors,
  planLogistics,
  resolveStopFacts,
  STOP_SOURCE_KIND_VALUES,
  type PlanAnchor,
  type PlanLogistics,
  type PlanParty,
  type StopFacts,
  type StoredLeg,
} from "./stop-logistics";
import { aiPlannerPrice, classifyPlanState, type AiPlannerPrice, type DaySlots, type PlanStateResult } from "./plan-state";
import type { StopSourceDetails } from "./stop-source-details";

export interface PreviewTrip {
  startDate: string | Date | null;
  endDate: string | Date | null;
  datesConfirmedAt: unknown;
  adults: number | null;
  kids: number | null;
  petCount: number | null;
}

interface FactLike {
  factType: string;
  value?: any;
}

export interface AiPlannerPreview {
  state: PlanStateResult["state"];
  level: PlanStateResult["level"];
  dayCount: number;
  datesChosen: boolean;
  kept: {
    stops: number;
    booked: number;
    locked: number;
    expert: number;
    anchors: Array<Pick<PlanAnchor, "kind" | "label">>;
  };
  add: { openSlots: number; openMeals: number; estimatedStops: number };
  checked: {
    hoursOk: number;
    hoursIssues: number;
    hoursNotChecked: number;
    tooTight: number;
    legsChecked: number;
    legsNotChecked: number;
    pickupsIncluded: number;
    partyIssues: number;
    petsNotChecked: number;
    unpinned: number;
  };
  sourceMix: {
    /** The order a run looks in. The mix of a result is not known before the run. */
    order: readonly string[];
    onPlan: { fromOurCatalog: number; typedByHand: number };
    googleNeedsCoordinates: true;
    uncheckedHoursLabelled: true;
  };
  price: AiPlannerPrice | null;
  /** Each day's open slots and meals, for the day board's slot-aware add. */
  slots?: DaySlots[];
  /** The neighborhood the plan is built around, when one is set. */
  areaAnchor?: { id: string; label: string } | null;
  /** Set inside the 24 hours after a paid run on this plan: another run costs nothing until then. */
  freeRerunUntil?: string | null;
}

function isoDay(v: string | Date | null): string | null {
  if (!v) return null;
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Every stop of the plan as the shared contract reads it. Pure. */
export function previewStopFacts(input: {
  trip: PreviewTrip;
  items: readonly any[];
  facts: Record<string, readonly FactLike[] | undefined>;
  sourceDetails: Record<string, StopSourceDetails | undefined>;
}): { stops: StopFacts[]; dayCount: number | null; datesChosen: boolean } {
  const start = isoDay(input.trip.startDate);
  const end = isoDay(input.trip.endDate);
  const datesChosen = Boolean(input.trip.datesConfirmedAt) && !!start;
  const span = start && end ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1 : null;
  const stops = input.items.map((item) => {
    const day = Number.isInteger(item.dayNumber) && item.dayNumber > 0 ? (item.dayNumber as number) : null;
    const dateIso = datesChosen && day != null ? addDays(start as string, day - 1) : null;
    const facts = input.facts[item.id] ?? [];
    const hours = facts.find((f) => f.factType === "hours" && Array.isArray(f.value?.weekdayDescriptions));
    const closed = dateIso
      ? facts.some((f) => {
          if (f.factType !== "closed_dates") return false;
          const v = parseClosedDates(f.value);
          return !!v && closedOnDate(v, dateIso);
        })
      : false;
    const lastAdmission = dateIso ? lastAdmissionForDate(facts.filter((f) => f.factType === "last_admission").map((f) => f.value), dateIso) : null;
    const timed = facts.some((f) => f.factType === "timed_entry_required" && parseTimedEntryRequired(f.value) != null);
    return resolveStopFacts({
      item,
      dateIso,
      source: input.sourceDetails[item.id] ?? null,
      weekdayDescriptions: hours?.value?.weekdayDescriptions ?? null,
      closedOnDate: closed,
      lastAdmissionMin: lastAdmission,
      timedEntryRequired: timed,
    });
  });
  return { stops, dayCount: span != null && span > 0 ? span : null, datesChosen };
}

/** The preview from facts already read. Pure: the tests build it with no database. */
export function buildAiPlannerPreview(input: {
  trip: PreviewTrip;
  items: readonly any[];
  legs: readonly StoredLeg[];
  facts: Record<string, readonly FactLike[] | undefined>;
  sourceDetails: Record<string, StopSourceDetails | undefined>;
  area?: { label: string; point: { lat: number; lng: number } | null } | null;
  boughtReadyMade: boolean;
  price: AiPlannerPrice | null;
}): { preview: AiPlannerPreview; logistics: PlanLogistics; stops: StopFacts[]; state: PlanStateResult; anchors: PlanAnchor[] } {
  const { stops, dayCount, datesChosen } = previewStopFacts(input);
  const stayStop = stops.find((s) => s.kind === "stay");
  const anchors = planAnchors({ stay: stayStop ? { label: stayStop.title, point: stayStop.point } : null, area: input.area ?? null, stops });
  const state = classifyPlanState({ boughtReadyMade: input.boughtReadyMade, dayCount, stops, anchors });
  const party: PlanParty = { adults: input.trip.adults, kids: input.trip.kids, petCount: input.trip.petCount };
  const logistics = planLogistics({ stops, legs: input.legs, party });
  const inDays = stops.filter((s) => s.dayNumber != null && s.kind !== "stay" && s.kind !== "transport");
  const count = (reason: StopFacts["fixed"]) => inDays.filter((s) => s.fixed === reason).length;
  const fromCatalog = inDays.filter((s) => input.sourceDetails[s.id]).length;
  const preview: AiPlannerPreview = {
    state: state.state,
    level: state.level,
    dayCount: state.dayCount,
    datesChosen,
    kept: {
      stops: inDays.length,
      booked: count("booked"),
      locked: count("locked"),
      expert: count("expert"),
      anchors: anchors.map((a) => ({ kind: a.kind, label: a.label })),
    },
    // An estimate: one stop per open slot and meal. A full plan adds none; the run re-orders and checks.
    add: { openSlots: state.openSlots, openMeals: state.openMeals, estimatedStops: state.state === "full" || state.state === "ready_made" ? 0 : state.openSlots + state.openMeals },
    checked: {
      hoursOk: logistics.hours.ok,
      hoursIssues: logistics.hours.issues.length,
      hoursNotChecked: logistics.hours.notChecked.length,
      tooTight: logistics.tight.length,
      legsChecked: logistics.legsChecked,
      legsNotChecked: logistics.legsNotChecked,
      pickupsIncluded: logistics.pickupsIncluded,
      partyIssues: logistics.party.issues.length,
      petsNotChecked: logistics.party.petsNotChecked.length,
      unpinned: logistics.unpinned.length,
    },
    sourceMix: {
      order: STOP_SOURCE_KIND_VALUES,
      onPlan: { fromOurCatalog: fromCatalog, typedByHand: inDays.length - fromCatalog },
      googleNeedsCoordinates: true,
      uncheckedHoursLabelled: true,
    },
    price: input.price,
  };
  return { preview, logistics, stops, state, anchors };
}

export interface AiPlannerPriceDeps {
  flatCents: () => Promise<number>;
  coveredByTripPass: (tripId: string) => Promise<boolean>;
}

/** The one flat price for a plan: the admin band, or 0 under a Trip Pass (all four levels). */
export async function resolveAiPlannerPrice(tripId: string, deps: AiPlannerPriceDeps): Promise<AiPlannerPrice> {
  const [flatCents, covered] = await Promise.all([deps.flatCents(), deps.coveredByTripPass(tripId)]);
  return aiPlannerPrice({ flatCents, coveredByTripPass: covered });
}
