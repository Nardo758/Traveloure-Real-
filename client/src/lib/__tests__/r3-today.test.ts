import { test } from "node:test";
import assert from "node:assert/strict";
import { CITY_ZONES, cityZoneKey, machineDayIn, planTodayDay, timeZoneForDestination } from "../r3-today";

test("[u10] Today is the plan city's day, not the device's, near midnight", () => {
  // 2026-11-29T03:30Z is still Nov 28 in New York (22:30) and already Nov 29 in Tokyo (12:30).
  const now = new Date("2026-11-29T03:30:00.000Z");
  assert.equal(machineDayIn("America/New_York", now), "2026-11-28");
  assert.equal(machineDayIn("Asia/Tokyo", now), "2026-11-29");
  // A Kyoto plan starting Nov 29 is on its FIRST day for the traveler in New York, because Kyoto has turned over.
  assert.equal(planTodayDay("2026-11-29", 3, "Asia/Tokyo", now), 1);
  // The device's own zone would say "not started" - which is exactly the bug this rules out.
  assert.equal(planTodayDay("2026-11-29", 3, "America/New_York", now), null);
  assert.equal(planTodayDay(null, 3, "Asia/Tokyo", now), null);
  assert.equal(timeZoneForDestination("Kyoto, Japan"), "Asia/Tokyo");
  assert.equal(timeZoneForDestination("Somewhere else"), null);
  console.log("[u10] plan-city today asserted");
});

test("[u10] every seed and travel-pulse city maps to its own zone", () => {
  // The seed cities (city_neighborhoods / local_expert_forms / city_events). Each pair is asserted explicitly so a dropped
  // city fails by name, and the table itself is checked for a zone on every key.
  const expected: Array<[string, string]> = [
    ["Kyoto, Japan", "Asia/Tokyo"],
    ["Tokyo", "Asia/Tokyo"],
    ["Bangkok", "Asia/Bangkok"],
    ["Dubai", "Asia/Dubai"],
    ["Bali", "Asia/Makassar"],
    ["Jaipur", "Asia/Kolkata"],
    ["Mumbai", "Asia/Kolkata"],
    ["Goa", "Asia/Kolkata"],
    ["Edinburgh", "Europe/London"],
    ["London, UK", "Europe/London"],
    ["Lisbon, Portugal", "Europe/Lisbon"],
    ["Porto", "Europe/Lisbon"],
    ["Paris", "Europe/Paris"],
    ["Rome", "Europe/Rome"],
    ["Barcelona", "Europe/Madrid"],
    ["Marrakech", "Africa/Casablanca"],
    ["Cape Town", "Africa/Johannesburg"],
    ["Bogotá", "America/Bogota"],
    ["Cartagena, Colombia", "America/Bogota"],
    ["New York", "America/New_York"],
    ["Sydney", "Australia/Sydney"],
  ];
  for (const [city, zone] of expected) {
    assert.equal(timeZoneForDestination(city), zone, `${city} -> ${zone}`);
  }
  // Accents and suffixes do not matter; unknown places stay unknown.
  assert.equal(timeZoneForDestination("Bogota"), "America/Bogota");
  assert.equal(cityZoneKey("New York City"), "new york");
  assert.equal(timeZoneForDestination("NoSuchCity-3aa8e26a"), null);
  assert.equal(timeZoneForDestination(""), null);
  assert.equal(timeZoneForDestination(null), null);
  // every key in the table itself carries a real IANA zone
  for (const [key, zone] of Object.entries(CITY_ZONES)) {
    assert.ok(zone.includes("/"), `${key} has an IANA zone`);
  }
  console.log("[u10] 21 seed cities asserted");
});
