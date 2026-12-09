import { test } from "node:test";
import assert from "node:assert/strict";
import { commonsThumb, photoProblem, selectPhotos } from "../services/market-builder/s5-photos";

test("S5 excludes banned/uncredited, uses allowed thumb, keeps four", () => {
  const candidates = [
    { author: "a", licence: "CC0", url: "https://upload.wikimedia.org/x/640px-a.jpg" },
    { author: null, licence: "CC0", url: "https://upload.wikimedia.org/x/640px-b.jpg" },
    { author: "c", licence: null, url: "https://upload.wikimedia.org/x/640px-c.jpg" },
    { author: "d", licence: "CC0", banned: true, url: "https://upload.wikimedia.org/x/640px-d.jpg" },
    { author: "e", licence: "CC0", url: "https://upload.wikimedia.org/x/640px-e.jpg" },
  ];
  assert.match(photoProblem({ url: "https://upload.wikimedia.org/x/original/f.jpg", author: "x", licence: "CC0" })!, /original/);
  const picked = selectPhotos(candidates, "tile");
  assert.equal(picked.length, 2);
  assert.ok(picked.every((p) => p.thumbUrl.includes("/960px-")));
});
