// Load .env first (dev machines; gitignored). dotenv never overrides vars already
// set in the environment, so production shells and deploy platforms are unaffected.
import "dotenv/config";
// FIRST, before validate-env or any module that can refuse to start.
import "./boot-diagnostics";
import { healthEgress } from "./services/runtime-flags";
import "./validate-env";
import { deploymentEnvLine } from "./utils/deploy-env";
import express, { type Request, Response, NextFunction, RequestHandler } from "express";
import crypto from "crypto";
import { createServer, request as httpRequest } from "http";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { mountWellKnown } from "./well-known";
import { runMigrations } from "./migrations/run-migrations";
import { describeLegacyBookingsCutoff } from "./config/legacy-bookings.config";
import { retiredMapsBrowserKeyWarning } from "@shared/maps-browser-key-retired";
import { qaDomainRefusal } from "@shared/qa-domain-guard";
import { seedCategories } from "./seed-categories";
import { seedExperienceTypes } from "./seed-experience-types";
import { seedExpertServices, seedMockExperts, seedProviderServices } from "./seed-expert-services";
import { seedCanonicalServiceTemplates, seedCanonicalExpertOfferings } from "./seeds/canonical-service-templates.seed";
import { ensureDefaultBookingFeeConfig } from "./services/booking-fee-bootstrap";
import { BOOT_SEED_LOCK, withAdvisoryXactLock } from "./utils/advisory-lock";
import { seedDestinationCalendar } from "./seed-destination-calendar";
import { seedExperienceTemplateTabs } from "./seeds/experience-template-tabs.seed";
import { seedLandingMomentDemo } from "./seeds/landing-moment-demo.seed";
import { seedLandingHeroDemo } from "./seeds/landing-hero-demo.seed";
import { isRatifyOnlyTriggerPresent } from "./services/neighborhood-claims.service";
import { seedTravelPulseData } from "./seed-travelpulse";
import { seedCityNeighborhoods } from "./seeds/city-neighborhoods.seed";
import { seedPopularCitiesContent } from "./seeds/popular-cities-content.seed";
import { seedMajorCitiesBackfill } from "./seeds/major-cities-backfill.seed";
import { seedPhaseDKyotoVendors } from "./seeds/phase-d-kyoto-vendors.seed";
import { seedDmoSources } from "./seeds/dmo-sources.seed";
import { seedDmoKyotoHeritage } from "./seeds/dmo-kyoto-heritage.seed";
import { seedRoleScopedTemplates } from "./seeds/role-scoped-templates.seed";
import { seedTripOwnership } from "./seeds/trip-ownership.seed";
import { seedE2EAccounts } from "./seeds/e2e-test-accounts.seed";
import { seedStagingQa, stagingQaSeedGate } from "./seeds/staging-qa.seed";
import { stagingAccessGate } from "./middleware/staging-access";
import { seedLocationCache } from "./seeds/location-cache.seed";
import { seedTileHooksFromFile } from "./services/tile-hooks.service";
import { demoSeedsAllowed, demoSeedSkipMessage } from "./seeds/lib/demo-seed-gate";
import {
  bootSeedingLogMessage,
  loadSeederInputHash,
  runSeedPass,
  type BootSeederName,
  type StampedSeeder,
} from "./seeds/lib/boot-seed-stamp";
import { readBootSeedStamps, writeBootSeedStamp } from "./seeds/lib/boot-seed-stamp-store";
import {
  getSeedingStatus,
  isSeedingComplete,
  markBootSeedingComplete,
  seedingBlocksReady,
} from "./seeds/lib/boot-seeding-state";
export { getSeedingStatus, isSeedingComplete };
import { storage } from "./storage";
import { setupWebSocket } from "./websocket";
import { getSession } from "./replit_integrations/auth";
import { cacheSchedulerService } from "./services/cache-scheduler.service";
import { bookingExpiryScheduler } from "./services/booking-expiry-scheduler.service";
import { checkoutClaimSweepScheduler } from "./services/checkout-claim.service";
import { adminDigestScheduler } from "./services/admin-digest-scheduler.service";
import { earningsReleaseScheduler } from "./services/earnings-release-scheduler.service";
import { dmoIngestScheduler } from "./services/dmo-ingest-scheduler.service";
import { marketBuilderScheduler } from "./services/market-builder/scheduler";
import { stripeConnectReminderScheduler } from "./services/stripe-connect-reminder.service";
import { fxRateRefreshScheduler } from "./services/fx-rate-refresh.service";
import { tripCardHandoverScheduler } from "./services/trip-card-handover-scheduler.service";
import { itineraryGenerationSweepScheduler } from "./services/itinerary-generation-sweep-scheduler.service";
import { emailOutboxScheduler } from "./services/email-outbox.service";
import { occasionDraftsScheduler } from "./services/occasion-drafts-scheduler.service";
import { evidenceScorerScheduler } from "./services/evidence-scorer-scheduler.service";
import { runNightlyQA } from "./jobs/nightlyQA";
import { runStripeReconciliation } from "./jobs/stripeReconciliation";
import { runPaymentSchedule } from "./automations/payments/runtime";
import { getStripeSecretKey, getStripeWebhookSecret } from "./utils/stripe-key";
import { probeDatabaseReady } from "./services/db-readiness";
import { runAvailabilityMaterializationSweep } from "./jobs/availabilityMaterializationSweep";
import { runDemandRollup } from "./jobs/demandRollup";
import { runOnepagerRevalidation } from "./jobs/onepagerRevalidation";
import { runBookingAutoCompletion } from "./jobs/bookingAutoCompletion";
import { runDmoExtractionWarmupSweep } from "./jobs/dmoExtractionWarmup";
import {
  logger,
  httpLogger,
  createHealthRouter,
  createMetricsRouter,
  metricsMiddleware,
  globalErrorHandler,
  notFoundHandler,
  generalRateLimiter,
  plancardReadRateLimiter,
  discoverReadRateLimiter,
  aiRateLimiter,
  searchRateLimiter,
  authRateLimiter,
  adminRateLimiter,
  installConsoleRedaction,
} from "./infrastructure";
// PX-1b (ledger `2026-10-18-partner-token-redaction`): no token in a logged URL or error reaches stdout.
installConsoleRedaction();
import { queryCounterMiddleware } from "./utils/queryCounter";
import { internalJobsLimiter } from "./middleware/internal-jobs-limiter";
import { botLimiter } from "./middleware/bot-limiter";
import { createCorsMiddleware } from "./middleware/cors-origins";
import { apexToWwwRedirect } from "./middleware/apex-to-www-redirect";
import { runBackgroundJob } from "./services/background-job-runner";
import { jitteredStartupDelay } from "./services/startup-delay";
import { resolveResendKey } from "./services/resend-key";
import { getBuildInfo, formatBuildBootLine } from "./services/build-info";
import { isAdminRole } from "@shared/roles";

const app = express();
const httpServer = createServer(app);

// MT-1: pass the session middleware in at call time (registerRoutes hasn't run yet, but
// the `connection` handler only fires at runtime, well after setupAuth has applied it to
// the app — no ordering issue). getSession() builds its own connect-pg-simple pool
// (sessionPoolConfig: max 2, same Neon connect/idle/keepalive as the request pool)
// against the same `sessions` table/secret, so it verifies the same cookies.
setupWebSocket(httpServer, getSession());

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

declare module "express-serve-static-core" {
  interface Request {
    id?: string;
  }
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  req.id = (req.headers["x-request-id"] as string) || crypto.randomUUID();
  next();
});

