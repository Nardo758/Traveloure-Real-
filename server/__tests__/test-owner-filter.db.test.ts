/**
 * B2(e): the ONE test-owner predicate excludes a service whose owner is is_test = TRUE, while the
 * same service owned by a normal account is present.
 *
 * Disposable database only. Rows this file writes are deleted in `finally`.
 *
 * Run: npx tsx --test --test-concurrency=1 --test-force-exit server/__tests__/test-owner-filter.db.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { providerServices, users } from "@shared/schema";
import { invalidateLocationViewCache, locationViewService } from "../services/location-view.service";

const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
function assertDisposableDb() {
  if (process.env.JOURNEY_DB_WRITES_OK === "1") return;
  const host = new URL(process.env.DATABASE_URL ?? "postgres://x@invalid/x").hostname.toLowerCase();
  if (!DISPOSABLE_HOSTS.has(host)) throw new Error(`refusing to write to non-disposable database host ${host}`);
}

const TEST_TITLE = "ZZ test-owner filtered service";
const NORMAL_TITLE = "ZZ normal-owner visible service";

test("B2(e) a test-owner service is absent and a normal-owner service is present", async () => {
  assertDisposableDb();
  const testUserId = `test-owner-${crypto.randomUUID()}`;
  const normalUserId = `normal-owner-${crypto.randomUUID()}`;
  const testServiceId = crypto.randomUUID();
  const normalServiceId = crypto.randomUUID();
  const category = (await db.execute(sql`SELECT id FROM service_categories WHERE category_key = 'activity_provider' LIMIT 1`)).rows?.[0] as any;
  try {
    await db.insert(users).values([
      { id: testUserId, email: `${testUserId}@traveloure.test`, role: "service_provider", isTest: true },
      { id: normalUserId, email: `${normalUserId}@example.test`, role: "service_provider", isTest: false },
    ]);
    await db.insert(providerServices).values([
      {
        id: testServiceId,
        userId: testUserId,
        serviceName: TEST_TITLE,
        categoryId: category?.id ?? null,
        city: "Kyoto",
        location: "Kyoto, Japan",
        price: "45",
        priceType: "fixed",
        status: "active",
        approvalStatus: "approved",
        latitude: "35.0037",
        longitude: "135.7788",
      },
      {
        id: normalServiceId,
        userId: normalUserId,
        serviceName: NORMAL_TITLE,
        categoryId: category?.id ?? null,
        city: "Kyoto",
        location: "Kyoto, Japan",
        price: "45",
        priceType: "fixed",
        status: "active",
        approvalStatus: "approved",
        latitude: "35.0037",
        longitude: "135.7788",
      },
    ]);
    invalidateLocationViewCache("Kyoto");
    const view: any = await locationViewService.getLocationView("Kyoto", "Japan", {});
    const services: any[] = view.services?.data ?? [];
    const names = services.map((s) => s.serviceName);
    assert.equal(names.includes(TEST_TITLE), false, "a test-owner service is excluded");
    assert.equal(names.includes(NORMAL_TITLE), true, "a normal-owner service is present");
  } finally {
    await db.delete(providerServices).where(inArray(providerServices.id, [testServiceId, normalServiceId]));
    await db.delete(users).where(inArray(users.id, [testUserId, normalUserId]));
  }
});
