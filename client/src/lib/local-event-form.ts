/**
 * Local events posted by local experts: the form's own rules and words (board-expert-local-events, E1 to E128).
 *
 * The form checks an event with the SAME rule the server runs (`admitEventSubmission`), so a refusal reads the same
 * before and after the request. The one thing only the server knows is the partner site list, so a reseller link is
 * refused there and shown under the link field when it comes back.
 *
 * The price is one of three answers: Free, Paid, or no price line. There is no fourth.
 */
import {
  admitEventSubmission,
  eventCity,
  eventSubmissionBodySchema,
  EVENT_COPY,
  EVENT_DESCRIPTION_MAX,
  type EventIssue,
} from "@shared/expert-local-events";
import { localDate } from "@shared/city-events";

export type EventPriceChoice = "free" | "paid" | "none";

export interface EventFormState {
  title: string;
  city: string;
  neighbourhoodId: string;
  venue: string;
  venueAddress: string;
  pin: { lat: number; lng: number } | null;
  startsOn: string;
  startTime: string;
  timeNotAnnounced: boolean;
  endsOn: string;
  endTime: string;
  price: EventPriceChoice;
  priceAmount: string;
  description: string;
  imagePath: string;
  imageAuthor: string;
  imageLicense: string;
  imageSource: string;
  verifyKind: "link" | "note";
  verifyUrl: string;
  verifyNote: string;
}

export const EMPTY_EVENT_FORM: EventFormState = {
  title: "", city: "", neighbourhoodId: "", venue: "", venueAddress: "", pin: null,
  startsOn: "", startTime: "", timeNotAnnounced: false, endsOn: "", endTime: "",
  price: "none", priceAmount: "", description: "",
  imagePath: "", imageAuthor: "", imageLicense: "", imageSource: "",
  verifyKind: "link", verifyUrl: "", verifyNote: "",
};

/** The board's strings for the form and the list, by number. E127 is dropped (ruling Q3); E40, E46 are out of v1 (Q5). */
export const LOCAL_EVENT_COPY = {
  /** E1 */ post: "Post a local event",
  /** E2 */ cancel: "Cancel",
  /** E4 */ title: "Event title",
  /** E5 */ city: "City",
  /** E7 */ neighbourhood: "Neighborhood (optional)",
  /** E8 */ venue: "Venue",
  /** E9 */ address: "Address",
  /** E10 */ pinAsk: "Where is it? Drop the pin on the venue.",
  /** E11 */ pinSet: "Pin set. Drag it to move.",
  /** E12 */ starts: "Starts",
  /** E13 */ startTime: "Start time",
  /** E14 */ ends: "Ends (optional)",
  /** E15 */ endTime: "End time (optional)",
  /** E16 */ timeNotAnnounced: "The start time is not announced yet",
  /** E17 */ dateOnly: "We show the date only, never a made-up time.",
  /** E18 */ price: "Price",
  /** E19 */ free: "Free",
  /** E20 */ paid: "Paid",
  /** E21 */ noPrice: "Don't show a price",
  /** E22 */ priceHint: "Pick Free only when entry costs nothing. If you are not sure, don't show a price.",
  /** E23 */ pricePerPerson: "Price per person",
  /** E24 */ currency: "Currency",
  /** E25 */ priceAmountHint: "The entry price the organizer lists. Whole amount, no fees added.",
  /** E26 */ description: "Short description",
  /** E28 */ cover: "Cover photo",
  /** E29 */ photoLink: "Photo link",
  /** E30, without Pexels: the hosts an event card can show. */
  photoHint: "From Wikimedia Commons or Unsplash, or a photo you took.",
  /** E31 */ photographer: "Photographer",
  /** E32 */ license: "License",
  /** E34 */ source: "Source",
  /** E35 */ coverRule: "A cover needs a photographer, a license and a source. Without all three it is not shown.",
  /** E38 */ verify: "How can our team verify this?",
  /** E39 */ verifyLink: "Official event link",
  /** E41 */ verifyNote: "Note for reviewers",
  /** E42 */ organizerLink: "Link to the organizer's page",
  /** E43 */ organizerHint: "The organizer's own page, not a ticket reseller.",
  /** E44 */ anythingElse: "Anything else we should know? (optional)",
  /** E45 */ teamOnly: "Only our team sees this.",
  /** E47 */ howYouKnow: "Tell us how you know about this event.",
  /** E49 */ goToField: "Go to the field",
  /** E50 */ send: "Send for verification",
  /** E51 */ afterSend: "After you send it, our team checks it. You can edit or withdraw it at any time.",
  /** E61 */ myEvents: "My submitted events",
  /** E65 */ edit: "Edit",
  /** E66 */ withdraw: "Withdraw",
  /** E69 */ viewOnFeed: "View on feed",
  /** E71 */ teamMessage: "Message from our team",
  /** E72 */ fixAndSend: "Fix and send again",
  /** E74 */ over: "This event is over. It is no longer on the feed.",
  /** E76 */ liveEditNote: "This event is live. Your edit goes to our team first. The checked version stays on the feed.",
  /** E77 */ withdrawAsk: "Take this event off the feed? You can post it again later.",
  /** E78 */ withdrawYes: "Yes, withdraw",
  /** E79 */ keep: "Keep it",
  /** E81 */ none: "You have not posted an event yet.",
} as const;

