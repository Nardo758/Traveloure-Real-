import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NOT_ON_SITE, dropPastEvents, extractSubjectKey, fieldProvenance, groundedField, prepareEvents } from "../services/market-builder/s3-extract";

const eventsFixture = JSON.parse(fs.readFileSync("server/__tests__/fixtures/market-builder/tokyo-s3-events.json", "utf8"));

test("S3 resolves event days in the profile zone and drops the past one", async () => {
  const kept = await prepareEvents(eventsFixture.events, "kyoto", new Date(eventsFixture.now));
  assert.deepEqual(kept.map((e) => e.id), ["future"]);
});

test("S3 fabricated field is NOT ON SITE; quoted field is kept", () => {
  const page = "The garden opens at 9am.\nClosed Mondays.";
  assert.equal(groundedField("9am", "opens at 9am", page), "9am");
  assert.equal(groundedField("hours", "opens at 11am", page), NOT_ON_SITE);
  assert.equal(groundedField("hours", null, page), NOT_ON_SITE);
});

test("S3 event ending yesterday in Tokyo but today in UTC is dropped", () => {
  const events = [
    { id: "yesterday", lastDate: "2026-12-07" },
    { id: "today", lastDate: "2026-12-08" },
  ];
  // At 2026-12-07T16:30Z Tokyo is already Dec 8.
  assert.deepEqual(dropPastEvents(events, "2026-12-08").map((e) => e.id), ["today"]);
});

test("S3 provenance shape and idempotent subject key", () => {
  assert.equal(extractSubjectKey("place-1", "hours"), "place-1:hours");
  const p = fieldProvenance({ entityType: "place", entityId: "place-1", fieldName: "hours", quote: "opens at 9am", sourceType: "official", sourceUrl: "https://example.test", buildId: null });
  assert.equal(p.status, "current");
  assert.equal(p.sourceType, "official");
});
