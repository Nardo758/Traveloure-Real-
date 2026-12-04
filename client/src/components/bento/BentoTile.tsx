import { useState, type ReactNode } from "react";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";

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
  /** The shared three-slot CardActions row: Add · Book/Get tickets · Details. */
  actions?: ReactNode;
}

const NAVY = "#1E3A5F";

/**
 * One 1x1 tile (batch 4). The grid sets the height (`h-full`); the photo is cropped to fit and
 * the body is clipped. A tile with no photo renders the NAVY FALLBACK carrying its title — never
 * a grey box, and never the title twice.
 */
export function BentoTile({ view, onOpen }: { view: TileView; onOpen?: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(view.imageUrl) && !imgFailed;
  return (
    <article
      className="flex h-full min-h-[200px] min-w-0 flex-col overflow-hidden rounded-xl border bg-white"
      style={{ borderColor: "var(--earn-border)" }}
      data-testid={`bento-tile-${view.kind}`}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={view.imageUrl ?? ""}
      data-title={view.title}
    >
      <div
        className="relative h-[132px] w-full shrink-0 overflow-hidden min-[1024px]:h-[46%] min-[1024px]:min-h-[92px]"
        style={hasPhoto ? undefined : { background: NAVY }}
      >
        {hasPhoto ? (
          <img src={view.imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full items-end p-2.5">
            <button
              type="button"
              onClick={onOpen}
              className="line-clamp-2 text-left text-[13px] font-semibold leading-tight text-white"
              style={{ fontFamily: FRAUNCES }}
            >
              {view.title}
            </button>
          </div>
        )}
        <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
          {view.chip}
        </span>
        {view.price ? (
          <span className="absolute bottom-2 right-2 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-neutral-900">{view.price}</span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden p-3">
        {hasPhoto ? (
          <button type="button" onClick={onOpen} className="truncate text-left text-[14px] font-semibold text-[var(--earn-navy)]">
            {view.title}
          </button>
        ) : null}
        {view.meta ? <p className="truncate text-[11.5px] text-[var(--earn-muted)]">{view.meta}</p> : null}
        {view.actions ? (
          <div className="mt-auto grid grid-cols-2 gap-1.5 pt-2 [&>*:last-child]:col-span-2 [&>*:last-child]:w-full [&>button]:w-full [&>a]:w-full">
            {view.actions}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function BentoNeutral({ chip }: { chip: string }): ReactNode {
  return (
    <div className="relative h-[132px] w-full bg-neutral-100">
      <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
        {chip}
      </span>
    </div>
  );
}
