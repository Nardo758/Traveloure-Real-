/**
 * H1: the stable hook key and the hook validation rule. No hook wording is authored here.
 *
 * Run: npx tsx --test shared/__tests__/tile-hook.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TILE_HOOK_MAX, tileHookKey, tileHookProblem } from "../tile-hook";

test("H1 gem keys use city + place name, slugged", () => {
  assert.equal(
    tileHookKey({ kind: "loose-gem", data: { city: "Kyoto", placeName: "Pontocho Alley Stroll!" } }),
    "gem:kyoto:pontocho-alley-stroll",
  );
  assert.equal(
    tileHookKey({ kind: "gem", data: { city: "Kyoto", placeName: "Gion's  Old Streets" } }),
    "gem:kyoto:gion-s-old-streets",
  );
});

test("H1 the other kinds use their documented stable part", () => {
  assert.equal(tileHookKey({ kind: "event", data: { sourceId: "kodaiji-autumn-night-2026" } }), "event:kodaiji-autumn-night-2026");
  assert.equal(tileHookKey({ kind: "offering", data: { offering_type_key: "guided_city_tour" } }), "offering:guided_city_tour");
  assert.equal(tileHookKey({ kind: "offering-type", data: { offeringTypeKey: "food_tour" } }), "offering:food_tour");
  assert.equal(tileHookKey({ kind: "vendor-service", data: { id: "9f0c" } }), "service:9f0c");
  assert.equal(tileHookKey({ kind: "package", data: { id: "pkg-1" } }), "package:pkg-1");
  assert.equal(tileHookKey({ kind: "expert", data: { id: 42 } }), "expert:42");
});

test("H1 a missing part, or any other kind, is null", () => {
  assert.equal(tileHookKey({ kind: "loose-gem", data: { city: "Kyoto" } }), null);
  assert.equal(tileHookKey({ kind: "loose-gem", data: { placeName: "Tenryu-ji" } }), null);
  assert.equal(tileHookKey({ kind: "event", data: {} }), null);
  assert.equal(tileHookKey({ kind: "vendor-service", data: {} }), null);
  assert.equal(tileHookKey({ kind: "wanted-slot", data: { id: "x" } }), null);
  assert.equal(tileHookKey(null), null);
});

test("H1 tileHookProblem accepts a plain line of exactly 90 characters", () => {
  assert.equal(tileHookProblem("a".repeat(TILE_HOOK_MAX)), null);
});

test("H1 tileHookProblem rejects every listed failure", () => {
  assert.ok(tileHookProblem("   "));
  assert.ok(tileHookProblem("a".repeat(TILE_HOOK_MAX + 1)));
  assert.ok(tileHookProblem("A line\nand another"));
  assert.ok(tileHookProblem("See https://example.com for it"));
  assert.ok(tileHookProblem("See www.example.com for it"));
  assert.ok(tileHookProblem("Ask @aiko about it"));
  assert.ok(tileHookProblem("Opens at 10:30 most days"));
  assert.ok(tileHookProblem("Tickets from $10"));
  assert.ok(tileHookProblem("Tickets from ¥500"));
  assert.equal(tileHookProblem("A quiet garden at dusk"), null);
});
