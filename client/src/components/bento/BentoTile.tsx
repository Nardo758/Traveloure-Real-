import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONO } from "@/components/events/MonthGrid";
import { bentoFallbackTint } from "@/lib/bento-photos";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { BENTO_ACTION_BLOCK_CLASSNAME } from "./BentoCardActions";

export interface TileView {
  kind: string;
  title: string;
  imageUrl: string | null;
  chip: string;
  price: string | null;
  /** One meta line: already formatted by `BentoMeta` (may carry a linked source). */
  meta?: ReactNode;
  /** A2: the one-line hook. */
  hook?: string | null;
  /** A5: the partner-commission note under the action block. */
  note?: string | null;
  /** A5: the tier-1 reference-photo chip (ledger 2026-09-01-photo-tiers). */
  referencePhoto?: boolean;
  /** A5: the service's Featured badge. */
  featured?: boolean;
  /** The fallback tint's rotation index (item 12). */
  tintIndex?: number;
  /** The shared three-slot CardActions row: Add · Book/Get tickets · Details. */
  actions?: ReactNode;
}

/** One badge style for every bento tile. */
export const BENTO_BADGE_CLASSNAME =
  "absolute left-2.5 top-2.5 rounded-md bg-white px-2 py-1 text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-[color:var(--earn-ink)]";

/**
 * One 1x1 tile: photo (or tint) with its badge and marks, title, one hook, one meta line, then the
 * shared action block. The grid's rows grow with the content (A7); nothing is clipped away.
 */
export function BentoTile({ view, onOpen }: { view: TileView; onOpen?: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(view.imageUrl) && !imgFailed;
  return (
    <article
      className="flex h-full min-h-[200px] min-w-0 flex-col overflow-hidden rounded-[14px] border bg-white transition-shadow hover:shadow-[0_2px_10px_rgba(31,39,51,0.06)]"
      style={{ borderColor: "var(--earn-border)" }}
      data-testid={`bento-tile-${view.kind}`}
      data-tile-kind={view.kind}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={view.imageUrl ?? ""}
      data-title={view.title}
    >
      <div
        className={cn("relative w-full shrink-0 overflow-hidden", hasPhoto ? "h-[168px]" : "h-[96px]", "min-[1024px]:h-[120px]")}
        style={hasPhoto ? undefined : { background: bentoFallbackTint(view.kind, view.tintIndex ?? 0) }}
      >
        {hasPhoto ? (
          <img src={view.imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : null}
        <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
          {view.chip}
        </span>
        {view.referencePhoto ? <ReferencePhotoChip className="bottom-2.5 left-2.5" testId={`bento-reference-photo-${view.title}`} /> : null}
        {view.featured ? (
          <span className="absolute right-2.5 top-2.5 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">Featured</span>
        ) : null}
        {view.price ? (
          <span
            className="absolute bottom-2.5 right-2.5 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {view.price}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-2.5">
        <button
          type="button"
          onClick={onOpen}
          className="line-clamp-2 shrink-0 break-words text-left text-[14.5px] font-semibold leading-[1.25] text-[color:var(--earn-navy)]"
        >
          {view.title}
        </button>
        {view.hook ? <p data-testid="bento-hook" className="line-clamp-1 shrink-0 text-[12.5px] leading-[1.35] text-[color:var(--earn-ink)]">{view.hook}</p> : null}
        {view.meta ? <div className="shrink-0">{view.meta}</div> : null}
        {view.actions ? <div className={cn("mt-auto shrink-0 pt-1", BENTO_ACTION_BLOCK_CLASSNAME)}>{view.actions}</div> : null}
        {view.note ? <p className="mt-1 shrink-0 text-[10.5px] leading-snug text-[var(--earn-muted)]">{view.note}</p> : null}
      </div>
    </article>
  );
}
