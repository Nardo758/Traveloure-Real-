import { test } from "node:test";
import assert from "node:assert/strict";
import { composeCalendarEvents } from "../services/events-calendar.service";

test("events-calendar uses a passed non-Kyoto zone; Kyoto unchanged", () => {
  const now = new Date("2026-12-07T20:00:00Z");
  const row: any = {
    id: "p4test-cal", sourceId: "p4test-cal", city: "Panaji", venue: "Test venue", title: "Zone test",
    startsAt: "2026-12-07T10:00:00Z", endsAt: "2026-12-07T11:00:00Z", lastDate: "2026-12-07",
    withdrawnAt: null, venueLat: null, venueLng: null, neighbourhoodId: null, vertical: null,
  };
  const ny = composeCalendarEvents([row], new Map(), ["2026-12"], now, null, new Map([["goa", "America/New_York"]]));
  const kyoto = composeCalendarEvents([{ ...row, city: "Kyoto" }], new Map(), ["2026-12"], now, null, new Map([["kyoto", "Asia/Tokyo"]]));
  assert.equal(ny.length, 1);
  assert.equal(kyoto.length, 0);
});
