import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONO } from "@/components/events/MonthGrid";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { BENTO_TILE_ACTION_BLOCK_CLASSNAME } from "./BentoCardActions";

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
  /** The stored photo credit drawn over the photo's lower edge. */
  credit?: ReactNode;
  /** The shared three-slot CardActions row: Add · Book/Get tickets · Details. */
  actions?: ReactNode;
}

/** One badge style for every bento tile (on the photo). */
export const BENTO_BADGE_CLASSNAME =
  "absolute left-2.5 top-2.5 rounded-md bg-white px-2 py-1 text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-[color:var(--earn-ink)]";

/** G3f: the same badge in the body of a photo-less tile, not absolutely positioned. */
export const BENTO_BADGE_BODY_CLASSNAME =
  "self-start rounded-md bg-white px-2 py-1 text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-[color:var(--earn-ink)]";

const SHADOW =
  "shadow-[0_1px_2px_rgba(31,39,51,0.04),0_4px_14px_rgba(31,39,51,0.05)] transition-shadow hover:shadow-[0_2px_4px_rgba(31,39,51,0.06),0_10px_24px_rgba(31,39,51,0.10)]";

/** G5: the one soft shadow (and its deeper hover) shared by S, W/F and the anchor. */
export const BENTO_SHADOW_CLASSNAME = SHADOW;

/**
 * One 1x1 tile: photo (or a warm text-led body when there is none), title, hook, one meta line,
 * then the shared action row. The grid's rows grow with the content (A7); nothing is clipped away.
 */
export function BentoTile({ view, onOpen }: { view: TileView; onOpen?: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(view.imageUrl) && !imgFailed;
  return (
    <article
      className={cn(
        "group relative flex h-full min-h-[200px] min-w-0 flex-col overflow-hidden rounded-[8px]",
        hasPhoto ? "bg-white" : "bg-[#F4F1E9]",
        SHADOW,
      )}
      data-testid={`bento-tile-${view.kind}`}
      data-tile-kind={view.kind}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={view.imageUrl ?? ""}
      data-title={view.title}
    >
      {hasPhoto ? (
        <div className="relative h-[148px] w-full shrink-0 overflow-hidden">
          <img
            src={view.imageUrl!}
            alt=""
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none"
            loading="lazy"
          />
          {view.chip ? (
            <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
              {view.chip}
            </span>
          ) : null}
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
          {view.credit ? (
            <div className={cn("absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 via-black/35 to-transparent px-3 pb-2 pt-6 text-[10px] leading-snug text-white/80 [&_a]:text-white/80 [&_a]:underline [&_p]:m-0 [&_p]:text-white/80", view.price && "pr-16")}>
              {view.credit}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={cn("flex min-w-0 flex-1 flex-col p-5", hasPhoto ? "gap-1" : "gap-2")}>
        {!hasPhoto && view.price ? (
          <span
            className="absolute right-3 top-3 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {view.price}
          </span>
        ) : null}
        {!hasPhoto && view.chip ? (
          <span className={BENTO_BADGE_BODY_CLASSNAME} style={{ fontFamily: MONO }}>
            {view.chip}
          </span>
        ) : null}
        {!hasPhoto && view.featured ? (
          <span className="self-start rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">Featured</span>
        ) : null}
        <button
          type="button"
          onClick={onOpen}
          className="line-clamp-2 shrink-0 break-words text-left text-[20px] font-semibold leading-[1.15] text-[color:var(--earn-navy)]"
          style={{ fontFamily: FRAUNCES }}
        >
          {view.title}
        </button>
        {view.hook ? (
          <p
            data-testid="bento-hook"
            className="line-clamp-2 shrink-0 text-[14px] leading-[1.4] text-[#4A5460]"
          >
            {view.hook}
          </p>
        ) : null}
        {view.meta ? <div className="shrink-0">{view.meta}</div> : null}
        {view.actions ? <div className={BENTO_TILE_ACTION_BLOCK_CLASSNAME}>{view.actions}</div> : null}
        {view.note ? <p className="mt-1 shrink-0 text-[10.5px] leading-snug text-[var(--earn-muted)]">{view.note}</p> : null}
      </div>
    </article>
  );
}
