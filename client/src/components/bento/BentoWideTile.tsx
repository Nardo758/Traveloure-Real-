import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONO } from "@/components/events/MonthGrid";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { BENTO_BADGE_CLASSNAME, BENTO_BADGE_BODY_CLASSNAME, BENTO_SHADOW_CLASSNAME } from "./BentoTile";

/**
 * The wide tile (2x1 beside the anchor, 4x1 as a closing row).
 *
 * Default: photo left 42% at desktop, text stack centered, the shared action row. `tall` (F1)
 * stacks at every width for the two-row W beside a small area's anchor. `full` (F5/G7) gives the
 * 4x1 a 60% photo and a larger serif title. No photo ⇒ a warm text-led body and no photo column.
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
        "h-[168px]",
        "min-[1024px]:h-auto",
        full && hasPhoto ? "min-[1024px]:w-[60%]" : "min-[1024px]:w-[42%]",
      );

  const textClass = hasPhoto
    ? tall
      ? "flex min-w-0 flex-1 flex-col gap-1.5 p-4"
      : cn(
          "flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 py-2.5 min-[1024px]:gap-1.5 min-[1024px]:p-4",
          full && "gap-2 min-[1024px]:px-8 min-[1024px]:py-7",
        )
    : "flex min-w-0 flex-1 flex-col gap-2 px-6 py-[22px]";

  const actionClass = hasPhoto
    ? "mt-2 flex w-full shrink-0 gap-1 min-[1024px]:max-w-[264px]"
    : "mt-auto flex w-full shrink-0 gap-1 min-[1024px]:max-w-[264px]";

  return (
    <article
      className={cn(
        "group relative flex h-full min-h-[180px] w-full min-w-0 overflow-hidden rounded-[14px] border",
        hasPhoto ? "bg-white" : "bg-[#F4F1E9]",
        BENTO_SHADOW_CLASSNAME,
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
      {hasPhoto ? (
        <div className={photoClass}>
          <img
            src={imageUrl!}
            alt=""
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none"
            loading="lazy"
          />
          {badge ? (
            <span className={BENTO_BADGE_CLASSNAME} style={{ fontFamily: MONO }}>
              {badge}
            </span>
          ) : null}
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
      ) : null}
      <div className={textClass}>
        {!hasPhoto && price ? (
          <span
            className="absolute right-3 top-3 rounded-lg bg-white px-2 py-1 text-[12px] font-semibold leading-none text-[color:var(--earn-ink)]"
            style={{ fontFamily: MONO }}
          >
            {price}
          </span>
        ) : null}
        {!hasPhoto && badge ? (
          <span className={BENTO_BADGE_BODY_CLASSNAME} style={{ fontFamily: MONO }}>
            {badge}
          </span>
        ) : null}
        {!hasPhoto && featured ? (
          <span className="self-start rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">Featured</span>
        ) : null}
        {eyebrow ? (
          <div className="text-[10px] font-medium uppercase tracking-[0.1em]" style={{ color: "var(--coral-text)", fontFamily: MONO }}>
            {eyebrow}
          </div>
        ) : null}
        <h4
          className={cn(
            "line-clamp-2 shrink-0 break-words font-semibold",
            hasPhoto
              ? full
                ? "text-[14.5px] leading-[1.25] min-[1024px]:text-[24px] min-[1024px]:leading-[1.15]"
                : "text-[14.5px] leading-[1.25] min-[1024px]:text-[17px]"
              : "text-[24px] leading-[1.15]",
          )}
          style={{ color: "var(--earn-navy)", ...(full || !hasPhoto ? { fontFamily: FRAUNCES } : {}) }}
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
        {hook ? (
          <p
            data-testid="bento-hook"
            className={cn(
              "shrink-0 text-[#4A5460]",
              hasPhoto
                ? cn("line-clamp-2 text-[12.5px] leading-[1.35]", full && "min-[1024px]:text-[14px]")
                : "line-clamp-3 text-[14px] leading-[1.4] max-w-[380px]",
            )}
          >
            {hook}
          </p>
        ) : null}
        {meta ? <div className="shrink-0">{meta}</div> : null}
        {actions ? <div className={actionClass}>{actions}</div> : null}
        {note ? <p className="mt-1 shrink-0 text-[10.5px] leading-snug text-[var(--earn-muted)]">{note}</p> : null}
      </div>
    </article>
  );
}
