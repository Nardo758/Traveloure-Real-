/**
 * slip-rail — the pure decisions behind the slip's action rail.
 *
 * Ledger `2026-09-05-slip-rail-regroup` (LD 42 build-order row 1.5); the canvas "rail" annotation
 * in `slip-canvas/gen.py`. CLAUDE.md §13, §18 rule 1, Locked Decisions 30, 39, 40, 41.
 *
 * WHY A MODULE AND NOT INLINE JSX. Every one of these answers is a rule the rail must not restate
 * in two places: which AI action a plan is offered, what a share link actually points at, what the
 * calendar route is, and what may be said about an expert with no public address. Each one is the
 * kind of fact that grows a second copy the moment a second surface needs it — the drift class
 * §18 rule 1 names — so they live here, once, and the component reads them.
 *
 * NEGATIVE SPACE (§18d habit, stated for a client module too):
 *  - these decide SHAPE and COPY only. Whether the traveler may run an optimization, whether the
 *    free draft is allowed on this slip, whether a share token exists and whether the calendar
 *    route will answer are all SERVER answers (`resolveOptimizerRunAuthorization`,
 *    `resolveAiDraftEligibility`, `POST /api/trips/:id/share`, the calendar route's own gate).
 *    Nothing here authorizes anything, and no caller may read it as having done so.
 *  - nothing here counts money, resolves a fee or picks a rate (§14/§18).
 */

// The services-browse URL contract is stated ONCE, in its own module, and both ends import it
// (§18 rule 1) — see `slipBrowseServicesHref` below.
import { buildServicesBrowseHref } from "@/lib/services-browse";
// The ONE sentence a booking-concierge read grant writes onto `trip_expert_advisors.message`
// (decision-maker ruling 2026-09-20, ledger `2026-09-20-concierge-plan-read`). Imported from
// `shared/` so the server's writer and this reader can never spell it two different ways
// (§18 rule 1) — see `slipAdvisorStandingLine` below for why this must not fall through to the
// ordinary pending-invitation sentence.
import { CONCIERGE_READ_GRANT_MESSAGE } from "@shared/concierge-plan-read";

/** The four cards the rail regroups into, in render order. One name each, used as the testid tail. */
export const SLIP_RAIL_CARDS = ["build", "plan", "share", "finish"] as const;
export type SlipRailCard = (typeof SLIP_RAIL_CARDS)[number];

// ── Build · the ONE AI action ─────────────────────────────────────────────────────────────────

export type SlipBuildAiAction = "draft" | "optimize";

/**
 * WHICH AI ACTION THIS PLAN IS OFFERED — CLAUDE.md Locked Decision 41 (b): "the free AI draft runs
 * only on an EMPTY slip. Any AI action on a slip that already holds items is Optimize, and goes
 * through the existing pay gate. There is no second free rail hiding behind a different button."
 *
 * So the rail offers exactly ONE of the two, decided by the item count and nothing else:
 *   0 items  ⇒ "draft"    — the free sketch; there is nothing to overwrite.
 *   ≥1 item  ⇒ "optimize" — the existing gate, preview line and fee label.
 *
 * "EMPTY" COUNTS EVERY ROW IN EVERY STATUS, exactly as the server's own
 * `decideAiDraftEligibility` does — a purchased row, an expert row and a plain planning row each
 * make the slip non-empty. This is deliberately the same question stated on the same terms, not a
 * looser client approximation: a client that offered Draft on a slip the server would refuse
 * would be promising a free rebuild the traveler cannot have (§13). The SERVER still decides —
 * it re-checks in the route and again inside the snapshot transaction — and a refusal is shown
 * as its own sentence through `readSlipHasItemsRefusal`.
 *
 * A non-finite count is treated as "optimize": the cautious direction is never to offer a free
 * wipe-and-rebuild on a plan we could not count.
 */
/**
 * Smoke 9 S9-1 — the count `slipBuildAiAction` reads: the SERVER's draft-gate count (the plancard's
 * `draftItemCount` — non-anchor items, the same number `POST draft` refuses on), so a plan holding
 * only its stay offers "Draft it with AI". Before the plancard answers, the plain activity count
 * stands in — never a lower number than the server would use.
 */
