/**
 * Earner activity emails — the ONE pure builder (ledger `2026-09-24-earner-email-notifications`).
 *
 * Decision-maker, Sep 24 2026: "if experts have made it this far to set up their accounts, they
 * should be able to see notifications … via email". The events below had an in-app notice or none
 * at all, and no email. Every one of them is built here so the wording, the escaping and the link
 * have one home (§18 rule 1). Pure: no DB, no env — the caller passes the absolute URL.
 *
 * §13: the email says what happened and links to where it can be read; it never quotes a message
 * body, a price or a rating the earner has not been shown in the app, and it never claims more
 * than the event (a quote REQUEST is not a booking; a cancellation is not a refund notice).
 */
import { escHtml } from "./email-escape";

/**
 * N1-1 (AUDIT-BACKOFFICE-OPS.md batch N1): the five kinds below the line were the whole set, and
 * that was the CEILING on back-office notification work, not a list of what had been considered.
 * Nine other findings in that audit are events an earner is never told about, and most of them
 * could not be emailed at all without a kind here: the fix was one ticket, not twenty. The kinds
 * added below are exactly the events that audit named, and nothing else.
 *
 * NOTHING IS SENT BY ADDING A KIND. A kind is the vocabulary plus the wording; the send sites are
 * the separate findings (N1-2 the local-event review decisions, N1-3 the ready-made review lane,
 * N1-4 quote accepted, N1-5 the two unnotified settlement paths). So this half is deliberately
 * inert, and a reader must not take a kind's presence as evidence that its event now notifies.
 *
 * ONE LIMIT, STATED: `sendActivityEmail` sends to EARNERS only, by its own rule. A quote being
 * ISSUED reaches a traveler, so it is NOT a kind here and cannot be served by this sender; only
 * the quote being ACCEPTED, which reaches the earner, is.
 */
export type ActivityEmailKind =
  | "new_message"
  | "advisor_invite"
  | "quote_request"
  | "booking_cancelled"
  | "review_received"
  // Our team's decision on something the earner submitted (N1-2 local events, N1-3 ready-mades).
  | "listing_approved"
  | "listing_changes_approved"
  | "listing_sent_back"
  | "listing_rejected"
  | "listing_paused"
  // The traveler accepted the price the earner sent (N1-4).
  | "quote_accepted"
  // Money left the platform towards the earner (N1-5).
  | "payout_paid";

export interface ActivityEmailInput {
  kind: ActivityEmailKind;
  /** Display name of the person who acted (sender, traveler). Omitted ⇒ "A traveler". */
  actorName?: string | null;
  /** What it is about: a plan label or a listing name. Omitted ⇒ said without it. */
  subject?: string | null;
  /** Absolute URL of the page where the earner acts on it. */
  url: string;
}

export interface ActivityEmail {
  subject: string;
  html: string;
  text: string;
}

function clean(v: string | null | undefined): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t.slice(0, 120) : null;
}

export function buildActivityEmail(input: ActivityEmailInput): ActivityEmail {
  const who = clean(input.actorName) ?? "A traveler";
  const about = clean(input.subject);
  let subject: string;
  let line: string;
  let cta: string;
  switch (input.kind) {
    case "new_message":
      subject = `New message from ${who}`;
      line = `${who} sent you a message on Traveloure.`;
      cta = "Read and reply";
      break;
    case "advisor_invite":
      subject = about ? `You've been invited to advise on ${about}` : "You've been invited to advise on a trip";
      line = `${who} invited you to help with ${about ?? "their trip"}. Accept it in your Inbox to get started — you can see the plan once you do.`;
      cta = "Open your Inbox";
      break;
    case "quote_request":
      subject = about ? `Quote requested: ${about}` : "A traveler asked you for a quote";
      line = `${who} asked you for a quote${about ? ` for ${about}` : ""}. Nothing is booked until you send a price and they accept it.`;
      cta = "Send a quote";
      break;
    case "booking_cancelled":
      subject = about ? `Booking cancelled: ${about}` : "A booking was cancelled";
      line = `${who} cancelled their booking${about ? ` for ${about}` : ""}.`;
      cta = "See the booking";
      break;
    case "review_received":
      subject = about ? `New review for ${about}` : "You received a new review";
      // Reviews are born `pending` (moderated): say it was left, never that it is live.
      line = `${who} left a review${about ? ` for ${about}` : ""}. It appears on your listing once it has been checked.`;
      cta = "See your listings";
      break;
    // N1-1, the review lane. `who` is our team here, never a traveler, so these four do not use
    // it; the wording says what was decided and what the earner can do next, and claims nothing
    // about the reason, which lives in the console where the reviewer wrote it.
    case "listing_approved":
      subject = about ? `Approved: ${about}` : "Your submission was approved";
      line = `${about ?? "What you submitted"} was approved and is live.`;
      cta = "See it in your console";
      break;
    case "listing_changes_approved":
      // An edit to an already-live listing: it was live throughout, so never say "is now live".
      subject = about ? `Your changes to ${about} were approved` : "Your changes were approved";
      line = `Your changes to ${about ?? "your listing"} were approved and are now the live version.`;
      cta = "See it in your console";
      break;
    case "listing_sent_back":
      subject = about ? `${about} needs a change` : "Your submission needs a change";
      line = `${about ?? "What you submitted"} was sent back for a change. The note explaining what is needed is in your console.`;
      cta = "Read the note";
      break;
    case "listing_rejected":
      subject = about ? `Not approved: ${about}` : "Your submission was not approved";
      line = `${about ?? "What you submitted"} was not approved. The reason is in your console.`;
      cta = "Read the reason";
      break;
    case "listing_paused":
      // Paused is reversible and is not a rejection: say what is true, and what ends it.
      subject = about ? `Paused: ${about}` : "One of your listings was paused";
      line = `${about ?? "Your listing"} was paused, so it is not on sale at the moment. Your console says what it needs before it goes back on.`;
      cta = "See what it needs";
      break;
    case "quote_accepted":
      // A quote accepted is not a payment: the booking still has to be paid for.
      subject = about ? `Quote accepted: ${about}` : "A traveler accepted your quote";
      line = `${who} accepted your quote${about ? ` for ${about}` : ""}. Your console shows whether it has been paid for yet.`;
      cta = "See the booking";
      break;
    case "payout_paid":
      // Sent is not arrived: never promise a date a bank has not given us.
      subject = about ? `Payout sent: ${about}` : "Your payout was sent";
      line = `Your payout${about ? ` of ${about}` : ""} was sent to your payout account. How long it takes to arrive is up to your bank.`;
      cta = "See your earnings";
      break;
  }
  const html =
    `<p>${escHtml(line)}</p>` +
    `<p><a href="${escHtml(input.url)}">${escHtml(cta)}</a></p>` +
    `<p style="color:#6b7280;font-size:12px">You can turn these emails off in your notification settings.</p>`;
  const text = `${line}\n\n${cta}: ${input.url}\n\nYou can turn these emails off in your notification settings.`;
  return { subject, html, text };
}
