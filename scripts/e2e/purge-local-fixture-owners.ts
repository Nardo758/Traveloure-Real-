/**
 * P0 (Leon, 2026-12-05): purge the 19 local fixture owners listed in
 * deepseek-rebuild-pack/fixtures/local-fixture-owners.json.
 *
 * Safe by construction:
 *   - the existing assertDisposableDb guard runs first (local disposable DB only);
 *   - ids come from the JSON only (no title/pattern matching);
 *   - exactly 19 ids, each on @traveloure.test or @traveloure-qa.test;
 *   - default is a dry run: per-table cascade counts and ids only, never full emails;
 *   - --apply deletes those users in one transaction and relies on the FK cascade;
 *     a blocked FK rolls back and stops the script.
 *
 * Run: npx tsx scripts/e2e/purge-local-fixture-owners.ts
 *      npx tsx scripts/e2e/purge-local-fixture-owners.ts --apply
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { assertDisposableDb, closePool, pool } from "../../playwright/tests/journeys/_journey-helpers";

const APPLY = process.argv.includes("--apply");
const FILE = "deepseek-rebuild-pack/fixtures/local-fixture-owners.json";
const USER_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;
const ALLOWED_DOMAIN = /@(traveloure\.test|traveloure-qa\.test)$/i;

type FixtureFile = { owners: { userId: string }[] };

function quoteIdent(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

async function main() {
  const parsed = JSON.parse(readFileSync(FILE, "utf8")) as FixtureFile;
  const ids = [...new Set((parsed.owners ?? []).map((owner) => String(owner.userId ?? "")))];
  if (ids.length !== 19 || ids.some((id) => !USER_ID_RE.test(id))) {
    throw new Error(`refusing: expected exactly 19 valid user ids, found ${ids.length}`);
  }

  const db = pool();
  await assertDisposableDb(db);

  const users = (await db.query<{ id: string; email: string }>(`SELECT id, email FROM users WHERE id = ANY($1::text[])`, [ids])).rows;
  if (users.length !== 19) throw new Error(`refusing: ${users.length} of 19 users exist`);

  const invalid = users.filter((user) => !ALLOWED_DOMAIN.test(user.email ?? ""));
  if (invalid.length > 0) {
    console.log(JSON.stringify({ refused: "email domain", ids: invalid.map((u) => u.id) }));
    process.exit(1);
  }
  const domains = users.reduce<Record<string, number>>((acc, user) => {
    const domain = String(user.email).split("@").pop()!.toLowerCase();
    acc[domain] = (acc[domain] ?? 0) + 1;
    return acc;
  }, {});

  const fks = (
    await db.query<{ schema: string; table: string; constraint: string; deltype: string; cols: string[] }>(`
      SELECT n.nspname AS schema, c.relname AS table, con.conname AS constraint, con.confdeltype AS deltype,
             array_agg(a.attname ORDER BY k.ord) AS cols
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN unnest(con.conkey) WITH ORDINALITY k(attnum, ord) ON true
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
      WHERE con.contype = 'f' AND con.confrelid = 'users'::regclass
      GROUP BY n.nspname, c.relname, con.conname, con.confdeltype
      ORDER BY n.nspname, c.relname
    `)
  ).rows;

  const blocked = fks.filter((fk) => fk.deltype === "r" || fk.deltype === "a");
  const counts: { table: string; rows: number; columns: string[]; deltype: string }[] = [];
  for (const fk of fks) {
    const fkCols: string[] = Array.isArray(fk.cols)
      ? fk.cols
      : String(fk.cols ?? "").replace(/^\{|\}$/g, "").split(",").filter(Boolean);
    if (fkCols.length !== 1) {
      counts.push({ table: `${fk.schema}.${fk.table}`, rows: -1, columns: fkCols, deltype: fk.deltype });
      continue;
    }
    const q = `${quoteIdent(fk.schema)}.${quoteIdent(fk.table)}`;
    const col = quoteIdent(fkCols[0]);
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${q} WHERE ${col} = ANY($1::text[])`, [ids]);
    counts.push({ table: `${fk.schema}.${fk.table}`, rows: result.rows[0]?.n ?? 0, columns: fkCols, deltype: fk.deltype });
  }

  const report = {
    mode: APPLY ? "apply" : "dry-run",
    users: ids.length,
    domains,
    ids,
    cascade: counts.filter((c) => c.deltype === "c"),
    blocked: blocked.map((fk) => ({
      ...fk,
      rows: counts.find((c) => c.table === `${fk.schema}.${fk.table}`)?.rows ?? -1,
    })),
    note: "counts are direct FK dependants of users; nested cascade rows are removed by the same DELETE",
  };
  console.log(JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        summary: {
          users: ids.length,
          cascadeTables: counts.filter((c) => c.deltype === "c" && c.rows > 0).map((c) => ({ table: c.table, rows: c.rows })),
          cascadeRowsTotal: counts.filter((c) => c.deltype === "c").reduce((n, c) => n + Math.max(0, c.rows), 0),
          blocked: report.blocked.map((b) => ({ table: `${b.schema}.${b.table}`, rows: b.rows, deltype: b.deltype })),
        },
      },
      null,
      2,
    ),
  );

  if (blocked.length > 0) {
    console.log(JSON.stringify({ refused: "FK would block the delete", blocked: report.blocked.map(({ schema, table, constraint, deltype }) => ({ schema, table, constraint, deltype })) }, null, 2));
    process.exitCode = 1;
    return;
  }

  if (!APPLY) return;

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const deleted = await client.query(`DELETE FROM users WHERE id = ANY($1::text[])`, [ids]);
    if (deleted.rowCount !== 19) throw new Error(`delete removed ${deleted.rowCount} users, expected 19`);
    await client.query("COMMIT");
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    console.log(JSON.stringify({ refused: "delete blocked; rolled back", table: err?.table ?? null, constraint: err?.constraint ?? null, detail: err?.detail ?? null }, null, 2));
    process.exitCode = 1;
    return;
  } finally {
    client.release();
  }

  const left = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE id = ANY($1::text[])`, [ids]);
  console.log(JSON.stringify({ applied: true, usersLeft: left.rows[0]?.n ?? -1 }, null, 2));
}

main()
  .catch((err) => {
    console.error(err?.message ?? String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
