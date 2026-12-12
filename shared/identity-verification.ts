/**
 * Batch L1 (AUDIT-BACKOFFICE-OPS.md): what a Stripe Identity session's status MEANS to us, as a
 * pure rule.
 *
 * WHY THIS IS ITS OWN RULE. The Stripe event handler mapped two event types inline and the rest of the platform
 * had no mapping at all, so there was no way to ask "what does Stripe say now" outside an event
 * delivery. A lost delivery was therefore terminal: the handler swallowed its own failure and still
 * ACKed, the write could match zero rows and report success, and the UI replaced the Verify button
 * with a static Processing badge in exactly that state. One rule, read by the event handler and by the
 * owner's own re-check, is what makes the second path possible at all (section 18 rule 1).
 *
 * A STATUS WE DO NOT KNOW RETURNS null, AND null IS AN ANSWER (section 13). Stripe may add a
 * session status; mapping an unrecognised one onto the nearest-looking local value would write a
 * verification decision nobody made, and the publish gate reads that value. The callers leave the
 * stored status untouched and say what they saw instead.
 */

/** The values `local_expert_forms.identity_verification_status` and its provider twin hold. */
export const IDENTITY_STATUSES = ["pending", "processing", "verified", "failed"] as const;
export type IdentityStatus = (typeof IDENTITY_STATUSES)[number];

export type IdentityFormType = "expert" | "provider";

/**
 * Stripe Identity session status -> our stored status.
 *
 *   verified       -> verified     the check passed
 *   processing     -> processing   Stripe is still working
 *   requires_input -> failed       the check did not pass and can be retried; the event handler's own
 *                                  existing mapping, kept verbatim
 *   canceled       -> pending      the session was abandoned, which is NOT a failed check. Calling
 *                                  it failed would tell the person their ID was rejected when
 *                                  nobody looked at it; pending is where they started and it puts
 *                                  the Verify button back.
 */
export function identityStatusFromSession(stripeStatus: string | null | undefined): IdentityStatus | null {
  switch (stripeStatus) {
    case "verified": return "verified";
    case "processing": return "processing";
    case "requires_input": return "failed";
    case "canceled": return "pending";
    default: return null;
  }
}

/** The one event-type mapping the identity event handler reads, so it and the re-check cannot disagree. */
export function identityStatusFromEventType(eventType: string | null | undefined): IdentityStatus | null {
  switch (eventType) {
    case "identity.verification_session.verified": return "verified";
    case "identity.verification_session.requires_input": return "failed";
    case "identity.verification_session.processing": return "processing";
    case "identity.verification_session.canceled": return "pending";
    default: return null;
  }
}

/** True when this status is the one that satisfies the identity half of the publish gate. */
export function identityIsVerified(status: string | null | undefined): boolean {
  return status === "verified";
}

/**
 * True when the person is waiting on us and cannot act: the state the UI used to render as a dead
 * end. A re-check is offered here and nowhere else, because in every other state the person already
 * has a button.
 */
export function identityCanRecheck(status: string | null | undefined): boolean {
  return status === "processing";
}

export const IDENTITY_COPY = {
  /** Offered beside the Processing badge. */
  recheckAction: "Check again",
  recheckBusy: "Checking...",
  /** Said under the badge, so the person knows the button is not a second submission. */
  recheckHint: "Still processing? Check again to ask Stripe for the latest result.",
  /** Stripe still says processing. Never phrased as a failure. */
  stillProcessing: "Stripe is still processing your verification. Nothing more is needed from you yet.",
  /** The re-check ran and Stripe reported a status we do not recognise. */
  unknownStatus: "We could not read the result of your verification. Nothing has changed; please try again shortly.",
  /** There is no session to ask about. */
  noSession: "We have no verification to check yet. Start one and we will take it from there.",
  /** The verification succeeded on a re-check rather than through a Stripe event. */
  recheckVerified: "Your identity is verified.",
  /** No form row for this account at all, so there is nothing to write a status onto. */
  noForm: "We could not find an application for this account.",
} as const;
