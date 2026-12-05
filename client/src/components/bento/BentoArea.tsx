import type { CSSProperties, ReactNode } from "react";
import { BentoSection } from "./BentoSection";
import { BentoAnchor } from "./BentoAnchor";
import { BentoTile, type TileView } from "./BentoTile";
import { BentoWideTile } from "./BentoWideTile";
import { BentoPanel } from "./BentoPanel";
import type { BentoPlacement } from "@/lib/bento-spans";
import { bentoDateLabel, bentoDisplayTitle, bentoPhotoUrl, bentoPriceLabel } from "@/lib/bento-photos";

function joinMeta(parts: unknown[]): string {
  return parts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" \u00B7 ");
}

/** Renders explicit layoutBento placements. No span maths here. */
export function BentoArea({
  area,
  slug,
  title,
  count,
  placements,
  actionsFor,
  photoFor,
  seeAllHref,
  onSeeAll,
  onOpen,
}: {
  area: string;
  slug?: string;
  title: string;
  count: number;
  placements: BentoPlacement[];
  actionsFor: (item: any, kind: string) => ReactNode;
  /** Page-level photo answer (already deduped across every area). Absent ⇒ the item's own photo. */
  photoFor?: (item: any) => string | null;
  seeAllHref?: string;
  onSeeAll?: () => void;
  /** The tile body opens the same detail sheet the Details action opens (item 28). */
  onOpen?: (item: any) => void;
}) {
  const photoOf = (item: any) => (photoFor ? photoFor(item) : bentoPhotoUrl(item));

  // The anchor is the section's cover. An expert with no portrait of their own borrows the first
  // tile's photo — and that tile drops to the tinted fallback, so the photo still appears ONCE.
  const anchorPlacement = placements.find((p) => p.container === "A");
  const anchorIsExpert = anchorPlacement
    ? anchorPlacement.item?.kind === "expert" || anchorPlacement.item?.kind === "lead-expert"
    : false;
  const anchorOwnPhoto = anchorPlacement
    ? anchorIsExpert
      ? (anchorPlacement.item?.data as any)?.profileImageUrl || photoOf(anchorPlacement.item)
      : photoOf(anchorPlacement.item)
    : null;
  let anchorPhoto: string | null = anchorOwnPhoto;
  let photoDonor: any = null;
  if (anchorPlacement && anchorIsExpert && !anchorOwnPhoto) {
    const donor = placements.find((p) => p.container !== "A" && photoOf(p.item));
    if (donor) {
      anchorPhoto = photoOf(donor.item);
      photoDonor = donor.item;
    }
  }

  // Item 12: every photo-less S/W/F tile advances the tint rotation, in render order.
  let fallbackSeen = 0;

  return (
    <BentoSection area={area} slug={slug} count={count} title={title} seeAllHref={seeAllHref} onSeeAll={onSeeAll}>
      {placements.map((p, index) => {
        const d: any = p.item?.data ?? {};
        const kind: string = p.item?.kind ?? "gem";
        // Never drop a placement: a missing title falls back to the item's own label, so the grid
        // has no hole where a tile should be.
        const titleText = bentoDisplayTitle(p.item);
        // A tile that LENT its photo to the cover keeps no photo of its own.
        const imageUrl = p.item === photoDonor ? null : photoOf(p.item);
        const actions = actionsFor(p.item, kind);
        const style = {
          "--bento-col": String(p.col),
          "--bento-row": String(p.row),
          "--bento-col-span": String(p.colSpan),
          "--bento-row-span": String(p.rowSpan),
        } as CSSProperties;
        const key = `${kind}-${p.item?.id ?? index}-${p.container}-${index}`;
        // Diagnostic only: the tile's OWN photo, before the page-level dedupe. The capture audit
        // reads it to tell "no photo in the source" apart from "same photo already shown".
        const ownPhoto = bentoPhotoUrl(p.item) ?? "";
        const donatedPhoto = p.item === photoDonor ? "true" : undefined;
        const tintIndex = p.container !== "A" && !imageUrl ? fallbackSeen++ : undefined;

        if (p.container === "A") {
          const isExpert = kind === "expert" || kind === "lead-expert";
          return (
            <div key={key} className="bento-cell" style={style} data-bento-container="A" data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
              <BentoAnchor area={area} expert={isExpert ? d : null} photo={anchorPhoto} />
            </div>
          );
        }

        const isEvent = kind === "event";
        const badge = isEvent ? "EVENT" : kind === "package" ? "READY-MADE" : d.category ? String(d.category).toUpperCase() : "DO";
        const categoryShown = Boolean(d.category) && badge === String(d.category).toUpperCase();
        const eventMeta = joinMeta([bentoDateLabel(d.date ?? d.firstDate), d.venueName]);
        const wideMeta = isEvent
          ? eventMeta
          : kind === "package"
            ? `Built by @${d.handle || "local"} \u00B7 ${d.nights ?? 1} nights in ${area}`
            : joinMeta([d.duration, categoryShown ? null : d.category, d.location]);
        const sMeta = isEvent ? eventMeta : joinMeta([d.duration, categoryShown ? null : d.category]);
        const price = bentoPriceLabel(d.price);

        if (p.container === "W" || p.container === "F") {
          return (
            <div key={key} className="bento-cell" style={style} data-bento-container={p.container} data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
              <BentoWideTile
                title={titleText}
                imageUrl={imageUrl}
                badge={badge}
                kind={kind}
                meta={wideMeta}
                price={price}
                tintIndex={tintIndex}
                actions={actions}
                onOpen={onOpen ? () => onOpen(p.item) : undefined}
              />
            </div>
          );
        }

        if (p.container === "P") {
          return (
            <div key={key} className="bento-cell" style={style} data-bento-container="P" data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
              <BentoPanel title={titleText} line={d.description || ""} />
            </div>
          );
        }

        // S container: the default 1x1 tile.
        const view: TileView = {
          kind,
          title: titleText,
          imageUrl,
          chip: badge,
          price,
          meta: sMeta,
          tintIndex,
          primaryLabel: "",
          actions,
        };
        return (
          <div key={key} className="bento-cell" style={style} data-bento-container="S" data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
            <BentoTile view={view} onOpen={onOpen ? () => onOpen(p.item) : undefined} />
          </div>
        );
      })}
    </BentoSection>
  );
}
