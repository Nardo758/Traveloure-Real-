/**
 * Board 5 B and the Dec 10 modals board — ONE gem Details view, used by the card and by a shared `?gem=` link.
 *
 * The place shape: kind, serif title, chips (area, "Good for {x}", "curated by {name}" — the curator is a CHIP now, not
 * a line), Overview, Good to know with ONE source line (N26) under its facts, Location and getting there, Booking.
 * A gem still carries NO address, no map and no map link (Aug 29 ruling); a NEAREST STATION draws only when stored.
 *
 * No overflow menu (Dec 10, fix 4): nothing in a gem's popup is parked under "More", so the top bar has none.
 */
import { DetailsView } from "./DetailsView";
import { DetailsMap } from "./DetailsMap";
import { detailsMapPoint, earlierStopFromRow, type DetailsMapPoint } from "@/lib/details-map";
import { detailsActionSet, shareUrl } from "./DetailsActions";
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
  earlierStop = null,
  planStops = null,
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
  /** The curator the CHIP names ("curated by {name}"), not a separate line (Dec 10, fix 7). */
  curatorName?: string | null;
  /** B5 (2026-12-05): Hours / Admission / Good for rows from the tile's own fields. */
  facts?: DetailsFact[] | null;
  /** An earlier located stop of the plan this gem sits in: the map's pin 1 (owner ruling, Dec 10 2026). */
  earlierStop?: DetailsMapPoint | null;
  /**
   * The plan's stops, when the surface has them: the map resolves the "From your last stop" row against these, because
   * that row carries a name and minutes, never a coordinate.
   */
  planStops?: ReadonlyArray<{ id: string; name: string; lat: unknown; lng: unknown }> | null;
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
  const bestFor: string[] = Array.isArray(gem.bestFor)
    ? gem.bestFor.filter((v: unknown): v is string => typeof v === "string" && !!v.trim())
    : [];
  const content = gemDetailsContent({
    area: area ?? gemAreaName(gem) ?? null,
    // The chip is the short form; the row keeps the fuller list (board 5 B draws both).
    goodFor: bestFor[0] ?? factValue("Good for") ?? detail.goodFor ?? null,
    goodForRow: factValue("Good for") ?? (bestFor.length > 1 ? bestFor.join(", ") : null),
    curatedBy: curatorName ?? null,
    overview,
    source: detail.factSource ? { name: detail.factSource, checkedAt: detail.factCheckedAt ?? detail.factCheckedOn ?? null } : null,
    // One line either way: the approved N26 form when a named source is stored, else the shipped fact note.
    sourceNote: (facts ?? []).find((f) => !!f.source)?.source ?? null,
    hours: factValue("Hours"),
    admission: factValue("Admission"),
    transport: (detail.transport ?? null) as TransportInput | null,
    station: detail.station ? { station: detail.station, walkMinutes: detail.stationWalkMinutes ?? null } : null,
    lastStop: detail.lastStopName ? { minutes: detail.lastStopMinutes ?? null, stop: detail.lastStopName } : null,
    bookable: Boolean(bentoBookingUrl({ kind: "loose-gem", data: gem })),
  });

  // The map block (owner ruling, Dec 10 2026): the SAME block an event gets, and on a gem it stays pins only, with no
  // address and no map link. A gem whose place row holds no point draws no block at all.
  const mapPoint = detailsMapPoint(detail as unknown as Record<string, unknown>, String(gem.id ?? ""), gem.placeName);
  // The second pin. "From your last stop" carries a NAME and minutes, never a coordinate, so the point is resolved
  // against the plan's stops; an unlocated or unknown stop leaves one pin (owner ruling, Dec 10 2026).
  const earlierStopPoint =
    earlierStop ?? earlierStopFromRow(detail as unknown as Record<string, unknown>, planStops, String(gem.id ?? ""));
  const locationSection = content.sections.find((s) => s.testId === "section-location");
  if (locationSection) {
    locationSection.footer = <DetailsMap item={mapPoint} earlierStop={earlierStopPoint} testId="details-map-gem" />;
  }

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
    // place_photos contributes at most 3 to the block in total, cover included (migration 481's rule for this table).
    ...placePhotos
      .slice(0, Math.max(0, 3 - (coverUrl && cover ? 1 : 0)))
      .map((photo) => ({ ...photo, url: wikimediaHeroThumbUrl(photo.url) ?? photo.url })),
  ];

  const saveItem = buildSaveItem({
    contentType: "gem",
    contentId: gem.id,
    name: gem.placeName,
    image: (gem.imageUrl as string | null) ?? null,
    city,
  });
  const bookingUrl = bentoBookingUrl({ kind: "loose-gem", data: gem });

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-details-gem-${gem.id}`,
    testIds: {
      add: `btn-details-add-gem-${gem.id}`,
      ask: `btn-details-ask-gem-${gem.id}`,
      book: `btn-details-book-gem-${gem.id}`,
      save: `btn-details-save-gem-${gem.id}`,
      share: `btn-details-share-gem-${gem.id}`,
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
    // Owner ruling, Dec 10 2026: a gem with NO booking path draws no Book at all. Its own Booking section says "No
    // booking is needed to visit.", so an outlined Book would offer a rail the gem does not have. A gem with a real
    // booking link still gets one.
    ...(bookingUrl ? { book: { kind: "link" as const, href: bookingUrl, label: "Book" } } : {}),
    save: saveItem,
    share: {
      title: gem.placeName,
      url: shareUrl(`/discover/location/${encodeURIComponent(city)}?gem=${encodeURIComponent(gem.id)}`),
    },
  });

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={gem.placeName}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      actions={actions}
      topIcons={icons}
    />
  );
}
