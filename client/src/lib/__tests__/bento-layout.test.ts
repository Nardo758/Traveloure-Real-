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

/**
 * F1 (design pass 2026-12-05): a small area keeps the anchor TWO rows tall and stretches the
 * tile(s) beside it to the same height, so no cell is left empty. 4+ tiles keep the target look:
 * 2x2 anchor + two 1x1s + the 2x1 photo-left tile.
 */
test("a small area keeps a two-row anchor with no empty cells", () => {
  const shape = (n: number) =>
    layoutBento(Array.from({ length: n }, (_, i) => ({ item: `i${i}`, readyMade: i === 1 })))
      .map((p) => [p.container, p.col, p.row, p.colSpan, p.rowSpan, p.item]);

  assert.deepEqual(shape(1), [["A", 1, 1, 4, 1, "i0"]], "one tile: the anchor alone is one full row");
  assert.deepEqual(shape(2), [["A", 1, 1, 2, 2, "i0"], ["W", 3, 1, 2, 2, "i1"]], "anchor + one 2x2 W");
  assert.deepEqual(
    shape(3),
    [["A", 1, 1, 2, 2, "i0"], ["W", 3, 1, 2, 1, "i1"], ["W", 3, 2, 2, 1, "i2"]],
    "anchor + two 2x1s",
  );
  assert.deepEqual(
    shape(4),
    [["A", 1, 1, 2, 2, "i0"], ["S", 3, 1, 1, 1, "i1"], ["S", 4, 1, 1, 1, "i2"], ["W", 3, 2, 2, 1, "i3"]],
    "the target look: 2x2 anchor beside two 1x1s and a 2x1",
  );

  for (let n = 2; n <= 4; n++) {
    const items = Array.from({ length: n }, (_, i) => ({ item: `i${i}`, readyMade: i === 1 }));
    const placed = layoutBento(items);
    assert.equal(placed[0].rowSpan, 2, `small area ${n}: the anchor keeps two rows`);
    const grid = cells(placed);
    for (let r = 0; r < grid.length; r++) assert.equal(grid[r].every(Boolean), true, `small area ${n} row ${r + 1}`);
  }
});

/**
 * P5 (2026-12-05): five and six bodies both close with the full-width F at col 1, span 4.
 * Five: A 2x2 + two S + a 2x1 W + F. Six: A 2x2 + four S (the right block) + F.
 */
test("5 and 6 bodies end with the full-width F", () => {
  for (const n of [5, 6]) {
    const placed = layoutBento(Array.from({ length: n }, (_, i) => ({ item: `i${i}`, hasPhoto: true })));
    assert.equal(placed.length, n, `${n}: every body placed`);
    const f = placed.filter((p) => p.container === "F");
    assert.equal(f.length, 1, `${n}: exactly one F`);
    assert.deepEqual(
      [f[0].col, f[0].row, f[0].colSpan, f[0].rowSpan, f[0].item],
      [1, 3, 4, 1, `i${n - 1}`],
      `${n}: F at col 1, row 3, span 4, the last body`,
    );
    const grid = cells(placed);
    for (let r = 0; r < grid.length; r++) assert.equal(grid[r].every(Boolean), true, `${n} row ${r + 1} full`);
  }
});
