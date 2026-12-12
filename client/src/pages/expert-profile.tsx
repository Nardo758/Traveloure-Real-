import { useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { CityFeedShell } from "@/components/city-feed-shell";
import { STANDALONE_PAGE_FRAME, StandalonePageTitle } from "@/components/standalone-page-frame";
import { BENTO_ACTION_ADD } from "@/components/bento/BentoCardActions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface ExpertStorefront {
  earner: {
    name: string;
    bio: string | null;
    profileImageUrl: string | null;
    location: string | null;
    languages?: string[];
    averageRating: number | null;
    reviewCount: number;
  };
  services: Array<{
    id: string;
    serviceName: string;
    price: string | null;
    showPrice?: boolean;
  }>;
  readyMade: Array<{ id: string; title: string; priceCents: number | null }>;
}

interface ExpertService {
  id: string;
  serviceName: string;
  description?: string | null;
  price?: string | null;
  showPrice?: boolean;
}

function Unavailable() {
  return (
    <div className={STANDALONE_PAGE_FRAME}>
      <div className="rounded-[14px] border border-dashed border-[color:var(--earn-border-dash)] px-6 py-16 text-center">
        <h1 className="text-[22px] font-semibold text-[color:var(--earn-navy)] sm:text-[26px]" data-testid="expert-unavailable">
          This expert isn't available.
        </h1>
        <Button asChild variant="outline" className="mt-5">
          <Link href="/experts">Browse experts</Link>
        </Button>
      </div>
    </div>
  );
}

