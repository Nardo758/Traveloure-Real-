import { useQuery } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { R3TopBar, type BarPlan } from "@/components/r3/TopBar";
import { SignedInTripStrip } from "@/components/signed-in-trip-strip";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { useAuth } from "@/hooks/use-auth";
import { useTravelerHomePath } from "@/hooks/use-traveler-home";
import { travelerHomePlanId } from "@/lib/traveler-home";

/**
 * The city feed's signed-in frame. It keeps the V24 bar and the Trip Strip from the browse
 * surfaces, but it does not mount the old console sidebar. A guest keeps the public Layout,
 * exactly as BrowseShell did.
 */
export function CityFeedShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const signedIn = !isLoading && !!user;
  const homePath = useTravelerHomePath();
  const homeId = travelerHomePlanId(homePath);
  const { data: barPlans } = useQuery<BarPlan[]>({
    queryKey: ["/api/trips"],
    enabled: signedIn,
  });

  if (!signedIn) return <Layout>{children}</Layout>;

  const plans = barPlans ?? [];
  const plan = homeId ? plans.find((p) => p.id === homeId) ?? { id: homeId } : null;

  return (
    <div className="min-h-screen" data-testid="city-feed-shell">
      <R3TopBar tone="site" plan={plan} plans={plans} tripId={homeId} />
      <PaymentMethodSetupGate placement="band" tone="site" />
      <SignedInTripStrip bound={homeId} />
      {children}
    </div>
  );
}
