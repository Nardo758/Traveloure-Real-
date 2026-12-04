/**
 * R976/RADD-A: the layout engine fills every 4-column row.
 * Run: npx tsx --test client/src/lib/__tests__/bento-layout.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutBento } from "../bento-spans";

function cells(placements: ReturnType<typeof layoutBento>) {
  const grid: boolean[][] = [];
  for (const p of placements) {
    for (let y = p.row; y < p.row + p.rowSpan; y++) {
      grid[y - 1] ??= Array(4).fill(false);
      for (let x = p.col; x < p.col + p.colSpan; x++) grid[y - 1][x - 1] = true;
    }
  }
  return grid;
}

test("layoutBento fills every row for 1-12 items, with/without a ready-made", () => {
  for (let n = 1; n <= 12; n++) {
    for (const ready of [false, true]) {
      const items = Array.from({ length: n }, (_, i) => ({ item: `i${i}`, readyMade: ready && i === 1, hasPhoto: true }));
      const placed = layoutBento(items);
      assert.equal(placed.length > 0, true);
      assert.equal(new Set(placed.map((p) => p.item)).size, n, `membership ${n}/${ready}`);
      const grid = cells(placed);
      for (let r = 0; r < grid.length; r++) { if (!grid[r].every(Boolean)) console.error("EMPTY", n, ready, r + 1, JSON.stringify(grid)); assert.equal(grid[r].every(Boolean), true, `row ${r + 1} of ${n}/${ready}`); }
    }
  }
});

test("an expert anchors at most once", () => {
  const placed = layoutBento([{ item: "e", hasPhoto: true }, { item: "a" }, { item: "b" }]);
  assert.equal(placed.filter((p) => p.container === "A").length, 1);
});

test("events-only group packs without holes", () => {
  const placed = layoutBento(Array.from({ length: 7 }, (_, i) => ({ item: { kind: "event", id: "e" + i }, hasPhoto: true })));
  const grid = cells(placed as any);
  for (let r = 0; r < grid.length; r++) assert.equal(grid[r].every(Boolean), true, "events row " + (r + 1));
});
