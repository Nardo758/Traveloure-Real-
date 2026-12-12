import { Request, Response, NextFunction } from "express";
import { logger } from "./logger";
import { runModerationSchedule } from "../automations/moderation/runtime";
import { sha256Hex } from "@shared/plan-share";

interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
  handler?: (req: Request, res: Response) => void;
  /**
   * What the BLOCK log calls the request. Defaults to `req.path`, which is byte-identical for every
   * pre-existing caller. A token-scoped limiter passes a redacted path so a live read grant (e.g.
   * `/api/plan-share/<token>`) never reaches a log file.
   */
  describePath?: (req: Request) => string;
}

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

class InMemoryRateLimiter {
  private store: Map<string, RateLimitEntry> = new Map();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => {
      void runModerationSchedule("moderation.rate-limiter-cleanup", "rate-limiter-cleanup", () => this.cleanup());
    }, 60000);
    // .unref() so this housekeeping timer never by itself holds the event loop open.
    // Without it the process cannot exit on its own — which surfaces as hanging test
    // runs and a delayed graceful shutdown, not as a user-visible bug. The sweep is
    // pure cache eviction; there is nothing to finish before exit.
    this.cleanupInterval.unref?.();
  }

  private cleanup(): void {
    const now = Date.now();
    const entries = Array.from(this.store.entries());
    for (const [key, entry] of entries) {
      if (entry.resetTime < now) {
        this.store.delete(key);
      }
    }
  }

  increment(key: string, windowMs: number): { count: number; resetTime: number } {
    const now = Date.now();
    const existing = this.store.get(key);

    if (!existing || existing.resetTime < now) {
      const entry = { count: 1, resetTime: now + windowMs };
      this.store.set(key, entry);
      return entry;
    }

    existing.count += 1;
    return existing;
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.store.clear();
  }

  resetPrefix(prefix: string): void {
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

const limiterStore = new InMemoryRateLimiter();

export function createRateLimiter(config: RateLimitConfig) {
  const {
    windowMs,
    maxRequests,
    keyGenerator = (req) => req.ip || "unknown",
    skip = () => false,
    handler = (req, res) => {
      res.status(429).json({
        error: "Too Many Requests",
        message: `Rate limit exceeded. Try again in ${Math.ceil(windowMs / 1000)} seconds.`,
        retryAfter: Math.ceil(windowMs / 1000),
      });
    },
    describePath = (req) => req.path,
  } = config;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (skip(req)) {
      next();
      return;
    }

    const key = keyGenerator(req);
    const { count, resetTime } = limiterStore.increment(key, windowMs);
    const remaining = Math.max(0, maxRequests - count);

    res.setHeader("X-RateLimit-Limit", maxRequests.toString());
    res.setHeader("X-RateLimit-Remaining", remaining.toString());
    res.setHeader("X-RateLimit-Reset", Math.ceil(resetTime / 1000).toString());

    if (count > maxRequests) {
      logger.warn(
        { ip: req.ip, path: describePath(req), count, limit: maxRequests },
        "Rate limit exceeded"
      );
      handler(req, res);
      return;
    }

    next();
  };
}

/**
 * Is this request coming from loopback (127.0.0.1 / ::1 / ::ffff:127.0.0.1)?
 * Loopback is not spoofable from off-box: it is the socket's real peer address,
 * not a header. (Express only derives `req.ip` from X-Forwarded-For when
 * `trust proxy` is enabled, and even then the leftmost hop is a public address.)
 */
function isLoopback(req: Request): boolean {
  const ip = req.ip ?? "";
  return ip === "127.0.0.1" || ip === "::1" || ip.endsWith(":127.0.0.1");
}

/**
 * THE CI ESCAPE HATCH — one predicate, used by every limiter a CI gate can trip.
 *
 * CI Playwright gates drive hundreds of same-IP localhost requests per run (every
 * page load fans out many /api calls from 127.0.0.1, and the journey suite mints a
 * fresh registered user per test), which trips per-IP caps and 429s late tests.
 * The harness sets RATE_LIMIT_LOOPBACK_SKIP=1 to exempt loopback ONLY.
 * NEVER set this in production.
 *
 * WHY THIS IS SHARED (Journey Wave 1 fix): `authRateLimiter` used to gate its
 * loopback exemption on `NODE_ENV !== "production"` instead of reading this flag.
 * The journey-suite workflow boots the PRODUCTION bundle with NODE_ENV=production
 * (that is the point — it tests the real bundle) and dutifully sets
 * RATE_LIMIT_LOOPBACK_SKIP=1, which the auth limiter then ignored. Result: the
 * 11th POST /api/auth/register in a run got a 429 carrying the limiter's full
 * fifteen-minute retry-after, and
 * every journey after it failed inside registerUser. A documented escape hatch
 * that only half the limiters honour is worse than none — so it lives here once.
 */