/** The three price answers, in the board's order. */
export const EVENT_PRICE_OPTIONS: ReadonlyArray<{ value: EventPriceChoice; label: string }> = [
  { value: "free", label: LOCAL_EVENT_COPY.free },
  { value: "paid", label: LOCAL_EVENT_COPY.paid },
  { value: "none", label: LOCAL_EVENT_COPY.noPrice },
];

/** E27 */
export const descriptionCount = (text: string): string => `${text.length} of ${EVENT_DESCRIPTION_MAX} characters`;

const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/** The price a paid event sends: a whole amount above zero, or nothing. */
export function paidAmount(raw: string): number | null {
  const s = raw.trim().replace(/,/g, "");
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The request body, built from the form. Only the keys the server's body schema names. */
export function eventFormBody(form: EventFormState) {
  return {
    title: form.title.trim(),
    city: form.city.trim(),
    neighbourhoodId: orNull(form.neighbourhoodId),
    venue: form.venue.trim(),
    venueAddress: orNull(form.venueAddress),
    venueLat: form.pin ? form.pin.lat : null,
    venueLng: form.pin ? form.pin.lng : null,
    startsOn: orNull(form.startsOn),
    startTime: form.timeNotAnnounced ? null : orNull(form.startTime),
    endsOn: orNull(form.endsOn),
    endTime: orNull(form.endTime),
    priceKind: form.price === "none" ? null : form.price,
    priceAmount: form.price === "paid" ? paidAmount(form.priceAmount) : null,
    description: orNull(form.description),
    imagePath: orNull(form.imagePath),
    imageAuthor: orNull(form.imageAuthor),
    imageLicense: orNull(form.imageLicense),
    imageSource: orNull(form.imageSource),
    verifyKind: form.verifyKind,
    verifyUrl: form.verifyKind === "link" ? orNull(form.verifyUrl) : null,
    verifyNote: orNull(form.verifyNote),
  };
}

/**
 * Every problem with the form, each with the field it belongs to. Title and venue are asked first in the board's own
 * words; the rest is the shared admission rule.
 */
export function eventFormIssues(
  form: EventFormState,
  ctx: { approvedCities: readonly string[]; sentThisWeek: number; isNew: boolean; now: Date },
): EventIssue[] {
  const issues: EventIssue[] = [];
  if (!form.title.trim()) issues.push({ field: "title", message: EVENT_COPY.addTitle });
  if (!form.venue.trim()) issues.push({ field: "venue", message: EVENT_COPY.addVenue });
  const body = eventFormBody(form);
  const parsed = eventSubmissionBodySchema.safeParse({ ...body, title: body.title || "-", venue: body.venue || "-", city: body.city || "-" });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "form");
      if (!issues.some((i) => i.field === field)) issues.push({ field, message: issue.message });
    }
    return issues;
  }
  const admitted = admitEventSubmission(parsed.data, { approvedCities: ctx.approvedCities, partnerHosts: [], sentThisWeek: ctx.sentThisWeek, isNew: ctx.isNew, now: ctx.now });
  if (!admitted.ok) issues.push(...admitted.issues);
  return issues;
}

/** E33, E36, E37: which credit parts a cover still needs. Empty when there is no photo link. */
export function coverCreditNotes(form: Pick<EventFormState, "imagePath" | "imageAuthor" | "imageLicense" | "imageSource">): EventIssue[] {
  if (!form.imagePath.trim()) return [];
  const notes: EventIssue[] = [];
  if (!form.imageAuthor.trim()) notes.push({ field: "imageAuthor", message: EVENT_COPY.addPhotographer });
  if (!form.imageLicense.trim()) notes.push({ field: "imageLicense", message: EVENT_COPY.addLicense });
  if (!form.imageSource.trim()) notes.push({ field: "imageSource", message: EVENT_COPY.addSource });
  return notes;
}

/** The DOM id of the control an issue points at ("Go to the field"). */
export function eventFieldId(field: string): string {
  const map: Record<string, string> = { pin: "event-pin", verify: "event-verify", verifyUrl: "event-verifyUrl", form: "event-form-top", priceAmount: "event-priceAmount" };
  return map[field] ?? `event-${field}`;
}

