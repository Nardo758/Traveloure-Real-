import type { ReactNode } from "react";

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
}

/** One 1x1 tile: 40%-ish photo, chip, price, one-line title, one meta, two solid buttons. */
export function BentoTile({ view, onOpen }: { view: TileView; onOpen?: () => void }) {
  return (
    <article className="flex h-full min-h-[260px] min-w-0 flex-col overflow-hidden rounded-xl border bg-white" style={{ borderColor: "var(--earn-border)" }} data-testid={`bento-tile-${view.kind}`}>
      <button type="button" onClick={onOpen} className="relative block h-[150px] w-full overflow-hidden bg-neutral-100 text-left">
        {view.imageUrl ? <img src={view.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
        <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
          {view.chip}
        </span>
        {view.price ? (
          <span className="absolute bottom-2 right-2 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-neutral-900">{view.price}</span>
        ) : null}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <button type="button" onClick={onOpen} className="truncate text-left text-[14px] font-semibold text-[var(--earn-navy)]">
          {view.title}
        </button>
        {view.meta ? <p className="truncate text-[11.5px] text-[var(--earn-muted)]">{view.meta}</p> : null}
        <div className="mt-auto grid grid-cols-2 gap-1.5 pt-2">
          <button
            type="button"
            onClick={view.onPrimary}
            className="w-full rounded-md px-2 py-2 text-[11.5px] font-semibold text-white"
            style={{ background: "var(--earn-teal-ink)" }}
          >
            {view.primaryLabel}
          </button>
          <button
            type="button"
            onClick={view.onAdd}
            className="w-full rounded-md px-2 py-2 text-[11.5px] font-semibold text-white"
            style={{ background: "var(--earn-navy)" }}
          >
            Add to plan
          </button>
        </div>
      </div>
    </article>
  );
}

export function BentoNeutral({ chip }: { chip: string }): ReactNode {
  return (
    <div className="relative h-[150px] w-full bg-neutral-100">
      <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
        {chip}
      </span>
    </div>
  );
}
