import { R3TopBar, type BarPlan } from "@/components/r3/TopBar";
import { useTravelerHomePath } from "@/hooks/use-traveler-home";
import { travelerHomePlanId } from "@/lib/traveler-home";

/** The account-shell bar: its plan is the same one travelerHome() lands on. */
export function AccountR3TopBar({ plans }: { plans: BarPlan[] }) {
  const homePath = useTravelerHomePath();
  const tripId = travelerHomePlanId(homePath);
  const plan = tripId ? plans.find((p) => p.id === tripId) ?? { id: tripId } : null;
  return <R3TopBar tone="site" tripId={tripId} plan={plan} plans={plans} />;
}