export function slipDraftItemCount(serverCount: number | null | undefined, activityCount: number): number {
  return typeof serverCount === "number" && Number.isFinite(serverCount) ? serverCount : activityCount;
}

export function slipBuildAiAction(itemCount: number): SlipBuildAiAction {
  if (!Number.isFinite(itemCount)) return "optimize";
  return itemCount <= 0 ? "draft" : "optimize";
}

/**
 * Honest disabled state for "Draft it with AI", mirroring `slipOptimizeDisabledReason`'s posture:
 * the generate rail requires a real destination and a real date range and this surface never
 * invents either (§13). Returns the tooltip when the action must be disabled, else null.
 *
 * It deliberately does NOT restate the empty-slip rule — that is `slipBuildAiAction`'s single
 * answer above, and a second statement of it here is exactly the drift §18 rule 1 names.
 */
export function slipDraftDisabledReason(opts: {
  destination: string | null | undefined;
  startDate: string | null | undefined;
  endDate: string | null | undefined;
}): string | null {
  if (!opts.destination) {
    return "This plan has no destination yet — add one before drafting.";
  }
  if (!opts.startDate || !opts.endDate) {
    return "This plan has no dates yet — add them before drafting.";
  }
  return null;
}

// ── Build · hand off to / message an expert ───────────────────────────────────────────────────

/** The subset of `GET /api/trips/:id/expert-advisor`'s advisor row this rail reads. */
export interface SlipRailAdvisor {
  status?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  /** `users.handle` — the PUBLIC address (Locked Decision 40). NULL = none claimed. */
  handle?: string | null;
  /**
   * `users.profile_image_url`, as the owner-gated advisor read already ships it (snake_case, like
   * every other key on that raw row). NULL = this expert has uploaded no photo, and the card then
   * draws their INITIALS rather than a stock face — a placeholder portrait is a picture of a
   * person who does not exist (§13).
   */
  profile_image_url?: string | null;
  /**
   * `trip_expert_advisors.message`, as the owner-gated advisor read already ships it. Read for
   * exactly ONE reason (`slipAdvisorStandingLine` below): a `pending` row carrying the booking
   * concierge's sentinel message (`CONCIERGE_READ_GRANT_MESSAGE`) is a READ GRANT the concierge
   * never accepted and was never invited to accept, and must not render as an ordinary pending
   * invitation (§13, decision-maker ruling 2026-09-20).
   */
  message?: string | null;
  /** CN-1d (#1846): how the advisor joined — 'concierge' or 'handoff' (NULL on a pre-429 row). */
  source?: string | null;
  /** CN-1d (#1846): when a concierge engagement's plan access ends (ISO), or null. */
  accessUntil?: string | null;
}

/**
 * ── D22 CLOSED THE HANDLE-LESS ADVISOR (ledger `2026-09-05-slip-decisions-d18-d22`) ───────────
 *
 * This module used to carry a third state and a sentence for it: an advisor who had claimed no
 * storefront handle had NO address, because Locked Decision 40's three kinds (`handle`,
 * `serviceId`, `bookingId`) all address an EARNER from the marketplace and none of them addresses
 * the person on your own plan. That sentence was honest and was not a product, and its own comment
 * said the fix — "giving the start rail an `advisor` kind" — was a separate lane. This is that
 * lane, so the state is GONE rather than kept beside its own replacement.
 *
 * The address is now the PLAN (`{ tripId }`, D22): the server resolves the counterpart from the
 * trip plus the `trip_expert_advisors` row in a §12 access status. A handle is therefore no longer
 * needed to message an advisor at all — it is kept on the state only as the DISPLAY fact it always
 * was (the storefront a name can link to), never as the address.
 */
