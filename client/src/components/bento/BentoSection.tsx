import type { ReactNode } from "react";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { MONO } from "@/components/events/MonthGrid";

/** One neighbourhood section of the city bento. */
export function BentoSection({
  area,
  count,
  title,
  seeAllHref,
  onSeeAll,
  children,
}: {
  area: string;
  count: number;
  /** The area's existing one-line description, rendered as the serif title. */
  title: string;
  seeAllHref?: string;
  onSeeAll?: () => void;
  children: ReactNode;
}) {
  return (
    <section data-testid={`bento-section-${area.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--earn-coral-ink)", fontFamily: MONO }}>
            {area.toUpperCase()} · {count}
          </div>
          <h3 className="mt-0.5 text-[22px] font-semibold leading-tight" style={{ color: "var(--earn-navy)", fontFamily: FRAUNCES }}>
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
          className="shrink-0 whitespace-nowrap text-[12px] font-semibold hover:underline"
          style={{ color: "var(--earn-coral-ink)" }}
        >
          See all in {area} →
        </a>
      </div>
      <div data-testid="bento-grid" className="grid grid-flow-row-dense grid-cols-1 gap-4 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-4">
        {children}
      </div>
    </section>
  );
}
