import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildAreaArtifacts } from "../services/market-builder/s1-area";
import { admitSuggestions, isLookupUrl } from "../services/market-builder/s2-sources";
import { checkBlueprint } from "@shared/market-blueprint";

const fixture = JSON.parse(fs.readFileSync("server/__tests__/fixtures/market-builder/tokyo-s1-s2.json", "utf8"));
const km = (a: any, b: any) => Math.hypot(a.lat - b.lat, a.lng - b.lng) * 111;

test("S1 flags matched, ambiguous and unmatched; every artifact passes checkBlueprint", () => {
  const rows = buildAreaArtifacts(fixture.points, fixture.centroids, km);
  assert.equal(rows[0].data.match, "matched");
  assert.equal(rows[1].data.match, "unmatched");
  assert.equal(rows[2].data.match, "ambiguous");
  for (const artifact of rows) assert.equal(checkBlueprint([artifact as any], "G1").ok, true);
});

test("S2 refuses LOOKUP URLs and checkBlueprint rejects lookup content", () => {
  assert.equal(isLookupUrl("https://maps.google.com/place/x"), true);
  assert.equal(isLookupUrl("https://www.eventbrite.com/e/x"), true);
  const result = admitSuggestions(fixture.suggestions);
  assert.equal(result.admitted.length, 1);
  assert.equal(result.refused.length, 1);
  const failed = checkBlueprint([{ kind: "gem", data: { id: "x", sourceType: "lookup", description: "copied" } }], "G3");
  assert.equal(failed.ok, false);
});
