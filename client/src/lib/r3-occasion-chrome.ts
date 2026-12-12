/**
 * The V16–V18 shell's one-code-path strings: eyebrow, header subline, estimate strip, tool-chip
 * labels and the group who-badge. Pure — no React, no fetch — so every stamped pattern is testable
 * on its own and the page cannot grow a second copy of it (ledger
 * `2026-12-02-r3-occasion-layouts-shell`, §13: omit a segment whose fact is missing, never invent).
 *
 * The patterns are the brief's stamped strings, verbatim. Sample names, dates and amounts on the
 * boards are sample CONTENT; the shapes below are the product copy.
 */
import {
  TOOL_LABEL,
  TOOL_STATE,
  type ToolKey,
  type ToolState,
} from "@shared/group-manifest";
import type { OccasionPickerGroup } from "@shared/experience-group";
import { formatPlanBudget } from "@/lib/plan-budget";
import { r3WhenLine } from "@/lib/r3-surface";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A DATE-column value as local midnight, or null. Never repaired, never time-zoned. */
function dayOf(value: string | null | undefined): Date | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * "Sat 12 Dec" — the single-day form the canonical boards and `r3WhenLine` use: weekday, day, month,
 * with no comma and the day before the month (RULING on #2174).
 */
export function r3SingleDate(value: string | null | undefined): string {
  const d = dayOf(value);
  return d ? `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}` : "";
}

const num = (n: unknown): number | null =>
  typeof n === "number" && Number.isFinite(n) ? n : null;

export interface R3ChromeEvent {
  id?: string;
  title?: string | null;
  eventDate?: string | null;
  startTime?: string | null;
  location?: string | null;
  guestCount?: number | null;
  rolesNeeded?: readonly string[] | null;
}

export interface R3ChromeItem {
  id?: string;
  name?: string | null;
  title?: string | null;
  startTime?: string | null;
  time?: string | null;
  endTime?: string | null;
  userExperienceId?: string | null;
  cost?: number | null;
  origin?: string | null;
  locked?: boolean;
  booking?: { totalAmount?: number | string | null } | null;
  type?: string | null;
}

/**
 * The plan facts the shell may read. Every field is optional: an absent fact OMITS its segment and
 * is never rendered as a placeholder or a zero.
 */
export interface R3ChromeFacts {
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number | null;
  events?: readonly R3ChromeEvent[] | null;
  items?: readonly R3ChromeItem[] | null;
  guests?: {
    replied?: number | null;
    total?: number | null;
    coming?: number | null;
    notReplied?: number | null;
    linkReplies?: number | null;
    linkGoingHeadcount?: number | null;
  } | null;
  vendors?: { signed?: number | null; gaps?: number | null } | null;
  checklistDue?: number | null;
  timingClear?: boolean | null;
  lodgingRoomsShort?: number | null;
  budget?: {
    planned?: number | null;
    currency?: string | null;
    spentBreakdown?: ReadonlyArray<{ amount?: number | null }> | null;
  } | null;
}

/** The stamped eyebrows, uppercased in the R3 frame exactly as the trip's own eyebrow already is. */
export function r3OccasionEyebrow(eyebrow: string): string {
  return eyebrow.toUpperCase();
}

/**
 * The plan's invited count: the LARGEST single event's `guestCount` (RULINGS on #2174). Events are
 * not summed — the same guests attend the ceremony and the dinner, so a sum double-counts them
 * (22 + 48 must read 48, never 70). Per-event `guestCount` is the only invited fact the plancard
 * carries; `null` when no event states one, never 0.
 */
export function r3InvitedCount(facts: R3ChromeFacts): number | null {
  let largest: number | null = null;
  for (const e of facts.events ?? []) {
    const n = num(e?.guestCount);
    if (n === null) continue;
    largest = largest === null ? n : Math.max(largest, n);
  }
  return largest;
}

/**
 * The header's `{n} invited` (RULING 1 on #2175). When the owner's guest roster is loaded and has
 * people on it, its total is the truth and agrees with the chip beside it; otherwise the R988
 * largest-single-event fallback still answers (non-owner, loading, empty roster).
 */
export function r3HeaderInvitedCount(facts: R3ChromeFacts): number | null {
  const rosterTotal = num(facts.guests?.total);
  if (rosterTotal !== null && rosterTotal > 0) return rosterTotal;
  return r3InvitedCount(facts);
}

/** The first event venue the plan states, or "" — never a nearest-looking place. */
export function r3VenueName(facts: R3ChromeFacts): string {
  for (const e of facts.events ?? []) {
    const place = typeof e?.location === "string" ? e.location.trim() : "";
    if (place) return place;
  }
  return "";
}

/**
 * Does the plan carry a reservation / anchor event at all? A moment subline only claims it is
 * "built around your reservation" when there is an event row with a title, a time or a venue
 * (RULING on #2174 — the module's omit-when-missing rule).
 */
export function r3HasReservation(facts: R3ChromeFacts): boolean {
  return (facts.events ?? []).some((e) => {
    if (!e) return false;
    const title = typeof e.title === "string" ? e.title.trim() : "";
    const location = typeof e.location === "string" ? e.location.trim() : "";
    const time = typeof e.startTime === "string" ? e.startTime.trim() : "";
    return title !== "" || location !== "" || /^\d{2}:\d{2}$/.test(time);
  });
}

/** The first stated wall clock ("HH:MM") on any event, or "" — never midnight, never "all day". */
export function r3ReservationTime(facts: R3ChromeFacts): string {
  for (const e of facts.events ?? []) {
    const time = typeof e?.startTime === "string" ? e.startTime.trim() : "";
    if (/^\d{2}:\d{2}$/.test(time)) return time;
  }
  return "";
}

/**
 * The stamped header subline for a group, or null when no segment has a fact.
 *
 *   hosted event  {dates} · {n} traveling · {n} invited · venue: {name}
 *   moment        {date} · {n} people · built around your reservation
 *   celebration   {date} · one day · {n} invited · {n} coming
 *   group         {dates} · {n} coming · {n} not replied
 */
export function r3HeaderSubline(
  group: OccasionPickerGroup,
  facts: R3ChromeFacts,
): string | null {
  if (group === "hosted_events") {
    const parts: string[] = [];
    const dates = r3WhenLine(facts.startDate, facts.endDate);
    if (dates) parts.push(dates);
    const traveling = num(facts.travelers);
    if (traveling !== null && traveling > 0) parts.push(`${traveling} traveling`);
    const invited = r3HeaderInvitedCount(facts);
    if (invited !== null) parts.push(`${invited} invited`);
    const venue = r3VenueName(facts);
    if (venue) parts.push(`venue: ${venue}`);
    return parts.length ? parts.join(" \u00b7 ") : null;
  }

  if (group === "moments") {
    const parts: string[] = [];
    const date = r3SingleDate(facts.startDate) || r3SingleDate(facts.events?.[0]?.eventDate);
    if (date) parts.push(date);
    const people = num(facts.travelers);
    if (people !== null && people > 0) parts.push(`${people} ${people === 1 ? "person" : "people"}`);
    // The reservation clause is a FACT, not decoration: a moment plan with no anchor event, time or
    // venue omits it rather than claiming one exists (RULING on #2174).
    if (r3HasReservation(facts)) parts.push("built around your reservation");
    return parts.length ? parts.join(" \u00b7 ") : null;
  }

  if (group === "celebrations") {
    const parts: string[] = [];
    const date = r3SingleDate(facts.startDate);
    if (date) parts.push(date);
    parts.push("one day");
    const invited = r3HeaderInvitedCount(facts);
    if (invited !== null) parts.push(`${invited} invited`);
    const coming = num(facts.guests?.coming);
    if (coming !== null) parts.push(`${coming} coming`);
    return parts.join(" \u00b7 ");
  }

  if (group === "group_travel") {
    const parts: string[] = [];
    const dates = r3WhenLine(facts.startDate, facts.endDate);
    if (dates) parts.push(dates);
    const coming = num(facts.guests?.coming ?? facts.travelers);
    if (coming !== null && coming > 0) parts.push(`${coming} coming`);
    const notReplied = num(facts.guests?.notReplied);
    if (notReplied !== null) parts.push(`${notReplied} not replied`);
    return parts.length ? parts.join(" \u00b7 ") : null;
  }

  return null;
}

/** The sum of every booked row's amount, or 0 when nothing is booked. Never invented. */
export function r3PaidTotal(items: readonly R3ChromeItem[] | null | undefined): number {
  let total = 0;
  for (const row of items ?? []) {
    const booked = Number(row?.booking?.totalAmount ?? 0);
    if (Number.isFinite(booked) && booked > 0) total += booked;
  }
  return Math.round(total * 100) / 100;
}

/** The sum of the rows' LISTED prices (never bookings), and how many rows state one. */
export function r3ListedPrices(
  items: readonly R3ChromeItem[] | null | undefined,
): { total: number; priced: number } | null {
  let total = 0;
  let priced = 0;
  for (const row of items ?? []) {
    const cost = num(row?.cost);
    if (cost === null || cost <= 0) continue;
    total += cost;
    priced += 1;
  }
  return priced > 0 ? { total: Math.round(total * 100) / 100, priced } : null;
}

/**
 * A clean amount in the plan's currency. `Intl` may throw for an unknown code, so the fallback is
 * the app's own USD formatter — never a guessed symbol for a code the runtime does not know.
 */
export function r3FormatMoney(amount: number, currency?: string | null): string {
  const code = (currency ?? "USD").trim().toUpperCase() || "USD";
  const digits = Math.round(amount * 100) % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return formatPlanBudget(amount);
  }
}

