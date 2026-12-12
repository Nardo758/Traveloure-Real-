/**
 * Board 5 G (2026-12-09) — the EXPERT PROFILE, drawn as ONE card in the page's own flow (`layout="profile"`).
 *
 * The board is explicit about what a person gets, in this order: the 72px portrait, the kind line, the name, the line
 * under it, chips (city, languages), ONE button — "Hire {first name}" — then the shared gallery, then About and
 * Offerings. The five-button item row is for items, not people (ruled Dec 8), so there is no Add, no Book and no More
 * here, and no Details button inside Details. It is a page, not a modal: no modal bar, no close, no fixed footer.
 *
 * Each offering keeps its existing buy control, which is where Hire lands: the caller hands each offering the control
 * the live expert page already draws for it, and the single Hire button scrolls to the Offerings section.
 */
import { useEffect, type ReactNode } from "react";
import { DetailsView } from "./DetailsView";
import { DetailsShareButton } from "./DetailsActions";
import { EXPERT_OFFERINGS_HASH } from "@/lib/earner-address";
import { expertProfileContent, hireLabel, DETAILS_SECTION_TITLES, type DetailsSection } from "@/lib/details-sections";

const OFFERINGS_TEST_ID = "section-offerings";
const STICKY_HEADER_OFFSET = 76;

type OfferingInput = { id?: string | null; name: string; price?: string | null; control?: ReactNode };

export function ExpertProfileDetails({
  expert,
  onHire,
  share,
  notice,
}: {
  expert: any;
  /** Kept so an older caller still compiles; a profile is a page and has nothing to close. */
  open?: boolean;
  onClose?: () => void;
  /** A caller's own hire door. Absent, Hire scrolls to the Offerings section, where each buy control is. */
  onHire?: () => void;
  /** The profile's own link. Absent, no Share control is drawn. */
  share?: { title: string; url: string } | null;
  /** One slim grey line under the chips: why this expert's offerings cannot be requested right now. */
  notice?: ReactNode;
}) {
  if (!expert) return null;

  const detail = expert as any;
  const name = String(detail.displayName ?? detail.name ?? detail.businessName ?? "");
  const offeringInputs: OfferingInput[] = Array.isArray(detail.offerings)
    ? detail.offerings.map((o: any) => ({
        id: o?.id ?? null,
        name: String(o?.name ?? o?.title ?? ""),
        price: o?.price ?? null,
        control: o?.control,
      }))
    : [];
  const content = expertProfileContent({
    city: detail.city ?? detail.location ?? null,
    languages: Array.isArray(detail.languages) ? detail.languages : null,
    about: detail.about ?? detail.bio ?? detail.description ?? null,
    offerings: offeringInputs.map((o) => ({ name: o.name, price: o.price ?? null })),
  });

  // An offering that carries a control draws it at the end of its own row (label, value, control).
  const withControls = offeringInputs.filter((o) => o.name.trim() && o.control);
  const sections: DetailsSection[] = content.sections.map((section) => {
    if (section.testId !== OFFERINGS_TEST_ID || withControls.length === 0) return section;
    const drawn = offeringInputs.filter((o) => o.name.trim());
    return {
      title: DETAILS_SECTION_TITLES.offerings,
      testId: OFFERINGS_TEST_ID,
      footer: (
        <div className="flex flex-col gap-2.5">
          {drawn.map((o, i) => (
            <div
              key={`${o.id ?? o.name}-${i}`}
              className="grid grid-cols-[136px_1fr] items-center gap-x-2.5 gap-y-1.5 text-[14px] leading-[1.45] md:grid-cols-[136px_1fr_auto]"
              data-testid="details-row-offering"
            >
              <span className="text-[var(--earn-muted,#6A7480)]">{o.name.trim()}</span>
              <span>{(o.price ?? "").trim() || "By quote"}</span>
              {o.control ? (
                <div className="col-span-2 md:col-span-1 md:justify-self-end" data-testid="details-offering-control">
                  {o.control}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ),
    };
  });
  const hasOfferings = sections.some((section) => section.testId === OFFERINGS_TEST_ID);

  // The gallery is the expert's own photos (their cover first, then their list): own uploads, so no credit line.
  const cover = typeof detail.coverImageUrl === "string" && detail.coverImageUrl.trim() ? detail.coverImageUrl.trim() : null;
  const listed: string[] = Array.isArray(detail.photos)
    ? (detail.photos as unknown[]).filter((u): u is string => typeof u === "string" && !!u.trim()).map((u) => u.trim())
    : [];
  const photos = [...(cover ? [cover] : []), ...listed].map((url) => ({ url, creditRequired: false }));

  // The portrait is the expert's OWN profile photo. No photo is the plain beige disc, never a cover or a letter.
  const avatarUrl =
    typeof detail.avatarUrl === "string" && detail.avatarUrl.trim()
      ? detail.avatarUrl
      : typeof detail.profileImageUrl === "string" && detail.profileImageUrl.trim()
        ? detail.profileImageUrl
        : null;

  // The site header is sticky, so the section stops below it instead of under it.
  const scrollToOfferings = (behavior: ScrollBehavior = "smooth") => {
    if (typeof document === "undefined") return;
    const section = document.querySelector(`[data-testid="${OFFERINGS_TEST_ID}"]`);
    if (!section) return;
    window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY - STICKY_HEADER_OFFSET, behavior });
  };
  const hire = onHire ?? (hasOfferings ? () => scrollToOfferings() : null);
  // A feed tile's "Hire {first name}" opens this page with the Offerings hash: land there, once.
  useEffect(() => {
    if (!hasOfferings || typeof window === "undefined" || window.location.hash !== EXPERT_OFFERINGS_HASH) return;
    scrollToOfferings("auto");
  }, [hasOfferings]);
  const idPart = detail.id ?? detail.handle ?? "expert";

  return (
    <DetailsView
      open
      onClose={() => {}}
      layout="profile"
      title={name}
      kind={content.kind}
      chips={content.chips}
      sections={sections}
      photos={photos}
      avatarUrl={avatarUrl}
      avatarFallback
      notice={notice}
      text={null}
      subtitle={typeof detail.tagline === "string" && detail.tagline.trim() ? detail.tagline : null}
      topIcons={
        share
          ? { share: <DetailsShareButton iconOnly title={share.title} url={share.url} testId={`btn-details-share-${idPart}`} /> }
          : undefined
      }
      actions={
        hire
          ? {
              // The ONE button, navy filled (board 5 G). It lands on Offerings, where each buy control is.
              book: (
                <button
                  type="button"
                  data-testid={`btn-details-hire-${idPart}`}
                  className="h-10 whitespace-nowrap rounded-lg bg-[var(--earn-navy,#1E3A5F)] px-4 text-[13px] font-semibold text-white"
                  onClick={hire}
                >
                  {hireLabel(name)}
                </button>
              ),
            }
          : {}
      }
    />
  );
}
