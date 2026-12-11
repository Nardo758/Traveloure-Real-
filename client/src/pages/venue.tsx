/**
 * /venues/:city/:slug: a venue's "what's on" page (board-venue-whats-on; migration 487).
 *
 * Everything shown is the server's (`GET /api/venues/:city/:slug`). The page is marked noindex while the venue has no
 * upcoming event (Q6), and for the loading, failed and unknown states. "Details" opens the same event Details view
 * the feed opens, and "Add to plan" is the event's own add control.
 */
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { SEOHead } from "@/components/seo-head";
import { EventDetails } from "@/components/details/EventDetails";
import { DetailsShareButton, shareUrl } from "@/components/details/DetailsActions";
import { EventAddButton } from "@/components/events/EventAddButton";
import { SaveToggle } from "@/components/SaveToggle";
import { VenueMissing, VenuePageBody } from "@/components/venues/VenuePageBody";
import { venueCity } from "@shared/event-venues";
import { VENUE_PAGE_COPY, venuePageNoindex, venueWhereLine, type VenuePageData } from "@/lib/venue-page";

type Loaded = { kind: "page"; page: VenuePageData } | { kind: "missing" };

async function fetchVenuePage(city: string, slug: string): Promise<Loaded> {
  const res = await fetch(`/api/venues/${encodeURIComponent(city)}/${encodeURIComponent(slug)}`, { credentials: "include" });
  if (res.status === 404) return { kind: "missing" };
  if (!res.ok) throw new Error(`${res.status}`);
  return { kind: "page", page: (await res.json()) as VenuePageData };
}

const ADD_CLASS =
  "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-lg border border-[color:var(--earn-navy,#1E3A5F)] px-3.5 text-[13px] font-semibold text-[color:var(--earn-navy,#1E3A5F)]";

export default function VenuePage() {
  const params = useParams<{ city: string; slug: string }>();
  const city = decodeURIComponent(params.city ?? "");
  const slug = decodeURIComponent(params.slug ?? "");
  const [open, setOpen] = useState<VenuePageData["events"][number] | null>(null);
  const { data, isLoading, isError } = useQuery<Loaded>({
    queryKey: ["venue-page", city.toLowerCase(), slug],
    queryFn: () => fetchVenuePage(city, slug),
    enabled: !!city && !!slug,
    retry: false,
  });
  const page = data?.kind === "page" ? data.page : null;
  const head = (
    <SEOHead
      title={page ? VENUE_PAGE_COPY.whatsOnAt(page.venue.name) : VENUE_PAGE_COPY.kind}
      description={page ? `${page.venue.name}, ${venueWhereLine(page.venue)}` : undefined}
      url={page ? page.venue.path : undefined}
      noindex={venuePageNoindex(page)}
    />
  );
  if (isLoading) {
    return (
      <>
        {head}
        <div className="mx-auto max-w-[960px] px-4 py-10 text-[14px]" style={{ color: "var(--earn-muted)" }} data-testid="venue-loading">{VENUE_PAGE_COPY.loading}</div>
      </>
    );
  }
  if (isError || !data) {
    return (
      <>
        {head}
        <div className="mx-auto max-w-[720px] px-4 py-10 text-[15px]" data-testid="venue-error">{VENUE_PAGE_COPY.readFailed}</div>
      </>
    );
  }
  if (!page) {
    return (
      <>
        {head}
        <VenueMissing city={venueCity(city)?.name ?? null} />
      </>
    );
  }
  return (
    <>
      {head}
      <VenuePageBody
        page={page}
        onDetails={setOpen}
        renderAdd={(event) => <EventAddButton event={event} testIdPrefix="venue-event-add" className={ADD_CLASS} />}
        renderSave={(item) => <SaveToggle item={item} showLabel testId="venue-save" />}
        renderShare={() => <DetailsShareButton title={page.venue.name} url={shareUrl(page.venue.path)} testId="venue-share" />}
      />
      {open ? <EventDetails event={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
