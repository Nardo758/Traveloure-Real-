/**
 * Board 5 C (2026-12-09) — the Details view for a vendor-service listing, drawn through the same shared DetailsView.
 *
 * No new data path: every field below is one the card already carries, and the fee/booking rail is untouched. Board 5
 * gives a service its own section list — Overview, What's included (Transport first), Meeting point, Provider, Booking
 * — and its action row keeps the shipped ids.
 */
import { DetailsView } from "./DetailsView";
import { detailsActions, shareUrl } from "./DetailsActions";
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
}: {
  service: any;
  city: string;
  open?: boolean;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  onClose: () => void;
  /** B5 (2026-12-05): Duration / Price / Featured rows, beside the existing Transport row. */
  extraFacts?: DetailsFact[] | null;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!service) return null;

  const detail = service as any;
  const externalUrl: string | null = service.vendorBookingLink || service.vendorWebsite || null;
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

  // Nothing the surface already knew about the listing is dropped: the extra facts (Duration, Price, Featured…) join the
  // Booking section's rows, beside the Price row the board draws. Price is not repeated.
  const booking = content.sections.find((s) => s.testId === "section-booking");
  if (booking) {
    const extraRows = (extraFacts ?? [])
      .filter((f) => f.label.toLowerCase() !== "price")
      .map((f) => ({ label: f.label, value: f.value, ...(f.source ? { note: f.source } : {}) }));
    booking.rows = [...(booking.rows ?? []), ...extraRows];
  }

  const actions = detailsActions({
    testIdPrefix: `btn-svc-details-${service.id}`,
    testIds: {
      add: `btn-svc-details-add-${service.id}`,
      ask: `btn-svc-details-ask-${service.id}`,
      book: `btn-svc-details-book-${service.id}`,
      save: `btn-svc-details-save-${service.id}`,
      share: `btn-svc-details-share-${service.id}`,
      officialSite: `btn-svc-details-official-${service.id}`,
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
    officialUrl: externalUrl,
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
