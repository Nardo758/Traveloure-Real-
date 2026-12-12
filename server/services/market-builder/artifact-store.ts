/** The one artifact insert used by completeStep. Extracted so a test can mock the writer. */
import { marketBuildArtifacts } from "@shared/schema";

export async function insertArtifact(tx: any, values: any): Promise<void> {
  await tx.insert(marketBuildArtifacts).values(values).onConflictDoNothing();
}
