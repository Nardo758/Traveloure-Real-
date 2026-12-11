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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  destination: string | null;
  target: AddItemTarget | null;
  /** The plan's one event, when it has exactly one. Null leaves the add unchanged. */
  userExperienceId?: string | null;
}) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [source, setSource] = useState<"platform" | "all">("platform");
  const [hour, setHour] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const [addError, setAddError] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) {
      setSource("platform");
      setHour(target?.dayNumber && target.startTime ? target.startTime : "");
      setAddError(false);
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
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search places"
              className="h-11 pl-9"
              data-testid="add-item-search"
            />
          </div>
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
        {resultsQuery.isLoading ? (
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
