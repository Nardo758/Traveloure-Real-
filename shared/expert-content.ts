/**
 * THE CONTENT STUDIO'S CONTENT LIBRARY: its value sets and its one admission rule (P0-11).
 *
 * `expert_content_items` carries no DB CHECK (migration 491, the publish-trap posture), so the
 * legal values live here and nowhere else - the page's type picker, the route's body schema and
 * the storage writer all read THIS, so a type added later is one edit (CLAUDE.md 18 rule 1).
 *
 * The body schemas are PICK-BASED (CLAUDE.md 19): a client may set the fields an author writes and
 * nothing else. `expert_user_id` is the session's, `published_at` and `instagram_post_id` are
 * stamped by the server, and none of the three is admissible from a body.
 */
import { z } from "zod";

/** The Studio's content types. The picker renders these; the route admits exactly these. */
export const EXPERT_CONTENT_TYPES = [
  "travel-guide",
  "review",
  "top-list",
  "photo-gallery",
  "video-content",
  "itinerary",
  "food-guide",
  "hotel-guide",
  "tips-tricks",
  "story",
] as const;
export type ExpertContentType = (typeof EXPERT_CONTENT_TYPES)[number];

/** The three words a row can say about itself. No DEFAULT anywhere: a row states its own status. */
export const EXPERT_CONTENT_STATUSES = ["draft", "scheduled", "published"] as const;
export type ExpertContentStatus = (typeof EXPERT_CONTENT_STATUSES)[number];

/**
 * The fields an author writes. Everything absent from this pick is the server's.
 *
 * `coverImageUrl` takes a URL or an empty string, because the form clears a field to "" rather
 * than removing it; the writer turns "" into NULL so "cleared" and "never set" land on the same
 * honest absence.
 */
export const expertContentBodySchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(255),
  contentType: z.enum(EXPERT_CONTENT_TYPES),
  description: z.string().trim().max(10000).optional(),
  destination: z.string().trim().max(255).optional(),
  coverImageUrl: z.string().trim().url("Enter a valid URL").max(2000).optional().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  instagramCaption: z.string().max(2200, "Instagram captions are limited to 2200 characters").optional(),
  instagramHashtags: z.string().max(1000).optional(),
  status: z.enum(EXPERT_CONTENT_STATUSES),
  /** An ISO instant, or null to clear. A scheduled row with no instant is refused below. */
  scheduledFor: z.string().datetime().nullable().optional(),
}).strict();

/** An edit may send any subset of the same fields, and nothing else. */
export const expertContentPatchSchema = expertContentBodySchema.partial().strict();

/** The status-only change the list's inline control sends. */
export const expertContentStatusSchema = z.object({
  status: z.enum(EXPERT_CONTENT_STATUSES),
}).strict();

export type ExpertContentProblem = "scheduled_without_instant" | "scheduled_in_past";

/**
 * What is wrong with a `scheduled` row, or null when the pair is coherent.
 *
 * A row that says `scheduled` with no instant is the same shape of defect as P0-10's deposit: it
 * records an intention nothing can act on. A past instant is refused rather than quietly treated
 * as "send now", which would publish something the author did not ask to publish yet.
 *
 * `now` is injected so this is pure and the test does not depend on the clock.
 */
export function expertContentScheduleProblem(
  input: { status?: string | null; scheduledFor?: string | Date | null },
  now: Date,
): ExpertContentProblem | null {
  if (input.status !== "scheduled") return null;
  if (!input.scheduledFor) return "scheduled_without_instant";
  const at = input.scheduledFor instanceof Date ? input.scheduledFor : new Date(input.scheduledFor);
  if (Number.isNaN(at.getTime())) return "scheduled_without_instant";
  return at.getTime() > now.getTime() ? null : "scheduled_in_past";
}

export const EXPERT_CONTENT_COPY: Record<ExpertContentProblem, string> = {
  scheduled_without_instant: "Pick the date and time this should go out, or save it as a draft.",
  scheduled_in_past: "That time has already passed. Pick a later one, or publish it now.",
};

/** The refusal code the write rails answer with. */
export const EXPERT_CONTENT_REFUSAL = "expert_content_schedule_invalid";

/**
 * There is no view or like counter, and this says so once for every reader.
 *
 * The Studio's two engagement cards read this instead of summing a column that does not exist:
 * a zero would be a claim that nothing was viewed (CLAUDE.md 13).
 */
export const EXPERT_CONTENT_NOT_MEASURED = "Not measured";
