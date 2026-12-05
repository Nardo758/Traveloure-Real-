import type { ReactNode } from "react";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { MONO } from "@/components/events/MonthGrid";

/** One neighbourhood section of the city bento. */
export function BentoSection({
  area,
  slug,
  count,
  title,
  seeAllHref,
  onSeeAll,
  children,
}: {
  area: string;
  /** The area slug: the section's scroll target (`#bento-nb-{slug}`) for the chip row above. */
  slug?: string;
  count: number;
  /** The area's existing one-line description, rendered as the serif title. */
  title: string;
  seeAllHref?: string;
  onSeeAll?: () => void;
  children: ReactNode;
}) {
  const seeAll = (className: string) => (
    <a
      href={seeAllHref ?? "#"}
      onClick={(e) => {
        if (!onSeeAll) return;
        e.preventDefault();
        onSeeAll();
      }}
      className={className}
      style={{ color: "var(--coral-text)" }}
    >
      See all in {area} {"\u2192"}
    </a>
  );

  return (
    <section
      id={slug ? `bento-nb-${slug}` : undefined}
      className="scroll-mt-24"
      data-testid={`bento-section-${area.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
    >
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--coral-text)", fontFamily: MONO }}>
              {area.toUpperCase()} {"\u00B7"} {count}
            </div>
            {seeAll("whitespace-nowrap text-[13px] font-semibold hover:underline sm:hidden")}
          </div>
          <h3 className="mt-1 line-clamp-2 break-words text-[22px] font-semibold leading-[1.15] sm:line-clamp-1 sm:text-[24px]" style={{ color: "var(--earn-navy)", fontFamily: FRAUNCES }}>
            {title}
          </h3>
        </div>
        {seeAll("hidden whitespace-nowrap text-[13px] font-semibold hover:underline sm:inline sm:shrink-0")}
      </div>
      {/* The grid owns the geometry: 4 equal columns and a fixed auto-row at desktop; one column
          (anchor first, full width) below it. Every child carries its layoutBento placement. */}
      <div data-testid="bento-grid" className="bento-grid">
        {children}
      </div>
    </section>
  );
}
