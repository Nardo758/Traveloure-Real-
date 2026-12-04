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
  cityEventTag,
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
import { EventAddButton } from "@/components/events/EventAddButton";
import { EventGetTicketsButton } from "@/components/events/EventGetTicketsButton";
import { EventDetails } from "@/components/details/EventDetails";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { SectionHeader, OpenSection } from "./section-header";
import { useMarqueeMarket } from "@/lib/signup-mode";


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
function EventCard({
  event,
  door,
  onPlanAround,
}: {
  event: CityEventCard;
  door: CityEventDoor;
  onPlanAround: (s: PlanningSource) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const photo = cityEventPhoto(event.imagePath);
  // F5: only the event's own/credited Commons photo; no city stock fallback and no "city photo" label.
  const eventCredit =
    event.imageAuthor && event.imageLicense
      ? `${event.imageAuthor} · ${event.imageLicense}`
      : photo?.credit;
  // LOCAL TEST ONLY until Leon picks the real event photos.
  const shown = photo
    ? { src: photo.src, credit: eventCredit ? `Photo: ${eventCredit} · LOCAL TEST ONLY` : undefined }
    : null;
  // SH-1 item 4: an event outside the market city names its venue city and no neighbourhood.
  const place = venueCityLabel(event) ?? `${event.city}${event.neighbourhood ? ` · ${event.neighbourhood}` : ""}`;
  return (
    <>
    <EventRow
      id={event.id}
      testIdPrefix="city-event"
      firstDate={event.firstDate}
      countdown={countdownLabel(event.daysUntil)}
      tag={cityEventTag(event.nights)}
      title={event.series ?? event.title}
      photo={shown}
      fill
      lines={[
        { text: place, tone: "muted" },
        { text: `${formatEventDates(event.firstDate, event.lastDate, event.nights)} · ${event.venue}` },
        ...((event.cardLine ?? "").trim() ? [{ text: (event.cardLine ?? "").slice(0, 90), tone: "muted" as const }] : []),
      ]}
      actions={
        <div className="flex flex-wrap items-center gap-1.5" data-testid={`city-event-actions-${event.id}`}>
        {/* Add, Book (Get tickets), Details — exactly the three default slots. */}
        <EventAddButton
          event={event}
          testIdPrefix="city-event-add"
          className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-[8px] border border-border px-2 text-[13px] font-semibold"
        />
        <EventGetTicketsButton
          event={event}
          testIdPrefix="city-event-tickets"
          className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-[8px] border px-2 text-[13px] font-semibold"
        />
        {/* V31 2b: the card's Details opens the shared DetailsView here, never a navigation away. */}
        <button
          type="button"
          onClick={() => setDetailsOpen(true)}
          className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-[8px] border border-border px-2 text-[13px] font-semibold"
          data-testid={`city-event-details-${event.id}`}
        >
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
}: {
  events: readonly CityEventCard[];
  door: CityEventDoor;
  onPlanAround: (s: PlanningSource) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="city-events-cards">
      {events.map((e) => (
        <EventCard key={e.id} event={e} door={door} onPlanAround={onPlanAround} />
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
        eyebrow={`Next ${payload!.windowDays} days`}
        title={eventsStripTitle(stripHeadingCity(cards, market, cityName))}
        link={{ label: "All events →", href: "/events", testId: "link-all-events" }}
      />
      <CityEventCards events={cards} door="event_strip" onPlanAround={onPlanAround} />
    </OpenSection>
  );
}

export function EventsStrip({ onPlanAround }: { onPlanAround: (s: PlanningSource) => void }) {
  const { data } = useQuery<CityEventsPayload>({ queryKey: ["/api/city-events/upcoming"] });
  const marquee = useMarqueeMarket();
  return <EventsStripContent payload={data} market={marquee.slug} cityName={marquee.cityName} onPlanAround={onPlanAround} />;
}

