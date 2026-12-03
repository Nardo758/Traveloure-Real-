/**
 * THE EXPERT DOOR — the rails (ledger `2026-09-29-expert-door`).
 *
 *   GET /api/trips/:tripId/expert-help                 the "How much help do you want?" card: a band per level
 *   GET /api/trips/:tripId/expert-help/picker?level=   the gated experts who offer that level in the plan's market
 *   GET /api/expert-availability?city=                 SH-1 item 11: may a page offer "ask an expert" here? (public)
 *
 * Owner or delegate only; anything else is ONE 404 (LD 40). Every figure is the server's (§E4). The
 * request itself is the EXISTING storefront rail (`POST /api/expert-booking-requests`), and the door's
 * funnel rows ride the ONE client event rail (`POST /api/trips/:tripId/slip-events`).
 */
import { Router } from "express";
import { sql } from "drizzle-orm";
import { isAuthenticated } from "../replit_integrations/auth";
import { getUserId } from "../utils/auth";
import { isHelpLevel } from "@shared/expert-door";
import { EXPERT_HOOK_CITIES_SETTING } from "@shared/expert-hook";
import { ExpertDoorError, expertHelpOverview, expertPicker } from "../services/expert-door.service";
import { anyMarketHasExperts, expertAvailabilityForMarket } from "../services/expert-hook.service";
import { resolveMarketSlug } from "../services/trend-engine/operating-markets";
import { invalidatePlatformFlagCache } from "../services/platform-flags";
import { db } from "../db";

const router = Router();

function fail(res: any, err: unknown, what: string) {
  if (err instanceof ExpertDoorError) return res.status(err.status).json({ code: err.code, message: err.message });
  console.error(`[expert-door] ${what} failed:`, err);
  return res.status(500).json({ message: "Something went wrong finding a local expert" });
}

router.get("/api/trips/:tripId/expert-help", isAuthenticated, async (req: any, res) => {
  try {
    res.json(await expertHelpOverview(req.params.tripId, getUserId(req)));
  } catch (err) {
    fail(res, err, "overview");
  }
});

router.get("/api/trips/:tripId/expert-help/picker", isAuthenticated, async (req: any, res) => {
  const level = req.query.level;
  if (!isHelpLevel(level)) return res.status(400).json({ code: "invalid_level", message: "That isn't a level of help this plan offers" });
  try {
    res.json(await expertPicker(req.params.tripId, getUserId(req), level));
  } catch (err) {
    fail(res, err, "picker");
  }
});

/**
 * SH-1 item 11 (rulings Q11.1–Q11.3). Every expert call-to-action asks this before it draws. With a city: the city's
 * market answers through the ONE rule the in-plan hook uses (`expertAvailabilityForMarket`). With no city: yes when any
 * switched-on market answers yes. An unknown city or any failure answers no — a hidden button is the safe failure.
 * The answer is a bare boolean: no expert, no count, no user id. Cached for a minute per market.
 * (Not under /api/experts/, where `/api/experts/:id` would answer first.)
 */
const AVAILABILITY_TTL_MS = 60_000;
const availabilityCache = new Map<string, { at: number; available: boolean }>();

export function resetExpertAvailabilityCache() {
  availabilityCache.clear();
}

/**
 * The `expert_hook_cities` row's own write instant, or null when the row is absent.
 *
 * The switch is written OUT OF PROCESS as well as by the admin PATCH: the Playwright/e2e fixtures UPSERT it by SQL
 * (`updated_at = NOW()`) because they hold no admin session, and no other process can call the in-process reset.
 * Comparing this instant with the cache entry's `at` is what makes such a write visible on the next GET.
 */
async function expertHookCitiesUpdatedAt(): Promise<number | null> {
  const result = await db.execute(sql`
    SELECT updated_at FROM platform_settings WHERE setting_key = ${EXPERT_HOOK_CITIES_SETTING} LIMIT 1
  `);
  const row = ((result as any).rows ?? [])[0] as { updated_at?: Date | string | null } | undefined;
  if (!row?.updated_at) return null;
  const at = new Date(row.updated_at).getTime();
  return Number.isFinite(at) ? at : null;
}

/**
 * A cached answer is current only while the setting has not been written since it was cached, and while a removed
 * row's answer stays "no" (a missing row is switch-off; it must never keep a stale yes).
 */
function availabilityCacheHitIsCurrent(hit: { at: number; available: boolean }, settingAt: number | null): boolean {
  if (settingAt === null) return hit.available === false;
  return settingAt <= hit.at;
}

router.get("/api/expert-availability", async (req, res) => {
  const raw = typeof req.query.city === "string" ? req.query.city.trim().slice(0, 120) : "";
  const key = raw ? resolveMarketSlug(raw) : "*";
  if (!key) return res.json({ available: false });
  const hit = availabilityCache.get(key);
  if (hit && Date.now() - hit.at < AVAILABILITY_TTL_MS) {
    // One indexed PK lookup keeps the cached answer honest; the expensive chooser work stays behind the 60s TTL.
    let settingAt: number | null | undefined;
    try {
      settingAt = await expertHookCitiesUpdatedAt();
    } catch {
      // Probe failed: serve the cached answer rather than break the door on a transient read error.
      settingAt = undefined;
    }
    if (settingAt === undefined) return res.json({ available: hit.available });
    if (availabilityCacheHitIsCurrent(hit, settingAt)) return res.json({ available: hit.available });
    availabilityCache.delete(key);
    // The answer also reads the 15s platform-flag cache. A write we just detected must not be masked by a flag value
    // read before it — otherwise the recompute below could cache a stale "no" for a further 60s.
    invalidatePlatformFlagCache(EXPERT_HOOK_CITIES_SETTING);
  }
  // `at` is taken before the compute: a setting write that lands mid-compute is then newer than this entry and the
  // next GET recomputes, instead of the write being invisible for a full TTL.
  const cachedAt = Date.now();
  let available = false;
  try {
    available = key === "*" ? await anyMarketHasExperts() : (await expertAvailabilityForMarket(key)).canAsk;
  } catch (err: any) {
    console.warn(`[expert-availability] ${key}: answered no: ${String(err?.message ?? err).slice(0, 200)}`);
    return res.json({ available: false });
  }
  availabilityCache.set(key, { at: cachedAt, available });
  res.json({ available });
});

export default router;
