/**
 * "Get tickets" — the event card's Book slot (Leon, Dec 3 2026; batch 4 amendment).
 *
 * The slot is UNCONDITIONAL: an event never hides its tickets action because a city has no
 * available expert. When the event carries its own `ticketUrl` the action opens that link;
 * otherwise it opens the EXISTING Booking Concierge rail (`/services?serviceType=concierge`,
 * catalog key `booking_concierge`) with the event's facts on the query. Today no existing door
 * consumes those query facts, so this is a filtered listing, never a new route.
 */
import { Link } from "wouter";

export interface EventTicketFacts {
  id?: string | null;
  title: string;
  city: string;
  firstDate?: string | null;
  lastDate?: string | null;
  venue?: string | null;
  ticketUrl?: string | null;
}

export const GET_TICKETS_LABEL = "Get tickets";

/** The existing concierge door, with the event's own facts on the query (nothing invented). */
export function getTicketsHref(event: EventTicketFacts): string {
  const params = new URLSearchParams({ serviceType: "concierge", event: event.title, eventCity: event.city });
  if (event.id) params.set("eventId", event.id);
  if (event.firstDate) params.set("eventDate", event.firstDate);
  if (event.lastDate) params.set("eventEndDate", event.lastDate);
  if (event.venue) params.set("eventVenue", event.venue);
  return `/services?${params.toString()}`;
}

/** The event's own ticket link, only when it is a real absolute URL. */
export function eventTicketUrl(event: EventTicketFacts): string | null {
  return typeof event.ticketUrl === "string" && /^https?:\/\//i.test(event.ticketUrl.trim())
    ? event.ticketUrl.trim()
    : null;
}

export function EventGetTicketsButton({
  event,
  testIdPrefix,
  className,
  onRequest,
  sent = false,
}: {
  event: EventTicketFacts;
  testIdPrefix: string;
  className?: string;
  /** No-ticket path: place an open expert-queue request instead of opening the concierge listing. */
  onRequest?: () => void;
  sent?: boolean;
}) {
  const ticketUrl = eventTicketUrl(event);
  const testId = `${testIdPrefix}-${event.id ?? "event"}`;

  if (ticketUrl) {
    return (
      <a
        href={ticketUrl}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={className}
        data-testid={testId}
        data-ticket-rail="external"
      >
        {GET_TICKETS_LABEL}
      </a>
    );
  }

  if (onRequest) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRequest(); }}
        className={className}
        data-testid={testId}
        data-ticket-rail="expert_queue"
        aria-live="polite"
      >
        {sent ? "Booking request sent" : GET_TICKETS_LABEL}
      </button>
    );
  }

  return (
    <Link
      href={getTicketsHref(event)}
      onClick={(e) => e.stopPropagation()}
      className={className}
      data-testid={testId}
      data-ticket-rail="booking_concierge"
    >
      {GET_TICKETS_LABEL}
    </Link>
  );
}