function loopbackSkip(req: Request): boolean {
  return process.env.RATE_LIMIT_LOOPBACK_SKIP === "1" && isLoopback(req);
}

/**
 * The slip's own plan read, `GET /api/trips/:tripId/plancard` (smoke 7, ledger
 * `2026-10-03-no-ward-pins`). While a draft's place facts are being checked the slip re-reads it
 * every 2 s (`plancard-refetch`), which on its own spent a third of the general per-IP budget and,
 * with the page's other reads, tipped a traveler into a 429 on their own plan. It is therefore NOT
 * counted against the general budget and has its own (`plancardReadRateLimiter`): generous enough
 * for the poll and a couple of open tabs, still a ceiling. Path relative to the `/api` mount.
 */
export function isPlancardRead(req: Pick<Request, "method" | "path">): boolean {
  return req.method === "GET" && /^\/trips\/[^/]+\/plancard\/?$/.test(req.path);
}

/**
 * TB2.6 (round 2, Leon Nov 10, 2026): the public listing search, `GET /api/discover` (the Kyoto feed's theme filter
 * and the services browse). Every theme toggle is one request, and the location page's own reads already spend most of
 * the general per-IP budget, so a few toggles tipped a visitor into a 429 on a public page. It is NOT counted against
 * the general budget and has its own (`discoverReadRateLimiter`), sized for toggling with the client's 300 ms debounce
 * (`DISCOVER_THEME_DEBOUNCE_MS`): at most ~3 requests/s sustained ⇒ 60/min is twenty seconds of continuous toggling.
 * The location payload (`/api/discover/location/:city`) and the tile panel are NOT this read and stay general.
 * Path relative to the `/api` mount.
 */
export function isDiscoverRead(req: Pick<Request, "method" | "path">): boolean {
  return req.method === "GET" && /^\/discover\/?$/.test(req.path);
}


export const generalRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 100,
  keyGenerator: (req) => `general:${req.ip || "unknown"}`,
  skip: (req) => loopbackSkip(req) || isPlancardRead(req) || isDiscoverRead(req),
});


export const DISCOVER_READ_MAX_PER_MINUTE = 60;

export const discoverReadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: DISCOVER_READ_MAX_PER_MINUTE,
  keyGenerator: (req) => `discover:${req.ip || "unknown"}`,
  skip: (req) => !isDiscoverRead(req) || loopbackSkip(req),
});

export const plancardReadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 180,
  keyGenerator: (req) => `plancard:${req.ip || "unknown"}`,
  skip: (req) => !isPlancardRead(req) || loopbackSkip(req),
});

export const aiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  keyGenerator: (req) => `ai:${req.ip || "unknown"}`,
});

export const searchRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyGenerator: (req) => `search:${req.ip || "unknown"}`,
});

/**
 * Verification letters (public resend, signed-in resend, change-email).
 * Separate from authRateLimiter: that limiter skips loopback whenever NODE_ENV
 * is not production, which would make the cap untestable on the CI login job.
 * This one skips loopback only when RATE_LIMIT_LOOPBACK_SKIP=1. The key includes
 * the path, so the three routes do not share a bucket. The 6th request in a
 * window is 429. It does not look at the email, so the limit is the same
 * whether or not an account exists.
 */
export const verificationEmailRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyGenerator: (req) => `verify-email:${req.ip || "unknown"}:${req.path}`,
  skip: (req) => loopbackSkip(req),
});

/** Test-only. Clears verification-email buckets so a suite can start from zero. */
export function resetRateLimitKeysForTests(prefix: string): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("resetRateLimitKeysForTests is test-only");
  }
  limiterStore.resetPrefix(prefix);
}

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyGenerator: (req) => `auth:${req.ip || "unknown"}:${req.path}`,
  skip: (req) => {
    if (req.method === "GET") return true;
    // Loopback in a non-production boot (dev + the dev-mode E2E gates).
    if (process.env.NODE_ENV !== "production" && isLoopback(req)) return true;
    // Loopback in a PRODUCTION-bundle CI boot (journey-suite): the same documented
    // escape hatch every other limiter honours. Without this the 10-per-15-minutes
    // cap 429s POST /api/auth/register partway through a suite run. See loopbackSkip.
    return loopbackSkip(req);
  },
});

export const strictRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 5,
  keyGenerator: (req) => `strict:${req.ip || "unknown"}:${req.path}`,
  skip: (req) => (process.env.NODE_ENV !== "production" && isLoopback(req)) || loopbackSkip(req),
});

