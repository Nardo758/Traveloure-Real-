import { useState } from "react";
import { Link } from "wouter";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath } from "@/lib/earner-address";
import { GemImageCredit, servicePriceDisplay } from "@/components/city-feed-card";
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
 * With an expert: the full-bleed photo and WHITE text over a LIGHT bottom gradient only.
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
  const expertPrice = servicePriceDisplay(expert?.price);
  const planLabel = `Plan with ${firstName}${expertPrice ? `, from ${expertPrice}` : ""}`;
  const desc = (expert?.bio ?? "").toString().trim();
  const image = (isExpert ? expert?.profileImageUrl || photo : photo) ?? null;
  const showImage = Boolean(image) && !imgFailed;

  return (
    <article
      className={`group relative flex h-full min-h-[280px] w-full min-w-0 flex-col justify-end overflow-hidden rounded-[14px] p-5 text-white min-[1024px]:min-h-[220px] ${BENTO_SHADOW_CLASSNAME}`}
      style={{ background: NAVY }}
      data-testid="bento-anchor"
      data-anchor-kind={isExpert ? "expert" : "recruit"}
      data-photo={showImage ? "photo" : "fallback"}
      data-photo-url={image ?? ""}
      data-title={title}
    >
      {showImage ? (
        <>
          <img src={image ?? undefined} alt="" aria-hidden onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none" loading="lazy" />
          {/* Light bottom gradient only: readable white text, no dark shade over the photo. */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/70 via-black/35 to-transparent" />
        </>
      ) : null}
      <div className="relative z-10 min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]">
          {isExpert ? "NEIGHBORHOOD LEAD \u00B7 LOCAL EXPERT" : "NEIGHBORHOOD LEAD"}
        </div>
        <h4 className="mt-1 line-clamp-3 text-[24px] font-semibold leading-[1.1] text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.45)] min-[1024px]:text-[28px]" style={{ fontFamily: FRAUNCES, color: "#ffffff" }}>
          {title}
        </h4>
        {desc ? <p className="mt-2 line-clamp-2 max-w-[44ch] text-[13px] leading-snug text-white/85">{desc}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {isExpert ? (
            <>
              <Link
                href={earnerProfilePath(expert as any) ?? "/experts"}
                className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-[13px] font-bold text-white min-[1024px]:min-h-[36px]"
                style={{ background: "var(--coral-fill)" }}
              >
                {planLabel}
              </Link>
              <Link
                href={earnerProfilePath(expert as any) ?? "/experts"}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-white/50 px-4 text-[13px] font-semibold text-white min-[1024px]:min-h-[36px]"
              >
                View profile
              </Link>
            </>
          ) : (
            <Link
              href={RECRUIT_HREF}
              className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-[13px] font-bold text-white min-[1024px]:min-h-[36px]"
              style={{ background: "var(--coral-fill)" }}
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
          <div className="mt-2 text-[10px] leading-snug text-white/80 [&_p]:text-white/80 [&_a]:text-white/80 [&_a]:underline">
            <GemImageCredit gem={creditGem} photoUrl={image} />
          </div>
        ) : null}
        {fullName ? <span className="sr-only">{fullName}</span> : null}
      </div>
    </article>
  );
}