export interface R3EstimateNumbers {
  pricedStops: number;
  totalStops: number;
  paid: number;
  spent: number | null;
  budget: number | null;
}

/**
 * The stamped estimate strip, or null when the plan states no price to count.
 *
 * A zero denominator is NOT a measurement, so it draws nothing rather than "0 of 0". Every count
 * printed is a real row count; the phrasing is the brief's, verbatim.
 */
export function r3EstimateLine(
  group: OccasionPickerGroup,
  n: R3EstimateNumbers,
): string | null {
  if (group === "hosted_events") {
    if (n.totalStops === 0) return null;
    // Until vendor rows exist (PR B), the plan's rows are STOPS, never "vendors" (RULING on #2174).
    const parts = [
      `Estimate from listed prices and accepted quotes`,
      `${n.pricedStops} of ${n.totalStops} stops have a price`,
    ];
    if (n.paid > 0) parts.push(`${formatPlanBudget(n.paid)} paid`);
    return parts.join(" \u00b7 ");
  }

  if (group === "moments") {
    if (n.totalStops === 0) return null;
    return `Estimate from listed prices \u00b7 ${n.pricedStops} of ${n.totalStops} stops have a price`;
  }

  if (group === "celebrations") {
    if (n.totalStops === 0) return null;
    // Same ruling: the plan's rows are stops until vendor rows exist.
    const line = `Estimate from listed prices \u00b7 ${n.pricedStops} of ${n.totalStops} stops have a price`;
    if (n.budget !== null && n.budget > 0 && n.spent !== null) {
      return `${line} \u00b7 ${formatPlanBudget(n.spent)} of ${formatPlanBudget(n.budget)}`;
    }
    return line;
  }

  if (group === "group_travel") {
    if (n.totalStops === 0) return null;
    return `Estimate from listed prices \u00b7 whole group \u00b7 ${n.pricedStops} of ${n.totalStops} stops priced`;
  }

  return null;
}

