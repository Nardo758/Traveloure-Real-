/**
 * Batch L1 (AUDIT-BACKOFFICE-OPS.md): WHOSE form a verification belongs to, and whether the write
 * actually landed.
 *
 * The identity rail had no answer to either question. `form_type` arrived from the client on the
 * create-session route and from Stripe metadata on the event handler, and in both places it simply chose
 * a table; the UPDATE was a bare `WHERE user_id = $1` with no row count, so an account with no form
 * row of that type had zero rows written and was told "processing". Combined with an event handler that
 * swallowed its own database failure and still ACKed, that made a lost or mis-addressed event a
 * terminal state with no way out, and it is also the root cause of listings stuck `approved+draft`
 * forever.
 *
 * This module answers both questions in one place: which form row exists for a user, and how many
 * rows a status write touched. Nothing here calls Stripe; the callers hold that.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { localExpertForms, providerServices, serviceProviderForms } from "@shared/schema";
import type { IdentityFormType, IdentityStatus } from "@shared/identity-verification";

export interface ResolvedIdentityForm {
  formType: IdentityFormType;
  /** The verification session already on the row, if the person has started one. */
  sessionId: string | null;
  status: string | null;
}

/**
 * The form row a verification status belongs to, read from the DATABASE rather than taken from a
 * caller.
 *
 * `requested` is the form type the client or the Stripe metadata named. It is honoured ONLY when a
 * row of that type exists, which makes it a preference and not an instruction: a request naming
 * `expert` for an account that holds only a provider form resolves to the provider form rather than
 * writing nothing into the expert table and reporting success.
 *
 * An account holding BOTH rows is a real case (a provider who also applied as an expert), so the
 * requested type decides, and with nothing requested the EXPERT row wins by a stated and arbitrary
 * tie-break rather than by accident. Returns null when the account holds neither: there is nothing
 * to write a status onto, and that is a refusal the caller must surface, not a table to pick.
 */
export async function resolveIdentityForm(
  userId: string,
  requested?: string | null,
): Promise<ResolvedIdentityForm | null> {
  const [expert] = await db
    .select({
      sessionId: localExpertForms.identityVerificationSessionId,
      status: localExpertForms.identityVerificationStatus,
    })
    .from(localExpertForms)
    .where(eq(localExpertForms.userId, userId))
    .limit(1);
  const [provider] = await db
    .select({
      sessionId: serviceProviderForms.identityVerificationSessionId,
      status: serviceProviderForms.identityVerificationStatus,
    })
    .from(serviceProviderForms)
    .where(eq(serviceProviderForms.userId, userId))
    .limit(1);

  const wants: IdentityFormType | null =
    requested === "expert" ? "expert" : requested === "provider" ? "provider" : null;

  if (wants === "expert" && expert) return { formType: "expert", sessionId: expert.sessionId ?? null, status: expert.status ?? null };
  if (wants === "provider" && provider) return { formType: "provider", sessionId: provider.sessionId ?? null, status: provider.status ?? null };
  if (expert) return { formType: "expert", sessionId: expert.sessionId ?? null, status: expert.status ?? null };
  if (provider) return { formType: "provider", sessionId: provider.sessionId ?? null, status: provider.status ?? null };
  return null;
}

/**
 * Write a verification status and SAY HOW MANY ROWS IT TOUCHED. Zero is the fact every caller in
 * this lane needed and none of them could see.
 *
 * `sessionId` is written only when given, so a status write never clears the session id the
 * re-check needs to ask Stripe about.
 */
export async function writeIdentityStatus(input: {
  formType: IdentityFormType;
  userId: string;
  status: IdentityStatus;
  verifiedAt?: Date | null;
  sessionId?: string | null;
}): Promise<number> {
  const updates: Record<string, unknown> = { identityVerificationStatus: input.status };
  if (input.verifiedAt) updates.identityVerifiedAt = input.verifiedAt;
  if (input.sessionId) updates.identityVerificationSessionId = input.sessionId;

  const rows =
    input.formType === "expert"
      ? await db
          .update(localExpertForms)
          .set(updates as any)
          .where(eq(localExpertForms.userId, input.userId))
          .returning({ id: localExpertForms.id })
      : await db
          .update(serviceProviderForms)
          .set(updates as any)
          .where(eq(serviceProviderForms.userId, input.userId))
          .returning({ id: serviceProviderForms.id });

  return rows.length;
}

/**
 * The session id to ask Stripe about, for a user whose form row holds one. Separate from
 * `resolveIdentityForm` only so a caller that already has the form does not read it twice.
 */
export async function identitySessionIdFor(userId: string, formType: IdentityFormType): Promise<string | null> {
  const resolved = await resolveIdentityForm(userId, formType);
  return resolved?.sessionId ?? null;
}

/**
 * How many listings this user holds in the by-construction HELD state (approved, still draft).
 * Read-only: it exists so the owner's own re-check can say what it unblocked, and so a caller can
 * tell "nothing was held" from "the promotion did not run" (section 13). Deliberately matches
 * `activateVerificationHeldListings`'s own WHERE, and like it never counts a `paused` row, which is
 * owner intent rather than the gate's held state.
 */
export async function countHeldListings(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(providerServices)
    .where(and(
      eq(providerServices.userId, userId),
      eq(providerServices.approvalStatus, "approved"),
      eq(providerServices.status, "draft"),
    ));
  return Number(row?.n ?? 0);
}
