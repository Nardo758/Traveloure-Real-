/**
 * events-strip.tsx — "Coming up in our cities" (landing reorder, ledger `2026-09-28-city-events`).
 *
 * Renders from GET /api/city-events/upcoming and nothing else: every value on a card is the
 * event row's own or derived server-side from it (countdown, local dates, nights). The strip is
 * ABSENT — not an empty state, not a placeholder — below CITY_EVENTS_STRIP_MIN events in the
 * next 180 days. "Plan around it" opens a NEW plan with occasion `show`, the event's market, and
 * the event as the plan's anchor.
 *
 * The /events "Coming up" block that shared these cards is retired (ledger
 * `2026-10-06-events-calendar`): /events lists "What's on" from its own calendar read.
 */
import { whatsOnEvents } from "@/lib/plan-entry";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CITY_EVENTS_STRIP_MAX,
  cityEventPhoto,
  countdownLabel,
  showCityEventsStrip,
  type CityEventCard,
  type CityEventsPayload,
  venueCityLabel,
} from "@shared/city-events";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import type { PlanDoor } from "@shared/slip-funnel-events";
import type { PlanningSource } from "@/contexts/PlanningContext";
import { EVENT_OCCASION_SLUG } from "@/lib/plan-entry";
import { isShowSeries } from "@shared/event-page";
import { EventRow } from "@/components/events/EventRow";
import { EventPhotoCredit } from "@/components/events/EventPhotoCredit";
import { EventAddButton } from "@/components/events/EventAddButton";
import { EventGetTicketsButton, eventTicketUrl } from "@/components/events/EventGetTicketsButton";
import { EventDetails } from "@/components/details/EventDetails";
import { BENTO_ACTION_ADD, BENTO_ACTION_BOOK, BENTO_ACTION_BOOK_LIVE, BENTO_ACTION_DETAILS } from "@/components/bento/BentoCardActions";
import { CalendarDays } from "lucide-react";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { SectionHeader, OpenSection } from "./section-header";
import { useMarqueeMarket } from "@/lib/signup-mode";
import { useAuth } from "@/hooks/use-auth";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { useActivePlan } from "@/hooks/use-active-plan";
import { postEventExpertRequest, requestEventHelp } from "@/lib/event-expert-request";


/** The occasion "Plan around it" pre-sets — seeded by the experience-types seeder (the one slug, `EVENT_OCCASION_SLUG`). */
export const CITY_EVENT_OCCASION_SLUG = EVENT_OCCASION_SLUG;

function dayParts(date: string): { month: string; day: number; key: string } {
  const [y, m, d] = date.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return { month, day: d, key: `${y}-${m}` };
}

/**
 * US dates (H1, ledger `2026-10-08-h1-home-copy`): one day "Oct 16"; a range inside one month
 * "Oct 10–12" (en dash, no spaces); a range across months "Oct 14 – Nov 5" (spaced en dash).
 * The days are the event's own local calendar dates (`firstDate`/`lastDate`), read as written.
 */
export function formatEventDates(firstDate: string, lastDate: string, nights: number): string {
  const a = dayParts(firstDate);
  if (nights <= 1 || lastDate === firstDate) return `${a.month} ${a.day}`;
  const b = dayParts(lastDate);
  return a.key === b.key ? `${a.month} ${a.day}–${b.day}` : `${a.month} ${a.day} – ${b.month} ${b.day}`;
}

/**
 * Which surface a "Plan around it" press came from — the funnel door (slip-funnel-events.md §3.1,
 * amended 2026-09-28): the landing strip is `event_strip`, /events "What's on" is `events_page`.
 */
export type CityEventDoor = Extract<PlanDoor, "event_strip" | "events_page" | "blog_post" | "event_detail">;

type PlanAroundEvent = Pick<CityEventCard, "series" | "title" | "city" | "marketKey" | "firstDate" | "lastDate" | "startTime" | "venue"> & {
  sourceId?: string;
  seriesKey?: string | null;
  nights?: number;
  venueLocality?: string | null;
  venueCity?: string | null;
};

/**
 * The name the plan keeps for this event. A single show that shares a tour name includes its date
 * and its city (the venue's city when that is outside the market city), so two dates of one tour
 * do not share a name. A multi-day run, and a show with no series, keep the name the card already uses.
 */
export function planAroundEventTitle(event: PlanAroundEvent): string {
  const series = event.series?.trim() || null;
  if (!series || event.firstDate !== event.lastDate) return series ?? event.title;
  const date = formatEventDates(event.firstDate, event.lastDate, event.nights ?? 1);
  const named = (event.venueCity ?? event.venueLocality ?? "").trim();
  const place = named && named.toLowerCase() !== event.city.trim().toLowerCase() ? named : event.city;
  return `${series} · ${date} · ${place}`;
}

