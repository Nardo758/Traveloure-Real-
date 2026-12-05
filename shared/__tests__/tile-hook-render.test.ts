/**
 * H4: data.hook is the line; without it the clean-tiles chain is unchanged for the same fixture.
 *
 * Run: npx tsx --test shared/__tests__/tile-hook-render.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bentoHook } from "../../client/src/lib/bento-front";

const TEST_HOOK = "TEST HOOK - not for display";
const base = {
  kind: "loose-gem",
  id: "gem-test",
  data: {
    placeName: "Tenryu-ji",
    bestFor: ["proposal"],
    whyLocalsLoveIt: "A quiet garden at dusk.",
  },
};

test("H4 data.hook is the tile's line", () => {
  assert.equal(bentoHook({ ...base, data: { ...base.data, hook: TEST_HOOK } } as any), TEST_HOOK);
});

test("H4 without data.hook the old chain is unchanged", () => {
  assert.equal(bentoHook(base as any), "Good for proposal");
  const noBestFor = { ...base, data: { ...base.data, bestFor: [] } };
  assert.equal(bentoHook(noBestFor as any), "A quiet garden at dusk.");
});
