/**
 * Board 5 G (2026-12-09) — the EXPERT PROFILE's Details view, drawn as a PAGE (`layout="page"`).
 *
 * The board is explicit about what a person gets: a kind line, the name, the line under it, chips (city, languages), ONE
 * button — "Hire {first name}" — then About and Offerings. The five-button item row is for items, not people (ruled
 * Dec 8), so there is no Add, no Book, no Save and no More here, and no Details button inside Details.
 *
 * Each offering keeps its existing buy control, which is where Hire lands: `hireHref` is the caller's own door (the
 * storefront's hire path), and the single Hire button uses the same destination.
 */
import { DetailsView } from "./DetailsView";
import { expertProfileContent, hireLabel } from "@/lib/details-sections";
import { parseStoredCredit } from "@/lib/details";

export function ExpertProfileDetails({
  expert,
  open = true,
  onClose,
  onHire,
}: {
  expert: any;
  open?: boolean;
  onClose: () => void;
  /** The existing hire door for this expert (the storefront's own path). */
  onHire?: () => void;
}) {
  if (!expert) return null;

  const detail = expert as any;
  const name = String(detail.displayName ?? detail.name ?? detail.businessName ?? "");
  const content = expertProfileContent({
    city: detail.city ?? detail.location ?? null,
    languages: Array.isArray(detail.languages) ? detail.languages : null,
    about: detail.about ?? detail.bio ?? detail.description ?? null,
    offerings: Array.isArray(detail.offerings)
      ? detail.offerings.map((o: any) => ({ name: String(o?.name ?? o?.title ?? ""), price: o?.price ?? null }))
      : null,
  });

  // The expert's own photos: no credit line is needed, and none is invented (board 5 G).
  const cover = typeof detail.coverImageUrl === "string" ? detail.coverImageUrl : typeof detail.imageUrl === "string" ? detail.imageUrl : null;
  const coverCredit = parseStoredCredit(typeof detail.imageCredit === "string" ? detail.imageCredit : null);
  const photos =
    cover && coverCredit
      ? [
          {
            url: cover,
            author: coverCredit.author,
            source: coverCredit.source,
            licence: coverCredit.licence,
            sourceUrl: coverCredit.sourceUrl,
            licenceUrl: coverCredit.licenceUrl,
            display: coverCredit.display,
            creditRequired: true,
          },
        ]
      : cover
        ? [{ url: cover, creditRequired: false }]
        : [];

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      layout="page"
      title={name}
      kind={content.kind}
      chips={content.chips}
      sections={content.sections}
      photos={photos}
      text={null}
      subtitle={typeof detail.tagline === "string" && detail.tagline.trim() ? detail.tagline : null}
      actions={{
        // The ONE button, navy filled (board 5 G). A person is hired, not saved or shared.
        book: (
          <button
            type="button"
            data-testid={`btn-details-hire-${detail.id ?? detail.handle ?? "expert"}`}
            className="h-10 whitespace-nowrap rounded-lg bg-[var(--earn-navy,#1E3A5F)] px-4 text-[13px] font-semibold text-white"
            onClick={onHire}
          >
            {hireLabel(name)}
          </button>
        ),
      }}
    />
  );
}
