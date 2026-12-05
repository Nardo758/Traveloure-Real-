import { useState, type ReactNode } from "react";
import { MONO } from "@/components/events/MonthGrid";
import { bentoFallbackTint } from "@/lib/bento-photos";
import { BENTO_BADGE_CLASSNAME } from "./BentoTile";

/**
 * The photo-left wide tile (2x1 beside the anchor, 4x1 as a closing row).
 * One badge only, and the badge is the item's own kind — an event never says READY-MADE.
 * Below 1024px the tile stacks (photo on top); no photo takes a kind-keyed tint (item 11).
 */
export function BentoWideTile({
  title,
  imageUrl,
  eyebrow = null,
  badge,
  meta,
  price,
  actions,
  kind = "package",
  tintIndex = 0,
  onOpen,
}: {
  title: string;
  imageUrl: string | null;
  /** Optional theme label above the title (item 10). Nothing is derived when the item has none. */
  eyebrow?: string | null;
  /** The one kind label: EVENT, READY-MADE, or the item's category. */
  badge: string;
  meta: string;
  price?: string | null;
  actions?: ReactNode;
  kind?: string;
  /** The fallback tint's rotation index (item 12). */
  tintIndex?: number;
  /** The tile body opens detail (item 28). */
  onOpen?: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(imageUrl) && !imgFailed;

  return (
    <article
      className="flex h-full min-h-[180px] w-full min-w-0 flex-col overflow-hidden rounded-[14px] border bg-white transition-shadow hover:shadow-[0_2px_10px_rgba(31,39,51,0.06)] min-[1024px]:flex-row"
      style={{ borderColor: "var(--earn-border)" }}
      data-testid="bento-wide-tile"
      data-tile-kind={kind}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={imageUrl ?? ""}
      data-title={title}
    >
      <div
        className="relative h-[168px] w-full shrink-0 overflow-hidden min-[1024px]:h-auto min-[1024px]:w-[42%]"
        style={hasPhoto ? undefined : { background: bentoFallbackTint(kind, tintIndex) }}
      >
        {hasPhoto ? (
          <img src={imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : null}
        <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
          {badge}
        </span>
        {price ? (
          <span
            className="absolute bottom-2.5 right-2.5 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {price}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden p-4">
        {eyebrow ? (
          <div className="text-[10px] font-medium uppercase tracking-[0.1em]" style={{ color: "var(--coral-text)", fontFamily: MONO }}>
            {eyebrow}
          </div>
        ) : null}
        <h4
          className="line-clamp-2 break-words text-[17px] font-semibold leading-[1.25]"
          style={{ color: "var(--earn-navy)" }}
          onClick={onOpen}
          role={onOpen ? "button" : undefined}
          tabIndex={onOpen ? 0 : undefined}
          onKeyDown={
            onOpen
              ? (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen();
                  }
                }
              : undefined
          }
        >
          {title}
        </h4>
        {meta ? <p className="line-clamp-1 text-[11.5px] text-[var(--earn-muted)]">{meta}</p> : null}
        {actions ? (
          <div className="mt-2 grid grid-cols-2 gap-x-1.5 gap-y-0.5 [&>*:last-child]:col-span-2 min-[1024px]:flex min-[1024px]:flex-wrap min-[1024px]:items-center min-[1024px]:gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </article>
  );
}
