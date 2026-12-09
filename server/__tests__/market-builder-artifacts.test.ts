import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { marketBuilds, marketBuildArtifacts, marketBuildGates } from "@shared/schema";
import { startBuild } from "../services/market-builder/queue";
import { ArtifactSupersedeError, gateSnapshotHash, recordGateSnapshot, supersedeArtifact } from "../services/market-builder/artifacts";

const slug = `p4test-f8-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function setup() {
  const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
  const [gate] = await db.insert(marketBuildGates).values({ buildId: build.id, gate: "G4" }).returning();
  const [a] = await db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "a", data: { z: 1, a: 2 }, authoredBy: "ai:noop" }).returning();
  return { build, gate, a };
}
async function cleanup() { await db.delete(marketBuilds).where(eq(marketBuilds.marketSlug, slug)); }

test("471 subject key: two subjects coexist, same subject+version does not duplicate", async () => {
  try {
    const build = await startBuild({ city: slug, country: "Testland", timeZone: "Asia/Tokyo" });
    await db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "c", subjectKey: "a", data: {}, authoredBy: "ai:noop" });
    await db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "c", subjectKey: "b", data: {}, authoredBy: "ai:noop" });
    const rows = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    assert.equal(rows.length, 2);
    const dup = await db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "c", subjectKey: "a", version: 1, data: {}, authoredBy: "ai:noop" }).onConflictDoNothing().returning();
    assert.equal(dup.length, 0);
  } finally { await cleanup(); }
});

test("F8 duplicate version rejected; supersede links v2 and marks v1 superseded; hash stable and changes", async () => {
  try {
    const { build, gate, a } = await setup();
    await assert.rejects(() => db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "a", version: 1, data: {}, authoredBy: "x" }));
    const dup = await db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "a", version: 1, data: {}, authoredBy: "x" }).onConflictDoNothing().returning();
    assert.equal(dup.length, 0);
    await assert.rejects(() => db.insert(marketBuildArtifacts).values({ buildId: build.id, stage: "noop", chunkKey: "bad", version: 99, status: "unknown", data: {}, authoredBy: "x" }));
    const v2 = await supersedeArtifact(a.id, { z: 9 }, "ai:noop");
    const [old] = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.id, a.id));
    assert.equal(v2.version, 2);
    assert.equal(v2.supersedesId, a.id);
    assert.equal(old.status, "superseded");
    await assert.rejects(() => supersedeArtifact(a.id, { z: 10 }, "ai:noop"), ArtifactSupersedeError);

    const rows = await db.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.buildId, build.id));
    const h1 = gateSnapshotHash(rows);
    const h2 = gateSnapshotHash([...rows].reverse());
    assert.equal(h1, h2);
    const before = gateSnapshotHash(rows.filter((r) => r.id !== v2.id));
    assert.notEqual(before, h1);
    await recordGateSnapshot(gate.id, h1);
    const [g] = await db.select().from(marketBuildGates).where(eq(marketBuildGates.id, gate.id));
    assert.equal(g.snapshotHash, h1);
    assert.equal(g.decidedBy, null);
  } finally { await cleanup(); }
});
