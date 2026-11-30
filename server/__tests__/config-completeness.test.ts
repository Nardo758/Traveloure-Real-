import { describe, it, expect } from "vitest";
import { db } from "../db";
import { optimizationFees } from "@shared/schema";
import { eq } from "drizzle-orm";
import { getBand } from "../services/commission";
import {
  OPTIMIZATION_COMPLEXITY_TIERS,
  OPTIMIZATION_EVENT_TYPES,
  RESOLVER_FEE_BAND_REQUIREMENTS,
} from "../services/fee-band-requirements";

/**
 * 3.0.1b — Config-completeness test.
 *
 * Enumerates every required optimize-fee and commission row and asserts each
 * is present in seed/DB. Guarantees the resolvers never throw in prod AND
 * catches a missing row in CI before deploy.
 *
 * If this test fails, run `npm run migrate:bootstrap` to apply missing migrations.
 */

describe("config completeness", () => {
  it("all required optimization_fees rows are present", async () => {
    for (const eventType of OPTIMIZATION_EVENT_TYPES) {
      const [row] = await db
        .select({ priceCents: optimizationFees.priceCents, isActive: optimizationFees.isActive })
        .from(optimizationFees)
        .where(eq(optimizationFees.eventType, eventType))
        .limit(1);

      expect(row, `eventType=${eventType} must be seeded`).toBeDefined();
      expect(row!.isActive, `eventType=${eventType} must be active`).toBe(true);
    }
  });

  it("all required tier-level defaults are present", async () => {
    for (const tier of OPTIMIZATION_COMPLEXITY_TIERS) {
      const [row] = await db
        .select({ priceCents: optimizationFees.priceCents, isActive: optimizationFees.isActive })
        .from(optimizationFees)
        .where(eq(optimizationFees.complexityTier, tier))
        .limit(1);

      expect(row, `tier=${tier} default must be seeded`).toBeDefined();
      expect(row!.isActive, `tier=${tier} default must be active`).toBe(true);
    }
  });

  it("all required fee_bands are present and active", async () => {
    for (const requirement of RESOLVER_FEE_BAND_REQUIREMENTS.filter((item) => item.required)) {
      const band = await getBand(requirement.bandKey);
      expect(band, `bandKey=${requirement.bandKey} must be seeded and active`).toBeDefined();
      expect(
        band!.rateType,
        `bandKey=${requirement.bandKey} must use rate_type=${requirement.expectedType}`,
      ).toBe(requirement.expectedType);
    }
  });

  it("beta_flat is active for the beta period (R273 amends ruling 49)", async () => {
    // getBand only returns active bands. Migration 178 deactivated this row;
    // migration 338 turns it back on, and charge paths must see it.
    // 0 is a legal rate: migration 452 sets the provider beta take to 0 (providers keep 100%),
    // so this asserts the band IS the beta take, not that the take is positive.
    const band = await getBand("beta_flat");
    expect(band, "beta_flat must be active").not.toBeNull();
    expect(band!.rateType).toBe("percent");
    expect(band!.rate).toBeGreaterThanOrEqual(0);
    expect(band!.rate).toBeLessThanOrEqual(1);
  });
});
