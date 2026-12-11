/**
 * Stop facts and logistics: the ONE contract the planning board, the leg math, the "too tight" check and the AI
 * planner read a plan through (Leon, Dec 11 2026). Re-exported from `shared/getting-there.ts`.
 *
 * Pure. No database, no network. It restates none of the rules that already have a home:
 *   - when a stop is left: `departure` (shared/leg-reachability.ts)
 *   - a day's opening hours from the stored hours fact: `parseDayHours` (shared/optimizer-lead.ts)
 *   - a licensed cover photo and the pickup fields: shared/stop-source-details.ts
 *
 * An absent fact is "not checked", never a pass and never a guess: hours nobody stored read "Hours not checked
 * yet" (Q7), a leg with no minutes is counted as not checked, and a party nobody stated is not a party of one.
 */
import { departure, wallClockMinutes, type DepartureBasis } from "./leg-reachability";
import { parseDayHours } from "./optimizer-lead";
import type { StopSourceDetails, StopSourcePhoto, StopSourceTransport } from "./stop-source-details";

export interface LogisticsPoint {
  lat: number;
  lng: number;
}

/** A finite lat/lng pair, or null. A half coordinate is no coordinate. */
export function logisticsPoint(lat: unknown, lng: unknown): LogisticsPoint | null {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const a = Number(lat);
  const b = Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
}

/** Why no machine may move or remove a stop. */
export type StopFixedReason = "booked" | "locked" | "expert";
export type StopKind = "stop" | "meal" | "stay" | "transport";

export interface StopHours {
  /** false: nothing stored that can be read for this stop's day. Shown as "Hours not checked yet", never hidden. */
  checked: boolean;
  /** Closed that weekday, or on a stored closed date. */
  closedDay: boolean;
  /** Open ranges for the stop's day, in minutes after midnight. Empty when not known. */
  ranges: Array<[number, number]>;
  lastAdmissionMin: number | null;
  timedEntryRequired: boolean;
  /** A timed-entry slot is already held (a booking on the stop). */
  slotHeld: boolean;
}

export interface StopFacts {
  id: string;
  title: string;
  dayNumber: number | null;
  /** The stop's own date, when the plan's dates are chosen. */
  dateIso: string | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  kind: StopKind;
  point: LogisticsPoint | null;
  /** The point came from Google. It is still a point (Q8); the flag is carried so a renderer can decide. */
  pointFromGoogle: boolean;
  transport: StopSourceTransport | null;
  /** Where the stop's own transport collects the party, when that is not the stop itself. */
  pickupPoint: LogisticsPoint | null;
  /** Where the stop ends, when that is not where it starts. The next leg starts here. */
  dropOffPoint: LogisticsPoint | null;
  hours: StopHours;
  fixed: StopFixedReason | null;
  /** The stop is an event the plan can be built around. */
  isEvent: boolean;
  minParty: number | null;
  maxParty: number | null;
  /** null: nothing says either way. */
  petsAllowed: boolean | null;
  photo: StopSourcePhoto | null;
}

export interface StopFactsInput {
  item: {
    id: string;
    title?: string | null;
    name?: string | null;
    dayNumber?: number | null;
    startTime?: string | null;
    endTime?: string | null;
    durationMinutes?: number | null;
    itemType?: string | null;
    latitude?: unknown;
    longitude?: unknown;
    coordSource?: string | null;
    bookingId?: string | null;
    routingStatus?: string | null;
    lockedAt?: unknown;
    locked?: boolean;
    origin?: string | null;
    expertNote?: string | null;
    contentType?: string | null;
    minParticipants?: number | null;
    maxParticipants?: number | null;
  };
  dateIso?: string | null;
  source?: StopSourceDetails | null;
  /** The stored hours fact's `weekdayDescriptions`, when one exists. */
  weekdayDescriptions?: readonly string[] | null;
  /** A stored closed-dates fact covers the stop's date. */
  closedOnDate?: boolean;
  lastAdmissionMin?: number | null;
  timedEntryRequired?: boolean;
  pickupPoint?: LogisticsPoint | null;
  dropOffPoint?: LogisticsPoint | null;
  petsAllowed?: boolean | null;
}

const GOOGLE_COORD = new Set(["places", "geocode_google", "google"]);

