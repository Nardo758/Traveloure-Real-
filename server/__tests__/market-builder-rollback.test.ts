import { test, expect, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketBuildArtifacts } from "@shared/schema";

vi.mock("../services/market-builder/artifact-store", () => ({
  insertArtifact: async () => { throw new Error("injected_artifact_failure"); },
}));

test("F5 injected artifact failure rolls back the step update", async () => {
  const { startBuild, completeStep } = await import("../services/market-builder/queue");
  const city = `p4test-rollback-${Date.now()}`;
  const build = await startBuild({ city, country: "Testland", timeZone: "Asia/Tokyo" });
  try {
    await db.update(marketBuildSteps).set({ status: "running", leaseUntil: new Date(Date.now() + 60_000) }).where(eq(marketBuildSteps.buildId, build.id));
    const [step] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    await expect(completeStep(step.id, [{ chunkKey: step.chunkKey, data: { ok: true }, authoredBy: "ai:noop" }])).rejects.toThrow("injected_artifact_failure");
    const [after] = await db.select().from(marketBuildSteps).where(eq(marketBuildSteps.id, step.id));
    const rows = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    expect(after.status).toBe("running");
    expect(rows.length).toBe(0);
  } finally {
    await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, city));
  }
});
