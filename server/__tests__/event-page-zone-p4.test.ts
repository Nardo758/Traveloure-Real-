import { test } from "node:test";
import assert from "node:assert/strict";
import { composeMoreInCity } from "../services/event-page.service";

test("event-page uses a passed non-Kyoto zone; Kyoto unchanged", () => {
  const now = new Date("2026-12-07T20:00:00Z");
  const row: any = {
    id: "p4test-more", sourceId: "p4test-more", city: "Panaji", venue: "Test venue", title: "Zone test",
    startsAt: "2026-12-07T10:00:00Z", endsAt: "2026-12-07T11:00:00Z", lastDate: "2026-12-07",
    withdrawnAt: null, venueLat: null, venueLng: null, venueLocality: null,
  };
  const ny = composeMoreInCity([row], "self", now, 10, "America/New_York");
  const kyoto = composeMoreInCity([{ ...row, city: "Kyoto" }], "self", now, 10, "Asia/Tokyo");
  assert.equal(ny.length, 1);
  assert.equal(kyoto.length, 0);
});
