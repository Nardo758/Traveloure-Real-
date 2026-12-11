/**
 * The V16/V17/V18 column models: event columns (V16), the one vertical hour list (V17), and the
 * single day read in hours (V18 celebration). Pure — no React, no fetch — so the grammar (`gap`,
 * `fixed`, role lines, `Open all day`, `Ends`) is testable without a browser.
 *
 * Ledger `2026-12-02-r3-occasion-layouts-shell`. §13: every line is a fact the plan already holds.
 * A missing venue, time, place or end time OMITS its line/segment; nothing is filled in.
 */
import { anchorWallClockMs } from "@shared/anchor-time";
import { r3SingleDate } from "@/lib/r3-occasion-chrome";
import { PICKUP_INCLUDED_LABEL, pickupReplacesInboundLeg } from "@shared/stop-logistics";

const WALK = "walk";
const TAXI = "taxi";

const clock = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const m = /^(\d{2}):(\d{2})/.exec(value.trim());
  return m ? `${m[1]}:${m[2]}` : "";
};

const minutesOf = (value: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

export interface R3EventInput {
  id: string;
  title?: string | null;
  eventDate?: string | null;
  startTime?: string | null;
  location?: string | null;
  guestCount?: number | null;
  rolesNeeded?: readonly string[] | null;
}

export interface R3EventItemInput {
  id: string;
  name?: string | null;
  title?: string | null;
  startTime?: string | null;
  time?: string | null;
  endTime?: string | null;
  type?: string | null;
  itemType?: string | null;
  userExperienceId?: string | null;
  locked?: boolean;
  /** A line that already states its role, e.g. "Caterer: not hired". Passed through verbatim. */
  roleLine?: string | null;
}

export interface R3EventLine {
  id: string;
  time: string;
  name: string;
  /** The board's lowercase V16/V18 marks, verbatim. */
  status?: "gap" | "fixed" | "open_all_day";
  /** The board's role grammar, when the plan states one. */
  role?: string;
  /**
   * The plan row this line draws, so the board can offer its booking state and its `data-stop-id`.
   * The line model stays flat: the row is the source, never a copy of it.
   */
  stop?: any;
}

export interface R3EventColumn {
  id: string;
  title: string;
  /** `{date} · {time} · {place} · {n} invited`, omitting missing segments. */
  meta: string;
  venue: string;
  noVenue: boolean;
  lines: R3EventLine[];
  /** The trailing column of plan rows linked to no event on this plan. It is not an event. */
  unassigned?: boolean;
}

const itemName = (item: R3EventItemInput): string =>
  String(item?.name ?? item?.title ?? "").trim();

const timeOf = (item: R3EventItemInput): string => clock(item?.startTime ?? item?.time);

/** The `gap` mark: a real gap of at least an hour between one line's end and the next line's start. */
const GAP_MINUTES = 60;

/** The title of the trailing column that holds rows linked to no event (RULING 2 on #2174). */
export const R3_EVENT_UNASSIGNED = "Unassigned";

/** One column's lines, in time order (untimed last), with the board's `gap` / `fixed` marks. */
function eventLines(rows: readonly R3EventItemInput[]): R3EventLine[] {
  const ordered = rows.slice().sort((a, b) => {
    const at = timeOf(a);
    const bt = timeOf(b);
    if (!at && !bt) return 0;
    if (!at) return 1;
    if (!bt) return -1;
    return at.localeCompare(bt);
  });
  const lines: R3EventLine[] = [];
  let previousEnd: number | null = null;
  for (const item of ordered) {
    const time = timeOf(item);
    const start = minutesOf(time);
    const line: R3EventLine = { id: String(item.id), time, name: itemName(item), stop: item };
    // A locked line is `fixed` even when a hole precedes it — the lock is the stronger fact.
    if (item.locked === true) line.status = "fixed";
    else if (start !== null && previousEnd !== null && start - previousEnd >= GAP_MINUTES) line.status = "gap";
    else if (!time) line.status = "open_all_day";
    if (item.roleLine) line.role = item.roleLine;
    lines.push(line);
    // A gap is only claimable against a line that states when it ENDS. Without an end time the
    // previous line's duration is unknown, so the next start is not measured against it (§13).
    previousEnd = minutesOf(clock(item.endTime));
  }
  return lines;
}

/**
 * One column per plan event, then ONE trailing `Unassigned` column for every plan row that is
 * linked to no event on this plan. Items are linked by `userExperienceId` (Locked Decision 29).
 *
 * NO ROW IS EVER DROPPED (RULING 2 on #2174): a row with no link, or a link to an event the plan
 * does not hold, is still a row the estimate strip counts, so the board must draw it. A hosted
 * plan whose stops all sit on days therefore draws exactly one column, `Unassigned`. A plan with
 * no events AND no rows draws no column — the shell invents no empty event.
 */
export function r3EventColumns(
  events: readonly R3EventInput[] | null | undefined,
  items: readonly R3EventItemInput[] | null | undefined,
): R3EventColumn[] {
  const planEvents = (events ?? []).filter((e) => !!e && !!e.id);
  const rows = (items ?? []).filter((item) => !!item);
  const eventIds = new Set(planEvents.map((e) => String(e.id)));

  const columns: R3EventColumn[] = planEvents.map((event) => {
    const date = r3SingleDate(event.eventDate);
    const time = clock(event.startTime);
    const venue = typeof event.location === "string" ? event.location.trim() : "";
    const invited =
      typeof event.guestCount === "number" && Number.isFinite(event.guestCount)
        ? `${event.guestCount} invited`
        : "";
    return {
      id: String(event.id),
      title: String(event.title ?? "").trim(),
      meta: [date, time, venue, invited].filter(Boolean).join(" \u00b7 "),
      venue,
      noVenue: venue === "",
      lines: eventLines(rows.filter((item) => item.userExperienceId === event.id)),
    };
  });

  const loose = rows.filter((item) => !item.userExperienceId || !eventIds.has(String(item.userExperienceId)));
  if (loose.length > 0) {
    columns.push({
      id: "r3-unassigned",
      title: R3_EVENT_UNASSIGNED,
      meta: "",
      venue: "",
      noVenue: false,
      lines: eventLines(loose),
      unassigned: true,
    });
  }
  return columns;
}

export interface R3LegInput {
  id?: string;
  mode?: string | null;
  /** Minutes as the plan already states them; never recomputed here. */
  durationMinutes?: number | null;
  estimatedDurationMinutes?: number | null;
  /** The clock the plan already states for leaving; printed verbatim. */
  leaveBy?: string | null;
  /** True when the leg is the trip home — the V17 "Getting home · taxi · {n} min" leg line. */
  home?: boolean;
  to?: string | null;
  /** The stop the leg arrives at, as the plan read states it. */
  toActivityId?: string | null;
}

export interface R3HourItemInput {
  id: string;
  name?: string | null;
  title?: string | null;
  startTime?: string | null;
  time?: string | null;
  type?: string | null;
  itemType?: string | null;
  locked?: boolean;
  /** A genuinely booked reservation row (presence is the booked state). */
  booked?: boolean;
  confirmationShown?: boolean;
}

export interface R3MomentInput {
  place?: string | null;
  /** The anchor's own wall clock ("HH:MM"); when set, the moment sorts by it. */
  time?: string | null;
  /** The plan keeps the moment fixed. The board then says `Kept · won't be moved`. */
  pinned?: boolean;
}

export interface R3FixedTime {
  kind: "fixed";
  fixedKind: "arrival" | "departure" | "reservation";
  anchorId: string;
  dayKey: string;
  hour: string;
  label: string;
  where?: string;
}

export interface R3HourFacts {
  items?: readonly R3HourItemInput[] | null;
  legs?: readonly R3LegInput[] | null;
  moment?: R3MomentInput | null;
  /** The plan's own end time ("HH:MM"), when it states one. */
  endTime?: string | null;
  /** Saved fixed times (reservation sheet Parts B and C). */
  fixedTimes?: readonly R3FixedTime[] | null;
  /** The board's one day, for the stop overlap note. */
  dayKey?: string | null;
}

export interface R3HourLine {
  id: string;
  kind: "moment" | "line" | "transfer" | "booking" | "gap" | "end" | "fixed";
  time: string;
  label: string;
  /** The moment's pinned note: `Kept · won't be moved`. */
  note?: string;
  /** `Fixed` (V17 reservation) / `fixed` (V18 line) / `gap`. */
  status?: "Fixed" | "fixed" | "gap";
  fixedKind?: "arrival" | "departure" | "reservation";
  anchorId?: string;
  dayKey?: string;
  where?: string;
  /** The stop's own type, for its icon. */
  itemType?: string;
  /** The overlap note a stop carries; fixed rows never carry one. */
  fixedNote?: string;
  /**
   * The plan row this line draws, so the board can offer its booking state and its `data-stop-id`.
   * Fixed rows carry no stop (an anchor is not a bookable row).
   */
  stop?: any;
}

/** Map the reservation anchors onto the board's fixed-time vocabulary. */
export function r3FixedTimes(
  anchors: readonly any[] | null | undefined,
  city: string | null | undefined,
): R3FixedTime[] {
  const cityName = String(city ?? "").split(",")[0].trim();
  const out: R3FixedTime[] = [];
  for (const anchor of anchors ?? []) {
    const type = String(anchor?.anchorType ?? "");
    const fixedKind =
      type === "flight_arrival" ? "arrival" :
      type === "flight_departure" ? "departure" :
      type === "custom" || type === "dinner_reservation" || type === "pre_booked_tour" ? "reservation" :
      null;
    if (!fixedKind) continue;
    const ms = anchorWallClockMs(anchor?.anchorDatetime);
    if (!Number.isFinite(ms)) continue;
    const iso = new Date(ms).toISOString();
    const hour = iso.slice(11, 16);
    const name = String(anchor?.description ?? "").trim() || String(anchor?.location ?? "").trim();
    out.push({
      kind: "fixed",
      fixedKind,
      anchorId: String(anchor?.id ?? ""),
      dayKey: iso.slice(0, 10),
      hour,
      label:
        fixedKind === "arrival"
          ? cityName ? `Arrival in ${cityName}` : "Arrival"
          : fixedKind === "departure"
            ? "Departure"
            : name || "Reservation",
      ...(typeof anchor?.location === "string" && anchor.location.trim() ? { where: anchor.location.trim() } : {}),
    });
  }
  return out;
}

/** The one overlap note a stop may carry. Arrival wins over departure, which wins over a reservation. */
export function r3FixedStopNote(
  stop: any,
  fixedTimes: readonly R3FixedTime[] | null | undefined,
  dayKey: string | null | undefined,
): string | null {
  const start = minutesOf(clock(stop?.startTime ?? stop?.time));
  if (start === null || !dayKey) return null;
  const sameDay = (fixedTimes ?? []).filter((f) => f.dayKey === dayKey);
  const arrival = sameDay.find((f) => f.fixedKind === "arrival");
  const departure = sameDay.find((f) => f.fixedKind === "departure");
  const arrivalMin = arrival ? minutesOf(arrival.hour) : null;
  const departureMin = departure ? minutesOf(departure.hour) : null;
  if (arrivalMin !== null && start < arrivalMin) return "Before you arrive.";
  if (departureMin !== null && start >= departureMin) return "After you leave.";
  const duration = Number(stop?.durationMinutes);
  const end = start + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  const clash = sameDay.find((f) => {
    if (f.fixedKind !== "reservation") return false;
    const at = minutesOf(f.hour);
    return at !== null && at >= start && at <= end;
  });
  return clash ? `This overlaps ${clash.label}.` : null;
}

const minutesLabel = (leg: R3LegInput): number | null => {
  const n = leg?.durationMinutes ?? leg?.estimatedDurationMinutes;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

/** A leg line in the hour list: `Walk · {n} min`, `Taxi · {n} min · leave by {time}`, or getting home. */
export function r3LegLine(leg: R3LegInput, index: number): R3HourLine | null {
  const minutes = minutesLabel(leg);
  if (minutes === null) return null;
  const mode = String(leg?.mode ?? "").toLowerCase();
  if (leg?.home === true || String(leg?.to ?? "").toLowerCase() === "home") {
    return {
      id: String(leg?.id ?? `leg-home-${index}`),
      kind: "transfer",
      time: clock(leg?.leaveBy),
      label: `Getting home \u00b7 taxi \u00b7 ${minutes} min`,
    };
  }
  if (mode === WALK) {
    return { id: String(leg?.id ?? `leg-${index}`), kind: "transfer", time: clock(leg?.leaveBy), label: `Walk \u00b7 ${minutes} min` };
  }
  if (mode === TAXI) {
    const leaveBy = clock(leg?.leaveBy);
    return {
      id: String(leg?.id ?? `leg-${index}`),
      kind: "transfer",
      time: leaveBy,
      label: leaveBy ? `Taxi \u00b7 ${minutes} min \u00b7 leave by ${leaveBy}` : `Taxi \u00b7 ${minutes} min`,
    };
  }
  return null;
}

/**
 * The V17 hour list, in time order: the pinned moment row first, then the plan's lines and legs,
 * the booked reservation line, and `Ends` last when the plan states an end time.
 */
export function r3HourLines(facts: R3HourFacts): R3HourLine[] {
  const lines: R3HourLine[] = [];

  const place = typeof facts.moment?.place === "string" ? facts.moment.place.trim() : "";
  const momentTime = clock(facts.moment?.time);
  if (place) {
    lines.push({
      id: "r3-moment",
      kind: "moment",
      time: momentTime,
      label: `The moment \u00b7 ${place}`,
      note: facts.moment?.pinned ? "Kept \u00b7 won't be moved" : undefined,
    });
  }

  for (const item of facts.items ?? []) {
    if (!item || !item.id) continue;
    if (item.booked === true) {
      lines.push({
        id: String(item.id),
        kind: "booking",
        time: clock(item.startTime ?? item.time),
        label: item.confirmationShown === false
          ? String(item.name ?? item.title ?? "").trim()
          : "Booked \u00b7 confirmation shown to you only",
        status: "Fixed",
        stop: item,
      });
      continue;
    }
    lines.push({
      id: String(item.id),
      kind: "line",
      time: clock(item.startTime ?? item.time),
      label: String(item.name ?? item.title ?? "").trim(),
      status: item.locked === true ? "fixed" : undefined,
      itemType: item.itemType ?? item.type ?? undefined,
      fixedNote: r3FixedStopNote(item, facts.fixedTimes, facts.dayKey ?? facts.fixedTimes?.[0]?.dayKey) ?? undefined,
      stop: item,
    });
  }

  // A stop with hotel pickup collects the party, so the leg into it is not a walk or a taxi. The rule is the shared
  // contract's (`pickupReplacesInboundLeg`); the stored leg is left as it is.
  const pickupInto = new Set(
    (facts.items ?? [])
      .filter((item) => item?.id && pickupReplacesInboundLeg((item as any)?.sourceDetails?.transport))
      .map((item) => String(item.id)),
  );
  (facts.legs ?? []).forEach((leg, i) => {
    const line = !leg
      ? null
      : leg.toActivityId && pickupInto.has(String(leg.toActivityId))
        ? { id: String(leg.id ?? `leg-${i}`), kind: "transfer" as const, time: clock(leg.leaveBy), label: PICKUP_INCLUDED_LABEL }
        : r3LegLine(leg, i);
    if (line) lines.push(line);
  });

  for (const fixed of facts.fixedTimes ?? []) {
    if (!fixed?.anchorId || !minutesOf(fixed.hour)) continue;
    lines.push({
      id: `r3-fixed-${fixed.anchorId}`,
      kind: "fixed",
      time: fixed.hour,
      label: fixed.label,
      fixedKind: fixed.fixedKind,
      anchorId: fixed.anchorId,
      dayKey: fixed.dayKey,
      where: fixed.where,
    });
  }

  // Time order, with untimed lines after timed ones in the order they arrived.
  const ordered = lines
    .map((line, i) => ({ line, i }))
    .sort((a, b) => {
      // A moment with its own clock sorts by it (V17 board: 16:30 walk → 17:15 moment → 19:00
      // dinner). A moment that states no clock keeps today's "leads the list" rule.
      if (!momentTime) {
        if (a.line.kind === "moment" && b.line.kind !== "moment") return -1;
        if (b.line.kind === "moment" && a.line.kind !== "moment") return 1;
      }
      const at = minutesOf(a.line.time);
      const bt = minutesOf(b.line.time);
      if (at === null && bt === null) return a.i - b.i;
      if (at === null) return 1;
      if (bt === null) return -1;
      if (at === bt) {
        const af = a.line.kind === "fixed";
        const bf = b.line.kind === "fixed";
        if (af !== bf) return af ? -1 : 1;
      }
      return at - bt || a.i - b.i;
    })
    .map(({ line }) => line);

  const endTime = clock(facts.endTime);
  if (endTime) {
    const endMinutes = minutesOf(endTime);
    const position = ordered.findIndex((line) => {
      const t = minutesOf(line.time);
      return t !== null && endMinutes !== null && t > endMinutes;
    });
    const ends: R3HourLine = { id: "r3-ends", kind: "end", time: endTime, label: "Ends" };
    if (position < 0) ordered.push(ends);
    else ordered.splice(position, 0, ends);
  }

  return ordered;
}

/** The single-day column's own heading, outside the hour list. */
export const R3_SINGLE_CAPTION = "The day, in hours";

/** `+ Add to this event` / `+ Add to the day` — the columns' foot controls. */
export const R3_EVENT_ADD = "+ Add to this event";
export const R3_SINGLE_ADD = "+ Add to the day";
