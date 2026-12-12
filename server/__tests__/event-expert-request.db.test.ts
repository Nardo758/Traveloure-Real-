import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { expertRequests } from "@shared/schema";
import { bookingService } from "../services/booking.service";

test("an event help request lands in the existing expert_requests queue with no expert", async () => {
  const userId = `event-help-${crypto.randomUUID()}`;
  try {
    const { requestId } = await bookingService.submitExpertRequest({
      userId,
      destination: "Kyoto",
      requestType: "event_help",
      notes: "Event help: Kaomise kabuki at Minamiza (2026-12-01)",
      optimizationContext: {
        destination: "Kyoto",
        event: { id: "minamiza-kaomise-2026", title: "Kaomise kabuki at Minamiza", firstDate: "2026-12-01", city: "Kyoto" },
        planSnapshot: { destination: "Kyoto", startDate: "2026-12-01", endDate: "2026-12-24", travelers: 1, interests: [] },
      },
    });
    const [row] = await db.select().from(expertRequests).where(eq(expertRequests.id, requestId));
    assert.equal(row.userId, userId);
    assert.equal(row.destinationCity, "Kyoto");
    assert.equal(row.status, "queued");
    assert.equal(row.assignedExpertId, null);
  } finally {
    await db.delete(expertRequests).where(eq(expertRequests.userId, userId));
  }
});
