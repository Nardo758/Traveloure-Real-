import { useState } from "react";
import { Link } from "wouter";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath, EXPERT_OFFERINGS_HASH } from "@/lib/earner-address";
import { expertHireLabel } from "@/lib/ask-expert-copy";
import { GemImageCredit } from "@/components/city-feed-card";
import { BENTO_SHADOW_CLASSNAME } from "./BentoTile";
import type { RecruitAnchorCover } from "@/lib/recruit-anchor-covers";

export interface AnchorExpert {
  id?: string | number;
  firstName?: string | null;
  lastName?: string | null;
  bio?: string | null;
  profileImageUrl?: string | null;
  handle?: string | null;
  price?: number | string | null;
  role?: string | null;
}

const RECRUIT_HREF = "/earn?role=local_expert";
const NAVY = "#1E3A5F";

/**
 * The 2x2 lead (batch 4).
 *
 * With an expert: the full-bleed photo and WHITE text over a LIGHT bottom gradient only. The whole
 * tile is one stretched link to the expert's page; "Hire {first name}" is a second link layered
 * above it (a sibling, never nested) that opens the same page at Offerings.
 * Without one: the recruit ad — "Become {area}'s lead expert" with an Apply link. There is no
 * third state and no third button (wording pending a later copy pass).
 */
