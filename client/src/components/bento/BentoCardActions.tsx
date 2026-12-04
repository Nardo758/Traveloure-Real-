/**
 * A bento tile's action row (batch 4): Add to plan + Book on row 1, Details on row 2.
 *
 * Book is UNCONDITIONAL on every S/W/F tile. It opens the item's own booking link when it has
 * one, else the existing Booking Concierge rail for that item. An event's Book slot is the
 * "Get tickets" action, which is likewise never hidden.
 */
import { CardActions } from "@/components/plan/CardActions";
import { PlanActions } from "@/components/plan/PlanActions";
import { EventGetTicketsButton } from "@/components/events/EventGetTicketsButton";
import { cardContentItem } from "@/lib/card-actions";
import { bentoDisplayTitle } from "@/lib/bento-photos";
import { bentoBookingUrl, bentoConciergeHref } from "@/lib/bento-links";

export const BENTO_ACTION_CLASSNAME = "h-8 rounded-md border px-2.5 text-[11.5px] font-semibold";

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

  const book = isEvent ? (
    <EventGetTicketsButton
      event={{
        id,
        title,
        city: tileCity,
        firstDate: data.firstDate ?? data.date ?? null,
        lastDate: data.lastDate ?? null,
        venue: data.venueName ?? data.venue ?? null,
        ticketUrl: data.ticketUrl ?? null,
      }}
      testIdPrefix="bento-event-tickets"
      className={BENTO_ACTION_CLASSNAME}
    />
  ) : (
    <PlanActions
      site="bento"
      city={city || tileCity}
      bookingShown
      book={{
        variant: "instant",
        testId: "bento-book-" + id,
        className: BENTO_ACTION_CLASSNAME,
        href: bookingUrl ?? bentoConciergeHref({ id, title, city: tileCity, kind }),
        external: Boolean(bookingUrl && /^https?:/i.test(bookingUrl)),
      }}
    />
  );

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
        detailSheet: true,
      })}
      add={
        <PlanActions
          site="bento"
          city={city || tileCity}
          save={{
            placeable: true,
            testId: "bento-add-" + id,
            className: BENTO_ACTION_CLASSNAME,
            onClick: () => onAdd?.(data),
          }}
        />
      }
      book={book}
      details={{
        testId: "bento-details-" + id,
        className: BENTO_ACTION_CLASSNAME,
        onClick: () => onDetails?.(item),
      }}
    />
  );
}
