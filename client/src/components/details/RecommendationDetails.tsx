/**
 * Board 5 E (2026-12-09) — the RECOMMENDATION Details view.
 *
 * Board 5 draws it as a centred DIALOG, not a side sheet, so this mounts the shared DetailsView with
 * `layout="dialog"`. The content is the engine's own suggestion: why we suggest it, and where it is. A recommendation is
 * not bookable in place (there is no booking rail for a suggested place), so board 5 draws NO Transport row here; Book
 * therefore opens the existing expert request rather than pretending a booking page exists.
 *
 * It replaces the old "why" dialog's body, keeping that dialog's `recommendation-why-dialog` test id for the callers
 * that already press it.
 */
import { DetailsView } from "./DetailsView";
import { detailsActionSet, shareUrl } from "./DetailsActions";
import { buildSaveItem } from "@/lib/saved-items";
import { recommendationDetailsContent } from "@/lib/details-sections";
import { resolveRecommendationName } from "@/components/city-feed-card-recommendation";
import { useExpertAvailability } from "@/lib/expert-availability";

/** The one photo a recommendation may show: a named partner's image, credited, or nothing at all (board 4c). */
function recommendationPhoto(candidate: any): { url: string; display: string; creditRequired: boolean }[] {
  const url = candidate?.imageUrl ?? candidate?.imagePath ?? null;
  const partner = typeof candidate?.partner === "string" ? candidate.partner : typeof candidate?.partnerName === "string" ? candidate.partnerName : null;
  if (!url || !partner) return [];
  return [{ url: String(url), display: `Image: ${partner}`, creditRequired: false }];
}

export function RecommendationDetails({
  candidate,
  city,
  area,
  open = true,
  onAdd,
  onClose,
}: {
  candidate: any;
  city: string;
  area?: string | null;
  open?: boolean;
  onAdd?: (item: any) => void;
  onClose: () => void;
}) {
  const expertAvailable = useExpertAvailability({ city });
  if (!candidate) return null;

  const title = resolveRecommendationName(candidate);
  // Dec 10, fix 13: "Endorsed by a local expert." is retired from this list — the reasons are the engine's own.
  const reasons = [
    typeof candidate.reason === "string" ? candidate.reason : null,
    typeof candidate.tagline === "string" ? candidate.tagline : null,
  ].filter((r): r is string => Boolean(r && r.trim()));

  const content = recommendationDetailsContent({
    area: area ?? candidate.area ?? candidate.neighbourhood ?? null,
    goodFor: candidate.goodFor ?? candidate.bestFor ?? null,
    reasons,
    station: candidate.station ? { station: candidate.station, walkMinutes: candidate.stationWalkMinutes ?? null } : null,
    lastStop: candidate.lastStopName ? { minutes: candidate.lastStopMinutes ?? null, stop: candidate.lastStopName } : null,
  });

  const saveItem = buildSaveItem({
    contentType: "gem",
    contentId: candidate.offeringId ?? candidate.id,
    name: title,
    image: candidate.imageUrl ?? null,
    city,
  });

  const { actions, icons } = detailsActionSet({
    testIdPrefix: `btn-details-rec-${candidate.offeringId ?? candidate.id ?? "x"}`,
    add: onAdd
      ? { onClick: () => onAdd({ title, description: candidate.reason ?? null, city, type: "gem", sourceContentId: candidate.offeringId ?? candidate.id }) }
      : null,
    ask: expertAvailable ? { city, subject: title } : null,
    book: { kind: "expert", label: "Book", city, subject: title },
    save: saveItem,
    share: { title, url: shareUrl(`/discover/location/${encodeURIComponent(city)}`) },
  });

  return (
    <div data-testid="recommendation-why-dialog">
      <DetailsView
        open={open}
        onClose={onClose}
        layout="modal"
        title={title}
        kind={content.kind}
        chips={content.chips}
        sections={content.sections}
        photos={recommendationPhoto(candidate)}
        actions={actions}
        topIcons={icons}
      />
    </div>
  );
}