const clock = (d: Date, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(d);

/** The submission an expert reads, as the list and the edit form use it. */
export interface MyEventView {
  id: string;
  status: string;
  editReviewStatus: string | null;
  displayStatus: "withdrawn" | "ended" | "sent_back" | "in_review" | "live";
  title: string;
  city: string;
  neighbourhoodId: string | null;
  venue: string;
  venueAddress: string | null;
  venueLat: number | null;
  venueLng: number | null;
  startsAt: string;
  endsAt: string | null;
  startTimeKnown: boolean;
  priceKind: string | null;
  priceCents: number | null;
  priceCurrency: string | null;
  priceLine: string | null;
  description: string | null;
  imagePath: string | null;
  imageAuthor: string | null;
  imageLicense: string | null;
  imageSource: string | null;
  verifyKind: string | null;
  verifyUrl: string | null;
  verifyNote: string | null;
  teamMessage: string | null;
  editWaiting: boolean;
  canEdit: boolean;
  canWithdraw: boolean;
  submittedAt: string | null;
  reviewedAt: string | null;
}

/** The edit form's starting values, read in the event city's own time. */
export function eventFormFromSubmission(view: MyEventView): EventFormState {
  const zone = eventCity(view.city)?.timeZone ?? "UTC";
  const start = new Date(view.startsAt);
  const end = view.endsAt ? new Date(view.endsAt) : null;
  const endClock = end ? clock(end, zone) : "";
  return {
    title: view.title,
    city: view.city,
    neighbourhoodId: view.neighbourhoodId ?? "",
    venue: view.venue,
    venueAddress: view.venueAddress ?? "",
    pin: view.venueLat != null && view.venueLng != null ? { lat: Number(view.venueLat), lng: Number(view.venueLng) } : null,
    startsOn: localDate(start, zone),
    startTime: view.startTimeKnown ? clock(start, zone) : "",
    timeNotAnnounced: !view.startTimeKnown,
    endsOn: end ? localDate(end, zone) : "",
    // An end day with no time is stored as the end of that day; it comes back as no time.
    endTime: endClock === "23:59" ? "" : endClock,
    price: view.priceKind === "free" ? "free" : view.priceKind === "paid" ? "paid" : "none",
    priceAmount: view.priceKind === "paid" && view.priceCents ? String(Math.round(view.priceCents / 100)) : "",
    description: view.description ?? "",
    imagePath: view.imagePath ?? "",
    imageAuthor: view.imageAuthor ?? "",
    imageLicense: view.imageLicense ?? "",
    imageSource: view.imageSource ?? "",
    verifyKind: view.verifyKind === "note" ? "note" : "link",
    verifyUrl: view.verifyUrl ?? "",
    verifyNote: view.verifyNote ?? "",
  };
}

/** "Dec 11, 2026" in the event city's time. */
export function eventDay(value: string | Date | null | undefined, city: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: eventCity(city)?.timeZone ?? "UTC" });
}

/** "Sat, Dec 19, 2026, 6:00 pm" or the date alone when no time is announced; a later end is added after "to". */
export function eventWhenLine(e: { startsAt: string | Date; endsAt?: string | Date | null; startTimeKnown?: boolean; city: string }): string {
  const zone = eventCity(e.city)?.timeZone ?? "UTC";
  const day = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: zone });
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }).toLowerCase();
  const start = new Date(e.startsAt);
  let line = e.startTimeKnown ? `${day(start)}, ${time(start)}` : day(start);
  if (e.endsAt) {
    const end = new Date(e.endsAt);
    const sameDay = localDate(start, zone) === localDate(end, zone);
    const endOfDay = clock(end, zone) === "23:59";
    if (!sameDay) line += ` to ${day(end)}${endOfDay ? "" : `, ${time(end)}`}`;
    else if (!endOfDay && e.startTimeKnown) line += ` to ${time(end)}`;
  }
  return line;
}

/** The list card's status pill and the line under it (E63, E64, E67, E68, E70, E73, E74, E80). */
export function eventStatusText(view: Pick<MyEventView, "displayStatus" | "submittedAt" | "reviewedAt" | "city">): { pill: string; line: string | null } {
  switch (view.displayStatus) {
    case "in_review": {
      const sent = eventDay(view.submittedAt, view.city);
      return { pill: EVENT_COPY.inReview, line: sent ? `Sent ${sent}. Our team is checking it.` : "Our team is checking it." };
    }
    case "live": {
      const checked = eventDay(view.reviewedAt, view.city);
      return { pill: EVENT_COPY.live, line: checked ? `Checked ${checked}. Travelers can see it.` : "Travelers can see it." };
    }
    case "sent_back":
      return { pill: EVENT_COPY.sentBack, line: null };
    case "ended":
      return { pill: EVENT_COPY.ended, line: LOCAL_EVENT_COPY.over };
    default:
      return { pill: EVENT_COPY.withdrawn, line: null };
  }
}
