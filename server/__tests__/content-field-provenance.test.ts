import { test } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { contentFieldProvenance } from "@shared/schema";

test("473 lookup pointer only and one current per field", async () => {
  const entity = `p4test-prov-${Date.now()}`;
  try {
    await assert.rejects(() => db.insert(contentFieldProvenance).values({ entityType: "place", entityId: entity, fieldName: "description", sourceType: "lookup", quote: "copied" }));
    await db.insert(contentFieldProvenance).values({ entityType: "place", entityId: entity, fieldName: "name", sourceType: "official", sourceUrl: "https://example.test" });
    await assert.rejects(() => db.insert(contentFieldProvenance).values({ entityType: "place", entityId: entity, fieldName: "name", sourceType: "official" }));
    await db.insert(contentFieldProvenance).values({ entityType: "place", entityId: entity, fieldName: "name", sourceType: "official", status: "superseded" });
    const rows = await db.select().from(contentFieldProvenance).where(eq(contentFieldProvenance.entityId, entity));
    assert.equal(rows.length, 2);
  } finally {
    await db.delete(contentFieldProvenance).where(eq(contentFieldProvenance.entityId, entity));
  }
});
