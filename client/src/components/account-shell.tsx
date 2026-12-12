import { useQuery } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { AccountR3TopBar } from "@/components/r3/AccountTopBar";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { useAuth } from "@/hooks/use-auth";
import type { BarPlan } from "@/components/r3/TopBar";

/**
 * The traveler account shell: the V24 bar with the account menu, the in-flow payment band,
 * and the page. No sidebar, no Trip Strip. A guest keeps the public Layout.
 */
export function AccountShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const signedIn = !isLoading && !!user;
  const { data: plans } = useQuery<BarPlan[]>({
    queryKey: ["/api/trips"],
    enabled: signedIn,
  });
  if (!signedIn) return <Layout>{children}</Layout>;
  return (
    <div className="min-h-screen" data-testid="account-shell">
      <AccountR3TopBar plans={plans ?? []} />
      <PaymentMethodSetupGate placement="band" tone="site" />
      <main>{children}</main>
    </div>
  );
}
