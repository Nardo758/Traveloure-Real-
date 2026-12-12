import { test } from "node:test";
import assert from "node:assert/strict";
import { eventWhenText, todayInCity } from "../event-when";

const NOW = new Date("2026-12-05T03:00:00Z"); // 12:00 on Dec 5 in Tokyo

test("event date lines use the event city's today", () => {
  assert.equal(todayInCity(NOW, "Kyoto"), "2026-12-05");
  assert.equal(
    eventWhenText({ firstDate: "2026-10-23", lastDate: "2026-12-13", city: "Kyoto", now: NOW }),
    "Now until Dec 13",
  );
  assert.equal(
    eventWhenText({ firstDate: "2026-11-17", lastDate: "2026-12-05", city: "Kyoto", now: NOW }),
    "Last day today",
  );
  assert.equal(
    eventWhenText({ firstDate: "2026-12-31", lastDate: "2026-12-31", city: "Kyoto", now: NOW }),
    "Thu, Dec 31",
  );
  assert.equal(
    eventWhenText({ firstDate: "2026-12-20", lastDate: "2027-01-05", city: "Kyoto", now: NOW }),
    "Dec 20 - Jan 5",
  );
});

test("a Tokyo boundary date is not shifted by the viewer's zone", () => {
  const lateUtc = new Date("2026-12-04T16:00:00Z"); // 01:00 Dec 5 Tokyo
  assert.equal(todayInCity(lateUtc, "Kyoto"), "2026-12-05");
  assert.equal(
    eventWhenText({ firstDate: "2026-12-05", lastDate: "2026-12-05", city: "Kyoto", now: lateUtc }),
    "Last day today",
  );
});
