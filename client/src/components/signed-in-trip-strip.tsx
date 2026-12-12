import { TripStrip } from "@/components/trip/trip-strip";
import { useActivePlan } from "@/hooks/use-active-plan";
import { headerDatesTarget, headerPlanState } from "@/lib/header-plan";

/**
 * The Trip Strip on the signed-in browse surfaces. The strip ruling (ledger
 * `2026-11-11-cutlist1-strip-one-plan-surface`) draws it for a signed-in member.
 * Same inputs, same ONE rule as the public layout's signed-in arm: `useActivePlan`
 * and `headerPlanState` / `headerDatesTarget`; no guest read.
 */
export function SignedInTripStrip({ bound: forcedBound }: { bound?: string | null } = {}) {
  const { trips, bound, loading } = useActivePlan();
  const effectiveBound = forcedBound !== undefined ? forcedBound : bound;
  const planState = headerPlanState({
    isSignedIn: true,
    guestStatus: "idle",
    guestPlan: null,
    trips: loading ? undefined : (trips ?? []),
    bound: effectiveBound,
  });
  const datesTarget = headerDatesTarget(planState, { guestPlan: null, trips: trips ?? null, bound: effectiveBound });
  return <TripStrip planState={planState} datesTarget={datesTarget} signedIn />;
}
