import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2 } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { BOARD_BORDER, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_SLATE } from "@/components/r3/tokens";
import { adoptAllPicks, applyBody, boardDays, type VersionsBoardView } from "@/lib/versions-board";
import { versionCardModel, versionCards } from "@/lib/v35-versions";
import { MapControlCenter } from "@/components/plancard/MapControlCenter";
import type { PlanCardDay } from "@/components/plancard/plancard-types";

/**
 * V35: the Versions control and panel, built from the V35 artboards. The panel
 * reads GET /api/trips/:tripId/versions, reuses the old versions map component
 * for one map driven by the selected card, and applies through apply-days.
 */
export function VersionsControl({
  tripId,
  canEdit,
  onApplied,
  autoOpen = false,
  building = false,
  onBuildingSettled,
}: {
  tripId: string;
  canEdit: boolean;
  onApplied?: () => void;
  /** A paid/free run lands on `?versions=1`; the panel opens itself once the read arrives. */
  autoOpen?: boolean;
  /** V35-3: the run is still building, so the sheet opens with skeletons and no count. */
  building?: boolean;
  /** The first version read clears the `building=1` URL so Optimize can return. */
  onBuildingSettled?: () => void;
}) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [dayIdx, setDayIdx] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string>("draft");
  const [picked, setPicked] = useState(false);
  const versionsKey = [`/api/trips/${tripId}/versions`];
  const { data: view, isLoading, isError, refetch } = useQuery<VersionsBoardView>({
    queryKey: versionsKey,
    retry: false,
    staleTime: 15_000,
    refetchInterval: building ? 4000 : false,
  });

  const cards = useMemo(() => (view ? versionCards(view) : []), [view]);
  const inUseId = view?.plan.stops.find((s) => s.sourceVariantId)?.sourceVariantId ?? null;
  const runBuilding = building && !(view?.versions.length);
  const count = view?.versions.length ?? 0;
  const days = view ? boardDays(view) : [];
  const activeDay = days[Math.min(dayIdx, Math.max(0, days.length - 1))] ?? 1;

  useEffect(() => {
    if (autoOpen && (runBuilding || count > 0 || isError)) setOpen(true);
  }, [autoOpen, runBuilding, count, isError]);

  useEffect(() => {
    if (building && view?.versions.length) onBuildingSettled?.();
  }, [building, view, onBuildingSettled]);

  useEffect(() => {
    if (picked || !view?.versions.length) return;
    setSelectedKey(inUseId ?? view.versions[0].variantId);
    setPicked(true);
  }, [picked, view, inUseId]);

  useEffect(() => {
    if (view?.versions.length && !view.versions.some((v) => v.variantId === selectedKey) && selectedKey !== "draft") {
      setSelectedKey("draft");
    }
  }, [view, selectedKey]);

  const apply = useMutation({
    mutationFn: async (variantId: string) => {
      if (!view) return null;
      const picks = adoptAllPicks(view, variantId);
      return (await apiRequest("POST", `/api/trips/${tripId}/versions/apply-days`, applyBody(picks))).json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: versionsKey });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/versions`, "restorable"] });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      onApplied?.();
      setOpen(false);
    },
  });

  if (!runBuilding && count === 0 && !open) return null;

  const selectedStops = selectedKey === "draft"
    ? view?.plan.stops ?? []
    : view?.versions.find((v) => v.variantId === selectedKey)?.stops ?? [];
  const dayStops = selectedStops.filter((s) => s.dayNumber === activeDay);
  const located = (s: (typeof dayStops)[number]) => Number.isFinite(s.lat) && Number.isFinite(s.lng);
  const locatedStops = dayStops.filter(located);
  const notOnMap = dayStops.filter((s) => !located(s));
  const mapDays: PlanCardDay[] = [{
    dayNum: activeDay,
    dateIso: null,
    activities: locatedStops.map((s) => ({
      id: s.id,
      title: s.name,
      name: s.name,
      startTime: s.startTime ?? null,
      endTime: s.endTime ?? null,
      time: s.startTime ?? "",
      lat: s.lat ?? null,
      lng: s.lng ?? null,
      coordSource: s.coordSource ?? null,
      location: "",
      category: "",
      description: "",
      status: "",
      duration: s.durationMinutes ?? null,
      price: null,
    })),
  } as unknown as PlanCardDay];

  const map = view ? (
    <div className="overflow-hidden rounded-xl border" style={{ borderColor: BOARD_LINE }} data-testid="r3-versions-map">
      <MapControlCenter
        tripId={tripId}
        tripDestination={view.plan.stops[0]?.name ?? ""}
        days={mapDays}
        selectedDay={0}
        onSelectDay={() => undefined}
        compact
        hideToolbar
        hideConnectors
        listLocatedOnly
        mapHeightClass="h-[220px]"
        mode={{ kind: "owner", canEdit: false }}
      />
    </div>
  ) : (
    <Skeleton className="h-[220px] w-full rounded-xl" data-testid="r3-versions-map-skeleton" />
  );

  return (
    <>
      {runBuilding || count > 0 ? (
      <button
        type="button"
        className="flex h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border bg-transparent px-3 text-[13px] font-semibold"
        style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
        data-testid="r3-header-versions"
        data-building={runBuilding ? "true" : "false"}
        onClick={() => setOpen(true)}
      >
        {runBuilding ? (
          <>Versions <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" data-testid="r3-versions-spinner" /></>
        ) : (
          <>Versions {"\u00B7"} {count}</>
        )}
      </button>
      ) : null}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto p-4 sm:max-w-[480px] sm:p-6" data-testid="r3-versions-panel">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-semibold" style={{ color: BOARD_INK }}>Versions</h2>
          </div>

          {isError ? (
            <div className="mt-4 rounded-xl border p-4" style={{ borderColor: BOARD_LINE }} data-testid="r3-versions-error">
              <p className="text-[13px]" style={{ color: BOARD_INK }}>That didn't load.</p>
              <button type="button" className="mt-2 border-0 p-0 text-left text-[13px] font-semibold underline outline-none focus:outline-none" style={{ backgroundColor: "transparent", color: BOARD_INK }} onClick={() => void refetch()}>Retry</button>
            </div>
          ) : (
            <>
              {view ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1" data-testid="r3-versions-day-tabs">
                    {days.map((d, i) => (
                      <button
                        key={d}
                        type="button"
                        className="h-11 rounded-full border px-3 text-[12px] font-semibold"
                        style={i === dayIdx ? { backgroundColor: BOARD_INK, borderColor: BOARD_INK, color: "#fff" } : { borderColor: BOARD_LINE, color: BOARD_INK }}
                        onClick={() => setDayIdx(i)}
                        data-testid={`r3-versions-day-${d}`}
                      >
                        Day {d}
                      </button>
                    ))}
                  </div>
                  <label className="relative shrink-0">
                    <select
                      value={selectedKey}
                      onChange={(e) => {
                        setPicked(true);
                        setSelectedKey(e.target.value);
                      }}
                      className="h-11 appearance-none rounded-full border bg-transparent pl-3 pr-7 text-[12px] font-semibold"
                      style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
                      aria-label="Version"
                      data-testid="r3-versions-chip"
                    >
                      <option value="draft">Your plan</option>
                      {cards.map((v) => <option key={v.variantId} value={v.variantId}>{v.name}</option>)}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2" aria-hidden="true" />
                  </label>
                </div>
              ) : null}
              <div className="mt-3">{map}</div>
              {notOnMap.length ? (
                <div className="mt-2" data-testid="r3-versions-not-on-map">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_SLATE }}>Not on the map yet</p>
                  <ul className="mt-0.5 space-y-0.5 text-[12px]" style={{ color: BOARD_SLATE }}>
                    {notOnMap.map((s) => <li key={s.id}>{s.name}</li>)}
                  </ul>
                </div>
              ) : null}

              {runBuilding || isLoading ? (
                <div className="mt-4" data-testid="r3-versions-building">
                  <p className="flex items-center gap-2 text-[13px]" style={{ color: BOARD_INK }}>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Your versions are being built.
                  </p>
                  <div className="mt-3 space-y-3">
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <Skeleton className="h-24 w-full rounded-xl" />
                  </div>
                </div>
              ) : view ? (
                <div className="mt-4 space-y-3">
                  {cards.map((version) => {
                    const model = versionCardModel(view, version);
                    const inUse = model.inUse;
                    const selected = selectedKey === version.variantId;
                    return (
                      <article
                        key={version.variantId}
                        className="cursor-pointer rounded-xl border p-3"
                        style={{ borderColor: selected ? BOARD_CTA : inUse ? BOARD_CTA : BOARD_LINE, backgroundColor: BOARD_FILL }}
                        data-testid={`r3-version-card-${version.variantId}`}
                        data-in-use={inUse ? "true" : "false"}
                        data-selected={selected ? "true" : "false"}
                        onClick={() => {
                          setPicked(true);
                          setSelectedKey(version.variantId);
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[14px] font-semibold" style={{ color: BOARD_INK }}>{version.name}</p>
                          {inUse ? (
                            <span className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ borderColor: BOARD_CTA, color: BOARD_CTA }} data-testid="r3-version-in-use">
                              In use
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[12px]" style={{ color: BOARD_SLATE }} data-testid={`r3-version-meta-${version.variantId}`}>{model.stopsLine}</p>
                        {model.estimateLine ? (
                          <p className="mt-0.5 text-[12px]" style={{ color: BOARD_SLATE }} data-testid={`r3-version-estimate-${version.variantId}`}>{model.estimateLine}</p>
                        ) : null}
                        {model.differences.length ? (
                          <ul className="mt-2 space-y-0.5 text-[12px]" style={{ color: BOARD_SLATE }} data-testid={`r3-version-diff-${version.variantId}`}>
                            {model.differences.map((line) => <li key={line}>{line}</li>)}
                          </ul>
                        ) : null}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: BOARD_LINE }}>
                          <button
                            type="button"
                            className="bg-transparent p-0 text-[12px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none"
                            style={{ color: BOARD_INK }}
                            data-testid={`r3-version-view-${version.variantId}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(false);
                              setLocation(`/plans/${tripId}/compare/${view.run?.comparisonId ?? version.variantId}?version=${encodeURIComponent(version.variantId)}`);
                            }}
                          >
                            View
                          </button>
                          {canEdit && !inUse ? (
                            <button
                              type="button"
                              className="min-h-9 rounded-lg px-3 text-[12px] font-semibold text-white disabled:opacity-60"
                              style={{ backgroundColor: BOARD_CTA }}
                              disabled={apply.isPending}
                              data-testid={`r3-version-apply-${version.variantId}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                apply.mutate(version.variantId);
                              }}
                            >
                              {apply.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : "Use this version"}
                            </button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </SheetContent>
      </Sheet>
      <span className="sr-only" data-testid="r3-versions-state">{isLoading ? "loading" : isError ? "error" : "ready"}</span>
    </>
  );
}
