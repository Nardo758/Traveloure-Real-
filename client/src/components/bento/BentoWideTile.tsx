import type { ReactNode } from "react";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";

/** The 2x1 ready-made slot: photo left, text right. */
export function BentoWideTile({
  title,
  imageUrl,
  eyebrow,
  meta,
  price,
  onGet,
  actions,
  feature = false,
}: {
  title: string;
  imageUrl: string | null;
  eyebrow: string;
  meta: string;
  price?: string | null;
  onGet?: () => void;
  actions?: ReactNode;
  feature?: boolean;
}) {
  return (
    <article className={`${feature ? "col-span-4" : "col-span-2"} flex min-h-[220px] overflow-hidden rounded-xl border bg-white`} style={{ borderColor: "var(--earn-border)" }} data-testid="bento-wide-tile">
      <div className="relative w-1/2 shrink-0 bg-neutral-100">
        {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
        <span className="absolute left-2 top-2 rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-800">
          READY-MADE
        </span>
        {price ? <span className="absolute bottom-2 right-2 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-neutral-900">{price}</span> : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <div className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--earn-coral-ink)" }}>{eyebrow}</div>
        <h4 className="line-clamp-2 text-[20px] font-semibold leading-tight" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>{title}</h4>
        <p className="line-clamp-1 text-[11.5px] text-[var(--earn-muted)]">{meta}</p>
        {actions ? <div className="mt-auto flex flex-wrap gap-1.5">{actions}</div> : null}
      </div>
    </article>
  );
}
