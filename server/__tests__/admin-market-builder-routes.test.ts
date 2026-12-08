import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketProfiles, users } from "@shared/schema";
import { startHandler, cancelHandler, raiseBudgetHandler } from "../routes/admin-market-builder.routes";
import { ownerOnly } from "../routes/admin-ai-models.routes";

const city = `p4test-route-${Date.now()}`;
const res = () => ({ statusCode: 200, body: null as any, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } });

test("admin build routes: non-admin 403, bad body 400, owner 200", async () => {
  const denied = res();
  ownerOnly({ staffActor: { role: "platform_admin" } }, denied, () => {});
  assert.equal(denied.statusCode, 403);
  try {
    const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.email, "qa-owner@traveloure-qa.test")).limit(1);
    assert.ok(owner);
    const bad = res();
    await startHandler({ body: { city: "" }, user: { id: owner.id }, staffActor: { role: "owner" } }, bad);
    assert.equal(bad.statusCode, 400);
    const ok = res();
    await startHandler({ body: { city, country: "Testland", timeZone: "Asia/Tokyo", budgetUsd: 25 }, user: { id: owner.id }, staffActor: { role: "owner" } }, ok);
    assert.equal(ok.statusCode, 201);
    const id = ok.body.build.id as string;
    const cancel = res();
    await cancelHandler({ params: { id }, user: { id: owner.id }, staffActor: { role: "owner" } }, cancel);
    assert.equal(cancel.statusCode, 200);
    const raise = res();
    await raiseBudgetHandler({ params: { id }, body: { budgetUsdCap: 0 }, user: { id: owner.id }, staffActor: { role: "owner" } }, raise);
    assert.equal(raise.statusCode, 400);
  } finally {
    await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, city));
    await db.delete(marketProfiles).where(eq(marketProfiles.marketSlug, city));
  }
});