export default function ExpertProfilePage() {
  const [, params] = useRoute("/experts/:id");
  const id = params?.id ?? "";
  const storefront = useQuery<ExpertStorefront>({
    queryKey: ["/api/storefront/by-id", id],
    queryFn: async () => {
      const res = await fetch(`/api/storefront/by-id/${encodeURIComponent(id)}`, { credentials: "include" });
      if (!res.ok) throw new Error("not available");
      return res.json();
    },
    enabled: !!id,
    retry: false,
  });
  const services = useQuery<ExpertService[]>({
    queryKey: ["/api/experts", id, "services"],
    queryFn: async () => {
      const res = await fetch(`/api/experts/${encodeURIComponent(id)}/services`, { credentials: "include" });
      return res.ok ? res.json() : [];
    },
    enabled: !!id && !!storefront.data,
  });
  const reviewCount = storefront.data?.earner.reviewCount ?? 0;
  const reviews = useQuery<Array<{ id: string; rating: number; reviewText: string | null; reviewerFirst: string | null }>>({
    queryKey: ["/api/experts", id, "reviews"],
    queryFn: async () => {
      const res = await fetch(`/api/experts/${encodeURIComponent(id)}/reviews`, { credentials: "include" });
      return res.ok ? res.json() : [];
    },
    enabled: !!id && reviewCount >= 5,
  });

  if (storefront.isLoading) {
    return (
      <CityFeedShell>
        <div className={STANDALONE_PAGE_FRAME}>
          <Skeleton className="h-[220px] w-full rounded-[14px]" />
          <div className="mt-4 grid gap-4 lg:grid-cols-[760px_396px]">
            <Skeleton className="h-64 rounded-[14px]" />
            <Skeleton className="h-40 rounded-[14px]" />
          </div>
        </div>
      </CityFeedShell>
    );
  }

  const data = storefront.data;
  const hasLive = !!data && data.services.length + data.readyMade.length > 0;
  if (!data || !hasLive) {
    return <CityFeedShell><Unavailable /></CityFeedShell>;
  }

  const earner = data.earner;
  const first = earner.name.trim().split(/\s+/)[0] || "";
  const city = String(earner.location ?? "").split(",")[0].trim();
  const languages = (earner.languages ?? []).filter(Boolean);
  const meta = [city, languages.join(", ")].filter(Boolean).join(" \u00B7 ");
  const showRating = earner.averageRating !== null && earner.reviewCount >= 5;
  const initials = earner.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "LE";
  const serviceById = new Map((services.data ?? []).map((s) => [s.id, s]));

  return (
    <CityFeedShell>
      <div className={STANDALONE_PAGE_FRAME}>
        <div className="grid gap-6 lg:grid-cols-[760px_396px]" data-testid="expert-profile">
          <div className="min-w-0 space-y-4">
            <section className="rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-6">
              <div className="flex items-start gap-4">
                <Avatar className="h-[72px] w-[72px]">
                  <AvatarImage src={earner.profileImageUrl || undefined} alt="" />
                  <AvatarFallback className="bg-[var(--earn-chip)] text-lg font-semibold text-[color:var(--earn-navy)]">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--earn-teal-ink)]">LOCAL EXPERT</p>
                  <StandalonePageTitle className="mt-1">{earner.name}</StandalonePageTitle>
                  <p className="mt-1 text-[13px] text-[color:var(--earn-muted)]">Plans your trip with you, start to finish.</p>
                  {meta ? <p className="mt-2 text-[13px] text-[color:var(--earn-muted)]">{meta}</p> : null}
                  {showRating ? <p className="mt-2 text-[13px] tabular-nums">{earner.averageRating!.toFixed(1)} ({earner.reviewCount})</p> : null}
                </div>
              </div>
              <a href="#hire" className={`${BENTO_ACTION_ADD} mt-5 flex h-11 w-full items-center justify-center lg:hidden`}>
                Hire {first}
              </a>
            </section>

            {earner.bio ? (
              <section className="rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-6">
                <h2 className="text-[15px] font-semibold text-[color:var(--earn-navy)]">About</h2>
                <p className="mt-2 whitespace-pre-line text-[14px] leading-6 text-[color:var(--earn-ink)]">{earner.bio}</p>
              </section>
            ) : null}

            <section id="hire" className="scroll-mt-4 rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-6">
              <h2 className="text-[15px] font-semibold text-[color:var(--earn-navy)]">Offerings</h2>
              <div className="mt-3 divide-y">
                {data.services.map((s) => {
                  const detail = serviceById.get(s.id);
                  return (
                    <div key={s.id} className="flex items-start justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-[color:var(--earn-navy)]">{s.serviceName}</p>
                        {detail?.description ? <p className="mt-1 line-clamp-2 text-[13px] text-[color:var(--earn-muted)]">{detail.description}</p> : null}
                        {s.showPrice !== false && s.price ? <p className="mt-1 text-[13px] tabular-nums">{s.price}</p> : null}
                      </div>
                      <Link href={`/services/${encodeURIComponent(s.id)}`} className={`${BENTO_ACTION_ADD} shrink-0`}>
                        Details
                      </Link>
                    </div>
                  );
                })}
                {data.readyMade.map((r) => (
                  <div key={r.id} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-[color:var(--earn-navy)]">{r.title}</p>
                      {r.priceCents !== null ? <p className="mt-1 text-[13px] tabular-nums">${Math.round(r.priceCents / 100)}</p> : null}
                    </div>
                    <Link href={`/ready-made/${encodeURIComponent(r.id)}`} className={`${BENTO_ACTION_ADD} shrink-0`}>
                      Details
                    </Link>
                  </div>
                ))}
              </div>
            </section>

            {showRating && (reviews.data?.length ?? 0) > 0 ? (
              <section className="rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-6">
                <h2 className="text-[15px] font-semibold text-[color:var(--earn-navy)]">Reviews</h2>
                <div className="mt-3 space-y-3">
                  {reviews.data!.slice(0, 6).map((r) => (
                    <div key={r.id} className="text-[13px]">
                      <p className="font-semibold">{r.rating.toFixed(1)}</p>
                      {r.reviewText ? <p className="mt-1 text-[color:var(--earn-muted)]">{r.reviewText}</p> : null}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-4 rounded-[14px] border border-[color:var(--earn-border)] bg-[var(--earn-card)] p-5">
              <p className="text-[15px] font-semibold text-[color:var(--earn-navy)]">{earner.name}</p>
              {city ? <p className="mt-1 text-[13px] text-[color:var(--earn-muted)]">{city}</p> : null}
              <a href="#hire" className={`${BENTO_ACTION_ADD} mt-4 flex h-10 w-full items-center justify-center`}>
                Hire {first}
              </a>
            </div>
          </aside>
        </div>
      </div>
    </CityFeedShell>
  );
}