app.use(httpLogger as unknown as RequestHandler);

// Launch item 12: on ENVIRONMENT=staging only — basic auth + noindex in front of everything but the probes and the
// signature-verified webhooks (server/middleware/staging-access.ts). A no-op everywhere else.
app.use(stagingAccessGate());

app.use(createHealthRouter());
app.use(createMetricsRouter());
app.use(apexToWwwRedirect);

app.use(
  express.json({
    limit: "10mb",
    verify: (req: any, _res: any, buf: Buffer) => {
      req.rawBody = buf;
    },
  }) as RequestHandler,
);

app.use(express.urlencoded({ extended: false }) as RequestHandler);

app.use(metricsMiddleware() as RequestHandler);

app.use("/api", generalRateLimiter as RequestHandler);
// Smoke 7: the slip's plancard poll has its own budget (`isPlancardRead`), never the general one.
app.use("/api", plancardReadRateLimiter as RequestHandler);
// TB2.6: the public listing search has its own budget (`isDiscoverRead`), never the general one.
app.use("/api", discoverReadRateLimiter as RequestHandler);
app.use("/api/ai", aiRateLimiter as RequestHandler);
app.use("/api/admin", adminRateLimiter as RequestHandler);
app.use("/api/admin", queryCounterMiddleware as RequestHandler);
app.use("/api/search", searchRateLimiter as RequestHandler);
app.use("/api/hotels", searchRateLimiter as RequestHandler);
app.use("/api/flights", searchRateLimiter as RequestHandler);
app.use("/api/activities", searchRateLimiter as RequestHandler);
app.use("/api/auth", authRateLimiter as RequestHandler);

// The machine-to-machine job runners register at a BARE /internal (server/routes.ts,
// `app.use(internalRoutes)`), so none of the /api-prefixed limiters above ever saw them — the only
// session-less surface on the app with no rate limit at all, guarding "release earnings" and
// "auto-complete bookings" behind a shared secret with unlimited guesses (lane:
// internal-jobs-hardening, L1). Mounted HERE, before registerRoutes, rather than inside
// internal.routes.ts, so internal-jobs-auth.http.test.ts — which mounts the bare router and fires
// 30 deliberate 401s — keeps passing unmodified.
app.use("/internal", internalJobsLimiter as RequestHandler);
// BOT-1 Phase 1 ruling 1 (ledger `2026-10-15-bot1-phase1`): /api/bot/* gets its own limiter, keyed by the bot's
// token rather than the IP, beside /internal's; the general /api limit above still applies.
app.use("/api/bot", botLimiter as RequestHandler);

// CORS — explicit, DENY-BY-DEFAULT header control for all API routes.
//
// Audit finding 13 (ledger `2026-09-03-security-9-11-13`). This block used to reflect the caller's
// Origin when `_corsAllowedOrigins.has(origin) || _corsAllowedOrigins.size === 0` — so an EMPTY
// allowlist (the state on any non-Replit deployment, which §11 says is now supported) reflected
// EVERY origin, while `Access-Control-Allow-Credentials: true` was set unconditionally. An
// allowlist that fails open plus credentials is a credentialed wildcard.
//
// The policy now lives in ONE place (`server/middleware/cors-origins.ts`, which documents every
// origin source it draws on and is what the test suite mounts): an unknown origin gets NO
// `Access-Control-Allow-Origin` at all, `*` is never emitted, credentials are sent only alongside
// an allowed origin, and `Vary: Origin` is set on every response.
app.use("/api", createCorsMiddleware() as RequestHandler);


export function log(message: string, source = "express") {
  logger.info({ source }, message);
}

// Readiness state for database seeding
// Readiness endpoint — seeding gate + service-key presence checks.
// CI uses this to fast-fail with a clear diagnostic when a required secret
// is absent, instead of burning 60 s inside the test suite.
// No auth required: CI hits it before login is possible.
app.get("/api/ready", async (_req: Request, res: Response) => {
  const seeding = getSeedingStatus();

  // False from process start until the locked seed pass finishes, including a stamp skip
  // (ledger `2026-10-22-boot-seed-stamps`). GET /api/health is a different endpoint.
  if (seedingBlocksReady(seeding)) {
    return res.status(503).json({
      ready: false,
      status: "fail",
      message: "Database seeding in progress",
    });
  }

  type CheckResult = { status: "ok" | "warn" | "fail"; message: string };
  const checks: Record<string, CheckResult> = {};

  try {
    // No `ai_xai` check: xAI has no caller since ledger `2026-09-30-retire-xai`, and a readiness
    // gate on an unused key would fail a deploy that has correctly stopped carrying it.
    const claudePresent = Boolean(process.env.ANTHROPIC_API_KEY);
    checks.ai_claude = {
      status: claudePresent ? "ok" : "warn",
      message: claudePresent
        ? "ANTHROPIC_API_KEY present"
        : "ANTHROPIC_API_KEY missing — AI drafts, optimization and chat will fail",
    };

    const stripePresent = Boolean(getStripeSecretKey());
    checks.stripe = {
      status: stripePresent ? "ok" : "fail",
      message: stripePresent
        ? "Stripe key present"
        : "Stripe key missing (STRIPE_SECRET_KEY_TEST and STRIPE_SECRET_KEY both unset) — payments will fail",
    };

    const resendPresent = Boolean(resolveResendKey().key);
    checks.email = {
      status: resendPresent ? "ok" : "warn",
      message: resendPresent
        ? "RESEND_API_KEY present"
        : "RESEND_API_KEY missing — digest emails will not send",
    };

    const webhookPresent = Boolean(getStripeWebhookSecret("platform"));
    checks.webhook = {
      status: webhookPresent ? "ok" : "fail",
      message: webhookPresent
        ? "Stripe platform webhook signing secret present for this environment"
        : "Stripe platform webhook signing secret missing for this environment — webhooks will be rejected",
    };

    // Short retry: a Neon compute that is already waking should pass. A miss is
    // 503, never 500. `ready` follows the database; missing keys still fail the
    // status without claiming the database is down.
    const database = await probeDatabaseReady();
    checks.database = {
      status: database.ok ? "ok" : "fail",
      message: database.ok ? "database reachable" : "database unreachable",
    };

    const hasFail = Object.values(checks).some((c) => c.status === "fail");
    const hasWarn = Object.values(checks).some((c) => c.status === "warn");
    const overall = hasFail ? "fail" : hasWarn ? "warn" : "ok";

    return res.status(hasFail ? 503 : 200).json({
      ready: database.ok,
      status: overall,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV ?? "unknown",
      seedingDurationMs: seeding.durationMs,
      checks,
    });
  } catch (err) {
    logger.warn({ err }, "Readiness check failed");
    return res.status(503).json({
      ready: false,
      status: "fail",
      message: "Readiness check failed",
      timestamp: new Date().toISOString(),
    });
  }
});

// Build-identity endpoint — lets CI (and a human on a post-publish walkthrough) confirm it is
// talking to the correct artifact. The resolution order, the never-fabricate rule and the
// evidence for which env vars Replit actually injects all live in ONE place:
// `server/services/build-info.ts`. `GET /api/health` serves the SAME object under `build`; a
// second resolver here is how the two endpoints would start disagreeing (§18 rule 1).
app.get("/api/version", (_req: Request, res: Response) => {
  const info = getBuildInfo();
  res.json({
    ...info,
    // Legacy key, kept deliberately: `.github/workflows/e2e-tests.yml` and
    // `e2e/specs/public-smoke.spec.ts` both read `.sha`, and the workflow branches on the exact
    // string "dev" to mean "this deploy cannot name its commit". `commit`/`source` are the
    // honest §13 form (null / "unknown"); `sha` is that same answer in the shape those two
    // consumers already parse. It is now the FULL sha, so the workflow's comparison against
    // $GITHUB_SHA can actually match.
    sha: info.commit ?? "dev",
    env: process.env.NODE_ENV ?? "development",
  });
});

