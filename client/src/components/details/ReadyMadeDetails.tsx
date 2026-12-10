/**
 * Board 5 F (2026-12-09) — the READY-MADE plan's Details view, drawn as a PAGE (`layout="page"`).
 *
 * The board's shape: gallery and credit, kind, title, chips, the action row, Overview, Day outline, Good to know
 * (Transport, then "Day 1 starts near {station}"), Provider ("Built by {name}, local expert") and Booking (Price).
 *
 * A ready-made has MANY places, so it shows where Day 1 starts instead of one nearest station, and getting to the first
 * stop stays the traveler's own (board 5's note). The Transport row is about between-stops transport, the plan's own
 * line (N42/N43).
 */
import { DetailsView } from "./DetailsView";
import { detailsActions, shareUrl } from "./DetailsActions";
import { readyMadeDetailsContent, type TransportInput } from "@/lib/details-sections";
import { parseStoredCredit } from "@/lib/details";
import { useExpertAvailability } from "@/lib/expert-availability";

export function ReadyMadeDetails({
  listing,
  city,
  open = true,
  onClose,
  officialUrl = null,
}: {
  listing: any;
  city: string;
  open?: boolean;
  onClose: () => void;
  /** The listing's own page, under "More". */
  officialUrl?: string | null;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!listing) return null;

  const detail = listing as any;
  const title = String(detail.title ?? detail.name ?? "");
  const days: { label: string; value: string }[] = Array.isArray(detail.days)
    ? detail.days.map((day: any, i: number) => ({
        label: String(day?.label ?? `Day ${i + 1}`),
        value: String(day?.value ?? day?.summary ?? ""),
      }))
    : Array.isArray(detail.itinerary)
      ? detail.itinerary.map((day: any, i: number) => ({
          label: String(day?.label ?? `Day ${i + 1}`),
          value: String(day?.value ?? day?.summary ?? ""),
        }))
      : [];
  const price = typeof detail.price === "number" ? `$${detail.price}` : typeof detail.price === "string" ? detail.price : null;

  const content = readyMadeDetailsContent({
    duration: detail.durationDays ? `${detail.durationDays} days` : (detail.durationLabel ?? null),
    city: detail.market ?? city,
    priceNote: price,
    overview: detail.description ?? detail.summary ?? null,
    days,
    transport: (detail.transport ?? null) as TransportInput | null,
    dayOneStarts:
      detail.dayOneStation || detail.startStation
        ? { station: detail.dayOneStation ?? detail.startStation, walkMinutes: detail.dayOneWalkMinutes ?? detail.startWalkMinutes ?? null }
        : null,
    bullets: detail.goodToKnow ?? null,
    authorName: detail.authorName ?? detail.expertName ?? null,
    price,
  });

  // The package's own cover credit, parsed by the ONE credit parser; an uncredited cover is not drawn (V31 rule 1).
  const cover = typeof detail.imageUrl === "string" ? detail.imageUrl : null;
  const credit = parseStoredCredit(typeof detail.imageCredit === "string" ? detail.imageCredit : null);
  const photos =
    cover && credit
      ? [
          {
            url: cover,
            author: credit.author,
            source: credit.source,
            licence: credit.licence,
            sourceUrl: credit.sourceUrl,
            licenceUrl: credit.licenceUrl,
            display: credit.display,
            creditRequired: true,
          },
        ]
      : [];

  const actions = detailsActions({
    testIdPrefix: `btn-details-rm-${detail.id}`,
    ask: expertAvailable ? { city, subject: title } : null,
    book: { kind: "link", href: `/ready-made/${detail.id}`, label: "Book" },
    // No Save: "ready-made" is not in the server's saved-content allowlist.
    share: { title, url: shareUrl(`/ready-made/${detail.id}`) },
    officialUrl,
  });

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      layout="page"
      title={title}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      actions={actions}
    />
  );
}
