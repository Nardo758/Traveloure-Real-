import { Router } from "express";
import { getUserId } from "../utils/auth";
import Stripe from "stripe";
import { isAuthenticated } from "../replit_integrations/auth";
import { getBaseUrl } from "../services/stripe.service";
import { getStripeSecretKey } from "../utils/stripe-key";
// Batch L1: the form is resolved from the database, the write reports its row count, and the one
// status mapping is shared with the Stripe event handler.
import { IDENTITY_COPY, identityStatusFromSession } from "@shared/identity-verification";
import {
  countHeldListings,
  resolveIdentityForm,
  writeIdentityStatus,
} from "../services/identity-verification.service";
import { activateVerificationHeldListings } from "../services/publish-verification.service";

const router = Router();

const stripe = new Stripe(getStripeSecretKey()!, {
  apiVersion: "2024-12-18.acacia" as any,
});

// POST /api/identity/create-session — Stripe Identity individual verification
router.post("/create-session", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const { formType } = req.body as { formType: "expert" | "provider" };

    if (!formType || !["expert", "provider"].includes(formType)) {
      return res.status(400).json({ message: "formType must be 'expert' or 'provider'" });
    }

    // P0-13 and L1-2 (AUDIT-BACKOFFICE-OPS.md): THIS ROUTE REPORTED "PROCESSING" ON A WRITE THAT
    // TOUCHED NOTHING.
    //
    // `formType` arrived from the request body and chose a TABLE, and the UPDATE was a bare
    // `WHERE user_id` with no row count. An account with no form row of the named type had zero
    // rows written, and the route still answered with a verification URL, so the status screen
    // showed "Processing" over a row that did not exist and the person waited forever. The form is
    // resolved from the database first, and the write's row count is checked.
    //
    // The form is resolved BEFORE the Stripe session is created, so an account with no application
    // is refused without minting a verification session nothing can ever record the result of.
    const form = await resolveIdentityForm(userId, formType);
    if (!form) {
      return res.status(404).json({ message: IDENTITY_COPY.noForm, code: "no_application_form" });
    }

    const returnUrl = `${getBaseUrl()}/${form.formType === "expert" ? "expert-status" : "provider-status"}?verification=complete`;

    const session = await (stripe.identity.verificationSessions as any).create({
      type: "document",
      // The RESOLVED form type goes into the metadata, so the Stripe event handler is told which
      // row to write rather than being handed back the client's own guess.
      metadata: { user_id: userId, form_type: form.formType },
      return_url: returnUrl,
    });

    const written = await writeIdentityStatus({
      formType: form.formType,
      userId,
      status: "processing",
      sessionId: session.id,
    });
    if (written === 0) {
      // The row was there a moment ago and is not now. Say so instead of reporting progress: the
      // session exists at Stripe, but nothing here can record its result.
      console.error(
        `[identity/create-session] user ${userId}: the ${form.formType} form status write matched ` +
        `ZERO rows after the form resolved, so session ${session.id} has nowhere to land`,
      );
      return res.status(409).json({ message: IDENTITY_COPY.noForm, code: "form_row_vanished" });
    }

    res.json({ verificationUrl: session.url, sessionId: session.id, formType: form.formType });
  } catch (err: any) {
    console.error("Stripe Identity create-session error:", err);
    res.status(500).json({ message: err.message || "Failed to create verification session" });
  }
});

