import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseCommonsResponse } from "../services/market-builder/commons";
import { heuristicRank } from "../services/market-builder/s5-photos";

const payload = JSON.parse(fs.readFileSync("server/__tests__/fixtures/market-builder/commons-response.json", "utf8"));

test("Commons parser reads extmetadata author/licence and allowed thumb", () => {
  const [photo] = parseCommonsResponse(payload, 960);
  assert.equal(photo.url, "https://upload.wikimedia.org/960px-Ueno.jpg");
  assert.equal(photo.author, "Photographer");
  assert.equal(photo.licence, "CC BY-SA 4.0");
  assert.equal(photo.originalUrl, "https://upload.wikimedia.org/original.jpg");
});

test("heuristic rank prefers daytime/subject/size over dark", () => {
  const ranked = heuristicRank([
    { title: "night empty park", width: 4000 },
    { title: "sunny Ueno Park people", width: 1600 },
  ], ["Ueno"]);
  assert.match(ranked[0].title, /sunny/);
});
