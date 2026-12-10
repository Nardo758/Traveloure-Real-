import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { BOARD_BORDER, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_SLATE, BOARD_TEXT } from "@/components/r3/tokens";
import { adoptAllPicks, applyBody, chooseCards, type VersionsBoardView } from "@/lib/versions-board";
import { daySummary } from "@shared/version-board";

/**
 * The Versions control and panel. It reads the one `GET /api/trips/:tripId/versions`
 * query the Versions board reads, and applies a version through the existing
 * `apply-days` rail. No version data is derived here.
 */
export function VersionsControl({
  tripId,
  canEdit,
  onApplied,
  autoOpen = false,
}: {
  tripId: string;
  canEdit: boolean;
  onApplied?: () => void;
  /** A paid/free run lands on `?versions=1`; the panel opens itself once the read arrives. */
  autoOpen?: boolean;
}) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const versionsKey = [`/api/trips/${tripId}/versions`];
  const { data: view, isLoading, isError, refetch } = useQuery<VersionsBoardView>({
    queryKey: versionsKey,
    retry: false,
    staleTime: 15_000,
  });

  const cards = useMemo(() => (view ? chooseCards(view) : []), [view]);
  const inUseId = view?.plan.stops.find((s) => s.sourceVariantId)?.sourceVariantId ?? null;

  useEffect(() => {
    if (autoOpen && view?.versions.length) setOpen(true);
  }, [autoOpen, view]);

  const apply = useMutation({
    mutationFn: async (variantId: string) => {
      if (!view) return null;
      const picks = adoptAllPicks(view, variantId);
      return (await apiRequest("POST", `/api/trips/${tripId}/versions/apply-days`, applyBody(picks))).json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: versionsKey });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      onApplied?.();
      setOpen(false);
    },
  });

  if (!view || view.versions.length === 0) return null;
  const count = view.versions.length;

  return (
    <>
      <button
        type="button"
        className="h-11 whitespace-nowrap rounded-lg border bg-card px-4 text-[13px] font-medium"
        style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
        data-testid="r3-header-versions"
        onClick={() => setOpen(true)}
      >
        Versions {"\u00B7"} {count}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto p-4 max-sm:bottom-0 max-sm:top-auto max-sm:h-auto max-sm:max-h-[88dvh] max-sm:rounded-t-2xl sm:max-w-[480px] sm:p-6" data-testid="r3-versions-panel">
          <SheetHeader>
            <SheetTitle className="text-[18px] font-semibold" style={{ color: BOARD_INK }}>Versions</SheetTitle>
          </SheetHeader>
          {isLoading ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          ) : isError ? (
            <div className="mt-4 rounded-xl border p-4" style={{ borderColor: BOARD_LINE }} data-testid="r3-versions-error">
              <p className="text-[13px]" style={{ color: BOARD_INK }}>That didn't load.</p>
              <Button variant="ghost" className="mt-2 px-0" onClick={() => void refetch()}>Retry</Button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {cards.map((card, i) => {
                const version = view.versions.find((v) => v.variantId === card.variantId);
                const inUse = card.variantId === inUseId;
                const differences = (version?.days ?? []).map(daySummary).slice(0, 3);
                return (
                  <article
                    key={card.variantId}
                    className="rounded-xl border p-3"
                    style={{ borderColor: inUse ? BOARD_CTA : BOARD_LINE, backgroundColor: inUse ? "var(--r3-board-fill)" : BOARD_FILL }}
                    data-testid={`r3-version-card-${i}`}
                    data-in-use={inUse ? "true" : "false"}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[14px] font-semibold" style={{ color: BOARD_INK }}>{card.name || card.label}</p>
                      {inUse ? (
                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ borderColor: BOARD_CTA, color: BOARD_CTA }} data-testid="r3-version-in-use">
                          In use
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[12px]" style={{ color: BOARD_SLATE }} data-testid={`r3-version-meta-${i}`}>
                      {version?.stops.length ?? 0} {version?.stops.length === 1 ? "stop" : "stops"}
                    </p>
                    {differences.length ? (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px]" style={{ color: BOARD_SLATE }}>
                        {differences.map((line) => <li key={line}>{line}</li>)}
                      </ul>
                    ) : null}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: BOARD_LINE }}>
                      <button
                        type="button"
                        className="bg-transparent p-0 text-[12px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none"
                        style={{ color: BOARD_INK }}
                        data-testid={`r3-version-view-${i}`}
                        onClick={() => {
                          setOpen(false);
                          setLocation(`/plans/${tripId}/compare/${view.run?.comparisonId ?? card.variantId}?version=${encodeURIComponent(card.variantId)}`);
                        }}
                      >
                        View
                      </button>
                      {canEdit && !inUse ? (
                        <button
                          type="button"
                          className="min-h-9 rounded-lg border px-3 text-[12px] font-semibold disabled:opacity-60"
                          style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
                          disabled={apply.isPending}
                          data-testid={`r3-version-apply-${i}`}
                          onClick={() => apply.mutate(card.variantId)}
                        >
                          {apply.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : "Adopt all"}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </SheetContent>
      </Sheet>
      <span className="sr-only" data-testid="r3-versions-state">{isLoading ? "loading" : isError ? "error" : "ready"}</span>
    </>
  );
}
