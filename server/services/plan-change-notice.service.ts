/**
 * THE CHANGE SENTENCE ON A SHARED PLAN (ruled): the owner and the co-planners see it in the updates panel; a guest
 * does not. Recipients are principals only — a share-link guest has no user row and no panel — so the set is built
 * from the plan's owner, its collaborators and its accepted advisors.
 *
 * ONE implementation, beside the notice's own vocabulary (`@shared/plan-change-notice`), called from the one dates
 * PATCH after the move. It is BEST-EFFORT: a notice is an ancillary effect and may never fail the move that
 * authorized it (§15b), so every failure here is swallowed and the move stands.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { tripCollaborators, tripExpertAdvisors } from "@shared/schema";
import { PLAN_CHANGE_NOTICE_TYPE, planChangeNoticeRecipients, planChangeNoticeText } from "@shared/plan-change-notice";

export async function notifyPlanChangeMovedStops(input: {
  tripId: string;
  ownerId: string | null | undefined;
  movedCount: number;
}): Promise<void> {
  if (!input.tripId || !Number.isFinite(input.movedCount) || input.movedCount <= 0) return;
  try {
    const [collaborators, advisors] = await Promise.all([
      db
        .select({ userId: tripCollaborators.userId })
        .from(tripCollaborators)
        .where(eq(tripCollaborators.tripId, input.tripId)),
      db
        .select({ expertId: tripExpertAdvisors.localExpertId, status: tripExpertAdvisors.status })
        .from(tripExpertAdvisors)
        .where(eq(tripExpertAdvisors.tripId, input.tripId)),
    ]);
    const recipients = planChangeNoticeRecipients({
      ownerId: input.ownerId,
      collaboratorIds: collaborators.map((c) => c.userId),
      advisorIds: advisors
        .filter((a) => ["accepted", "assigned"].includes(String(a.status ?? "")))
        .map((a) => a.expertId),
    });
    const text = planChangeNoticeText(input.movedCount);
    const { storage } = await import("../storage");
    for (const userId of recipients) {
      await storage
        .createNotification({
          userId,
          type: PLAN_CHANGE_NOTICE_TYPE,
          title: text,
          message: text,
          relatedId: input.tripId,
          relatedType: "trip",
          data: { tripId: input.tripId, movedCount: input.movedCount },
        } as any)
        .catch(() => undefined);
    }
  } catch {
    /* a notice never fails the move */
  }
}
