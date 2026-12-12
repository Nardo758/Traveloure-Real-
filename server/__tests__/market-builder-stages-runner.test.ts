import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../db";
import { marketBuilds, marketBuildSteps, marketBuildArtifacts, travelPulseHiddenGems, cityEvents, cityNeighborhoods } from "@shared/schema";
import { startBuild } from "../services/market-builder/queue";
import { runOneStep } from "../services/market-builder/runner";
import { checkBlueprint } from "@shared/market-blueprint";

const fixture = JSON.parse(fs.readFileSync("server/__tests__/fixtures/market-builder/tokyo-s1-s3.json", "utf8"));
const city = `p4test-tokyo-${Date.now()}`;

async function liveRowsHash(): Promise<string> {
  const [gems, events, hoods] = await Promise.all([
    db.select().from(travelPulseHiddenGems),
    db.select().from(cityEvents),
    db.select().from(cityNeighborhoods),
  ]);
  const rows = [...gems, ...events, ...hoods].sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

test("Tokyo build runs S1-S3 with stub adapters; artifacts pass; no duplicates", async () => {
  const beforeHash = await liveRowsHash();
  const build = await startBuild({ city, country: "Japan", timeZone: "Asia/Tokyo" });
  try {
    await db.delete(marketBuildSteps).where(eq(marketBuildSteps.buildId, build.id));
    await db.insert(marketBuildSteps).values([
      { buildId: build.id, stage: "area", chunkKey: "areas", status: "pending" },
      { buildId: build.id, stage: "source", chunkKey: "sources", status: "pending" },
      { buildId: build.id, stage: "extract", chunkKey: "extract", status: "pending" },
      { buildId: build.id, stage: "assign", chunkKey: "assign", status: "pending" },
      { buildId: build.id, stage: "photos", chunkKey: "photos", status: "pending" },
    ]);
    const adapters: any = {
      geo: {
        extractMarketGeography: async () => ({ points: [{ entityId: "ueno", lat: 35.7, lng: 139.7 }] }),
        extractNeighborhoods: async () => [{ slug: "ueno", osmNodeId: "1", lat: 35.7, lng: 139.7 }],
        matchCentroid: () => null,
        regeocode: async () => ({ lat: 35.7, lng: 139.7 }),
      },
      research: { suggestSources: async () => fixture.suggestions },
      fetch: { crawlDmoSource: async () => fixture.page },
      extract: { extractFields: async () => ({ ...fixture.fields, events: fixture.events }) },
      photo: { searchUnsplash: async () => Array.from({ length: 5 }, (_, i) => ({ author: "a", licence: "Unsplash License", url: `https://upload.wikimedia.org/x/${640 + i}px-a.jpg` })), searchCommons: async () => [], commonsImageInfo: async () => [], rank: async (c: any[]) => c },
    };
    for (let i = 0; i < 3; i++) await runOneStep(new Date(), build.id, { adapters });
    await db.insert(marketBuildArtifacts).values([
      { buildId: build.id, stage: "extract", chunkKey: "extract", subjectKey: "place-a", data: { kind: "place", id: "a", coords: { lat: 35.7, lng: 139.7 } }, authoredBy: "test" },
      { buildId: build.id, stage: "extract", chunkKey: "extract", subjectKey: "place-b", data: { kind: "place", id: "b", coords: null }, authoredBy: "test" },
    ]);
    await runOneStep(new Date(), build.id, { adapters });
    await runOneStep(new Date(), build.id, { adapters });
    const artifacts = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    assert.ok(artifacts.length >= 4, `artifacts ${artifacts.length}`);
    for (const artifact of artifacts) assert.equal(checkBlueprint([{ kind: "area", data: artifact.data as any }], "G1").ok, true);
    const sourceRows = artifacts.filter((a) => a.stage === "source");
    assert.equal(sourceRows.length, 1, "lookup suggestion refused");
    assert.equal((sourceRows[0].data as any).odpt, "not_configured");
    const extractRows = artifacts.filter((a) => a.stage === "extract");
    assert.ok(extractRows.some((a) => (a.data as any).value === "NOT ON SITE"));
    assert.ok(extractRows.some((a) => (a.data as any).kind === "event" && (a.data as any).id === "future"));
    assert.equal(extractRows.some((a) => (a.data as any).kind === "event" && (a.data as any).id === "past"), false);
    const assigned = artifacts.filter((a) => a.stage === "assign");
    assert.ok(assigned.some((a) => (a.data as any).areaMethod === "source"));
    assert.ok(assigned.some((a) => (a.data as any).areaMethod === "geocode"));
    assert.ok(artifacts.some((a) => a.stage === "photos" && (a.data as any).kind === "photo_candidate"));
    const photos = artifacts.filter((a) => a.stage === "photos" && (a.data as any).kind === "photo_candidate").map((a) => (a.data as any).url);
    const covers = artifacts.filter((a) => a.stage === "photos" && (a.data as any).kind === "area_cover_candidate").map((a) => (a.data as any).url);
    assert.ok(covers.length >= 1);
    assert.equal(covers.some((u) => photos.includes(u)), false, "cover never reuses a feed photo");    assert.equal((await runOneStep(new Date(), build.id, { adapters })).ran, false);
  } finally {
    await db.delete(marketBuilds).where(eq(marketBuilds.id, build.id));
  }
  const afterHash = await liveRowsHash();
  assert.equal(afterHash, beforeHash, "live content rows unchanged");
});
