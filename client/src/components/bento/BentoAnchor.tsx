import { useState } from "react";
import { Link } from "wouter";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath } from "@/lib/earner-address";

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
}: {
  area: string;
  expert?: AnchorExpert | null;
  /** The (already page-deduped) photo this anchor may show, or null for the navy fallback. */
  photo?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isExpert = Boolean(expert);
  const firstName = expert?.firstName?.trim() || "your local";
  const fullName = `${expert?.firstName ?? ""} ${expert?.lastName ?? ""}`.trim();
  const title = isExpert ? `${area}, the way ${firstName} walks it` : `Become ${area}'s lead expert`;
  const desc = (expert?.bio ?? "").toString().trim();
  const image = (isExpert ? expert?.profileImageUrl || photo : photo) ?? null;
  const showImage = Boolean(image) && !imgFailed;

  return (
    <article
      className="relative flex h-full min-h-[220px] w-full min-w-0 flex-col justify-end overflow-hidden rounded-[16px] p-5 text-white"
      style={{ background: NAVY }}
      data-testid="bento-anchor"
      data-anchor-kind={isExpert ? "expert" : "recruit"}
      data-photo={showImage ? "photo" : "fallback"}
      data-photo-url={image ?? ""}
      data-title={title}
    >
      {showImage ? (
        <>
          <img src={image ?? undefined} alt="" aria-hidden onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
          {/* Light bottom gradient only: readable white text, no dark shade over the photo. */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
        </>
      ) : null}
      <div className="relative z-10 min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/85">
          {isExpert ? "NEIGHBORHOOD LEAD \u00B7 LOCAL EXPERT" : "NEIGHBORHOOD LEAD"}
        </div>
        <h4 className="mt-1 line-clamp-3 text-[26px] font-semibold leading-tight text-white" style={{ fontFamily: FRAUNCES, color: "#ffffff" }}>
          {title}
        </h4>
        {desc ? <p className="mt-2 line-clamp-2 max-w-[44ch] text-[13px] leading-snug text-white/85">{desc}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {isExpert ? (
            <>
              <Link
                href={earnerProfilePath(expert as any) ?? "/experts"}
                className="rounded-md px-3.5 py-2 text-[12px] font-bold text-white"
                style={{ background: "var(--earn-coral-ink)" }}
              >
                Plan with {firstName}
              </Link>
              <Link
                href={earnerProfilePath(expert as any) ?? "/experts"}
                className="rounded-md border border-white/50 px-3.5 py-2 text-[12px] font-semibold text-white"
              >
                View profile
              </Link>
            </>
          ) : (
            <Link
              href={RECRUIT_HREF}
              className="rounded-md px-4 py-2 text-[12px] font-bold text-white"
              style={{ background: "var(--earn-coral-ink)" }}
              data-testid="bento-anchor-apply"
            >
              Apply
            </Link>
          )}
        </div>
        {fullName ? <span className="sr-only">{fullName}</span> : null}
      </div>
    </article>
  );
}
