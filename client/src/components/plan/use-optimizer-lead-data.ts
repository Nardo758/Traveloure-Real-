/**
 * THE OPTIMIZER LEAD'S ONE DATA SOURCE (R321, S11-8; §18 rule 1).
 *
 * `OptimizerLead` mounts in two places — the slip's Build card and the versions board's no-run
 * slot. The board passed `findings={undefined}` and read the fee under a DIFFERENT query key, so
 * the same plan showed two findings on the slip and none on the board (smoke 11). Both mounts now
 * read the SAME three queries through this hook: the free preview, the fee quote, and the
 * plancard's realised delta. Fail-soft as before: a refused read renders nothing, never a zero (§13).
 */
import { useQuery } from "@tanstack/react-query";
import type { OptimizationFeeQuote, TripOptimizationPreview } from "@/lib/optimization-preview";

export interface OptimizerLeadData {
  findings: NonNullable<TripOptimizationPreview["findings"]> | undefined;
  /** P0-d item 1: the preview's leg coverage and routed-plan answer, read beside the findings. */
  coverage: TripOptimizationPreview["coverage"];
  routedPlan: boolean | undefined;
  /** PLAN-2 lane 4 (W9/W10): the preview read's own state — a slow or failed read is drawn, never silently absent. */
  previewLoading: boolean;
  previewFailed: boolean;
  retryPreview: () => void;
  hasPricedItems: boolean;
  fee: OptimizationFeeQuote | null;
    /** U8b follow-up: the quote can be re-read when the pay panel opens. */
    feeFetching: boolean;
    /** U8b: re-reads the quote and reports whether THAT read worked (throwOnError, so cached data cannot mask it). */
    refetchFee: () => Promise<boolean>;
  realised: unknown | null;
}

export function useOptimizerLeadData(tripId: string, enabled: boolean): OptimizerLeadData {
  const { data: preview, isLoading: previewLoading, isError: previewFailed, refetch: retryPreview } = useQuery<TripOptimizationPreview>({
    queryKey: ["/api/optimization-preview", { tripId }],
    enabled: enabled && !!tripId,
  });
  const { data: fee, isFetching: feeFetching, refetch: refetchFee } = useQuery<OptimizationFeeQuote>({
    queryKey: ["/api/optimization-fee", { tripId }],
    enabled: enabled && !!tripId,
  });
  // The realised delta after a paid run, from the plancard cache the mounting page already filled.
  const { data: plan } = useQuery<{ optimizationDelta?: unknown; lastOptimizedAt?: string | null }>({
    queryKey: [`/api/trips/${tripId}/plancard`],
    enabled: false,
  });
  return {
    findings: enabled ? preview?.findings : undefined,
    coverage: enabled ? preview?.coverage : undefined,
    routedPlan: enabled ? preview?.routedPlan : undefined,
    previewLoading: enabled && previewLoading,
    previewFailed: enabled && previewFailed,
    retryPreview: () => void retryPreview(),
    hasPricedItems: !!preview?.hasPricedItems,
    fee: enabled ? fee ?? null : null,
      feeFetching: enabled && feeFetching,
      refetchFee: async () => {
        try {
          // The RESULT's own status is the answer; retained cached data cannot make a failed read look successful.
          const result = await refetchFee({ throwOnError: true });
          return result.status !== "error" && !result.isError;
        } catch {
          return false;
        }
      },
    realised: plan?.lastOptimizedAt ? plan.optimizationDelta ?? null : null,
  };
}
