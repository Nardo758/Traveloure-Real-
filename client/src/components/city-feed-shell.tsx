import { useQuery } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { R3TopBar, type BarPlan } from "@/components/r3/TopBar";
import { SignedInTripStrip } from "@/components/browse-shell";
import { useAuth } from "@/hooks/use-auth";
import { useActivePlan } from "@/hooks/use-active-plan";

/**
 * The city feed's signed-in frame. It keeps the V24 bar and the Trip Strip from the browse
 * surfaces, but it does not mount the old console sidebar. A guest keeps the public Layout,
 * exactly as BrowseShell did.
 */
export function CityFeedShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const signedIn = !isLoading && !!user;
  const { active } = useActivePlan();
  const { data: barPlans } = useQuery<BarPlan[]>({
    queryKey: ["/api/trips"],
    enabled: signedIn,
  });

  if (!signedIn) return <Layout>{children}</Layout>;

  const plans = barPlans ?? [];
  const activeId = active?.id ?? null;
  const plan =
    (activeId ? plans.find((p) => p.id === activeId) : null) ??
    (active
      ? {
          id: active.id,
          destination: active.destination,
          startDate: active.startDate,
          endDate: active.endDate,
          datesConfirmedAt: active.datesConfirmedAt,
        }
      : null);

  return (
    <div className="min-h-screen" data-testid="city-feed-shell">
      <R3TopBar tone="site" plan={plan} plans={plans} tripId={activeId} />
      <SignedInTripStrip />
      {children}
    </div>
  );
}
