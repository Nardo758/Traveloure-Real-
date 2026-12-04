import type { ReactNode } from "react";
import { BentoSection } from "./BentoSection";
import { BentoAnchor } from "./BentoAnchor";
import { BentoTile, type TileView } from "./BentoTile";
import { BentoWideTile } from "./BentoWideTile";
import { BentoPanel } from "./BentoPanel";
import type { BentoPlacement } from "@/lib/bento-spans";

/** Renders explicit layoutBento placements. No span maths here. */
export function BentoArea({
  area,
  title,
  count,
  placements,
  actionsFor,
  seeAllHref,
  onSeeAll,
}: {
  area: string;
  title: string;
  count: number;
  placements: BentoPlacement[];
  actionsFor: (item: any, kind: string) => ReactNode;
  seeAllHref?: string;
  onSeeAll?: () => void;
}) {
  return (
    <BentoSection area={area} count={count} title={title} seeAllHref={seeAllHref} onSeeAll={onSeeAll}>
      {placements.map((p) => {
        const d: any = p.item?.data ?? {};
        const kind: string = p.item?.kind ?? "gem";
        const titleText = d.placeName || d.title || d.name || d.serviceName || "";
        if (!titleText && p.container !== "A") return null;
        const actions = actionsFor(p.item, kind);
        const style = {
          gridColumn: `${p.col} / span ${p.colSpan}`,
          gridRow: `${p.row} / span ${p.rowSpan}`,
        };
        if (p.container === "A") {
          const isExpert = kind === "expert" || kind === "lead-expert";
          return (
            <div key={`${kind}-${p.item?.id}-A`} style={style}>
              <BentoAnchor
                area={area}
                expert={isExpert ? d : null}
                packageItem={d}
                recruit={!isExpert}
                recruitPhoto={d.imageUrl || d.imagePath || null}
              />
            </div>
          );
        }
        if (p.container === "W" || p.container === "F") {
          return (
            <div key={`${kind}-${p.item?.id}-${p.container}`} style={style}>
              <BentoWideTile
                title={titleText}
                imageUrl={d.imageUrl || d.imagePath || null}
                eyebrow={kind === "event" ? "EVENT" : d.occasion || d.category || "READY-MADE"}
                meta={kind === "event" ? d.date || d.venueName || "" : `Built by @${d.handle || "local"} · ${d.nights ?? 1} nights in ${area}`}
                price={d.price ? String(d.price) : null}
                actions={actions}
                feature={p.container === "F"}
              />
            </div>
          );
        }
        if (p.container === "P") {
          return (
            <div key={`${kind}-${p.item?.id}-P`} style={style}>
              <BentoPanel title={titleText} line={d.description || ""} />
            </div>
          );
        }
        // S container: the default 1x1 tile.
        const view: TileView = {
          kind,
          title: titleText,
          imageUrl: d.imageUrl || d.imagePath || null,
          chip: kind === "event" ? "EVENT" : d.category ? String(d.category).toUpperCase() : "DO",
          price: d.price ? String(d.price) : null,
          meta: kind === "event" ? d.date || d.venueName || "" : d.duration || d.area || "",
          primaryLabel: "",
          actions,
        };
        return (
          <div key={`${kind}-${p.item?.id}-S`} style={style}>
            <BentoTile view={view} />
          </div>
        );
      })}
    </BentoSection>
  );
}
