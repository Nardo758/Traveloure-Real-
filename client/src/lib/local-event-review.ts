/**
 * The admin verification panel's own rules and words (board-expert-local-events, view 3; E82 to E124).
 *
 * Approve is offered only with the reviewer's tick and no "Missing" check; the server refuses it otherwise too.
 * Send back needs a message for the expert.
 */
import { eventChecksBlock, type EventCheckLine, type EventCheckState } from "@shared/expert-local-events";

export const EVENT_REVIEW_COPY = {
  /** E82 */ heading: "Local events to verify",
  /** E85 */ newEvent: "New event",
  /** E86 */ when: "When",
  /** E87 */ where: "Where",
  /** E88 */ description: "Description",
  /** E89 */ howToVerify: "How to verify",
  /** E90 */ officialLink: "Official link",
  /** E92 */ noneSent: "None sent",
  /** E93 */ expertNote: "Expert's note",
  /** E94 */ openLink: "Open the link in a new tab",
  /** E95 */ liveEdit: "Edit to a live event",
  /** E96 */ whatChanged: "What changed",
  /** E97 */ checks: "Automated checks",
  /** E113 */ notes: "Reviewer notes",
  /** E114 */ notesHint: "Only our team sees these. The expert never does.",
  /** E115 */ message: "Message to the expert (sent when you send it back)",
  /** E116 */ tick: "I checked this event against the link, flyer or note",
  /** E117 */ sendBack: "Send back",
  /** E118 */ approve: "Approve and put on feed",
  /** E123 */ approveEdit: "Approve the edit",
  /** E124 */ takeOff: "Take off feed",
} as const;

/** E83 */
export const waitingLine = (n: number): string => `${n} waiting`;
/** E84 */
export const postedByLine = (name: string, sent: string | null): string => `Posted by ${name}, local expert${sent ? ` · sent ${sent}` : ""}`;

/** E98, E103, E106 */
export const CHECK_STATE_LABEL: Record<EventCheckState, string> = { met: "Met", check: "Check", missing: "Missing" };

export function canApproveEvent(input: { ticked: boolean; checks: readonly EventCheckLine[]; awaitsReview: boolean }): boolean {
  return input.awaitsReview && input.ticked && !eventChecksBlock(input.checks);
}

export function canSendBackEvent(input: { message: string; awaitsReview: boolean }): boolean {
  return input.awaitsReview && input.message.trim().length > 0;
}

const CHANGED_LABEL: Record<string, string> = {
  title: "Event title",
  venue: "Venue",
  venueAddress: "Address",
  venueLat: "Where",
  venueLng: "Where",
  neighbourhoodId: "Neighborhood",
  startsAt: "When",
  endsAt: "When",
  nights: "When",
  startTimeKnown: "When",
  blurb: "Description",
  officialUrl: "Official link",
  imagePath: "Cover photo",
  imageAuthor: "Cover photo",
  imageLicense: "Cover photo",
  imageSource: "Cover photo",
  priceKind: "Price",
  priceCents: "Price",
  priceCurrency: "Price",
};

/** The changed feed fields, as the labels the form uses, each once and in a steady order. */
export function changedLabels(fields: readonly string[]): string[] {
  const out: string[] = [];
  for (const f of fields) {
    const label = CHANGED_LABEL[f];
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}
