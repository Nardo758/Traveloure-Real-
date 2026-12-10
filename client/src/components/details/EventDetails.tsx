/**
 * V31 part 2b — an event card's Details view, drawn through the same shared DetailsView the gem and the service use.
 *
 * Board V31: an event opens as a SHEET; its photos are the organizer's (with credit) and its text is our reviewed copy.
 * Every field is the card's own except the organizer line, which is the public event page's existing read
 * (`GET /api/city-events/:sourceId`) — no new data path, and the event page itself is unchanged.
 *
 * Actions keep the event's own behaviour: the card's add (`EventAddButton`), "Plan around it" (the surface's own door),
 * Share (the event page address) and Official site (the stored ticket link). Partner-catalog events name no row of
 * ours, so they draw no add, no Share and no page fetch.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { DetailsView } from "./DetailsView";
import { EventAddButton } from "@/components/events/EventAddButton";
import { EventGetTicketsButton, eventTicketUrl } from "@/components/events/EventGetTicketsButton";
import { AskExpertButton } from "@/components/ask-expert-button";
import { useExpertAvailability } from "@/lib/expert-availability";
import { cityEventPhoto, cityEventTag, ticketUrlRefusal, venueCityLabel, type CityEventCard } from "@shared/city-events";
import { type CalendarEvent } from "@shared/events-calendar";
import { organizerHost, type EventPagePayload } from "@shared/event-page";
import type { DetailsActionKey, DetailsFact } from "@/lib/details";
import { DETAILS_BOOK_CLASS, DETAILS_BOOK_LIVE_CLASS, licenceUrlFor } from "@/lib/details";
import { eventWhenText } from "@/lib/event-when";

const eventWhenUs = (first: string, last: string, city: string): string =>
  eventWhenText({ firstDate: first, lastDate: last, city }) ?? first;

const ACTION_INK = { backgroundColor: "var(--earn-ink, #1F2937)", color: "#fff" } as const;
const ACTION_LINE = { borderColor: "var(--earn-border, #DAD9D1)" } as const;

type EventLike = CityEventCard & { partner?: boolean; sourceId?: string };

async function fetchEventPage(sourceId: string): Promise<EventPagePayload | null> {
  const res = await fetch(`/api/city-events/${encodeURIComponent(sourceId)}`, { credentials: "include" });
  if (!res.ok) return null;
  return (await res.json()) as EventPagePayload;
}

export function EventDetails({
  event,
  open = true,
  onClose,
  onPlanAround,
  extraFacts = null,
}: {
  event: EventLike | CalendarEvent | null;
  open?: boolean;
  onClose: () => void;
  /** The surface's own "Plan around it" door (events page or landing strip), so the funnel door is unchanged. */
  onPlanAround?: () => void;
  /** B5 (2026-12-05): the partner-commission note also appears in Details. */
  extraFacts?: DetailsFact[] | null;
}) {
  const [copied, setCopied] = useState(false);
  const sourceId = typeof event?.sourceId === "string" && event.sourceId ? event.sourceId : null;
  const partner = event?.partner === true;
  const { data: page } = useQuery<EventPagePayload | null>({
    queryKey: ["event-details", sourceId],
    enabled: open && !!sourceId && !partner,
    queryFn: () => fetchEventPage(sourceId!),
    retry: false,
    staleTime: 60_000,
  });

  if (!event) return null;

  // V31 rule 1: a Commons photo carries an author AND a licence; the card's stored credit is the source only, so an
  // event image is drawn as the organizer's own and a credited Commons image with no licence draws NO photo block.
  // Dec 9: a partner/Fever event keeps its tile photo even with no stored credit; Fever adds its approved line.
  const cover = cityEventPhoto(event.imagePath);
  const provider = String((event as any).provider ?? "").toLowerCase();
  const isFever = provider === "fever" || Boolean((event as any).bookingToken);
  const isPartner = isFever || Boolean(provider) || Boolean((event as any).bookingToken) || (event as any).partner === true;
  const licensed = Boolean(event.imageAuthor && event.imageLicense);
  const photos =
    cover && (licensed || isPartner)
      ? [
          {
            url: cover.src,
            author: event.imageAuthor ?? null,
            licence: event.imageLicense ?? null,
            source: event.imageSource ?? "Wikimedia Commons",
            licenceUrl: event.imageLicense ? licenceUrlFor(event.imageLicense) : null,
            creditRequired: licensed,
            ...(isFever && !licensed ? { display: "Image: Fever" } : {}),
          },
        ]
      : [];
  const ticketUrl = typeof event.ticketUrl === "string" && /^https?:\/\//i.test(event.ticketUrl) ? event.ticketUrl : null;
  const officialUrl = typeof event.officialUrl === "string" && /^https?:\/\//i.test(event.officialUrl) ? event.officialUrl : null;
  const fallbackHost = ticketUrl && !ticketUrlRefusal(ticketUrl, []) ? organizerHost(ticketUrl) : null;
  const organizer = page?.organizer
    ? { name: page.organizer.host, url: page.organizer.url }
    : fallbackHost && ticketUrl
      ? { name: fallbackHost, url: ticketUrl }
      : null;
  const area = event.outsideCity === true ? venueCityLabel(event) : ((event.neighbourhood ?? "").trim() || null);
  const expertAvailable = useExpertAvailability({ city: event.city });

  const actions: Partial<Record<DetailsActionKey, ReactNode>> = {
    ...(sourceId && !partner
      ? {
          add: (
            <EventAddButton
              event={event as CityEventCard}
              testIdPrefix="event-details-add"
              className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold"
            />
          ),
        }
      : {}),
    ...(sourceId && !partner
      ? {
          book: (
            <EventGetTicketsButton
              event={event}
              testIdPrefix="event-details-tickets"
              className={
                eventTicketUrl(event) ? DETAILS_BOOK_LIVE_CLASS : DETAILS_BOOK_CLASS
              }
            />
          ),
        }
      : {}),
    ...(onPlanAround
      ? {
          plan: (
            <button
              type="button"
              data-testid="event-details-plan"
              className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold"
              style={ACTION_LINE}
              onClick={onPlanAround}
            >
              Plan around it
            </button>
          ),
        }
      : {}),
    ...(expertAvailable
      ? {
          ask: (
            <AskExpertButton
              testId="event-details-ask"
              city={event.city}
              subject={event.title}
              className={DETAILS_BOOK_CLASS}
            />
          ),
        }
      : {}),
    ...(sourceId && !partner
      ? {
          share: (
            <button
              type="button"
              data-testid="event-details-share"
              className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
              style={ACTION_LINE}
              onClick={() => {
                const url = `${window.location.origin}/events/${encodeURIComponent(sourceId)}`;
                if (typeof navigator !== "undefined" && "share" in navigator) {
                  void ((navigator as any)).share({ title: event.title, url }).catch(() => {});
                } else if (typeof navigator !== "undefined" && (navigator as any).clipboard) {
                  void (navigator as any).clipboard
                    .writeText(url)
                    .then(() => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 2000);
                    })
                    .catch(() => {});
                }
              }}
            >
              {copied ? "Link copied" : "Share"}
            </button>
          ),
        }
      : {}),
    ...(officialUrl
      ? {
          officialSite: (
            <a
              href={officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="event-details-official"
              className="block h-9 w-full whitespace-nowrap rounded-lg border px-4 text-left text-[13px] font-medium leading-9"
              style={ACTION_LINE}
            >
              Official site
            </a>
          ),
        }
      : {}),
  };

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={event.title}
      type={cityEventTag(event.nights ?? 1)}
      neighbourhood={event.venue}
      city={event.city}
      text={event.blurb}
      photos={photos}
      organizer={organizer}
      actions={actions}
      facts={[
        { label: "When", value: eventWhenUs(event.firstDate, event.lastDate, event.city), source: "" },
        ...(area ? [{ label: "Area", value: area, source: "" }] : []),
        ...(extraFacts ?? []),
      ]}
    />
  );
}
