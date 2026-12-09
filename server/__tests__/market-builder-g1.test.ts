import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuildGates, marketBuilds } from "@shared/schema";
import { startBuild } from "../services/market-builder/queue";
import { assertGateApproved, decideGate, GateError } from "../services/market-builder/gates";

test("G1: S6 refuses before approval; owner decision moves build; reject keeps it", async () => {
  const city = `p4test-g1-${Date.now()}`;
  const build = await startBuild({ city, country: "Testland", timeZone: "Asia/Tokyo" });
  try {
    await db.insert(marketBuildGates).values({ buildId: build.id, gate: "G1" });
    await assert.rejects(() => assertGateApproved(build.id, "G1"), (e: any) => e instanceof GateError && e.code === "gate_not_approved");
    await decideGate(build.id, "G1", "approved", "owner-id");
    await assertGateApproved(build.id, "G1");
    const [gate] = await db.select().from(marketBuildGates).where(eq(marketBuildGates.buildId, build.id));
    const [row] = await db.select().from(marketBuilds).where(eq(marketBuilds.id, build.id));
    assert.equal(gate.status, "approved");
    assert.equal(gate.decidedBy, "owner-id");
    assert.equal(row.status, "queued");
    await assert.rejects(() => decideGate(build.id, "G1", "changes_requested", "owner-id"), (e: any) => e.code === "already_decided");
  } finally {
    await db.delete(marketBuilds).where(eq(marketBuilds.id, build.id));
    await db.delete(marketBuildGates).where(eq(marketBuildGates.buildId, build.id));
  }
});
