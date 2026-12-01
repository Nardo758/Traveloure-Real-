/**
 * /t/:slug — the Ready Made Trip's PUBLIC PREVIEW (Slice B1 — work plan L3-1 + L3-14; ledger
 * `2026-10-05-rmt-public-preview`). The page a Story link sticker, a bio link or a shared message
 * opens: cover, title, days, the expert and their local-verified stamp, the price the buyer pays and
 * ONE sample day. The rest of the plan stays behind "Get this trip", which opens the store page where
 * the purchase lives (`/ready-made/:id` — one buy flow, never a second).
 *
 * Every figure is the server's (`GET /api/ready-made/preview/:slug`): the price line is the purchase's
 * own total, the sample day is an outline (stop count and areas — CP-1 PR 2), and an absent fact draws
 * nothing (§13) — no price ⇒ no price line, no known area ⇒ the count alone, no verified neighbourhood ⇒ no
 * stamp. A retitled listing's old slug is replaced in the address bar by the canonical one.
 */
import { useEffect } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { TraveloureLogo } from "@/components/ui/traveloure-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { outlineDayLine, type ReadyMadePreview } from "@shared/ready-made-preview";
import { BadgeCheck, CalendarDays, LockKeyhole, MapPin } from "lucide-react";
import { TITLE_FONT } from "@/lib/title-font";

const FRAUNCES = { fontFamily: TITLE_FONT } as const;

export function ReadyMadePreviewView({ preview }: { preview: ReadyMadePreview }) {
  const day = preview.sampleDay;
  return (
    <main className="mx-auto max-w-[760px] px-4 pb-16" data-testid="rm-preview">
      <section className="overflow-hidden rounded-2xl border border-[var(--earn-border)] bg-[var(--earn-card)]">
        {preview.heroImageUrl ? (
          <figure className="relative">
            <img src={preview.heroImageUrl} alt="" className="h-[260px] w-full object-cover sm:h-[340px]" data-testid="rm-preview-hero" />
            {preview.heroCredit ? (
              <figcaption className="absolute bottom-2 right-3 rounded bg-black/55 px-2 py-0.5 text-[11px] text-white" data-testid="rm-preview-hero-credit">
                Photo by{" "}
                {preview.heroCredit.profileUrl ? (
                  <a href={preview.heroCredit.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">{preview.heroCredit.photographer}</a>
                ) : preview.heroCredit.photographer}
                {preview.heroCredit.source ? ` on ${preview.heroCredit.source}` : null}
              </figcaption>
            ) : null}
          </figure>
        ) : null}
        <div className="space-y-4 p-5 sm:p-7">
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--earn-teal-ink)]">{preview.planLabel} · {preview.market}</p>
          <h1 className="text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] text-[var(--earn-navy)] sm:text-[38px]" style={FRAUNCES} data-testid="rm-preview-title">
            {preview.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--earn-muted)]">
            <span className="inline-flex items-center gap-1" data-testid="rm-preview-days"><CalendarDays className="h-4 w-4" />{preview.durationDays} {preview.durationDays === 1 ? "day" : "days"}</span>
            <span aria-hidden>·</span>
            <span data-testid="rm-preview-expert">
              by{" "}
              {preview.expert.handle ? <Link href={`/s/${preview.expert.handle}`} className="font-semibold text-[var(--earn-navy)] underline-offset-2 hover:underline">{preview.expert.name}</Link> : <strong className="text-[var(--earn-navy)]">{preview.expert.name}</strong>}
            </span>
            {preview.expert.localVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--earn-teal-wash)] px-2 py-0.5 text-[12px] font-semibold text-[var(--earn-teal-ink)]" data-testid="rm-preview-verified">
                <BadgeCheck className="h-3.5 w-3.5" />Local in {preview.market}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--earn-border)] pt-4">
            {preview.priceLine ? (
              <strong className="text-[22px] font-semibold text-[var(--earn-navy)]" style={FRAUNCES} data-testid="rm-preview-price">{preview.priceLine}</strong>
            ) : <span />}
            <Link
              href={`/ready-made/${preview.id}`}
              className="inline-flex h-11 items-center rounded-full bg-[var(--earn-coral-ink)] px-6 text-[15px] font-semibold text-white hover:opacity-90"
              data-testid="rm-preview-get"
            >
              Get this trip
            </Link>
          </div>
        </div>
      </section>

      {day ? (
        <section className="mt-6 rounded-2xl border border-[var(--earn-border)] bg-[var(--earn-card)] p-5 sm:p-7" data-testid="rm-preview-sample-day">
          <h2 className="text-[22px] font-semibold text-[var(--earn-navy)]" style={FRAUNCES}>What a day looks like</h2>
          {/* CP-1 PR 2: an outline only — the stop count and the areas. Stop names, times and travel
              minutes are part of what the buyer gets. */}
          <p className="mt-3 flex items-center gap-2 font-semibold text-[var(--earn-navy)]" data-testid="rm-preview-outline">
            <MapPin className="h-4 w-4" />{outlineDayLine(day)}
          </p>
          {preview.lockedDays > 0 ? (
            <p className="mt-5 flex items-center gap-2 rounded-xl bg-[var(--earn-chip)] p-3 text-[13px] text-[var(--earn-muted)]" data-testid="rm-preview-locked">
              <LockKeyhole className="h-4 w-4" />
              The other {preview.lockedDays} {preview.lockedDays === 1 ? "day opens" : "days open"} in your own editable trip when you get it.
            </p>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}

export default function ReadyMadePreviewPage() {
  const { slug } = useParams<{ slug: string }>();
  const [, navigate] = useLocation();
  const { data, isLoading, isError } = useQuery<ReadyMadePreview>({
    queryKey: [`/api/ready-made/preview/${slug}`],
    enabled: !!slug,
    retry: false,
  });
  useEffect(() => {
    if (data && data.slug !== slug) navigate(data.path, { replace: true });
  }, [data, slug, navigate]);

  return (
    <div className="min-h-screen bg-[var(--earn-chip)] text-[var(--earn-navy)]" style={{ fontFamily: '"DM Sans", "Inter", sans-serif' }}>
      <header className="mx-auto flex max-w-[760px] items-center px-4 py-4">
        <Link href="/" aria-label="Traveloure home"><TraveloureLogo /></Link>
      </header>
      {isLoading ? (
        <main className="mx-auto max-w-[760px] space-y-4 px-4"><Skeleton className="h-[300px] w-full rounded-2xl" /><Skeleton className="h-8 w-2/3" /></main>
      ) : isError || !data ? (
        <main className="mx-auto max-w-[760px] px-4 py-16 text-center">
          <h1 className="mb-2 text-[24px] font-semibold" style={FRAUNCES}>Trip not found</h1>
          <p className="text-[var(--earn-muted)]">This trip may have been withdrawn. <Link href="/ready-made" className="underline">See Ready Made Trips</Link></p>
        </main>
      ) : (
        <ReadyMadePreviewView preview={data} />
      )}
    </div>
  );
}
