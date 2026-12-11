import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath, EXPERT_OFFERINGS_HASH } from "@/lib/earner-address";
import { expertHireLabel } from "@/lib/ask-expert-copy";
import { BENTO_SHADOW_CLASSNAME } from "./BentoTile";

/**
 * The compact expert card: what an expert draws in any slot that is not the section's anchor.
 *
 * Portrait (or the plain beige disc), name, one tagline, the rating line when it is review-backed,
 * and one "Hire {first name}". The whole card
 * is one stretched link to the expert's page; Hire is a second link layered above it (a sibling,
 * never nested) that opens the same page at Offerings. An expert is a person, not a place, so this
 * card never carries Add to plan, Book or Details.
 */
export function BentoExpertTile({
  expert,
  tagline = null,
  meta = null,
}: {
  expert: any;
  tagline?: string | null;
  /** The review-backed rating line, when the expert has reviews (already formatted by `BentoMeta`). */
  meta?: ReactNode;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const name = [expert?.firstName, expert?.lastName].filter(Boolean).join(" ").trim() || String(expert?.name ?? "").trim();
  const portrait = typeof expert?.profileImageUrl === "string" && expert.profileImageUrl.trim() ? expert.profileImageUrl.trim() : null;
  const showPortrait = Boolean(portrait) && !imgFailed;
  const profileHref = earnerProfilePath(expert) ?? "/experts";
  const line = String(tagline ?? "").trim();

  return (
    <article
      className={cn(
        "group relative flex h-full min-h-[200px] min-w-0 flex-col gap-2 overflow-hidden rounded-[8px] bg-[#F4F1E9] p-5",
        BENTO_SHADOW_CLASSNAME,
      )}
      data-testid="bento-tile-expert"
      data-tile-kind="expert"
      data-photo={showPortrait ? "photo" : "fallback"}
      data-title={name}
    >
      <Link
        href={profileHref}
        aria-label={name || undefined}
        className="absolute inset-0 z-[1] rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[color:var(--earn-navy)]"
        data-testid="bento-expert-link"
      />
      {showPortrait ? (
        <img
          src={portrait ?? undefined}
          alt=""
          aria-hidden
          onError={() => setImgFailed(true)}
          className="h-14 w-14 shrink-0 rounded-full object-cover"
          loading="lazy"
          data-testid="bento-expert-portrait"
        />
      ) : (
        <span aria-hidden className="h-14 w-14 shrink-0 rounded-full bg-[#ECE8E1]" data-testid="bento-expert-disc" />
      )}
      {name ? (
        <h4
          className="line-clamp-2 shrink-0 break-words text-[20px] font-semibold leading-[1.15] text-[color:var(--earn-navy)]"
          style={{ fontFamily: FRAUNCES }}
        >
          {name}
        </h4>
      ) : null}
      {line ? (
        <p data-testid="bento-hook" className="line-clamp-2 shrink-0 text-[14px] leading-[1.4] text-[#4A5460]">
          {line}
        </p>
      ) : null}
      {meta ? <div className="shrink-0">{meta}</div> : null}
      <div className="relative z-10 mt-auto flex pt-1.5 pointer-events-none">
        <Link
          href={`${profileHref}${EXPERT_OFFERINGS_HASH}`}
          className="pointer-events-auto inline-flex h-11 items-center justify-center whitespace-nowrap rounded-[4px] px-4 text-[13px] font-semibold leading-none text-white min-[1024px]:h-7"
          style={{ background: "var(--coral-fill)" }}
          data-testid="bento-expert-hire"
        >
          {expertHireLabel(expert)}
        </Link>
      </div>
    </article>
  );
}
