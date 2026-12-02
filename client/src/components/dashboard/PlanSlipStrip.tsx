import { useQuery } from "@tanstack/react-query";
import { useR3EntryHref } from "@/lib/r3-surface";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import type { SlipData } from "@/components/plancard/SlipView";
import type { RoutingStatus } from "@/components/plancard/plancard-types";
import { routingCountsFromPlancard } from "@/lib/plan-row-model";

/**
 * PlanSlipStrip — R-A: the compact one-line strip that caps the dashboard's embedded Plan
 * Card. Reads the SAME `/api/trips/:tripId/plancard` DTO the PlanCard/SlipView family reads
 * (same query key → React Query shares the cache, no extra network round trip once the
 * PlanCard below has fetched). Never widens past its container (plain block width, no
 * fixed/min width) — the caller keeps it inside the PlanCard's own max-width wrapper.
 *
 * §13 honest-or-absent: the tracking ref renders only when the trip actually has one
 * (pre-Lane-S rows are NULL — never invented); routing-status pills come only from real
 * itinerary items, omit zero-count segments, and the whole strip renders nothing when there
 * is neither a ref nor any counted item (nothing real to show yet).
 */
const STATUS_LABELS: Record<RoutingStatus, string> = {
  in_planning: "planning",
  with_expert: "with expert",
  ready_for_checkout: "in cart",
  purchased: "purchased",
};

const ROUTING_ORDER: RoutingStatus[] = ["in_planning", "with_expert", "ready_for_checkout", "purchased"];

export function PlanSlipStrip({ tripId }: { tripId: string }) {
  const { data } = useQuery<SlipData>({
    // Same key PlanCard/SlipView use — shared cache, not a duplicate fetch.
    queryKey: [`/api/trips/${tripId}/plancard`],
    enabled: !!tripId,
    staleTime: 30000,
  });

  // Row 20: the runtime flag decides whether the slip opens on R3 (plain href when it is off).
  // Declared with the other hooks, above every conditional return, so hook order never changes.
  const r3Entry = useR3EntryHref(`/plans/${tripId}`);

  if (!data) return null;

  // L3 (ledger `2026-09-07-my-plans-rows`): the count derivation is the ONE shared pure function
  // (`routingCountsFromPlancard`) — the strip and the My plans row can never drift apart.
  const counts = routingCountsFromPlancard(data);
  const segments = ROUTING_ORDER.map((status) => ({ status, n: counts[status] })).filter((s) => s.n > 0);
  const trackingNumber = data.trip?.trackingNumber || null;

  if (segments.length === 0 && !trackingNumber) return null;

  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 rounded-t-2xl border border-b-0 text-[11px] flex-wrap"
      style={{ borderColor: "#E8E8E2", background: "#FAFAF8" }}
      data-testid={`plan-slip-strip-${tripId}`}
    >
      {trackingNumber && (
        <span className="font-mono" style={{ color: "#7A7A72" }} data-testid="plan-slip-strip-ref">
          {trackingNumber}
        </span>
      )}
      {segments.length > 0 && (
        <span className="flex items-center gap-1.5 flex-wrap" data-testid="plan-slip-strip-counts">
          {segments.map((s, i) => (
            <span key={s.status} className="flex items-center gap-1.5">
              {i > 0 && <span style={{ color: "#AEAEA6" }}>·</span>}
              <span style={{ color: "#7A7A72" }} data-testid={`plan-slip-strip-count-${s.status}`}>
                {s.n} {STATUS_LABELS[s.status]}
              </span>
            </span>
          ))}
        </span>
      )}
      <Link
        href={r3Entry}
        className="ml-auto flex items-center gap-0.5 font-medium hover:underline flex-shrink-0"
        style={{ color: "#E85D55" }}
        data-testid="plan-slip-strip-open"
      >
        Open slip <ChevronRight className="w-3 h-3" />
      </Link>
    </div>
  );
}
