/**
 * LIVE EDITS ON AN APPROVED READY-MADE (board-ready-made-builder round 2, answer 1; migration 483 part A).
 *
 * An approved listing stays on sale exactly as approved while its author edits it. Buyers read and buy the live row
 * and the frozen copy of the build (`live_trip_id`). The author's edits to the listing's buyer-facing fields are HELD
 * in `pending_changes`; edits to stops and legs go to the author's own build, which buyers no longer read. An admin
 * approving the edit promotes both in one statement.
 *
 * Pure. One list of held fields, one overlay, one merge, read by the listing save, the author's reads, the gate and
 * the admin review.
 */

/** The listing fields a buyer reads. On a live listing a change to any of them is held, never written to the row. */
export const READY_MADE_HELD_FIELDS = [
  "title", "durationDays", "planType", "planTypeCustom", "bestSeason", "pricingMode", "priceCents",
  "heroImageUrl", "heroImageMeta",
  "heroImageAuthor", "heroImageAuthorUrl", "heroImageLicence", "heroImageLicenceUrl", "heroImageSource", "heroImageSourceUrl",
  "transportState", "transportPickupType", "transportNote", "transportPickupPlace",
  "goodToKnow", "petsWelcome",
] as const;
export type ReadyMadeHeldField = (typeof READY_MADE_HELD_FIELDS)[number];
const HELD = new Set<string>(READY_MADE_HELD_FIELDS);

/** What the admin sees for each held field. */
export const READY_MADE_HELD_FIELD_LABEL: Record<ReadyMadeHeldField, string> = {
  title: "Title",
  durationDays: "Days",
  planType: "Type of plan",
  planTypeCustom: "Type of plan",
  bestSeason: "Best season",
  pricingMode: "Price",
  priceCents: "Price",
  heroImageUrl: "Cover photo",
  heroImageMeta: "Cover photo",
  heroImageAuthor: "Cover photo",
  heroImageAuthorUrl: "Cover photo",
  heroImageLicence: "Cover photo",
  heroImageLicenceUrl: "Cover photo",
  heroImageSource: "Cover photo",
  heroImageSourceUrl: "Cover photo",
  transportState: "Transport between stops",
  transportPickupType: "Transport between stops",
  transportNote: "Transport between stops",
  transportPickupPlace: "Transport between stops",
  goodToKnow: "Good to know",
  petsWelcome: "Pets",
};
export const READY_MADE_STOPS_CHANGE_LABEL = "Stops and legs";

type Row = Record<string, any>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The stored held changes as a plain object of held fields only, or null. Anything else in the column is ignored. */
export function readPendingChanges(value: unknown): Partial<Record<ReadyMadeHeldField, unknown>> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Row = {};
  for (const [k, v] of Object.entries(value as Row)) if (HELD.has(k)) out[k] = v;
  return Object.keys(out).length ? out : null;
}

/** Is this listing live with a frozen copy, so that edits are held? */
export function holdsLiveEdits(row: { status?: unknown; liveTripId?: unknown } | null | undefined): boolean {
  return row?.status === "approved" && typeof row.liveTripId === "string" && row.liveTripId !== "";
}

/** The author's view of the listing: the live row with the held changes on top. Buyers never get this. */
export function authorDraftView<T extends Row>(row: T): T {
  const pending = holdsLiveEdits(row) ? readPendingChanges(row.pendingChanges) : null;
  return pending ? ({ ...row, ...pending } as T) : row;
}

/** Split a listing save into the fields to hold and the fields to write to the row. */
export function splitLiveEditPatch(patch: Row): { held: Row; direct: Row } {
  const held: Row = {};
  const direct: Row = {};
  for (const [k, v] of Object.entries(patch)) (HELD.has(k) ? held : direct)[k] = v;
  return { held, direct };
}

/**
 * The held changes after a save: the stored ones with this save on top, minus anything now equal to the live row.
 * Null when nothing differs from what buyers see.
 */
export function mergePendingChanges(live: Row, stored: unknown, held: Row): Row | null {
  const next: Row = { ...(readPendingChanges(stored) ?? {}), ...held };
  for (const k of Object.keys(next)) if (same(next[k], live[k])) delete next[k];
  return Object.keys(next).length ? next : null;
}

/** The names of what an edit changes, for the admin: one label per group, in the listing panel's order. */
export function pendingChangeLabels(pending: unknown, stopsChanged = false): string[] {
  const p = readPendingChanges(pending) ?? {};
  const labels: string[] = [];
  for (const f of READY_MADE_HELD_FIELDS) {
    if (!(f in p)) continue;
    const label = READY_MADE_HELD_FIELD_LABEL[f];
    if (!labels.includes(label)) labels.push(label);
  }
  if (stopsChanged) labels.push(READY_MADE_STOPS_CHANGE_LABEL);
  return labels;
}

export type LiveEditState = "none" | "pending" | "rejected";
export function liveEditState(row: { status?: unknown; editReviewStatus?: unknown } | null | undefined): LiveEditState {
  if (row?.status !== "approved") return "none";
  return row.editReviewStatus === "pending" ? "pending" : row.editReviewStatus === "rejected" ? "rejected" : "none";
}

export const LIVE_EDIT_COPY = {
  /** R47 */
  liveNote: "This listing is live. Saving a change to a stop or a leg sends it back to review.",
  /** R48 */
  boughtUnchanged: "Plans already bought do not change.",
  /** R50 */
  waits: "Your change waits for approval. Buyers keep getting the approved version until then.",
  /** R56 */
  inReview: "Edit in review. The approved version is still on sale.",
  /** R57 */
  inputsAlso: "Transport and Good to know changes also go to review.",
  changesAsked: "We asked for changes to your edit. The approved version is still on sale.",
  messageHeading: "Message from our team",
  editFlag: "Edit to a live listing",
  editFlagLine: "The approved version stays on sale while this edit is reviewed.",
  changedHeading: "What this edit changes",
} as const;

/** Reviewer notes are our team's own (R83, R84); the message is what the expert reads. */
export const REVIEW_COPY = {
  notesLabel: "Reviewer notes",
  notesHint: "Only our team sees these.",
  messageLabel: "Message to the expert (sent with a return)",
  sendBack: "Send back",
  reject: "Reject",
  approve: "Approve",
  approveEdit: "Approve edit",
  checklistHeading: "Checklist (same lines the author sees)",
  messageRequired: "Write a message to the expert before you send this back.",
  minScoreLabel: "Minimum quality score to submit",
  minScoreHint: "A whole number from 0 to 100. It applies to every ready-made.",
  minScoreSave: "Save minimum",
  minScoreRefusal: "The minimum is a whole number from 0 to 100.",
} as const;
export function notReadyLine(count: number): string {
  return `Not ready: ${count} to fix. Approve is off until the author fixes them.`;
}
export const REVIEW_NOTES_MAX_CHARS = 4000;
export const REVIEW_MESSAGE_MAX_CHARS = 2000;

/** The admin's minimum-score entry: a whole number from 0 to 100, or null when it is anything else. Pure. */
export function admitMinQualityScore(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,3}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

/** Is this request a write to a build's stops, legs or notes? The live-edit hook reads only these. Pure. */
export function isBuildContentWrite(method: string, path: string): boolean {
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(method.toUpperCase())) return false;
  return /^\/api\/trips\/[^/]+\/.+/.test(path) || /^\/api\/transport-legs\/[^/]+\//.test(path) || /^\/api\/itinerary-items\/[^/]+\//.test(path);
}
