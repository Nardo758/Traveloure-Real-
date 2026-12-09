import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketBuildArtifacts } from "@shared/schema";
import { startBuild } from "../services/market-builder/queue";
import { runOneStep } from "../services/market-builder/runner";
import { checkBlueprint } from "@shared/market-blueprint";

const fixture = JSON.parse(fs.readFileSync("server/__tests__/fixtures/market-builder/tokyo-s1-s3.json", "utf8"));
const city = `p4test-tokyo-${Date.now()}`;

test("Tokyo build runs S1-S3 with stub adapters; artifacts pass; no duplicates", async () => {
  const before: any = await db.execute(sql`SELECT count(*)::int AS n FROM travel_pulse_hidden_gems`);
  const build = await startBuild({ city, country: "Japan", timeZone: "Asia/Tokyo" });
  try {
    await db.delete(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    await db.insert(marketBuildSteps).values([
      { buildId: build.id, stage: "area", chunkKey: "areas", status: "pending" },
      { buildId: build.id, stage: "source", chunkKey: "sources", status: "pending" },
      { buildId: build.id, stage: "extract", chunkKey: "extract", status: "pending" },
    ]);
    const adapters: any = {
      geo: {
        extractMarketGeography: async () => ({ points: [{ entityId: "ueno", lat: 35.7, lng: 139.7 }] }),
        extractNeighborhoods: async () => [{ slug: "ueno", osmNodeId: "1", lat: 35.7, lng: 139.7 }],
        matchCentroid: () => null,
      },
      research: { suggestSources: async () => fixture.suggestions },
      fetch: { crawlDmoSource: async () => fixture.page },
      extract: { extractFields: async () => fixture.fields },
    };
    for (let i = 0; i < 3; i++) await runOneStep(new Date(), build.id, { adapters });
    const artifacts = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    assert.ok(artifacts.length >= 4, `artifacts ${artifacts.length}`);
    for (const artifact of artifacts) assert.equal(checkBlueprint([{ kind: "area", data: artifact.data as any }], "G1").ok, true);
    const sourceRows = artifacts.filter((a) => a.stage === "source");
    assert.equal(sourceRows.length, 1, "lookup suggestion refused");
    const extractRows = artifacts.filter((a) => a.stage === "extract");
    assert.ok(extractRows.some((a) => (a.data as any).value === "NOT ON SITE"));
    assert.equal((await runOneStep(new Date(), build.id, { adapters })).ran, false);
  } finally {
    await db.delete(marketBuilds).where(eq(marketBuilds.id, build.id));
  }
  const after: any = await db.execute(sql`SELECT count(*)::int AS n FROM travel_pulse_hidden_gems`);
  assert.equal(after.rows?.[0]?.n ?? after[0]?.n, before.rows?.[0]?.n ?? before[0]?.n);
});
