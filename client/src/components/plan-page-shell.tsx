import { useQuery } from "@tanstack/react-query";
import { EALayout } from "@/components/ea-layout";
import { AccountShell } from "@/components/account-shell";
import { R3TopBar, type BarPlan } from "@/components/r3/TopBar";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";
import { useTravelerHomePath } from "@/hooks/use-traveler-home";
import { travelerHomePlanId } from "@/lib/traveler-home";

/**
 * The plan page owns its content header. Every traveler plan page also keeps the V24
 * top bar and the in-flow payment band; the EA plan builder keeps the EA workspace.
 */
export function PlanPageShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const [path] = useLocation();
  const homeId = travelerHomePlanId(useTravelerHomePath());
  const tripId = /^\/plans\/([^/?]+)/.exec(path)?.[1] ?? homeId;
  const { data: plans } = useQuery<BarPlan[]>({
    queryKey: ["/api/trips"],
    enabled: !!user,
  });
  if (isLoading) return <>{children}</>;
  if (user?.role === "executive_assistant") {
    return <EALayout title="Plan">{children}</EALayout>;
  }
  if (path === "/plans/past") return <AccountShell>{children}</AccountShell>;
  const plan = tripId ? (plans ?? []).find((p) => p.id === tripId) ?? { id: tripId } : homeId ? { id: homeId } : null;
  return (
    <>
      <R3TopBar tone="planner" plan={plan} plans={plans ?? []} tripId={tripId ?? null} />
      <PaymentMethodSetupGate placement="band" tone="planner" />
      {children}
    </>
  );
}