/** The budget facts the celebration strip prints as "{spent} of {budget}". */
export function r3SpentAndBudget(facts: R3ChromeFacts): { spent: number | null; budget: number | null } {
  const planned = num(facts.budget?.planned);
  const budget = planned !== null && planned > 0 ? planned : null;
  if (budget === null) return { spent: null, budget: null };
  const rows = facts.budget?.spentBreakdown ?? [];
  if (!rows.length) return { spent: null, budget };
  let spent = 0;
  for (const row of rows) {
    const amount = num(row?.amount);
    if (amount !== null) spent += amount;
  }
  return { spent: Math.round(spent * 100) / 100, budget };
}

/**
 * One tool chip's label, with its stamped suffix when — and only when — the plan has that fact.
 * A chip with no suffix is just `TOOL_LABEL[key]`.
 */
export function r3ToolChipLabel(key: ToolKey, facts: R3ChromeFacts): string {
  const base = TOOL_LABEL[key];
  switch (key) {
    case "the_venue": {
      const venue = r3VenueName(facts);
      return venue ? `${base} \u00b7 ${venue}` : base;
    }
    case "the_reservation": {
      const time = r3ReservationTime(facts);
      return time ? `${base} \u00b7 ${time}` : base;
    }
    case "guest_invites": {
      const replied = num(facts.guests?.replied);
      const total = num(facts.guests?.total);
      const going = num(facts.guests?.linkGoingHeadcount);
      const repliedLine = replied !== null && total !== null ? `${base} \u00b7 ${replied} of ${total} replied` : base;
      return going !== null && going > 0 ? `${repliedLine} \u00b7 ${going} going` : repliedLine;
    }
    case "vendor_contracts": {
      const signed = num(facts.vendors?.signed);
      return signed !== null ? `${base} \u00b7 ${signed} signed` : base;
    }
    case "checklist": {
      const due = num(facts.checklistDue);
      return due !== null ? `${base} \u00b7 ${due} due` : base;
    }
    case "timing_check":
      return facts.timingClear === true ? `${base} \u00b7 all clear` : base;
    case "guests": {
      const linkGoing = num(facts.guests?.linkGoingHeadcount);
      if (linkGoing !== null && linkGoing > 0) return `${base} \u00b7 ${linkGoing} going`;
      const coming = num(facts.guests?.coming);
      const total = num(facts.guests?.total);
      return coming !== null && total !== null ? `${base} \u00b7 ${coming} of ${total}` : base;
    }
    case "vendors": {
      const gaps = num(facts.vendors?.gaps);
      if (gaps === null) return base;
      return `${base} \u00b7 ${gaps} ${gaps === 1 ? "gap" : "gaps"}`;
    }
    case "shared_lodging": {
      const short = num(facts.lodgingRoomsShort);
      return short !== null ? `${base} \u00b7 ${short} ${short === 1 ? "room" : "rooms"} short` : base;
    }
    case "whos_coming": {
      const linkGoing = num(facts.guests?.linkGoingHeadcount);
      if (linkGoing !== null && linkGoing > 0) return `${base} \u00b7 ${linkGoing} going`;
      const coming = num(facts.guests?.coming);
      const total = num(facts.guests?.total);
      return coming !== null && total !== null ? `${base} \u00b7 ${coming} of ${total}` : base;
    }
    default:
      return base;
  }
}

