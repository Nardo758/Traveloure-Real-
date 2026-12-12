/**
 * P0-8: the weekly availability window's one rule.
 *
 * Run with: npx tsx --test shared/__tests__/availability-window.test.ts
 *
 * The reported case is the first proof: a start of 18:00 against the editor's default end of
 * 17:00. That window was refused by the server and there was no control on screen to fix it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AVAILABILITY_WINDOW_COPY,
  availabilityWindowValid,
  defaultEndFor,
} from "../availability-window";

test("P0-8: the reported window is invalid, and an hour later is valid", () => {
  assert.equal(availabilityWindowValid("18:00", "17:00"), false, "the case that could not be saved");
  assert.equal(availabilityWindowValid("18:00", defaultEndFor("18:00")), true);
  assert.equal(defaultEndFor("18:00"), "19:00");
});

test("P0-8: an end equal to the start is not a window", () => {
  // The route refused `endTime <= startTime`; equality is a zero-length window, not a day.
  assert.equal(availabilityWindowValid("09:00", "09:00"), false);
});

test("P0-8: an ordinary window is valid", () => {
  assert.equal(availabilityWindowValid("09:00", "17:00"), true);
  assert.equal(availabilityWindowValid("00:00", "23:59"), true);
});

test("P0-8: a malformed time is not a window, and never throws", () => {
  for (const [start, end] of [
    ["9:00", "17:00"],
    ["09:00", "5pm"],
    ["24:00", "25:00"],
    ["09:60", "17:00"],
    ["", ""],
  ]) {
    assert.equal(availabilityWindowValid(start, end), false, `${start} to ${end}`);
  }
});

test("P0-8: the default end never wraps past midnight", () => {
  // A window crossing midnight is not something this rule can express, so it clamps rather than
  // inventing "00:30" as the end of a 23:30 start.
  assert.equal(defaultEndFor("23:30"), "23:59");
  assert.equal(defaultEndFor("23:00"), "23:59");
  assert.equal(availabilityWindowValid("23:30", defaultEndFor("23:30")), true);
});

test("P0-8: every start the clock can hold gets a default end that is valid", () => {
  // The control must never hand a provider a window the route will refuse, at any hour.
  for (let h = 0; h < 24; h += 1) {
    for (const m of [0, 15, 30, 45, 59]) {
      const start = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      if (start === "23:59") continue; // no end after it exists on a 24-hour clock
      assert.equal(
        availabilityWindowValid(start, defaultEndFor(start)),
        true,
        `${start} to ${defaultEndFor(start)}`,
      );
    }
  }
});

test("P0-8: a malformed start falls back to a stated default, not to a thrown error", () => {
  assert.equal(defaultEndFor("nonsense"), "17:00");
});

test("P0-8: the copy the provider reads before Save matches the route's own sentence", () => {
  assert.match(AVAILABILITY_WINDOW_COPY.endAfterStart, /endTime must be after its startTime/);
  assert.match(AVAILABILITY_WINDOW_COPY.endAfterStartHint, /after the start time/i);
  for (const line of Object.values(AVAILABILITY_WINDOW_COPY)) {
    assert.doesNotMatch(line, /—/, "no em dash in new copy");
  }
});
