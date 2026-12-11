/**
 * "Interested": the client's reads and writes. Every card asks for its own event; the asks made in the same
 * moment go out as ONE request to GET /api/interests/summary.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { INTEREST_SUMMARY_MAX_ITEMS, interestKey, type InterestRef, type InterestSummary } from "@shared/content-interests";
import { apiRequest } from "@/lib/queryClient";
import { emptyInterestSummary, interestSummaryPath, withMine } from "@/lib/content-interests";

interface Waiter {
  ref: InterestRef;
  resolve: (summary: InterestSummary) => void;
  reject: (err: unknown) => void;
}

const waiting = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush(): Promise<void> {
  timer = null;
  const batch = Array.from(waiting.values());
  waiting.clear();
  for (let i = 0; i < batch.length; i += INTEREST_SUMMARY_MAX_ITEMS) {
    const part = batch.slice(i, i + INTEREST_SUMMARY_MAX_ITEMS);
    try {
      const res = await fetch(interestSummaryPath(part.map((w) => w[0].ref)), { credentials: "include" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { items?: InterestSummary[] };
      const byKey = new Map((body.items ?? []).map((s) => [interestKey(s), s]));
      for (const waiters of part) {
        const ref = waiters[0].ref;
        const answer = byKey.get(interestKey(ref)) ?? emptyInterestSummary(ref);
        for (const w of waiters) w.resolve(answer);
      }
    } catch (err) {
      for (const waiters of part) for (const w of waiters) w.reject(err);
    }
  }
}

/** One event's answer, folded into the next batched request. */
export function loadInterestSummary(ref: InterestRef): Promise<InterestSummary> {
  return new Promise((resolve, reject) => {
    const key = interestKey(ref);
    const list = waiting.get(key) ?? [];
    list.push({ ref, resolve, reject });
    waiting.set(key, list);
    if (!timer) timer = setTimeout(() => void flush(), 25);
  });
}

export function interestQueryKey(ref: InterestRef, viewer: string | null): readonly unknown[] {
  return ["interest-summary", interestKey(ref), viewer ?? "anon"];
}

/** The answer for one event. `viewer` is only a cache key, so a sign-in reads again; the server reads the session. */
export function useInterestSummary(ref: InterestRef | null, viewer: string | null) {
  return useQuery<InterestSummary>({
    queryKey: ref ? interestQueryKey(ref, viewer) : ["interest-summary", "none"],
    enabled: !!ref,
    queryFn: () => loadInterestSummary(ref!),
    staleTime: 60_000,
    retry: false,
  });
}

/** Mark or unmark. The heart flips at once; the total is read again from the server, never guessed. */
export function useToggleInterest(ref: InterestRef | null, viewer: string | null, city: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      if (!ref) throw new Error("no event");
      if (on) await apiRequest("POST", "/api/interests", { contentType: ref.contentType, contentId: ref.contentId, ...(city ? { city } : {}) });
      else await apiRequest("DELETE", `/api/interests/${ref.contentType}/${encodeURIComponent(ref.contentId)}`);
      return on;
    },
    onMutate: async (on: boolean) => {
      if (!ref) return { before: undefined };
      const key = interestQueryKey(ref, viewer);
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<InterestSummary>(key);
      queryClient.setQueryData<InterestSummary>(key, withMine(before, ref, on));
      return { before };
    },
    onError: (_err, _on, ctx) => {
      if (ref) queryClient.setQueryData(interestQueryKey(ref, viewer), ctx?.before);
    },
    onSettled: () => {
      if (ref) void queryClient.invalidateQueries({ queryKey: interestQueryKey(ref, viewer) });
    },
  });
}
