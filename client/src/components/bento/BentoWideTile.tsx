import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONO } from "@/components/events/MonthGrid";
import { bentoFallbackTint } from "@/lib/bento-photos";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { BENTO_BADGE_CLASSNAME } from "./BentoTile";
import { BENTO_ACTION_BLOCK_CLASSNAME } from "./BentoCardActions";

/**
 * The wide tile (2x1 beside the anchor, 4x1 as a closing row).
 *
 * Default: photo left 42% at desktop, text stack centered, the shared action block. `tall` (F1)
 * stacks at every width for the two-row W beside a small area's anchor. `full` (F5) gives the 4x1
 * a half-width photo and a larger title.
 */
export function BentoWideTile({
  title,
  imageUrl,
  eyebrow = null,
  badge,
  meta,
  hook = null,
  note = null,
  referencePhoto = false,
  featured = false,
  price,
  actions,
  kind = "package",
  tintIndex = 0,
  tall = false,
  full = false,
  onOpen,
}: {
  title: string;
  imageUrl: string | null;
  /** Optional theme label above the title; nothing is derived when the item has none. */
  eyebrow?: string | null;
  badge: string;
  meta?: ReactNode;
  hook?: string | null;
  note?: string | null;
  referencePhoto?: boolean;
  featured?: boolean;
  price?: string | null;
  actions?: ReactNode;
  kind?: string;
  tintIndex?: number;
  /** F1: the W stretched to two rows in a small area — stacked at every width. */
  tall?: boolean;
  /** F5: the 4x1 closing tile. */
  full?: boolean;
  /** The tile body opens detail. */
  onOpen?: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(imageUrl) && !imgFailed;

  const photoClass = tall
    ? "relative min-h-0 w-full flex-1 overflow-hidden"
    : cn(
        "relative w-full shrink-0 overflow-hidden",
        hasPhoto ? "h-[168px]" : "h-[96px]",
        "min-[1024px]:h-auto",
        full && hasPhoto ? "min-[1024px]:w-1/2" : "min-[1024px]:w-[42%]",
      );

  const textClass = tall
    ? "flex min-w-0 shrink-0 flex-col gap-1.5 p-4"
    : cn(
        "flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 py-2.5 min-[1024px]:gap-1.5 min-[1024px]:p-4",
        full && "min-[1024px]:px-8",
      );

  const actionClass = tall
    ? cn("mt-2 w-full shrink-0", BENTO_ACTION_BLOCK_CLASSNAME)
    : cn("mt-1 w-full min-[1024px]:mt-2 min-[1024px]:max-w-[264px] shrink-0", BENTO_ACTION_BLOCK_CLASSNAME);

  return (
    <article
      className={cn(
        "flex h-full min-h-[180px] w-full min-w-0 overflow-hidden rounded-[14px] border bg-white transition-shadow hover:shadow-[0_2px_10px_rgba(31,39,51,0.06)]",
        tall ? "flex-col" : "flex-col min-[1024px]:flex-row",
      )}
      style={{ borderColor: "var(--earn-border)" }}
      data-testid="bento-wide-tile"
      data-tile-kind={kind}
      data-bento-full={full ? "true" : undefined}
      data-bento-tall={tall ? "true" : undefined}
      data-photo={hasPhoto ? "photo" : "fallback"}
      data-photo-url={imageUrl ?? ""}
      data-title={title}
    >
      <div className={photoClass} style={hasPhoto ? undefined : { background: bentoFallbackTint(kind, tintIndex) }}>
        {hasPhoto ? (
          <img src={imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : null}
        <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
          {badge}
        </span>
        {referencePhoto ? <ReferencePhotoChip className="bottom-2.5 left-2.5" testId={`bento-reference-photo-${title}`} /> : null}
        {featured ? (
          <span className="absolute right-2.5 top-2.5 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">Featured</span>
        ) : null}
        {price ? (
          <span
            className="absolute bottom-2.5 right-2.5 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {price}
          </span>
        ) : null}
      </div>
      <div className={textClass}>
        {eyebrow ? (
          <div className="text-[10px] font-medium uppercase tracking-[0.1em]" style={{ color: "var(--coral-text)", fontFamily: MONO }}>
            {eyebrow}
          </div>
        ) : null}
        <h4
          className={cn(
            "line-clamp-2 shrink-0 break-words text-[14.5px] font-semibold leading-[1.25] min-[1024px]:text-[17px]",
            full && "min-[1024px]:text-[20px]",
          )}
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
        {hook ? <p data-testid="bento-hook" className="line-clamp-2 shrink-0 text-[12.5px] leading-[1.35] text-[color:var(--earn-ink)]">{hook}</p> : null}
        {meta ? <div className="shrink-0">{meta}</div> : null}
        {actions ? <div className={actionClass}>{actions}</div> : null}
        {note ? <p className="mt-1 shrink-0 text-[10.5px] leading-snug text-[var(--earn-muted)]">{note}</p> : null}
      </div>
    </article>
  );
}
