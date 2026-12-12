import type { CSSProperties, ReactNode } from "react";
import { BentoSection } from "./BentoSection";
import { BentoAnchor } from "./BentoAnchor";
import { BentoExpertTile } from "./BentoExpertTile";
import { BentoTile, type TileView } from "./BentoTile";
import { BentoWideTile } from "./BentoWideTile";
import { BentoMeta } from "./BentoMeta";
import { BentoPhotoCredit } from "./BentoPhotoCredit";
import { compactCredit } from "@/lib/gem-photo-credit";
import type { BentoPlacement } from "@/lib/bento-spans";
import { bentoDisplayTitle, bentoPhotoUrl } from "@/lib/bento-photos";
import { bentoBadgeIsGeneric, bentoFront } from "@/lib/bento-front";
import { useBookingActionsShown } from "@/lib/signup-mode";
import { recruitAnchorCover, type RecruitAnchorCover } from "@/lib/recruit-anchor-covers";

/** Renders explicit layoutBento placements. No span maths here. */
export function BentoArea({
  area,
  slug,
  title,
  count,
  placements,
  actionsFor,
  signalFor,
  photoFor,
  city,
  cityTimeZone,
  areaCovers,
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
  /** An extra line under a tile's meta (an event's Interested control). Null draws nothing. */
  signalFor?: (item: any, kind: string) => ReactNode;
  /** Page-level photo answer (already deduped across every area). Absent ⇒ the item's own photo. */
  photoFor?: (item: any) => string | null;
  /** The feed's city, for an event date that must use the event city's own zone. */
  city?: string;
  cityTimeZone?: string | null;
  areaCovers?: Record<string, RecruitAnchorCover> | null;
  seeAllHref?: string;
  onSeeAll?: () => void;
  /** The tile body opens the same Details view the Details action opens. */
  onOpen?: (item: any) => void;
}) {
  const photoOf = (item: any) => (photoFor ? photoFor(item) : bentoPhotoUrl(item));
  const purchasesAllowed = useBookingActionsShown();

  // The anchor is the section's cover. An expert with no portrait of their own borrows the first
  // tile's photo — and that tile drops to the tinted fallback, so the photo still appears ONCE.
  const anchorPlacement = placements.find((p) => p.container === "A");
  const anchorIsExpert = anchorPlacement
    ? anchorPlacement.item?.kind === "expert" || anchorPlacement.item?.kind === "lead-expert"
    : false;
  const anchorCover = anchorPlacement && !anchorIsExpert
    ? (slug ? areaCovers?.[slug] ?? recruitAnchorCover(slug) : null)
    : null;
  const anchorOwnPhoto = anchorPlacement
    ? anchorIsExpert
      ? (anchorPlacement.item?.data as any)?.profileImageUrl || photoOf(anchorPlacement.item)
      : anchorCover?.url ?? null
    : null;
  let anchorPhoto: string | null = anchorOwnPhoto;
  let photoDonor: any = null;
  if (anchorPlacement && anchorIsExpert && !anchorOwnPhoto) {
    // An expert with no portrait borrows ONE content photo and that donor tile drops its photo.
    // A recruit ad never borrows a place's photo; it uses its own area cover or the navy fallback.
    const donors = placements.filter((p) => p.container !== "A" && photoOf(p.item));
    const donor = donors.find((p) => p.item?.kind === "loose-gem" || p.item?.kind === "gem") ?? donors[0];
    if (donor) {
      anchorPhoto = photoOf(donor.item);
      photoDonor = donor.item;
    }
  }

  // A6: the gem whose stored photo the anchor shows — its credit is the anchor's last line. A
  // gradient anchor (the Pontocho recruit, P5-6a) has no photo, so it carries no credit.
  const anchorItem = anchorPlacement?.item ?? null;
  const creditGem = !anchorPhoto || anchorCover
    ? null
    : anchorItem && (anchorItem.kind === "loose-gem" || anchorItem.kind === "gem")
      ? anchorItem.data
      : photoDonor && (photoDonor.kind === "loose-gem" || photoDonor.kind === "gem")
        ? photoDonor.data
        : null;

  // Item 12's tint rotation is gone (G3): a photo-less tile is a warm, text-led card.
  return (
    <BentoSection area={area} slug={slug} count={placements.filter((p) => p.container !== "A" && p.item?.kind !== "expert" && p.item?.kind !== "lead-expert").length} title={title} seeAllHref={seeAllHref} onSeeAll={onSeeAll}>
      {placements.map((p, index) => {
        const d: any = p.item?.data ?? {};
        const kind: string = p.item?.kind ?? "gem";
        if (p.container === "A") {
          const style = {
            "--bento-col": String(p.col),
            "--bento-row": String(p.row),
            "--bento-col-span": String(p.colSpan),
            "--bento-row-span": String(p.rowSpan),
          } as CSSProperties;
          const key = `anchor-${index}`;
          const ownPhoto = bentoPhotoUrl(p.item) ?? "";
          const donatedPhoto = photoDonor && p.item === photoDonor ? "true" : undefined;
          const isExpert = kind === "expert" || kind === "lead-expert";
          return (
            <div key={key} className="bento-cell" style={style} data-bento-container="A" data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
              <BentoAnchor area={area} expert={isExpert ? d : null} photo={anchorPhoto} creditGem={creditGem} coverCredit={anchorCover} />
            </div>
          );
        }
        // Never drop a placement: a missing title falls back to the item's own label, so the grid
        // has no hole where a tile should be.
        const titleText = bentoDisplayTitle(p.item);
        // An expert outside the anchor is the compact expert card in every slot: one Hire, no
        // Add to plan, Book or Details, and no place tile.
        if (kind === "expert" || kind === "lead-expert") {
          if (p.container === "P") return null;
          const expertStyle = {
            "--bento-col": String(p.col),
            "--bento-row": String(p.row),
            "--bento-col-span": String(p.colSpan),
            "--bento-row-span": String(p.rowSpan),
          } as CSSProperties;
          const expertFront = bentoFront(p.item, { shownPhotoUrl: null, purchasesAllowed, city, timeZone: cityTimeZone });
          return (
            <div key={`${kind}-${p.item?.id ?? index}-${p.container}-${index}`} className="bento-cell" style={expertStyle} data-bento-container={p.container}>
              <BentoExpertTile expert={d} tagline={expertFront.hook} meta={expertFront.meta.length > 0 ? <BentoMeta parts={expertFront.meta} /> : undefined} />
            </div>
          );
        }
        // A tile that LENT its photo to the cover keeps no photo of its own.
        const imageUrl = p.item === photoDonor ? null : photoOf(p.item);
        const rawCredit = typeof d.imageCredit === "string" ? d.imageCredit : null;
        const isFever = String(d.provider ?? "").toLowerCase() === "fever" || Boolean(d.bookingToken);
        const credit = imageUrl
          ? isFever
            ? <span>Image: Fever</span>
            : compactCredit(rawCredit)
              ? <BentoPhotoCredit raw={rawCredit} id={d.id ?? p.item?.id ?? null} />
              : undefined
          : undefined;
        const actions = actionsFor(p.item, kind);
        const front = bentoFront(p.item, { shownPhotoUrl: imageUrl, purchasesAllowed, city, timeZone: cityTimeZone });
        // An event a local expert shared carries their credit on its own line under the meta line (E125), and the
        // Interested signal sits under both. Any one of the three is enough to draw the block; none leaves it out.
        const metaLine = front.meta.length > 0 ? <BentoMeta parts={front.meta} /> : undefined;
        const sharedByLine = front.sharedBy ? <BentoMeta parts={[front.sharedBy]} testId="bento-shared-by" /> : null;
        const signal = signalFor ? signalFor(p.item, kind) : null;
        const meta =
          metaLine || sharedByLine || signal ? (
            <>
              {metaLine}
              {sharedByLine}
              {signal}
            </>
          ) : undefined;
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
        const donatedPhoto = photoDonor && p.item === photoDonor ? "true" : undefined;
        // G2: the generic Do/DO badge is not drawn; every specific badge (Eat, Stay, Photo spot,
        // EVENT, READY-MADE) still is.
        const badge = bentoBadgeIsGeneric(front.badge) ? "" : front.badge;

        if (p.container === "W" || p.container === "F") {
          return (
            <div key={key} className="bento-cell" style={style} data-bento-container={p.container} data-photo-own={ownPhoto} data-photo-donor={donatedPhoto}>
              <BentoWideTile
                title={titleText}
                imageUrl={imageUrl}
                badge={badge}
                kind={kind}
                meta={meta}
                hook={front.hook}
                note={front.commissionNote}
                referencePhoto={front.referencePhoto}
                featured={front.featured}
                price={front.price}
                credit={credit}
                tall={p.rowSpan === 2}
                full={p.container === "F"}
                actions={actions}
                onOpen={onOpen ? () => onOpen(p.item) : undefined}
              />
            </div>
          );
        }

        if (p.container === "P") return null;

        // S container: the default 1x1 tile.
        const view: TileView = {
          kind,
          title: titleText,
          imageUrl,
          chip: badge,
          price: front.price,
          meta,
          hook: front.hook,
          note: front.commissionNote,
          referencePhoto: front.referencePhoto,
          featured: front.featured,
          credit,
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
