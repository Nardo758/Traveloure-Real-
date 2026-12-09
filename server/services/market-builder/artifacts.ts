/** Market Builder P4 F8: artifact versioning and gate snapshots. No route or stage wiring. */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { marketBuildArtifacts, marketBuildGates } from "@shared/schema";

export class ArtifactSupersedeError extends Error {
  constructor(message = "artifact_not_supersedable") { super(message); this.name = "ArtifactSupersedeError"; }
}

function stable(value: any): any {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  }
  return value;
}

export function gateSnapshotHash(rows: readonly any[]): string {
  const kept = rows
    .filter((r) => r.status !== "superseded" && r.status !== "rejected")
    .slice()
    .sort((a, b) => String(a.stage).localeCompare(String(b.stage))
      || String(a.chunkKey ?? a.chunk_key).localeCompare(String(b.chunkKey ?? b.chunk_key))
      || String(a.subjectKey ?? a.subject_key ?? "").localeCompare(String(b.subjectKey ?? b.subject_key ?? ""))
      || Number(a.version) - Number(b.version));
  const payload = kept.map((r) => ({
    id: r.id,
    version: Number(r.version),
    subjectKey: r.subjectKey ?? r.subject_key ?? "",
    data: stable(r.data ?? {}),
  }));
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export async function supersedeArtifact(artifactId: string, newData: Record<string, unknown>, authoredBy: string): Promise<any> {
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(marketBuildArtifacts).where(eq(marketBuildArtifacts.id, artifactId)).limit(1);
    if (!old || !["draft", "accepted"].includes(old.status)) throw new ArtifactSupersedeError();
    const [created] = await tx.insert(marketBuildArtifacts).values({
      buildId: old.buildId,
      stage: old.stage,
      chunkKey: old.chunkKey,
      subjectKey: old.subjectKey,
      data: newData,
      authoredBy,
      kind: old.kind,
      status: "draft",
      version: old.version + 1,
      supersedesId: old.id,
    }).returning();
    const changed = await tx.update(marketBuildArtifacts)
      .set({ status: "superseded" })
      .where(and(eq(marketBuildArtifacts.id, old.id), eq(marketBuildArtifacts.status, old.status)))
      .returning({ id: marketBuildArtifacts.id });
    if (changed.length === 0) throw new ArtifactSupersedeError("artifact_stale");
    return created;
  });
}

export async function recordGateSnapshot(gateId: string, hash: string): Promise<void> {
  await db.update(marketBuildGates).set({ snapshotHash: hash }).where(eq(marketBuildGates.id, gateId));
}