/**
 * POST /api/identity/recheck
 *
 * L1-3 and L1-4 (AUDIT-BACKOFFICE-OPS.md batch L1): THE WAY OUT OF "PROCESSING".
 *
 * Before this route, `processing` was terminal for the person in it. The Stripe event handler was the ONLY
 * writer of a verification result, it swallowed its own failures and ACKed, the write could match
 * zero rows and report success, and both status screens replaced the Verify button with a static
 * Processing badge in exactly that state. No admin route wrote the column, no reconcile job
 * existed, and `verificationSessions.retrieve` was called nowhere in the codebase. A lost event
 * delivery meant an account that could never publish and a person with nothing to click.
 *
 * This asks Stripe directly, for the caller's OWN session, and writes what it says through the one
 * shared mapping and the row-count-checked writer. It is the owner's half of L1-4 as well: a
 * verified result runs the SAME `activateVerificationHeldListings` the event handler runs, so a listing
 * stranded `approved+draft` by a missed delivery is promoted by the owner's own re-check instead of
 * waiting for a delivery that is never coming again.
 *
 * WHAT IT CANNOT DO, STATED. It writes the verification STATUS and promotes held listings; it
 * grants nothing else, and it cannot make a verification pass. The publish gate is unchanged and
 * is still the thing that decides whether a listing may go live, so a provider whose business
 * verification is still outstanding re-checks successfully and their listings correctly stay held.
 * It takes no body: the session is whichever one the caller's own form row holds, so there is no
 * identity in the request to get wrong (the section 19 posture).
 */
router.post("/recheck", isAuthenticated, async (req, res) => {
  try {
    const userId = getUserId(req)!;
    const form = await resolveIdentityForm(userId);
    if (!form) {
      return res.status(404).json({ message: IDENTITY_COPY.noForm, code: "no_application_form" });
    }
    if (!form.sessionId) {
      return res.status(409).json({ message: IDENTITY_COPY.noSession, code: "no_session" });
    }

    const session = await (stripe.identity.verificationSessions as any).retrieve(form.sessionId);
    const mapped = identityStatusFromSession(session?.status);
    if (!mapped) {
      // Stripe reported a status this build does not know. Nothing is written: mapping it onto the
      // nearest-looking value would record a verification decision nobody made, and the publish
      // gate reads that value (section 13).
      console.error(
        `[identity/recheck] user ${userId}: Stripe session ${form.sessionId} reports status ` +
        `"${session?.status}", which this build does not map. Nothing written.`,
      );
      return res.status(502).json({
        message: IDENTITY_COPY.unknownStatus,
        code: "unknown_stripe_status",
        stripeStatus: session?.status ?? null,
      });
    }

    const written = await writeIdentityStatus({
      formType: form.formType,
      userId,
      status: mapped,
      verifiedAt: mapped === "verified" ? new Date() : null,
    });
    if (written === 0) {
      console.error(`[identity/recheck] user ${userId}: the ${form.formType} form status write matched ZERO rows`);
      return res.status(409).json({ message: IDENTITY_COPY.noForm, code: "form_row_vanished" });
    }

    // L1-4, the owner's retry. Counted BEFORE so the answer can say what this re-check unblocked;
    // a promotion failure never fails the re-check, because the status write above is the durable
    // fact and the next re-check runs the promotion again.
    let activated = 0;
    let heldBefore = 0;
    if (mapped === "verified") {
      heldBefore = await countHeldListings(userId).catch(() => 0);
      activated = await activateVerificationHeldListings(userId).catch((err) => {
        console.error("[identity/recheck] activateVerificationHeldListings failed (non-fatal):", err);
        return 0;
      });
    }

    res.json({
      status: mapped,
      formType: form.formType,
      stripeStatus: session?.status ?? null,
      // Both numbers, so a surface can tell "nothing was held" from "the promotion did not run".
      heldListings: heldBefore,
      activatedListings: activated,
      message:
        mapped === "verified"
          ? IDENTITY_COPY.recheckVerified
          : mapped === "processing"
            ? IDENTITY_COPY.stillProcessing
            : null,
    });
  } catch (err: any) {
    console.error("Stripe Identity recheck error:", err);
    res.status(500).json({ message: err.message || "Failed to check your verification" });
  }
});

// POST /api/identity/business/create-inquiry — RETIRED (Persona KYB removed Aug 2026)
// Business verification is now derived from the provider's Stripe Connect Express account
// via the account.updated webhook. Stripe performs its own KYB during Express onboarding.
// Any existing client calling this endpoint should be directed to the Connect onboarding flow.
router.post("/business/create-inquiry", (_req, res) => {
  res.status(410).json({
    message: "Persona KYB has been retired. Business verification is now handled through Stripe Connect onboarding.",
    code: "PERSONA_KYB_RETIRED",
    action: "Complete your Stripe Connect onboarding to verify your business.",
  });
});

export default router;
