/**
 * A bento tile's action row (design pass 2026-12-04): Add to plan + Book on row 1, Details on row 2.
 *
 * Book is UNCONDITIONAL on every S/W/F tile. It opens the item's own booking link when it has
 * one, else the existing Booking Concierge rail for that item. An event's Book slot is the
 * "Get tickets" action, which is likewise never hidden. Teal fill only on a real booking link.
 */
import { CardActions } from "@/components/plan/CardActions";
import { PlanActions } from "@/components/plan/PlanActions";
import { EventGetTicketsButton, eventTicketUrl, type EventTicketFacts } from "@/components/events/EventGetTicketsButton";
import { cardContentItem } from "@/lib/card-actions";
import { bentoDisplayTitle } from "@/lib/bento-photos";
import { bentoBookingUrl, bentoConciergeHref } from "@/lib/bento-links";
import { earnerProfilePath } from "@/lib/earner-address";

/** F3: the ONE action block every S, W and F tile draws — two equal buttons, Details under them. */
export const BENTO_ACTION_BLOCK_CLASSNAME =
  "grid grid-cols-2 gap-x-1.5 gap-y-0 [&>*:last-child]:col-span-2 [&>*:last-child]:w-full [&>button]:w-full [&>a]:w-full";

/** Item 1: one button base — centered, 8px radius, one line, 44px mobile / 36px desktop. */
export const BENTO_ACTION_CLASSNAME =
  "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-[12.5px] font-semibold leading-none transition-colors min-[1024px]:h-9";

/** Item 2: three weights on that base, plus the borderless Details text link. */
export const BENTO_ACTION_ADD = `${BENTO_ACTION_CLASSNAME} bg-[var(--earn-navy)] text-white hover:bg-[#17304F]`;
export const BENTO_ACTION_BOOK = `${BENTO_ACTION_CLASSNAME} border border-[color:rgba(30,58,95,0.25)] bg-white text-[color:var(--earn-navy)] hover:bg-[var(--earn-chip)]`;
export const BENTO_ACTION_BOOK_LIVE = `${BENTO_ACTION_CLASSNAME} bg-[var(--earn-teal)] text-white hover:bg-[var(--earn-teal-ink)]`;
export const BENTO_ACTION_DETAILS =
  "inline-flex h-11 items-center justify-center text-[12px] font-semibold text-[color:var(--earn-teal-ink)] hover:underline min-[1024px]:h-6";

export function BentoCardActions({
  item,
  kind,
  city,
  areaName,
  onAdd,
  onDetails,
}: {
  item: any;
  kind: string;
  city: string;
  /** The area the tile sits in — the concierge request names it, and the section header owns it. */
  areaName: string;
  onAdd?: (data: any) => void;
  onDetails?: (item: any) => void;
}) {
  const data: any = item?.data ?? {};
  const title = bentoDisplayTitle(item);
  const id = String(item?.id ?? title);
  const isEvent = kind === "event";
  const tileCity = areaName || city;
  const bookingUrl = bentoBookingUrl(item);

  const eventFacts: EventTicketFacts = {
    id,
    title,
    city: tileCity,
    firstDate: data.firstDate ?? data.date ?? null,
    lastDate: data.lastDate ?? null,
    venue: data.venueName ?? data.venue ?? null,
    ticketUrl: data.ticketUrl ?? null,
  };

  const book = isEvent ? (
    <EventGetTicketsButton
      event={eventFacts}
      testIdPrefix="bento-event-tickets"
      className={eventTicketUrl(eventFacts) ? BENTO_ACTION_BOOK_LIVE : BENTO_ACTION_BOOK}
    />
  ) : (
    <PlanActions
      site="bento"
      city={city || tileCity}
      bookingShown
      book={{
        variant: "instant",
        testId: "bento-book-" + id,
        className: bookingUrl ? BENTO_ACTION_BOOK_LIVE : BENTO_ACTION_BOOK,
        href: bookingUrl ?? bentoConciergeHref({ id, title, city: tileCity, kind }),
        external: Boolean(bookingUrl && /^https?:/i.test(bookingUrl)),
      }}
    />
  );

  // B1: a package and an expert take a real page, so their Details is a LINK; the other kinds
  // open the surface's own Details view through onDetails.
  const detailHref =
    kind === "package" ? `/ready-made/${id}` : kind === "expert" || kind === "lead-expert" ? earnerProfilePath(data) ?? "/experts" : null;

  return (
    <CardActions
      slots={["add", "book", "details"]}
      item={cardContentItem({
        type: isEvent ? "event" : "gem",
        id,
        title,
        city: tileCity,
        placeable: true,
        bookable: true,
        hasExpert: true,
        detailHref,
        detailSheet: true,
      })}
      add={
        <PlanActions
          site="bento"
          city={city || tileCity}
          save={{
            placeable: true,
            testId: "bento-add-" + id,
            className: BENTO_ACTION_ADD,
            onClick: () => onAdd?.(data),
          }}
        />
      }
      book={book}
      details={{
        testId: "bento-details-" + id,
        className: BENTO_ACTION_DETAILS,
        ...(detailHref ? {} : { onClick: () => onDetails?.(item) }),
      }}
    />
  );
}