export type SlipExpertRailState =
  /** No advisor on the plan — offer the ONE plan-level picker. */
  | { kind: "hire" }
  /**
   * An advisor is on this plan — offer the ONE Message control, addressed by the PLAN.
   * `handle` is `null` for an advisor who has claimed none, and that no longer withholds anything:
   * the plan address does not need it (D22).
   *
   * `isConciergeReadGrant` (decision-maker ruling 2026-09-20, ledger
   * `2026-09-20-concierge-plan-read`): true when this `pending` row is the booking concierge's
   * READ grant rather than an ordinary invitation. A caller must not render `pending` copy
   * ("awaiting reply") over this row — see `isConciergeReadGrantAdvisor`.
   */
  | { kind: "message"; name: string; handle: string | null; pending: boolean; isConciergeReadGrant: boolean };

/**
 * Is this `pending` advisor row actually the booking concierge's READ grant, rather than an
 * ordinary invitation the traveler sent and is waiting on? Decision-maker ruling 2026-09-20,
 * ledger `2026-09-20-concierge-plan-read`. Stated ONCE — `slipExpertRailState`'s `message` state
 * and `slipAdvisorStandingLine` both read it, so the rail's meta text and the standing sentence
 * can never disagree about the same row (§18 rule 1).
 */
export function isConciergeReadGrantAdvisor(advisor: SlipRailAdvisor | null | undefined): boolean {
  return !!advisor && advisor.status === "pending" && advisor.message === CONCIERGE_READ_GRANT_MESSAGE;
}

/** "Aya Tanaka" from the row, or null — never a placeholder name (§13). */
export function slipAdvisorName(advisor: SlipRailAdvisor | null | undefined): string | null {
  if (!advisor) return null;
  const name = [advisor.first_name, advisor.last_name].filter(Boolean).join(" ").trim();
  return name.length > 0 ? name : null;
}

/**
 * The Build card's expert row, in one decision.
 *
 * TWO states since D22, and they are two different facts: no advisor on the plan at all (offer the
 * ONE picker), or an advisor who can be messaged. A PENDING advisor is still an advisor — the
 * invitation is out — so the rail stops offering the picker and reports the standing instead;
 * that is Locked Decision 12's line read from the traveler's side (a pending advisor may not
 * WRITE; the traveler may still write to them), and it is the SAME set the server's own
 * `TRIP_ADVISOR_READ_ACCESS_STATUSES` admits on the start rail.
 *
 * §13 — WHAT IS STILL NOT INVENTED. A nameless advisor row gets the stated fallback "your expert"
 * (`slipAdvisorName` returns null and the label says so generically) and a handle-less one gets
 * `handle: null`, which the caller must not turn into a profile link. Neither is a placeholder for
 * the ADDRESS, which is the plan and is always known.
 */
export function slipExpertRailState(advisor: SlipRailAdvisor | null | undefined): SlipExpertRailState {
  if (!advisor) return { kind: "hire" };
  const name = slipAdvisorName(advisor) ?? "your expert";
  const pending = advisor.status === "pending";
  const raw = typeof advisor.handle === "string" ? advisor.handle.trim() : "";
  return {
    kind: "message",
    name,
    handle: raw.length > 0 ? raw : null,
    pending,
    isConciergeReadGrant: isConciergeReadGrantAdvisor(advisor),
  };
}

// ── Share ─────────────────────────────────────────────────────────────────────────────────────

/**
 * THE SHARE LINK, IN ONE PLACE (S10; repointed by ledger `2026-12-08-plan-share-rsvp`).
 *
 * The slip used to copy `${origin}/itinerary/${trip.id}`, which `App.tsx` redirects to
 * `/trip/:id` — a ProtectedRoute. Every recipient who was not already signed in as the owner met
 * a login wall, so the button "worked" and the link never did. The rail now mints a token through
 * `POST /api/trips/:tripId/share-link` (owner-gated, idempotent) and this builder points at the
 * public, read-only `/plan-share/:token` page. The old `/trips/shared/:token` page stays live so
 * links already sent keep working (Decision D1); new shares never use it.
 *
 * ONE builder, so the slip, its party sheet and `trip-details.tsx` (the rail's other caller) can
 * never point at two different URLs for the same token (§18 rule 1). The trip id is deliberately
 * NOT part of this URL: the token IS the address, and appending an internal id would put back
 * exactly the thing the token exists to replace.
 */