export function BentoAnchor({
  area,
  expert,
  photo = null,
  creditGem = null,
  coverCredit = null,
}: {
  area: string;
  expert?: AnchorExpert | null;
  /** The (already page-deduped) photo this anchor may show, or null for the navy fallback. */
  photo?: string | null;
  /** A6: the gem whose stored photo the anchor borrows - its credit is drawn as the last line. */
  creditGem?: any | null;
  /** P5-6c: an explicit recruit cover's credit, linked below the Apply button. */
  coverCredit?: RecruitAnchorCover | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isExpert = Boolean(expert);
  const firstName = expert?.firstName?.trim() || "your local";
  const fullName = `${expert?.firstName ?? ""} ${expert?.lastName ?? ""}`.trim();
  const title = isExpert ? `${area}, the way ${firstName} walks it` : `Become ${area}'s lead expert`;
  const profileHref = (expert ? earnerProfilePath(expert as any) : null) ?? "/experts";
  const desc = (expert?.bio ?? "").toString().trim();
  const image = (isExpert ? expert?.profileImageUrl || photo : photo) ?? null;
  const showImage = Boolean(image) && !imgFailed;
  // Below 1024 an expert's photo stands alone and the words sit in a container under it, as one
  // card. From 1024 up nothing changes: white text over the photo.
  const split = isExpert && showImage;

  return (
    <article
      className={`group relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[8px] ${
        split
          ? "bg-white text-[color:var(--earn-navy)] min-[1024px]:min-h-[220px] min-[1024px]:justify-end min-[1024px]:bg-[#1E3A5F] min-[1024px]:p-5 min-[1024px]:text-white"
          : "min-h-[280px] justify-end p-5 text-white min-[1024px]:min-h-[220px]"
      } ${BENTO_SHADOW_CLASSNAME}`}
      style={split ? undefined : { background: NAVY }}
      data-anchor-split={split ? "true" : undefined}
      data-testid="bento-anchor"
      data-anchor-kind={isExpert ? "expert" : "recruit"}
      data-photo={showImage ? "photo" : "fallback"}
      data-photo-url={image ?? ""}
      data-title={title}
    >
      {showImage ? (
        <div
          className={split ? "relative h-[220px] w-full shrink-0 overflow-hidden min-[1024px]:absolute min-[1024px]:inset-0 min-[1024px]:h-auto" : "absolute inset-0"}
          data-testid="bento-anchor-photo"
        >
          <img src={image ?? undefined} alt="" aria-hidden onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none" loading="lazy" />
          {/* Light bottom gradient only: readable white text, no dark shade over the photo. */}
          <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/70 via-black/35 to-transparent${split ? " hidden min-[1024px]:block" : ""}`} />
        </div>
      ) : null}
      {isExpert ? (
        <Link
          href={profileHref}
          aria-label={title}
          className="absolute inset-0 z-[1] rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
          data-testid="bento-anchor-link"
        />
      ) : null}
      <div className={`relative z-10 min-w-0${isExpert ? " pointer-events-none" : ""}${split ? " p-5 min-[1024px]:p-0" : ""}`} data-testid="bento-anchor-body">
        <div
          className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
            split
              ? "text-[color:var(--earn-muted)] min-[1024px]:text-white min-[1024px]:[text-shadow:0_1px_2px_rgba(0,0,0,0.55)]"
              : "text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]"
          }`}
        >
          {isExpert ? "NEIGHBORHOOD LEAD \u00B7 LOCAL EXPERT" : "NEIGHBORHOOD LEAD"}
        </div>
        <h4
          className={`mt-1 line-clamp-3 text-[24px] font-semibold leading-[1.1] min-[1024px]:text-[28px] ${
            split
              ? "text-[color:var(--earn-navy)] min-[1024px]:text-white min-[1024px]:[text-shadow:0_1px_3px_rgba(0,0,0,0.45)]"
              : "text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.45)]"
          }`}
          style={split ? { fontFamily: FRAUNCES } : { fontFamily: FRAUNCES, color: "#ffffff" }}
        >
          {title}
        </h4>
        {desc ? <p className={`mt-2 line-clamp-2 max-w-[44ch] text-[13px] leading-snug ${split ? "text-[#4A5460] min-[1024px]:text-white/85" : "text-white/85"}`}>{desc}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {isExpert ? (
            <Link
              href={`${profileHref}${EXPERT_OFFERINGS_HASH}`}
              className="pointer-events-auto inline-flex min-h-[44px] items-center rounded-lg px-4 text-[13px] font-bold text-white min-[1024px]:min-h-[36px]"
              style={{ background: "var(--coral-fill)" }}
              data-testid="bento-anchor-hire"
            >
              {expertHireLabel(expert)}
            </Link>
          ) : (
            <Link
              href={RECRUIT_HREF}
              className="inline-flex h-7 items-center rounded-[4px] px-4 text-[13px] font-bold text-white"
              style={{ background: "#E05A4E" }}
              data-testid="bento-anchor-apply"
            >
              Apply
            </Link>
          )}
        </div>
        {coverCredit && showImage ? (
          <div className="mt-2 text-[10px] leading-snug text-white/80 [&_a]:text-white/80 [&_a]:underline">
            {coverCredit.creditPrefix}
            <a href={coverCredit.authorUrl} target="_blank" rel="noopener noreferrer">
              {coverCredit.creditAuthor}
            </a>
            {coverCredit.creditSeparator}
            {coverCredit.creditLicence ? (
              <a href={coverCredit.licenceUrl} target="_blank" rel="noopener noreferrer">
                {coverCredit.creditLicence}
              </a>
            ) : null}
            {coverCredit.creditSuffix}
          </div>
        ) : creditGem && showImage ? (
          <div
            className={`pointer-events-auto mt-2 text-[10px] leading-snug [&_a]:underline ${
              split
                ? "text-[color:var(--earn-muted)] [&_a]:text-[color:var(--earn-muted)] [&_p]:text-[color:var(--earn-muted)] min-[1024px]:text-white/80 min-[1024px]:[&_a]:text-white/80 min-[1024px]:[&_p]:text-white/80"
                : "text-white/80 [&_p]:text-white/80 [&_a]:text-white/80"
            }`}
          >
            <GemImageCredit gem={creditGem} photoUrl={image} />
          </div>
        ) : null}
        {fullName ? <span className="sr-only">{fullName}</span> : null}
      </div>
    </article>
  );
}
