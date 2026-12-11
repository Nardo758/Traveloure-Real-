/**
 * "Venues with upcoming events" (board-venue-whats-on, view 2; title as ruled, Q7): a compact row of venue links on
 * a city or neighborhood page. The server returns live venues with at least one upcoming event, most upcoming first,
 * at most six. An empty answer, a failed read and a read still in flight all draw nothing.
 */
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { VENUE_PAGE_COPY, upcomingEventsLabel, type VenueRowEntry } from "@/lib/venue-page";

export function VenuesRow({ venues }: { venues: readonly VenueRowEntry[] | null | undefined }) {
  const list = (venues ?? []).filter((v) => typeof v?.path === "string" && v.path.startsWith("/venues/") && v.upcomingCount >= 1);
  if (list.length === 0) return null;
  return (
    <section className="mb-5" data-testid="venues-with-events">
      <h2 className="mb-2 text-[15px] font-semibold">{VENUE_PAGE_COPY.venuesRowTitle}</h2>
      <ul className="flex flex-wrap gap-2">
        {list.map((v) => (
          <li key={v.path} className="min-w-0">
            <a
              href={v.path}
              className="block min-w-0 rounded-[10px] border bg-white px-3 py-2 hover:bg-[#FCFBF9]"
              style={{ borderColor: "var(--earn-border, #D9D5CB)" }}
              data-testid={`venue-link-${v.slug}`}
            >
              <span className="block break-words text-[13px] font-bold">{v.name}</span>
              <span className="block text-[12px]" style={{ color: "var(--earn-muted, #63605A)" }}>{upcomingEventsLabel(v.upcomingCount)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function fetchVenues(city: string, neighborhood: string | null): Promise<VenueRowEntry[]> {
  const qs = neighborhood ? `?neighborhood=${encodeURIComponent(neighborhood)}` : "";
  const res = await fetch(`/api/venues/${encodeURIComponent(city)}/upcoming${qs}`, { credentials: "include" });
  if (!res.ok) return [];
  const body = await res.json().catch(() => null);
  return Array.isArray(body?.venues) ? (body.venues as VenueRowEntry[]) : [];
}

export function VenuesWithEventsRow({ city, neighborhood = null }: { city: string; neighborhood?: string | null }) {
  const { data } = useQuery<VenueRowEntry[]>({
    queryKey: ["venues-with-events", city.toLowerCase(), neighborhood ?? ""],
    queryFn: () => fetchVenues(city, neighborhood),
    enabled: !!city,
    retry: false,
    staleTime: 60_000,
  });
  return <VenuesRow venues={data ?? null} />;
}
