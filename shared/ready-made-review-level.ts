/**
 * REVIEW LEVELS, THE MONTHLY CHECK AND THE PAUSE (board-ready-made-builder round 2, sections 5 and 6; R86 to R103;
 * migration 483 parts B and C).
 *
 * Pure. One level rule and one monthly-check step, read by the author's panel, the admin review, the listing save
 * and the scheduled job. The numbers are the board's proposed ones (open question 4) and live here, in one place.
 */

export const LIGHT_REVIEW_MIN_APPROVED = 3;
export const LIGHT_REVIEW_MIN_SALES = 10;
export const LIGHT_REVIEW_CLEAN_DAYS = 90;
export const RECHECK_FIX_DAYS = 14;
export const RECHECK_INTERVAL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ReviewLevel = "full" | "light";

export interface ReviewLevelInput {
  /** The expert's approved ready-mades, each with when our team approved it. */
  approvals: ReadonlyArray<{ reviewedAt: Date | string | null }>;
  /** Purchases of the expert's ready-mades that were paid and not refunded. */
  salesCount: number;
  /** When each buyer concern was UPHELD (`dispute_outcome = 'upheld'`). A dismissed or open concern is not here. */
  upheldAt: ReadonlyArray<Date | string>;
  /** When each quality refund was made (a refund our team gave on a concern). */
  qualityRefundAt: ReadonlyArray<Date | string>;
  /** When each monthly check was left unfixed until the pause (`recheck_failed_at`). */
  recheckFailedAt: ReadonlyArray<Date | string>;
  now: Date;
}

export interface ReviewLevelResult {
  level: ReviewLevel;
  approved: number;
  sales: number;
  /** Whole days since the last reset event, or since the first approval when there is none. 0 with no approval. */
  cleanDays: number;
  approvedMet: boolean;
  salesMet: boolean;
  cleanMet: boolean;
  /** After a reset, light review also needs one approval made by our team after it. True when there was no reset. */
  reviewedSinceResetMet: boolean;
  /** The last event that puts an expert back on full review, or null. */
  lastResetAt: string | null;
  lastResetReason: "upheld_complaint" | "quality_refund" | "recheck_unfixed" | null;
}

const ms = (d: Date | string | null | undefined): number | null => {
  if (!d) return null;
  const t = d instanceof Date ? d.getTime() : Date.parse(d);
  return Number.isFinite(t) ? t : null;
};

export function evaluateReviewLevel(input: ReviewLevelInput): ReviewLevelResult {
  const now = input.now.getTime();
  const events: Array<{ at: number; reason: NonNullable<ReviewLevelResult["lastResetReason"]> }> = [];
  for (const d of input.upheldAt) { const t = ms(d); if (t !== null) events.push({ at: t, reason: "upheld_complaint" }); }
  for (const d of input.qualityRefundAt) { const t = ms(d); if (t !== null) events.push({ at: t, reason: "quality_refund" }); }
  for (const d of input.recheckFailedAt) { const t = ms(d); if (t !== null) events.push({ at: t, reason: "recheck_unfixed" }); }
  const last = events.filter((e) => e.at <= now).sort((a, b) => b.at - a.at)[0] ?? null;

  const approvalTimes = input.approvals.map((a) => ms(a.reviewedAt)).filter((t): t is number => t !== null && t <= now);
  const firstApproval = approvalTimes.length ? Math.min(...approvalTimes) : null;
  const cleanFrom = last ? last.at : firstApproval;
  const cleanDays = cleanFrom === null ? 0 : Math.max(0, Math.floor((now - cleanFrom) / DAY_MS));

  const approved = input.approvals.length;
  const sales = Math.max(0, Math.floor(input.salesCount));
  const approvedMet = approved >= LIGHT_REVIEW_MIN_APPROVED;
  const salesMet = sales >= LIGHT_REVIEW_MIN_SALES;
  const cleanMet = cleanDays >= LIGHT_REVIEW_CLEAN_DAYS;
  const reviewedSinceResetMet = last ? approvalTimes.some((t) => t > last.at) : true;
  return {
    level: approvedMet && salesMet && cleanMet && reviewedSinceResetMet ? "light" : "full",
    approved, sales, cleanDays, approvedMet, salesMet, cleanMet, reviewedSinceResetMet,
    lastResetAt: last ? new Date(last.at).toISOString() : null,
    lastResetReason: last ? last.reason : null,
  };
}

// ── The monthly check ──────────────────────────────────────────────────────────────────────────────────────────────

export type RecheckAction = "none" | "warn" | "pause" | "clear";

export interface RecheckStepInput {
  /** Does the version on sale fail the check right now? */
  failing: boolean;
  warnedAt: Date | string | null;
  pausedAt: Date | string | null;
  /** An edit is waiting for our team. The 14 days do not run out on the expert while we hold the fix. */
  editWaitingOnUs: boolean;
  now: Date;
}

/** The warning's deadline: 14 days after the warning. Null with no warning. */
export function recheckDeadline(warnedAt: Date | string | null | undefined): Date | null {
  const t = ms(warnedAt);
  return t === null ? null : new Date(t + RECHECK_FIX_DAYS * DAY_MS);
}

/**
 * What the monthly check does to one listing. A paused listing is left alone: it comes back only when the expert
 * asks and the gate passes. A first failure warns and the listing stays on sale. A failure still there at the
 * deadline pauses it. A pass during the warning clears it.
 */
