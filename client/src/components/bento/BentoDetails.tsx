/**
 * B1 (design pass 2026-12-05) → board 5 (2026-12-09): the tile's Details routes to the ONE Details layer — GemDetails /
 * EventDetails / ServiceDetails for the three in-feed item kinds, SupplyDetails for a partner hotel or activity, and
 * RecommendationDetails for a suggestion. A ready-made package and an expert still take a real page, so their Details
 * remains a link, handled by the caller.
 *
 * TileDetailPanel is no longer mounted from the bento.
 */
import { GemDetails } from "@/components/details/GemDetails";
import { EventDetails } from "@/components/details/EventDetails";
import { interestRefForFeedItem } from "@/lib/content-interests";
import { ServiceDetails } from "@/components/details/ServiceDetails";
import { SupplyDetails } from "@/components/details/SupplyDetails";
import { RecommendationDetails } from "@/components/details/RecommendationDetails";
import { resolveRecommendationName } from "@/components/city-feed-card-recommendation";
import { gemCuratorFullName } from "@/components/city-feed-card";
import { useBookingActionsShown } from "@/lib/signup-mode";
import { partnerCommissionShown, PARTNER_COMMISSION_NOTE } from "@/lib/browse-supply";
import { gemDetailsFacts, serviceDetailsFacts } from "@/lib/bento-front";
import { bentoDisplayTitle } from "@/lib/bento-photos";
import type { DetailsFact } from "@/lib/details";
import type { FeedItem } from "@/lib/feed-stream";

export function BentoDetails({
  item,
  city,
  area,
  scheduledDate,
  open,
  onClose,
  onAdd,
}: {
  item: FeedItem | null;
  city: string;
  /** P3 (2026-12-05): the feed section's area, used as the place line's neighbourhood. */
  area?: string | null;
  scheduledDate?: string | null;
  open: boolean;
  onClose: () => void;
  onAdd?: (item: any) => void;
}) {
  const purchasesAllowed = useBookingActionsShown();
  if (!item) return null;
  const data: any = item.data ?? {};

  if (item.kind === "loose-gem") {
    return (
      <GemDetails
        gem={data}
        open={open}
        city={city}
        area={data.neighbourhood ?? data.neighbourhoodName ?? data.areaName ?? area ?? null}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={onClose}
        curatorName={gemCuratorFullName(data)}
        facts={gemDetailsFacts(data)}
      />
    );
  }

  if (item.kind === "event") {
    const commission: DetailsFact[] = partnerCommissionShown(Boolean(data.bookingToken), purchasesAllowed)
      ? [{ label: "Commission", value: PARTNER_COMMISSION_NOTE, source: "" }]
      : [];
    // The feed's event row is the card's shape (date/venueName/description/imageUrl); EventDetails
    // reads the public event page's shape (firstDate/lastDate/blurb/venue). Map, never invent.
    const eventForDetails = {
      ...data,
      city: data.city ?? city,
      firstDate: data.firstDate ?? data.date ?? null,
      lastDate: data.lastDate ?? data.endDate ?? data.date ?? null,
      blurb: data.blurb ?? data.description ?? null,
      venue: data.venue ?? data.venueName ?? null,
      neighbourhood: data.neighbourhood ?? data.areaName ?? null,
      imagePath: data.imagePath ?? data.imageUrl ?? null,
    };
    return <EventDetails event={eventForDetails} open={open} onClose={onClose} extraFacts={commission} interestRef={interestRefForFeedItem(item, "event")} />;
  }

  if (item.kind === "vendor-service") {
    return (
      <ServiceDetails
        service={data}
        open={open}
        city={city}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={onClose}
        extraFacts={serviceDetailsFacts(data)}
      />
    );
  }

  if (item.kind === "supply-hotel" || item.kind === "supply-activity") {
    return (
      <SupplyDetails
        supply={{ ...data, _kind: item.kind }}
        open={open}
        city={city}
        area={area ?? data.neighbourhood ?? data.areaName ?? null}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={onClose}
        isHotel={item.kind === "supply-hotel"}
      />
    );
  }

  if (item.kind === "recommendation") {
    // B4 → board 5 E: the feed row may wrap the engine candidate, and it names the offering by the tile's own title, so
    // fall back to that. The why-dialog is now the shared Details view in its dialog shape.
    const src: any = data.candidate && typeof data.candidate === "object" ? data.candidate : data;
    const candidate = {
      ...src,
      displayName: String(src.displayName ?? "").trim() || bentoDisplayTitle(item) || resolveRecommendationName(src),
      offeringId: src.offeringId ?? data.id ?? "recommendation",
    };
    return (
      <RecommendationDetails
        candidate={candidate}
        open={open}
        city={city}
        area={area ?? null}
        onAdd={onAdd}
        onClose={onClose}
      />
    );
  }

  return null;
}