/**
 * Per-seeder timing (ledger `2026-10-19-boot-seed-timing`): every boot seeder's seconds, logged once as one line
 * after seeding — names and seconds only — so a slow boot names its seeder. A skip records 0.
 */
const seederSeconds: Record<string, number> = {};

// Run database seeding in background (non-blocking).
// Migrations are intentionally NOT called here — they run before listen() so
// the server never accepts requests with a partially-migrated schema.
async function runDatabaseSeeding() {
  const seedingStartTime = Date.now();
  logger.info("Database seeding started");
  // One instance at a time (ledger `2026-10-18-boot-reference-seeding`). After the lock, the pass
  // re-reads boot_seed_stamps and skips when the stored version matches (ledger `2026-10-22-boot-seed-stamps`).
  for (const key of Object.keys(seederSeconds)) delete seederSeconds[key];
  const seeders = collectBootSeeders();
  const result = await runSeedPass({
    lock: (fn) => withAdvisoryXactLock(BOOT_SEED_LOCK, async () => {
      const out = await fn();
      await verifyNeighborhoodOneWriterTrigger();
      return out;
    }),
    readStamps: readBootSeedStamps,
    writeStamp: writeBootSeedStamp,
    seeders,
  });
  for (const row of result.perSeeder) {
    seederSeconds[row.name] = Math.round(row.durationMs / 100) / 10;
    if (row.stampError !== undefined) {
      logger.error({ err: row.stampError, seeder: row.name }, "Failed to record the seeder stamp");
    }
  }
  const seedingDurationMs = Date.now() - seedingStartTime;
  markBootSeedingComplete(seedingDurationMs);
  const seedersLog = Object.fromEntries(
    result.perSeeder.map((row) => [row.name, { action: row.action, durationMs: row.durationMs }]),
  );
  if (result.overallError !== undefined) {
    logger.error({ err: result.overallError }, "Failed to record the boot seed stamp");
  }
  logger.info({ outcome: result.outcome, seeders: seedersLog }, bootSeedingLogMessage(result.outcome));
  logger.info(
    {
      durationMs: seedingDurationMs,
      lockWaitSeconds: Math.round(result.lockWaitMs / 100) / 10,
      seederSeconds,
      seedOutcome: result.outcome,
    },
    "Database seeding complete",
  );
}

/**
 * Boot writes REFERENCE data only, insert-if-missing, never rewriting a row that existed before this boot
 * (ledger `2026-10-18-boot-reference-seeding`). Content, demo data and backfills run here only in dev/CI
 * (`demoSeedsAllowed()`); in production they are `npx tsx scripts/seed-boot-content.ts`, run on purpose.
 */
function bootSeeder(name: BootSeederName, run: () => Promise<void>, onError: (err: unknown) => void): StampedSeeder {
  return { name, inputHash: loadSeederInputHash(name), run, onError };
}

async function verifyNeighborhoodOneWriterTrigger(): Promise<void> {
  // expert_neighborhoods one-writer guard (migration 272; ruling 2026-08-29-neighborhood-claims). Read-only.
  // Not a seeder: a stamp skip still checks it.
  try {
    if (!(await isRatifyOnlyTriggerPresent())) {
      logger.error("expert_neighborhoods_ratify_only_trg is MISSING — expert_neighborhoods has lost its one-writer guard (migration 272)");
    }
  } catch (err) {
    logger.error({ err }, "Failed to verify the expert_neighborhoods one-writer trigger");
  }
}