export function slipShareUrl(origin: string, shareToken: string): string {
  return `${origin}/plan-share/${encodeURIComponent(shareToken)}`;
}

/**
 * "BROWSE SERVICES FOR THIS TRIP" — the door, and it passes what it holds (LD 42 **D13**).
 * Lane L18, ledger `2026-09-07-client-pen-scope`.
 *
 * THE DEFECT. The row passed `tripId` alone, so `/services` filled its `location` filter from the
 * fallback chain in `discover.tsx` — which ended at the CLIENT PEN's destination. The pen followed
 * the browser tab rather than the account (the other half of this lane), so a traveler browsing
 * "for this trip" could be filtered to a city belonging to a different plan, or to a guest session
 * that was never theirs. The plan is sitting right here; the door had no business asking a store.
 *
 * §13 — THE DOOR PASSES ONLY WHAT IS TRUE. A plan with no usable destination string passes NO
 * `location` at all rather than an empty or placeholder one: an absent param is how `/services` is
 * told "not known", and it then leaves its filter empty rather than inventing a city.
 *
 * IT DELEGATES (lane L22, ledger `2026-09-07-doors-pass-tripid`; §18 rule 1). It used to assemble
 * the query string itself, spelling `tripId` and `location` as bare literals beside the same two
 * names in `services-browse.ts` — two independent strings that happened to agree, and whose
 * disagreement would render a perfectly ordinary UNFILTERED browse with no error to show for it.
 * The builder is now the one in that module; the "pass only what is true" rule lives there too, so
 * the behaviour of this function is byte-for-byte what it was.
 */
export function slipBrowseServicesHref(tripId: string, destination?: string | null): string {
  return buildServicesBrowseHref({ tripId, location: destination });
}

/** The trip-keyed `.ics` route (S11). Session-authenticated, gated like the plancard read. */
export function slipCalendarPath(tripId: string): string {
  return `/api/trips/${encodeURIComponent(tripId)}/calendar`;
}

/** The trip-keyed printable copy — unchanged, named here so the Share card states no path twice. */
export function slipPdfPath(tripId: string): string {
  return `/api/trips/${encodeURIComponent(tripId)}/pdf`;
}

// ── Finish ────────────────────────────────────────────────────────────────────────────────────

/** Structural subset of `PlanCardActivity` the Finish card counts (kept import-free for tests). */
export interface CheckoutCountableItem {
  routingStatus?: string | null;
  booking?: { id: string } | null;
}

/**
 * How many rows are staged for checkout — the number on "Go to checkout (N)".
 *
 * Counts `ready_for_checkout` rows that are not already booked, which is what the cart projection
 * holds. §13: ZERO means the card does not render the control at all rather than offering a
 * checkout with nothing in it; the caller does that, and this only counts.
 */
export function countCheckoutReadyItems(items: readonly CheckoutCountableItem[]): number {
  return items.filter((i) => !i.booking && i.routingStatus === "ready_for_checkout").length;
}

// ── The advisor's STANDING, in one sentence ───────────────────────────────────────────────────

/** The two spellings, stated once so no surface writes a third. */
export const SLIP_ADVISOR_PENDING_FALLBACK_NAME = "your expert" as const;
export const SLIP_ADVISOR_ADVISING_FALLBACK_NAME = "An expert" as const;

