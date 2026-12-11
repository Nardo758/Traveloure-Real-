import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, Search } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { itemTypeIcon } from "@/lib/item-type-icon";
import { serviceLocationLine } from "@/lib/service-card-facts";
import {
  EMPTY_PLAIN_FILTERS,
  filterForPlanDay,
  matchParts,
  parsePlainQuery,
  plainFiltersActive,
  plainRelaxations,
  plainTimeLines,
  removePlainChip,
  type PlainFilters,
  type Relaxation,
} from "@shared/plain-language-search";
import { PLS_COPY, PLS_DRAFT_COPY, PLS_PICKER_STARTERS, buildPlainItems, type PlainFeedItem } from "@/lib/plain-search";
import { PlainActiveBar, PlainResultRow, PlainSearchBox, PlainZeroMatch } from "@/components/plain-search/PlainSearch";

interface AddPickerResult {
  id: string;
  source?: "platform" | "google" | string;
  name?: string | null;
  address?: string | null;
  category?: string | null;
  city?: string | null;
  platformId?: string | null;
  location?: { lat?: number; lng?: number } | null;
}

export interface AddItemTarget {
  dayNumber: number | null;
  label: string;
  /** A slot press: the hour the picker opens on. */
  startTime?: string;
  /** A lunch or dinner slot: what is added is a meal. */
  itemType?: "meal";
}

/** The calendar day a plan day falls on, when the plan's dates are chosen. */
export function planDayIso(startDate: string | null | undefined, dayNumber: number | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(startDate ?? ""));
  if (!m || !dayNumber || dayNumber < 1) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dayNumber - 1)).toISOString().slice(0, 10);
}

/** The city feed's address for a plan's destination ("Kyoto, Japan" is "kyoto"). */
export function pickerCitySlug(destination: string | null | undefined): string | null {
  const city = String(destination ?? "").split(",")[0].trim().toLowerCase();
  return city ? encodeURIComponent(city.replace(/\s+/g, "-")) : null;
}

/** What the picker's plain-language search finds: the plan's day kept, and the ways out of nothing recounted the same way. */
export function pickerPlainSearch(
  items: readonly PlainFeedItem[],
  filters: PlainFilters,
  planDay: { iso: string; label: string } | null,
  ctx: { now: Date; timeZone: string | null },
): { results: PlainFeedItem[]; options: Relaxation[] } {
  if (!plainFiltersActive(filters)) return { results: [], options: [] };
  const results = filterForPlanDay(items, filters, planDay, ctx);
  if (results.length > 0) return { results, options: [] };
  const options = plainRelaxations(items, filters, ctx)
    .map((option) => ({ ...option, count: filterForPlanDay(items, option.filters, planDay, ctx).length }))
    .filter((option) => option.count > 0)
    .sort((a, b) => b.count - a.count);
  return { results, options };
}

export function addTargetLine(target: AddItemTarget | null): string {
  return `Adding to: ${target?.label ?? "Ideas"}`;
}

const HOURS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
export const ADD_PICKER_MAX_RESULTS = 20;
export const ADD_PICKER_GOOGLE_MAX_RESULTS = 5;

