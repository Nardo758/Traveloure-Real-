/**
 * Kyoto gem covers — the DATABASE half (ledger `2026-11-28-kyoto-gem-commons-covers`).
 *
 * K5  every place_name-keyed statement in migration 446 matches at most ONE Kyoto row, and the test names the row when
 *     it matches two: a near-duplicate name ("Gion's old streets" vs "Gion side streets", "Otagi Nenbutsu-ji Temple"
 *     vs "Otagi Nenbutsu-ji") must never write the wrong gem.
 *
 * A name that matches NONE is REPORTED, not failed. Ten of the eleven name-keyed rows are production-only: the Sheet
 * carries no id for them and this lane's dev database holds 26 Kyoto gems, none of those ten. Failing on their absence
 * would make the pin red for a database that is merely smaller than production; matching two is the hazard, and that
 * is what fails.
 *
 * The list-side half (K1–K4, no database) lives in `kyoto-gem-commons-covers.test.ts`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "pg";

const SQL = readFileSync(new URL("../migrations/446_kyoto_gem_photos.sql", import.meta.url), "utf8");
const names = [...SQL.matchAll(/^UPDATE .+?\n\s*WHERE city ILIKE 'kyoto' AND place_name = '((?:[^']|'')+)';$/gm)].map((m) =>
  m[1].replace(/''/g, "'"),
);

test("K5 a name-keyed statement never matches two Kyoto rows", async () => {
  assert.equal(names.length, 11, "eleven statements are keyed by place_name");

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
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
