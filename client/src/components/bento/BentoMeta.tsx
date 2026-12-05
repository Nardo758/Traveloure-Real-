import type { BentoMetaPart } from "@/lib/bento-front";

/** The tile's ONE meta line: muted, truncated, with a linked source only where the source has an href. */
export function BentoMeta({ parts }: { parts: BentoMetaPart[] }) {
  if (parts.length === 0) return null;
  return (
    <div className="truncate text-[11.5px] text-[var(--earn-muted)]" data-testid="bento-meta">
      {parts.map((part, i) => (
        <span key={`${part.text}-${i}`}>
          {i > 0 ? " \u00B7 " : null}
          {part.href ? (
            <a href={part.href} className="hover:underline" onClick={(e) => e.stopPropagation()}>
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
