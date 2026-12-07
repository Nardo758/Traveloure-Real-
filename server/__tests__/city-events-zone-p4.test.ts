import { test } from "node:test";
import assert from "node:assert/strict";
import { toCityEventCard } from "../services/city-events.service";

test("city-events card uses a passed non-Kyoto zone, Kyoto unchanged", () => {
  const row: any = {
    id: "p4test-zone", sourceId: "p4test-zone", city: "Panaji", title: "Zone test",
    startsAt: "2026-12-07T20:00:00Z", endsAt: "2026-12-07T21:00:00Z", lastDate: "2026-12-08",
    withdrawnAt: null, venueLat: null, venueLng: null, neighbourhoodId: null,
  };
  const ny = toCityEventCard(row, null, new Date("2026-12-07T22:00:00Z"), null, "America/New_York");
  const kyoto = toCityEventCard({ ...row, city: "Kyoto" }, null, new Date("2026-12-07T22:00:00Z"), null, "Asia/Tokyo");
  assert.equal(ny.firstDate, "2026-12-07");
  assert.equal(kyoto.firstDate, "2026-12-08");
});