function hourLabel(hour: string): string {
  const h = Number(hour.slice(0, 2));
  return new Date(Date.UTC(2026, 0, 1, h)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" });
}

function itemTypeFor(category: string | null | undefined): string {
  const t = String(category ?? "").toLowerCase();
  if (/restaurant|dining|food|cafe|bar/.test(t)) return "dining";
  if (/hotel|stay|lodging|ryokan/.test(t)) return "hotel";
  if (/transport|station/.test(t)) return "transport";
  return "activity";
}

export function AddItemPicker({
  open,
  onOpenChange,
  tripId,
  destination,
  target,
  userExperienceId = null,
  planStartDate = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  destination: string | null;
  target: AddItemTarget | null;
  /** The plan's one event, when it has exactly one. Null leaves the add unchanged. */
  userExperienceId?: string | null;
  /** The plan's first day, only when its dates are chosen. Null keeps a plain-language search off any date. */
  planStartDate?: string | null;
}) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [source, setSource] = useState<"platform" | "all">("platform");
  const [hour, setHour] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const [addError, setAddError] = useState(false);
  // Plain-language search: our own city guide, read by rules in the browser. One filter state, as on the feed.
  const [plain, setPlain] = useState<PlainFilters>(EMPTY_PLAIN_FILTERS);
  const [plainTyped, setPlainTyped] = useState<string | null>(null);
  const [plainNow] = useState(() => new Date());
  // True while the chips are still exactly what the typed words were read as (no chip removed since).
  const [plainAsTyped, setPlainAsTyped] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) {
      setSource("platform");
      setHour(target?.dayNumber && target.startTime ? target.startTime : "");
      setAddError(false);
      setPlain(EMPTY_PLAIN_FILTERS);
      setPlainTyped(null);
      setPlainAsTyped(false);
      setQ("");
    }
    // The target is read when the picker opens; it does not change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const params = new URLSearchParams();
  if (destination) params.set("destination", destination);
  if (debounced) params.set("q", debounced);
  params.set("sources", source === "platform" ? "platform" : "all");
  params.set("limit", String(ADD_PICKER_MAX_RESULTS));

  const resultsQuery = useQuery<{ results?: AddPickerResult[] }>({
    queryKey: ["/api/search/experiences", destination, debounced, source],
    queryFn: async () => {
      const res = await fetch(`/api/search/experiences?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error("search failed");
      return res.json();
    },
    enabled: open && !!destination,
    retry: false,
  });
  const results = useMemo(() => {
    const all = resultsQuery.data?.results ?? [];
    const ours = all.filter((r) => r.source !== "google").slice(0, ADD_PICKER_MAX_RESULTS);
    const google = all.filter((r) => r.source === "google").slice(0, ADD_PICKER_GOOGLE_MAX_RESULTS);
    return [...ours, ...google];
  }, [resultsQuery.data]);

  const citySlug = pickerCitySlug(destination);
  const cityName = String(destination ?? "").split(",")[0].trim();
  const guideQuery = useQuery<any>({
    queryKey: ["/api/discover/location", citySlug],
    queryFn: async () => {
      const res = await fetch(`/api/discover/location/${citySlug}`, { credentials: "include" });
      if (!res.ok) throw new Error("guide failed");
      return res.json();
    },
    enabled: open && !!citySlug,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const guide = useMemo(
    () =>
      buildPlainItems(
        {
          neighborhoods: guideQuery.data?.neighborhoods?.data,
          gems: guideQuery.data?.gems?.data,
          events: guideQuery.data?.events?.data?.events,
          services: guideQuery.data?.services?.data,
        },
        cityName,
      ),
    [guideQuery.data, cityName],
  );
  const guideTimeZone: string | null = typeof guideQuery.data?.cityTimeZone === "string" && guideQuery.data.cityTimeZone ? guideQuery.data.cityTimeZone : null;
  const parseContext = useMemo(() => ({ areas: guide.areas, timeZoneKnown: guideTimeZone !== null }), [guide, guideTimeZone]);
  // The guide can arrive after a search was typed: the words are then read again with the city's areas and zone.
  useEffect(() => {
    if (plainAsTyped && plainTyped) setPlain(parsePlainQuery(plainTyped, parseContext));
    // Re-read only when the guide's own areas or zone change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parseContext]);
  const dayIso = planDayIso(planStartDate, target?.dayNumber);
  const planDay = useMemo(() => (dayIso && target?.dayNumber ? { iso: dayIso, label: `Day ${target.dayNumber}` } : null), [dayIso, target?.dayNumber]);
  const plainFound = useMemo(
    () => pickerPlainSearch(guide.items, plain, guideTimeZone ? planDay : null, { now: plainNow, timeZone: guideTimeZone }),
    [guide, plain, planDay, guideTimeZone, plainNow],
  );
  const plainActive = plainFiltersActive(plain);
  const addLabel = target?.dayNumber ? PLS_COPY.addTo(`Day ${target.dayNumber}`) : PLS_DRAFT_COPY.add;

  const addPlain = useMutation({
    mutationFn: async (item: PlainFeedItem) => {
      const startTime = hour || item.startTime || "";
      const body: Record<string, unknown> = {
        title: item.title,
        itemType: target?.itemType ?? item.itemType,
        dayNumber: target?.dayNumber ?? null,
        locationName: item.locationName || undefined,
        ...(target?.dayNumber && startTime ? { startTime } : {}),
        ...(userExperienceId ? { userExperienceId } : {}),
      };
      const res = await apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, body);
      return res.json();
    },
    onSuccess: (_data, item) => {
      setAdded(item.id);
      setAddError(false);
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
      setTimeout(() => setAdded(null), 1500);
    },
    onError: () => setAddError(true),
  });

  const add = useMutation({
    mutationFn: async (result: AddPickerResult) => {
      const body: Record<string, unknown> = {
        title: result.name || "Untitled",
        itemType: target?.itemType ?? itemTypeFor(result.category),
        dayNumber: target?.dayNumber ?? null,
        locationName: result.address || result.city || undefined,
        ...(target?.dayNumber && hour ? { startTime: hour } : {}),
        ...(result.platformId ? { providerServiceId: result.platformId } : {}),
        ...(userExperienceId ? { userExperienceId } : {}),
        ...(Number.isFinite(result.location?.lat) && Number.isFinite(result.location?.lng)
          ? { latitude: result.location!.lat, longitude: result.location!.lng }
          : {}),
      };
      const res = await apiRequest("POST", `/api/trips/${tripId}/itinerary-items`, body);
      return res.json();
    },
    onSuccess: (_data, result) => {
      setAdded(result.id);
      setAddError(false);
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
      setTimeout(() => setAdded(null), 1500);
    },
    onError: () => setAddError(true),
  });

  const targetLine = addTargetLine(target);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex h-full w-full flex-col overflow-hidden p-4 sm:max-w-[480px] sm:p-6" data-testid="add-item-picker">
        <SheetHeader className="shrink-0 pb-3">
          <SheetTitle className="text-[18px] font-semibold">Add to your plan</SheetTitle>
          <SheetDescription className="sr-only">Add to your plan</SheetDescription>
        </SheetHeader>

        <div className="shrink-0 space-y-2 bg-background pb-3 pt-1">
          <PlainSearchBox
            placeholder={PLS_COPY.pickerPlaceholder}
            starters={PLS_PICKER_STARTERS}
            parseContext={parseContext}
            showStarters={!plainActive}
            compact
            inputTestId="add-item-search"
            onTextChange={setQ}
            onSearch={(next, typed) => {
              setPlainTyped(typed);
              setPlainAsTyped(true);
              setPlain(next);
            }}
          />
          <PlainActiveBar
            filters={plain}
            count={plainActive && guideQuery.isSuccess ? plainFound.results.length : null}
            timeLines={plainTimeLines(plain, { now: plainNow, timeZone: guideTimeZone }, cityName)}
            onRemove={(id) => {
              setPlainAsTyped(false);
              setPlain(removePlainChip(plain, id));
            }}
            onClear={() => {
              setPlainTyped(null);
              setPlainAsTyped(false);
              setPlain(EMPTY_PLAIN_FILTERS);
            }}
          />
          <div className="flex min-h-10 items-center gap-2">
            <p className="min-w-0 flex-1 text-[13px] text-muted-foreground" data-testid="add-item-target">
              {targetLine}
            </p>
            {target?.dayNumber ? (
              <select
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                className="h-10 w-[96px] rounded-md border bg-transparent px-2 text-[13px]"
                data-testid="add-item-hour"
                aria-label="Time"
              >
                <option value="">No time</option>
                {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pt-2">
        {plainActive ? (
          guideQuery.isLoading ? (
            <div className="space-y-2" data-testid="add-item-plain-loading">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)}
            </div>
          ) : guideQuery.isError ? (
            <div className="rounded-lg border border-border p-4" data-testid="add-item-plain-error">
              <p className="text-[13px] text-[color:var(--coral-text)]">That didn't load.</p>
              <Button type="button" variant="ghost" className="mt-2 px-0" onClick={() => void guideQuery.refetch()}>Retry</Button>
            </div>
          ) : plainFound.results.length > 0 ? (
            <div data-testid="add-item-plain-results">
              <p className="text-[12px] font-medium text-muted-foreground">{PLS_DRAFT_COPY.fromGuide(cityName)}</p>
              <ul className="divide-y divide-border">
                {plainFound.results.map((item) => (
                  <PlainResultRow
                    key={item.id}
                    item={item}
                    matches={matchParts(plain)}
                    addLabel={added === item.id ? "Added" : addLabel}
                    busy={addPlain.isPending}
                    onAdd={(picked) => addPlain.mutate(picked)}
                  />
                ))}
              </ul>
            </div>
          ) : (
            <PlainZeroMatch filters={plain} options={plainFound.options} city={cityName} typed={plainTyped} onPick={(option) => { setPlainAsTyped(false); setPlain(option.filters); }} />
          )
        ) : resultsQuery.isLoading ? (
          <div className="space-y-2" data-testid="add-item-loading">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)}
          </div>
        ) : resultsQuery.isError ? (
          <div className="rounded-lg border border-border p-4" data-testid="add-item-error">
            <p className="text-[13px] text-[color:var(--coral-text)]">That didn't load.</p>
            <Button type="button" variant="ghost" className="mt-2 px-0" onClick={() => void resultsQuery.refetch()}>Retry</Button>
          </div>
        ) : results.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground" data-testid="add-item-empty">
            No results found. Try adjusting your filters.
          </p>
        ) : (
          <div className="divide-y" data-testid="add-item-results">
            {results.map((result) => {
              const Icon = itemTypeIcon(result);
              const area = serviceLocationLine(result.address) || serviceLocationLine(result.city);
              const meta = [result.category, area].filter(Boolean).join(" \u00B7 ");
              return (
                <div key={`${result.source ?? "row"}-${result.id}`} className="flex min-h-16 items-center gap-2 py-2" data-testid="add-item-row">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px]" style={{ backgroundColor: "var(--r3-board-fill)", color: "var(--r3-board-ink)" }}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">{result.name || "Untitled"}</p>
                    {meta ? <p className="truncate text-[12px] text-muted-foreground">{meta}</p> : null}
                    {result.source === "google" ? <p className="text-[11px] text-muted-foreground">From Google</p> : null}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-11 shrink-0 px-3 sm:h-8"
                    disabled={add.isPending}
                    onClick={() => add.mutate(result)}
                    data-testid={`add-item-add-${result.id}`}
                  >
                    {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : added === result.id ? <Check className="h-3.5 w-3.5" /> : "Add"}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
        </div>

        {addError ? (
          <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="add-item-save-error">That didn't save.</p>
        ) : null}
        {source === "platform" ? (
          <Button
            type="button"
            variant="ghost"
            className="mt-3 w-full"
            onClick={() => setSource("all")}
            data-testid="add-item-google"
          >
            <Plus className="mr-1 h-4 w-4" /> Search Google for more
          </Button>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
