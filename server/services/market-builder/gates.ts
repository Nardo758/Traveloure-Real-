/** P5 G1 gate decisions. Owner-only route enforcement is separate; this service never takes an actor from a body. */
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { marketBuildGates, marketBuilds } from "@shared/schema";

export class GateError extends Error {
  constructor(public code: "not_found" | "already_decided" | "gate_not_approved") { super(code); }
}

export async function decideGate(buildId: string, gate: string, decision: "approved" | "changes_requested", actorId: string): Promise<void> {
  const [row] = await db.select().from(marketBuildGates).where(and(eq(marketBuildGates.buildId, buildId), eq(marketBuildGates.gate, gate))).limit(1);
  if (!row) throw new GateError("not_found");
  if (row.status !== "pending") throw new GateError("already_decided");
  await db.transaction(async (tx) => {
    await tx.update(marketBuildGates).set({ status: decision, decidedBy: actorId, decidedAt: new Date() }).where(eq(marketBuildGates.id, row.id));
    if (decision === "approved") await tx.update(marketBuilds).set({ status: "queued", updatedAt: new Date() }).where(eq(marketBuilds.id, buildId));
  });
}

export async function assertGateApproved(buildId: string, gate: string): Promise<void> {
  const [row] = await db.select().from(marketBuildGates).where(and(eq(marketBuildGates.buildId, buildId), eq(marketBuildGates.gate, gate))).limit(1);
  if (!row || row.status !== "approved") throw new GateError("gate_not_approved");
}
