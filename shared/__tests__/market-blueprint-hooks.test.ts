import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { hookProblem } from "../market-blueprint";

const AREAS = ["Arashiyama", "Fushimi", "Ginkaku-ji & Philosopher's Path", "Higashiyama", "Kawaramachi / Sanjo", "Kurama & Kibune", "Pontocho"];

test("extended hook checks: non-ASCII, dates, hours, prices, area names", () => {
  assert.equal(hookProblem("A calm garden by the river."), null);
  assert.match(hookProblem("A calm garden \u2014 by the river.")!, /non-ASCII/);
  assert.match(hookProblem("Visit in December for the light.")!, /date/);
  assert.match(hookProblem("Open until 9pm on weekdays.")!, /hour/);
  assert.match(hookProblem("Tickets from $10.")!, /price/);
  assert.match(hookProblem("Free entry all weekend.")!, /price/);
  assert.match(hookProblem("A quiet corner of Arashiyama.", AREAS)!, /area/);
});

test("all fourteen approved Kyoto hooks pass the extended check", () => {
  const rows = JSON.parse(fs.readFileSync("server/data/tile-hooks.json", "utf8")) as Array<{ hook: string }>;
  assert.equal(rows.length, 14);
  for (const row of rows) assert.equal(hookProblem(row.hook, AREAS), null, row.hook);
});
