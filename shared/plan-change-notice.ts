/**
 * The change sentence on a SHARED plan: who is told that a dates change moved stops to Ideas.
 *
 * Decision from the board-planning-facts lane, now ruled: the OWNER and the CO-PLANNERS see it in the updates panel,
 * a guest does not. A guest holds a share link, not a principal: there is no user row to notify, and the panel is a
 * signed-in surface. So the recipient set is built from principals only, and a guest can never be added to it by
 * accident because this function has no parameter for one.
 *
 * ONE implementation: the route that writes the notices and the test that pins them both read this.
 */
import { movedToIdeasSentence } from "./dates-shrink";

/** The sentence the updates panel shows for a dates change. */
export function planChangeNoticeText(movedCount: number): string {
  return movedToIdeasSentence(movedCount);
}

/** The notification type the updates panel already renders for plan changes. */
export const PLAN_CHANGE_NOTICE_TYPE = "itinerary_update";

/**
 * Every distinct principal on the plan: the owner first, then its collaborators and its accepted advisors. Nulls and
 * blanks are dropped, and the owner is never listed twice.
 */
export function planChangeNoticeRecipients(input: {
  ownerId?: string | null;
  collaboratorIds?: ReadonlyArray<string | null | undefined>;
  advisorIds?: ReadonlyArray<string | null | undefined>;
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string | null | undefined) => {
    const value = typeof id === "string" ? id.trim() : "";
    if (!value || seen.has(value)) return;
    seen.add(value);
    out.push(value);
  };
  push(input.ownerId);
  for (const id of input.collaboratorIds ?? []) push(id);
  for (const id of input.advisorIds ?? []) push(id);
  return out;
}
