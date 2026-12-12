import type { BentoMetaPart } from "@/lib/bento-front";
import { MONO } from "@/components/events/MonthGrid";

/** G6: the tile's ONE meta line — the same content and honest-omit rule, in the monospace. */
export function BentoMeta({ parts, testId = "bento-meta" }: { parts: BentoMetaPart[]; testId?: string }) {
  if (parts.length === 0) return null;
  return (
    <div
      className="truncate shrink-0 text-[10.5px] font-medium tracking-[0.06em] text-[color:var(--earn-muted)]"
      style={{ fontFamily: MONO }}
      data-testid={testId}
    >
      {parts.map((part, i) => (
        <span key={`${part.text}-${i}`}>
          {i > 0 ? " \u00B7 " : null}
          {part.href ? (
            <a href={part.href} className={part.underline ? "underline underline-offset-2" : "hover:underline"} onClick={(e) => e.stopPropagation()}>
              {part.text}
            </a>
          ) : (
            part.text
          )}
        </span>
      ))}
    </div>
  );
}