function positiveInt(v: unknown): number | null {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** The stop's hours for its own day. Hours that exist for a day nobody chose are not a check. */
export function stopHoursFor(input: Pick<StopFactsInput, "dateIso" | "weekdayDescriptions" | "closedOnDate" | "lastAdmissionMin" | "timedEntryRequired"> & { slotHeld?: boolean }): StopHours {
  const base: StopHours = {
    checked: false,
    closedDay: false,
    ranges: [],
    lastAdmissionMin: input.lastAdmissionMin ?? null,
    timedEntryRequired: input.timedEntryRequired === true,
    slotHeld: input.slotHeld === true,
  };
  if (input.closedOnDate === true) return { ...base, checked: true, closedDay: true };
  const date = input.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.dateIso) ? new Date(`${input.dateIso}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || !input.weekdayDescriptions?.length) return base;
  const day = parseDayHours(input.weekdayDescriptions, date.getUTCDay());
  if (!day) return base;
  if (day.kind === "closed") return { ...base, checked: true, closedDay: true };
  if (day.kind === "open24") return { ...base, checked: true, ranges: [[0, 24 * 60]] };
  return { ...base, checked: true, ranges: day.ranges };
}

/** One stop, read once. Every consumer takes this shape and none reads the item row again. */
export function resolveStopFacts(input: StopFactsInput): StopFacts {
  const it = input.item;
  const booked = Boolean(it.bookingId) || it.routingStatus === "purchased";
  const fixed: StopFixedReason | null = booked
    ? "booked"
    : it.lockedAt || it.locked === true
      ? "locked"
      : it.origin === "expert" || (typeof it.expertNote === "string" && it.expertNote.trim())
        ? "expert"
        : null;
  const type = String(it.itemType ?? "").toLowerCase();
  const kind: StopKind = type === "meal" ? "meal" : type === "accommodation" ? "stay" : type === "transport" ? "transport" : "stop";
  const duration = positiveInt(it.durationMinutes) ?? positiveInt(input.source?.durationMinutes);
  return {
    id: String(it.id),
    title: String(it.title ?? it.name ?? "").trim(),
    dayNumber: Number.isInteger(it.dayNumber) && (it.dayNumber as number) > 0 ? (it.dayNumber as number) : null,
    dateIso: input.dateIso ?? null,
    startTime: it.startTime ?? null,
    endTime: it.endTime ?? null,
    durationMinutes: duration,
    kind,
    point: logisticsPoint(it.latitude, it.longitude),
    pointFromGoogle: GOOGLE_COORD.has(String(it.coordSource ?? "")),
    transport: input.source?.transport ?? null,
    pickupPoint: input.pickupPoint ?? null,
    dropOffPoint: input.dropOffPoint ?? null,
    hours: stopHoursFor({ ...input, slotHeld: booked }),
    fixed,
    isEvent: it.contentType === "city_event" || it.contentType === "event",
    minParty: positiveInt(it.minParticipants),
    maxParty: positiveInt(it.maxParticipants),
    petsAllowed: input.petsAllowed ?? null,
    photo: input.source?.photo ?? null,
  };
}

// ---- Legs ----

export const PICKUP_INCLUDED_LABEL = "Pickup included";

/** A hotel pickup collects the party where they are staying, so there is no leg to travel to the stop. */
export function pickupReplacesInboundLeg(t: StopSourceTransport | null | undefined): boolean {
  return !!t && t.pickupType === "hotel" && t.state !== "not_included";
}

export interface StoredLeg {
  fromId: string;
  toId: string;
  minutes: number | null;
  routed?: boolean;
}

export type ChainedLegKind = "pickup_included" | "travel" | "not_checked";
export type LegEndKind = "stop" | "drop_off" | "pickup_point";
export type LegNotCheckedReason = "no_leg" | "no_point" | "moved_end";

export interface ChainedLeg {
  dayNumber: number;
  fromId: string;
  toId: string;
  kind: ChainedLegKind;
  /** Travel minutes to count. null for a pickup and for a leg nobody has timed. */
  minutes: number | null;
  routed: boolean;
  originKind: LegEndKind;
  origin: LogisticsPoint | null;
  destinationKind: LegEndKind;
  destination: LogisticsPoint | null;
  label: string | null;
  notChecked: LegNotCheckedReason | null;
}

const SAME_PLACE_METRES = 75;

export function metresBetween(a: LogisticsPoint, b: LogisticsPoint): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function moved(own: LogisticsPoint | null, other: LogisticsPoint | null): boolean {
  return !!other && (!own || metresBetween(own, other) > SAME_PLACE_METRES);
}

function sortKey(s: StopFacts): number {
  return wallClockMinutes(s.startTime) ?? Number.MAX_SAFE_INTEGER;
}

/** A day's stops that take part in leg math, in the order they happen. Input order breaks ties and holds untimed stops. */
export function dayOrder(stops: readonly StopFacts[], dayNumber: number): StopFacts[] {
  return stops
    .map((s, i) => ({ s, i }))
    .filter((x) => x.s.dayNumber === dayNumber && x.s.kind !== "stay")
    .sort((a, b) => sortKey(a.s) - sortKey(b.s) || a.i - b.i)
    .map((x) => x.s);
}

/**
 * The legs between a day's adjacent stops.
 *   - Into a stop with hotel pickup: no travel leg. It reads "Pickup included" and counts no minutes.
 *   - Out of a stop that ends somewhere else: the leg starts from the drop-off point.
 *   - Into a stop that collects at a station or meeting point: the leg ends at that point.
 * A stored leg's minutes are used only when both ends are the stops' own points, since that is what it timed. When
 * an end moved, `estimate` is asked (our own routing); with no answer the leg is not checked. Never Google.
 */
export function chainDayLegs(
  stops: readonly StopFacts[],
  legs: readonly StoredLeg[],
  dayNumber: number,
  estimate?: (from: LogisticsPoint, to: LogisticsPoint) => number | null,
): ChainedLeg[] {
  const ordered = dayOrder(stops, dayNumber);
  const stored = new Map(legs.map((l) => [`${l.fromId}>${l.toId}`, l] as const));
  const out: ChainedLeg[] = [];
  for (let i = 0; i + 1 < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[i + 1];
    const fromDropOff = moved(a.point, a.dropOffPoint);
    const origin = fromDropOff ? a.dropOffPoint : a.point;
    const originKind: LegEndKind = fromDropOff ? "drop_off" : "stop";
    const base = { dayNumber, fromId: a.id, toId: b.id, originKind, origin };
    if (pickupReplacesInboundLeg(b.transport)) {
      out.push({ ...base, kind: "pickup_included", minutes: null, routed: false, destinationKind: "stop", destination: b.point, label: PICKUP_INCLUDED_LABEL, notChecked: null });
      continue;
    }
    const toPickup = b.transport?.state !== "not_included" && !!b.transport?.pickupType && moved(b.point, b.pickupPoint);
    const destination = toPickup ? b.pickupPoint : b.point;
    const destinationKind: LegEndKind = toPickup ? "pickup_point" : "stop";
    const ends = { destinationKind, destination, label: null };
    const leg = stored.get(`${a.id}>${b.id}`);
    let minutes: number | null = null;
    let routed = false;
    let notChecked: LegNotCheckedReason | null = null;
    if (!fromDropOff && !toPickup) {
      const m = Number(leg?.minutes);
      if (leg && leg.minutes != null && Number.isFinite(m) && m > 0) {
        minutes = m;
        routed = leg.routed === true;
      } else notChecked = !a.point || !b.point ? "no_point" : "no_leg";
    } else if (!origin || !destination) notChecked = "no_point";
    else {
      const m = estimate ? estimate(origin, destination) : null;
      if (m != null && Number.isFinite(m) && m > 0) minutes = Math.round(m);
      else notChecked = "moved_end";
    }
    out.push({ ...base, ...ends, kind: minutes != null ? "travel" : "not_checked", minutes, routed, notChecked });
  }
  return out;
}

// ---- Too tight ----

export interface TightPair {
  dayNumber: number;
  fromId: string;
  toId: string;
  /** 0 for a pickup: the party only has to be free by the pickup time. */
  legMinutes: number;
  gapMinutes: number;
  shortByMinutes: number;
  basis: DepartureBasis;
  routed: boolean;
}

/**
 * The end of A plus the leg, against the start of B. The end of A is its end time, else its start plus its
 * duration, else its start alone (the weaker check, and still true). A pair with no leg minutes or no times is
 * counted as not checked, never as fine.
 */
export function tooTightPairs(stops: readonly StopFacts[], chained: readonly ChainedLeg[]): { tight: TightPair[]; checked: number; notChecked: number; pickups: number } {
  const byId = new Map(stops.map((s) => [s.id, s] as const));
  const tight: TightPair[] = [];
  let checked = 0;
  let notChecked = 0;
  let pickups = 0;
  for (const leg of chained) {
    const a = byId.get(leg.fromId);
    const b = byId.get(leg.toId);
    if (leg.kind === "pickup_included") pickups += 1;
    const leave = a ? departure({ id: a.id, title: a.title, dayNumber: a.dayNumber, startTime: a.startTime, endTime: a.endTime, durationMinutes: a.durationMinutes }) : null;
    const arrive = b ? wallClockMinutes(b.startTime) : null;
    if (leg.kind === "not_checked" || !leave || arrive == null) {
      notChecked += 1;
      continue;
    }
    checked += 1;
    const legMinutes = leg.kind === "pickup_included" ? 0 : (leg.minutes as number);
    const gap = arrive - leave.at;
    if (legMinutes > gap) {
      tight.push({ dayNumber: leg.dayNumber, fromId: leg.fromId, toId: leg.toId, legMinutes, gapMinutes: gap, shortByMinutes: legMinutes - gap, basis: leave.basis, routed: leg.routed });
    }
  }
  return { tight, checked, notChecked, pickups };
}

// ---- Hours ----

export type HoursIssue = "closed_day" | "before_opening" | "after_closing" | "closes_before_end" | "after_last_admission" | "timed_entry_no_slot";
export type HoursStatus = "ok" | "issue" | "not_checked" | "no_time";

export const HOURS_NOT_CHECKED_LABEL = "Hours not checked yet";

export function stopHoursCheck(stop: StopFacts): { status: HoursStatus; issues: HoursIssue[] } {
  const h = stop.hours;
  const issues: HoursIssue[] = [];
  const arrive = wallClockMinutes(stop.startTime);
  if (h.closedDay) issues.push("closed_day");
  if (h.timedEntryRequired && !h.slotHeld) issues.push("timed_entry_no_slot");
  if (arrive != null && !h.closedDay) {
    if (h.lastAdmissionMin != null && arrive > h.lastAdmissionMin) issues.push("after_last_admission");
    if (h.ranges.length) {
      const inside = h.ranges.find(([from, to]) => arrive >= from && arrive < to);
      if (!inside) issues.push(arrive < h.ranges[0][0] ? "before_opening" : "after_closing");
      else {
        const leave = departure({ id: stop.id, title: stop.title, dayNumber: stop.dayNumber, startTime: stop.startTime, endTime: stop.endTime, durationMinutes: stop.durationMinutes });
        if (leave && leave.basis !== "start_only" && leave.at > inside[1]) issues.push("closes_before_end");
      }
    }
  }
  if (issues.length) return { status: "issue", issues };
  if (!h.checked) return { status: "not_checked", issues };
  return { status: arrive == null ? "no_time" : "ok", issues };
}

// ---- Party and pets ----

export interface PlanParty {
  adults: number | null;
  kids: number | null;
  petCount: number | null;
}

/** Adults plus children when either was stated. null when neither was: never a guessed party of one or two. */
export function partySize(p: PlanParty): number | null {
  if (p.adults == null && p.kids == null) return null;
  return Math.max(0, Number(p.adults ?? 0)) + Math.max(0, Number(p.kids ?? 0));
}

export type PartyIssue = "party_over_max" | "party_under_min" | "pets_not_allowed";

export function stopPartyCheck(party: PlanParty, stop: StopFacts): { issues: PartyIssue[]; sizeChecked: boolean; petsChecked: boolean } {
  const size = partySize(party);
  const issues: PartyIssue[] = [];
  const hasBounds = stop.minParty != null || stop.maxParty != null;
  if (size != null && size > 0) {
    if (stop.maxParty != null && size > stop.maxParty) issues.push("party_over_max");
    if (stop.minParty != null && size < stop.minParty) issues.push("party_under_min");
  }
  const pets = Number(party.petCount ?? 0) > 0;
  if (pets && stop.petsAllowed === false) issues.push("pets_not_allowed");
  return { issues, sizeChecked: size != null && size > 0 && hasBounds, petsChecked: !pets || stop.petsAllowed != null };
}

// ---- Anchors ----

export type PlanAnchorKind = "stay" | "area" | "event" | "booked";

export interface PlanAnchor {
  kind: PlanAnchorKind;
  label: string;
  point: LogisticsPoint | null;
  stopId: string | null;
}

/** What a plan can be built around, strongest first: where they sleep, the area they chose, an event, a booking. */
export function planAnchors(input: {
  stay?: { label: string; point: LogisticsPoint | null } | null;
  area?: { label: string; point: LogisticsPoint | null } | null;
  stops: readonly StopFacts[];
}): PlanAnchor[] {
  const out: PlanAnchor[] = [];
  if (input.stay) out.push({ kind: "stay", label: input.stay.label, point: input.stay.point, stopId: null });
  if (input.area) out.push({ kind: "area", label: input.area.label, point: input.area.point, stopId: null });
  for (const s of input.stops) if (s.dayNumber != null && s.isEvent) out.push({ kind: "event", label: s.title, point: s.point, stopId: s.id });
  for (const s of input.stops) if (s.dayNumber != null && !s.isEvent && s.fixed === "booked") out.push({ kind: "booked", label: s.title, point: s.point, stopId: s.id });
  return out;
}

/** The point travel is measured from: the strongest anchor that has one. */
export function anchorCentre(anchors: readonly PlanAnchor[]): { anchor: PlanAnchor; point: LogisticsPoint } | null {
  const a = anchors.find((x) => x.point);
  return a ? { anchor: a, point: a.point as LogisticsPoint } : null;
}

// ---- What a paid result may add ----

export const STOP_SOURCE_KIND_VALUES = ["catalog", "indexed", "google"] as const;
export type StopSourceKindValue = (typeof STOP_SOURCE_KIND_VALUES)[number];

export const STOP_SOURCE_LABEL_CATALOG = "Traveloure catalog";
export const STOP_SOURCE_LABEL_GOOGLE = "Found on Google";

/** The words stored beside a stop the planner added (`itinerary_items.source_label`). */
export function stopSourceLabel(kind: StopSourceKindValue, site?: string | null): string {
  if (kind === "google") return STOP_SOURCE_LABEL_GOOGLE;
  if (kind === "catalog") return STOP_SOURCE_LABEL_CATALOG;
  const name = String(site ?? "").trim();
  return name ? `From ${name}` : "From a site we index";
}

/**
 * Q8: a stop found on Google goes in a paid result only with coordinates to pin on our own map; one without is
 * skipped. Whatever the source, hours nobody checked are labelled, never hidden (Q7).
 */
export function paidResultVerdict(c: { sourceKind: StopSourceKindValue; point: LogisticsPoint | null; hoursChecked: boolean }): {
  include: boolean;
  skipReason: "no_coordinates" | null;
  hoursLabel: string | null;
} {
  const include = c.sourceKind !== "google" || c.point != null;
  return { include, skipReason: include ? null : "no_coordinates", hoursLabel: c.hoursChecked ? null : HOURS_NOT_CHECKED_LABEL };
}

// ---- The whole plan, once ----

export interface PlanLogistics {
  legs: ChainedLeg[];
  tight: TightPair[];
  legsChecked: number;
  legsNotChecked: number;
  pickupsIncluded: number;
  hours: { ok: number; issues: Array<{ stopId: string; issues: HoursIssue[] }>; notChecked: string[]; noTime: number };
  party: { issues: Array<{ stopId: string; issues: PartyIssue[] }>; petsNotChecked: string[] };
  pinned: number;
  unpinned: string[];
  withPhoto: number;
}

export function planLogistics(input: {
  stops: readonly StopFacts[];
  legs: readonly StoredLeg[];
  party: PlanParty;
  estimate?: (from: LogisticsPoint, to: LogisticsPoint) => number | null;
}): PlanLogistics {
  const inDays = input.stops.filter((s) => s.dayNumber != null);
  const days = Array.from(new Set(inDays.map((s) => s.dayNumber as number))).sort((a, b) => a - b);
  const legs = days.flatMap((d) => chainDayLegs(input.stops, input.legs, d, input.estimate));
  const t = tooTightPairs(input.stops, legs);
  const hours: PlanLogistics["hours"] = { ok: 0, issues: [], notChecked: [], noTime: 0 };
  const party: PlanLogistics["party"] = { issues: [], petsNotChecked: [] };
  const pets = Number(input.party.petCount ?? 0) > 0;
  for (const s of inDays) {
    if (s.kind === "stay" || s.kind === "transport") continue;
    const h = stopHoursCheck(s);
    if (h.status === "issue") hours.issues.push({ stopId: s.id, issues: h.issues });
    else if (h.status === "not_checked") hours.notChecked.push(s.id);
    else if (h.status === "no_time") hours.noTime += 1;
    else hours.ok += 1;
    const p = stopPartyCheck(input.party, s);
    if (p.issues.length) party.issues.push({ stopId: s.id, issues: p.issues });
    if (pets && !p.petsChecked) party.petsNotChecked.push(s.id);
  }
  return {
    legs,
    tight: t.tight,
    legsChecked: t.checked,
    legsNotChecked: t.notChecked,
    pickupsIncluded: t.pickups,
    hours,
    party,
    pinned: inDays.filter((s) => s.point).length,
    unpinned: inDays.filter((s) => !s.point).map((s) => s.id),
    withPhoto: inDays.filter((s) => s.photo).length,
  };
}
