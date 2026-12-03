/**
 * Read-only adapters from the wire JSON of EXISTING endpoints to the R3 occasion board's
 * `R3ChromeFacts` slices (ledger `2026-12-03-r3-occasion-layouts-pr-b`).
 *
 * No React, no fetch, no second roster builder. Each function takes the endpoint's real shape and
 * returns `null` for "not known" — a missing list, an unreadable row or a zero denominator. The
 * board then draws the bare label, never "0 of 0" (§13).
 */
import { anchorWallClockParts } from "@shared/anchor-time";

/**
 * The owner gate for the four PR B fact reads (RULING 1 on #2175). Ownership is the ONLY input:
 * a plan in a waitlist market still shows its owner their own roster, party, contracts and anchors.
 */
export function r3OwnerFactGate(role: string | null | undefined): boolean {
  return role === "owner";
}

// ── Guest roster (`GET /api/trips/:tripId/guests`) ──────────────────────────────────────────────

export interface PlanGuestRosterLike {
  guests?: ReadonlyArray<{ rsvp?: Record<string, string | null | undefined> | null }> | null;
  totals?: { invited?: number | null; attending?: number | null } | null;
}

/**
 * The roster's own totals, plus how many guests have answered at least one event. `replied` reads
 * the per-event RSVP values, not `totals` (which counts people on the list, not replies).
 */
export function r3RosterFacts(
  roster: PlanGuestRosterLike | null | undefined,
): { total: number; coming: number; replied: number } | null {
  if (!roster || !roster.totals) return null;
  const total = Number(roster.totals.invited);
  if (!Number.isFinite(total) || total <= 0) return null;
  const coming = Number(roster.totals.attending);
  let replied = 0;
  for (const guest of roster.guests ?? []) {
    const rsvps = Object.values(guest?.rsvp ?? {});
    if (rsvps.some((v) => v === "attending" || v === "declined")) replied += 1;
  }
  return {
    total,
    coming: Number.isFinite(coming) && coming > 0 ? coming : 0,
    replied,
  };
}

// ── Travel party (`GET /api/trips/:tripId/participants`) ────────────────────────────────────────

export interface TripParticipantLike {
  status?: string | null;
}

/**
 * Decision D3: `coming` = confirmed, `total` = every row except cancelled, `notReplied` =
 * invited + pending. An empty (or all-cancelled) list is not a measurement, so it is `null`.
 */
export function r3PartyFacts(
  participants: readonly TripParticipantLike[] | null | undefined,
): { coming: number; total: number; notReplied: number } | null {
  if (!participants?.length) return null;
  let coming = 0;
  let total = 0;
  let notReplied = 0;
  for (const p of participants) {
    const status = String(p?.status ?? "").toLowerCase();
    if (status === "cancelled") continue;
    total += 1;
    if (status === "confirmed") coming += 1;
    if (status === "invited" || status === "pending") notReplied += 1;
  }
  if (total === 0) return null;
  return { coming, total, notReplied };
}

// ── Vendor contracts (`GET /api/trips/:tripId/contracts`) ───────────────────────────────────────

export interface VendorContractLike {
  contractStatus?: string | null;
}

const SIGNED_CONTRACT_STATUSES = new Set(["signed", "active", "completed"]);

/**
 * Decision D2: signed | active | completed count as signed. draft, sent, negotiating, cancelled and
 * disputed do not. No contracts at all ⇒ `null` (the bare label), never "0 signed".
 */
export function r3SignedContracts(
  contracts: readonly VendorContractLike[] | null | undefined,
): number | null {
  if (!contracts?.length) return null;
  let signed = 0;
  for (const c of contracts) {
    if (SIGNED_CONTRACT_STATUSES.has(String(c?.contractStatus ?? "").toLowerCase())) signed += 1;
  }
  return signed;
}

// ── The plan's moment (`GET /api/trips/:tripId/anchors`) ────────────────────────────────────────

export interface TemporalAnchorLike {
  anchorType?: string | null;
  anchorDatetime?: string | Date | null;
  location?: string | null;
  isImmovable?: boolean | null;
}

/**
 * The V17 moment comes ONLY from a `proposal_moment` temporal anchor (RULING 2 on #2174 — a
 * reservation's venue is never promoted). The earliest moment (by DATE, then wall-clock time) wins;
 * a blank location means there is no moment to draw. The clock is read through
 * `anchorWallClockParts` and never `getHours()`.
 */
export function r3MomentFromAnchors(
  anchors: readonly TemporalAnchorLike[] | null | undefined,
): { place: string; time: string; pinned: boolean } | null {
  const moments = (anchors ?? [])
    .filter((a) => a?.anchorType === "proposal_moment")
    .map((a) => ({ anchor: a, parts: anchorWallClockParts(a.anchorDatetime) }))
    .filter((x): x is { anchor: TemporalAnchorLike; parts: NonNullable<ReturnType<typeof anchorWallClockParts>> } => x.parts !== null)
    // Date first, then wall clock: an earlier DAY always wins over a later day's earlier clock.
    .sort((a, b) => a.parts.date.localeCompare(b.parts.date) || a.parts.minutes - b.parts.minutes);
  const chosen = moments[0];
  if (!chosen) return null;
  const place = typeof chosen.anchor.location === "string" ? chosen.anchor.location.trim() : "";
  if (!place) return null;
  return {
    place,
    time: chosen.parts.time,
    pinned: chosen.anchor.isImmovable === true,
  };
}