function collectBootSeeders(): StampedSeeder[] {
  // DISABLED: ESO backfill (see architectural decision in CLAUDE.md).
  //
  // Canonical service source: provider_services (not expert_service_offerings).
  // Reason: service_bookings.serviceId and service_reviews.serviceId already FK
  // to provider_services.id. Moving the approval workflow to ESO while leaving
  // transactions in provider_services fragments the booking/review/payment path.
  //
  // Schema changes: migration 011_provider_services_approval_status.sql adds all
  // required columns (approval_status, deliverables, cancellation_policy, etc.)
  //
  // Data migration: migration 012_migrate_expert_custom_services.sql copies
  // expert_custom_services → provider_services with category mapping
  // (expert_service_categories → service_categories by name). Idempotent.
  //
  // TODO (Phase 5): Drop ESO workflow columns (status, submittedAt, deliverables, etc.)
  // in migration 013 after confirming provider_services is stable in prod.
  // ESO will remain as a template/offering source for the signup flow.
  //
  // Previous: await runEsoBackfill();  // REMOVED — contradicted provider_services canonicality

  const seeders: StampedSeeder[] = [
    bootSeeder("seedCategories", async () => {
      const result = await seedCategories();
      if (result.created > 0) {
        logger.info({ count: result.created }, "Seeded new service categories");
      }
    }, (err) => logger.error({ err }, "Failed to seed categories")),
    bootSeeder("seedExperienceTypes", async () => {
      const expResult = await seedExperienceTypes();
      if (expResult.created > 0) {
        logger.info({ count: expResult.created }, "Seeded new experience types");
      }
    }, (err) => logger.error({ err }, "Failed to seed experience types")),
    bootSeeder("seedExperienceTemplateTabs", async () => {
      await seedExperienceTemplateTabs();
    }, (err) => logger.error({ err }, "Failed to seed experience template tabs")),
    bootSeeder("seedExpertServices", async () => {
      await seedExpertServices();
    }, (err) => logger.error({ err }, "Failed to seed expert services")),
    bootSeeder("seedRoleScopedTemplates", async () => {
      const n = await seedRoleScopedTemplates();
      if (n.inserted > 0) logger.info({ count: n.inserted }, "Seeded role-scoped expert service templates");
    }, (err) => logger.error({ err }, "Failed to seed role-scoped templates")),
    bootSeeder("seedCanonicalServiceTemplates", async () => {
      const templates = await seedCanonicalServiceTemplates();
      if (templates > 0) logger.info({ count: templates }, "Seeded canonical service templates");
    }, (err) => logger.error({ err }, "Failed to seed canonical service templates")),
    bootSeeder("seedCanonicalExpertOfferings", async () => {
      const offerings = await seedCanonicalExpertOfferings();
      if (offerings > 0) logger.info({ count: offerings }, "Seeded canonical expert service offerings");
    }, (err) => logger.error({ err }, "Failed to seed canonical service templates")),
    // ensureDefaultBookingFeeConfig inserts the default row with ON CONFLICT DO NOTHING.
    // A matching stamp does not call it. A rerun does not update an admin-edited row.
    bootSeeder("ensureDefaultBookingFeeConfig", async () => {
      await ensureDefaultBookingFeeConfig();
    }, (err) => logger.error({ err }, "Failed to bootstrap booking_fee_configs")),
    bootSeeder("seedDmoSources", async () => {
      // Mirror the in-code DMO source registry into dmo_sources (insert-if-missing).
      const dmoResult = await seedDmoSources();
      if (dmoResult.upserted > 0) logger.info({ count: dmoResult.upserted }, "Seeded DMO sources registry");
    }, (err) => logger.error({ err }, "Failed to seed DMO sources")),
    bootSeeder("seedDmoKyotoHeritage", async () => {
      const dmoHeritageResult = await seedDmoKyotoHeritage();
      if (dmoHeritageResult.upserted > 0) logger.info({ count: dmoHeritageResult.upserted }, "Seeded DMO Kyoto heritage stubs");
    }, (err) => logger.error({ err }, "Failed to seed DMO sources")),
    bootSeeder("seedLocationCache", async () => {
      const locationResult = await seedLocationCache({ refresh: false });
      if (locationResult.upserted > 0) logger.info({ count: locationResult.upserted }, "Seeded IATA airport/city location cache");
    }, (err) => logger.error({ err }, "Failed to seed location cache")),
    bootSeeder("seedTileHooks", async () => {
      const hookResult = await seedTileHooksFromFile();
      if (hookResult.written > 0 || hookResult.deleted > 0) {
        logger.info({ written: hookResult.written, deleted: hookResult.deleted, skipped: hookResult.skipped }, "Loaded tile hooks");
      }
    }, (err) => logger.error({ err }, "Failed to load tile hooks")),
  ];

  // ── Everything below is content, demo data or a backfill: dev/CI only. ──────────────────────
  if (!demoSeedsAllowed()) {
    logger.info("Boot seeding: reference data only (production). Content and backfills: npx tsx scripts/seed-boot-content.ts");
    return seeders;
  }

  // DEMO/FICTIONAL seeders below this line are gated by the ONE shared
  // predicate (server/seeds/lib/demo-seed-gate.ts, §18 rule 1) — never a
  // per-call-site NODE_ENV check. See CLAUDE.md §13 and ledger row
  // `2026-09-19-demo-seeders-gated`.
  if (demoSeedsAllowed()) {
    seeders.push(bootSeeder("seedMockExperts", async () => {
      await seedMockExperts();
    }, (err) => logger.error({ err }, "Failed to seed mock experts")));
  } else {
    logger.info(demoSeedSkipMessage("seedMockExperts"));
  }

  // seedLandingMomentDemo is intentionally NOT wrapped in `if (demoSeedsAllowed())`
  // (ledger `2026-09-19-demo-seeders-gated`, EXEMPTION — see
  // server/__tests__/demo-seeders-gated.test.ts's EXEMPTIONS for the same reason
  // printed on every run): it keeps its own, narrower, pre-existing env gate
  // (`shouldSeedLandingMomentDemo`, unrelated to `isProdStrictEnv`'s
  // ALLOW_TEST_ACCOUNTS=1 escape hatch), which the seeder itself already checks
  // internally. Wrapping it in the WIDER `demoSeedsAllowed()` here would have no
  // restricting effect (the seeder's own check still applies) but was found, while
  // building this lane, to invite exactly this confusion — so the call is left in
  // its original, unconditional shape and the seeder's own gate is the only one.
  seeders.push(bootSeeder("seedLandingMomentDemo", async () => {
    const momentDemoResult = await seedLandingMomentDemo();
    if (momentDemoResult.upserted > 0) {
      logger.info(
        { count: momentDemoResult.upserted },
        "Seeded attributed Landing Moment demo gems",
      );
    } else if (!momentDemoResult.expertFound) {
      logger.warn("Skipped Landing Moment demo gems because the test expert was not found");
    }
  }, (err) => logger.error({ err }, "Failed to seed Landing Moment demo gems")));

  if (demoSeedsAllowed()) {
    seeders.push(bootSeeder("seedProviderServices", async () => {
      await seedProviderServices();
    }, (err) => logger.error({ err }, "Failed to seed provider services")));
  } else {
    logger.info(demoSeedSkipMessage("seedProviderServices"));
  }

  seeders.push(bootSeeder("seedDestinationCalendar", async () => {
    await seedDestinationCalendar();
  }, (err) => logger.error({ err }, "Failed to seed destination calendar")));

  seeders.push(bootSeeder("seedTravelPulseData", async () => {
    const travelPulseResult = await seedTravelPulseData();
    if (travelPulseResult.created > 0) {
      logger.info({ count: travelPulseResult.created }, "Seeded TravelPulse XAI data");
    }
  }, (err) => logger.error({ err }, "Failed to seed TravelPulse data")));

  seeders.push(bootSeeder("seedCityNeighborhoods", async () => {
    const neighborhoodResult = await seedCityNeighborhoods();
    if (neighborhoodResult.inserted > 0) {
      logger.info({ count: neighborhoodResult.inserted }, "Seeded city neighborhoods");
    }
  }, (err) => logger.error({ err }, "Failed to seed city neighborhoods")));

  // City events (ledger 2026-09-28-city-events): insert-only, keyed on (source, source_id); a
  // no-op while the hand-kept list is empty. Runs after neighbourhoods so the derived
  // neighbourhood can resolve.
  seeders.push(bootSeeder("seedManualCityEvents", async () => {
    const { seedManualCityEvents } = await import("./seeds/city-events.manual");
    // Boot removals (ledger `2026-10-18-boot-removals`): no Nominatim lookup at boot. A new row with no
    // hand-typed point lands unlocated and flagged; `npx tsx server/seeds/city-events.manual.ts` runs the
    // lookups on purpose.
    const eventsResult = await seedManualCityEvents({ venueLookup: false });
    healthEgress.nominatim = eventsResult.nominatim;
    if (eventsResult.inserted > 0 || eventsResult.filled > 0 || eventsResult.renamed > 0 || eventsResult.refused.length > 0 || eventsResult.deferred.length > 0) {
      logger.info({ inserted: eventsResult.inserted, filled: eventsResult.filled, renamed: eventsResult.renamed, refused: eventsResult.refused, located: eventsResult.located, unlocated: eventsResult.unlocated, deferred: eventsResult.deferred }, "Seeded city events");
    }
  }, (err) => logger.error({ err }, "Failed to seed city events")));

  // seedLandingHeroDemo is intentionally NOT wrapped in `if (demoSeedsAllowed())`
  // — same reasoning as seedLandingMomentDemo above (ledger
  // `2026-09-19-demo-seeders-gated` EXEMPTION): it keeps its own, narrower,
  // pre-existing env gate, checked internally by the seeder itself.
  seeders.push(bootSeeder("seedLandingHeroDemo", async () => {
    const heroDemoResult = await seedLandingHeroDemo();
    if (heroDemoResult.markets > 0) {
      logger.info(
        { markets: heroDemoResult.markets, services: heroDemoResult.services },
        "Seeded development-only landing hero fixtures",
      );
    }
    if (heroDemoResult.skipped.length > 0) {
      logger.warn(
        { markets: heroDemoResult.skipped },
        "Skipped landing hero fixtures because city neighborhoods are missing",
      );
    }
  }, (err) => logger.error({ err }, "Failed to seed landing hero fixtures")));

  seeders.push(bootSeeder("seedPopularCitiesContent", async () => {
    const popularCitiesResult = await seedPopularCitiesContent();
    if (popularCitiesResult.gems > 0) {
      logger.info(
        { gems: popularCitiesResult.gems },
        "Seeded popular cities content (hidden gems)",
      );
    }
  }, (err) => logger.error({ err }, "Failed to seed popular cities content")));

  seeders.push(bootSeeder("seedMajorCitiesBackfill", async () => {
    const backfillResult = await seedMajorCitiesBackfill();
    if (backfillResult.neighborhoodsPatched > 0 || backfillResult.gemsInserted > 0 || backfillResult.travelerCountsFixed > 0) {
      logger.info(
        {
          neighborhoodsPatched: backfillResult.neighborhoodsPatched,
          gemsInserted: backfillResult.gemsInserted,
          travelerCountsFixed: backfillResult.travelerCountsFixed,
        },
        "Seeded major cities backfill (neighborhood slugs + new gems + traveler counts)",
      );
    }
  }, (err) => logger.error({ err }, "Failed to seed major cities backfill")));

  if (demoSeedsAllowed()) {
    seeders.push(bootSeeder("seedPhaseDKyotoVendors", async () => {
      const phaseDResult = await seedPhaseDKyotoVendors();
      if (phaseDResult.vendorsInserted > 0 || phaseDResult.servicesInserted > 0) {
        logger.info(
          { vendors: phaseDResult.vendorsInserted, services: phaseDResult.servicesInserted },
          "Seeded Phase D Kyoto wedding & corporate vendors",
        );
      }
    }, (err) => logger.error({ err }, "Failed to seed Phase D Kyoto vendors")));
  } else {
    logger.info(demoSeedSkipMessage("seedPhaseDKyotoVendors"));
  }

  seeders.push(bootSeeder("seedTripOwnership", async () => {
    const ownershipResult = await seedTripOwnership();
    if (ownershipResult.inserted > 0) {
      logger.info({ count: ownershipResult.inserted }, "Seeded trip owner collaborator rows");
    }
  }, (err) => logger.error({ err }, "Failed to seed trip ownership collaborators")));

  // E2E test accounts — FAIL-SAFE gate (dispatch P0 fix, Jul 28 2026).
  // The old gate keyed on ENVIRONMENT === "PROD", an env var the deployed app
  // did NOT actually carry — so production took the SEED branch and re-created
  // the known-password admin account at every boot. Security gates must fail
  // safe: seeding now requires being NON-production (NODE_ENV) OR an explicit
  // ALLOW_TEST_ACCOUNTS=1 (set by the CI gates, which boot the production
  // bundle against a throwaway DB and need these accounts). Anything else —
  // including a deploy carrying no env vars at all — PURGES instead of seeding.
  const allowTestAccounts =
    (process.env.NODE_ENV !== "production" || process.env.ALLOW_TEST_ACCOUNTS === "1") &&
    process.env.ENVIRONMENT !== "PROD";
  if (allowTestAccounts) {
    seeders.push(bootSeeder("seedE2EAccounts", async () => {
      await seedE2EAccounts();
      logger.info("E2E test accounts ready (dev/CI)");
    }, (err) => logger.error({ err }, "Failed to seed E2E test accounts")));
    // Launch item 12 (ledger `2026-11-09-staging-item12-seeds`): the staging QA expert, TB1–TB4 and the wedding plan.
    // Its own gate refuses ENVIRONMENT=PROD and writes nothing without STAGING_QA_PASSWORD, so CI and dev are untouched.
    // Pushed only when its gate passes, so a skip is never stamped: setting STAGING_QA_PASSWORD later still seeds on the
    // next boot. A run whose Connect leg did not complete THROWS, which leaves it unstamped so the next boot retries.
    const stagingQaGate = stagingQaSeedGate();
    if (stagingQaGate.run) {
      seeders.push(bootSeeder("seedStagingQa", async () => {
        const r = await seedStagingQa();
        logger.info({ accounts: Object.keys(r.accounts), expert: r.expert, provider: r.provider, weddingTripId: r.weddingTripId, complete: r.complete }, "Staging QA seed ran");
        if (!r.complete) throw new Error(`Staging QA seed incomplete — expert Connect: ${r.expert?.connect}; provider Connect: ${r.provider?.connect}`);
      }, (err) => logger.error({ err }, "Staging QA seed incomplete or failed — retried on the next boot")));
    } else {
      logger.info({ reason: stagingQaGate.reason }, "Staging QA seed not run");
    }
  }
  // Boot removals (ledger `2026-10-18-boot-removals`): production no longer purges test accounts at boot —
  // it rewrote every @traveloure.test password and retried blocked deletes on every start. Production still
  // never SEEDS them (the gate above). The purge runs on purpose:
  //   npx tsx server/seeds/e2e-test-accounts.seed.ts --purge

  seeders.push(bootSeeder("backfillAffiliateProviderMetadata", async () => {
    const backfillResult = await storage.backfillAffiliateProviderMetadata();
    if (backfillResult.updated > 0) {
      logger.info({ updated: backfillResult.updated }, "Backfilled missing affiliate provider metadata in content_registry");
    }
  }, (err) => logger.error({ err }, "Failed to backfill affiliate provider metadata")));

  return seeders;
}

