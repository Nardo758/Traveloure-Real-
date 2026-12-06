/**
 * V31 - ONE gem Details view, used by the card and by a shared `?gem=` link. It owns the gem's gallery, place line,
 * "Curated by" line, teaser and the V27 action row, and it takes the surface's own onAdd/onClose. The surfaces differ
 * only in how the gem arrives: from the card, or fetched by id.
 */
import { useState } from "react";
import { DetailsView } from "./DetailsView";
import { parseStoredCredit, type DetailsFact } from "@/lib/details";
import { useDetailsPhotos } from "@/hooks/use-details-photos";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { buildSaveItem } from "@/lib/saved-items";
import { AskExpertButton } from "@/components/ask-expert-button";
import { useExpertAvailability } from "@/lib/expert-availability";
import { bentoBookingUrl, bentoConciergeHref } from "@/lib/bento-links";
import { SaveToggle } from "@/components/SaveToggle";
import { gemAreaName, gemTypeMeta } from "@/components/city-feed-card";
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
  const { photos } = useDetailsPhotos(gem?.placeId ?? gem?.id ?? null, !!gem);
  const [copied, setCopied] = useState(false);
  if (!gem) return null;

  const cover = parseStoredCredit(typeof gem.imageCredit === "string" ? gem.imageCredit : null);
  // P1: the Commons original is 16 MB; serve the same file's 960 px thumb. Other hosts unchanged.
  const coverUrl = typeof gem.imageUrl === "string" ? (wikimediaHeroThumbUrl(gem.imageUrl) ?? gem.imageUrl) : null;
  const gallery = [
    ...(coverUrl && cover
      ? [{ url: coverUrl, author: cover.author, source: cover.source, licence: cover.licence, sourceUrl: cover.sourceUrl, licenceUrl: cover.licenceUrl, display: cover.display, creditRequired: true }]
      : []),
    ...photos.map((photo) => ({ ...photo, url: wikimediaHeroThumbUrl(photo.url) ?? photo.url })),
  ];
  const teaser =
    [gem.description, gem.whyLocalsLoveIt]
      .filter((v, i, a) => typeof v === "string" && v.trim() && a.indexOf(v) === i)
      .join("\n\n") || null;
  const saveItem = buildSaveItem({
    contentType: "gem",
    contentId: gem.id,
    name: gem.placeName,
    image: (gem.imageUrl as string | null) ?? null,
    city,
  });
  const bookingUrl = bentoBookingUrl({ kind: "loose-gem", data: gem });
  const bookHref =
    bookingUrl ??
    bentoConciergeHref({ id: String(gem.id ?? ""), title: gem.placeName, city, kind: "loose-gem" });
  const bookClass = bookingUrl
    ? "inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-[var(--earn-teal)] px-4 text-[13px] font-semibold text-white"
    : "inline-flex h-9 items-center whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold border-[color:var(--earn-navy)] bg-white text-[color:var(--earn-navy)]";

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={gem.placeName}
      type={gemTypeMeta(gem.placeType).label}
      neighbourhood={area ?? gemAreaName(gem)}
      city={gem.city ?? city}
      teaser={teaser}
      curator={curatorName ? { id: gem.id, name: curatorName } : null}
      photos={gallery}
      facts={facts}
      actions={{
        add: (
          <button
            type="button"
            data-testid={`btn-details-add-gem-${gem.id}`}
            className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white"
            style={{ background: "var(--earn-ink, #1F2937)" }}
            onClick={() =>
              onAdd?.({
                title: gem.placeName,
                description: gem.description,
                city,
                type: "gem",
                scheduledDate: scheduledDate ?? null,
                sourceContentId: gem.id,
              })
            }
          >
            {PLAN_ACTIONS_COPY.saveToPlan}
          </button>
        ),
        ...(expertAvailable
          ? {
              ask: (
                <AskExpertButton
                  testId={`btn-details-ask-gem-${gem.id}`}
                  city={city}
                  subject={gem.placeName}
                  className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
                />
              ),
            }
          : {}),
        book: (
          <a
            href={bookHref}
            data-testid={`btn-details-book-gem-${gem.id}`}
            className={bookClass}
            {...(bookingUrl && /^https?:/i.test(bookingUrl)
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {})}
          >
            Book
          </a>
        ),
        save: saveItem ? (
          <SaveToggle
            item={saveItem}
            showLabel
            testId={`btn-details-save-gem-${gem.id}`}
            className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px]"
          />
        ) : null,
        share: (
          <button
            type="button"
            data-testid={`btn-details-share-gem-${gem.id}`}
            className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
            style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
            onClick={() => {
              const url = `${window.location.origin}/discover/location/${encodeURIComponent(city)}?gem=${encodeURIComponent(gem.id)}`;
              if (typeof navigator !== "undefined" && "share" in navigator) {
                void ((navigator as any)).share({ title: gem.placeName, url }).catch(() => {});
              } else if (typeof navigator !== "undefined" && (navigator as any).clipboard) {
                void (navigator as any).clipboard.writeText(url).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }).catch(() => {});
              }
            }}
          >
            {copied ? "Link copied" : "Share"}
          </button>
        ),
        ...(gem.sourceUrl
          ? {
              officialSite: (
                <a
                  href={String(gem.sourceUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`btn-details-official-gem-${gem.id}`}
                  className="block h-9 w-full whitespace-nowrap rounded-lg border px-4 text-left text-[13px] font-medium leading-9"
                  style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
                >
                  Official site
                </a>
              ),
            }
          : {}),
      }}
    />
  );
}
