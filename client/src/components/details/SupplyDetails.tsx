/**
 * Board 5 D (2026-12-09) — the Details view for a HOTEL or an ACTIVITY from a partner feed.
 *
 * This replaces the generic `MoreInfoSheet` body for those two kinds, so a partner stay and a partner activity finally
 * have the same shape as every other Details view: the shared gallery and credit, kind, title, chips, the action row,
 * then Overview, Good to know (Transport, Check-in, Check-out), Location and getting there, Provider and Booking.
 *
 * Partner data is drawn as the partner sent it. Nothing is invented: no address (the sheet's Google Maps link is gone
 * with it), no price, no times. `Image: {partner}` is the approved credit for a feed image (S1).
 */
import { DetailsView } from "./DetailsView";
import { DetailsMap } from "./DetailsMap";
import { detailsMapPoint, earlierStopFromRow, type DetailsMapPoint } from "@/lib/details-map";
import { detailsActionSet, shareUrl } from "./DetailsActions";
import { supplyDetailsContent, type TransportInput } from "@/lib/details-sections";
import { buildSaveItem } from "@/lib/saved-items";
import { useExpertAvailability } from "@/lib/expert-availability";
import { bentoBookingUrl, bentoConciergeHref } from "@/lib/bento-links";

export function SupplyDetails({
  supply,
  city,
  area,
  open = true,
  scheduledDate,
  onAdd,
  onClose,
  isHotel,
  earlierStop = null,
  planStops = null,
}: {
  supply: any;
  city: string;
  area?: string | null;
  open?: boolean;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  onClose: () => void;
  /** A hotel draws "Stay"; an activity keeps its own word. Absent ⇒ read from the row's own `_kind`. */
  isHotel?: boolean;
  /** An earlier located stop of the plan this stay sits in: the map's pin 1 (owner ruling, Dec 10 2026). */
  earlierStop?: DetailsMapPoint | null;
  /** The plan's stops, when the surface has them: the map resolves "From your last stop" against these. */
  planStops?: ReadonlyArray<{ id: string; name: string; lat: unknown; lng: unknown }> | null;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!supply) return null;

  const detail = supply as any;
  const hotel = isHotel ?? String(detail._kind ?? "") === "supply-hotel";
  const title = String(detail.name ?? detail.title ?? "");
  const partner = typeof detail.partner === "string" ? detail.partner : typeof detail.partnerName === "string" ? detail.partnerName : null;
  const image = detail.imageUrl ?? detail.imagePath ?? detail.photoUrl ?? detail.primaryImageUrl ?? null;

  const content = supplyDetailsContent({
    isHotel: hotel,
    area: area ?? detail.area ?? detail.neighbourhood ?? detail.neighbourhoodName ?? null,
    pricePartner: partner,
    overview: detail.description ?? null,
    transport: (detail.transport ?? null) as TransportInput | null,
    checkIn: detail.checkIn ?? detail.checkInTime ?? null,
    checkOut: detail.checkOut ?? detail.checkOutTime ?? null,
    station: detail.station ? { station: detail.station, walkMinutes: detail.stationWalkMinutes ?? null } : null,
    partnerName: partner,
  });

  // The map block (owner ruling, Dec 10 2026): the partner row's own point, or nothing.
  const mapPoint = detailsMapPoint(detail as unknown as Record<string, unknown>, String(detail.id ?? ""), title);
  const earlierStopPoint =
    earlierStop ?? earlierStopFromRow(detail as unknown as Record<string, unknown>, planStops, String(detail.id ?? ""));
  const locationSection = content.sections.find((s) => s.testId === "section-location");
  if (locationSection) {
    locationSection.footer = <DetailsMap item={mapPoint} earlierStop={earlierStopPoint} testId="details-map-supply" />;
  }

  const saveItem = buildSaveItem({
    contentType: hotel ? "hotel" : "activity",
    contentId: detail.id,
    name: title,
    image,
    city,
  });
  const bookingUrl = bentoBookingUrl({ kind: detail._kind ?? "supply-hotel", data: detail });

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-details-supply-${detail.id}`,
    add: onAdd
      ? {
          onClick: () =>
            onAdd({
              title,
              description: detail.description,
              city,
              type: hotel ? "hotel" : "activity",
              scheduledDate: scheduledDate ?? null,
              sourceContentId: String(detail.id ?? ""),
            }),
        }
      : null,
    ask: expertAvailable ? { city, subject: title } : null,
    book: bookingUrl
      ? { kind: "link", href: bookingUrl, label: "Book" }
      : { kind: "expert", label: "Book", city, subject: title },
    save: saveItem,
    share: {
      title,
      url: shareUrl(bentoConciergeHref({ id: String(detail.id ?? ""), title, city, kind: detail._kind })),
    },
    // Dec 10, fix 4: no overflow menu outside an event, so a partner's own page is not parked here. The affiliate rail is
    // unchanged — its click is tracked by the link's own destination.
  });

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={title}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={
        // Board 4c: a feed photo with no named partner is NOT shown (no credit data). A named partner feed earns the
        // approved S1 line, "Image: {partner}", and nothing else.
        image && partner
          ? [{ url: String(image), display: `Image: ${partner}`, creditRequired: false }]
          : []
      }
      actions={actions}
      topIcons={icons}
    />
  );
}