// ── Production: bind port immediately so the Cloud Run startup health probe
// (GET /) returns 200 while migrations run. Without this the probe fires as
// soon as the container starts, gets 500/refused for the entire migration
// window (~7 s), and the autoscale promote step times out and fails.
// In development this block is skipped — Vite dev-server setup must happen
// before listen(), so dev keeps the original order.
// ── /.well-known is served as static files, AHEAD of every SPA catch-all ──────────────
// Stripe verifies an Apple Pay domain (CLAUDE.md Locked Decision 43(e)) by fetching
// https://<domain>/.well-known/apple-developer-merchantid-domain-association. Every SPA
// fallback in this file answers 200 text/html for an unmatched path — serveStatic()'s
// boot-window catch-all and mountSpaFallback() in production, Vite's app.use("*") in dev —
// so that fetch was answered with the SPA's "404 – Lost at Sea?" PAGE and the domain could
// never be registered (§9: a dead endpoint returns 200-HTML, NOT 404).
//
// THE MOUNT'S POSITION IN THIS FILE IS THE FIX, so it is pinned by a test: it must stay
// ABOVE the serveStatic(app) call below (production pre-bind) and far above the
// setupVite()/mountSpaFallback() calls inside the async IIFE, which register later still.
// Unknown /.well-known/* paths get a plain-text 404 from that mount — never the SPA.
mountWellKnown(app);

// CLI args (--port / --host, either `--port 7100` or `--port=7100`) override the
// PORT env var, which overrides the 5000 default — a preview runner that forwards
// host/port flags to `npm run dev` must be able to choose the bind. ONE resolver
// for both listen sites (§18 rule 1).
function resolveListenArg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  return i !== -1 ? argv[i + 1] : undefined;
}
const _listenPort = parseInt(resolveListenArg("port") || process.env.PORT || "5000", 10);
const _listenHost = resolveListenArg("host") || "0.0.0.0";

// The WHATWG "bad ports" list: Node's `fetch` refuses to connect to these (`TypeError: fetch failed`,
// cause "bad port") and so do browsers. A dev or test server bound to one is unreachable by every
// fetch-based test and by Chrome, and the failure reads like a dead server (ledger
// `2026-09-27-retry-failed-payment`: a local run on 5061 — SIP-TLS — lost time to exactly this).
// Refused outside production so the next session is told why instead of chasing "fetch failed".
const FETCH_BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103,
  104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513,
  514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720,
  1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);
// S5 (ledger `2026-11-27-s5-qa-domain-boot-guard`): a production boot must not carry the QA account bypass, which
// passes those addresses through every waitlist pay gate (`2026-11-27-wg1-waitlist-pay-gates`). The check is a BOOT
// refusal, before anything binds a port, so there is no window in which the bypass is live. The CI gates' own shape
// (production bundle + ALLOW_TEST_ACCOUNTS=1 + the domain) is the one explicit exemption - see `shared/qa-domain-guard.ts`.
const qaDomainRefusalMessage = qaDomainRefusal(process.env);
if (qaDomainRefusalMessage) {
  console.error(`[server] ${qaDomainRefusalMessage}`);
  process.exit(1);
}

