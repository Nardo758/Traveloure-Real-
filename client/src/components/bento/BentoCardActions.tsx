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

/** G1: the ONE action row every S, W and F tile draws - Add, Book/Get tickets, Details in one line. */
export const BENTO_ACTION_BLOCK_CLASSNAME = "mt-auto flex shrink-0 gap-1 pt-1.5";

/** G1a: one button base - 44px mobile / 32px desktop, one line, flexes into the row. */
export const BENTO_ACTION_CLASSNAME =
  "inline-flex h-11 flex-auto items-center justify-center whitespace-nowrap rounded-lg px-3 text-[12.5px] font-semibold leading-none transition-colors min-[1024px]:h-8 min-[1024px]:px-[5px] min-[1024px]:text-[11.5px]";

/** G1b: three weights on that base. Details is a button like the others (G1c). */
export const BENTO_ACTION_ADD = `${BENTO_ACTION_CLASSNAME} shrink-0 bg-[var(--earn-navy)] text-white hover:bg-[#17304F]`;
export const BENTO_ACTION_BOOK = `${BENTO_ACTION_CLASSNAME} border border-[color:var(--earn-navy)] bg-white text-[color:var(--earn-navy)] hover:bg-[var(--earn-chip)] group-data-[photo=fallback]:bg-transparent`;
export const BENTO_ACTION_BOOK_LIVE = `${BENTO_ACTION_CLASSNAME} bg-[var(--earn-teal)] text-white hover:bg-[var(--earn-teal-ink)]`;
export const BENTO_ACTION_DETAILS = `${BENTO_ACTION_CLASSNAME} border border-[#DAD6CC] bg-transparent text-[color:var(--earn-teal-ink)] hover:bg-[var(--earn-chip)]`;

/**
 * The bento tile's own action set (styling pass 2026-12-09). The landing event row keeps the
 * original BENTO_ACTION_* exports above, so its render is pixel-identical to the lock.
 */
export const BENTO_TILE_ACTION_BLOCK_CLASSNAME = "mt-auto flex flex-wrap items-center gap-1 pt-1.5";
export const BENTO_TILE_ACTION_CLASSNAME =
  "inline-flex h-7 flex-auto items-center justify-center whitespace-nowrap rounded-[4px] px-3 text-[13px] font-semibold leading-none transition-colors";
export const BENTO_TILE_ACTION_ADD = `${BENTO_TILE_ACTION_CLASSNAME} shrink-0 bg-[var(--earn-navy)] text-white hover:bg-[#17304F]`;
export const BENTO_TILE_ACTION_BOOK = `${BENTO_TILE_ACTION_CLASSNAME} border border-[color:var(--earn-navy)] bg-white text-[color:var(--earn-navy)] hover:bg-[var(--earn-chip)] group-data-[photo=fallback]:bg-transparent`;
export const BENTO_TILE_ACTION_BOOK_LIVE = `${BENTO_TILE_ACTION_CLASSNAME} bg-[var(--earn-teal)] text-white hover:bg-[var(--earn-teal-ink)]`;

/**
 * The payload Add receives. A place's feed data carries `placeName`, not `title`; without this the
 * Add dialog asks "Where should "" go?". Events already carry a title and stay unchanged.
 */
export function addPayloadForItem(item: any, title: string, city: string, isEvent: boolean): Record<string, any> {
  return {
    ...(item?.data ?? {}),
    id: item?.id,
    title,
    city,
    type: isEvent ? "event" : "gem",
  };
}

/** The ready-made page for a package tile: the listing's own id, with the tile's "package-" prefixes removed. */
export function readyMadeHref(item: any): string {
  const own = item?.data?.id;
  const raw = String(own != null && own !== "" ? own : item?.id ?? "");
  return `/ready-made/${raw.replace(/^package-(city-wide-)?/, "")}`;
}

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
  // An expert is a person, not a place: no Add to plan, Book or Details (BentoExpertTile draws Hire).
  if (kind === "expert" || kind === "lead-expert") return null;
  const data: any = item?.data ?? {};
  const title = bentoDisplayTitle(item);
  const id = String(item?.id ?? title);
  const isEvent = kind === "event";
  const feedCity = city || areaName;
  const tileArea = areaName || city;
  // Dec 10 2026: a ready-made comes complete, so it is never added to a plan. Its page holds the purchase, and both
  // Book and Details open that page by the listing's own id, never the tile's prefixed id.
  const isPackage = kind === "package";
  const packageHref = isPackage ? readyMadeHref(item) : null;
  const bookingUrl = isPackage ? packageHref : bentoBookingUrl(item);

  const eventFacts: EventTicketFacts = {
    id,
    title,
    city: feedCity,
    firstDate: data.firstDate ?? data.date ?? null,
    lastDate: data.lastDate ?? null,
    venue: data.venueName ?? data.venue ?? null,
    ticketUrl: data.ticketUrl ?? null,
  };

  const book = isEvent ? (
    <EventGetTicketsButton
      event={eventFacts}
      testIdPrefix="bento-event-tickets"
      className={eventTicketUrl(eventFacts) ? BENTO_TILE_ACTION_BOOK_LIVE : BENTO_TILE_ACTION_BOOK}
    />
  ) : (
    <PlanActions
      site="bento"
      city={feedCity}
      bookingShown
      book={{
        variant: "instant",
        testId: "bento-book-" + id,
        className: bookingUrl ? BENTO_TILE_ACTION_BOOK_LIVE : BENTO_TILE_ACTION_BOOK,
        href: bookingUrl ?? bentoConciergeHref({ id, title, city: feedCity, area: tileArea, kind }),
        external: Boolean(bookingUrl && /^https?:/i.test(bookingUrl)),
      }}
    />
  );

  // B1: a package takes a real page, so its Details is a LINK; the other kinds open the surface's
  // own Details view through onDetails.
  const detailHref = packageHref;

  return (
    <CardActions
      slots={isPackage ? ["book", "details"] : ["add", "book", "details"]}
      item={cardContentItem({
        type: isEvent ? "event" : "gem",
        id,
        title,
        city: feedCity,
        placeable: true,
        bookable: true,
        hasExpert: true,
        detailHref,
        detailSheet: true,
      })}
      add={
        <PlanActions
          site="bento"
          city={feedCity}
          save={{
            placeable: true,
            testId: "bento-add-" + id,
            className: BENTO_TILE_ACTION_ADD,
            onClick: () => onAdd?.(addPayloadForItem(item, title, feedCity, isEvent)),
          }}
        />
      }
      book={book}
      details={{
        testId: "bento-details-" + id,
        className: `${BENTO_ACTION_DETAILS} w-full basis-full`,
        ...(detailHref ? {} : { onClick: () => onDetails?.(item) }),
      }}
    />
  );
}