/**
 * WHAT THIS PLAN'S ADVISOR IS, SAID THE SAME WAY EVERYWHERE (ledger `2026-09-06-slip-conformance`).
 *
 * Two surfaces state an advisor's standing — the EVENT HEADER (where the traveler is standing when
 * they think about who is helping) and the RAIL's Expert card (D6's move put the hire control in
 * Build and left the standing where it was). Before this lane the sentence was written inline in
 * `SlipView`'s event affordance and nowhere else; the rail's new card would have been a second
 * copy, which is the derivation-drift class §18 rule 1 names — and the day "pending" gains a third
 * meaning the two would disagree about the same row.
 *
 * The wording is UNCHANGED from the event header's own, fallbacks included:
 *   pending  ⇒ "Request sent — awaiting <name>"   — the invitation is out and nothing has been
 *               accepted, which is Locked Decision 12's line read from the traveler's side.
 *   anything ⇒ "<Name> is advising this plan"
 *   else
 *
 * §13 — NO ETA, ever. Nothing on the platform knows when an expert will answer, so no sentence
 * here promises one. A nameless row keeps the stated generic fallback rather than a blank or an
 * invented name, and the two fallbacks differ because they sit in different grammatical slots.
 *
 * Returns `null` when there is NO advisor: that is not a standing, and a caller must render
 * nothing rather than a sentence about an absence.
 *
 * A THIRD READING, ADDED WITHOUT TOUCHING THE OTHER TWO (decision-maker ruling 2026-09-20, ledger
 * `2026-09-20-concierge-plan-read`). A `pending` row can now also be the booking concierge's READ
 * grant — written by `grantConciergePlanRead` at hand-off/claim, carrying the sentinel
 * `CONCIERGE_READ_GRANT_MESSAGE` on `message` — rather than an ordinary invitation the traveler
 * sent and is waiting on. Those are different facts and must not share a sentence: "Request sent
 * — awaiting <name>" implies a traveler who invited someone and is waiting for a reply, and the
 * concierge is neither invited-by-the-traveler nor a state anyone is waiting on. Checked BEFORE
 * the `pending` branch, on the message field alone — never on `first_name`/`last_name` being
 * empty, which a real nameless invitation can equally have (§13: the two absences are not the
 * same fact).
 */
/**
 * THE PEOPLE THE CARD IS NOT ABOUT — Locked Decision 42 **D7**, ledger
 * `2026-09-07-all-advisors-reader`.
 *
 * `GET /api/trips/:id/expert-advisor` now returns EVERY advisor on the plan; `advisor` is the
 * first (most recently assigned) and is what the Expert card portrays. D7's whole point is that a
 * plan must not quietly hide the others — several of whom may hold §12 WRITE access — so this
 * names them in one line beneath that card.
 *
 * §13, in both directions:
 *   • Zero or one advisor ⇒ NULL, and the card renders nothing extra. "1 expert" is not a fact
 *     worth stating and "no other experts" is a claim nobody asked for.
 *   • A nameless row is counted but not named — it becomes "1 more expert" rather than being given
 *     a placeholder name. The COUNT is always the true number of rows after the first, so the
 *     line can never under-report how many people are on the plan just because one row is thin.
 */
export function slipOtherAdvisorsLine(
  advisors: readonly (SlipRailAdvisor | null | undefined)[] | null | undefined,
): string | null {
  const others = (advisors ?? []).slice(1);
  if (others.length === 0) return null;
  const named = others.map(slipAdvisorName).filter((n): n is string => !!n);
  const noun = others.length === 1 ? "expert" : "experts";
  if (named.length === 0) return `${others.length} more ${noun} on this plan`;
  if (named.length < others.length) {
    return `${others.length} more ${noun} on this plan, including ${named.join(", ")}`;
  }
  return `Also on this plan: ${named.join(", ")}`;
}

/** The sentence for a booking-concierge read grant — stated once, exported for its own test. */
export const SLIP_ADVISOR_CONCIERGE_READ_LINE = "Booking concierge (reads this plan)" as const;

export function slipAdvisorStandingLine(advisor: SlipRailAdvisor | null | undefined): string | null {
  if (!advisor) return null;
  if (isConciergeReadGrantAdvisor(advisor)) {
    return SLIP_ADVISOR_CONCIERGE_READ_LINE;
  }
  const name = slipAdvisorName(advisor);
  if (advisor.status === "pending") {
    return `Request sent — awaiting ${name ?? SLIP_ADVISOR_PENDING_FALLBACK_NAME}`;
  }
  return `${name ?? SLIP_ADVISOR_ADVISING_FALLBACK_NAME} is advising this plan`;
}