if (process.env.NODE_ENV !== "production" && FETCH_BLOCKED_PORTS.has(_listenPort)) {
  console.error(
    `[server] PORT ${_listenPort} is on the fetch "bad ports" list — Node's fetch and browsers refuse it, ` +
      `so every test would fail with "fetch failed". Pick another port (e.g. 5000, 5057, 5601).`,
  );
  process.exit(1);
}

if (process.env.NODE_ENV === "production") {
  serveStatic(app);
  // SO_REUSEPORT is unsupported on Windows — leaving it on makes the bind fail on any port.
  httpServer.listen({ port: _listenPort, host: _listenHost, reusePort: process.platform !== "win32" }, () => {
    logger.info({ port: _listenPort }, "Server pre-bound: static serving active, migrations pending");
  });
}

(async () => {
  // Build identity, printed BESIDE the [Migrations] summary — post-publish QA (2026-09-05) had no
  // way to tell which commit a deploy was running and had to diff bundle hashes by hand three
  // checks in a row. Resolved once here so the boot log and both endpoints report the same answer.
  // §13: "unknown" when no source could name the commit — never a placeholder that reads real.
  logger.info(
    { build: getBuildInfo() },
    formatBuildBootLine(),
  );

  // Run migrations synchronously BEFORE the server accepts any connections.
  // A schema failure here exits the process — no requests land on a broken schema.
  try {
    const migrationResult = await runMigrations();
    // Emit the completion summary through the SAME pino logger the boot markers
    // ("Server pre-bound … migrations pending" above, "Server started" below) use — NOT the
    // raw console.log inside runMigrations. In production pino writes JSON straight to fd 1
    // (transport undefined) while console.log buffers through the process.stdout stream; the two
    // write paths to the same fd interleave unreliably, so the deploy-log capture showed the pino
    // markers but dropped the raw migration summary between them. Logging it here — on the pino
    // path, before the listen/"Server started" line — makes the migration count durably visible in
    // the deploy log (e.g. verifying migration 270 landed on the next publish).
    if (migrationResult.bootstrapOnly) {
      logger.info(
        { stamped: migrationResult.stamped.length, alreadyRecorded: migrationResult.alreadyRecorded.length },
        "Migrations complete (bootstrap): stamped 001–051 ledger",
      );
    } else if (!migrationResult.dryRun) {
      logger.info(
        { applied: migrationResult.applied, appliedCount: migrationResult.applied.length, skippedCount: migrationResult.skipped.length },
        "Migrations complete",
      );
    }
  } catch (err) {
    logger.error({ err }, "FATAL: Database migrations failed — shutting down");
    process.exit(1);
  }

  // CS-1 item 1: load the per-place no_photos list before requests arrive, so the synchronous listing readers
  // (`normalizeServiceImage`) have it. A failed load is logged; the async readers still read the table themselves.
  await import("./services/place-photo-blocks.service").then((m) => m.warmPhotoBlocks());

  // D-12's legacy-rail cutoff, stated at boot (ledger `2026-09-25-legacy-cutoff-boot-line`).
  // A FUTURE cutoff and an UNSET one behave identically until the date passes — both allow writes,
  // and the only reader is `POST /api/bookings/process-cart` — so an operator who restarted to load
  // `LEGACY_BOOKINGS_NO_NEW_WRITES_FROM` could confirm only that it was not MALFORMED (a malformed
  // value throws at that module's load). This line states the resolved value, on the SAME pino path
  // as the migration summary above, so the deploy log carries it. §13: an unset value reads as "no
  // cutoff decided", never as closed. The sentence has ONE home, the config module (§18 rule 1).
  const legacyCutoff = describeLegacyBookingsCutoff();
  logger.info(
    { state: legacyCutoff.state, cutoff: legacyCutoff.cutoff },
    legacyCutoff.message,
  );

  // Row 294: the news-box sentence, before any waitlist join can record it. Idempotent.
  // A failed seed is logged; a tick then stores nothing rather than a consent with no text.
  try {
    const { ensureMarketingConsentText } = await import("./services/launch-waitlist.service");
    await ensureMarketingConsentText();
  } catch (err) {
    logger.error({ err }, "marketing consent text was not seeded; a news-box tick stores nothing until it is");
  }

  await registerRoutes(httpServer, app);

  // Unknown /api/* paths must return 404 JSON, not fall through to the SPA
  // catch-all (which returned 200 text/html and masked missing routes).
  // Mounted immediately after registerRoutes so every real API route wins first.
  app.use("/api", notFoundHandler);

  // Same rule for /internal/* (lane: internal-jobs-hardening, L3). These are the
  // machine-to-machine MONEY/INTEGRITY job runners; their ONLY health signal is the
  // external cron's read of the response. Without this, an unmatched /internal path fell
  // through to the SPA fallback and answered 200 text/html, so a renamed or deleted job
  // route would have reported green forever while the job never ran (§9: a dead endpoint
  // returns 200-HTML, NOT 404). Defense in depth with the cron's parsed-JSON health
  // contract (L2) — either alone would catch it; both together make it hard to regress.
  app.use("/internal", notFoundHandler);

  // Proxy /__mockup/* to the mockup sandbox dev server (port 23636)
  // Must be registered after API routes but before Vite's catch-all
  app.use("/__mockup", (req: Request, res: Response) => {
    const options = {
      hostname: "localhost",
      port: 23636,
      path: `/__mockup${req.url}`,
      method: req.method,
      headers: { ...req.headers, host: "localhost:23636" },
    };
    const proxy = httpRequest(options, (upstream) => {
      res.writeHead(upstream.statusCode ?? 200, upstream.headers);
      upstream.pipe(res);
    });
    proxy.on("error", (_err) => {
      if (!res.headersSent) res.status(502).send("Mockup sandbox unavailable");
    });
    proxy.end();
  });

  // Set up frontend serving before error handlers.
  // Production: the pre-bind serveStatic catch-all now steps aside once routesReady
  // flips (dispatch P1 fix, Jul 28 2026 — it was permanently swallowing every
  // server-rendered route registered above: the /p/:handle, /services/:id and
  // /ready-made/:id OG injections and the /r/:code short-link redirects — the
  // entire Direct channel was structurally dead in prod). The REAL SPA fallback
  // mounts HERE, after every server route, so those routes win first.
  // Dev needs the Vite dev server.
  if (process.env.NODE_ENV === "production") {
    app.locals.routesReady = true;
    const { mountSpaFallback } = await import("./static");
    mountSpaFallback(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // Error handlers must come after Vite so SPA routes are served first
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  // Startup tasks: schedulers, seeding, one-time admin promotion.
  // Extracted into a function so it can be called either from the listen()
  // callback (dev) or directly (prod, where listen() already fired above).
  function onServerReady(port: number) {
    console.log("[STARTUP] expert_city_queues deprecated → _deprecated_expert_city_queues | Safe to drop after 2026-09-01");
    console.warn(
      "[CLEANUP REMINDER] " +
      "_deprecated_expert_city_queues scheduled " +
      "for DROP after 2026-09-01. " +
      "See: server/migrations/" +
      "scheduled_drop_deprecated_city_queues.sql"
    );
    const personaKey = process.env.PERSONA_API_KEY ? "set" : "missing";
    const personaTemplate = process.env.PERSONA_TEMPLATE_ID ? "set" : "missing";
    const stripeIdentity = process.env.STRIPE_IDENTITY_WEBHOOK_SECRET ? "set" : "missing";
    console.log(`[readiness] identity/KYB keys: PERSONA_API_KEY=${personaKey} PERSONA_TEMPLATE_ID=${personaTemplate} STRIPE_IDENTITY_WEBHOOK_SECRET=${stripeIdentity}`);
    const retiredMapsKey = retiredMapsBrowserKeyWarning(process.env);
    if (retiredMapsKey) logger.warn(retiredMapsKey);
    // Ledger `2026-11-09-deploy-env-secrets`: which deployment this is, and its bucket — one line, before "Server started".
    logger.info(deploymentEnvLine());
    logger.info({ port }, "Server started");

    cacheSchedulerService.start();
    logger.info("Cache scheduler started");

    bookingExpiryScheduler.start();
    logger.info("Booking expiry scheduler started");

    // Ruling 38 (checkout atomicity): reclaim checkout claims that never reached an
    // authorization — voids the provisional booking and hands its slot capacity back, with a
    // diary row per void. Race-safe against a late authorization and never voids a row whose
    // PaymentIntent Stripe actually holds (see checkout-claim.service.ts).
    checkoutClaimSweepScheduler.start();
    logger.info("Checkout claim sweep scheduler started");

    adminDigestScheduler.start();
    logger.info("Admin digest scheduler started");

    earningsReleaseScheduler.start();
    logger.info("Earnings release scheduler started");

    stripeConnectReminderScheduler.start();
    logger.info("Stripe Connect reminder scheduler started");

    fxRateRefreshScheduler.start();
    logger.info("FX rate refresh scheduler started");

    // R-F: T-48h Trip Card auto-handover nudge (Console Realign, docs/briefs/CONSOLE_REALIGN_BRIEF.md).
    tripCardHandoverScheduler.start();
    logger.info("Trip Card handover scheduler started");

    // Stale paid-itinerary-generation sweep: flips comparisons orphaned in 'generating' by a
    // server restart/crash to 'failed' so the traveler isn't stuck on an infinite spinner.
    itineraryGenerationSweepScheduler.start();
    logger.info("Itinerary generation sweep scheduler started");

    emailOutboxScheduler.start();
    logger.info("Email outbox retry scheduler started");

    // Plus occasion-drafts (ledger 2026-08-27-plus-is-delivery). DEFENSE-IN-DEPTH ONLY — the
    // authoritative runner is POST /internal/run-occasion-drafts fired by a daily external trigger,
    // because Autoscale won't hold an in-process cron. Idempotent by the occasion_drafts ledger, so
    // this timer and the endpoint firing in the same window still produce one draft per cycle.
    occasionDraftsScheduler.start();
    logger.info("Occasion drafts scheduler started");

    // Evidence scorer (expert field knowledge v2 Phase 2). DEFENSE-IN-DEPTH ONLY — the authoritative
    // runner is POST /internal/jobs/score-neighborhood-claims (INTERNAL_JOB_SECRET). Idempotent on
    // (claim_id, version); key-gated (no ANTHROPIC_API_KEY ⇒ claims stay submitted, flagged no_key).
    evidenceScorerScheduler.start();
    logger.info("Evidence scorer scheduler started");

    // DMO ingestion scheduler — OFF unless DMO_INGEST_ENABLED=1 AND TAVILY_API_KEY set (D3).
    dmoIngestScheduler.start();
    marketBuilderScheduler.start();

    // TravelPulse PR 1 (ledger `2026-09-29-travelpulse-hygiene`): the `travelpulse-daily-refresh`
    // job is GONE. It ran Grok (`updateCityWithAI`) over stale cities daily and wrote the legacy
    // pulse/trend/crowd fields the audit found failing on xAI credits. Trend comes from the resolver.

    setTimeout(() => {
      const run = () =>
        runPaymentSchedule(
          "payments.stripe-reconciliation",
          "stripe-reconciliation",
          () => runStripeReconciliation({ triggeredBy: "scheduled" }),
          { runnerName: "stripe-reconciliation" },
        )
          .catch((err) => logger.error({ err }, "[reconciliation] scheduled pass failed"));
      void run();
      setInterval(() => void run(), 24 * 60 * 60 * 1000);
    }, jitteredStartupDelay(60 * 60 * 1000));

    // D-51 (ledger `2026-09-16-bundle-partial-settlement`): the nightly partial-settlement sweep —
    // §15b's TTL reclaim for a `partially_completed` bundle whose money leg the process died on
    // (no settlement row, or a claim never promoted). It re-drives the ONE settlement implementation;
    // it decides nothing of its own. Daily, beside the reconciliation job. Defense-in-depth only where
    // Autoscale holds no in-process timer, as every other job here.
    setTimeout(() => {
      const run = () =>
        runPaymentSchedule(
          "payments.bundle-partial-settlement",
          "bundle-partial-settlement-sweep",
          async () => {
            const { sweepUnsettledBundlePartials } = await import("./services/bundle-partial-settlement.service");
            return sweepUnsettledBundlePartials();
          },
          { runnerName: "bundle-partial-settlement-sweep" },
        ).catch((err) => logger.error({ err }, "[bundle-settlement] scheduled sweep failed"));
      void run();
      setInterval(() => void run(), 24 * 60 * 60 * 1000);
    }, jitteredStartupDelay(90 * 60 * 1000));

    // S7 (DECISIONS.md ledger 102): daily availability-materialization horizon-extension sweep,
    // registered exactly like the reconciliation job above — a delayed first pass, then every 24h.
    setTimeout(() => {
      const run = () =>
        runBackgroundJob("availability-materialization", () => runAvailabilityMaterializationSweep())
          .catch((err) => logger.error({ err }, "[availability-materializer] scheduled pass failed"));
      void run();
      setInterval(() => {
        void run();
      }, 24 * 60 * 60 * 1000);
    }, jitteredStartupDelay(90 * 60 * 1000));

    // Partner Demand 2B (ledger 2026-08-18-partner-demand-2b): nightly rollup recompute
    // (unmet_demand_slip + slip_funnel), REPLACE-BY-DATE/idempotent. Same delayed-first-pass +
    // 24h cadence; all math in the L6 demand-rollup.service.ts (R16 synthetic filter applied there).
    setTimeout(() => {
      const run = () =>
        runBackgroundJob("demand-rollup", () => runDemandRollup())
          .catch((err) => logger.error({ err }, "[demand-rollup] scheduled pass failed"));
      void run();
      setInterval(() => {
        void run();
      }, 24 * 60 * 60 * 1000);
    }, jitteredStartupDelay(95 * 60 * 1000));

    // Partner Demand Phase 4 (R32): one-pager approval re-validation — withdraw any approval whose
    // market dropped below the public floor or whose template was bumped. Runs just AFTER the rollup
    // recompute (105 min delayed first pass) so it evaluates fresh figures, then daily.
    setTimeout(() => {
      const run = () =>
        runBackgroundJob("onepager-revalidation", () => runOnepagerRevalidation())
          .catch((err) => logger.error({ err }, "[onepager-revalidate] scheduled pass failed"));
      void run();
      setInterval(() => {
        void run();
      }, 24 * 60 * 60 * 1000);
    }, jitteredStartupDelay(105 * 60 * 1000));

    // D8 booking auto-completion (docs/DECISIONS.md ruling 63/66; UNIFIED with the replit line's
    // earnings-mint scheduler, ledger 80): THE ONE production auto-completion scheduler — per-method
    // "when" (pdf artifact timer, property checkout-date, in_person service-date) PLUS the payment
    // gate, unpaid-recheck stamping and the Pass-2 ledger reconciliation. The replit line's
    // bookingAutoCompleteScheduler is retained only for its reconciliation helper (reused inside
    // this job) and its unit proofs — it is deliberately NOT started, so exactly one job flips
    // bookings. HOURLY, matching the earnings release scheduler — the windows are day-scale, so
    // hourly is ample and keeps the lag between "eligible" and "completed" under an hour. Re-running
    // is a no-op by construction (§15 atomic conditional + migration-203 DB-guarded idempotent
    // mint), so an overlapping or repeated pass is safe. First pass is delayed to clear startup.
    setTimeout(() => {
      const run = () =>
        runBackgroundJob("booking-auto-completion", () => runBookingAutoCompletion()).catch((err) =>
          logger.error({ err }, "[auto-complete] scheduled pass failed"),
        );
      void run();
      setInterval(() => {
        void run();
      }, 60 * 60 * 1000);
    }, jitteredStartupDelay(3 * 60 * 1000));

    // DMO extraction warmup sweep (part 2/3 of the pre-extraction design, CLAUDE.md-adjacent
    // ruling Aug 9 2026 — see server/jobs/dmoExtractionWarmup.ts). Delayed ~60s so it never
    // competes with startup; runs ONCE per boot (a "per boot" cap, not a recurring interval —
    // the admin-approve hook already covers new approvals, this only mops up backlog/misses).
    setTimeout(() => {
      void runBackgroundJob("dmo-extraction-warmup", () => runDmoExtractionWarmupSweep()).catch((err) =>
        logger.error({ err }, "[dmo-extraction-warmup] sweep failed unexpectedly"),
      );
    }, jitteredStartupDelay(60 * 1000));

    (() => {
      const now = new Date();
      const next2amUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2, 0, 0, 0));
      if (next2amUtc <= now) next2amUtc.setUTCDate(next2amUtc.getUTCDate() + 1);
      const msUntilFirst = next2amUtc.getTime() - now.getTime();
      logger.info({ nextRunAt: next2amUtc.toISOString() }, "Nightly QA scheduled");
      setTimeout(() => {
        const run = () =>
          runBackgroundJob("nightly-qa", () => runNightlyQA("scheduled"))
            .catch(err => logger.error({ err }, "Nightly QA failed"));
        void run();
        setInterval(() => {
          void run();
        }, 24 * 60 * 60 * 1000);
      }, jitteredStartupDelay(msUntilFirst));
    })();

    // Bootstrap an admin account from the ADMIN_EMAIL environment variable.
    // This replaces the former hard-coded email promotion. Set ADMIN_EMAIL in
    // the environment (it already exists as a secret) to designate an account
    // as admin on first boot. The promotion is idempotent and only fires when
    // the env var is present.
    const bootstrapAdminEmail = process.env.ADMIN_EMAIL?.trim();
    if (bootstrapAdminEmail) {
      // Promotion + audit record are written in ONE transaction so bootstrap
      // promotions appear in the role-change audit trail like every other
      // role change (actor = the promoted account itself, reason marks it).
      import("./db").then(async ({ pool }) => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const { rows } = await client.query(
            // Slice 0: any admin-tier role (owner, platform_admin, the `admin` alias) is left alone, so this
            // never demotes the owner; a promotion lands on platform_admin, never owner.
            "SELECT id, role FROM users WHERE email = $1 AND role NOT IN ('owner', 'platform_admin', 'admin') FOR UPDATE",
            [bootstrapAdminEmail],
          );
          if (rows.length > 0) {
            const { id, role: oldRole } = rows[0];
            await client.query("UPDATE users SET role = 'platform_admin' WHERE id = $1", [id]);
            // id has no DB-side default (schema uses a client-side $defaultFn),
            // so it must be supplied explicitly in raw SQL.
            await client.query(
              `INSERT INTO access_audit_logs (id, actor_id, actor_role, action, resource_type, resource_id, target_user_id, metadata)
               VALUES ($1, $2, $3, 'role_change', 'user', $2, $2, $4)`,
              [crypto.randomUUID(), id, "system", JSON.stringify({ oldRole, newRole: "platform_admin", reason: "admin_email_bootstrap" })],
            );
            await client.query("COMMIT");
            logger.info({ email: bootstrapAdminEmail, oldRole }, "Admin bootstrap promotion from ADMIN_EMAIL (audited)");
          } else {
            await client.query("ROLLBACK");
          }
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          logger.error({ err }, "Admin bootstrap failed (promotion rolled back)");
        } finally {
          client.release();
        }
      }).catch((err) => logger.error({ err }, "Admin bootstrap import failed"));
    }

    // Boot removals (ledger `2026-10-18-boot-removals`): the Unsplash gem-photo backfill no longer runs at
    // boot — it called an external API on every start for every gem still without a photo. An admin runs
    // it on purpose: POST /api/admin/gems/backfill-photos.
    runDatabaseSeeding()
      .catch(err => {
        logger.error({ err }, "FATAL: Database seeding failed — shutting down");
        process.exit(1);
      });
  }

  if (process.env.NODE_ENV === "production") {
    // Server is already listening (pre-bound before migrations).
    // API routes are now registered — call startup tasks directly.
    onServerReady(_listenPort);
  } else {
    // SO_REUSEPORT is unsupported on Windows — leaving it on makes the bind fail on any port.
    httpServer.listen(
      { port: _listenPort, host: _listenHost, reusePort: process.platform !== "win32" },
      () => onServerReady(_listenPort),
    );
  }
})();