export const adminRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyGenerator: (req) => `admin:${req.ip || "unknown"}`,
  skip: (req) => (process.env.NODE_ENV !== "production" && isLoopback(req)) || loopbackSkip(req),
});

export const heavyReadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyGenerator: (req) => `heavy:${req.ip || "unknown"}`,
});

export const leadRoutingRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 20,
  keyGenerator: (req) => `lead:${req.ip || "unknown"}`,
});

/**
 * The PUBLIC plan read (ledger `2026-12-08-plan-share-rsvp`, design 5.2). Two limits, both keyed so
 * the token is never logged:
 *   - `planShareProbeRateLimiter` is the generous IP-only cap against token guessing (120 / 10 min);
 *   - `planShareReadRateLimiter` is the per-IP-plus-token cap (60 / 10 min, the guest-invite numbers).
 * `describePath` replaces the token with `[token]` in the block log; `req.path` would otherwise write
 * a live read grant into the log. Existing limiters keep their default `req.path` unchanged.
 */
export const PLAN_SHARE_READ_MAX_PER_10_MIN = 60;
export const PLAN_SHARE_PROBE_MAX_PER_10_MIN = 120;

export const planShareProbeRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: PLAN_SHARE_PROBE_MAX_PER_10_MIN,
  keyGenerator: (req) => `plan-share-probe:${req.ip || "unknown"}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]",
});

export const planShareReadRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: PLAN_SHARE_READ_MAX_PER_10_MIN,
  keyGenerator: (req) => `plan-share-read:${req.ip || "unknown"}:${String(req.params?.token ?? "")}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]",
});

/**
 * The friend RSVP POST (design 5.2). Two limits run first: a generous per-IP hourly cap, then the
 * per-IP-plus-token cap. The block log names neither the token nor the body.
 */
export const PLAN_SHARE_RSVP_MAX_PER_10_MIN = 10;
export const PLAN_SHARE_RSVP_IP_MAX_PER_HOUR = 30;

export const planShareRsvpRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: PLAN_SHARE_RSVP_MAX_PER_10_MIN,
  keyGenerator: (req) => `plan-share-rsvp:${req.ip || "unknown"}:${String(req.params?.token ?? "")}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]/rsvp",
});

export const planShareRsvpIpRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: PLAN_SHARE_RSVP_IP_MAX_PER_HOUR,
  keyGenerator: (req) => `plan-share-rsvp-ip:${req.ip || "unknown"}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]/rsvp",
});

/**
 * The date poll's guest rails (ruling Q9: the same limits as replies, in buckets of their own so a vote never
 * spends a reply's allowance). The block log names neither the token nor the body.
 */
export const planDatePollVoteRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: PLAN_SHARE_RSVP_MAX_PER_10_MIN,
  keyGenerator: (req) => `plan-date-poll-vote:${req.ip || "unknown"}:${String(req.params?.token ?? "")}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]/date-poll/votes",
});

export const planDatePollVoteIpRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: PLAN_SHARE_RSVP_IP_MAX_PER_HOUR,
  keyGenerator: (req) => `plan-date-poll-vote-ip:${req.ip || "unknown"}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]/date-poll/votes",
});

export const planDatePollMineRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  keyGenerator: (req) =>
    `plan-date-poll-mine:${sha256Hex(String(req.get("X-Plan-Share-Manage") ?? req.ip ?? "unknown"))}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/[token]/date-poll/votes",
});

/** "Interested" marks (migration 488): one signed-in person, keyed by the session's user, never a body value. */
export const contentInterestMarkRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 120,
  keyGenerator: (req) => `content-interest-mark:${String((req as any).user?.claims?.sub ?? (req as any).user?.id ?? req.ip ?? "unknown")}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/interests",
});

/** The batched interest read behind the feed. Public, so keyed by address. */
export const contentInterestReadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  keyGenerator: (req) => `content-interest-read:${sha256Hex(String(req.ip ?? "unknown"))}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/interests/summary",
});

/**
 * The friend's own-reply rails (GET/PUT/DELETE `/api/plan-share/rsvps/mine`). The key rides in the
 * `X-Plan-Share-Manage` header, never in the path, and the limiter bucket is keyed by its hash so
 * the raw key is never a map key either.
 */
export const planShareMineRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  keyGenerator: (req) =>
    `plan-share-mine:${sha256Hex(String(req.get("X-Plan-Share-Manage") ?? req.ip ?? "unknown"))}`,
  skip: (req) => loopbackSkip(req),
  describePath: () => "/api/plan-share/rsvps/mine",
});
