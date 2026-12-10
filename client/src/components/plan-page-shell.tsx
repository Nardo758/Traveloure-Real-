import { EALayout } from "@/components/ea-layout";
import { AccountShell } from "@/components/account-shell";
import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";

/**
 * The plan page owns its V24 bar (the R3 planning surface mounts it). An executive assistant
 * building a client's plan stays in the EA workspace. No traveler branch mounts the old shell.
 */
export function PlanPageShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const [path] = useLocation();
  if (isLoading) return <>{children}</>;
  if (user?.role === "executive_assistant") {
    return <EALayout title="Plan">{children}</EALayout>;
  }
  if (path === "/plans/past") return <AccountShell>{children}</AccountShell>;
  return <>{children}</>;
}