export interface R3ToolChip {
  key: ToolKey;
  label: string;
  state: ToolState;
  /** Live chips may open the existing sheet (or, for a panel key, scroll to the panel). */
  live: boolean;
  /** Set for a key that opens an on-board panel instead of a sheet (D1: V16's Budget). */
  opensPanel?: boolean;
}

/**
 * The bar's chips, in board order, with their state. Coming-soon keys are NOT filtered out.
 *
 * `panelKeys` is the ONE exception to `TOOL_STATE`: a key backed by an on-board panel is openable
 * even while its manifest state stays `coming_soon`, so the legacy tray still hides it and
 * `toolContent` stays null (D1, ledger `2026-12-03-r3-occasion-layouts-pr-b`).
 */
export function r3ToolChips(
  tools: readonly ToolKey[],
  facts: R3ChromeFacts,
  opts?: { panelKeys?: readonly ToolKey[] },
): R3ToolChip[] {
  const panelKeys = opts?.panelKeys ?? [];
  return tools.map((key) => {
    const opensPanel = panelKeys.includes(key);
    return {
      key,
      label: r3ToolChipLabel(key, facts),
      state: TOOL_STATE[key],
      // A `flag` tool (Getting there) still has an existing sheet — manual entry works with the lookup
      // off (the tray's own comment says so) — so it is openable here; only `coming_soon` is inert.
      live: opensPanel || TOOL_STATE[key].kind !== "coming_soon",
      ...(opensPanel ? { opensPanel: true } : {}),
    };
  });
}

/**
 * The who-is-going badge on a group-travel stop: `everyone`, or `{n} of {n}` when the stop is not
 * everyone. A stop that names no participant count is the whole group — the group board's own
 * default — and a plan with no stated party still draws no division it cannot fill.
 */
export function r3WhoBadge(
  item: { everyone?: boolean; participantCount?: number | null } | null | undefined,
  partySize: number | null | undefined,
): string {
  const total = num(partySize);
  const participants = num(item?.participantCount);
  if (item?.everyone === true || participants === null || total === null || total <= 0) return "everyone";
  if (participants >= total) return "everyone";
  return `${participants} of ${total}`;
}

/**
 * The role-line grammar: `Caterer: not hired`, `Officiant: hired`, `Photographer: quote received`.
 * The display name is the caller's (a `service_categories.category_key` label), never invented here.
 */
export function r3RoleLine(
  roleLabel: string,
  status: "hired" | "not hired" | "quote received",
): string {
  return `${roleLabel}: ${status}`;
}
