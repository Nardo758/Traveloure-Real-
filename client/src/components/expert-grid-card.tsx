import { Link } from "wouter";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BENTO_ACTION_ADD } from "@/components/bento/BentoCardActions";
import { BENTO_SHADOW_CLASSNAME } from "@/components/bento/BentoTile";
import { cn } from "@/lib/utils";

/** The experts-directory card: one stretched profile link, one Hire action above it. */
export function ExpertGridCard({ expert }: { expert: any }) {
  const first = String(expert?.firstName ?? "").trim();
  const fullName = `${first} ${String(expert?.lastName ?? "").trim()}`.trim() || "Local Expert";
  const initials = ((first[0] ?? "") + (String(expert?.lastName ?? "").trim()[0] ?? "")).toUpperCase() || "LE";
  const city = String(expert?.expertForm?.city ?? expert?.expertForm?.destinations?.[0] ?? "").split(",")[0].trim();
  const languages = Array.isArray(expert?.expertForm?.languages) ? expert.expertForm.languages.filter(Boolean) : [];
  const rating = typeof expert?.expertRating === "number" ? expert.expertRating : null;
  const reviews = Number(expert?.expertReviewCount ?? 0);
  const showRating = rating !== null && reviews >= 5;
  const meta = [city, languages.join(", ")].filter(Boolean).join(" \u00B7 ");

  return (
    <article
      className={cn(
        "relative flex min-w-0 flex-col rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-4",
        "focus-within:ring-2 focus-within:ring-[var(--earn-teal)] focus-within:ring-offset-2",
        BENTO_SHADOW_CLASSNAME,
      )}
      data-testid={`card-expert-${expert.id}`}
    >
      <Avatar className="h-12 w-12">
        <AvatarImage src={expert?.profileImageUrl || undefined} alt="" />
        <AvatarFallback className="bg-[var(--earn-chip)] text-[13px] font-semibold text-[color:var(--earn-navy)]">
          {initials}
        </AvatarFallback>
      </Avatar>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--earn-teal-ink)]">
        LOCAL EXPERT
      </p>
      <h3 className="mt-1 truncate text-[17px] font-semibold text-[color:var(--earn-navy)]">
        <Link
          href={`/experts/${encodeURIComponent(String(expert.id))}`}
          className="outline-none after:absolute after:inset-0 after:content-['']"
        >
          {fullName}
        </Link>
      </h3>
      <p className="mt-1 line-clamp-2 text-[13px] text-[color:var(--earn-muted)]">
        Plans your trip with you, start to finish.
      </p>
      {meta ? <p className="mt-2 truncate text-[13px] text-[color:var(--earn-muted)]">{meta}</p> : null}
      {showRating ? (
        <p className="mt-2 text-[13px] tabular-nums text-[color:var(--earn-ink)]" data-testid={`text-expert-rating-${expert.id}`}>
          {rating.toFixed(1)} ({reviews})
        </p>
      ) : null}
      <Link
        href={`/experts/${encodeURIComponent(String(expert.id))}#hire`}
        className={cn(BENTO_ACTION_ADD, "relative z-10 mt-auto flex h-11 w-full items-center justify-center min-[1024px]:h-9")}
        onClick={(e) => e.stopPropagation()}
        data-testid={`button-hire-${expert.id}`}
      >
        Hire {first}
      </Link>
    </article>
  );
}
