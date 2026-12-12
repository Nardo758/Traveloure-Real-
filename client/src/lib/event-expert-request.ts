/** EVENTS-ROW-3c: place an event help request on the existing expert_requests queue. */
import type { CityEventCard } from "@shared/city-events";

export function eventExpertRequestPayload(event: CityEventCard, tripId: string | null) {
  const ask = {
    destination: event.city,
    event: {
      id: event.sourceId ?? event.id,
      title: event.title,
      firstDate: event.firstDate,
      lastDate: event.lastDate,
      venue: event.venue,
      city: event.city,
    },
  };
  return {
    ...(tripId ? { tripId } : {}),
    destination: event.city,
    requestType: "event_help",
    notes: `Event help: ${event.title} (${event.firstDate})`,
    optimizationContext: tripId
      ? ask
      : {
          ...ask,
          planSnapshot: {
            destination: event.city,
            startDate: event.firstDate,
            endDate: event.lastDate,
            travelers: 1,
            interests: [],
          },
        },
  };
}

export async function postEventExpertRequest(event: CityEventCard, tripId: string | null): Promise<{ id: string } | null> {
  const response = await fetch("/api/expert-requests", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(eventExpertRequestPayload(event, tripId)),
  });
  if (!response.ok) return null;
  return response.json();
}

/** Guest path: the existing sign-in gate, returning to the event page afterwards. */
export async function requestEventHelp(input: {
  signedIn: boolean;
  event: CityEventCard;
  tripId: string | null;
  openSignIn: (opts: { returnTo: string }) => void;
  post?: typeof postEventExpertRequest;
}): Promise<"sign_in" | "sent" | "failed"> {
  const returnTo = input.event.sourceId ? `/events/${input.event.sourceId}` : "/";
  if (!input.signedIn) {
    input.openSignIn({ returnTo });
    return "sign_in";
  }
  const created = await (input.post ?? postEventExpertRequest)(input.event, input.tripId);
  return created ? "sent" : "failed";
}

