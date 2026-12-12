/**
 * Preview as buyer (board-ready-made-builder piece 4): what a buyer gets after purchase, from the author's stored
 * build. It is the bought plan's own card and rows in read mode. Nothing here can be changed, and there is no price
 * and no way to buy. Fed by the author-only `GET /api/expert/ready-made/:id/buyer-preview`, which writes nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { ReadyMadePlanCardView, type BoughtReadyMade } from "@/components/plan/ReadyMadePlanCard";
import { DayBlock } from "@/components/plan/DayBlock";
import { ItemRow } from "@/components/plan/ItemRow";

export const PREVIEW_AS_BUYER = "Preview as buyer";
export const PREVIEW_AS_BUYER_LINE = "This is what a buyer gets after purchase. Nothing here can be changed.";
export const PREVIEW_BACK = "Back to the build";
export const PREVIEW_EYEBROW = "Ready-made";
export const PREVIEW_UNAVAILABLE = "The preview could not be loaded. Close it and try again.";
export const PREVIEW_NO_STOPS = "No stops yet. Add stops to the build to see them here.";

type PreviewDay = { dayNum: number; label?: string | null; activities?: Array<{ id: string }> };
export type BuyerPreviewResponse = { listing: BoughtReadyMade; days: PreviewDay[] };

export function buyerPreviewQueryKey(listingId: string): [string] {
  return [`/api/expert/ready-made/${listingId}/buyer-preview`];
}

export function ReadyMadeBuyerPreview({ listingId, onClose }: { listingId: string; onClose: () => void }) {
  const { data, isError, isLoading } = useQuery<BuyerPreviewResponse>({
    queryKey: buyerPreviewQueryKey(listingId),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const days = (data?.days ?? []).filter((d) => (d.activities ?? []).length > 0);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={PREVIEW_AS_BUYER}
      data-testid="buyer-preview"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[var(--earn-ground,#FAFAF8)]"
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 bg-[#1E3A5F] px-4 py-3 text-white" data-testid="buyer-preview-banner">
        <p className="min-w-0 flex-1 text-sm leading-5">
          <strong className="font-semibold">{PREVIEW_AS_BUYER}</strong> {"·"} {PREVIEW_AS_BUYER_LINE}
        </p>
        <button
          type="button"
          onClick={onClose}
          data-testid="button-preview-back"
          className="shrink-0 rounded-md border border-white px-3 py-1.5 text-sm font-semibold text-white"
        >
          {PREVIEW_BACK}
        </button>
      </div>
      <div className="mx-auto w-full max-w-[792px] space-y-4 p-4 sm:p-6">
        {isLoading ? <p className="text-sm text-muted-foreground" data-testid="buyer-preview-loading">Loading the preview…</p> : null}
        {isError ? <p className="text-sm text-muted-foreground" data-testid="buyer-preview-unavailable">{PREVIEW_UNAVAILABLE}</p> : null}
        {data ? (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{PREVIEW_EYEBROW}</p>
              <h2 className="font-serif text-xl font-semibold text-foreground" data-testid="buyer-preview-title">{data.listing.title}</h2>
            </div>
            <ReadyMadePlanCardView listing={data.listing} />
            {days.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="buyer-preview-no-stops">{PREVIEW_NO_STOPS}</p> : null}
            {days.map((day) => (
              <DayBlock key={day.dayNum} dayKey={`preview-day-${day.dayNum}`} heading={`Day ${day.dayNum}`} stats={`${day.activities!.length} ${day.activities!.length === 1 ? "stop" : "stops"}`} defaultOpen>
                {day.activities!.map((stop) => (
                  <ItemRow key={stop.id} item={stop as any} mode="read" role="traveler" />
                ))}
              </DayBlock>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
