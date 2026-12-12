/**
 * A WEEKLY AVAILABILITY WINDOW'S OWN RULE (P0-8).
 *
 * `PUT /api/provider/services/:id/availability-patterns` refuses a pattern whose end is not after
 * its start. That rule is right; what was missing was any way for the provider to satisfy it.
 *
 * The weekly editor drew Start time and Seats and NO END TIME, so `endTime` stayed at whatever the
 * row already carried - "17:00" on a new row. A provider setting a start of 18:00 therefore sent
 * 18:00 to 17:00 and got a 400 they could not act on: the field the server was complaining about
 * was not on the screen. Every evening start was permanently unsavable.
 *
 * So the control exists now, and this is the ONE statement of the rule both sides read, because a
 * client that restates a server's refusal drifts from it the moment one of them moves
 * (CLAUDE.md 18 rule 1). It compares the "HH:MM" strings directly, which is what the route already
 * did and is correct for a zero-padded 24-hour clock.
 */

/** True when the window is a real one: both times well formed, and the end after the start. */
export function availabilityWindowValid(startTime: string, endTime: string): boolean {
  if (!AVAILABILITY_HHMM_RE.test(startTime) || !AVAILABILITY_HHMM_RE.test(endTime)) return false;
  return endTime > startTime;
}

/** The same shape the route's own zod check uses. Stated here so the two cannot disagree. */
export const AVAILABILITY_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * An end time that makes a start time savable, for a control that has to offer one.
 *
 * Used ONLY to seed a new row or to repair a row the old editor left inverted - never to overwrite
 * an end the provider chose. It adds one hour, and clamps to 23:59 rather than wrapping past
 * midnight: a window that crosses midnight is not something this rule can express, and inventing
 * one would be a claim about the provider's day (CLAUDE.md 13).
 */
export function defaultEndFor(startTime: string): string {
  if (!AVAILABILITY_HHMM_RE.test(startTime)) return "17:00";
  const [h, m] = startTime.split(":").map((n) => parseInt(n, 10));
  if (h >= 23) return "23:59";
  return `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export const AVAILABILITY_WINDOW_COPY = {
  /** The route's own sentence, so the provider reads the same words before and after Save. */
  endAfterStart: "Each pattern's endTime must be after its startTime",
  /** What the editor says beside the fields, in the provider's own terms. */
  endAfterStartHint: "End time has to be after the start time.",
} as const;
