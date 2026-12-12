/**
 * Board 5 A (2026-12-09) — the event Details view, drawn through the ONE shared DetailsView.
 *
 * The sheet is the event page's shape in miniature: gallery and credit, kind, title, chips, the action row, then
 * Overview, Good to know, Location and getting there, Organizer and Tickets. Nothing is invented: the organizer line
 * is the public event page's own read (`GET /api/city-events/:sourceId`), and a section that loses every part is not
 * drawn at all.
 *
 * Actions keep the event's own behaviour: the card's add, the ask chooser (only while the city has an eligible expert),
 * Get tickets — always shown, and with no ticket link it opens the EXISTING expert request (`expert_queue`, the rail
 * the events strip already posts) — Save (the allowlist holds "event" as of Dec 10 2026), Share and, under "More",
 * Official site.
 * There is no Details button inside Details.
 */
import { EventInterest } from "@/components/interests/InterestSignal";
import { interestRefForEvent } from "@/lib/content-interests";
import type { InterestRef } from "@shared/content-interests";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DetailsView } from "./DetailsView";
import { DetailsMap } from "./DetailsMap";
import { detailsActionSet, shareUrl } from "./DetailsActions";
import { EventAddButton } from "@/components/events/EventAddButton";
import { eventTicketUrl } from "@/components/events/EventGetTicketsButton";
import { useAuth } from "@/hooks/use-auth";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { useActivePlan } from "@/hooks/use-active-plan";
import { postEventExpertRequest, requestEventHelp } from "@/lib/event-expert-request";
import { useExpertAvailability } from "@/lib/expert-availability";
import { buildSaveItem } from "@/lib/saved-items";
import { cityEventPhoto, cityEventTag, ticketUrlRefusal, venueCityLabel, type CityEventCard } from "@shared/city-events";
import { type CalendarEvent } from "@shared/events-calendar";
import { organizerHost, type EventPagePayload } from "@shared/event-page";
import { sharedByLine } from "@shared/expert-local-events";
import { eventVenuePage } from "@/lib/venue-page";
import { eventDetailsContent, type TransportInput } from "@/lib/details-sections";
import { detailsMapPoint } from "@/lib/details-map";
import type { DetailsFact } from "@/lib/details";
import { licenceUrlFor } from "@/lib/details";
import { eventDateChip, eventWhenText } from "@/lib/event-when";

const eventWhenUs = (first: string, last: string, city: string): string =>
  eventWhenText({ firstDate: first, lastDate: last, city }) ?? first;