/** The PlanningSource "Plan around it" opens — the event row's own facts only, plus the door. */
export function planAroundSource(
  event: PlanAroundEvent,
  door: CityEventDoor,
  // SH-1 Launch Q14.1: the series' show dates when the door holds them (two or more sibling rows); absent otherwise.
  showDates?: readonly string[],
): PlanningSource {
  const market = OPERATING_MARKETS.find((m) => m.marketKey === event.marketKey);
  return {
    door,
    experienceSlug: CITY_EVENT_OCCASION_SLUG,
    city: event.city,
    ...(market ? { country: market.country } : {}),
    // SH-1 Launch Q14.3: the row the plan is built around, so the mint can refuse it once it has ended.
    ...(event.sourceId ? { eventSourceId: event.sourceId } : {}),
    ...(event.seriesKey ? { seriesKey: event.seriesKey } : {}),
    ...(showDates && isShowSeries(showDates) ? { showDates } : {}),
    anchor: {
      title: planAroundEventTitle(event),
      firstDate: event.firstDate,
      lastDate: event.lastDate,
      startTime: event.startTime,
      venue: event.venue,
    },
  };
}

/** One strip card — the shared `EventRow` with the strip's words (SH-1 Launch item 13). */
function cardPhoto(event: CityEventCard, sharedSrcs: ReadonlySet<string>) {
  const photo = cityEventPhoto(event.imagePath);
  const shared = Boolean(photo && sharedSrcs.has(photo.src));
  const creditOk = Boolean(
    photo &&
      (event.imageSource && /unsplash/i.test(event.imageSource) ? event.imageAuthor : event.imageAuthor && event.imageLicense),
  );
  return photo && !shared && creditOk
    ? {
        src: photo.src,
        credit:
          String((event as any).provider ?? "").toLowerCase() === "fever" || Boolean((event as any).bookingToken)
            ? "Image: Fever"
            : <EventPhotoCredit author={event.imageAuthor} authorUrl={event.imageAuthorUrl} licence={event.imageLicense} source={event.imageSource} />,
      }
    : null;
}

