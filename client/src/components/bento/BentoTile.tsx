import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONO } from "@/components/events/MonthGrid";
import { bentoFallbackTint } from "@/lib/bento-photos";

export interface TileView {
  kind: string;
  title: string;
  imageUrl: string | null;
  chip: string;
  price: string | null;
  meta: string;
  primaryLabel: string;
  onPrimary?: () => void;
  onAdd?: () => void;
  partner?: string | null;
  /** The fallback tint's rotation index (item 12): each photo-less tile advances it by one. */
  tintIndex?: number;
  /** The shared three-slot CardActions row: Add · Book/Get tickets · Details. */
  actions?: ReactNode;
}

/** One badge style for every bento tile (item 13). */
export const BENTO_BADGE_CLASSNAME =
  "absolute left-2.5 top-2.5 rounded-md bg-white px-2 py-1 text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-[color:var(--earn-ink)]";

/**
 * One 1x1 tile. The grid sets the height (`h-full`); the photo is cropped to fit and the body is
 * clipped. A tile with no photo takes a kind-keyed tint (item 11), never a flat navy band — the
 * title always lives in the body.
 */
export function BentoTile({ view, onOpen }: { view: TileView; onOpen?: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(view.imageUrl) && !imgFailed;
  return (
    <article
      className="flex h-full min-h-[200px] min-w-0 flex-col overflow-hidden rounded-[14px] border bg-white transition-shadow hover:shadow-[0_2px_10px_rgba(31,39,51,0.06)]"
      style={{ borderColor: "var(--earn-border)" }}
      data-testid={`bento-tile-${view.kind}`}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={view.imageUrl ?? ""}
      data-title={view.title}
    >
      <div
        className="relative h-[168px] w-full shrink-0 overflow-hidden min-[1024px]:h-[132px]"
        style={hasPhoto ? undefined : { background: bentoFallbackTint(view.kind, view.tintIndex ?? 0) }}
      >
        {hasPhoto ? (
          <img src={view.imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : null}
        <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
          {view.chip}
        </span>
        {view.price ? (
          <span
            className="absolute bottom-2.5 right-2.5 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {view.price}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden px-3 py-2.5">
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "break-words text-left text-[14.5px] font-semibold leading-[1.25] text-[color:var(--earn-navy)]",
            view.meta ? "line-clamp-1" : "line-clamp-2",
          )}
        >
          {view.title}
        </button>
        {view.meta ? <p className="truncate text-[11.5px] text-[var(--earn-muted)]">{view.meta}</p> : null}
        {view.actions ? (
          <div className="mt-auto grid grid-cols-2 gap-x-1.5 gap-y-0.5 pt-1.5 [&>*:last-child]:col-span-2 [&>*:last-child]:w-full [&>button]:w-full [&>a]:w-full">
            {view.actions}
          </div>
        ) : null}
      </div>
    </article>
  );
}