type EventLike = CityEventCard & {
  partner?: boolean;
  sourceId?: string;
  /** The three-state transport field: not stored yet (the strings file names the gap), so no row is drawn today. */
  transport?: TransportInput | null;
  priceNote?: string | null;
  goodToKnow?: string[] | null;
  station?: string | null;
  stationWalkMinutes?: number | null;
  lastStopMinutes?: number | null;
  lastStopName?: string | null;
};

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
  interestRef: givenInterestRef,
}: {
  event: EventLike | CalendarEvent | null;
  open?: boolean;
  onClose: () => void;
  /** The surface's own "Plan around it" door (events page or landing strip), so the funnel door is unchanged. */
  onPlanAround?: () => void;
  /** B5 (2026-12-05): the partner-commission note also appears in Details. */
  extraFacts?: DetailsFact[] | null;
  /** The event to mark, when the surface already knows it (the feed does, for a partner's event). */
  interestRef?: InterestRef | null;
}) {
  const [sent, setSent] = useState(false);
  const { user } = useAuth();
  const { openSignInModal } = useSignInModal();
  const { active } = useActivePlan();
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
            source: event.imageSource ?? null,
            licenceUrl: event.imageLicense ? licenceUrlFor(event.imageLicense) : null,
            creditRequired: licensed,
            // ONE credit rule for every photo (the gallery's `photoCreditLine`): a stored display line wins, else the
            // author / licence pair, with "via Wikimedia Commons" only for a Commons photo. A fixture row therefore
            // reads its own fixture line and never a real byline (owner instruction, Dec 10 2026).
            ...((event as any).imageCreditDisplay ? { display: String((event as any).imageCreditDisplay) } : {}),
            ...(isFever && !licensed && !(event as any).imageCreditDisplay ? { display: "Image: Fever" } : {}),
          },
        ]
      : [];
  // The event's own approved gallery (city_event_photos, read through the page payload): each photo keeps its own
  // credit, and the block holds at most 3 in total - migration 481's rule for this table (owner ruling, Dec 10 2026).
  for (const extra of Array.isArray((event as any)?.photos) ? ((event as any).photos as any[]) : []) {
    if (photos.length >= 3) break;
    const url = typeof extra?.url === "string" ? extra.url : null;
    if (!url) continue;
    photos.push({
      url,
      author: extra.author ?? null,
      licence: extra.licence ?? null,
      source: extra.source ?? "Wikimedia Commons",
      licenceUrl: extra.licenceUrl ?? (extra.licence ? licenceUrlFor(String(extra.licence)) : null),
      creditRequired: true,
    });
  }
  const ticketUrl = typeof event.ticketUrl === "string" && /^https?:\/\//i.test(event.ticketUrl) ? event.ticketUrl : null;
  const officialUrl = typeof event.officialUrl === "string" && /^https?:\/\//i.test(event.officialUrl) ? event.officialUrl : null;
  const fallbackHost = ticketUrl && !ticketUrlRefusal(ticketUrl, []) ? organizerHost(ticketUrl) : null;
  const organizerName = page?.organizer?.host ?? fallbackHost ?? null;
  const organizerUrl = page?.organizer?.url ?? officialUrl ?? (fallbackHost && ticketUrl ? ticketUrl : null);
  const area = event.outsideCity === true ? venueCityLabel(event) : ((event.neighbourhood ?? "").trim() || null);
  const expertAvailable = useExpertAvailability({ city: event.city });
  const detail = event as EventLike;
  const interestRef = givenInterestRef !== undefined ? givenInterestRef : interestRefForEvent(event as any);
  // Dec 10 2026 (owner-approved): "event" is in the saved-content allowlist, so an event that names a row of ours gets
  // Save. It is named by its SOURCE id — the same key the add control places with — so the save and the plan reference
  // point at one row. A partner event names none, and draws no save (a control that could not resolve is not drawn).
  const saveItem = sourceId
    ? buildSaveItem({
        contentType: "event",
        contentId: sourceId,
        name: event.title,
        image: cover?.src ?? null,
        city: event.city,
      })
    : null;

  // E125: the local expert who shared this event, by name and storefront handle. Never a user id.
  const sharedByRaw = (event as CityEventCard).sharedBy ?? page?.event?.sharedBy ?? null;
  const sharedBy = sharedByRaw && typeof sharedByRaw.name === "string" && sharedByRaw.name.trim() ? { name: sharedByRaw.name.trim(), handle: sharedByRaw.handle ?? null } : null;

  const content = eventDetailsContent({
    // Dec 10, fix 11: the date chip carries the weekday and the start time ("Thu, Dec 31 · from 10:40 pm").
    when: eventDateChip(event.firstDate, detail.startTime ?? null) ?? eventWhenUs(event.firstDate, event.lastDate, event.city),
    venue: event.venue ?? null,
    area,
    // A local expert's event carries its own price line ("Free", "From JPY 1,500") or none at all.
    priceNote: detail.priceNote ?? (event as CityEventCard).priceLine ?? null,
    address: (event as CityEventCard).venueAddress ?? null,
    // Migration 487: the venue name opens the venue page only when the read says the event is tied to a live venue.
    venuePagePath: eventVenuePage(event)?.path ?? eventVenuePage(page?.event)?.path ?? null,
    sharedBy: sharedBy ? { line: sharedByLine(sharedBy), href: sharedBy.handle ? `/s/${encodeURIComponent(sharedBy.handle)}` : null } : null,
    overview: event.blurb ?? null,
    transport: detail.transport ?? null,
    bullets: detail.goodToKnow ?? null,
    station: detail.station ? { station: detail.station, walkMinutes: detail.stationWalkMinutes ?? null } : null,
    lastStop: detail.lastStopName ? { minutes: detail.lastStopMinutes ?? null, stop: detail.lastStopName } : null,
    organizerName,
    officialUrl: organizerUrl ?? officialUrl,
    ticketUrl,
  });

  // The map block (owner ruling, Dec 10 2026): the venue's stored point, plus an earlier located plan stop when the
  // caller knows one. No point, no block.
  const mapPoint = detailsMapPoint(detail as unknown as Record<string, unknown>, sourceId ?? String(event.id), event.title);
  const locationSection = content.sections.find((s) => s.testId === "section-location");
  if (locationSection) {
    locationSection.footer = <DetailsMap item={mapPoint} testId="details-map-event" />;
  }

  const requestHelp = async () => {
    if (!sourceId) return;
    const result = await requestEventHelp({
      signedIn: Boolean(user),
      event: event as CityEventCard,
      tripId: active?.id ?? null,
      openSignIn: openSignInModal,
      post: postEventExpertRequest,
    });
    if (result === "sent") setSent(true);
  };

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `event-details`,
    // The shipped ids this sheet always carried, kept: the ticket rail and the share control.
    testIds: { book: `event-details-tickets-${event.id}`, share: "event-details-share" },
    // The card's own add control, unchanged: it owns the pending/saved state and the toast. Dec 10, fix 2: navy fill.
    addNode:
      sourceId && !partner ? (
        <EventAddButton
          event={event as CityEventCard}
          testIdPrefix="event-details-add"
          className="h-11 w-full justify-center whitespace-nowrap rounded-lg border border-[color:var(--earn-navy,#1E3A5F)] bg-[var(--earn-navy,#1E3A5F)] px-4 text-[13px] font-semibold text-white md:h-9 md:w-auto"
        />
      ) : null,
    ask: expertAvailable && event.city ? { city: event.city, subject: event.title } : null,
    // Owner ruling, Dec 10 2026: an event with no ticket link has no booking path (its Tickets section says "No ticket
    // is listed for this event."), so it draws NO "Get tickets" - the same rule a gem with no booking follows. The bar
    // is Add to plan and Ask an expert then.
    ...(ticketUrl ? { book: { kind: "link" as const, href: ticketUrl, label: "Get tickets" } } : {}),
    // Dec 10 2026: Save is drawn wherever the event names a row of ours (the allowlist now holds "event").
    save: saveItem,
    // V31 2b: a partner row, or a row with no source id, names no page of ours, so it has nothing to share.
    ...(sourceId && !partner ? { share: { title: event.title, url: shareUrl(`/events/${encodeURIComponent(sourceId)}`) } } : {}),
    // Dec 10, fix 4: the overflow menu is an EVENT's alone, and Official site is the only thing in it.
    officialUrl,
    // Approved Dec 8 and kept inside Details ("Plan around it stays inside Details"); the feed's own sheet never passes
    // it, which is why board 5's row shows the five item actions and "More" only.
    extra: onPlanAround
      ? {
          plan: (
            <button
              type="button"
              data-testid="event-details-plan"
              className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold"
              style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
              onClick={onPlanAround}
            >
              Plan around it
            </button>
          ),
        }
      : undefined,
  });

  // When and Area are carried by the board-5 content builder above (its chips and its Location rows), so the
  // Interested control is the only thing this view adds under the facts.
  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={event.title}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      text={null}
      photos={photos}
      facts={extraFacts}
      actions={actions}
      topIcons={icons}
      belowFacts={interestRef ? <EventInterest eventRef={interestRef} city={event.city} variant="details" /> : null}
    />
  );
}
