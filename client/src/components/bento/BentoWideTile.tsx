import { useState, type ReactNode } from "react";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";

const NAVY = "#1E3A5F";

/**
 * The photo-left wide tile (2x1 beside the anchor, 4x1 as a closing row) (batch 4).
 * One badge only, and the badge is the item's own kind — an event never says READY-MADE.
 * No photo: the whole tile is the navy fallback, carrying the title.
 */
export function BentoWideTile({
  title,
  imageUrl,
  badge,
  meta,
  price,
  actions,
  kind = "package",
}: {
  title: string;
  imageUrl: string | null;
  /** The one kind label: EVENT, READY-MADE, or the item's category. */
  badge: string;
  meta: string;
  price?: string | null;
  actions?: ReactNode;
  kind?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto = Boolean(imageUrl) && !imgFailed;

  if (!hasPhoto) {
    return (
      <article
        className="flex h-full min-h-[180px] w-full min-w-0 flex-col gap-1 overflow-hidden rounded-xl border p-4 text-white"
        style={{ borderColor: "var(--earn-border)", background: NAVY }}
        data-testid="bento-wide-tile"
        data-tile-kind={kind}
        data-photo="fallback"
        data-photo-url={imageUrl ?? ""}
        data-title={title}
      >
        <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/85">{badge}</div>
        <h4 className="line-clamp-2 break-words text-[20px] font-semibold leading-tight text-white" style={{ fontFamily: FRAUNCES, color: "#ffffff" }}>
          {title}
        </h4>
        {meta ? <p className="line-clamp-1 text-[11.5px] text-white/75">{meta}</p> : null}
        {actions ? <div className="mt-auto grid grid-cols-2 gap-1.5 [&>*:last-child]:col-span-2 [&>*:last-child]:w-full [&>button]:w-full [&>a]:w-full">{actions}</div> : null}
      </article>
    );
  }

  return (
    <article
      className="flex h-full min-h-[180px] w-full min-w-0 overflow-hidden rounded-xl border bg-white"
      style={{ borderColor: "var(--earn-border)" }}
      data-testid="bento-wide-tile"
      data-tile-kind={kind}
      data-photo="photo"
      data-photo-url={imageUrl ?? ""}
      data-title={title}
    >
      <div className="relative w-1/2 shrink-0 overflow-hidden bg-neutral-100">
        <img src={imageUrl!} alt="" onError={() => setImgFailed(true)} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
          {badge}
        </span>
        {price ? (
          <span className="absolute bottom-2 right-2 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-neutral-900">{price}</span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden p-4">
        <h4 className="line-clamp-2 break-words text-[20px] font-semibold leading-tight" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>
          {title}
        </h4>
        {meta ? <p className="line-clamp-1 text-[11.5px] text-[var(--earn-muted)]">{meta}</p> : null}
        {actions ? <div className="mt-auto grid grid-cols-2 gap-1.5 [&>*:last-child]:col-span-2 [&>*:last-child]:w-full [&>button]:w-full [&>a]:w-full">{actions}</div> : null}
      </div>
    </article>
  );
}
