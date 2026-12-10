/**
 * B1 (design pass 2026-12-05): the tile's Details routes to the ONE Details view that already
 * exists — GemDetails / EventDetails / ServiceDetails — or, for supply, to the sheet the old
 * compact card opened (MoreInfoSheet). A recommendation keeps the why-dialog its own card opens;
 * package and expert are links, handled by the caller.
 *
 * TileDetailPanel is no longer mounted from the bento.
 */
import { GemDetails } from "@/components/details/GemDetails";
import { EventDetails } from "@/components/details/EventDetails";
import { ServiceDetails } from "@/components/details/ServiceDetails";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resolveRecommendationName } from "@/components/city-feed-card-recommendation";
import { MoreInfoSheet, gemCuratorFullName } from "@/components/city-feed-card";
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
    return <EventDetails event={eventForDetails} open={open} onClose={onClose} extraFacts={commission} />;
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
      <MoreInfoSheet
        open={open}
        onClose={onClose}
        cardType="supply"
        data={data}
        action={{ placeable: true, savedKey: null, city, onAdd: onAdd ? () => onAdd(data) : undefined }}
        ask={{ city, subject: String(data.name ?? data.title ?? "") }}
      />
    );
  }

  if (item.kind === "recommendation") {
    // B4: a recommendation's own detail on main was the card's why-dialog. Same fields, same
    // dialog test id, opened by the tile's Details instead of the card body. The feed row may wrap
    // the engine candidate, and it names the offering by the tile's own title, so fall back to that.
    const src: any = data.candidate && typeof data.candidate === "object" ? data.candidate : data;
    const candidate = {
      ...src,
      displayName: String(src.displayName ?? "").trim() || bentoDisplayTitle(item),
      offeringId: src.offeringId ?? data.id ?? "recommendation",
    };
    const whyPhoto = candidate.imageUrl ?? data.imageUrl ?? data.imagePath ?? null;
    return (
      <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
        <DialogContent className="max-w-md" aria-describedby={undefined} data-testid="recommendation-why-dialog">
          {whyPhoto ? (
            <img
              src={String(whyPhoto)}
              alt={String(candidate.displayName ?? "Details")}
              className="aspect-[16/9] w-full rounded-xl object-cover"
              data-testid="recommendation-photo"
            />
          ) : null}
          <DialogHeader>
            <DialogTitle>{resolveRecommendationName(candidate)}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {candidate.tagline ? <p className="text-sm text-muted-foreground">{String(candidate.tagline)}</p> : null}
            {(candidate.reason || candidate.expertEndorsed) ? (
              <div className="p-2 rounded-lg bg-muted/50 border border-muted">
                <p className="text-xs font-medium mb-1">Why you're seeing this</p>
                <div className="space-y-1 text-xs text-muted-foreground">
                  {candidate.reason ? <p data-testid="modal-rec-reason-bento">{String(candidate.reason)}</p> : null}
                  {candidate.expertEndorsed === true ? <p data-testid="modal-rec-endorsed-bento">✓ Endorsed by a local expert</p> : null}
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return null;
}
