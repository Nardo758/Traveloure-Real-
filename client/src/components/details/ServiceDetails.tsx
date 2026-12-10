/**
 * Board 5 C and the Dec 10 modals board — the Details view for a vendor-service listing, through the shared DetailsView.
 *
 * The board's own shape: chips carry the length as "1h 30m", the area and the price; no Duration row (Dec 10, fix 9);
 * What's included, Meeting point and Booking read as sentence lines, not a dotted list. No overflow menu (fix 4), so the
 * official-site link is not drawn here at all.
 *
 * No new data path: every field below is one the card already carries, and the fee/booking rail is untouched.
 */
import { DetailsView } from "./DetailsView";
import { DetailsMap } from "./DetailsMap";
import { detailsMapPoint, earlierStopFromRow, type DetailsMapPoint } from "@/lib/details-map";
import { detailsActionSet, shareUrl } from "./DetailsActions";
import { serviceDescription, type DetailsFact } from "@/lib/details";
import { serviceDetailsContent, type TransportInput } from "@/lib/details-sections";
import { formatMinutes, formatTransportProvision } from "@/lib/service-good-to-know";
import { buildSaveItem } from "@/lib/saved-items";
import { useExpertAvailability } from "@/lib/expert-availability";
import { bentoBookingUrl } from "@/lib/bento-links";

export function ServiceDetails({
  service,
  city,
  open = true,
  scheduledDate,
  onAdd,
  onClose,
  extraFacts = null,
  earlierStop = null,
  planStops = null,
}: {
  service: any;
  city: string;
  open?: boolean;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  onClose: () => void;
  /** B5 (2026-12-05): the card's Price fact. Duration is a CHIP now, so its row is not drawn (Dec 10). */
  extraFacts?: DetailsFact[] | null;
  /** An earlier located stop of the plan this listing sits in: the map's pin 1 (owner ruling, Dec 10 2026). */
  earlierStop?: DetailsMapPoint | null;
  /** The plan's stops, when the surface has them: the map resolves "From your last stop" against these. */
  planStops?: ReadonlyArray<{ id: string; name: string; lat: unknown; lng: unknown }> | null;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!service) return null;

  const detail = service as any;
  const photo = service.serviceImage || service.vendorPhoto || null;
  const gallery = Array.isArray(service.galleryImages)
    ? service.galleryImages.filter((url: unknown): url is string => typeof url === "string" && !!url.trim() && url !== photo)
    : [];
  // The provider's own photos: no credit is needed, and none is invented.
  const photos = [
    ...(photo ? [{ url: String(photo), creditRequired: false }] : []),
    ...gallery.map((url: string) => ({ url, creditRequired: false })),
  ];
  const typeLabel = service.categoryName || service.serviceType || "Service";
  const saveItem = buildSaveItem({
    contentType: "service",
    contentId: String(service.id),
    name: service.serviceName,
    image: photo ? String(photo) : null,
    city,
  });

  const bookingUrl = bentoBookingUrl({ kind: "vendor-service", data: service });
  // The three-state transport field does not exist yet; the shipped `transportProvision` enum is the only stored signal,
  // and it maps onto the same three states without inventing one.
  const transport: TransportInput | null = detail.transport
    ? (detail.transport as TransportInput)
    : transportFromProvision(detail.transportProvision, detail.pickupAddress || detail.meetingPoint || detail.meetingPointName);
  const factValue = (label: string): string | null =>
    (extraFacts ?? []).find((f) => f.label.toLowerCase() === label.toLowerCase())?.value ?? null;
  const duration = detail.durationMinutes
    ? formatMinutes(Number(detail.durationMinutes))
    : (detail.durationLabel ?? null);

  const content = serviceDetailsContent({
    duration,
    area: service.neighborhoodName ?? null,
    priceNote: factValue("Price") ?? detail.priceLabel ?? (detail.price ? "By quote" : null),
    overview: serviceDescription(service),
    transport,
    included: detail.whatIncluded ?? null,
    meetingPoint: detail.meetingPoint ?? null,
    station: detail.station ? { station: detail.station, walkMinutes: detail.stationWalkMinutes ?? null } : null,
    addressAfterBooking: detail.addressAfterBooking === true,
    providerName: service.providerName ?? service.provider_name ?? null,
    price: factValue("Price") ?? detail.priceLabel ?? null,
    priceConfirmedBeforePay: detail.quoteOnly === true || (!detail.price && !bookingUrl),
  });

  // The map block (owner ruling, Dec 10 2026): the listing's confirmed point, or nothing. A blurred point is not one.
  const mapPoint = detailsMapPoint(detail as unknown as Record<string, unknown>, String(service.id), service.serviceName);
  const earlierStopPoint =
    earlierStop ?? earlierStopFromRow(detail as unknown as Record<string, unknown>, planStops, String(service.id));
  const locationSection = content.sections.find((s) => s.testId === "section-location" || s.testId === "section-meeting-point");
  if (locationSection) {
    locationSection.footer = <DetailsMap item={mapPoint} earlierStop={earlierStopPoint} testId="details-map-service" />;
  }

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-svc-details-${service.id}`,
    testIds: {
      add: `btn-svc-details-add-${service.id}`,
      ask: `btn-svc-details-ask-${service.id}`,
      book: `btn-svc-details-book-${service.id}`,
      save: `btn-svc-details-save-${service.id}`,
      share: `btn-svc-details-share-${service.id}`,
    },
    add: onAdd
      ? {
          onClick: () =>
            onAdd({
              title: service.serviceName,
              description: service.shortDescription,
              city,
              type: "service",
              scheduledDate: scheduledDate ?? null,
              sourceContentId: String(service.id),
            }),
        }
      : null,
    // An eligible expert only: the ask is never a dead control.
    ask: expertAvailable ? { city, subject: service.serviceName } : null,
    book: bookingUrl
      ? { kind: "link", href: bookingUrl, label: "Book" }
      : { kind: "expert", label: "Book", city, subject: service.serviceName },
    save: saveItem,
    share: { title: service.serviceName, url: shareUrl(`/services/${service.id}`) },
  });

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={service.serviceName}
      kind={typeLabel}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      actions={actions}
      topIcons={icons}
    />
  );
}

/** The shipped enum → the board's three states. `not_applicable` and an absent value say NOTHING, so no row draws. */
function transportFromProvision(provision: unknown, detail: unknown): TransportInput | null {
  const words = formatTransportProvision(typeof provision === "string" ? provision : null);
  if (!words) return null;
  const note = typeof detail === "string" ? detail.trim() : "";
  if (provision === "pickup_included" || provision === "pickup_available") {
    return { state: "included", detail: note || null };
  }
  if (provision === "meet_at_point") return { state: "not_included", where: "meeting_point" };
  return null;
}