/** One strip card — the shared `EventRow` with the strip's words (SH-1 Launch item 13). */
function EventCard({
  event,
  door,
  onPlanAround,
  sharedSrcs,
  compactHeader,
}: {
  event: CityEventCard;
  door: CityEventDoor;
  onPlanAround: (s: PlanningSource) => void;
  sharedSrcs: ReadonlySet<string>;
  compactHeader: boolean;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const { user } = useAuth();
  const { openSignInModal } = useSignInModal();
  const { active } = useActivePlan();
  const shown = cardPhoto(event, sharedSrcs);
  const hasTicket = eventTicketUrl(event) !== null;
  const requestHelp = async () => {
    const result = await requestEventHelp({
      signedIn: Boolean(user),
      event,
      tripId: active?.id ?? null,
      openSignIn: openSignInModal,
      post: postEventExpertRequest,
    });
    if (result === "sent") setSent(true);
  };
  const meta = `${formatEventDates(event.firstDate, event.lastDate, event.nights)} \u00B7 ${venueCityLabel(event) ?? event.venue}`;
  return (
    <>
    <EventRow
      layout="card"
      id={event.id}
      testIdPrefix="city-event"
      firstDate={event.firstDate}
      countdown={countdownLabel(event.daysUntil)}
      title={event.series ?? event.title}
      photo={shown}
      compactHeader={compactHeader}
      hook={event.hook ?? event.cardLine ?? ""}
      noPhotoIcon={<CalendarDays size={36} strokeWidth={1.5} />}
      lines={[{ text: meta }]}
      actions={
        <div className="mt-auto flex w-full gap-1 pt-2" data-testid={`city-event-actions-${event.id}`}>
        <EventAddButton event={event} testIdPrefix="city-event-add" className={`${BENTO_ACTION_ADD} flex-auto !px-2.5 min-[1024px]:!px-[5px]`} />
        <EventGetTicketsButton
          event={event}
          testIdPrefix="city-event-tickets"
          onRequest={hasTicket ? undefined : requestHelp}
          sent={sent}
          className={`${hasTicket ? BENTO_ACTION_BOOK_LIVE : BENTO_ACTION_BOOK} flex-auto !px-2.5 min-[1024px]:!px-[5px]`}
        />
        <button type="button" onClick={() => setDetailsOpen(true)} className={`${BENTO_ACTION_DETAILS} flex-auto !px-2.5 min-[1024px]:!px-[5px]`} data-testid={`city-event-details-${event.id}`}>
          {PLAN_ACTIONS_COPY.details}
        </button>
        </div>
      }
    />
    {detailsOpen ? (
      <EventDetails
        event={event}
        onClose={() => setDetailsOpen(false)}
        onPlanAround={() => onPlanAround(planAroundSource(event, door))}
      />
    ) : null}
    </>
  );
}

export function CityEventCards({
  events,
  door,
  onPlanAround,
  titleId,
}: {
  events: readonly CityEventCard[];
  door: CityEventDoor;
  onPlanAround: (s: PlanningSource) => void;
  titleId?: string;
}) {
  const counts = new Map<string, number>();
  for (const event of events) {
    const src = cityEventPhoto(event.imagePath)?.src;
    if (src) counts.set(src, (counts.get(src) ?? 0) + 1);
  }
  const sharedSrcs = new Set(Array.from(counts.entries()).filter(([, n]) => n >= 2).map(([src]) => src));
  const showPhotos = events.some((event) => cardPhoto(event, sharedSrcs) !== null);
  return (
    <div
      className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0 lg:scroll-px-0 lg:pb-0"
      data-testid="city-events-cards"
      role="list"
      aria-labelledby={titleId}
    >
      {events.map((e) => (
        <div key={e.id} className="w-[280px] shrink-0 snap-start lg:w-auto" role="listitem">
          <EventCard event={e} door={door} onPlanAround={onPlanAround} sharedSrcs={sharedSrcs} compactHeader={!showPhotos} />
        </div>
      ))}
    </div>
  );
}

/**
 * E-7 (ruling, Nov 5, 2026): the strip's events are EXACTLY the date-step picker's set (`whatsOnEvents` over
 * `eventPickerGroups`): every renderable event in the window, de-duplicated, the marquee market's first, outside-city
 * events included with their own label (`venueCityLabel`). The marquee is never null (`useMarqueeMarket`), so an
 * unresolved setting cannot empty the strip.
 */
export function stripEvents(events: readonly CityEventCard[], market: string | null | undefined): CityEventCard[] {
  return whatsOnEvents(events, market);
}

/** Pure: whether the strip renders, and which cards — the first CITY_EVENTS_STRIP_MAX of the picker's set. */
export function stripCards(payload: CityEventsPayload | undefined | null, market: string | null | undefined): CityEventCard[] | null {
  if (!payload) return null;
  const events = stripEvents(payload.events, market);
  if (!showCityEventsStrip(events.length)) return null;
  return events.slice(0, CITY_EVENTS_STRIP_MAX);
}

/** E-7: the heading names the marquee city only when every card shown is in that market; otherwise "What's on". */
export function stripHeadingCity(cards: readonly CityEventCard[], market: string | null | undefined, cityName: string | null | undefined): string | null {
  return market && cards.length > 0 && cards.every((c) => c.marketKey === market) ? cityName ?? null : null;
}

/** E-7 (round 2 rulings, Nov 4, 2026): the strip's heading names the marquee city. */
export function eventsStripTitle(cityName: string | null | undefined): string {
  const city = (cityName ?? "").trim();
  return city ? `What's on in ${city}` : "What's on";
}

export function EventsStripContent({
  payload,
  market,
  cityName,
  onPlanAround,
}: {
  payload: CityEventsPayload | undefined | null;
  /** CITY-1 / E-7: the marquee market (`useMarqueeMarket`, never null in the app). */
  market: string | null | undefined;
  /** The marquee's city name, for the heading. */
  cityName?: string | null;
  onPlanAround: (s: PlanningSource) => void;
}) {
  const cards = stripCards(payload, market);
  if (!cards) return null;
  return (
    <OpenSection testId="section-city-events">
      <SectionHeader
        titleId="city-events-heading"
        eyebrow={`Next ${payload!.windowDays} days`}
        title={eventsStripTitle(stripHeadingCity(cards, market, cityName))}
        link={{ label: "All events \u2192", href: "/events", testId: "link-all-events" }}
      />
      <CityEventCards events={cards} door="event_strip" onPlanAround={onPlanAround} titleId="city-events-heading" />
    </OpenSection>
  );
}

export function EventsStrip({ onPlanAround }: { onPlanAround: (s: PlanningSource) => void }) {
  const { data } = useQuery<CityEventsPayload>({ queryKey: ["/api/city-events/upcoming"] });
  const marquee = useMarqueeMarket();
  return <EventsStripContent payload={data} market={marquee.slug} cityName={marquee.cityName} onPlanAround={onPlanAround} />;
}

