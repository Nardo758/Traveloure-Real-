// Role vocabulary comes from the ONE canonical module (shared/roles.ts) — do not
// re-declare role lists here (the role-vocabulary audit found five divergent copies).
import { isEarnerRole, isExpertRole, isProviderRole, isAdminRole } from "@shared/roles";

export function getRoleHomePath(role: string): string {
  if (isExpertRole(role)) return "/expert/dashboard";
  if (isProviderRole(role)) return "/provider/dashboard";
  if (role === "executive_assistant") return "/ea/dashboard";
  if (isAdminRole(role)) return "/admin/dashboard";
  // R974: a traveler lands on the traveler home, never the old console.
  return "/";
}

export function userHasRequiredRole(userRole: string, requiredRole: string): boolean {
  if (isAdminRole(userRole)) return true;
  // "expert" / "provider" here are CLIENT ROUTING TOKENS (ProtectedRoute requiredRole),
  // not stored roles — they expand to the canonical role families.
  if (requiredRole === "expert") return isExpertRole(userRole);
  if (requiredRole === "provider") return isProviderRole(userRole);
  // "earner" = either family (EX-1): a listing page both consoles link to. The server's
  // ownership check stays the gate; this only stops an owner being shown "Access Denied".
  if (requiredRole === "earner") return isEarnerRole(userRole);
  if (requiredRole === "executive_assistant") return userRole === "executive_assistant";
  return userRole === requiredRole;
}
