/**
 * Board 5 F (2026-12-09) — the READY-MADE plan's Details view, a PAGE and never a modal: one card in the page's own
 * flow like the expert page, Save and Share as icons top right, the action row in the body, no modal bar.
 *
 * The board's shape: gallery and credit, kind, title, chips, the action row, Overview, Day outline, Good to know
 * (Transport, then "Day 1 starts near {station}"), Provider ("Built by {name}, local expert") and Booking (Price).
 *
 * A ready-made has MANY places, so it shows where Day 1 starts instead of one nearest station, and getting to the first
 * stop stays the traveler's own (board 5's note). The Transport row is about between-stops transport, the plan's own
 * line (N42/N43).
 */
import { DetailsView } from "./DetailsView";
import { detailsActionSet, shareUrl } from "./DetailsActions";
import { readyMadeDetailsContent, type TransportInput } from "@/lib/details-sections";
import { parseStoredCredit } from "@/lib/details";
import { useExpertAvailability } from "@/lib/expert-availability";
import { buildSaveItem } from "@/lib/saved-items";

export function ReadyMadeDetails({
  listing,
  city,
  open = true,
  onClose,
  onAdd,
}: {
  listing: any;
  city: string;
  open?: boolean;
  onClose: () => void;
  /** The surface's own add door (the plan rail the page already uses). */
  onAdd?: (item: any) => void;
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
            display: typeof detail.imageCreditDisplay === "string" && detail.imageCreditDisplay.trim() ? detail.imageCreditDisplay : credit.display,
            creditRequired: true,
          },
        ]
      : [];

  // Fix 5 (Dec 10): a ready-made gets Add to plan, Ask an expert and Save. Save needed "package" on the saved-content
  // allowlist — an app-level list, no migration (the "event" precedent, Dec 10).
  const saveItem = buildSaveItem({
    contentType: "package",
    contentId: detail.id,
    name: title,
    image: cover,
    city,
  });

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-details-rm-${detail.id}`,
    add: onAdd
      ? {
          onClick: () =>
            onAdd({ title, description: detail.description ?? detail.summary ?? null, city, type: "package", sourceContentId: String(detail.id) }),
        }
      : null,
    ask: expertAvailable ? { city, subject: title } : null,
    book: { kind: "link", href: `/ready-made/${detail.id}`, label: "Book" },
    save: saveItem,
    share: { title, url: shareUrl(`/ready-made/${detail.id}`) },
  });

  // The page's own row is the three primaries; Save and Share are the icons top right, as on the expert page.
  const { save: _save, share: _share, ...rowActions } = actions;

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      layout="profile"
      galleryFirst
      title={title}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      actions={rowActions}
      topIcons={icons}
    />
  );
}
