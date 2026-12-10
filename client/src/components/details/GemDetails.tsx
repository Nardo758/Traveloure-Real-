/**
 * Board 5 B (2026-12-09) — ONE gem Details view, used by the card and by a shared `?gem=` link.
 *
 * Board 5 keeps the place shape: kind, title, chips, the action row, Overview, Good to know (with its source line),
 * Location and getting there, Booking. A gem still carries NO address, no map and no map link (Aug 29 ruling); board
 * 5's logistics ruling allows a NEAREST STATION when one is stored, and nothing stores one yet, so no row draws.
 *
 * The gallery, the credit line and the "Curated by" line are the existing ones — this is not a second gallery.
 */
import { DetailsView } from "./DetailsView";
import { detailsActions, shareUrl } from "./DetailsActions";
import { parseStoredCredit, type DetailsFact } from "@/lib/details";
import { gemDetailsContent, type TransportInput } from "@/lib/details-sections";
import { useDetailsPhotos } from "@/hooks/use-details-photos";
import { buildSaveItem } from "@/lib/saved-items";
import { useExpertAvailability } from "@/lib/expert-availability";
import { bentoBookingUrl } from "@/lib/bento-links";
import { gemAreaName } from "@/components/city-feed-card";
import { wikimediaHeroThumbUrl } from "@shared/photo-srcset";

export function GemDetails({
  gem,
  open = true,
  city,
  area,
  scheduledDate,
  onAdd,
  onClose,
  curatorName,
  facts = null,
}: {
  gem: any;
  /** False while the card's sheet is closed: the view draws nothing. */
  open?: boolean;
  city: string;
  /** P3 (2026-12-05): the feed section's area, passed as the place line's neighbourhood. */
  area?: string | null;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  onClose: () => void;
  curatorName?: string | null;
  /** B5 (2026-12-05): Hours / Admission / Good for rows from the tile's own fields. */
  facts?: DetailsFact[] | null;
}) {
  const expertAvailable = useExpertAvailability({ city });
  const { photos: placePhotos } = useDetailsPhotos(gem?.placeId ?? gem?.id ?? null, !!gem);
  if (!gem) return null;

  const detail = gem as any;
  const overview =
    [gem.description, gem.whyLocalsLoveIt]
      .filter((v, i, a) => typeof v === "string" && v.trim() && a.indexOf(v) === i)
      .join("\n\n") || null;
  const factValue = (label: string): string | null =>
    (facts ?? []).find((f) => f.label.toLowerCase() === label.toLowerCase())?.value ?? null;
  const factNote = (label: string): string | null =>
    (facts ?? []).find((f) => f.label.toLowerCase() === label.toLowerCase())?.source || null;
  const content = gemDetailsContent({
    area: area ?? gemAreaName(gem) ?? null,
    goodFor: factValue("Good for") ?? detail.goodFor ?? null,
    overview,
    source: detail.factSource ? { name: detail.factSource, checkedAt: detail.factCheckedAt ?? null } : null,
    hours: factValue("Hours"),
    hoursNote: factNote("Hours"),
    admission: factValue("Admission"),
    admissionNote: factNote("Admission"),
    transport: (detail.transport ?? null) as TransportInput | null,
    station: detail.station ? { station: detail.station, walkMinutes: detail.stationWalkMinutes ?? null } : null,
    lastStop: detail.lastStopName ? { minutes: detail.lastStopMinutes ?? null, stop: detail.lastStopName } : null,
    bookable: Boolean(bentoBookingUrl({ kind: "loose-gem", data: gem })),
  });

  // The cover's stored credit, parsed by the ONE parser. A cover without a credit is not drawn (V31 rule 1).
  const cover = parseStoredCredit(typeof gem.imageCredit === "string" ? gem.imageCredit : null);
  const coverUrl = typeof gem.imageUrl === "string" ? (wikimediaHeroThumbUrl(gem.imageUrl) ?? gem.imageUrl) : null;
  const photos = [
    ...(coverUrl && cover
      ? [
          {
            url: coverUrl,
            author: cover.author,
            source: cover.source,
            licence: cover.licence,
            sourceUrl: cover.sourceUrl,
            licenceUrl: cover.licenceUrl,
            display: cover.display,
            creditRequired: true,
          },
        ]
      : []),
    ...placePhotos.map((photo) => ({ ...photo, url: wikimediaHeroThumbUrl(photo.url) ?? photo.url })),
  ];

  const saveItem = buildSaveItem({
    contentType: "gem",
    contentId: gem.id,
    name: gem.placeName,
    image: (gem.imageUrl as string | null) ?? null,
    city,
  });
  const bookingUrl = bentoBookingUrl({ kind: "loose-gem", data: gem });

  const actions = detailsActions({
    testIdPrefix: `btn-details-gem-${gem.id}`,
    testIds: {
      add: `btn-details-add-gem-${gem.id}`,
      ask: `btn-details-ask-gem-${gem.id}`,
      book: `btn-details-book-gem-${gem.id}`,
      save: `btn-details-save-gem-${gem.id}`,
      share: `btn-details-share-gem-${gem.id}`,
      officialSite: `btn-details-official-gem-${gem.id}`,
    },
    add: onAdd
      ? {
          onClick: () =>
            onAdd({
              title: gem.placeName,
              description: gem.description,
              city,
              type: "gem",
              scheduledDate: scheduledDate ?? null,
              sourceContentId: gem.id,
            }),
        }
      : null,
    ask: expertAvailable ? { city, subject: gem.placeName } : null,
    // A gem with no booking link is outlined and opens the existing expert request, exactly as board 5 draws it.
    book: bookingUrl
      ? { kind: "link", href: bookingUrl, label: "Book" }
      : { kind: "expert", label: "Book", city, subject: gem.placeName },
    save: saveItem,
    share: {
      title: gem.placeName,
      url: shareUrl(`/discover/location/${encodeURIComponent(city)}?gem=${encodeURIComponent(gem.id)}`),
    },
    officialUrl: gem.sourceUrl ? String(gem.sourceUrl) : null,
  });

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={gem.placeName}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      curator={curatorName ? { id: gem.id, name: curatorName } : null}
      photos={photos}
      actions={actions}
    />
  );
}
