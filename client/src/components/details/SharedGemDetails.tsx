/**
 * V31 - a shared `?gem=<id>` link. The city page reads the param and fetches the city's gems, so a gem that is NOT in
 * the loaded/filtered card list still opens its Details view. An unknown id draws nothing at all (the plain city page).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DetailsView } from "./DetailsView";
import { parseStoredCredit } from "@/lib/details";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { buildSaveItem } from "@/lib/saved-items";
import { AskExpertButton } from "@/components/ask-expert-button";
import { SaveToggle } from "@/components/SaveToggle";
import { useDetailsPhotos } from "@/hooks/use-details-photos";
import { gemAreaName, gemTypeMeta } from "@/components/city-feed-card";

export function SharedGemDetails({
  city,
  gemId,
  onClose,
  onAdd,
}: {
  city: string;
  gemId: string;
  onClose: () => void;
  /** The city page's own plan-add path - the SAME one the cards receive. */
  onAdd?: (item: any) => void;
}) {
  const { data } = useQuery<{ gems?: { data?: any[] } }>({
    queryKey: [`/api/discover/location/${city}`],
    enabled: !!city && !!gemId,
  });
  const gems = Array.isArray(data?.gems?.data) ? data!.gems!.data! : [];
  const gem = gems.find((g: any) => String(g?.id) === String(gemId));
  const { photos } = useDetailsPhotos(gem ? (gem.placeId ?? gem.id) : null, !!gem);
  const [copied, setCopied] = useState(false);
  if (!gem) return null;

  const credit = parseStoredCredit(typeof gem.imageCredit === "string" ? gem.imageCredit : null);
  const gallery = [
    ...(gem.imageUrl && credit
      ? [{ url: gem.imageUrl as string, author: credit.author, source: credit.source, licence: credit.licence, creditRequired: true }]
      : []),
    ...photos,
  ];
  const teaser =
    [gem.description, gem.whyLocalsLoveIt]
      .filter((v, i, a) => typeof v === "string" && v.trim() && a.indexOf(v) === i)
      .join("\n\n") || null;

  return (
    <DetailsView
      open
      onClose={onClose}
      title={gem.placeName}
      type={gemTypeMeta(gem.placeType).label}
      neighbourhood={gemAreaName(gem)}
      city={gem.city ?? city}
      teaser={teaser}
      photos={gallery}
      actions={{
        // The SAME V27 set the card-opened view draws, in the same order: Add, Ask, Save, Share, Official site.
        add: (
          <button
            type="button"
            data-testid={`btn-shared-add-gem-${gem.id}`}
            className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white"
            style={{ background: "var(--earn-ink, #1F2937)" }}
            onClick={() =>
              onAdd?.({
                title: gem.placeName,
                description: gem.description,
                city,
                type: "gem",
                sourceContentId: gem.id,
              })
            }
          >
            {PLAN_ACTIONS_COPY.saveToPlan}
          </button>
        ),
        ask: (
          <AskExpertButton
            testId={`btn-shared-ask-gem-${gem.id}`}
            city={city}
            subject={gem.placeName}
            className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
          />
        ),
        save: (
          <SaveToggle
            item={
              buildSaveItem({
                contentType: "gem",
                contentId: gem.id,
                name: gem.placeName,
                image: (gem.imageUrl as string | null) ?? null,
                city,
              })!
            }
            showLabel
            testId={`btn-shared-save-gem-${gem.id}`}
            className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px]"
          />
        ),
        share: (
          <button
            type="button"
            data-testid={`btn-shared-share-gem-${gem.id}`}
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
                  data-testid={`btn-shared-official-gem-${gem.id}`}
                  className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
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
