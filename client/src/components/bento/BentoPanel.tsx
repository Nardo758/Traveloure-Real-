import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";

/** Concierge add-on panel, only when feed-composition emits it. */
export function BentoPanel({ title, line }: { title: string; line: string }) {
  return (
    <article className="flex min-h-[260px] flex-col rounded-xl border p-4" style={{ borderColor: "var(--earn-border)", background: "var(--earn-teal-wash)" }} data-testid="bento-panel">
      <div className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--earn-coral-ink)" }}>CONCIERGE</div>
      <h4 className="mt-1 text-[20px] font-semibold leading-tight" style={{ fontFamily: FRAUNCES, color: "var(--earn-navy)" }}>{title}</h4>
      <p className="mt-1 line-clamp-2 text-[12px] text-[var(--earn-muted)]">{line}</p>
      <button type="button" className="mt-auto w-fit rounded-md px-4 py-2 text-[12px] font-bold text-white" style={{ background: "var(--earn-coral-ink)" }}>
        Optimize
      </button>
    </article>
  );
}
