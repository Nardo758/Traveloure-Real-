import { useActivePlan } from "@/hooks/use-active-plan";
import { useAuth } from "@/hooks/use-auth";
import { travelerHome } from "@/lib/traveler-home";

/** `travelerHome()` with the session and plan list already resolved. Null while the list is loading. */
export function useTravelerHomePath(): string | null {
  const { user, isLoading: authLoading } = useAuth();
  const { trips, bound, loading } = useActivePlan();
  if (authLoading) return null;
  if (!user) return "/";
  if (loading) return null;
  if (trips === null) return "/?start=1";
  return travelerHome(trips, bound);
}