// ── Graceful Shutdown ────────────────────────────────────────────────────────
// On SIGTERM (Replit deploy swap, Kubernetes pod eviction, etc.) or SIGINT
// (Ctrl-C in dev), stop accepting new requests, let in-flight requests drain
// (up to 10 s), then release the DB pool and exit cleanly.
// Without this, the process is SIGKILL-ed mid-request causing orphaned DB
// transactions and incomplete webhook processing.

function gracefulShutdown(signal: string): void {
  logger.info({ signal }, "Shutdown signal received — draining in-flight requests");

  // Stop accepting new connections immediately
  httpServer.close(async () => {
    logger.info("HTTP server closed — no new connections accepted");

    // Give schedulers a moment to finish their current tick
    try {
      cacheSchedulerService.stop?.();
      bookingExpiryScheduler.stop?.();
      adminDigestScheduler.stop?.();
    } catch (_) {
      // scheduler stop is best-effort
    }

    // Close the PostgreSQL connection pool
    try {
      const { pool, backgroundPool } = await import("./db");
      await Promise.all([pool.end(), backgroundPool.end()]);
      logger.info("Database pools closed cleanly");
    } catch (err) {
      logger.error({ err }, "Error closing database pool during shutdown");
    }

    logger.info("Graceful shutdown complete");
    process.exit(0);
  });

  // Force-kill if drain takes longer than 10 seconds
  setTimeout(() => {
    logger.error("Graceful shutdown timed out after 10 s — forcing exit");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT",  () => gracefulShutdown("SIGINT"));

// Catch unhandled promise rejections so they surface in logs instead of
// silently crashing the process in older Node versions.
process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled promise rejection");
});
