/**
 * Kyoto gem covers (ledger `2026-11-28-kyoto-gem-commons-covers`): the Sheet's final rows.
 *
 * K1  every row in `KYOTO_GEM_PHOTOS` appears in migration 446 with the SAME image URL and the SAME credit string
 * K2  446 has one statement per applied row (29: 18 keyed by id, 11 by place_name), and no INSERT
 * K3  every statement sets `image_url` and `image_credit` and nothing else, and keys on `id` or on
 *     `city ILIKE 'kyoto' AND place_name`
 * K4  the credit string is `kyotoGemCredit`'s exact format — the one `compactCredit` parses
 * K5  (database) a place_name-keyed statement matches at most ONE Kyoto row, named when it matches two, so a
 *     near-duplicate name cannot silently write the wrong gem. A name that matches none is REPORTED, not failed:
 *     the Sheet's ids are production ids, and the dev database is a 26-row copy that legitimately lacks them.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KYOTO_GEM_PHOTOS } from "../seeds/kyoto-gem-photos.seed";
import { kyotoGemCredit } from "@shared/kyoto-gem-photos";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const SQL = read("../migrations/446_kyoto_gem_photos.sql");
const sqlText = SQL.split("\r\n").join("\n");
// Several rows share one Commons file, so two UPDATE lines can be byte-identical. Match statements as a whole
// (UPDATE line + its WHERE line) instead of locating each line by indexOf.
const statements = [...sqlText.matchAll(/^UPDATE .+?\n\s*WHERE [^\n]+;$/gm)].map((m) => {
  const [set, where] = m[0].split("\n");
  return { set, where: where.trim() };
});
const unescape = (s: string) => s.replace(/''/g, "'");
const creditOf = (r: (typeof KYOTO_GEM_PHOTOS)[number]) =>
  kyotoGemCredit({
    artist: r.imageCredit.slice(0, r.imageCredit.indexOf(" / Wikimedia Commons")),
    licenseName: r.imageCredit.split(", ")[1].split(". Source:")[0],
    sourcePageUrl: r.imageCredit.split("Source: ")[1].split(" License:")[0],
    licenseUrl: r.imageCredit.split("License: ")[1],
  });

test("K1 every seed row is in migration 446 with the same URL and credit", () => {
  for (const row of KYOTO_GEM_PHOTOS) {
    assert.ok(SQL.includes(row.imageUrl), `446 carries the URL for ${row.placeName}`);
    assert.ok(SQL.includes(unescape(row.imageCredit).replace(/'/g, "''")), `446 carries the credit for ${row.placeName}`);
  }
});

test("K2 446 has 29 statements and no INSERT", () => {
  assert.equal(statements.length, 29, "18 by id + 11 by place_name");
  const idKeyed = statements.filter((s) => s.where.includes("WHERE id =")).length;
  const nameKeyed = statements.filter((s) => s.where.includes("place_name =")).length;
  assert.equal(idKeyed, 18);
  assert.equal(nameKeyed, 11);
  assert.equal(/INSERT\s+INTO/i.test(SQL), false, "no INSERT");
  assert.equal(/DELETE\s+FROM/i.test(SQL), false, "no DELETE");
});

test("K3 each statement sets only image_url and image_credit, and keys on id or city+place_name", () => {
  for (const s of statements) {
    const setClause = s.set.slice(s.set.indexOf("SET ") + 4);
    // Values are quoted and a credit contains ", ", so match column = 'value' pairs rather than splitting on commas.
    const columns = [...setClause.matchAll(/(\w+)\s*=\s*'(?:[^']|'')*'/g)].map((m) => m[1]);
    assert.deepEqual(columns.sort(), ["image_credit", "image_url"], `only the two photo columns: ${s.set.slice(0, 80)}`);
    const byId = /^WHERE id = '[^']+';$/.test(s.where);
    const byName = /^WHERE city ILIKE 'kyoto' AND place_name = '[^']+';$/.test(s.where);
    assert.ok(byId || byName, `a known key: ${s.where}`);
  }
});

test("K4 the stored credit is kyotoGemCredit's format", () => {
  for (const row of KYOTO_GEM_PHOTOS) {
    assert.match(row.imageCredit, /^.+ \/ Wikimedia Commons, .+\. Source: https?:\/\/\S+ License: https?:\/\/\S+$/, row.placeName);
    assert.equal(creditOf(row), row.imageCredit);
    assert.equal(/checked/i.test(row.imageCredit), false, "no date in the stored credit");
  }
});

test("K5 a name-keyed statement never matches two Kyoto rows", async () => {
  const names = statements
    .filter((s) => s.where.includes("place_name ="))
    .map((s) => /place_name = '((?:[^']|'')+)'/.exec(s.where)![1].replace(/''/g, "'"));

  let pg: any;
  try {
    pg = await import("pg");
  } catch {
    console.log("# K5 skipped: pg is not installed");
    return;
  }
  const { Client } = pg as any;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
  } catch {
    console.log("# K5 skipped: no database reachable");
    return;
  }
  try {
    let absent = 0;
    for (const name of names) {
      const { rows } = await client.query(
        "select count(*)::int as n from travel_pulse_hidden_gems where city ilike 'kyoto' and place_name = $1",
        [name],
      );
      const n = rows[0].n as number;
      assert.ok(n <= 1, `${name} matches ${n} Kyoto rows — a near-duplicate name would write the wrong gem`);
      if (n === 0) absent++;
    }
    if (absent > 0) {
      console.log(`# K5: ${absent} of ${names.length} name-keyed rows are not in this database (the Sheet's ids are production rows)`);
    }
  } finally {
    await client.end();
  }
});
