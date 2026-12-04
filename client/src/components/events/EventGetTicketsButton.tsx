/**
 * "Get tickets" — the event card's Book slot (Leon, Dec 3 2026).
 *
 * It opens the EXISTING Booking Concierge rail (`/services?serviceType=concierge`, catalog key
 * `booking_concierge`). The event facts are carried in the query so the concierge page can adopt
 * them once it accepts a prefill; today no existing door consumes them, so this is a filtered
 * listing, never a new route.
 */
import { Link } from "wouter";
import { useExpertAvailability } from "@/lib/expert-availability";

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

export function EventGetTicketsButton({
  event,
  testIdPrefix,
  className,
}: {
  event: EventTicketFacts;
  testIdPrefix: string;
  className?: string;
}) {
  const expertAvailable = useExpertAvailability({ city: event.city });
  if (!expertAvailable) return null;
  return (
    <Link
      href={getTicketsHref(event)}
      onClick={(e) => e.stopPropagation()}
      className={className}
      data-testid={`${testIdPrefix}-${event.id ?? "event"}`}
      data-ticket-rail="booking_concierge"
    >
      {GET_TICKETS_LABEL}
    </Link>
  );
}