export function recheckStep(input: RecheckStepInput): RecheckAction {
  if (ms(input.pausedAt) !== null) return "none";
  const warned = ms(input.warnedAt);
  if (!input.failing) return warned === null ? "none" : "clear";
  if (warned === null) return "warn";
  if (input.editWaitingOnUs) return "none";
  return input.now.getTime() >= warned + RECHECK_FIX_DAYS * DAY_MS ? "pause" : "none";
}

export type RecheckState = "ok" | "warned" | "paused";
export function recheckState(row: { recheckWarnedAt?: unknown; pausedAt?: unknown } | null | undefined): RecheckState {
  if (row?.pausedAt) return "paused";
  return row?.recheckWarnedAt ? "warned" : "ok";
}

/** May a new buyer see and buy this listing? The one sentence every public read and the purchase route agree on. */
export function isOnSale(row: { status?: unknown; active?: unknown; pausedAt?: unknown } | null | undefined): boolean {
  return row?.status === "approved" && row.active === true && !row.pausedAt;
}

// ── Light review: may this edit go on sale at once? ────────────────────────────────────────────────────────────────

const COVER_FIELDS = ["heroImageUrl", "heroImageMeta", "heroImageAuthor", "heroImageAuthorUrl", "heroImageLicence", "heroImageLicenceUrl", "heroImageSource", "heroImageSourceUrl"];

export type LightEditRefusal = "full_review" | "blocked" | "cover_changed" | "text_screen" | "paused";

/**
 * Under light review an edit that passes every block and the minimum score goes on sale at once and is checked
 * afterwards. Two things always wait for a person: a cover change (photo rights are confirmed by our team) and text
 * the public-record screen stops. Returns null when the edit may go on sale now.
 */
export function lightEditRefusal(input: {
  level: ReviewLevel;
  blockCount: number;
  pendingChanges: Record<string, unknown> | null;
  textHits: number;
  paused: boolean;
}): LightEditRefusal | null {
  if (input.level !== "light") return "full_review";
  if (input.paused) return "paused";
  if (input.blockCount > 0) return "blocked";
  if (COVER_FIELDS.some((f) => input.pendingChanges && f in input.pendingChanges)) return "cover_changed";
  if (input.textHits > 0) return "text_screen";
  return null;
}

// ── Copy (board strings as written; the rest is logged in WORDING-PROPOSALS as UNAPPROVED) ─────────────────────────

const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export function reviewDate(d: Date | string | null | undefined): string {
  const t = ms(d);
  return t === null ? "" : DATE.format(new Date(t));
}

export const REVIEW_LEVEL_COPY = {
  /** R86 */ heading: "Review level",
  /** R87 */ full: "Full review",
  /** R88 */ fullLine: "Every new listing and every edit is checked by our team before it goes on sale.",
  /** R89 */ light: "Light review",
  /** R90 */ lightLine: "Your edits go on sale at once and we check them afterwards. New listings are still checked first.",
  /** R91 */ howToEarn: "How to earn light review: 3 approved ready-mades, 10 sales, and no upheld complaint or quality refund in 90 days.",
  /** R92 */ backToFull: "You go back to full review after an upheld complaint, a quality refund, or a monthly check left unfixed.",
  afterReset: "After going back to full review you also need one new approval from our team.",
  afterCheckFlag: "On sale under light review. Check it now.",
  afterCheckDone: "Mark checked",
} as const;

/** R93 */
export function reviewProgressLine(r: Pick<ReviewLevelResult, "approved" | "sales" | "cleanDays">): string {
  return `Progress: ${Math.min(r.approved, LIGHT_REVIEW_MIN_APPROVED)} of ${LIGHT_REVIEW_MIN_APPROVED} approved, ${Math.min(r.sales, LIGHT_REVIEW_MIN_SALES)} of ${LIGHT_REVIEW_MIN_SALES} sales, ${LIGHT_REVIEW_CLEAN_DAYS} clean days: ${Math.min(r.cleanDays, LIGHT_REVIEW_CLEAN_DAYS)}`;
}

export const RECHECK_COPY = {
  /** R98 */ paused: "Paused",
  /** R99 */ pausedLine: "This listing is paused. Buyers can't see or buy it. Plans already bought are not affected.",
  /** R102 */ fixThese: "Fix these, then ask us to put it back on sale.",
  /** R103 */ askBack: "Ask to go back on sale",
  pausedByReviewer: "Our team paused this listing.",
  askedFull: "We have your request. Our team checks it before it goes back on sale.",
  askedBack: "The listing is back on sale.",
  askRefused: "Not ready yet. Fix what is listed, then ask again.",
  editWaiting: "Your fix is with our team. The listing is not paused while we check it.",
  storeUnavailableLine: "If you already bought it, your plan is in My plans and has not changed.",
  adminPause: "Pause listing",
  adminUnpause: "Put back on sale",
} as const;

/** R95, with the check's own line in place of the stop and time. */
export function recheckWarningLine(message: string, deadline: Date | string | null): string {
  return `Monthly check: ${message.replace(/\s+$/, "")} Fix it by ${reviewDate(deadline)} or the listing is paused.`;
}
/** R97 */
export function recheckDatesLine(lastChecked: Date | string | null, next: Date | string | null): string {
  return `Last checked ${reviewDate(lastChecked)}. Next check ${reviewDate(next)}.`;
}
/** R100 */
export function pausedBecauseLine(pausedAt: Date | string | null, count: number): string {
  return `Paused on ${reviewDate(pausedAt)} because ${count} ${count === 1 ? "stop needs" : "stops need"} fixing.`;
}
