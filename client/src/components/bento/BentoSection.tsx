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
  return (
    <section
      id={slug ? `bento-nb-${slug}` : undefined}
      className="scroll-mt-24"
      data-testid={`bento-section-${area.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
    >
      <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--earn-coral-ink)", fontFamily: MONO }}>
            {area.toUpperCase()} {"\u00B7"} {count}
          </div>
          <h3 className="mt-0.5 break-words text-[22px] font-semibold leading-tight" style={{ color: "var(--earn-navy)", fontFamily: FRAUNCES }}>
            {title}
          </h3>
        </div>
        <a
          href={seeAllHref ?? "#"}
          onClick={(e) => {
            if (!onSeeAll) return;
            e.preventDefault();
            onSeeAll();
          }}
          className="whitespace-nowrap text-[12px] font-semibold hover:underline sm:shrink-0"
          style={{ color: "var(--earn-coral-ink)" }}
        >
          See all in {area} {"\u2192"}
        </a>
      </div>
      {/* The grid owns the geometry: 4 equal columns and a fixed auto-row at desktop; one column
          (anchor first, full width) below it. Every child carries its layoutBento placement. */}
      <div data-testid="bento-grid" className="bento-grid">
        {children}
      </div>
    </section>
  );
}
