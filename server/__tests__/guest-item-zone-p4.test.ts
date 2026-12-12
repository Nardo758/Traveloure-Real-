import { test } from "node:test";
import assert from "node:assert/strict";
import { eventDayInMarket } from "../services/guest-item-source.service";

test("guest-item-source uses a passed non-Kyoto zone; Kyoto unchanged", () => {
  const at = "2026-12-07T20:00:00Z";
  assert.equal(eventDayInMarket(at, "goa", "America/New_York"), "2026-12-07");
  assert.equal(eventDayInMarket(at, "kyoto", "Asia/Tokyo"), "2026-12-08");
});
