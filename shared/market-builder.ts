/** Market Builder P4 shared vocabulary and the one active-build status set. */
export const ACTIVE_BUILD_STATUSES = ["queued", "running", "paused_budget", "paused_error", "awaiting_gate"] as const;
export const MARKET_BUILD_STATUSES = [...ACTIVE_BUILD_STATUSES, "done", "cancelled", "failed"] as const;
export const MARKET_BUILD_STEP_STATUSES = ["pending", "running", "done", "failed", "dead"] as const;
export const MARKET_BUILD_DEFAULT_BUDGET_USD = 25;
export const MARKET_BUILD_STEP_LEASE_MS = 10 * 60_000;
export const MARKET_BUILD_MAX_ATTEMPTS = 5;
export const MARKET_BUILD_INLINE_SLEEP_MAX_MS = 30_000;

export type ActiveBuildStatus = (typeof ACTIVE_BUILD_STATUSES)[number];
export type MarketBuildStatus = (typeof MARKET_BUILD_STATUSES)[number];
export type MarketBuildStepStatus = (typeof MARKET_BUILD_STEP_STATUSES)[number];

/** ONE market-slug rule for queue.ts, the timezone cache and invalidation. */
export function slugifyMarket(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
