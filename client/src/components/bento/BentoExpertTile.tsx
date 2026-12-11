import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath, EXPERT_OFFERINGS_HASH } from "@/lib/earner-address";
import { expertHireLabel } from "@/lib/ask-expert-copy";
import { BENTO_SHADOW_CLASSNAME } from "./BentoTile";

/**
 * The slim expert row: what an expert draws in any slot that is not the section's lead tile.
 *
 * One row sized to its content: a small portrait (or the plain beige disc), the name, one tagline,
 * the rating line when it is review-backed, and a TEXT link "Hire {first name}" - never a filled
 * button, so a section shows one solid Hire button only (the lead's). The whole row is one
 * stretched link to the expert's page; Hire is a second link layered above it (a sibling, never
 * nested) that opens the same page at Offerings. An expert is a person, not a place, so this row
 * never carries Add to plan, Book or Details.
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
        "group relative flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-[8px] bg-[#F4F1E9] px-4 py-3",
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
          className="h-11 w-11 shrink-0 rounded-full object-cover"
          loading="lazy"
          data-testid="bento-expert-portrait"
        />
      ) : (
        <span aria-hidden className="h-11 w-11 shrink-0 rounded-full bg-[#ECE8E1]" data-testid="bento-expert-disc" />
      )}
      <div className="min-w-0 flex-1">
        {name ? (
          <h4 className="truncate text-[17px] font-semibold leading-[1.2] text-[color:var(--earn-navy)]" style={{ fontFamily: FRAUNCES }}>
            {name}
          </h4>
        ) : null}
        {line ? (
          <p data-testid="bento-hook" className="line-clamp-2 text-[13px] leading-[1.35] text-[#4A5460] min-[1024px]:line-clamp-1">
            {line}
          </p>
        ) : null}
        {meta ? <div className="mt-0.5">{meta}</div> : null}
      </div>
      <Link
        href={`${profileHref}${EXPERT_OFFERINGS_HASH}`}
        className="relative z-10 inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap text-[13px] font-semibold text-[color:var(--coral-text)] underline-offset-2 hover:underline min-[1024px]:min-h-0"
        data-testid="bento-expert-hire"
      >
        {expertHireLabel(expert)}
      </Link>
    </article>
  );
}
