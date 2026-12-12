/**
 * Plan-share RSVP: the PURE half (ledger `2026-12-08-plan-share-rsvp`, Batch 2 item B1).
 *
 * No DB, no env, no network. This module owns the strict request shapes, the consent copy version
 * and the ONE set of normalisation rules the create and edit rails share:
 *   - `marketingOptIn` is true only when the friend also gave an email (a ticked box with no address
 *     has no way to be honoured, so it is stored false);
 *   - `dietaryNotes` is accepted ONLY on the guest-list boards (`hosted_events`, `celebrations`) and
 *     is dropped on every other board;
 *   - event answers are refused on a board with no event rows (`trips`, `group_travel`) and refused
 *     when any `experienceId` is not an event of THIS plan.
 *
 * The HTTP layer still owns the status codes; this module only says whether a body is legal and what
 * the stored row should say.
 */
import { z } from "zod";
import { PLAN_SHARE_STATUSES, type PlanShareStatus } from "./plan-share";

/** The consent wording version stored with every reply (`consent_copy_version`). */
export const PLAN_SHARE_CONSENT_COPY_VERSION = "plan-share-v1";

/** Boards whose guest list accepts a dietary note (design section 7 and D7). */
export const PLAN_SHARE_DIETARY_GROUPS = ["hosted_events", "celebrations"] as const;

/** Boards that carry events, so a per-event answer is a real question there. */
export const PLAN_SHARE_EVENT_ANSWER_GROUPS = ["hosted_events", "celebrations", "moments"] as const;

const optionalEmail = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email().max(255).optional(),
);

const eventAnswerSchema = z
  .object({
    experienceId: z.string().trim().min(1).max(255),
    status: z.enum(PLAN_SHARE_STATUSES),
  })
  .strict();

/**
 * The create body. Every object is `.strict()`; an unknown key is a 400, never silently stripped.
 * `partySize` defaults to 1 and is capped at 20 (D6); the plan-wide reply cap (D15) is enforced by
 * the service against the table, not here.
 */
export const createPlanShareRsvpSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: optionalEmail,
    status: z.enum(PLAN_SHARE_STATUSES),
    partySize: z.number().int().min(1).max(20).optional().default(1),
    eventAnswers: z.array(eventAnswerSchema).max(50).optional(),
    dietaryNotes: z.string().trim().max(500).optional(),
    marketingOptIn: z.boolean().optional().default(false),
  })
  .strict();

/** The edit body is the same shape; a reply is edited in place, never re-created. */
export const editPlanShareRsvpSchema = createPlanShareRsvpSchema;

export type CreatePlanShareRsvpInput = z.infer<typeof createPlanShareRsvpSchema>;
export type EditPlanShareRsvpInput = z.infer<typeof editPlanShareRsvpSchema>;

export interface NormalizedPlanShareRsvp {
  email: string | null;
  marketingOptIn: boolean;
  dietaryNotes: string | null;
  eventAnswers: Array<{ experienceId: string; status: PlanShareStatus }>;
}

export type PlanShareRsvpRulesResult =
  | { ok: true; value: NormalizedPlanShareRsvp }
  | { ok: false; code: "event_answers_not_allowed" | "foreign_experience" };

/**
 * Apply the server rules to an already schema-valid body. Pure and exhaustive: the caller passes the
 * plan's group and its real event ids, so this function never reads a table.
 */
export function applyPlanShareRsvpRules(input: {
  group: string;
  planEventIds: readonly string[];
  email?: string | null;
  marketingOptIn?: boolean;
  dietaryNotes?: string | null;
  eventAnswers?: ReadonlyArray<{ experienceId: string; status: PlanShareStatus }>;
}): PlanShareRsvpRulesResult {
  const group = String(input.group ?? "");
  const email = typeof input.email === "string" && input.email.trim() !== "" ? input.email.trim() : null;

  const rawAnswers = input.eventAnswers ?? [];
  if (rawAnswers.length > 0 && !(PLAN_SHARE_EVENT_ANSWER_GROUPS as readonly string[]).includes(group)) {
    return { ok: false, code: "event_answers_not_allowed" };
  }
  const planEventIds = new Set(input.planEventIds);
  const byExperience = new Map<string, { experienceId: string; status: PlanShareStatus }>();
  for (const answer of rawAnswers) {
    if (!planEventIds.has(answer.experienceId)) return { ok: false, code: "foreign_experience" };
    byExperience.set(answer.experienceId, { experienceId: answer.experienceId, status: answer.status });
  }

  const dietary =
    (PLAN_SHARE_DIETARY_GROUPS as readonly string[]).includes(group) &&
    typeof input.dietaryNotes === "string" &&
    input.dietaryNotes.trim() !== ""
      ? input.dietaryNotes.trim()
      : null;

  return {
    ok: true,
    value: {
      email,
      // A ticked box with no email is stored false: there is no way to honour the choice.
      marketingOptIn: email !== null && input.marketingOptIn === true,
      dietaryNotes: dietary,
      eventAnswers: Array.from(byExperience.values()),
    },
  };
}
